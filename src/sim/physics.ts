import {
  PHYSICS,
  TILE,
  type InputFrame,
  type RoomDef,
  type SimEvent,
  type SimState,
} from '../contracts/index.ts';
import {
  breakWallTile,
  checkPointSolid,
  getTileAt,
  isSolidTile,
  moveEntitySwept,
} from './collision.ts';
import { damageBoss, damageEnemy, damagePlayer } from './combat.ts';
import { computeTrinketStats, getTrinketTier } from './trinkets.ts';

export function emitEvent(
  state: SimState,
  type: SimEvent['type'],
  x: number,
  y: number,
  value?: number,
  tag?: string,
): void {
  state.events.push({ tick: state.tick, type, x, y, value, tag });
}

function spawnPlayerEmber(
  state: SimState,
  x: number,
  y: number,
  vx: number,
  vy: number,
  damage: number,
  lifeTicks = 45,
): void {
  state.projectiles.push({
    id: state.nextEntityId++,
    fromPlayer: true,
    kind: 'ember',
    x,
    y,
    vx,
    vy,
    radius: 16,
    damage: Math.max(1, Math.round(damage * state.assist.attackMultiplier)),
    lifeTicks,
    tint: '#ff8a2a',
  });
}

function getMaxHoverTicks(state: SimState, hoverBonusTicks: number): number {
  return (
    PHYSICS.BASE_HOVER_TICKS +
    state.progression.goldenFeathers * PHYSICS.HOVER_FEATHER_BONUS_TICKS +
    hoverBonusTicks
  );
}

function canStandUpAt(room: RoomDef, state: SimState, x: number, y: number): boolean {
  const ts = PHYSICS.TILE_SIZE;
  const halfW = PHYSICS.PLAYER_W / 2;
  const c0 = Math.floor((x - halfW + 2) / ts);
  const c1 = Math.floor((x + halfW - 2) / ts);
  const r0 = Math.floor((y - PHYSICS.PLAYER_H + 2) / ts);
  const r1 = Math.floor((y - PHYSICS.PLAYER_SLIDE_H) / ts);
  for (let r = r0; r <= r1; r++) {
    for (let c = c0; c <= c1; c++) {
      if (isSolidTile(getTileAt(room, state, c, r))) {
        return false;
      }
    }
  }
  return true;
}

function isStandingOnlyOnOneWay(room: RoomDef, state: SimState, x: number, y: number): boolean {
  const ts = PHYSICS.TILE_SIZE;
  const halfW = PHYSICS.PLAYER_W / 2;
  const footRow = Math.floor((y + 2) / ts);
  if (Math.abs(y - footRow * ts) > 4) {
    return false;
  }
  const c0 = Math.floor((x - halfW + 1) / ts);
  const c1 = Math.floor((x + halfW - 1) / ts);
  let foundOneWay = false;
  for (let c = c0; c <= c1; c++) {
    const t = getTileAt(room, state, c, footRow);
    if (isSolidTile(t)) {
      return false;
    }
    if (t === TILE.ONEWAY) {
      foundOneWay = true;
    }
  }
  return foundOneWay;
}

