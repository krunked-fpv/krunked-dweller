import type { BossId, RoomDef, SimState } from '../contracts/index.ts';
export function startBossRush(_state: SimState, _singleBossId?: BossId): void {}
export function startTimeTrial(_state: SimState, _trialId: string): void {}
export function startDeathmatchArena(_state: SimState): void {}
export function stepModes(_state: SimState, _room: RoomDef): void {}
export function onBossDefeatedInMode(_state: SimState, _bossId: BossId): void {}
