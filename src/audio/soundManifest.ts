/**
 * Krunked Dweller — Sound Manifest
 *
 * Maps every simulation event (`SimEvent['type']`), all 15 `BiomeId`s, and all
 * 13 `BossId`s to both original procedural synth profiles and verified retail
 * GMS2 `SOND` WAV keys (for optional Custom Pack mode with instant fallback).
 *
 * 100% pure TypeScript — zero DOM/Web Audio runtime dependencies.
 */

import type { BiomeId, BossId, SimEvent } from '../contracts/index.ts';

export type SimEventType = SimEvent['type'];

export type AudioBus = 'sfx' | 'voices';

export type SfxLogicalKey =
  | 'footstep'
  | 'jump'
  | 'wall_jump'
  | 'slide'
  | 'slash'
  | 'hit'
  | 'enemy_die'
  | 'boss_phase'
  | 'boss_defeat'
  | 'slingshot_fire'
  | 'slingshot_stick'
  | 'slingshot_spring'
  | 'vessel_throw'
  | 'vessel_bat'
  | 'vessel_explode'
  | 'heal_start'
  | 'heal_success'
  | 'heal_fail'
  | 'slam_impact'
  | 'soar_start'
  | 'pickup'
  | 'save_tent_rest'
  | 'door_transition'
  | 'player_hurt'
  | 'player_die'
  | 'trinket_proc'
  | 'switch_flip'
  | 'torpedo_fire'
  | 'water_splash'
  | 'compass_chime'
  | 'victory';

export type MusicMotifKey =
  | 'hollow_well_waltz'
  | 'twilight_waltz'
  | 'lodge_harpsichord'
  | 'whispering_bog'
  | 'sluice_ostinato'
  | 'lantern_docks'
  | 'ashen_elegy'
  | 'amber_waltz'
  | 'starwatch_nocturne'
  | 'midnight_mire'
  | 'porcelain_box'
  | 'withered_keep'
  | 'barrow_requiem'
  | 'cobweb_hostel'
  | 'empress_abyss'
  | 'boss_warden'
  | 'boss_swarm'
  | 'boss_matron'
  | 'boss_maw'
  | 'boss_elect'
  | 'boss_empress';

export type AmbientBedKey =
  | 'well_hearth'
  | 'garden_rain'
  | 'lodge_hearth'
  | 'bog_rain'
  | 'cave_drip'
  | 'docks_tide'
  | 'ashen_gale'
  | 'autumn_wind'
  | 'spire_ether'
  | 'mire_tide'
  | 'atelier_hush'
  | 'keep_draft'
  | 'crypt_drone'
  | 'hostel_creak'
  | 'abyss_void';

export interface SfxManifestEntry {
  logicalKey: SfxLogicalKey;
  /** Primary retail WAV key from SOND */
  retailKey: string;
  /** Optional variation pool for repetitive SFX in Custom Pack mode */
  retailVariants?: readonly string[];
  /** Graceful fallback retail keys if primary is missing */
  retailFallbacks?: readonly string[];
  /** Target mix bus */
  bus: AudioBus;
  /** Relative gain scale (0..1.2) */
  gain: number;
  /** Fractional random pitch jitter (e.g. 0.06 = ±6%) */
  pitchJitter: number;
  /** Per-event polyphony cap (clamped globally to <= 4) */
  maxPolyphony: number;
  /** Minimum ms between identical triggers to prevent audio flamming */
  minIntervalMs: number;
  /** Nominal duration in seconds for voice-slot accounting */
  durationSec: number;
  /** Whether stereo panning relative to listenerX should be applied */
  spatial: boolean;
}

export interface BiomeAudioEntry {
  biomeId: BiomeId;
  musicMotif: MusicMotifKey;
  ambientBed: AmbientBedKey;
  retailMusicKey: string;
  retailMusicFallbacks: readonly string[];
  retailAmbientKey: string;
  retailAmbientFallbacks: readonly string[];
  musicGain: number;
  ambientGain: number;
}

