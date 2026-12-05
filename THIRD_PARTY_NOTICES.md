# Third-party software

This project downloads or uses the following open-source components. Each keeps its own licence; see the linked projects for the full texts.

| Component | Licence | Used for |
|---|---|---|
| MediaPipe | Apache 2.0 | Hand landmark detection (includes its bundled model) |
| OpenCV | Apache 2.0 | Camera capture, preview window |
| NumPy | BSD-3-Clause | Numerical support for MediaPipe/OpenCV |
| three.js r170 | MIT | 3D rendering in the web app (vendored in `web/vendor/three`) |
| MediaPipe Tasks Vision 0.10.21 (web) and hand_landmarker model | Apache 2.0 | In-browser hand tracking (vendored in `web/vendor/mediapipe`, `web/models`) |
| GLFW 3.4 | zlib/libpng | Window and input |
| GLM 1.0.1 | MIT | Vector and matrix maths |
| Dear ImGui 1.91.5 | MIT | Panels and overlays |
| nlohmann/json 3.11.3 | MIT | JSON parsing |
| GLAD | MIT (generated code is public domain / WTFPL for the specification files) | OpenGL function loader |
