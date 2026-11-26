import { PHYSICS, TILE, type RoomDef, type SimState } from '../contracts/index.ts';

export interface SweepMoveResult {
  grounded: boolean;
  hitCeiling: boolean;
  wallDir: -1 | 0 | 1;
  onNet: boolean;
  inWater: boolean;
  inWind: boolean;
  hitSpike: boolean;
  hitBouncePad: boolean;
}

const MAX_SWEEP_STEP = 16;
const EPS = 0.001;
const CRUMBLE_SHAKE_TICKS = 30;
const CRUMBLE_RESPAWN_TICKS = 180;

/**
 * Resolves effective tile at grid coordinate `(col, row)` accounting for
 * broken walls, crumble tile states, active boss gates, golden feather gates,
 * and walk-through secret walls.
 */
export function getTileAt(room: RoomDef, state: SimState, col: number, row: number): number {
  if (!room || !room.tiles || col < 0 || row < 0 || col >= room.cols || row >= room.rows) {
    return TILE.EMPTY;
  }

  const tile = room.tiles[row * room.cols + col] ?? TILE.EMPTY;

  switch (tile) {
    case TILE.BREAKABLE: {
      const key = `${room.id}:${col},${row}`;
      if (state.progression.brokenWalls.includes(key)) {
        return TILE.EMPTY;
      }
      return TILE.BREAKABLE;
    }
    case TILE.CRUMBLE: {
      for (let i = 0; i < state.crumbleTiles.length; i++) {
        const ct = state.crumbleTiles[i];
        if (ct.col === col && ct.row === row) {
          return ct.state === 'broken' ? TILE.EMPTY : TILE.CRUMBLE;
        }
      }
      return TILE.CRUMBLE;
    }
    case TILE.BOSS_GATE: {
      return state.boss?.active && !state.boss.defeated ? TILE.SOLID : TILE.EMPTY;
    }
    case TILE.GOLDEN_GATE: {
      if (state.progression.goldenFeathers >= 7 || state.progression.goldenKeyOwned) {
        return TILE.EMPTY;
      }
      return TILE.GOLDEN_GATE;
    }
    case TILE.SECRET_WALL: {
      // Walk-through secret wall (visually disguised until revealed by Watcher's Lens)
      return TILE.SECRET_WALL;
    }
    default:
      return tile;
  }
}

/**
 * Returns true if tile blocks movement on all sides.
 * SECRET_WALL, ONEWAY, NET, WATER, WIND_UP, SPIKE, and BOUNCE_PAD are non-solid here.
 */
export function isSolidTile(tile: number): boolean {
  return (
    tile === TILE.SOLID ||
    tile === TILE.BREAKABLE ||
    tile === TILE.CRUMBLE ||
    tile === TILE.GOLDEN_GATE ||
    tile === TILE.BOSS_GATE
  );
}

function isBlockingTile(tile: number, collideWater: boolean): boolean {
  return isSolidTile(tile) || (collideWater && tile === TILE.WATER);
}

export function checkPointSolid(room: RoomDef, state: SimState, x: number, y: number): boolean {
  const col = Math.floor(x / PHYSICS.TILE_SIZE);
  const row = Math.floor(y / PHYSICS.TILE_SIZE);
  return isSolidTile(getTileAt(room, state, col, row));
}

export function checkAabbOverlap(
  ax: number,
  ay: number,
  aw: number,
  ah: number,
  bx: number,
  by: number,
  bw: number,
  bh: number,
): boolean {
  return ax < bx + bw && ax + aw > bx && ay < by + bh && ay + ah > by;
}

/**
 * Triggers a crumble platform when stepped on by the player.
 */
export function triggerCrumbleTile(state: SimState, col: number, row: number): void {
  for (let i = 0; i < state.crumbleTiles.length; i++) {
    const ct = state.crumbleTiles[i];
    if (ct.col === col && ct.row === row) {
      if (ct.state === 'solid') {
        ct.state = 'shaking';
        ct.timer = CRUMBLE_SHAKE_TICKS;
      }
      return;
    }
  }
  state.crumbleTiles.push({
    col,
    row,
    state: 'shaking',
    timer: CRUMBLE_SHAKE_TICKS,
  });
}

/**
 * Advances active crumble tile timers (shaking -> broken -> solid).
 */
