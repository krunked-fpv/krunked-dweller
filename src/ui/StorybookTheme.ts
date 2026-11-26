/**
 * Krunked Dweller — Dark Fairy-Tale Gothic Storybook UI Theme, Icons & Controller Glyphs
 *
 * Zero external fonts, zero external images, zero generic emojis.
 * Inspired by dark hand-painted gothic folklore UI:
 * - Antique brass-and-bone corner-bracketed frames with horned side flourishes
 * - Luminous glowing chalk/gold selection brackets `[   ITEM   ]`
 * - Diegetic bronze filigree HUD framing, diamond crystal vials, weathered parchment sheets
 * - Crisp Xbox / PlayStation / Nintendo controller medallions & keyboard keycaps
 */

import type { TrinketId } from '../contracts/index.ts';
import type { GamepadStyle, InputDevice } from '../input/InputManager.ts';

let themeInjected = false;

export function ensureStorybookThemeStyles(): void {
  if (themeInjected || typeof document === 'undefined') return;
  themeInjected = true;

  const style = document.createElement('style');
  style.id = 'kd-storybook-theme-v2';
  style.textContent = `
    :root {
      --kd-void: #07080d;
      --kd-panel-top: rgba(13, 15, 22, 0.96);
      --kd-panel-bot: rgba(7, 8, 13, 0.98);
      --kd-brass: #b8945e;
      --kd-brass-hi: #f2cf88;
      --kd-brass-dim: rgba(184, 148, 94, 0.36);
      --kd-brass-dark: #5e4729;
      --kd-bone: #efe4cc;
      --kd-muted: #a69982;
      --kd-amber: #f4a442;
      --kd-crimson: #d4474e;
      --kd-emerald: #7bd68c;
      --kd-teal-glow: #6ec4c8;
      --kd-parchment: #e4d6b7;
      --kd-parchment-ink: #271e16;
    }

    /* Dark gothic custom scrollbars everywhere */
    #ui-root * {
      scrollbar-width: thin;
      scrollbar-color: rgba(184, 148, 94, 0.45) rgba(8, 9, 14, 0.85);
    }
    #ui-root *::-webkit-scrollbar {
      width: 8px;
      height: 8px;
    }
    #ui-root *::-webkit-scrollbar-track {
      background: rgba(8, 9, 14, 0.82);
      border-left: 1px solid rgba(184, 148, 94, 0.14);
    }
    #ui-root *::-webkit-scrollbar-thumb {
      background: linear-gradient(180deg, rgba(196, 158, 98, 0.58) 0%, rgba(120, 88, 48, 0.62) 100%);
      border-radius: 3px;
      border: 1px solid rgba(12, 10, 16, 0.8);
    }
    #ui-root *::-webkit-scrollbar-thumb:hover {
      background: linear-gradient(180deg, rgba(242, 207, 136, 0.78) 0%, rgba(168, 124, 66, 0.78) 100%);
    }

    /* Ornate Antique Brass & Bone Gothic Frame */
    .kd-panel {
      position: relative;
      background:
        radial-gradient(ellipse at 50% 0%, rgba(44, 52, 66, 0.28) 0%, transparent 62%),
        linear-gradient(180deg, var(--kd-panel-top) 0%, var(--kd-panel-bot) 100%);
      border: 2px solid rgba(178, 142, 88, 0.68);
      outline: 1px solid rgba(8, 7, 12, 0.95);
      box-shadow:
        0 24px 64px rgba(0, 0, 0, 0.86),
        0 0 0 1px rgba(242, 207, 136, 0.14) inset,
        0 0 28px rgba(0, 0, 0, 0.68) inset;
      border-radius: 2px;
      color: var(--kd-bone);
      font-family: 'Palatino Linotype', 'Book Antiqua', Palatino, Georgia, serif;
    }
    .kd-panel::before {
      content: '';
      position: absolute;
      inset: 4px;
      border: 1px solid rgba(184, 148, 94, 0.24);
      pointer-events: none;
      z-index: 0;
    }
    .kd-panel > * {
      position: relative;
      z-index: 1;
    }

    /* Engraved corner bolts + optional side filigree flourishes */
    .kd-frame-ornament {
      position: absolute;
      pointer-events: none;
      z-index: 3;
      opacity: 0.92;
    }
    .kd-frame-ornament.tl { top: -5px; left: -5px; }
    .kd-frame-ornament.tr { top: -5px; right: -5px; transform: scaleX(-1); }
    .kd-frame-ornament.bl { bottom: -5px; left: -5px; transform: scaleY(-1); }
    .kd-frame-ornament.br { bottom: -5px; right: -5px; transform: scale(-1, -1); }
    .kd-frame-wing-l {
      position: absolute;
      left: -26px;
      top: 50%;
      transform: translateY(-50%);
      pointer-events: none;
      z-index: 2;
      opacity: 0.9;
    }
    .kd-frame-wing-r {
      position: absolute;
      right: -26px;
      top: 50%;
      transform: translateY(-50%) scaleX(-1);
      pointer-events: none;
      z-index: 2;
      opacity: 0.9;
    }

    /* Gothic Buttons with Glowing Silver/Gold Selection Brackets [ ] */
    .kd-btn {
      position: relative;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 7px;
      background: linear-gradient(180deg, rgba(28, 29, 40, 0.92) 0%, rgba(14, 15, 22, 0.96) 100%);
      border: 1px solid rgba(178, 142, 88, 0.42);
      color: #e7dbc2;
      padding: 8px 18px;
      border-radius: 2px;
      font-family: inherit;
      font-size: 13px;
      letter-spacing: 0.08em;
      cursor: pointer;
      outline: none;
      transition: transform 0.08s ease, border-color 0.14s ease, background 0.14s ease, box-shadow 0.14s ease, color 0.14s ease;
    }
    .kd-btn::before,
    .kd-btn::after {
      content: '';
      position: absolute;
      top: 3px;
      bottom: 3px;
      width: 9px;
      opacity: 0;
      pointer-events: none;
      transition: opacity 0.12s ease, transform 0.12s ease;
    }
    .kd-btn::before {
      left: 3px;
      border-left: 2px solid #fff3d6;
      border-top: 2px solid #fff3d6;
      border-bottom: 2px solid #fff3d6;
      transform: translateX(3px);
      filter: drop-shadow(0 0 5px rgba(255, 232, 178, 0.85));
    }
    .kd-btn::after {
      right: 3px;
      border-right: 2px solid #fff3d6;
      border-top: 2px solid #fff3d6;
      border-bottom: 2px solid #fff3d6;
      transform: translateX(-3px);
      filter: drop-shadow(0 0 5px rgba(255, 232, 178, 0.85));
    }
    .kd-btn:hover:not(:disabled),
    .kd-btn.kd-focused:not(:disabled),
    .kd-btn:focus-visible:not(:disabled) {
      border-color: #f3cf84;
      color: #fff8e6;
      background: linear-gradient(180deg, rgba(46, 42, 56, 0.96) 0%, rgba(22, 20, 30, 0.98) 100%);
      box-shadow: 0 0 18px rgba(244, 182, 86, 0.28), inset 0 0 12px rgba(244, 198, 110, 0.14);
    }
    .kd-btn.kd-focused:not(:disabled)::before,
    .kd-btn.kd-focused:not(:disabled)::after,
    .kd-btn:hover:not(:disabled)::before,
    .kd-btn:hover:not(:disabled)::after,
    .kd-btn:focus-visible:not(:disabled)::before,
    .kd-btn:focus-visible:not(:disabled)::after {
      opacity: 0.95;
      transform: translateX(0);
    }
    .kd-btn:active:not(:disabled) { transform: translateY(1px); }
    .kd-btn:disabled { opacity: 0.36; cursor: not-allowed; }

    .kd-btn-primary {
      background: linear-gradient(180deg, rgba(142, 84, 34, 0.92) 0%, rgba(82, 42, 18, 0.96) 100%);
      border-color: #e9be6b;
      color: #fff7e2;
      font-weight: 700;
    }
    .kd-btn-primary:hover:not(:disabled),
    .kd-btn-primary.kd-focused:not(:disabled) {
      background: linear-gradient(180deg, rgba(176, 106, 42, 0.96) 0%, rgba(108, 56, 22, 0.98) 100%);
      box-shadow: 0 0 22px rgba(244, 174, 72, 0.45), inset 0 0 14px rgba(255, 228, 152, 0.22);
    }

    .kd-btn-active {
      border-color: #f3c86f;
      background: linear-gradient(180deg, rgba(114, 74, 34, 0.82) 0%, rgba(56, 34, 18, 0.92) 100%);
      color: #fff4d8;
      box-shadow: inset 0 0 10px rgba(244, 186, 84, 0.22);
    }

    .kd-btn-sm { padding: 5px 12px; font-size: 12px; letter-spacing: 0.06em; }

    /* Floating Title Screen Typographic Menu Item (s_select_box style!) */
    .kd-title-item {
      position: relative;
      display: inline-flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      min-width: 268px;
      padding: 10px 32px;
      background: transparent;
      border: none;
      color: #d7ccb4;
      font-family: inherit;
      font-size: 19px;
      font-weight: 600;
      letter-spacing: 0.16em;
      text-transform: uppercase;
      text-shadow: 0 2px 10px rgba(0, 0, 0, 0.95);
      cursor: pointer;
      outline: none;
      transition: color 0.14s ease, transform 0.12s ease, text-shadow 0.14s ease;
    }
    .kd-title-item::before,
    .kd-title-item::after {
      content: '';
      position: absolute;
      top: 5px;
      bottom: 5px;
      width: 20px;
      opacity: 0;
      pointer-events: none;
      transition: opacity 0.14s ease, transform 0.16s ease;
    }
    .kd-title-item::before {
      left: 0;
      border-left: 2.5px solid #fff7e2;
      border-top: 2px solid rgba(255, 245, 218, 0.88);
      border-bottom: 2px solid rgba(255, 245, 218, 0.88);
      transform: translateX(10px);
      filter: drop-shadow(0 0 8px rgba(255, 232, 176, 0.95));
    }
    .kd-title-item::after {
      right: 0;
      border-right: 2.5px solid #fff7e2;
      border-top: 2px solid rgba(255, 245, 218, 0.88);
      border-bottom: 2px solid rgba(255, 245, 218, 0.88);
      transform: translateX(-10px);
      filter: drop-shadow(0 0 8px rgba(255, 232, 176, 0.95));
    }
    .kd-title-item:hover,
    .kd-title-item.kd-focused,
    .kd-title-item:focus-visible {
      color: #fff8e6;
      text-shadow: 0 0 18px rgba(246, 186, 86, 0.72), 0 2px 6px #000;
      background: radial-gradient(ellipse at 50% 50%, rgba(244, 176, 78, 0.14) 0%, transparent 72%);
    }
    .kd-title-item:hover::before,
    .kd-title-item:hover::after,
    .kd-title-item.kd-focused::before,
    .kd-title-item.kd-focused::after,
    .kd-title-item:focus-visible::before,
    .kd-title-item:focus-visible::after {
      opacity: 1;
      transform: translateX(0);
    }

    /* Focusable Card (Trinket bench, Boss Rush, Biome list) */
    .kd-nav-card {
      position: relative;
      outline: none;
      transition: border-color 0.14s ease, box-shadow 0.14s ease, background 0.14s ease, transform 0.1s ease;
    }
    .kd-nav-card.kd-focused,
    .kd-nav-card:focus-visible {
      border-color: #fff0c4 !important;
      box-shadow: 0 0 0 1px #f3c86f, 0 0 20px rgba(244, 186, 84, 0.34) !important;
    }

    /* Antique Brass Range Slider */
    .kd-range-wrap {
      display: inline-flex;
      align-items: center;
      gap: 10px;
      padding: 4px 8px;
      border-radius: 2px;
      border: 1px solid transparent;
      transition: border-color 0.14s ease, box-shadow 0.14s ease;
    }
    .kd-range-wrap:has(input.kd-focused),
    .kd-range-wrap:has(input:focus-visible) {
      border-color: #f3cf84;
      background: rgba(244, 184, 86, 0.1);
      box-shadow: 0 0 14px rgba(244, 184, 86, 0.28);
    }
    input.kd-range {
      -webkit-appearance: none;
      appearance: none;
      width: 148px;
      height: 6px;
      background: linear-gradient(90deg, rgba(168, 126, 68, 0.35), rgba(212, 168, 92, 0.55));
      border: 1px solid rgba(184, 148, 94, 0.55);
      border-radius: 1px;
      outline: none;
      cursor: pointer;
    }
    input.kd-range::-webkit-slider-thumb {
      -webkit-appearance: none;
      appearance: none;
      width: 14px;
      height: 18px;
      background: radial-gradient(circle at 45% 35%, #fff5cc 0%, #e5a344 58%, #7a461c 100%);
      border: 1.5px solid #161016;
      box-shadow: 0 0 8px rgba(244, 178, 72, 0.55);
      transform: rotate(45deg);
      cursor: pointer;
    }
    input.kd-range::-moz-range-thumb {
      width: 14px;
      height: 14px;
      background: radial-gradient(circle at 45% 35%, #fff5cc 0%, #e5a344 58%, #7a461c 100%);
      border: 1.5px solid #161016;
      border-radius: 1px;
      transform: rotate(45deg);
      cursor: pointer;
    }

    /* Badges & Chips */
    .kd-badge {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 3px 10px;
      border-radius: 2px;
      font-size: 11px;
      letter-spacing: 0.05em;
      background: rgba(14, 15, 22, 0.88);
      border: 1px solid rgba(184, 148, 94, 0.4);
      color: var(--kd-bone);
    }

    /* Controller & Keyboard Prompt Glyphs (inspired by s_buttons / s_kb_buttons) */
    .kd-glyph-pad {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      min-width: 21px;
      height: 21px;
      padding: 0 5px;
      border-radius: 99px;
      background: #0b0c12;
      border: 1.8px solid #ece3cf;
      color: #fff8ea;
      font-family: ui-sans-serif, system-ui, -apple-system, sans-serif;
      font-size: 11px;
      font-weight: 800;
      line-height: 1;
      box-shadow: 0 1px 4px rgba(0, 0, 0, 0.85), inset 0 0 0 1px rgba(255, 255, 255, 0.14);
      vertical-align: middle;
    }
    .kd-glyph-pad.shoulder {
      border-radius: 5px;
      min-width: 28px;
      height: 19px;
      font-size: 10px;
      padding: 0 6px;
    }
    .kd-glyph-pad.trigger {
      border-radius: 7px 7px 3px 3px;
      min-width: 26px;
      height: 20px;
      font-size: 10px;
      padding: 0 5px;
    }
    .kd-glyph-pad.btn-a { border-color: #8ee29c; color: #c7f9cf; }
    .kd-glyph-pad.btn-b { border-color: #f08a86; color: #ffc8c5; }
    .kd-glyph-pad.btn-x { border-color: #8cc4f8; color: #cce6ff; }
    .kd-glyph-pad.btn-y { border-color: #f4d276; color: #fff1ba; }

    .kd-kbd {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      min-width: 20px;
      height: 20px;
      padding: 0 6px;
      border-radius: 3px;
      background: linear-gradient(180deg, rgba(34, 33, 44, 0.94) 0%, rgba(15, 15, 22, 0.98) 100%);
      border: 1px solid rgba(214, 182, 124, 0.56);
      border-bottom-width: 2px;
      color: #fff3d8;
      font-size: 10px;
      font-weight: 700;
      font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
      line-height: 1;
      vertical-align: middle;
      box-shadow: 0 1px 3px rgba(0, 0, 0, 0.7);
    }

    /* Bottom Controller/Keyboard Legend Bar in Menus */
    .kd-prompt-bar {
      display: flex;
      align-items: center;
      justify-content: center;
      flex-wrap: wrap;
      gap: 14px;
      padding: 8px 16px;
      background: rgba(8, 9, 14, 0.92);
      border-top: 1px solid rgba(184, 148, 94, 0.3);
      font-size: 11px;
      letter-spacing: 0.08em;
      color: #cfc1a6;
      text-transform: uppercase;
    }
    .kd-prompt-item {
      display: inline-flex;
      align-items: center;
      gap: 6px;
    }

    /* Weathered Parchment Sheet (s_largeblankpage inspiration) */
    .kd-parchment {
      background:
        radial-gradient(ellipse at 20% 15%, rgba(255, 250, 232, 0.5) 0%, transparent 55%),
        radial-gradient(ellipse at 85% 90%, rgba(166, 134, 88, 0.28) 0%, transparent 60%),
        linear-gradient(180deg, #e7dac0 0%, #d9c8a5 100%);
      color: #241b14;
      border: 1px solid rgba(124, 96, 56, 0.65);
      box-shadow: 0 8px 24px rgba(0, 0, 0, 0.5), inset 0 0 28px rgba(102, 74, 38, 0.28);
      border-radius: 2px;
    }

    /* Subtle title flame flicker animation */
    @keyframes kdFlameFlicker {
      0%, 100% { transform: scaleY(1) scaleX(1) rotate(-1deg); opacity: 0.96; }
      35% { transform: scaleY(1.09) scaleX(0.94) rotate(1.5deg); opacity: 1; }
      70% { transform: scaleY(0.95) scaleX(1.04) rotate(-0.8deg); opacity: 0.92; }
    }
    .kd-svg-flame {
      transform-origin: center bottom;
      animation: kdFlameFlicker 1.35s ease-in-out infinite;
    }
  `;
  document.head.appendChild(style);
}

