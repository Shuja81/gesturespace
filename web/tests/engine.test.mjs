// Run: node --test web/tests   (no dependencies)
import test from 'node:test';
import assert from 'node:assert/strict';
import { GESTURES, OneEuro, AngleFilter, DeadZone, Stabilizer, Profile, extractFeatures, GestureClassifier, GesturePipeline, wrapAngle } from '../js/gestures.js';
import { makeHand, DemoDirector } from '../js/synthetic.js';
import { Scene, History, Controller, TUNE, MIN_SCALE, MAX_SCALE, BOUNDS, composeMatrix, invertAffine, applyPoint, applyDir, linearPart, clampComponent, matrixToText } from '../js/model.js';
import { Tutorial, FLOOR_TARGET, LESSONS } from '../js/tutorial.js';

const near = (a, b, eps, msg) => assert.ok(Math.abs(a - b) <= eps, `${msg ?? ''} ${a} vs ${b}`);

// ---------- a tiny camera, standing in for three.js ----------
function makeCam() {
  const pos = [0, 7, 9], target = [0, 0.7, 0], aspect = 1.6, tanHalf = Math.tan((45 * Math.PI) / 360);
  const sub = (a, b) => a.map((v, i) => v - b[i]);
  const norm = (a) => { const l = Math.hypot(...a); return a.map((v) => v / l); };
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const fwd = norm(sub(target, pos)), right = norm(cross(fwd, [0, 1, 0])), up = cross(right, fwd);
  const ray = (c) => {
    const nx = c[0] * 2 - 1, ny = 1 - c[1] * 2;
    const d = norm(fwd.map((v, i) => v + right[i] * nx * tanHalf * aspect + up[i] * ny * tanHalf));
    return { origin: pos, dir: d };
  };
  const floorHit = (c, y) => { const r = ray(c); if (Math.abs(r.dir[1]) < 1e-6) return null; const t = (y - pos[1]) / r.dir[1]; return t > 0 ? [pos[0] + r.dir[0] * t, pos[2] + r.dir[2] * t] : null; };
  const screenOf = (p) => { const v = sub(p, pos), z = dot(v, fwd); return [(dot(v, right) / (z * tanHalf * aspect)) * 0.5 + 0.5, 0.5 - (dot(v, up) / (z * tanHalf)) * 0.5]; };
  return { ray, floorHit, screenOf };
}

function rig() {
  const scene = new Scene(), history = new History(), cam = makeCam(), events = [];
  const geo = { ray: cam.ray, floorHit: cam.floorHit, orbit: (dx, dy) => { geo.yaw += dx; }, zoom: () => {}, yaw: 0 };
  const ctl = new Controller(scene, history, geo, (e, v) => events.push([e, v]));
  const cube = scene.add('cube', 0, 0, '#7ea6ff');
  const frame = (cursor, pinch = false, extra = {}) => ({ present: true, mouse: false, gesture: pinch ? 'PINCH' : 'NONE', cursor, pinch, rotation: 0, hasTwo: false, secondPinch: false, twoDist: 0, overUI: false, ...extra });
  const run = (f, secs) => { for (let i = 0; i < Math.round(secs * 60); i++) ctl.update(f, 1 / 60); };
  return { scene, history, ctl, cam, geo, events, cube, frame, run, at: (x, y = 0.7, z = 0) => cam.screenOf([x, y, z]) };
}

// ---------- gesture recognition ----------
for (const g of GESTURES.filter((x) => x !== 'NONE')) {
  test(`classifies ${g} for every size, tilt and hand`, () => {
    for (const size of [0.12, 0.2, 0.3]) for (const roll of [-35, 0, 35]) for (const side of ['Left', 'Right']) {
      const f = extractFeatures(makeHand(g, 0.5, 0.5, size, (roll * Math.PI) / 180, side));
      assert.equal(new GestureClassifier().classify(f), g, `${g} size ${size} roll ${roll} ${side}`);
    }
  });
}