function stepMatchstickSlingshot(
  state: SimState,
  room: RoomDef,
  input: InputFrame,
  hoverBonusTicks: number,
): void {
  const p = state.player;
  const ms = state.matchstick;

  // Wall Sling: tap slingshot while climbing / clinging to wall to stab straight into wall
  let wallSlungThisTick = false;
  if (
    p.abilities.wall_sling &&
    !p.grounded &&
    p.onWallDir !== 0 &&
    (p.climbing || input.moveX === p.onWallDir) &&
    input.slingshotPressed
  ) {
    ms.active = true;
    ms.flying = false;
    ms.x = p.x + p.onWallDir * (PHYSICS.PLAYER_W / 2 + 4);
    ms.y = p.y - PHYSICS.PLAYER_H * 0.45;
    ms.vx = 0;
    ms.vy = 0;
    ms.angle = p.onWallDir > 0 ? 0 : Math.PI;
    ms.stuckNormalX = -p.onWallDir;
    ms.stuckNormalY = 0;
    ms.lifeTicks = 480;
    ms.travelDist = 0;
    p.slingshotAiming = false;
    wallSlungThisTick = true;
    emitEvent(state, 'slingshot_stick', ms.x, ms.y, undefined, 'wall_sling');
  }

  // Standard Matchstick Slingshot aim & release
  if (!wallSlungThisTick && p.abilities.slingshot) {
    const computeAimAngle = (): number => {
      if (input.aimAngle !== undefined && Number.isFinite(input.aimAngle)) {
        return input.aimAngle;
      }
      if (input.moveX !== 0 || input.moveY !== 0) {
        return Math.atan2(input.moveY, input.moveX);
      }
      const rad35 = (35 * Math.PI) / 180;
      return p.facing > 0 ? -rad35 : -(Math.PI - rad35);
    };

    const fireMatchstick = (ang: number): void => {
      ms.active = true;
      ms.flying = true;
      ms.x = p.x + Math.cos(ang) * 32;
      ms.y = p.y - PHYSICS.PLAYER_H * 0.55 + Math.sin(ang) * 32;
      ms.vx = Math.cos(ang) * PHYSICS.SLINGSHOT_SPEED;
      ms.vy = Math.sin(ang) * PHYSICS.SLINGSHOT_SPEED;
      ms.angle = ang;
      ms.stuckNormalX = 0;
      ms.stuckNormalY = 0;
      ms.lifeTicks = 480;
      ms.travelDist = 0;
      emitEvent(state, 'slingshot_fire', ms.x, ms.y);
    };

    if (input.slingshotHeld) {
      p.slingshotAiming = true;
      p.slingshotAimAngle = computeAimAngle();
    } else if (input.slingshotReleased && p.slingshotAiming) {
      p.slingshotAiming = false;
      fireMatchstick(p.slingshotAimAngle);
    } else if (input.slingshotPressed && !input.slingshotHeld) {
      // Single-tick quick-fire tap support
      p.slingshotAiming = false;
      p.slingshotAimAngle = computeAimAngle();
      fireMatchstick(p.slingshotAimAngle);
    } else if (p.slingshotAiming) {
      p.slingshotAiming = false;
      fireMatchstick(p.slingshotAimAngle);
    }
  } else if (!p.abilities.slingshot) {
    p.slingshotAiming = false;
  }

  // Advance active matchstick (flying or springboard check when stuck)
  if (!ms.active) return;

  ms.lifeTicks -= 1;
  if (ms.lifeTicks <= 0) {
    ms.active = false;
    ms.flying = false;
    return;
  }

  if (ms.flying) {
    const stepCount = Math.max(1, Math.ceil(PHYSICS.SLINGSHOT_SPEED / 12));
    const stepVx = ms.vx / stepCount;
    const stepVy = ms.vy / stepCount;
    const stepDist = Math.hypot(stepVx, stepVy);

    for (let s = 0; s < stepCount; s++) {
      const nx = ms.x + stepVx;
      const ny = ms.y + stepVy;
      if (checkPointSolid(room, state, nx, ny)) {
        const hitX = checkPointSolid(room, state, nx, ms.y);
        const hitY = checkPointSolid(room, state, ms.x, ny);
        ms.stuckNormalX = hitX ? (stepVx > 0 ? -1 : 1) : 0;
        ms.stuckNormalY = hitY ? (stepVy > 0 ? -1 : 1) : 0;
        if (ms.stuckNormalX === 0 && ms.stuckNormalY === 0) {
          ms.stuckNormalX = stepVx !== 0 ? (stepVx > 0 ? -1 : 1) : 0;
          ms.stuckNormalY = stepVy !== 0 ? (stepVy > 0 ? -1 : 1) : 0;
        }
        ms.flying = false;
        ms.vx = 0;
        ms.vy = 0;
        emitEvent(state, 'slingshot_stick', ms.x, ms.y);
        break;
      }
      ms.x = nx;
      ms.y = ny;
      ms.travelDist += stepDist;
      if (ms.travelDist >= PHYSICS.SLINGSHOT_MAX_RANGE) {
        ms.active = false;
        ms.flying = false;
        break;
      }
    }
  } else if (!wallSlungThisTick && ms.lifeTicks < 479) {
    // Stuck matchstick acts as a springboard perch
    const dx = Math.abs(p.x - ms.x);
    const dyFeet = p.y - ms.y;
    const nearPerch = dx <= 76 && dyFeet >= -36 && dyFeet <= 92;
    const landedOnPerch = dx <= 68 && p.vy > 0 && dyFeet >= -20 && dyFeet <= 44;

    if ((nearPerch && p.jumpBufferTicks > 0) || landedOnPerch) {
      p.vy = PHYSICS.SLINGSHOT_LAUNCH_VSP;
      p.slingshotFloatTicks = PHYSICS.SLINGSHOT_FLOAT_TICKS;
      p.grounded = false;
      p.climbing = false;
      p.slamming = false;
      p.soaring = false;
      p.hovering = false;
      p.jumpBufferTicks = 0;
      p.coyoteTicks = 0;
      p.jumpCutApplied = false;
      p.hoverJumpFixTicks = PHYSICS.HOVER_JUMP_FIX_TICKS;
      p.stamina = PHYSICS.STAMINA_MAX;
      p.hoverTicksLeft = getMaxHoverTicks(state, hoverBonusTicks);
      p.hoverDelayTicks = PHYSICS.HOVER_DELAY_TICKS;
      ms.active = false;
      ms.flying = false;
      emitEvent(state, 'slingshot_spring', ms.x, ms.y);
    }
  }
}

