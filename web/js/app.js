// GestureSpace web app: wires the tracker, gesture engine, scene model, 3D view and the UI together.
import { View3D } from './view3d.js';
import { Tracker } from './tracker.js';
import { GesturePipeline, Profile } from './gestures.js';
import { DemoDirector } from './synthetic.js';
import { Scene, History, Controller, PALETTE, SHAPES, composeMatrix, matrixToText, TRANSFORM_DEFAULTS } from './model.js';
import { Tutorial, LESSONS } from './tutorial.js';
import { ViewerView } from './viewer.js';
import { AccuracyTest, TEST_GESTURES, INSTRUCTIONS, OBSERVED, label as gestureLabel } from './accuracy.js';
import { PEN_COLOURS } from './viewer-core.js';
import { fractionAt, scrubValue } from './handui.js';
import { PhysicsWorld, qFromEuler, qToEuler, MATERIAL_PRESETS } from './physics.js';
import { rigidityMeta } from './rigidity.js';
import { PuzzleManager, LEVELS, GAME_MODES } from './puzzles.js';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const params = new URLSearchParams(location.search);

// ---------------------------------------------------------------- settings
const DEFAULTS = { smoothing: 0.35, dwellOn: true, dwell: 0.7, mirror: true, pip: true, snap: false, keys: true, contrast: false, theme: 'system', camera: '', tutorialDone: false, profile: null, filterMode: 'oneeuro', pinch: 0.28, bigCursor: false };
const store = {
  load() { try { return { ...DEFAULTS, ...JSON.parse(localStorage.getItem('gs.settings') || '{}') }; } catch { return { ...DEFAULTS }; } },
  save() { try { localStorage.setItem('gs.settings', JSON.stringify(settings)); } catch { /* private mode */ } },
};
const settings = store.load();
if (!['system', 'light', 'dark'].includes(settings.theme)) settings.theme = 'system';
const darkPreference = matchMedia('(prefers-color-scheme: dark)');
function applyTheme() {
  const dark = settings.theme === 'dark' || (settings.theme === 'system' && darkPreference.matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  $('meta[name="theme-color"]').content = dark ? '#000000' : '#F3F1EB';
}
applyTheme();
darkPreference.addEventListener('change', () => { if (settings.theme === 'system') applyTheme(); });
window.addEventListener('storage', event => {
  if (event.key !== 'gs.settings') return;
  const updated = store.load();
  if (!['system', 'light', 'dark'].includes(updated.theme)) updated.theme = 'system';
  Object.assign(settings, updated);
  applyTheme();
});

// ---------------------------------------------------------------- core objects
const scene = new Scene(), history = new History();
const view = new View3D($('#gl'));
const profile = new Profile({ ...(settings.profile || {}), smoothing: settings.smoothing, filter: settings.filterMode, pinchEnter: settings.pinch, pinchExit: settings.pinch + 0.14 });
const pipeline = new GesturePipeline(profile);
const tracker = new Tracker($('#video'));
const demo = new DemoDirector(undefined, profile);
const tutorial = new Tutorial();
let presetIdx = 0;
let viewMode = '3d';          // 3d | viewer
const vwCanvas = $('#vw');
const viewer = new ViewerView(vwCanvas, (c) => { const r = vwCanvas.getBoundingClientRect(); return [c[0] * innerWidth - r.left, c[1] * innerHeight - r.top]; }, (ev, v) => {
  if (ev === 'page') { updateViewerUI(); toast(viewer.core.img ? `${viewer.core.index + 1} of ${viewer.core.images.length}: ${viewer.core.img.name}` : ''); }
  else if (ev === 'fit') toast('Fitted to the screen');
  else if (ev === 'measured') toast(`Measured ${viewer.core.measureLabel(v)}${viewer.core.img.scale ? '' : '. Set its real length on the right'}`);
});

const ctl = new Controller(scene, history, view, (event, v) => {
  if (event === 'undo' || event === 'redo') toast(v ? (event === 'undo' ? 'Undo' : 'Redo') : `Nothing to ${event}`);
  else if (event === 'cancel') toast('Cancelled. It went back');
  else if (event === 'lost') toast('Tracking lost. The shape stayed where it was');
  else if (event === 'drop') chirp(520);
  else if (event === 'select') chirp(760);
});
const physics = new PhysicsWorld();
const puzzle = new PuzzleManager();
try { puzzle.loadProgress(JSON.parse(localStorage.getItem('gs.puzzleProgress') || '{}')); } catch { /* private mode */ }
let physicsDebug = false;
let puzzleGuide = false;

let mode = 'mouse';          // mouse | camera | demo
let orbitTool = false;
let demoStart = 0;
const mouse = { down: false, latch: false, pressPos: [0.5, 0.5], inside: false, pos: [0.5, 0.5], orbiting: false, last: [0, 0] };
const handUI = { downEl: null, hoverEl: null, dwell: 0, anchor: [0, 0], armed: true, progress: 0 };
let lastMsg = null, lastHandsRaw = [], fpsEMA = 60, slowSince = 0, darkSince = 0, lastBlink = 0;

// ---------------------------------------------------------------- small helpers
function toast(text) {
  const box = $('#toasts');
  const el = document.createElement('div');
  el.className = 'toast'; el.textContent = text;
  while (box.children.length > 2) box.firstChild.remove();
  box.append(el);
  setTimeout(() => el.classList.add('out'), 2200);
  setTimeout(() => el.remove(), 2600);
}
let audio = null;
function chirp(freq) {  // a tiny confirmation sound, only after the user has interacted with the page
  if (!settings.sound) return;
  try {
    audio ??= new (window.AudioContext || window.webkitAudioContext)();
    const o = audio.createOscillator(), g = audio.createGain();
    o.frequency.value = freq; g.gain.value = 0.04;
    o.connect(g).connect(audio.destination); o.start(); o.stop(audio.currentTime + 0.05);
  } catch { /* no audio */ }
}
function download(name, href) { const a = document.createElement('a'); a.href = href; a.download = name; document.body.append(a); a.click(); a.remove(); }
function pushEdit() { history.push(scene); }
let editKey = '', editAt = 0;
function edit(key, fn) {  // coalesce bursts of the same edit into one undo step
  const now = performance.now();
  if (key !== editKey || now - editAt > 700) pushEdit();
  editKey = key; editAt = now;
  fn();
  afterEdit();
}
function afterEdit() { ctl.sceneReplaced(); syncPhysicsFromScene(); scheduleSave(); simBaseline = scene.snapshot(); }

// ---------------------------------------------------------------- scene actions
const sel = () => scene.find(scene.selected);
function addShape(shape) {
  pushEdit();
  const n = scene.objects.length;
  const id = scene.add(shape, -5 + 1.9 * (n % 6), 3.2 - 2 * (Math.floor(n / 6) % 3), PALETTE[(n * 3 + 1) % PALETTE.length].hex);
  scene.selected = id;
  afterEdit(); toast(`Added a ${shape}`);
}
function undo() { ctl.cancel(); toast(history.undo(scene) ? 'Undo' : 'Nothing to undo'); afterEdit(); }
function redo() { ctl.cancel(); toast(history.redo(scene) ? 'Redo' : 'Nothing to redo'); afterEdit(); }
function removeSel() { if (!sel()) return toast('Select a shape first'); pushEdit(); scene.remove(scene.selected); afterEdit(); toast('Deleted'); }
function copySel() {
  if (!sel()) return toast('Select a shape first');
  pushEdit(); const id = scene.duplicate(scene.selected);
  if (id < 0) return toast('The workspace is full');
  scene.selected = id; afterEdit(); toast('Copied');
}
function nextColour() {
  const o = sel(); if (!o) return toast('Select a shape first');
  const i = PALETTE.findIndex((c) => c.hex === o.color);
  edit('colour', () => { o.color = PALETTE[(i + 1) % PALETTE.length].hex; });
}
function setPreset(i) { pushEdit(); presetIdx = i; scene.loadPreset(i); afterEdit(); toast(`Scene: ${['Showroom', 'Stack', 'Garden'][i]}`); }
function stepSize(f) { const o = sel(); if (!o) return; edit('size', () => { o.scale *= f; scene.clamp(o); }); }
function stepTurn(d) { const o = sel(); if (!o) return; edit('turn', () => { o.yaw += d; }); }
function stepLift(dy) {
  const o = sel(); if (!o) return;
  edit('lift', () => {
    o.y = Math.max(scene.restY(o), Math.min(6, o.y + dy));
    const b = physics.getBody(o.id);
    if (b) { b.p[1] = o.y; b.v[1] = 0; b.wake(); }
  });
}
function selectNext(dir = 1) {
  if (!scene.objects.length) return;
  const i = scene.objects.findIndex((o) => o.id === scene.selected);
  scene.selected = scene.objects[(i + dir + scene.objects.length) % scene.objects.length].id;
}

// ---------------------------------------------------------------- persistence, export, import
let saveTimer = 0;
function scheduleSave() { clearTimeout(saveTimer); saveTimer = setTimeout(() => { try { localStorage.setItem('gs.scene', JSON.stringify(scene.toJSON())); } catch { /* full or private */ } }, 400); }
function syncPhysicsFromScene() {
  const live = new Set(scene.objects.map((o) => o.id));
  for (const id of [...physics.bodies.keys()]) {
    if (!live.has(id) && !puzzle.envIds.includes(id)) physics.removeBody(id);
  }
  for (const o of scene.objects) {
    let body = physics.getBody(o.id);
    if (!body) {
      body = physics.addBody({
        id: o.id,
        shape: o.shape,
        x: o.x,
        y: o.y,
        z: o.z,
        yaw: o.yaw,
        pitch: o.pitch,
        roll: o.roll,
        scale: o.scale,
        sx: o.sx,
        sy: o.sy,
        sz: o.sz,
        half: o.half,
        mass: o.mass,
        friction: o.friction, restitution: o.restitution, elasticity: o.elasticity,
        rigidity: o.rigidity ?? 85,
        rigidityLocked: !!o.rigidityLocked,
      });
    } else {
      body.setRigidity(o.rigidity ?? body.rigidity);
      body.setMass(o.mass ?? body.mass);
      for (const k of ['friction', 'restitution', 'elasticity']) body.setOverride(k, o[k]);
      body.rigidityLocked = !!o.rigidityLocked;
      // The scene's angles are the user's; the body's orientation is the physics'. Adopt the scene's only when the user changed them.
      const last = body.lastEuler;
      const edited = !last || Math.abs((o.yaw || 0) - last[0]) > 1e-4 || Math.abs((o.pitch || 0) - last[1]) > 1e-4 || Math.abs((o.roll || 0) - last[2]) > 1e-4;
      if (edited || (ctl.dragging && scene.selected === o.id)) { body.q = qFromEuler(o.yaw || 0, o.pitch || 0, o.roll || 0); body.w = [0, 0, 0]; body.wake(); }
      if (simPaused) { body.p = [o.x, o.y, o.z]; body.prevP = [...body.p]; body.v = [0, 0, 0]; body.updateAABB(); }
    }
  }
}
function restoreScene() {
  if (params.has('fresh')) return false;
  try { const raw = localStorage.getItem('gs.scene'); return raw ? scene.fromJSON(JSON.parse(raw)) && scene.objects.length > 0 : false; } catch { return false; }
}
function savePng() { download('gesturespace.png', view.screenshot()); toast('Picture saved'); }
function saveFile() {
  const blob = new Blob([JSON.stringify(scene.toJSON(), null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob); download('gesturespace-scene.json', url); setTimeout(() => URL.revokeObjectURL(url), 1000); toast('Scene saved to a file');
}
async function openFile(file) {
  try {
    if (file.size > 2e6) throw new Error('big');
    const data = JSON.parse(await file.text());
    const probe = new Scene();
    if (!probe.fromJSON(data)) throw new Error('bad');
    pushEdit(); scene.fromJSON(data); afterEdit(); toast('Scene opened');
  } catch { toast('That file is not a GestureSpace scene'); }
}
async function importModel(buffer) {
  try {
    if (buffer.byteLength > 30e6) throw new Error('too big');
    const THREE = await import('three');
    const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
    const gltf = await new Promise((res, rej) => new GLTFLoader().parse(buffer, '', res, rej));
    const root = gltf.scene;
    const box = new THREE.Box3().setFromObject(root), size = box.getSize(new THREE.Vector3()), centre = box.getCenter(new THREE.Vector3());
    const k = 1.4 / Math.max(size.x, size.y, size.z, 1e-6);
    root.position.sub(centre);
    const wrap = new THREE.Group(); wrap.add(root); wrap.scale.setScalar(k);
    const outer = new THREE.Group(); outer.add(wrap);
    const key = `m${Date.now() % 1e9}`;
    view.addModel(key, outer);
    pushEdit();
    const id = scene.add('model', 0, 0, '#EAEFF5', { half: [size.x * k / 2, size.y * k / 2, size.z * k / 2].map((v) => Math.max(v, 0.1)), modelKey: key });
    scene.selected = id; afterEdit(); toast('Model added. Grab it like any shape');
  } catch { toast('Could not read that model. Try a .glb file'); }
}

// ---------------------------------------------------------------- camera and demo
async function startCamera() {
  if (tracker.running) return;
  setNotice('Starting the camera and loading the hand model...');
  try {
    await tracker.start(settings.camera);
    mode = 'camera'; demoStop();
    $('#app').dataset.mode = 'camera';
    refreshCameraList();
    toast(`Camera on (${tracker.delegate})`);
    if (!settings.tutorialDone && !tutorial.active) startLessons();
  } catch (e) {
    toast(e.message || 'The camera could not start');
    mode = 'mouse';
  }
  setNotice('');
  syncModeUI();
}
function stopCamera() { tracker.stop(); if (mode === 'camera') mode = 'mouse'; lastMsg = null; syncModeUI(); toast('Camera off'); }
function demoStart_() { if (tracker.running) stopCamera(); mode = 'demo'; demoStart = performance.now() / 1000; pipeline.setProfile(profile); syncModeUI(); toast('Demo: a pretend hand shows every move'); }
function demoStop() { if (mode === 'demo') { mode = tracker.running ? 'camera' : 'mouse'; syncModeUI(); } }
function syncModeUI() {
  $('#app').dataset.mode = mode;
  $('#hand-dock').hidden = !(tracker.running || mode === 'demo');
  const camLabel = tracker.running ? 'Camera off' : 'Use camera';
  const demoLabel = mode === 'demo' ? 'Stop demo' : 'Watch demo';
  $('#btn-camera span').textContent = camLabel;
  $('#btn-camera').title = camLabel;
  $('#btn-camera').setAttribute('aria-label', camLabel);
  $('#btn-demo span').textContent = demoLabel;
  $('#btn-demo').title = demoLabel;
  $('#btn-demo').setAttribute('aria-label', demoLabel);
  $('#pip').hidden = !(settings.pip && (tracker.running || mode === 'demo'));
  $('#pip').classList.toggle('mirror', settings.mirror);
  $('#video').style.visibility = tracker.running ? 'visible' : 'hidden';
  $('#chip-hand').hidden = $('#chip-fps').hidden = mode === 'mouse';
}
async function refreshCameraList() {
  const sel_ = $('#set-camera'); const cams = await tracker.cameras();
  sel_.replaceChildren(new Option('Default camera', ''), ...cams.map((c, i) => new Option(c.label || `Camera ${i + 1}`, c.deviceId)));
  sel_.value = settings.camera;
}
let noticeText = '';
function setNotice(t) { noticeText = t; const n = $('#notice'); n.textContent = t; n.hidden = !t; }

// ---------------------------------------------------------------- calibration
let calib = null;
function startCalibration() {
  if (mode === 'mouse') return toast('Turn on the camera first');
  $('#dlg-settings').close();
  calib = { t0: performance.now(), xs: [], ys: [], rolls: [] };
  toast('Calibration: sweep your open hand slowly to all four corners');
}
function finishCalibration() {
  const { xs, ys, rolls } = calib; calib = null; setNotice('');
  if (xs.length < 30) return toast('I could not see your hand. Try again in better light');
  const q = (a, p) => [...a].sort((x, y) => x - y)[Math.floor(p * (a.length - 1))];
  const l = q(xs, 0.03), r = q(xs, 0.97), t = q(ys, 0.03), b = q(ys, 0.97);
  if (r - l < 0.2 || b - t < 0.2) return toast('Your reach looked very small. Move your hand more and try again');
  const neutral = [...rolls].sort((x, y) => x - y)[Math.floor(rolls.length / 2)] ?? 0;  // the user's relaxed wrist angle
  Object.assign(profile, { left: l, right: r, top: t, bottom: b, neutralRoll: neutral });
  settings.profile = { left: l, right: r, top: t, bottom: b, neutralRoll: neutral }; store.save(); pipeline.refresh();
  toast('Calibrated to your reach and resting wrist angle');
}

// ---------------------------------------------------------------- lessons
function startLessons() {
  tutorial.start(scene, history, ctl); presetIdx = -1;
  $('#lesson').hidden = false; renderLesson();
}
function endLessons(done) {
  tutorial.finish(); $('#lesson').hidden = true; $('#ring-target').hidden = true; view.setRing(null);
  settings.tutorialDone = true; store.save();
  scene.loadPreset(0); presetIdx = 0; history.clear(); ctl.sceneReplaced(); scheduleSave();
  toast(done ? 'You are ready. Have fun!' : 'Lessons closed. Reopen them from the Learn button');
}
function renderLesson() {
  const L = LESSONS[tutorial.step];
  $('#lesson-step').textContent = `Lesson ${tutorial.step + 1} of ${LESSONS.length}${L.optional ? ' (optional)' : ''}`;
  $('#lesson-title').textContent = L.title;
  $('#lesson-text').textContent = L.text;
  $('#lesson-mouse').textContent = L.mouse ? `Mouse: ${L.mouse}` : '';
  $('#lesson-icon').innerHTML = `<use href="#i-${L.icon}"/>`;
  $('#lesson-dots').replaceChildren(...LESSONS.map((_, i) => Object.assign(document.createElement('i'), { className: i < tutorial.step ? 'done' : i === tutorial.step ? 'now' : '' })));
  $('#lesson-skip').hidden = $('#lesson-exit').hidden = tutorial.last;
  $('#lesson-done').hidden = !tutorial.last;
}

// ---------------------------------------------------------------- input -> controller frame
const UI_SELECTOR = '[data-ui], .lesson, dialog, .palette, .topbar';
const CLICKABLE = 'button, a[href], summary, select, label.check, [role="option"], [data-click]';
const SCRUB = 'input[type="range"], input[type="number"]';
function elementAt(c) { return document.elementFromPoint(c[0] * innerWidth, c[1] * innerHeight); }

function buildFrame(dt, now) {
  let msg = null;
  if (mode === 'camera' && tracker.running) {
    lastHandsRaw = tracker.detect(now * 1000);
    msg = pipeline.process(lastHandsRaw, now, tracker.aspect, settings.mirror);
  } else if (mode === 'demo') {
    lastHandsRaw = demo.hands(now - demoStart);
    msg = pipeline.process(lastHandsRaw, now, 4 / 3, true);
  }
  lastMsg = msg;
  if (calib && msg?.raw) { calib.xs.push(msg.raw[0]); calib.ys.push(msg.raw[1]); if (msg.rawRoll !== null) calib.rolls.push(msg.rawRoll); }
  const hand = !!msg && msg.handDetected && msg.confidence >= 0.4;
  if (hand) {
    const cursor = [msg.x, msg.y];
    const el = elementAt(cursor);
    return { hand: true, msg, frame: { present: true, mouse: false, gesture: msg.gesture, cursor, pinch: msg.pinch, rotation: msg.rotation, hasTwo: msg.twoHandDistance !== null, secondPinch: msg.secondPinch, twoDist: msg.twoHandDistance ?? 0, overUI: !!el?.closest(UI_SELECTOR) || !!handUI.scrub }, el };
  }
  if (mode !== 'demo' && (mouse.inside || mouse.down)) {
    // A press is held for at least one frame at the position where it happened, so even a very quick click lands on the right shape.
    const latched = mouse.latch;
    mouse.latch = false;
    return { hand: false, msg, frame: { present: true, mouse: true, gesture: 'NONE', cursor: latched ? mouse.pressPos : mouse.pos, pinch: mouse.down || latched, rotation: 0, hasTwo: false, secondPinch: false, twoDist: 0, overUI: false }, el: null };
  }
  return { hand: false, msg, frame: { present: false }, el: null };
}

/** A native drop-down cannot be opened by a hand, so a hand opens this big list of buttons instead. */
const handMenu = Object.assign(document.createElement('div'), { id: 'hand-menu', className: 'hand-menu' });
handMenu.setAttribute('popover', 'manual'); handMenu.setAttribute('data-ui', ''); handMenu.setAttribute('role', 'listbox');
document.body.append(handMenu);
function closeHandMenu() { try { handMenu.hidePopover(); } catch { /* already closed */ } }
function openHandMenu(select) {
  const title = Object.assign(document.createElement('p'), { textContent: select.getAttribute('aria-label') || 'Choose one' });
  const options = [...select.options].map((opt) => {
    const b = Object.assign(document.createElement('button'), { type: 'button', className: 'btn hand-opt', textContent: opt.textContent });
    b.setAttribute('role', 'option'); b.setAttribute('aria-selected', String(opt.value === select.value));
    b.addEventListener('click', () => { select.value = opt.value; select.dispatchEvent(new Event('change', { bubbles: true })); closeHandMenu(); });
    return b;
  });
  const close = Object.assign(document.createElement('button'), { type: 'button', className: 'btn', textContent: 'Close' });
  close.addEventListener('click', closeHandMenu);
  handMenu.replaceChildren(title, ...options, close);
  try { handMenu.showPopover(); } catch { /* already open */ }
}
function activate(t) { if (t.tagName === 'SELECT') openHandMenu(t); else t.click(); }

/** Pinch a slider or number box and move sideways to set it; release to let go. */
function scrubTo(el, px) {
  const r = el.getBoundingClientRect();
  const v = scrubValue({ min: el.min, max: el.max, step: el.step || 1 }, fractionAt(px, r.left, r.width));
  if (String(v) === el.value) return;
  el.value = String(v);
  if (el.type === 'range') el.dispatchEvent(new Event('input', { bubbles: true }));
  else el.dispatchEvent(new Event('input', { bubbles: true }));
}
function endScrub() {
  const el = handUI.scrub; handUI.scrub = null;
  if (el) el.dispatchEvent(new Event('change', { bubbles: true }));
}
let scrubTold = false;

/** Pinch or rest a hand on any control and it clicks. Sliders and number boxes are pinched and slid. Rest time is adjustable. */
function handOverUI(hand, frame, el, dt) {
  const target = hand && frame.overUI ? el?.closest(`${CLICKABLE}, ${SCRUB}`) : null;
  if (handUI.hoverEl !== target) { handUI.hoverEl?.classList.remove('hand-hover'); target?.classList.add('hand-hover'); handUI.hoverEl = target; }
  const scrubbable = !!target?.matches(SCRUB) && !target.disabled;
  if (scrubbable && !scrubTold) { scrubTold = true; toast('Pinch the slider and move your hand sideways'); }
  if (!hand && handUI.scrub) endScrub();
  if (hand) {
    if (frame.pinch && !handUI.wasPinch) { handUI.downEl = target; if (scrubbable) handUI.scrub = target; }
    if (frame.pinch && handUI.scrub) scrubTo(handUI.scrub, frame.cursor[0] * innerWidth);
    if (!frame.pinch && handUI.wasPinch) {
      if (handUI.scrub) endScrub();
      else if (handUI.downEl && handUI.downEl === target) { activate(target); handUI.armed = false; }
    }
    if (!frame.pinch) handUI.downEl = null;
    handUI.wasPinch = frame.pinch;
  }
  const px = [frame.cursor?.[0] * innerWidth, frame.cursor?.[1] * innerHeight];
  if (target && !scrubbable && !frame.pinch && settings.dwellOn) {
    if (Math.hypot(px[0] - handUI.anchor[0], px[1] - handUI.anchor[1]) > 14) { handUI.anchor = px; handUI.dwell = 0; handUI.armed = true; }
    else if (handUI.armed) handUI.dwell += dt;
    handUI.progress = Math.min(1, handUI.dwell / settings.dwell);
    if (handUI.dwell >= settings.dwell) { activate(target); handUI.dwell = 0; handUI.armed = false; handUI.progress = 0; }
  } else { handUI.dwell = 0; handUI.progress = 0; if (!target) handUI.armed = true; }
}

// ---------------------------------------------------------------- per-frame UI
let uiKey = '';
function updateUI(res, fps) {
  const { hand, msg, frame } = res;
  // chips
  const ci = $('#chip-input');
  ci.className = `chip ${mode === 'mouse' ? '' : 'ok'}`;
  ci.lastElementChild.textContent = mode === 'camera' ? `Camera${tracker.delegate ? ' · ' + tracker.delegate : ''}` : mode === 'demo' ? 'Demo' : 'Mouse';
  const ch = $('#chip-hand');
  ch.className = `chip ${hand ? 'ok' : 'warn'}`;
  ch.lastElementChild.textContent = hand ? msg.gesture.replace('_', ' ').toLowerCase().replace(/^./, (c) => c.toUpperCase()) : 'No hand';
  $('#chip-fps span').textContent = `${Math.round(fps)} fps`;
  $('#chip-cam').hidden = !tracker.running;
  const cs = $('#chip-state');
  cs.hidden = viewMode === 'viewer' || mode === 'mouse';
  const stateName = { idle: 'IDLE', hover: 'HOVER', selected: 'SELECTED', dragging: 'DRAGGING', released: 'RELEASED', lost: 'TRACKING LOST' }[ctl.state] || 'IDLE';
  cs.className = `chip ${ctl.state === 'lost' ? 'bad' : ctl.state === 'dragging' ? 'ok' : ''}`;
  cs.firstElementChild.textContent = stateName;

  // coach bar
  let h = viewMode === 'viewer' ? viewer.core.hint() : ctl.hint();
  if (frame.mouse && h.text === 'Pinch to grab') h = { icon: 'drag', text: 'Click and drag to move' };
  if (frame.mouse && h.text.startsWith('Selected')) h = { icon: 'drag', text: 'Selected. Drag it to move it, or use the panel on the right' };
  if (!frame.present && mode === 'camera') h = { icon: 'hand', text: 'Show your hand to the camera' };
  if (mode === 'demo') h = { icon: 'play', text: 'Demo: watch what each move does. Click anywhere to try it yourself' };
  $('#coach-text').textContent = h.text;
  $('#coach-icon').innerHTML = `<use href="#i-${h.icon}"/>`;

  // notices (darkness, distance, slowness)
  let note = noticeText;
  if (calib) { const left = Math.max(0, 8 - (performance.now() - calib.t0) / 1000); note = `Calibrating: sweep your open hand to all four corners (${Math.ceil(left)} s)`; if (left <= 0) finishCalibration(); }
  else if (mode === 'camera') {
    if (tracker.brightness >= 0 && tracker.brightness < 0.16) { darkSince ||= performance.now(); if (performance.now() - darkSince > 2000) note = 'It is quite dark. Turn on a light or face a window'; } else darkSince = 0;
    if (!note && hand && msg.handScale > 0 && msg.handScale < 0.07) note = 'Move your hand a little closer to the camera';
    if (!note && hand && msg.handScale > 0.5) note = 'Move your hand back a little';
    if (!note && fps < 18) { slowSince ||= performance.now(); if (performance.now() - slowSince > 3000) note = 'Tracking is slow here. Close other tabs or turn off the preview'; } else slowSince = 0;
  }
  if (note !== ($('#notice').textContent || '') || $('#notice').hidden === !note) { $('#notice').textContent = note; $('#notice').hidden = !note; }

  // inspector, buttons (only when something changed)
  const o = sel();
  const key = JSON.stringify([scene.selected, o && [o.color, o.scale.toFixed(2), o.yaw.toFixed(2), o.shape, o.rigidity ?? 85, o.mass ?? 1, o.friction, o.restitution, o.elasticity, o.rigidityLocked ? 1 : 0, ...['x', 'y', 'z', 'pitch', 'roll', 'sx', 'sy', 'sz', 'shear'].map((k) => (o[k] ?? 0).toFixed(2))], history.canUndo, history.canRedo, presetIdx, scene.objects.length]);
  if (key !== uiKey) {
    uiKey = key;
    $('#obj-empty').hidden = !!o; $('#obj-panel').hidden = !o;
    $('#card-transform').hidden = !o; if (o) refreshTransform(o);
    if (o) {
      $('#obj-title').textContent = o.shape === 'model' ? 'Imported model' : o.shape;
      $('#swatches').hidden = o.shape === 'model';
      $$('.swatch').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.hex === o.color)));
      $('#size-val').textContent = `${o.scale.toFixed(2)}×`;
      $('#rot-val').textContent = `${Math.round(((((o.yaw * 180) / Math.PI) % 360) + 540) % 360 - 180)}°`;
      $('#y-val').textContent = o.y.toFixed(2);
      const meta = rigidityMeta(o.rigidity ?? 85);
      $('#rigidity-slider').value = String(meta.value);
      $('#rigidity-slider').disabled = !!o.rigidityLocked;
      $('#rigidity-value').textContent = String(meta.value);
      $('#rigidity-label').textContent = o.rigidityLocked ? 'Locked for this puzzle level.' : `${meta.label} - ${meta.summary}`;
      const tierEl = $('#rigidity-tier');
      if (tierEl) { tierEl.textContent = o.rigidityLocked ? `${meta.label} (Locked)` : meta.label; tierEl.dataset.tier = meta.tier; }
      $('#mass-input').value = String(o.mass ?? 1);
      showProps(o);
    }
    const ss = $('#status-scene');
    if (ss) ss.textContent = `${scene.objects.length} object${scene.objects.length === 1 ? '' : 's'}${o ? ` · Selected: ${o.shape}` : ''}`;
    $('#btn-undo').disabled = !history.canUndo; $('#btn-redo').disabled = !history.canRedo;
    $$('.seg-btn').forEach((b) => b.setAttribute('aria-pressed', String(Number(b.dataset.preset) === presetIdx)));
    if (viewMode === 'game') renderGameObjects();
  }

  // hand cursor
  const cur = $('#cursor');
  cur.hidden = !hand;
  if (hand) {
    cur.style.transform = `translate(${frame.cursor[0] * innerWidth}px, ${frame.cursor[1] * innerHeight}px)`;
    cur.style.setProperty('--pinch', msg.pinchStrength.toFixed(2));
    cur.style.setProperty('--dwell', handUI.progress.toFixed(2));
    cur.classList.toggle('grab', viewMode === 'viewer' ? !!viewer.core.drag : ctl.dragging);
    cur.classList.toggle('over', frame.overUI || ctl.hover >= 0);
    cur.classList.toggle('lost', ctl.state === 'lost');
  }
  $('#gl').classList.toggle('grabbing', ctl.dragging);

  // lesson or puzzle guide ring
  const ct = tutorial.cursorTarget, rt = $('#ring-target');
  rt.hidden = !ct;
  if (ct) { const r = $('#stage').getBoundingClientRect(); rt.style.left = `${ct[0] * innerWidth - r.left}px`; rt.style.top = `${ct[1] * innerHeight - r.top}px`; }
  if (tutorial.active) view.setRing(tutorial.floorTarget);
  else if (viewMode === 'game' && puzzle.active && puzzleGuide) view.setRing(computePuzzleGuideTarget());
  else view.setRing(null);
  drawSkeleton();
}

