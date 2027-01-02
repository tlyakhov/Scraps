'use strict';

/**
 * Core Physics, Kinematics, Combat, Ragdoll, Camera, Turn-Flow, and Team Constants.
 *
 * Pure data + deterministic math helpers with zero Phaser/DOM dependencies so both
 * the browser engine and headless unit/AI-simulation suites share identical tuning.
 */

export const WORLD_W = 5760;
export const WORLD_H = 1340;
export const WATER_Y = 1212;

export const GRAVITY = 520;
export const MAX_WIND = 185;

/**
 * Real-time Capture the Flag (CTF) match, flag, and cooldown tuning constants.
 */
export const CTF_CONFIG = Object.freeze({
  DEFAULT_TARGET_SCORE: 3,
  FLAG_PICKUP_RADIUS_PX: 34,
  FLAG_CAPTURE_RADIUS_PX: 40,
  FLAG_RETURN_RADIUS_PX: 34,
  FLAG_AUTO_RETURN_SEC: 15.0,
  FLAG_POLE_HEIGHT_PX: 58,
  WIND_SHIFT_INTERVAL_SEC: 25.0,
  MINE_ARM_DURATION_SEC: 2.0,
  DEFAULT_WEAPON_COOLDOWN_SEC: 1.85,
  MULTI_SHOT_WINDOW_SEC: 2.2,
  SWITCH_COOLDOWN_SEC: 0.12,
  AI_DECISION_INTERVAL_SEC: 0.32,
  LEADER_EVAL_INTERVAL_SEC: 2.0,
});

export const CHARACTER_RADIUS = 15;
export const CHARACTER_WALK_SPEED = 129;
export const CHARACTER_MAX_STEP = 12;
export const CHARACTER_JUMP_VX = 230;
export const CHARACTER_JUMP_VY = -270;
export const CHARACTER_BACKFLIP_VX = -96;
export const CHARACTER_BACKFLIP_VY = -345;
export const CHARACTER_MAX_HP = 100;

/**
 * Uniform roughly-square world collision hull shared by all 10 reshaped Scrap species
 * so every animal has identical, predictable tunnel clearance, footing, and wall collision.
 */