function handleSlamLanding(
  state: SimState,
  room: RoomDef,
  input: InputFrame,
  slamEmberShockwave: boolean,
): void {
  const p = state.player;
  p.slamming = false;

  const ts = PHYSICS.TILE_SIZE;
  const footRow = Math.floor((p.y + 4) / ts);
  const centerCol = Math.floor(p.x / ts);
  for (let c = centerCol - 1; c <= centerCol + 1; c++) {
    breakWallTile(state, room, c, footRow);
  }

  // Shockwave damage to enemies and active boss within SLAM_RADIUS
  const slamDmg = Math.max(
    1,
    Math.round(
      PHYSICS.SLAM_DMG *
        (p.relightBuffTicks > 0 ? PHYSICS.RELIGHT_BUFF_MULT : 1) *
        state.assist.attackMultiplier,
    ),
  );

  for (let i = 0; i < state.enemies.length; i++) {
    const e = state.enemies[i];
    if (!e.alive) continue;
    const dist = Math.hypot(e.x - p.x, e.y - e.h * 0.5 - (p.y - 24));
    if (dist <= PHYSICS.SLAM_RADIUS + Math.max(e.w, e.h) * 0.4) {
      damageEnemy(state, e, slamDmg, e.x >= p.x ? 1 : -1);
    }
  }

  const boss = state.boss;
  if (boss && boss.active && !boss.defeated) {
    const dist = Math.hypot(boss.x - p.x, boss.y - boss.h * 0.5 - (p.y - 24));
    if (dist <= PHYSICS.SLAM_RADIUS + Math.max(boss.w, boss.h) * 0.45) {
      damageBoss(state, slamDmg);
    }
  }

  // Woven Tuft trinket: radial ember shockwave
  if (slamEmberShockwave) {
    const tier = getTrinketTier(state, 'woven_tuft');
    const count = 4 + tier * 2;
    for (let i = 0; i < count; i++) {
      const frac = count > 1 ? i / (count - 1) : 0.5;
      const angle = -Math.PI * (0.12 + 0.76 * frac);
      spawnPlayerEmber(
        state,
        p.x,
        p.y - 24,
        Math.cos(angle) * 11,
        Math.sin(angle) * 11,
        8 + tier * 4,
        42,
      );
    }
    emitEvent(state, 'trinket_proc', p.x, p.y - 24, count, 'woven_tuft');
  }

  state.screenShakeTicks = Math.max(state.screenShakeTicks, 12);
  state.screenShakeIntensity = Math.max(state.screenShakeIntensity, 14);
  emitEvent(state, 'slam_impact', p.x, p.y, slamDmg);

  // Hold Jump on slam impact -> continuous Soar!
  if (input.jumpHeld) {
    p.soaring = true;
    p.soarTicks = PHYSICS.SOAR_MAX_TICKS;
    p.vy = PHYSICS.SOAR_VSP;
    p.grounded = false;
    p.jumpCutApplied = false;
    p.jumpBufferTicks = 0;
    emitEvent(state, 'soar_start', p.x, p.y);
  }
}

