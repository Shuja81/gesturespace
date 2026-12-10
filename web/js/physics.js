// Modular 3D Physics Engine: fixed-timestep rigid-body dynamics, SAT/clipped OBB manifolds,
// soft-body viscoelastic deformation & squeezing, physical grab constraints, and debug telemetry.
// Pure ES module (no DOM or Three.js) so it is fully unit-tested in Node 20+.

import { HALF, BOUNDS } from './model.js';
import { clampRigidity, mapRigidityToPhysics } from './rigidity.js';

export const FIXED_DT = 1 / 120;
export const MAX_SUBSTEPS = 6;
export const DEFAULT_GRAVITY = -9.81;

/** Named materials: one choice sets rigidity, friction, bounciness, elasticity and density together. */
export const MATERIAL_PRESETS = Object.freeze({
  steel:  { label: 'Steel',  rigidity: 100, friction: 0.45, restitution: 0.25, elasticity: 0.5,  density: 4.0 },
  wood:   { label: 'Wood',   rigidity: 95,  friction: 0.55, restitution: 0.30, elasticity: 0.5,  density: 0.7 },
  ice:    { label: 'Ice',    rigidity: 100, friction: 0.05, restitution: 0.15, elasticity: 0.5,  density: 0.9 },
  rubber: { label: 'Rubber ball', rigidity: 70, friction: 1.1, restitution: 0.85, elasticity: 0.9, density: 1.1 },
  foam:   { label: 'Foam',   rigidity: 12,  friction: 0.8,  restitution: 0.05, elasticity: 0.7,  density: 0.15 },
  jelly:  { label: 'Jelly',  rigidity: 8,   friction: 0.6,  restitution: 0.30, elasticity: 0.95, density: 0.9 },
  clay:   { label: 'Clay',   rigidity: 15,  friction: 0.9,  restitution: 0.0,  elasticity: 0.05, density: 1.6 },
});

// ---------------------------------------------------------------- vector & quaternion math
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const v3 = (x = 0, y = 0, z = 0) => [x, y, z];
const vAdd = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const vSub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const vScale = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const vDot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const vCross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const vLenSq = (a) => a[0] * a[0] + a[1] * a[1] + a[2] * a[2];
const vLen = (a) => Math.sqrt(vLenSq(a));
const vNorm = (a) => { const l = vLen(a); return l > 1e-9 ? [a[0] / l, a[1] / l, a[2] / l] : [0, 1, 0]; };

export function qIdentity() { return [0, 0, 0, 1]; }
export function qNormalize(q) {
  const l = Math.hypot(q[0], q[1], q[2], q[3]);
  return l > 1e-9 ? [q[0] / l, q[1] / l, q[2] / l, q[3] / l] : [0, 0, 0, 1];
}
export function qMul(a, b) {
  const [ax, ay, az, aw] = a, [bx, by, bz, bw] = b;
  return [
    aw * bx + ax * bw + ay * bz - az * by,
    aw * by - ax * bz + ay * bw + az * bx,
    aw * bz + ax * by - ay * bx + az * bw,
    aw * bw - ax * bx - ay * by - az * bz,
  ];
}
export function qConjugate(q) { return [-q[0], -q[1], -q[2], q[3]]; }
export function qRotateVec(q, v) {
  const [qx, qy, qz, qw] = q, [vx, vy, vz] = v;
  const tx = 2 * (qy * vz - qz * vy);
  const ty = 2 * (qz * vx - qx * vz);
  const tz = 2 * (qx * vy - qy * vx);
  return [
    vx + qw * tx + (qy * tz - qz * ty),
    vy + qw * ty + (qz * tx - qx * tz),
    vz + qw * tz + (qx * ty - qy * tx),
  ];
}
/** Matches Scene rotation order Ry(yaw) * Rx(pitch) * Rz(roll). */
export function qFromEuler(yaw = 0, pitch = 0, roll = 0) {
  const cy = Math.cos(yaw * 0.5), sy = Math.sin(yaw * 0.5);
  const cx = Math.cos(pitch * 0.5), sx = Math.sin(pitch * 0.5);
  const cz = Math.cos(roll * 0.5), sz = Math.sin(roll * 0.5);
  const qy = [0, sy, 0, cy], qx = [sx, 0, 0, cx], qz = [0, 0, sz, cz];
  return qNormalize(qMul(qy, qMul(qx, qz)));
}
/** Inverse of qFromEuler: yaw, pitch and roll for the order Ry * Rx * Rz. */
export function qToEuler(q) {
  const ax = qToAxes(q), R = (i, j) => ax[j][i];
  const pitch = Math.asin(Math.max(-1, Math.min(1, -R(1, 2))));
  if (Math.abs(R(1, 2)) > 0.9999) return [Math.atan2(-R(2, 0), R(0, 0)), pitch, 0];  // looking straight up or down
  return [Math.atan2(R(0, 2), R(2, 2)), pitch, Math.atan2(R(1, 0), R(1, 1))];
}
export function qToAxes(q) {
  return [qRotateVec(q, [1, 0, 0]), qRotateVec(q, [0, 1, 0]), qRotateVec(q, [0, 0, 1])];
}
export function qIntegrate(q, w, dt) {
  const halfDt = 0.5 * dt;
  const dq = [w[0] * halfDt, w[1] * halfDt, w[2] * halfDt, 0];
  const prod = qMul(dq, q);
  return qNormalize([q[0] + prod[0], q[1] + prod[1], q[2] + prod[2], q[3] + prod[3]]);
}

function basisFromNormal(n) {
  const t1 = Math.abs(n[0]) < 0.7 ? vNorm(vCross([1, 0, 0], n)) : vNorm(vCross([0, 0, 1], n));
  const t2 = vCross(n, t1);
  return [t1, t2];
}

