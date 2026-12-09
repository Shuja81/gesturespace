// Scene data, undo history and the interaction state machine. No DOM and no three.js: geometry is injected,
// so everything here is unit-tested with node. Ported from graphics_engine/src/core.

export const SHAPES = ['cube', 'sphere', 'pyramid', 'torus', 'cylinder', 'cone'];
export const HALF = {
  cube: [0.7, 0.7, 0.7], sphere: [0.8, 0.8, 0.8], pyramid: [0.85, 0.7, 0.85],
  torus: [1.0, 0.3, 1.0], cylinder: [0.6, 0.7, 0.6], cone: [0.75, 0.7, 0.75],
};
export const PALETTE = [
  { name: 'red', hex: '#f0707a' }, { name: 'orange', hex: '#f5a25d' }, { name: 'yellow', hex: '#f2d36b' },
  { name: 'green', hex: '#6ee7a0' }, { name: 'blue', hex: '#7ea6ff' }, { name: 'purple', hex: '#b69cff' },
  { name: 'white', hex: '#e8ecf6' }, { name: 'grey', hex: '#8a93a8' },
];
export const BOUNDS = { x: 7, z: 5, top: 6 };
export const MIN_SCALE = 0.3, MAX_SCALE = 3;

// ---------------------------------------------------------------- transformations
// Every object carries the parameters of a standard graphics transform. The matrix is built as
//     M = T(x, y, z) . Ry(yaw) . Rx(pitch) . Rz(roll) . Shear . S(scale*sx, scale*sy, scale*sz)
// (row-major 4x4, column vectors, right-handed, y up). Negative sx, sy or sz is a reflection (flip).
export const TRANSFORM_DEFAULTS = { yaw: 0, pitch: 0, roll: 0, sx: 1, sy: 1, sz: 1, shear: 0 };
export const clampComponent = (v) => { v = Number.isFinite(v) ? v : 1; return (v < 0 ? -1 : 1) * Math.min(3, Math.max(0.2, Math.abs(v))); };

const mul3 = (a, b) => a.map((r, i) => b[0].map((_, j) => r[0] * b[0][j] + r[1] * b[1][j] + r[2] * b[2][j]));
export function linearPart(o) {
  const cy = Math.cos(o.yaw || 0), sy = Math.sin(o.yaw || 0), cx = Math.cos(o.pitch || 0), sx = Math.sin(o.pitch || 0), cz = Math.cos(o.roll || 0), sz = Math.sin(o.roll || 0);
  const Ry = [[cy, 0, sy], [0, 1, 0], [-sy, 0, cy]], Rx = [[1, 0, 0], [0, cx, -sx], [0, sx, cx]], Rz = [[cz, -sz, 0], [sz, cz, 0], [0, 0, 1]];
  const Sh = [[1, o.shear || 0, 0], [0, 1, 0], [0, 0, 1]];
  const k = o.scale ?? 1, S = [[k * (o.sx ?? 1), 0, 0], [0, k * (o.sy ?? 1), 0], [0, 0, k * (o.sz ?? 1)]];
  return mul3(mul3(mul3(mul3(Ry, Rx), Rz), Sh), S);
}
export function composeMatrix(o) {
  const A = linearPart(o);
  return [[A[0][0], A[0][1], A[0][2], o.x], [A[1][0], A[1][1], A[1][2], o.y], [A[2][0], A[2][1], A[2][2], o.z], [0, 0, 0, 1]];
}
export const applyPoint = (M, p) => [0, 1, 2].map((i) => M[i][0] * p[0] + M[i][1] * p[1] + M[i][2] * p[2] + M[i][3]);
export const applyDir = (M, d) => [0, 1, 2].map((i) => M[i][0] * d[0] + M[i][1] * d[1] + M[i][2] * d[2]);
/** Inverse of an affine matrix, or null when the transform has collapsed an axis. */
export function invertAffine(M) {
  const a = [[M[0][0], M[0][1], M[0][2]], [M[1][0], M[1][1], M[1][2]], [M[2][0], M[2][1], M[2][2]]];
  const det = a[0][0] * (a[1][1] * a[2][2] - a[1][2] * a[2][1]) - a[0][1] * (a[1][0] * a[2][2] - a[1][2] * a[2][0]) + a[0][2] * (a[1][0] * a[2][1] - a[1][1] * a[2][0]);
  if (!Number.isFinite(det) || Math.abs(det) < 1e-9) return null;
  const c = (r, q) => { const i = [0, 1, 2].filter((x) => x !== r), j = [0, 1, 2].filter((x) => x !== q); return (((r + q) % 2 ? -1 : 1) * (a[i[0]][j[0]] * a[i[1]][j[1]] - a[i[0]][j[1]] * a[i[1]][j[0]])); };
  const inv = [0, 1, 2].map((r) => [0, 1, 2].map((q) => c(q, r) / det));
  const t = [M[0][3], M[1][3], M[2][3]];
  return [[...inv[0], -(inv[0][0] * t[0] + inv[0][1] * t[1] + inv[0][2] * t[2])], [...inv[1], -(inv[1][0] * t[0] + inv[1][1] * t[1] + inv[1][2] * t[2])], [...inv[2], -(inv[2][0] * t[0] + inv[2][1] * t[1] + inv[2][2] * t[2])], [0, 0, 0, 1]];
}
export const matrixToText = (M) => M.map((r) => r.map((v) => v.toFixed(3).padStart(8)).join(' ')).join('\n');

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

