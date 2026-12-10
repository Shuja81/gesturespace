## What and why

<!-- A short summary of the change and the reason for it. Link the issue: Fixes #123 -->

## How it was tested

- [ ] `node --test web/tests/engine.test.mjs web/tests/viewer.test.mjs web/tests/accuracy.test.mjs web/tests/physics.test.mjs web/tests/puzzle.test.mjs`
- [ ] `python -m pytest tests/python` (if the vision engine changed)
- [ ] C++ tests (if the desktop app changed)
- [ ] Tried it in a browser or the desktop app (describe below)

<!-- Screenshots or a short clip for UI changes. -->

## Checklist

- [ ] New logic lives in a DOM-free module and has a test (a bug fix has a test that fails without it)
- [ ] The mouse and keyboard path still works
- [ ] No camera data is uploaded, stored or logged
- [ ] Docs and `CHANGELOG.md` updated
- [ ] No unmeasured accuracy or usability claims