export function stepCrumbleTiles(state: SimState): void {
  for (let i = 0; i < state.crumbleTiles.length; i++) {
    const ct = state.crumbleTiles[i];
    if (ct.state === 'shaking') {
      ct.timer -= 1;
      if (ct.timer <= 0) {
        ct.state = 'broken';
        ct.timer = CRUMBLE_RESPAWN_TICKS;
      }
    } else if (ct.state === 'broken') {
      ct.timer -= 1;
      if (ct.timer <= 0) {
        ct.state = 'solid';
        ct.timer = 0;
      }
    }
  }
}

/**
 * Shatters a TILE.BREAKABLE cell and records it persistently in `progression.brokenWalls`.
 */
export function breakWallTile(state: SimState, room: RoomDef, col: number, row: number): boolean {
  if (getTileAt(room, state, col, row) !== TILE.BREAKABLE) {
    return false;
  }
  const key = `${room.id}:${col},${row}`;
  if (!state.progression.brokenWalls.includes(key)) {
    state.progression.brokenWalls.push(key);
  }
  return true;
}

function hasSolidInBox(
  room: RoomDef,
  state: SimState,
  left: number,
  right: number,
  top: number,
  bottom: number,
  collideWater: boolean,
): boolean {
  const ts = PHYSICS.TILE_SIZE;
  const c0 = Math.floor((left + EPS) / ts);
  const c1 = Math.floor((right - EPS) / ts);
  const r0 = Math.floor((top + EPS) / ts);
  const r1 = Math.floor((bottom - EPS) / ts);
  for (let r = r0; r <= r1; r++) {
    for (let c = c0; c <= c1; c++) {
      if (isBlockingTile(getTileAt(room, state, c, r), collideWater)) {
        return true;
      }
    }
  }
  return false;
}

/**
 * Axis-separated swept sub-stepped collision (`max step <= 16px`) against `TILE_SIZE = 192` grid.
 * Entity origin `(x, y)` is horizontally centered at feet bottom.
 */
