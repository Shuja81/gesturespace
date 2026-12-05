#include "gs/study.hpp"

#include <algorithm>
#include <cctype>
#include <cmath>
#include <fstream>
#include <sstream>

namespace gs {

const char* conditionName(Condition c) { return c == Condition::Gesture ? "gesture" : "mouse"; }

static const TaskInfo kTasks[kTaskCount] = {
    {"T1", "Select the cube", "Select the cube."},
    {"T2", "Move the cube to the target", "Move the cube onto the glowing ring, then let go."},
    {"T3", "Rotate the sphere", "Turn the sphere by about a quarter turn. Watch the stripes."},
    {"T4", "Resize the pyramid", "Make the pyramid clearly bigger (at least 1.5 times)."},
    {"T5", "Change a colour", "Make the cube red."},
    {"T6", "Reset the workspace", "The workspace is messy. Reset it to how it started."},
};

const TaskInfo& taskInfo(int i) { return kTasks[std::clamp(i, 0, kTaskCount - 1)]; }

std::string sanitiseParticipant(const std::string& raw) {
    std::string out;
    for (char c : raw)
        if (std::isalnum(static_cast<unsigned char>(c)) || c == '-' || c == '_') out += c;
    if (out.size() > 16) out.resize(16);
    return out;
}

Condition suggestedFirstCondition(const std::string& p) {
    int n = 0;
    for (char c : p) if (std::isdigit(static_cast<unsigned char>(c))) n = n * 10 + (c - '0');
    return (n % 2 == 1) ? Condition::Gesture : Condition::Mouse;
}

static std::string csvField(const std::string& s) {
    std::string out = "\"";
    for (char c : s) {
        if (c == '"') out += "\"\"";
        else if (c == '\n' || c == '\r') out += ' ';
        else out += c;
    }
    return out + "\"";
}

bool StudyMode::append(const char* file, const char* header, const std::string& row) {
    std::error_code ec;
    std::filesystem::create_directories(dir_, ec);
    auto path = dir_ / file;
    bool fresh = !std::filesystem::exists(path);
    std::ofstream out(path, std::ios::app);
    if (!out) return false;
    if (fresh) out << header << "\n";
    out << row << "\n";
    return static_cast<bool>(out);
}

bool StudyMode::begin(const std::string& participant, Condition c, Scene& scene, History& history,
                      InteractionController& ctl, std::string* error) {
    std::string id = sanitiseParticipant(participant);
    if (id.empty()) {
        if (error) *error = "Enter a participant ID such as P01.";
        return false;
    }
    participant_ = id;
    condition_ = c;
    scene.clear();
    history.clear();
    cubeId_ = scene.add(Shape::Cube, {-3.f, 0.f, 0.5f}, palette()[4].rgb);
    sphereId_ = scene.add(Shape::Sphere, {0.f, 0.f, 0.f}, palette()[3].rgb);
    pyramidId_ = scene.add(Shape::Pyramid, {3.f, 0.f, 1.f}, palette()[2].rgb);
    torusId_ = scene.add(Shape::Torus, {-0.8f, 0.f, -2.8f}, palette()[5].rgb);
    for (auto& o : scene.objects) o.pos.y = o.restY();
    ctl.sceneReplaced();
    ctl.stats = {};
    running_ = true;
    task_ = -1;
    lastResult.clear();
    return true;
}

void StudyMode::end(InteractionController& ctl) {
    running_ = false;
    task_ = -1;
    ctl.expectedTarget = -1;
}

void StudyMode::startTask(int index, Scene& scene, InteractionController& ctl, double now) {
    if (!running_) return;
    task_ = std::clamp(index, 0, kTaskCount - 1);
    taskStart_ = now;
    latencySum_ = 0;
    latencyN_ = 0;
    base_ = ctl.stats;
    startResets_ = resets_;
    scene.selected = -1;
    ctl.expectedTarget = -1;
    int target = task_ == 0 || task_ == 1 || task_ == 4 ? cubeId_ : task_ == 2 ? sphereId_ : task_ == 3 ? pyramidId_ : -1;
    if (task_ == 5) {
        // Make a mess so that "reset" has something to undo; the experimenter's scene is restored by the reset.
        for (auto& o : scene.objects) {
            o.pos.x = std::clamp(o.pos.x + 2.5f, -kBoundX, kBoundX);
            o.scale = 1.4f;
            Scene::clamp(o);
        }
    }
    if (task_ == 0 || task_ == 1) ctl.expectedTarget = cubeId_;
    if (const Object* o = scene.find(target)) startObj_ = *o;
    lastResult.clear();
}

void StudyMode::update(Scene& scene, const InteractionController& ctl, double now) {
    if (!running_ || !taskRunning()) return;
    const Object* o = scene.find(task_ == 5 ? cubeId_ : startObj_.id);
    bool done = false;
    switch (task_) {
        case 0: done = scene.selected == cubeId_; break;
        case 1: done = o && !ctl.dragging() && glm::distance(glm::vec2(o->pos.x, o->pos.z), glm::vec2(targetPos_.x, targetPos_.z)) < 0.5f; break;
        case 2: done = o && !ctl.dragging() && std::fabs(o->yaw - startObj_.yaw) >= 1.2f; break;
        case 3: done = o && !ctl.dragging() && o->scale >= startObj_.scale * 1.5f; break;
        case 4: done = o && glm::distance(o->colour, palette()[0].rgb) < 0.02f; break;
        case 5: done = resets_ > startResets_; break;
    }
    if (done) finishTask(true, scene, ctl, now);
}

void StudyMode::finishTask(bool success, const Scene&, const InteractionController& ctl, double now) {
    if (!taskRunning()) return;
    const Stats& s = ctl.stats;
    double seconds = now - taskStart_;
    double latency = latencyN_ ? latencySum_ / latencyN_ : 0.0;
    std::ostringstream row;
    row << participant_ << ',' << conditionName(condition_) << ',' << kTasks[task_].id << ',' << (success ? 1 : 0) << ','
        << seconds << ',' << (s.errors - base_.errors) << ',' << (s.selectionAttempts - base_.selectionAttempts) << ','
        << (s.selectionCorrect - base_.selectionCorrect) << ',' << latency << ','
        << ((s.cancels - base_.cancels) + (s.trackingLosses - base_.trackingLosses));  // unintended actions: cancelled drags and lost tracking
    bool ok = append("tasks.csv", "participant,condition,task,success,seconds,errors,selection_attempts,selection_correct,latency_ms,unintended_actions", row.str());
    std::ostringstream msg;
    msg << kTasks[task_].id << (success ? " completed in " : " ended after ") << static_cast<int>(seconds * 10) / 10.0 << " s"
        << (ok ? "" : " (could not write the data file!)");
    lastResult = msg.str();
    task_ = -1;
}

bool StudyMode::submitSus(const std::array<int, 10>& a, const std::string& comment) {
    for (int v : a) if (v < 1 || v > 5) return false;
    std::ostringstream row;
    row << participant_ << ',' << conditionName(condition_);
    for (int v : a) row << ',' << v;
    row << ',' << csvField(comment);
    return append("sus.csv", "participant,condition,q1,q2,q3,q4,q5,q6,q7,q8,q9,q10,comment", row.str());
}

}  // namespace gs
