# Architecture

```mermaid
flowchart TD
  W[Webcam] --> C[Camera thread: newest frame only]
  C --> H[MediaPipe Hands]
  H --> G[Gesture engine: classify, hysteresis, stabilise]
  G --> S[Smoothing: one-euro, dead zone, calibration map]
  S -->|UDP 50555| R[Receiver: validate, order, stale check]
  V[Voice recogniser: fixed grammar] -->|command| R
  M[Mouse and keyboard] --> I
  R --> I[InteractionController state machine]
  I --> SC[Scene + History]
  SC --> RN[OpenGL renderer]
  I --> UI[Dear ImGui panels + hand cursor]
  UI -->|UDP 50556 control| S
```

## Why two programs

| Decision | Reason |
|---|---|
| Python for vision | MediaPipe and OpenCV are Python-first and change quickly |
| C++/OpenGL for graphics | Predictable frame time, and it is the course's graphics content |
| UDP on localhost | No connection to manage, a slow side never blocks the other, a lost packet is replaced by the next one |
| `session` + `seq` in every message | Detects restarts, duplicates and reordering |

## Python modules (`vision_engine/`)

| File | Responsibility |
|---|---|
| `hand_tracking.py` | Camera thread (reconnects, keeps only the newest frame), MediaPipe wrapper |
| `gesture_recognition.py` | Landmarks → features → gesture. Distances are in palm lengths, so distance from the camera does not matter |
| `gesture_smoothing.py` | One-euro filter, angle filter, dead zone, frame-count stabiliser |
| `calibration.py` | Profiles (JSON), guided 3-step calibration, workspace mapping |
| `pipeline.py` | Two hand slots with identity tracking; produces the protocol message. No camera or socket, so it is fully testable |
| `communication.py` | UDP sender and control receiver |
| `voice_commands.py` | Offline Windows speech recogniser with a fixed phrase list |
| `main.py` | Wiring and the preview window |

## C++ modules (`graphics_engine/`)

| Module | Responsibility |
|---|---|
| `core/protocol`, `core/net` | Parsing and validation, sequence filter, UDP |
| `core/scene` | Objects, picking (ray vs oriented box), presets, JSON, `History` (snapshot undo/redo) |
| `core/interaction` | The state machine below. One class handles hands and mouse |
| `core/recorder`, `core/study` | Record/replay of input; built-in usability study with CSV output |
| `core/mesh`, `core/camera` | Geometry and orbit-camera maths (no GL) |
| `app/renderer` | Shaders, meshes, outlines, shadows |
| `app/main` | Window, input fusion, ImGui UI, hand cursor, settings |

## Interaction state machine

```mermaid
stateDiagram-v2
  [*] --> IDLE
  IDLE --> HOVER: open palm held 0.6 s
  HOVER --> SELECTED: pinch released with an object selected
  HOVER --> DRAGGING: pinch on an object (on empty space: camera orbit)
  SELECTED --> DRAGGING: pinch
  DRAGGING --> RELEASED: pinch released, one undo step committed
  DRAGGING --> HOVER: fist, object restored
  DRAGGING --> TRACKING_LOST: no hand, object frozen and committed
  RELEASED --> HOVER: 0.3 s
  TRACKING_LOST --> HOVER: hand back and not pinching for 0.35 s
  HOVER --> IDLE: fist held 1.2 s
```

## Stability techniques (plan section 8.2)

| Technique | Where |
|---|---|
| Adaptive smoothing | `OneEuroFilter` on x, y and palm size; `AngleFilter` on roll |
| Dead zone | `DeadZone` on the cursor; 8° dead zone on rotation |
| Pinch hysteresis | `PinchThresholds(enter, exit)`, calibrated per user |
| Stability frames | `GestureStabilizer` (3 frames in, 2 frames out of a pinch); 0.6 s dwell for mode changes |
| Freeze on tracking loss | `InteractionController::onLost` |
| Calibration | `Calibrator`: neutral roll, pinch thresholds, comfortable range |

## Web edition (`web/`)

The browser app reuses the same design with the layers split by what they may touch:

| Layer | Files | May use the DOM? |
|---|---|---|
| Logic | `gestures.js`, `model.js`, `tutorial.js`, `viewer-core.js`, `synthetic.js` | No. Unit-tested with Node |
| Rendering | `view3d.js` (three.js), `viewer.js` (canvas 2D) | Yes, but no decisions |
| Hardware | `tracker.js` (webcam + MediaPipe HandLandmarker) | Yes |
| Wiring | `app.js` | Yes. Fuses hand and mouse into one input frame, drives the state machines, owns the UI |

The web 3D workspace additionally has a fixed-timestep physics layer:

| Module | Responsibility |
|---|---|
| `web/js/physics.js` | Gravity, collision manifolds, rigid dynamics, soft deformation, physical grabs and fixed-step/world interpolation |
| `web/js/rigidity.js` | Continuous rigidity 0–100 mapping to deformation, recovery, friction, restitution, support and grab parameters |
| `web/js/puzzles.js` | Level definitions, physical/geometric validation, test-load handling, scoring and progression |

Both the 3D workspace (`Controller`) and the viewer (`ViewerCore`) consume the same normalised input frame, so a hand, a mouse and the demo director are interchangeable. Object transforms are stored as parameters and composed as `M = T · Ry · Rx · Rz · Shear · Scale`; picking uses the inverse matrix and floor resting uses the half-height of the transformed box.
