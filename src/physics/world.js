'use strict';

import { RigidBody, BODY_FLAGS, CAT_TERRAIN, CAT_ALL } from './body.js';
import { CircleShape, SHAPE_CIRCLE } from './shapes.js';
import { SpatialHashGrid } from './broadphase.js';
import { collideBodies, collideBodyWithTerrain } from './narrowphase.js';
import { SequentialImpulseSolver } from './solver.js';
import { CharacterController } from './character.js';
import { clamp, EPSILON } from './math2d.js';
import { FIXED_TIMESTEP_DT, MAX_FRAME_TIME_SEC, MAX_SUBSTEPS_PER_FRAME } from './timestep.js';

/**
 * Custom 2D Physics Simulation Engine for Scraps.
 *
 * Unified fixed-timestep simulation combining:
 *  - Uniform Spatial Hash Grid broadphase (O(N) pair generation & radius/AABB queries)
 *  - Exact 2D narrowphase (Circle, OBB Box, Capsule, ConvexPolygon via SAT + 2-point clipping)
 *  - Continuous Signed-Distance-Field (SDF) Terrain contacts with biome friction & bounce
 *  - Swept Continuous Collision Detection (CCD) for fast projectiles (`bullet: true`)
 *  - Erin Catto / Box2D-style Sequential Impulse (PGS) solver with warm starting,
 *    Coulomb static/dynamic friction, restitution thresholds, & zero-jitter stacking
 *  - Revolute & Distance joint constraints for articulated & breakable Ragdoll simulation
 *  - Underwater fluid drag, sinking buoyancy & paper-flutter dynamics
 *  - Integrated Art-Hull Character Controller for Scraps locomotion & domino knockback
 */
export class PhysicsWorld {
  constructor(opts = {}) {
    this.gravity = opts.gravity ?? 520;
    this.wind = opts.wind ?? 0;
    this.worldW = opts.worldW ?? 2880;
    this.worldH = opts.worldH ?? 1280;
    this.waterY = opts.waterY ?? 1132;
    this.terrain = opts.terrain || null;

    this.fixedDt = opts.fixedDt ?? FIXED_TIMESTEP_DT;
    this.maxFrameTime = opts.maxFrameTime ?? MAX_FRAME_TIME_SEC;
    this.maxSubSteps = opts.maxSubSteps ?? MAX_SUBSTEPS_PER_FRAME;
    this.accumulator = 0;
    this.alpha = 0;
    this.simTime = 0;

    // Sleeping thresholds tuned for rock-solid jitter-free stacking
    this.sleepLinearThreshold = opts.sleepLinearThreshold ?? 14;
    this.sleepAngularThreshold = opts.sleepAngularThreshold ?? 0.45;
    this.sleepTimeThreshold = opts.sleepTimeThreshold ?? 0.55;

    this.bodies = [];
    this.joints = [];
    this.characters = [];

    this.broadphase = new SpatialHashGrid(opts.cellSize ?? 72);
    this.solver = new SequentialImpulseSolver({
      velocityIterations: opts.velocityIterations ?? 10,
      positionIterations: opts.positionIterations ?? 4,
      slop: opts.slop ?? 0.3,
      baumgarte: opts.baumgarte ?? 0.22,
      restitutionThreshold: opts.restitutionThreshold ?? 42,
    });
    this.characterController = new CharacterController(this);

    // Static virtual proxy body representing the continuous destructible terrain
    this.terrainBody = new RigidBody({
      label: '__terrain__',
      isStatic: true,
      category: CAT_TERRAIN,
      mask: CAT_ALL,
      collideTerrain: false,
      allowSleep: false,
      shape: new CircleShape(1),
    });

    this.lastManifoldCount = 0;
  }

  setTerrain(terrain) {
    this.terrain = terrain;
    if (terrain) {
      if (Number.isFinite(terrain.width)) this.worldW = terrain.width;
      if (Number.isFinite(terrain.height)) this.worldH = terrain.height;
      if (Number.isFinite(terrain.waterY)) this.waterY = terrain.waterY;
    }
  }

  setGravity(g) {
    this.gravity = g;
  }

  setWind(w) {
    this.wind = w;
  }

