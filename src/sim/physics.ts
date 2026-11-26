import type { InputFrame, RoomDef, SimEvent, SimState } from '../contracts/index.ts';
export function emitEvent(state: SimState, type: SimEvent['type'], x: number, y: number, value?: number, tag?: string): void {
  state.events.push({ tick: state.tick, type, x, y, value, tag });
}
export function stepPlayerPhysics(_state: SimState, _room: RoomDef, _input: InputFrame): void {}
