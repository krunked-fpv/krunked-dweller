/**
 * Krunked Dweller — Interactive Nocturnal Cartography Kingdom Map
 *
 * Full Mouse, Keyboard & Gamepad navigation:
 * - Two seamless focus zones toggled via LB / RB (or Q / E):
 *   1. MAP RETICLE: D-Pad / Left Stick snaps crosshair reticle across revealed
 *      chambers; Right Stick smoothly free-pans; LT / RT zooms; A Fast Travels
 *      to lit Save Tents; X centers on Cinder; Y fits full kingdom.
 *   2. SIDEBAR LIST: spatial focus across activated Fast Travel Save Tents and
 *      15-Biome Realm legends (focusing a realm highlights and pans to it).
 * - Dark gothic brass-and-bone framing, brass compass rose watermark, glowing
 *   reticle crosshair (s_crosshair_map style), and deduplicated chamber titles.
 */

import type { BiomeId, RoomDef, SimState } from '../contracts/index.ts';
import { BIOMES, getBiome } from '../data/biomes.ts';
import { getBossDef } from '../data/bosses.ts';
import { getRoom, ROOMS } from '../data/world.ts';
import type { GamepadStyle, InputDevice, UiNavState } from '../input/InputManager.ts';
import { ensureStorybookUiStyles } from './HudOverlay.ts';
import {
  decorateGothicPanel,
  iconSvg,
  renderPromptBar,
  type PromptAction,
} from './StorybookTheme.ts';
import { MenuFocusManager, type FocusAudioHooks } from './MenuFocusManager.ts';

export interface KingdomMapCallbacks {
  onFastTravel: (roomId: string) => void;
  onClose: () => void;
  audioCues?: FocusAudioHooks;
}

type MapFocusZone = 'MAP' | 'SIDEBAR';

const MIN_ZOOM = 6;
const MAX_ZOOM = 72;

export class KingdomMapView {
  private readonly root: HTMLDivElement;
  private readonly frame: HTMLDivElement;
  private readonly mapPane: HTMLDivElement;
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D | null;
  private readonly sidebar: HTMLDivElement;
  private readonly hoverLabel: HTMLDivElement;
  private readonly zoneBadge: HTMLSpanElement;
  private readonly promptHost: HTMLDivElement;
  private readonly cb: KingdomMapCallbacks;
  private readonly sidebarFocus: MenuFocusManager;

  private panX = 0;
  private panY = 0;
  private zoom = 24;
  private dragging = false;
  private dragStartX = 0;
  private dragStartY = 0;
  private panStartX = 0;
  private panStartY = 0;
  private movedDist = 0;

  private currentState: SimState | null = null;
  private hoveredRoom: RoomDef | null = null;
  private highlightedBiome: BiomeId | null = null;
  private centeredOnce = false;
  private lastSidebarKey = '';
  private lastPromptKey = '';
  private lastRoomsLen = -1;
  private boundsMinX = 0;
  private boundsMinY = 0;
  private boundsMaxX = 32;
  private boundsMaxY = 12;

  private focusZone: MapFocusZone = 'MAP';
  private activeDevice: InputDevice = 'KEYBOARD';
  private gamepadStyle: GamepadStyle = 'XBOX';
  private reticlePulse = 0;