export interface BossAudioEntry {
  bossId: BossId;
  musicMotif: MusicMotifKey;
  retailMusicKey: string;
  retailMusicFallbacks: readonly string[];
  musicGain: number;
  /** Dynamic tempo/pitch multipliers for Phase 1, 2, 3 (boss_speed_up_song) */
  phasePlaybackRates: readonly [number, number, number];
}

// ============================================================================
// 1. SIM EVENT -> SFX MANIFEST (ALL 31 SimEvent['type'] ENTRIES)
// ============================================================================

export const SFX_MANIFEST: Readonly<Record<SimEventType, SfxManifestEntry>> = {
  footstep: {
    logicalKey: 'footstep',
    retailKey: 'snd_footstep_1',
    retailVariants: ['snd_footstep_1', 'snd_footstep_2', 'snd_footstep_3'],
    retailFallbacks: ['snd_footstep_grass1', 'snd_land1'],
    bus: 'sfx',
    gain: 0.36,
    pitchJitter: 0.06,
    maxPolyphony: 3,
    minIntervalMs: 75,
    durationSec: 0.09,
    spatial: true,
  },
  jump: {
    logicalKey: 'jump',
    retailKey: 'snd_jump',
    retailFallbacks: ['snd_jump_qcmb2', 'snd_flap1'],
    bus: 'sfx',
    gain: 0.62,
    pitchJitter: 0.05,
    maxPolyphony: 3,
    minIntervalMs: 50,
    durationSec: 0.16,
    spatial: true,
  },
  wall_jump: {
    logicalKey: 'wall_jump',
    retailKey: 'snd_walljump',
    retailFallbacks: ['snd_jump', 'snd_climb1'],
    bus: 'sfx',
    gain: 0.72,
    pitchJitter: 0.05,
    maxPolyphony: 3,
    minIntervalMs: 50,
    durationSec: 0.18,
    spatial: true,
  },
  slide: {
    logicalKey: 'slide',
    retailKey: 'snd_slide',
    retailFallbacks: ['snd_short_slide', 'snd_woosh'],
    bus: 'sfx',
    gain: 0.7,
    pitchJitter: 0.05,
    maxPolyphony: 3,
    minIntervalMs: 65,
    durationSec: 0.24,
    spatial: true,
  },
  slash: {
    logicalKey: 'slash',
    retailKey: 'snd_sword',
    retailVariants: ['snd_sword', 'snd_knife_out_woosh', 'snd_woosh'],
    retailFallbacks: ['snd_knife_outwoosh2', 'snd_slower_woosh'],
    bus: 'sfx',
    gain: 0.74,
    pitchJitter: 0.06,
    maxPolyphony: 4,
    minIntervalMs: 45,
    durationSec: 0.18,
    spatial: true,
  },
  hit: {
    logicalKey: 'hit',
    retailKey: 'snd_hiten1',
    retailVariants: ['snd_hiten1', 'snd_hiten2', 'snd_hiten3'],
    retailFallbacks: ['snd_small_hit1', 'snd_impact', 'snd_big_hit'],
    bus: 'sfx',
    gain: 0.84,
    pitchJitter: 0.06,
    maxPolyphony: 4,
    minIntervalMs: 30,
    durationSec: 0.18,
    spatial: true,
  },
  enemy_die: {
    logicalKey: 'enemy_die',
    retailKey: 'snd_killenemy',
    retailFallbacks: ['snd_poof', 'snd_quick_splat'],
    bus: 'sfx',
    gain: 0.86,
    pitchJitter: 0.06,
    maxPolyphony: 4,
    minIntervalMs: 35,
    durationSec: 0.34,
    spatial: true,
  },
  boss_phase: {
    logicalKey: 'boss_phase',
    retailKey: 'snd_boss1_voice1',
    retailVariants: ['snd_boss1_voice1', 'snd_boss1_voice2', 'snd_boss1_voice3'],
    retailFallbacks: ['snd_bigcryking', 'snd_earth_rumble', 'snd_3sec_riser'],
    bus: 'voices',
    gain: 0.96,
    pitchJitter: 0.02,
    maxPolyphony: 2,
    minIntervalMs: 150,
    durationSec: 0.85,
    spatial: true,
  },
  boss_defeat: {
    logicalKey: 'boss_defeat',
    retailKey: 'snd_boss_end',
    retailFallbacks: ['snd_boss_collapse', 'snd_flourish'],
    bus: 'sfx',
    gain: 1.0,
    pitchJitter: 0,
    maxPolyphony: 2,
    minIntervalMs: 200,
    durationSec: 1.5,
    spatial: false,
  },
  slingshot_fire: {
    logicalKey: 'slingshot_fire',
    retailKey: 'snd_bow_shoot',
    retailFallbacks: ['snd_aim_bow', 'snd_woosh'],
    bus: 'sfx',
    gain: 0.76,
    pitchJitter: 0.05,
    maxPolyphony: 3,
    minIntervalMs: 45,
    durationSec: 0.22,
    spatial: true,
  },
  slingshot_stick: {
    logicalKey: 'slingshot_stick',
    retailKey: 'snd_bow_hitwall',
    retailFallbacks: ['snd_connect_wall', 'snd_hit_wood'],
    bus: 'sfx',
    gain: 0.78,
    pitchJitter: 0.05,
    maxPolyphony: 3,
    minIntervalMs: 40,
    durationSec: 0.14,
    spatial: true,
  },
  slingshot_spring: {
    logicalKey: 'slingshot_spring',
    retailKey: 'snd_bow_jump',
    retailFallbacks: ['snd_bow_landon', 'snd_mushroom_bounce'],
    bus: 'sfx',
    gain: 0.82,
    pitchJitter: 0.05,
    maxPolyphony: 3,
    minIntervalMs: 50,
    durationSec: 0.26,
    spatial: true,
  },
  vessel_throw: {
    logicalKey: 'vessel_throw',
    retailKey: 'snd_molotov_toss',
    retailFallbacks: ['snd_cast_with_fire', 'snd_woosh'],
    bus: 'sfx',
    gain: 0.74,
    pitchJitter: 0.05,
    maxPolyphony: 3,
    minIntervalMs: 50,
    durationSec: 0.24,
    spatial: true,
  },
  vessel_bat: {
    logicalKey: 'vessel_bat',
    retailKey: 'snd_hit_bottle',
    retailFallbacks: ['snd_big_hit', 'snd_metal_bounce1'],
    bus: 'sfx',
    gain: 0.92,
    pitchJitter: 0.04,
    maxPolyphony: 3,
    minIntervalMs: 40,
    durationSec: 0.24,
    spatial: true,
  },
  vessel_explode: {
    logicalKey: 'vessel_explode',
    retailKey: 'snd_molotov_explode',
    retailFallbacks: ['snd_break_vial', 'snd_glass_smash1', 'snd_explode'],
    bus: 'sfx',
    gain: 0.96,
    pitchJitter: 0.05,
    maxPolyphony: 4,
    minIntervalMs: 40,
    durationSec: 0.56,
    spatial: true,
  },
  heal_start: {
    logicalKey: 'heal_start',
    retailKey: 'snd_light_match_init',
    retailFallbacks: ['snd_heal_start', 'snd_light_match'],
    bus: 'sfx',
    gain: 0.72,
    pitchJitter: 0.03,
    maxPolyphony: 2,
    minIntervalMs: 80,
    durationSec: 0.28,
    spatial: true,
  },
  heal_success: {
    logicalKey: 'heal_success',
    retailKey: 'snd_light_match_success',
    retailFallbacks: ['snd_fire_lightb', 'snd_heart_up'],
    bus: 'sfx',
    gain: 0.9,
    pitchJitter: 0,
    maxPolyphony: 2,
    minIntervalMs: 100,
    durationSec: 0.6,
    spatial: false,
  },
  heal_fail: {
    logicalKey: 'heal_fail',
    retailKey: 'snd_light_match_fail',
    retailFallbacks: ['snd_fire_out_mb', 'snd_cancel'],
    bus: 'sfx',
    gain: 0.72,
    pitchJitter: 0.03,
    maxPolyphony: 2,
    minIntervalMs: 80,
    durationSec: 0.22,
    spatial: false,
  },
  slam_impact: {
    logicalKey: 'slam_impact',
    retailKey: 'snd_big_slam',
    retailFallbacks: ['snd_heavy_land', 'snd_slam_grave1', 'snd_impact2'],
    bus: 'sfx',
    gain: 0.96,
    pitchJitter: 0.04,
    maxPolyphony: 3,
    minIntervalMs: 60,
    durationSec: 0.46,
    spatial: true,
  },
  soar_start: {
    logicalKey: 'soar_start',
    retailKey: 'snd_soar_loop',
    retailFallbacks: ['snd_woosh_gust', 'snd_wind1'],
    bus: 'sfx',
    gain: 0.8,
    pitchJitter: 0.04,
    maxPolyphony: 2,
    minIntervalMs: 100,
    durationSec: 0.42,
    spatial: true,
  },
  pickup: {
    logicalKey: 'pickup',
    retailKey: 'snd_collect_shiny',
    retailFallbacks: ['snd_collect_thing', 'snd_spirit_collect', 'snd_small_spark1'],
    bus: 'sfx',
    gain: 0.82,
    pitchJitter: 0.04,
    maxPolyphony: 4,
    minIntervalMs: 35,
    durationSec: 0.42,
    spatial: true,
  },
  save_tent_rest: {
    logicalKey: 'save_tent_rest',
    retailKey: 'snd_flourish_like',
    retailFallbacks: ['snd_tiki_light', 'snd_short_flourish1', 'snd_ui_casual_positive'],
    bus: 'sfx',
    gain: 0.88,
    pitchJitter: 0,
    maxPolyphony: 2,
    minIntervalMs: 200,
    durationSec: 1.15,
    spatial: false,
  },
  door_transition: {
    logicalKey: 'door_transition',
    retailKey: 'snd_open_door_1',
    retailFallbacks: ['snd_door_stone_open', 'snd_dark_woosh'],
    bus: 'sfx',
    gain: 0.64,
    pitchJitter: 0.03,
    maxPolyphony: 2,
    minIntervalMs: 120,
    durationSec: 0.28,
    spatial: false,
  },
  player_hurt: {
    logicalKey: 'player_hurt',
    retailKey: 'snd_gasp',
    retailFallbacks: ['snd_big_hit', 'snd_impact'],
    bus: 'voices',
    gain: 0.92,
    pitchJitter: 0.04,
    maxPolyphony: 2,
    minIntervalMs: 90,
    durationSec: 0.28,
    spatial: true,
  },
  player_die: {
    logicalKey: 'player_die',
    retailKey: 'snd_killplayer1',
    retailFallbacks: ['snd_fire_out_mb', 'snd_sfx_surprise_bad'],
    bus: 'voices',
    gain: 0.96,
    pitchJitter: 0,
    maxPolyphony: 1,
    minIntervalMs: 250,
    durationSec: 0.9,
    spatial: false,
  },
  trinket_proc: {
    logicalKey: 'trinket_proc',
    retailKey: 'snd_small_spark1',
    retailFallbacks: ['snd_bigspark', 'snd_spirit_sparkle'],
    bus: 'sfx',
    gain: 0.68,
    pitchJitter: 0.05,
    maxPolyphony: 4,
    minIntervalMs: 45,
    durationSec: 0.24,
    spatial: true,
  },
  switch_flip: {
    logicalKey: 'switch_flip',
    retailKey: 'snd_hit_lever',
    retailFallbacks: ['snd_stop_lever1', 'snd_press_buzzer'],
    bus: 'sfx',
    gain: 0.8,
    pitchJitter: 0.03,
    maxPolyphony: 3,
    minIntervalMs: 60,
    durationSec: 0.18,
    spatial: true,
  },
  torpedo_fire: {
    logicalKey: 'torpedo_fire',
    retailKey: 'snd_torpedo1',
    retailFallbacks: ['snd_explode', 'snd_small_fireball'],
    bus: 'sfx',
    gain: 0.86,
    pitchJitter: 0.05,
    maxPolyphony: 3,
    minIntervalMs: 60,
    durationSec: 0.34,
    spatial: true,
  },
  water_splash: {
    logicalKey: 'water_splash',
    retailKey: 'snd_splash1',
    retailVariants: ['snd_splash1', 'snd_splash2', 'snd_splash3', 'snd_splash4'],
    retailFallbacks: ['snd_big_splash', 'snd_go_underwater'],
    bus: 'sfx',
    gain: 0.72,
    pitchJitter: 0.06,
    maxPolyphony: 4,
    minIntervalMs: 60,
    durationSec: 0.3,
    spatial: true,
  },
  compass_chime: {
    logicalKey: 'compass_chime',
    retailKey: 'snd_bell_hit',
    retailFallbacks: ['snd_deskbell', 'snd_secret'],
    bus: 'sfx',
    gain: 0.78,
    pitchJitter: 0,
    maxPolyphony: 2,
    minIntervalMs: 200,
    durationSec: 0.95,
    spatial: false,
  },
  victory: {
    logicalKey: 'victory',
    retailKey: 'snd_complete_challenge',
    retailFallbacks: ['snd_flourish', 'snd_end_trumpet'],
    bus: 'sfx',
    gain: 0.96,
    pitchJitter: 0,
    maxPolyphony: 1,
    minIntervalMs: 300,
    durationSec: 1.65,
    spatial: false,
  },
};