function drawSkeleton() {
  const pip = $('#pip'); if (pip.hidden) return;
  const cv = $('#skeleton'), w = pip.clientWidth, h = pip.clientHeight;
  if (cv.width !== w) { cv.width = w; cv.height = h; }
  const c = cv.getContext('2d'); c.clearRect(0, 0, w, h);
  const bones = [[0, 1], [1, 2], [2, 3], [3, 4], [0, 5], [5, 6], [6, 7], [7, 8], [5, 9], [9, 10], [10, 11], [11, 12], [9, 13], [13, 14], [14, 15], [15, 16], [13, 17], [17, 18], [18, 19], [19, 20], [0, 17]];
  c.lineWidth = 2.5; c.strokeStyle = lastMsg?.pinch ? '#39856A' : '#315CDB';
  for (const hand of lastHandsRaw) {
    for (const [a, b] of bones) { c.beginPath(); c.moveTo(hand.points[a][0] * w, hand.points[a][1] * h); c.lineTo(hand.points[b][0] * w, hand.points[b][1] * h); c.stroke(); }
    c.fillStyle = '#EAEFF5'; for (const p of hand.points) { c.beginPath(); c.arc(p[0] * w, p[1] * h, 2.4, 0, 7); c.fill(); }
  }
  $('#pip-note').textContent = mode === 'demo' ? 'Demo hand' : tracker.running ? `${tracker.inferenceMs.toFixed(0)} ms per frame` : '';
}

