/**
 * Krunked Dweller — Zero-GC Pre-Allocated Particle, Decal & Ambient Weather Pool
 *
 * Uses flat Structure-of-Arrays (TypedArrays) so stepping and rendering emit
 * zero heap allocations per frame. Fed directly by drained SimEvent[] arrays.
 */

import type { BiomeId, SimEvent, SimState } from '../contracts/index.ts';
import type { AtlasRegionKey, StorybookAtlas } from '../assets/ProceduralStorybookAtlas.ts';

export interface QuadSubmitter {
  drawQuad(
    region: AtlasRegionKey,
    x: number,
    y: number,
    w: number,
    h: number,
    rotRad: number,
    r: number,
    g: number,
    b: number,
    a: number,
    flash?: number,
    outline?: number,
    outlineStyle?: number,
  ): void;
}

export interface LightSubmitter {
  drawLight(x: number, y: number, radius: number, r: number, g: number, b: number, intensity: number): void;
}

const MAX_PARTICLES = 512;
const MAX_DECALS = 96;
const MAX_MOTES = 80;

// Particle kind constants
const PK_EMBER = 0;
const PK_DUST = 1;
const PK_RING = 2;
const PK_SPARK = 3;
const PK_DROP = 4;

export class ParticlesAndDecals {
  // Particle SoA
  private readonly pActive = new Uint8Array(MAX_PARTICLES);
  private readonly pKind = new Uint8Array(MAX_PARTICLES);
  private readonly pX = new Float32Array(MAX_PARTICLES);
  private readonly pY = new Float32Array(MAX_PARTICLES);
  private readonly pVx = new Float32Array(MAX_PARTICLES);
  private readonly pVy = new Float32Array(MAX_PARTICLES);
  private readonly pGravity = new Float32Array(MAX_PARTICLES);
  private readonly pDrag = new Float32Array(MAX_PARTICLES);
  private readonly pSize = new Float32Array(MAX_PARTICLES);
  private readonly pEndSize = new Float32Array(MAX_PARTICLES);
  private readonly pRot = new Float32Array(MAX_PARTICLES);
  private readonly pVrot = new Float32Array(MAX_PARTICLES);
  private readonly pAge = new Float32Array(MAX_PARTICLES);
  private readonly pLife = new Float32Array(MAX_PARTICLES);
  private readonly pR = new Float32Array(MAX_PARTICLES);
  private readonly pG = new Float32Array(MAX_PARTICLES);
  private readonly pB = new Float32Array(MAX_PARTICLES);
  private readonly pA = new Float32Array(MAX_PARTICLES);
  private readonly pGlow = new Uint8Array(MAX_PARTICLES);
  private pCursor = 0;

  // Decal SoA (scorch marks, shockwave rings, ground dust scars)
  private readonly dActive = new Uint8Array(MAX_DECALS);
  private readonly dX = new Float32Array(MAX_DECALS);
  private readonly dY = new Float32Array(MAX_DECALS);
  private readonly dW = new Float32Array(MAX_DECALS);
  private readonly dH = new Float32Array(MAX_DECALS);
  private readonly dRot = new Float32Array(MAX_DECALS);
  private readonly dAge = new Float32Array(MAX_DECALS);
  private readonly dLife = new Float32Array(MAX_DECALS);
  private readonly dR = new Float32Array(MAX_DECALS);
  private readonly dG = new Float32Array(MAX_DECALS);
  private readonly dB = new Float32Array(MAX_DECALS);
  private readonly dA = new Float32Array(MAX_DECALS);
  private dCursor = 0;

  // Ambient weather motes (zero-GC pre-allocated per-biome weather layers)
  private readonly mX = new Float32Array(MAX_MOTES);
  private readonly mY = new Float32Array(MAX_MOTES);
  private readonly mVx = new Float32Array(MAX_MOTES);
  private readonly mVy = new Float32Array(MAX_MOTES);
  private readonly mSize = new Float32Array(MAX_MOTES);
  private readonly mPhase = new Float32Array(MAX_MOTES);
  private readonly mSub = new Uint8Array(MAX_MOTES);
  private motesInitialized = false;
  private lastRoomId = '';
  private lastBiomeId: BiomeId | '' = '';

  private rng = 0x51a7c0de;
  private ambientTimer = 0;

  private rand(): number {
    let x = this.rng;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    this.rng = x >>> 0;
    return this.rng / 4294967296;
  }

  public clearForRoom(roomId: string): void {
    this.pActive.fill(0);
    this.dActive.fill(0);
    this.motesInitialized = false;
    this.lastRoomId = roomId;
  }

