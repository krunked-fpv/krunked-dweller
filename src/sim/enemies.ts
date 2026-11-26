import { PHYSICS, type EnemyState, type RoomDef, type SimState } from '../contracts/index.ts';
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
      aiTimer: nextRandomInt(state, 20, 60),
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
  kind: 'thorn' | 'orb' | 'web_shot',
  tint: string,
): void {
  const originX = enemy.x + enemy.facing * (enemy.w * 0.45);
  const originY = enemy.y - enemy.h * 0.55;
  const dx = targetX - originX;
  const dy = targetY - originY;
  const dist = Math.hypot(dx, dy) || 1;
  state.projectiles.push({
    id: state.nextEntityId++,
    fromPlayer: false,
    kind,
    x: originX,
    y: originY,
    vx: (dx / dist) * speed,
    vy: (dy / dist) * speed,
    radius: 18,
    damage,
    lifeTicks: 150,
    tint,
  });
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

    enemy.aiTimer = Math.max(0, enemy.aiTimer - 1);

    if (def.flying) {
      stepFlyingEnemy(state, enemy, def.speed, def.ranged, def.damage * dmgScale, def.tint, dx, dy, dist);
    } else if (enemy.archetype === 'bog_hopper') {
      stepHopperEnemy(enemy, def.speed, dx, dy, dist);
    } else if (def.ranged) {
      stepRangedGroundEnemy(state, enemy, def.speed, def.damage * dmgScale, def.tint, dx, dy, dist);
    } else {
      stepPatrolEnemy(room, state, enemy, def.speed, dx, dy, dist);
    }

    // Clamp velocities safely before swept move
    enemy.vx = Math.max(-14, Math.min(14, enemy.vx));
    enemy.vy = Math.max(-24, Math.min(28, enemy.vy));

    const moveRes = moveEntitySwept(room, state, enemy, enemy.w * 0.5, enemy.h);
    enemy.grounded = moveRes.grounded;

    if (moveRes.wallDir !== 0) {
      enemy.facing = moveRes.wallDir === 1 ? -1 : 1;
      enemy.vx = enemy.facing * def.speed * 0.5;
    }

    // Keep within room interior horizontally
    const minRoomX = PHYSICS.TILE_SIZE + enemy.w * 0.5;
    const maxRoomX = (room.cols - 1) * PHYSICS.TILE_SIZE - enemy.w * 0.5;
    if (enemy.x < minRoomX) {
      enemy.x = minRoomX;
      enemy.facing = 1;
    } else if (enemy.x > maxRoomX) {
      enemy.x = maxRoomX;
      enemy.facing = -1;
    }

    // Contact damage against Cinder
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
      damagePlayer(state, Math.round(def.damage * dmgScale), knockDir, enemy.archetype);
    }
  }

  // Prune dead enemies cleanly
  if (state.enemies.some((e) => !e.alive)) {
    state.enemies = state.enemies.filter((e) => e.alive);
  }
}

function stepFlyingEnemy(
  state: SimState,
  enemy: EnemyState,
  speed: number,
  ranged: boolean,
  damage: number,
  tint: string,
  dx: number,
  dy: number,
  dist: number,
): void {
  const bob = Math.sin((state.tick + enemy.id * 19) * 0.07) * 1.4;

  if (ranged && dist < 820 && enemy.aiState === 'windup') {
    enemy.vx *= 0.85;
    enemy.vy = bob * 0.5;
    enemy.facing = dx >= 0 ? 1 : -1;
    if (enemy.aiTimer <= 0) {
      const kind = enemy.archetype === 'hostel_spinner' ? 'web_shot' : 'orb';
      fireEnemyProjectile(
        state,
        enemy,
        state.player.x,
        state.player.y - PHYSICS.PLAYER_H * 0.5,
        10.5,
        Math.round(damage),
        kind,
        tint,
      );
      enemy.aiState = 'recover';
      enemy.aiTimer = 64;
    }
    return;
  }

  if (dist < 720) {
    enemy.facing = dx >= 0 ? 1 : -1;
    if (ranged && enemy.aiState !== 'recover' && enemy.aiTimer <= 0 && dist > 220) {
      enemy.aiState = 'windup';
      enemy.aiTimer = 34;
      return;
    }
    const desiredDist = ranged ? 340 : 0;
    const inv = 1 / (dist || 1);
    const pushDir = dist < desiredDist ? -0.6 : 1.0;
    const targetVx = dx * inv * speed * 0.9 * pushDir;
    const targetVy = dy * inv * speed * 0.75 + bob;
    enemy.vx += (targetVx - enemy.vx) * 0.1;
    enemy.vy += (targetVy - enemy.vy) * 0.1;
    if (enemy.aiState === 'recover' && enemy.aiTimer <= 0) {
      enemy.aiState = 'chase';
      enemy.aiTimer = 42;
    }
  } else {
    enemy.aiState = 'patrol';
    if (enemy.x <= enemy.patrolMinX) enemy.facing = 1;
    if (enemy.x >= enemy.patrolMaxX) enemy.facing = -1;
    enemy.vx += (enemy.facing * speed * 0.75 - enemy.vx) * 0.12;
    enemy.vy = bob;
  }
}

