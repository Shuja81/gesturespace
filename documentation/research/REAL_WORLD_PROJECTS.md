# 24 real-world gesture and hand-tracking projects, and what they teach a web app

*Deep-research run, 2026-11-25. Method: twelve parallel searches for web, open-source, accessibility and commercial projects in this space. I read search excerpts and project pages, not source code, and did not install or run any of them. Maintenance status is stated only where a source stated it. "Lesson" is my reading of the evidence, not a claim made by the project.*

## The projects

### A. Browser libraries and frameworks

| # | Project | What it is | Lesson for us |
|---|---|---|---|
| 1 | [Handsfree.js](https://dev.to/ozramos/introducing-handsfree-js-integrate-hand-face-and-pose-gestures-to-your-frontend-4g3p) (Oz Ramos) | Apache-2.0 library wrapping web CV models; face pointer, hand pointers, pinch clicks, Three.js integration, a browsing extension. Its README says the author is archiving it to pursue paid work | Pointer-plus-pinch is the proven web pattern; open-source gesture projects get abandoned, so keep ours dependency-light and self-contained |
| 2 | [Handtrack.js](https://blog.tensorflow.org/2019/11/handtrackjs-tracking-hand-interactions.html) (Victor Dibia) | TensorFlow.js hand *detector* (boxes only), three lines of code | Bounding boxes are not enough for pinch and rotate; landmarks are needed |
| 3 | [Fingerpose](https://www.github.com/andypotato/fingerpose) | Gesture classifier over landmarks using per-finger curl and direction | Describing gestures as finger states is robust and easy to tune; our classifier does the same in palm-length units |
| 4 | [ml5.js handPose + p5.js "Speak With Your Hands"](https://p5js.org/tutorials/speak-with-your-hands/) | Beginner-friendly landmarks used "like mouseX and mouseY" | A tiny mental model (hand = pointer) teaches fastest |
| 5 | [MediaPipe Gesture Recognizer](https://developers.google.com/edge/mediapipe/solutions/vision/gesture_recognizer) | Google's built-in 8 gestures (fist, palm, pointing, thumbs up/down, victory, ILoveYou) plus custom classifiers | A small standard set is the norm; we use six plus a pinch with hysteresis |

### B. Three.js and 3D hand-control demos

| # | Project | What it is | Lesson |
|---|---|---|---|
| 6 | [threejs-handtracking-101](https://github.com/collidingScopes/threejs-handtracking-101) | Pinch resizes a sphere, finger touch recolours it | A single satisfying pinch interaction is a good first-contact demo |
| 7 | [3d-model-playground](https://github.com/collidingScopes/3d-model-playground) | MIT; hand gestures plus voice commands on 3D models | Voice as a second modality for add/colour commands; we offer a command palette instead of microphone permission |
| 8 | [Codrops 3D hand controller](https://tympanus.net/codrops/2024/10/24/creating-a-3d-hand-controller-using-a-webcam-with-mediapipe-and-three-js/) | Tutorial: webcam hand as a 3D controller with MediaPipe and Three.js | Confirms the stack we chose is the community standard |
| 9 | [ThreeJS-Hand-Control-Panel](https://github.com/NafisRayan/ThreeJS-Hand-Control-Panel) | Shows landmarks as 3D objects in a scene | Landmark visualisation helps users understand tracking; we draw a hand view panel |
| 10 | [Handible](https://npmjs.com/package/handible) | npm package turning a webcam into a 3D controller | Packaging the controller separately from the scene keeps logic testable (our design) |
| 11 | [Tekton](https://github.com/yonko2/Tekton) | Gesture-driven camera orbit; OrbitControls disabled during gestures | Mouse orbit and gesture orbit must not fight each other |
| 12 | [HandTrack3D](https://libraries.io/npm/@handtrack3d%2Freact) | Framework-agnostic core with React and Three.js bindings | Same separation of concerns |
| 13 | [Physicslibrary Threejs-VR-Hand-Input](https://github.com/Physicslibrary/Threejs-VR-Hand-Input) | WebXR articulated hands in Three.js | Headset hand input is a different, richer channel; webcam apps should not copy its gestures |

### C. Accessibility and hands-free computing

| # | Project | What it is | Lesson |
|---|---|---|---|
| 14 | [Project Gameface](https://blog.google/technology/ai/google-project-gameface/) (Google) | Open-source head and face cursor built on MediaPipe, co-designed with a gamer with muscular dystrophy; also on Android | Co-design with real users; offer alternatives to hand input (we add dwell click) |
| 15 | [Camera Mouse](https://bc.edu/bc-web/bcnews/science-tech-and-health/technology/camera-mouse-boston-college.html) (Boston College) | Free webcam head-tracking mouse for people with disabilities, long-lived | Free, simple, no registration wins trust; ours needs no account or install |
| 16 | [UCL MotionInput](https://www.ucl.ac.uk/engineering/computer-science/collaborate/ucl-industry-exchange-network-ucl-ixn-industry-partners/touchless-computing-ucl-motioninput-3) | Free Windows webcam system: gestures to mouse/touch/shortcuts, calibrated comfort range, speech | Calibrating a comfortable range of motion is a core feature |

### D. Presentation and air-drawing tools

| # | Project | What it is | Lesson |
|---|---|---|---|
| 17 | [AirSlides](https://github.com/daverucha/airslides) | Palm advances slides, V goes back, point toggles a pointer | Slides are a natural "hands busy" use; our demo mode is presentation-ready |
| 18 | [Hand-Gesture-Controlled-Presentation](https://github.com/JuanitaCathy/Hand-Gesture-Controlled-Presentation) | cvzone-based slide control with annotation erase gesture | Annotation plus erase gestures are expected |
| 19 | [Draw in the Air](https://chromewebstore.google.com/detail/draw-in-the-air/gnkakeahdgninebabjmeiafoldpallfh) | Chrome extension for kids tracing shapes, local-only tracking | Privacy ("local-only") is a headline feature for camera apps |
| 20 | [AirVA](https://dev.to/heybrosil/how-to-draw-in-the-air-with-just-your-webcam-435l) | No-download, no-account browser air drawing | Zero-friction start is the benchmark we must meet |
| 21 | [airdraw (Next.js + MediaPipe)](https://github.com/tuttucodes/airdraw) | 30–60 fps tracking mapped to drawing commands | Real-time browser tracking at 30+ fps is achievable |

### E. Commercial webcam tools and platforms

| # | Project | What it is | Lesson |
|---|---|---|---|
| 22 | [GestureOS](https://futurifind.itch.io/gestureos), HandX, [GiMeSpace Cam Control](https://www.softpedia.com/get/Internet/WebCam/GiMeSpace-Cam-Control.shtml), [Virtual Touch Screen](https://store.steampowered.com/app/2616350) | Windows webcam mouse replacements: pinch click, scroll gestures | The mouse-replacement market is crowded; differentiate on 3D, teaching and polish |
| 23 | [Neural Lab AirTouch](https://www.engadget.com/computing/accessories/neural-labs-airtouch-brings-gesture-control-to-windows-and-android-devices-with-just-a-webcam-180031750.html) and [Pawvis](https://www.producthunt.com/products/pawvis) | Webcam gesture control for Windows/Android and custom gesture-to-action on Mac, processed locally | User-defined gesture bindings are a wanted feature |
| 24 | [Teachable Machine](https://ai4k12.org/teachable-machine/) and Teachable Snake | Browser classifier trained on your webcam images; games built on it | Letting people train their own gestures is powerful but one student found it very sensitive; landmark rules are steadier |

Also reviewed earlier ([competitive analysis](COMPETITIVE_ANALYSIS.md)): Apple Vision Pro, Meta Quest, HoloLens 2, Ultraleap, Kinect, Google Soli, Samsung TV, Mudra Band, BMW.

## Patterns across the 24

1. **The web stack has converged**: MediaPipe landmarks plus Three.js (items 6–12, 21).
2. **First contact must be instant**: no download, no account, one satisfying interaction (6, 20).
3. **Privacy is a feature**: "local-only", no registration (15, 19, 23).
4. **Projects that need a developer to run them rarely reach end users**: most results were GitHub repos and tutorials rather than polished apps. The gap is a finished product that teaches itself.
5. **Accessibility drives the strongest, longest-lived projects** (14, 15, 16).
6. **Open-source maintenance is fragile** (item 1's archive notice; several repos had near-zero stars).

## Limitations

Search excerpts, not code review. No usage numbers or independent usability results were found for most projects. Spline, Shapr3D and Vectary returned nothing on hand input, so I make no claim about them. Star counts differed between listings and are not used.
