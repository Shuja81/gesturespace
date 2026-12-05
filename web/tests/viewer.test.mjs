// Run: node --test web/tests/viewer.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { ViewerCore, VIEWER_TUNE } from '../js/viewer-core.js';

const near = (a, b, eps, msg) => assert.ok(Math.abs(a - b) <= eps, `${msg ?? ''} ${a} vs ${b}`);
function rig(w = 1000, h = 600) {
  const v = new ViewerCore((c) => [c[0] * w, c[1] * h]);
  v.setSize(w, h);
  v.addImage({ name: 'plan.png', w: 2000, h: 1000 });
  const frame = (c, pinch = false, extra = {}) => ({ present: true, mouse: false, gesture: pinch ? 'PINCH' : 'NONE', cursor: c, pinch, rotation: 0, hasTwo: false, secondPinch: false, twoDist: 0, overUI: false, ...extra });
  const run = (f, secs) => { for (let i = 0; i < Math.round(secs * 60); i++) v.update(f, 1 / 60); };
  return { v, frame, run, w, h };
}

test('a new picture is fitted to the screen', () => {
  const { v } = rig();
  near(v.view.zoom, Math.min(1000 / 2000, 600 / 1000) * 0.92, 1e-9);
  const c = v.toScreen(1000, 500); near(c[0], 500, 1e-6); near(c[1], 300, 1e-6);
});
test('screen and picture coordinates are exact inverses at any zoom and rotation', () => {
  const { v } = rig();
  v.view = { zoom: 2.7, rot: 0.9, tx: 123, ty: -47 };
  for (const p of [[0, 0], [2000, 1000], [333, 777]]) { const s = v.toScreen(...p), q = v.toImage(...s); near(q[0], p[0], 1e-6); near(q[1], p[1], 1e-6); }
});
test('zooming keeps the point under the pointer in place, and is bounded', () => {
  const { v } = rig();
  const p = v.toImage(700, 200);
  v.zoomAt(3, 700, 200);
  const s = v.toScreen(...p); near(s[0], 700, 1e-6); near(s[1], 200, 1e-6);
  v.zoomAt(1e9, 700, 200); assert.equal(v.view.zoom, VIEWER_TUNE.maxZoom);
  v.zoomAt(1e-12, 700, 200); assert.equal(v.view.zoom, VIEWER_TUNE.minZoom);
  v.zoomAt(NaN, 1, 1); assert.ok(Number.isFinite(v.view.zoom));
});
test('pinch and move pans the picture by the same amount', () => {
  const { v, frame, run } = rig(); const t0 = { ...v.view };
  run(frame([0.5, 0.5], true), 0.1);
  for (let i = 0; i <= 20; i++) v.update(frame([0.5 + 0.01 * i, 0.5 + 0.005 * i], true), 1 / 60);
  v.update(frame([0.7, 0.6], false), 1 / 60);
  near(v.view.tx - t0.tx, 200, 1e-6); near(v.view.ty - t0.ty, 60, 1e-6);
});
test('two hands zoom about the first hand', () => {
  const { v, frame, run } = rig(); const z0 = v.view.zoom;
  const two = (d) => frame([0.5, 0.5], true, { hasTwo: true, secondPinch: true, twoDist: d });
  run(two(0.2), 0.1); run(two(0.4), 0.3);
  near(v.view.zoom, z0 * 2, 1e-6);
  run(two(0.0001), 0.1); assert.ok(Number.isFinite(v.view.zoom) && v.view.zoom >= VIEWER_TUNE.minZoom);
});
test('wrist twist rotates with a dead zone', () => {
  const { v, frame, run } = rig();
  run(frame([0.5, 0.5], true), 0.1);
  run(frame([0.5, 0.5], true, { rotation: 0.03 }), 0.2); near(v.view.rot, 0, 1e-9);
  run(frame([0.5, 0.5], true, { rotation: 0.25 }), 0.2);
  near(v.view.rot, Math.PI * 0.25 - VIEWER_TUNE.rotateDead, 1e-6);
});
test('fitting a rotated picture keeps all of it on screen', () => {
  const { v } = rig(); v.view.rot = Math.PI / 2; v.fit();
  for (const p of [[0, 0], [2000, 0], [0, 1000], [2000, 1000]]) { const s = v.toScreen(...p); assert.ok(s[0] >= -1 && s[0] <= 1001 && s[1] >= -1 && s[1] <= 601, String(s)); }
});
test('the pen draws strokes in picture coordinates that survive zoom and rotation', () => {
  const { v, frame, run } = rig(); v.tool = 'pen';
  run(frame([0.4, 0.5], true), 0.05);
  for (let i = 1; i <= 20; i++) v.update(frame([0.4 + 0.01 * i, 0.5], true), 1 / 60);
  v.update(frame([0.6, 0.5], false), 1 / 60);
  const s = v.img.strokes[0]; assert.equal(s.color, v.color); assert.ok(s.pts.length > 5);
  const a = v.toScreen(...s.pts[0]); v.zoomAt(2, 300, 300); v.rotateBy(0.5);
  const b = v.toScreen(...s.pts[0]); assert.ok(Math.hypot(a[0] - b[0], a[1] - b[1]) > 1, 'view changed but the stroke stayed on the picture');
  const back = v.toImage(...b); near(back[0], s.pts[0][0], 1e-6);
});
test('a tap with the pen leaves a dot, and undo removes marks in order', () => {
  const { v, frame, run } = rig(); v.tool = 'pen';
  run(frame([0.5, 0.5], true), 0.1); run(frame([0.5, 0.5], false), 0.1);
  assert.equal(v.img.strokes.length, 1); assert.equal(v.img.strokes[0].pts.length, 2);
  v.tool = 'measure';
  run(frame([0.2, 0.5], true), 0.05); for (let i = 1; i <= 10; i++) v.update(frame([0.2 + 0.03 * i, 0.5], true), 1 / 60); run(frame([0.5, 0.5], false), 0.1);
  assert.equal(v.img.measures.length, 1);
  assert.ok(v.undoMark()); assert.equal(v.img.measures.length, 0);
  assert.ok(v.undoMark()); assert.equal(v.img.strokes.length, 0);
  assert.ok(!v.undoMark());
});
test('measuring reads pixels until a real length is set, then real units', () => {
  const { v, frame, run } = rig(); v.tool = 'measure';
  run(frame([0.2, 0.5], true), 0.05);
  for (let i = 1; i <= 10; i++) v.update(frame([0.2 + 0.03 * i, 0.5], true), 1 / 60);
  run(frame([0.5, 0.5], false), 0.1);
  const m = v.img.measures[0], px = Math.hypot(m.b[0] - m.a[0], m.b[1] - m.a[1]);
  assert.equal(v.measureLabel(m), `${Math.round(px)} px`);
  assert.ok(v.setScale(3, 'm'));
  assert.equal(v.measureLabel(m), '3.00 m');
  assert.ok(!v.setScale(-1, 'm') && !v.setScale(NaN, 'm'));
  const m2 = { a: m.a, b: [m.a[0] + px / 2, m.a[1]] }; assert.equal(v.measureLabel(m2), '1.50 m');
});
test('a stray tap in measure mode is not a measurement', () => {
  const { v, frame, run } = rig(); v.tool = 'measure';
  run(frame([0.5, 0.5], true), 0.1); run(frame([0.5, 0.5], false), 0.1);
  assert.equal(v.img.measures.length, 0); assert.equal(v.img.order.length, 0);
});
test('thumbs-up goes to the next picture, victory to the previous, with a pause between', () => {
  const { v, frame, run } = rig(); v.addImage({ name: 'b', w: 100, h: 100 }); v.addImage({ name: 'c', w: 100, h: 100 }); v.go(0);
  run(frame([0.5, 0.5], false, { gesture: 'THUMBS_UP' }), 0.4); assert.equal(v.index, 0);
  run(frame([0.5, 0.5], false, { gesture: 'THUMBS_UP' }), 0.4); assert.equal(v.index, 1);
  run(frame([0.5, 0.5], false, { gesture: 'THUMBS_UP' }), 0.6); assert.equal(v.index, 1, 'cooldown: no second page turn');
  run(frame([0.5, 0.5], false, { gesture: 'VICTORY' }), 1.8); assert.equal(v.index, 0);
  v.prev(); assert.equal(v.index, 2, 'wraps around');
});
test('a held fist resets the view', () => {
  const { v, frame, run } = rig(); v.zoomAt(4, 100, 100); v.rotateBy(1);
  run(frame([0.5, 0.5], false, { gesture: 'FIST' }), 0.5); assert.notEqual(v.view.rot, 0);
  run(frame([0.5, 0.5], false, { gesture: 'FIST' }), 0.5); assert.equal(v.view.rot, 0); near(v.view.zoom, 0.46, 1e-9);
});
test('marks belong to their own picture', () => {
  const { v, frame, run } = rig(); v.tool = 'pen'; v.addImage({ name: 'b', w: 500, h: 500 });
  run(frame([0.5, 0.5], true), 0.1); run(frame([0.5, 0.5], false), 0.1);
  assert.equal(v.img.strokes.length, 1); v.go(0); assert.equal(v.img.strokes.length, 0);
});
test('the panel blocks the picture, and losing the hand ends a drag safely', () => {
  const { v, frame, run } = rig(); const t0 = v.view.tx;
  run(frame([0.5, 0.5], true, { overUI: true }), 0.1); run(frame([0.6, 0.5], true, { overUI: true }), 0.1);
  assert.equal(v.view.tx, t0);
  run(frame([0.5, 0.5], true), 0.1); v.update({ present: false }, 1 / 60); assert.equal(v.drag, null);
});
test('an empty viewer never throws', () => {
  const v = new ViewerCore(); v.update({ present: true, cursor: [0.5, 0.5], pinch: true }, 0.016); v.next(); v.fit(); v.zoomAt(2, 1, 1);
  assert.equal(v.hint().icon, 'box'); assert.ok(!v.undoMark());
});

