/**
 * Krunked Dweller — Dual-Mode Web Audio Engine
 *
 * - BUILTIN mode: drives 100% original gothic chamber synthesis via `ProceduralSynth`.
 * - CUSTOM_PACK mode: resolves retail WAV URLs via `AssetRegistry.getAudioUrlForKey`,
 *   fetches & decodes `AudioBuffer` (cached per URL), and routes through the
 *   Web Audio bus/panner graph — falling back seamlessly to `ProceduralSynth` if
 *   any WAV is missing, still decoding, or unavailable.
 * - Separate gain buses (`master`, `sfx`, `music`, `ambient`, `voices`) + mute switch.
 * - Per-SFX polyphony caps (max 4 per event type, max 16 total), ±6% pitch jitter
 *   on repetitive cues, stereo panning `(event.x - listenerX) / 960` clamped to `[-0.85, +0.85]`.
 * - 100% Node-safe (all browser/Web Audio globals guarded) and zero-leak (`onended` cleanup).
 */

import {
  DEFAULT_AUDIO_SETTINGS,
  type AssetMode,
  type AudioSettings,
  type BiomeId,
  type BossId,
  type SimEvent,
} from '../contracts/index.ts';
import {
  assetRegistry as defaultAssetRegistry,
  type AssetRegistry,
  type AudioCategory,
} from '../assets/AssetRegistry.ts';
import {
  SFX_MANIFEST,
  getBiomeAudio,
  getBossAudio,
  getBossPhasePlaybackRate,
  resolveRetailSfxCandidates,
  type SimEventType,
} from './soundManifest.ts';
import { ProceduralSynth } from './ProceduralSynth.ts';

const MAX_VOICES_PER_EVENT = 4;
const MAX_TOTAL_SFX_VOICES = 16;
const PAN_DIVISOR = 960;
const PAN_CLAMP = 0.85;

type AudioContextCtor = new () => AudioContext;

interface DesiredMusicState {
  biomeId: BiomeId;
  bossActive: boolean;
  bossId: BossId | null;
  bossPhase: number;
}

interface ActiveLoopHandle {
  url: string;
  source: AudioBufferSourceNode;
  gainNode: GainNode;
}

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function getAudioContextCtor(): AudioContextCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    AudioContext?: AudioContextCtor;
    webkitAudioContext?: AudioContextCtor;
  };
  return w.AudioContext ?? w.webkitAudioContext ?? null;
}

function disconnectSafe(...nodes: Array<AudioNode | null | undefined>): void {
  for (const node of nodes) {
    if (!node) continue;
    try {
      node.disconnect();
    } catch {
      // Ignore already-disconnected nodes
    }
  }
}

function stopSourceSafe(src: AudioBufferSourceNode | null | undefined): void {
  if (!src) return;
  try {
    src.stop();
  } catch {
    // Ignore already-stopped nodes
  }
}

export class AudioEngine {
  private readonly registry: AssetRegistry;
  private unsubscribeRegistry: (() => void) | null = null;
  private syncingRegistryMode = false;

  private ctx: AudioContext | null = null;
  private synth: ProceduralSynth | null = null;
  private limiter: DynamicsCompressorNode | null = null;
  private masterGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private musicGain: GainNode | null = null;
  private ambientGain: GainNode | null = null;
  private voicesGain: GainNode | null = null;

  private settings: AudioSettings = { ...DEFAULT_AUDIO_SETTINGS };
  private requestedMode: AssetMode = 'BUILTIN';
  private unlocked = false;
  private disposed = false;

  // Desired music/ambient state (persists across pre-unlock calls & mode switches)
  private desiredMusic: DesiredMusicState | null = null;
  private activeMusicSignature: string | null = null;
  private activeAmbientSignature: string | null = null;

  // Custom-pack looping tracks + monotonic request tokens to cancel stale async loads
  private customMusicLoop: ActiveLoopHandle | null = null;
  private customAmbientLoop: ActiveLoopHandle | null = null;
  private musicRequestToken = 0;
  private ambientRequestToken = 0;

  // Decoded AudioBuffer cache per URL
  private readonly bufferCache = new Map<string, AudioBuffer>();
  private readonly pendingDecodes = new Map<string, Promise<AudioBuffer | null>>();
  private readonly failedUrls = new Set<string>();

