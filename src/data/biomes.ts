import type { BiomeDef, BiomeId } from '../contracts/index.ts';
export const BIOMES: readonly BiomeDef[] = [];
export const BIOME_MAP = {} as Record<BiomeId, BiomeDef>;
export function getBiome(id: BiomeId): BiomeDef { return BIOME_MAP[id] ?? BIOMES[0]; }