/**
 * Optional tag-aware retail key overrides (e.g., Golden Feather or Spirit pickups
 * use their dedicated celebratory retail chimes when available).
 */
export function resolveRetailSfxCandidates(event: SimEvent): string[] {
  const entry = SFX_MANIFEST[event.type];
  const candidates: string[] = [];

  if (event.type === 'pickup' && event.tag) {
    const tag = event.tag.toLowerCase();
    if (tag.includes('feather')) {
      candidates.push('snd_feather_pop', 'snd_feather_up');
    } else if (tag.includes('spirit')) {
      candidates.push('snd_spirit_collect', 'snd_big_soul1');
    } else if (tag.includes('ability') || tag.includes('family') || tag.includes('rescue')) {
      candidates.push('snd_flourish_like', 'snd_flourish');
    } else if (tag.includes('heart') || tag.includes('vial')) {
      candidates.push('snd_got_heart', 'snd_heart_up');
    } else if (tag.includes('spark')) {
      candidates.push('snd_small_spark1', 'snd_givecurrency');
    }
  }

  if (entry.retailVariants && entry.retailVariants.length > 0) {
    const picked =
      entry.retailVariants[Math.floor(Math.random() * entry.retailVariants.length)];
    candidates.push(picked);
    for (const v of entry.retailVariants) {
      if (v !== picked) candidates.push(v);
    }
  } else {
    candidates.push(entry.retailKey);
  }

  if (entry.retailFallbacks) {
    for (const fb of entry.retailFallbacks) {
      if (!candidates.includes(fb)) candidates.push(fb);
    }
  }

  return candidates;
}

