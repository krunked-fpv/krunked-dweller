/**
 * Krunked Dweller — Interactive Pannable / Zoomable 2D Kingdom Map
 *
 * Displays all visited rooms color-coded by biome, player position marker,
 * Golden Feather / Boss / Save Tent icons, and click-to-Fast-Travel between
 * activated Save Tents.
 */

import type { BiomeId, RoomDef, SimState } from '../contracts/index.ts';
import { BIOMES, getBiome } from '../data/biomes.ts';
import { getBossDef } from '../data/bosses.ts';
import { getRoom, ROOMS } from '../data/world.ts';
import { ensureStorybookUiStyles } from './HudOverlay.ts';

export interface KingdomMapCallbacks {
  onFastTravel: (roomId: string) => void;
  onClose: () => void;
}

const MIN_ZOOM = 6;
const MAX_ZOOM = 72;

export class KingdomMapView {
  private readonly root: HTMLDivElement;
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D | null;
  private readonly sidebar: HTMLDivElement;
  private readonly hoverLabel: HTMLDivElement;
  private readonly cb: KingdomMapCallbacks;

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
  private lastRoomsLen = -1;
  private boundsMinX = 0;
  private boundsMinY = 0;
  private boundsMaxX = 32;
  private boundsMaxY = 12;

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
    frame.style.width = 'min(1080px, 95vw)';
    frame.style.height = 'min(700px, 91vh)';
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
        <div style="font-size:11px;color:#bda98b;">Drag to pan · Scroll to zoom · Click any lit Save Tent campfire to Fast Travel</div>
      </div>
    `;

    const controls = document.createElement('div');
    controls.style.display = 'flex';
    controls.style.gap = '6px';

    const zoomOut = document.createElement('button');
    zoomOut.className = 'kd-btn kd-btn-sm';
    zoomOut.textContent = '−';
    zoomOut.onclick = () => {
      this.zoomAroundCenter(0.8);
      this.redraw();
    };

    const zoomIn = document.createElement('button');
    zoomIn.className = 'kd-btn kd-btn-sm';
    zoomIn.textContent = '+';
    zoomIn.onclick = () => {
      this.zoomAroundCenter(1.25);
      this.redraw();
    };

    const fitBtn = document.createElement('button');
    fitBtn.className = 'kd-btn kd-btn-sm';
    fitBtn.textContent = 'FIT KINGDOM';
    fitBtn.onclick = () => {
      this.fitKingdomBounds();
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

    controls.append(zoomOut, zoomIn, fitBtn, centerBtn, closeBtn);
    header.appendChild(controls);
    frame.appendChild(header);

    // Content Split (Canvas + Exploration / Biome Legend / Fast Travel Sidebar)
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
    this.hoverLabel.style.right = '14px';
    this.hoverLabel.style.maxWidth = '560px';
    this.hoverLabel.style.padding = '7px 12px';
    this.hoverLabel.style.background = 'rgba(14, 12, 22, 0.9)';
    this.hoverLabel.style.border = '1px solid rgba(216,177,108,0.42)';
    this.hoverLabel.style.borderRadius = '4px';
    this.hoverLabel.style.fontSize = '12px';
    this.hoverLabel.style.color = '#efe1c4';
    this.hoverLabel.style.pointerEvents = 'none';
    mapPane.appendChild(this.hoverLabel);

    this.sidebar = document.createElement('div');
    this.sidebar.style.width = '268px';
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
        const rect = this.canvas.getBoundingClientRect();
        const factor = e.deltaY < 0 ? 1.15 : 0.87;
        this.zoomAroundPoint(e.clientX - rect.left, e.clientY - rect.top, factor);
        this.redraw();
      },
      { passive: false },
    );
  }

  public update(state: SimState): void {
    if (state.screen !== 'MAP') {
      this.root.style.display = 'none';
      this.centeredOnce = false;
      this.highlightedBiome = null;
      this.lastSidebarKey = '';
      return;
    }

    this.root.style.display = 'flex';
    this.currentState = state;
    this.refreshKingdomBounds();
    if (!this.centeredOnce) {
      this.centeredOnce = true;
      this.fitKingdomBounds();
    }

    const sbKey = `${state.roomId}:${ROOMS.length}:${state.progression.activatedSaveTents.join(',')}:${state.progression.visitedRooms.length}:${state.progression.goldenFeathers}:${state.progression.defeatedBosses.length}:${state.progression.mapMarkersOwned ? 1 : 0}:${state.progression.spiritsCollected}:${this.highlightedBiome ?? ''}`;
    if (sbKey !== this.lastSidebarKey) {
      this.lastSidebarKey = sbKey;
      this.renderSidebar(state);
    }

    this.redraw();
  }

  /** Dynamically frames the entire kingdom (whether 14 or 74 rooms) with comfortable margins. */
  private fitKingdomBounds(): void {
    this.refreshKingdomBounds();
    const rect = this.canvas.getBoundingClientRect();
    const w = Math.max(320, rect.width || 720);
    const h = Math.max(240, rect.height || 520);
    const spanX = Math.max(4, this.boundsMaxX - this.boundsMinX);
    const spanY = Math.max(4, this.boundsMaxY - this.boundsMinY);
    const padPx = 48;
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
    if (!this.currentState) return null;
    const rect = this.canvas.getBoundingClientRect();
    const mx = clientX - rect.left;
    const my = clientY - rect.top;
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
      <div style="font-size:11px;color:${state.progression.mapMarkersOwned ? '#9ee8b8' : '#9c8f7a'};margin-top:3px;">
        ${state.progression.mapMarkersOwned ? "✓ Cartographer's Pins Active" : "Buy Cartographer's Pins to reveal all caches"}
      </div>
    `;
    this.sidebar.appendChild(stats);

