/**
 * Krunked Dweller — Single Source of Truth Contracts
 * Pure types and extracted immutable constants. Zero DOM/browser runtime dependencies.
 */

// ============================================================================
// 1. EXTRACTED & MEASURED IMMUTABLE PHYSICS CONSTANTS
// ============================================================================

export const PHYSICS = {
  SIM_HZ: 60,
  FIXED_DT: 1 / 60,
  CAMERA_W: 2560,
  CAMERA_H: 1440,
  TILE_SIZE: 192,

  // Player collision footprint centered at feet origin (x, y)
  PLAYER_W: 80,
  PLAYER_H: 147,
  PLAYER_SLIDE_H: 76,

  // Movement & gravity (extracted from oPlayer_Create_0 / PlayerMove / Player_Clamp_Speed)
  GRV: 0.65,
  ACCEL: 1.0,
  GROUND_FRICTION: 0.985,
  AIR_FRICTION: 0.97,
  STOP_DEADZONE: 0.4,
  WALK_SP: 10.0,
  RUN_SP: 16.0,
  RUN_RAMP_TICKS: 30,
  RUN_RAMP_STEP: 0.1,
  MAX_HSP: 17.0,
  MIN_VSP: -28.0,
  MAX_VSP: 35.0,

  // Jump & input buffers
  JUMP_IMPULSE: -25.0,
  CUT_JUMP: 0.55,
  JUMP_BUFFER_TICKS: 9,
  COYOTE_TICKS: 8,
  ATTACK_BUFFER_TICKS: 10,
  SLIDE_BUFFER_TICKS: 13,
  WALL_JUMP_BUFFER_TICKS: 8,
  CORNER_NUDGE_PX: 14,

  // Slide / Dodge
  SLIDE_INVULN_TICKS: 20,
  SLIDE_DURATION_TICKS: 20,
  DODGE_COOLDOWN_TICKS: 28,
  SLIDE_SPEED: 16.5,

  // Wall climb, Net climb, Wall jump
  STAMINA_MAX: 70,
  WALL_CLIMB_SPEED: 7.5,
  WALL_SLIDE_MAX_VSP: 4.0,
  WALL_JUMP_VSP: -23.0,
  WALL_JUMP_HSP: 8.0,
  HOVER_JUMP_FIX_TICKS: 6,

  // Hover, Wind Ride & Bubble Flight
  HOVER_DELAY_TICKS: 5,
  BASE_HOVER_TICKS: 20,
  HOVER_FEATHER_BONUS_TICKS: 6,
  HOVER_MAX_VSP: 1.35,
  WIND_UP_ACCEL: -1.45,
  WIND_MAX_UP_VSP: -16.0,
  BUBBLE_BOUNCE_VSP: -22.0,
  BUBBLE_FLIGHT_TICKS: 90,

  // Matchstick Slingshot & Wall Sling
  SLINGSHOT_SPEED: 32.0,
  SLINGSHOT_MAX_RANGE: 960,
  SLINGSHOT_LAUNCH_VSP: -26.5,
  SLINGSHOT_FLOAT_TICKS: 14,
  SLINGSHOT_FLOAT_GRV: 0.42,

  // Ground Slam -> Soar
  SLAM_VSP: 30.0,
  SLAM_DMG: 28,
  SLAM_RADIUS: 220,
  SOAR_VSP: -22.0,
  SOAR_MAX_TICKS: 85,

  // Water Vessel & Torpedo
  WATER_VESSEL_SPEED: 11.5,
  TORPEDO_SPEED: 22.0,
  TORPEDO_DMG: 36,
  TORPEDO_COOLDOWN_TICKS: 24,

  // Combat, Flame HP, Flaming Vessel & Oil Vial Active-Reload
  BASE_MAX_HP: 100,
  EXTRA_HEALTH_BONUS: 40,
  BASE_ATTACK_DMG: 14,
  ATTACK_DURATION_TICKS: 12,
  ATTACK_COOLDOWN_TICKS: 16,
  ATTACK_RANGE_X: 138,
  ATTACK_RANGE_Y: 128,
  POGO_BOUNCE_VSP: -20.5,
  HITSTOP_TICKS: 3,
  HIT_FLASH_TICKS: 4,
  PLAYER_HURT_INVULN_TICKS: 48,
  SPIKE_DAMAGE: 18,

  VESSEL_MAX_CHARGE: 100,
  VESSEL_CHARGE_PER_HIT: 20,
  VESSEL_TOSS_VX: 10.0,
  VESSEL_TOSS_VY: -15.0,
  VESSEL_BAT_VX: 20.0,
  VESSEL_BAT_VY: -2.0,
  VESSEL_GRAVITY: 0.65,
  BASE_VESSEL_DMG: 42,
  VESSEL_BATTED_MULT: 1.45,
  VESSEL_AOE_RADIUS: 210,

  OIL_VIAL_HEAL_FRAC: 0.4,
  RELIGHT_BUFF_MULT: 1.35,
  RELIGHT_BUFF_TICKS: 360,
  HEAL_CHANNEL_TICKS: 68,
  HEAL_ZONE_START: 0.54,
  HEAL_ZONE_END: 0.78,
  HAIR_PIN_WAIT_TICKS: 240,
} as const;

