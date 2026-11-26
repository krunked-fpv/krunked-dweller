/**
 * Krunked Dweller — Unified Keyboard, Mouse & Gamepad Input Manager
 *
 * Features edge-latched Pressed/Released detection decoupled from display FPS
 * so zero button presses are dropped between 60 Hz sim ticks, runtime rebindable
 * KeyBindings, optional mouse aim angle, and synthetic input injection.
 */

import {
  createEmptyInputFrame,
  DEFAULT_KEY_BINDINGS,
  type InputFrame,
  type KeyBindings,
} from '../contracts/index.ts';

export type BindableAction = keyof KeyBindings;

export interface UiShortcutEdges {
  pausePressed: boolean;
  mapPressed: boolean;
  debugTogglePressed: boolean;
}

export class InputManager {
  private bindings: KeyBindings;
  private readonly heldCodes = new Set<string>();
  private readonly pressedCodes = new Set<string>();
  private readonly releasedCodes = new Set<string>();

  private mouseScreenX = 0;
  private mouseScreenY = 0;
  private mouseMovedRecently = 0;
  private mouseLeftHeld = false;
  private mouseLeftPressed = false;
  private mouseRightHeld = false;
  private mouseRightPressed = false;
  private mouseRightReleased = false;

  // Gamepad previous-frame button states for edge detection
  private readonly prevPadButtons: boolean[] = new Array(18).fill(false);

  // Synthetic override queue (for automation / debug bridge)
  private syntheticOverride: Partial<InputFrame> | null = null;

  // Keybind rebind listener
  private rebindCallback: ((code: string) => void) | null = null;

  // First-gesture audio unlock callback
  private onFirstGesture: (() => void) | null = null;
  private gestureFired = false;

  private canvasEl: HTMLCanvasElement | null = null;
  private attached = false;

  constructor(bindings: KeyBindings = DEFAULT_KEY_BINDINGS) {
    this.bindings = this.cloneBindings(bindings);
  }

  private cloneBindings(src: KeyBindings): KeyBindings {
    return {
      left: [...src.left],
      right: [...src.right],
      up: [...src.up],
      down: [...src.down],
      jump: [...src.jump],
      attack: [...src.attack],
      slide: [...src.slide],
      slingshot: [...src.slingshot],
      special: [...src.special],
      heal: [...src.heal],
      interact: [...src.interact],
      map: [...src.map],
      pause: [...src.pause],
    };
  }

  public getBindings(): KeyBindings {
    return this.cloneBindings(this.bindings);
  }

  public setBindings(bindings: KeyBindings): void {
    this.bindings = this.cloneBindings(bindings);
  }

  public startKeyCapture(callback: (code: string) => void): void {
    this.rebindCallback = callback;
  }

  public cancelKeyCapture(): void {
    this.rebindCallback = null;
  }

  public setFirstGestureHandler(handler: () => void): void {
    this.onFirstGesture = handler;
  }

  public injectSyntheticInput(input: Partial<InputFrame> | null): void {
    this.syntheticOverride = input ? { ...input } : null;
  }

  public attach(canvas: HTMLCanvasElement | null): void {
    if (this.attached || typeof window === 'undefined') return;
    this.attached = true;
    this.canvasEl = canvas;

    window.addEventListener('keydown', this.handleKeyDown, { passive: false });
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('blur', this.handleBlur);
    window.addEventListener('mousemove', this.handleMouseMove);
    window.addEventListener('mousedown', this.handleMouseDown);
    window.addEventListener('mouseup', this.handleMouseUp);
    window.addEventListener('contextmenu', this.handleContextMenu);
  }

  public dispose(): void {
    if (!this.attached || typeof window === 'undefined') return;
    this.attached = false;
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('blur', this.handleBlur);
    window.removeEventListener('mousemove', this.handleMouseMove);
    window.removeEventListener('mousedown', this.handleMouseDown);
    window.removeEventListener('mouseup', this.handleMouseUp);
    window.removeEventListener('contextmenu', this.handleContextMenu);
  }

