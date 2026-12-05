"""Unit tests for the vision engine. No camera, MediaPipe or window needed."""
import json
import math
import random
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
sys.path[:0] = [str(ROOT / "vision_engine"), str(ROOT / "tools"), str(ROOT / "evaluation")]

import gesture_recognition as gr  # noqa: E402
from analyse_study import ci95, sus_score  # noqa: E402
from calibration import Calibrator, Profile  # noqa: E402
from communication import ControlReceiver, Sender  # noqa: E402
from gesture_smoothing import AngleFilter, DeadZone, GestureStabilizer, OneEuroFilter  # noqa: E402
from hand_model import make_hand  # noqa: E402
from pipeline import GesturePipeline  # noqa: E402
from voice_commands import PHRASES, parse_phrase  # noqa: E402


# ---------- gesture classification ----------
@pytest.mark.parametrize("gesture", [g for g in gr.GESTURES if g != gr.NONE])
@pytest.mark.parametrize("size", [0.12, 0.2, 0.3])
@pytest.mark.parametrize("roll", [-35, 0, 35])
@pytest.mark.parametrize("side", ["Left", "Right"])
def test_classifies_every_gesture(gesture, size, roll, side):
    f = gr.extract_features(make_hand(gesture, size=size, roll=math.radians(roll), side=side))
    assert gr.GestureClassifier().classify(f) == gesture


def test_classification_tolerates_small_noise():
    rng = random.Random(1)
    for gesture in (gr.OPEN_PALM, gr.PINCH, gr.FIST, gr.POINT):
        hits = 0
        for _ in range(200):
            h = make_hand(gesture, size=0.2)
            h.points = [(x + rng.gauss(0, 0.003), y + rng.gauss(0, 0.003)) for x, y in h.points]
            hits += gr.GestureClassifier().classify(gr.extract_features(h)) == gesture
        assert hits >= 195, gesture


def test_pinch_hysteresis():
    c = gr.GestureClassifier(gr.PinchThresholds(0.28, 0.42))
    f = gr.extract_features(make_hand(gr.PINCH))
    f.pinch_ratio = 0.35
    assert c.classify(f) != gr.PINCH  # between thresholds: does not start
    f.pinch_ratio = 0.2
    assert c.classify(f) == gr.PINCH
    f.pinch_ratio = 0.35
    assert c.classify(f) == gr.PINCH  # between thresholds: does not end
    f.pinch_ratio = 0.45
    assert c.classify(f) != gr.PINCH


def test_fist_never_starts_a_pinch_and_can_end_one():
    c = gr.GestureClassifier()
    fist = gr.extract_features(make_hand(gr.FIST))
    assert c.classify(fist) == gr.FIST
    assert c.classify(gr.extract_features(make_hand(gr.PINCH))) == gr.PINCH
    fist.pinch_ratio = 0.2
    assert c.classify(fist) == gr.FIST


def test_bad_thresholds_rejected():
    with pytest.raises(ValueError):
        gr.PinchThresholds(0.5, 0.4)


def test_roll_sign_and_size():
    for deg in (-60, -20, 0, 20, 60):
        f = gr.extract_features(make_hand(gr.OPEN_PALM, roll=math.radians(deg)))
        assert math.degrees(f.roll) == pytest.approx(deg, abs=1)


def test_wrist_twist_moves_cursor_less_than_drag_threshold():
    a = gr.extract_features(make_hand(gr.PINCH, size=0.2))
    b = gr.extract_features(make_hand(gr.PINCH, size=0.2, roll=math.radians(12)))
    p = Profile()
    (ax, ay), (bx, by) = p.map_point(a.x, a.y), p.map_point(b.x, b.y)
    assert math.hypot(ax - bx, ay - by) < 0.035


# ---------- smoothing ----------
def test_one_euro_reduces_jitter_and_converges():
    rng = random.Random(0)
    f = OneEuroFilter()
    out = [f(0.5 + rng.gauss(0, 0.01), i / 30) for i in range(300)]
    tail = out[60:]
    mean = sum(tail) / len(tail)
    sd = math.sqrt(sum((v - mean) ** 2 for v in tail) / len(tail))
    assert mean == pytest.approx(0.5, abs=0.005)
    assert sd < 0.007
    for i in range(60):
        last = f(0.9, 10 + i / 30)
    assert last == pytest.approx(0.9, abs=0.01)


def test_one_euro_survives_bad_input():
    f = OneEuroFilter()
    f(0.3, 0.0)
    assert f(float("nan"), 0.1) == 0.3
    assert f(0.9, 0.0) == 0.3  # time did not advance


def test_angle_filter_crosses_wrap():
    f = AngleFilter()
    vals = [f(gr.wrap_angle(math.radians(170 + i)), i / 30) for i in range(40)]
    assert all(abs(b - a) < 0.2 for a, b in zip(vals, vals[1:]))


