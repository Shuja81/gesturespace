# Contributing to GestureSpace

Thank you for helping. This guide keeps contributions quick to review.

## Ground rules

- Be kind. See the [Code of Conduct](CODE_OF_CONDUCT.md).
- **Privacy is a feature.** Camera frames must never be uploaded, stored or logged. Changes that add network requests need a very good reason and a note in the README.
- **Never claim measured results you have not measured.** Targets are targets; results come from the evaluation kit.
- Keep the mouse and keyboard path working for every action.

## Set up

| Part | Needs | Run |
|---|---|---|
| Web | Node 20+ (tests), Python 3 (local server) | `python web/serve.py` and `node --test web/tests/engine.test.mjs web/tests/viewer.test.mjs web/tests/accuracy.test.mjs web/tests/physics.test.mjs web/tests/puzzle.test.mjs` |
| Python vision engine | Python 3.10–3.12 | `scripts\setup.ps1`, then `python -m pytest tests/python` |
| C++ desktop app | CMake 3.20+, a C++17 compiler (Visual Studio 2022+) | `scripts\build.ps1`, then `graphics_engine\build\Release\gs_tests.exe` |

## Where things live

- **Logic that must stay testable** (gestures, interaction state machine, transforms, viewer maths) lives in `web/js/gestures.js`, `model.js`, `tutorial.js`, `viewer-core.js` and has **no DOM access**. Put new behaviour there first, with a test.
- DOM, rendering and wiring live in `web/js/app.js`, `view3d.js`, `viewer.js`, `tracker.js`.
- The desktop edition mirrors this split: `graphics_engine/src/core/` (no GL, unit-tested) and `src/app/`.

## Making a change

1. Open an issue first for anything larger than a small fix.
2. Branch from `main`: `feature/short-name` or `fix/short-name`.
3. Add or update tests. A bug fix needs a test that fails without the fix.
4. Run the relevant suites (above). CI runs all of them.
5. Update `CHANGELOG.md` and any docs you touched.
6. Open a pull request using the template. Screenshots help for UI changes.

## Style

- JavaScript: ES modules, no build step, no runtime dependencies beyond the vendored ones. Plain, small functions; comments explain *why*.
- Python: type hints, no camera or socket access in pure-logic modules.
- C++17: no GL calls in `src/core/`.
- UI: follow the design decisions in [`documentation/research/WEB_UI_DESIGN_RESEARCH.md`](documentation/research/WEB_UI_DESIGN_RESEARCH.md): 44 px minimum targets, text contrast of at least 4.5:1, respect `prefers-reduced-motion`.
- Commit messages: a short imperative summary, then a body explaining why.

## Vendored files

`web/vendor/` and `web/models/` contain three.js, the MediaPipe web runtime and the hand-landmarker model so the app works offline. To update, replace the files with the exact release you want, note the version in `THIRD_PARTY_NOTICES.md`, and bump the cache name in `web/sw.js`.