// ---------------------------------------------------------------- PhysicsBody
export class PhysicsBody {
  constructor(opts = {}) {
    this.id = opts.id;
    this.shape = opts.shape || 'cube';
    this.isStatic = !!opts.isStatic;
    this.isSensor = !!opts.isSensor;
    this.collisionGroup = opts.collisionGroup ?? 1;
    this.collisionMask = opts.collisionMask ?? 0xffff;

    const baseHalf = opts.half ? [...opts.half] : [...(HALF[this.shape] || HALF.cube)];
    this.baseHalf = baseHalf;
    this.scale = opts.scale ?? 1;
    this.sx = opts.sx ?? 1;
    this.sy = opts.sy ?? 1;
    this.sz = opts.sz ?? 1;

    this.p = opts.p ? [...opts.p] : [opts.x ?? 0, opts.y ?? 1, opts.z ?? 0];
    this.prevP = [...this.p];
    this.q = opts.q ? qNormalize(opts.q) : qFromEuler(opts.yaw ?? 0, opts.pitch ?? 0, opts.roll ?? 0);
    this.prevQ = [...this.q];
    this.v = opts.v ? [...opts.v] : [0, 0, 0];
    this.w = opts.w ? [...opts.w] : [0, 0, 0];

    this.mass = this.isStatic ? 0 : Math.max(0.1, opts.mass ?? this.defaultMass());
    this.invMass = this.isStatic ? 0 : 1 / this.mass;

    this.rigidity = clampRigidity(opts.rigidity ?? (this.isStatic ? 100 : 85));
    this.rigidityLocked = !!opts.rigidityLocked;
    // Optional overrides of what rigidity would imply. null means "follow rigidity".
    this.overrides = { friction: opts.friction ?? null, restitution: opts.restitution ?? null, elasticity: opts.elasticity ?? null };
    this.refreshMaterial();

    // Deformation state: strainScale multiplies rest half-extents smoothly under load/squeeze.
    this.strainScale = [1, 1, 1];
    this.strainVel = [0, 0, 0];
    this.localStress = [0, 0, 0];    // accumulated compressive stress per local axis this substep
    this.grabPullLocal = [0, 0, 0];  // visual stretch vector toward hand grab
    this.deformAmount = 0;

    this.sleeping = false;
    this.sleepTimer = 0;
    this.grounded = false;
    this.supportedBy = new Set();
    this.contacts = [];              // debug contact info populated each step
    this.aabbMin = [0, 0, 0];
    this.aabbMax = [0, 0, 0];

    this.updateGeometry();
  }

  defaultMass() {
    const h = this.restHalf();
    const vol = Math.max(0.2, 8 * h[0] * h[1] * h[2]);
    return Number((vol * 0.75).toFixed(2));
  }

  restHalf() {
    return [
      Math.max(0.08, this.baseHalf[0] * this.scale * Math.abs(this.sx)),
      Math.max(0.08, this.baseHalf[1] * this.scale * Math.abs(this.sy)),
      Math.max(0.08, this.baseHalf[2] * this.scale * Math.abs(this.sz)),
    ];
  }

  setRigidity(r) {
    const clamped = clampRigidity(r, this.rigidity);
    if (Math.abs(clamped - this.rigidity) > 1e-4) this.wake();
    this.rigidity = clamped;
    this.refreshMaterial();
  }

  /** Rigidity sets the defaults; friction, bounciness and elasticity may then be set independently. */
  refreshMaterial() {
    const m = mapRigidityToPhysics(this.rigidity), o = this.overrides;
    if (o.friction !== null) m.friction = clamp(o.friction, 0, 1.5);
    if (o.restitution !== null) m.restitution = clamp(o.restitution, 0, 0.95);
    if (o.elasticity !== null) {
      // Elasticity is how fast and how fully a deformed body springs back: low is putty, high is rubber.
      const e = clamp(o.elasticity, 0, 1);
      m.recoveryRate = 1 + 13 * e;
      m.damping = 0.9 - 0.7 * e;
    }
    this.material = m;
  }

  /** Set one override (or null to follow rigidity again). Returns true when something changed. */
  setOverride(key, value) {
    if (!(key in this.overrides)) return false;
    const v = value === null || value === undefined || !Number.isFinite(+value) ? null : +value;
    if (this.overrides[key] === v) return false;
    this.overrides[key] = v; this.refreshMaterial(); this.wake();
    return true;
  }

  /** Volume of the undeformed box, so density and mass are tied together. */
  get volume() { const h = this.restHalf(); return 8 * h[0] * h[1] * h[2]; }
  get density() { return this.isStatic ? Infinity : this.mass / Math.max(this.volume, 1e-6); }
  setDensity(d) { if (!this.isStatic) this.setMass(d * this.volume); }

  setMass(m) {
    if (this.isStatic) return;
    this.mass = clamp(Number(m) || 1, 0.1, 100);
    this.invMass = 1 / this.mass;
    this.updateInertia();
    this.wake();
  }

  updateGeometry() {
    const rh = this.restHalf();
    this.half = [
      Math.max(0.06, rh[0] * this.strainScale[0]),
      Math.max(0.06, rh[1] * this.strainScale[1]),
      Math.max(0.06, rh[2] * this.strainScale[2]),
    ];
    this.updateInertia();
    this.updateAABB();
  }

  updateInertia() {
    if (this.isStatic || this.invMass === 0) { this.invInertiaLocal = [0, 0, 0]; return; }
    const [hx, hy, hz] = this.half;
    const m = this.mass;
    let ix, iy, iz;
    if (this.shape === 'sphere') {
      const r = Math.max(hx, hy, hz);
      const i = (2 / 5) * m * r * r;
      ix = iy = iz = i;
    } else {
      ix = (1 / 3) * m * (hy * hy + hz * hz);
      iy = (1 / 3) * m * (hx * hx + hz * hz);
      iz = (1 / 3) * m * (hx * hx + hy * hy);
    }
    this.invInertiaLocal = [1 / Math.max(ix, 1e-4), 1 / Math.max(iy, 1e-4), 1 / Math.max(iz, 1e-4)];
  }

  invInertiaWorldVec(rCrossN) {
    if (this.isStatic) return [0, 0, 0];
    const local = qRotateVec(qConjugate(this.q), rCrossN);
    const scaled = [local[0] * this.invInertiaLocal[0], local[1] * this.invInertiaLocal[1], local[2] * this.invInertiaLocal[2]];
    return qRotateVec(this.q, scaled);
  }

  updateAABB() {
    const axes = qToAxes(this.q);
    const [hx, hy, hz] = this.half;
    const ex = Math.abs(axes[0][0]) * hx + Math.abs(axes[1][0]) * hy + Math.abs(axes[2][0]) * hz;
    const ey = Math.abs(axes[0][1]) * hx + Math.abs(axes[1][1]) * hy + Math.abs(axes[2][1]) * hz;
    const ez = Math.abs(axes[0][2]) * hx + Math.abs(axes[1][2]) * hy + Math.abs(axes[2][2]) * hz;
    this.aabbMin = [this.p[0] - ex, this.p[1] - ey, this.p[2] - ez];
    this.aabbMax = [this.p[0] + ex, this.p[1] + ey, this.p[2] + ez];
  }

