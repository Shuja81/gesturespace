#include "gs/recorder.hpp"

#include <algorithm>

#include <nlohmann/json.hpp>

namespace gs {

void Recorder::startRecording(const Scene& scene, const Camera& camera, bool active) {
    frames_.clear();
    startScene_ = scene;
    startCamera_ = camera;
    startActive_ = active;
    recording_ = true;
    playing_ = false;
    hasRecording_ = true;
}

void Recorder::capture(const InputFrame& f, float dt) {
    if (!recording_) return;
    if (frames_.size() >= kMaxFrames) { recording_ = false; return; }
    frames_.push_back({dt, f});
}

void Recorder::stopRecording() { recording_ = false; }

float Recorder::duration() const {
    float t = 0;
    for (const auto& f : frames_) t += f.dt;
    return t;
}

bool Recorder::startPlayback(Scene& scene, Camera& camera, InteractionController& controller, History& history) {
    if (!hasRecording_ || frames_.empty() || recording_) return false;
    history.push(scene);  // playing back is undoable
    scene = startScene_;
    camera = startCamera_;
    controller.setActive(startActive_);
    controller.sceneReplaced();
    cursor_ = 0;
    playing_ = true;
    return true;
}

bool Recorder::nextFrame(Frame& out) {
    if (!playing_) return false;
    if (cursor_ >= frames_.size()) { playing_ = false; return false; }
    out = frames_[cursor_++];
    return true;
}

std::string Recorder::toJson() const {
    nlohmann::json j;
    j["version"] = 1;
    j["active"] = startActive_;
    j["scene"] = nlohmann::json::parse(startScene_.toJson());
    j["camera"] = {startCamera_.yaw, startCamera_.pitch, startCamera_.distance,
                   startCamera_.target.x, startCamera_.target.y, startCamera_.target.z};
    auto& arr = j["frames"] = nlohmann::json::array();
    for (const auto& f : frames_) {
        const InputFrame& i = f.input;
        arr.push_back({f.dt, i.present, i.mouse, static_cast<int>(i.gesture), i.cursor.x, i.cursor.y, i.pinch,
                       i.rotation, i.hasTwoHand, i.secondPinch, i.twoHandDistance});
    }
    return j.dump();
}

bool Recorder::fromJson(const std::string& text) {
    try {
        auto j = nlohmann::json::parse(text, nullptr, false);
        if (j.is_discarded() || j.value("version", 0) != 1) return false;
        Scene scene;
        if (!scene.fromJson(j.at("scene").dump())) return false;
        Camera cam;
        auto c = j.at("camera");
        cam.yaw = c.at(0); cam.pitch = c.at(1); cam.distance = c.at(2);
        cam.target = {c.at(3).get<float>(), c.at(4).get<float>(), c.at(5).get<float>()};
        std::vector<Frame> frames;
        for (const auto& e : j.at("frames")) {
            if (frames.size() >= kMaxFrames || e.size() != 11) return false;
            Frame f;
            f.dt = std::clamp(e[0].get<float>(), 0.f, 0.1f);
            InputFrame& i = f.input;
            i.present = e[1]; i.mouse = e[2];
            int g = e[3];
            i.gesture = (g >= 0 && g <= 6) ? static_cast<Gesture>(g) : Gesture::None;
            i.cursor = {std::clamp(e[4].get<float>(), 0.f, 1.f), std::clamp(e[5].get<float>(), 0.f, 1.f)};
            i.pinch = e[6];
            i.rotation = std::clamp(e[7].get<float>(), -1.f, 1.f);
            i.hasTwoHand = e[8]; i.secondPinch = e[9];
            i.twoHandDistance = std::clamp(e[10].get<float>(), 0.f, 4.f);
            frames.push_back(f);
        }
        startScene_ = scene;
        startCamera_ = cam;
        startActive_ = j.value("active", true);
        frames_ = std::move(frames);
        hasRecording_ = !frames_.empty();
        recording_ = playing_ = false;
        return hasRecording_;
    } catch (const nlohmann::json::exception&) {
        return false;
    }
}

}  // namespace gs
