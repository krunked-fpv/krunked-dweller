import {
  PHYSICS,
  TILE,
  type EnemyState,
  type InputFrame,
  type RoomDef,
  type SimState,
} from '../contracts/index.ts';
import { BOSS_MAP } from '../data/bosses.ts';
import { ENEMY_MAP } from '../data/enemies.ts';
import { breakWallTile, checkAabbOverlap, checkPointSolid, getTileAt } from './collision.ts';
import { onBossDefeatedInMode } from './modes.ts';
import { emitEvent } from './physics.ts';
import { computeTrinketStats, getTrinketTier, type TrinketComputedStats } from './trinkets.ts';

const BOSS_HIT_SENTINEL_ID = -999;

function addVesselCharge(state: SimState, amount: number): void {
  const maxCharge = Math.max(1, state.player.maxVesselSlots) * PHYSICS.VESSEL_MAX_CHARGE;
  state.player.vesselCharge = Math.min(maxCharge, state.player.vesselCharge + amount);
}

function getDifficultyDamageScale(difficulty: SimState['difficulty']): number {
  if (difficulty === 'EASY') return 0.75;
  if (difficulty === 'HARD') return 1.35;
  return 1.0;
}

function completeOilVialHeal(state: SimState, stats: TrinketComputedStats): void {
  const p = state.player;
  p.oilVials = Math.max(0, p.oilVials - 1);

  const healAmt = Math.round(p.maxHp * PHYSICS.OIL_VIAL_HEAL_FRAC);
  const overheal = Math.max(0, p.hp + healAmt - p.maxHp);
  p.hp = Math.min(p.maxHp, p.hp + healAmt);

  let buffTicks = PHYSICS.RELIGHT_BUFF_TICKS;
  if (stats.overhealExtendsBuff && overheal > 0) {
    const tier = getTrinketTier(state, 'prism_shard');
    buffTicks += Math.round(overheal * (4 + tier * 2));
    emitEvent(state, 'trinket_proc', p.x, p.y - 72, overheal, 'prism_shard');
  }
  p.relightBuffTicks = Math.max(p.relightBuffTicks, buffTicks);

  if (stats.postHealInvulnTicks > 0) {
    p.hurtInvulnTicks = Math.max(p.hurtInvulnTicks, stats.postHealInvulnTicks);
    emitEvent(state, 'trinket_proc', p.x, p.y - 72, stats.postHealInvulnTicks, 'tallow_stub');
  }

  if (stats.healRefillsVessel) {
    const tier = getTrinketTier(state, 'tiny_hex_idol');
    const refill =
      tier >= 3
        ? Math.max(1, p.maxVesselSlots) * PHYSICS.VESSEL_MAX_CHARGE
        : tier === 2
          ? 100
          : 60;
    addVesselCharge(state, refill);
    emitEvent(state, 'trinket_proc', p.x, p.y - 72, refill, 'tiny_hex_idol');
  }

  p.healingActive = false;
  p.healProgress = 0;
  p.healBarrierActive = false;
  emitEvent(state, 'heal_success', p.x, p.y - 72, healAmt);
}

function stepOilVialHealing(
  state: SimState,
  input: InputFrame,
  stats: TrinketComputedStats,
): void {
  const p = state.player;
  if (!p.abilities.oil_vial) {
    p.healingActive = false;
    p.healProgress = 0;
    p.healBarrierActive = false;
    return;
  }

  const holdMode = state.assist.healingMode === 'HOLD_TO_HEAL';

  // Reset post-fizzle lock once heal button is released
  if (!p.healingActive && !input.healHeld && p.healProgress > 0) {
    p.healProgress = 0;
  }

  // Start channeling
  const canStart =
    !p.healingActive &&
    p.oilVials > 0 &&
    p.slideTicks <= 0 &&
    !p.slamming &&
    !p.soaring &&
    p.attackTicks <= 0;

  if (canStart && (input.healPressed || (input.healHeld && p.healProgress === 0))) {
    p.healingActive = true;
    p.healProgress = 0;
    p.healBarrierActive = stats.healBarrier;
    emitEvent(state, 'heal_start', p.x, p.y - 72);
  }

  if (!p.healingActive) {
    p.healBarrierActive = false;
    return;
  }

  p.healBarrierActive = stats.healBarrier;

  if (holdMode) {
    if (input.healHeld) {
      p.healProgress = Math.min(1, p.healProgress + 1 / PHYSICS.HEAL_CHANNEL_TICKS);
      if (p.healProgress >= 1) {
        completeOilVialHeal(state, stats);
      }
    } else {
      // Released before completion in HOLD_TO_HEAL: fizzle cleanly without losing vial
      p.healingActive = false;
      p.healProgress = 0;
      p.healBarrierActive = false;
      emitEvent(state, 'heal_fail', p.x, p.y - 72);
    }
    return;
  }

  // DEFAULT active-reload mode
  const zoneStart = Math.max(0.1, PHYSICS.HEAL_ZONE_START - stats.healZoneHalfWidthBonus);
  const zoneEnd = Math.min(0.95, PHYSICS.HEAL_ZONE_END + stats.healZoneHalfWidthBonus);

  if (input.healReleased || !input.healHeld) {
    if (p.healProgress >= zoneStart && p.healProgress <= zoneEnd) {
      completeOilVialHeal(state, stats);
    } else {
      p.healingActive = false;
      p.healProgress = 0;
      p.healBarrierActive = false;
      emitEvent(state, 'heal_fail', p.x, p.y - 72);
    }
    return;
  }

  p.healProgress += 1 / PHYSICS.HEAL_CHANNEL_TICKS;
  if (p.healProgress >= 1) {
    // Overshot strike zone without releasing
    p.healingActive = false;
    p.healProgress = 1;
    p.healBarrierActive = false;
    emitEvent(state, 'heal_fail', p.x, p.y - 72);
  }
}

