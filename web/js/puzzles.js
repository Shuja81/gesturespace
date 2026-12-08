// Puzzle & Physics Lab: 5 game modes, 4 difficulty tiers, physical/geometric validation, and scoring.
// Pure ES module (no DOM or Three.js) so it is unit-tested directly in Node.

import { PALETTE } from './model.js';
import { qFromEuler, qRotateVec } from './physics.js';

export const GAME_MODES = Object.freeze({
  'shape-builder': { id: 'shape-builder', name: 'Shape Builder', summary: 'Match shapes, positions, and orientations to the target figure.' },
  'precision-stacking': { id: 'precision-stacking', name: 'Precision Stacking', summary: 'Build physically supported, gravity-stable towers.' },
  'geometry-challenge': { id: 'geometry-challenge', name: 'Geometry Challenge', summary: 'Recreate reference 3D assemblies with tight rotational accuracy.' },
  'bridge-builder': { id: 'bridge-builder', name: 'Bridge Builder', summary: 'Span gaps between platforms and survive a heavy test load.' },
  'rigidity-challenge': { id: 'rigidity-challenge', name: 'Rigidity Challenge', summary: 'Adjust material rigidity (0–100) to squeeze or support loads.' },
});

export const DIFFICULTIES = ['Beginner', 'Intermediate', 'Advanced', 'Expert'];

const cHex = (i) => PALETTE[i % PALETTE.length].hex;

