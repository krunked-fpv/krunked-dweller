import {
  PHYSICS,
  TILE,
  type AbilityId,
  type BossId,
  type EnemyArchetype,
  type RoomDef,
  type SimState,
} from '../contracts/index.ts';
import { BOSSES, getBossDef } from '../data/bosses.ts';
import { getEnemyDef } from '../data/enemies.ts';
import { TIME_TRIALS } from '../data/shopAndMail.ts';
import { ROOM_MAP, getRoom } from '../data/world.ts';
import { startBossEncounter } from './bosses.ts';
import { emitEvent } from './physics.ts';
import { loadRoom } from './world.ts';

const FALLBACK_ARENA_ROOM = 'AN_06';

const FULL_KIT_ABILITIES: readonly AbilityId[] = [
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

function grantFullKit(state: SimState): void {
  const player = state.player;
  for (let i = 0; i < FULL_KIT_ABILITIES.length; i++) {
    player.abilities[FULL_KIT_ABILITIES[i]] = true;
  }
  player.torpedoUnlocked = true;
  player.maxOilVials = Math.max(3, player.maxOilVials);
  player.maxVesselSlots = Math.max(2, player.maxVesselSlots);
}

function restoreFullVitals(state: SimState): void {
  const player = state.player;
  player.hp = player.maxHp;
  player.oilVials = player.maxOilVials;
  player.stamina = PHYSICS.STAMINA_MAX;
  player.vesselCharge = player.maxVesselSlots * PHYSICS.VESSEL_MAX_CHARGE;
  player.hurtInvulnTicks = 0;
  player.hitFlashTicks = 0;
  player.healingActive = false;
  player.healProgress = 0;
  player.healBarrierActive = false;
}

function resolveBossRoomId(bossId: BossId): string {
  const def = getBossDef(bossId);
  return ROOM_MAP[def.roomId] ? def.roomId : FALLBACK_ARENA_ROOM;
}

function computeRoomFloorForCol(room: RoomDef, col: number): number {
  const T = PHYSICS.TILE_SIZE;
  const safeCol = Math.max(1, Math.min(room.cols - 2, col));
  for (let r = 2; r < room.rows; r++) {
    const t = room.tiles[r * room.cols + safeCol];
    if (t === TILE.SOLID || t === TILE.ONEWAY) {
      return r * T;
    }
  }
  return (room.rows - 2) * T;
}

function spawnDeathmatchWave(state: SimState, room: RoomDef, wave: number): void {
  const T = PHYSICS.TILE_SIZE;
  const minCol = 2;
  const maxCol = Math.max(4, room.cols - 3);
  const spanCols = maxCol - minCol;

  const waveSpecs: Record<number, Array<{ archetype: EnemyArchetype; fracX: number; airOffsetRows: number }>> = {
    1: [
      { archetype: 'bramble_crawler', fracX: 0.25, airOffsetRows: 0 },
      { archetype: 'lantern_moth', fracX: 0.55, airOffsetRows: 3 },
      { archetype: 'thorn_spitter', fracX: 0.82, airOffsetRows: 0 },
    ],
    2: [
      { archetype: 'bog_hopper', fracX: 0.2, airOffsetRows: 0 },
      { archetype: 'ash_wisp', fracX: 0.45, airOffsetRows: 3 },
      { archetype: 'porcelain_doll', fracX: 0.68, airOffsetRows: 0 },
      { archetype: 'mire_jelly', fracX: 0.85, airOffsetRows: 3 },
    ],
    3: [
      { archetype: 'amber_beetle', fracX: 0.18, airOffsetRows: 0 },
      { archetype: 'spire_owl', fracX: 0.36, airOffsetRows: 3.5 },
      { archetype: 'keep_sentinel', fracX: 0.56, airOffsetRows: 0 },
      { archetype: 'hostel_spinner', fracX: 0.74, airOffsetRows: 3 },
      { archetype: 'abyss_stalker', fracX: 0.88, airOffsetRows: 0 },
    ],
  };

  const entries = waveSpecs[wave] ?? waveSpecs[3];
  const minX = Math.round((minCol + 0.5) * T);
  const maxX = Math.round((maxCol + 0.5) * T);

  state.projectiles = [];
  state.enemies = entries.map((entry, idx) => {
    const def = getEnemyDef(entry.archetype);
    const col = Math.round(minCol + entry.fracX * spanCols);
    const floorY = computeRoomFloorForCol(room, col);
    let x = Math.round((col + 0.5) * T);
    // Avoid spawning directly on top of Cinder
    if (Math.abs(x - state.player.x) < 220) {
      x = state.player.x < (minX + maxX) * 0.5
        ? Math.min(maxX, x + 280)
        : Math.max(minX, x - 280);
    }
    const y = def.flying
      ? Math.max(T * 2, Math.round(floorY - entry.airOffsetRows * T))
      : floorY;
    return {
      id: state.nextEntityId++,
      spawnId: `dm_w${wave}_${idx}`,
      archetype: entry.archetype,
      x,
      y,
      vx: 0,
      vy: 0,
      w: def.width,
      h: def.height,
      hp: def.hp,
      maxHp: def.hp,
      facing: state.player.x >= x ? 1 : -1,
      grounded: !def.flying,
      aiState: 'chase',
      aiTimer: 26 + idx * 10,
      hitFlashTicks: 0,
      burnTicks: 0,
      patrolMinX: minX,
      patrolMaxX: maxX,
      alive: true,
    };
  });
}

export function startBossRush(state: SimState, singleBossId?: BossId): void {
  const queue: BossId[] = singleBossId
    ? [singleBossId]
    : BOSSES.map((boss) => boss.id);

  state.modeState.mode = 'BOSS_RUSH';
  state.modeState.activeBossRushQueue = queue;
  state.modeState.bossRushIndex = 0;
  state.modeState.bossRushElapsedTicks = 0;
  state.modeState.activeTrialId = null;
  state.modeState.trialActive = false;

  grantFullKit(state);
  restoreFullVitals(state);

  const firstBoss = queue[0];
  loadRoom(state, resolveBossRoomId(firstBoss));
  startBossEncounter(state, firstBoss);
  state.screen = 'PLAYING';
  if (queue.length > 1) {
    const def = getBossDef(firstBoss);
    state.toastText = `Boss Rush 1/${queue.length}: ${def.name} — ${def.title}`;
    state.toastTicks = 180;
  }
}

export function startTimeTrial(state: SimState, trialId: string): void {
  const trial = TIME_TRIALS.find((t) => t.id === trialId) ?? TIME_TRIALS[0];
  if (!trial) return;

  state.modeState.mode = 'TIME_TRIAL';
  state.modeState.activeTrialId = trial.id;
  state.modeState.trialElapsedTicks = 0;
  state.modeState.trialActive = true;
  state.modeState.activeBossRushQueue = [];

  grantFullKit(state);
  restoreFullVitals(state);

  const startRoomId = ROOM_MAP[trial.startRoomId] ? trial.startRoomId : state.roomId;
  loadRoom(state, startRoomId);
  state.screen = 'PLAYING';
  state.toastText = `Time Trial: ${trial.name} — GO! (Gold <= ${trial.goldSeconds}s)`;
  state.toastTicks = 170;
}

export function startDeathmatchArena(state: SimState): void {
  state.modeState.mode = 'DEATHMATCH';
  state.modeState.deathmatchWave = 1;
  state.modeState.deathmatchTookDamage = false;
  state.modeState.activeTrialId = null;
  state.modeState.trialActive = false;
  state.modeState.activeBossRushQueue = [];

  restoreFullVitals(state);
  const currentRoom = getRoom(state.roomId);
  state.boss = null;
  state.projectiles = [];
  state.vessels = [];
  spawnDeathmatchWave(state, currentRoom, 1);

  state.screen = 'PLAYING';
  state.toastText = 'No-Hit Deathmatch Arena — Wave 1/3! Take zero damage for 100 Sparks!';
  state.toastTicks = 180;
}

export function stepModes(state: SimState, room: RoomDef): void {
  const modeState = state.modeState;

  if (modeState.mode === 'BOSS_RUSH') {
    modeState.bossRushElapsedTicks++;
    // Safety catch if boss was defeated directly via combat.ts or debug
    if (
      state.boss &&
      (state.boss.defeated || state.boss.hp <= 0) &&
      modeState.activeBossRushQueue[modeState.bossRushIndex] === state.boss.id
    ) {
      onBossDefeatedInMode(state, state.boss.id);
    }
    return;
  }

  if (modeState.mode === 'TIME_TRIAL' && modeState.trialActive && modeState.activeTrialId) {
    modeState.trialElapsedTicks++;
    const trial = TIME_TRIALS.find((t) => t.id === modeState.activeTrialId);
    if (!trial) return;

    const goalPropInRoom = room.props.find(
      (p) => p.kind === 'time_trial_goal' && (!p.trialId || p.trialId === trial.id),
    );
    const touchedGoalProp = Boolean(
      goalPropInRoom &&
        Math.hypot(state.player.x - goalPropInRoom.x, state.player.y - goalPropInRoom.y) <= 185,
    );
    const reachedGoalRoom =
      room.id === trial.goalRoomId &&
      (goalPropInRoom
        ? touchedGoalProp
        : state.player.x >= (room.cols - 4) * PHYSICS.TILE_SIZE ||
          modeState.trialElapsedTicks >= 30);

    if (touchedGoalProp || reachedGoalRoom) {
      modeState.trialActive = false;
      const elapsedMs = Math.round((modeState.trialElapsedTicks / PHYSICS.SIM_HZ) * 1000);
      const prevBest = state.progression.timeTrialBestMs[trial.id];
      const isNewBest = prevBest === undefined || elapsedMs < prevBest;
      if (isNewBest) {
        state.progression.timeTrialBestMs[trial.id] = elapsedMs;
      }

      const gold = elapsedMs <= trial.goldSeconds * 1000;
      const par = elapsedMs <= trial.parSeconds * 1000;
      const reward = gold ? 100 : par ? 50 : 25;
      const rankLabel = gold ? 'GOLD!' : par ? 'PAR!' : 'CLEAR!';

      state.player.sparks += reward;
      modeState.mode = 'CAMPAIGN';
      modeState.activeTrialId = null;
      emitEvent(state, 'victory', state.player.x, state.player.y, elapsedMs, trial.id);
      state.toastText = `${trial.name} — ${(elapsedMs / 1000).toFixed(2)}s (${rankLabel}) +${reward} Sparks${isNewBest ? ' · NEW BEST!' : ''}`;
      state.toastTicks = 240;
    }
    return;
  }

  if (modeState.mode === 'DEATHMATCH') {
    if (state.player.hitFlashTicks > 0 || state.player.hp < state.player.maxHp) {
      modeState.deathmatchTookDamage = true;
    }

    const aliveCount = state.enemies.filter((e) => e.alive).length;
    if (aliveCount === 0) {
      if (modeState.deathmatchWave < 3) {
        modeState.deathmatchWave++;
        spawnDeathmatchWave(state, room, modeState.deathmatchWave);
        emitEvent(
          state,
          'boss_phase',
          state.player.x,
          state.player.y,
          modeState.deathmatchWave,
          'deathmatch',
        );
        state.toastText = `No-Hit Deathmatch Arena — Wave ${modeState.deathmatchWave}/3!`;
        state.toastTicks = 150;
      } else {
        const flawless = !modeState.deathmatchTookDamage;
        const reward = flawless ? 100 : 25;
        state.player.sparks += reward;
        if (flawless) {
          state.progression.deathmatchCleared = true;
        }
        modeState.mode = 'CAMPAIGN';
        emitEvent(state, 'victory', state.player.x, state.player.y, reward, 'deathmatch');
        state.toastText = flawless
          ? 'DEATHMATCH NO-HIT CLEAR! +100 Sparks!'
          : 'Deathmatch Cleared! +25 Sparks (Clear without taking damage for 100 Sparks!)';
        state.toastTicks = 240;
      }
    }
  }
}

export function onBossDefeatedInMode(state: SimState, bossId: BossId): void {
  const modeState = state.modeState;

  if (state.boss && state.boss.id === bossId) {
    state.boss.subEntities = [];
  }

  if (modeState.mode === 'CAMPAIGN') {
    if (bossId === 'briar_empress') {
      emitEvent(state, 'victory', state.player.x, state.player.y, 1, 'campaign_clear');
      state.screen = 'VICTORY';
    }
    return;
  }

  if (modeState.mode !== 'BOSS_RUSH') return;

  // Idempotency guard so bossRushIndex advances at most once per boss
  if (modeState.activeBossRushQueue[modeState.bossRushIndex] !== bossId) {
    return;
  }

  const total = modeState.activeBossRushQueue.length;
  modeState.bossRushIndex++;

  if (modeState.bossRushIndex < total) {
    const nextBossId = modeState.activeBossRushQueue[modeState.bossRushIndex];
    // Full HP, full Vials, full Stamina, full Vessel Charge between gauntlet bosses!
    restoreFullVitals(state);
    loadRoom(state, resolveBossRoomId(nextBossId));
    startBossEncounter(state, nextBossId);
    const def = getBossDef(nextBossId);
    state.toastText = `Boss Rush ${modeState.bossRushIndex + 1}/${total}: ${def.name} — ${def.title}`;
    state.toastTicks = 180;
    return;
  }

  // Boss Rush finished!
  const elapsedMs = Math.round((modeState.bossRushElapsedTicks / PHYSICS.SIM_HZ) * 1000);
  const recordKey = total === 1 ? bossId : 'gauntlet';
  const prevBest = state.progression.bossRushBestMs[recordKey];
  if (prevBest === undefined || elapsedMs < prevBest) {
    state.progression.bossRushBestMs[recordKey] = elapsedMs;
  }

  modeState.mode = 'CAMPAIGN';
  modeState.activeBossRushQueue = [];
  emitEvent(state, 'victory', state.player.x, state.player.y, elapsedMs, recordKey);
  state.toastText =
    total === 1
      ? `${getBossDef(bossId).name} Defeated in ${(elapsedMs / 1000).toFixed(2)}s!`
      : `13-Boss Gauntlet Conquered in ${(elapsedMs / 1000).toFixed(2)}s!`;
  state.toastTicks = 240;
  state.screen = 'VICTORY';
}
