// Synthetic 21-point hands. Used by the tests and by Demo mode (watch it work without a camera).
// Units: palm lengths, wrist at the origin, fingers up. Ported from tools/hand_model.py.

const MCP = { index: [0.28, 0.95], middle: [0, 1], ring: [-0.2, 0.95], pinky: [-0.4, 0.85] };
const DIR = { index: [0.12, 1], middle: [0, 1], ring: [-0.1, 1], pinky: [-0.25, 1] };
const ORDER = ['index', 'middle', 'ring', 'pinky'];

function finger(name, straight) {
  const [mx, my] = MCP[name];
  let [dx, dy] = DIR[name];
  const n = Math.hypot(dx, dy); dx /= n; dy /= n;
  if (straight) return [0, 0.42, 0.66, 0.86].map((s) => [mx + dx * s, my + dy * s]);
  return [[mx, my], [mx, my + 0.16], [mx * 0.9, my - 0.15], [mx * 0.85, my - 0.32]];
}

/** Build a hand centred near (cx, cy) in 0..1 image coordinates. size = palm length in image heights. */
export function makeHand(gesture, cx = 0.5, cy = 0.5, size = 0.2, roll = 0, side = 'Right', aspect = 4 / 3) {
  const open = {
    OPEN_PALM: ORDER, PINCH: ['middle', 'ring', 'pinky'], FIST: [], POINT: ['index'], VICTORY: ['index', 'middle'],
    THUMBS_UP: [], NONE: ['index', 'pinky'],
  }[gesture];
  const fingers = Object.fromEntries(ORDER.map((n) => [n, finger(n, open.includes(n))]));
  let thumb = [[0.25, 0.2], [0.5, 0.45], [0.4, 0.6], [0.22, 0.7]];
  if (gesture === 'OPEN_PALM') thumb = [[0.25, 0.2], [0.5, 0.42], [0.72, 0.65], [0.9, 0.85]];
  else if (gesture === 'THUMBS_UP') thumb = [[0.25, 0.2], [0.55, 0.4], [0.85, 0.6], [1.1, 0.75]];
  else if (gesture === 'PINCH') {
    fingers.index = [[0.28, 0.95], [0.5, 1.2], [0.62, 1.08], [0.62, 0.92]];
    thumb = [[0.25, 0.2], [0.5, 0.42], [0.62, 0.65], [0.64, 0.82]];
  }
  let pts = [[0, 0], ...thumb];
  for (const n of ORDER) pts = pts.concat(fingers[n]);
  if (side === 'Left') pts = pts.map(([x, y]) => [-x, y]);
  const c = Math.cos(roll), s = Math.sin(roll);
  return pts.map(([x, y]) => {
    const rx = x * c + y * s, ry = -x * s + y * c;
    return [cx + (rx * size) / aspect, cy - (ry - 0.4) * size];
  });
}

/** A scripted tour that shows every interaction. Each row: seconds, gesture, u, v (workspace 0..1), roll degrees, second hand u. */
export const DEMO_TOUR = [
  [1.0, 'OPEN_PALM', 0.30, 0.62, 0, null],
  [1.4, 'OPEN_PALM', 0.34, 0.60, 0, null],
  [0.5, 'PINCH', 0.34, 0.60, 0, null],
  [1.6, 'PINCH', 0.62, 0.52, 0, null],
  [0.5, 'OPEN_PALM', 0.62, 0.52, 0, null],
  [0.6, 'PINCH', 0.62, 0.52, 0, null],
  [1.3, 'PINCH', 0.62, 0.52, 55, null],
  [0.5, 'OPEN_PALM', 0.62, 0.52, 55, null],
  [0.5, 'OPEN_PALM', 0.62, 0.52, 0, null],
  [0.6, 'PINCH', 0.62, 0.52, 0, 0.30],
  [1.3, 'PINCH', 0.62, 0.52, 0, 0.05],
  [0.5, 'OPEN_PALM', 0.62, 0.52, 0, null],
  [1.2, 'THUMBS_UP', 0.5, 0.2, 0, null],
  [0.6, 'OPEN_PALM', 0.5, 0.4, 0, null],
];

/** Produces the synthetic hands for the tour at a given time (seconds); loops forever. */
export class DemoDirector {
  constructor(tour = DEMO_TOUR, profile) { this.tour = tour; this.profile = profile; this.total = tour.reduce((s, r) => s + r[0], 0); }
  hands(time) {
    let t = time % this.total, prev = this.tour[this.tour.length - 1], i = 0;
    for (; i < this.tour.length - 1 && t > this.tour[i][0]; i++) t -= this.tour[i][0];
    prev = this.tour[(i + this.tour.length - 1) % this.tour.length];
    const row = this.tour[i];
    const k = 0.5 - 0.5 * Math.cos(Math.PI * Math.min(1, t / row[0]));
    const lerp = (a, b) => a + (b - a) * k;
    const u = lerp(prev[2], row[2]), v = lerp(prev[3], row[3]), roll = lerp(prev[4], row[4]);
    const p = this.profile;
    const ix = (uu) => p.left + uu * (p.right - p.left), iy = (vv) => p.top + vv * (p.bottom - p.top);
    // Mirror back, because the pipeline mirrors camera frames itself.
    const out = [{ points: makeHand(row[1], 1 - ix(u), iy(v), 0.16, (roll * Math.PI) / 180), score: 0.97 }];
    if (row[5] !== null) {
      const u2 = lerp(prev[5] ?? row[5], row[5]);
      out.push({ points: makeHand(row[1], 1 - ix(u2), iy(v), 0.16, 0, 'Left'), score: 0.95 });
    }
    return out;
  }
}