export class Scene {
  constructor() { this.objects = []; this.selected = -1; this.nextId = 1; }
  clear() { this.objects = []; this.selected = -1; this.nextId = 1; }
  half(o) { return o.half || HALF[o.shape]; }
  /** Height of the object's centre when it rests on the floor: the half-height of its transformed box. */
  restY(o) { const A = linearPart(o), h = this.half(o); return Math.abs(A[1][0]) * h[0] + Math.abs(A[1][1]) * h[1] + Math.abs(A[1][2]) * h[2]; }
  find(id) { return this.objects.find((o) => o.id === id) || null; }

  add(shape, x, z, color, extra = {}) {
    const o = { id: this.nextId++, shape, x, y: 0, z, scale: 1, color, rigidity: 85, mass: 1, friction: null, restitution: null, elasticity: null, rigidityLocked: false, ...TRANSFORM_DEFAULTS, ...extra };
    o.y = this.restY(o);
    this.clamp(o);
    this.objects.push(o);
    return o.id;
  }
  remove(id) {
    const i = this.objects.findIndex((o) => o.id === id);
    if (i < 0) return false;
    this.objects.splice(i, 1);
    if (this.selected === id) this.selected = -1;
    return true;
  }
  duplicate(id) {
    const s = this.find(id);
    if (!s || this.objects.length >= 40) return -1;
    const c = { ...s, id: this.nextId++, x: s.x + 1.2, z: s.z + 0.8 };
    this.clamp(c);
    this.objects.push(c);
    return c.id;
  }
  /** Keep an object inside the workspace and resting on or above the floor. */
  clamp(o) {
    for (const k of ['x', 'y', 'z', 'yaw', 'scale', 'pitch', 'roll', 'shear', 'sx', 'sy', 'sz']) if (!Number.isFinite(o[k])) o[k] = ['scale', 'sx', 'sy', 'sz'].includes(k) ? 1 : 0;
    o.scale = clamp(o.scale, MIN_SCALE, MAX_SCALE);
    o.sx = clampComponent(o.sx); o.sy = clampComponent(o.sy); o.sz = clampComponent(o.sz); o.shear = clamp(o.shear, -1.5, 1.5);
    o.x = clamp(o.x, -BOUNDS.x, BOUNDS.x);
    o.z = clamp(o.z, -BOUNDS.z, BOUNDS.z);
    o.y = clamp(o.y, this.restY(o), BOUNDS.top);
    o.rigidity = clamp(Number.isFinite(+o.rigidity) ? +o.rigidity : 85, 0, 100);
    o.mass = clamp(Number.isFinite(+o.mass) ? +o.mass : 1, 0.1, 100);
    for (const [k, hi] of [['friction', 1.5], ['restitution', 0.95], ['elasticity', 1]]) {
      o[k] = o[k] === null || o[k] === undefined || !Number.isFinite(+o[k]) ? null : clamp(+o[k], 0, hi);  // null = follow rigidity
    }
  }
  /** Nearest object hit by a ray: the ray is moved into the object's own space with the inverse transform. */
  pick(origin, dir) {
    let best = null;
    for (const o of this.objects) {
      const inv = invertAffine(composeMatrix(o)); if (!inv) continue;
      const p = applyPoint(inv, origin), d = applyDir(inv, dir), h = this.half(o);
      let t0 = 0, t1 = Infinity, hit = true;
      for (let a = 0; a < 3 && hit; a++) {
        if (Math.abs(d[a]) < 1e-8) { hit = Math.abs(p[a]) <= h[a]; continue; }
        let ta = (-h[a] - p[a]) / d[a], tb = (h[a] - p[a]) / d[a];
        if (ta > tb) [ta, tb] = [tb, ta];
        t0 = Math.max(t0, ta); t1 = Math.min(t1, tb);
        hit = t0 <= t1;
      }
      if (hit && (!best || t0 < best.t)) best = { id: o.id, t: t0 };
    }
    return best;
  }
  loadPreset(i) {
    this.clear();
    const put = (shape, x, z, ci, scale = 1, yaw = 0) => {
      const id = this.add(shape, x, z, PALETTE[ci].hex);
      const o = this.find(id); o.scale = scale; o.yaw = yaw; o.y = this.restY(o); this.clamp(o);
    };
    if (i === 1) {
      put('cube', 0, 0, 6, 1.6); put('cube', -3, 1, 4, 1, 0.4); put('cylinder', 3, 1, 3, 1.2); put('sphere', 0, -2.5, 0, 0.9);
    } else if (i === 2) {
      for (let k = 0; k < 9; k++) {
        const a = 0.7 * k, f = 0.5 + 0.06 * k;
        put(['cone', 'sphere', 'pyramid'][k % 3], 4.8 * Math.cos(a) * f, 3.2 * Math.sin(a) * f, k % 8, 0.6 + 0.08 * k, a);
      }
    } else {
      put('cube', -3.5, 0, 4); put('sphere', -1.2, 0.5, 0); put('pyramid', 1.3, 0, 2);
      put('torus', 3.6, 0.4, 3); put('cylinder', -2.2, -2.2, 5); put('cone', 2.4, -2.2, 1);
    }
  }
  toJSON() { return { version: 1, selected: this.selected, nextId: this.nextId, objects: this.objects }; }
  /** Returns true on success; leaves the scene untouched on bad input. */
  fromJSON(data) {
    try {
      if (!data || data.version !== 1 || !Array.isArray(data.objects) || data.objects.length > 200) return false;
      const objs = [], seen = new Set();
      for (const e of data.objects) {
        const shape = e.shape === 'model' ? 'model' : e.shape;
        if (!(shape in HALF) && shape !== 'model') return false;
        if (!Number.isInteger(e.id) || e.id <= 0 || seen.has(e.id)) return false;
        seen.add(e.id);
        const half = shape === 'model' && Array.isArray(e.half) && e.half.length === 3 ? e.half.map(Number) : undefined;
        if (half && half.some((v) => !(v > 0 && v < 20))) return false;
        const num = (v, d) => (v === undefined ? d : +v);
        const o = { id: e.id, shape, x: +e.x, y: +e.y, z: +e.z, yaw: +e.yaw, scale: +e.scale, pitch: num(e.pitch, 0), roll: num(e.roll, 0), shear: num(e.shear, 0), sx: num(e.sx, 1), sy: num(e.sy, 1), sz: num(e.sz, 1), rigidity: num(e.rigidity, 85), mass: num(e.mass, 1), friction: e.friction ?? null, restitution: e.restitution ?? null, elasticity: e.elasticity ?? null, rigidityLocked: !!e.rigidityLocked, color: /^#[0-9a-f]{6}$/i.test(e.color) ? e.color : '#8a93a8' };
        if ([o.pitch, o.roll, o.shear, o.sx, o.sy, o.sz].some((v) => !Number.isFinite(v))) return false;
        if (half) o.half = half;
        if (shape === 'model' && typeof e.modelKey === 'string') o.modelKey = e.modelKey.slice(0, 64);
        this.clamp(o);
        objs.push(o);
      }
      this.objects = objs;
      this.nextId = Math.max(1, ...objs.map((o) => o.id + 1), Number.isInteger(data.nextId) ? data.nextId : 1);
      this.selected = seen.has(data.selected) ? data.selected : -1;
      return true;
    } catch { return false; }
  }
  snapshot() { return JSON.parse(JSON.stringify(this.toJSON())); }
}

/** Whole-scene snapshots: tiny, and they cannot drift out of sync. */
export class History {
  constructor(limit = 100) { this.limit = limit; this.undoStack = []; this.redoStack = []; }
  push(scene) { this.undoStack.push(scene.snapshot()); if (this.undoStack.length > this.limit) this.undoStack.shift(); this.redoStack = []; }
  restore(scene, snap) { const keep = Math.max(scene.nextId, snap.nextId || 1); scene.fromJSON(snap); scene.nextId = keep; }
  undo(scene) { if (!this.undoStack.length) return false; this.redoStack.push(scene.snapshot()); this.restore(scene, this.undoStack.pop()); return true; }
  redo(scene) { if (!this.redoStack.length) return false; this.undoStack.push(scene.snapshot()); this.restore(scene, this.redoStack.pop()); return true; }
  get canUndo() { return this.undoStack.length > 0; }
  get canRedo() { return this.redoStack.length > 0; }
  clear() { this.undoStack = []; this.redoStack = []; }
}

export const TUNE = {
  reacquire: 0.35, rotateDead: 0.35, rotateGain: 1.2, followRate: 70, undoHold: 0.6, deselectTime: 0.3, deselectMove: 0.03,
};
const wrapUnit = (v) => { while (v > 1) v -= 2; while (v < -1) v += 2; return v; };

/**
 * The interaction state machine for hands and mouse alike.
 * geo: { ray(cursor) -> {origin, dir}, floorHit(cursor, y) -> [x, z] | null, orbit(dx, dy), zoom(factor) }
 * Events are reported through the `on` callback: select, drop, cancel, lost, undo, redo.
 */
export class Controller {
  constructor(scene, history, geo, on = () => {}) {
    Object.assign(this, { scene, history, geo, on });
    this.state = 'idle'; this.hover = -1; this.cursor = [0.5, 0.5];
    this.snap = false; this.snapStep = 0.5;
    this.stats = { attempts: 0, commits: 0, cancels: 0, losses: 0 };
    this.drag = null; this.prevPinch = false; this.everPresent = false; this.lockout = 0;
    this.undoHold = 0; this.redoHold = 0; this.cool = 0; this.released = 0;
  }
  get dragging() { return this.state === 'dragging'; }
  get draggingCamera() { return this.dragging && !!this.drag && this.drag.kind === 'camera'; }
  get scaling() { return !!this.drag && !!this.drag.scaling; }
  reset() { this.drag = null; this.state = 'idle'; this.hover = -1; }
  /** The scene was replaced from outside (load, undo, lesson): forget any drag in progress. */
  sceneReplaced() { this.drag = null; this.hover = -1; this.state = 'hover'; this.lockPinch = true; }