  private spawnParticle(
    kind: number,
    x: number,
    y: number,
    vx: number,
    vy: number,
    gravity: number,
    drag: number,
    size: number,
    endSize: number,
    life: number,
    r: number,
    g: number,
    b: number,
    a: number,
    glow = 0,
  ): void {
    const i = this.pCursor;
    this.pCursor = (this.pCursor + 1) % MAX_PARTICLES;
    this.pActive[i] = 1;
    this.pKind[i] = kind;
    this.pX[i] = x;
    this.pY[i] = y;
    this.pVx[i] = vx;
    this.pVy[i] = vy;
    this.pGravity[i] = gravity;
    this.pDrag[i] = drag;
    this.pSize[i] = size;
    this.pEndSize[i] = endSize;
    this.pRot[i] = this.rand() * Math.PI * 2;
    this.pVrot[i] = (this.rand() - 0.5) * 8;
    this.pAge[i] = 0;
    this.pLife[i] = life;
    this.pR[i] = r;
    this.pG[i] = g;
    this.pB[i] = b;
    this.pA[i] = a;
    this.pGlow[i] = glow;
  }

  private spawnDecal(
    x: number,
    y: number,
    w: number,
    h: number,
    rot: number,
    life: number,
    r: number,
    g: number,
    b: number,
    a: number,
  ): void {
    const i = this.dCursor;
    this.dCursor = (this.dCursor + 1) % MAX_DECALS;
    this.dActive[i] = 1;
    this.dX[i] = x;
    this.dY[i] = y;
    this.dW[i] = w;
    this.dH[i] = h;
    this.dRot[i] = rot;
    this.dAge[i] = 0;
    this.dLife[i] = life;
    this.dR[i] = r;
    this.dG[i] = g;
    this.dB[i] = b;
    this.dA[i] = a;
  }

  private spawnBurst(
    count: number,
    kind: number,
    x: number,
    y: number,
    speedMin: number,
    speedMax: number,
    gravity: number,
    sizeMin: number,
    sizeMax: number,
    lifeMin: number,
    lifeMax: number,
    r: number,
    g: number,
    b: number,
    glow = 0,
  ): void {
    for (let k = 0; k < count; k++) {
      const ang = this.rand() * Math.PI * 2;
      const spd = speedMin + this.rand() * (speedMax - speedMin);
      const sz = sizeMin + this.rand() * (sizeMax - sizeMin);
      const lf = lifeMin + this.rand() * (lifeMax - lifeMin);
      this.spawnParticle(
        kind,
        x + (this.rand() - 0.5) * 14,
        y + (this.rand() - 0.5) * 14,
        Math.cos(ang) * spd,
        Math.sin(ang) * spd,
        gravity,
        0.95,
        sz,
        sz * 0.15,
        lf,
        r,
        g,
        b,
        0.95,
        glow,
      );
    }
  }

