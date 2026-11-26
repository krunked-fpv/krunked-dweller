import {
  PHYSICS,
  type BossId,
  type EnemyArchetype,
  type RoomDef,
  type SimState,
} from '../contracts/index.ts';
import { BOSSES, getBossDef } from '../data/bosses.ts';
import { getEnemyDef } from '../data/enemies.ts';
import { TIME_TRIALS } from '../data/shopAndMail.ts';
import { ROOM_MAP } from '../data/world.ts';
import { startBossEncounter } from './bosses.ts';
import { emitEvent } from './physics.ts';
import { loadRoom } from './world.ts';

const FALLBACK_ARENA_ROOM = 'AN_06';

function restoreForModeStart(state: SimState): void {
  const player = state.player;
  player.hp = player.maxHp;
  player.oilVials = Math.max(player.oilVials, player.maxOilVials);
  player.stamina = PHYSICS.STAMINA_MAX;
  player.vesselCharge = player.maxVesselSlots * PHYSICS.VESSEL_MAX_CHARGE;
  player.hurtInvulnTicks = 0;
  player.hitFlashTicks = 0;
}

function resolveBossRoomId(bossId: BossId): string {
  const def = getBossDef(bossId);
  return ROOM_MAP[def.roomId] ? def.roomId : FALLBACK_ARENA_ROOM;
}

