import type { BossId, RoomDef, SimState } from '../contracts/index.ts';
export function spawnRoomBoss(_state: SimState, _room: RoomDef): void {}
export function startBossEncounter(_state: SimState, _bossId: BossId): void {}
export function stepBoss(_state: SimState, _room: RoomDef): void {}
