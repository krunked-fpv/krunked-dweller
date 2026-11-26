/**
 * Krunked Dweller — Gate A: Asset, Audio, Mechanic Oracle & IP Hygiene Verifier
 *
 * Run via `npm run verify:assets`.
 * - Verifies all Built-In registries (15 biomes, 13 bosses, 12 abilities, 32 trinkets,
 *   15 enemies, >=70 rooms), soundManifest mappings, and StorybookAtlas regions.
 * - When `.krunked-dweller-assets/oracle.json` & `manifest.json` exist locally,
 *   enforces exact mechanic oracle parity and retail audio bucket coverage.
 *   Passes gracefully in CI when `.krunked-dweller-assets/` is absent.
 * - Enforces Standalone Rebrand Hygiene (zero leaked retail names in player-facing text).
 * - Enforces IP & Repository Hygiene (`git ls-files` + `dist/` scan).
 */

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {
  PHYSICS,
  type BiomeId,
  type BossId,
  type SimEvent,
} from '../../src/contracts/index.ts';
import { AssetRegistry } from '../../src/assets/AssetRegistry.ts';
import {
  StorybookAtlas,
  type AtlasRegionKey,
} from '../../src/assets/ProceduralStorybookAtlas.ts';
import {
  BIOME_AUDIO_MANIFEST,
  BOSS_AUDIO_MANIFEST,
  SFX_MANIFEST,
} from '../../src/audio/soundManifest.ts';
import { ABILITIES } from '../../src/data/abilities.ts';
import { BIOME_MAP, BIOMES } from '../../src/data/biomes.ts';
import { BOSS_MAP, BOSSES } from '../../src/data/bosses.ts';
import { ENEMY_MAP, ENEMIES } from '../../src/data/enemies.ts';
import { MAIL_ENTRIES, SHOP_ITEMS, TIME_TRIALS } from '../../src/data/shopAndMail.ts';
import { TRINKET_MAP, TRINKETS } from '../../src/data/trinkets.ts';
import { ROOM_MAP, ROOMS } from '../../src/data/world.ts';

interface CheckResult {
  name: string;
  status: 'PASS' | 'FAIL' | 'SKIP';
  details: string;
}

const results: CheckResult[] = [];

function recordPass(name: string, details: string): void {
  results.push({ name, status: 'PASS', details });
}

function recordFail(name: string, details: string): void {
  results.push({ name, status: 'FAIL', details });
}

function recordSkip(name: string, details: string): void {
  results.push({ name, status: 'SKIP', details });
}

function nonEmpty(s: unknown): boolean {
  return typeof s === 'string' && s.trim().length > 0;
}

function collectFilesRecursive(dir: string): string[] {
  const out: string[] = [];
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...collectFilesRecursive(full));
    } else {
      out.push(full);
    }
  }
  return out;
}

// ============================================================================
// 1. BUILT-IN ASSET, CATALOG & AUDIO REGISTRY CHECKS
// ============================================================================

