# Visual polish research

A second pass on how the interface looks, after reading a broad set of comparable projects and design systems.
Several sources below are third-party write-ups rather than official documentation; hex values were not copied from them.

## Projects and systems examined

| Source | What it shows | What we took |
|---|---|---|
| [threejs-handtracking-101](https://github.com/collidingScopes/threejs-handtracking-101) | Minimal pinch-to-resize demo | One accent colour, immediate visible response to a pinch |
| [Codrops: 3D hand controller](https://tympanus.net/codrops/2024/10/24/creating-a-3d-hand-controller-using-a-webcam-with-mediapipe-and-three-js/) | Webcam hand as a game controller | Show the tracked hand on screen so people trust the mapping |
| [Handible](https://gust10.github.io/Handible) | Gesture UI kit with buttons, sliders, panels | Large, well-spaced targets for hand-driven controls |
| VisionPipe (DEV Community) | Browser playground of hand-driven effects | Status always visible, effects secondary to feedback |
| [MediaPipe Gesture Recognizer docs](https://developers.google.com/edge/mediapipe/solutions/vision/gesture_recognizer/web_js) | Reference web demo | Gesture name shown as text next to the hand |
| TouchDesigner pinch-dial tutorial | Pinch as a dial with a dead zone | Dead zones, already in our filter chain |
| Apple visionOS HIG (hover effects) | Glass surfaces, standard hover feedback | Glass panels; hover changes one element, not everything at once |
| Spline | Near-black canvas around 3D content | Darker vignette so shapes read clearly |
| Linear and Vercel dark UI | Hairline borders, tight display type | Borders at about 7% white instead of heavy fills; tighter heading tracking |
| Muzli dark-mode systems guide | Raise surfaces by lightness, not shadow | Existing layered surface tokens kept |

## Changes made
Glass top bar and tool rail, hairline card borders with a soft inner highlight, small-caps section labels, a gradient primary button,
quiet hover states on the tool rail, a vignette on the 3D stage, pictograms in the gesture guide, and a glow on the accuracy ring.
All motion stays under the existing `prefers-reduced-motion` rule, and status is still shown in words and shape, not colour alone.
