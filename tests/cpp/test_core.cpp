// Dependency-free unit tests for the GL-free core. Run: gs_tests (exit code 0 = all passed).
#include <cmath>
#include <cstdio>
#include <filesystem>
#include <fstream>
#include <functional>
#include <sstream>
#include <string>
#include <vector>

#include <nlohmann/json.hpp>

#include "gs/camera.hpp"
#include "gs/interaction.hpp"
#include "gs/mesh.hpp"
#include "gs/net.hpp"
#include "gs/protocol.hpp"
#include "gs/recorder.hpp"
#include "gs/scene.hpp"
#include "gs/study.hpp"
#include "gs/tutorial.hpp"

using namespace gs;

static int g_failed = 0, g_checks = 0;
#define CHECK(cond)                                                                   \
    do {                                                                              \
        ++g_checks;                                                                   \
        if (!(cond)) { ++g_failed; std::printf("  FAIL %s:%d  %s\n", __FILE__, __LINE__, #cond); } \
    } while (0)
#define NEAR(a, b, eps) CHECK(std::fabs((a) - (b)) <= (eps))

struct TestCase { const char* name; std::function<void()> fn; };
static std::vector<TestCase>& tests() { static std::vector<TestCase> t; return t; }
struct Reg { Reg(const char* n, std::function<void()> f) { tests().push_back({n, std::move(f)}); } };
#define TEST(name) static void name(); static Reg reg_##name(#name, name); static void name()

static std::string inputJson(int64_t session, int64_t seq, const char* extra = "") {
    std::ostringstream s;
    s << R"({"v":1,"type":"input","session":)" << session << R"(,"seq":)" << seq
      << R"(,"timestamp_ms":1700000000000,"hand_detected":true,"gesture":"PINCH","x":0.25,"y":0.75,"pinch_active":true)" << extra << "}";
    return s.str();
}

// ---------------- protocol ----------------
TEST(protocol_parses_valid_input) {
    auto p = parseMessage(inputJson(5, 1, R"(,"rotation_value":0.5,"two_hand_distance":0.4,"second_pinch":true)"));
    CHECK(p.kind == ParsedMessage::Kind::Input);
    CHECK(p.input.gesture == Gesture::Pinch && p.input.pinchActive && p.input.handDetected);
    NEAR(p.input.x, 0.25f, 1e-6);
    NEAR(p.input.rotation, 0.5f, 1e-6);
    CHECK(p.input.hasTwoHand && p.input.secondPinch);
    NEAR(p.input.twoHandDistance, 0.4f, 1e-6);
}
TEST(protocol_null_two_hand_distance_means_one_hand) {
    auto p = parseMessage(inputJson(5, 1, R"(,"two_hand_distance":null)"));
    CHECK(p.kind == ParsedMessage::Kind::Input && !p.input.hasTwoHand);
}
TEST(protocol_rejects_garbage) {
    for (const char* bad : {"", "nope", "[]", "{}", R"({"v":2,"type":"input","session":1,"seq":1,"timestamp_ms":1})",
                            R"({"v":1,"type":"input","session":"a","seq":1,"timestamp_ms":1})",
                            R"({"v":1,"type":"input","session":1,"seq":1})",
                            R"({"v":1,"type":"launch","session":1,"seq":1,"timestamp_ms":1})",
                            R"({"v":1,"type":"command","session":1,"seq":1})"})
        CHECK(parseMessage(bad).kind == ParsedMessage::Kind::Invalid);
    CHECK(parseMessage(std::string(70000, 'x')).kind == ParsedMessage::Kind::Invalid);
}
TEST(protocol_clamps_and_survives_wrong_types) {
    auto p = parseMessage(inputJson(1, 1, R"(,"x":5,"rotation_value":-9,"tracking_confidence":"high","status":42)"));
    CHECK(p.kind == ParsedMessage::Kind::Input);
    // later duplicate keys win in JSON; build one message with both explicitly
    auto q = parseMessage(R"({"v":1,"type":"input","session":1,"seq":1,"timestamp_ms":1,"x":5,"y":-3,"rotation_value":-9,"tracking_confidence":"high","status":42})");
    CHECK(q.kind == ParsedMessage::Kind::Input);
    NEAR(q.input.x, 1.f, 1e-6);
    NEAR(q.input.y, 0.f, 1e-6);
    NEAR(q.input.rotation, -1.f, 1e-6);
    NEAR(q.input.confidence, 0.f, 1e-6);
    CHECK(q.input.status.empty());
}
TEST(protocol_command_and_landmarks) {
    auto c = parseMessage(R"({"v":1,"type":"command","session":2,"seq":3,"command":"add","arg":"sphere","source":"voice"})");
    CHECK(c.kind == ParsedMessage::Kind::Command && c.command.name == "add" && c.command.arg == "sphere");
    std::string pts = "[";
    for (int i = 0; i < 21; ++i) pts += std::string(i ? "," : "") + "[0.1,0.2]";
    pts += "]";
    auto p = parseMessage(R"({"v":1,"type":"input","session":1,"seq":1,"timestamp_ms":1,"landmarks":[)" + pts + "," + pts + "," + pts + R"(,[[1,2]]]})");
    CHECK(p.input.landmarks.size() == 2 && p.input.landmarks[0].size() == 21);
}
TEST(protocol_sequence_filter) {
    SequenceFilter f;
    CHECK(f.accept(1, 10));
    CHECK(!f.accept(1, 10));
    CHECK(!f.accept(1, 9));
    CHECK(f.accept(1, 11));
    CHECK(f.accept(2, 1));  // sender restarted
    CHECK(!f.accept(2, 1));
    CHECK(f.dropped() == 3);
}
TEST(protocol_gesture_names_round_trip) {
    for (int i = 0; i <= 6; ++i) {
        Gesture g = static_cast<Gesture>(i);
        CHECK(gestureFromString(gestureName(g)) == g);
    }
    CHECK(gestureFromString("DANCE") == Gesture::None);
}
TEST(udp_loopback_round_trip) {
    UdpReceiver rx(0);
    CHECK(rx.ok());
    UdpSender tx(rx.port());
    CHECK(tx.send("one") && tx.send("two"));
    std::vector<std::string> got;
    for (int i = 0; i < 100 && got.size() < 2; ++i) for (auto& s : rx.poll()) got.push_back(s);
    CHECK(got.size() == 2 && got[0] == "one" && got[1] == "two");
    UdpReceiver busy(rx.port());
    CHECK(!busy.ok() && !busy.error().empty());
}

// ---------------- scene ----------------
TEST(scene_picking_rotation_and_scale) {
    Scene s;
    int id = s.add(Shape::Cube, {0, 0.7f, 0}, {1, 1, 1});
    Ray down{{0, 5, 0}, {0, -1, 0}};
    CHECK(s.pick(down) == id);
    Ray miss{{3, 5, 0}, {0, -1, 0}};
    CHECK(s.pick(miss) == -1);
    s.find(id)->scale = 2.f;
    s.find(id)->pos.y = s.find(id)->restY();
    Ray wide{{1.3f, 5, 0}, {0, -1, 0}};
    CHECK(s.pick(wide) == id);
    s.find(id)->yaw = 0.7853982f;  // 45 degrees: the corner now points along x
    Ray corner{{1.9f, 5, 0}, {0, -1, 0}};
    CHECK(s.pick(corner) == id);
    Ray corner2{{2.2f, 5, 0}, {0, -1, 0}};
    CHECK(s.pick(corner2) == -1);
}
TEST(scene_picking_nearest_wins) {
    Scene s;
    int far = s.add(Shape::Cube, {0, 0.7f, -3}, {1, 1, 1});
    int near = s.add(Shape::Cube, {0, 0.7f, 3}, {1, 1, 1});
    Ray r{{0, 0.7f, 10}, {0, 0, -1}};
    CHECK(s.pick(r) == near);
    s.remove(near);
    CHECK(s.pick(r) == far);
}
TEST(scene_clamp_keeps_objects_inside) {
    Scene s;
    int id = s.add(Shape::Sphere, {100, -50, 100}, {1, 1, 1});
    Object& o = *s.find(id);
    CHECK(o.pos.x == kBoundX && o.pos.z == kBoundZ && o.pos.y >= o.restY() - 1e-6f);
    o.scale = 99.f;
    o.pos.x = NAN;
    Scene::clamp(o);
    CHECK(o.scale == kMaxScale && std::isfinite(o.pos.x));
}
TEST(scene_duplicate_remove_and_ids_never_reused) {
    Scene s;
    int a = s.add(Shape::Cone, {0, 1, 0}, {1, 0, 0});
    int b = s.duplicate(a);
    CHECK(b != a && s.objects.size() == 2);
    s.selected = b;
    CHECK(s.remove(b) && s.selected == -1 && !s.remove(b));
    CHECK(s.add(Shape::Cube, {0, 1, 0}, {1, 1, 1}) > b);
    CHECK(s.duplicate(999) == -1);
}
TEST(scene_json_round_trip_and_rejects_bad_files) {
    Scene s;
    s.loadPreset(0);
    s.selected = 2;
    std::string text = s.toJson();
    Scene t;
    CHECK(t.fromJson(text) && t.objects.size() == s.objects.size() && t.selected == 2);
    CHECK(t.toJson() == text);
    Scene keep = t;
    for (const char* bad : {"", "{", "[]", R"({"version":2,"objects":[]})", R"({"version":1,"objects":[{"id":1}]})",
                            R"({"version":1,"objects":[{"id":1,"shape":"cube","pos":[0,0,0],"yaw":0,"scale":1,"colour":[1,1,1]},{"id":1,"shape":"cube","pos":[0,0,0],"yaw":0,"scale":1,"colour":[1,1,1]}]})",
                            R"({"version":1,"objects":[{"id":1,"shape":"banana","pos":[0,0,0],"yaw":0,"scale":1,"colour":[1,1,1]}]})"})
        CHECK(!t.fromJson(bad));
    CHECK(t.toJson() == keep.toJson());  // failed loads change nothing
}
TEST(scene_presets_are_valid) {
    for (int i = 0; i < Scene::presetCount(); ++i) {
        Scene s;
        s.loadPreset(i);
        CHECK(!s.objects.empty());
        for (const auto& o : s.objects) {
            Object copy = o;
            Scene::clamp(copy);
            CHECK(copy.sameTransform(o));
        }
    }
}
TEST(history_undo_redo) {
    Scene s;
    History h;
    int id = s.add(Shape::Cube, {0, 1, 0}, {1, 1, 1});
    h.push(s);
    s.find(id)->pos.x = 3;
    h.push(s);
    s.find(id)->pos.x = 5;
    CHECK(h.undo(s) && s.find(id)->pos.x == 3);
    CHECK(h.undo(s) && s.find(id)->pos.x == 0);
    CHECK(!h.undo(s) && !h.canUndo());
    CHECK(h.redo(s) && s.find(id)->pos.x == 3);
    h.push(s);  // a new edit clears redo
    CHECK(!h.canRedo());
    for (int i = 0; i < 300; ++i) h.push(s);
    CHECK(h.undoCount() == 100);
}
TEST(history_undo_of_add_keeps_ids_unique) {
    Scene s;
    History h;
    h.push(s);
    int a = s.add(Shape::Cube, {0, 1, 0}, {1, 1, 1});
    h.undo(s);
    CHECK(s.objects.empty());
    CHECK(s.add(Shape::Cube, {0, 1, 0}, {1, 1, 1}) > a);
}

// ---------------- camera / mesh ----------------
TEST(camera_ray_hits_target_and_orbit_is_bounded) {
    Camera c;
    Ray r = c.ray({0, 0});
    glm::vec3 toTarget = glm::normalize(c.target - r.origin);
    CHECK(glm::dot(toTarget, r.dir) > 0.999f);
    c.orbit(0, 100);
    CHECK(c.pitch <= 1.45f);
    c.orbit(0, -100);
    CHECK(c.pitch >= 0.08f);
    for (int i = 0; i < 100; ++i) c.zoom(0.5f);
    CHECK(c.distance >= 4.f);
}
TEST(meshes_match_declared_extents) {
    for (int i = 0; i < kShapeCount; ++i) {
        Shape s = static_cast<Shape>(i);
        MeshData m = makeShape(s);
        CHECK(!m.indices.empty() && m.indices.size() % 3 == 0);
        glm::vec3 lo(1e9f), hi(-1e9f);
        for (const auto& v : m.vertices) {
            lo = glm::min(lo, v.pos);
            hi = glm::max(hi, v.pos);
            NEAR(glm::length(v.normal), 1.f, 1e-3);
        }
        for (uint32_t idx : m.indices) CHECK(idx < m.vertices.size());
        glm::vec3 h = halfExtents(s);
        for (int a = 0; a < 3; ++a) { NEAR(hi[a], h[a], 0.02f); NEAR(lo[a], -h[a], 0.02f); }
        // Triangles must face outwards: the geometric normal agrees with the vertex normal.
        int wrong = 0;
        for (size_t t = 0; t + 2 < m.indices.size(); t += 3) {
            const auto &a = m.vertices[m.indices[t]], &b = m.vertices[m.indices[t + 1]], &c = m.vertices[m.indices[t + 2]];
            glm::vec3 n = glm::cross(b.pos - a.pos, c.pos - a.pos);
            if (glm::length(n) > 1e-8f && glm::dot(n, a.normal + b.normal + c.normal) < 0) ++wrong;
        }
        if (wrong) std::printf("  inverted triangles in %s: %d\n", shapeName(s), wrong);
        CHECK(wrong == 0);
    }
}

// ---------------- interaction ----------------
struct Rig {
    Scene scene;
    Camera camera;
    History history;
    InteractionController ctl{scene, camera, history};
    int cube = 0;
    Rig() {
        cube = scene.add(Shape::Cube, {0, 0.7f, 0}, {0.5f, 0.5f, 0.9f});
        ctl.setActive(true);
    }
    glm::vec2 screenOf(glm::vec3 p) const {
        glm::vec4 c = camera.proj() * camera.view() * glm::vec4(p, 1.f);
        glm::vec3 ndc = glm::vec3(c) / c.w;
        return {ndc.x * 0.5f + 0.5f, 0.5f - ndc.y * 0.5f};
    }
    InputFrame hand(glm::vec2 cur, bool pinch, Gesture g = Gesture::None) const {
        InputFrame f;
        f.present = true;
        f.cursor = cur;
        f.pinch = pinch;
        f.gesture = pinch ? Gesture::Pinch : g;
        return f;
    }
    void run(const InputFrame& f, float seconds) {
        for (int i = 0; i < static_cast<int>(seconds * 60); ++i) ctl.update(f, 1.f / 60);
    }
};

TEST(interaction_pinch_drag_release_commits_one_undo_step) {
    Rig r;
    glm::vec2 c = r.screenOf({0, 0.7f, 0});
    r.run(r.hand(c, false, Gesture::OpenPalm), 0.2f);
    CHECK(r.ctl.hoverId() == r.cube && r.ctl.state() == State::Hover);
    r.run(r.hand(c, true), 0.1f);
    CHECK(r.ctl.state() == State::Dragging && r.scene.selected == r.cube);
    glm::vec2 target = r.screenOf({3, 0.7f, 0});
    for (int i = 0; i <= 30; ++i) r.ctl.update(r.hand(c + (target - c) * (i / 30.f), true), 1.f / 60);
    r.run(r.hand(target, true), 0.3f);
    float x = r.scene.find(r.cube)->pos.x;
    CHECK(x > 2.5f && x < 3.5f);
    r.run(r.hand(target, false, Gesture::OpenPalm), 0.1f);
    CHECK(r.ctl.state() != State::Dragging);
    CHECK(r.history.undoCount() == 1 && r.ctl.stats.commits == 1);
    CHECK(r.history.undo(r.scene) && r.scene.find(r.cube)->pos.x == 0.f);
}
TEST(interaction_stays_on_floor_and_inside_bounds) {
    Rig r;
    glm::vec2 c = r.screenOf({0, 0.7f, 0});
    r.run(r.hand(c, true), 0.1f);
    r.run(r.hand({0.99f, 0.01f}, true), 1.5f);
    const Object& o = *r.scene.find(r.cube);
    CHECK(std::fabs(o.pos.x) <= kBoundX + 1e-4f && o.pos.y <= kBoundTop + 1e-4f && o.pos.y >= o.restY() - 1e-4f);
}
TEST(interaction_tracking_loss_freezes_and_requires_relaxed_hand) {
    Rig r;
    glm::vec2 c = r.screenOf({0, 0.7f, 0});
    r.run(r.hand(c, true), 0.1f);
    r.run(r.hand(r.screenOf({2, 0.7f, 0}), true), 0.3f);
    glm::vec3 frozen = r.scene.find(r.cube)->pos;
    InputFrame lost;  // present = false
    r.run(lost, 0.5f);
    CHECK(r.ctl.state() == State::TrackingLost && r.ctl.stats.trackingLosses == 1);
    CHECK(glm::distance(r.scene.find(r.cube)->pos, frozen) < 0.05f);
    // The hand returns still pinching: must not grab or move anything.
    r.run(r.hand(r.screenOf({-3, 0.7f, 0}), true), 0.5f);
    CHECK(r.ctl.state() == State::TrackingLost);
    CHECK(glm::distance(r.scene.find(r.cube)->pos, frozen) < 0.05f);
    r.run(r.hand(c, false, Gesture::OpenPalm), 0.5f);
    CHECK(r.ctl.state() != State::TrackingLost);
}
TEST(interaction_fist_cancels_and_restores) {
    Rig r;
    glm::vec2 c = r.screenOf({0, 0.7f, 0});
    r.run(r.hand(c, true), 0.1f);
    r.run(r.hand(r.screenOf({3, 0.7f, 0}), true), 0.4f);
    CHECK(r.scene.find(r.cube)->pos.x > 1.f);
    r.run(r.hand(c, false, Gesture::Fist), 0.1f);
    CHECK(r.scene.find(r.cube)->pos.x == 0.f && r.ctl.stats.cancels == 1 && !r.history.canUndo());
}
TEST(interaction_activation_by_open_palm_dwell) {
    Rig r;
    r.ctl.autoActivate = false;
    r.ctl.setActive(false);
    glm::vec2 c = r.screenOf({0, 0.7f, 0});
    r.run(r.hand(c, true), 0.5f);  // pinching while inactive does nothing
    CHECK(r.scene.selected == -1 && r.ctl.state() == State::Idle);
    r.run(r.hand(c, false, Gesture::OpenPalm), 0.3f);
    CHECK(!r.ctl.active());
    r.run(r.hand(c, false, Gesture::OpenPalm), 0.5f);
    CHECK(r.ctl.active());
    r.run(r.hand(c, true), 0.2f);  // once active, a pinch on the object grabs it
    CHECK(r.scene.selected == r.cube);
}
TEST(interaction_flickering_palm_never_activates) {
    Rig r;
    r.ctl.autoActivate = false;
    r.ctl.setActive(false);
    glm::vec2 c{0.5f, 0.5f};
    for (int i = 0; i < 120; ++i) r.ctl.update(r.hand(c, false, i % 20 < 14 ? Gesture::OpenPalm : Gesture::None), 1.f / 60);
    CHECK(!r.ctl.active());
}
TEST(interaction_two_hand_scale) {
    Rig r;
    glm::vec2 c = r.screenOf({0, 0.7f, 0});
    r.run(r.hand(c, true), 0.1f);
    InputFrame f = r.hand(c, true);
    f.hasTwoHand = f.secondPinch = true;
    f.twoHandDistance = 0.2f;
    r.run(f, 0.2f);
    f.twoHandDistance = 0.4f;
    r.run(f, 0.6f);
    NEAR(r.scene.find(r.cube)->scale, 2.f, 0.1f);
    f.twoHandDistance = 0.0001f;  // nonsense distance never divides by zero
    r.run(f, 0.2f);
    CHECK(std::isfinite(r.scene.find(r.cube)->scale));
}
TEST(interaction_wrist_rotation_uses_dead_zone_and_one_axis) {
    Rig r;
    glm::vec2 c = r.screenOf({0, 0.7f, 0});
    InputFrame f = r.hand(c, true);
    f.rotation = 0.f;
    r.run(f, 0.2f);
    f.rotation = 0.03f;  // about 5 degrees: inside the dead zone
    r.run(f, 0.4f);
    NEAR(r.scene.find(r.cube)->yaw, 0.f, 1e-3);
    f.rotation = 0.25f;  // 45 degrees
    r.run(f, 0.6f);
    float expected = (0.25f * 3.14159265f - tune::kRotateDeadZone) * tune::kRotateGain;
    NEAR(r.scene.find(r.cube)->yaw, expected, 0.05f);
    f.rotation = -0.95f;  // wrap-around: -171 deg from the start is a small step the other way? 0 -> -0.95
    r.run(f, 0.6f);
    CHECK(std::isfinite(r.scene.find(r.cube)->yaw));
}
TEST(interaction_empty_pinch_orbits_camera_and_tap_deselects) {
    Rig r;
    r.scene.selected = r.cube;
    float yaw0 = r.camera.yaw;
    glm::vec2 empty{0.9f, 0.2f};
    r.run(r.hand(empty, true), 0.1f);
    CHECK(r.ctl.draggingCamera());
    for (int i = 0; i < 30; ++i) r.ctl.update(r.hand(empty + glm::vec2(-0.005f * i, 0.f), true), 1.f / 60);
    r.run(r.hand({0.75f, 0.2f}, false), 0.1f);
    CHECK(r.camera.yaw != yaw0 && r.scene.selected == r.cube && !r.history.canUndo());
    r.run(r.hand(empty, true), 0.1f);
    r.run(r.hand(empty, false), 0.1f);
    CHECK(r.scene.selected == -1);  // slow tap (0.1 s) with no movement: deselect
}
TEST(interaction_ui_blocks_scene) {
    Rig r;
    glm::vec2 c = r.screenOf({0, 0.7f, 0});
    InputFrame f = r.hand(c, true);
    f.overUI = true;
    r.run(f, 0.3f);
    CHECK(r.scene.selected == -1 && r.ctl.hoverId() == -1);
    f.overUI = false;  // sliding off the panel while still pinching must not grab
    r.run(f, 0.3f);
    CHECK(r.scene.selected == -1);
}
TEST(interaction_mouse_needs_no_activation) {
    Rig r;
    r.ctl.setActive(false);
    glm::vec2 c = r.screenOf({0, 0.7f, 0});
    InputFrame f = r.hand(c, true);
    f.mouse = true;
    r.run(f, 0.2f);
    CHECK(r.scene.selected == r.cube);
}
TEST(interaction_thumbs_up_undoes_and_victory_redoes) {
    Rig r;
    r.history.push(r.scene);
    r.scene.find(r.cube)->pos.x = 4.f;
    InputFrame f = r.hand({0.5f, 0.1f}, false, Gesture::ThumbsUp);
    r.run(f, 0.4f);
    CHECK(r.scene.find(r.cube)->pos.x == 4.f);
    r.run(f, 0.4f);
    CHECK(r.scene.find(r.cube)->pos.x == 0.f);
    r.run(r.hand({0.5f, 0.1f}, false, Gesture::Victory), 1.9f);
    CHECK(r.scene.find(r.cube)->pos.x == 4.f);
}
TEST(interaction_selection_stats_track_errors) {
    Rig r;
    int other = r.scene.add(Shape::Sphere, {3, 0.8f, 0}, {1, 0, 0});
    r.ctl.expectedTarget = r.cube;
    r.run(r.hand(r.screenOf({3, 0.8f, 0}), true), 0.1f);
    r.run(r.hand({0.5f, 0.1f}, false), 0.1f);
    r.run(r.hand(r.screenOf({0, 0.7f, 0}), true), 0.1f);
    CHECK(r.ctl.stats.selectionAttempts == 2 && r.ctl.stats.selectionCorrect == 1 && r.ctl.stats.errors == 1);
    (void)other;
}

TEST(interaction_wheel_resize_survives_the_drag_and_snap_to_grid_works) {
    Rig r;
    auto mh = [&](glm::vec2 cc, bool p) { InputFrame f = r.hand(cc, p); f.mouse = true; return f; };  // the wheel is a mouse feature
    glm::vec2 c = r.screenOf({0, 0.7f, 0});
    r.run(mh(c, true), 0.1f);
    r.ctl.nudgeScale(1.5f);
    r.run(mh(c, true), 0.5f);
    NEAR(r.scene.find(r.cube)->scale, 1.5f, 0.02f);  // used to snap back to 1.0
    r.ctl.nudgeScale(100.f);
    r.run(mh(c, true), 0.5f);
    NEAR(r.scene.find(r.cube)->scale, kMaxScale, 0.01f);
    r.run(mh(c, false), 0.1f);
    r.ctl.snapToGrid = true;
    r.ctl.snapStep = 0.5f;
    r.run(mh(c, true), 0.1f);
    r.run(mh(r.screenOf({2.13f, r.scene.find(r.cube)->pos.y, 0.9f}), true), 0.6f);
    r.run(mh(r.screenOf({2.13f, r.scene.find(r.cube)->pos.y, 0.9f}), false), 0.1f);
    const glm::vec3 p = r.scene.find(r.cube)->pos;
    NEAR(std::fmod(std::fabs(p.x), 0.5f) < 0.25f ? std::fmod(std::fabs(p.x), 0.5f) : 0.5f - std::fmod(std::fabs(p.x), 0.5f), 0.f, 1e-3);
    CHECK(p.x > 1.5f);
}

TEST(menu_opens_on_hold_and_picks_by_direction) {
    for (int choice = 0; choice < 4; ++choice) {
        Rig r;
        r.ctl.menuEnabled = true;
        glm::vec2 c = r.screenOf({0, 0.7f, 0});
        r.run(r.hand(c, true), 0.5f);
        CHECK(!r.ctl.menuOpen() && r.ctl.menuProgress() > 0.f && r.ctl.menuProgress() < 1.f);
        r.run(r.hand(c, true), 0.6f);
        CHECK(r.ctl.menuOpen());
        CHECK(r.scene.find(r.cube)->pos.x == 0.f && !r.history.canUndo());  // nothing changed yet
        const glm::vec2 dirs[4] = {{0, -0.12f}, {0.12f, 0}, {0, 0.12f}, {-0.12f, 0}};
        r.run(r.hand(c + dirs[choice], true), 0.1f);
        CHECK(r.ctl.menuChoice() == choice);
        glm::vec3 before = r.scene.find(r.cube)->colour;
        r.run(r.hand(c + dirs[choice], false), 0.1f);
        CHECK(!r.ctl.menuOpen() && r.ctl.state() != State::Dragging);
        if (choice == 0) CHECK(r.scene.find(r.cube)->colour != before && r.history.undoCount() == 1);
        if (choice == 1) CHECK(r.scene.objects.size() == 2 && r.history.undoCount() == 1);
        if (choice == 2) CHECK(r.scene.objects.empty() && r.history.undoCount() == 1);
        if (choice == 3) CHECK(r.scene.objects.size() == 1 && !r.history.canUndo() && r.scene.find(r.cube)->colour == before);
        if (choice < 3) { CHECK(r.history.undo(r.scene)); CHECK(r.scene.objects.size() == 1 && r.scene.find(r.cube)->colour == before); }
    }
}
TEST(menu_never_opens_while_moving_twisting_or_with_mouse) {
    Rig r;
    r.ctl.menuEnabled = true;
    glm::vec2 c = r.screenOf({0, 0.7f, 0});
    for (int i = 0; i < 180; ++i) r.ctl.update(r.hand(c + glm::vec2(0.002f * (i % 40), 0.f), true), 1.f / 60);
    CHECK(!r.ctl.menuOpen());
    r.run(r.hand(c, false), 0.2f);
    InputFrame twist = r.hand(c, true);
    r.run(twist, 0.1f);
    for (int i = 0; i < 120; ++i) { twist.rotation = 0.002f * i; r.ctl.update(twist, 1.f / 60); }
    CHECK(!r.ctl.menuOpen());
    r.run(r.hand(c, false), 0.2f);
    InputFrame mouse = r.hand(c, true);
    mouse.mouse = true;
    r.run(mouse, 2.f);
    CHECK(!r.ctl.menuOpen());
}
TEST(menu_fist_and_tracking_loss_close_it_safely) {
    Rig r;
    r.ctl.menuEnabled = true;
    glm::vec2 c = r.screenOf({0, 0.7f, 0});
    r.run(r.hand(c, true), 1.2f);
    CHECK(r.ctl.menuOpen());
    r.run(r.hand(c + glm::vec2(0.f, 0.12f), false, Gesture::Fist), 0.1f);  // fist while "delete" is highlighted
    CHECK(!r.ctl.menuOpen() && r.scene.objects.size() == 1);
    r.run(r.hand(c, false), 0.6f);
    r.run(r.hand(c, true), 1.2f);
    CHECK(r.ctl.menuOpen());
    InputFrame lost;
    r.run(lost, 0.2f);
    CHECK(!r.ctl.menuOpen() && r.scene.objects.size() == 1 && r.ctl.state() == State::TrackingLost);
}

TEST(tutorial_walks_through_every_lesson_by_actually_doing_it) {
    Rig r;
    r.scene.clear();
    Tutorial t;
    t.start(r.scene, r.history, r.ctl);
    CHECK(t.active() && t.step() == 0 && r.scene.objects.size() == 3);
    const int cube = r.scene.objects[0].id;
    auto tick = [&](const InputFrame& f, float secs) {
        for (int i = 0; i < static_cast<int>(secs * 60); ++i) { r.ctl.update(f, 1.f / 60); t.update(f.present, 1.f / 60, r.scene, r.history, r.ctl); }
    };
    InputFrame none;
    tick(none, 2.f);
    CHECK(t.step() == 0);  // nothing happens without a hand or mouse
    glm::vec2 away = r.screenOf({0, 0.7f, -4});
    tick(r.hand(away, false, Gesture::OpenPalm), 1.f);
    CHECK(t.step() == 1 && t.justAdvanced());
    tick(r.hand({0.9f, 0.9f}, false), 1.f);
    CHECK(t.step() == 1);  // pointer is not on the ring yet
    tick(r.hand(t.cursorTarget(), false), 1.f);
    CHECK(t.step() == 2);
    glm::vec2 c = r.screenOf(r.scene.find(cube)->pos);
    tick(r.hand(c, true), 0.2f);
    CHECK(t.step() == 3);  // grabbed
    glm::vec2 goal = r.screenOf({t.floorTarget().x, 0.7f, t.floorTarget().z});
    for (int i = 0; i <= 40; ++i) { InputFrame f = r.hand(c + (goal - c) * (i / 40.f), true); r.ctl.update(f, 1.f / 60); t.update(true, 1.f / 60, r.scene, r.history, r.ctl); }
    tick(r.hand(goal, true), 0.4f);
    CHECK(t.step() == 3);  // still holding: must let go
    tick(r.hand(goal, false), 0.2f);
    CHECK(t.step() == 4);
    t.skipStep(r.scene, r.history);  // optional lesson skipped
    CHECK(t.step() == 5);
    CHECK(r.history.undo(r.scene));
    t.update(true, 1.f / 60, r.scene, r.history, r.ctl);
    CHECK(t.onLastStep());
    t.finish(r.ctl);
    CHECK(!t.active());
}
TEST(tutorial_rotate_lesson_accepts_keyboard_style_rotation_and_never_overruns) {
    Rig r;
    Tutorial t;
    t.start(r.scene, r.history, r.ctl);
    for (int i = 0; i < 4; ++i) t.skipStep(r.scene, r.history);
    CHECK(t.step() == 4);
    r.scene.objects[0].yaw += 0.8f;  // as Q/E would
    t.update(true, 1.f / 60, r.scene, r.history, r.ctl);
    CHECK(t.step() == 5);
    for (int i = 0; i < 10; ++i) t.skipStep(r.scene, r.history);
    CHECK(t.step() == kLessonCount - 1);
    for (int i = 0; i < kLessonCount; ++i) CHECK(std::string(lessonInfo(i).instruction).size() > 10);
}

// ---------------- recorder ----------------
TEST(recorder_replay_reproduces_result) {
    Rig r;
    Recorder rec;
    rec.startRecording(r.scene, r.camera, true);
    glm::vec2 c = r.screenOf({0, 0.7f, 0}), t = r.screenOf({2, 0.7f, 0});
    std::vector<InputFrame> script;
    for (int i = 0; i < 20; ++i) script.push_back(r.hand(c, false, Gesture::OpenPalm));
    for (int i = 0; i < 20; ++i) script.push_back(r.hand(c, true));
    for (int i = 0; i <= 40; ++i) script.push_back(r.hand(c + (t - c) * (i / 40.f), true));
    for (int i = 0; i < 20; ++i) script.push_back(r.hand(t, false, Gesture::OpenPalm));
    for (auto& f : script) { rec.capture(f, 1.f / 60); r.ctl.update(f, 1.f / 60); }
    rec.stopRecording();
    glm::vec3 finalPos = r.scene.find(r.cube)->pos;
    CHECK(finalPos.x > 1.5f);
    CHECK(rec.startPlayback(r.scene, r.camera, r.ctl, r.history));
    CHECK(r.scene.find(r.cube)->pos.x == 0.f);
    Recorder::Frame fr;
    while (rec.nextFrame(fr)) r.ctl.update(fr.input, fr.dt);
    CHECK(glm::distance(r.scene.find(r.cube)->pos, finalPos) < 1e-4f);
    // save, reload and replay again
    Recorder loaded;
    CHECK(loaded.fromJson(rec.toJson()) && loaded.frameCount() == script.size());
    CHECK(!Recorder().fromJson("garbage") && !Recorder().fromJson(R"({"version":1,"active":true,"scene":{},"camera":[],"frames":[]})"));
}

// ---------------- study ----------------
TEST(study_ids_and_counterbalancing) {
    CHECK(sanitiseParticipant("P01; rm -rf /") == "P01rm-rf");
    CHECK(sanitiseParticipant("../../x,y\n") == "xy");
    CHECK(sanitiseParticipant(std::string(50, 'a')).size() == 16);
    CHECK(suggestedFirstCondition("P01") == Condition::Gesture && suggestedFirstCondition("P02") == Condition::Mouse);
    CHECK(suggestedFirstCondition("P11") == Condition::Gesture);
}
TEST(study_runs_all_tasks_and_writes_csv) {
    namespace fs = std::filesystem;
    fs::path dir = fs::temp_directory_path() / "gs_study_test";
    fs::remove_all(dir);
    Rig r;
    StudyMode study(dir);
    std::string err;
    CHECK(!study.begin("  ", Condition::Gesture, r.scene, r.history, r.ctl, &err) && !err.empty());
    CHECK(study.begin("P07", Condition::Mouse, r.scene, r.history, r.ctl, &err));
    double now = 0;
    auto find = [&](Shape s) { for (auto& o : r.scene.objects) if (o.shape == s) return o.id; return -1; };
    int cube = find(Shape::Cube), sphere = find(Shape::Sphere), pyr = find(Shape::Pyramid);

    study.startTask(0, r.scene, r.ctl, now);
    r.scene.selected = cube;
    study.update(r.scene, r.ctl, now += 2);
    CHECK(!study.taskRunning());

    study.startTask(1, r.scene, r.ctl, now);
    study.update(r.scene, r.ctl, now += 1);
    CHECK(study.taskRunning());
    r.scene.find(cube)->pos = {study.targetPosition().x, 0.7f, study.targetPosition().z};
    study.update(r.scene, r.ctl, now += 1);
    CHECK(!study.taskRunning());

    study.startTask(2, r.scene, r.ctl, now);
    r.scene.find(sphere)->yaw += 1.3f;
    study.update(r.scene, r.ctl, now += 1);
    CHECK(!study.taskRunning());

    study.startTask(3, r.scene, r.ctl, now);
    r.scene.find(pyr)->scale *= 1.6f;
    study.update(r.scene, r.ctl, now += 1);
    CHECK(!study.taskRunning());

    study.startTask(4, r.scene, r.ctl, now);
    r.scene.find(cube)->colour = palette()[0].rgb;
    study.update(r.scene, r.ctl, now += 1);
    CHECK(!study.taskRunning());

    study.startTask(5, r.scene, r.ctl, now);
    study.update(r.scene, r.ctl, now += 1);
    CHECK(study.taskRunning());
    study.noteReset();
    study.update(r.scene, r.ctl, now += 1);
    CHECK(!study.taskRunning());

    std::array<int, 10> sus{5, 1, 5, 1, 5, 1, 5, 1, 5, 1};
    CHECK(study.submitSus(sus, "Liked it, \"mostly\"\nnew line"));
    sus[3] = 9;
    CHECK(!study.submitSus(sus, ""));

    std::ifstream tasks(dir / "tasks.csv"), susf(dir / "sus.csv");
    std::string line;
    int rows = 0;
    std::getline(tasks, line);
    CHECK(line.rfind("participant,condition,task", 0) == 0);
    while (std::getline(tasks, line)) { ++rows; CHECK(line.rfind("P07,mouse,T", 0) == 0 && line.find(",1,") != std::string::npos); }
    CHECK(rows == 6);
    std::getline(susf, line);
    std::getline(susf, line);
    CHECK(line.rfind("P07,mouse,5,1,5,1,5,1,5,1,5,1,\"Liked it, \"\"mostly\"\" new line\"", 0) == 0);
    tasks.close();
    susf.close();
    std::error_code ec;
    fs::remove_all(dir, ec);
}

int main(int argc, char** argv) {
    std::setvbuf(stdout, nullptr, _IONBF, 0);
    for (auto& t : tests()) {
        if (argc > 1 && std::string(t.name).find(argv[1]) == std::string::npos) continue;
        int before = g_failed;
        try { t.fn(); } catch (const std::exception& e) { ++g_failed; std::printf("  EXCEPTION %s\n", e.what()); }
        std::printf("[%s] %s\n", g_failed == before ? " ok " : "FAIL", t.name);
    }
    std::printf("\n%zu tests, %d checks, %d failed\n", tests().size(), g_checks, g_failed);
    return g_failed ? 1 : 0;
}
