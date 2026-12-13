'use strict';

import { clamp } from './math2d.js';
import { createFlagBits, defineBitmaskAccessors } from '../core/bitmask.js';

/**
 * 7-bit event bitmask for `CharacterStepEvents` returned by `stepCharacter()`.
 * Packs all 7 per-tick event booleans into a single integer (`events.flags`)
 * so callers can check impacts/transitions with a single bitwise AND.
 */
const CHARACTER_EVENT_BITS = createFlagBits([
  'DROWNED',
  'BOUNCED',
  'LANDED',
  'HIT_WALL',
  'HIT_CEILING',
  'SLIDING',
  'STARTED_TUMBLE',
]);

export const CHARACTER_EVENT_FLAGS = Object.freeze({
  ...CHARACTER_EVENT_BITS,
  ANY_COLLISION:
    CHARACTER_EVENT_BITS.BOUNCED | CHARACTER_EVENT_BITS.HIT_WALL | CHARACTER_EVENT_BITS.HIT_CEILING,
});

/**
 * Compact per-tick character simulation event struct backed by a single bitmask integer.
 */
export class CharacterStepEvents {
  constructor() {
    this.flags = 0;
    this.hitCharacter = null;
    this.fallDist = 0;
    this.impactVx = 0;
    this.impactVy = 0;
    this.impactSpeed = 0;
    this.impactNormalX = 0;
    this.impactNormalY = -1;
    this.biome = null;
  }
}

defineBitmaskAccessors(CharacterStepEvents.prototype, 'flags', {
  drowned: CHARACTER_EVENT_FLAGS.DROWNED,
  bounced: CHARACTER_EVENT_FLAGS.BOUNCED,
  landed: CHARACTER_EVENT_FLAGS.LANDED,
  hitWall: CHARACTER_EVENT_FLAGS.HIT_WALL,
  hitCeiling: CHARACTER_EVENT_FLAGS.HIT_CEILING,
  sliding: CHARACTER_EVENT_FLAGS.SLIDING,
  startedTumble: CHARACTER_EVENT_FLAGS.STARTED_TUMBLE,
});

/**
 * Named physics tuning constants for art-hull character locomotion,
 * steep-slope traction loss, sliding, tumbling, and domino collisions.
 */
export const CHARACTER_PHYSICS_CONFIG = Object.freeze({
  WORLD_EDGE_MARGIN_MIN: 24,
  WORLD_BOUNDS_MIN_X: 6,
  WORLD_DROWN_MARGIN_X: 60,
  TERRAIN_PENETRATION_MAX_X: 16,
  TERRAIN_PENETRATION_MAX_Y: 14,
  WALK_FOOT_CLEARANCE_PX: 15,
  FOOT_CORE_HALF_W_PX: 3.5,
  WALK_CORE_HALF_W_PX: 4.5,
  WALK_SUBSTEP_MAX_DX: 1.5,
  WALK_SUBSTEP_MAX_RISE_PX: 13,
  WALK_SUBSTEP_MAX_DROP_PX: 16,
  WALK_MAX_SUBSTEPS: 12,
  SLOPE_PROBE_SPAN_MIN: 16,
  SLOPE_PROBE_SPAN_MAX: 26,
  SLOPE_PROBE_RANGE_Y: 140,
  FORWARD_SLOPE_SAMPLES: 4,
  SMALL_BUMP_MAX_HEIGHT_PX: 12,
  TROUGH_RISE_THRESHOLD_PX: 4,
  TRUE_SLOPE_MAX_RAD: 1.54,
  VISUAL_SLOPE_MAX_RAD: 0.72,
  VERTICAL_WALL_ANGLE_RAD: 1.45,
  SLIDE_ANGLE_BASE_RAD: 1.36,
  SLIDE_ANGLE_FRICTION_SCALE: 0.08,
  TUMBLE_ANGLE_BASE_RAD: 1.44,
  TUMBLE_ANGLE_FRICTION_SCALE: 0.05,
  AIR_DRAG_KNOCKED: 0.985,
  AIR_DRAG_NORMAL: 0.93,
  WALL_BOUNCE_RESTITUTION: -0.45,
  HEAD_HOP_SPEED: 95,
  KNOCK_BOUNCE_MIN_VY: 185,
  TUMBLE_BOUNCE_MIN_VY: 195,
  MAX_SLOPE_TUMBLE_BOUNCES: 10,
  MAX_SLIDE_SPEED: 260,
  FAST_SLIDE_TRIP_SPEED: 165,
  CLIFF_LAUNCH_TUMBLE_SPEED: 115,
  SLIDE_STOP_THRESHOLD: 6,
  SLIDE_VISUAL_THRESHOLD: 12,
  CHARACTER_SEPARATION_X_FACTOR: 0.78,
  CHARACTER_SEPARATION_Y_FACTOR: 0.44,
  CHARACTER_BLOCK_HEIGHT_FACTOR: 0.92,
  JUMP_CLEAR_SEP_X_FACTOR: 0.34,
  JUMP_CLEAR_HEIGHT_FACTOR: 0.36,
  JUMP_LAND_SEP_X_FACTOR: 0.56,
  JUMP_LAND_HEIGHT_FACTOR: 0.72,
});

/**
 * Art-Hull 2D Character Controller integrated directly with the PhysicsWorld!
 *
 * Encapsulates all Scrap locomotion & collision mechanics so game entities contain
 * zero raw terrain-stepping or impulse math:
 *  - Pixel-accurate art-hull terrain clearance & wall/ceiling/foot-stance support
 *  - Slope climbing, ground slope alignment, and smooth surface biome speed/friction
 *  - Slippery ice/glass momentum skating, downhill slope slipping, & cliff-edge slide-offs
 *  - Non-pushing active-turn character blocking (active walker stops cleanly against others)
 *  - Swept airborne motion, knockback ground bouncing, fall-distance impact callbacks
 *  - Elastic character-vs-character domino knockback collisions when weapon-launched!
 */
export class CharacterController {
  constructor(world) {
    this.world = world;
  }

  _sliceExtents(sl, facing) {
    return facing < 0
      ? { left: -sl.right, right: -sl.left }
      : { left: sl.left, right: sl.right };
  }