// ============================================================================
// 2. CANONICAL IDENTIFIERS
// ============================================================================

export type BiomeId =
  | 'r_Well'
  | 'AN'
  | 'AH'
  | 'AB'
  | 'AP'
  | 'AD'
  | 'AG'
  | 'AK'
  | 'AE'
  | 'AL'
  | 'AF'
  | 'AU'
  | 'AT'
  | 'AW'
  | 'AC_AQ';

export type AbilityId =
  | 'matchstick'
  | 'slide'
  | 'oil_vial'
  | 'flaming_vessel'
  | 'slingshot'
  | 'climb'
  | 'wall_sling'
  | 'wind_ride'
  | 'hover'
  | 'water_vessel'
  | 'endless_climb'
  | 'ground_slam_soar';

export type BossId =
  | 'briar_warden'
  | 'brood_swarm'
  | 'sluice_matron'
  | 'abyssal_maw'
  | 'hilda_hollow'
  | 'autumn_sovereign'
  | 'moonchorus'
  | 'nest_collective'
  | 'looking_glass_weaver'
  | 'sevenfold_shrine'
  | 'barrow_keeper'
  | 'tin_effigy'
  | 'briar_empress';

export type TrinketId =
  | 'bone_keychain'
  | 'tiny_hex_idol'
  | 'winged_button'
  | 'trappers_locket'
  | 'rusted_prong'
  | 'twined_nails'
  | 'mothwing_scrap'
  | 'cinder_molar'
  | 'barbed_hook'
  | 'prism_shard'
  | 'nacre_pendant'
  | 'bound_clasp'
  | 'tarnished_coin'
  | 'wax_seal'
  | 'cracked_glass'
  | 'silver_band'
  | 'cracked_chime'
  | 'iron_thimble'
  | 'woven_tuft'
  | 'tin_cap'
  | 'watchers_lens'
  | 'silk_spool'
  | 'silver_ladle'
  | 'tallow_stub'
  | 'ember_phial'
  | 'brass_compass'
  | 'gilt_needle'
  | 'cicada_wing'
  | 'briar_pin'
  | 'cobalt_ribbon'
  | 'porcelain_head'
  | 'singed_lace';

export type FamilyMemberId = 'pip' | 'bramble_briar' | 'wren' | 'mother_finch';

export type NpcId =
  | 'mother_finch'
  | 'scrounge'
  | 'vesper'
  | 'captain_keel'
  | 'wriggle'
  | 'whisper';

export type Difficulty = 'EASY' | 'NORMAL' | 'HARD';
export type HealingMode = 'DEFAULT' | 'HOLD_TO_HEAL';
export type AssetMode = 'BUILTIN' | 'CUSTOM_PACK';
export type TargetFps = 30 | 60 | 120;
export type CameraZoom = 0.85 | 1.0 | 1.15;
export type GameMode = 'CAMPAIGN' | 'BOSS_RUSH' | 'TIME_TRIAL' | 'DEATHMATCH';

export type ScreenState =
  | 'TITLE'
  | 'PLAYING'
  | 'SAVE_TENT'
  | 'MAP'
  | 'PAUSE'
  | 'BOSS_RUSH_SELECT'
  | 'TIME_TRIAL_SELECT'
  | 'GAME_OVER'
  | 'VICTORY';

