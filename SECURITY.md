# Security policy

## Supported versions

Only the latest release on `main` receives security fixes.

## Reporting a vulnerability

Please **do not open a public issue** for security problems. Use GitHub's private reporting: *Security → Report a vulnerability* on this repository. Include what you found, how to reproduce it, and the impact you expect. You can expect an acknowledgement within a few days.

## What is in scope

- The web app (`web/`): script injection through imported files (scene JSON, `.glb`, images), service-worker caching issues
- The desktop app's local UDP protocol (`127.0.0.1` only) and file loading
- The hands-free desktop pointer (`vision_engine/desktop_mode.py`), which injects real mouse events when switched on

## Design notes that matter for security and privacy

- Camera frames are processed in memory and are never stored or sent anywhere.
- The web app makes no network requests after loading; its runtime and model are bundled.
- Imported scene files are validated (types, ranges, counts) and rejected without changing the scene if invalid. Colours are validated against a hex pattern.
- The desktop network ports bind to `127.0.0.1` only. Messages are validated, range-clamped and checked for order and staleness.
- Desktop pointer control is off by default and always has two off switches (Ctrl+Alt+G and a held fist).
