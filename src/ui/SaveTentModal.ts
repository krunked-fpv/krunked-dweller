/**
 * Krunked Dweller — Campfire Save Tent Sanctuary Modal
 *
 * Dark fairy-tale gothic sanctuary with full Gamepad + Keyboard navigation:
 * 1. Trinket Bench: chained bronze slot capacity gauge, unique antique medallions,
 *    equip/unequip + Tier I–III Workshop Token tempering (X shortcut on gamepad).
 * 2. Scrounge's Shop: salvage ledger, discount pricing, curiosities & upgrades.
 * 3. Postbox Mail: wax-sealed envelopes paired with a weathered parchment letter sheet.
 * 4. Family Camp: bespoke songbird portraits around the glowing campfire hearth.
 *
 * Controller bindings:
 * - D-Pad / Left Stick: spatial 2D focus navigation
 * - A / Enter: activate focused control
 * - X: quick-temper focused trinket on Trinket Bench
 * - Y / F: Fast Travel (opens Kingdom Map)
 * - LB / RB (or Q / E): switch Sanctuary tabs
 * - Right Stick: scroll tall content
 * - B / Esc: leave camp
 */

import type { FamilyMemberId, SimState, TrinketId } from '../contracts/index.ts';
import { getBiome } from '../data/biomes.ts';
import { getRoom } from '../data/world.ts';
import { TRINKETS } from '../data/trinkets.ts';
import { getUnlockedMail, SHOP_ITEMS } from '../data/shopAndMail.ts';
import { getUsedTrinketSlots } from '../sim/trinkets.ts';
import type { GamepadStyle, InputDevice, UiNavState } from '../input/InputManager.ts';
import { ensureStorybookUiStyles } from './HudOverlay.ts';
import {
  decorateGothicPanel,
  glyphHtml,
  iconSvg,
  renderPromptBar,
  trinketMedallionSvg,
  type PromptAction,
  type StorybookIconName,
} from './StorybookTheme.ts';
import { MenuFocusManager, type FocusAudioHooks } from './MenuFocusManager.ts';

export type TentTab = 'TRINKETS' | 'SHOP' | 'MAIL' | 'FAMILY';
type TrinketFilter = 'ALL' | 'OWNED' | 'EQUIPPED';

const TAB_ORDER: readonly TentTab[] = ['TRINKETS', 'SHOP', 'MAIL', 'FAMILY'];

export interface SaveTentCallbacks {
  onToggleEquipTrinket: (id: TrinketId) => void;
  onUpgradeTrinket: (id: TrinketId) => void;
  onBuyShopItem: (itemId: string) => void;
  onMarkMailRead: (mailId: string) => void;
  onToggleCrownHat: () => void;
  onOpenFastTravel: () => void;
  onLeaveCamp: () => void;
  audioCues?: FocusAudioHooks;
}

const FAMILY_META: ReadonlyArray<{
  id: FamilyMemberId;
  name: string;
  role: string;
  icon: StorybookIconName;
  clue: string;
  campLine: string;
}> = [
  {
    id: 'pip',
    name: 'Pip',
    role: 'Youngest Hatchling',
    icon: 'bird_pip',
    clue: 'Lost inside the echoing conduits of The Sluice Drains.',
    campLine: 'Warming tiny feathers beside the embers, whistling a hopeful tune.',
  },
  {
    id: 'bramble_briar',
    name: 'Bramble & Briar',
    role: 'Mischievous Twins',
    icon: 'bird_twins',
    clue: 'Trapped near the misty piers of Lantern Docks.',
    campLine: 'Tying miniature matchstick knots and arguing over who spotted the lighthouse first.',
  },
  {
    id: 'wren',
    name: 'Wren',
    role: 'Elder Sibling',
    icon: 'bird_wren',
    clue: 'Held captive in the mirrored halls of the Porcelain Atelier.',
    campLine: 'Polishing your spare oil vials and watching over the tent lantern.',
  },
  {
    id: 'mother_finch',
    name: 'Mother Finch',
    role: 'Hearthkeeper',
    icon: 'bird_mother',
    clue: 'Awaits news at the Hollow Well sanctuary until all kin return.',
    campLine: 'Keeps the hearth steady, bakes ash-berry cakes, and tends the family nest.',
  },
];

const TIER_ROMAN = ['I', 'II', 'III'] as const;

export class SaveTentModal {
  private readonly root: HTMLDivElement;
  private readonly cb: SaveTentCallbacks;
  private readonly focus: MenuFocusManager;
  private activeTab: TentTab = 'TRINKETS';
  private trinketFilter: TrinketFilter = 'ALL';
  private selectedMailId: string | null = null;
  private lastKey = '';
  private activeDevice: InputDevice = 'KEYBOARD';
  private gamepadStyle: GamepadStyle = 'XBOX';

  constructor(parent: HTMLElement, callbacks: SaveTentCallbacks) {
    ensureStorybookUiStyles();
    this.cb = callbacks;
    this.focus = new MenuFocusManager(callbacks.audioCues);

    this.root = document.createElement('div');
    this.root.style.position = 'absolute';
    this.root.style.inset = '0';
    this.root.style.display = 'none';
    this.root.style.alignItems = 'center';
    this.root.style.justifyContent = 'center';
    this.root.style.background =
      'radial-gradient(ellipse at 50% 62%, rgba(72, 40, 18, 0.54) 0%, rgba(6, 7, 12, 0.90) 76%)';
    this.root.style.pointerEvents = 'auto';
    parent.appendChild(this.root);
  }

