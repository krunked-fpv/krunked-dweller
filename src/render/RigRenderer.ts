/**
 * Krunked Dweller — Articulated 2D Gothic Storybook Rig Renderer
 *
 * Pushes layered gouache-and-ink limbs, cloaks, living matchstick flames,
 * sweeping slash arcs, Boss #1 (The Briar Warden) & all 12 other boss archetypes,
 * all 15 enemy archetypes, NPCs, rescued family, Save Tent dioramas, Water Vessels,
 * bubbles, and glowing pickups directly into the zero-GC WebGL2 quad & light batch.
 */

import {
  PHYSICS,
  type BossState,
  type BubbleState,
  type EnemyState,
  type FlamingVesselState,
  type PlayerState,
  type ProjectileState,
  type RoomDef,
  type RoomPickupDef,
  type RoomPropDef,
  type SimSnapshot,
  type SimState,
} from '../contracts/index.ts';
import { getEnemyDef } from '../data/enemies.ts';
import type { AtlasRegionKey } from '../assets/ProceduralStorybookAtlas.ts';
import type { LightSubmitter, QuadSubmitter } from './ParticlesAndDecals.ts';

export interface RigDrawContext extends QuadSubmitter, LightSubmitter {
  drawCustomSprite(
    logicalKey: string,
    x: number,
    y: number,
    w: number,
    h: number,
    rotRad: number,
    flipX: boolean,
    r: number,
    g: number,
    b: number,
    a: number,
    flash?: number,
  ): boolean;
}

const colorCache = new Map<string, readonly [number, number, number]>();