  wake() { this.sleeping = false; this.sleepTimer = 0; }

  /** Interpolated pose for rendering between fixed physics steps. */
  interpolatedPose(alpha = 1) {
    const t = clamp(alpha, 0, 1);
    const p = [
      this.prevP[0] + (this.p[0] - this.prevP[0]) * t,
      this.prevP[1] + (this.p[1] - this.prevP[1]) * t,
      this.prevP[2] + (this.p[2] - this.prevP[2]) * t,
    ];
    let q1 = this.prevQ, q2 = this.q;
    let d = q1[0] * q2[0] + q1[1] * q2[1] + q1[2] * q2[2] + q1[3] * q2[3];
    if (d < 0) q2 = [-q2[0], -q2[1], -q2[2], -q2[3]];
    const q = qNormalize([
      q1[0] + (q2[0] - q1[0]) * t,
      q1[1] + (q2[1] - q1[1]) * t,
      q1[2] + (q2[2] - q1[2]) * t,
      q1[3] + (q2[3] - q1[3]) * t,
    ]);
    return { p, q };
  }
}

// ---------------------------------------------------------------- CollisionManager
function aabbOverlap(a, b) {
  return a.aabbMin[0] <= b.aabbMax[0] && a.aabbMax[0] >= b.aabbMin[0]
      && a.aabbMin[1] <= b.aabbMax[1] && a.aabbMax[1] >= b.aabbMin[1]
      && a.aabbMin[2] <= b.aabbMax[2] && a.aabbMax[2] >= b.aabbMin[2];
}

function getBoxCorners(b) {
  const axes = qToAxes(b.q);
  const [hx, hy, hz] = b.half;
  const out = [];
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) {
    out.push([
      b.p[0] + axes[0][0] * hx * sx + axes[1][0] * hy * sy + axes[2][0] * hz * sz,
      b.p[1] + axes[0][1] * hx * sx + axes[1][1] * hy * sy + axes[2][1] * hz * sz,
      b.p[2] + axes[0][2] * hx * sx + axes[1][2] * hy * sy + axes[2][2] * hz * sz,
    ]);
  }
  return out;
}

/** Local support vertices for floor/plane contacts so cylinders, cones, pyramids and tori settle naturally. */
function getFloorSupportPoints(b) {
  const [hx, hy, hz] = b.half;
  if (b.shape === 'sphere') {
    const r = Math.max(hx, hy, hz);
    return [[b.p[0], b.p[1] - r, b.p[2]]];
  }
  const axes = qToAxes(b.q);
  const toWorld = (lx, ly, lz) => [
    b.p[0] + axes[0][0] * lx + axes[1][0] * ly + axes[2][0] * lz,
    b.p[1] + axes[0][1] * lx + axes[1][1] * ly + axes[2][1] * lz,
    b.p[2] + axes[0][2] * lx + axes[1][2] * ly + axes[2][2] * lz,
  ];
  if (b.shape === 'cylinder' || b.shape === 'torus') {
    const pts = [];
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4, ca = Math.cos(a), sa = Math.sin(a);
      pts.push(toWorld(ca * hx, -hy, sa * hz));
      pts.push(toWorld(ca * hx, hy, sa * hz));
    }
    return pts;
  }
  if (b.shape === 'cone') {
    const pts = [toWorld(0, hy, 0)];
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4;
      pts.push(toWorld(Math.cos(a) * hx, -hy, Math.sin(a) * hz));
    }
    return pts;
  }
  if (b.shape === 'pyramid') {
    return [
      toWorld(0, hy, 0),
      toWorld(-hx, -hy, -hz), toWorld(hx, -hy, -hz),
      toWorld(hx, -hy, hz), toWorld(-hx, -hy, hz),
    ];
  }
  return getBoxCorners(b);
}

/** Sutherland-Hodgman clip of a polygon against a plane (p - origin)·normal >= 0. */
function clipPolygonPlane(poly, origin, normal) {
  if (!poly.length) return [];
  const out = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    const da = vDot(vSub(a, origin), normal), db = vDot(vSub(b, origin), normal);
    if (da >= 0) out.push(a);
    if ((da >= 0) !== (db >= 0)) {
      const t = da / (da - db);
      out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]);
    }
  }
  return out;
}

function getBoxFaceVerts(body, axes, half, axisIdx, sign) {
  const i1 = (axisIdx + 1) % 3, i2 = (axisIdx + 2) % 3;
  const center = vAdd(body.p, vScale(axes[axisIdx], sign * half[axisIdx]));
  const u = vScale(axes[i1], half[i1]), v = vScale(axes[i2], half[i2]);
  return [
    vAdd(center, vAdd(u, v)),
    vAdd(center, vSub(u, v)),
    vSub(center, vAdd(u, v)),
    vSub(center, vSub(u, v)),
  ];
}

