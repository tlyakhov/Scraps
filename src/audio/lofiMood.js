'use strict';

/**
 * Pure Procedural Lo-Fi Hip-Hop Song Structure, Theme Catalog & Adaptive Mood Engine.
 * Zero DOM / Web Audio dependencies so every theme, multi-section arrangement (Intro, A, B,
 * Breakdown, Bridge, Outro — 104 bars ≈ 5 to 6.5 minutes per song), 8-bar chord progression,
 * multi-bar melody, and adaptive intensity/drama calculation can be deterministically tested.
 */

export const LOFI_MOOD_STATE = Object.freeze({
  CHILL: 'chill',
  GROOVING: 'grooving',
  HEATING_UP: 'heating_up',
  DRAMATIC: 'dramatic',
  CLIMAX: 'climax',
});

export const LOFI_SECTION_KIND = Object.freeze({
  INTRO: 'intro',
  A: 'A',
  B: 'B',
  BREAKDOWN: 'breakdown',
  BRIDGE: 'bridge',
  OUTRO: 'outro',
});

/**
 * Standard 104-bar full-song arrangement (~5.0 to 6.2 minutes at 68–82 BPM).
 * Each section controls harmonic material (`part`), drum/pad/counter-melody texture,
 * and melodic density so every theme evolves naturally like a full lo-fi album track.
 */
export const LOFI_SONG_ARRANGEMENT = Object.freeze([
  Object.freeze({
    id: 'intro',
    label: 'Intro',
    kind: LOFI_SECTION_KIND.INTRO,
    part: 'A',
    bars: 8,
    drumMode: 'intro_build',
    bassLevel: 0.72,
    leadMode: 'sparse',
    counterLevel: 0,
    padFloor: 0.14,
    chordComp: false,
    useSecondaryLead: false,
  }),
  Object.freeze({
    id: 'A1',
    label: 'Verse A',
    kind: LOFI_SECTION_KIND.A,
    part: 'A',
    bars: 8,
    drumMode: 'full',
    bassLevel: 1.0,
    leadMode: 'main',
    counterLevel: 0,
    padFloor: 0.0,
    chordComp: false,
    useSecondaryLead: false,
  }),
  Object.freeze({
    id: 'A2',
    label: 'Verse A2',
    kind: LOFI_SECTION_KIND.A,
    part: 'A',
    bars: 8,
    drumMode: 'full',
    bassLevel: 1.0,
    leadMode: 'main',
    counterLevel: 0.65,
    padFloor: 0.08,
    chordComp: true,
    useSecondaryLead: false,
  }),
  Object.freeze({
    id: 'B1',
    label: 'Chorus B',
    kind: LOFI_SECTION_KIND.B,
    part: 'B',
    bars: 8,
    drumMode: 'chorus',
    bassLevel: 1.08,
    leadMode: 'main',
    counterLevel: 0.45,
    padFloor: 0.22,
    chordComp: true,
    useSecondaryLead: false,
  }),
  Object.freeze({
    id: 'A3',
    label: 'Verse A',
    kind: LOFI_SECTION_KIND.A,
    part: 'A',
    bars: 8,
    drumMode: 'full',
    bassLevel: 0.96,
    leadMode: 'ornament',
    counterLevel: 0.5,
    padFloor: 0.06,
    chordComp: false,
    useSecondaryLead: false,
  }),
  Object.freeze({
    id: 'breakdown',
    label: 'Tape Break',
    kind: LOFI_SECTION_KIND.BREAKDOWN,
    part: 'A',
    bars: 8,
    drumMode: 'breakdown',
    bassLevel: 0.85,
    leadMode: 'sparse',
    counterLevel: 0.72,
    padFloor: 0.28,
    chordComp: false,
    useSecondaryLead: true,
  }),
  Object.freeze({
    id: 'B2',
    label: 'Chorus B',
    kind: LOFI_SECTION_KIND.B,
    part: 'B',
    bars: 8,
    drumMode: 'chorus',
    bassLevel: 1.08,
    leadMode: 'main',
    counterLevel: 0.8,
    padFloor: 0.24,
    chordComp: true,
    useSecondaryLead: false,
  }),
  Object.freeze({
    id: 'bridge',
    label: 'Bridge Solo',
    kind: LOFI_SECTION_KIND.BRIDGE,
    part: 'bridge',
    bars: 16,
    drumMode: 'halftime',
    bassLevel: 0.95,
    leadMode: 'solo',
    counterLevel: 0.35,
    padFloor: 0.36,
    chordComp: true,
    useSecondaryLead: true,
  }),
  Object.freeze({
    id: 'A4',
    label: 'Verse A',
    kind: LOFI_SECTION_KIND.A,
    part: 'A',
    bars: 8,
    drumMode: 'reentry',
    bassLevel: 0.94,
    leadMode: 'main',
    counterLevel: 0.42,
    padFloor: 0.12,
    chordComp: false,
    useSecondaryLead: false,
  }),
  Object.freeze({
    id: 'B3',
    label: 'Finale B',
    kind: LOFI_SECTION_KIND.B,
    part: 'B',
    bars: 16,
    drumMode: 'chorus',
    bassLevel: 1.1,
    leadMode: 'main',
    counterLevel: 0.92,
    padFloor: 0.3,
    chordComp: true,
    useSecondaryLead: false,
  }),
  Object.freeze({
    id: 'outro',
    label: 'Outro',
    kind: LOFI_SECTION_KIND.OUTRO,
    part: 'A',
    bars: 8,
    drumMode: 'outro_fade',
    bassLevel: 0.7,
    leadMode: 'sparse',
    counterLevel: 0.4,
    padFloor: 0.18,
    chordComp: false,
    useSecondaryLead: false,
  }),
]);

export const TOTAL_SONG_BARS = LOFI_SONG_ARRANGEMENT.reduce((acc, s) => acc + s.bars, 0);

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
  TEMPO_MAX_LIFT_RATIO: 0.035,
  PAD_DRAMA_THRESHOLD: 0.14,
  DRAMATIC_CHORD_PARTIAL_THRESHOLD: 0.34,
  DRAMATIC_CHORD_FULL_THRESHOLD: 0.68,
});

// -----------------------------------------------------------------------------
// Compact Jazz-Hop Chord Voicing & Multi-Bar Melody Builders
// -----------------------------------------------------------------------------

const CHORD_INTERVALS = Object.freeze({
  maj9: [0, 4, 7, 11, 14],
  maj7s11: [0, 4, 7, 11, 18],
  min9: [0, 3, 7, 10, 14],
  min7: [0, 3, 7, 10, 12],
  min11: [0, 3, 7, 10, 17],
  dom13: [0, 4, 10, 14, 21],
  dom7sus4: [0, 5, 7, 10, 14],
  dom7alt: [0, 4, 8, 10, 13],
  m7b5: [0, 3, 6, 10, 14],
});

