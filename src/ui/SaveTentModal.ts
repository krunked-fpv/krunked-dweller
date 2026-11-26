/**
 * Krunked Dweller — Campfire Save Tent Sanctuary Modal
 *
 * Interactive sanctuary tabs:
 * 1. Trinket Bench: equip/unequip up to trinketSlotCapacity + Tier 1–3 Workshop Token upgrades
 * 2. Scrounge's Shop: buy trinkets/slots/vials/Crown Hat once Scrounge is rescued
 * 3. Postbox Mail: read unlocked gothic letters with unread wax-seal badges
 * 4. Family Camp: rescued songbird kin status + Crown Hat cosmetic toggle
 * Plus instant Fast Travel trigger to Kingdom Map.
 */

import type { FamilyMemberId, SimState, TrinketId } from '../contracts/index.ts';
import { getRoom } from '../data/world.ts';
import { TRINKETS } from '../data/trinkets.ts';
import { getUnlockedMail, SHOP_ITEMS } from '../data/shopAndMail.ts';
import { getUsedTrinketSlots } from '../sim/trinkets.ts';
import { ensureStorybookUiStyles } from './HudOverlay.ts';

type TentTab = 'TRINKETS' | 'SHOP' | 'MAIL' | 'FAMILY';

export interface SaveTentCallbacks {
  onToggleEquipTrinket: (id: TrinketId) => void;
  onUpgradeTrinket: (id: TrinketId) => void;
  onBuyShopItem: (itemId: string) => void;
  onMarkMailRead: (mailId: string) => void;
  onToggleCrownHat: () => void;
  onOpenFastTravel: () => void;
  onLeaveCamp: () => void;
}

const FAMILY_META: ReadonlyArray<{ id: FamilyMemberId; name: string; clue: string; campLine: string }> = [
  {
    id: 'pip',
    name: 'Pip',
    clue: 'Lost inside the echoing conduits of The Sluice Drains.',
    campLine: 'Warming tiny feathers beside the embers, whistling a hopeful tune.',
  },
  {
    id: 'bramble_briar',
    name: 'Bramble & Briar',
    clue: 'Trapped near the misty piers of Lantern Docks.',
    campLine: 'Tying miniature matchstick knots and arguing over who spotted the lighthouse first.',
  },
  {
    id: 'wren',
    name: 'Wren',
    clue: 'Held captive in the mirrored halls of the Porcelain Atelier.',
    campLine: 'Polishing your spare oil vials and watching over the tent lantern.',
  },
  {
    id: 'mother_finch',
    name: 'Mother Finch',
    clue: 'Awaits news at the Hollow Well sanctuary until all kin return.',
    campLine: 'Keeps the hearth steady and tends the family nest.',
  },
];

export class SaveTentModal {
  private readonly root: HTMLDivElement;
  private readonly cb: SaveTentCallbacks;
  private activeTab: TentTab = 'TRINKETS';
  private selectedMailId: string | null = null;
  private lastKey = '';

  constructor(parent: HTMLElement, callbacks: SaveTentCallbacks) {
    ensureStorybookUiStyles();
    this.cb = callbacks;

    this.root = document.createElement('div');
    this.root.style.position = 'absolute';
    this.root.style.inset = '0';
    this.root.style.display = 'none';
    this.root.style.alignItems = 'center';
    this.root.style.justifyContent = 'center';
    this.root.style.background =
      'radial-gradient(ellipse at 50% 60%, rgba(56, 32, 16, 0.56) 0%, rgba(8, 7, 13, 0.88) 76%)';
    this.root.style.pointerEvents = 'auto';
    parent.appendChild(this.root);
  }

  public forceRefresh(): void {
    this.lastKey = '';
  }

  public update(state: SimState): void {
    if (state.screen !== 'SAVE_TENT') {
      this.root.style.display = 'none';
      this.lastKey = '';
      return;
    }

    this.root.style.display = 'flex';
    const key = JSON.stringify({
      tab: this.activeTab,
      mail: this.selectedMailId,
      room: state.roomId,
      sparks: state.player.sparks,
      tokens: state.player.workshopTokens,
      cap: state.player.trinketSlotCapacity,
      eq: state.player.equippedTrinkets,
      own: state.player.ownedTrinkets,
      crown: state.player.wearingCrownHat,
      shop: state.progression.shopPurchases,
      scrounge: state.progression.scroungeRescued,
      readMail: state.progression.readMailIds,
      fam: state.progression.rescuedFamily,
    });
    if (key === this.lastKey) return;
    this.lastKey = key;

    this.render(state);
  }

