'use strict';

export const WORLD_W = 2880;
export const WORLD_H = 1340;
export const WATER_Y = 1212;

export const GRAVITY = 520;
export const MAX_WIND = 185;

export const TURN_DURATION = 45; // seconds per turn
export const RETREAT_DURATION = 5.0; // seconds after firing

export const SCRAP_RADIUS = 15;
export const SCRAP_WALK_SPEED = 129;
export const SCRAP_MAX_STEP = 12;
export const SCRAP_JUMP_VX = 230;
export const SCRAP_JUMP_VY = -270;
export const SCRAP_BACKFLIP_VX = -96;
export const SCRAP_BACKFLIP_VY = -345;
export const SCRAP_MAX_HP = 100;

/**
 * Uniform roughly-square world collision hull shared by all 10 reshaped Scrap species
 * so every animal has identical, predictable tunnel clearance, footing, and wall collision.
 */
export const SCRAP_HULL_CONFIG = Object.freeze({
  HALF_W: 22,
  HEIGHT: 46,
  STANCE_HALF_W: 12,
  CENTER_Y_OFFSET: 23,
  SLICE_SPECS: Object.freeze([
    { yFromFeet: 7, halfW: 17 },
    { yFromFeet: 16, halfW: 21 },
    { yFromFeet: 25, halfW: 22 },
    { yFromFeet: 34, halfW: 21 },
    { yFromFeet: 42, halfW: 17 },
  ]),
});

/**
 * Quadruped sitting-to-aim posture & exact ground-alignment constants.
 * Shared across pixel silhouette measurement, live Phaser rig, and canvas preview.
 */
export const QUADRUPED_SIT_CONFIG = Object.freeze({
  TILT_RAD: -0.32,
  HIND_BACK_ROT_RAD: -0.04,
  HIND_FRONT_ROT_RAD: 0.06,
  TAIL_LIFT_ROT_RAD: 0.34,
  TAIL_WAG_DAMP_FACTOR: 0.5,
  HEAD_COUNTER_TILT_RAD: 0.26,
  HEAD_AIM_FOLLOW_SCALE: 0.24,
  FRONT_PAW_SUPPORT_OFFSET_RAD: 0.18,
  SHOOT_RECOIL_PAW_RAD: -0.14,
  BLEND_IN_RATE: 10,
  BLEND_OUT_RATE: 12,
  MIN_COS_SLOPE: 0.65,
  SIT_GROUND_CLEARANCE_PX: 0.6,
  TERRAIN_HIND_PROBE_X_OFFSETS: Object.freeze([-6, -10, -14]),
  TERRAIN_HIND_PROBE_UP_PX: 9,
  TERRAIN_HIND_PROBE_DOWN_PX: 8,
  TERRAIN_HIND_MAX_EXTRA_LIFT_PX: 7,
});

/**
 * Computes the exact container center Y for a grounded Scrap so its lowest active
 * silhouette point (standing `footY` or sitting `sitFootY` blended by `sitBlend`)
 * rests cleanly ON the local terrain slope without overlapping the landscape.
 */
export function computeGroundedRigCenterY({
  y,
  pivotY,
  footY,
  sitFootY = footY,
  effScaleY,
  groundAngle = 0,
  sitBlend = 0,
  terrainSitLift = 0,
}) {
  const sit = Math.max(0, Math.min(1, sitBlend));
  // Concave arc ease matches the circular arc of the rotating hind foot during 0 -> 1 sit blend
  const sitEase = Math.sin(sit * Math.PI * 0.5);
  const activeFootY = footY + (Math.max(footY, sitFootY) - footY) * sitEase;
  const cosSlope = Math.max(QUADRUPED_SIT_CONFIG.MIN_COS_SLOPE, Math.cos(groundAngle));
  const slopeAlignedOffset = ((activeFootY - pivotY) * effScaleY) / cosSlope;
  const sitClearance =
    (QUADRUPED_SIT_CONFIG.SIT_GROUND_CLEARANCE_PX / cosSlope + Math.max(0, terrainSitLift)) * sit;
  return y - slopeAlignedOffset - sitClearance;
}

/**
 * Canonical battle state-machine phases.
 */
export const BATTLE_PHASE = Object.freeze({
  TITLE: 'TITLE',
  TURN_INTRO: 'TURN_INTRO',
  PLAYING: 'PLAYING',
  FIRING: 'FIRING',
  RETREAT: 'RETREAT',
  SETTLING: 'SETTLING',
  GAME_OVER: 'GAME_OVER',
});

/**
 * Canonical sky-bird state-machine states.
 */
export const BIRD_STATE = Object.freeze({
  PERCHED: 'perched',
  TAKEOFF: 'takeoff',
  LANDING: 'landing',
  CIRCLE: 'circle',
  MOUNTAIN_WEAVE: 'mountain_weave',
  FLOCK: 'flock',
});

/**
 * Centralized Phaser render depth layers (back -> front).
 */
export const RENDER_DEPTH = Object.freeze({
  SKY_BOARD: 1,
  SKY_SUNSET: 1.3,
  SKY_NIGHT: 1.6,
  STARS: 2.2,
  CELESTIAL: 3,
  BIRDS_FAR: 4.2,
  MOUNTAIN_FAR: 5,
  CLOUD_STRING: 6,
  BIRDS_MID: 6.2,
  CLOUDS: 7,
  MOUNTAIN_MID: 8,
  WIND_LEAVES: 12,
  WATER_BACK: 15,
  BG_SCENERY: 17,
  BIRDS_NEAR: 17.3,
  TERRAIN_SHADOW: 19,
  TERRAIN_MAIN: 20,
  TERRAIN_GLASS: 21,
  SCRAP_RIG: 30,
  HELD_WEAPON: 33,
  FOREGROUND_LIGHTS: 34.5,
  WATER_MID: 36,
  SMOKE_PUFF: 37,
  PROJECTILE: 38,
  WATER_FRONT: 40,
  WATER_GLAZE: 42,
  SCRAP_TAG: 44,
  AIM_OVERLAY: 45,
  AIRSTRIKE_RETICLE: 47,
  WEAPON_FX: 48,
  CONFETTI: 49,
  EXPLOSION_STAR: 50,
  FLOATING_TEXT: 60,
});

/**
 * Camera pan, zoom, and follow tuning constants.
 */
