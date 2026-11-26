/**
 * Krunked Dweller — Gothic Storybook Menu Views
 *
 * Covers Title Screen (+ Custom Pack Control Bar & Folder Picker), Pause & Options
 * (Video/Frame Pacing/Asset Mode/Audio/Assist/Keybinds), Boss Rush Selector,
 * Time Trial Selector, Game Over, and Victory / Credits.
 */

import type {
  AssetMode,
  AssistSettings,
  AudioSettings,
  BossId,
  CameraZoom,
  Difficulty,
  KeyBindings,
  PersistedSettings,
  SaveSlotData,
  ScreenState,
  SimState,
  TargetFps,
} from '../contracts/index.ts';
import { DEFAULT_KEY_BINDINGS } from '../contracts/index.ts';
import { BOSSES } from '../data/bosses.ts';
import { TIME_TRIALS } from '../data/shopAndMail.ts';
import { TRINKETS } from '../data/trinkets.ts';
import { getBiome } from '../data/biomes.ts';
import { getRoom, ROOMS } from '../data/world.ts';
import { formatKeyCode, type BindableAction } from '../input/InputManager.ts';
import { ensureStorybookUiStyles, formatClockTicks } from './HudOverlay.ts';

export interface CustomPackStatus {
  mode: AssetMode;
  effectiveMode: AssetMode;
  available: boolean;
  origin: string | null;
  summaryText: string;
  notice?: string;
}

export interface MenuCallbacks {
  onContinue: () => void;
  onNewGame: (difficulty: Difficulty) => void;
  onResume: () => void;
  onOpenScreen: (screen: ScreenState) => void;
  onSaveAndQuit: () => void;
  onRetrySaveTent: () => void;
  onDifficultyChange: (difficulty: Difficulty) => void;
  onSettingsChange: (patch: {
    render?: Partial<PersistedSettings['render']>;
    audio?: Partial<AudioSettings>;
    assist?: Partial<AssistSettings>;
    keyBindings?: KeyBindings;
  }) => void;
  onSetAssetMode: (mode: AssetMode) => void;
  onLoadCustomPackFiles: (files: FileList) => void;
  onClearCustomPack: () => void;
  onStartKeyCapture: (action: BindableAction, onCaptured: (code: string) => void) => void;
  onStartBossRush: (bossId?: BossId) => void;
  onStartTimeTrial: (trialId: string) => void;
}

const ACTION_LABELS: ReadonlyArray<readonly [BindableAction, string]> = [
  ['left', 'Move Left'],
  ['right', 'Move Right'],
  ['up', 'Look / Climb Up'],
  ['down', 'Crouch / Slam'],
  ['jump', 'Jump / Hover / Soar'],
  ['attack', 'Matchstick Slash'],
  ['slide', 'Slide Dodge'],
  ['slingshot', 'Matchstick Slingshot'],
  ['special', 'Flaming Vessel / Torpedo'],
  ['heal', 'Oil Vial Heal'],
  ['interact', 'Interact / Rest'],
  ['map', 'Kingdom Map'],
  ['pause', 'Pause / Menu'],
];

type OptionsTab = 'GAME' | 'VIDEO' | 'AUDIO' | 'ASSIST' | 'KEYS';

export class MenuViews {
  private readonly root: HTMLDivElement;
  private readonly cb: MenuCallbacks;
  private selectedDifficulty: Difficulty = 'NORMAL';
  private activeOptionsTab: OptionsTab = 'GAME';
  private openedOptionsFromTitle = false;
  private capturingAction: BindableAction | null = null;
  private lastRenderKey = '';

  // Persistent hidden folder-picker input
  private readonly folderInput: HTMLInputElement;

  constructor(parent: HTMLElement, callbacks: MenuCallbacks) {
    ensureStorybookUiStyles();
    this.cb = callbacks;

    this.root = document.createElement('div');
    this.root.style.position = 'absolute';
    this.root.style.inset = '0';
    this.root.style.display = 'none';
    this.root.style.alignItems = 'center';
    this.root.style.justifyContent = 'center';
    this.root.style.pointerEvents = 'auto';

    this.folderInput = document.createElement('input');
    this.folderInput.type = 'file';
    this.folderInput.multiple = true;
    this.folderInput.setAttribute('webkitdirectory', '');
    this.folderInput.setAttribute('directory', '');
    this.folderInput.style.display = 'none';
    this.folderInput.addEventListener('change', () => {
      if (this.folderInput.files && this.folderInput.files.length > 0) {
        this.cb.onLoadCustomPackFiles(this.folderInput.files);
      }
      this.folderInput.value = '';
    });
    parent.appendChild(this.folderInput);
    parent.appendChild(this.root);
  }

  public openOptionsFromTitle(): void {
    this.openedOptionsFromTitle = true;
    this.activeOptionsTab = 'VIDEO';
    this.lastRenderKey = '';
    this.cb.onOpenScreen('PAUSE');
  }

  public isOptionsFromTitle(): boolean {
    return this.openedOptionsFromTitle;
  }

  public forceRefresh(): void {
    this.lastRenderKey = '';
  }

