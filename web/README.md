# GestureSpace Web

The browser edition combines a 3D Studio, Physics/Puzzle Lab, and touchless picture Viewer. It runs entirely from static files, and webcam frames are processed locally.

**Run it:** double-click `Start GestureSpace Web.bat` in the project folder or run `python web/serve.py`. Choose **Try it with the mouse** or **Watch a demo** if no camera is available.

**Host it:** deploy this directory to HTTPS or run it at `localhost`. The browser camera API requires one of those origins. MediaPipe and three.js are vendored, and the service worker caches the app shell and runtime for repeat visits.

## Transformations (3D workspace)
Select a shape, then open the **Transform** card: *Move* (X, height, Z), *Rotate* (turn Y, tilt X, roll Z, in degrees), *Scale* (all, or stretch X, Y, Z), *Shear* (X leans with Y), and *Flip* (reflect across X, Y or Z). Type a value or use the + and − buttons. The card shows the shape's **4×4 matrix** live: M = T · Ry · Rx · Rz · Shear · Scale, column vectors, right-handed, y up, with the position in the last column. Hand gestures still move, turn and resize; the card is for exact values and for the other transforms. *Reset shape* restores the original form. Limits keep shapes usable: stretch factors stay between 0.2 and 3 in size, shear between −1.5 and 1.5.

## Touchless viewer (the practical mode)
Switch to **Touchless viewer** at the top. Open pictures (PNG, JPG, WebP, GIF, SVG; drag them onto the page or use *Open*), or try the built-in sample plan.
- **Hand:** pinch and move to pan; two hands to zoom; twist to rotate; thumbs-up for the next picture, victory sign for the previous; hold a fist to fit to screen
- **Draw:** pinch and move with the pen; choose colour and thickness; undo the last mark
- **Measure:** pinch, move, let go. Measure something you know (a scale bar, a door), enter its real length once, and every measurement then reads in m, cm, mm, ft or in
- **Flip, turn, fit:** mirror a picture left-right or top-bottom, turn it by 90°, or fit it to the screen
- **Save:** the picture with your marks at full resolution (in its original orientation)
Where it helps: following a recipe with floury hands, reading plans or manuals in a workshop, checking photos at a lab bench, or presenting from across a room. It is a convenience tool, not a medical or measuring instrument: check anything that matters.

## What is in it
- Camera pre-prompt, then seven interactive lessons that check themselves; a demo mode that drives the real gesture engine with a pretend hand
- Fixed-timestep physical simulation with gravity, collision response, physical grabbing, deformation, rigidity, stacking and puzzle validation
- Puzzle & Physics Lab levels for Shape Builder, Precision Stacking, Geometry Challenge, Bridge Builder and Rigidity Challenge
- Pinch to grab and slide on the floor, twist to turn, second hand to resize, pinch empty space to orbit, fist to cancel, thumbs-up undo, victory redo
- Hand-friendly interface: pinch or rest on any button; big targets; command palette (Ctrl+K); settings for smoothing, dwell time, mirror, contrast
- Practical: import your own `.glb` model, save a picture, save and open scene files, autosave, undo/redo, installable (PWA)

## Code map
| File | Purpose |
|---|---|
| `js/gestures.js` | Landmarks to gestures, filters, calibration profile (port of the Python engine) |
| `js/model.js` | Scene, history, the interaction state machine (no DOM, unit-tested) |
| `js/tutorial.js` | The lessons |
| `js/synthetic.js` | Pretend hands for the demo and the tests |
| `js/view3d.js` | three.js scene, orbit camera, picking helpers |
| `js/tracker.js` | Webcam and MediaPipe HandLandmarker |
| `js/viewer-core.js`, `js/viewer.js` | The touchless viewer: logic (tested) and drawing/export |
| `js/app.js` | Wires everything to the interface |
| `js/physics.js` | Fixed-timestep rigid/soft-body physics, contacts, grabbing and deformation |
| `js/rigidity.js` | Centralized rigidity 0–100 to physical parameter mapping |
| `js/puzzles.js` | Puzzle levels, validation, progression and scoring |
| `tests/engine.test.mjs` | `node --test web/tests/engine.test.mjs web/tests/viewer.test.mjs web/tests/accuracy.test.mjs web/tests/physics.test.mjs web/tests/puzzle.test.mjs` |

Design decisions and their sources: `documentation/research/WEB_UI_DESIGN_RESEARCH.md` and `REAL_WORLD_PROJECTS.md`.

## Honest limits

Hand tracking quality depends on light and camera hardware. Automated suites cover DOM-free logic, physics, viewer maths, accuracy calculations, and generated landmark scenarios. They do not prove real-camera or cross-device usability; test with your webcam and report environmental limits rather than assuming universal accuracy.
