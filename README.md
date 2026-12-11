<div align="center">

<img src="web/icons/icon.png" alt="" width="72" height="72">

# GestureSpace

Control a 3D scene and a picture viewer with your hand, using an ordinary webcam.<br>
Runs in the browser. A C++/OpenGL desktop version is included.

[Quick start](#try-it) &nbsp;·&nbsp; [Features](#what-it-does) &nbsp;·&nbsp; [Gestures](#hand-gestures) &nbsp;·&nbsp; [Desktop version](#desktop-version-windows) &nbsp;·&nbsp; [Tests](#tests) &nbsp;·&nbsp; [Docs](documentation/README.md)

[![CI](../../actions/workflows/ci.yml/badge.svg)](../../actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

<br>

<img src="documentation/assets/web-3d-demo.png" alt="The 3D workspace with the demo hand" width="94%">

</div>

<br>

Hand tracking uses MediaPipe and the 3D view uses three.js. Camera frames are processed in the page and are not uploaded or stored.

| Interactive lessons | Touchless viewer |
|:---:|:---:|
| <img src="documentation/assets/web-lessons.png" alt="A lesson that checks itself" width="100%"> | <img src="documentation/assets/web-viewer.png" alt="Touchless viewer with a floor plan" width="100%"> |
| Seven short lessons that finish when you do the move. | Pan, zoom, draw and measure real distances on pictures. |

## Try it

You need Python 3 to serve the files. No other install is required.

```bash
git clone https://github.com/Shuja81/gesturespace.git
cd gesturespace
python web/serve.py
```

This opens the GestureSpace home page at http://localhost:8765. Choose camera, demo or mouse to open the workspace. The camera only works on `localhost` or over HTTPS, so opening the files directly will not enable camera access.

No webcam? Press **Try it with the mouse**, or **Watch a demo** to see a simulated hand drive the scene.
Choose Light, Dark or System appearance in Settings.

On Windows you can double-click `Start GestureSpace Web.bat` instead of using the command line.

## What it does

The page has two modes, switched at the top.

**3D workspace.** Six shapes on a floor grid, plus `.glb` models you import. You can move, turn and resize shapes with your hand or the mouse. Selecting a shape shows a Transform panel with exact values for position, rotation about X, Y and Z, scale per axis, flip and shear, and the shape's 4×4 matrix (`M = T · Ry · Rx · Rz · Shear · Scale`). Undo and redo have no limit besides the last 100 steps, and the scene autosaves in your browser.

**Touchless viewer.** Open PNG, JPG, WebP, GIF or SVG files and pan, zoom, rotate and flip them. A pen draws on the picture, and a measure tool reads distances. Measure something of known length once, enter its real size, and later measurements show in m, cm, mm, ft or in. Save writes the marked-up picture as a PNG. It is meant for moments when touching the screen is awkward, such as cooking or working on a bench.

### Hand gestures

| Gesture | 3D workspace | Viewer |
|---|---|---|
| Pinch and move | Grab a shape and slide it on the floor | Pan |
| Twist the wrist while pinching | Turn the shape | Rotate |
| Pinch with both hands, move them apart | Resize | Zoom |
| Pinch empty space | Orbit the view | Pan |
| Hold a fist while dragging | Cancel and put the shape back | Fit to screen (hold) |
| Thumbs-up, held | Undo | Next picture |
| Victory sign, held | Redo | Previous picture |
| Rest the pointer on a button | Clicks after 1 s (adjustable) | Same |

Everything also works with the mouse and keyboard. Press `Ctrl+K` for a searchable list of every command.

## Common tasks

**Measure a real distance**
1. Switch to Touchless viewer and open a picture.
2. Choose Measure and drag along something whose length you know, such as a scale bar.
3. Enter that length and unit under Real measurements and press Set.
4. Measure anything else on the same picture. Each picture keeps its own scale.

**Use a model of your own**
Press Import in the 3D workspace and choose a `.glb` file (up to 30 MB). It is scaled to fit and can be moved like any shape. Imported models are not saved with the scene file or autosave, so import them again after reloading.

**Improve tracking**
Light the room from the front and keep your hand about an arm's length from the camera. If the cursor reaches too far or too little, open Settings and use Calibrate, then move your open hand to all four corners for 8 seconds. The Smoothing slider trades steadiness for speed.

**Hands that stay in view but pinch is unreliable**
Keep the other fingers open while pinching. A closed fist with the thumb on the index finger is read as a fist, not a pinch.

## Desktop version (Windows)

The desktop version renders with OpenGL and runs hand tracking in a separate Python process, connected over a local UDP socket. It adds voice commands, a calibration routine, a mode where your hand drives the real mouse pointer, and a built-in usability study.

Requirements: Python 3.10 to 3.12 (MediaPipe has no wheels for newer versions), CMake 3.20 or later, and Visual Studio 2022 or later with the C++ workload.

```powershell
.\Start` GestureSpace.bat
```

The first run creates a Python environment and builds the app, which takes a few minutes. After that it starts directly. The individual steps are `scripts\setup.ps1`, `scripts\build.ps1` and `scripts\run_all.ps1`.

The desktop pointer mode is off until you switch it on. Ctrl+Alt+G or holding a fist stops it.

## How it works

```
webcam -> MediaPipe HandLandmarker -> gesture engine -> interaction state machine -> scene -> three.js
                                         (pinch hysteresis,      (select, drag,
                                          one-euro smoothing)     cancel, tracking lost)
```

The gesture engine turns 21 hand landmarks into a cursor position, a gesture label and a wrist angle. Pinch has two thresholds so it does not flicker, and the cursor is smoothed with a one-euro filter. If tracking drops during a drag, the shape stays where it was and the hand must be relaxed briefly before it can grab again.

The logic modules (`gestures.js`, `model.js`, `viewer-core.js`, `tutorial.js`) do not touch the DOM, which is what lets them be tested in Node. See [documentation/architecture](documentation/architecture/ARCHITECTURE.md) for the module breakdown and the desktop UDP protocol.

## Tests

```bash
node --test web/tests/engine.test.mjs web/tests/viewer.test.mjs web/tests/accuracy.test.mjs web/tests/physics.test.mjs web/tests/puzzle.test.mjs   # web, Node 20+
python -m pip install pytest && python -m pytest tests/python      # vision engine
cmake -S graphics_engine -B graphics_engine/build
cmake --build graphics_engine/build --config Release
graphics_engine/build/Release/gs_tests                             # desktop core
```

`scripts\test.ps1` runs all three on Windows. CI runs them on every push.

## Limitations

- The tests cover the logic and the software pipeline. Recognition accuracy on real hands, and how easy the interface is for real people, have not been measured. The repository includes a [study kit](evaluation/README.md) for measuring both.
- The web version has been run in Chromium on Windows with the mouse, the demo hand and synthetic landmarks. It has not been tried on other browsers, on phones or tablets, or across different webcams.
- MediaPipe loses hands in low light, with strong motion blur, or when fingers overlap. The page warns when the image is dark.
- On the development laptop (Core i7-1255U, 640×480 webcam), hand detection took 17 to 23 ms per frame. Slower machines will feel more lag.
- The viewer does not open PDFs. Imported 3D models are not stored in saved scenes.
- Offline caching through the service worker has not been verified.
- The viewer is for convenience. Do not rely on its measurements for anything where accuracy matters.

## Project layout

| Path | Contents |
|---|---|
| `web/` | The browser app: `js/` source, `vendor/` (three.js, MediaPipe runtime), `models/` (hand model), `tests/` |
| `graphics_engine/` | Desktop renderer in C++17, built with CMake |
| `vision_engine/` | Desktop hand tracking, desktop pointer mode, voice commands |
| `tests/`, `tools/` | Python and C++ tests, a simulator that sends synthetic hands |
| `evaluation/` | Consent sheet, usability study analysis script |
| `documentation/` | Design research, architecture, protocol, testing notes |

The `web/vendor/` and `web/models/` folders hold about 27 MB of third-party files so the page works without a network. Their licenses are listed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

## Background

The interface decisions were checked against published work on fatigue, onboarding and accessibility, and against 24 existing gesture projects. The notes and sources are in [documentation/research](documentation/research/).

## Contributing

Bug reports and pull requests are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md). Please report security problems as described in [SECURITY.md](SECURITY.md).

## License

[MIT](LICENSE).
