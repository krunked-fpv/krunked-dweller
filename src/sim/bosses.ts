import {
  PHYSICS,
  TILE,
  type BossDef,
  type BossId,
  type BossState,
  type ProjectileState,
  type RoomDef,
  type SimState,
} from '../contracts/index.ts';
import { getBossDef, getBossHp } from '../data/bosses.ts';
import { getRoom } from '../data/world.ts';
import { checkAabbOverlap, moveEntitySwept } from './collision.ts';
import { damagePlayer } from './combat.ts';
import { onBossDefeatedInMode } from './modes.ts';
import { emitEvent } from './physics.ts';
import { nextRandomInt, nextRandomRange } from './prng.ts';

type BossSubEntity = BossState['subEntities'][number];

function clamp(v: number, lo: number, hi: number): number {
  if (!Number.isFinite(v)) return lo;
  return Math.max(lo, Math.min(hi, v));
}

function safeAngle(dy: number, dx: number, fallback = 0): number {
  if (!Number.isFinite(dx) || !Number.isFinite(dy) || (dx === 0 && dy === 0)) {
    return fallback;
  }
  return Math.atan2(dy, dx);
}

function cdScale(difficulty: SimState['difficulty']): number {
  if (difficulty === 'EASY') return 1.22;
  if (difficulty === 'HARD') return 0.78;
  return 1.0;
}

function projSpeedScale(difficulty: SimState['difficulty']): number {
  if (difficulty === 'EASY') return 0.88;
  if (difficulty === 'HARD') return 1.14;
  return 1.0;
}

function scaledCd(state: SimState, baseTicks: number, extraMult = 1.0): number {
  return Math.max(8, Math.round(baseTicks * cdScale(state.difficulty) * extraMult));
}

function scaledSpeed(state: SimState, baseSpeed: number, extraMult = 1.0): number {
  return baseSpeed * projSpeedScale(state.difficulty) * extraMult;
}

function bossContactDamage(difficulty: SimState['difficulty']): number {
  if (difficulty === 'EASY') return 12;
  if (difficulty === 'HARD') return 20;
  return 16;
}

function isAirborneBoss(id: BossId): boolean {
  return (
    id === 'brood_swarm' ||
    id === 'abyssal_maw' ||
    id === 'moonchorus' ||
    id === 'nest_collective' ||
    id === 'sevenfold_shrine' ||
    id === 'briar_empress'
  );
}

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

  let leftLimitCol = 1;
  for (let c = 1; c < midCol; c++) {
    if (room.tiles[(floorRow - 1) * room.cols + c] === TILE.BOSS_GATE) {
      leftLimitCol = c + 1;
      break;
    }
  }

  let rightLimitCol = room.cols - 2;
  for (let c = room.cols - 2; c > midCol; c--) {
    if (room.tiles[(floorRow - 1) * room.cols + c] === TILE.BOSS_GATE) {
      rightLimitCol = c - 1;
      break;
    }
  }

  const minX = Math.round((leftLimitCol + 1.1) * T);
  const maxX = Math.round((rightLimitCol - 0.5) * T);

  return {
    arenaMinX: Math.min(minX, maxX - T * 2),
    arenaMaxX: Math.max(maxX, minX + T * 2),
    arenaFloorY: floorRow * T,
  };
}

function getArenaCeilingY(room: RoomDef, boss: BossState): number {
  const T = PHYSICS.TILE_SIZE;
  return Math.max(T * 1.4, boss.arenaFloorY - Math.min(room.rows - 3, 7) * T + boss.h);
}

function resolveBossPhase(boss: BossState, def: BossDef): 1 | 2 | 3 {
  const thresholds =
    def.phaseThresholds.length > 0
      ? def.phaseThresholds
      : [Math.round(def.baseHp * 0.5)];
  const hpRatioToNormal = boss.maxHp > 0 ? def.baseHp / boss.maxHp : 1;
  const effectiveNormalHp = boss.hp * hpRatioToNormal;

  if (thresholds.length >= 2 && effectiveNormalHp <= thresholds[1]) {
    return 3;
  }
  if (thresholds.length >= 1 && effectiveNormalHp <= thresholds[0]) {
    return 2;
  }
  return 1;
}

function getEffectiveNormalHp(boss: BossState, def: BossDef): number {
  const hpRatioToNormal = boss.maxHp > 0 ? def.baseHp / boss.maxHp : 1;
  return boss.hp * hpRatioToNormal;
}

function enterRecover(state: SimState, boss: BossState, prevPattern: string, baseCd: number, extraMult = 1.0): void {
  boss.aiPattern = `recover:${prevPattern}`;
  boss.aiPhaseTick = 0;
  boss.attackCooldown = scaledCd(state, baseCd, extraMult);
}

function getRecoverPrev(pattern: string): string {
  return pattern.startsWith('recover:') ? pattern.slice(8) : '';
}

function pickNextPattern(state: SimState, pool: readonly string[], prev: string): string {
  if (prev === 'phase_roar' && pool.length > 0) {
    return pool[pool.length - 1];
  }
  const filtered = pool.filter((p) => p !== prev);
  const src = filtered.length > 0 ? filtered : pool;
  return src[nextRandomInt(state, 0, src.length - 1)] ?? pool[0];
}

function spawnBossProjectile(
  state: SimState,
  opts: {
    kind: ProjectileState['kind'];
    x: number;
    y: number;
    vx: number;
    vy: number;
    radius: number;
    damage: number;
    lifeTicks: number;
    tint: string;
    pierce?: boolean;
    scaleSpeed?: boolean;
  },
): void {
  const mult = opts.scaleSpeed === false ? 1.0 : projSpeedScale(state.difficulty);
  const vx = Number.isFinite(opts.vx * mult) ? opts.vx * mult : 0;
  const vy = Number.isFinite(opts.vy * mult) ? opts.vy * mult : 0;
  if (!Number.isFinite(opts.x) || !Number.isFinite(opts.y)) return;

  state.projectiles.push({
    id: state.nextEntityId++,
    fromPlayer: false,
    kind: opts.kind,
    x: opts.x,
    y: opts.y,
    vx,
    vy,
    radius: opts.radius,
    damage: Math.max(1, Math.round(opts.damage)),
    lifeTicks: Math.max(10, Math.round(opts.lifeTicks)),
    pierce: opts.pierce,
    tint: opts.tint,
  });
}

function createInitialSubEntities(boss: BossState): BossSubEntity[] {
  if (boss.id === 'sevenfold_shrine') {
    const bells: BossSubEntity[] = [];
    for (let i = 0; i < 7; i++) {
      const ang = (i / 7) * Math.PI * 2;
      bells.push({
        x: boss.x + Math.cos(ang) * 165,
        y: boss.y - boss.h * 0.55 + Math.sin(ang) * 165,
        vx: 0,
        vy: 0,
        hp: 100,
        kind: 'spirit_bell',
        angle: ang,
      });
    }
    return bells;
  }

  if (boss.id === 'moonchorus') {
    return [
      {
        x: boss.x - 160,
        y: boss.y - boss.h * 0.65,
        vx: 0,
        vy: 0,
        hp: 100,
        kind: 'mask',
        angle: 0,
      },
      {
        x: boss.x + 160,
        y: boss.y - boss.h * 0.65,
        vx: 0,
        vy: 0,
        hp: 100,
        kind: 'mask',
        angle: Math.PI,
      },
    ];
  }

  if (boss.id === 'briar_empress') {
    return [
      {
        x: boss.x - 190,
        y: boss.y - 120,
        vx: 0,
        vy: 0,
        hp: 100,
        kind: 'empress_hand',
        angle: -1,
      },
      {
        x: boss.x + 190,
        y: boss.y - 120,
        vx: 0,
        vy: 0,
        hp: 100,
        kind: 'empress_hand',
        angle: 1,
      },
    ];
  }

  return [];
}

function createBossState(state: SimState, room: RoomDef, bossId: BossId, active: boolean): BossState {
  const def = getBossDef(bossId);
  const maxHp = getBossHp(bossId, state.difficulty);
  const { arenaMinX, arenaMaxX, arenaFloorY } = computeArenaBounds(room);
  const startY = isAirborneBoss(bossId) ? arenaFloorY - 160 : arenaFloorY;

  const boss: BossState = {
    id: bossId,
    active,
    defeated: false,
    x: Math.round(clamp(arenaMaxX - PHYSICS.TILE_SIZE * 1.35, arenaMinX + 120, arenaMaxX - 120)),
    y: startY,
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
    attackCooldown: scaledCd(state, 28),
    hitFlashTicks: 0,
    invulnTicks: 0,
    arenaMinX,
    arenaMaxX,
    arenaFloorY,
    subEntities: [],
  };

  boss.subEntities = createInitialSubEntities(boss);
  return boss;
}

function getPhaseRoarToast(boss: BossState, def: BossDef): string {
  switch (boss.id) {
    case 'briar_warden':
      return 'The Briar Warden unleashes the Moonlit Thorns!';
    case 'brood_swarm':
      return 'The Brood Swarm erupts in a Hyper-Swarm frenzy!';
    case 'sluice_matron':
      return 'The Sluice Matron floods the culvert with a Rising Tide!';
    case 'abyssal_maw':
      return 'The Abyssal Maw surges from the dark depths!';
    case 'hilda_hollow':
      return 'Hilda tolls the Ashen Bell — Twin Flame Pillars awaken!';
    case 'autumn_sovereign':
      return 'The Autumn Sovereign summons the Harvest Gale!';
    case 'moonchorus':
      return 'The Moonchorus harmonizes in Triple-Beam Crescendo!';
    case 'nest_collective':
      return 'The Nest Collective overcharges with Mire Lightning!';
    case 'looking_glass_weaver':
      return 'The Looking-Glass Weaver shatters the Mirrors!';
    case 'sevenfold_shrine':
      return 'The Sevenfold Shrine rings all Seven Spirit Bells!';
    case 'barrow_keeper':
      return 'The Barrow Keeper uncages the Lantern Wraiths!';
    case 'tin_effigy':
      return 'The Tin Effigy overclocks its Clockwork Gears!';
    case 'briar_empress':
      return boss.phase >= 3
        ? 'The Briar Empress unleashes the Thorn-Crown Finale!'
        : 'The Briar Empress unveils her Golden Spire Light!';
    default:
      return `${def.name} enters Phase ${boss.phase}!`;
  }
}