  public update(
    state: SimState,
    settings: PersistedSettings,
    existingSave: SaveSlotData | null,
    packStatus: CustomPackStatus,
  ): void {
    const s = state.screen;
    const isMenuScreen =
      s === 'TITLE' ||
      s === 'PAUSE' ||
      s === 'BOSS_RUSH_SELECT' ||
      s === 'TIME_TRIAL_SELECT' ||
      s === 'GAME_OVER' ||
      s === 'VICTORY';

    if (!isMenuScreen) {
      this.root.style.display = 'none';
      this.openedOptionsFromTitle = false;
      this.capturingAction = null;
      this.lastRenderKey = '';
      return;
    }

    this.root.style.display = 'flex';
    const key = JSON.stringify({
      s,
      diff: this.selectedDifficulty,
      stateDiff: state.difficulty,
      tab: this.activeOptionsTab,
      fromTitle: this.openedOptionsFromTitle,
      cap: this.capturingAction,
      hasSave: Boolean(existingSave),
      saveTick: existingSave?.updatedAt ?? 0,
      pack: packStatus,
      render: settings.render,
      audio: settings.audio,
      assist: settings.assist,
      keys: settings.keyBindings,
      bosses: state.progression.defeatedBosses.length,
      feathers: state.progression.goldenFeathers,
      spirits: state.progression.spiritsCollected,
      family: state.progression.rescuedFamily.length,
      visited: state.progression.visitedRooms.length,
      igt: s === 'VICTORY' ? state.modeState.speedrunTicks : 0,
      rushBest: s === 'BOSS_RUSH_SELECT' ? state.progression.bossRushBestMs : null,
      trialBest: s === 'TIME_TRIAL_SELECT' ? state.progression.timeTrialBestMs : null,
    });

    if (key === this.lastRenderKey) return;
    this.lastRenderKey = key;

    switch (s) {
      case 'TITLE':
        this.renderTitle(existingSave, packStatus);
        break;
      case 'PAUSE':
        this.renderPauseOptions(state, settings, packStatus);
        break;
      case 'BOSS_RUSH_SELECT':
        this.renderBossRushSelect(state);
        break;
      case 'TIME_TRIAL_SELECT':
        this.renderTimeTrialSelect(state);
        break;
      case 'GAME_OVER':
        this.renderGameOver(state);
        break;
      case 'VICTORY':
        this.renderVictory(state);
        break;
      default:
        break;
    }
  }

  private renderTitle(save: SaveSlotData | null, pack: CustomPackStatus): void {
    this.root.style.background =
      'radial-gradient(ellipse at 50% 34%, rgba(28, 22, 42, 0.56) 0%, rgba(8, 7, 13, 0.88) 76%)';
    this.root.innerHTML = '';

    const wrap = document.createElement('div');
    wrap.style.display = 'flex';
    wrap.style.flexDirection = 'column';
    wrap.style.alignItems = 'center';
    wrap.style.gap = '18px';
    wrap.style.maxWidth = '640px';
    wrap.style.width = '92vw';
    wrap.style.padding = '28px 34px';
    wrap.className = 'kd-panel';

    // Gothic Title Emblem
    const emblem = document.createElement('div');
    emblem.style.textAlign = 'center';
    emblem.innerHTML = `
      <div style="font-size:11px;letter-spacing:0.32em;color:#c9a972;text-transform:uppercase;margin-bottom:6px;">
        A Dark Fairy-Tale Metroidvania
      </div>
      <h1 style="margin:0;font-size:clamp(34px,5.2vw,52px);letter-spacing:0.12em;color:#f7ead0;text-shadow:0 4px 20px rgba(244,164,66,0.35),0 2px 4px #000;font-weight:700;">
        KRUNKED DWELLER
      </h1>
      <div style="margin:10px auto 0;width:240px;height:2px;background:linear-gradient(90deg,transparent,#f4b44e,transparent);"></div>
      <div style="margin-top:7px;font-size:13px;font-style:italic;color:#bda98b;">
        Carry the matchstick flame through fifteen shadowed realms to bring your kin home.
      </div>
    `;
    wrap.appendChild(emblem);

    // Primary Action Column
    const actions = document.createElement('div');
    actions.style.display = 'flex';
    actions.style.flexDirection = 'column';
    actions.style.gap = '9px';
    actions.style.width = '100%';
    actions.style.maxWidth = '380px';

    if (save) {
      const roomName = getRoom(save.roomId)?.name ?? save.roomId;
      const contBtn = document.createElement('button');
      contBtn.className = 'kd-btn kd-btn-primary';
      contBtn.innerHTML = `CONTINUE <span style="display:block;font-size:11px;font-weight:400;opacity:0.9;">${roomName} · ${save.difficulty} · 🪶 ${save.progression.goldenFeathers}/7</span>`;
      contBtn.onclick = () => this.cb.onContinue();
      actions.appendChild(contBtn);
    }

    // Difficulty selector + New Game
    const newRow = document.createElement('div');
    newRow.style.display = 'flex';
    newRow.style.flexDirection = 'column';
    newRow.style.gap = '6px';
    newRow.style.padding = '10px 12px';
    newRow.style.background = 'rgba(10, 9, 16, 0.55)';
    newRow.style.border = '1px solid rgba(216,177,108,0.28)';
    newRow.style.borderRadius = '5px';

    const diffRow = document.createElement('div');
    diffRow.style.display = 'flex';
    diffRow.style.justifyContent = 'center';
    diffRow.style.gap = '6px';
    for (const d of ['EASY', 'NORMAL', 'HARD'] as const) {
      const b = document.createElement('button');
      b.className = `kd-btn kd-btn-sm ${this.selectedDifficulty === d ? 'kd-btn-active' : ''}`;
      b.textContent = d;
      b.onclick = () => {
        this.selectedDifficulty = d;
        this.lastRenderKey = '';
        this.renderTitle(save, pack);
      };
      diffRow.appendChild(b);
    }

    const newBtn = document.createElement('button');
    newBtn.className = save ? 'kd-btn' : 'kd-btn kd-btn-primary';
    newBtn.textContent = `NEW GAME (${this.selectedDifficulty})`;
    newBtn.onclick = () => this.cb.onNewGame(this.selectedDifficulty);
    newRow.append(diffRow, newBtn);
    actions.appendChild(newRow);

    // Secondary modes row
    const modeRow = document.createElement('div');
    modeRow.style.display = 'grid';
    modeRow.style.gridTemplateColumns = '1fr 1fr 1fr';
    modeRow.style.gap = '8px';

    const rushBtn = document.createElement('button');
    rushBtn.className = 'kd-btn kd-btn-sm';
    rushBtn.textContent = 'BOSS RUSH';
    rushBtn.onclick = () => this.cb.onOpenScreen('BOSS_RUSH_SELECT');

    const trialBtn = document.createElement('button');
    trialBtn.className = 'kd-btn kd-btn-sm';
    trialBtn.textContent = 'TIME TRIALS';
    trialBtn.onclick = () => this.cb.onOpenScreen('TIME_TRIAL_SELECT');

    const optBtn = document.createElement('button');
    optBtn.className = 'kd-btn kd-btn-sm';
    optBtn.textContent = 'OPTIONS';
    optBtn.onclick = () => this.openOptionsFromTitle();

    modeRow.append(rushBtn, trialBtn, optBtn);
    actions.appendChild(modeRow);
    wrap.appendChild(actions);

    // Custom Pack Control Bar
    wrap.appendChild(this.buildCustomPackBar(pack));

    this.root.appendChild(wrap);
  }