export type TileType =
  | 0 // EMPTY
  | 1 // SOLID
  | 2 // ONEWAY platform
  | 3 // SPIKE hazard
  | 4 // NET climbable (zero stamina)
  | 5 // BREAKABLE stone wall (shattered by batted Flaming Vessel / slam / torpedo)
  | 6 // WATER channel (navigable via Water Vessel)
  | 7 // WIND_UP draft (lifts player with Wind Ride)
  | 8 // CRUMBLE platform (collapses briefly after stepped on)
  | 9 // GOLDEN_GATE (requires 7 Golden Feathers or Golden Gate Key)
  | 10 // SECRET_WALL (walk-through or breakable, highlighted by Watcher's Lens)
  | 11 // BOUNCE_PAD (amber canopy / electric launch pad)
  | 12; // BOSS_GATE (locks during active boss encounter)

export const TILE = {
  EMPTY: 0,
  SOLID: 1,
  ONEWAY: 2,
  SPIKE: 3,
  NET: 4,
  BREAKABLE: 5,
  WATER: 6,
  WIND_UP: 7,
  CRUMBLE: 8,
  GOLDEN_GATE: 9,
  SECRET_WALL: 10,
  BOUNCE_PAD: 11,
  BOSS_GATE: 12,
} as const;

// ============================================================================
// 3. DECLARATIVE DATA REGISTRY SCHEMAS
// ============================================================================

export interface BiomePalette {
  skyTop: string;
  skyBottom: string;
  fogColor: string;
  farLayer: string;
  midLayer: string;
  tileFill: string;
  tileHighlight: string;
  tileInk: string;
  accentGlow: string;
  ambientLight: [number, number, number, number]; // RGBA ambient darkness tint
}

export interface BiomeDef {
  id: BiomeId;
  retailCode: string;
  name: string;
  subtitle: string;
  musicTrack: string;
  ambientTrack: string;
  retailMusicId: string;
  retailAmbientId: string;
  retailTilesetId: string;
  palette: BiomePalette;
  mapOrigin: { x: number; y: number };
  bossId: BossId | null;
  saveTentRoomId: string | null;
  order: number;
}

export interface AbilityDef {
  id: AbilityId;
  retailId: string;
  name: string;
  description: string;
  controlHint: string;
  unlockBiome: BiomeId;
}

export interface TrinketDef {
  id: TrinketId;
  retailId: string;
  name: string;
  description: string;
  slotCost: number; // 1..4
  maxTier: 1 | 2 | 3;
  upgradeCosts: number[]; // Workshop Tokens per tier upgrade
  tierNotes: string[];
  sourceBiome: BiomeId | 'SHOP';
  shopPrice?: number;
}

export interface BossDef {
  id: BossId;
  retailId: string;
  name: string;
  title: string;
  biomeId: BiomeId;
  roomId: string;
  hpByDifficulty: { EASY: number; NORMAL: number; HARD: number };
  baseHp: number; // Normal difficulty HP (matches oracle)
  phaseThresholds: number[]; // Descending HP thresholds for phases 2+
  width: number;
  height: number;
  sparkReward: number;
  retailMusicId: string;
  musicTrack: string;
  rematchAvailable?: boolean;
}

export type EnemyArchetype =
  | 'bramble_crawler'
  | 'thorn_spitter'
  | 'lantern_moth'
  | 'bog_hopper'
  | 'drain_leech'
  | 'dock_barnacle'
  | 'ash_wisp'
  | 'amber_beetle'
  | 'spire_owl'
  | 'mire_jelly'
  | 'porcelain_doll'
  | 'keep_sentinel'
  | 'crypt_ghoul'
  | 'hostel_spinner'
  | 'abyss_stalker';

export interface EnemyDef {
  archetype: EnemyArchetype;
  retailId: string;
  name: string;
  hp: number;
  damage: number;
  speed: number;
  width: number;
  height: number;
  flying: boolean;
  ranged: boolean;
  sparkDrop: number;
  tint: string;
}

export type PickupKind =
  | 'ability'
  | 'torpedo'
  | 'trinket'
  | 'golden_feather'
  | 'spirit'
  | 'witch_fragment'
  | 'workshop_token'
  | 'trinket_slot'
  | 'oil_vial'
  | 'vessel_slot'
  | 'story_page'
  | 'scrounge_part'
  | 'golden_key'
  | 'family_rescue'
  | 'sparks';

export interface RoomExitDef {
  id: string;
  edge: 'left' | 'right' | 'top' | 'bottom' | 'door';
  x: number; // tile col or px depending on edge; always world px rect
  y: number;
  w: number;
  h: number;
  targetRoomId: string;
  targetSpawnX: number;
  targetSpawnY: number;
  requiredAbility?: AbilityId;
  requiredFeathers?: number;
  requiresKey?: boolean;
  label?: string;
}

