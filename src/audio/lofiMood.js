'use strict';

/**
 * Pure Procedural Lo-Fi Hip-Hop Song Structure, Theme Catalog & Adaptive Mood Engine.
 * Zero DOM / Web Audio dependencies so every theme, multi-section arrangement (104 bars),
 * 8-bar chord progression, multi-bar melody, and adaptive mood state is deterministically testable.
 */

import { JAZZ_QUOTATIONS, THEME_MELODIES, getThemeQuotationIds } from './jazzMelodies.js';

export { JAZZ_QUOTATIONS, getThemeQuotationIds };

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

const K = LOFI_SECTION_KIND;

// [id, label, kind, part, bars, drumMode, bassLevel, leadMode, counterLevel, padFloor, chordComp, useSecondaryLead]
export const LOFI_SONG_ARRANGEMENT = Object.freeze(
  [
    ['intro', 'Intro', K.INTRO, 'A', 8, 'intro_build', 0.72, 'sparse', 0, 0.14, false, false],
    ['A1', 'Verse A', K.A, 'A', 8, 'full', 1.0, 'main', 0, 0.0, false, false],
    ['A2', 'Verse A2', K.A, 'A', 8, 'full', 1.0, 'main', 0.65, 0.08, true, false],
    ['B1', 'Chorus B', K.B, 'B', 8, 'chorus', 1.08, 'main', 0.45, 0.22, true, false],
    ['A3', 'Verse A', K.A, 'A', 8, 'full', 0.96, 'ornament', 0.5, 0.06, false, false],
    ['breakdown', 'Tape Break', K.BREAKDOWN, 'A', 8, 'breakdown', 0.85, 'sparse', 0.72, 0.28, false, true],
    ['B2', 'Chorus B', K.B, 'B', 8, 'chorus', 1.08, 'main', 0.8, 0.24, true, false],
    ['bridge', 'Bridge Solo', K.BRIDGE, 'bridge', 16, 'halftime', 0.95, 'solo', 0.35, 0.36, true, true],
    ['A4', 'Verse A', K.A, 'A', 8, 'reentry', 0.94, 'main', 0.42, 0.12, false, false],
    ['B3', 'Finale B', K.B, 'B', 16, 'chorus', 1.1, 'main', 0.92, 0.3, true, false],
    ['outro', 'Outro', K.OUTRO, 'A', 8, 'outro_fade', 0.7, 'sparse', 0.4, 0.18, false, false],
  ].map(([id, label, kind, part, bars, drumMode, bassLevel, leadMode, counterLevel, padFloor, chordComp, useSecondaryLead]) =>
    Object.freeze({ id, label, kind, part, bars, drumMode, bassLevel, leadMode, counterLevel, padFloor, chordComp, useSecondaryLead })
  )
);

export const TOTAL_SONG_BARS = LOFI_SONG_ARRANGEMENT.reduce((acc, s) => acc + s.bars, 0);

export const LOFI_MOOD_CONFIG = Object.freeze({
  TITLE_INTENSITY: 0.16,
  TRAINING_INTENSITY: 0.22,
  BALANCED_BASE_INTENSITY: 0.20,
  IMBALANCE_INTENSITY_GAIN: 0.14,
  DAMAGE_SURGE_MINOR_THRESHOLD: 18,
  DAMAGE_SURGE_FULL_AMOUNT: 95,
  DAMAGE_SURGE_ELIM_BOOST: 0.30,
  DAMAGE_SURGE_DECAY_SEC: 22.0,
  DAMAGE_INTENSITY_WEIGHT: 0.56,
  DRAMA_HP_START_RATIO: 0.42,
  DRAMA_HP_CRITICAL_RATIO: 0.14,
  DRAMA_LAST_CHARACTER_BOOST: 0.22,
  DRAMA_SUDDEN_DEATH_BOOST: 0.24,
  DRAMA_URGENT_TIMER_SEC: 8,
  DRAMA_URGENT_TIMER_BOOST: 0.12,
  INTENSITY_RISE_TAU_SEC: 2.2,
  INTENSITY_FALL_TAU_SEC: 5.5,
  DRAMA_RISE_TAU_SEC: 3.4,
  DRAMA_FALL_TAU_SEC: 5.0,
  PAUSE_DUCK_TAU_SEC: 0.25,
  FILTER_CHILL_HZ: 1580,
  FILTER_INTENSE_HZ: 2780,
  FILTER_DRAMA_WARM_SHIFT_HZ: -280,
  FILTER_PAUSED_HZ: 760,
  TEMPO_MAX_LIFT_RATIO: 0.035,
  PAD_DRAMA_THRESHOLD: 0.14,
  DRAMATIC_CHORD_PARTIAL_THRESHOLD: 0.34,
  DRAMATIC_CHORD_FULL_THRESHOLD: 0.68,
});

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