  public forceRefresh(): void {
    this.lastKey = '';
  }

  public getFocusedId(): string | null {
    return this.focus.getFocusedId();
  }

  public getActiveTab(): TentTab {
    return this.activeTab;
  }

  public handleNav(state: SimState, nav: UiNavState): void {
    if (state.screen !== 'SAVE_TENT') return;

    this.activeDevice = nav.activeDevice;
    this.gamepadStyle = nav.gamepadStyle;

    // LB / RB (or Q / E) cycle Sanctuary tabs
    if (nav.tabPrev || nav.tabNext) {
      const idx = TAB_ORDER.indexOf(this.activeTab);
      const next = TAB_ORDER[(idx + (nav.tabNext ? 1 : -1) + TAB_ORDER.length) % TAB_ORDER.length];
      if (next !== this.activeTab) {
        this.activeTab = next;
        this.lastKey = '';
        this.cb.audioCues?.onMove?.();
        this.render(state, `tent_tab_${next}`);
      }
      return;
    }

    // Y / F jumps straight to Fast Travel Map
    if (nav.secondaryY) {
      this.cb.audioCues?.onConfirm?.();
      this.cb.onOpenFastTravel();
      return;
    }

    // B / Esc leaves camp
    if (nav.cancel) {
      this.cb.audioCues?.onCancel?.();
      this.cb.onLeaveCamp();
      return;
    }

    // X quick-tempers focused trinket when on the Trinket Bench
    if (nav.secondaryX && this.activeTab === 'TRINKETS') {
      const focused = this.focus.getFocusedElement();
      const tid = focused?.dataset.trinketId as TrinketId | undefined;
      if (tid) {
        const def = TRINKETS.find((t) => t.id === tid);
        const tier = state.player.ownedTrinkets[tid] ?? 0;
        if (def && tier > 0 && tier < def.maxTier) {
          const cost = def.upgradeCosts[tier - 1] ?? 1;
          if (state.player.workshopTokens >= cost) {
            this.cb.audioCues?.onConfirm?.();
            this.cb.onUpgradeTrinket(tid);
          }
        }
      }
      return;
    }

    this.focus.handleNav(nav);
  }

  public update(
    state: SimState,
    activeDevice: InputDevice = this.activeDevice,
    gamepadStyle: GamepadStyle = this.gamepadStyle,
  ): void {
    this.activeDevice = activeDevice;
    this.gamepadStyle = gamepadStyle;

    if (state.screen !== 'SAVE_TENT') {
      this.root.style.display = 'none';
      this.lastKey = '';
      this.focus.clear();
      return;
    }

    this.root.style.display = 'flex';
    const key = JSON.stringify({
      dev: activeDevice,
      pad: gamepadStyle,
      tab: this.activeTab,
      filter: this.trinketFilter,
      mail: this.selectedMailId,
      room: state.roomId,
      sparks: state.player.sparks,
      tokens: state.player.workshopTokens,
      parts: state.progression.scroungePartsCollected,
      cap: state.player.trinketSlotCapacity,
      eq: state.player.equippedTrinkets,
      own: state.player.ownedTrinkets,
      crown: state.player.wearingCrownHat,
      shop: state.progression.shopPurchases,
      scrounge: state.progression.scroungeRescued,
      readMail: state.progression.readMailIds,
      fam: state.progression.rescuedFamily,
    });
    if (key === this.lastKey) {
      this.focus.syncFocus();
      return;
    }
    this.lastKey = key;

    this.render(state);
  }

