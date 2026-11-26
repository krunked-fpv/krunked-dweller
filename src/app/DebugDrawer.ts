/**
 * Krunked Dweller — Live Developer & Telemetry Debug Drawer (F9)
 *
 * Displays live FPS, targetFps, simHz, tick, roomId, biomeId, entityCount,
 * deterministic state hash, and assetMode, plus one-click Room/Boss Warps,
 * ability/trinket/spark/feather grants, God Mode, Step +60 Ticks, and Save Reset.
 */

import type { BossId, DebugBridge, SimState } from '../contracts/index.ts';
import { BOSSES } from '../data/bosses.ts';
import { ROOMS } from '../data/world.ts';
import { ensureStorybookUiStyles } from '../ui/HudOverlay.ts';

export class DebugDrawer {
  private readonly root: HTMLDivElement;
  private readonly metricsPre: HTMLPreElement;
  private readonly roomSelect: HTMLSelectElement;
  private readonly bossSelect: HTMLSelectElement;
  private readonly godBtn: HTMLButtonElement;
  private readonly assetBtn: HTMLButtonElement;
  private visible = false;
  private populated = false;
  private lastRoomCount = -1;
  private bridge: DebugBridge | null = null;

  constructor(parent: HTMLElement) {
    ensureStorybookUiStyles();

    this.root = document.createElement('div');
    this.root.className = 'kd-panel';
    this.root.style.position = 'absolute';
    this.root.style.top = '12px';
    this.root.style.right = '12px';
    this.root.style.width = '328px';
    this.root.style.maxHeight = '92vh';
    this.root.style.overflowY = 'auto';
    this.root.style.padding = '12px 14px';
    this.root.style.display = 'none';
    this.root.style.flexDirection = 'column';
    this.root.style.gap = '9px';
    this.root.style.zIndex = '50';
    this.root.style.pointerEvents = 'auto';
    this.root.style.fontSize = '12px';

    const header = document.createElement('div');
    header.style.display = 'flex';
    header.style.justifyContent = 'space-between';
    header.style.alignItems = 'center';
    header.innerHTML = `<strong style="letter-spacing:0.1em;color:#f5c56b;">DEBUG DRAWER (F9)</strong>`;
    const close = document.createElement('button');
    close.className = 'kd-btn kd-btn-sm';
    close.textContent = '×';
    close.onclick = () => this.setVisible(false);
    header.appendChild(close);
    this.root.appendChild(header);

    this.metricsPre = document.createElement('pre');
    this.metricsPre.style.margin = '0';
    this.metricsPre.style.padding = '8px';
    this.metricsPre.style.background = 'rgba(7, 6, 12, 0.85)';
    this.metricsPre.style.border = '1px solid rgba(216,177,108,0.28)';
    this.metricsPre.style.borderRadius = '4px';
    this.metricsPre.style.fontSize = '11px';
    this.metricsPre.style.lineHeight = '1.45';
    this.metricsPre.style.fontFamily = 'ui-monospace, SFMono-Regular, Consolas, monospace';
    this.metricsPre.style.color = '#d9e8dc';
    this.metricsPre.style.whiteSpace = 'pre-wrap';
    this.root.appendChild(this.metricsPre);

    // Room Warp Row
    const roomRow = document.createElement('div');
    roomRow.style.display = 'flex';
    roomRow.style.gap = '5px';
    this.roomSelect = document.createElement('select');
    this.roomSelect.style.flex = '1';
    this.roomSelect.style.background = '#151320';
    this.roomSelect.style.color = '#f0e2c6';
    this.roomSelect.style.border = '1px solid rgba(216,177,108,0.4)';
    this.roomSelect.style.borderRadius = '4px';
    this.roomSelect.style.padding = '4px';
    this.roomSelect.style.fontSize = '11px';

    const warpRoomBtn = document.createElement('button');
    warpRoomBtn.className = 'kd-btn kd-btn-sm';
    warpRoomBtn.textContent = 'WARP';
    warpRoomBtn.onclick = () => {
      if (this.roomSelect.value) {
        this.bridge?.warpToRoom(this.roomSelect.value);
      }
    };
    roomRow.append(this.roomSelect, warpRoomBtn);
    this.root.appendChild(roomRow);

    // Boss Arena Warp Row
    const bossRow = document.createElement('div');
    bossRow.style.display = 'flex';
    bossRow.style.gap = '5px';
    this.bossSelect = document.createElement('select');
    this.bossSelect.style.flex = '1';
    this.bossSelect.style.background = '#151320';
    this.bossSelect.style.color = '#f0e2c6';
    this.bossSelect.style.border = '1px solid rgba(216,177,108,0.4)';
    this.bossSelect.style.borderRadius = '4px';
    this.bossSelect.style.padding = '4px';
    this.bossSelect.style.fontSize = '11px';

    const warpBossBtn = document.createElement('button');
    warpBossBtn.className = 'kd-btn kd-btn-sm';
    warpBossBtn.textContent = 'BOSS';
    warpBossBtn.onclick = () => {
      if (this.bossSelect.value) {
        this.bridge?.warpToBoss(this.bossSelect.value as BossId);
      }
    };
    bossRow.append(this.bossSelect, warpBossBtn);
    this.root.appendChild(bossRow);

    // Quick Grants & Simulation Buttons
    const grid = document.createElement('div');
    grid.style.display = 'grid';
    grid.style.gridTemplateColumns = '1fr 1fr';
    grid.style.gap = '6px';

    const makeBtn = (label: string, onClick: () => void): HTMLButtonElement => {
      const b = document.createElement('button');
      b.className = 'kd-btn kd-btn-sm';
      b.textContent = label;
      b.onclick = onClick;
      return b;
    };

    grid.append(
      makeBtn('ALL ABILITIES', () => this.bridge?.grantAllAbilities()),
      makeBtn('ALL TRINKETS', () => this.bridge?.grantAllTrinkets()),
      makeBtn('+500 SPARKS', () => this.bridge?.grantSparks(500)),
      makeBtn('+7 FEATHERS', () => this.bridge?.grantFeathers(7)),
      makeBtn('UNLOCK ALL MAP', () => this.unlockAllMap()),
      makeBtn('FULL KIT', () => this.grantFullKit()),
      makeBtn('STEP +60 TICKS', () => {
        this.bridge?.stepTicks(60);
      }),
      makeBtn('BOSS -100 HP', () => this.bridge?.damageBoss(100)),
    );

    this.godBtn = makeBtn('GOD MODE: OFF', () => {
      const st = this.bridge?.getState();
      if (st) this.bridge?.setGodMode(!st.player.godMode);
    });
    this.assetBtn = makeBtn('ASSET: BUILTIN', () => {
      const m = this.bridge?.getMetrics();
      if (m) {
        void this.bridge?.setAssetMode(m.assetMode === 'BUILTIN' ? 'CUSTOM_PACK' : 'BUILTIN');
      }
    });
    const resetBtn = makeBtn('RESET SAVE', () => this.bridge?.resetSave());
    resetBtn.style.gridColumn = 'span 2';

    grid.append(this.godBtn, this.assetBtn, resetBtn);
    this.root.appendChild(grid);

    parent.appendChild(this.root);
  }

