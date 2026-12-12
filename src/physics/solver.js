'use strict';

import { clamp, crossVV } from './math2d.js';
import { CAT_DEBRIS } from './body.js';

const SOLVER_PERF_CONFIG = Object.freeze({
  DEBRIS_REDUCED_ITERS: 4,
  HIGH_MANIFOLD_THRESHOLD: 14,
});

/**
 * Erin Catto / Box2D-style Sequential Impulse (Projected Gauss-Seidel) Solver.
 *
 * Features:
 *  - Persistent contact impulse caching (Warm Starting) across frames => rock-solid jitter-free stacking!
 *  - Coulomb static & dynamic friction cone (sticks cleanly on moderate slopes, slips smoothly on ice/glass!)
 *  - Restitution velocity threshold (crisp elastic bounces above threshold, zero micro-bounce when resting!)
 *  - Split Baumgarte / soft positional stabilization with penetration slop
 *  - Interleaved Joint constraint solving (RevoluteJoint & DistanceJoint for stable ragdolls!)
 */
export class SequentialImpulseSolver {
  constructor(opts = {}) {
    this.velocityIterations = opts.velocityIterations ?? 10;
    this.positionIterations = opts.positionIterations ?? 4;
    this.slop = opts.slop ?? 0.25;
    this.baumgarte = opts.baumgarte ?? 0.16;
    this.positionPercent = opts.positionPercent ?? 0.28;
    this.restitutionThreshold = opts.restitutionThreshold ?? 42;
    this.warmStartFactor = opts.warmStartFactor ?? 0.88;

    // Ping-pong numeric-keyed impulse caches (zero string allocations or per-step Map churn!)
    this.impulseCache = new Map();
    this._nextImpulseCache = new Map();
  }

  clearCache() {
    this.impulseCache.clear();
    this._nextImpulseCache.clear();
  }

  _contactKey(m, c) {
    // Exact 53-bit integer key safe for up to 1,000,000+ body IDs & 256 feature IDs
    return (m.bodyA.id * 1048576 + m.bodyB.id) * 512 + (c.featureId & 511);
  }

