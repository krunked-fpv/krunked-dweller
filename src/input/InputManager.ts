/**
 * Krunked Dweller — Unified Keyboard, Mouse & Gamepad Input Manager
 *
 * Features:
 * - Edge-latched Pressed/Released detection decoupled from display FPS so zero
 *   inputs are dropped between 60 Hz simulation ticks.
 * - Full Gamepad API support for BOTH gameplay AND console-grade menu navigation
 *   (D-Pad + Left Stick with initial delay & auto-repeat, A/B/X/Y, LB/RB tabs,
 *   LT/RT zoom/scroll, Right Stick free pan/scroll, Start/View).
 * - Automatic active device detection ('KEYBOARD' | 'GAMEPAD') and controller
 *   glyph style detection ('XBOX' | 'PLAYSTATION' | 'NINTENDO').
 * - Runtime rebindable KeyBindings, optional mouse aim angle, and synthetic
 *   gameplay + UI nav injection for deterministic testing.
 */

import {
  createEmptyInputFrame,
  DEFAULT_KEY_BINDINGS,
  type InputFrame,
  type KeyBindings,
} from '../contracts/index.ts';

export type BindableAction = keyof KeyBindings;
export type InputDevice = 'KEYBOARD' | 'GAMEPAD';
export type GamepadStyle = 'XBOX' | 'PLAYSTATION' | 'NINTENDO';

export interface UiShortcutEdges {
  pausePressed: boolean;
  mapPressed: boolean;
  debugTogglePressed: boolean;
}

export interface UiNavState extends UiShortcutEdges {
  up: boolean;
  down: boolean;
  left: boolean;
  right: boolean;
  confirm: boolean;
  cancel: boolean;
  secondaryX: boolean;
  secondaryY: boolean;
  tabPrev: boolean;
  tabNext: boolean;
  zoomIn: number; // 0..1 continuous (RT / '+' / '=')
  zoomOut: number; // 0..1 continuous (LT / '-')
  panX: number; // -1..1 continuous right stick
  panY: number; // -1..1 continuous right stick
  activeDevice: InputDevice;
  gamepadStyle: GamepadStyle;
  gamepadConnected: boolean;
}

type NavDir = 'up' | 'down' | 'left' | 'right';

const NAV_INITIAL_DELAY_MS = 320;
const NAV_REPEAT_MS = 95;
const STICK_DEADZONE = 0.44;
const PAN_DEADZONE = 0.22;

function detectGamepadStyle(id: string): GamepadStyle {
  const lower = id.toLowerCase();
  if (
    lower.includes('dualsense') ||
    lower.includes('dualshock') ||
    lower.includes('playstation') ||
    lower.includes('054c') ||
    lower.includes('wireless controller')
  ) {
    return 'PLAYSTATION';
  }
  if (
    lower.includes('nintendo') ||
    lower.includes('switch') ||
    lower.includes('joy-con') ||
    lower.includes('pro controller') ||
    lower.includes('057e')
  ) {
    return 'NINTENDO';
  }
  return 'XBOX';
}