export const CAMERA_CONFIG = Object.freeze({
  MIN_ZOOM_FLOOR: 0.42,
  MAX_ZOOM: 1.4,
  DEFAULT_ZOOM_MIN: 0.96,
  DEFAULT_ZOOM_MAX: 1.18,
  DEFAULT_ZOOM_REF_WIDTH: 1420,
  WHEEL_ZOOM_SENSITIVITY: 0.0006,
  DRAG_START_THRESHOLD_PX: 6,
  MANUAL_PAN_HOLD_SEC: 2.6,
  ZOOM_LERP_RATE: 8,
  FOLLOW_PROJECTILE_LERP: 7.5,
  FOLLOW_SCRAP_LERP: 4.2,
  TITLE_PAN_LERP: 2.5,
  TITLE_PAN_SPEED: 0.00018,
  TITLE_PAN_MAX_AMPLITUDE: 520,
  TITLE_PAN_WIDTH_FRAC: 0.18,
  TITLE_CENTER_Y_FRAC: 0.55,
  FLYING_SCRAP_Y_OFFSET: -30,
  ACTIVE_SCRAP_Y_OFFSET: -45,
});

/**
 * Turn flow, timing, and input control constants.
 */
export const TURN_CONFIG = Object.freeze({
  MAX_FRAME_DT_SEC: 0.04,
  MAX_CLOCK_DT_SEC: 0.25,
  INTRO_DURATION_SEC: 1.15,
  TEST_CASE_INTRO_SEC: 0.55,
  SETTLE_AFTER_SKIP_SEC: 0.55,
  SETTLE_AFTER_TIMEOUT_SEC: 0.6,
  SETTLE_AFTER_RETREAT_SEC: 0.7,
  SETTLE_AFTER_DEATH_SEC: 0.8,
  SETTLE_AFTER_SHOT_SEC: 0.85,
  SETTLE_AFTER_DAMAGE_SEC: 1.45,
  SETTLE_MIN_REMAINING_SEC: 0.35,
  WEAPON_HIDE_DELAY_MS: 260,
  URGENT_TICK_START_SEC: 5,
  HUD_SYNC_INTERVAL_SEC: 0.1,
  AIM_RATE_RAD_PER_SEC: 1.65,
  CHARGE_START_RATIO: 0.0,
  CHARGE_RATE_PER_SEC: 0.46,
  CHARGE_POWER_EXPONENT: 1.5,
  SUDDEN_DEATH_RISE_STEP_PX: 26,
  SUDDEN_DEATH_MIN_WATER_Y_FRAC: 0.28,
  WATER_RISE_LERP_RATE: 2.5,
  MATCH_DAY_SEC_PER_TURN: 44.0,
  EDITOR_DAY_PHASE_LERP_RATE: 6.0,
  TITLE_DAY_DRIFT_RATE: 0.009,
  VICTORY_VOICE_BASE_DELAY_SEC: 0.32,
  VICTORY_VOICE_STAGGER_SEC: 0.22,
  TURN_START_VOICE_DELAY_SEC: 0.17,
});

/**
 * Pure, frame-rate-independent Day/Night phase stepper.
 * Advances at a single constant, predictable angular velocity across the entire match
 * (calibrated to `cycleTurns * MATCH_DAY_SEC_PER_TURN`) so time of day NEVER jumps,
 * stalls, or lurches when turns start, fire, retreat, or end.
 */
export function stepDayNightPhase({
  dayPhase = 0.18,
  targetDayPhase = 0.18,
  rawDt = 0,
  isEditorMode = false,
  editorTargetPhase = 0.18,
  matchRunning = false,
  cycleTurns = 4,
}) {
  const dt = Math.max(0, rawDt);
  if (isEditorMode) {
    const blend = 1 - Math.exp(-TURN_CONFIG.EDITOR_DAY_PHASE_LERP_RATE * dt);
    const nextPhase = dayPhase + (editorTargetPhase - dayPhase) * blend;
    return { dayPhase: nextPhase, targetDayPhase: editorTargetPhase };
  }

  if (matchRunning) {
    if (cycleTurns <= 0) {
      return { dayPhase, targetDayPhase: dayPhase };
    }
    const rate = 1 / (cycleTurns * TURN_CONFIG.MATCH_DAY_SEC_PER_TURN);
    const nextPhase = dayPhase + dt * rate;
    return { dayPhase: nextPhase, targetDayPhase: nextPhase };
  }

  // Title Screen: strictly constant wall-clock drift!
  const nextPhase = dayPhase + dt * TURN_CONFIG.TITLE_DAY_DRIFT_RATE;
  return { dayPhase: nextPhase, targetDayPhase: nextPhase };
}

/**
 * Explosion, collision bonk, and combat tuning constants.
 */
export const COMBAT_CONFIG = Object.freeze({
  BLAST_SCRAP_RADIUS_PAD_PX: 28,
  BLAST_DEBRIS_RADIUS_PAD_PX: 65,
  BLAST_FALLOFF_EXPONENT: 1.25,
  BLAST_MIN_UPWARD_BASE: 185,
  BLAST_MIN_UPWARD_BIAS_FRAC: 0.45,
  BLAST_SHAKE_BASE_MS: 140,
  BLAST_SHAKE_RADIUS_MS: 2.2,
  BLAST_SHAKE_MAX_MS: 340,
  BLAST_SHAKE_BASE_INTENSITY: 0.003,
  BLAST_SHAKE_RADIUS_INTENSITY: 0.00014,
  BLAST_SHAKE_MAX_INTENSITY: 0.014,
  BONK_SPEED_THRESHOLD: 185,
  BONK_SPEED_BASE: 150,
  BONK_DAMAGE_SCALE: 0.04,
  BONK_DAMAGE_MIN: 4,
  BONK_DAMAGE_MAX: 14,
  FALL_BOUNCE_THRESHOLD_PX: 175,
  FALL_BOUNCE_OFFSET_PX: 160,
  FALL_BOUNCE_SCALE: 0.11,
  FALL_BOUNCE_MAX_DMG: 28,
  FALL_LAND_THRESHOLD_PX: 185,
  FALL_LAND_OFFSET_PX: 170,
  FALL_LAND_SCALE: 0.12,
  FALL_LAND_MAX_DMG: 30,
  AIM_MIN_ANGLE_RAD: -Math.PI * 0.46,
  AIM_MAX_ANGLE_RAD: Math.PI * 0.42,
  HURT_DURATION_SEC: 2.0,
  HIT_FLASH_DURATION_SEC: 0.085,
  KNOCK_VOICE_IMPULSE_THRESHOLD: 165,
  TUMBLE_VOICE_COOLDOWN_SEC: 1.4,
  SETTLED_VEL_EPS: 4,
  SETTLED_SLIDE_EPS: 10,
  BOOMERANG_RETURN_ACCEL: 390,
  BOOMERANG_MIN_ACCEL_SCALE: 0.2,
  BOOMERANG_ACCEL_EXPONENT: 0.75,
});

