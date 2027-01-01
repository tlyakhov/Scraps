'use strict';

import { CircleShape } from './shapes.js';
import { EPSILON, crossVV } from './math2d.js';
import { lerp, lerpAngle } from './timestep.js';
import { createFlagBits, defineBitmaskAccessors } from '../core/bitmask.js';

export const CAT_TERRAIN = 1 << 0;
export const CAT_CHARACTER = 1 << 1;
export const CAT_DEBRIS = 1 << 2;
export const CAT_RAGDOLL = 1 << 3;
export const CAT_PROJECTILE = 1 << 4;
export const CAT_MINE = 1 << 5;
export const CAT_WALKER = 1 << 6;
export const CAT_ALL = 0xffffffff;

/**
 * 12-bit state/configuration bitmask for `RigidBody`.
 * Replaces 12 separate boolean properties per body with one 32-bit integer (`body.flags`)
 * so inner physics loops can test multiple states with a single bitwise AND.
 */
const BODY_FLAG_BITS = createFlagBits([
  'STATIC',
  'KINEMATIC',
  'FIXED_ROTATION',
  'SENSOR',
  'BULLET',
  'COLLIDE_TERRAIN',
  'RESPOND_TO_WATER',
  'ALLOW_SLEEP',
  'SLEEPING',
  'GROUNDED',
  'IN_WATER',
  'WAS_IN_WATER',
]);

export const BODY_FLAGS = Object.freeze({
  ...BODY_FLAG_BITS,
  STATIC_OR_KINEMATIC: BODY_FLAG_BITS.STATIC | BODY_FLAG_BITS.KINEMATIC,
  SKIP_INTEGRATE:
    BODY_FLAG_BITS.STATIC | BODY_FLAG_BITS.KINEMATIC | BODY_FLAG_BITS.SLEEPING | BODY_FLAG_BITS.BULLET,
  SKIP_SLEEP_EVAL: BODY_FLAG_BITS.STATIC | BODY_FLAG_BITS.KINEMATIC | BODY_FLAG_BITS.BULLET,
});

let nextBodyId = 1;

/**
 * Full 2D Rigid Body supporting linear & rotational dynamics, material properties
 * (restitution, static/dynamic friction, damping, buoyancy), collision filtering,
 * CCD bullet mode, multi-point terrain interaction, and jitter-free sleeping.
 */
