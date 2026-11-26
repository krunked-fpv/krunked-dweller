import {
  PHYSICS,
  TILE,
  type BossId,
  type BossState,
  type RoomDef,
  type SimState,
} from '../contracts/index.ts';
import { getBossDef, getBossHp } from '../data/bosses.ts';
import { getRoom } from '../data/world.ts';
import { checkAabbOverlap, moveEntitySwept } from './collision.ts';
import { damagePlayer } from './combat.ts';
import { onBossDefeatedInMode } from './modes.ts';
import { emitEvent } from './physics.ts';
import { nextRandomInt } from './prng.ts';

function computeArenaBounds(room: RoomDef): {
  arenaMinX: number;
  arenaMaxX: number;
  arenaFloorY: number;
} {
  const T = PHYSICS.TILE_SIZE;
  const midCol = Math.floor(room.cols / 2);
  let floorRow = room.rows - 2;
  for (let r = 2; r < room.rows; r++) {
    if (room.tiles[r * room.cols + midCol] === TILE.SOLID) {
      floorRow = r;
      break;
    }
  }

  // Respect eastern boss-gate chamber if present (e.g. AN_06 col 18)
  let rightLimitCol = room.cols - 2;
  for (let c = room.cols - 2; c > midCol; c--) {
    if (room.tiles[(floorRow - 1) * room.cols + c] === TILE.BOSS_GATE) {
      rightLimitCol = c - 1;
      break;
    }
  }

  return {
    arenaMinX: Math.round(2.4 * T),
    arenaMaxX: Math.round((rightLimitCol - 0.4) * T),
    arenaFloorY: floorRow * T,
  };
}

function createBossState(state: SimState, room: RoomDef, bossId: BossId, active: boolean): BossState {
  const def = getBossDef(bossId);
  const maxHp = getBossHp(bossId, state.difficulty);
  const { arenaMinX, arenaMaxX, arenaFloorY } = computeArenaBounds(room);

  return {
    id: bossId,
    active,
    defeated: false,
    x: Math.round(arenaMaxX - PHYSICS.TILE_SIZE * 1.4),
    y: arenaFloorY,
    vx: 0,
    vy: 0,
    w: def.width,
    h: def.height,
    hp: maxHp,
    maxHp,
    phase: 1,
    facing: -1,
    aiPattern: active ? 'intro' : 'idle',
    aiPhaseTick: 0,
    telegraphTicks: active ? 32 : 0,
    attackCooldown: 30,
    hitFlashTicks: 0,
    invulnTicks: 0,
    arenaMinX,
    arenaMaxX,
    arenaFloorY,
    subEntities: [],
  };
}

function bossContactDamage(difficulty: SimState['difficulty']): number {
  if (difficulty === 'EASY') return 12;
  if (difficulty === 'HARD') return 20;
  return 16;
}

export function spawnRoomBoss(state: SimState, room: RoomDef): void {
  if (!room.isBossArena || !room.bossId) {
    state.boss = null;
    return;
  }

  if (
    state.modeState.mode === 'CAMPAIGN' &&
    state.progression.defeatedBosses.includes(room.bossId)
  ) {
    state.boss = null;
    return;
  }

  state.boss = createBossState(state, room, room.bossId, false);
}

export function startBossEncounter(state: SimState, bossId: BossId): void {
  const room = getRoom(state.roomId);
  const def = getBossDef(bossId);

  if (!state.boss || state.boss.id !== bossId || state.boss.defeated) {
    state.boss = createBossState(state, room, bossId, true);
  } else {
    state.boss.active = true;
    state.boss.aiPattern = 'intro';
    state.boss.aiPhaseTick = 0;
    state.boss.telegraphTicks = 34;
    state.boss.attackCooldown = 28;
  }

  state.screenShakeTicks = Math.max(state.screenShakeTicks, 18);
  state.screenShakeIntensity = Math.max(state.screenShakeIntensity, 8);
  state.toastText = `${def.name} — ${def.title}`;
  state.toastTicks = 180;
  emitEvent(state, 'boss_phase', state.boss.x, state.boss.y - state.boss.h * 0.5, 1, bossId);
}