  constructor(parent: HTMLElement, callbacks: KingdomMapCallbacks) {
    ensureStorybookUiStyles();
    this.cb = callbacks;
    this.sidebarFocus = new MenuFocusManager(callbacks.audioCues);

    this.root = document.createElement('div');
    this.root.style.position = 'absolute';
    this.root.style.inset = '0';
    this.root.style.display = 'none';
    this.root.style.alignItems = 'center';
    this.root.style.justifyContent = 'center';
    this.root.style.background =
      'radial-gradient(ellipse at 50% 45%, rgba(16, 22, 32, 0.72) 0%, rgba(5, 6, 10, 0.92) 78%)';
    this.root.style.pointerEvents = 'auto';

    this.frame = document.createElement('div');
    this.frame.className = 'kd-panel';
    this.frame.style.width = 'min(1120px, 95vw)';
    this.frame.style.height = 'min(720px, 91vh)';
    this.frame.style.display = 'flex';
    this.frame.style.flexDirection = 'column';
    this.frame.style.overflow = 'visible';

    const inner = document.createElement('div');
    inner.style.display = 'flex';
    inner.style.flexDirection = 'column';
    inner.style.width = '100%';
    inner.style.height = '100%';
    inner.style.overflow = 'hidden';

    // Header
    const header = document.createElement('div');
    header.style.display = 'flex';
    header.style.justifyContent = 'space-between';
    header.style.alignItems = 'center';
    header.style.flexWrap = 'wrap';
    header.style.gap = '10px';
    header.style.padding = '12px 18px';
    header.style.borderBottom = '1px solid rgba(184,148,94,0.34)';
    header.style.background = 'linear-gradient(180deg, rgba(24,26,38,0.5) 0%, rgba(12,13,20,0.3) 100%)';

    const titleGroup = document.createElement('div');
    titleGroup.style.display = 'flex';
    titleGroup.style.alignItems = 'center';
    titleGroup.style.gap = '10px';
    titleGroup.innerHTML = `
      ${iconSvg('compass', 24)}
      <div>
        <div style="font-size:18px;font-weight:700;letter-spacing:0.14em;color:#f6e8cc;">KINGDOM CARTOGRAPHY</div>
        <div style="font-size:11px;color:#b8aa90;">Select any lit Save Tent campfire to Fast Travel across discovered chambers</div>
      </div>
    `;

    this.zoneBadge = document.createElement('span');
    this.zoneBadge.className = 'kd-badge';
    this.zoneBadge.style.color = '#f5d284';
    this.zoneBadge.style.fontSize = '10px';
    this.zoneBadge.style.letterSpacing = '0.12em';
    this.zoneBadge.textContent = 'FOCUS: MAP RETICLE';
    titleGroup.appendChild(this.zoneBadge);

    const controls = document.createElement('div');
    controls.style.display = 'flex';
    controls.style.gap = '6px';

    const zoomOut = document.createElement('button');
    zoomOut.className = 'kd-btn kd-btn-sm';
    zoomOut.dataset.navSkip = 'true';
    zoomOut.textContent = '−';
    zoomOut.onclick = () => {
      this.zoomAroundCenter(0.8);
      this.redraw();
    };

    const zoomIn = document.createElement('button');
    zoomIn.className = 'kd-btn kd-btn-sm';
    zoomIn.dataset.navSkip = 'true';
    zoomIn.textContent = '+';
    zoomIn.onclick = () => {
      this.zoomAroundCenter(1.25);
      this.redraw();
    };

    const fitBtn = document.createElement('button');
    fitBtn.className = 'kd-btn kd-btn-sm';
    fitBtn.dataset.navSkip = 'true';
    fitBtn.textContent = 'FIT';
    fitBtn.onclick = () => {
      this.fitKingdomBounds();
      this.redraw();
    };

    const centerBtn = document.createElement('button');
    centerBtn.className = 'kd-btn kd-btn-sm';
    centerBtn.dataset.navSkip = 'true';
    centerBtn.textContent = 'CENTER';
    centerBtn.onclick = () => {
      this.centerOnPlayer();
      this.redraw();
    };

    const closeBtn = document.createElement('button');
    closeBtn.className = 'kd-btn kd-btn-sm kd-btn-primary';
    closeBtn.dataset.navSkip = 'true';
    closeBtn.textContent = 'CLOSE';
    closeBtn.onclick = () => this.cb.onClose();

    controls.append(zoomOut, zoomIn, fitBtn, centerBtn, closeBtn);
    header.append(titleGroup, controls);
    inner.appendChild(header);

    // Content Split (Canvas + Sidebar)
    const body = document.createElement('div');
    body.style.display = 'flex';
    body.style.flex = '1';
    body.style.minHeight = '0';

    this.mapPane = document.createElement('div');
    this.mapPane.style.position = 'relative';
    this.mapPane.style.flex = '1';
    this.mapPane.style.overflow = 'hidden';
    this.mapPane.style.background = '#080a11';
    this.mapPane.style.transition = 'box-shadow 0.16s ease';

    this.canvas = document.createElement('canvas');
    this.canvas.style.width = '100%';
    this.canvas.style.height = '100%';
    this.canvas.style.display = 'block';
    this.canvas.style.cursor = 'grab';
    this.ctx = this.canvas.getContext('2d');
    this.mapPane.appendChild(this.canvas);

    this.hoverLabel = document.createElement('div');
    this.hoverLabel.style.position = 'absolute';
    this.hoverLabel.style.bottom = '12px';
    this.hoverLabel.style.left = '14px';
    this.hoverLabel.style.right = '14px';
    this.hoverLabel.style.maxWidth = '600px';
    this.hoverLabel.style.padding = '8px 13px';
    this.hoverLabel.style.background = 'rgba(10, 12, 19, 0.92)';
    this.hoverLabel.style.border = '1px solid rgba(184,148,94,0.48)';
    this.hoverLabel.style.borderRadius = '2px';
    this.hoverLabel.style.fontSize = '12px';
    this.hoverLabel.style.color = '#f2e4c7';
    this.hoverLabel.style.letterSpacing = '0.03em';
    this.hoverLabel.style.pointerEvents = 'none';
    this.hoverLabel.style.boxShadow = '0 6px 18px rgba(0,0,0,0.65)';
    this.mapPane.appendChild(this.hoverLabel);

    this.sidebar = document.createElement('div');
    this.sidebar.dataset.navScroll = 'true';
    this.sidebar.style.width = '280px';
    this.sidebar.style.borderLeft = '1px solid rgba(184,148,94,0.3)';
    this.sidebar.style.padding = '12px 14px';
    this.sidebar.style.overflowY = 'auto';
    this.sidebar.style.display = 'flex';
    this.sidebar.style.flexDirection = 'column';
    this.sidebar.style.gap = '10px';
    this.sidebar.style.background = 'rgba(11, 11, 18, 0.94)';
    this.sidebar.style.transition = 'box-shadow 0.16s ease';

    body.append(this.mapPane, this.sidebar);
    inner.appendChild(body);

    this.promptHost = document.createElement('div');
    inner.appendChild(this.promptHost);

    this.frame.appendChild(inner);
    decorateGothicPanel(this.frame, false);
    this.root.appendChild(this.frame);
    parent.appendChild(this.root);

    this.bindCanvasEvents();
  }

  public getFocusZone(): MapFocusZone {
    return this.focusZone;
  }

  public getFocusedId(): string | null {
    if (this.focusZone === 'SIDEBAR') {
      return this.sidebarFocus.getFocusedId();
    }
    return this.hoveredRoom ? `map_room_${this.hoveredRoom.id}` : null;
  }