/**
 * Builds a warm, voice-led jazz-hop chord object centered cleanly in the Rhodes middle register (C3–A4).
 */
function buildChord(rootPc, quality) {
  const pc = ((rootPc % 12) + 12) % 12;
  // Keep bass comfortably in B1 (35) .. Bb2 (46)
  const bass = pc >= 11 ? 24 + pc : 36 + pc;
  const baseUpper = pc >= 7 ? 48 + pc : 52 + ((pc + 8) % 12);
  // Anchor chord root cleanly in E3..Eb4 (50..61) so voicings never sound muddy or screechy
  const chordRoot = pc <= 3 ? 48 + pc : 48 + pc - (pc >= 9 ? 12 : 0);
  const intervals = CHORD_INTERVALS[quality] || CHORD_INTERVALS.min9;
  const notes = intervals.map((iv) => {
    let n = chordRoot + iv;
    while (n < 48) n += 12;
    while (n > 72) n -= 12;
    return n;
  });
  // Sort ascending for natural upward strum arpeggiation
  notes.sort((a, b) => a - b);
  void baseUpper;
  return Object.freeze({ bass, notes: Object.freeze(notes) });
}

function makeProg(specs) {
  return Object.freeze(specs.map(([pc, q]) => buildChord(pc, q)));
}

/**
 * Compiles compact `[bar, step, semitoneOffsetFromRoot, durSteps, vel?]` tuples into
 * an immutable array of multi-bar melody notes.
 */
function makePhrase(rootLeadMidi, tuples) {
  return Object.freeze(
    tuples.map(([bar, step, semi, dur, vel = 0.85]) =>
      Object.freeze({
        bar,
        step,
        note: rootLeadMidi + semi,
        dur,
        vel,
      })
    )
  );
}

