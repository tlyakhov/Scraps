'use strict';

/**
 * Neural AI Model Architecture Hyperparameters (SCRP v3), Action Space Codec,
 * and 5-Tier Difficulty Profiles (Novice -> Easy -> Medium -> Hard -> Master).
 *
 * SCRP v3 upgrades:
 *  - Expanded `globalFeat[72]` with endgame survival flags (last survivor, low-HP
 *    last survivor, 1-shot kill feasibility), exposure-to-enemies, nearby cover
 *    shelter scores, and Sudden Death urgency
 *  - 11 expressive pre-shot movement primitives (up to 2.4s walks + jump-climbs)
 *  - 7 cover-seeking post-shot retreat primitives (including jump-to-cover)
 *  - Policy-guided tactical positioning & 2-ply counter-threat lookahead scaled by tier
 */

export const NEURAL_AI_SPEC = Object.freeze({
  VERSION: 3,
  MAGIC: 0x50524353, // 'SCRP' little-endian
  WEIGHTS_URL: 'assets/ai/scraps_policy_v1.bin',

  // Observation dimensions (shared verbatim between JS encoder and PyTorch model)
  GLOBAL_DIM: 72,
  LOCAL_C: 3,
  LOCAL_H: 16,
  LOCAL_W: 16,
  LOCAL_CELL_PX: 24,
  GLOBAL_MAP_C: 3,
  GLOBAL_MAP_H: 12,
  GLOBAL_MAP_W: 24,
  MAX_ENTITIES: 16,
  ENTITY_DIM: 32,
  N_WEAPONS: 9,
  WEAPON_DIM: 16,

  // Transformer / backbone dimensions (leaner d=64 for fast inference + strong generalization)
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
  N_MOVE: 11,
  N_ANGLE_BINS: 72,
  N_POWER_BINS: 32,
  N_RETREAT: 7,
});

/**
 * 11 expressive pre-shot movement primitives allowing real terrain traversal,
 * advancing toward adversaries, taking high ground, and jump-climbing ridges.
 */
export const MOVE_ACTIONS = Object.freeze([
  { id: 'stay', dir: 0, duration: 0, jump: false },
  { id: 'walk_l_short', dir: -1, duration: 0.55, jump: false },
  { id: 'walk_l_med', dir: -1, duration: 1.35, jump: false },
  { id: 'walk_l_long', dir: -1, duration: 2.35, jump: false },
  { id: 'walk_r_short', dir: 1, duration: 0.55, jump: false },
  { id: 'walk_r_med', dir: 1, duration: 1.35, jump: false },
  { id: 'walk_r_long', dir: 1, duration: 2.35, jump: false },
  { id: 'jump_l_short', dir: -1, duration: 0.75, jump: true },
  { id: 'jump_l_climb', dir: -1, duration: 1.85, jump: true },
  { id: 'jump_r_short', dir: 1, duration: 0.75, jump: true },
  { id: 'jump_r_climb', dir: 1, duration: 1.85, jump: true },
]);

/**
 * 7 post-shot retreat primitives enabling Scraps to duck behind hills, dip into
 * craters, or jump over ridges into terrain cover during the retreat window.
 */
export const RETREAT_ACTIONS = Object.freeze([
  { id: 'stay', dir: 0, duration: 0, jump: false },
  { id: 'walk_l_short', dir: -1, duration: 0.85, jump: false },
  { id: 'walk_l_full', dir: -1, duration: 2.40, jump: false },
  { id: 'walk_r_short', dir: 1, duration: 0.85, jump: false },
  { id: 'walk_r_full', dir: 1, duration: 2.40, jump: false },
  { id: 'jump_l_cover', dir: -1, duration: 1.95, jump: true },
  { id: 'jump_r_cover', dir: 1, duration: 1.95, jump: true },
]);

export const AI_DIFFICULTY_ORDER = Object.freeze(['novice', 'easy', 'medium', 'hard', 'master']);