  solve(manifolds, joints, dt) {
    const invDt = dt > 1e-6 ? 1 / dt : 60;
    const nextCache = this._nextImpulseCache;
    nextCache.clear();
    const reduceDebrisIters = manifolds.length >= SOLVER_PERF_CONFIG.HIGH_MANIFOLD_THRESHOLD;

    // 1. Pre-step all contact manifolds (effective mass, restitution bias, warm start)
    for (let i = 0; i < manifolds.length; i++) {
      const m = manifolds[i];
      const a = m.bodyA;
      const b = m.bodyB;
      const nx = m.normalX;
      const ny = m.normalY;
      const tx = -ny;
      const ty = nx;

      m._tx = tx;
      m._ty = ty;
      m._isDebrisOnly =
        reduceDebrisIters &&
        ((a.category === CAT_DEBRIS || a.isStatic) && (b.category === CAT_DEBRIS || b.isStatic));

      for (let k = 0; k < m.contacts.length; k++) {
        const c = m.contacts[k];
        const rAx = c.x - a.x;
        const rAy = c.y - a.y;
        const rBx = c.x - b.x;
        const rBy = c.y - b.y;

        const rAxN = crossVV(rAx, rAy, nx, ny);
        const rBxN = crossVV(rBx, rBy, nx, ny);
        const kNormal =
          a.invMass +
          b.invMass +
          rAxN * rAxN * a.invInertia +
          rBxN * rBxN * b.invInertia;
        c.massNormal = kNormal > 1e-8 ? 1 / kNormal : 0;

        const rAxT = crossVV(rAx, rAy, tx, ty);
        const rBxT = crossVV(rBx, rBy, tx, ty);
        const kTangent =
          a.invMass +
          b.invMass +
          rAxT * rAxT * a.invInertia +
          rBxT * rBxT * b.invInertia;
        c.massTangent = kTangent > 1e-8 ? 1 / kTangent : 0;

        c.rAx = rAx;
        c.rAy = rAy;
        c.rBx = rBx;
        c.rBy = rBy;

        // Relative velocity at contact point before solving
        const vAx = a.vx - a.omega * rAy;
        const vAy = a.vy + a.omega * rAx;
        const vBx = b.vx - b.omega * rBy;
        const vBy = b.vy + b.omega * rBx;
        const relVn = (vBx - vAx) * nx + (vBy - vAy) * ny;

        // Restitution bias ONLY above threshold so stacked/resting bodies settle cleanly with ZERO micro-bounce!
        const bounceBias = -relVn > this.restitutionThreshold ? -m.restitution * relVn : 0;
        const baumgarteBias = (this.baumgarte * invDt) * Math.max(0, c.penetration - this.slop);
        c.bias = Math.max(bounceBias, baumgarteBias);
        c.impactSpeed = Math.max(0, -relVn);

        // Warm-start from previous frame's persistent contact impulse!
        const key = this._contactKey(m, c);
        const prev = this.impulseCache.get(key);
        if (prev && bounceBias === 0) {
          c.jn = prev.jn * this.warmStartFactor;
          c.jt = prev.jt * this.warmStartFactor;
          const px = nx * c.jn + tx * c.jt;
          const py = ny * c.jn + ty * c.jt;
          if (a.invMass > 0 && !a.sleeping) {
            a.vx -= px * a.invMass;
            a.vy -= py * a.invMass;
            a.omega -= crossVV(rAx, rAy, px, py) * a.invInertia;
          }
          if (b.invMass > 0 && !b.sleeping) {
            b.vx += px * b.invMass;
            b.vy += py * b.invMass;
            b.omega += crossVV(rBx, rBy, px, py) * b.invInertia;
          }
        } else {
          c.jn = 0;
          c.jt = 0;
        }
      }
    }

    // 2. Pre-step all active joints
    for (let i = 0; i < joints.length; i++) {
      const j = joints[i];
      if (!j.broken) j.preStep(dt);
    }

    // 3. Projected Gauss-Seidel Velocity Iterations (interleaving contacts & joints!)
    for (let iter = 0; iter < this.velocityIterations; iter++) {
      for (let i = 0; i < joints.length; i++) {
        const j = joints[i];
        if (!j.broken) j.solveVelocity(dt);
      }

      for (let i = 0; i < manifolds.length; i++) {
        const m = manifolds[i];
        if (m._isDebrisOnly && iter >= SOLVER_PERF_CONFIG.DEBRIS_REDUCED_ITERS) continue;
        const a = m.bodyA;
        const b = m.bodyB;
        const nx = m.normalX;
        const ny = m.normalY;
        const tx = m._tx;
        const ty = m._ty;

        for (let k = 0; k < m.contacts.length; k++) {
          const c = m.contacts[k];
          const rAx = c.rAx;
          const rAy = c.rAy;
          const rBx = c.rBx;
          const rBy = c.rBy;

          // --- Normal impulse ---
          let rvx = b.vx - b.omega * rBy - (a.vx - a.omega * rAy);
          let rvy = b.vy + b.omega * rBx - (a.vy + a.omega * rAx);
          const vn = rvx * nx + rvy * ny;

          let dJn = c.massNormal * (-vn + c.bias);
          const jnOld = c.jn;
          c.jn = Math.max(0, jnOld + dJn);
          dJn = c.jn - jnOld;

          if (dJn !== 0) {
            const px = nx * dJn;
            const py = ny * dJn;
            if (a.invMass > 0) {
              a.vx -= px * a.invMass;
              a.vy -= py * a.invMass;
              a.omega -= crossVV(rAx, rAy, px, py) * a.invInertia;
            }
            if (b.invMass > 0) {
              b.vx += px * b.invMass;
              b.vy += py * b.invMass;
              b.omega += crossVV(rBx, rBy, px, py) * b.invInertia;
            }
          }

          // --- Coulomb Static/Dynamic Friction tangent impulse ---
          rvx = b.vx - b.omega * rBy - (a.vx - a.omega * rAy);
          rvy = b.vy + b.omega * rBx - (a.vy + a.omega * rAx);
          const vt = rvx * tx + rvy * ty;

          let dJt = -vt * c.massTangent;
          const jtOld = c.jt;
          const maxStatic = m.staticFriction * c.jn;
          let jtNew = jtOld + dJt;
          if (Math.abs(jtNew) > maxStatic) {
            // Sliding: clamp to dynamic friction cone!
            const maxDyn = m.dynamicFriction * c.jn;
            jtNew = clamp(jtNew, -maxDyn, maxDyn);
          }
          c.jt = jtNew;
          dJt = c.jt - jtOld;

          if (dJt !== 0) {
            const px = tx * dJt;
            const py = ty * dJt;
            if (a.invMass > 0) {
              a.vx -= px * a.invMass;
              a.vy -= py * a.invMass;
              a.omega -= crossVV(rAx, rAy, px, py) * a.invInertia;
            }
            if (b.invMass > 0) {
              b.vx += px * b.invMass;
              b.vy += py * b.invMass;
              b.omega += crossVV(rBx, rBy, px, py) * b.invInertia;
            }
          }
        }
      }
    }

    // 4. Record persistent impulses for next frame's warm start & check breakable joints
    for (let i = 0; i < manifolds.length; i++) {
      const m = manifolds[i];
      for (let k = 0; k < m.contacts.length; k++) {
        const c = m.contacts[k];
        const key = this._contactKey(m, c);
        const existing = this.impulseCache.get(key);
        if (existing) {
          existing.jn = c.jn;
          existing.jt = c.jt;
          nextCache.set(key, existing);
        } else {
          nextCache.set(key, { jn: c.jn, jt: c.jt });
        }
      }
    }
    this._nextImpulseCache = this.impulseCache;
    this.impulseCache = nextCache;

    for (let i = 0; i < joints.length; i++) {
      const j = joints[i];
      if (!j.broken && j.postStep) j.postStep(dt);
    }
  }

