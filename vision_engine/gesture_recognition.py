"""Rule-based gesture classification from 21 hand landmarks.

All distances are divided by the palm length, so the rules do not depend on how far
the hand is from the camera. Nothing here imports OpenCV or MediaPipe, which keeps it
unit-testable.
"""
from __future__ import annotations

import math
from dataclasses import dataclass, field

from hand_tracking import Hand

NONE = "NONE"
OPEN_PALM = "OPEN_PALM"
PINCH = "PINCH"
FIST = "FIST"
POINT = "POINT"
VICTORY = "VICTORY"
THUMBS_UP = "THUMBS_UP"
GESTURES = (NONE, OPEN_PALM, PINCH, FIST, POINT, VICTORY, THUMBS_UP)

WRIST, THUMB_IP, THUMB_TIP = 0, 3, 4
INDEX_MCP, INDEX_TIP = 5, 8
MIDDLE_MCP, PINKY_MCP = 9, 17
#            tip, pip
FINGERS = {"index": (8, 6), "middle": (12, 10), "ring": (16, 14), "pinky": (20, 18)}


@dataclass
class PinchThresholds:
    """Hysteresis pair: pinch starts below ``enter`` and only ends above ``exit``."""

    enter: float = 0.28
    exit: float = 0.42

    def __post_init__(self) -> None:
        if not 0 < self.enter < self.exit:
            raise ValueError("need 0 < enter < exit")


@dataclass
class HandFeatures:
    x: float
    y: float
    palm: float
    roll: float
    pinch_ratio: float
    pinch_strength: float
    index_reach: float  # index tip to wrist, in palm lengths
    extended: dict[str, bool] = field(default_factory=dict)


def _dist(a, b) -> float:
    return math.hypot(a[0] - b[0], a[1] - b[1])


def wrap_angle(angle: float) -> float:
    """Wrap an angle in radians to [-pi, pi)."""
    return (angle + math.pi) % (2 * math.pi) - math.pi


def extract_features(
    hand: Hand, aspect: float = 4 / 3, thresholds: PinchThresholds | None = None
) -> HandFeatures:
    """Measure a hand. ``aspect`` is width/height, used so x and y share one unit."""
    th = thresholds or PinchThresholds()
    p = [(x * aspect, y) for x, y in hand.points]
    # When the hand points at the camera the palm foreshortens; its width is a second opinion.
    palm = max(_dist(p[WRIST], p[MIDDLE_MCP]), 1.2 * _dist(p[INDEX_MCP], p[PINKY_MCP]), 1e-6)

    extended = {}
    for name, (tip, pip) in FINGERS.items():
        extended[name] = _dist(p[tip], p[WRIST]) > 1.12 * _dist(p[pip], p[WRIST])
    # The thumb counts as extended when its tip is clearly away from the palm.
    extended["thumb"] = (
        _dist(p[THUMB_TIP], p[PINKY_MCP]) > 1.1 * _dist(p[THUMB_IP], p[PINKY_MCP])
        and _dist(p[THUMB_TIP], p[INDEX_MCP]) > 0.45 * palm
    )

    ratio = _dist(p[THUMB_TIP], p[INDEX_TIP]) / palm
    strength = min(1.0, max(0.0, (2 * th.exit - ratio) / (2 * th.exit - th.enter)))
    # The cursor is weighted towards the wrist: the wrist barely moves when the hand
    # twists, so rotating an object does not also drag it.
    knuckles = [hand.points[i] for i in (5, 9, 13, 17)]
    kx = sum(q[0] for q in knuckles) / 4
    ky = sum(q[1] for q in knuckles) / 4
    wx, wy = hand.points[WRIST]
    dx = p[MIDDLE_MCP][0] - p[WRIST][0]
    dy = p[MIDDLE_MCP][1] - p[WRIST][1]
    return HandFeatures(
        x=0.6 * wx + 0.4 * kx,
        y=0.6 * wy + 0.4 * ky,
        palm=palm,
        roll=math.atan2(dx, -dy),
        pinch_ratio=ratio,
        pinch_strength=strength,
        index_reach=_dist(p[INDEX_TIP], p[WRIST]) / palm,
        extended=extended,
    )


class GestureClassifier:
    """Classifies one hand. Keeps pinch state, so use one instance per tracked hand."""

    def __init__(self, thresholds: PinchThresholds | None = None):
        self.thresholds = thresholds or PinchThresholds()
        self.pinching = False

    def reset(self) -> None:
        self.pinching = False

    def classify(self, f: HandFeatures) -> str:
        e = f.extended
        count = sum(e[n] for n in FINGERS)
        closed = count == 0
        limit = self.thresholds.exit if self.pinching else self.thresholds.enter
        # In a fist the thumb also rests on the index finger. Starting a pinch therefore
        # needs another finger visibly open. An ongoing pinch may relax those fingers, and
        # only becomes a fist when the index tip is folded right into the palm.
        others_open = e["middle"] or e["ring"] or e["pinky"]
        folded = closed and f.index_reach < 0.95
        if f.pinch_ratio < limit and not folded and (self.pinching or others_open):
            self.pinching = True
            return PINCH
        self.pinching = False
        if closed:
            return THUMBS_UP if e["thumb"] else FIST
        if count == 4:
            return OPEN_PALM
        if e["index"] and count == 1:
            return POINT
        if e["index"] and e["middle"] and count == 2:
            return VICTORY
        return NONE