export function stepBoss(state: SimState, room: RoomDef): void {
  const boss = state.boss;
  if (!boss) return;

  const def = getBossDef(boss.id);

  // Defeat handling (handles both combat.ts setting hp<=0 or already marking defeated)
  if (boss.hp <= 0) {
    if (!boss.defeated || boss.active) {
      boss.hp = 0;
      boss.defeated = true;
      boss.active = false;
      boss.vx = 0;
      boss.vy = 0;
      boss.subEntities = [];

      const alreadyRecorded =
        state.modeState.mode === 'CAMPAIGN' &&
        state.progression.defeatedBosses.includes(boss.id);

      if (!alreadyRecorded) {
        state.player.sparks += def.sparkReward;
        if (state.modeState.mode === 'CAMPAIGN') {
          state.progression.defeatedBosses.push(boss.id);
        }
        emitEvent(
          state,
          'boss_defeat',
          boss.x,
          boss.y - boss.h * 0.5,
          def.sparkReward,
          boss.id,
        );
      }

      state.screenShakeTicks = Math.max(state.screenShakeTicks, 30);
      state.screenShakeIntensity = Math.max(state.screenShakeIntensity, 14);
      state.toastText = `${def.name} Vanquished!`;
      state.toastTicks = 210;
      onBossDefeatedInMode(state, boss.id);
    }
    return;
  }

  if (boss.defeated) return;

  if (boss.hitFlashTicks > 0) boss.hitFlashTicks--;
  if (boss.invulnTicks > 0) boss.invulnTicks--;
  if (boss.telegraphTicks > 0) boss.telegraphTicks--;

  if (!boss.active) {
    boss.facing = state.player.x >= boss.x ? 1 : -1;
    return;
  }

  // Evaluate HP phase thresholds (scaled proportionally if difficulty != NORMAL)
  const hpRatioToNormal = boss.maxHp > 0 ? def.baseHp / boss.maxHp : 1;
  const effectiveNormalHp = boss.hp * hpRatioToNormal;
  let targetPhase: 1 | 2 | 3 = 1;
  for (const threshold of def.phaseThresholds) {
    if (effectiveNormalHp <= threshold) {
      targetPhase = targetPhase === 1 ? 2 : 3;
    }
  }

  if (targetPhase > boss.phase) {
    boss.phase = targetPhase;
    boss.aiPattern = 'phase_roar';
    boss.aiPhaseTick = 0;
    boss.telegraphTicks = 42;
    boss.invulnTicks = 30;
    boss.vx = 0;
    boss.vy = 0;
    boss.subEntities = [];
    state.screenShakeTicks = Math.max(state.screenShakeTicks, 24);
    state.screenShakeIntensity = Math.max(state.screenShakeIntensity, 12);
    state.toastText =
      boss.id === 'briar_warden'
        ? 'The Briar Warden unleashes the Moonlit Thorns!'
        : `${def.name} enters Phase ${boss.phase}!`;
    state.toastTicks = 150;
    emitEvent(state, 'boss_phase', boss.x, boss.y - boss.h * 0.5, boss.phase, boss.id);
  }

  boss.aiPhaseTick++;

  if (boss.id === 'briar_warden') {
    stepBriarWarden(state, boss);
  } else {
    stepGenericBoss(state, boss);
  }

  // Swept movement clamped cleanly to boss arena bounds
  moveEntitySwept(room, state, boss, boss.w * 0.5, boss.h, { ignoreOneWay: true });

  if (boss.x < boss.arenaMinX) {
    boss.x = boss.arenaMinX;
    if (boss.vx < 0) boss.vx = 0;
  } else if (boss.x > boss.arenaMaxX) {
    boss.x = boss.arenaMaxX;
    if (boss.vx > 0) boss.vx = 0;
  }
  if (boss.y > boss.arenaFloorY) {
    boss.y = boss.arenaFloorY;
    boss.vy = 0;
  }

  // Contact damage: Boss body & active subEntities vs Cinder
  const player = state.player;
  const playerH = player.slideTicks > 0 ? PHYSICS.PLAYER_SLIDE_H : PHYSICS.PLAYER_H;
  const contactDmg = bossContactDamage(state.difficulty);

  if (
    checkAabbOverlap(
      boss.x - boss.w * 0.44,
      boss.y - boss.h * 0.92,
      boss.w * 0.88,
      boss.h * 0.9,
      player.x - PHYSICS.PLAYER_W * 0.5,
      player.y - playerH,
      PHYSICS.PLAYER_W,
      playerH,
    )
  ) {
    damagePlayer(state, contactDmg, player.x >= boss.x ? 1 : -1, boss.id);
  }

  for (const sub of boss.subEntities) {
    if (
      checkAabbOverlap(
        sub.x - 24,
        sub.y - 24,
        48,
        48,
        player.x - PHYSICS.PLAYER_W * 0.5,
        player.y - playerH,
        PHYSICS.PLAYER_W,
        playerH,
      )
    ) {
      damagePlayer(state, Math.round(contactDmg * 0.85), player.x >= sub.x ? 1 : -1, sub.kind);
    }
  }
}