test('classification survives sensor noise', () => {
  let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 0.008;
  for (const g of ['OPEN_PALM', 'PINCH', 'FIST', 'POINT']) {
    let hits = 0;
    for (let i = 0; i < 200; i++) hits += new GestureClassifier().classify(extractFeatures(makeHand(g, 0.5, 0.5, 0.2).map(([x, y]) => [x + rnd(), y + rnd()]))) === g;
    assert.ok(hits >= 190, `${g}: ${hits}/200`);
  }
});

test('pinch has hysteresis', () => {
  const c = new GestureClassifier({ enter: 0.28, exit: 0.42 });
  const f = extractFeatures(makeHand('PINCH'));
  f.pinchRatio = 0.35; assert.notEqual(c.classify(f), 'PINCH');
  f.pinchRatio = 0.2; assert.equal(c.classify(f), 'PINCH');
  f.pinchRatio = 0.35; assert.equal(c.classify(f), 'PINCH');
  f.pinchRatio = 0.45; assert.notEqual(c.classify(f), 'PINCH');
});

test('a fist never starts a pinch, but can end one', () => {
  const c = new GestureClassifier();
  assert.equal(c.classify(extractFeatures(makeHand('FIST'))), 'FIST');
  assert.equal(c.classify(extractFeatures(makeHand('PINCH'))), 'PINCH');
  const fist = extractFeatures(makeHand('FIST')); fist.pinchRatio = 0.2;
  assert.equal(c.classify(fist), 'FIST');
});

test('wrist roll has the right sign and size', () => {
  for (const deg of [-60, -20, 0, 20, 60]) near((extractFeatures(makeHand('OPEN_PALM', 0.5, 0.5, 0.2, (deg * Math.PI) / 180)).roll * 180) / Math.PI, deg, 1);
});

// ---------- filters ----------
test('one-euro filter cuts jitter and converges', () => {
  let seed = 3; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 0.02;
  const f = new OneEuro(); const out = [];
  for (let i = 0; i < 300; i++) out.push(f.filter(0.5 + rnd(), i / 30));
  const tail = out.slice(60), mean = tail.reduce((a, b) => a + b) / tail.length;
  near(mean, 0.5, 0.005);
  assert.ok(Math.sqrt(tail.reduce((s, v) => s + (v - mean) ** 2, 0) / tail.length) < 0.007);
  let last; for (let i = 0; i < 60; i++) last = f.filter(0.9, 10 + i / 30);
  near(last, 0.9, 0.01);
});
test('one-euro ignores bad input and time going backwards', () => {
  const f = new OneEuro(); f.filter(0.3, 0);
  assert.equal(f.filter(NaN, 0.1), 0.3);
  assert.equal(f.filter(0.9, 0), 0.3);
});
test('angle filter crosses the wrap-around smoothly', () => {
  const f = new AngleFilter(); const v = [];
  for (let i = 0; i < 40; i++) v.push(f.filter(wrapAngle(((170 + i) * Math.PI) / 180), i / 30));
  for (let i = 1; i < v.length; i++) assert.ok(Math.abs(v[i] - v[i - 1]) < 0.2);
});
test('dead zone holds still then eases out', () => {
  const d = new DeadZone(0.01);
  assert.deepEqual(d.filter(0.5, 0.5), [0.5, 0.5]);
  assert.deepEqual(d.filter(0.505, 0.5), [0.5, 0.5]);
  near(d.filter(0.53, 0.5)[0], 0.52, 1e-9);
});
test('stabilizer ignores a one-frame glitch', () => {
  const s = new Stabilizer(3, 2);
  for (let i = 0; i < 3; i++) s.update('PINCH');
  assert.equal(s.current, 'PINCH');
  assert.equal(s.update('NONE'), 'PINCH');
  assert.equal(s.update('PINCH'), 'PINCH');
  s.update('NONE');
  assert.equal(s.update('NONE'), 'NONE');
});

// ---------- pipeline ----------
const runPipe = (p, hands, secs, t0 = 0) => { let m; const n = Math.round(secs * 30); for (let i = 0; i < n; i++) m = p.process(hands, t0 + i / 30, 4 / 3, false); return [m, t0 + n / 30]; };