function buildChord(rootPc, quality) {
  const pc = ((rootPc % 12) + 12) % 12;
  const bass = pc >= 11 ? 24 + pc : 36 + pc;
  const chordRoot = pc <= 3 ? 48 + pc : 48 + pc - (pc >= 9 ? 12 : 0);
  const intervals = CHORD_INTERVALS[quality] || CHORD_INTERVALS.min9;
  const notes = intervals
    .map((iv) => {
      let n = chordRoot + iv;
      while (n < 48) n += 12;
      while (n > 72) n -= 12;
      return n;
    })
    .sort((a, b) => a - b);
  return Object.freeze({ bass, notes: Object.freeze(notes) });
}

function parseProg(spec) {
  return Object.freeze(
    spec.trim().split(/\s+/).map((tok) => {
      const [pc, q] = tok.split(':');
      return buildChord(+pc, q);
    })
  );
}

function mkTheme(id, name, vibe, bpm, swing, voices, vinylLevel, tapeWobbleCents, progs, drums) {
  const [keysVoice, bassVoice, leadVoice, secondaryLeadVoice, counterVoice] = voices;
  const mel = THEME_MELODIES[id];
  const mkSec = (key, [ch, dr]) =>
    Object.freeze({ chords: parseProg(ch), dramaticChords: parseProg(dr), melody: mel[key], counter: mel.counter });
  const [kick, chorusKick, snare, hat, ghostHat] = drums;
  return Object.freeze({
    id, name, vibe, bpm, swing, keysVoice, bassVoice, leadVoice, secondaryLeadVoice, counterVoice, vinylLevel, tapeWobbleCents,
    sections: Object.freeze({ A: mkSec('A', progs.A), B: mkSec('B', progs.B), bridge: mkSec('bridge', progs.bridge) }),
    drums: Object.freeze({ kick, chorusKick, snare, hat, ghostHat }),
  });
}