function stepFlamingVessels(
  state: SimState,
  room: RoomDef,
  stats: TrinketComputedStats,
): void {
  const p = state.player;

  for (let i = state.vessels.length - 1; i >= 0; i--) {
    const v = state.vessels[i];
    v.lifeTicks -= 1;

    // Batted bottles streak almost flat; tossed bottles follow normal arc gravity
    v.vy += v.batted ? PHYSICS.VESSEL_GRAVITY * 0.25 : PHYSICS.VESSEL_GRAVITY;

    // Ember Phial drops fiery embers mid-flight
    if (stats.vesselEmberTrail) {
      v.emberTimer += 1;
      if (v.emberTimer >= 7) {
        v.emberTimer = 0;
        const tier = getTrinketTier(state, 'ember_phial');
        state.projectiles.push({
          id: state.nextEntityId++,
          fromPlayer: true,
          kind: 'ember',
          x: v.x,
          y: v.y,
          vx: v.vx * 0.15,
          vy: 1.5,
          radius: 15,
          damage: Math.max(1, Math.round((7 + tier * 3) * state.assist.attackMultiplier)),
          lifeTicks: 40,
          tint: '#ff7b29',
        });
      }
    }

    const computeDmg = (): number => {
      let dmg = PHYSICS.BASE_VESSEL_DMG * stats.vesselDamageMult * v.bounceDamageMult;
      if (v.batted) dmg *= PHYSICS.VESSEL_BATTED_MULT;
      if (v.slingshotBoosted) dmg *= 1.15;
      if (p.relightBuffTicks > 0) dmg *= PHYSICS.RELIGHT_BUFF_MULT;
      dmg *= state.assist.attackMultiplier;
      return Math.max(1, Math.round(dmg));
    };

    const steps = Math.max(1, Math.ceil(Math.max(Math.abs(v.vx), Math.abs(v.vy)) / 16));
    const stepVx = v.vx / steps;
    const stepVy = v.vy / steps;
    let exploded = false;

    for (let s = 0; s < steps; s++) {
      const nx = v.x + stepVx;
      const ny = v.y + stepVy;

      // Direct enemy collision
      for (let ei = 0; ei < state.enemies.length; ei++) {
        const e = state.enemies[ei];
        if (!e.alive) continue;
        if (checkAabbOverlap(nx - 22, ny - 22, 44, 44, e.x - e.w / 2, e.y - e.h, e.w, e.h)) {
          v.x = nx;
          v.y = ny;
          explodeFlamingVessel(state, room, v.x, v.y, computeDmg(), PHYSICS.VESSEL_AOE_RADIUS);
          exploded = true;
          break;
        }
      }
      if (exploded) break;

      // Direct boss collision
      const b = state.boss;
      if (b && b.active && !b.defeated) {
        if (checkAabbOverlap(nx - 22, ny - 22, 44, 44, b.x - b.w / 2, b.y - b.h, b.w, b.h)) {
          v.x = nx;
          v.y = ny;
          explodeFlamingVessel(state, room, v.x, v.y, computeDmg(), PHYSICS.VESSEL_AOE_RADIUS);
          exploded = true;
          break;
        }
      }

      // Solid wall / breakable wall collision
      if (checkPointSolid(room, state, nx, ny)) {
        const col = Math.floor(nx / PHYSICS.TILE_SIZE);
        const row = Math.floor(ny / PHYSICS.TILE_SIZE);
        const tile = getTileAt(room, state, col, row);

        if (tile !== TILE.BREAKABLE && v.bouncesLeft > 0) {
          const hitX = checkPointSolid(room, state, nx, v.y);
          const hitY = checkPointSolid(room, state, v.x, ny);
          if (hitX) v.vx = -v.vx * 0.8;
          if (hitY || !hitX) v.vy = -v.vy * 0.78;
          v.bouncesLeft -= 1;
          v.bounceDamageMult += stats.vesselBounceMultStep;
          emitEvent(state, 'trinket_proc', v.x, v.y, v.bouncesLeft, 'tin_cap');
          break;
        } else {
          explodeFlamingVessel(state, room, nx, ny, computeDmg(), PHYSICS.VESSEL_AOE_RADIUS);
          exploded = true;
          break;
        }
      }

      v.x = nx;
      v.y = ny;
    }

    if (exploded) {
      state.vessels.splice(i, 1);
      continue;
    }

    if (v.lifeTicks <= 0) {
      explodeFlamingVessel(state, room, v.x, v.y, computeDmg(), PHYSICS.VESSEL_AOE_RADIUS);
      state.vessels.splice(i, 1);
    }
  }
}