test('pipeline reports pinch and release', () => {
  const p = new GesturePipeline();
  let [m, t] = runPipe(p, [{ points: makeHand('PINCH'), score: 0.9 }], 0.4);
  assert.ok(m.handDetected && m.pinch && m.gesture === 'PINCH');
  [m] = runPipe(p, [{ points: makeHand('OPEN_PALM'), score: 0.9 }], 0.4, t);
  assert.ok(!m.pinch && m.gesture === 'OPEN_PALM');
});
test('losing the hand is reported safely', () => {
  const p = new GesturePipeline();
  const [, t] = runPipe(p, [{ points: makeHand('PINCH'), score: 0.9 }], 0.4);
  const m = p.process([], t, 4 / 3, false);
  assert.ok(!m.handDetected && !m.pinch && m.gesture === 'NONE');
});
test('two hands give a distance and control never hops to the other hand', () => {
  const p = new GesturePipeline();
  const a = { points: makeHand('PINCH', 0.7, 0.5, 0.2, 0, 'Right'), score: 0.9 }, b = { points: makeHand('PINCH', 0.25, 0.5, 0.2, 0, 'Left'), score: 0.9 };
  let [m, t] = runPipe(p, [a, b], 0.5);
  assert.ok(m.secondPinch); near(m.twoHandDistance, 0.45, 0.06);
  const x = m.x;
  m = p.process([b], t, 4 / 3, false);
  assert.ok(!m.handDetected); near(m.x, x, 0.01);
  [m] = runPipe(p, [b], 1.0, t);
  assert.ok(m.handDetected);
});
test('mirror flag makes the cursor follow the user like a mirror', () => {
  const left = new GesturePipeline().process([{ points: makeHand('OPEN_PALM', 0.3, 0.5), score: 1 }], 0, 4 / 3, true);
  const right = new GesturePipeline().process([{ points: makeHand('OPEN_PALM', 0.7, 0.5), score: 1 }], 0, 4 / 3, true);
  assert.ok(left.x > right.x, 'a hand on the left of the camera image is on the right of the mirrored view');
});
test('profile maps and clamps the workspace', () => {
  const p = new Profile();
  assert.deepEqual(p.mapPoint(0, 0), [0, 0]); assert.deepEqual(p.mapPoint(1, 1), [1, 1]);
  near(p.mapPoint(0.5, 0.525)[0], 0.5, 0.01);
});

