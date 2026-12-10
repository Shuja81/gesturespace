// Run: node --test web/tests/accuracy.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { AccuracyTest, makeSequence, TEST_GESTURES, ACCURACY_TUNE, label, wilson } from '../js/accuracy.js';
import { MovingAverage, Profile, GesturePipeline } from '../js/gestures.js';
import { makeHand } from '../js/synthetic.js';

const seeded = (seed = 1) => () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

/** Drive a test with a function that says what the system reports for the current target. */
function run(t, observe, step = 1 / 30) {
  let guard = 0;
  while (!t.done && guard++ < 200000) t.update(step, observe(t));
  return t;
}

test('the sequence repeats every gesture the same number of times and never twice in a row', () => {
  for (const seed of [1, 2, 3, 42]) {
    const seq = makeSequence(5, TEST_GESTURES, seeded(seed));
    assert.equal(seq.length, 30);
    for (const g of TEST_GESTURES) assert.equal(seq.filter((x) => x === g).length, 5);
    seq.forEach((g, i) => i && assert.notEqual(g, seq[i - 1]));
  }
});
test('a perfect recogniser scores 100% with a diagonal confusion matrix', () => {
  const t = run(new AccuracyTest({ trials: 3, rng: seeded(7) }), (x) => (x.phase === 'hold' ? x.target : 'NONE'));
  assert.ok(t.done && t.attempts === 18 && t.accuracy === 1);
  const m = t.matrix();
  for (const g of TEST_GESTURES) { assert.equal(m[g][g], 3); assert.equal(Object.values(m[g]).reduce((a, b) => a + b), 3); }
  for (const row of t.perGesture()) assert.ok(row.accuracy === 1 && row.meanSeconds > 0 && row.meanSeconds <= ACCURACY_TUNE.window);
});
test('a recogniser that confuses one gesture is scored honestly', () => {
  const t = run(new AccuracyTest({ trials: 4, rng: seeded(3) }), (x) => (x.phase !== 'hold' ? 'NONE' : x.target === 'PINCH' ? 'FIST' : x.target));
  const pinch = t.perGesture().find((r) => r.gesture === 'PINCH');
  assert.equal(pinch.correct, 0); assert.equal(pinch.accuracy, 0);
  assert.equal(t.matrix().PINCH.FIST, 4, 'the confusion shows where pinches went');
  near(t.accuracy, 20 / 24);
});
test('a hand that is never seen counts as missed, recorded as no gesture', () => {
  const t = run(new AccuracyTest({ trials: 1, rng: seeded(5) }), () => 'NONE');
  assert.equal(t.accuracy, 0);
  assert.ok(t.results.every((r) => r.recognised === 'NONE' && r.seconds >= ACCURACY_TUNE.window - 0.1));
});
test('a flicker shorter than the hold time does not count as recognised', () => {
  const t = new AccuracyTest({ trials: 1, rng: seeded(9), gestures: ['FIST', 'PINCH'] });
  const target = t.target;
  for (let i = 0; i < 60; i++) t.update(1 / 30, 'NONE');            // preparation
  for (let i = 0; i < 6; i++) t.update(1 / 30, target);             // 0.2 s: too short
  for (let i = 0; i < 6; i++) t.update(1 / 30, 'NONE');
  assert.equal(t.phase, 'hold'); assert.equal(t.results.length, 0);
  for (let i = 0; i < 20; i++) t.update(1 / 30, target);            // held long enough
  assert.equal(t.results[0].correct, true);
});
test('preparation time is not scored, so early gestures do not count', () => {
  const t = new AccuracyTest({ trials: 1, rng: seeded(2) });
  for (let i = 0; i < 30; i++) t.update(1 / 30, t.target);  // during the "get ready" phase
  assert.equal(t.phase, 'prepare'); assert.equal(t.results.length, 0);
});
test('junk input and huge time steps are handled', () => {
  const t = new AccuracyTest({ trials: 1, rng: seeded(4) });
  assert.doesNotThrow(() => { t.update(5, 'DANCE'); t.update(-1, undefined); t.update(NaN, null); });
  assert.ok(t.t >= 0 && Number.isFinite(t.t));
  t.abort(); t.update(1, 'FIST'); assert.ok(t.done);
});
test('CSV is well formed, the id is cleaned and conditions are quoted', () => {
  const t = run(new AccuracyTest({ trials: 1, rng: seeded(6) }), (x) => (x.phase === 'hold' ? x.target : 'NONE'));
  const csv = t.toCsv('P07; rm -rf /', 'dim light, "laptop" camera\nsecond line');
  const lines = csv.trim().split('\n');
  assert.equal(lines[0], 'participant,trial,target,recognised,correct,seconds,conditions,effort_cr10');
  assert.equal(lines.length, 7);
  assert.ok(lines[1].startsWith('P07rm-rf,1,'));
  assert.ok(lines[1].endsWith('"dim light, ""laptop"" camera second line",'), 'conditions are quoted, then the empty effort column');
  assert.equal(label('THUMBS_UP'), 'Thumbs up');
});
test('moving average smooths by the window length and survives bad input', () => {
  const f = new MovingAverage(4);
  assert.equal(f.filter(4), 4); assert.equal(f.filter(8), 6);
  [0, 0, 0].forEach((v) => f.filter(v)); assert.equal(f.filter(0), 0, 'old values leave the window');
  assert.equal(f.filter(NaN), 0); assert.equal(new MovingAverage(0).window, 1);
});
test('the pipeline can use the moving average, and it lags more than the adaptive filter', () => {
  const step = (mode) => {
    const p = new GesturePipeline(new Profile({ filter: mode, window: 8 })); let m;
    for (let i = 0; i < 20; i++) m = p.process([{ points: makeHand('OPEN_PALM', 0.4, 0.5), score: 1 }], i / 30, 4 / 3, false);
    const before = m.x;
    for (let i = 20; i < 26; i++) m = p.process([{ points: makeHand('OPEN_PALM', 0.4 + 0.05 * (i - 19), 0.5), score: 1 }], i / 30, 4 / 3, false);  // a quick but continuous move
    return { before, after: m.x };
  };
  const avg = step('average'), euro = step('oneeuro');
  assert.ok(avg.after > avg.before, 'it follows the hand');
  assert.ok(euro.after - euro.before > avg.after - avg.before, 'the moving average is slower to follow a quick move');
});
test('profiles reject unusable pinch thresholds and unknown filters', () => {
  const p = new Profile({ pinchEnter: 0.5, pinchExit: 0.3, filter: 'magic' });
  assert.equal(p.pinchEnter, 0.28); assert.equal(p.pinchExit, 0.42); assert.equal(p.filter, 'oneeuro');
});
test('the pipeline reports the raw wrist angle for calibration', () => {
  const p = new GesturePipeline(); const m = p.process([{ points: makeHand('OPEN_PALM', 0.5, 0.5, 0.2, 0.3), score: 1 }], 0, 4 / 3, false);
  assert.ok(Math.abs(m.rawRoll - 0.3) < 0.02, String(m.rawRoll));
  assert.equal(p.process([], 1, 4 / 3, false).rawRoll, null);
});
test('the Wilson interval is correct, bounded, and wider for smaller samples', () => {
  const a = wilson(8, 10), b = wilson(80, 100);
  near(a.lo, 0.4902, 1e-3); near(a.hi, 0.9433, 1e-3);   // standard reference values for 8 of 10
  assert.ok(b.hi - b.lo < a.hi - a.lo);
  assert.ok(wilson(0, 5).lo === 0 && wilson(0, 5).hi > 0.3, 'zero hits still leaves honest uncertainty');
  assert.ok(wilson(5, 5).hi === 1 && wilson(5, 5).lo < 0.6);
  assert.equal(wilson(0, 0), null);
});
test('a practice phase is played but never scored', () => {
  const t = run(new AccuracyTest({ trials: 2, practice: true, rng: seeded(11) }), (x) => (x.phase === 'hold' ? x.target : 'NONE'));
  assert.equal(t.total, 18); assert.equal(t.scoredTotal, 12); assert.equal(t.practiceCount, 6);
  assert.equal(t.attempts, 12); assert.equal(t.results[0].trial, 1);
  const u = new AccuracyTest({ trials: 2, practice: true, rng: seeded(11) });
  assert.ok(u.isPractice);
  for (let i = 0; i < 100; i++) u.update(1 / 30, 'NONE');
  assert.equal(u.attempts, 0, 'a missed practice try leaves no result');
});
test('class-balanced accuracy is not fooled by one easy gesture', () => {
  const t = run(new AccuracyTest({ trials: 4, rng: seeded(8) }), (x) => (x.phase !== 'hold' ? 'NONE' : x.target === 'OPEN_PALM' ? x.target : 'NONE'));
  near(t.macroAccuracy, 1 / 6, 1e-9); near(t.accuracy, 4 / 24, 1e-9);
  assert.ok(t.accuracyCi.lo >= 0 && t.accuracyCi.hi <= 1);
  assert.ok(t.perGesture().every((r) => r.ci));
});
test('the effort rating is clamped and written to the CSV', () => {
  const t = run(new AccuracyTest({ trials: 1, rng: seeded(6) }), (x) => (x.phase === 'hold' ? x.target : 'NONE'));
  assert.ok(t.toCsv('P01', '', 14).trim().split('\n')[1].endsWith(',10'));
  assert.ok(t.toCsv('P01', '', 'x').trim().split('\n')[1].endsWith(','));
  assert.ok(t.toCsv('P01', '', 6.5).includes(',6.5'));
});
function near(a, b, eps = 1e-9) { assert.ok(Math.abs(a - b) <= eps, `${a} vs ${b}`); }

