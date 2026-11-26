/**
 * Krunked Dweller — Gothic Storybook HUD Overlay
 *
 * Zero external fonts or network assets. Uses cached previous values to avoid
 * per-frame DOM thrashing at 120 FPS while rendering:
 * - Living Matchstick Flame Health Bar & Relight +35% Buff glow
 * - Oil Vial Pips, Flaming Vessel Charge Gauge, Sparks, Golden Feathers, Spirits
 * - World-projected Oil Vial Active-Reload Timing Ring above Cinder
 * - Boss Health Bar & Gothic Title Banner with Phase indicator
 * - Compact Mini-Map, Speedrun / Mode Timer, Room Banner Toast, and r_Well_01 Controls Legend
 */

import {
  PHYSICS,
  type KeyBindings,
  type SimState,
} from '../contracts/index.ts';
import { getBiome } from '../data/biomes.ts';
import { getBossDef } from '../data/bosses.ts';
import { getRoom, ROOMS, START_ROOM_ID } from '../data/world.ts';
import { computeTrinketStats } from '../sim/trinkets.ts';
import { formatKeyCode } from '../input/InputManager.ts';

let stylesInjected = false;

export function ensureStorybookUiStyles(): void {
  if (stylesInjected || typeof document === 'undefined') return;
  stylesInjected = true;
  const style = document.createElement('style');
  style.id = 'kd-storybook-ui-styles';
  style.textContent = `
    .kd-panel {
      background: linear-gradient(180deg, rgba(20, 18, 28, 0.94) 0%, rgba(12, 11, 18, 0.96) 100%);
      border: 1px solid rgba(216, 177, 108, 0.45);
      box-shadow: 0 14px 40px rgba(0, 0, 0, 0.72), inset 0 1px 0 rgba(255, 236, 196, 0.12);
      border-radius: 6px;
      color: #e9dec6;
      font-family: 'Palatino Linotype', 'Book Antiqua', Palatino, Georgia, serif;
    }
    .kd-btn {
      background: linear-gradient(180deg, rgba(44, 38, 56, 0.95) 0%, rgba(25, 21, 34, 0.98) 100%);
      border: 1px solid rgba(216, 177, 108, 0.5);
      color: #f3e8d2;
      padding: 9px 18px;
      border-radius: 4px;
      font-family: inherit;
      font-size: 14px;
      letter-spacing: 0.06em;
      cursor: pointer;
      transition: transform 0.08s ease, border-color 0.14s ease, background 0.14s ease, box-shadow 0.14s ease;
    }
    .kd-btn:hover:not(:disabled) {
      border-color: #f4b958;
      background: linear-gradient(180deg, rgba(64, 52, 74, 0.98) 0%, rgba(36, 28, 46, 0.98) 100%);
      box-shadow: 0 0 14px rgba(244, 164, 66, 0.25);
    }
    .kd-btn:active:not(:disabled) { transform: translateY(1px); }
    .kd-btn:disabled { opacity: 0.42; cursor: not-allowed; }
    .kd-btn-primary {
      background: linear-gradient(180deg, #b86c28 0%, #7d3e18 100%);
      border-color: #f4c76b;
      color: #fff7e4;
      font-weight: 700;
    }
    .kd-btn-primary:hover:not(:disabled) {
      background: linear-gradient(180deg, #d17f32 0%, #944b1d 100%);
      box-shadow: 0 0 18px rgba(244, 174, 72, 0.42);
    }
    .kd-btn-active {
      border-color: #f7c768;
      background: linear-gradient(180deg, rgba(146, 92, 36, 0.85) 0%, rgba(84, 48, 22, 0.92) 100%);
      color: #fff6de;
    }
    .kd-btn-sm { padding: 5px 11px; font-size: 12px; }
    .kd-badge {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      padding: 3px 9px;
      border-radius: 99px;
      font-size: 11px;
      letter-spacing: 0.05em;
      background: rgba(34, 30, 44, 0.85);
      border: 1px solid rgba(216, 177, 108, 0.36);
      color: #e9dec6;
    }
    .kd-hud-root {
      position: absolute;
      inset: 0;
      pointer-events: none;
      overflow: hidden;
    }
    .kd-hud-tl {
      position: absolute;
      top: 16px;
      left: 18px;
      display: flex;
      flex-direction: column;
      gap: 8px;
      min-width: 268px;
    }
    .kd-flame-card {
      display: flex;
      align-items: center;
      gap: 10px;
      padding: 9px 13px;
      background: rgba(13, 12, 20, 0.82);
      border: 1px solid rgba(216, 177, 108, 0.42);
      border-radius: 6px;
      box-shadow: 0 6px 20px rgba(0,0,0,0.55);
    }
    .kd-hp-track {
      position: relative;
      width: 196px;
      height: 15px;
      background: rgba(10, 8, 14, 0.92);
      border: 1px solid rgba(216, 177, 108, 0.45);
      border-radius: 3px;
      overflow: hidden;
    }
    .kd-hp-fill {
      height: 100%;
      width: 100%;
      transition: width 0.08s linear;
    }
    .kd-relight-pill {
      display: none;
      margin-top: 4px;
      font-size: 11px;
      font-weight: 700;
      letter-spacing: 0.08em;
      color: #ffe285;
      text-shadow: 0 0 8px rgba(255, 198, 72, 0.7);
    }
    .kd-row {
      display: flex;
      align-items: center;
      gap: 8px;
      flex-wrap: wrap;
    }
    .kd-vial-pip {
      width: 16px;
      height: 22px;
      border-radius: 6px 6px 8px 8px;
      border: 1px solid rgba(226, 192, 128, 0.6);
      background: rgba(24, 20, 30, 0.85);
      position: relative;
      transition: background 0.15s ease, box-shadow 0.15s ease;
    }
    .kd-vial-pip.filled {
      background: radial-gradient(circle at 45% 45%, #fff0a8 0%, #e5932e 65%, #9c4a16 100%);
      box-shadow: 0 0 8px rgba(244, 164, 66, 0.6);
    }
    .kd-vessel-bar {
      width: 118px;
      height: 10px;
      background: rgba(14, 11, 19, 0.88);
      border: 1px solid rgba(216, 177, 108, 0.42);
      border-radius: 99px;
      overflow: hidden;
    }
    .kd-vessel-fill {
      height: 100%;
      background: linear-gradient(90deg, #d95624 0%, #ffbe4d 100%);
      width: 0%;
    }
    .kd-res-strip {
      display: flex;
      gap: 10px;
      padding: 5px 10px;
      background: rgba(13, 12, 20, 0.74);
      border: 1px solid rgba(216, 177, 108, 0.3);
      border-radius: 5px;
      font-size: 12px;
      letter-spacing: 0.04em;
    }
    .kd-hud-tr {
      position: absolute;
      top: 16px;
      right: 18px;
      display: flex;
      flex-direction: column;
      align-items: flex-end;
      gap: 8px;
    }
    .kd-minimap-box {
      background: rgba(12, 11, 18, 0.82);
      border: 1px solid rgba(216, 177, 108, 0.42);
      border-radius: 5px;
      padding: 4px;
      box-shadow: 0 6px 18px rgba(0,0,0,0.5);
    }
    .kd-timer-box {
      display: none;
      padding: 5px 12px;
      background: rgba(14, 12, 20, 0.85);
      border: 1px solid rgba(244, 182, 82, 0.5);
      border-radius: 4px;
      font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
      font-size: 14px;
      color: #ffe39a;
    }
    .kd-controls-legend {
      display: none;
      padding: 8px 11px;
      background: rgba(13, 12, 20, 0.78);
      border: 1px solid rgba(216, 177, 108, 0.34);
      border-radius: 5px;
      font-size: 11px;
      line-height: 1.55;
      color: #d8ccb4;
      max-width: 240px;
    }
    .kd-kbd {
      display: inline-block;
      padding: 0 5px;
      border-radius: 3px;
      background: rgba(235, 222, 196, 0.14);
      border: 1px solid rgba(216, 177, 108, 0.4);
      color: #fff2d4;
      font-size: 10px;
      font-family: ui-monospace, Consolas, monospace;
    }
    .kd-toast {
      position: absolute;
      top: 22px;
      left: 50%;
      transform: translateX(-50%);
      padding: 8px 22px;
      background: linear-gradient(90deg, rgba(12,11,18,0) 0%, rgba(18,16,26,0.92) 18%, rgba(18,16,26,0.92) 82%, rgba(12,11,18,0) 100%);
      border-top: 1px solid rgba(218, 178, 108, 0.45);
      border-bottom: 1px solid rgba(218, 178, 108, 0.45);
      color: #f6e7c4;
      font-size: 15px;
      letter-spacing: 0.1em;
      text-transform: uppercase;
      text-shadow: 0 2px 8px rgba(0,0,0,0.8);
      opacity: 0;
      transition: opacity 0.25s ease;
      white-space: nowrap;
    }
    .kd-interact-prompt {
      position: absolute;
      bottom: 92px;
      left: 50%;
      transform: translateX(-50%);
      padding: 6px 14px;
      background: rgba(15, 13, 22, 0.88);
      border: 1px solid rgba(244, 188, 86, 0.65);
      border-radius: 99px;
      color: #ffe9b8;
      font-size: 13px;
      letter-spacing: 0.05em;
      display: none;
    }
    .kd-boss-bar {
      position: absolute;
      bottom: 24px;
      left: 50%;
      transform: translateX(-50%);
      width: min(640px, 82vw);
      display: none;
      flex-direction: column;
      gap: 5px;
      padding: 10px 18px 12px;
      background: linear-gradient(180deg, rgba(16, 12, 22, 0.92) 0%, rgba(10, 8, 14, 0.95) 100%);
      border: 1px solid rgba(226, 174, 96, 0.55);
      border-radius: 6px;
      box-shadow: 0 10px 30px rgba(0, 0, 0, 0.72);
    }
    .kd-boss-header {
      display: flex;
      justify-content: space-between;
      align-items: baseline;
    }
    .kd-boss-name {
      font-size: 17px;
      font-weight: 700;
      letter-spacing: 0.1em;
      color: #f9e4bd;
      text-transform: uppercase;
    }
    .kd-boss-phase {
      font-size: 11px;
      letter-spacing: 0.12em;
      color: #f48c68;
      text-transform: uppercase;
    }
    .kd-boss-track {
      position: relative;
      width: 100%;
      height: 14px;
      background: rgba(10, 6, 12, 0.95);
      border: 1px solid rgba(220, 176, 102, 0.52);
      border-radius: 3px;
      overflow: hidden;
    }
    .kd-boss-fill {
      height: 100%;
      background: linear-gradient(90deg, #7c1824 0%, #c8323e 65%, #f47d58 100%);
      transition: width 0.08s linear;
    }
    .kd-heal-ring {
      position: absolute;
      width: 98px;
      height: 116px;
      transform: translate(-50%, -100%);
      display: none;
      flex-direction: column;
      align-items: center;
      pointer-events: none;
    }
    .kd-heal-hint {
      font-size: 10px;
      letter-spacing: 0.08em;
      color: #ffe799;
      text-shadow: 0 1px 4px #000;
      margin-top: -4px;
      white-space: nowrap;
    }
  `;
  document.head.appendChild(style);
}