// ---------- scene ----------
test('picking respects rotation and scale', () => {
  const s = new Scene(); const id = s.add('cube', 0, 0, '#fff');
  assert.equal(s.pick([0, 5, 0], [0, -1, 0]).id, id);
  assert.equal(s.pick([3, 5, 0], [0, -1, 0]), null);
  const o = s.find(id); o.scale = 2; o.y = s.restY(o);
  assert.equal(s.pick([1.3, 5, 0], [0, -1, 0]).id, id);
  o.yaw = Math.PI / 4;
  assert.equal(s.pick([1.9, 5, 0], [0, -1, 0]).id, id);
  assert.equal(s.pick([2.2, 5, 0], [0, -1, 0]), null);
});
test('the nearest object wins', () => {
  const s = new Scene(); const far = s.add('cube', 0, -3, '#fff'), near_ = s.add('cube', 0, 3, '#fff');
  assert.equal(s.pick([0, 0.7, 10], [0, 0, -1]).id, near_);
  s.remove(near_);
  assert.equal(s.pick([0, 0.7, 10], [0, 0, -1]).id, far);
});
test('objects are kept inside the workspace', () => {
  const s = new Scene(); const id = s.add('sphere', 100, 100, '#fff'); const o = s.find(id);
  assert.equal(o.x, BOUNDS.x); assert.equal(o.z, BOUNDS.z);
  o.scale = 99; o.x = NaN; s.clamp(o);
  assert.equal(o.scale, MAX_SCALE); assert.ok(Number.isFinite(o.x));
  o.scale = 0; s.clamp(o); assert.equal(o.scale, MIN_SCALE);
});
test('duplicate, remove and ids are never reused', () => {
  const s = new Scene(); const a = s.add('cone', 0, 0, '#fff'), b = s.duplicate(a);
  assert.notEqual(a, b); s.selected = b;
  assert.ok(s.remove(b)); assert.equal(s.selected, -1); assert.ok(!s.remove(b));
  assert.ok(s.add('cube', 0, 0, '#fff') > b); assert.equal(s.duplicate(999), -1);
});
test('scene JSON round-trips and rejects bad data without changing the scene', () => {
  const s = new Scene(); s.loadPreset(0); s.selected = 2;
  const t = new Scene(); assert.ok(t.fromJSON(JSON.parse(JSON.stringify(s.toJSON()))));
  assert.deepEqual(t.toJSON(), s.toJSON());
  const keep = JSON.stringify(t.toJSON());
  const good = { id: 1, shape: 'cube', x: 0, y: 0.7, z: 0, yaw: 0, scale: 1, color: '#ffffff' };
  for (const bad of [null, 5, {}, { version: 2, objects: [] }, { version: 1, objects: [{ id: 1 }] }, { version: 1, objects: [good, good] },
    { version: 1, objects: [{ ...good, shape: 'banana' }] }, { version: 1, objects: Array(300).fill(good) }]) assert.ok(!t.fromJSON(bad));
  assert.equal(JSON.stringify(t.toJSON()), keep);
  assert.ok(t.fromJSON({ version: 1, objects: [{ ...good, color: '<script>' }] }));
  assert.equal(t.objects[0].color, '#8a93a8');
});
test('presets are valid', () => { for (let i = 0; i < 3; i++) { const s = new Scene(); s.loadPreset(i); assert.ok(s.objects.length > 3); for (const o of s.objects) { const c = { ...o }; s.clamp(c); assert.deepEqual(c, o); } } });
test('undo and redo', () => {
  const s = new Scene(), h = new History(); const id = s.add('cube', 0, 0, '#fff');
  h.push(s); s.find(id).x = 3; h.push(s); s.find(id).x = 5;
  assert.ok(h.undo(s)); assert.equal(s.find(id).x, 3);
  assert.ok(h.undo(s)); assert.equal(s.find(id).x, 0);
  assert.ok(!h.undo(s));
  assert.ok(h.redo(s)); assert.equal(s.find(id).x, 3);
  h.push(s); assert.ok(!h.canRedo);
  for (let i = 0; i < 300; i++) h.push(s);
  assert.equal(h.undoStack.length, 100);
});
test('undoing an add never reuses an id', () => { const s = new Scene(), h = new History(); h.push(s); const a = s.add('cube', 0, 0, '#fff'); h.undo(s); assert.ok(s.add('cube', 0, 0, '#fff') > a); });