/**
 * Maps a normalized charge ratio [0, 1] to a charged weapon's launch speed.
 * Uses a gentle concave power curve so a quick Spacebar tap (minimum charge)
 * drops/explodes right next to the firing Scrap while full charge (1.0)
 * preserves full end-to-end map range (`weapon.maxSpeed`).
 */
export function computeChargedWeaponSpeed(weapon, powerRatio) {
  const minSpeed = weapon?.minSpeed ?? 0;
  const maxSpeed = weapon?.maxSpeed ?? minSpeed;
  const clamped = Math.max(0, Math.min(1, Number.isFinite(powerRatio) ? powerRatio : 0));
  const curved = Math.pow(clamped, TURN_CONFIG.CHARGE_POWER_EXPONENT);
  return minSpeed + (maxSpeed - minSpeed) * curved;
}

/**
 * Computes boomerang horizontal return acceleration scaled gently by launch power
 * so minimum-charge taps drop right beside the firing Scrap instead of slinging far away.
 */
export function computeBoomerangAccel(worldAngle, facing, powerRatio) {
  const clamped = Math.max(0, Math.min(1, Number.isFinite(powerRatio) ? powerRatio : 0));
  const minScale = COMBAT_CONFIG.BOOMERANG_MIN_ACCEL_SCALE;
  const scale = minScale + (1 - minScale) * Math.pow(clamped, COMBAT_CONFIG.BOOMERANG_ACCEL_EXPONENT);
  return -Math.sign(Math.cos(worldAngle) || facing) * COMBAT_CONFIG.BOOMERANG_RETURN_ACCEL * scale;
}

/**
 * Live Scrap physics ragdoll trigger, settling, and recovery tuning constants.
 */
export const RAGDOLL_CONFIG = Object.freeze({
  FALL_DIST_TRIGGER_PX: 64,
  FALL_IMPACT_VY_TRIGGER: 395,
  WALL_FALL_DIST_PX: 36,
  WALL_IMPACT_SPEED_TRIGGER: 245,
  WALL_FALL_MIN_VY: 95,
  SCRAP_FALL_DIST_PX: 48,
  MIN_RAGDOLL_SEC: 0.24,
  SETTLE_HOLD_SEC: 0.21,
  MAX_RAGDOLL_SEC: 2.75,
  SETTLE_SPEED_EPS: 26,
  SETTLE_OMEGA_EPS: 1.45,
  IMPACT_SFX_SPEED: 105,
  IMPACT_SFX_COOLDOWN_SEC: 0.22,
  SECONDARY_FALL_THRESHOLD_PX: 165,
  FALL_DMG_COOLDOWN_SEC: 0.45,
  DOMINO_SPEED_TRIGGER: 135,
  STRAIGHT_FALL_FLOP_VX: 48,
  STRAIGHT_FALL_FLOP_OMEGA: 4.2,
  RECOVERY_DURATION_SEC: 0.44,
  RECOVERY_HOP_ARC_PX: 9.5,
  RECOVERY_FACE_IDLE_FRAC: 0.52,
  RECOVERY_PART_TIMING: Object.freeze({
    leg: Object.freeze({ start: 0.0, end: 0.72, hopScale: 0.25 }),
    body: Object.freeze({ start: 0.08, end: 0.90, hopScale: 1.0 }),
    arm: Object.freeze({ start: 0.14, end: 0.94, hopScale: 0.85 }),
    head: Object.freeze({ start: 0.20, end: 1.0, hopScale: 0.95 }),
    tail: Object.freeze({ start: 0.18, end: 1.0, hopScale: 0.65 }),
  }),
});

/**
 * Resolves the staggered timing profile for a ragdoll part during the get-up animation:
 * legs tuck & plant first, torso pops upright next, and arms/head/tail follow through.
 */
export function getRagdollRecoveryPartTiming(partName) {
  switch (partName) {
    case 'legBack':
    case 'legFront':
    case 'bBackLeg':
    case 'bFrontLeg':
    case 'fBackLeg':
    case 'fFrontLeg':
      return RAGDOLL_CONFIG.RECOVERY_PART_TIMING.leg;
    case 'armBack':
    case 'armFront':
    case 'forearmBack':
    case 'forearmFront':
      return RAGDOLL_CONFIG.RECOVERY_PART_TIMING.arm;
    case 'head':
      return RAGDOLL_CONFIG.RECOVERY_PART_TIMING.head;
    case 'tail':
      return RAGDOLL_CONFIG.RECOVERY_PART_TIMING.tail;
    default:
      return RAGDOLL_CONFIG.RECOVERY_PART_TIMING.body;
  }
}

/**
 * Computes the interpolated world-space `{ x, y, angle }` for a single ragdoll part
 * transitioning smoothly from its slumped ragdoll pose (`fromPose`) into its exact
 * upright standing idle pose (`toPose`), using shortest-arc rotation, staggered part
 * timing, a gentle upward stand-up hop arc, and a subtle paper-craft easeOutBack settle.
 */
export function computeRagdollRecoveryPartPose(fromPose, toPose, partName, globalProgress) {
  const p = Math.max(0, Math.min(1, globalProgress || 0));
  if (p <= 0) {
    return { x: fromPose.x, y: fromPose.y, angle: fromPose.angle };
  }
  if (p >= 1) {
    return { x: toPose.x, y: toPose.y, angle: toPose.angle };
  }

  const timing = getRagdollRecoveryPartTiming(partName);
  const span = Math.max(0.01, timing.end - timing.start);
  const u = Math.max(0, Math.min(1, (p - timing.start) / span));

  // Smooth cubic ease-out for position + gentle parabolic stand-up hop arc
  const inv = 1 - u;
  const posEase = 1 - inv * inv * inv;
  const hopLift = Math.sin(u * Math.PI) * RAGDOLL_CONFIG.RECOVERY_HOP_ARC_PX * timing.hopScale;

  // Shortest signed angular path with subtle paper-craft spring overshoot on stand-up
  const rawDelta = toPose.angle - fromPose.angle;
  const shortDelta = Math.atan2(Math.sin(rawDelta), Math.cos(rawDelta));
  const backS = 0.85;
  const u1 = u - 1;
  const rotEase = 1 + (backS + 1) * (u1 * u1 * u1) + backS * (u1 * u1);

  return {
    x: fromPose.x + (toPose.x - fromPose.x) * posEase,
    y: fromPose.y + (toPose.y - fromPose.y) * posEase - hopLift,
    angle: fromPose.angle + shortDelta * rotEase,
  };
}

/**
 * Canonical causes of damage for turn-end reporting and combat feedback.
 */
export const DAMAGE_CAUSE = Object.freeze({
  FALL: 'fall',
  COLLISION: 'collision',
  MINE: 'mine',
  BLAST: 'blast',
  WATER: 'water',
  OTHER: 'other',
});