function checkBuiltInRegistries(): void {
  const errors: string[] = [];

  if (BIOMES.length !== 15) errors.push(`Expected 15 biomes, got ${BIOMES.length}`);
  if (BOSSES.length !== 13) errors.push(`Expected 13 bosses, got ${BOSSES.length}`);
  if (ABILITIES.length !== 12) errors.push(`Expected 12 abilities, got ${ABILITIES.length}`);
  if (TRINKETS.length !== 32) errors.push(`Expected 32 trinkets, got ${TRINKETS.length}`);
  if (ENEMIES.length !== 15) errors.push(`Expected 15 enemies, got ${ENEMIES.length}`);
  if (ROOMS.length < 70) errors.push(`Expected >=70 rooms, got ${ROOMS.length}`);

  // Check Biomes
  const seenBiomes = new Set<string>();
  for (const b of BIOMES) {
    if (seenBiomes.has(b.id)) errors.push(`Duplicate BiomeDef id: ${b.id}`);
    seenBiomes.add(b.id);
    if (
      !nonEmpty(b.id) ||
      !nonEmpty(b.retailCode) ||
      !nonEmpty(b.name) ||
      !nonEmpty(b.subtitle) ||
      !nonEmpty(b.musicTrack) ||
      !nonEmpty(b.ambientTrack) ||
      !nonEmpty(b.retailMusicId) ||
      !nonEmpty(b.retailAmbientId) ||
      !nonEmpty(b.retailTilesetId)
    ) {
      errors.push(`BiomeDef ${b.id} has empty required string fields`);
    }
    const audioEntry = BIOME_AUDIO_MANIFEST[b.id];
    if (!audioEntry) {
      errors.push(`Biome ${b.id} missing from BIOME_AUDIO_MANIFEST`);
    } else if (
      !nonEmpty(audioEntry.musicMotif) ||
      !nonEmpty(audioEntry.ambientBed) ||
      !nonEmpty(audioEntry.retailMusicKey) ||
      !nonEmpty(audioEntry.retailAmbientKey)
    ) {
      errors.push(`Biome ${b.id} has empty audio mapping in BIOME_AUDIO_MANIFEST`);
    }
    if (b.bossId && !BOSS_MAP[b.bossId]) {
      errors.push(`Biome ${b.id} references unknown bossId: ${b.bossId}`);
    }
    if (b.saveTentRoomId) {
      const stRoom = ROOM_MAP[b.saveTentRoomId];
      if (!stRoom || !stRoom.props.some((p) => p.kind === 'save_tent')) {
        errors.push(`Biome ${b.id} saveTentRoomId ${b.saveTentRoomId} lacks save_tent prop`);
      }
    }
  }

  // Check Bosses
  const seenBosses = new Set<string>();
  for (const boss of BOSSES) {
    if (seenBosses.has(boss.id)) errors.push(`Duplicate BossDef id: ${boss.id}`);
    seenBosses.add(boss.id);
    if (
      !nonEmpty(boss.id) ||
      !nonEmpty(boss.retailId) ||
      !nonEmpty(boss.name) ||
      !nonEmpty(boss.title) ||
      !nonEmpty(boss.musicTrack) ||
      !nonEmpty(boss.retailMusicId) ||
      !nonEmpty(boss.roomId)
    ) {
      errors.push(`BossDef ${boss.id} has empty required string fields`);
    }
    if (!BIOME_MAP[boss.biomeId]) {
      errors.push(`BossDef ${boss.id} references invalid biomeId: ${boss.biomeId}`);
    }
    const arena = ROOM_MAP[boss.roomId];
    if (!arena || !arena.isBossArena || arena.bossId !== boss.id) {
      errors.push(`BossDef ${boss.id} roomId ${boss.roomId} is not a matching boss arena`);
    }
    if (
      boss.baseHp <= 0 ||
      boss.hpByDifficulty.EASY <= 0 ||
      boss.hpByDifficulty.NORMAL !== boss.baseHp ||
      boss.hpByDifficulty.HARD <= 0
    ) {
      errors.push(`BossDef ${boss.id} has invalid HP pool`);
    }
    const audioEntry = BOSS_AUDIO_MANIFEST[boss.id];
    if (!audioEntry) {
      errors.push(`Boss ${boss.id} missing from BOSS_AUDIO_MANIFEST`);
    } else if (
      !nonEmpty(audioEntry.musicMotif) ||
      !nonEmpty(audioEntry.retailMusicKey) ||
      audioEntry.phasePlaybackRates.length !== 3
    ) {
      errors.push(`Boss ${boss.id} has incomplete BOSS_AUDIO_MANIFEST entry`);
    }
  }

  // Check Abilities
  const seenAbilities = new Set<string>();
  for (const ab of ABILITIES) {
    if (seenAbilities.has(ab.id)) errors.push(`Duplicate AbilityDef id: ${ab.id}`);
    seenAbilities.add(ab.id);
    if (
      !nonEmpty(ab.id) ||
      !nonEmpty(ab.retailId) ||
      !nonEmpty(ab.name) ||
      !nonEmpty(ab.description) ||
      !nonEmpty(ab.controlHint)
    ) {
      errors.push(`AbilityDef ${ab.id} has empty fields`);
    }
    if (!BIOME_MAP[ab.unlockBiome]) {
      errors.push(`AbilityDef ${ab.id} has invalid unlockBiome: ${ab.unlockBiome}`);
    }
  }

  // Check Trinkets
  const seenTrinkets = new Set<string>();
  for (const tr of TRINKETS) {
    if (seenTrinkets.has(tr.id)) errors.push(`Duplicate TrinketDef id: ${tr.id}`);
    seenTrinkets.add(tr.id);
    if (!nonEmpty(tr.id) || !nonEmpty(tr.retailId) || !nonEmpty(tr.name) || !nonEmpty(tr.description)) {
      errors.push(`TrinketDef ${tr.id} has empty fields`);
    }
    if (tr.slotCost < 1 || tr.slotCost > 4) {
      errors.push(`TrinketDef ${tr.id} slotCost out of 1..4 range: ${tr.slotCost}`);
    }
    if (tr.upgradeCosts.length !== tr.maxTier - 1) {
      errors.push(`TrinketDef ${tr.id} upgradeCosts length mismatch for maxTier ${tr.maxTier}`);
    }
    if (tr.tierNotes.length !== tr.maxTier) {
      errors.push(`TrinketDef ${tr.id} tierNotes length mismatch for maxTier ${tr.maxTier}`);
    }
    if (tr.sourceBiome !== 'SHOP' && !BIOME_MAP[tr.sourceBiome]) {
      errors.push(`TrinketDef ${tr.id} invalid sourceBiome: ${tr.sourceBiome}`);
    }
  }

  // Check Enemies
  const seenEnemies = new Set<string>();
  for (const en of ENEMIES) {
    if (seenEnemies.has(en.archetype)) errors.push(`Duplicate EnemyDef: ${en.archetype}`);
    seenEnemies.add(en.archetype);
    if (!nonEmpty(en.archetype) || !nonEmpty(en.retailId) || !nonEmpty(en.name) || !nonEmpty(en.tint)) {
      errors.push(`EnemyDef ${en.archetype} has empty string fields`);
    }
    if (en.hp <= 0 || en.damage <= 0 || en.speed <= 0 || en.width <= 0 || en.height <= 0) {
      errors.push(`EnemyDef ${en.archetype} has non-positive stats`);
    }
  }

  // Check Rooms
  const seenRooms = new Set<string>();
  for (const r of ROOMS) {
    if (seenRooms.has(r.id)) errors.push(`Duplicate RoomDef id: ${r.id}`);
    seenRooms.add(r.id);
    if (!nonEmpty(r.id) || !nonEmpty(r.retailRoomId) || !nonEmpty(r.name)) {
      errors.push(`RoomDef ${r.id} has empty key/name`);
    }
    if (!BIOME_MAP[r.biomeId]) {
      errors.push(`RoomDef ${r.id} references invalid biomeId: ${r.biomeId}`);
    }
    if (r.cols <= 0 || r.rows <= 0 || r.tiles.length !== r.cols * r.rows) {
      errors.push(`RoomDef ${r.id} tile grid length ${r.tiles.length} !== ${r.cols}*${r.rows}`);
    }
    for (let i = 0; i < r.tiles.length; i++) {
      const t = r.tiles[i];
      if (!Number.isInteger(t) || t < 0 || t > 12) {
        errors.push(`RoomDef ${r.id} has out-of-range tile value ${t} at index ${i}`);
        break;
      }
    }
    for (const ex of r.exits) {
      if (!ROOM_MAP[ex.targetRoomId]) {
        errors.push(`RoomDef ${r.id} exit ${ex.id} targets missing room ${ex.targetRoomId}`);
      }
    }
    for (const e of r.enemies) {
      if (!ENEMY_MAP[e.archetype]) {
        errors.push(`RoomDef ${r.id} spawns unknown enemy archetype ${e.archetype}`);
      }
    }
    for (const pk of r.pickups) {
      if (pk.kind === 'trinket' && (!pk.trinketId || !TRINKET_MAP[pk.trinketId])) {
        errors.push(`RoomDef ${r.id} pickup ${pk.id} has invalid trinketId ${pk.trinketId}`);
      }
    }
  }

  // Check all 31 SimEvent types in SFX_MANIFEST
  const allEventTypes: readonly SimEvent['type'][] = [
    'footstep',
    'jump',
    'wall_jump',
    'slide',
    'slash',
    'hit',
    'enemy_die',
    'boss_phase',
    'boss_defeat',
    'slingshot_fire',
    'slingshot_stick',
    'slingshot_spring',
    'vessel_throw',
    'vessel_bat',
    'vessel_explode',
    'heal_start',
    'heal_success',
    'heal_fail',
    'slam_impact',
    'soar_start',
    'pickup',
    'save_tent_rest',
    'door_transition',
    'player_hurt',
    'player_die',
    'trinket_proc',
    'switch_flip',
    'torpedo_fire',
    'water_splash',
    'compass_chime',
    'victory',
  ];
  for (const evType of allEventTypes) {
    const sfx = SFX_MANIFEST[evType];
    if (!sfx || !nonEmpty(sfx.logicalKey) || !nonEmpty(sfx.retailKey)) {
      errors.push(`SFX_MANIFEST missing or empty entry for SimEvent: ${evType}`);
    } else if (sfx.maxPolyphony < 1 || sfx.maxPolyphony > 4) {
      errors.push(`SFX_MANIFEST[${evType}].maxPolyphony (${sfx.maxPolyphony}) out of 1..4`);
    }
  }

  // Check Built-In StorybookAtlas region references
  const reg = new AssetRegistry();
  const atlas = new StorybookAtlas(reg);
  const requiredAtlasKeys: readonly AtlasRegionKey[] = [
    'solid_white',
    'soft_circle',
    'ink_circle',
    'tile_solid_0',
    'tile_solid_1',
    'tile_solid_2',
    'tile_solid_3',
    'tile_oneway',
    'tile_spike',
    'tile_net',
    'tile_breakable',
    'tile_water',
    'tile_wind_up',
    'tile_crumble',
    'tile_golden_gate',
    'tile_secret_wall',
    'tile_bounce_pad',
    'tile_boss_gate',
    'prop_save_tent',
    'prop_campfire',
    'prop_lantern',
    'prop_signpost',
    'prop_switch',
    'prop_elevator',
    'prop_water_vessel',
    'prop_bubble',
    'prop_pedestal',
    'prop_totem',
    'pickup_feather',
    'pickup_spirit',
    'pickup_spark',
    'pickup_vial',
    'pickup_vessel',
    'pickup_trinket',
    'pickup_ability',
    'pickup_key',
    'pickup_page',
    'cloak_body',
    'bird_head',
    'wing_feather',
    'limb_seg',
    'matchstick_shaft',
    'flame_plume',
    'slash_arc',
    'boss_hood',
    'boss_scythe',
    'thorn_blade',
    'crown_hat',
    'npc_cloak',
    'family_chick',
    'par_spire',
    'par_hill',
    'par_mist',
    'boss_crown',
    'clockwork_gear',
    'mirror_frame',
    'empress_hand',
    'boss_mask',
    'spirit_bell',
    'boss_antler',
    'witch_hat',
    'grave_spade',
    'boss_jaw',
    'autumn_leaf',
    'cathedral_arch',
    'hive_cocoon',
    'lightbeam_ribbon',
  ];
  for (const key of requiredAtlasKeys) {
    const region = atlas.getRegion(key);
    if (
      !region ||
      region.w <= 0 ||
      region.h <= 0 ||
      region.u0 < 0 ||
      region.v0 < 0 ||
      region.u1 > 1 ||
      region.v1 > 1 ||
      region.u0 >= region.u1 ||
      region.v0 >= region.v1
    ) {
      errors.push(`StorybookAtlas region invalid for key: ${key}`);
    }
  }

  if (errors.length === 0) {
    recordPass(
      'Built-In Asset, Catalog & Audio Registries',
      `${BIOMES.length} biomes, ${BOSSES.length} bosses, ${ABILITIES.length} abilities, ${TRINKETS.length} trinkets, ${ENEMIES.length} enemies, ${ROOMS.length} rooms, ${allEventTypes.length} SFX, ${requiredAtlasKeys.length} atlas regions`,
    );
  } else {
    recordFail(
      'Built-In Asset, Catalog & Audio Registries',
      `${errors.length} error(s): ${errors.slice(0, 6).join('; ')}`,
    );
  }
}