/** SAT + clipped contact manifold between two OBBs. Normal points from A to B. */
function collideOBB(a, b) {
  const axesA = qToAxes(a.q), axesB = qToAxes(b.q);
  const ha = a.half, hb = b.half;
  const d = vSub(b.p, a.p);

  let minPen = Infinity, bestAxis = null, bestType = -1; // 0..2 faceA, 3..5 faceB, 6+ edge-edge
  const testAxis = (axis, type, bias = 1.0) => {
    const lenSq = vLenSq(axis);
    if (lenSq < 1e-8) return true;
    const n = vScale(axis, 1 / Math.sqrt(lenSq));
    const ra = ha[0] * Math.abs(vDot(axesA[0], n)) + ha[1] * Math.abs(vDot(axesA[1], n)) + ha[2] * Math.abs(vDot(axesA[2], n));
    const rb = hb[0] * Math.abs(vDot(axesB[0], n)) + hb[1] * Math.abs(vDot(axesB[1], n)) + hb[2] * Math.abs(vDot(axesB[2], n));
    const dist = Math.abs(vDot(d, n));
    const pen = ra + rb - dist;
    if (pen <= 0) return false;
    // Prefer face axes slightly over edge-edge axes for stable stacking.
    if (pen * bias < minPen) {
      minPen = pen * bias;
      bestAxis = vDot(d, n) >= 0 ? n : vScale(n, -1);
      bestType = type;
      bestAxis._rawPen = pen;
    }
    return true;
  };

  for (let i = 0; i < 3; i++) if (!testAxis(axesA[i], i, 1.0)) return [];
  for (let i = 0; i < 3; i++) if (!testAxis(axesB[i], 3 + i, 1.0)) return [];
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
    if (!testAxis(vCross(axesA[i], axesB[j]), 6 + i * 3 + j, 1.06)) return [];
  }
  if (!bestAxis) return [];
  const rawPen = bestAxis._rawPen;

  if (bestType >= 6) {
    // Edge-edge contact: approximate midpoint weighted by half-extents along normal.
    const pa = vAdd(a.p, vScale(bestAxis, 0.5 * (ha[0] * Math.abs(vDot(axesA[0], bestAxis)) + ha[1] * Math.abs(vDot(axesA[1], bestAxis)) + ha[2] * Math.abs(vDot(axesA[2], bestAxis)))));
    return [{ point: pa, normal: bestAxis, depth: rawPen }];
  }

  // Face-face manifold clipping
  const refIsA = bestType < 3;
  const refBody = refIsA ? a : b, incBody = refIsA ? b : a;
  const refAxes = refIsA ? axesA : axesB, incAxes = refIsA ? axesB : axesA;
  const refHalf = refIsA ? ha : hb, incHalf = refIsA ? hb : ha;
  const refIdx = refIsA ? bestType : bestType - 3;
  const refNormal = refIsA ? bestAxis : vScale(bestAxis, -1); // points out of ref toward inc
  const refSign = vDot(refNormal, refAxes[refIdx]) >= 0 ? 1 : -1;

  // Find incident face whose normal is most anti-parallel to refNormal
  let incIdx = 0, incSign = 1, minDot = Infinity;
  for (let i = 0; i < 3; i++) {
    const dt = vDot(incAxes[i], refNormal);
    if (dt < minDot) { minDot = dt; incIdx = i; incSign = 1; }
    if (-dt < minDot) { minDot = -dt; incIdx = i; incSign = -1; }
  }

  let poly = getBoxFaceVerts(incBody, incAxes, incHalf, incIdx, incSign);
  const refCenter = vAdd(refBody.p, vScale(refNormal, refHalf[refIdx]));
  const i1 = (refIdx + 1) % 3, i2 = (refIdx + 2) % 3;
  for (const s of [-1, 1]) {
    poly = clipPolygonPlane(poly, vAdd(refCenter, vScale(refAxes[i1], s * refHalf[i1])), vScale(refAxes[i1], -s));
    poly = clipPolygonPlane(poly, vAdd(refCenter, vScale(refAxes[i2], s * refHalf[i2])), vScale(refAxes[i2], -s));
  }

  const contacts = [];
  for (const pt of poly) {
    const depth = vDot(vSub(refCenter, pt), refNormal);
    if (depth >= -0.002) {
      contacts.push({ point: pt, normal: bestAxis, depth: Math.max(0, depth) });
    }
  }
  if (!contacts.length) {
    contacts.push({ point: vAdd(a.p, vScale(bestAxis, ha[refIsA ? refIdx : 1])), normal: bestAxis, depth: rawPen });
  }
  if (contacts.length <= 4) return contacts;
  // A turned box clipped against a face can leave up to eight points. Keep four that are spread as far apart as
  // possible, one toward each diagonal of the face; dropping an arbitrary four makes the support lopsided and the box creeps and tips.
  const u = refAxes[i1], v = refAxes[i2];
  const picks = new Set();
  for (const [su, sv] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
    let best = -1, bestDot = -Infinity;
    contacts.forEach((c, idx) => { const d = su * vDot(c.point, u) + sv * vDot(c.point, v); if (d > bestDot) { bestDot = d; best = idx; } });
    picks.add(best);
  }
  return [...picks].map((i) => contacts[i]);
}

function collideSphereSphere(a, b) {
  const ra = Math.max(...a.half), rb = Math.max(...b.half);
  const d = vSub(b.p, a.p);
  const distSq = vLenSq(d);
  const rSum = ra + rb;
  if (distSq >= rSum * rSum) return [];
  const dist = Math.sqrt(distSq);
  const n = dist > 1e-7 ? vScale(d, 1 / dist) : [0, 1, 0];
  const depth = rSum - dist;
  return [{ point: vAdd(a.p, vScale(n, ra - depth * 0.5)), normal: n, depth }];
}

function collideSphereOBB(sphere, box, sphereIsA) {
  const r = Math.max(...sphere.half);
  const axes = qToAxes(box.q);
  const d = vSub(sphere.p, box.p);
  const local = [vDot(d, axes[0]), vDot(d, axes[1]), vDot(d, axes[2])];
  const clamped = [
    clamp(local[0], -box.half[0], box.half[0]),
    clamp(local[1], -box.half[1], box.half[1]),
    clamp(local[2], -box.half[2], box.half[2]),
  ];
  const closest = vAdd(box.p, vAdd(vScale(axes[0], clamped[0]), vAdd(vScale(axes[1], clamped[1]), vScale(axes[2], clamped[2]))));
  const delta = vSub(sphere.p, closest);
  const distSq = vLenSq(delta);
  if (distSq > r * r) return [];

  let nOutOfBox, depth;
  if (distSq > 1e-8) {
    const dist = Math.sqrt(distSq);
    nOutOfBox = vScale(delta, 1 / dist);
    depth = r - dist;
  } else {
    // Sphere center inside box: push out along nearest face.
    let best = 0, minGap = Infinity;
    for (let i = 0; i < 3; i++) {
      const gap = box.half[i] - Math.abs(local[i]);
      if (gap < minGap) { minGap = gap; best = i; }
    }
    nOutOfBox = vScale(axes[best], local[best] >= 0 ? 1 : -1);
    depth = r + minGap;
  }
  const normal = sphereIsA ? vScale(nOutOfBox, -1) : nOutOfBox;
  return [{ point: closest, normal, depth }];
}

export function detectPairContacts(a, b) {
  if (a.isStatic && b.isStatic) return [];
  if (!(a.collisionMask & b.collisionGroup) || !(b.collisionMask & a.collisionGroup)) return [];
  if (!aabbOverlap(a, b)) return [];
  if (a.shape === 'sphere' && b.shape === 'sphere') return collideSphereSphere(a, b);
  if (a.shape === 'sphere') return collideSphereOBB(a, b, true);
  if (b.shape === 'sphere') return collideSphereOBB(b, a, false);
  return collideOBB(a, b);
}