  // Polyphony & trigger cooldown tracking
  private readonly activeVoicesByType = new Map<SimEventType, number>();
  private totalActiveSfxVoices = 0;
  private readonly lastTriggerMsByType = new Map<SimEventType, number>();

  // Pending fade-out disconnect timers tracked so dispose() never leaks timers
  private readonly pendingTimers = new Set<ReturnType<typeof setTimeout>>();

  constructor(registry?: AssetRegistry) {
    this.registry = registry ?? defaultAssetRegistry;
    this.requestedMode = this.registry.getEffectiveAssetMode();

    this.unsubscribeRegistry = this.registry.onChange((snapshot) => {
      if (this.disposed || this.syncingRegistryMode) return;
      const prevMode = this.requestedMode;
      this.requestedMode = snapshot.effectiveMode;
      if (prevMode !== this.requestedMode && this.desiredMusic) {
        this.refreshPlaybackForCurrentState(true);
      }
    });
  }

  // --------------------------------------------------------------------------
  // Public API (Exact Preserved Signatures)
  // --------------------------------------------------------------------------

  unlock(): void {
    if (this.disposed) return;

    const ctx = this.ensureContext();
    if (!ctx) return;

    this.unlocked = true;

    if (ctx.state === 'suspended') {
      try {
        const res = ctx.resume();
        if (res && typeof res.then === 'function') {
          void res
            .then(() => {
              if (!this.disposed && this.desiredMusic) {
                this.refreshPlaybackForCurrentState(false);
              }
            })
            .catch(() => {
              // Autoplay policy may still wait for a direct gesture; never throw.
            });
        }
      } catch {
        // Never throw on resume failure
      }
    }

    if (this.desiredMusic) {
      this.refreshPlaybackForCurrentState(false);
    }
  }

  applySettings(settings: AudioSettings): void {
    this.settings = {
      master: clamp(settings.master, 0, 1),
      sfx: clamp(settings.sfx, 0, 1),
      music: clamp(settings.music, 0, 1),
      ambient: clamp(settings.ambient, 0, 1),
      voices: clamp(settings.voices, 0, 1),
      muted: Boolean(settings.muted),
    };
    this.syncGainNodes();
  }

  setAssetMode(mode: AssetMode): void {
    if (this.disposed) return;

    const prevEffective = this.getEffectiveMode();
    this.requestedMode = mode;

    // Keep registry aligned if custom pack is loaded and caller toggled mode via AudioEngine
    if (
      this.registry.getAssetMode() !== mode &&
      (mode === 'BUILTIN' || this.registry.isCustomPackAvailable())
    ) {
      this.syncingRegistryMode = true;
      try {
        this.registry.setAssetMode(mode);
      } finally {
        this.syncingRegistryMode = false;
      }
    }

    const nextEffective = this.getEffectiveMode();
    if (prevEffective !== nextEffective && this.desiredMusic) {
      this.refreshPlaybackForCurrentState(true);
    }
  }

  playMusicForBiome(
    biomeId: BiomeId,
    bossActive = false,
    bossId: BossId | null = null,
    bossPhase = 1,
  ): void {
    if (this.disposed) return;

    const clampedPhase = Math.max(1, Math.min(3, Math.floor(bossPhase || 1)));
    const nextState: DesiredMusicState = {
      biomeId,
      bossActive: Boolean(bossActive),
      bossId: bossActive ? (bossId ?? null) : null,
      bossPhase: clampedPhase,
    };

    const prev = this.desiredMusic;
    this.desiredMusic = nextState;

    if (!this.ctx || !this.unlocked) {
      // Stored in desiredMusic; starts automatically once unlock() runs.
      return;
    }

    // Fast path: same boss fight active and only bossPhase changed -> speed up song in-place!
    if (
      prev &&
      prev.bossActive &&
      nextState.bossActive &&
      prev.bossId === nextState.bossId &&
      prev.biomeId === nextState.biomeId
    ) {
      if (prev.bossPhase !== nextState.bossPhase) {
        this.applyBossPhaseSpeedUp(nextState.bossId, nextState.bossPhase);
      }
      return;
    }

    this.refreshPlaybackForCurrentState(false);
  }

  handleSimEvents(events: SimEvent[], listenerX: number): void {
    if (this.disposed || !events || events.length === 0) return;
    if (!this.ctx || !this.synth || !this.unlocked) return;
    if (this.ctx.state !== 'running') return;
    if (this.settings.muted || this.settings.master <= 0.001) return;

    const nowMs =
      typeof performance !== 'undefined' && typeof performance.now === 'function'
        ? performance.now()
        : Date.now();

    for (let i = 0; i < events.length; i++) {
      const ev = events[i];
      if (!ev) continue;
      this.dispatchSingleSimEvent(ev, listenerX, nowMs);
    }
  }

