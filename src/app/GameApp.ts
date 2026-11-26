/**
 * Krunked Dweller — Master Game Application Shell
 *
 * Orchestrates:
 * - Fixed 60 Hz deterministic simulation accumulator decoupled from frame-paced
 *   requestAnimationFrame rendering (30 / 60 / 120 FPS + classicSnap60).
 * - High-DPI WebGL2 storybook renderer, pre-baked gouache atlas, zero-GC particles.
 * - Dual-mode AudioEngine & CustomPackLoader startup probe (zero 404s on static prod).
 * - Complete UI suite (HUD, Title/Options/Modes, Save Tent, Kingdom Map, F9 Debug Drawer).
 * - Full window.__KRUNKED_DEBUG__ DebugBridge contract.
 */

import {
  createEmptyInputFrame,
  PHYSICS,
  type AbilityId,
  type AssetMode,
  type BiomeId,
  type BossId,
  type DebugBridge,
  type Difficulty,
  type InputFrame,
  type PersistedSettings,
  type ScreenState,
  type SimEvent,
  type SimSnapshot,
  type SimState,
  type TargetFps,
  type TrinketId,
} from '../contracts/index.ts';
import { getBossDef } from '../data/bosses.ts';
import { assetRegistry } from '../assets/AssetRegistry.ts';
import {
  clearCachedPack,
  initializeCustomPack,
  loadCustomPackFromDirectory,
  restoreCachedCustomPack,
} from '../assets/CustomPackLoader.ts';
import { createStorybookAtlas, type StorybookAtlas } from '../assets/ProceduralStorybookAtlas.ts';
import { AudioEngine } from '../audio/AudioEngine.ts';
import { InputManager, type UiNavState } from '../input/InputManager.ts';
import { ParticlesAndDecals } from '../render/ParticlesAndDecals.ts';
import { WebGL2Renderer } from '../render/WebGL2Renderer.ts';
import { hashSimState } from '../sim/hash.ts';
import { startBossRush, startTimeTrial } from '../sim/modes.ts';
import {
  applyAssistSettings,
  applyDifficultyScaling,
  captureSimSnapshot,
  createInitialSimState,
  drainSimEvents,
  grantAbility,
  grantAllAbilities,
  grantAllTrinkets,
  hydrateFromSaveSlot,
  serializeToSaveSlot,
  stepSim,
} from '../sim/step.ts';
import { toggleEquipTrinket, upgradeTrinket } from '../sim/trinkets.ts';
import {
  buyShopItem,
  fastTravelToSaveTent,
  loadRoom,
  markMailRead,
  restAtSaveTent,
} from '../sim/world.ts';
import { HudOverlay } from '../ui/HudOverlay.ts';
import { KingdomMapView } from '../ui/KingdomMapView.ts';
import { MenuViews, type CustomPackStatus } from '../ui/MenuViews.ts';
import { SaveTentModal } from '../ui/SaveTentModal.ts';
import { DebugDrawer } from './DebugDrawer.ts';
import { SaveManager } from './SaveManager.ts';

export class GameApp {
  private readonly atlas: StorybookAtlas;
  private readonly renderer: WebGL2Renderer;
  private readonly particles: ParticlesAndDecals;
  private readonly audio: AudioEngine;
  private readonly input: InputManager;
  private readonly saveManager: SaveManager;

  private readonly hud: HudOverlay;
  private readonly menus: MenuViews;
  private readonly saveTentModal: SaveTentModal;
  private readonly mapView: KingdomMapView;
  private readonly debugDrawer: DebugDrawer;

  private settings: PersistedSettings;
  private state: SimState;
  private prevSnapshot: SimSnapshot;

  // Frame pacing & telemetry
  private rafId: number | null = null;
  private running = false;
  private lastRafMs = 0;
  private lastRenderMs = 0;
  private accumulatorSec = 0;
  private elapsedTimeSec = 0;
  private fpsFrames = 0;
  private fpsWindowStartMs = 0;
  private currentFps = 60;

  // Audio music state tracking
  private lastMusicKey = '';
  private packNotice = '';
  private lastAutoSaveTick = -999;

