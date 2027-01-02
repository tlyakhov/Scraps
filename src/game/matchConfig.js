'use strict';

import {
  WORLD_W,
  WORLD_H,
  WATER_Y,
  GRAVITY,
  MAX_WIND,
  CTF_CONFIG,
  CHARACTER_MAX_HP,
  MAP_THEMES,
} from './constants.js';
import { BIOME_MIX_OPTIONS } from './biomes.js';
import { readJsonStorage, writeJsonStorage } from '../storage/storageAdapter.js';

const STORAGE_KEY = 'scraps_match_rules_v1';

export const MAP_SIZE_PRESETS = {
  compact: { id: 'compact', label: 'Compact (3840×1200)', worldW: 3840, worldH: 1200 },
  standard: { id: 'standard', label: 'Standard (5760×1340)', worldW: WORLD_W, worldH: WORLD_H },
  large: { id: 'large', label: 'Large (6720×1480)', worldW: 6720, worldH: 1480 },
  epic: { id: 'epic', label: 'Epic (7680×1600)', worldW: 7680, worldH: 1600 },
};

export const TERRAIN_ARCHETYPE_OPTIONS = [
  { id: 'random', label: 'Random WFC Landscape' },
  { id: 'swiss_cheese', label: 'Swiss-Cheese Caverns' },
  { id: 'archipelago', label: 'Archipelago Islands' },
  { id: 'floating_platforms', label: 'Floating Sky Platforms' },
  { id: 'tiered_cliffs', label: 'Tiered Cliffs & Caves' },
  { id: 'classic_hills', label: 'Classic Rolling Hills' },
  { id: 'twin_peaks', label: 'Twin Mountain Peaks' },
  { id: 'mesa_valley', label: 'Mesa & Valley Plateaus' },
  { id: 'flat_cliff', label: 'Flat Cliff Plateau' },
  { id: 'steep_overhang', label: 'Steep Ramp & Overhang' },
  { id: 'twin_towers', label: 'Twin Cliffs & Chasm' },
  { id: 'arch_canyon', label: 'Bridge Arch & Ledges' },
];

export const START_TIME_OPTIONS = [
  { id: 'sunrise', label: 'Sunrise (Dawn)', phase: 0.06 },
  { id: 'daytime', label: 'High Noon (Bright)', phase: 0.24 },
  { id: 'sunset', label: 'Golden Sunset', phase: 0.48 },
  { id: 'midnight', label: 'Starry Midnight', phase: 0.74 },
];

export const SLOT_CONTROL_OPTIONS = Object.freeze([
  { id: 'human', label: 'Human Player' },
  { id: 'cpu_novice', label: 'CPU (Novice)' },
  { id: 'cpu_easy', label: 'CPU (Easy)' },
  { id: 'cpu_medium', label: 'CPU (Medium)' },
  { id: 'cpu_hard', label: 'CPU (Hard)' },
  { id: 'cpu_master', label: 'CPU (Master)' },
]);

export const DEFAULT_SLOT_CONTROLS = Object.freeze({
  teamA: 'human',
  teamB: 'cpu_medium',
  teamC: 'cpu_hard',
  teamD: 'cpu_easy',
});

const VALID_SLOT_CONTROLS = new Set(SLOT_CONTROL_OPTIONS.map((o) => o.id));