  public bindBridge(bridge: DebugBridge): void {
    this.bridge = bridge;
  }

  public toggle(): void {
    this.setVisible(!this.visible);
  }

  public isVisible(): boolean {
    return this.visible;
  }

  public setVisible(show: boolean): void {
    this.visible = show;
    this.root.style.display = show ? 'flex' : 'none';
    if (show) {
      this.refreshRoomDropdownIfNeeded(true);
    }
  }

  private unlockAllMap(): void {
    const st = this.bridge?.getState();
    if (!st) return;
    st.progression.mapMarkersOwned = true;
    for (const r of ROOMS) {
      if (!st.progression.visitedRooms.includes(r.id)) {
        st.progression.visitedRooms.push(r.id);
      }
      if (r.isSaveTentRoom && !st.progression.activatedSaveTents.includes(r.id)) {
        st.progression.activatedSaveTents.push(r.id);
      }
    }
  }

  private grantFullKit(): void {
    if (!this.bridge) return;
    this.bridge.grantAllAbilities();
    this.bridge.grantAllTrinkets();
    this.bridge.grantSparks(500);
    this.bridge.grantFeathers(7);
    const st = this.bridge.getState();
    st.player.workshopTokens += 10;
    st.player.trinketSlotCapacity = Math.max(st.player.trinketSlotCapacity, 12);
    st.progression.scroungeRescued = true;
    st.progression.goldenKeyOwned = true;
    this.unlockAllMap();
  }

  private refreshRoomDropdownIfNeeded(forceSyncCurrent: boolean): void {
    const prevValue = this.roomSelect.value;
    if (!this.populated || this.lastRoomCount !== ROOMS.length) {
      this.lastRoomCount = ROOMS.length;
      this.roomSelect.innerHTML = '';
      for (const r of ROOMS) {
        const opt = document.createElement('option');
        opt.value = r.id;
        opt.textContent = `[${r.biomeId}] ${r.id} — ${r.name}`;
        this.roomSelect.appendChild(opt);
      }
      if (!this.populated) {
        this.bossSelect.innerHTML = '';
        for (const b of BOSSES) {
          const opt = document.createElement('option');
          opt.value = b.id;
          opt.textContent = `${b.name} (${b.baseHp} HP)`;
          this.bossSelect.appendChild(opt);
        }
      }
      this.populated = true;
      if (prevValue && ROOMS.some((r) => r.id === prevValue)) {
        this.roomSelect.value = prevValue;
      }
    }
    if (forceSyncCurrent && this.bridge) {
      const curRoomId = this.bridge.getState().roomId;
      if (ROOMS.some((r) => r.id === curRoomId)) {
        this.roomSelect.value = curRoomId;
      }
    }
  }

  public update(state: SimState): void {
    if (!this.visible || !this.bridge) return;
    this.refreshRoomDropdownIfNeeded(false);

    const m = this.bridge.getMetrics();
    const p = state.player;
    const bossLine = state.boss
      ? `Boss: ${state.boss.id} (${Math.ceil(state.boss.hp)}/${state.boss.maxHp} P${state.boss.phase})`
      : 'Boss: none';

    this.metricsPre.textContent = [
      `FPS: ${m.fps.toFixed(1)} / Target ${m.targetFps} | Sim: ${m.simHz}Hz`,
      `Tick: ${m.tick} | Screen: ${state.screen}`,
      `Room: ${m.roomId} (${m.biomeId})`,
      `Player: (${Math.round(p.x)}, ${Math.round(p.y)}) v=(${p.vx.toFixed(1)}, ${p.vy.toFixed(1)})`,
      `HP: ${Math.ceil(p.hp)}/${p.maxHp} | Vials: ${p.oilVials} | Entities: ${m.entityCount}`,
      bossLine,
      `Hash: ${m.hash}`,
      `Assets: ${m.assetMode} (Pack: ${m.customPackReady ? 'READY' : 'NONE'})`,
    ].join('\n');

    this.godBtn.textContent = `GOD MODE: ${p.godMode ? 'ON' : 'OFF'}`;
    this.godBtn.className = `kd-btn kd-btn-sm ${p.godMode ? 'kd-btn-active' : ''}`;
    this.assetBtn.textContent = `ASSET: ${m.assetMode}`;
  }

  public dispose(): void {
    this.root.remove();
  }
}
