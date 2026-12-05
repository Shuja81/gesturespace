#pragma once
#include <string>
#include <vector>

#include "gs/camera.hpp"
#include "gs/interaction.hpp"
#include "gs/scene.hpp"

namespace gs {

// Records the input stream (not the results), then replays it into the same starting scene.
class Recorder {
public:
    struct Frame { float dt; InputFrame input; };

    void startRecording(const Scene& scene, const Camera& camera, bool active);
    void capture(const InputFrame& f, float dt);  // call once per frame while recording
    void stopRecording();
    bool recording() const { return recording_; }

    // Restores the starting scene and camera. Returns false if nothing was recorded.
    bool startPlayback(Scene& scene, Camera& camera, InteractionController& controller, History& history);
    bool nextFrame(Frame& out);  // false when the replay has finished
    void stopPlayback() { playing_ = false; }
    bool playing() const { return playing_; }

    size_t frameCount() const { return frames_.size(); }
    float duration() const;
    float progress() const { return frames_.empty() ? 0.f : static_cast<float>(cursor_) / frames_.size(); }

    std::string toJson() const;
    bool fromJson(const std::string& text);

private:
    static constexpr size_t kMaxFrames = 36000;  // ten minutes at 60 fps
    std::vector<Frame> frames_;
    Scene startScene_;
    Camera startCamera_;
    bool startActive_ = true, recording_ = false, playing_ = false, hasRecording_ = false;
    size_t cursor_ = 0;
};

}  // namespace gs