function stepOrbitingNeedles(state: SimState, stats: TrinketComputedStats): void {
  if (stats.orbitingNeedles <= 0) return;
  const p = state.player;
  const tier = getTrinketTier(state, 'gilt_needle');
  const needleDmg = Math.max(1, Math.round((8 + tier * 4) * state.assist.attackMultiplier));
  const cx = p.x;
  const cy = p.y - PHYSICS.PLAYER_H * 0.5;
  const orbitR = 96;

  for (let i = 0; i < stats.orbitingNeedles; i++) {
    const angle = state.tick * 0.11 + (i * Math.PI * 2) / stats.orbitingNeedles;
    const nx = cx + Math.cos(angle) * orbitR;
    const ny = cy + Math.sin(angle) * orbitR;

    // Intercept incoming enemy projectiles
    for (let pi = state.projectiles.length - 1; pi >= 0; pi--) {
      const pr = state.projectiles[pi];
      if (pr.fromPlayer || pr.kind === 'lightbeam') continue;
      if (Math.hypot(pr.x - nx, pr.y - ny) <= pr.radius + 22) {
        state.projectiles.splice(pi, 1);
        emitEvent(state, 'trinket_proc', nx, ny, undefined, 'gilt_needle');
      }
    }

    // Periodic contact damage to enemies & boss
    if ((state.tick + i * 5) % 15 === 0) {
      for (let ei = 0; ei < state.enemies.length; ei++) {
        const e = state.enemies[ei];
        if (!e.alive) continue;
        if (checkAabbOverlap(nx - 22, ny - 22, 44, 44, e.x - e.w / 2, e.y - e.h, e.w, e.h)) {
          damageEnemy(state, e, needleDmg, e.x >= p.x ? 1 : -1);
          emitEvent(state, 'trinket_proc', nx, ny, needleDmg, 'gilt_needle');
        }
      }

      const b = state.boss;
      if (b && b.active && !b.defeated) {
        if (checkAabbOverlap(nx - 22, ny - 22, 44, 44, b.x - b.w / 2, b.y - b.h, b.w, b.h)) {
          damageBoss(state, needleDmg);
          emitEvent(state, 'trinket_proc', nx, ny, needleDmg, 'gilt_needle');
        }
      }
    }
  }
}

function stepProjectiles(state: SimState, room: RoomDef): void {
  const p = state.player;
  const activeH = p.slideTicks > 0 ? PHYSICS.PLAYER_SLIDE_H : PHYSICS.PLAYER_H;

  for (let i = state.projectiles.length - 1; i >= 0; i--) {
    const pr = state.projectiles[i];
    pr.lifeTicks -= 1;

    if (pr.kind === 'ember') {
      pr.vy += 0.28;
    }

    pr.x += pr.vx;
    pr.y += pr.vy;

    // Wall impact
    if (pr.kind === 'torpedo') {
      if (checkPointSolid(room, state, pr.x, pr.y)) {
        explodeFlamingVessel(state, room, pr.x, pr.y, pr.damage, 180);
        state.projectiles.splice(i, 1);
        continue;
      }
    } else if (
      pr.kind !== 'shockwave' &&
      pr.kind !== 'lightbeam' &&
      checkPointSolid(room, state, pr.x, pr.y)
    ) {
      state.projectiles.splice(i, 1);
      continue;
    }

    let consumed = false;

    if (pr.fromPlayer) {
      // Check enemies
      for (let ei = 0; ei < state.enemies.length; ei++) {
        const e = state.enemies[ei];
        if (!e.alive) continue;
        if (
          checkAabbOverlap(
            pr.x - pr.radius,
            pr.y - pr.radius,
            pr.radius * 2,
            pr.radius * 2,
            e.x - e.w / 2,
            e.y - e.h,
            e.w,
            e.h,
          )
        ) {
          if (pr.kind === 'torpedo') {
            explodeFlamingVessel(state, room, pr.x, pr.y, pr.damage, 180);
            consumed = true;
            break;
          }
          damageEnemy(state, e, pr.damage, pr.vx >= 0 ? 1 : -1);
          if (pr.kind === 'ember') {
            e.burnTicks = Math.max(e.burnTicks, 90);
          }
          if (!pr.pierce) {
            consumed = true;
            break;
          }
        }
      }

      // Check boss
      const b = state.boss;
      if (!consumed && b && b.active && !b.defeated) {
        if (
          checkAabbOverlap(
            pr.x - pr.radius,
            pr.y - pr.radius,
            pr.radius * 2,
            pr.radius * 2,
            b.x - b.w / 2,
            b.y - b.h,
            b.w,
            b.h,
          )
        ) {
          if (pr.kind === 'torpedo') {
            explodeFlamingVessel(state, room, pr.x, pr.y, pr.damage, 180);
            consumed = true;
          } else {
            damageBoss(state, pr.damage);
            if (!pr.pierce) {
              consumed = true;
            }
          }
        }
      }
    } else {
      // Enemy / boss projectile vs player
      if (
        checkAabbOverlap(
          pr.x - pr.radius,
          pr.y - pr.radius,
          pr.radius * 2,
          pr.radius * 2,
          p.x - PHYSICS.PLAYER_W / 2,
          p.y - activeH,
          PHYSICS.PLAYER_W,
          activeH,
        )
      ) {
        damagePlayer(state, pr.damage, pr.vx >= 0 ? 1 : -1, pr.kind);
        if (!pr.pierce) {
          consumed = true;
        }
      }
    }

    if (consumed || pr.lifeTicks <= 0) {
      state.projectiles.splice(i, 1);
    }
  }
}