  private render(state: SimState): void {
    this.root.innerHTML = '';

    const modal = document.createElement('div');
    modal.className = 'kd-panel';
    modal.style.width = 'min(880px, 94vw)';
    modal.style.maxHeight = '88vh';
    modal.style.display = 'flex';
    modal.style.flexDirection = 'column';
    modal.style.overflow = 'hidden';

    const room = getRoom(state.roomId);
    const usedSlots = getUsedTrinketSlots(state);
    const unlockedMail = getUnlockedMail(state.progression);
    const unreadCount = unlockedMail.filter((m) => !state.progression.readMailIds.includes(m.id)).length;

    // Header
    const head = document.createElement('div');
    head.style.display = 'flex';
    head.style.justifyContent = 'space-between';
    head.style.alignItems = 'center';
    head.style.flexWrap = 'wrap';
    head.style.gap = '10px';
    head.style.padding = '14px 20px';
    head.style.borderBottom = '1px solid rgba(216,177,108,0.34)';
    head.innerHTML = `
      <div>
        <div style="font-size:11px;letter-spacing:0.2em;color:#e5a956;">SAVE TENT SANCTUARY</div>
        <div style="font-size:20px;font-weight:700;letter-spacing:0.08em;color:#f8ead0;">${room?.name ?? state.roomId}</div>
      </div>
      <div style="display:flex;gap:12px;align-items:center;font-size:13px;">
        <span class="kd-badge" style="color:#ffcf66;">✦ ${state.player.sparks} Sparks</span>
        <span class="kd-badge" style="color:#b8dfc8;">⚙ ${state.player.workshopTokens} Tokens</span>
        <span class="kd-badge">Slots ${usedSlots} / ${state.player.trinketSlotCapacity}</span>
      </div>
    `;

    const headBtns = document.createElement('div');
    headBtns.style.display = 'flex';
    headBtns.style.gap = '8px';

    const travelBtn = document.createElement('button');
    travelBtn.className = 'kd-btn kd-btn-sm';
    travelBtn.textContent = 'FAST TRAVEL';
    travelBtn.onclick = () => this.cb.onOpenFastTravel();

    const leaveBtn = document.createElement('button');
    leaveBtn.className = 'kd-btn kd-btn-sm kd-btn-primary';
    leaveBtn.textContent = 'LEAVE CAMP';
    leaveBtn.onclick = () => this.cb.onLeaveCamp();

    headBtns.append(travelBtn, leaveBtn);
    head.appendChild(headBtns);
    modal.appendChild(head);

    // Tab bar
    const tabBar = document.createElement('div');
    tabBar.style.display = 'flex';
    tabBar.style.gap = '8px';
    tabBar.style.padding = '10px 20px';
    tabBar.style.borderBottom = '1px solid rgba(216,177,108,0.22)';
    tabBar.style.flexWrap = 'wrap';

    const tabs: Array<[TentTab, string]> = [
      ['TRINKETS', 'Trinket Bench'],
      ['SHOP', "Scrounge's Shop"],
      ['MAIL', unreadCount > 0 ? `Postbox Mail (${unreadCount} New)` : 'Postbox Mail'],
      ['FAMILY', `Family Camp (${state.progression.rescuedFamily.length}/4)`],
    ];
    for (const [id, label] of tabs) {
      const b = document.createElement('button');
      b.className = `kd-btn kd-btn-sm ${this.activeTab === id ? 'kd-btn-active' : ''}`;
      b.textContent = label;
      b.onclick = () => {
        this.activeTab = id;
        this.lastKey = '';
        this.render(state);
      };
      tabBar.appendChild(b);
    }
    modal.appendChild(tabBar);

    const body = document.createElement('div');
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

    modal.appendChild(body);
    this.root.appendChild(modal);
  }