  setWaterY(y) {
    this.waterY = y;
  }

  addBody(body) {
    if (!this.bodies.includes(body)) {
      this.bodies.push(body);
    }
    return body;
  }

  removeBody(body) {
    const idx = this.bodies.indexOf(body);
    if (idx !== -1) this.bodies.splice(idx, 1);
  }

  addJoint(joint) {
    if (!this.joints.includes(joint)) {
      this.joints.push(joint);
    }
    return joint;
  }

  removeJoint(joint) {
    const idx = this.joints.indexOf(joint);
    if (idx !== -1) this.joints.splice(idx, 1);
  }

  registerCharacter(ch) {
    if (!this.characters.includes(ch)) {
      this.characters.push(ch);
    }
    return ch;
  }

  unregisterCharacter(ch) {
    const idx = this.characters.indexOf(ch);
    if (idx !== -1) this.characters.splice(idx, 1);
  }

  /**
   * Advances the physics simulation using Glenn Fiedler's fixed-timestep accumulator
   * and updates `this.alpha = accumulator / fixedDt` for smooth render interpolation.
   */
  step(dt) {
    const clampedDt = Math.min(this.maxFrameTime, Math.max(0, dt));
    this.accumulator += clampedDt;

    let steps = 0;
    while (this.accumulator >= this.fixedDt - 1e-9 && steps < this.maxSubSteps) {
      this.stepFixed(this.fixedDt);
      this.accumulator = Math.max(0, this.accumulator - this.fixedDt);
      steps++;
    }
    if (steps >= this.maxSubSteps && this.accumulator > this.fixedDt) {
      this.accumulator = this.accumulator % this.fixedDt;
    }
    this.alpha = clamp(this.accumulator / this.fixedDt, 0, 1);
    return steps;
  }

