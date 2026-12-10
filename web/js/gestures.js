// Gesture engine: landmarks in, stable interaction signals out. Pure logic (no DOM), unit-tested with node.
// Ported from vision_engine/ (Python) so the web app behaves like the desktop one.

export const GESTURES = ['NONE', 'OPEN_PALM', 'PINCH', 'FIST', 'POINT', 'VICTORY', 'THUMBS_UP'];

const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
export const wrapAngle = (a) => ((((a + Math.PI) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) - Math.PI;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

const WRIST = 0, THUMB_IP = 3, THUMB_TIP = 4, INDEX_MCP = 5, INDEX_TIP = 8, MIDDLE_MCP = 9, PINKY_MCP = 17;
const FINGERS = { index: [8, 6], middle: [12, 10], ring: [16, 14], pinky: [20, 18] };

/** Adaptive low-pass filter: smooth when slow, responsive when fast (Casiez et al., CHI 2012). */
export class OneEuro {
  constructor(minCutoff = 1.4, beta = 6, dCutoff = 1) {
    Object.assign(this, { minCutoff, beta, dCutoff });
    this.reset();
  }
  reset() { this.x = null; this.dx = 0; this.t = 0; }
  static alpha(cutoff, dt) { const tau = 1 / (2 * Math.PI * cutoff); return 1 / (1 + tau / dt); }
  filter(x, t) {
    if (!Number.isFinite(x)) return this.x ?? 0;
    if (this.x === null) { this.x = x; this.t = t; return x; }
    const dt = t - this.t;
    if (dt <= 0) return this.x;
    this.dx += OneEuro.alpha(this.dCutoff, dt) * ((x - this.x) / dt - this.dx);
    this.x += OneEuro.alpha(this.minCutoff + this.beta * Math.abs(this.dx), dt) * (x - this.x);
    this.t = t;
    return this.x;
  }
}

/** One-euro filter for angles: unwraps first so +179 to -179 degrees is a small step. */
export class AngleFilter {
  constructor(minCutoff = 1.2, beta = 0.6) { this.f = new OneEuro(minCutoff, beta); this.reset(); }
  reset() { this.f.reset(); this.last = null; }
  filter(a, t) {
    this.last = this.last === null ? a : this.last + wrapAngle(a - this.last);
    return this.f.filter(this.last, t);
  }
}

/** Plain moving average over the last N frames (the simple smoothing option; steadier but laggier than the one-euro filter). */
export class MovingAverage {
  constructor(window = 5) { this.window = Math.max(1, Math.round(window)); this.buf = []; }
  reset() { this.buf = []; }
  filter(x) {
    if (!Number.isFinite(x)) return this.buf.length ? this.buf.reduce((a, b) => a + b, 0) / this.buf.length : 0;
    this.buf.push(x);
    while (this.buf.length > this.window) this.buf.shift();
    return this.buf.reduce((a, b) => a + b, 0) / this.buf.length;
  }
}

/** Holds the output until the input leaves a small circle. */
export class DeadZone {
  constructor(radius = 0.0015) { this.radius = radius; this.p = null; }
  reset() { this.p = null; }
  filter(x, y) {
    if (!this.p) { this.p = [x, y]; return this.p; }
    const dx = x - this.p[0], dy = y - this.p[1], d = Math.hypot(dx, dy);
    if (d > this.radius) { const k = (d - this.radius) / d; this.p = [this.p[0] + dx * k, this.p[1] + dy * k]; }
    return this.p;
  }
}

/** Reports a new gesture only after it has been seen several frames in a row; releasing a pinch is quicker. */
export class Stabilizer {
  constructor(frames = 2, releaseFrames = 1) { Object.assign(this, { frames, releaseFrames }); this.reset(); }
  reset() { this.current = 'NONE'; this.candidate = 'NONE'; this.count = 0; }
  update(g) {
    if (g === this.current) { this.candidate = g; this.count = 0; return this.current; }
    if (g !== this.candidate) { this.candidate = g; this.count = 0; }
    this.count += 1;
    const need = this.current === 'PINCH' ? this.releaseFrames : this.frames;
    if (this.count >= need) { this.current = g; this.count = 0; }
    return this.current;
  }
}

export class Profile {
  constructor(o = {}) {
    Object.assign(this, { left: 0.18, right: 0.82, top: 0.2, bottom: 0.85, pinchEnter: 0.28, pinchExit: 0.42, neutralRoll: 0, smoothing: 0.35, filter: 'oneeuro', window: 5 }, o);
    if (!(this.pinchEnter > 0 && this.pinchEnter < this.pinchExit)) { this.pinchEnter = 0.28; this.pinchExit = 0.42; }
    if (!['oneeuro', 'average'].includes(this.filter)) this.filter = 'oneeuro';
  }
  mapPoint(x, y) {
    return [clamp((x - this.left) / Math.max(this.right - this.left, 1e-3), 0, 1), clamp((y - this.top) / Math.max(this.bottom - this.top, 1e-3), 0, 1)];
  }
  get minCutoff() { return 7 - 6 * clamp(this.smoothing, 0, 1); }
}

/** points: 21 [x, y] pairs (already mirrored, 0..1). aspect = width / height. */
/**
 * How far the palm has turned about the forearm, like turning a key. In the image this barely moves the
 * hand, so it is read from the metric 3D landmarks: the knuckle line (index to pinky) swings in the
 * x-z plane. Folded to +-90 degrees, which also makes it the same for either hand.
 */
export function palmTurn(world) {
  if (!world || world.length < 18) return 0;
  const dx = world[17][0] - world[5][0], dz = world[17][2] - world[5][2];
  if (Math.hypot(dx, dz) < 1e-4) return 0;
  return Math.atan2(dz * Math.sign(dx || 1), Math.abs(dx));
}

export function extractFeatures(points, aspect = 4 / 3, th = { enter: 0.28, exit: 0.42 }, world = null) {
  const p = points.map(([x, y]) => [x * aspect, y]);
  const palm = Math.max(dist(p[WRIST], p[MIDDLE_MCP]), 1.2 * dist(p[INDEX_MCP], p[PINKY_MCP]), 1e-6);
  const extended = {};
  for (const [name, [tip, pip]] of Object.entries(FINGERS)) extended[name] = dist(p[tip], p[WRIST]) > 1.12 * dist(p[pip], p[WRIST]);
  extended.thumb = dist(p[THUMB_TIP], p[PINKY_MCP]) > 1.1 * dist(p[THUMB_IP], p[PINKY_MCP]) && dist(p[THUMB_TIP], p[INDEX_MCP]) > 0.45 * palm;
  const ratio = dist(p[THUMB_TIP], p[INDEX_TIP]) / palm;
  const strength = clamp((2 * th.exit - ratio) / (2 * th.exit - th.enter), 0, 1);
  const knuckles = [5, 9, 13, 17].map((i) => points[i]);
  const kx = knuckles.reduce((s, q) => s + q[0], 0) / 4, ky = knuckles.reduce((s, q) => s + q[1], 0) / 4;
  // The cursor leans on the wrist, which barely moves when the hand twists.
  const x = 0.6 * points[WRIST][0] + 0.4 * kx, y = 0.6 * points[WRIST][1] + 0.4 * ky;
  return {
    x, y, palm, pinchRatio: ratio, pinchStrength: strength, extended,
    roll: Math.atan2(p[MIDDLE_MCP][0] - p[WRIST][0], -(p[MIDDLE_MCP][1] - p[WRIST][1])) + palmTurn(world),
    indexReach: dist(p[INDEX_TIP], p[WRIST]) / palm,
  };
}

export class GestureClassifier {
  constructor(th = { enter: 0.28, exit: 0.42 }) { this.th = th; this.pinching = false; }
  reset() { this.pinching = false; }
  classify(f) {
    const e = f.extended;
    const count = ['index', 'middle', 'ring', 'pinky'].filter((n) => e[n]).length;
    const limit = this.pinching ? this.th.exit : this.th.enter;
    const othersOpen = e.middle || e.ring || e.pinky;
    const folded = count === 0 && f.indexReach < 0.95;
    if (f.pinchRatio < limit && !folded && (this.pinching || othersOpen)) { this.pinching = true; return 'PINCH'; }
    this.pinching = false;
    if (count === 0) return e.thumb ? 'THUMBS_UP' : 'FIST';
    if (count === 4) return 'OPEN_PALM';
    if (e.index && count === 1) return 'POINT';
    if (e.index && e.middle && count === 2) return 'VICTORY';
    return 'NONE';
  }
}

const MAX_JUMP = 0.28, REACQUIRE = 0.35;

class Slot {
  constructor(profile) {
    this.profile = profile;
    this.cls = new GestureClassifier();
    this.stab = new Stabilizer();
    this.dead = new DeadZone();
    this.fx = new OneEuro(1.4, 20); this.fy = new OneEuro(1.4, 20);
    this.ax = new MovingAverage(profile.window); this.ay = new MovingAverage(profile.window);
    this.froll = new AngleFilter(); this.fpalm = new OneEuro(1, 1);
    this.apply(profile);
    this.clear();
  }
  apply(profile) {
    this.profile = profile;
    this.cls.th = { enter: profile.pinchEnter, exit: profile.pinchExit };
    this.fx.minCutoff = this.fy.minCutoff = profile.minCutoff;
    const w = Math.max(1, Math.round(profile.window || 5));
    if (this.ax.window !== w) { this.ax = new MovingAverage(w); this.ay = new MovingAverage(w); }
  }
  clear() {
    for (const f of [this.cls, this.stab, this.dead, this.fx, this.fy, this.ax, this.ay, this.froll, this.fpalm]) f.reset();
    Object.assign(this, { lastXY: null, lastSeen: -Infinity, hand: null, feat: null, gesture: 'NONE', x: 0.5, y: 0.5, roll: 0, palm: 0 });
  }
  feed(hand, f, t) {
    this.hand = hand; this.feat = f;
    this.gesture = this.stab.update(this.cls.classify(f));
    const [u, v] = this.profile.mapPoint(f.x, f.y);
    const avg = this.profile.filter === 'average';
    [this.x, this.y] = this.dead.filter(avg ? this.ax.filter(u) : this.fx.filter(u, t), avg ? this.ay.filter(v) : this.fy.filter(v, t));
    this.roll = this.froll.filter(wrapAngle(f.roll - this.profile.neutralRoll), t);
    this.palm = this.fpalm.filter(f.palm, t);
    this.lastXY = [f.x, f.y]; this.lastSeen = t;
  }
  miss(t) {
    this.hand = this.feat = null; this.gesture = 'NONE';
    if (this.lastXY && t - this.lastSeen > REACQUIRE) this.clear();
  }
}

export class GesturePipeline {
  constructor(profile = new Profile()) { this.profile = profile; this.slots = [new Slot(profile), new Slot(profile)]; }
  setProfile(p) { this.profile = p; this.slots.forEach((s) => { s.apply(p); s.clear(); }); }
  refresh() { this.slots.forEach((s) => s.apply(this.profile)); }

  /** hands: [{ points: [[x, y] x21], score }]; t in seconds; mirror flips x (selfie view). */
  process(hands, t, aspect = 4 / 3, mirror = true) {
    hands = hands.slice(0, 2).map((h) => ({ ...h, points: mirror ? h.points.map(([x, y]) => [1 - x, y]) : h.points, world: h.world && mirror ? h.world.map(([x, y, z]) => [-x, y, z]) : h.world }));
    const feats = hands.map((h) => extractFeatures(h.points, aspect, { enter: this.profile.pinchEnter, exit: this.profile.pinchExit }, h.world));
    const pairs = [];
    this.slots.forEach((s, si) => { if (s.lastXY) feats.forEach((f, hi) => { const d = Math.hypot(f.x - s.lastXY[0], f.y - s.lastXY[1]); if (d < MAX_JUMP) pairs.push([d, si, hi]); }); });
    pairs.sort((a, b) => a[0] - b[0]);
    const free = hands.map((_, i) => i), used = new Map();
    for (const [, si, hi] of pairs) if (!used.has(si) && free.includes(hi)) { used.set(si, hi); free.splice(free.indexOf(hi), 1); }
    this.slots.forEach((s, si) => {
      if (used.has(si) || !free.length) return;
      if (!s.lastXY || t - s.lastSeen > REACQUIRE) { s.clear(); used.set(si, free.shift()); }
    });
    this.slots.forEach((s, si) => (used.has(si) ? s.feed(hands[used.get(si)], feats[used.get(si)], t) : s.miss(t)));
    if (!this.slots[0].lastXY && this.slots[1].lastXY) this.slots.reverse();

    const [main, other] = this.slots;
    const found = !!main.hand, both = found && !!other.hand;
    const out = {
      handDetected: found, gesture: found ? main.gesture : 'NONE', x: main.x, y: main.y,
      pinch: found && main.gesture === 'PINCH', pinchStrength: found ? main.feat.pinchStrength : 0,
      rotation: main.roll / Math.PI, handScale: main.palm, confidence: found ? (main.hand.score ?? 1) : 0,
      twoHandDistance: null, secondPinch: both && other.gesture === 'PINCH',
      landmarks: [main, other].filter((s) => s.hand).map((s) => s.hand.points),
      raw: found ? main.lastXY : null,  // unmapped cursor position, used by calibration
      rawRoll: found ? main.feat.roll : null,  // wrist angle before the neutral pose is subtracted, used by calibration
    };
    if (both) out.twoHandDistance = Math.hypot((main.lastXY[0] - other.lastXY[0]) * aspect, main.lastXY[1] - other.lastXY[1]) / aspect;
    return out;
  }
}
