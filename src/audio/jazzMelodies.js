'use strict';

/**
 * Lyrical Lo-Fi Jazz Melody Compositions & Jazz Standard Musical Quotations.
 *
 * Addresses phrasing, melodic contour, and lyricism across all 8 lo-fi themes:
 *  - Defines `JAZZ_QUOTATIONS`: 24 short, iconic 4–9 note jazz-standard quotations
 *    ("The Lick", "Take Five", "Autumn Leaves", "Blue Bossa", "So What", "Misty",
 *    "The Girl from Ipanema", "'Round Midnight", "Watermelon Man", etc.) stored as
 *    relative semitone-and-step motifs so they transpose cleanly into each theme's key.
 *  - Composes unique, singing A (8-bar), B (8-bar), and Bridge Solo (16-bar) melodies
 *    for every single theme (zero recycled bridges), featuring:
 *      * Syncopated anacrusis pickups across barlines
 *      * Call-and-response antecedent/consequent phrases with intentional breathing rests
 *      * Chromatic jazz enclosures, blue-note pitch scoops (`slide`), and sustained
 *        lyrical target notes on chord 3rds, 7ths, and 9ths
 *      * Dynamic velocity phrasing swells (soft pickups -> singing peaks -> tapered tails)
 */

/**
 * 24 recognizable short jazz-standard quotations (4–9 notes each).
 *
 * Each note tuple is `[stepOffset, semitoneOffset, durSteps, vel, slideSemis?]`
 * where:
 *  - `stepOffset` is in 16th-note steps relative to the quotation's anchor `(startBar, startStep)`
 *  - `semitoneOffset` is relative to the quotation's local key center
 *  - `durSteps` is note duration in 16th-note steps (4 = quarter note, 2 = eighth note)
 *  - `vel` is relative phrasing velocity (`0.65..1.0`)
 *  - `slideSemis` (optional) is an expressive pitch-scoop offset (e.g. `-1` = half-step scoop up)
 *
 * @readonly
 */