  public ingestEvents(events: readonly SimEvent[], state: SimState): void {
    if (state.roomId !== this.lastRoomId) {
      this.clearForRoom(state.roomId);
    }
    const photoScale = state.assist.photosensitiveMode ? 0.55 : 1.0;

    for (let i = 0; i < events.length; i++) {
      const ev = events[i];
      switch (ev.type) {
        case 'footstep':
          this.spawnParticle(
            PK_DUST,
            ev.x,
            ev.y - 4,
            (this.rand() - 0.5) * 65,
            -25 - this.rand() * 35,
            110,
            0.94,
            14,
            24,
            0.35,
            0.78,
            0.74,
            0.66,
            0.42,
          );
          break;
        case 'jump':
        case 'wall_jump':
          this.spawnBurst(8, PK_DUST, ev.x, ev.y, 45, 160, 140, 12, 22, 0.28, 0.5, 0.85, 0.82, 0.74);
          break;
        case 'slide':
          for (let k = 0; k < 6; k++) {
            this.spawnParticle(
              PK_DUST,
              ev.x + (this.rand() - 0.5) * 26,
              ev.y - 8,
              -state.player.facing * (70 + this.rand() * 140),
              -20 - this.rand() * 55,
              90,
              0.92,
              18,
              32,
              0.42,
              0.86,
              0.78,
              0.68,
              0.55,
            );
          }
          break;
        case 'slash':
          this.spawnBurst(
            Math.round(7 * photoScale),
            PK_SPARK,
            ev.x + state.player.attackDirX * 56,
            ev.y - 68 + state.player.attackDirY * 44,
            90,
            290,
            180,
            10,
            18,
            0.18,
            0.34,
            1.0,
            0.84,
            0.42,
            1,
          );
          break;
        case 'hit':
          this.spawnBurst(
            Math.round(12 * photoScale),
            PK_SPARK,
            ev.x,
            ev.y,
            120,
            390,
            280,
            10,
            22,
            0.22,
            0.45,
            1.0,
            0.76,
            0.32,
            1,
          );
          this.spawnParticle(PK_RING, ev.x, ev.y, 0, 0, 0, 1, 22, 118, 0.22, 1.0, 0.88, 0.58, 0.75 * photoScale, 1);
          break;
        case 'enemy_die':
          this.spawnBurst(18, PK_EMBER, ev.x, ev.y, 80, 320, 220, 14, 28, 0.35, 0.75, 0.98, 0.58, 0.25, 1);
          this.spawnBurst(10, PK_DUST, ev.x, ev.y, 50, 190, -30, 22, 42, 0.45, 0.85, 0.26, 0.22, 0.32);
          this.spawnDecal(ev.x, ev.y + 18, 92, 26, 0, 10, 0.14, 0.08, 0.1, 0.55);
          break;
        case 'boss_phase':
          this.spawnParticle(PK_RING, ev.x, ev.y, 0, 0, 0, 1, 40, 440, 0.55, 1.0, 0.35, 0.3, 0.85 * photoScale, 1);
          this.spawnBurst(26, PK_EMBER, ev.x, ev.y, 140, 520, 180, 16, 32, 0.45, 0.95, 1.0, 0.42, 0.28, 1);
          break;
        case 'boss_defeat':
        case 'victory':
          this.spawnParticle(PK_RING, ev.x, ev.y, 0, 0, 0, 1, 48, 560, 0.8, 1.0, 0.88, 0.45, 0.9 * photoScale, 1);
          this.spawnBurst(38, PK_EMBER, ev.x, ev.y, 110, 540, 120, 18, 36, 0.6, 1.35, 1.0, 0.82, 0.35, 1);
          break;
        case 'slingshot_fire':
        case 'slingshot_stick':
        case 'slingshot_spring':
          this.spawnBurst(10, PK_SPARK, ev.x, ev.y, 90, 280, 190, 10, 18, 0.22, 0.46, 1.0, 0.72, 0.28, 1);
          if (ev.type === 'slingshot_spring') {
            this.spawnParticle(PK_RING, ev.x, ev.y, 0, 0, 0, 1, 18, 140, 0.28, 1.0, 0.86, 0.48, 0.8, 1);
          }
          break;
        case 'vessel_throw':
        case 'vessel_bat':
          this.spawnBurst(
            ev.type === 'vessel_bat' ? 14 : 6,
            PK_EMBER,
            ev.x,
            ev.y,
            90,
            340,
            160,
            12,
            24,
            0.22,
            0.5,
            1.0,
            0.64,
            0.22,
            1,
          );
          if (ev.type === 'vessel_bat') {
            this.spawnParticle(PK_RING, ev.x, ev.y, 0, 0, 0, 1, 24, 165, 0.26, 1.0, 0.92, 0.62, 0.85 * photoScale, 1);
          }
          break;
        case 'vessel_explode':
        case 'torpedo_fire':
          this.spawnParticle(PK_RING, ev.x, ev.y, 0, 0, 0, 1, 30, 320, 0.42, 1.0, 0.62, 0.2, 0.9 * photoScale, 1);
          this.spawnBurst(
            Math.round(28 * photoScale),
            PK_EMBER,
            ev.x,
            ev.y,
            120,
            480,
            240,
            14,
            34,
            0.35,
            0.85,
            1.0,
            0.54,
            0.18,
            1,
          );
          this.spawnDecal(ev.x, ev.y + 12, 154, 48, 0, 14, 0.12, 0.08, 0.07, 0.65);
          break;
        case 'heal_start':
          this.spawnBurst(6, PK_EMBER, ev.x, ev.y - 72, 40, 110, -80, 10, 16, 0.3, 0.55, 1.0, 0.82, 0.38, 1);
          break;
        case 'heal_success':
          this.spawnParticle(PK_RING, ev.x, ev.y - 74, 0, 0, 0, 1, 26, 260, 0.45, 1.0, 0.9, 0.5, 0.92 * photoScale, 1);
          this.spawnBurst(22, PK_EMBER, ev.x, ev.y - 74, 80, 310, -140, 12, 24, 0.4, 0.85, 1.0, 0.88, 0.45, 1);
          break;
        case 'heal_fail':
          this.spawnBurst(8, PK_DUST, ev.x, ev.y - 74, 40, 140, -40, 16, 28, 0.35, 0.65, 0.45, 0.42, 0.48);
          break;
        case 'slam_impact':
          this.spawnParticle(PK_RING, ev.x, ev.y, 0, 0, 0, 1, 32, 340, 0.38, 1.0, 0.78, 0.42, 0.85, 1);
          this.spawnBurst(20, PK_DUST, ev.x, ev.y - 6, 120, 380, 320, 16, 30, 0.35, 0.72, 0.88, 0.78, 0.64);
          this.spawnDecal(ev.x, ev.y, 190, 36, 0, 12, 0.1, 0.08, 0.12, 0.58);
          break;
        case 'soar_start':
          this.spawnBurst(14, PK_EMBER, ev.x, ev.y, 70, 260, 120, 12, 24, 0.3, 0.6, 1.0, 0.85, 0.45, 1);
          break;
        case 'pickup':
        case 'compass_chime':
        case 'trinket_proc':
          this.spawnBurst(14, PK_SPARK, ev.x, ev.y, 60, 240, -60, 10, 20, 0.35, 0.75, 1.0, 0.9, 0.5, 1);
          this.spawnParticle(PK_RING, ev.x, ev.y, 0, 0, 0, 1, 16, 130, 0.35, 1.0, 0.9, 0.52, 0.75, 1);
          break;
        case 'save_tent_rest':
          this.spawnBurst(18, PK_EMBER, ev.x, ev.y - 40, 30, 140, -110, 12, 22, 0.5, 1.1, 1.0, 0.78, 0.34, 1);
          break;
        case 'player_hurt':
        case 'player_die':
          this.spawnBurst(
            ev.type === 'player_die' ? 28 : 14,
            PK_EMBER,
            ev.x,
            ev.y - 64,
            100,
            340,
            240,
            12,
            24,
            0.3,
            0.7,
            0.96,
            0.25,
            0.22,
            1,
          );
          break;
        case 'water_splash':
          this.spawnBurst(12, PK_DROP, ev.x, ev.y, 80, 240, 420, 10, 18, 0.3, 0.6, 0.62, 0.9, 0.98);
          break;
        case 'switch_flip':
          this.spawnBurst(8, PK_SPARK, ev.x, ev.y, 60, 180, 160, 8, 16, 0.25, 0.45, 1.0, 0.86, 0.48, 1);
          break;
        default:
          break;
      }
    }
  }