// Reusable 8-bar chill melody archetypes (each transposed & sculpted uniquely per theme!)
// Every archetype has a true 8-bar antecedent (bars 0..3) + consequent (bars 4..7) arc with breathing rests.
const MELODY_ARC = {
  // Major 9th lyrical arcs (semitones from tonic major root)
  majA_rain: [
    [0, 2, 16, 4, 0.86], [0, 8, 14, 3, 0.8], [0, 12, 12, 4, 0.84],
    [1, 4, 11, 5, 0.82], [1, 11, 7, 4, 0.74],
    [2, 2, 9, 4, 0.84], [2, 8, 12, 3, 0.86], [2, 12, 14, 4, 0.9],
    [3, 4, 12, 6, 0.82],
    [4, 2, 17, 4, 0.9], [4, 8, 16, 3, 0.84], [4, 12, 14, 4, 0.82],
    [5, 3, 12, 4, 0.84], [5, 10, 9, 5, 0.78],
    [6, 2, 14, 3, 0.86], [6, 7, 16, 4, 0.9], [6, 13, 14, 3, 0.8],
    [7, 2, 12, 8, 0.85],
  ],
  majB_rain: [
    [0, 0, 17, 6, 0.92], [0, 8, 19, 4, 0.94], [0, 13, 16, 3, 0.84],
    [1, 2, 14, 6, 0.86], [1, 10, 12, 4, 0.8],
    [2, 0, 16, 5, 0.9], [2, 7, 19, 5, 0.95], [2, 14, 21, 2, 0.86],
    [3, 2, 19, 8, 0.88],
    [4, 2, 17, 4, 0.88], [4, 8, 16, 4, 0.86], [4, 13, 14, 3, 0.82],
    [5, 2, 12, 5, 0.84], [5, 10, 14, 5, 0.86],
    [6, 0, 16, 6, 0.92], [6, 8, 14, 4, 0.84],
    [7, 2, 12, 10, 0.86],
  ],
  majBridge_16: [
    // First 8 bars: reflective minor-leaning jazz solo
    [0, 2, 12, 5, 0.82], [0, 10, 14, 4, 0.85],
    [1, 2, 16, 4, 0.88], [1, 8, 15, 4, 0.84], [1, 13, 12, 3, 0.78],
    [2, 0, 14, 6, 0.86], [2, 10, 9, 4, 0.78],
    [3, 4, 11, 7, 0.84],
    [4, 2, 12, 4, 0.86], [4, 8, 16, 4, 0.9], [4, 14, 17, 2, 0.85],
    [5, 2, 19, 6, 0.92], [5, 10, 16, 4, 0.84],
    [6, 2, 14, 5, 0.86], [6, 9, 12, 5, 0.82],
    [7, 2, 11, 8, 0.84],
    // Second 8 bars: climbing answer + smooth dominant turnaround
    [8, 0, 16, 4, 0.9], [8, 6, 19, 5, 0.94], [8, 13, 21, 3, 0.88],
    [9, 2, 19, 5, 0.9], [9, 10, 17, 5, 0.86],
    [10, 2, 16, 4, 0.88], [10, 8, 14, 4, 0.84], [10, 14, 16, 2, 0.8],
    [11, 2, 14, 8, 0.86],
    [12, 0, 17, 5, 0.92], [12, 8, 16, 4, 0.88], [12, 13, 14, 3, 0.82],
    [13, 2, 12, 6, 0.86], [13, 10, 14, 4, 0.84],
    [14, 2, 16, 4, 0.9], [14, 8, 14, 4, 0.85],
    [15, 2, 11, 6, 0.82], [15, 10, 12, 5, 0.86],
  ],

  majA_sunset: [
    [0, 1, 14, 4, 0.86], [0, 7, 16, 5, 0.9],
    [1, 2, 12, 4, 0.82], [1, 9, 10, 5, 0.78],
    [2, 0, 12, 4, 0.84], [2, 6, 14, 4, 0.88], [2, 12, 16, 4, 0.9],
    [3, 4, 14, 7, 0.84],
    [4, 2, 19, 4, 0.92], [4, 8, 16, 4, 0.86], [4, 14, 14, 2, 0.8],
    [5, 2, 12, 5, 0.84], [5, 10, 14, 4, 0.82],
    [6, 1, 17, 5, 0.9], [6, 8, 16, 4, 0.86], [6, 13, 14, 3, 0.82],
    [7, 2, 12, 9, 0.86],
  ],
  majB_sunset: [
    [0, 2, 17, 5, 0.92], [0, 9, 19, 5, 0.94],
    [1, 2, 16, 5, 0.88], [1, 10, 14, 4, 0.82],
    [2, 2, 12, 4, 0.84], [2, 8, 14, 4, 0.88], [2, 13, 16, 3, 0.9],
    [3, 0, 19, 8, 0.92],
    [4, 2, 21, 5, 0.94], [4, 9, 19, 4, 0.88], [4, 14, 17, 2, 0.84],
    [5, 2, 16, 6, 0.88], [5, 11, 14, 4, 0.82],
    [6, 2, 12, 4, 0.86], [6, 8, 16, 5, 0.9],
    [7, 2, 14, 8, 0.85],
  ],

  majA_sunny: [
    [0, 2, 16, 3, 0.88], [0, 6, 19, 4, 0.92], [0, 12, 16, 3, 0.82],
    [1, 2, 14, 5, 0.84], [1, 10, 11, 4, 0.78],
    [2, 2, 12, 4, 0.86], [2, 8, 14, 3, 0.86], [2, 12, 16, 4, 0.9],
    [3, 4, 14, 6, 0.84],
    [4, 0, 19, 5, 0.92], [4, 7, 21, 4, 0.94], [4, 13, 19, 3, 0.86],
    [5, 2, 16, 5, 0.88], [5, 10, 14, 4, 0.82],
    [6, 2, 12, 4, 0.86], [6, 8, 14, 4, 0.88], [6, 13, 16, 3, 0.84],
    [7, 2, 12, 8, 0.86],
  ],
  majB_sunny: [
    [0, 0, 19, 4, 0.92], [0, 6, 21, 5, 0.95], [0, 13, 19, 3, 0.86],
    [1, 2, 17, 5, 0.9], [1, 10, 16, 4, 0.86],
    [2, 2, 14, 4, 0.86], [2, 8, 16, 4, 0.9], [2, 13, 19, 3, 0.92],
    [3, 2, 16, 8, 0.88],
    [4, 2, 17, 4, 0.9], [4, 8, 19, 4, 0.92], [4, 13, 16, 3, 0.86],
    [5, 2, 14, 6, 0.86], [5, 11, 12, 4, 0.82],
    [6, 0, 16, 5, 0.9], [6, 7, 14, 5, 0.86],
    [7, 2, 12, 9, 0.86],
  ],

  // Minor 9th / Dorian chill arcs (semitones from tonic minor root)
  minA_night: [
    [0, 2, 15, 5, 0.88], [0, 10, 14, 4, 0.82],
    [1, 2, 12, 5, 0.84], [1, 10, 10, 4, 0.78],
    [2, 0, 12, 4, 0.84], [2, 6, 15, 5, 0.9], [2, 13, 17, 3, 0.86],
    [3, 2, 14, 8, 0.84],
    [4, 2, 19, 5, 0.92], [4, 9, 17, 4, 0.86], [4, 14, 15, 2, 0.82],
    [5, 2, 14, 5, 0.86], [5, 10, 12, 4, 0.8],
    [6, 2, 15, 4, 0.88], [6, 8, 14, 4, 0.84], [6, 13, 10, 3, 0.78],
    [7, 2, 12, 9, 0.86],
  ],
  minB_night: [
    [0, 0, 17, 5, 0.92], [0, 7, 19, 5, 0.95], [0, 14, 17, 2, 0.86],
    [1, 2, 15, 6, 0.9], [1, 10, 14, 4, 0.84],
    [2, 2, 19, 5, 0.94], [2, 9, 22, 4, 0.94], [2, 14, 19, 2, 0.86],
    [3, 2, 17, 8, 0.88],
    [4, 2, 15, 4, 0.88], [4, 8, 17, 4, 0.9], [4, 13, 15, 3, 0.84],
    [5, 2, 14, 6, 0.86], [5, 10, 12, 4, 0.82],
    [6, 0, 15, 5, 0.9], [6, 8, 14, 4, 0.85],
    [7, 2, 11, 8, 0.84],
  ],
  minBridge_16: [
    [0, 2, 17, 5, 0.88], [0, 10, 15, 4, 0.84],
    [1, 2, 14, 6, 0.86], [1, 11, 12, 4, 0.8],
    [2, 0, 15, 5, 0.88], [2, 8, 19, 5, 0.92],
    [3, 2, 17, 8, 0.86],
    [4, 2, 15, 4, 0.86], [4, 8, 14, 4, 0.84], [4, 13, 12, 3, 0.8],
    [5, 2, 11, 6, 0.84], [5, 10, 14, 5, 0.86],
    [6, 2, 15, 5, 0.88], [6, 9, 12, 5, 0.84],
    [7, 4, 14, 7, 0.84],
    [8, 0, 19, 5, 0.92], [8, 7, 22, 5, 0.95], [8, 14, 19, 2, 0.86],
    [9, 2, 17, 5, 0.9], [9, 10, 15, 5, 0.86],
    [10, 2, 14, 4, 0.86], [10, 8, 15, 4, 0.88], [10, 13, 17, 3, 0.86],
    [11, 2, 15, 8, 0.88],
    [12, 0, 17, 5, 0.9], [12, 8, 15, 4, 0.86], [12, 13, 14, 3, 0.82],
    [13, 2, 12, 5, 0.84], [13, 10, 11, 5, 0.84],
    [14, 2, 14, 4, 0.88], [14, 8, 15, 4, 0.86],
    [15, 2, 11, 6, 0.82], [15, 10, 12, 5, 0.86],
  ],

  minA_tea: [
    [0, 0, 19, 4, 0.88], [0, 6, 15, 4, 0.84], [0, 12, 14, 3, 0.82],
    [1, 2, 17, 6, 0.88], [1, 11, 15, 4, 0.82],
    [2, 2, 12, 4, 0.84], [2, 8, 14, 4, 0.86], [2, 13, 15, 3, 0.86],
    [3, 2, 11, 8, 0.84],
    [4, 2, 12, 4, 0.86], [4, 8, 15, 5, 0.9], [4, 14, 17, 2, 0.84],
    [5, 2, 19, 6, 0.92], [5, 10, 15, 4, 0.84],
    [6, 2, 14, 4, 0.86], [6, 8, 12, 4, 0.82], [6, 13, 11, 3, 0.8],
    [7, 2, 12, 8, 0.86],
  ],
  minB_tea: [
    [0, 2, 17, 5, 0.9], [0, 9, 19, 5, 0.94],
    [1, 2, 20, 5, 0.94], [1, 10, 19, 4, 0.88],
    [2, 0, 15, 5, 0.88], [2, 7, 17, 5, 0.9], [2, 14, 15, 2, 0.84],
    [3, 2, 14, 8, 0.86],
    [4, 2, 15, 4, 0.88], [4, 8, 17, 5, 0.9], [4, 14, 19, 2, 0.86],
    [5, 2, 17, 5, 0.88], [5, 10, 15, 4, 0.84],
    [6, 2, 14, 5, 0.86], [6, 9, 12, 4, 0.82],
    [7, 2, 11, 9, 0.84],
  ],

  // Delicate high-register counter-melody sparkle motifs (8 bars, very sparse!)
  counterMaj: [
    [0, 10, 24, 3, 0.45],
    [1, 14, 23, 2, 0.42],
    [2, 10, 21, 4, 0.46],
    [3, 12, 19, 4, 0.44],
    [4, 10, 24, 3, 0.48],
    [5, 12, 21, 4, 0.45],
    [6, 10, 23, 3, 0.48],
    [7, 8, 24, 6, 0.46],
  ],
  counterMin: [
    [0, 10, 22, 3, 0.45],
    [1, 12, 19, 4, 0.44],
    [2, 10, 24, 3, 0.46],
    [3, 12, 23, 4, 0.44],
    [4, 10, 22, 4, 0.48],
    [5, 12, 19, 4, 0.45],
    [6, 10, 20, 3, 0.46],
    [7, 8, 19, 6, 0.46],
  ],
};