export interface RoomPickupDef {
  id: string;
  kind: PickupKind;
  x: number;
  y: number;
  abilityId?: AbilityId;
  trinketId?: TrinketId;
  familyId?: FamilyMemberId;
  amount?: number;
  label?: string;
}

export interface RoomEnemySpawnDef {
  id: string;
  archetype: EnemyArchetype;
  x: number;
  y: number;
  patrolMinX?: number;
  patrolMaxX?: number;
}

export interface RoomPropDef {
  id: string;
  kind:
    | 'save_tent'
    | 'npc'
    | 'water_vessel_dock'
    | 'bubble_spawner'
    | 'switch'
    | 'elevator'
    | 'boss_trigger'
    | 'time_trial_start'
    | 'time_trial_goal'
    | 'deathmatch_totem'
    | 'lantern'
    | 'signpost';
  x: number;
  y: number;
  npcId?: NpcId;
  bossId?: BossId;
  trialId?: string;
  targetSwitchTag?: string;
  text?: string;
}

export interface RoomDef {
  id: string;
  retailRoomId: string;
  biomeId: BiomeId;
  name: string;
  cols: number;
  rows: number;
  tiles: number[]; // length === cols * rows, values in TileType
  spawnX: number;
  spawnY: number;
  exits: RoomExitDef[];
  pickups: RoomPickupDef[];
  enemies: RoomEnemySpawnDef[];
  props: RoomPropDef[];
  mapPos: { x: number; y: number; w: number; h: number };
  isSaveTentRoom?: boolean;
  isBossArena?: boolean;
  bossId?: BossId;
  darknessLevel?: number; // 0.0 (bright) .. 0.92 (abyssal dark)
}

export interface ShopItemDef {
  id: string;
  name: string;
  description: string;
  price: number;
  kind: 'trinket_slot' | 'oil_vial' | 'vessel_slot' | 'trinket' | 'map_markers' | 'crown_hat';
  trinketId?: TrinketId;
  maxPurchases: number;
}

export interface MailEntryDef {
  id: string;
  sender: string;
  subject: string;
  body: string;
  unlockCondition: 'start' | 'scrounge_rescued' | 'pip_rescued' | 'twins_rescued' | 'wren_rescued' | 'feathers_3' | 'feathers_7';
}

export interface TimeTrialDef {
  id: string;
  name: string;
  biomeId: BiomeId;
  startRoomId: string;
  goalRoomId: string;
  parSeconds: number;
  goldSeconds: number;
}

// ============================================================================
// 4. INPUT & SETTINGS CONTRACTS
// ============================================================================

export interface InputFrame {
  moveX: number; // -1, 0, 1
  moveY: number; // -1 (up), 0, 1 (down)
  jumpHeld: boolean;
  jumpPressed: boolean;
  jumpReleased: boolean;
  attackHeld: boolean;
  attackPressed: boolean;
  slidePressed: boolean;
  slingshotHeld: boolean;
  slingshotPressed: boolean;
  slingshotReleased: boolean;
  specialPressed: boolean; // Flaming Vessel / Torpedo
  healHeld: boolean;
  healPressed: boolean;
  healReleased: boolean;
  interactPressed: boolean;
  aimAngle?: number; // optional radians for mouse/stick aim
}

export function createEmptyInputFrame(): InputFrame {
  return {
    moveX: 0,
    moveY: 0,
    jumpHeld: false,
    jumpPressed: false,
    jumpReleased: false,
    attackHeld: false,
    attackPressed: false,
    slidePressed: false,
    slingshotHeld: false,
    slingshotPressed: false,
    slingshotReleased: false,
    specialPressed: false,
    healHeld: false,
    healPressed: false,
    healReleased: false,
    interactPressed: false,
  };
}

export interface AssistSettings {
  attackMultiplier: number; // 0.75 .. 2.0
  damageReceivedMultiplier: number; // 0.25 .. 1.5
  extraMaxHealth: boolean;
  healingMode: HealingMode;
  photosensitiveMode: boolean;
  screenShake: number; // 0 .. 1
  cameraZoom: CameraZoom;
  showMinimap: boolean;
  speedrunMode: boolean;
}

export interface RenderSettings {
  targetFps: TargetFps;
  classicSnap60: boolean;
  assetMode: AssetMode;
}

