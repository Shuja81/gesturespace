#include "gs/protocol.hpp"

#include <algorithm>
#include <cmath>

#include <nlohmann/json.hpp>

namespace gs {
using nlohmann::json;

const char* gestureName(Gesture g) {
    switch (g) {
        case Gesture::OpenPalm: return "OPEN_PALM";
        case Gesture::Pinch: return "PINCH";
        case Gesture::Fist: return "FIST";
        case Gesture::Point: return "POINT";
        case Gesture::Victory: return "VICTORY";
        case Gesture::ThumbsUp: return "THUMBS_UP";
        default: return "NONE";
    }
}

Gesture gestureFromString(const std::string& s) {
    for (Gesture g : {Gesture::OpenPalm, Gesture::Pinch, Gesture::Fist, Gesture::Point, Gesture::Victory, Gesture::ThumbsUp})
        if (s == gestureName(g)) return g;
    return Gesture::None;
}

namespace {
bool num(const json& j, const char* k, double& out) {
    auto it = j.find(k);
    if (it == j.end() || !it->is_number()) return false;
    out = it->get<double>();
    return std::isfinite(out);
}
float clampedF(const json& j, const char* k, float lo, float hi, float def) {
    double v;
    return num(j, k, v) ? std::clamp(static_cast<float>(v), lo, hi) : def;
}
bool boolean(const json& j, const char* k, bool def = false) {
    auto it = j.find(k);
    return it != j.end() && it->is_boolean() ? it->get<bool>() : def;
}
std::string text(const json& j, const char* k, size_t maxLen) {
    auto it = j.find(k);
    if (it == j.end() || !it->is_string()) return {};
    std::string s = it->get<std::string>();
    if (s.size() > maxLen) s.resize(maxLen);
    return s;
}
}  // namespace

ParsedMessage parseMessage(const std::string& raw) {
    ParsedMessage out;
    auto fail = [&](const char* why) {
        out.kind = ParsedMessage::Kind::Invalid;
        out.error = why;
        return out;
    };
    if (raw.empty() || raw.size() > 65000) return fail("bad size");
    json j = json::parse(raw, nullptr, false);
    if (j.is_discarded() || !j.is_object()) return fail("not a JSON object");

    double v, session, seq, ts;
    if (!num(j, "v", v) || v != 1) return fail("unsupported protocol version");
    if (!num(j, "session", session) || !num(j, "seq", seq)) return fail("missing session or seq");
    std::string type = text(j, "type", 16);

    if (type == "command") {
        out.command.session = static_cast<int64_t>(session);
        out.command.seq = static_cast<int64_t>(seq);
        out.command.name = text(j, "command", 32);
        out.command.arg = text(j, "arg", 32);
        out.command.source = text(j, "source", 16);
        if (out.command.name.empty()) return fail("command without a name");
        out.kind = ParsedMessage::Kind::Command;
        return out;
    }
    if (type != "input" || !num(j, "timestamp_ms", ts)) return fail("unknown type or no timestamp");

    InputMessage& m = out.input;
    m.session = static_cast<int64_t>(session);
    m.seq = static_cast<int64_t>(seq);
    m.timestampMs = static_cast<int64_t>(ts);
    m.handDetected = boolean(j, "hand_detected");
    m.cameraOk = boolean(j, "camera_ok", true);
    m.gesture = gestureFromString(text(j, "gesture", 16));
    m.x = clampedF(j, "x", 0, 1, 0.5f);
    m.y = clampedF(j, "y", 0, 1, 0.5f);
    m.pinchActive = boolean(j, "pinch_active");
    m.pinchStrength = clampedF(j, "pinch_strength", 0, 1, 0);
    m.rotation = clampedF(j, "rotation_value", -1, 1, 0);
    m.handScale = clampedF(j, "hand_scale", 0, 10, 0);
    m.confidence = clampedF(j, "tracking_confidence", 0, 1, 0);
    double d;
    m.hasTwoHand = num(j, "two_hand_distance", d);  // null (one hand) is not a number
    m.twoHandDistance = m.hasTwoHand ? std::clamp(static_cast<float>(d), 0.f, 4.f) : 0.f;
    m.secondPinch = boolean(j, "second_pinch");
    m.calibrating = boolean(j, "calibrating");
    m.calibrationProgress = clampedF(j, "calibration_progress", 0, 1, 0);
    m.fps = clampedF(j, "fps", 0, 1000, 0);
    m.brightness = clampedF(j, "brightness", 0, 1, -1);
    m.desktopMode = boolean(j, "desktop");
    m.processingMs = clampedF(j, "processing_ms", 0, 10000, 0);
    m.status = text(j, "status", 120);
    m.profile = text(j, "profile", 40);
    m.voice = text(j, "voice", 60);

    auto lm = j.find("landmarks");
    if (lm != j.end() && lm->is_array()) {
        for (const auto& hand : *lm) {
            if (m.landmarks.size() >= 2) break;
            if (!hand.is_array() || hand.size() != 21) continue;
            std::vector<glm::vec2> pts;
            bool ok = true;
            for (const auto& p : hand) {
                if (!p.is_array() || p.size() != 2 || !p[0].is_number() || !p[1].is_number()) { ok = false; break; }
                pts.emplace_back(std::clamp(p[0].get<float>(), -1.f, 2.f), std::clamp(p[1].get<float>(), -1.f, 2.f));
            }
            if (ok) m.landmarks.push_back(std::move(pts));
        }
    }
    out.kind = ParsedMessage::Kind::Input;
    return out;
}

bool SequenceFilter::accept(int64_t session, int64_t seq) {
    if (session != session_) {
        session_ = session;
        last_ = seq;
        return true;
    }
    if (seq <= last_) {
        ++dropped_;
        return false;
    }
    last_ = seq;
    return true;
}

}  // namespace gs