// ============================================================================
// 2. LOCAL CUSTOM PACK & MECHANIC ORACLE PARITY CHECKS
// ============================================================================

interface OracleConstantEntry {
  value: number;
  provenance: string;
  source: string;
}

interface OracleFile {
  schemaVersion: number;
  retailPresent: boolean;
  constants: Record<string, OracleConstantEntry>;
  catalog: {
    biomes: OracleConstantEntry;
    biomeIds: BiomeId[];
    bosses: OracleConstantEntry;
    bossHpNormal: Record<BossId, number>;
    bossGroundTruth: Record<BossId, { normalHp: number; phaseThresholds: number[] }>;
    briarEmpressHpByDifficulty: {
      EASY: OracleConstantEntry;
      NORMAL: OracleConstantEntry;
      HARD: OracleConstantEntry;
    };
    trinkets: OracleConstantEntry;
    abilities: OracleConstantEntry;
    goldenFeathers: OracleConstantEntry;
    spirits: OracleConstantEntry;
  };
}

interface PackManifestFile {
  version: number;
  counts: {
    textures: number;
    sprites: number;
    backgrounds: number;
    sfx: number;
    music: number;
    ambient: number;
    rooms: number;
  };
  textures: Record<string, string>;
  sprites: Record<string, unknown>;
  audio: {
    sfx: Record<string, string>;
    music: Record<string, string>;
    ambient: Record<string, string>;
  };
}

