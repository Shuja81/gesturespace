// Plays every puzzle level the way a hand would: grab with the physical constraint, drag, release, wait.
import { PhysicsWorld } from '../js/physics.js';
import { PuzzleManager, LEVELS } from '../js/puzzles.js';
import { Scene } from '../js/model.js';

export function newGame(index) {
  const scene = new Scene(), world = new PhysicsWorld(), puzzle = new PuzzleManager();
  puzzle.startLevel(index, scene, world);
  const t = { scene, world, puzzle, time: 0 };
  return t;
}
export function tick(g, seconds) {
  for (let i = 0; i < seconds * 60; i++) { g.world.step(1 / 60); g.puzzle.update(1 / 60, g.world); g.time += 1 / 60; if (g.puzzle.completed) break; }
}
/** Carry a body to (x, z) at a height that clears whatever is below, then let go. */
export function carry(g, index, x, z, { yaw, lift = 0, hold = 0.4 } = {}) {
  const id = g.puzzle.objectIds[index], b = g.world.getBody(id);
  const o = g.scene.find(id);
  const sx = b.p[0], sz = b.p[2];
  const clearance = Math.max(0, ...[...g.world.bodies.values()].filter((q) => q.id !== id).map((q) => q.aabbMax[1])) + b.half[1] + 0.1;
  const y0 = Math.max(b.p[1], clearance);
  g.world.grab.begin(b, [sx, y0, sz], yaw ?? o.yaw);
  for (let i = 1; i <= 40; i++) { g.world.grab.updateTarget([sx, b.p[1] + (y0 - b.p[1]) * Math.min(1, i / 30), sz], yaw ?? o.yaw); tick(g, 1 / 60); }  // lift first, as a person does
  const steps = 90;
  for (let i = 1; i <= steps; i++) {
    const f = i / steps;
    g.world.grab.updateTarget([sx + (x - sx) * f, y0, sz + (z - sz) * f], yaw ?? o.yaw);
    tick(g, 1 / 60);
  }
  // lower onto whatever is below
  let top = 0;
  for (const q of g.world.bodies.values()) if (q.id !== id && Math.abs(q.p[0] - x) < q.half[0] + b.half[0] * 0.8 && Math.abs(q.p[2] - z) < q.half[2] + b.half[2] * 0.8) top = Math.max(top, q.aabbMax[1]);
  const yEnd = top + b.half[1] + 0.03 + lift;
  for (let i = 1; i <= 30; i++) { g.world.grab.updateTarget([x, y0 + (yEnd - y0) * (i / 30), z], yaw ?? o.yaw); tick(g, 1 / 60); }
  tick(g, hold);
  g.world.grab.release(b);
  g.puzzle.recordMove();
}
export { LEVELS };

/** The intended solution of each level, played through the physical grab as a hand would. */
export const SOLUTIONS = {
  'sb-1': (g) => { carry(g, 0, -1.4, 0, { yaw: 0 }); carry(g, 1, 1.4, 0, { yaw: Math.PI / 4 }); },
  'rc-1': (g) => { g.world.getBody(g.puzzle.objectIds[0]).setRigidity(15); carry(g, 0, 0, -2.2); },
  'ps-1': (g) => { for (let i = 0; i < 3; i++) carry(g, i, 0, 0); },
  'gc-1': (g) => { carry(g, 0, 0, 0, { yaw: 0 }); carry(g, 1, 0, 0, { yaw: Math.PI / 4 }); carry(g, 2, 0, 0, { yaw: Math.PI / 4 }); },
  'rc-2': (g) => { g.world.getBody(g.puzzle.objectIds[0]).setRigidity(85); tick(g, 1); carry(g, 1, 0, 0); },
  'ps-2': (g) => { for (let i = 0; i < 4; i++) carry(g, i, 0, 0); },
  'bb-1': (g) => { carry(g, 0, 0, 0); tick(g, 1); g.puzzle.triggerTestLoad(g.scene, g.world); },
  'gc-2': (g) => { carry(g, 0, -1.15, 0, { yaw: 0.35 }); carry(g, 1, 1.15, 0, { yaw: -0.35 }); carry(g, 2, 0, 0, { yaw: 0 }); carry(g, 3, 0, 0, { yaw: 0 }); },
  'rc-3': (g) => { g.world.getBody(g.puzzle.objectIds[0]).setRigidity(15); carry(g, 0, 0, -2.2); tick(g, 1); g.world.getBody(g.puzzle.objectIds[0]).setRigidity(90); tick(g, 1); carry(g, 1, 0, -2.2); },
  'bb-2': (g) => { carry(g, 0, 0, 0); tick(g, 1); g.puzzle.triggerTestLoad(g.scene, g.world); },
};
export function playLevel(index) {
  const g = newGame(index);
  SOLUTIONS[LEVELS[index].id](g);
  tick(g, 12);
  return g;
}