// ---------------------------------------------------------------- ObjectGrabController
export class ObjectGrabController {
  constructor() {
    this.grabbedId = -1;
    this.targetPos = [0, 0, 0];
    this.targetYaw = 0;
    this.grabLocalOffset = [0, 0, 0];
    this.active = false;
  }

  begin(body, targetPos, targetYaw) {
    this.grabbedId = body.id;
    this.targetPos = [...(targetPos || body.p)];
    this.targetYaw = targetYaw ?? 0;
    this.active = true;
    body.wake();
  }

  updateTarget(targetPos, targetYaw) {
    if (targetPos) this.targetPos = [...targetPos];
    if (Number.isFinite(targetYaw)) this.targetYaw = targetYaw;
  }

  release(body) {
    if (body) {
      body.grabPullLocal = [0, 0, 0];
      // Damp excessive release fling so objects drop cleanly onto stacks
      body.v = [clamp(body.v[0], -5, 5), clamp(body.v[1], -5, 5), clamp(body.v[2], -5, 5)];
      body.w = [clamp(body.w[0], -4, 4), clamp(body.w[1], -4, 4), clamp(body.w[2], -4, 4)];
    }
    this.grabbedId = -1;
    this.active = false;
  }

  /** Apply physical spring-damper grab forces without teleporting rigid bodies through obstacles. */
  applyConstraint(body, dt) {
    if (!this.active || body.id !== this.grabbedId || body.isStatic) return;
    body.wake();
    const mat = body.material;
    const diff = vSub(this.targetPos, body.p);
    const dist = vLen(diff);

    // Physical spring-damper pull toward target hand coordinate
    const k = mat.grabStiffness;
    const c = mat.grabDamping;
    const acc = [
      diff[0] * k - body.v[0] * c,
      diff[1] * k - body.v[1] * c + 9.81 * 0.92, // counteract most gravity while held
      diff[2] * k - body.v[2] * c,
    ];
    // Cap acceleration so high-rigidity objects collide cleanly instead of tunneling
    const maxAcc = mat.rigidity >= 70 ? 110 : 75;
    const accLen = vLen(acc);
    const scale = accLen > maxAcc ? maxAcc / accLen : 1;
    body.v[0] += acc[0] * scale * dt;
    body.v[1] += acc[1] * scale * dt;
    body.v[2] += acc[2] * scale * dt;

    // Gentle rotational alignment to target yaw (and upright stabilization when grabbed)
    const axes = qToAxes(body.q);
    const curYaw = Math.atan2(axes[0][2], axes[0][0]) * -1;
    let dYaw = this.targetYaw - curYaw;
    while (dYaw > Math.PI) dYaw -= 2 * Math.PI;
    while (dYaw < -Math.PI) dYaw += 2 * Math.PI;

    // Righting torque keeps held shapes upright unless bumping obstacles
    const upErr = vCross(axes[1], [0, 1, 0]);
    body.w[0] += (upErr[0] * 32 - body.w[0] * 8) * dt;
    body.w[1] += (dYaw * 48 - body.w[1] * 10) * dt;
    body.w[2] += (upErr[2] * 32 - body.w[2] * 8) * dt;

    // Store local grab pull for soft-body visual stretch feedback
    if (mat.maxStrain > 0.01) {
      const pullWorld = dist > 0.01 ? vScale(diff, clamp(dist, 0, 1.2)) : [0, 0, 0];
      body.grabPullLocal = qRotateVec(qConjugate(body.q), pullWorld);
      // Active pinch grip mildly compresses lateral axes of soft bodies
      const squeeze = 0.9 * mat.squeezeFactor;
      if (squeeze > 0.05) {
        body.localStress[0] += squeeze;
        body.localStress[2] += squeeze;
      }
    } else {
      body.grabPullLocal = [0, 0, 0];
    }
  }
}

// ---------------------------------------------------------------- DeformationSystem
export class DeformationSystem {
  /** Update viscoelastic strainScale from compressive stresses & grab forces, preserving approximate volume. */
  static updateBody(body, dt) {
    if (body.isStatic) return;
    const mat = body.material;
    if (mat.maxStrain <= 0.001) {
      // Smoothly snap any residual deformation back to 1.0 when rigidity reaches rigid range
      let changed = false;
      for (let i = 0; i < 3; i++) {
        if (Math.abs(body.strainScale[i] - 1) > 1e-4) {
          body.strainScale[i] += (1 - body.strainScale[i]) * Math.min(1, 18 * dt);
          changed = true;
        } else body.strainScale[i] = 1;
        body.strainVel[i] = 0;
      }
      body.localStress = [0, 0, 0];
      body.grabPullLocal = [0, 0, 0];
      body.deformAmount = Math.max(Math.abs(body.strainScale[0] - 1), Math.abs(body.strainScale[1] - 1), Math.abs(body.strainScale[2] - 1));
      if (changed) body.updateGeometry();
      return;
    }

    // Target strain from accumulated contact stress + grab stretch
    const stressGain = 0.042 * (1 + 2.2 * mat.compliance);
    const target = [1, 1, 1];

    // Compressive stress along each local axis shrinks that axis and bulges orthogonal axes (Poisson ~ 0.35)
    for (let i = 0; i < 3; i++) {
      const s = clamp(body.localStress[i] * stressGain, 0, mat.maxStrain);
      const j1 = (i + 1) % 3, j2 = (i + 2) % 3;
      target[i] -= s;
      target[j1] += s * 0.36;
      target[j2] += s * 0.36;
    }

    // Grab stretch while pulled
    const gp = body.grabPullLocal;
    const pullMag = vLen(gp);
    if (pullMag > 0.02) {
      const stretch = clamp(pullMag * 0.25 * (1 - mat.deformationResistance * 0.65), 0, mat.maxStrain * 0.75);
      const dir = vScale(gp, 1 / pullMag);
      for (let i = 0; i < 3; i++) {
        const align = Math.abs(dir[i]);
        target[i] += align * stretch - (1 - align) * stretch * 0.28;
      }
    }

    const minS = 1 - mat.maxStrain;
    const maxS = 1 + mat.maxStrain * 0.65;
    for (let i = 0; i < 3; i++) {
      target[i] = clamp(target[i], minS, maxS);
      const err = target[i] - body.strainScale[i];
      // Faster compression under active stress, viscoelastic recovery toward rest
      const rate = body.localStress[i] > 0.01 ? mat.recoveryRate * 2.2 : mat.recoveryRate;
      body.strainScale[i] += err * (1 - Math.exp(-rate * dt));
    }

    body.localStress = [0, 0, 0];
    body.deformAmount = Math.max(Math.abs(body.strainScale[0] - 1), Math.abs(body.strainScale[1] - 1), Math.abs(body.strainScale[2] - 1));
    body.updateGeometry();
  }
}