/** Attaches ornate antique brass corner clasps & optional side wings to a `.kd-panel`. */
export function decorateGothicPanel(panel: HTMLElement, includeSideWings = false): void {
  const cornerSvg = `<svg width="24" height="24" viewBox="0 0 24 24" fill="none">
    <path d="M2 18 L2 2 L18 2" stroke="#d9b472" stroke-width="2.6" stroke-linecap="square"/>
    <path d="M2 11 L7 6 L11 2" stroke="#f4dca0" stroke-width="1.3"/>
    <circle cx="5.5" cy="5.5" r="2.1" fill="#f2cf88" stroke="#18110b" stroke-width="1"/>
  </svg>`;

  for (const pos of ['tl', 'tr', 'bl', 'br'] as const) {
    const el = document.createElement('div');
    el.className = `kd-frame-ornament ${pos}`;
    el.innerHTML = cornerSvg;
    panel.appendChild(el);
  }

  if (includeSideWings) {
    const wingSvg = `<svg width="26" height="108" viewBox="0 0 26 108" fill="none">
      <path d="M25 14 C14 18, 8 30, 8 54 C8 78, 14 90, 25 94" stroke="#b8945e" stroke-width="3" fill="none"/>
      <path d="M24 24 C10 18, 4 12, 2 6 C7 14, 12 24, 14 36" stroke="#d9b472" stroke-width="2" fill="rgba(164,126,70,0.22)"/>
      <path d="M24 84 C10 90, 4 96, 2 102 C7 94, 12 84, 14 72" stroke="#d9b472" stroke-width="2" fill="rgba(164,126,70,0.22)"/>
      <path d="M12 54 L2 47 L7 54 L2 61 Z" fill="#e6c27c" stroke="#1b140d" stroke-width="1.2"/>
      <circle cx="15" cy="54" r="4" fill="#231c15" stroke="#d9b472" stroke-width="1.6"/>
      <circle cx="15" cy="54" r="1.4" fill="#ffe6a8"/>
    </svg>`;
    const left = document.createElement('div');
    left.className = 'kd-frame-wing-l';
    left.innerHTML = wingSvg;
    const right = document.createElement('div');
    right.className = 'kd-frame-wing-r';
    right.innerHTML = wingSvg;
    panel.append(left, right);
  }
}