    const legend = document.createElement('div');
    legend.style.fontSize = '11px';
    legend.style.lineHeight = '1.65';
    legend.style.color = '#c7b599';
    legend.style.padding = '6px 8px';
    legend.style.background = 'rgba(16, 14, 24, 0.65)';
    legend.style.borderRadius = '4px';
    legend.innerHTML = `
      <div><span style="color:#ffe478;">●</span> Cinder &nbsp; <span style="color:#ffaa44;">▲</span> Save Tent</div>
      <div><span style="color:#f0525c;">☠</span> Boss &nbsp; <span style="color:#7c8c84;">✕</span> Vanquished</div>
      <div><span style="color:#ffe26a;">◆</span> Golden Feather &nbsp; <span style="color:#6cf0d8;">◇</span> Trinket Pin</div>
    `;
    this.sidebar.appendChild(legend);

    // Fast Travel Save Tents
    const ftTitle = document.createElement('div');
    ftTitle.style.fontSize = '11px';
    ftTitle.style.letterSpacing = '0.12em';
    ftTitle.style.color = '#e5b868';
    ftTitle.style.marginTop = '2px';
    ftTitle.textContent = `FAST TRAVEL TENTS (${state.progression.activatedSaveTents.length})`;
    this.sidebar.appendChild(ftTitle);