// ---------------------------------------------------------------- main loop
let prev = performance.now() / 1000;
function frameLoop() {
  try { tick(); } catch (err) {  // one bad frame must never freeze the whole app
    if (!frameLoop.failed) { frameLoop.failed = true; console.error(err); toast('Something went wrong. Reload the page if it stays stuck'); }
  }
  requestAnimationFrame(frameLoop);
}
function tick() {
  const now = performance.now() / 1000, dt = Math.min(0.1, now - prev); prev = now;
  fpsEMA = 0.95 * fpsEMA + 0.05 / Math.max(dt, 1e-3);
  ctl.snap = settings.snap;
  const res = buildFrame(dt, now);
  handOverUI(res.hand, res.frame, res.el, dt);
  if (acc) { if (!acc.done) acc.update(dt, res.hand ? res.msg.gesture : 'NONE'); renderAccuracy(); }
  const f = !$('#acc').hidden ? { present: false } : res.frame;
  if (viewMode === 'viewer') {
    viewer.core.update(f, dt); viewer.render(); updateUI(res, fpsEMA);
    return;
  }
  ctl.update(f, dt);
  if (tutorial.active) {
    tutorial.update(!!f.present, dt, scene, history, ctl);
    if (tutorial.takeAdvanced()) { renderLesson(); toast('Nice!'); chirp(990); }
  }
  syncPhysicsFromScene();
  if (ctl.dragging && scene.selected >= 0) {
    const o = sel();
    const body = o ? physics.getBody(o.id) : null;
    if (body) {
      let targetY = Math.max(o.y, scene.restY(o));
      for (const other of physics.bodies.values()) {
        if (other.id === body.id) continue;
        if (Math.abs(o.x - other.p[0]) < (other.half[0] + body.half[0]) * 0.85 &&
            Math.abs(o.z - other.p[2]) < (other.half[2] + body.half[2]) * 0.85) {
          targetY = Math.max(targetY, other.aabbMax[1] + body.half[1] + 0.04);
        }
      }
      if (!physics.grab.active || physics.grab.grabbedId !== body.id) physics.grab.begin(body, [o.x, targetY, o.z], o.yaw);
      else physics.grab.updateTarget([o.x, targetY, o.z], o.yaw);
    }
  } else if (physics.grab.active) {
    physics.grab.release(physics.getBody(physics.grab.grabbedId));
  }
  physics.paused = simPaused;
  physics.step(dt);
  for (const hit of physics.drainImpacts()) showImpact(hit);
  if (!simPaused) for (const o of scene.objects) {
    const body = physics.getBody(o.id);
    if (!body) continue;
    if (ctl.dragging && scene.selected === o.id) { o.y = body.p[1]; continue; }
    o.x = body.p[0];
    o.y = body.p[1];
    o.z = body.p[2];
    const e = qToEuler(body.q);  // tumbling from collisions is shown, not discarded
    o.yaw = e[0]; o.pitch = e[1]; o.roll = e[2];
    body.lastEuler = e;
  }
  if (puzzle.active) {
    const result = puzzle.update(dt, physics);
    const statusEl = $('#puzzle-status');
    statusEl.textContent = puzzle.completed
      ? `Completed — ${puzzle.lastResult.score} pts (${puzzle.lastResult.stars} ★)`
      : puzzle.failed
        ? `Failed — ${puzzle.failReason}`
        : puzzle.lastValidation.details;
    statusEl.dataset.state = puzzle.completed ? 'ok' : puzzle.failed ? 'fail' : puzzle.lastValidation.valid ? 'ok' : 'neutral';
    updateGameHUD();
    if (result) {
      try { localStorage.setItem('gs.puzzleProgress', JSON.stringify(puzzle.progressStore)); } catch { /* private mode */ }
      refreshPuzzleSelect();
      toast(`Puzzle complete: ${result.score} points`);
    }
  }
  view.syncPuzzle(puzzle);
  view.sync(scene, { hover: ctl.dragging ? -1 : ctl.hover, selected: scene.selected, dragging: ctl.dragging && !ctl.draggingCamera, scaling: ctl.scaling }, physics);
  view.render(now);
  updateUI(res, fpsEMA);
  if (ctl.stats.commits !== lastCommits) { lastCommits = ctl.stats.commits; simBaseline = scene.snapshot(); if (puzzle.active) puzzle.recordMove(); scheduleSave(); }
}
let lastCommits = 0;

