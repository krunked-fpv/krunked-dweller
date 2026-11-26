import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  createEmptyInputFrame,
  SAVE_STORAGE_KEY,
  SETTINGS_STORAGE_KEY,
  type BossId,
  type CustomPackManifest,
} from '../src/contracts/index.ts';
import { SaveManager, isValidSaveSlotData, validateSettings } from '../src/app/SaveManager.ts';
import { AssetRegistry } from '../src/assets/AssetRegistry.ts';
import {
  clearCachedPack,
  initializeCustomPack,
  isValidCustomPackManifest,
  loadCustomPackFromDirectory,
  probeLocalDevCustomPack,
  restoreCachedCustomPack,
} from '../src/assets/CustomPackLoader.ts';
import { BIOMES } from '../src/data/biomes.ts';
import { BOSSES, BOSS_MAP, getBossHp } from '../src/data/bosses.ts';
import { ROOMS } from '../src/data/world.ts';
import { startBossEncounter } from '../src/sim/bosses.ts';
import { damageBoss } from '../src/sim/combat.ts';
import {
  createInitialSimState,
  grantAbility,
  hydrateFromSaveSlot,
  serializeToSaveSlot,
  stepSim,
} from '../src/sim/step.ts';
import { loadRoom } from '../src/sim/world.ts';

describe('World Catalog Ground Truth & All 13 Boss Multi-Phase AI', () => {
  it('matches exact catalog totals: 15 biomes, 77 rooms, 7 feathers, 20 spirits, 13 boss HP pools', () => {
    expect(BIOMES.length).toBe(15);
    expect(ROOMS.length).toBe(77);
    expect(BOSSES.length).toBe(13);

    const feathers = ROOMS.reduce(
      (sum, r) => sum + r.pickups.filter((p) => p.kind === 'golden_feather').reduce((s, p) => s + (p.amount ?? 1), 0),
      0,
    );
    const spirits = ROOMS.reduce(
      (sum, r) => sum + r.pickups.filter((p) => p.kind === 'spirit').reduce((s, p) => s + (p.amount ?? 1), 0),
      0,
    );
    const witchFragments = ROOMS.reduce(
      (sum, r) => sum + r.pickups.filter((p) => p.kind === 'witch_fragment').reduce((s, p) => s + (p.amount ?? 1), 0),
      0,
    );
    expect(feathers).toBe(7);
    expect(spirits).toBe(20);
    expect(witchFragments).toBe(5);

    const expectedNormalHp: Record<BossId, number> = {
      briar_warden: 315,
      brood_swarm: 340,
      sluice_matron: 1050,
      abyssal_maw: 370,
      hilda_hollow: 550,
      autumn_sovereign: 580,
      moonchorus: 570,
      nest_collective: 480,
      looking_glass_weaver: 400,
      sevenfold_shrine: 700,
      barrow_keeper: 420,
      tin_effigy: 460,
      briar_empress: 1100,
    };

    for (const [id, hp] of Object.entries(expectedNormalHp) as Array<[BossId, number]>) {
      expect(BOSS_MAP[id].baseHp).toBe(hp);
      expect(getBossHp(id, 'NORMAL')).toBe(hp);
    }

    // Briar Empress exact difficulty pools: 900 / 1100 / 1200
    expect(getBossHp('briar_empress', 'EASY')).toBe(900);
    expect(getBossHp('briar_empress', 'NORMAL')).toBe(1100);
    expect(getBossHp('briar_empress', 'HARD')).toBe(1200);
  });

  it('exercises multi-phase transitions and defeat cleanly across all 13 bosses', () => {
    const empty = createEmptyInputFrame();

    for (const bossDef of BOSSES) {
      const state = createInitialSimState({
        seed: 700 + bossDef.baseHp,
        difficulty: 'NORMAL',
        startScreen: 'PLAYING',
      });
      state.player.godMode = true;
      loadRoom(state, bossDef.roomId);
      startBossEncounter(state, bossDef.id);

      expect(state.boss).not.toBeNull();
      expect(state.boss!.active).toBe(true);
      expect(state.boss!.phase).toBe(1);
      expect(state.boss!.hp).toBe(bossDef.baseHp);

      // Step Phase 1 AI
      for (let t = 0; t < 45; t++) {
        stepSim(state, empty);
      }
      expect(Number.isFinite(state.boss!.x)).toBe(true);
      expect(Number.isFinite(state.boss!.y)).toBe(true);

      // Trigger Phase 2 transition
      const p2Thresh =
        bossDef.phaseThresholds.length >= 1
          ? bossDef.phaseThresholds[0]
          : Math.round(bossDef.baseHp * 0.5);
      const dmgToP2 = state.boss!.hp - p2Thresh + 5;
      damageBoss(state, dmgToP2);
      expect(state.boss!.phase).toBe(2);

      // Step Phase 2 AI past invulnTicks
      for (let t = 0; t < 45; t++) {
        stepSim(state, empty);
      }
      expect(Number.isFinite(state.boss!.x)).toBe(true);
      expect(Number.isFinite(state.boss!.y)).toBe(true);

      // For Briar Empress, also verify Phase 3 transition (<= 400 HP)
      if (bossDef.id === 'briar_empress') {
        const dmgToP3 = state.boss!.hp - 390;
        damageBoss(state, dmgToP3);
        expect(state.boss!.phase).toBe(3);

        for (let t = 0; t < 45; t++) {
          stepSim(state, empty);
        }
        expect(Number.isFinite(state.boss!.x)).toBe(true);
      }

      // Finish boss
      const sparksBefore = state.player.sparks;
      damageBoss(state, state.boss!.hp + 50);
      expect(state.boss!.defeated).toBe(true);
      expect(state.boss!.active).toBe(false);
      expect(state.boss!.subEntities.length).toBe(0);
      expect(state.progression.defeatedBosses).toContain(bossDef.id);
      expect(state.player.sparks).toBeGreaterThanOrEqual(sparksBefore + bossDef.sparkReward);

      if (bossDef.id === 'briar_empress') {
        expect(state.screen).toBe('VICTORY');
      }
    }
  });
});

