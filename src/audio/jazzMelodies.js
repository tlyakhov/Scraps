'use strict';

/**
 * Syncopated Lyrical Lo-Fi Jazz Melodies & 24 Jazz Standard Musical Quotations.
 *
 * Compact declarative notation compiles at module load into the exact frozen
 * quotation, counter-melody, and per-theme (A, B, Bridge) melody structures:
 *  - Leaves Beat 1 (`step 0`) open across most bars so boom-bap drums and Rhodes breathe
 *  - Embeds 3 unique jazz-standard quotations per theme (24 total across 8 themes)
 */

function parseQuoteNotes(spec) {
  return Object.freeze(
    spec.split(';').map((tok) => {
      const p = tok.split(',');
      return Object.freeze([+p[0], +p[1], +p[2], +p[3], p[4] ? +p[4] : 0]);
    })
  );
}

/**
 * Parses compact bar-grouped melody notation (`"2:2,14,3,.86|5,12,2,.8 ..."`).
 * Each space-separated chunk is `<bar>:<note1>|<note2>...` where each note is
 * `step,semi,dur[,vel[,slide]]`.
 */
function parseBarTuples(spec) {
  const out = [];
  for (const group of spec.trim().split(/\s+/)) {
    const [barStr, notesStr] = group.split(':');
    const bar = +barStr;
    for (const tok of notesStr.split('|')) {
      const p = tok.split(',');
      out.push([bar, +p[0], +p[1], +p[2], p[3] !== undefined ? +p[3] : 0.86, p[4] ? +p[4] : 0]);
    }
  }
  return out;
}

