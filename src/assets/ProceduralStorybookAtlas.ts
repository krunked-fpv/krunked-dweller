/**
 * Krunked Dweller — Pre-Baked High-DPI 4096x2048 Dark Fairy-Tale Storybook Atlas
 *
 * Paints rich hand-shaded gouache-and-ink gothic tiles, sculpted moonlit bevel edges,
 * lush swaying foreground grasses & vines, volumetric light shafts, gnarled evergreen
 * pines & weathered cathedrals, stitched patchwork burlap-hooded Cinder, crooked plum
 * witch-cap Save Tents, bespoke enemies, 13 boss rigs, and a smooth anti-banding
 * radial lightmap stamp ONCE at startup. Zero per-frame canvas allocations.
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
  | 'lightbeam_ribbon'
  // Wave 4 High-Craft Environmental, Foliage, Hero & Architectural Regions
  | 'tile_rim_top'
  | 'tile_rim_bot'
  | 'tile_rim_left'
  | 'tile_rim_right'
  | 'fg_grass_0'
  | 'fg_grass_1'
  | 'fg_vine'
  | 'smoke_wisp'
  | 'cinder_hood'
  | 'cinder_poncho'
  | 'cinder_scarf_tail'
  | 'enemy_crawler'
  | 'enemy_flier'
  | 'enemy_sentinel'
  | 'par_lightshaft'
  | 'par_pine'
  | 'par_tree_trunk'
  | 'par_ruin_arch'
  | 'par_manor_tower'
  | 'par_stained_glass'
  | 'par_cliff_rock'
  | 'par_bg_masonry'
  | 'par_bg_arch_col'
  | 'par_bog_house'
  | 'par_foliage_canopy'
  | 'prop_postbox';

export const ATLAS_WIDTH = 4096;
export const ATLAS_HEIGHT = 2048;
export const ATLAS_SIZE = ATLAS_WIDTH;
export const LIGHTMAP_STAMP_SIZE = 256;

// Frame-verified retail sprite aliases for optional local Custom Pack mode
const RETAIL_SPRITE_ALIASES: ReadonlyArray<readonly [string, string]> = [
  ['player_sit', 's_player_sit2'],
  ['matchstick', 's_bird_match'],
  ['vessel', 's_molotov'],
  ['save_tent', 's_savespot1'],
  ['feather', 's_goldenfeather_ui'],
  ['feather_glow', 's_feather_glow'],
  ['pip', 's_egbert_ui'],
  ['boss_looking_glass_weaver', 's_dh_mirror_boss'],
  ['tile_oneway', 's_stone_platform'],
  ['tile_spike', 's_spikes'],
  ['fg_grass_0', 's_fggrass1'],
  ['fg_grass_1', 's_midgrass1'],
  ['prop_postbox', 's_postbox'],
  ['par_pine', 's_bg_tree4'],
  ['par_tree_trunk', 's_bg_tree2'],
  ['par_ruin_arch', 's_bg_catacombs1'],
  ['par_manor_tower', 's_castleinbg_bog1'],
  ['par_stained_glass', 's_stained_glass1'],
  ['par_cliff_rock', 's_bg_castle1'],
  ['par_bog_house', 's_bog_bg_house'],
  ['par_bg_masonry', 's_bgbricks_well4'],
  ['par_bg_castle', 's_bgbricks_castle'],
  ['par_cave_bg', 's_cavebg'],
  ['ui_heal_ring', 's_light_match_ui'],
  ['ui_boss_bar', 's_healthbar_boss'],
  ['ui_flask', 's_flaskui'],
  ['ui_match', 's_match_ui'],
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
  public readonly width = ATLAS_WIDTH;
  public readonly height = ATLAS_HEIGHT;
  private readonly regions = new Map<AtlasRegionKey, AtlasRegion>();

  constructor(registry: AssetRegistry = assetRegistry) {
    this.atlasCanvas = createCanvas(ATLAS_WIDTH, ATLAS_HEIGHT);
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
    const pad = 0.5;
    const region: AtlasRegion = {
      x,
      y,
      w,
      h,
      u0: (x + pad) / ATLAS_WIDTH,
      v0: (y + pad) / ATLAS_HEIGHT,
      u1: (x + w - pad) / ATLAS_WIDTH,
      v1: (y + h - pad) / ATLAS_HEIGHT,
    };
    this.regions.set(key, region);
    return region;
  }

  /**
   * Computes a mathematically smooth, dithered radial falloff stamp pixel-by-pixel
   * to guarantee zero circular Mach banding rings in WebGL2 AND Canvas2D fallback.
   */
  private bakeLightmapStamp(): void {
    if (!this.lightmapCanvas) return;
    const ctx = this.lightmapCanvas.getContext('2d');
    if (!ctx) return;
    const s = LIGHTMAP_STAMP_SIZE;
    const half = s * 0.5;
    const img = ctx.createImageData(s, s);
    const data = img.data;
    const rand = makeSeededRand(90210);

    for (let y = 0; y < s; y++) {
      const dy = (y + 0.5 - half) / half;
      for (let x = 0; x < s; x++) {
        const dx = (x + 0.5 - half) / half;
        const r2 = dx * dx + dy * dy;
        const idx = (y * s + x) * 4;
        if (r2 >= 1) {
          data[idx] = 0;
          data[idx + 1] = 0;
          data[idx + 2] = 0;
          data[idx + 3] = 0;
          continue;
        }
        const falloff = Math.pow(1 - r2, 2.35);
        const dither = (rand() - 0.5) / 255;
        const a = Math.max(0, Math.min(255, Math.round((falloff + dither) * 255)));
        data[idx] = 255;
        data[idx + 1] = Math.round(236 + 19 * falloff);
        data[idx + 2] = Math.round(196 + 59 * falloff);
        data[idx + 3] = a;
      }
    }
    ctx.putImageData(img, 0, 0);
  }

  private bakeAllRegions(): void {
    const ctx = this.atlasCanvas?.getContext('2d') ?? null;
    if (ctx) {
      ctx.clearRect(0, 0, ATLAS_WIDTH, ATLAS_HEIGHT);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
    }

    // ---- Row 0 & Row 1 (y: 8..416): 192x192 Gothic Carved Tiles ----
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

    const tileStride = 200;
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
      const g = c.createRadialGradient(32, 32, 0, 32, 32, 31);
      g.addColorStop(0, 'rgba(255,255,255,1)');
      g.addColorStop(0.35, 'rgba(255,255,255,0.72)');
      g.addColorStop(0.7, 'rgba(255,255,255,0.22)');
      g.addColorStop(1, 'rgba(255,255,255,0)');
      c.fillStyle = g;
      c.fillRect(0, 0, 64, 64);
    });
    this.paintSlot(ctx, 'ink_circle', 1120, 208, 64, 64, (c) => {
      const g = c.createRadialGradient(24, 22, 3, 32, 32, 26);
      g.addColorStop(0, '#f5eee0');
      g.addColorStop(0.65, '#c9bfb2');
      g.addColorStop(1, '#78707a');
      c.fillStyle = g;
      c.beginPath();
      c.arc(32, 32, 25, 0, Math.PI * 2);
      c.fill();
      c.strokeStyle = '#0c0910';
      c.lineWidth = 3.5;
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

    // ---- Row 6 & 7 (y: 1584..2024): Bespoke 13-Boss & Weather Primitives ----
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

    // ========================================================================
    // RIGHT HALF OF ATLAS (x: 2056..4095): HIGH-CRAFT STORYBOOK UPGRADES
    // ========================================================================
    this.paintSlot(ctx, 'tile_rim_top', 2056, 8, 192, 52, (c) => this.paintTileRimTop(c));
    this.paintSlot(ctx, 'tile_rim_bot', 2264, 8, 192, 44, (c) => this.paintTileRimBot(c));
    this.paintSlot(ctx, 'tile_rim_left', 2472, 8, 44, 192, (c) => this.paintTileRimSide(c, true));
    this.paintSlot(ctx, 'tile_rim_right', 2528, 8, 44, 192, (c) => this.paintTileRimSide(c, false));

    this.paintSlot(ctx, 'fg_grass_0', 2584, 8, 192, 160, (c) => this.paintFgGrass(c, 0));
    this.paintSlot(ctx, 'fg_grass_1', 2792, 8, 192, 160, (c) => this.paintFgGrass(c, 1));
    this.paintSlot(ctx, 'fg_vine', 3000, 8, 160, 224, (c) => this.paintFgVine(c));
    this.paintSlot(ctx, 'smoke_wisp', 3176, 8, 96, 96, (c) => this.paintSmokeWisp(c));

    this.paintSlot(ctx, 'cinder_hood', 3288, 8, 144, 144, (c) => this.paintCinderHood(c));
    this.paintSlot(ctx, 'cinder_poncho', 3448, 8, 144, 160, (c) => this.paintCinderPoncho(c));
    this.paintSlot(ctx, 'enemy_crawler', 3608, 8, 144, 112, (c) => this.paintEnemyCrawler(c));
    this.paintSlot(ctx, 'enemy_flier', 3768, 8, 160, 128, (c) => this.paintEnemyFlier(c));
    this.paintSlot(ctx, 'enemy_sentinel', 3944, 8, 144, 192, (c) => this.paintEnemySentinel(c));

    this.paintSlot(ctx, 'par_lightshaft', 2056, 264, 256, 512, (c) => this.paintParallaxLightshaft(c));
    this.paintSlot(ctx, 'par_pine', 2328, 264, 224, 512, (c) => this.paintParallaxPine(c));
    this.paintSlot(ctx, 'par_tree_trunk', 2568, 264, 192, 512, (c) => this.paintParallaxTrunk(c));
    this.paintSlot(ctx, 'par_ruin_arch', 2776, 264, 384, 384, (c) => this.paintParallaxRuinArch(c));
    this.paintSlot(ctx, 'par_manor_tower', 3176, 264, 320, 512, (c) => this.paintParallaxManorTower(c));
    this.paintSlot(ctx, 'par_stained_glass', 3512, 264, 256, 384, (c) => this.paintParallaxStainedGlass(c));
    this.paintSlot(ctx, 'par_cliff_rock', 3784, 264, 304, 256, (c) => this.paintParallaxCliffRock(c));

    this.paintSlot(ctx, 'par_bg_masonry', 2056, 800, 256, 256, (c) => this.paintBgMasonry(c));
    this.paintSlot(ctx, 'par_bg_arch_col', 2328, 800, 256, 512, (c) => this.paintBgArchCol(c));
    this.paintSlot(ctx, 'par_bog_house', 2600, 800, 224, 512, (c) => this.paintParallaxBogHouse(c));
    this.paintSlot(ctx, 'par_foliage_canopy', 2840, 800, 512, 256, (c) => this.paintFoliageCanopy(c));
    this.paintSlot(ctx, 'prop_postbox', 3368, 800, 128, 192, (c) => this.paintPostbox(c));
    this.paintSlot(ctx, 'cinder_scarf_tail', 3512, 800, 128, 80, (c) => this.paintCinderScarfTail(c));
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
  // TILE PAINTERS (192x192 Deep Carved Gothic Stonework, Inspired by s_tut_tiles)
  // ==========================================================================

  private paintTile(c: CanvasRenderingContext2D, key: AtlasRegionKey): void {
    switch (key) {
      case 'tile_solid_0':
      case 'tile_solid_1':
      case 'tile_solid_2':
      case 'tile_solid_3': {
        const variant = Number(key.slice(-1));
        const rand = makeSeededRand(307 + variant * 1301);

        // Deep charcoal-stone neutral base (tints cleanly into each biome's shadows!)
        const bg = c.createLinearGradient(0, 0, 24, 192);
        bg.addColorStop(0, '#5a5f6c');
        bg.addColorStop(0.5, '#464a56');
        bg.addColorStop(1, '#343742');
        c.fillStyle = bg;
        c.fillRect(0, 0, 192, 192);

        // Soft painterly gouache mottling patches (seamless across neighbors)
        for (let i = 0; i < 16; i++) {
          const px = rand() * 192;
          const py = rand() * 192;
          const rx = 20 + rand() * 44;
          const ry = 14 + rand() * 34;
          const light = rand() > 0.52;
          c.fillStyle = light ? 'rgba(180, 192, 214, 0.08)' : 'rgba(8, 9, 16, 0.24)';
          c.beginPath();
          c.ellipse(px, py, rx, ry, rand() * Math.PI, 0, Math.PI * 2);
          c.fill();
        }

        // Hand-carved recessed gothic ashlar stone blocks with deep dark mortar joints
        const rowH = 64;
        for (let r = 0; r < 3; r++) {
          const y = r * rowH;
          const stagger = ((r + variant) % 2) * 52 + ((variant * 17 + r * 11) % 24);
          const blockW1 = 96 + ((variant * 13 + r * 23) % 24);
          const blocks = [
            { x: -32 + (stagger % 48), w: blockW1 },
            { x: -32 + (stagger % 48) + blockW1 + 4, w: 192 - blockW1 + 56 },
          ];
          for (const b of blocks) {
            const shade = 74 + Math.round((rand() - 0.5) * 24);
            const g = c.createLinearGradient(b.x, y + 3, b.x, y + rowH - 3);
            g.addColorStop(0, `rgba(${shade + 22}, ${shade + 24}, ${shade + 32}, 0.72)`);
            g.addColorStop(0.55, `rgba(${shade}, ${shade + 2}, ${shade + 8}, 0.76)`);
            g.addColorStop(1, `rgba(${Math.max(18, shade - 28)}, ${Math.max(18, shade - 26)}, ${Math.max(24, shade - 20)}, 0.85)`);
            c.fillStyle = g;
            c.beginPath();
            c.roundRect(b.x, y + 3, b.w, rowH - 6, 7);
            c.fill();

            // Subtle chiseled top-left inner highlight bevel
            c.strokeStyle = 'rgba(210, 224, 245, 0.14)';
            c.lineWidth = 2;
            c.beginPath();
            c.moveTo(b.x + 8, y + 6);
            c.lineTo(b.x + b.w - 8, y + 6);
            c.stroke();

            // Deep dark hand-inked mortar outline
            c.strokeStyle = 'rgba(6, 7, 13, 0.78)';
            c.lineWidth = 3.2;
            c.strokeRect(b.x, y + 3, b.w, rowH - 6);
          }
        }

        // Fine chiselled stone fractures & mineral grit
        c.strokeStyle = 'rgba(6, 7, 13, 0.58)';
        c.lineWidth = 1.8;
        for (let f = 0; f < 4; f++) {
          const fx = 18 + rand() * 156;
          const fy = 18 + rand() * 156;
          c.beginPath();
          c.moveTo(fx, fy);
          c.lineTo(fx + (rand() - 0.5) * 32, fy + (rand() - 0.5) * 22);
          c.lineTo(fx + (rand() - 0.5) * 48, fy + (rand() - 0.5) * 36);
          c.stroke();
        }
        // Subtle mineral flecks
        for (let i = 0; i < 40; i++) {
          c.fillStyle = i % 3 === 0 ? 'rgba(200, 214, 232, 0.08)' : 'rgba(6, 7, 12, 0.25)';
          c.fillRect(rand() * 190, rand() * 190, 2 + rand() * 3, 2 + rand() * 2);
        }
        break;
      }

      case 'tile_oneway': {
        // Sleek sculpted gothic stone slab ledge (inspired by s_stone_platform!)
        // Soft drop shadow underneath
        c.fillStyle = 'rgba(5, 6, 12, 0.55)';
        c.beginPath();
        c.roundRect(8, 36, 176, 12, 6);
        c.fill();

        // Tapered trapezoidal carved stone slab
        const slab = c.createLinearGradient(0, 4, 0, 42);
        slab.addColorStop(0, '#c6ced4');
        slab.addColorStop(0.28, '#8d969c');
        slab.addColorStop(0.78, '#555c64');
        slab.addColorStop(1, '#363b44');
        c.fillStyle = slab;
        c.beginPath();
        c.moveTo(14, 4);
        c.lineTo(178, 4);
        c.lineTo(190, 36);
        c.lineTo(2, 36);
        c.closePath();
        c.fill();

        // Crisp moonlit upper bevel edge
        c.fillStyle = 'rgba(240, 246, 255, 0.42)';
        c.beginPath();
        c.moveTo(16, 6);
        c.lineTo(176, 6);
        c.lineTo(179, 13);
        c.lineTo(13, 13);
        c.closePath();
        c.fill();

        // Chiselled stone seam & notches
        c.strokeStyle = 'rgba(12, 13, 20, 0.72)';
        c.lineWidth = 2.4;
        c.beginPath();
        c.moveTo(64, 5);
        c.lineTo(61, 35);
        c.moveTo(132, 5);
        c.lineTo(136, 35);
        c.stroke();

        // Crisp charcoal ink perimeter
        c.strokeStyle = '#0d0e16';
        c.lineWidth = 4;
        c.beginPath();
        c.moveTo(14, 4);
        c.lineTo(178, 4);
        c.lineTo(190, 36);
        c.lineTo(2, 36);
        c.closePath();
        c.stroke();

        // Delicate hanging moss wisps underneath
        c.fillStyle = 'rgba(116, 146, 122, 0.45)';
        for (const [mx, len] of [[32, 18], [76, 24], [118, 16], [156, 22]]) {
          c.beginPath();
          c.moveTo(mx - 6, 36);
          c.quadraticCurveTo(mx, 36 + len, mx + 5, 36);
          c.closePath();
          c.fill();
        }
        break;
      }

      case 'tile_spike': {
        // Dense painterly rose-crimson razor briar thorn thicket (inspired by s_spikes!)
        const rand = makeSeededRand(779);
        // Soft eerie crimson-rose halo behind thorns
        const glow = c.createRadialGradient(96, 140, 12, 96, 142, 92);
        glow.addColorStop(0, 'rgba(218, 96, 122, 0.34)');
        glow.addColorStop(0.65, 'rgba(134, 48, 72, 0.16)');
        glow.addColorStop(1, 'rgba(60, 16, 30, 0)');
        c.fillStyle = glow;
        c.fillRect(0, 44, 192, 148);

        // Back row of dark silhouetted thorns
        for (let i = 0; i < 9; i++) {
          const cx = 12 + i * 21 + (rand() - 0.5) * 6;
          const h = 76 + rand() * 54;
          const lean = (rand() - 0.5) * 20;
          c.fillStyle = '#2d1422';
          c.beginPath();
          c.moveTo(cx - 11, 192);
          c.quadraticCurveTo(cx + lean * 0.4, 192 - h * 0.6, cx + lean, 192 - h);
          c.quadraticCurveTo(cx + 9 + lean * 0.3, 192 - h * 0.5, cx + 11, 192);
          c.closePath();
          c.fill();
        }

        // Front layer of luminous rose-tipped razor brambles
        for (let i = 0; i < 11; i++) {
          const cx = 10 + i * 17.5 + (rand() - 0.5) * 5;
          const h = 68 + ((i * 29) % 52) + rand() * 20;
          const lean = (rand() - 0.5) * 18;
          const g = c.createLinearGradient(cx, 192, cx + lean, 192 - h);
          g.addColorStop(0, '#1e1018');
          g.addColorStop(0.38, '#662b3d');
          g.addColorStop(0.76, '#c8647c');
          g.addColorStop(1, '#ffe6ea');
          c.fillStyle = g;
          c.strokeStyle = '#140a10';
          c.lineWidth = 2.6;
          c.beginPath();
          c.moveTo(cx - 12, 192);
          c.quadraticCurveTo(cx - 4 + lean * 0.45, 192 - h * 0.56, cx + lean, 192 - h);
          c.quadraticCurveTo(cx + 6 + lean * 0.4, 192 - h * 0.5, cx + 12, 192);
          c.closePath();
          c.fill();
          c.stroke();

          // Rim specular along one blade edge
          c.strokeStyle = 'rgba(255, 224, 232, 0.55)';
          c.lineWidth = 1.4;
          c.beginPath();
          c.moveTo(cx + lean, 192 - h);
          c.quadraticCurveTo(cx - 2 + lean * 0.45, 192 - h * 0.58, cx - 6, 172);
          c.stroke();
        }
        break;
      }

      case 'tile_net': {
        // Aged braided hemp rope climbing net with organic sag
        c.strokeStyle = '#110d10';
        c.lineWidth = 9;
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
        c.strokeStyle = '#a48a62';
        c.lineWidth = 4.2;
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
        for (let y = 24; y < 192; y += 48) {
          for (let x = 24; x < 192; x += 48) {
            c.fillStyle = '#c8ae82';
            c.beginPath();
            c.arc(x, y, 5.5, 0, Math.PI * 2);
            c.fill();
            c.strokeStyle = '#140f10';
            c.lineWidth = 2.2;
            c.stroke();
          }
        }
        break;
      }

      case 'tile_breakable': {
        this.paintTile(c, 'tile_solid_1');
        // Deep smoldering fractures pulsing with warm ember light
        const cracks = [
          [24, 14, 76, 68, 60, 126, 118, 178],
          [160, 24, 108, 84, 152, 148],
          [76, 68, 128, 58],
        ];
        c.strokeStyle = 'rgba(12, 6, 8, 0.9)';
        c.lineWidth = 14;
        for (const pts of cracks) {
          c.beginPath();
          c.moveTo(pts[0], pts[1]);
          for (let i = 2; i < pts.length; i += 2) c.lineTo(pts[i], pts[i + 1]);
          c.stroke();
        }
        c.strokeStyle = '#f27829';
        c.lineWidth = 7;
        for (const pts of cracks) {
          c.beginPath();
          c.moveTo(pts[0], pts[1]);
          for (let i = 2; i < pts.length; i += 2) c.lineTo(pts[i], pts[i + 1]);
          c.stroke();
        }
        c.strokeStyle = '#fff1b8';
        c.lineWidth = 2.5;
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
        g.addColorStop(0, 'rgba(138, 212, 222, 0.82)');
        g.addColorStop(0.14, 'rgba(42, 108, 128, 0.78)');
        g.addColorStop(0.65, 'rgba(18, 54, 72, 0.86)');
        g.addColorStop(1, 'rgba(9, 24, 36, 0.94)');
        c.fillStyle = g;
        c.fillRect(0, 0, 192, 192);
        // Moonlit surface crest & painterly ripple glints
        c.fillStyle = 'rgba(220, 248, 255, 0.55)';
        c.fillRect(0, 0, 192, 7);
        c.strokeStyle = 'rgba(210, 244, 252, 0.42)';
        c.lineWidth = 3.5;
        for (let r = 0; r < 4; r++) {
          const wy = 22 + r * 44;
          c.beginPath();
          c.moveTo(0, wy);
          c.bezierCurveTo(48, wy - 7, 144, wy + 7, 192, wy);
          c.stroke();
        }
        break;
      }

      case 'tile_wind_up': {
        const g = c.createLinearGradient(0, 192, 0, 0);
        g.addColorStop(0, 'rgba(154, 224, 228, 0.04)');
        g.addColorStop(0.5, 'rgba(182, 240, 238, 0.24)');
        g.addColorStop(1, 'rgba(214, 252, 248, 0.08)');
        c.fillStyle = g;
        c.fillRect(0, 0, 192, 192);
        c.strokeStyle = 'rgba(220, 252, 248, 0.62)';
        c.lineWidth = 3;
        for (const wx of [44, 98, 150]) {
          c.beginPath();
          c.moveTo(wx, 184);
          c.bezierCurveTo(wx - 20, 130, wx + 20, 68, wx, 14);
          c.stroke();
          c.beginPath();
          c.arc(wx + 8, 52, 9, 0, Math.PI * 1.35);
          c.stroke();
        }
        break;
      }

      case 'tile_crumble': {
        const g = c.createLinearGradient(0, 10, 0, 178);
        g.addColorStop(0, '#9c8f7d');
        g.addColorStop(0.5, '#6b6056');
        g.addColorStop(1, '#3d3632');
        c.fillStyle = g;
        c.beginPath();
        c.roundRect(6, 8, 180, 172, 10);
        c.fill();
        c.strokeStyle = '#120e14';
        c.lineWidth = 4.5;
        c.stroke();
        c.beginPath();
        c.moveTo(14, 62);
        c.lineTo(88, 92);
        c.lineTo(176, 56);
        c.moveTo(88, 92);
        c.lineTo(74, 176);
        c.moveTo(126, 76);
        c.lineTo(144, 172);
        c.stroke();
        c.fillStyle = 'rgba(242, 236, 224, 0.24)';
        c.fillRect(16, 14, 160, 10);
        break;
      }

      case 'tile_golden_gate': {
        c.fillStyle = '#191412';
        c.fillRect(10, 0, 172, 192);
        for (const gx of [34, 74, 118, 158]) {
          const g = c.createLinearGradient(gx - 8, 0, gx + 8, 0);
          g.addColorStop(0, '#805922');
          g.addColorStop(0.5, '#f6d88a');
          g.addColorStop(1, '#684414');
          c.fillStyle = g;
          c.fillRect(gx - 8, 0, 16, 192);
          c.strokeStyle = '#140e0a';
          c.lineWidth = 3;
          c.strokeRect(gx - 8, 0, 16, 192);
        }
        c.fillStyle = '#e8ba54';
        c.beginPath();
        c.arc(96, 96, 34, 0, Math.PI * 2);
        c.fill();
        c.strokeStyle = '#160e08';
        c.lineWidth = 4.5;
        c.stroke();
        c.fillStyle = '#fff5cc';
        c.beginPath();
        c.ellipse(96, 96, 10, 22, 0.35, 0, Math.PI * 2);
        c.fill();
        break;
      }

      case 'tile_secret_wall': {
        this.paintTile(c, 'tile_solid_2');
        c.strokeStyle = 'rgba(200, 234, 255, 0.42)';
        c.lineWidth = 2.8;
        c.beginPath();
        c.arc(96, 96, 34, 0, Math.PI * 2);
        c.moveTo(96, 54);
        c.lineTo(96, 138);
        c.moveTo(62, 96);
        c.lineTo(130, 96);
        c.stroke();
        break;
      }

      case 'tile_bounce_pad': {
        c.fillStyle = '#b4a38a';
        c.beginPath();
        c.roundRect(74, 104, 44, 86, 10);
        c.fill();
        c.strokeStyle = '#120e16';
        c.lineWidth = 4.5;
        c.stroke();
        const cap = c.createRadialGradient(96, 74, 8, 96, 90, 90);
        cap.addColorStop(0, '#fff2b6');
        cap.addColorStop(0.55, '#e89534');
        cap.addColorStop(1, '#7c3216');
        c.fillStyle = cap;
        c.beginPath();
        c.moveTo(14, 114);
        c.quadraticCurveTo(96, 12, 178, 114);
        c.quadraticCurveTo(96, 134, 14, 114);
        c.closePath();
        c.fill();
        c.stroke();
        c.fillStyle = '#fff8dc';
        for (const [dx, dy, r] of [[60, 84, 8], [96, 62, 10], [134, 86, 7]]) {
          c.beginPath();
          c.arc(dx, dy, r, 0, Math.PI * 2);
          c.fill();
        }
        break;
      }

      case 'tile_boss_gate': {
        c.fillStyle = 'rgba(14, 10, 18, 0.88)';
        c.fillRect(14, 0, 164, 192);
        for (const bx of [38, 78, 114, 154]) {
          const g = c.createLinearGradient(bx - 7, 0, bx + 7, 0);
          g.addColorStop(0, '#2e2936');
          g.addColorStop(0.5, '#6b6376');
          g.addColorStop(1, '#241f2a');
          c.fillStyle = g;
          c.fillRect(bx - 7, 0, 14, 192);
          c.strokeStyle = '#0e0912';
          c.lineWidth = 3;
          c.strokeRect(bx - 7, 0, 14, 192);
        }
        c.strokeStyle = '#b63948';
        c.lineWidth = 6.5;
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
  // SCULPTED AUTOTILE RIM CAPS & FOREGROUND FOLIAGE (s_tut_tiles / s_fggrass1)
  // ==========================================================================

  private paintTileRimTop(c: CanvasRenderingContext2D): void {
    // Sculpted overhanging moonlit carved stone lip with dark under-shadow (192x52)
    // Soft deep underside drop shadow
    const sh = c.createLinearGradient(0, 16, 0, 50);
    sh.addColorStop(0, 'rgba(4, 5, 10, 0.72)');
    sh.addColorStop(1, 'rgba(4, 5, 10, 0)');
    c.fillStyle = sh;
    c.fillRect(0, 18, 192, 32);

    // Chiseled irregular top stone coping stones
    const stones = [
      { x: 0, w: 62, h: 24 },
      { x: 60, w: 72, h: 26 },
      { x: 130, w: 62, h: 23 },
    ];
    for (const s of stones) {
      const g = c.createLinearGradient(0, 2, 0, s.h + 4);
      g.addColorStop(0, '#eef3ff');
      g.addColorStop(0.26, '#a4b0c6');
      g.addColorStop(0.75, '#4c5468');
      g.addColorStop(1, '#262b38');
      c.fillStyle = g;
      c.beginPath();
      c.roundRect(s.x, 3, s.w, s.h, [4, 4, 8, 8]);
      c.fill();
      c.strokeStyle = '#0a0b12';
      c.lineWidth = 2.6;
      c.stroke();
    }
    // Luminous moonlit specular top edge
    c.fillStyle = 'rgba(248, 252, 255, 0.62)';
    c.fillRect(2, 3, 188, 3.5);
  }

  private paintTileRimBot(c: CanvasRenderingContext2D): void {
    // Rugged carved cavern ceiling underside overhang (192x44)
    const g = c.createLinearGradient(0, 0, 0, 42);
    g.addColorStop(0, '#2a2e3a');
    g.addColorStop(0.55, '#191b26');
    g.addColorStop(1, '#090a10');
    c.fillStyle = g;
    c.beginPath();
    c.moveTo(0, 0);
    c.lineTo(192, 0);
    c.lineTo(192, 26);
    c.quadraticCurveTo(164, 38, 134, 24);
    c.quadraticCurveTo(96, 40, 58, 24);
    c.quadraticCurveTo(28, 36, 0, 26);
    c.closePath();
    c.fill();
    c.strokeStyle = '#06070c';
    c.lineWidth = 3;
    c.stroke();
  }

  private paintTileRimSide(c: CanvasRenderingContext2D, isLeft: boolean): void {
    // Sculpted vertical moonlit bevel wall edge (44x192)
    c.save();
    if (!isLeft) {
      c.translate(44, 0);
      c.scale(-1, 1);
    }
    const g = c.createLinearGradient(0, 0, 38, 0);
    g.addColorStop(0, 'rgba(220, 232, 252, 0.62)');
    g.addColorStop(0.24, 'rgba(130, 142, 166, 0.45)');
    g.addColorStop(0.68, 'rgba(22, 25, 36, 0.4)');
    g.addColorStop(1, 'rgba(6, 7, 12, 0)');
    c.fillStyle = g;
    c.fillRect(2, 0, 36, 192);

    c.strokeStyle = '#0a0b12';
    c.lineWidth = 3.5;
    c.beginPath();
    c.moveTo(2, 0);
    c.lineTo(2, 192);
    c.stroke();
    c.restore();
  }

  private paintFgGrass(c: CanvasRenderingContext2D, variant: number): void {
    // Painterly curved gothic grass tufts (192x160, inspired by s_fggrass1 & s_midgrass1!)
    const rand = makeSeededRand(512 + variant * 733);
    const bladeCount = variant === 0 ? 11 : 14;
    for (let i = 0; i < bladeCount; i++) {
      const bx = 24 + (i / (bladeCount - 1)) * 144 + (rand() - 0.5) * 14;
      const h = 48 + rand() * 98;
      const sway = (rand() - 0.45) * 68;
      const w = 4 + rand() * 5.5;
      const g = c.createLinearGradient(bx, 160, bx + sway, 160 - h);
      g.addColorStop(0, '#0d1514');
      g.addColorStop(0.55, '#3a5743');
      g.addColorStop(1, '#9cc486');
      c.fillStyle = g;
      c.beginPath();
      c.moveTo(bx - w, 160);
      c.quadraticCurveTo(bx + sway * 0.35 - w * 0.3, 160 - h * 0.55, bx + sway, 160 - h);
      c.quadraticCurveTo(bx + sway * 0.45 + w * 0.4, 160 - h * 0.5, bx + w, 160);
      c.closePath();
      c.fill();
    }
    if (variant === 1) {
      // Tiny luminous dewdrop night-buds among the blades
      c.fillStyle = 'rgba(232, 245, 212, 0.72)';
      for (const [fx, fy] of [[56, 98], [122, 84], [148, 114]]) {
        c.beginPath();
        c.arc(fx, fy, 3.2, 0, Math.PI * 2);
        c.fill();
      }
    }
  }

  private paintFgVine(c: CanvasRenderingContext2D): void {
    // Hanging gnarled mossy ceiling vines (160x224)
    const strands = [
      { x: 38, len: 184, amp: 14 },
      { x: 82, len: 212, amp: -16 },
      { x: 124, len: 152, amp: 12 },
    ];
    for (const s of strands) {
      c.strokeStyle = '#182420';
      c.lineWidth = 4.5;
      c.beginPath();
      c.moveTo(s.x, 0);
      c.bezierCurveTo(s.x + s.amp, s.len * 0.35, s.x - s.amp, s.len * 0.7, s.x + s.amp * 0.5, s.len);
      c.stroke();

      c.strokeStyle = 'rgba(136, 178, 134, 0.48)';
      c.lineWidth = 1.6;
      c.stroke();

      // Delicate drooping leaves along vine
      c.fillStyle = '#3f5e4a';
      for (let t = 0.2; t <= 0.88; t += 0.2) {
        const lx = s.x + Math.sin(t * 4) * s.amp * 0.5;
        const ly = s.len * t;
        const side = Math.round(t * 10) % 2 === 0 ? 1 : -1;
        c.beginPath();
        c.ellipse(lx + side * 9, ly, 9, 4.2, side * 0.55, 0, Math.PI * 2);
        c.fill();
      }
    }
  }

  private paintSmokeWisp(c: CanvasRenderingContext2D): void {
    // Painterly curling soft smoke puff (96x96)
    const g = c.createRadialGradient(48, 48, 4, 48, 48, 44);
    g.addColorStop(0, 'rgba(232, 236, 245, 0.55)');
    g.addColorStop(0.55, 'rgba(182, 192, 210, 0.22)');
    g.addColorStop(1, 'rgba(140, 150, 170, 0)');
    c.fillStyle = g;
    c.beginPath();
    c.arc(44, 52, 28, 0, Math.PI * 2);
    c.arc(58, 38, 22, 0, Math.PI * 2);
    c.fill();
  }

  // ==========================================================================
  // HERO ART: CINDER (Stitched Burlap Pointed Hood + Expressive Songbird Face!)
  // ==========================================================================

  private paintCinderHood(c: CanvasRenderingContext2D): void {
    // Iconic storybook silhouette inspired by s_player_sit2 (144x144, facing +X):
    // Expressive round black songbird head peeking out of a pointed stitched burlap hood!
    c.save();

    // Soft black shadow inside hood opening
    c.fillStyle = '#0e0d14';
    c.beginPath();
    c.arc(76, 82, 34, 0, Math.PI * 2);
    c.fill();

    // Cute fluffy black songbird face peeking forward
    const headG = c.createRadialGradient(78, 76, 4, 76, 82, 34);
    headG.addColorStop(0, '#323042');
    headG.addColorStop(0.65, '#171520');
    headG.addColorStop(1, '#09080f');
    c.fillStyle = headG;
    c.beginPath();
    c.arc(79, 83, 30, 0, Math.PI * 2);
    c.fill();

    // Tiny pointed beak peeking right
    c.fillStyle = '#e7bd72';
    c.strokeStyle = '#0c0910';
    c.lineWidth = 3.2;
    c.beginPath();
    c.moveTo(104, 79);
    c.quadraticCurveTo(124, 83, 118, 92);
    c.lineTo(102, 92);
    c.closePath();
    c.fill();
    c.stroke();

    // HUGE soulful storybook white eye + dark glossy pupil + bright highlight!
    c.fillStyle = '#faf5e8';
    c.strokeStyle = '#0a0910';
    c.lineWidth = 3;
    c.beginPath();
    c.ellipse(89, 77, 13.5, 14.5, -0.06, 0, Math.PI * 2);
    c.fill();
    c.stroke();

    c.fillStyle = '#0d0c14';
    c.beginPath();
    c.arc(92, 77, 7.6, 0, Math.PI * 2);
    c.fill();

    c.fillStyle = '#ffffff';
    c.beginPath();
    c.arc(95, 73, 3.1, 0, Math.PI * 2);
    c.fill();
    c.beginPath();
    c.arc(88, 81, 1.4, 0, Math.PI * 2);
    c.fill();

    // Stitched pointed patchwork burlap hood draping over head & bending backward!
    const hoodG = c.createLinearGradient(16, 16, 108, 128);
    hoodG.addColorStop(0, '#c8b288');
    hoodG.addColorStop(0.45, '#9d855e');
    hoodG.addColorStop(0.82, '#69563c');
    hoodG.addColorStop(1, '#3e3123');
    c.fillStyle = hoodG;
    c.strokeStyle = '#110d12';
    c.lineWidth = 4.2;

    c.beginPath();
    c.moveTo(14, 42); // floppy crooked pointed hood peak trailing left
    c.quadraticCurveTo(44, 14, 86, 36);
    c.quadraticCurveTo(116, 54, 116, 68); // hood brow visor shadowing eye
    c.quadraticCurveTo(96, 56, 74, 62);
    c.quadraticCurveTo(54, 70, 56, 100);
    c.quadraticCurveTo(72, 118, 98, 114);
    c.quadraticCurveTo(64, 132, 34, 114);
    c.quadraticCurveTo(22, 82, 14, 42);
    c.closePath();
    c.fill();
    c.stroke();

    // Woven burlap cross-hatch & stitched quilt seam details
    c.strokeStyle = 'rgba(30, 20, 14, 0.42)';
    c.lineWidth = 1.8;
    for (let i = 0; i < 6; i++) {
      c.beginPath();
      c.moveTo(30 + i * 10, 42 + i * 4);
      c.lineTo(44 + i * 7, 106);
      c.stroke();
    }
    // Hand-stitched X stitches along hood fold
    c.strokeStyle = '#efe2c4';
    c.lineWidth = 2.2;
    for (const [sx, sy] of [[42, 46], [56, 52], [44, 86], [56, 98]]) {
      c.beginPath();
      c.moveTo(sx - 4, sy - 3);
      c.lineTo(sx + 4, sy + 3);
      c.moveTo(sx + 4, sy - 3);
      c.lineTo(sx - 4, sy + 3);
      c.stroke();
    }

    // Little braided rope tie at chin/collar
    c.strokeStyle = '#4e3924';
    c.lineWidth = 5;
    c.beginPath();
    c.moveTo(46, 116);
    c.quadraticCurveTo(78, 126, 102, 114);
    c.stroke();
    c.strokeStyle = '#d4b47c';
    c.lineWidth = 2;
    c.setLineDash([5, 4]);
    c.stroke();
    c.setLineDash([]);

    c.restore();
  }

  private paintCinderPoncho(c: CanvasRenderingContext2D): void {
    // Tattered stitched patchwork burlap/linen poncho cloak over dark feathered tunic (144x160)
    // Dark inner feathered cloak underside
    c.fillStyle = '#181622';
    c.strokeStyle = '#09080e';
    c.lineWidth = 4;
    c.beginPath();
    c.moveTo(72, 18);
    c.quadraticCurveTo(118, 56, 122, 144);
    c.lineTo(96, 134);
    c.lineTo(74, 152);
    c.lineTo(50, 136);
    c.lineTo(22, 146);
    c.quadraticCurveTo(28, 56, 72, 18);
    c.closePath();
    c.fill();
    c.stroke();

    // Patched warm-ochre burlap outer poncho mantle with frayed triangular points
    const g = c.createLinearGradient(28, 16, 118, 132);
    g.addColorStop(0, '#c6ae82');
    g.addColorStop(0.5, '#967c56');
    g.addColorStop(1, '#58452e');
    c.fillStyle = g;
    c.beginPath();
    c.moveTo(72, 14);
    c.quadraticCurveTo(112, 42, 126, 118);
    c.lineTo(104, 108);
    c.lineTo(92, 128);
    c.lineTo(72, 112);
    c.lineTo(52, 128);
    c.lineTo(40, 108);
    c.lineTo(18, 118);
    c.quadraticCurveTo(32, 42, 72, 14);
    c.closePath();
    c.fill();
    c.stroke();

    // Subtle fabric folds & darker sewn patch
    c.fillStyle = 'rgba(66, 48, 34, 0.45)';
    c.beginPath();
    c.roundRect(74, 58, 28, 30, 3);
    c.fill();
    c.strokeStyle = 'rgba(238, 224, 194, 0.65)';
    c.lineWidth = 1.8;
    c.setLineDash([4, 4]);
    c.strokeRect(74, 58, 28, 30);
    c.setLineDash([]);

    // Draped fold creases
    c.strokeStyle = 'rgba(18, 12, 10, 0.42)';
    c.lineWidth = 2.4;
    c.beginPath();
    c.moveTo(58, 34);
    c.quadraticCurveTo(48, 72, 44, 106);
    c.moveTo(82, 34);
    c.quadraticCurveTo(92, 72, 98, 104);
    c.stroke();

    // Braided neck collar wrap
    c.fillStyle = '#7c5338';
    c.beginPath();
    c.ellipse(72, 24, 34, 12, 0, 0, Math.PI * 2);
    c.fill();
    c.strokeStyle = '#110c14';
    c.lineWidth = 3.5;
    c.stroke();
  }

  private paintCinderScarfTail(c: CanvasRenderingContext2D): void {
    // Fluttering frayed burlap ribbon trailing behind Cinder (128x80)
    const g = c.createLinearGradient(120, 40, 8, 40);
    g.addColorStop(0, '#a68b60');
    g.addColorStop(1, '#58452e');
    c.fillStyle = g;
    c.strokeStyle = '#100c12';
    c.lineWidth = 3.5;
    c.beginPath();
    c.moveTo(118, 28);
    c.quadraticCurveTo(64, 12, 10, 26);
    c.lineTo(24, 42);
    c.lineTo(8, 56);
    c.quadraticCurveTo(64, 48, 118, 50);
    c.closePath();
    c.fill();
    c.stroke();
  }

  // ==========================================================================
  // PROPS & PICKUPS (Witch-Cap Plum Save Tent, Wrought Lantern, Molotov, etc.)
  // ==========================================================================

  private paintSaveTent(c: CanvasRenderingContext2D): void {
    // Iconic crooked stitched dark plum-violet witch-hat sanctuary tent (320x224, s_savespot1!)
    // Ground contact shadow
    c.fillStyle = 'rgba(6, 5, 11, 0.68)';
    c.beginPath();
    c.ellipse(160, 208, 148, 15, 0, 0, Math.PI * 2);
    c.fill();

    // Guy-line timber stakes protruding left & right
    c.strokeStyle = '#3b2b22';
    c.lineWidth = 6;
    c.beginPath();
    c.moveTo(46, 148);
    c.lineTo(14, 124);
    c.moveTo(274, 148);
    c.lineTo(306, 124);
    c.stroke();

    // Lower draped plum-indigo awning wings
    const wingG = c.createLinearGradient(24, 126, 296, 208);
    wingG.addColorStop(0, '#5a4d78');
    wingG.addColorStop(0.35, '#2b243c');
    wingG.addColorStop(0.75, '#463a62');
    wingG.addColorStop(1, '#1c1729');
    c.fillStyle = wingG;
    c.strokeStyle = '#0c0912';
    c.lineWidth = 4.5;
    c.beginPath();
    c.moveTo(22, 134);
    c.quadraticCurveTo(88, 148, 160, 122);
    c.quadraticCurveTo(232, 148, 298, 134);
    c.quadraticCurveTo(286, 178, 304, 206);
    c.lineTo(16, 206);
    c.quadraticCurveTo(34, 178, 22, 134);
    c.closePath();
    c.fill();
    c.stroke();

    // Towering crooked stitched conical witch-hat roof spire
    const coneG = c.createLinearGradient(90, 14, 224, 152);
    coneG.addColorStop(0, '#7c65a6');
    coneG.addColorStop(0.35, '#463960');
    coneG.addColorStop(0.78, '#231d33');
    coneG.addColorStop(1, '#120f1c');
    c.fillStyle = coneG;
    c.beginPath();
    c.moveTo(166, 14);
    c.quadraticCurveTo(116, 62, 86, 132);
    c.quadraticCurveTo(160, 154, 234, 132);
    c.quadraticCurveTo(208, 62, 166, 14);
    c.closePath();
    c.fill();
    c.stroke();

    // Wide floppy stitched brim rim around cone base
    c.fillStyle = '#3a3052';
    c.beginPath();
    c.ellipse(160, 130, 88, 18, 0, 0, Math.PI * 2);
    c.fill();
    c.stroke();

    // Braided rope coils wrapped around the witch-cap spire!
    c.strokeStyle = '#6c533c';
    c.lineWidth = 6.5;
    for (const ry of [118, 126]) {
      c.beginPath();
      c.moveTo(96, ry);
      c.quadraticCurveTo(160, ry + 16, 224, ry);
      c.stroke();
    }
    c.strokeStyle = '#bca076';
    c.lineWidth = 2;
    c.setLineDash([6, 5]);
    c.beginPath();
    c.moveTo(96, 120);
    c.quadraticCurveTo(160, 136, 224, 120);
    c.stroke();
    c.setLineDash([]);

    // Sewn heart-patch on the cone spire
    c.fillStyle = 'rgba(130, 112, 162, 0.34)';
    c.fillRect(142, 62, 26, 24);
    c.strokeStyle = 'rgba(220, 206, 242, 0.55)';
    c.lineWidth = 1.6;
    c.setLineDash([3, 3]);
    c.strokeRect(142, 62, 26, 24);
    c.setLineDash([]);

    // Warm sanctuary hearth-glow arched doorway
    const doorG = c.createRadialGradient(160, 178, 4, 160, 182, 54);
    doorG.addColorStop(0, '#fff4bf');
    doorG.addColorStop(0.45, '#e89d42');
    doorG.addColorStop(0.8, '#583024');
    doorG.addColorStop(1, '#140e18');
    c.fillStyle = doorG;
    c.beginPath();
    c.moveTo(160, 136);
    c.quadraticCurveTo(130, 166, 122, 206);
    c.lineTo(198, 206);
    c.quadraticCurveTo(190, 166, 160, 136);
    c.closePath();
    c.fill();
    c.strokeStyle = '#0e0a14';
    c.lineWidth = 4;
    c.stroke();

    // Draped tent tie-ropes down front
    c.strokeStyle = '#7e6348';
    c.lineWidth = 3;
    c.beginPath();
    c.moveTo(126, 144);
    c.lineTo(74, 204);
    c.moveTo(194, 144);
    c.lineTo(246, 204);
    c.stroke();
  }

  private paintCampfire(c: CanvasRenderingContext2D): void {
    c.fillStyle = 'rgba(8, 6, 12, 0.6)';
    c.beginPath();
    c.ellipse(64, 108, 46, 11, 0, 0, Math.PI * 2);
    c.fill();

    // Charred firewood logs
    c.fillStyle = '#472d1f';
    c.strokeStyle = '#0e0910';
    c.lineWidth = 3.5;
    c.save();
    c.translate(64, 96);
    c.rotate(-0.28);
    c.beginPath();
    c.roundRect(-34, -7, 68, 14, 4);
    c.fill();
    c.stroke();
    c.rotate(0.56);
    c.beginPath();
    c.roundRect(-34, -7, 68, 14, 4);
    c.fill();
    c.stroke();
    c.restore();

    // Stone ring around hearth
    for (const [sx, sy, r] of [[32, 104, 12], [54, 112, 11], [76, 111, 12], [96, 102, 11]]) {
      const sg = c.createRadialGradient(sx - 3, sy - 3, 1, sx, sy, r);
      sg.addColorStop(0, '#85808e');
      sg.addColorStop(1, '#36323e');
      c.fillStyle = sg;
      c.beginPath();
      c.arc(sx, sy, r, 0, Math.PI * 2);
      c.fill();
      c.stroke();
    }

    // Glowing ember bed
    const g = c.createRadialGradient(64, 88, 3, 64, 88, 34);
    g.addColorStop(0, '#fff7c4');
    g.addColorStop(0.5, '#f48628');
    g.addColorStop(1, 'rgba(200, 50, 18, 0)');
    c.fillStyle = g;
    c.beginPath();
    c.arc(64, 88, 34, 0, Math.PI * 2);
    c.fill();
  }

  private paintLantern(c: CanvasRenderingContext2D): void {
    // Weathered gothic wrought-iron glass lantern (96x144, inspired by page_21/22!)
    c.strokeStyle = '#0e0b14';
    c.lineWidth = 4.2;

    // Suspension loop
    c.beginPath();
    c.arc(48, 22, 9, Math.PI * 0.85, Math.PI * 2.15);
    c.stroke();

    // Tarnished verdigris-iron bell cap
    const capG = c.createLinearGradient(22, 30, 74, 56);
    capG.addColorStop(0, '#6a7478');
    capG.addColorStop(0.5, '#3b434a');
    capG.addColorStop(1, '#1d2228');
    c.fillStyle = capG;
    c.beginPath();
    c.moveTo(20, 56);
    c.quadraticCurveTo(48, 24, 76, 56);
    c.closePath();
    c.fill();
    c.stroke();

    // Frosted glass bulb with glowing wax candle core
    const glassG = c.createRadialGradient(48, 86, 4, 48, 88, 32);
    glassG.addColorStop(0, '#fffce0');
    glassG.addColorStop(0.45, '#f6b44a');
    glassG.addColorStop(0.82, '#8c4b22');
    glassG.addColorStop(1, 'rgba(38, 48, 56, 0.85)');
    c.fillStyle = glassG;
    c.beginPath();
    c.roundRect(24, 56, 48, 60, 12);
    c.fill();
    c.stroke();

    // Wax candle stub inside lantern
    c.fillStyle = '#ece2c8';
    c.fillRect(42, 94, 12, 20);
    c.fillStyle = '#fff9d2';
    c.beginPath();
    c.ellipse(48, 84, 6, 11, 0, 0, Math.PI * 2);
    c.fill();

    // Curved wrought-iron protective ribs
    c.strokeStyle = '#1b1f26';
    c.lineWidth = 3;
    c.beginPath();
    c.moveTo(34, 56);
    c.quadraticCurveTo(28, 86, 34, 116);
    c.moveTo(62, 56);
    c.quadraticCurveTo(68, 86, 62, 116);
    c.stroke();

    // Stepped iron base pedestal
    c.fillStyle = '#2d333a';
    c.strokeStyle = '#0e0b14';
    c.lineWidth = 3.8;
    c.beginPath();
    c.roundRect(18, 114, 60, 14, 3);
    c.fill();
    c.stroke();
    c.fillRect(24, 128, 48, 10);
    c.strokeRect(24, 128, 48, 10);
  }

  private paintSignpost(c: CanvasRenderingContext2D): void {
    // Gnarled crooked weathered wood signpost (112x144)
    c.fillStyle = '#4e3929';
    c.strokeStyle = '#100c12';
    c.lineWidth = 4;
    c.beginPath();
    c.moveTo(50, 22);
    c.quadraticCurveTo(54, 82, 46, 140);
    c.lineTo(64, 140);
    c.quadraticCurveTo(68, 82, 64, 22);
    c.closePath();
    c.fill();
    c.stroke();

    const plank = c.createLinearGradient(14, 36, 100, 76);
    plank.addColorStop(0, '#8d6e4e');
    plank.addColorStop(0.55, '#654b35');
    plank.addColorStop(1, '#3d2c1f');
    c.fillStyle = plank;
    c.beginPath();
    c.moveTo(12, 42);
    c.lineTo(94, 34);
    c.lineTo(106, 54);
    c.lineTo(92, 74);
    c.lineTo(14, 70);
    c.closePath();
    c.fill();
    c.stroke();

    // Etched runes / ink script
    c.strokeStyle = 'rgba(22, 14, 10, 0.72)';
    c.lineWidth = 2.6;
    c.beginPath();
    c.moveTo(26, 50);
    c.lineTo(78, 47);
    c.moveTo(26, 60);
    c.lineTo(66, 59);
    c.stroke();
  }

  private paintPostbox(c: CanvasRenderingContext2D): void {
    // Crooked iron woodland postbox (128x192, inspired by s_postbox!)
    c.strokeStyle = '#100c12';
    c.lineWidth = 4;
    c.fillStyle = '#48382c';
    c.beginPath();
    c.moveTo(56, 96);
    c.quadraticCurveTo(48, 140, 56, 186);
    c.lineTo(74, 186);
    c.quadraticCurveTo(68, 140, 74, 96);
    c.closePath();
    c.fill();
    c.stroke();

    const boxG = c.createLinearGradient(22, 42, 108, 100);
    boxG.addColorStop(0, '#6a5b58');
    boxG.addColorStop(0.6, '#3d3334');
    boxG.addColorStop(1, '#1e191c');
    c.fillStyle = boxG;
    c.beginPath();
    c.roundRect(22, 44, 84, 54, [26, 12, 6, 6]);
    c.fill();
    c.stroke();

    // Crimson mail flag
    c.fillStyle = '#b63c3e';
    c.fillRect(72, 22, 10, 34);
    c.fillRect(82, 22, 18, 14);
    c.strokeRect(72, 22, 10, 34);
    c.strokeRect(82, 22, 18, 14);
  }

  private paintSwitch(c: CanvasRenderingContext2D): void {
    c.fillStyle = '#3f3b4a';
    c.strokeStyle = '#100c16';
    c.lineWidth = 4;
    c.beginPath();
    c.roundRect(22, 86, 68, 36, 6);
    c.fill();
    c.stroke();
    c.strokeStyle = '#bda578';
    c.lineWidth = 7;
    c.beginPath();
    c.moveTo(56, 92);
    c.lineTo(82, 32);
    c.stroke();
    c.fillStyle = '#f2a644';
    c.beginPath();
    c.arc(84, 28, 11, 0, Math.PI * 2);
    c.fill();
    c.strokeStyle = '#100c16';
    c.lineWidth = 3.5;
    c.stroke();
  }

  private paintElevator(c: CanvasRenderingContext2D): void {
    c.strokeStyle = '#120d18';
    c.lineWidth = 4.5;
    c.fillStyle = '#342f3e';
    c.fillRect(8, 152, 192, 32);
    c.strokeRect(8, 152, 192, 32);
    c.fillStyle = '#9c7b48';
    c.fillRect(16, 16, 176, 18);
    c.strokeRect(16, 16, 176, 18);
    for (const x of [24, 184]) {
      c.fillStyle = '#524b5e';
      c.fillRect(x - 6, 34, 12, 118);
      c.strokeRect(x - 6, 34, 12, 118);
    }
    c.strokeStyle = '#d4af68';
    c.lineWidth = 3.5;
    c.beginPath();
    c.arc(104, 102, 54, Math.PI, 0);
    c.stroke();
  }

  private paintWaterVessel(c: CanvasRenderingContext2D): void {
    const wood = c.createLinearGradient(0, 48, 0, 116);
    wood.addColorStop(0, '#8c623d');
    wood.addColorStop(1, '#3b2214');
    c.fillStyle = wood;
    c.strokeStyle = '#100b12';
    c.lineWidth = 4.5;
    c.beginPath();
    c.moveTo(12, 62);
    c.quadraticCurveTo(112, 74, 212, 54);
    c.quadraticCurveTo(186, 114, 112, 116);
    c.quadraticCurveTo(38, 114, 12, 62);
    c.closePath();
    c.fill();
    c.stroke();
    c.fillStyle = '#ffe48e';
    c.beginPath();
    c.arc(204, 42, 11, 0, Math.PI * 2);
    c.fill();
    c.stroke();
  }

  private paintBubble(c: CanvasRenderingContext2D): void {
    const g = c.createRadialGradient(46, 42, 6, 64, 64, 54);
    g.addColorStop(0, 'rgba(255, 255, 255, 0.68)');
    g.addColorStop(0.55, 'rgba(140, 224, 240, 0.28)');
    g.addColorStop(0.86, 'rgba(186, 162, 245, 0.48)');
    g.addColorStop(1, 'rgba(255, 255, 255, 0.85)');
    c.fillStyle = g;
    c.beginPath();
    c.arc(64, 64, 52, 0, Math.PI * 2);
    c.fill();
    c.strokeStyle = 'rgba(232, 250, 255, 0.88)';
    c.lineWidth = 3;
    c.stroke();
    c.fillStyle = 'rgba(255,255,255,0.85)';
    c.beginPath();
    c.ellipse(44, 42, 13, 7, -0.6, 0, Math.PI * 2);
    c.fill();
  }

  private paintPedestal(c: CanvasRenderingContext2D): void {
    const g = c.createLinearGradient(20, 28, 108, 122);
    g.addColorStop(0, '#888694');
    g.addColorStop(0.55, '#525260');
    g.addColorStop(1, '#2a2a36');
    c.fillStyle = g;
    c.strokeStyle = '#0e0c14';
    c.lineWidth = 4;
    c.beginPath();
    c.roundRect(18, 96, 92, 26, 4);
    c.fill();
    c.stroke();
    c.fillRect(36, 46, 56, 50);
    c.strokeRect(36, 46, 56, 50);
    c.beginPath();
    c.roundRect(16, 28, 96, 20, 4);
    c.fill();
    c.stroke();
    // Carved gothic relief groove
    c.strokeStyle = 'rgba(218, 228, 242, 0.28)';
    c.lineWidth = 2;
    c.strokeRect(44, 54, 40, 34);
  }

  private paintTotem(c: CanvasRenderingContext2D): void {
    const g = c.createLinearGradient(28, 16, 100, 180);
    g.addColorStop(0, '#5a566a');
    g.addColorStop(0.6, '#302c3d');
    g.addColorStop(1, '#181522');
    c.fillStyle = g;
    c.strokeStyle = '#0c0a12';
    c.lineWidth = 4.5;
    c.beginPath();
    c.moveTo(64, 14);
    c.lineTo(98, 56);
    c.lineTo(88, 180);
    c.lineTo(40, 180);
    c.lineTo(30, 56);
    c.closePath();
    c.fill();
    c.stroke();
    c.fillStyle = '#f5b048';
    c.beginPath();
    c.arc(64, 72, 13, 0, Math.PI * 2);
    c.fill();
    c.stroke();
  }

  private paintPickup(c: CanvasRenderingContext2D, key: AtlasRegionKey): void {
    c.strokeStyle = '#110d16';
    c.lineWidth = 3.5;
    switch (key) {
      case 'pickup_feather': {
        const g = c.createLinearGradient(16, 84, 80, 12);
        g.addColorStop(0, '#b5741a');
        g.addColorStop(0.5, '#ffe074');
        g.addColorStop(1, '#fffbe0');
        c.fillStyle = g;
        c.beginPath();
        c.moveTo(16, 82);
        c.quadraticCurveTo(22, 24, 78, 12);
        c.quadraticCurveTo(72, 68, 16, 82);
        c.closePath();
        c.fill();
        c.stroke();
        c.strokeStyle = '#fff8dc';
        c.lineWidth = 2.4;
        c.beginPath();
        c.moveTo(14, 84);
        c.quadraticCurveTo(46, 48, 76, 16);
        c.stroke();
        break;
      }
      case 'pickup_spirit': {
        const g = c.createRadialGradient(48, 42, 5, 48, 48, 36);
        g.addColorStop(0, '#ffffff');
        g.addColorStop(0.52, '#b2f0ff');
        g.addColorStop(1, 'rgba(92, 178, 255, 0.2)');
        c.fillStyle = g;
        c.beginPath();
        c.moveTo(48, 14);
        c.quadraticCurveTo(78, 22, 72, 58);
        c.quadraticCurveTo(64, 84, 48, 76);
        c.quadraticCurveTo(32, 84, 24, 58);
        c.quadraticCurveTo(18, 22, 48, 14);
        c.closePath();
        c.fill();
        c.stroke();
        c.fillStyle = '#11101d';
        c.beginPath();
        c.arc(39, 42, 4.5, 0, Math.PI * 2);
        c.arc(57, 42, 4.5, 0, Math.PI * 2);
        c.fill();
        break;
      }
      case 'pickup_spark': {
        const g = c.createLinearGradient(24, 14, 72, 82);
        g.addColorStop(0, '#fff7cc');
        g.addColorStop(0.5, '#f6b848');
        g.addColorStop(1, '#a6531c');
        c.fillStyle = g;
        c.beginPath();
        c.moveTo(48, 10);
        c.lineTo(74, 48);
        c.lineTo(48, 86);
        c.lineTo(22, 48);
        c.closePath();
        c.fill();
        c.stroke();
        c.fillStyle = '#fff9df';
        c.beginPath();
        c.moveTo(48, 24);
        c.lineTo(59, 48);
        c.lineTo(48, 66);
        c.lineTo(37, 48);
        c.closePath();
        c.fill();
        break;
      }
      case 'pickup_vial': {
        // Faceted golden diamond crystal vial (matching s_heal_ui1!)
        const g = c.createLinearGradient(26, 12, 70, 84);
        g.addColorStop(0, '#fffbe0');
        g.addColorStop(0.5, '#f2be5a');
        g.addColorStop(1, '#9c5a1c');
        c.fillStyle = g;
        c.beginPath();
        c.moveTo(48, 10);
        c.lineTo(76, 48);
        c.lineTo(48, 86);
        c.lineTo(20, 48);
        c.closePath();
        c.fill();
        c.strokeStyle = '#c89b56';
        c.lineWidth = 4;
        c.stroke();
        c.fillStyle = 'rgba(255, 255, 242, 0.72)';
        c.beginPath();
        c.moveTo(48, 22);
        c.lineTo(62, 48);
        c.lineTo(48, 72);
        c.lineTo(34, 48);
        c.closePath();
        c.fill();
        break;
      }
      case 'pickup_vessel': {
        // Glass molotov flask with rag wick & cool-luminous shimmer (inspired by s_molotov!)
        const g = c.createRadialGradient(48, 62, 4, 48, 62, 28);
        g.addColorStop(0, '#c6f2ff');
        g.addColorStop(0.55, '#5b92ad');
        g.addColorStop(1, '#263f54');
        c.fillStyle = g;
        c.beginPath();
        c.roundRect(28, 36, 40, 48, 12);
        c.fill();
        c.stroke();
        c.fillStyle = '#9ac0d0';
        c.fillRect(40, 22, 16, 16);
        c.strokeRect(40, 22, 16, 16);
        // Cloth rag wick + spark
        c.fillStyle = '#e7ddc8';
        c.beginPath();
        c.moveTo(44, 24);
        c.lineTo(50, 10);
        c.lineTo(56, 24);
        c.closePath();
        c.fill();
        c.stroke();
        break;
      }
      case 'pickup_trinket': {
        c.fillStyle = '#cfa04c';
        c.beginPath();
        c.arc(48, 50, 26, 0, Math.PI * 2);
        c.fill();
        c.stroke();
        c.fillStyle = '#5ac2b8';
        c.beginPath();
        c.arc(48, 50, 13, 0, Math.PI * 2);
        c.fill();
        c.stroke();
        break;
      }
      case 'pickup_ability': {
        const g = c.createRadialGradient(48, 48, 5, 48, 48, 38);
        g.addColorStop(0, '#fffbe0');
        g.addColorStop(0.5, '#f2aa48');
        g.addColorStop(1, '#6c3474');
        c.fillStyle = g;
        c.beginPath();
        for (let i = 0; i < 8; i++) {
          const a = (i * Math.PI) / 4;
          const r = i % 2 === 0 ? 38 : 16;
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
        c.fillStyle = '#eac05a';
        c.beginPath();
        c.arc(32, 34, 15, 0, Math.PI * 2);
        c.fill();
        c.stroke();
        c.fillRect(42, 30, 38, 10);
        c.strokeRect(42, 30, 38, 10);
        c.fillRect(62, 40, 8, 16);
        c.fillRect(74, 40, 8, 12);
        break;
      }
      case 'pickup_page': {
        c.fillStyle = '#e7d9b9';
        c.beginPath();
        c.roundRect(22, 14, 52, 68, 4);
        c.fill();
        c.stroke();
        c.strokeStyle = '#604d36';
        c.lineWidth = 2.6;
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
  // ARTICULATED RIG PRIMITIVES (Hero, Matchstick, Slash, Bosses, NPCs, Enemies)
  // ==========================================================================

  private paintCloakBody(c: CanvasRenderingContext2D): void {
    const g = c.createLinearGradient(20, 12, 108, 152);
    g.addColorStop(0, '#5a506d');
    g.addColorStop(0.55, '#2d273b');
    g.addColorStop(1, '#14111d');
    c.fillStyle = g;
    c.beginPath();
    c.moveTo(64, 14);
    c.quadraticCurveTo(106, 48, 114, 144);
    c.quadraticCurveTo(86, 134, 64, 148);
    c.quadraticCurveTo(40, 134, 14, 144);
    c.quadraticCurveTo(24, 48, 64, 14);
    c.closePath();
    c.fill();
    c.strokeStyle = '#0c0912';
    c.lineWidth = 4.5;
    c.stroke();
    c.strokeStyle = 'rgba(220, 212, 238, 0.18)';
    c.lineWidth = 2.6;
    c.beginPath();
    c.moveTo(54, 44);
    c.quadraticCurveTo(46, 94, 40, 132);
    c.moveTo(76, 44);
    c.quadraticCurveTo(84, 94, 92, 132);
    c.stroke();
  }

  private paintBirdHead(c: CanvasRenderingContext2D): void {
    // Expressive dark songbird head (also used by Mother Finch)
    const g = c.createRadialGradient(48, 48, 6, 52, 54, 42);
    g.addColorStop(0, '#3e384e');
    g.addColorStop(0.7, '#1d1a29');
    g.addColorStop(1, '#0d0b14');
    c.fillStyle = g;
    c.strokeStyle = '#09070f';
    c.lineWidth = 4.5;
    c.beginPath();
    c.arc(52, 56, 35, 0, Math.PI * 2);
    c.fill();
    c.stroke();
    // Little crown feather tuft
    c.beginPath();
    c.moveTo(42, 22);
    c.quadraticCurveTo(26, 6, 18, 22);
    c.quadraticCurveTo(34, 24, 34, 30);
    c.fill();
    c.stroke();
    // Curved golden beak
    c.fillStyle = '#e7bd6d';
    c.beginPath();
    c.moveTo(82, 47);
    c.quadraticCurveTo(106, 54, 98, 66);
    c.lineTo(80, 66);
    c.closePath();
    c.fill();
    c.stroke();
    // Big bright expressive storybook eye
    c.fillStyle = '#faf5e4';
    c.beginPath();
    c.arc(65, 49, 12.5, 0, Math.PI * 2);
    c.fill();
    c.strokeStyle = '#0c0912';
    c.lineWidth = 2.8;
    c.stroke();
    c.fillStyle = '#110d1a';
    c.beginPath();
    c.arc(68, 49, 6.2, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = '#ffffff';
    c.beginPath();
    c.arc(70, 46, 2.5, 0, Math.PI * 2);
    c.fill();
  }

  private paintWingFeather(c: CanvasRenderingContext2D): void {
    const g = c.createLinearGradient(14, 24, 114, 72);
    g.addColorStop(0, '#4a435c');
    g.addColorStop(1, '#1d1929');
    c.fillStyle = g;
    c.strokeStyle = '#0c0912';
    c.lineWidth = 4;
    c.beginPath();
    c.moveTo(14, 44);
    c.quadraticCurveTo(56, 10, 114, 22);
    c.quadraticCurveTo(96, 50, 110, 56);
    c.quadraticCurveTo(72, 78, 16, 62);
    c.closePath();
    c.fill();
    c.stroke();
    c.strokeStyle = 'rgba(235, 224, 204, 0.24)';
    c.lineWidth = 2.2;
    c.beginPath();
    c.moveTo(28, 44);
    c.lineTo(96, 32);
    c.moveTo(28, 52);
    c.lineTo(88, 52);
    c.stroke();
  }

  private paintLimbSeg(c: CanvasRenderingContext2D): void {
    c.fillStyle = '#c8bfb2';
    c.strokeStyle = '#0e0a14';
    c.lineWidth = 4.5;
    c.beginPath();
    c.roundRect(18, 10, 28, 108, 14);
    c.fill();
    c.stroke();
  }

  private paintMatchstickShaft(c: CanvasRenderingContext2D): void {
    // Authentic rough-hewn charred wooden matchstick (inspired by s_bird_match & s_match_ui!)
    const wood = c.createLinearGradient(8, 14, 152, 34);
    wood.addColorStop(0, '#d8b482');
    wood.addColorStop(0.58, '#a67b4d');
    wood.addColorStop(0.86, '#463222');
    wood.addColorStop(1, '#1b1310');
    c.fillStyle = wood;
    c.strokeStyle = '#120c0c';
    c.lineWidth = 3.5;
    c.beginPath();
    c.moveTo(8, 19);
    c.lineTo(154, 16);
    c.lineTo(154, 32);
    c.lineTo(8, 29);
    c.closePath();
    c.fill();
    c.stroke();

    // Subtle timber wood grain cracks
    c.strokeStyle = 'rgba(28, 16, 10, 0.45)';
    c.lineWidth = 1.6;
    c.beginPath();
    c.moveTo(22, 23);
    c.lineTo(126, 22);
    c.moveTo(46, 27);
    c.lineTo(106, 26);
    c.stroke();

    // Charred sulfur matchhead with warm glowing ember base
    const tip = c.createRadialGradient(162, 23, 2, 164, 24, 20);
    tip.addColorStop(0, '#ff8e48');
    tip.addColorStop(0.45, '#8c281c');
    tip.addColorStop(0.85, '#2b1818');
    tip.addColorStop(1, '#120b0d');
    c.fillStyle = tip;
    c.beginPath();
    c.ellipse(164, 24, 19, 13, 0, 0, Math.PI * 2);
    c.fill();
    c.stroke();
  }

  private paintFlamePlume(c: CanvasRenderingContext2D): void {
    // Painterly organic multi-tongue flame (white-neutral so caller tints smoothly)
    // Soft translucent halo
    const aura = c.createRadialGradient(64, 96, 8, 64, 92, 60);
    aura.addColorStop(0, 'rgba(255, 255, 255, 0.92)');
    aura.addColorStop(0.45, 'rgba(255, 240, 210, 0.55)');
    aura.addColorStop(1, 'rgba(255, 210, 150, 0)');
    c.fillStyle = aura;
    c.fillRect(4, 14, 120, 140);

    // Tapered organic main flame silhouette with curling side wisp
    const main = c.createLinearGradient(64, 10, 64, 146);
    main.addColorStop(0, 'rgba(255, 255, 255, 0.85)');
    main.addColorStop(0.42, 'rgba(255, 252, 240, 0.96)');
    main.addColorStop(1, 'rgba(255, 245, 225, 0.92)');
    c.fillStyle = main;
    c.beginPath();
    c.moveTo(64, 12);
    c.bezierCurveTo(78, 42, 104, 72, 94, 114);
    c.bezierCurveTo(88, 138, 72, 146, 64, 146);
    c.bezierCurveTo(54, 146, 36, 136, 34, 110);
    c.bezierCurveTo(28, 74, 52, 48, 64, 12);
    c.closePath();
    c.fill();

    // Inner bright core
    c.fillStyle = '#ffffff';
    c.beginPath();
    c.moveTo(64, 54);
    c.bezierCurveTo(80, 86, 80, 118, 64, 134);
    c.bezierCurveTo(48, 118, 48, 86, 64, 54);
    c.closePath();
    c.fill();
  }

  private paintSlashArc(c: CanvasRenderingContext2D): void {
    const g = c.createLinearGradient(44, 20, 198, 204);
    g.addColorStop(0, 'rgba(255, 248, 225, 0.08)');
    g.addColorStop(0.45, 'rgba(255, 246, 218, 0.98)');
    g.addColorStop(1, 'rgba(255, 196, 120, 0.16)');
    c.fillStyle = g;
    c.beginPath();
    c.arc(88, 112, 98, -Math.PI * 0.45, Math.PI * 0.45, false);
    c.arc(54, 112, 86, Math.PI * 0.42, -Math.PI * 0.42, true);
    c.closePath();
    c.fill();
    c.strokeStyle = 'rgba(24, 14, 18, 0.72)';
    c.lineWidth = 3.2;
    c.stroke();
  }

  private paintEnemyCrawler(c: CanvasRenderingContext2D): void {
    // Painterly gothic thorny carapace crawler (144x112)
    const g = c.createRadialGradient(64, 48, 8, 72, 58, 56);
    g.addColorStop(0, '#c6c0b8');
    g.addColorStop(0.55, '#68626e');
    g.addColorStop(1, '#221e2a');
    c.fillStyle = g;
    c.strokeStyle = '#0c0912';
    c.lineWidth = 4;
    c.beginPath();
    c.ellipse(72, 64, 52, 34, 0, Math.PI, Math.PI * 2);
    c.lineTo(124, 78);
    c.quadraticCurveTo(72, 92, 20, 78);
    c.closePath();
    c.fill();
    c.stroke();
    // Segmented shell plates + dorsal thorns
    c.strokeStyle = 'rgba(12, 10, 18, 0.65)';
    c.lineWidth = 3;
    for (const sx of [50, 74, 96]) {
      c.beginPath();
      c.moveTo(sx, 32);
      c.quadraticCurveTo(sx - 6, 58, sx, 84);
      c.stroke();
    }
    // Glowing pale bug eyes
    c.fillStyle = '#fff5d2';
    c.beginPath();
    c.arc(106, 60, 7.5, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = '#140f18';
    c.beginPath();
    c.arc(108, 60, 3.4, 0, Math.PI * 2);
    c.fill();
  }

  private paintEnemyFlier(c: CanvasRenderingContext2D): void {
    // Painterly pale-masked gothic moth/owl body (160x128)
    const g = c.createRadialGradient(80, 56, 8, 80, 66, 48);
    g.addColorStop(0, '#e8e2d8');
    g.addColorStop(0.6, '#787284');
    g.addColorStop(1, '#242030');
    c.fillStyle = g;
    c.strokeStyle = '#0d0a14';
    c.lineWidth = 4;
    c.beginPath();
    c.ellipse(80, 68, 36, 44, 0, 0, Math.PI * 2);
    c.fill();
    c.stroke();
    // Eerie bone-mask face plate
    c.fillStyle = '#efe7d6';
    c.beginPath();
    c.ellipse(80, 54, 24, 20, 0, 0, Math.PI * 2);
    c.fill();
    c.stroke();
    c.fillStyle = '#110d18';
    c.beginPath();
    c.arc(71, 53, 5.5, 0, Math.PI * 2);
    c.arc(89, 53, 5.5, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = '#ffdf78';
    c.beginPath();
    c.arc(71, 53, 2.2, 0, Math.PI * 2);
    c.arc(89, 53, 2.2, 0, Math.PI * 2);
    c.fill();
  }

  private paintEnemySentinel(c: CanvasRenderingContext2D): void {
    // Tall shrouded gothic porcelain/crypt sentinel (144x192)
    const g = c.createLinearGradient(28, 22, 116, 182);
    g.addColorStop(0, '#787286');
    g.addColorStop(0.5, '#3b3648');
    g.addColorStop(1, '#161320');
    c.fillStyle = g;
    c.strokeStyle = '#0c0912';
    c.lineWidth = 4.2;
    c.beginPath();
    c.moveTo(72, 16);
    c.quadraticCurveTo(116, 52, 122, 178);
    c.lineTo(94, 166);
    c.lineTo(72, 184);
    c.lineTo(50, 166);
    c.lineTo(22, 178);
    c.quadraticCurveTo(28, 52, 72, 16);
    c.closePath();
    c.fill();
    c.stroke();
    // Pale hollow porcelain mask
    c.fillStyle = '#ece3d2';
    c.beginPath();
    c.ellipse(72, 54, 22, 26, 0, 0, Math.PI * 2);
    c.fill();
    c.stroke();
    c.fillStyle = '#110d18';
    c.beginPath();
    c.ellipse(64, 52, 5, 6.5, 0, 0, Math.PI * 2);
    c.ellipse(80, 52, 5, 6.5, 0, 0, Math.PI * 2);
    c.fill();
  }

  // ==========================================================================
  // PARALLAX & ATMOSPHERIC ARCHITECTURAL ASSETS (NO CARTOON TRIANGLES!)
  // ==========================================================================

  private paintParallaxLightshaft(c: CanvasRenderingContext2D): void {
    // Soft diagonal volumetric moonlight / cavern-well beam (256x512, s_menu_well / s_cavebg!)
    const g = c.createLinearGradient(40, 0, 216, 512);
    g.addColorStop(0, 'rgba(210, 248, 255, 0.52)');
    g.addColorStop(0.45, 'rgba(154, 226, 236, 0.26)');
    g.addColorStop(0.85, 'rgba(116, 194, 210, 0.08)');
    g.addColorStop(1, 'rgba(90, 164, 186, 0)');
    c.fillStyle = g;
    c.beginPath();
    c.moveTo(56, 0);
    c.lineTo(154, 0);
    c.lineTo(246, 512);
    c.lineTo(10, 512);
    c.closePath();
    c.fill();

    // Soft edge feathering horizontally
    const mask = c.createLinearGradient(0, 0, 256, 0);
    mask.addColorStop(0, 'rgba(255,255,255,0)');
    mask.addColorStop(0.24, 'rgba(255,255,255,1)');
    mask.addColorStop(0.76, 'rgba(255,255,255,1)');
    mask.addColorStop(1, 'rgba(255,255,255,0)');
    c.globalCompositeOperation = 'destination-in';
    c.fillStyle = mask;
    c.fillRect(0, 0, 256, 512);
    c.globalCompositeOperation = 'source-over';
  }

  private paintParallaxPine(c: CanvasRenderingContext2D): void {
    // Organic windswept dark fairy-tale evergreen pine silhouette (224x512, inspired by s_bg_tree4)
    const rand = makeSeededRand(881);
    const trunkGrad = c.createLinearGradient(0, 20, 0, 512);
    trunkGrad.addColorStop(0, 'rgba(240, 248, 248, 0.96)');
    trunkGrad.addColorStop(0.65, 'rgba(205, 218, 224, 0.92)');
    trunkGrad.addColorStop(1, 'rgba(130, 146, 158, 0.72)');
    c.fillStyle = trunkGrad;

    // Gently crooked gnarled trunk tapering into a crooked spire tip
    c.beginPath();
    c.moveTo(100, 512);
    c.quadraticCurveTo(106, 320, 111, 140);
    c.quadraticCurveTo(114, 72, 118, 16);
    c.quadraticCurveTo(120, 76, 121, 152);
    c.quadraticCurveTo(122, 324, 130, 512);
    c.closePath();
    c.fill();

    // Asymmetrical ragged drooping evergreen boughs with sub-needles (non-geometric!)
    for (let tier = 0; tier < 19; tier++) {
      const t = tier / 18;
      const ty = 26 + t * 408;
      const swayX = Math.sin(t * 4.2) * 6;
      const cx = 114 + swayX;
      const baseSpread = 12 + Math.pow(t, 0.88) * 98;

      for (const side of [-1, 1] as const) {
        const len = baseSpread * (0.72 + rand() * 0.46);
        const droop = 14 + t * 28 + rand() * 14;
        const thick = 8 + t * 14 + rand() * 6;
        const tipX = cx + side * len;
        const tipY = ty + droop + (rand() - 0.35) * 14;

        c.beginPath();
        c.moveTo(cx, ty - thick * 0.6);
        c.bezierCurveTo(
          cx + side * len * 0.38,
          ty + droop * 0.12 - thick * 0.2,
          cx + side * len * 0.78,
          ty + droop * 0.65,
          tipX,
          tipY,
        );
        // Ragged jagged underside needle notches
        const notches = 3 + Math.floor(t * 3);
        for (let n = notches; n >= 1; n--) {
          const f = n / (notches + 1);
          const nx = cx + side * len * f;
          const ny = ty + droop * f + thick * (0.45 + rand() * 0.5);
          const inX = cx + side * len * Math.max(0.05, f - 0.14);
          const inY = ty + droop * Math.max(0, f - 0.08) + thick * 0.18;
          c.lineTo(nx, ny);
          c.lineTo(inX, inY);
        }
        c.lineTo(cx, ty + thick * 0.55);
        c.closePath();
        c.fill();
      }
    }
  }

  private paintParallaxTrunk(c: CanvasRenderingContext2D): void {
    // Tall furrowed ancient woodland tree trunk (192x512, s_bg_tree2!)
    const g = c.createLinearGradient(34, 0, 158, 0);
    g.addColorStop(0, 'rgba(180, 195, 200, 0.85)');
    g.addColorStop(0.35, 'rgba(255, 255, 255, 0.95)');
    g.addColorStop(0.85, 'rgba(160, 172, 180, 0.85)');
    g.addColorStop(1, 'rgba(110, 120, 130, 0.8)');
    c.fillStyle = g;
    c.beginPath();
    c.moveTo(32, 512);
    c.quadraticCurveTo(54, 340, 50, 0);
    c.lineTo(142, 0);
    c.quadraticCurveTo(138, 340, 162, 512);
    c.closePath();
    c.fill();

    // Bark furrow lines
    c.strokeStyle = 'rgba(0, 0, 0, 0.25)';
    c.lineWidth = 4;
    for (const bx of [68, 92, 118]) {
      c.beginPath();
      c.moveTo(bx, 0);
      c.bezierCurveTo(bx - 10, 170, bx + 12, 340, bx - 4, 512);
      c.stroke();
    }
  }

  private paintParallaxRuinArch(c: CanvasRenderingContext2D): void {
    // Weathered gothic stone vault archway (384x384, s_bg_catacombs1!)
    c.fillStyle = '#ffffff';
    // Left & right carved stone columns
    c.fillRect(28, 56, 72, 328);
    c.fillRect(284, 56, 72, 328);
    // Column plinths & capitals
    c.fillRect(14, 356, 100, 28);
    c.fillRect(270, 356, 100, 28);
    c.fillRect(18, 44, 92, 24);
    c.fillRect(274, 44, 92, 24);
    // Pointed gothic arch header
    c.beginPath();
    c.moveTo(18, 44);
    c.lineTo(366, 44);
    c.lineTo(366, 186);
    c.lineTo(284, 186);
    c.quadraticCurveTo(278, 92, 192, 74);
    c.quadraticCurveTo(106, 92, 100, 186);
    c.lineTo(18, 186);
    c.closePath();
    c.fill();

    // Soft carved shading lines
    c.strokeStyle = 'rgba(0, 0, 0, 0.24)';
    c.lineWidth = 4;
    for (let y = 96; y < 350; y += 52) {
      c.beginPath();
      c.moveTo(28, y);
      c.lineTo(100, y);
      c.moveTo(284, y);
      c.lineTo(356, y);
      c.stroke();
    }
  }

  private paintParallaxManorTower(c: CanvasRenderingContext2D): void {
    // Weathered gothic crooked stone watchtower & turret (320x512, s_castleinbg_bog1!)
    const g = c.createLinearGradient(54, 0, 266, 0);
    g.addColorStop(0, '#c8ced6');
    g.addColorStop(0.5, '#ffffff');
    g.addColorStop(1, '#98a0ac');
    c.fillStyle = g;

    // Tapered stone tower body
    c.beginPath();
    c.moveTo(64, 512);
    c.lineTo(84, 196);
    c.lineTo(236, 196);
    c.lineTo(256, 512);
    c.closePath();
    c.fill();

    // Crooked conical slate witch-spire roof
    c.beginPath();
    c.moveTo(52, 206);
    c.quadraticCurveTo(116, 106, 166, 14);
    c.quadraticCurveTo(208, 106, 268, 206);
    c.closePath();
    c.fill();

    // Narrow gothic slit window cutout
    c.globalCompositeOperation = 'destination-out';
    c.beginPath();
    c.roundRect(148, 248, 24, 68, [12, 12, 2, 2]);
    c.fill();
    c.globalCompositeOperation = 'source-over';
  }

  private paintParallaxStainedGlass(c: CanvasRenderingContext2D): void {
    // Tall gothic stained-glass cathedral window (256x384, s_stained_glass1!)
    c.fillStyle = '#181422';
    c.beginPath();
    c.moveTo(28, 376);
    c.lineTo(28, 152);
    c.quadraticCurveTo(128, 12, 228, 152);
    c.lineTo(228, 376);
    c.closePath();
    c.fill();

    const glass = c.createRadialGradient(128, 186, 14, 128, 200, 148);
    glass.addColorStop(0, 'rgba(255, 244, 198, 0.85)');
    glass.addColorStop(0.42, 'rgba(134, 214, 222, 0.65)');
    glass.addColorStop(0.75, 'rgba(182, 86, 124, 0.52)');
    glass.addColorStop(1, 'rgba(42, 26, 56, 0.72)');
    c.fillStyle = glass;
    c.beginPath();
    c.moveTo(46, 362);
    c.lineTo(46, 158);
    c.quadraticCurveTo(128, 36, 210, 158);
    c.lineTo(210, 362);
    c.closePath();
    c.fill();

    // Gothic lead tracery bars
    c.strokeStyle = '#14101c';
    c.lineWidth = 6;
    c.beginPath();
    c.moveTo(128, 86);
    c.lineTo(128, 362);
    c.moveTo(46, 210);
    c.lineTo(210, 210);
    c.moveTo(46, 290);
    c.lineTo(210, 290);
    c.stroke();
    c.beginPath();
    c.arc(128, 144, 34, 0, Math.PI * 2);
    c.stroke();
  }

  private paintParallaxCliffRock(c: CanvasRenderingContext2D): void {
    // Sculpted dark painterly crag outcrop (304x256, s_bg_castle1!)
    const g = c.createLinearGradient(20, 24, 280, 248);
    g.addColorStop(0, '#dce2e8');
    g.addColorStop(0.4, '#929ca6');
    g.addColorStop(1, '#4c525c');
    c.fillStyle = g;
    c.beginPath();
    c.moveTo(12, 256);
    c.lineTo(38, 114);
    c.lineTo(116, 36);
    c.lineTo(218, 82);
    c.lineTo(292, 166);
    c.lineTo(292, 256);
    c.closePath();
    c.fill();
    c.strokeStyle = 'rgba(0, 0, 0, 0.35)';
    c.lineWidth = 4;
    c.beginPath();
    c.moveTo(116, 36);
    c.lineTo(142, 160);
    c.lineTo(94, 256);
    c.stroke();
  }

  private paintBgMasonry(c: CanvasRenderingContext2D): void {
    // Subtle deep cavern/castle recessed background masonry wall (256x256, s_bgbricks_well4!)
    const rand = makeSeededRand(409);
    c.fillStyle = 'rgba(255, 255, 255, 0.14)';
    c.fillRect(0, 0, 256, 256);
    for (let r = 0; r < 4; r++) {
      const y = r * 64;
      const off = (r % 2) * 58;
      for (let x = -64 + off; x < 280; x += 116) {
        const lum = 180 + Math.round((rand() - 0.5) * 60);
        c.fillStyle = `rgba(${lum}, ${lum}, ${lum}, 0.26)`;
        c.beginPath();
        c.roundRect(x + 3, y + 3, 108, 56, 4);
        c.fill();
        c.strokeStyle = 'rgba(0, 0, 0, 0.45)';
        c.lineWidth = 3;
        c.stroke();
      }
    }
  }

  private paintBgArchCol(c: CanvasRenderingContext2D): void {
    // Recessed vaulted corridor pillar for deep subterranean / keep rooms (256x512)
    c.fillStyle = 'rgba(255, 255, 255, 0.85)';
    c.fillRect(88, 0, 80, 512);
    c.beginPath();
    c.moveTo(0, 0);
    c.lineTo(256, 0);
    c.lineTo(256, 130);
    c.quadraticCurveTo(192, 62, 168, 178);
    c.lineTo(88, 178);
    c.quadraticCurveTo(64, 62, 0, 130);
    c.closePath();
    c.fill();
  }

  private paintParallaxBogHouse(c: CanvasRenderingContext2D): void {
    // Eerie stilt bog hut silhouette (224x512, s_bog_bg_house!)
    c.fillStyle = '#ffffff';
    // Tall slender wooden stilts
    for (const sx of [66, 98, 132, 158]) {
      c.fillRect(sx, 224, 9, 288);
    }
    // Crooked gabled hut body
    c.beginPath();
    c.moveTo(46, 228);
    c.lineTo(54, 128);
    c.lineTo(114, 52);
    c.lineTo(174, 128);
    c.lineTo(182, 228);
    c.closePath();
    c.fill();
  }

  private paintFoliageCanopy(c: CanvasRenderingContext2D): void {
    // Soft painterly misty forest canopy / distant ridge cloud (512x256, s_deepbg_fall2 / s_bog_bg_hill!)
    const rand = makeSeededRand(991);
    for (let i = 0; i < 28; i++) {
      const px = 48 + rand() * 416;
      const py = 72 + rand() * 124;
      const r = 34 + rand() * 54;
      const g = c.createRadialGradient(px, py, 4, px, py, r);
      g.addColorStop(0, 'rgba(255, 255, 255, 0.42)');
      g.addColorStop(0.65, 'rgba(255, 255, 255, 0.16)');
      g.addColorStop(1, 'rgba(255, 255, 255, 0)');
      c.fillStyle = g;
      c.beginPath();
      c.arc(px, py, r, 0, Math.PI * 2);
      c.fill();
    }
  }

  // ==========================================================================
  // EXISTING PARALLAX & BOSS PRIMITIVES (Retained + Refined)
  // ==========================================================================

  private paintParallaxSpire(c: CanvasRenderingContext2D): void {
    // Upgraded crooked gothic silhouette (no stick Y-trees — layered pine + cathedral gable!)
    c.fillStyle = '#ffffff';
    c.beginPath();
    c.moveTo(36, 512);
    c.lineTo(48, 228);
    c.lineTo(36, 214);
    c.quadraticCurveTo(72, 128, 94, 42);
    c.quadraticCurveTo(118, 128, 152, 214);
    c.lineTo(140, 228);
    c.lineTo(154, 512);
    c.closePath();
    c.fill();

    // Pointed gothic lancet window
    c.globalCompositeOperation = 'destination-out';
    c.beginPath();
    c.moveTo(82, 322);
    c.lineTo(82, 260);
    c.quadraticCurveTo(94, 232, 106, 260);
    c.lineTo(106, 322);
    c.closePath();
    c.fill();
    c.globalCompositeOperation = 'source-over';

    // Painterly conifer pine beside spire instead of cartoon stick branches
    c.save();
    c.translate(176, 40);
    c.scale(0.92, 0.92);
    this.paintParallaxPine(c);
    c.restore();
  }

  private paintParallaxHill(c: CanvasRenderingContext2D): void {
    const g = c.createLinearGradient(0, 72, 0, 320);
    g.addColorStop(0, 'rgba(255, 255, 255, 0.96)');
    g.addColorStop(1, 'rgba(200, 210, 220, 0.98)');
    c.fillStyle = g;
    c.beginPath();
    c.moveTo(0, 320);
    c.lineTo(0, 182);
    c.bezierCurveTo(108, 98, 206, 206, 328, 114);
    c.bezierCurveTo(412, 58, 466, 154, 512, 182);
    c.lineTo(512, 320);
    c.closePath();
    c.fill();
  }

  private paintParallaxMist(c: CanvasRenderingContext2D): void {
    const g = c.createRadialGradient(256, 96, 12, 256, 96, 246);
    g.addColorStop(0, 'rgba(255,255,255,0.58)');
    g.addColorStop(0.5, 'rgba(255,255,255,0.22)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    c.fillStyle = g;
    c.fillRect(0, 0, 512, 192);
  }

  private paintBossHood(c: CanvasRenderingContext2D): void {
    const g = c.createLinearGradient(28, 12, 168, 174);
    g.addColorStop(0, '#463b52');
    g.addColorStop(0.6, '#261e2e');
    g.addColorStop(1, '#120d18');
    c.fillStyle = g;
    c.strokeStyle = '#0a070f';
    c.lineWidth = 5.5;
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
    c.fillStyle = '#08060c';
    c.beginPath();
    c.ellipse(96, 98, 44, 52, 0, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = '#ffe280';
    c.beginPath();
    c.arc(78, 92, 9.5, 0, Math.PI * 2);
    c.arc(114, 92, 9.5, 0, Math.PI * 2);
    c.fill();
    c.strokeStyle = '#6c4b42';
    c.lineWidth = 5.5;
    c.beginPath();
    c.moveTo(46, 58);
    c.quadraticCurveTo(96, 36, 146, 58);
    c.stroke();
  }

  private paintBossScythe(c: CanvasRenderingContext2D): void {
    c.strokeStyle = '#100c14';
    c.lineWidth = 5;
    c.fillStyle = '#5c3d2a';
    c.fillRect(14, 114, 186, 18);
    c.strokeRect(14, 114, 186, 18);
    const blade = c.createLinearGradient(150, 14, 242, 130);
    blade.addColorStop(0, '#f2f4f8');
    blade.addColorStop(0.55, '#9b96a6');
    blade.addColorStop(1, '#443f4c');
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
    c.strokeStyle = '#0e1610';
    c.lineWidth = 3.8;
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
    c.fillStyle = '#f4c756';
    c.strokeStyle = '#181006';
    c.lineWidth = 3.8;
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
    const g = c.createLinearGradient(20, 14, 108, 148);
    g.addColorStop(0, '#8a745f');
    g.addColorStop(0.55, '#59483b');
    g.addColorStop(1, '#2a211d');
    c.fillStyle = g;
    c.strokeStyle = '#100c14';
    c.lineWidth = 4.5;
    c.beginPath();
    c.moveTo(64, 12);
    c.quadraticCurveTo(108, 34, 112, 148);
    c.lineTo(16, 148);
    c.quadraticCurveTo(20, 34, 64, 12);
    c.closePath();
    c.fill();
    c.stroke();
    c.fillStyle = '#120e18';
    c.beginPath();
    c.arc(64, 48, 21, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = '#ffe7a4';
    c.beginPath();
    c.arc(57, 46, 4.5, 0, Math.PI * 2);
    c.arc(71, 46, 4.5, 0, Math.PI * 2);
    c.fill();
  }

  private paintFamilyChick(c: CanvasRenderingContext2D): void {
    // Expressive little songbird hatchling with big eye & hatched eggshell collar (s_egbert_ui charm!)
    c.fillStyle = '#201d2b';
    c.strokeStyle = '#0c0912';
    c.lineWidth = 4;
    c.beginPath();
    c.arc(48, 50, 26, 0, Math.PI * 2);
    c.fill();
    c.stroke();
    // Little cracked shell nest base
    c.fillStyle = '#dad4c8';
    c.beginPath();
    c.moveTo(22, 56);
    c.lineTo(34, 64);
    c.lineTo(48, 54);
    c.lineTo(62, 64);
    c.lineTo(74, 56);
    c.quadraticCurveTo(72, 82, 48, 82);
    c.quadraticCurveTo(24, 82, 22, 56);
    c.closePath();
    c.fill();
    c.stroke();
    // Golden beak
    c.fillStyle = '#e7b154';
    c.beginPath();
    c.moveTo(70, 42);
    c.lineTo(86, 48);
    c.lineTo(70, 54);
    c.closePath();
    c.fill();
    c.stroke();
    // Big bright eye
    c.fillStyle = '#faf5e6';
    c.beginPath();
    c.arc(56, 44, 10, 0, Math.PI * 2);
    c.fill();
    c.stroke();
    c.fillStyle = '#110d18';
    c.beginPath();
    c.arc(58, 44, 4.8, 0, Math.PI * 2);
    c.fill();
  }

  private paintBossCrown(c: CanvasRenderingContext2D): void {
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

    c.beginPath();
    c.moveTo(80, 62);
    c.lineTo(96, 6);
    c.lineTo(112, 62);
    c.closePath();
    c.fill();
    c.stroke();

    c.strokeStyle = '#5c1428';
    c.lineWidth = 6;
    c.beginPath();
    c.moveTo(22, 92);
    c.bezierCurveTo(64, 72, 128, 112, 170, 90);
    c.stroke();

    c.fillStyle = '#ff4b66';
    c.strokeStyle = '#18090e';
    c.lineWidth = 3;
    for (const [jx, jy, r] of [[96, 86, 10], [54, 92, 7], [138, 92, 7]]) {
      c.beginPath();
      c.arc(jx, jy, r, 0, Math.PI * 2);
      c.fill();
      c.stroke();
    }
  }

  private paintClockworkGear(c: CanvasRenderingContext2D): void {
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

    c.fillStyle = '#f6dfa4';
    c.strokeStyle = '#140f16';
    c.lineWidth = 4;
    c.beginPath();
    c.arc(cx, cy, 16, 0, Math.PI * 2);
    c.fill();
    c.stroke();
  }

  private paintMirrorFrame(c: CanvasRenderingContext2D): void {
    const cx = 112;
    const cy = 148;
    const gold = c.createLinearGradient(20, 14, 204, 276);
    gold.addColorStop(0, '#fff0ba');
    gold.addColorStop(0.5, '#d2a24c');
    gold.addColorStop(1, '#725124');
    c.fillStyle = gold;
    c.strokeStyle = '#150f18';
    c.lineWidth = 5.5;

    c.beginPath();
    c.moveTo(cx, 6);
    c.quadraticCurveTo(cx + 36, 18, cx + 44, 42);
    c.lineTo(cx - 44, 42);
    c.quadraticCurveTo(cx - 36, 18, cx, 6);
    c.closePath();
    c.fill();
    c.stroke();

    c.beginPath();
    c.ellipse(cx, cy, 98, 126, 0, 0, Math.PI * 2);
    c.fill();
    c.stroke();

    const glass = c.createLinearGradient(34, 34, 190, 260);
    glass.addColorStop(0, 'rgba(218, 240, 255, 0.72)');
    glass.addColorStop(0.45, 'rgba(132, 162, 196, 0.56)');
    glass.addColorStop(1, 'rgba(54, 62, 92, 0.72)');
    c.fillStyle = glass;
    c.beginPath();
    c.ellipse(cx, cy, 78, 106, 0, 0, Math.PI * 2);
    c.fill();
    c.stroke();

    c.strokeStyle = 'rgba(255, 255, 255, 0.45)';
    c.lineWidth = 10;
    c.beginPath();
    c.moveTo(58, 92);
    c.lineTo(132, 56);
    c.moveTo(68, 224);
    c.lineTo(168, 162);
    c.stroke();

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
    const palm = c.createRadialGradient(96, 134, 10, 96, 126, 88);
    palm.addColorStop(0, '#f2dfe6');
    palm.addColorStop(0.55, '#8c5674');
    palm.addColorStop(1, '#2a1324');
    c.fillStyle = palm;
    c.strokeStyle = '#120810';
    c.lineWidth = 5;

    const fingers: ReadonlyArray<readonly [number, number, number, number, number]> = [
      [34, 136, 10, 88, 16],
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

    c.beginPath();
    c.moveTo(46, 108);
    c.quadraticCurveTo(96, 88, 148, 112);
    c.lineTo(140, 182);
    c.quadraticCurveTo(96, 206, 52, 182);
    c.closePath();
    c.fill();
    c.stroke();

    c.fillStyle = '#ffdc7c';
    c.beginPath();
    c.ellipse(96, 142, 22, 13, 0, 0, Math.PI * 2);
    c.fill();
    c.stroke();
    c.fillStyle = '#9c1632';
    c.beginPath();
    c.arc(96, 142, 7, 0, Math.PI * 2);
    c.fill();

    c.fillStyle = '#3d1526';
    c.beginPath();
    c.roundRect(48, 178, 96, 32, 8);
    c.fill();
    c.stroke();
  }

  private paintBossMask(c: CanvasRenderingContext2D): void {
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

    c.fillStyle = '#9ae6ff';
    c.beginPath();
    c.arc(72, 42, 15, 0.2, Math.PI - 0.2);
    c.quadraticCurveTo(72, 48, 57, 45);
    c.fill();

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

    c.fillStyle = '#151020';
    c.beginPath();
    c.ellipse(72, 124, 11, 16, 0, 0, Math.PI * 2);
    c.fill();
  }

  private paintSpiritBell(c: CanvasRenderingContext2D): void {
    const g = c.createLinearGradient(24, 20, 104, 126);
    g.addColorStop(0, '#fff4be');
    g.addColorStop(0.55, '#dfa844');
    g.addColorStop(1, '#7a4e1c');
    c.fillStyle = g;
    c.strokeStyle = '#160f14';
    c.lineWidth = 4.5;

    c.beginPath();
    c.arc(64, 18, 10, 0, Math.PI * 2);
    c.stroke();

    c.beginPath();
    c.moveTo(64, 24);
    c.bezierCurveTo(96, 26, 98, 78, 114, 114);
    c.quadraticCurveTo(64, 126, 14, 114);
    c.bezierCurveTo(30, 78, 32, 26, 64, 24);
    c.closePath();
    c.fill();
    c.stroke();

    c.fillStyle = '#fff5cf';
    c.beginPath();
    c.arc(64, 124, 11, 0, Math.PI * 2);
    c.fill();
    c.stroke();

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
    c.strokeStyle = '#140c10';
    c.lineWidth = 18;
    const drawBranches = () => {
      c.beginPath();
      c.moveTo(22, 146);
      c.bezierCurveTo(62, 122, 112, 90, 174, 24);
      c.moveTo(62, 118);
      c.quadraticCurveTo(54, 68, 76, 26);
      c.moveTo(106, 86);
      c.quadraticCurveTo(108, 44, 134, 12);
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
    const g = c.createLinearGradient(32, 14, 164, 158);
    g.addColorStop(0, '#5a5068');
    g.addColorStop(0.6, '#30293b');
    g.addColorStop(1, '#181421');
    c.fillStyle = g;
    c.strokeStyle = '#0e0a12';
    c.lineWidth = 5;

    c.beginPath();
    c.ellipse(96, 142, 86, 24, -0.04, 0, Math.PI * 2);
    c.fill();
    c.stroke();

    c.beginPath();
    c.moveTo(46, 136);
    c.quadraticCurveTo(64, 64, 114, 34);
    c.quadraticCurveTo(148, 16, 164, 40);
    c.quadraticCurveTo(132, 54, 128, 78);
    c.quadraticCurveTo(134, 108, 146, 136);
    c.closePath();
    c.fill();
    c.stroke();

    c.fillStyle = '#c85a32';
    c.fillRect(52, 116, 88, 18);
    c.strokeRect(52, 116, 88, 18);
    c.fillStyle = '#f2c262';
    c.fillRect(84, 113, 24, 24);
    c.strokeRect(84, 113, 24, 24);
  }

  private paintGraveSpade(c: CanvasRenderingContext2D): void {
    c.strokeStyle = '#120e16';
    c.lineWidth = 5;

    c.fillStyle = '#6c4d36';
    c.beginPath();
    c.roundRect(10, 34, 24, 44, 8);
    c.fill();
    c.stroke();
    c.fillStyle = '#5a3d2a';
    c.fillRect(28, 48, 142, 16);
    c.strokeRect(28, 48, 142, 16);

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

    c.beginPath();
    c.moveTo(166, 56);
    c.lineTo(222, 56);
    c.stroke();
  }

  private paintBossJaw(c: CanvasRenderingContext2D): void {
    const g = c.createLinearGradient(16, 18, 184, 144);
    g.addColorStop(0, '#729c9e');
    g.addColorStop(0.55, '#3b5d66');
    g.addColorStop(1, '#1b2b34');
    c.fillStyle = g;
    c.strokeStyle = '#0d1218';
    c.lineWidth = 5;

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

    c.fillStyle = '#ffe078';
    c.beginPath();
    c.arc(98, 48, 12, 0, Math.PI * 2);
    c.fill();
    c.stroke();
  }

  private paintAutumnLeaf(c: CanvasRenderingContext2D): void {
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
    const stone = c.createLinearGradient(20, 16, 220, 248);
    stone.addColorStop(0, '#9692a6');
    stone.addColorStop(0.55, '#595569');
    stone.addColorStop(1, '#2b2836');
    c.fillStyle = stone;
    c.strokeStyle = '#120f1a';
    c.lineWidth = 5;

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

    c.fillStyle = '#ffe58f';
    c.beginPath();
    c.arc(120, 74, 22, 0, Math.PI * 2);
    c.fill();
    c.stroke();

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

    c.strokeStyle = 'rgba(18, 26, 22, 0.55)';
    c.lineWidth = 4;
    for (const ry of [54, 92, 130, 162]) {
      c.beginPath();
      c.moveTo(32, ry);
      c.quadraticCurveTo(88, ry + 18, 144, ry);
      c.stroke();
    }

    c.fillStyle = 'rgba(255, 250, 198, 0.85)';
    for (const [px, py, pr] of [[64, 76, 9], [112, 84, 8], [88, 118, 11], [70, 146, 7]]) {
      c.beginPath();
      c.arc(px, py, pr, 0, Math.PI * 2);
      c.fill();
    }
  }

  private paintLightbeamRibbon(c: CanvasRenderingContext2D): void {
    const g = c.createLinearGradient(0, 0, 0, 96);
    g.addColorStop(0.0, 'rgba(255, 255, 255, 0.0)');
    g.addColorStop(0.24, 'rgba(255, 248, 226, 0.52)');
    g.addColorStop(0.5, 'rgba(255, 255, 255, 1.0)');
    g.addColorStop(0.76, 'rgba(255, 248, 226, 0.52)');
    g.addColorStop(1.0, 'rgba(255, 255, 255, 0.0)');
    c.fillStyle = g;
    c.fillRect(10, 4, 236, 88);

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
