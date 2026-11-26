import type {
  AbilityId,
  AssistSettings,
  Difficulty,
  InputFrame,
  SaveSlotData,
  ScreenState,
  SimEvent,
  SimSnapshot,
  SimState,
} from '../contracts/index.ts';

export function createInitialSimState(_opts?: {
  seed?: number;
  difficulty?: Difficulty;
  assist?: Partial<AssistSettings>;
  startScreen?: ScreenState;
}): SimState {
  throw new Error('Stub: implemented by @simcore');
}
export function captureSimSnapshot(_state: SimState): SimSnapshot {
  throw new Error('Stub: implemented by @simcore');
}
export function stepSim(_state: SimState, _input: InputFrame): SimEvent[] { return []; }
export function drainSimEvents(state: SimState): SimEvent[] { const out = state.events.slice(); state.events.length = 0; return out; }
export function applyDifficultyScaling(_state: SimState, _difficulty: Difficulty): void {}
export function applyAssistSettings(_state: SimState, _assist: Partial<AssistSettings>): void {}
export function grantAbility(_state: SimState, _ability: AbilityId): void {}
export function grantAllAbilities(_state: SimState): void {}
export function grantAllTrinkets(_state: SimState): void {}
export function serializeToSaveSlot(_state: SimState, _slotIndex?: number): SaveSlotData {
  throw new Error('Stub: implemented by @simcore');
}
export function hydrateFromSaveSlot(_state: SimState, _save: SaveSlotData): void {}