/**
 * Visual animation & particle tuning constants.
 */
export const FX_CONFIG = Object.freeze({
  WIND_LEAF_BASE_COUNT: 28,
  WIND_LEAF_MIN_COUNT: 18,
  CONFETTI_GRAVITY: 300,
  CONFETTI_DRAG: 0.96,
  CONFETTI_BASE_LIFE_SEC: 0.75,
  CONFETTI_EXTRA_LIFE_SEC: 0.65,
  KNOCK_TRAIL_INTERVAL_SEC: 0.065,
  SLIDE_PUFF_INTERVAL_SEC: 0.16,
  WALK_BIPED_BOUNCE_PX: 3.2,
  WALK_QUAD_BOUNCE_PX: 4.2,
  KNOCK_SPIN_RATE: 9.0,
  TUMBLE_SPIN_RATE: 8.2,
  BACKFLIP_SPIN_RATE: 11.5,
  SLIDE_LEAN_ANGLE: 0.14,
  SLIDE_CROUCH_OFFSET_PX: 1.5,
  HELD_WEAPON_BASE_SCALE: 0.58,
  TAG_WIDTH_MIN_PX: 66,
  TAG_HEIGHT_PX: 38,
  TAG_PADDING_X_PX: 22,
  TAG_ACTIVE_ALPHA: 0.92,
  TAG_IDLE_ALPHA: 0.78,
});

/**
 * Shared utility weapon tuning constants (shovel, parabolic grapple, wooden barrier).
 */
export const UTILITY_CONFIG = Object.freeze({
  SHOVEL_DIG_RADIUS_PX: 24,
  SHOVEL_DIG_MIN_STEPS: 2,
  SHOVEL_DIG_STEPS: 3,
  SHOVEL_DIG_MAX_STEPS: 11,
  SHOVEL_DIG_START_DIST_PX: 16,
  SHOVEL_DIG_STEP_DIST_PX: 18,
  SHOVEL_STEP_FORWARD_PX: 14,
  SHOVEL_STEP_FORWARD_MIN_PX: 10,
  SHOVEL_STEP_FORWARD_MAX_PX: 32,
  SHOVEL_MIN_CARVE_Y_PX: 32,
  SHOVEL_NUDGE_RADIUS_PX: 34,
  SHOVEL_NUDGE_IMPULSE_X: 110,
  SHOVEL_NUDGE_IMPULSE_Y: -120,
  GRAPPLE_MIN_SPEED: 220,
  GRAPPLE_MAX_SPEED: 1080,
  GRAPPLE_MAX_ROPE_PX: 960,
  GRAPPLE_REEL_SPEED: 380,
  GRAPPLE_MIN_REST_LEN_PX: 18,
  GRAPPLE_SPRING_STIFFNESS: 14.5,
  GRAPPLE_SPRING_DAMPING: 2.6,
  GRAPPLE_WINCH_ACCEL: 420,
  GRAPPLE_GRAVITY_SCALE: 0.68,
  GRAPPLE_MAX_PULL_SPEED: 780,
  GRAPPLE_BOUNCE_RESTITUTION: 0.86,
  GRAPPLE_MIN_CORNER_BOUNCE: 165,
  GRAPPLE_PROBE_RADIUS_PX: 14,
  GRAPPLE_ARRIVE_DIST_PX: 32,
  GRAPPLE_MAX_REEL_SEC: 4.2,
  GRAPPLE_MAX_FLIGHT_SEC: 4.5,
  GRAPPLE_MANTLE_VX: 96,
  GRAPPLE_MANTLE_VY: -195,
  GRAPPLE_STEP_CLEARANCE_Y: 16,
  BARRIER_BUILD_RANGE_PX: 280,
  BARRIER_LENGTH_PX: 112,
  BARRIER_THICKNESS_PX: 20,
  BARRIER_SCRAP_CLEARANCE_PX: 18,
  BARRIER_EDGE_MARGIN_PX: 36,
});

/**
 * Computes the number of tunnel scoops carved by the chargeable Paper Shovel
 * from normalized `powerRatio` in [0, 1].
 */
export function computeShovelDigSteps(weapon, powerRatio = 0.5) {
  const minSteps = Math.max(1, Math.round(weapon?.digMinSteps ?? UTILITY_CONFIG.SHOVEL_DIG_MIN_STEPS));
  const maxSteps = Math.max(minSteps, Math.round(weapon?.digMaxSteps ?? UTILITY_CONFIG.SHOVEL_DIG_MAX_STEPS));
  const p = Number.isFinite(powerRatio) ? Math.max(0, Math.min(1, powerRatio)) : 0;
  return Math.round(minSteps + p * (maxSteps - minSteps));
}

export const TEAM_SLOT_IDS = ['teamA', 'teamB', 'teamC', 'teamD'];

export const TEAMS = {
  teamA: {
    id: 'teamA',
    slotLabel: 'Team 1',
    colorLabel: 'Coral',
    name: 'Team Origami',
    color: '#D65A47',
    colorDark: '#9E3829',
    colorLight: '#F3B6AA',
    paperBg: '#FCEBE6',
    accentHex: 0xd65a47,
  },
  teamB: {
    id: 'teamB',
    slotLabel: 'Team 2',
    colorLabel: 'Teal',
    name: 'Team Collage',
    color: '#2E6F8E',
    colorDark: '#1C4B62',
    colorLight: '#A8D0E2',
    paperBg: '#E6F2F7',
    accentHex: 0x2e6f8e,
  },
  teamC: {
    id: 'teamC',
    slotLabel: 'Team 3',
    colorLabel: 'Emerald',
    name: 'Canopy Crew',
    color: '#4B8F52',
    colorDark: '#2B6231',
    colorLight: '#A8D8AE',
    paperBg: '#E6F4E8',
    accentHex: 0x4b8f52,
  },
  teamD: {
    id: 'teamD',
    slotLabel: 'Team 4',
    colorLabel: 'Plum',
    name: 'Confetti Cadets',
    color: '#84529E',
    colorDark: '#552E6B',
    colorLight: '#CFB0E0',
    paperBg: '#F1E8F7',
    accentHex: 0x84529e,
  },
};