  stopMusic(): void {
    this.desiredMusic = null;
    this.activeMusicSignature = null;
    this.activeAmbientSignature = null;
    this.musicRequestToken += 1;
    this.ambientRequestToken += 1;

    this.stopCustomMusicLoop();
    this.stopCustomAmbientLoop();
    this.synth?.stopMusic();
    this.synth?.stopAmbient();
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;

    this.stopMusic();

    if (this.unsubscribeRegistry) {
      this.unsubscribeRegistry();
      this.unsubscribeRegistry = null;
    }

    for (const timer of this.pendingTimers) {
      clearTimeout(timer);
    }
    this.pendingTimers.clear();

    if (this.synth) {
      this.synth.dispose();
      this.synth = null;
    }

    disconnectSafe(
      this.sfxGain,
      this.musicGain,
      this.ambientGain,
      this.voicesGain,
      this.masterGain,
      this.limiter,
    );
    this.sfxGain = null;
    this.musicGain = null;
    this.ambientGain = null;
    this.voicesGain = null;
    this.masterGain = null;
    this.limiter = null;

    this.bufferCache.clear();
    this.pendingDecodes.clear();
    this.failedUrls.clear();
    this.activeVoicesByType.clear();
    this.lastTriggerMsByType.clear();
    this.totalActiveSfxVoices = 0;

    if (this.ctx) {
      const closingCtx = this.ctx;
      this.ctx = null;
      try {
        const res = closingCtx.close();
        if (res && typeof res.catch === 'function') {
          void res.catch(() => {
            // Ignore close errors
          });
        }
      } catch {
        // Ignore close errors
      }
    }
  }

  // --------------------------------------------------------------------------
  // Internal Audio Graph & Settings Sync
  // --------------------------------------------------------------------------

  private ensureContext(): AudioContext | null {
    if (this.ctx) return this.ctx;
    const Ctor = getAudioContextCtor();
    if (!Ctor) return null;

    try {
      const ctx = new Ctor();
      const master = ctx.createGain();
      const sfx = ctx.createGain();
      const music = ctx.createGain();
      const ambient = ctx.createGain();
      const voices = ctx.createGain();

      sfx.connect(master);
      music.connect(master);
      ambient.connect(master);
      voices.connect(master);

      // Gentle master limiter prevents harsh clipping during dense boss explosions
      if (typeof ctx.createDynamicsCompressor === 'function') {
        const limiter = ctx.createDynamicsCompressor();
        limiter.threshold.setValueAtTime(-3, ctx.currentTime);
        limiter.knee.setValueAtTime(10, ctx.currentTime);
        limiter.ratio.setValueAtTime(8, ctx.currentTime);
        limiter.attack.setValueAtTime(0.004, ctx.currentTime);
        limiter.release.setValueAtTime(0.12, ctx.currentTime);
        master.connect(limiter);
        limiter.connect(ctx.destination);
        this.limiter = limiter;
      } else {
        master.connect(ctx.destination);
      }

      this.ctx = ctx;
      this.masterGain = master;
      this.sfxGain = sfx;
      this.musicGain = music;
      this.ambientGain = ambient;
      this.voicesGain = voices;
      this.synth = new ProceduralSynth(ctx, music, ambient);

      this.syncGainNodes();
      return ctx;
    } catch {
      return null;
    }
  }

  private syncGainNodes(): void {
    if (
      !this.ctx ||
      !this.masterGain ||
      !this.sfxGain ||
      !this.musicGain ||
      !this.ambientGain ||
      !this.voicesGain
    ) {
      return;
    }

    const now = this.ctx.currentTime;
    const masterVal = this.settings.muted ? 0 : this.settings.master;

    const applyParam = (param: AudioParam, value: number) => {
      try {
        if (this.ctx && this.ctx.state === 'running') {
          param.setTargetAtTime(value, now, 0.025);
        } else {
          param.setValueAtTime(value, now);
        }
      } catch {
        // Ignore invalid state transitions
      }
    };

    applyParam(this.masterGain.gain, masterVal);
    applyParam(this.sfxGain.gain, this.settings.sfx);
    applyParam(this.musicGain.gain, this.settings.music);
    applyParam(this.ambientGain.gain, this.settings.ambient);
    applyParam(this.voicesGain.gain, this.settings.voices);
  }

