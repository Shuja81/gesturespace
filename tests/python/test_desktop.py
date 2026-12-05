"""Desktop (air mouse) logic. Uses a fake injector: these tests never touch the real pointer."""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "vision_engine"))

from desktop_mode import DesktopController, DesktopMode  # noqa: E402


def msg(gesture, x=0.5, y=0.5, hand=True):
    return {"hand_detected": hand, "gesture": gesture, "x": x, "y": y}


def kinds(actions):
    return [a.kind for a in actions]


def run(c, frames, t=0.0, step=1 / 30):
    out = []
    for m in frames:
        out += c.update(m, t)
        t += step
    return out, t


def test_palm_moves_pointer_but_does_not_click():
    out, _ = run(DesktopController(), [msg("OPEN_PALM", 0.2, 0.3), msg("POINT", 0.4, 0.5)])
    assert kinds(out) == ["move", "move"] and (out[-1].x, out[-1].y) == (0.4, 0.5)


def test_quick_pinch_is_a_click_and_the_pointer_does_not_drift():
    c = DesktopController()
    out, t = run(c, [msg("OPEN_PALM", 0.5, 0.5)])
    out, t = run(c, [msg("PINCH", 0.5, 0.5), msg("PINCH", 0.51, 0.5), msg("PINCH", 0.505, 0.5)], t)
    assert kinds(out) == ["move", "down"]  # pressed in place, no further movement inside the drag distance
    out, _ = run(c, [msg("OPEN_PALM", 0.5, 0.5)], t)
    assert kinds(out) == ["up", "move"]


def test_pinch_and_move_drags():
    c = DesktopController()
    out, t = run(c, [msg("PINCH", 0.3, 0.3)])
    out, t = run(c, [msg("PINCH", 0.3 + 0.01 * i, 0.3) for i in range(1, 15)], t)
    assert kinds(out)[0] == "move" or "move" in kinds(out)
    assert out[-1].kind == "move" and out[-1].x > 0.4
    assert c.down
    out, _ = run(c, [msg("OPEN_PALM", 0.45, 0.3)], t)
    assert kinds(out)[0] == "up"


def test_losing_the_hand_releases_the_button():
    c = DesktopController()
    run(c, [msg("PINCH", 0.5, 0.5)])
    assert c.down
    out = c.update(msg("NONE", hand=False), 1.0)
    assert kinds(out) == ["up"] and not c.down
    assert c.update(msg("NONE", hand=False), 1.1) == []


def test_victory_sign_scrolls_in_the_direction_of_the_hand():
    c = DesktopController()
    out, _ = run(c, [msg("VICTORY", 0.5, 0.6 - 0.01 * i) for i in range(10)])
    scrolls = [a.amount for a in out if a.kind == "scroll"]
    assert scrolls and all(a > 0 for a in scrolls)  # hand moving up scrolls up
    out, _ = run(DesktopController(), [msg("VICTORY", 0.5, 0.3 + 0.01 * i) for i in range(10)])
    assert [a.amount for a in out if a.kind == "scroll"] and all(a.amount < 0 for a in out if a.kind == "scroll")
    assert "move" not in kinds(out)  # the pointer stays still while scrolling


def test_held_fist_stops_everything_and_a_brief_fist_does_not():
    c = DesktopController()
    run(c, [msg("FIST")] * 10)
    assert not c.stopped_by_fist
    out, _ = run(c, [msg("FIST")] * 60)
    assert c.stopped_by_fist


class Recorder:
    def __init__(self):
        self.applied, self.hotkey = [], False

    def apply(self, actions):
        self.applied += actions

    def hotkey_down(self):
        return self.hotkey


def test_mode_is_off_by_default_and_ignores_input_until_enabled():
    inj = Recorder()
    mode = DesktopMode(inj)
    mode.feed(msg("PINCH"), 0.0)
    assert inj.applied == [] and not mode.enabled


def test_switching_off_mid_drag_releases_the_button():
    inj = Recorder()
    mode = DesktopMode(inj)
    mode.set_enabled(True)
    mode.feed(msg("PINCH"), 0.0)
    assert any(a.kind == "down" for a in inj.applied)
    mode.set_enabled(False)
    assert inj.applied[-1].kind == "up"


def test_hotkey_toggles_once_per_press_and_fist_disables():
    inj = Recorder()
    mode = DesktopMode(inj)
    inj.hotkey = True
    mode.poll_hotkey()
    mode.poll_hotkey()  # still held: no second toggle
    assert mode.enabled
    inj.hotkey = False
    mode.poll_hotkey()
    inj.hotkey = True
    mode.poll_hotkey()
    assert not mode.enabled
    inj.hotkey = False
    mode.poll_hotkey()
    mode.set_enabled(True)
    t = 0.0
    for _ in range(70):
        mode.feed(msg("FIST"), t)
        t += 1 / 30
    assert not mode.enabled and "fist" in mode.notice
