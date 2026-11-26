import type { EnemyArchetype, EnemyDef } from '../contracts/index.ts';
export const ENEMIES: readonly EnemyDef[] = [];
export const ENEMY_MAP = {} as Record<EnemyArchetype, EnemyDef>;
export function getEnemyDef(archetype: EnemyArchetype): EnemyDef { return ENEMY_MAP[archetype] ?? ENEMIES[0]; }