export const SHARED_WEAPONS = [
  {
    id: 'rocket',
    name: 'Paper Rocket',
    shortName: 'Rocket',
    kind: 'projectile',
    ammo: Infinity,
    shared: true,
    windFactor: 1.0,
    gravityFactor: 1.0,
    minSpeed: 18,
    maxSpeed: 1320,
    damage: 45,
    blastRadius: 76,
    craterRadius: 56,
    knockback: 470,
    upwardBoost: 245,
    bounces: false,
    desc: 'Classic wind-driven rocket. Hold Space to charge power and blast foes airborne.',
  },
  {
    id: 'grenade',
    name: 'Origami Grenade',
    shortName: 'Grenade',
    kind: 'projectile',
    ammo: Infinity,
    shared: true,
    windFactor: 0.0,
    gravityFactor: 1.0,
    minSpeed: 12,
    maxSpeed: 1270,
    damage: 50,
    blastRadius: 82,
    craterRadius: 62,
    knockback: 510,
    upwardBoost: 265,
    bounces: true,
    restitution: 0.56,
    fuse: 3.6,
    desc: 'Ignores wind, bounces off paper hills, explodes after 3s fuse.',
  },
  {
    id: 'slingshot',
    name: 'Paper Slingshot',
    shortName: 'Slingshot x2',
    kind: 'dart',
    ammo: Infinity,
    shared: true,
    shotsPerTurn: 2,
    instantFire: true,
    windFactor: 0.0,
    gravityFactor: 0.0,
    minSpeed: 1380,
    maxSpeed: 1380,
    damage: 24,
    blastRadius: 38,
    craterRadius: 24,
    knockback: 265,
    upwardBoost: 155,
    bounces: false,
    desc: 'Wind-proof straight-line slingshot with infinite range. Fires 2 crisp shots per turn!',
  },
];

export const UTILITY_WEAPONS = [
  {
    id: 'shovel',
    name: 'Paper Shovel',
    shortName: 'Shovel',
    kind: 'shovel',
    utility: true,
    shared: true,
    ammo: 3,
    keepTurn: false,
    digRadius: UTILITY_CONFIG.SHOVEL_DIG_RADIUS_PX,
    digMinSteps: UTILITY_CONFIG.SHOVEL_DIG_MIN_STEPS,
    digSteps: UTILITY_CONFIG.SHOVEL_DIG_STEPS,
    digMaxSteps: UTILITY_CONFIG.SHOVEL_DIG_MAX_STEPS,
    digStepDist: UTILITY_CONFIG.SHOVEL_DIG_STEP_DIST_PX,
    desc: 'Chargeable tunnel digger! Aim ↑/↓, hold Space for a longer tunnel, and release (ends turn).',
  },
  {
    id: 'grappling_hook',
    name: 'Grappling Hook',
    shortName: 'Grapple',
    kind: 'grapple',
    utility: true,
    shared: true,
    ammo: 3,
    keepTurn: false,
    windFactor: 0.0,
    gravityFactor: 1.0,
    minSpeed: UTILITY_CONFIG.GRAPPLE_MIN_SPEED,
    maxSpeed: UTILITY_CONFIG.GRAPPLE_MAX_SPEED,
    maxRopeLength: UTILITY_CONFIG.GRAPPLE_MAX_ROPE_PX,
    reelSpeed: UTILITY_CONFIG.GRAPPLE_REEL_SPEED,
    desc: 'Long-range spring grapple! Hold Space to launch onto cliffs & overhangs; bounces around corners (ends turn).',
  },
  {
    id: 'wood_barrier',
    name: 'Wooden Barrier',
    shortName: 'Barrier',
    kind: 'barrier',
    utility: true,
    shared: true,
    ammo: 2,
    targetMap: true,
    keepTurn: false,
    buildRange: UTILITY_CONFIG.BARRIER_BUILD_RANGE_PX,
    barrierLength: UTILITY_CONFIG.BARRIER_LENGTH_PX,
    barrierThickness: UTILITY_CONFIG.BARRIER_THICKNESS_PX,
    desc: 'Build a destructible wooden plank barrier for cover! Aim ↑/↓ to rotate, click or Space to place (ends turn).',
  },
];