  public step(dt: number, state: SimState, camX: number, camY: number, viewW: number, viewH: number): void {
    const clampedDt = Math.min(dt, 0.05);

    // Continuous living flame embers from Cinder & Flaming Vessels
    this.ambientTimer += clampedDt;
    if (this.ambientTimer >= 0.055 && state.screen === 'PLAYING') {
      this.ambientTimer = 0;
      const p = state.player;
      const hpFrac = p.maxHp > 0 ? Math.max(0, Math.min(1, p.hp / p.maxHp)) : 1;
      const flameX = p.x + p.facing * 42;
      const flameY = p.y - 96;
      this.spawnParticle(
        PK_EMBER,
        flameX + (this.rand() - 0.5) * 14,
        flameY + (this.rand() - 0.5) * 12,
        (this.rand() - 0.5) * 38 - p.vx * 2,
        -60 - this.rand() * 75,
        -25,
        0.96,
        7 + hpFrac * 6,
        1.5,
        0.42 + this.rand() * 0.35,
        1.0,
        0.34 + hpFrac * 0.52,
        0.14 + hpFrac * 0.22,
        0.88,
        1,
      );

      for (let v = 0; v < state.vessels.length; v++) {
        const ves = state.vessels[v];
        this.spawnParticle(
          PK_EMBER,
          ves.x,
          ves.y,
          (this.rand() - 0.5) * 50,
          -45 - this.rand() * 60,
          -20,
          0.95,
          12,
          2,
          0.35,
          1.0,
          0.66,
          0.22,
          0.92,
          1,
        );
      }

      if (state.matchstick.active) {
        this.spawnParticle(
          PK_EMBER,
          state.matchstick.x,
          state.matchstick.y,
          (this.rand() - 0.5) * 32,
          -55 - this.rand() * 55,
          -15,
          0.96,
          10,
          2,
          0.4,
          1.0,
          0.74,
          0.28,
          0.85,
          1,
        );
      }
    }

    // Update particles
    for (let i = 0; i < MAX_PARTICLES; i++) {
      if (!this.pActive[i]) continue;
      const age = this.pAge[i] + clampedDt;
      if (age >= this.pLife[i]) {
        this.pActive[i] = 0;
        continue;
      }
      this.pAge[i] = age;
      const dragPow = Math.pow(this.pDrag[i], clampedDt * 60);
      this.pVx[i] *= dragPow;
      this.pVy[i] = this.pVy[i] * dragPow + this.pGravity[i] * clampedDt;
      this.pX[i] += this.pVx[i] * clampedDt;
      this.pY[i] += this.pVy[i] * clampedDt;
      this.pRot[i] += this.pVrot[i] * clampedDt;
    }

    // Update decals
    for (let i = 0; i < MAX_DECALS; i++) {
      if (!this.dActive[i]) continue;
      const age = this.dAge[i] + clampedDt;
      if (age >= this.dLife[i]) {
        this.dActive[i] = 0;
        continue;
      }
      this.dAge[i] = age;
    }

    // Update 15-biome distinct ambient weather motes (zero-GC)
    const biomeId = state.biomeId;
    const weatherGroup = this.getWeatherGroup(biomeId);
    if (!this.motesInitialized || this.lastBiomeId !== biomeId) {
      this.motesInitialized = true;
      this.lastBiomeId = biomeId;
      this.initBiomeMotes(weatherGroup, camX, camY, viewW, viewH);
    }

    for (let i = 0; i < MAX_MOTES; i++) {
      const sub = this.mSub[i];
      this.mPhase[i] += clampedDt * (weatherGroup === 5 ? 3.2 : weatherGroup === 3 ? 2.1 : 1.7);
      let sway = 0;
      if (weatherGroup === 2 && sub === 0) {
        sway = 0; // slanted rain falls crisp and straight
      } else if (weatherGroup === 0 && sub === 1) {
        sway = 0; // cavern water drips fall straight
      } else if (weatherGroup === 1) {
        sway = Math.sin(this.mPhase[i]) * (sub === 0 ? 28 : 54);
      } else if (weatherGroup === 4 || weatherGroup === 7) {
        sway = Math.sin(this.mPhase[i] * 1.4) * 44;
      } else {
        sway = Math.sin(this.mPhase[i]) * 20;
      }

      this.mX[i] += (this.mVx[i] + sway) * clampedDt;
      this.mY[i] += this.mVy[i] * clampedDt;

      // Wrap smoothly inside camera bounds
      if (this.mX[i] < camX - 80) this.mX[i] += viewW + 160;
      else if (this.mX[i] > camX + viewW + 80) this.mX[i] -= viewW + 160;
      if (this.mY[i] < camY - 80) this.mY[i] += viewH + 160;
      else if (this.mY[i] > camY + viewH + 80) this.mY[i] -= viewH + 160;
    }
  }