function checkLocalPackAndOracle(): void {
  const packDir = path.resolve(process.cwd(), '.krunked-dweller-assets');
  const oraclePath = path.join(packDir, 'oracle.json');
  const manifestPath = path.join(packDir, 'manifest.json');

  // Always verify world collectible totals even in CI standalone mode
  const worldFeatherCount = ROOMS.reduce(
    (sum, r) =>
      sum + r.pickups.filter((p) => p.kind === 'golden_feather').reduce((s, p) => s + (p.amount ?? 1), 0),
    0,
  );
  const worldSpiritCount = ROOMS.reduce(
    (sum, r) =>
      sum + r.pickups.filter((p) => p.kind === 'spirit').reduce((s, p) => s + (p.amount ?? 1), 0),
    0,
  );
  const worldWitchFragmentCount = ROOMS.reduce(
    (sum, r) =>
      sum + r.pickups.filter((p) => p.kind === 'witch_fragment').reduce((s, p) => s + (p.amount ?? 1), 0),
    0,
  );

  const collectibleErrors: string[] = [];
  if (worldFeatherCount !== 7) collectibleErrors.push(`goldenFeathers=${worldFeatherCount} !== 7`);
  if (worldSpiritCount !== 20) collectibleErrors.push(`spirits=${worldSpiritCount} !== 20`);
  if (worldWitchFragmentCount !== 5) collectibleErrors.push(`witchFragments=${worldWitchFragmentCount} !== 5`);
  const empress = BOSS_MAP.briar_empress;
  if (
    !empress ||
    empress.hpByDifficulty.EASY !== 900 ||
    empress.hpByDifficulty.NORMAL !== 1100 ||
    empress.hpByDifficulty.HARD !== 1200
  ) {
    collectibleErrors.push('Briar Empress HP pools do not match 900/1100/1200');
  }
  if (collectibleErrors.length === 0) {
    recordPass(
      'World Collectibles & Boss Ground-Truth Totals',
      `7 golden feathers, 20 lost spirits, 5 witch fragments, Briar Empress 900/1100/1200`,
    );
  } else {
    recordFail('World Collectibles & Boss Ground-Truth Totals', collectibleErrors.join('; '));
  }

  if (!fs.existsSync(oraclePath) || !fs.existsSync(manifestPath)) {
    recordSkip(
      'Local Custom Pack & Mechanic Oracle Parity',
      '.krunked-dweller-assets/ not present (standalone/CI mode) — built-in verification sufficient',
    );
    return;
  }

  const oracle = JSON.parse(fs.readFileSync(oraclePath, 'utf8')) as OracleFile;
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as PackManifestFile;

  // 2a. Physics constant parity against oracle.json
  const physicsChecks: Array<[keyof typeof PHYSICS, number]> = [
    ['SIM_HZ', 60],
    ['CAMERA_W', 2560],
    ['CAMERA_H', 1440],
    ['TILE_SIZE', 192],
    ['PLAYER_W', 80],
    ['PLAYER_H', 147],
    ['GRV', 0.65],
    ['WALK_SP', 10],
    ['RUN_SP', 16],
    ['JUMP_IMPULSE', -25],
    ['CUT_JUMP', 0.55],
    ['WALL_JUMP_VSP', -23],
    ['WALL_JUMP_HSP', 8],
    ['STAMINA_MAX', 70],
    ['SLIDE_INVULN_TICKS', 20],
    ['DODGE_COOLDOWN_TICKS', 28],
    ['SLAM_VSP', 30],
    ['SOAR_VSP', -22],
    ['VESSEL_TOSS_VX', 10],
    ['VESSEL_TOSS_VY', -15],
    ['VESSEL_BAT_VX', 20],
    ['VESSEL_BAT_VY', -2],
    ['BASE_HOVER_TICKS', 20],
  ];

  const physicsErrors: string[] = [];
  for (const [key, expected] of physicsChecks) {
    const codeVal = PHYSICS[key];
    const oracleVal = oracle.constants?.[key]?.value;
    if (codeVal !== expected) {
      physicsErrors.push(`PHYSICS.${key}=${codeVal} !== expected ${expected}`);
    }
    if (oracleVal !== expected || codeVal !== oracleVal) {
      physicsErrors.push(`oracle.${key}=${oracleVal} !== PHYSICS.${key}=${codeVal}`);
    }
  }

  // Also cross-check every other shared constant in oracle.constants
  for (const [key, entry] of Object.entries(oracle.constants ?? {})) {
    if (key in PHYSICS) {
      const codeVal = PHYSICS[key as keyof typeof PHYSICS];
      if (codeVal !== entry.value) {
        physicsErrors.push(`PHYSICS.${key}=${codeVal} !== oracle.constants.${key}=${entry.value}`);
      }
    }
  }

  if (physicsErrors.length === 0) {
    recordPass(
      'Mechanic Oracle Physics Parity',
      `All ${physicsChecks.length} core constants + ${Object.keys(oracle.constants ?? {}).length} total oracle constants match PHYSICS`,
    );
  } else {
    recordFail('Mechanic Oracle Physics Parity', physicsErrors.slice(0, 8).join('; '));
  }

  // 2b. Catalog counts & Boss HP parity against oracle.json
  const catalogErrors: string[] = [];
  if (BIOMES.length !== oracle.catalog.biomes.value || BIOMES.length !== 15) {
    catalogErrors.push(`Biomes ${BIOMES.length} vs oracle ${oracle.catalog.biomes.value}`);
  }
  if (BOSSES.length !== oracle.catalog.bosses.value || BOSSES.length !== 13) {
    catalogErrors.push(`Bosses ${BOSSES.length} vs oracle ${oracle.catalog.bosses.value}`);
  }
  if (TRINKETS.length !== oracle.catalog.trinkets.value || TRINKETS.length !== 32) {
    catalogErrors.push(`Trinkets ${TRINKETS.length} vs oracle ${oracle.catalog.trinkets.value}`);
  }
  if (ABILITIES.length !== oracle.catalog.abilities.value || ABILITIES.length !== 12) {
    catalogErrors.push(`Abilities ${ABILITIES.length} vs oracle ${oracle.catalog.abilities.value}`);
  }
  if (worldFeatherCount !== oracle.catalog.goldenFeathers.value || worldFeatherCount !== 7) {
    catalogErrors.push(`Feathers ${worldFeatherCount} vs oracle ${oracle.catalog.goldenFeathers.value}`);
  }
  if (worldSpiritCount !== oracle.catalog.spirits.value || worldSpiritCount !== 20) {
    catalogErrors.push(`Spirits ${worldSpiritCount} vs oracle ${oracle.catalog.spirits.value}`);
  }
  if (worldWitchFragmentCount !== 5) {
    catalogErrors.push(`Witch fragments ${worldWitchFragmentCount} !== 5`);
  }

  for (const boss of BOSSES) {
    const oracleHp = oracle.catalog.bossHpNormal[boss.id];
    if (boss.baseHp !== oracleHp || boss.hpByDifficulty.NORMAL !== oracleHp) {
      catalogErrors.push(`Boss ${boss.id} HP ${boss.baseHp} !== oracle ${oracleHp}`);
    }
    const gt = oracle.catalog.bossGroundTruth[boss.id];
    if (gt) {
      const sameThresh =
        gt.phaseThresholds.length === boss.phaseThresholds.length &&
        gt.phaseThresholds.every((v, idx) => v === boss.phaseThresholds[idx]);
      if (!sameThresh) {
        catalogErrors.push(
          `Boss ${boss.id} phaseThresholds [${boss.phaseThresholds}] !== oracle [${gt.phaseThresholds}]`,
        );
      }
    }
  }

  const empOracle = oracle.catalog.briarEmpressHpByDifficulty;
  if (
    empress.hpByDifficulty.EASY !== empOracle.EASY.value ||
    empress.hpByDifficulty.NORMAL !== empOracle.NORMAL.value ||
    empress.hpByDifficulty.HARD !== empOracle.HARD.value
  ) {
    catalogErrors.push('Briar Empress difficulty HP mismatch against oracle');
  }

  if (catalogErrors.length === 0) {
    recordPass(
      'Oracle Catalog & Boss HP Parity',
      `15 biomes, 13 boss HP pools (Briar Empress 900/1100/1200), 32 trinkets, 12 abilities, 7 feathers, 20 spirits, 5 witch fragments`,
    );
  } else {
    recordFail('Oracle Catalog & Boss HP Parity', catalogErrors.slice(0, 8).join('; '));
  }

  // 2c. Retail Audio Bucket & Custom Pack Manifest Verification
  const audioErrors: string[] = [];
  const musicBucket = manifest.audio?.music ?? {};
  const ambientBucket = manifest.audio?.ambient ?? {};
  const sfxBucket = manifest.audio?.sfx ?? {};

  for (const b of BIOMES) {
    if (!musicBucket[b.retailMusicId]) {
      audioErrors.push(`BIOMES[${b.id}].retailMusicId "${b.retailMusicId}" missing from manifest.audio.music`);
    } else if (!fs.existsSync(path.join(packDir, musicBucket[b.retailMusicId]))) {
      audioErrors.push(`BIOMES[${b.id}] music file missing on disk: ${musicBucket[b.retailMusicId]}`);
    }
    if (!ambientBucket[b.retailAmbientId]) {
      audioErrors.push(
        `BIOMES[${b.id}].retailAmbientId "${b.retailAmbientId}" missing from manifest.audio.ambient`,
      );
    } else if (!fs.existsSync(path.join(packDir, ambientBucket[b.retailAmbientId]))) {
      audioErrors.push(`BIOMES[${b.id}] ambient file missing on disk: ${ambientBucket[b.retailAmbientId]}`);
    }
  }

  for (const boss of BOSSES) {
    if (!musicBucket[boss.retailMusicId]) {
      audioErrors.push(
        `BOSSES[${boss.id}].retailMusicId "${boss.retailMusicId}" missing from manifest.audio.music`,
      );
    } else if (!fs.existsSync(path.join(packDir, musicBucket[boss.retailMusicId]))) {
      audioErrors.push(`BOSSES[${boss.id}] music file missing on disk: ${musicBucket[boss.retailMusicId]}`);
    }

    // Verify BOSS_AUDIO_MANIFEST has at least one resolvable key (primary or fallback)
    const bossAudio = BOSS_AUDIO_MANIFEST[boss.id];
    const candidates = [bossAudio.retailMusicKey, ...bossAudio.retailMusicFallbacks];
    if (!candidates.some((k) => Boolean(musicBucket[k]))) {
      audioErrors.push(`BOSS_AUDIO_MANIFEST[${boss.id}] has zero resolvable keys in manifest.audio.music`);
    }
  }

  for (const [evType, sfx] of Object.entries(SFX_MANIFEST)) {
    if (!sfxBucket[sfx.retailKey]) {
      audioErrors.push(`SFX_MANIFEST[${evType}].retailKey "${sfx.retailKey}" missing from manifest.audio.sfx`);
    }
  }

  if (audioErrors.length === 0) {
    recordPass(
      'Custom Pack Audio Manifest Parity',
      `All 15 biome music/ambient IDs, 13 boss music IDs, and ${Object.keys(SFX_MANIFEST).length} SFX keys exist in manifest.json & on disk`,
    );
  } else {
    recordFail('Custom Pack Audio Manifest Parity', audioErrors.slice(0, 8).join('; '));
  }
}