function stepHopperEnemy(
  enemy: EnemyState,
  speed: number,
  dx: number,
  dy: number,
  dist: number,
): void {
  enemy.vy += PHYSICS.GRV;
  if (enemy.grounded) {
    enemy.vx *= 0.8;
    if (Math.abs(enemy.vx) < 0.25) enemy.vx = 0;

    if (enemy.aiTimer <= 0) {
      if (dist < 680 && Math.abs(dy) < 360) {
        enemy.facing = dx >= 0 ? 1 : -1;
        enemy.aiState = 'chase';
      } else {
        if (enemy.x <= enemy.patrolMinX) enemy.facing = 1;
        if (enemy.x >= enemy.patrolMaxX) enemy.facing = -1;
        enemy.aiState = 'patrol';
      }
      enemy.vy = -17.5;
      enemy.vx = enemy.facing * speed * 1.45;
      enemy.aiTimer = 46;
    }
  }
}

function stepRangedGroundEnemy(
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
    enemy.vx *= 0.78;
    enemy.facing = dx >= 0 ? 1 : -1;
    if (enemy.aiTimer <= 0) {
      const kind = enemy.archetype === 'thorn_spitter' ? 'thorn' : 'orb';
      fireEnemyProjectile(
        state,
        enemy,
        state.player.x,
        state.player.y - PHYSICS.PLAYER_H * 0.5,
        11.2,
        Math.round(damage),
        kind,
        tint,
      );
      enemy.aiState = 'recover';
      enemy.aiTimer = 68;
    }
    return;
  }

  if (enemy.aiState === 'recover') {
    enemy.vx *= 0.85;
    if (enemy.aiTimer <= 0) {
      enemy.aiState = 'patrol';
      enemy.aiTimer = 36;
    }
    return;
  }

  if (dist < 820 && Math.abs(dy) < 360 && enemy.aiTimer <= 0) {
    enemy.aiState = 'windup';
    enemy.aiTimer = 36;
    enemy.facing = dx >= 0 ? 1 : -1;
    return;
  }

  // Slow ground patrol
  if (enemy.x <= enemy.patrolMinX) enemy.facing = 1;
  if (enemy.x >= enemy.patrolMaxX) enemy.facing = -1;
  enemy.vx = enemy.facing * speed;
}

function stepPatrolEnemy(
  room: RoomDef,
  state: SimState,
  enemy: EnemyState,
  speed: number,
  dx: number,
  dy: number,
  dist: number,
): void {
  enemy.vy += PHYSICS.GRV;

  const chasing = dist < 560 && Math.abs(dy) < 220;
  if (chasing) {
    enemy.aiState = 'chase';
    enemy.facing = dx >= 0 ? 1 : -1;
  } else {
    enemy.aiState = 'patrol';
    if (enemy.x <= enemy.patrolMinX) enemy.facing = 1;
    if (enemy.x >= enemy.patrolMaxX) enemy.facing = -1;
  }

  // Edge detection so ground enemies do not walk blindly off ledges or into pits
  if (enemy.grounded) {
    const probeX = enemy.x + enemy.facing * (enemy.w * 0.5 + 18);
    const probeY = enemy.y + 16;
    if (!checkPointSolid(room, state, probeX, probeY)) {
      enemy.facing = enemy.facing === 1 ? -1 : 1;
    }
  }

  const moveSpeed = chasing ? speed * 1.32 : speed;
  enemy.vx += (enemy.facing * moveSpeed - enemy.vx) * 0.2;
}
