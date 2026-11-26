import {
  PHYSICS,
  type EnemyState,
  type ProjectileState,
  type RoomDef,
  type SimState,
} from '../contracts/index.ts';
import { getEnemyDef } from '../data/enemies.ts';
import { checkAabbOverlap, checkPointSolid, moveEntitySwept } from './collision.ts';
import { damageEnemy, damagePlayer } from './combat.ts';
import { nextRandomInt } from './prng.ts';

function difficultyHpScale(difficulty: SimState['difficulty']): number {
  if (difficulty === 'EASY') return 0.85;
  if (difficulty === 'HARD') return 1.25;
  return 1.0;
}

function difficultyDmgScale(difficulty: SimState['difficulty']): number {
  if (difficulty === 'EASY') return 0.75;
  if (difficulty === 'HARD') return 1.25;
  return 1.0;
}

function difficultyCdScale(difficulty: SimState['difficulty']): number {
  if (difficulty === 'EASY') return 1.2;
  if (difficulty === 'HARD') return 0.82;
  return 1.0;
}

function difficultyProjScale(difficulty: SimState['difficulty']): number {
  if (difficulty === 'EASY') return 0.88;
  if (difficulty === 'HARD') return 1.12;
  return 1.0;
}

function scaledTimer(state: SimState, ticks: number): number {
  return Math.max(8, Math.round(ticks * difficultyCdScale(state.difficulty)));
}

export function spawnRoomEnemies(state: SimState, room: RoomDef): void {
  state.enemies = [];
  const hpMult = difficultyHpScale(state.difficulty);

  for (const spawn of room.enemies) {
    const def = getEnemyDef(spawn.archetype);
    const maxHp = Math.max(10, Math.round(def.hp * hpMult));
    const enemy: EnemyState = {
      id: state.nextEntityId++,
      spawnId: spawn.id,
      archetype: spawn.archetype,
      x: spawn.x,
      y: spawn.y,
      vx: 0,
      vy: 0,
      w: def.width,
      h: def.height,
      hp: maxHp,
      maxHp,
      facing: nextRandomInt(state, 0, 1) === 0 ? -1 : 1,
      grounded: !def.flying,
      aiState: 'patrol',
      aiTimer: nextRandomInt(state, 20, 56),
      hitFlashTicks: 0,
      burnTicks: 0,
      patrolMinX: spawn.patrolMinX ?? Math.max(PHYSICS.TILE_SIZE, spawn.x - 320),
      patrolMaxX: spawn.patrolMaxX ?? Math.min((room.cols - 1) * PHYSICS.TILE_SIZE, spawn.x + 320),
      alive: true,
    };
    state.enemies.push(enemy);
  }
}

function fireEnemyProjectile(
  state: SimState,
  enemy: EnemyState,
  targetX: number,
  targetY: number,
  speed: number,
  damage: number,
  kind: ProjectileState['kind'],
  tint: string,
  opts?: { angleOffset?: number; radius?: number; lifeTicks?: number },
): void {
  const originX = enemy.x + enemy.facing * (enemy.w * 0.45);
  const originY = enemy.y - enemy.h * 0.55;
  const dx = targetX - originX;
  const dy = targetY - originY;
  const baseAng = Math.atan2(dy || 0, dx || enemy.facing);
  const ang = baseAng + (opts?.angleOffset ?? 0);
  const sp = speed * difficultyProjScale(state.difficulty);

  state.projectiles.push({
    id: state.nextEntityId++,
    fromPlayer: false,
    kind,
    x: originX,
    y: originY,
    vx: Math.cos(ang) * sp,
    vy: Math.sin(ang) * sp,
    radius: opts?.radius ?? 18,
    damage: Math.max(1, Math.round(damage)),
    lifeTicks: opts?.lifeTicks ?? 145,
    tint,
  });
}

function hasFloorAhead(room: RoomDef, state: SimState, enemy: EnemyState): boolean {
  const probeX = enemy.x + enemy.facing * (enemy.w * 0.5 + 18);
  const probeY = enemy.y + 18;
  return checkPointSolid(room, state, probeX, probeY);
}

function patrolGroundStep(
  room: RoomDef,
  state: SimState,
  enemy: EnemyState,
  speed: number,
): void {
  if (enemy.x <= enemy.patrolMinX) enemy.facing = 1;
  if (enemy.x >= enemy.patrolMaxX) enemy.facing = -1;
  if (enemy.grounded && !hasFloorAhead(room, state, enemy)) {
    enemy.facing = enemy.facing === 1 ? -1 : 1;
  }
  enemy.vx += (enemy.facing * speed - enemy.vx) * 0.2;
}

