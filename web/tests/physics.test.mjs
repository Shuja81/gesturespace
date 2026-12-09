import test from 'node:test';
import assert from 'node:assert/strict';
import { PhysicsWorld, PhysicsBody, DeformationSystem } from '../js/physics.js';
import { clampRigidity, classifyRigidity, mapRigidityToPhysics } from '../js/rigidity.js';
import { PuzzleManager, LEVELS, ScoringSystem } from '../js/puzzles.js';
import { Scene } from '../js/model.js';

test('rigidity stays clamped and changes deformation continuously', () => {
  assert.equal(clampRigidity(-5), 0);
  assert.equal(clampRigidity(150), 100);
  assert.equal(clampRigidity(NaN), 85);
  assert.equal(classifyRigidity(20), 'soft');
  assert.equal(classifyRigidity(50), 'semi');
  assert.equal(classifyRigidity(80), 'rigid');
  assert.ok(mapRigidityToPhysics(20).maxStrain > mapRigidityToPhysics(60).maxStrain);
  assert.equal(mapRigidityToPhysics(100).maxStrain, 0);
});

test('soft deformation is real and rigidity 100 preserves shape', () => {
  const soft = new PhysicsBody({ id: 1, shape: 'cube', rigidity: 20, y: 1 });
  soft.localStress = [4, 0, 0];
  soft.updateGeometry();
  soft.strainScale = [1, 1, 1];
  soft.localStress = [4, 0, 0];
  // DeformationSystem owns the recovery/strain transition.
  DeformationSystem.updateBody(soft, 1 / 60);
  assert.notEqual(soft.strainScale[0], 1);
  const rigid = new PhysicsBody({ id: 2, shape: 'cube', rigidity: 100, y: 1 });
  rigid.strainScale = [0.8, 1.1, 1];
  rigid.updateGeometry();
  for (let i = 0; i < 60; i++) DeformationSystem.updateBody(rigid, 1 / 60);
  assert.deepEqual(rigid.strainScale.map((v) => Number(v.toFixed(6))), [1, 1, 1]);
});

test('fixed-step world applies gravity and keeps a rigid cube above floor', () => {
  const world = new PhysicsWorld();
  const body = world.addBody({ id: 1, shape: 'cube', rigidity: 100, x: 0, y: 4, z: 0 });
  const startY = body.p[1];
  for (let i = 0; i < 180; i++) world.step(1 / 60);
  assert.ok(body.p[1] < startY);
  assert.ok(body.p[1] >= 0);
});

test('rigid cubes collide and stack without passing through floor', () => {
  const world = new PhysicsWorld();
  world.addBody({ id: 1, shape: 'cube', isStatic: true, x: 0, y: 0.1, z: 0, half: [10, 0.1, 10], rigidity: 100 });
  const lower = world.addBody({ id: 2, shape: 'cube', rigidity: 100, x: 0, y: 1.4, z: 0 });
  const upper = world.addBody({ id: 3, shape: 'cube', rigidity: 100, x: 0, y: 3.0, z: 0 });
  for (let i = 0; i < 360; i++) world.step(1 / 60);
  assert.ok(lower.p[1] >= 0.7);
  assert.ok(upper.p[1] >= lower.aabbMax[1] - 0.1);
  assert.ok(upper.p[1] - lower.p[1] < 2);
});

test('physical grabbing uses a constraint and releases safely', () => {
  const world = new PhysicsWorld();
  const body = world.addBody({ id: 1, shape: 'cube', rigidity: 100, x: 0, y: 2, z: 0 });
  world.grab.begin(body, [2, 2, 0], Math.PI / 4);
  for (let i = 0; i < 60; i++) world.step(1 / 60);
  assert.equal(world.grab.grabbedId, 1);
  world.grab.release(body);
  assert.equal(world.grab.active, false);
  assert.equal(world.grab.grabbedId, -1);
});

test('puzzle levels restart and scores are calculated', () => {
  const scene = new Scene();
  const world = new PhysicsWorld();
  const puzzle = new PuzzleManager();
  puzzle.startLevel(0, scene, world);
  assert.equal(puzzle.level.id, LEVELS[0].id);
  assert.equal(puzzle.moves, 0);
  puzzle.recordMove();
  assert.equal(puzzle.moves, 1);
  puzzle.startLevel(0, scene, world);
  assert.equal(puzzle.moves, 0);
  const result = ScoringSystem.evaluate({ accuracy: 1, stability: 1, moves: 5, parMoves: 5 });
  assert.equal(result.score, 1000);
  assert.equal(result.stars, 3);
});

