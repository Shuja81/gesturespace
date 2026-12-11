# Publishing GestureSpace on GitHub

## Name, repository and description

| | |
|---|---|
| **Product name** | GestureSpace |
| **Full title** | GestureSpace: Touchless 3D Workspace and Picture Viewer |
| **Repository name** | `gesturespace` |
| **About / description** (paste into the repo's *About* box) | Touchless 3D workspace and picture viewer. Move objects, mark up plans and measure real distances with your hand and a webcam. Runs in the browser (MediaPipe + three.js), nothing uploaded; C++/OpenGL desktop edition included. |
| **Website** (after enabling Pages) | `https://<your-username>.github.io/gesturespace/` |
| **Topics** | `hand-tracking` `gesture-recognition` `mediapipe` `threejs` `webcam` `computer-vision` `human-computer-interaction` `hci` `touchless` `accessibility` `opengl` `cpp` `pwa` `javascript` |
| **License** | MIT (change the copyright holder in `LICENSE` to your name or organisation) |

If `gesturespace` is already taken on your account or organisation, use `gesturespace-app` or `gesturespace-hci`.

## First push

From the project folder (the one that contains `README.md`):

```bash
git init -b main
git add .
git status              # check nothing unexpected is staged
git commit -m "Initial commit: GestureSpace web and desktop editions"
git remote add origin https://github.com/<your-username>/gesturespace.git
git push -u origin main
```

## After the first push

1. **Pages**: *Settings → Pages → Build and deployment → Source: GitHub Actions*. The `Deploy web app` workflow then publishes `web/` over HTTPS (needed for the camera).
2. **About box**: paste the description, website and topics above. Tick *Releases* and *Packages* off if unused.
3. **Branch protection** (optional): require the `CI` checks on `main`.
4. **Security**: *Settings → Code security → Private vulnerability reporting: Enable* (the issue template links to it).
5. **Release**: create a release tagged `v1.10.0` and attach `dist\GestureSpace3D-<version>-win64.zip` (built by `scripts\package.ps1`).
6. Replace the `GestureSpace contributors` placeholder in `LICENSE`, `CITATION.cff` and `SECURITY.md` contact details with your own.

## Repository size

The repository is mostly small source files. The largest items are vendored so the web app works offline: the MediaPipe WebAssembly runtime (about 18 MB), the hand model (about 8 MB) and three.js (under 1 MB). Everything is far below GitHub's 100 MB per-file limit.
