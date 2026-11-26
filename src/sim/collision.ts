import type { RoomDef, SimState } from '../contracts/index.ts';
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
export function getTileAt(_room: RoomDef, _state: SimState, _col: number, _row: number): number { return 0; }
export function isSolidTile(_tile: number): boolean { return false; }
export function checkPointSolid(_room: RoomDef, _state: SimState, _x: number, _y: number): boolean { return false; }
export function checkAabbOverlap(_ax: number, _ay: number, _aw: number, _ah: number, _bx: number, _by: number, _bw: number, _bh: number): boolean { return false; }
export function moveEntitySwept(
  _room: RoomDef,
  _state: SimState,
  _entity: { x: number; y: number; vx: number; vy: number },
  _halfW: number,
  _height: number,
  _opts?: { ignoreOneWay?: boolean; isPlayer?: boolean; collideWater?: boolean },
): SweepMoveResult {
  return { grounded: false, hitCeiling: false, wallDir: 0, onNet: false, inWater: false, inWind: false, hitSpike: false, hitBouncePad: false };
}