  /**
   * Maps all 15 biomes to 8 distinct ambient weather groups:
   * 0: r_Well, AP, AT — drifting cavern dust & water-drip glints
   * 1: AN, AK — fireflies & drifting autumn amber leaves
   * 2: AH, AD, AL — slanted rain streaks & harbor/fen mist
   * 3: AB — rising luminous bog spores & tiny floating bubbles
   * 4: AG — swirling gray ash & glowing orange cinders
   * 5: AE — twinkling silver star-motes
   * 6: AF, AW — floating silk threads & porcelain/cobweb motes
   * 7: AU, AC_AQ — dark crimson thorn petals & golden spire embers
   */
  private getWeatherGroup(biomeId: BiomeId): number {
    switch (biomeId) {
      case 'r_Well':
      case 'AP':
      case 'AT':
        return 0;
      case 'AN':
      case 'AK':
        return 1;
      case 'AH':
      case 'AD':
      case 'AL':
        return 2;
      case 'AB':
        return 3;
      case 'AG':
        return 4;
      case 'AE':
        return 5;
      case 'AF':
      case 'AW':
        return 6;
      case 'AU':
      case 'AC_AQ':
        return 7;
      default:
        return 0;
    }
  }

  private initBiomeMotes(group: number, camX: number, camY: number, viewW: number, viewH: number): void {
    for (let i = 0; i < MAX_MOTES; i++) {
      this.mX[i] = camX + this.rand() * viewW;
      this.mY[i] = camY + this.rand() * viewH;
      this.mPhase[i] = this.rand() * Math.PI * 2;

      switch (group) {
        case 0: {
          // Cavern dust (72%) & water-drip glints (28%)
          const isDrip = i % 7 < 2;
          this.mSub[i] = isDrip ? 1 : 0;
          this.mVx[i] = isDrip ? 0 : (this.rand() - 0.5) * 26;
          this.mVy[i] = isDrip ? 360 + this.rand() * 240 : -8 + this.rand() * 22;
          this.mSize[i] = isDrip ? 5 + this.rand() * 4 : 6 + this.rand() * 8;
          break;
        }
        case 1: {
          // Fireflies (50%) & drifting leaves (50%)
          const isLeaf = i % 2 === 1;
          this.mSub[i] = isLeaf ? 1 : 0;
          this.mVx[i] = isLeaf ? -48 - this.rand() * 58 : (this.rand() - 0.5) * 34;
          this.mVy[i] = isLeaf ? 42 + this.rand() * 48 : -18 + this.rand() * 34;
          this.mSize[i] = isLeaf ? 16 + this.rand() * 14 : 8 + this.rand() * 8;
          break;
        }
        case 2: {
          // Slanted rain streaks (78%) & harbor mist wisps (22%)
          const isMist = i % 9 < 2;
          this.mSub[i] = isMist ? 1 : 0;
          this.mVx[i] = isMist ? -38 - this.rand() * 32 : -155 - this.rand() * 75;
          this.mVy[i] = isMist ? (this.rand() - 0.5) * 8 : 580 + this.rand() * 260;
          this.mSize[i] = isMist ? 120 + this.rand() * 110 : 6 + this.rand() * 4;
          break;
        }
        case 3: {
          // Rising luminous bog spores (65%) & tiny floating bubbles (35%)
          const isBubble = i % 3 === 0;
          this.mSub[i] = isBubble ? 1 : 0;
          this.mVx[i] = (this.rand() - 0.5) * 28;
          this.mVy[i] = isBubble ? -52 - this.rand() * 44 : -24 - this.rand() * 34;
          this.mSize[i] = isBubble ? 14 + this.rand() * 12 : 8 + this.rand() * 10;
          break;
        }
        case 4: {
          // Swirling gray ash (62%) & glowing orange cinders (38%)
          const isCinder = i % 8 < 3;
          this.mSub[i] = isCinder ? 1 : 0;
          this.mVx[i] = -64 - this.rand() * 72;
          this.mVy[i] = isCinder ? -48 - this.rand() * 62 : 28 + this.rand() * 42;
          this.mSize[i] = isCinder ? 7 + this.rand() * 8 : 9 + this.rand() * 10;
          break;
        }
        case 5: {
          // Twinkling silver star-motes
          this.mSub[i] = i % 3 === 0 ? 1 : 0;
          this.mVx[i] = (this.rand() - 0.5) * 18;
          this.mVy[i] = -12 - this.rand() * 22;
          this.mSize[i] = 7 + this.rand() * 11;
          break;
        }
        case 6: {
          // Floating silk threads (50%) & porcelain motes (50%)
          const isSilk = i % 2 === 0;
          this.mSub[i] = isSilk ? 1 : 0;
          this.mVx[i] = -18 + (this.rand() - 0.5) * 26;
          this.mVy[i] = isSilk ? 14 + this.rand() * 20 : -10 + this.rand() * 24;
          this.mSize[i] = isSilk ? 18 + this.rand() * 22 : 7 + this.rand() * 8;
          break;
        }
        case 7:
        default: {
          // Dark crimson thorn petals (55%) & golden spire embers (45%)
          const isEmber = i % 9 < 4;
          this.mSub[i] = isEmber ? 1 : 0;
          this.mVx[i] = isEmber ? (this.rand() - 0.5) * 44 : -58 - this.rand() * 64;
          this.mVy[i] = isEmber ? -64 - this.rand() * 76 : 36 + this.rand() * 48;
          this.mSize[i] = isEmber ? 8 + this.rand() * 9 : 15 + this.rand() * 13;
          break;
        }
      }
    }
  }