export const LOFI_THEMES = Object.freeze([
  mkTheme(
    'paper_rain', 'Paper Rain', 'Rainy Window Rhodes', 74, 0.14,
    ['rhodes', 'sub_sine', 'rhodes_bell', 'jazz_flute', 'kalimba'], 0.24, 6,
    {
      A: ['5:maj9 4:min7 2:min9 0:maj9 10:maj9 9:min7 7:min9 0:dom13', '5:min9 4:m7b5 2:min9 9:min9 10:min9 9:m7b5 7:min9 0:dom7alt'],
      B: ['10:maj9 0:dom13 9:min9 2:min9 7:min9 0:dom13 5:maj9 5:maj7s11', '10:min9 0:dom7alt 9:min9 2:min9 7:m7b5 0:dom7alt 5:min9 0:dom7sus4'],
      bridge: ['2:min9 11:m7b5 10:maj9 9:dom7alt 2:min9 7:dom13 7:min9 0:dom7sus4', '2:min9 11:m7b5 10:min9 9:dom7alt 2:min9 7:min9 4:m7b5 0:dom7alt'],
    },
    [
      [1, 0, 0, 0, 0, 0, 0, 0.55, 0, 0, 0.85, 0, 0, 0, 0, 0],
      [1, 0, 0, 0.38, 0, 0, 0, 0.62, 0, 0, 0.9, 0, 0, 0, 0.42, 0],
      [0, 0, 0, 0, 0.85, 0, 0, 0, 0, 0, 0, 0, 0.9, 0, 0, 0.25],
      [0.55, 0, 0.4, 0, 0.5, 0, 0.45, 0, 0.55, 0, 0.4, 0, 0.5, 0, 0.45, 0],
      [0, 0.22, 0, 0.28, 0, 0.22, 0, 0.3, 0, 0.24, 0, 0.28, 0, 0.22, 0, 0.34],
    ]
  ),
  mkTheme(
    'origami_sunset', 'Origami Sunset', 'Golden-Hour Jazz-Hop', 78, 0.16,
    ['wurlitzer', 'upright', 'muted_horn', 'rhodes_bell', 'rhodes_bell'], 0.20, 7,
    {
      A: ['3:maj9 0:min9 5:min9 10:dom13 3:maj9 7:min7 8:maj9 10:dom7sus4', '0:min9 8:maj9 5:min9 7:dom7alt 0:min9 2:m7b5 5:min9 10:dom7alt'],
      B: ['8:maj9 7:min7 5:min9 3:maj9 8:maj9 10:dom13 0:min9 10:dom13', '8:min9 7:m7b5 5:min9 0:min9 8:maj9 2:m7b5 0:min9 7:dom7alt'],
      bridge: ['0:min9 8:maj9 2:m7b5 7:dom7alt 0:min9 5:min9 8:maj7s11 10:dom7sus4', '0:min9 8:min9 2:m7b5 7:dom7alt 5:min9 2:m7b5 7:dom7alt 10:dom7sus4'],
    },
    [
      [1, 0, 0, 0, 0, 0, 0.5, 0, 0, 0.8, 0, 0, 0, 0, 0.45, 0],
      [1, 0, 0, 0.35, 0, 0, 0.58, 0, 0, 0.85, 0, 0, 0, 0.4, 0.48, 0],
      [0, 0, 0, 0, 0.9, 0, 0, 0.2, 0, 0, 0, 0, 0.88, 0, 0, 0],
      [0.5, 0, 0.35, 0, 0.55, 0, 0.38, 0, 0.5, 0, 0.36, 0, 0.55, 0, 0.42, 0],
      [0, 0.26, 0, 0.22, 0, 0.28, 0, 0.25, 0, 0.26, 0, 0.32, 0, 0.22, 0, 0.3],
    ]
  ),
  mkTheme(
    'cardboard_cafe', 'Cardboard Café', 'Felt Piano Boom-Bap', 72, 0.13,
    ['felt_piano', 'upright', 'jazz_flute', 'muted_horn', 'rhodes_bell'], 0.22, 5,
    {
      A: ['2:min9 7:dom13 0:maj9 9:min9 2:min9 7:dom7sus4 4:min9 9:dom7alt', '2:min9 10:maj9 4:m7b5 9:dom7alt 2:min9 5:min9 4:m7b5 9:dom7alt'],
      B: ['5:maj9 4:min7 2:min9 0:maj9 5:maj9 7:dom13 9:min9 7:dom7sus4', '5:min9 4:m7b5 2:min9 9:min9 5:min9 7:dom7alt 9:min9 7:dom7alt'],
      bridge: ['9:min9 5:maj9 2:min9 4:dom7alt 9:min9 2:dom13 2:min9 7:dom13', '9:min9 5:min9 2:m7b5 4:dom7alt 9:min9 2:m7b5 5:min9 7:dom7alt'],
    },
    [
      [1, 0, 0, 0.35, 0, 0, 0, 0, 0.85, 0, 0, 0.5, 0, 0, 0, 0],
      [1, 0, 0, 0.42, 0, 0, 0.48, 0, 0.88, 0, 0, 0.55, 0, 0, 0.35, 0],
      [0, 0, 0, 0, 0.88, 0, 0, 0, 0, 0, 0, 0, 0.88, 0, 0.22, 0],
      [0.48, 0, 0.42, 0, 0.5, 0, 0.42, 0, 0.48, 0, 0.42, 0, 0.5, 0, 0.46, 0],
      [0, 0.2, 0, 0.25, 0, 0.2, 0, 0.3, 0, 0.22, 0, 0.26, 0, 0.24, 0, 0.32],
    ]
  ),
  mkTheme(
    'midnight_desk', 'Midnight Desk', 'Late-Night Study Tape', 70, 0.15,
    ['rhodes', 'sub_sine', 'kalimba', 'jazz_flute', 'rhodes_bell'], 0.28, 9,
    {
      A: ['0:min9 8:maj9 5:min9 7:dom7alt 0:min9 3:maj9 2:m7b5 7:dom7sus4', '0:min9 11:m7b5 8:maj9 7:dom7alt 5:min9 2:m7b5 8:min9 7:dom7alt'],
      B: ['8:maj9 10:dom13 3:maj9 0:min9 5:min9 7:min7 8:maj9 7:dom7alt', '8:maj9 2:m7b5 0:min9 5:min9 2:m7b5 7:dom7alt 8:min9 7:dom7alt'],
      bridge: ['5:min9 10:dom13 3:maj9 8:maj9 2:m7b5 7:dom7alt 0:min9 7:dom7sus4', '5:min9 2:m7b5 0:min9 8:min9 2:m7b5 7:dom7alt 0:min9 7:dom7alt'],
    },
    [
      [1, 0, 0, 0, 0, 0, 0, 0.65, 0, 0, 0.75, 0, 0, 0, 0.4, 0],
      [1, 0, 0, 0.35, 0, 0, 0, 0.7, 0, 0, 0.84, 0, 0, 0.38, 0.45, 0],
      [0, 0, 0, 0, 0.82, 0, 0, 0, 0, 0, 0, 0, 0.85, 0, 0, 0],
      [0.45, 0, 0.34, 0, 0.48, 0, 0.36, 0, 0.45, 0, 0.36, 0, 0.48, 0, 0.4, 0],
      [0, 0.24, 0, 0.26, 0, 0.2, 0, 0.28, 0, 0.24, 0, 0.3, 0, 0.22, 0, 0.32],
    ]
  ),
  mkTheme(
    'autumn_collage', 'Autumn Collage', 'Warm Nylon & Flute', 80, 0.11,
    ['nylon_pluck', 'muted_bass', 'jazz_flute', 'kalimba', 'kalimba'], 0.18, 5,
    {
      A: ['7:maj9 6:min7 4:min9 2:maj9 0:maj9 11:min7 9:min9 2:dom13', '4:min9 0:maj9 9:min9 11:dom7alt 4:min9 6:m7b5 9:min9 2:dom7alt'],
      B: ['0:maj9 2:dom13 11:min9 4:min9 9:min9 2:dom13 7:maj9 7:maj7s11', '0:min9 2:dom7alt 11:min9 4:min9 9:m7b5 2:dom7alt 4:min9 11:dom7sus4'],
      bridge: ['4:min9 0:maj9 9:min9 11:dom7alt 4:min9 9:dom13 9:min9 2:dom7sus4', '4:min9 0:min9 6:m7b5 11:dom7alt 4:min9 9:min9 6:m7b5 2:dom7alt'],
    },
    [
      [1, 0, 0, 0, 0, 0, 0.6, 0, 0, 0, 0.85, 0, 0, 0, 0, 0],
      [1, 0, 0, 0.4, 0, 0, 0.64, 0, 0, 0.45, 0.88, 0, 0, 0, 0.38, 0],
      [0, 0, 0, 0, 0.84, 0, 0, 0, 0, 0.2, 0, 0, 0.86, 0, 0, 0],
      [0.52, 0, 0.38, 0, 0.52, 0, 0.4, 0, 0.52, 0, 0.38, 0, 0.52, 0, 0.44, 0],
      [0, 0.24, 0, 0.24, 0, 0.24, 0, 0.28, 0, 0.24, 0, 0.28, 0, 0.24, 0, 0.3],
    ]
  ),
  mkTheme(
    'inkwell_drift', 'Inkwell Drift', 'Dusty Tape Vibraphone', 68, 0.18,
    ['vibraphone', 'sub_sine', 'rhodes_bell', 'muted_horn', 'kalimba'], 0.26, 10,
    {
      A: ['11:min9 7:maj9 4:min9 6:min9 11:min9 2:maj9 1:m7b5 6:dom7alt', '11:min9 4:min9 1:m7b5 6:dom7alt 7:min9 4:min9 1:m7b5 6:dom7alt'],
      B: ['7:maj9 9:dom13 2:maj9 11:min9 4:min9 6:min7 7:maj9 6:dom7sus4', '7:min9 1:m7b5 11:min9 4:min9 1:m7b5 6:dom7alt 7:min9 6:dom7alt'],
      bridge: ['4:min9 9:dom13 2:maj9 7:maj9 1:m7b5 6:dom7alt 11:min9 6:dom7sus4', '4:min9 1:m7b5 11:min9 7:min9 1:m7b5 6:dom7alt 11:min9 6:dom7alt'],
    },
    [
      [1, 0, 0, 0, 0, 0, 0, 0.5, 0, 0, 0.8, 0, 0, 0.35, 0, 0],
      [1, 0, 0, 0.35, 0, 0, 0, 0.58, 0, 0, 0.86, 0, 0, 0.42, 0.35, 0],
      [0, 0, 0, 0, 0.8, 0, 0, 0, 0, 0, 0, 0, 0.84, 0, 0, 0.18],
      [0.46, 0, 0.34, 0, 0.46, 0, 0.38, 0, 0.46, 0, 0.34, 0, 0.46, 0, 0.4, 0],
      [0, 0.22, 0, 0.28, 0, 0.2, 0, 0.3, 0, 0.22, 0, 0.28, 0, 0.2, 0, 0.34],
    ]
  ),
  mkTheme(
    'meadow_tape', 'Meadow Tape', 'Sunny Chillhop Pocket', 82, 0.12,
    ['wurlitzer', 'muted_bass', 'kalimba', 'rhodes_bell', 'rhodes_bell'], 0.18, 6,
    {
      A: ['2:maj9 11:min9 7:maj9 9:dom13 2:maj9 6:min7 4:min9 9:dom7sus4', '11:min9 7:min9 4:min9 9:dom7sus4 11:min9 1:m7b5 4:min9 9:dom7alt'],
      B: ['7:maj9 9:dom13 6:min9 11:min9 4:min9 9:dom13 2:maj9 2:maj7s11', '7:min9 9:dom7alt 6:m7b5 11:min9 4:min9 9:dom7alt 11:min9 9:dom7sus4'],
      bridge: ['11:min9 7:maj9 4:min9 6:dom7alt 11:min9 4:dom13 4:min9 9:dom7sus4', '11:min9 7:min9 1:m7b5 6:dom7alt 11:min9 4:min9 1:m7b5 9:dom7alt'],
    },
    [
      [1, 0, 0, 0.4, 0, 0, 0, 0, 0.9, 0, 0.55, 0, 0, 0, 0, 0],
      [1, 0, 0, 0.45, 0, 0, 0.45, 0, 0.92, 0, 0.6, 0, 0, 0, 0.4, 0],
      [0, 0, 0, 0, 0.88, 0, 0, 0, 0, 0, 0, 0, 0.9, 0, 0, 0.22],
      [0.54, 0, 0.4, 0, 0.54, 0, 0.42, 0, 0.54, 0, 0.4, 0, 0.54, 0, 0.45, 0],
      [0, 0.25, 0, 0.25, 0, 0.26, 0, 0.3, 0, 0.24, 0, 0.3, 0, 0.24, 0, 0.32],
    ]
  ),
  mkTheme(
    'scissors_and_tea', 'Scissors & Tea', 'Cozy Piano & Muted Horn', 75, 0.14,
    ['felt_piano', 'sub_sine', 'muted_horn', 'kalimba', 'rhodes_bell'], 0.23, 7,
    {
      A: ['9:min9 2:min9 5:maj9 4:dom7sus4 9:min9 0:maj9 11:m7b5 4:dom7alt', '9:min9 5:min9 2:m7b5 4:dom7alt 9:min9 11:m7b5 2:min9 4:dom7alt'],
      B: ['5:maj9 7:dom13 0:maj9 9:min9 2:min9 4:min7 5:maj9 4:dom7sus4', '5:min9 11:m7b5 9:min9 2:min9 11:m7b5 4:dom7alt 5:min9 4:dom7alt'],
      bridge: ['2:min9 7:dom13 0:maj9 5:maj9 11:m7b5 4:dom7alt 9:min9 4:dom7sus4', '2:min9 11:m7b5 9:min9 5:min9 11:m7b5 4:dom7alt 9:min9 4:dom7alt'],
    },
    [
      [1, 0, 0, 0, 0, 0, 0.55, 0, 0, 0.8, 0, 0, 0, 0, 0.35, 0],
      [1, 0, 0, 0.35, 0, 0, 0.62, 0, 0, 0.85, 0, 0, 0, 0.36, 0.42, 0],
      [0, 0, 0, 0, 0.85, 0, 0, 0, 0, 0, 0, 0, 0.86, 0, 0, 0],
      [0.5, 0, 0.38, 0, 0.5, 0, 0.4, 0, 0.5, 0, 0.38, 0, 0.5, 0, 0.42, 0],
      [0, 0.22, 0, 0.26, 0, 0.22, 0, 0.28, 0, 0.24, 0, 0.28, 0, 0.22, 0, 0.3],
    ]
  ),
]);