// ============================================================================
// 3. STANDALONE REBRAND HYGIENE CHECK
// ============================================================================

function checkStandaloneRebrandHygiene(): void {
  const forbiddenNames = [
    'Well Dweller',
    'Egbert',
    'Magda',
    'Looter',
    'Ilda',
    'Squinton',
    'Barge',
    'Glimmer',
  ];
  const playerFacingKeys = new Set([
    'name',
    'title',
    'subtitle',
    'description',
    'body',
    'text',
    'label',
    'sender',
    'subject',
  ]);
  const regexes = forbiddenNames.map((name) => ({
    name,
    rx: new RegExp(`\\b${name.replace(/\s+/g, '\\s+')}\\b`, 'i'),
  }));

  const leaks: string[] = [];
  let scannedStrings = 0;

  function scanValue(val: unknown, trail: string): void {
    if (Array.isArray(val)) {
      for (let i = 0; i < val.length; i++) {
        scanValue(val[i], `${trail}[${i}]`);
      }
      return;
    }
    if (val && typeof val === 'object') {
      for (const [key, child] of Object.entries(val)) {
        if (playerFacingKeys.has(key) && typeof child === 'string') {
          scannedStrings++;
          for (const { name, rx } of regexes) {
            if (rx.test(child)) {
              leaks.push(`${trail}.${key} leaked "${name}": "${child}"`);
            }
          }
        } else if (child && typeof child === 'object') {
          scanValue(child, `${trail}.${key}`);
        }
      }
    }
  }

  scanValue(
    {
      BIOMES,
      BOSSES,
      ABILITIES,
      TRINKETS,
      ENEMIES,
      SHOP_ITEMS,
      MAIL_ENTRIES,
      TIME_TRIALS,
      ROOMS,
    },
    'src/data',
  );

  if (leaks.length === 0) {
    recordPass(
      'Standalone Rebrand Hygiene',
      `Scanned ${scannedStrings} player-facing strings across src/data/ — ZERO retail brand/character leaks`,
    );
  } else {
    recordFail('Standalone Rebrand Hygiene', `${leaks.length} leak(s): ${leaks.slice(0, 6).join('; ')}`);
  }
}