// ---------------------------------------------------------------- pointer, keyboard
const canvas = $('#gl');
const norm = (e) => [e.clientX / innerWidth, e.clientY / innerHeight];
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
canvas.addEventListener('pointerdown', (e) => {
  if (mode === 'demo') demoStop();
  canvas.setPointerCapture(e.pointerId);
  mouse.pos = norm(e); mouse.inside = true;
  if (e.button === 0 && !e.altKey && !e.shiftKey && !orbitTool) { mouse.down = true; mouse.latch = true; mouse.pressPos = norm(e); }
  else { mouse.orbiting = true; mouse.last = [e.clientX, e.clientY]; }
});
canvas.addEventListener('pointermove', (e) => {
  mouse.pos = norm(e); mouse.inside = true;
  if (mouse.orbiting) { view.orbit(-(e.clientX - mouse.last[0]) * 0.006, (e.clientY - mouse.last[1]) * 0.005); mouse.last = [e.clientX, e.clientY]; }
});
const release = () => { mouse.down = false; mouse.orbiting = false; };
canvas.addEventListener('pointerup', release); canvas.addEventListener('pointercancel', release);
canvas.addEventListener('pointerleave', () => { if (!mouse.down) mouse.inside = false; });
canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  const f = Math.pow(1.1, -e.deltaY / 100);
  if (ctl.dragging && !ctl.draggingCamera) ctl.nudgeScale(f); else view.zoom(1 / f);
}, { passive: false });

// the viewer shares the mouse state with the 3D view
vwCanvas.addEventListener('contextmenu', (e) => e.preventDefault());
vwCanvas.addEventListener('pointerdown', (e) => {
  if (mode === 'demo') demoStop();
  vwCanvas.setPointerCapture(e.pointerId);
  mouse.pos = norm(e); mouse.inside = true;
  if (e.button === 0 && !e.altKey && !e.shiftKey && !orbitTool) { mouse.down = true; mouse.latch = true; mouse.pressPos = norm(e); }
  else { mouse.orbiting = true; mouse.last = [e.clientX, e.clientY]; }
});
vwCanvas.addEventListener('pointermove', (e) => {
  mouse.pos = norm(e); mouse.inside = true;
  if (mouse.orbiting) { const v = viewer.core.view; v.tx += e.clientX - mouse.last[0]; v.ty += e.clientY - mouse.last[1]; viewer.core.userView = true; mouse.last = [e.clientX, e.clientY]; }
});
vwCanvas.addEventListener('pointerup', release); vwCanvas.addEventListener('pointercancel', release);
vwCanvas.addEventListener('pointerleave', () => { if (!mouse.down) mouse.inside = false; });
vwCanvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  const r = vwCanvas.getBoundingClientRect();
  viewer.core.zoomAt(Math.pow(1.1, -e.deltaY / 100), e.clientX - r.left, e.clientY - r.top);
}, { passive: false });

const COMMANDS = [
  { name: 'Test gesture recognition accuracy', run: openAccuracy },
  { name: 'Flip the selected shape left to right (mirror X)', run: () => { const o = sel(); o ? setTransform('sx', -o.sx) : toast('Select a shape first'); } },
  { name: 'Flip the selected shape up and down (mirror Y)', run: () => { const o = sel(); o ? setTransform('sy', -o.sy) : toast('Select a shape first'); } },
  { name: 'Reset the selected shape to its original form', run: () => { const o = sel(); if (o) { edit('tf-reset', () => { Object.assign(o, TRANSFORM_DEFAULTS, { scale: 1 }); scene.clamp(o); }); toast('Shape reset'); } else toast('Select a shape first'); } },
  { name: 'Viewer: flip left to right', run: () => { setViewMode('viewer'); viewer.core.flip('x'); updateViewerUI(); } },
  { name: 'Viewer: flip top to bottom', run: () => { setViewMode('viewer'); viewer.core.flip('y'); updateViewerUI(); } },
  { name: 'Switch to the touchless viewer', run: () => setViewMode('viewer') },
  { name: 'Switch to the 3D workspace', run: () => setViewMode('3d') },
  { name: 'Open pictures in the viewer', run: () => { setViewMode('viewer'); $('#file-pics').click(); } },
  { name: 'Viewer: next picture', keys: 'Right', run: () => { setViewMode('viewer'); viewer.core.next(); } },
  { name: 'Viewer: previous picture', keys: 'Left', run: () => { setViewMode('viewer'); viewer.core.prev(); } },
  { name: 'Viewer: fit to screen', keys: '0', run: () => { viewer.core.view.rot = 0; viewer.core.fit(); } },
  { name: 'Viewer: save the marked-up picture', run: saveMarked },
  ...SHAPES.map((s, i) => ({ name: `Add ${s}`, keys: String(i + 1), run: () => addShape(s) })),
  { name: 'Undo', keys: 'Ctrl Z', run: undo }, { name: 'Redo', keys: 'Ctrl Y', run: redo },
  { name: 'Delete selected shape', keys: 'Del', run: removeSel }, { name: 'Copy selected shape', keys: 'Ctrl D', run: copySel },
  { name: 'Change colour of selected shape', keys: 'C', run: nextColour },
  { name: 'Scene: Showroom', run: () => setPreset(0) }, { name: 'Scene: Stack', run: () => setPreset(1) }, { name: 'Scene: Garden', run: () => setPreset(2) },
  { name: 'Reset the view', run: () => view.resetCamera() },
  { name: 'Learn the gestures (lessons)', keys: 'L', run: startLessons },
  { name: 'Watch the demo', run: demoStart_ }, { name: 'Turn the camera on', run: startCamera }, { name: 'Turn the camera off', run: stopCamera },
  { name: 'Calibrate my reach', run: startCalibration },
  { name: 'Save a picture', run: savePng }, { name: 'Save the scene to a file', keys: 'Ctrl S', run: saveFile },
  { name: 'Open a saved scene', run: () => $('#file-scene').click() }, { name: 'Import a 3D model (.glb)', run: () => $('#file-model').click() },
  { name: 'Open settings', run: () => $('#dlg-settings').showModal() }, { name: 'Help', keys: '?', run: () => $('#dlg-help').showModal() },
  { name: 'Show or hide the camera preview', run: () => { settings.pip = !settings.pip; store.save(); syncModeUI(); } },
];
function onKey(e) {
  const t = e.target, typing = t.matches?.('input:not([type="checkbox"]):not([type="range"]), textarea, select');
  const ctrl = e.ctrlKey || e.metaKey;
  if (ctrl && e.key.toLowerCase() === 'k') { e.preventDefault(); openPalette(); return; }
  if (!$('#palette').hidden || typing || $('dialog[open]')) { if (e.key === 'Escape' && !$('#palette').hidden) closePalette(); return; }
  if (e.key === 'Escape') {
    if (!$('#acc').hidden) { closeAccuracy(); return; }
    if ($('#app').classList.contains('show-inspector')) { toggleInspector(false); return; }
  }
  if (viewMode === 'viewer') { viewerKey(e, ctrl); return; }
  if (e.key === ' ' && !ctrl && viewMode !== 'game' && t.tagName !== 'BUTTON') { e.preventDefault(); $('#sim-toggle').click(); return; }
  if (ctrl) {
    const k = e.key.toLowerCase();
    if (k === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); }
    else if (k === 'y') { e.preventDefault(); redo(); }
    else if (k === 'd') { e.preventDefault(); copySel(); }
    else if (k === 's') { e.preventDefault(); saveFile(); }
    return;
  }
  if (e.key === 'Escape') { if (ctl.dragging) ctl.cancel(); else scene.selected = -1; return; }
  if (!settings.keys || e.altKey) return;
  const k = e.key.toLowerCase();
  const n = Number(k);
  if (n >= 1 && n <= 6) addShape(SHAPES[n - 1]);
  else if (k === 'delete' || k === 'backspace') removeSel();
  else if (k === 'q') stepTurn(0.15); else if (k === 'e') stepTurn(-0.15);
  else if (k === 'w') stepLift(0.35); else if (k === 's') stepLift(-0.35);
  else if (k === '+' || k === '=') stepSize(1.1); else if (k === '-') stepSize(1 / 1.1);
  else if (k === 'c') nextColour();
  else if (k === 'l') startLessons();
  else if (k === '?') $('#dlg-help').showModal();
}
addEventListener('keydown', onKey);