describe('SaveManager Round-Trip Serialize/Hydrate & Corruption Recovery', () => {
  const originalWindow = (globalThis as { window?: unknown }).window;
  let backingStore = new Map<string, string>();

  function installMockStorage(throwOnAccess = false): void {
    backingStore = new Map<string, string>();
    const storage: Storage = {
      get length() {
        return backingStore.size;
      },
      clear() {
        if (throwOnAccess) throw new Error('Storage blocked');
        backingStore.clear();
      },
      getItem(key: string) {
        if (throwOnAccess) throw new Error('Storage blocked');
        return backingStore.get(key) ?? null;
      },
      key(index: number) {
        return Array.from(backingStore.keys())[index] ?? null;
      },
      removeItem(key: string) {
        if (throwOnAccess) throw new Error('Storage blocked');
        backingStore.delete(key);
      },
      setItem(key: string, value: string) {
        if (throwOnAccess) throw new Error('Storage blocked');
        backingStore.set(key, value);
      },
    };
    (globalThis as { window?: unknown }).window = { localStorage: storage };
  }

  beforeEach(() => {
    installMockStorage(false);
  });

  afterEach(() => {
    if (originalWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = originalWindow;
    }
  });

  it('round-trips SimState through serializeToSaveSlot -> SaveManager -> hydrateFromSaveSlot', () => {
    const saveManager = new SaveManager();
    expect(saveManager.hasSave()).toBe(false);

    const src = createInitialSimState({ seed: 4242, difficulty: 'HARD', startScreen: 'PLAYING' });
    src.tick = 12345;
    loadRoom(src, 'AK_01');
    grantAbility(src, 'slingshot');
    grantAbility(src, 'hover');
    grantAbility(src, 'ground_slam_soar');
    src.player.torpedoUnlocked = true;
    src.player.sparks = 485;
    src.player.hp = 72;
    src.player.workshopTokens = 6;
    src.player.trinketSlotCapacity = 10;
    src.player.wearingCrownHat = true;
    src.player.ownedTrinkets.rusted_prong = 3;
    src.player.ownedTrinkets.cicada_wing = 2;
    src.player.equippedTrinkets = ['rusted_prong', 'cicada_wing'];
    src.progression.goldenFeathers = 5;
    src.progression.spiritsCollected = 14;
    src.progression.witchFragments = 3;
    src.progression.defeatedBosses = ['briar_warden', 'brood_swarm', 'autumn_sovereign'];
    src.progression.rescuedFamily = ['pip', 'bramble_briar'];
    src.progression.brokenWalls = ['r_Well_03:11,6'];
    src.progression.bossRushBestMs = { gauntlet: 98500 };
    src.progression.timeTrialBestMs = { trial_well_ascent: 19400 };
    src.progression.deathmatchCleared = true;

    const slot = serializeToSaveSlot(src, 0);
    expect(isValidSaveSlotData(slot)).toBe(true);
    expect(saveManager.writeSave(slot)).toBe(true);
    expect(saveManager.hasSave()).toBe(true);

    const loaded = saveManager.loadSave();
    expect(loaded).not.toBeNull();

    const dst = createInitialSimState({ seed: 1, difficulty: 'EASY', startScreen: 'PLAYING' });
    hydrateFromSaveSlot(dst, loaded!);

    expect(dst.difficulty).toBe('HARD');
    expect(dst.tick).toBe(12345);
    expect(dst.roomId).toBe('AK_01');
    expect(dst.biomeId).toBe('AK');
    expect(dst.player.sparks).toBe(485);
    expect(dst.player.hp).toBe(72);
    expect(dst.player.workshopTokens).toBe(6);
    expect(dst.player.trinketSlotCapacity).toBe(10);
    expect(dst.player.wearingCrownHat).toBe(true);
    expect(dst.player.torpedoUnlocked).toBe(true);
    expect(dst.player.abilities.slingshot).toBe(true);
    expect(dst.player.abilities.hover).toBe(true);
    expect(dst.player.abilities.ground_slam_soar).toBe(true);
    expect(dst.player.ownedTrinkets.rusted_prong).toBe(3);
    expect(dst.player.ownedTrinkets.cicada_wing).toBe(2);
    expect(dst.player.equippedTrinkets).toEqual(['rusted_prong', 'cicada_wing']);
    expect(dst.progression.goldenFeathers).toBe(5);
    expect(dst.progression.spiritsCollected).toBe(14);
    expect(dst.progression.witchFragments).toBe(3);
    expect(dst.progression.defeatedBosses).toEqual(['briar_warden', 'brood_swarm', 'autumn_sovereign']);
    expect(dst.progression.rescuedFamily).toEqual(['pip', 'bramble_briar']);
    expect(dst.progression.brokenWalls).toEqual(['r_Well_03:11,6']);
    expect(dst.progression.bossRushBestMs).toEqual({ gauntlet: 98500 });
    expect(dst.progression.timeTrialBestMs).toEqual({ trial_well_ascent: 19400 });
    expect(dst.progression.deathmatchCleared).toBe(true);

    saveManager.deleteSave();
    expect(saveManager.hasSave()).toBe(false);
  });

  it('recovers cleanly from malformed JSON, invalid schema, and throwing storage', () => {
    const saveManager = new SaveManager();

    // Malformed JSON in both keys
    backingStore.set(SAVE_STORAGE_KEY, '{not valid json!!!');
    backingStore.set(SETTINGS_STORAGE_KEY, '<<<corrupt>>>');
    expect(saveManager.loadSave()).toBeNull();
    expect(saveManager.hasSave()).toBe(false);
    const recoveredSettings = saveManager.loadSettings();
    expect(recoveredSettings.render.targetFps).toBe(120);
    expect(recoveredSettings.assist.attackMultiplier).toBe(1.0);

    // Syntactically valid JSON with invalid SaveSlotData schema
    backingStore.set(
      SAVE_STORAGE_KEY,
      JSON.stringify({ schemaVersion: 1, difficulty: 'IMPOSSIBLE', roomId: '' }),
    );
    expect(saveManager.loadSave()).toBeNull();

    // Settings validator clamps out-of-range numeric values
    const clamped = validateSettings({
      render: { targetFps: 999, assetMode: 'INVALID' },
      audio: { master: 5, sfx: -2 },
      assist: { attackMultiplier: 99, damageReceivedMultiplier: 0.01, cameraZoom: 4 },
    });
    expect(clamped.render.targetFps).toBe(120);
    expect(clamped.render.assetMode).toBe('BUILTIN');
    expect(clamped.audio.master).toBe(1);
    expect(clamped.audio.sfx).toBe(0);
    expect(clamped.assist.attackMultiplier).toBe(2.0);
    expect(clamped.assist.damageReceivedMultiplier).toBe(0.25);
    expect(clamped.assist.cameraZoom).toBe(1.0);

    // Throwing localStorage never crashes
    installMockStorage(true);
    expect(saveManager.loadSave()).toBeNull();
    expect(saveManager.loadSettings().schemaVersion).toBe(1);
    expect(saveManager.writeSettings(recoveredSettings)).toBe(false);
    expect(() => saveManager.deleteSave()).not.toThrow();
  });
});

