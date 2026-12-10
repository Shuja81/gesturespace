// Run: node --test web/tests/puzzle.test.mjs
// Every puzzle level is played through the same physical grab a hand uses, then checked for completion.
import test from 'node:test';
import assert from 'node:assert/strict';
import { PhysicsWorld } from '../js/physics.js';
import { fractionAt, scrubValue, fractionOf } from '../js/handui.js';
import { playLevel, newGame, tick, LEVELS } from './puzzle_play.mjs';

LEVELS.forEach((lv, i) => {
  test(`level ${lv.id} (${lv.title}) can be completed with the physical grab`, () => {
    const g = playLevel(i);
    assert.ok(g.puzzle.completed, `${lv.id}: ${g.puzzle.lastValidation.details}`);
    assert.ok(g.puzzle.lastResult.stars >= 1 && !g.puzzle.failed);
  });
});

test('a level cannot be won by doing nothing', () => {
  LEVELS.forEach((lv, i) => { const g = newGame(i); tick(g, 6); assert.ok(!g.puzzle.completed, lv.id); });
});
test('a tower of rigid cubes stands, and keeps standing after another cube is placed on top', () => {
  const w = new PhysicsWorld();
  w.addBody({ id: 100, isStatic: true, shape: 'cube', x: 0, y: 0.15, z: 0, half: [1.5, 0.15, 1.5] });
  const cubes = [0, 1, 2, 3].map((k) => w.addBody({ id: k + 1, shape: 'cube', x: 0, y: 1.0 + k * 1.4, z: 0, rigidity: 92 }));
  let fastest = 0;
  for (let i = 0; i < 360; i++) { w.step(1 / 60); fastest = Math.max(fastest, ...cubes.map((c) => Math.hypot(...c.v))); }
  assert.ok(fastest < 0.6, `nothing should jump: ${fastest}`);
  cubes.forEach((c, k) => { assert.ok(Math.abs(c.p[1] - (1.0 + k * 1.4)) < 0.05 && Math.hypot(c.p[0], c.p[2]) < 0.05, `cube ${k} stayed put`); });
});
test('a cube turned 45 degrees stays put on another instead of creeping off', () => {
  const w = new PhysicsWorld();
  w.addBody({ id: 1, shape: 'cube', x: 0, y: 0.7, z: 0, rigidity: 95 });
  const top = w.addBody({ id: 2, shape: 'cube', x: 0, y: 2.13, z: 0, yaw: Math.PI / 4, rigidity: 95 });
  for (let i = 0; i < 300; i++) w.step(1 / 60);
  assert.ok(Math.hypot(top.p[0], top.p[2]) < 0.05 && Math.abs(top.p[1] - 2.1) < 0.05);
});
test('removing what a sleeping body rests on wakes it, so it falls', () => {
  const w = new PhysicsWorld();
  const a = w.addBody({ id: 1, shape: 'cube', x: 0, y: 0.7, z: 0, rigidity: 95 });
  const b = w.addBody({ id: 2, shape: 'cube', x: 0, y: 2.1, z: 0, rigidity: 95 });
  for (let i = 0; i < 120; i++) w.step(1 / 60);
  assert.ok(a.sleeping && b.sleeping, 'a settled stack sleeps');
  w.removeBody(1);
  for (let i = 0; i < 90; i++) w.step(1 / 60);
  assert.ok(b.p[1] < 0.8, `the top cube fell to the floor: ${b.p[1]}`);
});

test('a hand scrubs a slider along its length, to the ends and in steps', () => {
  assert.equal(scrubValue({ min: 0, max: 100, step: 1 }, 0.5), 50);
  assert.equal(scrubValue({ min: 0, max: 100, step: 5 }, 0.52), 50);
  assert.equal(scrubValue({ min: 0, max: 100, step: 1 }, -3), 0);
  assert.equal(scrubValue({ min: 0, max: 100, step: 1 }, 7), 100);
  assert.equal(scrubValue({ min: 0, max: 1.5, step: 0.05 }, 0.4), 0.6);
  assert.equal(scrubValue({ min: 0, max: 100, step: 1 }, NaN), 0);
  assert.equal(scrubValue({ min: 5, max: 5 }, 0.5), 5);
});
test('wide number ranges such as mass are scaled logarithmically so small values stay reachable', () => {
  const mass = { min: 0.1, max: 100, step: 0.1 };
  assert.ok(scrubValue(mass, 0.5) < 5 && scrubValue(mass, 0.5) > 2, 'the middle of the slider is a few kg, not 50');
  assert.equal(scrubValue(mass, 0), 0.1); assert.equal(scrubValue(mass, 1), 100);
  assert.ok(Math.abs(fractionOf(mass, scrubValue(mass, 0.37)) - 0.37) < 0.03);
});
test('the ends of a control can be reached without leaving it', () => {
  assert.equal(fractionAt(100, 100, 200), 0); assert.equal(fractionAt(300, 100, 200), 1);
  assert.equal(fractionAt(200, 100, 200), 0.5); assert.equal(fractionAt(5, 100, 200), 0);
});
