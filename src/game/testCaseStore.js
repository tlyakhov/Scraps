'use strict';

import { ALL_SPECIES_IDS, MAP_THEMES, SPECIES_CONFIG, WORLD_W } from './constants.js';
import { getDefaultAccessories, sanitizeAccessories } from '../art/accessories.js';

const STORAGE_KEY = 'scraps_test_cases_v1';

export const LANDSCAPE_PRESETS = [
  { id: 'flat_cliff', label: 'Flat Cliff Plateau (Aiming & Knockback)' },
  { id: 'steep_overhang', label: 'Steep Ramp & Cavern Overhang' },
  { id: 'twin_towers', label: 'Twin Cliffs & Ocean Chasm' },
  { id: 'arch_canyon', label: 'Bridge Arch & Floating Ledges' },
  { id: 'random', label: 'Procedural Seeded Map' },
];

export const BUILTIN_TEST_CASES = [
  {
    id: 'preset_aiming_range',
    builtin: true,
    name: 'Bipedal vs Quadruped Aiming Lab',
    description:
      'Flat testing plateau with bipedal (Orangutan, Bear) and quadruped (Capybara, Giraffe) Scraps to inspect hand/paw aiming and weapon impacts.',
    themeId: 'meadow',
    layout: 'flat_cliff',
    seed: 1024,
    wind: 0,
    dayPhase: 0.18,
    craters: [],
    scraps: [
      {
        teamId: 'teamA',
        isAI: false,
        species: 'capybara',
        name: 'Biscuit',
        x: 1020,
        y: 800,
        snapToGround: true,
        facing: 1,
        hp: 100,
        selectedWeaponIndex: 0,
        accessories: { hat: 'none', outfit: 'none', neckwear: 'bandana', extra: 'none' },
      },
      {
        teamId: 'teamA',
        isAI: false,
        species: 'orangutan',
        name: 'Mango',
        x: 1120,
        y: 800,
        snapToGround: true,
        facing: 1,
        hp: 100,
        selectedWeaponIndex: 0,
        accessories: { hat: 'sunhat', outfit: 'vest', neckwear: 'knit_scarf', extra: 'none' },
      },
      {
        teamId: 'teamB',
        isAI: false,
        species: 'bear',
        name: 'Barnaby',
        x: 1580,
        y: 800,
        snapToGround: true,
        facing: -1,
        hp: 100,
        selectedWeaponIndex: 0,
        accessories: { hat: 'sailor_cap', outfit: 'overalls', neckwear: 'none', extra: 'none' },
      },
      {
        teamId: 'teamB',
        isAI: false,
        species: 'giraffe',
        name: 'Noodle',
        x: 1700,
        y: 800,
        snapToGround: true,
        facing: -1,
        hp: 100,
        selectedWeaponIndex: 2,
        accessories: { hat: 'beret', outfit: 'none', neckwear: 'bowtie', extra: 'none' },
      },
    ],
  },
  {
    id: 'preset_domino_drown',
    builtin: true,
    name: 'Domino Knockback & Drowning',
    description:
      'Line of Scraps perched near a sharp cliff drop-off to test blast knockback, inter-Scrap domino collisions, and water drowning.',
    themeId: 'coastal',
    layout: 'flat_cliff',
    seed: 2048,
    wind: 0,
    dayPhase: 0.08,
    craters: [],
    scraps: [
      {
        teamId: 'teamA',
        isAI: false,
        species: 'capybara',
        name: 'Biscuit',
        x: 1740,
        y: 800,
        snapToGround: true,
        facing: 1,
        hp: 100,
        selectedWeaponIndex: 3,
        accessories: { hat: 'crown', outfit: 'none', neckwear: 'cape', extra: 'none' },
      },
      {
        teamId: 'teamB',
        isAI: true,
        species: 'dog',
        name: 'Waffles',
        x: 1940,
        y: 800,
        snapToGround: true,
        facing: -1,
        hp: 100,
        selectedWeaponIndex: 0,
        accessories: { hat: 'beanie', outfit: 'hoodie', neckwear: 'none', extra: 'none' },
      },
      {
        teamId: 'teamB',
        isAI: true,
        species: 'cat',
        name: 'Mochi',
        x: 2010,
        y: 800,
        snapToGround: true,
        facing: -1,
        hp: 100,
        selectedWeaponIndex: 0,
        accessories: { hat: 'tophat', outfit: 'none', neckwear: 'bowtie', extra: 'none' },
      },
      {
        teamId: 'teamB',
        isAI: true,
        species: 'zebra',
        name: 'Zigzag',
        x: 2080,
        y: 800,
        snapToGround: true,
        facing: -1,
        hp: 100,
        selectedWeaponIndex: 0,
        accessories: { hat: 'none', outfit: 'striped_tee', neckwear: 'knit_scarf', extra: 'none' },
      },
    ],
  },
  {
    id: 'preset_slope_overhang',
    builtin: true,
    name: 'Slopes, Overhang & Bounces',
    description:
      'Steep climbable ramp and deep cavern overhang to test ground-angle alignment, ceiling collision, and bouncing grenades.',
    themeId: 'autumn',
    layout: 'steep_overhang',
    seed: 3096,
    wind: -45,
    dayPhase: 0.44,
    craters: [],
    scraps: [
      {
        teamId: 'teamA',
        isAI: false,
        species: 'fox',
        name: 'Rusty',
        x: 1060,
        y: 780,
        snapToGround: true,
        facing: 1,
        hp: 100,
        selectedWeaponIndex: 1,
        accessories: { hat: 'beret', outfit: 'vest', neckwear: 'knit_scarf', extra: 'none' },
      },
      {
        teamId: 'teamA',
        isAI: false,
        species: 'sloth',
        name: 'Dozy',
        x: 1460,
        y: 660,
        snapToGround: true,
        facing: 1,
        hp: 100,
        selectedWeaponIndex: 2,
        accessories: { hat: 'beanie', outfit: 'hoodie', neckwear: 'none', extra: 'backpack' },
      },
      {
        teamId: 'teamB',
        isAI: true,
        species: 'armadillo',
        name: 'Rolly',
        x: 1860,
        y: 880,
        snapToGround: true,
        facing: -1,
        hp: 100,
        selectedWeaponIndex: 2,
        accessories: { hat: 'propeller', outfit: 'belt', neckwear: 'none', extra: 'none' },
      },
      {
        teamId: 'teamB',
        isAI: true,
        species: 'bear',
        name: 'Barnaby',
        x: 1680,
        y: 660,
        snapToGround: true,
        facing: -1,
        hp: 100,
        selectedWeaponIndex: 0,
        accessories: { hat: 'chef_hat', outfit: 'overalls', neckwear: 'none', extra: 'none' },
      },
    ],
  },
  {
    id: 'preset_night_craters',
    builtin: true,
    name: 'Midnight Craters & Floating Ledges',
    description:
      'Starry midnight archway with pre-blasted craters and strong crosswind to test crater replay, night lighting, and elevated ledges.',
    themeId: 'meadow',
    layout: 'arch_canyon',
    seed: 4096,
    wind: 95,
    dayPhase: 0.72,
    craters: [
      { cx: 1440, cy: 785, r: 58 },
      { cx: 1210, cy: 795, r: 44 },
    ],
    scraps: [
      {
        teamId: 'teamA',
        isAI: false,
        species: 'orangutan',
        name: 'Mango',
        x: 1040,
        y: 530,
        snapToGround: true,
        facing: 1,
        hp: 85,
        selectedWeaponIndex: 0,
        accessories: { hat: 'sunhat', outfit: 'none', neckwear: 'cape', extra: 'flower' },
      },
      {
        teamId: 'teamA',
        isAI: false,
        species: 'cat',
        name: 'Mochi',
        x: 1320,
        y: 780,
        snapToGround: true,
        facing: 1,
        hp: 70,
        selectedWeaponIndex: 2,
        accessories: { hat: 'none', outfit: 'tutu', neckwear: 'bowtie', extra: 'none' },
      },
      {
        teamId: 'teamB',
        isAI: true,
        species: 'giraffe',
        name: 'Noodle',
        x: 1840,
        y: 530,
        snapToGround: true,
        facing: -1,
        hp: 90,
        selectedWeaponIndex: 0,
        accessories: { hat: 'sailor_cap', outfit: 'none', neckwear: 'knit_scarf', extra: 'none' },
      },
      {
        teamId: 'teamB',
        isAI: true,
        species: 'dog',
        name: 'Waffles',
        x: 1620,
        y: 780,
        snapToGround: true,
        facing: -1,
        hp: 65,
        selectedWeaponIndex: 0,
        accessories: { hat: 'beanie', outfit: 'vest', neckwear: 'none', extra: 'none' },
      },
    ],
  },
];

