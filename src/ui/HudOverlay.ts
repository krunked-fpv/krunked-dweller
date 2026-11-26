/**
 * Krunked Dweller — Diegetic Gothic Storybook HUD Overlay
 *
 * Zero external fonts, zero external images, zero emojis.
 * Inspired by dark hand-painted gothic folklore HUD design:
 * - Top-left antique bronze filigree vessel crest (`s_flaskui` style) holding the
 *   dynamic liquid Flaming Vessel flask, feathered quill-blade Matchstick Flame
 *   health gauge, live flickering charred matchstick icon, and hanging faceted
 *   diamond crystal Oil Vial pips (`s_heal_ui1` / `s_heal_ui2`).
 * - World-projected curved antique-brass semicircular Active-Reload Oil Vial Arc
 *   above Cinder (`s_light_match_ui` style).
 * - Bottom-center tapered antique-brass spear-rod Boss Health Bar with hanging
 *   chains, central gothic skull ornament, and phase threshold notches.
 * - Translucent dark cartography grid Minimap (`s_minimap_bg` style) and
 *   input-device-adaptive Keyboard / Xbox / PlayStation / Nintendo control prompts.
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
import {
  formatKeyCode,
  type GamepadStyle,
  type InputDevice,
} from '../input/InputManager.ts';
import { ensureStorybookThemeStyles, iconSvg } from './StorybookTheme.ts';

let hudStylesInjected = false;

export function ensureStorybookUiStyles(): void {
  ensureStorybookThemeStyles();
  if (hudStylesInjected || typeof document === 'undefined') return;
  hudStylesInjected = true;

  const style = document.createElement('style');
  style.id = 'kd-hud-styles-v2';
  style.textContent = `
    .kd-hud-root {
      position: absolute;
      inset: 0;
      pointer-events: none;
      overflow: hidden;
      font-family: 'Palatino Linotype', 'Book Antiqua', Palatino, Georgia, serif;
      color: #efe4cc;
    }
    .kd-hud-tl {
      position: absolute;
      top: 14px;
      left: 16px;
      display: flex;
      flex-direction: column;
      gap: 6px;
      filter: drop-shadow(0 4px 12px rgba(0, 0, 0, 0.85));
    }
    .kd-crest-wrap {
      position: relative;
      width: 316px;
      height: 108px;
    }
    .kd-hp-readout {
      position: absolute;
      top: 17px;
      left: 118px;
      font-size: 11px;
      letter-spacing: 0.1em;
      color: #e8dcc0;
      text-shadow: 0 1px 4px #000;
      display: flex;
      align-items: baseline;
      gap: 8px;
    }
    .kd-relight-pill {
      position: absolute;
      top: 63px;
      left: 118px;
      display: none;
      font-size: 10px;
      font-weight: 700;
      letter-spacing: 0.1em;
      color: #ffea94;
      text-shadow: 0 0 10px rgba(255, 198, 72, 0.9), 0 1px 3px #000;
    }
    .kd-vials-row {
      position: absolute;
      top: 62px;
      left: 112px;
      display: flex;
      align-items: center;
      gap: 5px;
    }
    .kd-vessel-caption {
      position: absolute;
      top: 84px;
      left: 24px;
      font-size: 10px;
      letter-spacing: 0.08em;
      color: #b9e2b6;
      text-shadow: 0 1px 4px #000;
    }
    .kd-res-strip {
      display: inline-flex;
      align-items: center;
      gap: 13px;
      padding: 4px 12px 4px 8px;
      margin-left: 10px;
      background: linear-gradient(90deg, rgba(8, 9, 14, 0.72) 0%, rgba(8, 9, 14, 0.42) 78%, rgba(8, 9, 14, 0) 100%);
      border-left: 2px solid rgba(196, 158, 98, 0.55);
      font-size: 12px;
      letter-spacing: 0.05em;
      text-shadow: 0 1px 4px #000;
    }
    .kd-res-item {
      display: inline-flex;
      align-items: center;
      gap: 4px;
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
      position: relative;
      background: rgba(6, 9, 14, 0.72);
      border: 1px solid rgba(162, 186, 196, 0.36);
      outline: 1px solid rgba(5, 6, 10, 0.85);
      padding: 3px;
      box-shadow: 0 8px 24px rgba(0, 0, 0, 0.65);
    }
    .kd-minimap-box::before,
    .kd-minimap-box::after {
      content: '';
      position: absolute;
      width: 8px;
      height: 8px;
      border-color: #d8b572;
      border-style: solid;
      pointer-events: none;
    }
    .kd-minimap-box::before { top: -2px; left: -2px; border-width: 2px 0 0 2px; }
    .kd-minimap-box::after { bottom: -2px; right: -2px; border-width: 0 2px 2px 0; }
    .kd-minimap-hint {
      position: absolute;
      bottom: 4px;
      right: 5px;
      font-size: 9px;
      opacity: 0.85;
    }
    .kd-timer-box {
      display: none;
      padding: 4px 12px;
      background: rgba(8, 9, 14, 0.82);
      border: 1px solid rgba(212, 172, 98, 0.5);
      font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
      font-size: 13px;
      color: #ffe39a;
      text-shadow: 0 1px 4px #000;
    }
    .kd-controls-legend {
      display: none;
      padding: 8px 12px;
      background: linear-gradient(180deg, rgba(10, 12, 18, 0.78) 0%, rgba(7, 8, 13, 0.86) 100%);
      border: 1px solid rgba(184, 148, 94, 0.34);
      font-size: 11px;
      line-height: 1.72;
      color: #d7cab2;
      max-width: 266px;
      box-shadow: 0 8px 22px rgba(0, 0, 0, 0.62);
    }
    .kd-toast {
      position: absolute;
      top: 24px;
      left: 50%;
      transform: translateX(-50%);
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 4px;
      padding: 6px 28px;
      background: radial-gradient(ellipse at 50% 50%, rgba(10, 12, 18, 0.76) 0%, rgba(10, 12, 18, 0) 80%);
      color: #f6ead0;
      font-size: 16px;
      letter-spacing: 0.14em;
      text-transform: uppercase;
      text-shadow: 0 2px 10px rgba(0, 0, 0, 0.95);
      opacity: 0;
      transition: opacity 0.25s ease;
      white-space: nowrap;
    }
    .kd-toast-rule {
      width: 220px;
      height: 1px;
      background: linear-gradient(90deg, transparent, rgba(226, 186, 114, 0.72), transparent);
    }
    .kd-interact-prompt {
      position: absolute;
      bottom: 92px;
      left: 50%;
      transform: translateX(-50%);
      padding: 6px 18px;
      background: rgba(9, 10, 16, 0.88);
      border: 1px solid rgba(228, 186, 110, 0.62);
      color: #ffefc4;
      font-size: 13px;
      letter-spacing: 0.06em;
      display: none;
      align-items: center;
      gap: 8px;
      box-shadow: 0 6px 20px rgba(0, 0, 0, 0.72);
    }
    .kd-boss-bar {
      position: absolute;
      bottom: 20px;
      left: 50%;
      transform: translateX(-50%);
      width: min(680px, 84vw);
      display: none;
      flex-direction: column;
      align-items: center;
      gap: 4px;
      filter: drop-shadow(0 8px 20px rgba(0, 0, 0, 0.9));
    }
    .kd-boss-header {
      width: 92%;
      display: flex;
      justify-content: space-between;
      align-items: baseline;
    }
    .kd-boss-name {
      font-size: 18px;
      font-weight: 700;
      letter-spacing: 0.14em;
      color: #f8e8c4;
      text-transform: uppercase;
      text-shadow: 0 2px 8px #000;
    }
    .kd-boss-phase {
      font-size: 11px;
      letter-spacing: 0.16em;
      color: #f08a6c;
      text-transform: uppercase;
      text-shadow: 0 1px 6px #000;
    }
    .kd-heal-ring {
      position: absolute;
      width: 156px;
      height: 76px;
      transform: translate(-50%, -100%);
      display: none;
      flex-direction: column;
      align-items: center;
      pointer-events: none;
      filter: drop-shadow(0 4px 10px rgba(0, 0, 0, 0.9));
    }
    .kd-heal-hint {
      font-size: 10px;
      letter-spacing: 0.1em;
      color: #ffea9c;
      text-shadow: 0 1px 5px #000;
      margin-top: -12px;
      white-space: nowrap;
      text-transform: uppercase;
    }
  `;
  document.head.appendChild(style);
}

export class HudOverlay {
  private readonly root: HTMLDivElement;
  private readonly hpText: HTMLSpanElement;
  private readonly relightPill: HTMLDivElement;
  private readonly vialsContainer: HTMLDivElement;
  private readonly vesselCaption: HTMLDivElement;
  private readonly resStrip: HTMLDivElement;

  // Diegetic SVG gauge elements
  private readonly svgHpFill: SVGRectElement;
  private readonly svgHpGradStop1: SVGStopElement;
  private readonly svgHpGradStop2: SVGStopElement;
  private readonly svgFlameOuter: SVGPathElement;
  private readonly svgFlameInner: SVGPathElement;
  private readonly svgFlaskFill: SVGRectElement;

  private readonly minimapBox: HTMLDivElement;
  private readonly minimapCanvas: HTMLCanvasElement;
  private readonly minimapCtx: CanvasRenderingContext2D | null;
  private readonly minimapHint: HTMLDivElement;
  private readonly timerBox: HTMLDivElement;
  private readonly legendBox: HTMLDivElement;

  private readonly toastEl: HTMLDivElement;
  private readonly toastTextEl: HTMLSpanElement;
  private readonly interactEl: HTMLDivElement;

  // Boss spear-bar elements
  private readonly bossBar: HTMLDivElement;
  private readonly bossNameEl: HTMLSpanElement;
  private readonly bossSubEl: HTMLSpanElement;
  private readonly bossPhaseEl: HTMLSpanElement;
  private readonly bossFillRect: SVGRectElement;
  private readonly bossNotchesGroup: SVGGElement;

  // Curved brass Active-Reload arc elements (s_light_match_ui style)
  private readonly healRingEl: HTMLDivElement;
  private readonly healZoneArc: SVGPathElement;
  private readonly healPointer: SVGCircleElement;
  private readonly healPointerGlow: SVGCircleElement;
  private readonly healHintEl: HTMLDivElement;

  // Cached values to prevent redundant DOM mutations at 120 FPS
  private lastRoomId = '';
  private roomBannerTimer = 0;
  private lastLegendKey = '';
  private lastVialKey = '';
  private lastResKey = '';
  private lastMinimapKey = '';
  private lastBossNotchKey = '';
  private lastMinimapHintKey = '';

  constructor(parent: HTMLElement) {
    ensureStorybookUiStyles();

    this.root = document.createElement('div');
    this.root.className = 'kd-hud-root';
    this.root.style.display = 'none';

    // ---- Top-Left: Ornate Diegetic Bronze Crest + Quill HP Bar + Matchstick + Diamond Vials ----
    const tl = document.createElement('div');
    tl.className = 'kd-hud-tl';

    const crestWrap = document.createElement('div');
    crestWrap.className = 'kd-crest-wrap';
    crestWrap.innerHTML = `
      <svg width="316" height="106" viewBox="0 0 316 106" fill="none" aria-hidden="true">
        <defs>
          <linearGradient id="kdBrassG" x1="0" y1="0" x2="0" y2="100" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stop-color="#f2d394"/>
            <stop offset="48%" stop-color="#b48a52"/>
            <stop offset="100%" stop-color="#5c4224"/>
          </linearGradient>
          <linearGradient id="kdHpG" x1="112" y1="0" x2="296" y2="0" gradientUnits="userSpaceOnUse">
            <stop class="kd-hp-s1" offset="0%" stop-color="#b65a1c"/>
            <stop class="kd-hp-s2" offset="100%" stop-color="#f6bc52"/>
          </linearGradient>
          <linearGradient id="kdFlaskLiq" x1="0" y1="22" x2="0" y2="66" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stop-color="#b7f48e"/>
            <stop offset="55%" stop-color="#56ad54"/>
            <stop offset="100%" stop-color="#225236"/>
          </linearGradient>
          <clipPath id="kdHpClip">
            <path d="M114 35 L292 35 L304 43 L292 51 L114 51 Z"/>
          </clipPath>
          <clipPath id="kdFlaskClip">
            <path d="M51 22 H67 V30 L76 46 C78 56, 73 64, 59 64 C45 64, 40 56, 42 46 L51 30 Z"/>
          </clipPath>
        </defs>

        <!-- Subtle dark atmospheric backing behind quill bar -->
        <path d="M84 26 L296 26 L312 43 L292 59 L84 59 Z" fill="rgba(7, 9, 15, 0.78)"/>

        <!-- Hanging bronze chains beneath crest -->
        <path d="M24 52 C38 78, 72 82, 102 60" stroke="#9e7844" stroke-width="2.6" stroke-dasharray="6 4"/>
        <path d="M24 52 C38 78, 72 82, 102 60" stroke="#f0cd88" stroke-width="1" stroke-dasharray="2 8"/>

        <!-- Ornate Left Bronze Wings framing the Vessel Flask -->
        <path d="M36 22 C16 20, 8 12, 4 6 C10 18, 14 30, 14 44 C14 58, 10 68, 6 76 C16 68, 28 62, 38 62 Z" fill="url(#kdBrassG)" stroke="#120d0a" stroke-width="1.8"/>
        <path d="M32 34 L16 44 L32 54 Z" fill="#18151d" stroke="#d9b472" stroke-width="1.3"/>

        <!-- Vessel Flask Glass Chamber -->
        <path d="M51 22 H67 V30 L76 46 C78 56, 73 64, 59 64 C45 64, 40 56, 42 46 L51 30 Z" fill="#10181b" stroke="#120d0a" stroke-width="2"/>
        <g clip-path="url(#kdFlaskClip)">
          <rect class="kd-flask-fill" x="38" y="64" width="44" height="0" fill="url(#kdFlaskLiq)"/>
          <ellipse cx="52" cy="40" rx="3.2" ry="9" fill="rgba(255,255,255,0.28)" transform="rotate(-14 52 40)"/>
        </g>
        <!-- Brass Vessel Collar & Bezel -->
        <path d="M47 22 H71 M44 33 C36 44, 37 66, 59 66 C81 66, 82 44, 74 33" stroke="url(#kdBrassG)" stroke-width="3.2" stroke-linecap="round"/>
        <circle cx="59" cy="17" r="4" fill="#e6c078" stroke="#16100a" stroke-width="1.4"/>

        <!-- Angled Charred Matchstick & Living Flame tucked beside flask -->
        <g transform="translate(86, 12)">
          <path d="M12 66 L16 22 L21 22 L17 66 Z" fill="#c89e68" stroke="#120c0a" stroke-width="1.4"/>
          <ellipse cx="18.5" cy="21" rx="4.5" ry="6" fill="#462018" stroke="#120c0a" stroke-width="1.2"/>
          <g class="kd-svg-flame" style="transform-origin:18.5px 20px;">
            <path class="kd-flame-outer" d="M18.5 1 C25 10, 25 18, 18.5 22 C12 18, 12 10, 18.5 1 Z" fill="#f5b244"/>
            <path class="kd-flame-inner" d="M18.5 8 C22 13, 22 18, 18.5 20.5 C15 18, 15 13, 18.5 8 Z" fill="#fff7d4"/>
          </g>
        </g>

        <!-- Feathered Quill-Blade HP Track -->
        <path d="M114 35 L292 35 L304 43 L292 51 L114 51 Z" fill="#0c0d14" stroke="#15100c" stroke-width="2"/>
        <g clip-path="url(#kdHpClip)">
          <rect class="kd-hp-rect" x="114" y="34" width="190" height="18" fill="url(#kdHpG)"/>
          <rect x="114" y="35" width="190" height="4" fill="rgba(255,250,232,0.28)"/>
        </g>
        <!-- Brass Spear-Tip & Bezel Frame around HP Track -->
        <path d="M114 34 L293 34 L308 43 L293 52 L114 52 Z" stroke="url(#kdBrassG)" stroke-width="2.2" fill="none"/>
        <circle cx="114" cy="43" r="4.5" fill="#f0cb82" stroke="#16100a" stroke-width="1.5"/>
        <path d="M294 34 L311 43 L294 52 L299 43 Z" fill="#f2cf88" stroke="#16100a" stroke-width="1.2"/>
      </svg>

      <div class="kd-hp-readout">
        <span style="color:#c9b896;font-size:10px;">FLAME</span>
        <span class="kd-hp-num" style="font-weight:700;color:#fff4dc;">100 / 100</span>
      </div>
      <div class="kd-vials-row"></div>
      <div class="kd-relight-pill">RELIGHT +35% DMG</div>
      <div class="kd-vessel-caption">0/1</div>
    `;

    this.hpText = crestWrap.querySelector('.kd-hp-num') as HTMLSpanElement;
    this.relightPill = crestWrap.querySelector('.kd-relight-pill') as HTMLDivElement;
    this.vialsContainer = crestWrap.querySelector('.kd-vials-row') as HTMLDivElement;
    this.vesselCaption = crestWrap.querySelector('.kd-vessel-caption') as HTMLDivElement;
    this.svgHpFill = crestWrap.querySelector('.kd-hp-rect') as SVGRectElement;
    this.svgHpGradStop1 = crestWrap.querySelector('.kd-hp-s1') as SVGStopElement;
    this.svgHpGradStop2 = crestWrap.querySelector('.kd-hp-s2') as SVGStopElement;
    this.svgFlameOuter = crestWrap.querySelector('.kd-flame-outer') as SVGPathElement;
    this.svgFlameInner = crestWrap.querySelector('.kd-flame-inner') as SVGPathElement;
    this.svgFlaskFill = crestWrap.querySelector('.kd-flask-fill') as SVGRectElement;
    tl.appendChild(crestWrap);

    this.resStrip = document.createElement('div');
    this.resStrip.className = 'kd-res-strip';
    tl.appendChild(this.resStrip);
    this.root.appendChild(tl);

    // ---- Top-Right: Translucent Cartography Grid Minimap, Timer, Controls Legend ----
    const tr = document.createElement('div');
    tr.className = 'kd-hud-tr';

    this.minimapBox = document.createElement('div');
    this.minimapBox.className = 'kd-minimap-box';
    this.minimapCanvas = document.createElement('canvas');
    this.minimapCanvas.width = 188;
    this.minimapCanvas.height = 108;
    this.minimapCanvas.style.display = 'block';
    this.minimapCtx = this.minimapCanvas.getContext('2d');
    this.minimapHint = document.createElement('div');
    this.minimapHint.className = 'kd-minimap-hint';
    this.minimapBox.append(this.minimapCanvas, this.minimapHint);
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
    const topRule = document.createElement('div');
    topRule.className = 'kd-toast-rule';
    this.toastTextEl = document.createElement('span');
    const botRule = document.createElement('div');
    botRule.className = 'kd-toast-rule';
    this.toastEl.append(topRule, this.toastTextEl, botRule);
    this.root.appendChild(this.toastEl);

    this.interactEl = document.createElement('div');
    this.interactEl.className = 'kd-interact-prompt';
    this.root.appendChild(this.interactEl);

    // ---- Bottom-Center: Tapered Antique Brass Spear Boss Bar (`s_healthbar_boss` style) ----
    this.bossBar = document.createElement('div');
    this.bossBar.className = 'kd-boss-bar';
    this.bossBar.innerHTML = `
      <div class="kd-boss-header">
        <div>
          <span class="kd-boss-name"></span>
          <span class="kd-boss-sub" style="margin-left:10px;font-size:12px;font-style:italic;color:#c7b494;"></span>
        </div>
        <span class="kd-boss-phase">PHASE I</span>
      </div>
      <svg width="100%" height="50" viewBox="0 0 680 50" preserveAspectRatio="xMidYMid meet" aria-hidden="true">
        <defs>
          <linearGradient id="kdBossBrass" x1="0" y1="0" x2="0" y2="30" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stop-color="#f4d698"/>
            <stop offset="50%" stop-color="#b5894e"/>
            <stop offset="100%" stop-color="#5d4121"/>
          </linearGradient>
          <linearGradient id="kdBossFill" x1="36" y1="0" x2="644" y2="0" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stop-color="#6b1420"/>
            <stop offset="55%" stop-color="#bd2d3b"/>
            <stop offset="100%" stop-color="#f27a54"/>
          </linearGradient>
          <clipPath id="kdBossTrackClip">
            <rect x="38" y="15" width="604" height="12" rx="2"/>
          </clipPath>
        </defs>
        <!-- Decorative hanging bronze chains -->
        <path d="M56 28 C140 44, 240 44, 326 32" stroke="#9e7642" stroke-width="2" stroke-dasharray="5 3" fill="none"/>
        <path d="M354 32 C440 44, 540 44, 624 28" stroke="#9e7642" stroke-width="2" stroke-dasharray="5 3" fill="none"/>
        <!-- Spear end tips -->
        <path d="M6 21 L38 13 L38 29 Z" fill="url(#kdBossBrass)" stroke="#120c08" stroke-width="1.5"/>
        <path d="M674 21 L642 13 L642 29 Z" fill="url(#kdBossBrass)" stroke="#120c08" stroke-width="1.5"/>
        <!-- Dark obsidian track & crimson fill -->
        <rect x="38" y="14" width="604" height="14" fill="#0c070d" stroke="url(#kdBossBrass)" stroke-width="2.4"/>
        <g clip-path="url(#kdBossTrackClip)">
          <rect class="kd-boss-fill-rect" x="38" y="15" width="604" height="12" fill="url(#kdBossFill)"/>
          <rect x="38" y="15" width="604" height="3.5" fill="rgba(255,234,218,0.24)"/>
        </g>
        <!-- Phase threshold divider notches -->
        <g class="kd-boss-notches"></g>
        <!-- Central Brass Crest & Skull Ornament -->
        <path d="M326 28 L340 40 L354 28 Z" fill="url(#kdBossBrass)" stroke="#140d08" stroke-width="1.4"/>
        <circle cx="340" cy="12" r="9" fill="#ebe0ca" stroke="#18100a" stroke-width="1.8"/>
        <circle cx="337" cy="11.5" r="1.9" fill="#18100a"/>
        <circle cx="343" cy="11.5" r="1.9" fill="#18100a"/>
      </svg>
    `;
    this.bossNameEl = this.bossBar.querySelector('.kd-boss-name') as HTMLSpanElement;
    this.bossSubEl = this.bossBar.querySelector('.kd-boss-sub') as HTMLSpanElement;
    this.bossPhaseEl = this.bossBar.querySelector('.kd-boss-phase') as HTMLSpanElement;
    this.bossFillRect = this.bossBar.querySelector('.kd-boss-fill-rect') as SVGRectElement;
    this.bossNotchesGroup = this.bossBar.querySelector('.kd-boss-notches') as SVGGElement;
    this.root.appendChild(this.bossBar);

    // ---- World-Projected Curved Antique-Brass Active-Reload Arc (`s_light_match_ui` style!) ----
    this.healRingEl = document.createElement('div');
    this.healRingEl.className = 'kd-heal-ring';
    this.healRingEl.innerHTML = `
      <svg width="152" height="68" viewBox="0 0 152 68" fill="none">
        <!-- Soft dark backing glow -->
        <path d="M 18 54 A 72 72 0 0 1 134 54" stroke="rgba(6,7,12,0.82)" stroke-width="18" stroke-linecap="round"/>
        <!-- Outer antique brass bezel -->
        <path d="M 18 54 A 72 72 0 0 1 134 54" stroke="#c8a262" stroke-width="14" stroke-linecap="round"/>
        <!-- Inner recessed obsidian glass channel -->
        <path d="M 18 54 A 72 72 0 0 1 134 54" stroke="#12141e" stroke-width="9" stroke-linecap="round"/>
        <!-- Golden sweet-spot strike arc -->
        <path class="kd-heal-zone" d="" stroke="#f5b842" stroke-width="8" stroke-linecap="round"/>
        <!-- Gliding striker gem -->
        <circle class="kd-heal-ptr-glow" cx="76" cy="18" r="10" fill="rgba(255,232,148,0.48)"/>
        <circle class="kd-heal-ptr" cx="76" cy="18" r="5" fill="#fffbe6" stroke="#18110a" stroke-width="1.6"/>
      </svg>
      <div class="kd-heal-hint">RELEASE IN GOLD</div>
    `;
    this.healZoneArc = this.healRingEl.querySelector('.kd-heal-zone') as SVGPathElement;
    this.healPointer = this.healRingEl.querySelector('.kd-heal-ptr') as SVGCircleElement;
    this.healPointerGlow = this.healRingEl.querySelector('.kd-heal-ptr-glow') as SVGCircleElement;
    this.healHintEl = this.healRingEl.querySelector('.kd-heal-hint') as HTMLDivElement;
    this.root.appendChild(this.healRingEl);

    parent.appendChild(this.root);
  }

  public update(
    state: SimState,
    bindings: KeyBindings,
    playerScreenPos: { x: number; y: number },
    dt: number,
    activeDevice: InputDevice = 'KEYBOARD',
    gamepadStyle: GamepadStyle = 'XBOX',
  ): void {
    const visible = state.screen === 'PLAYING';
    this.root.style.display = visible ? 'block' : 'none';
    if (!visible) return;

    const p = state.player;
    const hpFrac = p.maxHp > 0 ? Math.max(0, Math.min(1, p.hp / p.maxHp)) : 0;

    // 1. Living Matchstick Flame Health Bar & SVG Matchstick Flame
    const relight = p.relightBuffTicks > 0;
    const s1 = relight ? '#d68c20' : hpFrac >= 0.5 ? '#b65a1c' : hpFrac >= 0.25 ? '#962916' : '#640f16';
    const s2 = relight ? '#fff08c' : hpFrac >= 0.5 ? '#f6bc52' : hpFrac >= 0.25 ? '#ee742a' : '#df2f34';
    this.svgHpGradStop1.setAttribute('stop-color', s1);
    this.svgHpGradStop2.setAttribute('stop-color', s2);
    this.svgHpFill.setAttribute('width', (hpFrac * 190).toFixed(1));
    this.svgFlameOuter.setAttribute('fill', s2);
    this.svgFlameInner.setAttribute('fill', relight ? '#ffffff' : hpFrac < 0.25 ? '#ffae70' : '#fff7d4');
    const flameScale = 0.45 + hpFrac * 0.62 + (relight ? 0.22 : 0);
    this.svgFlameOuter.parentElement?.setAttribute(
      'transform',
      `translate(18.5 21) scale(${flameScale.toFixed(2)}) translate(-18.5 -21)`,
    );
    this.hpText.textContent = `${Math.ceil(p.hp)} / ${p.maxHp}`;

    // 2. Oil Vial Diamond Crystal Pips (`s_heal_ui1` / `s_heal_ui2` style)
    if (relight) {
      this.relightPill.style.display = 'block';
      this.relightPill.textContent = `RELIGHT +35% DMG (${(p.relightBuffTicks / PHYSICS.SIM_HZ).toFixed(1)}s)`;
      this.vialsContainer.style.top = '78px';
    } else {
      this.relightPill.style.display = 'none';
      this.vialsContainer.style.top = '60px';
    }

    const vialKey = `${p.oilVials}/${p.maxOilVials}`;
    if (vialKey !== this.lastVialKey) {
      this.lastVialKey = vialKey;
      let html = '';
      for (let i = 0; i < p.maxOilVials; i++) {
        html += iconSvg(i < p.oilVials ? 'vial_full' : 'vial_empty', 21);
      }
      this.vialsContainer.innerHTML = html;
    }

    // 3. Flaming Vessel Liquid Level inside Left Ornate Bronze Flask
    const maxCharge = Math.max(1, p.maxVesselSlots * PHYSICS.VESSEL_MAX_CHARGE);
    const chargeFrac = Math.max(0, Math.min(1, p.vesselCharge / maxCharge));
    const fillH = chargeFrac * 44;
    this.svgFlaskFill.setAttribute('y', (64 - fillH).toFixed(1));
    this.svgFlaskFill.setAttribute('height', fillH.toFixed(1));
    const fullBottles = Math.floor(p.vesselCharge / PHYSICS.VESSEL_MAX_CHARGE);
    this.vesselCaption.textContent = `VESSEL ${fullBottles}/${p.maxVesselSlots}`;
    this.vesselCaption.style.color = fullBottles > 0 ? '#c8fca6' : '#96a89c';

    // 4. Resource Strip (zero emojis — bespoke SVG icons!)
    const resKey = `${p.sparks}|${state.progression.goldenFeathers}|${state.progression.spiritsCollected}|${p.workshopTokens}`;
    if (resKey !== this.lastResKey) {
      this.lastResKey = resKey;
      this.resStrip.innerHTML = `
        <span class="kd-res-item" style="color:#ffd478;">${iconSvg('spark', 15)} ${p.sparks}</span>
        <span class="kd-res-item" style="color:#ffe89c;">${iconSvg('feather', 15)} ${state.progression.goldenFeathers}/7</span>
        <span class="kd-res-item" style="color:#aee8ff;">${iconSvg('spirit', 15)} ${state.progression.spiritsCollected}/20</span>
        <span class="kd-res-item" style="color:#b8dec8;">${iconSvg('gear', 14)} ${p.workshopTokens}</span>
      `;
    }

    // 5. World-Projected Curved Antique-Brass Active-Reload Arc (`s_light_match_ui`)
    if (p.healingActive) {
      this.healRingEl.style.display = 'flex';
      this.healRingEl.style.left = `${Math.round(playerScreenPos.x)}px`;
      this.healRingEl.style.top = `${Math.round(playerScreenPos.y - 18)}px`;

      const stats = computeTrinketStats(state);
      const zStart = Math.max(0.05, PHYSICS.HEAL_ZONE_START - stats.healZoneHalfWidthBonus);
      const zEnd = Math.min(0.95, PHYSICS.HEAL_ZONE_END + stats.healZoneHalfWidthBonus);

      // Arc spans from -144° to -36° (108° sweep across top) around center (76, 96), radius 72
      const arcPt = (frac: number): { x: number; y: number } => {
        const deg = -144 + Math.max(0, Math.min(1, frac)) * 108;
        const rad = (deg * Math.PI) / 180;
        return { x: 76 + Math.cos(rad) * 72, y: 96 + Math.sin(rad) * 72 };
      };
      const p0 = arcPt(zStart);
      const p1 = arcPt(zEnd);
      this.healZoneArc.setAttribute('d', `M ${p0.x.toFixed(1)} ${p0.y.toFixed(1)} A 72 72 0 0 1 ${p1.x.toFixed(1)} ${p1.y.toFixed(1)}`);

      const ptr = arcPt(p.healProgress);
      this.healPointer.setAttribute('cx', ptr.x.toFixed(1));
      this.healPointer.setAttribute('cy', ptr.y.toFixed(1));
      this.healPointerGlow.setAttribute('cx', ptr.x.toFixed(1));
      this.healPointerGlow.setAttribute('cy', ptr.y.toFixed(1));

      const inZone = p.healProgress >= zStart && p.healProgress <= zEnd;
      this.healZoneArc.setAttribute('stroke', inZone ? '#fff5ad' : '#eba438');
      this.healPointerGlow.setAttribute('fill', inZone ? 'rgba(255,248,176,0.85)' : 'rgba(255,212,126,0.42)');
      this.healHintEl.textContent =
        state.assist.healingMode === 'HOLD_TO_HEAL'
          ? 'HOLDING TO RELIGHT...'
          : inZone
            ? 'RELEASE NOW!'
            : 'RELEASE IN GOLD';
    } else {
      this.healRingEl.style.display = 'none';
    }

    // 6. Tapered Antique-Brass Boss Spear Bar + Phase Notches
    if (state.boss && state.boss.active && !state.boss.defeated) {
      const def = getBossDef(state.boss.id);
      this.bossBar.style.display = 'flex';
      this.bossNameEl.textContent = def?.name ?? state.boss.id.replace(/_/g, ' ');
      this.bossSubEl.textContent = def?.title ?? '';
      this.bossPhaseEl.textContent =
        state.boss.phase === 3 ? 'PHASE III' : state.boss.phase === 2 ? 'PHASE II' : 'PHASE I';
      const frac = state.boss.maxHp > 0 ? Math.max(0, Math.min(1, state.boss.hp / state.boss.maxHp)) : 0;
      this.bossFillRect.setAttribute('width', (frac * 604).toFixed(1));

      const notchKey = `${state.boss.id}:${state.boss.maxHp}`;
      if (notchKey !== this.lastBossNotchKey) {
        this.lastBossNotchKey = notchKey;
        const thresholds = def?.phaseThresholds ?? [];
        this.bossNotchesGroup.innerHTML = thresholds
          .map((hpMark) => {
            const r = state.boss!.maxHp > 0 ? hpMark / state.boss!.maxHp : 0;
            if (r <= 0.02 || r >= 0.98) return '';
            const nx = 38 + r * 604;
            return `<line x1="${nx.toFixed(1)}" y1="13" x2="${nx.toFixed(1)}" y2="29" stroke="#f5dca2" stroke-width="2" stroke-opacity="0.85"/>`;
          })
          .join('');
      }
    } else {
      this.bossBar.style.display = 'none';
    }

    // 7. Room Change Banner Toast
    if (state.roomId !== this.lastRoomId) {
      this.lastRoomId = state.roomId;
      this.roomBannerTimer = 3.2;
    }
    if (this.roomBannerTimer > 0) {
      this.roomBannerTimer = Math.max(0, this.roomBannerTimer - dt);
    }

    if (state.toastTicks > 0 && state.toastText) {
      this.toastTextEl.textContent = state.toastText;
      this.toastEl.style.opacity = '1';
    } else if (this.roomBannerTimer > 0) {
      const room = getRoom(state.roomId);
      const biome = getBiome(state.biomeId);
      const bName = biome?.name ?? state.biomeId;
      const rName = room?.name ?? state.roomId;
      this.toastTextEl.textContent = rName.toLowerCase().startsWith(bName.toLowerCase())
        ? rName
        : `${bName} — ${rName}`;
      this.toastEl.style.opacity = Math.min(1, this.roomBannerTimer).toFixed(2);
    } else {
      this.toastEl.style.opacity = '0';
    }

    // 8. Contextual Interact Prompt (Device-Adaptive!)
    const interactHtml = this.getNearbyInteractHint(state, bindings, activeDevice, gamepadStyle);
    if (interactHtml) {
      this.interactEl.style.display = 'flex';
      this.interactEl.innerHTML = interactHtml;
    } else {
      this.interactEl.style.display = 'none';
    }

    // 9. Top-Right Translucent Cartography Minimap
    this.minimapBox.style.display = state.assist.showMinimap ? 'block' : 'none';
    if (state.assist.showMinimap) {
      const mhKey = `${activeDevice}:${gamepadStyle}:${bindings.map[0] ?? ''}`;
      if (mhKey !== this.lastMinimapHintKey) {
        this.lastMinimapHintKey = mhKey;
        this.minimapHint.innerHTML =
          activeDevice === 'GAMEPAD'
            ? `<span class="kd-glyph-pad shoulder">${gamepadStyle === 'PLAYSTATION' ? 'SHARE' : gamepadStyle === 'NINTENDO' ? '−' : 'VIEW'}</span>`
            : `<span class="kd-kbd">${formatKeyCode(bindings.map[0] ?? 'Tab')}</span>`;
      }
      const mmKey = `${state.roomId}:${state.progression.visitedRooms.length}:${Math.round(p.x / 64)},${Math.round(p.y / 64)}`;
      if (mmKey !== this.lastMinimapKey) {
        this.lastMinimapKey = mmKey;
        this.drawMinimap(state);
      }
    }

    // 10. Speedrun / Mode Split Timer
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

    // 11. Starter Controls Legend in r_Well_01 (Auto-adapts Keyboard vs Controller!)
    const showLegend = state.roomId === START_ROOM_ID;
    this.legendBox.style.display = showLegend ? 'block' : 'none';
    if (showLegend) {
      const k = `${activeDevice}|${gamepadStyle}|${bindings.jump[0]}|${bindings.attack[0]}|${bindings.slide[0]}|${bindings.heal[0]}|${bindings.special[0]}|${bindings.slingshot[0]}|${bindings.map[0]}`;
      if (k !== this.lastLegendKey) {
        this.lastLegendKey = k;
        if (activeDevice === 'GAMEPAD') {
          const ps = gamepadStyle === 'PLAYSTATION';
          const nin = gamepadStyle === 'NINTENDO';
          const gA = ps ? '✕' : nin ? 'B' : 'A';
          const gX = ps ? '□' : nin ? 'Y' : 'X';
          const gB = ps ? '○' : nin ? 'A' : 'B';
          const gY = ps ? '△' : nin ? 'X' : 'Y';
          const gLB = ps ? 'L1' : nin ? 'L' : 'LB';
          const gRT = ps ? 'R2' : nin ? 'ZR' : 'RT';
          this.legendBox.innerHTML = `
            <div style="color:#ecc878;font-weight:700;letter-spacing:0.12em;margin-bottom:4px;">CONTROLLER</div>
            <div>Move <span class="kd-glyph-pad">L</span> · Jump <span class="kd-glyph-pad btn-a">${gA}</span></div>
            <div>Slash <span class="kd-glyph-pad btn-x">${gX}</span> · Slide <span class="kd-glyph-pad btn-b">${gB}</span></div>
            <div>Oil Heal <span class="kd-glyph-pad trigger">${gRT}</span> · Vessel <span class="kd-glyph-pad btn-y">${gY}</span></div>
            <div>Slingshot <span class="kd-glyph-pad shoulder">${gLB}</span> · Interact <span class="kd-glyph-pad">▲</span></div>
          `;
        } else {
          const fmt = (arr: string[]): string => formatKeyCode(arr[0] ?? '');
          this.legendBox.innerHTML = `
            <div style="color:#ecc878;font-weight:700;letter-spacing:0.12em;margin-bottom:4px;">CONTROLS</div>
            <div>Move <span class="kd-kbd">${fmt(bindings.left)}</span><span class="kd-kbd">${fmt(bindings.right)}</span> · Jump <span class="kd-kbd">${fmt(bindings.jump)}</span></div>
            <div>Slash <span class="kd-kbd">${fmt(bindings.attack)}</span> · Slide <span class="kd-kbd">${fmt(bindings.slide)}</span></div>
            <div>Oil Heal <span class="kd-kbd">${fmt(bindings.heal)}</span> · Vessel <span class="kd-kbd">${fmt(bindings.special)}</span></div>
            <div>Slingshot <span class="kd-kbd">${fmt(bindings.slingshot)}</span> · Map <span class="kd-kbd">${fmt(bindings.map)}</span></div>
          `;
        }
      }
    }
  }

  private getNearbyInteractHint(
    state: SimState,
    bindings: KeyBindings,
    activeDevice: InputDevice,
    _gamepadStyle: GamepadStyle,
  ): string | null {
    const room = getRoom(state.roomId);
    if (!room) return null;
    const badge =
      activeDevice === 'GAMEPAD'
        ? `<span class="kd-glyph-pad">▲</span>`
        : `<span class="kd-kbd">${formatKeyCode(bindings.interact[0] ?? 'KeyE')}</span>`;
    const px = state.player.x;
    const py = state.player.y;
    for (let i = 0; i < room.props.length; i++) {
      const prop = room.props[i];
      const dx = Math.abs(prop.x - px);
      const dy = Math.abs(prop.y - py);
      if (dx > 180 || dy > 160) continue;
      if (prop.kind === 'save_tent') return `${badge} <span>Rest at Save Tent</span>`;
      if (prop.kind === 'npc') {
        const npcName = (prop.npcId ?? 'Traveller')
          .replace(/_/g, ' ')
          .replace(/\b\w/g, (c) => c.toUpperCase());
        return `${badge} <span>Speak with ${npcName}</span>`;
      }
      if (prop.kind === 'water_vessel_dock') {
        return state.player.ridingWaterVessel
          ? `${badge} <span>Disembark Vessel</span>`
          : `${badge} <span>Board Water Vessel</span>`;
      }
      if (prop.kind === 'switch') return `${badge} <span>Flip Switch</span>`;
      if (prop.kind === 'signpost' && prop.text) return `<span>${prop.text}</span>`;
    }
    return null;
  }

  private drawMinimap(state: SimState): void {
    const ctx = this.minimapCtx;
    if (!ctx) return;
    const w = this.minimapCanvas.width;
    const h = this.minimapCanvas.height;
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = 'rgba(6, 9, 15, 0.92)';
    ctx.fillRect(0, 0, w, h);

    // Subtle cartography gridlines matching s_minimap_bg
    ctx.strokeStyle = 'rgba(116, 166, 182, 0.14)';
    ctx.lineWidth = 1;
    for (let gx = 16; gx < w; gx += 18) {
      ctx.beginPath();
      ctx.moveTo(gx, 0);
      ctx.lineTo(gx, h);
      ctx.stroke();
    }
    for (let gy = 16; gy < h; gy += 18) {
      ctx.beginPath();
      ctx.moveTo(0, gy);
      ctx.lineTo(w, gy);
      ctx.stroke();
    }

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
      ctx.fillStyle = r.id === state.roomId ? '#d69942' : biome?.palette.tileHighlight ?? '#4c5968';
      ctx.globalAlpha = r.id === state.roomId ? 0.92 : 0.72;
      ctx.fillRect(rx + 1, ry + 1, rw - 2, rh - 2);
      ctx.globalAlpha = 1;
      ctx.strokeStyle = r.id === state.roomId ? '#fff4c8' : 'rgba(218, 206, 178, 0.52)';
      ctx.lineWidth = r.id === state.roomId ? 1.5 : 1;
      ctx.strokeRect(rx + 1, ry + 1, rw - 2, rh - 2);
    }

    // Player beacon inside current room
    const prW = Math.max(1, curr.cols * PHYSICS.TILE_SIZE);
    const prH = Math.max(1, curr.rows * PHYSICS.TILE_SIZE);
    const px = w * 0.5 + (curr.mapPos.x - cx + (state.player.x / prW) * curr.mapPos.w) * scale;
    const py = h * 0.5 + (curr.mapPos.y - cy + (state.player.y / prH) * curr.mapPos.h) * scale;
    ctx.fillStyle = '#fff8c8';
    ctx.beginPath();
    ctx.arc(px, py, 3.2, 0, Math.PI * 2);
    ctx.fill();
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
