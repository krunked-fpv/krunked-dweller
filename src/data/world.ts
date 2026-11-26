import type { BiomeId, RoomDef } from '../contracts/index.ts';
export const START_ROOM_ID = 'r_Well_01';
export const ROOMS: readonly RoomDef[] = [];
export const ROOM_MAP: Record<string, RoomDef> = {};
export function getRoom(roomId: string): RoomDef { return ROOM_MAP[roomId] ?? ROOMS[0]; }
export function getRoomsByBiome(biomeId: BiomeId): RoomDef[] { return ROOMS.filter((r) => r.biomeId === biomeId); }
