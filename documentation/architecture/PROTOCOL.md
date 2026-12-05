# Vision ↔ Graphics protocol (version 1)

Two local UDP channels on `127.0.0.1`. Nothing is reachable from other computers.

| Direction | Port | Content |
|---|---|---|
| Vision → Graphics | `50555` | `input` (about 30/s) and `command` messages |
| Graphics → Vision | `50556` | `control` requests (calibrate, profile, smoothing, voice) |

Every message is one UTF-8 JSON object in one datagram (under 4 KB in practice; anything over 64 KB is rejected).

## Conventions (agreed once, used everywhere)

- Coordinates are **mirrored like a mirror**: `x = 0` is the user's left, `y = 0` is the **top**. Both are in `0..1` of the *workspace* (the calibrated part of the camera image) and clamped at the edges.
- `rotation_value` is wrist roll divided by π, so `-1..1` means −180°..180°, relative to the calibrated neutral pose.
- `two_hand_distance` is the distance between the two hands in image-height units (`null` with one hand).
- Timestamps are Unix milliseconds. Both programs run on one computer, so their clocks agree.

## `input` message (Vision → Graphics)

| Field | Type | Meaning |
|---|---|---|
| `v` | int | Protocol version, must be `1` |
| `type` | string | `"input"` |
| `session` | int | Random per run of the vision engine; a new value means "sender restarted" |
| `seq` | int | Increases by one per message within a session |
| `timestamp_ms` | int | When the observation was produced |
| `hand_detected` | bool | A usable hand is tracked |
| `gesture` | string | `NONE OPEN_PALM PINCH FIST POINT VICTORY THUMBS_UP` (stabilised over several frames) |
| `x`, `y` | number | Smoothed cursor position |
| `pinch_active` | bool | `gesture == PINCH` (hysteresis applied) |
| `pinch_strength` | number | 0 open … 1 firmly pinched |
| `rotation_value` | number | See above |
| `hand_scale` | number | Palm length in image-height units (a distance cue) |
| `tracking_confidence` | number | MediaPipe handedness score; the app pauses below 0.4 |
| `two_hand_distance` | number or null | See above |
| `second_pinch` | bool | The second hand is pinching (starts two-hand scaling) |
| `calibrating`, `calibration_progress`, `status` | bool, number, string | Calibration feedback and status line |
| `camera_ok`, `fps`, `processing_ms`, `profile`, `voice` | | Diagnostics |
| `landmarks` | up to two hands of 21 `[x,y]` points | Raw landmarks for the hand-view panel |

Example (abridged):

```json
{"v":1,"type":"input","session":1812,"seq":4411,"timestamp_ms":1731672000123,
 "hand_detected":true,"gesture":"PINCH","x":0.54,"y":0.38,"pinch_active":true,
 "pinch_strength":0.91,"rotation_value":0.04,"tracking_confidence":0.93,"two_hand_distance":null}
```

## `command` message (Vision → Graphics)

`{"v":1,"type":"command","session":…,"seq":…,"command":"add","arg":"sphere","source":"voice"}`

Commands: `undo redo reset next_scene delete duplicate reset_camera menu(open|close) record(start|stop|play) screenshot help add(<shape>) colour(<name>)`.

## `control` message (Graphics → Vision)

`{"control":"calibrate"}`, `{"control":"profile","value":"alice"}`, `{"control":"smoothing","value":0.7}`, `{"control":"hand","value":"Left"}`, `{"control":"voice","value":true}`, `{"control":"cancel_calibration"}`, `{"control":"quit"}`.

## Safety rules (what the receiver does)

| Situation | Behaviour |
|---|---|
| Malformed JSON, wrong version, wrong types, missing fields | Message dropped and counted as *invalid* |
| Numbers out of range | Clamped, never trusted |
| Duplicate or out-of-order `seq` in a session | Dropped |
| `session` changes | Sequence tracking restarts |
| Timestamp older than 1.5 s (or in the future) | Dropped as *stale* |
| No message for 0.5 s, `hand_detected=false`, or confidence below 0.4 | Treated as **tracking lost**: a drag is frozen and committed, and the user must relax their hand before grabbing again |
| No message for 1.5 s | Top bar shows "Vision engine: offline"; the mouse takes over |
| Port already in use | App starts anyway with the mouse only, and says so |
