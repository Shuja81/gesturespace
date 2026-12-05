#pragma once
#include <algorithm>
#include <cmath>

#include <glm/glm.hpp>
#include <glm/gtc/matrix_transform.hpp>

namespace gs {

struct Ray {
    glm::vec3 origin{0.f}, dir{0.f, 0.f, -1.f};
};

// Orbit camera. Pure maths (no OpenGL), so it can be unit-tested.
class Camera {
public:
    float yaw = 0.0f, pitch = 0.56f, distance = 11.5f;
    glm::vec3 target{0.f, 0.7f, 0.f};
    float shiftX = 0.f;  // sideways lens shift in NDC, keeps the scene clear of the side panel
    float fovDeg = 45.f, aspect = 16.f / 9.f, nearZ = 0.1f, farZ = 120.f;

    void reset() { *this = Camera(); }

    glm::vec3 position() const {
        return target + distance * glm::vec3(std::cos(pitch) * std::sin(yaw), std::sin(pitch), std::cos(pitch) * std::cos(yaw));
    }
    glm::vec3 forward() const { return glm::normalize(target - position()); }
    glm::mat4 view() const { return glm::lookAt(position(), target, glm::vec3(0, 1, 0)); }
    glm::mat4 proj() const {
        return glm::translate(glm::mat4(1.f), glm::vec3(shiftX, 0.f, 0.f)) * glm::perspective(glm::radians(fovDeg), aspect, nearZ, farZ);
    }

    // ndc: x and y in [-1, 1], y up.
    Ray ray(glm::vec2 ndc) const {
        glm::mat4 inv = glm::inverse(proj() * view());
        glm::vec4 a = inv * glm::vec4(ndc, -1.f, 1.f), b = inv * glm::vec4(ndc, 1.f, 1.f);
        glm::vec3 p0 = glm::vec3(a) / a.w, p1 = glm::vec3(b) / b.w;
        return {p0, glm::normalize(p1 - p0)};
    }

    void orbit(float dYaw, float dPitch) {
        yaw += dYaw;
        pitch = std::clamp(pitch + dPitch, 0.08f, 1.45f);
    }
    void zoom(float factor) { distance = std::clamp(distance * factor, 4.f, 30.f); }
    void pan(float dx, float dy) {
        glm::vec3 right = glm::normalize(glm::cross(forward(), glm::vec3(0, 1, 0)));
        target += (right * -dx + glm::vec3(0, 1, 0) * dy) * distance * 0.0012f;
        target = glm::clamp(target, glm::vec3(-6, 0, -5), glm::vec3(6, 4, 5));
    }
};

}  // namespace gs