  constructor(canvas: HTMLCanvasElement, uiRoot: HTMLElement) {
    this.saveManager = new SaveManager();
    this.settings = this.saveManager.loadSettings();

    // Bake procedural gothic storybook atlas + lightmap stamp ONCE
    this.atlas = createStorybookAtlas(assetRegistry);
    this.renderer = new WebGL2Renderer(canvas, this.atlas, assetRegistry);
    this.particles = new ParticlesAndDecals();
    this.audio = new AudioEngine(assetRegistry);
    this.audio.applySettings(this.settings.audio);

    this.input = new InputManager(this.settings.keyBindings);
    this.input.setFirstGestureHandler(() => {
      this.audio.unlock();
      this.syncMusic(true);
    });
    this.input.attach(canvas);

    // Initialize simulation state starting at Title Screen (live animated backdrop behind menu!)
    this.state = createInitialSimState({
      difficulty: 'NORMAL',
      assist: this.settings.assist,
      startScreen: 'TITLE',
    });
    this.prevSnapshot = captureSimSnapshot(this.state);

    // Mount UI views with tactile audio feedback & full gamepad navigation
    const uiAudioCues = {
      onMove: () => this.audio.playUiCue('move'),
      onConfirm: () => this.audio.playUiCue('confirm'),
      onCancel: () => this.audio.playUiCue('cancel'),
    };

    this.hud = new HudOverlay(uiRoot);
    this.menus = new MenuViews(uiRoot, {
      onContinue: () => this.continueFromSave(),
      onNewGame: (diff) => this.startNewGame(diff),
      onResume: () => {
        this.state.screen = 'PLAYING';
        this.menus.forceRefresh();
      },
      onOpenScreen: (screen) => {
        this.state.screen = screen;
        this.menus.forceRefresh();
      },
      onSaveAndQuit: () => {
        this.persistCampaignSave();
        this.state.screen = 'TITLE';
        this.menus.forceRefresh();
      },
      onRetrySaveTent: () => this.respawnAtLastSaveTent(),
      onDifficultyChange: (diff) => {
        applyDifficultyScaling(this.state, diff);
        this.menus.forceRefresh();
      },
      onSettingsChange: (patch) => this.applySettingsPatch(patch),
      onSetAssetMode: (mode) => {
        void this.setAssetMode(mode);
      },
      onLoadCustomPackFiles: (files) => {
        void this.handleCustomPackFolder(files);
      },
      onClearCustomPack: () => {
        void this.handleClearCustomPack();
      },
      onStartKeyCapture: (_action, onCaptured) => {
        this.input.startKeyCapture(onCaptured);
      },
      onStartBossRush: (bossId) => this.launchBossRush(bossId),
      onStartTimeTrial: (trialId) => this.launchTimeTrial(trialId),
      audioCues: uiAudioCues,
    });

    this.saveTentModal = new SaveTentModal(uiRoot, {
      onToggleEquipTrinket: (id) => {
        toggleEquipTrinket(this.state, id);
        this.persistCampaignSave();
        this.saveTentModal.forceRefresh();
      },
      onUpgradeTrinket: (id) => {
        upgradeTrinket(this.state, id);
        this.persistCampaignSave();
        this.saveTentModal.forceRefresh();
      },
      onBuyShopItem: (itemId) => {
        buyShopItem(this.state, itemId);
        this.persistCampaignSave();
        this.saveTentModal.forceRefresh();
      },
      onMarkMailRead: (mailId) => {
        markMailRead(this.state, mailId);
        this.persistCampaignSave();
      },
      onToggleCrownHat: () => {
        this.state.player.wearingCrownHat = !this.state.player.wearingCrownHat;
        this.persistCampaignSave();
        this.saveTentModal.forceRefresh();
      },
      onOpenFastTravel: () => {
        this.state.screen = 'MAP';
      },
      onLeaveCamp: () => {
        this.persistCampaignSave();
        this.state.screen = 'PLAYING';
      },
      audioCues: uiAudioCues,
    });

    this.mapView = new KingdomMapView(uiRoot, {
      onFastTravel: (roomId) => {
        if (fastTravelToSaveTent(this.state, roomId)) {
          this.prevSnapshot = captureSimSnapshot(this.state);
          this.particles.clearForRoom(this.state.roomId);
          this.state.screen = 'PLAYING';
          this.persistCampaignSave();
          this.syncMusic(false);
        }
      },
      onClose: () => {
        this.state.screen = 'PLAYING';
      },
      audioCues: uiAudioCues,
    });

    this.debugDrawer = new DebugDrawer(uiRoot);
    const bridge = this.buildDebugBridge();
    this.debugDrawer.bindBridge(bridge);
    if (typeof window !== 'undefined') {
      window.__KRUNKED_DEBUG__ = bridge;
      (window as Window & { __KRUNKED_UI_TEST__?: unknown }).__KRUNKED_UI_TEST__ = {
        pushNav: (nav: Partial<UiNavState>) => this.input.pushSyntheticUiNav(nav),
        getFocusedId: () => {
          if (this.state.screen === 'SAVE_TENT') return this.saveTentModal.getFocusedId();
          if (this.state.screen === 'MAP') return this.mapView.getFocusedId();
          return this.menus.getFocusedId();
        },
        getDevice: () => ({
          activeDevice: this.input.getActiveDevice(),
          gamepadStyle: this.input.getGamepadStyle(),
          gamepadConnected: this.input.isGamepadConnected(),
        }),
        getTentTab: () => this.saveTentModal.getActiveTab(),
        getMapZone: () => this.mapView.getFocusZone(),
        getSettings: () => this.settings,
      };
    }

    // Listen for live AssetRegistry changes
    assetRegistry.onChange(() => {
      const eff = assetRegistry.getEffectiveAssetMode();
      this.audio.setAssetMode(eff);
      this.menus.forceRefresh();
    });

    // Startup custom pack detection:
    // Local dev probes Vite middleware (/custom-pack/manifest.json);
    // static production restores IndexedDB only (ZERO 404 network requests!).
    void this.initCustomPackStartup();
  }

