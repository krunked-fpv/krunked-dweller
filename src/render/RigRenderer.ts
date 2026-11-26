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

    // Custom pack player sprite fallback (s_player_spine is skeletal with 0 TPAG frames, so Built-In burlap rig renders smoothly!)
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

    // Pose kinematics with organic breathing & sprint squash/stretch
    const isSliding = p.slideTicks > 0;
    const isClimbing = p.climbing;
    const isHovering = p.hovering;
    const isSlamming = p.slamming;
    const isSoaring = p.soaring;

    const breathe = Math.sin(timeSec * 3.4);
    let bodyLean = p.vx * 0.024;
    let bodyY = py - 66 + breathe * 1.6;
    let bodyH = 112;
    let bodyW = 94;

    if (isSliding) {
      bodyLean = facing * 0.72;
      bodyY = py - 34;
      bodyH = 84;
      bodyW = 104;
    } else if (isSlamming) {
      bodyLean = 0;
      bodyY = py - 76;
      bodyH = 122;
      bodyW = 78;
    } else if (isSoaring) {
      bodyLean = p.vx * 0.015;
      bodyY = py - 74;
      bodyH = 118;
      bodyW = 82;
    } else if (p.grounded && speedRatio > 0.06) {
      bodyY += Math.abs(Math.sin(timeSec * (11 + speedRatio * 7))) * -8;
    } else if (!p.grounded) {
      bodyY += Math.max(-8, Math.min(8, p.vy * 0.28));
    }

    if (!usedCustom) {
      // Articulated little dark songbird feet
      const stridePhase = timeSec * (10.5 + speedRatio * 8.5);
      const strideAmp = p.grounded ? speedRatio * 0.72 : 0.28;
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
        px - facing * 11 + Math.sin(legLRot) * 14,
        py - 20,
        15,
        40,
        legLRot,
        0.14,
        0.12,
        0.18,
        invulnBlink,
        flash,
      );
      // Front leg
      ctx.drawQuad(
        'limb_seg',
        px + facing * 11 + Math.sin(legRRot) * 14,
        py - 20,
        15,
        40,
        legRRot,
        0.2,
        0.18,
        0.24,
        invulnBlink,
        flash,
      );

      // Fluttering frayed burlap scarf tail behind Cinder
      const scarfFlutter = Math.sin(timeSec * (8 + speedRatio * 10)) * (0.14 + speedRatio * 0.16);
      ctx.drawQuad(
        'cinder_scarf_tail',
        px - facing * 42,
        bodyY - 14 + Math.sin(timeSec * 6) * 3,
        66 * facing,
        42,
        (-0.18 + scarfFlutter - p.vx * 0.015) * facing,
        1,
        1,
        1,
        invulnBlink,
        flash,
      );

      // Hover / Soar fluttering dark feathered wings behind poncho
      if (isHovering || isSoaring || !p.grounded) {
        const wingFlap = isHovering
          ? Math.sin(timeSec * 36) * 0.65
          : isSoaring
            ? -0.55 + Math.sin(timeSec * 24) * 0.25
            : Math.max(-0.4, Math.min(0.45, p.vy * 0.03));
        const wingScale = isHovering || isSoaring ? 1.18 : 0.82;
        ctx.drawQuad(
          'wing_feather',
          px - facing * 36,
          bodyY - 10,
          82 * wingScale * -facing,
          56 * wingScale,
          wingFlap * facing,
          0.78,
          0.76,
          0.86,
          invulnBlink,
          flash,
        );
        ctx.drawQuad(
          'wing_feather',
          px + facing * 26,
          bodyY - 12,
          74 * wingScale * facing,
          52 * wingScale,
          -wingFlap * facing,
          0.72,
          0.7,
          0.8,
          invulnBlink,
          flash,
        );
      }

      // Iconic Stitched Patchwork Burlap Poncho Cloak!
      const cloakSway = bodyLean - p.vx * 0.013 + Math.sin(timeSec * 4.2) * 0.035;
      ctx.drawQuad(
        'cinder_poncho',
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
        relightGlow ? 0.9 : 0.35,
        relightGlow ? 1 : 0,
      );

      // Iconic Pointed Stitched Burlap Hood & Expressive Huge-Eyed Songbird Head!
      const headX = px + facing * (isSliding ? 26 : 3) + Math.sin(bodyLean) * 16;
      const headY = bodyY - (isSliding ? 24 : 52);
      const headTilt = isSliding ? facing * 0.26 : p.vy * 0.008 * facing + breathe * 0.025;
      ctx.drawQuad(
        'cinder_hood',
        headX,
        headY,
        106 * facing,
        106,
        headTilt,
        1,
        1,
        1,
        invulnBlink,
        flash,
        relightGlow ? 0.92 : 0.3,
        relightGlow ? 1 : 0,
      );

      // Optional Crown Hat collectible cosmetic perched on hood
      if (p.wearingCrownHat) {
        ctx.drawQuad('crown_hat', headX + facing * 2, headY - 46, 44 * facing, 30, headTilt - facing * 0.08, 1, 1, 1, invulnBlink, flash);
      }
    }

    // Held Charred Matchstick Staff & Multi-Layered Living Flame + Rising Smoke
    const handX = px + facing * (isSliding ? 36 : 26);
    const handY = bodyY - (isSliding ? 6 : 8);
    let staffAngle = facing > 0 ? -0.48 : Math.PI + 0.48;
    if (p.attackTicks > 0) {
      const swingT = 1 - p.attackTicks / PHYSICS.ATTACK_DURATION_TICKS;
      const baseDir = Math.atan2(p.attackDirY, p.attackDirX || facing);
      const comboSign = p.attackCombo === 0 ? 1 : -1;
      staffAngle = baseDir + (swingT - 0.5) * 2.15 * comboSign;
    } else if (p.slingshotAiming) {
      staffAngle = p.slingshotAimAngle;
    } else if (isSlamming) {
      staffAngle = Math.PI * 0.5;
    } else if (isSoaring) {
      staffAngle = -Math.PI * 0.5;
    } else {
      staffAngle += Math.sin(timeSec * 4.2) * 0.05;
    }

    const tipX = handX + Math.cos(staffAngle) * 62;
    const tipY = handY + Math.sin(staffAngle) * 62;

    if (matchInHand) {
      const usedCustomMatch = ctx.drawCustomSprite(
        'matchstick',
        handX + Math.cos(staffAngle) * 24,
        handY + Math.sin(staffAngle) * 24,
        24,
        124,
        staffAngle + Math.PI * 0.5,
        false,
        1,
        1,
        1,
        invulnBlink,
        flash,
      );
      if (!usedCustomMatch) {
        ctx.drawQuad(
          'matchstick_shaft',
          handX + Math.cos(staffAngle) * 24,
          handY + Math.sin(staffAngle) * 24,
          124,
          26,
          staffAngle,
          1,
          1,
          1,
          invulnBlink,
          flash,
        );
      }

      // Subtle curling gray smoke wisp rising above flame tip
      const smokePhase = (timeSec * 0.85) % 1;
      ctx.drawQuad(
        'smoke_wisp',
        tipX - p.vx * 1.4 + Math.sin(timeSec * 3.6) * 8,
        tipY - 38 - smokePhase * 42,
        28 + smokePhase * 22,
        28 + smokePhase * 22,
        timeSec * 0.6,
        0.72,
        0.78,
        0.86,
        (1 - smokePhase) * 0.24,
      );

      // Multi-layered organic living flame (outer ember aura + mid tongue + white-hot core)
      const fW = 46 * flame.scale;
      const fH = 74 * flame.scale;
      const fSway = Math.sin(timeSec * 16) * 0.14 - p.vx * 0.022;
      ctx.drawQuad(
        'soft_circle',
        tipX,
        tipY - fH * 0.24,
        fW * 2.1,
        fH * 1.65,
        0,
        flame.r,
        flame.g * 0.72,
        flame.b * 0.45,
        0.34,
      );
      ctx.drawQuad(
        'flame_plume',
        tipX,
        tipY - fH * 0.34,
        fW,
        fH,
        fSway,
        flame.r,
        flame.g,
        flame.b,
        0.95,
      );
      ctx.drawQuad(
        'flame_plume',
        tipX + Math.sin(timeSec * 22) * 2,
        tipY - fH * 0.22,
        fW * 0.56,
        fH * 0.58,
        -fSway * 0.6,
        1.0,
        0.97,
        0.82,
        0.92,
      );
      // Smooth dynamic matchstick lightmap punch-out!
      ctx.drawLight(tipX, tipY - 12, flame.lightRadius, flame.r, flame.g, flame.b, flame.lightIntensity);
    } else {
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
        case 'lightbeam': {
          // Dramatic glowing gothic lightbeam ribbon (outer aura + blinding core + leading flare)
          const beamPulse = 0.92 + Math.sin(timeSec * 36 + pr.id) * 0.14;
          const beamLen = Math.max(180, d * 5.2);
          const beamH = Math.max(38, d * 1.35) * beamPulse;
          ctx.drawQuad('lightbeam_ribbon', px, py, beamLen, beamH * 1.45, angle, r, g, b, 0.58);
          ctx.drawQuad('lightbeam_ribbon', px, py, beamLen * 0.96, beamH * 0.62, angle, 1.0, 0.96, 0.86, 0.96);
          ctx.drawQuad(
            'soft_circle',
            px + Math.cos(angle) * (beamLen * 0.36),
            py + Math.sin(angle) * (beamLen * 0.36),
            beamH * 1.2,
            beamH * 1.2,
            0,
            1.0,
            0.92,
            0.72,
            0.78,
          );
          ctx.drawLight(px, py, Math.max(320, beamLen * 1.15), r, g, b, 1.05);
          break;
        }
        case 'web_shot':
          ctx.drawQuad('soft_circle', px, py, d * 1.6, d * 1.6, timeSec * 7, 0.84, 0.9, 1.0, 0.48);
          ctx.drawQuad('ink_circle', px, py, d * 0.95, d * 0.95, timeSec * 5, 0.92, 0.94, 0.98, 0.95);
          ctx.drawLight(px, py, 140, 0.78, 0.86, 1.0, 0.45);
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
        ctx.drawQuad('wing_feather', ex - e.w * 0.46, cy + bob * 8, e.w * 0.82, e.h * 0.6, wingAng, r, g, b, 0.94, flash);
        ctx.drawQuad('wing_feather', ex + e.w * 0.46, cy + bob * 8, -e.w * 0.82, e.h * 0.6, -wingAng, r, g, b, 0.94, flash);
        ctx.drawQuad('enemy_flier', ex, cy + bob * 8, e.w * 0.92 * e.facing, e.h * 0.88, bob * 0.05, r * 1.15, g * 1.15, b * 1.15, 0.98, flash, outline, outlineStyle);
        if (e.archetype === 'lantern_moth' || e.archetype === 'ash_wisp') {
          ctx.drawLight(ex, cy + bob * 8, 220, 1.0, 0.72, 0.38, 0.65);
        }
      } else if (
        e.archetype === 'keep_sentinel' ||
        e.archetype === 'porcelain_doll' ||
        e.archetype === 'crypt_ghoul' ||
        e.archetype === 'abyss_stalker'
      ) {
        // Tall shrouded gothic sentinel foes with pale masks
        const legSwing = Math.sin(timeSec * 9 + e.id) * (Math.abs(e.vx) > 0.5 ? 0.5 : 0.08);
        ctx.drawQuad('limb_seg', ex - 12, ey - 26, 16, 48, legSwing, r * 0.45, g * 0.45, b * 0.45, 1, flash);
        ctx.drawQuad('limb_seg', ex + 12, ey - 26, 16, 48, -legSwing, r * 0.55, g * 0.55, b * 0.55, 1, flash);
        ctx.drawQuad('enemy_sentinel', ex, cy, e.w * 1.12 * e.facing, e.h * 1.06, e.vx * 0.02, r * 1.18, g * 1.18, b * 1.18, 1, flash, outline, outlineStyle);
        ctx.drawQuad('thorn_blade', ex + e.facing * (e.w * 0.5), cy + 6, 66 * e.facing, 22, isWindup ? -0.65 * e.facing : 0.2 * e.facing, 0.88, 0.85, 0.92, 1, flash);
      } else {
        // Scuttling armored thorny crawlers, hoppers, spitters, leeches, beetles
        const legCycle = Math.sin(timeSec * 14 + e.id);
        for (let leg = -1; leg <= 1; leg++) {
          ctx.drawQuad(
            'limb_seg',
            ex + leg * (e.w * 0.28),
            ey - 16,
            11,
            34,
            leg * 0.3 + legCycle * 0.35 * (leg === 0 ? -1 : 1),
            r * 0.45,
            g * 0.45,
            b * 0.45,
            1,
            flash,
          );
        }
        ctx.drawQuad('enemy_crawler', ex, cy + 4, e.w * 1.12 * e.facing, e.h * 0.92, bob * 0.05, r * 1.18, g * 1.18, b * 1.18, 1, flash, outline, outlineStyle);
        ctx.drawQuad('thorn_blade', ex - e.facing * 12, cy - e.h * 0.36, e.w * 0.52, 20, -0.4 * e.facing, r * 1.2, g * 1.2, b * 1.2, 1, flash);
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
  // ARTICULATED BOSS RIGS (All 13 Bespoke Gothic Bosses + Sub-Entities)
  // ==========================================================================

  /** Draws an articulated limb segment cleanly connecting (ax, ay) -> (bx, by). */
  private drawLimbBetween(
    ctx: RigDrawContext,
    ax: number,
    ay: number,
    bx: number,
    by: number,
    thickness: number,
    r: number,
    g: number,
    b: number,
    a: number,
    flash: number,
  ): void {
    const dx = bx - ax;
    const dy = by - ay;
    const len = Math.max(8, Math.hypot(dx, dy) + 10);
    const rot = Math.atan2(dy, dx) - Math.PI * 0.5;
    ctx.drawQuad('limb_seg', (ax + bx) * 0.5, (ay + by) * 0.5, thickness, len, rot, r, g, b, a, flash);
  }

  /**
   * Draws a weapon or prop quad so a specific normalized texture grip point
   * (normGripX, normGripY in -0.5..+0.5 relative to quad center) stays pinned
   * squarely inside (socketX, socketY) for any rotation and facing flip.
   */
  private drawSocketedQuad(
    ctx: RigDrawContext,
    region: AtlasRegionKey,
    socketX: number,
    socketY: number,
    w: number,
    h: number,
    rotRad: number,
    normGripX: number,
    normGripY: number,
    r: number,
    g: number,
    b: number,
    a: number,
    flash = 0,
    outline = 0,
    outlineStyle = 0,
  ): void {
    const lx = normGripX * w;
    const ly = normGripY * h;
    const cos = Math.cos(rotRad);
    const sin = Math.sin(rotRad);
    const cx = socketX - (lx * cos - ly * sin);
    const cy = socketY - (lx * sin + ly * cos);
    ctx.drawQuad(region, cx, cy, w, h, rotRad, r, g, b, a, flash, outline, outlineStyle);
  }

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
      switch (boss.id) {
        case 'briar_warden':
          this.drawBriarWardenRig(ctx, boss, bx, by, flash, enraged, telegraph, outline, outlineStyle, timeSec);
          break;
        case 'brood_swarm':
          this.drawBroodSwarmRig(ctx, boss, bx, by, flash, enraged, telegraph, outline, outlineStyle, timeSec);
          break;
        case 'sluice_matron':
          this.drawSluiceMatronRig(ctx, boss, bx, by, flash, enraged, telegraph, outline, outlineStyle, timeSec);
          break;
        case 'abyssal_maw':
          this.drawAbyssalMawRig(ctx, boss, bx, by, flash, enraged, telegraph, outline, outlineStyle, timeSec);
          break;
        case 'hilda_hollow':
          this.drawHildaHollowRig(ctx, boss, bx, by, flash, enraged, telegraph, outline, outlineStyle, timeSec);
          break;
        case 'autumn_sovereign':
          this.drawAutumnSovereignRig(ctx, boss, bx, by, flash, enraged, telegraph, outline, outlineStyle, timeSec);
          break;
        case 'moonchorus':
          this.drawMoonchorusRig(ctx, boss, bx, by, flash, enraged, telegraph, outline, outlineStyle, timeSec);
          break;
        case 'nest_collective':
          this.drawNestCollectiveRig(ctx, boss, bx, by, flash, enraged, telegraph, outline, outlineStyle, timeSec);
          break;
        case 'looking_glass_weaver':
          this.drawLookingGlassWeaverRig(ctx, boss, bx, by, flash, enraged, telegraph, outline, outlineStyle, timeSec);
          break;
        case 'sevenfold_shrine':
          this.drawSevenfoldShrineRig(ctx, boss, bx, by, flash, enraged, telegraph, outline, outlineStyle, timeSec);
          break;
        case 'barrow_keeper':
          this.drawBarrowKeeperRig(ctx, boss, bx, by, flash, enraged, telegraph, outline, outlineStyle, timeSec);
          break;
        case 'tin_effigy':
          this.drawTinEffigyRig(ctx, boss, bx, by, flash, enraged, telegraph, outline, outlineStyle, timeSec);
          break;
        case 'briar_empress':
          this.drawBriarEmpressRig(ctx, boss, bx, by, flash, enraged, telegraph, outline, outlineStyle, timeSec);
          break;
      }
    }

    // Render orbiting/summoned boss sub-entities with dedicated visuals per sub.kind
    for (let i = 0; i < boss.subEntities.length; i++) {
      this.drawBossSubEntity(ctx, boss, boss.subEntities[i], i, enraged, timeSec);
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

  private drawBossSubEntity(
    ctx: RigDrawContext,
    boss: BossState,
    sub: BossState['subEntities'][number],
    index: number,
    enraged: boolean,
    timeSec: number,
  ): void {
    const x = sub.x;
    const y = sub.y;
    const kind = sub.kind;

    switch (kind) {
      case 'wasp': {
        const buzz = Math.sin(timeSec * 34 + index * 2.1) * 0.65;
        const dir = sub.vx >= 0 ? 1 : -1;
        ctx.drawQuad('wing_feather', x - 14, y - 14, 34, 22, -0.4 + buzz, 0.82, 0.98, 0.74, 0.72);
        ctx.drawQuad('wing_feather', x + 14, y - 14, -34, 22, 0.4 - buzz, 0.82, 0.98, 0.74, 0.72);
        ctx.drawQuad('ink_circle', x, y, 42, 30, Math.atan2(sub.vy, sub.vx || dir) * 0.2, 0.68, 0.88, 0.36, 0.98, 0, 0.5, 0);
        ctx.drawQuad('thorn_blade', x - dir * 18, y + 4, 28 * -dir, 12, 0.2 * dir, 0.22, 0.2, 0.16, 1);
        ctx.drawQuad('soft_circle', x + dir * 10, y - 3, 12, 12, 0, 1.0, 0.94, 0.42, 0.95);
        ctx.drawLight(x, y, 125, 0.74, 0.98, 0.44, 0.48);
        break;
      }
      case 'mine': {
        const pulse = 0.85 + Math.sin(timeSec * 12 + index) * 0.15;
        for (let k = 0; k < 6; k++) {
          const a = sub.angle + (k * Math.PI) / 3;
          ctx.drawQuad('thorn_blade', x + Math.cos(a) * 20, y + Math.sin(a) * 20, 32, 14, a, 0.42, 0.52, 0.56, 1);
        }
        ctx.drawQuad('ink_circle', x, y, 46, 46, sub.angle, 0.26, 0.36, 0.42, 1, 0, 0.65, 2);
        ctx.drawQuad('soft_circle', x, y, 22 * pulse, 22 * pulse, 0, 1.0, 0.32, 0.26, 0.92);
        ctx.drawLight(x, y, 150, 1.0, 0.38, 0.26, 0.55 * pulse);
        break;
      }
      case 'wisp': {
        const bob = Math.sin(timeSec * 8 + index * 1.7) * 6;
        ctx.drawQuad('soft_circle', x, y + bob, 64, 64, 0, 1.0, 0.58, 0.28, 0.42);
        ctx.drawQuad('flame_plume', x, y + bob - 4, 42, 58, Math.sin(timeSec * 12 + index) * 0.2, 1.0, 0.68, 0.32, 0.96);
        ctx.drawLight(x, y + bob, 175, 1.0, 0.62, 0.28, 0.68);
        break;
      }
      case 'leaf':
      case 'leaf_blade': {
        const spin = sub.angle + timeSec * 7.5;
        const isAutumn = boss.id === 'autumn_sovereign';
        const lr = isAutumn ? 1.0 : enraged ? 0.96 : 0.66;
        const lg = isAutumn ? 0.62 : enraged ? 0.38 : 0.94;
        const lb = isAutumn ? 0.22 : enraged ? 0.34 : 0.46;
        ctx.drawQuad(isAutumn ? 'autumn_leaf' : 'thorn_blade', x, y, isAutumn ? 56 : 74, isAutumn ? 56 : 34, spin, lr, lg, lb, 0.98, 0, 0.65, enraged ? 2 : 0);
        ctx.drawLight(x, y, 130, lr, lg, lb, 0.48);
        break;
      }
      case 'mask': {
        const sway = Math.sin(timeSec * 4.5 + index * 1.9) * 0.16;
        ctx.drawQuad('soft_circle', x, y, 92, 92, 0, 0.64, 0.88, 1.0, 0.34);
        ctx.drawQuad('boss_mask', x, y, 64, 78, sway, 1.0, 0.96, 0.88, 0.98, 0, 0.72, 1);
        ctx.drawLight(x, y, 185, 0.74, 0.9, 1.0, 0.62);
        break;
      }
      case 'node': {
        const crackle = Math.sin(timeSec * 24 + index * 2.3);
        ctx.drawQuad('hive_cocoon', x, y, 48, 56, sub.angle * 0.3, 0.46, 0.34, 0.74, 0.98, 0, 0.75, 2);
        ctx.drawQuad('slash_arc', x, y, 66, 66, timeSec * 11 + index, 0.54, 0.94, 1.0, 0.52 + 0.3 * Math.abs(crackle));
        ctx.drawQuad('soft_circle', x, y, 26, 26, 0, 0.68, 0.94, 1.0, 0.88);
        ctx.drawLight(x, y, 170, 0.56, 0.84, 1.0, 0.66);
        break;
      }
      case 'mirror_clone': {
        const shimmer = 0.52 + Math.sin(timeSec * 8 + index) * 0.14;
        ctx.drawQuad('mirror_frame', x, y - 40, 108, 138, 0, 0.78, 0.88, 1.0, shimmer * 0.65);
        ctx.drawQuad('cloak_body', x, y - 28, 72 * boss.facing, 104, Math.sin(timeSec * 4 + index) * 0.08, 0.84, 0.9, 1.0, shimmer, 0, 0.55, 1);
        ctx.drawQuad('ink_circle', x, y - 92, 42, 42, 0, 0.94, 0.94, 1.0, shimmer + 0.12);
        ctx.drawLight(x, y - 40, 180, 0.76, 0.88, 1.0, 0.46);
        break;
      }
      case 'spirit_bell': {
        const toll = Math.sin(timeSec * 7 + index * 1.1) * 0.26;
        ctx.drawQuad('soft_circle', x, y, 82, 82, 0, 1.0, 0.84, 0.4, 0.34);
        ctx.drawQuad('spirit_bell', x, y, 58, 66, toll, 1.0, 0.94, 0.72, 0.98, 0, 0.75, 1);
        ctx.drawLight(x, y, 175, 1.0, 0.84, 0.42, 0.62);
        break;
      }
      case 'saw': {
        const spin = timeSec * 15 + index * 1.4;
        ctx.drawQuad('clockwork_gear', x, y, 76, 76, spin, 0.86, 0.88, 0.92, 0.98, 0, 0.75, 2);
        ctx.drawQuad('soft_circle', x, y, 30, 30, 0, 1.0, 0.72, 0.34, 0.65);
        ctx.drawLight(x, y, 150, 1.0, 0.7, 0.32, 0.54);
        break;
      }
      case 'empress_hand': {
        const side = x >= boss.x ? 1 : -1;
        const rot = sub.angle + Math.sin(timeSec * 4.5 + index) * 0.14;
        ctx.drawQuad('soft_circle', x, y, 160, 160, 0, 1.0, 0.28, 0.42, 0.28);
        ctx.drawQuad('empress_hand', x, y, 118 * side, 138, rot, 1.0, 0.88, 0.92, 0.98, 0, 0.88, 2);
        ctx.drawLight(x, y, 250, 1.0, 0.36, 0.46, 0.76);
        break;
      }
      default: {
        const spin = sub.angle + timeSec * 5;
        ctx.drawQuad(
          'thorn_blade',
          x,
          y,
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
        ctx.drawLight(x, y, 130, enraged ? 1.0 : 0.68, enraged ? 0.34 : 0.95, 0.4, 0.45);
        break;
      }
    }
  }

  /** Boss #1: The Briar Warden (Hooded Scarecrow-Gardener with Socketed Crescent Scythe) */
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
    const footLX = kneeLX - Math.sin(stride) * 10 + (airborne ? 8 * f : 0);
    const footRX = kneeRX + Math.sin(stride) * 10 + (airborne ? 8 * f : 0);

    this.drawLimbBetween(ctx, bx - 18, hipY, kneeLX, kneeLY, 26, 0.24, 0.2, 0.22, 1, flash);
    this.drawLimbBetween(ctx, kneeLX, kneeLY, footLX, by - 4, 24, 0.18, 0.15, 0.18, 1, flash);
    this.drawLimbBetween(ctx, bx + 18, hipY, kneeRX, kneeRY, 26, 0.28, 0.23, 0.24, 1, flash);
    this.drawLimbBetween(ctx, kneeRX, kneeRY, footRX, by - 4, 24, 0.22, 0.18, 0.2, 1, flash);

    // Full draped multi-layered gardener mantle overlapping knees cleanly
    const cloakR = enraged ? 0.5 : 0.36;
    const cloakG = enraged ? 0.22 : 0.4;
    const cloakB = enraged ? 0.3 : 0.35;
    ctx.drawQuad('cloak_body', bx, by - 128, boss.w * 1.12 * f, boss.h * 0.78, sway, cloakR * 0.82, cloakG * 0.82, cloakB * 0.85, 1, flash, outline, outlineStyle);
    ctx.drawQuad('cloak_body', bx + f * 4, by - 156, boss.w * 0.94 * f, boss.h * 0.58, sway * 0.85, cloakR, cloakG, cloakB, 1, flash, outline * 0.6, outlineStyle);

    // Shoulder thorny bramble pauldrons
    ctx.drawQuad('thorn_blade', bx - 56, by - 214, 92, 38, -0.52 + sway, 0.44, 0.58, 0.38, 1, flash);
    ctx.drawQuad('thorn_blade', bx + 56, by - 214, -92, 38, 0.52 + sway, 0.44, 0.58, 0.38, 1, flash);

    // Opposite grounded/swinging lantern arm (drawn behind main scythe arm)
    const offShoulderX = bx - f * 36;
    const offShoulderY = by - 202;
    const offHandX = bx - f * 56;
    const offHandY = by - 144 + Math.sin(timeSec * 3.8) * 8;
    this.drawLimbBetween(ctx, offShoulderX, offShoulderY, offHandX, offHandY, 20, 0.38, 0.3, 0.26, 1, flash);
    const lanternSway = Math.sin(timeSec * 5) * 0.14;
    ctx.drawQuad('prop_lantern', offHandX - f * 8, offHandY + 34, 46, 68, lanternSway, 1, 1, 1, 1, flash);
    ctx.drawLight(offHandX - f * 8, offHandY + 36, 220, 1.0, 0.78, 0.38, 0.62);

    // 2-segment shoulder -> bent elbow -> forearm gripping crescent scythe squarely in hand
    const isSweeping = boss.aiPattern.includes('sweep') || boss.aiPattern.includes('dash');
    const upperAngle = telegraph ? -1.15 : isSweeping ? 0.38 : -0.32 + Math.sin(timeSec * 3.8) * 0.14;
    const foreAngle = upperAngle + (telegraph ? -0.55 : isSweeping ? 0.32 : 0.68);

    const shoulderX = bx + f * 32;
    const shoulderY = by - 202;
    const elbowX = shoulderX + Math.cos(upperAngle) * f * 44;
    const elbowY = shoulderY + Math.sin(upperAngle) * 44 + 10;
    const handX = elbowX + Math.cos(foreAngle) * f * 42;
    const handY = elbowY + Math.sin(foreAngle) * 42;

    this.drawLimbBetween(ctx, shoulderX, shoulderY, elbowX, elbowY, 22, 0.44, 0.32, 0.28, 1, flash);
    this.drawLimbBetween(ctx, elbowX, elbowY, handX, handY, 20, 0.5, 0.38, 0.32, 1, flash);

    // Socketed Crescent Gardener Scythe: handle grip (tx=54/256, ty=123/160) anchored EXACTLY at (handX, handY)!
    const weaponAngle = telegraph ? -1.32 : isSweeping ? 0.52 : -0.22 + Math.sin(timeSec * 3.8) * 0.12;
    const scytheRot = weaponAngle * f;
    this.drawSocketedQuad(
      ctx,
      'boss_scythe',
      handX,
      handY,
      216 * f,
      138,
      scytheRot,
      (54 - 128) / 256,
      (123 - 80) / 160,
      enraged ? 1.0 : 0.94,
      enraged ? 0.82 : 0.94,
      enraged ? 0.82 : 0.98,
      1,
      flash,
      telegraph ? 0.95 : 0.45,
      enraged ? 2 : 0,
    );
    // Clenched gauntlet hand wrapping over the scythe wooden shaft
    ctx.drawQuad('ink_circle', handX, handY, 24, 24, 0, 0.36, 0.28, 0.24, 1, flash);

    // Hooded thorny lantern head
    const headY = by - boss.h * 0.86 + Math.sin(timeSec * 3.2) * 5;
    ctx.drawQuad('boss_hood', bx + f * 6, headY, 138 * f, 138, sway * 0.7, 1, 1, 1, 1, flash, outline, outlineStyle);

    // Blazing enraged crimson eyes in Phase 2
    if (enraged) {
      ctx.drawQuad('soft_circle', bx + f * 6 - 14, headY - 4, 28, 28, 0, 1.0, 0.22, 0.26, 0.96);
      ctx.drawQuad('soft_circle', bx + f * 6 + 18, headY - 4, 28, 28, 0, 1.0, 0.22, 0.26, 0.96);
    }
  }

  /** Boss #2: The Brood Swarm (Floating Bioluminescent Bog-Hive Cocoon + Buzzing Wings) */
  private drawBroodSwarmRig(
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
    const hover = Math.sin(timeSec * 4.2) * 14;
    const cy = by - boss.h * 0.58 + hover;
    const pulse = 1 + Math.sin(timeSec * (telegraph ? 18 : 6.5)) * (telegraph ? 0.09 : 0.045);

    // Bioluminescent bog-hive halo
    ctx.drawQuad('soft_circle', bx, cy, boss.w * 1.55 * pulse, boss.h * 1.45 * pulse, 0, 0.56, 0.96, 0.44, 0.24);
    ctx.drawLight(bx, cy, 320, 0.62, 0.98, 0.48, 0.68);

    // 2 pairs of rapidly buzzing translucent gossamer wings
    const buzz1 = Math.sin(timeSec * 34) * 0.52;
    const buzz2 = Math.cos(timeSec * 30) * 0.44;
    ctx.drawQuad('wing_feather', bx - 84, cy - 28, 128, 84, -0.35 + buzz1, 0.74, 0.96, 0.72, 0.74, flash);
    ctx.drawQuad('wing_feather', bx + 84, cy - 28, -128, 84, 0.35 - buzz1, 0.74, 0.96, 0.72, 0.74, flash);
    ctx.drawQuad('wing_feather', bx - 74, cy + 16, 102, 64, 0.2 + buzz2, 0.64, 0.88, 0.66, 0.62, flash);
    ctx.drawQuad('wing_feather', bx + 74, cy + 16, -102, 64, -0.2 - buzz2, 0.64, 0.88, 0.66, 0.62, flash);

    // Twitching insectoid legs beneath cocoon
    for (let k = -1; k <= 1; k++) {
      const twitch = Math.sin(timeSec * 12 + k * 1.8) * 10;
      this.drawLimbBetween(ctx, bx + k * 28, cy + 48, bx + k * 42 + twitch, cy + 92, 12, 0.22, 0.34, 0.22, 0.95, flash);
    }

    // Core pulsing bog-hive cocoon
    ctx.drawQuad(
      'hive_cocoon',
      bx,
      cy,
      boss.w * 0.96 * pulse,
      boss.h * 1.12 / Math.sqrt(pulse),
      Math.sin(timeSec * 3.2) * 0.08,
      enraged ? 0.96 : 0.86,
      enraged ? 0.88 : 1.0,
      enraged ? 0.42 : 0.78,
      1,
      flash,
      outline,
      outlineStyle,
    );

    // Cluster of glowing queen hive eyes
    const eyeCol = enraged ? [1.0, 0.42, 0.24] : [1.0, 0.94, 0.46];
    ctx.drawQuad('soft_circle', bx - 20, cy - 16, 22, 22, 0, eyeCol[0], eyeCol[1], eyeCol[2], 0.98);
    ctx.drawQuad('soft_circle', bx + 20, cy - 16, 22, 22, 0, eyeCol[0], eyeCol[1], eyeCol[2], 0.98);
    ctx.drawQuad('soft_circle', bx, cy - 30, 18, 18, 0, eyeCol[0], eyeCol[1], eyeCol[2], 0.95);

    // Ambient buzzing miniature escort drones if no wasp subEntities are active
    if (boss.subEntities.length === 0) {
      for (let d = 0; d < 3; d++) {
        const a = timeSec * 3.4 + (d * Math.PI * 2) / 3;
        const dx = bx + Math.cos(a) * 106;
        const dy = cy + Math.sin(a * 1.5) * 48;
        ctx.drawQuad('ink_circle', dx, dy, 22, 16, 0, 0.78, 0.94, 0.42, 0.9);
        ctx.drawQuad('wing_feather', dx, dy - 10, 26, 14, Math.sin(timeSec * 36 + d) * 0.5, 0.88, 1.0, 0.8, 0.7);
      }
    }
  }

  /** Boss #3: The Sluice Matron (Huge Segmented Armored Drain-Serpent + Snapping Mandibles) */
  private drawSluiceMatronRig(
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
    const wave = timeSec * (enraged ? 7.5 : 4.8);

    // 4 undulating mossy armored serpent body segments trailing behind
    for (let s = 4; s >= 1; s--) {
      const segX = bx - f * (s * 42);
      const segY = by - 58 - Math.sin(wave - s * 0.9) * 26 - (4 - s) * 10;
      const scale = 1.05 - s * 0.14;
      const tone = 0.72 + (4 - s) * 0.06;
      ctx.drawQuad('ink_circle', segX, segY, 118 * scale, 96 * scale, Math.sin(wave - s) * 0.18, 0.3 * tone, 0.56 * tone, 0.52 * tone, 1, flash, outline * 0.5, outlineStyle);
      // Dripping mossy carapace plates & dorsal spikes
      ctx.drawQuad('thorn_blade', segX, segY - 46 * scale, 64 * scale * f, 28 * scale, -0.5 * f, 0.42, 0.72, 0.48, 0.96, flash);
    }

    // Heavy armored front matron torso rising above culvert floor
    const torsoY = by - 118 + Math.sin(wave) * 10;
    ctx.drawQuad('cloak_body', bx, torsoY, boss.w * 0.86 * f, boss.h * 0.78, Math.sin(wave) * 0.08, 0.28, 0.5, 0.5, 1, flash, outline, outlineStyle);
    ctx.drawQuad('thorn_blade', bx - f * 42, torsoY - 56, 98 * f, 36, -0.65 * f, 0.48, 0.74, 0.54, 1, flash);

    // Snapping lower mandible claw plates
    const snap = telegraph ? 0.42 : Math.abs(Math.sin(timeSec * 6)) * 0.22;
    ctx.drawQuad('thorn_blade', bx + f * 62, torsoY + 14, 92 * f, 34, (0.28 + snap) * f, 0.76, 0.84, 0.78, 1, flash);

    // Armored leviathan drain head & snapping jaw
    const headX = bx + f * 32;
    const headY = by - boss.h * 0.78 + Math.sin(wave + 0.6) * 8;
    ctx.drawQuad('boss_jaw', headX, headY, 178 * f, 146, (-0.12 - snap * 0.45) * f, 0.86, 1.0, 0.94, 1, flash, outline, outlineStyle);

    // Glowing culvert lantern eyes
    const eyeX = headX + f * 18;
    const eyeY = headY - 22;
    ctx.drawQuad('soft_circle', eyeX, eyeY, 34, 34, 0, 0.54, 1.0, 0.82, 0.95);
    ctx.drawQuad('soft_circle', eyeX - f * 18, eyeY + 8, 22, 22, 0, 1.0, 0.84, 0.36, 0.92);
    ctx.drawLight(eyeX, eyeY, 280, 0.56, 1.0, 0.82, 0.78);
  }

  /** Boss #4: The Abyssal Maw (Towering Fanged Harbor Leviathan + Amber Angler Lure) */
  private drawAbyssalMawRig(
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
    const surge = Math.sin(timeSec * (enraged ? 7 : 4.4));
    const cy = by - boss.h * 0.56 + surge * 10;

    // Thrashing forked tail fins sweeping behind
    const tailWag = Math.sin(timeSec * (enraged ? 11 : 7)) * 0.42;
    ctx.drawQuad('wing_feather', bx - f * 108, cy + 8, 128 * -f, 82, (-0.42 + tailWag) * f, 0.22, 0.44, 0.58, 0.96, flash);
    ctx.drawQuad('wing_feather', bx - f * 108, cy + 32, 118 * -f, 74, (0.48 + tailWag) * f, 0.18, 0.36, 0.5, 0.94, flash);

    // Serrated dorsal fin ridge along spine
    ctx.drawQuad('wing_feather', bx - f * 32, cy - 66, 136 * -f, 84, -0.58 * f, 0.28, 0.54, 0.68, 0.95, flash);
    ctx.drawQuad('thorn_blade', bx - f * 10, cy - 82, 92 * f, 32, -0.78 * f, 0.56, 0.82, 0.92, 0.95, flash);

    // Lower pelvic harbor fins
    ctx.drawQuad('wing_feather', bx - f * 18, cy + 66, 94 * -f, 54, 0.65 * f, 0.24, 0.46, 0.6, 0.92, flash);

    // Massive dark oceanic leviathan body
    ctx.drawQuad('ink_circle', bx - f * 24, cy + 8, boss.w * 0.96, boss.h * 0.86, surge * 0.06, 0.18, 0.38, 0.52, 1, flash, outline, outlineStyle);

    // Towering fanged harbor maw snapping forward
    const chomp = telegraph ? -0.26 : Math.sin(timeSec * 6.5) * 0.09;
    ctx.drawQuad('boss_jaw', bx + f * 32, cy - 6, boss.w * 1.12 * f, boss.h * 0.98, chomp * f, 0.72, 0.9, 1.0, 1, flash, outline, outlineStyle);

    // Articulated glowing amber angler lure arching over brow!
    const stalkBaseX = bx + f * 14;
    const stalkBaseY = cy - 64;
    const stalkMidX = bx + f * 68;
    const stalkMidY = cy - 118 + Math.sin(timeSec * 5) * 8;
    const lureX = bx + f * 116 + Math.sin(timeSec * 6.2) * 10;
    const lureY = cy - 72 + Math.cos(timeSec * 6.2) * 12;
    this.drawLimbBetween(ctx, stalkBaseX, stalkBaseY, stalkMidX, stalkMidY, 10, 0.32, 0.46, 0.54, 1, flash);
    this.drawLimbBetween(ctx, stalkMidX, stalkMidY, lureX, lureY, 8, 0.46, 0.56, 0.52, 1, flash);

    const lurePulse = 1 + Math.sin(timeSec * 14) * 0.14;
    ctx.drawQuad('soft_circle', lureX, lureY, 68 * lurePulse, 68 * lurePulse, 0, 1.0, 0.72, 0.26, 0.52);
    ctx.drawQuad('ink_circle', lureX, lureY, 26, 26, 0, 1.0, 0.92, 0.52, 1);
    ctx.drawLight(lureX, lureY, 340, 1.0, 0.76, 0.3, 0.98);
  }

  /** Boss #5: Hilda the Hollow (Crooked Tall Ash-Witch + Pointed Hat + Cauldron Orb + Bell-Ladle) */
  private drawHildaHollowRig(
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
    const cackle = Math.sin(timeSec * (telegraph ? 14 : 3.8));
    const sway = cackle * 0.09;

    // Billowing tattered cinder shawl wings behind hunched body
    ctx.drawQuad('wing_feather', bx - f * 58, by - 122, 138 * -f, 92, (0.38 + sway) * f, 0.34, 0.28, 0.42, 0.94, flash);
    ctx.drawQuad('wing_feather', bx + f * 36, by - 114, 118 * f, 82, (-0.28 - sway) * f, 0.3, 0.24, 0.38, 0.88, flash);

    // Crooked spindly witch boots
    this.drawLimbBetween(ctx, bx - 16, by - 72, bx - 22, by - 4, 18, 0.2, 0.18, 0.24, 1, flash);
    this.drawLimbBetween(ctx, bx + 16, by - 72, bx + 22, by - 4, 18, 0.24, 0.2, 0.28, 1, flash);

    // Tall hunched ash-witch dress & cinder shawl
    ctx.drawQuad('cloak_body', bx, by - 112, boss.w * 1.06 * f, boss.h * 0.84, sway + 0.08 * f, 0.42, 0.36, 0.48, 1, flash, outline, outlineStyle);

    // Hovering glowing iron cauldron orb in off-hand
    const orbX = bx - f * 66;
    const orbY = by - 134 + Math.sin(timeSec * 5.2) * 10;
    const flameBoost = enraged ? 1.25 : 1.0;
    ctx.drawQuad('soft_circle', orbX, orbY, 96 * flameBoost, 96 * flameBoost, 0, 1.0, enraged ? 0.34 : 0.5, 0.22, enraged ? 0.52 : 0.4);
    ctx.drawQuad('ink_circle', orbX, orbY, 54, 54, 0, 0.22, 0.2, 0.26, 1, flash, 0.7, enraged ? 2 : 1);
    ctx.drawQuad('flame_plume', orbX, orbY - 26, 46 * flameBoost, 62 * flameBoost, Math.sin(timeSec * 16) * 0.18, 1.0, enraged ? 0.38 : 0.56, 0.24, 0.95);
    ctx.drawLight(orbX, orbY - 10, enraged ? 340 : 290, 1.0, enraged ? 0.38 : 0.54, 0.22, enraged ? 1.0 : 0.86);

    // Articulated arm swinging a bell-ladle
    const swing = telegraph ? -1.1 : Math.sin(timeSec * 5.5) * 0.45;
    const shX = bx + f * 24;
    const shY = by - 158;
    const handX = shX + Math.cos(swing) * f * 58;
    const handY = shY + Math.sin(swing) * 42 + 12;
    this.drawLimbBetween(ctx, shX, shY, handX, handY, 16, 0.36, 0.3, 0.42, 1, flash);
    // Long iron ladle rod + hanging glowing spirit bell at tip!
    const tipX = handX + Math.cos(swing - 0.3) * f * 66;
    const tipY = handY + Math.sin(swing - 0.3) * 56 - 10;
    this.drawLimbBetween(ctx, handX, handY, tipX, tipY, 10, 0.62, 0.52, 0.44, 1, flash);
    ctx.drawQuad('spirit_bell', tipX, tipY + 28, 56, 64, Math.sin(timeSec * 9) * 0.28, 1.0, 0.82, 0.52, 1, flash, telegraph ? 0.9 : 0.4, 1);
    ctx.drawLight(tipX, tipY + 28, 190, 1.0, 0.72, 0.36, 0.64);

    // Hooded pale ash-witch head + tall crooked pointed gothic hat!
    const headX = bx + f * 12;
    const headY = by - boss.h * 0.82 + cackle * 4;
    ctx.drawQuad('boss_hood', headX, headY, 96 * f, 96, sway, 0.58, 0.52, 0.66, 1, flash);
    ctx.drawQuad('witch_hat', headX - f * 4, headY - 62, 154 * f, 140, sway * 1.1, 1, 1, 1, 1, flash, outline, outlineStyle);
    ctx.drawQuad('soft_circle', headX + f * 14, headY - 2, 22, 22, 0, 1.0, 0.52, 0.24, 0.96);
  }

  /** Boss #6: The Autumn Sovereign (Regal Antlered Stag-King in Tattered Crimson-Amber Mantle) */
  private drawAutumnSovereignRig(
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
    const stride = Math.sin(timeSec * 7) * (Math.abs(boss.vx) > 0.5 ? 0.34 : 0.05);
    const sway = Math.sin(timeSec * 2.8) * 0.05;

    // Swirling ambient autumn leaf aura behind sovereign
    for (let i = 0; i < 6; i++) {
      const a = timeSec * (enraged ? 3.4 : 2.1) + (i * Math.PI * 2) / 6;
      const lx = bx + Math.cos(a) * 116;
      const ly = by - 120 + Math.sin(a * 1.4) * 76;
      const isCrimson = i % 2 === 0;
      ctx.drawQuad('autumn_leaf', lx, ly, 36, 36, a * 2, isCrimson ? 0.95 : 1.0, isCrimson ? 0.32 : 0.72, isCrimson ? 0.2 : 0.22, 0.85);
    }

    // Tall noble stag-king legs
    this.drawLimbBetween(ctx, bx - 22, by - 96, bx - 26 + Math.sin(stride) * 18, by - 4, 24, 0.34, 0.2, 0.16, 1, flash);
    this.drawLimbBetween(ctx, bx + 22, by - 96, bx + 26 - Math.sin(stride) * 18, by - 4, 24, 0.4, 0.24, 0.18, 1, flash);

    // Tattered crimson-amber royal mantle (two lush tiers)
    ctx.drawQuad('cloak_body', bx, by - 122, boss.w * 1.06 * f, boss.h * 0.82, sway, 0.74, 0.26, 0.18, 1, flash, outline, outlineStyle);
    ctx.drawQuad('cloak_body', bx + f * 4, by - 156, boss.w * 0.88 * f, boss.h * 0.56, sway * 0.8, 0.94, 0.54, 0.22, 1, flash);

    // Sweeping gilded stag-horn blade socketed in sovereign's arm
    const shX = bx + f * 34;
    const shY = by - 186;
    const armAng = telegraph ? -1.1 : Math.sin(timeSec * 4) * 0.22;
    const handX = shX + Math.cos(armAng) * f * 52;
    const handY = shY + Math.sin(armAng) * 44 + 18;
    this.drawLimbBetween(ctx, shX, shY, handX, handY, 20, 0.58, 0.34, 0.2, 1, flash);
    this.drawSocketedQuad(
      ctx,
      'boss_scythe',
      handX,
      handY,
      212 * f,
      132,
      (telegraph ? -1.2 : 0.18 + Math.sin(timeSec * 4) * 0.15) * f,
      (54 - 128) / 256,
      (123 - 80) / 160,
      1.0,
      0.78,
      0.38,
      1,
      flash,
      telegraph ? 0.9 : 0.4,
      1,
    );

    // Pale stag visage & HUGE branching golden antlers!
    const headX = bx + f * 6;
    const headY = by - boss.h * 0.88 + Math.sin(timeSec * 2.8) * 4;
    ctx.drawQuad('boss_antler', headX + 64, headY - 68, 152, 128, 0.08 + sway, 1.0, 0.92, 0.68, 1, flash, 0.55, 1);
    ctx.drawQuad('boss_antler', headX - 64, headY - 68, -152, 128, -0.08 + sway, 1.0, 0.92, 0.68, 1, flash, 0.55, 1);
    ctx.drawQuad('boss_hood', headX, headY, 108 * f, 108, sway * 0.6, 0.92, 0.78, 0.62, 1, flash, outline, outlineStyle);
    ctx.drawQuad('crown_hat', headX, headY - 56, 74, 48, sway, 1.0, 0.84, 0.36, 1, flash);
    ctx.drawQuad('soft_circle', headX + f * 12, headY - 4, 24, 24, 0, 1.0, 0.84, 0.32, 0.96);
    ctx.drawLight(headX, headY - 30, 320, 1.0, 0.72, 0.28, 0.76);
  }

  /** Boss #7: The Moonchorus (Floating Gilded Celestial Twin-Choir Masks + Silver Moon-Halos) */
  private drawMoonchorusRig(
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
    const hover = Math.sin(timeSec * 3.2) * 14;
    const cy = by - boss.h * 0.58 + hover;
    const spread = telegraph ? 62 : 44 + Math.sin(timeSec * 2.6) * 8;

    // Radiant concentric silver moon-halo
    ctx.drawQuad('soft_circle', bx, cy - 12, 246, 246, 0, 0.62, 0.86, 1.0, 0.28);
    ctx.drawQuad('slash_arc', bx, cy - 12, 210, 210, timeSec * 1.4, 0.76, 0.92, 1.0, 0.72);
    ctx.drawQuad('slash_arc', bx, cy - 12, 210, 210, timeSec * 1.4 + Math.PI, 0.96, 0.88, 0.62, 0.62);
    ctx.drawLight(bx, cy - 12, 360, 0.72, 0.9, 1.0, 0.82);

    // Radiant flowing lunar hymn ribbons billowing beneath masks
    const ribSway = Math.sin(timeSec * 4.5) * 0.2;
    ctx.drawQuad('wing_feather', bx - 78, cy + 44, 124, 88, 1.2 + ribSway, 0.66, 0.82, 1.0, 0.74, flash);
    ctx.drawQuad('wing_feather', bx + 78, cy + 44, -124, 88, -1.2 - ribSway, 0.66, 0.82, 1.0, 0.74, flash);
    ctx.drawQuad('cloak_body', bx, cy + 42, 108, 134, ribSway * 0.4, 0.52, 0.68, 0.92, 0.82, flash);

    // Twin gilded celestial choir masks moving in harmonic counterpoint
    const m1Y = cy - 28 + Math.sin(timeSec * 4.2) * 10;
    const m2Y = cy + 6 - Math.sin(timeSec * 4.2) * 10;
    const maskStyle = enraged ? outlineStyle : 1;
    ctx.drawQuad('boss_mask', bx - spread, m1Y, 96, 118, -0.14 + Math.sin(timeSec * 3) * 0.08, 1.0, 0.96, 0.86, 1, flash, outline, maskStyle);
    ctx.drawQuad('boss_mask', bx + spread, m2Y, -96, 118, 0.14 - Math.sin(timeSec * 3) * 0.08, 0.86, 0.94, 1.0, 1, flash, outline, maskStyle);
  }

  /** Boss #8: The Nest Collective (Pulsing Violet-Black Rain-Mire Silk Tangle + Electric Arcs) */
  private drawNestCollectiveRig(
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
    const hover = Math.sin(timeSec * 3.8) * 10;
    const cy = by - boss.h * 0.56 + hover;
    const pulse = 1 + Math.sin(timeSec * (telegraph ? 22 : 7)) * 0.07;

    // Tangled violet-black silk roots & web tendrils sprawling outward
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2 + Math.sin(timeSec * 3 + k) * 0.14;
      const tx = bx + Math.cos(a) * 104;
      const ty = cy + Math.sin(a) * 92;
      this.drawLimbBetween(ctx, bx, cy, tx, ty, 16, 0.22, 0.14, 0.34, 0.95, flash);
      ctx.drawQuad('thorn_blade', tx, ty, 44, 18, a, 0.42, 0.26, 0.62, 0.9, flash);
    }

    // Central pulsing violet-black silk nest mass
    ctx.drawQuad('hive_cocoon', bx - 30, cy + 8, 114 * pulse, 132, -0.25, 0.34, 0.22, 0.54, 0.98, flash, outline * 0.6, outlineStyle);
    ctx.drawQuad('hive_cocoon', bx + 30, cy + 8, 114 * pulse, 132, 0.25, 0.34, 0.22, 0.54, 0.98, flash, outline * 0.6, outlineStyle);
    ctx.drawQuad('hive_cocoon', bx, cy - 8, 142 * pulse, 164 * pulse, 0, 0.44, 0.28, 0.68, 1, flash, outline, outlineStyle);

    // Crackling cyan-violet electric arcs flickering across nest
    const arcSpeed = enraged ? 16 : 11;
    const arcAlpha = telegraph ? 0.95 : (enraged ? 0.62 : 0.45) + Math.abs(Math.sin(timeSec * 19)) * 0.38;
    ctx.drawQuad('slash_arc', bx, cy, 178 * pulse, 178 * pulse, timeSec * arcSpeed, 0.52, 0.94, 1.0, arcAlpha);
    ctx.drawQuad('slash_arc', bx, cy, 152, 152, -timeSec * (arcSpeed + 3) + 1.2, enraged ? 1.0 : 0.76, enraged ? 0.36 : 0.52, 1.0, arcAlpha * 0.85);

    // Eerie clustered glowing cyan-violet eyes
    for (const [ox, oy, s] of [
      [-26, -24, 18],
      [24, -18, 20],
      [0, 6, 24],
      [-34, 16, 14],
      [34, 22, 14],
    ]) {
      ctx.drawQuad('soft_circle', bx + ox, cy + oy, s, s, 0, 0.64, 0.94, 1.0, 0.96);
    }
    ctx.drawLight(bx, cy, 340, 0.56, 0.78, 1.0, telegraph ? 1.0 : 0.72);
  }

  /** Boss #9: The Looking-Glass Weaver (Bisque-Porcelain Marionette inside Cracked Gilt Oval Mirror) */
  private drawLookingGlassWeaverRig(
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
    const hover = Math.sin(timeSec * 2.8) * 10;
    const cy = by - boss.h * 0.55 + hover;
    const sway = Math.sin(timeSec * 3.4) * 0.09;

    // Taut silver silk puppet strings rising vertically upward into the rafters!
    const stringTopY = cy - 420;
    const wristLX = bx - 54 + Math.sin(timeSec * 4.6) * 14;
    const wristLY = cy - 16 + Math.cos(timeSec * 4.6) * 12;
    const wristRX = bx + 54 - Math.sin(timeSec * 4.6) * 14;
    const wristRY = cy - 16 - Math.cos(timeSec * 4.6) * 12;
    const headY = cy - 66;
    for (const [sx, sy] of [
      [wristLX, wristLY],
      [wristRX, wristRY],
      [bx - 24, cy - 50],
      [bx + 24, cy - 50],
      [bx, headY - 28],
    ]) {
      ctx.drawQuad('solid_white', sx, (sy + stringTopY) * 0.5, 2.5, Math.abs(sy - stringTopY), 0, 0.86, 0.92, 1.0, 0.55);
    }

    // Cracked ornate gilt oval mirror floating behind/framing the marionette
    ctx.drawQuad('mirror_frame', bx, cy - 8, 212, 268, sway * 0.35, 1, 1, 1, 0.96, flash, outline, enraged ? 2 : 1);
    ctx.drawLight(bx, cy - 8, 300, 0.86, 0.9, 1.0, 0.62);

    // Articulated bisque-porcelain marionette limbs & ruffled atelier gown
    this.drawLimbBetween(ctx, bx - 14, cy + 28, bx - 22, cy + 92, 14, 0.94, 0.88, 0.86, 1, flash);
    this.drawLimbBetween(ctx, bx + 14, cy + 28, bx + 22, cy + 92, 14, 0.94, 0.88, 0.86, 1, flash);
    this.drawLimbBetween(ctx, bx - 24, cy - 38, wristLX, wristLY, 13, 0.96, 0.9, 0.88, 1, flash);
    this.drawLimbBetween(ctx, bx + 24, cy - 38, wristRX, wristRY, 13, 0.96, 0.9, 0.88, 1, flash);

    // Rose-ivory porcelain dress
    ctx.drawQuad('cloak_body', bx, cy + 12, 102 * f, 128, sway, 0.86, 0.62, 0.72, 1, flash, outline * 0.8, outlineStyle);
    // Bisque porcelain doll head & haunting crimson-rose glass eyes
    ctx.drawQuad('ink_circle', bx, headY, 64, 68, sway * 1.4, 0.98, 0.92, 0.9, 1, flash, outline, outlineStyle);
    ctx.drawQuad('crown_hat', bx, headY - 36, 54, 34, sway, 0.98, 0.82, 0.52, 1, flash);
    ctx.drawQuad('soft_circle', bx + f * 8 - 10, headY - 4, 14, 14, 0, telegraph ? 1.0 : 0.78, 0.32, 0.56, 0.98);
    ctx.drawQuad('soft_circle', bx + f * 8 + 10, headY - 4, 14, 14, 0, telegraph ? 1.0 : 0.78, 0.32, 0.56, 0.98);
  }

  /** Boss #10: The Sevenfold Shrine (Towering Gothic Cathedral Reliquary + 7 Orbiting Spirit Bells) */
  private drawSevenfoldShrineRig(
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
    const hover = Math.sin(timeSec * 2.2) * 8;
    const cy = by - boss.h * 0.54 + hover;

    // Warm stained-glass sanctuary radiance behind cathedral
    const glowR = enraged ? 1.0 : 1.0;
    const glowG = enraged ? 0.36 : 0.82;
    const glowB = enraged ? 0.38 : 0.42;
    ctx.drawQuad('soft_circle', bx, cy, 290, 290, 0, glowR, glowG, glowB, 0.32);
    ctx.drawLight(bx, cy, 420, glowR, glowG, glowB, 0.88);

    // Towering stone gothic cathedral reliquary body
    ctx.drawQuad(
      'cathedral_arch',
      bx,
      cy,
      boss.w * 1.12,
      boss.h * 1.12,
      Math.sin(timeSec * 1.8) * 0.03,
      enraged ? 1.0 : 0.92,
      enraged ? 0.82 : 0.92,
      enraged ? 0.84 : 0.98,
      1,
      flash,
      outline,
      outlineStyle,
    );
    // Golden cathedral spire crown atop roof
    ctx.drawQuad('crown_hat', bx, cy - boss.h * 0.62, 88, 56, 0, 1.0, 0.88, 0.48, 1, flash);

    // Ambient halo of 7 orbiting golden spirit bells (when not already dispatched as subEntities)
    if (boss.subEntities.length === 0) {
      const orbitR = telegraph ? 148 : 132;
      for (let b = 0; b < 7; b++) {
        const a = timeSec * (telegraph ? 2.4 : 1.1) + (b * Math.PI * 2) / 7;
        const sx = bx + Math.cos(a) * orbitR;
        const sy = cy - 16 + Math.sin(a) * (orbitR * 0.72);
        ctx.drawQuad('spirit_bell', sx, sy, 42, 48, Math.sin(timeSec * 6 + b) * 0.2, 1.0, 0.92, 0.62, 0.95);
      }
    }
  }

  /** Boss #11: The Barrow Keeper (Hunched Lantern-Bearing Crypt Gravedigger + Heavy Iron Spade) */
  private drawBarrowKeeperRig(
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
    const shuffle = Math.sin(timeSec * 5.2) * (Math.abs(boss.vx) > 0.5 ? 0.3 : 0.05);
    const hunch = 0.14 * f + Math.sin(timeSec * 2.6) * 0.04;

    // Trailing bone-dust wisps around crypt shroud hem
    for (let d = 0; d < 4; d++) {
      const phase = (timeSec * 1.4 + d * 0.25) % 1;
      const dx = bx - f * (24 + phase * 86) + Math.sin(timeSec * 4 + d) * 14;
      const dy = by - 16 - phase * 44;
      ctx.drawQuad('soft_circle', dx, dy, 34 * (1 - phase * 0.4), 24, 0, 0.82, 0.84, 0.76, (1 - phase) * 0.34);
    }

    // Heavy grave boots
    this.drawLimbBetween(ctx, bx - 18, by - 82, bx - 22 + Math.sin(shuffle) * 14, by - 4, 24, 0.26, 0.28, 0.26, 1, flash);
    this.drawLimbBetween(ctx, bx + 18, by - 82, bx + 22 - Math.sin(shuffle) * 14, by - 4, 24, 0.3, 0.32, 0.3, 1, flash);

    // Dusty burial shroud hunched torso
    ctx.drawQuad('cloak_body', bx, by - 114, boss.w * 1.06 * f, boss.h * 0.78, hunch, 0.46, 0.52, 0.48, 1, flash, outline, outlineStyle);

    // Off-hand raised crypt lantern casting ghostly pale wax light
    const lanShX = bx - f * 32;
    const lanShY = by - 156;
    const lanHandX = bx - f * 66;
    const lanHandY = by - 134 + Math.sin(timeSec * 3.4) * 7;
    this.drawLimbBetween(ctx, lanShX, lanShY, lanHandX, lanHandY, 18, 0.4, 0.44, 0.4, 1, flash);
    ctx.drawQuad('prop_lantern', lanHandX - f * 8, lanHandY + 34, 48, 70, Math.sin(timeSec * 4.5) * 0.16, 0.88, 1.0, 0.84, 1, flash);
    ctx.drawLight(lanHandX - f * 8, lanHandY + 36, 260, 0.9, 0.94, 0.64, 0.74);

    // Main articulated arm gripping heavy iron grave-spade socketed into hand
    const shX = bx + f * 26;
    const shY = by - 160;
    const armAng = telegraph ? -1.15 : 0.25 + Math.sin(timeSec * 3.6) * 0.14;
    const handX = shX + Math.cos(armAng) * f * 52;
    const handY = shY + Math.sin(armAng) * 44 + 14;
    this.drawLimbBetween(ctx, shX, shY, handX, handY, 20, 0.46, 0.5, 0.46, 1, flash);

    const spadeAngle = telegraph ? -1.25 : 0.42 + Math.sin(timeSec * 3.6) * 0.12;
    this.drawSocketedQuad(
      ctx,
      'grave_spade',
      handX,
      handY,
      208 * f,
      92,
      spadeAngle * f,
      (68 - 128) / 256,
      0,
      enraged ? 1.0 : 0.92,
      enraged ? 0.86 : 0.96,
      0.92,
      1,
      flash,
      telegraph ? 0.92 : 0.42,
      enraged ? 2 : 0,
    );
    ctx.drawQuad('ink_circle', handX, handY, 22, 22, 0, 0.36, 0.38, 0.34, 1, flash);

    // Hunched shrouded hood with pale candle-wax eyes
    const headX = bx + f * 22;
    const headY = by - boss.h * 0.82;
    ctx.drawQuad('boss_hood', headX, headY, 118 * f, 118, hunch * 0.8, 0.66, 0.72, 0.68, 1, flash, outline, outlineStyle);
    ctx.drawQuad('soft_circle', headX + f * 12, headY - 4, 22, 22, 0, 0.96, 0.94, 0.68, 0.96);
  }

  /** Boss #12: The Tin Effigy (Riveted Tin-and-Porcelain Automaton + Clockwork Gear Halo + Saws) */
  private drawTinEffigyRig(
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
    const march = Math.sin(timeSec * (enraged ? 11 : 7)) * (Math.abs(boss.vx) > 0.5 ? 0.36 : 0.06);
    const cy = by - boss.h * 0.52;

    // Giant spinning brass clockwork gear halo behind shoulders
    ctx.drawQuad('clockwork_gear', bx, cy - 42, 188, 188, timeSec * (enraged ? 3.2 : 1.5), 0.92, 0.82, 0.64, 0.95, flash, outline * 0.6, 1);

    // Articulated riveted mechanical legs
    this.drawLimbBetween(ctx, bx - 24, by - 88, bx - 28 + Math.sin(march) * 18, by - 4, 24, 0.58, 0.62, 0.68, 1, flash);
    this.drawLimbBetween(ctx, bx + 24, by - 88, bx + 28 - Math.sin(march) * 18, by - 4, 24, 0.66, 0.7, 0.76, 1, flash);

    // Riveted tin chassis torso + counter-rotating chest cog
    ctx.drawQuad('cloak_body', bx, cy, boss.w * 0.96 * f, boss.h * 0.74, 0, 0.64, 0.68, 0.74, 1, flash, outline, outlineStyle);
    ctx.drawQuad('clockwork_gear', bx, cy - 6, 72, 72, -timeSec * 4.5, 1.0, 0.84, 0.48, 0.98, flash);

    // Jointed piston arms tipped with whirling saw-blades!
    const armLift = telegraph ? -0.9 : Math.sin(timeSec * 6) * 0.32;
    const sawLX = bx - f * 84;
    const sawLY = cy - 12 + Math.sin(timeSec * 6) * 16;
    const sawRX = bx + f * 88;
    const sawRY = cy - 18 + Math.sin(armLift) * 44;
    this.drawLimbBetween(ctx, bx - f * 38, cy - 34, sawLX, sawLY, 18, 0.54, 0.58, 0.64, 1, flash);
    this.drawLimbBetween(ctx, bx + f * 38, cy - 34, sawRX, sawRY, 18, 0.62, 0.66, 0.72, 1, flash);
    ctx.drawQuad('clockwork_gear', sawLX, sawLY, 74, 74, timeSec * 14, 0.9, 0.92, 0.96, 1, flash, telegraph ? 0.9 : 0.4, 2);
    ctx.drawQuad('clockwork_gear', sawRX, sawRY, 82, 82, -timeSec * 16, 0.94, 0.94, 0.98, 1, flash, telegraph ? 0.95 : 0.45, 2);

    // Porcelain hostel-guest automaton head with glowing brass lens eyes
    const headY = by - boss.h * 0.86;
    ctx.drawQuad('ink_circle', bx, headY, 76, 78, 0, 0.94, 0.9, 0.84, 1, flash, outline, outlineStyle);
    ctx.drawQuad('soft_circle', bx + f * 12 - 14, headY - 4, 20, 20, 0, 1.0, 0.76, 0.28, 0.98);
    ctx.drawQuad('soft_circle', bx + f * 12 + 14, headY - 4, 20, 20, 0, 1.0, 0.76, 0.28, 0.98);
    ctx.drawLight(bx + f * 12, headY - 4, 250, 1.0, 0.76, 0.32, 0.75);
  }

  /** Boss #13: The Briar Empress (Climactic 3-Phase Sovereign + Crown + Shadow Wings + Floating Briar Hands) */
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
    const cy = by - boss.h * 0.52 + hover;
    const phase2 = boss.phase >= 2;
    const phase3 = boss.phase >= 3;

    // Blinding golden-crimson coronation halo behind sovereign
    const haloPulse = 1 + Math.sin(timeSec * (phase3 ? 14 : 6)) * 0.08;
    ctx.drawQuad(
      'soft_circle',
      bx,
      cy - 84,
      (phase3 ? 310 : phase2 ? 250 : 205) * haloPulse,
      (phase3 ? 310 : phase2 ? 250 : 205) * haloPulse,
      0,
      phase3 ? 1.0 : 0.96,
      phase3 ? 0.34 : 0.62,
      phase3 ? 0.32 : 0.36,
      phase3 ? 0.46 : 0.32,
    );
    if (phase3) {
      ctx.drawQuad('slash_arc', bx, cy - 84, 256, 256, timeSec * 2.8, 1.0, 0.78, 0.36, 0.68);
      ctx.drawQuad('slash_arc', bx, cy - 84, 256, 256, timeSec * 2.8 + Math.PI, 1.0, 0.26, 0.42, 0.68);
      ctx.drawLight(bx, cy - 60, 480, 1.0, 0.48, 0.34, 1.05);
    }

    // Flowing dark regal shadow wings (unfurl dramatically in Phase 2 & 3!)
    const wingScale = phase3 ? 1.24 : phase2 ? 1.05 : 0.72;
    const wingFlap = Math.sin(timeSec * (phase3 ? 9 : phase2 ? 6.5 : 4)) * (phase2 ? 0.38 : 0.2);
    const wingAlpha = phase2 ? 0.96 : 0.62;
    ctx.drawQuad('wing_feather', bx - 122 * wingScale, cy - 42, 212 * wingScale, 152 * wingScale, -0.35 + wingFlap, 0.34, 0.12, 0.28, wingAlpha, flash, outline, outlineStyle);
    ctx.drawQuad('wing_feather', bx + 122 * wingScale, cy - 42, -212 * wingScale, 152 * wingScale, 0.35 - wingFlap, 0.34, 0.12, 0.28, wingAlpha, flash, outline, outlineStyle);
    if (phase2) {
      ctx.drawQuad('wing_feather', bx - 104 * wingScale, cy + 20, 178 * wingScale, 118 * wingScale, 0.15 + wingFlap * 0.8, 0.56, 0.16, 0.34, 0.88, flash);
      ctx.drawQuad('wing_feather', bx + 104 * wingScale, cy + 20, -178 * wingScale, 118 * wingScale, -0.15 - wingFlap * 0.8, 0.56, 0.16, 0.34, 0.88, flash);
    }

    // Towering thorned gothic dress (multi-layered flaring royal skirts + thorn lattice)
    const dressSway = Math.sin(timeSec * 2.4) * 0.05;
    ctx.drawQuad('cloak_body', bx, cy + 28, boss.w * 1.18 * f, boss.h * 0.88, dressSway, 0.34, 0.11, 0.24, 1, flash, outline, outlineStyle);
    ctx.drawQuad('cloak_body', bx, cy - 4, boss.w * 0.92 * f, boss.h * 0.72, dressSway * 0.8, 0.58, 0.18, 0.36, 1, flash);
    ctx.drawQuad('thorn_blade', bx - 64, cy + 52, 112, 34, 0.36, 0.92, 0.42, 0.46, 0.94, flash);
    ctx.drawQuad('thorn_blade', bx + 64, cy + 52, -112, 34, -0.36, 0.92, 0.42, 0.46, 0.94, flash);

    // Hooded pale sovereign visage + radiant jagged gold-and-briar crown (`boss_crown`)
    ctx.drawQuad('boss_hood', bx, cy - 92, 138 * f, 138, 0, 0.68, 0.36, 0.56, 1, flash, outline, outlineStyle);
    ctx.drawQuad('boss_crown', bx, cy - 166, 148, 98, Math.sin(timeSec * 2.8) * 0.05, 1, 1, 1, 1, flash, 0.85, 1);

    // Piercing golden-crimson sovereign eyes
    ctx.drawQuad('soft_circle', bx + f * 6 - 16, cy - 96, 26, 26, 0, 1.0, phase3 ? 0.84 : 0.38, 0.36, 0.98);
    ctx.drawQuad('soft_circle', bx + f * 6 + 16, cy - 96, 26, 26, 0, 1.0, phase3 ? 0.84 : 0.38, 0.36, 0.98);

    // Gilded crown-blade scepter(s)
    const sweep = telegraph ? -0.95 : Math.sin(timeSec * 4.5) * 0.32;
    this.drawSocketedQuad(ctx, 'boss_scythe', bx + f * 52, cy - 18, 198 * f, 122, sweep * f, (54 - 128) / 256, (123 - 80) / 160, 1.0, 0.82, 0.44, 1, flash, 0.7, 1);
    if (enraged) {
      this.drawSocketedQuad(ctx, 'boss_scythe', bx - f * 52, cy - 18, -198 * f, 122, -sweep * f, (54 - 128) / 256, (123 - 80) / 160, 1.0, 0.46, 0.48, 1, flash, 0.7, 2);
    }

    // Articulated giant floating Briar Hands framing the Empress when not already dispatched as active subEntities
    const hasActiveHands = boss.subEntities.some((s) => s.kind === 'empress_hand');
    if (!hasActiveHands) {
      const handBob = Math.sin(timeSec * 3.8) * 18;
      const handSpread = telegraph ? 176 : 148;
      ctx.drawQuad('empress_hand', bx - handSpread, cy - 10 + handBob, -108, 128, -0.22 + (telegraph ? -0.35 : 0), 1.0, 0.88, 0.92, 0.92, flash, 0.75, 2);
      ctx.drawQuad('empress_hand', bx + handSpread, cy - 10 - handBob, 108, 128, 0.22 + (telegraph ? 0.35 : 0), 1.0, 0.88, 0.92, 0.92, flash, 0.75, 2);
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
          const usedCustom = ctx.drawCustomSprite('save_tent', prop.x, prop.y - 132, 344, 264, 0, false, 1, 1, 1, 1);
          if (!usedCustom) {
            ctx.drawQuad('prop_save_tent', prop.x, prop.y - 110, 356, 244, 0, 1, 1, 1, 1);
          }
          // Crooked gothic postbox on the left edge of camp
          const usedBox = ctx.drawCustomSprite('prop_postbox', prop.x - 196, prop.y - 54, 72, 108, 0, false, 1, 1, 1, 1);
          if (!usedBox) {
            ctx.drawQuad('prop_postbox', prop.x - 196, prop.y - 54, 72, 108, 0, 1, 1, 1, 1);
          }
          // Crackling campfire beside tent + curling smoke wisp
          const fireX = prop.x + 158;
          const fireY = prop.y - 26;
          ctx.drawQuad('prop_campfire', fireX, fireY, 106, 106, 0, 1, 1, 1, 1);
          const smP = (timeSec * 0.65) % 1;
          ctx.drawQuad('smoke_wisp', fireX + Math.sin(timeSec * 2.4) * 10, fireY - 58 - smP * 68, 46 + smP * 32, 46 + smP * 32, timeSec * 0.4, 0.72, 0.76, 0.84, (1 - smP) * 0.28);
          const fScale = 0.88 + Math.sin(timeSec * 14) * 0.14;
          ctx.drawQuad('flame_plume', fireX, fireY - 26, 54 * fScale, 76 * fScale, Math.sin(timeSec * 11) * 0.12, 1.0, 0.72, 0.26, 0.96);
          ctx.drawLight(fireX, fireY - 24, 540, 1.0, 0.72, 0.32, 1.12);
          ctx.drawLight(prop.x, prop.y - 70, 380, 0.96, 0.78, 0.48, 0.66);

          // Render Rescued Family members relaxing around the Save Tent!
          const fam = state.progression.rescuedFamily;
          for (let f = 0; f < fam.length; f++) {
            const fx = prop.x - 144 - f * 52;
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