  update(f, dt) {
    dt = clamp(dt, 0, 0.1);
    this.cool = Math.max(0, this.cool - dt);
    this.released = Math.max(0, this.released - dt);
    if (!f.present) { this.onLost(); this.prevPinch = false; return; }
    this.everPresent = true;
    this.lastWasMouse = !!f.mouse;
    this.cursor = f.cursor;
    if (this.state === 'lost') {  // safe re-acquisition: relax the hand for a moment first
      this.lockout = f.pinch ? TUNE.reacquire : this.lockout - dt;
      if (this.lockout <= 0) this.state = 'hover';
      this.prevPinch = f.pinch; this.hover = -1; return;
    }
    if (this.lockPinch && !f.pinch) this.lockPinch = false;
    const rise = f.pinch && !this.prevPinch;
    this.prevPinch = f.pinch;
    if (this.state === 'dragging') { this.updateDrag(f, dt); return; }

    if (!f.mouse) this.dwell(f, dt);
    this.hover = f.overUI ? -1 : (this.pickAt(f.cursor)?.id ?? -1);
    if (rise && !f.overUI && !this.lockPinch) {
      this.stats.attempts++;
      if (this.hover >= 0) { this.scene.selected = this.hover; this.beginObject(f); this.on('select', this.hover); }
      else this.beginCamera(f);
      return;
    }
    this.state = this.released > 0 ? 'released' : (this.hover < 0 && this.scene.selected >= 0 ? 'selected' : 'hover');
  }