export class HudOverlay {
  private readonly root: HTMLDivElement;
  private readonly flameSvgPath: SVGPathElement;
  private readonly hpFill: HTMLDivElement;
  private readonly hpText: HTMLSpanElement;
  private readonly relightPill: HTMLDivElement;
  private readonly vialsContainer: HTMLDivElement;
  private readonly vesselFill: HTMLDivElement;
  private readonly vesselLabel: HTMLSpanElement;
  private readonly resStrip: HTMLDivElement;

  private readonly minimapBox: HTMLDivElement;
  private readonly minimapCanvas: HTMLCanvasElement;
  private readonly minimapCtx: CanvasRenderingContext2D | null;
  private readonly timerBox: HTMLDivElement;
  private readonly legendBox: HTMLDivElement;

  private readonly toastEl: HTMLDivElement;
  private readonly interactEl: HTMLDivElement;

  private readonly bossBar: HTMLDivElement;
  private readonly bossNameEl: HTMLSpanElement;
  private readonly bossSubEl: HTMLSpanElement;
  private readonly bossPhaseEl: HTMLSpanElement;
  private readonly bossFillEl: HTMLDivElement;

  private readonly healRingEl: HTMLDivElement;
  private readonly healZoneArc: SVGPathElement;
  private readonly healNeedle: SVGLineElement;
  private readonly healHintEl: HTMLDivElement;

