import type { TrinketDef, TrinketId } from '../contracts/index.ts';
export const TRINKETS: readonly TrinketDef[] = [];
export const TRINKET_MAP = {} as Record<TrinketId, TrinketDef>;
export function getTrinket(id: TrinketId): TrinketDef { return TRINKET_MAP[id] ?? TRINKETS[0]; }
