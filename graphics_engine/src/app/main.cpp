// GestureSpace 3D: graphics application entry point.
#include <glad/glad.h>

#include <GLFW/glfw3.h>

#include <array>
#include <chrono>
#include <cstdio>
#include <cstring>
#include <filesystem>
#include <fstream>
#include <sstream>
#include <thread>

#include <imgui.h>
#include <imgui_impl_glfw.h>
#include <imgui_impl_opengl3.h>
#include <nlohmann/json.hpp>

#include "gs/camera.hpp"
#include "gs/interaction.hpp"
#include "gs/net.hpp"
#include "gs/protocol.hpp"
#include "gs/recorder.hpp"
#include "gs/scene.hpp"
#include "gs/study.hpp"
#include "gs/tutorial.hpp"
#include <imgui_internal.h>
#include "renderer.hpp"

#ifdef _WIN32
#define WIN32_LEAN_AND_MEAN
#undef APIENTRY
#include <windows.h>
#endif

namespace fs = std::filesystem;
using namespace gs;

namespace {

constexpr uint16_t kInputPort = 50555, kControlPort = 50556;
constexpr float kPi = 3.14159265f;
constexpr const char* kVersion = "1.10.0";

// Plain-text log next to the program, for support ("send me logs/app.log").
void logLine(const std::string& text) {
    std::error_code ec;
    fs::create_directories("logs", ec);
    std::ofstream out("logs/app.log", std::ios::app);
    auto t = std::time(nullptr);
    char stamp[32];
    std::strftime(stamp, sizeof stamp, "%Y-%m-%d %H:%M:%S", std::localtime(&t));
    out << stamp << "  " << text << '\n';
}

// The project root is the nearest parent folder that holds vision_engine/main.py.
fs::path findProjectRoot() {
    std::error_code ec;
    fs::path p = fs::current_path(ec);
    for (int i = 0; i < 6 && !p.empty(); ++i, p = p.parent_path())
        if (fs::exists(p / "vision_engine" / "main.py", ec)) return p;
    return {};
}

void beep(int hz) {
#ifdef _WIN32
    std::thread([hz] { Beep(hz, 28); }).detach();  // short cue; off the render thread
#endif
}

double g_scroll = 0.0;
void onScroll(GLFWwindow*, double, double dy) { g_scroll += dy; }

int64_t wallMs() {
    return std::chrono::duration_cast<std::chrono::milliseconds>(std::chrono::system_clock::now().time_since_epoch()).count();
}

ImVec4 rgba(float r, float g, float b, float a = 1.f) { return {r, g, b, a}; }
const ImVec4 kGreen = rgba(0.420f, 0.796f, 0.620f), kAmber = rgba(0.878f, 0.624f, 0.353f), kRed = rgba(0.886f, 0.427f, 0.471f),
             kGrey = rgba(0.604f, 0.647f, 0.706f), kBlue = rgba(0.306f, 0.659f, 0.871f), kText = rgba(0.918f, 0.937f, 0.961f);

void applyTheme(float scale) {
    ImGuiStyle& s = ImGui::GetStyle();
    s = ImGuiStyle();
    s.WindowRounding = 10; s.ChildRounding = 8; s.FrameRounding = 6; s.GrabRounding = 6; s.PopupRounding = 8;
    s.ScrollbarRounding = 8; s.TabRounding = 6;
    s.WindowPadding = {12, 10}; s.FramePadding = {9, 5}; s.ItemSpacing = {8, 7}; s.WindowBorderSize = 1; s.FrameBorderSize = 0;
    s.ScaleAllSizes(scale);
    ImVec4* c = s.Colors;
    c[ImGuiCol_Text] = kText;
    c[ImGuiCol_TextDisabled] = kGrey;
    c[ImGuiCol_WindowBg] = rgba(0.133f, 0.157f, 0.192f, 0.94f);
    c[ImGuiCol_PopupBg] = rgba(0.153f, 0.180f, 0.220f, 0.98f);
    c[ImGuiCol_Border] = rgba(0.196f, 0.231f, 0.282f, 0.95f);
    c[ImGuiCol_FrameBg] = rgba(0.180f, 0.212f, 0.259f);
    c[ImGuiCol_FrameBgHovered] = rgba(0.220f, 0.259f, 0.314f);
    c[ImGuiCol_FrameBgActive] = rgba(0.255f, 0.302f, 0.369f);
    c[ImGuiCol_TitleBg] = c[ImGuiCol_TitleBgActive] = c[ImGuiCol_TitleBgCollapsed] = rgba(0.133f, 0.157f, 0.192f, 0.96f);
    c[ImGuiCol_Button] = rgba(0.220f, 0.390f, 0.520f);
    c[ImGuiCol_ButtonHovered] = rgba(0.265f, 0.510f, 0.680f);
    c[ImGuiCol_ButtonActive] = rgba(0.306f, 0.659f, 0.871f);
    c[ImGuiCol_Header] = rgba(0.180f, 0.212f, 0.259f);
    c[ImGuiCol_HeaderHovered] = rgba(0.220f, 0.259f, 0.314f);
    c[ImGuiCol_HeaderActive] = rgba(0.255f, 0.302f, 0.369f);
    c[ImGuiCol_SliderGrab] = kBlue;
    c[ImGuiCol_SliderGrabActive] = rgba(0.494f, 0.769f, 0.933f);
    c[ImGuiCol_CheckMark] = kBlue;
    c[ImGuiCol_PlotHistogram] = kBlue;
    c[ImGuiCol_Separator] = rgba(0.196f, 0.231f, 0.282f);
}

// ---- tiny drawing helpers --------------------------------------------------------------
float chip(ImDrawList* dl, ImVec2 p, const char* text, ImVec4 col) {
    ImVec2 ts = ImGui::CalcTextSize(text);
    float pad = 9.f * ImGui::GetStyle().FramePadding.x / 9.f, h = ts.y + 8.f;
    ImVec4 bg = col; bg.w = 0.20f;
    dl->AddRectFilled(p, {p.x + ts.x + 2 * pad + 14, p.y + h}, ImGui::GetColorU32(bg), h / 2);
    dl->AddCircleFilled({p.x + pad + 3, p.y + h / 2}, 4.f, ImGui::GetColorU32(col));
    dl->AddText({p.x + pad + 14, p.y + 4.f}, ImGui::GetColorU32(kText), text);
    return ts.x + 2 * pad + 14 + 8;
}

const char* kGestureHelp[][2] = {
    {"Open palm (hold)", "Start interaction mode"},
    {"Pinch on an object", "Grab and move it"},
    {"Twist wrist while pinching", "Rotate the object"},
    {"Second hand pinches", "Scale (hands apart = bigger)"},
    {"Pinch on empty space", "Orbit camera (two hands: zoom)"},
    {"Pinch an object and hold still", "Menu: up colour, right copy, down delete, left close"},
    {"Fist while dragging", "Cancel and put it back"},
    {"Fist (hold)", "Leave interaction mode"},
    {"Thumbs-up (hold)", "Undo"},
    {"Victory sign (hold)", "Redo"},
    {"Pinch a panel button", "Click it"},
};

const char* kSusQuestions[10] = {
    "I think that I would like to use this system frequently.",
    "I found the system unnecessarily complex.",
    "I thought the system was easy to use.",
    "I think that I would need technical support to use this system.",
    "I found the various functions in this system were well integrated.",
    "I thought there was too much inconsistency in this system.",
    "I would imagine that most people would learn to use this system very quickly.",
    "I found the system very cumbersome to use.",
    "I felt very confident using the system.",
    "I needed to learn a lot of things before I could get going with this system.",
};

const int kBones[][2] = {{0, 1}, {1, 2}, {2, 3}, {3, 4}, {0, 5}, {5, 6}, {6, 7}, {7, 8}, {5, 9}, {9, 10}, {10, 11}, {11, 12},
                         {9, 13}, {13, 14}, {14, 15}, {15, 16}, {13, 17}, {17, 18}, {18, 19}, {19, 20}, {0, 17}};

// Small schematic pictures of each gesture (research: picture-style hints beat text and pop-ups).
void drawIcon(ImDrawList* dl, Icon icon, ImVec2 c, float r, ImU32 col) {
    const float t = std::max(2.f, r * 0.13f);
    auto P = [&](float x, float y) { return ImVec2(c.x + x * r, c.y + y * r); };
    switch (icon) {
        case Icon::Hand:
            dl->AddCircle(P(0, 0.35f), r * 0.45f, col, 24, t);
            for (int i = 0; i < 5; ++i) {
                float a = -1.1f + 0.55f * i;
                dl->AddLine(P(0.4f * std::sin(a), 0.1f - 0.4f * std::cos(a)), P(1.0f * std::sin(a), 0.2f - 1.0f * std::cos(a)), col, t);
            }
            break;
        case Icon::Pointer:
            dl->AddCircle(c, r * 0.7f, col, 28, t);
            dl->AddCircleFilled(c, r * 0.16f, col);
            dl->AddLine(P(-1.f, 0), P(-0.45f, 0), col, t);
            dl->AddLine(P(1.f, 0), P(0.45f, 0), col, t);
            break;
        case Icon::Pinch:
            dl->AddLine(P(-0.9f, 0.7f), P(-0.05f, 0.05f), col, t);
            dl->AddLine(P(-0.9f, -0.7f), P(-0.05f, -0.05f), col, t);
            dl->AddCircleFilled(P(0.05f, 0), r * 0.17f, col);
            dl->AddLine(P(0.5f, -0.45f), P(0.8f, -0.7f), col, t);
            dl->AddLine(P(0.6f, 0), P(1.0f, 0), col, t);
            dl->AddLine(P(0.5f, 0.45f), P(0.8f, 0.7f), col, t);
            break;
        case Icon::Drag:
            dl->AddRect(P(-1.f, -0.35f), P(-0.3f, 0.35f), col, 4.f, 0, t);
            dl->AddLine(P(-0.1f, 0), P(0.95f, 0), col, t);
            dl->AddLine(P(0.95f, 0), P(0.6f, -0.3f), col, t);
            dl->AddLine(P(0.95f, 0), P(0.6f, 0.3f), col, t);
            break;
        case Icon::Twist:
            dl->PathArcTo(c, r * 0.75f, -0.5f, 4.3f, 28);
            dl->PathStroke(col, 0, t);
            dl->AddLine(P(0.65f, -0.35f), P(0.95f, -0.75f), col, t);
            dl->AddLine(P(0.65f, -0.35f), P(1.05f, -0.2f), col, t);
            break;
        case Icon::Undo:
            dl->PathArcTo(P(0.1f, 0.1f), r * 0.7f, -1.4f, 2.2f, 24);
            dl->PathStroke(col, 0, t);
            dl->AddLine(P(-0.45f, -0.55f), P(-0.9f, -0.45f), col, t);
            dl->AddLine(P(-0.45f, -0.55f), P(-0.6f, -0.95f), col, t);
            break;
        case Icon::Done:
            dl->AddCircle(c, r * 0.85f, col, 28, t);
            dl->AddLine(P(-0.4f, 0.05f), P(-0.1f, 0.4f), col, t);
            dl->AddLine(P(-0.1f, 0.4f), P(0.5f, -0.3f), col, t);
            break;
    }
}

struct Options {
    int maxFrames = 0;
    std::string screenshot, scenePath;
    int preset = 0;
    bool active = false;
    uint16_t port = kInputPort;
    int shotFrame = 25;
    bool tutorial = false;
    bool startVision = false;
};

class App {
public:
    explicit App(const Options& o)
        : opt_(o), ctl_(scene_, cam_, hist_), study_(fs::path("evaluation") / "data"), rx_(o.port), tx_(kControlPort) {}