  bodyOverlapsTerrain(cx, cy, hull, facing, terrain, minFootClearance = 5) {
    if (!terrain || !hull) return false;
    const slices = hull.slices || [];
    for (let i = 0; i < slices.length; i++) {
      const sl = slices[i];
      if (sl.yFromFeet < minFootClearance) continue;
      const py = cy - sl.yFromFeet;
      const { left, right } = this._sliceExtents(sl, facing);
      const lx = cx + Math.min(-2, left + 1.5);
      const rx = cx + Math.max(2, right - 1.5);
      if (terrain.isSolid(lx, py) || terrain.isSolid(cx, py) || terrain.isSolid(rx, py)) {
        return true;
      }
    }
    const crownY = cy - hull.height + 2;
    const crownW = Math.max(5, hull.halfW * 0.55);
    return (
      terrain.isSolid(cx - crownW, crownY) ||
      terrain.isSolid(cx, crownY) ||
      terrain.isSolid(cx + crownW, crownY)
    );
  }

  leadingEdgeHitsTerrain(cx, cy, dir, hull, facing, terrain, minFootClearance = 6) {
    if (!terrain || !hull) return false;
    const slices = hull.slices || [];
    for (let i = 0; i < slices.length; i++) {
      const sl = slices[i];
      if (sl.yFromFeet < minFootClearance) continue;
      const py = cy - sl.yFromFeet;
      const { left, right } = this._sliceExtents(sl, facing);
      const edgeX = dir >= 0 ? cx + Math.max(4, right - 1) : cx + Math.min(-4, left + 1);
      if (terrain.isSolid(edgeX, py)) return true;
    }
    return false;
  }

  ceilingHitsTerrain(cx, cy, hull, terrain) {
    if (!terrain || !hull) return false;
    const topY = cy - hull.height + 1.5;
    const crownW = Math.max(6, hull.halfW * 0.65);
    return (
      terrain.isSolid(cx - crownW, topY) ||
      terrain.isSolid(cx, topY) ||
      terrain.isSolid(cx + crownW, topY)
    );
  }

  /**
   * Core-column body clearance check used during grounded walking, sliding, and steep-slope
   * sticking. Tests the center torso column & crown directly above `(cx, cy)` so characters
   * can climb any non-vertical open hillside (up to ~83°) without their outer shoulder snagging
   * on the rising slope, while still blocking vertical walls, low tunnels, and ceilings!
   */
  walkBodyBlocked(cx, cy, hull, terrain, minFootClearance = CHARACTER_PHYSICS_CONFIG.WALK_FOOT_CLEARANCE_PX) {
    if (!terrain || !hull) return false;
    const coreW = CHARACTER_PHYSICS_CONFIG.WALK_CORE_HALF_W_PX;
    const slices = hull.slices || [];
    for (let i = 0; i < slices.length; i++) {
      const sl = slices[i];
      if (sl.yFromFeet < minFootClearance) continue;
      const py = cy - sl.yFromFeet;
      if (terrain.isSolid(cx - coreW, py) || terrain.isSolid(cx, py) || terrain.isSolid(cx + coreW, py)) {
        return true;
      }
    }
    const crownY = cy - hull.height + 2;
    const crownW = coreW + 1;
    return (
      terrain.isSolid(cx - crownW, crownY) ||
      terrain.isSolid(cx, crownY) ||
      terrain.isSolid(cx + crownW, crownY)
    );
  }

  findSupportGroundY(cx, refY, hull, terrain, maxStepUp = 13, maxDropDown = 16) {
    if (!terrain) return null;
    // Anchor on the exact center column first so steep slopes never elevator-lift the character
    // up onto an uphill neighbor probe! Fall back to narrow core edges only on knife-edge crests.
    const centerY = terrain.findGroundNear(cx, refY, maxStepUp, maxDropDown);
    if (centerY !== null) return centerY;

    const sw = CHARACTER_PHYSICS_CONFIG.FOOT_CORE_HALF_W_PX;
    const yL = terrain.findGroundNear(cx - sw, refY, maxStepUp, maxDropDown);
    const yR = terrain.findGroundNear(cx + sw, refY, maxStepUp, maxDropDown);
    if (yL !== null && yR !== null) return Math.min(yL, yR);
    return yL !== null ? yL : yR;
  }

  feetTouchSolid(cx, cy, hull, terrain) {
    if (!terrain) return false;
    const sw = CHARACTER_PHYSICS_CONFIG.FOOT_CORE_HALF_W_PX;
    return (
      terrain.isSolid(cx, cy) ||
      terrain.isSolid(cx - sw, cy) ||
      terrain.isSolid(cx + sw, cy)
    );
  }

  resolvePenetration(ch, terrain, minFootClearance = CHARACTER_PHYSICS_CONFIG.WALK_FOOT_CLEARANCE_PX) {
    if (!terrain) return;
    if (!this.walkBodyBlocked(ch.x, ch.y, ch.hull, terrain, minFootClearance)) return;
    const W = this.world.worldW;
    for (let dist = 1; dist <= CHARACTER_PHYSICS_CONFIG.TERRAIN_PENETRATION_MAX_X; dist++) {
      if (!this.walkBodyBlocked(ch.x - dist, ch.y, ch.hull, terrain, minFootClearance)) {
        ch.x = Math.max(14, ch.x - dist);
        return;
      }
      if (!this.walkBodyBlocked(ch.x + dist, ch.y, ch.hull, terrain, minFootClearance)) {
        ch.x = Math.min(W - 14, ch.x + dist);
        return;
      }
    }
    for (let dy = 1; dy <= CHARACTER_PHYSICS_CONFIG.TERRAIN_PENETRATION_MAX_Y; dy++) {
      if (!this.walkBodyBlocked(ch.x, ch.y - dy, ch.hull, terrain, minFootClearance)) {
        ch.y -= dy;
        return;
      }
    }
  }

  /**
   * Computes per-biome steepness thresholds (in radians) for losing traction:
   *  - `slideAngle`: slope angle above which gravity overcomes static friction and the Scrap slides downhill
   *  - `tumbleAngle`: extremely steep slope angle where footing fails completely and the Scrap tumbles
   */
  getSlopeThresholds(biome) {
    const friction = clamp(biome?.friction ?? 0.92, 0.08, 1.0);
    return {
      friction,
      slideAngle:
        CHARACTER_PHYSICS_CONFIG.SLIDE_ANGLE_BASE_RAD +
        friction * CHARACTER_PHYSICS_CONFIG.SLIDE_ANGLE_FRICTION_SCALE,
      tumbleAngle:
        CHARACTER_PHYSICS_CONFIG.TUMBLE_ANGLE_BASE_RAD +
        friction * CHARACTER_PHYSICS_CONFIG.TUMBLE_ANGLE_FRICTION_SCALE,
    };
  }

