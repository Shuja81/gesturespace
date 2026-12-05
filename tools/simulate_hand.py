"""Drive the graphics app without a webcam, through the real gesture pipeline.

    python tools/simulate_hand.py            run the scripted tour once
    python tools/simulate_hand.py --loop     repeat until Ctrl+C

Synthetic landmarks go through the same classification, smoothing and UDP code as camera
input, so this is also the integration test. Results from it are NOT usability data.
"""
from __future__ import annotations

import argparse
import math
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT / "vision_engine"), str(ROOT / "tools")]

from calibration import Profile  # noqa: E402
from communication import INPUT_PORT, Sender  # noqa: E402
from hand_model import make_hand  # noqa: E402
from pipeline import GesturePipeline  # noqa: E402

# (seconds, gesture, x, y, roll in degrees, second hand x or None) -- x/y in workspace units.
# Values are interpolated from the previous row. gesture None = hand out of view.
TOUR = [
    (0.8, "OPEN_PALM", 0.35, 0.40, 0, None),
    (1.0, "OPEN_PALM", 0.50, 0.50, 0, None),   # activate, hover the middle object
    (0.6, "PINCH", 0.50, 0.50, 0, None),       # grab
    (1.4, "PINCH", 0.62, 0.40, 0, None),       # move
    (0.5, "OPEN_PALM", 0.62, 0.40, 0, None),   # release
    (0.6, "PINCH", 0.62, 0.40, 0, None),
    (1.2, "PINCH", 0.62, 0.40, 45, None),      # rotate
    (0.5, "OPEN_PALM", 0.62, 0.40, 45, None),
    (0.5, "OPEN_PALM", 0.62, 0.40, 0, None),
    (0.7, "PINCH", 0.62, 0.40, 0, 0.30),       # two hands
    (1.2, "PINCH", 0.62, 0.40, 0, 0.05),       # scale up
    (0.5, "OPEN_PALM", 0.62, 0.40, 0, None),
    (0.6, "PINCH", 0.62, 0.40, 0, None),
    (0.8, "PINCH", 0.45, 0.50, 0, None),
    (1.2, None, 0.45, 0.50, 0, None),          # tracking lost during a drag
    (0.8, "OPEN_PALM", 0.45, 0.50, 0, None),
    (1.2, "THUMBS_UP", 0.45, 0.50, 0, None),   # undo
    (0.5, "OPEN_PALM", 0.45, 0.50, 0, None),
]


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--loop", action="store_true")
    ap.add_argument("--port", type=int, default=INPUT_PORT)
    ap.add_argument("--rate", type=float, default=30.0)
    args = ap.parse_args()
    sender, profile = Sender(port=args.port), Profile(name="simulator")
    pipe = GesturePipeline(profile)

    def to_image(u: float, v: float, roll: float):
        x = profile.left + u * (profile.right - profile.left)
        y = profile.top + v * (profile.bottom - profile.top)
        # Keep the wrist fixed while the hand twists, as a real wrist does.
        return x, y

    sent = 0
    try:
        while True:
            x, y, roll, sx = 0.35, 0.40, 0.0, 0.30
            for secs, gesture, tx, ty, troll, tsx in TOUR:
                n = max(1, int(secs * args.rate))
                for i in range(n):
                    k = 0.5 - 0.5 * math.cos(math.pi * (i + 1) / n)
                    cx, cy, r = x + (tx - x) * k, y + (ty - y) * k, roll + (troll - roll) * k
                    hands = []
                    if gesture:
                        ix, iy = to_image(cx, cy, r)
                        hands.append(make_hand(gesture, ix, iy, 0.16, math.radians(r)))
                        if tsx is not None:
                            jx, jy = to_image(sx + (tsx - sx) * k, cy, 0)
                            hands.append(make_hand(gesture, jx, jy, 0.16, side="Left"))
                    msg = pipe.process(hands, time.monotonic())
                    msg.update(camera_ok=True, fps=args.rate, profile="simulator", voice="off")
                    sent += sender.send(msg)
                    time.sleep(1 / args.rate)
                x, y, roll = tx, ty, troll
                if tsx is not None:
                    sx = tsx
            if not args.loop:
                break
    except KeyboardInterrupt:
        pass
    print(f"Sent {sent} messages.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
