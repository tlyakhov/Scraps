'use strict';

/**
 * AI Tactical Horizon Constants & Difficulty Calibration Profiles.
 *
 * `AI_PLANNER_CONFIG` defines the 3-turn discounted lookahead weights
 * (V = R_t1 - gamma_2 * Threat_t2 + gamma_3 * FollowUp_t3) and safety penalties.
 * `AI_DIFFICULTY_PROFILES` scales aim jitter, wind compensation, search depth,
 * and lookahead discounting across Easy, Medium, and Hard AI skill tiers.
 */

export const AI_PLANNER_CONFIG = Object.freeze({
  HORIZON_TURNS: 3,
  SELF_BLAST_PENALTY_BASE: 3600,
  ALLY_BLAST_PENALTY_BASE: 1800,
  UNSAFE_SHOT_THRESHOLD: 2200,
  RETREAT_SAFE_WALK_MAX_SEC: 2.0,
  MAX_TARGETS_TO_EVAL: 3,
  KILL_BONUS_VALUE: 115,
  DROWN_POTENTIAL_BONUS: 90,
  HIGH_GROUND_BONUS_PER_100PX: 18,
  WATER_DANGER_DIST_PX: 155,
  WATER_ESCAPE_BONUS: 95,
  BARRIER_THREAT_REDUCTION: 0.62,
  SHOVEL_CORRIDOR_BONUS: 52,
  GRAPPLE_VANTAGE_BONUS: 46,
  AMMO_CONSERVATION_WEIGHT: 5.5,
  MULTI_SHOT_SECOND_FACTOR: 0.85,
  CLUSTER_EFFECTIVE_HITS: 1.9,
  NAPALM_EFFECTIVE_HITS: 1.75,
  SPREAD_EFFECTIVE_HITS: 2.25,
  AIRSTRIKE_EFFECTIVE_HITS: 2.0,
});

export const AI_DIFFICULTY_PROFILES = {
  easy: {
    id: 'easy',
    label: 'Easy',
    angleJitter: 0.24,
    powerJitter: 0.25,
    dartJitter: 0.26,
    airstrikeFuzz: 125,
    windReadFactor: 0.35,
    uniqueWeaponBias: 0.35,
    refineSearch: false,
    targetNoise: 160,
    planNoise: 95,
    selfSafetyWeight: 0.5,
    allySafetyWeight: 0.3,
    wanderChance: 0.48,
    lookaheadGamma2: 0.1,
    lookaheadGamma3: 0.05,
    utilityScale: 0.35,
  },
  medium: {
    id: 'medium',
    label: 'Medium',
    angleJitter: 0.085,
    powerJitter: 0.095,
    dartJitter: 0.065,
    airstrikeFuzz: 48,
    windReadFactor: 0.9,
    uniqueWeaponBias: 0.62,
    refineSearch: true,
    targetNoise: 60,
    planNoise: 20,
    selfSafetyWeight: 1.0,
    allySafetyWeight: 0.85,
    wanderChance: 0.32,
    lookaheadGamma2: 0.52,
    lookaheadGamma3: 0.34,
    utilityScale: 0.88,
  },
  hard: {
    id: 'hard',
    label: 'Hard',
    angleJitter: 0.022,
    powerJitter: 0.024,
    dartJitter: 0.016,
    airstrikeFuzz: 14,
    windReadFactor: 1.0,
    uniqueWeaponBias: 0.82,
    refineSearch: true,
    deepRefine: true,
    targetNoise: 12,
    planNoise: 4,
    selfSafetyWeight: 1.25,
    allySafetyWeight: 1.0,
    wanderChance: 0.18,
    lookaheadGamma2: 0.72,
    lookaheadGamma3: 0.52,
    utilityScale: 1.08,
  },
};