export const CHARACTER_HULL_CONFIG = Object.freeze({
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
 *
 * Geometry derivation:
 *   When a rig tilts by `groundAngle` ($\theta$), its local vertical foot offset
 *   $h = (\text{activeFootY} - \text{pivotY}) \cdot \text{effScaleY}$ projects along
 *   the surface normal; dividing by $\cos(\theta)$ lifts the pivot vertically so
 *   the rotated contact foot remains flush on the sloped ground line.
 *
 * @param {object} params
 * @param {number} params.y - World ground Y directly beneath the Scrap's feet.
 * @param {number} params.pivotY - Rig pivot Y in texture pixel coordinates.
 * @param {number} params.footY - Standing silhouette lowest pixel Y.
 * @param {number} [params.sitFootY] - Sitting silhouette lowest pixel Y (quadrupeds).
 * @param {number} params.effScaleY - Effective vertical rig scale factor.
 * @param {number} [params.groundAngle=0] - Local terrain slope angle in radians.
 * @param {number} [params.sitBlend=0] - Normalized [0..1] quadruped sit interpolation.
 * @param {number} [params.terrainSitLift=0] - Extra upward clearance probed under hind paws.
 * @returns {number} World-space container center Y.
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
  // Quarter-sine ease matches the circular arc swept by the rotating hind foot during 0 -> 1 sit blend.
  const sitEase = Math.sin(sit * Math.PI * 0.5);
  const activeFootY = footY + (Math.max(footY, sitFootY) - footY) * sitEase;
  const cosSlope = Math.max(QUADRUPED_SIT_CONFIG.MIN_COS_SLOPE, Math.cos(groundAngle));
  const slopeAlignedOffset = ((activeFootY - pivotY) * effScaleY) / cosSlope;
  const sitClearance =
    (QUADRUPED_SIT_CONFIG.SIT_GROUND_CLEARANCE_PX / cosSlope + Math.max(0, terrainSitLift)) * sit;
  return y - slopeAlignedOffset - sitClearance;
}

/**
 * Canonical battle state-machine phases for real-time CTF.
 */
export const BATTLE_PHASE = Object.freeze({
  TITLE: 'TITLE',
  LIVE: 'LIVE',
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
  CHARACTER_RIG: 30,
  FLAG: 32,
  HELD_WEAPON: 33,
  FOREGROUND_LIGHTS: 34.5,
  WATER_MID: 36,
  SMOKE_PUFF: 37,
  PROJECTILE: 38,
  WATER_FRONT: 40,
  WATER_GLAZE: 42,
  CHARACTER_TAG: 44,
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
  MIN_ZOOM_FLOOR: 0.34,
  MAX_ZOOM: 4.0,
  MAX_ZOOM_CHAR_SCREEN_FRAC: 0.5, // At max zoom, a Scrap fills half the viewport height
  MAX_ZOOM_CHAR_WORLD_HEIGHT_PX: 48, // Representative full visual height (hull + ears) in world px
  DEFAULT_ZOOM_MIN: 0.96,
  DEFAULT_ZOOM_MAX: 1.18,
  DEFAULT_ZOOM_REF_WIDTH: 1420,
  DEFAULT_ZOOM_REF_HEIGHT: 860,
  ULTRAWIDE_ASPECT_THRESHOLD: 2.1,
  ULTRAWIDE_ART_PAD_X: 2400,
  WHEEL_ZOOM_SENSITIVITY: 0.0011,
  DRAG_START_THRESHOLD_PX: 6,
  MANUAL_PAN_HOLD_SEC: 2.6,
  ZOOM_LERP_RATE: 8,
  FOLLOW_PROJECTILE_LERP: 7.5,
  FOLLOW_CHARACTER_LERP: 4.2,
  TITLE_PAN_LERP: 2.5,
  TITLE_PAN_SPEED: 0.00018,
  TITLE_PAN_MAX_AMPLITUDE: 520,
  TITLE_PAN_WIDTH_FRAC: 0.18,
  TITLE_CENTER_Y_FRAC: 0.55,
  FLYING_CHARACTER_Y_OFFSET: -30,
  ACTIVE_CHARACTER_Y_OFFSET: -45,
  CLOSEUP_CHARACTER_Y_OFFSET: -24, // Smoothly centers character vertically when zoomed closely in
});

/**
 * Computes safe, aspect-aware camera zoom limits and horizontal camera bounds padding
 * for any display aspect ratio — from standard 16:9 up to 32:9 ultrawide (5120x1440).
 *
 * On standard displays (`aspect <= 2.1`), `minZoom` prevents revealing empty space past
 * `[0 .. worldW]`. On ultrawide displays (`aspect > 2.1`), the diorama sky, mountains,
 * clouds, stars, and ocean waves extend by `ULTRAWIDE_ART_PAD_X` on each side so the
 * camera frames vertically without over-zooming, keeping the battlefield comfortably
 * centered while showcasing the full ultrawide panorama.
 *
 * @param {number} camWidth - Active Phaser camera viewport width in buffer pixels.
 * @param {number} camHeight - Active Phaser camera viewport height in buffer pixels.
 * @param {number} [worldW=WORLD_W] - Playable island world width.
 * @param {number} [worldH=WORLD_H] - Playable world height.
 * @returns {{minZoom:number, maxZoom:number, defaultZoom:number, boundsPadX:number, isUltrawide:boolean}}
 */
export function computeCameraZoomBounds(camWidth, camHeight, worldW = WORLD_W, worldH = WORLD_H) {
  const safeCamW = Math.max(320, camWidth || 1280);
  const safeCamH = Math.max(240, camHeight || 720);
  const safeWorldW = Math.max(800, worldW || WORLD_W);
  const safeWorldH = Math.max(600, worldH || WORLD_H);

  const aspect = safeCamW / safeCamH;
  const isUltrawide = aspect > CAMERA_CONFIG.ULTRAWIDE_ASPECT_THRESHOLD;
  const minZoomY = safeCamH / safeWorldH;

  let minZoom;
  if (isUltrawide) {
    const extendedW = safeWorldW + CAMERA_CONFIG.ULTRAWIDE_ART_PAD_X * 2;
    minZoom = Math.max(CAMERA_CONFIG.MIN_ZOOM_FLOOR, minZoomY, safeCamW / extendedW);
  } else {
    minZoom = Math.max(CAMERA_CONFIG.MIN_ZOOM_FLOOR, safeCamW / safeWorldW, minZoomY);
  }

  // Allow zooming in until a Scrap character (~48 world px tall) fills half the viewport height
  const charFillMaxZoom =
    (safeCamH * CAMERA_CONFIG.MAX_ZOOM_CHAR_SCREEN_FRAC) /
    CAMERA_CONFIG.MAX_ZOOM_CHAR_WORLD_HEIGHT_PX;
  const maxZoom = Math.max(
    CAMERA_CONFIG.MAX_ZOOM,
    Number((minZoom * 1.45).toFixed(3)),
    Number(charFillMaxZoom.toFixed(3))
  );
  const rawDefault = isUltrawide
    ? safeCamH / CAMERA_CONFIG.DEFAULT_ZOOM_REF_HEIGHT
    : safeCamW / CAMERA_CONFIG.DEFAULT_ZOOM_REF_WIDTH;
  const defaultCeil = isUltrawide ? Math.min(maxZoom, Math.max(1.32, minZoom * 1.18)) : CAMERA_CONFIG.DEFAULT_ZOOM_MAX;
  const defaultZoom = Math.max(
    Math.max(minZoom, CAMERA_CONFIG.DEFAULT_ZOOM_MIN),
    Math.min(defaultCeil, rawDefault)
  );

  // Horizontal bounds padding allows ultrawide cameras to center the island symmetrically
  // when visible world width exceeds `safeWorldW` instead of pinning flush to x = 0.
  const maxVisibleW = safeCamW / minZoom;
  const boundsPadX = isUltrawide
    ? Math.min(
        CAMERA_CONFIG.ULTRAWIDE_ART_PAD_X - 80,
        Math.max(0, Math.ceil((maxVisibleW - safeWorldW) * 0.5) + 48)
      )
    : 0;

  return { minZoom, maxZoom, defaultZoom, boundsPadX, isUltrawide };
}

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
  // Ballistic horizontal range scales as v^2 / g, so linear range precision requires v ~ sqrt(r(p))
  // (effective exponent 0.5) paired with a smooth quick-tap cushion on [0, CHARGE_TAP_BLEND_END]
  // so brief spacebar taps still drop explosives right beside the firing Scrap.
  CHARGE_POWER_EXPONENT: 0.5,
  CHARGE_TAP_THRESHOLD: 0.042,
  CHARGE_TAP_BLEND_END: 0.12,
  CHARGE_TAP_SLOPE: 0.0018,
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
 *
 * Advances at a single constant angular velocity across the entire match
 * (`1 / (cycleTurns * MATCH_DAY_SEC_PER_TURN)` revolutions per second) so time
 * of day never jumps, stalls, or lurches when turns start, fire, or end.
 * In editor mode, uses exponential damping ($1 - e^{-k \cdot dt}$) for smooth scrubbing.
 *
 * @param {object} params
 * @param {number} [params.dayPhase=0.18]
 * @param {number} [params.targetDayPhase=0.18]
 * @param {number} [params.rawDt=0] - Unscaled wall-clock frame delta in seconds.
 * @param {boolean} [params.isEditorMode=false]
 * @param {number} [params.editorTargetPhase=0.18]
 * @param {boolean} [params.matchRunning=false]
 * @param {number} [params.cycleTurns=4] - Turns per full day/night revolution (0 = frozen).
 * @returns {{ dayPhase: number, targetDayPhase: number }}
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

  const nextPhase = dayPhase + dt * TURN_CONFIG.TITLE_DAY_DRIFT_RATE;
  return { dayPhase: nextPhase, targetDayPhase: nextPhase };
}