/** Delicate antique botanical laurel filigree flourish (inspired by s_menu_laurel). */
export function buildBotanicalLaurelSvg(width = 360, height = 64): string {
  return `<svg width="${width}" height="${height}" viewBox="0 0 360 64" fill="none" aria-hidden="true">
    <defs>
      <linearGradient id="kdLaurelGrad" x1="0" y1="0" x2="360" y2="0" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stop-color="#8c6f42" stop-opacity="0.1"/>
        <stop offset="22%" stop-color="#d8b97c" stop-opacity="0.88"/>
        <stop offset="50%" stop-color="#f7e3b0" stop-opacity="0.98"/>
        <stop offset="78%" stop-color="#d8b97c" stop-opacity="0.88"/>
        <stop offset="100%" stop-color="#8c6f42" stop-opacity="0.1"/>
      </linearGradient>
    </defs>
    <path d="M18 32 C68 18, 122 44, 180 30 C238 44, 292 18, 342 32" stroke="url(#kdLaurelGrad)" stroke-width="1.5"/>
    <path d="M44 38 C88 26, 136 22, 180 32 C224 22, 272 26, 316 38" stroke="url(#kdLaurelGrad)" stroke-width="1" stroke-opacity="0.65"/>
    <!-- Left botanical leaves & thorn curls -->
    <path d="M74 27 C64 16, 78 10, 88 22 C79 25, 76 26, 74 27 Z" fill="#d9ba7e" fill-opacity="0.72"/>
    <path d="M108 32 C100 44, 114 50, 122 36 Z" fill="#c7a568" fill-opacity="0.68"/>
    <path d="M142 34 C136 20, 152 16, 156 30 Z" fill="#e9cf94" fill-opacity="0.82"/>
    <circle cx="96" cy="23" r="2.2" fill="#f7e3b0"/>
    <circle cx="129" cy="40" r="1.8" fill="#d8b97c"/>
    <!-- Center flower medallion -->
    <path d="M180 18 L185 27 L194 31 L185 35 L180 44 L175 35 L166 31 L175 27 Z" fill="#f3d692" stroke="#18120c" stroke-width="1"/>
    <circle cx="180" cy="31" r="2.6" fill="#fff7db"/>
    <!-- Right mirrored botanical leaves -->
    <path d="M286 27 C296 16, 282 10, 272 22 C281 25, 284 26, 286 27 Z" fill="#d9ba7e" fill-opacity="0.72"/>
    <path d="M252 32 C260 44, 246 50, 238 36 Z" fill="#c7a568" fill-opacity="0.68"/>
    <path d="M218 34 C224 20, 208 16, 204 30 Z" fill="#e9cf94" fill-opacity="0.82"/>
    <circle cx="264" cy="23" r="2.2" fill="#f7e3b0"/>
    <circle cx="231" cy="40" r="1.8" fill="#d8b97c"/>
  </svg>`;
}