export function stepPlayerCombat(state: SimState, room: RoomDef, input: InputFrame): void {
  const p = state.player;
  const stats = computeTrinketStats(state);

  if (p.attackCooldownTicks > 0) {
    p.attackCooldownTicks -= 1;
  }

  // -------------------------------------------------------------------------
  // 1. Step Active Flaming Vessels, Orbiting Needles & Projectiles first so
  //    freshly tossed/batted vessels keep exact launch velocity on impact/hitstop
  // -------------------------------------------------------------------------
  stepFlamingVessels(state, room, stats);
  stepOrbitingNeedles(state, stats);
  stepProjectiles(state, room);

  // -------------------------------------------------------------------------
  // 2. Initiate 4-directional Matchstick Melee
  // -------------------------------------------------------------------------
  if (
    p.attackBufferTicks > 0 &&
    p.attackCooldownTicks <= 0 &&
    p.attackTicks <= 0 &&
    p.abilities.matchstick &&
    !p.slamming &&
    !p.ridingWaterVessel &&
    !(p.onNet && p.climbing)
  ) {
    p.attackBufferTicks = 0;
    p.attackTicks = PHYSICS.ATTACK_DURATION_TICKS;
    p.attackCooldownTicks = PHYSICS.ATTACK_COOLDOWN_TICKS;
    p.attackCombo = p.attackCombo === 0 ? 1 : 0;
    p.attackHitIds = [];

    if (input.moveY < 0) {
      p.attackDirX = 0;
      p.attackDirY = -1;
    } else if (input.moveY > 0 && !p.grounded) {
      p.attackDirX = 0;
      p.attackDirY = 1;
    } else {
      p.attackDirX = p.facing;
      p.attackDirY = 0;
    }

    // Swinging cancels active heal channel
    if (p.healingActive) {
      p.healingActive = false;
      p.healProgress = 0;
      p.healBarrierActive = false;
    }

    emitEvent(
      state,
      'slash',
      p.x + p.attackDirX * 64,
      p.y - PHYSICS.PLAYER_H * 0.5 + p.attackDirY * 56,
    );
  }

  // -------------------------------------------------------------------------
  // 3. Active Melee Slash Hitbox (Enemies, Boss, Midair Vessel Batting, Pogo)
  // -------------------------------------------------------------------------
  if (p.attackTicks > 0) {
    // Recompute stats with active attackDirY (for barbed_hook pogo scaling)
    const swingStats = computeTrinketStats(state);
    const rx = PHYSICS.ATTACK_RANGE_X * swingStats.attackReachMult;
    const ry = PHYSICS.ATTACK_RANGE_Y * swingStats.attackReachMult;
    const cx = p.x;
    const cy = p.y - PHYSICS.PLAYER_H * 0.5;

    let hx: number;
    let hy: number;
    let hw: number;
    let hh: number;

    if (p.attackDirX !== 0) {
      hx = p.attackDirX > 0 ? cx : cx - rx;
      hy = cy - ry * 0.55;
      hw = rx;
      hh = ry * 1.1;
    } else if (p.attackDirY < 0) {
      hx = cx - rx * 0.6;
      hy = cy - ry * 1.05;
      hw = rx * 1.2;
      hh = ry;
    } else {
      hx = cx - rx * 0.6;
      hy = cy + 8;
      hw = rx * 1.2;
      hh = ry * 1.05;
    }

    let rawDmg = (PHYSICS.BASE_ATTACK_DMG + swingStats.flatAttackBonus) * swingStats.attackDamageMult;
    if (p.relightBuffTicks > 0) {
      rawDmg *= PHYSICS.RELIGHT_BUFF_MULT;
    }
    if (swingStats.hairPinReady) {
      const bpTier = getTrinketTier(state, 'briar_pin');
      rawDmg *= bpTier >= 3 ? 2.5 : bpTier === 2 ? 2.25 : 2.0;
    }
    rawDmg *= state.assist.attackMultiplier;
    const finalDmg = Math.max(1, Math.round(rawDmg));

    let didPogoHit = false;
    let triggeredBriarPin = false;

    // 3a. Enemies
    for (let i = 0; i < state.enemies.length; i++) {
      const e = state.enemies[i];
      if (!e.alive || p.attackHitIds.includes(e.id)) continue;
      if (checkAabbOverlap(hx, hy, hw, hh, e.x - e.w / 2, e.y - e.h, e.w, e.h)) {
        p.attackHitIds.push(e.id);
        const knockDir = p.attackDirX !== 0 ? p.attackDirX : e.x >= p.x ? 1 : -1;
        damageEnemy(state, e, finalDmg, knockDir);
        addVesselCharge(state, PHYSICS.VESSEL_CHARGE_PER_HIT * swingStats.vesselChargeMult);
        state.hitstopTicks = Math.max(state.hitstopTicks, PHYSICS.HITSTOP_TICKS);
        if (swingStats.hairPinReady) triggeredBriarPin = true;
        if (p.attackDirY > 0) didPogoHit = true;
      }
    }

    // 3b. Boss
    const b = state.boss;
    if (b && b.active && !b.defeated && !p.attackHitIds.includes(BOSS_HIT_SENTINEL_ID)) {
      if (checkAabbOverlap(hx, hy, hw, hh, b.x - b.w / 2, b.y - b.h, b.w, b.h)) {
        p.attackHitIds.push(BOSS_HIT_SENTINEL_ID);
        damageBoss(state, finalDmg);
        addVesselCharge(state, PHYSICS.VESSEL_CHARGE_PER_HIT * swingStats.vesselChargeMult);
        state.hitstopTicks = Math.max(state.hitstopTicks, PHYSICS.HITSTOP_TICKS);
        if (swingStats.hairPinReady) triggeredBriarPin = true;
        if (p.attackDirY > 0) didPogoHit = true;
      }
    }

    if (triggeredBriarPin) {
      emitEvent(state, 'trinket_proc', p.x, p.y - 72, finalDmg, 'briar_pin');
    }

    // 3c. Midair Flaming Vessel Batting!
    for (let i = 0; i < state.vessels.length; i++) {
      const v = state.vessels[i];
      if (v.batted) continue;
      if (checkAabbOverlap(hx, hy, hw, hh, v.x - 36, v.y - 36, 72, 72)) {
        const batDir = p.attackDirX !== 0 ? p.attackDirX : p.facing;
        v.vx = batDir * PHYSICS.VESSEL_BAT_VX;
        v.vy = PHYSICS.VESSEL_BAT_VY;
        v.batted = true;
        v.lifeTicks = Math.max(v.lifeTicks, 150);
        state.hitstopTicks = Math.max(state.hitstopTicks, PHYSICS.HITSTOP_TICKS);
        emitEvent(state, 'vessel_bat', v.x, v.y);
      }
    }

    // 3d. Downward pogo-slash off spikes
    if (p.attackDirY > 0 && !didPogoHit && !p.attackHitIds.includes(-998)) {
      const ts = PHYSICS.TILE_SIZE;
      const c0 = Math.floor(hx / ts);
      const c1 = Math.floor((hx + hw) / ts);
      const r0 = Math.floor(hy / ts);
      const r1 = Math.floor((hy + hh) / ts);
      for (let r = r0; r <= r1 && !didPogoHit; r++) {
        for (let c = c0; c <= c1; c++) {
          if (getTileAt(room, state, c, r) === TILE.SPIKE) {
            p.attackHitIds.push(-998);
            didPogoHit = true;
            break;
          }
        }
      }
    }

    if (didPogoHit) {
      p.vy = PHYSICS.POGO_BOUNCE_VSP;
      p.grounded = false;
      p.jumpCutApplied = false;
      p.stamina = PHYSICS.STAMINA_MAX;
    }

    p.attackTicks -= 1;
    if (p.attackTicks <= 0) {
      p.ticksSinceAttack = 0;
    }
  }

  // -------------------------------------------------------------------------
  // 4. Special Action: Torpedo (in Water Vessel) OR Flaming Vessel Toss
  // -------------------------------------------------------------------------
  if (input.specialPressed) {
    if (p.ridingWaterVessel && p.torpedoUnlocked && p.torpedoCooldownTicks <= 0) {
      p.torpedoCooldownTicks = PHYSICS.TORPEDO_COOLDOWN_TICKS;
      const tx = p.x + p.facing * 48;
      const ty = p.y - 44;
      state.projectiles.push({
        id: state.nextEntityId++,
        fromPlayer: true,
        kind: 'torpedo',
        x: tx,
        y: ty,
        vx: p.facing * PHYSICS.TORPEDO_SPEED,
        vy: 0,
        radius: 26,
        damage: Math.max(1, Math.round(PHYSICS.TORPEDO_DMG * state.assist.attackMultiplier)),
        lifeTicks: 150,
        tint: '#5eead4',
      });
      emitEvent(state, 'torpedo_fire', tx, ty);
    } else if (
      !p.ridingWaterVessel &&
      p.abilities.flaming_vessel &&
      p.vesselCharge >= PHYSICS.VESSEL_MAX_CHARGE
    ) {
      p.vesselCharge = Math.max(0, p.vesselCharge - PHYSICS.VESSEL_MAX_CHARGE);
      const vx = stats.vesselSlingshot
        ? p.facing * PHYSICS.VESSEL_TOSS_VX * 1.75
        : p.facing * PHYSICS.VESSEL_TOSS_VX;
      const vy = stats.vesselSlingshot
        ? PHYSICS.VESSEL_TOSS_VY * 0.65
        : PHYSICS.VESSEL_TOSS_VY;
      const startX = p.x + p.facing * 32;
      const startY = p.y - PHYSICS.PLAYER_H * 0.6;
      state.vessels.push({
        id: state.nextEntityId++,
        x: startX,
        y: startY,
        vx,
        vy,
        batted: false,
        bouncesLeft: stats.vesselExtraBounces,
        bounceDamageMult: 1.0,
        slingshotBoosted: stats.vesselSlingshot,
        lifeTicks: 180,
        emberTimer: 0,
      });
      emitEvent(state, 'vessel_throw', startX, startY);
    }
  }

  // -------------------------------------------------------------------------
  // 5. Oil Vial Active-Reload Healing
  // -------------------------------------------------------------------------
  stepOilVialHealing(state, input, stats);
}