def test_dead_zone():
    d = DeadZone(0.01)
    assert d(0.5, 0.5) == (0.5, 0.5)
    assert d(0.505, 0.5) == (0.5, 0.5)
    x, _ = d(0.53, 0.5)
    assert x == pytest.approx(0.52)


def test_stabilizer_ignores_single_frame_glitch():
    s = GestureStabilizer(3, 2)
    for _ in range(3):
        s("PINCH")
    assert s.current == "PINCH"
    assert s("NONE") == "PINCH"
    assert s("PINCH") == "PINCH"
    s("NONE")
    assert s("NONE") == "NONE"


# ---------- pipeline ----------
def run(pipe, hands, seconds=0.4, start=0.0):
    msg, n = None, int(seconds * 30)
    for i in range(n):
        msg = pipe.process(hands, start + i / 30)
    return msg, start + n / 30


def test_pipeline_pinch_and_release():
    p = GesturePipeline()
    msg, t = run(p, [make_hand(gr.PINCH)])
    assert msg["hand_detected"] and msg["pinch_active"] and msg["gesture"] == "PINCH"
    msg, t = run(p, [make_hand(gr.OPEN_PALM)], start=t)
    assert not msg["pinch_active"] and msg["gesture"] == "OPEN_PALM"


def test_pipeline_lost_hand_is_safe():
    p = GesturePipeline()
    _, t = run(p, [make_hand(gr.PINCH)])
    msg = p.process([], t)
    assert not msg["hand_detected"] and not msg["pinch_active"] and msg["gesture"] == "NONE"


def test_pipeline_two_hand_distance_and_no_hop():
    p = GesturePipeline()
    a = make_hand(gr.PINCH, cx=0.7, side="Right")
    b = make_hand(gr.PINCH, cx=0.25, side="Left")
    msg, t = run(p, [a, b])
    assert msg["second_pinch"] and msg["two_hand_distance"] == pytest.approx(0.45, abs=0.05)
    x = msg["x"]
    msg = p.process([b], t)  # main hand drops out: control must not hop to the other
    assert not msg["hand_detected"] and msg["x"] == pytest.approx(x, abs=0.01)
    msg, _ = run(p, [b], 1.0, t)  # ...but the remaining hand takes over after a while
    assert msg["hand_detected"]


def test_coordinates_follow_convention():
    p = GesturePipeline()
    msg, _ = run(p, [make_hand(gr.OPEN_PALM, cx=0.3, cy=0.3)])
    q = GesturePipeline()
    msg2, _ = run(q, [make_hand(gr.OPEN_PALM, cx=0.7, cy=0.7)])
    assert msg["x"] < 0.5 < msg2["x"] and msg["y"] < msg2["y"]
    assert 0 <= msg["x"] <= 1 and 0 <= msg2["y"] <= 1


def test_message_is_json_and_fits_one_datagram():
    p = GesturePipeline()
    msg, _ = run(p, [make_hand(gr.PINCH, cx=0.3), make_hand(gr.FIST, cx=0.8)])
    assert len(Sender().encode(msg)) < 4096


# ---------- calibration ----------
def test_calibration_end_to_end(tmp_path, monkeypatch):
    monkeypatch.setattr(Profile, "save", lambda self: None)
    p = GesturePipeline(Profile(name="t"))
    p.start_calibration()
    msg, t = run(p, [make_hand(gr.OPEN_PALM, roll=0.1)], 2.5)
    assert msg["calibrating"] and msg["gesture"] == "NONE"
    _, t = run(p, [make_hand(gr.PINCH)], 2.5, t)
    for i in range(240):
        a = i / 20
        hand = make_hand(gr.OPEN_PALM, cx=0.5 + 0.3 * math.cos(a), cy=0.5 + 0.25 * math.sin(a))
        msg = p.process([hand], t + i / 30)
    assert not msg["calibrating"] and msg["status"].startswith("Calibrated")
    assert p.profile.left < 0.3 and p.profile.right > 0.7
    assert 0 < p.profile.pinch_enter < p.profile.pinch_exit
    assert p.profile.neutral_roll == pytest.approx(0.1, abs=0.03)


def test_calibration_waits_for_the_right_gesture():
    c = Calibrator(Profile())
    f = gr.extract_features(make_hand(gr.FIST))
    for _ in range(300):
        c.update(f, gr.FIST, 1 / 30)
    assert c.index == 0 and c.progress == 0


def test_profile_round_trip_and_corruption(tmp_path):
    Profile(name="a b/../c", left=0.3).save(tmp_path)
    assert Profile.load("a b/../c", tmp_path).left == 0.3
    assert all(f.parent == tmp_path for f in tmp_path.iterdir())
    for bad in ("{", "[]", '{"pinch_enter": 0.9}', '{"left": "x"}', '{"left": 0.8}'):
        (tmp_path / "bad.json").write_text(bad)
        assert Profile.load("bad", tmp_path) == Profile(name="bad")