export function stepEnemies(state: SimState, room: RoomDef): void {
  const player = state.player;
  const playerH = player.slideTicks > 0 ? PHYSICS.PLAYER_SLIDE_H : PHYSICS.PLAYER_H;
  const playerCenterY = player.y - playerH * 0.5;
  const dmgScale = difficultyDmgScale(state.difficulty);

  for (const enemy of state.enemies) {
    if (!enemy.alive) continue;

    if (enemy.hitFlashTicks > 0) {
      enemy.hitFlashTicks--;
    }

    if (enemy.burnTicks > 0) {
      enemy.burnTicks--;
      if (enemy.burnTicks % 20 === 0) {
        damageEnemy(state, enemy, 4, 0);
        if (!enemy.alive) continue;
      }
    }

    const def = getEnemyDef(enemy.archetype);
    const enemyCenterY = enemy.y - enemy.h * 0.5;
    const dx = player.x - enemy.x;
    const dy = playerCenterY - enemyCenterY;
    const dist = Math.hypot(dx, dy);
    const scaledDmg = Math.max(1, Math.round(def.damage * dmgScale));

    enemy.aiTimer = Math.max(0, enemy.aiTimer - 1);

    // Exhaustive bespoke AI across ALL 15 Enemy Archetypes
    switch (enemy.archetype) {
      case 'bramble_crawler':
        stepBrambleCrawler(room, state, enemy, def.speed, dx, dy, dist);
        break;
      case 'amber_beetle':
        stepAmberBeetle(room, state, enemy, def.speed, dx, dy, dist);
        break;
      case 'bog_hopper':
        stepBogHopper(state, enemy, def.speed, dx, dy, dist);
        break;
      case 'thorn_spitter':
        stepThornSpitter(room, state, enemy, def.speed, scaledDmg, def.tint, dx, dy, dist);
        break;
      case 'dock_barnacle':
        stepDockBarnacle(room, state, enemy, def.speed, scaledDmg, dx, dy, dist);
        break;
      case 'lantern_moth':
        stepLanternMoth(state, enemy, def.speed, dx, dy, dist);
        break;
      case 'ash_wisp':
        stepAshWisp(state, enemy, def.speed, scaledDmg, dx, dy, dist);
        break;
      case 'spire_owl':
        stepSpireOwl(state, enemy, def.speed, scaledDmg, dx, dy, dist);
        break;
      case 'mire_jelly':
        stepMireJelly(state, enemy, def.speed, scaledDmg, dx, dy, dist);
        break;
      case 'drain_leech':
        stepDrainLeech(room, state, enemy, def.speed, dx, dy, dist);
        break;
      case 'porcelain_doll':
        stepPorcelainDoll(room, state, enemy, def.speed, dx, dy, dist);
        break;
      case 'keep_sentinel':
        stepKeepSentinel(room, state, enemy, def.speed, scaledDmg, dx, dy, dist);
        break;
      case 'crypt_ghoul':
        stepCryptGhoul(room, state, enemy, def.speed, dx, dy, dist);
        break;
      case 'hostel_spinner':
        stepHostelSpinner(state, enemy, def.speed, scaledDmg, dx, dy, dist);
        break;
      case 'abyss_stalker':
        stepAbyssStalker(room, state, enemy, def.speed, scaledDmg, dx, dy, dist);
        break;
      default: {
        const _exhaustive: never = enemy.archetype;
        void _exhaustive;
      }
    }

    // Clamp velocities safely before swept move
    enemy.vx = Number.isFinite(enemy.vx) ? Math.max(-16, Math.min(16, enemy.vx)) : 0;
    enemy.vy = Number.isFinite(enemy.vy) ? Math.max(-24, Math.min(28, enemy.vy)) : 0;

    const moveRes = moveEntitySwept(room, state, enemy, enemy.w * 0.5, enemy.h);
    enemy.grounded = moveRes.grounded;

    if (moveRes.wallDir !== 0) {
      enemy.facing = moveRes.wallDir === 1 ? -1 : 1;
      enemy.vx = enemy.facing * def.speed * 0.5;
    }

    // Keep within room interior horizontally & vertically
    const minRoomX = PHYSICS.TILE_SIZE + enemy.w * 0.5;
    const maxRoomX = (room.cols - 1) * PHYSICS.TILE_SIZE - enemy.w * 0.5;
    if (enemy.x < minRoomX) {
      enemy.x = minRoomX;
      enemy.facing = 1;
    } else if (enemy.x > maxRoomX) {
      enemy.x = maxRoomX;
      enemy.facing = -1;
    }

    // Contact damage against Cinder (respects slide invuln & hurt invuln inside damagePlayer)
    const hitPlayer = checkAabbOverlap(
      enemy.x - enemy.w * 0.45,
      enemy.y - enemy.h * 0.92,
      enemy.w * 0.9,
      enemy.h * 0.88,
      player.x - PHYSICS.PLAYER_W * 0.5,
      player.y - playerH,
      PHYSICS.PLAYER_W,
      playerH,
    );
    if (hitPlayer) {
      const knockDir = player.x >= enemy.x ? 1 : -1;
      damagePlayer(state, scaledDmg, knockDir, enemy.archetype);
    }
  }

  if (state.enemies.some((e) => !e.alive)) {
    state.enemies = state.enemies.filter((e) => e.alive);
  }
}