export function damagePlayer(
  state: SimState,
  rawAmount: number,
  knockDirX: number,
  sourceTag?: string,
): boolean {
  const p = state.player;
  if (
    p.godMode ||
    p.hurtInvulnTicks > 0 ||
    p.slideInvulnTicks > 0 ||
    rawAmount <= 0 ||
    state.screen !== 'PLAYING'
  ) {
    return false;
  }

  const stats = computeTrinketStats(state);

  // Silver Ladle: protective heal barrier absorbs hit while channeling
  if (p.healBarrierActive) {
    p.healBarrierActive = false;
    p.hurtInvulnTicks = 24;
    emitEvent(state, 'trinket_proc', p.x, p.y - 72, undefined, 'silver_ladle');
    return false;
  }

  let scaled = rawAmount * getDifficultyDamageScale(state.difficulty) * state.assist.damageReceivedMultiplier;
  if (sourceTag === 'spike') {
    scaled *= stats.spikeDamageMult;
  }
  const finalDmg = Math.max(1, Math.round(scaled));

  // Cobalt Ribbon: auto-spend an Oil Vial to prevent lethal damage
  if (p.hp - finalDmg <= 0 && stats.deathSaveRibbon && p.oilVials > 0) {
    p.oilVials -= 1;
    p.hp = Math.max(1, Math.round(p.maxHp * PHYSICS.OIL_VIAL_HEAL_FRAC));
    p.hurtInvulnTicks = PHYSICS.PLAYER_HURT_INVULN_TICKS * 2;
    p.hitFlashTicks = PHYSICS.HIT_FLASH_TICKS;
    p.healingActive = false;
    p.healProgress = 0;
    p.healBarrierActive = false;
    state.screenShakeTicks = Math.max(state.screenShakeTicks, 10);
    state.screenShakeIntensity = Math.max(state.screenShakeIntensity, 10);
    emitEvent(state, 'trinket_proc', p.x, p.y - 72, p.hp, 'cobalt_ribbon');
    emitEvent(state, 'heal_success', p.x, p.y - 72, p.hp);
    return true;
  }

  p.hp = Math.max(0, p.hp - finalDmg);
  p.hurtInvulnTicks = PHYSICS.PLAYER_HURT_INVULN_TICKS;
  p.hitFlashTicks = PHYSICS.HIT_FLASH_TICKS;
  p.noHitKillStreak = 0;
  p.healingActive = false;
  p.healProgress = 0;
  p.healBarrierActive = false;
  p.climbing = false;
  p.slamming = false;
  p.soaring = false;

  state.modeState.deathmatchTookDamage = true;

  const dir = knockDirX >= 0 ? 1 : -1;
  p.vx = dir * 9;
  p.vy = Math.min(p.vy, -11);

  state.hitstopTicks = Math.max(state.hitstopTicks, PHYSICS.HITSTOP_TICKS);
  state.screenShakeTicks = Math.max(state.screenShakeTicks, 10);
  state.screenShakeIntensity = Math.max(state.screenShakeIntensity, 10);
  emitEvent(state, 'player_hurt', p.x, p.y - 72, finalDmg, sourceTag);

  // Bone Keychain: radial ember barrage on hurt
  if (stats.hitEmberCount > 0) {
    const tier = getTrinketTier(state, 'bone_keychain');
    for (let i = 0; i < stats.hitEmberCount; i++) {
      const ang = (i * Math.PI * 2) / stats.hitEmberCount;
      state.projectiles.push({
        id: state.nextEntityId++,
        fromPlayer: true,
        kind: 'ember',
        x: p.x,
        y: p.y - 72,
        vx: Math.cos(ang) * 11,
        vy: Math.sin(ang) * 11 - 2,
        radius: 16,
        damage: Math.max(1, Math.round((8 + tier * 4) * state.assist.attackMultiplier)),
        lifeTicks: 42,
        tint: '#ff9233',
      });
    }
    emitEvent(state, 'trinket_proc', p.x, p.y - 72, stats.hitEmberCount, 'bone_keychain');
  }

  if (p.hp <= 0) {
    emitEvent(state, 'player_die', p.x, p.y - 72);
    state.screen = 'GAME_OVER';
  }

  return true;
}