export function stepPlayerPhysics(state: SimState, room: RoomDef, input: InputFrame): void {
  const p = state.player;
  const stats = computeTrinketStats(state);

  // -------------------------------------------------------------------------
  // 1. Update input buffers & cooldown timers
  // -------------------------------------------------------------------------
  if (input.jumpPressed) {
    p.jumpBufferTicks = PHYSICS.JUMP_BUFFER_TICKS;
  } else if (p.jumpBufferTicks > 0) {
    p.jumpBufferTicks -= 1;
  }

  if (input.attackPressed) {
    p.attackBufferTicks = PHYSICS.ATTACK_BUFFER_TICKS;
  } else if (p.attackBufferTicks > 0) {
    p.attackBufferTicks -= 1;
  }

  if (input.slidePressed) {
    p.slideBufferTicks = PHYSICS.SLIDE_BUFFER_TICKS;
  } else if (p.slideBufferTicks > 0) {
    p.slideBufferTicks -= 1;
  }

  if (p.onWallDir !== 0 && !p.grounded) {
    p.wallJumpBufferTicks = PHYSICS.WALL_JUMP_BUFFER_TICKS;
  } else if (p.wallJumpBufferTicks > 0) {
    p.wallJumpBufferTicks -= 1;
  }

  if (p.grounded) {
    p.coyoteTicks = PHYSICS.COYOTE_TICKS;
  } else if (p.coyoteTicks > 0) {
    p.coyoteTicks -= 1;
  }

  if (p.dodgeCooldownTicks > 0) p.dodgeCooldownTicks -= 1;
  if (p.slideInvulnTicks > 0) p.slideInvulnTicks -= 1;
  if (p.hoverJumpFixTicks > 0) p.hoverJumpFixTicks -= 1;
  if (p.slingshotFloatTicks > 0) p.slingshotFloatTicks -= 1;
  if (p.bubbleFlightTicks > 0) p.bubbleFlightTicks -= 1;
  if (p.torpedoCooldownTicks > 0) p.torpedoCooldownTicks -= 1;
  if (p.hurtInvulnTicks > 0) p.hurtInvulnTicks -= 1;
  if (p.hitFlashTicks > 0) p.hitFlashTicks -= 1;
  if (p.relightBuffTicks > 0) p.relightBuffTicks -= 1;
  p.ticksSinceAttack += 1;

  // -------------------------------------------------------------------------
  // 2. Water Vessel steering mode
  // -------------------------------------------------------------------------
  if (p.ridingWaterVessel && p.abilities.water_vessel) {
    if (input.moveX !== 0) {
      p.facing = input.moveX > 0 ? 1 : -1;
    }

    if (input.jumpPressed) {
      p.ridingWaterVessel = false;
      p.waterVesselX = p.x;
      p.waterVesselY = p.y;
      p.vy = PHYSICS.JUMP_IMPULSE * 0.85;
      p.grounded = false;
      p.jumpBufferTicks = 0;
      p.jumpCutApplied = false;
      emitEvent(state, 'water_splash', p.x, p.y);
      emitEvent(state, 'jump', p.x, p.y);
    } else {
      let mx = input.moveX;
      let my = input.moveY;
      const mag = Math.hypot(mx, my);
      if (mag > 1) {
        mx /= mag;
        my /= mag;
      }
      const targetVx = mx * PHYSICS.WATER_VESSEL_SPEED;
      const targetVy = my * PHYSICS.WATER_VESSEL_SPEED;
      p.vx += (targetVx - p.vx) * 0.3;
      p.vy += (targetVy - p.vy) * 0.3;
      if (Math.abs(p.vx) < 0.2 && mx === 0) p.vx = 0;
      if (Math.abs(p.vy) < 0.2 && my === 0) p.vy = 0;

      const res = moveEntitySwept(room, state, p, PHYSICS.PLAYER_W / 2, PHYSICS.PLAYER_H, {
        ignoreOneWay: true,
        isPlayer: true,
      });
      p.grounded = res.grounded;
      p.onWallDir = res.wallDir;
      p.onNet = res.onNet;
      p.inWater = res.inWater;
      p.inWind = res.inWind;
      p.waterVesselX = p.x;
      p.waterVesselY = p.y;
      p.stamina = PHYSICS.STAMINA_MAX;
      p.hoverTicksLeft = getMaxHoverTicks(state, stats.hoverBonusTicks);

      if (res.hitSpike) {
        damagePlayer(state, PHYSICS.SPIKE_DAMAGE, -p.facing, 'spike');
      }

      stepMatchstickSlingshot(state, room, input, stats.hoverBonusTicks);
      return;
    }
  }

  // -------------------------------------------------------------------------
  // 3. Refill stamina & hover on ground or net
  // -------------------------------------------------------------------------
  if (p.grounded || p.onNet) {
    p.stamina = PHYSICS.STAMINA_MAX;
    p.hoverTicksLeft = getMaxHoverTicks(state, stats.hoverBonusTicks);
    p.hoverDelayTicks = PHYSICS.HOVER_DELAY_TICKS;
    p.hovering = false;
  }

  // -------------------------------------------------------------------------
  // 4. Matchstick Slingshot & Wall Sling
  // -------------------------------------------------------------------------
  stepMatchstickSlingshot(state, room, input, stats.hoverBonusTicks);

  // -------------------------------------------------------------------------
  // 5. Ground Slam -> Soar initiation
  // -------------------------------------------------------------------------
  if (
    p.abilities.ground_slam_soar &&
    !p.grounded &&
    !p.climbing &&
    !p.slamming &&
    !p.soaring &&
    p.slideTicks <= 0 &&
    input.moveY > 0 &&
    (input.attackPressed || p.attackBufferTicks > 0)
  ) {
    p.slamming = true;
    p.hovering = false;
    p.vx = 0;
    p.vy = PHYSICS.SLAM_VSP;
    p.attackBufferTicks = 0;
    p.healingActive = false;
    p.healProgress = 0;
    p.healBarrierActive = false;
  }

  // -------------------------------------------------------------------------
  // 6. Invincible Slide / Dodge initiation & continuation
  // -------------------------------------------------------------------------
  if (
    p.slideBufferTicks > 0 &&
    p.abilities.slide &&
    p.dodgeCooldownTicks <= 0 &&
    p.slideTicks <= 0 &&
    !p.slamming &&
    !p.soaring
  ) {
    p.slideBufferTicks = 0;
    p.slideTicks = PHYSICS.SLIDE_DURATION_TICKS;
    p.slideInvulnTicks = PHYSICS.SLIDE_INVULN_TICKS;
    p.dodgeCooldownTicks = PHYSICS.DODGE_COOLDOWN_TICKS;
    p.slideDir = input.moveX !== 0 ? (input.moveX > 0 ? 1 : -1) : p.facing;
    p.facing = p.slideDir;
    p.vx = p.slideDir * PHYSICS.SLIDE_SPEED;
    p.climbing = false;
    p.hovering = false;
    p.healingActive = false;
    p.healProgress = 0;
    p.healBarrierActive = false;
    emitEvent(state, 'slide', p.x, p.y);

    if (stats.slideEmbers) {
      const tier = getTrinketTier(state, 'cinder_molar');
      spawnPlayerEmber(state, p.x - p.slideDir * 24, p.y - 20, -p.slideDir * 2.5, -3.5, 7 + tier * 3, 36);
      emitEvent(state, 'trinket_proc', p.x, p.y - 20, undefined, 'cinder_molar');
    }
  }

  let ignoreOneWay = false;

  if (p.slideTicks > 0) {
    p.slideTicks -= 1;
    p.vx = p.slideDir * PHYSICS.SLIDE_SPEED;
    p.vy += PHYSICS.GRV;

    if (stats.slideEmbers && p.slideTicks > 0 && p.slideTicks % 6 === 0) {
      const tier = getTrinketTier(state, 'cinder_molar');
      spawnPlayerEmber(state, p.x - p.slideDir * 24, p.y - 20, -p.slideDir * 2, -2.5, 7 + tier * 3, 34);
    }

    // Keep low crouch-slide if finishing inside a low ceiling corridor
    if (p.slideTicks === 0 && !canStandUpAt(room, state, p.x, p.y)) {
      p.slideTicks = 1;
      p.vx = p.slideDir * 7.5;
    }
  } else if (p.slamming) {
    // -----------------------------------------------------------------------
    // 7a. Active Ground Slam plunge
    // -----------------------------------------------------------------------
    p.vx *= 0.5;
    p.vy = PHYSICS.SLAM_VSP;
  } else if (p.soaring) {
    // -----------------------------------------------------------------------
    // 7b. Active Soar ascent
    // -----------------------------------------------------------------------
    if (!input.jumpHeld || p.soarTicks <= 0) {
      p.soaring = false;
    } else {
      p.soarTicks -= 1;
      p.vy = PHYSICS.SOAR_VSP;
      if (input.moveX !== 0) {
        p.facing = input.moveX > 0 ? 1 : -1;
        p.vx += input.moveX * PHYSICS.ACCEL * 0.85;
        if (Math.abs(p.vx) > PHYSICS.WALK_SP) {
          p.vx = Math.sign(p.vx) * PHYSICS.WALK_SP;
        }
      } else {
        p.vx *= PHYSICS.AIR_FRICTION;
        if (Math.abs(p.vx) < PHYSICS.STOP_DEADZONE) p.vx = 0;
      }
    }
  }

  // -------------------------------------------------------------------------
  // 8. Normal movement, Wall/Net Climb, Jump, Hover, Wind Ride, Bubble Flight
  // -------------------------------------------------------------------------
  if (p.slideTicks <= 0 && !p.slamming && !p.soaring) {
    // 8a. Net climb (zero stamina, attack/interact flips netSide)
    if (p.onNet && p.abilities.climb && (p.climbing || input.moveY < 0 || (input.moveY > 0 && !p.grounded))) {
      p.climbing = true;
      p.hovering = false;
      p.stamina = PHYSICS.STAMINA_MAX;
      if (input.interactPressed || input.attackPressed) {
        p.netSide = p.netSide === 1 ? -1 : 1;
      }
      if (p.jumpBufferTicks > 0) {
        p.climbing = false;
        p.vy = PHYSICS.JUMP_IMPULSE;
        p.jumpBufferTicks = 0;
        p.jumpCutApplied = false;
        p.coyoteTicks = 0;
        emitEvent(state, 'jump', p.x, p.y);
      } else {
        p.vx = input.moveX * PHYSICS.WALL_CLIMB_SPEED;
        p.vy = input.moveY * PHYSICS.WALL_CLIMB_SPEED;
        if (input.moveX !== 0) {
          p.facing = input.moveX > 0 ? 1 : -1;
        }
      }
    } else {
      // 8b. Wall jump (zero stamina cost, hoverJumpFixTicks = 6)
      const canWallJump =
        p.abilities.climb &&
        !p.grounded &&
        p.coyoteTicks <= 0 &&
        p.jumpBufferTicks > 0 &&
        (p.onWallDir !== 0 || p.wallJumpBufferTicks > 0);

      let didWallJump = false;
      if (canWallJump) {
        const wallDir =
          p.onWallDir !== 0
            ? p.onWallDir
            : input.moveX !== 0
              ? (input.moveX > 0 ? -1 : 1)
              : p.facing;
        const awayDir = (wallDir > 0 ? -1 : 1) as -1 | 1;
        p.vy = PHYSICS.WALL_JUMP_VSP;
        p.vx = awayDir * PHYSICS.WALL_JUMP_HSP;
        p.facing = awayDir;
        p.climbing = false;
        p.hovering = false;
        p.hoverJumpFixTicks = PHYSICS.HOVER_JUMP_FIX_TICKS;
        p.jumpBufferTicks = 0;
        p.wallJumpBufferTicks = 0;
        p.jumpCutApplied = false;
        didWallJump = true;
        emitEvent(state, 'wall_jump', p.x, p.y);
      }

      // 8c. Wall climb / cling
      const wantsWallClimb =
        !didWallJump &&
        p.abilities.climb &&
        !p.grounded &&
        p.onWallDir !== 0 &&
        p.hoverJumpFixTicks <= 0 &&
        p.slingshotFloatTicks <= 0 &&
        (p.stamina > 0 || p.abilities.endless_climb) &&
        (input.moveY < 0 ||
          input.moveX === p.onWallDir ||
          (input.jumpHeld && p.jumpBufferTicks === 0) ||
          (p.climbing && input.moveY !== 0));

      if (wantsWallClimb) {
        p.climbing = true;
        p.hovering = false;
        p.vx = 0;
        if (input.moveY < 0) {
          p.vy = -PHYSICS.WALL_CLIMB_SPEED;
        } else if (input.moveY > 0) {
          p.vy = PHYSICS.WALL_CLIMB_SPEED;
        } else {
          p.vy = 0;
        }
        if (!p.abilities.endless_climb) {
          p.stamina = Math.max(0, p.stamina - 1);
          if (p.stamina <= 0) {
            p.climbing = false;
          }
        }
      } else {
        p.climbing = false;

        // 8d. Horizontal run-ramp, acceleration, friction, deadzone
        if (input.moveX !== 0 && p.hoverJumpFixTicks <= 0) {
          const dir = input.moveX > 0 ? 1 : -1;
          p.facing = dir;

          if (p.vx === 0 || Math.sign(p.vx) === dir) {
            p.runHoldTicks += 1;
            if (p.runHoldTicks <= PHYSICS.RUN_RAMP_TICKS) {
              p.currentMoveCap = PHYSICS.WALK_SP;
            } else {
              p.currentMoveCap = Math.min(
                PHYSICS.RUN_SP,
                p.currentMoveCap + PHYSICS.RUN_RAMP_STEP,
              );
            }
          } else {
            p.runHoldTicks = 0;
            p.currentMoveCap = PHYSICS.WALK_SP;
          }

          const accel = p.healingActive ? PHYSICS.ACCEL * 0.35 : PHYSICS.ACCEL;
          const cap = p.healingActive ? PHYSICS.WALK_SP * 0.45 : p.currentMoveCap;
          p.vx += dir * accel;

          if (Math.abs(p.vx) > cap) {
            if (Math.abs(p.vx) <= cap + accel * 1.1) {
              p.vx = dir * cap;
            } else {
              const decel = p.grounded ? PHYSICS.GROUND_FRICTION : PHYSICS.AIR_FRICTION;
              p.vx = Math.sign(p.vx) * Math.max(cap, Math.abs(p.vx) * decel);
            }
          }

          // Singed Lace: top-speed sprint spawns burning embers behind feet
          if (
            stats.sprintEmbers &&
            p.grounded &&
            Math.abs(p.vx) >= PHYSICS.RUN_SP - 0.5 &&
            state.tick % 8 === 0
          ) {
            const tier = getTrinketTier(state, 'singed_lace');
            spawnPlayerEmber(
              state,
              p.x - dir * 26,
              p.y - 16,
              -dir * 2.2,
              -2.8,
              6 + tier * 3,
              36,
            );
            emitEvent(state, 'trinket_proc', p.x, p.y - 16, undefined, 'singed_lace');
          }
        } else if (p.hoverJumpFixTicks <= 0) {
          p.runHoldTicks = 0;
          p.currentMoveCap = PHYSICS.WALK_SP;
          p.vx *= p.grounded ? PHYSICS.GROUND_FRICTION : PHYSICS.AIR_FRICTION;
          if (Math.abs(p.vx) < PHYSICS.STOP_DEADZONE) {
            p.vx = 0;
          }
        }

        // 8e. One-way platform drop-through (Down + Jump on one-way floor)
        if (
          p.grounded &&
          input.moveY > 0 &&
          input.jumpPressed &&
          isStandingOnlyOnOneWay(room, state, p.x, p.y)
        ) {
          ignoreOneWay = true;
          p.y += 4;
          p.grounded = false;
          p.coyoteTicks = 0;
          p.jumpBufferTicks = 0;
        }

        // 8f. Ground / Coyote Jump
        if (!ignoreOneWay && !didWallJump && p.jumpBufferTicks > 0 && (p.grounded || p.coyoteTicks > 0)) {
          p.vy = PHYSICS.JUMP_IMPULSE;
          p.grounded = false;
          p.coyoteTicks = 0;
          p.jumpBufferTicks = 0;
          p.jumpCutApplied = false;
          p.hoverDelayTicks = PHYSICS.HOVER_DELAY_TICKS;
          emitEvent(state, 'jump', p.x, p.y);
        }

        // 8g. Variable jump height cut (applied once on jump release while rising)
        if (
          input.jumpReleased &&
          p.vy < 0 &&
          !p.jumpCutApplied &&
          p.slingshotFloatTicks <= 0
        ) {
          p.vy *= PHYSICS.CUT_JUMP;
          p.jumpCutApplied = true;
        }

        // 8h. Gravity, Wind Ride, Bubble Flight, Hover, Wall Slide
        const grv =
          p.slingshotFloatTicks > 0 ? PHYSICS.SLINGSHOT_FLOAT_GRV : PHYSICS.GRV;
        p.vy += grv;

        // Wind Ride (hold jump inside TILE.WIND_UP draft)
        if (p.abilities.wind_ride && p.inWind && input.jumpHeld) {
          p.vy = Math.max(PHYSICS.WIND_MAX_UP_VSP, p.vy - grv + PHYSICS.WIND_UP_ACCEL);
          p.hovering = false;
        }

        // Bubble Flight (active after bouncing on a bubble)
        if (p.bubbleFlightTicks > 0) {
          if (input.jumpHeld) {
            p.vy = Math.max(-10.5, p.vy - 1.15);
          } else if (p.vy > 2.2) {
            p.vy = 2.2;
          }
        }

        // Hover (hold jump midair after hoverDelayTicks -> clamps descent)
        if (
          p.abilities.hover &&
          !p.grounded &&
          input.jumpHeld &&
          p.vy >= 0 &&
          p.hoverJumpFixTicks <= 0 &&
          !(p.abilities.wind_ride && p.inWind)
        ) {
          if (p.hoverDelayTicks > 0) {
            p.hoverDelayTicks -= 1;
            p.hovering = false;
          } else if (p.hoverTicksLeft > 0) {
            p.hovering = true;
            p.hoverTicksLeft -= 1;
            p.vy = Math.min(p.vy, PHYSICS.HOVER_MAX_VSP);
          } else {
            p.hovering = false;
          }
        } else {
          p.hovering = false;
          if (!input.jumpHeld) {
            p.hoverDelayTicks = PHYSICS.HOVER_DELAY_TICKS;
          }
        }

        // Gentle wall slide when pressing toward wall while falling
        if (
          p.abilities.climb &&
          !p.grounded &&
          p.onWallDir !== 0 &&
          p.vy > PHYSICS.WALL_SLIDE_MAX_VSP &&
          input.moveX === p.onWallDir
        ) {
          p.vy = PHYSICS.WALL_SLIDE_MAX_VSP;
        }
      }
    }
  }

  // -------------------------------------------------------------------------
  // 9. Velocity Clamps (`Player_Clamp_Speed`)
  // -------------------------------------------------------------------------
  if (p.vx > PHYSICS.MAX_HSP) p.vx = PHYSICS.MAX_HSP;
  else if (p.vx < -PHYSICS.MAX_HSP) p.vx = -PHYSICS.MAX_HSP;

  if (p.vy < PHYSICS.MIN_VSP) p.vy = PHYSICS.MIN_VSP;
  else if (p.vy > PHYSICS.MAX_VSP) p.vy = PHYSICS.MAX_VSP;

  // -------------------------------------------------------------------------
  // 10. Swept Grid Collision & Sensor Reactions
  // -------------------------------------------------------------------------
  const activeH = p.slideTicks > 0 ? PHYSICS.PLAYER_SLIDE_H : PHYSICS.PLAYER_H;
  const wasInWater = p.inWater;
  const wasSlamming = p.slamming;

  const res = moveEntitySwept(room, state, p, PHYSICS.PLAYER_W / 2, activeH, {
    ignoreOneWay,
    isPlayer: true,
  });

  p.grounded = res.grounded;
  p.onWallDir = res.wallDir;
  p.onNet = res.onNet;
  p.inWater = res.inWater;
  p.inWind = res.inWind;

  if (!wasInWater && p.inWater) {
    emitEvent(state, 'water_splash', p.x, p.y);
  }

  if (res.hitCeiling && p.soaring) {
    p.soaring = false;
  }

  if (!p.onNet && p.onWallDir === 0) {
    p.climbing = false;
  }

  // Slam impact & optional Soar launch
  if (wasSlamming && res.grounded) {
    handleSlamLanding(state, room, input, stats.slamEmberShockwave);
  }

  // Footstep event
  if (p.grounded && Math.abs(p.vx) > 2.5 && p.slideTicks <= 0 && state.tick % 16 === 0) {
    emitEvent(state, 'footstep', p.x, p.y);
  }

  // Bounce pad launch
  if (res.hitBouncePad) {
    p.vy = Math.max(PHYSICS.MIN_VSP, PHYSICS.JUMP_IMPULSE * 1.12);
    p.grounded = false;
    p.slamming = false;
    p.jumpCutApplied = false;
    p.stamina = PHYSICS.STAMINA_MAX;
    p.hoverTicksLeft = getMaxHoverTicks(state, stats.hoverBonusTicks);
    emitEvent(state, 'slingshot_spring', p.x, p.y, undefined, 'bounce_pad');
  }

  // Bubble Flight bounce (check room bubbles directly so physics is self-contained)
  for (let i = 0; i < state.bubbles.length; i++) {
    const bub = state.bubbles[i];
    if (bub.respawnTicks > 0) continue;
    const dist = Math.hypot(p.x - bub.x, p.y - activeH * 0.5 - bub.y);
    if (dist <= 64 && p.vy >= -4) {
      bub.respawnTicks = 120;
      p.vy = PHYSICS.BUBBLE_BOUNCE_VSP;
      p.bubbleFlightTicks = PHYSICS.BUBBLE_FLIGHT_TICKS;
      p.grounded = false;
      p.slamming = false;
      p.jumpCutApplied = false;
      p.stamina = PHYSICS.STAMINA_MAX;
      p.hoverTicksLeft = getMaxHoverTicks(state, stats.hoverBonusTicks);
      emitEvent(state, 'jump', bub.x, bub.y, undefined, 'bubble');
      break;
    }
  }

  // Spike hazard damage
  if (res.hitSpike) {
    const tookHit = damagePlayer(state, PHYSICS.SPIKE_DAMAGE, -p.facing, 'spike');
    if (tookHit) {
      p.vy = -16;
      p.grounded = false;
    }
  }
}