  private buildTrinketsTab(state: SimState): HTMLElement {
    const grid = document.createElement('div');
    grid.style.display = 'grid';
    grid.style.gridTemplateColumns = 'repeat(auto-fill, minmax(252px, 1fr))';
    grid.style.gap = '10px';

    for (const tr of TRINKETS) {
      const tier = state.player.ownedTrinkets[tr.id] ?? 0;
      const owned = tier > 0;
      const equipped = state.player.equippedTrinkets.includes(tr.id);

      const card = document.createElement('div');
      card.style.padding = '11px 13px';
      card.style.borderRadius = '5px';
      card.style.background = equipped
        ? 'rgba(84, 52, 24, 0.45)'
        : owned
          ? 'rgba(20, 18, 28, 0.82)'
          : 'rgba(12, 11, 16, 0.55)';
      card.style.border = equipped
        ? '1px solid #f4c25e'
        : owned
          ? '1px solid rgba(216,177,108,0.36)'
          : '1px dashed rgba(216,177,108,0.18)';
      card.style.opacity = owned ? '1' : '0.58';
      card.style.display = 'flex';
      card.style.flexDirection = 'column';
      card.style.gap = '5px';

      const slotPips = '◆'.repeat(tr.slotCost);
      const tierText = owned ? `Tier ${tier}/${tr.maxTier}` : `Found: ${tr.sourceBiome}`;
      card.innerHTML = `
        <div style="display:flex;justify-content:space-between;align-items:center;">
          <strong style="color:${equipped ? '#ffe8a3' : '#efe2c7'};font-size:14px;">${tr.name}</strong>
          <span style="font-size:11px;color:#e8b764;">${slotPips}</span>
        </div>
        <div style="font-size:11px;color:#bda98b;">${tierText}</div>
        <div style="font-size:12px;color:#d6c8ad;line-height:1.35;">${tr.description}</div>
      `;

      if (owned) {
        const note = tr.tierNotes[Math.max(0, tier - 1)];
        if (note) {
          const noteEl = document.createElement('div');
          noteEl.style.fontSize = '11px';
          noteEl.style.color = '#a6d9b8';
          noteEl.textContent = note;
          card.appendChild(noteEl);
        }

        const btnRow = document.createElement('div');
        btnRow.style.display = 'flex';
        btnRow.style.gap = '6px';
        btnRow.style.marginTop = '4px';

        const eqBtn = document.createElement('button');
        eqBtn.className = `kd-btn kd-btn-sm ${equipped ? 'kd-btn-active' : ''}`;
        eqBtn.textContent = equipped ? 'UNEQUIP' : 'EQUIP';
        eqBtn.onclick = () => this.cb.onToggleEquipTrinket(tr.id);
        btnRow.appendChild(eqBtn);

        if (tier < tr.maxTier) {
          const cost = tr.upgradeCosts[tier - 1] ?? 1;
          const upBtn = document.createElement('button');
          upBtn.className = 'kd-btn kd-btn-sm';
          upBtn.textContent = `UPGRADE (⚙ ${cost})`;
          upBtn.disabled = state.player.workshopTokens < cost;
          upBtn.onclick = () => this.cb.onUpgradeTrinket(tr.id);
          btnRow.appendChild(upBtn);
        }

        card.appendChild(btnRow);
      }

      grid.appendChild(card);
    }

    return grid;
  }

  private buildShopTab(state: SimState): HTMLElement {
    const wrap = document.createElement('div');
    wrap.style.display = 'flex';
    wrap.style.flexDirection = 'column';
    wrap.style.gap = '10px';

    if (!state.progression.scroungeRescued) {
      const hint = document.createElement('div');
      hint.style.padding = '22px';
      hint.style.textAlign = 'center';
      hint.style.background = 'rgba(14, 12, 20, 0.72)';
      hint.style.border = '1px dashed rgba(216,177,108,0.34)';
      hint.style.borderRadius = '6px';
      hint.innerHTML = `
        <div style="font-size:17px;color:#f4c76b;margin-bottom:6px;">Scrounge's Pack is Missing</div>
        <div style="font-size:13px;color:#c8b698;">
          Scrounge the merchant was last seen trapped inside <b>Trapper's Lodge</b>. Rescue him to unlock his curiosities, extra trinket slots, and oil vials here!
        </div>
      `;
      wrap.appendChild(hint);
      return wrap;
    }

    for (const item of SHOP_ITEMS) {
      const bought = state.progression.shopPurchases[item.id] ?? 0;
      const soldOut = bought >= item.maxPurchases;

      const row = document.createElement('div');
      row.style.display = 'flex';
      row.style.justifyContent = 'space-between';
      row.style.alignItems = 'center';
      row.style.gap = '12px';
      row.style.padding = '11px 14px';
      row.style.background = 'rgba(16, 14, 24, 0.8)';
      row.style.border = '1px solid rgba(216,177,108,0.3)';
      row.style.borderRadius = '5px';

      const info = document.createElement('div');
      info.innerHTML = `
        <div style="font-weight:700;color:#f8e6bf;">${item.name} <span style="font-weight:400;font-size:11px;color:#bda98b;">(${bought}/${item.maxPurchases})</span></div>
        <div style="font-size:12px;color:#cfc0a6;">${item.description}</div>
      `;

      const buy = document.createElement('button');
      buy.className = `kd-btn kd-btn-sm ${!soldOut ? 'kd-btn-primary' : ''}`;
      buy.textContent = soldOut ? 'SOLD OUT' : `BUY ✦ ${item.price}`;
      buy.disabled = soldOut || state.player.sparks < item.price;
      buy.onclick = () => this.cb.onBuyShopItem(item.id);

      row.append(info, buy);
      wrap.appendChild(row);
    }

    return wrap;
  }