export interface AudioSettings {
  master: number;
  sfx: number;
  music: number;
  ambient: number;
  voices: number;
  muted: boolean;
}

export interface KeyBindings {
  left: string[];
  right: string[];
  up: string[];
  down: string[];
  jump: string[];
  attack: string[];
  slide: string[];
  slingshot: string[];
  special: string[];
  heal: string[];
  interact: string[];
  map: string[];
  pause: string[];
}

export const DEFAULT_ASSIST_SETTINGS: AssistSettings = {
  attackMultiplier: 1.0,
  damageReceivedMultiplier: 1.0,
  extraMaxHealth: false,
  healingMode: 'DEFAULT',
  photosensitiveMode: false,
  screenShake: 1.0,
  cameraZoom: 1.0,
  showMinimap: true,
  speedrunMode: false,
};

export const DEFAULT_RENDER_SETTINGS: RenderSettings = {
  targetFps: 120,
  classicSnap60: false,
  assetMode: 'BUILTIN',
};

export const DEFAULT_AUDIO_SETTINGS: AudioSettings = {
  master: 0.8,
  sfx: 0.9,
  music: 0.7,
  ambient: 0.6,
  voices: 0.85,
  muted: false,
};

export const DEFAULT_KEY_BINDINGS: KeyBindings = {
  left: ['ArrowLeft', 'KeyA'],
  right: ['ArrowRight', 'KeyD'],
  up: ['ArrowUp', 'KeyW'],
  down: ['ArrowDown', 'KeyS'],
  jump: ['Space', 'KeyZ'],
  attack: ['KeyJ', 'KeyX'],
  slide: ['ShiftLeft', 'ShiftRight', 'KeyK', 'KeyC'],
  slingshot: ['KeyL', 'KeyV'],
  special: ['KeyU', 'KeyF'],
  heal: ['KeyI', 'KeyQ'],
  interact: ['KeyE', 'Enter'],
  map: ['Tab', 'KeyM'],
  pause: ['Escape'],
};

// ============================================================================
// 5. LIVE SIMULATION STATE CONTRACTS (100% PURE DATA)
// ============================================================================

export interface StuckMatchstickState {
  active: boolean;
  flying: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  angle: number;
  stuckNormalX: number;
  stuckNormalY: number;
  lifeTicks: number;
  travelDist: number;
}

export interface FlamingVesselState {
  id: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  batted: boolean;
  bouncesLeft: number;
  bounceDamageMult: number;
  slingshotBoosted: boolean;
  lifeTicks: number;
  emberTimer: number;
}

export interface ProjectileState {
  id: number;
  fromPlayer: boolean;
  kind: 'ember' | 'torpedo' | 'needle_orb' | 'thorn' | 'orb' | 'blade' | 'lightbeam' | 'shockwave' | 'web_shot';
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  damage: number;
  lifeTicks: number;
  pierce?: boolean;
  tint: string;
}

export interface EnemyState {
  id: number;
  spawnId: string;
  archetype: EnemyArchetype;
  x: number;
  y: number;
  vx: number;
  vy: number;
  w: number;
  h: number;
  hp: number;
  maxHp: number;
  facing: -1 | 1;
  grounded: boolean;
  aiState: 'patrol' | 'chase' | 'windup' | 'attack' | 'recover';
  aiTimer: number;
  hitFlashTicks: number;
  burnTicks: number;
  patrolMinX: number;
  patrolMaxX: number;
  alive: boolean;
}

export interface BossState {
  id: BossId;
  active: boolean;
  defeated: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  w: number;
  h: number;
  hp: number;
  maxHp: number;
  phase: 1 | 2 | 3;
  facing: -1 | 1;
  aiPattern: string;
  aiPhaseTick: number;
  telegraphTicks: number;
  attackCooldown: number;
  hitFlashTicks: number;
  invulnTicks: number;
  arenaMinX: number;
  arenaMaxX: number;
  arenaFloorY: number;
  subEntities: Array<{ x: number; y: number; vx: number; vy: number; hp: number; kind: string; angle: number }>;
}

export interface BubbleState {
  id: number;
  x: number;
  y: number;
  baseX: number;
  baseY: number;
  phase: number;
  respawnTicks: number;
}

export interface CrumbleTileState {
  col: number;
  row: number;
  state: 'solid' | 'shaking' | 'broken';
  timer: number;
}