/**
 * Explosion, collision bonk, and combat tuning constants.
 */
export const COMBAT_CONFIG = Object.freeze({
  BLAST_CHARACTER_RADIUS_PAD_PX: 28,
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
 * Computes the normalized ballistic range ratio `r(p)` in `[0, 1]` for a weapon charge
 * `powerRatio` in `[0, 1]`.
 *
 * Designed as a C1-smooth, strictly monotonic piecewise curve:
 *  - `[0, p0]` (quick spacebar tap <= ~90ms): gentle positive slope `eps` so quick taps
 *    still drop explosives right beside the firing Scrap.
 *  - `[p0, p1]` (~90ms to ~260ms): quadratic Hermite knee bridging smoothly from `eps` to `m`.
 *  - `[p1, 1]` (normal aiming through full map): exact linear slope `m` so equal increments
 *    of hold time add equal pixels of horizontal ballistic range at short, medium, and far distances.
 *
 * @param {number} powerRatio - Normalized charge bar fill in `[0, 1]`.
 * @returns {number} Normalized ballistic range fraction in `[0, 1]`.
 */
export function computeChargeRangeRatio(powerRatio) {
  const p = Math.max(0, Math.min(1, Number.isFinite(powerRatio) ? powerRatio : 0));
  const p0 = TURN_CONFIG.CHARGE_TAP_THRESHOLD;
  const p1 = TURN_CONFIG.CHARGE_TAP_BLEND_END;
  const eps = TURN_CONFIG.CHARGE_TAP_SLOPE;
  const mid = 0.5 * (p0 + p1);
  // Solve r(1) = 1 for the constant linear slope m on [p1, 1]
  const m = (1 - eps * mid) / (1 - mid);

  if (p <= p0) {
    return eps * p;
  }
  if (p < p1) {
    const dp = p - p0;
    const span = p1 - p0;
    return eps * p + ((m - eps) * dp * dp) / (2 * span);
  }
  return Math.min(1, 1 - m * (1 - p));
}

/**
 * Exact closed-form inverse of `computeChargeRangeRatio`, mapping a target normalized
 * ballistic range ratio `rangeRatio` in `[0, 1]` back to the required charge ratio `p` in `[0, 1]`.
 *
 * @param {number} rangeRatio - Target normalized ballistic range fraction in `[0, 1]`.
 * @returns {number} Charge bar ratio `p` in `[0, 1]`.
 */
export function invertChargeRangeRatio(rangeRatio) {
  const r = Math.max(0, Math.min(1, Number.isFinite(rangeRatio) ? rangeRatio : 0));
  const p0 = TURN_CONFIG.CHARGE_TAP_THRESHOLD;
  const p1 = TURN_CONFIG.CHARGE_TAP_BLEND_END;
  const eps = TURN_CONFIG.CHARGE_TAP_SLOPE;
  const mid = 0.5 * (p0 + p1);
  const m = (1 - eps * mid) / (1 - mid);
  const r0 = eps * p0;
  const r1 = 1 - m * (1 - p1);

  if (r <= r0) {
    return eps > 0 ? r / eps : 0;
  }
  if (r >= r1) {
    return Math.min(1, 1 - (1 - r) / m);
  }
  // Invert quadratic Hermite transition: (a/2) * u^2 + eps * u - (r - r0) = 0, u = p - p0
  const a = (m - eps) / (p1 - p0);
  const disc = Math.max(0, eps * eps + 2 * a * (r - r0));
  return p0 + (-eps + Math.sqrt(disc)) / a;
}

/**
 * Maps a normalized charge ratio `powerRatio` in `[0, 1]` to a charged weapon's launch speed.
 *
 * Because ballistic horizontal range is quadratic in launch speed ($R = v^2 \sin(2\theta)/g$),
 * interpolating $v^2$ linearly against `computeChargeRangeRatio(p)`:
 *   $v(p) = \sqrt{v_{\min}^2 + (v_{\max}^2 - v_{\min}^2) \cdot r(p)}$
 * delivers linear distance control across short, medium, and full-map shots while preserving
 * right-at-feet minimum-charge drops and exact `weapon.maxSpeed` at full charge (`p = 1`).
 *
 * @param {{ minSpeed?: number, maxSpeed?: number }} weapon
 * @param {number} powerRatio
 * @returns {number} Launch speed in px/s.
 */
export function computeChargedWeaponSpeed(weapon, powerRatio) {
  const minSpeed = weapon?.minSpeed ?? 0;
  const maxSpeed = weapon?.maxSpeed ?? minSpeed;
  const r = computeChargeRangeRatio(powerRatio);
  const minSq = minSpeed * minSpeed;
  const maxSq = maxSpeed * maxSpeed;
  return Math.sqrt(minSq + (maxSq - minSq) * r);
}

/**
 * Computes boomerang horizontal return acceleration scaled gently by launch power
 * so minimum-charge taps drop right beside the firing Scrap instead of slinging far away.
 *
 * @param {number} worldAngle - Launch angle in radians.
 * @param {number} facing - Scrap facing direction (`1` or `-1`).
 * @param {number} powerRatio - Normalized charge power `[0, 1]`.
 * @returns {number} Horizontal acceleration in px/s^2 opposing the initial throw direction.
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
  CHARACTER_FALL_DIST_PX: 48,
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
    body: Object.freeze({ start: 0.08, end: 0.9, hopScale: 1.0 }),
    arm: Object.freeze({ start: 0.14, end: 0.94, hopScale: 0.85 }),
    head: Object.freeze({ start: 0.2, end: 1.0, hopScale: 0.95 }),
    tail: Object.freeze({ start: 0.18, end: 1.0, hopScale: 0.65 }),
  }),
});

/**
 * Resolves the staggered timing window `{ start, end, hopScale }` for a ragdoll part
 * during the get-up animation: legs plant first, torso pops upright next, and arms/head follow.
 *
 * @param {string} partName - Articulated rig part identifier.
 * @returns {{ start: number, end: number, hopScale: number }}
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
 * transitioning from its slumped ragdoll pose (`fromPose`) into its standing idle
 * pose (`toPose`).
 *
 * Math notes:
 *  - Position uses cubic ease-out $1 - (1 - u)^3$ plus a sinusoidal hop lift $\sin(\pi u)$.
 *  - Rotation computes the shortest wrapped angular delta via `atan2(sin(Δ), cos(Δ))`
 *    and eases with a gentle cubic overshoot (`easeOutBack`, $s = 0.85$) for a tactile paper pop-up.
 *
 * @param {{ x: number, y: number, angle: number }} fromPose
 * @param {{ x: number, y: number, angle: number }} toPose
 * @param {string} partName
 * @param {number} globalProgress - Normalized recovery progress `[0, 1]`.
 * @returns {{ x: number, y: number, angle: number }}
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

  const inv = 1 - u;
  const posEase = 1 - inv * inv * inv;
  const hopLift = Math.sin(u * Math.PI) * RAGDOLL_CONFIG.RECOVERY_HOP_ARC_PX * timing.hopScale;

  // Wrap angular delta into [-PI, PI] so limbs never spin the long way around.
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
 * Shared utility weapon tuning constants (shovel, spring grapple, wooden barrier).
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
  BARRIER_CHARACTER_CLEARANCE_PX: 18,
  BARRIER_EDGE_MARGIN_PX: 36,
});

/**
 * Computes the number of tunnel scoops carved by the chargeable Paper Shovel
 * from normalized `powerRatio` in `[0, 1]`.
 *
 * @param {{ digMinSteps?: number, digMaxSteps?: number }} weapon
 * @param {number} [powerRatio=0.5]
 * @returns {number} Integer scoop count in `[minSteps, maxSteps]`.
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