describe('Dual-Mode AssetRegistry & CustomPackLoader Zero-Crash Fallback', () => {
  function makeSampleManifest(): CustomPackManifest {
    return {
      version: 1,
      generatedAt: '2026-11-26T00:00:00.000Z',
      sourcePathHash: 'test_hash',
      counts: {
        textures: 1,
        sprites: 1,
        backgrounds: 0,
        sfx: 1,
        music: 1,
        ambient: 0,
        rooms: 0,
      },
      textures: {
        '1': 'textures/page_001.png',
      },
      sprites: {
        s_player_spine: {
          name: 's_player_spine',
          width: 80,
          height: 147,
          originX: 40,
          originY: 147,
          frames: [{ sheetId: 1, x: 0, y: 0, w: 80, h: 147 }],
        },
      },
      audio: {
        sfx: { snd_jump: 'audio/sfx/snd_jump.wav' },
        music: { mu_campfire: 'audio/music/mu_campfire.wav' },
        ambient: {},
      },
    };
  }

  it('switches between BUILTIN and CUSTOM_PACK with instant zero-crash Built-In fallback', () => {
    const registry = new AssetRegistry();
    const builtinPlayerTex = { width: 80, height: 147 };
    const customSheet1 = { width: 2048, height: 2048 };

    registry.registerBuiltinTexture('player', builtinPlayerTex);
    registry.registerBuiltinAudioUrl('sfx', 'jump', 'builtin://jump');
    registry.registerSpriteAlias('player', 's_player_spine');
    registry.registerAudioAlias('sfx', 'jump', 'snd_jump');

    // Cannot enter CUSTOM_PACK without a loaded pack
    expect(registry.isCustomPackAvailable()).toBe(false);
    expect(registry.setAssetMode('CUSTOM_PACK')).toBe('BUILTIN');
    expect(registry.getTextureForKey('player')).toBe(builtinPlayerTex);
    expect(registry.getAudioUrlForKey('sfx', 'jump')).toBe('builtin://jump');

    // Load HTTP-backed custom pack
    const manifest = makeSampleManifest();
    registry.setCustomPack({ manifest, baseUrl: '/custom-pack', origin: 'dev-server' });
    expect(registry.isCustomPackAvailable()).toBe(true);
    expect(registry.setAssetMode('CUSTOM_PACK')).toBe('CUSTOM_PACK');
    expect(registry.getEffectiveAssetMode()).toBe('CUSTOM_PACK');

    // Sheet 1 not decoded yet -> zero-crash instant fallback to Built-In!
    expect(registry.getTextureForKey('player')).toBe(builtinPlayerTex);
    expect(registry.getSpriteForKey('player')?.source).toBe('BUILTIN');

    // Once sheet 1 is decoded/registered -> resolves CUSTOM_PACK with sprite frame rect
    registry.registerCustomTexture('1', customSheet1);
    const resolvedSprite = registry.getSpriteForKey('player');
    expect(resolvedSprite?.source).toBe('CUSTOM_PACK');
    expect(resolvedSprite?.texture).toBe(customSheet1);
    expect(resolvedSprite?.rect).toEqual({ x: 0, y: 0, w: 80, h: 147 });

    // Audio resolves custom URL when present, falls back to Built-In when missing
    expect(registry.getAudioUrlForKey('sfx', 'jump')).toBe('/custom-pack/audio/sfx/snd_jump.wav');
    registry.registerBuiltinAudioUrl('ambient', 'well', 'builtin://well');
    expect(registry.getAudioUrlForKey('ambient', 'well')).toBe('builtin://well');
    expect(registry.getTextureForKey('missing_key')).toBeNull();

    // Clearing pack reverts cleanly to BUILTIN
    registry.clearCustomPack();
    expect(registry.isCustomPackAvailable()).toBe(false);
    expect(registry.getAssetMode()).toBe('BUILTIN');
  });

  it('handles headless CustomPackLoader probes and directory uploads safely', async () => {
    const registry = new AssetRegistry();
    expect(isValidCustomPackManifest(null)).toBe(false);
    expect(isValidCustomPackManifest({})).toBe(false);
    expect(isValidCustomPackManifest(makeSampleManifest())).toBe(true);

    // Headless probes resolve cleanly to null without throwing
    expect(await probeLocalDevCustomPack(registry)).toBeNull();
    expect(await restoreCachedCustomPack(registry)).toBeNull();
    expect(await initializeCustomPack(registry)).toBeNull();
    await expect(clearCachedPack(registry)).resolves.toBeUndefined();

    // Rejects empty selection and missing manifest
    await expect(loadCustomPackFromDirectory([], registry)).rejects.toThrow(/No files/);
    const dummy = new File(['hello'], 'readme.txt');
    await expect(loadCustomPackFromDirectory([dummy], registry)).rejects.toThrow(/manifest\.json/);

    // Valid folder picker File[] loads manifest + referenced blobs into AssetRegistry
    const manifest = makeSampleManifest();
    const manifestFile = new File([JSON.stringify(manifest)], 'manifest.json', {
      type: 'application/json',
    });
    Object.defineProperty(manifestFile, 'webkitRelativePath', {
      value: '.krunked-dweller-assets/manifest.json',
    });

    const texFile = new File([new Uint8Array([137, 80, 78, 71])], 'page_001.png', {
      type: 'image/png',
    });
    Object.defineProperty(texFile, 'webkitRelativePath', {
      value: '.krunked-dweller-assets/textures/page_001.png',
    });

    const sfxFile = new File([new Uint8Array([82, 73, 70, 70])], 'snd_jump.wav', {
      type: 'audio/wav',
    });
    Object.defineProperty(sfxFile, 'webkitRelativePath', {
      value: '.krunked-dweller-assets/audio/sfx/snd_jump.wav',
    });

    const result = await loadCustomPackFromDirectory([manifestFile, texFile, sfxFile], registry);
    expect(result.origin).toBe('folder');
    expect(result.blobCount).toBe(2);
    expect(registry.isCustomPackAvailable()).toBe(true);
    expect(registry.getCustomPackOrigin()).toBe('folder');
  });
});