// ---------------------------------------------------------------- command palette
let palIdx = 0, palItems = [];
function openPalette() { $('#palette').hidden = false; const i = $('#palette-input'); i.value = ''; renderPalette(); i.focus(); }
function closePalette() { $('#palette').hidden = true; }
function renderPalette() {
  const q = $('#palette-input').value.trim().toLowerCase();
  palItems = COMMANDS.filter((c) => !q || q.split(/\s+/).every((w) => c.name.toLowerCase().includes(w)));
  palIdx = Math.min(palIdx, Math.max(0, palItems.length - 1));
  const ul = $('#palette-list');
  const rows = palItems.map((c, i) => {
    const li = document.createElement('li');
    li.role = 'option'; li.id = `cmd-${i}`; li.setAttribute('aria-selected', String(i === palIdx));
    li.innerHTML = `<span></span>${c.keys && settings.keys !== false ? '<kbd></kbd>' : ''}`;
    li.firstChild.textContent = c.name; if (li.lastChild.tagName === 'KBD') li.lastChild.textContent = c.keys;
    li.addEventListener('click', () => runPalette(i));
    return li;
  });
  if (!rows.length) {
    const empty = document.createElement('li');
    empty.className = 'palette-empty'; empty.setAttribute('role', 'presentation');
    empty.textContent = 'No matching commands. Try a different search.';
    rows.push(empty);
  }
  ul.replaceChildren(...rows);
  if (palItems.length) $('#palette-input').setAttribute('aria-activedescendant', `cmd-${palIdx}`);
  else $('#palette-input').removeAttribute('aria-activedescendant');
}
function runPalette(i) { const c = palItems[i]; if (!c) return; closePalette(); c.run(); }
$('#palette-input').addEventListener('input', () => { palIdx = 0; renderPalette(); });
$('#palette-input').addEventListener('keydown', (e) => {
  if (e.key === 'ArrowDown') { e.preventDefault(); palIdx = Math.min(palItems.length - 1, palIdx + 1); renderPalette(); $(`#cmd-${palIdx}`)?.scrollIntoView({ block: 'nearest' }); }
  else if (e.key === 'ArrowUp') { e.preventDefault(); palIdx = Math.max(0, palIdx - 1); renderPalette(); $(`#cmd-${palIdx}`)?.scrollIntoView({ block: 'nearest' }); }
  else if (e.key === 'Enter') { e.preventDefault(); runPalette(palIdx); }
  else if (e.key === 'Escape') { e.preventDefault(); closePalette(); }
});
$('#palette').addEventListener('pointerdown', (e) => { if (e.target === $('#palette')) closePalette(); });