  /**
   * Direct non-energetic positional projection pass to eliminate residual overlap
   * and enforce tight ragdoll joint anchors without injecting bounce energy!
   */
  solvePositions(manifolds, joints) {
    // 1. Single gentle contact position clamp (avoids over-correction popping in tall stacks!)
    for (let i = 0; i < manifolds.length; i++) {
      const m = manifolds[i];
      const a = m.bodyA;
      const b = m.bodyB;
      const totalInvMass = a.invMass + b.invMass;
      if (totalInvMass <= 0) continue;

      let maxPen = 0;
      for (let k = 0; k < m.contacts.length; k++) {
        if (m.contacts[k].penetration > maxPen) maxPen = m.contacts[k].penetration;
      }
      const corr = Math.min(4.0, Math.max(0, maxPen - this.slop) * this.positionPercent);
      if (corr <= 0.001) continue;

      const scale = corr / totalInvMass;
      const cx = m.normalX * scale;
      const cy = m.normalY * scale;

      if (a.invMass > 0 && !a.sleeping) {
        a.x -= cx * a.invMass;
        a.y -= cy * a.invMass;
      }
      if (b.invMass > 0 && !b.sleeping) {
        b.x += cx * b.invMass;
        b.y += cy * b.invMass;
      }
    }

    // 2. Multi-iteration non-energetic joint anchor stabilization for rock-solid ragdolls!
    for (let iter = 0; iter < this.positionIterations; iter++) {
      for (let i = 0; i < joints.length; i++) {
        const j = joints[i];
        if (!j.broken && j.solvePosition) j.solvePosition();
      }
    }
  }
}