const QUOTE_DEFS = [
  ['the_lick', 'The Lick', 'Traditional Jazz Vocabulary', 'minor', '0,0,2,.8;2,2,2,.86;4,3,2,.9;6,5,2,.95;8,2,5,.88;13,-2,2,.82;15,0,7,.94,-1'],
  ['take_five', 'Take Five Motif', 'Take Five (Paul Desmond)', 'minor', '0,-5,2,.74;2,0,2,.86;4,2,3,.9;7,3,2,.94;9,4,3,.98,-1;12,2,2,.86;14,0,4,.88;19,-5,6,.82'],
  ['autumn_leaves', 'Autumn Leaves Pickup', 'Autumn Leaves (Joseph Kosma)', 'major', '0,4,2,.74;2,5,2,.82;4,7,2,.88;6,12,10,.96,-1;19,2,2,.74;21,4,2,.82;23,5,2,.88;25,11,8,.92'],
  ['blue_bossa', 'Blue Bossa Sigh', 'Blue Bossa (Kenny Dorham)', 'minor', '0,7,6,.94,-1;7,5,2,.84;9,3,3,.88;12,2,2,.82;14,0,6,.9;21,-2,3,.8;24,0,6,.86'],
  ['so_what', 'So What Call & Answer', 'So What (Miles Davis)', 'minor', '0,2,2,.76;2,7,2,.84;4,9,2,.88;6,10,3,.92;9,12,2,.95;11,14,3,.96;14,12,3,.86;20,14,3,.92;23,12,6,.88'],
  ['all_the_things', 'All The Things Arc', 'All The Things You Are (Jerome Kern)', 'major', '0,12,7,.92,-1;9,11,6,.88;17,9,5,.88;23,7,3,.84;27,11,3,.92;30,12,7,.94'],
  ['fly_me_to_the_moon', 'Fly Me Cascade', 'Fly Me to the Moon (Bart Howard)', 'major', '0,12,3,.92;3,11,2,.84;5,9,2,.84;7,7,4,.88;11,5,3,.9;14,7,2,.82;16,9,2,.88;18,12,3,.95;21,11,7,.9'],
  ['misty', 'Misty Ballad Turn', 'Misty (Erroll Garner)', 'major', '0,16,6,.94,-1;7,12,3,.86;11,7,2,.78;13,9,2,.84;15,11,2,.88;17,12,4,.92;21,14,3,.94;24,12,6,.86'],
  ['girl_from_ipanema', 'Ipanema Bossa Sway', 'The Girl from Ipanema (Jobim)', 'major', '0,19,3,.92;3,16,3,.84;6,16,2,.82;8,14,5,.9;13,19,3,.94;16,16,3,.86;19,16,2,.82;21,14,6,.88'],
  ['in_a_sentimental_mood', 'Sentimental Line Cliche', 'In a Sentimental Mood (Duke Ellington)', 'minor', '0,12,5,.92;5,11,4,.88;9,10,4,.86;13,9,4,.9,-1;17,10,3,.88;20,12,7,.94'],
  ['watermelon_man', 'Watermelon Blues Hook', 'Watermelon Man (Herbie Hancock)', 'minor', '0,0,2,.84;2,3,3,.9;5,5,2,.92;7,6,4,.98,-1;11,5,2,.86;13,3,2,.84;15,0,6,.9'],
  ['cantaloupe_island', 'Cantaloupe Horn Hook', 'Cantaloupe Island (Herbie Hancock)', 'minor', '0,7,2,.8;2,12,4,.92;6,14,2,.9;8,15,5,.96,-1;13,14,2,.86;15,12,3,.86;19,7,6,.84'],
  ['round_midnight', 'Midnight Arpeggio Sigh', "'Round Midnight (Thelonious Monk)", 'minor', '0,-5,2,.76;2,0,2,.86;4,2,3,.9;7,3,5,.96,-1;12,2,2,.84;14,0,3,.84;17,-1,7,.88'],
  ['summertime', 'Summertime Lullaby', 'Summertime (George Gershwin)', 'minor', '0,7,4,.92,-1;5,3,4,.86;9,7,6,.94;15,5,2,.84;17,3,2,.86;19,5,2,.88;21,7,4,.92;25,3,3,.84;28,0,6,.88'],
  ['my_favorite_things', 'Favorite Things Chime', 'My Favorite Things (Coltrane / Rodgers)', 'minor', '0,0,3,.84;3,7,3,.94;6,7,3,.86;9,2,4,.9;13,0,2,.82;15,0,2,.84;17,7,4,.94;21,0,6,.88'],
  ['st_thomas', 'St. Thomas Calypso Bounce', 'St. Thomas (Sonny Rollins)', 'major', '0,7,2,.82;2,12,3,.94;5,11,2,.86;7,12,3,.94;10,9,3,.9;13,7,3,.86;16,5,2,.84;18,4,6,.88'],
  ['song_for_my_father', 'Song for My Father Hook', 'Song for My Father (Horace Silver)', 'minor', '0,7,2,.8;2,10,2,.88;4,12,2,.92;6,14,7,.98,-1;13,12,2,.88;15,10,2,.86;17,7,6,.88'],
  ['blue_monk', 'Blue Monk Chromatic Walk', 'Blue Monk (Thelonious Monk)', 'major', '0,4,2,.84;2,5,2,.88;4,6,3,.92;7,7,4,.96;11,9,2,.9;13,7,2,.84;15,4,6,.88'],
  ['moanin', "Moanin' Blues Call", "Moanin' (Bobby Timmons)", 'minor', '0,0,2,.82;2,3,2,.9;4,5,3,.94;7,6,2,.98,-1;9,5,2,.9;11,3,2,.86;13,0,2,.88;15,-2,2,.82;17,0,6,.92'],
  ['giant_steps_cell', 'Coltrane 1-2-3-5 Cell', 'Giant Steps Vocabulary (John Coltrane)', 'major', '0,0,2,.84;2,2,2,.88;4,4,3,.92;7,7,3,.96;10,9,2,.9;12,11,2,.94;14,12,6,.92'],
  ['georgia_sigh', 'Georgia Soul Sigh', 'Georgia on My Mind (Hoagy Carmichael)', 'major', '0,4,4,.88,-1;5,9,6,.96;11,7,4,.9;15,4,2,.84;17,2,3,.86;21,0,7,.88'],
  ['satin_doll', 'Satin Doll Step-Up', 'Satin Doll (Duke Ellington)', 'major', '0,9,2,.88;2,7,2,.8;4,9,3,.9;7,7,2,.82;9,9,4,.92;16,11,2,.92;18,9,3,.86;21,11,6,.96'],
  ['footprints', 'Footprints Modal Crest', 'Footprints (Wayne Shorter)', 'minor', '0,7,3,.86;3,12,3,.92;6,14,3,.94;9,15,5,.98,-1;14,12,3,.88;17,10,3,.86;21,7,6,.88'],
  ['cry_me_a_river_turn', 'Smoky Chromatic Turnaround', 'Cry Me a River (Arthur Hamilton)', 'major', '0,14,3,.94,-1;3,12,2,.88;5,11,2,.9;7,10,4,.94;11,9,3,.9;14,7,7,.88'],
];

