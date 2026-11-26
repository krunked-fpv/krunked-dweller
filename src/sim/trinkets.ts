import { PHYSICS, type SimState, type TrinketId } from '../contracts/index.ts';
import { TRINKET_MAP } from '../data/trinkets.ts';

export const ALL_TRINKET_IDS: readonly TrinketId[] = [
  'bone_keychain',
  'tiny_hex_idol',
  'winged_button',
  'trappers_locket',
  'rusted_prong',
  'twined_nails',
  'mothwing_scrap',
  'cinder_molar',
  'barbed_hook',
  'prism_shard',
  'nacre_pendant',
  'bound_clasp',
  'tarnished_coin',
  'wax_seal',
  'cracked_glass',
  'silver_band',
  'cracked_chime',
  'iron_thimble',
  'woven_tuft',
  'tin_cap',
  'watchers_lens',
  'silk_spool',
  'silver_ladle',
  'tallow_stub',
  'ember_phial',
  'brass_compass',
  'gilt_needle',
  'cicada_wing',
  'briar_pin',
  'cobalt_ribbon',
  'porcelain_head',
  'singed_lace',
];

/**
 * Defensive fallback slot costs used if `TRINKET_MAP` is unpopulated (e.g. isolated unit tests).
 */
const FALLBACK_SLOT_COSTS: Record<TrinketId, number> = {
  bone_keychain: 2,
  tiny_hex_idol: 2,
  winged_button: 1,
  trappers_locket: 1,
  rusted_prong: 2,
  twined_nails: 2,
  mothwing_scrap: 2,
  cinder_molar: 2,
  barbed_hook: 2,
  prism_shard: 2,
  nacre_pendant: 2,
  bound_clasp: 2,
  tarnished_coin: 1,
  wax_seal: 2,
  cracked_glass: 2,
  silver_band: 2,
  cracked_chime: 1,
  iron_thimble: 1,
  woven_tuft: 2,
  tin_cap: 2,
  watchers_lens: 1,
  silk_spool: 2,
  silver_ladle: 2,
  tallow_stub: 2,
  ember_phial: 2,
  brass_compass: 1,
  gilt_needle: 3,
  cicada_wing: 2,
  briar_pin: 2,
  cobalt_ribbon: 3,
  porcelain_head: 2,
  singed_lace: 2,
};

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

function getSlotCost(id: TrinketId): number {
  const def = TRINKET_MAP[id];
  if (def && typeof def.slotCost === 'number' && def.slotCost > 0) {
    return def.slotCost;
  }
  return FALLBACK_SLOT_COSTS[id] ?? 1;
}

function getMaxTier(id: TrinketId): number {
  const def = TRINKET_MAP[id];
  if (def && typeof def.maxTier === 'number' && def.maxTier >= 1) {
    return def.maxTier;
  }
  return 3;
}

function getUpgradeCost(id: TrinketId, currentTier: number): number {
  const def = TRINKET_MAP[id];
  if (def && Array.isArray(def.upgradeCosts) && typeof def.upgradeCosts[currentTier - 1] === 'number') {
    return def.upgradeCosts[currentTier - 1];
  }
  return currentTier === 1 ? 1 : 2;
}

/**
 * Returns active equipped tier (1..3) for a trinket, or 0 if not equipped.
 */
export function getTrinketTier(state: SimState, id: TrinketId): number {
  if (!state.player.equippedTrinkets.includes(id)) {
    return 0;
  }
  const owned = state.player.ownedTrinkets[id] ?? 0;
  if (owned <= 0) {
    return 1;
  }
  return Math.min(3, Math.floor(owned));
}

/**
 * Aggregates all 32 trinket passive & conditional effects across Tiers 1-3.
 */
