# Changelog

## 1.10.0

- Fixed: **puzzles could not be won.** The physics engine could not hold a stack of three cubes: when the bottom cube fell asleep it was still pushed into the floor, and the tower fell apart. Sleeping bodies now act as fixed scenery until something moves into them or the thing holding them up is removed; wake-ups are resolved before contacts are built; the solver runs more passes; and a turned box keeps four well-spread contact points instead of an arbitrary four, so a cube rotated 45 degrees no longer creeps off the one below. All ten levels are now played through the real grab constraint in the tests and complete
- Fixed: collision markers stayed on screen. They are replaced by a short glow on the shapes that actually collide, which fades in about a third of a second, and only hard impacts show it
- New: **everything can be done with a hand.** Pinch a slider or number box and move sideways to set it (mass and density scale logarithmically so small values are reachable); a drop-down opens as a large list of buttons you pick with a pinch or by resting on one. That covers rigidity, friction, bounciness, elasticity, material, speed, the puzzle level and the settings
- Tests: 17 more (every level played to completion, a four-cube tower, a turned cube, waking a sleeper, hand scrubbing maths)
- Not possible with a hand alone: choosing files from the operating system's dialog (import a model or pictures) and typing text

## 1.9.0

- New: **material presets** (steel, wood, ice, rubber ball, foam, jelly, clay). One choice sets rigidity, friction, bounciness, elasticity and density together, so the rigid-versus-soft difference is one click away; any manual change switches the menu back to Custom
- New: **simulation speed** (normal, half, slow motion) to watch a collision unfold
- Fixed: a non-numeric frame time or time scale could freeze the physics world for good; both are now guarded
- Tests: three more (preset ranges, preset behaviour, slow motion and bad values)

## 1.8.0

- New: separate **friction, bounciness and elasticity** controls and a linked **mass and density** pair for the selected shape. Rigidity still sets sensible defaults; each control can override them, shows whether the value is automatic or custom, and explains the effect in words (for example the percentage of drop height a ball rebounds to)
- New: **simulation controls**: pause and resume (Space), Reset to the last arrangement you placed, and Replay
- New: **impact rings** show where things collide, sized by how hard and coloured differently for soft contacts; the engine reports each impact
- Fixed: bounciness had no effect, because the solver cancelled every rebound; restitution is now applied as a target speed in all solver iterations
- Fixed: tumbling from collisions was discarded every frame; bodies now visibly rotate and the scene follows, while angles you set yourself still take effect
- Tests: ten new physics tests (rebound height, sliding distance, mass in collisions, density, elasticity recovery, overrides, impacts, pause, tipping, old files)

## 1.7.0

- New: **gesture accuracy test** (web: Settings, or the command palette). Practice phase, then scored tries in random order; results show accuracy with 95% Wilson intervals, class-balanced accuracy, per-gesture bars, a confusion matrix, a Borg CR10 effort rating and a CSV export. `evaluation/analyse_accuracy.py` summarises the CSVs
- New: choose the smoothing method (adaptive one-euro filter or a moving average of the last N frames) in the web app and in the Python engine; adjustable pinch sensitivity; larger-cursor option
- New: calibration also records the user's resting wrist angle
- New: camera-on indicator (nothing is uploaded or saved) and a live interaction-state chip (idle, hover, selected, dragging, released, tracking lost)
- New: gesture guide with pictograms in the side panel
- New: study log gains an `unintended_actions` column (cancelled drags plus tracking losses); the analysis script adds Wilson intervals for completion, bootstrap intervals for small samples and a pilot warning
- New: desktop "Reset all settings" and "Delete this profile"; Python `delete_profile` and `filter` controls
- Changed: visual polish pass (glass panels, hairline borders, gradient primary buttons, stage vignette); see `documentation/research/VISUAL_POLISH_RESEARCH.md`
- Changed: evaluation protocol and consent script rewritten (counterbalancing, practice phase, separate consent for recording and storage, withdrawal)

## 1.6.0

- New: **full geometric transformations** in the web 3D workspace. Select a shape and use the Transform card: translation on all three axes, rotation about X, Y and Z, uniform and per-axis scaling, reflection (flip X/Y/Z) and shear, each with exact numeric entry and plus/minus buttons
- New: a live **4×4 transformation matrix** for the selected shape (M = T · Ry · Rx · Rz · Shear · Scale), with copy to clipboard
- Picking, resting-on-the-floor and save/load all follow the full transform; old saved scenes still open
- New: viewer can flip pictures left-right and top-bottom
- Fixed: on a fresh page load the viewer's tools also appeared in the 3D workspace

## 1.5.0

- New: **Touchless viewer** in the web app, the practical mode. Open recipes, plans, photos or diagrams, then pan, zoom, rotate, page through them, draw on them and measure real distances with your hand (or the mouse), and save the marked-up picture. Built for hands that are wet, gloved, floury or greasy, and for presenting from a distance
- Real measurements: measure something of known length, enter it once, and every measurement reads in metres, feet or inches
- Fixed: switching tools in the middle of a drag could crash the animation loop; the loop now survives errors and drags are ended safely

## 1.4.0

- New: **GestureSpace Web**, a complete browser version (`web/`, start with `Start GestureSpace Web.bat`): no install, hand tracking in the page, camera pre-prompt, interactive lessons, demo mode, command palette, import your own .glb model, picture and file export, autosave, offline and installable
- UI designed from research: [real-world projects](documentation/research/REAL_WORLD_PROJECTS.md) (24 surveyed) and [UI design evidence](documentation/research/WEB_UI_DESIGN_RESEARCH.md)

## 1.3.0 (rebuilt around the research in documentation/research/PRACTICAL_GESTURE_UX_RESEARCH.md)

- New: **double-click start** (`Start GestureSpace.bat`): first run sets everything up, and the app starts hand tracking by itself
- New: **interactive lessons**: seven short, self-checking lessons on first run (skippable, mouse alternatives shown, replay with L)
- New: **simple panel** with big buttons (what do you want to do?); everything else is under More settings
- New: **hands-free desktop control**: your hand drives the real mouse (pinch to click or drag, victory sign to scroll), off by default, stopped by Ctrl+Alt+G or a held fist
- New: **dwell click** on panel buttons (rest the pointer for a second), gesture pictures in the status bar, lighting and distance warnings, break reminders
- Fixed: objects now slide along the floor under the pointer, so they can be carried anywhere (before, the floor blocked movement toward the camera)

## 1.2.1

- Faster and easier hand control: much lighter cursor smoothing, quicker pinch confirmation, faster object follow, a larger rotation dead zone so moving never spins an object
- Hand control starts as soon as a hand appears (the open-palm start is now optional, under Preferences); the pinch-and-hold menu is now opt-in
- Fixed: holding a pinch still while twisting could open the menu

## 1.2.0

- New: pinch-and-hold radial menu on an object (colour, duplicate, delete, close), hands only, with a progress ring, safe cancel with a fist and safe close on tracking loss

## 1.1.0

- Fixed: resizing with the mouse wheel while dragging an object was undone on the next frame
- New: start and stop the vision engine from inside the app (`--start-vision` on the command line)
- New: snap-to-grid for precise placement, optional sound cues, preferences saved between runs
- New: `logs/app.log` for support; the vision engine gives plain-language errors for a broken Python or MediaPipe install and `--list-cameras` shows which cameras work
- New: `scripts\package.ps1` builds a distributable zip
- Window title and Help show the version

## 1.0.0

- Hand-tracking vision engine, OpenGL workspace, interaction state machine, calibration, voice commands, record/replay, usability study mode and analysis tools