/** @readonly */
export const JAZZ_QUOTATIONS = Object.freeze(
  Object.fromEntries(
    QUOTE_DEFS.map(([id, name, source, mode, raw]) => [
      id,
      Object.freeze({ id, name, source, mode, notes: parseQuoteNotes(raw) }),
    ])
  )
);

function expandQuotation(quoteId, startBar, startStep, transposeSemi = 0, totalBars = 8, velScale = 1.0) {
  const q = JAZZ_QUOTATIONS[quoteId];
  if (!q) return [];
  const baseAbsStep = startBar * 16 + startStep;
  const maxAbsStep = totalBars * 16;
  const out = [];
  for (let i = 0; i < q.notes.length; i++) {
    const [relStep, semi, dur, vel, slide = 0] = q.notes[i];
    const absStep = baseAbsStep + relStep;
    if (absStep < 0 || absStep >= maxAbsStep) continue;
    out.push([Math.floor(absStep / 16), absStep % 16, semi + transposeSemi, dur, Math.min(1.0, vel * velScale), slide, quoteId]);
  }
  return out;
}

/**
 * Compiles composed syncopated jazz phrase tuples + embedded jazz quotation placements into
 * a sorted, collision-free, immutable array of lead notes anchored on `rootLeadMidi`.
 */
export function buildLyricalSectionMelody(rootLeadMidi, phraseTuples, quotes = [], totalBars = 8) {
  const byAbsStep = new Map();
  for (let i = 0; i < phraseTuples.length; i++) {
    const [bar, step, semi, dur, vel = 0.86, slide = 0] = phraseTuples[i];
    byAbsStep.set(bar * 16 + step, { bar, step, note: rootLeadMidi + semi, dur, vel, slide, quoteId: null });
  }
  for (let q = 0; q < quotes.length; q++) {
    const { quoteId, bar, step, transpose = 0, velScale = 1.0 } = quotes[q];
    const qNotes = expandQuotation(quoteId, bar, step, transpose, totalBars, velScale);
    if (!qNotes.length) continue;
    const firstAbs = qNotes[0][0] * 16 + qNotes[0][1];
    const lastN = qNotes[qNotes.length - 1];
    const lastAbs = lastN[0] * 16 + lastN[1] + Math.max(1, lastN[3] - 1);
    for (const key of Array.from(byAbsStep.keys())) {
      if (key >= firstAbs && key <= lastAbs) byAbsStep.delete(key);
    }
    for (let i = 0; i < qNotes.length; i++) {
      const [nb, ns, semi, dur, vel, slide, qid] = qNotes[i];
      let midi = rootLeadMidi + semi;
      while (midi < 57) midi += 12;
      while (midi > 88) midi -= 12;
      byAbsStep.set(nb * 16 + ns, { bar: nb, step: ns, note: midi, dur, vel, slide, quoteId: qid });
    }
  }
  return Object.freeze(
    Array.from(byAbsStep.entries())
      .sort((a, b) => a[0] - b[0])
      .map(([, obj]) => Object.freeze(obj))
  );
}

/**
 * Compiles delicate syncopated counter-melody fills (tucked offbeat between lead phrases).
 */
export function buildCounterMelody(rootLeadMidi, tuples) {
  return Object.freeze(
    tuples.map(([bar, step, semi, dur, vel = 0.44]) =>
      Object.freeze({ bar, step, note: rootLeadMidi + semi, dur, vel, slide: 0, quoteId: null })
    )
  );
}

