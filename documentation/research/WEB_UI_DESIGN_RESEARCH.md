# Designing the GestureSpace web UI: evidence and decisions

*Deep-research run, 2026-11-25, eight searches. Excerpts only; where a search found nothing, the gap is stated rather than filled.*

## Evidence

| Topic | What the sources say | Source |
|---|---|---|
| **Target size** | WCAG 2.2 AA requires targets of at least 24×24 CSS px (spacing exception); the AAA criterion asks 44×44; Apple's iOS minimum is 44×44 pt. **No source found for mid-air targets** (the visionOS 60 pt figure could not be confirmed) | [WCAG 2.2 SC 2.5.8](https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum), [Smashing](https://smashingmagazine.com/2024/07/getting-bottom-minimum-wcag-conformant-interactive-element-size/) |
| **Dark theme** | Body text 4.5:1 minimum (3:1 large); Apple suggests 7:1 for small custom text; avoid pure black and pure white; shadows fail on dark surfaces so raise elevation with lighter surface tones; saturated accents vibrate, so use softer ones | [Toptal](https://www.toptal.com/designers/ui/dark-mode-ui-design-tips), [Apple HIG](https://developer.apple.com/design/human-interface-guidelines/dark-mode.md), [LogRocket](https://blog.logrocket.com/ux-design/dark-mode-ui-design-best-practices-and-examples/) |
| **Glassmorphism** | **No evidence found** on its accessibility effect; treat translucent surfaces as a risk and keep solid-enough backgrounds | gap |
| **Editor layout** | Blender: left tool strip, header on top, properties on the right, advanced settings collapsed by default, hideable regions; crowding the upper-right of the viewport is a known complaint. Godot and Modo use the same toolbar / side panel / bottom panel pattern | [Blender HIG](https://developer.blender.org/docs/features/interface/human_interface_guidelines/editors/), [Blender 2.80 UI](https://wiki.blender.org/release_notes/2.80/ui/) |
| **Onboarding** | Teach by doing, keep tours short and tied to one action, contextual hints beat forced tours, defer advanced features (progressive disclosure), empty states should invite action and offer a sample. Mostly vendor advice, not research | [Appcues](https://www.appcues.com/blog/user-onboarding-guide), [Userpilot](https://userpilot.com/blog/progressive-disclosure/) |
| **Motion** | Direct manipulation under about 150 ms; transitions around 200–300 ms with asymmetric easing; productive motion faster than expressive; **reduced-motion guidance not found in these results** (WCAG 2.3.3 and the media query are known standards but were not retrieved here) | [Material](https://m1.material.io/motion/duration-easing.html), [SAP Fiori](https://www.sap.com/design-system/fiori-design-web/v1-84/foundations/visual/motion-design) |
| **Camera permission** | Explain why before the browser prompt (a "pre-prompt"), never ask on page load, offer to continue without the camera; users were 12 % more likely to grant when given a reason (NN/g); Google Meet reduced blocks with this approach | [web.dev](https://web.dev/articles/permissions-best-practices), [NN/g](https://www.nngroup.com/articles/permission-requests/), [Meet case](https://web.dev/case-studies/google-meet-permissions-best-practices) |
| **Command palette** | Fully keyboard-operable, labelled input, visible focus, ARIA combobox pattern, show shortcuts next to commands, avoid single-character shortcuts by default or let users turn them off | [Primer](https://primer.style/accessibility/patterns/keyboard-shortcuts), [Dynatrace](https://developer.dynatrace.com/develop/guides/keyboard-shortcuts/plan-keyboard-shortcuts/) |
| **Web hand tracking** | `@mediapipe/tasks-vision`: load WASM with `FilesetResolver`, `HandLandmarker` with `runningMode: "VIDEO"`, optional GPU delegate; `detectForVideo` is synchronous and blocks the UI thread (workers suggested) | [MediaPipe web guide](https://developers.google.com/edge/mediapipe/solutions/vision/hand_landmarker/web_js) |

## Design system decisions

| Area | Decision | Basis |
|---|---|---|
| Surfaces | Four elevation tones from #0d1117 up to #232b3d; no pure black; text #e8ecf6 on #141a26 gives about 14:1; muted text kept above 7:1 | dark-theme findings |
| Accent | Soft periwinkle #8aa4ff and mint #6ee7c8, not saturated primaries | saturation finding |
| Glass | Used only on the floating coach bar over the 3D view, with a solid-enough fill (90 % opaque) so contrast never depends on what is behind it | glassmorphism gap |
| Targets | 44 px minimum everywhere, 56 px for controls meant to be hit by hand; spacing at least 8 px | WCAG AAA, mid-air gap handled conservatively |
| Layout | Left tool strip, slim top status bar, right inspector with collapsed advanced section, bottom coach bar, hideable panels, viewport first | editor patterns |
| Motion | 120 ms for hover/press feedback, 220 ms for panels, asymmetric ease-out; all of it removed under `prefers-reduced-motion` | motion findings, WCAG standard |
| Onboarding | Value-first: the app is usable with the mouse immediately; a camera pre-prompt explains local processing and offers "continue without camera"; seven interactive lessons that check themselves; a "Watch demo" option for people without a camera | onboarding, permission findings |
| Keyboard | Command palette (Ctrl+K) with shortcuts shown; single-key shortcuts can be turned off in settings | palette findings |
| Hand UI | Pinch or dwell on any control; dwell ring visible; dwell time adjustable | accessibility findings |
| Performance | Detection runs once per video frame; the page shows live fps and warns when slow or dark | web hand-tracking guide |
| Practical features | Import your own `.glb` model, export PNG and JSON, autosave, installable and offline (PWA), undo/redo | real-world project survey |

## Honest limits

These are directional design decisions from practitioner and standards sources, not tested in this project. The only way to know whether the UI is easy to use is the usability study in `evaluation/`, with real participants.