  /**
   * Measures the sustained macro ground slope angle across the full width of the character's
   * collision hull (`2 * halfW`), ignoring tiny local bumps/pebbles while accurately capturing
   * sustained hills, steep slopes, and sheer cliffs (up to ±81° / ±1.42 rad).
   * Returns 0 when resting inside a stable V-trough/basin so characters settle cleanly in craters.
   */
  measureTrueSlopeAngle(ch, terrain) {
    if (!terrain) return 0;
    const halfSpan = clamp(
      Math.round(ch.hull?.halfW ?? 20),
      CHARACTER_PHYSICS_CONFIG.SLOPE_PROBE_SPAN_MIN,
      CHARACTER_PHYSICS_CONFIG.SLOPE_PROBE_SPAN_MAX
    );
    const rangeY = CHARACTER_PHYSICS_CONFIG.SLOPE_PROBE_RANGE_Y;
    const yL = terrain.findGroundNear(ch.x - halfSpan, ch.y, rangeY, rangeY);
    const yR = terrain.findGroundNear(ch.x + halfSpan, ch.y, rangeY, rangeY);

    if (yL !== null && yR !== null) {
      // Narrow trough / crater bottom: both sides rise above feet -> stable basin!
      if (
        yL < ch.y - CHARACTER_PHYSICS_CONFIG.TROUGH_RISE_THRESHOLD_PX &&
        yR < ch.y - CHARACTER_PHYSICS_CONFIG.TROUGH_RISE_THRESHOLD_PX
      ) {
        return 0;
      }
      // Small local hump right under the character (both outer hull edges sit lower/level):
      // ignore it so characters don't slip off tiny bumps!
      if (
        yL > ch.y + 1 &&
        yR > ch.y + 1 &&
        Math.abs(yR - yL) <= CHARACTER_PHYSICS_CONFIG.SMALL_BUMP_MAX_HEIGHT_PX
      ) {
        return 0;
      }
      const chordAngle = Math.atan2(yR - yL, halfSpan * 2);
      return clamp(
        chordAngle,
        -CHARACTER_PHYSICS_CONFIG.TRUE_SLOPE_MAX_RAD,
        CHARACTER_PHYSICS_CONFIG.TRUE_SLOPE_MAX_RAD
      );
    }

    // Fallback when near a sheer cliff drop-off: try one-sided full-hull-width chord first
    const fullSpan = halfSpan * 2;
    if (yL !== null) {
      const yL2 = terrain.findGroundNear(ch.x - fullSpan, yL, rangeY, rangeY);
      if (yL2 !== null) {
        return clamp(
          Math.atan2(ch.y - yL2, fullSpan),
          -CHARACTER_PHYSICS_CONFIG.TRUE_SLOPE_MAX_RAD,
          CHARACTER_PHYSICS_CONFIG.TRUE_SLOPE_MAX_RAD
        );
      }
    } else if (yR !== null) {
      const yR2 = terrain.findGroundNear(ch.x + fullSpan, yR, rangeY, rangeY);
      if (yR2 !== null) {
        return clamp(
          Math.atan2(yR2 - ch.y, fullSpan),
          -CHARACTER_PHYSICS_CONFIG.TRUE_SLOPE_MAX_RAD,
          CHARACTER_PHYSICS_CONFIG.TRUE_SLOPE_MAX_RAD
        );
      }
    }

    const n = terrain.getSurfaceNormal(ch.x, ch.y + 2);
    const normalAngle = Math.atan2(n.x, -n.y);
    return clamp(
      normalAngle,
      -CHARACTER_PHYSICS_CONFIG.TRUE_SLOPE_MAX_RAD,
      CHARACTER_PHYSICS_CONFIG.TRUE_SLOPE_MAX_RAD
    );
  }

  /**
   * Measures the sustained uphill slope angle ahead of the character across a full
   * collision-hull width (`2 * halfW`), ignoring small bumps that rise briefly and level off.
   * Returns a positive angle (in radians) when the terrain ahead climbs steeply for a sustained
   * distance, or 0 when flat, downhill, or merely bumpy.
   */
  measureForwardSustainedUphillAngle(ch, dir, terrain) {
    if (!terrain) return 0;
    const hullWidth = clamp(
      Math.round((ch.hull?.halfW ?? 20) * 2),
      CHARACTER_PHYSICS_CONFIG.SLOPE_PROBE_SPAN_MIN * 2,
      CHARACTER_PHYSICS_CONFIG.SLOPE_PROBE_SPAN_MAX * 2
    );
    const samples = CHARACTER_PHYSICS_CONFIG.FORWARD_SLOPE_SAMPLES;
    const stepDx = hullWidth / samples;
    const searchUp = Math.ceil(stepDx * 2.8) + 12;
    const searchDown = Math.ceil(stepDx * 2.2) + 14;

    let prevY = ch.y;
    let lastValidY = ch.y;
    let lastValidDist = 0;
    let blockedBySheerWall = false;

    for (let i = 1; i <= samples; i++) {
      const dist = stepDx * i;
      const px = ch.x + dir * dist;
      const gy = terrain.findGroundNear(px, prevY, searchUp, searchDown);
      if (gy === null) {
        // Check if terrain ahead is solid all the way up past the search window (sheer wall!)
        if (terrain.isSolid(px, prevY - searchUp * 0.5)) {
          blockedBySheerWall = true;
        }
        break;
      }
      prevY = gy;
      lastValidY = gy;
      lastValidDist = dist;
    }

    if (blockedBySheerWall) {
      return CHARACTER_PHYSICS_CONFIG.TRUE_SLOPE_MAX_RAD;
    }

    // Require terrain to have been sampled across a meaningful distance; if a short ledge drops off
    // ahead (`lastValidDist < hullWidth`), it is not an uphill wall!
    if (lastValidDist < hullWidth * 0.75) {
      return 0;
    }

    const totalRise = ch.y - lastValidY; // positive = uphill
    if (totalRise <= CHARACTER_PHYSICS_CONFIG.SMALL_BUMP_MAX_HEIGHT_PX) {
      return 0;
    }

    return clamp(
      Math.atan2(totalRise, lastValidDist),
      0,
      CHARACTER_PHYSICS_CONFIG.TRUE_SLOPE_MAX_RAD
    );
  }

  computeGroundSlopeAngle(ch, terrain) {
    const trueSlope = this.measureTrueSlopeAngle(ch, terrain);
    return clamp(
      trueSlope,
      -CHARACTER_PHYSICS_CONFIG.VISUAL_SLOPE_MAX_RAD,
      CHARACTER_PHYSICS_CONFIG.VISUAL_SLOPE_MAX_RAD
    );
  }

