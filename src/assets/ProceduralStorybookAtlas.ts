/**
 * Krunked Dweller — Pre-Baked High-DPI Gothic Storybook Atlas
 *
 * Renders layered gouache-and-ink tiles, props, pickups, parallax silhouettes,
 * articulated rig primitives, and a soft radial lightmap texture ONCE at startup.
 * Zero per-frame createRadialGradient or dynamic canvas allocation.
 */

import { assetRegistry, type AssetRegistry } from './AssetRegistry.ts';

export interface AtlasRegion {
  x: number;
  y: number;
  w: number;
  h: number;
  u0: number;
  v0: number;
  u1: number;
  v1: number;
}

export type AtlasRegionKey =
  | 'solid_white'
  | 'soft_circle'
  | 'ink_circle'
  | 'tile_solid_0'
  | 'tile_solid_1'
  | 'tile_solid_2'
  | 'tile_solid_3'
  | 'tile_oneway'
  | 'tile_spike'
  | 'tile_net'
  | 'tile_breakable'
  | 'tile_water'
  | 'tile_wind_up'
  | 'tile_crumble'
  | 'tile_golden_gate'
  | 'tile_secret_wall'
  | 'tile_bounce_pad'
  | 'tile_boss_gate'
  | 'prop_save_tent'
  | 'prop_campfire'
  | 'prop_lantern'
  | 'prop_signpost'
  | 'prop_switch'
  | 'prop_elevator'
  | 'prop_water_vessel'
  | 'prop_bubble'
  | 'prop_pedestal'
  | 'prop_totem'
  | 'pickup_feather'
  | 'pickup_spirit'
  | 'pickup_spark'
  | 'pickup_vial'
  | 'pickup_vessel'
  | 'pickup_trinket'
  | 'pickup_ability'
  | 'pickup_key'
  | 'pickup_page'
  | 'cloak_body'
  | 'bird_head'
  | 'wing_feather'
  | 'limb_seg'
  | 'matchstick_shaft'
  | 'flame_plume'
  | 'slash_arc'
  | 'boss_hood'
  | 'boss_scythe'
  | 'thorn_blade'
  | 'crown_hat'
  | 'npc_cloak'
  | 'family_chick'
  | 'par_spire'
  | 'par_hill'
  | 'par_mist'
  | 'boss_crown'
  | 'clockwork_gear'
  | 'mirror_frame'
  | 'empress_hand'
  | 'boss_mask'
  | 'spirit_bell'
  | 'boss_antler'
  | 'witch_hat'
  | 'grave_spade'
  | 'boss_jaw'
  | 'autumn_leaf'
  | 'cathedral_arch'
  | 'hive_cocoon'
  | 'lightbeam_ribbon';

export const ATLAS_SIZE = 2048;
export const LIGHTMAP_STAMP_SIZE = 256;

const RETAIL_SPRITE_ALIASES: ReadonlyArray<readonly [string, string]> = [
  ['player', 's_player_spine'],
  ['matchstick', 's_matchstick'],
  ['vessel', 's_molotov'],
  ['save_tent', 's_savespot1'],
  ['feather', 's_feather_glow'],
  ['spirit', 's_big_bird_spirit'],
  ['scrounge', 's_looter'],
  ['pip', 's_egbert_ui'],
  ['boss_briar_warden', 's_gk_slam'],
  ['boss_sluice_matron', 's_drainboss_body'],
  ['boss_abyssal_maw', 's_fishboss'],
  ['boss_looking_glass_weaver', 's_dh_mirror_boss'],
  ['boss_briar_empress', 's_big_witch_boss'],
  ['ui_heal_ring', 's_light_match_ui'],
];

function createCanvas(w: number, h: number): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

