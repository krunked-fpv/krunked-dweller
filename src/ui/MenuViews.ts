/**
 * Krunked Dweller — Dark Fairy-Tale Gothic Storybook Menu Views
 *
 * Full Gamepad + Keyboard spatial focus navigation across EVERY menu:
 * - Atmospheric Floating Title Screen with botanical corner laurels, bespoke
 *   bone-and-ember SVG title emblem with burning matchstick, `[ ]` glowing
 *   selection brackets, difficulty cycler, and unobtrusive Asset Pack bar.
 * - Ornate Brass-and-Bone Pause & Options (LB/RB tab switch, slider D-Pad adjust).
 * - Boss Rush Gauntlet, Time Trials, Game Over, and Victory / Credits.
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
import {
  formatKeyCode,
  type BindableAction,
  type GamepadStyle,
  type InputDevice,
  type UiNavState,
} from '../input/InputManager.ts';
import { ensureStorybookUiStyles, formatClockTicks } from './HudOverlay.ts';
import {
  buildBotanicalLaurelSvg,
  decorateGothicPanel,
  glyphHtml,
  iconSvg,
  renderPromptBar,
} from './StorybookTheme.ts';
import { MenuFocusManager, type FocusAudioHooks } from './MenuFocusManager.ts';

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
  audioCues?: FocusAudioHooks;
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
const DIFFICULTIES: readonly Difficulty[] = ['EASY', 'NORMAL', 'HARD'];

export class MenuViews {
  private readonly root: HTMLDivElement;
  private readonly cb: MenuCallbacks;
  private readonly focus: MenuFocusManager;
  private selectedDifficulty: Difficulty = 'NORMAL';
  private activeOptionsTab: OptionsTab = 'GAME';
  private openedOptionsFromTitle = false;
  private capturingAction: BindableAction | null = null;
  private lastRenderKey = '';
  private lastScreen: ScreenState | null = null;

  private activeDevice: InputDevice = 'KEYBOARD';
  private gamepadStyle: GamepadStyle = 'XBOX';

  private readonly folderInput: HTMLInputElement;

  constructor(parent: HTMLElement, callbacks: MenuCallbacks) {
    ensureStorybookUiStyles();
    this.cb = callbacks;
    this.focus = new MenuFocusManager(callbacks.audioCues);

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

  public getFocusedId(): string | null {
    return this.focus.getFocusedId();
  }

  /** Processes controller & keyboard navigation for whichever menu screen is open. */
  public handleNav(state: SimState, nav: UiNavState): void {
    if (this.capturingAction) return;

    this.activeDevice = nav.activeDevice;
    this.gamepadStyle = nav.gamepadStyle;

    const s = state.screen;
    const isMenu =
      s === 'TITLE' ||
      s === 'PAUSE' ||
      s === 'BOSS_RUSH_SELECT' ||
      s === 'TIME_TRIAL_SELECT' ||
      s === 'GAME_OVER' ||
      s === 'VICTORY';
    if (!isMenu) return;

    // LB / RB tab switching inside Pause & Options
    if (s === 'PAUSE' && (nav.tabPrev || nav.tabNext)) {
      const order: OptionsTab[] = this.openedOptionsFromTitle
        ? ['VIDEO', 'AUDIO', 'ASSIST', 'KEYS']
        : ['GAME', 'VIDEO', 'AUDIO', 'ASSIST', 'KEYS'];
      const idx = Math.max(0, order.indexOf(this.activeOptionsTab));
      const next = order[(idx + (nav.tabNext ? 1 : -1) + order.length) % order.length];
      if (next !== this.activeOptionsTab) {
        this.activeOptionsTab = next;
        this.focus.setFocusById(`opt_tab_${next}`);
        this.lastRenderKey = '';
        this.cb.audioCues?.onMove?.();
      }
      return;
    }

    // Left / Right while focused on the Title Difficulty cycler
    if (s === 'TITLE' && this.focus.getFocusedId() === 'title_difficulty' && (nav.left || nav.right)) {
      const idx = DIFFICULTIES.indexOf(this.selectedDifficulty);
      this.selectedDifficulty = DIFFICULTIES[(idx + (nav.right ? 1 : -1) + DIFFICULTIES.length) % DIFFICULTIES.length];
      this.lastRenderKey = '';
      this.cb.audioCues?.onMove?.();
      return;
    }

    // Cancel / Back (B / Esc)
    if (nav.cancel) {
      if (s === 'PAUSE') {
        this.cb.audioCues?.onCancel?.();
        if (this.openedOptionsFromTitle) {
          this.openedOptionsFromTitle = false;
          this.cb.onOpenScreen('TITLE');
        } else {
          this.cb.onResume();
        }
        return;
      }
      if (s === 'BOSS_RUSH_SELECT' || s === 'TIME_TRIAL_SELECT') {
        this.cb.audioCues?.onCancel?.();
        this.cb.onOpenScreen('TITLE');
        return;
      }
    }

    this.focus.handleNav(nav);
  }

  public update(
    state: SimState,
    settings: PersistedSettings,
    existingSave: SaveSlotData | null,
    packStatus: CustomPackStatus,
    activeDevice: InputDevice = this.activeDevice,
    gamepadStyle: GamepadStyle = this.gamepadStyle,
  ): void {
    this.activeDevice = activeDevice;
    this.gamepadStyle = gamepadStyle;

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
      this.lastScreen = null;
      this.focus.clear();
      return;
    }

    this.root.style.display = 'flex';
    const screenChanged = s !== this.lastScreen;
    this.lastScreen = s;

    const key = JSON.stringify({
      s,
      dev: activeDevice,
      pad: gamepadStyle,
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

    if (key === this.lastRenderKey) {
      this.focus.syncFocus();
      return;
    }
    this.lastRenderKey = key;

    const prevFocusId = screenChanged ? undefined : this.focus.getFocusedId() ?? undefined;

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

    this.focus.setContainer(this.root, prevFocusId);
  }

  // ==========================================================================
  // ATMOSPHERIC FLOATING STORYBOOK TITLE SCREEN (`s_menu_well` / `s_logo` / `s_menu_laurel`)
  // ==========================================================================

  private renderTitle(save: SaveSlotData | null, pack: CustomPackStatus): void {
    this.root.style.background =
      'radial-gradient(ellipse at 50% 30%, rgba(16, 46, 56, 0.24) 0%, rgba(6, 9, 15, 0.72) 56%, rgba(4, 5, 10, 0.92) 100%)';
    this.root.innerHTML = '';

    const shell = document.createElement('div');
    shell.style.position = 'relative';
    shell.style.width = '100%';
    shell.style.height = '100%';
    shell.style.display = 'flex';
    shell.style.flexDirection = 'column';
    shell.style.alignItems = 'center';
    shell.style.justifyContent = 'space-between';
    shell.style.padding = '22px 28px 0';

    // Delicate antique botanical laurel frame top
    const topLaurel = document.createElement('div');
    topLaurel.style.opacity = '0.88';
    topLaurel.innerHTML = buildBotanicalLaurelSvg(440, 46);
    shell.appendChild(topLaurel);

    // Center hero stack: Sculpted Bone-and-Ember SVG Emblem + Floating Menu
    const center = document.createElement('div');
    center.style.display = 'flex';
    center.style.flexDirection = 'column';
    center.style.alignItems = 'center';
    center.style.gap = '14px';
    center.style.marginTop = '-10px';

    // Bespoke Gothic Bone-and-Matchstick SVG Title Logo
    const logoWrap = document.createElement('div');
    logoWrap.style.textAlign = 'center';
    logoWrap.innerHTML = `
      <svg width="560" height="162" viewBox="0 0 560 162" style="max-width:90vw;height:auto;overflow:visible;" aria-label="Krunked Dweller">
        <defs>
          <radialGradient id="kdLogoHalo" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stop-color="#f5a244" stop-opacity="0.24"/>
            <stop offset="55%" stop-color="#d87b28" stop-opacity="0.08"/>
            <stop offset="100%" stop-color="#000000" stop-opacity="0"/>
          </radialGradient>
          <linearGradient id="kdLogoBone" x1="0" y1="22" x2="0" y2="146" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stop-color="#fff8e4"/>
            <stop offset="52%" stop-color="#f2d69f"/>
            <stop offset="100%" stop-color="#c99552"/>
          </linearGradient>
          <filter id="kdLogoGlow" x="-20%" y="-20%" width="140%" height="140%">
            <feGaussianBlur stdDeviation="5" result="blur"/>
            <feMerge>
              <feMergeNode in="blur"/>
              <feMergeNode in="SourceGraphic"/>
            </feMerge>
          </filter>
        </defs>
        <!-- Soft radial ember halo behind title -->
        <ellipse cx="280" cy="88" rx="260" ry="74" fill="url(#kdLogoHalo)"/>
        <!-- Burning matchstick crowning the title emblem -->
        <g transform="translate(268, 2)">
          <rect x="9" y="24" width="6" height="24" rx="2" fill="#c7975c" stroke="#18100a" stroke-width="1.4"/>
          <ellipse cx="12" cy="24" rx="5" ry="5.5" fill="#4f1e18" stroke="#18100a" stroke-width="1.2"/>
          <g class="kd-svg-flame" style="transform-origin:12px 23px;">
            <path d="M12 0 C20 11, 20 20, 12 24 C4 20, 4 11, 12 0 Z" fill="#f7b446" filter="url(#kdLogoGlow)"/>
            <path d="M12 8 C16 14, 16 19, 12 22 C8 19, 8 14, 12 8 Z" fill="#fffce0"/>
          </g>
        </g>
        <text x="280" y="96" text-anchor="middle" fill="url(#kdLogoBone)" stroke="#160f0c" stroke-width="4" paint-order="stroke" filter="url(#kdLogoGlow)"
          style="font-family:'Palatino Linotype','Book Antiqua',Palatino,Georgia,serif;font-size:56px;font-weight:700;letter-spacing:10px;">KRUNKED</text>
        <text x="280" y="144" text-anchor="middle" fill="url(#kdLogoBone)" stroke="#160f0c" stroke-width="3.6" paint-order="stroke" filter="url(#kdLogoGlow)"
          style="font-family:'Palatino Linotype','Book Antiqua',Palatino,Georgia,serif;font-size:48px;font-weight:700;letter-spacing:13px;">DWELLER</text>
      </svg>
      <div style="margin-top:-2px;font-size:12px;font-style:italic;letter-spacing:0.14em;color:#bda98c;text-shadow:0 2px 8px #000;">
        Carry the matchstick flame through fifteen shadowed realms
      </div>
    `;
    center.appendChild(logoWrap);

    // Floating Typographic Gothic Menu Stack (Clean, console-first `[ ]` brackets!)
    const menuStack = document.createElement('div');
    menuStack.style.display = 'flex';
    menuStack.style.flexDirection = 'column';
    menuStack.style.alignItems = 'center';
    menuStack.style.gap = '4px';
    menuStack.style.marginTop = '4px';

    if (save) {
      const roomName = getRoom(save.roomId)?.name ?? save.roomId;
      const contBtn = document.createElement('button');
      contBtn.className = 'kd-title-item';
      contBtn.dataset.focusId = 'title_continue';
      contBtn.dataset.focusDefault = 'true';
      contBtn.innerHTML = `
        <span>CONTINUE</span>
        <span style="display:inline-flex;align-items:center;gap:6px;font-size:11px;font-weight:400;letter-spacing:0.08em;color:#d6c09a;margin-top:2px;text-transform:none;">
          ${roomName} · ${save.difficulty} · ${iconSvg('feather', 13)} ${save.progression.goldenFeathers}/7
        </span>
      `;
      contBtn.onclick = () => this.cb.onContinue();
      menuStack.appendChild(contBtn);
    }

    const newBtn = document.createElement('button');
    newBtn.className = 'kd-title-item';
    newBtn.dataset.focusId = 'title_new_game';
    if (!save) newBtn.dataset.focusDefault = 'true';
    newBtn.textContent = 'NEW GAME';
    newBtn.onclick = () => this.cb.onNewGame(this.selectedDifficulty);
    menuStack.appendChild(newBtn);

    // Sleek inline Difficulty Selector (click OR press Left/Right with controller!)
    const diffBtn = document.createElement('button');
    diffBtn.className = 'kd-title-item';
    diffBtn.dataset.focusId = 'title_difficulty';
    diffBtn.style.fontSize = '13px';
    diffBtn.style.padding = '5px 26px';
    diffBtn.style.color = '#e6c98e';
    diffBtn.innerHTML = `<span>DIFFICULTY &nbsp;◂&nbsp; <b style="color:#fff4d0;">${this.selectedDifficulty}</b> &nbsp;▸</span>`;
    diffBtn.onclick = () => {
      const idx = DIFFICULTIES.indexOf(this.selectedDifficulty);
      this.selectedDifficulty = DIFFICULTIES[(idx + 1) % DIFFICULTIES.length];
      this.lastRenderKey = '';
      this.renderTitle(save, pack);
      this.focus.setContainer(this.root, 'title_difficulty');
    };
    menuStack.appendChild(diffBtn);

    const rushBtn = document.createElement('button');
    rushBtn.className = 'kd-title-item';
    rushBtn.dataset.focusId = 'title_boss_rush';
    rushBtn.style.fontSize = '16px';
    rushBtn.textContent = 'BOSS RUSH';
    rushBtn.onclick = () => this.cb.onOpenScreen('BOSS_RUSH_SELECT');
    menuStack.appendChild(rushBtn);

    const trialBtn = document.createElement('button');
    trialBtn.className = 'kd-title-item';
    trialBtn.dataset.focusId = 'title_time_trials';
    trialBtn.style.fontSize = '16px';
    trialBtn.textContent = 'TIME TRIALS';
    trialBtn.onclick = () => this.cb.onOpenScreen('TIME_TRIAL_SELECT');
    menuStack.appendChild(trialBtn);

    const optBtn = document.createElement('button');
    optBtn.className = 'kd-title-item';
    optBtn.dataset.focusId = 'title_options';
    optBtn.style.fontSize = '16px';
    optBtn.textContent = 'OPTIONS';
    optBtn.onclick = () => this.openOptionsFromTitle();
    menuStack.appendChild(optBtn);

    center.appendChild(menuStack);
    shell.appendChild(center);

    // Bottom Strip: Compact Asset Pack Ribbon + Controller/Keyboard Prompt Bar
    const footer = document.createElement('div');
    footer.style.width = '100%';
    footer.style.display = 'flex';
    footer.style.flexDirection = 'column';
    footer.style.alignItems = 'center';
    footer.style.gap = '10px';

    footer.appendChild(this.buildCompactAssetBar(pack));

    const promptBar = renderPromptBar(
      [
        ['nav', 'Navigate'],
        ['confirm', 'Select'],
        ['adjust', 'Difficulty'],
      ],
      this.activeDevice,
      this.gamepadStyle,
    );
    promptBar.style.width = '100%';
    promptBar.style.background = 'linear-gradient(180deg, rgba(6,7,12,0) 0%, rgba(6,7,12,0.88) 40%)';
    promptBar.style.borderTop = 'none';
    footer.appendChild(promptBar);

    shell.appendChild(footer);
    this.root.appendChild(shell);
  }

  private buildCompactAssetBar(pack: CustomPackStatus): HTMLDivElement {
    const bar = document.createElement('div');
    bar.style.display = 'flex';
    bar.style.alignItems = 'center';
    bar.style.justifyContent = 'center';
    bar.style.flexWrap = 'wrap';
    bar.style.gap = '8px';
    bar.style.padding = '7px 14px';
    bar.style.background = 'rgba(9, 10, 16, 0.78)';
    bar.style.border = '1px solid rgba(184, 148, 94, 0.34)';
    bar.style.maxWidth = '92vw';

    const badge = document.createElement('span');
    badge.className = 'kd-badge';
    badge.style.borderColor = pack.available ? 'rgba(126, 212, 148, 0.5)' : 'rgba(184, 148, 94, 0.32)';
    badge.style.color = pack.effectiveMode === 'CUSTOM_PACK' ? '#a8f0bc' : '#e6d6b6';
    badge.textContent = pack.summaryText;

    const builtinBtn = document.createElement('button');
    builtinBtn.className = `kd-btn kd-btn-sm ${pack.effectiveMode === 'BUILTIN' ? 'kd-btn-active' : ''}`;
    builtinBtn.dataset.focusId = 'asset_builtin';
    builtinBtn.textContent = 'USE BUILT-IN ART';
    builtinBtn.onclick = () => this.cb.onSetAssetMode('BUILTIN');

    const customBtn = document.createElement('button');
    customBtn.className = `kd-btn kd-btn-sm ${pack.effectiveMode === 'CUSTOM_PACK' ? 'kd-btn-active' : ''}`;
    customBtn.dataset.focusId = 'asset_custom';
    customBtn.textContent = 'USE CUSTOM PACK';
    customBtn.disabled = !pack.available;
    customBtn.title = pack.available
      ? 'Switch live to your extracted local Custom Pack'
      : 'Load an extracted .krunked-dweller-assets folder first';
    customBtn.onclick = () => this.cb.onSetAssetMode('CUSTOM_PACK');

    const loadBtn = document.createElement('button');
    loadBtn.className = 'kd-btn kd-btn-sm';
    loadBtn.dataset.focusId = 'asset_load';
    loadBtn.textContent = 'LOAD CUSTOM PACK';
    loadBtn.onclick = () => this.folderInput.click();

    bar.append(badge, builtinBtn, customBtn, loadBtn);

    if (pack.available && (pack.origin === 'folder' || pack.origin === 'indexeddb')) {
      const clearBtn = document.createElement('button');
      clearBtn.className = 'kd-btn kd-btn-sm';
      clearBtn.dataset.focusId = 'asset_clear';
      clearBtn.textContent = 'CLEAR PACK';
      clearBtn.onclick = () => this.cb.onClearCustomPack();
      bar.appendChild(clearBtn);
    }

    if (pack.notice) {
      const msg = document.createElement('div');
      msg.style.width = '100%';
      msg.style.textAlign = 'center';
      msg.style.fontSize = '11px';
      msg.style.color = '#f4be6c';
      msg.textContent = pack.notice;
      bar.appendChild(msg);
    }

    return bar;
  }

  // ==========================================================================
  // ORNATE BRASS-AND-BONE PAUSE & OPTIONS MODAL (LB/RB Tabs + D-Pad Sliders)
  // ==========================================================================

  private renderPauseOptions(
    state: SimState,
    settings: PersistedSettings,
    pack: CustomPackStatus,
  ): void {
    this.root.style.background = 'rgba(5, 6, 11, 0.8)';
    this.root.innerHTML = '';

    const modal = document.createElement('div');
    modal.className = 'kd-panel';
    modal.style.width = 'min(780px, 92vw)';
    modal.style.maxHeight = '88vh';
    modal.style.display = 'flex';
    modal.style.flexDirection = 'column';
    decorateGothicPanel(modal, true);

    const header = document.createElement('div');
    header.style.display = 'flex';
    header.style.justifyContent = 'space-between';
    header.style.alignItems = 'center';
    header.style.padding = '15px 22px';
    header.style.borderBottom = '1px solid rgba(184,148,94,0.34)';
    header.innerHTML = `<div style="font-size:20px;letter-spacing:0.16em;font-weight:700;color:#f7ead0;">${
      this.openedOptionsFromTitle ? 'OPTIONS' : 'PAUSED & OPTIONS'
    }</div>`;

    const closeBtn = document.createElement('button');
    closeBtn.className = 'kd-btn kd-btn-sm kd-btn-primary';
    closeBtn.dataset.focusId = 'opt_close';
    closeBtn.dataset.focusDefault = 'true';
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

    // Tab bar with controller shoulder glyphs
    const tabs: Array<[OptionsTab, string]> = [
      ['GAME', 'Game'],
      ['VIDEO', 'Video & Assets'],
      ['AUDIO', 'Audio'],
      ['ASSIST', 'Assist Mode'],
      ['KEYS', 'Keybinds'],
    ];
    const tabBar = document.createElement('div');
    tabBar.style.display = 'flex';
    tabBar.style.alignItems = 'center';
    tabBar.style.gap = '6px';
    tabBar.style.padding = '10px 20px';
    tabBar.style.borderBottom = '1px solid rgba(184,148,94,0.22)';
    tabBar.style.flexWrap = 'wrap';

    const leftHint = document.createElement('span');
    leftHint.style.opacity = '0.85';
    leftHint.innerHTML =
      this.activeDevice === 'GAMEPAD'
        ? `<span class="kd-glyph-pad shoulder">${this.gamepadStyle === 'PLAYSTATION' ? 'L1' : this.gamepadStyle === 'NINTENDO' ? 'L' : 'LB'}</span>`
        : `<span class="kd-kbd">Q</span>`;
    tabBar.appendChild(leftHint);

    for (const [id, label] of tabs) {
      if (this.openedOptionsFromTitle && id === 'GAME') continue;
      const tb = document.createElement('button');
      tb.className = `kd-btn kd-btn-sm ${this.activeOptionsTab === id ? 'kd-btn-active' : ''}`;
      tb.dataset.focusId = `opt_tab_${id}`;
      tb.textContent = label;
      tb.onclick = () => {
        this.activeOptionsTab = id;
        this.capturingAction = null;
        this.lastRenderKey = '';
        this.renderPauseOptions(state, settings, pack);
        this.focus.setContainer(this.root, `opt_tab_${id}`);
      };
      tabBar.appendChild(tb);
    }

    const rightHint = document.createElement('span');
    rightHint.style.opacity = '0.85';
    rightHint.innerHTML =
      this.activeDevice === 'GAMEPAD'
        ? `<span class="kd-glyph-pad shoulder">${this.gamepadStyle === 'PLAYSTATION' ? 'R1' : this.gamepadStyle === 'NINTENDO' ? 'R' : 'RB'}</span>`
        : `<span class="kd-kbd">E</span>`;
    tabBar.appendChild(rightHint);
    modal.appendChild(tabBar);

    const body = document.createElement('div');
    body.dataset.navScroll = 'true';
    body.style.padding = '18px 22px';
    body.style.overflowY = 'auto';
    body.style.flex = '1';
    body.style.display = 'flex';
    body.style.flexDirection = 'column';
    body.style.gap = '12px';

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

    const prompts: Array<readonly [Parameters<typeof glyphHtml>[0], string]> = [
      ['nav', 'Move'],
      ['confirm', 'Select'],
      ['tab', 'Switch Tab'],
      ['back', this.openedOptionsFromTitle ? 'Title' : 'Resume'],
    ];
    if (this.activeOptionsTab === 'AUDIO' || this.activeOptionsTab === 'ASSIST') {
      prompts.splice(2, 0, ['adjust', 'Slider']);
    }
    modal.appendChild(renderPromptBar(prompts, this.activeDevice, this.gamepadStyle));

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
    info.style.display = 'flex';
    info.style.alignItems = 'center';
    info.style.gap = '8px';
    info.style.flexWrap = 'wrap';
    info.style.fontSize = '13px';
    info.style.color = '#d3c3a6';
    info.innerHTML = `<span>Current Realm: <b style="color:#f7ead0;">${locLabel}</b></span> · ${iconSvg('feather', 14)} ${state.progression.goldenFeathers}/7 · ${iconSvg('skull', 14)} Bosses ${state.progression.defeatedBosses.length}/13`;
    wrap.appendChild(info);

    const diffRow = this.makeSettingRow('Difficulty (Live Scaling)', () => {
      const box = document.createElement('div');
      box.style.display = 'flex';
      box.style.gap = '6px';
      for (const d of DIFFICULTIES) {
        const b = document.createElement('button');
        b.className = `kd-btn kd-btn-sm ${state.difficulty === d ? 'kd-btn-active' : ''}`;
        b.dataset.focusId = `game_diff_${d}`;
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
    mapBtn.dataset.focusId = 'game_open_map';
    mapBtn.innerHTML = `${iconSvg('compass', 15)} <span>KINGDOM MAP</span>`;
    mapBtn.onclick = () => this.cb.onOpenScreen('MAP');

    const saveQuitBtn = document.createElement('button');
    saveQuitBtn.className = 'kd-btn';
    saveQuitBtn.dataset.focusId = 'game_save_quit';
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
          b.dataset.focusId = `vid_fps_${fps}`;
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
        b.dataset.focusId = 'vid_snap60';
        b.textContent = settings.render.classicSnap60 ? 'ENABLED' : 'SMOOTH INTERP';
        b.onclick = () =>
          this.cb.onSettingsChange({ render: { classicSnap60: !settings.render.classicSnap60 } });
        return b;
      }),
    );

    wrap.appendChild(this.buildCompactAssetBar(pack));
    return wrap;
  }

  private buildAudioTab(settings: PersistedSettings): HTMLElement {
    const wrap = document.createElement('div');
    wrap.style.display = 'flex';
    wrap.style.flexDirection = 'column';
    wrap.style.gap = '10px';

    wrap.appendChild(
      this.makeSettingRow('Audio Output', () => {
        const b = document.createElement('button');
        b.className = `kd-btn kd-btn-sm ${settings.audio.muted ? 'kd-btn-active' : ''}`;
        b.dataset.focusId = 'aud_mute';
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
        this.makeSliderRow(
          `aud_${key}`,
          label,
          settings.audio[key],
          0,
          1,
          0.05,
          `${Math.round(settings.audio[key] * 100)}%`,
          (v) => {
            this.cb.onSettingsChange({ audio: { [key]: v } });
          },
        ),
      );
    }

    return wrap;
  }

  private buildAssistTab(settings: PersistedSettings): HTMLElement {
    const wrap = document.createElement('div');
    wrap.style.display = 'flex';
    wrap.style.flexDirection = 'column';
    wrap.style.gap = '9px';
    const a = settings.assist;

    wrap.appendChild(
      this.makeSliderRow('ast_atk', 'Attack Multiplier', a.attackMultiplier, 0.75, 2.0, 0.05, `${a.attackMultiplier.toFixed(2)}x`, (v) => {
        this.cb.onSettingsChange({ assist: { attackMultiplier: v } });
      }),
    );
    wrap.appendChild(
      this.makeSliderRow('ast_dmg', 'Damage Received', a.damageReceivedMultiplier, 0.25, 1.5, 0.05, `${a.damageReceivedMultiplier.toFixed(2)}x`, (v) => {
        this.cb.onSettingsChange({ assist: { damageReceivedMultiplier: v } });
      }),
    );
    wrap.appendChild(
      this.makeSettingRow('Extra Max Health (+40 Flame HP)', () =>
        this.makeToggleBtn('ast_hp', a.extraMaxHealth, () =>
          this.cb.onSettingsChange({ assist: { extraMaxHealth: !a.extraMaxHealth } }),
        ),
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
          b.dataset.focusId = `ast_heal_${m}`;
          b.textContent = m === 'DEFAULT' ? 'ACTIVE-RELOAD' : 'HOLD TO HEAL';
          b.onclick = () => this.cb.onSettingsChange({ assist: { healingMode: m } });
          box.appendChild(b);
        }
        return box;
      }),
    );
    wrap.appendChild(
      this.makeSettingRow('Photosensitive Mode (Soften Flashes)', () =>
        this.makeToggleBtn('ast_photo', a.photosensitiveMode, () =>
          this.cb.onSettingsChange({ assist: { photosensitiveMode: !a.photosensitiveMode } }),
        ),
      ),
    );
    wrap.appendChild(
      this.makeSliderRow('ast_shake', 'Screen Shake', a.screenShake, 0, 1, 0.1, `${Math.round(a.screenShake * 100)}%`, (v) => {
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
          b.dataset.focusId = `ast_zoom_${z}`;
          b.textContent = `${z.toFixed(2)}x`;
          b.onclick = () => this.cb.onSettingsChange({ assist: { cameraZoom: z } });
          box.appendChild(b);
        }
        return box;
      }),
    );
    wrap.appendChild(
      this.makeSettingRow('Show Mini-Map', () =>
        this.makeToggleBtn('ast_map', a.showMinimap, () =>
          this.cb.onSettingsChange({ assist: { showMinimap: !a.showMinimap } }),
        ),
      ),
    );
    wrap.appendChild(
      this.makeSettingRow('Speedrun Split Timer', () =>
        this.makeToggleBtn('ast_speed', a.speedrunMode, () =>
          this.cb.onSettingsChange({ assist: { speedrunMode: !a.speedrunMode } }),
        ),
      ),
    );

    return wrap;
  }

  private buildKeysTab(settings: PersistedSettings): HTMLElement {
    const wrap = document.createElement('div');
    wrap.style.display = 'flex';
    wrap.style.flexDirection = 'column';
    wrap.style.gap = '6px';

    for (const [action, label] of ACTION_LABELS) {
      const codes = settings.keyBindings[action];
      const row = this.makeSettingRow(label, () => {
        const box = document.createElement('div');
        box.style.display = 'flex';
        box.style.alignItems = 'center';
        box.style.gap = '8px';

        const cur = document.createElement('span');
        cur.style.display = 'inline-flex';
        cur.style.gap = '4px';
        cur.innerHTML = Array.from(new Set(codes.map(formatKeyCode)))
          .map((c) => `<span class="kd-kbd">${c}</span>`)
          .join('');

        const btn = document.createElement('button');
        btn.className = `kd-btn kd-btn-sm ${this.capturingAction === action ? 'kd-btn-primary' : ''}`;
        btn.dataset.focusId = `key_${action}`;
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
    resetBtn.dataset.focusId = 'key_reset';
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

  // ==========================================================================
  // BOSS RUSH, TIME TRIALS, GAME OVER & VICTORY SCREENS
  // ==========================================================================

  private renderBossRushSelect(state: SimState): void {
    this.root.style.background = 'rgba(5, 6, 11, 0.86)';
    this.root.innerHTML = '';

    const panel = document.createElement('div');
    panel.className = 'kd-panel';
    panel.style.width = 'min(840px, 92vw)';
    panel.style.maxHeight = '88vh';
    panel.style.display = 'flex';
    panel.style.flexDirection = 'column';
    decorateGothicPanel(panel, true);

    const head = document.createElement('div');
    head.style.display = 'flex';
    head.style.justifyContent = 'space-between';
    head.style.alignItems = 'center';
    head.style.padding = '15px 22px';
    head.style.borderBottom = '1px solid rgba(184,148,94,0.34)';
    head.innerHTML = `<div style="display:flex;align-items:center;gap:10px;font-size:20px;letter-spacing:0.14em;font-weight:700;">${iconSvg('skull', 20)} <span>BOSS RUSH GAUNTLET</span></div>`;

    const back = document.createElement('button');
    back.className = 'kd-btn kd-btn-sm';
    back.dataset.focusId = 'rush_back';
    back.textContent = 'BACK';
    back.onclick = () => this.cb.onOpenScreen('TITLE');
    head.appendChild(back);
    panel.appendChild(head);

    const body = document.createElement('div');
    body.dataset.navScroll = 'true';
    body.style.padding = '16px 20px';
    body.style.overflowY = 'auto';
    body.style.flex = '1';
    body.style.display = 'flex';
    body.style.flexDirection = 'column';
    body.style.gap = '12px';

    const gauntletBest = state.progression.bossRushBestMs.GAUNTLET_13 ?? state.progression.bossRushBestMs.gauntlet;
    const fullBtn = document.createElement('button');
    fullBtn.className = 'kd-btn kd-btn-primary';
    fullBtn.dataset.focusId = 'rush_full';
    fullBtn.dataset.focusDefault = 'true';
    fullBtn.style.flexDirection = 'column';
    fullBtn.innerHTML = `<span>BEGIN FULL 13-BOSS GAUNTLET</span>${
      gauntletBest ? `<span style="font-size:11px;font-weight:400;opacity:0.9;">Best Gauntlet: ${(gauntletBest / 1000).toFixed(2)}s</span>` : ''
    }`;
    fullBtn.onclick = () => this.cb.onStartBossRush(undefined);
    body.appendChild(fullBtn);

    const grid = document.createElement('div');
    grid.style.display = 'grid';
    grid.style.gridTemplateColumns = 'repeat(auto-fill, minmax(234px, 1fr))';
    grid.style.gap = '9px';
    grid.style.paddingBottom = '14px';

    for (let idx = 0; idx < BOSSES.length; idx++) {
      const boss = BOSSES[idx];
      const biome = getBiome(boss.biomeId);
      const card = document.createElement('button');
      card.className = 'kd-btn';
      card.dataset.focusId = `rush_boss_${boss.id}`;
      card.style.textAlign = 'left';
      card.style.alignItems = 'flex-start';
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
    panel.appendChild(
      renderPromptBar(
        [
          ['nav', 'Select Boss'],
          ['confirm', 'Challenge'],
          ['back', 'Title'],
        ],
        this.activeDevice,
        this.gamepadStyle,
      ),
    );
    this.root.appendChild(panel);
  }

  private renderTimeTrialSelect(state: SimState): void {
    this.root.style.background = 'rgba(5, 6, 11, 0.86)';
    this.root.innerHTML = '';

    const panel = document.createElement('div');
    panel.className = 'kd-panel';
    panel.style.width = 'min(740px, 92vw)';
    panel.style.maxHeight = '86vh';
    panel.style.display = 'flex';
    panel.style.flexDirection = 'column';
    decorateGothicPanel(panel, true);

    const head = document.createElement('div');
    head.style.display = 'flex';
    head.style.justifyContent = 'space-between';
    head.style.alignItems = 'center';
    head.style.padding = '15px 22px';
    head.style.borderBottom = '1px solid rgba(184,148,94,0.34)';
    head.innerHTML = `<div style="font-size:20px;letter-spacing:0.14em;font-weight:700;">TIME TRIALS (${TIME_TRIALS.length})</div>`;

    const back = document.createElement('button');
    back.className = 'kd-btn kd-btn-sm';
    back.dataset.focusId = 'trial_back';
    back.textContent = 'BACK';
    back.onclick = () => this.cb.onOpenScreen('TITLE');
    head.appendChild(back);
    panel.appendChild(head);

    const body = document.createElement('div');
    body.dataset.navScroll = 'true';
    body.style.padding = '16px 20px';
    body.style.overflowY = 'auto';
    body.style.flex = '1';
    body.style.display = 'flex';
    body.style.flexDirection = 'column';
    body.style.gap = '10px';

    TIME_TRIALS.forEach((trial, i) => {
      const biome = getBiome(trial.biomeId);
      const row = document.createElement('div');
      row.style.display = 'flex';
      row.style.justifyContent = 'space-between';
      row.style.alignItems = 'center';
      row.style.padding = '12px 14px';
      row.style.background = 'rgba(12, 13, 20, 0.78)';
      row.style.border = '1px solid rgba(184,148,94,0.32)';

      const best = state.progression.timeTrialBestMs[trial.id];
      const isGold = best !== undefined && best <= trial.goldSeconds * 1000;
      const info = document.createElement('div');
      info.innerHTML = `
        <div style="font-weight:700;color:#f8e6bf;">${trial.name} <span style="font-weight:400;font-size:11px;color:#a99982;">· ${biome?.name ?? trial.biomeId}</span></div>
        <div style="font-size:12px;color:#bda98b;">Par ${trial.parSeconds}s · Gold ${trial.goldSeconds}s · ${
          best !== undefined
            ? `<b style="color:${isGold ? '#ffe06e' : '#a6e0b8'};">Best ${(best / 1000).toFixed(2)}s${isGold ? ' · GOLD' : ''}</b>`
            : 'No Record'
        }</div>
      `;
      const go = document.createElement('button');
      go.className = 'kd-btn kd-btn-sm kd-btn-primary';
      go.dataset.focusId = `trial_go_${trial.id}`;
      if (i === 0) go.dataset.focusDefault = 'true';
      go.textContent = 'RUN TRIAL';
      go.onclick = () => this.cb.onStartTimeTrial(trial.id);
      row.append(info, go);
      body.appendChild(row);
    });

    panel.appendChild(body);
    panel.appendChild(
      renderPromptBar(
        [
          ['nav', 'Select Course'],
          ['confirm', 'Start Trial'],
          ['back', 'Title'],
        ],
        this.activeDevice,
        this.gamepadStyle,
      ),
    );
    this.root.appendChild(panel);
  }

  private renderGameOver(state: SimState): void {
    this.root.style.background = 'radial-gradient(circle, rgba(44, 12, 18, 0.72) 0%, rgba(6, 5, 10, 0.95) 80%)';
    this.root.innerHTML = '';

    const box = document.createElement('div');
    box.className = 'kd-panel';
    box.style.padding = '32px 42px 0';
    box.style.textAlign = 'center';
    box.style.display = 'flex';
    box.style.flexDirection = 'column';
    box.style.gap = '16px';
    box.style.maxWidth = '460px';
    decorateGothicPanel(box, true);

    box.innerHTML += `
      <div style="font-size:28px;letter-spacing:0.16em;color:#f28876;font-weight:700;">THE FLAME EXTINGUISHED</div>
      <div style="font-size:14px;font-style:italic;color:#cbb99b;">
        Yet embers linger at ${getRoom(state.progression.lastSaveTentRoomId)?.name ?? 'the Save Tent'}.
      </div>
    `;

    const retry = document.createElement('button');
    retry.className = 'kd-btn kd-btn-primary';
    retry.dataset.focusId = 'go_retry';
    retry.dataset.focusDefault = 'true';
    retry.textContent = 'RELIGHT AT SAVE TENT';
    retry.onclick = () => this.cb.onRetrySaveTent();

    const title = document.createElement('button');
    title.className = 'kd-btn';
    title.dataset.focusId = 'go_title';
    title.textContent = 'RETURN TO TITLE';
    title.onclick = () => this.cb.onOpenScreen('TITLE');

    const prompt = renderPromptBar(
      [
        ['nav', 'Select'],
        ['confirm', 'Confirm'],
      ],
      this.activeDevice,
      this.gamepadStyle,
    );
    prompt.style.margin = '8px -42px 0';

    box.append(retry, title, prompt);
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
      'radial-gradient(ellipse at 50% 25%, rgba(86, 58, 22, 0.72) 0%, rgba(9, 8, 15, 0.96) 80%)';
    this.root.innerHTML = '';

    const { pct, ownedTrinkets, unlockedAbilities } = this.computeCompletionPercent(state);

    const box = document.createElement('div');
    box.className = 'kd-panel';
    box.style.width = 'min(660px, 92vw)';
    box.style.maxHeight = '90vh';
    box.style.display = 'flex';
    box.style.flexDirection = 'column';
    decorateGothicPanel(box, true);

    const inner = document.createElement('div');
    inner.dataset.navScroll = 'true';
    inner.style.padding = '24px 32px 18px';
    inner.style.overflowY = 'auto';
    inner.style.textAlign = 'center';
    inner.style.display = 'flex';
    inner.style.flexDirection = 'column';
    inner.style.gap = '14px';

    inner.innerHTML = `
      <div>
        <div style="font-size:11px;letter-spacing:0.28em;color:#f5c86b;text-transform:uppercase;">Dawn Breaks Over The Hollow Well</div>
        <h2 style="margin:6px 0 4px;font-size:34px;letter-spacing:0.16em;color:#fff2cf;font-weight:700;text-shadow:0 3px 16px rgba(244,174,64,0.45);">
          VICTORY
        </h2>
        <div style="margin:2px auto 6px;">${buildBotanicalLaurelSvg(300, 34)}</div>
        <div style="font-size:14px;font-style:italic;color:#dfd0b4;line-height:1.55;">
          The Briar Empress falls silent beneath the morning spire. With matchstick high and kin gathered warm beneath the cloak, Cinder leads the songbirds home across the fifteen realms.
        </div>
      </div>

      <div style="display:flex;justify-content:center;align-items:center;gap:14px;padding:10px 14px;background:rgba(56, 38, 16, 0.36);border:1px solid rgba(212,174,100,0.48);">
        <div style="font-size:11px;letter-spacing:0.2em;color:#e8c174;">KINGDOM COMPLETION</div>
        <div style="font-size:28px;font-weight:700;color:#fff2bc;letter-spacing:0.06em;">${pct}%</div>
      </div>

      <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px 16px;padding:13px 16px;background:rgba(9,10,16,0.72);border:1px solid rgba(184,148,94,0.32);font-size:13px;text-align:left;line-height:1.55;">
        <div>${iconSvg('feather', 14)} Golden Feathers: <b style="color:#ffe27a;">${state.progression.goldenFeathers} / 7</b></div>
        <div>${iconSvg('spirit', 14)} Lost Spirits: <b style="color:#9ee8ff;">${state.progression.spiritsCollected} / 20</b></div>
        <div>${iconSvg('skull', 14)} Bosses Vanquished: <b style="color:#f5989c;">${state.progression.defeatedBosses.length} / 13</b></div>
        <div>${iconSvg('bird_pip', 14)} Rescued Kin: <b style="color:#a8f0bc;">${state.progression.rescuedFamily.length} / 4</b></div>
        <div>Difficulty: <b style="color:#f5d59c;">${state.difficulty}</b></div>
        <div>Speedrun IGT: <b style="color:#ffdf8c;">${formatClockTicks(state.modeState.speedrunTicks)}</b></div>
        <div>Rooms Explored: <b>${state.progression.visitedRooms.length} / ${ROOMS.length}</b></div>
        <div>Trinkets & Arts: <b>${ownedTrinkets}/${TRINKETS.length} · ${unlockedAbilities}/12</b></div>
      </div>

      <div style="padding:12px 16px;background:rgba(16, 17, 26, 0.72);border:1px solid rgba(184,148,94,0.22);font-size:12px;color:#cbb99b;line-height:1.6;">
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
    cont.dataset.focusId = 'vic_continue';
    cont.dataset.focusDefault = 'true';
    cont.textContent = 'CONTINUE EXPLORING';
    cont.onclick = () => this.cb.onResume();

    const title = document.createElement('button');
    title.className = 'kd-btn';
    title.dataset.focusId = 'vic_title';
    title.textContent = 'RETURN TO TITLE';
    title.onclick = () => this.cb.onSaveAndQuit();

    row.append(cont, title);
    inner.appendChild(row);
    box.appendChild(inner);
    box.appendChild(
      renderPromptBar(
        [
          ['nav', 'Select'],
          ['confirm', 'Confirm'],
        ],
        this.activeDevice,
        this.gamepadStyle,
      ),
    );
    this.root.appendChild(box);
  }

  private makeSettingRow(label: string, controlFactory: () => HTMLElement): HTMLDivElement {
    const row = document.createElement('div');
    row.style.display = 'flex';
    row.style.justifyContent = 'space-between';
    row.style.alignItems = 'center';
    row.style.gap = '12px';
    row.style.padding = '7px 0';
    row.style.borderBottom = '1px solid rgba(184,148,94,0.14)';

    const lbl = document.createElement('span');
    lbl.style.fontSize = '13px';
    lbl.style.color = '#e3d5ba';
    lbl.textContent = label;
    row.append(lbl, controlFactory());
    return row;
  }

  private makeSliderRow(
    focusId: string,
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
      box.className = 'kd-range-wrap';

      const input = document.createElement('input');
      input.type = 'range';
      input.className = 'kd-range';
      input.dataset.focusId = focusId;
      input.min = String(min);
      input.max = String(max);
      input.step = String(step);
      input.value = String(value);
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

  private makeToggleBtn(focusId: string, enabled: boolean, onClick: () => void): HTMLButtonElement {
    const b = document.createElement('button');
    b.className = `kd-btn kd-btn-sm ${enabled ? 'kd-btn-active' : ''}`;
    b.dataset.focusId = focusId;
    b.textContent = enabled ? 'ON' : 'OFF';
    b.onclick = onClick;
    return b;
  }

  public dispose(): void {
    this.focus.clear();
    this.root.remove();
    this.folderInput.remove();
  }
}