// ============================================================================
// 1–2. CRAWLERS: Bramble Crawler & Amber Beetle
// ============================================================================

function stepBrambleCrawler(
  room: RoomDef,
  state: SimState,
  enemy: EnemyState,
  speed: number,
  dx: number,
  dy: number,
  dist: number,
): void {
  enemy.vy += PHYSICS.GRV;

  if (enemy.aiState === 'windup') {
    enemy.vx *= 0.72;
    enemy.facing = dx >= 0 ? 1 : -1;
    if (enemy.aiTimer <= 0) {
      enemy.aiState = 'attack';
      enemy.aiTimer = 24;
      enemy.vx = enemy.facing * speed * 2.15;
    }
    return;
  }

  if (enemy.aiState === 'attack') {
    if (enemy.grounded && !hasFloorAhead(room, state, enemy)) {
      enemy.vx = 0;
      enemy.aiState = 'recover';
      enemy.aiTimer = scaledTimer(state, 30);
      return;
    }
    enemy.vx *= 0.97;
    if (enemy.aiTimer <= 0) {
      enemy.aiState = 'recover';
      enemy.aiTimer = scaledTimer(state, 34);
    }
    return;
  }

  if (enemy.aiState === 'recover') {
    enemy.vx *= 0.82;
    if (enemy.aiTimer <= 0) {
      enemy.aiState = 'patrol';
      enemy.aiTimer = scaledTimer(state, 24);
    }
    return;
  }

  if (dist < 480 && Math.abs(dy) < 180) {
    enemy.facing = dx >= 0 ? 1 : -1;
    if (dist < 280 && enemy.aiTimer <= 0 && enemy.grounded) {
      enemy.aiState = 'windup';
      enemy.aiTimer = 18;
      return;
    }
    enemy.aiState = 'chase';
    if (enemy.grounded && !hasFloorAhead(room, state, enemy)) {
      enemy.vx *= 0.7;
    } else {
      enemy.vx += (enemy.facing * speed * 1.3 - enemy.vx) * 0.2;
    }
  } else {
    enemy.aiState = 'patrol';
    patrolGroundStep(room, state, enemy, speed);
  }
}

function stepAmberBeetle(
  room: RoomDef,
  state: SimState,
  enemy: EnemyState,
  speed: number,
  dx: number,
  dy: number,
  dist: number,
): void {
  enemy.vy += PHYSICS.GRV;

  // Periodic armored shell curl (windup -> rolling charge -> braced shell recover)
  if (enemy.aiState === 'windup') {
    enemy.vx *= 0.7;
    enemy.facing = dx >= 0 ? 1 : -1;
    if (enemy.aiTimer <= 0) {
      enemy.aiState = 'attack';
      enemy.aiTimer = 32;
      enemy.vx = enemy.facing * speed * 2.4;
    }
    return;
  }

  if (enemy.aiState === 'attack') {
    if (enemy.grounded && !hasFloorAhead(room, state, enemy)) {
      enemy.vx = -enemy.facing * 2.5;
      enemy.aiState = 'recover';
      enemy.aiTimer = scaledTimer(state, 48);
      return;
    }
    enemy.vx *= 0.985;
    if (enemy.aiTimer <= 0) {
      enemy.aiState = 'recover';
      enemy.aiTimer = scaledTimer(state, 46);
    }
    return;
  }

  if (enemy.aiState === 'recover') {
    // Curled armored shell posture resting between charges
    enemy.vx *= 0.75;
    if (enemy.aiTimer <= 0) {
      enemy.aiState = 'patrol';
      enemy.aiTimer = scaledTimer(state, 30);
    }
    return;
  }

  if (dist < 440 && Math.abs(dy) < 200 && enemy.aiTimer <= 0 && enemy.grounded) {
    enemy.aiState = 'windup';
    enemy.aiTimer = 26;
    enemy.facing = dx >= 0 ? 1 : -1;
    return;
  }

  enemy.aiState = 'patrol';
  patrolGroundStep(room, state, enemy, speed * 0.9);
}

// ============================================================================
// 3. HOPPER: Bog Hopper
// ============================================================================

function stepBogHopper(
  state: SimState,
  enemy: EnemyState,
  speed: number,
  dx: number,
  dy: number,
  dist: number,
): void {
  enemy.vy += PHYSICS.GRV;

  if (enemy.aiState === 'windup') {
    enemy.vx *= 0.72;
    if (enemy.aiTimer <= 0 && enemy.grounded) {
      const targetVx =
        dist < 660 && Math.abs(dy) < 360
          ? Math.max(-speed * 1.85, Math.min(speed * 1.85, dx / 36))
          : enemy.facing * speed * 1.4;
      enemy.vx = targetVx;
      enemy.vy = -18.5;
      enemy.aiState = 'attack';
      enemy.aiTimer = 28;
    }
    return;
  }

  if (enemy.grounded) {
    enemy.vx *= 0.78;
    if (Math.abs(enemy.vx) < 0.25) enemy.vx = 0;

    if (enemy.aiState === 'attack') {
      enemy.aiState = 'recover';
      enemy.aiTimer = scaledTimer(state, 38);
      return;
    }

    if (enemy.aiTimer <= 0) {
      if (dist < 680 && Math.abs(dy) < 360) {
        enemy.facing = dx >= 0 ? 1 : -1;
      } else {
        if (enemy.x <= enemy.patrolMinX) enemy.facing = 1;
        if (enemy.x >= enemy.patrolMaxX) enemy.facing = -1;
      }
      enemy.aiState = 'windup';
      enemy.aiTimer = 14;
    }
  }
}