export function damageEnemy(
  state: SimState,
  enemy: EnemyState,
  amount: number,
  knockDirX: number,
): void {
  if (!enemy.alive || amount <= 0) return;

  const dmg = Math.max(1, Math.round(amount));
  enemy.hp = Math.max(0, enemy.hp - dmg);
  enemy.hitFlashTicks = PHYSICS.HIT_FLASH_TICKS;
  enemy.vx = (knockDirX >= 0 ? 1 : -1) * 7.5;
  if (enemy.grounded) {
    enemy.vy = -5.5;
  }

  emitEvent(state, 'hit', enemy.x, enemy.y - enemy.h * 0.5, dmg);

  if (enemy.hp <= 0) {
    enemy.alive = false;
    state.player.noHitKillStreak += 1;

    const stats = computeTrinketStats(state);
    const baseSparks = ENEMY_MAP[enemy.archetype]?.sparkDrop ?? 6;
    const totalSparks = Math.max(
      1,
      Math.round(baseSparks * stats.sparkDropMult) + stats.extraSparkFlat,
    );
    state.player.sparks += totalSparks;

    emitEvent(state, 'enemy_die', enemy.x, enemy.y - enemy.h * 0.5, totalSparks, enemy.archetype);

    // Twined Nails: slain enemy bursts in shrapnel explosion damaging nearby foes
    if (stats.deathExplosionDmg > 0) {
      const blastDmg = Math.max(
        1,
        Math.round(stats.deathExplosionDmg * state.assist.attackMultiplier),
      );
      const ex = enemy.x;
      const ey = enemy.y - enemy.h * 0.5;
      emitEvent(state, 'trinket_proc', ex, ey, blastDmg, 'twined_nails');

      for (let i = 0; i < state.enemies.length; i++) {
        const other = state.enemies[i];
        if (!other.alive || other.id === enemy.id) continue;
        const dist = Math.hypot(other.x - ex, other.y - other.h * 0.5 - ey);
        if (dist <= 185) {
          damageEnemy(state, other, blastDmg, other.x >= ex ? 1 : -1);
        }
      }
      const b = state.boss;
      if (b && b.active && !b.defeated) {
        const dist = Math.hypot(b.x - ex, b.y - b.h * 0.5 - ey);
        if (dist <= 185 + Math.max(b.w, b.h) * 0.35) {
          damageBoss(state, blastDmg);
        }
      }
    }
  }
}

