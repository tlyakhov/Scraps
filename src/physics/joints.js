'use strict';

import { clamp, crossVV, normalizeAngle, EPSILON } from './math2d.js';

let nextJointId = 1;

/**
 * 2D Revolute (Pin / Hinge) Joint Constraint solved inside the PGS Sequential Impulse solver.
 *
 * Supports:
 *  - Exact 2x2 block effective-mass point-to-point anchor constraint
 *  - Optional angular limits [lowerAngle, upperAngle] (relative to initial referenceAngle)
 *  - Optional angular spring/damper motor (for floppy/articulated ragdoll limbs!)
 *  - Optional breakForce (snaps cleanly under explosive impulses!)
 *  - Non-energetic positional anchor projection for rock-solid zero-drift ragdolls
 */
export class RevoluteJoint {
  constructor(bodyA, bodyB, opts = {}) {
    this.id = nextJointId++;
    this.type = 'revolute';
    this.bodyA = bodyA;
    this.bodyB = bodyB;

    if (opts.worldAnchor) {
      this.localAnchorA = bodyA.worldToLocal(opts.worldAnchor.x, opts.worldAnchor.y);
      this.localAnchorB = bodyB.worldToLocal(opts.worldAnchor.x, opts.worldAnchor.y);
    } else {
      this.localAnchorA = opts.localAnchorA ? { ...opts.localAnchorA } : { x: 0, y: 0 };
      this.localAnchorB = opts.localAnchorB ? { ...opts.localAnchorB } : { x: 0, y: 0 };
    }

    this.referenceAngle =
      opts.referenceAngle !== undefined
        ? opts.referenceAngle
        : normalizeAngle(bodyB.angle - bodyA.angle);

    this.enableLimit = opts.enableLimit !== undefined ? !!opts.enableLimit : (
      Number.isFinite(opts.lowerAngle) && Number.isFinite(opts.upperAngle)
    );
    this.lowerAngle = opts.lowerAngle ?? -Math.PI * 0.5;
    this.upperAngle = opts.upperAngle ?? Math.PI * 0.5;

    this.angularDamping = opts.angularDamping ?? 0.12;
    this.stiffness = opts.stiffness ?? 0; // Soft angular spring returning toward targetAngle
    this.targetAngle = opts.targetAngle ?? 0;
    this.breakForce = Number.isFinite(opts.breakForce) ? opts.breakForce : Infinity;
    this.onBreak = opts.onBreak || null;

    this.broken = false;
    this.px = 0;
    this.py = 0;
    this.limitImpulse = 0;
    this.lastReactionForce = 0;
  }

  getWorldAnchors() {
    return {
      a: this.bodyA.localToWorld(this.localAnchorA.x, this.localAnchorA.y),
      b: this.bodyB.localToWorld(this.localAnchorB.x, this.localAnchorB.y),
    };
  }

  getRelativeAngle() {
    return normalizeAngle(this.bodyB.angle - this.bodyA.angle - this.referenceAngle);
  }