// ---------------------------------------------------------------- PhysicsWorld
/** A body that is asleep is held in place like scenery until something wakes it. */
const movable = (x) => !!x && !x.isStatic && !x.sleeping;
const effInvMass = (x) => (movable(x) ? x.invMass : 0);

export class PhysicsWorld {
  constructor(opts = {}) {
    this.gravity = opts.gravity ?? DEFAULT_GRAVITY;
    this.bounds = opts.bounds ? { ...opts.bounds } : { x: BOUNDS.x + 0.7, z: BOUNDS.z + 0.7, top: 14 };
    this.bodies = new Map();
    this.grab = new ObjectGrabController();
    this.accumulator = 0;
    this.alpha = 1;
    this.stepCount = 0;
    this.lastContacts = []; // for PhysicsDebugRenderer
    this.paused = false;
    this.timeScale = 1;     // 1 = real time; 0.25 shows a collision in slow motion
    this.impacts = [];      // collisions this frame, for visual feedback: {point, speed, a, b}
  }

  /** Take the impact events recorded since the last call. */
  drainImpacts() { const out = this.impacts; this.impacts = []; return out; }

  clear() {
    this.bodies.clear();
    this.grab.release(null);
    this.accumulator = 0;
    this.lastContacts = [];
  }

  addBody(opts) {
    const b = opts instanceof PhysicsBody ? opts : new PhysicsBody(opts);
    this.bodies.set(b.id, b);
    return b;
  }

  removeBody(id) {
    if (this.grab.grabbedId === id) this.grab.release(this.bodies.get(id));
    this.bodies.delete(id);
    this.wakeAll();
  }

  getBody(id) { return this.bodies.get(id) || null; }

  wakeAll() { for (const b of this.bodies.values()) if (!b.isStatic) b.wake(); }

  /** Highest supporting top surface under (x, z) reachable by stepping up from currentTopMax. */
  supportTopAt(x, z, excludeId, reachY = 2.8, bodyHalfXZ = 0.35) {
    let top = 0;
    for (const b of this.bodies.values()) {
      if (b.id === excludeId || b.isSensor) continue;
      const bTop = b.aabbMax[1];
      if (bTop > reachY) continue;
      if (x >= b.aabbMin[0] - bodyHalfXZ && x <= b.aabbMax[0] + bodyHalfXZ &&
          z >= b.aabbMin[2] - bodyHalfXZ && z <= b.aabbMax[2] + bodyHalfXZ) {
        if (bTop > top) top = bTop;
      }
    }
    return top;
  }

  step(frameDt) {
    if (this.paused) { this.alpha = 1; return; }
    const scale = Number.isFinite(this.timeScale) ? clamp(this.timeScale, 0.05, 2) : 1;
    const clampedDt = Number.isFinite(frameDt) ? clamp(frameDt * scale, 0, 0.05) : 0;  // a bad value must never poison the accumulator
    this.accumulator += clampedDt;
    let steps = 0;
    while (this.accumulator >= FIXED_DT && steps < MAX_SUBSTEPS) {
      this.substep(FIXED_DT);
      this.accumulator -= FIXED_DT;
      this.stepCount++;
      steps++;
    }
    this.alpha = this.accumulator / FIXED_DT;
  }