  private buildCustomPackBar(pack: CustomPackStatus): HTMLDivElement {
    const bar = document.createElement('div');
    bar.style.width = '100%';
    bar.style.padding = '11px 14px';
    bar.style.background = 'rgba(10, 9, 15, 0.72)';
    bar.style.border = '1px solid rgba(216, 177, 108, 0.34)';
    bar.style.borderRadius = '5px';
    bar.style.display = 'flex';
    bar.style.flexDirection = 'column';
    bar.style.gap = '8px';

    const top = document.createElement('div');
    top.style.display = 'flex';
    top.style.justifyContent = 'space-between';
    top.style.alignItems = 'center';
    top.style.flexWrap = 'wrap';
    top.style.gap = '8px';

    const label = document.createElement('span');
    label.style.fontSize = '11px';
    label.style.letterSpacing = '0.1em';
    label.style.color = '#d3be97';
    label.textContent = 'VISUAL & AUDIO ASSET PACK';

    const badge = document.createElement('span');
    badge.className = 'kd-badge';
    badge.style.borderColor = pack.available ? 'rgba(126, 212, 148, 0.55)' : 'rgba(216, 177, 108, 0.36)';
    badge.style.color = pack.effectiveMode === 'CUSTOM_PACK' ? '#a6f0b8' : '#f2dfb8';
    badge.textContent = pack.summaryText;
    top.append(label, badge);

    const controls = document.createElement('div');
    controls.style.display = 'flex';
    controls.style.flexWrap = 'wrap';
    controls.style.gap = '7px';

    const builtinBtn = document.createElement('button');
    builtinBtn.className = `kd-btn kd-btn-sm ${pack.effectiveMode === 'BUILTIN' ? 'kd-btn-active' : ''}`;
    builtinBtn.textContent = 'USE BUILT-IN ART';
    builtinBtn.onclick = () => this.cb.onSetAssetMode('BUILTIN');

    const customBtn = document.createElement('button');
    customBtn.className = `kd-btn kd-btn-sm ${pack.effectiveMode === 'CUSTOM_PACK' ? 'kd-btn-active' : ''}`;
    customBtn.textContent = 'USE CUSTOM PACK';
    customBtn.disabled = !pack.available;
    customBtn.title = pack.available
      ? 'Switch live to your extracted local Custom Pack'
      : 'Load an extracted .krunked-dweller-assets folder first';
    customBtn.onclick = () => this.cb.onSetAssetMode('CUSTOM_PACK');

    const loadBtn = document.createElement('button');
    loadBtn.className = 'kd-btn kd-btn-sm';
    loadBtn.textContent = 'LOAD CUSTOM PACK';
    loadBtn.onclick = () => this.folderInput.click();

    controls.append(builtinBtn, customBtn, loadBtn);

    if (pack.available && (pack.origin === 'folder' || pack.origin === 'indexeddb')) {
      const clearBtn = document.createElement('button');
      clearBtn.className = 'kd-btn kd-btn-sm';
      clearBtn.textContent = 'CLEAR PACK';
      clearBtn.onclick = () => this.cb.onClearCustomPack();
      controls.appendChild(clearBtn);
    }

    bar.append(top, controls);

    if (pack.notice) {
      const msg = document.createElement('div');
      msg.style.fontSize = '11px';
      msg.style.color = '#f4b96e';
      msg.textContent = pack.notice;
      bar.appendChild(msg);
    }

    return bar;
  }

  private renderPauseOptions(
    state: SimState,
    settings: PersistedSettings,
    pack: CustomPackStatus,
  ): void {
    this.root.style.background = 'rgba(7, 6, 12, 0.78)';
    this.root.innerHTML = '';

    const modal = document.createElement('div');
    modal.className = 'kd-panel';
    modal.style.width = 'min(760px, 94vw)';
    modal.style.maxHeight = '88vh';
    modal.style.display = 'flex';
    modal.style.flexDirection = 'column';
    modal.style.overflow = 'hidden';

    // Header
    const header = document.createElement('div');
    header.style.display = 'flex';
    header.style.justifyContent = 'space-between';
    header.style.alignItems = 'center';
    header.style.padding = '14px 20px';
    header.style.borderBottom = '1px solid rgba(216,177,108,0.3)';
    header.innerHTML = `<div style="font-size:20px;letter-spacing:0.12em;font-weight:700;">${
      this.openedOptionsFromTitle ? 'OPTIONS' : 'PAUSED & OPTIONS'
    }</div>`;

    const closeBtn = document.createElement('button');
    closeBtn.className = 'kd-btn kd-btn-sm kd-btn-primary';
    closeBtn.textContent = this.openedOptionsFromTitle ? 'BACK TO TITLE' : 'RESUME';
    closeBtn.onclick = () => {
      if (this.openedOptionsFromTitle) {
        this.openedOptionsFromTitle = false;
        this.cb.onOpenScreen('TITLE');
      } else {
        this.cb.onResume();
      }
    };
    header.appendChild(closeBtn);
    modal.appendChild(header);

    // Tabs
    const tabs: Array<[OptionsTab, string]> = [
      ['GAME', 'Game'],
      ['VIDEO', 'Video & Assets'],
      ['AUDIO', 'Audio'],
      ['ASSIST', 'Assist Mode'],
      ['KEYS', 'Keybinds'],
    ];
    const tabBar = document.createElement('div');
    tabBar.style.display = 'flex';
    tabBar.style.gap = '6px';
    tabBar.style.padding = '10px 20px';
    tabBar.style.borderBottom = '1px solid rgba(216,177,108,0.22)';
    tabBar.style.flexWrap = 'wrap';
    for (const [id, label] of tabs) {
      if (this.openedOptionsFromTitle && id === 'GAME') continue;
      const tb = document.createElement('button');
      tb.className = `kd-btn kd-btn-sm ${this.activeOptionsTab === id ? 'kd-btn-active' : ''}`;
      tb.textContent = label;
      tb.onclick = () => {
        this.activeOptionsTab = id;
        this.capturingAction = null;
        this.lastRenderKey = '';
        this.renderPauseOptions(state, settings, pack);
      };
      tabBar.appendChild(tb);
    }
    modal.appendChild(tabBar);

    const body = document.createElement('div');
    body.style.padding = '18px 22px';
    body.style.overflowY = 'auto';
    body.style.display = 'flex';
    body.style.flexDirection = 'column';
    body.style.gap = '14px';

    if (this.activeOptionsTab === 'GAME') {
      body.appendChild(this.buildGameTab(state));
    } else if (this.activeOptionsTab === 'VIDEO') {
      body.appendChild(this.buildVideoTab(settings, pack));
    } else if (this.activeOptionsTab === 'AUDIO') {
      body.appendChild(this.buildAudioTab(settings));
    } else if (this.activeOptionsTab === 'ASSIST') {
      body.appendChild(this.buildAssistTab(settings));
    } else {
      body.appendChild(this.buildKeysTab(settings));
    }

    modal.appendChild(body);
    this.root.appendChild(modal);
  }