  pickAt(c) { const r = this.geo.ray(c); return this.scene.pick(r.origin, r.dir); }

  dwell(f, dt) {
    this.undoHold = f.gesture === 'THUMBS_UP' && this.cool <= 0 ? this.undoHold + dt : 0;
    this.redoHold = f.gesture === 'VICTORY' && this.cool <= 0 ? this.redoHold + dt : 0;
    if (this.undoHold >= TUNE.undoHold) { this.undoHold = 0; this.cool = 1; this.on('undo', this.history.undo(this.scene)); }
    else if (this.redoHold >= TUNE.undoHold) { this.redoHold = 0; this.cool = 1; this.on('redo', this.history.redo(this.scene)); }
  }

  beginObject(f) {
    const o = this.scene.find(this.scene.selected);
    if (!o) return;
    const hit = this.geo.floorHit(f.cursor, o.y);
    this.drag = {
      kind: 'object', id: o.id, before: this.scene.snapshot(), planeY: o.y,
      anchor: hit ? [o.x - hit[0], o.z - hit[1]] : [0, 0], goal: { x: o.x, z: o.z, yaw: o.yaw, scale: o.scale },
      rot0: f.rotation, yaw0: o.yaw, scaling: false, base: 1, baseScale: o.scale, start: [...f.cursor], t: 0,
    };
    this.state = 'dragging';
  }
  beginCamera(f) { this.drag = { kind: 'camera', last: [...f.cursor], start: [...f.cursor], t: 0, scaling: false, base: 0 }; this.state = 'dragging'; }