  public handleNav(state: SimState, nav: UiNavState, dt = 1 / 60): void {
    if (state.screen !== 'MAP') return;

    this.activeDevice = nav.activeDevice;
    this.gamepadStyle = nav.gamepadStyle;
    this.currentState = state;

    // B / Esc closes map
    if (nav.cancel) {
      this.cb.audioCues?.onCancel?.();
      this.cb.onClose();
      return;
    }

    // LB / RB (or Q / E) switches between MAP RETICLE and SIDEBAR LIST
    if (nav.tabPrev || nav.tabNext) {
      this.focusZone = this.focusZone === 'MAP' ? 'SIDEBAR' : 'MAP';
      this.cb.audioCues?.onMove?.();
      if (this.focusZone === 'SIDEBAR') {
        this.sidebarFocus.setContainer(this.sidebar);
      } else {
        this.sidebarFocus.clear();
        if (!this.hoveredRoom) {
          this.hoveredRoom = getRoom(state.roomId) ?? null;
        }
      }
      this.syncZoneVisuals();
      this.redraw();
      return;
    }

    // Global map zoom (LT / RT or - / +)
    if (nav.zoomIn > 0.05 || nav.zoomOut > 0.05) {
      const factor = Math.pow(2.1, (nav.zoomIn - nav.zoomOut) * Math.max(0.016, dt));
      this.zoomAroundCenter(factor);
      this.redraw();
    }

    // X centers on Cinder, Y fits full kingdom from either zone
    if (nav.secondaryX) {
      this.cb.audioCues?.onMove?.();
      this.centerOnPlayer();
      this.hoveredRoom = getRoom(state.roomId) ?? null;
      this.redraw();
      return;
    }
    if (nav.secondaryY) {
      this.cb.audioCues?.onMove?.();
      this.fitKingdomBounds();
      this.redraw();
      return;
    }

    if (this.focusZone === 'SIDEBAR') {
      this.sidebarFocus.setContainer(this.sidebar);
      const res = this.sidebarFocus.handleNav(nav);
      if (res.moved) {
        const el = this.sidebarFocus.getFocusedElement();
        const bid = el?.dataset.biomeId as BiomeId | undefined;
        if (bid) {
          this.highlightedBiome = bid;
          this.panToBiome(bid);
          this.redraw();
        } else if (this.highlightedBiome) {
          this.highlightedBiome = null;
          this.redraw();
        }
      }
      return;
    }

    // MAP RETICLE zone
    // Smooth Right-Stick panning
    if (Math.abs(nav.panX) > 0.05 || Math.abs(nav.panY) > 0.05) {
      const panSpeed = 420 * Math.max(0.016, dt);
      this.panX -= nav.panX * panSpeed;
      this.panY -= nav.panY * panSpeed;
      const rect = this.canvas.getBoundingClientRect();
      const centerHit = this.hitTestCanvasLocal(
        Math.max(300, rect.width || 720) * 0.5,
        Math.max(220, rect.height || 520) * 0.5,
      );
      if (centerHit) {
        this.hoveredRoom = centerHit;
      }
      this.redraw();
    }

    // D-Pad / Left Stick directional snap between revealed chambers
    if (nav.up || nav.down || nav.left || nav.right) {
      const dir = nav.up ? 'up' : nav.down ? 'down' : nav.left ? 'left' : 'right';
      if (this.stepMapCursorDirection(state, dir)) {
        this.cb.audioCues?.onMove?.();
        this.redraw();
      }
    }

    // A / Enter Fast Travels if hovered room is a lit Save Tent
    if (nav.confirm) {
      const target = this.hoveredRoom ?? getRoom(state.roomId) ?? null;
      if (target && state.progression.activatedSaveTents.includes(target.id)) {
        this.cb.audioCues?.onConfirm?.();
        this.cb.onFastTravel(target.id);
      }
    }
  }

  private stepMapCursorDirection(state: SimState, dir: 'up' | 'down' | 'left' | 'right'): boolean {
    const visited = new Set(state.progression.visitedRooms);
    const fogNeighbors = this.computeFogNeighbors(visited, state.roomId);
    const hasPins = state.progression.mapMarkersOwned;

    const visibleRooms = ROOMS.filter(
      (r) => visited.has(r.id) || r.id === state.roomId || fogNeighbors.has(r.id) || hasPins,
    );
    if (visibleRooms.length <= 1) return false;

    const cur = this.hoveredRoom ?? getRoom(state.roomId) ?? visibleRooms[0];
    const cx = cur.mapPos.x + cur.mapPos.w * 0.5;
    const cy = cur.mapPos.y + cur.mapPos.h * 0.5;

    let best: RoomDef | null = null;
    let bestScore = Infinity;

    for (let i = 0; i < visibleRooms.length; i++) {
      const cand = visibleRooms[i];
      if (cand.id === cur.id) continue;
      const tx = cand.mapPos.x + cand.mapPos.w * 0.5;
      const ty = cand.mapPos.y + cand.mapPos.h * 0.5;
      const dx = tx - cx;
      const dy = ty - cy;

      let primary = 0;
      let perp = 0;
      if (dir === 'up') {
        if (dy >= -0.25) continue;
        primary = -dy;
        perp = Math.abs(dx);
      } else if (dir === 'down') {
        if (dy <= 0.25) continue;
        primary = dy;
        perp = Math.abs(dx);
      } else if (dir === 'left') {
        if (dx >= -0.25) continue;
        primary = -dx;
        perp = Math.abs(dy);
      } else {
        if (dx <= 0.25) continue;
        primary = dx;
        perp = Math.abs(dy);
      }

      const score = primary + perp * 1.9;
      if (score < bestScore) {
        bestScore = score;
        best = cand;
      }
    }

    if (!best) return false;

    this.hoveredRoom = best;
    this.ensureRoomInView(best);
    return true;
  }

  private ensureRoomInView(room: RoomDef): void {
    const rect = this.canvas.getBoundingClientRect();
    const w = Math.max(300, rect.width || 720);
    const h = Math.max(220, rect.height || 520);
    const rx = this.panX + (room.mapPos.x + room.mapPos.w * 0.5) * this.zoom;
    const ry = this.panY + (room.mapPos.y + room.mapPos.h * 0.5) * this.zoom;
    const margin = 80;
    if (rx < margin) this.panX += margin - rx;
    if (rx > w - margin) this.panX -= rx - (w - margin);
    if (ry < margin) this.panY += margin - ry;
    if (ry > h - margin) this.panY -= ry - (h - margin);
  }