  private getEffectiveMode(): AssetMode {
    if (
      this.requestedMode === 'CUSTOM_PACK' &&
      this.registry.getEffectiveAssetMode() === 'CUSTOM_PACK'
    ) {
      return 'CUSTOM_PACK';
    }
    return 'BUILTIN';
  }

  // --------------------------------------------------------------------------
  // Dual-Mode Music & Ambient Routing
  // --------------------------------------------------------------------------

  private refreshPlaybackForCurrentState(forceRestart: boolean): void {
    if (this.disposed || !this.ctx || !this.synth || !this.desiredMusic) {
      return;
    }

    const state = this.desiredMusic;
    const mode = this.getEffectiveMode();
    const biomeAudio = getBiomeAudio(state.biomeId);

    // 1. Music track selection (Boss vs Biome)
    const bossAudio = state.bossActive ? getBossAudio(state.bossId) : null;
    const targetMotif = bossAudio ? bossAudio.musicMotif : biomeAudio.musicMotif;
    const targetMusicGain = bossAudio ? bossAudio.musicGain : biomeAudio.musicGain;
    const musicKeys = bossAudio
      ? [bossAudio.retailMusicKey, ...bossAudio.retailMusicFallbacks]
      : [biomeAudio.retailMusicKey, ...biomeAudio.retailMusicFallbacks];

    const musicSig = `${mode}:${state.bossActive ? `boss:${bossAudio?.bossId}` : `biome:${state.biomeId}`}`;
    if (forceRestart || this.activeMusicSignature !== musicSig) {
      this.activeMusicSignature = musicSig;
      this.musicRequestToken += 1;
      const token = this.musicRequestToken;

      if (mode === 'CUSTOM_PACK') {
        const musicUrl = this.resolveAudioUrlFromKeys(musicKeys, ['music', 'sfx']);
        if (musicUrl) {
          const cached = this.bufferCache.get(musicUrl);
          if (cached) {
            this.synth.stopMusic();
            this.startCustomMusicLoop(
              musicUrl,
              cached,
              targetMusicGain,
              state.bossActive
                ? getBossPhasePlaybackRate(state.bossId, state.bossPhase)
                : 1.0,
            );
          } else {
            // Zero-silence instant fallback to ProceduralSynth while WAV decodes
            this.stopCustomMusicLoop();
            this.synth.startMusic(targetMotif, state.bossPhase, targetMusicGain);

            void this.fetchAndDecodeBuffer(musicUrl).then((decoded) => {
              if (
                this.disposed ||
                token !== this.musicRequestToken ||
                this.getEffectiveMode() !== 'CUSTOM_PACK' ||
                !decoded
              ) {
                return;
              }
              const liveState = this.desiredMusic;
              const rate =
                liveState && liveState.bossActive
                  ? getBossPhasePlaybackRate(liveState.bossId, liveState.bossPhase)
                  : 1.0;
              this.synth?.stopMusic();
              this.startCustomMusicLoop(musicUrl, decoded, targetMusicGain, rate);
            });
          }
        } else {
          // Missing custom WAV -> seamless ProceduralSynth fallback
          this.stopCustomMusicLoop();
          this.synth.startMusic(targetMotif, state.bossPhase, targetMusicGain);
        }
      } else {
        this.stopCustomMusicLoop();
        this.synth.startMusic(targetMotif, state.bossPhase, targetMusicGain);
      }
    } else if (state.bossActive) {
      this.applyBossPhaseSpeedUp(state.bossId, state.bossPhase);
    }

    // 2. Ambient bed selection (kept alive across boss fights at slightly lower level)
    const ambientGain = state.bossActive
      ? biomeAudio.ambientGain * 0.55
      : biomeAudio.ambientGain;
    const ambientKeys = [
      biomeAudio.retailAmbientKey,
      ...biomeAudio.retailAmbientFallbacks,
    ];
    const ambientSig = `${mode}:${biomeAudio.ambientBed}:${biomeAudio.retailAmbientKey}`;

    if (forceRestart || this.activeAmbientSignature !== ambientSig) {
      this.activeAmbientSignature = ambientSig;
      this.ambientRequestToken += 1;
      const token = this.ambientRequestToken;

      if (mode === 'CUSTOM_PACK') {
        const ambientUrl = this.resolveAudioUrlFromKeys(ambientKeys, [
          'ambient',
          'sfx',
        ]);
        if (ambientUrl) {
          const cached = this.bufferCache.get(ambientUrl);
          if (cached) {
            this.synth.stopAmbient();
            this.startCustomAmbientLoop(ambientUrl, cached, ambientGain);
          } else {
            this.stopCustomAmbientLoop();
            this.synth.startAmbient(biomeAudio.ambientBed, ambientGain);

            void this.fetchAndDecodeBuffer(ambientUrl).then((decoded) => {
              if (
                this.disposed ||
                token !== this.ambientRequestToken ||
                this.getEffectiveMode() !== 'CUSTOM_PACK' ||
                !decoded
              ) {
                return;
              }
              this.synth?.stopAmbient();
              this.startCustomAmbientLoop(ambientUrl, decoded, ambientGain);
            });
          }
        } else {
          this.stopCustomAmbientLoop();
          this.synth.startAmbient(biomeAudio.ambientBed, ambientGain);
        }
      } else {
        this.stopCustomAmbientLoop();
        this.synth.startAmbient(biomeAudio.ambientBed, ambientGain);
      }
    }
  }

