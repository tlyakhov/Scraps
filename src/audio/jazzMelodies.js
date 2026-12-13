'use strict';

/**
 * Syncopated Lyrical Lo-Fi Jazz Melodies & 24 Jazz Standard Musical Quotations.
 *
 * Designed around authentic jazz solo phrasing rather than square on-the-beat writing:
 *  - Leaves Beat 1 (`step 0`) open across most bars so the boom-bap kick and Rhodes
 *    chord strum breathe cleanly, entering instead via barline anticipations (`step 14/15`
 *    tying across into the next chord), delayed offbeat pickups (`step 2, 3, 6, 7, 10, 11`),
 *    and dotted-eighth / swung-eighth syncopations weaving around the snare backbeats (4 & 12).
 *  - Preserves exact semitone interval DNA for 24 iconic 4–9 note jazz-standard quotations
 *    ("The Lick", "Take Five", "Autumn Leaves", "Blue Bossa", "So What", "Misty",
 *    "The Girl from Ipanema", "'Round Midnight", "Watermelon Man", "Cantaloupe Island", etc.),
 *    3 unique quotations woven organically per theme across all 8 themes.
 */

/**
 * 24 recognizable short jazz-standard quotations (4–9 notes each) with authentic
 * syncopated jazz rhythms (offbeat pickups, barline anticipations, dotted syncopation).
 *
 * Each note tuple is `[stepOffset, semitoneOffset, durSteps, vel, slideSemis?]`:
 *  - `stepOffset`: 16th-note offset from the quotation anchor `(startBar, startStep)`
 *  - `semitoneOffset`: semitone pitch offset relative to the quotation's local key center
 *  - `durSteps`: note length in 16th-note steps (2 = 8th, 3 = dotted 8th, 6 = dotted quarter)
 *  - `vel`: phrasing velocity (`0.65..1.0`)
 *  - `slideSemis`: optional expressive pitch-scoop offset (e.g. `-1` = half-step horn bend up)
 *
 * @readonly
 */