export type StorybookIconName =
  | 'spark'
  | 'feather'
  | 'spirit'
  | 'gear'
  | 'wrench'
  | 'tent'
  | 'skull'
  | 'crown'
  | 'vial_full'
  | 'vial_empty'
  | 'flask'
  | 'mail'
  | 'mail_unread'
  | 'compass'
  | 'bird_pip'
  | 'bird_twins'
  | 'bird_wren'
  | 'bird_mother'
  | 'trinket';

export function iconSvg(name: StorybookIconName, size = 16): string {
  const s = `width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" style="display:inline-block;vertical-align:middle;flex-shrink:0;" aria-hidden="true"`;
  switch (name) {
    case 'spark':
      return `<svg ${s}><path d="M12 2 L16.5 10 L12 22 L7.5 10 Z" fill="#f6c45a" stroke="#1a120a" stroke-width="1.6"/><path d="M12 5 L14 10 L12 17 L10 10 Z" fill="#fff4c4"/></svg>`;
    case 'feather':
      return `<svg ${s}><path d="M5 20 C6 11, 12 4, 20 3 C18 11, 13 17, 5 20 Z" fill="#f6d170" stroke="#18110a" stroke-width="1.5"/><path d="M4 21 L18 5" stroke="#fff7d6" stroke-width="1.3"/></svg>`;
    case 'spirit':
      return `<svg ${s}><path d="M12 3 C17 4, 19 10, 17 16 C15 21, 13 19, 12 20 C11 19, 9 21, 7 16 C5 10, 7 4, 12 3 Z" fill="#b7eeff" stroke="#12212c" stroke-width="1.5"/><circle cx="9.8" cy="10.5" r="1.4" fill="#111824"/><circle cx="14.2" cy="10.5" r="1.4" fill="#111824"/></svg>`;
    case 'gear':
      return `<svg ${s}><circle cx="12" cy="12" r="7.5" fill="#9bc9b4" stroke="#14201c" stroke-width="1.8" stroke-dasharray="3 2"/><circle cx="12" cy="12" r="5" fill="#c7e6d6" stroke="#14201c" stroke-width="1.4"/><circle cx="12" cy="12" r="2.2" fill="#14201c"/></svg>`;
    case 'wrench':
      return `<svg ${s}><path d="M15.5 4.5 A4.5 4.5 0 0 0 11 9.8 L5.2 15.6 A1.8 1.8 0 0 0 7.8 18.2 L13.6 12.4 A4.5 4.5 0 0 0 19 8.2 L16.2 10.2 L14 8 L15.5 4.5 Z" fill="#d9b27c" stroke="#1a120b" stroke-width="1.5"/></svg>`;
    case 'tent':
      return `<svg ${s}><path d="M12 3 L21 20 L3 20 Z" fill="#6b5486" stroke="#120d18" stroke-width="1.6"/><path d="M12 10 L15.5 20 L8.5 20 Z" fill="#f3b654"/><path d="M8 8 L16 8" stroke="#c89e64" stroke-width="1.6"/></svg>`;
    case 'skull':
      return `<svg ${s}><path d="M12 3 C7 3, 4.5 6.8, 5 11.2 C5.3 13.4, 6.8 14.8, 7.6 15.4 L7.8 19.5 L16.2 19.5 L16.4 15.4 C17.2 14.8, 18.7 13.4, 19 11.2 C19.5 6.8, 17 3, 12 3 Z" fill="#e9dfd0" stroke="#140f16" stroke-width="1.5"/><circle cx="9.2" cy="11.2" r="1.9" fill="#140f16"/><circle cx="14.8" cy="11.2" r="1.9" fill="#140f16"/><path d="M10.5 16.5 V19.5 M13.5 16.5 V19.5" stroke="#140f16" stroke-width="1.3"/></svg>`;
    case 'crown':
      return `<svg ${s}><path d="M3 18 L5 7 L9.5 12 L12 5 L14.5 12 L19 7 L21 18 Z" fill="#f6c758" stroke="#1a1208" stroke-width="1.6"/><circle cx="12" cy="14.5" r="1.6" fill="#d93b4c"/></svg>`;
    case 'vial_full':
      return `<svg ${s}><path d="M12 2 L19 12 L12 22 L5 12 Z" fill="url(#kdVialG)" stroke="#d8b26e" stroke-width="1.8"/><defs><linearGradient id="kdVialG" x1="12" y1="2" x2="12" y2="22" gradientUnits="userSpaceOnUse"><stop offset="0%" stop-color="#fffbe4"/><stop offset="55%" stop-color="#f2c46c"/><stop offset="100%" stop-color="#b56c24"/></linearGradient></defs><path d="M12 6 L15.5 12 L12 18 L8.5 12 Z" fill="#fffdf2" fill-opacity="0.72"/></svg>`;
    case 'vial_empty':
      return `<svg ${s}><path d="M12 3 L18.5 12 L12 21 L5.5 12 Z" fill="rgba(8,10,16,0.45)" stroke="rgba(236,228,212,0.82)" stroke-width="1.8"/></svg>`;
    case 'flask':
      return `<svg ${s}><path d="M9 3 H15 V7 L19 15 C20 18, 18 21, 15 21 H9 C6 21, 4 18, 5 15 L9 7 Z" fill="#4aa458" stroke="#d9b472" stroke-width="1.6"/><path d="M7.5 14 H16.5 L15 19 H9 Z" fill="#a8f08a" fill-opacity="0.8"/></svg>`;
    case 'mail':
      return `<svg ${s}><rect x="3" y="5" width="18" height="14" rx="1.5" fill="#d8c5a0" stroke="#1c140e" stroke-width="1.6"/><path d="M3 6 L12 13 L21 6" stroke="#423020" stroke-width="1.5"/></svg>`;
    case 'mail_unread':
      return `<svg ${s}><rect x="3" y="5" width="18" height="14" rx="1.5" fill="#ebd9b4" stroke="#1c140e" stroke-width="1.6"/><path d="M3 6 L12 13 L21 6" stroke="#423020" stroke-width="1.5"/><circle cx="12" cy="13" r="3" fill="#c93a3e" stroke="#1c1010" stroke-width="1"/></svg>`;
    case 'compass':
      return `<svg ${s}><circle cx="12" cy="12" r="9" fill="#181722" stroke="#d8b472" stroke-width="1.6"/><path d="M12 5 L14.5 12 L12 19 L9.5 12 Z" fill="#f3c666"/><circle cx="12" cy="12" r="1.6" fill="#121018"/></svg>`;
    case 'bird_pip':
      return `<svg ${s}><path d="M5 17 C5 10, 8 6, 12 6 C16 6, 19 10, 19 17 Z" fill="#201e2b" stroke="#e9dec6" stroke-width="1.4"/><path d="M4 16 L8 18 L12 15 L16 18 L20 16 C19 20, 15 21, 12 21 C9 21, 5 20, 4 16 Z" fill="#d9d5cc" stroke="#181520" stroke-width="1.3"/><circle cx="13" cy="11.5" r="3" fill="#fff7e2"/><circle cx="13.6" cy="11.5" r="1.4" fill="#14111a"/><path d="M7.5 10.5 L4.5 12 L7.5 13 Z" fill="#e5b864"/></svg>`;
    case 'bird_twins':
      return `<svg ${s}><circle cx="8.5" cy="13" r="5" fill="#23202e" stroke="#d8b97c" stroke-width="1.3"/><circle cx="15.5" cy="13" r="5" fill="#2d2738" stroke="#d8b97c" stroke-width="1.3"/><circle cx="8.5" cy="12" r="1.9" fill="#fff5d8"/><circle cx="15.5" cy="12" r="1.9" fill="#fff5d8"/><circle cx="8.8" cy="12" r="0.9" fill="#121018"/><circle cx="15.2" cy="12" r="0.9" fill="#121018"/></svg>`;
    case 'bird_wren':
      return `<svg ${s}><path d="M12 4 L19 19 L5 19 Z" fill="#8b7454" stroke="#140f16" stroke-width="1.5"/><circle cx="12" cy="10" r="4.5" fill="#1f1c29" stroke="#d9c6a2" stroke-width="1.2"/><circle cx="13.2" cy="9.5" r="1.8" fill="#fff5d6"/><circle cx="13.6" cy="9.5" r="0.8" fill="#121018"/><path d="M16 10 L19.5 11 L16 12 Z" fill="#e8ba64"/></svg>`;
    case 'bird_mother':
      return `<svg ${s}><path d="M12 4 C18 7, 20 14, 19 20 H5 C4 14, 6 7, 12 4 Z" fill="#6b4b3e" stroke="#140f16" stroke-width="1.5"/><circle cx="12" cy="9.5" r="4.8" fill="#231d28" stroke="#e4c694" stroke-width="1.3"/><circle cx="13.5" cy="9" r="2" fill="#fff4d2"/><circle cx="13.9" cy="9" r="0.9" fill="#121018"/><path d="M16.5 9.2 L20 10.2 L16.5 11.4 Z" fill="#eab75c"/></svg>`;
    case 'trinket':
    default:
      return `<svg ${s}><circle cx="12" cy="12" r="8.5" fill="#1e1b26" stroke="#d6b16a" stroke-width="1.8"/><path d="M12 6.5 L14 10.5 L18 12 L14 13.5 L12 17.5 L10 13.5 L6 12 L10 10.5 Z" fill="#f3cb74"/></svg>`;
  }
}