function getBossPhaseThresholds(bossId: SimState['boss'] extends infer B ? B extends { id: infer I } ? I : never : never, maxHp: number): number[] {
  const def = BOSS_MAP[bossId];
  if (def && Array.isArray(def.phaseThresholds) && def.phaseThresholds.length > 0) {
    return def.phaseThresholds;
  }
  if (bossId === 'briar_warden') return [155];
  if (bossId === 'briar_empress') return [600, 400, 200];
  return [Math.round(maxHp * 0.5)];
}

export function damageBoss(state: SimState, amount: number): void {
  const boss = state.boss;
  if (!boss || !boss.active || boss.defeated || boss.invulnTicks > 0 || amount <= 0) {
    return;
  }

  const dmg = Math.max(1, Math.round(amount));
  boss.hp = Math.max(0, boss.hp - dmg);
  boss.hitFlashTicks = PHYSICS.HIT_FLASH_TICKS;
  emitEvent(state, 'hit', boss.x, boss.y - boss.h * 0.5, dmg, boss.id);

  // Check phase transitions
  const thresholds = getBossPhaseThresholds(boss.id, boss.maxHp);
  let targetPhase: 1 | 2 | 3 = 1;
  if (thresholds.length >= 2 && boss.hp <= thresholds[1]) {
    targetPhase = 3;
  } else if (thresholds.length >= 1 && boss.hp <= thresholds[0]) {
    targetPhase = 2;
  }

  if (targetPhase > boss.phase && boss.hp > 0) {
    boss.phase = targetPhase;
    boss.invulnTicks = 18;
    state.screenShakeTicks = Math.max(state.screenShakeTicks, 14);
    state.screenShakeIntensity = Math.max(state.screenShakeIntensity, 14);
    emitEvent(state, 'boss_phase', boss.x, boss.y - boss.h * 0.5, targetPhase, boss.id);
  }

  // Boss defeat
  if (boss.hp <= 0) {
    boss.defeated = true;
    boss.active = false;
    if (!state.progression.defeatedBosses.includes(boss.id)) {
      state.progression.defeatedBosses.push(boss.id);
    }

    const stats = computeTrinketStats(state);
    const baseReward = BOSS_MAP[boss.id]?.sparkReward ?? 120;
    const totalReward = Math.round(baseReward * stats.sparkDropMult) + stats.extraSparkFlat;
    state.player.sparks += totalReward;

    state.screenShakeTicks = Math.max(state.screenShakeTicks, 20);
    state.screenShakeIntensity = Math.max(state.screenShakeIntensity, 16);
    emitEvent(state, 'boss_defeat', boss.x, boss.y - boss.h * 0.5, totalReward, boss.id);

    onBossDefeatedInMode(state, boss.id);

    if (boss.id === 'briar_empress' && state.modeState.mode === 'CAMPAIGN') {
      emitEvent(state, 'victory', boss.x, boss.y - boss.h * 0.5);
      state.screen = 'VICTORY';
    }
  }
}