  private render(state: SimState, preferredFocusOverride?: string): void {
    const prevFocus = preferredFocusOverride ?? this.focus.getFocusedId() ?? undefined;
    this.root.innerHTML = '';

    const modal = document.createElement('div');
    modal.className = 'kd-panel';
    modal.style.width = 'min(960px, 95vw)';
    modal.style.maxHeight = '89vh';
    modal.style.display = 'flex';
    modal.style.flexDirection = 'column';
    modal.style.overflow = 'visible';

    const inner = document.createElement('div');
    inner.style.display = 'flex';
    inner.style.flexDirection = 'column';
    inner.style.maxHeight = '89vh';
    inner.style.overflow = 'hidden';

    const room = getRoom(state.roomId);
    const usedSlots = getUsedTrinketSlots(state);
    const unlockedMail = getUnlockedMail(state.progression);
    const unreadCount = unlockedMail.filter((m) => !state.progression.readMailIds.includes(m.id)).length;
    const ownedCount = TRINKETS.filter((t) => (state.player.ownedTrinkets[t.id] ?? 0) > 0).length;

    // Header (crisp single-row balanced sanctuary masthead)
    const head = document.createElement('div');
    head.style.display = 'flex';
    head.style.justifyContent = 'space-between';
    head.style.alignItems = 'center';
    head.style.flexWrap = 'wrap';
    head.style.gap = '12px';
    head.style.padding = '12px 20px';
    head.style.borderBottom = '1px solid rgba(184,148,94,0.34)';
    head.style.background =
      'linear-gradient(180deg, rgba(42, 30, 22, 0.42) 0%, rgba(14, 15, 22, 0.2) 100%)';

    const titleWrap = document.createElement('div');
    titleWrap.style.display = 'flex';
    titleWrap.style.alignItems = 'center';
    titleWrap.style.gap = '11px';
    titleWrap.style.minWidth = '0';
    titleWrap.innerHTML = `
      ${iconSvg('tent', 26)}
      <div>
        <div style="font-size:10px;letter-spacing:0.22em;color:#e5ae5a;text-transform:uppercase;">Campfire Save Tent Sanctuary</div>
        <div style="font-size:19px;font-weight:700;letter-spacing:0.06em;color:#f8ead0;">${room?.name ?? state.roomId}</div>
      </div>
    `;

    const rightCluster = document.createElement('div');
    rightCluster.style.display = 'flex';
    rightCluster.style.alignItems = 'center';
    rightCluster.style.gap = '10px';
    rightCluster.style.flexWrap = 'wrap';

    const counters = document.createElement('div');
    counters.style.display = 'flex';
    counters.style.gap = '6px';
    counters.style.alignItems = 'center';
    counters.innerHTML = `
      <span class="kd-badge" style="color:#ffcf66;padding:3px 8px;">${iconSvg('spark', 13)} ${state.player.sparks}</span>
      <span class="kd-badge" style="color:#b8dfc8;padding:3px 8px;">${iconSvg('gear', 13)} ${state.player.workshopTokens}</span>
      <span class="kd-badge" style="color:#e5b988;padding:3px 8px;">${iconSvg('wrench', 13)} ${state.progression.scroungePartsCollected}</span>
    `;

    const headBtns = document.createElement('div');
    headBtns.style.display = 'flex';
    headBtns.style.gap = '7px';

    const travelBtn = document.createElement('button');
    travelBtn.className = 'kd-btn kd-btn-sm';
    travelBtn.dataset.focusId = 'tent_fast_travel';
    travelBtn.innerHTML = `${iconSvg('compass', 14)} <span>FAST TRAVEL</span>`;
    travelBtn.onclick = () => this.cb.onOpenFastTravel();

    const leaveBtn = document.createElement('button');
    leaveBtn.className = 'kd-btn kd-btn-sm kd-btn-primary';
    leaveBtn.dataset.focusId = 'tent_leave_camp';
    leaveBtn.textContent = 'LEAVE CAMP';
    leaveBtn.onclick = () => this.cb.onLeaveCamp();

    headBtns.append(travelBtn, leaveBtn);
    rightCluster.append(counters, headBtns);
    head.append(titleWrap, rightCluster);
    inner.appendChild(head);

    // Tab bar with LB / RB shoulder prompts
    const tabBar = document.createElement('div');
    tabBar.style.display = 'flex';
    tabBar.style.alignItems = 'center';
    tabBar.style.gap = '7px';
    tabBar.style.padding = '9px 20px';
    tabBar.style.borderBottom = '1px solid rgba(184,148,94,0.22)';
    tabBar.style.background = 'rgba(9, 10, 16, 0.72)';
    tabBar.style.flexWrap = 'wrap';

    const lbHint = document.createElement('span');
    lbHint.style.marginRight = '2px';
    lbHint.innerHTML =
      this.activeDevice === 'GAMEPAD'
        ? `<span class="kd-glyph-pad shoulder">${this.gamepadStyle === 'PLAYSTATION' ? 'L1' : this.gamepadStyle === 'NINTENDO' ? 'L' : 'LB'}</span>`
        : `<span class="kd-kbd">Q</span>`;
    tabBar.appendChild(lbHint);

    const tabs: Array<[TentTab, StorybookIconName, string]> = [
      ['TRINKETS', 'trinket', `Trinket Bench (${ownedCount}/${TRINKETS.length})`],
      ['SHOP', 'wrench', "Scrounge's Shop"],
      ['MAIL', unreadCount > 0 ? 'mail_unread' : 'mail', unreadCount > 0 ? `Postbox (${unreadCount} New)` : 'Postbox Mail'],
      ['FAMILY', 'bird_mother', `Family Camp (${state.progression.rescuedFamily.length}/4)`],
    ];
    for (const [id, ic, label] of tabs) {
      const b = document.createElement('button');
      b.className = `kd-btn kd-btn-sm ${this.activeTab === id ? 'kd-btn-active' : ''}`;
      b.dataset.focusId = `tent_tab_${id}`;
      b.innerHTML = `${iconSvg(ic, 14)} <span>${label}</span>`;
      b.onclick = () => {
        this.activeTab = id;
        this.lastKey = '';
        this.render(state);
      };
      tabBar.appendChild(b);
    }

    const rbHint = document.createElement('span');
    rbHint.style.marginLeft = '2px';
    rbHint.innerHTML =
      this.activeDevice === 'GAMEPAD'
        ? `<span class="kd-glyph-pad shoulder">${this.gamepadStyle === 'PLAYSTATION' ? 'R1' : this.gamepadStyle === 'NINTENDO' ? 'R' : 'RB'}</span>`
        : `<span class="kd-kbd">E</span>`;
    tabBar.appendChild(rbHint);

    // Right-aligned Chained Bronze Trinket Slot Capacity Meter (s_chain_equip_ui inspiration)
    const chainMeter = this.buildChainedSlotMeter(usedSlots, state.player.trinketSlotCapacity);
    chainMeter.style.marginLeft = 'auto';
    tabBar.appendChild(chainMeter);

    inner.appendChild(tabBar);

    // Scrollable sanctuary body
    const body = document.createElement('div');
    body.dataset.navScroll = 'true';
    body.style.padding = '16px 20px';
    body.style.overflowY = 'auto';
    body.style.flex = '1';

    if (this.activeTab === 'TRINKETS') {
      body.appendChild(this.buildTrinketsTab(state));
    } else if (this.activeTab === 'SHOP') {
      body.appendChild(this.buildShopTab(state));
    } else if (this.activeTab === 'MAIL') {
      body.appendChild(this.buildMailTab(state));
    } else {
      body.appendChild(this.buildFamilyTab(state));
    }

    inner.appendChild(body);

    // Dynamic controller / keyboard prompt footer
    const prompts: Array<readonly [PromptAction, string]> = [
      ['nav', 'Navigate'],
      ['confirm', this.activeTab === 'TRINKETS' ? 'Equip' : this.activeTab === 'SHOP' ? 'Purchase' : 'Select'],
    ];
    if (this.activeTab === 'TRINKETS') {
      prompts.push(['upgrade', 'Temper Tier']);
    }
    prompts.push(['tab', 'Switch Tab'], ['fast_travel', 'Fast Travel'], ['back', 'Leave Camp']);
    inner.appendChild(renderPromptBar(prompts, this.activeDevice, this.gamepadStyle));

    modal.appendChild(inner);
    decorateGothicPanel(modal, true);
    this.root.appendChild(modal);

    // Restore focus cleanly (defaulting into active tab body if no prior focus matches)
    this.focus.setContainer(modal, prevFocus);
  }