  overlapsOtherCharacter(cx, cy, ch, other, opts = null) {
    if (!other || other === ch || !other.alive) return false;
    const sepXFactor = opts?.jumpClearance
      ? CHARACTER_PHYSICS_CONFIG.JUMP_CLEAR_SEP_X_FACTOR
      : opts?.jumpLanding
        ? CHARACTER_PHYSICS_CONFIG.JUMP_LAND_SEP_X_FACTOR
        : CHARACTER_PHYSICS_CONFIG.CHARACTER_SEPARATION_X_FACTOR;
    const minSepX = (ch.hull.halfW + other.hull.halfW) * sepXFactor;
    if (Math.abs(cx - other.x) >= minSepX) return false;
    const heightFactor = opts?.jumpClearance
      ? CHARACTER_PHYSICS_CONFIG.JUMP_CLEAR_HEIGHT_FACTOR
      : opts?.jumpLanding
        ? CHARACTER_PHYSICS_CONFIG.JUMP_LAND_HEIGHT_FACTOR
        : CHARACTER_PHYSICS_CONFIG.CHARACTER_BLOCK_HEIGHT_FACTOR;
    const myTop = cy - ch.hull.height * heightFactor;
    const oTop = other.y - other.hull.height * heightFactor;
    return cy > oTop + 2 && myTop < other.y - 2;
  }

  findBlockingCharacter(cx, cy, ch, characters, opts = null) {
    if (!characters) return null;
    for (let i = 0; i < characters.length; i++) {
      const other = characters[i];
      if (!this.overlapsOtherCharacter(cx, cy, ch, other, opts)) continue;
      if (Math.abs(cx - other.x) <= Math.abs(ch.x - other.x) + 0.01) {
        return other;
      }
    }
    return null;
  }

  /**
   * Executes one arc-length-substepped character walk tick with biome speed/friction,
   * non-pushing blocking, steep non-vertical slope traversal (up to ~83°), and ice skating.
   */
  walkCharacter(ch, dir, dt, opts = {}) {
    const terrain = this.world.terrain;
    const characters = opts.characters || this.world.characters;
    if (!ch.alive || !ch.grounded || ch.isKnocked || ch.isTumbling || !terrain) {
      return { moved: false, biome: null };
    }

    ch.facing = dir >= 0 ? 1 : -1;
    const biome = terrain.getBiomeDefAt ? terrain.getBiomeDefAt(ch.x, ch.y + 4) : null;
    const biomeSpeed = biome?.moveSpeedMult ?? 1.0;
    const { friction, slideAngle } = this.getSlopeThresholds(biome);
    const trueSlope = this.measureTrueSlopeAngle(ch, terrain);
    const absSlope = Math.abs(trueSlope);
    const downhillDir = trueSlope >= 0 ? 1 : -1;

    // Only lose traction against near-vertical cliff faces (> slideAngle ≈ 82°)
    if (absSlope > slideAngle && dir !== downhillDir) {
      ch.isSliding = true;
      ch.slideVx = downhillDir * Math.max(Math.abs(ch.slideVx || 0), 42);
      return { moved: false, biome, slipped: true };
    }

    const baseSpeed = opts.walkSpeed ?? 129;
    const moveScale = (opts.moveScale ?? 1.0) * biomeSpeed;
    const walkSpeed = baseSpeed * moveScale;
    const W = this.world.worldW;
    const margin = Math.max(24, Math.ceil(ch.hull.halfW + 4));

    if (friction < 0.5) {
      const targetSlide = dir * walkSpeed * 1.15;
      ch.slideVx += (targetSlide - ch.slideVx) * Math.min(1, dt * 6.5);
    } else if (absSlope <= slideAngle) {
      ch.slideVx = 0;
    }

    const maxRise = Math.max(CHARACTER_PHYSICS_CONFIG.WALK_SUBSTEP_MAX_RISE_PX, opts.maxStep ?? 13);
    const maxDrop = CHARACTER_PHYSICS_CONFIG.WALK_SUBSTEP_MAX_DROP_PX;
    const walkClearance = CHARACTER_PHYSICS_CONFIG.WALK_FOOT_CLEARANCE_PX;
    const wallCutoff = Math.min(CHARACTER_PHYSICS_CONFIG.VERTICAL_WALL_ANGLE_RAD, slideAngle + 0.04);

    let remaining = Math.max(0, walkSpeed * dt);
    let movedAny = false;
    let steppedOffLedge = false;
    let substeps = 0;

    while (remaining > 0.05 && substeps < CHARACTER_PHYSICS_CONFIG.WALK_MAX_SUBSTEPS) {
      substeps++;
      const stepDx = Math.min(CHARACTER_PHYSICS_CONFIG.WALK_SUBSTEP_MAX_DX, remaining);
      const nextX = clamp(ch.x + dir * stepDx, margin, W - margin);
      const actualDx = Math.abs(nextX - ch.x);
      if (actualDx < 1e-4) break;

      const groundY = this.findSupportGroundY(nextX, ch.y, ch.hull, terrain, maxRise, maxDrop);
      if (groundY !== null) {
        if (this.findBlockingCharacter(nextX, groundY, ch, characters)) {
          break;
        }
        const rise = ch.y - groundY;
        if (rise > 0) {
          // Reject only genuinely vertical / overhanging walls (> ~83°)
          const stepAngle = Math.atan2(rise, actualDx);
          if (stepAngle > wallCutoff) {
            const sustained = this.measureForwardSustainedUphillAngle(ch, dir, terrain);
            if (sustained > wallCutoff) {
              break;
            }
          }
        }
        if (this.walkBodyBlocked(nextX, groundY, ch.hull, terrain, walkClearance)) {
          break;
        }
        ch.x = nextX;
        ch.y = groundY;
        ch.fallStartY = ch.y;
        movedAny = true;
        remaining -= Math.hypot(actualDx, rise);
      } else {
        // If terrain rises solidly straight ahead past maxRise, that's a completely vertical wall!
        if (terrain.isSolid(nextX, ch.y - maxRise * 0.5)) {
          break;
        }
        if (this.findBlockingCharacter(nextX, ch.y, ch, characters)) {
          break;
        }
        if (this.walkBodyBlocked(nextX, ch.y, ch.hull, terrain, walkClearance)) {
          break;
        }
        ch.x = nextX;
        ch.grounded = false;
        ch.vx = dir * walkSpeed * 0.75;
        ch.vy = 10;
        ch.fallStartY = ch.y;
        movedAny = true;
        steppedOffLedge = true;
        break;
      }
    }

    if (movedAny) {
      return steppedOffLedge
        ? { moved: true, biome, walkSpeed, moveScale, steppedOffLedge: true }
        : { moved: true, biome, walkSpeed, moveScale };
    }
    return { moved: false, biome };
  }

