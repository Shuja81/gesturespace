// Gesture recognition accuracy test. A participant is asked to make each gesture several times; the test
// records what the system reported and builds a confusion matrix. No DOM, unit-tested with node.
// Results describe one person, one camera and one lighting set-up: report them with those conditions.

export const TEST_GESTURES = ['OPEN_PALM', 'PINCH', 'FIST', 'POINT', 'VICTORY', 'THUMBS_UP'];
export const OBSERVED = ['NONE', ...TEST_GESTURES];
export const INSTRUCTIONS = {
  OPEN_PALM: 'Open your hand with all five fingers spread',
  PINCH: 'Touch your thumb and index finger together, other fingers open',
  FIST: 'Close your hand into a fist',
  POINT: 'Point with your index finger only',
  VICTORY: 'Show a victory sign with index and middle fingers',
  THUMBS_UP: 'Make a thumbs-up',
};
export const label = (g) => g.replace('_', ' ').toLowerCase().replace(/^./, (c) => c.toUpperCase());

/** Wilson score interval for a proportion. Preferred over the normal approximation for small samples (it stays inside 0..1). */
export function wilson(k, n, z = 1.96) {
  if (!(n > 0)) return null;
  const p = k / n, z2 = z * z, d = 1 + z2 / n;
  const centre = (p + z2 / (2 * n)) / d, half = (z * Math.sqrt((p * (1 - p)) / n + z2 / (4 * n * n))) / d;
  return { lo: Math.max(0, centre - half), hi: Math.min(1, centre + half) };
}

export const ACCURACY_TUNE = { prepare: 1.5, window: 3.0, holdToAccept: 0.4, rest: 0.6 };

/** A shuffled sequence with every gesture repeated `trials` times and no gesture twice in a row. */
export function makeSequence(trials, gestures = TEST_GESTURES, rng = Math.random) {
  const pool = gestures.flatMap((g) => Array(trials).fill(g));
  for (let attempt = 0; attempt < 200; attempt++) {
    for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [pool[i], pool[j]] = [pool[j], pool[i]]; }
    if (pool.every((g, i) => i === 0 || g !== pool[i - 1])) return pool;
  }
  return pool;  // only possible to fail with one gesture, where repeats are unavoidable
}

export class AccuracyTest {
  /** practice: one unscored try of each gesture first, so people learn what is asked before anything is counted. */
  constructor({ trials = 5, gestures = TEST_GESTURES, rng = Math.random, tune = ACCURACY_TUNE, practice = false } = {}) {
    this.tune = tune;
    const main = makeSequence(Math.min(20, Math.max(1, Math.round(trials))), gestures, rng);
    const warm = practice ? makeSequence(1, gestures, rng) : [];
    this.practiceCount = warm.length;
    this.sequence = [...warm, ...main];
    this.index = 0; this.phase = 'prepare'; this.t = 0; this.holdT = 0; this.seen = {};
    this.results = []; this.done = false;
  }
  get total() { return this.sequence.length; }
  get isPractice() { return !this.done && this.index < this.practiceCount; }
  get scoredTotal() { return this.sequence.length - this.practiceCount; }
  get target() { return this.done ? null : this.sequence[this.index]; }
  /** 0..1 progress of the current phase, for a ring on screen */
  get phaseProgress() { const len = { prepare: this.tune.prepare, hold: this.tune.window, rest: this.tune.rest }[this.phase] || 1; return Math.min(1, this.t / len); }

  /** Call every frame with the gesture the system currently reports ('NONE' when no hand). */
  update(dt, observed) {
    if (this.done) return;
    dt = Number.isFinite(dt) ? Math.min(Math.max(dt, 0), 0.1) : 0;
    if (!OBSERVED.includes(observed)) observed = 'NONE';
    this.t += dt;
    if (this.phase === 'prepare') {
      if (this.t >= this.tune.prepare) { this.phase = 'hold'; this.t = 0; this.holdT = 0; this.seen = {}; }
    } else if (this.phase === 'hold') {
      this.seen[observed] = (this.seen[observed] || 0) + dt;
      this.holdT = observed === this.target ? this.holdT + dt : 0;
      if (this.holdT >= this.tune.holdToAccept) this.finishTrial(true, this.t);
      else if (this.t >= this.tune.window) this.finishTrial(false, this.t);
    } else if (this.phase === 'rest') {
      if (this.t >= this.tune.rest) this.next();
    }
  }

  finishTrial(correct, seconds) {
    const target = this.target;
    // When it was missed, record the gesture the system reported most (ignoring "no gesture" if anything else appeared).
    const entries = Object.entries(this.seen).filter(([g]) => g !== 'NONE').sort((a, b) => b[1] - a[1]);
    const recognised = correct ? target : (entries[0]?.[0] ?? 'NONE');
    if (this.index >= this.practiceCount) this.results.push({ trial: this.index - this.practiceCount + 1, target, recognised, correct, seconds: +seconds.toFixed(2) });
    this.phase = 'rest'; this.t = 0;
  }
  next() {
    this.index += 1;
    if (this.index >= this.sequence.length) { this.done = true; return; }
    this.phase = 'prepare'; this.t = 0;
  }
  abort() { this.done = true; }

  // ----- results
  get attempts() { return this.results.length; }
  get correct() { return this.results.filter((r) => r.correct).length; }
  get accuracy() { return this.attempts ? this.correct / this.attempts : null; }
  get accuracyCi() { return wilson(this.correct, this.attempts); }
  /** Mean of the per-gesture accuracies, so a gesture that is easy to recognise cannot hide a hard one. */
  get macroAccuracy() { const rows = this.perGesture().filter((r) => r.accuracy !== null); return rows.length ? rows.reduce((s, r) => s + r.accuracy, 0) / rows.length : null; }
  perGesture() {
    return TEST_GESTURES.map((g) => {
      const rows = this.results.filter((r) => r.target === g), ok = rows.filter((r) => r.correct);
      return { gesture: g, attempts: rows.length, correct: ok.length, accuracy: rows.length ? ok.length / rows.length : null,
        ci: wilson(ok.length, rows.length),
        meanSeconds: ok.length ? +(ok.reduce((s, r) => s + r.seconds, 0) / ok.length).toFixed(2) : null };
    });
  }
  /** rows = what was asked, columns = what the system reported */
  matrix() {
    const m = Object.fromEntries(TEST_GESTURES.map((g) => [g, Object.fromEntries(OBSERVED.map((o) => [o, 0]))]));
    for (const r of this.results) m[r.target][r.recognised] += 1;
    return m;
  }
  toCsv(participant = 'P01', conditions = '', effort = null) {
    const clean = (s) => `"${String(s).replace(/[\r\n]+/g, ' ').replace(/"/g, '""')}"`;
    const id = String(participant).replace(/[^A-Za-z0-9_-]/g, '').slice(0, 16) || 'P01';
    const cr10 = effort !== null && effort !== '' && Number.isFinite(+effort) ? Math.min(10, Math.max(0, +effort)) : '';
    return ['participant,trial,target,recognised,correct,seconds,conditions,effort_cr10',
      ...this.results.map((r) => `${id},${r.trial},${r.target},${r.recognised},${r.correct ? 1 : 0},${r.seconds},${clean(conditions)},${cr10}`)].join('\n') + '\n';
  }
}
