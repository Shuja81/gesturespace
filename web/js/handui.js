// Operating form controls with a hand. Pure logic (no DOM) so it can be unit-tested.
// A pinch on a slider or number box grabs it; moving the hand sideways sets the value; releasing lets go.

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/** Where along an element (0..1) the cursor is, with a small margin so both ends can be reached. */
export function fractionAt(x, left, width, margin = 10) {
  const span = Math.max(1, width - 2 * margin);
  return clamp((x - left - margin) / span, 0, 1);
}

/** Value for a position along a control. Wide ranges (more than 50 times) are scaled logarithmically so small values stay reachable. */
export function scrubValue({ min = 0, max = 100, step = 1 } = {}, fraction = 0) {
  min = Number(min); max = Number(max);
  if (!Number.isFinite(min) || !Number.isFinite(max) || max <= min) return Number.isFinite(min) ? min : 0;
  const f = clamp(Number.isFinite(fraction) ? fraction : 0, 0, 1);
  let v = min > 0 && max / min > 50 ? min * (max / min) ** f : min + (max - min) * f;
  const s = Number(step);
  if (Number.isFinite(s) && s > 0) v = min + Math.round((v - min) / s) * s;
  const places = Number.isFinite(s) && s > 0 ? (String(s).split('.')[1] || '').length : 3;
  return clamp(Number(v.toFixed(Math.min(6, places + 1))), min, max);
}

/** Inverse of scrubValue, to draw where a value sits. */
export function fractionOf({ min = 0, max = 100 } = {}, value = 0) {
  min = Number(min); max = Number(max);
  if (!(max > min)) return 0;
  const v = clamp(Number(value), min, max);
  return min > 0 && max / min > 50 ? Math.log(v / min) / Math.log(max / min) : (v - min) / (max - min);
}