  /** Renders antique bronze chained charm rings showing equipped vs open trinket slot capacity. */
  private buildChainedSlotMeter(used: number, cap: number): HTMLDivElement {
    const wrap = document.createElement('div');
    wrap.style.display = 'inline-flex';
    wrap.style.alignItems = 'center';
    wrap.style.gap = '6px';
    wrap.style.padding = '3px 10px';
    wrap.style.background = 'rgba(14, 13, 20, 0.84)';
    wrap.style.border = '1px solid rgba(184,148,94,0.34)';
    wrap.style.borderRadius = '2px';

    const shown = Math.min(12, Math.max(cap, used));
    let rings = '';
    for (let i = 0; i < shown; i++) {
      const filled = i < used;
      const x = 9 + i * 16;
      if (i > 0) {
        rings += `<line x1="${x - 10}" y1="9" x2="${x - 6}" y2="9" stroke="#8a6c3f" stroke-width="1.8"/>`;
      }
      rings += `<circle cx="${x}" cy="9" r="5.5" fill="${filled ? '#e8b354' : 'rgba(18,16,24,0.9)'}" stroke="${
        filled ? '#fff0bd' : '#7b674b'
      }" stroke-width="1.4"/>`;
      if (filled) {
        rings += `<circle cx="${x}" cy="9" r="2.2" fill="#fff7da"/>`;
      }
    }
    const svgW = Math.max(20, shown * 16 + 4);
    wrap.innerHTML = `
      <span style="font-size:10px;letter-spacing:0.12em;color:#bda98b;text-transform:uppercase;">Slots</span>
      <svg width="${svgW}" height="18" viewBox="0 0 ${svgW} 18" fill="none">${rings}</svg>
      <span style="font-size:11px;font-weight:700;color:#f5d58c;">${used}/${cap}</span>
    `;
    return wrap;
  }

