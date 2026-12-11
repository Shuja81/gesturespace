<div align="center">

<img src="web/icons/icon.png" alt="GestureSpace logo" width="88">

# GestureSpace

### A private, hands-free 3D workspace and touchless picture viewer

Use an ordinary webcam to grab, move, rotate, resize, and build with objects—then switch to the Viewer to pan, mark up, and measure pictures without touching the screen.

[![CI](https://github.com/Shuja81/gesturespace/actions/workflows/ci.yml/badge.svg)](https://github.com/Shuja81/gesturespace/actions)
[![GitHub Pages](https://github.com/Shuja81/gesturespace/actions/workflows/pages.yml/badge.svg)](https://shuja81.github.io/gesturespace/)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Version](https://img.shields.io/badge/version-1.10.0-5b5bd6.svg)](CHANGELOG.md)

[**Launch the web app**](https://shuja81.github.io/gesturespace/) · [Quick start](#quick-start) · [Features](#features) · [Architecture](#architecture) · [Documentation](documentation/README.md)

<br>

<img src="web/icons/home.png" alt="GestureSpace 3D Studio interface" width="94%">

</div>

---

## Overview

GestureSpace is a two-edition, privacy-first interactive graphics project:

- **Browser edition:** a complete PWA with MediaPipe hand tracking, three.js 3D rendering, physics, puzzles, calibration, lessons, and a touchless image viewer.
- **Desktop edition:** a C++17/OpenGL application with a separate Python vision process, local UDP communication, voice commands, desktop pointer control, and usability-study tools.

Camera frames are processed in memory. GestureSpace does not upload, persist, or stream webcam images.

## Features

| 3D Studio | Physics & Puzzle Lab | Touchless Viewer |
|---|---|---|
| Add cube, sphere, pyramid, torus, cylinder, and cone; import `.glb` models | Rigid and soft bodies, gravity, collisions, deformation, restitution, friction, and elasticity | Open PNG, JPG, WebP, GIF, and SVG images |
| Move, orbit, rotate, scale, flip, shear, and edit exact transform values | Material presets, density/mass controls, pause, reset, replay, slow motion, and collision feedback | Pan, zoom, rotate, flip, fit, draw, annotate, and save |
| Full 4×4 matrix and 100-step undo/redo history | Ten complete puzzle levels with scoring and progression | Real-length calibration for m, cm, mm, ft, and in |
| Scene save/open, browser autosave, and imported-model support | Hand-controlled sliders and menus | One scale per picture, full-resolution marked-up PNG export |

Additional browser features include:

- Seven interactive, self-checking lessons
- Gesture accuracy test with practice, confusion matrix, confidence intervals, Borg CR10 effort, and CSV export
- Mouse, keyboard, touch, camera, and demo modes
- Adaptive one-Euro or moving-average cursor smoothing
- Per-user calibration and pinch sensitivity
- Command palette (`Ctrl+K`)
- Installable PWA and offline cache
- Light, dark, and system themes
- Reduced-motion and high-contrast preferences

## Quick start

### Web edition

Requirements:

- Python 3
- A modern browser
- HTTPS or `localhost` for camera access
- Optional: Node.js 20+ for tests

```bash
git clone https://github.com/Shuja81/gesturespace.git
cd gesturespace
python web/serve.py
```

Open <http://localhost:8765>. For a camera-free start, choose **Try it with the mouse** or **Watch a demo**.

On Windows, double-click `Start GestureSpace Web.bat`.

### Desktop edition

Requirements:

- Windows 10/11
- Python 3.10–3.12
- CMake 3.20+
- Visual Studio 2022 with the C++ workload
- Internet access on the first build for pinned CMake dependencies

```powershell
& ".\Start GestureSpace.bat"
```

The launcher creates the virtual environment and builds the C++ app on first run.

Manual setup and launch:

```powershell
.\scripts\setup.ps1
.\scripts\build.ps1
.\scripts\run_all.ps1
```

Desktop pointer control starts disabled. Enable it only when needed; disable it with `Ctrl+Alt+G` or a held fist.

## Gestures

| Gesture | 3D Studio | Puzzle Lab | Viewer |
|---|---|---|---|
| Pinch and move | Grab and move an object | Grab, drag, and stack bodies | Pan |
| Twist while pinching | Rotate around Y | Rotate a grabbed body | Rotate |
| Pinch with both hands | Scale | Scale where supported | Zoom |
| Pinch empty space | Orbit | Orbit or interact with the scene | Pan |
| Fist while dragging | Cancel and restore | Cancel and restore | Fit to screen |
| Thumbs-up, held | Undo | Undo/previous action | Next picture |
| Victory, held | Redo | Redo/next action | Previous picture |
| Rest on a control | Dwell click | Dwell click | Dwell click |

Every gesture action has a mouse and keyboard alternative. Press `Ctrl+K` for the command palette.

### Tracking tips

- Use strong, even, front-facing light.
- Keep the hand roughly an arm's length from the camera.
- Open the fingers for a pinch; a closed fist is deliberately not treated as a pinch.
- Run calibration before precise work.
- Use the smoothing slider to trade stability for responsiveness.

## Common workflows

### Measure a real distance

1. Open **Viewer** and load a picture.
2. Choose **Measure** and draw across an object with a known length.
3. Enter that length and unit in **Real measurements**.
4. Measure other objects in the same picture.

### Import a 3D model

1. Choose **Import** in 3D Studio.
2. Select a `.glb` file up to 30 MB.
3. The model is scaled to fit and can be moved like a built-in shape.

Imported models are not stored in browser autosave or scene JSON. Import them again after reloading.

### Build and test physics

Open **Puzzle Lab**, select a level, and use the grab constraint or mouse to place bodies. The puzzle validator checks the real scene state and tracks completion.

## Architecture

```mermaid
flowchart LR
  subgraph Browser["Browser edition"]
    CAM[Webcam] --> MP[MediaPipe HandLandmarker]
    MP --> GP[Gesture pipeline]
    GP --> CT[Shared input frame]
    CT --> SM[3D scene / controller]
    CT --> VC[Viewer core]
    CT --> PW[Physics world]
    SM --> T3[three.js]
    VC --> CV[Canvas 2D]
    PW --> SM
  end

  subgraph Desktop["Desktop edition"]
    DC[Camera] --> HT[Python tracker]
    HT --> PR[Python gesture pipeline]
    PR -->|Local UDP 50555| RR[Validated C++ receiver]
    RR --> IC[Interaction controller]
    IC --> SC[Scene and history]
    SC --> GL[OpenGL renderer]
  end

  MI[Mouse / keyboard / voice] --> CT
  MI --> IC
```

### Web modules

| Module | Responsibility |
|---|---|
| `web/js/tracker.js` | Camera lifecycle and MediaPipe HandLandmarker |
| `web/js/gestures.js` | Filtering, calibration, gesture classification |
| `web/js/model.js` | DOM-free scene, transforms, history, and interaction controller |
| `web/js/view3d.js` | three.js rendering, picking, and orbit camera |
| `web/js/viewer-core.js` / `viewer.js` | Viewer maths and canvas rendering |
| `web/js/physics.js` | Fixed-timestep rigid/soft-body simulation |
| `web/js/rigidity.js` | Rigidity-to-physical-property mapping |
| `web/js/puzzles.js` | Levels, validation, scoring, and progression |
| `web/js/app.js` | Input fusion and application wiring |

The core web logic has no DOM dependencies and is covered by Node test suites.

### Desktop modules

| Module | Responsibility |
|---|---|
| `vision_engine/` | Hand tracking, smoothing, calibration, voice, and UDP |
| `graphics_engine/src/core/` | Protocol, scene, interaction, networking, recorder, and study |
| `graphics_engine/src/app/` | Window, ImGui panels, and OpenGL rendering |

Full details:

- [Architecture](documentation/architecture/ARCHITECTURE.md)
- [Desktop UDP protocol](documentation/architecture/PROTOCOL.md)
- [Testing strategy](documentation/testing/TESTING.md)

## Install and run commands

| Task | Command |
|---|---|
| Start web app | `python web/serve.py` |
| Start web app on another port | `python web/serve.py 8080` |
| Run web tests | `npm --prefix web test` |
| Run Python tests | `python -m pytest -q tests/python` |
| Configure C++ build | `cmake -S graphics_engine -B graphics_engine/build` |
| Build C++ app and tests | `cmake --build graphics_engine/build --config Release --parallel` |
| Run C++ tests | `graphics_engine\build\Release\gs_tests.exe` |
| Run every test on Windows | `.\scripts\test.ps1` |
| Set up desktop Python environment | `.\scripts\setup.ps1` |
| Build desktop app | `.\scripts\build.ps1` |
| Run desktop app and vision engine | `.\scripts\run_all.ps1` |
| Demo desktop with synthetic hands | `.\scripts\demo_no_camera.ps1` |
| Package desktop release | `.\scripts\package.ps1` |

The web test suite can also be run directly:

```bash
node --test web/tests/engine.test.mjs web/tests/viewer.test.mjs web/tests/accuracy.test.mjs web/tests/physics.test.mjs web/tests/puzzle.test.mjs
```

## CI/CD

- [CI](.github/workflows/ci.yml) runs web, Python, and C++ tests on pushes and pull requests.
- [GitHub Pages](.github/workflows/pages.yml) deploys `web/` after successful tests.
- [PR template](.github/PULL_REQUEST_TEMPLATE.md) and issue forms standardize contribution details.

## Privacy and security

- The web app processes camera frames entirely in the browser.
- Imported files, scene data, and settings stay in browser storage unless the user downloads or exports them.
- Desktop UDP traffic is restricted to `127.0.0.1`.
- Desktop pointer control is disabled by default and has multiple stop paths.
- Study exports contain participant IDs and metrics, not camera recordings.

Read [SECURITY.md](SECURITY.md) before publicly reporting a vulnerability.

## Limitations

- Gesture recognition is not guaranteed in low light, backlight, motion blur, or overlapping-finger situations.
- The viewer is for convenience and presentation; measurements should not be used as a metrology instrument.
- PDFs are not supported by the browser viewer.
- Browser camera support requires HTTPS or localhost.
- Real-camera recognition and usability results must be obtained from the included evaluation kit; synthetic tests do not prove live performance.
- Phone, tablet, Firefox, Safari, and uncommon webcam coverage should be treated as unverified until tested.

## Project layout

```text
gesturespace/
├── web/                 Browser app, PWA, MediaPipe/three.js vendors, web tests
├── vision_engine/       Python 2D tracking, calibration, voice, desktop protocol
├── graphics_engine/     C++17/OpenGL desktop app and core modules
├── tests/               Python and C++ test suites
├── evaluation/          Consent, study protocol, and analysis scripts
├── documentation/       Architecture, protocol, research, and testing docs
├── scripts/             Setup, build, run, test, demo, and package tools
└── tools/               Hand simulator and model tools
```

## Contributing

Please read [CONTRIBUTING.md](CONTRIBUTING.md) and [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md). Bug reports and feature requests use the repository issue forms. For UI changes, include a screenshot or short recording.

## Citation

If GestureSpace contributes to research or coursework, cite the project using [CITATION.cff](CITATION.cff).

## License

Released under the [MIT License](LICENSE). Third-party component licences are listed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