export const SPECIES_CONFIG = {
  // Capybara: Buff Yuzu Cluster & Hot Spring reliability; tone down Melon Mortar from OP 60/74 -> 53/63
  capybara: {
    id: 'capybara',
    label: 'Capybara',
    tagline: 'Citrus Demolitionist',
    defaultName: 'Biscuit',
    uniqueWeapons: [
      {
        id: 'yuzu_cluster',
        name: 'Yuzu Cluster',
        shortName: 'Yuzu Bomb',
        kind: 'cluster',
        ammo: 3,
        shared: false,
        windFactor: 0.0,
        gravityFactor: 1.0,
        minSpeed: 12,
        maxSpeed: 1265,
        damage: 32,
        blastRadius: 46,
        craterRadius: 34,
        knockback: 380,
        upwardBoost: 220,
        bounces: true,
        restitution: 0.42,
        fuse: 2.9,
        clusterCount: 5,
        desc: 'Bouncy citrus bomb that splits into 5 juicy explosive wedges.',
      },
      {
        id: 'hot_spring',
        name: 'Hot Spring Geyser',
        shortName: 'Geyser',
        kind: 'geyser',
        ammo: 3,
        shared: false,
        windFactor: 0.22,
        gravityFactor: 1.02,
        minSpeed: 16,
        maxSpeed: 1290,
        damage: 48,
        blastRadius: 76,
        craterRadius: 46,
        knockback: 620,
        upwardBoost: 420,
        bounces: false,
        desc: 'Bath-bomb capsule that erupts upward, launching foes sky-high!',
      },
      {
        id: 'melon_mortar',
        name: 'Chill Melon Mortar',
        shortName: 'Melon',
        kind: 'projectile',
        ammo: 2,
        shared: false,
        windFactor: 0.3,
        gravityFactor: 1.22,
        minSpeed: 18,
        maxSpeed: 1410,
        damage: 53,
        blastRadius: 63,
        craterRadius: 62,
        knockback: 540,
        upwardBoost: 295,
        bounces: false,
        desc: 'Heavy watermelon shell that carves a massive seismic paper crater.',
      },
    ],
  },
  // Giraffe: Make Acacia Sniper Dart clearly outshine infinite Slingshot; boost Canopy Airstrike
  giraffe: {
    id: 'giraffe',
    label: 'Giraffe',
    tagline: 'Skyline Spotter',
    defaultName: 'Noodle',
    uniqueWeapons: [
      {
        id: 'acacia_dart',
        name: 'Acacia Sniper Dart',
        shortName: 'Sniper x2',
        kind: 'dart',
        ammo: 3,
        shared: false,
        shotsPerTurn: 2,
        instantFire: true,
        windFactor: 0.0,
        gravityFactor: 0.04,
        minSpeed: 1480,
        maxSpeed: 1480,
        damage: 32,
        blastRadius: 34,
        craterRadius: 22,
        knockback: 410,
        upwardBoost: 210,
        bounces: false,
        desc: 'Precision high-speed blowdart. Fires 2 crisp shots in one turn!',
      },
      {
        id: 'canopy_airstrike',
        name: 'Canopy Airstrike',
        shortName: 'Airstrike',
        kind: 'airstrike',
        ammo: 1,
        shared: false,
        targetMap: true,
        damage: 35,
        blastRadius: 46,
        craterRadius: 36,
        knockback: 430,
        upwardBoost: 235,
        bombCount: 5,
        desc: 'Click the map to call paper planes dropping 5 acorn bombs.',
      },
      {
        id: 'neck_whip',
        name: 'Neck Whip Slam',
        shortName: 'Neck Whip',
        kind: 'melee',
        ammo: 3,
        shared: false,
        instantFire: true,
        range: 68,
        damage: 42,
        knockback: 760,
        upwardBoost: 340,
        desc: 'Close-range giraffe swing that sends enemies flying into the sea!',
      },
    ],
  },
  // Dog: Major buff to Boomerang Bone, Zoomie Pup (3 ammo), and Squeaky Mine so Dog matches heavy hitters!
  dog: {
    id: 'dog',
    label: 'Dog',
    tagline: 'Loyal Sapper',
    defaultName: 'Waffles',
    uniqueWeapons: [
      {
        id: 'boomerang_bone',
        name: 'Boomerang Bone',
        shortName: 'Boomerang',
        kind: 'boomerang',
        ammo: 4,
        shared: false,
        windFactor: 0.08,
        gravityFactor: 0.72,
        minSpeed: 18,
        maxSpeed: 1180,
        damage: 58,
        blastRadius: 66,
        craterRadius: 48,
        knockback: 530,
        upwardBoost: 275,
        bounces: false,
        desc: 'Spinning paper bone that curves back around hills and overhangs.',
      },
      {
        id: 'zoomie_pup',
        name: 'Zoomie Dash-Bomb',
        shortName: 'Zoomie',
        kind: 'walker',
        ammo: 3,
        shared: false,
        instantFire: true,
        fuse: 4.8,
        damage: 66,
        blastRadius: 74,
        craterRadius: 64,
        knockback: 590,
        upwardBoost: 320,
        desc: 'Wind-up tennis ball hops across terrain! Press Space again to detonate.',
      },
      {
        id: 'squeaky_mine',
        name: 'Dig & Drop Mine',
        shortName: 'Mine',
        kind: 'mine',
        ammo: 3,
        shared: false,
        instantFire: true,
        damage: 56,
        blastRadius: 64,
        craterRadius: 50,
        knockback: 560,
        upwardBoost: 310,
        desc: 'Drops a squeaky paper mine that arms and triggers on nearby scraps.',
      },
    ],
  },
  // Cat: Tighter Yarn Bomb fuse/bounce & punchier Catnip Napalm so Cat isn't overly reliant on Claw Fan
  cat: {
    id: 'cat',
    label: 'Cat',
    tagline: 'Agile Trickster',
    defaultName: 'Mochi',
    uniqueWeapons: [
      {
        id: 'yarn_bomb',
        name: 'Bouncy Yarn Bomb',
        shortName: 'Yarn Bomb',
        kind: 'projectile',
        ammo: 3,
        shared: false,
        windFactor: 0.0,
        gravityFactor: 0.94,
        minSpeed: 10,
        maxSpeed: 1240,
        damage: 56,
        blastRadius: 66,
        craterRadius: 52,
        knockback: 515,
        upwardBoost: 265,
        bounces: true,
        restitution: 0.64,
        fuse: 2.9,
        desc: 'Super-bouncy yarn ball that ricochets deep into trenches before popping.',
      },
      {
        id: 'triple_claw',
        name: 'Triple Claw Fan',
        shortName: 'Claw Fan',
        kind: 'spread',
        ammo: 4,
        shared: false,
        instantFire: true,
        windFactor: 0.12,
        gravityFactor: 0.48,
        minSpeed: 900,
        maxSpeed: 900,
        damage: 25,
        blastRadius: 34,
        craterRadius: 23,
        knockback: 340,
        upwardBoost: 190,
        pelletCount: 3,
        desc: 'Fires a 3-way fan of razor paper claws to shred cover and rivals.',
      },
      {
        id: 'catnip_napalm',
        name: 'Catnip Ember Jar',
        shortName: 'Ember Jar',
        kind: 'napalm',
        ammo: 3,
        shared: false,
        windFactor: 0.25,
        gravityFactor: 1.0,
        minSpeed: 16,
        maxSpeed: 1270,
        damage: 22,
        blastRadius: 38,
        craterRadius: 20,
        knockback: 255,
        upwardBoost: 155,
        emberCount: 11,
        bounces: false,
        desc: 'Shatters into 11 glowing paper embers that scorch terrain and scraps.',
      },
    ],
  },
  // Kangaroo: Slightly refine Pouch Poppers & Boomerang for balanced 50% parity
  kangaroo: {
    id: 'kangaroo',
    label: 'Kangaroo',
    tagline: 'Outback Hopper',
    defaultName: 'Joey',
    uniqueWeapons: [
      {
        id: 'pouch_cluster',
        name: 'Pouch Poppers',
        shortName: 'Pouch Pop',
        kind: 'cluster',
        ammo: 3,
        shared: false,
        windFactor: 0.0,
        gravityFactor: 1.05,
        minSpeed: 12,
        maxSpeed: 1295,
        damage: 34,
        blastRadius: 48,
        craterRadius: 36,
        knockback: 400,
        upwardBoost: 230,
        bounces: true,
        restitution: 0.42,
        fuse: 2.8,
        clusterCount: 5,
        desc: 'Bouncy folded-paper parcel tossed from the pouch that bursts into 5 flying poppers.',
      },
      {
        id: 'outback_boomerang',
        name: 'Outback Boomerang',
        shortName: 'Boomerang',
        kind: 'boomerang',
        ammo: 3,
        shared: false,
        windFactor: 0.12,
        gravityFactor: 0.68,
        minSpeed: 18,
        maxSpeed: 1150,
        damage: 51,
        blastRadius: 58,
        craterRadius: 45,
        knockback: 490,
        upwardBoost: 255,
        bounces: false,
        desc: 'Carved paper-wood boomerang with painted bands that swoops around peaks and overhangs.',
      },
      {
        id: 'roo_uppercut',
        name: 'Boxing Uppercut',
        shortName: 'Uppercut',
        kind: 'melee',
        ammo: 3,
        shared: false,
        instantFire: true,
        range: 68,
        damage: 44,
        knockback: 760,
        upwardBoost: 350,
        desc: 'Spring-loaded red paper boxing glove uppercut that launches nearby foes toward the sea!',
      },
    ],
  },
  // Sloth: Was 66.7% OP! Tone down Canopy Nap Mortar (62/76 -> 49/58, wind 0.35), Moss Boulder (56 -> 48), Moss Mine (48 -> 44)
  sloth: {
    id: 'sloth',
    label: 'Sloth',
    tagline: 'Cozy Heavyweight',
    defaultName: 'Dozy',
    uniqueWeapons: [
      {
        id: 'moss_boulder',
        name: 'Moss Boulder Roll',
        shortName: 'Moss Ball',
        kind: 'projectile',
        ammo: 3,
        shared: false,
        windFactor: 0.0,
        gravityFactor: 1.15,
        minSpeed: 12,
        maxSpeed: 1350,
        damage: 48,
        blastRadius: 56,
        craterRadius: 52,
        knockback: 500,
        upwardBoost: 260,
        bounces: true,
        restitution: 0.62,
        fuse: 3.1,
        desc: 'Heavy mossy rock that tumbles down valleys before a huge blast.',
      },
      {
        id: 'canopy_mortar',
        name: 'Canopy Nap Mortar',
        shortName: 'Nap Shell',
        kind: 'projectile',
        ammo: 2,
        shared: false,
        windFactor: 0.35,
        gravityFactor: 1.24,
        minSpeed: 18,
        maxSpeed: 1420,
        damage: 49,
        blastRadius: 58,
        craterRadius: 62,
        knockback: 520,
        upwardBoost: 280,
        bounces: false,
        desc: 'Slow, massive artillery shell that carves an enormous paper crater.',
      },
      {
        id: 'moss_mine',
        name: 'Camo Moss Mine',
        shortName: 'Moss Mine',
        kind: 'mine',
        ammo: 2,
        shared: false,
        instantFire: true,
        damage: 44,
        blastRadius: 52,
        craterRadius: 46,
        knockback: 500,
        upwardBoost: 280,
        desc: 'Places a sleepy proximity mine that wakes up with a bang!',
      },
    ],
  },
  // Zebra: Already ~51.4% — keep crisp & fun
  zebra: {
    id: 'zebra',
    label: 'Zebra',
    tagline: 'Savanna Dasher',
    defaultName: 'Zigzag',
    uniqueWeapons: [
      {
        id: 'stampede_runner',
        name: 'Stampede Runner',
        shortName: 'Stampede',
        kind: 'walker',
        ammo: 2,
        shared: false,
        instantFire: true,
        fuse: 4.8,
        damage: 52,
        blastRadius: 60,
        craterRadius: 56,
        knockback: 500,
        upwardBoost: 270,
        desc: 'Wind-up runner bounds across hills! Press Space again to detonate.',
      },
      {
        id: 'savanna_airstrike',
        name: 'Savanna Air Drop',
        shortName: 'Air Drop',
        kind: 'airstrike',
        ammo: 1,
        shared: false,
        targetMap: true,
        damage: 30,
        blastRadius: 42,
        craterRadius: 34,
        knockback: 400,
        upwardBoost: 220,
        bombCount: 5,
        desc: 'Click the map to call paper planes dropping 5 savanna bombs.',
      },
      {
        id: 'hoof_kick',
        name: 'Hoof Kick Launch',
        shortName: 'Hoof Kick',
        kind: 'melee',
        ammo: 3,
        shared: false,
        instantFire: true,
        range: 64,
        damage: 34,
        knockback: 700,
        upwardBoost: 320,
        desc: 'Explosive close-range kick that sends opponents soaring overboard!',
      },
    ],
  },
  // Armadillo: Tone down Burrow Mortar slightly (60/72 -> 51/60, wind 0.32) while tightening Shell Ricochet fuse
  armadillo: {
    id: 'armadillo',
    label: 'Armadillo',
    tagline: 'Armored Roller',
    defaultName: 'Rolly',
    uniqueWeapons: [
      {
        id: 'shell_ricochet',
        name: 'Rolling Shell Bomb',
        shortName: 'Shell Bomb',
        kind: 'projectile',
        ammo: 3,
        shared: false,
        windFactor: 0.0,
        gravityFactor: 0.96,
        minSpeed: 10,
        maxSpeed: 1260,
        damage: 56,
        blastRadius: 64,
        craterRadius: 52,
        knockback: 520,
        upwardBoost: 265,
        bounces: true,
        restitution: 0.66,
        fuse: 2.8,
        desc: 'Ultra-bouncy armored shell that ricochets into tight paper caves.',
      },
      {
        id: 'scute_fan',
        name: 'Scute Shard Fan',
        shortName: 'Shard Fan',
        kind: 'spread',
        ammo: 4,
        shared: false,
        instantFire: true,
        windFactor: 0.12,
        gravityFactor: 0.48,
        minSpeed: 900,
        maxSpeed: 900,
        damage: 24,
        blastRadius: 33,
        craterRadius: 23,
        knockback: 335,
        upwardBoost: 190,
        pelletCount: 3,
        desc: 'Launches a 3-way burst of sharp cardboard armor plates.',
      },
      {
        id: 'burrow_mortar',
        name: 'Seismic Burrow Shell',
        shortName: 'Burrower',
        kind: 'projectile',
        ammo: 2,
        shared: false,
        windFactor: 0.25,
        gravityFactor: 1.24,
        minSpeed: 18,
        maxSpeed: 1430,
        damage: 55,
        blastRadius: 66,
        craterRadius: 64,
        knockback: 555,
        upwardBoost: 290,
        bounces: false,
        desc: 'Heavy tunneling shell that punches huge craters through hills.',
      },
    ],
  },
  // Fox: Was 50.0% — upgrade Acorn Sniper to stay cleanly above shared Slingshot, refine Ember Lantern
  fox: {
    id: 'fox',
    label: 'Fox',
    tagline: 'Clever Pyro',
    defaultName: 'Rusty',
    uniqueWeapons: [
      {
        id: 'acorn_sniper',
        name: 'Acorn Sniper x2',
        shortName: 'Sniper x2',
        kind: 'dart',
        ammo: 3,
        shared: false,
        shotsPerTurn: 2,
        instantFire: true,
        windFactor: 0.0,
        gravityFactor: 0.04,
        minSpeed: 1480,
        maxSpeed: 1480,
        damage: 32,
        blastRadius: 34,
        craterRadius: 22,
        knockback: 400,
        upwardBoost: 205,
        bounces: false,
        desc: 'Precision double-shot dart. Take two sharp shots in a single turn!',
      },
      {
        id: 'leaf_boomerang',
        name: 'Autumn Leaf Blade',
        shortName: 'Leaf Blade',
        kind: 'boomerang',
        ammo: 4,
        shared: false,
        windFactor: 0.1,
        gravityFactor: 0.68,
        minSpeed: 18,
        maxSpeed: 1160,
        damage: 54,
        blastRadius: 60,
        craterRadius: 46,
        knockback: 500,
        upwardBoost: 260,
        bounces: false,
        desc: 'Curving autumn paper blade that loops around cover.',
      },
      {
        id: 'ember_lantern',
        name: 'Ember Lantern Jar',
        shortName: 'Lantern',
        kind: 'napalm',
        ammo: 3,
        shared: false,
        windFactor: 0.3,
        gravityFactor: 1.0,
        minSpeed: 16,
        maxSpeed: 1275,
        damage: 20,
        blastRadius: 36,
        craterRadius: 19,
        knockback: 245,
        upwardBoost: 150,
        emberCount: 11,
        bounces: false,
        desc: 'Shatters into 11 fiery paper sparks that blanket the hillside.',
      },
    ],
  },
  // Bear: Tone down Pinecone Mortar (62/76 -> 51/60, wind 0.34) while making Honeycomb Cluster hit reliably
  bear: {
    id: 'bear',
    label: 'Bear',
    tagline: 'Timber Heavy',
    defaultName: 'Barnaby',
    uniqueWeapons: [
      {
        id: 'honeycomb_cluster',
        name: 'Honeycomb Cluster',
        shortName: 'Honeycomb',
        kind: 'cluster',
        ammo: 3,
        shared: false,
        windFactor: 0.0,
        gravityFactor: 1.02,
        minSpeed: 12,
        maxSpeed: 1280,
        damage: 31,
        blastRadius: 46,
        craterRadius: 35,
        knockback: 380,
        upwardBoost: 225,
        bounces: true,
        restitution: 0.42,
        fuse: 2.9,
        clusterCount: 5,
        desc: 'Bouncy golden hive that splits into 5 buzzing mini-explosives!',
      },
      {
        id: 'timber_geyser',
        name: 'Timber Spring Geyser',
        shortName: 'Geyser',
        kind: 'geyser',
        ammo: 2,
        shared: false,
        windFactor: 0.28,
        gravityFactor: 1.05,
        minSpeed: 16,
        maxSpeed: 1295,
        damage: 42,
        blastRadius: 68,
        craterRadius: 44,
        knockback: 560,
        upwardBoost: 390,
        bounces: false,
        desc: 'Mountain spring charge that blasts nearby scraps skyward!',
      },
      {
        id: 'pinecone_mortar',
        name: 'Giant Pinecone Mortar',
        shortName: 'Pinecone',
        kind: 'projectile',
        ammo: 2,
        shared: false,
        windFactor: 0.36,
        gravityFactor: 1.24,
        minSpeed: 18,
        maxSpeed: 1420,
        damage: 48,
        blastRadius: 57,
        craterRadius: 62,
        knockback: 510,
        upwardBoost: 275,
        bounces: false,
        desc: 'Colossal timber pinecone shell for maximum cratering & knockback.',
      },
    ],
  },
};