// ---------- interaction ----------
test('pinch, drag, release commits exactly one undo step', () => {
  const r = rig();
  r.run(r.frame(r.at(0)), 0.1);
  assert.equal(r.ctl.hover, r.cube); assert.equal(r.ctl.state, 'hover');
  r.run(r.frame(r.at(0), true), 0.1);
  assert.equal(r.ctl.state, 'dragging'); assert.equal(r.scene.selected, r.cube);
  const a = r.at(0), b = r.at(3);
  for (let i = 0; i <= 30; i++) r.ctl.update(r.frame([a[0] + (b[0] - a[0]) * i / 30, a[1] + (b[1] - a[1]) * i / 30], true), 1 / 60);
  r.run(r.frame(b, true), 0.3);
  const x = r.scene.find(r.cube).x; assert.ok(x > 2.5 && x < 3.5, `x=${x}`);
  r.run(r.frame(b, false), 0.1);
  assert.notEqual(r.ctl.state, 'dragging');
  assert.equal(r.history.undoStack.length, 1); assert.equal(r.ctl.stats.commits, 1);
  assert.ok(r.history.undo(r.scene)); assert.equal(r.scene.find(r.cube).x, 0);
});
test('objects slide on the floor and can be carried toward the camera', () => {
  const r = rig();
  r.run(r.frame(r.at(0), true), 0.1);
  r.run(r.frame(r.at(0, 0.7, 3.5), true), 0.6);
  const o = r.scene.find(r.cube);
  assert.ok(o.z > 3, `z=${o.z}`); near(o.y, r.scene.restY(o), 1e-6);
});
test('objects stay inside the workspace however far the cursor goes', () => {
  const r = rig();
  r.run(r.frame(r.at(0), true), 0.1);
  r.run(r.frame([0.99, 0.99], true), 1.5);
  const o = r.scene.find(r.cube); assert.ok(Math.abs(o.x) <= BOUNDS.x + 1e-6 && Math.abs(o.z) <= BOUNDS.z + 1e-6);
});
test('losing tracking freezes the object and needs a relaxed hand', () => {
  const r = rig();
  r.run(r.frame(r.at(0), true), 0.1); r.run(r.frame(r.at(2), true), 0.3);
  const frozen = r.scene.find(r.cube).x;
  r.run({ present: false }, 0.5);
  assert.equal(r.ctl.state, 'lost'); assert.equal(r.ctl.stats.losses, 1);
  near(r.scene.find(r.cube).x, frozen, 0.05);
  r.run(r.frame(r.at(-3), true), 0.5);  // returns still pinching: must not grab or move
  assert.equal(r.ctl.state, 'lost'); near(r.scene.find(r.cube).x, frozen, 0.05);
  r.run(r.frame(r.at(0), false, { gesture: 'OPEN_PALM' }), 0.5);
  assert.notEqual(r.ctl.state, 'lost');
});
test('a mouse leaving the view is not "tracking lost", but a vanished hand is', () => {
  const r = rig();
  r.run(r.frame(r.at(0), false, { mouse: true }), 0.2);
  r.run({ present: false }, 0.3);
  assert.notEqual(r.ctl.state, 'lost'); assert.equal(r.ctl.stats.losses, 0);
  r.run(r.frame(r.at(0), false), 0.2);
  r.run({ present: false }, 0.3);
  assert.equal(r.ctl.state, 'lost');
});
test('a fist cancels and restores the object', () => {
  const r = rig();
  r.run(r.frame(r.at(0), true), 0.1); r.run(r.frame(r.at(3), true), 0.4);
  assert.ok(r.scene.find(r.cube).x > 1);
  r.run(r.frame(r.at(0), false, { gesture: 'FIST' }), 0.1);
  assert.equal(r.scene.find(r.cube).x, 0); assert.equal(r.ctl.stats.cancels, 1); assert.ok(!r.history.canUndo);
});
test('two hands resize, and a silly distance never breaks it', () => {
  const r = rig();
  r.run(r.frame(r.at(0), true), 0.1);
  const two = (d) => r.frame(r.at(0), true, { hasTwo: true, secondPinch: true, twoDist: d });
  r.run(two(0.2), 0.2); r.run(two(0.4), 0.6);
  near(r.scene.find(r.cube).scale, 2, 0.1);
  r.run(two(0.0001), 0.2);
  assert.ok(Number.isFinite(r.scene.find(r.cube).scale));
});
test('wrist twist uses a dead zone and one axis', () => {
  const r = rig();
  r.run(r.frame(r.at(0), true), 0.2);
  r.run(r.frame(r.at(0), true, { rotation: 0.03 }), 0.4); near(r.scene.find(r.cube).yaw, 0, 1e-3);
  r.run(r.frame(r.at(0), true, { rotation: 0.25 }), 0.6);
  near(r.scene.find(r.cube).yaw, (0.25 * Math.PI - TUNE.rotateDead) * TUNE.rotateGain, 0.05);
  r.run(r.frame(r.at(0), true, { rotation: -0.95 }), 0.6);
  assert.ok(Number.isFinite(r.scene.find(r.cube).yaw));
});
test('pinching empty space orbits, and a quick tap deselects', () => {
  const r = rig(); r.scene.selected = r.cube;
  r.run(r.frame([0.9, 0.2], true), 0.1); assert.ok(r.ctl.draggingCamera);
  for (let i = 0; i < 30; i++) r.ctl.update(r.frame([0.9 - 0.005 * i, 0.2], true), 1 / 60);
  r.run(r.frame([0.75, 0.2], false), 0.1);
  assert.notEqual(r.geo.yaw, 0); assert.equal(r.scene.selected, r.cube);
  r.run(r.frame([0.9, 0.2], true), 0.1); r.run(r.frame([0.9, 0.2], false), 0.1);
  assert.equal(r.scene.selected, -1);
});
test('the panel blocks the scene, and sliding off it while pinched does not grab', () => {
  const r = rig();
  r.run(r.frame(r.at(0), true, { overUI: true }), 0.3);
  assert.equal(r.scene.selected, -1); assert.equal(r.ctl.hover, -1);
  r.run(r.frame(r.at(0), true, { overUI: false }), 0.3);
  assert.equal(r.scene.selected, -1);
});
test('thumbs-up undoes and victory redoes', () => {
  const r = rig();
  r.history.push(r.scene); r.scene.find(r.cube).x = 4;
  const f = r.frame([0.5, 0.1], false, { gesture: 'THUMBS_UP' });
  r.run(f, 0.4); assert.equal(r.scene.find(r.cube).x, 4);
  r.run(f, 0.4); assert.equal(r.scene.find(r.cube).x, 0);
  r.run(r.frame([0.5, 0.1], false, { gesture: 'VICTORY' }), 1.9); assert.equal(r.scene.find(r.cube).x, 4);
});
test('the mouse wheel resize survives the drag, and snap-to-grid snaps', () => {
  const r = rig(); const mouse = (c, p) => r.frame(c, p, { mouse: true });
  r.run(mouse(r.at(0), true), 0.1); r.ctl.nudgeScale(1.5); r.run(mouse(r.at(0), true), 0.5);
  near(r.scene.find(r.cube).scale, 1.5, 0.02);
  r.run(mouse(r.at(0), false), 0.1);
  r.ctl.snap = true;
  r.run(mouse(r.at(0, r.scene.find(r.cube).y), true), 0.1);
  r.run(mouse(r.at(2.13, r.scene.find(r.cube).y, 0.9), true), 0.6);
  r.run(mouse(r.at(2.13, r.scene.find(r.cube).y, 0.9), false), 0.1);
  const o = r.scene.find(r.cube); assert.ok(o.x > 1.5); near(Math.abs(o.x * 2 - Math.round(o.x * 2)), 0, 1e-3);
});

