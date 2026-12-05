"""Webcam capture and MediaPipe hand-landmark detection.

Frames are mirrored once here, so every later stage works in "mirror" space:
x = 0 is the user's left, y = 0 is the top. Frames never leave this process.
"""
from __future__ import annotations

import sys
import threading
import time
from dataclasses import dataclass


@dataclass
class Hand:
    """One detected hand. ``points`` holds 21 (x, y) pairs normalised to the image."""

    points: list[tuple[float, float]]
    handedness: str = "Right"
    score: float = 1.0


class Camera:
    """Reads the webcam on a thread and keeps only the newest frame (low latency).

    A camera that is missing or unplugged is retried instead of ending the program.
    """

    def __init__(self, index: int = 0, width: int = 640, height: int = 480):
        self.index, self.width, self.height = index, width, height
        self.ok = False
        self._frame = None
        self._frame_id = 0
        self._lock = threading.Lock()
        self._stop = threading.Event()
        self._thread = threading.Thread(target=self._run, daemon=True)
        self._thread.start()

    def _open(self):
        import cv2

        backend = cv2.CAP_DSHOW if sys.platform == "win32" else cv2.CAP_ANY
        cap = cv2.VideoCapture(self.index, backend)
        cap.set(cv2.CAP_PROP_FPS, 30)
        cap.set(cv2.CAP_PROP_FRAME_WIDTH, self.width)
        cap.set(cv2.CAP_PROP_FRAME_HEIGHT, self.height)
        cap.set(cv2.CAP_PROP_BUFFERSIZE, 1)
        return cap

    def _run(self) -> None:
        import cv2

        cap = None
        failures = 0
        while not self._stop.is_set():
            if cap is None:
                cap = self._open()
                if not cap.isOpened():
                    cap.release()
                    cap = None
                    self.ok = False
                    self._stop.wait(1.0)
                    continue
            good, frame = cap.read()
            if not good:
                failures += 1
                self.ok = False
                if failures > 15:
                    cap.release()
                    cap, failures = None, 0
                self._stop.wait(0.03)
                continue
            failures = 0
            frame = cv2.flip(frame, 1)
            with self._lock:
                self._frame = frame
                self._frame_id += 1
            self.ok = True
        if cap is not None:
            cap.release()

    def latest(self):
        """Return ``(frame_id, frame)``; ``frame`` is None until the first capture."""
        with self._lock:
            return self._frame_id, self._frame

    def close(self) -> None:
        self._stop.set()
        self._thread.join(timeout=2.0)


class HandTracker:
    """Thin wrapper around MediaPipe Hands (the model is bundled, so it runs offline)."""

    def __init__(self, max_hands: int = 2, min_detection: float = 0.5, min_tracking: float = 0.5):
        import mediapipe as mp

        self._hands = mp.solutions.hands.Hands(
            static_image_mode=False,
            max_num_hands=max_hands,
            model_complexity=0,
            min_detection_confidence=min_detection,
            min_tracking_confidence=min_tracking,
        )
        self.inference_ms = 0.0

    def process(self, bgr_frame) -> list[Hand]:
        import cv2

        rgb = cv2.cvtColor(bgr_frame, cv2.COLOR_BGR2RGB)
        rgb.flags.writeable = False
        start = time.perf_counter()
        result = self._hands.process(rgb)
        self.inference_ms = (time.perf_counter() - start) * 1000.0
        hands: list[Hand] = []
        for marks, side in zip(result.multi_hand_landmarks or [], result.multi_handedness or []):
            info = side.classification[0]
            hands.append(Hand([(p.x, p.y) for p in marks.landmark], info.label, float(info.score)))
        return hands

    def close(self) -> None:
        self._hands.close()