/**
 * 8 handcrafted chill lo-fi hip-hop themes, each with full A, B, and Bridge sections,
 * distinct 8-bar chord progressions, dramatic low-HP modal reharmonizations, multi-bar
 * composed melodies (8 bars for A & B, 16-bar solo for Bridge), and counter-melodies.
 */
export const LOFI_THEMES = Object.freeze([
  // 1. PAPER RAIN (F major — 74 BPM — Rainy Window Rhodes & Flute Bridge)
  Object.freeze({
    id: 'paper_rain',
    name: 'Paper Rain',
    vibe: 'Rainy Window Rhodes',
    bpm: 74,
    swing: 0.14,
    keysVoice: 'rhodes',
    bassVoice: 'sub_sine',
    leadVoice: 'rhodes_bell',
    secondaryLeadVoice: 'jazz_flute',
    counterVoice: 'kalimba',
    vinylLevel: 0.24,
    tapeWobbleCents: 6,
    sections: Object.freeze({
      A: Object.freeze({
        chords: makeProg([
          [5, 'maj9'], [4, 'min7'], [2, 'min9'], [0, 'maj9'],
          [10, 'maj9'], [9, 'min7'], [7, 'min9'], [0, 'dom13'],
        ]),
        dramaticChords: makeProg([
          [5, 'min9'], [4, 'm7b5'], [2, 'min9'], [9, 'min9'],
          [10, 'min9'], [9, 'm7b5'], [7, 'min9'], [0, 'dom7alt'],
        ]),
        melody: makePhrase(65, MELODY_ARC.majA_rain),
        counter: makePhrase(65, MELODY_ARC.counterMaj),
      }),
      B: Object.freeze({
        chords: makeProg([
          [10, 'maj9'], [0, 'dom13'], [9, 'min9'], [2, 'min9'],
          [7, 'min9'], [0, 'dom13'], [5, 'maj9'], [5, 'maj7s11'],
        ]),
        dramaticChords: makeProg([
          [10, 'min9'], [0, 'dom7alt'], [9, 'min9'], [2, 'min9'],
          [7, 'm7b5'], [0, 'dom7alt'], [5, 'min9'], [0, 'dom7sus4'],
        ]),
        melody: makePhrase(65, MELODY_ARC.majB_rain),
        counter: makePhrase(65, MELODY_ARC.counterMaj),
      }),
      bridge: Object.freeze({
        chords: makeProg([
          [2, 'min9'], [11, 'm7b5'], [10, 'maj9'], [9, 'dom7alt'],
          [2, 'min9'], [7, 'dom13'], [7, 'min9'], [0, 'dom7sus4'],
        ]),
        dramaticChords: makeProg([
          [2, 'min9'], [11, 'm7b5'], [10, 'min9'], [9, 'dom7alt'],
          [2, 'min9'], [7, 'min9'], [4, 'm7b5'], [0, 'dom7alt'],
        ]),
        melody: makePhrase(65, MELODY_ARC.majBridge_16),
        counter: makePhrase(65, MELODY_ARC.counterMaj),
      }),
    }),
    drums: Object.freeze({
      kick: [1, 0, 0, 0, 0, 0, 0, 0.55, 0, 0, 0.85, 0, 0, 0, 0, 0],
      chorusKick: [1, 0, 0, 0.38, 0, 0, 0, 0.62, 0, 0, 0.9, 0, 0, 0, 0.42, 0],
      snare: [0, 0, 0, 0, 0.85, 0, 0, 0, 0, 0, 0, 0, 0.9, 0, 0, 0.25],
      hat: [0.55, 0, 0.4, 0, 0.5, 0, 0.45, 0, 0.55, 0, 0.4, 0, 0.5, 0, 0.45, 0],
      ghostHat: [0, 0.22, 0, 0.28, 0, 0.22, 0, 0.3, 0, 0.24, 0, 0.28, 0, 0.22, 0, 0.34],
    }),
  }),

  // 2. ORIGAMI SUNSET (Eb major — 78 BPM — Golden-Hour Wurlitzer & Muted Horn)
  Object.freeze({
    id: 'origami_sunset',
    name: 'Origami Sunset',
    vibe: 'Golden-Hour Jazz-Hop',
    bpm: 78,
    swing: 0.16,
    keysVoice: 'wurlitzer',
    bassVoice: 'upright',
    leadVoice: 'muted_horn',
    secondaryLeadVoice: 'rhodes_bell',
    counterVoice: 'rhodes_bell',
    vinylLevel: 0.20,
    tapeWobbleCents: 7,
    sections: Object.freeze({
      A: Object.freeze({
        chords: makeProg([
          [3, 'maj9'], [0, 'min9'], [5, 'min9'], [10, 'dom13'],
          [3, 'maj9'], [7, 'min7'], [8, 'maj9'], [10, 'dom7sus4'],
        ]),
        dramaticChords: makeProg([
          [0, 'min9'], [8, 'maj9'], [5, 'min9'], [7, 'dom7alt'],
          [0, 'min9'], [2, 'm7b5'], [5, 'min9'], [10, 'dom7alt'],
        ]),
        melody: makePhrase(63, MELODY_ARC.majA_sunset),
        counter: makePhrase(63, MELODY_ARC.counterMaj),
      }),
      B: Object.freeze({
        chords: makeProg([
          [8, 'maj9'], [7, 'min7'], [5, 'min9'], [3, 'maj9'],
          [8, 'maj9'], [10, 'dom13'], [0, 'min9'], [10, 'dom13'],
        ]),
        dramaticChords: makeProg([
          [8, 'min9'], [7, 'm7b5'], [5, 'min9'], [0, 'min9'],
          [8, 'maj9'], [2, 'm7b5'], [0, 'min9'], [7, 'dom7alt'],
        ]),
        melody: makePhrase(63, MELODY_ARC.majB_sunset),
        counter: makePhrase(63, MELODY_ARC.counterMaj),
      }),
      bridge: Object.freeze({
        chords: makeProg([
          [0, 'min9'], [8, 'maj9'], [2, 'm7b5'], [7, 'dom7alt'],
          [0, 'min9'], [5, 'min9'], [8, 'maj7s11'], [10, 'dom7sus4'],
        ]),
        dramaticChords: makeProg([
          [0, 'min9'], [8, 'min9'], [2, 'm7b5'], [7, 'dom7alt'],
          [5, 'min9'], [2, 'm7b5'], [7, 'dom7alt'], [10, 'dom7sus4'],
        ]),
        melody: makePhrase(63, MELODY_ARC.majBridge_16),
        counter: makePhrase(63, MELODY_ARC.counterMaj),
      }),
    }),
    drums: Object.freeze({
      kick: [1, 0, 0, 0, 0, 0, 0.5, 0, 0, 0.8, 0, 0, 0, 0, 0.45, 0],
      chorusKick: [1, 0, 0, 0.35, 0, 0, 0.58, 0, 0, 0.85, 0, 0, 0, 0.4, 0.48, 0],
      snare: [0, 0, 0, 0, 0.9, 0, 0, 0.2, 0, 0, 0, 0, 0.88, 0, 0, 0],
      hat: [0.5, 0, 0.35, 0, 0.55, 0, 0.38, 0, 0.5, 0, 0.36, 0, 0.55, 0, 0.42, 0],
      ghostHat: [0, 0.26, 0, 0.22, 0, 0.28, 0, 0.25, 0, 0.26, 0, 0.32, 0, 0.22, 0, 0.3],
    }),
  }),

  // 3. CARDBOARD CAFÉ (C major — 72 BPM — Felt Piano Boom-Bap & Airy Flute)
  Object.freeze({
    id: 'cardboard_cafe',
    name: 'Cardboard Café',
    vibe: 'Felt Piano Boom-Bap',
    bpm: 72,
    swing: 0.13,
    keysVoice: 'felt_piano',
    bassVoice: 'upright',
    leadVoice: 'jazz_flute',
    secondaryLeadVoice: 'muted_horn',
    counterVoice: 'rhodes_bell',
    vinylLevel: 0.22,
    tapeWobbleCents: 5,
    sections: Object.freeze({
      A: Object.freeze({
        chords: makeProg([
          [2, 'min9'], [7, 'dom13'], [0, 'maj9'], [9, 'min9'],
          [2, 'min9'], [7, 'dom7sus4'], [4, 'min9'], [9, 'dom7alt'],
        ]),
        dramaticChords: makeProg([
          [2, 'min9'], [10, 'maj9'], [4, 'm7b5'], [9, 'dom7alt'],
          [2, 'min9'], [5, 'min9'], [4, 'm7b5'], [9, 'dom7alt'],
        ]),
        melody: makePhrase(60, MELODY_ARC.majA_rain),
        counter: makePhrase(60, MELODY_ARC.counterMaj),
      }),
      B: Object.freeze({
        chords: makeProg([
          [5, 'maj9'], [4, 'min7'], [2, 'min9'], [0, 'maj9'],
          [5, 'maj9'], [7, 'dom13'], [9, 'min9'], [7, 'dom7sus4'],
        ]),
        dramaticChords: makeProg([
          [5, 'min9'], [4, 'm7b5'], [2, 'min9'], [9, 'min9'],
          [5, 'min9'], [7, 'dom7alt'], [9, 'min9'], [7, 'dom7alt'],
        ]),
        melody: makePhrase(60, MELODY_ARC.majB_sunset),
        counter: makePhrase(60, MELODY_ARC.counterMaj),
      }),
      bridge: Object.freeze({
        chords: makeProg([
          [9, 'min9'], [5, 'maj9'], [2, 'min9'], [4, 'dom7alt'],
          [9, 'min9'], [2, 'dom13'], [2, 'min9'], [7, 'dom13'],
        ]),
        dramaticChords: makeProg([
          [9, 'min9'], [5, 'min9'], [2, 'm7b5'], [4, 'dom7alt'],
          [9, 'min9'], [2, 'm7b5'], [5, 'min9'], [7, 'dom7alt'],
        ]),
        melody: makePhrase(60, MELODY_ARC.majBridge_16),
        counter: makePhrase(60, MELODY_ARC.counterMaj),
      }),
    }),
    drums: Object.freeze({
      kick: [1, 0, 0, 0.35, 0, 0, 0, 0, 0.85, 0, 0, 0.5, 0, 0, 0, 0],
      chorusKick: [1, 0, 0, 0.42, 0, 0, 0.48, 0, 0.88, 0, 0, 0.55, 0, 0, 0.35, 0],
      snare: [0, 0, 0, 0, 0.88, 0, 0, 0, 0, 0, 0, 0, 0.88, 0, 0.22, 0],
      hat: [0.48, 0, 0.42, 0, 0.5, 0, 0.42, 0, 0.48, 0, 0.42, 0, 0.5, 0, 0.46, 0],
      ghostHat: [0, 0.2, 0, 0.25, 0, 0.2, 0, 0.3, 0, 0.22, 0, 0.26, 0, 0.24, 0, 0.32],
    }),
  }),

  // 4. MIDNIGHT DESK (C minor — 70 BPM — Late-Night Rhodes & Kalimba)
  Object.freeze({
    id: 'midnight_desk',
    name: 'Midnight Desk',
    vibe: 'Late-Night Study Tape',
    bpm: 70,
    swing: 0.15,
    keysVoice: 'rhodes',
    bassVoice: 'sub_sine',
    leadVoice: 'kalimba',
    secondaryLeadVoice: 'jazz_flute',
    counterVoice: 'rhodes_bell',
    vinylLevel: 0.28,
    tapeWobbleCents: 9,
    sections: Object.freeze({
      A: Object.freeze({
        chords: makeProg([
          [0, 'min9'], [8, 'maj9'], [5, 'min9'], [7, 'dom7alt'],
          [0, 'min9'], [3, 'maj9'], [2, 'm7b5'], [7, 'dom7sus4'],
        ]),
        dramaticChords: makeProg([
          [0, 'min9'], [11, 'm7b5'], [8, 'maj9'], [7, 'dom7alt'],
          [5, 'min9'], [2, 'm7b5'], [8, 'min9'], [7, 'dom7alt'],
        ]),
        melody: makePhrase(60, MELODY_ARC.minA_night),
        counter: makePhrase(60, MELODY_ARC.counterMin),
      }),
      B: Object.freeze({
        chords: makeProg([
          [8, 'maj9'], [10, 'dom13'], [3, 'maj9'], [0, 'min9'],
          [5, 'min9'], [7, 'min7'], [8, 'maj9'], [7, 'dom7alt'],
        ]),
        dramaticChords: makeProg([
          [8, 'maj9'], [2, 'm7b5'], [0, 'min9'], [5, 'min9'],
          [2, 'm7b5'], [7, 'dom7alt'], [8, 'min9'], [7, 'dom7alt'],
        ]),
        melody: makePhrase(60, MELODY_ARC.minB_night),
        counter: makePhrase(60, MELODY_ARC.counterMin),
      }),
      bridge: Object.freeze({
        chords: makeProg([
          [5, 'min9'], [10, 'dom13'], [3, 'maj9'], [8, 'maj9'],
          [2, 'm7b5'], [7, 'dom7alt'], [0, 'min9'], [7, 'dom7sus4'],
        ]),
        dramaticChords: makeProg([
          [5, 'min9'], [2, 'm7b5'], [0, 'min9'], [8, 'min9'],
          [2, 'm7b5'], [7, 'dom7alt'], [0, 'min9'], [7, 'dom7alt'],
        ]),
        melody: makePhrase(60, MELODY_ARC.minBridge_16),
        counter: makePhrase(60, MELODY_ARC.counterMin),
      }),
    }),
    drums: Object.freeze({
      kick: [1, 0, 0, 0, 0, 0, 0, 0.65, 0, 0, 0.75, 0, 0, 0, 0.4, 0],
      chorusKick: [1, 0, 0, 0.35, 0, 0, 0, 0.7, 0, 0, 0.84, 0, 0, 0.38, 0.45, 0],
      snare: [0, 0, 0, 0, 0.82, 0, 0, 0, 0, 0, 0, 0, 0.85, 0, 0, 0],
      hat: [0.45, 0, 0.34, 0, 0.48, 0, 0.36, 0, 0.45, 0, 0.36, 0, 0.48, 0, 0.4, 0],
      ghostHat: [0, 0.24, 0, 0.26, 0, 0.2, 0, 0.28, 0, 0.24, 0, 0.3, 0, 0.22, 0, 0.32],
    }),
  }),

  // 5. AUTUMN COLLAGE (G major — 80 BPM — Warm Nylon Guitar & Airy Flute)
  Object.freeze({
    id: 'autumn_collage',
    name: 'Autumn Collage',
    vibe: 'Warm Nylon & Flute',
    bpm: 80,
    swing: 0.11,
    keysVoice: 'nylon_pluck',
    bassVoice: 'muted_bass',
    leadVoice: 'jazz_flute',
    secondaryLeadVoice: 'kalimba',
    counterVoice: 'kalimba',
    vinylLevel: 0.18,
    tapeWobbleCents: 5,
    sections: Object.freeze({
      A: Object.freeze({
        chords: makeProg([
          [7, 'maj9'], [6, 'min7'], [4, 'min9'], [2, 'maj9'],
          [0, 'maj9'], [11, 'min7'], [9, 'min9'], [2, 'dom13'],
        ]),
        dramaticChords: makeProg([
          [4, 'min9'], [0, 'maj9'], [9, 'min9'], [11, 'dom7alt'],
          [4, 'min9'], [6, 'm7b5'], [9, 'min9'], [2, 'dom7alt'],
        ]),
        melody: makePhrase(67, MELODY_ARC.majA_sunny),
        counter: makePhrase(67, MELODY_ARC.counterMaj),
      }),
      B: Object.freeze({
        chords: makeProg([
          [0, 'maj9'], [2, 'dom13'], [11, 'min9'], [4, 'min9'],
          [9, 'min9'], [2, 'dom13'], [7, 'maj9'], [7, 'maj7s11'],
        ]),
        dramaticChords: makeProg([
          [0, 'min9'], [2, 'dom7alt'], [11, 'min9'], [4, 'min9'],
          [9, 'm7b5'], [2, 'dom7alt'], [4, 'min9'], [11, 'dom7sus4'],
        ]),
        melody: makePhrase(67, MELODY_ARC.majB_sunny),
        counter: makePhrase(67, MELODY_ARC.counterMaj),
      }),
      bridge: Object.freeze({
        chords: makeProg([
          [4, 'min9'], [0, 'maj9'], [9, 'min9'], [11, 'dom7alt'],
          [4, 'min9'], [9, 'dom13'], [9, 'min9'], [2, 'dom7sus4'],
        ]),
        dramaticChords: makeProg([
          [4, 'min9'], [0, 'min9'], [6, 'm7b5'], [11, 'dom7alt'],
          [4, 'min9'], [9, 'min9'], [6, 'm7b5'], [2, 'dom7alt'],
        ]),
        melody: makePhrase(67, MELODY_ARC.majBridge_16),
        counter: makePhrase(67, MELODY_ARC.counterMaj),
      }),
    }),
    drums: Object.freeze({
      kick: [1, 0, 0, 0, 0, 0, 0.6, 0, 0, 0, 0.85, 0, 0, 0, 0, 0],
      chorusKick: [1, 0, 0, 0.4, 0, 0, 0.64, 0, 0, 0.45, 0.88, 0, 0, 0, 0.38, 0],
      snare: [0, 0, 0, 0, 0.84, 0, 0, 0, 0, 0.2, 0, 0, 0.86, 0, 0, 0],
      hat: [0.52, 0, 0.38, 0, 0.52, 0, 0.4, 0, 0.52, 0, 0.38, 0, 0.52, 0, 0.44, 0],
      ghostHat: [0, 0.24, 0, 0.24, 0, 0.24, 0, 0.28, 0, 0.24, 0, 0.28, 0, 0.24, 0, 0.3],
    }),
  }),

  // 6. INKWELL DRIFT (B minor — 68 BPM — Dusty Tape Vibraphone & Horn Solo)
  Object.freeze({
    id: 'inkwell_drift',
    name: 'Inkwell Drift',
    vibe: 'Dusty Tape Vibraphone',
    bpm: 68,
    swing: 0.18,
    keysVoice: 'vibraphone',
    bassVoice: 'sub_sine',
    leadVoice: 'rhodes_bell',
    secondaryLeadVoice: 'muted_horn',
    counterVoice: 'kalimba',
    vinylLevel: 0.26,
    tapeWobbleCents: 10,
    sections: Object.freeze({
      A: Object.freeze({
        chords: makeProg([
          [11, 'min9'], [7, 'maj9'], [4, 'min9'], [6, 'min9'],
          [11, 'min9'], [2, 'maj9'], [1, 'm7b5'], [6, 'dom7alt'],
        ]),
        dramaticChords: makeProg([
          [11, 'min9'], [4, 'min9'], [1, 'm7b5'], [6, 'dom7alt'],
          [7, 'min9'], [4, 'min9'], [1, 'm7b5'], [6, 'dom7alt'],
        ]),
        melody: makePhrase(59, MELODY_ARC.minA_night),
        counter: makePhrase(59, MELODY_ARC.counterMin),
      }),
      B: Object.freeze({
        chords: makeProg([
          [7, 'maj9'], [9, 'dom13'], [2, 'maj9'], [11, 'min9'],
          [4, 'min9'], [6, 'min7'], [7, 'maj9'], [6, 'dom7sus4'],
        ]),
        dramaticChords: makeProg([
          [7, 'min9'], [1, 'm7b5'], [11, 'min9'], [4, 'min9'],
          [1, 'm7b5'], [6, 'dom7alt'], [7, 'min9'], [6, 'dom7alt'],
        ]),
        melody: makePhrase(59, MELODY_ARC.minB_tea),
        counter: makePhrase(59, MELODY_ARC.counterMin),
      }),
      bridge: Object.freeze({
        chords: makeProg([
          [4, 'min9'], [9, 'dom13'], [2, 'maj9'], [7, 'maj9'],
          [1, 'm7b5'], [6, 'dom7alt'], [11, 'min9'], [6, 'dom7sus4'],
        ]),
        dramaticChords: makeProg([
          [4, 'min9'], [1, 'm7b5'], [11, 'min9'], [7, 'min9'],
          [1, 'm7b5'], [6, 'dom7alt'], [11, 'min9'], [6, 'dom7alt'],
        ]),
        melody: makePhrase(59, MELODY_ARC.minBridge_16),
        counter: makePhrase(59, MELODY_ARC.counterMin),
      }),
    }),
    drums: Object.freeze({
      kick: [1, 0, 0, 0, 0, 0, 0, 0.5, 0, 0, 0.8, 0, 0, 0.35, 0, 0],
      chorusKick: [1, 0, 0, 0.35, 0, 0, 0, 0.58, 0, 0, 0.86, 0, 0, 0.42, 0.35, 0],
      snare: [0, 0, 0, 0, 0.8, 0, 0, 0, 0, 0, 0, 0, 0.84, 0, 0, 0.18],
      hat: [0.46, 0, 0.34, 0, 0.46, 0, 0.38, 0, 0.46, 0, 0.34, 0, 0.46, 0, 0.4, 0],
      ghostHat: [0, 0.22, 0, 0.28, 0, 0.2, 0, 0.3, 0, 0.22, 0, 0.28, 0, 0.2, 0, 0.34],
    }),
  }),

  // 7. MEADOW TAPE (D major — 82 BPM — Sunny Chillhop Pocket & Rhodes Bell)
  Object.freeze({
    id: 'meadow_tape',
    name: 'Meadow Tape',
    vibe: 'Sunny Chillhop Pocket',
    bpm: 82,
    swing: 0.12,
    keysVoice: 'wurlitzer',
    bassVoice: 'muted_bass',
    leadVoice: 'kalimba',
    secondaryLeadVoice: 'rhodes_bell',
    counterVoice: 'rhodes_bell',
    vinylLevel: 0.18,
    tapeWobbleCents: 6,
    sections: Object.freeze({
      A: Object.freeze({
        chords: makeProg([
          [2, 'maj9'], [11, 'min9'], [7, 'maj9'], [9, 'dom13'],
          [2, 'maj9'], [6, 'min7'], [4, 'min9'], [9, 'dom7sus4'],
        ]),
        dramaticChords: makeProg([
          [11, 'min9'], [7, 'min9'], [4, 'min9'], [9, 'dom7sus4'],
          [11, 'min9'], [1, 'm7b5'], [4, 'min9'], [9, 'dom7alt'],
        ]),
        melody: makePhrase(62, MELODY_ARC.majA_sunny),
        counter: makePhrase(62, MELODY_ARC.counterMaj),
      }),
      B: Object.freeze({
        chords: makeProg([
          [7, 'maj9'], [9, 'dom13'], [6, 'min9'], [11, 'min9'],
          [4, 'min9'], [9, 'dom13'], [2, 'maj9'], [2, 'maj7s11'],
        ]),
        dramaticChords: makeProg([
          [7, 'min9'], [9, 'dom7alt'], [6, 'm7b5'], [11, 'min9'],
          [4, 'min9'], [9, 'dom7alt'], [11, 'min9'], [9, 'dom7sus4'],
        ]),
        melody: makePhrase(62, MELODY_ARC.majB_rain),
        counter: makePhrase(62, MELODY_ARC.counterMaj),
      }),
      bridge: Object.freeze({
        chords: makeProg([
          [11, 'min9'], [7, 'maj9'], [4, 'min9'], [6, 'dom7alt'],
          [11, 'min9'], [4, 'dom13'], [4, 'min9'], [9, 'dom7sus4'],
        ]),
        dramaticChords: makeProg([
          [11, 'min9'], [7, 'min9'], [1, 'm7b5'], [6, 'dom7alt'],
          [11, 'min9'], [4, 'min9'], [1, 'm7b5'], [9, 'dom7alt'],
        ]),
        melody: makePhrase(62, MELODY_ARC.majBridge_16),
        counter: makePhrase(62, MELODY_ARC.counterMaj),
      }),
    }),
    drums: Object.freeze({
      kick: [1, 0, 0, 0.4, 0, 0, 0, 0, 0.9, 0, 0.55, 0, 0, 0, 0, 0],
      chorusKick: [1, 0, 0, 0.45, 0, 0, 0.45, 0, 0.92, 0, 0.6, 0, 0, 0, 0.4, 0],
      snare: [0, 0, 0, 0, 0.88, 0, 0, 0, 0, 0, 0, 0, 0.9, 0, 0, 0.22],
      hat: [0.54, 0, 0.4, 0, 0.54, 0, 0.42, 0, 0.54, 0, 0.4, 0, 0.54, 0, 0.45, 0],
      ghostHat: [0, 0.25, 0, 0.25, 0, 0.26, 0, 0.3, 0, 0.24, 0, 0.3, 0, 0.24, 0, 0.32],
    }),
  }),

  // 8. SCISSORS & TEA (A minor — 75 BPM — Cozy Felt Piano, Muted Horn & Kalimba)
  Object.freeze({
    id: 'scissors_and_tea',
    name: 'Scissors & Tea',
    vibe: 'Cozy Piano & Muted Horn',
    bpm: 75,
    swing: 0.14,
    keysVoice: 'felt_piano',
    bassVoice: 'sub_sine',
    leadVoice: 'muted_horn',
    secondaryLeadVoice: 'kalimba',
    counterVoice: 'rhodes_bell',
    vinylLevel: 0.23,
    tapeWobbleCents: 7,
    sections: Object.freeze({
      A: Object.freeze({
        chords: makeProg([
          [9, 'min9'], [2, 'min9'], [5, 'maj9'], [4, 'dom7sus4'],
          [9, 'min9'], [0, 'maj9'], [11, 'm7b5'], [4, 'dom7alt'],
        ]),
        dramaticChords: makeProg([
          [9, 'min9'], [5, 'min9'], [2, 'm7b5'], [4, 'dom7alt'],
          [9, 'min9'], [11, 'm7b5'], [2, 'min9'], [4, 'dom7alt'],
        ]),
        melody: makePhrase(57, MELODY_ARC.minA_tea),
        counter: makePhrase(57, MELODY_ARC.counterMin),
      }),
      B: Object.freeze({
        chords: makeProg([
          [5, 'maj9'], [7, 'dom13'], [0, 'maj9'], [9, 'min9'],
          [2, 'min9'], [4, 'min7'], [5, 'maj9'], [4, 'dom7sus4'],
        ]),
        dramaticChords: makeProg([
          [5, 'min9'], [11, 'm7b5'], [9, 'min9'], [2, 'min9'],
          [11, 'm7b5'], [4, 'dom7alt'], [5, 'min9'], [4, 'dom7alt'],
        ]),
        melody: makePhrase(57, MELODY_ARC.minB_tea),
        counter: makePhrase(57, MELODY_ARC.counterMin),
      }),
      bridge: Object.freeze({
        chords: makeProg([
          [2, 'min9'], [7, 'dom13'], [0, 'maj9'], [5, 'maj9'],
          [11, 'm7b5'], [4, 'dom7alt'], [9, 'min9'], [4, 'dom7sus4'],
        ]),
        dramaticChords: makeProg([
          [2, 'min9'], [11, 'm7b5'], [9, 'min9'], [5, 'min9'],
          [11, 'm7b5'], [4, 'dom7alt'], [9, 'min9'], [4, 'dom7alt'],
        ]),
        melody: makePhrase(57, MELODY_ARC.minBridge_16),
        counter: makePhrase(57, MELODY_ARC.counterMin),
      }),
    }),
    drums: Object.freeze({
      kick: [1, 0, 0, 0, 0, 0, 0.55, 0, 0, 0.8, 0, 0, 0, 0, 0.35, 0],
      chorusKick: [1, 0, 0, 0.35, 0, 0, 0.62, 0, 0, 0.85, 0, 0, 0, 0.36, 0.42, 0],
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

/**
 * Computes the total duration (in seconds) of one complete 104-bar arrangement of `theme`.
 */
export function getLofiSongDurationSec(theme) {
  const bpm = theme?.bpm || 74;
  return (TOTAL_SONG_BARS * 4 * 60) / bpm;
}

/**
 * Resolves the active song section (`intro`, `A1`, `A2`, `B1`, `breakdown`, `bridge`, `B3`, `outro`, etc.)
 * and bar index inside that section for any global song bar `songBar` (`0..TOTAL_SONG_BARS-1`).
 */
export function resolveSongPosition(songBar) {
  const wrapped = ((songBar % TOTAL_SONG_BARS) + TOTAL_SONG_BARS) % TOTAL_SONG_BARS;
  let cursor = 0;
  for (let i = 0; i < LOFI_SONG_ARRANGEMENT.length; i++) {
    const sec = LOFI_SONG_ARRANGEMENT[i];
    if (wrapped < cursor + sec.bars) {
      return {
        sectionIndex: i,
        section: sec,
        barInSection: wrapped - cursor,
        songBar: wrapped,
      };
    }
    cursor += sec.bars;
  }
  const last = LOFI_SONG_ARRANGEMENT[0];
  return { sectionIndex: 0, section: last, barInSection: 0, songBar: 0 };
}

/**
 * Selects the chord for the given section part (`A`, `B`, `bridge`) and bar index (`0..7`),
 * cross-blending smoothly into `dramaticChords` when a team is low on health.
 */
export function selectChordForBar(theme, barIndex, drama, partKey = 'A') {
  const sec = theme.sections?.[partKey] || theme.sections.A;
  const len = sec.chords.length;
  const idx = ((barIndex % len) + len) % len;
  if (drama >= LOFI_MOOD_CONFIG.DRAMATIC_CHORD_FULL_THRESHOLD) {
    return sec.dramaticChords[idx];
  }
  if (drama >= LOFI_MOOD_CONFIG.DRAMATIC_CHORD_PARTIAL_THRESHOLD && idx >= Math.floor(len / 2)) {
    return sec.dramaticChords[idx];
  }
  return sec.chords[idx];
}

function clamp01(v) {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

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

  const aliveRatios = teamHealthRatios.filter((r) => Number.isFinite(r) && r > 0);
  let imbalance = 0;
  let lowestRatio = 1;
  if (aliveRatios.length >= 2) {
    const maxR = Math.max(...aliveRatios);
    const minR = Math.min(...aliveRatios);
    lowestRatio = minR;
    imbalance = clamp01((maxR - minR) / Math.max(0.25, maxR));
  } else if (aliveRatios.length === 1) {
    lowestRatio = aliveRatios[0];
    imbalance = 0.25;
  }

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

  const surgeContrib = clamp01(currentDamageSurge) * LOFI_MOOD_CONFIG.DAMAGE_INTENSITY_WEIGHT;
  const targetIntensity = clamp01(
    LOFI_MOOD_CONFIG.BALANCED_BASE_INTENSITY +
      imbalance * LOFI_MOOD_CONFIG.IMBALANCE_INTENSITY_GAIN +
      surgeContrib +
      targetDrama * 0.18
  );

  return { targetIntensity, targetDrama, targetPauseDuck };
}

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

export function stepLofiMoodState(state, snapshot, dt) {
  const safeDt = Math.max(0, Math.min(0.25, dt || 0));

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