// ============================================================================
// 4–5. RANGED TURRETS / SPITTERS: Thorn Spitter & Dock Barnacle
// ============================================================================

function stepThornSpitter(
  room: RoomDef,
  state: SimState,
  enemy: EnemyState,
  speed: number,
  damage: number,
  tint: string,
  dx: number,
  dy: number,
  dist: number,
): void {
  enemy.vy += PHYSICS.GRV;

  if (enemy.aiState === 'windup') {
    enemy.vx *= 0.75;
    enemy.facing = dx >= 0 ? 1 : -1;
    if (enemy.aiTimer <= 0) {
      fireEnemyProjectile(state, enemy, state.player.x, state.player.y - 72, 11.4, damage, 'thorn', tint);
      fireEnemyProjectile(state, enemy, state.player.x, state.player.y - 72, 10.2, damage, 'thorn', tint, {
        angleOffset: -0.14 * enemy.facing,
      });
      enemy.aiState = 'recover';
      enemy.aiTimer = scaledTimer(state, 66);
    }
    return;
  }

  if (enemy.aiState === 'recover') {
    enemy.vx *= 0.85;
    if (enemy.aiTimer <= 0) {
      enemy.aiState = 'patrol';
      enemy.aiTimer = scaledTimer(state, 28);
    }
    return;
  }

  if (dist < 820 && Math.abs(dy) < 340 && enemy.aiTimer <= 0) {
    enemy.aiState = 'windup';
    enemy.aiTimer = 32;
    enemy.facing = dx >= 0 ? 1 : -1;
    return;
  }

  patrolGroundStep(room, state, enemy, speed);
}

function stepDockBarnacle(
  room: RoomDef,
  state: SimState,
  enemy: EnemyState,
  speed: number,
  damage: number,
  dx: number,
  dy: number,
  dist: number,
): void {
  enemy.vy += PHYSICS.GRV;

  if (enemy.aiState === 'windup') {
    enemy.vx *= 0.72;
    enemy.facing = dx >= 0 ? 1 : -1;
    if (enemy.aiTimer <= 0) {
      for (const off of [-0.24, 0, 0.24]) {
        fireEnemyProjectile(state, enemy, state.player.x, state.player.y - 72, 9.8, damage, 'orb', '#5ec8e5', {
          angleOffset: off,
          radius: 17,
        });
      }
      enemy.aiState = 'recover';
      enemy.aiTimer = scaledTimer(state, 78);
    }
    return;
  }

  if (enemy.aiState === 'recover') {
    enemy.vx *= 0.82;
    if (enemy.aiTimer <= 0) {
      enemy.aiState = 'patrol';
      enemy.aiTimer = scaledTimer(state, 32);
    }
    return;
  }

  if (dist < 840 && Math.abs(dy) < 380 && enemy.aiTimer <= 0) {
    enemy.aiState = 'windup';
    enemy.aiTimer = 36;
    enemy.facing = dx >= 0 ? 1 : -1;
    return;
  }

  patrolGroundStep(room, state, enemy, speed);
}

// ============================================================================
// 6–9. FLYERS: Lantern Moth, Ash Wisp, Spire Owl, Mire Jelly
// ============================================================================

function stepLanternMoth(
  state: SimState,
  enemy: EnemyState,
  speed: number,
  dx: number,
  dy: number,
  dist: number,
): void {
  const bob = Math.sin((state.tick + enemy.id * 17) * 0.09) * 1.8;

  if (enemy.aiState === 'windup') {
    enemy.facing = dx >= 0 ? 1 : -1;
    enemy.vx *= 0.86;
    enemy.vy = -2.4;
    if (enemy.aiTimer <= 0) {
      const inv = 1 / (dist || 1);
      enemy.vx = dx * inv * speed * 1.95;
      enemy.vy = dy * inv * speed * 1.85;
      enemy.aiState = 'attack';
      enemy.aiTimer = 30;
    }
    return;
  }

  if (enemy.aiState === 'attack') {
    enemy.vy -= 0.16; // curves smoothly upward out of swoop
    if (enemy.aiTimer <= 0) {
      enemy.aiState = 'recover';
      enemy.aiTimer = scaledTimer(state, 44);
    }
    return;
  }

  if (enemy.aiState === 'recover') {
    enemy.vx *= 0.92;
    enemy.vy += (-1.5 + bob - enemy.vy) * 0.1;
    if (enemy.aiTimer <= 0) {
      enemy.aiState = 'patrol';
      enemy.aiTimer = scaledTimer(state, 24);
    }
    return;
  }

  if (dist < 620 && enemy.aiTimer <= 0) {
    enemy.aiState = 'windup';
    enemy.aiTimer = 22;
    return;
  }

  if (enemy.x <= enemy.patrolMinX) enemy.facing = 1;
  if (enemy.x >= enemy.patrolMaxX) enemy.facing = -1;
  enemy.vx += (enemy.facing * speed * 0.85 - enemy.vx) * 0.1;
  enemy.vy = bob;
}