  private applyBossPhaseSpeedUp(bossId: BossId | null, bossPhase: number): void {
    this.synth?.setBossPhase(bossPhase);

    if (this.customMusicLoop && this.ctx) {
      const rate = getBossPhasePlaybackRate(bossId, bossPhase);
      try {
        this.customMusicLoop.source.playbackRate.setTargetAtTime(
          rate,
          this.ctx.currentTime,
          0.25,
        );
      } catch {
        // Ignore playbackRate errors on stopping node
      }
    }
  }

  private startCustomMusicLoop(
    url: string,
    buffer: AudioBuffer,
    targetGain: number,
    playbackRate: number,
  ): void {
    if (!this.ctx || !this.musicGain || this.disposed) return;

    this.stopCustomMusicLoop();

    const now = this.ctx.currentTime;
    const source = this.ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    source.playbackRate.setValueAtTime(playbackRate, now);

    const gainNode = this.ctx.createGain();
    gainNode.gain.setValueAtTime(0.0001, now);
    gainNode.gain.linearRampToValueAtTime(
      clamp(targetGain, 0.05, 1.2),
      now + 0.45,
    );

    source.connect(gainNode);
    gainNode.connect(this.musicGain);
    source.onended = () => disconnectSafe(source, gainNode);
    source.start(now);

    this.customMusicLoop = { url, source, gainNode };
  }

  private stopCustomMusicLoop(): void {
    if (!this.customMusicLoop) return;
    const handle = this.customMusicLoop;
    this.customMusicLoop = null;
    this.fadeOutAndStopLoop(handle, 0.35);
  }

  private startCustomAmbientLoop(
    url: string,
    buffer: AudioBuffer,
    targetGain: number,
  ): void {
    if (!this.ctx || !this.ambientGain || this.disposed) return;

    this.stopCustomAmbientLoop();

    const now = this.ctx.currentTime;
    const source = this.ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = true;

    const gainNode = this.ctx.createGain();
    gainNode.gain.setValueAtTime(0.0001, now);
    gainNode.gain.linearRampToValueAtTime(
      clamp(targetGain, 0.05, 1.2),
      now + 0.55,
    );

    source.connect(gainNode);
    gainNode.connect(this.ambientGain);
    source.onended = () => disconnectSafe(source, gainNode);
    source.start(now);

    this.customAmbientLoop = { url, source, gainNode };
  }

  private stopCustomAmbientLoop(): void {
    if (!this.customAmbientLoop) return;
    const handle = this.customAmbientLoop;
    this.customAmbientLoop = null;
    this.fadeOutAndStopLoop(handle, 0.4);
  }

  private fadeOutAndStopLoop(handle: ActiveLoopHandle, fadeSec: number): void {
    if (!this.ctx) {
      stopSourceSafe(handle.source);
      disconnectSafe(handle.source, handle.gainNode);
      return;
    }

    const now = this.ctx.currentTime;
    try {
      handle.gainNode.gain.cancelScheduledValues(now);
      handle.gainNode.gain.setValueAtTime(
        Math.max(0.0001, handle.gainNode.gain.value),
        now,
      );
      handle.gainNode.gain.linearRampToValueAtTime(0.0001, now + fadeSec);
    } catch {
      // Ignore fade errors
    }

    const timer = setTimeout(() => {
      this.pendingTimers.delete(timer);
      stopSourceSafe(handle.source);
      disconnectSafe(handle.source, handle.gainNode);
    }, Math.ceil((fadeSec + 0.06) * 1000));
    this.pendingTimers.add(timer);
  }