import { qFromEuler, qToEuler } from '../js/physics.js';

const settle = (w, seconds) => { for (let i = 0; i < seconds * 60; i++) w.step(1 / 60); };
const drop = (opts) => { const w = new PhysicsWorld(); const b = w.addBody({ id: 1, shape: 'sphere', x: 0, y: 3, z: 0, ...opts }); return { w, b }; };

test('bounciness really changes the rebound height', () => {
  const peaks = [0.05, 0.6, 0.9].map((r) => {
    const { w, b } = drop({ rigidity: 100, restitution: r });
    let hit = false, peak = 0;
    for (let i = 0; i < 60 * 4; i++) { w.step(1 / 60); if (b.v[1] > 0.5) hit = true; if (hit) peak = Math.max(peak, b.p[1]); }
    return peak;
  });
  assert.ok(peaks[0] < peaks[1] && peaks[1] < peaks[2], peaks.join(' < '));
  assert.ok(peaks[2] > 1.2, 'a very bouncy ball rebounds clearly');
});
test('friction decides how far a pushed box slides', () => {
  const dist = (mu) => {
    const w = new PhysicsWorld(); const b = w.addBody({ id: 1, shape: 'cube', x: 0, y: 0.5, z: 0, rigidity: 100, friction: mu });
    settle(w, 0.3); b.v[0] = 4; b.wake(); const x0 = b.p[0]; settle(w, 3); return b.p[0] - x0;
  };
  const slippery = dist(0.05), grippy = dist(1.2);
  assert.ok(slippery > grippy * 1.5, `${slippery} vs ${grippy}`);
});
test('mass changes the outcome of a collision: a heavy block barely notices a light one', () => {
  const hit = (heavy) => {
    const w = new PhysicsWorld();
    const a = w.addBody({ id: 1, shape: 'cube', x: -1.5, y: 0.5, z: 0, rigidity: 100, mass: 1, friction: 0.1 });
    const b = w.addBody({ id: 2, shape: 'cube', x: 0.2, y: 0.5, z: 0, rigidity: 100, mass: heavy, friction: 0.1 });
    a.v[0] = 5; settle(w, 0.6); return b.v[0];
  };
  assert.ok(hit(1) > hit(20) * 2, 'the light target flies off faster');
});
test('density and mass are tied through volume', () => {
  const b = new PhysicsBody({ id: 1, shape: 'cube', mass: 2 });
  const d = b.density; b.setDensity(d * 2);
  assert.ok(Math.abs(b.mass - 4) < 1e-9);
  assert.equal(new PhysicsBody({ id: 2, isStatic: true }).density, Infinity);
});
test('elasticity makes a squashed soft body recover faster, rigidity 100 never deforms', () => {
  const recovery = (el) => {
    const w = new PhysicsWorld(); const b = w.addBody({ id: 1, shape: 'cube', x: 0, y: 0.5, z: 0, rigidity: 10, elasticity: el });
    settle(w, 0.5); b.strainScale = [1.25, 0.6, 1.25]; b.updateGeometry(); b.wake(); settle(w, 0.4);
    return Math.abs(b.strainScale[1] - 1);
  };
  assert.ok(recovery(1) < recovery(0.05), 'rubber is back closer to shape than putty');
  const { w, b } = drop({ shape: 'cube', rigidity: 100 }); settle(w, 3);
  assert.deepEqual(b.strainScale, [1, 1, 1]);
});
test('overrides can be cleared so the body follows rigidity again', () => {
  const b = new PhysicsBody({ id: 1, shape: 'cube', rigidity: 90, friction: 0.1 });
  assert.equal(b.material.friction, 0.1);
  assert.ok(b.setOverride('friction', null) && b.material.friction > 0.5);
  assert.equal(b.setOverride('nonsense', 1), false);
});
test('collisions are reported, and a paused world does not move', () => {
  const { w, b } = drop({ rigidity: 100 });
  settle(w, 2); const hits = w.drainImpacts();
  assert.ok(hits.length > 0 && hits[0].speed > 1 && w.drainImpacts().length === 0);
  const w2 = new PhysicsWorld(); const c = w2.addBody({ id: 1, shape: 'cube', y: 4 }); w2.paused = true; settle(w2, 1);
  assert.equal(c.p[1], 4);
});
test('an off-centre hit makes a box turn, and the angle round-trips to the scene', () => {
  const w = new PhysicsWorld();
  const a = w.addBody({ id: 1, shape: 'cube', x: 0, y: 0.5, z: 0, rigidity: 100, isStatic: true });
  const b = w.addBody({ id: 2, shape: 'cube', x: 0.9, y: 3, z: 0, rigidity: 100, mass: 1 });
  settle(w, 2);
  const e = qToEuler(b.q); assert.ok(Math.abs(e[2]) > 1.2 && b.p[0] > 1.2, `it tipped off the edge and came to rest on its side: ${e}`);
  for (const [y, p, r] of [[0.4, 0.2, -0.3], [-2, -0.5, 1.1], [3, 0.9, 0]]) {
    const e = qToEuler(qFromEuler(y, p, r)), q2 = qFromEuler(...e), q1 = qFromEuler(y, p, r);
    assert.ok(Math.abs(Math.abs(q1.reduce((s, v, i) => s + v * q2[i], 0)) - 1) < 1e-9);
  }
  assert.ok(a.isStatic);
});
test('scene objects carry the overrides, clamp them and accept old files without them', () => {
  const s = new Scene(); const o = s.find(s.add('cube', 0, 0, '#ffffff'));
  assert.equal(o.friction, null);
  o.friction = 9; o.restitution = -2; o.elasticity = 'x'; s.clamp(o);
  assert.equal(o.friction, 1.5); assert.equal(o.restitution, 0); assert.equal(o.elasticity, null);
  const s2 = new Scene(); s2.fromJSON({ version: 1, selected: -1, nextId: 2, objects: [{ id: 1, shape: 'cube', x: 0, y: 0.5, z: 0, yaw: 0, scale: 1, color: '#ffffff' }] });
  assert.equal(s2.objects[0].friction, null);
});

