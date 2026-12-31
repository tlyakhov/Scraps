'use strict';

/**
 * Neural AI Architecture Hyperparameters (SCRP v4 — Value-Guided Spatial Policy),
 * Action Space Codecs, and 5-Tier Difficulty Profiles.
 *
 * SCRP v4 replaces all hand-coded tactical/cover/endgame heuristics with:
 *  - A raw 5-channel `24x48` full-arena spatial grid (`mapGrid`) that resolves
 *    underground tunnels, caverns, islands, and cover pockets across the whole map
 *  - A 2D Full-Map Spatial Waypoint Head (`12x24` = 288 cells) for both pre-shot
 *    positioning and post-shot retreat, paired with a generic terrain-graph BFS
 *    traverser (`terrainTraverser.js`)
 *  - Pure learned Value Critic `V_theta(s')` ranking over hypothetical post-turn
 *    states — zero hand-coded tactical scoring weights.
 */

export const NEURAL_AI_SPEC = Object.freeze({
  VERSION: 4,
  MAGIC: 0x50524353, // 'SCRP' little-endian
  WEIGHTS_URL: 'assets/ai/scraps_policy_v1.bin',

  // Raw observation dimensions (shared verbatim between JS encoder and PyTorch model)
  GLOBAL_DIM: 32,
  LOCAL_C: 3,
  LOCAL_H: 16,
  LOCAL_W: 16,
  LOCAL_CELL_PX: 24,
  MAP_C: 5,
  MAP_H: 24,
  MAP_W: 48,
  GOAL_H: 12,
  GOAL_W: 24,
  N_GOAL_CELLS: 12 * 24,
  MAX_ENTITIES: 16,
  ENTITY_DIM: 16,
  N_WEAPONS: 9,
  WEAPON_DIM: 16,

  // Backbone dimensions (~235K params, ~240 KB int8, ~2.3 ms/call in pure JS)
  D_MODEL: 64,
  N_HEADS: 4,
  FFN_DIM: 128,
  N_LAYERS: 2,
  EMB_DIM: 16,
  TARGET_COND_DIM: 96,
  AIM_COND_DIM: 128,
  AIM_HIDDEN_DIM: 96,
  POWER_COND_DIM: 96,

  // Action space sizes
  N_ANGLE_BINS: 72,
  N_POWER_BINS: 32,
});

export const AI_DIFFICULTY_ORDER = Object.freeze(['novice', 'easy', 'medium', 'hard', 'master']);

/**
 * 5 calibrated CPU difficulty tiers controlled purely via policy sampling
 * temperature, neural proposal budget (`valueRollouts`), and execution scatter.
 */
export const AI_DIFFICULTY_PROFILES = Object.freeze({
  novice: Object.freeze({
    id: 'novice',
    label: 'Novice',
    tier: 1,
    temperature: 2.85,
    targetTemp: 2.7,
    weaponTemp: 2.9,
    angleTemp: 2.8,
    powerTemp: 2.7,
    goalTemp: 2.6,
    topP: 0.99,
    valueRollouts: 1,
    goalCandidates: 1,
    refineTopM: 0,
    refineRounds: 0,
    angleScatter: 0.50,
    powerScatter: 0.40,
    airstrikeFuzz: 270,
    thinkTime: 0.95,
    aimPause: 0.65,
  }),
  easy: Object.freeze({
    id: 'easy',
    label: 'Easy',
    tier: 2,
    temperature: 1.25,
    targetTemp: 1.15,
    weaponTemp: 1.35,
    angleTemp: 1.20,
    powerTemp: 1.20,
    goalTemp: 1.35,
    topP: 0.92,
    valueRollouts: 2,
    goalCandidates: 1,
    refineTopM: 0,
    refineRounds: 0,
    angleScatter: 0.155,
    powerScatter: 0.145,
    airstrikeFuzz: 110,
    thinkTime: 0.85,
    aimPause: 0.72,
  }),
  medium: Object.freeze({
    id: 'medium',
    label: 'Medium',
    tier: 3,
    temperature: 0.65,
    targetTemp: 0.60,
    weaponTemp: 0.72,
    angleTemp: 0.58,
    powerTemp: 0.58,
    goalTemp: 0.75,
    topP: 0.84,
    valueRollouts: 6,
    goalCandidates: 2,
    refineTopM: 1,
    refineRounds: 1,
    angleScatter: 0.072,
    powerScatter: 0.072,
    airstrikeFuzz: 54,
    thinkTime: 0.80,
    aimPause: 0.78,
  }),
  hard: Object.freeze({
    id: 'hard',
    label: 'Hard',
    tier: 4,
    temperature: 0.28,
    targetTemp: 0.25,
    weaponTemp: 0.34,
    angleTemp: 0.25,
    powerTemp: 0.25,
    goalTemp: 0.45,
    topP: 0.65,
    valueRollouts: 14,
    goalCandidates: 3,
    refineTopM: 2,
    refineRounds: 2,
    angleScatter: 0.036,
    powerScatter: 0.036,
    airstrikeFuzz: 24,
    thinkTime: 0.78,
    aimPause: 0.82,
  }),
  master: Object.freeze({
    id: 'master',
    label: 'Master',
    tier: 5,
    temperature: 0.05,
    targetTemp: 0.05,
    weaponTemp: 0.06,
    angleTemp: 0.04,
    powerTemp: 0.04,
    goalTemp: 0.25,
    topP: 0.25,
    valueRollouts: 32,
    goalCandidates: 5,
    refineTopM: 4,
    refineRounds: 3,
    angleScatter: 0.0,
    powerScatter: 0.0,
    airstrikeFuzz: 0,
    thinkTime: 0.75,
    aimPause: 0.88,
  }),
});

