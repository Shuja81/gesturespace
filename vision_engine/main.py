"""GestureSpace 3D vision engine: webcam -> gestures -> UDP.

    python main.py [--camera 0] [--profile default] [--voice] [--no-preview]

Preview keys: C calibrate, V voice on/off, Esc or Q quit.
"""
from __future__ import annotations

import argparse
import sys
import time

import cv2

import gesture_recognition as gr
from calibration import Profile
from communication import CONTROL_PORT, INPUT_PORT, ControlReceiver, Sender
from desktop_mode import DesktopMode
from hand_tracking import Camera, HandTracker
from pipeline import GesturePipeline
from voice_commands import VoiceListener

WINDOW = "GestureSpace 3D - Hand tracking"
BONES = ((0, 1), (1, 2), (2, 3), (3, 4), (0, 5), (5, 6), (6, 7), (7, 8), (5, 9), (9, 10), (10, 11),
         (11, 12), (9, 13), (13, 14), (14, 15), (15, 16), (13, 17), (17, 18), (18, 19), (19, 20), (0, 17))
COLOURS = {gr.PINCH: (80, 200, 255), gr.OPEN_PALM: (120, 230, 120), gr.FIST: (90, 90, 250)}


def draw_preview(frame, msg: dict, pipe: GesturePipeline, fps: float, voice: VoiceListener) -> None:
    h, w = frame.shape[:2]
    p = pipe.profile
    cv2.rectangle(frame, (int(p.left * w), int(p.top * h)), (int(p.right * w), int(p.bottom * h)), (110, 110, 110), 1)
    colour = COLOURS.get(msg["gesture"], (230, 200, 120))
    for pts in msg["landmarks"]:
        px = [(int(x * w), int(y * h)) for x, y in pts]
        for a, b in BONES:
            cv2.line(frame, px[a], px[b], colour, 2, cv2.LINE_AA)
        for c in px:
            cv2.circle(frame, c, 3, (255, 255, 255), -1, cv2.LINE_AA)
    cv2.rectangle(frame, (0, 0), (w, 30), (25, 25, 25), -1)
    text = f"{msg['gesture']}  pinch {msg['pinch_strength']:.2f}  {fps:.0f} fps  voice: {voice.status}"
    if not msg["hand_detected"]:
        text = f"Show your hand to the camera  {fps:.0f} fps"
    cv2.putText(frame, text, (8, 20), cv2.FONT_HERSHEY_SIMPLEX, 0.5, (255, 255, 255), 1, cv2.LINE_AA)
    note = msg["status"] or "C calibrate | V voice | Q quit"
    cv2.rectangle(frame, (0, h - 28), (w, h), (25, 25, 25), -1)
    cv2.putText(frame, note, (8, h - 9), cv2.FONT_HERSHEY_SIMPLEX, 0.5, (255, 255, 255), 1, cv2.LINE_AA)
    if msg["calibrating"]:
        cv2.rectangle(frame, (0, h - 32), (int(w * msg["calibration_progress"]), h - 28), (120, 230, 120), -1)
    cv2.imshow(WINDOW, frame)


def handle_control(msg: dict, pipe: GesturePipeline, voice: VoiceListener, desktop: DesktopMode) -> bool:
    """Apply one request from the graphics app. Returns False to quit."""
    kind, value = msg["control"], msg.get("value")
    if kind == "calibrate":
        pipe.start_calibration()
    elif kind == "cancel_calibration":
        pipe.cancel_calibration()
    elif kind == "profile" and isinstance(value, str):
        pipe.set_profile(Profile.load(value))
        pipe.status = f"Profile: {pipe.profile.name}"
    elif kind == "smoothing" and isinstance(value, (int, float)):
        pipe.profile.smoothing = min(1.0, max(0.0, float(value)))
        pipe.refresh_profile()
    elif kind == "filter" and value in ("oneeuro", "average"):
        pipe.profile.filter = value
        pipe.refresh_profile()
    elif kind == "delete_profile" and isinstance(value, str):
        removed = Profile.delete(value)
        pipe.set_profile(Profile(name=value))
        pipe.status = "Profile deleted" if removed else "No saved profile to delete"
    elif kind == "hand" and value in ("Left", "Right"):
        pipe.profile.hand = value
    elif kind == "desktop":
        desktop.set_enabled(bool(value))
        pipe.status = desktop.notice
    elif kind == "voice":
        voice.start() if value else voice.stop()
    elif kind == "quit":
        return False
    return True