export function computeTrinketStats(state: SimState): TrinketComputedStats {
  const stats: TrinketComputedStats = {
    attackDamageMult: 1,
    flatAttackBonus: 0,
    attackReachMult: 1,
    vesselDamageMult: 1,
    vesselChargeMult: 1,
    vesselExtraBounces: 0,
    vesselBounceMultStep: 0,
    vesselSlingshot: false,
    vesselEmberTrail: false,
    vesselMissRefund: false,
    vesselHitRefill: false,
    healZoneHalfWidthBonus: 0,
    healRefillsVessel: false,
    healBarrier: false,
    postHealInvulnTicks: 0,
    overhealExtendsBuff: false,
    deathSaveRibbon: false,
    spikeDamageMult: 1,
    sparkDropMult: 1,
    extraSparkFlat: 0,
    slideEmbers: false,
    sprintEmbers: false,
    slamEmberShockwave: false,
    hoverBonusTicks: 0,
    hairPinReady: false,
    orbitingNeedles: 0,
    revealSecrets: false,
    compassActive: false,
    deathExplosionDmg: 0,
    hitEmberCount: 0,
  };

  const p = state.player;
  const hpFrac = p.maxHp > 0 ? p.hp / p.maxHp : 1;

  for (let i = 0; i < p.equippedTrinkets.length; i++) {
    const id = p.equippedTrinkets[i];
    const t = getTrinketTier(state, id);
    if (t <= 0) continue;

    switch (id) {
      case 'bone_keychain':
        // Ember barrage when damaged
        stats.hitEmberCount += t === 1 ? 4 : t === 2 ? 6 : 8;
        break;

      case 'tiny_hex_idol':
        // Oil Vial heal refills Flaming Vessel charge
        stats.healRefillsVessel = true;
        stats.vesselChargeMult *= t === 1 ? 1.12 : t === 2 ? 1.24 : 1.38;
        break;

      case 'winged_button':
        // Extra flat Sparks on enemy kills + bonus drop scaling
        stats.extraSparkFlat += t === 1 ? 3 : t === 2 ? 6 : 10;
        stats.sparkDropMult *= t === 1 ? 1.12 : t === 2 ? 1.24 : 1.36;
        break;

      case 'trappers_locket':
        // Widens Oil Vial active-reload strike zone & accelerates vessel charge
        stats.healZoneHalfWidthBonus += t === 1 ? 0.06 : t === 2 ? 0.10 : 0.14;
        stats.vesselChargeMult *= t === 1 ? 1.20 : t === 2 ? 1.40 : 1.65;
        break;

      case 'rusted_prong':
        // Steady melee power with heightened edge at high flame HP (>= 75%)
        stats.attackDamageMult *= t === 1 ? 1.12 : t === 2 ? 1.22 : 1.34;
        if (hpFrac >= 0.75) {
          stats.attackDamageMult *= t === 1 ? 1.08 : t === 2 ? 1.12 : 1.18;
        }
        break;

      case 'twined_nails':
        // Slain enemies burst in a shrapnel explosion
        stats.deathExplosionDmg += t === 1 ? 24 : t === 2 ? 38 : 56;
        break;

      case 'mothwing_scrap':
        // Amplifies aerial melee strikes (plus mild ground lift)
        if (!p.grounded) {
          stats.attackDamageMult *= t === 1 ? 1.25 : t === 2 ? 1.42 : 1.62;
        } else {
          stats.attackDamageMult *= t === 1 ? 1.06 : t === 2 ? 1.12 : 1.18;
        }
        break;

      case 'cinder_molar':
        // Invincible slide leaves scorching embers behind
        stats.slideEmbers = true;
        break;

      case 'barbed_hook':
        // Flat melee damage boost (+ extra on downward pogo strikes)
        stats.flatAttackBonus += t === 1 ? 3 : t === 2 ? 6 : 10;
        if (p.attackDirY > 0) {
          stats.attackDamageMult *= t === 1 ? 1.15 : t === 2 ? 1.25 : 1.38;
        }
        break;

      case 'prism_shard':
        // Overhealing extends Relight Buff duration & gently widens heal zone
        stats.overhealExtendsBuff = true;
        stats.healZoneHalfWidthBonus += t === 1 ? 0.02 : t === 2 ? 0.04 : 0.07;
        break;

      case 'nacre_pendant':
        // Direct Flaming Vessel hits refill part of the Vessel gauge
        stats.vesselHitRefill = true;
        stats.vesselChargeMult *= t === 1 ? 1.12 : t === 2 ? 1.25 : 1.40;
        break;

      case 'bound_clasp':
        // Heavy Flaming Vessel blast damage & charge gain
        stats.vesselDamageMult *= t === 1 ? 1.25 : t === 2 ? 1.45 : 1.70;
        stats.vesselChargeMult *= t === 1 ? 1.18 : t === 2 ? 1.35 : 1.55;
        break;

      case 'tarnished_coin':
        // Multiplies Spark drops from foes and bosses
        stats.sparkDropMult *= t === 1 ? 1.35 : t === 2 ? 1.70 : 2.15;
        break;

      case 'wax_seal':
        // Steady Spark bonus & flat extra Sparks
        stats.sparkDropMult *= t === 1 ? 1.20 : t === 2 ? 1.40 : 1.65;
        stats.extraSparkFlat += t === 1 ? 2 : t === 2 ? 5 : 9;
        break;

      case 'cracked_glass':
        // Fierce melee damage surge below 50% flame HP (plus baseline bonus)
        if (hpFrac <= 0.5) {
          stats.attackDamageMult *= t === 1 ? 1.35 : t === 2 ? 1.55 : 1.80;
        } else {
          stats.attackDamageMult *= t === 1 ? 1.10 : t === 2 ? 1.20 : 1.30;
        }
        break;

      case 'silver_band': {
        // Scales melee damage with unbroken no-hit kill streak
        const streakBonus = Math.min(p.noHitKillStreak, 6) * t;
        stats.flatAttackBonus += (t === 1 ? 2 : t === 2 ? 4 : 6) + streakBonus;
        break;
      }

      case 'cracked_chime':
        // Refunds Flaming Vessel charge when a bottle misses every target
        stats.vesselMissRefund = true;
        stats.vesselDamageMult *= t === 1 ? 1.05 : t === 2 ? 1.12 : 1.20;
        break;

      case 'iron_thimble':
        // Reduces spike & hazard damage taken
        stats.spikeDamageMult *= t === 1 ? 0.50 : t === 2 ? 0.30 : 0.15;
        break;

      case 'woven_tuft':
        // Ground Slam emits a radial burst of embers on impact
        stats.slamEmberShockwave = true;
        break;

      case 'tin_cap':
        // Flaming Vessel bounces off walls, gaining power per bounce
        stats.vesselExtraBounces += t;
        stats.vesselBounceMultStep += t === 1 ? 0.20 : t === 2 ? 0.28 : 0.36;
        break;

      case 'watchers_lens':
        // Highlights hidden secret walls and concealed caches
        stats.revealSecrets = true;
        break;

      case 'silk_spool':
        // Launches Flaming Vessel in a fast slingshot trajectory
        stats.vesselSlingshot = true;
        stats.vesselDamageMult *= t === 1 ? 1.10 : t === 2 ? 1.20 : 1.32;
        break;

      case 'silver_ladle':
        // Surrounds Cinder with a protective ward while channeling Oil Vial
        stats.healBarrier = true;
        stats.healZoneHalfWidthBonus += t === 1 ? 0.03 : t === 2 ? 0.06 : 0.09;
        break;

      case 'tallow_stub':
        // Grants temporary invulnerability after completing an Oil Vial heal
        stats.postHealInvulnTicks += t === 1 ? 60 : t === 2 ? 105 : 150;
        break;

      case 'ember_phial':
        // Airborne Flaming Vessels rain burning embers in flight
        stats.vesselEmberTrail = true;
        break;

      case 'brass_compass':
        // Chimes near uncollected feathers, spirits, or hidden rooms
        stats.compassActive = true;
        break;

      case 'gilt_needle':
        // Summons orbiting defensive needles below 35% flame HP
        if (hpFrac <= 0.35) {
          stats.orbitingNeedles += t === 1 ? 2 : t === 2 ? 3 : 4;
        }
        break;

      case 'cicada_wing':
        // Extends Hover flight duration
        stats.hoverBonusTicks += t === 1 ? 16 : t === 2 ? 30 : 48;
        break;

      case 'briar_pin':
        // After 240 ticks without swinging, next strike deals 2.0x+ damage
        if (p.ticksSinceAttack >= PHYSICS.HAIR_PIN_WAIT_TICKS) {
          stats.hairPinReady = true;
        }
        break;

      case 'cobalt_ribbon':
        // Auto-consumes an Oil Vial to prevent lethal damage
        stats.deathSaveRibbon = true;
        break;

      case 'porcelain_head':
        // Extends matchstick melee slash reach
        stats.attackReachMult *= t === 1 ? 1.22 : t === 2 ? 1.38 : 1.56;
        break;

      case 'singed_lace':
        // Sprinting at full speed drops burning embers behind feet
        stats.sprintEmbers = true;
        break;
    }
  }

  return stats;
}