export class RigidBody {
  constructor(opts = {}) {
    this.id = nextBodyId++;
    this.label = opts.label || '';
    this.userData = opts.userData || null;

    this.shape = opts.shape || new CircleShape(opts.radius || 10);

    // Transform (current & previous fixed-step state for render interpolation)
    this.x = opts.x ?? 0;
    this.y = opts.y ?? 0;
    this.angle = opts.angle ?? 0;
    this.prevX = this.x;
    this.prevY = this.y;
    this.prevAngle = this.angle;
    this.cos = Math.cos(this.angle);
    this.sin = Math.sin(this.angle);

    // Velocities
    this.vx = opts.vx ?? 0;
    this.vy = opts.vy ?? 0;
    this.omega = opts.omega ?? 0;

    // Force & torque accumulators (cleared each substep)
    this.fx = 0;
    this.fy = 0;
    this.torque = 0;

    // Packed 12-bit body type, collision, sleep, and live simulation state bitmask
    let flags = 0;
    if (opts.isStatic) flags |= BODY_FLAGS.STATIC;
    if (opts.isKinematic) flags |= BODY_FLAGS.KINEMATIC;
    if (opts.fixedRotation) flags |= BODY_FLAGS.FIXED_ROTATION;
    if (opts.isSensor) flags |= BODY_FLAGS.SENSOR;
    if (opts.bullet) flags |= BODY_FLAGS.BULLET; // Swept CCD sub-stepping against terrain & fast targets
    if (opts.collideTerrain !== undefined ? opts.collideTerrain : !(flags & BODY_FLAGS.STATIC)) {
      flags |= BODY_FLAGS.COLLIDE_TERRAIN;
    }
    if (opts.respondToWater !== undefined ? opts.respondToWater : true) {
      flags |= BODY_FLAGS.RESPOND_TO_WATER;
    }
    if (opts.allowSleep !== undefined ? opts.allowSleep : (flags & BODY_FLAGS.STATIC_OR_KINEMATIC) === 0) {
      flags |= BODY_FLAGS.ALLOW_SLEEP;
    }
    this.flags = flags;

    if ((this.flags & BODY_FLAGS.STATIC_OR_KINEMATIC) !== 0) {
      this.mass = 0;
      this.invMass = 0;
      this.inertia = 0;
      this.invInertia = 0;
    } else {
      const m = Number.isFinite(opts.mass) ? Math.max(0.05, opts.mass) : 1.0;
      this.mass = m;
      this.invMass = 1 / m;
      if ((this.flags & BODY_FLAGS.FIXED_ROTATION) !== 0) {
        this.inertia = 0;
        this.invInertia = 0;
      } else {
        const iner = Number.isFinite(opts.inertia)
          ? Math.max(1, opts.inertia)
          : Math.max(1, this.shape.computeInertia(m));
        this.inertia = iner;
        this.invInertia = 1 / iner;
      }
    }

    // Material & environment response
    this.restitution = opts.restitution ?? 0.35;
    this.staticFriction = opts.staticFriction ?? 0.6;
    this.dynamicFriction = opts.dynamicFriction ?? 0.45;
    this.linearDamping = opts.linearDamping ?? 0.08;
    this.angularDamping = opts.angularDamping ?? 0.25;
    // Visual rolling radius for no-slip angular velocity coupling (omega = v_t / rollRadius)
    this.rollRadius = Number.isFinite(opts.rollRadius) && opts.rollRadius > 0
      ? opts.rollRadius
      : this.shape.boundingRadius;
    this.gravityScale = opts.gravityScale ?? 1.0;
    this.windScale = opts.windScale ?? 0.0;
    this.waterDrag = opts.waterDrag ?? 4.8;
    this.waterSinkSpeed = opts.waterSinkSpeed ?? 26;
    this.waterFlutter = opts.waterFlutter ?? 0;
    this.waterPhase = opts.waterPhase ?? Math.random() * Math.PI * 2;

    // Collision filtering
    this.category = opts.category ?? CAT_DEBRIS;
    this.mask = opts.mask ?? CAT_ALL;
    this.groupIndex = opts.groupIndex ?? 0; // Same negative groupIndex => no collision between members

    // Sleeping for rock-solid zero-jitter stacks
    this.sleepTime = 0;

    // Live simulation telemetry
    this.groundNormalX = 0;
    this.groundNormalY = -1;
    this.groundBiome = null;
    this.lastImpactSpeed = 0;
    this.age = 0;

    // Optional gameplay callbacks
    this.onTerrainContact = opts.onTerrainContact || null;
    this.onBodyContact = opts.onBodyContact || null;
    this.onWaterEnter = opts.onWaterEnter || null;

    // Cached world AABB
    this.aabb = { minX: 0, minY: 0, maxX: 0, maxY: 0 };
    this.updateAABB();
  }

  /**
   * Snapshots current transform as the previous fixed-step state prior to integration.
   */
  capturePreviousState() {
    this.prevX = this.x;
    this.prevY = this.y;
    this.prevAngle = this.angle;
  }

  /**
   * Returns the render-interpolated transform between the previous and current fixed ticks.
   */
  getInterpolatedTransform(alpha = 1) {
    const a = alpha <= 0 ? 0 : alpha >= 1 ? 1 : alpha;
    return {
      x: lerp(this.prevX, this.x, a),
      y: lerp(this.prevY, this.y, a),
      angle: lerpAngle(this.prevAngle, this.angle, a),
    };
  }

  setPosition(x, y, syncPrevious = false) {
    this.x = x;
    this.y = y;
    if (syncPrevious) {
      this.prevX = x;
      this.prevY = y;
    }
    this.updateAABB();
  }

  setAngle(angle, syncPrevious = false) {
    this.angle = angle;
    if (syncPrevious) {
      this.prevAngle = angle;
    }
    this.cos = Math.cos(angle);
    this.sin = Math.sin(angle);
    this.updateAABB();
  }

  setVelocity(vx, vy) {
    this.vx = vx;
    this.vy = vy;
    if (Math.hypot(vx, vy) > 1e-3) this.wake();
  }