// ---------- lessons and demo ----------
test('the lessons complete by doing the thing', () => {
  const r = rig(); r.scene.clear();
  const t = new Tutorial(); t.start(r.scene, r.history, r.ctl);
  const cube = r.scene.objects[0].id;
  const tick = (f, secs) => { for (let i = 0; i < Math.round(secs * 60); i++) { r.ctl.update(f, 1 / 60); t.update(f.present, 1 / 60, r.scene, r.history, r.ctl); } };
  tick({ present: false }, 2); assert.equal(t.step, 0);
  tick(r.frame(r.at(0, 0.7, -4), false, { gesture: 'OPEN_PALM' }), 1); assert.equal(t.step, 1); assert.ok(t.takeAdvanced());
  tick(r.frame([0.9, 0.9]), 1); assert.equal(t.step, 1);
  tick(r.frame([0.38, 0.42]), 1); assert.equal(t.step, 2);
  const c = r.at(r.scene.find(cube).x, 0.7, r.scene.find(cube).z);
  tick(r.frame(c, true), 0.2); assert.equal(t.step, 3);
  const g = r.at(FLOOR_TARGET[0], 0.7, FLOOR_TARGET[1]);
  for (let i = 0; i <= 40; i++) tick(r.frame([c[0] + (g[0] - c[0]) * i / 40, c[1] + (g[1] - c[1]) * i / 40], true), 1 / 60);
  tick(r.frame(g, true), 0.4); assert.equal(t.step, 3);
  tick(r.frame(g, false), 0.2); assert.equal(t.step, 4);
  t.skip(r.scene, r.history); assert.equal(t.step, 5);
  assert.ok(r.history.undo(r.scene)); t.update(true, 1 / 60, r.scene, r.history, r.ctl);
  assert.ok(t.last); t.finish(); assert.ok(!t.active);
  assert.ok(LESSONS.every((l) => l.text.length > 10));
});
test('the demo tour drives the real pipeline through every interaction', () => {
  const profile = new Profile(), pipe = new GesturePipeline(profile), dir = new DemoDirector(undefined, profile);
  const seen = new Set(); let two = false;
  for (let i = 0; i < Math.round(dir.total * 30); i++) {
    const m = pipe.process(dir.hands(i / 30), i / 30, 4 / 3, true);
    seen.add(m.gesture); two ||= m.secondPinch && m.twoHandDistance !== null;
    assert.ok(m.x >= 0 && m.x <= 1 && m.y >= 0 && m.y <= 1);
  }
  for (const g of ['OPEN_PALM', 'PINCH', 'THUMBS_UP']) assert.ok(seen.has(g), `demo never showed ${g}: ${[...seen]}`);
  assert.ok(two, 'demo never used two hands');
});