    if (state.progression.activatedSaveTents.length === 0) {
      const none = document.createElement('div');
      none.style.fontSize = '11px';
      none.style.color = '#9e9078';
      none.textContent = 'Rest at Save Tents across the kingdom to unlock 1-click Fast Travel.';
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

    // 15-Biome Color Legend
    const visitedSet = new Set(state.progression.visitedRooms);
    visitedSet.add(state.roomId);
    const biomeTitle = document.createElement('div');
    biomeTitle.style.fontSize = '11px';
    biomeTitle.style.letterSpacing = '0.12em';
    biomeTitle.style.color = '#e5b868';
    biomeTitle.style.marginTop = '4px';
    biomeTitle.textContent = 'BIOME REALMS';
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
      row.style.display = 'flex';
      row.style.alignItems = 'center';
      row.style.justifyContent = 'space-between';
      row.style.gap = '6px';
      row.style.padding = '4px 7px';
      row.style.borderRadius = '4px';
      row.style.cursor = discovered ? 'pointer' : 'default';
      row.style.border =
        this.highlightedBiome === biome.id
          ? `1px solid ${biome.palette.accentGlow}`
          : '1px solid rgba(216,177,108,0.16)';
      row.style.background =
        this.highlightedBiome === biome.id ? 'rgba(64, 52, 34, 0.45)' : 'rgba(18, 16, 26, 0.65)';
      row.style.color = discovered ? '#e6d8be' : '#6f6659';
      row.style.fontSize = '11px';
      row.style.textAlign = 'left';

      row.innerHTML = `
        <span style="display:flex;align-items:center;gap:6px;min-width:0;">
          <span style="width:10px;height:10px;border-radius:2px;flex-shrink:0;background:${discovered ? biome.palette.tileHighlight : '#2d2938'};border:1px solid ${discovered ? biome.palette.accentGlow : '#4a4554'};"></span>
          <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${discovered ? biome.name : 'Uncharted Realm'}</span>
        </span>
        <span style="font-size:10px;opacity:0.8;flex-shrink:0;">${visitedInBiome}/${roomsInBiome.length}</span>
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
    ctx.fillStyle = '#0b0a12';
    ctx.fillRect(0, 0, cssW, cssH);

    // Subtle cartography grid
    ctx.strokeStyle = 'rgba(216, 177, 108, 0.06)';
    ctx.lineWidth = 1;
    const step = Math.max(16, this.zoom * 2);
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
    const fogNeighbors = this.computeFogNeighbors(visited, state.roomId);
    const tents = new Set(state.progression.activatedSaveTents);
    const defeated = new Set(state.progression.defeatedBosses);
    const collected = new Set(state.progression.collectedPickups);
    const hasPins = state.progression.mapMarkersOwned;

    const roomLookup = new Map<string, RoomDef>();
    for (let i = 0; i < ROOMS.length; i++) {
      roomLookup.set(ROOMS[i].id, ROOMS[i]);
    }

    // Subtle corridor connections between revealed rooms
    ctx.strokeStyle = 'rgba(216, 184, 128, 0.22)';
    ctx.lineWidth = Math.max(1.2, this.zoom * 0.08);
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

    // Draw rooms
    for (let i = 0; i < ROOMS.length; i++) {
      const r = ROOMS[i];
      const isVisited = visited.has(r.id) || r.id === state.roomId;
      const isFogNeighbor = !isVisited && fogNeighbors.has(r.id);
      if (!isVisited && !isFogNeighbor && !hasPins) continue;

      const rx = this.panX + r.mapPos.x * this.zoom;
      const ry = this.panY + r.mapPos.y * this.zoom;
      const rw = Math.max(12, r.mapPos.w * this.zoom);
      const rh = Math.max(9, r.mapPos.h * this.zoom);
      if (rx + rw < -40 || rx > cssW + 40 || ry + rh < -40 || ry > cssH + 40) continue;

      const biome = getBiome(r.biomeId);
      const fill = biome?.palette.tileFill ?? '#4f4a5c';
      const glow = biome?.palette.accentGlow ?? '#f2a442';
      const isBiomeHighlight = this.highlightedBiome === r.biomeId;

      ctx.fillStyle = isVisited ? fill : isFogNeighbor ? 'rgba(48, 44, 64, 0.42)' : 'rgba(62, 56, 78, 0.28)';
      ctx.fillRect(rx + 1, ry + 1, rw - 2, rh - 2);

      const isCurrent = r.id === state.roomId;
      const isHover = this.hoveredRoom?.id === r.id;
      ctx.strokeStyle = isCurrent
        ? '#fff2b2'
        : isHover || isBiomeHighlight
          ? glow
          : isVisited
            ? 'rgba(232,208,162,0.7)'
            : 'rgba(180,170,150,0.34)';
      ctx.lineWidth = isCurrent || isHover ? 2.6 : isBiomeHighlight ? 2.0 : 1.1;
      if (!isVisited) {
        ctx.setLineDash([3, 3]);
      }
      ctx.strokeRect(rx + 1, ry + 1, rw - 2, rh - 2);
      ctx.setLineDash([]);

      const cx = rx + rw * 0.5;
      const cy = ry + rh * 0.5;

      // Save Tent campfire icon (clickable for 1-click Fast Travel!)
      if (r.isSaveTentRoom && (isVisited || hasPins)) {
        const lit = tents.has(r.id);
        const s = Math.max(4.5, Math.min(7.5, this.zoom * 0.28));
        if (lit) {
          ctx.fillStyle = 'rgba(255, 174, 68, 0.34)';
          ctx.beginPath();
          ctx.arc(cx, cy, s * 1.65, 0, Math.PI * 2);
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

      // Boss skull / crown marker (crossed out once defeated!)
      if (r.isBossArena && r.bossId && (isVisited || hasPins || isFogNeighbor)) {
        const dead = defeated.has(r.bossId);
        const isEmpress = r.bossId === 'briar_empress';
        const bs = Math.max(4.5, Math.min(7, this.zoom * 0.26));
        ctx.fillStyle = dead ? '#5e6b66' : isEmpress ? '#ffbf48' : '#f0525c';
        if (isEmpress) {
          // Crown silhouette for final boss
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
          // Skull silhouette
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

      // Uncollected Golden Feather pin (always shown on visited rooms, and globally when mapMarkersOwned!)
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

      // Uncollected Trinket pin (revealed when progression.mapMarkersOwned is true!)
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

    ctx.restore();

    const focusRoom = this.hoveredRoom ?? getRoom(state.roomId);
    if (focusRoom) {
      const b = getBiome(focusRoom.biomeId);
      const isVis = visited.has(focusRoom.id) || focusRoom.id === state.roomId;
      const tags: string[] = [];
      if (tents.has(focusRoom.id)) tags.push('Click to Fast Travel');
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
      const title = isVis || hasPins ? `${b?.name ?? focusRoom.biomeId} — ${focusRoom.name}` : `${b?.name ?? focusRoom.biomeId} — Unexplored Chamber`;
      this.hoverLabel.textContent = tags.length > 0 ? `${title} · [${tags.join(' · ')}]` : title;
    } else {
      this.hoverLabel.textContent = '';
    }
  }

  public dispose(): void {
    this.root.remove();
  }
}
