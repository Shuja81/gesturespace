# Testing

## What is automated

Run everything with `scripts\test.ps1`.

| Suite | Covers |
|---|---|
| `web/tests/engine.test.mjs`, `viewer.test.mjs`, `accuracy.test.mjs`, `physics.test.mjs`, `puzzle.test.mjs` (123 tests, `node --test`) | Web gesture engine, filters, scene model and JSON validation, undo history, the interaction state machine, lessons, demo tour, 3D transformation matrices and picking, touchless viewer (pan, zoom, rotate, flip, pen, measure, real-unit scale), the gesture accuracy test (Wilson intervals, practice phase, confusion matrix, CSV), moving-average filter, rigid and soft body physics (bounce, friction, mass and density, elasticity, collision events, pause, tipping over an edge, puzzles) |
| `tests/python/test_vision.py` | Every gesture × hand size × tilt × left/right; noise tolerance; pinch hysteresis; fist vs pinch; filters; two-hand tracking without hopping; calibration end to end; profile corruption; UDP sender and receiver; SUS maths |
| `tests/cpp/test_core.cpp` | Protocol validation, sequence filter, real UDP loopback, picking, bounds, undo/redo, JSON round trip and corrupt files, mesh extents and winding, the whole interaction state machine (drag, cancel, tracking loss, two-hand scale, rotation dead zone, activation dwell, UI blocking), record/replay determinism, usability-study logic and CSV output |

## What cannot be automated (do these yourself and record the results honestly)

| Check | How | Record |
|---|---|---|
| Real-camera recognition accuracy | Ask a person to perform each gesture 20 times; count correct classifications | Table of intended vs recognised |
| Lighting and background | Repeat in dim light, backlight and a cluttered background | Notes and screenshots |
| End-to-end latency | App performance panel (input→app) plus camera frame time | Median over a minute |
| Frame rate | Performance panel on the demo computer | fps with and without the vision engine |
| Usability | Built-in study mode, then `python evaluation\analyse_study.py` | `evaluation\RESULTS.md` |

`tools\simulate_hand.py` drives the real pipeline with synthetic hands. It shows that the software chain works, but it says nothing about how well MediaPipe sees a real hand, and **it must not be reported as user data**.

## Manual test checklist

| ID | Steps | Expected |
|---|---|---|
| M1 | Start the app only | Window opens, welcome card, mouse can drag objects |
| M2 | Start the vision engine | Top bar shows Camera OK; hand view shows landmarks |
| M3 | Hold an open palm for 0.6 s | "Interaction mode ON" |
| M4 | Pinch a cube, move, release | Cube follows; one undo step |
| M5 | While dragging, hide the hand | Cube stops, "Tracking lost", no jump when the hand returns |
| M6 | While dragging, make a fist | Cube returns to where it was |
| M7 | Pinch with both hands, move them apart | Object grows, cyan outline |
| M8 | Twist the wrist while pinching | Object rotates about the vertical axis |
| M9 | Close the vision engine mid-use | Top bar goes to "offline"; mouse works |
| M10 | Unplug the camera | "No camera found" card, no crash |
| M11 | Start a second copy of the app | It says the port is in use and runs mouse-only |
| M12 | Run calibration | Progress bar; thresholds saved to `vision_engine\profiles` |

## Results log

Fill in only what you have actually run.

| Date | Tester | Test | Result | Notes |
|---|---|---|---|---|
| | | | | |