/** Deterministic unique antique brass/enamel medallion emblem for each of the 32 trinkets. */
export function trinketMedallionSvg(id: TrinketId, equipped: boolean, owned: boolean): string {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  const shape = Math.abs(h) % 6;
  const palettes = [
    ['#f2b958', '#964924'],
    ['#7bd8c6', '#2a5e5c'],
    ['#e87d88', '#752438'],
    ['#a9c4f8', '#334878'],
    ['#c6e685', '#44632c'],
    ['#e4c3f7', '#5a3672'],
  ];
  const [hi, lo] = palettes[Math.abs(h >>> 4) % palettes.length];
  const ringCol = equipped ? '#ffe394' : owned ? '#c6a063' : '#58504a';
  const fillHi = owned ? hi : '#5c5864';
  const fillLo = owned ? lo : '#26242c';

  let inner = '';
  if (shape === 0) {
    inner = `<path d="M18 7 L22 15 L18 29 L14 15 Z" fill="${fillHi}" stroke="#120d14" stroke-width="1.4"/>`;
  } else if (shape === 1) {
    inner = `<path d="M18 8 L21 15 L28 18 L21 21 L18 28 L15 21 L8 18 L15 15 Z" fill="${fillHi}" stroke="#120d14" stroke-width="1.4"/>`;
  } else if (shape === 2) {
    inner = `<circle cx="18" cy="18" r="7.5" fill="${fillLo}" stroke="${fillHi}" stroke-width="2"/><circle cx="18" cy="18" r="3" fill="#fff4cf"/>`;
  } else if (shape === 3) {
    inner = `<path d="M10 24 C11 14, 17 8, 26 9 C24 18, 19 24, 10 24 Z" fill="${fillHi}" stroke="#120d14" stroke-width="1.4"/><path d="M10 24 L24 11" stroke="#fff6d4" stroke-width="1.2"/>`;
  } else if (shape === 4) {
    inner = `<path d="M18 8 C23 11, 25 18, 18 27 C11 18, 13 11, 18 8 Z" fill="${fillHi}" stroke="#120d14" stroke-width="1.4"/><circle cx="18" cy="16" r="2.6" fill="${fillLo}"/>`;
  } else {
    inner = `<path d="M12 10 H24 L21 26 H15 Z" fill="${fillLo}" stroke="${fillHi}" stroke-width="1.6"/><path d="M15 14 L21 14 M18 11 V23" stroke="${fillHi}" stroke-width="1.6"/>`;
  }

  return `<svg width="36" height="36" viewBox="0 0 36 36" fill="none" style="flex-shrink:0;" aria-hidden="true">
    <circle cx="18" cy="18" r="16" fill="rgba(10,11,17,0.9)" stroke="${ringCol}" stroke-width="2"/>
    <circle cx="18" cy="18" r="12.5" fill="rgba(26,24,34,0.75)" stroke="${ringCol}" stroke-opacity="0.35" stroke-width="1"/>
    ${inner}
  </svg>`;
}