export const JAZZ_QUOTATIONS = Object.freeze({
  // 1. "The Lick" — D E F G E C D (swung offbeat entry, syncopated dotted-quarter E, anticipated D!)
  the_lick: Object.freeze({
    id: 'the_lick',
    name: 'The Lick',
    source: 'Traditional Jazz Vocabulary',
    mode: 'minor',
    notes: Object.freeze([
      [0, 0, 2, 0.8, 0],
      [2, 2, 2, 0.86, 0],
      [4, 3, 2, 0.9, 0],
      [6, 5, 2, 0.95, 0],
      [8, 2, 5, 0.88, 0],
      [13, -2, 2, 0.82, 0],
      [15, 0, 7, 0.94, -1],
    ]),
  }),

  // 2. "Take Five" — Paul Desmond's syncopated upbeat pickup & bluesy #4 peak
  take_five: Object.freeze({
    id: 'take_five',
    name: 'Take Five Motif',
    source: 'Take Five (Paul Desmond)',
    mode: 'minor',
    notes: Object.freeze([
      [0, -5, 2, 0.74, 0],
      [2, 0, 2, 0.86, 0],
      [4, 2, 3, 0.9, 0],
      [7, 3, 2, 0.94, 0],
      [9, 4, 3, 0.98, -1],
      [12, 2, 2, 0.86, 0],
      [14, 0, 4, 0.88, 0],
      [19, -5, 6, 0.82, 0],
    ]),
  }),

  // 3. "Autumn Leaves" — classic 3-note upbeat anacrusis anticipating the sustained target across the barline!
  autumn_leaves: Object.freeze({
    id: 'autumn_leaves',
    name: 'Autumn Leaves Pickup',
    source: 'Autumn Leaves (Joseph Kosma)',
    mode: 'major',
    notes: Object.freeze([
      [0, 4, 2, 0.74, 0],
      [2, 5, 2, 0.82, 0],
      [4, 7, 2, 0.88, 0],
      [6, 12, 10, 0.96, -1],
      [19, 2, 2, 0.74, 0],
      [21, 4, 2, 0.82, 0],
      [23, 5, 2, 0.88, 0],
      [25, 11, 8, 0.92, 0],
    ]),
  }),

  // 4. "Blue Bossa" — authentic bossa-nova offbeat anticipation & lazy descending sigh
  blue_bossa: Object.freeze({
    id: 'blue_bossa',
    name: 'Blue Bossa Sigh',
    source: 'Blue Bossa (Kenny Dorham)',
    mode: 'minor',
    notes: Object.freeze([
      [0, 7, 6, 0.94, -1],
      [7, 5, 2, 0.84, 0],
      [9, 3, 3, 0.88, 0],
      [12, 2, 2, 0.82, 0],
      [14, 0, 6, 0.9, 0],
      [21, -2, 3, 0.8, 0],
      [24, 0, 6, 0.86, 0],
    ]),
  }),

  // 5. "So What" — Miles Davis Dorian modal pickup answered by the iconic offbeat two-note sigh
  so_what: Object.freeze({
    id: 'so_what',
    name: 'So What Call & Answer',
    source: 'So What (Miles Davis)',
    mode: 'minor',
    notes: Object.freeze([
      [0, 2, 2, 0.76, 0],
      [2, 7, 2, 0.84, 0],
      [4, 9, 2, 0.88, 0],
      [6, 10, 3, 0.92, 0],
      [9, 12, 2, 0.95, 0],
      [11, 14, 3, 0.96, 0],
      [14, 12, 3, 0.86, 0],
      [20, 14, 3, 0.92, 0],
      [23, 12, 6, 0.88, 0],
    ]),
  }),

  // 6. "All The Things You Are" — floating anticipated guide-tone ballad suspensions
  all_the_things: Object.freeze({
    id: 'all_the_things',
    name: 'All The Things Arc',
    source: 'All The Things You Are (Jerome Kern)',
    mode: 'major',
    notes: Object.freeze([
      [0, 12, 7, 0.92, -1],
      [9, 11, 6, 0.88, 0],
      [17, 9, 5, 0.88, 0],
      [23, 7, 3, 0.84, 0],
      [27, 11, 3, 0.92, 0],
      [30, 12, 7, 0.94, 0],
    ]),
  }),

  // 7. "Fly Me to the Moon" — swung syncopated descending cascade & upbeat rebound
  fly_me_to_the_moon: Object.freeze({
    id: 'fly_me_to_the_moon',
    name: 'Fly Me Cascade',
    source: 'Fly Me to the Moon (Bart Howard)',
    mode: 'major',
    notes: Object.freeze([
      [0, 12, 3, 0.92, 0],
      [3, 11, 2, 0.84, 0],
      [5, 9, 2, 0.84, 0],
      [7, 7, 4, 0.88, 0],
      [11, 5, 3, 0.9, 0],
      [14, 7, 2, 0.82, 0],
      [16, 9, 2, 0.88, 0],
      [18, 12, 3, 0.95, 0],
      [21, 11, 7, 0.9, 0],
    ]),
  }),

  // 8. "Misty" — Erroll Garner rubato-feel anticipated ballad leap & lazy chromatic tumble
  misty: Object.freeze({
    id: 'misty',
    name: 'Misty Ballad Turn',
    source: 'Misty (Erroll Garner)',
    mode: 'major',
    notes: Object.freeze([
      [0, 16, 6, 0.94, -1],
      [7, 12, 3, 0.86, 0],
      [11, 7, 2, 0.78, 0],
      [13, 9, 2, 0.84, 0],
      [15, 11, 2, 0.88, 0],
      [17, 12, 4, 0.92, 0],
      [21, 14, 3, 0.94, 0],
      [24, 12, 6, 0.86, 0],
    ]),
  }),

  // 9. "The Girl from Ipanema" — authentic Jobim bossa-nova offbeat 9th-to-7th sway
  girl_from_ipanema: Object.freeze({
    id: 'girl_from_ipanema',
    name: 'Ipanema Bossa Sway',
    source: 'The Girl from Ipanema (Jobim)',
    mode: 'major',
    notes: Object.freeze([
      [0, 19, 3, 0.92, 0],
      [3, 16, 3, 0.84, 0],
      [6, 16, 2, 0.82, 0],
      [8, 14, 5, 0.9, 0],
      [13, 19, 3, 0.94, 0],
      [16, 16, 3, 0.86, 0],
      [19, 16, 2, 0.82, 0],
      [21, 14, 6, 0.88, 0],
    ]),
  }),

  // 10. "In a Sentimental Mood" — velvety anticipated chromatic line cliché
  in_a_sentimental_mood: Object.freeze({
    id: 'in_a_sentimental_mood',
    name: 'Sentimental Line Cliche',
    source: 'In a Sentimental Mood (Duke Ellington)',
    mode: 'minor',
    notes: Object.freeze([
      [0, 12, 5, 0.92, 0],
      [5, 11, 4, 0.88, 0],
      [9, 10, 4, 0.86, 0],
      [13, 9, 4, 0.9, -1],
      [17, 10, 3, 0.88, 0],
      [20, 12, 7, 0.94, 0],
    ]),
  }),

  // 11. "Watermelon Man" — funky offbeat soul-jazz #4 bend hook
  watermelon_man: Object.freeze({
    id: 'watermelon_man',
    name: 'Watermelon Blues Hook',
    source: 'Watermelon Man (Herbie Hancock)',
    mode: 'minor',
    notes: Object.freeze([
      [0, 0, 2, 0.84, 0],
      [2, 3, 3, 0.9, 0],
      [5, 5, 2, 0.92, 0],
      [7, 6, 4, 0.98, -1],
      [11, 5, 2, 0.86, 0],
      [13, 3, 2, 0.84, 0],
      [15, 0, 6, 0.9, 0],
    ]),
  }),

  // 12. "Cantaloupe Island" — Herbie Hancock's iconic dotted-eighth syncopated horn motif
  cantaloupe_island: Object.freeze({
    id: 'cantaloupe_island',
    name: 'Cantaloupe Horn Hook',
    source: 'Cantaloupe Island (Herbie Hancock)',
    mode: 'minor',
    notes: Object.freeze([
      [0, 7, 2, 0.8, 0],
      [2, 12, 4, 0.92, 0],
      [6, 14, 2, 0.9, 0],
      [8, 15, 5, 0.96, -1],
      [13, 14, 2, 0.86, 0],
      [15, 12, 3, 0.86, 0],
      [19, 7, 6, 0.84, 0],
    ]),
  }),

  // 13. "'Round Midnight" — Monk's offbeat nocturnal rising arpeggio & hanging sigh
  round_midnight: Object.freeze({
    id: 'round_midnight',
    name: 'Midnight Arpeggio Sigh',
    source: "'Round Midnight (Thelonious Monk)",
    mode: 'minor',
    notes: Object.freeze([
      [0, -5, 2, 0.76, 0],
      [2, 0, 2, 0.86, 0],
      [4, 2, 3, 0.9, 0],
      [7, 3, 5, 0.96, -1],
      [12, 2, 2, 0.84, 0],
      [14, 0, 3, 0.84, 0],
      [17, -1, 7, 0.88, 0],
    ]),
  }),

  // 14. "Summertime" — languid behind-the-beat swaying blues lullaby
  summertime: Object.freeze({
    id: 'summertime',
    name: 'Summertime Lullaby',
    source: 'Summertime (George Gershwin)',
    mode: 'minor',
    notes: Object.freeze([
      [0, 7, 4, 0.92, -1],
      [5, 3, 4, 0.86, 0],
      [9, 7, 6, 0.94, 0],
      [15, 5, 2, 0.84, 0],
      [17, 3, 2, 0.86, 0],
      [19, 5, 2, 0.88, 0],
      [21, 7, 4, 0.92, 0],
      [25, 3, 3, 0.84, 0],
      [28, 0, 6, 0.88, 0],
    ]),
  }),

  // 15. "My Favorite Things" — cross-rhythm 3-over-4 lilt chime (Coltrane)
  my_favorite_things: Object.freeze({
    id: 'my_favorite_things',
    name: 'Favorite Things Chime',
    source: 'My Favorite Things (Coltrane / Rodgers)',
    mode: 'minor',
    notes: Object.freeze([
      [0, 0, 3, 0.84, 0],
      [3, 7, 3, 0.94, 0],
      [6, 7, 3, 0.86, 0],
      [9, 2, 4, 0.9, 0],
      [13, 0, 2, 0.82, 0],
      [15, 0, 2, 0.84, 0],
      [17, 7, 4, 0.94, 0],
      [21, 0, 6, 0.88, 0],
    ]),
  }),

  // 16. "St. Thomas" — Sonny Rollins calypso-bop offbeat bounce
  st_thomas: Object.freeze({
    id: 'st_thomas',
    name: 'St. Thomas Calypso Bounce',
    source: 'St. Thomas (Sonny Rollins)',
    mode: 'major',
    notes: Object.freeze([
      [0, 7, 2, 0.82, 0],
      [2, 12, 3, 0.94, 0],
      [5, 11, 2, 0.86, 0],
      [7, 12, 3, 0.94, 0],
      [10, 9, 3, 0.9, 0],
      [13, 7, 3, 0.86, 0],
      [16, 5, 2, 0.84, 0],
      [18, 4, 6, 0.88, 0],
    ]),
  }),

  // 17. "Song for My Father" — Horace Silver's classic anticipated bossa-soul hook
  song_for_my_father: Object.freeze({
    id: 'song_for_my_father',
    name: 'Song for My Father Hook',
    source: 'Song for My Father (Horace Silver)',
    mode: 'minor',
    notes: Object.freeze([
      [0, 7, 2, 0.8, 0],
      [2, 10, 2, 0.88, 0],
      [4, 12, 2, 0.92, 0],
      [6, 14, 7, 0.98, -1],
      [13, 12, 2, 0.88, 0],
      [15, 10, 2, 0.86, 0],
      [17, 7, 6, 0.88, 0],
    ]),
  }),

  // 18. "Blue Monk" — Monk's witty offbeat chromatic climbing thirds
  blue_monk: Object.freeze({
    id: 'blue_monk',
    name: 'Blue Monk Chromatic Walk',
    source: 'Blue Monk (Thelonious Monk)',
    mode: 'major',
    notes: Object.freeze([
      [0, 4, 2, 0.84, 0],
      [2, 5, 2, 0.88, 0],
      [4, 6, 3, 0.92, 0],
      [7, 7, 4, 0.96, 0],
      [11, 9, 2, 0.9, 0],
      [13, 7, 2, 0.84, 0],
      [15, 4, 6, 0.88, 0],
    ]),
  }),

  // 19. "Moanin'" — Bobby Timmons' punchy syncopated gospel-jazz call
  moanin: Object.freeze({
    id: 'moanin',
    name: "Moanin' Blues Call",
    source: "Moanin' (Bobby Timmons)",
    mode: 'minor',
    notes: Object.freeze([
      [0, 0, 2, 0.82, 0],
      [2, 3, 2, 0.9, 0],
      [4, 5, 3, 0.94, 0],
      [7, 6, 2, 0.98, -1],
      [9, 5, 2, 0.9, 0],
      [11, 3, 2, 0.86, 0],
      [13, 0, 2, 0.88, 0],
      [15, -2, 2, 0.82, 0],
      [17, 0, 6, 0.92, 0],
    ]),
  }),

  // 20. "Giant Steps" — crisp offbeat Coltrane 1-2-3-5 bop cell
  giant_steps_cell: Object.freeze({
    id: 'giant_steps_cell',
    name: 'Coltrane 1-2-3-5 Cell',
    source: 'Giant Steps Vocabulary (John Coltrane)',
    mode: 'major',
    notes: Object.freeze([
      [0, 0, 2, 0.84, 0],
      [2, 2, 2, 0.88, 0],
      [4, 4, 3, 0.92, 0],
      [7, 7, 3, 0.96, 0],
      [10, 9, 2, 0.9, 0],
      [12, 11, 2, 0.94, 0],
      [14, 12, 6, 0.92, 0],
    ]),
  }),

  // 21. "Georgia on My Mind" — soulful delayed 3rd-to-6th ballad suspension
  georgia_sigh: Object.freeze({
    id: 'georgia_sigh',
    name: 'Georgia Soul Sigh',
    source: 'Georgia on My Mind (Hoagy Carmichael)',
    mode: 'major',
    notes: Object.freeze([
      [0, 4, 4, 0.88, -1],
      [5, 9, 6, 0.96, 0],
      [11, 7, 4, 0.9, 0],
      [15, 4, 2, 0.84, 0],
      [17, 2, 3, 0.86, 0],
      [21, 0, 7, 0.88, 0],
    ]),
  }),

  // 22. "Satin Doll" — cheeky syncopated Ellington ii-V step-up
  satin_doll: Object.freeze({
    id: 'satin_doll',
    name: 'Satin Doll Step-Up',
    source: 'Satin Doll (Duke Ellington)',
    mode: 'major',
    notes: Object.freeze([
      [0, 9, 2, 0.88, 0],
      [2, 7, 2, 0.8, 0],
      [4, 9, 3, 0.9, 0],
      [7, 7, 2, 0.82, 0],
      [9, 9, 4, 0.92, 0],
      [16, 11, 2, 0.92, 0],
      [18, 9, 3, 0.86, 0],
      [21, 11, 6, 0.96, 0],
    ]),
  }),

  // 23. "Footprints" — Wayne Shorter cross-beat minor-11th rise & dark descent
  footprints: Object.freeze({
    id: 'footprints',
    name: 'Footprints Modal Crest',
    source: 'Footprints (Wayne Shorter)',
    mode: 'minor',
    notes: Object.freeze([
      [0, 7, 3, 0.86, 0],
      [3, 12, 3, 0.92, 0],
      [6, 14, 3, 0.94, 0],
      [9, 15, 5, 0.98, -1],
      [14, 12, 3, 0.88, 0],
      [17, 10, 3, 0.86, 0],
      [21, 7, 6, 0.88, 0],
    ]),
  }),

  // 24. "Cry Me a River" — smoky behind-the-beat chromatic 9th-to-5th melt
  cry_me_a_river_turn: Object.freeze({
    id: 'cry_me_a_river_turn',
    name: 'Smoky Chromatic Turnaround',
    source: 'Cry Me a River (Arthur Hamilton)',
    mode: 'major',
    notes: Object.freeze([
      [0, 14, 3, 0.94, -1],
      [3, 12, 2, 0.88, 0],
      [5, 11, 2, 0.9, 0],
      [7, 10, 4, 0.94, 0],
      [11, 9, 3, 0.9, 0],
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
 * Compiles composed syncopated jazz phrase tuples + embedded jazz quotation placements into
 * a sorted, collision-free, immutable array of lead notes anchored on `rootLeadMidi`.
 *
 * @param {number} rootLeadMidi - Tonic MIDI pitch for the theme's lead register (e.g. `65` = F4).
 * @param {Array<[number, number, number, number, number?, number?]>} phraseTuples - Composed lyrical notes.
 * @param {Array<{quoteId:string, bar:number, step:number, transpose?:number, velScale?:number}>} [quotes=[]] - Embedded quotations.
 * @param {number} [totalBars=8] - Section bar length (`8` for A/B, `16` for Bridge).
 * @returns {ReadonlyArray<{bar:number, step:number, note:number, dur:number, vel:number, slide:number, quoteId:string|null}>}
 */
export function buildLyricalSectionMelody(rootLeadMidi, phraseTuples, quotes = [], totalBars = 8) {
  const byAbsStep = new Map();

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

  for (let q = 0; q < quotes.length; q++) {
    const { quoteId, bar, step, transpose = 0, velScale = 1.0 } = quotes[q];
    const qNotes = expandQuotation(quoteId, bar, step, transpose, totalBars, velScale);
    if (!qNotes.length) continue;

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
 * Compiles delicate syncopated counter-melody fills (tucked offbeat between lead phrases).
 *
 * @param {number} rootLeadMidi - Theme tonic MIDI pitch.
 * @param {Array<[number, number, number, number, number?]>} tuples - Counter-melody notes.
 * @returns {ReadonlyArray<{bar:number, step:number, note:number, dur:number, vel:number, slide:number, quoteId:null}>}
 */
export function buildCounterMelody(rootLeadMidi, tuples) {
  return Object.freeze(
    tuples.map(([bar, step, semi, dur, vel = 0.44]) =>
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
 * Syncopated offbeat counter-melody answer sparkles (landing on `& of 3` / `a of 3` / `& of 4`).
 */
export const COUNTER_PATTERNS = Object.freeze({
  majorWarm: Object.freeze([
    [0, 11, 23, 2, 0.4], [0, 14, 24, 3, 0.44],
    [1, 10, 21, 3, 0.42], [1, 14, 19, 4, 0.4],
    [2, 11, 24, 2, 0.44], [2, 14, 23, 3, 0.42],
    [3, 10, 19, 3, 0.42], [3, 14, 21, 4, 0.44],
    [4, 11, 26, 2, 0.44], [4, 14, 24, 3, 0.46],
    [5, 10, 21, 3, 0.42], [5, 14, 19, 3, 0.4],
    [6, 11, 23, 2, 0.44], [6, 14, 24, 3, 0.46],
    [7, 10, 19, 6, 0.44],
  ]),
  minorVelvet: Object.freeze([
    [0, 11, 22, 2, 0.4], [0, 14, 19, 3, 0.44],
    [1, 10, 24, 3, 0.42], [1, 14, 22, 4, 0.4],
    [2, 11, 19, 2, 0.42], [2, 14, 22, 3, 0.44],
    [3, 10, 23, 3, 0.42], [3, 14, 19, 4, 0.42],
    [4, 11, 24, 2, 0.44], [4, 14, 22, 3, 0.46],
    [5, 10, 19, 3, 0.42], [5, 14, 17, 3, 0.4],
    [6, 11, 20, 2, 0.44], [6, 14, 19, 3, 0.44],
    [7, 10, 19, 6, 0.44],
  ]),
});

// =============================================================================
// 8 Syncopated Theme Melody Suites (24 Unique Jazz Quotations — Low Downbeat!)
// =============================================================================

export const THEME_MELODIES = Object.freeze({
  // ---------------------------------------------------------------------------
  // 1. PAPER RAIN (F major — root MIDI 65)
  //    Quotes: misty (A @0:3), girl_from_ipanema (B @0:2), the_lick (Bridge @3:14!)
  // ---------------------------------------------------------------------------
  paper_rain: Object.freeze({
    A: buildLyricalSectionMelody(
      65,
      [
        // Bar 0–1: Misty ballad entry delayed to step 3 ("a of 1") — beat 1 breathes!
        // Bar 2–3: Offbeat Dm9 -> Cmaj9 answer anticipating bar 3 on step 14!
        [2, 2, 14, 3, 0.86, 0], [2, 5, 12, 2, 0.8, 0], [2, 7, 9, 4, 0.88, 0], [2, 11, 11, 3, 0.78, 0], [2, 14, 14, 7, 0.92, -1],
        [3, 10, 12, 4, 0.78, 0], [3, 15, 16, 2, 0.82, 0],
        // Bar 4–5: Syncopated Bbmaj9 -> Am7 anticipation across barline
        [4, 2, 17, 4, 0.92, -1], [4, 6, 16, 2, 0.84, 0], [4, 9, 14, 4, 0.88, 0], [4, 14, 11, 6, 0.86, 0],
        [5, 7, 9, 3, 0.8, 0], [5, 11, 12, 3, 0.84, 0], [5, 14, 14, 3, 0.88, 0],
        // Bar 6–7: Gm9 -> C13 offbeat jazz cadence anticipating final F resolution on 6:14
        [6, 3, 16, 3, 0.92, 0], [6, 7, 14, 2, 0.86, 0], [6, 9, 12, 3, 0.82, 0], [6, 12, 11, 2, 0.82, 0], [6, 14, 12, 9, 0.88, 0],
        [7, 10, 14, 4, 0.78, 0],
      ],
      [{ quoteId: 'misty', bar: 0, step: 3, transpose: 0, velScale: 1.0 }],
      8
    ),
    B: buildLyricalSectionMelody(
      65,
      [
        // Bar 0–1: Girl from Ipanema entering on "& of 1" (step 2) with authentic Jobim bossa syncopation!
        // Bar 2–3: Soaring offbeat answer over Am9 -> Dm9
        [2, 2, 16, 3, 0.9, 0], [2, 6, 19, 4, 0.95, -1], [2, 11, 21, 3, 0.92, 0], [2, 14, 17, 7, 0.9, 0],
        [3, 9, 16, 3, 0.82, 0], [3, 14, 17, 4, 0.88, 0],
        // Bar 4–5: Syncopated descending jazz step-back over Gm9 -> C13
        [4, 3, 16, 3, 0.86, 0], [4, 7, 14, 3, 0.86, 0], [4, 11, 12, 3, 0.84, 0], [4, 14, 14, 6, 0.9, -1],
        [5, 7, 16, 3, 0.88, 0], [5, 11, 14, 3, 0.84, 0], [5, 14, 16, 5, 0.92, 0],
        // Bar 6–7: Warm Fmaj9 -> Fmaj7#11 shimmer resolution
        [6, 6, 14, 3, 0.86, 0], [6, 10, 12, 3, 0.84, 0], [6, 14, 11, 3, 0.82, 0],
        [7, 2, 12, 9, 0.88, 0],
      ],
      [{ quoteId: 'girl_from_ipanema', bar: 0, step: 2, transpose: -5, velScale: 1.0 }],
      8
    ),
    bridge: buildLyricalSectionMelody(
      65,
      [
        // Bars 0–3: Breathy jazz flute solo over Dm9 -> Bm7b5 -> Bbmaj9 -> A7alt (beat 1 open!)
        [0, 3, 12, 4, 0.84, 0], [0, 9, 14, 3, 0.88, 0], [0, 14, 16, 5, 0.92, -1],
        [1, 6, 14, 3, 0.84, 0], [1, 10, 12, 3, 0.82, 0], [1, 14, 10, 5, 0.88, 0],
        [2, 6, 14, 4, 0.92, 0], [2, 11, 12, 3, 0.84, 0], [2, 14, 11, 7, 0.86, 0],
        [3, 10, 9, 3, 0.8, 0],
        // Bar 3:14–4:15: "The Lick" entering on "& of 4" pickup into Dm9 -> G13!
        // Bars 5–7: Cool syncopated flute tail into Gm9 -> C7sus4
        [5, 10, 12, 3, 0.84, 0], [5, 14, 14, 4, 0.88, 0],
        [6, 3, 16, 3, 0.9, 0], [6, 7, 14, 3, 0.86, 0], [6, 11, 12, 5, 0.84, 0],
        [7, 6, 14, 3, 0.8, 0], [7, 11, 16, 3, 0.84, 0], [7, 14, 17, 6, 0.94, -1],
        // Bars 8–11: Second 8 bars — anticipated upper climb & syncopated descent
        [8, 6, 19, 4, 0.96, 0], [8, 11, 21, 3, 0.92, 0], [8, 14, 19, 6, 0.92, 0],
        [9, 7, 17, 3, 0.88, 0], [9, 11, 16, 3, 0.86, 0], [9, 14, 14, 5, 0.88, 0],
        [10, 6, 16, 4, 0.9, 0], [10, 11, 12, 3, 0.84, 0], [10, 14, 14, 7, 0.86, 0],
        [11, 10, 16, 3, 0.84, 0], [11, 14, 17, 5, 0.92, 0],
        // Bars 12–15: Silky behind-the-beat turnaround back to Verse A
        [12, 6, 16, 3, 0.88, 0], [12, 10, 14, 3, 0.84, 0], [12, 14, 12, 6, 0.86, 0],
        [13, 7, 9, 4, 0.82, 0], [13, 13, 14, 3, 0.88, 0],
        [14, 2, 16, 3, 0.9, 0], [14, 6, 14, 4, 0.86, 0], [14, 11, 11, 4, 0.82, 0],
        [15, 2, 12, 8, 0.88, 0],
      ],
      [{ quoteId: 'the_lick', bar: 3, step: 14, transpose: 9, velScale: 1.0 }],
      16
    ),
    counter: buildCounterMelody(65, COUNTER_PATTERNS.majorWarm),
  }),

  // ---------------------------------------------------------------------------
  // 2. ORIGAMI SUNSET (Eb major — root MIDI 63)
  //    Quotes: fly_me_to_the_moon (A @1:14), satin_doll (B @0:2), cry_me_a_river_turn (Bridge @7:14)
  // ---------------------------------------------------------------------------
  origami_sunset: Object.freeze({
    A: buildLyricalSectionMelody(
      63,
      [
        // Bar 0–1: Laid-back muted horn opening entering on step 2 & anticipating bar 1 on 0:14
        [0, 2, 14, 4, 0.88, -1], [0, 7, 16, 3, 0.92, 0], [0, 11, 19, 3, 0.94, 0], [0, 14, 16, 6, 0.88, 0],
        [1, 7, 14, 3, 0.84, 0], [1, 11, 12, 2, 0.8, 0],
        // Bar 1:14–3:7: "Fly Me to the Moon" cascade anticipating Fm9 -> Bb13 on "& of 4"!
        // Bar 4–5: Golden-hour syncopated answer over Ebmaj9 -> Gm7
        [4, 2, 19, 4, 0.94, -1], [4, 7, 16, 3, 0.88, 0], [4, 11, 14, 3, 0.84, 0], [4, 14, 12, 6, 0.86, 0],
        [5, 7, 14, 3, 0.86, 0], [5, 11, 16, 3, 0.9, 0], [5, 14, 17, 5, 0.92, 0],
        // Bar 6–7: Abmaj9 -> Bb7sus4 offbeat cadence
        [6, 6, 16, 3, 0.88, 0], [6, 10, 14, 3, 0.84, 0], [6, 14, 12, 9, 0.88, 0],
        [7, 10, 14, 4, 0.8, 0],
      ],
      [{ quoteId: 'fly_me_to_the_moon', bar: 1, step: 14, transpose: 0, velScale: 1.0 }],
      8
    ),
    B: buildLyricalSectionMelody(
      63,
      [
        // Bar 0–1: "Satin Doll" playful step-up entering on "& of 1" (step 2) over Abmaj9 -> Gm7
        // Bar 2–3: Lush horn swell anticipating bar 3 on 2:14
        [2, 2, 16, 4, 0.9, -1], [2, 7, 14, 3, 0.86, 0], [2, 11, 12, 3, 0.84, 0], [2, 14, 19, 7, 0.94, -1],
        [3, 10, 16, 3, 0.84, 0], [3, 14, 21, 5, 0.95, 0],
        // Bar 4–5: Sunset descent over Abmaj9 -> Bb13
        [4, 6, 19, 3, 0.9, 0], [4, 10, 17, 3, 0.88, 0], [4, 14, 16, 6, 0.9, 0],
        [5, 7, 14, 3, 0.84, 0], [5, 11, 12, 3, 0.82, 0], [5, 14, 14, 5, 0.88, 0],
        // Bar 6–7: Cm9 -> Bb13 offbeat resolution
        [6, 6, 16, 4, 0.92, 0], [6, 11, 14, 3, 0.86, 0], [6, 14, 12, 8, 0.86, 0],
        [7, 10, 14, 4, 0.8, 0],
      ],
      [{ quoteId: 'satin_doll', bar: 0, step: 2, transpose: 0, velScale: 1.0 }],
      8
    ),
    bridge: buildLyricalSectionMelody(
      63,
      [
        // Bars 0–3: Twilight Rhodes solo over Cm9 -> Abmaj9 -> Dm7b5 -> G7alt
        [0, 3, 12, 4, 0.86, 0], [0, 9, 14, 3, 0.88, 0], [0, 14, 16, 4, 0.92, 0],
        [1, 3, 19, 5, 0.94, -1], [1, 10, 16, 4, 0.86, 0], [1, 14, 14, 5, 0.88, 0],
        [2, 6, 12, 3, 0.84, 0], [2, 10, 11, 3, 0.86, 0], [2, 14, 12, 7, 0.88, 0],
        [3, 10, 14, 3, 0.82, 0], [3, 14, 16, 5, 0.9, 0],
        // Bars 4–7: Singing middle-register bluesy ballad phrase
        [4, 6, 17, 3, 0.92, 0], [4, 10, 16, 3, 0.88, 0], [4, 14, 14, 6, 0.86, 0],
        [5, 7, 12, 4, 0.84, 0], [5, 14, 17, 6, 0.92, -1],
        [6, 7, 16, 4, 0.88, 0], [6, 14, 14, 7, 0.86, 0],
        [7, 10, 12, 3, 0.82, 0],
        // Bar 7:14–8:14: "Cry Me a River" smoky chromatic melt anticipating bar 8 on "& of 4"!
        // Bars 9–15: Sweeping syncopated golden-hour finish back to Eb
        [9, 10, 12, 4, 0.86, 0], [9, 14, 16, 5, 0.92, 0],
        [10, 6, 19, 4, 0.95, 0], [10, 11, 17, 6, 0.92, 0],
        [11, 6, 16, 4, 0.86, 0], [11, 14, 14, 5, 0.88, 0],
        [12, 6, 12, 4, 0.86, 0], [12, 11, 14, 3, 0.84, 0], [12, 14, 16, 6, 0.9, -1],
        [13, 7, 14, 4, 0.86, 0], [13, 14, 12, 5, 0.86, 0],
        [14, 6, 11, 4, 0.84, 0], [14, 11, 14, 3, 0.86, 0], [14, 14, 12, 9, 0.88, 0],
        [15, 10, 11, 4, 0.8, 0],
      ],
      [{ quoteId: 'cry_me_a_river_turn', bar: 7, step: 14, transpose: 0, velScale: 1.0 }],
      16
    ),
    counter: buildCounterMelody(63, COUNTER_PATTERNS.majorWarm),
  }),

  // ---------------------------------------------------------------------------
  // 3. CARDBOARD CAFÉ (C major — root MIDI 60)
  //    Quotes: autumn_leaves (A @0:6), all_the_things (B @0:2), blue_monk (Bridge @3:14)
  // ---------------------------------------------------------------------------
  cardboard_cafe: Object.freeze({
    A: buildLyricalSectionMelody(
      60,
      [
        // Bar 0:6–2:0: "Autumn Leaves" iconic 3-note upbeat pickup landing on 0:12 & tying across bar 1!
        // Bar 2–3: Warm syncopated flute sigh over Cmaj9 -> Am9
        [2, 6, 14, 4, 0.9, -1], [2, 11, 16, 3, 0.92, 0], [2, 14, 14, 6, 0.88, 0],
        [3, 9, 12, 4, 0.82, 0], [3, 14, 17, 5, 0.92, -1],
        // Bar 4–5: Expressive café jazz phrase over Dm9 -> G7sus4
        [4, 6, 16, 3, 0.88, 0], [4, 10, 14, 3, 0.86, 0], [4, 14, 12, 6, 0.86, 0],
        [5, 7, 11, 3, 0.82, 0], [5, 11, 12, 3, 0.86, 0], [5, 14, 16, 5, 0.9, 0],
        // Bar 6–7: Em9 -> A7alt smoky syncopated turnaround
        [6, 6, 14, 3, 0.86, 0], [6, 10, 12, 3, 0.84, 0], [6, 14, 11, 5, 0.84, 0],
        [7, 6, 12, 7, 0.88, 0],
      ],
      [{ quoteId: 'autumn_leaves', bar: 0, step: 6, transpose: 0, velScale: 1.0 }],
      8
    ),
    B: buildLyricalSectionMelody(
      60,
      [
        // Bar 0:2–2:6: "All The Things You Are" floating anticipated ballad arc over Fmaj9 -> Em7 -> Dm9
        // Bar 2–3: Tender offbeat flute crest over Dm9 -> Cmaj9
        [2, 7, 16, 4, 0.94, -1], [2, 12, 19, 2, 0.92, 0], [2, 14, 16, 7, 0.9, 0],
        [3, 10, 14, 3, 0.84, 0], [3, 14, 17, 5, 0.92, 0],
        // Bar 4–5: Warm café response over Fmaj9 -> G13
        [4, 6, 16, 3, 0.88, 0], [4, 10, 14, 3, 0.86, 0], [4, 14, 12, 6, 0.86, 0],
        [5, 7, 14, 4, 0.88, 0], [5, 14, 16, 6, 0.92, 0],
        // Bar 6–7: Am9 -> G7sus4 gentle hang
        [6, 7, 14, 4, 0.86, 0], [6, 14, 12, 9, 0.86, 0],
        [7, 11, 14, 4, 0.8, 0],
      ],
      [{ quoteId: 'all_the_things', bar: 0, step: 2, transpose: 0, velScale: 1.0 }],
      8
    ),
    bridge: buildLyricalSectionMelody(
      60,
      [
        // Bars 0–3: Muted horn solo over Am9 -> Fmaj9 -> Dm9 -> E7alt
        [0, 3, 16, 4, 0.88, -1], [0, 9, 14, 3, 0.86, 0], [0, 14, 12, 4, 0.84, 0],
        [1, 3, 14, 5, 0.9, 0], [1, 10, 16, 4, 0.88, 0], [1, 14, 17, 6, 0.92, 0],
        [2, 7, 14, 4, 0.86, 0], [2, 14, 16, 7, 0.9, -1],
        [3, 9, 14, 3, 0.84, 0],
        // Bar 3:14–4:15: "Blue Monk" cheeky chromatic walk anticipating Am9 -> D13 on "& of 4"!
        // Bars 5–7: Resolving horn sigh over Dm9 -> G13
        [5, 9, 12, 3, 0.84, 0], [5, 14, 14, 5, 0.88, 0],
        [6, 6, 12, 3, 0.84, 0], [6, 10, 11, 3, 0.86, 0], [6, 14, 12, 7, 0.88, 0],
        [7, 10, 16, 3, 0.86, 0], [7, 14, 19, 5, 0.94, -1],
        // Bars 8–11: Second 8 bars — lyrical syncopated upper arc
        [8, 6, 21, 4, 0.96, 0], [8, 11, 19, 3, 0.9, 0], [8, 14, 17, 6, 0.92, 0],
        [9, 7, 16, 4, 0.88, 0], [9, 14, 14, 5, 0.88, 0],
        [10, 6, 16, 4, 0.9, 0], [10, 11, 14, 3, 0.84, 0], [10, 14, 11, 7, 0.86, 0],
        [11, 10, 12, 4, 0.86, 0],
        // Bars 12–15: Warm behind-the-beat closing horn phrase
        [12, 2, 16, 4, 0.92, 0], [12, 9, 17, 5, 0.92, -1],
        [13, 2, 14, 4, 0.86, 0], [13, 10, 16, 4, 0.9, 0], [13, 14, 14, 5, 0.86, 0],
        [14, 6, 12, 4, 0.84, 0], [14, 11, 11, 4, 0.84, 0],
        [15, 2, 12, 8, 0.88, 0],
      ],
      [{ quoteId: 'blue_monk', bar: 3, step: 14, transpose: 12, velScale: 1.0 }],
      16
    ),
    counter: buildCounterMelody(60, COUNTER_PATTERNS.majorWarm),
  }),

  // ---------------------------------------------------------------------------
  // 4. MIDNIGHT DESK (C minor — root MIDI 60)
  //    Quotes: take_five (A @0:2), round_midnight (B @0:3), so_what (Bridge @3:14)
  // ---------------------------------------------------------------------------
  midnight_desk: Object.freeze({
    A: buildLyricalSectionMelody(
      60,
      [
        // Bar 0:2–1:9: "Take Five" iconic minor climb & drop entering on "& of 1"!
        // Bar 2–3: Nocturnal offbeat kalimba response over Fm9 -> G7alt
        [2, 2, 15, 4, 0.88, 0], [2, 7, 17, 4, 0.92, 0], [2, 12, 15, 2, 0.84, 0], [2, 14, 14, 7, 0.88, 0],
        [3, 10, 11, 3, 0.8, 0], [3, 14, 12, 5, 0.88, 0],
        // Bar 4–5: Midnight study reflection anticipating bar 5
        [4, 6, 15, 4, 0.92, 0], [4, 11, 19, 3, 0.94, 0], [4, 14, 17, 6, 0.9, 0],
        [5, 7, 15, 3, 0.86, 0], [5, 11, 14, 3, 0.84, 0], [5, 14, 15, 4, 0.88, 0],
        // Bar 6–7: Dm7b5 -> G7sus4 cool syncopated close
        [6, 3, 14, 3, 0.86, 0], [6, 7, 12, 3, 0.84, 0], [6, 11, 10, 3, 0.8, 0], [6, 14, 12, 9, 0.88, 0],
        [7, 10, 15, 4, 0.82, 0],
      ],
      [{ quoteId: 'take_five', bar: 0, step: 2, transpose: 12, velScale: 1.0 }],
      8
    ),
    B: buildLyricalSectionMelody(
      60,
      [
        // Bar 0:3–1:11: "'Round Midnight" nocturnal arpeggio & sigh delayed to step 3!
        // Bar 2–3: Dreamy offbeat high-register kalimba float over Ebmaj9 -> Cm9
        [2, 2, 19, 4, 0.94, 0], [2, 7, 22, 4, 0.96, 0], [2, 12, 19, 2, 0.88, 0], [2, 14, 17, 6, 0.9, 0],
        [3, 9, 15, 4, 0.84, 0], [3, 14, 17, 4, 0.9, 0],
        // Bar 4–5: Descending late-night ballad phrase over Fm9 -> Gm7
        [4, 3, 15, 3, 0.88, 0], [4, 7, 14, 4, 0.86, 0], [4, 14, 12, 6, 0.86, 0],
        [5, 7, 14, 4, 0.86, 0], [5, 14, 15, 6, 0.92, 0],
        // Bar 6–7: Abmaj9 -> G7alt smoky sigh
        [6, 7, 14, 4, 0.86, 0], [6, 14, 11, 8, 0.86, 0],
        [7, 10, 12, 4, 0.82, 0],
      ],
      [{ quoteId: 'round_midnight', bar: 0, step: 3, transpose: 12, velScale: 1.0 }],
      8
    ),
    bridge: buildLyricalSectionMelody(
      60,
      [
        // Bars 0–3: Airy jazz flute modal solo over Fm9 -> Bb13 -> Ebmaj9 -> Abmaj9
        [0, 3, 17, 5, 0.9, -1], [0, 10, 15, 4, 0.86, 0], [0, 14, 14, 6, 0.88, 0],
        [1, 7, 12, 4, 0.84, 0], [1, 14, 15, 5, 0.9, 0],
        [2, 6, 19, 5, 0.94, -1], [2, 14, 17, 7, 0.9, 0],
        [3, 9, 15, 3, 0.84, 0],
        // Bar 3:14–5:9: "So What" Miles Davis Dorian call & two-note answer anticipating bar 4!
        // Bars 6–7: Breathy syncopated flute tail
        [6, 3, 15, 4, 0.88, 0], [6, 9, 14, 4, 0.86, 0], [6, 14, 12, 7, 0.86, 0],
        [7, 10, 15, 3, 0.84, 0], [7, 14, 19, 5, 0.94, -1],
        // Bars 8–11: Second 8 bars — nocturnal offbeat climb & release
        [8, 6, 22, 4, 0.96, 0], [8, 11, 19, 3, 0.9, 0], [8, 14, 17, 6, 0.92, 0],
        [9, 7, 15, 4, 0.88, 0], [9, 14, 14, 5, 0.88, 0],
        [10, 6, 15, 4, 0.9, 0], [10, 11, 17, 3, 0.9, 0], [10, 14, 15, 7, 0.9, 0],
        [11, 10, 14, 3, 0.86, 0], [11, 14, 17, 5, 0.92, 0],
        // Bars 12–15: Velvet flute return to Verse A
        [12, 6, 15, 4, 0.88, 0], [12, 11, 14, 3, 0.84, 0], [12, 14, 12, 6, 0.86, 0],
        [13, 7, 11, 4, 0.84, 0], [13, 14, 14, 5, 0.88, 0],
        [14, 6, 15, 4, 0.88, 0], [14, 14, 11, 4, 0.84, 0],
        [15, 3, 12, 8, 0.88, 0],
      ],
      [{ quoteId: 'so_what', bar: 3, step: 14, transpose: 0, velScale: 1.0 }],
      16
    ),
    counter: buildCounterMelody(60, COUNTER_PATTERNS.minorVelvet),
  }),

  // ---------------------------------------------------------------------------
  // 5. AUTUMN COLLAGE (G major — root MIDI 67)
  //    Quotes: st_thomas (A @0:2), georgia_sigh (B @0:3), giant_steps_cell (Bridge @7:14)
  // ---------------------------------------------------------------------------
  autumn_collage: Object.freeze({
    A: buildLyricalSectionMelody(
      67,
      [
        // Bar 0:2–1:10: "St. Thomas" sunny calypso-bop bounce entering on "& of 1"!
        // Bar 2–3: Breezy offbeat autumn flute cadence over Em9 -> Dmaj9
        [2, 2, 12, 3, 0.86, 0], [2, 6, 14, 3, 0.88, 0], [2, 10, 16, 4, 0.92, -1], [2, 14, 14, 7, 0.88, 0],
        [3, 9, 11, 4, 0.82, 0], [3, 14, 19, 5, 0.94, 0],
        // Bar 4–5: Warm nylon-backed syncopated phrase over Cmaj9 -> Bm7
        [4, 6, 21, 4, 0.96, 0], [4, 11, 19, 3, 0.88, 0], [4, 14, 16, 6, 0.9, 0],
        [5, 7, 14, 4, 0.84, 0], [5, 14, 12, 4, 0.86, 0],
        // Bar 6–7: Am9 -> D13 offbeat leaf-fall cadence
        [6, 3, 14, 3, 0.88, 0], [6, 7, 16, 4, 0.92, 0], [6, 12, 14, 2, 0.84, 0], [6, 14, 12, 9, 0.88, 0],
        [7, 10, 14, 4, 0.82, 0],
      ],
      [{ quoteId: 'st_thomas', bar: 0, step: 2, transpose: 0, velScale: 1.0 }],
      8
    ),
    B: buildLyricalSectionMelody(
      67,
      [
        // Bar 0:3–1:15: "Georgia on My Mind" soulful delayed ballad sigh over Cmaj9 -> D13!
        // Bar 2–3: Singing major-9th lift over Bm9 -> Em9
        [2, 3, 14, 3, 0.88, 0], [2, 7, 16, 4, 0.92, -1], [2, 12, 19, 2, 0.94, 0], [2, 14, 16, 7, 0.9, 0],
        [3, 10, 14, 3, 0.84, 0], [3, 14, 17, 5, 0.92, 0],
        // Bar 4–5: Flowing autumn chorus descent over Am9 -> D13
        [4, 6, 16, 3, 0.88, 0], [4, 10, 14, 3, 0.86, 0], [4, 14, 12, 6, 0.86, 0],
        [5, 7, 14, 4, 0.86, 0], [5, 14, 16, 6, 0.92, 0],
        // Bar 6–7: Gmaj9 -> Gmaj7#11 shimmer close
        [6, 7, 14, 4, 0.86, 0], [6, 14, 12, 9, 0.88, 0],
        [7, 10, 14, 4, 0.82, 0],
      ],
      [{ quoteId: 'georgia_sigh', bar: 0, step: 3, transpose: 12, velScale: 1.0 }],
      8
    ),
    bridge: buildLyricalSectionMelody(
      67,
      [
        // Bars 0–3: Sparkling offbeat kalimba bridge over Em9 -> Cmaj9 -> Am9 -> B7alt
        [0, 3, 16, 3, 0.88, 0], [0, 7, 19, 4, 0.92, 0], [0, 12, 16, 2, 0.86, 0], [0, 14, 14, 6, 0.88, 0],
        [1, 7, 12, 4, 0.84, 0], [1, 14, 14, 5, 0.88, 0],
        [2, 6, 16, 4, 0.92, 0], [2, 11, 14, 3, 0.86, 0], [2, 14, 11, 7, 0.86, 0],
        [3, 10, 12, 3, 0.84, 0],
        // Bars 4–7: Playful syncopated kalimba motif
        [4, 2, 12, 3, 0.86, 0], [4, 6, 16, 3, 0.9, 0], [4, 10, 19, 4, 0.94, 0], [4, 14, 17, 6, 0.92, 0],
        [5, 7, 16, 4, 0.88, 0], [5, 14, 14, 5, 0.88, 0],
        [6, 6, 12, 4, 0.86, 0], [6, 14, 14, 7, 0.88, 0],
        [7, 10, 12, 3, 0.82, 0],
        // Bar 7:14–8:14: "Giant Steps" 1-2-3-5 Coltrane bop cell anticipating Em9 -> Cmaj9!
        // Bars 9–15: Graceful syncopated autumn resolution back to G
        [9, 10, 14, 4, 0.86, 0], [9, 14, 16, 5, 0.92, 0],
        [10, 6, 14, 4, 0.88, 0], [10, 11, 12, 3, 0.84, 0], [10, 14, 14, 7, 0.88, 0],
        [11, 10, 16, 3, 0.88, 0], [11, 14, 17, 5, 0.92, 0],
        [12, 6, 16, 4, 0.88, 0], [12, 11, 14, 3, 0.86, 0], [12, 14, 12, 6, 0.86, 0],
        [13, 7, 14, 4, 0.86, 0], [13, 14, 16, 5, 0.9, 0],
        [14, 6, 14, 4, 0.86, 0], [14, 14, 11, 4, 0.84, 0],
        [15, 3, 12, 8, 0.88, 0],
      ],
      [{ quoteId: 'giant_steps_cell', bar: 7, step: 14, transpose: 5, velScale: 1.0 }],
      16
    ),
    counter: buildCounterMelody(67, COUNTER_PATTERNS.majorWarm),
  }),

  // ---------------------------------------------------------------------------
  // 6. INKWELL DRIFT (B minor — root MIDI 59)
  //    Quotes: blue_bossa (A @0:2), in_a_sentimental_mood (B @0:3), footprints (Bridge @7:14)
  // ---------------------------------------------------------------------------
  inkwell_drift: Object.freeze({
    A: buildLyricalSectionMelody(
      59,
      [
        // Bar 0:2–1:14: "Blue Bossa" descending minor-9th sigh entering on "& of 1"!
        // Bar 2–3: Warm vibraphone-kissed bell response over Em9 -> F#m9
        [2, 3, 12, 4, 0.86, 0], [2, 9, 15, 4, 0.9, 0], [2, 14, 17, 4, 0.88, 0],
        [3, 3, 14, 7, 0.88, 0], [3, 14, 19, 5, 0.94, -1],
        // Bar 4–5: Dreamy offbeat nocturnal drift over Bm9 -> Dmaj9
        [4, 6, 17, 3, 0.88, 0], [4, 10, 15, 3, 0.86, 0], [4, 14, 14, 6, 0.88, 0],
        [5, 7, 12, 4, 0.84, 0], [5, 14, 15, 5, 0.9, 0],
        // Bar 6–7: C#m7b5 -> F#7alt offbeat resolution
        [6, 6, 14, 3, 0.86, 0], [6, 10, 11, 4, 0.84, 0], [6, 14, 12, 9, 0.88, 0],
        [7, 11, 14, 4, 0.82, 0],
      ],
      [{ quoteId: 'blue_bossa', bar: 0, step: 2, transpose: 12, velScale: 1.0 }],
      8
    ),
    B: buildLyricalSectionMelody(
      59,
      [
        // Bar 0:3–1:14: "In a Sentimental Mood" chromatic line cliché delayed to step 3!
        // Bar 2–3: Singing minor-9th swell over Dmaj9 -> Bm9
        [2, 3, 15, 4, 0.9, 0], [2, 9, 19, 4, 0.94, -1], [2, 14, 17, 5, 0.88, 0],
        [3, 5, 14, 6, 0.88, 0], [3, 14, 17, 5, 0.92, 0],
        // Bar 4–5: Lush tape-saturated descent over Em9 -> F#m7
        [4, 6, 15, 3, 0.88, 0], [4, 10, 14, 4, 0.86, 0], [4, 14, 12, 6, 0.86, 0],
        [5, 7, 14, 4, 0.86, 0], [5, 14, 15, 6, 0.92, 0],
        // Bar 6–7: Gmaj9 -> F#7sus4 suspension
        [6, 7, 14, 4, 0.86, 0], [6, 14, 11, 8, 0.86, 0],
        [7, 10, 12, 4, 0.82, 0],
      ],
      [{ quoteId: 'in_a_sentimental_mood', bar: 0, step: 3, transpose: 12, velScale: 1.0 }],
      8
    ),
    bridge: buildLyricalSectionMelody(
      59,
      [
        // Bars 0–3: Muted horn solo over Em9 -> A13 -> Dmaj9 -> Gmaj9
        [0, 3, 17, 5, 0.9, -1], [0, 10, 15, 4, 0.86, 0], [0, 14, 14, 6, 0.88, 0],
        [1, 7, 12, 4, 0.84, 0], [1, 14, 15, 5, 0.9, 0],
        [2, 6, 19, 5, 0.94, -1], [2, 14, 17, 7, 0.9, 0],
        [3, 10, 15, 3, 0.84, 0],
        // Bars 4–7: Dark lyrical offbeat horn melody over C#m7b5 -> F#7alt -> Bm9 -> F#7sus4
        [4, 2, 15, 4, 0.88, 0], [4, 7, 14, 4, 0.86, 0], [4, 14, 11, 6, 0.86, 0],
        [5, 7, 14, 4, 0.88, 0], [5, 14, 15, 6, 0.9, 0],
        [6, 7, 12, 4, 0.84, 0], [6, 14, 14, 7, 0.86, 0],
        [7, 10, 12, 3, 0.82, 0],
        // Bar 7:14–9:8: "Footprints" Wayne Shorter minor-11th crest anticipating Em9 -> A13!
        // Bars 10–15: Velvet syncopated horn resolution back to Bm
        [10, 3, 14, 4, 0.88, 0], [10, 9, 15, 4, 0.9, 0], [10, 14, 17, 4, 0.88, 0],
        [11, 3, 15, 7, 0.9, 0], [11, 14, 17, 5, 0.92, -1],
        [12, 6, 15, 4, 0.88, 0], [12, 11, 14, 3, 0.84, 0], [12, 14, 12, 6, 0.86, 0],
        [13, 7, 11, 4, 0.84, 0], [13, 14, 14, 5, 0.88, 0],
        [14, 6, 15, 4, 0.88, 0], [14, 14, 11, 4, 0.84, 0],
        [15, 3, 12, 8, 0.88, 0],
      ],
      [{ quoteId: 'footprints', bar: 7, step: 14, transpose: 7, velScale: 1.0 }],
      16
    ),
    counter: buildCounterMelody(59, COUNTER_PATTERNS.minorVelvet),
  }),

  // ---------------------------------------------------------------------------
  // 7. MEADOW TAPE (D major / relative B minor — root MIDI 62)
  //    Quotes: watermelon_man (A @0:14), my_favorite_things (B @1:14), song_for_my_father (Bridge @0:2)
  // ---------------------------------------------------------------------------
  meadow_tape: Object.freeze({
    A: buildLyricalSectionMelody(
      62,
      [
        // Bar 0: Sunny meadow offbeat pocket opening over Dmaj9
        [0, 2, 16, 3, 0.9, 0], [0, 6, 19, 4, 0.94, 0], [0, 11, 16, 2, 0.84, 0],
        // Bar 0:14–2:2: "Watermelon Man" blues-pentatonic hook anticipating Bm9 on "& of 4"!
        // Bar 3: Joyful syncopated turnaround over A13
        [3, 3, 14, 4, 0.88, 0], [3, 9, 16, 4, 0.9, 0], [3, 14, 19, 5, 0.94, 0],
        // Bar 4–5: Sparkling kalimba crest over Dmaj9 -> F#m7
        [4, 6, 21, 4, 0.96, 0], [4, 11, 19, 3, 0.88, 0], [4, 14, 16, 6, 0.9, 0],
        [5, 7, 14, 4, 0.86, 0], [5, 14, 12, 4, 0.86, 0],
        // Bar 6–7: Em9 -> A7sus4 sunny syncopated close
        [6, 3, 14, 3, 0.88, 0], [6, 7, 16, 4, 0.92, 0], [6, 14, 12, 9, 0.88, 0],
        [7, 10, 14, 4, 0.82, 0],
      ],
      [{ quoteId: 'watermelon_man', bar: 0, step: 14, transpose: 9, velScale: 1.0 }],
      8
    ),
    B: buildLyricalSectionMelody(
      62,
      [
        // Bar 0–1: Bright offbeat chorus lift over Gmaj9 -> A13
        [0, 2, 19, 4, 0.94, 0], [0, 7, 21, 4, 0.96, 0], [0, 12, 19, 2, 0.88, 0], [0, 14, 17, 6, 0.92, 0],
        [1, 7, 16, 4, 0.88, 0],
        // Bar 1:14–3:9: "My Favorite Things" cross-beat chime anticipating F#m9 -> Bm9!
        // Bar 4–5: Warm major-9th bounce over Em9 -> A13
        [4, 3, 16, 4, 0.9, 0], [4, 9, 19, 4, 0.94, 0], [4, 14, 16, 4, 0.86, 0],
        [5, 3, 14, 5, 0.88, 0], [5, 10, 12, 3, 0.84, 0], [5, 14, 16, 6, 0.92, 0],
        // Bar 6–7: Dmaj9 -> Dmaj7#11 meadow glow
        [6, 7, 14, 4, 0.88, 0], [6, 14, 12, 9, 0.88, 0],
        [7, 10, 14, 4, 0.82, 0],
      ],
      [{ quoteId: 'my_favorite_things', bar: 1, step: 14, transpose: 9, velScale: 1.0 }],
      8
    ),
    bridge: buildLyricalSectionMelody(
      62,
      [
        // Bars 0:2–1:9: "Song for My Father" soulful minor bossa hook entering on "& of 1"!
        // Bars 2–3: Rhodes bell answer over Em9 -> F#7alt
        [2, 3, 16, 4, 0.9, 0], [2, 9, 14, 4, 0.88, 0], [2, 14, 13, 5, 0.86, 0],
        [3, 6, 14, 6, 0.88, 0], [3, 14, 16, 5, 0.9, -1],
        // Bars 4–7: Singing bell improvisation over Bm9 -> E13 -> Em9 -> A7sus4
        [4, 6, 19, 4, 0.94, 0], [4, 11, 21, 3, 0.92, 0], [4, 14, 19, 6, 0.92, 0],
        [5, 7, 16, 4, 0.88, 0], [5, 14, 14, 5, 0.88, 0],
        [6, 6, 12, 4, 0.84, 0], [6, 14, 14, 7, 0.88, 0],
        [7, 10, 16, 3, 0.88, 0], [7, 14, 19, 5, 0.94, 0],
        // Bars 8–11: Second 8 bars — sunlit offbeat upper climb
        [8, 6, 21, 4, 0.96, 0], [8, 11, 23, 3, 0.94, 0], [8, 14, 21, 6, 0.92, 0],
        [9, 7, 19, 4, 0.9, 0], [9, 14, 16, 5, 0.9, 0],
        [10, 6, 14, 4, 0.88, 0], [10, 11, 16, 3, 0.86, 0], [10, 14, 14, 7, 0.88, 0],
        [11, 10, 16, 3, 0.88, 0], [11, 14, 17, 5, 0.92, 0],
        // Bars 12–15: Smooth behind-the-beat cadence back to D major
        [12, 6, 16, 4, 0.88, 0], [12, 11, 14, 3, 0.86, 0], [12, 14, 12, 6, 0.86, 0],
        [13, 7, 14, 4, 0.86, 0], [13, 14, 16, 5, 0.9, 0],
        [14, 6, 14, 4, 0.86, 0], [14, 14, 11, 4, 0.84, 0],
        [15, 3, 12, 8, 0.88, 0],
      ],
      [{ quoteId: 'song_for_my_father', bar: 0, step: 2, transpose: 9, velScale: 1.0 }],
      16
    ),
    counter: buildCounterMelody(62, COUNTER_PATTERNS.majorWarm),
  }),

  // ---------------------------------------------------------------------------
  // 8. SCISSORS & TEA (A minor — root MIDI 57)
  //    Quotes: summertime (A @0:3), cantaloupe_island (B @0:2), moanin (Bridge @3:14)
  // ---------------------------------------------------------------------------
  scissors_and_tea: Object.freeze({
    A: buildLyricalSectionMelody(
      57,
      [
        // Bar 0:3–2:5: "Summertime" languid behind-the-beat blues lullaby on muted horn!
        // Bar 2–3: Cozy syncopated horn answer over Fmaj9 -> E7sus4
        [2, 7, 14, 4, 0.88, 0], [2, 12, 15, 2, 0.88, 0], [2, 14, 11, 8, 0.86, -1],
        [3, 10, 12, 3, 0.84, 0],
        // Bar 4–5: Warm tea-shop offbeat swell over Am9 -> Cmaj9
        [4, 2, 12, 4, 0.88, 0], [4, 7, 15, 4, 0.92, -1], [4, 12, 17, 2, 0.9, 0], [4, 14, 19, 7, 0.94, 0],
        [5, 9, 15, 4, 0.86, 0], [5, 14, 14, 5, 0.88, 0],
        // Bar 6–7: Bm7b5 -> E7alt cadence home to Am
        [6, 6, 12, 4, 0.86, 0], [6, 11, 11, 3, 0.84, 0], [6, 14, 12, 9, 0.88, 0],
        [7, 10, 14, 4, 0.82, 0],
      ],
      [{ quoteId: 'summertime', bar: 0, step: 3, transpose: 12, velScale: 1.0 }],
      8
    ),
    B: buildLyricalSectionMelody(
      57,
      [
        // Bar 0:2–1:11: "Cantaloupe Island" dotted-eighth syncopated horn hook over Fmaj9 -> G13!
        // Bar 2–3: Expressive offbeat sigh over Cmaj9 -> Am9
        [2, 2, 15, 4, 0.9, -1], [2, 7, 17, 4, 0.92, 0], [2, 12, 15, 2, 0.86, 0], [2, 14, 14, 7, 0.88, 0],
        [3, 10, 12, 3, 0.84, 0],
        // Bar 4–5: Warm horn climb over Dm9 -> Em7
        [4, 2, 15, 4, 0.9, 0], [4, 7, 17, 4, 0.92, 0], [4, 12, 19, 2, 0.9, 0], [4, 14, 17, 6, 0.9, 0],
        [5, 7, 15, 4, 0.86, 0], [5, 14, 14, 6, 0.88, 0],
        // Bar 6–7: Fmaj9 -> E7sus4 cozy syncopated cadence
        [6, 7, 12, 4, 0.84, 0], [6, 14, 11, 9, 0.86, 0],
        [7, 10, 12, 4, 0.82, 0],
      ],
      [{ quoteId: 'cantaloupe_island', bar: 0, step: 2, transpose: 12, velScale: 1.0 }],
      8
    ),
    bridge: buildLyricalSectionMelody(
      57,
      [
        // Bars 0–3: Kalimba tea-house solo over Dm9 -> G13 -> Cmaj9 -> Fmaj9
        [0, 3, 17, 4, 0.9, 0], [0, 9, 15, 4, 0.86, 0], [0, 14, 14, 6, 0.88, 0],
        [1, 7, 12, 4, 0.84, 0], [1, 14, 15, 5, 0.9, 0],
        [2, 6, 19, 5, 0.94, 0], [2, 14, 17, 7, 0.9, 0],
        [3, 9, 15, 3, 0.84, 0],
        // Bar 3:14–5:5: "Moanin'" soulful blues call anticipating Bm7b5 -> E7alt -> Am9!
        // Bars 6–7: Cozy offbeat kalimba tail
        [6, 3, 15, 4, 0.88, 0], [6, 9, 12, 4, 0.84, 0], [6, 14, 14, 7, 0.86, 0],
        [7, 10, 12, 3, 0.82, 0], [7, 14, 15, 4, 0.9, -1],
        // Bars 8–11: Second 8 bars — cozy syncopated tea-house blues climb
        [8, 3, 17, 3, 0.92, 0], [8, 7, 19, 5, 0.96, 0], [8, 14, 20, 5, 0.94, 0],
        [9, 6, 19, 3, 0.9, 0], [9, 10, 17, 3, 0.88, 0], [9, 14, 15, 6, 0.9, -1],
        [10, 7, 14, 3, 0.86, 0], [10, 11, 12, 3, 0.84, 0], [10, 14, 14, 7, 0.88, 0],
        [11, 10, 15, 3, 0.86, 0],
        // Bars 12–15: Expressive closing offbeat cadence back to Am
        [12, 2, 19, 4, 0.94, 0], [12, 7, 17, 4, 0.9, 0], [12, 12, 15, 2, 0.86, 0], [12, 14, 14, 6, 0.88, 0],
        [13, 7, 12, 4, 0.84, 0], [13, 14, 11, 5, 0.86, 0],
        [14, 6, 14, 4, 0.88, 0], [14, 11, 15, 3, 0.9, 0], [14, 14, 14, 3, 0.84, 0],
        [15, 3, 12, 9, 0.9, 0],
      ],
      [{ quoteId: 'moanin', bar: 3, step: 14, transpose: 12, velScale: 1.0 }],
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