  private buildTrinketsTab(state: SimState): HTMLElement {
    const container = document.createElement('div');
    container.style.display = 'flex';
    container.style.flexDirection = 'column';
    container.style.gap = '11px';

    const ownedTotal = TRINKETS.filter((t) => (state.player.ownedTrinkets[t.id] ?? 0) > 0).length;
    const equippedTotal = state.player.equippedTrinkets.length;

    // Filter + workshop token summary bar
    const bar = document.createElement('div');
    bar.style.display = 'flex';
    bar.style.justifyContent = 'space-between';
    bar.style.alignItems = 'center';
    bar.style.flexWrap = 'wrap';
    bar.style.gap = '8px';

    const filters = document.createElement('div');
    filters.style.display = 'flex';
    filters.style.gap = '6px';
    const filterDefs: Array<[TrinketFilter, string]> = [
      ['ALL', `All (${TRINKETS.length})`],
      ['OWNED', `Owned (${ownedTotal})`],
      ['EQUIPPED', `Equipped (${equippedTotal})`],
    ];
    for (const [fid, label] of filterDefs) {
      const fb = document.createElement('button');
      fb.className = `kd-btn kd-btn-sm ${this.trinketFilter === fid ? 'kd-btn-active' : ''}`;
      fb.dataset.focusId = `trinket_filter_${fid}`;
      fb.textContent = label;
      fb.onclick = () => {
        this.trinketFilter = fid;
        this.lastKey = '';
        this.render(state);
      };
      filters.appendChild(fb);
    }

    const tokenNote = document.createElement('div');
    tokenNote.style.fontSize = '12px';
    tokenNote.style.color = '#c7b599';
    tokenNote.style.display = 'inline-flex';
    tokenNote.style.alignItems = 'center';
    tokenNote.style.gap = '6px';
    tokenNote.innerHTML = `${iconSvg('gear', 14)} <span>Spend <b style="color:#b8dfc8;">${state.player.workshopTokens} Workshop Tokens</b> to temper trinkets up to Tier III (${glyphHtml('upgrade', this.activeDevice, this.gamepadStyle)} shortcut)</span>`;
    bar.append(filters, tokenNote);
    container.appendChild(bar);

    const grid = document.createElement('div');
    grid.style.display = 'grid';
    grid.style.gridTemplateColumns = 'repeat(auto-fill, minmax(272px, 1fr))';
    grid.style.gap = '10px';

    const filtered = TRINKETS.filter((tr) => {
      const tier = state.player.ownedTrinkets[tr.id] ?? 0;
      if (this.trinketFilter === 'OWNED') return tier > 0;
      if (this.trinketFilter === 'EQUIPPED') return state.player.equippedTrinkets.includes(tr.id);
      return true;
    });

    if (filtered.length === 0) {
      const empty = document.createElement('div');
      empty.style.padding = '22px';
      empty.style.textAlign = 'center';
      empty.style.color = '#bda98b';
      empty.style.border = '1px dashed rgba(184,148,94,0.28)';
      empty.textContent = 'No trinkets match this filter yet.';
      container.appendChild(empty);
      return container;
    }

    let markedFirstDefault = false;

    for (const tr of filtered) {
      const tier = state.player.ownedTrinkets[tr.id] ?? 0;
      const owned = tier > 0;
      const equipped = state.player.equippedTrinkets.includes(tr.id);

      const card = document.createElement('div');
      card.style.padding = '11px 13px';
      card.style.borderRadius = '2px';
      card.style.background = equipped
        ? 'linear-gradient(180deg, rgba(78, 50, 24, 0.56) 0%, rgba(36, 22, 14, 0.72) 100%)'
        : owned
          ? 'rgba(18, 17, 26, 0.88)'
          : 'rgba(11, 11, 16, 0.62)';
      card.style.border = equipped
        ? '1px solid #f4c25e'
        : owned
          ? '1px solid rgba(184,148,94,0.38)'
          : '1px dashed rgba(184,148,94,0.18)';
      card.style.boxShadow = equipped ? 'inset 0 0 18px rgba(244, 182, 82, 0.16)' : 'none';
      card.style.opacity = owned ? '1' : '0.62';
      card.style.display = 'flex';
      card.style.flexDirection = 'column';
      card.style.gap = '7px';

      // Diamond slot cost gems
      const slotPips = Array.from({ length: tr.slotCost }, () => '◆').join('');
      const tierPipsHtml = Array.from({ length: tr.maxTier }, (_, idx) => {
        const active = owned && idx < tier;
        const roman = TIER_ROMAN[idx] ?? String(idx + 1);
        return `<span style="display:inline-block;padding:1px 6px;border-radius:2px;font-size:10px;font-weight:700;border:1px solid ${
          active ? '#f4c25e' : 'rgba(184,148,94,0.24)'
        };background:${active ? 'rgba(244,194,94,0.22)' : 'rgba(14,13,20,0.6)'};color:${
          active ? '#ffeaa8' : '#7b7162'
        };">${roman}</span>`;
      }).join('');

      const sourceName =
        tr.sourceBiome === 'SHOP' ? "Scrounge's Shop" : (getBiome(tr.sourceBiome)?.name ?? tr.sourceBiome);

      card.innerHTML = `
        <div style="display:flex;align-items:center;gap:10px;">
          ${trinketMedallionSvg(tr.id, equipped, owned)}
          <div style="flex:1;min-width:0;">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;">
              <strong style="color:${equipped ? '#ffebb2' : '#efe2c7'};font-size:14px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${tr.name}</strong>
              <span class="kd-badge" style="font-size:10px;padding:1px 6px;color:#f2c66d;flex-shrink:0;" title="${tr.slotCost} slot${tr.slotCost > 1 ? 's' : ''}">${slotPips} ${tr.slotCost}</span>
            </div>
            <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;margin-top:4px;">
              <span style="display:flex;gap:4px;align-items:center;">${tierPipsHtml}</span>
              <span style="font-size:10px;color:#bda98b;">${owned ? `Tier ${TIER_ROMAN[Math.min(2, tier - 1)]}/${TIER_ROMAN[tr.maxTier - 1]}` : `Found: ${sourceName}`}</span>
            </div>
          </div>
        </div>
        <div style="font-size:12px;color:#d6c8ad;line-height:1.38;">${tr.description}</div>
      `;

      if (owned) {
        const note = tr.tierNotes[Math.max(0, tier - 1)];
        if (note) {
          const noteEl = document.createElement('div');
          noteEl.style.fontSize = '11px';
          noteEl.style.color = '#9fdcb5';
          noteEl.textContent = note;
          card.appendChild(noteEl);
        }

        const btnRow = document.createElement('div');
        btnRow.style.display = 'flex';
        btnRow.style.gap = '6px';
        btnRow.style.marginTop = 'auto';
        btnRow.style.paddingTop = '4px';

        const eqBtn = document.createElement('button');
        eqBtn.className = `kd-btn kd-btn-sm ${equipped ? 'kd-btn-active' : ''}`;
        eqBtn.dataset.focusId = `trinket_eq_${tr.id}`;
        eqBtn.dataset.trinketId = tr.id;
        if (!markedFirstDefault) {
          eqBtn.dataset.focusDefault = 'true';
          markedFirstDefault = true;
        }
        eqBtn.textContent = equipped ? 'UNEQUIP' : 'EQUIP';
        eqBtn.onclick = () => this.cb.onToggleEquipTrinket(tr.id);
        btnRow.appendChild(eqBtn);

        if (tier < tr.maxTier) {
          const cost = tr.upgradeCosts[tier - 1] ?? 1;
          const upBtn = document.createElement('button');
          upBtn.className = 'kd-btn kd-btn-sm';
          upBtn.dataset.focusId = `trinket_up_${tr.id}`;
          upBtn.dataset.trinketId = tr.id;
          upBtn.innerHTML = `${iconSvg('gear', 12)} <span>TIER ${TIER_ROMAN[tier] ?? tier + 1} (${cost})</span>`;
          upBtn.disabled = state.player.workshopTokens < cost;
          upBtn.onclick = () => this.cb.onUpgradeTrinket(tr.id);
          btnRow.appendChild(upBtn);
        }

        card.appendChild(btnRow);
      }

      grid.appendChild(card);
    }

    container.appendChild(grid);
    return container;
  }