export interface PlayerState {
  x: number;
  y: number;
  vx: number;
  vy: number;
  facing: -1 | 1;
  grounded: boolean;
  onWallDir: -1 | 0 | 1;
  onNet: boolean;
  netSide: -1 | 1;
  inWater: boolean;
  inWind: boolean;
  ridingWaterVessel: boolean;
  waterVesselX: number;
  waterVesselY: number;

  // Health & resources
  hp: number;
  maxHp: number;
  sparks: number;
  oilVials: number;
  maxOilVials: number;
  vesselCharge: number; // 0 .. maxVesselSlots * 100
  maxVesselSlots: number;
  workshopTokens: number;
  trinketSlotCapacity: number;

  // Movement & physics timers
  runHoldTicks: number;
  currentMoveCap: number;
  coyoteTicks: number;
  jumpBufferTicks: number;
  attackBufferTicks: number;
  slideBufferTicks: number;
  wallJumpBufferTicks: number;
  jumpCutApplied: boolean;
  hoverJumpFixTicks: number;

  // Slide / Dodge
  slideTicks: number;
  slideInvulnTicks: number;
  dodgeCooldownTicks: number;
  slideDir: -1 | 1;

  // Climb / Hover / Slam / Soar / Bubble
  stamina: number;
  climbing: boolean;
  hoverDelayTicks: number;
  hoverTicksLeft: number;
  hovering: boolean;
  bubbleFlightTicks: number;
  slamming: boolean;
  soaring: boolean;
  soarTicks: number;
  slingshotFloatTicks: number;
  torpedoCooldownTicks: number;

  // Combat & Active-Reload Heal
  attackTicks: number;
  attackCooldownTicks: number;
  attackDirX: -1 | 0 | 1;
  attackDirY: -1 | 0 | 1;
  attackCombo: 0 | 1;
  attackHitIds: number[];
  ticksSinceAttack: number;
  relightBuffTicks: number;
  hurtInvulnTicks: number;
  hitFlashTicks: number;

  // Oil Vial Active-Reload Channel
  healingActive: boolean;
  healProgress: number; // 0..1
  healBarrierActive: boolean;

  // Slingshot aim
  slingshotAiming: boolean;
  slingshotAimAngle: number;

  // Streak & cosmetics
  noHitKillStreak: number;
  wearingCrownHat: boolean;
  godMode: boolean;

  // Progression flags
  abilities: Record<AbilityId, boolean>;
  torpedoUnlocked: boolean;
  ownedTrinkets: Record<TrinketId, number>; // 0 = unowned, 1..3 = tier
  equippedTrinkets: TrinketId[];
}

export interface ProgressionState {
  visitedRooms: string[];
  activatedSaveTents: string[];
  lastSaveTentRoomId: string;
  collectedPickups: string[];
  brokenWalls: string[]; // `${roomId}:${col},${row}`
  flippedSwitches: string[];
  defeatedBosses: BossId[];
  rescuedFamily: FamilyMemberId[];
  scroungeRescued: boolean;
  scroungePartsCollected: number;
  goldenFeathers: number;
  spiritsCollected: number;
  witchFragments: number;
  storyPages: string[];
  goldenKeyOwned: boolean;
  elevatorRepaired: boolean;
  mapMarkersOwned: boolean;
  shopPurchases: Record<string, number>;
  readMailIds: string[];
  bossRushBestMs: Record<string, number>;
  timeTrialBestMs: Record<string, number>;
  deathmatchCleared: boolean;
}

export interface ModeRuntimeState {
  mode: GameMode;
  activeBossRushQueue: BossId[];
  bossRushIndex: number;
  bossRushElapsedTicks: number;
  activeTrialId: string | null;
  trialElapsedTicks: number;
  trialActive: boolean;
  deathmatchWave: number;
  deathmatchTookDamage: boolean;
  speedrunTicks: number;
}

export interface SimEvent {
  tick: number;
  type:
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
  x: number;
  y: number;
  value?: number;
  tag?: string;
}