// ============================================================================
// BOSS #1: THE BRIAR WARDEN (315 HP, Phase 2 @ 155 HP)
// Patterns:
//  1. scythe_dash  — Telegraphed crescent scythe dash sweep (double-sweep in P2!)
//  2. leaf_spin    — Orbiting briar-leaf blades launched outward
//  3. briar_slam   — Leaping shockwave slam with floor waves (+ thorns in P2!)
//  4. thorn_volley — Phase 2 aerial fanned 5-thorn barrage
// ============================================================================

function pickBriarWardenPattern(state: SimState, boss: BossState, prev: string): string {
  const pool =
    boss.phase >= 2
      ? ['scythe_dash', 'leaf_spin', 'briar_slam', 'thorn_volley']
      : ['scythe_dash', 'leaf_spin', 'briar_slam'];
  const filtered = pool.filter((p) => p !== prev);
  return filtered[nextRandomInt(state, 0, filtered.length - 1)];
}

function stepBriarWarden(state: SimState, boss: BossState): void {
  const player = state.player;
  const p2 = boss.phase >= 2;
  const contactDmg = bossContactDamage(state.difficulty);

  if (boss.aiPattern === 'intro' || boss.aiPattern === 'phase_roar') {
    boss.vx *= 0.82;
    boss.vy += PHYSICS.GRV;
    boss.facing = player.x >= boss.x ? 1 : -1;
    if (boss.aiPhaseTick >= 40) {
      boss.aiPattern = 'recover';
      boss.aiPhaseTick = 0;
      boss.attackCooldown = p2 ? 16 : 26;
    }
    return;
  }

  if (boss.aiPattern === 'recover') {
    boss.vy += PHYSICS.GRV;
    const dx = player.x - boss.x;
    boss.facing = dx >= 0 ? 1 : -1;
    // Menacing slow stalk during recovery window
    boss.vx += (boss.facing * (p2 ? 3.4 : 2.2) - boss.vx) * 0.14;
    if (boss.attackCooldown > 0) {
      boss.attackCooldown--;
      return;
    }
    const nextPattern = pickBriarWardenPattern(state, boss, 'recover');
    boss.aiPattern = nextPattern;
    boss.aiPhaseTick = 0;
    boss.telegraphTicks = p2 ? 26 : 34;
    return;
  }

  if (boss.aiPattern === 'scythe_dash') {
    boss.vy += PHYSICS.GRV;
    const windupEnd = p2 ? 28 : 36;
    const dash1End = windupEnd + 26;

    if (boss.aiPhaseTick < windupEnd) {
      boss.vx *= 0.78;
      boss.facing = player.x >= boss.x ? 1 : -1;
      if (boss.aiPhaseTick === 1) boss.telegraphTicks = windupEnd;
    } else if (boss.aiPhaseTick === windupEnd) {
      boss.vx = boss.facing * (p2 ? 23.5 : 20.5);
      emitEvent(state, 'slash', boss.x, boss.y - boss.h * 0.5, 0, 'briar_scythe');
    } else if (boss.aiPhaseTick < dash1End) {
      boss.vx *= 0.98;
      // Trail crescent blade shock during peak sweep
      if (boss.aiPhaseTick === windupEnd + 10) {
        state.projectiles.push({
          id: state.nextEntityId++,
          fromPlayer: false,
          kind: 'blade',
          x: boss.x + boss.facing * 50,
          y: boss.y - 78,
          vx: boss.facing * (p2 ? 15 : 12),
          vy: 0,
          radius: 26,
          damage: contactDmg,
          lifeTicks: 75,
          tint: '#c9e07c',
        });
      }
    } else if (p2 && boss.aiPhaseTick < dash1End + 20) {
      // Phase 2 swift pivot telegraph for second sweep!
      boss.vx *= 0.76;
      if (boss.aiPhaseTick === dash1End) {
        boss.facing = player.x >= boss.x ? 1 : -1;
        boss.telegraphTicks = 18;
      }
    } else if (p2 && boss.aiPhaseTick === dash1End + 20) {
      boss.vx = boss.facing * 24.5;
      emitEvent(state, 'slash', boss.x, boss.y - boss.h * 0.5, 0, 'briar_scythe_2');
    } else if (p2 && boss.aiPhaseTick < dash1End + 44) {
      boss.vx *= 0.98;
    } else {
      boss.vx *= 0.8;
      if (boss.aiPhaseTick >= (p2 ? dash1End + 58 : dash1End + 22)) {
        boss.aiPattern = 'recover';
        boss.aiPhaseTick = 0;
        boss.attackCooldown = p2 ? 28 : 44;
      }
    }
    return;
  }

  if (boss.aiPattern === 'leaf_spin') {
    boss.vy += PHYSICS.GRV;
    const windupEnd = p2 ? 24 : 30;
    const spinEnd = windupEnd + (p2 ? 84 : 94);
    const bladeCount = p2 ? 6 : 4;

    if (boss.aiPhaseTick < windupEnd) {
      boss.vx *= 0.8;
      boss.facing = player.x >= boss.x ? 1 : -1;
      if (boss.aiPhaseTick === 1) boss.telegraphTicks = windupEnd;
    } else if (boss.aiPhaseTick === windupEnd) {
      boss.subEntities = [];
      for (let i = 0; i < bladeCount; i++) {
        const angle = (i / bladeCount) * Math.PI * 2;
        boss.subEntities.push({
          x: boss.x + Math.cos(angle) * 60,
          y: boss.y - boss.h * 0.55 + Math.sin(angle) * 60,
          vx: 0,
          vy: 0,
          hp: 1,
          kind: 'leaf_blade',
          angle,
        });
      }
      emitEvent(state, 'slash', boss.x, boss.y - boss.h * 0.6, 0, 'leaf_spin');
    } else if (boss.aiPhaseTick < spinEnd) {
      const progress = (boss.aiPhaseTick - windupEnd) / (spinEnd - windupEnd);
      const radius = 90 + Math.sin(progress * Math.PI) * (p2 ? 155 : 130);
      const dx = player.x - boss.x;
      boss.facing = dx >= 0 ? 1 : -1;
      boss.vx += (boss.facing * (p2 ? 4.4 : 3.2) - boss.vx) * 0.12;
      const angularSpeed = p2 ? 0.13 : 0.1;
      for (const sub of boss.subEntities) {
        sub.angle += angularSpeed;
        sub.x = boss.x + Math.cos(sub.angle) * radius;
        sub.y = boss.y - boss.h * 0.55 + Math.sin(sub.angle) * radius;
      }
    } else {
      // Launch all orbiting leaf blades outward!
      for (const sub of boss.subEntities) {
        const speed = p2 ? 13.5 : 11.0;
        state.projectiles.push({
          id: state.nextEntityId++,
          fromPlayer: false,
          kind: 'blade',
          x: sub.x,
          y: sub.y,
          vx: Math.cos(sub.angle) * speed,
          vy: Math.sin(sub.angle) * speed,
          radius: 20,
          damage: Math.round(contactDmg * 0.9),
          lifeTicks: 110,
          tint: '#94cf69',
        });
      }
      boss.subEntities = [];
      boss.aiPattern = 'recover';
      boss.aiPhaseTick = 0;
      boss.attackCooldown = p2 ? 30 : 46;
    }
    return;
  }

  if (boss.aiPattern === 'briar_slam') {
    const windupEnd = p2 ? 22 : 28;
    if (boss.aiPhaseTick < windupEnd) {
      boss.vx *= 0.8;
      boss.vy += PHYSICS.GRV;
      boss.facing = player.x >= boss.x ? 1 : -1;
      if (boss.aiPhaseTick === 1) boss.telegraphTicks = windupEnd;
    } else if (boss.aiPhaseTick === windupEnd) {
      // Leap arc aimed toward Cinder's horizontal position
      const dx = Math.max(-720, Math.min(720, player.x - boss.x));
      boss.vx = dx / 44;
      boss.vy = -24.5;
      emitEvent(state, 'jump', boss.x, boss.y, 0, 'briar_leap');
    } else {
      boss.vy += PHYSICS.GRV * 1.15;
      if (boss.y >= boss.arenaFloorY - 4 && boss.vy > 0 && boss.aiPhaseTick > windupEnd + 8) {
        // Shockwave impact!
        boss.y = boss.arenaFloorY;
        boss.vy = 0;
        boss.vx = 0;
        state.screenShakeTicks = Math.max(state.screenShakeTicks, 14);
        state.screenShakeIntensity = Math.max(state.screenShakeIntensity, 9);
        emitEvent(state, 'slam_impact', boss.x, boss.y, 0, 'briar_slam');

        const waveSpeed = p2 ? 14.5 : 11.5;
        for (const dir of [-1, 1] as const) {
          state.projectiles.push({
            id: state.nextEntityId++,
            fromPlayer: false,
            kind: 'shockwave',
            x: boss.x + dir * 48,
            y: boss.arenaFloorY - 30,
            vx: dir * waveSpeed,
            vy: 0,
            radius: 30,
            damage: contactDmg,
            lifeTicks: 110,
            tint: '#e8c474',
          });
        }

        if (p2) {
          for (const vx of [-7.5, 7.5]) {
            state.projectiles.push({
              id: state.nextEntityId++,
              fromPlayer: false,
              kind: 'thorn',
              x: boss.x,
              y: boss.y - 80,
              vx,
              vy: -13,
              radius: 18,
              damage: Math.round(contactDmg * 0.85),
              lifeTicks: 100,
              tint: '#d97e54',
            });
          }
        }

        boss.aiPattern = 'recover';
        boss.aiPhaseTick = 0;
        boss.attackCooldown = p2 ? 28 : 44;
      }
    }
    return;
  }

  if (boss.aiPattern === 'thorn_volley') {
    const windupEnd = 26;
    if (boss.aiPhaseTick < windupEnd) {
      boss.facing = player.x >= boss.x ? 1 : -1;
      // Rise slightly off floor while gathering thorns
      const hoverY = boss.arenaFloorY - 180;
      boss.vy = (hoverY - boss.y) * 0.14;
      boss.vx *= 0.85;
      if (boss.aiPhaseTick === 1) boss.telegraphTicks = windupEnd;
    } else if (boss.aiPhaseTick === windupEnd) {
      const aimX = player.x - boss.x;
      const aimY = player.y - 70 - (boss.y - boss.h * 0.55);
      const baseAngle = Math.atan2(aimY, aimX);
      const spread = [-0.36, -0.18, 0, 0.18, 0.36];
      for (const offset of spread) {
        const ang = baseAngle + offset;
        state.projectiles.push({
          id: state.nextEntityId++,
          fromPlayer: false,
          kind: 'thorn',
          x: boss.x + boss.facing * 42,
          y: boss.y - boss.h * 0.55,
          vx: Math.cos(ang) * 13.5,
          vy: Math.sin(ang) * 13.5,
          radius: 18,
          damage: Math.round(contactDmg * 0.9),
          lifeTicks: 120,
          tint: '#e08b53',
        });
      }
      emitEvent(state, 'slash', boss.x, boss.y - boss.h * 0.5, 0, 'thorn_volley');
    } else {
      boss.vy += PHYSICS.GRV;
      if (boss.y >= boss.arenaFloorY - 2) {
        boss.aiPattern = 'recover';
        boss.aiPhaseTick = 0;
        boss.attackCooldown = 30;
      }
    }
  }
}