  private buildGameTab(state: SimState): HTMLElement {
    const wrap = document.createElement('div');
    wrap.style.display = 'flex';
    wrap.style.flexDirection = 'column';
    wrap.style.gap = '12px';

    const room = getRoom(state.roomId);
    const biome = getBiome(state.biomeId);
    const bName = biome?.name ?? state.biomeId;
    const rName = room?.name ?? state.roomId;
    const locLabel = rName.toLowerCase().startsWith(bName.toLowerCase()) ? rName : `${bName} — ${rName}`;
    const info = document.createElement('div');
    info.style.fontSize = '13px';
    info.style.color = '#cbb99b';
    info.textContent = `Current Location: ${locLabel} · 🪶 ${state.progression.goldenFeathers}/7 · Bosses ${state.progression.defeatedBosses.length}/13`;
    wrap.appendChild(info);

    // Live Difficulty Switch
    const diffRow = this.makeSettingRow('Difficulty (Live Scaling)', () => {
      const box = document.createElement('div');
      box.style.display = 'flex';
      box.style.gap = '6px';
      for (const d of ['EASY', 'NORMAL', 'HARD'] as const) {
        const b = document.createElement('button');
        b.className = `kd-btn kd-btn-sm ${state.difficulty === d ? 'kd-btn-active' : ''}`;
        b.textContent = d;
        b.onclick = () => this.cb.onDifficultyChange(d);
        box.appendChild(b);
      }
      return box;
    });
    wrap.appendChild(diffRow);

    const btnRow = document.createElement('div');
    btnRow.style.display = 'flex';
    btnRow.style.gap = '10px';
    btnRow.style.flexWrap = 'wrap';
    btnRow.style.marginTop = '8px';

    const mapBtn = document.createElement('button');
    mapBtn.className = 'kd-btn';
    mapBtn.textContent = 'KINGDOM MAP';
    mapBtn.onclick = () => this.cb.onOpenScreen('MAP');

    const saveQuitBtn = document.createElement('button');
    saveQuitBtn.className = 'kd-btn';
    saveQuitBtn.textContent = state.modeState.mode === 'CAMPAIGN' ? 'SAVE & RETURN TO TITLE' : 'RETURN TO TITLE';
    saveQuitBtn.onclick = () => this.cb.onSaveAndQuit();

    btnRow.append(mapBtn, saveQuitBtn);
    wrap.appendChild(btnRow);
    return wrap;
  }

  private buildVideoTab(settings: PersistedSettings, pack: CustomPackStatus): HTMLElement {
    const wrap = document.createElement('div');
    wrap.style.display = 'flex';
    wrap.style.flexDirection = 'column';
    wrap.style.gap = '12px';

    wrap.appendChild(
      this.makeSettingRow('Frame Pacing Target FPS (60 Hz Sim Decoupled)', () => {
        const box = document.createElement('div');
        box.style.display = 'flex';
        box.style.gap = '6px';
        for (const fps of [30, 60, 120] as TargetFps[]) {
          const b = document.createElement('button');
          b.className = `kd-btn kd-btn-sm ${settings.render.targetFps === fps ? 'kd-btn-active' : ''}`;
          b.textContent = `${fps} FPS`;
          b.onclick = () => this.cb.onSettingsChange({ render: { targetFps: fps } });
          box.appendChild(b);
        }
        return box;
      }),
    );

    wrap.appendChild(
      this.makeSettingRow('Classic 60 Snap (Disable Sub-Tick Interpolation)', () => {
        const b = document.createElement('button');
        b.className = `kd-btn kd-btn-sm ${settings.render.classicSnap60 ? 'kd-btn-active' : ''}`;
        b.textContent = settings.render.classicSnap60 ? 'ENABLED' : 'SMOOTH INTERP';
        b.onclick = () =>
          this.cb.onSettingsChange({ render: { classicSnap60: !settings.render.classicSnap60 } });
        return b;
      }),
    );

    wrap.appendChild(this.buildCustomPackBar(pack));
    return wrap;
  }

