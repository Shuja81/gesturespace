#include "renderer.hpp"

#include <cstdio>
#include <filesystem>
#include <fstream>
#include <sstream>

#include <glm/gtc/type_ptr.hpp>

#ifdef _WIN32
#define WIN32_LEAN_AND_MEAN
#undef APIENTRY
#include <windows.h>
#endif

namespace fs = std::filesystem;

namespace app {
namespace {

std::string readFile(const std::string& name) {
    // Works from the build folder, from an installed copy and from the source tree.
    std::vector<fs::path> dirs;
#ifdef _WIN32
    wchar_t exe[MAX_PATH] = {};
    if (GetModuleFileNameW(nullptr, exe, MAX_PATH)) dirs.push_back(fs::path(exe).parent_path() / "shaders");  // next to the program
#endif
    for (const char* d : {"shaders", "../shaders", "../../shaders", "../../../shaders"}) dirs.push_back(d);
    for (const auto& dir : dirs) {
        std::ifstream in(dir / name, std::ios::binary);
        if (in) { std::stringstream ss; ss << in.rdbuf(); return ss.str(); }
    }
    return {};
}

GLuint compile(GLenum type, const std::string& src, std::string* error) {
    GLuint s = glCreateShader(type);
    const char* p = src.c_str();
    glShaderSource(s, 1, &p, nullptr);
    glCompileShader(s);
    GLint ok = 0;
    glGetShaderiv(s, GL_COMPILE_STATUS, &ok);
    if (!ok) {
        char log[2048];
        glGetShaderInfoLog(s, sizeof log, nullptr, log);
        *error = log;
        glDeleteShader(s);
        return 0;
    }
    return s;
}
}  // namespace

Renderer::Gpu Renderer::upload(const gs::MeshData& m) {
    Gpu g;
    glGenVertexArrays(1, &g.vao);
    glGenBuffers(1, &g.vbo);
    glGenBuffers(1, &g.ebo);
    glBindVertexArray(g.vao);
    glBindBuffer(GL_ARRAY_BUFFER, g.vbo);
    glBufferData(GL_ARRAY_BUFFER, m.vertices.size() * sizeof(gs::Vertex), m.vertices.data(), GL_STATIC_DRAW);
    glBindBuffer(GL_ELEMENT_ARRAY_BUFFER, g.ebo);
    glBufferData(GL_ELEMENT_ARRAY_BUFFER, m.indices.size() * sizeof(uint32_t), m.indices.data(), GL_STATIC_DRAW);
    glEnableVertexAttribArray(0);
    glVertexAttribPointer(0, 3, GL_FLOAT, GL_FALSE, sizeof(gs::Vertex), reinterpret_cast<void*>(offsetof(gs::Vertex, pos)));
    glEnableVertexAttribArray(1);
    glVertexAttribPointer(1, 3, GL_FLOAT, GL_FALSE, sizeof(gs::Vertex), reinterpret_cast<void*>(offsetof(gs::Vertex, normal)));
    glBindVertexArray(0);
    g.count = static_cast<GLsizei>(m.indices.size());
    return g;
}

void Renderer::draw(const Gpu& g) const {
    glBindVertexArray(g.vao);
    glDrawElements(GL_TRIANGLES, g.count, GL_UNSIGNED_INT, nullptr);
}

bool Renderer::init(std::string* error) {
    std::string vs = readFile("scene.vert"), fsrc = readFile("scene.frag");
    if (vs.empty() || fsrc.empty()) { *error = "shaders folder not found next to the program"; return false; }
    GLuint v = compile(GL_VERTEX_SHADER, vs, error), f = compile(GL_FRAGMENT_SHADER, fsrc, error);
    if (!v || !f) return false;
    program_ = glCreateProgram();
    glAttachShader(program_, v);
    glAttachShader(program_, f);
    glLinkProgram(program_);
    glDeleteShader(v);
    glDeleteShader(f);
    GLint ok = 0;
    glGetProgramiv(program_, GL_LINK_STATUS, &ok);
    if (!ok) { *error = "shader link failed"; return false; }
    uViewProj_ = glGetUniformLocation(program_, "uViewProj");
    uModel_ = glGetUniformLocation(program_, "uModel");
    uMode_ = glGetUniformLocation(program_, "uMode");
    uColour_ = glGetUniformLocation(program_, "uColour");
    uCam_ = glGetUniformLocation(program_, "uCamPos");
    uGlow_ = glGetUniformLocation(program_, "uGlow");
    uTime_ = glGetUniformLocation(program_, "uTime");

    for (int i = 0; i < gs::kShapeCount; ++i) shapes_[i] = upload(gs::makeShape(static_cast<gs::Shape>(i)));
    disc_ = upload(gs::makeDisc(1.f));
    ring_ = upload(gs::makeRing(0.78f, 1.0f));
    gs::MeshData quad;
    quad.vertices = {{{-60, 0, -60}, {0, 1, 0}}, {{60, 0, -60}, {0, 1, 0}}, {{60, 0, 60}, {0, 1, 0}}, {{-60, 0, 60}, {0, 1, 0}}};
    quad.indices = {0, 3, 2, 0, 2, 1};
    floor_ = upload(quad);
    glEnable(GL_DEPTH_TEST);
    glEnable(GL_CULL_FACE);
    glCullFace(GL_BACK);
    return true;
}

Renderer::~Renderer() {
    // The OpenGL context may already be gone at exit; the OS reclaims the memory.
}

void Renderer::beginFrame(int w, int h) {
    glViewport(0, 0, w, h);
    glClearColor(0.094f, 0.110f, 0.133f, 1.f);
    glClear(GL_COLOR_BUFFER_BIT | GL_DEPTH_BUFFER_BIT);
}

void Renderer::drawScene(const gs::Scene& scene, const gs::Camera& cam, int hoverId, Highlight activeKind, double time) {
    glUseProgram(program_);
    glUniformMatrix4fv(uViewProj_, 1, GL_FALSE, glm::value_ptr(cam.proj() * cam.view()));
    glm::vec3 cp = cam.position();
    glUniform3fv(uCam_, 1, glm::value_ptr(cp));
    glUniform1f(uTime_, static_cast<float>(time));
    glUniform1f(uGlow_, 0.f);

    glm::mat4 id(1.f);
    glUniformMatrix4fv(uModel_, 1, GL_FALSE, glm::value_ptr(id));
    glUniform1i(uMode_, 2);
    glDisable(GL_CULL_FACE);
    draw(floor_);
    glEnable(GL_CULL_FACE);

    // Soft contact shadows.
    glEnable(GL_BLEND);
    glBlendFunc(GL_SRC_ALPHA, GL_ONE_MINUS_SRC_ALPHA);
    glDepthMask(GL_FALSE);
    glUniform1i(uMode_, 3);
    for (const auto& o : scene.objects) {
        gs::Vertex dummy;
        (void)dummy;
        float lift = o.pos.y - o.restY();
        float r = gs::halfExtents(o.shape).x * 1.5f * o.scale * (1.f + 0.15f * lift);
        glm::mat4 m = glm::translate(glm::mat4(1.f), glm::vec3(o.pos.x, 0.012f, o.pos.z)) * glm::scale(glm::mat4(1.f), glm::vec3(r, 1.f, r));
        glUniformMatrix4fv(uModel_, 1, GL_FALSE, glm::value_ptr(m));
        glUniform4f(uColour_, 0, 0, 0, 0.55f / (1.f + 0.25f * lift));
        draw(disc_);
    }
    glDepthMask(GL_TRUE);
    glDisable(GL_BLEND);

    // Outlines first (inverted hull), then the objects themselves.
    glUniform1i(uMode_, 1);
    glCullFace(GL_FRONT);
    for (const auto& o : scene.objects) {
        bool sel = o.id == scene.selected, hov = o.id == hoverId;
        if (!sel && !hov) continue;
        glm::vec4 c(0.420f, 0.796f, 0.620f, 1.f);                      // hover: muted sage-mint
        if (sel) c = {0.306f, 0.659f, 0.871f, 1.f};                      // selected: calm cyan-blue
        if (sel && activeKind == Highlight::Dragging) c = {0.420f, 0.796f, 0.620f, 1.f};  // dragging: sage-mint
        if (sel && activeKind == Highlight::Scaling) c = {0.494f, 0.769f, 0.933f, 1.f};   // scaling: light cyan-blue
        glm::mat4 m = o.model() * glm::scale(glm::mat4(1.f), glm::vec3(sel ? 1.07f : 1.05f));
        glUniformMatrix4fv(uModel_, 1, GL_FALSE, glm::value_ptr(m));
        glUniform4fv(uColour_, 1, glm::value_ptr(c));
        draw(shapes_[static_cast<int>(o.shape)]);
    }
    glCullFace(GL_BACK);

    glUniform1i(uMode_, 0);
    for (const auto& o : scene.objects) {
        glUniformMatrix4fv(uModel_, 1, GL_FALSE, glm::value_ptr(o.model()));
        glUniform4f(uColour_, o.colour.r, o.colour.g, o.colour.b, 1.f);
        glUniform1f(uGlow_, o.id == scene.selected ? 0.5f : (o.id == hoverId ? 0.2f : 0.f));
        draw(shapes_[static_cast<int>(o.shape)]);
    }
    glUniform1f(uGlow_, 0.f);
}

void Renderer::drawTargetRing(const gs::Camera& cam, glm::vec3 pos, double time) {
    glUseProgram(program_);
    glUniformMatrix4fv(uViewProj_, 1, GL_FALSE, glm::value_ptr(cam.proj() * cam.view()));
    float pulse = 1.f + 0.06f * static_cast<float>(std::sin(time * 4.0));
    glm::mat4 m = glm::translate(glm::mat4(1.f), glm::vec3(pos.x, 0.03f, pos.z)) * glm::scale(glm::mat4(1.f), glm::vec3(0.9f * pulse, 1.f, 0.9f * pulse));
    glUniformMatrix4fv(uModel_, 1, GL_FALSE, glm::value_ptr(m));
    glUniform1i(uMode_, 1);
    glUniform4f(uColour_, 0.420f, 0.796f, 0.620f, 1.f);
    glDisable(GL_CULL_FACE);
    draw(ring_);
    glEnable(GL_CULL_FACE);
}

bool Renderer::saveScreenshot(const std::string& path, int w, int h) {
    if (w <= 0 || h <= 0) return false;
    std::vector<unsigned char> px(static_cast<size_t>(w) * h * 3);
    glPixelStorei(GL_PACK_ALIGNMENT, 1);
    glReadPixels(0, 0, w, h, GL_BGR, GL_UNSIGNED_BYTE, px.data());
    std::error_code ec;
    fs::create_directories(fs::path(path).parent_path(), ec);
    std::ofstream out(path, std::ios::binary);
    if (!out) return false;
    uint32_t rowBytes = (static_cast<uint32_t>(w) * 3 + 3) & ~3u, dataSize = rowBytes * h;
    unsigned char hdr[54] = {'B', 'M'};
    auto put32 = [&](int off, uint32_t v) { for (int i = 0; i < 4; ++i) hdr[off + i] = (v >> (8 * i)) & 255; };
    put32(2, 54 + dataSize); put32(10, 54); put32(14, 40); put32(18, w); put32(22, h);
    hdr[26] = 1; hdr[28] = 24; put32(34, dataSize);
    out.write(reinterpret_cast<char*>(hdr), 54);
    std::vector<unsigned char> row(rowBytes, 0);
    for (int y = 0; y < h; ++y) {  // glReadPixels is bottom-up, exactly what BMP wants
        std::copy(px.begin() + static_cast<size_t>(y) * w * 3, px.begin() + static_cast<size_t>(y + 1) * w * 3, row.begin());
        out.write(reinterpret_cast<char*>(row.data()), rowBytes);
    }
    return static_cast<bool>(out);
}

}  // namespace app
