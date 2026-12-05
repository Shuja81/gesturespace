"""Guided calibration and per-user profiles (stored as small JSON files)."""
from __future__ import annotations

import json
import re
import statistics
from dataclasses import asdict, dataclass
from pathlib import Path

from gesture_recognition import OPEN_PALM, PINCH, HandFeatures, PinchThresholds

PROFILE_DIR = Path(__file__).resolve().parent / "profiles"


@dataclass
class Profile:
    name: str = "default"
    # The part of the camera image that maps to the full workspace.
    left: float = 0.18
    right: float = 0.82
    top: float = 0.20
    bottom: float = 0.85
    pinch_enter: float = 0.28
    pinch_exit: float = 0.42
    neutral_roll: float = 0.0
    smoothing: float = 0.35  # 0 = fastest, 1 = smoothest
    hand: str = "Right"  # preferred hand when both appear together
    filter: str = "oneeuro"  # "oneeuro" (adaptive) or "average" (moving average)
    window: int = 5  # frames in the moving average

    def thresholds(self) -> PinchThresholds:
        return PinchThresholds(self.pinch_enter, self.pinch_exit)

    def map_point(self, x: float, y: float) -> tuple[float, float]:
        """Map image coordinates to the 0-1 workspace, clamped at the edges."""
        u = (x - self.left) / max(self.right - self.left, 1e-3)
        v = (y - self.top) / max(self.bottom - self.top, 1e-3)
        return min(1.0, max(0.0, u)), min(1.0, max(0.0, v))

    def min_cutoff(self) -> float:
        return 7.0 - 6.0 * min(1.0, max(0.0, self.smoothing))  # 0.35 -> 4.9 Hz: steady when still, instant when moving

    @staticmethod
    def path(name: str, directory: Path = PROFILE_DIR) -> Path:
        safe = re.sub(r"[^A-Za-z0-9_-]", "_", name)[:40] or "default"
        return directory / f"{safe}.json"

    @classmethod
    def delete(cls, name: str, directory: Path = PROFILE_DIR) -> bool:
        """Remove a stored profile. Returns True if a file was deleted."""
        try:
            cls.path(name, directory).unlink()
            return True
        except OSError:
            return False

    def save(self, directory: Path = PROFILE_DIR) -> Path:
        directory.mkdir(parents=True, exist_ok=True)
        path = self.path(self.name, directory)
        path.write_text(json.dumps(asdict(self), indent=2), encoding="utf-8")
        return path

    @classmethod
    def load(cls, name: str, directory: Path = PROFILE_DIR) -> "Profile":
        try:
            raw = json.loads(cls.path(name, directory).read_text(encoding="utf-8"))
            profile = cls(**{k: v for k, v in raw.items() if k in cls.__dataclass_fields__})
            profile.thresholds()  # validates
            if profile.filter not in ("oneeuro", "average"):
                profile.filter = "oneeuro"
            profile.window = min(30, max(1, int(profile.window)))
            if profile.right - profile.left < 0.1 or profile.bottom - profile.top < 0.1:
                raise ValueError("range too small")
            profile.name = name
            return profile
        except (OSError, ValueError, TypeError, AttributeError):
            return cls(name=name)


STEPS = (
    ("neutral", "Hold an OPEN PALM still in the middle", 2.0),
    ("pinch", "PINCH thumb and index, other fingers open", 2.0),
    ("range", "Open palm: sweep to all four corners", 5.0),
)


class Calibrator:
    """Three timed steps. Time only advances while a hand is doing what the step asks."""

    def __init__(self, profile: Profile):
        self.profile = profile
        self.index = 0
        self.elapsed = 0.0
        self.message = STEPS[0][1]
        self.done = False
        self._open_ratios: list[float] = []
        self._pinch_ratios: list[float] = []
        self._rolls: list[float] = []
        self._xs: list[float] = []
        self._ys: list[float] = []

    @property
    def progress(self) -> float:
        total = sum(s[2] for s in STEPS)
        before = sum(s[2] for s in STEPS[: self.index])
        return 1.0 if self.done else min(1.0, (before + self.elapsed) / total)

    def update(self, f: HandFeatures | None, gesture: str, dt: float) -> None:
        if self.done or f is None:
            return
        step, _, duration = STEPS[self.index]
        if step == "neutral":
            if gesture != OPEN_PALM:
                return
            self._open_ratios.append(f.pinch_ratio)
            self._rolls.append(f.roll)
        elif step == "pinch":
            if gesture != PINCH and f.pinch_ratio > 0.5:
                return
            self._pinch_ratios.append(f.pinch_ratio)
        else:
            self._xs.append(f.x)
            self._ys.append(f.y)
        self.elapsed += dt
        if self.elapsed >= duration:
            self.index += 1
            self.elapsed = 0.0
            if self.index >= len(STEPS):
                self._finish()
            else:
                self.message = STEPS[self.index][1]

    def _finish(self) -> None:
        p = self.profile
        self.done = True
        notes = []
        closed = statistics.median(self._pinch_ratios)
        opened = statistics.median(self._open_ratios)
        gap = opened - closed
        if gap > 0.25:
            # Place both thresholds inside the gap between this user's pinch and open hand.
            p.pinch_enter = round(min(0.40, max(0.15, closed + 0.22 * gap)), 3)
            p.pinch_exit = round(min(0.60, max(p.pinch_enter + 0.1, closed + 0.40 * gap)), 3)
        else:
            notes.append("pinch unclear, kept previous thresholds")
        p.neutral_roll = round(statistics.median(self._rolls), 4)
        xs, ys = sorted(self._xs), sorted(self._ys)
        lo, hi = int(0.03 * (len(xs) - 1)), int(0.97 * (len(xs) - 1))
        if xs[hi] - xs[lo] > 0.2 and ys[hi] - ys[lo] > 0.2:
            p.left, p.right = round(xs[lo], 3), round(xs[hi], 3)
            p.top, p.bottom = round(ys[lo], 3), round(ys[hi], 3)
        else:
            notes.append("range too small, kept previous range")
        self.message = "Calibrated" + (": " + "; ".join(notes) if notes else "")