  preStep(dt) {
    const a = this.bodyA;
    const b = this.bodyB;
    const invDt = dt > 1e-6 ? 1 / dt : 60;

    // World offset vectors from body centers to joint anchors
    this.rAx = this.localAnchorA.x * a.cos - this.localAnchorA.y * a.sin;
    this.rAy = this.localAnchorA.x * a.sin + this.localAnchorA.y * a.cos;
    this.rBx = this.localAnchorB.x * b.cos - this.localAnchorB.y * b.sin;
    this.rBy = this.localAnchorB.x * b.sin + this.localAnchorB.y * b.cos;

    // 2x2 K matrix = (invMassA + invMassB) * I + invIA * [rAy^2, -rAx*rAy; -rAx*rAy, rAx^2] + ...
    const invM = a.invMass + b.invMass;
    const k11 = invM + a.invInertia * this.rAy * this.rAy + b.invInertia * this.rBy * this.rBy;
    const k12 = -a.invInertia * this.rAx * this.rAy - b.invInertia * this.rBx * this.rBy;
    const k22 = invM + a.invInertia * this.rAx * this.rAx + b.invInertia * this.rBx * this.rBx;

    const det = k11 * k22 - k12 * k12;
    if (Math.abs(det) > EPSILON) {
      const invDet = 1 / det;
      this.m11 = k22 * invDet;
      this.m12 = -k12 * invDet;
      this.m22 = k11 * invDet;
    } else {
      this.m11 = 0;
      this.m12 = 0;
      this.m22 = 0;
    }

    // Soft Baumgarte anchor drift bias
    const errX = b.x + this.rBx - (a.x + this.rAx);
    const errY = b.y + this.rBy - (a.y + this.rAy);
    this.biasX = errX * 0.18 * invDt;
    this.biasY = errY * 0.18 * invDt;

    // Effective angular mass
    const invI = a.invInertia + b.invInertia;
    this.angMass = invI > EPSILON ? 1 / invI : 0;

    // Angular limit state
    this.limitState = 0; // 0 = inactive, -1 = at lower, +1 = at upper
    this.limitBias = 0;
    if (this.enableLimit && this.angMass > 0) {
      const rel = this.getRelativeAngle();
      if (rel <= this.lowerAngle) {
        this.limitState = -1;
        this.limitBias = (this.lowerAngle - rel) * 0.25 * invDt;
      } else if (rel >= this.upperAngle) {
        this.limitState = 1;
        this.limitBias = (this.upperAngle - rel) * 0.25 * invDt;
      } else {
        this.limitImpulse = 0;
      }
    }

    // Warm start anchor impulse
    const ws = 0.75;
    this.px *= ws;
    this.py *= ws;
    this.limitImpulse *= ws;

    if (!a.sleeping && !b.sleeping) {
      if (a.invMass > 0) {
        a.vx -= this.px * a.invMass;
        a.vy -= this.py * a.invMass;
        a.omega -= crossVV(this.rAx, this.rAy, this.px, this.py) * a.invInertia;
      }
      if (b.invMass > 0) {
        b.vx += this.px * b.invMass;
        b.vy += this.py * b.invMass;
        b.omega += crossVV(this.rBx, this.rBy, this.px, this.py) * b.invInertia;
      }
    } else {
      this.px = 0;
      this.py = 0;
      this.limitImpulse = 0;
    }

    // Apply soft joint angular spring & damping torque
    if (this.angMass > 0 && !(a.sleeping && b.sleeping)) {
      const relOmega = b.omega - a.omega;
      let springTorque = -relOmega * this.angularDamping * this.angMass;
      if (this.stiffness > 0) {
        const angErr = normalizeAngle(this.getRelativeAngle() - this.targetAngle);
        springTorque += -angErr * this.stiffness * this.angMass;
      }
      const angImp = springTorque * dt;
      a.omega -= angImp * a.invInertia;
      b.omega += angImp * b.invInertia;
    }
  }

  solveVelocity() {
    const a = this.bodyA;
    const b = this.bodyB;
    if (a.sleeping && b.sleeping) return;

    // 1. Solve 2D point-to-point anchor constraint
    const cdotX = b.vx - b.omega * this.rBy - (a.vx - a.omega * this.rAy);
    const cdotY = b.vy + b.omega * this.rBx - (a.vy + a.omega * this.rAx);

    const rhsX = -(cdotX + this.biasX);
    const rhsY = -(cdotY + this.biasY);

    const jx = this.m11 * rhsX + this.m12 * rhsY;
    const jy = this.m12 * rhsX + this.m22 * rhsY;

    this.px += jx;
    this.py += jy;

    if (a.invMass > 0) {
      a.vx -= jx * a.invMass;
      a.vy -= jy * a.invMass;
      a.omega -= crossVV(this.rAx, this.rAy, jx, jy) * a.invInertia;
    }
    if (b.invMass > 0) {
      b.vx += jx * b.invMass;
      b.vy += jy * b.invMass;
      b.omega += crossVV(this.rBx, this.rBy, jx, jy) * b.invInertia;
    }

    // 2. Solve angular limits if active
    if (this.limitState !== 0 && this.angMass > 0) {
      const relOmega = b.omega - a.omega;
      const dImp = this.angMass * (this.limitBias - relOmega);
      const oldImp = this.limitImpulse;
      if (this.limitState === -1) {
        // Must push angle positively (upward from lowerAngle)
        this.limitImpulse = Math.max(0, oldImp + dImp);
      } else {
        // Must push angle negatively (downward from upperAngle)
        this.limitImpulse = Math.min(0, oldImp + dImp);
      }
      const applied = this.limitImpulse - oldImp;
      a.omega -= applied * a.invInertia;
      b.omega += applied * b.invInertia;
    }
  }