import { MATERIAL_PRESETS } from '../js/physics.js';
test('every material preset is within the allowed ranges', () => {
  for (const [k, m] of Object.entries(MATERIAL_PRESETS)) {
    assert.ok(m.rigidity >= 0 && m.rigidity <= 100 && m.friction >= 0 && m.friction <= 1.5 && m.restitution >= 0 && m.restitution <= 0.95 && m.elasticity >= 0 && m.elasticity <= 1 && m.density > 0, k);
  }
});
test('presets behave differently: rubber bounces, clay and steel do not, jelly squashes more than steel', () => {
  const bounce = (name) => {
    const m = MATERIAL_PRESETS[name]; const w = new PhysicsWorld();
    const b = w.addBody({ id: 1, shape: 'sphere', x: 0, y: 3, z: 0, rigidity: m.rigidity, friction: m.friction, restitution: m.restitution, elasticity: m.elasticity });
    let hit = false, peak = 0;
    for (let i = 0; i < 240; i++) { w.step(1 / 60); if (b.v[1] > 0.5) hit = true; if (hit) peak = Math.max(peak, b.p[1]); }
    return peak;
  };
  assert.ok(bounce('rubber') > 1.5 && bounce('clay') < 0.3 && bounce('steel') < bounce('rubber'));
  const squash = (name) => {
    const m = MATERIAL_PRESETS[name]; const w = new PhysicsWorld();
    w.addBody({ id: 1, shape: 'cube', x: 0, y: 0.7, z: 0, rigidity: m.rigidity, elasticity: m.elasticity });
    const heavy = w.addBody({ id: 2, shape: 'cube', x: 0, y: 2.5, z: 0, rigidity: 100, mass: 20 });
    let lo = 1; for (let i = 0; i < 180; i++) { w.step(1 / 60); lo = Math.min(lo, w.getBody(1).strainScale[1]); }
    return lo;
  };
  assert.ok(squash('jelly') < squash('steel') - 0.05, `${squash('jelly')} vs ${squash('steel')}`);
});
test('slow motion really slows the world, and an invalid scale is clamped', () => {
  const fall = (scale) => { const w = new PhysicsWorld(); w.timeScale = scale; const b = w.addBody({ id: 1, shape: 'cube', y: 5, z: 0, x: 0 }); for (let i = 0; i < 30; i++) w.step(1 / 60); return 5 - b.p[1]; };
  assert.ok(fall(0.25) < fall(1) * 0.3);
  assert.ok(fall(-5) > 0 && fall(NaN) > 0, 'a NaN scale falls back to normal speed');
  const w = new PhysicsWorld(); w.step(NaN); const b = w.addBody({ id: 1, shape: 'cube', y: 5, x: 0, z: 0 }); for (let i = 0; i < 30; i++) w.step(1 / 60); assert.ok(b.p[1] < 5, 'a NaN frame time does not freeze the world');
});
