// Shared motion settings for board animations.

/** True when the player asked the OS for less motion. Animations get shorter and calmer, never removed outright. */
export const REDUCED_MOTION =
  typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Multiply a duration by this. */
export const MOTION = REDUCED_MOTION ? 0.45 : 1;

export const clamp01 = (k: number) => (k < 0 ? 0 : k > 1 ? 1 : k);
export const easeOutCubic = (k: number) => 1 - (1 - k) * (1 - k) * (1 - k);
export const easeInQuad = (k: number) => k * k;
/** Overshoots past 1 then settles: good for pops. */
export const easeOutBack = (k: number, s = 1.9) => 1 + (s + 1) * Math.pow(k - 1, 3) + s * Math.pow(k - 1, 2);
/** A damped spring from 1 to 0, for squash recoveries. */
export const dampedWave = (k: number, cycles = 1.5) => Math.cos(k * Math.PI * 2 * cycles * 0.5) * (1 - k) * (1 - k);