  private async initCustomPackStartup(): Promise<void> {
    try {
      const metaEnv = (import.meta as ImportMeta & { env?: { DEV?: boolean } }).env;
      const isDev = Boolean(metaEnv?.DEV);
      const res = isDev
        ? await initializeCustomPack(assetRegistry)
        : await restoreCachedCustomPack(assetRegistry);
      if (res) {
        if (this.settings.render.assetMode === 'CUSTOM_PACK') {
          assetRegistry.setAssetMode('CUSTOM_PACK');
          this.audio.setAssetMode('CUSTOM_PACK');
        }
        this.menus.forceRefresh();
      }
    } catch {
      // Never block game startup on optional custom pack detection
    }
  }

  public start(): void {
    if (this.running) return;
    this.running = true;
    const now = performance.now();
    this.lastRafMs = now;
    this.lastRenderMs = now;
    this.fpsWindowStartMs = now;
    this.rafId = requestAnimationFrame(this.loop);
  }

  public dispose(): void {
    this.running = false;
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.input.dispose();
    this.audio.dispose();
    this.renderer.dispose();
    this.hud.dispose();
    this.menus.dispose();
    this.saveTentModal.dispose();
    this.mapView.dispose();
    this.debugDrawer.dispose();
    if (typeof window !== 'undefined' && window.__KRUNKED_DEBUG__) {
      delete window.__KRUNKED_DEBUG__;
      delete (window as Window & { __KRUNKED_UI_TEST__?: unknown }).__KRUNKED_UI_TEST__;
    }
  }

  // ==========================================================================
  // FIXED 60 HZ SIM LOOP + FRAME-PACED 30/60/120 FPS RENDER LOOP
  // ==========================================================================