export type PromptAction =
  | 'confirm'
  | 'back'
  | 'nav'
  | 'tab'
  | 'upgrade'
  | 'fast_travel'
  | 'map_pan'
  | 'map_zoom'
  | 'map_center'
  | 'map_fit'
  | 'adjust';

export function glyphHtml(
  action: PromptAction,
  device: InputDevice,
  style: GamepadStyle,
): string {
  if (device === 'GAMEPAD') {
    const isPS = style === 'PLAYSTATION';
    const isNin = style === 'NINTENDO';
    switch (action) {
      case 'confirm':
        return `<span class="kd-glyph-pad btn-a">${isPS ? '✕' : isNin ? 'B' : 'A'}</span>`;
      case 'back':
        return `<span class="kd-glyph-pad btn-b">${isPS ? '○' : isNin ? 'A' : 'B'}</span>`;
      case 'upgrade':
      case 'map_center':
        return `<span class="kd-glyph-pad btn-x">${isPS ? '□' : isNin ? 'Y' : 'X'}</span>`;
      case 'fast_travel':
      case 'map_fit':
        return `<span class="kd-glyph-pad btn-y">${isPS ? '△' : isNin ? 'X' : 'Y'}</span>`;
      case 'tab':
        return `<span class="kd-glyph-pad shoulder">${isPS ? 'L1' : isNin ? 'L' : 'LB'}</span><span class="kd-glyph-pad shoulder">${isPS ? 'R1' : isNin ? 'R' : 'RB'}</span>`;
      case 'map_zoom':
        return `<span class="kd-glyph-pad trigger">${isPS ? 'L2' : isNin ? 'ZL' : 'LT'}</span><span class="kd-glyph-pad trigger">${isPS ? 'R2' : isNin ? 'ZR' : 'RT'}</span>`;
      case 'map_pan':
        return `<span class="kd-glyph-pad">L</span><span class="kd-glyph-pad">R</span>`;
      case 'adjust':
        return `<span class="kd-glyph-pad">◀</span><span class="kd-glyph-pad">▶</span>`;
      case 'nav':
      default:
        return `<span class="kd-glyph-pad">✚</span>`;
    }
  }

  // Keyboard glyphs
  switch (action) {
    case 'confirm':
      return `<span class="kd-kbd">Enter</span>`;
    case 'back':
      return `<span class="kd-kbd">Esc</span>`;
    case 'upgrade':
      return `<span class="kd-kbd">X</span>`;
    case 'fast_travel':
    case 'map_fit':
      return `<span class="kd-kbd">F</span>`;
    case 'map_center':
      return `<span class="kd-kbd">X</span>`;
    case 'tab':
      return `<span class="kd-kbd">Q</span><span class="kd-kbd">E</span>`;
    case 'map_zoom':
      return `<span class="kd-kbd">−</span><span class="kd-kbd">+</span>`;
    case 'map_pan':
      return `<span class="kd-kbd">WASD</span>`;
    case 'adjust':
      return `<span class="kd-kbd">←</span><span class="kd-kbd">→</span>`;
    case 'nav':
    default:
      return `<span class="kd-kbd">↑↓←→</span>`;
  }
}

export function renderPromptBar(
  items: ReadonlyArray<readonly [PromptAction, string]>,
  device: InputDevice,
  style: GamepadStyle,
): HTMLDivElement {
  const bar = document.createElement('div');
  bar.className = 'kd-prompt-bar';
  bar.innerHTML = items
    .map(
      ([act, label]) =>
        `<span class="kd-prompt-item">${glyphHtml(act, device, style)} <span>${label}</span></span>`,
    )
    .join('');
  return bar;
}