export function moveEntitySwept(
  room: RoomDef,
  state: SimState,
  entity: { x: number; y: number; vx: number; vy: number },
  halfW: number,
  height: number,
  opts?: { ignoreOneWay?: boolean; isPlayer?: boolean; collideWater?: boolean },
): SweepMoveResult {
  const ts = PHYSICS.TILE_SIZE;
  const ignoreOneWay = Boolean(opts?.ignoreOneWay);
  const isPlayer = Boolean(opts?.isPlayer);
  const collideWater = Boolean(opts?.collideWater);

  let grounded = false;
  let hitCeiling = false;
  let wallDir: -1 | 0 | 1 = 0;
  let onNet = false;
  let inWater = false;
  let inWind = false;
  let hitSpike = false;
  let hitBouncePad = false;

  // -------------------------------------------------------------------------
  // 1. Horizontal swept sub-steps
  // -------------------------------------------------------------------------
  const totalDx = entity.vx;
  if (totalDx !== 0) {
    const stepsX = Math.max(1, Math.ceil(Math.abs(totalDx) / MAX_SWEEP_STEP));
    const stepDx = totalDx / stepsX;

    for (let s = 0; s < stepsX; s++) {
      entity.x += stepDx;
      const topRow = Math.floor((entity.y - height + EPS) / ts);
      const botRow = Math.floor((entity.y - EPS) / ts);

      if (stepDx > 0) {
        const rightCol = Math.floor((entity.x + halfW - EPS) / ts);
        let blocked = false;
        for (let r = topRow; r <= botRow; r++) {
          if (isBlockingTile(getTileAt(room, state, rightCol, r), collideWater)) {
            blocked = true;
            break;
          }
        }
        if (blocked) {
          entity.x = rightCol * ts - halfW;
          entity.vx = 0;
          wallDir = 1;
          break;
        }
      } else {
        const leftCol = Math.floor((entity.x - halfW + EPS) / ts);
        let blocked = false;
        for (let r = topRow; r <= botRow; r++) {
          if (isBlockingTile(getTileAt(room, state, leftCol, r), collideWater)) {
            blocked = true;
            break;
          }
        }
        if (blocked) {
          entity.x = (leftCol + 1) * ts + halfW;
          entity.vx = 0;
          wallDir = -1;
          break;
        }
      }
    }
  }

  // -------------------------------------------------------------------------
  // 2. Vertical swept sub-steps
  // -------------------------------------------------------------------------
  const totalDy = entity.vy;
  if (totalDy !== 0) {
    const stepsY = Math.max(1, Math.ceil(Math.abs(totalDy) / MAX_SWEEP_STEP));
    const stepDy = totalDy / stepsY;

    for (let s = 0; s < stepsY; s++) {
      const prevY = entity.y;
      entity.y += stepDy;

      const leftCol = Math.floor((entity.x - halfW + EPS) / ts);
      const rightCol = Math.floor((entity.x + halfW - EPS) / ts);

      if (stepDy > 0) {
        // Falling / downward motion
        const botRow = Math.floor(entity.y / ts);
        const rowTop = botRow * ts;
        let landed = false;
        let steppedBounce = false;

        for (let c = leftCol; c <= rightCol; c++) {
          const tile = getTileAt(room, state, c, botRow);
          if (isBlockingTile(tile, collideWater)) {
            landed = true;
          } else if (tile === TILE.ONEWAY && !ignoreOneWay && prevY <= rowTop + 2) {
            landed = true;
          } else if (tile === TILE.BOUNCE_PAD && prevY <= rowTop + 12) {
            landed = true;
            steppedBounce = true;
          }
        }

        if (landed) {
          entity.y = rowTop;
          entity.vy = 0;
          grounded = true;
          if (steppedBounce) {
            hitBouncePad = true;
          }
          if (isPlayer) {
            for (let c = leftCol; c <= rightCol; c++) {
              if (getTileAt(room, state, c, botRow) === TILE.CRUMBLE) {
                triggerCrumbleTile(state, c, botRow);
              }
            }
          }
          break;
        }
      } else {
        // Rising / upward motion
        const topRow = Math.floor((entity.y - height + EPS) / ts);
        let blockedLeft = false;
        let blockedRight = false;
        let blockedMid = false;
        let firstBlockedCol = -1;
        let lastBlockedCol = -1;

        for (let c = leftCol; c <= rightCol; c++) {
          if (isBlockingTile(getTileAt(room, state, c, topRow), collideWater)) {
            if (firstBlockedCol === -1) firstBlockedCol = c;
            lastBlockedCol = c;
            if (c === leftCol) blockedLeft = true;
            else if (c === rightCol) blockedRight = true;
            else blockedMid = true;
          }
        }

        if (firstBlockedCol !== -1) {
          let nudged = false;
          // Forgiving upward head-corner nudge for player jumps (CORNER_NUDGE_PX = 14)
          if (isPlayer && !blockedMid && !(blockedLeft && blockedRight)) {
            if (blockedLeft && !blockedRight) {
              const overlap = (firstBlockedCol + 1) * ts - (entity.x - halfW);
              if (overlap > 0 && overlap <= PHYSICS.CORNER_NUDGE_PX) {
                const candidateX = entity.x + overlap + 0.02;
                if (
                  !hasSolidInBox(
                    room,
                    state,
                    candidateX - halfW,
                    candidateX + halfW,
                    entity.y - height,
                    entity.y,
                    collideWater,
                  )
                ) {
                  entity.x = candidateX;
                  nudged = true;
                }
              }
            } else if (blockedRight && !blockedLeft) {
              const overlap = entity.x + halfW - lastBlockedCol * ts;
              if (overlap > 0 && overlap <= PHYSICS.CORNER_NUDGE_PX) {
                const candidateX = entity.x - overlap - 0.02;
                if (
                  !hasSolidInBox(
                    room,
                    state,
                    candidateX - halfW,
                    candidateX + halfW,
                    entity.y - height,
                    entity.y,
                    collideWater,
                  )
                ) {
                  entity.x = candidateX;
                  nudged = true;
                }
              }
            }
          }

          if (!nudged) {
            entity.y = (topRow + 1) * ts + height;
            entity.vy = 0;
            hitCeiling = true;
            break;
          }
        }
      }
    }
  }

  // -------------------------------------------------------------------------
  // 3. Stationary ground support & crumble trigger probe
  // -------------------------------------------------------------------------
  const leftCol = Math.floor((entity.x - halfW + EPS) / ts);
  const rightCol = Math.floor((entity.x + halfW - EPS) / ts);
  if (!grounded && entity.vy >= 0) {
    const footRow = Math.floor((entity.y + 1) / ts);
    const rowTop = footRow * ts;
    if (Math.abs(entity.y - rowTop) <= 2.5) {
      for (let c = leftCol; c <= rightCol; c++) {
        const tile = getTileAt(room, state, c, footRow);
        if (isBlockingTile(tile, collideWater)) {
          grounded = true;
          if (entity.vy > 0) {
            entity.y = rowTop;
            entity.vy = 0;
          }
          if (isPlayer && tile === TILE.CRUMBLE) {
            triggerCrumbleTile(state, c, footRow);
          }
        } else if (tile === TILE.ONEWAY && !ignoreOneWay) {
          grounded = true;
          if (entity.vy > 0) {
            entity.y = rowTop;
            entity.vy = 0;
          }
        } else if (tile === TILE.BOUNCE_PAD) {
          grounded = true;
          hitBouncePad = true;
          if (entity.vy > 0) {
            entity.y = rowTop;
            entity.vy = 0;
          }
        }
      }
    }
  } else if (grounded && isPlayer) {
    // Ensure crumble tiles under stationary player also trigger
    const footRow = Math.floor((entity.y + 1) / ts);
    for (let c = leftCol; c <= rightCol; c++) {
      if (getTileAt(room, state, c, footRow) === TILE.CRUMBLE) {
        triggerCrumbleTile(state, c, footRow);
      }
    }
  }

  // -------------------------------------------------------------------------
  // 4. Wall contact sensor probe (left / right 2px outside hurtbox)
  // -------------------------------------------------------------------------
  if (wallDir === 0) {
    const probeTopRow = Math.floor((entity.y - height + 12) / ts);
    const probeBotRow = Math.floor((entity.y - 12) / ts);
    const rightProbeCol = Math.floor((entity.x + halfW + 2) / ts);
    const leftProbeCol = Math.floor((entity.x - halfW - 2) / ts);

    for (let r = probeTopRow; r <= probeBotRow; r++) {
      if (isSolidTile(getTileAt(room, state, rightProbeCol, r))) {
        wallDir = 1;
        break;
      }
    }
    if (wallDir === 0) {
      for (let r = probeTopRow; r <= probeBotRow; r++) {
        if (isSolidTile(getTileAt(room, state, leftProbeCol, r))) {
          wallDir = -1;
          break;
        }
      }
    }
  }

  // -------------------------------------------------------------------------
  // 5. Overlap sensors: NET, WATER, WIND_UP, BOUNCE_PAD, SPIKE
  // -------------------------------------------------------------------------
  const ovLeftCol = Math.floor((entity.x - halfW + 4) / ts);
  const ovRightCol = Math.floor((entity.x + halfW - 4) / ts);
  const ovTopRow = Math.floor((entity.y - height + 4) / ts);
  const ovBotRow = Math.floor((entity.y - 4) / ts);

  for (let r = ovTopRow; r <= ovBotRow; r++) {
    for (let c = ovLeftCol; c <= ovRightCol; c++) {
      const tile = getTileAt(room, state, c, r);
      if (tile === TILE.NET) onNet = true;
      else if (tile === TILE.WATER) inWater = true;
      else if (tile === TILE.WIND_UP) inWind = true;
      else if (tile === TILE.BOUNCE_PAD) hitBouncePad = true;
    }
  }

  // Forgiving inner spike hurtbox so corner-grazing adjacent floors feels fair
  const spInsetX = Math.min(12, halfW * 0.3);
  const spInsetTop = Math.min(18, height * 0.2);
  const spLeftCol = Math.floor((entity.x - halfW + spInsetX) / ts);
  const spRightCol = Math.floor((entity.x + halfW - spInsetX) / ts);
  const spTopRow = Math.floor((entity.y - height + spInsetTop) / ts);
  const spBotRow = Math.floor((entity.y - 2) / ts);

  for (let r = spTopRow; r <= spBotRow && !hitSpike; r++) {
    for (let c = spLeftCol; c <= spRightCol; c++) {
      if (getTileAt(room, state, c, r) === TILE.SPIKE) {
        hitSpike = true;
        break;
      }
    }
  }
  if (!hitSpike) {
    // Also detect spikes flush in the floor directly beneath feet
    const footRow = Math.floor((entity.y + 2) / ts);
    if (Math.abs(entity.y - footRow * ts) <= 4) {
      const centerCol = Math.floor(entity.x / ts);
      if (getTileAt(room, state, centerCol, footRow) === TILE.SPIKE) {
        hitSpike = true;
      }
    }
  }

  return {
    grounded,
    hitCeiling,
    wallDir,
    onNet,
    inWater,
    inWind,
    hitSpike,
    hitBouncePad,
  };
}
