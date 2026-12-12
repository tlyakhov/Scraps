'use strict';

import { sfx } from './sfx.js';

/**
 * Procedural Cartoon Animal Voice Synthesizer for all 10 Scrap species.
 *
 * Uses dual parallel Web Audio vocal-tract formant filters (F1 & F2),
 * multi-point glottal pitch contours, LFO vibrato / throat growl / whinny flutter,
 * and breath/snort/underwater-bubble noise sculpting to give EVERY species its own
 * unmistakable cartoon verbal personality across every action & reaction:
 *   turnStart | weaponSwitch | jump | backflip | shoot | hurt | knockback | drown | defeat | victory
 */

export const VOICE_EVENTS = [
  { id: 'turnStart', label: 'Turn Ready' },
  { id: 'jump', label: 'Jump' },
  { id: 'backflip', label: 'Backflip' },
  { id: 'weaponSwitch', label: 'Weapon Swap' },
  { id: 'shoot', label: 'Fire / Attack' },
  { id: 'hurt', label: 'Hurt / Ouch' },
  { id: 'knockback', label: 'Airborne Whoa!' },
  { id: 'drown', label: 'Water Splash / Glub' },
  { id: 'defeat', label: 'Defeat / KO' },
  { id: 'victory', label: 'Victory Cheer' },
];

