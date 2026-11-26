import type { AssetMode, AudioSettings, BiomeId, BossId, SimEvent } from '../contracts/index.ts';
import type { AssetRegistry } from '../assets/AssetRegistry.ts';

export class AudioEngine {
  constructor(_registry?: AssetRegistry) {}
  unlock(): void {}
  applySettings(_settings: AudioSettings): void {}
  setAssetMode(_mode: AssetMode): void {}
  playMusicForBiome(_biomeId: BiomeId, _bossActive?: boolean, _bossId?: BossId | null, _bossPhase?: number): void {}
  handleSimEvents(_events: SimEvent[], _listenerX: number): void {}
  stopMusic(): void {}
  dispose(): void {}
}
