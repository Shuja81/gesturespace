# Real-world gesture interfaces: what they do and what we can learn

Ten products or product families, from public documentation and press (links at the end). Findings come from those pages only; where a source was dated or single-source, that is noted. Nothing here is hands-on testing.

| # | Product | Sensing | Core interaction | Lesson for GestureSpace 3D | Status in our project |
|---|---|---|---|---|---|
| 1 | **Apple Vision Pro** | Cameras + eye tracking | Look to target, pinch to act; pinch-drag moves/scrolls, pinch-flick scrolls fast, pinch-and-hold shows options, two-hand pinch zooms. Hands can rest in the lap | Pinch is the one universal "click"; hold and flick add depth without new gestures; rested hands reduce fatigue | Pinch select/drag and two-hand scale: **yes**. Pinch-hold context menu and flick-scroll: **not yet** |
| 2 | **Meta Quest hand tracking** | Headset cameras | Pinch to select, pinch-and-move to scroll, palm pinch for the system menu, thumb micro-gestures | A reserved system gesture that is easy to trigger by accident caused frequent accidental app exits, and users asked for the old button back | We use 0.6 s dwell for mode changes and keep keyboard/mouse alternatives: **yes**. Micro-gestures: not yet |
| 3 | **Microsoft HoloLens 2** | Headset depth cameras | Direct manipulation: grab, move, rotate, scale a hologram with the hand, instead of memorised symbols. Air-tap accepts nearly any upright pinch | Prefer direct manipulation to arbitrary symbols; accept a relaxed pinch | Direct grab/rotate/scale: **yes**. Relaxed pinch via hysteresis and calibration: **yes** |
| 4 | **Ultraleap Leap Motion Controller 2** | Dedicated infrared camera module (27 hand elements, 135° field of view, about 80 cm range) | Developer-facing hand tracking for PC, VR and AR | Dedicated hardware gives far better tracking than a webcam; a tracking *API* separates sensing from interaction | Sensing is isolated behind a documented UDP protocol, so a different tracker could be swapped in: **yes**. Webcam accuracy is a stated limitation |
| 5 | **Microsoft Kinect (Human Interface Guidelines)** | Depth camera | Wave, swipe, push-to-select; engage/disengage gestures so bystanders cannot trigger controls; sensor range limits | Make actions easy to cancel, use an engage step, tell users where the sensor can see them | Open-palm engage, fist cancel, safe tracking loss: **yes**. On-screen "move closer/back" guidance: **not yet** |
| 6 | **Google Pixel 4 Soli Motion Sense** | 60 GHz radar, on-device | Air swipes and taps for music and calls; wakes when you reach for the phone | Privacy as a selling point: no images are captured and data stays on the device. Gesture set kept deliberately small | Frames processed locally and never stored: **yes**. Small, tested gesture set: **yes** |
| 7 | **Samsung Smart TV gesture control** | Camera attached to the TV | Hand steers a pointer, closed hand selects; limited range (about 3.5 m) and models/regions | Pointer-plus-select suits a lean-back screen, but range and availability limits narrow adoption | Cursor + pinch click on panels: **yes**. Distance guidance: not yet |
| 8 | **Mudra Band** (Apple Watch strap) | Wrist nerve-signal electrodes | Point, click and drag-and-drop with finger movements; more gestures than Apple's own Double Tap, at about $349 | Camera-free sensing avoids lighting/occlusion; one simple gesture (double tap) ships first | Not applicable to webcam, but supports keeping the gesture vocabulary small |
| 9 | **BMW Gesture Control** | Roof camera | Point, swirl for volume, swipe, in a defined zone; must be switched on; never the only way to do something. One source reports it being dropped in the newest iDrive because owners did not use it | Redundant controls are mandatory; a gesture feature that is not clearly useful gets abandoned | Mouse/keyboard/voice alternatives for every action: **yes**. Honest scoping in the usability study: **yes** |
| 10 | **Webcam tools** (UCL MotionInput, GestureOS, HandX, GiMeSpace Cam Control, Pawvis, Neural Lab AirTouch) | Ordinary webcam | Mostly mouse replacement: pinch-click, scroll gestures, custom gesture-to-action bindings; one is research/non-commercial licensed | Our closest competitors. Pointer replacement is crowded; a 3D workspace with feedback, calibration and a study kit is less so | 3D manipulation, calibration, profiles, voice, study mode: **yes**. User-defined gesture bindings: **not yet** |