export function parseHexRgb(hex: string | undefined, fallback: readonly [number, number, number] = [0.75, 0.72, 0.78]): readonly [number, number, number] {
  if (!hex) return fallback;
  const cached = colorCache.get(hex);
  if (cached) return cached;
  let clean = hex.trim();
  if (clean.startsWith('#')) clean = clean.slice(1);
  if (clean.length === 3) {
    clean = clean[0] + clean[0] + clean[1] + clean[1] + clean[2] + clean[2];
  }
  if (clean.length !== 6) return fallback;
  const num = Number.parseInt(clean, 16);
  if (!Number.isFinite(num)) return fallback;
  const rgb: readonly [number, number, number] = [
    ((num >> 16) & 255) / 255,
    ((num >> 8) & 255) / 255,
    (num & 255) / 255,
  ];
  colorCache.set(hex, rgb);
  return rgb;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function findPrevEntity(list: ReadonlyArray<{ id: number; x: number; y: number }>, id: number): { x: number; y: number } | null {
  for (let i = 0; i < list.length; i++) {
    if (list[i].id === id) return list[i];
  }
  return null;
}

/**
 * Computes Cinder's matchstick flame color, scale, and lightmap radius from HP ratio.
 */
export function computeFlameProfile(player: PlayerState, timeSec: number): {
  hpFrac: number;
  r: number;
  g: number;
  b: number;
  scale: number;
  lightRadius: number;
  lightIntensity: number;
} {
  const hpFrac = player.maxHp > 0 ? Math.max(0, Math.min(1, player.hp / player.maxHp)) : 1;
  const buff = player.relightBuffTicks > 0 ? 1 : 0;
  const flickerFreq = hpFrac < 0.25 ? 24 : hpFrac < 0.5 ? 14 : 9;
  const flickerAmp = hpFrac < 0.25 ? 0.18 : 0.07;
  const flicker = 1 + Math.sin(timeSec * flickerFreq) * flickerAmp + Math.cos(timeSec * flickerFreq * 1.7) * (flickerAmp * 0.5);

  let r = 1.0;
  let g = 0.82;
  let b = 0.36;
  if (buff) {
    r = 1.0;
    g = 0.93;
    b = 0.54;
  } else if (hpFrac >= 0.5) {
    // Tall golden-amber flame
    const t = (hpFrac - 0.5) * 2;
    r = 1.0;
    g = 0.62 + t * 0.24;
    b = 0.22 + t * 0.2;
  } else if (hpFrac >= 0.25) {
    // Burning orange
    const t = (hpFrac - 0.25) * 4;
    r = 1.0;
    g = 0.34 + t * 0.28;
    b = 0.14 + t * 0.08;
  } else {
    // Flickering low crimson
    const t = hpFrac * 4;
    r = 0.98;
    g = 0.16 + t * 0.18;
    b = 0.12 + t * 0.04;
  }

  const baseScale = (0.48 + hpFrac * 0.65 + buff * 0.28) * flicker;
  const lightRadius = (320 + hpFrac * 460 + buff * 220) * (0.94 + 0.06 * flicker);
  const lightIntensity = (0.72 + hpFrac * 0.45 + buff * 0.3) * (0.95 + 0.05 * flicker);

  return { hpFrac, r, g, b, scale: baseScale, lightRadius, lightIntensity };
}

export class RigRenderer {
  public renderRoomEntities(
    ctx: RigDrawContext,
    state: SimState,
    prev: SimSnapshot,
    room: RoomDef | undefined,
    alpha: number,
    timeSec: number,
  ): void {
    if (room) {
      this.drawProps(ctx, state, room.props, timeSec);
      this.drawPickups(ctx, state, room.pickups, timeSec);
    }

    this.drawBubbles(ctx, state.bubbles, timeSec);
    this.drawEnemies(ctx, state.enemies, prev, alpha, timeSec);

    if (state.boss && state.boss.active && !state.boss.defeated) {
      this.drawBoss(ctx, state.boss, prev, alpha, timeSec);
    }

    this.drawMatchstick(ctx, state, prev, alpha, timeSec);
    this.drawPlayer(ctx, state, prev, alpha, timeSec);
    this.drawVessels(ctx, state.vessels, prev, alpha, timeSec);
    this.drawProjectiles(ctx, state.projectiles, prev, alpha, timeSec);
  }

  // ==========================================================================
  // HERO RIG: CINDER (Articulated Gothic Songbird + Living Matchstick Staff)
  // ==========================================================================

  private drawPlayer(
    ctx: RigDrawContext,
    state: SimState,
    prev: SimSnapshot,
    alpha: number,
    timeSec: number,
  ): void {
    const p = state.player;
    const px = lerp(prev.playerX, p.x, alpha);
    const py = lerp(prev.playerY, p.y, alpha);
    const facing = p.facing;
    const speedRatio = Math.min(1, Math.abs(p.vx) / PHYSICS.RUN_SP);
    const flash = p.hitFlashTicks > 0 ? 1 : 0;
    const invulnBlink = p.hurtInvulnTicks > 0 && Math.floor(timeSec * 22) % 2 === 0 ? 0.55 : 1.0;
    const relightGlow = p.relightBuffTicks > 0 ? 1 : 0;

    // Ground contact shadow
    if (p.grounded) {
      ctx.drawQuad('soft_circle', px, py + 4, 96, 24, 0, 0.04, 0.03, 0.08, 0.62);
    }

    // Water Vessel Skiff if riding
    if (p.ridingWaterVessel) {
      ctx.drawQuad('prop_water_vessel', px, py - 10, 210 * facing, 110, Math.sin(timeSec * 4) * 0.05, 1, 1, 1, 1);
      ctx.drawLight(px + facing * 82, py - 24, 240, 1.0, 0.82, 0.42, 0.72);
    }

    // Oil Vial Heal Barrier ring
    if (p.healBarrierActive || p.healingActive) {
      const pulse = 1 + Math.sin(timeSec * 12) * 0.06;
      const a = p.healBarrierActive ? 0.55 : 0.25 + p.healProgress * 0.35;
      ctx.drawQuad('soft_circle', px, py - 76, 170 * pulse, 170 * pulse, 0, 1.0, 0.84, 0.4, a);
      ctx.drawLight(px, py - 76, 260, 1.0, 0.86, 0.42, a * 1.1);
    }

    const flame = computeFlameProfile(p, timeSec);
    const matchInHand = !state.matchstick.active && p.abilities.matchstick;

    // Custom pack sprite mode (falls back cleanly to full articulated rig!)
    const usedCustom = ctx.drawCustomSprite(
      'player',
      px,
      py - 76,
      128,
      160,
      p.slideTicks > 0 ? facing * 0.38 : 0,
      facing < 0,
      1,
      1,
      1,
      invulnBlink,
      flash,
    );

    // Pose kinematics
    const isSliding = p.slideTicks > 0;
    const isClimbing = p.climbing;
    const isHovering = p.hovering;
    const isSlamming = p.slamming;
    const isSoaring = p.soaring;

    let bodyLean = p.vx * 0.022;
    let bodyY = py - 68;
    let bodyH = 104;
    let bodyW = 76;

    if (isSliding) {
      bodyLean = facing * 0.78;
      bodyY = py - 34;
      bodyH = 82;
      bodyW = 92;
    } else if (isSlamming) {
      bodyLean = 0;
      bodyY = py - 76;
      bodyH = 118;
      bodyW = 64;
    } else if (isSoaring) {
      bodyLean = p.vx * 0.015;
      bodyY = py - 74;
      bodyH = 114;
      bodyW = 68;
    } else if (p.grounded && speedRatio > 0.06) {
      bodyY += Math.abs(Math.sin(timeSec * (11 + speedRatio * 7))) * -7;
    } else if (!p.grounded) {
      bodyY += Math.max(-8, Math.min(8, p.vy * 0.3));
    }

    if (!usedCustom) {
      // Articulated legs / grounded foot pivots
      const stridePhase = timeSec * (10 + speedRatio * 8);
      const strideAmp = p.grounded ? speedRatio * 0.65 : 0.25;
      const legLRot = isSliding
        ? -facing * 0.9
        : isClimbing
          ? Math.sin(timeSec * 12) * 0.45
          : Math.sin(stridePhase) * strideAmp;
      const legRRot = isSliding
        ? -facing * 0.55
        : isClimbing
          ? -Math.sin(timeSec * 12) * 0.45
          : -Math.sin(stridePhase) * strideAmp;

      // Back leg
      ctx.drawQuad(
        'limb_seg',
        px - facing * 10 + Math.sin(legLRot) * 14,
        py - 24,
        18,
        46,
        legLRot,
        0.24,
        0.2,
        0.28,
        invulnBlink,
        flash,
      );
      // Front leg
      ctx.drawQuad(
        'limb_seg',
        px + facing * 10 + Math.sin(legRRot) * 14,
        py - 24,
        18,
        46,
        legRRot,
        0.34,
        0.28,
        0.38,
        invulnBlink,
        flash,
      );

      // Hover / Soar fluttering feathered wings behind cloak
      if (isHovering || isSoaring || !p.grounded) {
        const wingFlap = isHovering
          ? Math.sin(timeSec * 36) * 0.65
          : isSoaring
            ? -0.55 + Math.sin(timeSec * 24) * 0.25
            : Math.max(-0.4, Math.min(0.45, p.vy * 0.03));
        const wingScale = isHovering || isSoaring ? 1.15 : 0.78;
        ctx.drawQuad(
          'wing_feather',
          px - facing * 34,
          bodyY - 10,
          78 * wingScale * -facing,
          56 * wingScale,
          wingFlap * facing,
          0.92,
          0.88,
          0.98,
          invulnBlink,
          flash,
        );
        ctx.drawQuad(
          'wing_feather',
          px + facing * 26,
          bodyY - 12,
          72 * wingScale * facing,
          52 * wingScale,
          -wingFlap * facing,
          0.84,
          0.8,
          0.92,
          invulnBlink,
          flash,
        );
      }

      // Billowing feathered gothic cloak torso
      const cloakSway = bodyLean - p.vx * 0.012 + Math.sin(timeSec * 4.5) * 0.04;
      ctx.drawQuad(
        'cloak_body',
        px,
        bodyY,
        bodyW * facing,
        bodyH,
        cloakSway,
        1,
        1,
        1,
        invulnBlink,
        flash,
        relightGlow ? 0.85 : 0.45,
        relightGlow ? 1 : 0,
      );

      // Expressive bird head
      const headX = px + facing * (isSliding ? 26 : 5) + Math.sin(bodyLean) * 18;
      const headY = bodyY - (isSliding ? 22 : 52);
      const headTilt = isSliding ? facing * 0.28 : p.vy * 0.008 * facing;
      ctx.drawQuad(
        'bird_head',
        headX,
        headY,
        70 * facing,
        70,
        headTilt,
        1,
        1,
        1,
        invulnBlink,
        flash,
        relightGlow ? 0.9 : 0.35,
        relightGlow ? 1 : 0,
      );

      // Optional Crown Hat collectible cosmetic
      if (p.wearingCrownHat) {
        ctx.drawQuad('crown_hat', headX - facing * 4, headY - 38, 42 * facing, 28, headTilt - facing * 0.08, 1, 1, 1, invulnBlink, flash);
      }
    }

    // Held Matchstick Staff & Living Flame Plume
    const handX = px + facing * (isSliding ? 36 : 28);
    const handY = bodyY - (isSliding ? 6 : 12);
    let staffAngle = facing > 0 ? -0.45 : Math.PI + 0.45;
    if (p.attackTicks > 0) {
      const swingT = 1 - p.attackTicks / PHYSICS.ATTACK_DURATION_TICKS;
      const baseDir = Math.atan2(p.attackDirY, p.attackDirX || facing);
      const comboSign = p.attackCombo === 0 ? 1 : -1;
      staffAngle = baseDir + (swingT - 0.5) * 2.1 * comboSign;
    } else if (p.slingshotAiming) {
      staffAngle = p.slingshotAimAngle;
    } else if (isSlamming) {
      staffAngle = Math.PI * 0.5;
    } else if (isSoaring) {
      staffAngle = -Math.PI * 0.5;
    } else {
      staffAngle += Math.sin(timeSec * 5) * 0.06;
    }

    const tipX = handX + Math.cos(staffAngle) * 58;
    const tipY = handY + Math.sin(staffAngle) * 58;

    if (matchInHand) {
      ctx.drawQuad(
        'matchstick_shaft',
        handX + Math.cos(staffAngle) * 22,
        handY + Math.sin(staffAngle) * 22,
        118,
        28,
        staffAngle,
        1,
        1,
        1,
        invulnBlink,
        flash,
      );

      // Living flame plume anchored to tip
      const fW = 54 * flame.scale;
      const fH = 74 * flame.scale;
      ctx.drawQuad(
        'flame_plume',
        tipX,
        tipY - fH * 0.32,
        fW,
        fH,
        Math.sin(timeSec * 18) * 0.12 - p.vx * 0.025,
        flame.r,
        flame.g,
        flame.b,
        0.96,
      );
      // Warm inner white-gold flame core
      ctx.drawQuad(
        'soft_circle',
        tipX,
        tipY - fH * 0.14,
        fW * 0.65,
        fW * 0.65,
        0,
        1.0,
        0.96,
        0.76,
        0.85,
      );
      // Primary matchstick dynamic lightmap punch-out!
      ctx.drawLight(tipX, tipY - 12, flame.lightRadius, flame.r, flame.g, flame.b, flame.lightIntensity);
    } else {
      // Soft ambient ember aura around Cinder even when matchstick is planted elsewhere
      ctx.drawLight(px, py - 74, 210, 0.9, 0.68, 0.42, 0.45);
    }

    // Sweeping Hand-Inked Melee Slash Arc
    if (p.attackTicks > 0) {
      const progress = 1 - p.attackTicks / PHYSICS.ATTACK_DURATION_TICKS;
      const slashAlpha = Math.sin(progress * Math.PI);
      const dirAngle = Math.atan2(p.attackDirY, p.attackDirX || facing);
      const sx = px + Math.cos(dirAngle) * 76;
      const sy = py - 70 + Math.sin(dirAngle) * 76;
      const flipY = p.attackCombo === 1 ? -1 : 1;
      const reach = 196;
      ctx.drawQuad(
        'slash_arc',
        sx,
        sy,
        reach,
        reach * flipY,
        dirAngle,
        flame.r,
        0.65 + flame.g * 0.35,
        0.5 + flame.b * 0.45,
        slashAlpha * 0.94,
      );
      ctx.drawLight(sx, sy, 260, flame.r, flame.g, flame.b, slashAlpha * 0.65);
    }

    // Dotted golden Slingshot aim sightline
    if (p.slingshotAiming) {
      const ang = p.slingshotAimAngle;
      for (let step = 1; step <= 8; step++) {
        const dist = step * 52;
        const ax = px + Math.cos(ang) * dist;
        const ay = py - 78 + Math.sin(ang) * dist;
        const dotSize = 14 - step * 0.9;
        ctx.drawQuad('soft_circle', ax, ay, dotSize, dotSize, 0, 1.0, 0.86, 0.44, 0.85 - step * 0.08);
      }
    }

    // Orbiting Gilt Needles visual when equipped
    if (p.equippedTrinkets.includes('gilt_needle')) {
      const count = Math.max(1, p.ownedTrinkets.gilt_needle || 1);
      for (let n = 0; n < count; n++) {
        const na = timeSec * 4.2 + (n * Math.PI * 2) / count;
        const nx = px + Math.cos(na) * 84;
        const ny = py - 76 + Math.sin(na) * 62;
        ctx.drawQuad('thorn_blade', nx, ny, 38, 16, na + Math.PI * 0.5, 1.0, 0.86, 0.48, 0.92);
      }
    }
  }

  // ==========================================================================
  // PLANTED / FLYING MATCHSTICK, FLAMING VESSELS, PROJECTILES
  // ==========================================================================

  private drawMatchstick(
    ctx: RigDrawContext,
    state: SimState,
    prev: SimSnapshot,
    alpha: number,
    timeSec: number,
  ): void {
    const m = state.matchstick;
    if (!m.active) return;
    const mx = lerp(prev.matchstickX, m.x, alpha);
    const my = lerp(prev.matchstickY, m.y, alpha);
    const rot = m.flying ? m.angle : Math.atan2(m.stuckNormalY, m.stuckNormalX);

    const usedCustom = ctx.drawCustomSprite('matchstick', mx, my, 128, 34, rot, false, 1, 1, 1, 1);
    if (!usedCustom) {
      ctx.drawQuad('matchstick_shaft', mx, my, 128, 30, rot, 1, 1, 1, 1, 0, 0.7, 1);
    }

    const tipX = mx + Math.cos(rot) * 52;
    const tipY = my + Math.sin(rot) * 52;
    const pulse = 0.9 + Math.sin(timeSec * 16) * 0.14;
    ctx.drawQuad('flame_plume', tipX, tipY - 22, 46 * pulse, 64 * pulse, 0, 1.0, 0.8, 0.35, 0.95);
    ctx.drawLight(tipX, tipY, 390, 1.0, 0.76, 0.34, 0.95);
  }

  private drawVessels(
    ctx: RigDrawContext,
    vessels: readonly FlamingVesselState[],
    prev: SimSnapshot,
    alpha: number,
    timeSec: number,
  ): void {
    for (let i = 0; i < vessels.length; i++) {
      const v = vessels[i];
      const pv = findPrevEntity(prev.vessels, v.id);
      const vx = pv ? lerp(pv.x, v.x, alpha) : v.x;
      const vy = pv ? lerp(pv.y, v.y, alpha) : v.y;
      const rot = timeSec * (v.batted ? 18 : 9);

      if (v.batted) {
        ctx.drawQuad('soft_circle', vx, vy, 96, 96, 0, 1.0, 0.62, 0.2, 0.45);
      }
      const usedCustom = ctx.drawCustomSprite('vessel', vx, vy, 58, 58, rot, false, 1, 1, 1, 1);
      if (!usedCustom) {
        ctx.drawQuad('pickup_vessel', vx, vy, 58, 58, rot, 1, 1, 1, 1, 0, v.batted ? 0.9 : 0.4, 1);
      }
      ctx.drawLight(vx, vy, v.batted ? 360 : 250, 1.0, 0.64, 0.22, v.batted ? 1.1 : 0.85);
    }
  }

  private drawProjectiles(
    ctx: RigDrawContext,
    projectiles: readonly ProjectileState[],
    prev: SimSnapshot,
    alpha: number,
    timeSec: number,
  ): void {
    for (let i = 0; i < projectiles.length; i++) {
      const pr = projectiles[i];
      const pprev = findPrevEntity(prev.projectiles, pr.id);
      const px = pprev ? lerp(pprev.x, pr.x, alpha) : pr.x;
      const py = pprev ? lerp(pprev.y, pr.y, alpha) : pr.y;
      const [r, g, b] = parseHexRgb(pr.tint, pr.fromPlayer ? [1.0, 0.78, 0.34] : [0.95, 0.34, 0.44]);
      const angle = Math.atan2(pr.vy, pr.vx);
      const d = Math.max(24, pr.radius * 2.2);

      switch (pr.kind) {
        case 'thorn':
        case 'blade':
          ctx.drawQuad('thorn_blade', px, py, d * 1.9, d * 0.85, angle, r, g, b, 0.98);
          break;
        case 'torpedo':
          ctx.drawQuad('matchstick_shaft', px, py, d * 2.2, d * 0.9, angle, 1.0, 0.82, 0.45, 1.0);
          ctx.drawLight(px, py, 240, 1.0, 0.72, 0.32, 0.85);
          break;
        case 'shockwave':
          ctx.drawQuad('slash_arc', px, py, d * 2.0, d * 1.4, angle, r, g, b, 0.88);
          ctx.drawLight(px, py, 220, r, g, b, 0.75);
          break;
        case 'lightbeam':
          ctx.drawQuad('solid_white', px, py, d * 3.0, d * 0.55, angle, r, g, b, 0.92);
          ctx.drawLight(px, py, 260, r, g, b, 0.9);
          break;
        default:
          ctx.drawQuad('soft_circle', px, py, d * 1.5, d * 1.5, timeSec * 4, r, g, b, 0.55);
          ctx.drawQuad('ink_circle', px, py, d * 0.9, d * 0.9, 0, r, g, b, 0.98);
          if (pr.kind === 'ember' || pr.kind === 'orb' || pr.kind === 'needle_orb') {
            ctx.drawLight(px, py, 160, r, g, b, 0.58);
          }
          break;
      }
    }
  }

  // ==========================================================================
  // ENEMY ARTICULATED GOTHIC RIGS (All 15 Archetypes)
  // ==========================================================================

  private drawEnemies(
    ctx: RigDrawContext,
    enemies: readonly EnemyState[],
    prev: SimSnapshot,
    alpha: number,
    timeSec: number,
  ): void {
    for (let i = 0; i < enemies.length; i++) {
      const e = enemies[i];
      if (!e.alive) continue;
      const pe = findPrevEntity(prev.enemies, e.id);
      const ex = pe ? lerp(pe.x, e.x, alpha) : e.x;
      const ey = pe ? lerp(pe.y, e.y, alpha) : e.y;
      const def = getEnemyDef(e.archetype);
      const [r, g, b] = parseHexRgb(def?.tint, [0.58, 0.48, 0.62]);
      const flash = e.hitFlashTicks > 0 ? 1 : 0;
      const bob = Math.sin(timeSec * 6 + e.id * 1.3);
      const isWindup = e.aiState === 'windup';
      const outline = isWindup ? 0.9 : 0.4;
      const outlineStyle = isWindup ? 2 : 0;

      // Ground contact shadow
      if (e.grounded) {
        ctx.drawQuad('soft_circle', ex, ey + 4, e.w * 1.05, 20, 0, 0.04, 0.03, 0.08, 0.55);
      }

      const cy = ey - e.h * 0.5;
      if (def?.flying || e.archetype === 'lantern_moth' || e.archetype === 'spire_owl' || e.archetype === 'ash_wisp' || e.archetype === 'mire_jelly') {
        const wingAng = Math.sin(timeSec * 14 + e.id) * 0.65;
        ctx.drawQuad('wing_feather', ex - e.w * 0.42, cy + bob * 8, e.w * 0.72, e.h * 0.55, wingAng, r, g, b, 0.94, flash);
        ctx.drawQuad('wing_feather', ex + e.w * 0.42, cy + bob * 8, -e.w * 0.72, e.h * 0.55, -wingAng, r, g, b, 0.94, flash);
        ctx.drawQuad('ink_circle', ex, cy + bob * 8, e.w * 0.68, e.h * 0.68, 0, r, g, b, 0.98, flash, outline, outlineStyle);
        // Glowing insect/owl eyes
        ctx.drawQuad('soft_circle', ex + e.facing * 12, cy + bob * 8 - 4, 18, 18, 0, 1.0, 0.86, 0.45, 0.95);
        if (e.archetype === 'lantern_moth' || e.archetype === 'ash_wisp') {
          ctx.drawLight(ex, cy + bob * 8, 220, 1.0, 0.72, 0.38, 0.65);
        }
      } else if (
        e.archetype === 'keep_sentinel' ||
        e.archetype === 'porcelain_doll' ||
        e.archetype === 'crypt_ghoul' ||
        e.archetype === 'abyss_stalker'
      ) {
        // Tall cloaked gothic humanoid foes
        const legSwing = Math.sin(timeSec * 9 + e.id) * (Math.abs(e.vx) > 0.5 ? 0.5 : 0.08);
        ctx.drawQuad('limb_seg', ex - 12, ey - 26, 18, 52, legSwing, r * 0.5, g * 0.5, b * 0.5, 1, flash);
        ctx.drawQuad('limb_seg', ex + 12, ey - 26, 18, 52, -legSwing, r * 0.6, g * 0.6, b * 0.6, 1, flash);
        ctx.drawQuad('cloak_body', ex, cy, e.w * 0.96 * e.facing, e.h * 0.85, e.vx * 0.02, r, g, b, 1, flash, outline, outlineStyle);
        ctx.drawQuad('ink_circle', ex + e.facing * 6, ey - e.h * 0.86, e.w * 0.52, e.w * 0.52, 0, 0.92, 0.88, 0.84, 1, flash);
        ctx.drawQuad('soft_circle', ex + e.facing * 14, ey - e.h * 0.88, 14, 14, 0, 1.0, 0.32, 0.34, 0.95);
        ctx.drawQuad('thorn_blade', ex + e.facing * (e.w * 0.48), cy + 4, 64, 22, isWindup ? -0.6 * e.facing : 0.2 * e.facing, 0.88, 0.85, 0.92, 1, flash);
      } else {
        // Scuttling crawlers, hoppers, spitters, leeches, beetles, spinners
        const legCycle = Math.sin(timeSec * 14 + e.id);
        for (let leg = -1; leg <= 1; leg++) {
          ctx.drawQuad(
            'limb_seg',
            ex + leg * (e.w * 0.28),
            ey - 16,
            12,
            34,
            leg * 0.3 + legCycle * 0.35 * (leg === 0 ? -1 : 1),
            r * 0.5,
            g * 0.5,
            b * 0.5,
            1,
            flash,
          );
        }
        ctx.drawQuad('ink_circle', ex, cy + 4, e.w * 0.95, e.h * 0.78, bob * 0.06, r, g, b, 1, flash, outline, outlineStyle);
        // Spiny dorsal crest / eyes
        ctx.drawQuad('thorn_blade', ex - e.facing * 12, cy - e.h * 0.34, e.w * 0.55, 22, -0.4 * e.facing, r * 1.15, g * 1.15, b * 1.15, 1, flash);
        ctx.drawQuad('soft_circle', ex + e.facing * (e.w * 0.24), cy - 4, 16, 16, 0, 1.0, 0.82, 0.35, 0.95);
      }

      // Active burn flame overlay
      if (e.burnTicks > 0) {
        ctx.drawQuad('flame_plume', ex, cy - e.h * 0.35, 42, 54, Math.sin(timeSec * 16) * 0.15, 1.0, 0.55, 0.18, 0.88);
        ctx.drawLight(ex, cy, 180, 1.0, 0.55, 0.2, 0.55);
      }

      // Compact diegetic health bar only when damaged
      if (e.hp < e.maxHp && e.maxHp > 0) {
        const ratio = Math.max(0, e.hp / e.maxHp);
        const bw = Math.max(58, e.w * 0.85);
        const by = ey - e.h - 22;
        ctx.drawQuad('solid_white', ex, by, bw + 6, 12, 0, 0.08, 0.06, 0.12, 0.85);
        ctx.drawQuad('solid_white', ex - (bw * (1 - ratio)) * 0.5, by, bw * ratio, 7, 0, 0.92, 0.32, 0.26, 0.95);
      }
    }
  }

  // ==========================================================================
  // ARTICULATED BOSS RIGS (Showcase Boss #1: The Briar Warden + All 12 Others)
  // ==========================================================================

  private drawBoss(
    ctx: RigDrawContext,
    boss: BossState,
    prev: SimSnapshot,
    alpha: number,
    timeSec: number,
  ): void {
    const bx = prev.boss ? lerp(prev.boss.x, boss.x, alpha) : boss.x;
    const by = prev.boss ? lerp(prev.boss.y, boss.y, alpha) : boss.y;
    const flash = boss.hitFlashTicks > 0 ? 1 : 0;
    const enraged = boss.phase >= 2;
    const telegraph = boss.telegraphTicks > 0;
    const outline = telegraph ? 1.0 : enraged ? 0.72 : 0.45;
    const outlineStyle = telegraph || enraged ? 2 : 0;

    // Arena ground shadow
    ctx.drawQuad('soft_circle', bx, boss.arenaFloorY + 6, boss.w * 1.15, 36, 0, 0.04, 0.03, 0.08, 0.65);

    // Optional Custom Pack boss sprite with built-in fallback
    const customBossKey = `boss_${boss.id}`;
    const usedCustom = ctx.drawCustomSprite(
      customBossKey,
      bx,
      by - boss.h * 0.5,
      boss.w * 1.18,
      boss.h * 1.18,
      0,
      boss.facing < 0,
      1,
      1,
      1,
      1,
      flash,
    );

    if (!usedCustom) {
      if (boss.id === 'briar_warden') {
        this.drawBriarWardenRig(ctx, boss, bx, by, flash, enraged, telegraph, outline, outlineStyle, timeSec);
      } else if (boss.id === 'briar_empress') {
        this.drawBriarEmpressRig(ctx, boss, bx, by, flash, enraged, telegraph, outline, outlineStyle, timeSec);
      } else {
        this.drawGenericGothicBossRig(ctx, boss, bx, by, flash, enraged, telegraph, outline, outlineStyle, timeSec);
      }
    }

    // Render orbiting/summoned boss sub-entities (briar-leaf blades, drones, mirrors, bells)
    for (let i = 0; i < boss.subEntities.length; i++) {
      const sub = boss.subEntities[i];
      const spin = sub.angle + timeSec * 5;
      ctx.drawQuad(
        'thorn_blade',
        sub.x,
        sub.y,
        74,
        34,
        spin,
        enraged ? 1.0 : 0.78,
        enraged ? 0.42 : 0.92,
        enraged ? 0.4 : 0.62,
        0.96,
        0,
        0.65,
        enraged ? 2 : 0,
      );
      ctx.drawLight(sub.x, sub.y, 130, enraged ? 1.0 : 0.68, enraged ? 0.34 : 0.95, 0.4, 0.45);
    }

    // Dramatic telegraph aura & dynamic boss eyes light
    const headY = by - boss.h * 0.78;
    if (telegraph) {
      const p = 1 + Math.sin(timeSec * 30) * 0.12;
      ctx.drawQuad('soft_circle', bx, by - boss.h * 0.5, boss.w * 1.45 * p, boss.h * 1.2 * p, 0, 1.0, 0.3, 0.25, 0.24);
      ctx.drawLight(bx, by - boss.h * 0.5, 420, 1.0, 0.35, 0.28, 0.85);
    } else {
      ctx.drawLight(
        bx,
        headY,
        enraged ? 360 : 260,
        enraged ? 1.0 : 0.96,
        enraged ? 0.28 : 0.78,
        enraged ? 0.32 : 0.38,
        enraged ? 0.95 : 0.65,
      );
    }
  }

  /** Hero Showcase Boss #1: The Briar Warden (Tall Cloaked Thorny Scarecrow-Gardener) */
  private drawBriarWardenRig(
    ctx: RigDrawContext,
    boss: BossState,
    bx: number,
    by: number,
    flash: number,
    enraged: boolean,
    telegraph: boolean,
    outline: number,
    outlineStyle: number,
    timeSec: number,
  ): void {
    const f = boss.facing;
    const sway = Math.sin(timeSec * 3.2) * 0.07;
    const airborne = by < boss.arenaFloorY - 8;
    const stride = airborne ? 0.34 : Math.sin(timeSec * 7.5) * (Math.abs(boss.vx) > 0.5 ? 0.38 : 0.05);

    // Articulated bent knee/boot legs seated beneath the draped cloak hem
    const hipY = by - 96;
    const kneeLX = bx - 22 + Math.sin(stride) * 16;
    const kneeLY = by - 48;
    const kneeRX = bx + 22 - Math.sin(stride) * 16;
    const kneeRY = by - 48;
    ctx.drawQuad('limb_seg', (bx - 20 + kneeLX) * 0.5, (hipY + kneeLY) * 0.5, 26, 62, stride * 0.65, 0.24, 0.2, 0.22, 1, flash);
    ctx.drawQuad('limb_seg', kneeLX, by - 24, 24, 54, -stride * 0.35 + (airborne ? 0.22 * f : 0), 0.18, 0.15, 0.18, 1, flash);
    ctx.drawQuad('limb_seg', (bx + 20 + kneeRX) * 0.5, (hipY + kneeRY) * 0.5, 26, 62, -stride * 0.65, 0.28, 0.23, 0.24, 1, flash);
    ctx.drawQuad('limb_seg', kneeRX, by - 24, 24, 54, stride * 0.35 + (airborne ? 0.22 * f : 0), 0.22, 0.18, 0.2, 1, flash);

    // Full draped multi-layered gardener mantle overlapping knees cleanly
    const cloakR = enraged ? 0.5 : 0.36;
    const cloakG = enraged ? 0.22 : 0.4;
    const cloakB = enraged ? 0.3 : 0.35;
    ctx.drawQuad('cloak_body', bx, by - 128, boss.w * 1.12 * f, boss.h * 0.78, sway, cloakR * 0.82, cloakG * 0.82, cloakB * 0.85, 1, flash, outline, outlineStyle);
    ctx.drawQuad('cloak_body', bx + f * 4, by - 156, boss.w * 0.94 * f, boss.h * 0.58, sway * 0.85, cloakR, cloakG, cloakB, 1, flash, outline * 0.6, outlineStyle);

    // Shoulder thorny bramble pauldrons
    ctx.drawQuad('thorn_blade', bx - 56, by - 214, 92, 38, -0.52 + sway, 0.44, 0.58, 0.38, 1, flash);
    ctx.drawQuad('thorn_blade', bx + 56, by - 214, -92, 38, 0.52 + sway, 0.44, 0.58, 0.38, 1, flash);

    // 2-segment shoulder -> bent elbow -> forearm gripping curved crescent scythe naturally
    const isSweeping = boss.aiPattern.includes('sweep') || boss.aiPattern.includes('dash');
    const upperAngle = telegraph ? -1.1 : isSweeping ? 0.45 : -0.35 + Math.sin(timeSec * 3.8) * 0.18;
    const foreAngle = upperAngle + (telegraph ? -0.65 : isSweeping ? 0.38 : 0.65);

    const shoulderX = bx + f * 34;
    const shoulderY = by - 204;
    const elbowX = shoulderX + Math.cos(upperAngle) * f * 44;
    const elbowY = shoulderY + Math.sin(upperAngle) * 44 + 14;
    const handX = elbowX + Math.cos(foreAngle) * f * 42;
    const handY = elbowY + Math.sin(foreAngle) * 42;

    ctx.drawQuad('limb_seg', (shoulderX + elbowX) * 0.5, (shoulderY + elbowY) * 0.5, 22, 54, (upperAngle + Math.PI * 0.5) * f, 0.44, 0.32, 0.28, 1, flash);
    ctx.drawQuad('limb_seg', (elbowX + handX) * 0.5, (elbowY + handY) * 0.5, 20, 50, (foreAngle + Math.PI * 0.5) * f, 0.5, 0.38, 0.32, 1, flash);

    // Sweeping Curved Crescent Gardener Scythe angled diagonally from the grip
    const scytheRot = (foreAngle - 0.55 + (telegraph ? -0.35 : 0)) * f;
    ctx.drawQuad(
      'boss_scythe',
      handX + Math.cos(foreAngle - 0.35) * f * 46,
      handY + Math.sin(foreAngle - 0.35) * 46 - 16,
      216 * f,
      138,
      scytheRot,
      enraged ? 1.0 : 0.94,
      enraged ? 0.82 : 0.94,
      enraged ? 0.82 : 0.98,
      1,
      flash,
      telegraph ? 0.95 : 0.45,
      enraged ? 2 : 0,
    );

    // Opposite lantern arm
    const offX = bx - f * 46;
    const offY = by - 178 + Math.sin(timeSec * 3.8) * 9;
    ctx.drawQuad('limb_seg', offX, offY, 20, 68, -0.32 * f, 0.38, 0.3, 0.26, 1, flash);
    ctx.drawQuad('prop_lantern', offX - f * 18, offY + 46, 46, 68, Math.sin(timeSec * 5) * 0.14, 1, 1, 1, 1, flash);

    // Hooded thorny lantern head
    const headY = by - boss.h * 0.86 + Math.sin(timeSec * 3.2) * 5;
    ctx.drawQuad('boss_hood', bx + f * 6, headY, 138 * f, 138, sway * 0.7, 1, 1, 1, 1, flash, outline, outlineStyle);

    // Blazing enraged crimson eyes in Phase 2
    if (enraged) {
      ctx.drawQuad('soft_circle', bx + f * 6 - 14, headY - 4, 28, 28, 0, 1.0, 0.22, 0.26, 0.96);
      ctx.drawQuad('soft_circle', bx + f * 6 + 18, headY - 4, 28, 28, 0, 1.0, 0.22, 0.26, 0.96);
    }
  }

  /** Final Boss #13: The Briar Empress (3-Phase Crowned Thorny Matriarch) */
  private drawBriarEmpressRig(
    ctx: RigDrawContext,
    boss: BossState,
    bx: number,
    by: number,
    flash: number,
    enraged: boolean,
    telegraph: boolean,
    outline: number,
    outlineStyle: number,
    timeSec: number,
  ): void {
    const f = boss.facing;
    const hover = Math.sin(timeSec * 3.4) * 14;
    const cy = by - boss.h * 0.5 + hover;
    const phase3 = boss.phase >= 3;

    // Sweeping dark regal wings
    const wingFlap = Math.sin(timeSec * (phase3 ? 9 : 5)) * 0.38;
    ctx.drawQuad('wing_feather', bx - 125, cy - 36, 210, 155, -0.35 + wingFlap, 0.42, 0.16, 0.34, 0.96, flash, outline, outlineStyle);
    ctx.drawQuad('wing_feather', bx + 125, cy - 36, -210, 155, 0.35 - wingFlap, 0.42, 0.16, 0.34, 0.96, flash, outline, outlineStyle);

    // Radiant thorny halo behind crown
    ctx.drawQuad('soft_circle', bx, cy - 96, 210, 210, 0, phase3 ? 1.0 : 0.95, phase3 ? 0.24 : 0.65, 0.3, 0.35);

    // Royal crimson-indigo mantle
    ctx.drawQuad('cloak_body', bx, cy + 16, boss.w * 0.98 * f, boss.h * 0.85, Math.sin(timeSec * 2.5) * 0.05, 0.52, 0.18, 0.36, 1, flash, outline, outlineStyle);

    // Hooded visage + tall golden empress crown
    ctx.drawQuad('boss_hood', bx, cy - 92, 148 * f, 148, 0, 0.72, 0.42, 0.62, 1, flash);
    ctx.drawQuad('crown_hat', bx, cy - 166, 104, 68, Math.sin(timeSec * 3) * 0.06, 1.0, 0.86, 0.44, 1, flash);

    // Dual thorny scepters
    const sweep = telegraph ? -0.9 : Math.sin(timeSec * 5) * 0.35;
    ctx.drawQuad('boss_scythe', bx + f * 96, cy - 12, 196 * f, 120, sweep * f, 1.0, 0.78, 0.46, 1, flash);
    if (enraged) {
      ctx.drawQuad('boss_scythe', bx - f * 96, cy - 12, -196 * f, 120, -sweep * f, 1.0, 0.5, 0.46, 1, flash);
    }
  }

  /** Distinct Articulated Silhouettes for Bosses #2–#12 */
  private drawGenericGothicBossRig(
    ctx: RigDrawContext,
    boss: BossState,
    bx: number,
    by: number,
    flash: number,
    enraged: boolean,
    telegraph: boolean,
    outline: number,
    outlineStyle: number,
    timeSec: number,
  ): void {
    const f = boss.facing;
    const bob = Math.sin(timeSec * 4.5) * 10;
    const cy = by - boss.h * 0.52;

    // Per-boss color signature
    let cr = 0.55;
    let cg = 0.48;
    let cb = 0.68;
    switch (boss.id) {
      case 'brood_swarm':
      case 'nest_collective':
        cr = 0.48; cg = 0.64; cb = 0.42; break;
      case 'sluice_matron':
      case 'abyssal_maw':
        cr = 0.32; cg = 0.62; cb = 0.72; break;
      case 'hilda_hollow':
      case 'barrow_keeper':
        cr = 0.72; cg = 0.64; cb = 0.84; break;
      case 'autumn_sovereign':
        cr = 0.92; cg = 0.58; cb = 0.24; break;
      case 'moonchorus':
      case 'sevenfold_shrine':
        cr = 0.88; cg = 0.82; cb = 0.62; break;
      case 'looking_glass_weaver':
        cr = 0.84; cg = 0.88; cb = 0.98; break;
      case 'tin_effigy':
        cr = 0.7; cg = 0.74; cb = 0.78; break;
      default:
        break;
    }

    // Articulated side appendages / wings / claws
    const limbAng = Math.sin(timeSec * (enraged ? 9 : 5)) * 0.55 + (telegraph ? -0.7 : 0);
    if (boss.id === 'brood_swarm' || boss.id === 'moonchorus' || boss.id === 'hilda_hollow' || boss.id === 'sevenfold_shrine') {
      ctx.drawQuad('wing_feather', bx - boss.w * 0.52, cy + bob, boss.w * 0.8, boss.h * 0.55, limbAng, cr, cg, cb, 0.92, flash);
      ctx.drawQuad('wing_feather', bx + boss.w * 0.52, cy + bob, -boss.w * 0.8, boss.h * 0.55, -limbAng, cr, cg, cb, 0.92, flash);
    } else {
      ctx.drawQuad('limb_seg', bx - boss.w * 0.42, cy + 16, 30, boss.h * 0.62, 0.45 + limbAng, cr * 0.7, cg * 0.7, cb * 0.7, 1, flash);
      ctx.drawQuad('limb_seg', bx + boss.w * 0.42, cy + 16, 30, boss.h * 0.62, -0.45 - limbAng, cr * 0.7, cg * 0.7, cb * 0.7, 1, flash);
    }

    // Core silhouette
    ctx.drawQuad('cloak_body', bx, cy + bob * 0.5, boss.w * 0.95 * f, boss.h * 0.82, Math.sin(timeSec * 3) * 0.06, cr, cg, cb, 1, flash, outline, outlineStyle);
    ctx.drawQuad('boss_hood', bx + f * 6, by - boss.h * 0.8 + bob * 0.5, boss.w * 0.62 * f, boss.w * 0.62, 0, cr * 1.15, cg * 1.15, cb * 1.15, 1, flash, outline, outlineStyle);

    // Weapon / Crest accent
    if (boss.id === 'autumn_sovereign' || boss.id === 'tin_effigy' || boss.id === 'barrow_keeper') {
      ctx.drawQuad('boss_scythe', bx + f * (boss.w * 0.46), cy, 200 * f, 128, limbAng * f, 1, 0.9, 0.75, 1, flash);
    }
    if (boss.id === 'autumn_sovereign' || boss.id === 'sevenfold_shrine') {
      ctx.drawQuad('crown_hat', bx, by - boss.h * 0.98 + bob * 0.5, 86, 56, 0, 1.0, 0.86, 0.46, 1, flash);
    }
  }

  // ==========================================================================
  // PROPS, SAVE TENT DIORAMA, NPCs, RESCUED FAMILY, PICKUPS & BUBBLES
  // ==========================================================================

  private drawProps(ctx: RigDrawContext, state: SimState, props: readonly RoomPropDef[], timeSec: number): void {
    for (let i = 0; i < props.length; i++) {
      const prop = props[i];
      switch (prop.kind) {
        case 'save_tent': {
          const usedCustom = ctx.drawCustomSprite('save_tent', prop.x, prop.y - 102, 310, 224, 0, false, 1, 1, 1, 1);
          if (!usedCustom) {
            ctx.drawQuad('prop_save_tent', prop.x, prop.y - 102, 316, 220, 0, 1, 1, 1, 1);
          }
          // Crackling campfire beside tent
          const fireX = prop.x + 148;
          const fireY = prop.y - 26;
          ctx.drawQuad('prop_campfire', fireX, fireY, 108, 108, 0, 1, 1, 1, 1);
          const fScale = 0.88 + Math.sin(timeSec * 14) * 0.14;
          ctx.drawQuad('flame_plume', fireX, fireY - 26, 56 * fScale, 76 * fScale, Math.sin(timeSec * 11) * 0.12, 1.0, 0.74, 0.28, 0.96);
          ctx.drawLight(fireX, fireY - 24, 540, 1.0, 0.72, 0.32, 1.15);
          ctx.drawLight(prop.x, prop.y - 70, 380, 1.0, 0.78, 0.4, 0.7);

          // Render Rescued Family members relaxing around the Save Tent!
          const fam = state.progression.rescuedFamily;
          for (let f = 0; f < fam.length; f++) {
            const fx = prop.x - 160 - f * 52;
            const fy = prop.y - 34 + Math.abs(Math.sin(timeSec * 3.5 + f)) * -6;
            ctx.drawQuad('family_chick', fx, fy, 64, 64, 0, 1, 0.95, 0.88, 1);
          }
          break;
        }
        case 'lantern': {
          // Grounded lantern flush on the stone floor with warm contact shadow and flickering light
          const flicker = 0.92 + Math.sin(timeSec * 8.5 + prop.x * 0.03) * 0.08;
          ctx.drawQuad('soft_circle', prop.x, prop.y + 3, 84, 22, 0, 0.04, 0.03, 0.08, 0.65);
          ctx.drawQuad('prop_lantern', prop.x, prop.y - 50, 72, 108, 0, 1, 1, 1, 1);
          ctx.drawLight(prop.x, prop.y - 54, 460 * flicker, 1.0, 0.78, 0.38, 0.95 * flicker);
          break;
        }
        case 'npc': {
          const bob = Math.sin(timeSec * 3 + prop.x * 0.02) * 4;
          const customKey = prop.npcId === 'scrounge' ? 'scrounge' : prop.npcId ?? 'npc';
          const usedCustom = ctx.drawCustomSprite(customKey, prop.x, prop.y - 74 + bob, 118, 148, 0, false, 1, 1, 1, 1);
          if (!usedCustom) {
            if (prop.npcId === 'mother_finch') {
              ctx.drawQuad('cloak_body', prop.x, prop.y - 78 + bob, 110, 144, 0, 0.72, 0.56, 0.48, 1);
              ctx.drawQuad('bird_head', prop.x + 8, prop.y - 144 + bob, 86, 86, 0, 0.82, 0.68, 0.62, 1);
            } else {
              const tint =
                prop.npcId === 'scrounge'
                  ? [0.95, 0.82, 0.66]
                  : prop.npcId === 'vesper'
                    ? [0.76, 0.72, 0.96]
                    : [0.82, 0.88, 0.82];
              ctx.drawQuad('npc_cloak', prop.x, prop.y - 74 + bob, 106, 138, 0, tint[0], tint[1], tint[2], 1);
            }
          }
          ctx.drawLight(prop.x, prop.y - 84, 240, 0.98, 0.82, 0.5, 0.5);
          break;
        }
        case 'water_vessel_dock': {
          if (!state.player.ridingWaterVessel) {
            ctx.drawQuad('prop_water_vessel', prop.x, prop.y - 26, 210, 110, Math.sin(timeSec * 2.5) * 0.04, 1, 1, 1, 1);
            ctx.drawLight(prop.x + 80, prop.y - 44, 220, 1.0, 0.82, 0.44, 0.65);
          }
          break;
        }
        case 'signpost':
          ctx.drawQuad('prop_signpost', prop.x, prop.y - 68, 92, 124, 0, 1, 1, 1, 1);
          break;
        case 'switch': {
          const flipped = state.progression.flippedSwitches.includes(prop.id);
          ctx.drawQuad('prop_switch', prop.x, prop.y - 54, flipped ? -96 : 96, 108, 0, 1, 1, 1, 1);
          ctx.drawLight(prop.x, prop.y - 82, 180, flipped ? 0.45 : 1.0, flipped ? 0.96 : 0.76, 0.38, 0.55);
          break;
        }
        case 'elevator':
          ctx.drawQuad('prop_elevator', prop.x, prop.y - 90, 200, 184, 0, 1, 1, 1, 1);
          ctx.drawLight(prop.x, prop.y - 120, 260, 1.0, 0.86, 0.52, 0.6);
          break;
        case 'deathmatch_totem':
        case 'time_trial_start':
        case 'time_trial_goal':
          ctx.drawQuad('prop_totem', prop.x, prop.y - 90, 104, 168, 0, 1, 1, 1, 1);
          ctx.drawLight(prop.x, prop.y - 110, 280, 1.0, 0.76, 0.36, 0.7);
          break;
        case 'bubble_spawner':
          ctx.drawQuad('prop_pedestal', prop.x, prop.y - 42, 86, 86, 0, 0.7, 0.88, 0.95, 0.9);
          break;
        default:
          break;
      }
    }
  }

  private drawPickups(ctx: RigDrawContext, state: SimState, pickups: readonly RoomPickupDef[], timeSec: number): void {
    for (let i = 0; i < pickups.length; i++) {
      const pk = pickups[i];
      if (state.progression.collectedPickups.includes(pk.id)) continue;

      const hover = Math.sin(timeSec * 3.8 + i * 1.4) * 10;
      const py = pk.y - 46 + hover;
      let region: AtlasRegionKey = 'pickup_spark';
      let customKey = '';
      let lightCol: readonly [number, number, number] = [1.0, 0.82, 0.38];
      let size = 76;

      switch (pk.kind) {
        case 'golden_feather':
          region = 'pickup_feather';
          customKey = 'feather';
          lightCol = [1.0, 0.88, 0.42];
          size = 92;
          break;
        case 'spirit':
        case 'witch_fragment':
          region = 'pickup_spirit';
          customKey = 'spirit';
          lightCol = [0.62, 0.9, 1.0];
          size = 86;
          break;
        case 'ability':
        case 'torpedo':
          region = 'pickup_ability';
          lightCol = [1.0, 0.74, 0.45];
          size = 96;
          ctx.drawQuad('prop_pedestal', pk.x, pk.y - 28, 92, 82, 0, 1, 1, 1, 1);
          break;
        case 'oil_vial':
          region = 'pickup_vial';
          break;
        case 'vessel_slot':
          region = 'pickup_vessel';
          break;
        case 'trinket':
        case 'trinket_slot':
        case 'workshop_token':
        case 'scrounge_part':
          region = 'pickup_trinket';
          lightCol = [0.64, 0.96, 0.86];
          break;
        case 'golden_key':
          region = 'pickup_key';
          lightCol = [1.0, 0.88, 0.42];
          break;
        case 'story_page':
          region = 'pickup_page';
          lightCol = [0.96, 0.9, 0.72];
          break;
        case 'family_rescue':
          region = 'family_chick';
          customKey = pk.familyId === 'pip' ? 'pip' : '';
          lightCol = [1.0, 0.92, 0.65];
          size = 84;
          break;
        case 'sparks':
        default:
          region = 'pickup_spark';
          size = 64;
          break;
      }

      // Radiant halo behind pickup
      ctx.drawQuad('soft_circle', pk.x, py, size * 1.65, size * 1.65, 0, lightCol[0], lightCol[1], lightCol[2], 0.34);
      const usedCustom = customKey
        ? ctx.drawCustomSprite(customKey, pk.x, py, size, size, Math.sin(timeSec * 2 + i) * 0.12, false, 1, 1, 1, 1)
        : false;
      if (!usedCustom) {
        ctx.drawQuad(region, pk.x, py, size, size, Math.sin(timeSec * 2 + i) * 0.12, 1, 1, 1, 1, 0, 0.75, 1);
      }
      ctx.drawLight(pk.x, py, 240, lightCol[0], lightCol[1], lightCol[2], 0.75);
    }
  }

  private drawBubbles(ctx: RigDrawContext, bubbles: readonly BubbleState[], timeSec: number): void {
    for (let i = 0; i < bubbles.length; i++) {
      const b = bubbles[i];
      if (b.respawnTicks > 0) continue;
      const wobbleX = 1 + Math.sin(timeSec * 5 + b.phase) * 0.06;
      const wobbleY = 1 - Math.sin(timeSec * 5 + b.phase) * 0.06;
      ctx.drawQuad('prop_bubble', b.x, b.y, 108 * wobbleX, 108 * wobbleY, 0, 1, 1, 1, 0.92);
      ctx.drawLight(b.x, b.y, 160, 0.68, 0.92, 1.0, 0.42);
    }
  }
}