import { palmTurn, extractFeatures } from '../js/gestures.js';
test('turning the palm about the forearm is read from the 3D knuckle line', () => {
  const flat = Array.from({ length: 21 }, () => [0, 0, 0]);
  flat[5] = [-0.03, 0, 0]; flat[17] = [0.03, 0, 0];
  assert.ok(Math.abs(palmTurn(flat)) < 1e-9, 'palm facing the camera: no turn');
  const turned = flat.map((q) => [...q]); turned[5] = [-0.0212, 0, -0.0212]; turned[17] = [0.0212, 0, 0.0212];
  assert.ok(Math.abs(Math.abs(palmTurn(turned)) - Math.PI / 4) < 1e-6, '45 degrees');
  const other = flat.map((q) => [...q]); other[5] = [0.0212, 0, 0.0212]; other[17] = [-0.0212, 0, -0.0212];
  assert.ok(Math.abs(palmTurn(other) - palmTurn(turned)) < 1e-6, 'same for either hand');
  assert.equal(palmTurn(null), 0);
  const pts = Array.from({ length: 21 }, (_, i) => [0.5 + (i % 5) * 0.01, 0.5 - i * 0.01]);
  assert.ok(Math.abs(extractFeatures(pts, 1.33, undefined, turned).roll - extractFeatures(pts, 1.33).roll) > 0.5, 'the turn adds to the roll');
});
