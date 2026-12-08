// Centralized, continuous mapping from Rigidity (0..100) to physical simulation and deformation parameters.
// Pure logic (no DOM or Three.js) so it is unit-tested in Node and reusable for the desktop engine.

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const lerp = (a, b, t) => a + (b - a) * t;
const smoothstep = (e0, e1, x) => {
  const t = clamp((x - e0) / Math.max(e1 - e0, 1e-6), 0, 1);
  return t * t * (3 - 2 * t);
};

export const RIGIDITY_TIERS = Object.freeze({
  SOFT: 'soft',       // 0 - 30: highly deformable, squeezable, weak support
  SEMI: 'semi',       // 31 - 69: moderate deformation, partial support, unstable stacking
  RIGID: 'rigid',     // 70 - 100: solid rigid body, reliable stacking, zero normal deformation
});

/**
 * Clamp a rigidity value to [0, 100]. Invalid/NaN values fall back to defaultRigidity (85).
 */
export function clampRigidity(value, fallback = 85) {
  const n = Number(value);
  return Number.isFinite(n) ? clamp(n, 0, 100) : fallback;
}

/**
 * Classify a rigidity value (0..100) into 'soft' | 'semi' | 'rigid'.
 */
export function classifyRigidity(rigidity) {
  const r = clampRigidity(rigidity);
  if (r <= 30) return RIGIDITY_TIERS.SOFT;
  if (r < 70) return RIGIDITY_TIERS.SEMI;
  return RIGIDITY_TIERS.RIGID;
}

/**
 * Human-readable metadata for HUD indicators and inspector badges.
 */
export function rigidityMeta(rigidity) {
  const r = Math.round(clampRigidity(rigidity));
  const tier = classifyRigidity(r);
  if (tier === RIGIDITY_TIERS.SOFT) {
    return { value: r, tier, label: 'Soft', summary: 'Deforms, squashes, and squeezes through gaps' };
  }
  if (tier === RIGIDITY_TIERS.SEMI) {
    return { value: r, tier, label: 'Semi-Rigid', summary: 'Yields under heavy load; recovers shape' };
  }
  return { value: r, tier, label: 'Rigid', summary: 'Solid body; supports weight and stacks stably' };
}

/**
 * Compute continuous physical parameters from rigidity (0..100).
 * Every parameter varies smoothly with no abrupt discontinuities at tier boundaries.
 *
 * Parameters returned:
 * - rigidity: clamped 0..100
 * - tier: 'soft' | 'semi' | 'rigid'
 * - deformationResistance: 0.08..1.0 (resistance to strain under force)
 * - compliance: 0.0..0.92 (inverse stiffness; 0 at rigidity >= 70..100 ramp)
 * - maxStrain: 0..0.48 (max fractional compression/extension along an axis; 0 at rigidity 100)
 * - squeezeFactor: 0..1 (how readily narrow openings compress collision half-extents)
 * - recoveryRate: 1/s viscoelastic shape recovery speed
 * - damping: internal structural damping
 * - friction: Coulomb friction coefficient (higher for soft rubbery grip & rigid stacking)
 * - restitution: bounciness (soft cushions lightly, semi has mild bounce, rigid has low-moderate bounce)
 * - supportCapacity: 0.15..1.0 (how strongly the body resists crushing under stacked loads)
 * - stackStability: 0..1 (rotational settling & contact stability)
 * - grabStiffness: spring rate for physical grab constraint
 * - grabDamping: damping ratio for physical grab constraint
 * - angularDamping: rotational damping for settling
 */
export function mapRigidityToPhysics(rigidity) {
  const r = clampRigidity(rigidity);
  const t = r / 100;

  // Smooth fade-out of deformation across 0..75 so >= 75 behaves strictly rigid and 70..75 transitions gently.
  const softBlend = 1 - smoothstep(0, 78, r);
  // Extra squeeze capability concentrated in 0..35, fading smoothly through 68.
  const squeezeFactor = 1 - smoothstep(10, 68, r);
  // Strict rigid threshold at 100 (and virtually zero strain above 75).
  const maxStrain = r >= 99.5 ? 0 : lerp(0, 0.48, softBlend);
  const compliance = r >= 99.5 ? 0 : lerp(0, 0.90, softBlend);
  const deformationResistance = lerp(0.08, 1.0, smoothstep(0, 95, r));

  // Shape recovery: very soft goo recovers steadily (~2.4/s), semi-rigid snaps back faster (~5.5/s).
  const recoveryRate = lerp(2.6, 8.0, smoothstep(0, 80, r));
  const damping = lerp(0.88, 0.25, t);

  // Friction: soft rubbery surface (0.72), semi-rigid (0.58), rigid engineering material (0.68 for stable stacking).
  const friction = r < 45
    ? lerp(0.74, 0.56, smoothstep(0, 45, r))
    : lerp(0.56, 0.72, smoothstep(45, 100, r));

  // Restitution: soft absorbs shock (0.06), semi-rigid slightly springy (0.18), rigid crisp low-bounce (0.10) for stable stacking.
  const semiBump = Math.sin(Math.PI * smoothstep(0, 90, r));
  const restitution = lerp(0.06, 0.10, t) + 0.12 * semiBump;

  // Support capacity & stacking stability rise smoothly with rigidity.
  const supportCapacity = lerp(0.18, 1.0, smoothstep(12, 74, r));
  const stackStability = smoothstep(25, 82, r);

  // Grab constraint responsiveness: soft stretches smoothly, rigid tracks hand firmly.
  const grabStiffness = lerp(55, 220, smoothstep(0, 90, r));
  const grabDamping = lerp(11, 26, smoothstep(0, 90, r));
  const angularDamping = lerp(0.45, 0.85, smoothstep(0, 85, r));

  return {
    rigidity: r,
    tier: classifyRigidity(r),
    deformationResistance,
    compliance,
    maxStrain,
    squeezeFactor,
    recoveryRate,
    damping,
    friction,
    restitution,
    supportCapacity,
    stackStability,
    grabStiffness,
    grabDamping,
    angularDamping,
  };
}
