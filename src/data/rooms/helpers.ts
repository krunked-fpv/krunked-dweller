import { PHYSICS, TILE, type RoomExitDef } from '../../contracts/index.ts';

export const T = PHYSICS.TILE_SIZE;

export const CHAR_TO_TILE: Record<string, number> = {
  '.': TILE.EMPTY,
  '#': TILE.SOLID,
  '-': TILE.ONEWAY,
  '^': TILE.SPIKE,
  'N': TILE.NET,
  'B': TILE.BREAKABLE,
  '~': TILE.WATER,
  'W': TILE.WIND_UP,
  'C': TILE.CRUMBLE,
  'G': TILE.GOLDEN_GATE,
  'S': TILE.SECRET_WALL,
  'P': TILE.BOUNCE_PAD,
  'D': TILE.BOSS_GATE,
};

export function buildGrid(lines: readonly string[]): {
  cols: number;
  rows: number;
  tiles: number[];
} {
  const rows = lines.length;
  const cols = lines[0]?.length ?? 0;
  const tiles = new Array<number>(cols * rows);
  for (let r = 0; r < rows; r++) {
    const line = lines[r];
    if (line.length !== cols) {
      throw new Error(`Room grid row ${r} length ${line.length} !== expected ${cols}`);
    }
    for (let c = 0; c < cols; c++) {
      tiles[r * cols + c] = CHAR_TO_TILE[line[c]] ?? TILE.EMPTY;
    }
  }
  return { cols, rows, tiles };
}

export function cx(col: number): number {
  return Math.round((col + 0.5) * T);
}

export function fy(row: number): number {
  return row * T;
}

export function py(floorRow: number): number {
  return floorRow * T - 76;
}

export function leftExit(
  id: string,
  rowStart: number,
  rowCount: number,
  targetRoomId: string,
  targetSpawnX: number,
  targetSpawnY: number,
  label?: string,
  extra?: Partial<Pick<RoomExitDef, 'requiredAbility' | 'requiredFeathers' | 'requiresKey'>>,
): RoomExitDef {
  return {
    id,
    edge: 'left',
    x: 0,
    y: rowStart * T,
    w: 128,
    h: rowCount * T,
    targetRoomId,
    targetSpawnX,
    targetSpawnY,
    label,
    ...extra,
  };
}

export function rightExit(
  id: string,
  cols: number,
  rowStart: number,
  rowCount: number,
  targetRoomId: string,
  targetSpawnX: number,
  targetSpawnY: number,
  label?: string,
  extra?: Partial<Pick<RoomExitDef, 'requiredAbility' | 'requiredFeathers' | 'requiresKey'>>,
): RoomExitDef {
  return {
    id,
    edge: 'right',
    x: (cols - 1) * T + 64,
    y: rowStart * T,
    w: 128,
    h: rowCount * T,
    targetRoomId,
    targetSpawnX,
    targetSpawnY,
    label,
    ...extra,
  };
}

export function topExit(
  id: string,
  colStart: number,
  colCount: number,
  targetRoomId: string,
  targetSpawnX: number,
  targetSpawnY: number,
  label?: string,
  extra?: Partial<Pick<RoomExitDef, 'requiredAbility' | 'requiredFeathers' | 'requiresKey'>>,
): RoomExitDef {
  return {
    id,
    edge: 'top',
    x: colStart * T,
    y: 0,
    w: colCount * T,
    h: 128,
    targetRoomId,
    targetSpawnX,
    targetSpawnY,
    label,
    ...extra,
  };
}

export function bottomExit(
  id: string,
  rows: number,
  colStart: number,
  colCount: number,
  targetRoomId: string,
  targetSpawnX: number,
  targetSpawnY: number,
  label?: string,
  extra?: Partial<Pick<RoomExitDef, 'requiredAbility' | 'requiredFeathers' | 'requiresKey'>>,
): RoomExitDef {
  return {
    id,
    edge: 'bottom',
    x: colStart * T,
    y: (rows - 1) * T + 64,
    w: colCount * T,
    h: 128,
    targetRoomId,
    targetSpawnX,
    targetSpawnY,
    label,
    ...extra,
  };
}

export function spawnFromLeft(): number {
  return Math.round(1.85 * T);
}

export function spawnFromRight(targetCols: number): number {
  return Math.round((targetCols - 1.85) * T);
}
