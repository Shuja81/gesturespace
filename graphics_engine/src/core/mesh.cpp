#include "gs/mesh.hpp"

#include <cmath>

namespace gs {
namespace {
constexpr float kPi = 3.14159265358979f;

struct Builder {
    MeshData m;
    uint32_t vert(glm::vec3 p, glm::vec3 n) {
        m.vertices.push_back({p, n});
        return static_cast<uint32_t>(m.vertices.size() - 1);
    }
    void tri(uint32_t a, uint32_t b, uint32_t c) { m.indices.insert(m.indices.end(), {a, b, c}); }
    // Counter-clockwise triangle with one flat normal.
    void flat(glm::vec3 a, glm::vec3 b, glm::vec3 c) {
        glm::vec3 n = glm::normalize(glm::cross(b - a, c - a));
        tri(vert(a, n), vert(b, n), vert(c, n));
    }
    void quad(glm::vec3 a, glm::vec3 b, glm::vec3 c, glm::vec3 d) {
        flat(a, b, c);
        flat(a, c, d);
    }
};

MeshData cube() {
    Builder b;
    const float h = 0.7f;
    const glm::vec3 p[8] = {{-h, -h, -h}, {h, -h, -h}, {h, h, -h}, {-h, h, -h}, {-h, -h, h}, {h, -h, h}, {h, h, h}, {-h, h, h}};
    b.quad(p[4], p[5], p[6], p[7]);  // +z
    b.quad(p[1], p[0], p[3], p[2]);  // -z
    b.quad(p[5], p[1], p[2], p[6]);  // +x
    b.quad(p[0], p[4], p[7], p[3]);  // -x
    b.quad(p[7], p[6], p[2], p[3]);  // +y
    b.quad(p[0], p[1], p[5], p[4]);  // -y
    return b.m;
}

MeshData sphere() {
    Builder b;
    const int rings = 18, segs = 36;
    const float r = 0.8f;
    for (int i = 0; i <= rings; ++i) {
        float v = kPi * i / rings;
        for (int j = 0; j <= segs; ++j) {
            float u = 2 * kPi * j / segs;
            glm::vec3 n(std::sin(v) * std::cos(u), std::cos(v), std::sin(v) * std::sin(u));
            b.vert(n * r, n);
        }
    }
    for (int i = 0; i < rings; ++i)
        for (int j = 0; j < segs; ++j) {
            uint32_t a = i * (segs + 1) + j, c = a + segs + 1;
            b.tri(a, a + 1, c);
            b.tri(a + 1, c + 1, c);
        }
    return b.m;
}

MeshData pyramid() {
    Builder b;
    const float h = 0.85f, y = 0.7f;
    glm::vec3 a(-h, -y, -h), c(h, -y, -h), d(h, -y, h), e(-h, -y, h), apex(0, y, 0);
    b.flat(e, d, apex);
    b.flat(d, c, apex);
    b.flat(c, a, apex);
    b.flat(a, e, apex);
    b.quad(a, c, d, e);  // base, facing down
    return b.m;
}

MeshData torus() {
    Builder b;
    const int rings = 48, sides = 24;
    const float R = 0.7f, r = 0.3f;
    for (int i = 0; i <= rings; ++i) {
        float u = 2 * kPi * i / rings;
        glm::vec3 c(std::cos(u), 0, std::sin(u));
        for (int j = 0; j <= sides; ++j) {
            float v = 2 * kPi * j / sides;
            glm::vec3 n = c * std::cos(v) + glm::vec3(0, std::sin(v), 0);
            b.vert(c * R + n * r, n);
        }
    }
    for (int i = 0; i < rings; ++i)
        for (int j = 0; j < sides; ++j) {
            uint32_t a = i * (sides + 1) + j, c = a + sides + 1;
            b.tri(a, a + 1, c);
            b.tri(a + 1, c + 1, c);
        }
    return b.m;
}

MeshData cylinder() {
    Builder b;
    const int segs = 40;
    const float r = 0.6f, h = 0.7f;
    for (int j = 0; j <= segs; ++j) {
        float u = 2 * kPi * j / segs;
        glm::vec3 n(std::cos(u), 0, std::sin(u));
        b.vert(n * r + glm::vec3(0, h, 0), n);
        b.vert(n * r - glm::vec3(0, h, 0), n);
    }
    for (int j = 0; j < segs; ++j) {
        uint32_t a = 2 * j;
        b.tri(a, a + 2, a + 1);
        b.tri(a + 2, a + 3, a + 1);
    }
    for (int cap = 0; cap < 2; ++cap) {
        float y = cap ? -h : h, ny = cap ? -1.f : 1.f;
        uint32_t centre = b.vert({0, y, 0}, {0, ny, 0});
        uint32_t first = static_cast<uint32_t>(b.m.vertices.size());
        for (int j = 0; j <= segs; ++j) {
            float u = 2 * kPi * j / segs;
            b.vert({r * std::cos(u), y, r * std::sin(u)}, {0, ny, 0});
        }
        for (int j = 0; j < segs; ++j) cap ? b.tri(centre, first + j, first + j + 1) : b.tri(centre, first + j + 1, first + j);
    }
    return b.m;
}

MeshData cone() {
    Builder b;
    const int segs = 40;
    const float r = 0.75f, h = 0.7f;
    for (int j = 0; j <= segs; ++j) {
        float u = 2 * kPi * j / segs;
        glm::vec3 n = glm::normalize(glm::vec3(std::cos(u) * 2 * h, r, std::sin(u) * 2 * h));
        b.vert({0, h, 0}, n);
        b.vert({r * std::cos(u), -h, r * std::sin(u)}, n);
    }
    for (int j = 0; j < segs; ++j) b.tri(2 * j, 2 * j + 3, 2 * j + 1);
    uint32_t centre = b.vert({0, -h, 0}, {0, -1, 0}), first = static_cast<uint32_t>(b.m.vertices.size());
    for (int j = 0; j <= segs; ++j) {
        float u = 2 * kPi * j / segs;
        b.vert({r * std::cos(u), -h, r * std::sin(u)}, {0, -1, 0});
    }
    for (int j = 0; j < segs; ++j) b.tri(centre, first + j, first + j + 1);
    return b.m;
}
}  // namespace

MeshData makeShape(Shape s) {
    switch (s) {
        case Shape::Cube: return cube();
        case Shape::Sphere: return sphere();
        case Shape::Pyramid: return pyramid();
        case Shape::Torus: return torus();
        case Shape::Cylinder: return cylinder();
        case Shape::Cone: return cone();
    }
    return cube();
}

MeshData makeDisc(float radius, int segments) {
    Builder b;
    uint32_t c = b.vert({0, 0, 0}, {0, 1, 0});
    for (int j = 0; j <= segments; ++j) {
        float u = 2 * kPi * j / segments;
        b.vert({radius * std::cos(u), 0, radius * std::sin(u)}, {0, 1, 0});
    }
    for (int j = 0; j < segments; ++j) b.tri(c, c + 2 + j, c + 1 + j);
    return b.m;
}

MeshData makeRing(float inner, float outer, int segments) {
    Builder b;
    for (int j = 0; j <= segments; ++j) {
        float u = 2 * kPi * j / segments;
        b.vert({inner * std::cos(u), 0, inner * std::sin(u)}, {0, 1, 0});
        b.vert({outer * std::cos(u), 0, outer * std::sin(u)}, {0, 1, 0});
    }
    for (int j = 0; j < segments; ++j) {
        uint32_t a = 2 * j;
        b.tri(a, a + 3, a + 1);
        b.tri(a, a + 2, a + 3);
    }
    return b.m;
}

}  // namespace gs
