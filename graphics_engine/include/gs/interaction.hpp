#pragma once
#include <string>

#include <glm/glm.hpp>

#include "gs/camera.hpp"
#include "gs/protocol.hpp"
#include "gs/scene.hpp"

namespace gs {

// One frame of normalised input. Hands and the mouse both produce these, so a single
// state machine handles every input device.
struct InputFrame {
    bool present = false;  // false = no usable hand (or stale data): the safe "tracking lost" signal
    bool mouse = false;    // mouse frames skip the open-palm activation step
    Gesture gesture = Gesture::None;
    glm::vec2 cursor{0.5f};  // 0..1, origin top-left
    bool pinch = false;
    float rotation = 0.f;  // -1..1 (wrist roll / pi)
    bool hasTwoHand = false, secondPinch = false;
    float twoHandDistance = 0.f;
    bool overUI = false;  // cursor is over a panel: the scene must not react
};

enum class State { Idle, Hover, Selected, Dragging, Released, TrackingLost };
const char* stateName(State s);

struct Stats {
    int selectionAttempts = 0, selectionCorrect = 0, errors = 0, commits = 0, cancels = 0, trackingLosses = 0;
};

// Tunable constants, in one place so the tests and the viva can refer to them.
namespace tune {
constexpr float kActivateSeconds = 0.6f;   // hold an open palm to start
constexpr float kDeactivateSeconds = 1.2f; // hold a fist to stop
constexpr float kUndoSeconds = 0.6f;       // hold thumbs-up / victory
constexpr float kReacquireSeconds = 0.35f; // hand must be relaxed this long after tracking returns
constexpr float kRotateDeadZone = 0.35f;   // radians of wrist twist ignored (about 20 degrees), so moving never spins
constexpr float kRotateGain = 1.2f;
constexpr float kMenuHoldSeconds = 0.9f;   // pinch an object and stay still this long to open the menu
constexpr float kMenuStill = 0.025f;       // how little the hand may move meanwhile (workspace units)
constexpr float kMenuDeadZone = 0.05f;     // move this far from the centre to pick a slice
constexpr float kFollowRate = 70.f;        // 1/s, how quickly an object catches up with the hand
}  // namespace tune

class InteractionController {
public:
    InteractionController(Scene& scene, Camera& camera, History& history)
        : scene_(scene), camera_(camera), history_(history) {}

    void update(const InputFrame& f, float dt);

    State state() const { return state_; }
    bool active() const { return active_; }
    void setActive(bool on);
    int hoverId() const { return hover_; }
    bool dragging() const { return state_ == State::Dragging; }
    bool draggingCamera() const { return state_ == State::Dragging && !dragObject_; }
    bool scaling() const { return scaling_; }
    glm::vec2 cursor() const { return cursor_; }
    float activationProgress() const { return activate_ / tune::kActivateSeconds; }
    float deactivationProgress() const { return deactivate_ / tune::kDeactivateSeconds; }
    float undoProgress() const { return undoHold_ / tune::kUndoSeconds; }
    float redoProgress() const { return redoHold_ / tune::kUndoSeconds; }
    std::string actionLabel() const;
    const std::string& toast() const { return toast_; }
    float toastAge() const { return toastAge_; }
    void showToast(const std::string& s) { toast_ = s; toastAge_ = 0.f; }

    // Forget any drag in progress (after the scene was replaced, for example).
    void sceneReplaced();
    // Abort a drag and restore the object (Esc key, or a fist).
    void cancelDrag();

    // Radial menu: pinch an object, hold still, move toward a slice, release.
    // Slices: up = next colour, right = duplicate, down = delete, left = close.
    bool menuOpen() const { return menu_; }
    glm::vec2 menuCenter() const { return menuCenter_; }
    int menuChoice() const { return menuChoice_; }  // -1 none, 0 up, 1 right, 2 down, 3 left
    float menuProgress() const;                     // 0..1 while the hold is building

    // Resize the dragged object by a factor (mouse wheel). Works with the drag's own scale target.
    void nudgeScale(float factor);

    Stats stats;
    bool autoActivate = true;  // a hand is live as soon as it appears; false = hold an open palm to start
    bool menuEnabled = false;  // pinch-and-hold radial menu (off by default: easy to trigger while placing)
    bool snapToGrid = false;   // drag positions snap to multiples of snapStep (precision placement)
    float snapStep = 0.5f;
    int expectedTarget = -1;  // study mode: the object the participant is meant to select

private:
    void beginObjectDrag(const InputFrame& f);
    void beginCameraDrag(const InputFrame& f);
    void updateDrag(const InputFrame& f, float dt);
    void endDrag(bool commit);
    glm::vec3 planeHit(const Ray& ray) const;
    Ray cursorRay(glm::vec2 c) const { return camera_.ray({c.x * 2.f - 1.f, 1.f - c.y * 2.f}); }
    void onLost();
    void dwellCommands(const InputFrame& f, float dt);
    void openMenu(const InputFrame& f);
    void updateMenu(const InputFrame& f);

    Scene& scene_;
    Camera& camera_;
    History& history_;

    State state_ = State::Idle;
    bool active_ = false;
    int hover_ = -1;
    glm::vec2 cursor_{0.5f};
    bool rawPinchPrev_ = false, pinchLock_ = false, everPresent_ = false;
    float activate_ = 0, deactivate_ = 0, undoHold_ = 0, redoHold_ = 0, cooldown_ = 0, releasedTimer_ = 0, lockout_ = 0;
    std::string toast_;
    float toastAge_ = 99.f;

    // drag bookkeeping
    Scene before_;
    bool dragObject_ = false, scaling_ = false;
    int dragId_ = -1;
    glm::vec3 anchor_{0.f}, planePoint_{0.f}, goal_{0.f};
    float startRotation_ = 0, startYaw_ = 0, goalYaw_ = 0, baseDist_ = 0, baseScale_ = 1, goalScale_ = 1, camBase_ = 0;
    glm::vec2 lastCursor_{0.5f}, dragStart_{0.5f};
    float dragTime_ = 0, stillTime_ = 0;
    bool menu_ = false;
    int menuChoice_ = -1, menuId_ = -1;
    glm::vec2 menuCenter_{0.5f};
};

}  // namespace gs