  private buildMailTab(state: SimState): HTMLElement {
    const mail = getUnlockedMail(state.progression);
    const wrap = document.createElement('div');
    wrap.style.display = 'grid';
    wrap.style.gridTemplateColumns = '240px 1fr';
    wrap.style.gap = '14px';

    if (mail.length === 0) {
      wrap.style.display = 'block';
      wrap.innerHTML = `<div style="color:#bda98b;padding:18px;">The wooden postbox stands empty for now.</div>`;
      return wrap;
    }

    const activeMail = mail.find((m) => m.id === this.selectedMailId) ?? mail[0];

    const list = document.createElement('div');
    list.style.display = 'flex';
    list.style.flexDirection = 'column';
    list.style.gap = '6px';

    for (const entry of mail) {
      const unread = !state.progression.readMailIds.includes(entry.id);
      const btn = document.createElement('button');
      btn.className = `kd-btn kd-btn-sm ${activeMail.id === entry.id ? 'kd-btn-active' : ''}`;
      btn.style.textAlign = 'left';
      btn.innerHTML = `
        <div style="font-weight:700;">${unread ? '● ' : ''}${entry.subject}</div>
        <div style="font-size:11px;opacity:0.8;">From: ${entry.sender}</div>
      `;
      btn.onclick = () => {
        this.selectedMailId = entry.id;
        this.cb.onMarkMailRead(entry.id);
        this.lastKey = '';
        this.render(state);
      };
      list.appendChild(btn);
    }

    const reader = document.createElement('div');
    reader.style.padding = '16px 18px';
    reader.style.background = 'rgba(235, 221, 192, 0.08)';
    reader.style.border = '1px solid rgba(216,177,108,0.34)';
    reader.style.borderRadius = '5px';
    reader.innerHTML = `
      <div style="font-size:11px;letter-spacing:0.15em;color:#e2b262;">FROM ${activeMail.sender.toUpperCase()}</div>
      <div style="font-size:18px;font-weight:700;color:#f9ebcf;margin:4px 0 12px;">${activeMail.subject}</div>
      <div style="font-size:14px;line-height:1.65;color:#e3d6bc;white-space:pre-line;">${activeMail.body}</div>
    `;

    wrap.append(list, reader);
    return wrap;
  }

  private buildFamilyTab(state: SimState): HTMLElement {
    const wrap = document.createElement('div');
    wrap.style.display = 'flex';
    wrap.style.flexDirection = 'column';
    wrap.style.gap = '10px';

    for (const member of FAMILY_META) {
      const rescued = state.progression.rescuedFamily.includes(member.id);
      const card = document.createElement('div');
      card.style.padding = '12px 15px';
      card.style.borderRadius = '5px';
      card.style.background = rescued ? 'rgba(66, 54, 32, 0.38)' : 'rgba(14, 13, 20, 0.65)';
      card.style.border = rescued
        ? '1px solid rgba(244, 194, 96, 0.55)'
        : '1px dashed rgba(216, 177, 108, 0.25)';
      card.innerHTML = `
        <div style="display:flex;justify-content:space-between;align-items:center;">
          <strong style="font-size:15px;color:${rescued ? '#ffe8a8' : '#b8a990'};">${member.name}</strong>
          <span class="kd-badge" style="color:${rescued ? '#a6f0b8' : '#d6a47c'};">${rescued ? 'SAFE AT CAMP' : 'MISSING'}</span>
        </div>
        <div style="font-size:13px;color:#d6c7ac;margin-top:4px;">${rescued ? member.campLine : member.clue}</div>
      `;
      wrap.appendChild(card);
    }

    // Optional Crown Hat toggle if bought
    const ownsCrown = (state.progression.shopPurchases.crown_hat ?? 0) > 0;
    if (ownsCrown) {
      const crownRow = document.createElement('div');
      crownRow.style.display = 'flex';
      crownRow.style.justifyContent = 'space-between';
      crownRow.style.alignItems = 'center';
      crownRow.style.padding = '10px 14px';
      crownRow.style.border = '1px solid rgba(244, 198, 92, 0.45)';
      crownRow.style.borderRadius = '5px';
      crownRow.innerHTML = `<span>Royal Crown Hat Cosmetic</span>`;
      const btn = document.createElement('button');
      btn.className = `kd-btn kd-btn-sm ${state.player.wearingCrownHat ? 'kd-btn-active' : ''}`;
      btn.textContent = state.player.wearingCrownHat ? 'WEARING CROWN' : 'WEAR CROWN';
      btn.onclick = () => this.cb.onToggleCrownHat();
      crownRow.appendChild(btn);
      wrap.appendChild(crownRow);
    }

    return wrap;
  }

  public dispose(): void {
    this.root.remove();
  }
}