  private readonly loop = (nowMs: number): void => {
    if (!this.running) return;
    this.rafId = requestAnimationFrame(this.loop);

    const frameDtSec = Math.min(0.1, Math.max(0, (nowMs - this.lastRafMs) / 1000));
    this.lastRafMs = nowMs;
    this.elapsedTimeSec += frameDtSec;

    // 1. Fixed 60 Hz simulation stepping
    if (this.state.screen === 'PLAYING') {
      this.accumulatorSec += frameDtSec;
      const fixedDt = PHYSICS.FIXED_DT;
      let substeps = 0;
      const maxSubsteps = 5;

      while (this.accumulatorSec >= fixedDt && substeps < maxSubsteps) {
        this.accumulatorSec -= fixedDt;
        substeps++;

        const pScreen = this.renderer.worldToScreen(this.state.player.x, this.state.player.y - 74);
        const { frame, ui } = this.input.consumeTick(pScreen.x, pScreen.y);

        if (ui.debugTogglePressed) {
          this.debugDrawer.toggle();
        }
        if (ui.pausePressed) {
          this.state.screen = 'PAUSE';
          this.accumulatorSec = 0;
          break;
        }
        if (ui.mapPressed) {
          this.state.screen = 'MAP';
          this.accumulatorSec = 0;
          break;
        }

        this.advanceSingleSimTick(frame);
      }
    } else {
      this.accumulatorSec = 0;
      const nav = this.input.consumeUiNav();
      if (nav.debugTogglePressed) {
        this.debugDrawer.toggle();
      }
      if (!this.input.isCapturingKey()) {
        if (nav.pausePressed && !nav.cancel) {
          if (this.state.screen === 'PAUSE' && this.menus.isOptionsFromTitle()) {
            this.state.screen = 'TITLE';
          } else if (
            this.state.screen === 'PAUSE' ||
            this.state.screen === 'SAVE_TENT' ||
            this.state.screen === 'MAP'
          ) {
            this.state.screen = 'PLAYING';
          } else if (
            this.state.screen === 'BOSS_RUSH_SELECT' ||
            this.state.screen === 'TIME_TRIAL_SELECT'
          ) {
            this.state.screen = 'TITLE';
          }
          this.audio.playUiCue('cancel');
        } else if (nav.mapPressed && this.state.screen === 'MAP') {
          this.state.screen = 'PLAYING';
          this.audio.playUiCue('cancel');
        } else if (this.state.screen === 'SAVE_TENT') {
          this.saveTentModal.handleNav(this.state, nav);
        } else if (this.state.screen === 'MAP') {
          this.mapView.handleNav(this.state, nav, frameDtSec);
        } else {
          this.menus.handleNav(this.state, nav);
        }
      }
    }

    // 2. Step visual particles smoothly on wall-clock dt
    const view = this.renderer.getViewBounds();
    this.particles.step(frameDtSec, this.state, view.left, view.top, view.width, view.height);

    // 3. Frame-paced render obeying targetFps (30 | 60 | 120)
    const targetFps = this.settings.render.targetFps;
    const minIntervalMs = targetFps >= 120 ? 0 : 1000 / targetFps - 1.5;
    if (nowMs - this.lastRenderMs < minIntervalMs) {
      return;
    }
    const renderDt = Math.max(0.001, (nowMs - this.lastRenderMs) / 1000);
    this.lastRenderMs = nowMs;

    // Rolling FPS telemetry
    this.fpsFrames++;
    const winMs = nowMs - this.fpsWindowStartMs;
    if (winMs >= 500) {
      this.currentFps = (this.fpsFrames * 1000) / winMs;
      this.fpsFrames = 0;
      this.fpsWindowStartMs = nowMs;
    }

    const interpAlpha =
      this.state.screen === 'PLAYING' ? Math.min(1, this.accumulatorSec / PHYSICS.FIXED_DT) : 1;

    this.renderer.render(
      this.state,
      this.prevSnapshot,
      interpAlpha,
      this.elapsedTimeSec,
      this.particles,
      this.settings.render,
    );

    // 4. Sync UI layers with active input device & controller glyph style
    const activeDevice = this.input.getActiveDevice();
    const gamepadStyle = this.input.getGamepadStyle();
    const pScreen = this.renderer.worldToScreen(this.state.player.x, this.state.player.y - 148);
    this.hud.update(this.state, this.settings.keyBindings, pScreen, renderDt, activeDevice, gamepadStyle);
    this.menus.update(
      this.state,
      this.settings,
      this.saveManager.loadSave(),
      this.buildPackStatus(),
      activeDevice,
      gamepadStyle,
    );
    this.saveTentModal.update(this.state, activeDevice, gamepadStyle);
    this.mapView.update(this.state, activeDevice, gamepadStyle);
    this.debugDrawer.update(this.state);
  };

  private advanceSingleSimTick(frame: InputFrame): void {
    this.prevSnapshot = captureSimSnapshot(this.state);
    stepSim(this.state, frame);
    const events = drainSimEvents(this.state);
    this.dispatchSimEvents(events);
  }