function nowMs(): number {
  return typeof performance !== 'undefined' ? performance.now() : Date.now();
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

  // Gamepad state & edge detection
  private readonly prevPadButtons: boolean[] = new Array(20).fill(false);
  private prevStickUp = false;
  private activeDevice: InputDevice = 'KEYBOARD';
  private gamepadStyle: GamepadStyle = 'XBOX';
  private gamepadConnected = false;

  // Console-style directional auto-repeat timers for menus
  private readonly navHeld: Record<NavDir, boolean> = {
    up: false,
    down: false,
    left: false,
    right: false,
  };
  private readonly navNextRepeatMs: Record<NavDir, number> = {
    up: 0,
    down: 0,
    left: 0,
    right: 0,
  };

  // Synthetic override queues (for automation / debug bridge)
  private syntheticOverride: Partial<InputFrame> | null = null;
  private syntheticUiNavQueue: Array<Partial<UiNavState>> = [];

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

  public getActiveDevice(): InputDevice {
    return this.activeDevice;
  }

  public getGamepadStyle(): GamepadStyle {
    return this.gamepadStyle;
  }

  public isGamepadConnected(): boolean {
    return this.gamepadConnected;
  }

  public isCapturingKey(): boolean {
    return this.rebindCallback !== null;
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

  public pushSyntheticUiNav(nav: Partial<UiNavState>): void {
    if (nav.activeDevice) {
      this.activeDevice = nav.activeDevice;
    }
    if (nav.gamepadStyle) {
      this.gamepadStyle = nav.gamepadStyle;
    }
    if (typeof nav.gamepadConnected === 'boolean') {
      this.gamepadConnected = nav.gamepadConnected;
    }
    this.syntheticUiNavQueue.push({ ...nav });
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
    window.addEventListener('gamepadconnected', this.handleGamepadConnected);
    window.addEventListener('gamepaddisconnected', this.handleGamepadDisconnected);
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
    window.removeEventListener('gamepadconnected', this.handleGamepadConnected);
    window.removeEventListener('gamepaddisconnected', this.handleGamepadDisconnected);
  }

  private fireGesture(): void {
    if (!this.gestureFired && this.onFirstGesture) {
      this.gestureFired = true;
      this.onFirstGesture();
    }
  }

  private readonly handleGamepadConnected = (e: GamepadEvent): void => {
    this.gamepadConnected = true;
    this.gamepadStyle = detectGamepadStyle(e.gamepad.id);
    this.activeDevice = 'GAMEPAD';
  };

  private readonly handleGamepadDisconnected = (): void => {
    this.gamepadConnected = this.findConnectedGamepad() !== null;
    if (!this.gamepadConnected) {
      this.activeDevice = 'KEYBOARD';
    }
  };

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
    this.activeDevice = 'KEYBOARD';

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

    // Do not hijack typing into text inputs or selects (still allow range sliders via MenuFocusManager)
    const el = e.target as HTMLInputElement | null;
    const tag = el?.tagName;
    if (
      tag === 'TEXTAREA' ||
      tag === 'SELECT' ||
      (tag === 'INPUT' && el?.type !== 'range' && el?.type !== 'file')
    ) {
      return;
    }

    if (
      this.isCodeBoundToGame(e.code) ||
      e.code === 'ArrowUp' ||
      e.code === 'ArrowDown' ||
      e.code === 'ArrowLeft' ||
      e.code === 'ArrowRight' ||
      e.code === 'Space' ||
      e.code === 'Tab'
    ) {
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
    this.navHeld.up = false;
    this.navHeld.down = false;
    this.navHeld.left = false;
    this.navHeld.right = false;
  };

  private readonly handleMouseMove = (e: MouseEvent): void => {
    if (Math.abs(e.movementX) > 2 || Math.abs(e.movementY) > 2) {
      this.activeDevice = 'KEYBOARD';
    }
    if (!this.canvasEl) return;
    const rect = this.canvasEl.getBoundingClientRect();
    this.mouseScreenX = e.clientX - rect.left;
    this.mouseScreenY = e.clientY - rect.top;
    this.mouseMovedRecently = 180;
  };

  private readonly handleMouseDown = (e: MouseEvent): void => {
    this.fireGesture();
    this.activeDevice = 'KEYBOARD';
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

  private findConnectedGamepad(): Gamepad | null {
    if (typeof navigator === 'undefined' || typeof navigator.getGamepads !== 'function') {
      return null;
    }
    const pads = navigator.getGamepads();
    for (let i = 0; i < pads.length; i++) {
      const p = pads[i];
      if (p && p.connected) {
        return p;
      }
    }
    return null;
  }

  private pollGamepad(): {
    moveX: number;
    moveY: number;
    rawAxX: number;
    rawAxY: number;
    panX: number;
    panY: number;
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
    // Menu-oriented button edges
    dpadUpHeld: boolean;
    dpadDownHeld: boolean;
    dpadLeftHeld: boolean;
    dpadRightHeld: boolean;
    confirmPressed: boolean;
    cancelPressed: boolean;
    xPressed: boolean;
    yPressed: boolean;
    lbPressed: boolean;
    rbPressed: boolean;
    ltValue: number;
    rtValue: number;
  } {
    const empty = {
      moveX: 0,
      moveY: 0,
      rawAxX: 0,
      rawAxY: 0,
      panX: 0,
      panY: 0,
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
      dpadUpHeld: false,
      dpadDownHeld: false,
      dpadLeftHeld: false,
      dpadRightHeld: false,
      confirmPressed: false,
      cancelPressed: false,
      xPressed: false,
      yPressed: false,
      lbPressed: false,
      rbPressed: false,
      ltValue: 0,
      rtValue: 0,
    };

    const pad = this.findConnectedGamepad();
    this.gamepadConnected = pad !== null;
    if (!pad) {
      this.prevStickUp = false;
      return empty;
    }

    this.gamepadStyle = detectGamepadStyle(pad.id);

    const btn = (idx: number): boolean => {
      const b = pad.buttons[idx];
      return Boolean(b && (b.pressed || b.value > 0.55));
    };
    const val = (idx: number): number => {
      const b = pad.buttons[idx];
      if (!b) return 0;
      return typeof b.value === 'number' ? b.value : b.pressed ? 1 : 0;
    };
    const pressed = (idx: number): boolean => btn(idx) && !this.prevPadButtons[idx];
    const released = (idx: number): boolean => !btn(idx) && this.prevPadButtons[idx];

    const axX = pad.axes[0] ?? 0;
    const axY = pad.axes[1] ?? 0;
    const rx = pad.axes[2] ?? 0;
    const ry = pad.axes[3] ?? 0;

    // Detect active gamepad usage so UI prompts switch immediately
    let anyPadActivity =
      Math.abs(axX) > 0.35 ||
      Math.abs(axY) > 0.35 ||
      Math.abs(rx) > 0.35 ||
      Math.abs(ry) > 0.35;
    if (!anyPadActivity) {
      const maxCheck = Math.min(pad.buttons.length, 18);
      for (let i = 0; i < maxCheck; i++) {
        if (btn(i)) {
          anyPadActivity = true;
          break;
        }
      }
    }
    if (anyPadActivity) {
      this.activeDevice = 'GAMEPAD';
      this.fireGesture();
    }

    let mx = 0;
    let my = 0;
    if (axX < -0.3 || btn(14)) mx -= 1;
    if (axX > 0.3 || btn(15)) mx += 1;
    if (axY < -0.35 || btn(12)) my -= 1;
    if (axY > 0.35 || btn(13)) my += 1;

    if (rx * rx + ry * ry > 0.25) {
      empty.aimAngle = Math.atan2(ry, rx);
    }
    empty.panX = Math.abs(rx) > PAN_DEADZONE ? rx : 0;
    empty.panY = Math.abs(ry) > PAN_DEADZONE ? ry : 0;
    empty.rawAxX = axX;
    empty.rawAxY = axY;

    const stickUpNow = axY < -0.68;
    const stickUpPressed = stickUpNow && !this.prevStickUp;
    this.prevStickUp = stickUpNow;

    // Nintendo swaps South/East confirm/cancel physically if desired,
    // standard Web Gamepad API maps button 0 = bottom face (A / Cross), 1 = right face (B / Circle).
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
    // Clean interact on D-Pad Up or flicking Left Stick Up (never conflicts with Jump 'A'!)
    empty.interactPressed = pressed(12) || stickUpPressed;
    empty.pausePressed = pressed(9);
    empty.mapPressed = pressed(8);

    empty.dpadUpHeld = btn(12) || axY < -STICK_DEADZONE;
    empty.dpadDownHeld = btn(13) || axY > STICK_DEADZONE;
    empty.dpadLeftHeld = btn(14) || axX < -STICK_DEADZONE;
    empty.dpadRightHeld = btn(15) || axX > STICK_DEADZONE;
    empty.confirmPressed = pressed(0);
    empty.cancelPressed = pressed(1);
    empty.xPressed = pressed(2);
    empty.yPressed = pressed(3);
    empty.lbPressed = pressed(4);
    empty.rbPressed = pressed(5);
    empty.ltValue = val(6);
    empty.rtValue = val(7);

    const len = Math.min(this.prevPadButtons.length, pad.buttons.length);
    for (let i = 0; i < len; i++) {
      this.prevPadButtons[i] = btn(i);
    }

    return empty;
  }

  private stepNavRepeat(dir: NavDir, heldNow: boolean, now: number): boolean {
    if (!heldNow) {
      this.navHeld[dir] = false;
      this.navNextRepeatMs[dir] = 0;
      return false;
    }
    if (!this.navHeld[dir]) {
      this.navHeld[dir] = true;
      this.navNextRepeatMs[dir] = now + NAV_INITIAL_DELAY_MS;
      return true;
    }
    if (now >= this.navNextRepeatMs[dir]) {
      this.navNextRepeatMs[dir] = now + NAV_REPEAT_MS;
      return true;
    }
    return false;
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

    // Reset menu repeat timers while actively playing
    this.navHeld.up = false;
    this.navHeld.down = false;
    this.navHeld.left = false;
    this.navHeld.right = false;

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

  /**
   * Consumes full UI & Menu navigation edges (gamepad D-Pad, sticks, A/B/X/Y,
   * LB/RB, LT/RT + keyboard arrows/WASD/Enter/Space/Esc/Q/E).
   * Used whenever a menu, modal, map, title, pause, or victory screen is open.
   */
  public consumeUiNav(): UiNavState {
    const pad = this.pollGamepad();
    const t = nowMs();

    const kbUpHeld = this.heldCodes.has('ArrowUp') || this.heldCodes.has('KeyW');
    const kbDownHeld = this.heldCodes.has('ArrowDown') || this.heldCodes.has('KeyS');
    const kbLeftHeld = this.heldCodes.has('ArrowLeft') || this.heldCodes.has('KeyA');
    const kbRightHeld = this.heldCodes.has('ArrowRight') || this.heldCodes.has('KeyD');

    const up = this.stepNavRepeat('up', kbUpHeld || pad.dpadUpHeld, t);
    const down = this.stepNavRepeat('down', kbDownHeld || pad.dpadDownHeld, t);
    const left = this.stepNavRepeat('left', kbLeftHeld || pad.dpadLeftHeld, t);
    const right = this.stepNavRepeat('right', kbRightHeld || pad.dpadRightHeld, t);

    const confirm =
      this.pressedCodes.has('Enter') ||
      this.pressedCodes.has('Space') ||
      this.pressedCodes.has('NumpadEnter') ||
      pad.confirmPressed;

    const cancel =
      this.pressedCodes.has('Escape') ||
      this.pressedCodes.has('Backspace') ||
      pad.cancelPressed;

    const secondaryX = this.pressedCodes.has('KeyX') || this.pressedCodes.has('KeyJ') || pad.xPressed;
    const secondaryY = this.pressedCodes.has('KeyF') || this.pressedCodes.has('KeyU') || pad.yPressed;

    const tabPrev =
      this.pressedCodes.has('KeyQ') ||
      this.pressedCodes.has('BracketLeft') ||
      this.pressedCodes.has('PageUp') ||
      pad.lbPressed;

    const tabNext =
      this.pressedCodes.has('KeyE') ||
      this.pressedCodes.has('BracketRight') ||
      this.pressedCodes.has('PageDown') ||
      pad.rbPressed;

    const zoomIn = Math.max(
      pad.rtValue > 0.15 ? pad.rtValue : 0,
      this.heldCodes.has('Equal') || this.heldCodes.has('NumpadAdd') ? 1 : 0,
    );
    const zoomOut = Math.max(
      pad.ltValue > 0.15 ? pad.ltValue : 0,
      this.heldCodes.has('Minus') || this.heldCodes.has('NumpadSubtract') ? 1 : 0,
    );

    const nav: UiNavState = {
      up,
      down,
      left,
      right,
      confirm,
      cancel,
      secondaryX,
      secondaryY,
      tabPrev,
      tabNext,
      zoomIn,
      zoomOut,
      panX: pad.panX,
      panY: pad.panY,
      pausePressed: this.isActionPressed('pause') || pad.pausePressed,
      mapPressed: this.isActionPressed('map') || pad.mapPressed,
      debugTogglePressed: this.pressedCodes.has('F9'),
      activeDevice: this.activeDevice,
      gamepadStyle: this.gamepadStyle,
      gamepadConnected: this.gamepadConnected,
    };

    // Clear per-frame edge latches
    this.pressedCodes.clear();
    this.releasedCodes.clear();
    this.mouseLeftPressed = false;
    this.mouseRightPressed = false;
    this.mouseRightReleased = false;

    if (this.syntheticUiNavQueue.length > 0) {
      const injected = this.syntheticUiNavQueue.shift()!;
      Object.assign(nav, injected);
    }

    return nav;
  }

  /** Backward-compatible UI-only shortcut consumer. */
  public consumeUiOnly(): UiShortcutEdges {
    const nav = this.consumeUiNav();
    return {
      pausePressed: nav.pausePressed,
      mapPressed: nav.mapPressed,
      debugTogglePressed: nav.debugTogglePressed,
    };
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
    case 'Backspace':
      return 'Bksp';
    case 'Enter':
      return 'Enter';
    default:
      return code;
  }
}