  // --------------------------------------------------------------------------
  // SimEvent SFX Dispatch (Polyphony Caps, Pitch Jitter, Stereo Panning)
  // --------------------------------------------------------------------------

  private dispatchSingleSimEvent(
    event: SimEvent,
    listenerX: number,
    nowMs: number,
  ): void {
    if (!this.ctx || !this.synth || !this.sfxGain || !this.voicesGain) return;

    const entry = SFX_MANIFEST[event.type];
    if (!entry) return;

    // 1. Trigger debounce to prevent same-tick flamming
    const lastMs = this.lastTriggerMsByType.get(event.type) ?? -Infinity;
    if (nowMs - lastMs < entry.minIntervalMs) {
      return;
    }

    // 2. Global & per-event polyphony cap (max 4 per event type, max 16 total)
    const perEventCap = Math.min(MAX_VOICES_PER_EVENT, entry.maxPolyphony);
    const activeForType = this.activeVoicesByType.get(event.type) ?? 0;
    if (
      activeForType >= perEventCap ||
      this.totalActiveSfxVoices >= MAX_TOTAL_SFX_VOICES
    ) {
      return;
    }

    this.lastTriggerMsByType.set(event.type, nowMs);
    this.activeVoicesByType.set(event.type, activeForType + 1);
    this.totalActiveSfxVoices += 1;

    // 3. Stereo panning clamped to [-0.85, +0.85]
    const rawPan = entry.spatial ? (event.x - listenerX) / PAN_DIVISOR : 0;
    const panValue = Number.isFinite(rawPan)
      ? clamp(rawPan, -PAN_CLAMP, PAN_CLAMP)
      : 0;

    // 4. Subtle ±6% pitch jitter on repetitive SFX
    const jitter =
      entry.pitchJitter > 0 ? (Math.random() * 2 - 1) * entry.pitchJitter : 0;
    const pitchRate = clamp(1.0 + jitter, 0.5, 2.0);

    const busNode = entry.bus === 'voices' ? this.voicesGain : this.sfxGain;
    const panner =
      typeof this.ctx.createStereoPanner === 'function'
        ? this.ctx.createStereoPanner()
        : null;
    if (panner) {
      panner.pan.setValueAtTime(panValue, this.ctx.currentTime);
      panner.connect(busNode);
    }
    const voiceTarget: AudioNode = panner ?? busNode;

    let released = false;
    const onVoiceEnded = () => {
      if (released) return;
      released = true;
      disconnectSafe(panner);
      const curr = this.activeVoicesByType.get(event.type) ?? 1;
      if (curr <= 1) {
        this.activeVoicesByType.delete(event.type);
      } else {
        this.activeVoicesByType.set(event.type, curr - 1);
      }
      this.totalActiveSfxVoices = Math.max(0, this.totalActiveSfxVoices - 1);
    };

    // 5. Dual-mode playback: Custom Pack WAV (if decoded & cached) else seamless ProceduralSynth
    if (this.getEffectiveMode() === 'CUSTOM_PACK') {
      const candidates = resolveRetailSfxCandidates(event);
      const url = this.resolveAudioUrlFromKeys(candidates, ['sfx']);
      if (url) {
        const cachedBuffer = this.bufferCache.get(url);
        if (cachedBuffer) {
          this.playBufferedSfx(
            cachedBuffer,
            voiceTarget,
            entry.gain,
            pitchRate,
            onVoiceEnded,
          );
          return;
        }
        // Kick off background decode for next trigger, play ProceduralSynth immediately (zero latency!)
        void this.fetchAndDecodeBuffer(url);
      }
    }

    this.synth.playSfx(entry.logicalKey, voiceTarget, {
      gain: entry.gain,
      pitchRate,
      tag: event.tag,
      value: event.value,
      onEnded: onVoiceEnded,
    });
  }