/** Deterministic PRNG for procedural brushstroke grain (never uses Math.random). */
function makeSeededRand(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class StorybookAtlas {
  public readonly atlasCanvas: HTMLCanvasElement | null;
  public readonly lightmapCanvas: HTMLCanvasElement | null;
  public readonly width = ATLAS_SIZE;
  public readonly height = ATLAS_SIZE;
  private readonly regions = new Map<AtlasRegionKey, AtlasRegion>();

  constructor(registry: AssetRegistry = assetRegistry) {
    this.atlasCanvas = createCanvas(ATLAS_SIZE, ATLAS_SIZE);
    this.lightmapCanvas = createCanvas(LIGHTMAP_STAMP_SIZE, LIGHTMAP_STAMP_SIZE);

    this.bakeAllRegions();
    this.bakeLightmapStamp();

    if (this.atlasCanvas) {
      registry.registerBuiltinTexture('storybook_atlas', this.atlasCanvas);
    }
    if (this.lightmapCanvas) {
      registry.registerBuiltinTexture('lightmap_radial', this.lightmapCanvas);
    }
    for (const [logical, retail] of RETAIL_SPRITE_ALIASES) {
      registry.registerSpriteAlias(logical, retail);
    }
  }

  public getRegion(key: AtlasRegionKey): AtlasRegion {
    return this.regions.get(key) ?? this.regions.get('solid_white')!;
  }

  private defineRegion(key: AtlasRegionKey, x: number, y: number, w: number, h: number): AtlasRegion {
    // Half-texel inset prevents linear texture bleeding across atlas slots
    const pad = 0.5;
    const region: AtlasRegion = {
      x,
      y,
      w,
      h,
      u0: (x + pad) / ATLAS_SIZE,
      v0: (y + pad) / ATLAS_SIZE,
      u1: (x + w - pad) / ATLAS_SIZE,
      v1: (y + h - pad) / ATLAS_SIZE,
    };
    this.regions.set(key, region);
    return region;
  }

  private bakeLightmapStamp(): void {
    if (!this.lightmapCanvas) return;
    const ctx = this.lightmapCanvas.getContext('2d');
    if (!ctx) return;
    const s = LIGHTMAP_STAMP_SIZE;
    const half = s * 0.5;
    ctx.clearRect(0, 0, s, s);

    // Smooth quadratic-like falloff radial glow baked ONCE
    const grad = ctx.createRadialGradient(half, half, 0, half, half, half);
    grad.addColorStop(0.0, 'rgba(255, 255, 255, 1.0)');
    grad.addColorStop(0.18, 'rgba(255, 248, 232, 0.92)');
    grad.addColorStop(0.42, 'rgba(255, 224, 185, 0.56)');
    grad.addColorStop(0.7, 'rgba(255, 195, 140, 0.2)');
    grad.addColorStop(0.9, 'rgba(255, 170, 110, 0.04)');
    grad.addColorStop(1.0, 'rgba(255, 160, 100, 0.0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, s, s);
  }

  private bakeAllRegions(): void {
    const ctx = this.atlasCanvas?.getContext('2d') ?? null;
    if (ctx) {
      ctx.clearRect(0, 0, ATLAS_SIZE, ATLAS_SIZE);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
    }

    // ---- Row 0 & Row 1 (y: 8..416): 192x192 Gothic Tiles ----
    const tileSlots: Array<{ key: AtlasRegionKey; col: number; row: number }> = [
      { key: 'tile_solid_0', col: 0, row: 0 },
      { key: 'tile_solid_1', col: 1, row: 0 },
      { key: 'tile_solid_2', col: 2, row: 0 },
      { key: 'tile_solid_3', col: 3, row: 0 },
      { key: 'tile_oneway', col: 4, row: 0 },
      { key: 'tile_spike', col: 5, row: 0 },
      { key: 'tile_net', col: 6, row: 0 },
      { key: 'tile_breakable', col: 7, row: 0 },
      { key: 'tile_water', col: 8, row: 0 },
      { key: 'tile_wind_up', col: 9, row: 0 },
      { key: 'tile_crumble', col: 0, row: 1 },
      { key: 'tile_golden_gate', col: 1, row: 1 },
      { key: 'tile_secret_wall', col: 2, row: 1 },
      { key: 'tile_bounce_pad', col: 3, row: 1 },
      { key: 'tile_boss_gate', col: 4, row: 1 },
    ];

    const tileStride = 200; // 192px + 8px padding
    for (const slot of tileSlots) {
      const x = 8 + slot.col * tileStride;
      const y = 8 + slot.row * tileStride;
      this.defineRegion(slot.key, x, y, 192, 192);
      if (ctx) {
        ctx.save();
        ctx.beginPath();
        ctx.rect(x, y, 192, 192);
        ctx.clip();
        ctx.translate(x, y);
        this.paintTile(ctx, slot.key);
        ctx.restore();
      }
    }

    // ---- Utility Primitives (y: 208, x: 1008..) ----
    this.paintSlot(ctx, 'solid_white', 1008, 208, 16, 16, (c) => {
      c.fillStyle = '#ffffff';
      c.fillRect(0, 0, 16, 16);
    });
    this.paintSlot(ctx, 'soft_circle', 1040, 208, 64, 64, (c) => {
      const g = c.createRadialGradient(32, 32, 2, 32, 32, 30);
      g.addColorStop(0, 'rgba(255,255,255,1)');
      g.addColorStop(0.5, 'rgba(255,255,255,0.65)');
      g.addColorStop(1, 'rgba(255,255,255,0)');
      c.fillStyle = g;
      c.fillRect(0, 0, 64, 64);
    });
    this.paintSlot(ctx, 'ink_circle', 1120, 208, 64, 64, (c) => {
      c.fillStyle = '#f2eadb';
      c.beginPath();
      c.arc(32, 32, 25, 0, Math.PI * 2);
      c.fill();
      c.strokeStyle = '#110d16';
      c.lineWidth = 4;
      c.stroke();
    });

    // ---- Row 2 (y: 424): Props & Dioramas ----
    this.paintSlot(ctx, 'prop_save_tent', 8, 424, 320, 224, (c) => this.paintSaveTent(c));
    this.paintSlot(ctx, 'prop_campfire', 344, 424, 128, 128, (c) => this.paintCampfire(c));
    this.paintSlot(ctx, 'prop_lantern', 488, 424, 96, 144, (c) => this.paintLantern(c));
    this.paintSlot(ctx, 'prop_signpost', 600, 424, 112, 144, (c) => this.paintSignpost(c));
    this.paintSlot(ctx, 'prop_switch', 728, 424, 112, 128, (c) => this.paintSwitch(c));
    this.paintSlot(ctx, 'prop_elevator', 856, 424, 208, 192, (c) => this.paintElevator(c));
    this.paintSlot(ctx, 'prop_water_vessel', 1080, 424, 224, 128, (c) => this.paintWaterVessel(c));
    this.paintSlot(ctx, 'prop_bubble', 1320, 424, 128, 128, (c) => this.paintBubble(c));
    this.paintSlot(ctx, 'prop_pedestal', 1464, 424, 128, 128, (c) => this.paintPedestal(c));
    this.paintSlot(ctx, 'prop_totem', 1608, 424, 128, 192, (c) => this.paintTotem(c));

    // ---- Row 3 (y: 672): Pickups (96x96 each) ----
    const pickups: AtlasRegionKey[] = [
      'pickup_feather',
      'pickup_spirit',
      'pickup_spark',
      'pickup_vial',
      'pickup_vessel',
      'pickup_trinket',
      'pickup_ability',
      'pickup_key',
      'pickup_page',
    ];
    pickups.forEach((key, idx) => {
      this.paintSlot(ctx, key, 8 + idx * 112, 672, 96, 96, (c) => this.paintPickup(c, key));
    });

    // ---- Row 4 (y: 792): Articulated Rig Primitives ----
    this.paintSlot(ctx, 'cloak_body', 8, 792, 128, 160, (c) => this.paintCloakBody(c));
    this.paintSlot(ctx, 'bird_head', 152, 792, 112, 112, (c) => this.paintBirdHead(c));
    this.paintSlot(ctx, 'wing_feather', 280, 792, 128, 96, (c) => this.paintWingFeather(c));
    this.paintSlot(ctx, 'limb_seg', 424, 792, 64, 128, (c) => this.paintLimbSeg(c));
    this.paintSlot(ctx, 'matchstick_shaft', 504, 792, 192, 48, (c) => this.paintMatchstickShaft(c));
    this.paintSlot(ctx, 'flame_plume', 712, 792, 128, 160, (c) => this.paintFlamePlume(c));
    this.paintSlot(ctx, 'slash_arc', 856, 792, 224, 224, (c) => this.paintSlashArc(c));
    this.paintSlot(ctx, 'boss_hood', 1096, 792, 192, 192, (c) => this.paintBossHood(c));
    this.paintSlot(ctx, 'boss_scythe', 1304, 792, 256, 160, (c) => this.paintBossScythe(c));
    this.paintSlot(ctx, 'thorn_blade', 1576, 792, 128, 64, (c) => this.paintThornBlade(c));
    this.paintSlot(ctx, 'crown_hat', 1720, 792, 96, 64, (c) => this.paintCrownHat(c));
    this.paintSlot(ctx, 'npc_cloak', 1832, 792, 128, 160, (c) => this.paintNpcCloak(c));
    this.paintSlot(ctx, 'family_chick', 1720, 872, 96, 96, (c) => this.paintFamilyChick(c));

    // ---- Row 5 (y: 1056): Parallax Gothic Silhouettes ----
    this.paintSlot(ctx, 'par_spire', 8, 1056, 384, 512, (c) => this.paintParallaxSpire(c));
    this.paintSlot(ctx, 'par_hill', 408, 1056, 512, 320, (c) => this.paintParallaxHill(c));
    this.paintSlot(ctx, 'par_mist', 936, 1056, 512, 192, (c) => this.paintParallaxMist(c));

    // ---- Row 6 & 7 (y: 1584..2024): Wave 2 Bespoke 13-Boss & Biome Weather Primitives ----
    this.paintSlot(ctx, 'boss_crown', 8, 1584, 192, 128, (c) => this.paintBossCrown(c));
    this.paintSlot(ctx, 'clockwork_gear', 216, 1584, 160, 160, (c) => this.paintClockworkGear(c));
    this.paintSlot(ctx, 'mirror_frame', 392, 1584, 224, 288, (c) => this.paintMirrorFrame(c));
    this.paintSlot(ctx, 'empress_hand', 632, 1584, 192, 224, (c) => this.paintEmpressHand(c));
    this.paintSlot(ctx, 'boss_mask', 840, 1584, 144, 176, (c) => this.paintBossMask(c));
    this.paintSlot(ctx, 'spirit_bell', 1000, 1584, 128, 144, (c) => this.paintSpiritBell(c));
    this.paintSlot(ctx, 'boss_antler', 1144, 1584, 192, 160, (c) => this.paintBossAntler(c));
    this.paintSlot(ctx, 'witch_hat', 1352, 1584, 192, 176, (c) => this.paintWitchHat(c));
    this.paintSlot(ctx, 'grave_spade', 1560, 1584, 256, 112, (c) => this.paintGraveSpade(c));
    this.paintSlot(ctx, 'boss_jaw', 1832, 1584, 200, 160, (c) => this.paintBossJaw(c));

    this.paintSlot(ctx, 'autumn_leaf', 8, 1768, 64, 64, (c) => this.paintAutumnLeaf(c));
    this.paintSlot(ctx, 'cathedral_arch', 96, 1768, 240, 256, (c) => this.paintCathedralArch(c));
    this.paintSlot(ctx, 'hive_cocoon', 840, 1776, 176, 208, (c) => this.paintHiveCocoon(c));
    this.paintSlot(ctx, 'lightbeam_ribbon', 1032, 1776, 256, 96, (c) => this.paintLightbeamRibbon(c));
  }

  private paintSlot(
    ctx: CanvasRenderingContext2D | null,
    key: AtlasRegionKey,
    x: number,
    y: number,
    w: number,
    h: number,
    painter: (c: CanvasRenderingContext2D) => void,
  ): void {
    this.defineRegion(key, x, y, w, h);
    if (!ctx) return;
    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y, w, h);
    ctx.clip();
    ctx.translate(x, y);
    painter(ctx);
    ctx.restore();
  }

  // ==========================================================================
  // TILE PAINTERS (192x192 Layered Gouache & Hand-Inked Gothic Masonry)
  // ==========================================================================

  private paintTile(c: CanvasRenderingContext2D, key: AtlasRegionKey): void {
    switch (key) {
      case 'tile_solid_0':
      case 'tile_solid_1':
      case 'tile_solid_2':
      case 'tile_solid_3': {
        const variant = Number(key.slice(-1));
        const rand = makeSeededRand(101 + variant * 997);
        // Seamless organic gouache stone fill (no rigid square border or repeating hatch grid)
        const bg = c.createLinearGradient(0, 0, 192, 192);
        bg.addColorStop(0, '#afa89e');
        bg.addColorStop(0.5, '#969088');
        bg.addColorStop(1, '#7c7670');
        c.fillStyle = bg;
        c.fillRect(0, 0, 192, 192);

        // Soft painterly watercolor mottling patches that flow across tile seams
        for (let i = 0; i < 14; i++) {
          const px = rand() * 192;
          const py = rand() * 192;
          const rx = 22 + rand() * 42;
          const ry = 16 + rand() * 34;
          const light = rand() > 0.45;
          c.fillStyle = light ? 'rgba(225, 220, 206, 0.14)' : 'rgba(26, 22, 34, 0.16)';
          c.beginPath();
          c.ellipse(px, py, rx, ry, rand() * Math.PI, 0, Math.PI * 2);
          c.fill();
        }

        // Irregular hand-painted storybook stone courses with soft mortar (never rigid cells)
        const courses = [
          { y: 4, h: 58, offs: variant * 28 },
          { y: 66, h: 60, offs: 44 + variant * 22 },
          { y: 130, h: 58, offs: 18 + variant * 34 },
        ];
        for (let r = 0; r < courses.length; r++) {
          const { y, h, offs } = courses[r];
          const w1 = 84 + ((variant * 19 + r * 27) % 34);
          const blocks = [
            { x: -16 + (offs % 32), w: w1 },
            { x: -16 + (offs % 32) + w1 + 5, w: 192 - w1 + 24 },
          ];
          for (const b of blocks) {
            const tone = 152 + Math.round((rand() - 0.5) * 34);
            c.fillStyle = `rgba(${tone}, ${Math.round(tone * 0.97)}, ${Math.round(tone * 0.93)}, 0.58)`;
            c.beginPath();
            c.roundRect(b.x, y, b.w, h, 14);
            c.fill();

            // Soft moonlit top lip inside stone
            c.fillStyle = 'rgba(248, 242, 226, 0.15)';
            c.beginPath();
            c.roundRect(b.x + 6, y + 4, Math.max(8, b.w - 12), 8, 4);
            c.fill();

            // Gentle inked mortar line (low-contrast so floor reads as cohesive rock mass)
            c.strokeStyle = 'rgba(20, 16, 28, 0.36)';
            c.lineWidth = 2.6;
            c.stroke();
          }
        }

        // Subtle stone fractures & pebble flecks (varied per variant)
        c.strokeStyle = 'rgba(18, 14, 24, 0.32)';
        c.lineWidth = 1.8;
        for (let f = 0; f < 3; f++) {
          const fx = 24 + rand() * 144;
          const fy = 24 + rand() * 144;
          c.beginPath();
          c.moveTo(fx, fy);
          c.lineTo(fx + (rand() - 0.5) * 34, fy + (rand() - 0.5) * 26);
          c.lineTo(fx + (rand() - 0.5) * 52, fy + (rand() - 0.5) * 44);
          c.stroke();
        }
        c.fillStyle = 'rgba(20, 16, 26, 0.12)';
        for (let i = 0; i < 36; i++) {
          c.fillRect(rand() * 190, rand() * 190, 2 + rand() * 3, 2 + rand() * 2);
        }
        break;
      }
      case 'tile_oneway': {
        // Wrought-iron gothic balcony & mossy timber beam
        c.fillStyle = '#c8b498';
        c.beginPath();
        c.roundRect(2, 4, 188, 34, 6);
        c.fill();
        c.fillStyle = 'rgba(255, 248, 232, 0.35)';
        c.fillRect(6, 7, 180, 8);
        c.strokeStyle = '#15101c';
        c.lineWidth = 4.5;
        c.stroke();

        // Timber grain streaks
        c.strokeStyle = 'rgba(30, 20, 14, 0.35)';
        c.lineWidth = 2;
        for (let i = 0; i < 5; i++) {
          c.beginPath();
          c.moveTo(14 + i * 36, 18);
          c.quadraticCurveTo(28 + i * 36, 25, 42 + i * 36, 17);
          c.stroke();
        }

        // Wrought-iron filigree brackets underneath
        c.strokeStyle = '#1e1a26';
        c.lineWidth = 5;
        for (const bx of [24, 96, 168]) {
          c.beginPath();
          c.moveTo(bx, 38);
          c.lineTo(bx, 76);
          c.stroke();
          c.beginPath();
          c.arc(bx - 12, 54, 12, -Math.PI * 0.5, Math.PI * 0.7);
          c.stroke();
          c.beginPath();
          c.arc(bx + 12, 54, 12, Math.PI * 0.3, Math.PI * 1.5);
          c.stroke();
        }
        // Hanging moss sprigs
        c.fillStyle = 'rgba(180, 212, 175, 0.65)';
        for (let i = 0; i < 7; i++) {
          const mx = 14 + i * 28;
          c.beginPath();
          c.ellipse(mx, 42 + (i % 2) * 5, 8, 12, 0, 0, Math.PI * 2);
          c.fill();
        }
        break;
      }
      case 'tile_spike': {
        // Razor gothic thorny brambles with bone-pale barbed tips
        const rand = makeSeededRand(773);
        // Dark twisted vine bed at bottom
        c.fillStyle = '#251a28';
        c.fillRect(0, 152, 192, 40);
        c.strokeStyle = '#100b14';
        c.lineWidth = 5;
        for (let i = 0; i < 5; i++) {
          const cx = 20 + i * 38;
          const h = 112 + (i % 2) * 26 + rand() * 14;
          const grad = c.createLinearGradient(cx, 188, cx, 188 - h);
          grad.addColorStop(0, '#362333');
          grad.addColorStop(0.55, '#8c5360');
          grad.addColorStop(1, '#f3e5d0');
          c.fillStyle = grad;
          c.beginPath();
          c.moveTo(cx - 22, 190);
          c.quadraticCurveTo(cx - 8, 190 - h * 0.55, cx + (i % 2 === 0 ? 4 : -4), 190 - h);
          c.quadraticCurveTo(cx + 12, 190 - h * 0.5, cx + 22, 190);
          c.closePath();
          c.fill();
          c.stroke();

          // Side thorn spur
          c.beginPath();
          c.moveTo(cx + 4, 140);
          c.lineTo(cx + 19, 124);
          c.lineTo(cx + 11, 152);
          c.closePath();
          c.fill();
          c.stroke();
        }
        break;
      }
      case 'tile_net': {
        // Knotted hemp twine climbable lattice
        c.strokeStyle = '#1a1314';
        c.lineWidth = 10;
        for (let k = -192; k <= 384; k += 48) {
          c.beginPath();
          c.moveTo(k, 0);
          c.lineTo(k + 192, 192);
          c.stroke();
          c.beginPath();
          c.moveTo(k + 192, 0);
          c.lineTo(k, 192);
          c.stroke();
        }
        c.strokeStyle = '#cbb38a';
        c.lineWidth = 5;
        for (let k = -192; k <= 384; k += 48) {
          c.beginPath();
          c.moveTo(k, 0);
          c.lineTo(k + 192, 192);
          c.stroke();
          c.beginPath();
          c.moveTo(k + 192, 0);
          c.lineTo(k, 192);
          c.stroke();
        }
        // Knots at intersections
        for (let y = 24; y < 192; y += 48) {
          for (let x = 24; x < 192; x += 48) {
            c.fillStyle = '#e8d4ad';
            c.beginPath();
            c.arc(x, y, 6, 0, Math.PI * 2);
            c.fill();
            c.strokeStyle = '#1a1314';
            c.lineWidth = 2.5;
            c.stroke();
          }
        }
        break;
      }
      case 'tile_breakable': {
        // Cracked gothic masonry with glowing amber-ember veins
        this.paintTile(c, 'tile_solid_1');
        c.strokeStyle = '#ff7b29';
        c.lineWidth = 10;
        const cracks = [
          [26, 18, 78, 72, 62, 128, 114, 174],
          [156, 28, 108, 86, 148, 144],
          [78, 72, 124, 62],
        ];
        for (const pts of cracks) {
          c.beginPath();
          c.moveTo(pts[0], pts[1]);
          for (let i = 2; i < pts.length; i += 2) c.lineTo(pts[i], pts[i + 1]);
          c.stroke();
        }
        c.strokeStyle = '#fff0b8';
        c.lineWidth = 3.5;
        for (const pts of cracks) {
          c.beginPath();
          c.moveTo(pts[0], pts[1]);
          for (let i = 2; i < pts.length; i += 2) c.lineTo(pts[i], pts[i + 1]);
          c.stroke();
        }
        break;
      }
      case 'tile_water': {
        const g = c.createLinearGradient(0, 0, 0, 192);
        g.addColorStop(0, 'rgba(130, 212, 224, 0.85)');
        g.addColorStop(0.18, 'rgba(54, 126, 146, 0.78)');
        g.addColorStop(1, 'rgba(20, 52, 72, 0.88)');
        c.fillStyle = g;
        c.fillRect(0, 0, 192, 192);
        // Moonlit foam & wave ribbons
        c.strokeStyle = 'rgba(225, 250, 255, 0.72)';
        c.lineWidth = 5;
        for (let r = 0; r < 4; r++) {
          const wy = 16 + r * 44;
          c.beginPath();
          c.moveTo(0, wy);
          c.bezierCurveTo(48, wy - 10, 144, wy + 10, 192, wy);
          c.stroke();
        }
        break;
      }
      case 'tile_wind_up': {
        const g = c.createLinearGradient(0, 192, 0, 0);
        g.addColorStop(0, 'rgba(164, 232, 235, 0.08)');
        g.addColorStop(0.5, 'rgba(186, 244, 240, 0.34)');
        g.addColorStop(1, 'rgba(218, 255, 250, 0.14)');
        c.fillStyle = g;
        c.fillRect(0, 0, 192, 192);
        c.strokeStyle = 'rgba(224, 255, 250, 0.75)';
        c.lineWidth = 4;
        for (const wx of [44, 98, 150]) {
          c.beginPath();
          c.moveTo(wx, 184);
          c.bezierCurveTo(wx - 22, 130, wx + 22, 68, wx, 12);
          c.stroke();
          // Little swirl flourish
          c.beginPath();
          c.arc(wx + 8, 52, 10, 0, Math.PI * 1.4);
          c.stroke();
        }
        break;
      }
      case 'tile_crumble': {
        c.fillStyle = '#bca78a';
        c.beginPath();
        c.roundRect(6, 10, 180, 168, 14);
        c.fill();
        c.strokeStyle = '#1c1518';
        c.lineWidth = 5;
        c.stroke();
        // Deep diagonal fissure splits
        c.beginPath();
        c.moveTo(16, 62);
        c.lineTo(88, 92);
        c.lineTo(176, 56);
        c.moveTo(88, 92);
        c.lineTo(74, 174);
        c.moveTo(126, 76);
        c.lineTo(144, 170);
        c.stroke();
        c.fillStyle = 'rgba(255, 240, 210, 0.32)';
        c.fillRect(16, 18, 160, 14);
        break;
      }
      case 'tile_golden_gate': {
        c.fillStyle = '#241c17';
        c.fillRect(10, 0, 172, 192);
        // Ornate gilded vertical bars
        for (const gx of [34, 74, 118, 158]) {
          const g = c.createLinearGradient(gx - 8, 0, gx + 8, 0);
          g.addColorStop(0, '#9c6e24');
          g.addColorStop(0.5, '#ffe594');
          g.addColorStop(1, '#8c5c19');
          c.fillStyle = g;
          c.fillRect(gx - 8, 0, 16, 192);
          c.strokeStyle = '#18100c';
          c.lineWidth = 3;
          c.strokeRect(gx - 8, 0, 16, 192);
        }
        // Central gilt feather lock medallion
        c.fillStyle = '#f8cb5e';
        c.beginPath();
        c.arc(96, 96, 34, 0, Math.PI * 2);
        c.fill();
        c.strokeStyle = '#1a110a';
        c.lineWidth = 5;
        c.stroke();
        c.fillStyle = '#fff5cc';
        c.beginPath();
        c.ellipse(96, 96, 10, 22, 0.35, 0, Math.PI * 2);
        c.fill();
        break;
      }
      case 'tile_secret_wall': {
        this.paintTile(c, 'tile_solid_2');
        // Subtle ghostly rune seam
        c.strokeStyle = 'rgba(220, 238, 255, 0.36)';
        c.lineWidth = 3;
        c.beginPath();
        c.arc(96, 96, 36, 0, Math.PI * 2);
        c.moveTo(96, 52);
        c.lineTo(96, 140);
        c.moveTo(64, 96);
        c.lineTo(128, 96);
        c.stroke();
        break;
      }
      case 'tile_bounce_pad': {
        // Luminous amber mushroom / springboard cap
        c.fillStyle = '#d4c3a4';
        c.beginPath();
        c.roundRect(72, 104, 48, 86, 10);
        c.fill();
        c.strokeStyle = '#16111a';
        c.lineWidth = 5;
        c.stroke();
        // Glowing cap
        const cap = c.createRadialGradient(96, 76, 10, 96, 90, 92);
        cap.addColorStop(0, '#fff2b0');
        cap.addColorStop(0.55, '#f29f38');
        cap.addColorStop(1, '#9e471a');
        c.fillStyle = cap;
        c.beginPath();
        c.moveTo(14, 114);
        c.quadraticCurveTo(96, 10, 178, 114);
        c.quadraticCurveTo(96, 134, 14, 114);
        c.closePath();
        c.fill();
        c.stroke();
        // Luminous dots
        c.fillStyle = '#fff8dc';
        for (const [dx, dy, r] of [
          [60, 84, 9],
          [96, 62, 11],
          [134, 86, 8],
        ]) {
          c.beginPath();
          c.arc(dx, dy, r, 0, Math.PI * 2);
          c.fill();
        }
        break;
      }
      case 'tile_boss_gate': {
        // Barbed iron portcullis wrapped in dark crimson thorns
        c.fillStyle = 'rgba(18, 12, 22, 0.85)';
        c.fillRect(14, 0, 164, 192);
        for (const bx of [38, 78, 114, 154]) {
          c.fillStyle = '#4e4656';
          c.fillRect(bx - 7, 0, 14, 192);
          c.strokeStyle = '#120c16';
          c.lineWidth = 3.5;
          c.strokeRect(bx - 7, 0, 14, 192);
        }
        c.strokeStyle = '#c43e4c';
        c.lineWidth = 7;
        c.beginPath();
        c.moveTo(18, 36);
        c.bezierCurveTo(64, 72, 128, 18, 174, 58);
        c.moveTo(18, 138);
        c.bezierCurveTo(72, 110, 122, 166, 174, 124);
        c.stroke();
        break;
      }
      default:
        break;
    }
  }

  // ==========================================================================
  // PROPS & PICKUPS
  // ==========================================================================

  private paintSaveTent(c: CanvasRenderingContext2D): void {
    // Ground rug shadow
    c.fillStyle = 'rgba(12, 9, 18, 0.55)';
    c.beginPath();
    c.ellipse(160, 206, 142, 14, 0, 0, Math.PI * 2);
    c.fill();

    // Crossed timber poles
    c.strokeStyle = '#4a3222';
    c.lineWidth = 9;
    c.beginPath();
    c.moveTo(148, 22);
    c.lineTo(176, 54);
    c.moveTo(172, 22);
    c.lineTo(144, 54);
    c.stroke();

    // Stitched warm parchment-ochre canvas body
    const body = c.createLinearGradient(40, 48, 280, 206);
    body.addColorStop(0, '#d7b888');
    body.addColorStop(0.55, '#ad8356');
    body.addColorStop(1, '#6f4b32');
    c.fillStyle = body;
    c.beginPath();
    c.moveTo(160, 40);
    c.quadraticCurveTo(96, 118, 28, 204);
    c.lineTo(292, 204);
    c.quadraticCurveTo(224, 118, 160, 40);
    c.closePath();
    c.fill();
    c.strokeStyle = '#150f16';
    c.lineWidth = 6;
    c.stroke();

    // Patchwork quilt seams
    c.strokeStyle = 'rgba(34, 22, 18, 0.5)';
    c.lineWidth = 3;
    c.setLineDash([7, 6]);
    c.beginPath();
    c.moveTo(160, 44);
    c.lineTo(94, 202);
    c.moveTo(160, 44);
    c.lineTo(226, 202);
    c.stroke();
    c.setLineDash([]);

    // Cozy warm glowing tent doorway
    const glow = c.createRadialGradient(160, 162, 6, 160, 166, 62);
    glow.addColorStop(0, '#fff2bc');
    glow.addColorStop(0.55, '#e88b35');
    glow.addColorStop(1, '#4a2117');
    c.fillStyle = glow;
    c.beginPath();
    c.moveTo(160, 102);
    c.quadraticCurveTo(126, 152, 114, 204);
    c.lineTo(206, 204);
    c.quadraticCurveTo(194, 152, 160, 102);
    c.closePath();
    c.fill();
    c.strokeStyle = '#150f16';
    c.lineWidth = 5;
    c.stroke();

    // Little pennant flag atop ridge
    c.fillStyle = '#c84b3c';
    c.beginPath();
    c.moveTo(160, 16);
    c.lineTo(212, 26);
    c.lineTo(160, 38);
    c.closePath();
    c.fill();
    c.strokeStyle = '#150f16';
    c.lineWidth = 3.5;
    c.stroke();
  }

  private paintCampfire(c: CanvasRenderingContext2D): void {
    // Stone ring
    c.fillStyle = '#5c555f';
    c.strokeStyle = '#140f18';
    c.lineWidth = 4;
    for (const [sx, sy, r] of [
      [34, 104, 14],
      [56, 112, 13],
      [78, 111, 14],
      [98, 102, 13],
    ]) {
      c.beginPath();
      c.arc(sx, sy, r, 0, Math.PI * 2);
      c.fill();
      c.stroke();
    }
    // Crossed logs
    c.fillStyle = '#593926';
    c.save();
    c.translate(64, 94);
    c.rotate(-0.3);
    c.fillRect(-34, -8, 68, 16);
    c.strokeRect(-34, -8, 68, 16);
    c.rotate(0.6);
    c.fillRect(-34, -8, 68, 16);
    c.strokeRect(-34, -8, 68, 16);
    c.restore();
    // Glowing ember heart
    const g = c.createRadialGradient(64, 82, 4, 64, 82, 34);
    g.addColorStop(0, '#fff7c4');
    g.addColorStop(0.5, '#f48e2f');
    g.addColorStop(1, 'rgba(220, 60, 20, 0)');
    c.fillStyle = g;
    c.beginPath();
    c.arc(64, 82, 34, 0, Math.PI * 2);
    c.fill();
  }

  private paintLantern(c: CanvasRenderingContext2D): void {
    // Hook & wrought iron cap
    c.strokeStyle = '#16111c';
    c.lineWidth = 5;
    c.beginPath();
    c.arc(48, 22, 10, Math.PI, Math.PI * 2.5);
    c.stroke();
    c.fillStyle = '#332d3d';
    c.beginPath();
    c.moveTo(22, 54);
    c.lineTo(48, 30);
    c.lineTo(74, 54);
    c.closePath();
    c.fill();
    c.stroke();
    // Warm amber glass chamber
    const g = c.createRadialGradient(48, 86, 4, 48, 86, 34);
    g.addColorStop(0, '#fff8cf');
    g.addColorStop(0.65, '#f2a43b');
    g.addColorStop(1, '#b85322');
    c.fillStyle = g;
    c.beginPath();
    c.roundRect(26, 54, 44, 64, 8);
    c.fill();
    c.stroke();
    // Iron ribs & base
    c.beginPath();
    c.moveTo(48, 54);
    c.lineTo(48, 118);
    c.stroke();
    c.fillStyle = '#2d2736';
    c.fillRect(20, 116, 56, 16);
    c.strokeRect(20, 116, 56, 16);
  }

  private paintSignpost(c: CanvasRenderingContext2D): void {
    c.fillStyle = '#6c4d35';
    c.strokeStyle = '#161018';
    c.lineWidth = 4.5;
    c.fillRect(48, 26, 16, 114);
    c.strokeRect(48, 26, 16, 114);
    c.fillStyle = '#9c7552';
    c.beginPath();
    c.moveTo(14, 40);
    c.lineTo(94, 34);
    c.lineTo(104, 54);
    c.lineTo(92, 74);
    c.lineTo(16, 70);
    c.closePath();
    c.fill();
    c.stroke();
    c.strokeStyle = 'rgba(24, 16, 12, 0.6)';
    c.lineWidth = 3;
    c.beginPath();
    c.moveTo(28, 50);
    c.lineTo(78, 48);
    c.moveTo(28, 60);
    c.lineTo(66, 60);
    c.stroke();
  }

  private paintSwitch(c: CanvasRenderingContext2D): void {
    c.fillStyle = '#4e4859';
    c.strokeStyle = '#15101c';
    c.lineWidth = 4.5;
    c.beginPath();
    c.roundRect(22, 86, 68, 36, 8);
    c.fill();
    c.stroke();
    c.strokeStyle = '#c8b489';
    c.lineWidth = 8;
    c.beginPath();
    c.moveTo(56, 92);
    c.lineTo(82, 32);
    c.stroke();
    c.fillStyle = '#f2a644';
    c.beginPath();
    c.arc(84, 28, 12, 0, Math.PI * 2);
    c.fill();
    c.strokeStyle = '#15101c';
    c.lineWidth = 4;
    c.stroke();
  }

  private paintElevator(c: CanvasRenderingContext2D): void {
    c.strokeStyle = '#18121f';
    c.lineWidth = 5;
    c.fillStyle = '#3f3848';
    c.fillRect(8, 152, 192, 32);
    c.strokeRect(8, 152, 192, 32);
    c.fillStyle = '#a3804c';
    c.fillRect(16, 16, 176, 18);
    c.strokeRect(16, 16, 176, 18);
    for (const x of [24, 184]) {
      c.fillStyle = '#5c5468';
      c.fillRect(x - 6, 34, 12, 118);
      c.strokeRect(x - 6, 34, 12, 118);
    }
    // Filigree arch
    c.strokeStyle = '#d9b56c';
    c.lineWidth = 4;
    c.beginPath();
    c.arc(104, 102, 54, Math.PI, 0);
    c.stroke();
  }

  private paintWaterVessel(c: CanvasRenderingContext2D): void {
    // Curved gothic wooden skiff
    const wood = c.createLinearGradient(0, 48, 0, 116);
    wood.addColorStop(0, '#9e6f46');
    wood.addColorStop(1, '#4b2d1b');
    c.fillStyle = wood;
    c.strokeStyle = '#140e16';
    c.lineWidth = 5;
    c.beginPath();
    c.moveTo(12, 62);
    c.quadraticCurveTo(112, 74, 212, 54);
    c.quadraticCurveTo(186, 114, 112, 116);
    c.quadraticCurveTo(38, 114, 12, 62);
    c.closePath();
    c.fill();
    c.stroke();
    // Prow amber lantern
    c.fillStyle = '#ffe48e';
    c.beginPath();
    c.arc(204, 42, 11, 0, Math.PI * 2);
    c.fill();
    c.stroke();
  }

  private paintBubble(c: CanvasRenderingContext2D): void {
    const g = c.createRadialGradient(48, 44, 6, 64, 64, 54);
    g.addColorStop(0, 'rgba(255, 255, 255, 0.72)');
    g.addColorStop(0.55, 'rgba(155, 232, 245, 0.34)');
    g.addColorStop(0.86, 'rgba(202, 168, 255, 0.52)');
    g.addColorStop(1, 'rgba(255, 255, 255, 0.85)');
    c.fillStyle = g;
    c.beginPath();
    c.arc(64, 64, 52, 0, Math.PI * 2);
    c.fill();
    c.strokeStyle = 'rgba(235, 252, 255, 0.9)';
    c.lineWidth = 3.5;
    c.stroke();
    c.fillStyle = 'rgba(255,255,255,0.88)';
    c.beginPath();
    c.ellipse(44, 42, 13, 7, -0.6, 0, Math.PI * 2);
    c.fill();
  }

  private paintPedestal(c: CanvasRenderingContext2D): void {
    c.fillStyle = '#79727f';
    c.strokeStyle = '#15101c';
    c.lineWidth = 4.5;
    c.beginPath();
    c.roundRect(20, 96, 88, 26, 5);
    c.fill();
    c.stroke();
    c.fillRect(36, 46, 56, 50);
    c.strokeRect(36, 46, 56, 50);
    c.beginPath();
    c.roundRect(18, 28, 92, 20, 5);
    c.fill();
    c.stroke();
  }

  private paintTotem(c: CanvasRenderingContext2D): void {
    c.fillStyle = '#383044';
    c.strokeStyle = '#140f1a';
    c.lineWidth = 5;
    c.beginPath();
    c.moveTo(64, 16);
    c.lineTo(100, 62);
    c.lineTo(90, 180);
    c.lineTo(38, 180);
    c.lineTo(28, 62);
    c.closePath();
    c.fill();
    c.stroke();
    c.fillStyle = '#f5a542';
    c.beginPath();
    c.arc(64, 72, 14, 0, Math.PI * 2);
    c.fill();
    c.stroke();
  }

  private paintPickup(c: CanvasRenderingContext2D, key: AtlasRegionKey): void {
    c.strokeStyle = '#16101c';
    c.lineWidth = 4;
    switch (key) {
      case 'pickup_feather': {
        const g = c.createLinearGradient(18, 82, 78, 14);
        g.addColorStop(0, '#c87d1c');
        g.addColorStop(0.5, '#ffda6b');
        g.addColorStop(1, '#fff8d4');
        c.fillStyle = g;
        c.beginPath();
        c.moveTo(16, 82);
        c.quadraticCurveTo(22, 26, 78, 14);
        c.quadraticCurveTo(72, 68, 16, 82);
        c.closePath();
        c.fill();
        c.stroke();
        c.beginPath();
        c.moveTo(14, 84);
        c.quadraticCurveTo(46, 48, 76, 16);
        c.stroke();
        break;
      }
      case 'pickup_spirit': {
        const g = c.createRadialGradient(48, 44, 6, 48, 48, 36);
        g.addColorStop(0, '#ffffff');
        g.addColorStop(0.55, '#aeeeff');
        g.addColorStop(1, 'rgba(104, 184, 255, 0.25)');
        c.fillStyle = g;
        c.beginPath();
        c.moveTo(48, 14);
        c.quadraticCurveTo(78, 22, 72, 58);
        c.quadraticCurveTo(64, 84, 48, 78);
        c.quadraticCurveTo(32, 84, 24, 58);
        c.quadraticCurveTo(18, 22, 48, 14);
        c.closePath();
        c.fill();
        c.stroke();
        c.fillStyle = '#161322';
        c.beginPath();
        c.arc(39, 42, 4.5, 0, Math.PI * 2);
        c.arc(57, 42, 4.5, 0, Math.PI * 2);
        c.fill();
        break;
      }
      case 'pickup_spark': {
        c.fillStyle = '#ffbe4f';
        c.beginPath();
        c.moveTo(48, 12);
        c.lineTo(74, 48);
        c.lineTo(48, 84);
        c.lineTo(22, 48);
        c.closePath();
        c.fill();
        c.stroke();
        c.fillStyle = '#fff5cc';
        c.beginPath();
        c.moveTo(48, 24);
        c.lineTo(60, 48);
        c.lineTo(48, 66);
        c.lineTo(36, 48);
        c.closePath();
        c.fill();
        break;
      }
      case 'pickup_vial': {
        c.fillStyle = '#9b6c41';
        c.fillRect(38, 12, 20, 14);
        c.strokeRect(38, 12, 20, 14);
        c.fillStyle = '#e89d34';
        c.beginPath();
        c.arc(48, 58, 26, 0, Math.PI * 2);
        c.fill();
        c.stroke();
        c.fillStyle = 'rgba(255, 250, 220, 0.72)';
        c.beginPath();
        c.arc(39, 49, 7, 0, Math.PI * 2);
        c.fill();
        break;
      }
      case 'pickup_vessel': {
        c.fillStyle = '#c85828';
        c.beginPath();
        c.roundRect(26, 36, 44, 48, 14);
        c.fill();
        c.stroke();
        c.fillStyle = '#e9dec6';
        c.fillRect(40, 22, 16, 16);
        c.strokeRect(40, 22, 16, 16);
        c.fillStyle = '#ffdf78';
        c.beginPath();
        c.arc(48, 14, 9, 0, Math.PI * 2);
        c.fill();
        break;
      }
      case 'pickup_trinket': {
        c.fillStyle = '#d4a64a';
        c.beginPath();
        c.arc(48, 52, 26, 0, Math.PI * 2);
        c.fill();
        c.stroke();
        c.fillStyle = '#53b8b0';
        c.beginPath();
        c.arc(48, 52, 12, 0, Math.PI * 2);
        c.fill();
        c.stroke();
        break;
      }
      case 'pickup_ability': {
        const g = c.createRadialGradient(48, 48, 6, 48, 48, 38);
        g.addColorStop(0, '#fff7cc');
        g.addColorStop(0.55, '#f29e44');
        g.addColorStop(1, '#7a3478');
        c.fillStyle = g;
        c.beginPath();
        for (let i = 0; i < 8; i++) {
          const a = (i * Math.PI) / 4;
          const r = i % 2 === 0 ? 38 : 18;
          const px = 48 + Math.cos(a) * r;
          const py = 48 + Math.sin(a) * r;
          if (i === 0) c.moveTo(px, py);
          else c.lineTo(px, py);
        }
        c.closePath();
        c.fill();
        c.stroke();
        break;
      }
      case 'pickup_key': {
        c.strokeStyle = '#17100b';
        c.lineWidth = 4;
        c.fillStyle = '#f2c45a';
        c.beginPath();
        c.arc(32, 34, 16, 0, Math.PI * 2);
        c.fill();
        c.stroke();
        c.fillRect(42, 30, 38, 10);
        c.strokeRect(42, 30, 38, 10);
        c.fillRect(62, 40, 8, 16);
        c.fillRect(74, 40, 8, 12);
        break;
      }
      case 'pickup_page': {
        c.fillStyle = '#efe2c3';
        c.beginPath();
        c.roundRect(22, 14, 52, 68, 5);
        c.fill();
        c.stroke();
        c.strokeStyle = '#6c5840';
        c.lineWidth = 3;
        for (let y = 30; y <= 66; y += 12) {
          c.beginPath();
          c.moveTo(32, y);
          c.lineTo(64, y);
          c.stroke();
        }
        break;
      }
      default:
        break;
    }
  }

  // ==========================================================================
  // ARTICULATED RIG PRIMITIVES
  // ==========================================================================

  private paintCloakBody(c: CanvasRenderingContext2D): void {
    const g = c.createLinearGradient(20, 12, 108, 152);
    g.addColorStop(0, '#443d57');
    g.addColorStop(0.55, '#2b263a');
    g.addColorStop(1, '#181424');
    c.fillStyle = g;
    c.beginPath();
    c.moveTo(64, 14);
    c.quadraticCurveTo(106, 48, 114, 144);
    c.quadraticCurveTo(86, 134, 64, 148);
    c.quadraticCurveTo(40, 134, 14, 144);
    c.quadraticCurveTo(24, 48, 64, 14);
    c.closePath();
    c.fill();
    // Warm scarf collar trim
    c.fillStyle = '#c4583c';
    c.beginPath();
    c.ellipse(64, 28, 34, 13, 0, 0, Math.PI * 2);
    c.fill();
    c.strokeStyle = '#110c18';
    c.lineWidth = 5;
    c.stroke();
    // Subtle cloak fold highlights
    c.strokeStyle = 'rgba(220, 210, 240, 0.2)';
    c.lineWidth = 3;
    c.beginPath();
    c.moveTo(54, 44);
    c.quadraticCurveTo(46, 94, 40, 132);
    c.moveTo(76, 44);
    c.quadraticCurveTo(84, 94, 92, 132);
    c.stroke();
  }

  private paintBirdHead(c: CanvasRenderingContext2D): void {
    // Expressive little dark-feathered bird head facing right (+X)
    const g = c.createRadialGradient(48, 48, 6, 52, 54, 44);
    g.addColorStop(0, '#4a435d');
    g.addColorStop(0.7, '#272236');
    g.addColorStop(1, '#14111e');
    c.fillStyle = g;
    c.strokeStyle = '#0e0a14';
    c.lineWidth = 5;
    c.beginPath();
    c.arc(52, 56, 36, 0, Math.PI * 2);
    c.fill();
    c.stroke();
    // Tuft feathers at crown
    c.beginPath();
    c.moveTo(42, 22);
    c.quadraticCurveTo(28, 6, 20, 20);
    c.quadraticCurveTo(34, 24, 34, 30);
    c.fill();
    c.stroke();
    // Curved golden-ivory beak
    c.fillStyle = '#e7bd6d';
    c.beginPath();
    c.moveTo(82, 46);
    c.quadraticCurveTo(106, 54, 98, 66);
    c.lineTo(80, 66);
    c.closePath();
    c.fill();
    c.stroke();
    // Glowing bright storybook eye
    c.fillStyle = '#fff5cc';
    c.beginPath();
    c.arc(64, 48, 9, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = '#15101d';
    c.beginPath();
    c.arc(66, 48, 4, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = '#ffffff';
    c.beginPath();
    c.arc(68, 45, 2, 0, Math.PI * 2);
    c.fill();
  }

  private paintWingFeather(c: CanvasRenderingContext2D): void {
    c.fillStyle = '#363047';
    c.strokeStyle = '#110c18';
    c.lineWidth = 4.5;
    c.beginPath();
    c.moveTo(14, 44);
    c.quadraticCurveTo(56, 10, 114, 22);
    c.quadraticCurveTo(96, 50, 110, 56);
    c.quadraticCurveTo(72, 78, 16, 62);
    c.closePath();
    c.fill();
    c.stroke();
    c.strokeStyle = 'rgba(235, 224, 204, 0.25)';
    c.lineWidth = 2.5;
    c.beginPath();
    c.moveTo(28, 44);
    c.lineTo(96, 32);
    c.moveTo(28, 52);
    c.lineTo(88, 52);
    c.stroke();
  }

  private paintLimbSeg(c: CanvasRenderingContext2D): void {
    c.fillStyle = '#d4c8b8';
    c.strokeStyle = '#120d18';
    c.lineWidth = 5;
    c.beginPath();
    c.roundRect(18, 10, 28, 108, 14);
    c.fill();
    c.stroke();
  }

  private paintMatchstickShaft(c: CanvasRenderingContext2D): void {
    // Timber shaft left -> right, sulfur red head at right
    c.fillStyle = '#cfa46f';
    c.strokeStyle = '#1a1110';
    c.lineWidth = 4;
    c.beginPath();
    c.roundRect(8, 16, 142, 16, 5);
    c.fill();
    c.stroke();
    // Binding twine
    c.fillStyle = '#6c4932';
    c.fillRect(58, 14, 16, 20);
    // Sulfur crimson match tip
    const tip = c.createRadialGradient(164, 22, 3, 162, 24, 22);
    tip.addColorStop(0, '#ff8855');
    tip.addColorStop(0.65, '#c43628');
    tip.addColorStop(1, '#5e1414');
    c.fillStyle = tip;
    c.beginPath();
    c.ellipse(162, 24, 22, 16, 0, 0, Math.PI * 2);
    c.fill();
    c.stroke();
  }

  private paintFlamePlume(c: CanvasRenderingContext2D): void {
    // White-neutral layered flame so caller can tint amber -> orange -> crimson cleanly!
    const outer = c.createRadialGradient(64, 104, 8, 64, 86, 62);
    outer.addColorStop(0, 'rgba(255, 255, 255, 1)');
    outer.addColorStop(0.55, 'rgba(255, 244, 220, 0.92)');
    outer.addColorStop(1, 'rgba(255, 215, 160, 0)');
    c.fillStyle = outer;
    c.beginPath();
    c.moveTo(64, 8);
    c.bezierCurveTo(106, 56, 114, 112, 64, 148);
    c.bezierCurveTo(14, 112, 22, 56, 64, 8);
    c.closePath();
    c.fill();

    c.fillStyle = '#ffffff';
    c.beginPath();
    c.moveTo(64, 46);
    c.bezierCurveTo(86, 82, 86, 116, 64, 134);
    c.bezierCurveTo(42, 116, 42, 82, 64, 46);
    c.closePath();
    c.fill();
  }

  private paintSlashArc(c: CanvasRenderingContext2D): void {
    // Sweeping crescent gouache/ink cleave facing right
    const g = c.createLinearGradient(44, 20, 198, 204);
    g.addColorStop(0, 'rgba(255, 248, 225, 0.15)');
    g.addColorStop(0.45, 'rgba(255, 244, 210, 0.98)');
    g.addColorStop(1, 'rgba(255, 196, 120, 0.25)');
    c.fillStyle = g;
    c.beginPath();
    c.arc(88, 112, 98, -Math.PI * 0.45, Math.PI * 0.45, false);
    c.arc(54, 112, 86, Math.PI * 0.42, -Math.PI * 0.42, true);
    c.closePath();
    c.fill();
    c.strokeStyle = 'rgba(24, 14, 18, 0.85)';
    c.lineWidth = 4;
    c.stroke();
  }

  private paintBossHood(c: CanvasRenderingContext2D): void {
    // Ragged thorny scarecrow hood with lantern cavity
    c.fillStyle = '#2d2432';
    c.strokeStyle = '#0e0a12';
    c.lineWidth = 6;
    c.beginPath();
    c.moveTo(96, 12);
    c.quadraticCurveTo(158, 38, 174, 152);
    c.lineTo(136, 174);
    c.lineTo(96, 162);
    c.lineTo(56, 174);
    c.lineTo(18, 152);
    c.quadraticCurveTo(34, 38, 96, 12);
    c.closePath();
    c.fill();
    c.stroke();
    // Dark inner shadow cowl
    c.fillStyle = '#0b080f';
    c.beginPath();
    c.ellipse(96, 98, 44, 52, 0, 0, Math.PI * 2);
    c.fill();
    // Glowing stitched eyes
    c.fillStyle = '#ffdf78';
    c.beginPath();
    c.arc(78, 92, 10, 0, Math.PI * 2);
    c.arc(114, 92, 10, 0, Math.PI * 2);
    c.fill();
    // Crown of thorns
    c.strokeStyle = '#6c4b42';
    c.lineWidth = 6;
    c.beginPath();
    c.moveTo(46, 58);
    c.quadraticCurveTo(96, 36, 146, 58);
    c.stroke();
  }

  private paintBossScythe(c: CanvasRenderingContext2D): void {
    // Curved crescent gardener scythe
    c.strokeStyle = '#140f18';
    c.lineWidth = 6;
    // Wooden handle
    c.fillStyle = '#5e3f2c';
    c.fillRect(14, 114, 186, 18);
    c.strokeRect(14, 114, 186, 18);
    // Crescent metal blade
    const blade = c.createLinearGradient(150, 14, 242, 130);
    blade.addColorStop(0, '#eef0f5');
    blade.addColorStop(0.55, '#9b96a6');
    blade.addColorStop(1, '#4c4654');
    c.fillStyle = blade;
    c.beginPath();
    c.moveTo(188, 116);
    c.quadraticCurveTo(246, 56, 144, 16);
    c.quadraticCurveTo(192, 60, 168, 118);
    c.closePath();
    c.fill();
    c.stroke();
  }

  private paintThornBlade(c: CanvasRenderingContext2D): void {
    c.fillStyle = '#7ea368';
    c.strokeStyle = '#121a14';
    c.lineWidth = 4;
    c.beginPath();
    c.moveTo(10, 32);
    c.quadraticCurveTo(64, 6, 118, 32);
    c.quadraticCurveTo(64, 58, 10, 32);
    c.closePath();
    c.fill();
    c.stroke();
    c.beginPath();
    c.moveTo(18, 32);
    c.lineTo(106, 32);
    c.stroke();
  }

  private paintCrownHat(c: CanvasRenderingContext2D): void {
    c.fillStyle = '#f8cc58';
    c.strokeStyle = '#1d1208';
    c.lineWidth = 4;
    c.beginPath();
    c.moveTo(12, 54);
    c.lineTo(16, 16);
    c.lineTo(34, 34);
    c.lineTo(48, 10);
    c.lineTo(62, 34);
    c.lineTo(80, 16);
    c.lineTo(84, 54);
    c.closePath();
    c.fill();
    c.stroke();
  }

  private paintNpcCloak(c: CanvasRenderingContext2D): void {
    c.fillStyle = '#725d4c';
    c.strokeStyle = '#151018';
    c.lineWidth = 5;
    c.beginPath();
    c.moveTo(64, 12);
    c.quadraticCurveTo(108, 34, 112, 148);
    c.lineTo(16, 148);
    c.quadraticCurveTo(20, 34, 64, 12);
    c.closePath();
    c.fill();
    c.stroke();
    c.fillStyle = '#18121d';
    c.beginPath();
    c.arc(64, 46, 20, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = '#ffe59c';
    c.beginPath();
    c.arc(58, 44, 4, 0, Math.PI * 2);
    c.arc(71, 44, 4, 0, Math.PI * 2);
    c.fill();
  }

  private paintFamilyChick(c: CanvasRenderingContext2D): void {
    c.fillStyle = '#d4c7b4';
    c.strokeStyle = '#15101c';
    c.lineWidth = 4.5;
    c.beginPath();
    c.arc(48, 52, 28, 0, Math.PI * 2);
    c.fill();
    c.stroke();
    c.fillStyle = '#e7b154';
    c.beginPath();
    c.moveTo(72, 46);
    c.lineTo(88, 52);
    c.lineTo(72, 58);
    c.closePath();
    c.fill();
    c.stroke();
    c.fillStyle = '#16111c';
    c.beginPath();
    c.arc(58, 46, 4.5, 0, Math.PI * 2);
    c.fill();
  }

  // ==========================================================================
  // PARALLAX SILHOUETTES (White-neutral tinted by biome farLayer / midLayer)
  // ==========================================================================

  private paintParallaxSpire(c: CanvasRenderingContext2D): void {
    c.fillStyle = '#ffffff';
    // Crooked gothic bell-tower & gnarled dead tree silhouette
    c.beginPath();
    c.moveTo(28, 512);
    c.lineTo(44, 240);
    c.lineTo(28, 224);
    c.lineTo(88, 48);
    c.lineTo(148, 224);
    c.lineTo(132, 240);
    c.lineTo(148, 512);
    c.closePath();
    c.fill();

    // Arched gothic window cutout
    c.globalCompositeOperation = 'destination-out';
    c.beginPath();
    c.roundRect(74, 250, 28, 72, [14, 14, 0, 0]);
    c.fill();
    c.globalCompositeOperation = 'source-over';

    // Gnarled storybook branches on right
    c.beginPath();
    c.moveTo(232, 512);
    c.quadraticCurveTo(246, 340, 276, 178);
    c.lineTo(296, 178);
    c.quadraticCurveTo(282, 340, 314, 512);
    c.closePath();
    c.fill();

    c.strokeStyle = '#ffffff';
    c.lineWidth = 14;
    c.beginPath();
    c.moveTo(270, 268);
    c.quadraticCurveTo(222, 224, 178, 212);
    c.moveTo(286, 226);
    c.quadraticCurveTo(334, 184, 366, 152);
    c.moveTo(278, 190);
    c.quadraticCurveTo(256, 134, 228, 102);
    c.stroke();
  }

  private paintParallaxHill(c: CanvasRenderingContext2D): void {
    c.fillStyle = '#ffffff';
    c.beginPath();
    c.moveTo(0, 320);
    c.lineTo(0, 172);
    c.bezierCurveTo(112, 86, 212, 212, 332, 118);
    c.bezierCurveTo(412, 56, 468, 148, 512, 172);
    c.lineTo(512, 320);
    c.closePath();
    c.fill();
  }

  private paintParallaxMist(c: CanvasRenderingContext2D): void {
    const g = c.createRadialGradient(256, 96, 18, 256, 96, 240);
    g.addColorStop(0, 'rgba(255,255,255,0.65)');
    g.addColorStop(0.55, 'rgba(255,255,255,0.28)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    c.fillStyle = g;
    c.fillRect(0, 0, 512, 192);
  }

  // ==========================================================================
  // WAVE 2 BESPOKE 13-BOSS & BIOME WEATHER STORYBOOK PRIMITIVES (y: 1584..2024)
  // ==========================================================================

  private paintBossCrown(c: CanvasRenderingContext2D): void {
    // Jagged golden-and-briar sovereign crown (192x128)
    const g = c.createLinearGradient(20, 12, 172, 118);
    g.addColorStop(0, '#fff2b0');
    g.addColorStop(0.5, '#eab342');
    g.addColorStop(1, '#8c5318');
    c.fillStyle = g;
    c.strokeStyle = '#140c10';
    c.lineWidth = 5;
    c.beginPath();
    c.moveTo(22, 108);
    c.lineTo(14, 34);
    c.lineTo(48, 66);
    c.lineTo(68, 18);
    c.lineTo(96, 56);
    c.lineTo(124, 18);
    c.lineTo(144, 66);
    c.lineTo(178, 34);
    c.lineTo(170, 108);
    c.closePath();
    c.fill();
    c.stroke();

    // Central high briar spire
    c.beginPath();
    c.moveTo(80, 62);
    c.lineTo(96, 6);
    c.lineTo(112, 62);
    c.closePath();
    c.fill();
    c.stroke();

    // Entwined dark crimson thorny vine band
    c.strokeStyle = '#5c1428';
    c.lineWidth = 6;
    c.beginPath();
    c.moveTo(22, 92);
    c.bezierCurveTo(64, 72, 128, 112, 170, 90);
    c.stroke();

    // Glowing crimson sovereign jewels
    c.fillStyle = '#ff4b66';
    c.strokeStyle = '#18090e';
    c.lineWidth = 3;
    for (const [jx, jy, r] of [
      [96, 86, 10],
      [54, 92, 7],
      [138, 92, 7],
    ]) {
      c.beginPath();
      c.arc(jx, jy, r, 0, Math.PI * 2);
      c.fill();
      c.stroke();
    }
  }

  private paintClockworkGear(c: CanvasRenderingContext2D): void {
    // Riveted brass-and-iron cogwheel / saw blade (160x160)
    const cx = 80;
    const cy = 80;
    const teeth = 12;
    const g = c.createRadialGradient(cx - 14, cy - 14, 8, cx, cy, 74);
    g.addColorStop(0, '#f3dba0');
    g.addColorStop(0.55, '#b6894a');
    g.addColorStop(1, '#584231');
    c.fillStyle = g;
    c.strokeStyle = '#140f16';
    c.lineWidth = 4.5;

    c.beginPath();
    for (let i = 0; i < teeth; i++) {
      const a0 = (i / teeth) * Math.PI * 2;
      const a1 = ((i + 0.35) / teeth) * Math.PI * 2;
      const a2 = ((i + 0.52) / teeth) * Math.PI * 2;
      const a3 = ((i + 0.85) / teeth) * Math.PI * 2;
      const rOut = 74;
      const rIn = 56;
      if (i === 0) c.moveTo(cx + Math.cos(a0) * rIn, cy + Math.sin(a0) * rIn);
      else c.lineTo(cx + Math.cos(a0) * rIn, cy + Math.sin(a0) * rIn);
      c.lineTo(cx + Math.cos(a1) * rOut, cy + Math.sin(a1) * rOut);
      c.lineTo(cx + Math.cos(a2) * rOut, cy + Math.sin(a2) * rOut);
      c.lineTo(cx + Math.cos(a3) * rIn, cy + Math.sin(a3) * rIn);
    }
    c.closePath();
    c.fill();
    c.stroke();

    // Inner hub cutout effect (4 dark iron spokes)
    c.fillStyle = '#25202b';
    c.beginPath();
    c.arc(cx, cy, 42, 0, Math.PI * 2);
    c.fill();
    c.stroke();

    c.strokeStyle = '#d8b068';
    c.lineWidth = 9;
    for (let s = 0; s < 4; s++) {
      const a = (s * Math.PI) / 2;
      c.beginPath();
      c.moveTo(cx - Math.cos(a) * 40, cy - Math.sin(a) * 40);
      c.lineTo(cx + Math.cos(a) * 40, cy + Math.sin(a) * 40);
      c.stroke();
    }

    // Center brass rivet
    c.fillStyle = '#f6dfa4';
    c.strokeStyle = '#140f16';
    c.lineWidth = 4;
    c.beginPath();
    c.arc(cx, cy, 16, 0, Math.PI * 2);
    c.fill();
    c.stroke();
  }

  private paintMirrorFrame(c: CanvasRenderingContext2D): void {
    // Ornate cracked gilt oval looking-glass frame (224x288)
    const cx = 112;
    const cy = 148;

    // Ornate outer gilded filigree crest
    const gold = c.createLinearGradient(20, 14, 204, 276);
    gold.addColorStop(0, '#fff0ba');
    gold.addColorStop(0.5, '#d2a24c');
    gold.addColorStop(1, '#725124');
    c.fillStyle = gold;
    c.strokeStyle = '#150f18';
    c.lineWidth = 5.5;

    // Top baroque crown finial
    c.beginPath();
    c.moveTo(cx, 6);
    c.quadraticCurveTo(cx + 36, 18, cx + 44, 42);
    c.lineTo(cx - 44, 42);
    c.quadraticCurveTo(cx - 36, 18, cx, 6);
    c.closePath();
    c.fill();
    c.stroke();

    // Outer gilt oval rim
    c.beginPath();
    c.ellipse(cx, cy, 98, 126, 0, 0, Math.PI * 2);
    c.fill();
    c.stroke();

    // Silvery-cyan reflective looking-glass interior
    const glass = c.createLinearGradient(34, 34, 190, 260);
    glass.addColorStop(0, 'rgba(218, 240, 255, 0.72)');
    glass.addColorStop(0.45, 'rgba(132, 162, 196, 0.56)');
    glass.addColorStop(1, 'rgba(54, 62, 92, 0.72)');
    c.fillStyle = glass;
    c.beginPath();
    c.ellipse(cx, cy, 78, 106, 0, 0, Math.PI * 2);
    c.fill();
    c.stroke();

    // Diagonal silvery sheen streaks
    c.strokeStyle = 'rgba(255, 255, 255, 0.45)';
    c.lineWidth = 10;
    c.beginPath();
    c.moveTo(58, 92);
    c.lineTo(132, 56);
    c.moveTo(68, 224);
    c.lineTo(168, 162);
    c.stroke();

    // Sharp spiderweb looking-glass crack lines
    c.strokeStyle = '#191426';
    c.lineWidth = 3.5;
    c.beginPath();
    c.moveTo(156, 86);
    c.lineTo(118, 128);
    c.lineTo(148, 178);
    c.moveTo(118, 128);
    c.lineTo(66, 146);
    c.lineTo(44, 182);
    c.moveTo(118, 128);
    c.lineTo(94, 72);
    c.stroke();
  }

  private paintEmpressHand(c: CanvasRenderingContext2D): void {
    // Articulated giant clawed spectral Briar Hand (192x224)
    const palm = c.createRadialGradient(96, 134, 10, 96, 126, 88);
    palm.addColorStop(0, '#f2dfe6');
    palm.addColorStop(0.55, '#8c5674');
    palm.addColorStop(1, '#2a1324');
    c.fillStyle = palm;
    c.strokeStyle = '#120810';
    c.lineWidth = 5;

    // 5 long tapered gothic clawed fingers
    const fingers: ReadonlyArray<readonly [number, number, number, number, number]> = [
      [34, 136, 10, 88, 16], // thumb
      [56, 104, 34, 24, 15],
      [88, 96, 86, 10, 16],
      [120, 100, 138, 18, 15],
      [148, 114, 176, 48, 13],
    ];
    for (const [bx, by, tx, ty, w] of fingers) {
      c.beginPath();
      c.moveTo(bx - w * 0.5, by);
      c.quadraticCurveTo((bx + tx) * 0.5 - 6, (by + ty) * 0.5, tx, ty);
      c.quadraticCurveTo((bx + tx) * 0.5 + 8, (by + ty) * 0.5, bx + w * 0.5, by);
      c.closePath();
      c.fill();
      c.stroke();
    }

    // Palm + briar wrist cuff
    c.beginPath();
    c.moveTo(46, 108);
    c.quadraticCurveTo(96, 88, 148, 112);
    c.lineTo(140, 182);
    c.quadraticCurveTo(96, 206, 52, 182);
    c.closePath();
    c.fill();
    c.stroke();

    // Glowing crimson-gold sovereign eye sigil in center of palm
    c.fillStyle = '#ffdc7c';
    c.beginPath();
    c.ellipse(96, 142, 22, 13, 0, 0, Math.PI * 2);
    c.fill();
    c.stroke();
    c.fillStyle = '#9c1632';
    c.beginPath();
    c.arc(96, 142, 7, 0, Math.PI * 2);
    c.fill();

    // Thorny wrist cuff band
    c.fillStyle = '#3d1526';
    c.beginPath();
    c.roundRect(48, 178, 96, 32, 8);
    c.fill();
    c.stroke();
  }

  private paintBossMask(c: CanvasRenderingContext2D): void {
    // Gilded celestial lunar choir mask (144x176)
    const g = c.createLinearGradient(24, 16, 120, 160);
    g.addColorStop(0, '#fff9e6');
    g.addColorStop(0.5, '#e8d39a');
    g.addColorStop(1, '#9b7e48');
    c.fillStyle = g;
    c.strokeStyle = '#140f1c';
    c.lineWidth = 5;

    c.beginPath();
    c.moveTo(72, 12);
    c.bezierCurveTo(126, 22, 132, 102, 72, 164);
    c.bezierCurveTo(12, 102, 18, 22, 72, 12);
    c.closePath();
    c.fill();
    c.stroke();

    // Silver-blue crescent brow sigil
    c.fillStyle = '#9ae6ff';
    c.beginPath();
    c.arc(72, 42, 15, 0.2, Math.PI - 0.2);
    c.quadraticCurveTo(72, 48, 57, 45);
    c.fill();

    // Serene arched hollow eyes
    c.fillStyle = '#110d1b';
    c.beginPath();
    c.ellipse(49, 82, 14, 9, -0.15, 0, Math.PI * 2);
    c.ellipse(95, 82, 14, 9, 0.15, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = '#c2f0ff';
    c.beginPath();
    c.arc(49, 82, 4.5, 0, Math.PI * 2);
    c.arc(95, 82, 4.5, 0, Math.PI * 2);
    c.fill();

    // Choir singing mouth oval
    c.fillStyle = '#151020';
    c.beginPath();
    c.ellipse(72, 124, 11, 16, 0, 0, Math.PI * 2);
    c.fill();
  }

  private paintSpiritBell(c: CanvasRenderingContext2D): void {
    // Ornate golden cathedral spirit bell (128x144)
    const g = c.createLinearGradient(24, 20, 104, 126);
    g.addColorStop(0, '#fff4be');
    g.addColorStop(0.55, '#dfa844');
    g.addColorStop(1, '#7a4e1c');
    c.fillStyle = g;
    c.strokeStyle = '#160f14';
    c.lineWidth = 4.5;

    // Suspension ring
    c.beginPath();
    c.arc(64, 18, 10, 0, Math.PI * 2);
    c.stroke();

    // Flared gothic bell dome
    c.beginPath();
    c.moveTo(64, 24);
    c.bezierCurveTo(96, 26, 98, 78, 114, 114);
    c.quadraticCurveTo(64, 126, 14, 114);
    c.bezierCurveTo(30, 78, 32, 26, 64, 24);
    c.closePath();
    c.fill();
    c.stroke();

    // Clapper orb
    c.fillStyle = '#fff5cf';
    c.beginPath();
    c.arc(64, 124, 11, 0, Math.PI * 2);
    c.fill();
    c.stroke();

    // Etched gothic arch filigree
    c.strokeStyle = 'rgba(32, 18, 10, 0.55)';
    c.lineWidth = 3;
    c.beginPath();
    c.moveTo(32, 98);
    c.quadraticCurveTo(64, 106, 96, 98);
    c.moveTo(64, 42);
    c.lineTo(64, 88);
    c.stroke();
  }

  private paintBossAntler(c: CanvasRenderingContext2D): void {
    // Branching gilded stag antler sweeping up & right (192x160)
    c.strokeStyle = '#140c10';
    c.lineWidth = 18;
    const drawBranches = () => {
      c.beginPath();
      c.moveTo(22, 146);
      c.bezierCurveTo(62, 122, 112, 90, 174, 24);
      // Fork 1
      c.moveTo(62, 118);
      c.quadraticCurveTo(54, 68, 76, 26);
      // Fork 2
      c.moveTo(106, 86);
      c.quadraticCurveTo(108, 44, 134, 12);
      // Fork 3
      c.moveTo(132, 66);
      c.quadraticCurveTo(158, 66, 182, 54);
      c.stroke();
    };
    drawBranches();

    const g = c.createLinearGradient(22, 146, 174, 16);
    g.addColorStop(0, '#8f5d2c');
    g.addColorStop(0.5, '#e8b658');
    g.addColorStop(1, '#fff2c4');
    c.strokeStyle = g;
    c.lineWidth = 10;
    drawBranches();
  }

  private paintWitchHat(c: CanvasRenderingContext2D): void {
    // Tall crooked pointed ash-witch hat (192x176)
    const g = c.createLinearGradient(32, 14, 164, 158);
    g.addColorStop(0, '#5a5068');
    g.addColorStop(0.6, '#30293b');
    g.addColorStop(1, '#181421');
    c.fillStyle = g;
    c.strokeStyle = '#0e0a12';
    c.lineWidth = 5;

    // Wide drooping tattered brim
    c.beginPath();
    c.ellipse(96, 142, 86, 24, -0.04, 0, Math.PI * 2);
    c.fill();
    c.stroke();

    // Crooked bent spire cone
    c.beginPath();
    c.moveTo(46, 136);
    c.quadraticCurveTo(64, 64, 114, 34);
    c.quadraticCurveTo(148, 16, 164, 40);
    c.quadraticCurveTo(132, 54, 128, 78);
    c.quadraticCurveTo(134, 108, 146, 136);
    c.closePath();
    c.fill();
    c.stroke();

    // Glowing ember ribbon & tarnished iron buckle
    c.fillStyle = '#c85a32';
    c.fillRect(52, 116, 88, 18);
    c.strokeRect(52, 116, 88, 18);
    c.fillStyle = '#f2c262';
    c.fillRect(84, 113, 24, 24);
    c.strokeRect(84, 113, 24, 24);
  }

  private paintGraveSpade(c: CanvasRenderingContext2D): void {
    // Heavy iron crypt gravedigger's spade (256x112), shaft horizontal y=56, blade at right
    c.strokeStyle = '#120e16';
    c.lineWidth = 5;

    // D-grip handle at left
    c.fillStyle = '#6c4d36';
    c.beginPath();
    c.roundRect(10, 34, 24, 44, 8);
    c.fill();
    c.stroke();
    c.fillStyle = '#5a3d2a';
    c.fillRect(28, 48, 142, 16);
    c.strokeRect(28, 48, 142, 16);

    // Heavy notched weathered iron spade blade at right
    const blade = c.createLinearGradient(168, 18, 246, 94);
    blade.addColorStop(0, '#cfd4dc');
    blade.addColorStop(0.55, '#7c828f');
    blade.addColorStop(1, '#3b3e49');
    c.fillStyle = blade;
    c.beginPath();
    c.moveTo(166, 22);
    c.lineTo(212, 24);
    c.quadraticCurveTo(248, 56, 212, 88);
    c.lineTo(166, 90);
    c.closePath();
    c.fill();
    c.stroke();

    // Central iron ridge
    c.beginPath();
    c.moveTo(166, 56);
    c.lineTo(222, 56);
    c.stroke();
  }

  private paintBossJaw(c: CanvasRenderingContext2D): void {
    // Fanged leviathan / drain-serpent armored head & jaw (200x160), facing right
    const g = c.createLinearGradient(16, 18, 184, 144);
    g.addColorStop(0, '#729c9e');
    g.addColorStop(0.55, '#3b5d66');
    g.addColorStop(1, '#1b2b34');
    c.fillStyle = g;
    c.strokeStyle = '#0d1218';
    c.lineWidth = 5;

    // Armored upper skull & mandible
    c.beginPath();
    c.moveTo(16, 84);
    c.quadraticCurveTo(38, 14, 134, 24);
    c.lineTo(188, 62);
    c.lineTo(126, 76);
    c.lineTo(176, 114);
    c.quadraticCurveTo(106, 150, 18, 124);
    c.closePath();
    c.fill();
    c.stroke();

    // Curved bone fangs inside maw
    c.fillStyle = '#f4ebd4';
    const fangs: ReadonlyArray<readonly [number, number, number, number]> = [
      [136, 68, 144, 92],
      [158, 64, 164, 88],
      [174, 62, 180, 82],
      [134, 108, 142, 86],
      [156, 108, 162, 88],
    ];
    for (const [x0, y0, tx, ty] of fangs) {
      c.beginPath();
      c.moveTo(x0 - 6, y0);
      c.lineTo(tx, ty);
      c.lineTo(x0 + 6, y0);
      c.closePath();
      c.fill();
      c.stroke();
    }

    // Glowing amber culvert/abyssal eye
    c.fillStyle = '#ffe078';
    c.beginPath();
    c.arc(98, 48, 12, 0, Math.PI * 2);
    c.fill();
    c.stroke();
  }

  private paintAutumnLeaf(c: CanvasRenderingContext2D): void {
    // Neutral ivory-white crisp storybook leaf/petal (64x64) for clean per-biome tinting!
    c.fillStyle = '#ffffff';
    c.strokeStyle = 'rgba(24, 14, 18, 0.72)';
    c.lineWidth = 3;
    c.beginPath();
    c.moveTo(10, 52);
    c.quadraticCurveTo(14, 14, 54, 10);
    c.quadraticCurveTo(50, 50, 10, 52);
    c.closePath();
    c.fill();
    c.stroke();
    c.beginPath();
    c.moveTo(10, 52);
    c.lineTo(44, 20);
    c.stroke();
  }

  private paintCathedralArch(c: CanvasRenderingContext2D): void {
    // Towering stone gothic reliquary cathedral body with stained-glass lancets (240x256)
    const stone = c.createLinearGradient(20, 16, 220, 248);
    stone.addColorStop(0, '#9692a6');
    stone.addColorStop(0.55, '#595569');
    stone.addColorStop(1, '#2b2836');
    c.fillStyle = stone;
    c.strokeStyle = '#120f1a';
    c.lineWidth = 5;

    // Stepped gothic nave & side buttresses
    c.beginPath();
    c.moveTo(30, 246);
    c.lineTo(30, 106);
    c.lineTo(66, 62);
    c.lineTo(120, 10);
    c.lineTo(174, 62);
    c.lineTo(210, 106);
    c.lineTo(210, 246);
    c.closePath();
    c.fill();
    c.stroke();

    // Glowing stained-glass central lancet window
    const glow = c.createRadialGradient(120, 152, 8, 120, 152, 68);
    glow.addColorStop(0, '#fff7cc');
    glow.addColorStop(0.55, '#f2b84b');
    glow.addColorStop(1, '#9e3b56');
    c.fillStyle = glow;
    c.beginPath();
    c.moveTo(86, 228);
    c.lineTo(86, 132);
    c.quadraticCurveTo(120, 74, 154, 132);
    c.lineTo(154, 228);
    c.closePath();
    c.fill();
    c.stroke();

    // Rose window medallion above lancet
    c.fillStyle = '#ffe58f';
    c.beginPath();
    c.arc(120, 74, 22, 0, Math.PI * 2);
    c.fill();
    c.stroke();

    // Iron window mullion tracery
    c.strokeStyle = '#1a1524';
    c.lineWidth = 3.5;
    c.beginPath();
    c.moveTo(120, 96);
    c.lineTo(120, 228);
    c.moveTo(86, 166);
    c.lineTo(154, 166);
    c.stroke();
  }

  private paintHiveCocoon(c: CanvasRenderingContext2D): void {
    // Bioluminescent veined bog-hive cocoon / silk nest (176x208)
    const g = c.createRadialGradient(88, 96, 12, 88, 104, 86);
    g.addColorStop(0, '#e8ffd0');
    g.addColorStop(0.45, '#86b57c');
    g.addColorStop(1, '#26382f');
    c.fillStyle = g;
    c.strokeStyle = '#101614';
    c.lineWidth = 5;

    c.beginPath();
    c.moveTo(88, 12);
    c.bezierCurveTo(152, 24, 168, 126, 88, 196);
    c.bezierCurveTo(8, 126, 24, 24, 88, 12);
    c.closePath();
    c.fill();
    c.stroke();

    // Organic ribbed honeycomb / silk wrap ridges
    c.strokeStyle = 'rgba(18, 26, 22, 0.55)';
    c.lineWidth = 4;
    for (const ry of [54, 92, 130, 162]) {
      c.beginPath();
      c.moveTo(32, ry);
      c.quadraticCurveTo(88, ry + 18, 144, ry);
      c.stroke();
    }

    // Glowing bio-pores
    c.fillStyle = 'rgba(255, 250, 198, 0.85)';
    for (const [px, py, pr] of [
      [64, 76, 9],
      [112, 84, 8],
      [88, 118, 11],
      [70, 146, 7],
    ]) {
      c.beginPath();
      c.arc(px, py, pr, 0, Math.PI * 2);
      c.fill();
    }
  }

  private paintLightbeamRibbon(c: CanvasRenderingContext2D): void {
    // Blinding white-core gothic lightbeam ribbon (256x96) for projectile.kind === 'lightbeam'
    const g = c.createLinearGradient(0, 0, 0, 96);
    g.addColorStop(0.0, 'rgba(255, 255, 255, 0.0)');
    g.addColorStop(0.24, 'rgba(255, 248, 226, 0.52)');
    g.addColorStop(0.5, 'rgba(255, 255, 255, 1.0)');
    g.addColorStop(0.76, 'rgba(255, 248, 226, 0.52)');
    g.addColorStop(1.0, 'rgba(255, 255, 255, 0.0)');
    c.fillStyle = g;
    c.fillRect(10, 4, 236, 88);

    // Tapered feathered beam caps at left & right edges
    const horiz = c.createLinearGradient(0, 48, 256, 48);
    horiz.addColorStop(0.0, 'rgba(255,255,255,0)');
    horiz.addColorStop(0.12, 'rgba(255,255,255,1)');
    horiz.addColorStop(0.88, 'rgba(255,255,255,1)');
    horiz.addColorStop(1.0, 'rgba(255,255,255,0)');
    c.globalCompositeOperation = 'destination-in';
    c.fillStyle = horiz;
    c.fillRect(0, 0, 256, 96);
    c.globalCompositeOperation = 'source-over';
  }
}

export function createStorybookAtlas(registry: AssetRegistry = assetRegistry): StorybookAtlas {
  return new StorybookAtlas(registry);
}