  /**
   * Advances airborne & grounded kinematics (gravity, swept wall/ceiling/landing collision,
   * knockback bounce, slippery slope slide-off, slope angle alignment, and water check).
   */
  stepCharacter(ch, dt, opts = {}) {
    const terrain = this.world.terrain;
    const characters = opts.characters || this.world.characters;
    const W = this.world.worldW;
    const wy = this.world.waterY;
    const grav = this.world.gravity;
    const maxStep = opts.maxStep ?? 13;

    const events = new CharacterStepEvents();

    if (!ch.grounded) {
      ch.vy += grav * dt;
      const drag =
        ch.isKnocked || ch.isTumbling
          ? CHARACTER_PHYSICS_CONFIG.AIR_DRAG_KNOCKED
          : CHARACTER_PHYSICS_CONFIG.AIR_DRAG_NORMAL;
      ch.vx *= Math.pow(drag, dt);

      const speed = Math.hypot(ch.vx, ch.vy);
      const steps = Math.max(1, Math.ceil((speed * dt) / 3));
      const subDt = dt / steps;

      for (let s = 0; s < steps; s++) {
        const nx = ch.x + ch.vx * subDt;
        const ny = ch.y + ch.vy * subDt;

        if (
          nx < CHARACTER_PHYSICS_CONFIG.WORLD_BOUNDS_MIN_X ||
          nx > W - CHARACTER_PHYSICS_CONFIG.WORLD_BOUNDS_MIN_X
        ) {
          ch.x = nx;
          if (
            nx < -CHARACTER_PHYSICS_CONFIG.WORLD_DROWN_MARGIN_X ||
            nx > W + CHARACTER_PHYSICS_CONFIG.WORLD_DROWN_MARGIN_X
          ) {
            events.drowned = true;
            return events;
          }
        } else {
          const skipHorizWall = (ch.launchGraceTimer || 0) > 0 && ch.vy < -40;
          const moveDir = ch.vx >= 0 ? 1 : -1;
          const risingBackflip = !!(ch.isBackflipping && !ch.isKnocked && ch.vy < 0);
          const isActiveJump = !ch.isKnocked && !ch.isTumbling && !ch.isRagdoll;
          const jumpBlockOpts = isActiveJump
            ? ch.vy < 0
              ? { jumpClearance: true }
              : { jumpLanding: true }
            : null;
          if (
            !skipHorizWall &&
            Math.abs(ch.vx) > 0.1 &&
            this.leadingEdgeHitsTerrain(nx, ch.y, moveDir, ch.hull, ch.facing, terrain, 6)
          ) {
            // While ascending in a backflip, glide cleanly up the ledge face without bouncing away
            // so preserved backwards momentum carries the character up and onto the ledge!
            if (!risingBackflip) {
              const wallSpeed = Math.abs(ch.vx);
              if (wallSpeed > events.impactSpeed) {
                events.hitWall = true;
                events.impactVx = ch.vx;
                events.impactVy = ch.vy;
                events.impactSpeed = wallSpeed;
                events.impactNormalX = -moveDir;
                events.impactNormalY = 0;
                events.fallDist = Math.max(events.fallDist, ch.y - (ch.fallStartY ?? ch.y));
              }
              ch.vx *= CHARACTER_PHYSICS_CONFIG.WALL_BOUNCE_RESTITUTION;
            }
          } else if (
            !ch.isKnocked &&
            this.findBlockingCharacter(nx, ch.y, ch, characters, jumpBlockOpts)
          ) {
            const sideHit = this.findBlockingCharacter(nx, ch.y, ch, characters, jumpBlockOpts);
            // While ascending in a jump or backflip next to another character, hold X without
            // zeroing horizontal velocity so preserved momentum carries the Scrap cleanly over!
            if (!(isActiveJump && ch.vy < 0)) {
              if (sideHit && (ch.isTumbling || ch.y - (ch.fallStartY ?? ch.y) >= 48)) {
                events.hitCharacter = sideHit;
                events.impactVx = ch.vx;
                events.impactVy = ch.vy;
                events.impactSpeed = Math.hypot(ch.vx, ch.vy);
                events.impactNormalX = ch.x < sideHit.x ? -1 : 1;
                events.impactNormalY = -0.3;
                events.fallDist = Math.max(events.fallDist, ch.y - (ch.fallStartY ?? ch.y));
              }
              ch.vx = 0;
            }
          } else {
            ch.x = nx;
          }
        }

        // Active jump landing atop another character: hop off gently without pushing them
        if (!ch.isKnocked && ch.vy >= 0) {
          const isActiveJumpDown = !ch.isTumbling && !ch.isRagdoll;
          const landingOpts = isActiveJumpDown ? { jumpLanding: true } : null;
          const hitBelow = this.findBlockingCharacter(ch.x, ny, ch, characters, landingOpts);
          if (hitBelow) {
            const dropDist = ch.y - (ch.fallStartY ?? ch.y);
            if (ch.isTumbling || dropDist >= 48) {
              events.hitCharacter = hitBelow;
              events.impactVx = ch.vx;
              events.impactVy = ch.vy;
              events.impactSpeed = Math.hypot(ch.vx, ch.vy);
              events.impactNormalX = ch.x < hitBelow.x ? -0.45 : 0.45;
              events.impactNormalY = -0.89;
              events.fallDist = Math.max(events.fallDist, dropDist);
            }
            let slideDir = ch.x < hitBelow.x ? -1 : ch.x > hitBelow.x ? 1 : -ch.facing;
            if (Math.abs(ch.x - hitBelow.x) < 12 && Math.abs(ch.vx) > 25) {
              slideDir = Math.sign(ch.vx);
            } else if (ch.isBackflipping && Math.abs(ch.x - hitBelow.x) < 12) {
              slideDir = Math.sign(ch.vx) || -ch.facing;
            }
            ch.vx = slideDir * CHARACTER_PHYSICS_CONFIG.HEAD_HOP_SPEED;
            ch.vy = -CHARACTER_PHYSICS_CONFIG.HEAD_HOP_SPEED;
            break;
          }
        }

        // Ceiling / overhang collision
        if (ch.vy < 0 && this.ceilingHitsTerrain(ch.x, ny, ch.hull, terrain)) {
          const ceilSpeed = Math.abs(ch.vy);
          if (ceilSpeed > events.impactSpeed) {
            events.hitCeiling = true;
            events.impactVx = ch.vx;
            events.impactVy = ch.vy;
            events.impactSpeed = ceilSpeed;
            events.impactNormalX = 0;
            events.impactNormalY = 1;
          }
          ch.vy = Math.abs(ch.vy) * 0.3;
        }

        // Foot landing across full stance width
        if (ch.vy >= 0 && (ch.launchGraceTimer || 0) <= 0 && this.feetTouchSolid(ch.x, ny, ch.hull, terrain)) {
          const preImpactVx = ch.vx;
          const preImpactVy = ch.vy;
          let landY = ny;
          let guard = 0;
          while (landY > 0 && guard < 24 && this.feetTouchSolid(ch.x, landY - 1, ch.hull, terrain)) {
            landY -= 1;
            guard++;
          }
          ch.y = landY;
          this.resolvePenetration(ch, terrain);

          const fallDist = ch.y - (ch.fallStartY ?? ch.y);
          const landBiome = terrain.getBiomeDefAt ? terrain.getBiomeDefAt(ch.x, ch.y + 4) : null;
          const landNormal = terrain.getSurfaceNormal(ch.x, ch.y);
          events.biome = landBiome;
          events.fallDist = fallDist;
          events.impactVx = preImpactVx;
          events.impactVy = preImpactVy;
          events.impactSpeed = Math.hypot(preImpactVx, preImpactVy);
          events.impactNormalX = landNormal.x;
          events.impactNormalY = landNormal.y;

          const landSlope = this.measureTrueSlopeAngle(ch, terrain);
          const absLandSlope = Math.abs(landSlope);
          const landDownDir = landSlope >= 0 ? 1 : -1;
          const { friction: landFriction, slideAngle, tumbleAngle } = this.getSlopeThresholds(landBiome);
          const bounceMult = landBiome?.bounceMult ?? 1.0;

          const blockedDownhill = !!this.findBlockingCharacter(
            ch.x + landDownDir * 10,
            ch.y,
            ch,
            characters
          );
          const tumbleCount = ch._slopeTumbleBounces || 0;

          if (ch.isKnocked && ch.vy > 185) {
            const n = terrain.getSurfaceNormal(ch.x, ch.y);
            const bounceRest = clamp(0.48 * bounceMult, 0.25, 0.72);
            const dotN = ch.vx * n.x + ch.vy * n.y;
            ch.vx = (ch.vx - 2 * dotN * n.x) * bounceRest;
            ch.vy = (ch.vy - 2 * dotN * n.y) * bounceRest;
            events.bounced = true;
            ch.fallStartY = ch.y;
            if (Math.abs(ch.vy) < 75) {
              if (absLandSlope > slideAngle) {
                ch.slideVx = landDownDir * Math.max(55, Math.abs(ch.vx) * 0.75);
                ch.isSliding = true;
              } else if (landFriction < 0.5) {
                ch.slideVx = ch.vx * (1 - landFriction) * 0.72;
                ch.isSliding = Math.abs(ch.slideVx) > 12;
              }
              ch.vx = 0;
              ch.vy = 0;
              ch.grounded = true;
              ch.isKnocked = false;
              ch.isTumbling = false;
              ch.isBackflipping = false;
            }
          } else if (
            absLandSlope > tumbleAngle &&
            tumbleCount < 10 &&
            !blockedDownhill
          ) {
            // Landing on an extremely steep cliff face -> cannot grip, deflect & tumble downhill!
            const n = terrain.getSurfaceNormal(ch.x, ch.y);
            const bounceRest = clamp(0.36 * bounceMult, 0.2, 0.56);
            const dotN = ch.vx * n.x + ch.vy * n.y;
            let rvx = (ch.vx - 2 * dotN * n.x) * bounceRest;
            let rvy = (ch.vy - 2 * dotN * n.y) * bounceRest;
            if (rvx * landDownDir < 95) rvx = landDownDir * Math.max(95, Math.abs(rvx) + 45);
            if (rvy > -25) rvy = -Math.max(42, Math.min(115, Math.abs(ch.vy) * 0.28 + 38));
            ch.x = clamp(ch.x + n.x * 2.5, 16, W - 16);
            ch.y -= 2.5;
            ch.vx = rvx;
            ch.vy = rvy;
            ch.grounded = false;
            ch.isSliding = false;
            ch.isTumbling = true;
            ch.isBackflipping = false;
            ch._slopeTumbleBounces = tumbleCount + 1;
            events.bounced = true;
            events.startedTumble = true;
            ch.fallStartY = ch.y;
          } else if (ch.isTumbling && ch.vy > 195 && tumbleCount < 10) {
            // Bouncing while already tumbling down a steep hill -> damp smoothly until flat ground!
            const n = terrain.getSurfaceNormal(ch.x, ch.y);
            const bounceRest = clamp(0.38 * bounceMult, 0.2, 0.55);
            const dotN = ch.vx * n.x + ch.vy * n.y;
            ch.vx = (ch.vx - 2 * dotN * n.x) * bounceRest;
            ch.vy = (ch.vy - 2 * dotN * n.y) * bounceRest;
            ch._slopeTumbleBounces = tumbleCount + 1;
            events.bounced = true;
            ch.fallStartY = ch.y;
            if (Math.abs(ch.vy) < 70) {
              ch.slideVx =
                absLandSlope > slideAngle
                  ? landDownDir * Math.max(55, Math.abs(ch.vx) * 0.85)
                  : ch.vx * (landFriction < 0.5 ? (1 - landFriction) * 0.7 : 0.4);
              ch.isSliding = Math.abs(ch.slideVx) > 12;
              ch.vx = 0;
              ch.vy = 0;
              ch.grounded = true;
              ch.isTumbling = false;
              ch.isBackflipping = false;
              events.landed = true;
            }
          } else {
            if (absLandSlope > slideAngle) {
              const downCarry = ch.vx * landDownDir > 0 ? Math.abs(ch.vx) * 0.65 : 0;
              ch.slideVx = landDownDir * Math.max(48, downCarry + (absLandSlope - slideAngle) * 110);
              ch.isSliding = true;
            } else if (landFriction < 0.5) {
              ch.slideVx = ch.vx * (1 - landFriction) * 0.65;
              ch.isSliding = Math.abs(ch.slideVx) > 12;
            } else if (ch.isTumbling && Math.abs(ch.vx) > 40) {
              ch.slideVx = ch.vx * 0.42;
              ch.isSliding = Math.abs(ch.slideVx) > 12;
            } else {
              ch.slideVx = 0;
              ch.isSliding = false;
            }
            ch.vx = 0;
            ch.vy = 0;
            ch.grounded = true;
            ch.isKnocked = false;
            ch.isTumbling = false;
            ch.isBackflipping = false;
            if (absLandSlope <= slideAngle) ch._slopeTumbleBounces = 0;
            events.landed = true;
          }
          break;
        } else {
          ch.y = ny;
        }
      }
    } else {
      const groundBiome = terrain?.getBiomeDefAt ? terrain.getBiomeDefAt(ch.x, ch.y + 4) : null;
      events.biome = groundBiome;

      const trueSlope = terrain ? this.measureTrueSlopeAngle(ch, terrain) : 0;
      const absSlope = Math.abs(trueSlope);
      const downhillDir = trueSlope >= 0 ? 1 : -1;
      const { friction, slideAngle, tumbleAngle } = this.getSlopeThresholds(groundBiome);
      const tooSteepForGrip = absSlope > slideAngle;
      const extremelySteep = absSlope > tumbleAngle;
      const fastSteepTrip = Math.abs(ch.slideVx || 0) > 165 && absSlope > slideAngle + 0.16;

      const blockedDownhill = !!this.findBlockingCharacter(
        ch.x + downhillDir * 10,
        ch.y,
        ch,
        characters
      );

      // Extremely steep slope or high-speed steep skid -> lose footing completely & tumble downhill!
      if (terrain && (extremelySteep || fastSteepTrip) && !blockedDownhill) {
        const n = terrain.getSurfaceNormal(ch.x, ch.y + 1);
        const launchSpeed = Math.max(
          105,
          Math.abs(ch.slideVx || 0) * 1.05 + Math.max(0, absSlope - slideAngle) * 155
        );
        const launchAng = Math.min(0.85, absSlope * 0.65);
        ch.grounded = false;
        ch.isSliding = false;
        ch.isTumbling = true;
        ch.isBackflipping = false;
        ch.x = clamp(ch.x + n.x * 2.5, 16, W - 16);
        ch.y -= 3;
        ch.vx = downhillDir * launchSpeed * Math.cos(launchAng) + n.x * 48;
        ch.vy = Math.max(15, launchSpeed * Math.sin(launchAng) * 0.45 - 30);
        ch.slideVx = 0;
        ch.fallStartY = ch.y;
        ch._slopeTumbleBounces = 0;
        events.startedTumble = true;
      } else {
        // Steep-slope traction loss & slippery surface (Snow/Ice, Glass) sliding physics!
        if (tooSteepForGrip) {
          const excess = Math.max(0.08, Math.sin(absSlope) - Math.sin(slideAngle) * 0.72);
          ch.slideVx = clamp((ch.slideVx || 0) + downhillDir * grav * excess * 0.95 * dt, -260, 260);
          ch.slideVx *= Math.exp(-0.45 * dt);
        } else if (Math.abs(ch.slideVx || 0) > 0.1) {
          if (!ch.isWalkingNow || friction >= 0.5) {
            const decel = friction < 0.5 ? 1.6 + friction * 9.0 : 4.6 + friction * 5.6;
            ch.slideVx *= Math.exp(-decel * dt);
            if (Math.abs(ch.slideVx) < 6) ch.slideVx = 0;
          }
        }

        if (Math.abs(ch.slideVx || 0) > 5 && (!ch.isWalkingNow || tooSteepForGrip)) {
          const margin = Math.max(24, Math.ceil(ch.hull.halfW + 4));
          const sx = clamp(ch.x + ch.slideVx * dt, margin, W - margin);
          const dropTrack = Math.max(16, Math.ceil(Math.abs(ch.slideVx * dt) * 2.6) + 14);
          const gy = this.findSupportGroundY(sx, ch.y, ch.hull, terrain, maxStep, dropTrack);
          const slideClearance = Math.max(CHARACTER_PHYSICS_CONFIG.WALK_FOOT_CLEARANCE_PX, maxStep + 2);
          if (
            gy !== null &&
            !this.findBlockingCharacter(sx, gy, ch, characters) &&
            !this.walkBodyBlocked(sx, gy, ch.hull, terrain, slideClearance)
          ) {
            ch.x = sx;
            ch.y = gy;
            ch.fallStartY = ch.y;
            ch.isSliding = Math.abs(ch.slideVx) > 12;
            events.sliding = ch.isSliding;
          } else if (
            gy === null &&
            !this.findBlockingCharacter(sx, ch.y, ch, characters) &&
            !this.walkBodyBlocked(sx, ch.y, ch.hull, terrain, slideClearance)
          ) {
            // Slid right off a cliff edge -> launch airborne (and tumble if sliding fast!)
            ch.x = sx;
            ch.grounded = false;
            ch.vx = ch.slideVx;
            ch.vy = 22;
            ch.isSliding = false;
            if (Math.abs(ch.vx) > 115) {
              ch.isTumbling = true;
              events.startedTumble = true;
            }
            ch.slideVx = 0;
            ch.fallStartY = ch.y;
          } else if (this.findBlockingCharacter(sx, gy ?? ch.y, ch, characters)) {
            ch.slideVx = 0;
            ch.isSliding = false;
          } else {
            ch.slideVx *= -0.2;
            if (Math.abs(ch.slideVx) < 8) {
              ch.slideVx = 0;
              ch.isSliding = false;
            }
          }
        } else {
          ch.isSliding = false;
          if (!tooSteepForGrip && Math.abs(ch.slideVx || 0) < 6) {
            ch._slopeTumbleBounces = 0;
          }
        }
      }

      if (ch.grounded && terrain) {
        if (
          !this.feetTouchSolid(ch.x, ch.y + 1, ch.hull, terrain) &&
          !this.feetTouchSolid(ch.x, ch.y + 2, ch.hull, terrain)
        ) {
          ch.grounded = false;
          ch.isSliding = false;
          ch.fallStartY = ch.y;
        } else {
          let guard = 0;
          while (ch.y > 40 && guard < 18 && this.feetTouchSolid(ch.x, ch.y - 1, ch.hull, terrain)) {
            ch.y -= 1;
            guard++;
          }
          this.resolvePenetration(ch, terrain);
        }
      }
    }

    if (ch.grounded && terrain) {
      const targetSlope = this.computeGroundSlopeAngle(ch, terrain);
      ch.groundAngle = (ch.groundAngle || 0) + (targetSlope - (ch.groundAngle || 0)) * Math.min(1, dt * 14);
    }

    if (ch.y >= wy + 10) {
      events.drowned = true;
    }

    return events;
  }

