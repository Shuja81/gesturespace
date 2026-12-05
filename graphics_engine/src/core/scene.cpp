#include "gs/scene.hpp"

#include <algorithm>
#include <cmath>
#include <limits>

#include <glm/gtc/matrix_transform.hpp>
#include <nlohmann/json.hpp>

namespace gs {

static const char* kShapeNames[kShapeCount] = {"cube", "sphere", "pyramid", "torus", "cylinder", "cone"};

const char* shapeName(Shape s) { return kShapeNames[static_cast<int>(s)]; }

bool shapeFromName(const std::string& name, Shape& out) {
    for (int i = 0; i < kShapeCount; ++i)
        if (name == kShapeNames[i]) { out = static_cast<Shape>(i); return true; }
    return false;
}

glm::vec3 halfExtents(Shape s) {
    switch (s) {
        case Shape::Cube: return {0.7f, 0.7f, 0.7f};
        case Shape::Sphere: return {0.8f, 0.8f, 0.8f};
        case Shape::Pyramid: return {0.85f, 0.7f, 0.85f};
        case Shape::Torus: return {1.0f, 0.3f, 1.0f};
        case Shape::Cylinder: return {0.6f, 0.7f, 0.6f};
        case Shape::Cone: return {0.75f, 0.7f, 0.75f};
    }
    return glm::vec3(0.7f);
}

glm::mat4 Object::model() const {
    glm::mat4 m = glm::translate(glm::mat4(1.f), pos);
    m = glm::rotate(m, yaw, glm::vec3(0, 1, 0));
    return glm::scale(m, glm::vec3(scale));
}

const std::vector<NamedColour>& palette() {
    static const std::vector<NamedColour> p = {
        {"red", {0.90f, 0.22f, 0.22f}},    {"orange", {0.96f, 0.56f, 0.15f}}, {"yellow", {0.95f, 0.82f, 0.20f}},
        {"green", {0.25f, 0.75f, 0.38f}},  {"blue", {0.22f, 0.50f, 0.92f}},   {"purple", {0.58f, 0.34f, 0.85f}},
        {"white", {0.93f, 0.93f, 0.93f}},  {"grey", {0.52f, 0.54f, 0.58f}},
    };
    return p;
}

int Scene::add(Shape s, glm::vec3 pos, glm::vec3 colour) {
    Object o;
    o.id = nextId++;
    o.shape = s;
    o.pos = pos;
    o.colour = colour;
    clamp(o);
    objects.push_back(o);
    return o.id;
}

bool Scene::remove(int id) {
    auto it = std::find_if(objects.begin(), objects.end(), [&](const Object& o) { return o.id == id; });
    if (it == objects.end()) return false;
    objects.erase(it);
    if (selected == id) selected = -1;
    return true;
}

int Scene::duplicate(int id) {
    const Object* src = find(id);
    if (!src || objects.size() >= 40) return -1;
    Object copy = *src;
    copy.id = nextId++;
    copy.pos += glm::vec3(1.2f, 0.f, 0.8f);
    clamp(copy);
    objects.push_back(copy);
    return copy.id;
}

Object* Scene::find(int id) {
    for (auto& o : objects) if (o.id == id) return &o;
    return nullptr;
}
const Object* Scene::find(int id) const { return const_cast<Scene*>(this)->find(id); }

int Scene::pick(const Ray& ray, float* distance) const {
    int best = -1;
    float bestT = std::numeric_limits<float>::max();
    for (const auto& o : objects) {
        // Slab test against the object's box in its own (rotated, scaled) space.
        glm::mat4 inv = glm::inverse(o.model());
        glm::vec3 p = glm::vec3(inv * glm::vec4(ray.origin, 1.f)), d = glm::vec3(inv * glm::vec4(ray.dir, 0.f));
        glm::vec3 h = halfExtents(o.shape);
        float t0 = 0.f, t1 = std::numeric_limits<float>::max();
        bool hit = true;
        for (int a = 0; a < 3 && hit; ++a) {
            if (std::fabs(d[a]) < 1e-8f) {
                hit = std::fabs(p[a]) <= h[a];
                continue;
            }
            float ta = (-h[a] - p[a]) / d[a], tb = (h[a] - p[a]) / d[a];
            if (ta > tb) std::swap(ta, tb);
            t0 = std::max(t0, ta);
            t1 = std::min(t1, tb);
            hit = t0 <= t1;
        }
        if (hit && t0 < bestT) { bestT = t0; best = o.id; }
    }
    if (best >= 0 && distance) *distance = bestT;
    return best;
}

void Scene::clamp(Object& o) {
    if (!std::isfinite(o.pos.x) || !std::isfinite(o.pos.y) || !std::isfinite(o.pos.z)) o.pos = glm::vec3(0, 1, 0);
    if (!std::isfinite(o.scale)) o.scale = 1.f;
    if (!std::isfinite(o.yaw)) o.yaw = 0.f;
    o.scale = std::clamp(o.scale, kMinScale, kMaxScale);
    o.pos.x = std::clamp(o.pos.x, -kBoundX, kBoundX);
    o.pos.z = std::clamp(o.pos.z, -kBoundZ, kBoundZ);
    o.pos.y = std::clamp(o.pos.y, o.restY(), kBoundTop);
}

void Scene::clear() {
    objects.clear();
    selected = -1;
    nextId = 1;
}

static const char* kPresetNames[] = {"Showroom", "Stack", "Garden"};
int Scene::presetCount() { return 3; }
const char* Scene::presetName(int i) { return kPresetNames[std::clamp(i, 0, 2)]; }

void Scene::loadPreset(int index) {
    clear();
    const auto& p = palette();
    auto put = [&](Shape s, float x, float z, int colour, float scale = 1.f, float yaw = 0.f) {
        int id = add(s, {x, 0.f, z}, p[colour].rgb);
        Object* o = find(id);
        o->scale = scale;
        o->yaw = yaw;
        o->pos.y = o->restY();
    };
    switch (std::clamp(index, 0, 2)) {
        case 0:
            put(Shape::Cube, -3.5f, 0.f, 4);
            put(Shape::Sphere, -1.2f, 0.5f, 0);
            put(Shape::Pyramid, 1.3f, 0.f, 2);
            put(Shape::Torus, 3.6f, 0.4f, 3);
            put(Shape::Cylinder, -2.2f, -2.2f, 5);
            put(Shape::Cone, 2.4f, -2.2f, 1);
            break;
        case 1:
            put(Shape::Cube, 0.f, 0.f, 6, 1.6f);
            put(Shape::Cube, -3.f, 1.f, 4, 1.f, 0.4f);
            put(Shape::Cylinder, 3.f, 1.f, 3, 1.2f);
            put(Shape::Sphere, 0.f, -2.5f, 0, 0.9f);
            break;
        default:
            for (int i = 0; i < 9; ++i) {
                float a = 0.7f * i;
                Shape s = (i % 3 == 0) ? Shape::Cone : (i % 3 == 1) ? Shape::Sphere : Shape::Pyramid;
                put(s, 4.8f * std::cos(a) * (0.5f + 0.06f * i), 3.2f * std::sin(a) * (0.5f + 0.06f * i), i % 8, 0.6f + 0.08f * i, a);
            }
            break;
    }
}

std::string Scene::toJson() const {
    nlohmann::json j;
    j["version"] = 1;
    j["selected"] = selected;
    j["next_id"] = nextId;
    for (const auto& o : objects)
        j["objects"].push_back({{"id", o.id}, {"shape", shapeName(o.shape)}, {"pos", {o.pos.x, o.pos.y, o.pos.z}},
                                {"yaw", o.yaw}, {"scale", o.scale}, {"colour", {o.colour.r, o.colour.g, o.colour.b}}});
    if (objects.empty()) j["objects"] = nlohmann::json::array();
    return j.dump(2);
}

bool Scene::fromJson(const std::string& text) {
    try {
        auto j = nlohmann::json::parse(text, nullptr, false);
        if (j.is_discarded() || !j.is_object() || j.value("version", 0) != 1 || !j["objects"].is_array()) return false;
        Scene fresh;
        for (const auto& e : j["objects"]) {
            Object o;
            if (!shapeFromName(e.at("shape").get<std::string>(), o.shape)) return false;
            o.id = e.at("id").get<int>();
            auto p = e.at("pos"), c = e.at("colour");
            o.pos = {p.at(0).get<float>(), p.at(1).get<float>(), p.at(2).get<float>()};
            o.colour = glm::clamp(glm::vec3(c.at(0).get<float>(), c.at(1).get<float>(), c.at(2).get<float>()), 0.f, 1.f);
            o.yaw = e.at("yaw").get<float>();
            o.scale = e.at("scale").get<float>();
            if (o.id <= 0 || fresh.find(o.id) || fresh.objects.size() >= 200) return false;
            clamp(o);
            fresh.objects.push_back(o);
            fresh.nextId = std::max(fresh.nextId, o.id + 1);
        }
        int sel = j.value("selected", -1);
        fresh.selected = fresh.find(sel) ? sel : -1;
        *this = std::move(fresh);
        return true;
    } catch (const nlohmann::json::exception&) {
        return false;
    }
}

void History::push(const Scene& before) {
    undo_.push_back(before);
    if (undo_.size() > kLimit) undo_.erase(undo_.begin());
    redo_.clear();
}

static void restore(Scene& current, Scene&& snapshot) {
    int keepNext = std::max(current.nextId, snapshot.nextId);  // ids are never reused
    current = std::move(snapshot);
    current.nextId = keepNext;
    if (!current.find(current.selected)) current.selected = -1;
}

bool History::undo(Scene& current) {
    if (undo_.empty()) return false;
    redo_.push_back(current);
    Scene s = std::move(undo_.back());
    undo_.pop_back();
    restore(current, std::move(s));
    return true;
}

bool History::redo(Scene& current) {
    if (redo_.empty()) return false;
    undo_.push_back(current);
    Scene s = std::move(redo_.back());
    redo_.pop_back();
    restore(current, std::move(s));
    return true;
}

}  // namespace gs
