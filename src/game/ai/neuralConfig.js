'use strict';

/**
 * Neural AI Model Architecture Hyperparameters, Action Space Codec,
 * and 5-Tier Difficulty Profiles (Novice -> Easy -> Medium -> Hard -> Master).
 */

export const NEURAL_AI_SPEC = Object.freeze({
  VERSION: 1,
  MAGIC: 0x50524353, // 'SCRP' little-endian
  WEIGHTS_URL: 'assets/ai/scraps_policy_v1.bin',

  // Observation dimensions (shared verbatim between JS encoder and PyTorch model)
  GLOBAL_DIM: 40,
  LOCAL_C: 3,
  LOCAL_H: 16,
  LOCAL_W: 16,
  LOCAL_CELL_PX: 24,
  GLOBAL_MAP_C: 3,
  GLOBAL_MAP_H: 12,
  GLOBAL_MAP_W: 24,
  MAX_ENTITIES: 16,
  ENTITY_DIM: 24,

  // Transformer / backbone dimensions
  D_MODEL: 64,
  N_HEADS: 4,
  FFN_DIM: 128,
  N_LAYERS: 2,
  EMB_DIM: 16,
  COND_DIM: 96,

  // Action space sizes
  N_MOVE: 7,
  N_WEAPONS: 9,
  N_ANGLE_BINS: 36,
  N_POWER_BINS: 16,
  N_RETREAT: 5,
});

/**
 * 7 discrete pre-shot movement primitives:
 * [dir (-1/0/+1), durationSec, jump (boolean)]
 */
export const MOVE_ACTIONS = Object.freeze([
  { id: 'stay', dir: 0, duration: 0, jump: false },
  { id: 'walk_l_short', dir: -1, duration: 0.35, jump: false },
  { id: 'walk_l_long', dir: -1, duration: 0.85, jump: false },
  { id: 'walk_r_short', dir: 1, duration: 0.35, jump: false },
  { id: 'walk_r_long', dir: 1, duration: 0.85, jump: false },
  { id: 'jump_l', dir: -1, duration: 0.25, jump: true },
  { id: 'jump_r', dir: 1, duration: 0.25, jump: true },
]);

/**
 * 5 discrete post-shot retreat primitives:
 * [dir (-1/0/+1), durationSec]
 */
export const RETREAT_ACTIONS = Object.freeze([
  { id: 'stay', dir: 0, duration: 0 },
  { id: 'walk_l_short', dir: -1, duration: 0.7 },
  { id: 'walk_l_long', dir: -1, duration: 1.65 },
  { id: 'walk_r_short', dir: 1, duration: 0.7 },
  { id: 'walk_r_long', dir: 1, duration: 1.65 },
]);

export const AI_DIFFICULTY_ORDER = Object.freeze(['novice', 'easy', 'medium', 'hard', 'master']);

/**
 * 5 calibrated neural CPU difficulty tiers controlled purely via policy sampling
 * temperature, top-p nucleus cutoff, and subtle aim/power execution scatter.
 */
export const AI_DIFFICULTY_PROFILES = Object.freeze({
  novice: Object.freeze({
    id: 'novice',
    label: 'Novice',
    tier: 1,
    temperature: 2.15,
    weaponTemp: 2.1,
    angleTemp: 2.0,
    powerTemp: 2.0,
    topP: 0.98,
    angleScatter: 0.26,
    powerScatter: 0.24,
    airstrikeFuzz: 155,
    thinkTime: 0.88,
  }),
  easy: Object.freeze({
    id: 'easy',
    label: 'Easy',
    tier: 2,
    temperature: 1.38,
    weaponTemp: 1.35,
    angleTemp: 1.3,
    powerTemp: 1.3,
    topP: 0.92,
    angleScatter: 0.145,
    powerScatter: 0.14,
    airstrikeFuzz: 95,
    thinkTime: 0.78,
  }),
  medium: Object.freeze({
    id: 'medium',
    label: 'Medium',
    tier: 3,
    temperature: 0.78,
    weaponTemp: 0.82,
    angleTemp: 0.72,
    powerTemp: 0.72,
    topP: 0.84,
    angleScatter: 0.055,
    powerScatter: 0.055,
    airstrikeFuzz: 42,
    thinkTime: 0.68,
  }),
  hard: Object.freeze({
    id: 'hard',
    label: 'Hard',
    tier: 4,
    temperature: 0.34,
    weaponTemp: 0.42,
    angleTemp: 0.30,
    powerTemp: 0.30,
    topP: 0.68,
    angleScatter: 0.015,
    powerScatter: 0.015,
    airstrikeFuzz: 14,
    thinkTime: 0.58,
  }),
  master: Object.freeze({
    id: 'master',
    label: 'Master',
    tier: 5,
    temperature: 0.10,
    weaponTemp: 0.14,
    angleTemp: 0.08,
    powerTemp: 0.08,
    topP: 0.45,
    angleScatter: 0.0,
    powerScatter: 0.0,
    airstrikeFuzz: 0,
    thinkTime: 0.48,
  }),
});

export function wrapAngle(rad) {
  let a = rad;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

/**
 * Encodes a `(facing, localAngle)` pair into `{ bin: 0..35, res: [-0.5, 0.5] }`.
 */
export function aimToAngleBinRes(facing, localAngle) {
  const worldAngle = wrapAngle(facing >= 0 ? localAngle : Math.PI - localAngle);
  const binWidth = (Math.PI * 2) / NEURAL_AI_SPEC.N_ANGLE_BINS;
  const shifted = worldAngle + Math.PI; // [0, 2*PI]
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
 * Encodes a continuous charge power `[0.05, 1.0]` into `{ bin: 0..15, res: [-0.5, 0.5] }`.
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
 * Maps a continuous `(walkDir, walkDuration)` pair to the closest discrete MOVE_ACTIONS index.
 */
export function walkToMoveAction(walkDir, walkDuration, jump = false) {
  if (jump) return walkDir < 0 ? 5 : 6;
  if (!walkDir || walkDuration < 0.08) return 0;
  if (walkDir < 0) return walkDuration < 0.58 ? 1 : 2;
  return walkDuration < 0.58 ? 3 : 4;
}

/**
 * Maps a retreat `(dir, duration)` pair to the closest discrete RETREAT_ACTIONS index.
 */
export function retreatToAction(dir, duration) {
  if (!dir || duration < 0.1) return 0;
  if (dir < 0) return duration < 1.15 ? 1 : 2;
  return duration < 1.15 ? 3 : 4;
}
