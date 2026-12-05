#pragma once
#include <string>
#include <vector>

#include <glm/glm.hpp>

#include "gs/camera.hpp"

namespace gs {

enum class Shape { Cube, Sphere, Pyramid, Torus, Cylinder, Cone };
constexpr int kShapeCount = 6;

const char* shapeName(Shape s);
bool shapeFromName(const std::string& name, Shape& out);
glm::vec3 halfExtents(Shape s);  // meshes are centred on the origin and fit inside these

constexpr float kMinScale = 0.3f, kMaxScale = 3.0f;
constexpr float kBoundX = 7.f, kBoundZ = 5.f, kBoundTop = 6.f;

struct Object {
    int id = 0;
    Shape shape = Shape::Cube;
    glm::vec3 pos{0.f};
    float yaw = 0.f, scale = 1.f;
    glm::vec3 colour{0.8f};

    glm::mat4 model() const;
    float restY() const { return halfExtents(shape).y * scale; }  // centre height when standing on the floor
    bool sameTransform(const Object& o) const {
        return pos == o.pos && yaw == o.yaw && scale == o.scale && colour == o.colour;
    }
};

// The palette used by the colour buttons and by the voice command "make it <colour>".
struct NamedColour { const char* name; glm::vec3 rgb; };
const std::vector<NamedColour>& palette();

class Scene {
public:
    std::vector<Object> objects;
    int selected = -1;
    int nextId = 1;

    int add(Shape s, glm::vec3 pos, glm::vec3 colour);
    bool remove(int id);
    int duplicate(int id);
    Object* find(int id);
    const Object* find(int id) const;
    int pick(const Ray& ray, float* distance = nullptr) const;  // id of the nearest object hit, or -1
    static void clamp(Object& o);                                // keep inside the workspace

    void clear();
    void loadPreset(int index);
    static int presetCount();
    static const char* presetName(int index);

    std::string toJson() const;
    bool fromJson(const std::string& text);  // leaves the scene untouched on failure
};

// Snapshot-based undo/redo. Whole-scene snapshots are tiny and cannot get out of sync.
class History {
public:
    void push(const Scene& before);  // call before changing the scene; clears redo
    bool undo(Scene& current);
    bool redo(Scene& current);
    bool canUndo() const { return !undo_.empty(); }
    bool canRedo() const { return !redo_.empty(); }
    size_t undoCount() const { return undo_.size(); }
    void clear() { undo_.clear(); redo_.clear(); }

private:
    static constexpr size_t kLimit = 100;
    std::vector<Scene> undo_, redo_;
};

}  // namespace gs