/**
 * 5 calibrated neural CPU difficulty tiers scaling policy sampling temperature,
 * tactical position search breadth, 2-ply counter-threat lookahead depth, and
 * execution scatter.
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
    topP: 0.99,
    searchRollouts: 1,
    searchTemp: 2.85,
    refineTopM: 0,
    refineRounds: 0,
    tacticalPositions: 0,
    counterThreatWeight: 0.0,
    coverRetreatLookahead: false,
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
    topP: 0.92,
    searchRollouts: 2,
    searchTemp: 1.20,
    refineTopM: 0,
    refineRounds: 0,
    tacticalPositions: 1,
    counterThreatWeight: 0.25,
    coverRetreatLookahead: false,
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
    topP: 0.84,
    searchRollouts: 5,
    searchTemp: 0.72,
    refineJitter: 0.05,
    refineTopM: 1,
    refineRounds: 1,
    tacticalPositions: 3,
    counterThreatWeight: 0.60,
    coverRetreatLookahead: true,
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
    temperature: 0.25,
    targetTemp: 0.22,
    weaponTemp: 0.30,
    angleTemp: 0.22,
    powerTemp: 0.22,
    topP: 0.62,
    searchRollouts: 12,
    searchTemp: 0.82,
    refineJitter: 0.08,
    refineTopM: 2,
    refineRounds: 2,
    tacticalPositions: 5,
    counterThreatWeight: 0.90,
    coverRetreatLookahead: true,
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
    temperature: 0.04,
    targetTemp: 0.04,
    weaponTemp: 0.05,
    angleTemp: 0.03,
    powerTemp: 0.03,
    topP: 0.22,
    searchRollouts: 36,
    searchTemp: 1.15,
    refineJitter: 0.14,
    refineTopM: 4,
    refineRounds: 3,
    tacticalPositions: 7,
    counterThreatWeight: 1.15,
    coverRetreatLookahead: true,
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

/**
 * Encodes a `(facing, localAngle)` pair into `{ bin: 0..71, res: [-0.5, 0.5] }`.
 */
export function aimToAngleBinRes(facing, localAngle) {
  const worldAngle = wrapAngle(facing >= 0 ? localAngle : Math.PI - localAngle);
  const binWidth = (Math.PI * 2) / NEURAL_AI_SPEC.N_ANGLE_BINS;
  const shifted = worldAngle + Math.PI;
  const rawIdx = Math.floor(shifted / binWidth);
  const bin = Math.max(0, Math.min(NEURAL_AI_SPEC.N_ANGLE_BINS - 1, rawIdx));
  const center = -Math.PI + (bin + 0.5) * binWidth;
  const res = Math.max(-0.5, Math.min(0.5, wrapAngle(worldAngle - center) / binWidth));
  return { bin, res };
}

/**
 * Decodes `{ bin, res }` (plus optional scatter) back into `{ facing, aimAngle, worldAngle }`.
 */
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

/**
 * Encodes a continuous charge power `[0.05, 1.0]` into `{ bin: 0..31, res: [-0.5, 0.5] }`.
 */
export function powerToBinRes(power) {
  const lo = 0.05;
  const span = 0.95;
  const norm = Math.max(0, Math.min(0.999999, (power - lo) / span));
  const scaled = norm * NEURAL_AI_SPEC.N_POWER_BINS;
  const bin = Math.max(0, Math.min(NEURAL_AI_SPEC.N_POWER_BINS - 1, Math.floor(scaled)));
  const res = Math.max(-0.5, Math.min(0.5, scaled - (bin + 0.5)));
  return { bin, res };
}

/**
 * Decodes `{ bin, res }` (plus optional scatter) into continuous power in `[0.05, 1.0]`.
 */
export function powerBinResToValue(bin, res = 0, scatter = 0) {
  const clampedBin = Math.max(0, Math.min(NEURAL_AI_SPEC.N_POWER_BINS - 1, bin | 0));
  const clampedRes = Math.max(-0.5, Math.min(0.5, res));
  const norm = (clampedBin + 0.5 + clampedRes) / NEURAL_AI_SPEC.N_POWER_BINS;
  return Math.max(0.05, Math.min(1.0, 0.05 + norm * 0.95 + scatter));
}

/**
 * Maps a continuous `(walkDir, walkDuration, jump)` tuple to the closest MOVE_ACTIONS index.
 */
export function walkToMoveAction(walkDir, walkDuration, jump = false) {
  if (!walkDir || walkDuration < 0.12) return 0;
  if (jump) {
    if (walkDir < 0) return walkDuration < 1.25 ? 7 : 8;
    return walkDuration < 1.25 ? 9 : 10;
  }
  if (walkDir < 0) return walkDuration < 0.90 ? 1 : walkDuration < 1.80 ? 2 : 3;
  return walkDuration < 0.90 ? 4 : walkDuration < 1.80 ? 5 : 6;
}

/**
 * Maps a retreat `(dir, duration, jump)` tuple to the closest RETREAT_ACTIONS index.
 */
export function retreatToAction(dir, duration, jump = false) {
  if (!dir || duration < 0.12) return 0;
  if (jump) return dir < 0 ? 5 : 6;
  if (dir < 0) return duration < 1.50 ? 1 : 2;
  return duration < 1.50 ? 3 : 4;
}