  private dispatchSimEvents(events: readonly SimEvent[]): void {
    if (events.length > 0) {
      this.particles.ingestEvents(events, this.state);
      this.audio.handleSimEvents(events as SimEvent[], this.state.player.x);

      let shouldSave = false;
      for (let i = 0; i < events.length; i++) {
        const t = events[i].type;
        if (t === 'save_tent_rest' || t === 'boss_defeat' || t === 'pickup' || t === 'door_transition') {
          shouldSave = true;
        }
      }
      if (shouldSave && this.state.tick - this.lastAutoSaveTick >= 30) {
        this.lastAutoSaveTick = this.state.tick;
        this.persistCampaignSave();
      }
    }
    this.syncMusic(false);
  }

  private syncMusic(force: boolean): void {
    const bossActive = Boolean(this.state.boss && this.state.boss.active && !this.state.boss.defeated);
    const bossId = bossActive && this.state.boss ? this.state.boss.id : null;
    const bossPhase = bossActive && this.state.boss ? this.state.boss.phase : 1;
    const key = `${this.state.biomeId}|${bossActive ? 1 : 0}|${bossId ?? ''}|${bossPhase}`;
    if (!force && key === this.lastMusicKey) return;
    this.lastMusicKey = key;
    this.audio.playMusicForBiome(this.state.biomeId as BiomeId, bossActive, bossId, bossPhase);
  }

  // ==========================================================================
  // GAME FLOW & SETTINGS HANDLERS
  // ==========================================================================

  private persistCampaignSave(): void {
    if (this.state.modeState.mode !== 'CAMPAIGN') return;
    try {
      const slot = serializeToSaveSlot(this.state, 0);
      this.saveManager.writeSave(slot);
    } catch {
      // Ignore during stub-only runs
    }
  }

  public startNewGame(difficulty: Difficulty = 'NORMAL'): void {
    this.audio.unlock();
    this.state = createInitialSimState({
      difficulty,
      assist: this.settings.assist,
      startScreen: 'PLAYING',
    });
    this.prevSnapshot = captureSimSnapshot(this.state);
    this.particles.clearForRoom(this.state.roomId);
    this.persistCampaignSave();
    this.syncMusic(true);
    this.menus.forceRefresh();
  }

  private continueFromSave(): void {
    this.audio.unlock();
    const save = this.saveManager.loadSave();
    if (!save) {
      this.startNewGame('NORMAL');
      return;
    }
    this.state = createInitialSimState({
      difficulty: save.difficulty,
      assist: this.settings.assist,
      startScreen: 'PLAYING',
    });
    hydrateFromSaveSlot(this.state, save);
    this.state.screen = 'PLAYING';
    this.prevSnapshot = captureSimSnapshot(this.state);
    this.particles.clearForRoom(this.state.roomId);
    this.syncMusic(true);
    this.menus.forceRefresh();
  }

  private respawnAtLastSaveTent(): void {
    const tentRoom = this.state.progression.lastSaveTentRoomId || this.state.roomId;
    loadRoom(this.state, tentRoom);
    restAtSaveTent(this.state);
    this.state.screen = 'PLAYING';
    this.prevSnapshot = captureSimSnapshot(this.state);
    this.particles.clearForRoom(this.state.roomId);
    this.syncMusic(true);
  }

  private launchBossRush(bossId?: BossId): void {
    this.audio.unlock();
    if (this.state.screen === 'TITLE' || this.state.screen === 'BOSS_RUSH_SELECT') {
      this.state = createInitialSimState({
        difficulty: this.state.difficulty,
        assist: this.settings.assist,
        startScreen: 'PLAYING',
      });
    }
    startBossRush(this.state, bossId);
    this.state.screen = 'PLAYING';
    this.prevSnapshot = captureSimSnapshot(this.state);
    this.particles.clearForRoom(this.state.roomId);
    this.syncMusic(true);
  }

  private launchTimeTrial(trialId: string): void {
    this.audio.unlock();
    if (this.state.screen === 'TITLE' || this.state.screen === 'TIME_TRIAL_SELECT') {
      this.state = createInitialSimState({
        difficulty: this.state.difficulty,
        assist: this.settings.assist,
        startScreen: 'PLAYING',
      });
    }
    startTimeTrial(this.state, trialId);
    this.state.screen = 'PLAYING';
    this.prevSnapshot = captureSimSnapshot(this.state);
    this.particles.clearForRoom(this.state.roomId);
    this.syncMusic(true);
  }

