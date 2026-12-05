"""Hands in, protocol message out. Pure logic: no camera, window or socket."""
from __future__ import annotations

import math
from dataclasses import dataclass, field

import gesture_recognition as gr
from calibration import Calibrator, Profile
from gesture_smoothing import AngleFilter, DeadZone, GestureStabilizer, MovingAverage, OneEuroFilter
from hand_tracking import Hand

MAX_JUMP = 0.28  # furthest a hand may plausibly move between frames (image widths)
REACQUIRE_S = 0.35  # how long a lost hand keeps its slot before another may take it


@dataclass
class HandSlot:
    """One tracked hand with its own filters, so two hands never share state."""

    profile: Profile
    classifier: gr.GestureClassifier = field(init=False)

    def __post_init__(self) -> None:
        self.classifier = gr.GestureClassifier(self.profile.thresholds())
        self.stabilizer = GestureStabilizer(frames=2, release_frames=1)
        self.dead_zone = DeadZone()
        self.fx = self.fy = None
        self.froll = AngleFilter()
        self.fpalm = OneEuroFilter(1.0, 1.0)
        self.apply_profile(self.profile)
        self.clear()

    def apply_profile(self, profile: Profile) -> None:
        self.profile = profile
        self.classifier.thresholds = profile.thresholds()
        want = MovingAverage if profile.filter == "average" else OneEuroFilter
        if not isinstance(self.fx, want) or (want is MovingAverage and self.fx.window != profile.window):
            self.fx, self.fy = (want(profile.window), want(profile.window)) if want is MovingAverage else (want(beta=20.0), want(beta=20.0))
        if want is OneEuroFilter:
            self.fx.min_cutoff = self.fy.min_cutoff = profile.min_cutoff()

    def clear(self) -> None:
        for f in (self.classifier, self.stabilizer, self.dead_zone, self.fx, self.fy, self.froll, self.fpalm):
            if f is not None:
                f.reset()
        self.last_xy: tuple[float, float] | None = None
        self.last_seen = -math.inf
        self.hand: Hand | None = None
        self.features: gr.HandFeatures | None = None
        self.gesture = gr.NONE
        self.x = self.y = 0.5
        self.roll = 0.0
        self.palm = 0.0

    def feed(self, hand: Hand, f: gr.HandFeatures, t: float) -> None:
        self.hand, self.features = hand, f
        self.gesture = self.stabilizer(self.classifier.classify(f))
        u, v = self.profile.map_point(f.x, f.y)
        self.x, self.y = self.dead_zone(self.fx(u, t), self.fy(v, t))
        self.roll = self.froll(gr.wrap_angle(f.roll - self.profile.neutral_roll), t)
        self.palm = self.fpalm(f.palm, t)
        self.last_xy, self.last_seen = (f.x, f.y), t

    def miss(self, t: float) -> None:
        self.hand = self.features = None
        self.gesture = gr.NONE
        if self.last_xy is not None and t - self.last_seen > REACQUIRE_S:
            self.clear()


class GesturePipeline:
    def __init__(self, profile: Profile | None = None):
        self.profile = profile or Profile()
        self.slots = [HandSlot(self.profile), HandSlot(self.profile)]
        self.calibrator: Calibrator | None = None
        self.status = ""
        self._last_t: float | None = None

    def set_profile(self, profile: Profile) -> None:
        self.profile = profile
        for s in self.slots:
            s.apply_profile(profile)
            s.clear()

    def refresh_profile(self) -> None:
        for s in self.slots:
            s.apply_profile(self.profile)

    def start_calibration(self) -> None:
        self.calibrator = Calibrator(self.profile)

    def cancel_calibration(self) -> None:
        self.calibrator = None
        self.status = "Calibration cancelled"

    def _assign(self, hands: list[Hand], feats: list[gr.HandFeatures], t: float) -> None:
        """Keep each slot on the same physical hand by nearest-position matching."""
        pairs = []
        for si, slot in enumerate(self.slots):
            if slot.last_xy is None:
                continue
            for hi, f in enumerate(feats):
                d = math.hypot(f.x - slot.last_xy[0], f.y - slot.last_xy[1])
                if d < MAX_JUMP:
                    pairs.append((d, si, hi))
        free = list(range(len(hands)))
        used: dict[int, int] = {}
        for _, si, hi in sorted(pairs):
            if si not in used and hi in free:
                used[si] = hi
                free.remove(hi)
        # New hands take empty slots, preferred hand first. A slot that is only briefly
        # lost stays reserved so control never hops to the other hand mid-drag.
        free.sort(key=lambda i: hands[i].handedness != self.profile.hand)
        for si, slot in enumerate(self.slots):
            if si in used or not free:
                continue
            if slot.last_xy is None or t - slot.last_seen > REACQUIRE_S:
                slot.clear()
                used[si] = free.pop(0)
        for si, slot in enumerate(self.slots):
            if si in used:
                slot.feed(hands[used[si]], feats[used[si]], t)
            else:
                slot.miss(t)
        # With only the second hand left, promote it once the first slot has been given up.
        a, b = self.slots
        if a.last_xy is None and b.last_xy is not None:
            self.slots.reverse()

    def process(self, hands: list[Hand], t: float, aspect: float = 4 / 3) -> dict:
        dt = 0.0 if self._last_t is None else max(0.0, min(0.1, t - self._last_t))
        self._last_t = t
        hands = hands[:2]
        feats = [gr.extract_features(h, aspect, self.profile.thresholds()) for h in hands]
        self._assign(hands, feats, t)
        main, other = self.slots

        calibrating = False
        if self.calibrator:
            self.calibrator.update(main.features, main.gesture, dt)
            if self.calibrator.done:
                self.status = self.calibrator.message
                self.calibrator = None
                self.profile.save()
                self.refresh_profile()
            else:
                calibrating = True

        found = main.hand is not None
        both = found and other.hand is not None
        # While calibrating the app must not react to the gestures being sampled.
        gesture = gr.NONE if calibrating else main.gesture
        second = gr.NONE if calibrating else other.gesture
        msg = {
            "hand_detected": found,
            "gesture": gesture if found else gr.NONE,
            "x": round(main.x, 5),
            "y": round(main.y, 5),
            "pinch_active": found and gesture == gr.PINCH,
            "pinch_strength": round(main.features.pinch_strength, 3) if found else 0.0,
            "rotation_value": round(main.roll / math.pi, 5),
            "hand_scale": round(main.palm, 5),
            "tracking_confidence": round(main.hand.score, 3) if found else 0.0,
            "two_hand_distance": None,
            "second_pinch": both and second == gr.PINCH,
            "calibrating": calibrating,
            "calibration_progress": round(self.calibrator.progress, 3) if self.calibrator else 0.0,
            "status": self.calibrator.message if self.calibrator else self.status,
            "landmarks": [],
        }
        if both:
            (ax, ay), (bx, by) = main.last_xy, other.last_xy
            msg["two_hand_distance"] = round(math.hypot((ax - bx) * aspect, ay - by) / aspect, 5)
        for s in (main, other):
            if s.hand is not None:
                msg["landmarks"].append([[round(x, 4), round(y, 4)] for x, y in s.hand.points])
        return msg