function stepAshWisp(
  state: SimState,
  enemy: EnemyState,
  speed: number,
  damage: number,
  dx: number,
  _dy: number,
  dist: number,
): void {
  const bob = Math.sin((state.tick + enemy.id * 23) * 0.08) * 1.6;

  if (enemy.aiState === 'windup') {
    enemy.facing = dx >= 0 ? 1 : -1;
    enemy.vx *= 0.84;
    enemy.vy = bob * 0.6;
    if (enemy.aiTimer <= 0) {
      fireEnemyProjectile(state, enemy, state.player.x, state.player.y - 72, 10.6, damage, 'orb', '#ff8a47', {
        radius: 17,
      });
      enemy.aiState = 'recover';
      enemy.aiTimer = scaledTimer(state, 62);
    }
    return;
  }

  if (dist < 760) {
    enemy.facing = dx >= 0 ? 1 : -1;
    if (enemy.aiState !== 'recover' && enemy.aiTimer <= 0 && dist > 180) {
      enemy.aiState = 'windup';
      enemy.aiTimer = 28;
      return;
    }
    // Hover slightly above Cinder at 320px range
    const desiredX = state.player.x - enemy.facing * 300;
    const desiredY = state.player.y - 250;
    const tx = Math.max(-speed, Math.min(speed, (desiredX - enemy.x) * 0.04));
    const ty = Math.max(-speed, Math.min(speed, (desiredY - enemy.y) * 0.05)) + bob;
    enemy.vx += (tx - enemy.vx) * 0.12;
    enemy.vy += (ty - enemy.vy) * 0.12;
    if (enemy.aiState === 'recover' && enemy.aiTimer <= 0) {
      enemy.aiState = 'chase';
      enemy.aiTimer = scaledTimer(state, 32);
    }
  } else {
    enemy.aiState = 'patrol';
    if (enemy.x <= enemy.patrolMinX) enemy.facing = 1;
    if (enemy.x >= enemy.patrolMaxX) enemy.facing = -1;
    enemy.vx += (enemy.facing * speed * 0.75 - enemy.vx) * 0.12;
    enemy.vy = bob;
  }
}

function stepSpireOwl(
  state: SimState,
  enemy: EnemyState,
  speed: number,
  damage: number,
  dx: number,
  dy: number,
  dist: number,
): void {
  const bob = Math.sin((state.tick + enemy.id * 13) * 0.07) * 1.3;

  if (enemy.aiState === 'windup') {
    enemy.facing = dx >= 0 ? 1 : -1;
    enemy.vx *= 0.82;
    enemy.vy = -1.6;
    if (enemy.aiTimer <= 0) {
      if (dist > 360) {
        for (const off of [-0.14, 0.14]) {
          fireEnemyProjectile(state, enemy, state.player.x, state.player.y - 72, 12.2, damage, 'blade', '#a7c6eb', {
            angleOffset: off,
            radius: 18,
          });
        }
        enemy.aiState = 'recover';
        enemy.aiTimer = scaledTimer(state, 64);
      } else {
        const inv = 1 / (dist || 1);
        enemy.vx = dx * inv * speed * 2.0;
        enemy.vy = dy * inv * speed * 1.8;
        enemy.aiState = 'attack';
        enemy.aiTimer = 26;
      }
    }
    return;
  }

  if (enemy.aiState === 'attack') {
    enemy.vy -= 0.18;
    if (enemy.aiTimer <= 0) {
      enemy.aiState = 'recover';
      enemy.aiTimer = scaledTimer(state, 50);
    }
    return;
  }

  if (dist < 780) {
    enemy.facing = dx >= 0 ? 1 : -1;
    if (enemy.aiState !== 'recover' && enemy.aiTimer <= 0) {
      enemy.aiState = 'windup';
      enemy.aiTimer = 26;
      return;
    }
    const inv = 1 / (dist || 1);
    const push = dist < 290 ? -0.5 : 0.9;
    enemy.vx += (dx * inv * speed * push - enemy.vx) * 0.1;
    enemy.vy += ((state.player.y - 280 - enemy.y) * 0.04 + bob - enemy.vy) * 0.1;
    if (enemy.aiState === 'recover' && enemy.aiTimer <= 0) {
      enemy.aiState = 'chase';
      enemy.aiTimer = scaledTimer(state, 28);
    }
  } else {
    enemy.aiState = 'patrol';
    if (enemy.x <= enemy.patrolMinX) enemy.facing = 1;
    if (enemy.x >= enemy.patrolMaxX) enemy.facing = -1;
    enemy.vx += (enemy.facing * speed * 0.8 - enemy.vx) * 0.1;
    enemy.vy = bob;
  }
}