  private fireGesture(): void {
    if (!this.gestureFired && this.onFirstGesture) {
      this.gestureFired = true;
      this.onFirstGesture();
    }
  }

  private isCodeBoundToGame(code: string): boolean {
    if (code === 'F9') return true;
    const keys = Object.keys(this.bindings) as BindableAction[];
    for (let i = 0; i < keys.length; i++) {
      if (this.bindings[keys[i]].includes(code)) return true;
    }
    return false;
  }

  private readonly handleKeyDown = (e: KeyboardEvent): void => {
    this.fireGesture();
    if (this.rebindCallback) {
      e.preventDefault();
      e.stopPropagation();
      const cb = this.rebindCallback;
      this.rebindCallback = null;
      if (e.code !== 'Escape') {
        cb(e.code);
      }
      return;
    }

    // Do not hijack typing into inputs or selects
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') {
      return;
    }

    if (this.isCodeBoundToGame(e.code)) {
      e.preventDefault();
    }

    if (!this.heldCodes.has(e.code)) {
      this.pressedCodes.add(e.code);
    }
    this.heldCodes.add(e.code);
  };

  private readonly handleKeyUp = (e: KeyboardEvent): void => {
    if (this.heldCodes.has(e.code)) {
      this.heldCodes.delete(e.code);
      this.releasedCodes.add(e.code);
    }
  };

  private readonly handleBlur = (): void => {
    this.heldCodes.clear();
    this.pressedCodes.clear();
    this.releasedCodes.clear();
    this.mouseLeftHeld = false;
    this.mouseRightHeld = false;
  };

  private readonly handleMouseMove = (e: MouseEvent): void => {
    if (!this.canvasEl) return;
    const rect = this.canvasEl.getBoundingClientRect();
    this.mouseScreenX = e.clientX - rect.left;
    this.mouseScreenY = e.clientY - rect.top;
    this.mouseMovedRecently = 180;
  };

  private readonly handleMouseDown = (e: MouseEvent): void => {
    this.fireGesture();
    // Only capture gameplay mouse attacks when clicking directly on canvas
    if (e.target !== this.canvasEl) return;
    if (e.button === 0) {
      if (!this.mouseLeftHeld) this.mouseLeftPressed = true;
      this.mouseLeftHeld = true;
    } else if (e.button === 2) {
      if (!this.mouseRightHeld) this.mouseRightPressed = true;
      this.mouseRightHeld = true;
    }
  };

  private readonly handleMouseUp = (e: MouseEvent): void => {
    if (e.button === 0) {
      this.mouseLeftHeld = false;
    } else if (e.button === 2) {
      if (this.mouseRightHeld) this.mouseRightReleased = true;
      this.mouseRightHeld = false;
    }
  };

  private readonly handleContextMenu = (e: MouseEvent): void => {
    if (e.target === this.canvasEl) {
      e.preventDefault();
    }
  };

  private isActionHeld(action: BindableAction): boolean {
    const codes = this.bindings[action];
    for (let i = 0; i < codes.length; i++) {
      if (this.heldCodes.has(codes[i])) return true;
    }
    return false;
  }

  private isActionPressed(action: BindableAction): boolean {
    const codes = this.bindings[action];
    for (let i = 0; i < codes.length; i++) {
      if (this.pressedCodes.has(codes[i])) return true;
    }
    return false;
  }

  private isActionReleased(action: BindableAction): boolean {
    const codes = this.bindings[action];
    for (let i = 0; i < codes.length; i++) {
      if (this.releasedCodes.has(codes[i])) return true;
    }
    return false;
  }

  private pollGamepad(): {
    moveX: number;
    moveY: number;
    aimAngle?: number;
    jumpHeld: boolean;
    jumpPressed: boolean;
    jumpReleased: boolean;
    attackHeld: boolean;
    attackPressed: boolean;
    slidePressed: boolean;
    slingshotHeld: boolean;
    slingshotPressed: boolean;
    slingshotReleased: boolean;
    specialPressed: boolean;
    healHeld: boolean;
    healPressed: boolean;
    healReleased: boolean;
    interactPressed: boolean;
    pausePressed: boolean;
    mapPressed: boolean;
  } {
    const empty = {
      moveX: 0,
      moveY: 0,
      aimAngle: undefined as number | undefined,
      jumpHeld: false,
      jumpPressed: false,
      jumpReleased: false,
      attackHeld: false,
      attackPressed: false,
      slidePressed: false,
      slingshotHeld: false,
      slingshotPressed: false,
      slingshotReleased: false,
      specialPressed: false,
      healHeld: false,
      healPressed: false,
      healReleased: false,
      interactPressed: false,
      pausePressed: false,
      mapPressed: false,
    };

    if (typeof navigator === 'undefined' || typeof navigator.getGamepads !== 'function') {
      return empty;
    }

    const pads = navigator.getGamepads();
    let pad: Gamepad | null = null;
    for (let i = 0; i < pads.length; i++) {
      if (pads[i] && pads[i]!.connected) {
        pad = pads[i];
        break;
      }
    }
    if (!pad) return empty;

    const btn = (idx: number): boolean => Boolean(pad!.buttons[idx]?.pressed);
    const pressed = (idx: number): boolean => btn(idx) && !this.prevPadButtons[idx];
    const released = (idx: number): boolean => !btn(idx) && this.prevPadButtons[idx];

    const axX = pad.axes[0] ?? 0;
    const axY = pad.axes[1] ?? 0;
    let mx = 0;
    let my = 0;
    if (axX < -0.3 || btn(14)) mx -= 1;
    if (axX > 0.3 || btn(15)) mx += 1;
    if (axY < -0.35 || btn(12)) my -= 1;
    if (axY > 0.35 || btn(13)) my += 1;

    const rx = pad.axes[2] ?? 0;
    const ry = pad.axes[3] ?? 0;
    if (rx * rx + ry * ry > 0.25) {
      empty.aimAngle = Math.atan2(ry, rx);
    }

    empty.moveX = mx;
    empty.moveY = my;
    empty.jumpHeld = btn(0);
    empty.jumpPressed = pressed(0);
    empty.jumpReleased = released(0);
    empty.attackHeld = btn(2);
    empty.attackPressed = pressed(2);
    empty.slidePressed = pressed(1) || pressed(5);
    empty.slingshotHeld = btn(4) || btn(6);
    empty.slingshotPressed = pressed(4) || pressed(6);
    empty.slingshotReleased = released(4) || released(6);
    empty.specialPressed = pressed(3);
    empty.healHeld = btn(7);
    empty.healPressed = pressed(7);
    empty.healReleased = released(7);
    empty.interactPressed = pressed(12) || pressed(0);
    empty.pausePressed = pressed(9);
    empty.mapPressed = pressed(8);

    for (let i = 0; i < Math.min(this.prevPadButtons.length, pad.buttons.length); i++) {
      this.prevPadButtons[i] = btn(i);
    }

    return empty;
  }

  /**
   * Consumes one simulation tick's worth of gameplay input AND UI shortcut edges.
   */
  public consumeTick(
    playerScreenX?: number,
    playerScreenY?: number,
  ): { frame: InputFrame; ui: UiShortcutEdges } {
    const pad = this.pollGamepad();
    const frame = createEmptyInputFrame();

    let mx = 0;
    if (this.isActionHeld('left')) mx -= 1;
    if (this.isActionHeld('right')) mx += 1;
    if (mx === 0) mx = pad.moveX;

    let my = 0;
    if (this.isActionHeld('up')) my -= 1;
    if (this.isActionHeld('down')) my += 1;
    if (my === 0) my = pad.moveY;

    frame.moveX = Math.max(-1, Math.min(1, mx));
    frame.moveY = Math.max(-1, Math.min(1, my));

    frame.jumpHeld = this.isActionHeld('jump') || pad.jumpHeld;
    frame.jumpPressed = this.isActionPressed('jump') || pad.jumpPressed;
    frame.jumpReleased = this.isActionReleased('jump') || pad.jumpReleased;

    frame.attackHeld = this.isActionHeld('attack') || this.mouseLeftHeld || pad.attackHeld;
    frame.attackPressed = this.isActionPressed('attack') || this.mouseLeftPressed || pad.attackPressed;

    frame.slidePressed = this.isActionPressed('slide') || pad.slidePressed;

    frame.slingshotHeld = this.isActionHeld('slingshot') || this.mouseRightHeld || pad.slingshotHeld;
    frame.slingshotPressed = this.isActionPressed('slingshot') || this.mouseRightPressed || pad.slingshotPressed;
    frame.slingshotReleased = this.isActionReleased('slingshot') || this.mouseRightReleased || pad.slingshotReleased;

    frame.specialPressed = this.isActionPressed('special') || pad.specialPressed;

    frame.healHeld = this.isActionHeld('heal') || pad.healHeld;
    frame.healPressed = this.isActionPressed('heal') || pad.healPressed;
    frame.healReleased = this.isActionReleased('heal') || pad.healReleased;

    frame.interactPressed = this.isActionPressed('interact') || pad.interactPressed;

    if (pad.aimAngle !== undefined) {
      frame.aimAngle = pad.aimAngle;
    } else if (
      this.mouseMovedRecently > 0 &&
      playerScreenX !== undefined &&
      playerScreenY !== undefined &&
      (frame.slingshotHeld || frame.slingshotReleased)
    ) {
      frame.aimAngle = Math.atan2(
        this.mouseScreenY - playerScreenY,
        this.mouseScreenX - playerScreenX,
      );
    }

    if (this.mouseMovedRecently > 0) {
      this.mouseMovedRecently--;
    }

    const ui: UiShortcutEdges = {
      pausePressed: this.isActionPressed('pause') || pad.pausePressed,
      mapPressed: this.isActionPressed('map') || pad.mapPressed,
      debugTogglePressed: this.pressedCodes.has('F9'),
    };

    // Clear per-tick edge latches
    this.pressedCodes.clear();
    this.releasedCodes.clear();
    this.mouseLeftPressed = false;
    this.mouseRightPressed = false;
    this.mouseRightReleased = false;

    if (this.syntheticOverride) {
      Object.assign(frame, this.syntheticOverride);
    }

    return { frame, ui };
  }

  /** Consumes only UI edges (used when paused / on title screen). */
  public consumeUiOnly(): UiShortcutEdges {
    const pad = this.pollGamepad();
    const ui: UiShortcutEdges = {
      pausePressed: this.isActionPressed('pause') || pad.pausePressed,
      mapPressed: this.isActionPressed('map') || pad.mapPressed,
      debugTogglePressed: this.pressedCodes.has('F9'),
    };
    this.pressedCodes.clear();
    this.releasedCodes.clear();
    this.mouseLeftPressed = false;
    this.mouseRightPressed = false;
    this.mouseRightReleased = false;
    return ui;
  }
}

export function formatKeyCode(code: string): string {
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  switch (code) {
    case 'ArrowLeft':
      return '←';
    case 'ArrowRight':
      return '→';
    case 'ArrowUp':
      return '↑';
    case 'ArrowDown':
      return '↓';
    case 'ShiftLeft':
    case 'ShiftRight':
      return 'Shift';
    case 'Space':
      return 'Space';
    case 'Escape':
      return 'Esc';
    default:
      return code;
  }
}