export function getLofiThemeById(themeId) {
  return LOFI_THEMES.find((t) => t.id === themeId) || LOFI_THEMES[0];
}

export function midiToFreq(midi) {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

export function getLofiSongDurationSec(theme) {
  return (TOTAL_SONG_BARS * 4 * 60) / (theme?.bpm || 74);
}

export function resolveSongPosition(songBar) {
  const wrapped = ((songBar % TOTAL_SONG_BARS) + TOTAL_SONG_BARS) % TOTAL_SONG_BARS;
  let cursor = 0;
  for (let i = 0; i < LOFI_SONG_ARRANGEMENT.length; i++) {
    const sec = LOFI_SONG_ARRANGEMENT[i];
    if (wrapped < cursor + sec.bars) {
      return { sectionIndex: i, section: sec, barInSection: wrapped - cursor, songBar: wrapped };
    }
    cursor += sec.bars;
  }
  return { sectionIndex: 0, section: LOFI_SONG_ARRANGEMENT[0], barInSection: 0, songBar: 0 };
}

export function selectChordForBar(theme, barIndex, drama, partKey = 'A') {
  const sec = theme.sections?.[partKey] || theme.sections.A;
  const len = sec.chords.length;
  const idx = ((barIndex % len) + len) % len;
  const useDrama =
    drama >= LOFI_MOOD_CONFIG.DRAMATIC_CHORD_FULL_THRESHOLD ||
    (drama >= LOFI_MOOD_CONFIG.DRAMATIC_CHORD_PARTIAL_THRESHOLD && idx >= Math.floor(len / 2));
  return useDrama ? sec.dramaticChords[idx] : sec.chords[idx];
}

export const CHORD_ARTICULATION = Object.freeze({
  BLOCK: 'block',
  LUSH_ROLL: 'lush_roll',
  ARP_UP: 'arp_up',
  ARP_WAVE: 'arp_wave',
  ARP_DOWN: 'arp_down',
});

export const CHORD_ARPEGGIO_PATTERNS = Object.freeze({
  [CHORD_ARTICULATION.ARP_UP]: Object.freeze([[0, 0, 7, 0.92], [3, 1, 6, 0.84], [6, 2, 6, 0.88], [10, 3, 6, 0.92], [14, 4, 5, 0.86]]),
  [CHORD_ARTICULATION.ARP_WAVE]: Object.freeze([[0, 0, 6, 0.9], [2, 2, 5, 0.84], [6, 4, 6, 0.94], [9, 3, 5, 0.82], [12, 2, 4, 0.84], [14, 1, 5, 0.78]]),
  [CHORD_ARTICULATION.ARP_DOWN]: Object.freeze([[0, 4, 6, 0.92], [3, 3, 6, 0.86], [7, 2, 5, 0.84], [10, 1, 6, 0.88], [14, 3, 5, 0.82]]),
});

const ARP_CYCLE = Object.freeze([CHORD_ARTICULATION.ARP_UP, CHORD_ARTICULATION.ARP_WAVE, CHORD_ARTICULATION.ARP_DOWN]);

export function selectChordArticulation(section, barInSection, songBar, themeIndex = 0) {
  const kind = section?.kind || K.A;
  const pickArp = () => ARP_CYCLE[(songBar + themeIndex) % ARP_CYCLE.length];
  if (kind === K.INTRO) return barInSection === 0 || barInSection === 4 ? CHORD_ARTICULATION.LUSH_ROLL : barInSection === 2 || barInSection === 6 ? pickArp() : CHORD_ARTICULATION.BLOCK;
  if (kind === K.BREAKDOWN) return barInSection === 0 || barInSection === 4 ? CHORD_ARTICULATION.LUSH_ROLL : barInSection === 2 || barInSection === 5 || barInSection === 7 ? pickArp() : CHORD_ARTICULATION.BLOCK;
  if (kind === K.BRIDGE) return barInSection === 0 || barInSection === 8 ? CHORD_ARTICULATION.LUSH_ROLL : (barInSection === 3 || barInSection === 7 || barInSection === 11 || barInSection === 14) ? pickArp() : CHORD_ARTICULATION.BLOCK;
  if (kind === K.OUTRO) return barInSection === 0 || barInSection === 4 ? CHORD_ARTICULATION.LUSH_ROLL : barInSection === 2 || barInSection === 6 ? CHORD_ARTICULATION.ARP_DOWN : CHORD_ARTICULATION.BLOCK;
  if (kind === K.B) return section?.id === 'B3' && barInSection === 8 ? CHORD_ARTICULATION.LUSH_ROLL : barInSection % 8 === 3 || barInSection % 8 === 7 ? pickArp() : CHORD_ARTICULATION.BLOCK;
  if (barInSection === 3 && (section?.id === 'A2' || section?.id === 'A4')) return CHORD_ARTICULATION.LUSH_ROLL;
  return barInSection === 7 || (barInSection === 5 && (songBar + themeIndex) % 2 === 0) ? pickArp() : CHORD_ARTICULATION.BLOCK;
}

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);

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
    matchRunning = false, isPaused = false, isTraining = false, isEditor = false, gameOver = false,
    teamHealthRatios = [], lowestTeamAliveCount = 4, suddenDeathActive = false, turnTimer = 45,
  } = snapshot;
  const C = LOFI_MOOD_CONFIG;
  const targetPauseDuck = isPaused ? 1 : 0;
  if (!matchRunning || isEditor || gameOver) return { targetIntensity: C.TITLE_INTENSITY, targetDrama: 0, targetPauseDuck };
  if (isTraining) return { targetIntensity: clamp01(C.TRAINING_INTENSITY + clamp01(currentDamageSurge) * 0.35), targetDrama: 0, targetPauseDuck };

  const aliveRatios = teamHealthRatios.filter((r) => Number.isFinite(r) && r > 0);
  let imbalance = 0;
  let lowestRatio = 1;
  if (aliveRatios.length >= 2) {
    const maxR = Math.max(...aliveRatios);
    lowestRatio = Math.min(...aliveRatios);
    imbalance = clamp01((maxR - lowestRatio) / Math.max(0.25, maxR));
  } else if (aliveRatios.length === 1) {
    lowestRatio = aliveRatios[0];
    imbalance = 0.25;
  }

  const hpDrama = lowestRatio < C.DRAMA_HP_START_RATIO
    ? clamp01((C.DRAMA_HP_START_RATIO - lowestRatio) / Math.max(0.01, C.DRAMA_HP_START_RATIO - C.DRAMA_HP_CRITICAL_RATIO))
    : 0;
  const targetDrama = clamp01(
    hpDrama * 0.85 +
      (lowestTeamAliveCount === 1 && lowestRatio <= 0.36 ? C.DRAMA_LAST_CHARACTER_BOOST : 0) +
      (suddenDeathActive ? C.DRAMA_SUDDEN_DEATH_BOOST : 0) +
      (turnTimer > 0 && turnTimer <= C.DRAMA_URGENT_TIMER_SEC ? C.DRAMA_URGENT_TIMER_BOOST : 0)
  );
  const targetIntensity = clamp01(
    C.BALANCED_BASE_INTENSITY + imbalance * C.IMBALANCE_INTENSITY_GAIN + clamp01(currentDamageSurge) * C.DAMAGE_INTENSITY_WEIGHT + targetDrama * 0.18
  );
  return { targetIntensity, targetDrama, targetPauseDuck };
}