export const LEVELS = [
  {
    id: 'sb-1',
    title: 'Twin Gate Blocks',
    mode: 'shape-builder',
    difficulty: 'Beginner',
    objective: 'Place the two cubes on the blue ghost targets and turn the top cube 45°.',
    hint: 'Drag each cube onto its target marker. Twist your wrist (or press Q/E) to rotate.',
    parMoves: 5,
    stabilityDuration: 1.0,
    environment: [],
    objects: [
      { shape: 'cube', x: -3.2, y: 0.7, z: 2.0, yaw: 0, scale: 1, rigidity: 90, color: cHex(4) },
      { shape: 'cube', x: 3.0, y: 0.7, z: 2.0, yaw: 0, scale: 1, rigidity: 90, color: cHex(3) },
    ],
    targets: [
      { shape: 'cube', x: -1.4, y: 0.7, z: 0, yaw: 0, posTol: 0.45, rotTol: 0.45 },
      { shape: 'cube', x: 1.4, y: 0.7, z: 0, yaw: Math.PI / 4, posTol: 0.45, rotTol: 0.40 },
    ],
  },
  {
    id: 'rc-1',
    title: 'Squeeze Through the Gate',
    mode: 'rigidity-challenge',
    difficulty: 'Beginner',
    objective: 'Lower the cube’s rigidity below 30 so it squeezes through the narrow opening into the green zone.',
    hint: 'Select the cube, drag Rigidity below 30 (Soft), then push or pull it through the narrow gap.',
    parMoves: 4,
    stabilityDuration: 0.8,
    environment: [
      { id: 'wall-l', shape: 'cube', x: -2.05, y: 1.0, z: 0, half: [1.55, 1.0, 0.45], color: '#384250' },
      { id: 'wall-r', shape: 'cube', x: 2.05, y: 1.0, z: 0, half: [1.55, 1.0, 0.45], color: '#384250' },
    ],
    objects: [
      { shape: 'cube', x: 0, y: 0.7, z: 2.3, yaw: 0, scale: 1, rigidity: 85, color: cHex(3) },
    ],
    zones: [
      { x: 0, y: 0.7, z: -2.2, radius: 1.25, maxRigidity: 35, requireShape: 'cube' },
    ],
  },
  {
    id: 'ps-1',
    title: 'Three-Cube Tower',
    mode: 'precision-stacking',
    difficulty: 'Beginner',
    objective: 'Stack all 3 cubes on the pad so the tower reaches height 3.4+ and holds steady for 2 seconds.',
    hint: 'Keep rigidity high (75+) so cubes support each other cleanly. Drag one cube over another to lift & drop.',
    parMoves: 6,
    stabilityDuration: 2.0,
    environment: [
      { id: 'pad', shape: 'cube', x: 0, y: 0.15, z: 0, half: [1.5, 0.15, 1.5], color: '#2E3642' },
    ],
    objects: [
      { shape: 'cube', x: -3.0, y: 0.7, z: 1.8, yaw: 0, scale: 1, rigidity: 92, color: cHex(4) },
      { shape: 'cube', x: 0.0, y: 0.7, z: 2.6, yaw: 0, scale: 1, rigidity: 92, color: cHex(2) },
      { shape: 'cube', x: 3.0, y: 0.7, z: 1.8, yaw: 0, scale: 1, rigidity: 92, color: cHex(1) },
    ],
    stackRule: { center: [0, 0], radius: 1.45, minTopY: 3.4, minStackedCount: 3, minRigidity: 65 },
  },
  {
    id: 'gc-1',
    title: 'Rotated Prism Beacon',
    mode: 'geometry-challenge',
    difficulty: 'Intermediate',
    objective: 'Match the 3-piece beacon: base cube, 45°-rotated mid cube, and pyramid cap.',
    hint: 'Stack the second cube rotated 45° (Q/E or wrist twist), then crown it with the pyramid.',
    parMoves: 7,
    stabilityDuration: 1.5,
    environment: [],
    objects: [
      { shape: 'cube', x: -3.2, y: 0.7, z: 2.0, yaw: 0, scale: 1, rigidity: 95, color: cHex(4) },
      { shape: 'cube', x: 0.0, y: 0.7, z: 2.5, yaw: 0, scale: 1, rigidity: 95, color: cHex(5) },
      { shape: 'pyramid', x: 3.2, y: 0.7, z: 2.0, yaw: 0, scale: 1, rigidity: 95, color: cHex(2) },
    ],
    targets: [
      { shape: 'cube', x: 0, y: 0.7, z: 0, yaw: 0, posTol: 0.35, rotTol: 0.35, requireSupport: true },
      { shape: 'cube', x: 0, y: 2.1, z: 0, yaw: Math.PI / 4, posTol: 0.35, rotTol: 0.30, requireSupport: true },
      { shape: 'pyramid', x: 0, y: 3.5, z: 0, yaw: Math.PI / 4, posTol: 0.40, rotTol: 0.45, requireSupport: true },
    ],
  },
  {
    id: 'rc-2',
    title: 'Harden to Hold',
    mode: 'rigidity-challenge',
    difficulty: 'Intermediate',
    objective: 'Increase the soft base cube’s rigidity to 75+ so it rigidly supports the heavy block on top.',
    hint: 'A soft base (rigidity 15) squashes under the 4.5 kg block. Raise its rigidity to 75–100 and stack!',
    parMoves: 4,
    stabilityDuration: 2.0,
    environment: [
      { id: 'pad', shape: 'cube', x: 0, y: 0.15, z: 0, half: [1.6, 0.15, 1.6], color: '#2E3642' },
    ],
    objects: [
      { shape: 'cube', x: 0, y: 1.0, z: 0, yaw: 0, scale: 1, rigidity: 15, mass: 2.0, color: cHex(3) },
      { shape: 'cube', x: -2.8, y: 0.7, z: 1.8, yaw: 0, scale: 1, rigidity: 95, mass: 4.5, rigidityLocked: true, color: cHex(0) },
    ],
    stackRule: { center: [0, 0], radius: 1.5, minTopY: 2.9, minStackedCount: 2, minRigidity: 75 },
  },
  {
    id: 'ps-2',
    title: 'Mixed Material Spire',
    mode: 'precision-stacking',
    difficulty: 'Intermediate',
    objective: 'Build a 4-piece spire (cubes + cylinder + cone) reaching height 4.4+ and hold steady for 2.5 seconds.',
    hint: 'Place wider cubes at the bottom, cylinder in the middle, and cone on top.',
    parMoves: 8,
    stabilityDuration: 2.5,
    environment: [
      { id: 'pad', shape: 'cube', x: 0, y: 0.15, z: 0, half: [1.7, 0.15, 1.7], color: '#2E3642' },
    ],
    objects: [
      { shape: 'cube', x: -3.2, y: 0.7, z: 2.0, yaw: 0, scale: 1.1, rigidity: 95, color: cHex(4) },
      { shape: 'cube', x: -1.1, y: 0.7, z: 2.4, yaw: 0, scale: 0.95, rigidity: 95, color: cHex(3) },
      { shape: 'cylinder', x: 1.1, y: 0.7, z: 2.4, yaw: 0, scale: 0.9, rigidity: 95, color: cHex(5) },
      { shape: 'cone', x: 3.2, y: 0.7, z: 2.0, yaw: 0, scale: 0.85, rigidity: 95, color: cHex(1) },
    ],
    stackRule: { center: [0, 0], radius: 1.65, minTopY: 4.4, minStackedCount: 4, minRigidity: 70 },
  },
  {
    id: 'bb-1',
    title: 'Span the Chasm',
    mode: 'bridge-builder',
    difficulty: 'Advanced',
    objective: 'Bridge the gap between the two platforms, then press Test Bridge to support the 3.0 kg load.',
    hint: 'Position the long beam across both platforms (x = -1.8 to +1.8), then trigger the Test Load.',
    parMoves: 5,
    stabilityDuration: 2.2,
    environment: [
      { id: 'pier-l', shape: 'cube', x: -2.2, y: 0.7, z: 0, half: [1.1, 0.7, 1.2], color: '#323B48' },
      { id: 'pier-r', shape: 'cube', x: 2.2, y: 0.7, z: 0, half: [1.1, 0.7, 1.2], color: '#323B48' },
    ],
    objects: [
      { shape: 'cube', x: 0, y: 0.3, z: 2.6, yaw: 0, scale: 1, half: [2.0, 0.25, 0.75], rigidity: 95, mass: 3.2, color: cHex(4) },
      { shape: 'cube', x: -3.2, y: 0.7, z: 2.2, yaw: 0, scale: 0.8, rigidity: 95, mass: 2.5, color: cHex(6) },
      { shape: 'cube', x: 3.2, y: 0.7, z: 2.2, yaw: 0, scale: 0.8, rigidity: 95, mass: 2.5, color: cHex(6) },
    ],
    bridgeRule: {
      spanX: [-1.2, 1.2],
      deckMinY: 1.35,
      loadSpawn: { shape: 'sphere', x: 0, y: 3.4, z: 0, half: [0.55, 0.55, 0.55], mass: 3.0, rigidity: 95, color: '#E09F5A' },
      minLoadY: 1.25,
    },
  },
  {
    id: 'gc-2',
    title: 'Symmetric Monument',
    mode: 'geometry-challenge',
    difficulty: 'Advanced',
    objective: 'Assemble the 4-piece monument: two angled piers, a top lintel cube, and a torus crown.',
    hint: 'Align the left and right base cubes symmetrically at ±1.2, bridge them, and place the torus on top.',
    parMoves: 10,
    stabilityDuration: 2.0,
    environment: [],
    objects: [
      { shape: 'cube', x: -3.6, y: 0.7, z: 2.2, yaw: 0, scale: 1, rigidity: 95, color: cHex(4) },
      { shape: 'cube', x: -1.3, y: 0.7, z: 2.5, yaw: 0, scale: 1, rigidity: 95, color: cHex(4) },
      { shape: 'cube', x: 1.3, y: 0.35, z: 2.5, yaw: 0, scale: 1, half: [1.85, 0.35, 0.7], rigidity: 95, color: cHex(2) },
      { shape: 'torus', x: 3.6, y: 0.3, z: 2.2, yaw: 0, scale: 0.85, rigidity: 95, color: cHex(3) },
    ],
    targets: [
      { shape: 'cube', x: -1.15, y: 0.7, z: 0, yaw: 0.35, posTol: 0.35, rotTol: 0.30, requireSupport: true },
      { shape: 'cube', x: 1.15, y: 0.7, z: 0, yaw: -0.35, posTol: 0.35, rotTol: 0.30, requireSupport: true },
      { shape: 'cube', x: 0, y: 1.75, z: 0, yaw: 0, posTol: 0.38, rotTol: 0.28, requireSupport: true },
      { shape: 'torus', x: 0, y: 2.36, z: 0, yaw: 0, posTol: 0.42, rotTol: 0.80, requireSupport: true },
    ],
  },
  {
    id: 'rc-3',
    title: 'Soft Passage, Hard Pillar',
    mode: 'rigidity-challenge',
    difficulty: 'Advanced',
    objective: 'Squeeze Cube A through the narrow gate onto the pad, then harden it (80+) to support Cube B.',
    hint: 'Step 1: Set Cube A rigidity <= 25 and pull it through the gate. Step 2: Set rigidity >= 80 and stack Cube B!',
    parMoves: 7,
    stabilityDuration: 2.0,
    environment: [
      { id: 'wall-l', shape: 'cube', x: -2.05, y: 1.0, z: 0.9, half: [1.55, 1.0, 0.45], color: '#384250' },
      { id: 'wall-r', shape: 'cube', x: 2.05, y: 1.0, z: 0.9, half: [1.55, 1.0, 0.45], color: '#384250' },
      { id: 'pad', shape: 'cube', x: 0, y: 0.15, z: -2.2, half: [1.4, 0.15, 1.4], color: '#2E3642' },
    ],
    objects: [
      { shape: 'cube', x: 0, y: 0.7, z: 2.8, yaw: 0, scale: 1, rigidity: 85, mass: 2.0, color: cHex(3) },
      { shape: 'cube', x: -2.6, y: 0.7, z: -2.2, yaw: 0, scale: 0.95, rigidity: 95, mass: 3.6, rigidityLocked: true, color: cHex(1) },
    ],
    stackRule: { center: [0, -2.2], radius: 1.35, minTopY: 2.8, minStackedCount: 2, minRigidity: 78 },
  },
  {
    id: 'bb-2',
    title: 'Heavy Load Span',
    mode: 'bridge-builder',
    difficulty: 'Expert',
    objective: 'Span the 2.4 m chasm with the twin beams + counterweight blocks before time runs out, and hold the 5 kg load.',
    hint: 'Overlap beams cleanly on both piers, anchor the ends with counterweights, then run Test Bridge.',
    parMoves: 10,
    maxMoves: 18,
    timeLimit: 120,
    stabilityDuration: 2.5,
    environment: [
      { id: 'pier-l', shape: 'cube', x: -2.4, y: 0.75, z: 0, half: [1.2, 0.75, 1.2], color: '#323B48' },
      { id: 'pier-r', shape: 'cube', x: 2.4, y: 0.75, z: 0, half: [1.2, 0.75, 1.2], color: '#323B48' },
    ],
    objects: [
      { shape: 'cube', x: -1.4, y: 0.25, z: 2.7, yaw: 0, scale: 1, half: [1.9, 0.22, 0.65], rigidity: 98, mass: 3.5, color: cHex(4) },
      { shape: 'cube', x: 1.6, y: 0.25, z: 2.7, yaw: 0, scale: 1, half: [1.9, 0.22, 0.65], rigidity: 98, mass: 3.5, color: cHex(4) },
      { shape: 'cube', x: -3.4, y: 0.6, z: 2.0, yaw: 0, scale: 0.85, rigidity: 95, mass: 4.0, color: cHex(6) },
      { shape: 'cube', x: 3.4, y: 0.6, z: 2.0, yaw: 0, scale: 0.85, rigidity: 95, mass: 4.0, color: cHex(6) },
    ],
    bridgeRule: {
      spanX: [-1.2, 1.2],
      deckMinY: 1.45,
      loadSpawn: { shape: 'sphere', x: 0, y: 3.6, z: 0, half: [0.6, 0.6, 0.6], mass: 5.0, rigidity: 95, color: '#E09F5A' },
      minLoadY: 1.35,
    },
  },
];