function getSubEntityHalfSize(kind: string): { hw: number; hh: number } {
  switch (kind) {
    case 'empress_hand':
      return { hw: 46, hh: 38 };
    case 'mirror_clone':
      return { hw: 34, hh: 52 };
    case 'spirit_bell':
    case 'mask':
    case 'saw':
      return { hw: 26, hh: 26 };
    case 'mine':
    case 'node':
    case 'wasp':
    case 'wisp':
    case 'leaf':
    case 'leaf_blade':
    default:
      return { hw: 22, hh: 22 };
  }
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
    state.boss.attackCooldown = scaledCd(state, 26);
    if (state.boss.subEntities.length === 0) {
      state.boss.subEntities = createInitialSubEntities(state.boss);
    }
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

  // Defeat handling & immediate subEntity cleanup (covers direct defeat in combat.ts)
  if (boss.hp <= 0 || boss.defeated) {
    if (boss.subEntities.length > 0) {
      boss.subEntities = [];
    }
    if (!boss.defeated || boss.active) {
      boss.hp = 0;
      boss.defeated = true;
      boss.active = false;
      boss.vx = 0;
      boss.vy = 0;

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

  if (boss.hitFlashTicks > 0) boss.hitFlashTicks--;
  if (boss.invulnTicks > 0) boss.invulnTicks--;
  if (boss.telegraphTicks > 0) boss.telegraphTicks--;

  if (!boss.active) {
    boss.facing = state.player.x >= boss.x ? 1 : -1;
    return;
  }

  // Safeguard phase transition check (matches combat.ts thresholds)
  const targetPhase = resolveBossPhase(boss, def);
  if (targetPhase > boss.phase) {
    boss.phase = targetPhase;
    boss.aiPattern = 'phase_roar';
    boss.aiPhaseTick = 0;
    boss.telegraphTicks = 42;
    boss.invulnTicks = Math.max(boss.invulnTicks, 30);
    boss.vx = 0;
    boss.vy = 0;

    // Preserve persistent signature subEntities across phases; clear temporary ones
    if (
      boss.id !== 'sevenfold_shrine' &&
      boss.id !== 'moonchorus' &&
      boss.id !== 'briar_empress'
    ) {
      boss.subEntities = [];
    }

    state.screenShakeTicks = Math.max(state.screenShakeTicks, 24);
    state.screenShakeIntensity = Math.max(state.screenShakeIntensity, 12);
    state.toastText = getPhaseRoarToast(boss, def);
    state.toastTicks = 160;
    emitEvent(state, 'boss_phase', boss.x, boss.y - boss.h * 0.5, boss.phase, boss.id);
  }

  boss.aiPhaseTick++;
  const ceilY = getArenaCeilingY(room, boss);

  // Exhaustive bespoke dispatch across ALL 13 bosses
  switch (boss.id) {
    case 'briar_warden':
      stepBriarWarden(state, boss);
      break;
    case 'brood_swarm':
      stepBroodSwarm(state, boss, ceilY);
      break;
    case 'sluice_matron':
      stepSluiceMatron(state, boss);
      break;
    case 'abyssal_maw':
      stepAbyssalMaw(state, boss, ceilY);
      break;
    case 'hilda_hollow':
      stepHildaHollow(state, boss, ceilY);
      break;
    case 'autumn_sovereign':
      stepAutumnSovereign(state, boss);
      break;
    case 'moonchorus':
      stepMoonchorus(state, boss, ceilY);
      break;
    case 'nest_collective':
      stepNestCollective(state, boss, ceilY);
      break;
    case 'looking_glass_weaver':
      stepLookingGlassWeaver(state, boss, ceilY);
      break;
    case 'sevenfold_shrine':
      stepSevenfoldShrine(state, boss, ceilY);
      break;
    case 'barrow_keeper':
      stepBarrowKeeper(state, boss);
      break;
    case 'tin_effigy':
      stepTinEffigy(state, boss);
      break;
    case 'briar_empress':
      stepBriarEmpress(state, boss, def, ceilY);
      break;
    default: {
      const _exhaustive: never = boss.id;
      void _exhaustive;
    }
  }

  // Clamp velocities safely before swept motion
  boss.vx = clamp(boss.vx, -32, 32);
  boss.vy = clamp(boss.vy, -32, 34);

  const prevVx = boss.vx;
  const prevVy = boss.vy;
  const moveRes = moveEntitySwept(room, state, boss, boss.w * 0.5, boss.h, { ignoreOneWay: true });

  // Elastic ricochet support for Nest Collective
  if (boss.id === 'nest_collective' && boss.aiPattern === 'ricochet_bounce' && boss.aiPhaseTick > 28) {
    let bounced = false;
    if (moveRes.wallDir !== 0 || boss.x <= boss.arenaMinX + 4 || boss.x >= boss.arenaMaxX - 4) {
      boss.vx = -prevVx;
      bounced = true;
    }
    if (moveRes.hitCeiling || boss.y <= ceilY + 4 || moveRes.grounded || boss.y >= boss.arenaFloorY - 2) {
      boss.vy = -prevVy;
      bounced = true;
    }
    if (bounced) {
      const dmg = bossContactDamage(state.difficulty);
      state.screenShakeTicks = Math.max(state.screenShakeTicks, 8);
      state.screenShakeIntensity = Math.max(state.screenShakeIntensity, 6);
      emitEvent(state, 'slam_impact', boss.x, boss.y - boss.h * 0.5, 0, 'nest_ricochet');
      const baseAng = safeAngle(state.player.y - 70 - (boss.y - boss.h * 0.5), state.player.x - boss.x);
      for (const offset of [-0.35, 0.35]) {
        spawnBossProjectile(state, {
          kind: 'orb',
          x: boss.x,
          y: boss.y - boss.h * 0.5,
          vx: Math.cos(baseAng + offset) * 10.5,
          vy: Math.sin(baseAng + offset) * 10.5,
          radius: 16,
          damage: Math.round(dmg * 0.8),
          lifeTicks: 90,
          tint: '#b894ff',
        });
      }
    }
  }

  // Arena clamping
  if (boss.x < boss.arenaMinX) {
    boss.x = boss.arenaMinX;
    if (boss.vx < 0 && boss.aiPattern !== 'ricochet_bounce') boss.vx = 0;
  } else if (boss.x > boss.arenaMaxX) {
    boss.x = boss.arenaMaxX;
    if (boss.vx > 0 && boss.aiPattern !== 'ricochet_bounce') boss.vx = 0;
  }
  if (boss.y > boss.arenaFloorY) {
    boss.y = boss.arenaFloorY;
    if (boss.vy > 0 && boss.aiPattern !== 'ricochet_bounce') boss.vy = 0;
  } else if (boss.y < ceilY) {
    boss.y = ceilY;
    if (boss.vy < 0 && boss.aiPattern !== 'ricochet_bounce') boss.vy = 0;
  }

  // Clamp subEntities finite coordinates
  for (let i = boss.subEntities.length - 1; i >= 0; i--) {
    const sub = boss.subEntities[i];
    if (!Number.isFinite(sub.x) || !Number.isFinite(sub.y)) {
      boss.subEntities.splice(i, 1);
      continue;
    }
    sub.x = clamp(sub.x, boss.arenaMinX - 140, boss.arenaMaxX + 140);
    sub.y = clamp(sub.y, ceilY - boss.h, boss.arenaFloorY + 12);
  }

  // Contact damage: Boss body & active subEntities vs Cinder (blocked by slide/hurt invuln)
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

  for (let i = 0; i < boss.subEntities.length; i++) {
    const sub = boss.subEntities[i];
    const { hw, hh } = getSubEntityHalfSize(sub.kind);
    if (
      checkAabbOverlap(
        sub.x - hw,
        sub.y - hh,
        hw * 2,
        hh * 2,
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
// Scythe Dash Sweep, Orbiting Leaf-Blade Spin, Leaping Briar Shockwave, P2 Double-Sweep + Thorn Volley
// ============================================================================

function stepBriarWarden(state: SimState, boss: BossState): void {
  const player = state.player;
  const p2 = boss.phase >= 2;
  const dmg = bossContactDamage(state.difficulty);

  if (boss.aiPattern === 'intro' || boss.aiPattern === 'phase_roar') {
    boss.vx *= 0.82;
    boss.vy += PHYSICS.GRV;
    boss.facing = player.x >= boss.x ? 1 : -1;
    if (boss.aiPhaseTick >= 40) {
      enterRecover(state, boss, boss.aiPattern, p2 ? 16 : 26);
    }
    return;
  }

  if (boss.aiPattern.startsWith('recover')) {
    boss.vy += PHYSICS.GRV;
    boss.facing = player.x >= boss.x ? 1 : -1;
    boss.vx += (boss.facing * (p2 ? 3.5 : 2.3) - boss.vx) * 0.14;
    if (boss.attackCooldown > 0) {
      boss.attackCooldown--;
      return;
    }
    const pool = p2
      ? ['scythe_dash', 'leaf_spin', 'briar_slam', 'thorn_volley']
      : ['scythe_dash', 'leaf_spin', 'briar_slam'];
    boss.aiPattern = pickNextPattern(state, pool, getRecoverPrev(boss.aiPattern));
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
      boss.vx = boss.facing * scaledSpeed(state, p2 ? 23.5 : 20.5);
      emitEvent(state, 'slash', boss.x, boss.y - boss.h * 0.5, 0, 'briar_scythe');
    } else if (boss.aiPhaseTick < dash1End) {
      boss.vx *= 0.98;
      if (boss.aiPhaseTick === windupEnd + 10) {
        spawnBossProjectile(state, {
          kind: 'blade',
          x: boss.x + boss.facing * 50,
          y: boss.y - 78,
          vx: boss.facing * (p2 ? 15 : 12),
          vy: 0,
          radius: 26,
          damage: dmg,
          lifeTicks: 75,
          tint: '#c9e07c',
        });
      }
    } else if (p2 && boss.aiPhaseTick < dash1End + 20) {
      boss.vx *= 0.76;
      if (boss.aiPhaseTick === dash1End) {
        boss.facing = player.x >= boss.x ? 1 : -1;
        boss.telegraphTicks = 18;
      }
    } else if (p2 && boss.aiPhaseTick === dash1End + 20) {
      boss.vx = boss.facing * scaledSpeed(state, 24.5);
      emitEvent(state, 'slash', boss.x, boss.y - boss.h * 0.5, 0, 'briar_scythe_2');
    } else if (p2 && boss.aiPhaseTick < dash1End + 44) {
      boss.vx *= 0.98;
    } else {
      boss.vx *= 0.8;
      if (boss.aiPhaseTick >= (p2 ? dash1End + 56 : dash1End + 20)) {
        enterRecover(state, boss, 'scythe_dash', p2 ? 28 : 42);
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
      boss.facing = player.x >= boss.x ? 1 : -1;
      boss.vx += (boss.facing * (p2 ? 4.4 : 3.2) - boss.vx) * 0.12;
      const angularSpeed = p2 ? 0.13 : 0.1;
      for (const sub of boss.subEntities) {
        sub.angle += angularSpeed;
        sub.x = boss.x + Math.cos(sub.angle) * radius;
        sub.y = boss.y - boss.h * 0.55 + Math.sin(sub.angle) * radius;
      }
    } else {
      for (const sub of boss.subEntities) {
        const speed = p2 ? 13.5 : 11.0;
        spawnBossProjectile(state, {
          kind: 'blade',
          x: sub.x,
          y: sub.y,
          vx: Math.cos(sub.angle) * speed,
          vy: Math.sin(sub.angle) * speed,
          radius: 20,
          damage: dmg * 0.9,
          lifeTicks: 110,
          tint: '#94cf69',
        });
      }
      boss.subEntities = [];
      enterRecover(state, boss, 'leaf_spin', p2 ? 30 : 44);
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
      const dx = clamp(player.x - boss.x, -720, 720);
      boss.vx = dx / 44;
      boss.vy = -24.5;
      emitEvent(state, 'jump', boss.x, boss.y, 0, 'briar_leap');
    } else {
      boss.vy += PHYSICS.GRV * 1.15;
      if (boss.y >= boss.arenaFloorY - 4 && boss.vy > 0 && boss.aiPhaseTick > windupEnd + 8) {
        boss.y = boss.arenaFloorY;
        boss.vy = 0;
        boss.vx = 0;
        state.screenShakeTicks = Math.max(state.screenShakeTicks, 14);
        state.screenShakeIntensity = Math.max(state.screenShakeIntensity, 9);
        emitEvent(state, 'slam_impact', boss.x, boss.y, 0, 'briar_slam');

        const waveSpeed = p2 ? 14.5 : 11.5;
        for (const dir of [-1, 1] as const) {
          spawnBossProjectile(state, {
            kind: 'shockwave',
            x: boss.x + dir * 48,
            y: boss.arenaFloorY - 30,
            vx: dir * waveSpeed,
            vy: 0,
            radius: 30,
            damage: dmg,
            lifeTicks: 110,
            tint: '#e8c474',
          });
        }
        if (p2) {
          for (const vx of [-7.5, 7.5]) {
            spawnBossProjectile(state, {
              kind: 'thorn',
              x: boss.x,
              y: boss.y - 80,
              vx,
              vy: -12.5,
              radius: 18,
              damage: dmg * 0.85,
              lifeTicks: 100,
              tint: '#d97e54',
            });
          }
        }
        enterRecover(state, boss, 'briar_slam', p2 ? 28 : 42);
      }
    }
    return;
  }

  // thorn_volley (P2)
  const windupEnd = 26;
  if (boss.aiPhaseTick < windupEnd) {
    boss.facing = player.x >= boss.x ? 1 : -1;
    const hoverY = boss.arenaFloorY - 180;
    boss.vy = (hoverY - boss.y) * 0.14;
    boss.vx *= 0.85;
    if (boss.aiPhaseTick === 1) boss.telegraphTicks = windupEnd;
  } else if (boss.aiPhaseTick === windupEnd) {
    const baseAngle = safeAngle(player.y - 70 - (boss.y - boss.h * 0.55), player.x - boss.x);
    for (const offset of [-0.36, -0.18, 0, 0.18, 0.36]) {
      const ang = baseAngle + offset;
      spawnBossProjectile(state, {
        kind: 'thorn',
        x: boss.x + boss.facing * 42,
        y: boss.y - boss.h * 0.55,
        vx: Math.cos(ang) * 13.5,
        vy: Math.sin(ang) * 13.5,
        radius: 18,
        damage: dmg * 0.9,
        lifeTicks: 120,
        tint: '#e08b53',
      });
    }
    emitEvent(state, 'slash', boss.x, boss.y - boss.h * 0.5, 0, 'thorn_volley');
  } else {
    boss.vy += PHYSICS.GRV;
    if (boss.y >= boss.arenaFloorY - 2 || boss.aiPhaseTick > windupEnd + 75) {
      enterRecover(state, boss, 'thorn_volley', 30);
    }
  }
}

// ============================================================================
// BOSS #2: THE BROOD SWARM (340 HP, Phase 2 @ 170 HP)
// Hovering Hive Queen — Swoop Dive-Bomb, 6-Way Spore Ring, 4 Orbiting Wasp Drones, P2 Hyper-Swarm
// ============================================================================

function stepWaspDrones(state: SimState, boss: BossState, p2: boolean): void {
  const player = state.player;
  const cx = boss.x;
  const cy = boss.y - boss.h * 0.5;

  for (let i = boss.subEntities.length - 1; i >= 0; i--) {
    const sub = boss.subEntities[i];
    if (sub.kind !== 'wasp') continue;

    // hp > 20 -> orbiting & counting down to dart; hp <= 20 -> darting!
    if (sub.hp > 20) {
      sub.hp -= p2 ? 2 : 1;
      sub.angle += p2 ? 0.095 : 0.07;
      const orbitR = 115 + Math.sin(state.tick * 0.08 + i) * 18;
      const targetX = cx + Math.cos(sub.angle) * orbitR;
      const targetY = cy + Math.sin(sub.angle) * orbitR;
      sub.x += (targetX - sub.x) * 0.22;
      sub.y += (targetY - sub.y) * 0.22;
      if (sub.hp <= 20) {
        const ang = safeAngle(player.y - 72 - sub.y, player.x - sub.x);
        const sp = scaledSpeed(state, p2 ? 14.5 : 11.5);
        sub.vx = Math.cos(ang) * sp;
        sub.vy = Math.sin(ang) * sp;
        sub.angle = ang;
      }
    } else {
      sub.x += sub.vx;
      sub.y += sub.vy;
      sub.hp -= 1;
      if (
        sub.hp <= -42 ||
        sub.x <= boss.arenaMinX - 80 ||
        sub.x >= boss.arenaMaxX + 80 ||
        sub.y >= boss.arenaFloorY - 8
      ) {
        // Return wasp to orbit instead of vanishing immediately unless arena exited far
        sub.hp = 110 + i * 28;
        sub.vx = 0;
        sub.vy = 0;
      }
    }
  }
}

function stepBroodSwarm(state: SimState, boss: BossState, ceilY: number): void {
  const player = state.player;
  const p2 = boss.phase >= 2;
  const dmg = bossContactDamage(state.difficulty);
  const hoverY = clamp(boss.arenaFloorY - 270, ceilY + 60, boss.arenaFloorY - 140);

  stepWaspDrones(state, boss, p2);

  if (boss.aiPattern === 'intro' || boss.aiPattern === 'phase_roar') {
    boss.facing = player.x >= boss.x ? 1 : -1;
    boss.vx *= 0.85;
    boss.vy = (hoverY - boss.y) * 0.12;
    if (boss.aiPhaseTick >= 36) {
      enterRecover(state, boss, boss.aiPattern, p2 ? 16 : 24);
    }
    return;
  }

  if (boss.aiPattern.startsWith('recover')) {
    boss.facing = player.x >= boss.x ? 1 : -1;
    const bobY = hoverY + Math.sin(state.tick * 0.08) * 34;
    const desiredX = clamp(player.x - boss.facing * 260, boss.arenaMinX + 120, boss.arenaMaxX - 120);
    boss.vx += (clamp(desiredX - boss.x, -6, 6) - boss.vx) * 0.1;
    boss.vy += ((bobY - boss.y) * 0.12 - boss.vy) * 0.2;
    if (boss.attackCooldown > 0) {
      boss.attackCooldown--;
      return;
    }
    const needWasps = boss.subEntities.filter((s) => s.kind === 'wasp').length < 4;
    const pool = p2
      ? ['swoop_dive', 'spore_ring', ...(needWasps ? ['summon_wasps'] : []), 'hyper_swarm']
      : ['swoop_dive', 'spore_ring', ...(needWasps ? ['summon_wasps'] : ['swoop_dive'])];
    boss.aiPattern = pickNextPattern(state, pool, getRecoverPrev(boss.aiPattern));
    boss.aiPhaseTick = 0;
    boss.telegraphTicks = p2 ? 24 : 30;
    return;
  }

  if (boss.aiPattern === 'swoop_dive') {
    const windupEnd = p2 ? 24 : 30;
    const swoopEnd = windupEnd + 46;
    if (boss.aiPhaseTick < windupEnd) {
      boss.facing = player.x >= boss.x ? 1 : -1;
      boss.vx *= 0.82;
      boss.vy = (hoverY - 90 - boss.y) * 0.14;
      if (boss.aiPhaseTick === 1) boss.telegraphTicks = windupEnd;
    } else if (boss.aiPhaseTick === windupEnd) {
      boss.vx = boss.facing * scaledSpeed(state, p2 ? 21 : 17.5);
      boss.vy = 14.5;
      emitEvent(state, 'slash', boss.x, boss.y - boss.h * 0.5, 0, 'brood_swoop');
    } else if (boss.aiPhaseTick < swoopEnd) {
      const t = (boss.aiPhaseTick - windupEnd) / (swoopEnd - windupEnd);
      // U-shaped parabolic dive skimming floor at midpoint then climbing
      boss.vy = (t - 0.48) * -28;
      if (boss.y > boss.arenaFloorY - 22 && boss.vy > 0) {
        boss.vy = -8;
      }
    } else {
      boss.vx *= 0.82;
      boss.vy = (hoverY - boss.y) * 0.12;
      enterRecover(state, boss, 'swoop_dive', p2 ? 26 : 38);
    }
    return;
  }

  if (boss.aiPattern === 'spore_ring') {
    const windupEnd = p2 ? 24 : 30;
    const centerArenaX = (boss.arenaMinX + boss.arenaMaxX) * 0.5;
    if (boss.aiPhaseTick < windupEnd) {
      boss.vx = (centerArenaX - boss.x) * 0.08;
      boss.vy = (hoverY - boss.y) * 0.12;
      if (boss.aiPhaseTick === 1) boss.telegraphTicks = windupEnd;
    } else if (boss.aiPhaseTick === windupEnd || (p2 && boss.aiPhaseTick === windupEnd + 22)) {
      const isSecond = boss.aiPhaseTick > windupEnd;
      const count = p2 ? 8 : 6;
      const offset = isSecond ? Math.PI / count : 0;
      for (let i = 0; i < count; i++) {
        const ang = (i / count) * Math.PI * 2 + offset;
        spawnBossProjectile(state, {
          kind: 'orb',
          x: boss.x,
          y: boss.y - boss.h * 0.5,
          vx: Math.cos(ang) * (p2 ? 10.5 : 8.8),
          vy: Math.sin(ang) * (p2 ? 10.5 : 8.8),
          radius: 18,
          damage: dmg * 0.85,
          lifeTicks: 130,
          tint: '#9ee079',
        });
      }
      emitEvent(state, 'slash', boss.x, boss.y - boss.h * 0.5, 0, 'spore_ring');
    } else if (boss.aiPhaseTick >= (p2 ? windupEnd + 36 : windupEnd + 16)) {
      enterRecover(state, boss, 'spore_ring', p2 ? 28 : 42);
    } else {
      boss.vx *= 0.85;
      boss.vy *= 0.85;
    }
    return;
  }

  if (boss.aiPattern === 'summon_wasps') {
    const windupEnd = 28;
    boss.vx *= 0.82;
    boss.vy = (hoverY - boss.y) * 0.12;
    if (boss.aiPhaseTick === 1) boss.telegraphTicks = windupEnd;
    if (boss.aiPhaseTick === windupEnd) {
      boss.subEntities = [];
      for (let i = 0; i < 4; i++) {
        const ang = (i / 4) * Math.PI * 2;
        boss.subEntities.push({
          x: boss.x + Math.cos(ang) * 90,
          y: boss.y - boss.h * 0.5 + Math.sin(ang) * 90,
          vx: 0,
          vy: 0,
          hp: 75 + i * 32,
          kind: 'wasp',
          angle: ang,
        });
      }
      emitEvent(state, 'boss_phase', boss.x, boss.y - boss.h * 0.5, 0, 'summon_wasps');
      enterRecover(state, boss, 'summon_wasps', p2 ? 24 : 36);
    }
    return;
  }

  // hyper_swarm (P2 split barrage across upper arena)
  const windupEnd = 24;
  const sweepEnd = windupEnd + 64;
  if (boss.aiPhaseTick < windupEnd) {
    boss.facing = player.x >= boss.x ? 1 : -1;
    boss.vx *= 0.8;
    boss.vy = (hoverY - 80 - boss.y) * 0.14;
    if (boss.aiPhaseTick === 1) boss.telegraphTicks = windupEnd;
  } else if (boss.aiPhaseTick === windupEnd) {
    boss.vx = boss.facing * scaledSpeed(state, 15.5);
    boss.vy = 0;
    // Trigger wasps to dart sequentially
    let idx = 0;
    for (const sub of boss.subEntities) {
      if (sub.kind === 'wasp') {
        sub.hp = 22 + idx * 14;
        idx++;
      }
    }
  } else if (boss.aiPhaseTick < sweepEnd) {
    if (boss.x <= boss.arenaMinX + 40) boss.vx = Math.abs(boss.vx);
    if (boss.x >= boss.arenaMaxX - 40) boss.vx = -Math.abs(boss.vx);
    boss.vy = Math.sin(boss.aiPhaseTick * 0.25) * 3;
    if ((boss.aiPhaseTick - windupEnd) % 12 === 0) {
      for (const spread of [-3.5, 0, 3.5]) {
        spawnBossProjectile(state, {
          kind: 'thorn',
          x: boss.x,
          y: boss.y - 20,
          vx: spread,
          vy: 10.5,
          radius: 16,
          damage: dmg * 0.85,
          lifeTicks: 110,
          tint: '#b5f07d',
        });
      }
    }
  } else {
    boss.vx *= 0.8;
    enterRecover(state, boss, 'hyper_swarm', 32);
  }
}

// ============================================================================
// BOSS #3: THE SLUICE MATRON (1050 HP, Phase 2 @ 525 HP)
// Armored Culvert Leviathan — Acid Surge Floor Wave, Boulder Rain, Heavy Charge Slam, P2 Rising Tide
// ============================================================================

function stepSluiceMatron(state: SimState, boss: BossState): void {
  const player = state.player;
  const p2 = boss.phase >= 2;
  const dmg = bossContactDamage(state.difficulty);

  if (boss.aiPattern === 'intro' || boss.aiPattern === 'phase_roar') {
    boss.vx *= 0.8;
    boss.vy += PHYSICS.GRV;
    boss.facing = player.x >= boss.x ? 1 : -1;
    if (boss.aiPhaseTick >= 42) {
      enterRecover(state, boss, boss.aiPattern, p2 ? 20 : 30);
    }
    return;
  }

  if (boss.aiPattern.startsWith('recover')) {
    boss.vy += PHYSICS.GRV;
    boss.facing = player.x >= boss.x ? 1 : -1;
    boss.vx += (boss.facing * (p2 ? 2.6 : 1.7) - boss.vx) * 0.1;
    if (boss.attackCooldown > 0) {
      boss.attackCooldown--;
      return;
    }
    const pool = p2
      ? ['acid_surge', 'boulder_rain', 'heavy_charge', 'rising_tide']
      : ['acid_surge', 'boulder_rain', 'heavy_charge'];
    boss.aiPattern = pickNextPattern(state, pool, getRecoverPrev(boss.aiPattern));
    boss.aiPhaseTick = 0;
    boss.telegraphTicks = p2 ? 28 : 36;
    return;
  }

  if (boss.aiPattern === 'acid_surge') {
    boss.vy += PHYSICS.GRV;
    const windupEnd = p2 ? 28 : 34;
    if (boss.aiPhaseTick < windupEnd) {
      boss.vx *= 0.78;
      boss.facing = player.x >= boss.x ? 1 : -1;
      if (boss.aiPhaseTick === 1) boss.telegraphTicks = windupEnd;
    } else if (boss.aiPhaseTick === windupEnd) {
      state.screenShakeTicks = Math.max(state.screenShakeTicks, 14);
      state.screenShakeIntensity = Math.max(state.screenShakeIntensity, 9);
      emitEvent(state, 'water_splash', boss.x, boss.arenaFloorY, 0, 'acid_surge');
      spawnBossProjectile(state, {
        kind: 'shockwave',
        x: boss.x + boss.facing * 70,
        y: boss.arenaFloorY - 34,
        vx: boss.facing * (p2 ? 14 : 11.2),
        vy: 0,
        radius: 34,
        damage: dmg,
        lifeTicks: 130,
        tint: '#6ae88e',
      });
      for (let i = 0; i < (p2 ? 4 : 3); i++) {
        spawnBossProjectile(state, {
          kind: 'orb',
          x: boss.x + boss.facing * 50,
          y: boss.y - 95,
          vx: boss.facing * (7.5 + i * 2.4),
          vy: -3.2 + i * 1.4,
          radius: 18,
          damage: dmg * 0.85,
          lifeTicks: 115,
          tint: '#82f2a5',
        });
      }
      enterRecover(state, boss, 'acid_surge', p2 ? 30 : 44);
    }
    return;
  }

  if (boss.aiPattern === 'boulder_rain') {
    boss.vy += PHYSICS.GRV;
    const windupEnd = 30;
    const rainEnd = windupEnd + (p2 ? 64 : 52);
    boss.vx *= 0.8;
    if (boss.aiPhaseTick === 1) boss.telegraphTicks = windupEnd;
    if (boss.aiPhaseTick === windupEnd) {
      state.screenShakeTicks = Math.max(state.screenShakeTicks, 20);
      state.screenShakeIntensity = Math.max(state.screenShakeIntensity, 10);
      emitEvent(state, 'slam_impact', boss.x, boss.arenaFloorY, 0, 'culvert_quake');
    } else if (boss.aiPhaseTick > windupEnd && boss.aiPhaseTick <= rainEnd) {
      const interval = p2 ? 9 : 12;
      if ((boss.aiPhaseTick - windupEnd) % interval === 0) {
        const span = boss.arenaMaxX - boss.arenaMinX;
        const dropX = boss.arenaMinX + nextRandomRange(state, 40, Math.max(80, span - 40));
        spawnBossProjectile(state, {
          kind: 'orb',
          x: dropX,
          y: Math.max(PHYSICS.TILE_SIZE * 1.5, boss.arenaFloorY - 820),
          vx: nextRandomRange(state, -1.6, 1.6),
          vy: p2 ? 12.2 : 10.2,
          radius: 26,
          damage: dmg,
          lifeTicks: 130,
          tint: '#6e8480',
        });
      }
    } else if (boss.aiPhaseTick > rainEnd + 14) {
      enterRecover(state, boss, 'boulder_rain', p2 ? 30 : 46);
    }
    return;
  }

  if (boss.aiPattern === 'heavy_charge') {
    boss.vy += PHYSICS.GRV;
    const windupEnd = p2 ? 30 : 36;
    const chargeEnd = windupEnd + 40;
    if (boss.aiPhaseTick < windupEnd) {
      boss.vx *= 0.75;
      boss.facing = player.x >= boss.x ? 1 : -1;
      if (boss.aiPhaseTick === 1) boss.telegraphTicks = windupEnd;
    } else if (boss.aiPhaseTick === windupEnd) {
      boss.vx = boss.facing * scaledSpeed(state, p2 ? 20.5 : 17.5);
      emitEvent(state, 'slam_impact', boss.x, boss.arenaFloorY, 0, 'matron_charge');
    } else if (boss.aiPhaseTick < chargeEnd) {
      boss.vx *= 0.99;
      const hitWall =
        (boss.facing < 0 && boss.x <= boss.arenaMinX + 12) ||
        (boss.facing > 0 && boss.x >= boss.arenaMaxX - 12);
      if (hitWall || boss.aiPhaseTick === chargeEnd - 1) {
        boss.vx = 0;
        state.screenShakeTicks = Math.max(state.screenShakeTicks, 18);
        state.screenShakeIntensity = Math.max(state.screenShakeIntensity, 12);
        emitEvent(state, 'slam_impact', boss.x, boss.arenaFloorY, 0, 'matron_crash');
        for (const dir of [-1, 1] as const) {
          spawnBossProjectile(state, {
            kind: 'shockwave',
            x: boss.x + dir * 60,
            y: boss.arenaFloorY - 30,
            vx: dir * (p2 ? 13.5 : 10.8),
            vy: 0,
            radius: 32,
            damage: dmg,
            lifeTicks: 105,
            tint: '#82d4a8',
          });
        }
        enterRecover(state, boss, 'heavy_charge', p2 ? 32 : 48);
      }
    } else {
      enterRecover(state, boss, 'heavy_charge', p2 ? 32 : 48);
    }
    return;
  }

  // rising_tide (P2 double-wave + acid spray)
  boss.vy += PHYSICS.GRV;
  const windupEnd = 30;
  boss.vx *= 0.8;
  if (boss.aiPhaseTick === 1) boss.telegraphTicks = windupEnd;
  if (boss.aiPhaseTick === windupEnd || boss.aiPhaseTick === windupEnd + 28) {
    state.screenShakeTicks = Math.max(state.screenShakeTicks, 16);
    state.screenShakeIntensity = Math.max(state.screenShakeIntensity, 11);
    emitEvent(state, 'water_splash', boss.x, boss.arenaFloorY, 0, 'rising_tide');
    for (const dir of [-1, 1] as const) {
      spawnBossProjectile(state, {
        kind: 'shockwave',
        x: boss.x + dir * 64,
        y: boss.arenaFloorY - 36,
        vx: dir * 13.8,
        vy: 0,
        radius: 34,
        damage: dmg,
        lifeTicks: 120,
        tint: '#56e896',
      });
    }
    const baseAng = safeAngle(player.y - 70 - (boss.y - 120), player.x - boss.x);
    for (const off of [-0.28, 0, 0.28]) {
      spawnBossProjectile(state, {
        kind: 'orb',
        x: boss.x,
        y: boss.y - 120,
        vx: Math.cos(baseAng + off) * 11.5,
        vy: Math.sin(baseAng + off) * 11.5,
        radius: 19,
        damage: dmg * 0.9,
        lifeTicks: 115,
        tint: '#7ef7a5',
      });
    }
  } else if (boss.aiPhaseTick >= windupEnd + 46) {
    enterRecover(state, boss, 'rising_tide', 34);
  }
}

// ============================================================================
// BOSS #4: THE ABYSSAL MAW (370 HP, Phase 2 @ 280 HP)
// Aquatic Leviathan — Breach Lunge, Bubble Mine Field, Whirlpool Pull + Snap Bite, P2 Double-Breach + Water-Jet
// ============================================================================

function stepBubbleMines(state: SimState, boss: BossState, dmg: number): void {
  for (let i = boss.subEntities.length - 1; i >= 0; i--) {
    const sub = boss.subEntities[i];
    if (sub.kind !== 'mine') continue;
    sub.angle += 0.05;
    sub.x += Math.cos(sub.angle * 0.6) * 0.7;
    sub.y += Math.sin(sub.angle) * 0.85;
    sub.hp -= 1;
    if (sub.hp <= 0) {
      for (const [vx, vy] of [
        [8.5, 0],
        [-8.5, 0],
        [0, 8.5],
        [0, -8.5],
      ] as const) {
        spawnBossProjectile(state, {
          kind: 'orb',
          x: sub.x,
          y: sub.y,
          vx,
          vy,
          radius: 15,
          damage: dmg * 0.75,
          lifeTicks: 75,
          tint: '#5eead4',
        });
      }
      emitEvent(state, 'water_splash', sub.x, sub.y, 0, 'mine_pop');
      boss.subEntities.splice(i, 1);
    }
  }
}

function stepAbyssalMaw(state: SimState, boss: BossState, ceilY: number): void {
  const player = state.player;
  const p2 = boss.phase >= 2;
  const dmg = bossContactDamage(state.difficulty);
  const swimY = clamp(boss.arenaFloorY - 140, ceilY + 80, boss.arenaFloorY - 60);

  stepBubbleMines(state, boss, dmg);

  if (boss.aiPattern === 'intro' || boss.aiPattern === 'phase_roar') {
    boss.facing = player.x >= boss.x ? 1 : -1;
    boss.vx *= 0.85;
    boss.vy = (swimY - boss.y) * 0.12;
    if (boss.aiPhaseTick >= 36) {
      enterRecover(state, boss, boss.aiPattern, p2 ? 18 : 26);
    }
    return;
  }

  if (boss.aiPattern.startsWith('recover')) {
    boss.facing = player.x >= boss.x ? 1 : -1;
    const targetY = swimY + Math.sin(state.tick * 0.09) * 32;
    boss.vx += (boss.facing * (p2 ? 3.2 : 2.2) - boss.vx) * 0.1;
    boss.vy = (targetY - boss.y) * 0.12;
    if (boss.attackCooldown > 0) {
      boss.attackCooldown--;
      return;
    }
    const pool = p2
      ? ['breach_lunge', 'bubble_mines', 'whirlpool_snap', 'water_jet_volley']
      : ['breach_lunge', 'bubble_mines', 'whirlpool_snap'];
    boss.aiPattern = pickNextPattern(state, pool, getRecoverPrev(boss.aiPattern));
    boss.aiPhaseTick = 0;
    boss.telegraphTicks = p2 ? 24 : 30;
    return;
  }

  if (boss.aiPattern === 'breach_lunge') {
    const windupEnd = p2 ? 24 : 28;
    const lunge1End = windupEnd + 32;
    if (boss.aiPhaseTick < windupEnd) {
      boss.facing = player.x >= boss.x ? 1 : -1;
      boss.vx = -boss.facing * 2.5;
      const targetY = clamp(player.y - 20, ceilY + 60, boss.arenaFloorY);
      boss.vy = (targetY - boss.y) * 0.15;
      if (boss.aiPhaseTick === 1) boss.telegraphTicks = windupEnd;
    } else if (boss.aiPhaseTick === windupEnd) {
      boss.vx = boss.facing * scaledSpeed(state, p2 ? 25 : 22);
      boss.vy = 0;
      emitEvent(state, 'water_splash', boss.x, boss.y - 60, 0, 'maw_breach');
    } else if (boss.aiPhaseTick < lunge1End) {
      boss.vx *= 0.985;
      boss.vy *= 0.85;
    } else if (p2 && boss.aiPhaseTick < lunge1End + 18) {
      boss.vx *= 0.78;
      if (boss.aiPhaseTick === lunge1End) {
        boss.facing = player.x >= boss.x ? 1 : -1;
        boss.telegraphTicks = 18;
      }
      const targetY = clamp(player.y - 40, ceilY + 60, boss.arenaFloorY);
      boss.vy = (targetY - boss.y) * 0.18;
    } else if (p2 && boss.aiPhaseTick === lunge1End + 18) {
      boss.vx = boss.facing * scaledSpeed(state, 26);
      boss.vy = 0;
      emitEvent(state, 'water_splash', boss.x, boss.y - 60, 0, 'maw_breach_2');
    } else if (p2 && boss.aiPhaseTick < lunge1End + 46) {
      boss.vx *= 0.985;
    } else {
      boss.vx *= 0.8;
      enterRecover(state, boss, 'breach_lunge', p2 ? 28 : 40);
    }
    return;
  }

  if (boss.aiPattern === 'bubble_mines') {
    const windupEnd = 26;
    boss.vx *= 0.82;
    boss.vy = (swimY - 40 - boss.y) * 0.12;
    if (boss.aiPhaseTick === 1) boss.telegraphTicks = windupEnd;
    if (boss.aiPhaseTick === windupEnd) {
      // Keep max 6 mines active
      while (boss.subEntities.length >= 4) boss.subEntities.shift();
      const count = p2 ? 5 : 4;
      const span = boss.arenaMaxX - boss.arenaMinX;
      for (let i = 0; i < count; i++) {
        const mx = boss.arenaMinX + ((i + 0.5) / count) * span + nextRandomRange(state, -45, 45);
        const my = boss.arenaFloorY - nextRandomRange(state, 95, 290);
        boss.subEntities.push({
          x: clamp(mx, boss.arenaMinX + 60, boss.arenaMaxX - 60),
          y: clamp(my, ceilY + 40, boss.arenaFloorY - 70),
          vx: 0,
          vy: 0,
          hp: 210 + i * 25,
          kind: 'mine',
          angle: i * 1.1,
        });
      }
      emitEvent(state, 'water_splash', boss.x, boss.y - 80, 0, 'bubble_mines');
      enterRecover(state, boss, 'bubble_mines', p2 ? 26 : 38);
    }
    return;
  }

  if (boss.aiPattern === 'whirlpool_snap') {
    const pullEnd = 42;
    if (boss.aiPhaseTick < pullEnd) {
      boss.facing = player.x >= boss.x ? 1 : -1;
      boss.vx *= 0.8;
      boss.vy = (boss.arenaFloorY - 40 - boss.y) * 0.14;
      if (boss.aiPhaseTick === 1) boss.telegraphTicks = pullEnd;
      // Gentle escapable whirlpool pull toward Maw
      const dx = boss.x - player.x;
      if (Math.abs(dx) > 90 && Math.abs(dx) < 950 && player.slideInvulnTicks <= 0) {
        player.vx += Math.sign(dx) * (p2 ? 0.52 : 0.38);
      }
    } else if (boss.aiPhaseTick === pullEnd) {
      boss.vx = boss.facing * scaledSpeed(state, 18);
      spawnBossProjectile(state, {
        kind: 'blade',
        x: boss.x + boss.facing * 75,
        y: boss.y - 80,
        vx: boss.facing * 14.5,
        vy: 0,
        radius: 34,
        damage: dmg * 1.05,
        lifeTicks: 48,
        tint: '#7ee8f2',
      });
      emitEvent(state, 'slash', boss.x + boss.facing * 70, boss.y - 80, 0, 'maw_snap');
    } else if (boss.aiPhaseTick > pullEnd + 18) {
      enterRecover(state, boss, 'whirlpool_snap', p2 ? 28 : 42);
    } else {
      boss.vx *= 0.86;
    }
    return;
  }

  // water_jet_volley (P2)
  const windupEnd = 24;
  const volleyEnd = windupEnd + 44;
  boss.vx *= 0.82;
  boss.vy = (swimY - 50 - boss.y) * 0.12;
  if (boss.aiPhaseTick === 1) boss.telegraphTicks = windupEnd;
  if (boss.aiPhaseTick >= windupEnd && boss.aiPhaseTick <= volleyEnd && (boss.aiPhaseTick - windupEnd) % 8 === 0) {
    boss.facing = player.x >= boss.x ? 1 : -1;
    const idx = Math.floor((boss.aiPhaseTick - windupEnd) / 8);
    const baseAng = safeAngle(player.y - 70 - (boss.y - 90), player.x - boss.x);
    const ang = baseAng + (idx - 2.5) * 0.08;
    spawnBossProjectile(state, {
      kind: 'orb',
      x: boss.x + boss.facing * 60,
      y: boss.y - 90,
      vx: Math.cos(ang) * 15.5,
      vy: Math.sin(ang) * 15.5,
      radius: 20,
      damage: dmg * 0.9,
      lifeTicks: 115,
      tint: '#5eead4',
    });
    emitEvent(state, 'water_splash', boss.x, boss.y - 90, 0, 'water_jet');
  } else if (boss.aiPhaseTick > volleyEnd + 14) {
    enterRecover(state, boss, 'water_jet_volley', 30);
  }
}

// ============================================================================
// BOSS #5: HILDA THE HOLLOW (550 HP, Phase 2 @ 300 HP)
// Bellringer Witch — Blink Teleport, Bouncing Cauldron Orbs, Ladle Charge, Homing Wisps, P2 Flame Pillars
// ============================================================================

function stepHomingWisps(state: SimState, boss: BossState, p2: boolean): void {
  const player = state.player;
  const maxSp = scaledSpeed(state, p2 ? 7.2 : 5.8);
  for (let i = boss.subEntities.length - 1; i >= 0; i--) {
    const sub = boss.subEntities[i];
    if (sub.kind !== 'wisp') continue;
    sub.hp -= 1;
    if (sub.hp <= 0) {
      boss.subEntities.splice(i, 1);
      continue;
    }
    const dx = player.x - sub.x;
    const dy = player.y - 72 - sub.y;
    const dist = Math.hypot(dx, dy) || 1;
    const targetVx = (dx / dist) * maxSp;
    const targetVy = (dy / dist) * maxSp;
    sub.vx += (targetVx - sub.vx) * 0.055;
    sub.vy += (targetVy - sub.vy) * 0.055;
    sub.x += sub.vx;
    sub.y += sub.vy;
    sub.angle = safeAngle(sub.vy, sub.vx);
  }
}

function stepHildaHollow(state: SimState, boss: BossState, ceilY: number): void {
  const player = state.player;
  const p2 = boss.phase >= 2;
  const dmg = bossContactDamage(state.difficulty);

  stepHomingWisps(state, boss, p2);

  if (boss.aiPattern === 'intro' || boss.aiPattern === 'phase_roar') {
    boss.vx *= 0.8;
    boss.vy += PHYSICS.GRV;
    boss.facing = player.x >= boss.x ? 1 : -1;
    if (boss.aiPhaseTick >= 38) {
      enterRecover(state, boss, boss.aiPattern, p2 ? 16 : 26);
    }
    return;
  }

  if (boss.aiPattern.startsWith('recover')) {
    boss.vy += PHYSICS.GRV;
    boss.facing = player.x >= boss.x ? 1 : -1;
    boss.vx += (boss.facing * (p2 ? 3.0 : 2.0) - boss.vx) * 0.12;
    if (boss.attackCooldown > 0) {
      boss.attackCooldown--;
      return;
    }
    const pool = p2
      ? ['blink_orbs', 'ladle_charge', 'summon_wisps', 'flame_pillars']
      : ['blink_orbs', 'ladle_charge', 'summon_wisps'];
    boss.aiPattern = pickNextPattern(state, pool, getRecoverPrev(boss.aiPattern));
    boss.aiPhaseTick = 0;
    boss.telegraphTicks = p2 ? 22 : 28;
    return;
  }

  if (boss.aiPattern === 'blink_orbs') {
    boss.vy += PHYSICS.GRV;
    const blinkTick = 20;
    const castTick = 36;
    if (boss.aiPhaseTick < blinkTick) {
      boss.vx *= 0.75;
      if (boss.aiPhaseTick === 1) boss.telegraphTicks = blinkTick;
    } else if (boss.aiPhaseTick === blinkTick) {
      // Blink to opposite arena side from Cinder
      const mid = (boss.arenaMinX + boss.arenaMaxX) * 0.5;
      const targetX = player.x < mid ? boss.arenaMaxX - 140 : boss.arenaMinX + 140;
      boss.x = clamp(targetX, boss.arenaMinX + 80, boss.arenaMaxX - 80);
      boss.y = boss.arenaFloorY;
      boss.vx = 0;
      boss.vy = 0;
      boss.facing = player.x >= boss.x ? 1 : -1;
      boss.telegraphTicks = 16;
      emitEvent(state, 'trinket_proc', boss.x, boss.y - 90, 0, 'hilda_blink');
    } else if (boss.aiPhaseTick === castTick) {
      const count = p2 ? 4 : 3;
      for (let i = 0; i < count; i++) {
        const speed = 9.5 + i * 2.2;
        const arcVy = -4.5 + (i % 2) * 5.2;
        spawnBossProjectile(state, {
          kind: 'orb',
          x: boss.x + boss.facing * 44,
          y: boss.y - 105,
          vx: boss.facing * speed,
          vy: arcVy,
          radius: 22,
          damage: dmg * 0.9,
          lifeTicks: 120,
          tint: '#f0874f',
        });
      }
      emitEvent(state, 'slash', boss.x, boss.y - 90, 0, 'cauldron_orbs');
    } else if (boss.aiPhaseTick > castTick + 18) {
      enterRecover(state, boss, 'blink_orbs', p2 ? 26 : 38);
    }
    return;
  }

  if (boss.aiPattern === 'ladle_charge') {
    boss.vy += PHYSICS.GRV;
    const windupEnd = p2 ? 24 : 30;
    const dashEnd = windupEnd + 30;
    if (boss.aiPhaseTick < windupEnd) {
      boss.vx *= 0.8;
      boss.facing = player.x >= boss.x ? 1 : -1;
      if (boss.aiPhaseTick === 1) boss.telegraphTicks = windupEnd;
    } else if (boss.aiPhaseTick === windupEnd) {
      boss.vx = boss.facing * scaledSpeed(state, p2 ? 23 : 19.5);
      emitEvent(state, 'slash', boss.x, boss.y - 90, 0, 'ladle_sweep');
      spawnBossProjectile(state, {
        kind: 'blade',
        x: boss.x + boss.facing * 56,
        y: boss.y - 84,
        vx: boss.facing * 14,
        vy: 0,
        radius: 26,
        damage: dmg,
        lifeTicks: 85,
        tint: '#ff9d52',
      });
    } else if (boss.aiPhaseTick < dashEnd) {
      boss.vx *= 0.97;
    } else {
      boss.vx *= 0.78;
      enterRecover(state, boss, 'ladle_charge', p2 ? 26 : 40);
    }
    return;
  }

  if (boss.aiPattern === 'summon_wisps') {
    boss.vy += PHYSICS.GRV;
    const windupEnd = 28;
    boss.vx *= 0.8;
    if (boss.aiPhaseTick === 1) boss.telegraphTicks = windupEnd;
    if (boss.aiPhaseTick === windupEnd) {
      while (boss.subEntities.length >= 2) boss.subEntities.shift();
      const count = p2 ? 3 : 2;
      for (let i = 0; i < count; i++) {
        const ang = -Math.PI * 0.25 - i * 0.55;
        boss.subEntities.push({
          x: boss.x + Math.cos(ang) * 90,
          y: boss.y - 140 + Math.sin(ang) * 60,
          vx: Math.cos(ang) * 4,
          vy: Math.sin(ang) * 4,
          hp: p2 ? 220 : 190,
          kind: 'wisp',
          angle: ang,
        });
      }
      emitEvent(state, 'boss_phase', boss.x, boss.y - 120, 0, 'summon_wisps');
      enterRecover(state, boss, 'summon_wisps', p2 ? 28 : 42);
    }
    return;
  }

  // flame_pillars (P2 Twin Flame Pillar Crossfire)
  const windupEnd = 34;
  if (boss.aiPhaseTick === 1) {
    boss.x = (boss.arenaMinX + boss.arenaMaxX) * 0.5;
    boss.y = clamp(boss.arenaFloorY - 220, ceilY + 60, boss.arenaFloorY - 120);
    boss.vx = 0;
    boss.vy = 0;
    boss.telegraphTicks = windupEnd;
    emitEvent(state, 'trinket_proc', boss.x, boss.y - 90, 0, 'hilda_blink');
  } else if (boss.aiPhaseTick < windupEnd) {
    boss.vx = 0;
    boss.vy = Math.sin(boss.aiPhaseTick * 0.25) * 1.5;
  } else if (boss.aiPhaseTick === windupEnd || boss.aiPhaseTick === windupEnd + 20) {
    const spread = boss.aiPhaseTick === windupEnd ? 0.42 : 0.78;
    for (const dir of [-1, 1] as const) {
      const ang = Math.PI * 0.5 + dir * spread;
      spawnBossProjectile(state, {
        kind: 'lightbeam',
        x: boss.x + dir * 48,
        y: boss.y - 60,
        vx: Math.cos(ang) * 16.5,
        vy: Math.sin(ang) * 16.5,
        radius: 26,
        damage: dmg * 1.05,
        lifeTicks: 90,
        pierce: true,
        tint: '#ff8a3d',
      });
    }
    emitEvent(state, 'slam_impact', boss.x, boss.y, 0, 'flame_pillars');
  } else if (boss.aiPhaseTick > windupEnd + 34) {
    boss.vy += PHYSICS.GRV;
    if (boss.y >= boss.arenaFloorY - 4 || boss.aiPhaseTick > windupEnd + 90) {
      enterRecover(state, boss, 'flame_pillars', 32);
    }
  }
}

// ============================================================================
// BOSS #6: THE AUTUMN SOVEREIGN (580 HP, Phase 2 @ 290 HP)
// Crowned Stag-King — Gale Gust + Acorn Rain, Antler Leap, Orbiting Leaf Cyclone, P2 Triple-Antler Dash
// ============================================================================

function stepAutumnSovereign(state: SimState, boss: BossState): void {
  const player = state.player;
  const p2 = boss.phase >= 2;
  const dmg = bossContactDamage(state.difficulty);

  if (boss.aiPattern === 'intro' || boss.aiPattern === 'phase_roar') {
    boss.vx *= 0.82;
    boss.vy += PHYSICS.GRV;
    boss.facing = player.x >= boss.x ? 1 : -1;
    if (boss.aiPhaseTick >= 38) {
      enterRecover(state, boss, boss.aiPattern, p2 ? 16 : 26);
    }
    return;
  }

  if (boss.aiPattern.startsWith('recover')) {
    boss.vy += PHYSICS.GRV;
    boss.facing = player.x >= boss.x ? 1 : -1;
    boss.vx += (boss.facing * (p2 ? 3.8 : 2.6) - boss.vx) * 0.14;
    if (boss.attackCooldown > 0) {
      boss.attackCooldown--;
      return;
    }
    const pool = p2
      ? ['gale_acorns', 'antler_leap', 'leaf_cyclone', 'triple_antler_dash']
      : ['gale_acorns', 'antler_leap', 'leaf_cyclone'];
    boss.aiPattern = pickNextPattern(state, pool, getRecoverPrev(boss.aiPattern));
    boss.aiPhaseTick = 0;
    boss.telegraphTicks = p2 ? 22 : 30;
    return;
  }

  if (boss.aiPattern === 'gale_acorns') {
    boss.vy += PHYSICS.GRV;
    const windupEnd = 26;
    const stormEnd = windupEnd + (p2 ? 68 : 56);
    boss.vx *= 0.8;
    if (boss.aiPhaseTick === 1) {
      boss.facing = player.x >= boss.x ? 1 : -1;
      boss.telegraphTicks = windupEnd;
    } else if (boss.aiPhaseTick >= windupEnd && boss.aiPhaseTick < stormEnd) {
      // Gale gust wind-push away from Stag-King (escapable via run/slide)
      if (player.slideInvulnTicks <= 0) {
        player.vx += boss.facing * (p2 ? 0.5 : 0.36);
      }
      if ((boss.aiPhaseTick - windupEnd) % (p2 ? 8 : 11) === 0) {
        const span = boss.arenaMaxX - boss.arenaMinX;
        const ax = boss.arenaMinX + nextRandomRange(state, 50, Math.max(100, span - 50));
        spawnBossProjectile(state, {
          kind: 'thorn',
          x: ax,
          y: Math.max(PHYSICS.TILE_SIZE * 1.4, boss.arenaFloorY - 780),
          vx: boss.facing * 2.8,
          vy: p2 ? 12.2 : 10.0,
          radius: 18,
          damage: dmg * 0.85,
          lifeTicks: 120,
          tint: '#f2a849',
        });
      }
    } else if (boss.aiPhaseTick >= stormEnd + 12) {
      enterRecover(state, boss, 'gale_acorns', p2 ? 28 : 42);
    }
    return;
  }

  if (boss.aiPattern === 'antler_leap') {
    const windupEnd = p2 ? 22 : 28;
    if (boss.aiPhaseTick < windupEnd) {
      boss.vx *= 0.8;
      boss.vy += PHYSICS.GRV;
      boss.facing = player.x >= boss.x ? 1 : -1;
      if (boss.aiPhaseTick === 1) boss.telegraphTicks = windupEnd;
    } else if (boss.aiPhaseTick === windupEnd) {
      boss.vx = clamp(player.x - boss.x, -760, 760) / 40;
      boss.vy = -25.5;
      emitEvent(state, 'jump', boss.x, boss.y, 0, 'antler_leap');
    } else {
      boss.vy += PHYSICS.GRV * 1.15;
      if (boss.y >= boss.arenaFloorY - 4 && boss.vy > 0 && boss.aiPhaseTick > windupEnd + 8) {
        boss.y = boss.arenaFloorY;
        boss.vx = 0;
        boss.vy = 0;
        state.screenShakeTicks = Math.max(state.screenShakeTicks, 14);
        state.screenShakeIntensity = Math.max(state.screenShakeIntensity, 9);
        emitEvent(state, 'slam_impact', boss.x, boss.y, 0, 'antler_slam');
        for (const dir of [-1, 1] as const) {
          spawnBossProjectile(state, {
            kind: 'shockwave',
            x: boss.x + dir * 56,
            y: boss.arenaFloorY - 30,
            vx: dir * (p2 ? 15 : 12),
            vy: 0,
            radius: 30,
            damage: dmg,
            lifeTicks: 110,
            tint: '#ffbc57',
          });
        }
        enterRecover(state, boss, 'antler_leap', p2 ? 26 : 40);
      }
    }
    return;
  }

  if (boss.aiPattern === 'leaf_cyclone') {
    boss.vy += PHYSICS.GRV;
    const windupEnd = 24;
    const spinEnd = windupEnd + (p2 ? 76 : 86);
    const count = p2 ? 8 : 6;
    if (boss.aiPhaseTick < windupEnd) {
      boss.vx *= 0.8;
      if (boss.aiPhaseTick === 1) boss.telegraphTicks = windupEnd;
    } else if (boss.aiPhaseTick === windupEnd) {
      boss.subEntities = [];
      for (let i = 0; i < count; i++) {
        const ang = (i / count) * Math.PI * 2;
        boss.subEntities.push({
          x: boss.x + Math.cos(ang) * 70,
          y: boss.y - boss.h * 0.55 + Math.sin(ang) * 70,
          vx: 0,
          vy: 0,
          hp: 1,
          kind: 'leaf',
          angle: ang,
        });
      }
      emitEvent(state, 'slash', boss.x, boss.y - 100, 0, 'leaf_cyclone');
    } else if (boss.aiPhaseTick < spinEnd) {
      const prog = (boss.aiPhaseTick - windupEnd) / (spinEnd - windupEnd);
      const rad = 95 + Math.sin(prog * Math.PI) * 165;
      boss.facing = player.x >= boss.x ? 1 : -1;
      boss.vx += (boss.facing * (p2 ? 4.8 : 3.4) - boss.vx) * 0.12;
      for (const sub of boss.subEntities) {
        sub.angle += p2 ? 0.15 : 0.11;
        sub.x = boss.x + Math.cos(sub.angle) * rad;
        sub.y = boss.y - boss.h * 0.55 + Math.sin(sub.angle) * rad * 0.72;
      }
    } else {
      for (const sub of boss.subEntities) {
        spawnBossProjectile(state, {
          kind: 'blade',
          x: sub.x,
          y: sub.y,
          vx: Math.cos(sub.angle) * (p2 ? 14 : 11.5),
          vy: Math.sin(sub.angle) * (p2 ? 14 : 11.5),
          radius: 19,
          damage: dmg * 0.85,
          lifeTicks: 105,
          tint: '#ffaa44',
        });
      }
      boss.subEntities = [];
      enterRecover(state, boss, 'leaf_cyclone', p2 ? 28 : 42);
    }
    return;
  }

  // triple_antler_dash (P2 Rapid Triple-Antler Dash)
  boss.vy += PHYSICS.GRV;
  const segLen = 40;
  const segIndex = Math.floor((boss.aiPhaseTick - 1) / segLen);
  const segTick = (boss.aiPhaseTick - 1) % segLen;

  if (segIndex < 3) {
    if (segTick < 16) {
      boss.vx *= 0.72;
      if (segTick === 0) {
        boss.facing = player.x >= boss.x ? 1 : -1;
        boss.telegraphTicks = 16;
      }
    } else if (segTick === 16) {
      boss.vx = boss.facing * scaledSpeed(state, 25.5);
      emitEvent(state, 'slash', boss.x, boss.y - 90, 0, 'antler_dash');
      if (segIndex === 2) {
        spawnBossProjectile(state, {
          kind: 'blade',
          x: boss.x + boss.facing * 60,
          y: boss.y - 80,
          vx: boss.facing * 16,
          vy: 0,
          radius: 26,
          damage: dmg,
          lifeTicks: 85,
          tint: '#ffbc57',
        });
      }
    } else {
      boss.vx *= 0.97;
    }
  } else {
    boss.vx *= 0.78;
    enterRecover(state, boss, 'triple_antler_dash', 34);
  }
}

// ============================================================================
// BOSS #7: THE MOONCHORUS (570 HP, Phase 2 @ 285 HP)
// Celestial Twin Choir — Lunar Masks, Sweeping Crescent Lightbeams, Resonant Bells, P2 Triple-Beam Choir
// ============================================================================

function ensureLunarMasks(boss: BossState, count: number): void {
  const masks = boss.subEntities.filter((s) => s.kind === 'mask');
  while (masks.length < count) {
    const idx = masks.length;
    const ang = (idx / count) * Math.PI * 2;
    const m: BossSubEntity = {
      x: boss.x + Math.cos(ang) * 165,
      y: boss.y - boss.h * 0.6 + Math.sin(ang) * 80,
      vx: 0,
      vy: 0,
      hp: 100,
      kind: 'mask',
      angle: ang,
    };
    boss.subEntities.push(m);
    masks.push(m);
  }
}

function orbitLunarMasks(boss: BossState, radiusX: number, radiusY: number, speed: number): void {
  for (const sub of boss.subEntities) {
    if (sub.kind !== 'mask') continue;
    sub.angle += speed;
    const tx = boss.x + Math.cos(sub.angle) * radiusX;
    const ty = boss.y - boss.h * 0.55 + Math.sin(sub.angle) * radiusY;
    sub.x += (tx - sub.x) * 0.18;
    sub.y += (ty - sub.y) * 0.18;
  }
}

function stepMoonchorus(state: SimState, boss: BossState, ceilY: number): void {
  const player = state.player;
  const p2 = boss.phase >= 2;
  const dmg = bossContactDamage(state.difficulty);
  const hoverY = clamp(boss.arenaFloorY - 260, ceilY + 60, boss.arenaFloorY - 140);

  ensureLunarMasks(boss, p2 ? 3 : 2);

  if (boss.aiPattern === 'intro' || boss.aiPattern === 'phase_roar') {
    boss.facing = player.x >= boss.x ? 1 : -1;
    boss.vx *= 0.85;
    boss.vy = (hoverY - boss.y) * 0.12;
    orbitLunarMasks(boss, 175, 70, 0.06);
    if (boss.aiPhaseTick >= 38) {
      enterRecover(state, boss, boss.aiPattern, p2 ? 16 : 26);
    }
    return;
  }

  if (boss.aiPattern.startsWith('recover')) {
    boss.facing = player.x >= boss.x ? 1 : -1;
    const midX = (boss.arenaMinX + boss.arenaMaxX) * 0.5;
    const targetX = clamp(midX + Math.sin(state.tick * 0.03) * 320, boss.arenaMinX + 120, boss.arenaMaxX - 120);
    boss.vx += (clamp((targetX - boss.x) * 0.08, -6, 6) - boss.vx) * 0.15;
    boss.vy = (hoverY + Math.sin(state.tick * 0.07) * 28 - boss.y) * 0.12;
    orbitLunarMasks(boss, 175, 72, p2 ? 0.08 : 0.055);
    if (boss.attackCooldown > 0) {
      boss.attackCooldown--;
      return;
    }
    const pool = p2
      ? ['crescent_beams', 'resonant_bells', 'choir_masks', 'triple_beam_choir']
      : ['crescent_beams', 'resonant_bells', 'choir_masks'];
    boss.aiPattern = pickNextPattern(state, pool, getRecoverPrev(boss.aiPattern));
    boss.aiPhaseTick = 0;
    boss.telegraphTicks = p2 ? 26 : 34;
    return;
  }

  if (boss.aiPattern === 'crescent_beams') {
    const windupEnd = p2 ? 28 : 34;
    const sweepEnd = windupEnd + 42;
    boss.vx *= 0.84;
    boss.vy = (hoverY - 50 - boss.y) * 0.14;
    orbitLunarMasks(boss, 150, 50, 0.09);
    if (boss.aiPhaseTick === 1) boss.telegraphTicks = windupEnd;
    if (boss.aiPhaseTick >= windupEnd && boss.aiPhaseTick <= sweepEnd && (boss.aiPhaseTick - windupEnd) % 10 === 0) {
      const idx = Math.floor((boss.aiPhaseTick - windupEnd) / 10);
      const ang = Math.PI * 0.25 + idx * 0.26;
      spawnBossProjectile(state, {
        kind: 'lightbeam',
        x: boss.x,
        y: boss.y - boss.h * 0.5,
        vx: Math.cos(ang) * 16,
        vy: Math.sin(ang) * 16,
        radius: 26,
        damage: dmg,
        lifeTicks: 95,
        pierce: true,
        tint: '#9be0ff',
      });
      emitEvent(state, 'slash', boss.x, boss.y - boss.h * 0.5, 0, 'crescent_beam');
    } else if (boss.aiPhaseTick > sweepEnd + 14) {
      enterRecover(state, boss, 'crescent_beams', p2 ? 28 : 42);
    }
    return;
  }

  if (boss.aiPattern === 'resonant_bells') {
    const windupEnd = 30;
    boss.vx *= 0.85;
    boss.vy = (boss.arenaFloorY - 120 - boss.y) * 0.12;
    orbitLunarMasks(boss, 210, 90, 0.08);
    if (boss.aiPhaseTick === 1) boss.telegraphTicks = windupEnd;
    if (boss.aiPhaseTick === windupEnd) {
      state.screenShakeTicks = Math.max(state.screenShakeTicks, 14);
      state.screenShakeIntensity = Math.max(state.screenShakeIntensity, 8);
      emitEvent(state, 'slam_impact', boss.x, boss.arenaFloorY, 0, 'resonant_bell');
      for (const dir of [-1, 1] as const) {
        spawnBossProjectile(state, {
          kind: 'shockwave',
          x: boss.x + dir * 48,
          y: boss.arenaFloorY - 28,
          vx: dir * (p2 ? 14 : 11.2),
          vy: 0,
          radius: 28,
          damage: dmg,
          lifeTicks: 115,
          tint: '#c4e8ff',
        });
      }
      const ringCount = p2 ? 8 : 6;
      for (let i = 0; i < ringCount; i++) {
        const ang = (i / ringCount) * Math.PI * 2;
        spawnBossProjectile(state, {
          kind: 'orb',
          x: boss.x,
          y: boss.y - boss.h * 0.5,
          vx: Math.cos(ang) * 9.5,
          vy: Math.sin(ang) * 9.5,
          radius: 18,
          damage: dmg * 0.85,
          lifeTicks: 120,
          tint: '#9be0ff',
        });
      }
      enterRecover(state, boss, 'resonant_bells', p2 ? 28 : 42);
    }
    return;
  }

  if (boss.aiPattern === 'choir_masks') {
    const windupEnd = 32;
    boss.vx *= 0.85;
    boss.vy = (hoverY - boss.y) * 0.12;
    const masks = boss.subEntities.filter((s) => s.kind === 'mask');
    for (let i = 0; i < masks.length; i++) {
      const m = masks[i];
      const offsetX = (i - (masks.length - 1) / 2) * 280;
      const tx = clamp(player.x + offsetX, boss.arenaMinX + 70, boss.arenaMaxX - 70);
      const ty = clamp(boss.arenaFloorY - 290 - (i % 2) * 60, ceilY + 40, boss.arenaFloorY - 140);
      m.x += (tx - m.x) * 0.14;
      m.y += (ty - m.y) * 0.14;
    }
    if (boss.aiPhaseTick === 1) boss.telegraphTicks = windupEnd;
    if (boss.aiPhaseTick === windupEnd) {
      for (const m of masks) {
        const ang = safeAngle(player.y - 72 - m.y, player.x - m.x);
        spawnBossProjectile(state, {
          kind: 'orb',
          x: m.x,
          y: m.y,
          vx: Math.cos(ang) * (p2 ? 13 : 10.5),
          vy: Math.sin(ang) * (p2 ? 13 : 10.5),
          radius: 19,
          damage: dmg * 0.9,
          lifeTicks: 125,
          tint: '#b8e8ff',
        });
      }
      emitEvent(state, 'slash', boss.x, boss.y - 100, 0, 'choir_masks');
      enterRecover(state, boss, 'choir_masks', p2 ? 26 : 38);
    }
    return;
  }

  // triple_beam_choir (P2 Synchronized Triple-Beam Choir)
  const windupEnd = 36;
  const midX = (boss.arenaMinX + boss.arenaMaxX) * 0.5;
  boss.vx = (midX - boss.x) * 0.12;
  boss.vy = (hoverY - 70 - boss.y) * 0.14;
  const masks = boss.subEntities.filter((s) => s.kind === 'mask');
  for (let i = 0; i < masks.length; i++) {
    const tx = clamp(midX + (i - 1) * 320, boss.arenaMinX + 80, boss.arenaMaxX - 80);
    const ty = boss.y - boss.h * 0.4;
    masks[i].x += (tx - masks[i].x) * 0.16;
    masks[i].y += (ty - masks[i].y) * 0.16;
  }
  if (boss.aiPhaseTick === 1) boss.telegraphTicks = windupEnd;
  if (boss.aiPhaseTick === windupEnd || boss.aiPhaseTick === windupEnd + 22) {
    const sweepTilt = boss.aiPhaseTick === windupEnd ? -0.18 : 0.18;
    const sources: Array<{ x: number; y: number }> = [
      { x: boss.x, y: boss.y - boss.h * 0.5 },
      ...masks.slice(0, 2).map((m) => ({ x: m.x, y: m.y })),
    ];
    for (const src of sources) {
      const ang = Math.PI * 0.5 + sweepTilt;
      spawnBossProjectile(state, {
        kind: 'lightbeam',
        x: src.x,
        y: src.y,
        vx: Math.cos(ang) * 17.5,
        vy: Math.sin(ang) * 17.5,
        radius: 26,
        damage: dmg * 1.05,
        lifeTicks: 90,
        pierce: true,
        tint: '#c4ecff',
      });
    }
    emitEvent(state, 'boss_phase', boss.x, boss.y - 100, 0, 'triple_beam_choir');
  } else if (boss.aiPhaseTick > windupEnd + 36) {
    enterRecover(state, boss, 'triple_beam_choir', 34);
  }
}

// ============================================================================
// BOSS #8: THE NEST COLLECTIVE (480 HP, Phase 2 @ 240 HP)
// Electric Hive — Elastic Ricochet Bounces, Chain-Lightning Nodes, Charged Spore Storm, P2 Overcharged Surge
// ============================================================================

function stepLightningNodes(state: SimState, boss: BossState, dmg: number, p2: boolean): void {
  const nodes = boss.subEntities.filter((s) => s.kind === 'node');
  for (let i = boss.subEntities.length - 1; i >= 0; i--) {
    const sub = boss.subEntities[i];
    if (sub.kind !== 'node') continue;
    sub.angle += 0.12;
    sub.hp -= 1;
    if (sub.hp === 90 || (p2 && sub.hp === 45)) {
      const nextNode = nodes[(i + 1) % Math.max(1, nodes.length)];
      const tx = nextNode && nextNode !== sub ? nextNode.x : state.player.x;
      const ty = nextNode && nextNode !== sub ? nextNode.y : state.player.y - 72;
      const ang = safeAngle(ty - sub.y, tx - sub.x);
      spawnBossProjectile(state, {
        kind: 'lightbeam',
        x: sub.x,
        y: sub.y,
        vx: Math.cos(ang) * 16.5,
        vy: Math.sin(ang) * 16.5,
        radius: 18,
        damage: dmg * 0.85,
        lifeTicks: 60,
        pierce: true,
        tint: '#8be9fd',
      });
    }
    if (sub.hp <= 0) {
      boss.subEntities.splice(i, 1);
    }
  }
}

function stepNestCollective(state: SimState, boss: BossState, ceilY: number): void {
  const player = state.player;
  const p2 = boss.phase >= 2;
  const dmg = bossContactDamage(state.difficulty);
  const hoverY = clamp(boss.arenaFloorY - 250, ceilY + 60, boss.arenaFloorY - 130);

  stepLightningNodes(state, boss, dmg, p2);

  if (boss.aiPattern === 'intro' || boss.aiPattern === 'phase_roar') {
    boss.vx *= 0.82;
    boss.vy = (hoverY - boss.y) * 0.12;
    if (boss.aiPhaseTick >= 36) {
      enterRecover(state, boss, boss.aiPattern, p2 ? 16 : 24);
    }
    return;
  }

  if (boss.aiPattern.startsWith('recover')) {
    boss.facing = player.x >= boss.x ? 1 : -1;
    boss.vx += (Math.sin(state.tick * 0.08) * 4.5 - boss.vx) * 0.12;
    boss.vy = (hoverY + Math.cos(state.tick * 0.09) * 32 - boss.y) * 0.12;
    if (boss.attackCooldown > 0) {
      boss.attackCooldown--;
      return;
    }
    const pool = p2
      ? ['ricochet_bounce', 'lightning_nodes', 'charged_spores', 'overcharged_surge']
      : ['ricochet_bounce', 'lightning_nodes', 'charged_spores'];
    boss.aiPattern = pickNextPattern(state, pool, getRecoverPrev(boss.aiPattern));
    boss.aiPhaseTick = 0;
    boss.telegraphTicks = p2 ? 22 : 28;
    return;
  }

  if (boss.aiPattern === 'ricochet_bounce') {
    const windupEnd = p2 ? 22 : 28;
    const bounceEnd = windupEnd + (p2 ? 96 : 82);
    if (boss.aiPhaseTick < windupEnd) {
      boss.vx *= 0.78;
      boss.vy *= 0.78;
      boss.facing = player.x >= boss.x ? 1 : -1;
      if (boss.aiPhaseTick === 1) boss.telegraphTicks = windupEnd;
    } else if (boss.aiPhaseTick === windupEnd) {
      const ang = safeAngle(player.y - 72 - (boss.y - boss.h * 0.5), player.x - boss.x);
      const sp = scaledSpeed(state, p2 ? 19.5 : 16.5);
      boss.vx = Math.cos(ang) * sp;
      boss.vy = Math.sin(ang) * sp;
      if (Math.abs(boss.vy) < 6) boss.vy = boss.vy >= 0 ? 7 : -7;
      emitEvent(state, 'slash', boss.x, boss.y - 80, 0, 'nest_launch');
    } else if (boss.aiPhaseTick >= bounceEnd) {
      boss.vx *= 0.75;
      boss.vy *= 0.75;
      enterRecover(state, boss, 'ricochet_bounce', p2 ? 26 : 38);
    }
    return;
  }

  if (boss.aiPattern === 'lightning_nodes') {
    const windupEnd = 26;
    boss.vx *= 0.82;
    boss.vy = (hoverY - boss.y) * 0.12;
    if (boss.aiPhaseTick === 1) boss.telegraphTicks = windupEnd;
    if (boss.aiPhaseTick === windupEnd) {
      boss.subEntities = [];
      const count = p2 ? 4 : 3;
      const span = boss.arenaMaxX - boss.arenaMinX;
      for (let i = 0; i < count; i++) {
        boss.subEntities.push({
          x: boss.arenaMinX + ((i + 0.5) / count) * span,
          y: clamp(boss.arenaFloorY - 140 - (i % 2) * 140, ceilY + 50, boss.arenaFloorY - 100),
          vx: 0,
          vy: 0,
          hp: 130,
          kind: 'node',
          angle: i * 1.4,
        });
      }
      emitEvent(state, 'boss_phase', boss.x, boss.y - 80, 0, 'lightning_nodes');
      enterRecover(state, boss, 'lightning_nodes', p2 ? 28 : 40);
    }
    return;
  }

  if (boss.aiPattern === 'charged_spores') {
    const windupEnd = 24;
    const stormEnd = windupEnd + 54;
    boss.vx = Math.sin(boss.aiPhaseTick * 0.12) * 6;
    boss.vy = (hoverY - 70 - boss.y) * 0.12;
    if (boss.aiPhaseTick === 1) boss.telegraphTicks = windupEnd;
    if (boss.aiPhaseTick >= windupEnd && boss.aiPhaseTick < stormEnd && (boss.aiPhaseTick - windupEnd) % 10 === 0) {
      for (const vx of [-5.5, 0, 5.5]) {
        spawnBossProjectile(state, {
          kind: 'thorn',
          x: boss.x + nextRandomRange(state, -90, 90),
          y: boss.y - 40,
          vx,
          vy: p2 ? 11.2 : 9.2,
          radius: 16,
          damage: dmg * 0.85,
          lifeTicks: 115,
          tint: '#c09eff',
        });
      }
    } else if (boss.aiPhaseTick >= stormEnd + 10) {
      enterRecover(state, boss, 'charged_spores', p2 ? 26 : 38);
    }
    return;
  }

  // overcharged_surge (P2 8-Way Surge Ring + Dash)
  const windupEnd = 24;
  const dashTick = windupEnd + 18;
  if (boss.aiPhaseTick < windupEnd) {
    boss.vx *= 0.78;
    boss.vy = (boss.arenaFloorY - 110 - boss.y) * 0.15;
    if (boss.aiPhaseTick === 1) boss.telegraphTicks = windupEnd;
  } else if (boss.aiPhaseTick === windupEnd) {
    for (let i = 0; i < 8; i++) {
      const ang = (i / 8) * Math.PI * 2;
      spawnBossProjectile(state, {
        kind: 'orb',
        x: boss.x,
        y: boss.y - boss.h * 0.5,
        vx: Math.cos(ang) * 11.5,
        vy: Math.sin(ang) * 11.5,
        radius: 19,
        damage: dmg * 0.9,
        lifeTicks: 110,
        tint: '#8be9fd',
      });
    }
    boss.facing = player.x >= boss.x ? 1 : -1;
    boss.telegraphTicks = 18;
    emitEvent(state, 'slam_impact', boss.x, boss.y - 80, 0, 'overcharged_ring');
  } else if (boss.aiPhaseTick === dashTick) {
    boss.vx = boss.facing * scaledSpeed(state, 24.5);
    boss.vy = 0;
    emitEvent(state, 'slash', boss.x, boss.y - 80, 0, 'overcharged_dash');
  } else if (boss.aiPhaseTick > dashTick + 26) {
    boss.vx *= 0.8;
    enterRecover(state, boss, 'overcharged_surge', 30);
  }
}

// ============================================================================
// BOSS #9: THE LOOKING-GLASS WEAVER (400 HP, Phase 2 @ 200 HP)
// Porcelain Mirror Puppeteer — 2 Mirror Clones, Glass-Shard Fan, Silk Grapple Dash, P2 Twin-Mirror Cross
// ============================================================================

function stepLookingGlassWeaver(state: SimState, boss: BossState, ceilY: number): void {
  const player = state.player;
  const p2 = boss.phase >= 2;
  const dmg = bossContactDamage(state.difficulty);

  if (boss.aiPattern === 'intro' || boss.aiPattern === 'phase_roar') {
    boss.vx *= 0.82;
    boss.vy += PHYSICS.GRV;
    boss.facing = player.x >= boss.x ? 1 : -1;
    if (boss.aiPhaseTick >= 36) {
      enterRecover(state, boss, boss.aiPattern, p2 ? 16 : 24);
    }
    return;
  }

  if (boss.aiPattern.startsWith('recover')) {
    boss.vy += PHYSICS.GRV;
    boss.facing = player.x >= boss.x ? 1 : -1;
    boss.vx += (boss.facing * (p2 ? 3.6 : 2.5) - boss.vx) * 0.14;
    if (boss.attackCooldown > 0) {
      boss.attackCooldown--;
      return;
    }
    const pool = p2
      ? ['mirror_clones', 'glass_shard_fan', 'silk_grapple', 'twin_mirror_cross']
      : ['mirror_clones', 'glass_shard_fan', 'silk_grapple'];
    boss.aiPattern = pickNextPattern(state, pool, getRecoverPrev(boss.aiPattern));
    boss.aiPhaseTick = 0;
    boss.telegraphTicks = p2 ? 22 : 28;
    return;
  }

  if (boss.aiPattern === 'mirror_clones') {
    boss.vy += PHYSICS.GRV;
    const spawnTick = 20;
    const lungeTick = 46;
    const endTick = 78;

    if (boss.aiPhaseTick < spawnTick) {
      boss.vx *= 0.8;
      if (boss.aiPhaseTick === 1) boss.telegraphTicks = spawnTick;
    } else if (boss.aiPhaseTick === spawnTick) {
      boss.subEntities = [
        {
          x: clamp(player.x - 280, boss.arenaMinX + 60, boss.arenaMaxX - 60),
          y: boss.arenaFloorY - 90,
          vx: 0,
          vy: 0,
          hp: 1,
          kind: 'mirror_clone',
          angle: 1,
        },
        {
          x: clamp(player.x + 280, boss.arenaMinX + 60, boss.arenaMaxX - 60),
          y: boss.arenaFloorY - 90,
          vx: 0,
          vy: 0,
          hp: 1,
          kind: 'mirror_clone',
          angle: -1,
        },
      ];
      boss.telegraphTicks = 24;
      emitEvent(state, 'trinket_proc', player.x, boss.arenaFloorY - 90, 0, 'mirror_spawn');
    } else if (boss.aiPhaseTick === lungeTick) {
      for (const sub of boss.subEntities) {
        const dir = player.x >= sub.x ? 1 : -1;
        sub.vx = dir * scaledSpeed(state, p2 ? 18 : 14.5);
        spawnBossProjectile(state, {
          kind: 'blade',
          x: sub.x + dir * 24,
          y: sub.y,
          vx: dir * 13.5,
          vy: 0,
          radius: 20,
          damage: dmg * 0.85,
          lifeTicks: 75,
          tint: '#f2d8e4',
        });
      }
      emitEvent(state, 'slash', player.x, boss.arenaFloorY - 90, 0, 'mirror_slash');
    } else if (boss.aiPhaseTick > lungeTick && boss.aiPhaseTick < endTick) {
      for (const sub of boss.subEntities) {
        sub.x += sub.vx;
        sub.vx *= 0.96;
      }
    } else if (boss.aiPhaseTick >= endTick) {
      boss.subEntities = [];
      enterRecover(state, boss, 'mirror_clones', p2 ? 26 : 38);
    }
    return;
  }

  if (boss.aiPattern === 'glass_shard_fan') {
    const windupEnd = p2 ? 22 : 28;
    if (boss.aiPhaseTick < windupEnd) {
      boss.facing = player.x >= boss.x ? 1 : -1;
      boss.vx *= 0.8;
      boss.vy = (boss.arenaFloorY - 120 - boss.y) * 0.14;
      if (boss.aiPhaseTick === 1) boss.telegraphTicks = windupEnd;
    } else if (boss.aiPhaseTick === windupEnd) {
      const baseAng = safeAngle(player.y - 70 - (boss.y - 100), player.x - boss.x);
      const count = p2 ? 7 : 5;
      for (let i = 0; i < count; i++) {
        const off = (i - (count - 1) / 2) * 0.17;
        const ang = baseAng + off;
        spawnBossProjectile(state, {
          kind: 'blade',
          x: boss.x + boss.facing * 42,
          y: boss.y - 100,
          vx: Math.cos(ang) * (p2 ? 15 : 12.5),
          vy: Math.sin(ang) * (p2 ? 15 : 12.5),
          radius: 18,
          damage: dmg * 0.85,
          lifeTicks: 115,
          tint: '#f5cadc',
        });
      }
      emitEvent(state, 'slash', boss.x, boss.y - 100, 0, 'glass_fan');
    } else {
      boss.vy += PHYSICS.GRV;
      if (boss.y >= boss.arenaFloorY - 2 || boss.aiPhaseTick > windupEnd + 42) {
        enterRecover(state, boss, 'glass_shard_fan', p2 ? 26 : 38);
      }
    }
    return;
  }

  if (boss.aiPattern === 'silk_grapple') {
    const windupEnd = 24;
    const zipEnd = windupEnd + 28;
    if (boss.aiPhaseTick < windupEnd) {
      boss.facing = player.x >= boss.x ? 1 : -1;
      boss.vx *= 0.78;
      boss.vy += PHYSICS.GRV;
      if (boss.aiPhaseTick === 1) boss.telegraphTicks = windupEnd;
    } else if (boss.aiPhaseTick === windupEnd) {
      boss.vx = boss.facing * scaledSpeed(state, p2 ? 25.5 : 22);
      boss.vy = -5.5;
      emitEvent(state, 'slingshot_fire', boss.x, boss.y - 100, 0, 'silk_grapple');
    } else if (boss.aiPhaseTick < zipEnd) {
      boss.vy *= 0.9;
      if (boss.aiPhaseTick === windupEnd + 9 || boss.aiPhaseTick === windupEnd + 18) {
        spawnBossProjectile(state, {
          kind: 'web_shot',
          x: boss.x,
          y: boss.y - 75,
          vx: -boss.facing * 2.5,
          vy: 4.5,
          radius: 20,
          damage: dmg * 0.8,
          lifeTicks: 110,
          tint: '#f2e4ec',
        });
      }
    } else {
      boss.vx *= 0.8;
      boss.vy += PHYSICS.GRV;
      if (boss.y >= boss.arenaFloorY - 2 || boss.aiPhaseTick > zipEnd + 32) {
        enterRecover(state, boss, 'silk_grapple', p2 ? 26 : 38);
      }
    }
    return;
  }

  // twin_mirror_cross (P2 Twin-Mirror Diagonal Cross-Slash)
  const setupEnd = 28;
  const slashEnd = setupEnd + 36;
  if (boss.aiPhaseTick === 1) {
    boss.telegraphTicks = setupEnd;
    const highY = clamp(boss.arenaFloorY - 320, ceilY + 60, boss.arenaFloorY - 180);
    boss.subEntities = [
      { x: boss.arenaMinX + 120, y: highY, vx: 0, vy: 0, hp: 1, kind: 'mirror_clone', angle: 1 },
      { x: boss.arenaMaxX - 120, y: highY, vx: 0, vy: 0, hp: 1, kind: 'mirror_clone', angle: -1 },
    ];
  } else if (boss.aiPhaseTick < setupEnd) {
    boss.vx *= 0.8;
    boss.vy += PHYSICS.GRV;
  } else if (boss.aiPhaseTick === setupEnd) {
    for (const sub of boss.subEntities) {
      const ang = safeAngle(boss.arenaFloorY - 50 - sub.y, player.x - sub.x);
      sub.vx = Math.cos(ang) * scaledSpeed(state, 19);
      sub.vy = Math.sin(ang) * scaledSpeed(state, 19);
      spawnBossProjectile(state, {
        kind: 'blade',
        x: sub.x,
        y: sub.y,
        vx: Math.cos(ang) * 16,
        vy: Math.sin(ang) * 16,
        radius: 24,
        damage: dmg,
        lifeTicks: 90,
        tint: '#ffdae8',
      });
    }
    boss.facing = player.x >= boss.x ? 1 : -1;
    boss.vx = boss.facing * scaledSpeed(state, 22);
    emitEvent(state, 'slash', player.x, boss.arenaFloorY - 120, 0, 'twin_mirror_cross');
  } else if (boss.aiPhaseTick < slashEnd) {
    boss.vx *= 0.96;
    boss.vy += PHYSICS.GRV;
    for (const sub of boss.subEntities) {
      sub.x += sub.vx;
      sub.y += sub.vy;
    }
  } else {
    boss.subEntities = [];
    enterRecover(state, boss, 'twin_mirror_cross', 32);
  }
}

// ============================================================================
// BOSS #10: THE SEVENFOLD SHRINE (700 HP, Phase 2 @ 350 HP)
// Haunted Reliquary — 7 Orbiting Spirit Bells, Descending Bell Slams, Cursed Censer Wave, P2 Sevenfold Barrage
// ============================================================================

function ensureSevenSpiritBells(boss: BossState): void {
  const bells = boss.subEntities.filter((s) => s.kind === 'spirit_bell');
  while (bells.length < 7) {
    const idx = bells.length;
    const ang = (idx / 7) * Math.PI * 2;
    const b: BossSubEntity = {
      x: boss.x + Math.cos(ang) * 165,
      y: boss.y - boss.h * 0.55 + Math.sin(ang) * 165,
      vx: 0,
      vy: 0,
      hp: 100,
      kind: 'spirit_bell',
      angle: ang,
    };
    boss.subEntities.push(b);
    bells.push(b);
  }
}

function orbitSevenBells(boss: BossState, radius: number, angularSpeed: number): void {
  const cx = boss.x;
  const cy = boss.y - boss.h * 0.55;
  for (const sub of boss.subEntities) {
    if (sub.kind !== 'spirit_bell') continue;
    sub.angle += angularSpeed;
    const tx = cx + Math.cos(sub.angle) * radius;
    const ty = cy + Math.sin(sub.angle) * radius;
    sub.x += (tx - sub.x) * 0.2;
    sub.y += (ty - sub.y) * 0.2;
  }
}

function stepSevenfoldShrine(state: SimState, boss: BossState, ceilY: number): void {
  const player = state.player;
  const p2 = boss.phase >= 2;
  const dmg = bossContactDamage(state.difficulty);
  const hoverY = clamp(boss.arenaFloorY - 210, ceilY + 80, boss.arenaFloorY - 120);

  ensureSevenSpiritBells(boss);

  if (boss.aiPattern === 'intro' || boss.aiPattern === 'phase_roar') {
    boss.vx *= 0.85;
    boss.vy = (hoverY - boss.y) * 0.1;
    orbitSevenBells(boss, 175, 0.055);
    if (boss.aiPhaseTick >= 40) {
      enterRecover(state, boss, boss.aiPattern, p2 ? 18 : 28);
    }
    return;
  }

  if (boss.aiPattern.startsWith('recover')) {
    boss.facing = player.x >= boss.x ? 1 : -1;
    const midX = (boss.arenaMinX + boss.arenaMaxX) * 0.5;
    boss.vx += (clamp((midX - boss.x) * 0.06, -4, 4) - boss.vx) * 0.12;
    boss.vy = (hoverY + Math.sin(state.tick * 0.06) * 24 - boss.y) * 0.12;
    orbitSevenBells(boss, 165 + Math.sin(state.tick * 0.05) * 22, p2 ? 0.075 : 0.05);
    if (boss.attackCooldown > 0) {
      boss.attackCooldown--;
      return;
    }
    const pool = p2
      ? ['bell_rings', 'bell_slam', 'censer_wave', 'sevenfold_barrage']
      : ['bell_rings', 'bell_slam', 'censer_wave'];
    boss.aiPattern = pickNextPattern(state, pool, getRecoverPrev(boss.aiPattern));
    boss.aiPhaseTick = 0;
    boss.telegraphTicks = p2 ? 26 : 34;
    return;
  }

  if (boss.aiPattern === 'bell_rings') {
    const cycleEnd = p2 ? 84 : 96;
    boss.vx *= 0.85;
    boss.vy = (hoverY - boss.y) * 0.12;
    if (boss.aiPhaseTick === 1) boss.telegraphTicks = 26;
    const prog = boss.aiPhaseTick / cycleEnd;
    const rad = 110 + Math.sin(prog * Math.PI) * (p2 ? 240 : 200);
    orbitSevenBells(boss, rad, p2 ? 0.1 : 0.075);

    if (boss.aiPhaseTick === Math.round(cycleEnd * 0.5)) {
      for (const sub of boss.subEntities) {
        if (sub.kind !== 'spirit_bell') continue;
        spawnBossProjectile(state, {
          kind: 'orb',
          x: sub.x,
          y: sub.y,
          vx: Math.cos(sub.angle) * (p2 ? 11.5 : 9.5),
          vy: Math.sin(sub.angle) * (p2 ? 11.5 : 9.5),
          radius: 19,
          damage: dmg * 0.85,
          lifeTicks: 120,
          tint: '#e8c776',
        });
      }
      emitEvent(state, 'boss_phase', boss.x, boss.y - 110, 0, 'bell_chime');
    }
    if (boss.aiPhaseTick >= cycleEnd) {
      enterRecover(state, boss, 'bell_rings', p2 ? 28 : 42);
    }
    return;
  }

  if (boss.aiPattern === 'bell_slam') {
    const trackEnd = p2 ? 28 : 34;
    if (boss.aiPhaseTick < trackEnd) {
      const targetX = clamp(player.x, boss.arenaMinX + 100, boss.arenaMaxX - 100);
      boss.vx = (targetX - boss.x) * 0.14;
      boss.vy = (hoverY - 120 - boss.y) * 0.14;
      orbitSevenBells(boss, 130, 0.1);
      if (boss.aiPhaseTick === 1) boss.telegraphTicks = trackEnd;
    } else if (boss.aiPhaseTick === trackEnd) {
      boss.vx = 0;
      boss.vy = 26;
      emitEvent(state, 'jump', boss.x, boss.y, 0, 'shrine_drop');
    } else {
      boss.vx = 0;
      boss.vy = Math.min(30, boss.vy + 1.4);
      orbitSevenBells(boss, 145, 0.08);
      if (boss.y >= boss.arenaFloorY - 4 || boss.aiPhaseTick > trackEnd + 45) {
        boss.y = boss.arenaFloorY;
        boss.vy = 0;
        state.screenShakeTicks = Math.max(state.screenShakeTicks, 18);
        state.screenShakeIntensity = Math.max(state.screenShakeIntensity, 12);
        emitEvent(state, 'slam_impact', boss.x, boss.arenaFloorY, 0, 'shrine_slam');
        for (const dir of [-1, 1] as const) {
          spawnBossProjectile(state, {
            kind: 'shockwave',
            x: boss.x + dir * 64,
            y: boss.arenaFloorY - 32,
            vx: dir * (p2 ? 15 : 12),
            vy: 0,
            radius: 32,
            damage: dmg,
            lifeTicks: 115,
            tint: '#e8c776',
          });
        }
        enterRecover(state, boss, 'bell_slam', p2 ? 28 : 44);
      }
    }
    return;
  }

  if (boss.aiPattern === 'censer_wave') {
    const windupEnd = 26;
    const waveEnd = windupEnd + 48;
    boss.vx *= 0.85;
    boss.vy = (hoverY - boss.y) * 0.12;
    orbitSevenBells(boss, 160, 0.06);
    if (boss.aiPhaseTick === 1) boss.telegraphTicks = windupEnd;
    if (boss.aiPhaseTick >= windupEnd && boss.aiPhaseTick <= waveEnd && (boss.aiPhaseTick - windupEnd) % 12 === 0) {
      const idx = Math.floor((boss.aiPhaseTick - windupEnd) / 12);
      const yPos = idx % 2 === 0 ? boss.arenaFloorY - 44 : boss.arenaFloorY - 155;
      boss.facing = player.x >= boss.x ? 1 : -1;
      spawnBossProjectile(state, {
        kind: 'thorn',
        x: boss.x + boss.facing * 50,
        y: yPos,
        vx: boss.facing * (p2 ? 14.5 : 11.8),
        vy: 0,
        radius: 22,
        damage: dmg * 0.9,
        lifeTicks: 120,
        tint: '#d9984a',
      });
    } else if (boss.aiPhaseTick > waveEnd + 14) {
      enterRecover(state, boss, 'censer_wave', p2 ? 28 : 42);
    }
    return;
  }

  // sevenfold_barrage (P2 Awakened 7-Bell Arch Sequential Volley)
  const setupEnd = 30;
  const fireInterval = 9;
  const totalEnd = setupEnd + 7 * fireInterval + 16;
  const midX = (boss.arenaMinX + boss.arenaMaxX) * 0.5;
  boss.vx = (midX - boss.x) * 0.1;
  boss.vy = (hoverY - 50 - boss.y) * 0.12;
  if (boss.aiPhaseTick === 1) boss.telegraphTicks = setupEnd;

  const bells = boss.subEntities.filter((s) => s.kind === 'spirit_bell');
  for (let i = 0; i < bells.length; i++) {
    const archAng = Math.PI + ((i + 0.5) / 7) * Math.PI;
    const tx = boss.x + Math.cos(archAng) * 290;
    const ty = clamp(boss.y - 140 + Math.sin(archAng) * 165, ceilY + 30, boss.arenaFloorY - 100);
    bells[i].x += (tx - bells[i].x) * 0.16;
    bells[i].y += (ty - bells[i].y) * 0.16;
  }

  if (boss.aiPhaseTick >= setupEnd && (boss.aiPhaseTick - setupEnd) % fireInterval === 0) {
    const idx = Math.floor((boss.aiPhaseTick - setupEnd) / fireInterval);
    const bell = bells[idx];
    if (bell) {
      const ang = safeAngle(player.y - 72 - bell.y, player.x - bell.x);
      spawnBossProjectile(state, {
        kind: idx % 2 === 0 ? 'lightbeam' : 'orb',
        x: bell.x,
        y: bell.y,
        vx: Math.cos(ang) * 15,
        vy: Math.sin(ang) * 15,
        radius: 20,
        damage: dmg * 0.9,
        lifeTicks: 105,
        pierce: idx % 2 === 0,
        tint: '#f5d782',
      });
      emitEvent(state, 'slash', bell.x, bell.y, idx, 'sevenfold_bell');
    }
  }
  if (boss.aiPhaseTick >= totalEnd) {
    enterRecover(state, boss, 'sevenfold_barrage', 34);
  }
}

// ============================================================================
// BOSS #11: THE BARROW KEEPER (420 HP, Phase 2 @ 210 HP)
// Crypt Gravedigger — Shovel Ground-Slam, Erupting Crypt Bone Pillars, Coffin-Skid Slide, P2 Lantern-Wraiths
// ============================================================================

function stepBarrowKeeper(state: SimState, boss: BossState): void {
  const player = state.player;
  const p2 = boss.phase >= 2;
  const dmg = bossContactDamage(state.difficulty);

  stepHomingWisps(state, boss, p2);

  if (boss.aiPattern === 'intro' || boss.aiPattern === 'phase_roar') {
    boss.vx *= 0.8;
    boss.vy += PHYSICS.GRV;
    boss.facing = player.x >= boss.x ? 1 : -1;
    if (boss.aiPhaseTick >= 36) {
      enterRecover(state, boss, boss.aiPattern, p2 ? 16 : 26);
    }
    return;
  }

  if (boss.aiPattern.startsWith('recover')) {
    boss.vy += PHYSICS.GRV;
    boss.facing = player.x >= boss.x ? 1 : -1;
    boss.vx += (boss.facing * (p2 ? 3.4 : 2.3) - boss.vx) * 0.14;
    if (boss.attackCooldown > 0) {
      boss.attackCooldown--;
      return;
    }
    const pool = p2
      ? ['shovel_slam', 'bone_pillars', 'coffin_skid', 'lantern_wraiths']
      : ['shovel_slam', 'bone_pillars', 'coffin_skid'];
    boss.aiPattern = pickNextPattern(state, pool, getRecoverPrev(boss.aiPattern));
    boss.aiPhaseTick = 0;
    boss.telegraphTicks = p2 ? 24 : 30;
    return;
  }

  if (boss.aiPattern === 'shovel_slam') {
    boss.vy += PHYSICS.GRV;
    const windupEnd = p2 ? 24 : 30;
    boss.vx *= 0.78;
    if (boss.aiPhaseTick === 1) {
      boss.facing = player.x >= boss.x ? 1 : -1;
      boss.telegraphTicks = windupEnd;
    }
    if (boss.aiPhaseTick === windupEnd || (p2 && boss.aiPhaseTick === windupEnd + 22)) {
      state.screenShakeTicks = Math.max(state.screenShakeTicks, 14);
      state.screenShakeIntensity = Math.max(state.screenShakeIntensity, 9);
      emitEvent(state, 'slam_impact', boss.x, boss.arenaFloorY, 0, 'shovel_slam');
      const speed = boss.aiPhaseTick > windupEnd ? 15.5 : p2 ? 12.8 : 11.2;
      for (const dir of [-1, 1] as const) {
        spawnBossProjectile(state, {
          kind: 'shockwave',
          x: boss.x + dir * 48,
          y: boss.arenaFloorY - 28,
          vx: dir * speed,
          vy: 0,
          radius: 30,
          damage: dmg,
          lifeTicks: 115,
          tint: '#a7c7be',
        });
      }
    } else if (boss.aiPhaseTick >= (p2 ? windupEnd + 36 : windupEnd + 16)) {
      enterRecover(state, boss, 'shovel_slam', p2 ? 26 : 40);
    }
    return;
  }

  if (boss.aiPattern === 'bone_pillars') {
    boss.vy += PHYSICS.GRV;
    const windupEnd = p2 ? 28 : 34;
    boss.vx *= 0.8;
    if (boss.aiPhaseTick === 1) boss.telegraphTicks = windupEnd;
    if (boss.aiPhaseTick === windupEnd) {
      const count = p2 ? 5 : 3;
      const span = boss.arenaMaxX - boss.arenaMinX;
      for (let i = 0; i < count; i++) {
        const px =
          i === 0
            ? clamp(player.x, boss.arenaMinX + 80, boss.arenaMaxX - 80)
            : boss.arenaMinX + ((i + 0.5) / count) * span;
        spawnBossProjectile(state, {
          kind: 'thorn',
          x: px,
          y: boss.arenaFloorY - 24,
          vx: 0,
          vy: p2 ? -15.5 : -13.0,
          radius: 26,
          damage: dmg,
          lifeTicks: 62,
          pierce: true,
          tint: '#e6d79c',
        });
      }
      state.screenShakeTicks = Math.max(state.screenShakeTicks, 14);
      state.screenShakeIntensity = Math.max(state.screenShakeIntensity, 8);
      emitEvent(state, 'slam_impact', player.x, boss.arenaFloorY, 0, 'bone_pillars');
      enterRecover(state, boss, 'bone_pillars', p2 ? 28 : 42);
    }
    return;
  }

  if (boss.aiPattern === 'coffin_skid') {
    boss.vy += PHYSICS.GRV;
    const windupEnd = p2 ? 22 : 26;
    const skidEnd = windupEnd + 34;
    if (boss.aiPhaseTick < windupEnd) {
      boss.vx *= 0.78;
      boss.facing = player.x >= boss.x ? 1 : -1;
      if (boss.aiPhaseTick === 1) boss.telegraphTicks = windupEnd;
    } else if (boss.aiPhaseTick === windupEnd) {
      boss.vx = boss.facing * scaledSpeed(state, p2 ? 23.5 : 20.5);
      emitEvent(state, 'slide', boss.x, boss.arenaFloorY, 0, 'coffin_skid');
    } else if (boss.aiPhaseTick < skidEnd) {
      boss.vx *= 0.985;
      if (boss.aiPhaseTick === windupEnd + 14) {
        spawnBossProjectile(state, {
          kind: 'blade',
          x: boss.x - boss.facing * 32,
          y: boss.arenaFloorY - 46,
          vx: boss.facing * 12,
          vy: 0,
          radius: 22,
          damage: dmg * 0.9,
          lifeTicks: 85,
          tint: '#d9d4b2',
        });
      }
    } else {
      boss.vx *= 0.76;
      enterRecover(state, boss, 'coffin_skid', p2 ? 26 : 40);
    }
    return;
  }

  // lantern_wraiths (P2 Homing Lantern-Wraith Barrage)
  boss.vy += PHYSICS.GRV;
  const windupEnd = 30;
  boss.vx *= 0.8;
  if (boss.aiPhaseTick === 1) boss.telegraphTicks = windupEnd;
  if (boss.aiPhaseTick === windupEnd) {
    while (boss.subEntities.length >= 2) boss.subEntities.shift();
    for (let i = 0; i < 3; i++) {
      const ang = -Math.PI * 0.2 - i * 0.65;
      boss.subEntities.push({
        x: boss.x + Math.cos(ang) * 95,
        y: boss.y - 135 + Math.sin(ang) * 60,
        vx: Math.cos(ang) * 5,
        vy: Math.sin(ang) * 5,
        hp: 210,
        kind: 'wisp',
        angle: ang,
      });
    }
    const baseAng = safeAngle(player.y - 72 - (boss.y - 110), player.x - boss.x);
    for (const off of [-0.22, 0.22]) {
      spawnBossProjectile(state, {
        kind: 'orb',
        x: boss.x + boss.facing * 40,
        y: boss.y - 110,
        vx: Math.cos(baseAng + off) * 12.5,
        vy: Math.sin(baseAng + off) * 12.5,
        radius: 19,
        damage: dmg * 0.9,
        lifeTicks: 115,
        tint: '#9be0c8',
      });
    }
    emitEvent(state, 'boss_phase', boss.x, boss.y - 110, 0, 'lantern_wraiths');
    enterRecover(state, boss, 'lantern_wraiths', 32);
  }
}

// ============================================================================
// BOSS #12: THE TIN EFFIGY (460 HP, Phase 2 @ 230 HP)
// Clockwork Automaton — Spring-Loaded Recoil Lunge, Orbiting Saw-Blades, Web-Snare Lob, P2 Overclocked Saw-Rush
// ============================================================================

function stepTinEffigy(state: SimState, boss: BossState): void {
  const player = state.player;
  const p2 = boss.phase >= 2;
  const dmg = bossContactDamage(state.difficulty);

  if (boss.aiPattern === 'intro' || boss.aiPattern === 'phase_roar') {
    boss.vx *= 0.8;
    boss.vy += PHYSICS.GRV;
    boss.facing = player.x >= boss.x ? 1 : -1;
    if (boss.aiPhaseTick >= 36) {
      enterRecover(state, boss, boss.aiPattern, p2 ? 16 : 24);
    }
    return;
  }

  if (boss.aiPattern.startsWith('recover')) {
    boss.vy += PHYSICS.GRV;
    boss.facing = player.x >= boss.x ? 1 : -1;
    boss.vx += (boss.facing * (p2 ? 3.5 : 2.4) - boss.vx) * 0.14;
    if (boss.attackCooldown > 0) {
      boss.attackCooldown--;
      return;
    }
    const pool = p2
      ? ['spring_lunge', 'saw_orbit', 'web_snare', 'overclocked_saw_rush']
      : ['spring_lunge', 'saw_orbit', 'web_snare'];
    boss.aiPattern = pickNextPattern(state, pool, getRecoverPrev(boss.aiPattern));
    boss.aiPhaseTick = 0;
    boss.telegraphTicks = p2 ? 22 : 28;
    return;
  }

  if (boss.aiPattern === 'spring_lunge') {
    boss.vy += PHYSICS.GRV;
    const windupEnd = p2 ? 22 : 28;
    const recoilTick = windupEnd + 24;
    if (boss.aiPhaseTick < windupEnd) {
      boss.vx *= 0.75;
      boss.facing = player.x >= boss.x ? 1 : -1;
      if (boss.aiPhaseTick === 1) boss.telegraphTicks = windupEnd;
    } else if (boss.aiPhaseTick === windupEnd) {
      boss.vx = boss.facing * scaledSpeed(state, p2 ? 23 : 20);
      boss.vy = -12;
      emitEvent(state, 'jump', boss.x, boss.y, 0, 'spring_lunge');
    } else if (boss.aiPhaseTick === recoilTick) {
      // Clockwork spring recoil hop back!
      boss.vx = -boss.facing * 12;
      boss.vy = -11;
      emitEvent(state, 'slam_impact', boss.x, boss.arenaFloorY, 0, 'spring_recoil');
    } else if (boss.aiPhaseTick > recoilTick + 22 && boss.y >= boss.arenaFloorY - 2) {
      boss.vx *= 0.75;
      enterRecover(state, boss, 'spring_lunge', p2 ? 24 : 38);
    }
    return;
  }

  if (boss.aiPattern === 'saw_orbit') {
    boss.vy += PHYSICS.GRV;
    const windupEnd = 24;
    const spinEnd = windupEnd + (p2 ? 78 : 88);
    const count = p2 ? 6 : 4;
    if (boss.aiPhaseTick < windupEnd) {
      boss.vx *= 0.8;
      if (boss.aiPhaseTick === 1) boss.telegraphTicks = windupEnd;
    } else if (boss.aiPhaseTick === windupEnd) {
      boss.subEntities = [];
      for (let i = 0; i < count; i++) {
        const ang = (i / count) * Math.PI * 2;
        boss.subEntities.push({
          x: boss.x + Math.cos(ang) * 90,
          y: boss.y - boss.h * 0.52 + Math.sin(ang) * 90,
          vx: 0,
          vy: 0,
          hp: 1,
          kind: 'saw',
          angle: ang,
        });
      }
      emitEvent(state, 'slash', boss.x, boss.y - 100, 0, 'saw_orbit');
    } else if (boss.aiPhaseTick < spinEnd) {
      boss.facing = player.x >= boss.x ? 1 : -1;
      boss.vx += (boss.facing * (p2 ? 5.2 : 3.8) - boss.vx) * 0.14;
      const rad = 110 + Math.sin(((boss.aiPhaseTick - windupEnd) / (spinEnd - windupEnd)) * Math.PI) * 95;
      for (const sub of boss.subEntities) {
        sub.angle += p2 ? 0.18 : 0.14;
        sub.x = boss.x + Math.cos(sub.angle) * rad;
        sub.y = boss.y - boss.h * 0.52 + Math.sin(sub.angle) * rad;
      }
    } else {
      for (const dir of [-1, 1] as const) {
        spawnBossProjectile(state, {
          kind: 'blade',
          x: boss.x + dir * 48,
          y: boss.arenaFloorY - 34,
          vx: dir * (p2 ? 15.5 : 12.5),
          vy: 0,
          radius: 24,
          damage: dmg,
          lifeTicks: 110,
          tint: '#d9b86c',
        });
      }
      boss.subEntities = [];
      enterRecover(state, boss, 'saw_orbit', p2 ? 26 : 40);
    }
    return;
  }

  if (boss.aiPattern === 'web_snare') {
    boss.vy += PHYSICS.GRV;
    const windupEnd = 26;
    boss.vx *= 0.8;
    if (boss.aiPhaseTick === 1) {
      boss.facing = player.x >= boss.x ? 1 : -1;
      boss.telegraphTicks = windupEnd;
    }
    if (boss.aiPhaseTick === windupEnd) {
      const count = p2 ? 4 : 3;
      const baseAng = safeAngle(player.y - 70 - (boss.y - 115), player.x - boss.x);
      for (let i = 0; i < count; i++) {
        const off = (i - (count - 1) / 2) * 0.24;
        spawnBossProjectile(state, {
          kind: 'web_shot',
          x: boss.x + boss.facing * 46,
          y: boss.y - 115,
          vx: Math.cos(baseAng + off) * (p2 ? 13 : 10.8),
          vy: Math.sin(baseAng + off) * (p2 ? 13 : 10.8),
          radius: 22,
          damage: dmg * 0.85,
          lifeTicks: 120,
          tint: '#e8d8cc',
        });
      }
      emitEvent(state, 'slash', boss.x, boss.y - 115, 0, 'web_snare');
      enterRecover(state, boss, 'web_snare', p2 ? 26 : 38);
    }
    return;
  }

  // overclocked_saw_rush (P2 Rapid Saw-Rush + Double Lunge)
  boss.vy += PHYSICS.GRV;
  const setupEnd = 22;
  const lunge1End = setupEnd + 28;
  const pivotEnd = lunge1End + 16;
  const lunge2End = pivotEnd + 28;

  if (boss.aiPhaseTick === 1) {
    boss.telegraphTicks = setupEnd;
    boss.subEntities = [];
    for (let i = 0; i < 6; i++) {
      const ang = (i / 6) * Math.PI * 2;
      boss.subEntities.push({
        x: boss.x + Math.cos(ang) * 105,
        y: boss.y - boss.h * 0.5 + Math.sin(ang) * 105,
        vx: 0,
        vy: 0,
        hp: 1,
        kind: 'saw',
        angle: ang,
      });
    }
  }

  for (const sub of boss.subEntities) {
    sub.angle += 0.22;
    sub.x = boss.x + Math.cos(sub.angle) * 108;
    sub.y = boss.y - boss.h * 0.5 + Math.sin(sub.angle) * 108;
  }

  if (boss.aiPhaseTick < setupEnd) {
    boss.vx *= 0.78;
    boss.facing = player.x >= boss.x ? 1 : -1;
  } else if (boss.aiPhaseTick === setupEnd) {
    boss.vx = boss.facing * scaledSpeed(state, 24);
    emitEvent(state, 'slash', boss.x, boss.y - 100, 0, 'saw_rush_1');
  } else if (boss.aiPhaseTick < lunge1End) {
    boss.vx *= 0.98;
  } else if (boss.aiPhaseTick < pivotEnd) {
    boss.vx *= 0.75;
    if (boss.aiPhaseTick === lunge1End) {
      boss.facing = player.x >= boss.x ? 1 : -1;
      boss.telegraphTicks = 16;
      const ang = safeAngle(player.y - 72 - (boss.y - 110), player.x - boss.x);
      spawnBossProjectile(state, {
        kind: 'web_shot',
        x: boss.x,
        y: boss.y - 110,
        vx: Math.cos(ang) * 12.5,
        vy: Math.sin(ang) * 12.5,
        radius: 20,
        damage: dmg * 0.85,
        lifeTicks: 110,
        tint: '#e8d8cc',
      });
    }
  } else if (boss.aiPhaseTick === pivotEnd) {
    boss.vx = boss.facing * scaledSpeed(state, 25);
    emitEvent(state, 'slash', boss.x, boss.y - 100, 0, 'saw_rush_2');
  } else if (boss.aiPhaseTick < lunge2End) {
    boss.vx *= 0.98;
  } else {
    boss.subEntities = [];
    boss.vx *= 0.75;
    enterRecover(state, boss, 'overclocked_saw_rush', 32);
  }
}

// ============================================================================
// BOSS #13: THE BRIAR EMPRESS (900/1100/1200 HP, 3 Phases @ 600 / 400 / 200)
// Climactic Final Boss — Giant Briar Hands, Crown Blade Fan, Golden Lightbeams,
// Twin Hand Pinch, Thorn Sentinels, Finale Diagonal Cross + 360° Thorn-Crown + Dash Swoop!
// ============================================================================

function ensureEmpressHands(boss: BossState): [BossSubEntity, BossSubEntity] {
  const hands = boss.subEntities.filter((s) => s.kind === 'empress_hand');
  while (hands.length < 2) {
    const side = hands.length === 0 ? -1 : 1;
    const h: BossSubEntity = {
      x: boss.x + side * 190,
      y: boss.y - 120,
      vx: 0,
      vy: 0,
      hp: 100,
      kind: 'empress_hand',
      angle: side,
    };
    boss.subEntities.push(h);
    hands.push(h);
  }
  return [hands[0], hands[1]];
}

function idleEmpressHands(boss: BossState, tick: number): void {
  const [leftH, rightH] = ensureEmpressHands(boss);
  const bob = Math.sin(tick * 0.08) * 20;
  leftH.x += (boss.x - 185 - leftH.x) * 0.16;
  leftH.y += (boss.y - 115 + bob - leftH.y) * 0.16;
  leftH.angle = -0.15 + Math.sin(tick * 0.06) * 0.1;

  rightH.x += (boss.x + 185 - rightH.x) * 0.16;
  rightH.y += (boss.y - 115 - bob - rightH.y) * 0.16;
  rightH.angle = 0.15 - Math.sin(tick * 0.06) * 0.1;
}

function stepBriarEmpress(state: SimState, boss: BossState, def: BossDef, ceilY: number): void {
  const player = state.player;
  const p2 = boss.phase >= 2;
  const p3 = boss.phase >= 3;
  const desperate = p3 && getEffectiveNormalHp(boss, def) <= 200;
  const paceMult = desperate ? 0.78 : p3 ? 0.88 : p2 ? 0.94 : 1.0;
  const dmg = bossContactDamage(state.difficulty);
  const hoverY = clamp(boss.arenaFloorY - 220, ceilY + 70, boss.arenaFloorY - 120);

  const [leftH, rightH] = ensureEmpressHands(boss);

  if (boss.aiPattern === 'intro' || boss.aiPattern === 'phase_roar') {
    boss.facing = player.x >= boss.x ? 1 : -1;
    boss.vx *= 0.85;
    boss.vy = (hoverY - boss.y) * 0.12;
    idleEmpressHands(boss, state.tick);
    if (boss.aiPhaseTick >= 42) {
      enterRecover(state, boss, boss.aiPattern, p3 ? 14 : p2 ? 18 : 26, paceMult);
    }
    return;
  }

  if (boss.aiPattern.startsWith('recover')) {
    boss.facing = player.x >= boss.x ? 1 : -1;
    const midX = (boss.arenaMinX + boss.arenaMaxX) * 0.5;
    const targetX = clamp(midX + Math.sin(state.tick * 0.04) * 300, boss.arenaMinX + 160, boss.arenaMaxX - 160);
    boss.vx += (clamp((targetX - boss.x) * 0.08, -6, 6) - boss.vx) * 0.15;
    boss.vy = (hoverY + Math.sin(state.tick * 0.07) * 26 - boss.y) * 0.12;
    idleEmpressHands(boss, state.tick);

    if (boss.attackCooldown > 0) {
      boss.attackCooldown--;
      return;
    }

    const pool = p3
      ? ['thorn_crown_360', 'empress_dash_swoop', 'twin_hand_pinch', 'finale_cross_slam']
      : p2
        ? ['twin_hand_pinch', 'thorn_sentinels', 'hand_slam', 'crown_blade_fan', 'golden_lightbeams']
        : ['hand_slam', 'crown_blade_fan', 'thorn_swoop'];
    boss.aiPattern = pickNextPattern(state, pool, getRecoverPrev(boss.aiPattern));
    boss.aiPhaseTick = 0;
    boss.telegraphTicks = Math.max(18, Math.round((p3 ? 24 : 30) * paceMult));
    return;
  }

  // PHASE 1 & 2: Giant Briar Hand Slams (pound floor with dual shockwaves)
  if (boss.aiPattern === 'hand_slam') {
    const slamLen = desperate ? 36 : 46;
    const slamIdx = Math.floor((boss.aiPhaseTick - 1) / slamLen);
    const slamTick = (boss.aiPhaseTick - 1) % slamLen;
    boss.vx *= 0.85;
    boss.vy = (hoverY - 40 - boss.y) * 0.12;

    if (slamIdx < 2) {
      const activeHand = slamIdx === 0 ? leftH : rightH;
      const idleHand = slamIdx === 0 ? rightH : leftH;
      idleHand.x += (boss.x + (slamIdx === 0 ? 190 : -190) - idleHand.x) * 0.15;
      idleHand.y += (boss.y - 130 - idleHand.y) * 0.15;

      const liftEnd = Math.round(slamLen * 0.56);
      if (slamTick < liftEnd) {
        if (slamTick === 0) boss.telegraphTicks = liftEnd;
        const tx = clamp(player.x, boss.arenaMinX + 90, boss.arenaMaxX - 90);
        activeHand.x += (tx - activeHand.x) * 0.18;
        activeHand.y += (boss.arenaFloorY - 360 - activeHand.y) * 0.18;
      } else if (slamTick === liftEnd) {
        activeHand.y = boss.arenaFloorY - 42;
        state.screenShakeTicks = Math.max(state.screenShakeTicks, 16);
        state.screenShakeIntensity = Math.max(state.screenShakeIntensity, 11);
        emitEvent(state, 'slam_impact', activeHand.x, boss.arenaFloorY, 0, 'empress_hand_slam');
        for (const dir of [-1, 1] as const) {
          spawnBossProjectile(state, {
            kind: 'shockwave',
            x: activeHand.x + dir * 56,
            y: boss.arenaFloorY - 30,
            vx: dir * (p2 ? 15 : 12.2),
            vy: 0,
            radius: 32,
            damage: dmg,
            lifeTicks: 115,
            tint: '#ff6e7f',
          });
        }
      }
    } else {
      enterRecover(state, boss, 'hand_slam', p2 ? 26 : 38, paceMult);
    }
    return;
  }

  // PHASE 1 & 2: Royal Crown Blade Fan
  if (boss.aiPattern === 'crown_blade_fan') {
    const windupEnd = p2 ? 24 : 28;
    boss.vx *= 0.84;
    boss.vy = (hoverY - 30 - boss.y) * 0.14;
    idleEmpressHands(boss, state.tick);
    if (boss.aiPhaseTick === 1) boss.telegraphTicks = windupEnd;
    if (boss.aiPhaseTick === windupEnd) {
      const baseAng = safeAngle(player.y - 72 - (boss.y - 130), player.x - boss.x);
      const count = p2 ? 7 : 5;
      for (let i = 0; i < count; i++) {
        const off = (i - (count - 1) / 2) * 0.19;
        spawnBossProjectile(state, {
          kind: 'blade',
          x: boss.x,
          y: boss.y - 130,
          vx: Math.cos(baseAng + off) * (p2 ? 15.5 : 13),
          vy: Math.sin(baseAng + off) * (p2 ? 15.5 : 13),
          radius: 22,
          damage: dmg * 0.95,
          lifeTicks: 120,
          tint: '#ff8a9e',
        });
      }
      emitEvent(state, 'slash', boss.x, boss.y - 130, 0, 'crown_blade_fan');
      enterRecover(state, boss, 'crown_blade_fan', p2 ? 24 : 36, paceMult);
    }
    return;
  }

  // PHASE 1: Thorn Swoop
  if (boss.aiPattern === 'thorn_swoop') {
    const windupEnd = 24;
    const swoopEnd = windupEnd + 36;
    if (boss.aiPhaseTick < windupEnd) {
      boss.facing = player.x >= boss.x ? 1 : -1;
      boss.vx *= 0.8;
      boss.vy = (hoverY - 50 - boss.y) * 0.14;
      idleEmpressHands(boss, state.tick);
      if (boss.aiPhaseTick === 1) boss.telegraphTicks = windupEnd;
    } else if (boss.aiPhaseTick === windupEnd) {
      boss.vx = boss.facing * scaledSpeed(state, 20);
      boss.vy = 6;
      emitEvent(state, 'slash', boss.x, boss.y - 100, 0, 'empress_swoop');
    } else if (boss.aiPhaseTick < swoopEnd) {
      boss.vy = Math.sin(((boss.aiPhaseTick - windupEnd) / 36) * Math.PI * 2) * 8;
      idleEmpressHands(boss, state.tick);
      if ((boss.aiPhaseTick - windupEnd) % 12 === 0) {
        const ang = safeAngle(player.y - 72 - (boss.y - 100), player.x - boss.x);
        spawnBossProjectile(state, {
          kind: 'thorn',
          x: boss.x,
          y: boss.y - 100,
          vx: Math.cos(ang) * 12.5,
          vy: Math.sin(ang) * 12.5,
          radius: 18,
          damage: dmg * 0.9,
          lifeTicks: 115,
          tint: '#ff6e7f',
        });
      }
    } else {
      boss.vx *= 0.8;
      enterRecover(state, boss, 'thorn_swoop', 34, paceMult);
    }
    return;
  }

  // PHASE 2: Sweeping Golden Lightbeams
  if (boss.aiPattern === 'golden_lightbeams') {
    const windupEnd = 34;
    const sweepEnd = windupEnd + 46;
    const midX = (boss.arenaMinX + boss.arenaMaxX) * 0.5;
    boss.vx = (midX - boss.x) * 0.12;
    boss.vy = (hoverY - 80 - boss.y) * 0.14;
    idleEmpressHands(boss, state.tick);
    if (boss.aiPhaseTick === 1) boss.telegraphTicks = windupEnd;
    if (boss.aiPhaseTick >= windupEnd && boss.aiPhaseTick <= sweepEnd && (boss.aiPhaseTick - windupEnd) % 9 === 0) {
      const idx = Math.floor((boss.aiPhaseTick - windupEnd) / 9);
      const spread = 0.22 + idx * 0.17;
      for (const dir of [-1, 1] as const) {
        const ang = Math.PI * 0.5 + dir * spread;
        spawnBossProjectile(state, {
          kind: 'lightbeam',
          x: boss.x,
          y: boss.y - 140,
          vx: Math.cos(ang) * 17.5,
          vy: Math.sin(ang) * 17.5,
          radius: 26,
          damage: dmg * 1.05,
          lifeTicks: 95,
          pierce: true,
          tint: '#ffd266',
        });
      }
      emitEvent(state, 'boss_phase', boss.x, boss.y - 140, 0, 'golden_lightbeams');
    } else if (boss.aiPhaseTick > sweepEnd + 12) {
      enterRecover(state, boss, 'golden_lightbeams', 28, paceMult);
    }
    return;
  }

  // PHASE 2 & 3: Twin Hand Slam Pinch
  if (boss.aiPattern === 'twin_hand_pinch') {
    const setupEnd = desperate ? 22 : 30;
    const pinchEnd = setupEnd + 26;
    boss.vx *= 0.85;
    boss.vy = (hoverY - 50 - boss.y) * 0.12;

    if (boss.aiPhaseTick < setupEnd) {
      if (boss.aiPhaseTick === 1) boss.telegraphTicks = setupEnd;
      const lx = clamp(player.x - 350, boss.arenaMinX + 60, boss.arenaMaxX - 180);
      const rx = clamp(player.x + 350, boss.arenaMinX + 180, boss.arenaMaxX - 60);
      leftH.x += (lx - leftH.x) * 0.2;
      leftH.y += (boss.arenaFloorY - 62 - leftH.y) * 0.2;
      rightH.x += (rx - rightH.x) * 0.2;
      rightH.y += (boss.arenaFloorY - 62 - rightH.y) * 0.2;
    } else if (boss.aiPhaseTick === setupEnd) {
      const sp = scaledSpeed(state, desperate ? 24 : 20);
      leftH.vx = sp;
      rightH.vx = -sp;
      emitEvent(state, 'slash', player.x, boss.arenaFloorY - 70, 0, 'twin_hand_pinch');
    } else if (boss.aiPhaseTick < pinchEnd) {
      leftH.x += leftH.vx;
      rightH.x += rightH.vx;
      if (Math.abs(rightH.x - leftH.x) <= 84) {
        const clashX = (leftH.x + rightH.x) * 0.5;
        state.screenShakeTicks = Math.max(state.screenShakeTicks, 18);
        state.screenShakeIntensity = Math.max(state.screenShakeIntensity, 12);
        emitEvent(state, 'slam_impact', clashX, boss.arenaFloorY - 60, 0, 'hand_clash');
        for (const dir of [-1, 1] as const) {
          spawnBossProjectile(state, {
            kind: 'shockwave',
            x: clashX + dir * 48,
            y: boss.arenaFloorY - 30,
            vx: dir * 15,
            vy: 0,
            radius: 32,
            damage: dmg,
            lifeTicks: 110,
            tint: '#ff7f8f',
          });
        }
        enterRecover(state, boss, 'twin_hand_pinch', p3 ? 22 : 30, paceMult);
      }
    } else {
      enterRecover(state, boss, 'twin_hand_pinch', p3 ? 22 : 30, paceMult);
    }
    return;
  }

  // PHASE 2: Thorn Sentinel Orbs
  if (boss.aiPattern === 'thorn_sentinels') {
    const windupEnd = 26;
    boss.vx *= 0.85;
    boss.vy = (hoverY - 30 - boss.y) * 0.12;
    idleEmpressHands(boss, state.tick);
    if (boss.aiPhaseTick === 1) boss.telegraphTicks = windupEnd;
    if (boss.aiPhaseTick === windupEnd || boss.aiPhaseTick === windupEnd + 22) {
      const isSecond = boss.aiPhaseTick > windupEnd;
      for (let i = 0; i < 3; i++) {
        const angOffset = ((i - 1) * 0.35) + (isSecond ? 0.14 : -0.14);
        const sx = boss.x + Math.cos(angOffset - Math.PI * 0.5) * 160;
        const sy = boss.y - 170 + Math.sin(angOffset - Math.PI * 0.5) * 80;
        const aim = safeAngle(player.y - 72 - sy, player.x - sx);
        spawnBossProjectile(state, {
          kind: 'orb',
          x: sx,
          y: sy,
          vx: Math.cos(aim) * 13.5,
          vy: Math.sin(aim) * 13.5,
          radius: 20,
          damage: dmg * 0.9,
          lifeTicks: 125,
          tint: '#ff6e7f',
        });
      }
      emitEvent(state, 'slash', boss.x, boss.y - 140, 0, 'thorn_sentinels');
    } else if (boss.aiPhaseTick >= windupEnd + 36) {
      enterRecover(state, boss, 'thorn_sentinels', 28, paceMult);
    }
    return;
  }

  // PHASE 3: Rapid Hand-Slam + Diagonal Lightbeam Cross
  if (boss.aiPattern === 'finale_cross_slam') {
    const windupEnd = desperate ? 20 : 26;
    const slam2Tick = windupEnd + (desperate ? 22 : 28);
    const midX = (boss.arenaMinX + boss.arenaMaxX) * 0.5;
    boss.vx = (midX - boss.x) * 0.1;
    boss.vy = (hoverY - 70 - boss.y) * 0.14;

    if (boss.aiPhaseTick < windupEnd) {
      if (boss.aiPhaseTick === 1) boss.telegraphTicks = windupEnd;
      leftH.x += (clamp(player.x - 180, boss.arenaMinX + 80, boss.arenaMaxX - 80) - leftH.x) * 0.2;
      leftH.y += (boss.arenaFloorY - 360 - leftH.y) * 0.2;
      rightH.x += (clamp(player.x + 180, boss.arenaMinX + 80, boss.arenaMaxX - 80) - rightH.x) * 0.2;
      rightH.y += (boss.arenaFloorY - 360 - rightH.y) * 0.2;
    } else if (boss.aiPhaseTick === windupEnd || boss.aiPhaseTick === slam2Tick) {
      const hand = boss.aiPhaseTick === windupEnd ? leftH : rightH;
      hand.y = boss.arenaFloorY - 40;
      state.screenShakeTicks = Math.max(state.screenShakeTicks, 18);
      state.screenShakeIntensity = Math.max(state.screenShakeIntensity, 12);
      emitEvent(state, 'slam_impact', hand.x, boss.arenaFloorY, 0, 'finale_slam');

      for (const dir of [-1, 1] as const) {
        spawnBossProjectile(state, {
          kind: 'shockwave',
          x: hand.x + dir * 50,
          y: boss.arenaFloorY - 30,
          vx: dir * (desperate ? 17 : 15),
          vy: 0,
          radius: 32,
          damage: dmg,
          lifeTicks: 110,
          tint: '#ff5270',
        });
      }
      // Diagonal X-cross lightbeams from Empress
      for (const ang of [Math.PI * 0.25, Math.PI * 0.75, -Math.PI * 0.25, -Math.PI * 0.75]) {
        spawnBossProjectile(state, {
          kind: 'lightbeam',
          x: boss.x,
          y: boss.y - 120,
          vx: Math.cos(ang) * 18,
          vy: Math.sin(ang) * 18,
          radius: 24,
          damage: dmg * 1.05,
          lifeTicks: 90,
          pierce: true,
          tint: '#ffd266',
        });
      }
    } else if (boss.aiPhaseTick > slam2Tick + 20) {
      enterRecover(state, boss, 'finale_cross_slam', 24, paceMult);
    }
    return;
  }

  // PHASE 3: 360° Thorn-Crown Volley
  if (boss.aiPattern === 'thorn_crown_360') {
    const windupEnd = desperate ? 22 : 28;
    const wave2Tick = windupEnd + (desperate ? 20 : 26);
    const midX = (boss.arenaMinX + boss.arenaMaxX) * 0.5;
    boss.vx = (midX - boss.x) * 0.14;
    boss.vy = (hoverY - 50 - boss.y) * 0.14;
    idleEmpressHands(boss, state.tick);

    if (boss.aiPhaseTick === 1) boss.telegraphTicks = windupEnd;
    if (boss.aiPhaseTick === windupEnd || boss.aiPhaseTick === wave2Tick) {
      const count = desperate ? 16 : 12;
      const offset = boss.aiPhaseTick > windupEnd ? Math.PI / count : 0;
      for (let i = 0; i < count; i++) {
        const ang = (i / count) * Math.PI * 2 + offset;
        spawnBossProjectile(state, {
          kind: i % 2 === 0 ? 'thorn' : 'blade',
          x: boss.x,
          y: boss.y - 120,
          vx: Math.cos(ang) * (desperate ? 14 : 12),
          vy: Math.sin(ang) * (desperate ? 14 : 12),
          radius: 19,
          damage: dmg * 0.9,
          lifeTicks: 120,
          tint: i % 2 === 0 ? '#ff6e7f' : '#ffd266',
        });
      }
      emitEvent(state, 'boss_phase', boss.x, boss.y - 120, 3, 'thorn_crown_360');
    } else if (boss.aiPhaseTick > wave2Tick + 16) {
      enterRecover(state, boss, 'thorn_crown_360', 26, paceMult);
    }
    return;
  }

  // PHASE 3: Empress Dash Swoop with clawing hands + crown fan
  const windupEnd = desperate ? 18 : 22;
  const dashEnd = windupEnd + 32;
  if (boss.aiPhaseTick < windupEnd) {
    boss.facing = player.x >= boss.x ? 1 : -1;
    boss.vx *= 0.78;
    boss.vy = (boss.arenaFloorY - 90 - boss.y) * 0.16;
    idleEmpressHands(boss, state.tick);
    if (boss.aiPhaseTick === 1) boss.telegraphTicks = windupEnd;
  } else if (boss.aiPhaseTick === windupEnd) {
    boss.vx = boss.facing * scaledSpeed(state, desperate ? 27 : 24);
    boss.vy = 0;
    emitEvent(state, 'slash', boss.x, boss.y - 100, 0, 'empress_dash_swoop');
  } else if (boss.aiPhaseTick < dashEnd) {
    boss.vx *= 0.985;
    leftH.x = boss.x + boss.facing * 95;
    leftH.y = boss.y - 60;
    rightH.x = boss.x - boss.facing * 95;
    rightH.y = boss.y - 145;
  } else {
    boss.vx *= 0.78;
    const baseAng = safeAngle(player.y - 72 - (boss.y - 110), player.x - boss.x);
    for (const off of [-0.36, -0.18, 0, 0.18, 0.36]) {
      spawnBossProjectile(state, {
        kind: 'blade',
        x: boss.x,
        y: boss.y - 110,
        vx: Math.cos(baseAng + off) * 14.5,
        vy: Math.sin(baseAng + off) * 14.5,
        radius: 20,
        damage: dmg * 0.9,
        lifeTicks: 110,
        tint: '#ffd266',
      });
    }
    enterRecover(state, boss, 'empress_dash_swoop', 24, paceMult);
  }
}