export function getUsedTrinketSlots(state: SimState): number {
  let used = 0;
  for (let i = 0; i < state.player.equippedTrinkets.length; i++) {
    used += getSlotCost(state.player.equippedTrinkets[i]);
  }
  return used;
}

export function canEquipTrinket(state: SimState, id: TrinketId): boolean {
  if ((state.player.ownedTrinkets[id] ?? 0) <= 0) {
    return false;
  }
  if (state.player.equippedTrinkets.includes(id)) {
    return false;
  }
  return getUsedTrinketSlots(state) + getSlotCost(id) <= state.player.trinketSlotCapacity;
}

export function toggleEquipTrinket(state: SimState, id: TrinketId): boolean {
  const idx = state.player.equippedTrinkets.indexOf(id);
  if (idx >= 0) {
    state.player.equippedTrinkets.splice(idx, 1);
    return true;
  }
  if (!canEquipTrinket(state, id)) {
    return false;
  }
  state.player.equippedTrinkets.push(id);
  return true;
}

export function upgradeTrinket(state: SimState, id: TrinketId): boolean {
  const currentTier = state.player.ownedTrinkets[id] ?? 0;
  if (currentTier <= 0) {
    return false;
  }
  const maxTier = getMaxTier(id);
  if (currentTier >= maxTier) {
    return false;
  }
  const cost = getUpgradeCost(id, currentTier);
  if (state.player.workshopTokens < cost) {
    return false;
  }
  state.player.workshopTokens -= cost;
  state.player.ownedTrinkets[id] = currentTier + 1;
  return true;
}