function spawnDeathmatchWave(state: SimState, wave: number): void {
  const T = PHYSICS.TILE_SIZE;
  const floorY = 8 * T;
  const waveSpecs: Record<number, Array<{ archetype: EnemyArchetype; col: number; row: number }>> = {
    1: [
      { archetype: 'bramble_crawler', col: 9, row: 8 },
      { archetype: 'lantern_moth', col: 12, row: 5 },
      { archetype: 'thorn_spitter', col: 15, row: 8 },
    ],
    2: [
      { archetype: 'bog_hopper', col: 8, row: 8 },
      { archetype: 'ash_wisp', col: 11, row: 4 },
      { archetype: 'thorn_spitter', col: 14, row: 8 },
      { archetype: 'drain_leech', col: 16, row: 8 },
    ],
    3: [
      { archetype: 'amber_beetle', col: 7, row: 8 },
      { archetype: 'ash_wisp', col: 10, row: 4 },
      { archetype: 'lantern_moth', col: 13, row: 4 },
      { archetype: 'thorn_spitter', col: 15, row: 8 },
      { archetype: 'bog_hopper', col: 16, row: 8 },
    ],
  };

  const entries = waveSpecs[wave] ?? waveSpecs[3];
  state.enemies = entries.map((entry, idx) => {
    const def = getEnemyDef(entry.archetype);
    const x = Math.round((entry.col + 0.5) * T);
    const y = def.flying ? entry.row * T : floorY;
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
      facing: -1,
      grounded: !def.flying,
      aiState: 'chase',
      aiTimer: 24 + idx * 10,
      hitFlashTicks: 0,
      burnTicks: 0,
      patrolMinX: 3 * T,
      patrolMaxX: 16 * T,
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

  restoreForModeStart(state);
  const firstBoss = queue[0];
  loadRoom(state, resolveBossRoomId(firstBoss));
  startBossEncounter(state, firstBoss);
  state.screen = 'PLAYING';
}

export function startTimeTrial(state: SimState, trialId: string): void {
  const trial = TIME_TRIALS.find((t) => t.id === trialId) ?? TIME_TRIALS[0];
  if (!trial) return;

  state.modeState.mode = 'TIME_TRIAL';
  state.modeState.activeTrialId = trial.id;
  state.modeState.trialElapsedTicks = 0;
  state.modeState.trialActive = true;
  state.modeState.activeBossRushQueue = [];

  restoreForModeStart(state);
  loadRoom(state, trial.startRoomId);
  state.screen = 'PLAYING';
  state.toastText = `Time Trial: ${trial.name} — GO!`;
  state.toastTicks = 150;
}

export function startDeathmatchArena(state: SimState): void {
  state.modeState.mode = 'DEATHMATCH';
  state.modeState.deathmatchWave = 1;
  state.modeState.deathmatchTookDamage = false;
  state.modeState.activeTrialId = null;
  state.modeState.trialActive = false;
  state.modeState.activeBossRushQueue = [];

  restoreForModeStart(state);
  loadRoom(state, FALLBACK_ARENA_ROOM, Math.round(3.5 * PHYSICS.TILE_SIZE), 8 * PHYSICS.TILE_SIZE);
  state.boss = null;
  spawnDeathmatchWave(state, 1);
  state.screen = 'PLAYING';
  state.toastText = 'No-Hit Deathmatch Arena — Wave 1/3!';
  state.toastTicks = 160;
}

export function stepModes(state: SimState, room: RoomDef): void {
  const modeState = state.modeState;

  if (modeState.mode === 'BOSS_RUSH') {
    modeState.bossRushElapsedTicks++;
    // Safety catch if boss was defeated by combat.ts directly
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

    if (room.id === trial.goalRoomId) {
      const goalProp = room.props.find(
        (p) => p.kind === 'time_trial_goal' && (!p.trialId || p.trialId === trial.id),
      );
      const reachedGoal = goalProp
        ? Math.hypot(state.player.x - goalProp.x, state.player.y - goalProp.y) <= 180
        : state.player.x >= (room.cols - 4) * PHYSICS.TILE_SIZE;

      if (reachedGoal) {
        modeState.trialActive = false;
        const elapsedMs = Math.round((modeState.trialElapsedTicks / PHYSICS.SIM_HZ) * 1000);
        const prevBest = state.progression.timeTrialBestMs[trial.id];
        if (prevBest === undefined || elapsedMs < prevBest) {
          state.progression.timeTrialBestMs[trial.id] = elapsedMs;
        }
        const gold = elapsedMs <= trial.goldSeconds * 1000;
        const reward = gold ? 75 : 35;
        state.player.sparks += reward;
        modeState.mode = 'CAMPAIGN';
        modeState.activeTrialId = null;
        emitEvent(state, 'victory', state.player.x, state.player.y, elapsedMs, trial.id);
        state.toastText = `${trial.name} Clear (${(elapsedMs / 1000).toFixed(2)}s)${gold ? ' — GOLD!' : ''} +${reward} Sparks`;
        state.toastTicks = 220;
      }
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
        spawnDeathmatchWave(state, modeState.deathmatchWave);
        emitEvent(state, 'boss_phase', state.player.x, state.player.y, modeState.deathmatchWave, 'deathmatch');
        state.toastText = `No-Hit Deathmatch Arena — Wave ${modeState.deathmatchWave}/3!`;
        state.toastTicks = 150;
      } else {
        const flawless = !modeState.deathmatchTookDamage;
        const reward = flawless ? 100 : 40;
        state.player.sparks += reward;
        if (flawless) {
          state.progression.deathmatchCleared = true;
        }
        modeState.mode = 'CAMPAIGN';
        emitEvent(state, 'victory', state.player.x, state.player.y, reward, 'deathmatch');
        state.toastText = flawless
          ? 'DEATHMATCH NO-HIT CLEAR! +100 Sparks!'
          : 'Deathmatch Cleared! +40 Sparks (Try again without taking damage for 100!)';
        state.toastTicks = 240;
      }
    }
  }
}

export function onBossDefeatedInMode(state: SimState, bossId: BossId): void {
  const modeState = state.modeState;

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

  modeState.bossRushIndex++;

  if (modeState.bossRushIndex < modeState.activeBossRushQueue.length) {
    const nextBossId = modeState.activeBossRushQueue[modeState.bossRushIndex];
    // Partial recovery between gauntlet bosses
    state.player.hp = Math.min(
      state.player.maxHp,
      state.player.hp + Math.round(state.player.maxHp * 0.5),
    );
    state.player.oilVials = Math.min(state.player.maxOilVials, state.player.oilVials + 1);
    loadRoom(state, resolveBossRoomId(nextBossId));
    startBossEncounter(state, nextBossId);
    return;
  }

  // Boss Rush finished!
  const elapsedMs = Math.round((modeState.bossRushElapsedTicks / PHYSICS.SIM_HZ) * 1000);
  const recordKey =
    modeState.activeBossRushQueue.length === 1 ? bossId : 'GAUNTLET_13';
  const prevBest = state.progression.bossRushBestMs[recordKey];
  if (prevBest === undefined || elapsedMs < prevBest) {
    state.progression.bossRushBestMs[recordKey] = elapsedMs;
  }

  modeState.mode = 'CAMPAIGN';
  modeState.activeBossRushQueue = [];
  emitEvent(state, 'victory', state.player.x, state.player.y, elapsedMs, recordKey);
  state.toastText = `Boss Rush Complete! ${(elapsedMs / 1000).toFixed(2)}s`;
  state.toastTicks = 240;
  state.screen = 'VICTORY';
}