    int run();

private:
    // ---- setup / persistence
    bool initWindow();
    bool startVision();
    void stopVision();
    bool visionRunning();
    void loadSettings();
    void saveSettings() const;
    // ---- per frame
    void pollNetwork(double now);
    InputFrame liveFrame(double now);
    void mouseExtras(bool uiWantsMouse);
    void keyboard(double now);
    void drawUi(double now, float dt);
    void drawTopBar(ImDrawList* dl, double now);
    void drawBottomBar(double now);
    void drawPanel(double now);
    void drawHandView();
    void drawStudy(double now);
    void drawOverlays(double now);
    void drawHandCursor(double now);
    void drawSimplePanel();
    void drawTutorialCard(double now);
    void drawNotices(double now);
    void startTutorial();
    void endTutorial(bool completed);
    void setDesktop(bool on);
    void updateDesktopState(double now);
    // ---- actions (shared by mouse, keyboard, voice and gesture UI)
    void applyCommand(const std::string& name, const std::string& arg);
    void addShape(Shape s);
    void resetScene();
    void doUndo();
    void doRedo();
    void deleteSelected();
    void duplicateSelected();
    void setColour(int i);
    void takeScreenshot();
    void toggleRecord();
    void togglePlay();
    void control(const nlohmann::json& j) { tx_.send(j.dump()); }
    void toast(const std::string& s) { ctl_.showToast(s); }
    void pushEdit() { hist_.push(uiBefore_); }

    Options opt_;
    GLFWwindow* win_ = nullptr;
    app::Renderer rend_;
    Scene scene_, uiBefore_;
    Camera cam_;
    History hist_;
    InteractionController ctl_;
    Recorder rec_;
    StudyMode study_;
    UdpReceiver rx_;
    UdpSender tx_;
    SequenceFilter seq_;

    int width_ = 1440, height_ = 860, fbW_ = 0, fbH_ = 0;
    float uiScale_ = 1.f;
    int preset_ = 0;
    bool showHelp_ = false, showPanel_ = true, showPerf_ = false, showHandView_ = true, showStudy_ = false;

    // vision link state
    InputMessage msg_;
    bool haveMsg_ = false;
    double lastMsgTime_ = -100, latencyMs_ = 0, msgRate_ = 0, rateWindowStart_ = 0;
    int rateCount_ = 0, invalid_ = 0, stale_ = 0;
    bool handFrame_ = false, mouseGrab_ = false;
    glm::vec2 lastMouse_{0.f};
    InputFrame frame_;
    double frameMs_ = 16.0;

    // UI state
    float smoothing_ = 0.35f;
    int hand_ = 1;
    bool voice_ = false, snap_ = false, sound_ = false, palmStart_ = false, menu_on_ = false;
    fs::path root_;
#ifdef _WIN32
    HANDLE visionProc_ = nullptr;
#endif
    State prevState_ = State::Idle;
    int prevCommits_ = 0;
    char profile_[32] = "default";
    char participant_[17] = "P01";
    int studyCondition_ = 0;
    std::array<int, 10> sus_{3, 3, 3, 3, 3, 3, 3, 3, 3, 3};
    char comment_[200] = "";
    std::string studyError_;
    bool susDone_ = false;
    std::string status_;
    double keyEditTime_ = -10;
    std::array<bool, GLFW_KEY_LAST + 1> keyPrev_{};
    bool quit_ = false;