  private applySettingsPatch(patch: {
    render?: Partial<PersistedSettings['render']>;
    audio?: Partial<PersistedSettings['audio']>;
    assist?: Partial<PersistedSettings['assist']>;
    keyBindings?: PersistedSettings['keyBindings'];
  }): void {
    if (patch.render) {
      this.settings.render = { ...this.settings.render, ...patch.render };
    }
    if (patch.audio) {
      this.settings.audio = { ...this.settings.audio, ...patch.audio };
      this.audio.applySettings(this.settings.audio);
    }
    if (patch.assist) {
      this.settings.assist = { ...this.settings.assist, ...patch.assist };
      applyAssistSettings(this.state, this.settings.assist);
    }
    if (patch.keyBindings) {
      this.settings.keyBindings = patch.keyBindings;
      this.input.setBindings(patch.keyBindings);
    }
    this.saveManager.writeSettings(this.settings);
    this.menus.forceRefresh();
  }

  private async setAssetMode(mode: AssetMode): Promise<void> {
    const applied = assetRegistry.setAssetMode(mode);
    this.settings.render.assetMode = applied;
    this.audio.setAssetMode(applied);
    this.saveManager.writeSettings(this.settings);
    this.packNotice =
      mode === 'CUSTOM_PACK' && applied !== 'CUSTOM_PACK'
        ? 'No Custom Pack loaded yet — click LOAD CUSTOM PACK and choose .krunked-dweller-assets.'
        : '';
    this.menus.forceRefresh();
  }

  private async handleCustomPackFolder(files: FileList): Promise<void> {
    try {
      this.packNotice = 'Loading Custom Pack...';
      this.menus.forceRefresh();
      const res = await loadCustomPackFromDirectory(files, assetRegistry);
      assetRegistry.setAssetMode('CUSTOM_PACK');
      this.settings.render.assetMode = 'CUSTOM_PACK';
      this.audio.setAssetMode('CUSTOM_PACK');
      this.saveManager.writeSettings(this.settings);
      this.packNotice = res.warning
        ? res.warning
        : `Custom Pack loaded (${res.blobCount} files${res.persisted ? ', cached in browser' : ''}).`;
    } catch (err: unknown) {
      this.packNotice = err instanceof Error ? err.message : 'Failed to load Custom Pack.';
    }
    this.menus.forceRefresh();
  }

  private async handleClearCustomPack(): Promise<void> {
    await clearCachedPack(assetRegistry);
    this.settings.render.assetMode = 'BUILTIN';
    this.audio.setAssetMode('BUILTIN');
    this.saveManager.writeSettings(this.settings);
    this.packNotice = 'Cleared cached Custom Pack. Reverted to Built-In Storybook Art.';
    this.menus.forceRefresh();
  }

  private buildPackStatus(): CustomPackStatus {
    const available = assetRegistry.isCustomPackAvailable();
    const eff = assetRegistry.getEffectiveAssetMode();
    const manifest = assetRegistry.getCustomPackManifest();
    const origin = assetRegistry.getCustomPackOrigin();
    let summaryText = 'Built-In Storybook Art';
    if (available && manifest) {
      const tag = origin === 'dev-server' ? 'Local Pack' : origin === 'indexeddb' ? 'Cached Pack' : 'Loaded Pack';
      summaryText =
        eff === 'CUSTOM_PACK'
          ? `Active: ${tag} (${manifest.counts.textures} sheets, ${manifest.counts.sfx} SFX)`
          : `Built-In Active · ${tag} Ready`;
    }
    return {
      mode: assetRegistry.getAssetMode(),
      effectiveMode: eff,
      available,
      origin: origin ?? null,
      summaryText,
      notice: this.packNotice || undefined,
    };
  }

  // ==========================================================================
  // DEBUG BRIDGE (window.__KRUNKED_DEBUG__)
  // ==========================================================================

