import type { EnemyState, InputFrame, RoomDef, SimState } from '../contracts/index.ts';
export function stepPlayerCombat(_state: SimState, _room: RoomDef, _input: InputFrame): void {}
export function damagePlayer(_state: SimState, _rawAmount: number, _knockDirX: number, _sourceTag?: string): boolean { return false; }
export function damageEnemy(_state: SimState, _enemy: EnemyState, _amount: number, _knockDirX: number): void {}
export function damageBoss(_state: SimState, _amount: number): void {}
export function explodeFlamingVessel(_state: SimState, _room: RoomDef, _x: number, _y: number, _damage: number, _radius: number): void {}