export const JAZZ_QUOTATIONS = Object.freeze({
  // 1. "The Lick" — D E F G E C D (universal jazz vocabulary, minor Dorian/Aeolian)
  the_lick: Object.freeze({
    id: 'the_lick',
    name: 'The Lick',
    source: 'Traditional Jazz Vocabulary',
    mode: 'minor',
    notes: Object.freeze([
      [0, 0, 2, 0.84, 0],
      [2, 2, 2, 0.88, 0],
      [4, 3, 2, 0.92, 0],
      [6, 5, 2, 0.96, 0],
      [8, 2, 4, 0.9, 0],
      [12, -2, 2, 0.82, 0],
      [14, 0, 7, 0.94, -1],
    ]),
  }),

  // 2. "Take Five" — opening alto sax blues-minor climb & fall (Paul Desmond)
  take_five: Object.freeze({
    id: 'take_five',
    name: 'Take Five Motif',
    source: 'Take Five (Paul Desmond)',
    mode: 'minor',
    notes: Object.freeze([
      [0, -5, 2, 0.78, 0],
      [2, 0, 2, 0.88, 0],
      [4, 2, 2, 0.9, 0],
      [6, 3, 2, 0.95, 0],
      [8, 4, 2, 0.98, -1],
      [10, 2, 2, 0.88, 0],
      [12, 0, 3, 0.86, 0],
      [16, -5, 6, 0.82, 0],
    ]),
  }),

  // 3. "Autumn Leaves" — signature 3-note rising pickup leaping up to sustained 6th/3rd
  autumn_leaves: Object.freeze({
    id: 'autumn_leaves',
    name: 'Autumn Leaves Pickup',
    source: 'Autumn Leaves (Joseph Kosma)',
    mode: 'major',
    notes: Object.freeze([
      [0, 4, 2, 0.76, 0],
      [2, 5, 2, 0.82, 0],
      [4, 7, 2, 0.88, 0],
      [6, 12, 9, 0.96, -1],
      [18, 2, 2, 0.76, 0],
      [20, 4, 2, 0.82, 0],
      [22, 5, 2, 0.88, 0],
      [24, 11, 8, 0.92, 0],
    ]),
  }),

  // 4. "Blue Bossa" — lazy descending minor-9th bossa sigh (Kenny Dorham)
  blue_bossa: Object.freeze({
    id: 'blue_bossa',
    name: 'Blue Bossa Sigh',
    source: 'Blue Bossa (Kenny Dorham)',
    mode: 'minor',
    notes: Object.freeze([
      [0, 7, 6, 0.94, -1],
      [6, 5, 2, 0.86, 0],
      [8, 3, 2, 0.88, 0],
      [10, 2, 2, 0.84, 0],
      [12, 0, 6, 0.9, 0],
      [18, -2, 3, 0.82, 0],
      [22, 0, 6, 0.86, 0],
    ]),
  }),

  // 5. "So What" — Dorian modal ascent & iconic two-note chord answer (Miles Davis)
  so_what: Object.freeze({
    id: 'so_what',
    name: 'So What Call & Answer',
    source: 'So What (Miles Davis)',
    mode: 'minor',
    notes: Object.freeze([
      [0, 2, 2, 0.78, 0],
      [2, 7, 2, 0.86, 0],
      [4, 9, 2, 0.88, 0],
      [6, 10, 2, 0.92, 0],
      [8, 12, 2, 0.95, 0],
      [10, 14, 2, 0.96, 0],
      [12, 12, 3, 0.86, 0],
      [18, 14, 3, 0.92, 0],
      [22, 12, 6, 0.88, 0],
    ]),
  }),

  // 6. "All The Things You Are" — floating guide-tone ballad sighs (Jerome Kern)
  all_the_things: Object.freeze({
    id: 'all_the_things',
    name: 'All The Things Arc',
    source: 'All The Things You Are (Jerome Kern)',
    mode: 'major',
    notes: Object.freeze([
      [0, 12, 6, 0.92, -1],
      [8, 11, 6, 0.9, 0],
      [16, 9, 5, 0.88, 0],
      [22, 7, 3, 0.84, 0],
      [26, 11, 4, 0.92, 0],
      [30, 12, 7, 0.94, 0],
    ]),
  }),

  // 7. "Fly Me to the Moon" — sparkling stepwise descending cascade & rebound (Bart Howard)
  fly_me_to_the_moon: Object.freeze({
    id: 'fly_me_to_the_moon',
    name: 'Fly Me Cascade',
    source: 'Fly Me to the Moon (Bart Howard)',
    mode: 'major',
    notes: Object.freeze([
      [0, 12, 3, 0.92, 0],
      [3, 11, 2, 0.86, 0],
      [5, 9, 2, 0.84, 0],
      [7, 7, 3, 0.88, 0],
      [10, 5, 4, 0.9, 0],
      [14, 7, 2, 0.82, 0],
      [16, 9, 2, 0.88, 0],
      [18, 12, 3, 0.95, 0],
      [21, 11, 7, 0.9, 0],
    ]),
  }),

  // 8. "Misty" — dreamy ballad drop & chromatic major-7th tumble (Erroll Garner)
  misty: Object.freeze({
    id: 'misty',
    name: 'Misty Ballad Turn',
    source: 'Misty (Erroll Garner)',
    mode: 'major',
    notes: Object.freeze([
      [0, 16, 5, 0.94, -1],
      [6, 12, 3, 0.86, 0],
      [10, 7, 2, 0.8, 0],
      [12, 9, 2, 0.84, 0],
      [14, 11, 2, 0.88, 0],
      [16, 12, 4, 0.92, 0],
      [20, 14, 3, 0.94, 0],
      [24, 12, 6, 0.86, 0],
    ]),
  }),

  // 9. "The Girl from Ipanema" — swaying 9th-to-7th sunny bossa bounce (Antonio Carlos Jobim)
  girl_from_ipanema: Object.freeze({
    id: 'girl_from_ipanema',
    name: 'Ipanema Bossa Sway',
    source: 'The Girl from Ipanema (Jobim)',
    mode: 'major',
    notes: Object.freeze([
      [0, 19, 3, 0.92, 0],
      [3, 16, 3, 0.86, 0],
      [6, 16, 2, 0.82, 0],
      [8, 14, 4, 0.9, 0],
      [12, 19, 3, 0.94, 0],
      [15, 16, 3, 0.88, 0],
      [18, 16, 2, 0.84, 0],
      [20, 14, 6, 0.88, 0],
    ]),
  }),

  // 10. "In a Sentimental Mood" — velvety minor chromatic line cliché (Duke Ellington)
  in_a_sentimental_mood: Object.freeze({
    id: 'in_a_sentimental_mood',
    name: 'Sentimental Line Cliche',
    source: 'In a Sentimental Mood (Duke Ellington)',
    mode: 'minor',
    notes: Object.freeze([
      [0, 12, 4, 0.92, 0],
      [4, 11, 4, 0.88, 0],
      [8, 10, 4, 0.86, 0],
      [12, 9, 4, 0.9, -1],
      [16, 10, 3, 0.88, 0],
      [20, 12, 7, 0.94, 0],
    ]),
  }),

  // 11. "Watermelon Man" — greasy blues-pentatonic #4 bend hook (Herbie Hancock)
  watermelon_man: Object.freeze({
    id: 'watermelon_man',
    name: 'Watermelon Blues Hook',
    source: 'Watermelon Man (Herbie Hancock)',
    mode: 'minor',
    notes: Object.freeze([
      [0, 0, 2, 0.86, 0],
      [2, 3, 2, 0.9, 0],
      [4, 5, 2, 0.92, 0],
      [6, 6, 3, 0.98, -1],
      [10, 5, 2, 0.88, 0],
      [12, 3, 2, 0.84, 0],
      [14, 0, 6, 0.9, 0],
    ]),
  }),

  // 12. "Cantaloupe Island" — hypnotic syncopated modal horn motif (Herbie Hancock)
  cantaloupe_island: Object.freeze({
    id: 'cantaloupe_island',
    name: 'Cantaloupe Horn Hook',
    source: 'Cantaloupe Island (Herbie Hancock)',
    mode: 'minor',
    notes: Object.freeze([
      [0, 7, 2, 0.82, 0],
      [2, 12, 3, 0.92, 0],
      [6, 14, 2, 0.9, 0],
      [8, 15, 4, 0.96, -1],
      [12, 14, 2, 0.88, 0],
      [14, 12, 3, 0.86, 0],
      [18, 7, 6, 0.84, 0],
    ]),
  }),

  // 13. "'Round Midnight" — nocturnal rising minor-9th arpeggio & dark sigh (Thelonious Monk)
  round_midnight: Object.freeze({
    id: 'round_midnight',
    name: 'Midnight Arpeggio Sigh',
    source: "'Round Midnight (Thelonious Monk)",
    mode: 'minor',
    notes: Object.freeze([
      [0, -5, 2, 0.78, 0],
      [2, 0, 2, 0.86, 0],
      [4, 2, 2, 0.9, 0],
      [6, 3, 4, 0.96, -1],
      [10, 2, 2, 0.86, 0],
      [12, 0, 3, 0.84, 0],
      [16, -1, 7, 0.88, 0],
    ]),
  }),

  // 14. "Summertime" — languid swaying minor-third blues lullaby (George Gershwin)
  summertime: Object.freeze({
    id: 'summertime',
    name: 'Summertime Lullaby',
    source: 'Summertime (George Gershwin)',
    mode: 'minor',
    notes: Object.freeze([
      [0, 7, 4, 0.92, -1],
      [4, 3, 4, 0.86, 0],
      [8, 7, 6, 0.94, 0],
      [14, 5, 2, 0.84, 0],
      [16, 3, 2, 0.86, 0],
      [18, 5, 2, 0.88, 0],
      [20, 7, 4, 0.92, 0],
      [24, 3, 3, 0.84, 0],
      [28, 0, 6, 0.88, 0],
    ]),
  }),

  // 15. "My Favorite Things" — sparkling 5th-to-6th chime lilt (Rodgers / Coltrane)
  my_favorite_things: Object.freeze({
    id: 'my_favorite_things',
    name: 'Favorite Things Chime',
    source: 'My Favorite Things (Coltrane / Rodgers)',
    mode: 'minor',
    notes: Object.freeze([
      [0, 0, 3, 0.86, 0],
      [3, 7, 3, 0.94, 0],
      [6, 7, 2, 0.86, 0],
      [8, 2, 4, 0.9, 0],
      [12, 0, 2, 0.82, 0],
      [14, 0, 2, 0.84, 0],
      [16, 7, 4, 0.94, 0],
      [20, 0, 6, 0.88, 0],
    ]),
  }),

  // 16. "St. Thomas" — joyful calypso-bop syncopated turn (Sonny Rollins)
  st_thomas: Object.freeze({
    id: 'st_thomas',
    name: 'St. Thomas Calypso Bounce',
    source: 'St. Thomas (Sonny Rollins)',
    mode: 'major',
    notes: Object.freeze([
      [0, 7, 2, 0.84, 0],
      [2, 12, 3, 0.94, 0],
      [6, 11, 2, 0.88, 0],
      [8, 12, 2, 0.94, 0],
      [10, 9, 3, 0.9, 0],
      [13, 7, 3, 0.86, 0],
      [16, 5, 2, 0.84, 0],
      [18, 4, 6, 0.88, 0],
    ]),
  }),

  // 17. "Song for My Father" — warm soulful minor-pentatonic bossa hook (Horace Silver)
  song_for_my_father: Object.freeze({
    id: 'song_for_my_father',
    name: 'Song for My Father Hook',
    source: 'Song for My Father (Horace Silver)',
    mode: 'minor',
    notes: Object.freeze([
      [0, 7, 2, 0.82, 0],
      [2, 10, 2, 0.88, 0],
      [4, 12, 2, 0.92, 0],
      [6, 14, 6, 0.98, -1],
      [12, 12, 2, 0.88, 0],
      [14, 10, 2, 0.86, 0],
      [16, 7, 6, 0.88, 0],
    ]),
  }),

  // 18. "Blue Monk" — cheeky chromatic climbing thirds (Thelonious Monk)
  blue_monk: Object.freeze({
    id: 'blue_monk',
    name: 'Blue Monk Chromatic Walk',
    source: 'Blue Monk (Thelonious Monk)',
    mode: 'major',
    notes: Object.freeze([
      [0, 4, 2, 0.86, 0],
      [2, 5, 2, 0.88, 0],
      [4, 6, 2, 0.92, 0],
      [6, 7, 4, 0.96, 0],
      [10, 9, 2, 0.9, 0],
      [12, 7, 2, 0.86, 0],
      [14, 4, 6, 0.88, 0],
    ]),
  }),

  // 19. "Moanin'" — punchy gospel-jazz call-and-response blues riff (Bobby Timmons)
  moanin: Object.freeze({
    id: 'moanin',
    name: "Moanin' Blues Call",
    source: "Moanin' (Bobby Timmons)",
    mode: 'minor',
    notes: Object.freeze([
      [0, 0, 2, 0.84, 0],
      [2, 3, 2, 0.9, 0],
      [4, 5, 2, 0.94, 0],
      [6, 6, 2, 0.98, -1],
      [8, 5, 2, 0.9, 0],
      [10, 3, 2, 0.86, 0],
      [12, 0, 2, 0.88, 0],
      [14, -2, 2, 0.82, 0],
      [16, 0, 6, 0.92, 0],
    ]),
  }),

  // 20. "Giant Steps" — crisp Coltrane 1-2-3-5 digital cell (John Coltrane)
  giant_steps_cell: Object.freeze({
    id: 'giant_steps_cell',
    name: 'Coltrane 1-2-3-5 Cell',
    source: 'Giant Steps Vocabulary (John Coltrane)',
    mode: 'major',
    notes: Object.freeze([
      [0, 0, 2, 0.84, 0],
      [2, 2, 2, 0.88, 0],
      [4, 4, 2, 0.92, 0],
      [6, 7, 3, 0.96, 0],
      [10, 9, 2, 0.9, 0],
      [12, 11, 2, 0.94, 0],
      [14, 12, 6, 0.92, 0],
    ]),
  }),

  // 21. "Georgia on My Mind" — soulful warm 3rd-to-6th-to-5th ballad sigh (Hoagy Carmichael)
  georgia_sigh: Object.freeze({
    id: 'georgia_sigh',
    name: 'Georgia Soul Sigh',
    source: 'Georgia on My Mind (Hoagy Carmichael)',
    mode: 'major',
    notes: Object.freeze([
      [0, 4, 4, 0.88, -1],
      [4, 9, 6, 0.96, 0],
      [10, 7, 4, 0.9, 0],
      [14, 4, 2, 0.84, 0],
      [16, 2, 3, 0.86, 0],
      [20, 0, 7, 0.88, 0],
    ]),
  }),

  // 22. "Satin Doll" — playful Ellington ii-V step-up bounce (Duke Ellington / Billy Strayhorn)
  satin_doll: Object.freeze({
    id: 'satin_doll',
    name: 'Satin Doll Step-Up',
    source: 'Satin Doll (Duke Ellington)',
    mode: 'major',
    notes: Object.freeze([
      [0, 9, 2, 0.88, 0],
      [2, 7, 2, 0.82, 0],
      [4, 9, 2, 0.9, 0],
      [6, 7, 2, 0.82, 0],
      [8, 9, 4, 0.92, 0],
      [16, 11, 2, 0.92, 0],
      [18, 9, 2, 0.86, 0],
      [20, 11, 6, 0.96, 0],
    ]),
  }),

  // 23. "Footprints" — dark mysterious Wayne Shorter minor-11th crest & drop
  footprints: Object.freeze({
    id: 'footprints',
    name: 'Footprints Modal Crest',
    source: 'Footprints (Wayne Shorter)',
    mode: 'minor',
    notes: Object.freeze([
      [0, 7, 3, 0.86, 0],
      [3, 12, 3, 0.92, 0],
      [6, 14, 2, 0.94, 0],
      [8, 15, 5, 0.98, -1],
      [14, 12, 2, 0.88, 0],
      [16, 10, 3, 0.86, 0],
      [20, 7, 6, 0.88, 0],
    ]),
  }),

  // 24. "Cry Me a River" — smoky chromatic 9th-to-b9-to-5th ballad turnaround (Arthur Hamilton)
  cry_me_a_river_turn: Object.freeze({
    id: 'cry_me_a_river_turn',
    name: 'Smoky Chromatic Turnaround',
    source: 'Cry Me a River (Arthur Hamilton)',
    mode: 'major',
    notes: Object.freeze([
      [0, 14, 3, 0.94, -1],
      [3, 12, 2, 0.88, 0],
      [5, 11, 2, 0.9, 0],
      [7, 10, 3, 0.94, 0],
      [10, 9, 3, 0.9, 0],
      [14, 7, 7, 0.88, 0],
    ]),
  }),
});