export const COUNTER_PATTERNS = Object.freeze({
  majorWarm: Object.freeze(parseBarTuples('0:11,23,2,.4|14,24,3,.44 1:10,21,3,.42|14,19,4,.4 2:11,24,2,.44|14,23,3,.42 3:10,19,3,.42|14,21,4,.44 4:11,26,2,.44|14,24,3,.46 5:10,21,3,.42|14,19,3,.4 6:11,23,2,.44|14,24,3,.46 7:10,19,6,.44').map((t) => t.slice(0, 5))),
  minorVelvet: Object.freeze(parseBarTuples('0:11,22,2,.4|14,19,3,.44 1:10,24,3,.42|14,22,4,.4 2:11,19,2,.42|14,22,3,.44 3:10,23,3,.42|14,19,4,.42 4:11,24,2,.44|14,22,3,.46 5:10,19,3,.42|14,17,3,.4 6:11,20,2,.44|14,19,3,.44 7:10,19,6,.44').map((t) => t.slice(0, 5))),
});

function mkSuite(root, counterKey, [specA, qA], [specB, qB], [specBr, qBr]) {
  const toQ = ([quoteId, bar, step, transpose = 0]) => [{ quoteId, bar, step, transpose, velScale: 1.0 }];
  return Object.freeze({
    A: buildLyricalSectionMelody(root, parseBarTuples(specA), toQ(qA), 8),
    B: buildLyricalSectionMelody(root, parseBarTuples(specB), toQ(qB), 8),
    bridge: buildLyricalSectionMelody(root, parseBarTuples(specBr), toQ(qBr), 16),
    counter: buildCounterMelody(root, COUNTER_PATTERNS[counterKey]),
  });
}

