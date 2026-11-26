/**
 * Krunked Dweller — Interactive Pannable / Zoomable 2D Kingdom Map
 *
 * Displays all visited rooms color-coded by biome, player position marker,
 * Golden Feather / Boss / Save Tent icons, and click-to-Fast-Travel between
 * activated Save Tents.
 */

import type { RoomDef, SimState } from '../contracts/index.ts';
import { getBiome } from '../data/biomes.ts';
import { getRoom, ROOMS } from '../data/world.ts';
import { ensureStorybookUiStyles } from './HudOverlay.ts';

export interface KingdomMapCallbacks {
  onFastTravel: (roomId: string) => void;
  onClose: () => void;
}

export class KingdomMapView {
  private readonly root: HTMLDivElement;
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D | null;
  private readonly sidebar: HTMLDivElement;
  private readonly hoverLabel: HTMLDivElement;
  private readonly cb: KingdomMapCallbacks;

  private panX = 0;
  private panY = 0;
  private zoom = 26;
  private dragging = false;
  private dragStartX = 0;
  private dragStartY = 0;
  private panStartX = 0;
  private panStartY = 0;
  private movedDist = 0;

  private currentState: SimState | null = null;
  private hoveredRoom: RoomDef | null = null;
  private centeredOnce = false;
  private lastSidebarKey = '';

  constructor(parent: HTMLElement, callbacks: KingdomMapCallbacks) {
    ensureStorybookUiStyles();
    this.cb = callbacks;

    this.root = document.createElement('div');
    this.root.style.position = 'absolute';
    this.root.style.inset = '0';
    this.root.style.display = 'none';
    this.root.style.alignItems = 'center';
    this.root.style.justifyContent = 'center';
    this.root.style.background = 'rgba(7, 6, 12, 0.86)';
    this.root.style.pointerEvents = 'auto';

    const frame = document.createElement('div');
    frame.className = 'kd-panel';
    frame.style.width = 'min(1040px, 95vw)';
    frame.style.height = 'min(680px, 90vh)';
    frame.style.display = 'flex';
    frame.style.flexDirection = 'column';
    frame.style.overflow = 'hidden';

    // Header
    const header = document.createElement('div');
    header.style.display = 'flex';
    header.style.justifyContent = 'space-between';
    header.style.alignItems = 'center';
    header.style.padding = '12px 18px';
    header.style.borderBottom = '1px solid rgba(216,177,108,0.34)';
    header.innerHTML = `
      <div>
        <div style="font-size:18px;font-weight:700;letter-spacing:0.12em;">KINGDOM MAP</div>
        <div style="font-size:11px;color:#bda98b;">Drag to pan · Scroll to zoom · Click any lit Save Tent to Fast Travel</div>
      </div>
    `;

    const controls = document.createElement('div');
    controls.style.display = 'flex';
    controls.style.gap = '6px';

    const zoomOut = document.createElement('button');
    zoomOut.className = 'kd-btn kd-btn-sm';
    zoomOut.textContent = '−';
    zoomOut.onclick = () => {
      this.zoom = Math.max(12, this.zoom * 0.82);
      this.redraw();
    };

    const zoomIn = document.createElement('button');
    zoomIn.className = 'kd-btn kd-btn-sm';
    zoomIn.textContent = '+';
    zoomIn.onclick = () => {
      this.zoom = Math.min(64, this.zoom * 1.22);
      this.redraw();
    };

    const centerBtn = document.createElement('button');
    centerBtn.className = 'kd-btn kd-btn-sm';
    centerBtn.textContent = 'CENTER';
    centerBtn.onclick = () => {
      this.centerOnPlayer();
      this.redraw();
    };

    const closeBtn = document.createElement('button');
    closeBtn.className = 'kd-btn kd-btn-sm kd-btn-primary';
    closeBtn.textContent = 'CLOSE';
    closeBtn.onclick = () => this.cb.onClose();

    controls.append(zoomOut, zoomIn, centerBtn, closeBtn);
    header.appendChild(controls);
    frame.appendChild(header);

    // Content Split (Canvas + Fast Travel Sidebar)
    const body = document.createElement('div');
    body.style.display = 'flex';
    body.style.flex = '1';
    body.style.minHeight = '0';

    const mapPane = document.createElement('div');
    mapPane.style.position = 'relative';
    mapPane.style.flex = '1';
    mapPane.style.overflow = 'hidden';
    mapPane.style.background = '#0a0911';

    this.canvas = document.createElement('canvas');
    this.canvas.style.width = '100%';
    this.canvas.style.height = '100%';
    this.canvas.style.display = 'block';
    this.canvas.style.cursor = 'grab';
    this.ctx = this.canvas.getContext('2d');
    mapPane.appendChild(this.canvas);

    this.hoverLabel = document.createElement('div');
    this.hoverLabel.style.position = 'absolute';
    this.hoverLabel.style.bottom = '12px';
    this.hoverLabel.style.left = '14px';
    this.hoverLabel.style.padding = '6px 12px';
    this.hoverLabel.style.background = 'rgba(14, 12, 22, 0.88)';
    this.hoverLabel.style.border = '1px solid rgba(216,177,108,0.4)';
    this.hoverLabel.style.borderRadius = '4px';
    this.hoverLabel.style.fontSize = '12px';
    this.hoverLabel.style.color = '#efe1c4';
    mapPane.appendChild(this.hoverLabel);

    this.sidebar = document.createElement('div');
    this.sidebar.style.width = '248px';
    this.sidebar.style.borderLeft = '1px solid rgba(216,177,108,0.28)';
    this.sidebar.style.padding = '12px 14px';
    this.sidebar.style.overflowY = 'auto';
    this.sidebar.style.display = 'flex';
    this.sidebar.style.flexDirection = 'column';
    this.sidebar.style.gap = '10px';
    this.sidebar.style.background = 'rgba(13, 11, 20, 0.92)';

    body.append(mapPane, this.sidebar);
    frame.appendChild(body);
    this.root.appendChild(frame);
    parent.appendChild(this.root);

    this.bindCanvasEvents();
  }