function validLayout(id) {
  return LANDSCAPE_PRESETS.some((l) => l.id === id) ? id : 'flat_cliff';
}

function validTheme(id) {
  return MAP_THEMES[id] ? id : 'meadow';
}

function normalizeScrap(raw, idx) {
  const species = ALL_SPECIES_IDS.includes(raw?.species)
    ? raw.species
    : ALL_SPECIES_IDS[idx % ALL_SPECIES_IDS.length];
  const cfg = SPECIES_CONFIG[species] || SPECIES_CONFIG.capybara;
  const teamId = ['teamA', 'teamB', 'teamC', 'teamD'].includes(raw?.teamId) ? raw.teamId : 'teamA';
  const x = Math.max(120, Math.min(WORLD_W - 120, Math.round(Number(raw?.x) || 1200 + idx * 140)));
  const y = Math.max(180, Math.min(1180, Math.round(Number(raw?.y) || 780)));
  return {
    teamId,
    isAI: !!raw?.isAI,
    species,
    name: String(raw?.name || cfg.defaultName).trim().slice(0, 14) || cfg.defaultName,
    x,
    y,
    snapToGround: raw?.snapToGround !== false,
    facing: Number(raw?.facing) < 0 ? -1 : 1,
    hp: Math.max(1, Math.min(100, Math.round(Number(raw?.hp) || 100))),
    selectedWeaponIndex: Math.max(0, Math.min(7, Math.round(Number(raw?.selectedWeaponIndex) || 0))),
    accessories: sanitizeAccessories(raw?.accessories || getDefaultAccessories(species)),
  };
}