test('switching tools in the middle of a drag never crashes and never leaves a stale drag', () => {
  const { v, frame, run } = rig();
  v.tool = 'measure';
  run(frame([0.2, 0.5], true), 0.05); v.update(frame([0.4, 0.5], true), 1 / 60);
  v.tool = 'pen';  // changed without going through setTool: the next frames must cope
  assert.doesNotThrow(() => run(frame([0.5, 0.5], true), 0.2));
  v.update(frame([0.5, 0.5], false), 1 / 60);
  assert.equal(v.drag, null);
  v.setTool('measure'); run(frame([0.3, 0.5], true), 0.05); v.setTool('pan'); assert.equal(v.drag, null);
  assert.doesNotThrow(() => run(frame([0.35, 0.5], true), 0.2));
});

test('flipping mirrors the picture, keeps marks attached, and screen/picture maths stay exact inverses', () => {
  const { v } = rig();
  const before = v.toScreen(500, 300);
  v.flip('x');
  const after = v.toScreen(500, 300);
  near(after[0], 1000 - before[0], 1e-6, 'mirrored about the screen centre'); near(after[1], before[1], 1e-6);
  v.flip('y'); v.view.rot = 0.6; v.view.zoom = 1.7; v.view.tx = 40; v.view.ty = -25;
  for (const p of [[0, 0], [2000, 1000], [333, 777]]) { const q = v.toImage(...v.toScreen(...p)); near(q[0], p[0], 1e-6); near(q[1], p[1], 1e-6); }
  const p0 = v.toImage(700, 200); v.zoomAt(2.5, 700, 200); const s = v.toScreen(...p0); near(s[0], 700, 1e-6); near(s[1], 200, 1e-6);
  v.flip('x'); v.flip('y'); assert.equal(v.view.flipX, 1); assert.equal(v.view.flipY, 1);
});