def list_cameras() -> int:
    """Report which camera numbers deliver frames, so --camera N can be chosen without guessing."""
    backend = cv2.CAP_DSHOW if sys.platform == "win32" else cv2.CAP_ANY
    found = 0
    for index in range(5):
        cap = cv2.VideoCapture(index, backend)
        if cap.isOpened():
            good, frame = cap.read()
            if good:
                print(f"camera {index}: {frame.shape[1]}x{frame.shape[0]}")
                found += 1
        cap.release()
    if not found:
        print("No working camera found. Check the connection and that no other app is using it.")
    return 0 if found else 1


def main() -> int:
    ap = argparse.ArgumentParser(description="GestureSpace 3D vision engine")
    ap.add_argument("--camera", type=int, default=0)
    ap.add_argument("--profile", default="default")
    ap.add_argument("--port", type=int, default=INPUT_PORT)
    ap.add_argument("--control-port", type=int, default=CONTROL_PORT)
    ap.add_argument("--voice", action="store_true", help="start with voice commands on")
    ap.add_argument("--no-preview", action="store_true")
    ap.add_argument("--list-cameras", action="store_true", help="show which camera numbers work, then exit")
    ap.add_argument("--seconds", type=float, default=0, help="stop after this long (0 = run until quit)")
    args = ap.parse_args()

    if args.list_cameras:
        return list_cameras()
    if sys.version_info >= (3, 13):
        print("MediaPipe supports Python 3.9-3.12 only. Run scripts\\setup.ps1 to create a compatible environment.", file=sys.stderr)
        return 1
    try:
        control = ControlReceiver(port=args.control_port)
    except OSError:
        print(f"Port {args.control_port} is busy. Is the vision engine already running?", file=sys.stderr)
        return 1
    sender = Sender(port=args.port)
    pipe = GesturePipeline(Profile.load(args.profile))
    voice = VoiceListener()
    desktop = DesktopMode()
    if args.voice:
        voice.start()
    try:
        tracker = HandTracker()
    except Exception as exc:  # missing or broken MediaPipe install
        print(f"Hand tracking could not start ({exc}). Run scripts\\setup.ps1 to repair the Python environment.", file=sys.stderr)
        sender.close()
        control.close()
        return 1
    camera = Camera(args.camera)
    print(f"Sending to 127.0.0.1:{args.port}. Press Q in the preview or Ctrl+C to stop.")

    started = last_time = time.monotonic()
    last_id, last_beat, fps = 0, 0.0, 0.0
    frames = detected = 0
    running = True
    try:
        while running:
            now = time.monotonic()
            if args.seconds and now - started > args.seconds:
                break
            for m in control.poll():
                running = handle_control(m, pipe, voice, desktop) and running
            desktop.poll_hotkey()
            while not voice.commands.empty():
                name, arg, spoken = voice.commands.get()
                sender.command(name, arg)
                pipe.status = f'Heard "{spoken}"'
            frame_id, frame = camera.latest()
            if frame is None or frame_id == last_id:
                # Heartbeat, so the app can tell "no camera" from "vision engine not running".
                if now - max(last_time, last_beat) > 0.4:
                    last_beat = now
                    msg = pipe.process([], now)
                    msg.update(camera_ok=False, status="Camera not available", fps=0, voice=voice.status)
                    sender.send(msg)
                time.sleep(0.002)
            else:
                last_id = frame_id
                h, w = frame.shape[:2]
                begin = time.perf_counter()
                hands = tracker.process(frame)
                now = time.monotonic()
                fps = 0.9 * fps + 0.1 / max(now - last_time, 1e-3)
                last_time = now
                msg = pipe.process(hands, now, w / h)
                desktop.feed(msg, now)
                if desktop.notice:
                    pipe.status, desktop.notice = desktop.notice, ""
                msg["status"] = msg["status"] or pipe.status
                msg.update(
                    desktop=desktop.enabled,
                    brightness=round(float(cv2.resize(frame, (32, 24)).mean()) / 255.0, 3),
                    camera_ok=True, fps=round(fps, 1), voice=voice.status, profile=pipe.profile.name,
                    processing_ms=round((time.perf_counter() - begin) * 1000, 1),
                )
                sender.send(msg)
                frames += 1
                detected += msg["hand_detected"]
                if not args.no_preview:
                    draw_preview(frame.copy(), msg, pipe, fps, voice)
            if not args.no_preview:
                key = cv2.waitKey(1) & 0xFF
                if key in (27, ord("q")):
                    break
                if key == ord("c"):
                    pipe.start_calibration()
                if key == ord("v"):
                    voice.stop() if voice.running else voice.start()
    except KeyboardInterrupt:
        pass
    finally:
        voice.stop()
        camera.close()
        tracker.close()
        sender.close()
        control.close()
        if not args.no_preview:
            cv2.destroyAllWindows()
    print(f"Processed {frames} frames, hand seen in {detected}, last rate {fps:.1f} fps.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