export function normalizeTestCase(raw, forceCustom = false) {
  const scrapsRaw = Array.isArray(raw?.scraps) && raw.scraps.length > 0
    ? raw.scraps.slice(0, 12)
    : BUILTIN_TEST_CASES[0].scraps;

  const cratersRaw = Array.isArray(raw?.craters) ? raw.craters : [];
  const craters = cratersRaw
    .filter((c) => Number.isFinite(Number(c?.cx)) && Number.isFinite(Number(c?.cy)))
    .slice(0, 80)
    .map((c) => ({
      cx: Math.round(Number(c.cx)),
      cy: Math.round(Number(c.cy)),
      r: Math.max(12, Math.min(140, Math.round(Number(c.r) || 44))),
    }));

  const rawPhase = Number(raw?.dayPhase);
  const dayPhase = Number.isFinite(rawPhase) ? ((rawPhase % 1) + 1) % 1 : 0.16;

  const rawWind = Number(raw?.wind);
  const wind = Number.isFinite(rawWind) ? Math.max(-185, Math.min(185, Math.round(rawWind))) : 0;

  return {
    id: forceCustom
      ? `tc_${Date.now().toString(36)}_${Math.floor(Math.random() * 9999)}`
      : String(raw?.id || `tc_${Date.now().toString(36)}`),
    builtin: forceCustom ? false : !!raw?.builtin,
    name: String(raw?.name || 'Custom Test Case').trim().slice(0, 36) || 'Custom Test Case',
    description: String(raw?.description || '').trim().slice(0, 180),
    themeId: validTheme(raw?.themeId),
    layout: validLayout(raw?.layout),
    seed: Math.max(1, Math.min(999999, Math.round(Number(raw?.seed) || 1337))),
    wind,
    dayPhase: Number(dayPhase.toFixed(2)),
    craters,
    scraps: scrapsRaw.map((s, i) => normalizeScrap(s, i)),
  };
}

class TestCaseStore {
  constructor() {
    this.customCases = this._load();
  }

  _load() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      return parsed.map((tc) => normalizeTestCase({ ...tc, builtin: false }));
    } catch {
      return [];
    }
  }

  _persist() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.customCases));
    } catch {
      // ignore storage quota errors
    }
  }

  getAll() {
    return [
      ...BUILTIN_TEST_CASES.map((tc) => normalizeTestCase(tc)),
      ...this.customCases.map((tc) => normalizeTestCase(tc)),
    ];
  }

  getById(id) {
    return this.getAll().find((tc) => tc.id === id) || null;
  }

  createBlank() {
    return normalizeTestCase(
      {
        name: 'New Physics Test',
        description: 'Custom landscape & Scrap placement for debugging.',
        themeId: 'meadow',
        layout: 'flat_cliff',
        seed: Math.floor(1000 + Math.random() * 8999),
        wind: 0,
        dayPhase: 0.16,
        craters: [],
        scraps: [
          {
            teamId: 'teamA',
            isAI: false,
            species: 'capybara',
            name: 'Biscuit',
            x: 1180,
            y: 800,
            snapToGround: true,
            facing: 1,
            hp: 100,
          },
          {
            teamId: 'teamB',
            isAI: false,
            species: 'orangutan',
            name: 'Mango',
            x: 1620,
            y: 800,
            snapToGround: true,
            facing: -1,
            hp: 100,
          },
        ],
      },
      true
    );
  }

  save(tc) {
    const isPreset = BUILTIN_TEST_CASES.some((p) => p.id === tc.id) || tc.builtin;
    const normalized = normalizeTestCase(tc, isPreset || !tc.id);
    const idx = this.customCases.findIndex((c) => c.id === normalized.id);
    if (idx >= 0) {
      this.customCases[idx] = normalized;
    } else {
      this.customCases.unshift(normalized);
    }
    this._persist();
    return normalized;
  }

  delete(id) {
    const idx = this.customCases.findIndex((c) => c.id === id);
    if (idx === -1) return false;
    this.customCases.splice(idx, 1);
    this._persist();
    return true;
  }

  exportJson(tc) {
    const clean = normalizeTestCase(tc);
    return JSON.stringify(clean, null, 2);
  }

  importJson(jsonText) {
    const parsed = JSON.parse(jsonText);
    return this.save({ ...parsed, builtin: false });
  }
}

export const testCaseStore = new TestCaseStore();