function stepMireJelly(
  state: SimState,
  enemy: EnemyState,
  speed: number,
  damage: number,
  dx: number,
  dy: number,
  dist: number,
): void {
  const pulseBob = Math.sin((state.tick + enemy.id * 29) * 0.06) * 2.0;

  if (enemy.aiState === 'windup') {
    enemy.vx *= 0.82;
    enemy.vy *= 0.82;
    if (enemy.aiTimer <= 0) {
      // Pulses 6-way electric ring!
      const sp = 8.4 * difficultyProjScale(state.difficulty);
      for (let i = 0; i < 6; i++) {
        const ang = (i / 6) * Math.PI * 2;
        state.projectiles.push({
          id: state.nextEntityId++,
          fromPlayer: false,
          kind: 'orb',
          x: enemy.x,
          y: enemy.y - enemy.h * 0.5,
          vx: Math.cos(ang) * sp,
          vy: Math.sin(ang) * sp,
          radius: 16,
          damage,
          lifeTicks: 48,
          tint: '#b894ff',
        });
      }
      enemy.aiState = 'recover';
      enemy.aiTimer = scaledTimer(state, 74);
    }
    return;
  }

  if (dist < 460 && enemy.aiState !== 'recover' && enemy.aiTimer <= 0) {
    enemy.aiState = 'windup';
    enemy.aiTimer = 34;
    return;
  }

  if (dist < 640) {
    const inv = 1 / (dist || 1);
    enemy.facing = dx >= 0 ? 1 : -1;
    enemy.vx += (dx * inv * speed * 0.85 - enemy.vx) * 0.08;
    enemy.vy += (dy * inv * speed * 0.7 + pulseBob - enemy.vy) * 0.08;
    if (enemy.aiState === 'recover' && enemy.aiTimer <= 0) {
      enemy.aiState = 'chase';
      enemy.aiTimer = scaledTimer(state, 30);
    }
  } else {
    enemy.aiState = 'patrol';
    if (enemy.x <= enemy.patrolMinX) enemy.facing = 1;
    if (enemy.x >= enemy.patrolMaxX) enemy.facing = -1;
    enemy.vx += (enemy.facing * speed * 0.7 - enemy.vx) * 0.08;
    enemy.vy = pulseBob;
  }
}

// ============================================================================
// 10–15. DRAINS / STEALTH / HEAVY
// Drain Leech, Porcelain Doll, Keep Sentinel, Crypt Ghoul, Hostel Spinner, Abyss Stalker
// ============================================================================

function stepDrainLeech(
  room: RoomDef,
  state: SimState,
  enemy: EnemyState,
  speed: number,
  dx: number,
  dy: number,
  dist: number,
): void {
  enemy.vy += PHYSICS.GRV;

  if (enemy.aiState === 'windup') {
    enemy.vx *= 0.72;
    enemy.facing = dx >= 0 ? 1 : -1;
    if (enemy.aiTimer <= 0 && enemy.grounded) {
      enemy.vx = enemy.facing * 11.5;
      enemy.vy = -10.5;
      enemy.aiState = 'attack';
      enemy.aiTimer = 26;
    }
    return;
  }

  if (enemy.aiState === 'attack') {
    if (enemy.grounded && enemy.aiTimer < 20) {
      enemy.vx *= 0.75;
      enemy.aiState = 'recover';
      enemy.aiTimer = scaledTimer(state, 42);
    }
    return;
  }

  if (enemy.aiState === 'recover') {
    enemy.vx *= 0.8;
    if (enemy.aiTimer <= 0) {
      enemy.aiState = 'patrol';
      enemy.aiTimer = scaledTimer(state, 22);
    }
    return;
  }

  if (dist < 460 && Math.abs(dy) < 180 && enemy.aiTimer <= 0 && enemy.grounded) {
    enemy.aiState = 'windup';
    enemy.aiTimer = 20;
    enemy.facing = dx >= 0 ? 1 : -1;
    return;
  }

  patrolGroundStep(room, state, enemy, speed);
}