  /**
   * Executes one exact deterministic fixed physics substep of duration `dt`.
   */
  stepFixed(dt) {
    this.simTime += dt;
    const terrain = this.terrain;
    const wy = this.waterY;

    // Capture previous transforms for every rigid body before integration (Fix Your Timestep!)
    for (let i = 0; i < this.bodies.length; i++) {
      this.bodies[i].capturePreviousState();
    }

    // 0. Propagate wakeup across active joints & check crater-carved ground beneath sleeping bodies
    if (terrain) {
      const sleepGroundMask =
        BODY_FLAGS.SLEEPING |
        BODY_FLAGS.STATIC_OR_KINEMATIC |
        BODY_FLAGS.IN_WATER |
        BODY_FLAGS.COLLIDE_TERRAIN;
      const sleepGroundReq = BODY_FLAGS.SLEEPING | BODY_FLAGS.COLLIDE_TERRAIN;
      for (let i = 0; i < this.bodies.length; i++) {
        const b = this.bodies[i];
        if ((b.flags & sleepGroundMask) !== sleepGroundReq) continue;
        // Only check ground loss on bodies that actually rested on terrain when they fell asleep
        if (b._sleptOnTerrain) {
          const r = b.shape.boundingRadius || 8;
          if (
            !terrain.isSolid(b.x, b.y + r + 5) &&
            !terrain.isSolid(b.x - r * 0.5, b.y + r + 5) &&
            !terrain.isSolid(b.x + r * 0.5, b.y + r + 5)
          ) {
            b.wake();
          }
        }
      }
    }

    // Propagate joint wakeup transitively so jointed ragdolls/chains never split sleep states!
    if (this.joints.length > 0) {
      let changed = true;
      let guard = 0;
      while (changed && guard < 8) {
        changed = false;
        guard++;
        for (let i = 0; i < this.joints.length; i++) {
          const j = this.joints[i];
          if (j.broken) continue;
          const a = j.bodyA;
          const b = j.bodyB;
          if (!a.isStatic && !b.isStatic && a.sleeping !== b.sleeping) {
            a.wake();
            b.wake();
            changed = true;
          }
        }
      }
    }

    // 1. Apply forces, integrate velocities, handle underwater physics, & step CCD bullet bodies
    // Snapshot list so callbacks (e.g., projectile detonation spawning debris or removing bodies) are 100% safe!
    const activeBodies = this.bodies.slice();
    for (let i = 0; i < activeBodies.length; i++) {
      const b = activeBodies[i];
      if (b._destroyed) continue;
      b.age += dt;
      if (!b.sleeping) {
        b.grounded = false;
        b.lastImpactSpeed = 0;
      }

      if (b.isStatic) continue;

      if (b.isKinematic) {
        b.x += b.vx * dt;
        b.y += b.vy * dt;
        b.angle += b.omega * dt;
        b.updateAABB();
        continue;
      }

      // Check water submersion state
      if (b.respondToWater) {
        const subY = b.y + (b.shape.boundingRadius || 8) * 0.25;
        b.wasInWater = b.inWater;
        b.inWater = subY >= wy;
        if (b.inWater && !b.wasInWater) {
          b.wake();
          if (b.onWaterEnter) b.onWaterEnter(b, wy);
        }
      }

      if (b.sleeping) {
        b.clearForces();
        continue;
      }

      // Bullet bodies (fast projectiles, grenades, darts) use swept CCD integration!
      if (b.bullet) {
        this._stepBulletBody(b, dt);
        b.clearForces();
        continue;
      }

      // Standard rigid body velocity integration (Semi-Implicit Euler)
      if (b.inWater) {
        // Viscous fluid drag + gentle paper-flutter buoyancy & sinking inside translucent ocean
        const flutterAx = b.waterFlutter > 0 ? Math.sin(this.simTime * 2.4 + b.waterPhase) * b.waterFlutter : 0;
        b.vx += (b.fx * b.invMass + flutterAx) * dt;
        b.vy += (b.fy * b.invMass + (b.waterSinkSpeed - b.vy) * 3.0) * dt;
        b.vx *= Math.exp(-b.waterDrag * dt);
        b.vy *= Math.exp(-Math.min(2.5, b.waterDrag * 0.5) * dt);
        if (b.invInertia > 0) {
          const flutterTorq = b.waterFlutter > 0 ? Math.cos(this.simTime * 2.1 + b.waterPhase) * 0.55 : 0;
          b.omega += (b.torque * b.invInertia + (flutterTorq - b.omega) * 2.6) * dt;
          b.omega *= Math.exp(-b.waterDrag * 0.45 * dt);
        }
      } else {
        b.vx += (b.fx * b.invMass + this.wind * b.windScale) * dt;
        b.vy += (b.fy * b.invMass + this.gravity * b.gravityScale) * dt;
        if (b.invInertia > 0) {
          b.omega += b.torque * b.invInertia * dt;
        }
        if (b.linearDamping > 0) {
          const linDamp = Math.max(0, 1 - b.linearDamping * dt);
          b.vx *= linDamp;
          b.vy *= linDamp;
        }
        if (b.angularDamping > 0 && b.invInertia > 0) {
          b.omega *= Math.max(0, 1 - b.angularDamping * dt);
        }
      }

      b.clearForces();
    }

    // 2. Broadphase spatial hash rebuild & narrowphase contact manifold generation
    this.broadphase.rebuild(this.bodies);
    const manifolds = [];

    // 2a. Body vs Body manifolds
    const pairs = this.broadphase.getCandidatePairs();
    for (let i = 0; i < pairs.length; i++) {
      const [a, b] = pairs[i];
      if (((a.flags | b.flags) & BODY_FLAGS.BULLET) !== 0) continue; // Bullets handled via swept CCD
      const m = collideBodies(a, b);
      if (!m) continue;

      if (((a.flags | b.flags) & BODY_FLAGS.SENSOR) !== 0) {
        if (a.onBodyContact) a.onBodyContact(b, m);
        if (b.onBodyContact) b.onBodyContact(a, m);
        continue;
      }

      // Island-consistent wakeup: if either dynamic body is awake, wake the touching partner!
      if (((a.flags | b.flags) & BODY_FLAGS.STATIC) === 0 && ((a.flags ^ b.flags) & BODY_FLAGS.SLEEPING) !== 0) {
        a.wake();
        b.wake();
      }

      manifolds.push(m);
    }

    // 2b. Body vs Continuous SDF Terrain manifolds
    if (terrain) {
      const terrainCollideMask = BODY_FLAGS.SKIP_INTEGRATE | BODY_FLAGS.COLLIDE_TERRAIN;
      for (let i = 0; i < this.bodies.length; i++) {
        const b = this.bodies[i];
        if ((b.flags & terrainCollideMask) !== BODY_FLAGS.COLLIDE_TERRAIN) continue;
        const m = collideBodyWithTerrain(b, terrain, this.terrainBody);
        if (m) {
          manifolds.push(m);
          if (m.normalY < -0.35) {
            b.flags |= BODY_FLAGS.GROUNDED;
            b.groundNormalX = m.normalX;
            b.groundNormalY = m.normalY;
            b.groundBiome = m.biome || null;
          }
        }
      }
    }

    this.lastManifoldCount = manifolds.length;

    // 3. Solve contact & joint velocity constraints (PGS Sequential Impulse + Warm Starting)
    this.solver.solve(manifolds, this.joints, dt);

    // 4. Integrate positions & angles for non-bullet dynamic bodies
    for (let i = 0; i < this.bodies.length; i++) {
      const b = this.bodies[i];
      if ((b.flags & BODY_FLAGS.SKIP_INTEGRATE) !== 0) continue;

      b.x += b.vx * dt;
      b.y += b.vy * dt;
      if (b.invInertia > 0) {
        // Biome-scaled rolling resistance for grounded circular bodies so they decelerate
        // naturally on rough terrain (grass/dirt) while still rolling smoothly on ice/concrete.
        if (b.grounded && b.shape.type === SHAPE_CIRCLE) {
          const groundFric = b.groundBiome?.friction ?? 0.85;
          const rollResist = Math.max(0.05, groundFric * 0.95);
          const rollDamp = Math.max(0, 1 - rollResist * dt);
          b.omega *= rollDamp;
          const tx = -b.groundNormalY;
          const ty = b.groundNormalX;
          const vt = b.vx * tx + b.vy * ty;
          const vn = b.vx * b.groundNormalX + b.vy * b.groundNormalY;
          const vtDamped = vt * rollDamp;
          b.vx = b.groundNormalX * vn + tx * vtDamped;
          b.vy = b.groundNormalY * vn + ty * vtDamped;
        }
        b.angle += b.omega * dt;
      }

      // Seabed floor containment when submerged
      if (b.inWater) {
        const floorY = this.worldH - (b.shape.boundingRadius || 6) * 0.7 - 2;
        if (b.y > floorY) {
          b.y = floorY;
          if (b.vy > 0) b.vy = 0;
          b.vx *= 0.82;
          b.omega *= 0.78;
        }
      }

      b.updateAABB();
    }

    // 5. Non-energetic position stabilization for contacts & ragdoll joints
    this.solver.solvePositions(manifolds, this.joints);

    // Final AABB sync + update ground flags & callbacks + sleep detection
    for (let i = 0; i < manifolds.length; i++) {
      const m = manifolds[i];
      let maxImp = 0;
      for (let k = 0; k < m.contacts.length; k++) {
        if (m.contacts[k].impactSpeed > maxImp) maxImp = m.contacts[k].impactSpeed;
      }
      if (m.isTerrain) {
        const b = m.bodyB;
        if (maxImp > b.lastImpactSpeed) b.lastImpactSpeed = maxImp;
        if (b.onTerrainContact) {
          b.onTerrainContact({
            x: m.contacts[0].x,
            y: m.contacts[0].y,
            normalX: m.normalX,
            normalY: m.normalY,
            biome: m.biome,
            impactSpeed: maxImp,
          });
        }
      } else {
        const a = m.bodyA;
        const b = m.bodyB;
        if (m.normalY < -0.45) {
          a.grounded = true;
          a.groundNormalX = m.normalX;
          a.groundNormalY = m.normalY;
        } else if (m.normalY > 0.45) {
          b.grounded = true;
          b.groundNormalX = -m.normalX;
          b.groundNormalY = -m.normalY;
        }
        if (maxImp > a.lastImpactSpeed) a.lastImpactSpeed = maxImp;
        if (maxImp > b.lastImpactSpeed) b.lastImpactSpeed = maxImp;
        if (a.onBodyContact) a.onBodyContact(b, m);
        if (b.onBodyContact) b.onBodyContact(a, m);
      }
    }

    // 6. Clean up broken joints & update island-consistent jitter-free sleeping states!
    for (let i = this.joints.length - 1; i >= 0; i--) {
      if (this.joints[i].broken) {
        this.joints.splice(i, 1);
      }
    }

    // Build dynamic contact + joint adjacency graph so touching stacks sleep & wake as unified islands!
    const adj = new Map();
    const linkBodies = (u, v) => {
      if (((u.flags | v.flags) & BODY_FLAGS.STATIC_OR_KINEMATIC) !== 0) return;
      let lu = adj.get(u);
      if (!lu) { lu = []; adj.set(u, lu); }
      lu.push(v);
      let lv = adj.get(v);
      if (!lv) { lv = []; adj.set(v, lv); }
      lv.push(u);
    };
    for (let i = 0; i < manifolds.length; i++) {
      const m = manifolds[i];
      if (!m.isTerrain) linkBodies(m.bodyA, m.bodyB);
    }
    for (let i = 0; i < this.joints.length; i++) {
      const j = this.joints[i];
      if (!j.broken) linkBodies(j.bodyA, j.bodyB);
    }

    // Update per-body sleep timers and damp micro-velocities as bodies settle
    const sleepEligibleMask = BODY_FLAGS.ALLOW_SLEEP | BODY_FLAGS.IN_WATER;
    for (let i = 0; i < this.bodies.length; i++) {
      const b = this.bodies[i];
      if ((b.flags & BODY_FLAGS.SKIP_SLEEP_EVAL) !== 0) continue;
      b.updateAABB();

      if ((b.flags & sleepEligibleMask) !== BODY_FLAGS.ALLOW_SLEEP) {
        b.sleepTime = 0;
        continue;
      }
      if ((b.flags & BODY_FLAGS.SLEEPING) !== 0) continue;

      const speed = Math.hypot(b.vx, b.vy);
      if (speed < this.sleepLinearThreshold && Math.abs(b.omega) < this.sleepAngularThreshold) {
        b.sleepTime += dt;
        if (b.sleepTime > this.sleepTimeThreshold * 0.35) {
          b.vx *= Math.pow(0.08, dt);
          b.vy *= Math.pow(0.08, dt);
          b.omega *= Math.pow(0.05, dt);
        }
      } else {
        b.sleepTime = 0;
      }
    }

    // Sleep an entire connected island ONLY when every dynamic member is calm & ready!
    const visited = new Set();
    for (let i = 0; i < this.bodies.length; i++) {
      const start = this.bodies[i];
      if ((start.flags & BODY_FLAGS.SKIP_INTEGRATE) !== 0 || visited.has(start)) {
        continue;
      }
      const island = [];
      const queue = [start];
      visited.add(start);
      let minSleep = Infinity;
      let canSleepIsland = true;

      while (queue.length > 0) {
        const cur = queue.pop();
        island.push(cur);
        if ((cur.flags & sleepEligibleMask) !== BODY_FLAGS.ALLOW_SLEEP) {
          canSleepIsland = false;
        } else if ((cur.flags & BODY_FLAGS.SLEEPING) === 0 && cur.sleepTime < minSleep) {
          minSleep = cur.sleepTime;
        }
        const neighbors = adj.get(cur);
        if (neighbors) {
          for (let k = 0; k < neighbors.length; k++) {
            const nb = neighbors[k];
            if (!visited.has(nb)) {
              visited.add(nb);
              queue.push(nb);
            }
          }
        }
      }

      if (canSleepIsland && minSleep >= this.sleepTimeThreshold) {
        for (let k = 0; k < island.length; k++) {
          island[k]._sleptOnTerrain = !!island[k].grounded && island[k].groundBiome !== undefined;
          island[k].sleep();
        }
      }
    }
  }