  substep(dt) {
    const list = [...this.bodies.values()];

    // 1. Save previous pose for interpolation, apply gravity & grab constraints
    for (const b of list) {
      b.prevP = [...b.p];
      b.prevQ = [...b.q];
      b.grounded = false;
      b.supportedBy.clear();
      b.contacts = [];
      if (b.isStatic || b.sleeping) continue;

      b.v[1] += this.gravity * dt;
      this.grab.applyConstraint(b, dt);

      const linDamp = Math.exp(-0.18 * dt);
      const angDamp = Math.exp(-b.material.angularDamping * 2.2 * dt);
      b.v[0] *= linDamp; b.v[1] *= linDamp; b.v[2] *= linDamp;
      b.w[0] *= angDamp; b.w[1] *= angDamp; b.w[2] *= angDamp;
    }

    // 1b. Wake sleepers that an awake, moving body is touching. Done first and repeated, so a chain
    // of sleepers is awake before any contact is built and nothing is missing from this step's solve.
    for (let pass = 0, woke = true; woke && pass < 6; pass++) {
      woke = false;
      for (let i = 0; i < list.length; i++) {
        for (let j = i + 1; j < list.length; j++) {
          const a = list[i], b = list[j];
          if (!a.sleeping && !b.sleeping) continue;
          const wakeA = a.sleeping && !a.isStatic && movable(b) && vLenSq(b.v) > 0.02;
          const wakeB = b.sleeping && !b.isStatic && movable(a) && vLenSq(a.v) > 0.02;
          if (!wakeA && !wakeB) continue;
          if (a.isSensor || b.isSensor || !detectPairContacts(a, b).length) continue;
          if (wakeA) a.wake();
          if (wakeB) b.wake();
          woke = true;
        }
      }
    }

    // 2. Collect all contacts (floor, walls, body-body)
    const manifolds = [];
    for (const b of list) {
      if (b.sleeping) {  // asleep: still note what it rests on, so it can wake when that is taken away
        if (b.aabbMin[1] < 0.01) { b.grounded = true; b.supportedBy.add('floor'); }
        continue;
      }
      if (b.isStatic) continue;
      // Floor contacts (y = 0)
      for (const pt of getFloorSupportPoints(b)) {
        if (pt[1] < 0.002) {
          const depth = Math.max(0, -pt[1]);
          manifolds.push({ a: null, b, point: pt, normal: [0, 1, 0], depth, isFloor: true });
          b.grounded = true;
          b.supportedBy.add('floor');
        }
      }
      // Workspace bounds walls (subtle elastic boundary so objects never leave the arena)
      const [hx, hy, hz] = b.half;
      const ex = b.aabbMax[0] - b.p[0], ez = b.aabbMax[2] - b.p[2];
      if (b.p[0] - ex < -this.bounds.x) manifolds.push({ a: null, b, point: [-this.bounds.x, b.p[1], b.p[2]], normal: [1, 0, 0], depth: -this.bounds.x - (b.p[0] - ex) });
      if (b.p[0] + ex > this.bounds.x) manifolds.push({ a: null, b, point: [this.bounds.x, b.p[1], b.p[2]], normal: [-1, 0, 0], depth: (b.p[0] + ex) - this.bounds.x });
      if (b.p[2] - ez < -this.bounds.z) manifolds.push({ a: null, b, point: [b.p[0], b.p[1], -this.bounds.z], normal: [0, 0, 1], depth: -this.bounds.z - (b.p[2] - ez) });
      if (b.p[2] + ez > this.bounds.z) manifolds.push({ a: null, b, point: [b.p[0], b.p[1], this.bounds.z], normal: [0, 0, -1], depth: (b.p[2] + ez) - this.bounds.z });
      if (b.p[1] + hy > this.bounds.top) manifolds.push({ a: null, b, point: [b.p[0], this.bounds.top, b.p[2]], normal: [0, -1, 0], depth: (b.p[1] + hy) - this.bounds.top });
    }

    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const a = list[i], b = list[j];
        if (a.isStatic && b.isStatic) continue;
        const bothInactive = (a.isStatic || a.sleeping) && (b.isStatic || b.sleeping);
        const contacts = detectPairContacts(a, b);
        if (!contacts.length) continue;
        if (a.isSensor || b.isSensor) continue;


        for (const c of contacts) {
          if (!bothInactive) manifolds.push({ a, b, point: c.point, normal: c.normal, depth: c.depth });
          // Track support relationships (normal points from A -> B)
          if (c.normal[1] > 0.55) b.supportedBy.add(a.isStatic ? 'static' : a.id);
          if (c.normal[1] < -0.55) a.supportedBy.add(b.isStatic ? 'static' : b.id);
        }
      }
    }

    // Record debug contacts & accumulate soft-body compressive stress (including lateral squeeze at narrow openings)
    this.lastContacts = manifolds.map((m) => ({ point: m.point, normal: m.normal, depth: m.depth }));
    for (const m of manifolds) {
      if (m.a && !m.a.isStatic) {
        m.a.contacts.push(m);
        if (m.a.material.maxStrain > 0.001) {
          const ln = qRotateVec(qConjugate(m.a.q), m.normal);
          const press = clamp(m.depth * 22 + Math.max(0, vDot(m.a.v, m.normal)) * 0.45, 0, 8);
          m.a.localStress[0] += Math.abs(ln[0]) * press;
          m.a.localStress[1] += Math.abs(ln[1]) * press;
          m.a.localStress[2] += Math.abs(ln[2]) * press;
        }
      }
      if (m.b && !m.b.isStatic) {
        m.b.contacts.push(m);
        if (m.b.material.maxStrain > 0.001) {
          const ln = qRotateVec(qConjugate(m.b.q), m.normal);
          const press = clamp(m.depth * 22 + Math.max(0, -vDot(m.b.v, m.normal)) * 0.45, 0, 8);
          m.b.localStress[0] += Math.abs(ln[0]) * press;
          m.b.localStress[1] += Math.abs(ln[1]) * press;
          m.b.localStress[2] += Math.abs(ln[2]) * press;
        }
      }
      // Edge-squeeze assist for soft bodies pressing into a narrow opening between static walls
      const wall = m.a?.isStatic ? m.a : (m.b?.isStatic ? m.b : null);
      const soft = m.a?.isStatic ? m.b : (m.b?.isStatic ? m.a : null);
      if (wall && soft && !soft.isStatic && soft.material.squeezeFactor > 0.25) {
        const horizN = Math.abs(m.normal[0]) + Math.abs(m.normal[2]);
        if (horizN > 0.7) {
          const dx = soft.p[0] - wall.p[0], dz = soft.p[2] - wall.p[2];
          const edgeX = Math.abs(dx) > wall.half[0] - soft.half[0] * 0.5;
          const edgeZ = Math.abs(dz) > wall.half[2] - soft.half[2] * 0.5;
          if (edgeX || edgeZ) {
            const sq = 4.2 * soft.material.squeezeFactor;
            if (edgeX) {
              soft.localStress[0] += sq;
              soft.v[0] += Math.sign(dx || 1) * sq * 0.65 * dt;
            }
            if (edgeZ) {
              soft.localStress[2] += sq;
              soft.v[2] += Math.sign(dz || 1) * sq * 0.65 * dt;
            }
          }
        }
      }
    }

    // Weight-bearing compression: if a rigid body sits atop a soft body, add downward stress to the lower body
    for (const m of manifolds) {
      if (!m.a || !m.b) continue;
      if (!m.a.isStatic && !m.b.isStatic) {
        if (m.normal[1] > 0.55 && m.a.material.supportCapacity < 0.7) {
          const load = m.b.mass * (1 - m.a.material.supportCapacity) * 1.4;
          const upLocal = qRotateVec(qConjugate(m.a.q), [0, 1, 0]);
          m.a.localStress[0] += Math.abs(upLocal[0]) * load;
          m.a.localStress[1] += Math.abs(upLocal[1]) * load;
          m.a.localStress[2] += Math.abs(upLocal[2]) * load;
        } else if (m.normal[1] < -0.55 && m.b.material.supportCapacity < 0.7) {
          const load = m.a.mass * (1 - m.b.material.supportCapacity) * 1.4;
          const upLocal = qRotateVec(qConjugate(m.b.q), [0, 1, 0]);
          m.b.localStress[0] += Math.abs(upLocal[0]) * load;
          m.b.localStress[1] += Math.abs(upLocal[1]) * load;
          m.b.localStress[2] += Math.abs(upLocal[2]) * load;
        }
      }
    }

    // 3. Velocity constraint solver (Sequential Impulse + Coulomb friction)
    const velIters = 32;  // stacks need many passes: each contact only feels its neighbours through the passes
    for (let iter = 0; iter < velIters; iter++) {
      for (const m of manifolds) {
        const a = m.a, b = m.b, n = m.normal;
        const invMa = effInvMass(a), invMb = effInvMass(b);
        if (invMa + invMb === 0) continue;

        const ra = a ? vSub(m.point, a.p) : [0, 0, 0];
        const rb = b ? vSub(m.point, b.p) : [0, 0, 0];
        const va = a ? vAdd(a.v, vCross(a.w, ra)) : [0, 0, 0];
        const vb = b ? vAdd(b.v, vCross(b.w, rb)) : [0, 0, 0];
        const rv = vSub(vb, va);
        const vn = vDot(rv, n);

        if (iter === 0 && vn < -1.0 && this.impacts.length < 24) {
          this.impacts.push({ point: [...m.point], speed: -vn, a: a ? a.id : null, b: b.id });
        }
        // Bounce is a target separating speed fixed from the impact speed, so every iteration drives toward it
        // (applying it only in the first would let the accumulated-impulse clamp cancel the rebound).
        if (iter === 0) m.bounceV = vn < -0.9 ? Math.min(a ? a.material.restitution : 1, b.material.restitution) * -vn : 0;

        const raXn = a ? vCross(ra, n) : [0, 0, 0];
        const rbXn = b ? vCross(rb, n) : [0, 0, 0];
        const angA = movable(a) ? vDot(vCross(a.invInertiaWorldVec(raXn), ra), n) : 0;
        const angB = movable(b) ? vDot(vCross(b.invInertiaWorldVec(rbXn), rb), n) : 0;
        const kN = invMa + invMb + angA + angB;
        if (kN < 1e-8) continue;

        let jn = ((m.bounceV || 0) - vn) / kN;
        // Soft compliance yields slightly on high-speed impacts
        const compliance = b.material.compliance * 0.12 + (a ? a.material.compliance * 0.12 : 0);
        jn /= (1 + compliance);
        m.jnAcc = (m.jnAcc || 0);
        const newJn = Math.max(0, m.jnAcc + jn);
        const dJn = newJn - m.jnAcc;
        m.jnAcc = newJn;

        const imp = vScale(n, dJn);
        if (movable(a)) {
          a.v = vSub(a.v, vScale(imp, invMa));
          a.w = vSub(a.w, a.invInertiaWorldVec(vCross(ra, imp)));
        }
        if (movable(b)) {
          b.v = vAdd(b.v, vScale(imp, invMb));
          b.w = vAdd(b.w, b.invInertiaWorldVec(vCross(rb, imp)));
        }

        // Tangential Coulomb friction
        const va2 = a ? vAdd(a.v, vCross(a.w, ra)) : [0, 0, 0];
        const vb2 = b ? vAdd(b.v, vCross(b.w, rb)) : [0, 0, 0];
        const rv2 = vSub(vb2, va2);
        const mu = Math.sqrt((a ? a.material.friction : 0.65) * b.material.friction);
        const [t1, t2] = basisFromNormal(n);
        for (const t of [t1, t2]) {
          const vt = vDot(rv2, t);
          const raXt = a ? vCross(ra, t) : [0, 0, 0];
          const rbXt = b ? vCross(rb, t) : [0, 0, 0];
          const kT = invMa + invMb
            + (movable(a) ? vDot(vCross(a.invInertiaWorldVec(raXt), ra), t) : 0)
            + (movable(b) ? vDot(vCross(b.invInertiaWorldVec(rbXt), rb), t) : 0);
          if (kT < 1e-8) continue;
          let jt = -vt / kT;
          const maxF = mu * dJn;
          jt = clamp(jt, -maxF, maxF);
          const fImp = vScale(t, jt);
          if (movable(a)) {
            a.v = vSub(a.v, vScale(fImp, invMa));
            a.w = vSub(a.w, a.invInertiaWorldVec(vCross(ra, fImp)));
          }
          if (movable(b)) {
            b.v = vAdd(b.v, vScale(fImp, invMb));
            b.w = vAdd(b.w, b.invInertiaWorldVec(vCross(rb, fImp)));
          }
        }
      }
    }

    // 4. Integrate positions & orientations
    for (const b of list) {
      if (b.isStatic || b.sleeping) continue;
      b.p[0] += b.v[0] * dt;
      b.p[1] += b.v[1] * dt;
      b.p[2] += b.v[2] * dt;
      b.q = qIntegrate(b.q, b.w, dt);
      b.updateAABB();
    }

    // 5. Split-impulse positional projection (eliminates overlap without adding rebound energy)
    const slop = 0.0025;
    const posIters = 4;
    for (let pIter = 0; pIter < posIters; pIter++) {
      for (const m of manifolds) {
        const a = m.a, b = m.b;
        const invMa = effInvMass(a), invMb = effInvMass(b);
        if (invMa + invMb === 0) continue;
        const pen = Math.max(0, m.depth - slop);
        if (pen <= 0) continue;
        // Soft objects squeeze slightly more gently before pushing out
        const squeezeSoftness = 1 - 0.35 * Math.max(b.material.squeezeFactor, a ? a.material.squeezeFactor : 0);
        const corr = (pen * 0.42 * squeezeSoftness) / (invMa + invMb);
        const cVec = vScale(m.normal, corr);
        if (movable(a)) {
          a.p[0] -= cVec[0] * invMa; a.p[1] -= cVec[1] * invMa; a.p[2] -= cVec[2] * invMa;
          m.depth -= corr * invMa;
        }
        if (movable(b)) {
          b.p[0] += cVec[0] * invMb; b.p[1] += cVec[1] * invMb; b.p[2] += cVec[2] * invMb;
          m.depth -= corr * invMb;
        }
      }
    }

    // 6. Soft-body viscoelastic deformation & recovery + sleep check
    for (const b of list) {
      if (b.isStatic) continue;
      if (b.sleeping) {
        if (!(b.grounded || b.supportedBy.size > 0)) b.wake();  // what held it up is gone
        continue;
      }
      if (!b.sleeping) {
        DeformationSystem.updateBody(b, dt);
        b.updateAABB();
      }
      if (this.grab.active && this.grab.grabbedId === b.id) {
        b.sleepTimer = 0;
        continue;
      }
      const speedSq = vLenSq(b.v), angSq = vLenSq(b.w);
      const supported = b.grounded || b.supportedBy.size > 0;
      if (supported && speedSq < 0.002 && angSq < 0.004 && b.deformAmount < 0.01) {
        b.sleepTimer += dt;
        if (b.sleepTimer > 0.45) {
          b.sleeping = true;
          b.v = [0, 0, 0];
          b.w = [0, 0, 0];
        }
      } else {
        b.sleepTimer = 0;
      }
    }
  }
}