  public renderDecals(batch: QuadSubmitter): void {
    for (let i = 0; i < MAX_DECALS; i++) {
      if (!this.dActive[i]) continue;
      const t = this.dAge[i] / this.dLife[i];
      const fade = t > 0.7 ? (1 - t) / 0.3 : 1;
      batch.drawQuad(
        'soft_circle',
        this.dX[i],
        this.dY[i],
        this.dW[i],
        this.dH[i],
        this.dRot[i],
        this.dR[i],
        this.dG[i],
        this.dB[i],
        this.dA[i] * fade,
      );
    }
  }

  public renderParticlesAndWeather(
    batch: QuadSubmitter,
    lights: LightSubmitter,
    _atlas: StorybookAtlas,
    biomeId: BiomeId,
  ): void {
    const group = this.getWeatherGroup(biomeId);
    let weatherLights = 0;

    // 15-Biome distinct ambient weather motes
    for (let i = 0; i < MAX_MOTES; i++) {
      const x = this.mX[i];
      const y = this.mY[i];
      const sz = this.mSize[i];
      const sub = this.mSub[i];
      const ph = this.mPhase[i];

      switch (group) {
        case 0: {
          // r_Well, AP, AT: drifting cavern dust & water-drip glints
          if (sub === 1) {
            const isCrypt = biomeId === 'AT';
            batch.drawQuad(
              'solid_white',
              x,
              y,
              2.5,
              sz * 3.6,
              0,
              isCrypt ? 0.88 : 0.72,
              isCrypt ? 0.86 : 0.92,
              isCrypt ? 0.72 : 1.0,
              0.3,
            );
          } else {
            const a = 0.14 + 0.12 * Math.sin(ph);
            batch.drawQuad('soft_circle', x, y, sz, sz, 0, 0.76, 0.82, 0.86, a);
          }
          break;
        }
        case 1: {
          // AN, AK: fireflies & drifting autumn amber leaves
          const isAmber = biomeId === 'AK';
          if (sub === 1 && (isAmber || i % 4 === 1)) {
            const r = isAmber ? 1.0 : 0.68;
            const g = isAmber ? (i % 3 === 0 ? 0.44 : 0.68) : 0.84;
            const b = isAmber ? 0.18 : 0.56;
            batch.drawQuad('autumn_leaf', x, y, sz, sz, ph * 1.4, r, g, b, isAmber ? 0.72 : 0.42);
          } else {
            const pulse = 0.24 + 0.36 * Math.pow(0.5 + 0.5 * Math.sin(ph * 1.8), 2);
            batch.drawQuad('soft_circle', x, y, sz * 1.5, sz * 1.5, 0, 1.0, isAmber ? 0.82 : 0.94, isAmber ? 0.38 : 0.52, pulse);
            if (pulse > 0.46 && weatherLights < 4 && i % 16 === 0) {
              lights.drawLight(x, y, 110, 1.0, 0.88, 0.44, pulse * 0.45);
              weatherLights++;
            }
          }
          break;
        }
        case 2: {
          // AH, AD, AL: slanted rain streaks & harbor/fen mist
          const isMire = biomeId === 'AL';
          if (sub === 1) {
            const r = isMire ? 0.56 : 0.68;
            const g = isMire ? 0.46 : 0.78;
            const b = isMire ? 0.78 : 0.88;
            batch.drawQuad('par_mist', x, y, sz * 2.2, sz * 0.8, 0, r, g, b, 0.13);
          } else {
            const r = isMire ? 0.72 : 0.74;
            const g = isMire ? 0.68 : 0.86;
            const b = isMire ? 0.98 : 0.98;
            batch.drawQuad('solid_white', x, y, 2.5, sz * 5.0, 0.26, r, g, b, 0.28);
          }
          break;
        }
        case 3: {
          // AB: rising luminous bog spores & tiny floating bubbles
          if (sub === 1) {
            const wob = 1 + Math.sin(ph * 2.4) * 0.1;
            batch.drawQuad('prop_bubble', x, y, sz * wob, sz / wob, 0, 0.78, 1.0, 0.88, 0.54);
          } else {
            const glow = 0.24 + 0.28 * Math.sin(ph * 1.9);
            batch.drawQuad('soft_circle', x, y, sz * 1.4, sz * 1.4, 0, 0.64, 1.0, 0.54, Math.max(0.1, glow));
            if (glow > 0.4 && weatherLights < 4 && i % 18 === 0) {
              lights.drawLight(x, y, 115, 0.58, 1.0, 0.48, 0.36);
              weatherLights++;
            }
          }
          break;
        }
        case 4: {
          // AG: swirling gray ash & glowing orange cinders
          if (sub === 1) {
            const flick = 0.36 + 0.38 * Math.abs(Math.sin(ph * 2.6));
            batch.drawQuad('soft_circle', x, y, sz * 1.35, sz * 1.35, 0, 1.0, 0.54, 0.18, flick);
            if (flick > 0.58 && weatherLights < 4 && i % 16 === 0) {
              lights.drawLight(x, y, 110, 1.0, 0.52, 0.2, 0.36);
              weatherLights++;
            }
          } else {
            batch.drawQuad('autumn_leaf', x, y, sz, sz * 0.8, ph * 2.2, 0.72, 0.7, 0.76, 0.34);
          }
          break;
        }
        case 5: {
          // AE: twinkling silver star-motes
          const twinkle = Math.pow(0.5 + 0.5 * Math.sin(ph * 2.4), 3);
          const a = 0.18 + twinkle * 0.66;
          if (sub === 1) {
            batch.drawQuad('pickup_spark', x, y, sz * (0.8 + twinkle * 0.5), sz * (0.8 + twinkle * 0.5), ph * 0.5, 0.84, 0.94, 1.0, a);
          } else {
            batch.drawQuad('soft_circle', x, y, sz * 1.3, sz * 1.3, 0, 0.78, 0.92, 1.0, a * 0.85);
          }
          break;
        }
        case 6: {
          // AF, AW: floating silk threads & porcelain/cobweb motes
          const isAtelier = biomeId === 'AF';
          if (sub === 1) {
            const swayRot = 0.18 + Math.sin(ph * 1.3) * 0.26;
            batch.drawQuad('solid_white', x, y, 2.2, sz * 2.4, swayRot, 0.96, isAtelier ? 0.88 : 0.9, isAtelier ? 0.94 : 0.82, 0.32);
          } else {
            const a = 0.18 + 0.2 * Math.sin(ph * 1.6);
            batch.drawQuad('soft_circle', x, y, sz * 1.25, sz * 1.25, 0, 0.98, isAtelier ? 0.82 : 0.86, isAtelier ? 0.88 : 0.68, a);
          }
          break;
        }
        case 7:
        default: {
          // AU, AC_AQ: dark crimson thorn petals & golden spire embers
          if (sub === 1) {
            const flick = 0.34 + 0.38 * Math.abs(Math.sin(ph * 2.5));
            batch.drawQuad('soft_circle', x, y, sz * 1.35, sz * 1.35, 0, 1.0, 0.8, 0.34, flick);
            if (flick > 0.56 && weatherLights < 4 && i % 16 === 0) {
              lights.drawLight(x, y, 120, 1.0, 0.74, 0.32, 0.38);
              weatherLights++;
            }
          } else {
            batch.drawQuad('autumn_leaf', x, y, sz, sz, ph * 1.9, 0.84, 0.18, 0.28, 0.72);
          }
          break;
        }
      }
    }

    // Active gameplay particles
    let emittedLights = 0;
    for (let i = 0; i < MAX_PARTICLES; i++) {
      if (!this.pActive[i]) continue;
      const t = this.pAge[i] / this.pLife[i];
      const inv = 1 - t;
      const sz = this.pSize[i] + (this.pEndSize[i] - this.pSize[i]) * t;
      const alpha = this.pA[i] * inv;
      const kind = this.pKind[i];

      if (kind === PK_RING) {
        // Expanding soft shockwave / relight flare halo
        batch.drawQuad(
          'soft_circle',
          this.pX[i],
          this.pY[i],
          sz,
          sz,
          0,
          this.pR[i],
          this.pG[i],
          this.pB[i],
          alpha * 0.55,
        );
        if (this.pGlow[i] && emittedLights < 12) {
          lights.drawLight(this.pX[i], this.pY[i], sz * 1.4, this.pR[i], this.pG[i], this.pB[i], alpha * 0.9);
          emittedLights++;
        }
      } else if (kind === PK_SPARK) {
        const speedAngle = Math.atan2(this.pVy[i], this.pVx[i]);
        batch.drawQuad(
          'solid_white',
          this.pX[i],
          this.pY[i],
          sz * 2.1,
          Math.max(3, sz * 0.4),
          speedAngle,
          this.pR[i],
          this.pG[i],
          this.pB[i],
          alpha,
        );
      } else {
        batch.drawQuad(
          'soft_circle',
          this.pX[i],
          this.pY[i],
          sz,
          sz,
          this.pRot[i],
          this.pR[i],
          this.pG[i],
          this.pB[i],
          alpha,
        );
        if (this.pGlow[i] && sz > 16 && emittedLights < 10) {
          lights.drawLight(this.pX[i], this.pY[i], sz * 4.5, this.pR[i], this.pG[i], this.pB[i], alpha * 0.45);
          emittedLights++;
        }
      }
    }
  }
}