  /**
   * Swept Continuous Collision Detection (CCD) sub-stepping for fast bullet bodies
   * (rockets, darts, grenades, cluster bombs, embers, boomerangs).
   * Guarantees zero tunneling even at 1500+ px/s against thin terrain ridges!
   */
  _stepBulletBody(b, dt) {
    const terrain = this.terrain;

    b.vx += (b.fx * b.invMass + this.wind * b.windScale) * dt;
    b.vy += (b.fy * b.invMass + this.gravity * b.gravityScale) * dt;
    if (b.linearDamping > 0) {
      const damp = Math.max(0, 1 - b.linearDamping * dt);
      b.vx *= damp;
      b.vy *= damp;
    }

    const speed = Math.hypot(b.vx, b.vy);
    const maxStepPx = Math.max(2.5, Math.min(4.5, (b.shape.boundingRadius || 4) * 0.75));
    const steps = Math.max(1, Math.min(24, Math.ceil((speed * dt) / maxStepPx)));
    const subDt = dt / steps;

    for (let s = 0; s < steps; s++) {
      if (b._destroyed) return;
      const nx = b.x + b.vx * subDt;
      const ny = b.y + b.vy * subDt;

      // Water entry check along swept segment
      if (b.respondToWater && ny >= this.waterY && !b.inWater) {
        b.x = nx;
        b.y = ny;
        b.inWater = true;
        if (b.onWaterEnter) b.onWaterEnter(b, this.waterY);
        if (b._destroyed) return;
      }

      // Check collision with terrain along swept segment
      if (terrain && b.collideTerrain && ny > 0 && terrain.isSolid(nx, ny)) {
        const norm = terrain.getSurfaceNormal(nx, ny);
        const biome = terrain.getBiomeDefAt ? terrain.getBiomeDefAt(nx, ny) : null;
        const dotN = b.vx * norm.x + b.vy * norm.y;
        const impactSpeed = Math.max(0, -dotN);
        b.lastImpactSpeed = impactSpeed;

        let consumed = false;
        if (b.onTerrainContact) {
          const res = b.onTerrainContact({
            x: nx,
            y: ny,
            normalX: norm.x,
            normalY: norm.y,
            biome,
            impactSpeed,
          });
          if (res === true || b._destroyed) consumed = true;
        }

        if (consumed) {
          b.x = nx;
          b.y = ny;
          b.updateAABB();
          return;
        }

        // Physically accurate Coulomb-clamped disk bounce & no-slip rolling coupling.
        // Outward normal n = (nx, ny); clockwise surface tangent t = (-ny, nx) in Y-down coords.
        if (dotN < 0) {
          const bounceMult = biome?.bounceMult ?? 1.0;
          const rest = clamp(b.restitution * bounceMult, 0.05, 0.92);
          const fric = clamp(biome?.friction ?? 0.9, 0.08, 1.25);
          const tx = -norm.y;
          const ty = norm.x;
          const vt = b.vx * tx + b.vy * ty;
          const rollR = Math.max(4, b.rollRadius || b.shape.boundingRadius || 5);

          // Micro-bounce threshold prevents infinite tiny chatter hops when rolling along terrain
          const isRollingContact = impactSpeed < 24;
          const vnNew = isRollingContact ? 0 : impactSpeed * rest;
          const jn = impactSpeed + vnNew;

          // Contact-point tangential slip velocity for a solid disk (I = 0.5 * m * R^2):
          //   v_slip = v_t - omega * R
          // Unclamped no-slip tangential impulse per unit mass is j_t = -v_slip / 3,
          // clamped by the Coulomb friction cone |j_t| <= mu * j_n.
          let vtNew = vt;
          let omegaNew = b.omega;
          if (b.invInertia > 0) {
            const vSlip = vt - b.omega * rollR;
            const maxJt = fric * jn;
            const jt = clamp(-vSlip / 3, -maxJt, maxJt);
            vtNew = vt + jt;
            omegaNew = b.omega - (2 * jt) / rollR;
          } else {
            const tangScale = fric < 0.4 ? 0.96 : 0.88;
            vtNew = vt * tangScale;
          }

          // Biome-scaled rolling resistance & impact energy loss along the surface
          const tangDrag = isRollingContact
            ? (fric < 0.4 ? 0.985 : 0.90)
            : (fric < 0.4 ? 0.94 : 0.76);
          vtNew *= tangDrag;

          if (b.invInertia > 0) {
            if (isRollingContact) {
              // When rolling gently on ground, converge smoothly toward exact no-slip omega = v_t / R
              const rollTarget = vtNew / rollR;
              const blend = clamp(fric * 0.8, 0.14, 0.94);
              omegaNew = omegaNew + (rollTarget - omegaNew) * blend;
              // Clean rest stop when nearly motionless on flat/moderate ground
              if (Math.abs(vtNew) < 5 && norm.y < -0.5) {
                vtNew *= 0.45;
                omegaNew = vtNew / rollR;
                if (Math.abs(vtNew) < 1.5) {
                  vtNew = 0;
                  omegaNew = 0;
                }
              }
            } else {
              // Damp omega alongside tangential drag & cap extreme visual strobe speeds
              omegaNew *= tangDrag;
            }
            b.omega = clamp(omegaNew, -16, 16);
          }

          b.vx = norm.x * vnNew + tx * vtNew;
          b.vy = norm.y * vnNew + ty * vtNew;

          // Flush separation on rolling contact eliminates micro-hop chatter on flat/sloped terrain
          const pushOut = isRollingContact ? 0.15 : 2.2;
          b.x = nx + norm.x * pushOut;
          b.y = ny + norm.y * pushOut;
          b.updateAABB();
          break;
        }
        b.x = nx + norm.x * 2.2;
        b.y = ny + norm.y * 2.2;
        b.updateAABB();
        break;
      }

      b.x = nx;
      b.y = ny;
    }

    if (b.invInertia > 0) {
      if (b.angularDamping > 0) {
        b.omega *= Math.max(0, 1 - b.angularDamping * dt);
      }
      b.angle += b.omega * dt;
    }
    b.updateAABB();
  }