  private buildAudioTab(settings: PersistedSettings): HTMLElement {
    const wrap = document.createElement('div');
    wrap.style.display = 'flex';
    wrap.style.flexDirection = 'column';
    wrap.style.gap = '11px';

    wrap.appendChild(
      this.makeSettingRow('Audio Output', () => {
        const b = document.createElement('button');
        b.className = `kd-btn kd-btn-sm ${settings.audio.muted ? 'kd-btn-active' : ''}`;
        b.textContent = settings.audio.muted ? 'MUTED' : 'UNMUTED';
        b.onclick = () => this.cb.onSettingsChange({ audio: { muted: !settings.audio.muted } });
        return b;
      }),
    );

    const channels: Array<[keyof Omit<AudioSettings, 'muted'>, string]> = [
      ['master', 'Master Volume'],
      ['sfx', 'Sound Effects (SFX)'],
      ['music', 'Chamber Music'],
      ['ambient', 'Ambient Wind & Caves'],
      ['voices', 'Voices & Chimes'],
    ];

    for (const [key, label] of channels) {
      wrap.appendChild(
        this.makeSliderRow(label, settings.audio[key], 0, 1, 0.05, `${Math.round(settings.audio[key] * 100)}%`, (v) => {
          this.cb.onSettingsChange({ audio: { [key]: v } });
        }),
      );
    }

    return wrap;
  }

  private buildAssistTab(settings: PersistedSettings): HTMLElement {
    const wrap = document.createElement('div');
    wrap.style.display = 'flex';
    wrap.style.flexDirection = 'column';
    wrap.style.gap = '10px';
    const a = settings.assist;

    wrap.appendChild(
      this.makeSliderRow('Attack Multiplier', a.attackMultiplier, 0.75, 2.0, 0.05, `${a.attackMultiplier.toFixed(2)}x`, (v) => {
        this.cb.onSettingsChange({ assist: { attackMultiplier: v } });
      }),
    );
    wrap.appendChild(
      this.makeSliderRow('Damage Received', a.damageReceivedMultiplier, 0.25, 1.5, 0.05, `${a.damageReceivedMultiplier.toFixed(2)}x`, (v) => {
        this.cb.onSettingsChange({ assist: { damageReceivedMultiplier: v } });
      }),
    );
    wrap.appendChild(
      this.makeSettingRow('Extra Max Health (+40 Flame HP)', () =>
        this.makeToggleBtn(a.extraMaxHealth, () => this.cb.onSettingsChange({ assist: { extraMaxHealth: !a.extraMaxHealth } })),
      ),
    );
    wrap.appendChild(
      this.makeSettingRow('Oil Vial Healing Mode', () => {
        const box = document.createElement('div');
        box.style.display = 'flex';
        box.style.gap = '6px';
        for (const m of ['DEFAULT', 'HOLD_TO_HEAL'] as const) {
          const b = document.createElement('button');
          b.className = `kd-btn kd-btn-sm ${a.healingMode === m ? 'kd-btn-active' : ''}`;
          b.textContent = m === 'DEFAULT' ? 'ACTIVE-RELOAD' : 'HOLD TO HEAL';
          b.onclick = () => this.cb.onSettingsChange({ assist: { healingMode: m } });
          box.appendChild(b);
        }
        return box;
      }),
    );
    wrap.appendChild(
      this.makeSettingRow('Photosensitive Mode (Soften Flashes)', () =>
        this.makeToggleBtn(a.photosensitiveMode, () =>
          this.cb.onSettingsChange({ assist: { photosensitiveMode: !a.photosensitiveMode } }),
        ),
      ),
    );
    wrap.appendChild(
      this.makeSliderRow('Screen Shake', a.screenShake, 0, 1, 0.1, `${Math.round(a.screenShake * 100)}%`, (v) => {
        this.cb.onSettingsChange({ assist: { screenShake: v } });
      }),
    );
    wrap.appendChild(
      this.makeSettingRow('Camera Zoom', () => {
        const box = document.createElement('div');
        box.style.display = 'flex';
        box.style.gap = '6px';
        for (const z of [0.85, 1.0, 1.15] as CameraZoom[]) {
          const b = document.createElement('button');
          b.className = `kd-btn kd-btn-sm ${a.cameraZoom === z ? 'kd-btn-active' : ''}`;
          b.textContent = `${z.toFixed(2)}x`;
          b.onclick = () => this.cb.onSettingsChange({ assist: { cameraZoom: z } });
          box.appendChild(b);
        }
        return box;
      }),
    );
    wrap.appendChild(
      this.makeSettingRow('Show Mini-Map', () =>
        this.makeToggleBtn(a.showMinimap, () => this.cb.onSettingsChange({ assist: { showMinimap: !a.showMinimap } })),
      ),
    );
    wrap.appendChild(
      this.makeSettingRow('Speedrun Split Timer', () =>
        this.makeToggleBtn(a.speedrunMode, () => this.cb.onSettingsChange({ assist: { speedrunMode: !a.speedrunMode } })),
      ),
    );

    return wrap;
  }