// ---------------------------------------------------------------- ScoringSystem
export class ScoringSystem {
  static evaluate({ accuracy = 1, stability = 1, moves = 1, parMoves = 5, timeUsed = 0, timeLimit = null }) {
    const acc = Math.max(0, Math.min(1, accuracy));
    const stab = Math.max(0, Math.min(1, stability));
    const effRatio = parMoves > 0 ? Math.min(1.15, parMoves / Math.max(1, moves)) : 1;
    const eff = Math.max(0.2, Math.min(1, effRatio));
    const timeBonus = timeLimit ? Math.max(0, (timeLimit - timeUsed) / timeLimit) * 100 : 0;

    const score = Math.round(acc * 450 + stab * 350 + eff * 200 + timeBonus);
    const stars = score >= 850 ? 3 : score >= 650 ? 2 : 1;
    return {
      score,
      stars,
      accuracyPct: Math.round(acc * 100),
      stabilityPct: Math.round(stab * 100),
      efficiencyPct: Math.round(eff * 100),
    };
  }
}

// ---------------------------------------------------------------- PuzzleValidator
function yawFromBody(body) {
  const fwd = qRotateVec(body.q, [1, 0, 0]);
  return Math.atan2(-fwd[2], fwd[0]);
}
function angleDiff(a, b) {
  let d = (a - b) % (2 * Math.PI);
  if (d > Math.PI) d -= 2 * Math.PI;
  if (d < -Math.PI) d += 2 * Math.PI;
  return Math.abs(d);
}
function isBodySettled(body) {
  if (body.sleeping) return true;
  const v2 = body.v[0] ** 2 + body.v[1] ** 2 + body.v[2] ** 2;
  const w2 = body.w[0] ** 2 + body.w[1] ** 2 + body.w[2] ** 2;
  return v2 < 0.04 && w2 < 0.12;
}
function hasPhysicalSupport(body, world) {
  if (body.grounded || body.supportedBy.has('floor') || body.supportedBy.has('static')) return true;
  for (const sid of body.supportedBy) {
    if (world.getBody(sid)) return true;
  }
  return false;
}

