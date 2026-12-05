#pragma once
#include <cstdint>
#include <vector>

#include <glm/glm.hpp>

#include "gs/scene.hpp"

namespace gs {

struct Vertex {
    glm::vec3 pos, normal;
};

struct MeshData {
    std::vector<Vertex> vertices;
    std::vector<uint32_t> indices;
};

// CPU-side geometry. Kept free of OpenGL so the shapes can be checked by unit tests.
MeshData makeShape(Shape s);
MeshData makeDisc(float radius, int segments = 48);           // flat, faces +Y, used for shadows
MeshData makeRing(float inner, float outer, int segments = 64);  // flat annulus on the floor

}  // namespace gs
