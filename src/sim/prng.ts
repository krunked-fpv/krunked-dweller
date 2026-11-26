import type { SimState } from '../contracts/index.ts';

/**
 * Deterministic Mulberry32 PRNG mutating `state.rngState`.
 * Pure math, zero external entropy. Returns float in [0, 1).
 */
export function nextRandom(state: SimState): number {
  let t = ((state.rngState >>> 0) + 0x6d2b79f5) >>> 0;
  state.rngState = t;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

/**
 * Deterministic integer in [min, maxInclusive].
 */
export function nextRandomInt(state: SimState, min: number, maxInclusive: number): number {
  const lo = Math.ceil(min);
  const hi = Math.floor(maxInclusive);
  if (hi <= lo) {
    nextRandom(state);
    return lo;
  }
  const span = hi - lo + 1;
  const val = lo + Math.floor(nextRandom(state) * span);
  return val > hi ? hi : val;
}

/**
 * Deterministic float in [min, max).
 */
export function nextRandomRange(state: SimState, min: number, max: number): number {
  if (max <= min) {
    nextRandom(state);
    return min;
  }
  return min + nextRandom(state) * (max - min);
}