/**
 * Expands a jazz quotation placement into concrete `[bar, step, semi, dur, vel, slide, quoteId]`
 * melody events, wrapping cleanly across 16-step bar boundaries within `totalBars`.
 *
 * @param {string} quoteId - Key in `JAZZ_QUOTATIONS`.
 * @param {number} startBar - Anchor bar index (`0..totalBars - 1`).
 * @param {number} startStep - Anchor 16th-note step (`0..15`).
 * @param {number} [transposeSemi=0] - Semitone offset aligning the quote to the local chord/key.
 * @param {number} [totalBars=8] - Total bar length of the section (`8` for A/B, `16` for Bridge).
 * @param {number} [velScale=1.0] - Dynamic velocity multiplier.
 * @returns {Array<[number, number, number, number, number, number, string]>}
 */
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
    const bar = Math.floor(absStep / 16);
    const step = absStep % 16;
    out.push([bar, step, semi + transposeSemi, dur, Math.min(1.0, vel * velScale), slide, quoteId]);
  }
  return out;
}

/**
 * Compiles composed lyrical phrase tuples + embedded jazz quotation placements into a
 * sorted, collision-free, immutable array of lead notes anchored on `rootLeadMidi`.
 *
 * @param {number} rootLeadMidi - Tonic MIDI pitch for the theme's lead register (e.g. `65` = F4).
 * @param {Array<[number, number, number, number, number?, number?]>} phraseTuples - Composed lyrical notes.
 * @param {Array<{quoteId:string, bar:number, step:number, transpose?:number, velScale?:number}>} [quotes=[]] - Embedded quotations.
 * @param {number} [totalBars=8] - Section bar length (`8` for A/B, `16` for Bridge).
 * @returns {ReadonlyArray<{bar:number, step:number, note:number, dur:number, vel:number, slide:number, quoteId:string|null}>}
 */
export function buildLyricalSectionMelody(rootLeadMidi, phraseTuples, quotes = [], totalBars = 8) {
  const byAbsStep = new Map();

  // 1. Insert composed lyrical melody notes first
  for (let i = 0; i < phraseTuples.length; i++) {
    const [bar, step, semi, dur, vel = 0.86, slide = 0] = phraseTuples[i];
    const absStep = bar * 16 + step;
    byAbsStep.set(absStep, {
      bar,
      step,
      note: rootLeadMidi + semi,
      dur,
      vel,
      slide,
      quoteId: null,
    });
  }

  // 2. Weave jazz quotations in (giving quotation notes priority inside their phrase window)
  for (let q = 0; q < quotes.length; q++) {
    const { quoteId, bar, step, transpose = 0, velScale = 1.0 } = quotes[q];
    const qNotes = expandQuotation(quoteId, bar, step, transpose, totalBars, velScale);
    if (!qNotes.length) continue;

    // Clear any background filler note that falls inside the quotation's exact time span
    const firstAbs = qNotes[0][0] * 16 + qNotes[0][1];
    const lastN = qNotes[qNotes.length - 1];
    const lastAbs = lastN[0] * 16 + lastN[1] + Math.max(1, lastN[3] - 1);
    for (const key of Array.from(byAbsStep.keys())) {
      if (key >= firstAbs && key <= lastAbs) {
        byAbsStep.delete(key);
      }
    }

    for (let i = 0; i < qNotes.length; i++) {
      const [nb, ns, semi, dur, vel, slide, qid] = qNotes[i];
      let midi = rootLeadMidi + semi;
      // Keep notes singing warmly inside the lead register without extreme leaps
      while (midi < 57) midi += 12;
      while (midi > 88) midi -= 12;
      byAbsStep.set(nb * 16 + ns, {
        bar: nb,
        step: ns,
        note: midi,
        dur,
        vel,
        slide,
        quoteId: qid,
      });
    }
  }

  const sorted = Array.from(byAbsStep.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([, obj]) => Object.freeze(obj));

  return Object.freeze(sorted);
}

/**
 * Compiles delicate counter-melody response fills (2–3 note sighs tucked into breathing rests).
 *
 * @param {number} rootLeadMidi - Theme tonic MIDI pitch.
 * @param {Array<[number, number, number, number, number?]>} tuples - Counter-melody notes.
 * @returns {ReadonlyArray<{bar:number, step:number, note:number, dur:number, vel:number, slide:number, quoteId:null}>}
 */
export function buildCounterMelody(rootLeadMidi, tuples) {
  return Object.freeze(
    tuples.map(([bar, step, semi, dur, vel = 0.46]) =>
      Object.freeze({
        bar,
        step,
        note: rootLeadMidi + semi,
        dur,
        vel,
        slide: 0,
        quoteId: null,
      })
    )
  );
}

/**
 * Expressive 2–3 note counter-melody answer patterns (breathing between lead phrases).
 */
export const COUNTER_PATTERNS = Object.freeze({
  majorWarm: Object.freeze([
    [0, 12, 23, 2, 0.42], [0, 14, 24, 3, 0.46],
    [1, 10, 21, 3, 0.44], [1, 13, 19, 4, 0.42],
    [2, 12, 24, 2, 0.45], [2, 14, 23, 3, 0.44],
    [3, 10, 19, 3, 0.44], [3, 13, 21, 4, 0.46],
    [4, 12, 26, 2, 0.46], [4, 14, 24, 3, 0.48],
    [5, 11, 21, 3, 0.44], [5, 14, 19, 3, 0.42],
    [6, 12, 23, 2, 0.46], [6, 14, 24, 3, 0.48],
    [7, 10, 19, 6, 0.46],
  ]),
  minorVelvet: Object.freeze([
    [0, 12, 22, 2, 0.42], [0, 14, 19, 3, 0.45],
    [1, 10, 24, 3, 0.44], [1, 13, 22, 4, 0.42],
    [2, 12, 19, 2, 0.44], [2, 14, 22, 3, 0.46],
    [3, 10, 23, 3, 0.44], [3, 13, 19, 4, 0.44],
    [4, 12, 24, 2, 0.46], [4, 14, 22, 3, 0.48],
    [5, 11, 19, 3, 0.44], [5, 14, 17, 3, 0.42],
    [6, 12, 20, 2, 0.45], [6, 14, 19, 3, 0.46],
    [7, 10, 19, 6, 0.45],
  ]),
});

// =============================================================================
// 8 Individually Composed Theme Melody Suites (24 Unique Jazz Quotations Total!)
// =============================================================================