  private buildDebugBridge(): DebugBridge {
    return {
      getState: () => this.state,
      getHash: () => hashSimState(this.state),
      getMetrics: () => ({
        fps: this.currentFps,
        targetFps: this.settings.render.targetFps,
        simHz: PHYSICS.SIM_HZ,
        tick: this.state.tick,
        roomId: this.state.roomId,
        biomeId: this.state.biomeId,
        assetMode: assetRegistry.getEffectiveAssetMode(),
        customPackReady: assetRegistry.isCustomPackAvailable(),
        entityCount:
          1 +
          this.state.enemies.filter((e) => e.alive).length +
          (this.state.boss && this.state.boss.active && !this.state.boss.defeated ? 1 : 0) +
          this.state.vessels.length +
          this.state.projectiles.length +
          this.state.bubbles.length,
        hash: hashSimState(this.state),
      }),
      stepTicks: (ticks: number, input?: Partial<InputFrame>) => {
        const count = Math.max(0, Math.min(3600, Math.floor(ticks)));
        const frame: InputFrame = { ...createEmptyInputFrame(), ...(input ?? {}) };
        for (let i = 0; i < count; i++) {
          this.advanceSingleSimTick(frame);
        }
        this.renderer.render(
          this.state,
          this.prevSnapshot,
          1,
          this.elapsedTimeSec,
          this.particles,
          this.settings.render,
        );
        return hashSimState(this.state);
      },
      warpToRoom: (roomId: string, spawnX?: number, spawnY?: number) => {
        loadRoom(this.state, roomId, spawnX, spawnY);
        this.state.screen = 'PLAYING';
        this.prevSnapshot = captureSimSnapshot(this.state);
        this.particles.clearForRoom(this.state.roomId);
        this.syncMusic(false);
      },
      warpToBoss: (bossId: BossId) => {
        const def = getBossDef(bossId);
        if (def) {
          loadRoom(this.state, def.roomId);
          this.state.screen = 'PLAYING';
          this.prevSnapshot = captureSimSnapshot(this.state);
          this.particles.clearForRoom(this.state.roomId);
          this.syncMusic(true);
        }
      },
      grantAllAbilities: () => {
        grantAllAbilities(this.state);
      },
      grantAbility: (ability: AbilityId) => {
        grantAbility(this.state, ability);
      },
      grantAllTrinkets: () => {
        grantAllTrinkets(this.state);
      },
      equipTrinket: (trinketId: TrinketId) => {
        if ((this.state.player.ownedTrinkets[trinketId] ?? 0) === 0) {
          this.state.player.ownedTrinkets[trinketId] = 1;
        }
        return toggleEquipTrinket(this.state, trinketId);
      },
      grantSparks: (amount: number) => {
        this.state.player.sparks = Math.max(0, this.state.player.sparks + amount);
      },
      grantFeathers: (count: number) => {
        this.state.progression.goldenFeathers = Math.max(
          0,
          Math.min(7, this.state.progression.goldenFeathers + count),
        );
      },
      setGodMode: (enabled: boolean) => {
        this.state.player.godMode = enabled;
      },
      setTargetFps: (fps: TargetFps) => {
        this.applySettingsPatch({ render: { targetFps: fps } });
      },
      setDifficulty: (difficulty: Difficulty) => {
        applyDifficultyScaling(this.state, difficulty);
      },
      setAssetMode: async (mode: AssetMode) => {
        await this.setAssetMode(mode);
      },
      startNewGame: (difficulty?: Difficulty) => {
        this.startNewGame(difficulty ?? 'NORMAL');
      },
      startBossRush: (bossId?: BossId) => {
        this.launchBossRush(bossId);
      },
      startTimeTrial: (trialId: string) => {
        this.launchTimeTrial(trialId);
      },
      damageBoss: (amount: number) => {
        if (this.state.boss && this.state.boss.active && !this.state.boss.defeated) {
          this.state.boss.hp = Math.max(0, this.state.boss.hp - amount);
          this.state.boss.hitFlashTicks = PHYSICS.HIT_FLASH_TICKS;
        }
      },
      openScreen: (screen: ScreenState) => {
        this.state.screen = screen;
        this.menus.forceRefresh();
      },
      toggleDebugDrawer: () => {
        this.debugDrawer.toggle();
      },
      resetSave: () => {
        this.saveManager.deleteSave();
        this.menus.forceRefresh();
      },
    };
  }
}