function stepPorcelainDoll(
  room: RoomDef,
  state: SimState,
  enemy: EnemyState,
  speed: number,
  dx: number,
  dy: number,
  dist: number,
): void {
  enemy.vy += PHYSICS.GRV;

  if (enemy.aiState === 'windup') {
    enemy.vx *= 0.65;
    enemy.facing = dx >= 0 ? 1 : -1;
    if (enemy.aiTimer <= 0) {
      enemy.vx = enemy.facing * 12.8;
      enemy.aiState = 'attack';
      enemy.aiTimer = 22;
    }
    return;
  }

  if (enemy.aiState === 'attack') {
    if (enemy.grounded && !hasFloorAhead(room, state, enemy)) {
      enemy.vx = 0;
      enemy.aiState = 'recover';
      enemy.aiTimer = scaledTimer(state, 40);
      return;
    }
    enemy.vx *= 0.96;
    if (enemy.aiTimer <= 0) {
      enemy.aiState = 'recover';
      enemy.aiTimer = scaledTimer(state, 44);
    }
    return;
  }

  if (enemy.aiState === 'recover') {
    enemy.vx *= 0.72;
    if (enemy.aiTimer <= 0) {
      enemy.aiState = 'patrol';
      enemy.aiTimer = scaledTimer(state, 20);
    }
    return;
  }

  // Creeps faster when Cinder faces away, telegraphs pirouette dash when close!
  if (dist < 560 && Math.abs(dy) < 220) {
    enemy.facing = dx >= 0 ? 1 : -1;
    if (dist < 330 && enemy.aiTimer <= 0 && enemy.grounded) {
      enemy.aiState = 'windup';
      enemy.aiTimer = 24;
      return;
    }
    const playerLookingAway = state.player.facing === enemy.facing;
    const stalkSpeed = playerLookingAway ? speed * 1.25 : speed * 0.55;
    if (enemy.grounded && !hasFloorAhead(room, state, enemy)) {
      enemy.vx *= 0.7;
    } else {
      enemy.vx += (enemy.facing * stalkSpeed - enemy.vx) * 0.18;
    }
    enemy.aiState = 'chase';
  } else {
    enemy.aiState = 'patrol';
    patrolGroundStep(room, state, enemy, speed * 0.75);
  }
}

function stepKeepSentinel(
  room: RoomDef,
  state: SimState,
  enemy: EnemyState,
  speed: number,
  damage: number,
  dx: number,
  dy: number,
  dist: number,
): void {
  enemy.vy += PHYSICS.GRV;

  if (enemy.aiState === 'windup') {
    // Shielded halberd stance before heavy shockwave slash
    enemy.vx *= 0.72;
    enemy.facing = dx >= 0 ? 1 : -1;
    if (enemy.aiTimer <= 0) {
      enemy.vx = enemy.facing * 8.5;
      state.projectiles.push({
        id: state.nextEntityId++,
        fromPlayer: false,
        kind: 'shockwave',
        x: enemy.x + enemy.facing * 52,
        y: enemy.y - 26,
        vx: enemy.facing * 10.5 * difficultyProjScale(state.difficulty),
        vy: 0,
        radius: 26,
        damage,
        lifeTicks: 75,
        tint: '#e8c776',
      });
      enemy.aiState = 'attack';
      enemy.aiTimer = 18;
    }
    return;
  }

  if (enemy.aiState === 'attack') {
    enemy.vx *= 0.88;
    if (enemy.aiTimer <= 0) {
      enemy.aiState = 'recover';
      enemy.aiTimer = scaledTimer(state, 56);
    }
    return;
  }

  if (enemy.aiState === 'recover') {
    // Guarding shield stance
    enemy.vx *= 0.78;
    enemy.facing = dx >= 0 ? 1 : -1;
    if (enemy.aiTimer <= 0) {
      enemy.aiState = 'patrol';
      enemy.aiTimer = scaledTimer(state, 28);
    }
    return;
  }

  if (dist < 620 && Math.abs(dy) < 240 && enemy.aiTimer <= 0 && enemy.grounded) {
    enemy.aiState = 'windup';
    enemy.aiTimer = 34;
    enemy.facing = dx >= 0 ? 1 : -1;
    return;
  }

  patrolGroundStep(room, state, enemy, speed);
}

function stepCryptGhoul(
  room: RoomDef,
  state: SimState,
  enemy: EnemyState,
  speed: number,
  dx: number,
  dy: number,
  dist: number,
): void {
  enemy.vy += PHYSICS.GRV;

  if (enemy.aiState === 'windup') {
    enemy.vx *= 0.72;
    enemy.facing = dx >= 0 ? 1 : -1;
    if (enemy.aiTimer <= 0 && enemy.grounded) {
      enemy.vx = enemy.facing * 10.8;
      enemy.vy = -12.5;
      enemy.aiState = 'attack';
      enemy.aiTimer = 28;
    }
    return;
  }

  if (enemy.aiState === 'attack') {
    if (enemy.grounded && enemy.aiTimer < 20) {
      enemy.aiState = 'recover';
      enemy.aiTimer = scaledTimer(state, 36);
    }
    return;
  }

  if (enemy.aiState === 'recover') {
    enemy.vx *= 0.78;
    if (enemy.aiTimer <= 0) {
      enemy.aiState = 'patrol';
      enemy.aiTimer = scaledTimer(state, 20);
    }
    return;
  }

  if (dist < 540 && Math.abs(dy) < 220) {
    enemy.facing = dx >= 0 ? 1 : -1;
    if (dist < 320 && enemy.aiTimer <= 0 && enemy.grounded) {
      enemy.aiState = 'windup';
      enemy.aiTimer = 22;
      return;
    }
    enemy.aiState = 'chase';
    if (enemy.grounded && !hasFloorAhead(room, state, enemy)) {
      enemy.vx *= 0.7;
    } else {
      enemy.vx += (enemy.facing * speed * 1.28 - enemy.vx) * 0.2;
    }
  } else {
    enemy.aiState = 'patrol';
    patrolGroundStep(room, state, enemy, speed);
  }
}

