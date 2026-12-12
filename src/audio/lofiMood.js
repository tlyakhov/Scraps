'use strict';

/**
 * Pure Procedural Lo-Fi Hip-Hop Theme Catalog & Adaptive Mood Engine.
 * Zero DOM / Web Audio dependencies so every theme, chord voicing, drum pocket,
 * and adaptive intensity/drama calculation can be deterministically unit-tested.
 *
 * 8 distinct chill lo-fi hip-hop themes inspired by warm vinyl boom-bap,
 * Rhodes jazz-hop, and cozy late-night beat tapes.
 */

export const LOFI_MOOD_STATE = Object.freeze({
  CHILL: 'chill',
  GROOVING: 'grooving',
  HEATING_UP: 'heating_up',
  DRAMATIC: 'dramatic',
  CLIMAX: 'climax',
});

export const LOFI_MOOD_CONFIG = Object.freeze({
  // Baseline intensity bands (kept intentionally subtle & chill!)
  TITLE_INTENSITY: 0.16,
  TRAINING_INTENSITY: 0.22,
  BALANCED_BASE_INTENSITY: 0.20,
  IMBALANCE_INTENSITY_GAIN: 0.14,

  // Big-turn damage surge (smooth excitement that rises on heavy turns & decays calmly)
  DAMAGE_SURGE_MINOR_THRESHOLD: 18,
  DAMAGE_SURGE_FULL_AMOUNT: 95,
  DAMAGE_SURGE_ELIM_BOOST: 0.30,
  DAMAGE_SURGE_DECAY_SEC: 22.0,
  DAMAGE_INTENSITY_WEIGHT: 0.56,

  // Low-health drama thresholds (smooth dramatic morph when a team is down to its last HP)
  DRAMA_HP_START_RATIO: 0.42,
  DRAMA_HP_CRITICAL_RATIO: 0.14,
  DRAMA_LAST_SCRAP_BOOST: 0.22,
  DRAMA_SUDDEN_DEATH_BOOST: 0.24,
  DRAMA_URGENT_TIMER_SEC: 8,
  DRAMA_URGENT_TIMER_BOOST: 0.12,

  // Exponential smoothing time constants (seconds) — slow & silky so shifts feel subtle!
  INTENSITY_RISE_TAU_SEC: 2.2,
  INTENSITY_FALL_TAU_SEC: 5.5,
  DRAMA_RISE_TAU_SEC: 3.4,
  DRAMA_FALL_TAU_SEC: 5.0,
  PAUSE_DUCK_TAU_SEC: 0.25,

  // Subtle acoustic morph bounds (always staying inside warm chill lo-fi hip-hop!)
  FILTER_CHILL_HZ: 1580,
  FILTER_INTENSE_HZ: 2780,
  FILTER_DRAMA_WARM_SHIFT_HZ: -280,
  FILTER_PAUSED_HZ: 760,
  TEMPO_MAX_LIFT_RATIO: 0.035, // at most +3.5% BPM (~2.5 BPM) so groove stays chill
  PAD_DRAMA_THRESHOLD: 0.14,
  DRAMATIC_CHORD_PARTIAL_THRESHOLD: 0.34,
  DRAMATIC_CHORD_FULL_THRESHOLD: 0.68,
});

/**
 * 8 handcrafted chill lo-fi hip-hop themes.
 * Notes are expressed in MIDI note numbers for exact warm pitch synthesis.
 * Each chord progression is 4 bars; drum patterns are 16-step (one 4/4 bar).
 */
