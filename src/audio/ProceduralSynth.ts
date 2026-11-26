/**
 * Krunked Dweller — 100% Original Gothic Fairy-Tale Procedural Web Audio Synth
 *
 * Synthesizes:
 * 1. Chamber Music Sequencer (Music-Box Celesta, Pizzicato Cello/Bass Waltz,
 *    Brooding Harpsichord, Bowed Chamber Strings, Urgent Boss Timpani with
 *    dynamic Phase 2/3 tempo & pitch speed-up mirroring `boss_speed_up_song`).
 * 2. Continuous Ambient Bed Generator (filtered brown/pink wind, cave resonance
 *    drones, gentle rain shimmer, water drips, tidal surf, campfire crackle).
 * 3. Tactile One-Shot SFX Synth for all 31 `SimEvent` types.
 *
 * Strictly Node-safe (never accesses `window`/`AudioContext` at module scope)
 * and zero-leak (every node disconnects cleanly via `onended` / teardown).
 */

import type {
  AmbientBedKey,
  MusicMotifKey,
  SfxLogicalKey,
} from './soundManifest.ts';

export interface SynthSfxOptions {
  gain?: number;
  pitchRate?: number;
  tag?: string;
  value?: number;
  onEnded?: () => void;
}

type LeadInstrument = 'celesta' | 'harpsichord' | 'strings';
type CounterInstrument = 'celesta' | 'harpsichord' | 'strings' | 'none';
type PercHit = 'timpani' | 'brush' | 'bell' | 'wood' | null;

interface MotifScore {
  bpm: number;
  stepsPerBeat: number;
  rootMidi: number;
  scale: readonly number[];
  leadInstrument: LeadInstrument;
  counterInstrument: CounterInstrument;
  leadGain: number;
  bassGain: number;
  chordGain: number;
  leadPattern: readonly (number | null)[];
  bassPattern: readonly (number | null)[];
  chordPattern: readonly (readonly number[] | null)[];
  percPattern?: readonly PercHit[];
  isBoss?: boolean;
}

interface AmbientProfile {
  noiseType: 'brown' | 'pink';
  filterType: BiquadFilterType;
  baseFreq: number;
  lfoFreq: number;
  lfoDepth: number;
  q: number;
  bedGain: number;
  droneFreq?: number;
  droneGain?: number;
  rainShimmer?: number;
  crackleRateMs?: number;
  dripRateMs?: number;
}

const SCHEDULER_INTERVAL_MS = 45;
const LOOKAHEAD_SEC = 0.17;

// Scales (intervals in semitones)
const SCALE_HARMONIC_MINOR = [0, 2, 3, 5, 7, 8, 11] as const;
const SCALE_NATURAL_MINOR = [0, 2, 3, 5, 7, 8, 10] as const;
const SCALE_DORIAN = [0, 2, 3, 5, 7, 9, 10] as const;
const SCALE_PHRYGIAN = [0, 1, 3, 5, 7, 8, 10] as const;
const SCALE_PHRYGIAN_DOM = [0, 1, 4, 5, 7, 8, 10] as const;
const SCALE_HUNGARIAN_MINOR = [0, 2, 3, 6, 7, 8, 11] as const;