export class PuzzleValidator {
  /**
   * Evaluate live puzzle conditions against actual PhysicsWorld bodies.
   * Returns { valid, progress, accuracy, stability, matchedTargets, details }.
   */
  static validate(level, world, { testLoadId = -1, grabbedId = -1 } = {}) {
    const dynamic = [...world.bodies.values()].filter((b) => !b.isStatic && b.id !== testLoadId);
    const notGrabbed = grabbedId < 0 || !world.grab.active;

    if (level.targets) {
      const used = new Set();
      let matched = 0;
      let accSum = 0;
      const matchedTargets = [];
      for (let ti = 0; ti < level.targets.length; ti++) {
        const tgt = level.targets[ti];
        let best = null, bestErr = Infinity;
        for (const b of dynamic) {
          if (used.has(b.id) || b.shape !== tgt.shape) continue;
          const posErr = Math.hypot(b.p[0] - tgt.x, b.p[1] - tgt.y, b.p[2] - tgt.z);
          const rotErr = tgt.rotTol >= 3 ? 0 : angleDiff(yawFromBody(b), tgt.yaw ?? 0);
          const supportOk = !tgt.requireSupport || hasPhysicalSupport(b, world);
          const scoreErr = posErr / (tgt.posTol || 0.4) + rotErr / (tgt.rotTol || 0.4);
          if (posErr <= tgt.posTol && rotErr <= tgt.rotTol && supportOk && scoreErr < bestErr) {
            best = b; bestErr = scoreErr;
          }
        }
        if (best) {
          used.add(best.id);
          matched++;
          matchedTargets.push(ti);
          accSum += Math.max(0.5, 1 - bestErr * 0.25);
        }
      }
      const settled = dynamic.every((b) => isBodySettled(b));
      const valid = notGrabbed && matched === level.targets.length && settled;
      return {
        valid,
        progress: matched / level.targets.length,
        accuracy: matched ? accSum / level.targets.length : 0,
        stability: settled ? 1 : 0.4,
        matchedTargets,
        details: `${matched}/${level.targets.length} targets aligned${settled ? '' : ' (settling...)'}`,
      };
    }

    if (level.zones) {
      let matched = 0;
      for (const z of level.zones) {
        const hit = dynamic.find((b) => {
          if (z.requireShape && b.shape !== z.requireShape) return false;
          if (z.maxRigidity !== undefined && b.rigidity > z.maxRigidity) return false;
          const d = Math.hypot(b.p[0] - z.x, b.p[2] - z.z);
          return d <= z.radius && hasPhysicalSupport(b, world);
        });
        if (hit) matched++;
      }
      const valid = notGrabbed && matched === level.zones.length;
      return {
        valid,
        progress: matched / level.zones.length,
        accuracy: matched / level.zones.length,
        stability: 1,
        matchedTargets: [],
        details: matched === level.zones.length ? 'Target zone reached!' : 'Move the soft cube through the narrow gate into the green zone.',
      };
    }

    if (level.stackRule) {
      const r = level.stackRule;
      const inPad = dynamic.filter((b) => {
        const dx = b.p[0] - r.center[0], dz = b.p[2] - r.center[1];
        return Math.hypot(dx, dz) <= r.radius && hasPhysicalSupport(b, world);
      });
      const maxTop = inPad.reduce((m, b) => Math.max(m, b.aabbMax[1]), 0);
      const rigidOk = inPad.every((b) => b.rigidity >= (r.minRigidity ?? 0));
      const settled = inPad.length > 0 && inPad.every((b) => isBodySettled(b));
      const heightProg = Math.min(1, maxTop / r.minTopY);
      const countOk = inPad.length >= r.minStackedCount;
      const valid = notGrabbed && countOk && maxTop >= r.minTopY && rigidOk && settled;
      return {
        valid,
        progress: countOk && !rigidOk ? 0.6 : heightProg * (countOk ? 1 : 0.8),
        accuracy: Math.min(1, maxTop / r.minTopY),
        stability: settled ? 1 : 0.3,
        matchedTargets: [],
        details: !rigidOk
          ? `Increase base rigidity to ${r.minRigidity}+ so it supports the stack.`
          : `Stack height ${maxTop.toFixed(2)} / ${r.minTopY.toFixed(2)} m (${inPad.length}/${r.minStackedCount} objects)`,
      };
    }

    if (level.bridgeRule) {
      const br = level.bridgeRule;
      const spanning = dynamic.some((b) => b.aabbMin[0] <= br.spanX[0] && b.aabbMax[0] >= br.spanX[1] && b.aabbMax[1] >= br.deckMinY);
      const load = testLoadId >= 0 ? world.getBody(testLoadId) : null;
      if (!load) {
        return {
          valid: false,
          progress: spanning ? 0.5 : 0.1,
          accuracy: spanning ? 0.8 : 0.2,
          stability: 0.5,
          matchedTargets: [],
          details: spanning ? 'Span positioned! Press "Test Bridge" to drop the test load.' : 'Place bridge beams across both platforms.',
        };
      }
      const loadHeld = load.p[1] >= br.minLoadY && Math.abs(load.p[0]) <= 1.8 && Math.abs(load.p[2]) <= 1.8;
      const settled = isBodySettled(load) && dynamic.every((b) => isBodySettled(b));
      const valid = spanning && loadHeld && settled;
      return {
        valid,
        progress: loadHeld ? 0.85 : 0.3,
        accuracy: loadHeld ? 1 : 0.2,
        stability: settled ? 1 : 0.4,
        matchedTargets: [],
        details: loadHeld ? (settled ? 'Bridge holding test load!' : 'Test load settling...') : 'Bridge failed to hold the test load. Retry!',
      };
    }

    return { valid: false, progress: 0, accuracy: 0, stability: 0, matchedTargets: [], details: '' };
  }
}