export const DEFAULT_MATCH_RULES = {
  // Teams & Squads
  teamCount: 2, // 2..4 participating teams
  teamAControl: DEFAULT_SLOT_CONTROLS.teamA, // 'human' | 'cpu_novice' | 'cpu_easy' | 'cpu_medium' | 'cpu_hard' | 'cpu_master'
  teamBControl: DEFAULT_SLOT_CONTROLS.teamB,
  teamCControl: DEFAULT_SLOT_CONTROLS.teamC,
  teamDControl: DEFAULT_SLOT_CONTROLS.teamD,
  teamACharacterCount: 4,
  teamBCharacterCount: 4,
  teamCCharacterCount: 4,
  teamDCharacterCount: 4,
  teamAStartHp: CHARACTER_MAX_HP,
  teamBStartHp: CHARACTER_MAX_HP,
  teamCStartHp: CHARACTER_MAX_HP,
  teamDStartHp: CHARACTER_MAX_HP,
  teamADamageScale: 1.0,
  teamBDamageScale: 1.0,
  teamCDamageScale: 1.0,
  teamDDamageScale: 1.0,
  spawnLayout: 'opposed', // 'opposed' (CTF bases) | 'mixed'
  teamASpread: 0.45, // 0.10 (clustered) .. 1.0 (full width)
  teamBSpread: 0.45,
  teamCSpread: 0.45,
  teamDSpread: 0.45,

  // Diorama & Battlefield
  themeId: 'random', // 'random' | 'meadow' | 'autumn' | 'coastal'
  customLevelId: '', // '' for procedural map, or saved custom level ID
  mapSize: 'standard', // 'compact' | 'standard' | 'large' | 'epic'
  terrainArchetype: 'random',
  biomeMix: 'mixed', // 'mixed' | 'wild_mix' | 'alpine_ice' | 'urban_masonry' | 'wetlands' | 'classic_single' | 'glass_palace'
  terrainPct: 42, // % of battlefield taken up by solid terrain
  waterPct: 12, // % of battlefield height taken up by ocean water
  emptySpacePct: 46, // derived: 100 - terrainPct - waterPct

  // Real-Time Capture the Flag & Physics Mechanics
  targetScore: CTF_CONFIG.DEFAULT_TARGET_SCORE, // 1..10 flag captures to win
  flagReturnTime: CTF_CONFIG.FLAG_AUTO_RETURN_SEC, // 5..60s dropped flag auto-return
  classicCtfReturnRule: true, // Own flag must be at base to score a capture
  cooldownScale: 1.0, // 0.4..2.0 weapon cooldown multiplier
  gravityScale: 1.0, // 0.3..2.0
  maxWind: MAX_WIND, // 0..350
  knockbackScale: 1.0, // 0.25..2.5
  craterScale: 1.0, // 0.25..2.0
  fallDamageScale: 1.0, // 0 (off)..2.5
  movementScale: 1.0, // 0.5..2.0
  ammoMode: 'standard', // 'standard' | 'double' | 'unlimited'
  dayCycleTurns: 4, // 0 (frozen) | 2..12
  startDayPhase: 0.06,
  suddenDeathTurn: 0, // 0 (off) | 4..30
};

export const CUSTOM_MODE_PRESETS = [
  {
    id: 'classic',
    label: 'Classic Standard',
    rules: { ...DEFAULT_MATCH_RULES },
  },
  {
    id: 'duel_1v1',
    label: '1v1 High-Stakes Duel',
    rules: {
      ...DEFAULT_MATCH_RULES,
      teamACharacterCount: 1,
      teamBCharacterCount: 1,
      teamAStartHp: 200,
      teamBStartHp: 200,
      mapSize: 'compact',
      targetScore: 3,
      cooldownScale: 0.7,
      spawnLayout: 'opposed',
      ammoMode: 'double',
    },
  },
  {
    id: 'moon_chaos',
    label: 'Low-Gravity Moon Chaos',
    rules: {
      ...DEFAULT_MATCH_RULES,
      themeId: 'coastal',
      biomeMix: 'alpine_ice',
      gravityScale: 0.42,
      knockbackScale: 1.9,
      craterScale: 1.5,
      movementScale: 1.45,
      maxWind: 260,
      ammoMode: 'unlimited',
      startDayPhase: 0.74,
      dayCycleTurns: 0,
      terrainPct: 32,
      waterPct: 16,
    },
  },
  {
    id: 'glass_shatter',
    label: 'Glass & Brick Shatter',
    rules: {
      ...DEFAULT_MATCH_RULES,
      themeId: 'meadow',
      biomeMix: 'urban_masonry',
      knockbackScale: 1.35,
      craterScale: 1.2,
      ammoMode: 'double',
    },
  },
  {
    id: 'high_tide',
    label: 'High-Tide Knock-Off',
    rules: {
      ...DEFAULT_MATCH_RULES,
      mapSize: 'compact',
      terrainPct: 24,
      waterPct: 34,
      knockbackScale: 1.85,
      teamADamageScale: 0.65,
      teamBDamageScale: 0.65,
      suddenDeathTurn: 6,
      cooldownScale: 0.8,
      teamASpread: 0.65,
      teamBSpread: 0.65,
    },
  },
  {
    id: 'four_way_chaos',
    label: '4-Way Paper Free-For-All',
    rules: {
      ...DEFAULT_MATCH_RULES,
      teamCount: 4,
      teamACharacterCount: 3,
      teamBCharacterCount: 3,
      teamCCharacterCount: 3,
      teamDCharacterCount: 3,
      mapSize: 'large',
      biomeMix: 'wild_mix',
      spawnLayout: 'opposed',
      teamASpread: 0.78,
      teamBSpread: 0.78,
      teamCSpread: 0.78,
      teamDSpread: 0.78,
      targetScore: 5,
      ammoMode: 'double',
    },
  },
  {
    id: 'mega_siege',
    label: 'Mega 8v8 Siege',
    rules: {
      ...DEFAULT_MATCH_RULES,
      teamACharacterCount: 8,
      teamBCharacterCount: 8,
      mapSize: 'epic',
      terrainPct: 54,
      waterPct: 10,
      spawnLayout: 'opposed',
      teamASpread: 0.9,
      teamBSpread: 0.9,
      targetScore: 5,
      craterScale: 1.35,
      ammoMode: 'double',
      suddenDeathTurn: 16,
    },
  },
  {
    id: 'ai_showcase',
    label: 'AI vs AI Showcase',
    rules: {
      ...DEFAULT_MATCH_RULES,
      teamCount: 2,
      teamAControl: 'cpu_hard',
      teamBControl: 'cpu_medium',
      teamACharacterCount: 3,
      teamBCharacterCount: 3,
      biomeMix: 'wild_mix',
      targetScore: 2,
      cooldownScale: 0.85,
      ammoMode: 'double',
      suddenDeathTurn: 16,
    },
  },
];

