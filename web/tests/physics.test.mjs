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
