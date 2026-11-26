import type { BossDef, BossId, Difficulty } from '../contracts/index.ts';
export const BOSSES: readonly BossDef[] = [];
export const BOSS_MAP = {} as Record<BossId, BossDef>;
export function getBossDef(id: BossId): BossDef { return BOSS_MAP[id] ?? BOSSES[0]; }
export function getBossHp(id: BossId, difficulty: Difficulty): number { return getBossDef(id)?.hpByDifficulty[difficulty] ?? 315; }
