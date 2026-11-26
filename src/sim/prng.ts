import type { SimState } from '../contracts/index.ts';
export function nextRandom(_state: SimState): number { return 0; }
export function nextRandomInt(_state: SimState, min: number, _maxInclusive: number): number { return min; }
export function nextRandomRange(_state: SimState, min: number, _max: number): number { return min; }