  private refreshKingdomBounds(): void {
    if (this.lastRoomsLen === ROOMS.length) return;
    this.lastRoomsLen = ROOMS.length;
    if (ROOMS.length === 0) {
      this.boundsMinX = 0;
      this.boundsMinY = 0;
      this.boundsMaxX = 24;
      this.boundsMaxY = 12;
      return;
    }
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (let i = 0; i < ROOMS.length; i++) {
      const p = ROOMS[i].mapPos;
      if (p.x < minX) minX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.x + p.w > maxX) maxX = p.x + p.w;
      if (p.y + p.h > maxY) maxY = p.y + p.h;
    }
    this.boundsMinX = minX;
    this.boundsMinY = minY;
    this.boundsMaxX = maxX;
    this.boundsMaxY = maxY;
  }

  private zoomAroundCenter(factor: number): void {
    const rect = this.canvas.getBoundingClientRect();
    const cx = Math.max(300, rect.width || 720) * 0.5;
    const cy = Math.max(220, rect.height || 520) * 0.5;
    this.zoomAroundPoint(cx, cy, factor);
  }

  private zoomAroundPoint(px: number, py: number, factor: number): void {
    const prevZoom = this.zoom;
    const nextZoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, prevZoom * factor));
    const ratio = nextZoom / prevZoom;
    this.panX = px - (px - this.panX) * ratio;
    this.panY = py - (py - this.panY) * ratio;
    this.zoom = nextZoom;
  }

  private bindCanvasEvents(): void {
    this.canvas.addEventListener('mousedown', (e) => {
      this.focusZone = 'MAP';
      this.sidebarFocus.clear();
      this.syncZoneVisuals();
      this.dragging = true;
      this.dragStartX = e.clientX;
      this.dragStartY = e.clientY;
      this.panStartX = this.panX;
      this.panStartY = this.panY;
      this.movedDist = 0;
      this.canvas.style.cursor = 'grabbing';
    });

    window.addEventListener('mousemove', (e) => {
      if (!this.currentState || this.currentState.screen !== 'MAP') return;
      if (this.dragging) {
        const dx = e.clientX - this.dragStartX;
        const dy = e.clientY - this.dragStartY;
        this.movedDist += Math.hypot(dx, dy);
        this.panX = this.panStartX + dx;
        this.panY = this.panStartY + dy;
        this.redraw();
      } else {
        const hit = this.hitTestRoom(e.clientX, e.clientY);
        if (hit && hit !== this.hoveredRoom) {
          this.hoveredRoom = hit;
          this.redraw();
        }
      }
    });

    window.addEventListener('mouseup', (e) => {
      if (!this.dragging) return;
      this.dragging = false;
      this.canvas.style.cursor = 'grab';
      if (this.movedDist < 8 && this.currentState) {
        const hit = this.hitTestRoom(e.clientX, e.clientY);
        if (hit && this.currentState.progression.activatedSaveTents.includes(hit.id)) {
          this.cb.onFastTravel(hit.id);
        }
      }
    });

    this.canvas.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        const rect = this.canvas.getBoundingClientRect();
        const factor = e.deltaY < 0 ? 1.15 : 0.87;
        this.zoomAroundPoint(e.clientX - rect.left, e.clientY - rect.top, factor);
        this.redraw();
      },
      { passive: false },
    );
  }

  public update(
    state: SimState,
    activeDevice: InputDevice = this.activeDevice,
    gamepadStyle: GamepadStyle = this.gamepadStyle,
  ): void {
    this.activeDevice = activeDevice;
    this.gamepadStyle = gamepadStyle;

    if (state.screen !== 'MAP') {
      this.root.style.display = 'none';
      this.centeredOnce = false;
      this.highlightedBiome = null;
      this.hoveredRoom = null;
      this.focusZone = 'MAP';
      this.lastSidebarKey = '';
      this.lastPromptKey = '';
      this.sidebarFocus.clear();
      return;
    }

    this.root.style.display = 'flex';
    this.currentState = state;
    this.reticlePulse += 0.06;
    this.refreshKingdomBounds();
    if (!this.centeredOnce) {
      this.centeredOnce = true;
      this.hoveredRoom = getRoom(state.roomId) ?? null;
      this.fitKingdomBounds();
    }

    const sbKey = `${state.roomId}:${ROOMS.length}:${state.progression.activatedSaveTents.join(',')}:${state.progression.visitedRooms.length}:${state.progression.goldenFeathers}:${state.progression.defeatedBosses.length}:${state.progression.mapMarkersOwned ? 1 : 0}:${state.progression.spiritsCollected}:${this.highlightedBiome ?? ''}`;
    if (sbKey !== this.lastSidebarKey) {
      this.lastSidebarKey = sbKey;
      this.renderSidebar(state);
      if (this.focusZone === 'SIDEBAR') {
        this.sidebarFocus.setContainer(this.sidebar);
      }
    }

    const pKey = `${this.activeDevice}:${this.gamepadStyle}:${this.focusZone}`;
    if (pKey !== this.lastPromptKey) {
      this.lastPromptKey = pKey;
      this.syncZoneVisuals();
    }

    this.redraw();
  }

  private syncZoneVisuals(): void {
    this.zoneBadge.textContent =
      this.focusZone === 'MAP' ? 'FOCUS: MAP RETICLE' : 'FOCUS: SIDEBAR LIST';
    this.mapPane.style.boxShadow =
      this.focusZone === 'MAP' ? 'inset 0 0 0 1.5px rgba(244, 198, 108, 0.42)' : 'none';
    this.sidebar.style.boxShadow =
      this.focusZone === 'SIDEBAR' ? 'inset 0 0 0 1.5px rgba(244, 198, 108, 0.48)' : 'none';

    const items: Array<readonly [PromptAction, string]> =
      this.focusZone === 'MAP'
        ? [
            ['nav', 'Move Reticle'],
            ['confirm', 'Fast Travel'],
            ['map_zoom', 'Zoom'],
            ['map_center', 'Center'],
            ['map_fit', 'Fit All'],
            ['tab', 'Sidebar'],
            ['back', 'Close'],
          ]
        : [
            ['nav', 'Select Item'],
            ['confirm', 'Travel / Pan'],
            ['map_zoom', 'Zoom'],
            ['tab', 'Map Reticle'],
            ['back', 'Close'],
          ];
    this.promptHost.innerHTML = '';
    this.promptHost.appendChild(renderPromptBar(items, this.activeDevice, this.gamepadStyle));
  }

  private fitKingdomBounds(): void {
    this.refreshKingdomBounds();
    const rect = this.canvas.getBoundingClientRect();
    const w = Math.max(320, rect.width || 720);
    const h = Math.max(240, rect.height || 520);
    const spanX = Math.max(4, this.boundsMaxX - this.boundsMinX);
    const spanY = Math.max(4, this.boundsMaxY - this.boundsMinY);
    const padPx = 54;
    const fitZoom = Math.min((w - padPx * 2) / spanX, (h - padPx * 2) / spanY);
    this.zoom = Math.max(MIN_ZOOM, Math.min(34, fitZoom));
    const midX = (this.boundsMinX + this.boundsMaxX) * 0.5;
    const midY = (this.boundsMinY + this.boundsMaxY) * 0.5;
    this.panX = w * 0.5 - midX * this.zoom;
    this.panY = h * 0.5 - midY * this.zoom;
  }

  private centerOnPlayer(): void {
    if (!this.currentState) return;
    const room = getRoom(this.currentState.roomId);
    if (!room) return;
    const rect = this.canvas.getBoundingClientRect();
    const w = Math.max(300, rect.width || 720);
    const h = Math.max(240, rect.height || 520);
    this.zoom = Math.max(this.zoom, 24);
    this.panX = w * 0.5 - (room.mapPos.x + room.mapPos.w * 0.5) * this.zoom;
    this.panY = h * 0.5 - (room.mapPos.y + room.mapPos.h * 0.5) * this.zoom;
  }

  private panToBiome(biomeId: BiomeId): void {
    const roomsInBiome = ROOMS.filter((r) => r.biomeId === biomeId);
    if (roomsInBiome.length === 0) return;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const r of roomsInBiome) {
      if (r.mapPos.x < minX) minX = r.mapPos.x;
      if (r.mapPos.y < minY) minY = r.mapPos.y;
      if (r.mapPos.x + r.mapPos.w > maxX) maxX = r.mapPos.x + r.mapPos.w;
      if (r.mapPos.y + r.mapPos.h > maxY) maxY = r.mapPos.y + r.mapPos.h;
    }
    const rect = this.canvas.getBoundingClientRect();
    const w = Math.max(300, rect.width || 720);
    const h = Math.max(240, rect.height || 520);
    this.panX = w * 0.5 - ((minX + maxX) * 0.5) * this.zoom;
    this.panY = h * 0.5 - ((minY + maxY) * 0.5) * this.zoom;
  }

  private computeFogNeighbors(visited: Set<string>, currentRoomId: string): Set<string> {
    const neighbors = new Set<string>();
    for (let i = 0; i < ROOMS.length; i++) {
      const r = ROOMS[i];
      if (!visited.has(r.id) && r.id !== currentRoomId) continue;
      for (let e = 0; e < r.exits.length; e++) {
        const tid = r.exits[e].targetRoomId;
        if (!visited.has(tid) && tid !== currentRoomId) {
          neighbors.add(tid);
        }
      }
    }
    return neighbors;
  }

  private hitTestRoom(clientX: number, clientY: number): RoomDef | null {
    const rect = this.canvas.getBoundingClientRect();
    return this.hitTestCanvasLocal(clientX - rect.left, clientY - rect.top);
  }

  private hitTestCanvasLocal(mx: number, my: number): RoomDef | null {
    if (!this.currentState) return null;
    const visited = new Set(this.currentState.progression.visitedRooms);
    const fogNeighbors = this.computeFogNeighbors(visited, this.currentState.roomId);

    for (let i = 0; i < ROOMS.length; i++) {
      const r = ROOMS[i];
      const visible =
        visited.has(r.id) ||
        r.id === this.currentState.roomId ||
        fogNeighbors.has(r.id) ||
        this.currentState.progression.mapMarkersOwned;
      if (!visible) continue;

      const rx = this.panX + r.mapPos.x * this.zoom;
      const ry = this.panY + r.mapPos.y * this.zoom;
      const rw = Math.max(12, r.mapPos.w * this.zoom);
      const rh = Math.max(9, r.mapPos.h * this.zoom);
      if (mx >= rx && mx <= rx + rw && my >= ry && my <= ry + rh) {
        return r;
      }
    }
    return null;
  }

  private renderSidebar(state: SimState): void {
    this.sidebar.innerHTML = '';

    const stats = document.createElement('div');
    stats.style.fontSize = '12px';
    stats.style.lineHeight = '1.68';
    stats.style.padding = '9px 11px';
    stats.style.background = 'rgba(18, 17, 26, 0.78)';
    stats.style.border = '1px solid rgba(184,148,94,0.3)';
    stats.style.borderRadius = '2px';
    stats.innerHTML = `
      <div style="color:#f4c56a;font-weight:700;letter-spacing:0.12em;margin-bottom:5px;font-size:11px;">EXPLORATION LEDGER</div>
      <div style="display:flex;justify-content:space-between;"><span>Chambers</span><b>${state.progression.visitedRooms.length} / ${ROOMS.length}</b></div>
      <div style="display:flex;justify-content:space-between;"><span>Golden Feathers</span><b style="color:#f6d470;">${state.progression.goldenFeathers} / 7</b></div>
      <div style="display:flex;justify-content:space-between;"><span>Bosses Vanquished</span><b style="color:#f28c88;">${state.progression.defeatedBosses.length} / 13</b></div>
      <div style="display:flex;justify-content:space-between;"><span>Lost Spirits</span><b style="color:#9ee8ff;">${state.progression.spiritsCollected} / 20</b></div>
      <div style="font-size:10px;color:${state.progression.mapMarkersOwned ? '#9ee8b8' : '#9c8f7a'};margin-top:5px;padding-top:4px;border-top:1px solid rgba(184,148,94,0.16);">
        ${state.progression.mapMarkersOwned ? "Cartographer's Pins Active" : "Buy Cartographer's Pins at Scrounge's Shop to reveal caches"}
      </div>
    `;
    this.sidebar.appendChild(stats);

    const legend = document.createElement('div');
    legend.style.fontSize = '11px';
    legend.style.lineHeight = '1.75';
    legend.style.color = '#c7b599';
    legend.style.padding = '7px 10px';
    legend.style.background = 'rgba(14, 13, 22, 0.72)';
    legend.style.border = '1px solid rgba(184,148,94,0.18)';
    legend.style.borderRadius = '2px';
    legend.innerHTML = `
      <div><span style="color:#ffe478;">●</span> Cinder &nbsp;&nbsp; <span style="color:#ffaa44;">▲</span> Save Tent</div>
      <div><span style="color:#f0525c;">◆</span> Boss Arena &nbsp; <span style="color:#7c8c84;">✕</span> Vanquished</div>
      <div><span style="color:#ffe26a;">✦</span> Feather &nbsp;&nbsp; <span style="color:#6cf0d8;">◇</span> Trinket Pin</div>
    `;
    this.sidebar.appendChild(legend);

    // Fast Travel Save Tents
    const ftTitle = document.createElement('div');
    ftTitle.style.fontSize = '10px';
    ftTitle.style.letterSpacing = '0.16em';
    ftTitle.style.color = '#e5b868';
    ftTitle.style.marginTop = '2px';
    ftTitle.textContent = `FAST TRAVEL TENTS (${state.progression.activatedSaveTents.length})`;
    this.sidebar.appendChild(ftTitle);

    if (state.progression.activatedSaveTents.length === 0) {
      const none = document.createElement('div');
      none.style.fontSize = '11px';
      none.style.color = '#9e9078';
      none.textContent = 'Rest at Save Tents across the kingdom to unlock Fast Travel.';
      this.sidebar.appendChild(none);
    } else {
      for (let i = 0; i < state.progression.activatedSaveTents.length; i++) {
        const roomId = state.progression.activatedSaveTents[i];
        const room = getRoom(roomId);
        const biome = room ? getBiome(room.biomeId) : undefined;
        const btn = document.createElement('button');
        btn.className = `kd-btn kd-btn-sm ${roomId === state.roomId ? 'kd-btn-active' : ''}`;
        btn.dataset.focusId = `map_ft_${roomId}`;
        if (i === 0) btn.dataset.focusDefault = 'true';
        btn.style.justifyContent = 'flex-start';
        btn.style.textAlign = 'left';
        btn.innerHTML = `
          ${iconSvg('tent', 15)}
          <div>
            <div style="font-weight:700;">${room?.name ?? roomId}</div>
            <div style="font-size:10px;opacity:0.78;">${biome?.name ?? ''}</div>
          </div>
        `;
        btn.onclick = () => this.cb.onFastTravel(roomId);
        this.sidebar.appendChild(btn);
      }
    }

    // 15-Biome Color Legend
    const visitedSet = new Set(state.progression.visitedRooms);
    visitedSet.add(state.roomId);
    const biomeTitle = document.createElement('div');
    biomeTitle.style.fontSize = '10px';
    biomeTitle.style.letterSpacing = '0.16em';
    biomeTitle.style.color = '#e5b868';
    biomeTitle.style.marginTop = '4px';
    biomeTitle.textContent = 'KINGDOM REALMS';
    this.sidebar.appendChild(biomeTitle);

    const biomeList = document.createElement('div');
    biomeList.style.display = 'flex';
    biomeList.style.flexDirection = 'column';
    biomeList.style.gap = '4px';

    for (const biome of BIOMES) {
      const roomsInBiome = ROOMS.filter((r) => r.biomeId === biome.id);
      if (roomsInBiome.length === 0) continue;
      const visitedInBiome = roomsInBiome.filter((r) => visitedSet.has(r.id)).length;
      const discovered = visitedInBiome > 0 || state.progression.mapMarkersOwned;

      const row = document.createElement('button');
      row.className = discovered ? 'kd-nav-card' : '';
      row.disabled = !discovered;
      if (discovered) {
        row.dataset.focusId = `map_biome_${biome.id}`;
        row.dataset.biomeId = biome.id;
      } else {
        row.dataset.navSkip = 'true';
      }
      row.style.display = 'flex';
      row.style.alignItems = 'center';
      row.style.justifyContent = 'space-between';
      row.style.gap = '6px';
      row.style.padding = '5px 8px';
      row.style.borderRadius = '2px';
      row.style.cursor = discovered ? 'pointer' : 'default';
      row.style.border =
        this.highlightedBiome === biome.id
          ? `1px solid ${biome.palette.accentGlow}`
          : '1px solid rgba(184,148,94,0.16)';
      row.style.background =
        this.highlightedBiome === biome.id ? 'rgba(64, 52, 34, 0.48)' : 'rgba(16, 15, 24, 0.7)';
      row.style.color = discovered ? '#e6d8be' : '#655d52';
      row.style.fontFamily = 'inherit';
      row.style.fontSize = '11px';
      row.style.textAlign = 'left';

      row.innerHTML = `
        <span style="display:flex;align-items:center;gap:7px;min-width:0;">
          <span style="width:10px;height:10px;border-radius:1px;flex-shrink:0;background:${discovered ? biome.palette.tileHighlight : '#252330'};border:1px solid ${discovered ? biome.palette.accentGlow : '#3f3b48'};"></span>
          <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${discovered ? biome.name : 'Uncharted Realm'}</span>
        </span>
        <span style="font-size:10px;opacity:0.78;flex-shrink:0;">${visitedInBiome}/${roomsInBiome.length}</span>
      `;
      if (discovered) {
        row.onmouseenter = () => {
          this.highlightedBiome = biome.id;
          this.redraw();
        };
        row.onmouseleave = () => {
          if (this.highlightedBiome === biome.id) {
            this.highlightedBiome = null;
            this.redraw();
          }
        };
        row.onclick = () => {
          this.highlightedBiome = biome.id;
          this.panToBiome(biome.id);
          this.redraw();
        };
      }
      biomeList.appendChild(row);
    }
    this.sidebar.appendChild(biomeList);
  }

  private redraw(): void {
    const ctx = this.ctx;
    const state = this.currentState;
    if (!ctx || !state) return;

    const rect = this.canvas.getBoundingClientRect();
    const cssW = Math.max(300, Math.round(rect.width || 720));
    const cssH = Math.max(220, Math.round(rect.height || 520));
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    if (this.canvas.width !== Math.round(cssW * dpr) || this.canvas.height !== Math.round(cssH * dpr)) {
      this.canvas.width = Math.round(cssW * dpr);
      this.canvas.height = Math.round(cssH * dpr);
    }

    ctx.save();
    ctx.scale(dpr, dpr);

    // Nocturnal indigo cartography chart background with warm vignette
    const bgGrad = ctx.createRadialGradient(
      cssW * 0.5,
      cssH * 0.45,
      20,
      cssW * 0.5,
      cssH * 0.5,
      Math.max(cssW, cssH) * 0.72,
    );
    bgGrad.addColorStop(0, '#121520');
    bgGrad.addColorStop(1, '#07080e');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, cssW, cssH);

    // Subtle brass cartography coordinate grid
    ctx.strokeStyle = 'rgba(184, 152, 98, 0.065)';
    ctx.lineWidth = 1;
    const step = Math.max(18, this.zoom * 2);
    const gx0 = ((this.panX % step) + step) % step;
    const gy0 = ((this.panY % step) + step) % step;
    for (let x = gx0; x < cssW; x += step) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, cssH);
      ctx.stroke();
    }
    for (let y = gy0; y < cssH; y += step) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(cssW, y);
      ctx.stroke();
    }

    // Subtle brass Compass Rose watermark in bottom-right corner
    this.drawCompassWatermark(ctx, cssW - 54, cssH - 54);

    const visited = new Set(state.progression.visitedRooms);
    const fogNeighbors = this.computeFogNeighbors(visited, state.roomId);
    const tents = new Set(state.progression.activatedSaveTents);
    const defeated = new Set(state.progression.defeatedBosses);
    const collected = new Set(state.progression.collectedPickups);
    const hasPins = state.progression.mapMarkersOwned;

    const roomLookup = new Map<string, RoomDef>();
    for (let i = 0; i < ROOMS.length; i++) {
      roomLookup.set(ROOMS[i].id, ROOMS[i]);
    }

    // Corridor connections
    ctx.strokeStyle = 'rgba(212, 182, 126, 0.24)';
    ctx.lineWidth = Math.max(1.3, this.zoom * 0.08);
    for (let i = 0; i < ROOMS.length; i++) {
      const r = ROOMS[i];
      const rVis = visited.has(r.id) || r.id === state.roomId || hasPins;
      if (!rVis) continue;
      const cx1 = this.panX + (r.mapPos.x + r.mapPos.w * 0.5) * this.zoom;
      const cy1 = this.panY + (r.mapPos.y + r.mapPos.h * 0.5) * this.zoom;
      for (let e = 0; e < r.exits.length; e++) {
        const target = roomLookup.get(r.exits[e].targetRoomId);
        if (!target || target.id <= r.id) continue;
        const tVis = visited.has(target.id) || target.id === state.roomId || fogNeighbors.has(target.id) || hasPins;
        if (!tVis) continue;
        const cx2 = this.panX + (target.mapPos.x + target.mapPos.w * 0.5) * this.zoom;
        const cy2 = this.panY + (target.mapPos.y + target.mapPos.h * 0.5) * this.zoom;
        ctx.beginPath();
        ctx.moveTo(cx1, cy1);
        ctx.lineTo(cx2, cy2);
        ctx.stroke();
      }
    }

    let reticleX = -1;
    let reticleY = -1;
    let reticleRadius = 14;

    // Draw rooms
    for (let i = 0; i < ROOMS.length; i++) {
      const r = ROOMS[i];
      const isVisited = visited.has(r.id) || r.id === state.roomId;
      const isFogNeighbor = !isVisited && fogNeighbors.has(r.id);
      if (!isVisited && !isFogNeighbor && !hasPins) continue;

      const rx = this.panX + r.mapPos.x * this.zoom;
      const ry = this.panY + r.mapPos.y * this.zoom;
      const rw = Math.max(14, r.mapPos.w * this.zoom);
      const rh = Math.max(10, r.mapPos.h * this.zoom);
      if (rx + rw < -40 || rx > cssW + 40 || ry + rh < -40 || ry > cssH + 40) continue;

      const biome = getBiome(r.biomeId);
      const fill = biome?.palette.tileFill ?? '#4f4a5c';
      const glow = biome?.palette.accentGlow ?? '#f2a442';
      const isBiomeHighlight = this.highlightedBiome === r.biomeId;

      ctx.fillStyle = isVisited ? fill : isFogNeighbor ? 'rgba(44, 42, 60, 0.44)' : 'rgba(58, 52, 74, 0.30)';
      ctx.fillRect(rx + 1, ry + 1, rw - 2, rh - 2);

      // Subtle inner highlight top bevel for visited chambers
      if (isVisited) {
        ctx.fillStyle = 'rgba(255, 240, 206, 0.08)';
        ctx.fillRect(rx + 2, ry + 2, rw - 4, Math.max(2, rh * 0.24));
      }

      const isCurrent = r.id === state.roomId;
      const isHover = this.hoveredRoom?.id === r.id;
      ctx.strokeStyle = isCurrent
        ? '#fff2b2'
        : isHover || isBiomeHighlight
          ? glow
          : isVisited
            ? 'rgba(228,200,152,0.72)'
            : 'rgba(176,166,148,0.34)';
      ctx.lineWidth = isCurrent || isHover ? 2.6 : isBiomeHighlight ? 2.0 : 1.1;
      if (!isVisited) {
        ctx.setLineDash([3, 3]);
      }
      ctx.strokeRect(rx + 1, ry + 1, rw - 2, rh - 2);
      ctx.setLineDash([]);

      const cx = rx + rw * 0.5;
      const cy = ry + rh * 0.5;

      if (isHover) {
        reticleX = cx;
        reticleY = cy;
        reticleRadius = Math.max(14, Math.min(28, Math.max(rw, rh) * 0.62));
      }

      // Save Tent campfire icon
      if (r.isSaveTentRoom && (isVisited || hasPins)) {
        const lit = tents.has(r.id);
        const s = Math.max(4.5, Math.min(7.5, this.zoom * 0.28));
        if (lit) {
          ctx.fillStyle = 'rgba(255, 174, 68, 0.34)';
          ctx.beginPath();
          ctx.arc(cx, cy, s * 1.7, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.fillStyle = lit ? '#ffaa44' : '#7a6856';
        ctx.beginPath();
        ctx.moveTo(cx, cy - s);
        ctx.lineTo(cx + s, cy + s * 0.85);
        ctx.lineTo(cx - s, cy + s * 0.85);
        ctx.closePath();
        ctx.fill();
        if (lit) {
          ctx.fillStyle = '#fff3b8';
          ctx.beginPath();
          ctx.arc(cx, cy + s * 0.25, s * 0.36, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // Boss skull / crown marker
      if (r.isBossArena && r.bossId && (isVisited || hasPins || isFogNeighbor)) {
        const dead = defeated.has(r.bossId);
        const isEmpress = r.bossId === 'briar_empress';
        const bs = Math.max(4.5, Math.min(7, this.zoom * 0.26));
        ctx.fillStyle = dead ? '#5e6b66' : isEmpress ? '#ffbf48' : '#f0525c';
        if (isEmpress) {
          ctx.beginPath();
          ctx.moveTo(cx - bs, cy + bs * 0.7);
          ctx.lineTo(cx - bs, cy - bs * 0.4);
          ctx.lineTo(cx - bs * 0.35, cy + bs * 0.1);
          ctx.lineTo(cx, cy - bs * 0.9);
          ctx.lineTo(cx + bs * 0.35, cy + bs * 0.1);
          ctx.lineTo(cx + bs, cy - bs * 0.4);
          ctx.lineTo(cx + bs, cy + bs * 0.7);
          ctx.closePath();
          ctx.fill();
        } else {
          ctx.beginPath();
          ctx.arc(cx, cy - bs * 0.15, bs * 0.82, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillRect(cx - bs * 0.42, cy + bs * 0.35, bs * 0.84, bs * 0.45);
          ctx.fillStyle = '#0b0a12';
          ctx.beginPath();
          ctx.arc(cx - bs * 0.3, cy - bs * 0.2, bs * 0.2, 0, Math.PI * 2);
          ctx.arc(cx + bs * 0.3, cy - bs * 0.2, bs * 0.2, 0, Math.PI * 2);
          ctx.fill();
        }
        if (dead) {
          ctx.strokeStyle = '#d4e2dc';
          ctx.lineWidth = 1.8;
          ctx.beginPath();
          ctx.moveTo(cx - bs * 1.05, cy - bs * 1.05);
          ctx.lineTo(cx + bs * 1.05, cy + bs * 1.05);
          ctx.moveTo(cx + bs * 1.05, cy - bs * 1.05);
          ctx.lineTo(cx - bs * 1.05, cy + bs * 1.05);
          ctx.stroke();
        }
      }

      // Golden Feather pin
      const hasFeather = r.pickups.some((pk) => pk.kind === 'golden_feather' && !collected.has(pk.id));
      if (hasFeather && (isVisited || hasPins)) {
        const px = rx + rw - 5;
        const py = ry + 5;
        ctx.fillStyle = '#ffe26a';
        ctx.beginPath();
        ctx.moveTo(px, py - 4.2);
        ctx.lineTo(px + 3.5, py);
        ctx.lineTo(px, py + 4.2);
        ctx.lineTo(px - 3.5, py);
        ctx.closePath();
        ctx.fill();
      }

      // Trinket pin
      if (hasPins) {
        const hasTrinket = r.pickups.some((pk) => pk.kind === 'trinket' && !collected.has(pk.id));
        if (hasTrinket) {
          const tx = rx + 5;
          const ty = ry + 5;
          ctx.fillStyle = '#6cf0d8';
          ctx.beginPath();
          ctx.moveTo(tx, ty - 3.8);
          ctx.lineTo(tx + 3.5, ty);
          ctx.lineTo(tx, ty + 3.8);
          ctx.lineTo(tx - 3.5, ty);
          ctx.closePath();
          ctx.fill();
        }
      }

      // Current player amber beacon
      if (isCurrent) {
        ctx.fillStyle = '#fff5b8';
        ctx.beginPath();
        ctx.arc(cx, cy, 4.8, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#f28c28';
        ctx.lineWidth = 2;
        ctx.stroke();
      }
    }

    // Glowing gothic crosshair reticle (s_crosshair_map style!) around focused/hovered room
    if (reticleX >= 0 && reticleY >= 0 && this.focusZone === 'MAP') {
      this.drawReticle(ctx, reticleX, reticleY, reticleRadius);
    }

    ctx.restore();

    // Deduplicated chamber title & tags
    const focusRoom = this.hoveredRoom ?? getRoom(state.roomId);
    if (focusRoom) {
      const b = getBiome(focusRoom.biomeId);
      const bName = b?.name ?? focusRoom.biomeId;
      const isVis = visited.has(focusRoom.id) || focusRoom.id === state.roomId;
      const tags: string[] = [];
      if (tents.has(focusRoom.id)) {
        tags.push(this.activeDevice === 'GAMEPAD' ? 'Press A to Fast Travel' : 'Click / Enter to Fast Travel');
      }
      if (focusRoom.isBossArena && focusRoom.bossId) {
        const bossDef = getBossDef(focusRoom.bossId);
        tags.push(defeated.has(focusRoom.bossId) ? `${bossDef.name} (Vanquished)` : `Boss: ${bossDef.name}`);
      }
      if ((isVis || hasPins) && focusRoom.pickups.some((pk) => pk.kind === 'golden_feather' && !collected.has(pk.id))) {
        tags.push('Golden Feather');
      }
      if (hasPins && focusRoom.pickups.some((pk) => pk.kind === 'trinket' && !collected.has(pk.id))) {
        tags.push('Trinket');
      }
      const roomLabel = isVis || hasPins ? focusRoom.name : 'Unexplored Chamber';
      const title = roomLabel.toLowerCase().startsWith(bName.toLowerCase())
        ? roomLabel
        : `${bName} — ${roomLabel}`;
      this.hoverLabel.textContent = tags.length > 0 ? `${title} · [${tags.join(' · ')}]` : title;
    } else {
      this.hoverLabel.textContent = '';
    }
  }

  private drawReticle(ctx: CanvasRenderingContext2D, x: number, y: number, r: number): void {
    const pulse = 1 + Math.sin(this.reticlePulse) * 0.08;
    const rad = r * pulse;
    ctx.save();
    ctx.translate(x, y);
    ctx.strokeStyle = 'rgba(255, 240, 192, 0.92)';
    ctx.lineWidth = 1.8;
    ctx.shadowColor = 'rgba(246, 188, 86, 0.85)';
    ctx.shadowBlur = 10;

    // 4 gothic corner brackets forming a glowing compass reticle
    const arm = Math.max(5, rad * 0.38);
    for (let i = 0; i < 4; i++) {
      ctx.save();
      ctx.rotate((i * Math.PI) / 2);
      ctx.beginPath();
      ctx.moveTo(-rad, -rad + arm);
      ctx.lineTo(-rad, -rad);
      ctx.lineTo(-rad + arm, -rad);
      ctx.stroke();
      ctx.restore();
    }

    // Fine cardinal ticks
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(-rad - 6, 0);
    ctx.lineTo(-rad + 2, 0);
    ctx.moveTo(rad - 2, 0);
    ctx.lineTo(rad + 6, 0);
    ctx.moveTo(0, -rad - 6);
    ctx.lineTo(0, -rad + 2);
    ctx.moveTo(0, rad - 2);
    ctx.lineTo(0, rad + 6);
    ctx.stroke();
    ctx.restore();
  }

  private drawCompassWatermark(ctx: CanvasRenderingContext2D, cx: number, cy: number): void {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.globalAlpha = 0.24;
    ctx.strokeStyle = '#d8b472';
    ctx.fillStyle = '#d8b472';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(0, 0, 26, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, 0, 21, 0, Math.PI * 2);
    ctx.stroke();

    // 4-point star
    ctx.beginPath();
    ctx.moveTo(0, -30);
    ctx.lineTo(5, -5);
    ctx.lineTo(30, 0);
    ctx.lineTo(5, 5);
    ctx.lineTo(0, 30);
    ctx.lineTo(-5, 5);
    ctx.lineTo(-30, 0);
    ctx.lineTo(-5, -5);
    ctx.closePath();
    ctx.stroke();

    ctx.font = 'bold 9px Georgia, serif';
    ctx.textAlign = 'center';
    ctx.fillText('N', 0, -32);
    ctx.restore();
  }

  public dispose(): void {
    this.sidebarFocus.clear();
    this.root.remove();
  }
}