// ---------------------------------------------------------------- wiring the controls
$$('.tool[data-shape]').forEach((b) => b.addEventListener('click', () => addShape(b.dataset.shape)));
$('#btn-undo').addEventListener('click', undo); $('#btn-redo').addEventListener('click', redo);
$('#btn-lessons').addEventListener('click', startLessons);
$('#btn-import').addEventListener('click', () => $('#file-model').click());
$('#btn-camera').addEventListener('click', () => (tracker.running ? stopCamera() : startCamera()));
$('#btn-demo').addEventListener('click', () => (mode === 'demo' ? demoStop() : demoStart_()));
$('#btn-palette').addEventListener('click', openPalette);
$('#btn-help').addEventListener('click', () => $('#dlg-help').showModal());
$('#btn-settings').addEventListener('click', () => $('#dlg-settings').showModal());
const puzzleSelect = $('#puzzle-level');
function refreshPuzzleSelect() {
  const cur = puzzleSelect.value || '0';
  puzzleSelect.replaceChildren(...LEVELS.map((level, i) => {
    const p = puzzle.progressStore[level.id];
    const badge = p ? `✓ ${p.stars}★ ` : '';
    return new Option(`${badge}${level.difficulty} — ${level.title}`, String(i));
  }));
  puzzleSelect.value = cur;
}
refreshPuzzleSelect();
function computePuzzleGuideTarget() {
  const lv = puzzle.level;
  if (!lv || puzzle.completed) return null;
  if (lv.targets) {
    const matched = puzzle.lastValidation?.matchedTargets || [];
    const nextIdx = lv.targets.findIndex((_, i) => !matched.includes(i));
    if (nextIdx >= 0) {
      const t = lv.targets[nextIdx];
      return [t.x, t.z];
    }
  }
  if (lv.zones && lv.zones.length) {
    const z = lv.zones[0];
    return [z.x, z.z];
  }
  if (lv.stackRule) {
    return [lv.stackRule.center[0], lv.stackRule.center[1]];
  }
  if (lv.bridgeRule) {
    return [(lv.bridgeRule.spanX[0] + lv.bridgeRule.spanX[1]) / 2, 0];
  }
  return null;
}
function livePuzzleGuideText(lv) {
  if (!lv) return '';
  if (!puzzle.active || puzzle.level?.id !== lv.id) return lv.hint || '';
  if (puzzle.completed) return 'Level complete! Choose another level or press Restart.';
  if (lv.mode === 'rigidity-challenge') {
    const o = scene.objects.find((obj) => !obj.rigidityLocked) || sel();
    if (lv.zones && o && (o.rigidity ?? 85) > 35) {
      return `Step 1: Select the cube and drag Rigidity below 30 (currently ${Math.round(o.rigidity ?? 85)}).`;
    }
    if (lv.stackRule) {
      const zTarget = lv.stackRule.center;
      const inPad = o && Math.hypot(o.x - zTarget[0], o.z - zTarget[1]) <= lv.stackRule.radius;
      if (!inPad && (o?.rigidity ?? 85) > 30) return 'Step 1: Lower the unlocked cube’s Rigidity below 25 to squeeze through the gate.';
      if (!inPad) return 'Step 2: Drag the soft cube through the narrow gate onto the green pad.';
      if ((o?.rigidity ?? 85) < lv.stackRule.minRigidity) return `Step 3: Raise Rigidity to ${lv.stackRule.minRigidity}+ so it becomes rigid, then stack the heavy block on top.`;
      return 'Step 4: Drag the heavy block onto the hardened base cube and hold steady.';
    }
  }
  if (lv.bridgeRule) {
    if (puzzle.testLoadId < 0 && puzzle.lastValidation.progress >= 0.45) {
      return 'Step 2: Beams are in place — press "Test Bridge" to drop the test load!';
    }
  }
  return lv.hint || '';
}
function updateGameHUD() {
  const lv = puzzle.active ? puzzle.level : LEVELS[Number(puzzleSelect.value || 0)];
  if (!lv) return;
  const gm = GAME_MODES[lv.mode];
  $('#game-mode-badge').textContent = gm ? gm.name : lv.mode;
  $('#game-diff-badge').textContent = lv.difficulty;
  $('#game-level-title').textContent = lv.title;
  const hintEl = $('#puzzle-hint');
  if (hintEl) hintEl.textContent = livePuzzleGuideText(lv);
  const pct = Math.round((puzzle.active ? (puzzle.completed ? 1 : puzzle.lastValidation.progress || 0) : 0) * 100);
  $('#game-progress-pct').textContent = `${pct}%`;
  $('#game-progress-bar').style.width = `${pct}%`;
  $('#game-moves').textContent = String(puzzle.active ? puzzle.moves : 0);
  $('#game-timer').textContent = `${(puzzle.active ? puzzle.elapsed : 0).toFixed(1)}s`;
  const best = puzzle.progressStore[lv.id];
  $('#game-score').textContent = best ? `${best.score} (${best.stars}★)` : '—';
}
function renderGameObjects() {
  const list = $('#game-objects-list');
  if (!list) return;
  if (!scene.objects.length) {
    list.innerHTML = '<p class="hint">Start a level to inspect its objects.</p>';
    return;
  }
  list.replaceChildren(...scene.objects.map((o, i) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'game-obj-item';
    b.setAttribute('aria-current', String(o.id === scene.selected));
    const left = document.createElement('span');
    left.textContent = `${i + 1}. ${o.shape}`;
    const right = document.createElement('small');
    right.textContent = `R ${Math.round(o.rigidity ?? 85)}${o.rigidityLocked ? ' (Locked)' : ''}`;
    b.append(left, right);
    b.addEventListener('click', () => { scene.selected = o.id; uiKey = ''; });
    return b;
  }));
}
function startPuzzle(index = Number(puzzleSelect.value || 0)) {
  puzzle.startLevel(index, scene, physics);
  ctl.sceneReplaced();
  syncPhysicsFromScene();
  $('#puzzle-objective').textContent = puzzle.level.objective;
  const statusEl = $('#puzzle-status');
  statusEl.textContent = puzzle.lastValidation.details || 'Level ready.';
  statusEl.dataset.state = 'neutral';
  $('#bridge-test').hidden = puzzle.level.mode !== 'bridge-builder';
  updateGameHUD();
  renderGameObjects();
  toast(`Started: ${puzzle.level.title}`);
}
puzzleSelect.addEventListener('change', () => {
  const level = LEVELS[Number(puzzleSelect.value)];
  $('#puzzle-objective').textContent = level.objective;
  updateGameHUD();
});
updateGameHUD();
$('#puzzle-start').addEventListener('click', () => startPuzzle());
$('#puzzle-restart').addEventListener('click', () => startPuzzle(puzzle.levelIndex));
$('#puzzle-guide').addEventListener('click', (e) => {
  puzzleGuide = !puzzleGuide;
  e.currentTarget.setAttribute('aria-pressed', String(puzzleGuide));
  e.currentTarget.textContent = puzzleGuide ? 'Hide step-by-step guide' : 'Show step-by-step guide';
  if (puzzleGuide && !puzzle.active) startPuzzle();
  toast(puzzleGuide ? 'Step-by-step guide active' : 'Guide hidden');
});
$('#bridge-test').addEventListener('click', () => {
  if (puzzle.triggerTestLoad(scene, physics) >= 0) { syncPhysicsFromScene(); toast('Test load released'); }
});
$('#rigidity-slider').addEventListener('input', (e) => {
  const o = sel();
  if (!o) return toast('Select a shape first');
  if (o.rigidityLocked) return toast('This object is locked for the puzzle');
  const value = Number(e.target.value);
  if (e.isTrusted) $('#mat-preset').value = '';
  o.rigidity = value;
  const body = physics.getBody(o.id);
  if (body) body.setRigidity(value);
  const meta = rigidityMeta(value);
  $('#rigidity-value').textContent = String(meta.value);
  $('#rigidity-label').textContent = `${meta.label} - ${meta.summary}`;
  const tierEl = $('#rigidity-tier');
  if (tierEl) { tierEl.textContent = meta.label; tierEl.dataset.tier = meta.tier; }
  if (viewMode === 'game') renderGameObjects();
  scheduleSave();
});
// ---- physical properties and simulation controls
let simPaused = false, simBaseline = null;
const HINTS = {
  friction: (v) => (v < 0.2 ? 'Very slippery, like ice: it slides a long way.' : v < 0.6 ? 'Moderate grip.' : v < 1 ? 'Grippy, like rubber on wood.' : 'Sticks hard; it barely slides.'),
  bounce: (v) => `Rebounds to about ${Math.round(v * v * 100)}% of its drop height.`,
  elastic: (v) => (v < 0.25 ? 'Putty: a dent stays for a while.' : v < 0.65 ? 'Springs back at a moderate pace.' : 'Rubber: it snaps back quickly.'),
};
function showProps(o) {
  const b = physics.getBody(o.id);
  if (!b) return;
  const auto = (k) => o[k] === null || o[k] === undefined;
  const set = (id, hint, v, key) => {
    $(`#${id}`).value = String(v);
    $(`#${id}-val`).textContent = `${(+v).toFixed(2)} ${auto(key) ? 'auto' : 'custom'}`;
    $(`#${id}-hint`).textContent = HINTS[hint](v);
  };
  set('prop-friction', 'friction', b.material.friction, 'friction');
  set('prop-bounce', 'bounce', b.material.restitution, 'restitution');
  const el = o.elasticity ?? Math.min(1, Math.max(0, (b.material.recoveryRate - 1) / 13));
  set('prop-elastic', 'elastic', el, 'elasticity');
  $('#density-input').value = b.density.toFixed(2);
  $('#prop-auto').disabled = auto('friction') && auto('restitution') && auto('elasticity');
}
function setProp(key, value) {
  const o = sel();
  if (!o) return toast('Select a shape first');
  if (o.rigidityLocked) return toast('This object is locked for the puzzle');
  o[key] = Number(value);
  $('#mat-preset').value = '';
  const b = physics.getBody(o.id);
  if (b) b.setOverride(key, o[key]);
  showProps(o); scheduleSave();
}
$('#mass-input').addEventListener('change', (e) => {
  const o = sel();
  if (!o) return toast('Select a shape first');
  o.mass = Math.max(0.1, Math.min(100, Number(e.target.value) || 1));
  e.target.value = String(o.mass);
  const body = physics.getBody(o.id);
  if (body) body.setMass(o.mass);
  showProps(o); scheduleSave();
});
$('#density-input').addEventListener('change', (e) => {
  const o = sel();
  if (!o) return toast('Select a shape first');
  const body = physics.getBody(o.id);
  if (!body) return;
  body.setDensity(Math.max(0.05, Math.min(50, Number(e.target.value) || 0.75)));
  o.mass = body.mass;
  $('#mass-input').value = String(+o.mass.toFixed(2));
  showProps(o); scheduleSave();
});
$('#prop-friction').addEventListener('input', (e) => setProp('friction', e.target.value));
$('#prop-bounce').addEventListener('input', (e) => setProp('restitution', e.target.value));
$('#prop-elastic').addEventListener('input', (e) => setProp('elasticity', e.target.value));
$('#mat-preset').addEventListener('change', (e) => {
  const o = sel(), m = MATERIAL_PRESETS[e.target.value];
  if (!m) return;
  if (!o) { e.target.value = ''; return toast('Select a shape first'); }
  if (o.rigidityLocked) { e.target.value = ''; return toast('This object is locked for the puzzle'); }
  Object.assign(o, { rigidity: m.rigidity, friction: m.friction, restitution: m.restitution, elasticity: m.elasticity });
  const b = physics.getBody(o.id);
  if (b) {
    b.setRigidity(m.rigidity);
    for (const k of ['friction', 'restitution', 'elasticity']) b.setOverride(k, o[k]);
    b.setDensity(m.density); o.mass = b.mass;
  }
  $('#mass-input').value = String(+o.mass.toFixed(2));
  $('#rigidity-slider').value = String(m.rigidity);
  $('#rigidity-slider').dispatchEvent(new Event('input', { bubbles: true }));
  e.target.value = Object.keys(MATERIAL_PRESETS).find((k) => MATERIAL_PRESETS[k] === m);
  showProps(o); scheduleSave(); toast(`${m.label}: try dropping it`);
});
$('#sim-speed').addEventListener('change', (e) => { physics.timeScale = Number(e.target.value) || 1; toast(e.target.selectedOptions[0].textContent); });
$('#prop-auto').addEventListener('click', () => {
  const o = sel(); if (!o) return;
  for (const k of ['friction', 'restitution', 'elasticity']) { o[k] = null; physics.getBody(o.id)?.setOverride(k, null); }
  showProps(o); scheduleSave(); toast('Back to the values that rigidity implies');
});
function setSim(paused) {
  simPaused = paused;
  const st = $('#sim-state');
  st.dataset.state = paused ? 'paused' : 'running';
  st.lastElementChild.textContent = paused ? 'Paused' : 'Running';
  $('#sim-toggle').textContent = paused ? 'Resume' : 'Pause';
  $('#sim-toggle').setAttribute('aria-pressed', String(paused));
}
function restoreBaseline() {
  if (!simBaseline) return false;
  history.restore(scene, simBaseline);
  physics.clear(); ctl.sceneReplaced(); syncPhysicsFromScene();
  view.clearImpacts?.();
  return true;
}
$('#sim-toggle').addEventListener('click', () => { setSim(!simPaused); toast(simPaused ? 'Simulation paused' : 'Simulation running'); });
$('#sim-reset').addEventListener('click', () => { if (restoreBaseline()) { setSim(true); toast('Back to the last arrangement. Press Resume or Replay'); } });
$('#sim-replay').addEventListener('click', () => { if (restoreBaseline()) { setSim(false); toast('Replaying'); } });
// An impact ring shows where two things hit, sized by how hard. Soft shapes also visibly squash (see the deformation).
const impactSeen = new Map();  // body -> time of its last flash, so one landing flashes once
function showImpact(hit) {
  if (hit.speed < 3) return;  // resting contact and small nudges are not worth marking
  const now = performance.now();
  const bodyA = hit.a === null ? null : physics.getBody(hit.a), bodyB = physics.getBody(hit.b);
  const soft = Math.max(bodyA?.material.squeezeFactor ?? 0, bodyB?.material.squeezeFactor ?? 0);
  let marked = false;
  for (const id of [hit.a, hit.b]) {
    if (id === null || id === undefined || now - (impactSeen.get(id) ?? -1e9) < 500) continue;
    impactSeen.set(id, now); marked = true;
    view.flash?.(id, Math.min(1, hit.speed / 8), soft);
  }
  if (marked && hit.speed > 4) chirp(160 + Math.min(300, hit.speed * 40));
}
$('#physics-debug').addEventListener('click', (e) => {
  physicsDebug = !physicsDebug;
  e.currentTarget.textContent = physicsDebug ? 'Debug on' : 'Debug off';
  e.currentTarget.setAttribute('aria-pressed', String(physicsDebug));
  toast(`Physics debug ${physicsDebug ? 'enabled' : 'disabled'}`);
});
function toggleInspector(force) {
  const appEl = $('#app');
  if (window.innerWidth <= 1024) {
    const show = appEl.classList.toggle('show-inspector', force);
    $('#btn-inspector').setAttribute('aria-expanded', String(show));
  } else {
    const collapsed = force !== undefined ? !force : !appEl.classList.contains('inspector-collapsed');
    appEl.classList.toggle('inspector-collapsed', collapsed);
    $('#btn-inspector').setAttribute('aria-expanded', String(!collapsed));
    view.resize();
    if (viewMode === 'viewer') viewer.resize();
  }
}
$('#btn-inspector').addEventListener('click', () => toggleInspector());
$('#stage').addEventListener('pointerdown', () => { if (window.innerWidth <= 1024 && $('#app').classList.contains('show-inspector')) toggleInspector(false); });
$('#tool-select').addEventListener('click', () => {
  orbitTool = false;
  $('#tool-select').setAttribute('aria-pressed', 'true');
  $('#tool-orbit').setAttribute('aria-pressed', 'false');
});
$('#tool-orbit').addEventListener('click', () => {
  orbitTool = true;
  $('#tool-select').setAttribute('aria-pressed', 'false');
  $('#tool-orbit').setAttribute('aria-pressed', 'true');
});
$('#help-lessons').addEventListener('click', () => { $('#dlg-help').close(); startLessons(); });
$('#size-minus').addEventListener('click', () => stepSize(1 / 1.15)); $('#size-plus').addEventListener('click', () => stepSize(1.15));
$('#rot-minus').addEventListener('click', () => stepTurn(0.26)); $('#rot-plus').addEventListener('click', () => stepTurn(-0.26));
$('#y-minus').addEventListener('click', () => stepLift(-0.35)); $('#y-plus').addEventListener('click', () => stepLift(0.35));
$('#hand-dock').addEventListener('click', (e) => {
  const act = e.target.closest('button')?.dataset.act, o = sel();
  if (act === 'undo') { $('#btn-undo')?.click(); return; }
  if (!o) { toast('Pinch a shape first, then use these'); return; }
  if (act === 'turn-l') stepTurn(0.39);
  else if (act === 'turn-r') stepTurn(-0.39);
  else if (act === 'bigger') edit('size', () => { o.scale = Math.min(o.scale * 1.15, 3); });
  else if (act === 'smaller') edit('size', () => { o.scale = Math.max(o.scale / 1.15, 0.3); });
  else if (act === 'drop') { const b = physics.getBody(o.id); if (b) { b.v = [0, 0, 0]; b.wake(); } edit('drop', () => { o.y = o.y + 0.01; }); }
  else if (act === 'copy') copySel();
});
$('#btn-copy').addEventListener('click', copySel); $('#btn-delete').addEventListener('click', removeSel);
$('#btn-reset-camera').addEventListener('click', () => view.resetCamera());
$$('.seg-btn').forEach((b) => b.addEventListener('click', () => setPreset(Number(b.dataset.preset))));
$('#btn-png').addEventListener('click', savePng); $('#btn-export').addEventListener('click', saveFile);
$('#btn-load').addEventListener('click', () => $('#file-scene').click());
$('#file-scene').addEventListener('change', (e) => { const f = e.target.files[0]; if (f) openFile(f); e.target.value = ''; });
$('#file-model').addEventListener('change', async (e) => {
  const f = e.target.files[0]; e.target.value = '';
  if (!f) return;
  importModel(await f.arrayBuffer());
});
$('#lesson-skip').addEventListener('click', () => { tutorial.skip(scene, history); renderLesson(); });
$('#lesson-exit').addEventListener('click', () => endLessons(false));
$('#lesson-done').addEventListener('click', () => endLessons(true));
const swatches = $('#swatches');
PALETTE.forEach((c) => { const b = document.createElement('button'); b.type = 'button'; b.className = 'swatch'; b.dataset.hex = c.hex; b.style.background = c.hex; b.setAttribute('aria-label', c.name); b.setAttribute('aria-pressed', 'false'); b.addEventListener('click', () => { const o = sel(); if (o) edit('colour', () => { o.color = c.hex; }); }); swatches.append(b); });