// Per-species vocal tract acoustic profile (base glottal wave, pitch register, formants, flavor)
const SPECIES_PROFILES = {
  // 1. CAPYBARA — warm guinea-pig-like nasal chirps, cozy purr-trills & squeaky "wheek!" whistles
  capybara: {
    wave: 'triangle',
    basePitch: 1.0,
    f1: 720,
    f2: 1580,
    q1: 4.5,
    q2: 5.5,
    vibHz: 11,
    vibDepth: 16,
    breath: 0.04,
    syllables: {
      turnStart: [
        [{ dur: 0.13, f0: [420, 620, 560], f1: [680, 920], gain: 0.2 }, { delay: 0.14, dur: 0.15, f0: [520, 760, 660], f1: [760, 1080], gain: 0.22 }],
        [{ dur: 0.18, f0: [360, 540, 480], vibHz: 22, vibDepth: 22, f1: [640, 860], gain: 0.21 }],
      ],
      weaponSwitch: [[{ dur: 0.09, f0: [480, 610], f1: [720, 960], gain: 0.13 }]],
      jump: [
        [{ dur: 0.13, f0: [460, 880], f1: [760, 1280], gain: 0.2 }],
        [{ dur: 0.12, f0: [510, 940], f1: [820, 1340], gain: 0.19 }],
      ],
      backflip: [[{ dur: 0.09, f0: [500, 820], gain: 0.18 }, { delay: 0.09, dur: 0.14, f0: [640, 1120], f1: [860, 1460], gain: 0.21 }]],
      shoot: [
        [{ dur: 0.14, f0: [580, 740, 440], f1: [920, 640], breath: 0.1, gain: 0.22 }],
        [{ dur: 0.11, f0: [650, 490], f1: [1020, 720], breath: 0.09, gain: 0.21 }],
      ],
      hurt: [
        [{ dur: 0.17, f0: [980, 1360, 760], f1: [1200, 1700], vibHz: 24, vibDepth: 45, gain: 0.24 }],
        [{ dur: 0.1, f0: [1080, 1420], gain: 0.22 }, { delay: 0.1, dur: 0.14, f0: [1150, 740], gain: 0.21 }],
      ],
      knockback: [[{ dur: 0.34, f0: [660, 1180, 820, 1080, 540], vibHz: 14, vibDepth: 36, f1: [900, 1450], gain: 0.22 }]],
      drown: [[{ dur: 0.36, f0: [620, 420, 560, 260], bubbles: 18, f1: [520, 320], gain: 0.22 }]],
      defeat: [[{ dur: 0.38, f0: [680, 480, 310], vibHz: 8, vibDepth: 16, f1: [840, 460], breath: 0.08, gain: 0.2 }]],
      victory: [[
        { dur: 0.1, f0: [540, 780], gain: 0.2 },
        { delay: 0.11, dur: 0.1, f0: [640, 920], gain: 0.21 },
        { delay: 0.22, dur: 0.19, f0: [760, 1160, 1020], gain: 0.23 },
      ]],
    },
  },

  // 2. GIRAFFE — quirky woody-resonant nasal hum-bleat ("mm-waaah!") with long-neck warble!
  giraffe: {
    wave: 'sawtooth',
    basePitch: 1.0,
    f1: 420,
    f2: 1120,
    q1: 5.5,
    q2: 6.0,
    vibHz: 14,
    vibDepth: 18,
    breath: 0.05,
    syllables: {
      turnStart: [
        [{ dur: 0.24, f0: [240, 350, 310], f1: [380, 820, 620], vibHz: 15, vibDepth: 18, gain: 0.19 }],
        [{ dur: 0.11, f0: [230, 310], gain: 0.17 }, { delay: 0.13, dur: 0.18, f0: [280, 420, 340], f1: [420, 920], gain: 0.19 }],
      ],
      weaponSwitch: [[{ dur: 0.1, f0: [260, 340], f1: [420, 740], gain: 0.12 }]],
      jump: [[{ dur: 0.16, f0: [240, 520], f1: [400, 980], gain: 0.19 }]],
      backflip: [[{ dur: 0.22, f0: [250, 460, 660], vibHz: 18, vibDepth: 25, f1: [440, 1140], gain: 0.2 }]],
      shoot: [
        [{ dur: 0.17, f0: [340, 420, 220], f1: [760, 390], breath: 0.12, gain: 0.2 }],
        [{ dur: 0.15, f0: [380, 240], f1: [840, 420], breath: 0.1, gain: 0.19 }],
      ],
      hurt: [
        [{ dur: 0.22, f0: [460, 640, 290], vibHz: 24, vibDepth: 36, f1: [940, 460], gain: 0.22 }],
        [{ dur: 0.18, f0: [520, 310, 440, 260], vibHz: 20, vibDepth: 30, gain: 0.21 }],
      ],
      knockback: [[{ dur: 0.38, f0: [360, 680, 420, 580, 240], vibHz: 16, vibDepth: 40, f1: [520, 1080, 480], gain: 0.21 }]],
      drown: [[{ dur: 0.38, f0: [360, 240, 310, 160], bubbles: 15, f1: [460, 280], gain: 0.2 }]],
      defeat: [[{ dur: 0.42, f0: [340, 240, 155], vibHz: 9, vibDepth: 14, f1: [620, 320], gain: 0.19 }]],
      victory: [[
        { dur: 0.13, f0: [280, 420], f1: [460, 900], gain: 0.19 },
        { delay: 0.15, dur: 0.22, f0: [350, 560, 490], f1: [540, 1080], gain: 0.21 },
      ]],
    },
  },

  // 3. DOG — classic cartoon bouncy "arf! woof! yip!" barks & playful yelps!
  dog: {
    wave: 'sawtooth',
    basePitch: 1.0,
    f1: 580,
    f2: 1420,
    q1: 3.8,
    q2: 4.5,
    vibHz: 10,
    vibDepth: 12,
    breath: 0.08,
    syllables: {
      turnStart: [
        [{ dur: 0.11, f0: [360, 520, 220], f1: [820, 460], breath: 0.12, gain: 0.22 }, { delay: 0.14, dur: 0.12, f0: [390, 560, 240], f1: [860, 480], breath: 0.12, gain: 0.22 }],
        [{ dur: 0.13, f0: [340, 500, 200], f1: [780, 440], breath: 0.14, gain: 0.23 }],
      ],
      weaponSwitch: [[{ dur: 0.08, f0: [380, 490, 310], f1: [680, 520], breath: 0.08, gain: 0.13 }]],
      jump: [[{ dur: 0.11, f0: [360, 660, 440], f1: [640, 1080], gain: 0.2 }]],
      backflip: [[{ dur: 0.09, f0: [440, 680, 360], gain: 0.19 }, { delay: 0.1, dur: 0.11, f0: [520, 790, 420], gain: 0.2 }]],
      shoot: [
        [{ dur: 0.13, f0: [420, 580, 190], f1: [920, 420], breath: 0.18, gain: 0.24 }],
        [{ dur: 0.1, f0: [460, 220], f1: [880, 400], breath: 0.16, gain: 0.23 }],
      ],
      hurt: [
        [{ dur: 0.14, f0: [680, 960, 420], f1: [1180, 640], gain: 0.24 }, { delay: 0.14, dur: 0.12, f0: [760, 480], gain: 0.2 }],
        [{ dur: 0.17, f0: [740, 1060, 460], f1: [1240, 680], vibHz: 20, vibDepth: 28, gain: 0.24 }],
      ],
      knockback: [[{ dur: 0.34, f0: [460, 820, 540, 740, 340], vibHz: 12, vibDepth: 26, f1: [760, 1180, 560], gain: 0.22 }]],
      drown: [[{ dur: 0.35, f0: [440, 300, 390, 190], bubbles: 17, f1: [540, 300], gain: 0.22 }]],
      defeat: [[{ dur: 0.4, f0: [520, 440, 290, 220], vibHz: 7, vibDepth: 14, f1: [780, 420], gain: 0.2 }]],
      victory: [[
        { dur: 0.1, f0: [400, 580, 260], f1: [840, 500], gain: 0.21 },
        { delay: 0.12, dur: 0.1, f0: [460, 660, 300], f1: [900, 540], gain: 0.22 },
        { delay: 0.24, dur: 0.16, f0: [520, 780, 620], f1: [960, 1180], gain: 0.23 },
      ]],
    },
  },

  // 4. CAT — expressive cartoon "mrr-ow! / mew! / rrr-hiss!" vowel-gliding meows!
  cat: {
    wave: 'sawtooth',
    basePitch: 1.0,
    f1: 780,
    f2: 1950,
    q1: 5.5,
    q2: 6.5,
    vibHz: 12,
    vibDepth: 20,
    breath: 0.04,
    syllables: {
      turnStart: [
        [{ dur: 0.24, f0: [540, 880, 720, 560], f1: [560, 1180, 760], f2: [1400, 2400, 1700], vibHz: 24, vibDepth: 16, gain: 0.19 }],
        [{ dur: 0.19, f0: [620, 960, 680], f1: [640, 1280, 820], gain: 0.19 }],
      ],
      weaponSwitch: [[{ dur: 0.11, f0: [640, 820, 700], f1: [720, 1120], gain: 0.12 }]],
      jump: [[{ dur: 0.14, f0: [580, 1080], f1: [680, 1460], gain: 0.18 }]],
      backflip: [[{ dur: 0.18, f0: [640, 1220, 940], f1: [740, 1580, 1120], vibHz: 18, vibDepth: 24, gain: 0.19 }]],
      shoot: [
        [{ dur: 0.16, f0: [720, 980, 520], f1: [1100, 1520, 720], breath: 0.22, noiseFreq: 3200, gain: 0.21 }],
        [{ dur: 0.14, f0: [820, 540], f1: [1280, 760], breath: 0.26, noiseFreq: 3600, gain: 0.2 }],
      ],
      hurt: [
        [{ dur: 0.24, f0: [880, 1480, 960, 680], f1: [1100, 1850, 980], vibHz: 26, vibDepth: 55, gain: 0.22 }],
        [{ dur: 0.2, f0: [1040, 1560, 740], f1: [1300, 1900, 880], breath: 0.18, noiseFreq: 3400, gain: 0.22 }],
      ],
      knockback: [[{ dur: 0.36, f0: [740, 1380, 920, 1240, 580], vibHz: 16, vibDepth: 48, f1: [860, 1650, 780], gain: 0.21 }]],
      drown: [[{ dur: 0.36, f0: [780, 480, 660, 300], bubbles: 19, f1: [720, 360], gain: 0.2 }]],
      defeat: [[{ dur: 0.42, f0: [820, 640, 460, 340], vibHz: 9, vibDepth: 18, f1: [1020, 540], gain: 0.19 }]],
      victory: [[
        { dur: 0.14, f0: [620, 980, 840], f1: [680, 1320], gain: 0.19 },
        { delay: 0.16, dur: 0.2, f0: [720, 1220, 960], f1: [780, 1520], gain: 0.21 },
      ]],
    },
  },

  // 5. ORANGUTAN — cartoon jungle ape "ooo-ooh-ahh!" hollow vowel hoots & chesty whoops!
  orangutan: {
    wave: 'triangle',
    basePitch: 1.0,
    f1: 480,
    f2: 1050,
    q1: 5.0,
    q2: 5.5,
    vibHz: 12,
    vibDepth: 22,
    breath: 0.07,
    syllables: {
      turnStart: [
        [
          { dur: 0.12, f0: [310, 460, 380], f1: [420, 620], gain: 0.22 },
          { delay: 0.13, dur: 0.15, f0: [380, 620, 420], f1: [560, 980, 620], gain: 0.24 },
        ],
        [
          { dur: 0.1, f0: [340, 480], f1: [420, 580], gain: 0.2 },
          { delay: 0.11, dur: 0.1, f0: [380, 540], f1: [460, 640], gain: 0.21 },
          { delay: 0.22, dur: 0.14, f0: [480, 680, 360], f1: [740, 1060, 540], gain: 0.23 },
        ],
      ],
      weaponSwitch: [[{ dur: 0.1, f0: [320, 440], f1: [440, 640], gain: 0.14 }]],
      jump: [[{ dur: 0.14, f0: [320, 640], f1: [460, 940], gain: 0.22 }]],
      backflip: [[{ dur: 0.1, f0: [360, 580], gain: 0.2 }, { delay: 0.1, dur: 0.14, f0: [480, 820, 620], f1: [620, 1120], gain: 0.22 }]],
      shoot: [
        [{ dur: 0.16, f0: [480, 660, 290], f1: [860, 1140, 480], breath: 0.14, gain: 0.25 }],
        [{ dur: 0.14, f0: [520, 320], f1: [940, 520], breath: 0.12, gain: 0.24 }],
      ],
      hurt: [
        [{ dur: 0.18, f0: [640, 960, 420], vibHz: 22, vibDepth: 40, f1: [920, 1320, 560], gain: 0.25 }],
        [{ dur: 0.1, f0: [580, 840], gain: 0.22 }, { delay: 0.11, dur: 0.14, f0: [760, 380], gain: 0.23 }],
      ],
      knockback: [[{ dur: 0.36, f0: [420, 780, 480, 840, 340], vibHz: 14, vibDepth: 42, f1: [540, 1080, 520], gain: 0.24 }]],
      drown: [[{ dur: 0.38, f0: [420, 260, 360, 170], bubbles: 15, f1: [480, 280], gain: 0.23 }]],
      defeat: [[{ dur: 0.42, f0: [460, 340, 210], vibHz: 8, vibDepth: 16, f1: [640, 340], gain: 0.22 }]],
      victory: [[
        { dur: 0.11, f0: [360, 540], f1: [460, 680], gain: 0.21 },
        { delay: 0.12, dur: 0.11, f0: [420, 640], f1: [540, 820], gain: 0.22 },
        { delay: 0.24, dur: 0.2, f0: [520, 820, 640], f1: [780, 1160], gain: 0.25 },
      ]],
    },
  },

  // 6. SLOTH — ultra-chill dreamy slow "maaa~h / eeeh~" baby-sloth squeak-sighs!
  sloth: {
    wave: 'sine',
    basePitch: 1.0,
    f1: 760,
    f2: 1620,
    q1: 4.8,
    q2: 5.2,
    vibHz: 5.5,
    vibDepth: 14,
    breath: 0.09,
    syllables: {
      turnStart: [
        [{ dur: 0.32, f0: [640, 740, 560], f1: [760, 960, 660], breath: 0.12, vibHz: 5.5, vibDepth: 12, gain: 0.2 }],
        [{ dur: 0.28, f0: [720, 620, 520], f1: [880, 640], breath: 0.14, gain: 0.19 }],
      ],
      weaponSwitch: [[{ dur: 0.14, f0: [620, 680, 610], breath: 0.08, gain: 0.12 }]],
      jump: [[{ dur: 0.2, f0: [540, 840, 780], breath: 0.08, gain: 0.19 }]],
      backflip: [[{ dur: 0.28, f0: [580, 960, 740], vibHz: 8, vibDepth: 20, gain: 0.2 }]],
      shoot: [
        [{ dur: 0.24, f0: [740, 620, 520], f1: [920, 660], breath: 0.14, gain: 0.2 }],
        [{ dur: 0.2, f0: [680, 780, 580], breath: 0.12, gain: 0.19 }],
      ],
      hurt: [
        [{ dur: 0.26, f0: [920, 1180, 720], vibHz: 14, vibDepth: 34, f1: [1120, 1480, 820], gain: 0.22 }],
        [{ dur: 0.24, f0: [980, 780, 620], vibHz: 12, vibDepth: 26, gain: 0.21 }],
      ],
      knockback: [[{ dur: 0.48, f0: [760, 1080, 860, 640, 480], vibHz: 7, vibDepth: 28, breath: 0.1, gain: 0.21 }]],
      drown: [[{ dur: 0.42, f0: [700, 480, 560, 280], bubbles: 13, f1: [620, 320], gain: 0.2 }]],
      defeat: [[{ dur: 0.5, f0: [740, 540, 360], vibHz: 4.5, vibDepth: 12, breath: 0.16, gain: 0.19 }]],
      victory: [[
        { dur: 0.2, f0: [620, 820], breath: 0.08, gain: 0.19 },
        { delay: 0.22, dur: 0.28, f0: [740, 980, 880], vibHz: 6, vibDepth: 16, gain: 0.21 },
      ]],
    },
  },

  // 7. ZEBRA — unmistakable barking "kwa-ha-ha!" + fluttering cartoon horse whinny!
  zebra: {
    wave: 'sawtooth',
    basePitch: 1.0,
    f1: 680,
    f2: 1680,
    q1: 5.0,
    q2: 6.0,
    vibHz: 22,
    vibDepth: 34,
    breath: 0.08,
    syllables: {
      turnStart: [
        [
          { dur: 0.1, f0: [520, 680, 420], f1: [960, 640], gain: 0.2 },
          { delay: 0.11, dur: 0.12, f0: [560, 740, 440], vibHz: 24, vibDepth: 32, gain: 0.21 },
        ],
        [{ dur: 0.24, f0: [780, 620, 460], vibHz: 24, vibDepth: 46, f1: [1120, 680], gain: 0.2 }],
      ],
      weaponSwitch: [[{ dur: 0.09, f0: [480, 620, 440], vibHz: 20, vibDepth: 22, gain: 0.12 }]],
      jump: [[{ dur: 0.14, f0: [480, 880], vibHz: 22, vibDepth: 28, f1: [760, 1280], gain: 0.19 }]],
      backflip: [[{ dur: 0.22, f0: [540, 960, 640], vibHz: 25, vibDepth: 42, f1: [860, 1420], gain: 0.2 }]],
      shoot: [
        [{ dur: 0.13, f0: [640, 420], f1: [1080, 560], breath: 0.16, gain: 0.22 }],
        [{ dur: 0.09, f0: [580, 720, 440], gain: 0.19 }, { delay: 0.09, dur: 0.09, f0: [620, 420], gain: 0.2 }],
      ],
      hurt: [
        [{ dur: 0.24, f0: [920, 1180, 580], vibHz: 26, vibDepth: 65, f1: [1340, 740], gain: 0.22 }],
        [{ dur: 0.11, f0: [820, 1080], gain: 0.2 }, { delay: 0.11, dur: 0.15, f0: [940, 520], vibHz: 24, vibDepth: 48, gain: 0.21 }],
      ],
      knockback: [[{ dur: 0.36, f0: [840, 1120, 680, 920, 420], vibHz: 24, vibDepth: 58, f1: [1180, 680], gain: 0.21 }]],
      drown: [[{ dur: 0.36, f0: [640, 380, 520, 220], bubbles: 18, f1: [640, 300], gain: 0.2 }]],
      defeat: [[{ dur: 0.4, f0: [680, 480, 290], vibHz: 18, vibDepth: 28, f1: [860, 420], gain: 0.19 }]],
      victory: [[
        { dur: 0.09, f0: [540, 720], gain: 0.19 },
        { delay: 0.1, dur: 0.09, f0: [620, 820], gain: 0.2 },
        { delay: 0.2, dur: 0.22, f0: [760, 1040, 680], vibHz: 24, vibDepth: 48, gain: 0.22 },
      ]],
    },
  },

  // 8. ARMADILLO — adorable rapid piglet-like snuffle-snorts & speedy chittering squeaks!
  armadillo: {
    wave: 'triangle',
    basePitch: 1.0,
    f1: 860,
    f2: 1850,
    q1: 4.5,
    q2: 5.5,
    vibHz: 28,
    vibDepth: 22,
    breath: 0.14,
    syllables: {
      turnStart: [
        [
          { dur: 0.07, f0: [520, 720], breath: 0.18, noiseFreq: 1600, gain: 0.19 },
          { delay: 0.08, dur: 0.07, f0: [620, 860], breath: 0.16, noiseFreq: 1800, gain: 0.2 },
          { delay: 0.16, dur: 0.09, f0: [720, 980, 780], gain: 0.21 },
        ],
        [
          { dur: 0.09, f0: [440, 620, 480], vibHz: 32, vibDepth: 34, breath: 0.2, noiseFreq: 1400, gain: 0.21 },
          { delay: 0.11, dur: 0.09, f0: [660, 920], gain: 0.2 },
        ],
      ],
      weaponSwitch: [[{ dur: 0.07, f0: [680, 880], breath: 0.12, gain: 0.13 }]],
      jump: [[{ dur: 0.11, f0: [620, 1180], f1: [920, 1520], gain: 0.2 }]],
      backflip: [[{ dur: 0.07, f0: [680, 980], gain: 0.18 }, { delay: 0.07, dur: 0.07, f0: [820, 1180], gain: 0.19 }, { delay: 0.14, dur: 0.09, f0: [940, 1340], gain: 0.2 }]],
      shoot: [
        [{ dur: 0.1, f0: [780, 1080, 560], breath: 0.22, noiseFreq: 1900, gain: 0.22 }],
        [{ dur: 0.08, f0: [520, 880, 460], vibHz: 32, vibDepth: 40, breath: 0.22, gain: 0.21 }],
      ],
      hurt: [
        [{ dur: 0.08, f0: [1120, 1560], gain: 0.22 }, { delay: 0.08, dur: 0.12, f0: [1320, 840], vibHz: 28, vibDepth: 48, gain: 0.22 }],
        [{ dur: 0.16, f0: [1220, 1640, 880], vibHz: 30, vibDepth: 55, gain: 0.23 }],
      ],
      knockback: [[{ dur: 0.32, f0: [820, 1380, 940, 1280, 640], vibHz: 26, vibDepth: 52, gain: 0.21 }]],
      drown: [[{ dur: 0.34, f0: [780, 520, 680, 320], bubbles: 22, f1: [680, 360], gain: 0.21 }]],
      defeat: [[{ dur: 0.36, f0: [840, 580, 380], breath: 0.14, vibHz: 14, vibDepth: 20, gain: 0.19 }]],
      victory: [[
        { dur: 0.07, f0: [680, 920], gain: 0.19 },
        { delay: 0.08, dur: 0.07, f0: [780, 1080], gain: 0.2 },
        { delay: 0.16, dur: 0.07, f0: [880, 1220], gain: 0.21 },
        { delay: 0.24, dur: 0.14, f0: [980, 1420], gain: 0.22 },
      ]],
    },
  },

  // 9. FOX — iconic sly yippy laughing "yip-heh-hee!" staccato gekkering!
  fox: {
    wave: 'sawtooth',
    basePitch: 1.0,
    f1: 880,
    f2: 2050,
    q1: 5.0,
    q2: 5.8,
    vibHz: 16,
    vibDepth: 24,
    breath: 0.07,
    syllables: {
      turnStart: [
        [
          { dur: 0.08, f0: [740, 1080, 640], f1: [1120, 760], gain: 0.19 },
          { delay: 0.09, dur: 0.08, f0: [820, 1180, 680], f1: [1200, 800], gain: 0.2 },
          { delay: 0.18, dur: 0.1, f0: [900, 1280, 740], f1: [1280, 860], gain: 0.2 },
        ],
        [
          { dur: 0.11, f0: [680, 1140, 620], f1: [1080, 1420, 740], gain: 0.2 },
          { delay: 0.12, dur: 0.1, f0: [760, 1240, 680], gain: 0.2 },
        ],
      ],
      weaponSwitch: [[{ dur: 0.08, f0: [760, 1020, 720], gain: 0.12 }]],
      jump: [[{ dur: 0.12, f0: [640, 1220], f1: [940, 1620], gain: 0.19 }]],
      backflip: [[{ dur: 0.08, f0: [720, 1140], gain: 0.18 }, { delay: 0.09, dur: 0.12, f0: [880, 1420, 960], gain: 0.2 }]],
      shoot: [
        [{ dur: 0.12, f0: [840, 1180, 560], f1: [1320, 720], breath: 0.14, gain: 0.21 }],
        [{ dur: 0.09, f0: [920, 620], f1: [1380, 780], breath: 0.12, gain: 0.2 }],
      ],
      hurt: [
        [{ dur: 0.11, f0: [1060, 1520, 760], f1: [1480, 880], gain: 0.22 }, { delay: 0.11, dur: 0.13, f0: [1180, 680], gain: 0.2 }],
        [{ dur: 0.18, f0: [1120, 1620, 720], vibHz: 24, vibDepth: 48, gain: 0.22 }],
      ],
      knockback: [[{ dur: 0.34, f0: [820, 1420, 940, 1320, 580], vibHz: 18, vibDepth: 44, f1: [1180, 1680, 760], gain: 0.21 }]],
      drown: [[{ dur: 0.35, f0: [780, 480, 640, 280], bubbles: 19, f1: [720, 340], gain: 0.2 }]],
      defeat: [[{ dur: 0.38, f0: [860, 620, 380], vibHz: 10, vibDepth: 18, f1: [1040, 480], gain: 0.19 }]],
      victory: [[
        { dur: 0.08, f0: [780, 1120, 720], gain: 0.19 },
        { delay: 0.09, dur: 0.08, f0: [860, 1240, 780], gain: 0.2 },
        { delay: 0.18, dur: 0.14, f0: [940, 1460, 1080], gain: 0.22 },
      ]],
    },
  },

  // 10. BEAR — warm cartoon booming gravelly "grr-rowf! / rrr-huff!" grizzly voice!
  bear: {
    wave: 'sawtooth',
    basePitch: 1.0,
    f1: 360,
    f2: 780,
    q1: 3.8,
    q2: 4.2,
    vibHz: 28,
    vibDepth: 14,
    breath: 0.11,
    syllables: {
      turnStart: [
        [{ dur: 0.24, f0: [135, 195, 125], f1: [320, 560, 340], vibHz: 30, vibDepth: 14, breath: 0.14, gain: 0.24 }],
        [{ dur: 0.12, f0: [140, 185, 130], vibHz: 28, vibDepth: 12, gain: 0.22 }, { delay: 0.14, dur: 0.16, f0: [155, 220, 135], f1: [360, 620, 340], gain: 0.24 }],
      ],
      weaponSwitch: [[{ dur: 0.11, f0: [145, 180, 135], f1: [340, 480], gain: 0.15 }]],
      jump: [[{ dur: 0.15, f0: [145, 290], f1: [340, 680], breath: 0.1, gain: 0.23 }]],
      backflip: [[{ dur: 0.22, f0: [155, 280, 360], vibHz: 22, vibDepth: 18, f1: [380, 760], gain: 0.24 }]],
      shoot: [
        [{ dur: 0.18, f0: [195, 245, 115], f1: [620, 310], vibHz: 32, vibDepth: 18, breath: 0.2, noiseFreq: 900, gain: 0.26 }],
        [{ dur: 0.15, f0: [210, 120], f1: [580, 300], vibHz: 30, vibDepth: 16, breath: 0.18, gain: 0.25 }],
      ],
      hurt: [
        [{ dur: 0.22, f0: [250, 360, 150], vibHz: 26, vibDepth: 24, f1: [720, 360], breath: 0.16, gain: 0.26 }],
        [{ dur: 0.12, f0: [240, 330], gain: 0.24 }, { delay: 0.12, dur: 0.16, f0: [290, 145], vibHz: 28, vibDepth: 20, gain: 0.25 }],
      ],
      knockback: [[{ dur: 0.38, f0: [210, 380, 240, 320, 130], vibHz: 18, vibDepth: 26, f1: [480, 820, 360], gain: 0.25 }]],
      drown: [[{ dur: 0.4, f0: [210, 130, 175, 95], bubbles: 13, f1: [360, 210], gain: 0.24 }]],
      defeat: [[{ dur: 0.46, f0: [190, 140, 92], vibHz: 16, vibDepth: 10, f1: [440, 240], breath: 0.14, gain: 0.24 }]],
      victory: [[
        { dur: 0.14, f0: [160, 235], f1: [380, 620], vibHz: 26, vibDepth: 14, gain: 0.23 },
        { delay: 0.16, dur: 0.24, f0: [190, 310, 240], f1: [460, 760], vibHz: 24, vibDepth: 18, gain: 0.26 },
      ]],
    },
  },
};