  // Cached values to prevent redundant DOM mutations
  private lastRoomId = '';
  private roomBannerTimer = 0;
  private lastLegendKey = '';
  private lastVialKey = '';
  private lastResKey = '';
  private lastMinimapKey = '';

  constructor(parent: HTMLElement) {
    ensureStorybookUiStyles();

    this.root = document.createElement('div');
    this.root.className = 'kd-hud-root';
    this.root.style.display = 'none';

    // ---- Top-Left: Matchstick Flame HP, Vials, Vessel Gauge, Resources ----
    const tl = document.createElement('div');
    tl.className = 'kd-hud-tl';

    const flameCard = document.createElement('div');
    flameCard.className = 'kd-flame-card';
    flameCard.innerHTML = `
      <svg width="28" height="44" viewBox="0 0 28 44" aria-hidden="true">
        <rect x="11" y="20" width="6" height="22" rx="2" fill="#cfa46f" stroke="#140d10" stroke-width="1.5"/>
        <ellipse cx="14" cy="19" rx="5" ry="4" fill="#c43a2a" stroke="#140d10" stroke-width="1.2"/>
        <path class="kd-flame-icon" d="M14 2 C21 10 21 17 14 20 C7 17 7 10 14 2 Z" fill="#f7b748"/>
      </svg>
      <div style="display:flex;flex-direction:column;gap:4px;">
        <div style="display:flex;justify-content:space-between;align-items:baseline;font-size:12px;">
          <span style="letter-spacing:0.08em;color:#d6c7a8;">MATCHSTICK FLAME</span>
          <span class="kd-hp-num" style="font-weight:700;color:#fff2d4;">100 / 100</span>
        </div>
        <div class="kd-hp-track"><div class="kd-hp-fill"></div></div>
        <div class="kd-relight-pill">✦ RELIGHT BUFF +35% DMG</div>
      </div>
    `;
    this.flameSvgPath = flameCard.querySelector('.kd-flame-icon') as SVGPathElement;
    this.hpFill = flameCard.querySelector('.kd-hp-fill') as HTMLDivElement;
    this.hpText = flameCard.querySelector('.kd-hp-num') as HTMLSpanElement;
    this.relightPill = flameCard.querySelector('.kd-relight-pill') as HTMLDivElement;
    tl.appendChild(flameCard);

    // Oil Vials + Vessel Gauge row
    const utilRow = document.createElement('div');
    utilRow.className = 'kd-row';
    utilRow.style.padding = '5px 10px';
    utilRow.style.background = 'rgba(13,12,20,0.78)';
    utilRow.style.border = '1px solid rgba(216,177,108,0.32)';
    utilRow.style.borderRadius = '5px';

    this.vialsContainer = document.createElement('div');
    this.vialsContainer.className = 'kd-row';
    this.vialsContainer.style.gap = '5px';
    utilRow.appendChild(this.vialsContainer);

    const vesselWrap = document.createElement('div');
    vesselWrap.style.display = 'flex';
    vesselWrap.style.flexDirection = 'column';
    vesselWrap.style.gap = '2px';
    vesselWrap.style.marginLeft = 'auto';

    this.vesselLabel = document.createElement('span');
    this.vesselLabel.style.fontSize = '10px';
    this.vesselLabel.style.letterSpacing = '0.07em';
    this.vesselLabel.style.color = '#d9c5a0';
    this.vesselLabel.textContent = 'VESSEL 0/1';
    const vBar = document.createElement('div');
    vBar.className = 'kd-vessel-bar';
    this.vesselFill = document.createElement('div');
    this.vesselFill.className = 'kd-vessel-fill';
    vBar.appendChild(this.vesselFill);
    vesselWrap.append(this.vesselLabel, vBar);
    utilRow.appendChild(vesselWrap);
    tl.appendChild(utilRow);

    this.resStrip = document.createElement('div');
    this.resStrip.className = 'kd-res-strip';
    tl.appendChild(this.resStrip);
    this.root.appendChild(tl);

    // ---- Top-Right: Minimap, Speedrun Timer, Starter Controls Legend ----
    const tr = document.createElement('div');
    tr.className = 'kd-hud-tr';

    this.minimapBox = document.createElement('div');
    this.minimapBox.className = 'kd-minimap-box';
    this.minimapCanvas = document.createElement('canvas');
    this.minimapCanvas.width = 180;
    this.minimapCanvas.height = 104;
    this.minimapCanvas.style.display = 'block';
    this.minimapCtx = this.minimapCanvas.getContext('2d');
    this.minimapBox.appendChild(this.minimapCanvas);
    tr.appendChild(this.minimapBox);

    this.timerBox = document.createElement('div');
    this.timerBox.className = 'kd-timer-box';
    tr.appendChild(this.timerBox);

    this.legendBox = document.createElement('div');
    this.legendBox.className = 'kd-controls-legend';
    tr.appendChild(this.legendBox);
    this.root.appendChild(tr);

    // ---- Center Toast & Contextual Interact Prompt ----
    this.toastEl = document.createElement('div');
    this.toastEl.className = 'kd-toast';
    this.root.appendChild(this.toastEl);

    this.interactEl = document.createElement('div');
    this.interactEl.className = 'kd-interact-prompt';
    this.root.appendChild(this.interactEl);

    // ---- Bottom-Center: Boss Health Bar & Gothic Title Banner ----
    this.bossBar = document.createElement('div');
    this.bossBar.className = 'kd-boss-bar';
    this.bossBar.innerHTML = `
      <div class="kd-boss-header">
        <div>
          <span class="kd-boss-name"></span>
          <span class="kd-boss-sub" style="margin-left:10px;font-size:12px;font-style:italic;color:#bda98b;"></span>
        </div>
        <span class="kd-boss-phase">PHASE I</span>
      </div>
      <div class="kd-boss-track"><div class="kd-boss-fill"></div></div>
    `;
    this.bossNameEl = this.bossBar.querySelector('.kd-boss-name') as HTMLSpanElement;
    this.bossSubEl = this.bossBar.querySelector('.kd-boss-sub') as HTMLSpanElement;
    this.bossPhaseEl = this.bossBar.querySelector('.kd-boss-phase') as HTMLSpanElement;
    this.bossFillEl = this.bossBar.querySelector('.kd-boss-fill') as HTMLDivElement;
    this.root.appendChild(this.bossBar);

    // ---- World-Projected Oil Vial Active-Reload Timing Ring ----
    this.healRingEl = document.createElement('div');
    this.healRingEl.className = 'kd-heal-ring';
    this.healRingEl.innerHTML = `
      <svg width="92" height="92" viewBox="0 0 92 92">
        <circle cx="46" cy="46" r="34" fill="rgba(12,10,18,0.72)" stroke="rgba(216,177,108,0.28)" stroke-width="8"/>
        <path class="kd-heal-zone" fill="none" stroke="#ffcf54" stroke-width="9" stroke-linecap="round"/>
        <line class="kd-heal-needle" x1="46" y1="46" x2="46" y2="10" stroke="#fff9e2" stroke-width="3.5" stroke-linecap="round"/>
        <circle cx="46" cy="46" r="5" fill="#f4a442" stroke="#150f16" stroke-width="2"/>
      </svg>
      <div class="kd-heal-hint">RELEASE IN GOLD</div>
    `;
    this.healZoneArc = this.healRingEl.querySelector('.kd-heal-zone') as SVGPathElement;
    this.healNeedle = this.healRingEl.querySelector('.kd-heal-needle') as SVGLineElement;
    this.healHintEl = this.healRingEl.querySelector('.kd-heal-hint') as HTMLDivElement;
    this.root.appendChild(this.healRingEl);

    parent.appendChild(this.root);
  }