  end(commit) {
    const d = this.drag;
    if (d && d.kind === 'object') {
      const o = this.scene.find(d.id);
      if (o && commit) {
        Object.assign(o, d.goal.x === undefined ? {} : { x: d.goal.x, z: d.goal.z, yaw: d.goal.yaw, scale: d.goal.scale });
        this.scene.clamp(o);
        const b = d.before.objects.find((e) => e.id === d.id);
        if (b && (b.x !== o.x || b.z !== o.z || b.yaw !== o.yaw || b.scale !== o.scale)) {
          this.history.undoStack.push(d.before); this.history.redoStack = []; this.stats.commits++;
          if (this.history.undoStack.length > this.history.limit) this.history.undoStack.shift();
          this.on('drop', o.id);
        }
      } else if (o && !commit) {
        const b = d.before.objects.find((e) => e.id === d.id);
        if (b) Object.assign(o, { x: b.x, y: b.y, z: b.z, yaw: b.yaw, scale: b.scale });
      }
    } else if (d && commit && d.t < TUNE.deselectTime && Math.hypot(this.cursor[0] - d.start[0], this.cursor[1] - d.start[1]) < TUNE.deselectMove) {
      this.scene.selected = -1;  // a quick tap on empty space deselects
    }
    this.drag = null; this.released = 0.3; this.state = 'released';
  }
  cancel() { if (!this.dragging) return; if (this.drag.kind === 'object') { this.stats.cancels++; this.on('cancel'); } this.end(false); this.lockPinch = true; }

  nudgeScale(factor) {  // mouse wheel while dragging an object
    const d = this.drag;
    if (!d || d.kind !== 'object' || !(factor > 0)) return;
    d.goal.scale = clamp(d.goal.scale * factor, MIN_SCALE, MAX_SCALE);
    d.baseScale = clamp(d.baseScale * factor, MIN_SCALE, MAX_SCALE);
  }