// settings
const bind = (id, key, type = 'checkbox', after = () => {}) => {
  const el = $(id); el[type === 'checkbox' ? 'checked' : 'value'] = settings[key];
  el.addEventListener(type === 'value' ? 'change' : 'input', () => { settings[key] = type === 'checkbox' ? el.checked : (type === 'number' ? Number(el.value) : el.value); store.save(); after(); });
};
bind('#set-theme', 'theme', 'value', applyTheme);
bind('#set-smooth', 'smoothing', 'number', () => { profile.smoothing = settings.smoothing; pipeline.refresh(); });
bind('#set-dwell', 'dwell', 'number', () => { $('#set-dwell-val').textContent = `${settings.dwell.toFixed(1)} s`; });
bind('#set-dwell-on', 'dwellOn'); bind('#set-mirror', 'mirror', 'checkbox', syncModeUI); bind('#set-pip', 'pip', 'checkbox', syncModeUI);
bind('#set-snap', 'snap'); bind('#set-keys', 'keys');
bind('#set-filter', 'filterMode', 'value', () => { profile.filter = settings.filterMode; pipeline.refresh(); });
bind('#set-pinch', 'pinch', 'number', () => { profile.pinchEnter = settings.pinch; profile.pinchExit = settings.pinch + 0.14; pipeline.refresh(); $('#set-pinch-val').textContent = settings.pinch.toFixed(2); });
bind('#set-bigcursor', 'bigCursor', 'checkbox', () => { document.documentElement.dataset.bigcursor = String(settings.bigCursor); });
$('#set-pinch-val').textContent = settings.pinch.toFixed(2);
document.documentElement.dataset.bigcursor = String(settings.bigCursor);
$('#btn-accuracy').addEventListener('click', () => { $('#dlg-settings').close(); openAccuracy(); });
bind('#set-contrast', 'contrast', 'checkbox', () => { document.documentElement.dataset.contrast = settings.contrast ? 'high' : ''; });
$('#set-dwell-val').textContent = `${settings.dwell.toFixed(1)} s`;
document.documentElement.dataset.contrast = settings.contrast ? 'high' : '';
$('#set-camera').addEventListener('change', async (e) => { settings.camera = e.target.value; store.save(); if (tracker.running) { tracker.stop(); await startCamera(); } });
$('#btn-calibrate').addEventListener('click', startCalibration);
$('#btn-forget').addEventListener('click', () => { localStorage.removeItem('gs.settings'); localStorage.removeItem('gs.scene'); location.href = 'index.html'; });

// ---------------------------------------------------------------- touchless viewer
function setViewMode(m) {
  if (m === viewMode) return;
  viewMode = m;
  ctl.cancel(); mouse.down = false; mouse.orbiting = false;
  $('#app').dataset.view = m;
  $('#gl').hidden = m === 'viewer';
  vwCanvas.hidden = m !== 'viewer';
  if (m !== 'viewer') $('#vw-empty').hidden = true;
  if (m !== 'game') view.setRing(null);
  $('#mode-3d').setAttribute('aria-selected', String(m === '3d'));
  $('#mode-game').setAttribute('aria-selected', String(m === 'game'));
  $('#mode-viewer').setAttribute('aria-selected', String(m === 'viewer'));
  if (m === 'viewer') {
    viewer.resize(); updateViewerUI(); if (tutorial.active) endLessons(false);
    toast('Touchless viewer: hands-free pictures, drawing and measuring');
  } else if (m === 'game') {
    view.resize();
    if (!puzzle.active) startPuzzle(Number(puzzleSelect.value || 0));
    else { updateGameHUD(); renderGameObjects(); }
    toast('Puzzle & Physics Lab');
  } else {
    if (puzzle.active) {
      puzzle.active = false;
      view.syncPuzzle(null);
      if (!restoreScene()) scene.loadPreset(0);
      ctl.sceneReplaced();
      syncPhysicsFromScene();
    }
    view.resize();
    toast('3D Studio');
  }
}
function updateViewerUI() {
  const c = viewer.core, has = !!c.img;
  $('#vw-empty').hidden = !(viewMode === 'viewer' && !has);
  vwCanvas.style.visibility = has ? 'visible' : 'hidden';
  $$('[data-vtool]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.vtool === c.tool)));
  $$('#pen-colours .swatch').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.hex === c.color)));
  $('#pen-val').textContent = String(c.penWidth);
  $('#v-flipx').setAttribute('aria-pressed', String((c.view.flipX ?? 1) < 0)); $('#v-flipy').setAttribute('aria-pressed', String((c.view.flipY ?? 1) < 0));
  const list = $('#pics');
  list.replaceChildren(...c.images.map((im, i) => {
    const li = document.createElement('li'), b = document.createElement('button');
    b.type = 'button'; if (i === c.index) b.setAttribute('aria-current', 'true');
    const img = document.createElement('img'); img.alt = ''; img.src = im.el.src;
    const span = document.createElement('span'); span.textContent = im.name;
    b.append(img, span); b.addEventListener('click', () => { c.go(i); }); li.append(b); return li;
  }));
  $('#pics-empty').hidden = has;
  for (const id of ['#v-fit', '#v-turn', '#v-flipx', '#v-flipy', '#v-undo', '#v-save', '#v-clear', '#v-pen', '#v-measure', '#v-pan', '#scale-apply']) $(id).disabled = !has;
  for (const id of ['#v-prev', '#v-next']) $(id).disabled = c.images.length < 2;
}
async function loadPictures(files) {
  const n = await viewer.loadFiles(files);
  setViewMode('viewer'); viewer.resize(); updateViewerUI();
  toast(n ? `${n} picture${n > 1 ? 's' : ''} opened` : 'No usable pictures. Try PNG, JPG, WebP, GIF or SVG');
}
function saveMarked() {
  const url = viewer.exportPng();
  if (!url) return toast('Open a picture first');
  download('gesturespace-marked-up.png', url); toast('Saved with your marks');
}
function viewerKey(e, ctrl) {
  const c = viewer.core, k = e.key.toLowerCase();
  if (ctrl) { if (k === 'z') { e.preventDefault(); toast(c.undoMark() ? 'Mark removed' : 'Nothing to undo'); } else if (k === 's') { e.preventDefault(); saveMarked(); } return; }
  if (k === 'arrowright') c.next(); else if (k === 'arrowleft') c.prev();
  else if (!settings.keys) return;
  else if (k === '+' || k === '=') c.zoomAt(1.2, c.size.w / 2, c.size.h / 2);
  else if (k === '-') c.zoomAt(1 / 1.2, c.size.w / 2, c.size.h / 2);
  else if (k === '0') { c.view.rot = 0; c.fit(); }
  else if (k === 'p') { c.setTool('pen'); updateViewerUI(); } else if (k === 'm') { c.setTool('measure'); updateViewerUI(); } else if (k === 'v') { c.setTool('pan'); updateViewerUI(); }
  else if (k === 'escape') c.endDrag();
}
$('#mode-3d').addEventListener('click', () => setViewMode('3d'));
$('#mode-game').addEventListener('click', () => setViewMode('game'));
$('#mode-viewer').addEventListener('click', () => setViewMode('viewer'));
for (const id of ['#v-open', '#vw-open']) $(id).addEventListener('click', () => $('#file-pics').click());
$('#vw-sample').addEventListener('click', async () => { await viewer.addSample(); viewer.resize(); updateViewerUI(); toast('Sample plan opened. Try Measure'); });
$('#file-pics').addEventListener('change', (e) => { const f = [...e.target.files]; e.target.value = ''; if (f.length) loadPictures(f); });
$('#v-prev').addEventListener('click', () => viewer.core.prev()); $('#v-next').addEventListener('click', () => viewer.core.next());
$('#v-fit').addEventListener('click', () => { viewer.core.view.rot = 0; viewer.core.fit(); });
$('#v-flipx').addEventListener('click', () => { viewer.core.flip('x'); updateViewerUI(); });
$('#v-flipy').addEventListener('click', () => { viewer.core.flip('y'); updateViewerUI(); });
$('#v-turn').addEventListener('click', () => { viewer.core.rotateBy(Math.PI / 2); viewer.core.fit(); });
$('#v-undo').addEventListener('click', () => toast(viewer.core.undoMark() ? 'Mark removed' : 'Nothing to undo'));
$('#v-save').addEventListener('click', saveMarked);
$('#v-clear').addEventListener('click', () => { viewer.core.clearMarks(); toast('Marks cleared'); });
$$('[data-vtool]').forEach((b) => b.addEventListener('click', () => { viewer.core.setTool(b.dataset.vtool); updateViewerUI(); }));
PEN_COLOURS.forEach((hex) => { const b = document.createElement('button'); b.type = 'button'; b.className = 'swatch'; b.dataset.hex = hex; b.style.background = hex; b.setAttribute('aria-label', `Pen colour ${hex}`); b.setAttribute('aria-pressed', String(hex === viewer.core.color)); b.addEventListener('click', () => { viewer.core.color = hex; viewer.core.setTool('pen'); updateViewerUI(); }); $('#pen-colours').append(b); });
$('#pen-minus').addEventListener('click', () => { viewer.core.penWidth = Math.max(1, viewer.core.penWidth - 1); updateViewerUI(); });
$('#pen-plus').addEventListener('click', () => { viewer.core.penWidth = Math.min(24, viewer.core.penWidth + 1); updateViewerUI(); });
$('#scale-apply').addEventListener('click', () => {
  const v = parseFloat($('#scale-len').value);
  if (viewer.core.setScale(v, $('#scale-unit').value)) toast(`Scale set: your last line is ${v} ${$('#scale-unit').value}`);
  else toast('Measure a line first, then enter its real length');
});
const stage = $('#stage');
stage.addEventListener('dragover', (e) => { if ([...(e.dataTransfer?.types || [])].includes('Files')) e.preventDefault(); });
stage.addEventListener('drop', (e) => { const f = [...(e.dataTransfer?.files || [])]; if (f.length) { e.preventDefault(); loadPictures(f); } });

