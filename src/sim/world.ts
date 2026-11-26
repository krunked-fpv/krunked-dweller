import type { InputFrame, RoomDef, SimState } from '../contracts/index.ts';
export function loadRoom(_state: SimState, _roomId: string, _spawnX?: number, _spawnY?: number): void {}
export function stepWorldInteractions(_state: SimState, _room: RoomDef, _input: InputFrame): void {}
export function restAtSaveTent(_state: SimState): void {}
export function fastTravelToSaveTent(_state: SimState, _roomId: string): boolean { return false; }
export function buyShopItem(_state: SimState, _itemId: string): boolean { return false; }
export function markMailRead(_state: SimState, _mailId: string): void {}