// ---------------------------------------------------------------- PuzzleManager
export class PuzzleManager {
  constructor() {
    this.active = false;
    this.levelIndex = 0;
    this.moves = 0;
    this.elapsed = 0;
    this.holdTime = 0;
    this.completed = false;
    this.failed = false;
    this.failReason = '';
    this.lastResult = null;
    this.lastValidation = { valid: false, progress: 0, accuracy: 0, stability: 0, matchedTargets: [], details: '' };
    this.testLoadId = -1;
    this.envIds = [];
    this.objectIds = [];
    this.progressStore = {}; // levelId -> { stars, score }
  }

  get level() { return LEVELS[this.levelIndex] || LEVELS[0]; }

  loadProgress(raw) {
    if (raw && typeof raw === 'object') this.progressStore = { ...raw };
  }

  startLevel(index, scene, world) {
    this.levelIndex = ((index % LEVELS.length) + LEVELS.length) % LEVELS.length;
    const lv = this.level;
    this.active = true;
    this.moves = 0;
    this.elapsed = 0;
    this.holdTime = 0;
    this.completed = false;
    this.failed = false;
    this.failReason = '';
    this.lastResult = null;
    this.testLoadId = -1;
    this.envIds = [];
    this.objectIds = [];

    scene.clear();
    world.clear();

    let nextStaticId = 10000;
    for (const env of lv.environment || []) {
      const id = nextStaticId++;
      this.envIds.push(id);
      world.addBody({
        id,
        shape: env.shape || 'cube',
        isStatic: true,
        x: env.x, y: env.y, z: env.z,
        half: env.half,
        rigidity: 100,
      });
    }

    for (const spec of lv.objects) {
      const id = scene.add(spec.shape, spec.x, spec.z, spec.color, {
        scale: spec.scale ?? 1,
        yaw: spec.yaw ?? 0,
        half: spec.half ? [...spec.half] : undefined,
      });
      const o = scene.find(id);
      if (spec.y !== undefined) o.y = spec.y;
      this.objectIds.push(id);
      world.addBody({
        id,
        shape: spec.shape,
        x: o.x, y: o.y, z: o.z,
        yaw: o.yaw,
        scale: o.scale,
        half: spec.half ? [...spec.half] : undefined,
        rigidity: spec.rigidity ?? 85,
        rigidityLocked: !!spec.rigidityLocked,
        mass: spec.mass,
      });
    }
    scene.selected = this.objectIds[0] ?? -1;
    this.lastValidation = PuzzleValidator.validate(lv, world, { testLoadId: -1, grabbedId: -1 });
    return lv;
  }

