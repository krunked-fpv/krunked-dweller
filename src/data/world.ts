import type { BiomeId, RoomDef } from '../contracts/index.ts';
import { OPENING_BIOME_ROOMS } from './rooms/openingBiomes.ts';
import { WET_BIOME_ROOMS } from './rooms/wetBiomes.ts';
import { HIGHLAND_BIOME_ROOMS } from './rooms/highlandBiomes.ts';
import { TWILIGHT_BIOME_ROOMS } from './rooms/twilightBiomes.ts';
import { ABYSS_BIOME_ROOMS } from './rooms/abyssBiomes.ts';

export const START_ROOM_ID = 'r_Well_01';

export const ROOMS: readonly RoomDef[] = [
  ...OPENING_BIOME_ROOMS,
  ...WET_BIOME_ROOMS,
  ...HIGHLAND_BIOME_ROOMS,
  ...TWILIGHT_BIOME_ROOMS,
  ...ABYSS_BIOME_ROOMS,
];

export const ROOM_MAP: Record<string, RoomDef> = ROOMS.reduce(
  (acc, room) => {
    acc[room.id] = room;
    return acc;
  },
  {} as Record<string, RoomDef>,
);

export function getRoom(roomId: string): RoomDef {
  return ROOM_MAP[roomId] ?? ROOMS[0];
}

export function getRoomsByBiome(biomeId: BiomeId): RoomDef[] {
  return ROOMS.filter((r) => r.biomeId === biomeId);
}