  private buildShopTab(state: SimState): HTMLElement {
    const wrap = document.createElement('div');
    wrap.style.display = 'flex';
    wrap.style.flexDirection = 'column';
    wrap.style.gap = '10px';

    const discountPct = Math.round(Math.min(0.25, state.progression.scroungePartsCollected * 0.05) * 100);

    // Salvage Ledger banner
    const salvageBanner = document.createElement('div');
    salvageBanner.style.display = 'flex';
    salvageBanner.style.justifyContent = 'space-between';
    salvageBanner.style.alignItems = 'center';
    salvageBanner.style.flexWrap = 'wrap';
    salvageBanner.style.gap = '8px';
    salvageBanner.style.padding = '10px 14px';
    salvageBanner.style.background = 'rgba(24, 19, 30, 0.84)';
    salvageBanner.style.border = '1px solid rgba(184,148,94,0.34)';
    salvageBanner.style.borderRadius = '2px';
    salvageBanner.style.fontSize = '12px';
    salvageBanner.innerHTML = `
      <span style="display:inline-flex;align-items:center;gap:7px;color:#e5d4b6;">
        ${iconSvg('wrench', 15)}
        <span>Scrounge's Salvage Ledger — <b style="color:#f0c078;">${state.progression.scroungePartsCollected} Parts</b> recovered${discountPct > 0 ? ` (<b style="color:#9fe2b4;">-${discountPct}% discount</b>)` : ''}</span>
      </span>
      <span style="display:inline-flex;align-items:center;gap:6px;color:#b8dfc8;">
        ${iconSvg('gear', 14)} <span>Workshop Tokens: <b>${state.player.workshopTokens}</b></span>
      </span>
    `;
    wrap.appendChild(salvageBanner);

    if (!state.progression.scroungeRescued) {
      const hint = document.createElement('div');
      hint.style.padding = '28px 22px';
      hint.style.textAlign = 'center';
      hint.style.background = 'rgba(13, 12, 19, 0.78)';
      hint.style.border = '1px dashed rgba(184,148,94,0.34)';
      hint.style.borderRadius = '2px';
      hint.innerHTML = `
        <div style="margin-bottom:8px;">${iconSvg('wrench', 28)}</div>
        <div style="font-size:17px;color:#f4c76b;margin-bottom:6px;letter-spacing:0.06em;">Scrounge's Pack is Missing</div>
        <div style="font-size:13px;color:#c8b698;max-width:520px;margin:0 auto;line-height:1.5;">
          Scrounge the merchant was last seen trapped inside <b>Trapper's Lodge</b>. Rescue him to unlock his curiosities, extra trinket slots, Cartographer's Pins, and oil vials here.
        </div>
      `;
      wrap.appendChild(hint);
      return wrap;
    }

    const discountRate = Math.min(0.25, state.progression.scroungePartsCollected * 0.05);
    let markedDefault = false;

    for (const item of SHOP_ITEMS) {
      const bought = state.progression.shopPurchases[item.id] ?? 0;
      const alreadyOwned =
        (item.kind === 'trinket' && Boolean(item.trinketId) && (state.player.ownedTrinkets[item.trinketId!] ?? 0) > 0) ||
        (item.kind === 'map_markers' && state.progression.mapMarkersOwned) ||
        (item.kind === 'crown_hat' && state.player.wearingCrownHat);
      const effectiveBought = alreadyOwned ? Math.max(bought, item.maxPurchases) : bought;
      const soldOut = effectiveBought >= item.maxPurchases;
      const effectivePrice = Math.max(1, Math.round(item.price * (1 - discountRate)));

      const row = document.createElement('div');
      row.style.display = 'flex';
      row.style.justifyContent = 'space-between';
      row.style.alignItems = 'center';
      row.style.gap = '12px';
      row.style.padding = '11px 14px';
      row.style.background = soldOut ? 'rgba(14, 13, 20, 0.56)' : 'rgba(18, 16, 26, 0.86)';
      row.style.border = '1px solid rgba(184,148,94,0.3)';
      row.style.borderRadius = '2px';

      const emblemHtml =
        item.kind === 'trinket' && item.trinketId
          ? trinketMedallionSvg(item.trinketId, false, true)
          : item.kind === 'oil_vial'
            ? iconSvg('vial_full', 26)
            : item.kind === 'map_markers'
              ? iconSvg('compass', 26)
              : item.kind === 'crown_hat'
                ? iconSvg('crown', 26)
                : iconSvg('trinket', 26);

      const left = document.createElement('div');
      left.style.display = 'flex';
      left.style.alignItems = 'center';
      left.style.gap = '12px';
      left.innerHTML = `
        <div style="width:36px;display:flex;justify-content:center;flex-shrink:0;">${emblemHtml}</div>
        <div>
          <div style="font-weight:700;color:#f8e6bf;">${item.name} <span style="font-weight:400;font-size:11px;color:#bda98b;">(${effectiveBought}/${item.maxPurchases})</span></div>
          <div style="font-size:12px;color:#cfc0a6;margin-top:2px;">${item.description}</div>
        </div>
      `;

      const buy = document.createElement('button');
      buy.className = `kd-btn kd-btn-sm ${!soldOut ? 'kd-btn-primary' : ''}`;
      buy.dataset.focusId = `shop_buy_${item.id}`;
      buy.disabled = soldOut || state.player.sparks < effectivePrice;
      if (!buy.disabled && !markedDefault) {
        buy.dataset.focusDefault = 'true';
        markedDefault = true;
      }
      buy.innerHTML = soldOut
        ? `<span>${alreadyOwned ? 'OWNED' : 'SOLD OUT'}</span>`
        : `${iconSvg('spark', 12)} <span>BUY ${effectivePrice}</span>`;
      buy.onclick = () => this.cb.onBuyShopItem(item.id);

      row.append(left, buy);
      wrap.appendChild(row);
    }

    return wrap;
  }