class ScrapVoiceBank {
  constructor() {
    this.lastPlayedByKey = new Map();
    this._noiseCache = null;
  }

  _getNoiseBuffer(ctx) {
    if (this._noiseCache && this._noiseCache.sampleRate === ctx.sampleRate) {
      return this._noiseCache;
    }
    const len = Math.floor(ctx.sampleRate * 0.6);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const ch = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      ch[i] = Math.random() * 2 - 1;
    }
    this._noiseCache = buf;
    return buf;
  }

  /**
   * Plays a short cartoon animal vocalization for `species` and `eventType`.
   * @param {string} species - one of the 10 animal species IDs
   * @param {string} eventType - turnStart | weaponSwitch | jump | backflip | shoot | hurt | knockback | drown | defeat | victory
   * @param {object} [opts] - { entityId, delaySec, pitchJitter, force }
   */
  play(species, eventType, opts = {}) {
    if (sfx.muted) return false;
    sfx.unlock();
    const ctx = sfx.ctx;
    if (!ctx) return false;

    const profile = SPECIES_PROFILES[species] || SPECIES_PROFILES.capybara;
    const variants = profile.syllables[eventType] || profile.syllables.turnStart;
    if (!variants || !variants.length) return false;

    // Gentle cooldown per Scrap so rapid actions never clip or spam
    const priorityEvents = eventType === 'hurt' || eventType === 'drown' || eventType === 'defeat' || opts.force;
    const key = opts.entityId || species;
    const nowMs = performance.now();
    const lastMs = this.lastPlayedByKey.get(key) || 0;
    if (!priorityEvents && nowMs - lastMs < 110) return false;
    this.lastPlayedByKey.set(key, nowMs);

    const chosen = variants[Math.floor(Math.random() * variants.length)];
    // Slight organic pitch variation (+/- 7%) so repeated actions sound expressive & alive!
    const jitter = opts.pitchJitter ?? (0.93 + Math.random() * 0.14);
    const baseTime = ctx.currentTime + (opts.delaySec || 0);

    for (const syl of chosen) {
      this._synthSyllable(ctx, baseTime + (syl.delay || 0), profile, syl, jitter);
    }
    return true;
  }

  _synthSyllable(ctx, startTime, profile, syl, jitter) {
    const dur = Math.max(0.05, syl.dur || 0.14);
    const stopTime = startTime + dur + 0.03;
    const f0List = syl.f0 || [440, 520];
    const peakGain = Math.min(0.28, (syl.gain ?? 0.2) * 0.92);

    // Master syllable amplitude envelope (crisp cartoon vocal attack & clean decay)
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, startTime);
    env.gain.linearRampToValueAtTime(peakGain, startTime + Math.min(0.018, dur * 0.22));
    env.gain.setValueAtTime(peakGain * 0.88, startTime + dur * 0.65);
    env.gain.exponentialRampToValueAtTime(0.0008, startTime + dur);

    // Optional underwater bubbling AM modulation for drowning voices!
    let outputTarget = ctx.destination;
    let bubbleOsc = null;
    if (syl.bubbles) {
      const bubbleGain = ctx.createGain();
      bubbleGain.gain.setValueAtTime(0.62, startTime);
      const lfo = ctx.createOscillator();
      const lfoDepth = ctx.createGain();
      lfo.type = 'sine';
      lfo.frequency.setValueAtTime(syl.bubbles, startTime);
      lfo.frequency.linearRampToValueAtTime(syl.bubbles * 0.65, startTime + dur);
      lfoDepth.gain.setValueAtTime(0.42, startTime);
      lfo.connect(lfoDepth).connect(bubbleGain.gain);
      bubbleGain.connect(ctx.destination);
      lfo.start(startTime);
      lfo.stop(stopTime);
      bubbleOsc = lfo;
      outputTarget = bubbleGain;
    }

    env.connect(outputTarget);

    // Glottal pitch oscillator
    const osc = ctx.createOscillator();
    osc.type = syl.wave || profile.wave || 'triangle';
    const pitchScale = (profile.basePitch || 1.0) * jitter;
    osc.frequency.setValueAtTime(Math.max(45, f0List[0] * pitchScale), startTime);
    for (let i = 1; i < f0List.length; i++) {
      const tPoint = startTime + (dur * i) / (f0List.length - 1);
      osc.frequency.exponentialRampToValueAtTime(Math.max(45, f0List[i] * pitchScale), tPoint);
    }

    // Optional vibrato / trill / throat growl LFO modulating pitch!
    const vibHz = syl.vibHz ?? profile.vibHz ?? 0;
    const vibDepth = syl.vibDepth ?? profile.vibDepth ?? 0;
    if (vibHz > 0 && vibDepth > 0) {
      const vib = ctx.createOscillator();
      const vibGain = ctx.createGain();
      vib.type = 'sine';
      vib.frequency.setValueAtTime(vibHz, startTime);
      vibGain.gain.setValueAtTime(vibDepth * jitter, startTime);
      vib.connect(vibGain).connect(osc.frequency);
      vib.start(startTime);
      vib.stop(stopTime);
    }

    // Dual parallel vocal-tract Formant Filters (F1 + F2) for rich vowel-like cartoon animal tone!
    const f1Arr = Array.isArray(syl.f1) ? syl.f1 : [syl.f1 || profile.f1];
    const f2Arr = Array.isArray(syl.f2) ? syl.f2 : [syl.f2 || profile.f2];

    const flt1 = ctx.createBiquadFilter();
    flt1.type = 'bandpass';
    flt1.Q.value = syl.q1 || profile.q1 || 4.2;
    flt1.frequency.setValueAtTime(f1Arr[0] * jitter, startTime);
    for (let i = 1; i < f1Arr.length; i++) {
      const tPoint = startTime + (dur * i) / (f1Arr.length - 1);
      flt1.frequency.exponentialRampToValueAtTime(Math.max(120, f1Arr[i] * jitter), tPoint);
    }

    const flt2 = ctx.createBiquadFilter();
    flt2.type = 'bandpass';
    flt2.Q.value = syl.q2 || profile.q2 || 5.0;
    flt2.frequency.setValueAtTime(f2Arr[0] * jitter, startTime);
    for (let i = 1; i < f2Arr.length; i++) {
      const tPoint = startTime + (dur * i) / (f2Arr.length - 1);
      flt2.frequency.exponentialRampToValueAtTime(Math.max(240, f2Arr[i] * jitter), tPoint);
    }

    const f1Gain = ctx.createGain();
    f1Gain.gain.value = 1.15;
    const f2Gain = ctx.createGain();
    f2Gain.gain.value = 0.65;
    // Slight warm direct body blend so low voices (Bear, Giraffe) stay punchy
    const bodyGain = ctx.createGain();
    bodyGain.gain.value = 0.32;

    osc.connect(flt1).connect(f1Gain).connect(env);
    osc.connect(flt2).connect(f2Gain).connect(env);
    osc.connect(bodyGain).connect(env);

    osc.start(startTime);
    osc.stop(stopTime);

    // Optional breath / hiss / snort consonant noise layer
    const breathAmt = syl.breath ?? profile.breath ?? 0;
    if (breathAmt > 0.01) {
      const nSrc = ctx.createBufferSource();
      nSrc.buffer = this._getNoiseBuffer(ctx);
      const nFlt = ctx.createBiquadFilter();
      nFlt.type = 'bandpass';
      nFlt.frequency.setValueAtTime(syl.noiseFreq || Math.max(900, f2Arr[0] * 0.9), startTime);
      nFlt.Q.value = 1.8;
      const nGain = ctx.createGain();
      nGain.gain.setValueAtTime(0.0001, startTime);
      nGain.gain.linearRampToValueAtTime(breathAmt * 0.7, startTime + Math.min(0.02, dur * 0.25));
      nGain.gain.exponentialRampToValueAtTime(0.0005, startTime + dur);
      nSrc.connect(nFlt).connect(nGain).connect(outputTarget);
      nSrc.start(startTime);
      nSrc.stop(stopTime);
    }

    // Keep reference tidy
    void bubbleOsc;
  }
}

export const scrapVoices = new ScrapVoiceBank();