export function wrapAngle(rad) {
  let a = rad;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

export function aimToAngleBinRes(facing, localAngle) {
  const worldAngle = wrapAngle(facing >= 0 ? localAngle : Math.PI - localAngle);
  const binWidth = (Math.PI * 2) / NEURAL_AI_SPEC.N_ANGLE_BINS;
  const rawIdx = Math.floor((worldAngle + Math.PI) / binWidth);
  const bin = Math.max(0, Math.min(NEURAL_AI_SPEC.N_ANGLE_BINS - 1, rawIdx));
  const center = -Math.PI + (bin + 0.5) * binWidth;
  const res = Math.max(-0.5, Math.min(0.5, wrapAngle(worldAngle - center) / binWidth));
  return { bin, res };
}

export function angleBinResToAim(bin, res = 0, scatter = 0) {
  const binWidth = (Math.PI * 2) / NEURAL_AI_SPEC.N_ANGLE_BINS;
  const clampedBin = Math.max(0, Math.min(NEURAL_AI_SPEC.N_ANGLE_BINS - 1, bin | 0));
  const clampedRes = Math.max(-0.5, Math.min(0.5, res));
  const worldAngle = wrapAngle(-Math.PI + (clampedBin + 0.5 + clampedRes) * binWidth + scatter);
  const facing = Math.cos(worldAngle) >= 0 ? 1 : -1;
  const rawLocal = facing === 1 ? worldAngle : wrapAngle(Math.PI - worldAngle);
  const aimAngle = Math.max(-1.42, Math.min(1.25, rawLocal));
  return { facing, aimAngle, worldAngle };
}

export function powerToBinRes(power) {
  const norm = Math.max(0, Math.min(0.999999, (power - 0.05) / 0.95));
  const scaled = norm * NEURAL_AI_SPEC.N_POWER_BINS;
  const bin = Math.max(0, Math.min(NEURAL_AI_SPEC.N_POWER_BINS - 1, Math.floor(scaled)));
  const res = Math.max(-0.5, Math.min(0.5, scaled - (bin + 0.5)));
  return { bin, res };
}

export function powerBinResToValue(bin, res = 0, scatter = 0) {
  const clampedBin = Math.max(0, Math.min(NEURAL_AI_SPEC.N_POWER_BINS - 1, bin | 0));
  const clampedRes = Math.max(-0.5, Math.min(0.5, res));
  const norm = (clampedBin + 0.5 + clampedRes) / NEURAL_AI_SPEC.N_POWER_BINS;
  return Math.max(0.05, Math.min(1.0, 0.05 + norm * 0.95 + scatter));
}

/**
 * Converts a world `(x, y)` coordinate into a `[0..287]` spatial goal cell index
 * on the `12x24` full-arena waypoint grid.
 */
export function worldToGoalCell(x, y, worldW, waterY) {
  const S = NEURAL_AI_SPEC;
  const mapTop = 40;
  const mapSpanY = Math.max(200, waterY + 20 - mapTop);
  const c = Math.max(0, Math.min(S.GOAL_W - 1, Math.floor((x / worldW) * S.GOAL_W)));
  const r = Math.max(0, Math.min(S.GOAL_H - 1, Math.floor(((y - mapTop) / mapSpanY) * S.GOAL_H)));
  return r * S.GOAL_W + c;
}

/**
 * Converts a `[0..287]` spatial goal cell index back into arena center `(x, y)`.
 */
export function goalCellToWorld(cellIdx, worldW, waterY) {
  const S = NEURAL_AI_SPEC;
  const clamped = Math.max(0, Math.min(S.N_GOAL_CELLS - 1, cellIdx | 0));
  const r = Math.floor(clamped / S.GOAL_W);
  const c = clamped % S.GOAL_W;
  const mapTop = 40;
  const mapSpanY = Math.max(200, waterY + 20 - mapTop);
  return {
    x: ((c + 0.5) / S.GOAL_W) * worldW,
    y: mapTop + ((r + 0.5) / S.GOAL_H) * mapSpanY,
  };
}