export interface SimState {
  version: number;
  tick: number;
  rngState: number;
  hitstopTicks: number;
  screenShakeTicks: number;
  screenShakeIntensity: number;
  roomId: string;
  biomeId: BiomeId;
  difficulty: Difficulty;
  assist: AssistSettings;
  screen: ScreenState;
  player: PlayerState;
  matchstick: StuckMatchstickState;
  vessels: FlamingVesselState[];
  projectiles: ProjectileState[];
  enemies: EnemyState[];
  boss: BossState | null;
  bubbles: BubbleState[];
  crumbleTiles: CrumbleTileState[];
  progression: ProgressionState;
  modeState: ModeRuntimeState;
  cameraX: number;
  cameraY: number;
  toastText: string;
  toastTicks: number;
  nextEntityId: number;
  events: SimEvent[];
}

export interface SimSnapshot {
  tick: number;
  playerX: number;
  playerY: number;
  cameraX: number;
  cameraY: number;
  matchstickX: number;
  matchstickY: number;
  enemies: Array<{ id: number; x: number; y: number }>;
  boss: { x: number; y: number } | null;
  vessels: Array<{ id: number; x: number; y: number }>;
  projectiles: Array<{ id: number; x: number; y: number }>;
}

// ============================================================================
// 6. SAVE DATA, CUSTOM PACK & DEBUG BRIDGE CONTRACTS
// ============================================================================

export const SAVE_STORAGE_KEY = 'krunked_dweller_save_v1';
export const SETTINGS_STORAGE_KEY = 'krunked_dweller_settings_v1';

export interface SaveSlotData {
  schemaVersion: number;
  slotIndex: number;
  updatedAt: number;
  playTimeTicks: number;
  difficulty: Difficulty;
  roomId: string;
  player: {
    hp: number;
    maxHp: number;
    sparks: number;
    oilVials: number;
    maxOilVials: number;
    vesselCharge: number;
    maxVesselSlots: number;
    workshopTokens: number;
    trinketSlotCapacity: number;
    wearingCrownHat: boolean;
    abilities: Record<AbilityId, boolean>;
    torpedoUnlocked: boolean;
    ownedTrinkets: Record<TrinketId, number>;
    equippedTrinkets: TrinketId[];
  };
  progression: ProgressionState;
}

export interface PersistedSettings {
  schemaVersion: number;
  render: RenderSettings;
  audio: AudioSettings;
  assist: AssistSettings;
  keyBindings: KeyBindings;
}

export interface CustomPackSpriteEntry {
  name: string;
  width: number;
  height: number;
  originX: number;
  originY: number;
  frames: Array<{
    sheetId: number;
    x: number;
    y: number;
    w: number;
    h: number;
  }>;
}

export interface CustomPackManifest {
  version: number;
  generatedAt: string;
  sourcePathHash: string;
  counts: {
    textures: number;
    sprites: number;
    backgrounds: number;
    sfx: number;
    music: number;
    ambient: number;
    rooms: number;
  };
  textures: Record<string, string>; // sheetId -> relative path e.g. textures/page_001.png
  sprites: Record<string, CustomPackSpriteEntry>;
  audio: {
    sfx: Record<string, string>;
    music: Record<string, string>;
    ambient: Record<string, string>;
  };
}

export interface DebugBridge {
  getState: () => SimState;
  getHash: () => string;
  getMetrics: () => {
    fps: number;
    targetFps: TargetFps;
    simHz: number;
    tick: number;
    roomId: string;
    biomeId: BiomeId;
    assetMode: AssetMode;
    customPackReady: boolean;
    entityCount: number;
    hash: string;
  };
  stepTicks: (ticks: number, input?: Partial<InputFrame>) => string;
  warpToRoom: (roomId: string, spawnX?: number, spawnY?: number) => void;
  warpToBoss: (bossId: BossId) => void;
  grantAllAbilities: () => void;
  grantAbility: (ability: AbilityId) => void;
  grantAllTrinkets: () => void;
  equipTrinket: (trinketId: TrinketId) => boolean;
  grantSparks: (amount: number) => void;
  grantFeathers: (count: number) => void;
  setGodMode: (enabled: boolean) => void;
  setTargetFps: (fps: TargetFps) => void;
  setDifficulty: (difficulty: Difficulty) => void;
  setAssetMode: (mode: AssetMode) => Promise<void>;
  startNewGame: (difficulty?: Difficulty) => void;
  startBossRush: (bossId?: BossId) => void;
  startTimeTrial: (trialId: string) => void;
  damageBoss: (amount: number) => void;
  openScreen: (screen: ScreenState) => void;
  toggleDebugDrawer: () => void;
  resetSave: () => void;
}

declare global {
  interface Window {
    __KRUNKED_DEBUG__?: DebugBridge;
  }
}