export const LOFI_THEMES = Object.freeze([
  Object.freeze({
    id: 'paper_rain',
    name: 'Paper Rain',
    vibe: 'Rainy Window Rhodes',
    bpm: 74,
    swing: 0.14,
    keysVoice: 'rhodes',
    bassVoice: 'sub_sine',
    leadVoice: 'rhodes_bell',
    vinylLevel: 0.24,
    tapeWobbleCents: 6,
    chords: Object.freeze([
      Object.freeze({ bass: 41, notes: [53, 57, 60, 64, 67] }), // Fmaj9
      Object.freeze({ bass: 40, notes: [52, 55, 59, 62, 67] }), // Em7(add11)
      Object.freeze({ bass: 38, notes: [50, 53, 57, 60, 64] }), // Dm9
      Object.freeze({ bass: 36, notes: [48, 52, 55, 59, 62] }), // Cmaj9
    ]),
    dramaticChords: Object.freeze([
      Object.freeze({ bass: 41, notes: [53, 56, 60, 63, 67] }), // Fm9 (bittersweet modal shift)
      Object.freeze({ bass: 40, notes: [52, 55, 58, 62, 65] }), // Em7b5
      Object.freeze({ bass: 38, notes: [50, 53, 57, 60, 64] }), // Dm9
      Object.freeze({ bass: 33, notes: [45, 52, 55, 60, 64] }), // Am9
    ]),
    melodySteps: Object.freeze([
      { step: 2, note: 76, dur: 2 },
      { step: 6, note: 72, dur: 2 },
      { step: 11, note: 74, dur: 3 },
      { step: 14, note: 69, dur: 2 },
    ]),
    dramaticMelodySteps: Object.freeze([
      { step: 0, note: 72, dur: 3 },
      { step: 5, note: 75, dur: 2 },
      { step: 10, note: 74, dur: 3 },
      { step: 14, note: 68, dur: 2 },
    ]),
    drums: Object.freeze({
      kick: [1, 0, 0, 0, 0, 0, 0, 0.55, 0, 0, 0.85, 0, 0, 0, 0, 0],
      snare: [0, 0, 0, 0, 0.85, 0, 0, 0, 0, 0, 0, 0, 0.9, 0, 0, 0.25],
      hat: [0.55, 0, 0.4, 0, 0.5, 0, 0.45, 0, 0.55, 0, 0.4, 0, 0.5, 0, 0.45, 0],
      ghostHat: [0, 0.22, 0, 0.28, 0, 0.22, 0, 0.3, 0, 0.24, 0, 0.28, 0, 0.22, 0, 0.34],
    }),
  }),

  Object.freeze({
    id: 'origami_sunset',
    name: 'Origami Sunset',
    vibe: 'Golden-Hour Jazz-Hop',
    bpm: 78,
    swing: 0.16,
    keysVoice: 'wurlitzer',
    bassVoice: 'upright',
    leadVoice: 'muted_horn',
    vinylLevel: 0.20,
    tapeWobbleCents: 7,
    chords: Object.freeze([
      Object.freeze({ bass: 39, notes: [51, 55, 58, 62, 65] }), // Ebmaj9
      Object.freeze({ bass: 36, notes: [48, 51, 55, 58, 62] }), // Cm9
      Object.freeze({ bass: 41, notes: [53, 56, 60, 63, 67] }), // Fm9
      Object.freeze({ bass: 46, notes: [53, 56, 60, 62, 67] }), // Bb13
    ]),
    dramaticChords: Object.freeze([
      Object.freeze({ bass: 36, notes: [48, 51, 55, 58, 62] }), // Cm9
      Object.freeze({ bass: 44, notes: [56, 60, 63, 67, 70] }), // Abmaj9
      Object.freeze({ bass: 41, notes: [53, 56, 60, 63, 67] }), // Fm9
      Object.freeze({ bass: 43, notes: [55, 58, 62, 65, 68] }), // Gm7b9
    ]),
    melodySteps: Object.freeze([
      { step: 1, note: 74, dur: 2 },
      { step: 4, note: 77, dur: 3 },
      { step: 9, note: 75, dur: 2 },
      { step: 13, note: 70, dur: 3 },
    ]),
    dramaticMelodySteps: Object.freeze([
      { step: 0, note: 75, dur: 3 },
      { step: 6, note: 74, dur: 2 },
      { step: 10, note: 72, dur: 3 },
      { step: 14, note: 70, dur: 2 },
    ]),
    drums: Object.freeze({
      kick: [1, 0, 0, 0, 0, 0, 0.5, 0, 0, 0.8, 0, 0, 0, 0, 0.45, 0],
      snare: [0, 0, 0, 0, 0.9, 0, 0, 0.2, 0, 0, 0, 0, 0.88, 0, 0, 0],
      hat: [0.5, 0, 0.35, 0, 0.55, 0, 0.38, 0, 0.5, 0, 0.36, 0, 0.55, 0, 0.42, 0],
      ghostHat: [0, 0.26, 0, 0.22, 0, 0.28, 0, 0.25, 0, 0.26, 0, 0.32, 0, 0.22, 0, 0.3],
    }),
  }),

  Object.freeze({
    id: 'cardboard_cafe',
    name: 'Cardboard Café',
    vibe: 'Felt Piano Boom-Bap',
    bpm: 72,
    swing: 0.13,
    keysVoice: 'felt_piano',
    bassVoice: 'upright',
    leadVoice: 'jazz_flute',
    vinylLevel: 0.22,
    tapeWobbleCents: 5,
    chords: Object.freeze([
      Object.freeze({ bass: 38, notes: [50, 53, 57, 60, 64] }), // Dm9
      Object.freeze({ bass: 43, notes: [53, 57, 59, 64, 67] }), // G13
      Object.freeze({ bass: 36, notes: [48, 52, 55, 59, 62] }), // Cmaj9
      Object.freeze({ bass: 45, notes: [52, 55, 59, 60, 64] }), // Am9
    ]),
    dramaticChords: Object.freeze([
      Object.freeze({ bass: 38, notes: [50, 53, 57, 60, 64] }), // Dm9
      Object.freeze({ bass: 46, notes: [53, 57, 62, 65, 69] }), // Bbmaj9
      Object.freeze({ bass: 40, notes: [52, 55, 58, 62, 65] }), // Em7b5
      Object.freeze({ bass: 45, notes: [52, 55, 58, 61, 65] }), // A7b9
    ]),
    melodySteps: Object.freeze([
      { step: 3, note: 76, dur: 2 },
      { step: 7, note: 74, dur: 2 },
      { step: 10, note: 72, dur: 3 },
      { step: 14, note: 71, dur: 2 },
    ]),
    dramaticMelodySteps: Object.freeze([
      { step: 2, note: 77, dur: 3 },
      { step: 6, note: 76, dur: 2 },
      { step: 11, note: 73, dur: 3 },
      { step: 14, note: 74, dur: 2 },
    ]),
    drums: Object.freeze({
      kick: [1, 0, 0, 0.35, 0, 0, 0, 0, 0.85, 0, 0, 0.5, 0, 0, 0, 0],
      snare: [0, 0, 0, 0, 0.88, 0, 0, 0, 0, 0, 0, 0, 0.88, 0, 0.22, 0],
      hat: [0.48, 0, 0.42, 0, 0.5, 0, 0.42, 0, 0.48, 0, 0.42, 0, 0.5, 0, 0.46, 0],
      ghostHat: [0, 0.2, 0, 0.25, 0, 0.2, 0, 0.3, 0, 0.22, 0, 0.26, 0, 0.24, 0, 0.32],
    }),
  }),

  Object.freeze({
    id: 'midnight_desk',
    name: 'Midnight Desk',
    vibe: 'Late-Night Study Tape',
    bpm: 70,
    swing: 0.15,
    keysVoice: 'rhodes',
    bassVoice: 'sub_sine',
    leadVoice: 'kalimba',
    vinylLevel: 0.28,
    tapeWobbleCents: 9,
    chords: Object.freeze([
      Object.freeze({ bass: 36, notes: [48, 51, 55, 58, 62] }), // Cm9
      Object.freeze({ bass: 44, notes: [51, 56, 60, 63, 67] }), // Abmaj7
      Object.freeze({ bass: 41, notes: [53, 56, 60, 63, 67] }), // Fm9
      Object.freeze({ bass: 43, notes: [53, 55, 59, 63, 67] }), // G7#5
    ]),
    dramaticChords: Object.freeze([
      Object.freeze({ bass: 36, notes: [48, 51, 55, 58, 62] }), // Cm9
      Object.freeze({ bass: 35, notes: [47, 50, 53, 58, 62] }), // Bdim/G7
      Object.freeze({ bass: 44, notes: [51, 56, 60, 63, 67] }), // Abmaj7
      Object.freeze({ bass: 43, notes: [53, 56, 59, 62, 67] }), // G7b9
    ]),
    melodySteps: Object.freeze([
      { step: 0, note: 75, dur: 2 },
      { step: 4, note: 72, dur: 2 },
      { step: 8, note: 74, dur: 3 },
      { step: 13, note: 79, dur: 2 },
    ]),
    dramaticMelodySteps: Object.freeze([
      { step: 1, note: 79, dur: 2 },
      { step: 5, note: 77, dur: 3 },
      { step: 10, note: 75, dur: 2 },
      { step: 14, note: 74, dur: 2 },
    ]),
    drums: Object.freeze({
      kick: [1, 0, 0, 0, 0, 0, 0, 0.65, 0, 0, 0.75, 0, 0, 0, 0.4, 0],
      snare: [0, 0, 0, 0, 0.82, 0, 0, 0, 0, 0, 0, 0, 0.85, 0, 0, 0],
      hat: [0.45, 0, 0.34, 0, 0.48, 0, 0.36, 0, 0.45, 0, 0.36, 0, 0.48, 0, 0.4, 0],
      ghostHat: [0, 0.24, 0, 0.26, 0, 0.2, 0, 0.28, 0, 0.24, 0, 0.3, 0, 0.22, 0, 0.32],
    }),
  }),

  Object.freeze({
    id: 'autumn_collage',
    name: 'Autumn Collage',
    vibe: 'Warm Nylon & Flute',
    bpm: 80,
    swing: 0.11,
    keysVoice: 'nylon_pluck',
    bassVoice: 'muted_bass',
    leadVoice: 'jazz_flute',
    vinylLevel: 0.18,
    tapeWobbleCents: 5,
    chords: Object.freeze([
      Object.freeze({ bass: 43, notes: [55, 59, 62, 66, 69] }), // Gmaj9
      Object.freeze({ bass: 42, notes: [54, 57, 61, 64, 69] }), // F#m7
      Object.freeze({ bass: 40, notes: [52, 55, 59, 62, 66] }), // Em9
      Object.freeze({ bass: 38, notes: [50, 54, 57, 61, 64] }), // Dmaj9
    ]),
    dramaticChords: Object.freeze([
      Object.freeze({ bass: 40, notes: [52, 55, 59, 62, 66] }), // Em9
      Object.freeze({ bass: 36, notes: [48, 52, 55, 59, 62] }), // Cmaj9
      Object.freeze({ bass: 45, notes: [52, 55, 57, 60, 64] }), // Am7
      Object.freeze({ bass: 47, notes: [54, 57, 59, 63, 66] }), // B7sus/9
    ]),
    melodySteps: Object.freeze([
      { step: 2, note: 78, dur: 2 },
      { step: 5, note: 76, dur: 2 },
      { step: 9, note: 74, dur: 3 },
      { step: 14, note: 71, dur: 2 },
    ]),
    dramaticMelodySteps: Object.freeze([
      { step: 0, note: 76, dur: 3 },
      { step: 6, note: 74, dur: 2 },
      { step: 10, note: 71, dur: 3 },
      { step: 14, note: 75, dur: 2 },
    ]),
    drums: Object.freeze({
      kick: [1, 0, 0, 0, 0, 0, 0.6, 0, 0, 0, 0.85, 0, 0, 0, 0, 0],
      snare: [0, 0, 0, 0, 0.84, 0, 0, 0, 0, 0.2, 0, 0, 0.86, 0, 0, 0],
      hat: [0.52, 0, 0.38, 0, 0.52, 0, 0.4, 0, 0.52, 0, 0.38, 0, 0.52, 0, 0.44, 0],
      ghostHat: [0, 0.24, 0, 0.24, 0, 0.24, 0, 0.28, 0, 0.24, 0, 0.28, 0, 0.24, 0, 0.3],
    }),
  }),

  Object.freeze({
    id: 'inkwell_drift',
    name: 'Inkwell Drift',
    vibe: 'Dusty Tape Vibraphone',
    bpm: 68,
    swing: 0.18,
    keysVoice: 'vibraphone',
    bassVoice: 'sub_sine',
    leadVoice: 'rhodes_bell',
    vinylLevel: 0.26,
    tapeWobbleCents: 10,
    chords: Object.freeze([
      Object.freeze({ bass: 35, notes: [47, 50, 54, 57, 61] }), // Bm9
      Object.freeze({ bass: 43, notes: [55, 59, 62, 66, 69] }), // Gmaj9
      Object.freeze({ bass: 40, notes: [52, 55, 59, 62, 66] }), // Em9
      Object.freeze({ bass: 42, notes: [54, 57, 61, 64, 68] }), // F#m9
    ]),
    dramaticChords: Object.freeze([
      Object.freeze({ bass: 35, notes: [47, 50, 54, 57, 61] }), // Bm9
      Object.freeze({ bass: 40, notes: [52, 55, 59, 62, 66] }), // Em9
      Object.freeze({ bass: 37, notes: [49, 52, 55, 59, 62] }), // C#m7b5
      Object.freeze({ bass: 42, notes: [52, 54, 58, 61, 66] }), // F#7
    ]),
    melodySteps: Object.freeze([
      { step: 1, note: 73, dur: 3 },
      { step: 6, note: 74, dur: 2 },
      { step: 10, note: 78, dur: 3 },
      { step: 14, note: 76, dur: 2 },
    ]),
    dramaticMelodySteps: Object.freeze([
      { step: 0, note: 74, dur: 3 },
      { step: 5, note: 73, dur: 2 },
      { step: 9, note: 71, dur: 3 },
      { step: 14, note: 70, dur: 2 },
    ]),
    drums: Object.freeze({
      kick: [1, 0, 0, 0, 0, 0, 0, 0.5, 0, 0, 0.8, 0, 0, 0.35, 0, 0],
      snare: [0, 0, 0, 0, 0.8, 0, 0, 0, 0, 0, 0, 0, 0.84, 0, 0, 0.18],
      hat: [0.46, 0, 0.34, 0, 0.46, 0, 0.38, 0, 0.46, 0, 0.34, 0, 0.46, 0, 0.4, 0],
      ghostHat: [0, 0.22, 0, 0.28, 0, 0.2, 0, 0.3, 0, 0.22, 0, 0.28, 0, 0.2, 0, 0.34],
    }),
  }),

  Object.freeze({
    id: 'meadow_tape',
    name: 'Meadow Tape',
    vibe: 'Sunny Chillhop Pocket',
    bpm: 82,
    swing: 0.12,
    keysVoice: 'wurlitzer',
    bassVoice: 'muted_bass',
    leadVoice: 'kalimba',
    vinylLevel: 0.18,
    tapeWobbleCents: 6,
    chords: Object.freeze([
      Object.freeze({ bass: 38, notes: [50, 54, 57, 61, 64] }), // Dmaj9
      Object.freeze({ bass: 35, notes: [47, 50, 54, 57, 61] }), // Bm9
      Object.freeze({ bass: 43, notes: [55, 59, 62, 66, 69] }), // Gmaj9
      Object.freeze({ bass: 45, notes: [52, 55, 57, 61, 66] }), // A13
    ]),
    dramaticChords: Object.freeze([
      Object.freeze({ bass: 35, notes: [47, 50, 54, 57, 61] }), // Bm9
      Object.freeze({ bass: 43, notes: [55, 58, 62, 65, 69] }), // Gm9 (bittersweet iv)
      Object.freeze({ bass: 40, notes: [52, 55, 59, 62, 66] }), // Em9
      Object.freeze({ bass: 45, notes: [52, 55, 57, 62, 64] }), // A7sus4
    ]),
    melodySteps: Object.freeze([
      { step: 2, note: 76, dur: 2 },
      { step: 6, note: 74, dur: 2 },
      { step: 8, note: 78, dur: 2 },
      { step: 12, note: 73, dur: 3 },
    ]),
    dramaticMelodySteps: Object.freeze([
      { step: 0, note: 74, dur: 3 },
      { step: 5, note: 77, dur: 2 },
      { step: 10, note: 76, dur: 2 },
      { step: 13, note: 73, dur: 3 },
    ]),
    drums: Object.freeze({
      kick: [1, 0, 0, 0.4, 0, 0, 0, 0, 0.9, 0, 0.55, 0, 0, 0, 0, 0],
      snare: [0, 0, 0, 0, 0.88, 0, 0, 0, 0, 0, 0, 0, 0.9, 0, 0, 0.22],
      hat: [0.54, 0, 0.4, 0, 0.54, 0, 0.42, 0, 0.54, 0, 0.4, 0, 0.54, 0, 0.45, 0],
      ghostHat: [0, 0.25, 0, 0.25, 0, 0.26, 0, 0.3, 0, 0.24, 0, 0.3, 0, 0.24, 0, 0.32],
    }),
  }),

  Object.freeze({
    id: 'scissors_and_tea',
    name: 'Scissors & Tea',
    vibe: 'Cozy Celesta & Sub',
    bpm: 75,
    swing: 0.14,
    keysVoice: 'felt_piano',
    bassVoice: 'sub_sine',
    leadVoice: 'muted_horn',
    vinylLevel: 0.23,
    tapeWobbleCents: 7,
    chords: Object.freeze([
      Object.freeze({ bass: 45, notes: [52, 55, 59, 60, 64] }), // Am9
      Object.freeze({ bass: 38, notes: [50, 53, 57, 60, 64] }), // Dm9
      Object.freeze({ bass: 41, notes: [53, 57, 60, 64, 67] }), // Fmaj9
      Object.freeze({ bass: 40, notes: [52, 57, 59, 62, 64] }), // E7sus4
    ]),
    dramaticChords: Object.freeze([
      Object.freeze({ bass: 45, notes: [52, 55, 59, 60, 64] }), // Am9
      Object.freeze({ bass: 41, notes: [53, 56, 60, 63, 67] }), // Fm9
      Object.freeze({ bass: 38, notes: [50, 53, 56, 60, 64] }), // Dm7b5
      Object.freeze({ bass: 40, notes: [52, 56, 59, 62, 65] }), // E7b9
    ]),
    melodySteps: Object.freeze([
      { step: 0, note: 76, dur: 2 },
      { step: 5, note: 72, dur: 2 },
      { step: 9, note: 74, dur: 3 },
      { step: 14, note: 71, dur: 2 },
    ]),
    dramaticMelodySteps: Object.freeze([
      { step: 1, note: 77, dur: 3 },
      { step: 6, note: 76, dur: 2 },
      { step: 10, note: 74, dur: 2 },
      { step: 13, note: 72, dur: 3 },
    ]),
    drums: Object.freeze({
      kick: [1, 0, 0, 0, 0, 0, 0.55, 0, 0, 0.8, 0, 0, 0, 0, 0.35, 0],
      snare: [0, 0, 0, 0, 0.85, 0, 0, 0, 0, 0, 0, 0, 0.86, 0, 0, 0],
      hat: [0.5, 0, 0.38, 0, 0.5, 0, 0.4, 0, 0.5, 0, 0.38, 0, 0.5, 0, 0.42, 0],
      ghostHat: [0, 0.22, 0, 0.26, 0, 0.22, 0, 0.28, 0, 0.24, 0, 0.28, 0, 0.22, 0, 0.3],
    }),
  }),
]);