  updateAABB() {
    this.cos = Math.cos(this.angle);
    this.sin = Math.sin(this.angle);
    this.shape.computeAABB(this.x, this.y, this.cos, this.sin, this.aabb);
    return this.aabb;
  }

  localToWorld(lx, ly) {
    return {
      x: this.x + lx * this.cos - ly * this.sin,
      y: this.y + lx * this.sin + ly * this.cos,
    };
  }

  worldToLocal(wx, wy) {
    const dx = wx - this.x;
    const dy = wy - this.y;
    return {
      x: dx * this.cos + dy * this.sin,
      y: -dx * this.sin + dy * this.cos,
    };
  }

  applyForce(fx, fy) {
    if (this.invMass === 0) return;
    this.wake();
    this.fx += fx;
    this.fy += fy;
  }

  applyForceAtPoint(fx, fy, wx, wy) {
    if (this.invMass === 0) return;
    this.wake();
    this.fx += fx;
    this.fy += fy;
    if (this.invInertia > 0) {
      this.torque += crossVV(wx - this.x, wy - this.y, fx, fy);
    }
  }

  applyTorque(t) {
    if (this.invInertia === 0) return;
    this.wake();
    this.torque += t;
  }

  applyImpulse(jx, jy) {
    if (this.invMass === 0) return;
    this.wake();
    this.vx += jx * this.invMass;
    this.vy += jy * this.invMass;
  }

  applyImpulseAtPoint(jx, jy, wx, wy) {
    if (this.invMass === 0) return;
    this.wake();
    this.vx += jx * this.invMass;
    this.vy += jy * this.invMass;
    if (this.invInertia > 0) {
      this.omega += crossVV(wx - this.x, wy - this.y, jx, jy) * this.invInertia;
    }
  }

  wake() {
    if ((this.flags & BODY_FLAGS.SLEEPING) !== 0) {
      this.flags &= ~BODY_FLAGS.SLEEPING;
      this.sleepTime = 0;
    }
  }

  sleep() {
    if ((this.flags & (BODY_FLAGS.ALLOW_SLEEP | BODY_FLAGS.STATIC)) !== BODY_FLAGS.ALLOW_SLEEP) return;
    this.flags |= BODY_FLAGS.SLEEPING;
    this.vx = 0;
    this.vy = 0;
    this.omega = 0;
    this.fx = 0;
    this.fy = 0;
    this.torque = 0;
  }

  canCollideWith(other) {
    if (!other || other === this) return false;
    if (this.invMass === 0 && other.invMass === 0) return false;
    if (this.groupIndex !== 0 && this.groupIndex === other.groupIndex) {
      return this.groupIndex > 0;
    }
    return (this.mask & other.category) !== 0 && (other.mask & this.category) !== 0;
  }

  getVelocityAtWorldPoint(wx, wy) {
    const rx = wx - this.x;
    const ry = wy - this.y;
    return {
      x: this.vx - this.omega * ry,
      y: this.vy + this.omega * rx,
    };
  }

  getKineticEnergy() {
    if (this.invMass === 0) return 0;
    return 0.5 * this.mass * (this.vx * this.vx + this.vy * this.vy) + 0.5 * this.inertia * this.omega * this.omega;
  }

  clearForces() {
    this.fx = 0;
    this.fy = 0;
    this.torque = 0;
  }
}

defineBitmaskAccessors(RigidBody.prototype, 'flags', {
  isStatic: BODY_FLAGS.STATIC,
  isKinematic: BODY_FLAGS.KINEMATIC,
  fixedRotation: BODY_FLAGS.FIXED_ROTATION,
  isSensor: BODY_FLAGS.SENSOR,
  bullet: BODY_FLAGS.BULLET,
  collideTerrain: BODY_FLAGS.COLLIDE_TERRAIN,
  respondToWater: BODY_FLAGS.RESPOND_TO_WATER,
  allowSleep: BODY_FLAGS.ALLOW_SLEEP,
  sleeping: BODY_FLAGS.SLEEPING,
  grounded: BODY_FLAGS.GROUNDED,
  inWater: BODY_FLAGS.IN_WATER,
  wasInWater: BODY_FLAGS.WAS_IN_WATER,
});

export function resetBodyIdCounter() {
  nextBodyId = 1;
}