  public update(
    state: SimState,
    bindings: KeyBindings,
    playerScreenPos: { x: number; y: number },
    dt: number,
  ): void {
    const visible = state.screen === 'PLAYING';
    this.root.style.display = visible ? 'block' : 'none';
    if (!visible) return;

    const p = state.player;
    const hpFrac = p.maxHp > 0 ? Math.max(0, Math.min(1, p.hp / p.maxHp)) : 0;
    const hpPct = (hpFrac * 100).toFixed(1);

    // Matchstick Flame color reflects HP dynamically
    const flameColor =
      p.relightBuffTicks > 0
        ? '#ffe878'
        : hpFrac >= 0.5
          ? '#f5ae42'
          : hpFrac >= 0.25
            ? '#ea6a28'
            : '#df2e30';
    this.flameSvgPath.setAttribute('fill', flameColor);
    this.hpFill.style.width = `${hpPct}%`;
    this.hpFill.style.background =
      p.relightBuffTicks > 0
        ? 'linear-gradient(90deg, #e09826 0%, #fff08c 100%)'
        : hpFrac >= 0.5
          ? 'linear-gradient(90deg, #b85e1e 0%, #f5b446 100%)'
          : hpFrac >= 0.25
            ? 'linear-gradient(90deg, #9c2b1a 0%, #ee782b 100%)'
            : 'linear-gradient(90deg, #6e1018 0%, #e03235 100%)';
    this.hpText.textContent = `${Math.ceil(p.hp)} / ${p.maxHp}`;

    if (p.relightBuffTicks > 0) {
      this.relightPill.style.display = 'block';
      this.relightPill.textContent = `✦ RELIGHT +35% DMG (${(p.relightBuffTicks / PHYSICS.SIM_HZ).toFixed(1)}s)`;
    } else {
      this.relightPill.style.display = 'none';
    }

    // Oil Vial Pips
    const vialKey = `${p.oilVials}/${p.maxOilVials}`;
    if (vialKey !== this.lastVialKey) {
      this.lastVialKey = vialKey;
      this.vialsContainer.innerHTML = '';
      for (let i = 0; i < p.maxOilVials; i++) {
        const pip = document.createElement('div');
        pip.className = i < p.oilVials ? 'kd-vial-pip filled' : 'kd-vial-pip';
        pip.title = 'Oil Vial';
        this.vialsContainer.appendChild(pip);
      }
    }

    // Flaming Vessel Charge
    const maxCharge = Math.max(1, p.maxVesselSlots * PHYSICS.VESSEL_MAX_CHARGE);
    const vesselPct = Math.min(100, (p.vesselCharge / maxCharge) * 100);
    const fullBottles = Math.floor(p.vesselCharge / PHYSICS.VESSEL_MAX_CHARGE);
    this.vesselFill.style.width = `${vesselPct.toFixed(1)}%`;
    this.vesselLabel.textContent = `VESSEL ${fullBottles}/${p.maxVesselSlots}`;

    // Resource counters
    const resKey = `${p.sparks}|${state.progression.goldenFeathers}|${state.progression.spiritsCollected}|${p.workshopTokens}`;
    if (resKey !== this.lastResKey) {
      this.lastResKey = resKey;
      this.resStrip.innerHTML = `
        <span style="color:#ffcf66;">✦ ${p.sparks}</span>
        <span style="color:#ffe896;">🪶 ${state.progression.goldenFeathers}/7</span>
        <span style="color:#a4e6ff;">◌ ${state.progression.spiritsCollected}/20</span>
        <span style="color:#b8d9c4;">⚙ ${p.workshopTokens}</span>
      `;
    }

    // World-Projected Active-Reload Oil Vial Healing Ring
    if (p.healingActive) {
      this.healRingEl.style.display = 'flex';
      this.healRingEl.style.left = `${Math.round(playerScreenPos.x)}px`;
      this.healRingEl.style.top = `${Math.round(playerScreenPos.y - 26)}px`;

      const stats = computeTrinketStats(state);
      const zStart = Math.max(0.05, PHYSICS.HEAL_ZONE_START - stats.healZoneHalfWidthBonus);
      const zEnd = Math.min(0.96, PHYSICS.HEAL_ZONE_END + stats.healZoneHalfWidthBonus);
      this.healZoneArc.setAttribute('d', this.describeArc(46, 46, 34, zStart * 360, zEnd * 360));

      const needleRad = (p.healProgress * 360 - 90) * (Math.PI / 180);
      const nx = 46 + Math.cos(needleRad) * 38;
      const ny = 46 + Math.sin(needleRad) * 38;
      this.healNeedle.setAttribute('x2', nx.toFixed(1));
      this.healNeedle.setAttribute('y2', ny.toFixed(1));

      const inZone = p.healProgress >= zStart && p.healProgress <= zEnd;
      this.healZoneArc.setAttribute('stroke', inZone ? '#fff3a8' : '#f2a43b');
      this.healHintEl.textContent =
        state.assist.healingMode === 'HOLD_TO_HEAL'
          ? 'HOLDING TO RELIGHT...'
          : inZone
            ? 'RELEASE NOW!'
            : 'RELEASE IN GOLD';
    } else {
      this.healRingEl.style.display = 'none';
    }

    // Boss Health Bar & Gothic Title Banner
    if (state.boss && state.boss.active && !state.boss.defeated) {
      const def = getBossDef(state.boss.id);
      this.bossBar.style.display = 'flex';
      this.bossNameEl.textContent = def?.name ?? state.boss.id.replace(/_/g, ' ');
      this.bossSubEl.textContent = def?.title ?? '';
      this.bossPhaseEl.textContent =
        state.boss.phase === 3 ? 'PHASE III' : state.boss.phase === 2 ? 'PHASE II' : 'PHASE I';
      const pct = state.boss.maxHp > 0 ? Math.max(0, Math.min(100, (state.boss.hp / state.boss.maxHp) * 100)) : 0;
      this.bossFillEl.style.width = `${pct.toFixed(1)}%`;
    } else {
      this.bossBar.style.display = 'none';
    }

    // Room change banner toast
    if (state.roomId !== this.lastRoomId) {
      this.lastRoomId = state.roomId;
      this.roomBannerTimer = 3.2;
    }
    if (this.roomBannerTimer > 0) {
      this.roomBannerTimer = Math.max(0, this.roomBannerTimer - dt);
    }

    if (state.toastTicks > 0 && state.toastText) {
      this.toastEl.textContent = state.toastText;
      this.toastEl.style.opacity = '1';
    } else if (this.roomBannerTimer > 0) {
      const room = getRoom(state.roomId);
      const biome = getBiome(state.biomeId);
      const bName = biome?.name ?? state.biomeId;
      const rName = room?.name ?? state.roomId;
      this.toastEl.textContent = rName.toLowerCase().startsWith(bName.toLowerCase())
        ? rName
        : `${bName} — ${rName}`;
      this.toastEl.style.opacity = Math.min(1, this.roomBannerTimer).toFixed(2);
    } else {
      this.toastEl.style.opacity = '0';
    }

    // Contextual interact prompt
    const interactText = this.getNearbyInteractHint(state, bindings);
    if (interactText) {
      this.interactEl.style.display = 'block';
      this.interactEl.textContent = interactText;
    } else {
      this.interactEl.style.display = 'none';
    }

    // Top-right Minimap
    this.minimapBox.style.display = state.assist.showMinimap ? 'block' : 'none';
    if (state.assist.showMinimap) {
      const mmKey = `${state.roomId}:${state.progression.visitedRooms.length}:${Math.round(p.x / 64)},${Math.round(p.y / 64)}`;
      if (mmKey !== this.lastMinimapKey) {
        this.lastMinimapKey = mmKey;
        this.drawMinimap(state);
      }
    }

    // Speedrun / Mode Split Timer
    const showTimer =
      state.assist.speedrunMode ||
      state.modeState.mode === 'BOSS_RUSH' ||
      state.modeState.mode === 'TIME_TRIAL';
    if (showTimer) {
      this.timerBox.style.display = 'block';
      const ticks =
        state.modeState.mode === 'TIME_TRIAL'
          ? state.modeState.trialElapsedTicks
          : state.modeState.mode === 'BOSS_RUSH'
            ? state.modeState.bossRushElapsedTicks
            : state.modeState.speedrunTicks;
      const prefix =
        state.modeState.mode === 'TIME_TRIAL'
          ? 'TRIAL '
          : state.modeState.mode === 'BOSS_RUSH'
            ? `RUSH ${state.modeState.bossRushIndex + 1}/${state.modeState.activeBossRushQueue.length} `
            : 'IGT ';
      this.timerBox.textContent = `${prefix}${formatClockTicks(ticks)}`;
    } else {
      this.timerBox.style.display = 'none';
    }

    // Subtle controls legend in r_Well_01
    const showLegend = state.roomId === START_ROOM_ID;
    this.legendBox.style.display = showLegend ? 'block' : 'none';
    if (showLegend) {
      const k = `${bindings.jump[0]}|${bindings.attack[0]}|${bindings.slide[0]}|${bindings.heal[0]}|${bindings.special[0]}|${bindings.slingshot[0]}|${bindings.map[0]}`;
      if (k !== this.lastLegendKey) {
        this.lastLegendKey = k;
        const fmt = (arr: string[]): string => formatKeyCode(arr[0] ?? '');
        this.legendBox.innerHTML = `
          <div style="color:#f4c56a;font-weight:700;letter-spacing:0.08em;margin-bottom:4px;">CONTROLS</div>
          <div>Move <span class="kd-kbd">${fmt(bindings.left)}</span><span class="kd-kbd">${fmt(bindings.right)}</span> · Jump <span class="kd-kbd">${fmt(bindings.jump)}</span></div>
          <div>Match Slash <span class="kd-kbd">${fmt(bindings.attack)}</span> · Slide <span class="kd-kbd">${fmt(bindings.slide)}</span></div>
          <div>Oil Heal <span class="kd-kbd">${fmt(bindings.heal)}</span> · Vessel <span class="kd-kbd">${fmt(bindings.special)}</span></div>
          <div>Slingshot <span class="kd-kbd">${fmt(bindings.slingshot)}</span> · Map <span class="kd-kbd">${fmt(bindings.map)}</span></div>
        `;
      }
    }
  }