  updateDrag(f, dt) {
    const d = this.drag;
    d.t += dt;
    if (!f.mouse && f.gesture === 'FIST') { this.cancel(); return; }
    if (!f.pinch) { this.end(true); return; }
    const two = f.hasTwo && f.secondPinch && f.twoDist > 0.02;
    if (d.kind === 'camera') {
      if (two) {
        if (!d.scaling) { d.scaling = true; d.base = f.twoDist; }
        this.geo.zoom(d.base / f.twoDist, true);
      } else {
        d.scaling = false;
        this.geo.orbit(-(f.cursor[0] - d.last[0]) * 3.4, (f.cursor[1] - d.last[1]) * 2.2);
      }
      d.last = [...f.cursor];
      return;
    }
    const o = this.scene.find(d.id);
    if (!o) { this.end(false); return; }
    if (two) {
      if (!d.scaling) { d.scaling = true; d.base = f.twoDist; d.baseScale = d.goal.scale; }
      d.goal.scale = clamp(d.baseScale * f.twoDist / d.base, MIN_SCALE, MAX_SCALE);
    } else {
      if (d.scaling) { d.scaling = false; const h = this.geo.floorHit(f.cursor, d.planeY); if (h) d.anchor = [o.x - h[0], o.z - h[1]]; }
      const h = this.geo.floorHit(f.cursor, d.planeY);
      if (h) {
        let x = h[0] + d.anchor[0], z = h[1] + d.anchor[1];
        if (this.snap) { x = Math.round(x / this.snapStep) * this.snapStep; z = Math.round(z / this.snapStep) * this.snapStep; }
        const probe = { ...o, x, z, scale: d.goal.scale }; this.scene.clamp(probe);
        d.goal.x = probe.x; d.goal.z = probe.z;
      }
      // One axis only (yaw), with a dead zone so hand drift never spins the object.
      const twist = wrapUnit(f.rotation - d.rot0) * Math.PI;
      const mag = Math.max(0, Math.abs(twist) - TUNE.rotateDead);
      d.goal.yaw = d.yaw0 + Math.sign(twist) * mag * TUNE.rotateGain;
    }
    const k = 1 - Math.exp(-TUNE.followRate * dt);
    o.x += (d.goal.x - o.x) * k; o.z += (d.goal.z - o.z) * k;
    o.yaw += (d.goal.yaw - o.yaw) * k; o.scale += (d.goal.scale - o.scale) * k;
    o.y = d.planeY; this.scene.clamp(o);
  }

  onLost() {
    this.hover = -1; this.undoHold = this.redoHold = 0;
    if (this.state === 'dragging') { this.end(true); if (!this.lastWasMouse) { this.stats.losses++; this.on('lost'); } }
    // Only a hand can be "lost". A mouse that leaves the view simply stops hovering.
    if (this.lastWasMouse) { this.state = 'hover'; return; }
    if (this.everPresent && this.state !== 'lost' && this.state !== 'idle') { this.state = 'lost'; this.lockout = TUNE.reacquire; }
    else if (!this.everPresent) this.state = 'idle';
  }

  /** A short label for the coach bar. */
  hint() {
    switch (this.state) {
      case 'lost': return { icon: 'hand', text: 'Tracking lost. Relax your hand to continue' };
      case 'dragging': return this.draggingCamera
        ? { icon: 'drag', text: this.scaling ? 'Zooming the view' : 'Orbiting the view' }
        : { icon: this.scaling ? 'pinch' : 'drag', text: this.scaling ? 'Resizing with two hands' : 'Moving. Twist your wrist to rotate, make a fist to cancel' };
      case 'selected': return { icon: 'pinch', text: 'Selected. Pinch it to move it' };
      case 'released': return { icon: 'hand', text: 'Dropped' };
      default: return this.hover >= 0 ? { icon: 'pinch', text: 'Pinch to grab' } : { icon: 'pointer', text: 'Move over a shape, then pinch' };
    }
  }
}
