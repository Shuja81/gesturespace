"""Synthetic 21-point hands, used by the tests and by simulate_hand.py (no camera needed)."""
from __future__ import annotations

import math
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "vision_engine"))
from hand_tracking import Hand  # noqa: E402

# Units are palm lengths; wrist at the origin, fingers up (+y).
_MCP = {"index": (0.28, 0.95), "middle": (0.0, 1.0), "ring": (-0.2, 0.95), "pinky": (-0.4, 0.85)}
_DIR = {"index": (0.12, 1.0), "middle": (0.0, 1.0), "ring": (-0.1, 1.0), "pinky": (-0.25, 1.0)}
_ORDER = ("index", "middle", "ring", "pinky")


def _finger(name: str, straight: bool):
    (mx, my), (dx, dy) = _MCP[name], _DIR[name]
    n = math.hypot(dx, dy)
    dx, dy = dx / n, dy / n
    if straight:
        steps = (0.0, 0.42, 0.66, 0.86)
        return [(mx + dx * s, my + dy * s) for s in steps]
    return [(mx, my), (mx, my + 0.16), (mx * 0.9, my - 0.15), (mx * 0.85, my - 0.32)]


def make_hand(gesture: str, cx: float = 0.5, cy: float = 0.5, size: float = 0.2, roll: float = 0.0,
              side: str = "Right", aspect: float = 4 / 3, score: float = 0.95) -> Hand:
    """Build a hand centred near (cx, cy). ``size`` is the palm length in image heights."""
    open_fingers = {
        "OPEN_PALM": set(_ORDER), "PINCH": {"middle", "ring", "pinky"}, "FIST": set(),
        "POINT": {"index"}, "VICTORY": {"index", "middle"}, "THUMBS_UP": set(), "NONE": {"index", "pinky"},
    }[gesture]
    fingers = {n: _finger(n, n in open_fingers) for n in _ORDER}
    thumb = [(0.25, 0.2), (0.5, 0.45), (0.4, 0.6), (0.22, 0.7)]  # folded across the palm
    if gesture == "OPEN_PALM":
        thumb = [(0.25, 0.2), (0.5, 0.42), (0.72, 0.65), (0.9, 0.85)]
    elif gesture == "THUMBS_UP":
        thumb = [(0.25, 0.2), (0.55, 0.4), (0.85, 0.6), (1.1, 0.75)]
    elif gesture == "PINCH":
        fingers["index"] = [(0.28, 0.95), (0.5, 1.2), (0.62, 1.08), (0.62, 0.92)]
        thumb = [(0.25, 0.2), (0.5, 0.42), (0.62, 0.65), (0.64, 0.82)]
    pts = [(0.0, 0.0), *thumb]
    for n in _ORDER:
        pts += fingers[n]
    if side == "Left":
        pts = [(-x, y) for x, y in pts]
    c, s = math.cos(roll), math.sin(roll)
    out = []
    for x, y in pts:
        rx, ry = x * c + y * s, -x * s + y * c  # positive roll leans right on screen
        out.append((cx + rx * size / aspect, cy - (ry - 0.4) * size))
    return Hand(out, side, score)