export const THEME_MELODIES = Object.freeze({
  // ---------------------------------------------------------------------------
  // 1. PAPER RAIN (F major — root MIDI 65)
  //    Quotes: misty (A), girl_from_ipanema (B), the_lick (Bridge over Dm9!)
  // ---------------------------------------------------------------------------
  paper_rain: Object.freeze({
    A: buildLyricalSectionMelody(
      65,
      [
        // Bar 0–1: Misty ballad opening woven cleanly over Fmaj9 -> Em7
        // Bar 2–3: Singing response landing on the 9th (G) & 7th (E) over Dm9 -> Cmaj9
        [2, 0, 14, 3, 0.86, 0], [2, 3, 12, 2, 0.82, 0], [2, 6, 9, 4, 0.88, 0], [2, 12, 11, 2, 0.78, 0], [2, 14, 12, 2, 0.84, 0],
        [3, 0, 14, 6, 0.9, -1], [3, 10, 12, 4, 0.78, 0],
        // Bar 4–5: Warm rising pickup into Bbmaj9 -> Am7
        [4, 2, 17, 3, 0.92, -1], [4, 6, 16, 2, 0.86, 0], [4, 8, 14, 4, 0.88, 0], [4, 14, 12, 2, 0.8, 0],
        [5, 0, 11, 5, 0.86, 0], [5, 8, 9, 3, 0.8, 0], [5, 12, 12, 3, 0.84, 0],
        // Bar 6–7: Gentle Gm9 -> C13 cadence back to F
        [6, 0, 14, 3, 0.88, 0], [6, 4, 16, 3, 0.92, 0], [6, 8, 14, 2, 0.86, 0], [6, 10, 12, 2, 0.82, 0], [6, 12, 11, 3, 0.84, 0],
        [7, 0, 12, 9, 0.88, 0],
      ],
      [{ quoteId: 'misty', bar: 0, step: 2, transpose: 0, velScale: 1.0 }],
      8
    ),
    B: buildLyricalSectionMelody(
      65,
      [
        // Bar 0–1: Girl from Ipanema sunlit bossa bounce over Bbmaj9 -> C13
        // Bar 2–3: Soaring answer over Am9 -> Dm9
        [2, 0, 16, 3, 0.9, 0], [2, 4, 19, 4, 0.95, -1], [2, 10, 21, 2, 0.92, 0], [2, 12, 19, 3, 0.88, 0],
        [3, 0, 17, 6, 0.9, 0], [3, 10, 16, 4, 0.82, 0],
        // Bar 4–5: Lyrical descending jazz step-back over Gm9 -> C13
        [4, 2, 17, 3, 0.9, 0], [4, 6, 16, 2, 0.86, 0], [4, 8, 14, 3, 0.86, 0], [4, 12, 12, 3, 0.84, 0],
        [5, 0, 14, 5, 0.9, -1], [5, 8, 16, 3, 0.88, 0], [5, 12, 14, 3, 0.84, 0],
        // Bar 6–7: Warm Fmaj9 -> Fmaj7#11 shimmer resolution
        [6, 0, 16, 5, 0.92, 0], [6, 6, 14, 3, 0.86, 0], [6, 10, 12, 4, 0.84, 0],
        [7, 0, 11, 3, 0.82, 0], [7, 4, 12, 9, 0.88, 0],
      ],
      [{ quoteId: 'girl_from_ipanema', bar: 0, step: 0, transpose: -5, velScale: 1.0 }],
      8
    ),
    bridge: buildLyricalSectionMelody(
      65,
      [
        // Bars 0–3: Reflective jazz flute solo opening on Dm9 -> Bm7b5 -> Bbmaj9 -> A7alt
        [0, 2, 12, 4, 0.84, 0], [0, 8, 14, 3, 0.88, 0], [0, 12, 16, 3, 0.9, -1],
        [1, 0, 14, 5, 0.86, 0], [1, 8, 12, 3, 0.82, 0], [1, 12, 9, 3, 0.8, 0],
        [2, 0, 10, 4, 0.88, 0], [2, 6, 14, 4, 0.92, 0], [2, 12, 12, 3, 0.84, 0],
        [3, 0, 11, 7, 0.86, 0],
        // Bars 4–5: "The Lick" in D minor (transpose +9 = D5 over Dm9 -> G13!)
        // Bars 6–7: Answering cool descent into Gm9 -> C7sus4
        [6, 2, 14, 3, 0.88, 0], [6, 6, 16, 3, 0.9, 0], [6, 10, 14, 4, 0.86, 0],
        [7, 0, 12, 7, 0.84, 0], [7, 12, 14, 2, 0.78, 0], [7, 14, 16, 2, 0.84, 0],
        // Bars 8–11: Second 8 bars — expressive upper-register climb & breath
        [8, 0, 17, 5, 0.94, -1], [8, 6, 19, 4, 0.96, 0], [8, 12, 21, 3, 0.92, 0],
        [9, 0, 19, 5, 0.92, 0], [9, 8, 17, 3, 0.88, 0], [9, 12, 16, 3, 0.86, 0],
        [10, 0, 14, 4, 0.88, 0], [10, 6, 16, 4, 0.9, 0], [10, 12, 12, 3, 0.84, 0],
        [11, 0, 14, 7, 0.86, 0],
        // Bars 12–15: Silky turnaround back to Verse A
        [12, 2, 17, 4, 0.92, 0], [12, 8, 16, 3, 0.88, 0], [12, 12, 14, 3, 0.84, 0],
        [13, 0, 12, 5, 0.86, 0], [13, 8, 9, 4, 0.82, 0],
        [14, 2, 14, 3, 0.88, 0], [14, 6, 16, 3, 0.9, 0], [14, 10, 14, 4, 0.86, 0],
        [15, 0, 11, 4, 0.82, 0], [15, 6, 12, 7, 0.88, 0],
      ],
      [{ quoteId: 'the_lick', bar: 4, step: 0, transpose: 9, velScale: 1.0 }],
      16
    ),
    counter: buildCounterMelody(65, COUNTER_PATTERNS.majorWarm),
  }),

  // ---------------------------------------------------------------------------
  // 2. ORIGAMI SUNSET (Eb major — root MIDI 63)
  //    Quotes: fly_me_to_the_moon (A), satin_doll (B), cry_me_a_river_turn (Bridge)
  // ---------------------------------------------------------------------------
  origami_sunset: Object.freeze({
    A: buildLyricalSectionMelody(
      63,
      [
        // Bar 0–1: Warm muted-horn opening call over Ebmaj9 -> Cm9
        [0, 2, 14, 4, 0.88, -1], [0, 8, 16, 3, 0.92, 0], [0, 12, 19, 3, 0.94, 0],
        [1, 0, 16, 5, 0.88, 0], [1, 8, 14, 3, 0.84, 0], [1, 12, 12, 3, 0.82, 0],
        // Bar 2–3: "Fly Me to the Moon" cascade over Fm9 -> Bb13!
        // Bar 4–5: Golden-hour lyrical answer over Ebmaj9 -> Gm7
        [4, 2, 19, 4, 0.94, -1], [4, 8, 16, 3, 0.88, 0], [4, 12, 14, 3, 0.84, 0],
        [5, 0, 12, 5, 0.86, 0], [5, 8, 14, 3, 0.86, 0], [5, 12, 16, 3, 0.9, 0],
        // Bar 6–7: Abmaj9 -> Bb7sus4 cadence
        [6, 0, 17, 4, 0.92, 0], [6, 6, 16, 3, 0.88, 0], [6, 10, 14, 4, 0.84, 0],
        [7, 0, 12, 9, 0.88, 0],
      ],
      [{ quoteId: 'fly_me_to_the_moon', bar: 2, step: 0, transpose: 0, velScale: 1.0 }],
      8
    ),
    B: buildLyricalSectionMelody(
      63,
      [
        // Bar 0–1: "Satin Doll" playful step-up bounce over Abmaj9 -> Gm7 -> Fm9
        // Bar 2–3: Lush horn swell into Ebmaj9
        [2, 2, 16, 4, 0.9, -1], [2, 8, 14, 3, 0.86, 0], [2, 12, 12, 3, 0.84, 0],
        [3, 0, 19, 7, 0.94, -1], [3, 12, 16, 3, 0.84, 0],
        // Bar 4–5: Sunset climb over Abmaj9 -> Bb13
        [4, 0, 21, 4, 0.95, 0], [4, 6, 19, 3, 0.9, 0], [4, 10, 17, 4, 0.88, 0],
        [5, 0, 16, 5, 0.9, 0], [5, 8, 14, 3, 0.84, 0], [5, 12, 12, 3, 0.82, 0],
        // Bar 6–7: Cm9 -> Bb13 resolution
        [6, 0, 14, 4, 0.88, 0], [6, 6, 16, 4, 0.92, 0], [6, 12, 14, 3, 0.86, 0],
        [7, 0, 12, 8, 0.86, 0],
      ],
      [{ quoteId: 'satin_doll', bar: 0, step: 0, transpose: 0, velScale: 1.0 }],
      8
    ),
    bridge: buildLyricalSectionMelody(
      63,
      [
        // Bars 0–3: Twilight Rhodes solo over Cm9 -> Abmaj9 -> Dm7b5 -> G7alt
        [0, 2, 12, 4, 0.86, 0], [0, 8, 14, 3, 0.88, 0], [0, 12, 16, 3, 0.92, 0],
        [1, 0, 19, 5, 0.94, -1], [1, 8, 16, 4, 0.86, 0],
        [2, 0, 14, 4, 0.88, 0], [2, 6, 12, 3, 0.84, 0], [2, 10, 11, 4, 0.86, 0],
        [3, 0, 12, 6, 0.88, 0], [3, 12, 14, 3, 0.82, 0],
        // Bars 4–7: Singing middle-register bluesy ballad phrase
        [4, 0, 16, 4, 0.9, 0], [4, 6, 17, 3, 0.92, 0], [4, 10, 16, 4, 0.88, 0],
        [5, 0, 14, 5, 0.86, 0], [5, 8, 12, 4, 0.84, 0],
        [6, 0, 17, 5, 0.92, -1], [6, 8, 16, 4, 0.88, 0],
        [7, 0, 14, 8, 0.86, 0],
        // Bars 8–9: "Cry Me a River" smoky chromatic turnaround over Cm9 -> Abmaj9!
        // Bars 10–15: Sweeping golden-hour finish back to Eb
        [10, 0, 12, 4, 0.88, 0], [10, 6, 16, 4, 0.92, 0], [10, 12, 19, 3, 0.95, 0],
        [11, 0, 17, 6, 0.92, 0], [11, 10, 16, 4, 0.86, 0],
        [12, 0, 14, 4, 0.88, 0], [12, 6, 12, 4, 0.86, 0], [12, 12, 14, 3, 0.84, 0],
        [13, 0, 16, 5, 0.9, -1], [13, 8, 14, 4, 0.86, 0],
        [14, 0, 12, 4, 0.86, 0], [14, 6, 11, 4, 0.84, 0], [14, 12, 14, 3, 0.86, 0],
        [15, 0, 12, 9, 0.88, 0],
      ],
      [{ quoteId: 'cry_me_a_river_turn', bar: 8, step: 0, transpose: 0, velScale: 1.0 }],
      16
    ),
    counter: buildCounterMelody(63, COUNTER_PATTERNS.majorWarm),
  }),

  // ---------------------------------------------------------------------------
  // 3. CARDBOARD CAFÉ (C major — root MIDI 60)
  //    Quotes: autumn_leaves (A), all_the_things (B), blue_monk (Bridge)
  // ---------------------------------------------------------------------------
  cardboard_cafe: Object.freeze({
    A: buildLyricalSectionMelody(
      60,
      [
        // Bar 0–1: "Autumn Leaves" iconic 3-note rising pickup over Dm9 -> G13 -> Cmaj9!
        // Bar 2–3: Warm flute sigh resolving over Cmaj9 -> Am9
        [2, 2, 12, 3, 0.86, 0], [2, 6, 14, 4, 0.9, -1], [2, 12, 16, 3, 0.92, 0],
        [3, 0, 14, 6, 0.88, 0], [3, 10, 12, 4, 0.82, 0],
        // Bar 4–5: Expressive café jazz phrase over Dm9 -> G7sus4
        [4, 2, 17, 4, 0.92, -1], [4, 8, 16, 3, 0.88, 0], [4, 12, 14, 3, 0.86, 0],
        [5, 0, 12, 5, 0.86, 0], [5, 8, 11, 3, 0.82, 0], [5, 12, 12, 3, 0.86, 0],
        // Bar 6–7: Em9 -> A7alt smoky turnaround
        [6, 0, 16, 4, 0.9, 0], [6, 6, 14, 3, 0.86, 0], [6, 10, 12, 4, 0.84, 0],
        [7, 0, 11, 5, 0.84, 0], [7, 8, 12, 6, 0.88, 0],
      ],
      [{ quoteId: 'autumn_leaves', bar: 0, step: 2, transpose: 0, velScale: 1.0 }],
      8
    ),
    B: buildLyricalSectionMelody(
      60,
      [
        // Bar 0–1: "All The Things You Are" floating guide-tone ballad arc over Fmaj9 -> Em7 -> Dm9
        // Bar 2–3: Tender flute crest over Dm9 -> Cmaj9
        [2, 2, 14, 4, 0.9, 0], [2, 8, 16, 4, 0.94, -1], [2, 14, 19, 2, 0.92, 0],
        [3, 0, 16, 7, 0.9, 0], [3, 12, 14, 3, 0.84, 0],
        // Bar 4–5: Warm café waltz-feel response over Fmaj9 -> G13
        [4, 0, 17, 4, 0.92, 0], [4, 6, 16, 3, 0.88, 0], [4, 10, 14, 4, 0.86, 0],
        [5, 0, 12, 5, 0.86, 0], [5, 8, 14, 4, 0.88, 0],
        // Bar 6–7: Am9 -> G7sus4 gentle hang
        [6, 0, 16, 5, 0.92, 0], [6, 8, 14, 4, 0.86, 0],
        [7, 0, 12, 9, 0.86, 0],
      ],
      [{ quoteId: 'all_the_things', bar: 0, step: 0, transpose: 0, velScale: 1.0 }],
      8
    ),
    bridge: buildLyricalSectionMelody(
      60,
      [
        // Bars 0–3: Muted horn solo over Am9 -> Fmaj9 -> Dm9 -> E7alt
        [0, 2, 16, 4, 0.88, -1], [0, 8, 14, 3, 0.86, 0], [0, 12, 12, 3, 0.84, 0],
        [1, 0, 14, 5, 0.9, 0], [1, 8, 16, 4, 0.88, 0],
        [2, 0, 17, 5, 0.92, 0], [2, 8, 14, 4, 0.86, 0],
        [3, 0, 16, 7, 0.9, -1],
        // Bars 4–5: "Blue Monk" cheeky chromatic walk over Am9 -> D13!
        // Bars 6–7: Resolving horn sigh over Dm9 -> G13
        [6, 0, 14, 4, 0.88, 0], [6, 6, 12, 3, 0.84, 0], [6, 10, 11, 4, 0.86, 0],
        [7, 0, 12, 7, 0.88, 0],
        // Bars 8–11: Second 8 bars — lyrical upper arc over Am9 -> Fmaj9 -> Dm9 -> E7alt
        [8, 2, 19, 4, 0.94, -1], [8, 8, 21, 4, 0.96, 0], [8, 14, 19, 2, 0.9, 0],
        [9, 0, 17, 5, 0.92, 0], [9, 8, 16, 4, 0.88, 0],
        [10, 0, 14, 4, 0.88, 0], [10, 6, 16, 4, 0.9, 0], [10, 12, 14, 3, 0.84, 0],
        [11, 0, 11, 7, 0.86, 0],
        // Bars 12–15: Warm closing horn phrase
        [12, 2, 12, 4, 0.86, 0], [12, 8, 16, 4, 0.92, 0],
        [13, 0, 17, 5, 0.92, -1], [13, 8, 14, 4, 0.86, 0],
        [14, 0, 16, 4, 0.9, 0], [14, 6, 14, 3, 0.86, 0], [14, 10, 12, 4, 0.84, 0],
        [15, 0, 11, 4, 0.84, 0], [15, 6, 12, 7, 0.88, 0],
      ],
      [{ quoteId: 'blue_monk', bar: 4, step: 0, transpose: 12, velScale: 1.0 }],
      16
    ),
    counter: buildCounterMelody(60, COUNTER_PATTERNS.majorWarm),
  }),

  // ---------------------------------------------------------------------------
  // 4. MIDNIGHT DESK (C minor — root MIDI 60)
  //    Quotes: take_five (A), round_midnight (B), so_what (Bridge)
  // ---------------------------------------------------------------------------
  midnight_desk: Object.freeze({
    A: buildLyricalSectionMelody(
      60,
      [
        // Bar 0–1: "Take Five" iconic minor climb & drop over Cm9 -> Abmaj9!
        // Bar 2–3: Nocturnal kalimba response over Fm9 -> G7alt
        [2, 2, 15, 4, 0.88, 0], [2, 8, 17, 4, 0.92, 0], [2, 14, 15, 2, 0.86, 0],
        [3, 0, 14, 7, 0.88, 0], [3, 12, 11, 3, 0.8, 0],
        // Bar 4–5: Midnight study reflection over Cm9 -> Ebmaj9
        [4, 0, 12, 4, 0.88, 0], [4, 6, 15, 4, 0.92, 0], [4, 12, 19, 3, 0.94, 0],
        [5, 0, 17, 5, 0.9, 0], [5, 8, 15, 3, 0.86, 0], [5, 12, 14, 3, 0.84, 0],
        // Bar 6–7: Dm7b5 -> G7sus4 cool close
        [6, 0, 15, 3, 0.88, 0], [6, 4, 14, 3, 0.86, 0], [6, 8, 12, 3, 0.84, 0], [6, 12, 10, 3, 0.8, 0],
        [7, 0, 12, 9, 0.88, 0],
      ],
      [{ quoteId: 'take_five', bar: 0, step: 0, transpose: 12, velScale: 1.0 }],
      8
    ),
    B: buildLyricalSectionMelody(
      60,
      [
        // Bar 0–1: "'Round Midnight" nocturnal arpeggio & sigh over Abmaj9 -> Bb13!
        // Bar 2–3: Dreamy high-register kalimba float over Ebmaj9 -> Cm9
        [2, 0, 19, 4, 0.94, 0], [2, 6, 22, 4, 0.96, 0], [2, 12, 19, 3, 0.88, 0],
        [3, 0, 17, 6, 0.9, 0], [3, 10, 15, 4, 0.84, 0],
        // Bar 4–5: Descending late-night ballad phrase over Fm9 -> Gm7
        [4, 2, 17, 3, 0.9, 0], [4, 6, 15, 3, 0.88, 0], [4, 10, 14, 4, 0.86, 0],
        [5, 0, 12, 5, 0.86, 0], [5, 8, 14, 4, 0.86, 0],
        // Bar 6–7: Abmaj9 -> G7alt smoky sigh
        [6, 0, 15, 5, 0.92, 0], [6, 8, 14, 4, 0.86, 0],
        [7, 0, 11, 8, 0.86, 0],
      ],
      [{ quoteId: 'round_midnight', bar: 0, step: 2, transpose: 12, velScale: 1.0 }],
      8
    ),
    bridge: buildLyricalSectionMelody(
      60,
      [
        // Bars 0–3: Airy jazz flute modal solo over Fm9 -> Bb13 -> Ebmaj9 -> Abmaj9
        [0, 2, 17, 5, 0.9, -1], [0, 10, 15, 4, 0.86, 0],
        [1, 0, 14, 5, 0.88, 0], [1, 8, 12, 4, 0.84, 0],
        [2, 0, 15, 4, 0.9, 0], [2, 6, 19, 5, 0.94, -1],
        [3, 0, 17, 7, 0.9, 0],
        // Bars 4–5: "So What" Miles Davis Dorian call & two-note answer over Dm7b5 -> G7alt -> Cm9!
        // Bars 6–7: Breathy flute tail
        [6, 2, 15, 4, 0.88, 0], [6, 8, 14, 4, 0.86, 0],
        [7, 0, 12, 7, 0.86, 0],
        // Bars 8–11: Second 8 bars — nocturnal climb & release
        [8, 0, 19, 4, 0.94, -1], [8, 6, 22, 4, 0.96, 0], [8, 12, 19, 3, 0.9, 0],
        [9, 0, 17, 5, 0.92, 0], [9, 8, 15, 4, 0.88, 0],
        [10, 0, 14, 4, 0.88, 0], [10, 6, 15, 4, 0.9, 0], [10, 12, 17, 3, 0.9, 0],
        [11, 0, 15, 7, 0.9, 0],
        // Bars 12–15: Velvet flute return to Verse A
        [12, 0, 17, 4, 0.92, 0], [12, 6, 15, 4, 0.88, 0], [12, 12, 14, 3, 0.84, 0],
        [13, 0, 12, 5, 0.86, 0], [13, 8, 11, 4, 0.84, 0],
        [14, 0, 14, 4, 0.88, 0], [14, 6, 15, 4, 0.88, 0],
        [15, 0, 11, 4, 0.84, 0], [15, 6, 12, 7, 0.88, 0],
      ],
      [{ quoteId: 'so_what', bar: 4, step: 0, transpose: 0, velScale: 1.0 }],
      16
    ),
    counter: buildCounterMelody(60, COUNTER_PATTERNS.minorVelvet),
  }),

  // ---------------------------------------------------------------------------
  // 5. AUTUMN COLLAGE (G major — root MIDI 67)
  //    Quotes: st_thomas (A), georgia_sigh (B), giant_steps_cell (Bridge)
  // ---------------------------------------------------------------------------
  autumn_collage: Object.freeze({
    A: buildLyricalSectionMelody(
      67,
      [
        // Bar 0–1: "St. Thomas" sunny calypso-bop bounce over Gmaj9 -> F#m7!
        // Bar 2–3: Breezy autumn flute cadence over Em9 -> Dmaj9
        [2, 0, 12, 3, 0.86, 0], [2, 4, 14, 3, 0.88, 0], [2, 8, 16, 4, 0.92, -1],
        [3, 0, 14, 6, 0.88, 0], [3, 10, 11, 4, 0.82, 0],
        // Bar 4–5: Warm nylon-backed upper phrase over Cmaj9 -> Bm7
        [4, 0, 19, 4, 0.94, 0], [4, 6, 21, 4, 0.96, 0], [4, 12, 19, 3, 0.88, 0],
        [5, 0, 16, 5, 0.9, 0], [5, 8, 14, 4, 0.84, 0],
        // Bar 6–7: Am9 -> D13 leaf-fall cadence
        [6, 0, 12, 3, 0.86, 0], [6, 4, 14, 3, 0.88, 0], [6, 8, 16, 4, 0.92, 0], [6, 13, 14, 2, 0.84, 0],
        [7, 0, 12, 9, 0.88, 0],
      ],
      [{ quoteId: 'st_thomas', bar: 0, step: 0, transpose: 0, velScale: 1.0 }],
      8
    ),
    B: buildLyricalSectionMelody(
      67,
      [
        // Bar 0–1: "Georgia on My Mind" warm soulful ballad sigh over Cmaj9 -> D13!
        // Bar 2–3: Singing major-9th lift over Bm9 -> Em9
        [2, 2, 14, 3, 0.88, 0], [2, 6, 16, 4, 0.92, -1], [2, 12, 19, 3, 0.94, 0],
        [3, 0, 16, 7, 0.9, 0], [3, 12, 14, 3, 0.84, 0],
        // Bar 4–5: Flowing autumn chorus descent over Am9 -> D13
        [4, 0, 17, 4, 0.92, 0], [4, 6, 16, 3, 0.88, 0], [4, 10, 14, 4, 0.86, 0],
        [5, 0, 12, 5, 0.86, 0], [5, 8, 14, 4, 0.86, 0],
        // Bar 6–7: Gmaj9 -> Gmaj7#11 shimmer close
        [6, 0, 16, 5, 0.92, 0], [6, 8, 14, 4, 0.86, 0],
        [7, 0, 12, 9, 0.88, 0],
      ],
      [{ quoteId: 'georgia_sigh', bar: 0, step: 2, transpose: 12, velScale: 1.0 }],
      8
    ),
    bridge: buildLyricalSectionMelody(
      67,
      [
        // Bars 0–3: Sparkling kalimba bridge over Em9 -> Cmaj9 -> Am9 -> B7alt
        [0, 2, 16, 3, 0.88, 0], [0, 6, 19, 4, 0.92, 0], [0, 12, 16, 3, 0.86, 0],
        [1, 0, 14, 5, 0.88, 0], [1, 8, 12, 4, 0.84, 0],
        [2, 0, 14, 4, 0.88, 0], [2, 6, 16, 4, 0.92, 0], [2, 12, 14, 3, 0.86, 0],
        [3, 0, 11, 7, 0.86, 0],
        // Bars 4–7: Playful syncopated kalimba motif
        [4, 2, 12, 3, 0.86, 0], [4, 6, 16, 3, 0.9, 0], [4, 10, 19, 4, 0.94, 0],
        [5, 0, 17, 5, 0.92, 0], [5, 8, 16, 4, 0.88, 0],
        [6, 0, 14, 4, 0.88, 0], [6, 6, 12, 4, 0.86, 0],
        [7, 0, 14, 7, 0.88, 0],
        // Bars 8–9: "Giant Steps" 1-2-3-5 Coltrane digital cell over Em9 -> Cmaj9!
        // Bars 10–15: Graceful autumn resolution back to G
        [10, 0, 16, 4, 0.92, 0], [10, 6, 14, 4, 0.88, 0], [10, 12, 12, 3, 0.84, 0],
        [11, 0, 14, 7, 0.88, 0],
        [12, 0, 17, 4, 0.92, 0], [12, 6, 16, 4, 0.88, 0], [12, 12, 14, 3, 0.86, 0],
        [13, 0, 12, 5, 0.86, 0], [13, 8, 14, 4, 0.86, 0],
        [14, 0, 16, 4, 0.9, 0], [14, 6, 14, 4, 0.86, 0],
        [15, 0, 11, 4, 0.84, 0], [15, 6, 12, 7, 0.88, 0],
      ],
      [{ quoteId: 'giant_steps_cell', bar: 8, step: 0, transpose: 5, velScale: 1.0 }],
      16
    ),
    counter: buildCounterMelody(67, COUNTER_PATTERNS.majorWarm),
  }),

  // ---------------------------------------------------------------------------
  // 6. INKWELL DRIFT (B minor — root MIDI 59)
  //    Quotes: blue_bossa (A), in_a_sentimental_mood (B), footprints (Bridge)
  // ---------------------------------------------------------------------------
  inkwell_drift: Object.freeze({
    A: buildLyricalSectionMelody(
      59,
      [
        // Bar 0–1: "Blue Bossa" descending minor-9th sigh over Bm9 -> Gmaj9!
        // Bar 2–3: Warm vibraphone-kissed bell response over Em9 -> F#m9
        [2, 2, 12, 4, 0.86, 0], [2, 8, 15, 4, 0.9, 0], [2, 14, 17, 2, 0.88, 0],
        [3, 0, 14, 7, 0.88, 0],
        // Bar 4–5: Dreamy nocturnal drift over Bm9 -> Dmaj9
        [4, 2, 19, 4, 0.94, -1], [4, 8, 17, 3, 0.88, 0], [4, 12, 15, 3, 0.86, 0],
        [5, 0, 14, 5, 0.88, 0], [5, 8, 12, 4, 0.84, 0],
        // Bar 6–7: C#m7b5 -> F#7alt resolution
        [6, 0, 15, 4, 0.9, 0], [6, 6, 14, 3, 0.86, 0], [6, 10, 11, 4, 0.84, 0],
        [7, 0, 12, 9, 0.88, 0],
      ],
      [{ quoteId: 'blue_bossa', bar: 0, step: 0, transpose: 12, velScale: 1.0 }],
      8
    ),
    B: buildLyricalSectionMelody(
      59,
      [
        // Bar 0–1: "In a Sentimental Mood" chromatic line cliché over Gmaj9 -> A13!
        // Bar 2–3: Singing minor-9th swell over Dmaj9 -> Bm9
        [2, 2, 15, 4, 0.9, 0], [2, 8, 19, 4, 0.94, -1], [2, 14, 17, 2, 0.88, 0],
        [3, 0, 14, 7, 0.88, 0],
        // Bar 4–5: Lush tape-saturated descent over Em9 -> F#m7
        [4, 0, 17, 4, 0.92, 0], [4, 6, 15, 3, 0.88, 0], [4, 10, 14, 4, 0.86, 0],
        [5, 0, 12, 5, 0.86, 0], [5, 8, 14, 4, 0.86, 0],
        // Bar 6–7: Gmaj9 -> F#7sus4 suspension
        [6, 0, 15, 5, 0.92, 0], [6, 8, 14, 4, 0.86, 0],
        [7, 0, 11, 8, 0.86, 0],
      ],
      [{ quoteId: 'in_a_sentimental_mood', bar: 0, step: 0, transpose: 12, velScale: 1.0 }],
      8
    ),
    bridge: buildLyricalSectionMelody(
      59,
      [
        // Bars 0–3: Muted horn solo over Em9 -> A13 -> Dmaj9 -> Gmaj9
        [0, 2, 17, 5, 0.9, -1], [0, 10, 15, 4, 0.86, 0],
        [1, 0, 14, 5, 0.88, 0], [1, 8, 12, 4, 0.84, 0],
        [2, 0, 15, 4, 0.9, 0], [2, 6, 19, 5, 0.94, -1],
        [3, 0, 17, 7, 0.9, 0],
        // Bars 4–7: Dark lyrical horn melody over C#m7b5 -> F#7alt -> Bm9 -> F#7sus4
        [4, 2, 15, 4, 0.88, 0], [4, 8, 14, 4, 0.86, 0],
        [5, 0, 11, 5, 0.86, 0], [5, 8, 14, 4, 0.88, 0],
        [6, 0, 15, 5, 0.9, 0], [6, 8, 12, 4, 0.84, 0],
        [7, 0, 14, 7, 0.86, 0],
        // Bars 8–9: "Footprints" Wayne Shorter minor-11th crest & drop over Em9 -> A13!
        // Bars 10–15: Velvet horn resolution back to Bm
        [10, 2, 14, 4, 0.88, 0], [10, 8, 15, 4, 0.9, 0], [10, 14, 17, 2, 0.88, 0],
        [11, 0, 15, 7, 0.9, 0],
        [12, 0, 17, 4, 0.92, -1], [12, 6, 15, 4, 0.88, 0], [12, 12, 14, 3, 0.84, 0],
        [13, 0, 12, 5, 0.86, 0], [13, 8, 11, 4, 0.84, 0],
        [14, 0, 14, 4, 0.88, 0], [14, 6, 15, 4, 0.88, 0],
        [15, 0, 11, 4, 0.84, 0], [15, 6, 12, 7, 0.88, 0],
      ],
      [{ quoteId: 'footprints', bar: 8, step: 0, transpose: 7, velScale: 1.0 }],
      16
    ),
    counter: buildCounterMelody(59, COUNTER_PATTERNS.minorVelvet),
  }),

  // ---------------------------------------------------------------------------
  // 7. MEADOW TAPE (D major / relative B minor — root MIDI 62)
  //    Quotes: watermelon_man (A over Bm9!), my_favorite_things (B over Bm9!),
  //            song_for_my_father (Bridge over Bm9!)
  // ---------------------------------------------------------------------------
  meadow_tape: Object.freeze({
    A: buildLyricalSectionMelody(
      62,
      [
        // Bar 0: Sunny meadow pocket opening over Dmaj9
        [0, 0, 16, 3, 0.9, 0], [0, 4, 19, 4, 0.94, 0], [0, 10, 16, 4, 0.86, 0],
        // Bar 1–2: "Watermelon Man" greasy blues-pentatonic hook in B minor (transpose +9) over Bm9 -> Gmaj9!
        // Bar 3: Joyful turnaround answer over A13
        [3, 0, 14, 5, 0.88, 0], [3, 8, 16, 4, 0.9, 0],
        // Bar 4–5: Sparkling kalimba crest over Dmaj9 -> F#m7
        [4, 0, 19, 4, 0.94, 0], [4, 6, 21, 4, 0.96, 0], [4, 12, 19, 3, 0.88, 0],
        [5, 0, 16, 5, 0.9, 0], [5, 8, 14, 4, 0.86, 0],
        // Bar 6–7: Em9 -> A7sus4 sunny close
        [6, 0, 12, 3, 0.86, 0], [6, 4, 14, 3, 0.88, 0], [6, 8, 16, 4, 0.92, 0],
        [7, 0, 12, 9, 0.88, 0],
      ],
      [{ quoteId: 'watermelon_man', bar: 1, step: 0, transpose: 9, velScale: 1.0 }],
      8
    ),
    B: buildLyricalSectionMelody(
      62,
      [
        // Bar 0–1: Bright chorus lift over Gmaj9 -> A13
        [0, 0, 19, 4, 0.94, 0], [0, 6, 21, 4, 0.96, 0], [0, 12, 19, 3, 0.88, 0],
        [1, 0, 17, 5, 0.92, 0], [1, 8, 16, 4, 0.88, 0],
        // Bar 2–3: "My Favorite Things" sparkling chime in B minor (transpose +9) over F#m9 -> Bm9!
        // Bar 4–5: Warm major-9th bounce over Em9 -> A13
        [4, 2, 16, 4, 0.9, 0], [4, 8, 19, 4, 0.94, 0], [4, 14, 16, 2, 0.86, 0],
        [5, 0, 14, 5, 0.88, 0], [5, 8, 12, 4, 0.84, 0],
        // Bar 6–7: Dmaj9 -> Dmaj7#11 meadow glow
        [6, 0, 16, 5, 0.92, 0], [6, 8, 14, 4, 0.88, 0],
        [7, 0, 12, 9, 0.88, 0],
      ],
      [{ quoteId: 'my_favorite_things', bar: 2, step: 0, transpose: 9, velScale: 1.0 }],
      8
    ),
    bridge: buildLyricalSectionMelody(
      62,
      [
        // Bars 0–1: "Song for My Father" soulful minor bossa hook in B minor (transpose +9) over Bm9 -> Gmaj9!
        // Bars 2–3: Rhodes bell answer over Em9 -> F#7alt
        [2, 2, 16, 4, 0.9, 0], [2, 8, 14, 4, 0.88, 0],
        [3, 0, 13, 4, 0.86, 0], [3, 6, 14, 6, 0.88, 0],
        // Bars 4–7: Singing bell improvisation over Bm9 -> E13 -> Em9 -> A7sus4
        [4, 2, 16, 4, 0.9, -1], [4, 8, 19, 4, 0.94, 0], [4, 14, 21, 2, 0.92, 0],
        [5, 0, 19, 5, 0.92, 0], [5, 8, 16, 4, 0.88, 0],
        [6, 0, 14, 4, 0.88, 0], [6, 6, 12, 4, 0.84, 0],
        [7, 0, 14, 7, 0.88, 0],
        // Bars 8–11: Second 8 bars — sunlit upper climb
        [8, 0, 19, 4, 0.94, 0], [8, 6, 21, 4, 0.96, 0], [8, 12, 23, 3, 0.94, 0],
        [9, 0, 21, 5, 0.92, 0], [9, 8, 19, 4, 0.9, 0],
        [10, 0, 16, 4, 0.9, 0], [10, 6, 14, 4, 0.88, 0], [10, 12, 16, 3, 0.86, 0],
        [11, 0, 14, 7, 0.88, 0],
        // Bars 12–15: Smooth cadence back to D major
        [12, 0, 17, 4, 0.92, 0], [12, 6, 16, 4, 0.88, 0], [12, 12, 14, 3, 0.86, 0],
        [13, 0, 12, 5, 0.86, 0], [13, 8, 14, 4, 0.86, 0],
        [14, 0, 16, 4, 0.9, 0], [14, 6, 14, 4, 0.86, 0],
        [15, 0, 11, 4, 0.84, 0], [15, 6, 12, 7, 0.88, 0],
      ],
      [{ quoteId: 'song_for_my_father', bar: 0, step: 0, transpose: 9, velScale: 1.0 }],
      16
    ),
    counter: buildCounterMelody(62, COUNTER_PATTERNS.majorWarm),
  }),

  // ---------------------------------------------------------------------------
  // 8. SCISSORS & TEA (A minor — root MIDI 57)
  //    Quotes: summertime (A), cantaloupe_island (B), moanin (Bridge)
  // ---------------------------------------------------------------------------
  scissors_and_tea: Object.freeze({
    A: buildLyricalSectionMelody(
      57,
      [
        // Bar 0–1: "Summertime" languid blues lullaby on muted horn over Am9 -> Dm9!
        // Bar 2–3: Cozy horn answer over Fmaj9 -> E7sus4
        [2, 2, 12, 4, 0.86, 0], [2, 8, 14, 4, 0.88, 0], [2, 14, 15, 2, 0.88, 0],
        [3, 0, 11, 8, 0.86, -1],
        // Bar 4–5: Warm tea-shop lyrical swell over Am9 -> Cmaj9
        [4, 2, 12, 4, 0.88, 0], [4, 8, 15, 4, 0.92, -1], [4, 14, 17, 2, 0.9, 0],
        [5, 0, 19, 6, 0.94, 0], [5, 10, 15, 4, 0.86, 0],
        // Bar 6–7: Bm7b5 -> E7alt cadence home to Am
        [6, 0, 14, 4, 0.88, 0], [6, 6, 12, 4, 0.86, 0], [6, 12, 11, 3, 0.84, 0],
        [7, 0, 12, 9, 0.88, 0],
      ],
      [{ quoteId: 'summertime', bar: 0, step: 0, transpose: 12, velScale: 1.0 }],
      8
    ),
    B: buildLyricalSectionMelody(
      57,
      [
        // Bar 0–1: "Cantaloupe Island" syncopated modal horn hook over Fmaj9 -> G13!
        // Bar 2–3: Expressive sigh over Cmaj9 -> Am9
        [2, 0, 15, 4, 0.9, -1], [2, 6, 17, 4, 0.92, 0], [2, 12, 15, 3, 0.86, 0],
        [3, 0, 14, 7, 0.88, 0],
        // Bar 4–5: Warm horn climb over Dm9 -> Em7
        [4, 2, 15, 4, 0.9, 0], [4, 8, 17, 4, 0.92, 0], [4, 14, 19, 2, 0.9, 0],
        [5, 0, 17, 5, 0.9, 0], [5, 8, 15, 4, 0.86, 0],
        // Bar 6–7: Fmaj9 -> E7sus4 cozy cadence
        [6, 0, 14, 5, 0.88, 0], [6, 8, 12, 4, 0.84, 0],
        [7, 0, 11, 9, 0.86, 0],
      ],
      [{ quoteId: 'cantaloupe_island', bar: 0, step: 0, transpose: 12, velScale: 1.0 }],
      8
    ),
    bridge: buildLyricalSectionMelody(
      57,
      [
        // Bars 0–3: Kalimba tea-house solo over Dm9 -> G13 -> Cmaj9 -> Fmaj9
        [0, 2, 17, 4, 0.9, 0], [0, 8, 15, 4, 0.86, 0],
        [1, 0, 14, 5, 0.88, 0], [1, 8, 12, 4, 0.84, 0],
        [2, 0, 15, 4, 0.9, 0], [2, 6, 19, 5, 0.94, 0],
        [3, 0, 17, 7, 0.9, 0],
        // Bars 4–5: "Moanin'" soulful blues call over Bm7b5 -> E7alt -> Am9!
        // Bars 6–7: Cozy kalimba tail
        [6, 2, 15, 4, 0.88, 0], [6, 8, 12, 4, 0.84, 0],
        [7, 0, 14, 7, 0.86, 0],
        // Bars 8–11: Second 8 bars — cozy tea-house blues turnaround climb
        [8, 0, 15, 3, 0.9, -1], [8, 4, 17, 3, 0.92, 0], [8, 8, 19, 5, 0.96, 0],
        [9, 0, 20, 4, 0.94, 0], [9, 6, 19, 3, 0.9, 0], [9, 10, 17, 4, 0.88, 0],
        [10, 0, 15, 5, 0.9, -1], [10, 8, 14, 3, 0.86, 0], [10, 12, 12, 3, 0.84, 0],
        [11, 0, 14, 7, 0.88, 0],
        // Bars 12–15: Expressive closing cadence back to Am
        [12, 2, 19, 4, 0.94, 0], [12, 8, 17, 4, 0.9, 0], [12, 14, 15, 2, 0.86, 0],
        [13, 0, 14, 5, 0.88, 0], [13, 8, 12, 4, 0.84, 0],
        [14, 0, 11, 4, 0.86, 0], [14, 6, 14, 4, 0.88, 0], [14, 12, 15, 3, 0.9, 0],
        [15, 0, 14, 3, 0.84, 0], [15, 4, 12, 9, 0.9, 0],
      ],
      [{ quoteId: 'moanin', bar: 4, step: 0, transpose: 12, velScale: 1.0 }],
      16
    ),
    counter: buildCounterMelody(57, COUNTER_PATTERNS.minorVelvet),
  }),
});

/**
 * Returns the unique list of jazz quotation IDs embedded across a given theme's
 * A, B, and Bridge sections.
 *
 * @param {object} theme - Theme object from `LOFI_THEMES`.
 * @returns {string[]} Distinct quotation IDs present in the theme.
 */
export function getThemeQuotationIds(theme) {
  const found = new Set();
  if (!theme?.sections) return [];
  for (const partKey of ['A', 'B', 'bridge']) {
    const mel = theme.sections[partKey]?.melody || [];
    for (let i = 0; i < mel.length; i++) {
      if (mel[i].quoteId) found.add(mel[i].quoteId);
    }
  }
  return Array.from(found);
}