export function getLofiThemeById(themeId) {
  return LOFI_THEMES.find((t) => t.id === themeId) || LOFI_THEMES[0];
}

export function midiToFreq(midi) {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

function clamp01(v) {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

/**
 * Creates initial smooth adaptive mood state.
 */
export function createInitialLofiMoodState() {
  return {
    intensity: LOFI_MOOD_CONFIG.TITLE_INTENSITY,
    drama: 0,
    damageSurge: 0,
    pauseDuck: 0,
    filterHz: LOFI_MOOD_CONFIG.FILTER_CHILL_HZ,
    drumDensity: 0.22,
    padLevel: 0,
    leadDensity: 0.28,
    bassMotion: 0.20,
    tempoScale: 1.0,
    moodId: LOFI_MOOD_STATE.CHILL,
    moodLabel: 'Chill Groove',
  };
}

/**
 * Computes raw target `{ targetIntensity, targetDrama, targetPauseDuck }` from
 * the current battle snapshot:
 *  - Evenly balanced teams with healthy HP -> low, laid-back chill intensity
 *  - Heavy turn damage / eliminations -> subtle, tasteful rhythmic & harmonic intensity surge
 *  - Team down to its last sliver of health -> smooth dramatic harmonic & string-pad morph
 */
export function computeLofiMoodTarget(snapshot = {}, currentDamageSurge = 0) {
  const {
    matchRunning = false,
    isPaused = false,
    isTraining = false,
    isEditor = false,
    gameOver = false,
    teamHealthRatios = [],
    lowestTeamAliveCount = 4,
    suddenDeathActive = false,
    turnTimer = 45,
  } = snapshot;

  const targetPauseDuck = isPaused ? 1 : 0;

  if (!matchRunning || isEditor || gameOver) {
    return {
      targetIntensity: LOFI_MOOD_CONFIG.TITLE_INTENSITY,
      targetDrama: 0,
      targetPauseDuck,
    };
  }

  if (isTraining) {
    const trainSurge = clamp01(currentDamageSurge) * 0.35;
    return {
      targetIntensity: clamp01(LOFI_MOOD_CONFIG.TRAINING_INTENSITY + trainSurge),
      targetDrama: 0,
      targetPauseDuck,
    };
  }

  // Filter to surviving teams (ratio > 0) to evaluate match tension & balance
  const aliveRatios = teamHealthRatios.filter((r) => Number.isFinite(r) && r > 0);
  let imbalance = 0;
  let lowestRatio = 1;
  if (aliveRatios.length >= 2) {
    const maxR = Math.max(...aliveRatios);
    const minR = Math.min(...aliveRatios);
    lowestRatio = minR;
    // 0 when teams are evenly matched in HP, rises gently as one side pulls ahead
    imbalance = clamp01((maxR - minR) / Math.max(0.25, maxR));
  } else if (aliveRatios.length === 1) {
    lowestRatio = aliveRatios[0];
    imbalance = 0.25;
  }

  // Drama ramps smoothly as any surviving team drops toward its last bits of health
  const startR = LOFI_MOOD_CONFIG.DRAMA_HP_START_RATIO;
  const critR = LOFI_MOOD_CONFIG.DRAMA_HP_CRITICAL_RATIO;
  let hpDrama = 0;
  if (lowestRatio < startR) {
    hpDrama = clamp01((startR - lowestRatio) / Math.max(0.01, startR - critR));
  }

  const lastScrapBoost =
    lowestTeamAliveCount === 1 && lowestRatio <= 0.36 ? LOFI_MOOD_CONFIG.DRAMA_LAST_SCRAP_BOOST : 0;
  const suddenDeathBoost = suddenDeathActive ? LOFI_MOOD_CONFIG.DRAMA_SUDDEN_DEATH_BOOST : 0;
  const urgentBoost =
    turnTimer > 0 && turnTimer <= LOFI_MOOD_CONFIG.DRAMA_URGENT_TIMER_SEC
      ? LOFI_MOOD_CONFIG.DRAMA_URGENT_TIMER_BOOST
      : 0;

  const targetDrama = clamp01(hpDrama * 0.85 + lastScrapBoost + suddenDeathBoost + urgentBoost);

  // Evenly balanced teams stay low-intensity; big turn damage surges intensity subtly;
  // dramatic late-game states add a measured emotional lift without leaving chill lo-fi territory.
  const surgeContrib = clamp01(currentDamageSurge) * LOFI_MOOD_CONFIG.DAMAGE_INTENSITY_WEIGHT;
  const targetIntensity = clamp01(
    LOFI_MOOD_CONFIG.BALANCED_BASE_INTENSITY +
      imbalance * LOFI_MOOD_CONFIG.IMBALANCE_INTENSITY_GAIN +
      surgeContrib +
      targetDrama * 0.18
  );

  return { targetIntensity, targetDrama, targetPauseDuck };
}

/**
 * Registers a turn damage / elimination event into the decaying `damageSurge` value.
 */
export function applyDamageToLofiSurge(currentSurge, damageAmount, isElimination = false) {
  const dmg = Math.max(0, damageAmount || 0);
  let boost = 0;
  if (dmg >= LOFI_MOOD_CONFIG.DAMAGE_SURGE_MINOR_THRESHOLD) {
    boost += clamp01(dmg / LOFI_MOOD_CONFIG.DAMAGE_SURGE_FULL_AMOUNT) * 0.85;
  } else if (dmg > 0) {
    boost += (dmg / LOFI_MOOD_CONFIG.DAMAGE_SURGE_MINOR_THRESHOLD) * 0.12;
  }
  if (isElimination) {
    boost += LOFI_MOOD_CONFIG.DAMAGE_SURGE_ELIM_BOOST;
  }
  return clamp01((currentSurge || 0) + boost);
}

/**
 * Advances the smoothed lo-fi mood state by `dt` seconds and derives all acoustic
 * morph parameters (low-pass filter cutoff, drum ghost density, dramatic string pad,
 * lead motif expressiveness, bass movement, and subtle tempo lean).
 */
export function stepLofiMoodState(state, snapshot, dt) {
  const safeDt = Math.max(0, Math.min(0.25, dt || 0));

  // Decay turn damage excitement smoothly over ~22s when not paused
  let nextSurge = state.damageSurge || 0;
  if (!snapshot?.isPaused && nextSurge > 0) {
    const decay = Math.exp(-safeDt / LOFI_MOOD_CONFIG.DAMAGE_SURGE_DECAY_SEC);
    nextSurge *= decay;
    if (nextSurge < 0.004) nextSurge = 0;
  }

  const { targetIntensity, targetDrama, targetPauseDuck } = computeLofiMoodTarget(
    snapshot,
    nextSurge
  );

  const intTau =
    targetIntensity > state.intensity
      ? LOFI_MOOD_CONFIG.INTENSITY_RISE_TAU_SEC
      : LOFI_MOOD_CONFIG.INTENSITY_FALL_TAU_SEC;
  const dramaTau =
    targetDrama > state.drama
      ? LOFI_MOOD_CONFIG.DRAMA_RISE_TAU_SEC
      : LOFI_MOOD_CONFIG.DRAMA_FALL_TAU_SEC;

  const intAlpha = 1 - Math.exp(-safeDt / intTau);
  const dramaAlpha = 1 - Math.exp(-safeDt / dramaTau);
  const pauseAlpha = 1 - Math.exp(-safeDt / LOFI_MOOD_CONFIG.PAUSE_DUCK_TAU_SEC);

  const intensity = clamp01(state.intensity + (targetIntensity - state.intensity) * intAlpha);
  const drama = clamp01(state.drama + (targetDrama - state.drama) * dramaAlpha);
  const pauseDuck = clamp01((state.pauseDuck || 0) + (targetPauseDuck - (state.pauseDuck || 0)) * pauseAlpha);

  // Derive subtle chill lo-fi acoustic morph targets
  const activeFilterHz =
    LOFI_MOOD_CONFIG.FILTER_CHILL_HZ +
    intensity * (LOFI_MOOD_CONFIG.FILTER_INTENSE_HZ - LOFI_MOOD_CONFIG.FILTER_CHILL_HZ) +
    drama * LOFI_MOOD_CONFIG.FILTER_DRAMA_WARM_SHIFT_HZ;
  const filterHz = activeFilterHz + (LOFI_MOOD_CONFIG.FILTER_PAUSED_HZ - activeFilterHz) * pauseDuck;

  const drumDensity = clamp01(0.18 + intensity * 0.78);
  const padLevel =
    drama > LOFI_MOOD_CONFIG.PAD_DRAMA_THRESHOLD
      ? clamp01((drama - LOFI_MOOD_CONFIG.PAD_DRAMA_THRESHOLD) / (1 - LOFI_MOOD_CONFIG.PAD_DRAMA_THRESHOLD))
      : 0;
  const leadDensity = clamp01(0.24 + intensity * 0.52 + drama * 0.22);
  const bassMotion = clamp01(0.16 + intensity * 0.65 + drama * 0.16);
  const tempoScale = 1 + intensity * LOFI_MOOD_CONFIG.TEMPO_MAX_LIFT_RATIO;

  let moodId = LOFI_MOOD_STATE.CHILL;
  let moodLabel = 'Chill Groove';
  if (drama >= 0.58 && intensity >= 0.52) {
    moodId = LOFI_MOOD_STATE.CLIMAX;
    moodLabel = 'Final Showdown';
  } else if (drama >= 0.42) {
    moodId = LOFI_MOOD_STATE.DRAMATIC;
    moodLabel = 'High Stakes';
  } else if (intensity >= 0.54) {
    moodId = LOFI_MOOD_STATE.HEATING_UP;
    moodLabel = 'Heating Up';
  } else if (intensity >= 0.34) {
    moodId = LOFI_MOOD_STATE.GROOVING;
    moodLabel = 'Steady Pocket';
  }

  return {
    intensity,
    drama,
    damageSurge: nextSurge,
    pauseDuck,
    filterHz,
    drumDensity,
    padLevel,
    leadDensity,
    bassMotion,
    tempoScale,
    moodId,
    moodLabel,
  };
}

/**
 * Selects whether a given bar (0..3) uses the standard chill chord or the darker
 * dramatic harmonic substitution based on current `drama` level.
 */
export function selectChordForBar(theme, barIndex, drama) {
  const idx = ((barIndex % 4) + 4) % 4;
  if (drama >= LOFI_MOOD_CONFIG.DRAMATIC_CHORD_FULL_THRESHOLD) {
    return theme.dramaticChords[idx];
  }
  if (drama >= LOFI_MOOD_CONFIG.DRAMATIC_CHORD_PARTIAL_THRESHOLD && idx >= 2) {
    return theme.dramaticChords[idx];
  }
  return theme.chords[idx];
}