export const ALL_SPECIES_IDS = [
  'capybara',
  'giraffe',
  'dog',
  'cat',
  'kangaroo',
  'sloth',
  'zebra',
  'armadillo',
  'fox',
  'bear',
];

export const DEFAULT_SQUAD_SPECIES = ['capybara', 'giraffe', 'dog', 'cat'];

export function getWeaponsForSpecies(speciesId) {
  const sp = SPECIES_CONFIG[speciesId] || SPECIES_CONFIG.capybara;
  return [
    ...SHARED_WEAPONS.map((w) => ({ ...w })),
    ...sp.uniqueWeapons.map((w) => ({ ...w })),
    ...UTILITY_WEAPONS.map((w) => ({ ...w })),
  ];
}

export function getAllWeaponDisplayNames() {
  const map = {};
  for (const w of SHARED_WEAPONS) map[w.id] = w.name;
  for (const w of UTILITY_WEAPONS) map[w.id] = w.name;
  for (const sp of Object.values(SPECIES_CONFIG)) {
    for (const w of sp.uniqueWeapons) map[w.id] = w.name;
  }
  return map;
}

export const MAP_THEMES = {
  meadow: {
    id: 'meadow',
    name: 'Meadow Diorama',
    skyTop: '#DCEBF0',
    skyBottom: '#F5ECDA',
    sunOuter: '#F4C97A',
    sunInner: '#FBE3A5',
    mountainFar: '#B6C9C9',
    mountainMid: '#92B0AA',
    soilBase: '#B7855E',
    soilStripe: '#A3704B',
    soilDeep: '#8E5E3E',
    rockBase: '#8E8880',
    rockLight: '#ABA59C',
    rockDark: '#6F6A63',
    grassTop: '#76A465',
    grassShade: '#5C8A4E',
    tornEdge: '#F4ECDD',
    waterBack: '#6EA4B8',
    waterMid: '#518CA4',
    waterFront: '#3C728A',
    flowerColors: ['#E67A6B', '#F3C76B', '#F7F1E3', '#C98BB9'],
  },
  autumn: {
    id: 'autumn',
    name: 'Autumn Scrapbook',
    skyTop: '#E5DDD2',
    skyBottom: '#F7E7CE',
    sunOuter: '#E79B5E',
    sunInner: '#F7CC8B',
    mountainFar: '#C7B2A3',
    mountainMid: '#AC8D7B',
    soilBase: '#9D6E54',
    soilStripe: '#8A5D45',
    soilDeep: '#744B37',
    rockBase: '#8B7F77',
    rockLight: '#A89B92',
    rockDark: '#6A5F58',
    grassTop: '#CE7D45',
    grassShade: '#AF5E30',
    tornEdge: '#F6EEE0',
    waterBack: '#6E909C',
    waterMid: '#537583',
    waterFront: '#3E5E6C',
    flowerColors: ['#E8B95B', '#D45B49', '#F4E8D1', '#B36A44'],
  },
  coastal: {
    id: 'coastal',
    name: 'Alpine Collage',
    skyTop: '#CFE0EC',
    skyBottom: '#EDF3F4',
    sunOuter: '#F2D089',
    sunInner: '#FBF0C4',
    mountainFar: '#B3C3D0',
    mountainMid: '#8BA2B5',
    soilBase: '#9E9388',
    soilStripe: '#8B8075',
    soilDeep: '#766C62',
    rockBase: '#7D8790',
    rockLight: '#9BA5AE',
    rockDark: '#5F6870',
    grassTop: '#6A9B83',
    grassShade: '#52806A',
    tornEdge: '#F4F1EA',
    waterBack: '#649CB3',
    waterMid: '#4A829B',
    waterFront: '#346880',
    flowerColors: ['#F2E8CF', '#E38B78', '#8EB8D4', '#E9C46A'],
  },
};