// ---------------------------------------------------------------- transformations panel
const DEG = 180 / Math.PI;
const TF_GROUPS = [
  ['Move', [['Left / right', 'x', 0.25, 1], ['Height', 'y', 0.25, 1], ['Forward / back', 'z', 0.25, 1]]],
  ['Rotate (degrees)', [['Turn (Y)', 'yaw', 15, DEG], ['Tilt (X)', 'pitch', 15, DEG], ['Roll (Z)', 'roll', 15, DEG]]],
  ['Scale', [['All', 'scale', 0.1, 1], ['Stretch X', 'sx', 0.1, 1], ['Stretch Y', 'sy', 0.1, 1], ['Stretch Z', 'sz', 0.1, 1]]],
  ['Shear', [['X leans with Y', 'shear', 0.1, 1]]],
];
const tfInputs = {};
function setTransform(key, value) {
  const o = sel(); if (!o || !Number.isFinite(value)) return;
  edit(`tf-${key}`, () => { o[key] = value; scene.clamp(o); });
}
(function buildTransformUI() {
  const root = $('#tf-rows');
  for (const [title, rows] of TF_GROUPS) {
    const g = document.createElement('div'); g.className = 'tf-group';
    const t = document.createElement('div'); t.className = 'tf-title'; t.textContent = title; g.append(t);
    for (const [label, key, step, f] of rows) {
      const row = document.createElement('div'); row.className = 'tf-row';
      const name = document.createElement('span'); name.textContent = label;
      const minus = document.createElement('button'); minus.type = 'button'; minus.className = 'btn'; minus.textContent = '−'; minus.setAttribute('aria-label', `${label} smaller`);
      const plus = document.createElement('button'); plus.type = 'button'; plus.className = 'btn'; plus.textContent = '+'; plus.setAttribute('aria-label', `${label} bigger`);
      const input = document.createElement('input'); input.type = 'number'; input.step = String(step); input.setAttribute('aria-label', `${title}: ${label}`);
      input.addEventListener('change', () => setTransform(key, Number(input.value) / f));
      minus.addEventListener('click', () => { const o = sel(); if (o) setTransform(key, o[key] - step / f); });
      plus.addEventListener('click', () => { const o = sel(); if (o) setTransform(key, o[key] + step / f); });
      row.append(name, minus, input, plus); g.append(row); tfInputs[key] = { input, f };
    }
    root.append(g);
  }
  $$('[data-flip]').forEach((b) => b.addEventListener('click', () => { const o = sel(); if (o) setTransform(b.dataset.flip, -o[b.dataset.flip]); }));
  $('#tf-reset').addEventListener('click', () => { const o = sel(); if (!o) return; edit('tf-reset', () => { Object.assign(o, TRANSFORM_DEFAULTS, { scale: 1 }); scene.clamp(o); }); toast('Shape reset to its original form'); });
  $('#tf-copy').addEventListener('click', async () => {
    const o = sel(); if (!o) return;
    const text = matrixToText(composeMatrix(o));
    try { await navigator.clipboard.writeText(text); toast('Matrix copied'); } catch { toast('Could not copy. Select the numbers by hand'); }
  });
})();
function refreshTransform(o) {
  for (const [key, { input, f }] of Object.entries(tfInputs)) if (document.activeElement !== input) input.value = (o[key] * f).toFixed(key === 'x' || key === 'y' || key === 'z' ? 2 : f > 1 ? 1 : 2);
  $$('[data-flip]').forEach((b) => b.setAttribute('aria-pressed', String(o[b.dataset.flip] < 0)));
  const M = composeMatrix(o), cells = [];
  M.forEach((r, i) => r.forEach((v, j) => { const s = document.createElement('span'); s.textContent = (Math.abs(v) < 5e-4 ? 0 : v).toFixed(2); if (j === 3 && i < 3) s.className = 't'; else if (i === 3) s.className = 'fixed'; cells.push(s); }));
  $('#tf-matrix').replaceChildren(...cells);
}

// ---------------------------------------------------------------- gesture accuracy test
let acc = null, accShown = '', accDots = [];
const GLYPH = { OPEN_PALM: 'hand', PINCH: 'pinch', FIST: 'fist', POINT: 'point', VICTORY: 'victory', THUMBS_UP: 'thumb' };
const accShow = (id) => ['acc-start', 'acc-run', 'acc-done'].forEach((x) => { document.getElementById(x).hidden = x !== id; });
function openAccuracy() {
  if (mode === 'mouse') return toast('Turn the camera on first. The test measures the hand tracker');
  if (tutorial.active) endLessons(false);
  acc = null; $('#acc').hidden = false; accShow('acc-start');
}
function startAccuracy() {
  acc = new AccuracyTest({ trials: Number($('#acc-trials').value), practice: true });
  accShown = '';
  accDots = acc.sequence.map((_, i) => Object.assign(document.createElement('i'), { className: i < acc.practiceCount ? 'practice' : '' }));
  $('#acc-dots').replaceChildren(...accDots);
  accShow('acc-run');
}
function closeAccuracy() { acc = null; $('#acc').hidden = true; }
function renderAccuracy() {
  if (!acc) return;
  if (acc.done) { if (accShown !== 'done') { accShown = 'done'; showAccuracyResults(); } return; }
  const key = `${acc.index}|${acc.phase}`;
  if (accShown !== key) {
    accShown = key;
    $('#acc-count').textContent = acc.isPractice ? `Practice ${acc.index + 1} of ${acc.practiceCount}` : `Try ${acc.index - acc.practiceCount + 1} of ${acc.scoredTotal}`;
    $('#acc-target').textContent = gestureLabel(acc.target);
    $('#acc-instruction').textContent = INSTRUCTIONS[acc.target];
    $('#acc-glyph').innerHTML = `<use href="#i-${GLYPH[acc.target]}"/>`;
    $('#acc-stage').dataset.phase = acc.phase;
    $('#acc-phase').textContent = acc.phase === 'prepare' ? 'Get ready' : acc.phase === 'hold' ? 'Hold it now' : 'Relax your hand';
    accDots.forEach((d, i) => { if (i === acc.index) d.classList.add('now'); else d.classList.remove('now'); });
    if (acc.phase === 'rest' && acc.index >= acc.practiceCount) { const r = acc.results[acc.results.length - 1]; if (r) accDots[acc.index].classList.add(r.correct ? 'ok' : 'miss'); }
  }
  $('#acc-ring').style.setProperty('--p', acc.phaseProgress.toFixed(3));
}
function showAccuracyResults() {
  accShow('acc-done');
  const pct = (v) => (v === null ? 'n/a' : `${Math.round(v * 100)}%`);
  const ci = acc.accuracyCi;
  $('#st-overall').textContent = pct(acc.accuracy);
  $('#st-ci').textContent = ci ? `95% interval ${pct(ci.lo)} to ${pct(ci.hi)}` : 'no tries';
  $('#st-macro').textContent = pct(acc.macroAccuracy);
  const times = acc.perGesture().filter((r) => r.meanSeconds !== null);
  $('#st-time').textContent = times.length ? `${(times.reduce((s, r) => s + r.meanSeconds, 0) / times.length).toFixed(1)} s` : 'n/a';
  const bars = acc.perGesture().map((r) => {
    const row = document.createElement('div'); row.className = `gbar${r.accuracy !== null && r.accuracy < 0.7 ? ' low' : ''}`;
    const name = document.createElement('span'); name.textContent = gestureLabel(r.gesture);
    const track = document.createElement('div'); track.className = 'track';
    const fill = document.createElement('i'); fill.className = 'fill'; fill.style.width = `${(r.accuracy ?? 0) * 100}%`;
    track.append(fill);
    if (r.ci) { const w = document.createElement('i'); w.className = 'whisker'; w.style.left = `${r.ci.lo * 100}%`; w.style.width = `${Math.max(1, (r.ci.hi - r.ci.lo) * 100)}%`; w.title = `95% interval ${pct(r.ci.lo)} to ${pct(r.ci.hi)}`; track.append(w); }
    const val = document.createElement('span'); val.className = 'val'; val.textContent = `${r.correct}/${r.attempts}`;
    row.append(name, track, val); return row;
  });
  $('#acc-bars').replaceChildren(...bars);
  const m = acc.matrix(), tbl = $('#acc-matrix'), mkRow = (cells, header) => { const tr = document.createElement('tr'); cells.forEach((c) => { const td = document.createElement(header ? 'th' : 'td'); td.textContent = c; tr.append(td); }); return tr; };
  tbl.replaceChildren(mkRow(['', ...OBSERVED.map((o) => (o === 'NONE' ? 'None' : gestureLabel(o)))], true), ...TEST_GESTURES.map((g) => {
    const tr = mkRow([gestureLabel(g), ...OBSERVED.map((o) => m[g][o])]);
    [...tr.children].slice(1).forEach((td, i) => { td.className = 'heat'; td.style.setProperty('--h', String(m[g][OBSERVED[i]] / Math.max(1, acc.attempts / TEST_GESTURES.length))); });
    tr.firstChild.style.textAlign = 'left'; return tr;
  }));
  $('#acc-note').textContent = `${acc.attempts} scored tries. With this few tries the interval is wide: treat the result as a pilot. Instructed gestures usually score higher than natural use, and results hold only for this person, camera and light.`;
}
$('#acc-go').addEventListener('click', startAccuracy);
$('#acc-cancel').addEventListener('click', closeAccuracy);
$('#acc-stop').addEventListener('click', () => { acc?.abort(); });
$('#acc-close').addEventListener('click', closeAccuracy);
$('#acc-effort').addEventListener('input', (e) => { $('#acc-effort-val').textContent = e.target.value; });
$('#acc-csv').addEventListener('click', () => {
  if (!acc) return;
  const blob = new Blob([acc.toCsv($('#acc-id').value, $('#acc-cond').value, $('#acc-effort').value)], { type: 'text/csv' });
  const url = URL.createObjectURL(blob); download('gesture-accuracy.csv', url); setTimeout(() => URL.revokeObjectURL(url), 1000);
  toast('Results saved as CSV');
});

// ---------------------------------------------------------------- start
addEventListener('resize', () => view.resize());
new ResizeObserver(() => { view.resize(); if (viewMode === 'viewer') viewer.resize(); }).observe($('#stage'));
if (!restoreScene()) scene.loadPreset(0);
syncPhysicsFromScene();
syncModeUI(); view.resize();
const launch = params.get('launch');
if (launch === 'camera') void startCamera();
else if (launch === 'demo' || params.has('demo')) demoStart_();
else if (launch === 'mouse') toast('Drag a shape to move it. Press Learn for the lessons');
if (params.has('lessons')) startLessons();
if (params.has('viewer')) { setViewMode('viewer'); if (params.has('sample')) viewer.addSample().then(() => { viewer.resize(); updateViewerUI(); }); }
if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) navigator.serviceWorker.register('sw.js').catch(() => {});
window.__gs = { openHandMenu, scrubTo, openAccuracy, get accuracy() { return acc; }, viewer, scene, history, ctl, view, pipeline, tutorial, get mode() { return mode; }, get lastMsg() { return lastMsg; }, tracker };
requestAnimationFrame(frameLoop);