# ---------- transport ----------
def test_sender_sequence_and_control_receiver():
    s = Sender()
    a, b = json.loads(s.encode({"x": 1})), json.loads(s.encode({"x": 1}))
    assert b["seq"] == a["seq"] + 1 and a["session"] == b["session"] and a["v"] == 1
    r = ControlReceiver(port=0)
    port = r._sock.getsockname()[1]
    tx = Sender(port=port)
    for raw in (b"junk", b"[1]", b'{"control":5}', b'{"control":"calibrate"}'):
        tx._sock.sendto(raw, tx._addr)
    got = []
    for _ in range(50):
        got += r.poll()
        if got:
            break
    assert [m["control"] for m in got] == ["calibrate"]
    r.close()


def test_sender_refuses_nan():
    s = Sender()
    assert not s.send({"x": float("nan")}) and s.errors == 1


# ---------- voice and study maths ----------
def test_voice_phrases():
    assert parse_phrase("  Add  Sphere ") == ("add", "sphere")
    assert parse_phrase("format disk") is None
    assert len(PHRASES) >= 28


def test_sus_scoring():
    assert sus_score([5, 1] * 5) == 100
    assert sus_score([1, 5] * 5) == 0
    assert sus_score([3] * 10) == 50
    with pytest.raises(ValueError):
        sus_score([3] * 9)
    with pytest.raises(ValueError):
        sus_score([0] + [3] * 9)


def test_confidence_interval():
    assert ci95([5]) is None
    assert ci95([1, 2, 3, 4, 5]) == pytest.approx(1.963, abs=0.01)


# ---------- moving average and profile management ----------
def test_moving_average_smooths_and_forgets():
    from gesture_smoothing import MovingAverage

    f = MovingAverage(4)
    assert f(4.0) == 4.0 and f(8.0) == 6.0
    for _ in range(3):
        f(0.0)
    assert f(0.0) == 0.0  # old values have left the window
    assert f(float("nan")) == 0.0
    assert MovingAverage(0).window == 1


def test_pipeline_uses_the_chosen_filter():
    from gesture_smoothing import MovingAverage

    avg = GesturePipeline(Profile(filter="average", window=8))
    euro = GesturePipeline(Profile())

    def drive(p):
        for i in range(20):
            p.process([make_hand(gr.OPEN_PALM, 0.4, 0.5)], i / 30)
        before = p.slots[0].x
        for i in range(20, 26):
            p.process([make_hand(gr.OPEN_PALM, 0.4 + 0.03 * (i - 19), 0.5)], i / 30)
        return p.slots[0].x - before

    assert isinstance(avg.slots[0].fx, MovingAverage)
    assert drive(euro) > drive(avg) > 0  # the average follows, but later


def test_profile_rejects_bad_filter_and_can_be_deleted(tmp_path):
    p = Profile(name="ann", filter="magic", window=999)
    path = p.save(tmp_path)
    loaded = Profile.load("ann", tmp_path)
    assert loaded.filter == "oneeuro" and loaded.window == 30
    assert path.exists() and Profile.delete("ann", tmp_path) and not path.exists()
    assert Profile.delete("ann", tmp_path) is False


# ---------- study statistics ----------
def test_wilson_and_bootstrap_intervals():
    from analyse_study import bootstrap_ci, wilson

    lo, hi = wilson(8, 10)
    assert lo == pytest.approx(0.4902, abs=1e-3) and hi == pytest.approx(0.9433, abs=1e-3)
    assert wilson(0, 0) is None and wilson(0, 5)[0] == 0 and wilson(5, 5)[1] == 1
    lo, hi = bootstrap_ci([1.0, 2.0, 3.0, 4.0, 5.0])
    assert 1.0 <= lo < 3.0 < hi <= 5.0 and bootstrap_ci([1.0]) is None


def test_task_report_shows_intervals_and_unintended_actions():
    from analyse_study import build_report

    head = "participant,condition,task,success,seconds,errors,selection_attempts,selection_correct,latency_ms,unintended_actions"
    rows = [dict(zip(head.split(","), f"P01,gesture,select,{ok},{s},0,1,1,80,{u}".split(","))) for ok, s, u in [(1, 3.0, 0), (1, 4.0, 2), (0, 9.0, 1)]]
    text = build_report(rows, [])
    assert "Unintended actions" in text and "Wilson" in text and "bootstrap" in text and "67% (" in text


def test_accuracy_report_from_web_csv(tmp_path):
    from analyse_accuracy import build_report, read_rows

    f = tmp_path / "a.csv"
    f.write_text('participant,trial,target,recognised,correct,seconds,conditions,effort_cr10\n'
                 'P01,1,PINCH,PINCH,1,0.9,"daylight",3\nP01,2,PINCH,FIST,0,3.0,"daylight",3\nP01,3,FIST,FIST,1,0.7,"daylight",3\n', encoding="utf-8")
    text = build_report(read_rows([f]))
    assert "Wilson" in text and "Class-balanced" in text and "daylight" in text and "median 3.0" in text and "pilot" in text
    assert "No data yet" in build_report([])