// ============================================================================
// 4. IP & REPOSITORY HYGIENE CHECK (`git ls-files` + `dist/`)
// ============================================================================

function checkIpAndRepoHygiene(): void {
  const repoErrors: string[] = [];
  const forbiddenExts = ['.win', '.dat', '.exe', '.dll'];

  try {
    const trackedRaw = execFileSync('git', ['ls-files'], {
      cwd: process.cwd(),
      encoding: 'utf8',
    });
    const trackedFiles = trackedRaw
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);

    for (const file of trackedFiles) {
      const normalized = file.replace(/\\/g, '/');
      const lower = normalized.toLowerCase();
      if (lower.startsWith('.krunked-dweller-assets/') || lower.includes('/.krunked-dweller-assets/')) {
        repoErrors.push(`Tracked custom-pack asset: ${normalized}`);
      }
      for (const ext of forbiddenExts) {
        if (lower.endsWith(ext)) {
          repoErrors.push(`Tracked forbidden binary (${ext}): ${normalized}`);
        }
      }
    }

    if (repoErrors.length === 0) {
      recordPass(
        'Git IP & Repository Hygiene',
        `Scanned ${trackedFiles.length} tracked files via git ls-files — ZERO .win/.dat/.exe/.dll/.krunked-dweller-assets/`,
      );
    } else {
      recordFail('Git IP & Repository Hygiene', repoErrors.slice(0, 8).join('; '));
    }
  } catch (err) {
    recordFail(
      'Git IP & Repository Hygiene',
      `Failed to run git ls-files: ${err instanceof Error ? err.message : String(err)}`,
    );
  }

  // Check dist/ if present
  const distDir = path.resolve(process.cwd(), 'dist');
  if (!fs.existsSync(distDir)) {
    recordPass('Dist Bundle IP Hygiene', 'dist/ not present yet — clean');
    return;
  }

  const packDir = path.resolve(process.cwd(), '.krunked-dweller-assets');
  const retailPngNames = new Set<string>();
  const packTexturesDir = path.join(packDir, 'textures');
  if (fs.existsSync(packTexturesDir)) {
    for (const f of collectFilesRecursive(packTexturesDir)) {
      if (f.toLowerCase().endsWith('.png')) {
        retailPngNames.add(path.basename(f).toLowerCase());
      }
    }
  }

  const distFiles = collectFilesRecursive(distDir);
  const distErrors: string[] = [];
  for (const fullPath of distFiles) {
    const rel = path.relative(distDir, fullPath).replace(/\\/g, '/');
    const lower = rel.toLowerCase();
    const base = path.basename(lower);
    if (lower.endsWith('.win') || lower.endsWith('.dat') || lower.endsWith('.wav')) {
      distErrors.push(`Forbidden file in dist/: ${rel}`);
    }
    if (lower.includes('.krunked-dweller-assets') || lower.includes('custom-pack')) {
      distErrors.push(`Custom pack path leaked into dist/: ${rel}`);
    }
    if (lower.endsWith('.png') && (retailPngNames.has(base) || /^page_\d{3}\.png$/.test(base))) {
      distErrors.push(`Retail PNG leaked into dist/: ${rel}`);
    }
  }

  if (distErrors.length === 0) {
    recordPass(
      'Dist Bundle IP Hygiene',
      `Scanned ${distFiles.length} file(s) in dist/ — ZERO .win/.dat/.wav or retail .png leaks`,
    );
  } else {
    recordFail('Dist Bundle IP Hygiene', distErrors.slice(0, 8).join('; '));
  }
}

// ============================================================================
// RUNNER
// ============================================================================

function main(): void {
  console.log('=== KRUNKED DWELLER — GATE A: ASSET, ORACLE & IP HYGIENE ===');

  checkBuiltInRegistries();
  checkLocalPackAndOracle();
  checkStandaloneRebrandHygiene();
  checkIpAndRepoHygiene();

  let failCount = 0;
  for (const r of results) {
    const badge = r.status === 'PASS' ? '[PASS]' : r.status === 'SKIP' ? '[SKIP]' : '[FAIL]';
    console.log(`${badge} ${r.name}: ${r.details}`);
    if (r.status === 'FAIL') failCount++;
  }

  if (failCount > 0) {
    console.error(`\nGate A FAILED (${failCount} failed check(s)).`);
    process.exit(1);
  }

  console.log(`\nGate A PASSED (${results.length} check(s) evaluated, 0 failures).`);
}

main();