  private playBufferedSfx(
    buffer: AudioBuffer,
    destination: AudioNode,
    gain: number,
    pitchRate: number,
    onEnded: () => void,
  ): void {
    if (!this.ctx) {
      onEnded();
      return;
    }

    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    src.playbackRate.setValueAtTime(pitchRate, now);

    const voiceGain = this.ctx.createGain();
    voiceGain.gain.setValueAtTime(clamp(gain, 0.01, 1.5), now);

    src.connect(voiceGain);
    voiceGain.connect(destination);

    src.onended = () => {
      disconnectSafe(src, voiceGain);
      onEnded();
    };

    try {
      src.start(now);
    } catch {
      disconnectSafe(src, voiceGain);
      onEnded();
    }
  }

  /**
   * Subtle tactile gothic celesta/parchment cue for menu & controller navigation.
   */
  public playUiCue(kind: 'move' | 'confirm' | 'cancel' | 'tab'): void {
    if (this.disposed || this.settings.muted || !this.unlocked || !this.ctx || !this.sfxGain) {
      return;
    }
    const ctx = this.ctx;
    if (ctx.state !== 'running') return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    if (kind === 'move') {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(520, now);
      osc.frequency.exponentialRampToValueAtTime(640, now + 0.045);
      gain.gain.setValueAtTime(0.06, now);
      gain.gain.exponentialRampToValueAtTime(0.0008, now + 0.055);
      osc.connect(gain);
      gain.connect(this.sfxGain);
      osc.start(now);
      osc.stop(now + 0.06);
    } else if (kind === 'confirm') {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(587.33, now); // D5
      osc.frequency.exponentialRampToValueAtTime(880, now + 0.09); // A5
      gain.gain.setValueAtTime(0.09, now);
      gain.gain.exponentialRampToValueAtTime(0.0008, now + 0.14);
      osc.connect(gain);
      gain.connect(this.sfxGain);
      osc.start(now);
      osc.stop(now + 0.15);
    } else if (kind === 'cancel') {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(440, now);
      osc.frequency.exponentialRampToValueAtTime(293.66, now + 0.09);
      gain.gain.setValueAtTime(0.07, now);
      gain.gain.exponentialRampToValueAtTime(0.0008, now + 0.11);
      osc.connect(gain);
      gain.connect(this.sfxGain);
      osc.start(now);
      osc.stop(now + 0.12);
    } else {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(660, now);
      osc.frequency.exponentialRampToValueAtTime(784, now + 0.06);
      gain.gain.setValueAtTime(0.075, now);
      gain.gain.exponentialRampToValueAtTime(0.0008, now + 0.09);
      osc.connect(gain);
      gain.connect(this.sfxGain);
      osc.start(now);
      osc.stop(now + 0.1);
    }
    osc.onended = () => disconnectSafe(osc, gain);
  }

  // --------------------------------------------------------------------------
  // Custom Pack URL Resolution & AudioBuffer Fetch/Decode Cache
  // --------------------------------------------------------------------------

  private resolveAudioUrlFromKeys(
    keys: readonly string[],
    categories: readonly AudioCategory[],
  ): string | null {
    for (let i = 0; i < keys.length; i++) {
      const key = keys[i];
      for (let c = 0; c < categories.length; c++) {
        const url = this.registry.getAudioUrlForKey(categories[c], key);
        if (url && !this.failedUrls.has(url)) {
          return url;
        }
      }
    }
    return null;
  }

  private async fetchAndDecodeBuffer(url: string): Promise<AudioBuffer | null> {
    if (this.disposed || !this.ctx || this.failedUrls.has(url)) return null;

    const cached = this.bufferCache.get(url);
    if (cached) return cached;

    const existing = this.pendingDecodes.get(url);
    if (existing) return existing;

    if (typeof fetch !== 'function') {
      this.failedUrls.add(url);
      return null;
    }

    const ctx = this.ctx;
    const promise = (async (): Promise<AudioBuffer | null> => {
      try {
        const res = await fetch(url);
        if (!res.ok) {
          this.failedUrls.add(url);
          return null;
        }
        const raw = await res.arrayBuffer();
        if (this.disposed || this.ctx !== ctx) return null;
        const decoded = await ctx.decodeAudioData(raw.slice(0));
        if (this.disposed || this.ctx !== ctx) return null;
        this.bufferCache.set(url, decoded);
        return decoded;
      } catch {
        this.failedUrls.add(url);
        return null;
      } finally {
        this.pendingDecodes.delete(url);
      }
    })();

    this.pendingDecodes.set(url, promise);
    return promise;
  }
}
