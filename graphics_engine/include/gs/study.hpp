#pragma once
// Built-in usability study (tasks T1-T6 from the project plan). Logs CSV for evaluation/analyse_study.py.
#include <array>
#include <filesystem>
#include <string>

#include "gs/interaction.hpp"
#include "gs/scene.hpp"

namespace gs {

enum class Condition { Gesture, Mouse };
const char* conditionName(Condition c);

struct TaskInfo { const char* id; const char* title; const char* instruction; };
constexpr int kTaskCount = 6;
const TaskInfo& taskInfo(int index);

// Participant IDs: letters, digits, '-' and '_' only (the ID becomes a CSV field and a file name part).
std::string sanitiseParticipant(const std::string& raw);
// Counterbalancing: odd-numbered participants start with gestures, even-numbered with the mouse.
Condition suggestedFirstCondition(const std::string& participant);

class StudyMode {
public:
    explicit StudyMode(std::filesystem::path dataDir) : dir_(std::move(dataDir)) {}

    bool running() const { return running_; }
    int task() const { return task_; }                  // -1 = between tasks
    bool taskRunning() const { return task_ >= 0; }
    const std::string& participant() const { return participant_; }
    Condition condition() const { return condition_; }
    double taskSeconds(double now) const { return taskRunning() ? now - taskStart_ : 0.0; }
    glm::vec3 targetPosition() const { return targetPos_; }
    bool hasTarget() const { return taskRunning() && (task_ == 1); }
    std::string lastResult;  // shown to the experimenter

    // Replaces the scene with the study scene. Returns false (with a message) for a bad participant ID.
    bool begin(const std::string& participant, Condition c, Scene& scene, History& history,
               InteractionController& ctl, std::string* error);
    void end(InteractionController& ctl);

    void startTask(int index, Scene& scene, InteractionController& ctl, double now);
    // Call every frame: detects success automatically.
    void update(Scene& scene, const InteractionController& ctl, double now);
    void finishTask(bool success, const Scene& scene, const InteractionController& ctl, double now);
    void noteReset() { resets_++; }
    void addLatency(double ms) { if (taskRunning() && ms > 0) { latencySum_ += ms; ++latencyN_; } }

    bool submitSus(const std::array<int, 10>& answers, const std::string& comment);

private:
    bool append(const char* file, const char* header, const std::string& row);

    std::filesystem::path dir_;
    bool running_ = false;
    std::string participant_;
    Condition condition_ = Condition::Gesture;
    int task_ = -1, resets_ = 0, startResets_ = 0, cubeId_ = 0, sphereId_ = 0, pyramidId_ = 0, torusId_ = 0;
    double taskStart_ = 0, latencySum_ = 0;
    int latencyN_ = 0;
    Stats base_;
    Object startObj_;
    glm::vec3 targetPos_{3.6f, 0.7f, -2.4f};
};

}  // namespace gs