  private buildMailTab(state: SimState): HTMLElement {
    const mail = getUnlockedMail(state.progression);
    const wrap = document.createElement('div');
    wrap.style.display = 'grid';
    wrap.style.gridTemplateColumns = 'minmax(220px, 260px) 1fr';
    wrap.style.gap = '16px';

    if (mail.length === 0) {
      wrap.style.display = 'block';
      wrap.innerHTML = `<div style="color:#bda98b;padding:24px;text-align:center;border:1px dashed rgba(184,148,94,0.28);">The wooden postbox stands empty for now.</div>`;
      return wrap;
    }

    const activeMail = mail.find((m) => m.id === this.selectedMailId) ?? mail[0];

    const list = document.createElement('div');
    list.style.display = 'flex';
    list.style.flexDirection = 'column';
    list.style.gap = '7px';

    for (let i = 0; i < mail.length; i++) {
      const entry = mail[i];
      const unread = !state.progression.readMailIds.includes(entry.id);
      const isSelected = activeMail.id === entry.id;
      const btn = document.createElement('button');
      btn.className = `kd-btn kd-btn-sm ${isSelected ? 'kd-btn-active' : ''}`;
      btn.dataset.focusId = `mail_${entry.id}`;
      if (isSelected) btn.dataset.focusDefault = 'true';
      btn.style.justifyContent = 'flex-start';
      btn.style.textAlign = 'left';
      btn.style.padding = '8px 11px';
      btn.innerHTML = `
        ${iconSvg(unread ? 'mail_unread' : 'mail', 18)}
        <div style="min-width:0;flex:1;">
          <div style="font-weight:700;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${entry.subject}</div>
          <div style="font-size:10px;opacity:0.8;margin-top:1px;">From: ${entry.sender}</div>
        </div>
      `;
      btn.onclick = () => {
        this.selectedMailId = entry.id;
        this.cb.onMarkMailRead(entry.id);
        this.lastKey = '';
        this.render(state);
      };
      list.appendChild(btn);
    }

    // Weathered Gothic Parchment Letter Sheet (s_largeblankpage inspiration)
    const reader = document.createElement('div');
    reader.className = 'kd-parchment';
    reader.style.padding = '22px 26px';
    reader.style.position = 'relative';
    reader.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:flex-start;border-bottom:1px solid rgba(94,68,38,0.34);padding-bottom:10px;margin-bottom:14px;">
        <div>
          <div style="font-size:10px;letter-spacing:0.22em;color:#78522c;font-weight:700;">DISPATCH FROM ${activeMail.sender.toUpperCase()}</div>
          <div style="font-size:20px;font-weight:700;color:#23180f;margin-top:3px;letter-spacing:0.03em;">${activeMail.subject}</div>
        </div>
        <svg width="32" height="32" viewBox="0 0 32 32" fill="none" aria-hidden="true">
          <circle cx="16" cy="16" r="12" fill="#9c292f" stroke="#5c1519" stroke-width="1.8"/>
          <circle cx="16" cy="16" r="8" fill="none" stroke="#d86c68" stroke-width="1" stroke-dasharray="2 2"/>
          <path d="M16 10 L18.5 16 L16 22 L13.5 16 Z" fill="#f0b688"/>
        </svg>
      </div>
      <div style="font-size:14px;line-height:1.72;color:#2b1f15;white-space:pre-line;font-style:italic;">${activeMail.body}</div>
      <div style="margin-top:18px;padding-top:10px;border-top:1px dashed rgba(94,68,38,0.28);text-align:right;font-size:12px;color:#5c4024;letter-spacing:0.08em;">
        — ${activeMail.sender}
      </div>
    `;

    wrap.append(list, reader);
    return wrap;
  }

  private buildFamilyTab(state: SimState): HTMLElement {
    const wrap = document.createElement('div');
    wrap.style.display = 'flex';
    wrap.style.flexDirection = 'column';
    wrap.style.gap = '12px';

    const rescuedCount = state.progression.rescuedFamily.length;
    const diorama = document.createElement('div');
    diorama.style.padding = '14px 18px';
    diorama.style.borderRadius = '2px';
    diorama.style.background =
      'radial-gradient(ellipse at 50% 90%, rgba(235, 138, 46, 0.28) 0%, rgba(18, 14, 24, 0.92) 72%)';
    diorama.style.border = '1px solid rgba(238, 190, 96, 0.44)';
    diorama.style.display = 'flex';
    diorama.style.flexDirection = 'column';
    diorama.style.gap = '10px';

    const dioramaSlots = FAMILY_META.map((m) => {
      const safe = state.progression.rescuedFamily.includes(m.id);
      return `
        <div style="flex:1;min-width:130px;text-align:center;padding:10px 8px;border-radius:2px;background:${
          safe ? 'rgba(66, 46, 24, 0.54)' : 'rgba(13, 12, 20, 0.56)'
        };border:1px ${safe ? 'solid rgba(244,194,96,0.56)' : 'dashed rgba(180,162,132,0.24)'};">
          <div style="display:flex;justify-content:center;filter:${safe ? 'drop-shadow(0 0 8px rgba(246,184,82,0.45))' : 'grayscale(1) opacity(0.32)'};">
            ${iconSvg(m.icon, 36)}
          </div>
          <div style="font-size:12px;font-weight:700;color:${safe ? '#ffebb2' : '#7d7263'};margin-top:5px;">${m.name}</div>
          <div style="font-size:10px;color:${safe ? '#9eeab4' : '#968470'};margin-top:2px;">${safe ? 'Warm by the Hearth' : 'Still Missing'}</div>
        </div>
      `;
    }).join('');

    diorama.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:6px;">
        <div style="font-size:11px;letter-spacing:0.18em;color:#f4c56a;font-weight:700;">SONGBIRD CAMPFIRE HEARTH</div>
        <div style="font-size:12px;color:#dfd0b4;">${
          rescuedCount >= 4
            ? 'All four kin are reunited beside Cinder’s lantern.'
            : `${rescuedCount} of 4 kin sheltered around the glowing embers.`
        }</div>
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;">${dioramaSlots}</div>
    `;
    wrap.appendChild(diorama);

