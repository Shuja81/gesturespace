#include "gs/tutorial.hpp"

#include <algorithm>
#include <cmath>

namespace gs {

static const LessonInfo kLessons[kLessonCount] = {
    {"Say hello", "Hold your hand up so the camera can see it.", "Or just move the mouse over the window.", Icon::Hand, false},
    {"Move the pointer", "Move your hand so the pointer sits inside the glowing ring.", "Move the mouse onto the ring.", Icon::Pointer, false},
    {"Grab the cube", "Touch your thumb and index finger together while the pointer is on the cube.", "Press and hold the left mouse button on the cube.", Icon::Pinch, false},
    {"Carry it", "Keep pinching, move the cube onto the green ring, then open your fingers to let go.", "Drag with the left button, then release it over the ring.", Icon::Drag, false},
    {"Turn it (optional)", "Pinch the cube and twist your wrist, like turning a key.", "Select the cube and press Q or E.", Icon::Twist, true},
    {"Undo", "Made a mistake? Hold a thumbs-up for a moment to undo the last move.", "Press Ctrl+Z.", Icon::Undo, false},
    {"You are ready", "That is everything you need. Press Start, or open Help any time with F1.", "", Icon::Done, false},
};

const LessonInfo& lessonInfo(int i) { return kLessons[std::clamp(i, 0, kLessonCount - 1)]; }

void Tutorial::start(Scene& scene, History& history, InteractionController& ctl) {
    scene.clear();
    history.clear();
    cubeId_ = scene.add(Shape::Cube, {-3.f, 0.f, 0.8f}, palette()[4].rgb);
    scene.add(Shape::Sphere, {-0.4f, 0.f, 1.6f}, palette()[0].rgb);
    scene.add(Shape::Cone, {1.0f, 0.f, -2.2f}, palette()[1].rgb);
    for (auto& o : scene.objects) o.pos.y = o.restY();
    ctl.sceneReplaced();
    active_ = true;
    enter(0, scene, history);
}

void Tutorial::enter(int step, Scene& scene, const History& history) {
    step_ = std::clamp(step, 0, kLessonCount - 1);
    hold_ = progress_ = 0;
    startUndo_ = history.undoCount();
    if (const Object* c = scene.find(cubeId_)) startYaw_ = c->yaw;
}

void Tutorial::skipStep(Scene& scene, History& history) {
    if (!active_) return;
    if (onLastStep()) return;
    // Skipping the carry lesson must not leave the cube out of reach of the next ones.
    next(scene, history);
}

void Tutorial::finish(InteractionController& ctl) {
    active_ = false;
    ctl.expectedTarget = -1;
}

void Tutorial::update(bool present, float dt, Scene& scene, const History& history, const InteractionController& ctl) {
    if (!active_ || onLastStep()) return;
    const Object* cube = scene.find(cubeId_);
    if (!cube) { finish(const_cast<InteractionController&>(ctl)); return; }
    bool done = false;
    auto holdFor = [&](bool condition, float seconds) {
        hold_ = condition ? hold_ + dt : 0.f;
        progress_ = std::clamp(hold_ / seconds, 0.f, 1.f);
        return hold_ >= seconds;
    };
    switch (step_) {
        case 0: done = holdFor(present, 0.8f); break;
        case 1: done = holdFor(present && glm::distance(ctl.cursor(), cursorTarget()) < 0.07f, 0.7f); break;
        case 2: done = ctl.dragging() && !ctl.draggingCamera() && scene.selected == cubeId_; break;
        case 3: done = !ctl.dragging() &&
                       glm::distance(glm::vec2(cube->pos.x, cube->pos.z), glm::vec2(floorTarget().x, floorTarget().z)) < 0.7f; break;
        case 4: done = std::fabs(cube->yaw - startYaw_) > 0.5f; break;
        case 5: done = history.undoCount() < startUndo_; break;
        default: break;
    }
    if (done) next(scene, history);
}

}  // namespace gs