function clamp(v, min, max, fallback) {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

export function normalizeMatchRules(raw = {}) {
  const src = raw && typeof raw === 'object' ? raw : {};

  const mapSize = MAP_SIZE_PRESETS[src.mapSize] ? src.mapSize : DEFAULT_MATCH_RULES.mapSize;
  const themeId =
    src.themeId === 'random' || MAP_THEMES[src.themeId] ? src.themeId : DEFAULT_MATCH_RULES.themeId;
  const customLevelId = typeof src.customLevelId === 'string' ? src.customLevelId.trim() : '';
  const terrainArchetype = TERRAIN_ARCHETYPE_OPTIONS.some((a) => a.id === src.terrainArchetype)
    ? src.terrainArchetype
    : 'random';
  const biomeMix = BIOME_MIX_OPTIONS.some((b) => b.id === src.biomeMix)
    ? src.biomeMix
    : 'mixed';

  // Enforce clean Terrain % + Water % + Empty Space % = 100% (with >= 15% sky headroom!)
  let waterPct = Math.round(clamp(src.waterPct, 5, 50, DEFAULT_MATCH_RULES.waterPct));
  let terrainPct = Math.round(clamp(src.terrainPct, 15, 70, DEFAULT_MATCH_RULES.terrainPct));
  const minEmpty = 15;
  if (terrainPct + waterPct > 100 - minEmpty) {
    terrainPct = Math.max(15, 100 - minEmpty - waterPct);
    if (terrainPct + waterPct > 100 - minEmpty) {
      waterPct = Math.max(5, 100 - minEmpty - terrainPct);
    }
  }
  const emptySpacePct = Math.max(minEmpty, 100 - terrainPct - waterPct);

  const ammoMode = ['standard', 'double', 'unlimited'].includes(src.ammoMode)
    ? src.ammoMode
    : 'standard';
  const spawnLayout = src.spawnLayout === 'mixed' ? 'mixed' : 'opposed';
  const rawDayTurns = Math.round(clamp(src.dayCycleTurns, 0, 12, DEFAULT_MATCH_RULES.dayCycleTurns));
  const dayCycleTurns = rawDayTurns === 1 ? 2 : rawDayTurns;
  const rawSd = Math.round(clamp(src.suddenDeathTurn, 0, 30, DEFAULT_MATCH_RULES.suddenDeathTurn));
  const suddenDeathTurn = rawSd > 0 && rawSd < 4 ? 4 : rawSd;

  const normControl = (val, slotId) =>
    VALID_SLOT_CONTROLS.has(val) ? val : DEFAULT_SLOT_CONTROLS[slotId];

  return {
    teamCount: Math.round(clamp(src.teamCount, 2, 4, DEFAULT_MATCH_RULES.teamCount)),
    teamAControl: normControl(src.teamAControl, 'teamA'),
    teamBControl: normControl(src.teamBControl, 'teamB'),
    teamCControl: normControl(src.teamCControl, 'teamC'),
    teamDControl: normControl(src.teamDControl, 'teamD'),
    teamACharacterCount: Math.round(clamp(src.teamACharacterCount ?? src.teamAScrapCount, 1, 8, DEFAULT_MATCH_RULES.teamACharacterCount)),
    teamBCharacterCount: Math.round(clamp(src.teamBCharacterCount ?? src.teamBScrapCount, 1, 8, DEFAULT_MATCH_RULES.teamBCharacterCount)),
    teamCCharacterCount: Math.round(clamp(src.teamCCharacterCount ?? src.teamCScrapCount, 1, 8, DEFAULT_MATCH_RULES.teamCCharacterCount)),
    teamDCharacterCount: Math.round(clamp(src.teamDCharacterCount ?? src.teamDScrapCount, 1, 8, DEFAULT_MATCH_RULES.teamDCharacterCount)),
    teamAStartHp: Math.round(clamp(src.teamAStartHp, 25, 500, DEFAULT_MATCH_RULES.teamAStartHp)),
    teamBStartHp: Math.round(clamp(src.teamBStartHp, 25, 500, DEFAULT_MATCH_RULES.teamBStartHp)),
    teamCStartHp: Math.round(clamp(src.teamCStartHp, 25, 500, DEFAULT_MATCH_RULES.teamCStartHp)),
    teamDStartHp: Math.round(clamp(src.teamDStartHp, 25, 500, DEFAULT_MATCH_RULES.teamDStartHp)),
    teamADamageScale: Number(clamp(src.teamADamageScale, 0.25, 3.0, 1.0).toFixed(2)),
    teamBDamageScale: Number(clamp(src.teamBDamageScale, 0.25, 3.0, 1.0).toFixed(2)),
    teamCDamageScale: Number(clamp(src.teamCDamageScale, 0.25, 3.0, 1.0).toFixed(2)),
    teamDDamageScale: Number(clamp(src.teamDDamageScale, 0.25, 3.0, 1.0).toFixed(2)),
    spawnLayout,
    teamASpread: Number(clamp(src.teamASpread, 0.1, 1.0, 0.85).toFixed(2)),
    teamBSpread: Number(clamp(src.teamBSpread, 0.1, 1.0, 0.85).toFixed(2)),
    teamCSpread: Number(clamp(src.teamCSpread, 0.1, 1.0, 0.85).toFixed(2)),
    teamDSpread: Number(clamp(src.teamDSpread, 0.1, 1.0, 0.85).toFixed(2)),

    themeId,
    customLevelId,
    mapSize,
    terrainArchetype,
    biomeMix,
    terrainPct,
    waterPct,
    emptySpacePct,

    targetScore: Math.round(clamp(src.targetScore, 1, 10, CTF_CONFIG.DEFAULT_TARGET_SCORE)),
    flagReturnTime: Math.round(clamp(src.flagReturnTime, 5, 60, CTF_CONFIG.FLAG_AUTO_RETURN_SEC)),
    classicCtfReturnRule: src.classicCtfReturnRule !== false,
    cooldownScale: Number(clamp(src.cooldownScale, 0.4, 2.0, 1.0).toFixed(2)),
    gravityScale: Number(clamp(src.gravityScale, 0.3, 2.0, 1.0).toFixed(2)),
    maxWind: Math.round(clamp(src.maxWind, 0, 350, MAX_WIND)),
    knockbackScale: Number(clamp(src.knockbackScale, 0.25, 2.5, 1.0).toFixed(2)),
    craterScale: Number(clamp(src.craterScale, 0.25, 2.0, 1.0).toFixed(2)),
    fallDamageScale: Number(clamp(src.fallDamageScale, 0.0, 2.5, 1.0).toFixed(2)),
    movementScale: Number(clamp(src.movementScale, 0.5, 2.0, 1.0).toFixed(2)),
    ammoMode,
    dayCycleTurns,
    startDayPhase: Number(clamp(src.startDayPhase, 0.0, 0.99, 0.06).toFixed(2)),
    suddenDeathTurn,
  };
}

export function getTeamRule(rules, slotId) {
  const r = rules || DEFAULT_MATCH_RULES;
  const key = ['teamA', 'teamB', 'teamC', 'teamD'].includes(slotId) ? slotId : 'teamA';
  return {
    control: VALID_SLOT_CONTROLS.has(r[`${key}Control`])
      ? r[`${key}Control`]
      : DEFAULT_SLOT_CONTROLS[key],
    count: r[`${key}CharacterCount`] ?? DEFAULT_MATCH_RULES.teamACharacterCount,
    startHp: r[`${key}StartHp`] ?? CHARACTER_MAX_HP,
    damageScale: r[`${key}DamageScale`] ?? 1.0,
    spread: r[`${key}Spread`] ?? 0.85,
  };
}

/**
 * Resolves effective `{ type, isAI, aiSkill }` strictly from the per-match slot
 * controller (`'human' | 'cpu_novice' | 'cpu_easy' | 'cpu_medium' | 'cpu_hard' | 'cpu_master'`).
 * Teams no longer store a default Human/CPU controller.
 */
export function resolveSlotControl(controlMode, fallbackSlotId = 'teamA') {
  // Support legacy 2-arg `(teamCfg, controlMode)` call shape safely without reading team defaults
  const mode =
    typeof controlMode === 'string'
      ? controlMode
      : typeof fallbackSlotId === 'string' && VALID_SLOT_CONTROLS.has(fallbackSlotId)
        ? fallbackSlotId
        : DEFAULT_SLOT_CONTROLS[fallbackSlotId] || DEFAULT_SLOT_CONTROLS.teamA;

  if (mode === 'human') {
    return { type: 'human', isAI: false, aiSkill: 'medium' };
  }
  if (mode.startsWith('cpu_') && VALID_SLOT_CONTROLS.has(mode)) {
    return { type: 'cpu', isAI: true, aiSkill: mode.slice(4) };
  }
  const defMode = DEFAULT_SLOT_CONTROLS[fallbackSlotId] || DEFAULT_SLOT_CONTROLS.teamA;
  return defMode === 'human'
    ? { type: 'human', isAI: false, aiSkill: 'medium' }
    : resolveSlotControl(defMode, fallbackSlotId);
}

/**
 * Returns true when every participating team slot in `rules` is set to a CPU controller.
 */
export function isAllAiMatchup(rules) {
  const r = rules || DEFAULT_MATCH_RULES;
  const count = Math.max(2, Math.min(4, r.teamCount || 2));
  const slots = ['teamA', 'teamB', 'teamC', 'teamD'].slice(0, count);
  return slots.every((slotId) => {
    const mode = r[`${slotId}Control`] || DEFAULT_SLOT_CONTROLS[slotId];
    return resolveSlotControl(mode, slotId).isAI;
  });
}

export function resolveWorldMetrics(rules) {
  const r = normalizeMatchRules(rules);
  const sz = MAP_SIZE_PRESETS[r.mapSize] || MAP_SIZE_PRESETS.standard;
  const worldW = sz.worldW;
  const worldH = sz.worldH;
  // Standard default (12% water on 1340h -> waterY ≈ 1179; map 12% neatly close to classic 1212!)
  const waterY =
    r.mapSize === 'standard' && r.waterPct === DEFAULT_MATCH_RULES.waterPct
      ? WATER_Y
      : Math.round(worldH * (1 - r.waterPct / 100));
  return {
    worldW,
    worldH,
    waterY: Math.max(Math.round(worldH * 0.45), Math.min(worldH - 64, waterY)),
    gravity: Math.round(GRAVITY * r.gravityScale),
  };
}

class MatchConfigStore {
  constructor() {
    this.rules = this._load();
  }

  _load() {
    const parsed = readJsonStorage(STORAGE_KEY, null);
    if (parsed) return normalizeMatchRules(parsed);
    return normalizeMatchRules(DEFAULT_MATCH_RULES);
  }

  _persist() {
    writeJsonStorage(STORAGE_KEY, this.rules);
  }

  getRules() {
    return normalizeMatchRules(this.rules);
  }

  updateRules(patch) {
    this.rules = normalizeMatchRules({ ...this.rules, ...patch });
    this._persist();
    return this.getRules();
  }

  resetDefaults() {
    this.rules = normalizeMatchRules(DEFAULT_MATCH_RULES);
    this._persist();
    return this.getRules();
  }
}

export const matchConfigStore = new MatchConfigStore();