// ============================================================================
// 2. BIOME -> MUSIC MOTIF + AMBIENT BED + RETAIL WAV KEYS (ALL 15 BIOMES)
// ============================================================================

export const BIOME_AUDIO_MANIFEST: Readonly<Record<BiomeId, BiomeAudioEntry>> = {
  r_Well: {
    biomeId: 'r_Well',
    musicMotif: 'hollow_well_waltz',
    ambientBed: 'well_hearth',
    retailMusicKey: 'mu_campfire',
    retailMusicFallbacks: ['mu_forest_waltz', 'mu_song1'],
    retailAmbientKey: 'am_well',
    retailAmbientFallbacks: ['am_cave'],
    musicGain: 0.72,
    ambientGain: 0.62,
  },
  AN: {
    biomeId: 'AN',
    musicMotif: 'twilight_waltz',
    ambientBed: 'garden_rain',
    retailMusicKey: 'mu_forest_waltz',
    retailMusicFallbacks: ['mu_song1', 'mu_rain'],
    retailAmbientKey: 'am_forest',
    retailAmbientFallbacks: ['am_well'],
    musicGain: 0.74,
    ambientGain: 0.58,
  },
  AH: {
    biomeId: 'AH',
    musicMotif: 'lodge_harpsichord',
    ambientBed: 'lodge_hearth',
    retailMusicKey: 'mu_hunters_cabin',
    retailMusicFallbacks: ['mu_twang', 'mu_bgdark1'],
    retailAmbientKey: 'am_hunter',
    retailAmbientFallbacks: ['am_forest'],
    musicGain: 0.74,
    ambientGain: 0.6,
  },
  AB: {
    biomeId: 'AB',
    musicMotif: 'whispering_bog',
    ambientBed: 'bog_rain',
    retailMusicKey: 'mu_rain',
    retailMusicFallbacks: ['mu_darkmood', 'mu_bgdark1'],
    retailAmbientKey: 'am_forest',
    retailAmbientFallbacks: ['am_drone1'],
    musicGain: 0.72,
    ambientGain: 0.64,
  },
  AP: {
    biomeId: 'AP',
    musicMotif: 'sluice_ostinato',
    ambientBed: 'cave_drip',
    retailMusicKey: 'mu_drainage',
    retailMusicFallbacks: ['mu_drain2', 'mu_bgdark1'],
    retailAmbientKey: 'am_cave',
    retailAmbientFallbacks: ['am_well'],
    musicGain: 0.72,
    ambientGain: 0.65,
  },
  AD: {
    biomeId: 'AD',
    musicMotif: 'lantern_docks',
    ambientBed: 'docks_tide',
    retailMusicKey: 'mu_docks',
    retailMusicFallbacks: ['mu_lagoon', 'mu_underwater'],
    retailAmbientKey: 'am_docks',
    retailAmbientFallbacks: ['am_waves'],
    musicGain: 0.75,
    ambientGain: 0.62,
  },
  AG: {
    biomeId: 'AG',
    musicMotif: 'ashen_elegy',
    ambientBed: 'ashen_gale',
    retailMusicKey: 'mu_gravenvalley',
    retailMusicFallbacks: ['mu_dread_ex', 'mu_darkmood'],
    retailAmbientKey: 'am_drone1',
    retailAmbientFallbacks: ['am_strange'],
    musicGain: 0.72,
    ambientGain: 0.64,
  },
  AK: {
    biomeId: 'AK',
    musicMotif: 'amber_waltz',
    ambientBed: 'autumn_wind',
    retailMusicKey: 'mu_fall',
    retailMusicFallbacks: ['mu_forest_waltz', 'mu_song1'],
    retailAmbientKey: 'am_forest',
    retailAmbientFallbacks: ['am_festival'],
    musicGain: 0.74,
    ambientGain: 0.58,
  },
  AE: {
    biomeId: 'AE',
    musicMotif: 'starwatch_nocturne',
    ambientBed: 'spire_ether',
    retailMusicKey: 'mu_wip_upper',
    retailMusicFallbacks: ['mu_dark3', 'mu_bgdark1'],
    retailAmbientKey: 'am_strange',
    retailAmbientFallbacks: ['am_drone1b'],
    musicGain: 0.72,
    ambientGain: 0.6,
  },
  AL: {
    biomeId: 'AL',
    musicMotif: 'midnight_mire',
    ambientBed: 'mire_tide',
    retailMusicKey: 'mu_lagoon',
    retailMusicFallbacks: ['mu_underwater', 'mu_darkmood'],
    retailAmbientKey: 'am_waves',
    retailAmbientFallbacks: ['am_dark_drone'],
    musicGain: 0.72,
    ambientGain: 0.64,
  },
  AF: {
    biomeId: 'AF',
    musicMotif: 'porcelain_box',
    ambientBed: 'atelier_hush',
    retailMusicKey: 'mu_hotel',
    retailMusicFallbacks: ['mu_song_chaos', 'mu_dark3'],
    retailAmbientKey: 'am_strange',
    retailAmbientFallbacks: ['am_drone1'],
    musicGain: 0.74,
    ambientGain: 0.56,
  },
  AU: {
    biomeId: 'AU',
    musicMotif: 'withered_keep',
    ambientBed: 'keep_draft',
    retailMusicKey: 'mu_castle',
    retailMusicFallbacks: ['mu_queencastle', 'mu_bgdark1'],
    retailAmbientKey: 'am_cave',
    retailAmbientFallbacks: ['am_dark_drone'],
    musicGain: 0.74,
    ambientGain: 0.62,
  },
  AT: {
    biomeId: 'AT',
    musicMotif: 'barrow_requiem',
    ambientBed: 'crypt_drone',
    retailMusicKey: 'mu_tomb',
    retailMusicFallbacks: ['mu_bgdark1', 'mu_dark3'],
    retailAmbientKey: 'am_dark_drone',
    retailAmbientFallbacks: ['am_cave'],
    musicGain: 0.72,
    ambientGain: 0.66,
  },
  AW: {
    biomeId: 'AW',
    musicMotif: 'cobweb_hostel',
    ambientBed: 'hostel_creak',
    retailMusicKey: 'mu_hotel',
    retailMusicFallbacks: ['mu_hotel_chase', 'mu_darkmood'],
    retailAmbientKey: 'am_drone1b',
    retailAmbientFallbacks: ['am_hunter'],
    musicGain: 0.74,
    ambientGain: 0.6,
  },
  AC_AQ: {
    biomeId: 'AC_AQ',
    musicMotif: 'empress_abyss',
    ambientBed: 'abyss_void',
    retailMusicKey: 'mu_queencastle',
    retailMusicFallbacks: ['mu_bgdark1', 'mu_dread_ex'],
    retailAmbientKey: 'am_dark_drone',
    retailAmbientFallbacks: ['am_drone1b', 'amb_quake'],
    musicGain: 0.76,
    ambientGain: 0.68,
  },
};