    for (const member of FAMILY_META) {
      const rescued = state.progression.rescuedFamily.includes(member.id);
      const card = document.createElement('div');
      card.style.padding = '12px 15px';
      card.style.borderRadius = '2px';
      card.style.background = rescued ? 'rgba(56, 42, 26, 0.44)' : 'rgba(14, 13, 20, 0.72)';
      card.style.border = rescued
        ? '1px solid rgba(244, 194, 96, 0.5)'
        : '1px dashed rgba(184,148,94,0.24)';
      card.innerHTML = `
        <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;">
          <div style="display:flex;align-items:center;gap:10px;">
            <span style="opacity:${rescued ? '1' : '0.45'};">${iconSvg(member.icon, 26)}</span>
            <div>
              <strong style="font-size:15px;color:${rescued ? '#ffe8a8' : '#b8a990'};">${member.name}</strong>
              <span style="font-size:11px;color:#a99980;margin-left:8px;">${member.role}</span>
            </div>
          </div>
          <span class="kd-badge" style="color:${rescued ? '#a6f0b8' : '#d6a47c'};">${rescued ? 'SAFE AT CAMP' : 'MISSING'}</span>
        </div>
        <div style="font-size:13px;color:#d6c7ac;margin-top:6px;padding-left:36px;font-style:${rescued ? 'italic' : 'normal'};">${rescued ? `“${member.campLine}”` : member.clue}</div>
      `;
      wrap.appendChild(card);
    }

    // Optional Royal Gilt Paper Crown toggle if purchased
    const ownsCrown =
      (state.progression.shopPurchases.shop_crown_hat ?? state.progression.shopPurchases.crown_hat ?? 0) > 0;
    if (ownsCrown) {
      const crownRow = document.createElement('div');
      crownRow.style.display = 'flex';
      crownRow.style.justifyContent = 'space-between';
      crownRow.style.alignItems = 'center';
      crownRow.style.padding = '10px 14px';
      crownRow.style.border = '1px solid rgba(244, 198, 92, 0.45)';
      crownRow.style.borderRadius = '2px';
      crownRow.style.background = 'rgba(34, 26, 18, 0.6)';
      crownRow.innerHTML = `<span style="display:inline-flex;align-items:center;gap:8px;">${iconSvg('crown', 20)} <span>Royal Gilt Paper Crown Cosmetic</span></span>`;
      const btn = document.createElement('button');
      btn.className = `kd-btn kd-btn-sm ${state.player.wearingCrownHat ? 'kd-btn-active' : ''}`;
      btn.dataset.focusId = 'tent_toggle_crown';
      btn.dataset.focusDefault = 'true';
      btn.textContent = state.player.wearingCrownHat ? 'WEARING CROWN' : 'WEAR CROWN';
      btn.onclick = () => this.cb.onToggleCrownHat();
      crownRow.appendChild(btn);
      wrap.appendChild(crownRow);
    }

    return wrap;
  }

  public dispose(): void {
    this.focus.clear();
    this.root.remove();
  }
}