export function explodeFlamingVessel(
  state: SimState,
  room: RoomDef,
  x: number,
  y: number,
  damage: number,
  radius: number,
): void {
  const stats = computeTrinketStats(state);
  const ts = PHYSICS.TILE_SIZE;
  let hitAnyTarget = false;

  // 1. Shatter adjacent TILE.BREAKABLE walls within explosion radius
  const c0 = Math.floor((x - radius - 24) / ts);
  const c1 = Math.floor((x + radius + 24) / ts);
  const r0 = Math.floor((y - radius - 24) / ts);
  const r1 = Math.floor((y + radius + 24) / ts);

  for (let r = r0; r <= r1; r++) {
    for (let c = c0; c <= c1; c++) {
      if (getTileAt(room, state, c, r) !== TILE.BREAKABLE) continue;
      const tileMinX = c * ts;
      const tileMaxX = tileMinX + ts;
      const tileMinY = r * ts;
      const tileMaxY = tileMinY + ts;
      const closestX = Math.max(tileMinX, Math.min(x, tileMaxX));
      const closestY = Math.max(tileMinY, Math.min(y, tileMaxY));
      if (Math.hypot(x - closestX, y - closestY) <= radius + 24) {
        if (breakWallTile(state, room, c, r)) {
          hitAnyTarget = true;
        }
      }
    }
  }

  // 2. Damage enemies in AoE
  for (let i = 0; i < state.enemies.length; i++) {
    const e = state.enemies[i];
    if (!e.alive) continue;
    const dist = Math.hypot(e.x - x, e.y - e.h * 0.5 - y);
    if (dist <= radius + Math.max(e.w, e.h) * 0.4) {
      damageEnemy(state, e, damage, e.x >= x ? 1 : -1);
      e.burnTicks = Math.max(e.burnTicks, 120);
      hitAnyTarget = true;
    }
  }

  // 3. Damage active boss in AoE
  const b = state.boss;
  if (b && b.active && !b.defeated) {
    const dist = Math.hypot(b.x - x, b.y - b.h * 0.5 - y);
    if (dist <= radius + Math.max(b.w, b.h) * 0.45) {
      damageBoss(state, damage);
      hitAnyTarget = true;
    }
  }

  // 4. Trinket callbacks: Nacre Pendant (hit refill) & Cracked Chime (miss refund)
  if (hitAnyTarget && stats.vesselHitRefill) {
    const tier = getTrinketTier(state, 'nacre_pendant');
    const refill = tier >= 3 ? 60 : tier === 2 ? 45 : 30;
    addVesselCharge(state, refill);
    emitEvent(state, 'trinket_proc', x, y, refill, 'nacre_pendant');
  } else if (!hitAnyTarget && stats.vesselMissRefund) {
    const tier = getTrinketTier(state, 'cracked_chime');
    const refund = tier >= 3 ? 85 : tier === 2 ? 65 : 45;
    addVesselCharge(state, refund);
    emitEvent(state, 'trinket_proc', x, y, refund, 'cracked_chime');
  }

  state.screenShakeTicks = Math.max(state.screenShakeTicks, 10);
  state.screenShakeIntensity = Math.max(state.screenShakeIntensity, 12);
  emitEvent(state, 'vessel_explode', x, y, damage);
}