  solvePosition() {
    const a = this.bodyA;
    const b = this.bodyB;
    if (a.sleeping && b.sleeping) return;

    // 1. Clamp positional angular limit FIRST so cos/sin reflect the limited orientation
    if (this.enableLimit && a.invInertia + b.invInertia > EPSILON) {
      const rel = this.getRelativeAngle();
      let angErr = 0;
      if (rel < this.lowerAngle) angErr = this.lowerAngle - rel;
      else if (rel > this.upperAngle) angErr = this.upperAngle - rel;

      if (Math.abs(angErr) > 0.01) {
        const totalInvI = a.invInertia + b.invInertia;
        const corr = (clamp(angErr, -0.35, 0.35) * 0.5) / totalInvI;
        if (a.invInertia > 0 && !a.sleeping) a.setAngle(a.angle - corr * a.invInertia);
        if (b.invInertia > 0 && !b.sleeping) b.setAngle(b.angle + corr * b.invInertia);
      }
    }

    // 2. Project linear anchor error cleanly after angles are finalized
    const rAx = this.localAnchorA.x * a.cos - this.localAnchorA.y * a.sin;
    const rAy = this.localAnchorA.x * a.sin + this.localAnchorA.y * a.cos;
    const rBx = this.localAnchorB.x * b.cos - this.localAnchorB.y * b.sin;
    const rBy = this.localAnchorB.x * b.sin + this.localAnchorB.y * b.cos;

    const errX = b.x + rBx - (a.x + rAx);
    const errY = b.y + rBy - (a.y + rAy);
    const errLen = Math.hypot(errX, errY);
    if (errLen > 0.1) {
      const totalInvM = a.invMass + b.invMass;
      if (totalInvM > 0) {
        const corr = 0.65 / totalInvM;
        if (a.invMass > 0 && !a.sleeping) {
          a.x += errX * a.invMass * corr;
          a.y += errY * a.invMass * corr;
        }
        if (b.invMass > 0 && !b.sleeping) {
          b.x -= errX * b.invMass * corr;
          b.y -= errY * b.invMass * corr;
        }
      }
    }
  }

  postStep(dt) {
    const invDt = dt > 1e-6 ? 1 / dt : 60;
    this.lastReactionForce = Math.hypot(this.px, this.py) * invDt;
    if (Number.isFinite(this.breakForce) && this.lastReactionForce > this.breakForce) {
      this.broken = true;
      this.bodyA.wake();
      this.bodyB.wake();
      if (this.onBreak) this.onBreak(this);
    }
  }
}

/**
 * 2D Distance (Rod / Spring-Damper) Joint Constraint.
 */
export class DistanceJoint {
  constructor(bodyA, bodyB, opts = {}) {
    this.id = nextJointId++;
    this.type = 'distance';
    this.bodyA = bodyA;
    this.bodyB = bodyB;
    this.localAnchorA = opts.localAnchorA ? { ...opts.localAnchorA } : { x: 0, y: 0 };
    this.localAnchorB = opts.localAnchorB ? { ...opts.localAnchorB } : { x: 0, y: 0 };

    const wa = bodyA.localToWorld(this.localAnchorA.x, this.localAnchorA.y);
    const wb = bodyB.localToWorld(this.localAnchorB.x, this.localAnchorB.y);
    this.length = Number.isFinite(opts.length)
      ? Math.max(0, opts.length)
      : Math.hypot(wb.x - wa.x, wb.y - wa.y);

    this.stiffness = opts.stiffness ?? 0; // 0 = rigid rod; >0 = spring frequency-like compliance
    this.damping = opts.damping ?? 0.2;
    this.breakForce = Number.isFinite(opts.breakForce) ? opts.breakForce : Infinity;
    this.onBreak = opts.onBreak || null;
    this.broken = false;
    this.impulse = 0;
    this.lastReactionForce = 0;
  }