  private buildKeysTab(settings: PersistedSettings): HTMLElement {
    const wrap = document.createElement('div');
    wrap.style.display = 'flex';
    wrap.style.flexDirection = 'column';
    wrap.style.gap = '7px';

    for (const [action, label] of ACTION_LABELS) {
      const codes = settings.keyBindings[action];
      const row = this.makeSettingRow(label, () => {
        const box = document.createElement('div');
        box.style.display = 'flex';
        box.style.alignItems = 'center';
        box.style.gap = '8px';

        const cur = document.createElement('span');
        cur.style.fontSize = '12px';
        cur.style.color = '#f0dbb2';
        cur.textContent = Array.from(new Set(codes.map(formatKeyCode))).join(' / ');

        const btn = document.createElement('button');
        btn.className = `kd-btn kd-btn-sm ${this.capturingAction === action ? 'kd-btn-primary' : ''}`;
        btn.textContent = this.capturingAction === action ? 'PRESS KEY...' : 'REBIND';
        btn.onclick = () => {
          this.capturingAction = action;
          this.lastRenderKey = '';
          this.cb.onStartKeyCapture(action, (newCode) => {
            this.capturingAction = null;
            const nextBindings: KeyBindings = { ...settings.keyBindings };
            const rest = nextBindings[action].slice(1).filter((c) => c !== newCode);
            nextBindings[action] = [newCode, ...rest];
            this.cb.onSettingsChange({ keyBindings: nextBindings });
          });
        };

        box.append(cur, btn);
        return box;
      });
      wrap.appendChild(row);
    }

    const resetBtn = document.createElement('button');
    resetBtn.className = 'kd-btn kd-btn-sm';
    resetBtn.style.alignSelf = 'flex-start';
    resetBtn.style.marginTop = '6px';
    resetBtn.textContent = 'RESET DEFAULT KEYBINDS';
    resetBtn.onclick = () => {
      const defaults: KeyBindings = {
        left: [...DEFAULT_KEY_BINDINGS.left],
        right: [...DEFAULT_KEY_BINDINGS.right],
        up: [...DEFAULT_KEY_BINDINGS.up],
        down: [...DEFAULT_KEY_BINDINGS.down],
        jump: [...DEFAULT_KEY_BINDINGS.jump],
        attack: [...DEFAULT_KEY_BINDINGS.attack],
        slide: [...DEFAULT_KEY_BINDINGS.slide],
        slingshot: [...DEFAULT_KEY_BINDINGS.slingshot],
        special: [...DEFAULT_KEY_BINDINGS.special],
        heal: [...DEFAULT_KEY_BINDINGS.heal],
        interact: [...DEFAULT_KEY_BINDINGS.interact],
        map: [...DEFAULT_KEY_BINDINGS.map],
        pause: [...DEFAULT_KEY_BINDINGS.pause],
      };
      this.cb.onSettingsChange({ keyBindings: defaults });
    };
    wrap.appendChild(resetBtn);
    return wrap;
  }

  private renderBossRushSelect(state: SimState): void {
    this.root.style.background = 'rgba(8, 7, 13, 0.86)';
    this.root.innerHTML = '';

    const panel = document.createElement('div');
    panel.className = 'kd-panel';
    panel.style.width = 'min(820px, 94vw)';
    panel.style.maxHeight = '88vh';
    panel.style.display = 'flex';
    panel.style.flexDirection = 'column';
    panel.style.overflow = 'hidden';

    const head = document.createElement('div');
    head.style.display = 'flex';
    head.style.justifyContent = 'space-between';
    head.style.alignItems = 'center';
    head.style.padding = '14px 20px';
    head.style.borderBottom = '1px solid rgba(216,177,108,0.3)';
    head.innerHTML = `<div style="font-size:20px;letter-spacing:0.12em;font-weight:700;">BOSS RUSH GAUNTLET</div>`;

    const back = document.createElement('button');
    back.className = 'kd-btn kd-btn-sm';
    back.textContent = 'BACK';
    back.onclick = () => this.cb.onOpenScreen('TITLE');
    head.appendChild(back);
    panel.appendChild(head);

    const body = document.createElement('div');
    body.style.padding = '16px 20px';
    body.style.overflowY = 'auto';
    body.style.display = 'flex';
    body.style.flexDirection = 'column';
    body.style.gap = '12px';

    const gauntletBest = state.progression.bossRushBestMs.GAUNTLET_13;
    const fullBtn = document.createElement('button');
    fullBtn.className = 'kd-btn kd-btn-primary';
    fullBtn.innerHTML = `BEGIN FULL 13-BOSS GAUNTLET${
      gauntletBest ? `<span style="display:block;font-size:11px;font-weight:400;opacity:0.9;">Best Gauntlet: ${(gauntletBest / 1000).toFixed(2)}s</span>` : ''
    }`;
    fullBtn.onclick = () => this.cb.onStartBossRush(undefined);
    body.appendChild(fullBtn);

    const grid = document.createElement('div');
    grid.style.display = 'grid';
    grid.style.gridTemplateColumns = 'repeat(auto-fill, minmax(228px, 1fr))';
    grid.style.gap = '9px';

    for (let idx = 0; idx < BOSSES.length; idx++) {
      const boss = BOSSES[idx];
      const biome = getBiome(boss.biomeId);
      const card = document.createElement('button');
      card.className = 'kd-btn';
      card.style.textAlign = 'left';
      card.style.display = 'flex';
      card.style.flexDirection = 'column';
      card.style.gap = '3px';
      const best = state.progression.bossRushBestMs[boss.id];
      const bestTxt = best ? `Best ${(best / 1000).toFixed(2)}s` : 'Unclaimed';
      card.innerHTML = `
        <div style="font-weight:700;color:#f8e6bf;">${idx + 1}. ${boss.name}</div>
        <div style="font-size:11px;font-style:italic;color:#bda98b;">${boss.title}</div>
        <div style="font-size:10px;color:#9eb5a8;">${biome?.name ?? boss.biomeId}</div>
        <div style="font-size:11px;color:#d6b274;margin-top:2px;">HP ${boss.baseHp} · ${bestTxt}</div>
      `;
      card.onclick = () => this.cb.onStartBossRush(boss.id);
      grid.appendChild(card);
    }

    body.appendChild(grid);
    panel.appendChild(body);
    this.root.appendChild(panel);
  }

