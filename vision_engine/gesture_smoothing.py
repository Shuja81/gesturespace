"""Filters that turn noisy per-frame measurements into stable interaction signals."""
from __future__ import annotations

import math


class OneEuroFilter:
    """Adaptive low-pass filter: smooth when slow, responsive when fast."""

    def __init__(self, min_cutoff: float = 1.4, beta: float = 6.0, d_cutoff: float = 1.0):
        self.min_cutoff, self.beta, self.d_cutoff = min_cutoff, beta, d_cutoff
        self.reset()

    def reset(self) -> None:
        self._x: float | None = None
        self._dx = 0.0
        self._t = 0.0

    @staticmethod
    def _alpha(cutoff: float, dt: float) -> float:
        tau = 1.0 / (2 * math.pi * cutoff)
        return 1.0 / (1.0 + tau / dt)

    def __call__(self, x: float, t: float) -> float:
        if not math.isfinite(x):
            return self._x if self._x is not None else 0.0
        if self._x is None:
            self._x, self._t = x, t
            return x
        dt = t - self._t
        if dt <= 0:
            return self._x
        dx = (x - self._x) / dt
        self._dx += self._alpha(self.d_cutoff, dt) * (dx - self._dx)
        a = self._alpha(self.min_cutoff + self.beta * abs(self._dx), dt)
        self._x += a * (x - self._x)
        self._t = t
        return self._x


class MovingAverage:
    """Mean of the last N samples. Simpler than the one-euro filter but it lags a fast move by about N/2 frames."""

    def __init__(self, window: int = 5):
        self.window = max(1, int(window))
        self._buf: list[float] = []
        # A plain attribute so the pipeline can treat every filter alike.
        self.min_cutoff = 0.0

    def reset(self) -> None:
        self._buf = []

    def __call__(self, x: float, t: float = 0.0) -> float:
        if not math.isfinite(x):
            return self._buf[-1] if self._buf else 0.0
        self._buf.append(x)
        del self._buf[: -self.window]
        return sum(self._buf) / len(self._buf)


class AngleFilter:
    """One-euro filter for an angle. Unwraps first, so +179 to -179 degrees is a small step."""

    def __init__(self, min_cutoff: float = 1.2, beta: float = 0.6):
        self._f = OneEuroFilter(min_cutoff, beta)
        self.reset()

    def reset(self) -> None:
        self._f.reset()
        self._last: float | None = None

    def __call__(self, angle: float, t: float) -> float:
        if self._last is None:
            self._last = angle
        else:
            self._last += (angle - self._last + math.pi) % (2 * math.pi) - math.pi
        return self._f(self._last, t)


class DeadZone:
    """Holds the last output until the input moves further than ``radius``."""

    def __init__(self, radius: float = 0.0015):
        self.radius = radius
        self._p: tuple[float, float] | None = None

    def reset(self) -> None:
        self._p = None

    def __call__(self, x: float, y: float) -> tuple[float, float]:
        if self._p is None:
            self._p = (x, y)
            return self._p
        dx, dy = x - self._p[0], y - self._p[1]
        d = math.hypot(dx, dy)
        if d > self.radius:
            # Move to the edge of the zone rather than snapping, which would look like a jump.
            k = (d - self.radius) / d
            self._p = (self._p[0] + dx * k, self._p[1] + dy * k)
        return self._p


class GestureStabilizer:
    """Reports a new gesture only after it has been seen ``frames`` times in a row.

    Releasing a pinch uses its own, shorter count so letting go feels immediate.
    """

    def __init__(self, frames: int = 3, release_frames: int = 2):
        self.frames, self.release_frames = frames, release_frames
        self.reset()

    def reset(self) -> None:
        self.current = "NONE"
        self._candidate = "NONE"
        self._count = 0

    def __call__(self, gesture: str) -> str:
        if gesture == self.current:
            self._candidate, self._count = gesture, 0
            return self.current
        if gesture != self._candidate:
            self._candidate, self._count = gesture, 0
        self._count += 1
        need = self.release_frames if self.current == "PINCH" else self.frames
        if self._count >= need:
            self.current, self._count = gesture, 0
        return self.current