export function applyDamageToLofiSurge(currentSurge, damageAmount, isElimination = false) {
  const C = LOFI_MOOD_CONFIG;
  const dmg = Math.max(0, damageAmount || 0);
  let boost = dmg >= C.DAMAGE_SURGE_MINOR_THRESHOLD
    ? clamp01(dmg / C.DAMAGE_SURGE_FULL_AMOUNT) * 0.85
    : dmg > 0 ? (dmg / C.DAMAGE_SURGE_MINOR_THRESHOLD) * 0.12 : 0;
  if (isElimination) boost += C.DAMAGE_SURGE_ELIM_BOOST;
  return clamp01((currentSurge || 0) + boost);
}

export function stepLofiMoodState(state, snapshot, dt) {
  const C = LOFI_MOOD_CONFIG;
  const safeDt = Math.max(0, Math.min(0.25, dt || 0));
  let damageSurge = state.damageSurge || 0;
  if (!snapshot?.isPaused && damageSurge > 0) {
    damageSurge *= Math.exp(-safeDt / C.DAMAGE_SURGE_DECAY_SEC);
    if (damageSurge < 0.004) damageSurge = 0;
  }

  const { targetIntensity, targetDrama, targetPauseDuck } = computeLofiMoodTarget(snapshot, damageSurge);
  const step = (cur, tgt, tau) => clamp01(cur + (tgt - cur) * (1 - Math.exp(-safeDt / tau)));
  const intensity = step(state.intensity, targetIntensity, targetIntensity > state.intensity ? C.INTENSITY_RISE_TAU_SEC : C.INTENSITY_FALL_TAU_SEC);
  const drama = step(state.drama, targetDrama, targetDrama > state.drama ? C.DRAMA_RISE_TAU_SEC : C.DRAMA_FALL_TAU_SEC);
  const pauseDuck = step(state.pauseDuck || 0, targetPauseDuck, C.PAUSE_DUCK_TAU_SEC);

  const activeFilterHz = C.FILTER_CHILL_HZ + intensity * (C.FILTER_INTENSE_HZ - C.FILTER_CHILL_HZ) + drama * C.FILTER_DRAMA_WARM_SHIFT_HZ;
  const filterHz = activeFilterHz + (C.FILTER_PAUSED_HZ - activeFilterHz) * pauseDuck;
  const [moodId, moodLabel] =
    drama >= 0.58 && intensity >= 0.52 ? [LOFI_MOOD_STATE.CLIMAX, 'Final Showdown'] :
    drama >= 0.42 ? [LOFI_MOOD_STATE.DRAMATIC, 'High Stakes'] :
    intensity >= 0.54 ? [LOFI_MOOD_STATE.HEATING_UP, 'Heating Up'] :
    intensity >= 0.34 ? [LOFI_MOOD_STATE.GROOVING, 'Steady Pocket'] :
    [LOFI_MOOD_STATE.CHILL, 'Chill Groove'];

  return {
    intensity, drama, damageSurge, pauseDuck, filterHz, moodId, moodLabel,
    drumDensity: clamp01(0.18 + intensity * 0.78),
    padLevel: drama > C.PAD_DRAMA_THRESHOLD ? clamp01((drama - C.PAD_DRAMA_THRESHOLD) / (1 - C.PAD_DRAMA_THRESHOLD)) : 0,
    leadDensity: clamp01(0.24 + intensity * 0.52 + drama * 0.22),
    bassMotion: clamp01(0.16 + intensity * 0.65 + drama * 0.16),
    tempoScale: 1 + intensity * C.TEMPO_MAX_LIFT_RATIO,
  };
}