  /**
   * Inter-character collision resolution & elastic weapon-knockback domino physics!
   *  - Grounded non-knocked characters NEVER push each other.
   *  - When at least one character is weapon-knocked (`isKnocked === true`), full elastic
   *    momentum transfer pops the struck character airborne & emits an impact event!
   */
  resolveCharacterCollisions(characters, onDominoImpact = null) {
    const terrain = this.world.terrain;
    const W = this.world.worldW;
    const count = characters.length;

    for (let i = 0; i < count; i++) {
      const a = characters[i];
      if (!a.alive) continue;
      for (let j = i + 1; j < count; j++) {
        const b = characters[j];
        if (!b.alive) continue;

        const minSepX = (a.hull.halfW + b.hull.halfW) * 0.78;
        const dx = b.centerX - a.centerX;
        const absDx = Math.abs(dx);
        if (absDx >= minSepX) continue;

        const minSepY = (a.hull.height + b.hull.height) * 0.44;
        const dy = b.centerY - a.centerY;
        const absDy = Math.abs(dy);
        if (absDy >= minSepY) continue;

        const overlapX = minSepX - absDx;
        const overlapY = minSepY - absDy;
        const dirX = dx >= 0 ? 1 : -1;

        const aKnocked = !!(a.isKnocked || a.isTumbling || (a.isRagdoll && a.ragdollCanDomino));
        const bKnocked = !!(b.isKnocked || b.isTumbling || (b.isRagdoll && b.ragdollCanDomino));

        // Skip ragdoll-vs-ragdoll here: PhysicsWorld already solves their full articulated rigid bodies!
        if (a.isRagdoll && b.isRagdoll) continue;

        if (!aKnocked && !bKnocked) {
          // Neither is weapon-knocked or tumbling: never push grounded characters!
          if (a.isRagdoll || b.isRagdoll) continue;
          const jumper = !a.grounded && b.grounded ? a : a.grounded && !b.grounded ? b : null;
          const standing = jumper === a ? b : jumper === b ? a : null;
          if (!jumper || !standing) continue;

          // Let an actively jumping Scrap clear an adjacent Scrap smoothly on takeoff & ascent
          if (jumper.vy < 0) continue;
          if (
            !this.overlapsOtherCharacter(jumper.x, jumper.y, jumper, standing, { jumpLanding: true })
          ) {
            continue;
          }

          const jumpSepX =
            (jumper.hull.halfW + standing.hull.halfW) *
            CHARACTER_PHYSICS_CONFIG.JUMP_LAND_SEP_X_FACTOR;
          const jumpOverlapX = jumpSepX - Math.abs(jumper.centerX - standing.centerX);
          if (jumpOverlapX > 0) {
            const pushDir = jumper.centerX >= standing.centerX ? 1 : -1;
            const nx = jumper.x + pushDir * (jumpOverlapX + 1);
            if (!terrain || !terrain.isSolid(nx, jumper.y - 12)) jumper.x = nx;
          }
          continue;
        }

        // Elastic weapon-knockback domino collision
        const dist = Math.hypot(dx, dy) || 1;
        let nx = dx / dist;
        let ny = dy / dist;
        if (Math.abs(nx) < 0.25) {
          nx = dirX * 0.75;
          ny = ny < 0 ? -0.66 : 0.66;
        }

        const pushX = dirX * (overlapX * 0.52 + 1);
        const aTargetX = clamp(a.x - pushX, 20, W - 20);
        const bTargetX = clamp(b.x + pushX, 20, W - 20);
        if (!a.isRagdoll && (!terrain || !terrain.isSolid(aTargetX, a.y - 14))) a.x = aTargetX;
        if (!b.isRagdoll && (!terrain || !terrain.isSolid(bTargetX, b.y - 14))) b.x = bTargetX;

        if (!a.isRagdoll && !b.isRagdoll && overlapY < overlapX && a.grounded !== b.grounded) {
          if (!a.grounded && a.y > b.y - b.hull.height) a.y -= Math.min(8, overlapY * 0.5);
          if (!b.grounded && b.y > a.y - a.hull.height) b.y -= Math.min(8, overlapY * 0.5);
        }

        if ((a.characterCollisionCooldown || 0) > 0 && (b.characterCollisionCooldown || 0) > 0) continue;

        const rvx = b.vx - a.vx;
        const rvy = b.vy - a.vy;
        const relVn = rvx * nx + rvy * ny;

        if (relVn < -15) {
          const impactSpeed = -relVn;
          const restitution = 0.68;
          const jImp = (1 + restitution) * impactSpeed * 0.55;
          const impX = nx * jImp;
          const impY = ny * jImp;

          const striker = aKnocked && !bKnocked ? a : bKnocked && !aKnocked ? b : null;
          const victim = striker === a ? b : striker === b ? a : null;

          if (a.isRagdoll && a.ragdoll) {
            a.ragdoll.applyBlastVelocity(-impX * 0.55, -impY * 0.55, -dirX * 2.5);
          } else {
            a.vx -= impX;
            a.vy -= impY;
          }
          if (b.isRagdoll && b.ragdoll) {
            b.ragdoll.applyBlastVelocity(impX * 0.55, impY * 0.55, dirX * 2.5);
          } else {
            b.vx += impX;
            b.vy += impY;
          }

          const launchUp = Math.min(185, 95 + impactSpeed * 0.28);
          if (victim && !victim.isRagdoll) {
            if (victim.grounded) victim.y -= 5;
            victim.grounded = false;
            victim.isKnocked = true;
            victim.isBackflipping = false;
            victim.launchGraceTimer = 0.1;
            victim.vy = Math.min(victim.vy, -launchUp);
            victim.vx =
              Math.abs(victim.vx) < 95
                ? (victim === b ? dirX : -dirX) * Math.max(105, Math.abs(impX) + 55)
                : victim.vx;
            victim.fallStartY = victim.y;
          } else {
            if (!a.isRagdoll) a.vy = Math.min(a.vy, -80);
            if (!b.isRagdoll) b.vy = Math.min(b.vy, -80);
          }

          a.characterCollisionCooldown = 0.16;
          b.characterCollisionCooldown = 0.16;

          if (onDominoImpact) {
            onDominoImpact({
              a,
              b,
              striker,
              victim,
              impactSpeed,
              midX: (a.centerX + b.centerX) * 0.5,
              midY: (a.centerY + b.centerY) * 0.5,
            });
          }
        }
      }
    }
  }
}
