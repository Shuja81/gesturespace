#pragma once
#include <string>
#include <vector>

#include <glad/glad.h>

#include "gs/camera.hpp"
#include "gs/mesh.hpp"
#include "gs/scene.hpp"

namespace app {

// Per-object highlight state, decided by the interaction controller.
enum class Highlight { None, Hover, Selected, Dragging, Scaling };

class Renderer {
public:
    bool init(std::string* error);
    ~Renderer();

    void beginFrame(int width, int height);
    void drawScene(const gs::Scene& scene, const gs::Camera& camera, int hoverId, Highlight activeKind, double time);
    void drawTargetRing(const gs::Camera& camera, glm::vec3 pos, double time);
    bool saveScreenshot(const std::string& path, int width, int height);  // 24-bit BMP

private:
    struct Gpu { GLuint vao = 0, vbo = 0, ebo = 0; GLsizei count = 0; };
    Gpu upload(const gs::MeshData& m);
    void draw(const Gpu& g) const;
    GLuint program_ = 0;
    GLint uViewProj_ = -1, uModel_ = -1, uMode_ = -1, uColour_ = -1, uCam_ = -1, uGlow_ = -1, uTime_ = -1;
    Gpu shapes_[gs::kShapeCount], disc_, ring_, floor_;
};

}  // namespace app