  /**
   * Applies a radial explosion blast to all dynamic bodies within `radius` using the
   * spatial hash broadphase — imparting distance-falloff radial impulses, upward lift,
   * rotational spin, and waking nearby sleeping piles/stacks!
   */
  applyExplosion(x, y, radius, opts = {}) {
    const force = opts.force ?? 320;
    const upwardBias = opts.upwardBias ?? 125;
    const wakeMargin = opts.wakeMargin ?? 65;
    const mask = opts.mask ?? CAT_ALL;
    const filter = opts.filter || null;

    this.broadphase.rebuild(this.bodies);
    const candidates = this.broadphase.queryRadius(x, y, radius + wakeMargin, mask);
    const affected = [];

    for (let i = 0; i < candidates.length; i++) {
      const b = candidates[i];
      if ((b.flags & BODY_FLAGS.STATIC_OR_KINEMATIC) !== 0) continue;
      if (filter && !filter(b)) continue;

      const dx = b.x - x;
      const dy = b.y - y;
      const dist = Math.hypot(dx, dy);

      if (dist < radius) {
        const falloff = 1 - Math.pow(dist / Math.max(1, radius), 1.15);
        let nx = dist > 2 ? dx / dist : Math.random() < 0.5 ? -0.7 : 0.7;
        let ny = dist > 2 ? dy / dist : -0.85;
        const len = Math.hypot(nx, ny) || 1;
        nx /= len;
        ny /= len;

        const impMag = force * (0.45 + 0.75 * falloff) * Math.sqrt(b.mass);
        const jx = nx * impMag;
        const jy = ny * impMag - upwardBias * (0.45 + 0.55 * falloff) * Math.sqrt(b.mass);

        b.wake();
        b.applyImpulse(jx, jy);
        if (b.invInertia > 0) {
          // Scale blast torque by rotational inertia so heavier bodies tumble naturally
          // while clamping runaway angular speeds on overlapping explosions.
          const inertiaScale = clamp(1 / Math.sqrt(Math.max(0.5, b.inertia / 45)), 0.35, 1.35);
          const deltaOmega = (nx >= 0 ? 1 : -1) * (2.4 + falloff * 5.6) * inertiaScale;
          b.omega = clamp(b.omega + deltaOmega, -14, 14);
        }
        affected.push({ body: b, dist, falloff });
      } else {
        // Wake nearby resting bodies in case a crater opened beneath them
        b.wake();
      }
    }

    return affected;
  }