function stepHostelSpinner(
  state: SimState,
  enemy: EnemyState,
  speed: number,
  damage: number,
  dx: number,
  _dy: number,
  dist: number,
): void {
  const bob = Math.sin((state.tick + enemy.id * 11) * 0.09) * 1.5;

  if (enemy.aiState === 'windup') {
    enemy.facing = dx >= 0 ? 1 : -1;
    enemy.vx *= 0.8;
    enemy.vy = bob * 0.4;
    if (enemy.aiTimer <= 0) {
      fireEnemyProjectile(state, enemy, state.player.x, state.player.y - 72, 11.0, damage, 'web_shot', '#e8d8cc', {
        radius: 20,
      });
      // Quick silk sidestep zip after firing
      enemy.vx = -enemy.facing * speed * 1.5;
      enemy.vy = -2.2;
      enemy.aiState = 'recover';
      enemy.aiTimer = scaledTimer(state, 64);
    }
    return;
  }

  if (dist < 760) {
    enemy.facing = dx >= 0 ? 1 : -1;
    if (enemy.aiState !== 'recover' && enemy.aiTimer <= 0 && dist > 180) {
      enemy.aiState = 'windup';
      enemy.aiTimer = 28;
      return;
    }
    const desiredY = state.player.y - 260;
    const inv = 1 / (dist || 1);
    const push = dist < 260 ? -0.65 : 0.85;
    enemy.vx += (dx * inv * speed * push - enemy.vx) * 0.1;
    enemy.vy += ((desiredY - enemy.y) * 0.04 + bob - enemy.vy) * 0.1;
    if (enemy.aiState === 'recover' && enemy.aiTimer <= 0) {
      enemy.aiState = 'chase';
      enemy.aiTimer = scaledTimer(state, 32);
    }
  } else {
    enemy.aiState = 'patrol';
    if (enemy.x <= enemy.patrolMinX) enemy.facing = 1;
    if (enemy.x >= enemy.patrolMaxX) enemy.facing = -1;
    enemy.vx += (enemy.facing * speed * 0.8 - enemy.vx) * 0.1;
    enemy.vy = bob;
  }
}

function stepAbyssStalker(
  room: RoomDef,
  state: SimState,
  enemy: EnemyState,
  speed: number,
  damage: number,
  dx: number,
  dy: number,
  dist: number,
): void {
  enemy.vy += PHYSICS.GRV;

  if (enemy.aiState === 'windup') {
    enemy.vx *= 0.72;
    enemy.facing = dx >= 0 ? 1 : -1;
    if (enemy.aiTimer <= 0) {
      if (dist < 340 && enemy.grounded) {
        // Ferocious shadow ambush lunge
        enemy.vx = enemy.facing * 13.5;
        enemy.vy = -13.0;
        enemy.aiState = 'attack';
        enemy.aiTimer = 26;
      } else {
        // Twin crimson abyssal thorn needles
        for (const off of [-0.1, 0.1]) {
          fireEnemyProjectile(state, enemy, state.player.x, state.player.y - 72, 13.0, damage, 'thorn', '#ff5270', {
            angleOffset: off,
            radius: 17,
          });
        }
        enemy.aiState = 'recover';
        enemy.aiTimer = scaledTimer(state, 56);
      }
    }
    return;
  }

  if (enemy.aiState === 'attack') {
    if (enemy.grounded && enemy.aiTimer < 18) {
      enemy.vx *= 0.75;
      enemy.aiState = 'recover';
      enemy.aiTimer = scaledTimer(state, 42);
    }
    return;
  }

  if (enemy.aiState === 'recover') {
    enemy.vx *= 0.8;
    if (enemy.aiTimer <= 0) {
      enemy.aiState = 'patrol';
      enemy.aiTimer = scaledTimer(state, 24);
    }
    return;
  }

  if (dist < 760 && Math.abs(dy) < 280) {
    enemy.facing = dx >= 0 ? 1 : -1;
    if (enemy.aiTimer <= 0 && enemy.grounded) {
      enemy.aiState = 'windup';
      enemy.aiTimer = dist < 340 ? 20 : 26;
      return;
    }
    enemy.aiState = 'chase';
    if (enemy.grounded && !hasFloorAhead(room, state, enemy)) {
      enemy.vx *= 0.7;
    } else {
      enemy.vx += (enemy.facing * speed * 1.25 - enemy.vx) * 0.2;
    }
  } else {
    enemy.aiState = 'patrol';
    patrolGroundStep(room, state, enemy, speed);
  }
}