    // guided experience
    Tutorial tutorial_;
    bool simpleUi_ = true, tutorialDone_ = false, autoVision_ = true, dwell_ = true, comfort_ = true;
    bool triedVision_ = false, firstRunHandled_ = false, panelBeforeTutorial_ = true;
    bool pendingDesktop_ = false, desktopOn_ = false, wasDesktop_ = false;
    int dwellPhase_ = 0;
    bool dwellArmed_ = true;
    float dwellProgress_ = 0, dwellStill_ = 0, activeSeconds_ = 0, noHandSeconds_ = 0, darkSeconds_ = 0;
    glm::vec2 dwellAnchor_{0.f};
};

// ============================================================================================
bool App::initWindow() {
    if (!glfwInit()) return false;
    glfwWindowHint(GLFW_CONTEXT_VERSION_MAJOR, 3);
    glfwWindowHint(GLFW_CONTEXT_VERSION_MINOR, 3);
    glfwWindowHint(GLFW_OPENGL_PROFILE, GLFW_OPENGL_CORE_PROFILE);
    glfwWindowHint(GLFW_SAMPLES, 4);
    win_ = glfwCreateWindow(width_, height_, (std::string("GestureSpace 3D ") + kVersion).c_str(), nullptr, nullptr);
    if (!win_) return false;
    glfwMakeContextCurrent(win_);
    glfwSwapInterval(1);
    glfwSetScrollCallback(win_, onScroll);  // before ImGui, which chains to it
    if (!gladLoadGLLoader(reinterpret_cast<GLADloadproc>(glfwGetProcAddress))) return false;
    glEnable(GL_MULTISAMPLE);

    IMGUI_CHECKVERSION();
    ImGui::CreateContext();
    ImGuiIO& io = ImGui::GetIO();
    io.IniFilename = nullptr;
    float sx = 1.f, sy = 1.f;
    glfwGetWindowContentScale(win_, &sx, &sy);
    uiScale_ = std::max(1.f, sx);
    const char* fonts[] = {"C:\\Windows\\Fonts\\segoeui.ttf", "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"};
    bool loaded = false;
    for (const char* f : fonts)
        if (!loaded && fs::exists(f)) loaded = io.Fonts->AddFontFromFileTTF(f, 17.f * uiScale_) != nullptr;
    if (!loaded) io.FontGlobalScale = uiScale_;
    applyTheme(uiScale_);
    ImGui_ImplGlfw_InitForOpenGL(win_, true);
    ImGui_ImplOpenGL3_Init("#version 330");
    return true;
}

void App::loadSettings() {
    std::ifstream in("settings.json");
    if (!in) return;
    auto j = nlohmann::json::parse(in, nullptr, false);
    if (j.is_discarded() || !j.is_object()) return;
    try {
        smoothing_ = std::clamp(j.value("smoothing", 0.35f), 0.f, 1.f);
        hand_ = j.value("hand", 1) == 0 ? 0 : 1;
        showHandView_ = j.value("hand_view", true);
        std::string p = j.value("profile", std::string("default"));
        std::snprintf(profile_, sizeof profile_, "%s", p.c_str());
        snap_ = j.value("snap", false);
        sound_ = j.value("sound", false);
        palmStart_ = j.value("palm_start", false);
        menu_on_ = j.value("hold_menu", false);
        tutorialDone_ = j.value("tutorial_done", false);
        simpleUi_ = j.value("simple_ui", true);
        autoVision_ = j.value("auto_vision", true);
        dwell_ = j.value("dwell", true);
        comfort_ = j.value("comfort", true);
    } catch (const nlohmann::json::exception&) {}
}

void App::saveSettings() const {
    nlohmann::json j = {{"smoothing", smoothing_}, {"hand", hand_}, {"hand_view", showHandView_}, {"profile", std::string(profile_)}, {"snap", snap_}, {"sound", sound_}, {"palm_start", palmStart_}, {"hold_menu", menu_on_},
                           {"tutorial_done", tutorialDone_}, {"simple_ui", simpleUi_}, {"auto_vision", autoVision_}, {"dwell", dwell_}, {"comfort", comfort_}};
    std::ofstream("settings.json") << j.dump(2);
}

bool App::visionRunning() {
#ifdef _WIN32
    if (!visionProc_) return false;
    DWORD code = 0;
    if (GetExitCodeProcess(visionProc_, &code) && code == STILL_ACTIVE) return true;
    CloseHandle(visionProc_);
    visionProc_ = nullptr;
    logLine("vision engine exited");
#endif
    return false;
}

bool App::startVision() {
#ifdef _WIN32
    if (visionRunning()) return true;
    if (root_.empty()) root_ = findProjectRoot();
    fs::path py = root_ / ".venv" / "Scripts" / "python.exe", dir = root_ / "vision_engine";
    if (root_.empty() || !fs::exists(py)) {
        toast("Run scripts\\setup.ps1 first (Python environment missing)");
        logLine("start vision failed: python environment not found");
        return false;
    }
    std::string cmd = "\"" + py.string() + "\" main.py --no-preview --profile " + std::string(profile_) + (voice_ ? " --voice" : "");
    STARTUPINFOA si{};
    si.cb = sizeof si;
    PROCESS_INFORMATION pi{};
    if (!CreateProcessA(nullptr, cmd.data(), nullptr, nullptr, FALSE, 0, nullptr, dir.string().c_str(), &si, &pi)) {
        toast("Could not start the vision engine");
        logLine("CreateProcess failed: " + std::to_string(GetLastError()));
        return false;
    }
    CloseHandle(pi.hThread);
    visionProc_ = pi.hProcess;
    toast("Starting vision engine...");
    logLine("vision engine started");
    return true;
#else
    toast("Start the vision engine from a terminal");
    return false;
#endif
}

void App::stopVision() {
#ifdef _WIN32
    if (!visionRunning()) return;
    control({{"control", "quit"}});  // polite request first
    if (WaitForSingleObject(visionProc_, 1500) != WAIT_OBJECT_0) TerminateProcess(visionProc_, 0);
    CloseHandle(visionProc_);
    visionProc_ = nullptr;
    logLine("vision engine stopped");
#endif
}

// ---- network -------------------------------------------------------------------------------
void App::pollNetwork(double now) {
    for (const std::string& raw : rx_.poll()) {
        ParsedMessage p = parseMessage(raw);
        if (p.kind == ParsedMessage::Kind::Invalid) { ++invalid_; continue; }
        int64_t session = p.kind == ParsedMessage::Kind::Input ? p.input.session : p.command.session;
        int64_t seq = p.kind == ParsedMessage::Kind::Input ? p.input.seq : p.command.seq;
        if (!seq_.accept(session, seq)) { ++stale_; continue; }
        if (p.kind == ParsedMessage::Kind::Command) {
            applyCommand(p.command.name, p.command.arg);
            continue;
        }
        double age = static_cast<double>(wallMs() - p.input.timestampMs);
        if (age > 1500.0 || age < -1500.0) { ++stale_; continue; }  // too old, or the clocks disagree
        msg_ = std::move(p.input);
        haveMsg_ = true;
        lastMsgTime_ = now;
        latencyMs_ = latencyMs_ == 0 ? std::max(0.0, age) : 0.9 * latencyMs_ + 0.1 * std::max(0.0, age);
        ++rateCount_;
    }
    if (now - rateWindowStart_ >= 1.0) {
        msgRate_ = rateCount_ / (now - rateWindowStart_);
        rateCount_ = 0;
        rateWindowStart_ = now;
    }
}

InputFrame App::liveFrame(double now) {
    InputFrame f;
    bool alive = haveMsg_ && now - lastMsgTime_ < 0.5;
    handFrame_ = alive && msg_.handDetected && msg_.confidence >= 0.4f;
    if (handFrame_) {
        f.present = true;
        f.gesture = msg_.gesture;
        f.cursor = {msg_.x, msg_.y};
        f.pinch = msg_.pinchActive;
        f.rotation = msg_.rotation;
        f.hasTwoHand = msg_.hasTwoHand;
        f.secondPinch = msg_.secondPinch;
        f.twoHandDistance = msg_.twoHandDistance;
        return f;
    }
    // No usable hand: the mouse takes over, if the pointer is in the window.
    double mx, my;
    glfwGetCursorPos(win_, &mx, &my);
    bool inside = mx >= 0 && my >= 0 && mx < width_ && my < height_ && glfwGetWindowAttrib(win_, GLFW_HOVERED);
    f.mouse = true;
    f.present = inside || mouseGrab_;
    f.cursor = {std::clamp(static_cast<float>(mx / width_), 0.f, 1.f), std::clamp(static_cast<float>(my / height_), 0.f, 1.f)};
    f.pinch = mouseGrab_ && glfwGetMouseButton(win_, GLFW_MOUSE_BUTTON_LEFT) == GLFW_PRESS;
    return f;
}

// ---- actions ---------------------------------------------------------------------------------
void App::addShape(Shape s) {
    pushEdit();
    int n = static_cast<int>(scene_.objects.size());
    glm::vec3 pos(-5.f + 1.9f * (n % 6), 0.f, 3.2f - 2.0f * ((n / 6) % 3));
    int id = scene_.add(s, pos, palette()[(n * 3 + 1) % palette().size()].rgb);
    scene_.selected = id;
    toast(std::string("Added ") + shapeName(s));
}

void App::resetScene() {
    pushEdit();
    scene_.loadPreset(preset_);
    ctl_.sceneReplaced();
    study_.noteReset();
    toast("Workspace reset");
}

void App::doUndo() { ctl_.cancelDrag(); toast(hist_.undo(scene_) ? "Undo" : "Nothing to undo"); }
void App::doRedo() { ctl_.cancelDrag(); toast(hist_.redo(scene_) ? "Redo" : "Nothing to redo"); }

void App::deleteSelected() {
    if (scene_.selected < 0) { toast("Select an object first"); return; }
    pushEdit();
    scene_.remove(scene_.selected);
    ctl_.sceneReplaced();
    toast("Deleted");
}

void App::duplicateSelected() {
    if (scene_.selected < 0) { toast("Select an object first"); return; }
    pushEdit();
    int id = scene_.duplicate(scene_.selected);
    if (id < 0) { toast("Workspace is full"); return; }
    scene_.selected = id;
    toast("Duplicated");
}

void App::setColour(int i) {
    Object* o = scene_.find(scene_.selected);
    if (!o) { toast("Select an object first"); return; }
    pushEdit();
    o->colour = palette()[i].rgb;
}

void App::takeScreenshot() {
    auto t = std::time(nullptr);
    char name[64];
    std::strftime(name, sizeof name, "screenshots/GestureSpace3D_%Y%m%d_%H%M%S.bmp", std::localtime(&t));
    // The frame being captured must not contain the UI of this frame, so the capture happens in run().
    status_ = name;
    toast("Screenshot saved");
}

void App::toggleRecord() {
    if (rec_.recording()) { rec_.stopRecording(); toast("Recording stopped (" + std::to_string(rec_.frameCount()) + " frames)"); }
    else if (!rec_.playing()) { rec_.startRecording(scene_, cam_, ctl_.active()); toast("Recording"); }
}

void App::togglePlay() {
    if (rec_.playing()) { rec_.stopPlayback(); toast("Playback stopped"); }
    else if (rec_.startPlayback(scene_, cam_, ctl_, hist_)) toast("Replaying");
    else toast("Nothing recorded yet");
}

void App::applyCommand(const std::string& name, const std::string& arg) {
    if (name == "undo") doUndo();
    else if (name == "redo") doRedo();
    else if (name == "reset") resetScene();
    else if (name == "next_scene") { preset_ = (preset_ + 1) % Scene::presetCount(); resetScene(); toast(std::string("Scene: ") + Scene::presetName(preset_)); }
    else if (name == "delete") deleteSelected();
    else if (name == "duplicate") duplicateSelected();
    else if (name == "reset_camera") { cam_.reset(); toast("Camera reset"); }
    else if (name == "menu") showPanel_ = (arg != "close");
    else if (name == "record") { if (arg == "play") togglePlay(); else if ((arg == "start") != rec_.recording()) toggleRecord(); }
    else if (name == "screenshot") takeScreenshot();
    else if (name == "help") showHelp_ = !showHelp_;
    else if (name == "add") { Shape s; if (shapeFromName(arg, s)) addShape(s); }
    else if (name == "colour") {
        for (size_t i = 0; i < palette().size(); ++i) if (arg == palette()[i].name) setColour(static_cast<int>(i));
    }
}

// ---- mouse / keyboard fallback -----------------------------------------------------------------
void App::mouseExtras(bool uiWantsMouse) {
    static double lx = 0, ly = 0;
    double mx, my;
    glfwGetCursorPos(win_, &mx, &my);
    double dx = mx - lx, dy = my - ly;
    lx = mx; ly = my;
    double scroll = g_scroll;
    g_scroll = 0;
    if (uiWantsMouse) return;
    if (glfwGetMouseButton(win_, GLFW_MOUSE_BUTTON_RIGHT) == GLFW_PRESS) cam_.orbit(static_cast<float>(-dx) * 0.006f, static_cast<float>(dy) * 0.005f);
    if (glfwGetMouseButton(win_, GLFW_MOUSE_BUTTON_MIDDLE) == GLFW_PRESS) cam_.pan(static_cast<float>(dx), static_cast<float>(dy));
    if (scroll != 0) {
        Object* o = scene_.find(scene_.selected);
        if (ctl_.dragging() && ctl_.state() == State::Dragging && o && !ctl_.draggingCamera()) {
            ctl_.nudgeScale(std::pow(1.1f, static_cast<float>(scroll)));  // resize while dragging
        } else {
            cam_.zoom(std::pow(0.9f, static_cast<float>(scroll)));
        }
    }
}

void App::keyboard(double now) {
    auto pressed = [&](int k) {
        bool down = glfwGetKey(win_, k) == GLFW_PRESS, was = keyPrev_[k];
        keyPrev_[k] = down;
        return down && !was;
    };
    auto held = [&](int k) { return glfwGetKey(win_, k) == GLFW_PRESS; };
    if (ImGui::GetIO().WantTextInput) { for (int k = 0; k <= GLFW_KEY_LAST; ++k) keyPrev_[k] = glfwGetKey(win_, k) == GLFW_PRESS; return; }
    bool ctrl = held(GLFW_KEY_LEFT_CONTROL) || held(GLFW_KEY_RIGHT_CONTROL);
    bool shift = held(GLFW_KEY_LEFT_SHIFT) || held(GLFW_KEY_RIGHT_SHIFT);

    if (pressed(GLFW_KEY_F1)) showHelp_ = !showHelp_;
    if (pressed(GLFW_KEY_F2)) takeScreenshot();
    if (pressed(GLFW_KEY_F3)) showPerf_ = !showPerf_;
    if (pressed(GLFW_KEY_F4)) showPanel_ = !showPanel_;
    if (pressed(GLFW_KEY_L)) startTutorial();
    if (pressed(GLFW_KEY_F5)) toggleRecord();
    if (pressed(GLFW_KEY_F6)) togglePlay();
    if (pressed(GLFW_KEY_F11)) {
        static int wx, wy, ww, wh;
        if (glfwGetWindowMonitor(win_)) glfwSetWindowMonitor(win_, nullptr, wx, wy, ww, wh, 0);
        else {
            glfwGetWindowPos(win_, &wx, &wy); glfwGetWindowSize(win_, &ww, &wh);
            GLFWmonitor* m = glfwGetPrimaryMonitor();
            const GLFWvidmode* v = glfwGetVideoMode(m);
            glfwSetWindowMonitor(win_, m, 0, 0, v->width, v->height, v->refreshRate);
        }
    }
    if (pressed(GLFW_KEY_ESCAPE)) {
        if (showHelp_) showHelp_ = false;
        else if (ctl_.dragging()) ctl_.cancelDrag();
        else if (rec_.playing()) rec_.stopPlayback();
        else scene_.selected = -1;
    }
    if (pressed(GLFW_KEY_SPACE)) { ctl_.setActive(!ctl_.active()); toast(ctl_.active() ? "Interaction mode ON" : "Interaction mode OFF"); }
    if (ctrl && pressed(GLFW_KEY_Z)) { if (shift) doRedo(); else doUndo(); }
    if (ctrl && pressed(GLFW_KEY_Y)) doRedo();
    if (ctrl && pressed(GLFW_KEY_D)) duplicateSelected();
    if (pressed(GLFW_KEY_DELETE)) deleteSelected();
    if (pressed(GLFW_KEY_HOME)) { cam_.reset(); toast("Camera reset"); }
    if (!ctrl && pressed(GLFW_KEY_R)) resetScene();
    if (!ctrl && pressed(GLFW_KEY_N)) applyCommand("next_scene", "");
    if (pressed(GLFW_KEY_TAB) && !scene_.objects.empty()) {
        size_t i = 0;
        for (; i < scene_.objects.size(); ++i) if (scene_.objects[i].id == scene_.selected) break;
        scene_.selected = scene_.objects[(i + (shift ? scene_.objects.size() - 1 : 1)) % scene_.objects.size()].id;
    }
    for (int i = 0; i < kShapeCount; ++i) if (pressed(GLFW_KEY_1 + i)) addShape(static_cast<Shape>(i));
    if (pressed(GLFW_KEY_C)) {
        Object* o = scene_.find(scene_.selected);
        if (o) {
            size_t n = palette().size(), cur = 0;
            for (size_t i = 0; i < n; ++i) if (glm::distance(palette()[i].rgb, o->colour) < 0.02f) cur = i;
            setColour(static_cast<int>((cur + 1) % n));
        } else toast("Select an object first");
    }

    // Held keys edit the selected object; one undo step per burst of editing.
    Object* o = scene_.find(scene_.selected);
    const int editKeys[] = {GLFW_KEY_Q, GLFW_KEY_E, GLFW_KEY_EQUAL, GLFW_KEY_MINUS, GLFW_KEY_KP_ADD, GLFW_KEY_KP_SUBTRACT,
                            GLFW_KEY_LEFT, GLFW_KEY_RIGHT, GLFW_KEY_UP, GLFW_KEY_DOWN, GLFW_KEY_PAGE_UP, GLFW_KEY_PAGE_DOWN};
    bool any = false;
    for (int k : editKeys) any = any || held(k);
    if (o && !ctrl && !ctl_.dragging() && any) {
        if (now - keyEditTime_ > 0.5) hist_.push(uiBefore_);
        keyEditTime_ = now;
        float step = 1.f / 60.f;
        if (held(GLFW_KEY_Q)) o->yaw += 1.8f * step;
        if (held(GLFW_KEY_E)) o->yaw -= 1.8f * step;
        if (held(GLFW_KEY_EQUAL) || held(GLFW_KEY_KP_ADD)) o->scale *= 1.f + 1.2f * step;
        if (held(GLFW_KEY_MINUS) || held(GLFW_KEY_KP_SUBTRACT)) o->scale /= 1.f + 1.2f * step;
        glm::vec3 right = glm::normalize(glm::vec3(std::cos(cam_.yaw), 0, -std::sin(cam_.yaw)));
        glm::vec3 fwd = glm::normalize(glm::vec3(-std::sin(cam_.yaw), 0, -std::cos(cam_.yaw)));
        if (held(GLFW_KEY_LEFT)) o->pos -= right * 5.f * step;
        if (held(GLFW_KEY_RIGHT)) o->pos += right * 5.f * step;
        if (held(GLFW_KEY_UP)) o->pos += fwd * 5.f * step;
        if (held(GLFW_KEY_DOWN)) o->pos -= fwd * 5.f * step;
        if (held(GLFW_KEY_PAGE_UP)) o->pos.y += 4.f * step;
        if (held(GLFW_KEY_PAGE_DOWN)) o->pos.y -= 4.f * step;
        Scene::clamp(*o);
    }
}

// ---- UI ---------------------------------------------------------------------------------------
void App::drawTopBar(ImDrawList* dl, double now) {
    float h = 46.f * uiScale_;
    dl->AddRectFilled({0, 0}, {static_cast<float>(width_), h}, IM_COL32(34, 40, 49, 238));
    dl->AddLine({0, h}, {static_cast<float>(width_), h}, IM_COL32(50, 59, 72, 255));
    float x = 16.f * uiScale_, y = 10.f * uiScale_;
    dl->AddText({x, y + 1}, IM_COL32(78, 168, 222, 255), "GestureSpace 3D");
    x += ImGui::CalcTextSize("GestureSpace 3D").x + 22.f * uiScale_;

    bool alive = haveMsg_ && now - lastMsgTime_ < 1.5;
    std::string t;
    if (!alive) x += chip(dl, {x, y}, "Vision engine: offline (mouse active)", kAmber);
    else if (!msg_.cameraOk) x += chip(dl, {x, y}, "Camera: not found", kRed);
    else x += chip(dl, {x, y}, "Camera: OK", kGreen);
    if (alive && msg_.cameraOk) {
        t = handFrame_ ? "Hand: " + std::string(gestureName(msg_.gesture)) : "Hand: not found";
        x += chip(dl, {x, y}, t.c_str(), handFrame_ ? kGreen : kGrey);
    }
    bool on = ctl_.active() || !handFrame_;
    t = handFrame_ ? (ctl_.active() ? "Interaction: ON" : "Interaction: OFF (hold open palm)") : "Input: mouse";
    x += chip(dl, {x, y}, t.c_str(), on ? kGreen : kAmber);
    State st = ctl_.state();
    x += chip(dl, {x, y}, stateName(st), st == State::TrackingLost ? kRed : st == State::Dragging ? kGreen : kBlue);
    if (rec_.recording()) x += chip(dl, {x, y}, "REC", kRed);
    if (rec_.playing()) x += chip(dl, {x, y}, "REPLAY", kBlue);
    if (study_.running()) x += chip(dl, {x, y}, (std::string("Study ") + study_.participant() + " " + conditionName(study_.condition())).c_str(), kBlue);

    char right[96];
    std::snprintf(right, sizeof right, "%.0f fps   input %.0f ms", 1000.0 / std::max(frameMs_, 1.0), latencyMs_ + frameMs_);
    float rw = ImGui::CalcTextSize(right).x;
    float rx = static_cast<float>(width_) - rw - 16.f * uiScale_ - (showPanel_ ? 0.f : 0.f);
    dl->AddText({rx, y + 3}, IM_COL32(154, 165, 180, 255), right);
}

void App::drawBottomBar(double now) {
    float h = 34.f * uiScale_, y = height_ - h;
    ImDrawList* dl = ImGui::GetBackgroundDrawList();
    dl->AddRectFilled({0, y}, {static_cast<float>(width_), static_cast<float>(height_)}, IM_COL32(34, 40, 49, 238));
    dl->AddLine({0, y}, {static_cast<float>(width_), y}, IM_COL32(50, 59, 72, 255));
    std::string a = ctl_.actionLabel();
    if (ctl_.state() == State::Hover && ctl_.hoverId() >= 0) {
        if (const Object* o = scene_.find(ctl_.hoverId())) a = std::string("Pinch to grab the ") + shapeName(o->shape);
    }
    {
        Icon ic = ctl_.state() == State::Dragging ? Icon::Drag : (ctl_.state() == State::Hover && ctl_.hoverId() >= 0) ? Icon::Pinch
                : ctl_.state() == State::Idle ? Icon::Hand : Icon::Pointer;
        drawIcon(dl, ic, {28.f * uiScale_, y + h * 0.5f}, 11.f * uiScale_, IM_COL32(78, 168, 222, 255));
    }
    dl->AddText({50.f * uiScale_, y + 7.f * uiScale_}, ctl_.state() == State::TrackingLost ? IM_COL32(226, 109, 120, 255) : IM_COL32(234, 239, 245, 255), a.c_str());
    const char* hint = "F1 help   Space mode   Ctrl+Z undo   1-6 add   Tab select   F2 screenshot   F5 record";
    dl->AddText({static_cast<float>(width_) - ImGui::CalcTextSize(hint).x - 16.f * uiScale_, y + 7.f * uiScale_}, IM_COL32(154, 165, 180, 255), hint);
    if (ctl_.toastAge() < 2.2f && !ctl_.toast().empty()) {
        float a01 = ctl_.toastAge() > 1.7f ? (2.2f - ctl_.toastAge()) / 0.5f : 1.f;
        ImVec2 ts = ImGui::CalcTextSize(ctl_.toast().c_str());
        float cx = width_ * 0.5f, cy = y - 46.f * uiScale_;
        dl->AddRectFilled({cx - ts.x / 2 - 18, cy - 10}, {cx + ts.x / 2 + 18, cy + ts.y + 10}, IM_COL32(34, 40, 49, static_cast<int>(240 * a01)), 18.f);
        dl->AddRect({cx - ts.x / 2 - 18, cy - 10}, {cx + ts.x / 2 + 18, cy + ts.y + 10}, IM_COL32(78, 168, 222, static_cast<int>(220 * a01)), 18.f);
        dl->AddText({cx - ts.x / 2, cy}, IM_COL32(234, 239, 245, static_cast<int>(255 * a01)), ctl_.toast().c_str());
    }
}

void App::drawHandCursor(double now) {
    if (!handFrame_) return;
    ImDrawList* dl = ImGui::GetForegroundDrawList();
    ImVec2 p(frame_.cursor.x * width_, frame_.cursor.y * height_);
    State st = ctl_.state();
    ImU32 col = !ctl_.active() ? IM_COL32(154, 165, 180, 255)
              : st == State::Dragging ? IM_COL32(107, 203, 158, 255)
              : st == State::TrackingLost ? IM_COL32(226, 109, 120, 255)
              : ctl_.hoverId() >= 0 ? IM_COL32(107, 203, 158, 255) : IM_COL32(234, 239, 245, 255);
    float r = (22.f - 12.f * msg_.pinchStrength) * uiScale_;
    dl->AddCircleFilled(p, r, IM_COL32(234, 239, 245, 26), 32);
    dl->AddCircle(p, r, col, 32, 3.f);
    dl->AddCircleFilled(p, 4.f * uiScale_, col);
    auto arc = [&](float prog, ImU32 c, const char* label) {
        if (prog <= 0.f) return;
        dl->PathArcTo(p, r + 9.f * uiScale_, -kPi / 2, -kPi / 2 + 2 * kPi * std::min(prog, 1.f), 40);
        dl->PathStroke(c, 0, 4.f);
        dl->AddText({p.x + r + 14, p.y - 8}, c, label);
    };
    arc(ctl_.activationProgress(), IM_COL32(78, 168, 222, 255), "Starting...");
    arc(ctl_.deactivationProgress(), IM_COL32(224, 159, 90, 255), "Leaving mode...");
    arc(ctl_.undoProgress(), IM_COL32(224, 159, 90, 255), "Undo");
    arc(ctl_.redoProgress(), IM_COL32(224, 159, 90, 255), "Redo");
    arc(dwellProgress_, IM_COL32(107, 203, 158, 255), "Click");
    if (!ctl_.menuOpen() && ctl_.menuProgress() > 0.f) arc(ctl_.menuProgress(), IM_COL32(78, 168, 222, 255), "Hold for menu");
    if (ctl_.menuOpen()) {
        ImVec2 c(ctl_.menuCenter().x * width_, ctl_.menuCenter().y * height_);
        float R = 78.f * uiScale_;
        dl->AddCircleFilled(c, R + 30.f * uiScale_, IM_COL32(24, 28, 34, 180), 48);
        dl->AddCircle(c, ctl_.menuCenter().x >= 0 ? 0.05f * height_ : 0.f, IM_COL32(154, 165, 180, 120), 32, 2.f);  // dead zone
        const char* names[4] = {"Colour", "Duplicate", "Delete", "Close"};
        ImVec2 off[4] = {{0, -R}, {R, 0}, {0, R}, {-R, 0}};
        for (int i = 0; i < 4; ++i) {
            bool on = ctl_.menuChoice() == i;
            ImVec2 q(c.x + off[i].x, c.y + off[i].y);
            ImVec2 ts = ImGui::CalcTextSize(names[i]);
            ImU32 fill = on ? (i == 2 ? IM_COL32(226, 109, 120, 245) : IM_COL32(78, 168, 222, 245)) : IM_COL32(34, 40, 49, 240);
            dl->AddRectFilled({q.x - ts.x / 2 - 14, q.y - ts.y / 2 - 8}, {q.x + ts.x / 2 + 14, q.y + ts.y / 2 + 8}, fill, 14.f);
            dl->AddText({q.x - ts.x / 2, q.y - ts.y / 2}, on && i != 2 ? IM_COL32(18, 22, 28, 255) : IM_COL32(234, 239, 245, 255), names[i]);
        }
    }
}

void App::drawHandView() {
    if (!showHandView_) return;
    float w = 280.f * uiScale_;
    ImGui::SetNextWindowPos({14.f * uiScale_, height_ - 36.f * uiScale_ - 14.f * uiScale_}, ImGuiCond_Always, {0.f, 1.f});
    ImGui::SetNextWindowSize({w, 0});
    ImGui::Begin("Hand view", &showHandView_, ImGuiWindowFlags_NoResize | ImGuiWindowFlags_NoMove | ImGuiWindowFlags_AlwaysAutoResize);
    ImVec2 p = ImGui::GetCursorScreenPos();
    float cw = w - 2 * ImGui::GetStyle().WindowPadding.x, ch = cw * 0.62f;
    ImDrawList* dl = ImGui::GetWindowDrawList();
    dl->AddRectFilled(p, {p.x + cw, p.y + ch}, IM_COL32(24, 28, 34, 255), 6.f);
    bool alive = haveMsg_ && ImGui::GetTime() - lastMsgTime_ < 1.0;
    ImU32 col = msg_.gesture == Gesture::Pinch ? IM_COL32(107, 203, 158, 255) : IM_COL32(78, 168, 222, 255);
    if (alive) {
        for (const auto& hand : msg_.landmarks) {
            auto pt = [&](int i) { return ImVec2(p.x + hand[i].x * cw, p.y + hand[i].y * ch); };
            for (auto& b : kBones) dl->AddLine(pt(b[0]), pt(b[1]), col, 2.f);
            for (int i = 0; i < 21; ++i) dl->AddCircleFilled(pt(i), 2.5f, IM_COL32(234, 239, 245, 255));
        }
    }
    if (!alive) {
        const char* t = "No vision engine";
        dl->AddText({p.x + (cw - ImGui::CalcTextSize(t).x) / 2, p.y + ch / 2 - 8}, IM_COL32(154, 165, 180, 255), t);
    } else if (msg_.landmarks.empty()) {
        const char* t = "Show your hand";
        dl->AddText({p.x + (cw - ImGui::CalcTextSize(t).x) / 2, p.y + ch / 2 - 8}, IM_COL32(154, 165, 180, 255), t);
    }
    ImGui::Dummy({cw, ch});
    if (alive && msg_.cameraOk) {
        ImGui::TextDisabled("Gesture");
        ImGui::SameLine();
        ImGui::Text("%s", gestureName(msg_.gesture));
        ImGui::ProgressBar(msg_.pinchStrength, {-1, 8.f * uiScale_}, "");
        ImGui::TextDisabled("Confidence %.0f%%   %.0f fps camera", msg_.confidence * 100, msg_.fps);
    }
    ImGui::End();
}

void App::drawOverlays(double now) {
    ImDrawList* dl = ImGui::GetForegroundDrawList();
    float cx = width_ * 0.5f, cy = height_ * 0.5f;
    if (tutorial_.hasCursorTarget()) {  // the glowing ring of the "move the pointer" lesson
        ImVec2 q(tutorial_.cursorTarget().x * width_, tutorial_.cursorTarget().y * height_);
        float pulse = 1.f + 0.08f * static_cast<float>(std::sin(now * 4.0));
        dl->AddCircle(q, 46.f * uiScale_ * pulse, IM_COL32(107, 203, 158, 255), 40, 4.f);
        dl->AddCircle(q, 30.f * uiScale_ * pulse, IM_COL32(107, 203, 158, 115), 40, 2.f);
        if (tutorial_.stepProgress() > 0.f) {
            dl->PathArcTo(q, 54.f * uiScale_, -kPi / 2, -kPi / 2 + 2 * kPi * tutorial_.stepProgress(), 40);
            dl->PathStroke(IM_COL32(234, 239, 245, 255), 0, 4.f);
        }
    }
    auto card = [&](float w, float h) {
        ImGui::GetBackgroundDrawList();  // keep ordering simple
        dl->AddRectFilled({cx - w / 2, cy - h / 2}, {cx + w / 2, cy + h / 2}, IM_COL32(34, 40, 49, 242), 14.f);
        dl->AddRect({cx - w / 2, cy - h / 2}, {cx + w / 2, cy + h / 2}, IM_COL32(50, 59, 72, 255), 14.f, 0, 2.f);
    };
    bool alive = haveMsg_ && now - lastMsgTime_ < 1.5;
    if (alive && msg_.calibrating) {
        float w = 560.f * uiScale_, h = 150.f * uiScale_;
        card(w, h);
        dl->AddText({cx - w / 2 + 28, cy - h / 2 + 20}, IM_COL32(78, 168, 222, 255), "Calibration");
        dl->AddText({cx - w / 2 + 28, cy - h / 2 + 52}, IM_COL32(234, 239, 245, 255), msg_.status.c_str());
        float bx = cx - w / 2 + 28, by = cy + h / 2 - 36, bw = w - 56;
        dl->AddRectFilled({bx, by}, {bx + bw, by + 10}, IM_COL32(50, 59, 72, 255), 5.f);
        dl->AddRectFilled({bx, by}, {bx + bw * msg_.calibrationProgress, by + 10}, IM_COL32(78, 168, 222, 255), 5.f);
    } else if (!haveMsg_ && now < 25.0 && !tutorial_.active() && !visionRunning() && scene_.selected < 0 && !showHelp_ && !study_.running() && !rec_.playing()) {
        float w = 600.f * uiScale_, h = 150.f * uiScale_;
        cx = (width_ - (showPanel_ ? 330.f * uiScale_ : 0.f)) * 0.5f;
        cy = 92.f * uiScale_ + h / 2;
        card(w, h);
        dl->AddText({cx - w / 2 + 26, cy - h / 2 + 18}, IM_COL32(78, 168, 222, 255), "Welcome to GestureSpace 3D");
        dl->AddText({cx - w / 2 + 26, cy - h / 2 + 52}, IM_COL32(234, 239, 245, 255), "Mouse: drag objects, right-drag to orbit, wheel to zoom.");
        dl->AddText({cx - w / 2 + 26, cy - h / 2 + 78}, IM_COL32(234, 239, 245, 255), "Hands: hand tracking starts by itself. Allow camera access if asked.");
        dl->AddText({cx - w / 2 + 26, cy - h / 2 + 110}, IM_COL32(154, 165, 180, 255), "Press F1 for help.");
    } else if (alive && !msg_.cameraOk) {
        float w = 520.f * uiScale_, h = 90.f * uiScale_;
        card(w, h);
        dl->AddText({cx - w / 2 + 28, cy - 20}, IM_COL32(226, 109, 120, 255), "No camera found. Check that it is connected and not in use.");
        dl->AddText({cx - w / 2 + 28, cy + 6}, IM_COL32(154, 165, 180, 255), "You can keep working with the mouse and keyboard.");
    }
    if (rec_.playing()) {
        float w = 240.f * uiScale_, x = cx - w / 2, y = 62.f * uiScale_;
        dl->AddRectFilled({x, y}, {x + w, y + 8}, IM_COL32(50, 59, 72, 255), 4.f);
        dl->AddRectFilled({x, y}, {x + w * rec_.progress(), y + 8}, IM_COL32(78, 168, 222, 255), 4.f);
    }
    if (study_.hasTarget()) {
        // label for the 3D ring
        glm::vec4 c = cam_.proj() * cam_.view() * glm::vec4(study_.targetPosition(), 1.f);
        if (c.w > 0) {
            ImVec2 s((c.x / c.w * 0.5f + 0.5f) * width_, (0.5f - c.y / c.w * 0.5f) * height_ - 40.f * uiScale_);
            dl->AddText({s.x - 26, s.y}, IM_COL32(107, 203, 158, 255), "TARGET");
        }
    }
}

void App::drawPanel(double now) {
    if (!showPanel_) return;
    if (simpleUi_) { drawSimplePanel(); return; }
    float w = 318.f * uiScale_, top = 54.f * uiScale_, bottom = 42.f * uiScale_;
    ImGui::SetNextWindowPos({width_ - w - 10.f * uiScale_, top});
    ImGui::SetNextWindowSize({w, height_ - top - bottom});
    ImGui::Begin("Workspace", &showPanel_, ImGuiWindowFlags_NoMove | ImGuiWindowFlags_NoResize | ImGuiWindowFlags_AlwaysVerticalScrollbar);
    float bw = (ImGui::GetContentRegionAvail().x - 2 * ImGui::GetStyle().ItemSpacing.x) / 3.f;

    if (ImGui::CollapsingHeader("Add object", ImGuiTreeNodeFlags_DefaultOpen)) {
        for (int i = 0; i < kShapeCount; ++i) {
            std::string label = std::string(shapeName(static_cast<Shape>(i))) + "##add";
            label[0] = static_cast<char>(std::toupper(label[0]));
            if (ImGui::Button(label.c_str(), {bw, 0})) addShape(static_cast<Shape>(i));
            if (i % 3 != 2) ImGui::SameLine();
        }
    }
    if (ImGui::CollapsingHeader("Selected object", ImGuiTreeNodeFlags_DefaultOpen)) {
        Object* o = scene_.find(scene_.selected);
        if (!o) ImGui::TextDisabled("Nothing selected. Pinch or click an object.");
        else {
            ImGui::Text("%s #%d", shapeName(o->shape), o->id);
            for (size_t i = 0; i < palette().size(); ++i) {
                ImVec4 c(palette()[i].rgb.r, palette()[i].rgb.g, palette()[i].rgb.b, 1);
                if (ImGui::ColorButton((std::string("##col") + palette()[i].name).c_str(), c, ImGuiColorEditFlags_NoTooltip, {26.f * uiScale_, 26.f * uiScale_})) setColour(static_cast<int>(i));
                if (ImGui::IsItemHovered()) ImGui::SetTooltip("%s", palette()[i].name);
                if (i + 1 < palette().size()) ImGui::SameLine();
            }
            float deg = glm::degrees(o->yaw);
            ImGui::SetNextItemWidth(-1);
            if (ImGui::SliderFloat("##rot", &deg, -180.f, 180.f, "Rotation %.0f deg")) o->yaw = glm::radians(deg);
            if (ImGui::IsItemActivated()) pushEdit();
            ImGui::SetNextItemWidth(-1);
            if (ImGui::SliderFloat("##scale", &o->scale, kMinScale, kMaxScale, "Size %.2fx")) Scene::clamp(*o);
            if (ImGui::IsItemActivated()) pushEdit();
            if (ImGui::Button("Duplicate", {bw * 1.5f, 0})) duplicateSelected();
            ImGui::SameLine();
            if (ImGui::Button("Delete", {bw * 1.5f, 0})) deleteSelected();
        }
    }
    if (ImGui::CollapsingHeader("Scene", ImGuiTreeNodeFlags_DefaultOpen)) {
        for (int i = 0; i < Scene::presetCount(); ++i) {
            if (i) ImGui::SameLine();
            bool cur = i == preset_;
            if (cur) ImGui::PushStyleColor(ImGuiCol_Button, ImGui::GetStyleColorVec4(ImGuiCol_ButtonActive));
            if (ImGui::Button((std::string(Scene::presetName(i)) + "##preset").c_str(), {bw, 0})) { preset_ = i; resetScene(); }
            if (cur) ImGui::PopStyleColor();
        }
        if (ImGui::Button("Reset", {bw, 0})) resetScene();
        ImGui::SameLine();
        ImGui::BeginDisabled(!hist_.canUndo());
        if (ImGui::Button("Undo", {bw, 0})) doUndo();
        ImGui::EndDisabled();
        ImGui::SameLine();
        ImGui::BeginDisabled(!hist_.canRedo());
        if (ImGui::Button("Redo", {bw, 0})) doRedo();
        ImGui::EndDisabled();
        if (ImGui::Button("Save", {bw * 1.5f, 0})) {
            fs::create_directories("saves");
            std::ofstream("saves/workspace.json") << scene_.toJson();
            toast("Saved to saves/workspace.json");
        }
        ImGui::SameLine();
        if (ImGui::Button("Load", {bw * 1.5f, 0})) {
            std::ifstream in("saves/workspace.json");
            std::stringstream ss; ss << in.rdbuf();
            pushEdit();
            if (in && scene_.fromJson(ss.str())) { ctl_.sceneReplaced(); toast("Loaded"); }
            else { hist_.undo(scene_); toast("No valid saved workspace"); }
        }
    }
    if (ImGui::CollapsingHeader("Hand input")) {
        ImGui::SetNextItemWidth(-1);
        if (ImGui::SliderFloat("##smooth", &smoothing_, 0.f, 1.f, "Smoothing %.2f")) control({{"control", "smoothing"}, {"value", smoothing_}});
        ImGui::TextDisabled("Higher is steadier, lower is faster.");
        const char* hands[] = {"Left", "Right"};
        ImGui::SetNextItemWidth(-1);
        if (ImGui::Combo("##hand", &hand_, "Preferred hand: Left\0Preferred hand: Right\0")) control({{"control", "hand"}, {"value", hands[hand_]}});
        if (ImGui::Button("Calibrate (30 s)", {bw * 3 + 2 * ImGui::GetStyle().ItemSpacing.x, 0})) control({{"control", "calibrate"}});
        ImGui::SetNextItemWidth(bw * 2);
        ImGui::InputText("##prof", profile_, sizeof profile_);
        ImGui::SameLine();
        if (ImGui::Button("Load profile", {-1, 0})) control({{"control", "profile"}, {"value", std::string(profile_)}});
        if (ImGui::Button("Delete this profile", {-1, 0})) { control({{"control", "delete_profile"}, {"value", std::string(profile_)}}); toast("Profile deleted; defaults restored"); }
        if (ImGui::Checkbox("Voice commands", &voice_)) control({{"control", "voice"}, {"value", voice_}});
        if (haveMsg_ && !msg_.voice.empty() && msg_.voice != "off") ImGui::TextDisabled("Voice: %s", msg_.voice.c_str());
        ImGui::Checkbox("Show hand view", &showHandView_);
        bool running = visionRunning();
        if (ImGui::Button(running ? "Stop vision engine" : "Start vision engine", {-1, 0})) { if (running) stopVision(); else startVision(); }
    }
    if (ImGui::CollapsingHeader("Preferences")) {
        if (ImGui::Button("Reset all settings", {-1, 0})) {
            smoothing_ = 0.35f; hand_ = 1; showHandView_ = true; snap_ = sound_ = palmStart_ = menu_on_ = false;
            dwell_ = comfort_ = simpleUi_ = autoVision_ = true;
            std::snprintf(profile_, sizeof profile_, "default");
            std::error_code ec; fs::remove("settings.json", ec);
            control({{"control", "smoothing"}, {"value", smoothing_}});
            control({{"control", "hand"}, {"value", "Right"}});
            toast("Settings reset to defaults");
        }
        ImGui::Checkbox("Snap to grid while dragging", &snap_);
        ImGui::Checkbox("Sound cues", &sound_);
        ImGui::Checkbox("Hold open palm to start hand control", &palmStart_);
        ImGui::Checkbox("Pinch-and-hold menu", &menu_on_);
        ImGui::Checkbox("Click by hovering (dwell)", &dwell_);
        ImGui::Checkbox("Break reminders", &comfort_);
        ImGui::Checkbox("Start hand tracking automatically", &autoVision_);
        ImGui::TextDisabled("Settings are saved when you quit.");
    }
    if (ImGui::CollapsingHeader("Record and replay")) {
        if (ImGui::Button(rec_.recording() ? "Stop recording" : "Record", {bw * 1.5f, 0})) toggleRecord();
        ImGui::SameLine();
        if (ImGui::Button(rec_.playing() ? "Stop replay" : "Replay", {bw * 1.5f, 0})) togglePlay();
        ImGui::TextDisabled("%zu frames, %.1f s", rec_.frameCount(), rec_.duration());
        if (ImGui::Button("Save##rec", {bw * 1.5f, 0})) {
            fs::create_directories("saves");
            std::ofstream("saves/recording.json") << rec_.toJson();
            toast("Recording saved");
        }
        ImGui::SameLine();
        if (ImGui::Button("Load##rec", {bw * 1.5f, 0})) {
            std::ifstream in("saves/recording.json");
            std::stringstream ss; ss << in.rdbuf();
            toast(in && rec_.fromJson(ss.str()) ? "Recording loaded" : "No valid recording");
        }
    }
    if (ImGui::CollapsingHeader("Usability study")) {
        if (ImGui::Button(study_.running() ? "Open study window" : "Start usability study", {-1, 0})) showStudy_ = true;
    }
    if (ImGui::CollapsingHeader("Performance")) {
        ImGui::Text("Frame %.1f ms  (%.0f fps)", frameMs_, 1000.0 / std::max(frameMs_, 1.0));
        ImGui::Text("Vision messages %.0f/s, camera %.0f fps", msgRate_, msg_.fps);
        ImGui::Text("Vision processing %.1f ms", msg_.processingMs);
        ImGui::Text("Input to app %.1f ms", latencyMs_);
        ImGui::Text("Dropped %lld, invalid %d, stale %d", static_cast<long long>(seq_.dropped()), invalid_, stale_);
        ImGui::Text("Objects %zu, undo steps %zu", scene_.objects.size(), hist_.undoCount());
    }
    if (ImGui::CollapsingHeader("Gesture guide")) {
        for (auto& g : kGestureHelp) { ImGui::TextColored(kBlue, "%s", g[0]); ImGui::TextDisabled("  %s", g[1]); }
    }
    ImGui::Spacing();
    if (ImGui::Button("Help (F1)", {bw * 1.5f, 0})) showHelp_ = true;
    ImGui::SameLine();
    if (ImGui::Button("Screenshot", {bw * 1.5f, 0})) takeScreenshot();
    if (ImGui::Button("Lessons", {bw * 1.5f, 0})) startTutorial();
    ImGui::SameLine();
    if (ImGui::Button("Simple view", {bw * 1.5f, 0})) simpleUi_ = true;
    ImGui::End();
}

void App::drawStudy(double now) {
    if (!showStudy_) return;
    ImGui::SetNextWindowPos({width_ * 0.5f, height_ * 0.5f}, ImGuiCond_Appearing, {0.5f, 0.5f});
    ImGui::SetNextWindowSize({560.f * uiScale_, 0});
    ImGui::Begin("Usability study (experimenter)", &showStudy_, ImGuiWindowFlags_AlwaysAutoResize);
    if (!study_.running()) {
        ImGui::TextWrapped("Participants do tasks T1 to T6 with gestures and again with the mouse and keyboard. Results are saved to evaluation/data as CSV for evaluation/analyse_study.py. Use IDs like P01, P02. Test runs should use a different prefix (such as TEST) so they stay out of the analysis.");
        ImGui::InputText("Participant ID", participant_, sizeof participant_);
        ImGui::RadioButton("Gesture", &studyCondition_, 0);
        ImGui::SameLine();
        ImGui::RadioButton("Mouse and keyboard", &studyCondition_, 1);
        Condition sug = suggestedFirstCondition(sanitiseParticipant(participant_));
        ImGui::TextDisabled("Counterbalancing: this participant should start with %s.", conditionName(sug));
        if (ImGui::Button("Begin")) {
            pushEdit();
            if (study_.begin(participant_, studyCondition_ == 0 ? Condition::Gesture : Condition::Mouse, scene_, hist_, ctl_, &studyError_)) {
                susDone_ = false;
                sus_.fill(3);
                comment_[0] = 0;
                studyError_.clear();
            }
        }
        if (!studyError_.empty()) ImGui::TextColored(kRed, "%s", studyError_.c_str());
    } else {
        ImGui::Text("Participant %s, condition: %s", study_.participant().c_str(), conditionName(study_.condition()));
        ImGui::Separator();
        for (int i = 0; i < kTaskCount; ++i) {
            const TaskInfo& t = taskInfo(i);
            bool current = study_.task() == i;
            ImGui::PushID(i);
            if (current) ImGui::PushStyleColor(ImGuiCol_Text, kGreen);
            ImGui::Text("%s  %s", t.id, t.title);
            if (current) ImGui::PopStyleColor();
            ImGui::SameLine(ImGui::GetWindowWidth() - 150.f * uiScale_);
            ImGui::BeginDisabled(study_.taskRunning());
            if (ImGui::Button("Start")) { study_.startTask(i, scene_, ctl_, now); hist_.clear(); ctl_.sceneReplaced(); }
            ImGui::EndDisabled();
            ImGui::PopID();
        }
        ImGui::Separator();
        if (study_.taskRunning()) {
            ImGui::TextColored(kBlue, "%s", taskInfo(study_.task()).instruction);
            ImGui::Text("Time %.1f s", study_.taskSeconds(now));
            if (ImGui::Button("Mark success")) study_.finishTask(true, scene_, ctl_, now);
            ImGui::SameLine();
            if (ImGui::Button("Give up / fail")) study_.finishTask(false, scene_, ctl_, now);
        } else if (!study_.lastResult.empty()) ImGui::TextColored(kGreen, "%s", study_.lastResult.c_str());
        ImGui::Separator();
        ImGui::TextDisabled("After all six tasks in this condition:");
        for (int i = 0; i < 10; ++i) {
            ImGui::PushID(100 + i);
            ImGui::TextWrapped("%d. %s", i + 1, kSusQuestions[i]);
            ImGui::SetNextItemWidth(-1);
            ImGui::SliderInt("##q", &sus_[i], 1, 5, "%d  (1 = strongly disagree, 5 = strongly agree)");
            ImGui::PopID();
        }
        ImGui::InputText("Comment", comment_, sizeof comment_);
        if (ImGui::Button(susDone_ ? "Submitted" : "Submit questionnaire")) susDone_ = study_.submitSus(sus_, comment_) || susDone_;
        ImGui::SameLine();
        if (ImGui::Button("Switch condition")) {
            Condition next = study_.condition() == Condition::Gesture ? Condition::Mouse : Condition::Gesture;
            std::string e;
            study_.begin(study_.participant(), next, scene_, hist_, ctl_, &e);
            susDone_ = false;
            sus_.fill(3);
        }
        ImGui::SameLine();
        if (ImGui::Button("End study")) { study_.end(ctl_); resetScene(); }
    }
    ImGui::End();
}

void App::drawUi(double now, float dt) {
    ImDrawList* bg = ImGui::GetBackgroundDrawList();
    drawTopBar(bg, now);
    drawBottomBar(now);
    drawPanel(now);
    drawHandView();
    drawStudy(now);
    drawOverlays(now);
    drawTutorialCard(now);
    drawNotices(now);

    if (showPerf_) {
        ImGui::SetNextWindowPos({16, 60.f * uiScale_}, ImGuiCond_Always);
        ImGui::SetNextWindowBgAlpha(0.7f);
        ImGui::Begin("##perf", nullptr, ImGuiWindowFlags_NoDecoration | ImGuiWindowFlags_AlwaysAutoResize | ImGuiWindowFlags_NoInputs);
        ImGui::Text("%.1f fps  %.2f ms", 1000.0 / std::max(frameMs_, 1.0), frameMs_);
        ImGui::Text("input->app %.1f ms, vision %.1f ms", latencyMs_, msg_.processingMs);
        ImGui::End();
    }
    if (showHelp_) {
        ImGui::SetNextWindowPos({width_ * 0.5f, height_ * 0.5f}, ImGuiCond_Always, {0.5f, 0.5f});
        ImGui::SetNextWindowSize({720.f * uiScale_, 0});
        ImGui::Begin("Help", &showHelp_, ImGuiWindowFlags_NoResize | ImGuiWindowFlags_NoMove);
        ImGui::TextColored(kBlue, "Hand gestures");
        for (auto& g : kGestureHelp) { ImGui::Text("%-34s", g[0]); ImGui::SameLine(300.f * uiScale_); ImGui::TextDisabled("%s", g[1]); }
        ImGui::Spacing();
        ImGui::TextColored(kBlue, "Mouse and keyboard");
        const char* keys[][2] = {
            {"Left-drag object", "Move it (wheel while dragging: resize)"}, {"Right-drag / middle-drag / wheel", "Orbit / pan / zoom"},
            {"Q E  + -  arrows  PgUp PgDn", "Rotate / resize / move the selected object"}, {"1-6", "Add cube, sphere, pyramid, torus, cylinder, cone"},
            {"Tab", "Select next"}, {"C", "Next colour"}, {"Ctrl+D  Delete", "Duplicate / delete"}, {"Ctrl+Z  Ctrl+Y", "Undo / redo"},
            {"R  N", "Reset scene / next scene"}, {"Space", "Interaction mode on or off"}, {"Esc", "Cancel drag, deselect, close this"},
            {"Home", "Reset camera"}, {"L", "Replay the interactive lessons"}, {"F2  F3  F4  F5  F6  F11", "Screenshot, performance, panel, record, replay, fullscreen"},
        };
        for (auto& k : keys) { ImGui::Text("%s", k[0]); ImGui::SameLine(300.f * uiScale_); ImGui::TextDisabled("%s", k[1]); }
        ImGui::Spacing();
        ImGui::TextDisabled("GestureSpace 3D %s   log: logs/app.log", kVersion);
        if (ImGui::Button("Close")) showHelp_ = false;
        ImGui::End();
    }
    drawHandCursor(now);
}

// ---- guided experience -----------------------------------------------------------------------
void App::startTutorial() {
    if (study_.running()) { toast("Finish the study first"); return; }
    if (!tutorial_.active()) panelBeforeTutorial_ = showPanel_;
    showPanel_ = false;
    tutorial_.start(scene_, hist_, ctl_);
    ctl_.setActive(true);
    logLine("lessons started");
}

void App::endTutorial(bool completed) {
    tutorial_.finish(ctl_);
    showPanel_ = panelBeforeTutorial_;
    tutorialDone_ = true;
    scene_.loadPreset(preset_);
    hist_.clear();
    ctl_.sceneReplaced();
    saveSettings();
    toast(completed ? "You are ready. Have fun!" : "Lessons closed. Reopen them from the panel or press L");
}

void App::setDesktop(bool on) {
    if (on) {
        bool alive = haveMsg_ && glfwGetTime() - lastMsgTime_ < 1.5;
        if (!alive) {
            pendingDesktop_ = true;
            if (!visionRunning()) startVision();
            toast("Starting hand tracking first...");
            return;
        }
    } else {
        pendingDesktop_ = false;
    }
    control({{"control", "desktop"}, {"value", on}});
}

void App::updateDesktopState(double now) {
    bool alive = haveMsg_ && now - lastMsgTime_ < 1.5;
    if (pendingDesktop_ && alive && msg_.cameraOk) {
        pendingDesktop_ = false;
        control({{"control", "desktop"}, {"value", true}});
    }
    desktopOn_ = alive && msg_.desktopMode;
    if (desktopOn_ && !wasDesktop_) {  // get out of the way: the user's hand now drives the real pointer
        logLine("desktop control on");
        glfwIconifyWindow(win_);
    } else if (!desktopOn_ && wasDesktop_) {
        logLine("desktop control off");
        glfwRestoreWindow(win_);
        toast("Desktop control stopped");
    }
    wasDesktop_ = desktopOn_;
}

void App::drawSimplePanel() {
    float w = 300.f * uiScale_;
    ImGui::SetNextWindowPos({width_ - w - 10.f * uiScale_, 56.f * uiScale_});
    ImGui::SetNextWindowSize({w, 0});
    ImGui::Begin("##simple", nullptr, ImGuiWindowFlags_NoTitleBar | ImGuiWindowFlags_NoMove | ImGuiWindowFlags_NoResize |
                                      ImGuiWindowFlags_AlwaysAutoResize | ImGuiWindowFlags_NoSavedSettings);
    const float full = ImGui::GetContentRegionAvail().x, sp = ImGui::GetStyle().ItemSpacing.x;
    const float big = 46.f * uiScale_, third = (full - 2 * sp) / 3.f;

    ImGui::TextColored(kBlue, "What do you want to do?");
    if (ImGui::Button("Learn the gestures (2 min)", {full, big})) startTutorial();

    ImGui::Spacing();
    ImGui::TextDisabled("Add a shape");
    for (int i = 0; i < kShapeCount; ++i) {
        std::string label = shapeName(static_cast<Shape>(i));
        label[0] = static_cast<char>(std::toupper(label[0]));
        if (ImGui::Button((label + "##s").c_str(), {third, 40.f * uiScale_})) addShape(static_cast<Shape>(i));
        if (i % 3 != 2) ImGui::SameLine();
    }

    if (Object* o = scene_.find(scene_.selected)) {
        ImGui::Spacing();
        ImGui::Text("Selected: %s", shapeName(o->shape));
        for (size_t i = 0; i < palette().size(); ++i) {
            ImVec4 c(palette()[i].rgb.r, palette()[i].rgb.g, palette()[i].rgb.b, 1);
            if (ImGui::ColorButton((std::string("##q") + palette()[i].name).c_str(), c, ImGuiColorEditFlags_NoTooltip, {30.f * uiScale_, 30.f * uiScale_})) setColour(static_cast<int>(i));
            if (i + 1 < palette().size()) ImGui::SameLine(0, 4.f * uiScale_);
        }
        if (ImGui::Button("Copy", {full * 0.5f - sp * 0.5f, 40.f * uiScale_})) duplicateSelected();
        ImGui::SameLine();
        if (ImGui::Button("Delete", {full * 0.5f - sp * 0.5f, 40.f * uiScale_})) deleteSelected();
    } else {
        ImGui::Spacing();
        ImGui::TextDisabled("Pinch or click a shape to select it");
    }

    ImGui::Spacing();
    ImGui::BeginDisabled(!hist_.canUndo());
    if (ImGui::Button("Undo", {third, 40.f * uiScale_})) doUndo();
    ImGui::EndDisabled();
    ImGui::SameLine();
    ImGui::BeginDisabled(!hist_.canRedo());
    if (ImGui::Button("Redo", {third, 40.f * uiScale_})) doRedo();
    ImGui::EndDisabled();
    ImGui::SameLine();
    if (ImGui::Button("Reset", {third, 40.f * uiScale_})) resetScene();

    ImGui::Spacing();
    ImGui::Separator();
    ImGui::Spacing();
    if (ImGui::Button(pendingDesktop_ ? "Starting..." : "Control my computer with my hand", {full, big})) setDesktop(!desktopOn_);
    if (ImGui::IsItemHovered()) ImGui::SetTooltip("Your hand moves the real mouse: pinch to click, victory sign to scroll.\nStop with Ctrl+Alt+G or by holding a fist.");
    if (ImGui::Button("More settings", {full, 36.f * uiScale_})) simpleUi_ = false;
    ImGui::End();
}

void App::drawTutorialCard(double now) {
    if (!tutorial_.active()) return;
    const int step = tutorial_.step();
    const LessonInfo& info = lessonInfo(step);
    float w = 640.f * uiScale_;
    ImGui::SetNextWindowPos({(width_ - (showPanel_ ? 330.f * uiScale_ : 0.f)) * 0.5f, 60.f * uiScale_}, ImGuiCond_Always, {0.5f, 0.f});
    ImGui::SetNextWindowSize({w, 0});
    ImGui::Begin("##lesson", nullptr, ImGuiWindowFlags_NoTitleBar | ImGuiWindowFlags_NoMove | ImGuiWindowFlags_NoResize |
                                      ImGuiWindowFlags_AlwaysAutoResize | ImGuiWindowFlags_NoSavedSettings);
    ImDrawList* dl = ImGui::GetWindowDrawList();
    ImVec2 p = ImGui::GetCursorScreenPos();
    float box = 78.f * uiScale_;
    dl->AddRectFilled(p, {p.x + box, p.y + box}, IM_COL32(24, 28, 34, 255), 12.f);
    drawIcon(dl, info.icon, {p.x + box / 2, p.y + box / 2}, box * 0.33f, IM_COL32(78, 168, 222, 255));
    ImGui::Dummy({box, box});
    ImGui::SameLine();
    ImGui::BeginGroup();
    ImGui::TextDisabled("Lesson %d of %d%s", step + 1, kLessonCount, info.optional ? "  (optional)" : "");
    ImGui::TextColored(kBlue, "%s", info.title);
    ImGui::PushTextWrapPos(ImGui::GetCursorPosX() + w - box - 40.f * uiScale_);
    ImGui::TextWrapped("%s", info.instruction);
    if (info.mouseTip[0]) ImGui::TextDisabled("Mouse: %s", info.mouseTip);
    ImGui::PopTextWrapPos();
    ImGui::EndGroup();
    ImVec2 d = ImGui::GetCursorScreenPos();
    for (int i = 0; i < kLessonCount; ++i)
        dl->AddCircleFilled({d.x + 8.f * uiScale_ + i * 20.f * uiScale_, d.y + 8.f * uiScale_}, 5.f * uiScale_,
                            i < step ? IM_COL32(107, 203, 158, 255) : i == step ? IM_COL32(78, 168, 222, 255) : IM_COL32(50, 59, 72, 255));
    ImGui::Dummy({1.f, 18.f * uiScale_});
    if (tutorial_.onLastStep()) {
        if (ImGui::Button("Start using GestureSpace", {-1, 44.f * uiScale_})) endTutorial(true);
    } else {
        float bw = (ImGui::GetContentRegionAvail().x - ImGui::GetStyle().ItemSpacing.x) * 0.5f;
        if (ImGui::Button("Skip this step", {bw, 38.f * uiScale_})) tutorial_.skipStep(scene_, hist_);
        ImGui::SameLine();
        if (ImGui::Button("Exit lessons", {bw, 38.f * uiScale_})) endTutorial(false);
    }
    ImGui::End();
}

void App::drawNotices(double now) {
    std::vector<std::string> notes;
    bool alive = haveMsg_ && now - lastMsgTime_ < 1.5;
    if (!alive && visionRunning()) notes.push_back("Starting hand tracking...");
    else if (!alive && triedVision_) notes.push_back("Hand tracking is off. The mouse works. More settings > Start vision engine");
    if (alive && msg_.cameraOk && darkSeconds_ > 2.f) notes.push_back("It is quite dark. Turn on a light or face a window");
    if (alive && handFrame_ && msg_.handScale > 0.f && msg_.handScale < 0.07f) notes.push_back("Move your hand a little closer to the camera");
    if (alive && handFrame_ && msg_.handScale > 0.5f) notes.push_back("Move your hand back a little");
    float y = 56.f * uiScale_;
    ImDrawList* dl = ImGui::GetForegroundDrawList();
    for (const auto& n : notes) {
        ImVec2 ts = ImGui::CalcTextSize(n.c_str());
        ImVec2 a(14.f * uiScale_, y), b(a.x + ts.x + 28.f * uiScale_, y + ts.y + 12.f * uiScale_);
        dl->AddRectFilled(a, b, IM_COL32(49, 38, 27, 238), 16.f);
        dl->AddRect(a, b, IM_COL32(224, 159, 90, 255), 16.f);
        dl->AddText({a.x + 14.f * uiScale_, a.y + 6.f * uiScale_}, IM_COL32(247, 216, 178, 255), n.c_str());
        y += ts.y + 20.f * uiScale_;
    }
}

// ---- main loop ----------------------------------------------------------------------------------
int App::run() {
    if (!rx_.ok()) std::fprintf(stderr, "Warning: %s. Hand input is disabled; the mouse still works.\n", rx_.error().c_str());
    if (!initWindow()) { std::fprintf(stderr, "Could not create an OpenGL 3.3 window.\n"); return 1; }
    std::string err;
    if (!rend_.init(&err)) { std::fprintf(stderr, "Renderer: %s\n", err.c_str()); return 1; }
    loadSettings();
    preset_ = std::clamp(opt_.preset, 0, Scene::presetCount() - 1);
    scene_.loadPreset(preset_);
    if (!opt_.scenePath.empty()) { std::ifstream in(opt_.scenePath); std::stringstream ss; ss << in.rdbuf(); scene_.fromJson(ss.str()); }
    ctl_.setActive(opt_.active);
    logLine(std::string("app started, version ") + kVersion);
    if (!rx_.ok()) logLine("input port unavailable: " + rx_.error());
    if (opt_.startVision) startVision();

    double prev = glfwGetTime();
    int frames = 0;
    std::string pendingShot = opt_.screenshot;
    while (!glfwWindowShouldClose(win_) && !quit_) {
        double now = glfwGetTime();
        float dt = static_cast<float>(std::min(0.1, now - prev));
        frameMs_ = 0.9 * frameMs_ + 0.1 * (now - prev) * 1000.0;
        prev = now;
        glfwPollEvents();
        glfwGetWindowSize(win_, &width_, &height_);
        glfwGetFramebufferSize(win_, &fbW_, &fbH_);
        if (width_ <= 0 || height_ <= 0) {  // minimised (for example during desktop control): keep listening
            pollNetwork(now);
            updateDesktopState(now);
            glfwWaitEventsTimeout(0.05);
            continue;
        }
        cam_.aspect = static_cast<float>(width_) / height_;
        {
            float goal = showPanel_ ? -0.12f : 0.f;
            cam_.shiftX += (goal - cam_.shiftX) * std::min(1.f, dt * 8.f);
        }

        pollNetwork(now);
        updateDesktopState(now);
        uiBefore_ = scene_;
        if (autoVision_ && !triedVision_ && now > 1.0 && !haveMsg_ && opt_.maxFrames == 0) { triedVision_ = true; startVision(); }
        if (!tutorialDone_ && !firstRunHandled_ && now > 2.0 && (opt_.maxFrames == 0 || opt_.tutorial)) { firstRunHandled_ = true; startTutorial(); }
        if (haveMsg_ && msg_.cameraOk && msg_.brightness >= 0.f && msg_.brightness < 0.16f && now - lastMsgTime_ < 1.0) darkSeconds_ += dt;
        else darkSeconds_ = 0.f;

        // Feed the hand to the UI as a virtual mouse so panels can be clicked by pinching.
        InputFrame live = liveFrame(now);
        ImGuiIO& io = ImGui::GetIO();
        bool dwellClick = false;
        if (dwellPhase_ == 1) { io.AddMouseButtonEvent(0, true); dwellPhase_ = 2; dwellClick = true; }
        else if (dwellPhase_ == 2) { io.AddMouseButtonEvent(0, false); dwellPhase_ = 0; dwellClick = true; }
        if (live.present && !live.mouse && ctl_.active()) {
            io.AddMousePosEvent(live.cursor.x * width_, live.cursor.y * height_);
            if (!dwellClick) io.AddMouseButtonEvent(0, live.pinch);
        }
        ImGui_ImplOpenGL3_NewFrame();
        ImGui_ImplGlfw_NewFrame();
        ImGui::NewFrame();

        live.overUI = io.WantCaptureMouse;
        {   // Dwell click: rest the pointer on a panel control for a second and it clicks (accessibility alternative to pinching).
            bool overControl = dwell_ && live.present && !live.mouse && ctl_.active() && !live.pinch && io.WantCaptureMouse &&
                               ImGui::GetCurrentContext()->HoveredIdPreviousFrame != 0;
            glm::vec2 px(live.cursor.x * width_, live.cursor.y * height_);
            if (overControl && dwellPhase_ == 0) {
                if (glm::distance(px, dwellAnchor_) > 14.f * uiScale_) { dwellAnchor_ = px; dwellStill_ = 0; dwellArmed_ = true; }
                else if (dwellArmed_) dwellStill_ += dt;
                dwellProgress_ = std::min(1.f, dwellStill_ / 1.0f);
                if (dwellStill_ >= 1.0f) { dwellPhase_ = 1; dwellStill_ = 0; dwellArmed_ = false; dwellProgress_ = 0; }
            } else {
                dwellStill_ = dwellProgress_ = 0;
                if (!overControl) dwellArmed_ = true;
            }
        }
        if (live.mouse) {
            bool down = glfwGetMouseButton(win_, GLFW_MOUSE_BUTTON_LEFT) == GLFW_PRESS;
            if (down && !mouseGrab_ && !live.overUI) mouseGrab_ = true;
            if (!down) mouseGrab_ = false;
            live.pinch = mouseGrab_;
            live.present = live.present || mouseGrab_;
        }
        InputFrame use = live;
        float useDt = dt;
        if (rec_.playing()) {
            Recorder::Frame rf;
            if (rec_.nextFrame(rf)) { use = rf.input; useDt = rf.dt; }
            else toast("Replay finished");
        } else if (rec_.recording()) {
            InputFrame r = live;
            r.overUI = false;
            rec_.capture(r, dt);
        }
        frame_ = use;
        ctl_.snapToGrid = snap_;
        ctl_.autoActivate = !palmStart_;
        ctl_.menuEnabled = menu_on_;
        ctl_.update(use, useDt);
        if (tutorial_.active()) {
            tutorial_.update(use.present, dt, scene_, hist_, ctl_);
            if (tutorial_.justAdvanced()) { toast("Nice!"); if (sound_) beep(990); }
        }
        if (handFrame_ && ctl_.active()) { activeSeconds_ += dt; noHandSeconds_ = 0; }
        else if ((noHandSeconds_ += dt) > 45.f) activeSeconds_ = 0;
        if (comfort_ && activeSeconds_ > 600.f) { activeSeconds_ = 0; toast("Take a short break: rest your arm for a minute"); }
        if (sound_) {
            if (ctl_.state() == State::Dragging && prevState_ != State::Dragging && !ctl_.draggingCamera()) beep(880);
            else if (ctl_.stats.commits > prevCommits_) beep(660);
            else if (ctl_.state() == State::TrackingLost && prevState_ != State::TrackingLost) beep(330);
        }
        prevState_ = ctl_.state();
        prevCommits_ = ctl_.stats.commits;
        study_.addLatency(latencyMs_ + frameMs_);
        study_.update(scene_, ctl_, now);
        mouseExtras(io.WantCaptureMouse);
        keyboard(now);

        rend_.beginFrame(fbW_, fbH_);
        app::Highlight kind = ctl_.dragging() && !ctl_.draggingCamera() ? (ctl_.scaling() ? app::Highlight::Scaling : app::Highlight::Dragging) : app::Highlight::None;
        rend_.drawScene(scene_, cam_, ctl_.dragging() ? -1 : ctl_.hoverId(), kind, now);
        if (study_.hasTarget()) rend_.drawTargetRing(cam_, study_.targetPosition(), now);
        if (tutorial_.hasFloorTarget()) rend_.drawTargetRing(cam_, tutorial_.floorTarget(), now);

        // Screenshot: capture the 3D scene before the UI is drawn on top of it.
        if (!status_.empty() || (!pendingShot.empty() && frames >= opt_.shotFrame - 5)) {
            std::string path = !status_.empty() ? status_ : pendingShot;
            rend_.saveScreenshot(path, fbW_, fbH_);
            status_.clear();
        }

        drawUi(now, dt);
        ImGui::Render();
        ImGui_ImplOpenGL3_RenderDrawData(ImGui::GetDrawData());
        if (!pendingShot.empty() && frames == opt_.shotFrame) {  // full window including the UI
            std::string p = pendingShot;
            auto dot = p.rfind('.');
            rend_.saveScreenshot(p.substr(0, dot) + "_ui" + p.substr(dot), fbW_, fbH_);
            pendingShot.clear();
        }
        glfwSwapBuffers(win_);
        ++frames;
        if (opt_.maxFrames > 0 && frames >= opt_.maxFrames) break;
    }
    saveSettings();
    stopVision();
    logLine("app closed");
    control({{"control", "voice"}, {"value", false}});
    ImGui_ImplOpenGL3_Shutdown();
    ImGui_ImplGlfw_Shutdown();
    ImGui::DestroyContext();
    glfwDestroyWindow(win_);
    glfwTerminate();
    return 0;
}

}  // namespace