// ---------- transformations ----------
const obj = (o = {}) => ({ x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, scale: 1, sx: 1, sy: 1, sz: 1, shear: 0, ...o });
const closeVec = (a, b, eps = 1e-9) => a.forEach((v, i) => near(v, b[i], eps, `component ${i}`));

test('the identity transform leaves points alone', () => {
  const M = composeMatrix(obj());
  assert.deepEqual(M, [[1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0], [0, 0, 0, 1]]);
  closeVec(applyPoint(M, [1, 2, 3]), [1, 2, 3]);
});
test('translation moves points and not directions', () => {
  const M = composeMatrix(obj({ x: 2, y: -1, z: 5 }));
  closeVec(applyPoint(M, [1, 1, 1]), [3, 0, 6]); closeVec(applyDir(M, [1, 1, 1]), [1, 1, 1]);
});
test('rotation about each axis follows the right-hand rule', () => {
  closeVec(applyPoint(composeMatrix(obj({ yaw: Math.PI / 2 })), [1, 0, 0]), [0, 0, -1]);   // Y: x -> -z
  closeVec(applyPoint(composeMatrix(obj({ pitch: Math.PI / 2 })), [0, 1, 0]), [0, 0, 1]);  // X: y -> z
  closeVec(applyPoint(composeMatrix(obj({ roll: Math.PI / 2 })), [1, 0, 0]), [0, 1, 0]);   // Z: x -> y
});
test('scaling is per axis, and a negative factor is a reflection', () => {
  closeVec(applyPoint(composeMatrix(obj({ sx: 2, sy: 3, sz: 0.5, scale: 2 })), [1, 1, 1]), [4, 6, 1]);
  const mirror = composeMatrix(obj({ sx: -1 }));
  closeVec(applyPoint(mirror, [1, 2, 3]), [-1, 2, 3]);
  const det = (A) => A[0][0] * (A[1][1] * A[2][2] - A[1][2] * A[2][1]) - A[0][1] * (A[1][0] * A[2][2] - A[1][2] * A[2][0]) + A[0][2] * (A[1][0] * A[2][1] - A[1][1] * A[2][0]);
  assert.ok(det(linearPart(obj({ sx: -1 }))) < 0, 'a reflection flips handedness');
  assert.ok(det(linearPart(obj({ sx: -1, sy: -1 }))) > 0, 'two reflections make a rotation');
});
test('shear slides x in proportion to y', () => {
  closeVec(applyPoint(composeMatrix(obj({ shear: 0.5 })), [0, 2, 0]), [1, 2, 0]);
});
test('the order is translate . rotate . shear . scale', () => {
  // scale first (x doubled), then rotate 90 degrees about Z, then translate
  const M = composeMatrix(obj({ sx: 2, roll: Math.PI / 2, x: 10 }));
  closeVec(applyPoint(M, [1, 0, 0]), [10, 2, 0]);
});
test('the inverse undoes any transform, and a collapsed axis has none', () => {
  const o = obj({ x: 1.5, y: 2, z: -3, yaw: 0.7, pitch: -0.4, roll: 1.1, scale: 1.3, sx: -1.5, sy: 0.8, sz: 2, shear: 0.4 });
  const M = composeMatrix(o), inv = invertAffine(M);
  for (const p of [[0, 0, 0], [1, 2, 3], [-4, 0.5, 2]]) closeVec(applyPoint(inv, applyPoint(M, p)), p, 1e-9);
  assert.equal(invertAffine(composeMatrix(obj({ scale: 0 }))), null);
  assert.ok(matrixToText(M).split('\n').length === 4);
});
test('picking follows stretch, reflection, shear and tilt', () => {
  const s = new Scene(); const id = s.add('cube', 0, 0, '#fff'); const o = s.find(id);
  const down = (x) => s.pick([x, 9, 0], [0, -1, 0]);
  o.sx = 2; o.y = s.restY(o); assert.ok(down(1.3)); assert.equal(down(1.6), null);
  o.sx = -2; assert.ok(down(-1.3) && down(1.3), 'a reflected object is still picked on both sides');
  o.sx = 1; o.shear = 1; o.y = s.restY(o);
  const top = s.pick([1.3, 9, 0], [0, -1, 0]); assert.ok(top, 'sheared top leans to +x');
  o.shear = 0; o.pitch = Math.PI / 4; o.y = s.restY(o);
  assert.ok(down(0)); assert.ok(s.pick([0, 9, 0.95], [0, -1, 0]), 'tilted about X, the cube reaches further along z than an upright one');
  o.pitch = 0; o.y = s.restY(o); assert.equal(s.pick([0, 9, 0.95], [0, -1, 0]), null, 'upright it does not');
});
test('a tilted object rests on the floor by its lowest corner', () => {
  const s = new Scene(); const id = s.add('torus', 0, 0, '#fff'); const o = s.find(id);
  near(o.y, 0.3, 1e-9);
  o.roll = Math.PI / 2; near(s.restY(o), 1.0, 1e-9, 'a torus on edge stands 1.0 high');
  o.y = 0; s.clamp(o); near(o.y, 1.0, 1e-9);
  o.pitch = 0.5; o.roll = 0.5; o.yaw = 1; const A = linearPart(o); const half = [1, 0.3, 1];
  near(s.restY(o), Math.abs(A[1][0]) * half[0] + Math.abs(A[1][1]) * half[1] + Math.abs(A[1][2]) * half[2], 1e-12);
});
test('transform parameters are clamped so nothing collapses or explodes', () => {
  const s = new Scene(); const id = s.add('cube', 0, 0, '#fff'); const o = s.find(id);
  Object.assign(o, { sx: 0, sy: 99, sz: -99, shear: 50, pitch: NaN, roll: Infinity }); s.clamp(o);
  assert.equal(o.sx, 0.2); assert.equal(o.sy, 3); assert.equal(o.sz, -3); assert.equal(o.shear, 1.5);
  assert.equal(o.pitch, 0); assert.equal(o.roll, 0);
  assert.equal(clampComponent(-0.01), -0.2); assert.equal(clampComponent(NaN), 1);
});
test('transforms survive save, load and undo, and old files still open', () => {
  const s = new Scene(); const id = s.add('pyramid', 1, 1, '#ffffff'); const o = s.find(id);
  Object.assign(o, { pitch: 0.3, roll: -0.2, sx: -1.2, sy: 0.7, sz: 1.4, shear: 0.25, yaw: 0.9 }); s.clamp(o);
  const t = new Scene(); assert.ok(t.fromJSON(JSON.parse(JSON.stringify(s.toJSON()))));
  assert.deepEqual(t.find(id), s.find(id));
  const h = new History(); h.push(s); o.pitch = 1; assert.ok(h.undo(s)); near(s.find(id).pitch, 0.3, 1e-12); assert.equal(s.find(id).sx, -1.2);
  const old = { version: 1, objects: [{ id: 1, shape: 'cube', x: 0, y: 0.7, z: 0, yaw: 0.5, scale: 1, color: '#ffffff' }] };
  const u = new Scene(); assert.ok(u.fromJSON(old)); assert.equal(u.objects[0].sx, 1); assert.equal(u.objects[0].pitch, 0);
  assert.ok(!new Scene().fromJSON({ version: 1, objects: [{ ...old.objects[0], sx: 'x' }] }));
  const d = s.duplicate(id); assert.equal(s.find(d).sx, -1.2, 'a copy keeps the transform');
});
