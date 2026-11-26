/**
 * Krunked Dweller — Universal 2D Spatial Menu & Gamepad Focus Manager
 *
 * Powers native console-style controller & keyboard navigation across every
 * menu, options tab, Save Tent sanctuary, Kingdom Map sidebar, Boss Rush,
 * Time Trials, Game Over, and Victory screen:
 * - True 2D geometric directional focus movement (D-Pad / Left Stick / Arrows / WASD)
 * - Persistent focus memory across DOM re-renders via `[data-focus-id]`
 * - Smooth slider adjustment (`<input type="range">`) with Left / Right
 * - Automatic scroll-into-view for tall lists and grids
 * - Seamless mouse hover synchronization without competing focus rings
 */

import type { UiNavState } from '../input/InputManager.ts';

export interface FocusAudioHooks {
  onMove?: () => void;
  onConfirm?: () => void;
  onCancel?: () => void;
}

const FOCUSABLE_SELECTOR =
  'button:not(:disabled), input[type="range"]:not(:disabled), [data-nav-item="true"]';

function isElementVisible(el: HTMLElement): boolean {
  if (el.offsetParent === null && getComputedStyle(el).position !== 'fixed') {
    return false;
  }
  const rect = el.getBoundingClientRect();
  return rect.width > 1 && rect.height > 1;
}

export class MenuFocusManager {
  private container: HTMLElement | null = null;
  private focusedEl: HTMLElement | null = null;
  private lastFocusId: string | null = null;
  private readonly audio: FocusAudioHooks;

  constructor(audioHooks: FocusAudioHooks = {}) {
    this.audio = audioHooks;
  }

  public setContainer(container: HTMLElement | null, preferredFocusId?: string): void {
    if (this.container !== container) {
      this.clearFocusClass();
      this.container = container;
      this.focusedEl = null;
      if (preferredFocusId) {
        this.lastFocusId = preferredFocusId;
      }
    }
    this.syncFocus(preferredFocusId);
  }

  public clear(): void {
    this.clearFocusClass();
    this.container = null;
    this.focusedEl = null;
  }

  public getFocusedElement(): HTMLElement | null {
    if (this.focusedEl && this.container && this.container.contains(this.focusedEl)) {
      return this.focusedEl;
    }
    return null;
  }

  public getFocusedId(): string | null {
    return this.getFocusedElement()?.dataset.focusId ?? this.lastFocusId;
  }

  /** Re-binds mouseover sync and restores focus after a menu DOM re-render. */
  public syncFocus(preferredFocusId?: string): void {
    if (!this.container) return;
    const items = this.getFocusableItems();
    if (items.length === 0) {
      this.focusedEl = null;
      return;
    }

    // Bind pointer hover listeners once per element so mouse & gamepad share one cursor
    for (let i = 0; i < items.length; i++) {
      const el = items[i];
      if (!el.dataset.kdHoverBound) {
        el.dataset.kdHoverBound = '1';
        el.addEventListener('pointerenter', () => {
          this.setFocus(el, false);
        });
      }
    }

    // Already valid focused element?
    if (this.focusedEl && this.container.contains(this.focusedEl) && isElementVisible(this.focusedEl)) {
      this.focusedEl.classList.add('kd-focused');
      return;
    }

    // Restore by stable focus id if present
    const targetId = preferredFocusId ?? this.lastFocusId;
    if (targetId) {
      const match = items.find((el) => el.dataset.focusId === targetId);
      if (match) {
        this.setFocus(match, false);
        return;
      }
    }

    // Otherwise focus explicit default item or first item
    const def = items.find((el) => el.dataset.focusDefault === 'true') ?? items[0];
    this.setFocus(def, false);
  }

  public setFocusById(id: string): boolean {
    if (!this.container) return false;
    const items = this.getFocusableItems();
    const match = items.find((el) => el.dataset.focusId === id);
    if (!match) return false;
    this.setFocus(match, true);
    return true;
  }

  public setFocus(el: HTMLElement, scroll = true): void {
    if (this.focusedEl === el) {
      el.classList.add('kd-focused');
      return;
    }
    this.clearFocusClass();
    this.focusedEl = el;
    this.lastFocusId = el.dataset.focusId ?? null;
    el.classList.add('kd-focused');
    if (scroll) {
      try {
        el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      } catch {
        // Ignore in headless environments
      }
    }
  }

