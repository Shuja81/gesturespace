"""Hands-free desktop control ("air mouse"): your hand drives the real Windows pointer.

Design (see documentation/research/PRACTICAL_GESTURE_UX_RESEARCH.md):
  - open palm / point : move the pointer
  - pinch             : left button down while pinched (quick pinch = click, pinch and move = drag)
  - victory sign + vertical movement : scroll
  - hold a fist 1.5 s, or press Ctrl+Alt+G : stop at once
It is OFF until the user switches it on. The decision logic below has no operating-system calls,
so it is unit-tested; WindowsInjector is the only part that touches the real pointer.
"""
from __future__ import annotations

import math
import sys
from dataclasses import dataclass


@dataclass
class Action:
    kind: str  # move | down | up | scroll
    x: float = 0.0  # 0..1 of the screen
    y: float = 0.0
    amount: int = 0  # wheel units, 120 = one notch


class DesktopController:
    DRAG_DISTANCE = 0.03  # the pointer stays put this far into a pinch, so clicks do not drift
    PANIC_SECONDS = 1.5
    SCROLL_GAIN = 2400.0
    MOVE_GESTURES = ("OPEN_PALM", "POINT", "PINCH")

    def __init__(self) -> None:
        self.reset()
        self.stopped_by_fist = False

    def reset(self) -> None:
        self.down = False
        self.frozen = False
        self.anchor = (0.5, 0.5)
        self.scroll_y: float | None = None
        self.scroll_rest = 0.0
        self.fist_time = 0.0
        self.last_t: float | None = None

    def release(self) -> list[Action]:
        """Let go of anything held. Called when the hand is lost or the mode is switched off."""
        out = [Action("up")] if self.down else []
        self.reset()
        return out

    def update(self, msg: dict, now: float) -> list[Action]:
        dt = 0.0 if self.last_t is None else min(0.1, max(0.0, now - self.last_t))
        self.last_t = now
        if not msg.get("hand_detected"):
            return self.release()

        gesture = msg.get("gesture", "NONE")
        x = min(1.0, max(0.0, float(msg.get("x", 0.5))))
        y = min(1.0, max(0.0, float(msg.get("y", 0.5))))
        out: list[Action] = []

        self.fist_time = self.fist_time + dt if gesture == "FIST" else 0.0
        if self.fist_time >= self.PANIC_SECONDS:
            self.stopped_by_fist = True
            return self.release()

        pinch = gesture == "PINCH"
        if pinch and not self.down:
            self.down, self.frozen, self.anchor = True, True, (x, y)
            out.append(Action("move", x, y))
            out.append(Action("down"))
        elif not pinch and self.down:
            out.append(Action("up"))
            self.down = self.frozen = False

        if self.frozen and math.hypot(x - self.anchor[0], y - self.anchor[1]) > self.DRAG_DISTANCE:
            self.frozen = False
        if gesture in self.MOVE_GESTURES and not self.frozen:
            out.append(Action("move", x, y))

        if gesture == "VICTORY":
            if self.scroll_y is not None:
                self.scroll_rest += -(y - self.scroll_y) * self.SCROLL_GAIN  # hand up = scroll up
                whole = int(self.scroll_rest)
                if whole:
                    self.scroll_rest -= whole
                    out.append(Action("scroll", amount=whole))
            self.scroll_y = y
        else:
            self.scroll_y, self.scroll_rest = None, 0.0
        return out


class WindowsInjector:
    """Moves the real pointer with the Win32 API. Does nothing on other systems."""

    def __init__(self) -> None:
        self.ok = sys.platform == "win32"
        if self.ok:
            import ctypes

            self._u = ctypes.windll.user32
            self._w, self._h = self._u.GetSystemMetrics(0), self._u.GetSystemMetrics(1)

    def apply(self, actions: list[Action]) -> None:
        if not self.ok:
            return
        for a in actions:
            if a.kind == "move":
                self._u.SetCursorPos(min(self._w - 2, max(1, int(a.x * self._w))), min(self._h - 2, max(1, int(a.y * self._h))))
            elif a.kind == "down":
                self._u.mouse_event(0x0002, 0, 0, 0, 0)  # left button down
            elif a.kind == "up":
                self._u.mouse_event(0x0004, 0, 0, 0, 0)  # left button up
            elif a.kind == "scroll":
                self._u.mouse_event(0x0800, 0, 0, a.amount & 0xFFFFFFFF, 0)  # wheel

    def hotkey_down(self) -> bool:
        """Ctrl+Alt+G, readable from any program: the always-available off switch."""
        if not self.ok:
            return False
        key = lambda vk: bool(self._u.GetAsyncKeyState(vk) & 0x8000)  # noqa: E731
        return key(0x11) and key(0x12) and key(0x47)


class DesktopMode:
    """Owns the on/off state and wires the controller to an injector."""

    def __init__(self, injector=None) -> None:
        self.injector = injector if injector is not None else WindowsInjector()
        self.controller = DesktopController()
        self.enabled = False
        self._hotkey_prev = False
        self.notice = ""

    def set_enabled(self, on: bool) -> None:
        if on == self.enabled:
            return
        if not on:
            self.injector.apply(self.controller.release())
        self.controller.reset()
        self.controller.stopped_by_fist = False
        self.enabled = on
        self.notice = "Desktop control ON. Ctrl+Alt+G or hold a fist to stop" if on else "Desktop control OFF"

    def poll_hotkey(self) -> None:
        down = getattr(self.injector, "hotkey_down", lambda: False)()
        if down and not self._hotkey_prev:
            self.set_enabled(not self.enabled)
        self._hotkey_prev = down

    def feed(self, msg: dict, now: float) -> None:
        if not self.enabled:
            return
        self.injector.apply(self.controller.update(msg, now))
        if self.controller.stopped_by_fist:
            self.set_enabled(False)
            self.notice = "Desktop control stopped (fist held)"