## Patterns that recur across the products

1. **Pinch is the universal click.** Quest, Vision Pro, HoloLens 2, GestureOS and Virtual Touch Screen all use it. We use it too.
2. **Hold and flick extend one gesture.** Vision Pro's hold-for-options and flick-to-scroll avoid needing more shapes.
3. **Engage and disengage matter.** Kinect guidelines, and Quest's accidental-exit problem, both argue for deliberate, hard-to-trigger mode changes.
4. **Always a second way in.** BMW, Quest and HoloLens all keep a conventional alternative.
5. **Say where the sensor can see.** Kinect and Samsung both depend on range and position guidance.
6. **Privacy and local processing are features** (Soli, Pawvis).
7. **Small, well-tested vocabularies beat large ones.**

## Where this project is behind, in priority order

1. ~~Pinch-and-hold context menu~~ (built in 1.2.0: colour, duplicate, delete, close).
2. On-screen "move closer / move back / more light" guidance from hand size and confidence.
3. Pinch-flick scrolling for the panel.
4. User-defined gesture-to-action bindings.
5. Dedicated-sensor support (for example Leap) behind the existing protocol.
6. Real-world accuracy figures: none exist yet. They need people and a camera, and are the main gap.

## Sources

- [Leap Motion Controller 2 (CES Innovation Awards)](https://ces.tech/innovation-awards/leap-motion-controller-2), [Hyperion announcement](https://www.notebookcheck.net/Ultraleap-releases-Hyperion-a-high-performance-high-accuracy-hand-tracker-software-for-Leap-Motion-Controller-2-and-AR-VR-XR-headsets.835772.0.html)
- [Meta Quest hand and body tracking help](https://www.meta.com/help/quest/290147772643252/), [Meta palm-pinch accidental exits report](https://developers.meta.com/vr/support/investigations/2170032150456819/)
- [Apple: Use gestures with Apple Vision Pro](https://support.apple.com/en-asia/117741), [UploadVR on Vision Pro controls](https://www.uploadvr.com/apple-vision-pro-gesture-controls/)
- [Microsoft: Direct manipulation with hands](https://learn.microsoft.com/ar-sa/windows/mixed-reality/design/direct-manipulation), [HoloLens 2 gestures](https://learn.microsoft.com/en-us/dynamics365/mixed-reality/guides/authoring-gestures-hl2)
- [Google: Soli radar in Pixel 4](https://research.google/blog/soli-radar-based-perception-and-interaction-in-pixel-4/), [Google Pixel 4 features](https://blog.google/products/pixel/new-features-pixel4/)
- [Kinect for Windows Human Interface Guidelines v1.8 (excerpts)](https://www.scribd.com/doc/203774476/Human-Interface-Guidelines-v1-8-0), [Berkeley gesture UI report](https://www2.eecs.berkeley.edu/Pubs/TechRpts/2013/EECS-2013-101.html)
- [Samsung TV gesture interaction](https://www.samsung.com/ie/support/tv-audio-video/control-your-samsung-tv-with-gesture-interaction/)
- [TechRadar on Mudra Band](https://techradar.com/health-fitness/smartwatches/this-clever-apple-watch-strap-brings-gesture-controls-to-your-iphone-and-apple-tv), [T3 on Mudra Band](https://www.t3.com/news/this-gesture-controlled-apple-watch-band-means-you-can-ditch-the-tv-remote-forever)
- [BMW gesture control guide](https://www.bmwblog.com/2022/10/07/bmw-gesture-control-how-to-guide/), [TechCrunch on BMW gestures](https://techcrunch.com/2019/11/04/bmws-magical-gesture-control-finally-makes-sense-as-touchscreens-take-over-cars)
- [Neural Lab AirTouch (Engadget)](https://www.engadget.com/computing/accessories/neural-labs-airtouch-brings-gesture-control-to-windows-and-android-devices-with-just-a-webcam-180031750.html), [UCL MotionInput](https://xip.cs.ucl.ac.uk/product/UCL-MotionInput-3-noncommercial-use), [GestureOS](https://futurifind.itch.io/gestureos)