  /**
   * Processes one frame of `UiNavState` for directional focus, slider stepping,
   * confirm activation, and scroll via Right Stick.
   */
  public handleNav(nav: UiNavState): { confirmed: boolean; moved: boolean; adjustedSlider: boolean } {
    let moved = false;
    let confirmed = false;
    let adjustedSlider = false;

    if (!this.container) {
      return { confirmed, moved, adjustedSlider };
    }
    this.syncFocus();

    const cur = this.getFocusedElement();

    // Right-stick vertical scrolling for overflow containers
    if (Math.abs(nav.panY) > 0.25) {
      const scroller = this.findScrollableBody();
      if (scroller) {
        scroller.scrollTop += nav.panY * 14;
      }
    }

    // If currently focused on a range slider, Left/Right adjusts value cleanly!
    if (cur instanceof HTMLInputElement && cur.type === 'range') {
      if (nav.left || nav.right) {
        const min = Number(cur.min || '0');
        const max = Number(cur.max || '1');
        const step = Number(cur.step || '0.05');
        const curVal = Number(cur.value || '0');
        const delta = nav.right ? step : -step;
        const nextVal = Math.max(min, Math.min(max, Math.round((curVal + delta) * 10000) / 10000));
        if (nextVal !== curVal) {
          cur.value = String(nextVal);
          cur.dispatchEvent(new Event('input', { bubbles: true }));
          cur.dispatchEvent(new Event('change', { bubbles: true }));
          adjustedSlider = true;
          this.audio.onMove?.();
        }
        return { confirmed, moved, adjustedSlider };
      }
    }

    if (nav.up) {
      moved = this.moveDirection('up');
    } else if (nav.down) {
      moved = this.moveDirection('down');
    } else if (nav.left) {
      moved = this.moveDirection('left');
    } else if (nav.right) {
      moved = this.moveDirection('right');
    }

    if (moved) {
      this.audio.onMove?.();
    }

    if (nav.confirm) {
      const active = this.getFocusedElement();
      if (active) {
        if (active instanceof HTMLInputElement && active.type === 'range') {
          // Pressing A on a slider nudges it forward gently
          const min = Number(active.min || '0');
          const max = Number(active.max || '1');
          const step = Number(active.step || '0.05');
          const curVal = Number(active.value || '0');
          const next = curVal + step > max ? min : Math.round((curVal + step) * 10000) / 10000;
          active.value = String(next);
          active.dispatchEvent(new Event('input', { bubbles: true }));
        } else {
          active.click();
        }
        confirmed = true;
        this.audio.onConfirm?.();
      }
    }

    return { confirmed, moved, adjustedSlider };
  }

  public moveDirection(dir: 'up' | 'down' | 'left' | 'right'): boolean {
    const items = this.getFocusableItems();
    if (items.length <= 1) return false;

    const cur = this.getFocusedElement();
    if (!cur) {
      this.setFocus(items[0], true);
      return true;
    }

    const curRect = cur.getBoundingClientRect();
    const cx = curRect.left + curRect.width * 0.5;
    const cy = curRect.top + curRect.height * 0.5;

    let best: HTMLElement | null = null;
    let bestScore = Infinity;

    for (let i = 0; i < items.length; i++) {
      const cand = items[i];
      if (cand === cur) continue;
      const r = cand.getBoundingClientRect();
      const tx = r.left + r.width * 0.5;
      const ty = r.top + r.height * 0.5;
      const dx = tx - cx;
      const dy = ty - cy;

      let primary = 0;
      let perp = 0;
      let overlaps = false;

      if (dir === 'up') {
        if (dy >= -4) continue;
        primary = -dy;
        perp = Math.abs(dx);
        overlaps = r.right >= curRect.left && r.left <= curRect.right;
      } else if (dir === 'down') {
        if (dy <= 4) continue;
        primary = dy;
        perp = Math.abs(dx);
        overlaps = r.right >= curRect.left && r.left <= curRect.right;
      } else if (dir === 'left') {
        if (dx >= -4) continue;
        primary = -dx;
        perp = Math.abs(dy);
        overlaps = r.bottom >= curRect.top && r.top <= curRect.bottom;
      } else {
        if (dx <= 4) continue;
        primary = dx;
        perp = Math.abs(dy);
        overlaps = r.bottom >= curRect.top && r.top <= curRect.bottom;
      }

      // Strongly prefer elements in the same row/column cone
      const perpWeight = overlaps ? 0.55 : 2.35;
      const score = primary + perp * perpWeight;
      if (score < bestScore) {
        bestScore = score;
        best = cand;
      }
    }

    // Wrap smoothly along DOM order for up/down when reaching top/bottom edge
    if (!best) {
      const idx = items.indexOf(cur);
      if (dir === 'down' || dir === 'right') {
        best = items[(idx + 1) % items.length];
      } else {
        best = items[(idx - 1 + items.length) % items.length];
      }
    }

    if (best && best !== cur) {
      this.setFocus(best, true);
      return true;
    }
    return false;
  }

  private getFocusableItems(): HTMLElement[] {
    if (!this.container) return [];
    const nodes = this.container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR);
    const out: HTMLElement[] = [];
    for (let i = 0; i < nodes.length; i++) {
      const el = nodes[i];
      if (el.dataset.navSkip === 'true') continue;
      if (isElementVisible(el)) {
        out.push(el);
      }
    }
    return out;
  }

  private findScrollableBody(): HTMLElement | null {
    if (!this.container) return null;
    const explicit = this.container.querySelector<HTMLElement>('[data-nav-scroll="true"]');
    if (explicit) return explicit;
    const all = this.container.querySelectorAll<HTMLElement>('div');
    for (let i = 0; i < all.length; i++) {
      const el = all[i];
      if (el.scrollHeight > el.clientHeight + 20) {
        const ov = getComputedStyle(el).overflowY;
        if (ov === 'auto' || ov === 'scroll') return el;
      }
    }
    return null;
  }

  private clearFocusClass(): void {
    if (this.focusedEl) {
      this.focusedEl.classList.remove('kd-focused');
    }
  }
}