int main(int argc, char** argv) {
    Options o;
    for (int i = 1; i < argc; ++i) {
        std::string a = argv[i];
        auto next = [&]() -> std::string { return i + 1 < argc ? argv[++i] : ""; };
        if (a == "--frames") o.maxFrames = std::atoi(next().c_str());
        else if (a == "--screenshot") o.screenshot = next();
        else if (a == "--scene") o.scenePath = next();
        else if (a == "--preset") o.preset = std::atoi(next().c_str());
        else if (a == "--active") o.active = true;
        else if (a == "--tutorial") o.tutorial = true;
        else if (a == "--start-vision") o.startVision = true;
        else if (a == "--shot-frame") o.shotFrame = std::max(10, std::atoi(next().c_str()));
        else if (a == "--port") o.port = static_cast<uint16_t>(std::atoi(next().c_str()));
        else if (a == "--help" || a == "-h") {
            std::puts("GestureSpace3D [--preset 0-2] [--active] [--port N] [--scene file.json]\n"
                      "              [--frames N] [--screenshot file.bmp]   (the last two are for automated checks)");
            return 0;
        }
    }
    try {
        return App(o).run();
    } catch (const std::exception& e) {
        std::fprintf(stderr, "Fatal error: %s\n", e.what());
        return 1;
    }
}