  preStep(dt) {
    const a = this.bodyA;
    const b = this.bodyB;
    const invDt = dt > 1e-6 ? 1 / dt : 60;

    this.rAx = this.localAnchorA.x * a.cos - this.localAnchorA.y * a.sin;
    this.rAy = this.localAnchorA.x * a.sin + this.localAnchorA.y * a.cos;
    this.rBx = this.localAnchorB.x * b.cos - this.localAnchorB.y * b.sin;
    this.rBy = this.localAnchorB.x * b.sin + this.localAnchorB.y * b.cos;

    const dx = b.x + this.rBx - (a.x + this.rAx);
    const dy = b.y + this.rBy - (a.y + this.rAy);
    const dist = Math.hypot(dx, dy);
    this.nx = dist > EPSILON ? dx / dist : 1;
    this.ny = dist > EPSILON ? dy / dist : 0;

    const rAxN = crossVV(this.rAx, this.rAy, this.nx, this.ny);
    const rBxN = crossVV(this.rBx, this.rBy, this.nx, this.ny);
    const k = a.invMass + b.invMass + rAxN * rAxN * a.invInertia + rBxN * rBxN * b.invInertia;
    this.effMass = k > EPSILON ? 1 / k : 0;

    const C = dist - this.length;
    const beta = this.stiffness > 0 ? clamp(this.stiffness * dt, 0.05, 0.35) : 0.22;
    this.bias = C * beta * invDt;
    this.impulse *= 0.7;

    if (this.impulse !== 0 && !(a.sleeping && b.sleeping)) {
      const px = this.nx * this.impulse;
      const py = this.ny * this.impulse;
      if (a.invMass > 0) {
        a.vx -= px * a.invMass;
        a.vy -= py * a.invMass;
        a.omega -= crossVV(this.rAx, this.rAy, px, py) * a.invInertia;
      }
      if (b.invMass > 0) {
        b.vx += px * b.invMass;
        b.vy += py * b.invMass;
        b.omega += crossVV(this.rBx, this.rBy, px, py) * b.invInertia;
      }
    }
  }

  solveVelocity() {
    const a = this.bodyA;
    const b = this.bodyB;
    if ((a.sleeping && b.sleeping) || this.effMass === 0) return;

    const rvx = b.vx - b.omega * this.rBy - (a.vx - a.omega * this.rAy);
    const rvy = b.vy + b.omega * this.rBx - (a.vy + a.omega * this.rAx);
    const vn = rvx * this.nx + rvy * this.ny;

    const j = this.effMass * -(vn + this.bias);
    this.impulse += j;
    const px = this.nx * j;
    const py = this.ny * j;

    if (a.invMass > 0) {
      a.vx -= px * a.invMass;
      a.vy -= py * a.invMass;
      a.omega -= crossVV(this.rAx, this.rAy, px, py) * a.invInertia;
    }
    if (b.invMass > 0) {
      b.vx += px * b.invMass;
      b.vy += py * b.invMass;
      b.omega += crossVV(this.rBx, this.rBy, px, py) * b.invInertia;
    }
  }

  solvePosition() {
    const a = this.bodyA;
    const b = this.bodyB;
    if (a.sleeping && b.sleeping) return;

    const wa = a.localToWorld(this.localAnchorA.x, this.localAnchorA.y);
    const wb = b.localToWorld(this.localAnchorB.x, this.localAnchorB.y);
    const dx = wb.x - wa.x;
    const dy = wb.y - wa.y;
    const dist = Math.hypot(dx, dy);
    const err = dist - this.length;
    if (Math.abs(err) < 0.2 || dist < EPSILON) return;

    const totalInvM = a.invMass + b.invMass;
    if (totalInvM <= 0) return;
    const nx = dx / dist;
    const ny = dy / dist;
    const corr = (err * 0.45) / totalInvM;
    if (a.invMass > 0) {
      a.x += nx * a.invMass * corr;
      a.y += ny * a.invMass * corr;
    }
    if (b.invMass > 0) {
      b.x -= nx * b.invMass * corr;
      b.y -= ny * b.invMass * corr;
    }
  }

  postStep(dt) {
    const invDt = dt > 1e-6 ? 1 / dt : 60;
    this.lastReactionForce = Math.abs(this.impulse) * invDt;
    if (Number.isFinite(this.breakForce) && this.lastReactionForce > this.breakForce) {
      this.broken = true;
      this.bodyA.wake();
      this.bodyB.wake();
      if (this.onBreak) this.onBreak(this);
    }
  }
}