// ============================================================================
// 3. BOSS -> URGENT CHAMBER MUSIC + PHASE SPEED-UP RATIOS (ALL 13 BOSSES)
// ============================================================================

const STANDARD_BOSS_RATES: readonly [number, number, number] = [1.0, 1.12, 1.24];
const EMPRESS_BOSS_RATES: readonly [number, number, number] = [1.0, 1.1, 1.22];

export const BOSS_AUDIO_MANIFEST: Readonly<Record<BossId, BossAudioEntry>> = {
  briar_warden: {
    bossId: 'briar_warden',
    musicMotif: 'boss_warden',
    retailMusicKey: 'mu_boss_gk',
    retailMusicFallbacks: ['mu_boss_swarm', 'mu_boss_chase'],
    musicGain: 0.84,
    phasePlaybackRates: STANDARD_BOSS_RATES,
  },
  brood_swarm: {
    bossId: 'brood_swarm',
    musicMotif: 'boss_swarm',
    retailMusicKey: 'mu_boss_swarm',
    retailMusicFallbacks: ['mu_boss_gk', 'mu_boss_chase'],
    musicGain: 0.84,
    phasePlaybackRates: STANDARD_BOSS_RATES,
  },
  sluice_matron: {
    bossId: 'sluice_matron',
    musicMotif: 'boss_matron',
    retailMusicKey: 'mu_boss_swarm',
    retailMusicFallbacks: ['mu_boss_chase', 'mu_boss_gk'],
    musicGain: 0.84,
    phasePlaybackRates: STANDARD_BOSS_RATES,
  },
  abyssal_maw: {
    bossId: 'abyssal_maw',
    musicMotif: 'boss_maw',
    retailMusicKey: 'mu_boss_chase',
    retailMusicFallbacks: ['mu_boss_gk', 'mu_boss_swarm'],
    musicGain: 0.86,
    phasePlaybackRates: STANDARD_BOSS_RATES,
  },
  hilda_hollow: {
    bossId: 'hilda_hollow',
    musicMotif: 'boss_warden',
    retailMusicKey: 'mu_boss_gk',
    retailMusicFallbacks: ['mu_boss_elect', 'mu_boss_swarm'],
    musicGain: 0.84,
    phasePlaybackRates: STANDARD_BOSS_RATES,
  },
  autumn_sovereign: {
    bossId: 'autumn_sovereign',
    musicMotif: 'boss_warden',
    retailMusicKey: 'mu_boss_gk',
    retailMusicFallbacks: ['mu_boss_swarm', 'mu_boss_elect'],
    musicGain: 0.84,
    phasePlaybackRates: STANDARD_BOSS_RATES,
  },
  moonchorus: {
    bossId: 'moonchorus',
    musicMotif: 'boss_elect',
    retailMusicKey: 'mu_boss_elect',
    retailMusicFallbacks: ['mu_boss_gk', 'mu_boss_swarm'],
    musicGain: 0.84,
    phasePlaybackRates: STANDARD_BOSS_RATES,
  },
  nest_collective: {
    bossId: 'nest_collective',
    musicMotif: 'boss_swarm',
    retailMusicKey: 'mu_boss_swarm',
    retailMusicFallbacks: ['mu_boss_chase', 'mu_boss_gk'],
    musicGain: 0.84,
    phasePlaybackRates: STANDARD_BOSS_RATES,
  },
  looking_glass_weaver: {
    bossId: 'looking_glass_weaver',
    musicMotif: 'boss_elect',
    retailMusicKey: 'mu_boss_elect',
    retailMusicFallbacks: ['mu_hotel_chase', 'mu_boss_gk'],
    musicGain: 0.84,
    phasePlaybackRates: STANDARD_BOSS_RATES,
  },
  sevenfold_shrine: {
    bossId: 'sevenfold_shrine',
    musicMotif: 'boss_matron',
    retailMusicKey: 'mu_boss_elect',
    retailMusicFallbacks: ['mu_boss_gk', 'mu_boss_queen'],
    musicGain: 0.85,
    phasePlaybackRates: STANDARD_BOSS_RATES,
  },
  barrow_keeper: {
    bossId: 'barrow_keeper',
    musicMotif: 'boss_matron',
    retailMusicKey: 'mu_boss_gk',
    retailMusicFallbacks: ['mu_tomb', 'mu_boss_swarm'],
    musicGain: 0.84,
    phasePlaybackRates: STANDARD_BOSS_RATES,
  },
  tin_effigy: {
    bossId: 'tin_effigy',
    musicMotif: 'boss_elect',
    retailMusicKey: 'mu_hotel_chase',
    retailMusicFallbacks: ['mu_boss_elect', 'mu_boss_chase'],
    musicGain: 0.85,
    phasePlaybackRates: STANDARD_BOSS_RATES,
  },
  briar_empress: {
    bossId: 'briar_empress',
    musicMotif: 'boss_empress',
    retailMusicKey: 'mu_boss_queen',
    retailMusicFallbacks: ['mu_queencastle', 'mu_boss_elect', 'mu_boss_gk'],
    musicGain: 0.88,
    phasePlaybackRates: EMPRESS_BOSS_RATES,
  },
};

export function getBiomeAudio(biomeId: BiomeId): BiomeAudioEntry {
  return BIOME_AUDIO_MANIFEST[biomeId] ?? BIOME_AUDIO_MANIFEST.r_Well;
}

export function getBossAudio(bossId: BossId | null | undefined): BossAudioEntry {
  if (bossId && BOSS_AUDIO_MANIFEST[bossId]) {
    return BOSS_AUDIO_MANIFEST[bossId];
  }
  return BOSS_AUDIO_MANIFEST.briar_warden;
}

export function getBossPhasePlaybackRate(
  bossId: BossId | null | undefined,
  bossPhase: number,
): number {
  const entry = getBossAudio(bossId);
  const clamped = Math.max(1, Math.min(3, Math.floor(bossPhase || 1))) - 1;
  return entry.phasePlaybackRates[clamped] ?? 1.0;
}
