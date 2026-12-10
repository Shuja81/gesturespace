// Seven short interactive lessons. Each one watches what the user does and completes itself.
// Research: onboarding built into the app, confirmed by action, always skippable.

export const LESSONS = [
  { title: 'Say hello', text: 'Hold your hand up so the camera can see it.', mouse: 'Or just move the mouse over the 3D view.', icon: 'hand' },
  { title: 'Move the pointer', text: 'Move your hand so the pointer sits inside the glowing ring.', mouse: 'Move the mouse onto the ring.', icon: 'pointer' },
  { title: 'Grab the cube', text: 'Touch your thumb and index finger together while the pointer is on the cube.', mouse: 'Press and hold the left button on the cube.', icon: 'pinch' },
  { title: 'Carry it', text: 'Keep pinching, move the cube onto the green ring, then open your fingers to let go.', mouse: 'Drag with the left button and release over the ring.', icon: 'drag' },
  { title: 'Turn it', text: 'Pinch the cube and turn your wrist, like turning a key. Tilting your hand works too.', mouse: 'Select the cube and press Q or E.', icon: 'twist', optional: true },
  { title: 'Undo', text: 'Made a mistake? Hold a thumbs-up for a moment to undo the last move.', mouse: 'Press Ctrl+Z.', icon: 'undo' },
  { title: 'You are ready', text: 'That is everything you need. Press Start. Open help any time with ?', mouse: '', icon: 'done' },
];

export const CURSOR_TARGET = [0.38, 0.42];
export const FLOOR_TARGET = [3.2, -1.3];

export class Tutorial {
  constructor() { this.active = false; this.step = 0; this.hold = 0; this.progress = 0; this.cubeId = -1; this.startUndo = 0; this.yaw0 = 0; this.advanced = false; }
  get last() { return this.step >= LESSONS.length - 1; }
  get cursorTarget() { return this.active && this.step === 1 ? CURSOR_TARGET : null; }
  get floorTarget() { return this.active && this.step === 3 ? FLOOR_TARGET : null; }

  start(scene, history, controller) {
    scene.clear(); history.clear();
    this.cubeId = scene.add('cube', -3, 0.8, '#7ea6ff');
    scene.add('sphere', -0.4, 1.6, '#f0707a');
    scene.add('cone', 1.0, -2.2, '#f5a25d');
    controller.sceneReplaced();
    this.active = true;
    this.enter(0, scene, history);
  }
  enter(step, scene, history) {
    this.step = Math.min(Math.max(step, 0), LESSONS.length - 1);
    this.hold = this.progress = 0;
    this.startUndo = history.undoStack.length;
    this.yaw0 = scene.find(this.cubeId)?.yaw ?? 0;
  }
  next(scene, history) { this.enter(this.step + 1, scene, history); this.advanced = true; }
  skip(scene, history) { if (this.active && !this.last) this.next(scene, history); }
  finish() { this.active = false; }
  takeAdvanced() { const a = this.advanced; this.advanced = false; return a; }

  update(present, dt, scene, history, controller) {
    if (!this.active || this.last) return;
    const cube = scene.find(this.cubeId);
    if (!cube) { this.finish(); return; }
    const holdFor = (cond, secs) => { this.hold = cond ? this.hold + dt : 0; this.progress = Math.min(1, this.hold / secs); return this.hold >= secs; };
    let done = false;
    switch (this.step) {
      case 0: done = holdFor(present, 0.8); break;
      case 1: done = holdFor(present && Math.hypot(controller.cursor[0] - CURSOR_TARGET[0], controller.cursor[1] - CURSOR_TARGET[1]) < 0.07, 0.7); break;
      case 2: done = controller.dragging && !controller.draggingCamera && scene.selected === this.cubeId; break;
      case 3: done = !controller.dragging && Math.hypot(cube.x - FLOOR_TARGET[0], cube.z - FLOOR_TARGET[1]) < 0.7; break;
      case 4: done = Math.abs(cube.yaw - this.yaw0) > 0.5; break;
      case 5: done = history.undoStack.length < this.startUndo; break;
    }
    if (done) this.next(scene, history);
  }
}