  recordMove() {
    if (!this.active || this.completed || this.failed) return;
    this.moves++;
    if (this.level.maxMoves && this.moves > this.level.maxMoves) {
      this.failed = true;
      this.failReason = `Move limit (${this.level.maxMoves}) exceeded.`;
    }
  }

  triggerTestLoad(scene, world) {
    if (!this.active || !this.level.bridgeRule || this.testLoadId >= 0) return -1;
    const sp = this.level.bridgeRule.loadSpawn;
    const id = scene.add(sp.shape, sp.x, sp.z, sp.color, { half: [...sp.half] });
    const o = scene.find(id);
    o.y = sp.y;
    world.addBody({
      id,
      shape: sp.shape,
      x: sp.x, y: sp.y, z: sp.z,
      half: [...sp.half],
      mass: sp.mass,
      rigidity: sp.rigidity ?? 95,
      rigidityLocked: true,
    });
    world.wakeAll();
    this.testLoadId = id;
    this.holdTime = 0;
    return id;
  }

  update(dt, world) {
    if (!this.active || this.completed || this.failed) return null;
    this.elapsed += dt;
    const lv = this.level;
    if (lv.timeLimit && this.elapsed >= lv.timeLimit) {
      this.failed = true;
      this.failReason = 'Time limit reached. Try again!';
      return null;
    }

    const v = PuzzleValidator.validate(lv, world, {
      testLoadId: this.testLoadId,
      grabbedId: world.grab.grabbedId,
    });
    this.lastValidation = v;

    if (v.valid) {
      this.holdTime += dt;
      const need = lv.stabilityDuration ?? 1.5;
      if (this.holdTime >= need) {
        this.completed = true;
        this.lastResult = ScoringSystem.evaluate({
          accuracy: v.accuracy,
          stability: v.stability,
          moves: this.moves,
          parMoves: lv.parMoves ?? 6,
          timeUsed: this.elapsed,
          timeLimit: lv.timeLimit ?? null,
        });
        const prev = this.progressStore[lv.id];
        if (!prev || this.lastResult.score > prev.score) {
          this.progressStore[lv.id] = { score: this.lastResult.score, stars: this.lastResult.stars };
        }
        return this.lastResult;
      }
    } else {
      this.holdTime = Math.max(0, this.holdTime - dt * 1.5);
    }
    return null;
  }
}