  private getNearbyInteractHint(state: SimState, bindings: KeyBindings): string | null {
    const room = getRoom(state.roomId);
    if (!room) return null;
    const keyLabel = formatKeyCode(bindings.interact[0] ?? 'KeyE');
    const px = state.player.x;
    const py = state.player.y;
    for (let i = 0; i < room.props.length; i++) {
      const prop = room.props[i];
      const dx = Math.abs(prop.x - px);
      const dy = Math.abs(prop.y - py);
      if (dx > 180 || dy > 160) continue;
      if (prop.kind === 'save_tent') return `[${keyLabel}] Rest at Save Tent`;
      if (prop.kind === 'npc') return `[${keyLabel}] Speak with ${prop.npcId?.replace('_', ' ') ?? 'Traveller'}`;
      if (prop.kind === 'water_vessel_dock') {
        return state.player.ridingWaterVessel ? `[${keyLabel}] Disembark Vessel` : `[${keyLabel}] Board Water Vessel`;
      }
      if (prop.kind === 'switch') return `[${keyLabel}] Flip Switch`;
      if (prop.kind === 'signpost' && prop.text) return prop.text;
    }
    return null;
  }

  private drawMinimap(state: SimState): void {
    const ctx = this.minimapCtx;
    if (!ctx) return;
    const w = this.minimapCanvas.width;
    const h = this.minimapCanvas.height;
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = '#0d0b14';
    ctx.fillRect(0, 0, w, h);

    const curr = getRoom(state.roomId);
    if (!curr) return;
    const cx = curr.mapPos.x + curr.mapPos.w * 0.5;
    const cy = curr.mapPos.y + curr.mapPos.h * 0.5;
    const scale = 14;

    const visited = new Set(state.progression.visitedRooms);
    for (let i = 0; i < ROOMS.length; i++) {
      const r = ROOMS[i];
      if (!visited.has(r.id) && r.id !== state.roomId) continue;
      const rx = w * 0.5 + (r.mapPos.x - cx) * scale;
      const ry = h * 0.5 + (r.mapPos.y - cy) * scale;
      const rw = Math.max(8, r.mapPos.w * scale);
      const rh = Math.max(6, r.mapPos.h * scale);
      if (rx + rw < 0 || rx > w || ry + rh < 0 || ry > h) continue;

      const biome = getBiome(r.biomeId);
      ctx.fillStyle = r.id === state.roomId ? '#d89b42' : biome?.palette.tileFill ?? '#4c495c';
      ctx.fillRect(rx + 1, ry + 1, rw - 2, rh - 2);
      ctx.strokeStyle = r.id === state.roomId ? '#fff2c2' : 'rgba(220,196,154,0.45)';
      ctx.lineWidth = r.id === state.roomId ? 1.5 : 1;
      ctx.strokeRect(rx + 1, ry + 1, rw - 2, rh - 2);
    }

    // Player pulse dot inside current room
    const prW = Math.max(1, curr.cols * PHYSICS.TILE_SIZE);
    const prH = Math.max(1, curr.rows * PHYSICS.TILE_SIZE);
    const px = w * 0.5 + (curr.mapPos.x - cx + (state.player.x / prW) * curr.mapPos.w) * scale;
    const py = h * 0.5 + (curr.mapPos.y - cy + (state.player.y / prH) * curr.mapPos.h) * scale;
    ctx.fillStyle = '#fff5bd';
    ctx.beginPath();
    ctx.arc(px, py, 3, 0, Math.PI * 2);
    ctx.fill();
  }

  private describeArc(cx: number, cy: number, r: number, startDeg: number, endDeg: number): string {
    const s = ((startDeg - 90) * Math.PI) / 180;
    const e = ((endDeg - 90) * Math.PI) / 180;
    const sx = cx + r * Math.cos(s);
    const sy = cy + r * Math.sin(s);
    const ex = cx + r * Math.cos(e);
    const ey = cy + r * Math.sin(e);
    const largeArc = endDeg - startDeg > 180 ? 1 : 0;
    return `M ${sx.toFixed(1)} ${sy.toFixed(1)} A ${r} ${r} 0 ${largeArc} 1 ${ex.toFixed(1)} ${ey.toFixed(1)}`;
  }

  public dispose(): void {
    this.root.remove();
  }
}

export function formatClockTicks(ticks: number): string {
  const totalMs = Math.round((ticks / PHYSICS.SIM_HZ) * 1000);
  const mins = Math.floor(totalMs / 60000);
  const secs = Math.floor((totalMs % 60000) / 1000);
  const centis = Math.floor((totalMs % 1000) / 10);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(centis).padStart(2, '0')}`;
}
