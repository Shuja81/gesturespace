#include "gs/interaction.hpp"

#include <algorithm>
#include <cmath>

namespace gs {

const char* stateName(State s) {
    switch (s) {
        case State::Idle: return "IDLE";
        case State::Hover: return "HOVER";
        case State::Selected: return "SELECTED";
        case State::Dragging: return "DRAGGING";
        case State::Released: return "RELEASED";
        case State::TrackingLost: return "TRACKING LOST";
    }
    return "?";
}

static float wrapUnit(float v) {  // wrap a -1..1 angle difference
    while (v > 1.f) v -= 2.f;
    while (v < -1.f) v += 2.f;
    return v;
}

void InteractionController::setActive(bool on) {
    active_ = on;
    activate_ = deactivate_ = 0;
    if (!on && dragging()) endDrag(true);
    if (!on) state_ = State::Idle;
}

void InteractionController::sceneReplaced() {
    state_ = active_ ? State::Hover : State::Idle;
    hover_ = -1;
    scaling_ = false;
    dragId_ = -1;
    pinchLock_ = true;  // the pinch that was held must be released before another grab
}

std::string InteractionController::actionLabel() const {
    switch (state_) {
        case State::Idle: return (active_ || autoActivate) ? "Show your hand to the camera, or use the mouse" : "Hold an open palm to start";
        case State::TrackingLost: return "Tracking lost: relax your hand to continue";
        case State::Dragging:
            if (menu_) return "Menu: move toward an option, release to choose";
            if (!dragObject_) return scaling_ ? "Zooming camera" : "Orbiting camera";
            return scaling_ ? "Scaling object (two hands)" : "Moving object, twist wrist to rotate";
        case State::Released: return "Released";
        case State::Selected: return "Object selected: pinch to move it";
        case State::Hover: return hover_ >= 0 ? "Pinch to grab" : "Move over an object";
    }
    return "";
}

void InteractionController::update(const InputFrame& f, float dt) {
    dt = std::clamp(dt, 0.f, 0.1f);
    toastAge_ += dt;
    cooldown_ = std::max(0.f, cooldown_ - dt);
    releasedTimer_ = std::max(0.f, releasedTimer_ - dt);

    if (!f.present) {
        onLost();
        rawPinchPrev_ = false;
        return;
    }
    everPresent_ = true;
    cursor_ = f.cursor;
    const bool hand = !f.mouse;

    if (state_ == State::TrackingLost) {
        // Safe re-acquisition: the hand must stay un-pinched for a moment before control returns.
        lockout_ = f.pinch ? tune::kReacquireSeconds : lockout_ - dt;
        if (lockout_ <= 0) state_ = (active_ || !hand) ? State::Hover : State::Idle;
        rawPinchPrev_ = f.pinch;
        hover_ = -1;
        return;
    }

    if (hand && !active_ && autoActivate) {
        active_ = true;
        activate_ = 0;
    }
    if (hand && !active_) {
        activate_ = f.gesture == Gesture::OpenPalm ? activate_ + dt : 0.f;
        if (activate_ >= tune::kActivateSeconds) {
            active_ = true;
            activate_ = 0;
            pinchLock_ = true;
            showToast("Interaction mode ON");
        }
        state_ = State::Idle;
        hover_ = -1;
        rawPinchPrev_ = f.pinch;
        return;
    }

    if (pinchLock_ && !f.pinch) pinchLock_ = false;
    const bool rise = f.pinch && !rawPinchPrev_;
    rawPinchPrev_ = f.pinch;

    if (state_ == State::Dragging) {
        updateDrag(f, dt);
        return;
    }

    if (hand) {
        dwellCommands(f, dt);
        // A held fist leaves interaction mode (a quick fist while dragging only cancels).
        deactivate_ = (f.gesture == Gesture::Fist && !autoActivate) ? deactivate_ + dt : 0.f;
        if (deactivate_ >= tune::kDeactivateSeconds) {
            setActive(false);
            showToast("Interaction mode OFF");
            return;
        }
    }

    hover_ = f.overUI ? -1 : scene_.pick(cursorRay(f.cursor));
    if (rise && !f.overUI && !pinchLock_) {
        ++stats.selectionAttempts;
        if (hover_ >= 0) {
            scene_.selected = hover_;
            if (expectedTarget < 0 || hover_ == expectedTarget) ++stats.selectionCorrect;
            else ++stats.errors;
            beginObjectDrag(f);
        } else {
            beginCameraDrag(f);
        }
        return;
    }
    if (releasedTimer_ > 0) state_ = State::Released;
    else state_ = (hover_ < 0 && scene_.selected >= 0) ? State::Selected : State::Hover;
}

void InteractionController::dwellCommands(const InputFrame& f, float dt) {
    undoHold_ = (f.gesture == Gesture::ThumbsUp && cooldown_ <= 0) ? undoHold_ + dt : 0.f;
    redoHold_ = (f.gesture == Gesture::Victory && cooldown_ <= 0) ? redoHold_ + dt : 0.f;
    if (undoHold_ >= tune::kUndoSeconds) {
        undoHold_ = 0;
        cooldown_ = 1.f;
        showToast(history_.undo(scene_) ? "Undo" : "Nothing to undo");
    } else if (redoHold_ >= tune::kUndoSeconds) {
        redoHold_ = 0;
        cooldown_ = 1.f;
        showToast(history_.redo(scene_) ? "Redo" : "Nothing to redo");
    }
}

glm::vec3 InteractionController::planeHit(const Ray& r) const {
    // Normally slide along the horizontal plane through the grabbed point: the object follows the
    // cursor on the floor and can be carried anywhere (like a 3D editor). When the camera looks
    // almost level that plane is edge-on, so fall back to a plane facing the camera.
    if (std::fabs(r.dir.y) > 0.12f) {
        float t = (planePoint_.y - r.origin.y) / r.dir.y;
        if (t > 0.f) return r.origin + std::min(t, 80.f) * r.dir;
    }
    glm::vec3 n = -camera_.forward();
    float denom = glm::dot(n, r.dir);
    if (std::fabs(denom) < 1e-4f) return planePoint_;
    float t = glm::dot(planePoint_ - r.origin, n) / denom;
    return r.origin + std::clamp(t, 0.f, 80.f) * r.dir;
}

void InteractionController::beginObjectDrag(const InputFrame& f) {
    Object* o = scene_.find(scene_.selected);
    if (!o) return;
    before_ = scene_;
    dragObject_ = true;
    scaling_ = false;
    dragId_ = o->id;
    planePoint_ = o->pos;
    anchor_ = o->pos - planeHit(cursorRay(f.cursor));
    goal_ = o->pos;
    startRotation_ = f.rotation;
    startYaw_ = goalYaw_ = o->yaw;
    goalScale_ = o->scale;
    dragStart_ = lastCursor_ = f.cursor;
    dragTime_ = stillTime_ = 0;
    menu_ = false;
    state_ = State::Dragging;
}

void InteractionController::beginCameraDrag(const InputFrame& f) {
    dragObject_ = false;
    scaling_ = false;
    dragId_ = -1;
    dragStart_ = lastCursor_ = f.cursor;
    dragTime_ = 0;
    camBase_ = camera_.distance;
    state_ = State::Dragging;
}

void InteractionController::endDrag(bool commit) {
    if (dragObject_) {
        Object* o = scene_.find(dragId_);
        if (o) {
            if (commit) {
                // Land exactly on the goal so no motion is lost, then record one undo step.
                o->pos = goal_;
                o->yaw = goalYaw_;
                o->scale = goalScale_;
                Scene::clamp(*o);
                const Object* b = before_.find(dragId_);
                if (b && !b->sameTransform(*o)) {
                    history_.push(before_);
                    ++stats.commits;
                }
            } else if (const Object* b = before_.find(dragId_)) {
                *o = *b;
            }
        }
    } else if (commit && dragTime_ < 0.3f && glm::distance(cursor_, dragStart_) < 0.03f) {
        scene_.selected = -1;  // a quick tap on empty space deselects
    }
    dragObject_ = scaling_ = menu_ = false;
    dragId_ = -1;
    stillTime_ = 0;
    releasedTimer_ = 0.3f;
    state_ = State::Released;
}

float InteractionController::menuProgress() const {
    if (menu_) return 1.f;
    if (!dragging() || !dragObject_) return 0.f;
    return std::clamp((stillTime_ - 0.35f) / (tune::kMenuHoldSeconds - 0.35f), 0.f, 1.f);
}

void InteractionController::openMenu(const InputFrame& f) {
    // The object barely moved: put it back exactly, then let the menu act on it.
    if (Object* o = scene_.find(dragId_)) if (const Object* b = before_.find(dragId_)) *o = *b;
    goal_ = before_.find(dragId_) ? before_.find(dragId_)->pos : goal_;
    menu_ = true;
    menuId_ = dragId_;
    menuCenter_ = f.cursor;
    menuChoice_ = -1;
    showToast("Move toward an option, then release");
}

void InteractionController::updateMenu(const InputFrame& f) {
    glm::vec2 d = f.cursor - menuCenter_;
    if (glm::length(d) < tune::kMenuDeadZone) menuChoice_ = -1;
    else if (std::fabs(d.y) > std::fabs(d.x)) menuChoice_ = d.y < 0 ? 0 : 2;
    else menuChoice_ = d.x > 0 ? 1 : 3;
    if (f.pinch) return;

    const int choice = menuChoice_;
    Object* o = scene_.find(menuId_);
    if (o && choice == 0) {
        history_.push(scene_);
        const auto& pal = palette();
        size_t cur = 0;
        for (size_t i = 0; i < pal.size(); ++i) if (glm::distance(pal[i].rgb, o->colour) < 0.02f) cur = i;
        o->colour = pal[(cur + 1) % pal.size()].rgb;
        showToast(std::string("Colour: ") + pal[(cur + 1) % pal.size()].name);
    } else if (o && choice == 1) {
        history_.push(scene_);
        int id = scene_.duplicate(menuId_);
        if (id >= 0) { scene_.selected = id; showToast("Duplicated"); }
        else showToast("Workspace is full");
    } else if (o && choice == 2) {
        history_.push(scene_);
        scene_.remove(menuId_);
        showToast("Deleted");
    } else {
        showToast("Menu closed");
    }
    menu_ = dragObject_ = scaling_ = false;
    dragId_ = -1;
    menuChoice_ = -1;
    stillTime_ = 0;
    releasedTimer_ = 0.3f;
    state_ = State::Released;
}

void InteractionController::nudgeScale(float factor) {
    if (!dragging() || !dragObject_ || !std::isfinite(factor) || factor <= 0.f) return;
    goalScale_ = std::clamp(goalScale_ * factor, kMinScale, kMaxScale);
    baseScale_ = std::clamp(baseScale_ * factor, kMinScale, kMaxScale);
}

void InteractionController::cancelDrag() {
    if (!dragging()) return;
    if (dragObject_) {
        ++stats.cancels;
        showToast("Cancelled");
    }
    endDrag(false);
    pinchLock_ = true;
}

void InteractionController::updateDrag(const InputFrame& f, float dt) {
    dragTime_ += dt;
    if (f.mouse == false && f.gesture == Gesture::Fist) {
        cancelDrag();
        return;
    }
    if (menu_) {
        updateMenu(f);
        return;
    }
    if (!f.pinch) {
        endDrag(true);
        if (dragId_ < 0 && !dragObject_) showToast("Released");
        return;
    }
    if (!dragObject_) {  // camera drag: orbit with one hand, zoom with two
        if (f.hasTwoHand && f.secondPinch && f.twoHandDistance > 0.02f) {
            if (!scaling_) { scaling_ = true; baseDist_ = f.twoHandDistance; camBase_ = camera_.distance; }
            camera_.distance = std::clamp(camBase_ * baseDist_ / f.twoHandDistance, 4.f, 30.f);
        } else {
            scaling_ = false;
            camera_.orbit(-(f.cursor.x - lastCursor_.x) * 3.4f, (f.cursor.y - lastCursor_.y) * 2.2f);
        }
        lastCursor_ = f.cursor;
        return;
    }
    Object* o = scene_.find(dragId_);
    if (!o) { endDrag(false); return; }

    // Holding perfectly still (no move, twist or second hand) builds toward the menu. Hands only.
    bool still = menuEnabled && !f.mouse && glm::distance(f.cursor, dragStart_) < tune::kMenuStill &&
                 std::fabs(wrapUnit(f.rotation - startRotation_)) * 3.14159265f < 0.1f && !(f.hasTwoHand && f.secondPinch);
    stillTime_ = still ? stillTime_ + dt : 0.f;
    if (stillTime_ >= tune::kMenuHoldSeconds) {
        openMenu(f);
        return;
    }

    if (f.hasTwoHand && f.secondPinch && f.twoHandDistance > 0.02f) {
        if (!scaling_) { scaling_ = true; baseDist_ = f.twoHandDistance; baseScale_ = goalScale_; }
        goalScale_ = std::clamp(baseScale_ * f.twoHandDistance / baseDist_, kMinScale, kMaxScale);
    } else {
        if (scaling_) {  // leaving a two-hand scale: re-anchor so the object does not jump
            scaling_ = false;
            planePoint_ = o->pos;
            anchor_ = o->pos - planeHit(cursorRay(f.cursor));
        }
        goal_ = planeHit(cursorRay(f.cursor)) + anchor_;
        Object probe = *o;
        probe.pos = goal_;
        probe.scale = goalScale_;
        if (snapToGrid && snapStep > 0.01f) {
            probe.pos.x = std::round(probe.pos.x / snapStep) * snapStep;
            probe.pos.z = std::round(probe.pos.z / snapStep) * snapStep;
        }
        Scene::clamp(probe);
        goal_ = probe.pos;
        // Rotation: one axis only (yaw), with a dead zone so hand drift does not spin the object.
        float twist = wrapUnit(f.rotation - startRotation_) * 3.14159265f;
        float mag = std::max(0.f, std::fabs(twist) - tune::kRotateDeadZone);
        goalYaw_ = startYaw_ + std::copysign(mag, twist) * tune::kRotateGain;
    }
    float k = 1.f - std::exp(-tune::kFollowRate * dt);
    o->pos += (goal_ - o->pos) * k;
    o->yaw += (goalYaw_ - o->yaw) * k;
    o->scale += (goalScale_ - o->scale) * k;
    Scene::clamp(*o);
    lastCursor_ = f.cursor;
}

void InteractionController::onLost() {
    hover_ = -1;
    activate_ = deactivate_ = undoHold_ = redoHold_ = 0;
    if (state_ == State::Dragging) {
        // Freeze where the object is, keep it, and make the user relax their hand before grabbing again.
        endDrag(true);
        ++stats.trackingLosses;
        ++stats.errors;
        showToast("Tracking lost: object frozen");
    }
    if (everPresent_ && state_ != State::TrackingLost && state_ != State::Idle) {
        state_ = State::TrackingLost;
        lockout_ = tune::kReacquireSeconds;
    } else if (!active_) {
        state_ = State::Idle;
    }
}

}  // namespace gs