function midiToHz(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

function degreeToMidi(
  rootMidi: number,
  scale: readonly number[],
  degree: number,
): number {
  const len = scale.length;
  const octave = Math.floor(degree / len);
  const idx = ((degree % len) + len) % len;
  return rootMidi + octave * 12 + scale[idx];
}

function disconnectSafe(...nodes: Array<AudioNode | null | undefined>): void {
  for (const node of nodes) {
    if (!node) continue;
    try {
      node.disconnect();
    } catch {
      // Already disconnected
    }
  }
}

function stopSourceSafe(
  src: AudioScheduledSourceNode | null | undefined,
): void {
  if (!src) return;
  try {
    src.stop();
  } catch {
    // Already stopped or never started
  }
}

// ============================================================================
// MOTIF SCORES (15 BIOME MOTIFS + 6 BOSS MOTIFS)
// ============================================================================

const MOTIF_SCORES: Readonly<Record<MusicMotifKey, MotifScore>> = {
  // 1. The Hollow Well — warm 3/4 hearth music-box celesta & pizzicato cello waltz in D harmonic minor
  hollow_well_waltz: {
    bpm: 92,
    stepsPerBeat: 2, // 6 steps per 3/4 bar, 24 steps = 4 bars
    rootMidi: 62, // D4
    scale: SCALE_HARMONIC_MINOR,
    leadInstrument: 'celesta',
    counterInstrument: 'strings',
    leadGain: 0.24,
    bassGain: 0.28,
    chordGain: 0.13,
    leadPattern: [
      4, null, 2, null, 1, 2,
      0, null, null, 4, 5, 4,
      3, null, 2, null, 1, null,
      -1, null, 0, null, null, null,
    ],
    bassPattern: [
      -7, null, null, null, null, null,
      -10, null, null, null, null, null,
      -9, null, null, null, null, null,
      -10, null, -8, null, -7, null,
    ],
    chordPattern: [
      null, null, [0, 2], null, [0, 4], null,
      null, null, [-2, 0], null, [-2, 2], null,
      null, null, [-1, 1], null, [-1, 3], null,
      null, null, [-3, -1], null, [-1, 2], null,
    ],
  },

  // 2. Twilight Garden — wistful 3/4 moonlit waltz in A Dorian/minor
  twilight_waltz: {
    bpm: 102,
    stepsPerBeat: 2,
    rootMidi: 69, // A4
    scale: SCALE_DORIAN,
    leadInstrument: 'celesta',
    counterInstrument: 'harpsichord',
    leadGain: 0.23,
    bassGain: 0.27,
    chordGain: 0.12,
    leadPattern: [
      0, null, 2, 4, 5, null,
      4, null, 2, null, 1, null,
      3, null, 2, 0, -1, null,
      0, null, 4, null, 2, null,
    ],
    bassPattern: [
      -14, null, null, null, null, null,
      -11, null, null, null, null, null,
      -12, null, null, null, null, null,
      -10, null, null, -11, null, null,
    ],
    chordPattern: [
      null, null, [-7, -5], null, [-5, -3], null,
      null, null, [-4, -2], null, [-4, 0], null,
      null, null, [-5, -3], null, [-5, -1], null,
      null, null, [-7, -3], null, [-5, -2], null,
    ],
  },

  // 3. Trapper's Lodge — 4/4 brooding harpsichord & dark cello ostinato in E Phrygian
  lodge_harpsichord: {
    bpm: 108,
    stepsPerBeat: 2, // 8 steps/bar, 16 steps = 2 bars
    rootMidi: 64, // E4
    scale: SCALE_PHRYGIAN,
    leadInstrument: 'harpsichord',
    counterInstrument: 'strings',
    leadGain: 0.22,
    bassGain: 0.3,
    chordGain: 0.14,
    leadPattern: [
      0, 4, 3, 1, 0, 4, 5, 4,
      1, 5, 4, 3, 2, 1, 0, -1,
    ],
    bassPattern: [
      -7, null, -7, null, -6, null, -7, null,
      -9, null, -9, null, -8, null, -10, null,
    ],
    chordPattern: [
      [-7, -3], null, null, null, [-6, -3], null, null, null,
      [-5, -2], null, null, null, [-8, -4], null, null, null,
    ],
    percPattern: [
      'wood', null, null, 'brush', 'wood', null, 'brush', null,
      'wood', null, null, 'brush', 'wood', null, 'brush', 'wood',
    ],
  },

  // 4. The Whispering Bog — creeping 6/8 damp lullaby in F# Hungarian minor
  whispering_bog: {
    bpm: 84,
    stepsPerBeat: 3, // 18 steps = 3 bars of 6/8
    rootMidi: 66, // F#4
    scale: SCALE_HUNGARIAN_MINOR,
    leadInstrument: 'celesta',
    counterInstrument: 'strings',
    leadGain: 0.21,
    bassGain: 0.28,
    chordGain: 0.12,
    leadPattern: [
      0, null, 2, 3, null, 2,
      1, null, 0, -1, null, null,
      4, null, 3, 2, null, 1,
    ],
    bassPattern: [
      -14, null, null, -11, null, null,
      -13, null, null, -14, null, null,
      -10, null, null, -11, null, null,
    ],
    chordPattern: [
      null, [-7, -4], null, null, [-7, -3], null,
      null, [-8, -5], null, null, [-7, -4], null,
      null, [-6, -3], null, null, [-8, -4], null,
    ],
  },

  // 5. The Sluice Drains — echoing 4/4 iron cello ostinato in C minor
  sluice_ostinato: {
    bpm: 96,
    stepsPerBeat: 2,
    rootMidi: 60, // C4
    scale: SCALE_NATURAL_MINOR,
    leadInstrument: 'harpsichord',
    counterInstrument: 'celesta',
    leadGain: 0.2,
    bassGain: 0.32,
    chordGain: 0.13,
    leadPattern: [
      0, null, 4, null, 3, 2, 0, null,
      -1, null, 2, null, 1, 0, -2, null,
    ],
    bassPattern: [
      -7, -7, null, -10, -7, null, -9, null,
      -8, -8, null, -11, -10, null, -12, null,
    ],
    chordPattern: [
      [-7, -5], null, null, null, [-7, -3], null, null, null,
      [-8, -5], null, null, null, [-10, -6], null, null, null,
    ],
    percPattern: [
      'timpani', null, null, null, 'wood', null, null, 'brush',
      'timpani', null, null, 'brush', 'wood', null, null, null,
    ],
  },

  // 6. Lantern Docks — swaying 3/4 nautical gothic waltz in G minor
  lantern_docks: {
    bpm: 98,
    stepsPerBeat: 2,
    rootMidi: 67, // G4
    scale: SCALE_NATURAL_MINOR,
    leadInstrument: 'celesta',
    counterInstrument: 'strings',
    leadGain: 0.23,
    bassGain: 0.29,
    chordGain: 0.14,
    leadPattern: [
      0, null, 1, 2, 4, null,
      3, null, 2, null, 0, null,
      -1, null, 0, 2, 1, null,
      -2, null, -1, null, 0, null,
    ],
    bassPattern: [
      -14, null, null, null, null, null,
      -10, null, null, null, null, null,
      -12, null, null, null, null, null,
      -11, null, null, -14, null, null,
    ],
    chordPattern: [
      null, null, [-7, -5], null, [-7, -3], null,
      null, null, [-5, -3], null, [-5, -1], null,
      null, null, [-6, -4], null, [-6, -2], null,
      null, null, [-8, -5], null, [-7, -3], null,
    ],
  },

  // 7. Ashen Valley — solemn 4/4 wind-swept string elegy in C# minor
  ashen_elegy: {
    bpm: 80,
    stepsPerBeat: 2,
    rootMidi: 61, // C#4
    scale: SCALE_NATURAL_MINOR,
    leadInstrument: 'strings',
    counterInstrument: 'celesta',
    leadGain: 0.22,
    bassGain: 0.28,
    chordGain: 0.14,
    leadPattern: [
      4, null, null, 3, 2, null, 0, null,
      1, null, null, 0, -1, null, null, null,
    ],
    bassPattern: [
      -7, null, null, null, -9, null, null, null,
      -10, null, null, null, -8, null, -10, null,
    ],
    chordPattern: [
      [-7, -3], null, null, null, [-9, -5], null, null, null,
      [-10, -6], null, null, null, [-8, -4], null, null, null,
    ],
  },

  // 8. Amber Woods — luminous bittersweet 3/4 autumn waltz in B Dorian
  amber_waltz: {
    bpm: 106,
    stepsPerBeat: 2,
    rootMidi: 71, // B4
    scale: SCALE_DORIAN,
    leadInstrument: 'celesta',
    counterInstrument: 'strings',
    leadGain: 0.23,
    bassGain: 0.26,
    chordGain: 0.14,
    leadPattern: [
      2, null, 4, null, 5, 4,
      2, null, 1, null, 0, null,
      -1, null, 1, null, 2, 4,
      1, null, 0, null, null, null,
    ],
    bassPattern: [
      -14, null, null, null, null, null,
      -11, null, null, null, null, null,
      -13, null, null, null, null, null,
      -12, null, null, -11, null, null,
    ],
    chordPattern: [
      null, null, [-7, -5], null, [-5, -2], null,
      null, null, [-6, -3], null, [-6, -1], null,
      null, null, [-8, -5], null, [-7, -3], null,
      null, null, [-7, -4], null, [-5, -3], null,
    ],
  },

  // 9. Starwatch Spire — crystalline 6/8 clockwork nocturne in F harmonic minor
  starwatch_nocturne: {
    bpm: 94,
    stepsPerBeat: 3,
    rootMidi: 65, // F4
    scale: SCALE_HARMONIC_MINOR,
    leadInstrument: 'celesta',
    counterInstrument: 'harpsichord',
    leadGain: 0.24,
    bassGain: 0.25,
    chordGain: 0.13,
    leadPattern: [
      0, 4, 7, 6, 4, 2,
      3, 5, 7, 5, 4, null,
      2, 4, 6, 4, 1, 0,
    ],
    bassPattern: [
      -14, null, null, -10, null, null,
      -11, null, null, -10, null, null,
      -12, null, null, -13, null, null,
    ],
    chordPattern: [
      null, null, [-7, -3], null, null, [-7, -2],
      null, null, [-6, -2], null, null, [-7, -3],
      null, null, [-8, -4], null, null, [-9, -5],
    ],
    percPattern: [
      'bell', null, null, null, null, null,
      null, null, null, 'bell', null, null,
      null, null, null, null, null, null,
    ],
  },

  // 10. Midnight Mire — submerged 3/4 ghostly waltz in Eb minor
  midnight_mire: {
    bpm: 82,
    stepsPerBeat: 2,
    rootMidi: 63, // Eb4
    scale: SCALE_NATURAL_MINOR,
    leadInstrument: 'celesta',
    counterInstrument: 'strings',
    leadGain: 0.21,
    bassGain: 0.3,
    chordGain: 0.13,
    leadPattern: [
      0, null, null, 2, 4, null,
      3, null, null, 1, 0, null,
      -1, null, null, 1, 2, null,
      0, null, null, -2, null, null,
    ],
    bassPattern: [
      -14, null, null, null, null, null,
      -12, null, null, null, null, null,
      -11, null, null, null, null, null,
      -14, null, null, null, null, null,
    ],
    chordPattern: [
      null, null, [-7, -5], null, null, null,
      null, null, [-8, -5], null, null, null,
      null, null, [-9, -5], null, null, null,
      null, null, [-7, -3], null, null, null,
    ],
  },

  // 11. Porcelain Atelier — uncanny 3/4 doll-box harpsichord minuet in D Hungarian minor
  porcelain_box: {
    bpm: 112,
    stepsPerBeat: 2,
    rootMidi: 74, // D5 (music-box high register)
    scale: SCALE_HUNGARIAN_MINOR,
    leadInstrument: 'celesta',
    counterInstrument: 'harpsichord',
    leadGain: 0.22,
    bassGain: 0.24,
    chordGain: 0.14,
    leadPattern: [
      0, 2, 3, 4, 6, 4,
      3, null, 2, 1, 0, null,
      -1, 0, 2, 3, 2, 1,
      0, null, -1, null, 0, null,
    ],
    bassPattern: [
      -14, null, -10, null, -11, null,
      -14, null, -12, null, -14, null,
      -15, null, -12, null, -11, null,
      -14, null, -15, null, -14, null,
    ],
    chordPattern: [
      null, null, [-7, -4], null, [-7, -3], null,
      null, null, [-7, -5], null, [-7, -3], null,
      null, null, [-8, -5], null, [-8, -4], null,
      null, null, [-7, -4], null, [-7, -3], null,
    ],
  },

  // 12. Withered Keep — stately 4/4 ruined gothic harpsichord march in A harmonic minor
  withered_keep: {
    bpm: 100,
    stepsPerBeat: 2,
    rootMidi: 57, // A3
    scale: SCALE_HARMONIC_MINOR,
    leadInstrument: 'harpsichord',
    counterInstrument: 'strings',
    leadGain: 0.24,
    bassGain: 0.32,
    chordGain: 0.16,
    leadPattern: [
      7, null, 6, 7, 9, null, 7, 5,
      4, null, 6, 4, 3, 2, 1, null,
    ],
    bassPattern: [
      -7, null, -7, -5, -4, null, -7, null,
      -9, null, -8, null, -10, null, -11, -10,
    ],
    chordPattern: [
      [0, 2, 4], null, null, null, [0, 2, 4], null, null, null,
      [-2, 0, 2], null, null, null, [-3, -1, 2], null, null, null,
    ],
    percPattern: [
      'timpani', null, null, null, 'wood', null, null, null,
      'timpani', null, 'brush', null, 'wood', null, 'brush', null,
    ],
  },

  // 13. Barrow Crypt — slow funereal 4/4 cello requiem & distant bell in Bb minor
  barrow_requiem: {
    bpm: 74,
    stepsPerBeat: 2,
    rootMidi: 58, // Bb3
    scale: SCALE_PHRYGIAN,
    leadInstrument: 'strings',
    counterInstrument: 'celesta',
    leadGain: 0.24,
    bassGain: 0.34,
    chordGain: 0.15,
    leadPattern: [
      7, null, null, 8, 7, null, 5, null,
      4, null, null, 3, 1, null, 0, null,
    ],
    bassPattern: [
      -7, null, null, null, -6, null, null, null,
      -9, null, null, null, -10, null, -7, null,
    ],
    chordPattern: [
      [0, 4], null, null, null, [1, 4], null, null, null,
      [-2, 2], null, null, null, [-3, 1], null, null, null,
    ],
    percPattern: [
      'bell', null, null, null, null, null, null, null,
      null, null, null, null, 'timpani', null, null, null,
    ],
  },

  // 14. Cobweb Hostel — skewed 3/4 parlor harpsichord waltz in G harmonic minor
  cobweb_hostel: {
    bpm: 108,
    stepsPerBeat: 2,
    rootMidi: 67, // G4
    scale: SCALE_HARMONIC_MINOR,
    leadInstrument: 'harpsichord',
    counterInstrument: 'celesta',
    leadGain: 0.22,
    bassGain: 0.28,
    chordGain: 0.15,
    leadPattern: [
      0, 2, 4, null, 6, 4,
      5, null, 4, 2, 1, null,
      -1, 1, 3, null, 2, 0,
      -1, null, 0, null, 4, null,
    ],
    bassPattern: [
      -14, null, null, null, null, null,
      -11, null, null, null, null, null,
      -13, null, null, null, null, null,
      -15, null, -14, null, null, null,
    ],
    chordPattern: [
      null, null, [-7, -5], null, [-7, -3], null,
      null, null, [-6, -3], null, [-6, -1], null,
      null, null, [-8, -4], null, [-7, -3], null,
      null, null, [-8, -5], null, [-7, -3], null,
    ],
  },

  // 15. The Deep Abyss & Empress's Spire — oppressive royal cathedral ostinato in D Phrygian Dominant
  empress_abyss: {
    bpm: 96,
    stepsPerBeat: 2,
    rootMidi: 62, // D4
    scale: SCALE_PHRYGIAN_DOM,
    leadInstrument: 'harpsichord',
    counterInstrument: 'strings',
    leadGain: 0.24,
    bassGain: 0.34,
    chordGain: 0.18,
    leadPattern: [
      0, null, 1, 2, 4, null, 2, 1,
      0, null, 5, 4, 2, 1, 0, -1,
    ],
    bassPattern: [
      -7, null, -7, null, -6, null, -7, null,
      -9, null, -8, null, -6, null, -7, null,
    ],
    chordPattern: [
      [-7, -5, -3], null, null, null, [-6, -4, -2], null, null, null,
      [-9, -5, -3], null, null, null, [-8, -5, -3], null, null, null,
    ],
    percPattern: [
      'timpani', null, null, 'bell', 'timpani', null, null, null,
      'timpani', null, 'brush', null, 'timpani', null, 'bell', null,
    ],
  },

  // ==========================================================================
  // BOSS MOTIFS (Urgent Chamber Strings + Harpsichord + Timpani + Phase Speed-Up)
  // ==========================================================================

  // Boss 1 / Garden / Woods / Valley — The Briar Warden driving gothic chamber strings
  boss_warden: {
    bpm: 132,
    stepsPerBeat: 2,
    rootMidi: 62, // D4
    scale: SCALE_HARMONIC_MINOR,
    leadInstrument: 'harpsichord',
    counterInstrument: 'strings',
    leadGain: 0.26,
    bassGain: 0.35,
    chordGain: 0.17,
    isBoss: true,
    leadPattern: [
      0, 4, 2, 4, 5, 4, 2, 1,
      0, 4, 6, 4, 7, 6, 4, 2,
      3, 5, 4, 2, 1, 2, 0, -1,
      0, 2, 4, 6, 7, null, 4, null,
    ],
    bassPattern: [
      -7, -7, -7, -7, -9, -9, -9, -9,
      -10, -10, -10, -10, -8, -8, -11, -10,
      -9, -9, -9, -9, -11, -11, -10, -10,
      -7, -7, -8, -8, -7, null, -10, -8,
    ],
    chordPattern: [
      [-7, -3], null, [-7, -3], null, [-9, -5], null, [-9, -5], null,
      [-10, -6], null, [-10, -6], null, [-8, -4], null, [-11, -7], null,
      [-9, -5], null, [-9, -5], null, [-11, -7], null, [-10, -6], null,
      [-7, -3], null, [-8, -4], null, [-7, -3], null, [-10, -6], null,
    ],
    percPattern: [
      'timpani', null, 'brush', null, 'timpani', 'wood', 'brush', null,
      'timpani', null, 'brush', 'wood', 'timpani', null, 'brush', 'wood',
      'timpani', null, 'brush', null, 'timpani', 'wood', 'brush', null,
      'timpani', 'wood', 'timpani', 'brush', 'timpani', null, 'wood', 'brush',
    ],
  },

  // Swarm / Collective — jittery frantic 6/8 gothic tarantella in E Hungarian minor
  boss_swarm: {
    bpm: 138,
    stepsPerBeat: 3,
    rootMidi: 64, // E4
    scale: SCALE_HUNGARIAN_MINOR,
    leadInstrument: 'harpsichord',
    counterInstrument: 'celesta',
    leadGain: 0.25,
    bassGain: 0.34,
    chordGain: 0.16,
    isBoss: true,
    leadPattern: [
      0, 2, 3, 4, 3, 2,
      1, 2, 3, 6, 4, 3,
      2, 3, 4, 7, 6, 4,
      3, 2, 1, 0, -1, 0,
    ],
    bassPattern: [
      -7, null, -7, -10, null, -7,
      -8, null, -8, -11, null, -8,
      -9, null, -9, -12, null, -9,
      -10, null, -11, -7, null, -10,
    ],
    chordPattern: [
      [-7, -4], null, null, [-7, -3], null, null,
      [-8, -5], null, null, [-8, -4], null, null,
      [-9, -5], null, null, [-9, -4], null, null,
      [-10, -6], null, null, [-7, -3], null, null,
    ],
    percPattern: [
      'timpani', null, 'wood', 'brush', null, 'wood',
      'timpani', null, 'wood', 'brush', 'wood', 'brush',
      'timpani', null, 'wood', 'brush', null, 'wood',
      'timpani', 'wood', 'brush', 'timpani', null, 'wood',
    ],
  },

  // Sluice Matron / Sevenfold Shrine / Barrow Keeper — heavy relentless 4/4 timpani dirge
  boss_matron: {
    bpm: 124,
    stepsPerBeat: 2,
    rootMidi: 58, // Bb3
    scale: SCALE_PHRYGIAN,
    leadInstrument: 'strings',
    counterInstrument: 'harpsichord',
    leadGain: 0.27,
    bassGain: 0.36,
    chordGain: 0.18,
    isBoss: true,
    leadPattern: [
      7, null, 8, 7, 5, null, 4, 3,
      1, null, 3, 4, 5, null, 1, null,
      7, 8, 10, 8, 7, 5, 4, 3,
      1, 3, 4, 5, 7, null, 8, 7,
    ],
    bassPattern: [
      -7, null, -7, -6, -7, null, -10, null,
      -9, null, -9, -8, -10, null, -7, null,
      -7, -7, -6, -6, -9, -9, -10, -10,
      -11, -11, -10, -10, -7, null, -6, -7,
    ],
    chordPattern: [
      [0, 4], null, [1, 4], null, [0, 3], null, [-2, 2], null,
      [-3, 1], null, [-2, 2], null, [-3, 1], null, [0, 4], null,
      [0, 4], null, [1, 5], null, [-2, 3], null, [-3, 2], null,
      [-4, 1], null, [-3, 2], null, [0, 4], null, [1, 4], null,
    ],
    percPattern: [
      'timpani', null, 'timpani', null, 'wood', null, 'brush', 'timpani',
      'timpani', null, 'brush', 'wood', 'timpani', null, 'bell', null,
      'timpani', 'brush', 'timpani', 'wood', 'timpani', null, 'brush', 'wood',
      'timpani', 'wood', 'timpani', 'wood', 'timpani', 'bell', 'brush', 'timpani',
    ],
  },

  // Abyssal Maw — relentless chasing ostinato in C harmonic minor
  boss_maw: {
    bpm: 136,
    stepsPerBeat: 2,
    rootMidi: 60, // C4
    scale: SCALE_HARMONIC_MINOR,
    leadInstrument: 'harpsichord',
    counterInstrument: 'strings',
    leadGain: 0.26,
    bassGain: 0.36,
    chordGain: 0.16,
    isBoss: true,
    leadPattern: [
      0, 2, 4, 5, 4, 2, 1, -1,
      0, 2, 4, 7, 6, 4, 2, 0,
    ],
    bassPattern: [
      -7, -7, -10, -7, -9, -9, -11, -10,
      -7, -7, -10, -7, -8, -10, -11, -10,
    ],
    chordPattern: [
      [-7, -3], null, [-7, -3], null, [-9, -5], null, [-10, -6], null,
      [-7, -3], null, [-7, -3], null, [-8, -4], null, [-11, -7], null,
    ],
    percPattern: [
      'timpani', 'brush', 'wood', 'brush', 'timpani', 'brush', 'wood', 'timpani',
      'timpani', 'brush', 'wood', 'brush', 'timpani', 'wood', 'brush', 'wood',
    ],
  },

  // Moonchorus / Looking-Glass Weaver / Tin Effigy — crystalline clockwork combat concerto
  boss_elect: {
    bpm: 140,
    stepsPerBeat: 2,
    rootMidi: 65, // F4
    scale: SCALE_HUNGARIAN_MINOR,
    leadInstrument: 'celesta',
    counterInstrument: 'harpsichord',
    leadGain: 0.26,
    bassGain: 0.33,
    chordGain: 0.16,
    isBoss: true,
    leadPattern: [
      0, 3, 4, 7, 6, 4, 3, 2,
      1, 4, 6, 7, 9, 7, 6, 4,
    ],
    bassPattern: [
      -14, null, -14, -10, -11, null, -10, -14,
      -13, null, -13, -10, -12, -11, -10, -14,
    ],
    chordPattern: [
      [-7, -3], null, [-7, -4], null, [-6, -2], null, [-7, -3], null,
      [-8, -4], null, [-8, -3], null, [-7, -4], null, [-7, -3], null,
    ],
    percPattern: [
      'timpani', 'wood', 'brush', 'wood', 'timpani', 'bell', 'brush', 'wood',
      'timpani', 'wood', 'brush', 'timpani', 'wood', 'brush', 'bell', 'wood',
    ],
  },

  // Final Boss: The Briar Empress — grand tragic gothic concerto in D harmonic/Phrygian dominant
  boss_empress: {
    bpm: 138,
    stepsPerBeat: 2,
    rootMidi: 62, // D4
    scale: SCALE_HARMONIC_MINOR,
    leadInstrument: 'harpsichord',
    counterInstrument: 'celesta',
    leadGain: 0.28,
    bassGain: 0.38,
    chordGain: 0.2,
    isBoss: true,
    leadPattern: [
      7, 6, 7, 9, 7, 6, 4, 2,
      3, 4, 5, 7, 6, null, 4, 2,
      0, 2, 4, 6, 7, 9, 10, 9,
      7, 6, 4, 2, 1, 2, 0, null,
    ],
    bassPattern: [
      -7, -7, -7, -7, -10, -10, -8, -8,
      -9, -9, -9, -9, -10, -10, -11, -10,
      -7, -7, -6, -6, -5, -5, -8, -8,
      -9, -9, -10, -10, -11, -10, -7, -7,
    ],
    chordPattern: [
      [-7, -3, 0], null, [-7, -3, 0], null, [-10, -6, -3], null, [-8, -4, -1], null,
      [-9, -5, -2], null, [-9, -5, -2], null, [-10, -6, -3], null, [-11, -7, -3], null,
      [-7, -3, 0], null, [-6, -2, 1], null, [-5, -1, 2], null, [-8, -4, -1], null,
      [-9, -5, -2], null, [-10, -6, -3], null, [-11, -7, -3], null, [-7, -3, 0], null,
    ],
    percPattern: [
      'timpani', null, 'brush', 'wood', 'timpani', 'bell', 'brush', 'wood',
      'timpani', 'wood', 'brush', 'timpani', 'timpani', null, 'brush', 'wood',
      'timpani', 'wood', 'timpani', 'brush', 'timpani', 'bell', 'brush', 'wood',
      'timpani', 'wood', 'timpani', 'wood', 'timpani', 'bell', 'timpani', 'brush',
    ],
  },
};

// ============================================================================
// AMBIENT BED PROFILES (ALL 15 BIOME BEDS)
// ============================================================================

const AMBIENT_PROFILES: Readonly<Record<AmbientBedKey, AmbientProfile>> = {
  well_hearth: {
    noiseType: 'brown',
    filterType: 'bandpass',
    baseFreq: 190,
    lfoFreq: 0.11,
    lfoDepth: 55,
    q: 1.4,
    bedGain: 0.2,
    droneFreq: 73.42, // D2 hollow well air resonance
    droneGain: 0.036,
    crackleRateMs: 420,
  },
  garden_rain: {
    noiseType: 'pink',
    filterType: 'bandpass',
    baseFreq: 420,
    lfoFreq: 0.09,
    lfoDepth: 130,
    q: 0.9,
    bedGain: 0.16,
    rainShimmer: 0.12,
    dripRateMs: 1400,
  },
  lodge_hearth: {
    noiseType: 'brown',
    filterType: 'lowpass',
    baseFreq: 280,
    lfoFreq: 0.13,
    lfoDepth: 85,
    q: 0.8,
    bedGain: 0.2,
    crackleRateMs: 310,
  },
  bog_rain: {
    noiseType: 'pink',
    filterType: 'bandpass',
    baseFreq: 310,
    lfoFreq: 0.08,
    lfoDepth: 90,
    q: 1.2,
    bedGain: 0.17,
    droneFreq: 69.3, // C#2 bog hum
    droneGain: 0.032,
    rainShimmer: 0.13,
    dripRateMs: 1050,
  },
  cave_drip: {
    noiseType: 'brown',
    filterType: 'bandpass',
    baseFreq: 165,
    lfoFreq: 0.07,
    lfoDepth: 45,
    q: 2.1,
    bedGain: 0.22,
    droneFreq: 65.41, // C2 cave resonance
    droneGain: 0.042,
    dripRateMs: 850,
  },
  docks_tide: {
    noiseType: 'brown',
    filterType: 'lowpass',
    baseFreq: 340,
    lfoFreq: 0.16,
    lfoDepth: 190,
    q: 0.7,
    bedGain: 0.22,
    rainShimmer: 0.05,
  },
  ashen_gale: {
    noiseType: 'pink',
    filterType: 'bandpass',
    baseFreq: 560,
    lfoFreq: 0.15,
    lfoDepth: 260,
    q: 2.2,
    bedGain: 0.18,
    droneFreq: 69.3,
    droneGain: 0.03,
    crackleRateMs: 700,
  },
  autumn_wind: {
    noiseType: 'pink',
    filterType: 'bandpass',
    baseFreq: 620,
    lfoFreq: 0.12,
    lfoDepth: 210,
    q: 1.3,
    bedGain: 0.15,
    rainShimmer: 0.07,
  },
  spire_ether: {
    noiseType: 'pink',
    filterType: 'bandpass',
    baseFreq: 780,
    lfoFreq: 0.09,
    lfoDepth: 280,
    q: 2.8,
    bedGain: 0.14,
    droneFreq: 87.31, // F2 ether resonance
    droneGain: 0.034,
  },
  mire_tide: {
    noiseType: 'brown',
    filterType: 'lowpass',
    baseFreq: 250,
    lfoFreq: 0.1,
    lfoDepth: 110,
    q: 1.0,
    bedGain: 0.21,
    droneFreq: 61.74, // B1
    droneGain: 0.038,
    dripRateMs: 1200,
  },
  atelier_hush: {
    noiseType: 'pink',
    filterType: 'bandpass',
    baseFreq: 340,
    lfoFreq: 0.06,
    lfoDepth: 60,
    q: 1.8,
    bedGain: 0.13,
    droneFreq: 73.42,
    droneGain: 0.028,
  },
  keep_draft: {
    noiseType: 'brown',
    filterType: 'bandpass',
    baseFreq: 230,
    lfoFreq: 0.12,
    lfoDepth: 95,
    q: 1.7,
    bedGain: 0.21,
    droneFreq: 55.0, // A1
    droneGain: 0.04,
  },
  crypt_drone: {
    noiseType: 'brown',
    filterType: 'lowpass',
    baseFreq: 160,
    lfoFreq: 0.07,
    lfoDepth: 40,
    q: 1.5,
    bedGain: 0.22,
    droneFreq: 58.27, // Bb1
    droneGain: 0.048,
    dripRateMs: 1600,
  },
  hostel_creak: {
    noiseType: 'pink',
    filterType: 'bandpass',
    baseFreq: 360,
    lfoFreq: 0.11,
    lfoDepth: 115,
    q: 1.3,
    bedGain: 0.16,
    rainShimmer: 0.08,
    crackleRateMs: 650,
  },
  abyss_void: {
    noiseType: 'brown',
    filterType: 'lowpass',
    baseFreq: 190,
    lfoFreq: 0.08,
    lfoDepth: 70,
    q: 1.4,
    bedGain: 0.24,
    droneFreq: 55.0,
    droneGain: 0.052,
    rainShimmer: 0.04,
  },
};

// ============================================================================
// PROCEDURAL SYNTH IMPLEMENTATION
// ============================================================================

export class ProceduralSynth {
  private readonly ctx: AudioContext;
  private readonly musicBus: GainNode;
  private readonly ambientBus: GainNode;

  private readonly whiteNoise: AudioBuffer;
  private readonly pinkNoise: AudioBuffer;
  private readonly brownNoise: AudioBuffer;

  // Music sequencer state
  private currentMotif: MusicMotifKey | null = null;
  private bossPhase = 1;
  private musicStep = 0;
  private nextStepTime = 0;
  private musicTimerId: ReturnType<typeof setInterval> | null = null;
  private musicLayerGain: GainNode | null = null;

  // Ambient bed state
  private currentAmbient: AmbientBedKey | null = null;
  private ambientCleanup: ((immediate?: boolean) => void) | null = null;

  // Pending deferred disconnect tasks (flushed cleanly on dispose)
  private readonly pendingCleanups = new Set<{
    timer: ReturnType<typeof setTimeout>;
    run: () => void;
  }>();

  private disposed = false;

  constructor(
    ctx: AudioContext,
    musicBus: GainNode,
    ambientBus: GainNode,
  ) {
    this.ctx = ctx;
    this.musicBus = musicBus;
    this.ambientBus = ambientBus;

    this.whiteNoise = this.buildNoiseBuffer('white', 2.0, 0x13579bdf);
    this.pinkNoise = this.buildNoiseBuffer('pink', 3.0, 0x2468ace1);
    this.brownNoise = this.buildNoiseBuffer('brown', 4.0, 0x9e3779b9);
  }

  // --------------------------------------------------------------------------
  // Public Music Sequencer API
  // --------------------------------------------------------------------------

  startMusic(motif: MusicMotifKey, bossPhase = 1, gainScale = 0.75): void {
    if (this.disposed) return;

    const clampedPhase = Math.max(1, Math.min(3, Math.floor(bossPhase || 1)));
    if (this.currentMotif === motif && this.musicTimerId !== null) {
      this.bossPhase = clampedPhase;
      return;
    }

    this.stopMusic();

    this.currentMotif = motif;
    this.bossPhase = clampedPhase;
    this.musicStep = 0;

    const now = this.ctx.currentTime;
    const layerGain = this.ctx.createGain();
    layerGain.gain.setValueAtTime(0.0001, now);
    layerGain.gain.linearRampToValueAtTime(
      Math.max(0.05, Math.min(1.2, gainScale)),
      now + 0.45,
    );
    layerGain.connect(this.musicBus);
    this.musicLayerGain = layerGain;

    this.nextStepTime = now + 0.06;
    this.tickMusicScheduler();
    this.musicTimerId = setInterval(
      () => this.tickMusicScheduler(),
      SCHEDULER_INTERVAL_MS,
    );
  }

  setBossPhase(bossPhase: number): void {
    this.bossPhase = Math.max(1, Math.min(3, Math.floor(bossPhase || 1)));
  }

  stopMusic(immediate = false): void {
    if (this.musicTimerId !== null) {
      clearInterval(this.musicTimerId);
      this.musicTimerId = null;
    }
    this.currentMotif = null;

    if (this.musicLayerGain) {
      const oldGain = this.musicLayerGain;
      this.musicLayerGain = null;
      if (immediate) {
        disconnectSafe(oldGain);
        return;
      }
      const now = this.ctx.currentTime;
      try {
        oldGain.gain.cancelScheduledValues(now);
        oldGain.gain.setValueAtTime(Math.max(0.0001, oldGain.gain.value), now);
        oldGain.gain.linearRampToValueAtTime(0.0001, now + 0.3);
      } catch {
        // Ignore ramp errors on closing context
      }
      this.scheduleDeferredCleanup(() => disconnectSafe(oldGain), 360);
    }
  }

  // --------------------------------------------------------------------------
  // Public Ambient Bed Generator API
  // --------------------------------------------------------------------------

  startAmbient(bed: AmbientBedKey, gainScale = 0.65): void {
    if (this.disposed) return;
    if (this.currentAmbient === bed && this.ambientCleanup !== null) {
      return;
    }

    this.stopAmbient();
    this.currentAmbient = bed;

    const profile = AMBIENT_PROFILES[bed] ?? AMBIENT_PROFILES.well_hearth;
    const now = this.ctx.currentTime;

    const masterBedGain = this.ctx.createGain();
    masterBedGain.gain.setValueAtTime(0.0001, now);
    masterBedGain.gain.linearRampToValueAtTime(
      Math.max(0.05, Math.min(1.2, gainScale)),
      now + 0.65,
    );
    masterBedGain.connect(this.ambientBus);

    const sources: AudioScheduledSourceNode[] = [];
    const nodes: AudioNode[] = [masterBedGain];
    const timers: Array<ReturnType<typeof setInterval>> = [];

    // 1. Filtered Wind / Air Current Base Layer with gentle LFO sweep
    const baseSrc = this.ctx.createBufferSource();
    baseSrc.buffer =
      profile.noiseType === 'brown' ? this.brownNoise : this.pinkNoise;
    baseSrc.loop = true;

    const baseFilter = this.ctx.createBiquadFilter();
    baseFilter.type = profile.filterType;
    baseFilter.frequency.setValueAtTime(profile.baseFreq, now);
    baseFilter.Q.setValueAtTime(profile.q, now);

    const baseGain = this.ctx.createGain();
    baseGain.gain.setValueAtTime(profile.bedGain, now);

    const lfo = this.ctx.createOscillator();
    lfo.type = 'sine';
    lfo.frequency.setValueAtTime(profile.lfoFreq, now);

    const lfoGain = this.ctx.createGain();
    lfoGain.gain.setValueAtTime(profile.lfoDepth, now);

    lfo.connect(lfoGain);
    lfoGain.connect(baseFilter.frequency);
    baseSrc.connect(baseFilter);
    baseFilter.connect(baseGain);
    baseGain.connect(masterBedGain);

    baseSrc.start(now);
    lfo.start(now);
    sources.push(baseSrc, lfo);
    nodes.push(baseFilter, baseGain, lfoGain);

    // 2. Cave / Hollow Well / Abyssal Resonance Drone (optional)
    if (profile.droneFreq && profile.droneGain) {
      const droneA = this.ctx.createOscillator();
      droneA.type = 'sine';
      droneA.frequency.setValueAtTime(profile.droneFreq, now);

      const droneB = this.ctx.createOscillator();
      droneB.type = 'triangle';
      droneB.frequency.setValueAtTime(profile.droneFreq * 1.498, now); // eerie dark fifth

      const droneFilter = this.ctx.createBiquadFilter();
      droneFilter.type = 'lowpass';
      droneFilter.frequency.setValueAtTime(220, now);

      const droneGain = this.ctx.createGain();
      droneGain.gain.setValueAtTime(profile.droneGain, now);

      droneA.connect(droneFilter);
      droneB.connect(droneFilter);
      droneFilter.connect(droneGain);
      droneGain.connect(masterBedGain);

      droneA.start(now);
      droneB.start(now);
      sources.push(droneA, droneB);
      nodes.push(droneFilter, droneGain);
    }

    // 3. Gentle Rain / High-Air Shimmer Layer (optional)
    if (profile.rainShimmer && profile.rainShimmer > 0) {
      const rainSrc = this.ctx.createBufferSource();
      rainSrc.buffer = this.pinkNoise;
      rainSrc.loop = true;

      const rainFilter = this.ctx.createBiquadFilter();
      rainFilter.type = 'bandpass';
      rainFilter.frequency.setValueAtTime(3400, now);
      rainFilter.Q.setValueAtTime(0.7, now);

      const rainGain = this.ctx.createGain();
      rainGain.gain.setValueAtTime(profile.rainShimmer * 0.55, now);

      rainSrc.connect(rainFilter);
      rainFilter.connect(rainGain);
      rainGain.connect(masterBedGain);
      rainSrc.start(now, 0.7);

      sources.push(rainSrc);
      nodes.push(rainFilter, rainGain);
    }

    // 4. Organic Hearth Campfire Crackle (optional)
    if (profile.crackleRateMs) {
      const tId = setInterval(() => {
        if (this.disposed || this.ctx.state !== 'running') return;
        if (Math.random() > 0.55) return;
        this.triggerAmbientCrackle(masterBedGain);
      }, profile.crackleRateMs);
      timers.push(tId);
    }

    // 5. Resonant Cavern / Rain Droplets (optional)
    if (profile.dripRateMs) {
      const tId = setInterval(() => {
        if (this.disposed || this.ctx.state !== 'running') return;
        if (Math.random() > 0.48) return;
        this.triggerAmbientDrip(masterBedGain);
      }, profile.dripRateMs);
      timers.push(tId);
    }

    let cleaned = false;
    this.ambientCleanup = (immediate = false) => {
      if (cleaned) return;
      cleaned = true;
      for (const t of timers) clearInterval(t);

      const teardown = () => {
        for (const s of sources) stopSourceSafe(s);
        disconnectSafe(...sources, ...nodes);
      };

      if (immediate) {
        teardown();
        return;
      }

      const tNow = this.ctx.currentTime;
      try {
        masterBedGain.gain.cancelScheduledValues(tNow);
        masterBedGain.gain.setValueAtTime(
          Math.max(0.0001, masterBedGain.gain.value),
          tNow,
        );
        masterBedGain.gain.linearRampToValueAtTime(0.0001, tNow + 0.35);
      } catch {
        // Ignore ramp errors
      }

      this.scheduleDeferredCleanup(teardown, 420);
    };
  }

  stopAmbient(immediate = false): void {
    this.currentAmbient = null;
    if (this.ambientCleanup) {
      const fn = this.ambientCleanup;
      this.ambientCleanup = null;
      fn(immediate);
    }
  }

  // --------------------------------------------------------------------------
  // Public Tactile SFX Synth API (All 31 SimEvent Types)
  // --------------------------------------------------------------------------

  playSfx(
    key: SfxLogicalKey,
    destination: AudioNode,
    options: SynthSfxOptions = {},
  ): void {
    if (this.disposed) return;

    const now = this.ctx.currentTime;
    const gain = Math.max(0.01, Math.min(1.5, options.gain ?? 0.8));
    const rate = Math.max(0.5, Math.min(2.0, options.pitchRate ?? 1.0));

    let released = false;
    const release = () => {
      if (released) return;
      released = true;
      options.onEnded?.();
    };

    switch (key) {
      case 'footstep':
        this.sfxFootstep(destination, now, gain, rate, release);
        break;
      case 'jump':
        this.sfxJump(destination, now, gain, rate, release);
        break;
      case 'wall_jump':
        this.sfxWallJump(destination, now, gain, rate, release);
        break;
      case 'slide':
        this.sfxSlide(destination, now, gain, rate, release);
        break;
      case 'slash':
        this.sfxSlash(destination, now, gain, rate, release);
        break;
      case 'hit':
        this.sfxHit(destination, now, gain, rate, release);
        break;
      case 'enemy_die':
        this.sfxEnemyDie(destination, now, gain, rate, release);
        break;
      case 'boss_phase':
        this.sfxBossPhase(destination, now, gain, rate, options.value, release);
        break;
      case 'boss_defeat':
        this.sfxBossDefeat(destination, now, gain, release);
        break;
      case 'slingshot_fire':
        this.sfxSlingshotFire(destination, now, gain, rate, release);
        break;
      case 'slingshot_stick':
        this.sfxSlingshotStick(destination, now, gain, rate, release);
        break;
      case 'slingshot_spring':
        this.sfxSlingshotSpring(destination, now, gain, rate, release);
        break;
      case 'vessel_throw':
        this.sfxVesselThrow(destination, now, gain, rate, release);
        break;
      case 'vessel_bat':
        this.sfxVesselBat(destination, now, gain, rate, release);
        break;
      case 'vessel_explode':
        this.sfxVesselExplode(destination, now, gain, rate, release);
        break;
      case 'heal_start':
        this.sfxHealStart(destination, now, gain, rate, release);
        break;
      case 'heal_success':
        this.sfxHealSuccess(destination, now, gain, release);
        break;
      case 'heal_fail':
        this.sfxHealFail(destination, now, gain, rate, release);
        break;
      case 'slam_impact':
        this.sfxSlamImpact(destination, now, gain, rate, release);
        break;
      case 'soar_start':
        this.sfxSoarStart(destination, now, gain, rate, release);
        break;
      case 'pickup':
        this.sfxPickup(destination, now, gain, rate, options.tag, release);
        break;
      case 'save_tent_rest':
        this.sfxSaveTentRest(destination, now, gain, release);
        break;
      case 'door_transition':
        this.sfxDoorTransition(destination, now, gain, rate, release);
        break;
      case 'player_hurt':
        this.sfxPlayerHurt(destination, now, gain, rate, release);
        break;
      case 'player_die':
        this.sfxPlayerDie(destination, now, gain, release);
        break;
      case 'trinket_proc':
        this.sfxTrinketProc(destination, now, gain, rate, release);
        break;
      case 'switch_flip':
        this.sfxSwitchFlip(destination, now, gain, rate, release);
        break;
      case 'torpedo_fire':
        this.sfxTorpedoFire(destination, now, gain, rate, release);
        break;
      case 'water_splash':
        this.sfxWaterSplash(destination, now, gain, rate, release);
        break;
      case 'compass_chime':
        this.sfxCompassChime(destination, now, gain, release);
        break;
      case 'victory':
        this.sfxVictory(destination, now, gain, release);
        break;
    }
  }

  dispose(): void {
    this.disposed = true;
    this.stopMusic(true);
    this.stopAmbient(true);
    for (const entry of this.pendingCleanups) {
      clearTimeout(entry.timer);
      entry.run();
    }
    this.pendingCleanups.clear();
  }

  private scheduleDeferredCleanup(run: () => void, delayMs: number): void {
    const entry = {
      timer: setTimeout(() => {
        this.pendingCleanups.delete(entry);
        run();
      }, delayMs),
      run,
    };
    this.pendingCleanups.add(entry);
  }

  // --------------------------------------------------------------------------
  // Music Sequencer Internals
  // --------------------------------------------------------------------------

  private tickMusicScheduler(): void {
    if (
      this.disposed ||
      !this.currentMotif ||
      !this.musicLayerGain ||
      this.ctx.state !== 'running'
    ) {
      return;
    }

    const score = MOTIF_SCORES[this.currentMotif];
    if (!score) return;

    const now = this.ctx.currentTime;
    // Recover gracefully if tab was backgrounded
    if (this.nextStepTime < now - 0.35) {
      this.nextStepTime = now + 0.04;
    }

    const tempoMult = score.isBoss
      ? this.bossPhase >= 3
        ? 1.24
        : this.bossPhase === 2
          ? 1.12
          : 1.0
      : 1.0;

    const stepDur = 60 / (score.bpm * tempoMult * score.stepsPerBeat);

    while (this.nextStepTime < now + LOOKAHEAD_SEC) {
      this.scheduleMusicStep(score, this.musicStep, this.nextStepTime, stepDur);
      this.nextStepTime += stepDur;
      this.musicStep += 1;
    }
  }

  private scheduleMusicStep(
    score: MotifScore,
    step: number,
    time: number,
    stepDur: number,
  ): void {
    const dest = this.musicLayerGain;
    if (!dest) return;

    // Dynamic boss phase pitch transposition (boss_speed_up_song)
    const transpose = score.isBoss
      ? this.bossPhase >= 3
        ? 2
        : this.bossPhase === 2
          ? 1
          : 0
      : 0;
    const root = score.rootMidi + transpose;

    // 1. Lead melody voice
    const leadDeg = score.leadPattern[step % score.leadPattern.length];
    if (leadDeg !== null && leadDeg !== undefined) {
      const hz = midiToHz(degreeToMidi(root, score.scale, leadDeg));
      this.triggerInstrumentNote(
        score.leadInstrument,
        dest,
        hz,
        time,
        stepDur * 1.9,
        score.leadGain,
      );
    }

    // 2. Pizzicato cello / bass voice
    const bassDeg = score.bassPattern[step % score.bassPattern.length];
    if (bassDeg !== null && bassDeg !== undefined) {
      const hz = midiToHz(degreeToMidi(root, score.scale, bassDeg));
      this.playPizzicatoCello(dest, hz, time, stepDur * 1.6, score.bassGain);
    }

    // 3. Chord / counter-voice accompaniment
    const chordDegs = score.chordPattern[step % score.chordPattern.length];
    if (chordDegs && chordDegs.length > 0 && score.counterInstrument !== 'none') {
      const perNoteGain = score.chordGain / Math.sqrt(chordDegs.length);
      for (let i = 0; i < chordDegs.length; i++) {
        const hz = midiToHz(degreeToMidi(root, score.scale, chordDegs[i]));
        this.triggerInstrumentNote(
          score.counterInstrument,
          dest,
          hz,
          time + i * 0.012,
          stepDur * 2.2,
          perNoteGain,
        );
      }
    }

    // 4. Chamber percussion / boss timpani
    if (score.percPattern && score.percPattern.length > 0) {
      const hit = score.percPattern[step % score.percPattern.length];
      if (hit) {
        this.playChamberPercussion(
          dest,
          hit,
          time,
          score.isBoss ? 0.24 : 0.14,
          midiToHz(root - 24),
        );
      }
    }

    // 5. Boss Phase 2/3 urgent string tremolo / driving offbeat accent
    if (score.isBoss && this.bossPhase >= 2 && step % 2 === 1) {
      const accentDeg = this.bossPhase >= 3 ? 7 : 4;
      const hz = midiToHz(degreeToMidi(root, score.scale, accentDeg));
      this.playHarpsichordNote(
        dest,
        hz,
        time,
        stepDur * 0.85,
        this.bossPhase >= 3 ? 0.13 : 0.08,
      );
      if (this.bossPhase >= 3) {
        this.playChamberPercussion(dest, 'brush', time + stepDur * 0.5, 0.11, 80);
      }
    }
  }

  private triggerInstrumentNote(
    inst: LeadInstrument,
    dest: AudioNode,
    hz: number,
    time: number,
    dur: number,
    gain: number,
  ): void {
    switch (inst) {
      case 'celesta':
        this.playCelestaNote(dest, hz, time, dur, gain);
        break;
      case 'harpsichord':
        this.playHarpsichordNote(dest, hz, time, dur, gain);
        break;
      case 'strings':
        this.playBowedStringNote(dest, hz, time, dur, gain);
        break;
    }
  }

  /** Warm music-box celesta (fundamental sine + shimmering 2x/3x bell overtones) */
  private playCelestaNote(
    dest: AudioNode,
    hz: number,
    time: number,
    dur: number,
    gain: number,
  ): void {
    const decay = Math.max(0.32, Math.min(1.15, dur * 1.4));
    const stopTime = time + decay + 0.04;

    const fund = this.ctx.createOscillator();
    fund.type = 'sine';
    fund.frequency.setValueAtTime(hz, time);

    const overtone = this.ctx.createOscillator();
    overtone.type = 'triangle';
    overtone.frequency.setValueAtTime(hz * 2.003, time);

    const overGain = this.ctx.createGain();
    overGain.gain.setValueAtTime(0.22, time);
    overGain.gain.exponentialRampToValueAtTime(0.001, time + decay * 0.45);

    const env = this.ctx.createGain();
    env.gain.setValueAtTime(0.0001, time);
    env.gain.linearRampToValueAtTime(gain, time + 0.006);
    env.gain.exponentialRampToValueAtTime(0.0001, time + decay);

    fund.connect(env);
    overtone.connect(overGain);
    overGain.connect(env);
    env.connect(dest);

    fund.onended = () => disconnectSafe(fund, overtone, overGain, env);
    fund.start(time);
    overtone.start(time);
    fund.stop(stopTime);
    overtone.stop(stopTime);
  }

  /** Plucked pizzicato cello / contrabass with woody lowpass transient */
  private playPizzicatoCello(
    dest: AudioNode,
    hz: number,
    time: number,
    dur: number,
    gain: number,
  ): void {
    const decay = Math.max(0.24, Math.min(0.75, dur * 1.1));
    const stopTime = time + decay + 0.04;

    const tri = this.ctx.createOscillator();
    tri.type = 'triangle';
    tri.frequency.setValueAtTime(hz, time);

    const saw = this.ctx.createOscillator();
    saw.type = 'sawtooth';
    saw.frequency.setValueAtTime(hz, time);

    const sawGain = this.ctx.createGain();
    sawGain.gain.setValueAtTime(0.35, time);

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(Math.min(1400, hz * 6), time);
    filter.frequency.exponentialRampToValueAtTime(
      Math.max(150, hz * 1.6),
      time + 0.14,
    );
    filter.Q.setValueAtTime(1.3, time);

    const env = this.ctx.createGain();
    env.gain.setValueAtTime(0.0001, time);
    env.gain.linearRampToValueAtTime(gain, time + 0.008);
    env.gain.exponentialRampToValueAtTime(0.0001, time + decay);

    tri.connect(filter);
    saw.connect(sawGain);
    sawGain.connect(filter);
    filter.connect(env);
    env.connect(dest);

    tri.onended = () => disconnectSafe(tri, saw, sawGain, filter, env);
    tri.start(time);
    saw.start(time);
    tri.stop(stopTime);
    saw.stop(stopTime);
  }

  /** Brooding gothic harpsichord (detuned sawtooth quill pluck through body resonance) */
  private playHarpsichordNote(
    dest: AudioNode,
    hz: number,
    time: number,
    dur: number,
    gain: number,
  ): void {
    const decay = Math.max(0.2, Math.min(0.6, dur * 0.95));
    const stopTime = time + decay + 0.03;

    const oscA = this.ctx.createOscillator();
    oscA.type = 'sawtooth';
    oscA.frequency.setValueAtTime(hz, time);

    const oscB = this.ctx.createOscillator();
    oscB.type = 'square';
    oscB.frequency.setValueAtTime(hz * 2.002, time);

    const bGain = this.ctx.createGain();
    bGain.gain.setValueAtTime(0.25, time);

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(Math.min(3400, hz * 3.4), time);
    filter.Q.setValueAtTime(1.1, time);

    const env = this.ctx.createGain();
    env.gain.setValueAtTime(0.0001, time);
    env.gain.linearRampToValueAtTime(gain, time + 0.003);
    env.gain.exponentialRampToValueAtTime(0.0001, time + decay);

    oscA.connect(filter);
    oscB.connect(bGain);
    bGain.connect(filter);
    filter.connect(env);
    env.connect(dest);

    oscA.onended = () => disconnectSafe(oscA, oscB, bGain, filter, env);
    oscA.start(time);
    oscB.start(time);
    oscA.stop(stopTime);
    oscB.stop(stopTime);
  }

  /** Haunting bowed chamber strings (detuned sawtooth pair with soft swell) */
  private playBowedStringNote(
    dest: AudioNode,
    hz: number,
    time: number,
    dur: number,
    gain: number,
  ): void {
    const hold = Math.max(0.35, Math.min(1.2, dur * 1.15));
    const stopTime = time + hold + 0.05;

    const oscA = this.ctx.createOscillator();
    oscA.type = 'sawtooth';
    oscA.frequency.setValueAtTime(hz * 0.997, time);

    const oscB = this.ctx.createOscillator();
    oscB.type = 'sawtooth';
    oscB.frequency.setValueAtTime(hz * 1.003, time);

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(Math.min(1600, hz * 3.2), time);
    filter.Q.setValueAtTime(0.9, time);

    const env = this.ctx.createGain();
    env.gain.setValueAtTime(0.0001, time);
    env.gain.linearRampToValueAtTime(gain * 0.85, time + Math.min(0.11, hold * 0.35));
    env.gain.exponentialRampToValueAtTime(0.0001, time + hold);

    oscA.connect(filter);
    oscB.connect(filter);
    filter.connect(env);
    env.connect(dest);

    oscA.onended = () => disconnectSafe(oscA, oscB, filter, env);
    oscA.start(time);
    oscB.start(time);
    oscA.stop(stopTime);
    oscB.stop(stopTime);
  }

  /** Chamber percussion & boss timpani hits */
  private playChamberPercussion(
    dest: AudioNode,
    hit: Exclude<PercHit, null>,
    time: number,
    gain: number,
    tonicHz: number,
  ): void {
    if (hit === 'timpani') {
      const baseHz = Math.max(52, Math.min(95, tonicHz));
      const osc = this.ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(baseHz * 1.65, time);
      osc.frequency.exponentialRampToValueAtTime(baseHz, time + 0.09);

      const env = this.ctx.createGain();
      env.gain.setValueAtTime(0.0001, time);
      env.gain.linearRampToValueAtTime(gain * 1.25, time + 0.006);
      env.gain.exponentialRampToValueAtTime(0.0001, time + 0.28);

      osc.connect(env);
      env.connect(dest);
      osc.onended = () => disconnectSafe(osc, env);
      osc.start(time);
      osc.stop(time + 0.31);
    } else if (hit === 'brush') {
      const src = this.ctx.createBufferSource();
      src.buffer = this.whiteNoise;
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'highpass';
      filter.frequency.setValueAtTime(2600, time);
      const env = this.ctx.createGain();
      env.gain.setValueAtTime(0.0001, time);
      env.gain.linearRampToValueAtTime(gain * 0.48, time + 0.004);
      env.gain.exponentialRampToValueAtTime(0.0001, time + 0.075);

      src.connect(filter);
      filter.connect(env);
      env.connect(dest);
      src.onended = () => disconnectSafe(src, filter, env);
      src.start(time, Math.random() * 1.2, 0.09);
    } else if (hit === 'wood') {
      const osc = this.ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(520, time);
      osc.frequency.exponentialRampToValueAtTime(240, time + 0.04);
      const env = this.ctx.createGain();
      env.gain.setValueAtTime(0.0001, time);
      env.gain.linearRampToValueAtTime(gain * 0.65, time + 0.003);
      env.gain.exponentialRampToValueAtTime(0.0001, time + 0.06);
      osc.connect(env);
      env.connect(dest);
      osc.onended = () => disconnectSafe(osc, env);
      osc.start(time);
      osc.stop(time + 0.08);
    } else if (hit === 'bell') {
      const osc = this.ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(tonicHz * 8, time);
      const env = this.ctx.createGain();
      env.gain.setValueAtTime(0.0001, time);
      env.gain.linearRampToValueAtTime(gain * 0.55, time + 0.008);
      env.gain.exponentialRampToValueAtTime(0.0001, time + 0.9);
      osc.connect(env);
      env.connect(dest);
      osc.onended = () => disconnectSafe(osc, env);
      osc.start(time);
      osc.stop(time + 0.95);
    }
  }

  // --------------------------------------------------------------------------
  // Ambient Micro-Event Generators (Campfire Crackle & Cavern Drips)
  // --------------------------------------------------------------------------

  private triggerAmbientCrackle(dest: AudioNode): void {
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.whiteNoise;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(2400 + Math.random() * 3400, now);
    filter.Q.setValueAtTime(2.6, now);

    const env = this.ctx.createGain();
    const peak = 0.06 + Math.random() * 0.09;
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(peak, now + 0.002);
    env.gain.exponentialRampToValueAtTime(0.0001, now + 0.028);

    src.connect(filter);
    filter.connect(env);
    env.connect(dest);
    src.onended = () => disconnectSafe(src, filter, env);
    src.start(now, Math.random() * 1.5, 0.036);
  }

  private triggerAmbientDrip(dest: AudioNode): void {
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    const base = 780 + Math.random() * 640;
    osc.frequency.setValueAtTime(base, now);
    osc.frequency.exponentialRampToValueAtTime(base * 1.48, now + 0.075);

    const env = this.ctx.createGain();
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(0.055, now + 0.006);
    env.gain.exponentialRampToValueAtTime(0.0001, now + 0.12);

    osc.connect(env);
    env.connect(dest);
    osc.onended = () => disconnectSafe(osc, env);
    osc.start(now);
    osc.stop(now + 0.14);
  }

  // --------------------------------------------------------------------------
  // Tactile SFX Recipes (All 31 SimEvent Types, Zero-Leak Self-Cleaning)
  // --------------------------------------------------------------------------

  private sfxFootstep(
    dest: AudioNode,
    now: number,
    gain: number,
    rate: number,
    onDone: () => void,
  ): void {
    const src = this.ctx.createBufferSource();
    src.buffer = this.brownNoise;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(420 * rate, now);
    const env = this.ctx.createGain();
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(gain * 0.52, now + 0.005);
    env.gain.exponentialRampToValueAtTime(0.0001, now + 0.065);

    src.connect(filter);
    filter.connect(env);
    env.connect(dest);
    src.onended = () => {
      disconnectSafe(src, filter, env);
      onDone();
    };
    src.start(now, Math.random() * 2.0, 0.08);
  }

  private sfxJump(
    dest: AudioNode,
    now: number,
    gain: number,
    rate: number,
    onDone: () => void,
  ): void {
    const osc = this.ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(165 * rate, now);
    osc.frequency.exponentialRampToValueAtTime(380 * rate, now + 0.11);

    const env = this.ctx.createGain();
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(gain * 0.34, now + 0.01);
    env.gain.exponentialRampToValueAtTime(0.0001, now + 0.13);

    const air = this.ctx.createBufferSource();
    air.buffer = this.pinkNoise;
    const airFilter = this.ctx.createBiquadFilter();
    airFilter.type = 'bandpass';
    airFilter.frequency.setValueAtTime(750 * rate, now);
    airFilter.frequency.exponentialRampToValueAtTime(1900 * rate, now + 0.11);
    const airEnv = this.ctx.createGain();
    airEnv.gain.setValueAtTime(0.0001, now);
    airEnv.gain.linearRampToValueAtTime(gain * 0.25, now + 0.015);
    airEnv.gain.exponentialRampToValueAtTime(0.0001, now + 0.13);

    osc.connect(env);
    env.connect(dest);
    air.connect(airFilter);
    airFilter.connect(airEnv);
    airEnv.connect(dest);

    osc.onended = () => {
      disconnectSafe(osc, env, air, airFilter, airEnv);
      onDone();
    };
    osc.start(now);
    air.start(now, Math.random() * 1.5, 0.14);
    osc.stop(now + 0.15);
  }

  private sfxWallJump(
    dest: AudioNode,
    now: number,
    gain: number,
    rate: number,
    onDone: () => void,
  ): void {
    const thump = this.ctx.createOscillator();
    thump.type = 'sine';
    thump.frequency.setValueAtTime(185 * rate, now);
    thump.frequency.exponentialRampToValueAtTime(62 * rate, now + 0.09);

    const thumpEnv = this.ctx.createGain();
    thumpEnv.gain.setValueAtTime(0.0001, now);
    thumpEnv.gain.linearRampToValueAtTime(gain * 0.55, now + 0.005);
    thumpEnv.gain.exponentialRampToValueAtTime(0.0001, now + 0.12);

    const scuff = this.ctx.createBufferSource();
    scuff.buffer = this.whiteNoise;
    const scuffFilter = this.ctx.createBiquadFilter();
    scuffFilter.type = 'bandpass';
    scuffFilter.frequency.setValueAtTime(1400 * rate, now);
    const scuffEnv = this.ctx.createGain();
    scuffEnv.gain.setValueAtTime(0.0001, now);
    scuffEnv.gain.linearRampToValueAtTime(gain * 0.28, now + 0.006);
    scuffEnv.gain.exponentialRampToValueAtTime(0.0001, now + 0.11);

    thump.connect(thumpEnv);
    thumpEnv.connect(dest);
    scuff.connect(scuffFilter);
    scuffFilter.connect(scuffEnv);
    scuffEnv.connect(dest);

    thump.onended = () => {
      disconnectSafe(thump, thumpEnv, scuff, scuffFilter, scuffEnv);
      onDone();
    };
    thump.start(now);
    scuff.start(now, Math.random() * 1.2, 0.12);
    thump.stop(now + 0.14);
  }

  private sfxSlide(
    dest: AudioNode,
    now: number,
    gain: number,
    rate: number,
    onDone: () => void,
  ): void {
    const src = this.ctx.createBufferSource();
    src.buffer = this.pinkNoise;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(600 * rate, now);
    filter.frequency.exponentialRampToValueAtTime(2100 * rate, now + 0.07);
    filter.frequency.exponentialRampToValueAtTime(420 * rate, now + 0.22);
    filter.Q.setValueAtTime(1.5, now);

    const env = this.ctx.createGain();
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(gain * 0.56, now + 0.025);
    env.gain.exponentialRampToValueAtTime(0.0001, now + 0.23);

    src.connect(filter);
    filter.connect(env);
    env.connect(dest);
    src.onended = () => {
      disconnectSafe(src, filter, env);
      onDone();
    };
    src.start(now, Math.random() * 1.8, 0.25);
  }

  private sfxSlash(
    dest: AudioNode,
    now: number,
    gain: number,
    rate: number,
    onDone: () => void,
  ): void {
    // Crisp matchstick flame slash swoosh
    const src = this.ctx.createBufferSource();
    src.buffer = this.whiteNoise;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(2600 * rate, now);
    filter.frequency.exponentialRampToValueAtTime(520 * rate, now + 0.14);
    filter.Q.setValueAtTime(2.0, now);

    const env = this.ctx.createGain();
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(gain * 0.55, now + 0.012);
    env.gain.exponentialRampToValueAtTime(0.0001, now + 0.155);

    const flick = this.ctx.createOscillator();
    flick.type = 'triangle';
    flick.frequency.setValueAtTime(620 * rate, now);
    flick.frequency.exponentialRampToValueAtTime(190 * rate, now + 0.08);
    const flickEnv = this.ctx.createGain();
    flickEnv.gain.setValueAtTime(0.0001, now);
    flickEnv.gain.linearRampToValueAtTime(gain * 0.28, now + 0.006);
    flickEnv.gain.exponentialRampToValueAtTime(0.0001, now + 0.09);

    src.connect(filter);
    filter.connect(env);
    env.connect(dest);
    flick.connect(flickEnv);
    flickEnv.connect(dest);

    src.onended = () => {
      disconnectSafe(src, filter, env, flick, flickEnv);
      onDone();
    };
    src.start(now, Math.random() * 1.4, 0.17);
    flick.start(now);
    flick.stop(now + 0.11);
  }

  private sfxHit(
    dest: AudioNode,
    now: number,
    gain: number,
    rate: number,
    onDone: () => void,
  ): void {
    // Metallic hitstop crunch
    const punch = this.ctx.createOscillator();
    punch.type = 'triangle';
    punch.frequency.setValueAtTime(220 * rate, now);
    punch.frequency.exponentialRampToValueAtTime(52 * rate, now + 0.1);
    const punchEnv = this.ctx.createGain();
    punchEnv.gain.setValueAtTime(0.0001, now);
    punchEnv.gain.linearRampToValueAtTime(gain * 0.65, now + 0.004);
    punchEnv.gain.exponentialRampToValueAtTime(0.0001, now + 0.13);

    const ping = this.ctx.createOscillator();
    ping.type = 'square';
    ping.frequency.setValueAtTime(1280 * rate, now);
    ping.frequency.exponentialRampToValueAtTime(860 * rate, now + 0.075);
    const pingFilter = this.ctx.createBiquadFilter();
    pingFilter.type = 'bandpass';
    pingFilter.frequency.setValueAtTime(1600 * rate, now);
    pingFilter.Q.setValueAtTime(3.2, now);
    const pingEnv = this.ctx.createGain();
    pingEnv.gain.setValueAtTime(0.0001, now);
    pingEnv.gain.linearRampToValueAtTime(gain * 0.26, now + 0.003);
    pingEnv.gain.exponentialRampToValueAtTime(0.0001, now + 0.09);

    const crunch = this.ctx.createBufferSource();
    crunch.buffer = this.whiteNoise;
    const crunchFilter = this.ctx.createBiquadFilter();
    crunchFilter.type = 'bandpass';
    crunchFilter.frequency.setValueAtTime(1900 * rate, now);
    const crunchEnv = this.ctx.createGain();
    crunchEnv.gain.setValueAtTime(0.0001, now);
    crunchEnv.gain.linearRampToValueAtTime(gain * 0.42, now + 0.003);
    crunchEnv.gain.exponentialRampToValueAtTime(0.0001, now + 0.08);

    punch.connect(punchEnv);
    punchEnv.connect(dest);
    ping.connect(pingFilter);
    pingFilter.connect(pingEnv);
    pingEnv.connect(dest);
    crunch.connect(crunchFilter);
    crunchFilter.connect(crunchEnv);
    crunchEnv.connect(dest);

    punch.onended = () => {
      disconnectSafe(
        punch,
        punchEnv,
        ping,
        pingFilter,
        pingEnv,
        crunch,
        crunchFilter,
        crunchEnv,
      );
      onDone();
    };
    punch.start(now);
    ping.start(now);
    crunch.start(now, Math.random() * 1.4, 0.09);
    ping.stop(now + 0.11);
    punch.stop(now + 0.15);
  }

  private sfxEnemyDie(
    dest: AudioNode,
    now: number,
    gain: number,
    rate: number,
    onDone: () => void,
  ): void {
    const wisp = this.ctx.createOscillator();
    wisp.type = 'sawtooth';
    wisp.frequency.setValueAtTime(420 * rate, now);
    wisp.frequency.exponentialRampToValueAtTime(115 * rate, now + 0.25);

    const wispFilter = this.ctx.createBiquadFilter();
    wispFilter.type = 'lowpass';
    wispFilter.frequency.setValueAtTime(1400 * rate, now);
    wispFilter.frequency.exponentialRampToValueAtTime(240 * rate, now + 0.25);

    const wispEnv = this.ctx.createGain();
    wispEnv.gain.setValueAtTime(0.0001, now);
    wispEnv.gain.linearRampToValueAtTime(gain * 0.42, now + 0.01);
    wispEnv.gain.exponentialRampToValueAtTime(0.0001, now + 0.27);

    const poof = this.ctx.createBufferSource();
    poof.buffer = this.pinkNoise;
    const poofFilter = this.ctx.createBiquadFilter();
    poofFilter.type = 'bandpass';
    poofFilter.frequency.setValueAtTime(1100 * rate, now);
    poofFilter.frequency.exponentialRampToValueAtTime(320 * rate, now + 0.22);
    const poofEnv = this.ctx.createGain();
    poofEnv.gain.setValueAtTime(0.0001, now);
    poofEnv.gain.linearRampToValueAtTime(gain * 0.45, now + 0.012);
    poofEnv.gain.exponentialRampToValueAtTime(0.0001, now + 0.24);

    wisp.connect(wispFilter);
    wispFilter.connect(wispEnv);
    wispEnv.connect(dest);
    poof.connect(poofFilter);
    poofFilter.connect(poofEnv);
    poofEnv.connect(dest);

    wisp.onended = () => {
      disconnectSafe(wisp, wispFilter, wispEnv, poof, poofFilter, poofEnv);
      onDone();
    };
    wisp.start(now);
    poof.start(now, Math.random() * 1.5, 0.26);
    wisp.stop(now + 0.3);
  }

  private sfxBossPhase(
    dest: AudioNode,
    now: number,
    gain: number,
    rate: number,
    phaseValue: number | undefined,
    onDone: () => void,
  ): void {
    const pitchLift = phaseValue && phaseValue >= 3 ? 1.12 : 1.0;
    const roarA = this.ctx.createOscillator();
    roarA.type = 'sawtooth';
    roarA.frequency.setValueAtTime(145 * rate * pitchLift, now);
    roarA.frequency.exponentialRampToValueAtTime(76 * rate, now + 0.65);

    const roarB = this.ctx.createOscillator();
    roarB.type = 'sawtooth';
    roarB.frequency.setValueAtTime(152 * rate * pitchLift, now);
    roarB.frequency.exponentialRampToValueAtTime(82 * rate, now + 0.65);

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(380, now);
    filter.frequency.exponentialRampToValueAtTime(1250, now + 0.18);
    filter.frequency.exponentialRampToValueAtTime(240, now + 0.72);
    filter.Q.setValueAtTime(2.6, now);

    const env = this.ctx.createGain();
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(gain * 0.6, now + 0.06);
    env.gain.exponentialRampToValueAtTime(0.0001, now + 0.76);

    // Dissonant warning chime
    const sting = this.ctx.createOscillator();
    sting.type = 'triangle';
    sting.frequency.setValueAtTime(622.25 * pitchLift, now); // Eb5
    const stingEnv = this.ctx.createGain();
    stingEnv.gain.setValueAtTime(0.0001, now);
    stingEnv.gain.linearRampToValueAtTime(gain * 0.26, now + 0.015);
    stingEnv.gain.exponentialRampToValueAtTime(0.0001, now + 0.55);

    roarA.connect(filter);
    roarB.connect(filter);
    filter.connect(env);
    env.connect(dest);
    sting.connect(stingEnv);
    stingEnv.connect(dest);

    roarA.onended = () => {
      disconnectSafe(roarA, roarB, filter, env, sting, stingEnv);
      onDone();
    };
    roarA.start(now);
    roarB.start(now);
    sting.start(now);
    sting.stop(now + 0.58);
    roarB.stop(now + 0.78);
    roarA.stop(now + 0.8);
  }

  private sfxBossDefeat(
    dest: AudioNode,
    now: number,
    gain: number,
    onDone: () => void,
  ): void {
    // Sub collapse rumble + triumphant Picardy celesta chord resolution
    const rumble = this.ctx.createOscillator();
    rumble.type = 'sine';
    rumble.frequency.setValueAtTime(110, now);
    rumble.frequency.exponentialRampToValueAtTime(34, now + 0.85);
    const rumbleEnv = this.ctx.createGain();
    rumbleEnv.gain.setValueAtTime(0.0001, now);
    rumbleEnv.gain.linearRampToValueAtTime(gain * 0.65, now + 0.02);
    rumbleEnv.gain.exponentialRampToValueAtTime(0.0001, now + 0.95);
    rumble.connect(rumbleEnv);
    rumbleEnv.connect(dest);
    rumble.onended = () => disconnectSafe(rumble, rumbleEnv);
    rumble.start(now);
    rumble.stop(now + 1.0);

    // Shimmering cathedral chord: D4 -> A4 -> D5 -> F#5 -> A5
    const notes = [293.66, 440.0, 587.33, 739.99, 880.0];
    notes.forEach((hz, idx) => {
      const start = now + 0.08 + idx * 0.075;
      const osc = this.ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(hz, start);
      const env = this.ctx.createGain();
      env.gain.setValueAtTime(0.0001, start);
      env.gain.linearRampToValueAtTime(gain * 0.24, start + 0.012);
      env.gain.exponentialRampToValueAtTime(0.0001, start + 0.98);
      osc.connect(env);
      env.connect(dest);
      osc.onended = () => {
        disconnectSafe(osc, env);
        if (idx === notes.length - 1) onDone();
      };
      osc.start(start);
      osc.stop(start + 1.02);
    });
  }

  private sfxSlingshotFire(
    dest: AudioNode,
    now: number,
    gain: number,
    rate: number,
    onDone: () => void,
  ): void {
    // Taut elastic twang + zip
    const twang = this.ctx.createOscillator();
    twang.type = 'sawtooth';
    twang.frequency.setValueAtTime(210 * rate, now);
    twang.frequency.exponentialRampToValueAtTime(480 * rate, now + 0.055);
    twang.frequency.exponentialRampToValueAtTime(260 * rate, now + 0.18);

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(920 * rate, now);
    filter.Q.setValueAtTime(2.5, now);

    const env = this.ctx.createGain();
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(gain * 0.5, now + 0.006);
    env.gain.exponentialRampToValueAtTime(0.0001, now + 0.2);

    twang.connect(filter);
    filter.connect(env);
    env.connect(dest);
    twang.onended = () => {
      disconnectSafe(twang, filter, env);
      onDone();
    };
    twang.start(now);
    twang.stop(now + 0.21);
  }

  private sfxSlingshotStick(
    dest: AudioNode,
    now: number,
    gain: number,
    rate: number,
    onDone: () => void,
  ): void {
    // Woody stick thud + flint spark click
    const thud = this.ctx.createOscillator();
    thud.type = 'triangle';
    thud.frequency.setValueAtTime(270 * rate, now);
    thud.frequency.exponentialRampToValueAtTime(84 * rate, now + 0.075);

    const thudEnv = this.ctx.createGain();
    thudEnv.gain.setValueAtTime(0.0001, now);
    thudEnv.gain.linearRampToValueAtTime(gain * 0.58, now + 0.004);
    thudEnv.gain.exponentialRampToValueAtTime(0.0001, now + 0.1);

    const spark = this.ctx.createOscillator();
    spark.type = 'sine';
    spark.frequency.setValueAtTime(2600 * rate, now);
    const sparkEnv = this.ctx.createGain();
    sparkEnv.gain.setValueAtTime(0.0001, now);
    sparkEnv.gain.linearRampToValueAtTime(gain * 0.18, now + 0.002);
    sparkEnv.gain.exponentialRampToValueAtTime(0.0001, now + 0.045);

    thud.connect(thudEnv);
    thudEnv.connect(dest);
    spark.connect(sparkEnv);
    sparkEnv.connect(dest);

    thud.onended = () => {
      disconnectSafe(thud, thudEnv, spark, sparkEnv);
      onDone();
    };
    thud.start(now);
    spark.start(now);
    spark.stop(now + 0.06);
    thud.stop(now + 0.12);
  }

  private sfxSlingshotSpring(
    dest: AudioNode,
    now: number,
    gain: number,
    rate: number,
    onDone: () => void,
  ): void {
    // Elastic springboard boing!
    const boing = this.ctx.createOscillator();
    boing.type = 'triangle';
    boing.frequency.setValueAtTime(190 * rate, now);
    boing.frequency.exponentialRampToValueAtTime(520 * rate, now + 0.075);
    boing.frequency.exponentialRampToValueAtTime(340 * rate, now + 0.13);
    boing.frequency.exponentialRampToValueAtTime(640 * rate, now + 0.21);

    const env = this.ctx.createGain();
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(gain * 0.52, now + 0.008);
    env.gain.exponentialRampToValueAtTime(0.0001, now + 0.24);

    boing.connect(env);
    env.connect(dest);
    boing.onended = () => {
      disconnectSafe(boing, env);
      onDone();
    };
    boing.start(now);
    boing.stop(now + 0.25);
  }

  private sfxVesselThrow(
    dest: AudioNode,
    now: number,
    gain: number,
    rate: number,
    onDone: () => void,
  ): void {
    // Glass clink + lob whoosh
    const whoosh = this.ctx.createBufferSource();
    whoosh.buffer = this.pinkNoise;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(520 * rate, now);
    filter.frequency.exponentialRampToValueAtTime(1400 * rate, now + 0.15);
    const env = this.ctx.createGain();
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(gain * 0.44, now + 0.02);
    env.gain.exponentialRampToValueAtTime(0.0001, now + 0.19);

    const clink = this.ctx.createOscillator();
    clink.type = 'sine';
    clink.frequency.setValueAtTime(2200 * rate, now);
    const clinkEnv = this.ctx.createGain();
    clinkEnv.gain.setValueAtTime(0.0001, now);
    clinkEnv.gain.linearRampToValueAtTime(gain * 0.22, now + 0.003);
    clinkEnv.gain.exponentialRampToValueAtTime(0.0001, now + 0.075);

    whoosh.connect(filter);
    filter.connect(env);
    env.connect(dest);
    clink.connect(clinkEnv);
    clinkEnv.connect(dest);

    whoosh.onended = () => {
      disconnectSafe(whoosh, filter, env, clink, clinkEnv);
      onDone();
    };
    whoosh.start(now, Math.random() * 1.4, 0.21);
    clink.start(now);
    clink.stop(now + 0.09);
  }

  private sfxVesselBat(
    dest: AudioNode,
    now: number,
    gain: number,
    rate: number,
    onDone: () => void,
  ): void {
    // Crisp midair baseball-bat CRACK + bottle ring + fiery boost
    const crack = this.ctx.createOscillator();
    crack.type = 'triangle';
    crack.frequency.setValueAtTime(420 * rate, now);
    crack.frequency.exponentialRampToValueAtTime(125 * rate, now + 0.08);
    const crackEnv = this.ctx.createGain();
    crackEnv.gain.setValueAtTime(0.0001, now);
    crackEnv.gain.linearRampToValueAtTime(gain * 0.72, now + 0.003);
    crackEnv.gain.exponentialRampToValueAtTime(0.0001, now + 0.12);

    const glass = this.ctx.createOscillator();
    glass.type = 'sine';
    glass.frequency.setValueAtTime(2550 * rate, now);
    const glassEnv = this.ctx.createGain();
    glassEnv.gain.setValueAtTime(0.0001, now);
    glassEnv.gain.linearRampToValueAtTime(gain * 0.34, now + 0.003);
    glassEnv.gain.exponentialRampToValueAtTime(0.0001, now + 0.16);

    const flare = this.ctx.createBufferSource();
    flare.buffer = this.whiteNoise;
    const flareFilter = this.ctx.createBiquadFilter();
    flareFilter.type = 'bandpass';
    flareFilter.frequency.setValueAtTime(1600 * rate, now);
    flareFilter.frequency.exponentialRampToValueAtTime(600 * rate, now + 0.19);
    const flareEnv = this.ctx.createGain();
    flareEnv.gain.setValueAtTime(0.0001, now);
    flareEnv.gain.linearRampToValueAtTime(gain * 0.4, now + 0.008);
    flareEnv.gain.exponentialRampToValueAtTime(0.0001, now + 0.21);

    crack.connect(crackEnv);
    crackEnv.connect(dest);
    glass.connect(glassEnv);
    glassEnv.connect(dest);
    flare.connect(flareFilter);
    flareFilter.connect(flareEnv);
    flareEnv.connect(dest);

    flare.onended = () => {
      disconnectSafe(
        crack,
        crackEnv,
        glass,
        glassEnv,
        flare,
        flareFilter,
        flareEnv,
      );
      onDone();
    };
    crack.start(now);
    glass.start(now);
    flare.start(now, Math.random() * 1.2, 0.22);
    crack.stop(now + 0.14);
    glass.stop(now + 0.18);
  }

  private sfxVesselExplode(
    dest: AudioNode,
    now: number,
    gain: number,
    rate: number,
    onDone: () => void,
  ): void {
    // 1. Staggered glass shard shatter pings
    const shardFreqs = [2780, 3420, 4180, 5260, 3890];
    for (let i = 0; i < shardFreqs.length; i++) {
      const start = now + i * 0.014;
      const shard = this.ctx.createOscillator();
      shard.type = 'sine';
      shard.frequency.setValueAtTime(shardFreqs[i] * rate, start);
      const sEnv = this.ctx.createGain();
      sEnv.gain.setValueAtTime(0.0001, start);
      sEnv.gain.linearRampToValueAtTime(gain * 0.18, start + 0.002);
      sEnv.gain.exponentialRampToValueAtTime(0.0001, start + 0.085);
      shard.connect(sEnv);
      sEnv.connect(dest);
      shard.onended = () => disconnectSafe(shard, sEnv);
      shard.start(start);
      shard.stop(start + 0.095);
    }

    // 2. Deep rolling flame boom
    const boom = this.ctx.createOscillator();
    boom.type = 'sine';
    boom.frequency.setValueAtTime(125 * rate, now);
    boom.frequency.exponentialRampToValueAtTime(34, now + 0.34);
    const boomEnv = this.ctx.createGain();
    boomEnv.gain.setValueAtTime(0.0001, now);
    boomEnv.gain.linearRampToValueAtTime(gain * 0.72, now + 0.008);
    boomEnv.gain.exponentialRampToValueAtTime(0.0001, now + 0.42);

    const fire = this.ctx.createBufferSource();
    fire.buffer = this.brownNoise;
    const fireFilter = this.ctx.createBiquadFilter();
    fireFilter.type = 'bandpass';
    fireFilter.frequency.setValueAtTime(900 * rate, now);
    fireFilter.frequency.exponentialRampToValueAtTime(220, now + 0.46);
    fireFilter.Q.setValueAtTime(0.8, now);
    const fireEnv = this.ctx.createGain();
    fireEnv.gain.setValueAtTime(0.0001, now);
    fireEnv.gain.linearRampToValueAtTime(gain * 0.68, now + 0.02);
    fireEnv.gain.exponentialRampToValueAtTime(0.0001, now + 0.5);

    boom.connect(boomEnv);
    boomEnv.connect(dest);
    fire.connect(fireFilter);
    fireFilter.connect(fireEnv);
    fireEnv.connect(dest);

    fire.onended = () => {
      disconnectSafe(boom, boomEnv, fire, fireFilter, fireEnv);
      onDone();
    };
    boom.start(now);
    boom.stop(now + 0.45);
    fire.start(now, Math.random() * 2.0, 0.52);
  }

  private sfxHealStart(
    dest: AudioNode,
    now: number,
    gain: number,
    rate: number,
    onDone: () => void,
  ): void {
    // Matchstick strike flint scratch + rising warm ignite whoosh
    const flint = this.ctx.createBufferSource();
    flint.buffer = this.whiteNoise;
    const flintFilter = this.ctx.createBiquadFilter();
    flintFilter.type = 'bandpass';
    flintFilter.frequency.setValueAtTime(1800 * rate, now);
    flintFilter.frequency.exponentialRampToValueAtTime(3800 * rate, now + 0.09);
    const flintEnv = this.ctx.createGain();
    flintEnv.gain.setValueAtTime(0.0001, now);
    flintEnv.gain.linearRampToValueAtTime(gain * 0.36, now + 0.015);
    flintEnv.gain.exponentialRampToValueAtTime(0.0001, now + 0.16);

    const glow = this.ctx.createOscillator();
    glow.type = 'sine';
    glow.frequency.setValueAtTime(440 * rate, now + 0.03);
    glow.frequency.exponentialRampToValueAtTime(587.33 * rate, now + 0.24);
    const glowEnv = this.ctx.createGain();
    glowEnv.gain.setValueAtTime(0.0001, now + 0.03);
    glowEnv.gain.linearRampToValueAtTime(gain * 0.2, now + 0.08);
    glowEnv.gain.exponentialRampToValueAtTime(0.0001, now + 0.26);

    flint.connect(flintFilter);
    flintFilter.connect(flintEnv);
    flintEnv.connect(dest);
    glow.connect(glowEnv);
    glowEnv.connect(dest);

    glow.onended = () => {
      disconnectSafe(flint, flintFilter, flintEnv, glow, glowEnv);
      onDone();
    };
    flint.start(now, Math.random() * 1.2, 0.18);
    glow.start(now + 0.03);
    glow.stop(now + 0.28);
  }

  private sfxHealSuccess(
    dest: AudioNode,
    now: number,
    gain: number,
    onDone: () => void,
  ): void {
    // Oil Vial Active-Reload radiant relight flare + golden two-note chime
    const flare = this.ctx.createBufferSource();
    flare.buffer = this.pinkNoise;
    const flareFilter = this.ctx.createBiquadFilter();
    flareFilter.type = 'bandpass';
    flareFilter.frequency.setValueAtTime(500, now);
    flareFilter.frequency.exponentialRampToValueAtTime(2400, now + 0.14);
    flareFilter.frequency.exponentialRampToValueAtTime(700, now + 0.42);
    const flareEnv = this.ctx.createGain();
    flareEnv.gain.setValueAtTime(0.0001, now);
    flareEnv.gain.linearRampToValueAtTime(gain * 0.42, now + 0.03);
    flareEnv.gain.exponentialRampToValueAtTime(0.0001, now + 0.44);
    flare.connect(flareFilter);
    flareFilter.connect(flareEnv);
    flareEnv.connect(dest);
    flare.onended = () => disconnectSafe(flare, flareFilter, flareEnv);
    flare.start(now, Math.random() * 1.5, 0.46);

    // Chime fifth (A5 -> E6)
    const chimeNotes = [880.0, 1318.51];
    chimeNotes.forEach((hz, idx) => {
      const t = now + idx * 0.085;
      const osc = this.ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(hz, t);
      const over = this.ctx.createOscillator();
      over.type = 'triangle';
      over.frequency.setValueAtTime(hz * 2, t);
      const overGain = this.ctx.createGain();
      overGain.gain.setValueAtTime(0.18, t);

      const env = this.ctx.createGain();
      env.gain.setValueAtTime(0.0001, t);
      env.gain.linearRampToValueAtTime(gain * 0.34, t + 0.008);
      env.gain.exponentialRampToValueAtTime(0.0001, t + 0.46);

      osc.connect(env);
      over.connect(overGain);
      overGain.connect(env);
      env.connect(dest);
      osc.onended = () => {
        disconnectSafe(osc, over, overGain, env);
        if (idx === chimeNotes.length - 1) onDone();
      };
      osc.start(t);
      over.start(t);
      osc.stop(t + 0.5);
      over.stop(t + 0.5);
    });
  }

  private sfxHealFail(
    dest: AudioNode,
    now: number,
    gain: number,
    rate: number,
    onDone: () => void,
  ): void {
    // Damp match fizzle
    const hiss = this.ctx.createBufferSource();
    hiss.buffer = this.whiteNoise;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(1500 * rate, now);
    filter.frequency.exponentialRampToValueAtTime(380 * rate, now + 0.18);
    const env = this.ctx.createGain();
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(gain * 0.32, now + 0.01);
    env.gain.exponentialRampToValueAtTime(0.0001, now + 0.2);

    const dud = this.ctx.createOscillator();
    dud.type = 'triangle';
    dud.frequency.setValueAtTime(310 * rate, now);
    dud.frequency.exponentialRampToValueAtTime(185 * rate, now + 0.14);
    const dudEnv = this.ctx.createGain();
    dudEnv.gain.setValueAtTime(0.0001, now);
    dudEnv.gain.linearRampToValueAtTime(gain * 0.24, now + 0.008);
    dudEnv.gain.exponentialRampToValueAtTime(0.0001, now + 0.16);

    hiss.connect(filter);
    filter.connect(env);
    env.connect(dest);
    dud.connect(dudEnv);
    dudEnv.connect(dest);

    hiss.onended = () => {
      disconnectSafe(hiss, filter, env, dud, dudEnv);
      onDone();
    };
    hiss.start(now, Math.random() * 1.2, 0.21);
    dud.start(now);
    dud.stop(now + 0.18);
  }

  private sfxSlamImpact(
    dest: AudioNode,
    now: number,
    gain: number,
    rate: number,
    onDone: () => void,
  ): void {
    const sub = this.ctx.createOscillator();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(135 * rate, now);
    sub.frequency.exponentialRampToValueAtTime(30, now + 0.34);
    const subEnv = this.ctx.createGain();
    subEnv.gain.setValueAtTime(0.0001, now);
    subEnv.gain.linearRampToValueAtTime(gain * 0.78, now + 0.006);
    subEnv.gain.exponentialRampToValueAtTime(0.0001, now + 0.4);

    const crack = this.ctx.createBufferSource();
    crack.buffer = this.brownNoise;
    const crackFilter = this.ctx.createBiquadFilter();
    crackFilter.type = 'lowpass';
    crackFilter.frequency.setValueAtTime(1400 * rate, now);
    crackFilter.frequency.exponentialRampToValueAtTime(180, now + 0.36);
    const crackEnv = this.ctx.createGain();
    crackEnv.gain.setValueAtTime(0.0001, now);
    crackEnv.gain.linearRampToValueAtTime(gain * 0.65, now + 0.005);
    crackEnv.gain.exponentialRampToValueAtTime(0.0001, now + 0.38);

    sub.connect(subEnv);
    subEnv.connect(dest);
    crack.connect(crackFilter);
    crackFilter.connect(crackEnv);
    crackEnv.connect(dest);

    sub.onended = () => {
      disconnectSafe(sub, subEnv, crack, crackFilter, crackEnv);
      onDone();
    };
    sub.start(now);
    crack.start(now, Math.random() * 2.0, 0.4);
    sub.stop(now + 0.43);
  }

  private sfxSoarStart(
    dest: AudioNode,
    now: number,
    gain: number,
    rate: number,
    onDone: () => void,
  ): void {
    const wind = this.ctx.createBufferSource();
    wind.buffer = this.pinkNoise;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(320 * rate, now);
    filter.frequency.exponentialRampToValueAtTime(1950 * rate, now + 0.34);
    filter.Q.setValueAtTime(1.8, now);
    const env = this.ctx.createGain();
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(gain * 0.52, now + 0.05);
    env.gain.exponentialRampToValueAtTime(0.0001, now + 0.38);

    const tone = this.ctx.createOscillator();
    tone.type = 'sine';
    tone.frequency.setValueAtTime(293.66 * rate, now);
    tone.frequency.exponentialRampToValueAtTime(587.33 * rate, now + 0.3);
    const toneEnv = this.ctx.createGain();
    toneEnv.gain.setValueAtTime(0.0001, now);
    toneEnv.gain.linearRampToValueAtTime(gain * 0.22, now + 0.04);
    toneEnv.gain.exponentialRampToValueAtTime(0.0001, now + 0.34);

    wind.connect(filter);
    filter.connect(env);
    env.connect(dest);
    tone.connect(toneEnv);
    toneEnv.connect(dest);

    wind.onended = () => {
      disconnectSafe(wind, filter, env, tone, toneEnv);
      onDone();
    };
    wind.start(now, Math.random() * 1.5, 0.4);
    tone.start(now);
    tone.stop(now + 0.36);
  }

  private sfxPickup(
    dest: AudioNode,
    now: number,
    gain: number,
    rate: number,
    tag: string | undefined,
    onDone: () => void,
  ): void {
    const lowerTag = (tag ?? '').toLowerCase();
    const isMajor =
      lowerTag.includes('feather') ||
      lowerTag.includes('ability') ||
      lowerTag.includes('spirit') ||
      lowerTag.includes('family') ||
      lowerTag.includes('rescue');

    const notes = isMajor
      ? [587.33, 739.99, 880.0, 1174.66, 1479.98]
      : [659.25, 880.0, 1318.51];

    notes.forEach((hz, idx) => {
      const start = now + idx * (isMajor ? 0.065 : 0.05);
      const osc = this.ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(hz * (isMajor ? 1.0 : rate), start);

      const env = this.ctx.createGain();
      env.gain.setValueAtTime(0.0001, start);
      env.gain.linearRampToValueAtTime(gain * 0.28, start + 0.006);
      env.gain.exponentialRampToValueAtTime(0.0001, start + (isMajor ? 0.48 : 0.28));

      osc.connect(env);
      env.connect(dest);
      osc.onended = () => {
        disconnectSafe(osc, env);
        if (idx === notes.length - 1) onDone();
      };
      osc.start(start);
      osc.stop(start + (isMajor ? 0.52 : 0.31));
    });
  }

  private sfxSaveTentRest(
    dest: AudioNode,
    now: number,
    gain: number,
    onDone: () => void,
  ): void {
    // Warm sanctuary open-fifth + ninth chord (D4-A4-E5-F#5) + soft hearth swell
    const chord = [293.66, 440.0, 659.25, 739.99];
    chord.forEach((hz, idx) => {
      const start = now + idx * 0.065;
      const osc = this.ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(hz, start);
      const tri = this.ctx.createOscillator();
      tri.type = 'triangle';
      tri.frequency.setValueAtTime(hz * 0.5, start);
      const triGain = this.ctx.createGain();
      triGain.gain.setValueAtTime(0.18, start);

      const env = this.ctx.createGain();
      env.gain.setValueAtTime(0.0001, start);
      env.gain.linearRampToValueAtTime(gain * 0.24, start + 0.045);
      env.gain.exponentialRampToValueAtTime(0.0001, start + 0.9);

      osc.connect(env);
      tri.connect(triGain);
      triGain.connect(env);
      env.connect(dest);

      osc.onended = () => {
        disconnectSafe(osc, tri, triGain, env);
        if (idx === chord.length - 1) onDone();
      };
      osc.start(start);
      tri.start(start);
      osc.stop(start + 0.95);
      tri.stop(start + 0.95);
    });
  }

  private sfxDoorTransition(
    dest: AudioNode,
    now: number,
    gain: number,
    rate: number,
    onDone: () => void,
  ): void {
    const src = this.ctx.createBufferSource();
    src.buffer = this.pinkNoise;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(760 * rate, now);
    filter.frequency.exponentialRampToValueAtTime(190 * rate, now + 0.24);
    const env = this.ctx.createGain();
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(gain * 0.4, now + 0.04);
    env.gain.exponentialRampToValueAtTime(0.0001, now + 0.25);

    src.connect(filter);
    filter.connect(env);
    env.connect(dest);
    src.onended = () => {
      disconnectSafe(src, filter, env);
      onDone();
    };
    src.start(now, Math.random() * 1.4, 0.27);
  }

  private sfxPlayerHurt(
    dest: AudioNode,
    now: number,
    gain: number,
    rate: number,
    onDone: () => void,
  ): void {
    const sting = this.ctx.createOscillator();
    sting.type = 'sawtooth';
    sting.frequency.setValueAtTime(340 * rate, now);
    sting.frequency.exponentialRampToValueAtTime(110 * rate, now + 0.19);
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(1200 * rate, now);
    const env = this.ctx.createGain();
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(gain * 0.52, now + 0.006);
    env.gain.exponentialRampToValueAtTime(0.0001, now + 0.22);

    const impact = this.ctx.createOscillator();
    impact.type = 'sine';
    impact.frequency.setValueAtTime(150 * rate, now);
    impact.frequency.exponentialRampToValueAtTime(48 * rate, now + 0.12);
    const impEnv = this.ctx.createGain();
    impEnv.gain.setValueAtTime(0.0001, now);
    impEnv.gain.linearRampToValueAtTime(gain * 0.58, now + 0.004);
    impEnv.gain.exponentialRampToValueAtTime(0.0001, now + 0.14);

    sting.connect(filter);
    filter.connect(env);
    env.connect(dest);
    impact.connect(impEnv);
    impEnv.connect(dest);

    sting.onended = () => {
      disconnectSafe(sting, filter, env, impact, impEnv);
      onDone();
    };
    sting.start(now);
    impact.start(now);
    impact.stop(now + 0.16);
    sting.stop(now + 0.24);
  }

  private sfxPlayerDie(
    dest: AudioNode,
    now: number,
    gain: number,
    onDone: () => void,
  ): void {
    // Flame extinguished: hollow wind snuff + descending mournful celesta
    const snuff = this.ctx.createBufferSource();
    snuff.buffer = this.pinkNoise;
    const snuffFilter = this.ctx.createBiquadFilter();
    snuffFilter.type = 'bandpass';
    snuffFilter.frequency.setValueAtTime(1400, now);
    snuffFilter.frequency.exponentialRampToValueAtTime(180, now + 0.55);
    const snuffEnv = this.ctx.createGain();
    snuffEnv.gain.setValueAtTime(0.0001, now);
    snuffEnv.gain.linearRampToValueAtTime(gain * 0.45, now + 0.02);
    snuffEnv.gain.exponentialRampToValueAtTime(0.0001, now + 0.6);
    snuff.connect(snuffFilter);
    snuffFilter.connect(snuffEnv);
    snuffEnv.connect(dest);
    snuff.onended = () => disconnectSafe(snuff, snuffFilter, snuffEnv);
    snuff.start(now, Math.random() * 1.4, 0.62);

    const notes = [440.0, 349.23, 311.13, 220.0];
    notes.forEach((hz, idx) => {
      const t = now + idx * 0.14;
      const osc = this.ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(hz, t);
      const env = this.ctx.createGain();
      env.gain.setValueAtTime(0.0001, t);
      env.gain.linearRampToValueAtTime(gain * 0.28, t + 0.01);
      env.gain.exponentialRampToValueAtTime(0.0001, t + 0.42);
      osc.connect(env);
      env.connect(dest);
      osc.onended = () => {
        disconnectSafe(osc, env);
        if (idx === notes.length - 1) onDone();
      };
      osc.start(t);
      osc.stop(t + 0.45);
    });
  }

  private sfxTrinketProc(
    dest: AudioNode,
    now: number,
    gain: number,
    rate: number,
    onDone: () => void,
  ): void {
    const oscA = this.ctx.createOscillator();
    oscA.type = 'sine';
    oscA.frequency.setValueAtTime(1567.98 * rate, now); // G6
    const oscB = this.ctx.createOscillator();
    oscB.type = 'sine';
    oscB.frequency.setValueAtTime(2349.32 * rate, now + 0.03); // D7

    const envA = this.ctx.createGain();
    envA.gain.setValueAtTime(0.0001, now);
    envA.gain.linearRampToValueAtTime(gain * 0.24, now + 0.004);
    envA.gain.exponentialRampToValueAtTime(0.0001, now + 0.18);

    const envB = this.ctx.createGain();
    envB.gain.setValueAtTime(0.0001, now + 0.03);
    envB.gain.linearRampToValueAtTime(gain * 0.2, now + 0.036);
    envB.gain.exponentialRampToValueAtTime(0.0001, now + 0.22);

    oscA.connect(envA);
    envA.connect(dest);
    oscB.connect(envB);
    envB.connect(dest);

    oscB.onended = () => {
      disconnectSafe(oscA, envA, oscB, envB);
      onDone();
    };
    oscA.start(now);
    oscB.start(now + 0.03);
    oscA.stop(now + 0.2);
    oscB.stop(now + 0.24);
  }

  private sfxSwitchFlip(
    dest: AudioNode,
    now: number,
    gain: number,
    rate: number,
    onDone: () => void,
  ): void {
    // Two-stage iron lever clack
    const clackA = this.ctx.createOscillator();
    clackA.type = 'square';
    clackA.frequency.setValueAtTime(480 * rate, now);
    clackA.frequency.exponentialRampToValueAtTime(180 * rate, now + 0.035);
    const envA = this.ctx.createGain();
    envA.gain.setValueAtTime(0.0001, now);
    envA.gain.linearRampToValueAtTime(gain * 0.34, now + 0.003);
    envA.gain.exponentialRampToValueAtTime(0.0001, now + 0.05);

    const clackB = this.ctx.createOscillator();
    clackB.type = 'triangle';
    clackB.frequency.setValueAtTime(760 * rate, now + 0.055);
    clackB.frequency.exponentialRampToValueAtTime(320 * rate, now + 0.12);
    const envB = this.ctx.createGain();
    envB.gain.setValueAtTime(0.0001, now + 0.055);
    envB.gain.linearRampToValueAtTime(gain * 0.38, now + 0.06);
    envB.gain.exponentialRampToValueAtTime(0.0001, now + 0.14);

    clackA.connect(envA);
    envA.connect(dest);
    clackB.connect(envB);
    envB.connect(dest);

    clackB.onended = () => {
      disconnectSafe(clackA, envA, clackB, envB);
      onDone();
    };
    clackA.start(now);
    clackB.start(now + 0.055);
    clackA.stop(now + 0.06);
    clackB.stop(now + 0.16);
  }

  private sfxTorpedoFire(
    dest: AudioNode,
    now: number,
    gain: number,
    rate: number,
    onDone: () => void,
  ): void {
    const launch = this.ctx.createOscillator();
    launch.type = 'sine';
    launch.frequency.setValueAtTime(220 * rate, now);
    launch.frequency.exponentialRampToValueAtTime(64 * rate, now + 0.14);
    const launchEnv = this.ctx.createGain();
    launchEnv.gain.setValueAtTime(0.0001, now);
    launchEnv.gain.linearRampToValueAtTime(gain * 0.62, now + 0.005);
    launchEnv.gain.exponentialRampToValueAtTime(0.0001, now + 0.18);

    const trail = this.ctx.createBufferSource();
    trail.buffer = this.pinkNoise;
    const trailFilter = this.ctx.createBiquadFilter();
    trailFilter.type = 'bandpass';
    trailFilter.frequency.setValueAtTime(1100 * rate, now);
    trailFilter.frequency.exponentialRampToValueAtTime(380 * rate, now + 0.3);
    const trailEnv = this.ctx.createGain();
    trailEnv.gain.setValueAtTime(0.0001, now);
    trailEnv.gain.linearRampToValueAtTime(gain * 0.44, now + 0.015);
    trailEnv.gain.exponentialRampToValueAtTime(0.0001, now + 0.31);

    launch.connect(launchEnv);
    launchEnv.connect(dest);
    trail.connect(trailFilter);
    trailFilter.connect(trailEnv);
    trailEnv.connect(dest);

    trail.onended = () => {
      disconnectSafe(launch, launchEnv, trail, trailFilter, trailEnv);
      onDone();
    };
    launch.start(now);
    launch.stop(now + 0.2);
    trail.start(now, Math.random() * 1.4, 0.33);
  }

  private sfxWaterSplash(
    dest: AudioNode,
    now: number,
    gain: number,
    rate: number,
    onDone: () => void,
  ): void {
    const splash = this.ctx.createBufferSource();
    splash.buffer = this.whiteNoise;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(1150 * rate, now);
    filter.frequency.exponentialRampToValueAtTime(360 * rate, now + 0.24);
    filter.Q.setValueAtTime(1.0, now);
    const env = this.ctx.createGain();
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(gain * 0.48, now + 0.015);
    env.gain.exponentialRampToValueAtTime(0.0001, now + 0.26);

    splash.connect(filter);
    filter.connect(env);
    env.connect(dest);
    splash.onended = () => {
      disconnectSafe(splash, filter, env);
      onDone();
    };
    splash.start(now, Math.random() * 1.2, 0.28);

    // Subtle rising water bubbles
    for (let i = 0; i < 3; i++) {
      const t = now + 0.025 + i * 0.055;
      const b = this.ctx.createOscillator();
      b.type = 'sine';
      const f = (300 + i * 110) * rate;
      b.frequency.setValueAtTime(f, t);
      b.frequency.exponentialRampToValueAtTime(f * 1.7, t + 0.045);
      const bEnv = this.ctx.createGain();
      bEnv.gain.setValueAtTime(0.0001, t);
      bEnv.gain.linearRampToValueAtTime(gain * 0.14, t + 0.006);
      bEnv.gain.exponentialRampToValueAtTime(0.0001, t + 0.055);
      b.connect(bEnv);
      bEnv.connect(dest);
      b.onended = () => disconnectSafe(b, bEnv);
      b.start(t);
      b.stop(t + 0.065);
    }
  }

  private sfxCompassChime(
    dest: AudioNode,
    now: number,
    gain: number,
    onDone: () => void,
  ): void {
    // Clear resonant Brass Compass bell chime (inharmonic bell partials 1.0, 2.0, 2.756)
    const base = 880.0; // A5
    const partials: Array<{ mult: number; amp: number; decay: number }> = [
      { mult: 1.0, amp: 0.34, decay: 0.85 },
      { mult: 2.0, amp: 0.18, decay: 0.55 },
      { mult: 2.756, amp: 0.1, decay: 0.32 },
    ];

    partials.forEach((p, idx) => {
      const osc = this.ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(base * p.mult, now);
      const env = this.ctx.createGain();
      env.gain.setValueAtTime(0.0001, now);
      env.gain.linearRampToValueAtTime(gain * p.amp, now + 0.005);
      env.gain.exponentialRampToValueAtTime(0.0001, now + p.decay);
      osc.connect(env);
      env.connect(dest);
      osc.onended = () => {
        disconnectSafe(osc, env);
        if (idx === 0) onDone();
      };
      osc.start(now);
      osc.stop(now + p.decay + 0.04);
    });
  }

  private sfxVictory(
    dest: AudioNode,
    now: number,
    gain: number,
    onDone: () => void,
  ): void {
    // Regal gothic fairy-tale fanfare cadence (D4 -> F#4 -> A4 -> D5 -> E5 -> F#5)
    const fanfare = [293.66, 369.99, 440.0, 587.33, 659.25, 739.99];
    fanfare.forEach((hz, idx) => {
      const start = now + idx * 0.11;
      const decay = idx === fanfare.length - 1 ? 1.0 : 0.55;
      const osc = this.ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(hz, start);
      const harm = this.ctx.createOscillator();
      harm.type = 'triangle';
      harm.frequency.setValueAtTime(hz * 2, start);
      const harmGain = this.ctx.createGain();
      harmGain.gain.setValueAtTime(0.2, start);

      const env = this.ctx.createGain();
      env.gain.setValueAtTime(0.0001, start);
      env.gain.linearRampToValueAtTime(gain * 0.28, start + 0.015);
      env.gain.exponentialRampToValueAtTime(0.0001, start + decay);

      osc.connect(env);
      harm.connect(harmGain);
      harmGain.connect(env);
      env.connect(dest);

      osc.onended = () => {
        disconnectSafe(osc, harm, harmGain, env);
        if (idx === fanfare.length - 1) onDone();
      };
      osc.start(start);
      harm.start(start);
      osc.stop(start + decay + 0.05);
      harm.stop(start + decay + 0.05);
    });
  }

  // --------------------------------------------------------------------------
  // Pre-Baked Seamless Looping Noise Buffer Generation
  // --------------------------------------------------------------------------

  private buildNoiseBuffer(
    kind: 'white' | 'pink' | 'brown',
    durationSec: number,
    seed: number,
  ): AudioBuffer {
    const sampleRate = this.ctx.sampleRate || 44100;
    const length = Math.max(1024, Math.floor(sampleRate * durationSec));
    const buffer = this.ctx.createBuffer(1, length, sampleRate);
    const data = buffer.getChannelData(0);

    // Fast deterministic Mulberry32 PRNG for smooth repeatable noise coloration
    let s = seed >>> 0;
    const nextRand = (): number => {
      s = (s + 0x6d2b79f5) >>> 0;
      let t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return (((t ^ (t >>> 14)) >>> 0) / 4294967296) * 2 - 1;
    };

    if (kind === 'white') {
      for (let i = 0; i < length; i++) {
        data[i] = nextRand();
      }
    } else if (kind === 'pink') {
      let b0 = 0;
      let b1 = 0;
      let b2 = 0;
      let b3 = 0;
      let b4 = 0;
      let b5 = 0;
      let b6 = 0;
      for (let i = 0; i < length; i++) {
        const w = nextRand();
        b0 = 0.99886 * b0 + w * 0.0555179;
        b1 = 0.99332 * b1 + w * 0.0750759;
        b2 = 0.96900 * b2 + w * 0.1538520;
        b3 = 0.86650 * b3 + w * 0.3104856;
        b4 = 0.55000 * b4 + w * 0.5329522;
        b5 = -0.7616 * b5 - w * 0.0168980;
        data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11;
        b6 = w * 0.115926;
      }
    } else {
      // Brown noise (leaky integrator)
      let last = 0;
      for (let i = 0; i < length; i++) {
        const w = nextRand();
        last = (last + 0.02 * w) / 1.02;
        data[i] = Math.max(-1, Math.min(1, last * 3.5));
      }
    }

    // Crossfade final 512 samples into opening 512 samples for seamless click-free looping
    const fadeLen = Math.min(512, Math.floor(length / 8));
    for (let i = 0; i < fadeLen; i++) {
      const alpha = i / fadeLen;
      const tailIdx = length - fadeLen + i;
      data[tailIdx] = data[tailIdx] * (1 - alpha) + data[i] * alpha;
    }

    return buffer;
  }
}