  private renderTimeTrialSelect(state: SimState): void {
    this.root.style.background = 'rgba(8, 7, 13, 0.86)';
    this.root.innerHTML = '';

    const panel = document.createElement('div');
    panel.className = 'kd-panel';
    panel.style.width = 'min(740px, 94vw)';
    panel.style.maxHeight = '86vh';
    panel.style.display = 'flex';
    panel.style.flexDirection = 'column';
    panel.style.overflow = 'hidden';

    const head = document.createElement('div');
    head.style.display = 'flex';
    head.style.justifyContent = 'space-between';
    head.style.alignItems = 'center';
    head.style.padding = '14px 20px';
    head.style.borderBottom = '1px solid rgba(216,177,108,0.3)';
    head.innerHTML = `<div style="font-size:20px;letter-spacing:0.12em;font-weight:700;">TIME TRIALS (${TIME_TRIALS.length})</div>`;

    const back = document.createElement('button');
    back.className = 'kd-btn kd-btn-sm';
    back.textContent = 'BACK';
    back.onclick = () => this.cb.onOpenScreen('TITLE');
    head.appendChild(back);
    panel.appendChild(head);

    const body = document.createElement('div');
    body.style.padding = '16px 20px';
    body.style.overflowY = 'auto';
    body.style.display = 'flex';
    body.style.flexDirection = 'column';
    body.style.gap = '10px';

    if (TIME_TRIALS.length === 0) {
      const empty = document.createElement('div');
      empty.style.color = '#bda98b';
      empty.textContent = 'No time trials registered yet.';
      body.appendChild(empty);
    }

    for (const trial of TIME_TRIALS) {
      const biome = getBiome(trial.biomeId);
      const row = document.createElement('div');
      row.style.display = 'flex';
      row.style.justifyContent = 'space-between';
      row.style.alignItems = 'center';
      row.style.padding = '12px 14px';
      row.style.background = 'rgba(12, 10, 18, 0.72)';
      row.style.border = '1px solid rgba(216,177,108,0.32)';
      row.style.borderRadius = '5px';

      const best = state.progression.timeTrialBestMs[trial.id];
      const isGold = best !== undefined && best <= trial.goldSeconds * 1000;
      const info = document.createElement('div');
      info.innerHTML = `
        <div style="font-weight:700;color:#f8e6bf;">${trial.name} <span style="font-weight:400;font-size:11px;color:#a99982;">· ${biome?.name ?? trial.biomeId}</span></div>
        <div style="font-size:12px;color:#bda98b;">Par ${trial.parSeconds}s · Gold ${trial.goldSeconds}s · ${
          best !== undefined
            ? `<b style="color:${isGold ? '#ffe06e' : '#a6e0b8'};">Best ${(best / 1000).toFixed(2)}s${isGold ? ' ★ GOLD' : ''}</b>`
            : 'No Record'
        }</div>
      `;
      const go = document.createElement('button');
      go.className = 'kd-btn kd-btn-sm kd-btn-primary';
      go.textContent = 'RUN TRIAL';
      go.onclick = () => this.cb.onStartTimeTrial(trial.id);
      row.append(info, go);
      body.appendChild(row);
    }

    panel.appendChild(body);
    this.root.appendChild(panel);
  }

  private renderGameOver(state: SimState): void {
    this.root.style.background = 'radial-gradient(circle, rgba(46, 12, 18, 0.72) 0%, rgba(8, 5, 10, 0.94) 80%)';
    this.root.innerHTML = '';

    const box = document.createElement('div');
    box.className = 'kd-panel';
    box.style.padding = '32px 40px';
    box.style.textAlign = 'center';
    box.style.display = 'flex';
    box.style.flexDirection = 'column';
    box.style.gap = '16px';
    box.style.maxWidth = '440px';

    box.innerHTML = `
      <div style="font-size:30px;letter-spacing:0.14em;color:#f28876;font-weight:700;">THE FLAME EXTINGUISHED</div>
      <div style="font-size:14px;font-style:italic;color:#cbb99b;">
        Yet embers linger at ${getRoom(state.progression.lastSaveTentRoomId)?.name ?? 'the Save Tent'}.
      </div>
    `;

    const retry = document.createElement('button');
    retry.className = 'kd-btn kd-btn-primary';
    retry.textContent = 'RELIGHT AT SAVE TENT';
    retry.onclick = () => this.cb.onRetrySaveTent();

    const title = document.createElement('button');
    title.className = 'kd-btn';
    title.textContent = 'RETURN TO TITLE';
    title.onclick = () => this.cb.onOpenScreen('TITLE');

    box.append(retry, title);
    this.root.appendChild(box);
  }

  private computeCompletionPercent(state: SimState): { pct: number; ownedTrinkets: number; unlockedAbilities: number } {
    const ownedTrinkets = TRINKETS.filter((t) => (state.player.ownedTrinkets[t.id] ?? 0) > 0).length;
    const unlockedAbilities = Object.values(state.player.abilities).filter(Boolean).length;
    const parts = [
      Math.min(1, state.progression.goldenFeathers / 7) * 20,
      Math.min(1, state.progression.spiritsCollected / 20) * 15,
      Math.min(1, state.progression.defeatedBosses.length / 13) * 25,
      Math.min(1, state.progression.rescuedFamily.length / 4) * 15,
      Math.min(1, unlockedAbilities / 12) * 10,
      Math.min(1, ownedTrinkets / TRINKETS.length) * 10,
      Math.min(1, state.progression.visitedRooms.length / Math.max(1, ROOMS.length)) * 5,
    ];
    const sum = parts.reduce((a, b) => a + b, 0);
    return { pct: Math.min(100, Math.round(sum)), ownedTrinkets, unlockedAbilities };
  }

