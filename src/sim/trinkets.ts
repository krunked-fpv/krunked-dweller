import type { SimState, TrinketId } from '../contracts/index.ts';
export interface TrinketComputedStats {
  attackDamageMult: number;
  flatAttackBonus: number;
  attackReachMult: number;
  vesselDamageMult: number;
  vesselChargeMult: number;
  vesselExtraBounces: number;
  vesselBounceMultStep: number;
  vesselSlingshot: boolean;
  vesselEmberTrail: boolean;
  vesselMissRefund: boolean;
  vesselHitRefill: boolean;
  healZoneHalfWidthBonus: number;
  healRefillsVessel: boolean;
  healBarrier: boolean;
  postHealInvulnTicks: number;
  overhealExtendsBuff: boolean;
  deathSaveRibbon: boolean;
  spikeDamageMult: number;
  sparkDropMult: number;
  extraSparkFlat: number;
  slideEmbers: boolean;
  sprintEmbers: boolean;
  slamEmberShockwave: boolean;
  hoverBonusTicks: number;
  hairPinReady: boolean;
  orbitingNeedles: number;
  revealSecrets: boolean;
  compassActive: boolean;
  deathExplosionDmg: number;
  hitEmberCount: number;
}
export function getTrinketTier(_state: SimState, _id: TrinketId): number { return 0; }
export function computeTrinketStats(_state: SimState): TrinketComputedStats {
  return {
    attackDamageMult: 1, flatAttackBonus: 0, attackReachMult: 1, vesselDamageMult: 1, vesselChargeMult: 1,
    vesselExtraBounces: 0, vesselBounceMultStep: 0, vesselSlingshot: false, vesselEmberTrail: false,
    vesselMissRefund: false, vesselHitRefill: false, healZoneHalfWidthBonus: 0, healRefillsVessel: false,
    healBarrier: false, postHealInvulnTicks: 0, overhealExtendsBuff: false, deathSaveRibbon: false,
    spikeDamageMult: 1, sparkDropMult: 1, extraSparkFlat: 0, slideEmbers: false, sprintEmbers: false,
    slamEmberShockwave: false, hoverBonusTicks: 0, hairPinReady: false, orbitingNeedles: 0,
    revealSecrets: false, compassActive: false, deathExplosionDmg: 0, hitEmberCount: 0,
  };
}
export function getUsedTrinketSlots(_state: SimState): number { return 0; }
export function canEquipTrinket(_state: SimState, _id: TrinketId): boolean { return false; }
export function toggleEquipTrinket(_state: SimState, _id: TrinketId): boolean { return false; }
export function upgradeTrinket(_state: SimState, _id: TrinketId): boolean { return false; }