// ============================================================================
// GENERIC FALLBACK AI FOR BOSSES 2–13 (Boss Rush ready in Wave 1; Wave 2 upgrades)
// ============================================================================

function stepGenericBoss(state: SimState, boss: BossState): void {
  const player = state.player;
  const enraged = boss.phase >= 2;
  const dmg = bossContactDamage(state.difficulty);

  if (boss.aiPattern === 'intro' || boss.aiPattern === 'phase_roar') {
    boss.vx *= 0.85;
    boss.vy += PHYSICS.GRV;
    boss.facing = player.x >= boss.x ? 1 : -1;
    if (boss.aiPhaseTick >= 36) {
      boss.aiPattern = 'recover';
      boss.aiPhaseTick = 0;
      boss.attackCooldown = enraged ? 20 : 32;
    }
    return;
  }

  if (boss.aiPattern === 'recover') {
    boss.vy += PHYSICS.GRV;
    boss.facing = player.x >= boss.x ? 1 : -1;
    boss.vx += (boss.facing * (enraged ? 3.5 : 2.4) - boss.vx) * 0.14;
    if (boss.attackCooldown > 0) {
      boss.attackCooldown--;
      return;
    }
    const choices = ['charge', 'slam', 'volley'];
    boss.aiPattern = choices[nextRandomInt(state, 0, choices.length - 1)];
    boss.aiPhaseTick = 0;
    boss.telegraphTicks = enraged ? 24 : 32;
    return;
  }

  if (boss.aiPattern === 'charge') {
    boss.vy += PHYSICS.GRV;
    const windup = enraged ? 24 : 32;
    if (boss.aiPhaseTick < windup) {
      boss.vx *= 0.8;
      boss.facing = player.x >= boss.x ? 1 : -1;
    } else if (boss.aiPhaseTick === windup) {
      boss.vx = boss.facing * (enraged ? 22 : 18.5);
      emitEvent(state, 'slash', boss.x, boss.y - boss.h * 0.5, 0, boss.id);
    } else if (boss.aiPhaseTick < windup + 28) {
      boss.vx *= 0.97;
    } else {
      boss.aiPattern = 'recover';
      boss.aiPhaseTick = 0;
      boss.attackCooldown = enraged ? 24 : 40;
    }
    return;
  }

  if (boss.aiPattern === 'slam') {
    const windup = enraged ? 22 : 28;
    if (boss.aiPhaseTick < windup) {
      boss.vx *= 0.8;
      boss.vy += PHYSICS.GRV;
    } else if (boss.aiPhaseTick === windup) {
      boss.vx = Math.max(-680, Math.min(680, player.x - boss.x)) / 42;
      boss.vy = -24;
    } else {
      boss.vy += PHYSICS.GRV * 1.15;
      if (boss.y >= boss.arenaFloorY - 4 && boss.vy > 0 && boss.aiPhaseTick > windup + 8) {
        boss.y = boss.arenaFloorY;
        boss.vy = 0;
        boss.vx = 0;
        emitEvent(state, 'slam_impact', boss.x, boss.y, 0, boss.id);
        for (const dir of [-1, 1] as const) {
          state.projectiles.push({
            id: state.nextEntityId++,
            fromPlayer: false,
            kind: 'shockwave',
            x: boss.x + dir * 48,
            y: boss.arenaFloorY - 28,
            vx: dir * (enraged ? 14 : 11),
            vy: 0,
            radius: 28,
            damage: dmg,
            lifeTicks: 100,
            tint: '#f2b866',
          });
        }
        boss.aiPattern = 'recover';
        boss.aiPhaseTick = 0;
        boss.attackCooldown = enraged ? 26 : 42;
      }
    }
    return;
  }

  // Volley pattern
  boss.vy += PHYSICS.GRV;
  const windup = enraged ? 24 : 30;
  if (boss.aiPhaseTick < windup) {
    boss.vx *= 0.8;
    boss.facing = player.x >= boss.x ? 1 : -1;
  } else if (boss.aiPhaseTick === windup) {
    const count = boss.phase >= 3 ? 7 : enraged ? 5 : 3;
    const baseAngle = Math.atan2(
      player.y - 70 - (boss.y - boss.h * 0.5),
      player.x - boss.x,
    );
    for (let i = 0; i < count; i++) {
      const offset = (i - (count - 1) / 2) * 0.22;
      const ang = baseAngle + offset;
      state.projectiles.push({
        id: state.nextEntityId++,
        fromPlayer: false,
        kind: 'orb',
        x: boss.x + boss.facing * 40,
        y: boss.y - boss.h * 0.55,
        vx: Math.cos(ang) * (enraged ? 13 : 10.5),
        vy: Math.sin(ang) * (enraged ? 13 : 10.5),
        radius: 20,
        damage: Math.round(dmg * 0.9),
        lifeTicks: 130,
        tint: '#ff8a6b',
      });
    }
    boss.aiPattern = 'recover';
    boss.aiPhaseTick = 0;
    boss.attackCooldown = enraged ? 28 : 44;
  }
}
