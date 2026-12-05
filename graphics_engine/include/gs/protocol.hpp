#pragma once
// Wire protocol between the Python vision engine and this app. See documentation/architecture/PROTOCOL.md.
#include <cstdint>
#include <string>
#include <vector>

#include <glm/vec2.hpp>

namespace gs {

enum class Gesture { None, OpenPalm, Pinch, Fist, Point, Victory, ThumbsUp };

const char* gestureName(Gesture g);
Gesture gestureFromString(const std::string& s);  // unknown names become None

struct InputMessage {
    int64_t session = 0, seq = 0, timestampMs = 0;
    bool handDetected = false, cameraOk = true;
    Gesture gesture = Gesture::None;
    float x = 0.5f, y = 0.5f;  // 0..1, origin top-left, mirrored like a mirror
    bool pinchActive = false;
    float pinchStrength = 0, rotation = 0 /* -1..1 = -180..180 deg */, handScale = 0, confidence = 0;
    bool hasTwoHand = false;
    float twoHandDistance = 0;
    bool secondPinch = false;
    bool calibrating = false;
    float calibrationProgress = 0, fps = 0, processingMs = 0;
    float brightness = -1;  // camera image brightness 0..1, -1 = unknown
    bool desktopMode = false;
    std::string status, profile, voice;
    std::vector<std::vector<glm::vec2>> landmarks;  // up to two hands of 21 points
};

struct CommandMessage {
    int64_t session = 0, seq = 0;
    std::string name, arg, source;
};

struct ParsedMessage {
    enum class Kind { Invalid, Input, Command } kind = Kind::Invalid;
    InputMessage input;
    CommandMessage command;
    std::string error;
};

// Never throws. Rejects wrong versions, wrong types and missing required fields; clamps ranges.
ParsedMessage parseMessage(const std::string& text);

// Drops duplicated and out-of-order packets. A new session id (sender restarted) resets it.
class SequenceFilter {
public:
    bool accept(int64_t session, int64_t seq);
    int64_t dropped() const { return dropped_; }

private:
    int64_t session_ = 0, last_ = 0, dropped_ = 0;
};

}  // namespace gs
