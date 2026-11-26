import type { AbilityDef, AbilityId } from '../contracts/index.ts';
export const ABILITIES: readonly AbilityDef[] = [];
export const ABILITY_MAP = {} as Record<AbilityId, AbilityDef>;
export function getAbility(id: AbilityId): AbilityDef { return ABILITY_MAP[id] ?? ABILITIES[0]; }
