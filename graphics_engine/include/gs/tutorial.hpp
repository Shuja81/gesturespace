#pragma once
// Interactive first-run lessons. Each lesson watches what the user does and completes itself.
// Research basis: onboarding works best built into the app and confirmed by action
// (documentation/research/PRACTICAL_GESTURE_UX_RESEARCH.md, finding 3).
#include <glm/glm.hpp>

#include "gs/interaction.hpp"
#include "gs/scene.hpp"

namespace gs {

enum class Icon { Hand, Pointer, Pinch, Drag, Twist, Undo, Done };

struct LessonInfo {
    const char* title;
    const char* instruction;  // what to do, one sentence
    const char* mouseTip;     // the mouse/keyboard way, for people without a camera
    Icon icon;
    bool optional;
};

constexpr int kLessonCount = 7;
const LessonInfo& lessonInfo(int index);

class Tutorial {
public:
    bool active() const { return active_; }
    int step() const { return step_; }
    bool onLastStep() const { return step_ >= kLessonCount - 1; }
    float stepProgress() const { return progress_; }  // 0..1 for lessons that need a short hold
    bool hasCursorTarget() const { return active_ && step_ == 1; }
    glm::vec2 cursorTarget() const { return {0.38f, 0.42f}; }  // 0..1 of the window
    bool hasFloorTarget() const { return active_ && step_ == 3; }
    glm::vec3 floorTarget() const { return {3.2f, 0.7f, -1.3f}; }
    bool justAdvanced() { bool v = advanced_; advanced_ = false; return v; }  // for a "well done" cue

    // Replaces the scene with the lesson scene.
    void start(Scene& scene, History& history, InteractionController& ctl);
    void skipStep(Scene& scene, History& history);
    void finish(InteractionController& ctl);  // also called by "Exit tutorial"

    // Call every frame while active. `present` = a hand or the mouse is in use.
    void update(bool present, float dt, Scene& scene, const History& history, const InteractionController& ctl);

private:
    void enter(int step, Scene& scene, const History& history);
    void next(Scene& scene, const History& history) { enter(step_ + 1, scene, history); advanced_ = true; }

    bool active_ = false, advanced_ = false;
    int step_ = 0, cubeId_ = 0;
    float hold_ = 0, progress_ = 0, startYaw_ = 0;
    size_t startUndo_ = 0;
};

}  // namespace gs