  private renderVictory(state: SimState): void {
    this.root.style.background =
      'radial-gradient(ellipse at 50% 25%, rgba(92, 62, 24, 0.72) 0%, rgba(12, 9, 18, 0.96) 80%)';
    this.root.innerHTML = '';

    const { pct, ownedTrinkets, unlockedAbilities } = this.computeCompletionPercent(state);

    const box = document.createElement('div');
    box.className = 'kd-panel';
    box.style.padding = '26px 34px';
    box.style.textAlign = 'center';
    box.style.display = 'flex';
    box.style.flexDirection = 'column';
    box.style.gap = '14px';
    box.style.width = 'min(640px, 94vw)';
    box.style.maxHeight = '90vh';
    box.style.overflowY = 'auto';

    box.innerHTML = `
      <div>
        <div style="font-size:11px;letter-spacing:0.28em;color:#f5c86b;text-transform:uppercase;">Dawn Breaks Over The Hollow Well</div>
        <h2 style="margin:6px 0 4px;font-size:34px;letter-spacing:0.14em;color:#fff2cf;font-weight:700;text-shadow:0 3px 16px rgba(244,174,64,0.45);">
          VICTORY
        </h2>
        <div style="margin:6px auto 10px;width:220px;height:2px;background:linear-gradient(90deg,transparent,#f4c45c,transparent);"></div>
        <div style="font-size:14px;font-style:italic;color:#dfd0b4;line-height:1.55;">
          The Briar Empress falls silent beneath the morning spire. With matchstick high and kin gathered warm beneath the cloak, Cinder leads the songbirds home across the fifteen realms.
        </div>
      </div>

      <div style="display:flex;justify-content:center;align-items:center;gap:14px;padding:10px 14px;background:rgba(56, 38, 16, 0.42);border:1px solid rgba(244,198,92,0.52);border-radius:6px;">
        <div style="font-size:11px;letter-spacing:0.2em;color:#e8c174;">KINGDOM COMPLETION</div>
        <div style="font-size:28px;font-weight:700;color:#fff2bc;letter-spacing:0.06em;">${pct}%</div>
      </div>

      <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px 16px;padding:13px 16px;background:rgba(10,9,16,0.68);border:1px solid rgba(216,177,108,0.34);border-radius:5px;font-size:13px;text-align:left;line-height:1.55;">
        <div>Golden Feathers: <b style="color:#ffe27a;">${state.progression.goldenFeathers} / 7</b></div>
        <div>Lost Spirits: <b style="color:#9ee8ff;">${state.progression.spiritsCollected} / 20</b></div>
        <div>Bosses Vanquished: <b style="color:#f5989c;">${state.progression.defeatedBosses.length} / 13</b></div>
        <div>Rescued Kin: <b style="color:#a8f0bc;">${state.progression.rescuedFamily.length} / 4</b></div>
        <div>Difficulty: <b style="color:#f5d59c;">${state.difficulty}</b></div>
        <div>Speedrun IGT: <b style="color:#ffdf8c;">${formatClockTicks(state.modeState.speedrunTicks)}</b></div>
        <div>Rooms Explored: <b>${state.progression.visitedRooms.length} / ${ROOMS.length}</b></div>
        <div>Trinkets & Arts: <b>${ownedTrinkets}/${TRINKETS.length} · ${unlockedAbilities}/12</b></div>
      </div>

      <div style="padding:12px 16px;background:rgba(22, 18, 30, 0.72);border:1px solid rgba(216,177,108,0.24);border-radius:5px;font-size:12px;color:#cbb99b;line-height:1.6;">
        <div style="font-size:11px;letter-spacing:0.22em;color:#e5b665;font-weight:700;margin-bottom:5px;">KRUNKED DWELLER — STORYBOOK CREDITS</div>
        <div><b>Featuring</b>: Cinder the Flamebearer · Mother Finch · Pip · Bramble &amp; Briar · Wren</div>
        <div><b>Allies of the Hearth</b>: Scrounge · Vesper · Captain Keel · Wriggle · The Whisperer</div>
        <div style="margin-top:4px;font-style:italic;color:#a99980;">
          Crafted in WebGL2 Gouache &amp; Ink · Deterministic 60 Hz Simulation · Chamber Synth Score · Thank you for keeping the matchstick lit.
        </div>
      </div>
    `;

    const row = document.createElement('div');
    row.style.display = 'flex';
    row.style.gap = '10px';
    row.style.justifyContent = 'center';
    row.style.marginTop = '2px';

    const cont = document.createElement('button');
    cont.className = 'kd-btn kd-btn-primary';
    cont.textContent = 'CONTINUE EXPLORING';
    cont.onclick = () => this.cb.onResume();

    const title = document.createElement('button');
    title.className = 'kd-btn';
    title.textContent = 'RETURN TO TITLE';
    title.onclick = () => this.cb.onSaveAndQuit();

    row.append(cont, title);
    box.appendChild(row);
    this.root.appendChild(box);
  }

  private makeSettingRow(label: string, controlFactory: () => HTMLElement): HTMLDivElement {
    const row = document.createElement('div');
    row.style.display = 'flex';
    row.style.justifyContent = 'space-between';
    row.style.alignItems = 'center';
    row.style.gap = '12px';
    row.style.padding = '6px 0';
    row.style.borderBottom = '1px solid rgba(216,177,108,0.14)';

    const lbl = document.createElement('span');
    lbl.style.fontSize = '13px';
    lbl.style.color = '#e3d5ba';
    lbl.textContent = label;
    row.append(lbl, controlFactory());
    return row;
  }

  private makeSliderRow(
    label: string,
    value: number,
    min: number,
    max: number,
    step: number,
    valueText: string,
    onChange: (val: number) => void,
  ): HTMLDivElement {
    return this.makeSettingRow(label, () => {
      const box = document.createElement('div');
      box.style.display = 'flex';
      box.style.alignItems = 'center';
      box.style.gap = '10px';

      const input = document.createElement('input');
      input.type = 'range';
      input.min = String(min);
      input.max = String(max);
      input.step = String(step);
      input.value = String(value);
      input.style.accentColor = '#f2a442';
      input.style.width = '140px';
      input.oninput = () => onChange(Number(input.value));

      const span = document.createElement('span');
      span.style.minWidth = '48px';
      span.style.textAlign = 'right';
      span.style.fontSize = '12px';
      span.style.color = '#f4cb78';
      span.textContent = valueText;

      box.append(input, span);
      return box;
    });
  }

  private makeToggleBtn(enabled: boolean, onClick: () => void): HTMLButtonElement {
    const b = document.createElement('button');
    b.className = `kd-btn kd-btn-sm ${enabled ? 'kd-btn-active' : ''}`;
    b.textContent = enabled ? 'ON' : 'OFF';
    b.onclick = onClick;
    return b;
  }

  public dispose(): void {
    this.root.remove();
    this.folderInput.remove();
  }
}
