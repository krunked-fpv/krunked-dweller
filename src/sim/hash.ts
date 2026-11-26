import type { AbilityId, SimState, TrinketId } from '../contracts/index.ts';

const FNV_OFFSET_BASIS = 0x811c9dc5;
const FNV_PRIME = 0x01000193;

const CANONICAL_ABILITY_IDS: readonly AbilityId[] = [
  'matchstick',
  'slide',
  'oil_vial',
  'flaming_vessel',
  'slingshot',
  'climb',
  'wall_sling',
  'wind_ride',
  'hover',
  'water_vessel',
  'endless_climb',
  'ground_slam_soar',
];

const CANONICAL_TRINKET_IDS: readonly TrinketId[] = [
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

function fnvByte(h: number, b: number): number {
  return Math.imul((h ^ (b & 0xff)) >>> 0, FNV_PRIME) >>> 0;
}

function fnvUint32(h: number, v: number): number {
  const u = v >>> 0;
  h = fnvByte(h, u);
  h = fnvByte(h, u >>> 8);
  h = fnvByte(h, u >>> 16);
  h = fnvByte(h, u >>> 24);
  return h;
}

function fnvNum(h: number, v: number): number {
  const q = Number.isFinite(v) ? Math.round(v * 1000) | 0 : 0;
  return fnvUint32(h, q);
}

function fnvBool(h: number, v: boolean): number {
  return fnvByte(h, v ? 1 : 0);
}

function fnvStr(h: number, s: string): number {
  h = fnvUint32(h, s.length);
  for (let i = 0; i < s.length; i++) {
    const code = s.charCodeAt(i);
    h = fnvByte(h, code);
    if (code > 0xff) {
      h = fnvByte(h, code >>> 8);
    }
  }
  return h;
}

/**
 * Canonical FNV-1a 32-bit hex digest of authoritative simulation state.
 * Deterministic across platforms and JS engines; ignores non-authoritative UI toast/camera noise.
 */
export function hashSimState(state: SimState): string {
  let h = FNV_OFFSET_BASIS;

  // Core clock & RNG
  h = fnvUint32(h, state.version);
  h = fnvUint32(h, state.tick);
  h = fnvUint32(h, state.rngState);
  h = fnvUint32(h, state.hitstopTicks);
  h = fnvStr(h, state.roomId);
  h = fnvStr(h, state.biomeId);
  h = fnvStr(h, state.difficulty);
  h = fnvStr(h, state.screen);

  // Player pose, health, resources, timers, abilities, trinkets
  const p = state.player;
  h = fnvNum(h, p.x);
  h = fnvNum(h, p.y);
  h = fnvNum(h, p.vx);
  h = fnvNum(h, p.vy);
  h = fnvNum(h, p.facing);
  h = fnvBool(h, p.grounded);
  h = fnvNum(h, p.onWallDir);
  h = fnvBool(h, p.onNet);
  h = fnvNum(h, p.netSide);
  h = fnvBool(h, p.inWater);
  h = fnvBool(h, p.inWind);
  h = fnvBool(h, p.ridingWaterVessel);

  h = fnvNum(h, p.hp);
  h = fnvNum(h, p.maxHp);
  h = fnvUint32(h, p.sparks);
  h = fnvUint32(h, p.oilVials);
  h = fnvUint32(h, p.maxOilVials);
  h = fnvNum(h, p.vesselCharge);
  h = fnvUint32(h, p.maxVesselSlots);
  h = fnvUint32(h, p.workshopTokens);
  h = fnvUint32(h, p.trinketSlotCapacity);

  h = fnvUint32(h, p.runHoldTicks);
  h = fnvNum(h, p.currentMoveCap);
  h = fnvUint32(h, p.slideTicks);
  h = fnvUint32(h, p.slideInvulnTicks);
  h = fnvUint32(h, p.dodgeCooldownTicks);
  h = fnvNum(h, p.stamina);
  h = fnvBool(h, p.climbing);
  h = fnvBool(h, p.hovering);
  h = fnvUint32(h, p.hoverTicksLeft);
  h = fnvUint32(h, p.bubbleFlightTicks);
  h = fnvBool(h, p.slamming);
  h = fnvBool(h, p.soaring);
  h = fnvUint32(h, p.soarTicks);
  h = fnvUint32(h, p.slingshotFloatTicks);
  h = fnvUint32(h, p.attackTicks);
  h = fnvUint32(h, p.attackCooldownTicks);
  h = fnvNum(h, p.attackDirX);
  h = fnvNum(h, p.attackDirY);
  h = fnvUint32(h, p.relightBuffTicks);
  h = fnvUint32(h, p.hurtInvulnTicks);
  h = fnvBool(h, p.healingActive);
  h = fnvNum(h, p.healProgress);
  h = fnvBool(h, p.healBarrierActive);
  h = fnvBool(h, p.slingshotAiming);
  h = fnvNum(h, p.slingshotAimAngle);
  h = fnvUint32(h, p.noHitKillStreak);
  h = fnvBool(h, p.torpedoUnlocked);
  h = fnvBool(h, p.godMode);

  for (let i = 0; i < CANONICAL_ABILITY_IDS.length; i++) {
    h = fnvBool(h, Boolean(p.abilities[CANONICAL_ABILITY_IDS[i]]));
  }
  for (let i = 0; i < CANONICAL_TRINKET_IDS.length; i++) {
    h = fnvUint32(h, p.ownedTrinkets[CANONICAL_TRINKET_IDS[i]] ?? 0);
  }
  h = fnvUint32(h, p.equippedTrinkets.length);
  for (let i = 0; i < p.equippedTrinkets.length; i++) {
    h = fnvStr(h, p.equippedTrinkets[i]);
  }

  // Stuck / flying matchstick
  const m = state.matchstick;
  h = fnvBool(h, m.active);
  h = fnvBool(h, m.flying);
  if (m.active) {
    h = fnvNum(h, m.x);
    h = fnvNum(h, m.y);
    h = fnvNum(h, m.vx);
    h = fnvNum(h, m.vy);
    h = fnvNum(h, m.angle);
    h = fnvNum(h, m.stuckNormalX);
    h = fnvNum(h, m.stuckNormalY);
    h = fnvUint32(h, m.lifeTicks);
  }

  // Flaming vessels
  h = fnvUint32(h, state.vessels.length);
  for (let i = 0; i < state.vessels.length; i++) {
    const v = state.vessels[i];
    h = fnvUint32(h, v.id);
    h = fnvNum(h, v.x);
    h = fnvNum(h, v.y);
    h = fnvNum(h, v.vx);
    h = fnvNum(h, v.vy);
    h = fnvBool(h, v.batted);
    h = fnvUint32(h, v.bouncesLeft);
    h = fnvUint32(h, v.lifeTicks);
  }

  // Projectiles
  h = fnvUint32(h, state.projectiles.length);
  for (let i = 0; i < state.projectiles.length; i++) {
    const pr = state.projectiles[i];
    h = fnvUint32(h, pr.id);
    h = fnvBool(h, pr.fromPlayer);
    h = fnvStr(h, pr.kind);
    h = fnvNum(h, pr.x);
    h = fnvNum(h, pr.y);
    h = fnvNum(h, pr.vx);
    h = fnvNum(h, pr.vy);
    h = fnvNum(h, pr.damage);
    h = fnvUint32(h, pr.lifeTicks);
  }

  // Enemies
  h = fnvUint32(h, state.enemies.length);
  for (let i = 0; i < state.enemies.length; i++) {
    const e = state.enemies[i];
    h = fnvUint32(h, e.id);
    h = fnvStr(h, e.archetype);
    h = fnvBool(h, e.alive);
    h = fnvNum(h, e.x);
    h = fnvNum(h, e.y);
    h = fnvNum(h, e.vx);
    h = fnvNum(h, e.vy);
    h = fnvNum(h, e.hp);
    h = fnvNum(h, e.facing);
    h = fnvStr(h, e.aiState);
    h = fnvUint32(h, e.aiTimer);
    h = fnvUint32(h, e.burnTicks);
  }

  // Boss
  const b = state.boss;
  h = fnvBool(h, b !== null);
  if (b !== null) {
    h = fnvStr(h, b.id);
    h = fnvBool(h, b.active);
    h = fnvBool(h, b.defeated);
    h = fnvNum(h, b.x);
    h = fnvNum(h, b.y);
    h = fnvNum(h, b.vx);
    h = fnvNum(h, b.vy);
    h = fnvNum(h, b.hp);
    h = fnvNum(h, b.maxHp);
    h = fnvUint32(h, b.phase);
    h = fnvNum(h, b.facing);
    h = fnvStr(h, b.aiPattern);
    h = fnvUint32(h, b.aiPhaseTick);
    h = fnvUint32(h, b.telegraphTicks);
    h = fnvUint32(h, b.attackCooldown);
    h = fnvUint32(h, b.subEntities.length);
    for (let i = 0; i < b.subEntities.length; i++) {
      const sub = b.subEntities[i];
      h = fnvNum(h, sub.x);
      h = fnvNum(h, sub.y);
      h = fnvNum(h, sub.hp);
      h = fnvStr(h, sub.kind);
    }
  }

  // Dynamic tiles & bubbles
  h = fnvUint32(h, state.crumbleTiles.length);
  for (let i = 0; i < state.crumbleTiles.length; i++) {
    const ct = state.crumbleTiles[i];
    h = fnvUint32(h, ct.col);
    h = fnvUint32(h, ct.row);
    h = fnvStr(h, ct.state);
    h = fnvUint32(h, ct.timer);
  }

  h = fnvUint32(h, state.bubbles.length);
  for (let i = 0; i < state.bubbles.length; i++) {
    const bub = state.bubbles[i];
    h = fnvUint32(h, bub.id);
    h = fnvNum(h, bub.x);
    h = fnvNum(h, bub.y);
    h = fnvUint32(h, bub.respawnTicks);
  }

  // Progression counts & key flags
  const prog = state.progression;
  h = fnvUint32(h, prog.visitedRooms.length);
  h = fnvUint32(h, prog.activatedSaveTents.length);
  h = fnvStr(h, prog.lastSaveTentRoomId);
  h = fnvUint32(h, prog.collectedPickups.length);
  h = fnvUint32(h, prog.brokenWalls.length);
  h = fnvUint32(h, prog.flippedSwitches.length);
  h = fnvUint32(h, prog.defeatedBosses.length);
  h = fnvUint32(h, prog.rescuedFamily.length);
  h = fnvBool(h, prog.scroungeRescued);
  h = fnvUint32(h, prog.scroungePartsCollected);
  h = fnvUint32(h, prog.goldenFeathers);
  h = fnvUint32(h, prog.spiritsCollected);
  h = fnvUint32(h, prog.witchFragments);
  h = fnvUint32(h, prog.storyPages.length);
  h = fnvBool(h, prog.goldenKeyOwned);
  h = fnvBool(h, prog.elevatorRepaired);
  h = fnvBool(h, prog.mapMarkersOwned);
  h = fnvBool(h, prog.deathmatchCleared);

  // Mode state
  const ms = state.modeState;
  h = fnvStr(h, ms.mode);
  h = fnvUint32(h, ms.bossRushIndex);
  h = fnvUint32(h, ms.bossRushElapsedTicks);
  h = fnvStr(h, ms.activeTrialId ?? '');
  h = fnvUint32(h, ms.trialElapsedTicks);
  h = fnvBool(h, ms.trialActive);
  h = fnvUint32(h, ms.deathmatchWave);
  h = fnvBool(h, ms.deathmatchTookDamage);
  h = fnvUint32(h, ms.speedrunTicks);

  return (h >>> 0).toString(16).padStart(8, '0');
}