export const THEME_MELODIES = Object.freeze({
  paper_rain: mkSuite(
    65, 'majorWarm',
    ['2:2,14,3,.86|5,12,2,.8|7,9,4,.88|11,11,3,.78|14,14,7,.92,-1 3:10,12,4,.78|15,16,2,.82 4:2,17,4,.92,-1|6,16,2,.84|9,14,4,.88|14,11,6,.86 5:7,9,3,.8|11,12,3,.84|14,14,3,.88 6:3,16,3,.92|7,14,2,.86|9,12,3,.82|12,11,2,.82|14,12,9,.88 7:10,14,4,.78', ['misty', 0, 3, 0]],
    ['2:2,16,3,.9|6,19,4,.95,-1|11,21,3,.92|14,17,7,.9 3:9,16,3,.82|14,17,4,.88 4:3,16,3,.86|7,14,3,.86|11,12,3,.84|14,14,6,.9,-1 5:7,16,3,.88|11,14,3,.84|14,16,5,.92 6:6,14,3,.86|10,12,3,.84|14,11,3,.82 7:2,12,9,.88', ['girl_from_ipanema', 0, 2, -5]],
    ['0:3,12,4,.84|9,14,3,.88|14,16,5,.92,-1 1:6,14,3,.84|10,12,3,.82|14,10,5,.88 2:6,14,4,.92|11,12,3,.84|14,11,7,.86 3:10,9,3,.8 5:10,12,3,.84|14,14,4,.88 6:3,16,3,.9|7,14,3,.86|11,12,5,.84 7:6,14,3,.8|11,16,3,.84|14,17,6,.94,-1 8:6,19,4,.96|11,21,3,.92|14,19,6,.92 9:7,17,3,.88|11,16,3,.86|14,14,5,.88 10:6,16,4,.9|11,12,3,.84|14,14,7,.86 11:10,16,3,.84|14,17,5,.92 12:6,16,3,.88|10,14,3,.84|14,12,6,.86 13:7,9,4,.82|13,14,3,.88 14:2,16,3,.9|6,14,4,.86|11,11,4,.82 15:2,12,8,.88', ['the_lick', 3, 14, 9]]
  ),
  origami_sunset: mkSuite(
    63, 'majorWarm',
    ['0:2,14,4,.88,-1|7,16,3,.92|11,19,3,.94|14,16,6,.88 1:7,14,3,.84|11,12,2,.8 4:2,19,4,.94,-1|7,16,3,.88|11,14,3,.84|14,12,6,.86 5:7,14,3,.86|11,16,3,.9|14,17,5,.92 6:6,16,3,.88|10,14,3,.84|14,12,9,.88 7:10,14,4,.8', ['fly_me_to_the_moon', 1, 14, 0]],
    ['2:2,16,4,.9,-1|7,14,3,.86|11,12,3,.84|14,19,7,.94,-1 3:10,16,3,.84|14,21,5,.95 4:6,19,3,.9|10,17,3,.88|14,16,6,.9 5:7,14,3,.84|11,12,3,.82|14,14,5,.88 6:6,16,4,.92|11,14,3,.86|14,12,8,.86 7:10,14,4,.8', ['satin_doll', 0, 2, 0]],
    ['0:3,12,4,.86|9,14,3,.88|14,16,4,.92 1:3,19,5,.94,-1|10,16,4,.86|14,14,5,.88 2:6,12,3,.84|10,11,3,.86|14,12,7,.88 3:10,14,3,.82|14,16,5,.9 4:6,17,3,.92|10,16,3,.88|14,14,6,.86 5:7,12,4,.84|14,17,6,.92,-1 6:7,16,4,.88|14,14,7,.86 7:10,12,3,.82 9:10,12,4,.86|14,16,5,.92 10:6,19,4,.95|11,17,6,.92 11:6,16,4,.86|14,14,5,.88 12:6,12,4,.86|11,14,3,.84|14,16,6,.9,-1 13:7,14,4,.86|14,12,5,.86 14:6,11,4,.84|11,14,3,.86|14,12,9,.88 15:10,11,4,.8', ['cry_me_a_river_turn', 7, 14, 0]]
  ),
  cardboard_cafe: mkSuite(
    60, 'majorWarm',
    ['2:6,14,4,.9,-1|11,16,3,.92|14,14,6,.88 3:9,12,4,.82|14,17,5,.92,-1 4:6,16,3,.88|10,14,3,.86|14,12,6,.86 5:7,11,3,.82|11,12,3,.86|14,16,5,.9 6:6,14,3,.86|10,12,3,.84|14,11,5,.84 7:6,12,7,.88', ['autumn_leaves', 0, 6, 0]],
    ['2:7,16,4,.94,-1|12,19,2,.92|14,16,7,.9 3:10,14,3,.84|14,17,5,.92 4:6,16,3,.88|10,14,3,.86|14,12,6,.86 5:7,14,4,.88|14,16,6,.92 6:7,14,4,.86|14,12,9,.86 7:11,14,4,.8', ['all_the_things', 0, 2, 0]],
    ['0:3,16,4,.88,-1|9,14,3,.86|14,12,4,.84 1:3,14,5,.9|10,16,4,.88|14,17,6,.92 2:7,14,4,.86|14,16,7,.9,-1 3:9,14,3,.84 5:9,12,3,.84|14,14,5,.88 6:6,12,3,.84|10,11,3,.86|14,12,7,.88 7:10,16,3,.86|14,19,5,.94,-1 8:6,21,4,.96|11,19,3,.9|14,17,6,.92 9:7,16,4,.88|14,14,5,.88 10:6,16,4,.9|11,14,3,.84|14,11,7,.86 11:10,12,4,.86 12:2,16,4,.92|9,17,5,.92,-1 13:2,14,4,.86|10,16,4,.9|14,14,5,.86 14:6,12,4,.84|11,11,4,.84 15:2,12,8,.88', ['blue_monk', 3, 14, 12]]
  ),
  midnight_desk: mkSuite(
    60, 'minorVelvet',
    ['2:2,15,4,.88|7,17,4,.92|12,15,2,.84|14,14,7,.88 3:10,11,3,.8|14,12,5,.88 4:6,15,4,.92|11,19,3,.94|14,17,6,.9 5:7,15,3,.86|11,14,3,.84|14,15,4,.88 6:3,14,3,.86|7,12,3,.84|11,10,3,.8|14,12,9,.88 7:10,15,4,.82', ['take_five', 0, 2, 12]],
    ['2:2,19,4,.94|7,22,4,.96|12,19,2,.88|14,17,6,.9 3:9,15,4,.84|14,17,4,.9 4:3,15,3,.88|7,14,4,.86|14,12,6,.86 5:7,14,4,.86|14,15,6,.92 6:7,14,4,.86|14,11,8,.86 7:10,12,4,.82', ['round_midnight', 0, 3, 12]],
    ['0:3,17,5,.9,-1|10,15,4,.86|14,14,6,.88 1:7,12,4,.84|14,15,5,.9 2:6,19,5,.94,-1|14,17,7,.9 3:9,15,3,.84 6:3,15,4,.88|9,14,4,.86|14,12,7,.86 7:10,15,3,.84|14,19,5,.94,-1 8:6,22,4,.96|11,19,3,.9|14,17,6,.92 9:7,15,4,.88|14,14,5,.88 10:6,15,4,.9|11,17,3,.9|14,15,7,.9 11:10,14,3,.86|14,17,5,.92 12:6,15,4,.88|11,14,3,.84|14,12,6,.86 13:7,11,4,.84|14,14,5,.88 14:6,15,4,.88|14,11,4,.84 15:3,12,8,.88', ['so_what', 3, 14, 0]]
  ),
  autumn_collage: mkSuite(
    67, 'majorWarm',
    ['2:2,12,3,.86|6,14,3,.88|10,16,4,.92,-1|14,14,7,.88 3:9,11,4,.82|14,19,5,.94 4:6,21,4,.96|11,19,3,.88|14,16,6,.9 5:7,14,4,.84|14,12,4,.86 6:3,14,3,.88|7,16,4,.92|12,14,2,.84|14,12,9,.88 7:10,14,4,.82', ['st_thomas', 0, 2, 0]],
    ['2:3,14,3,.88|7,16,4,.92,-1|12,19,2,.94|14,16,7,.9 3:10,14,3,.84|14,17,5,.92 4:6,16,3,.88|10,14,3,.86|14,12,6,.86 5:7,14,4,.86|14,16,6,.92 6:7,14,4,.86|14,12,9,.88 7:10,14,4,.82', ['georgia_sigh', 0, 3, 12]],
    ['0:3,16,3,.88|7,19,4,.92|12,16,2,.86|14,14,6,.88 1:7,12,4,.84|14,14,5,.88 2:6,16,4,.92|11,14,3,.86|14,11,7,.86 3:10,12,3,.84 4:2,12,3,.86|6,16,3,.9|10,19,4,.94|14,17,6,.92 5:7,16,4,.88|14,14,5,.88 6:6,12,4,.86|14,14,7,.88 7:10,12,3,.82 9:10,14,4,.86|14,16,5,.92 10:6,14,4,.88|11,12,3,.84|14,14,7,.88 11:10,16,3,.88|14,17,5,.92 12:6,16,4,.88|11,14,3,.86|14,12,6,.86 13:7,14,4,.86|14,16,5,.9 14:6,14,4,.86|14,11,4,.84 15:3,12,8,.88', ['giant_steps_cell', 7, 14, 5]]
  ),
  inkwell_drift: mkSuite(
    59, 'minorVelvet',
    ['2:3,12,4,.86|9,15,4,.9|14,17,4,.88 3:3,14,7,.88|14,19,5,.94,-1 4:6,17,3,.88|10,15,3,.86|14,14,6,.88 5:7,12,4,.84|14,15,5,.9 6:6,14,3,.86|10,11,4,.84|14,12,9,.88 7:11,14,4,.82', ['blue_bossa', 0, 2, 12]],
    ['2:3,15,4,.9|9,19,4,.94,-1|14,17,5,.88 3:5,14,6,.88|14,17,5,.92 4:6,15,3,.88|10,14,4,.86|14,12,6,.86 5:7,14,4,.86|14,15,6,.92 6:7,14,4,.86|14,11,8,.86 7:10,12,4,.82', ['in_a_sentimental_mood', 0, 3, 12]],
    ['0:3,17,5,.9,-1|10,15,4,.86|14,14,6,.88 1:7,12,4,.84|14,15,5,.9 2:6,19,5,.94,-1|14,17,7,.9 3:10,15,3,.84 4:2,15,4,.88|7,14,4,.86|14,11,6,.86 5:7,14,4,.88|14,15,6,.9 6:7,12,4,.84|14,14,7,.86 7:10,12,3,.82 10:3,14,4,.88|9,15,4,.9|14,17,4,.88 11:3,15,7,.9|14,17,5,.92,-1 12:6,15,4,.88|11,14,3,.84|14,12,6,.86 13:7,11,4,.84|14,14,5,.88 14:6,15,4,.88|14,11,4,.84 15:3,12,8,.88', ['footprints', 7, 14, 7]]
  ),
  meadow_tape: mkSuite(
    62, 'majorWarm',
    ['0:2,16,3,.9|6,19,4,.94|11,16,2,.84 3:3,14,4,.88|9,16,4,.9|14,19,5,.94 4:6,21,4,.96|11,19,3,.88|14,16,6,.9 5:7,14,4,.86|14,12,4,.86 6:3,14,3,.88|7,16,4,.92|14,12,9,.88 7:10,14,4,.82', ['watermelon_man', 0, 14, 9]],
    ['0:2,19,4,.94|7,21,4,.96|12,19,2,.88|14,17,6,.92 1:7,16,4,.88 4:3,16,4,.9|9,19,4,.94|14,16,4,.86 5:3,14,5,.88|10,12,3,.84|14,16,6,.92 6:7,14,4,.88|14,12,9,.88 7:10,14,4,.82', ['my_favorite_things', 1, 14, 9]],
    ['2:3,16,4,.9|9,14,4,.88|14,13,5,.86 3:6,14,6,.88|14,16,5,.9,-1 4:6,19,4,.94|11,21,3,.92|14,19,6,.92 5:7,16,4,.88|14,14,5,.88 6:6,12,4,.84|14,14,7,.88 7:10,16,3,.88|14,19,5,.94 8:6,21,4,.96|11,23,3,.94|14,21,6,.92 9:7,19,4,.9|14,16,5,.9 10:6,14,4,.88|11,16,3,.86|14,14,7,.88 11:10,16,3,.88|14,17,5,.92 12:6,16,4,.88|11,14,3,.86|14,12,6,.86 13:7,14,4,.86|14,16,5,.9 14:6,14,4,.86|14,11,4,.84 15:3,12,8,.88', ['song_for_my_father', 0, 2, 9]]
  ),
  scissors_and_tea: mkSuite(
    57, 'minorVelvet',
    ['2:7,14,4,.88|12,15,2,.88|14,11,8,.86,-1 3:10,12,3,.84 4:2,12,4,.88|7,15,4,.92,-1|12,17,2,.9|14,19,7,.94 5:9,15,4,.86|14,14,5,.88 6:6,12,4,.86|11,11,3,.84|14,12,9,.88 7:10,14,4,.82', ['summertime', 0, 3, 12]],
    ['2:2,15,4,.9,-1|7,17,4,.92|12,15,2,.86|14,14,7,.88 3:10,12,3,.84 4:2,15,4,.9|7,17,4,.92|12,19,2,.9|14,17,6,.9 5:7,15,4,.86|14,14,6,.88 6:7,12,4,.84|14,11,9,.86 7:10,12,4,.82', ['cantaloupe_island', 0, 2, 12]],
    ['0:3,17,4,.9|9,15,4,.86|14,14,6,.88 1:7,12,4,.84|14,15,5,.9 2:6,19,5,.94|14,17,7,.9 3:9,15,3,.84 6:3,15,4,.88|9,12,4,.84|14,14,7,.86 7:10,12,3,.82|14,15,4,.9,-1 8:3,17,3,.92|7,19,5,.96|14,20,5,.94 9:6,19,3,.9|10,17,3,.88|14,15,6,.9,-1 10:7,14,3,.86|11,12,3,.84|14,14,7,.88 11:10,15,3,.86 12:2,19,4,.94|7,17,4,.9|12,15,2,.86|14,14,6,.88 13:7,12,4,.84|14,11,5,.86 14:6,14,4,.88|11,15,3,.9|14,14,3,.84 15:3,12,9,.9', ['moanin', 3, 14, 12]]
  ),
});

/**
 * Returns the unique list of jazz quotation IDs embedded across a given theme's
 * A, B, and Bridge sections.
 */
export function getThemeQuotationIds(theme) {
  const found = new Set();
  if (!theme?.sections) return [];
  for (const partKey of ['A', 'B', 'bridge']) {
    for (const n of theme.sections[partKey]?.melody || []) {
      if (n.quoteId) found.add(n.quoteId);
    }
  }
  return Array.from(found);
}