  private bindCanvasEvents(): void {
    this.canvas.addEventListener('mousedown', (e) => {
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
        if (hit !== this.hoveredRoom) {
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
        const factor = e.deltaY < 0 ? 1.14 : 0.88;
        this.zoom = Math.max(12, Math.min(64, this.zoom * factor));
        this.redraw();
      },
      { passive: false },
    );
  }

  public update(state: SimState): void {
    if (state.screen !== 'MAP') {
      this.root.style.display = 'none';
      this.centeredOnce = false;
      this.lastSidebarKey = '';
      return;
    }

    this.root.style.display = 'flex';
    this.currentState = state;
    if (!this.centeredOnce) {
      this.centeredOnce = true;
      this.centerOnPlayer();
    }

    const sbKey = `${state.roomId}:${state.progression.activatedSaveTents.join(',')}:${state.progression.visitedRooms.length}:${state.progression.goldenFeathers}:${state.progression.defeatedBosses.length}`;
    if (sbKey !== this.lastSidebarKey) {
      this.lastSidebarKey = sbKey;
      this.renderSidebar(state);
    }

    this.redraw();
  }

  private centerOnPlayer(): void {
    if (!this.currentState) return;
    const room = getRoom(this.currentState.roomId);
    if (!room) return;
    const rect = this.canvas.getBoundingClientRect();
    const w = Math.max(300, rect.width || 720);
    const h = Math.max(240, rect.height || 520);
    this.panX = w * 0.5 - (room.mapPos.x + room.mapPos.w * 0.5) * this.zoom;
    this.panY = h * 0.5 - (room.mapPos.y + room.mapPos.h * 0.5) * this.zoom;
  }

  private hitTestRoom(clientX: number, clientY: number): RoomDef | null {
    if (!this.currentState) return null;
    const rect = this.canvas.getBoundingClientRect();
    const mx = clientX - rect.left;
    const my = clientY - rect.top;
    const visited = new Set(this.currentState.progression.visitedRooms);

    for (let i = 0; i < ROOMS.length; i++) {
      const r = ROOMS[i];
      if (!visited.has(r.id) && r.id !== this.currentState.roomId && !this.currentState.progression.mapMarkersOwned) {
        continue;
      }
      const rx = this.panX + r.mapPos.x * this.zoom;
      const ry = this.panY + r.mapPos.y * this.zoom;
      const rw = Math.max(14, r.mapPos.w * this.zoom);
      const rh = Math.max(10, r.mapPos.h * this.zoom);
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
    stats.style.lineHeight = '1.65';
    stats.style.padding = '8px 10px';
    stats.style.background = 'rgba(20, 18, 28, 0.72)';
    stats.style.border = '1px solid rgba(216,177,108,0.28)';
    stats.style.borderRadius = '5px';
    stats.innerHTML = `
      <div style="color:#f4c56a;font-weight:700;letter-spacing:0.08em;margin-bottom:4px;">EXPLORATION</div>
      <div>Rooms Visited: <b>${state.progression.visitedRooms.length} / ${ROOMS.length}</b></div>
      <div>Golden Feathers: <b>${state.progression.goldenFeathers} / 7</b></div>
      <div>Bosses Defeated: <b>${state.progression.defeatedBosses.length} / 13</b></div>
      <div>Lost Spirits: <b>${state.progression.spiritsCollected} / 20</b></div>
    `;
    this.sidebar.appendChild(stats);

    const legend = document.createElement('div');
    legend.style.fontSize = '11px';
    legend.style.color = '#c7b599';
    legend.innerHTML = `
      <div><span style="color:#ffe478;">●</span> Current Position &nbsp; <span style="color:#f49a42;">▲</span> Save Tent</div>
      <div><span style="color:#e65862;">☠</span> Boss Arena &nbsp; <span style="color:#ffdf6e;">🪶</span> Golden Feather</div>
    `;
    this.sidebar.appendChild(legend);

    const ftTitle = document.createElement('div');
    ftTitle.style.fontSize = '11px';
    ftTitle.style.letterSpacing = '0.12em';
    ftTitle.style.color = '#e5b868';
    ftTitle.style.marginTop = '4px';
    ftTitle.textContent = 'FAST TRAVEL SAVE TENTS';
    this.sidebar.appendChild(ftTitle);

    if (state.progression.activatedSaveTents.length === 0) {
      const none = document.createElement('div');
      none.style.fontSize = '12px';
      none.style.color = '#9e9078';
      none.textContent = 'Rest at Save Tents across the kingdom to unlock Fast Travel.';
      this.sidebar.appendChild(none);
    } else {
      for (const roomId of state.progression.activatedSaveTents) {
        const room = getRoom(roomId);
        const biome = room ? getBiome(room.biomeId) : undefined;
        const btn = document.createElement('button');
        btn.className = `kd-btn kd-btn-sm ${roomId === state.roomId ? 'kd-btn-active' : ''}`;
        btn.style.textAlign = 'left';
        btn.innerHTML = `
          <div style="font-weight:700;">▲ ${room?.name ?? roomId}</div>
          <div style="font-size:10px;opacity:0.8;">${biome?.name ?? ''}</div>
        `;
        btn.onclick = () => this.cb.onFastTravel(roomId);
        this.sidebar.appendChild(btn);
      }
    }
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
    ctx.fillStyle = '#0b0a12';
    ctx.fillRect(0, 0, cssW, cssH);

    // Subtle cartography grid
    ctx.strokeStyle = 'rgba(216, 177, 108, 0.06)';
    ctx.lineWidth = 1;
    const step = this.zoom * 2;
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

    const visited = new Set(state.progression.visitedRooms);
    const tents = new Set(state.progression.activatedSaveTents);
    const defeated = new Set(state.progression.defeatedBosses);
    const collected = new Set(state.progression.collectedPickups);

    // Draw rooms
    for (let i = 0; i < ROOMS.length; i++) {
      const r = ROOMS[i];
      const isVisited = visited.has(r.id) || r.id === state.roomId;
      if (!isVisited && !state.progression.mapMarkersOwned) continue;

      const rx = this.panX + r.mapPos.x * this.zoom;
      const ry = this.panY + r.mapPos.y * this.zoom;
      const rw = Math.max(14, r.mapPos.w * this.zoom);
      const rh = Math.max(10, r.mapPos.h * this.zoom);
      if (rx + rw < -40 || rx > cssW + 40 || ry + rh < -40 || ry > cssH + 40) continue;

      const biome = getBiome(r.biomeId);
      const fill = biome?.palette.tileFill ?? '#4f4a5c';
      const glow = biome?.palette.accentGlow ?? '#f2a442';

      ctx.fillStyle = isVisited ? fill : 'rgba(65, 60, 78, 0.25)';
      ctx.fillRect(rx + 1, ry + 1, rw - 2, rh - 2);

      const isCurrent = r.id === state.roomId;
      const isHover = this.hoveredRoom?.id === r.id;
      ctx.strokeStyle = isCurrent ? '#fff2b2' : isHover ? glow : isVisited ? 'rgba(232,208,162,0.65)' : 'rgba(180,170,150,0.28)';
      ctx.lineWidth = isCurrent || isHover ? 2.5 : 1.2;
      ctx.strokeRect(rx + 1, ry + 1, rw - 2, rh - 2);

      const cx = rx + rw * 0.5;
      const cy = ry + rh * 0.5;

      // Save Tent marker
      if (r.isSaveTentRoom && (isVisited || state.progression.mapMarkersOwned)) {
        ctx.fillStyle = tents.has(r.id) ? '#ffaa44' : '#7a6856';
        ctx.beginPath();
        ctx.moveTo(cx, cy - 6);
        ctx.lineTo(cx + 6, cy + 5);
        ctx.lineTo(cx - 6, cy + 5);
        ctx.closePath();
        ctx.fill();
      }

      // Boss arena icon
      if (r.isBossArena && r.bossId) {
        const dead = defeated.has(r.bossId);
        ctx.fillStyle = dead ? '#6c7a6e' : '#f0525c';
        ctx.beginPath();
        ctx.arc(cx, cy, 4.5, 0, Math.PI * 2);
        ctx.fill();
      }

      // Uncollected Golden Feather icon
      const hasFeather = r.pickups.some((pk) => pk.kind === 'golden_feather' && !collected.has(pk.id));
      if (hasFeather) {
        ctx.fillStyle = '#ffe26a';
        ctx.beginPath();
        ctx.arc(rx + rw - 6, ry + 6, 3.5, 0, Math.PI * 2);
        ctx.fill();
      }

      // Current player amber beacon
      if (isCurrent) {
        ctx.fillStyle = '#fff5b8';
        ctx.beginPath();
        ctx.arc(cx, cy, 5, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#f28c28';
        ctx.lineWidth = 2;
        ctx.stroke();
      }
    }

    ctx.restore();

    const focusRoom = this.hoveredRoom ?? getRoom(state.roomId);
    if (focusRoom) {
      const b = getBiome(focusRoom.biomeId);
      const canTravel = tents.has(focusRoom.id);
      this.hoverLabel.textContent = `${b?.name ?? focusRoom.biomeId} — ${focusRoom.name}${
        canTravel ? ' · [Click to Fast Travel]' : ''
      }`;
    } else {
      this.hoverLabel.textContent = '';
    }
  }

  public dispose(): void {
    this.root.remove();
  }
}