  /**
   * Raycasts against the continuous scalar-field terrain from (x0, y0) to (x1, y1).
   * Returns `{ hit: true, x, y, t, normal }` or `{ hit: false }`.
   */
  raycastTerrain(x0, y0, x1, y1, stepSize = 6) {
    const terrain = this.terrain;
    if (!terrain) return { hit: false };

    const dx = x1 - x0;
    const dy = y1 - y0;
    const dist = Math.hypot(dx, dy);
    if (dist < EPSILON) return { hit: false };

    const steps = Math.max(1, Math.ceil(dist / Math.max(1, stepSize)));
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      const px = x0 + dx * t;
      const py = y0 + dy * t;
      if (terrain.isSolid(px, py)) {
        return {
          hit: true,
          x: px,
          y: py,
          t,
          normal: terrain.getSurfaceNormal(px, py),
        };
      }
    }
    return { hit: false };
  }

  /**
   * Pure ballistic trajectory simulator matching the live physics engine's exact gravity,
   * wind, boomerang acceleration, and biome bounce equations (used directly by AI!).
   */
  simulateTrajectory(opts) {
    const terrain = this.terrain;
    let x = opts.x;
    let y = opts.y;
    let vx = opts.vx;
    let vy = opts.vy;
    const windFactor = opts.windFactor ?? 0;
    const gravityFactor = opts.gravityFactor ?? 1;
    const wind = opts.wind ?? this.wind;
    const accelX = opts.accelX ?? 0;
    const bounces = !!opts.bounces;
    const restitution = opts.restitution ?? 0.55;
    const maxTime = opts.maxTime ?? 4.8;
    const dt = opts.dt ?? 0.035;
    const targetX = opts.targetX ?? null;
    const targetY = opts.targetY ?? null;

    let minDist = Infinity;
    let hitTerrain = false;
    let hitWater = false;
    let directHit = false;

    for (let t = 0; t < maxTime; t += dt) {
      vx += (wind * windFactor + accelX) * dt;
      vy += this.gravity * gravityFactor * dt;
      x += vx * dt;
      y += vy * dt;

      if (targetX !== null && targetY !== null) {
        const d = Math.hypot(x - targetX, y - targetY);
        if (d < minDist) minDist = d;
        if (!bounces && !opts.fuse && d <= 22) {
          directHit = true;
          hitTerrain = true;
          break;
        }
      }

      if (t < 0.22 && terrain && terrain.isSolid(x, y) && !bounces) {
        return { x, y, vx, vy, minDist: 9999, endDist: 9999, hitTerrain: true, hitWater: false, directHit: false, earlyBlocked: true };
      }

      if (x < 0 || x > this.worldW || y > this.waterY) {
        hitWater = true;
        break;
      }

      if (y > 0 && terrain && terrain.isSolid(x, y)) {
        if (bounces) {
          const n = terrain.getSurfaceNormal(x, y);
          const biome = terrain.getBiomeDefAt ? terrain.getBiomeDefAt(x, y) : null;
          const dotN = vx * n.x + vy * n.y;
          if (dotN < 0) {
            const rest = clamp(restitution * (biome?.bounceMult ?? 1.0), 0.05, 0.92);
            vx = (vx - 2 * dotN * n.x) * rest * (biome && biome.friction < 0.4 ? 0.96 : 0.88);
            vy = (vy - 2 * dotN * n.y) * rest;
          }
          x += n.x * 3;
          y += n.y * 3;
        } else {
          hitTerrain = true;
          break;
        }
      }
    }

    const endDist =
      targetX !== null && targetY !== null ? Math.hypot(x - targetX, y - targetY) : minDist;
    const effectiveDist = directHit
      ? minDist
      : opts.fuse
        ? (hitWater ? endDist + 450 : endDist)
        : (hitTerrain ? endDist : endDist + 450);
    return {
      x,
      y,
      vx,
      vy,
      minDist: opts.fuse ? endDist : Math.min(minDist, endDist),
      impactDist: effectiveDist,
      endDist,
      hitTerrain,
      hitWater,
      directHit,
      earlyBlocked: false,
    };
  }

  clear() {
    this.bodies = [];
    this.joints = [];
    this.characters = [];
    this.broadphase.clear();
    this.solver.clearCache();
    this.accumulator = 0;
  }

  destroy() {
    this.clear();
    this.terrain = null;
  }
}
