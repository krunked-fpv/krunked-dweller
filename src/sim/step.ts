import {
  DEFAULT_ASSIST_SETTINGS,
  PHYSICS,
  TILE,
  type AbilityId,
  type AssistSettings,
  type BiomeId,
  type Difficulty,
  type InputFrame,
  type RoomDef,
  type SaveSlotData,
  type ScreenState,
  type SimEvent,
  type SimSnapshot,
  type SimState,
  type TrinketId,
} from '../contracts/index.ts';
import { getBossHp } from '../data/bosses.ts';
import { getRoom, START_ROOM_ID } from '../data/world.ts';
import { stepBoss } from './bosses.ts';
import { stepCrumbleTiles } from './collision.ts';
import { stepPlayerCombat } from './combat.ts';
import { stepEnemies } from './enemies.ts';
import { stepModes } from './modes.ts';
import { stepPlayerPhysics } from './physics.ts';
import { ALL_TRINKET_IDS } from './trinkets.ts';
import { loadRoom, stepWorldInteractions } from './world.ts';

const ALL_ABILITY_IDS: readonly AbilityId[] = [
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

const DEFAULT_RNG_SEED = 0x4b52554e; // 'KRUN'
const MAX_BUFFERED_EVENTS = 512;

function createEmptyAbilities(): Record<AbilityId, boolean> {
  return {
    matchstick: true,
    slide: false,
    oil_vial: false,
    flaming_vessel: false,
    slingshot: false,
    climb: false,
    wall_sling: false,
    wind_ride: false,
    hover: false,
    water_vessel: false,
    endless_climb: false,
    ground_slam_soar: false,
  };
}

function createEmptyOwnedTrinkets(): Record<TrinketId, number> {
  const map = {} as Record<TrinketId, number>;
  for (let i = 0; i < ALL_TRINKET_IDS.length; i++) {
    map[ALL_TRINKET_IDS[i]] = 0;
  }
  return map;
}

/**
 * Defensive fallback room used only when `src/data/world.ts` is unpopulated
 * (e.g., isolated engine unit tests before world registry is linked).
 */
function createFallbackRoom(roomId: string, biomeId: BiomeId): RoomDef {
  const cols = 18;
  const rows = 10;
  const tiles = new Array<number>(cols * rows).fill(TILE.EMPTY);
  for (let c = 0; c < cols; c++) {
    tiles[c] = TILE.SOLID;
    tiles[(rows - 1) * cols + c] = TILE.SOLID;
  }
  for (let r = 0; r < rows; r++) {
    tiles[r * cols] = TILE.SOLID;
    tiles[r * cols + (cols - 1)] = TILE.SOLID;
  }
  return {
    id: roomId,
    retailRoomId: roomId,
    biomeId,
    name: 'The Hollow Well',
    cols,
    rows,
    tiles,
    spawnX: PHYSICS.TILE_SIZE * 3,
    spawnY: (rows - 1) * PHYSICS.TILE_SIZE,
    exits: [],
    pickups: [],
    enemies: [],
    props: [],
    mapPos: { x: 0, y: 0, w: 1, h: 1 },
  };
}

function getCameraTarget(state: SimState, room: RoomDef): { x: number; y: number } {
  const zoom = state.assist.cameraZoom || 1.0;
  const viewW = PHYSICS.CAMERA_W / zoom;
  const viewH = PHYSICS.CAMERA_H / zoom;
  const roomW = room.cols * PHYSICS.TILE_SIZE;
  const roomH = room.rows * PHYSICS.TILE_SIZE;

  const lookAheadX = state.player.facing * 96;
  const desiredCenterX = state.player.x + lookAheadX;
  const desiredCenterY = state.player.y - 120;

  let camX: number;
  if (roomW <= viewW) {
    camX = roomW * 0.5;
  } else {
    const halfW = viewW * 0.5;
    camX = Math.max(halfW, Math.min(roomW - halfW, desiredCenterX));
  }

  let camY: number;
  if (roomH <= viewH) {
    camY = roomH * 0.5;
  } else {
    const halfH = viewH * 0.5;
    camY = Math.max(halfH, Math.min(roomH - halfH, desiredCenterY));
  }

  return { x: camX, y: camY };
}

function updateCameraSmooth(state: SimState, room: RoomDef, snap = false): void {
  const target = getCameraTarget(state, room);
  if (snap) {
    state.cameraX = target.x;
    state.cameraY = target.y;
    return;
  }
  const lerp = 0.14;
  state.cameraX += (target.x - state.cameraX) * lerp;
  state.cameraY += (target.y - state.cameraY) * lerp;

  // Hard clamp to room bounds after smoothing
  const zoom = state.assist.cameraZoom || 1.0;
  const viewW = PHYSICS.CAMERA_W / zoom;
  const viewH = PHYSICS.CAMERA_H / zoom;
  const roomW = room.cols * PHYSICS.TILE_SIZE;
  const roomH = room.rows * PHYSICS.TILE_SIZE;

  if (roomW <= viewW) {
    state.cameraX = roomW * 0.5;
  } else {
    const halfW = viewW * 0.5;
    state.cameraX = Math.max(halfW, Math.min(roomW - halfW, state.cameraX));
  }

  if (roomH <= viewH) {
    state.cameraY = roomH * 0.5;
  } else {
    const halfH = viewH * 0.5;
    state.cameraY = Math.max(halfH, Math.min(roomH - halfH, state.cameraY));
  }
}

export function createInitialSimState(opts?: {
  seed?: number;
  difficulty?: Difficulty;
  assist?: Partial<AssistSettings>;
  startScreen?: ScreenState;
}): SimState {
  const seed = ((opts?.seed ?? DEFAULT_RNG_SEED) >>> 0) || DEFAULT_RNG_SEED;
  const difficulty: Difficulty = opts?.difficulty ?? 'NORMAL';
  const assist: AssistSettings = {
    ...DEFAULT_ASSIST_SETTINGS,
    ...(opts?.assist ?? {}),
  };
  const startScreen: ScreenState = opts?.startScreen ?? 'TITLE';

  const startRoom = getRoom(START_ROOM_ID);
  const roomId = startRoom?.id ?? START_ROOM_ID;
  const biomeId: BiomeId = startRoom?.biomeId ?? 'r_Well';
  const spawnX = startRoom?.spawnX ?? PHYSICS.TILE_SIZE * 3;
  const spawnY = startRoom?.spawnY ?? PHYSICS.TILE_SIZE * 9;

  const maxHp = PHYSICS.BASE_MAX_HP + (assist.extraMaxHealth ? PHYSICS.EXTRA_HEALTH_BONUS : 0);

  const state: SimState = {
    version: 1,
    tick: 0,
    rngState: seed,
    hitstopTicks: 0,
    screenShakeTicks: 0,
    screenShakeIntensity: 0,
    roomId,
    biomeId,
    difficulty,
    assist,
    screen: startScreen,
    player: {
      x: spawnX,
      y: spawnY,
      vx: 0,
      vy: 0,
      facing: 1,
      grounded: true,
      onWallDir: 0,
      onNet: false,
      netSide: 1,
      inWater: false,
      inWind: false,
      ridingWaterVessel: false,
      waterVesselX: spawnX,
      waterVesselY: spawnY,

      hp: maxHp,
      maxHp,
      sparks: 0,
      oilVials: 2,
      maxOilVials: 2,
      vesselCharge: 0,
      maxVesselSlots: 1,
      workshopTokens: 0,
      trinketSlotCapacity: 4,

      runHoldTicks: 0,
      currentMoveCap: PHYSICS.WALK_SP,
      coyoteTicks: PHYSICS.COYOTE_TICKS,
      jumpBufferTicks: 0,
      attackBufferTicks: 0,
      slideBufferTicks: 0,
      wallJumpBufferTicks: 0,
      jumpCutApplied: false,
      hoverJumpFixTicks: 0,

      slideTicks: 0,
      slideInvulnTicks: 0,
      dodgeCooldownTicks: 0,
      slideDir: 1,

      stamina: PHYSICS.STAMINA_MAX,
      climbing: false,
      hoverDelayTicks: PHYSICS.HOVER_DELAY_TICKS,
      hoverTicksLeft: PHYSICS.BASE_HOVER_TICKS,
      hovering: false,
      bubbleFlightTicks: 0,
      slamming: false,
      soaring: false,
      soarTicks: 0,
      slingshotFloatTicks: 0,
      torpedoCooldownTicks: 0,

      attackTicks: 0,
      attackCooldownTicks: 0,
      attackDirX: 1,
      attackDirY: 0,
      attackCombo: 0,
      attackHitIds: [],
      ticksSinceAttack: PHYSICS.HAIR_PIN_WAIT_TICKS,
      relightBuffTicks: 0,
      hurtInvulnTicks: 0,
      hitFlashTicks: 0,

      healingActive: false,
      healProgress: 0,
      healBarrierActive: false,

      slingshotAiming: false,
      slingshotAimAngle: (-35 * Math.PI) / 180,

      noHitKillStreak: 0,
      wearingCrownHat: false,
      godMode: false,

      abilities: createEmptyAbilities(),
      torpedoUnlocked: false,
      ownedTrinkets: createEmptyOwnedTrinkets(),
      equippedTrinkets: [],
    },
    matchstick: {
      active: false,
      flying: false,
      x: spawnX,
      y: spawnY,
      vx: 0,
      vy: 0,
      angle: 0,
      stuckNormalX: 0,
      stuckNormalY: 0,
      lifeTicks: 0,
      travelDist: 0,
    },
    vessels: [],
    projectiles: [],
    enemies: [],
    boss: null,
    bubbles: [],
    crumbleTiles: [],
    progression: {
      visitedRooms: [roomId],
      activatedSaveTents: [],
      lastSaveTentRoomId: roomId,
      collectedPickups: [],
      brokenWalls: [],
      flippedSwitches: [],
      defeatedBosses: [],
      rescuedFamily: [],
      scroungeRescued: false,
      scroungePartsCollected: 0,
      goldenFeathers: 0,
      spiritsCollected: 0,
      witchFragments: 0,
      storyPages: [],
      goldenKeyOwned: false,
      elevatorRepaired: false,
      mapMarkersOwned: false,
      shopPurchases: {},
      readMailIds: [],
      bossRushBestMs: {},
      timeTrialBestMs: {},
      deathmatchCleared: false,
    },
    modeState: {
      mode: 'CAMPAIGN',
      activeBossRushQueue: [],
      bossRushIndex: 0,
      bossRushElapsedTicks: 0,
      activeTrialId: null,
      trialElapsedTicks: 0,
      trialActive: false,
      deathmatchWave: 0,
      deathmatchTookDamage: false,
      speedrunTicks: 0,
    },
    cameraX: spawnX,
    cameraY: spawnY,
    toastText: '',
    toastTicks: 0,
    nextEntityId: 1,
    events: [],
  };

  if (startRoom) {
    loadRoom(state, roomId, spawnX, spawnY);
    updateCameraSmooth(state, startRoom, true);
  } else {
    updateCameraSmooth(state, createFallbackRoom(roomId, biomeId), true);
  }

  return state;
}

export function captureSimSnapshot(state: SimState): SimSnapshot {
  return {
    tick: state.tick,
    playerX: state.player.x,
    playerY: state.player.y,
    cameraX: state.cameraX,
    cameraY: state.cameraY,
    matchstickX: state.matchstick.x,
    matchstickY: state.matchstick.y,
    enemies: state.enemies.map((e) => ({ id: e.id, x: e.x, y: e.y })),
    boss: state.boss ? { x: state.boss.x, y: state.boss.y } : null,
    vessels: state.vessels.map((v) => ({ id: v.id, x: v.x, y: v.y })),
    projectiles: state.projectiles.map((p) => ({ id: p.id, x: p.x, y: p.y })),
  };
}

export function stepSim(state: SimState, input: InputFrame): SimEvent[] {
  if (state.screen !== 'PLAYING') {
    return [];
  }

  const eventStartIdx = state.events.length;

  state.tick += 1;
  state.modeState.speedrunTicks += 1;

  if (state.toastTicks > 0) {
    state.toastTicks -= 1;
    if (state.toastTicks === 0) {
      state.toastText = '';
    }
  }

  if (state.screenShakeTicks > 0) {
    state.screenShakeTicks -= 1;
    if (state.screenShakeTicks === 0) {
      state.screenShakeIntensity = 0;
    }
  }

  // Hitstop freezes gameplay simulation briefly for tactile impact crunch
  if (state.hitstopTicks > 0) {
    state.hitstopTicks -= 1;
    return state.events.slice(eventStartIdx);
  }

  const room = getRoom(state.roomId) ?? createFallbackRoom(state.roomId, state.biomeId);
  const prevRoomId = state.roomId;

  stepCrumbleTiles(state);
  stepPlayerPhysics(state, room, input);
  stepPlayerCombat(state, room, input);
  stepEnemies(state, room);
  stepBoss(state, room);
  stepWorldInteractions(state, room, input);
  stepModes(state, room);

  const activeRoom = getRoom(state.roomId) ?? room;
  const roomChanged = state.roomId !== prevRoomId;
  updateCameraSmooth(state, activeRoom, roomChanged);

  const tickEvents = state.events.slice(eventStartIdx);

  // Prevent unbounded growth in headless loops that never call drainSimEvents
  if (state.events.length > MAX_BUFFERED_EVENTS) {
    state.events.splice(0, state.events.length - MAX_BUFFERED_EVENTS / 2);
  }

  return tickEvents;
}

export function drainSimEvents(state: SimState): SimEvent[] {
  const out = state.events.slice();
  state.events.length = 0;
  return out;
}

export function applyDifficultyScaling(state: SimState, difficulty: Difficulty): void {
  state.difficulty = difficulty;
  const boss = state.boss;
  if (boss && !boss.defeated) {
    const newMaxHp = getBossHp(boss.id, difficulty);
    if (newMaxHp > 0 && boss.maxHp > 0) {
      const ratio = boss.hp / boss.maxHp;
      boss.maxHp = newMaxHp;
      boss.hp = Math.max(1, Math.round(newMaxHp * ratio));
    }
  }
}

export function applyAssistSettings(state: SimState, assist: Partial<AssistSettings>): void {
  const prevExtra = state.assist.extraMaxHealth;
  state.assist = {
    ...state.assist,
    ...assist,
  };

  state.assist.attackMultiplier = Math.max(0.75, Math.min(2.0, state.assist.attackMultiplier));
  state.assist.damageReceivedMultiplier = Math.max(
    0.25,
    Math.min(1.5, state.assist.damageReceivedMultiplier),
  );
  state.assist.screenShake = Math.max(0, Math.min(1, state.assist.screenShake));

  const targetMaxHp =
    PHYSICS.BASE_MAX_HP + (state.assist.extraMaxHealth ? PHYSICS.EXTRA_HEALTH_BONUS : 0);
  if (targetMaxHp !== state.player.maxHp) {
    const delta = targetMaxHp - state.player.maxHp;
    state.player.maxHp = targetMaxHp;
    if (delta > 0 && !prevExtra) {
      state.player.hp = Math.min(targetMaxHp, state.player.hp + delta);
    } else {
      state.player.hp = Math.min(targetMaxHp, state.player.hp);
    }
  }
}

export function grantAbility(state: SimState, ability: AbilityId): void {
  state.player.abilities[ability] = true;
  if (ability === 'flaming_vessel') {
    state.player.maxVesselSlots = Math.max(1, state.player.maxVesselSlots);
    state.player.vesselCharge = Math.max(state.player.vesselCharge, PHYSICS.VESSEL_MAX_CHARGE);
  } else if (ability === 'oil_vial') {
    state.player.maxOilVials = Math.max(2, state.player.maxOilVials);
    state.player.oilVials = Math.max(state.player.oilVials, state.player.maxOilVials);
  }
}

export function grantAllAbilities(state: SimState): void {
  for (let i = 0; i < ALL_ABILITY_IDS.length; i++) {
    grantAbility(state, ALL_ABILITY_IDS[i]);
  }
  state.player.torpedoUnlocked = true;
}

export function grantAllTrinkets(state: SimState): void {
  for (let i = 0; i < ALL_TRINKET_IDS.length; i++) {
    const id = ALL_TRINKET_IDS[i];
    state.player.ownedTrinkets[id] = Math.max(1, state.player.ownedTrinkets[id] ?? 0);
  }
}

export function serializeToSaveSlot(state: SimState, slotIndex = 0): SaveSlotData {
  const p = state.player;
  const prog = state.progression;
  return {
    schemaVersion: 1,
    slotIndex,
    updatedAt: Math.floor((state.tick * 1000) / PHYSICS.SIM_HZ),
    playTimeTicks: state.tick,
    difficulty: state.difficulty,
    roomId: state.roomId,
    player: {
      hp: p.hp,
      maxHp: p.maxHp,
      sparks: p.sparks,
      oilVials: p.oilVials,
      maxOilVials: p.maxOilVials,
      vesselCharge: p.vesselCharge,
      maxVesselSlots: p.maxVesselSlots,
      workshopTokens: p.workshopTokens,
      trinketSlotCapacity: p.trinketSlotCapacity,
      wearingCrownHat: p.wearingCrownHat,
      abilities: { ...p.abilities },
      torpedoUnlocked: p.torpedoUnlocked,
      ownedTrinkets: { ...p.ownedTrinkets },
      equippedTrinkets: p.equippedTrinkets.slice(),
    },
    progression: {
      visitedRooms: prog.visitedRooms.slice(),
      activatedSaveTents: prog.activatedSaveTents.slice(),
      lastSaveTentRoomId: prog.lastSaveTentRoomId,
      collectedPickups: prog.collectedPickups.slice(),
      brokenWalls: prog.brokenWalls.slice(),
      flippedSwitches: prog.flippedSwitches.slice(),
      defeatedBosses: prog.defeatedBosses.slice(),
      rescuedFamily: prog.rescuedFamily.slice(),
      scroungeRescued: prog.scroungeRescued,
      scroungePartsCollected: prog.scroungePartsCollected,
      goldenFeathers: prog.goldenFeathers,
      spiritsCollected: prog.spiritsCollected,
      witchFragments: prog.witchFragments,
      storyPages: prog.storyPages.slice(),
      goldenKeyOwned: prog.goldenKeyOwned,
      elevatorRepaired: prog.elevatorRepaired,
      mapMarkersOwned: prog.mapMarkersOwned,
      shopPurchases: { ...prog.shopPurchases },
      readMailIds: prog.readMailIds.slice(),
      bossRushBestMs: { ...prog.bossRushBestMs },
      timeTrialBestMs: { ...prog.timeTrialBestMs },
      deathmatchCleared: prog.deathmatchCleared,
    },
  };
}

export function hydrateFromSaveSlot(state: SimState, save: SaveSlotData): void {
  state.difficulty = save.difficulty ?? 'NORMAL';
  state.tick = save.playTimeTicks ?? 0;

  const p = state.player;
  const sp = save.player;
  const baseAbilities = createEmptyAbilities();
  for (let i = 0; i < ALL_ABILITY_IDS.length; i++) {
    const id = ALL_ABILITY_IDS[i];
    if (sp.abilities && typeof sp.abilities[id] === 'boolean') {
      baseAbilities[id] = sp.abilities[id];
    }
  }
  const baseTrinkets = createEmptyOwnedTrinkets();
  for (let i = 0; i < ALL_TRINKET_IDS.length; i++) {
    const id = ALL_TRINKET_IDS[i];
    if (sp.ownedTrinkets && typeof sp.ownedTrinkets[id] === 'number') {
      baseTrinkets[id] = Math.max(0, Math.min(3, Math.floor(sp.ownedTrinkets[id])));
    }
  }

  const targetMaxHp =
    PHYSICS.BASE_MAX_HP + (state.assist.extraMaxHealth ? PHYSICS.EXTRA_HEALTH_BONUS : 0);
  p.maxHp = Math.max(sp.maxHp || targetMaxHp, targetMaxHp);
  p.hp = Math.max(1, Math.min(p.maxHp, sp.hp || p.maxHp));
  p.sparks = sp.sparks ?? 0;
  p.oilVials = sp.oilVials ?? 2;
  p.maxOilVials = sp.maxOilVials ?? 2;
  p.vesselCharge = sp.vesselCharge ?? 0;
  p.maxVesselSlots = sp.maxVesselSlots ?? 1;
  p.workshopTokens = sp.workshopTokens ?? 0;
  p.trinketSlotCapacity = sp.trinketSlotCapacity ?? 4;
  p.wearingCrownHat = Boolean(sp.wearingCrownHat);
  p.abilities = baseAbilities;
  p.torpedoUnlocked = Boolean(sp.torpedoUnlocked);
  p.ownedTrinkets = baseTrinkets;
  p.equippedTrinkets = Array.isArray(sp.equippedTrinkets) ? sp.equippedTrinkets.slice() : [];

  const prog = save.progression;
  state.progression = {
    visitedRooms: Array.isArray(prog.visitedRooms) ? prog.visitedRooms.slice() : [save.roomId],
    activatedSaveTents: Array.isArray(prog.activatedSaveTents) ? prog.activatedSaveTents.slice() : [],
    lastSaveTentRoomId: prog.lastSaveTentRoomId || save.roomId,
    collectedPickups: Array.isArray(prog.collectedPickups) ? prog.collectedPickups.slice() : [],
    brokenWalls: Array.isArray(prog.brokenWalls) ? prog.brokenWalls.slice() : [],
    flippedSwitches: Array.isArray(prog.flippedSwitches) ? prog.flippedSwitches.slice() : [],
    defeatedBosses: Array.isArray(prog.defeatedBosses) ? prog.defeatedBosses.slice() : [],
    rescuedFamily: Array.isArray(prog.rescuedFamily) ? prog.rescuedFamily.slice() : [],
    scroungeRescued: Boolean(prog.scroungeRescued),
    scroungePartsCollected: prog.scroungePartsCollected ?? 0,
    goldenFeathers: prog.goldenFeathers ?? 0,
    spiritsCollected: prog.spiritsCollected ?? 0,
    witchFragments: prog.witchFragments ?? 0,
    storyPages: Array.isArray(prog.storyPages) ? prog.storyPages.slice() : [],
    goldenKeyOwned: Boolean(prog.goldenKeyOwned),
    elevatorRepaired: Boolean(prog.elevatorRepaired),
    mapMarkersOwned: Boolean(prog.mapMarkersOwned),
    shopPurchases: prog.shopPurchases ? { ...prog.shopPurchases } : {},
    readMailIds: Array.isArray(prog.readMailIds) ? prog.readMailIds.slice() : [],
    bossRushBestMs: prog.bossRushBestMs ? { ...prog.bossRushBestMs } : {},
    timeTrialBestMs: prog.timeTrialBestMs ? { ...prog.timeTrialBestMs } : {},
    deathmatchCleared: Boolean(prog.deathmatchCleared),
  };

  state.vessels = [];
  state.projectiles = [];
  state.matchstick.active = false;
  state.matchstick.flying = false;
  state.toastText = '';
  state.toastTicks = 0;

  const targetRoomId = save.roomId || START_ROOM_ID;
  state.roomId = targetRoomId;
  const room = getRoom(targetRoomId);
  if (room) {
    state.biomeId = room.biomeId;
    loadRoom(state, targetRoomId);
    updateCameraSmooth(state, room, true);
  } else {
    updateCameraSmooth(state, createFallbackRoom(targetRoomId, state.biomeId), true);
  }
}
