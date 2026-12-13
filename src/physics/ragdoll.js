'use strict';

import { RigidBody, CAT_RAGDOLL, CAT_TERRAIN, CAT_DEBRIS, CAT_ALL } from './body.js';
import { CircleShape, BoxShape, CapsuleShape } from './shapes.js';
import { RevoluteJoint } from './joints.js';
import { clamp } from './math2d.js';

export const RAGDOLL_PHYSICS_CONFIG = Object.freeze({
  BODY_RESTITUTION: 0.28,
  LIMB_RESTITUTION: 0.22,
  STATIC_FRICTION: 0.68,
  DYNAMIC_FRICTION: 0.52,
  LINEAR_DAMPING: 0.14,
  ANGULAR_DAMPING: 0.36,
  JOINT_ANGULAR_DAMPING_NECK: 0.24,
  JOINT_ANGULAR_DAMPING_LIMB: 0.18,
  JOINT_ANGULAR_DAMPING_TAIL: 0.15,
  NECK_LIMIT_RAD: 0.62,
  LIMB_LIMIT_RAD: 1.25,
  TAIL_LIMIT_RAD: 0.85,
  MAX_SPAWN_DEPEN_PX: 18,
  MAX_INIT_SPEED: 420,
  MAX_INIT_OMEGA: 10.5,
  WATER_DRAG: 4.4,
  WATER_SINK_SPEED: 24,
});

let nextRagdollGroup = -100;

/**
 * Articulated 2D Ragdoll assembly composed of RigidBody limbs/torso/head linked by
 * angle-limited, damped, optionally breakable RevoluteJoints inside a PhysicsWorld.
 */
export class Ragdoll {
  constructor(world, { parts = [], joints = [], groupIndex = 0 } = {}) {
    this.world = world;
    this.parts = parts; // Array of { name, body }
    this.partMap = new Map();
    for (const p of parts) {
      this.partMap.set(p.name, p.body);
    }
    this.joints = joints;
    this.groupIndex = groupIndex;
  }

  getPart(name) {
    return this.partMap.get(name) || null;
  }

  getRootBody() {
    return this.partMap.get('body') || this.partMap.get('torso') || this.parts[0]?.body || null;
  }

  getCenterOfMass() {
    let totalM = 0;
    let sx = 0;
    let sy = 0;
    let svx = 0;
    let svy = 0;
    for (let i = 0; i < this.parts.length; i++) {
      const b = this.parts[i].body;
      const m = b.mass || 1;
      totalM += m;
      sx += b.x * m;
      sy += b.y * m;
      svx += b.vx * m;
      svy += b.vy * m;
    }
    if (totalM <= 0) return { x: 0, y: 0, vx: 0, vy: 0 };
    return {
      x: sx / totalM,
      y: sy / totalM,
      vx: svx / totalM,
      vy: svy / totalM,
    };
  }

  getMaxPartSpeed() {
    let linear = 0;
    let angular = 0;
    for (let i = 0; i < this.parts.length; i++) {
      const b = this.parts[i].body;
      if (b.sleeping) continue;
      const spd = Math.hypot(b.vx, b.vy);
      if (spd > linear) linear = spd;
      const om = Math.abs(b.omega);
      if (om > angular) angular = om;
    }
    return { linear, angular };
  }

  isRestingOnTerrain(terrain) {
    for (let i = 0; i < this.parts.length; i++) {
      const b = this.parts[i].body;
      if (b.grounded) return true;
      if (terrain) {
        const r = b.shape.boundingRadius || 8;
        if (terrain.isSolid(b.x, b.y + r + 4)) return true;
      }
    }
    return false;
  }

  wake() {
    for (let i = 0; i < this.parts.length; i++) {
      this.parts[i].body.wake();
    }
  }

  applyImpulse(jx, jy) {
    for (const p of this.parts) {
      p.body.applyImpulse(jx * (p.body.mass / 2), jy * (p.body.mass / 2));
    }
  }

  /**
   * Applies a calibrated combat velocity impulse (e.g., from a weapon blast or melee hit)
   * evenly across the ragdoll's mass so its center-of-mass velocity shifts cleanly by (dvx, dvy).
   */
  applyBlastVelocity(dvx, dvy, extraSpin = 0) {
    this.wake();
    const root = this.getRootBody();
    const rx = root ? root.x : 0;
    const ry = root ? root.y : 0;
    for (let i = 0; i < this.parts.length; i++) {
      const b = this.parts[i].body;
      const dx = b.x - rx;
      const dy = b.y - ry;
      b.vx += dvx - extraSpin * dy * 0.25;
      b.vy += dvy + extraSpin * dx * 0.25;
      if (b.invInertia > 0) {
        b.omega = clamp(
          b.omega + extraSpin * (b === root ? 1.0 : 0.7),
          -RAGDOLL_PHYSICS_CONFIG.MAX_INIT_OMEGA,
          RAGDOLL_PHYSICS_CONFIG.MAX_INIT_OMEGA
        );
      }
    }
  }

  /**
   * Gently nudges the entire ragdoll assembly out of solid terrain along a surface normal
   * at spawn time so no limb or torso starts buried inside a wall/floor!
   */
  nudgeOutOfTerrain(terrain, normalX = 0, normalY = -1) {
    if (!terrain || this.parts.length === 0) return;
    let nx = normalX;
    let ny = normalY;
    const len = Math.hypot(nx, ny);
    if (len > 1e-4) {
      nx /= len;
      ny /= len;
    } else {
      nx = 0;
      ny = -1;
    }

    const root = this.getRootBody();
    const maxShift = RAGDOLL_PHYSICS_CONFIG.MAX_SPAWN_DEPEN_PX;
    for (let step = 0; step < maxShift; step++) {
      let maxSdf = 0;
      for (let i = 0; i < this.parts.length; i++) {
        const b = this.parts[i].body;
        const r = Math.min(10, (b.shape.boundingRadius || 6) * 0.45);
        const sdf = terrain.sampleField(b.x, b.y) + (terrain.isSolid(b.x, b.y) ? r : 0);
        if (sdf > maxSdf) maxSdf = sdf;
      }
      if (maxSdf <= 0.5 && (!root || !terrain.isSolid(root.x, root.y))) break;
      const shift = Math.min(2.5, Math.max(1.0, maxSdf * 0.45));
      for (let i = 0; i < this.parts.length; i++) {
        const b = this.parts[i].body;
        b.x += nx * shift;
        b.y += ny * shift;
        b.updateAABB();
      }
    }
  }

  /**
   * Snaps all remaining ragdoll joints apart (converting the articulated ragdoll
   * into freely scattering colliding rigid body parts!).
   */
  breakAllJoints(allowSelfCollision = true) {
    for (const j of this.joints) {
      j.broken = true;
      this.world.removeJoint(j);
    }
    if (allowSelfCollision) {
      for (const p of this.parts) {
        p.body.groupIndex = 0;
        p.body.wake();
      }
    }
  }

  getActiveJointCount() {
    let n = 0;
    for (const j of this.joints) {
      if (!j.broken) n++;
    }
    return n;
  }

  isSettled() {
    for (const p of this.parts) {
      if (!p.body.sleeping && Math.hypot(p.body.vx, p.body.vy) > 12) return false;
    }
    return true;
  }

  destroy() {
    for (const j of this.joints) this.world.removeJoint(j);
    for (const p of this.parts) this.world.removeBody(p.body);
    this.parts = [];
    this.joints = [];
    this.partMap.clear();
  }
}

/**
 * Creates a generic articulated Ragdoll from a declarative part + joint blueprint.
 */
export function createRagdoll(world, blueprint) {
  const groupIndex = blueprint.selfCollide ? 0 : nextRagdollGroup--;
  const parts = [];
  const bodyByName = new Map();

  for (const spec of blueprint.parts) {
    const body = new RigidBody({
      label: spec.name,
      shape: spec.shape,
      x: spec.x,
      y: spec.y,
      angle: spec.angle ?? 0,
      vx: spec.vx ?? 0,
      vy: spec.vy ?? 0,
      omega: spec.omega ?? 0,
      mass: spec.mass ?? 1.0,
      restitution: spec.restitution ?? 0.25,
      staticFriction: spec.staticFriction ?? 0.65,
      dynamicFriction: spec.dynamicFriction ?? 0.5,
      linearDamping: spec.linearDamping ?? 0.12,
      angularDamping: spec.angularDamping ?? 0.45,
      category: spec.category ?? CAT_RAGDOLL,
      mask: spec.mask ?? CAT_ALL,
      groupIndex: spec.groupIndex ?? groupIndex,
      userData: spec.userData || null,
    });
    world.addBody(body);
    parts.push({ name: spec.name, body });
    bodyByName.set(spec.name, body);
  }

  const joints = [];
  for (const jSpec of blueprint.joints || []) {
    const bodyA = bodyByName.get(jSpec.bodyA);
    const bodyB = bodyByName.get(jSpec.bodyB);
    if (!bodyA || !bodyB) continue;

    const joint = new RevoluteJoint(bodyA, bodyB, {
      worldAnchor: jSpec.worldAnchor,
      localAnchorA: jSpec.localAnchorA,
      localAnchorB: jSpec.localAnchorB,
      enableLimit: jSpec.enableLimit !== false,
      lowerAngle: jSpec.lowerAngle ?? -Math.PI * 0.45,
      upperAngle: jSpec.upperAngle ?? Math.PI * 0.45,
      angularDamping: jSpec.angularDamping ?? 0.18,
      stiffness: jSpec.stiffness ?? 0,
      breakForce: jSpec.breakForce ?? Infinity,
      onBreak: (brokenJoint) => {
        // When a ragdoll joint breaks, let detached limbs collide with each other!
        brokenJoint.bodyB.groupIndex = 0;
        if (jSpec.onBreak) jSpec.onBreak(brokenJoint);
      },
    });
    world.addJoint(joint);
    joints.push(joint);
  }

  return new Ragdoll(world, { parts, joints, groupIndex });
}

/**
 * Convenience builder for a classic 6-part articulated humanoid/bipedal ragdoll
 * (torso, head, left/right arms, left/right legs with anatomical joint limits).
 */
export function createHumanoidRagdoll(world, x, y, opts = {}) {
  const scale = opts.scale ?? 1.0;
  const breakForce = opts.breakForce ?? Infinity;

  return createRagdoll(world, {
    selfCollide: false,
    parts: [
      {
        name: 'torso',
        shape: new BoxShape(22 * scale, 28 * scale),
        x,
        y,
        mass: 2.4,
      },
      {
        name: 'head',
        shape: new CircleShape(11 * scale),
        x,
        y: y - 24 * scale,
        mass: 1.4,
      },
      {
        name: 'armL',
        shape: new CapsuleShape(4.5 * scale, 9 * scale),
        x: x - 14 * scale,
        y: y - 2 * scale,
        angle: 0.25,
        mass: 0.75,
      },
      {
        name: 'armR',
        shape: new CapsuleShape(4.5 * scale, 9 * scale),
        x: x + 14 * scale,
        y: y - 2 * scale,
        angle: -0.25,
        mass: 0.75,
      },
      {
        name: 'legL',
        shape: new CapsuleShape(5 * scale, 10 * scale),
        x: x - 6 * scale,
        y: y + 25 * scale,
        mass: 0.95,
      },
      {
        name: 'legR',
        shape: new CapsuleShape(5 * scale, 10 * scale),
        x: x + 6 * scale,
        y: y + 25 * scale,
        mass: 0.95,
      },
    ],
    joints: [
      {
        bodyA: 'torso',
        bodyB: 'head',
        worldAnchor: { x, y: y - 14 * scale },
        lowerAngle: -0.65,
        upperAngle: 0.65,
        angularDamping: 0.22,
        breakForce,
      },
      {
        bodyA: 'torso',
        bodyB: 'armL',
        worldAnchor: { x: x - 11 * scale, y: y - 10 * scale },
        lowerAngle: -1.6,
        upperAngle: 1.4,
        angularDamping: 0.16,
        breakForce,
      },
      {
        bodyA: 'torso',
        bodyB: 'armR',
        worldAnchor: { x: x + 11 * scale, y: y - 10 * scale },
        lowerAngle: -1.4,
        upperAngle: 1.6,
        angularDamping: 0.16,
        breakForce,
      },
      {
        bodyA: 'torso',
        bodyB: 'legL',
        worldAnchor: { x: x - 6 * scale, y: y + 14 * scale },
        lowerAngle: -1.1,
        upperAngle: 1.1,
        angularDamping: 0.18,
        breakForce,
      },
      {
        bodyA: 'torso',
        bodyB: 'legR',
        worldAnchor: { x: x + 6 * scale, y: y + 14 * scale },
        lowerAngle: -1.1,
        upperAngle: 1.1,
        angularDamping: 0.18,
        breakForce,
      },
    ],
  });
}

function buildRagdollPartShape(part) {
  const w = Math.max(6, (part.worldW || 14) * 0.68);
  const h = Math.max(6, (part.worldH || 14) * 0.68);
  switch (part.kind) {
    case 'body':
      return new BoxShape(clamp(w, 12, 30), clamp(h, 10, 26));
    case 'head': {
      const r = clamp((w + h) * 0.24, 6.5, 13.5);
      return new CircleShape(r);
    }
    case 'limb': {
      const r = clamp(Math.min(w, h) * 0.44, 3.0, 6.0);
      const halfLen = Math.max(1.5, (Math.max(w, h) - r * 2) * 0.42);
      return new CapsuleShape(r, halfLen);
    }
    case 'tail': {
      const r = clamp(Math.min(w, h) * 0.42, 2.8, 5.5);
      const halfLen = Math.max(1.0, (Math.max(w, h) - r * 2) * 0.35);
      return w > h * 1.35 ? new BoxShape(clamp(w, 6, 18), clamp(h, 5, 12)) : new CapsuleShape(r, halfLen);
    }
    default:
      return new CircleShape(clamp((w + h) * 0.22, 4.5, 11));
  }
}

/**
 * Builds an articulated, species-accurate live Scrap Ragdoll directly from a ScrapRig
 * world-space blueprint (body torso, head, tail, and bipedal/quadruped limbs connected
 * via angle-limited damped RevoluteJoints at their real anatomical pivots!).
 */
export function createCharacterRagdoll(world, blueprint, opts = {}) {
  if (!world || !blueprint || !Array.isArray(blueprint.parts) || blueprint.parts.length === 0) {
    return null;
  }

  let baseVx = opts.vx ?? 0;
  let baseVy = opts.vy ?? 0;
  const initSpd = Math.hypot(baseVx, baseVy);
  if (initSpd > RAGDOLL_PHYSICS_CONFIG.MAX_INIT_SPEED) {
    const scale = RAGDOLL_PHYSICS_CONFIG.MAX_INIT_SPEED / initSpd;
    baseVx *= scale;
    baseVy *= scale;
  }
  const baseOmega = clamp(
    opts.omega ?? 0,
    -RAGDOLL_PHYSICS_CONFIG.MAX_INIT_OMEGA,
    RAGDOLL_PHYSICS_CONFIG.MAX_INIT_OMEGA
  );
  const characterId = opts.characterId ?? null;
  const onTerrainImpact = opts.onTerrainImpact || null;
  const onWaterEnter = opts.onWaterEnter || null;

  const rootSpec = blueprint.parts.find((p) => p.name === 'body') || blueprint.parts[0];
  const comX = rootSpec.x;
  const comY = rootSpec.y;

  const partSpecs = [];
  for (let i = 0; i < blueprint.parts.length; i++) {
    const p = blueprint.parts[i];
    const shape = p.shape || buildRagdollPartShape(p);
    const rx = p.x - comX;
    const ry = p.y - comY;
    const vx = baseVx - baseOmega * ry * 0.45;
    const vy = baseVy + baseOmega * rx * 0.45;
    const isCore = p.name === 'body' || p.name === 'head';

    partSpecs.push({
      name: p.name,
      shape,
      x: p.x,
      y: p.y,
      angle: p.rotation ?? 0,
      vx,
      vy,
      omega: baseOmega * (isCore ? 1.0 : 0.72),
      mass: p.mass ?? (p.kind === 'body' ? 2.4 : p.kind === 'head' ? 1.45 : 0.72),
      restitution: isCore
        ? RAGDOLL_PHYSICS_CONFIG.BODY_RESTITUTION
        : RAGDOLL_PHYSICS_CONFIG.LIMB_RESTITUTION,
      staticFriction: RAGDOLL_PHYSICS_CONFIG.STATIC_FRICTION,
      dynamicFriction: RAGDOLL_PHYSICS_CONFIG.DYNAMIC_FRICTION,
      linearDamping: RAGDOLL_PHYSICS_CONFIG.LINEAR_DAMPING,
      angularDamping: RAGDOLL_PHYSICS_CONFIG.ANGULAR_DAMPING,
      waterDrag: RAGDOLL_PHYSICS_CONFIG.WATER_DRAG,
      waterSinkSpeed: RAGDOLL_PHYSICS_CONFIG.WATER_SINK_SPEED,
      category: CAT_RAGDOLL,
      mask: CAT_TERRAIN | CAT_DEBRIS | CAT_RAGDOLL,
      userData: {
        isLiveCharacterRagdoll: true,
        characterId,
        partName: p.name,
        partKind: p.kind,
      },
    });
  }

  const jointSpecs = [];
  for (let i = 0; i < (blueprint.joints || []).length; i++) {
    const j = blueprint.joints[i];
    let lowerAngle = j.lowerAngle;
    let upperAngle = j.upperAngle;
    let angularDamping = j.angularDamping;
    if (lowerAngle === undefined || upperAngle === undefined) {
      switch (j.kind) {
        case 'neck':
          lowerAngle = -RAGDOLL_PHYSICS_CONFIG.NECK_LIMIT_RAD;
          upperAngle = RAGDOLL_PHYSICS_CONFIG.NECK_LIMIT_RAD;
          angularDamping = angularDamping ?? RAGDOLL_PHYSICS_CONFIG.JOINT_ANGULAR_DAMPING_NECK;
          break;
        case 'tail':
          lowerAngle = -RAGDOLL_PHYSICS_CONFIG.TAIL_LIMIT_RAD;
          upperAngle = RAGDOLL_PHYSICS_CONFIG.TAIL_LIMIT_RAD;
          angularDamping = angularDamping ?? RAGDOLL_PHYSICS_CONFIG.JOINT_ANGULAR_DAMPING_TAIL;
          break;
        default:
          lowerAngle = -RAGDOLL_PHYSICS_CONFIG.LIMB_LIMIT_RAD;
          upperAngle = RAGDOLL_PHYSICS_CONFIG.LIMB_LIMIT_RAD;
          angularDamping = angularDamping ?? RAGDOLL_PHYSICS_CONFIG.JOINT_ANGULAR_DAMPING_LIMB;
          break;
      }
    }
    jointSpecs.push({
      bodyA: j.bodyA || 'body',
      bodyB: j.bodyB,
      worldAnchor: j.worldAnchor,
      lowerAngle,
      upperAngle,
      angularDamping: angularDamping ?? RAGDOLL_PHYSICS_CONFIG.JOINT_ANGULAR_DAMPING_LIMB,
      stiffness: j.stiffness ?? 0.65,
      breakForce: Infinity, // Live Scrap ragdolls stay intact until defeated!
    });
  }

  const ragdoll = createRagdoll(world, {
    selfCollide: false,
    parts: partSpecs,
    joints: jointSpecs,
  });

  // Wire terrain impact & water entry callbacks on core/all parts
  for (let i = 0; i < ragdoll.parts.length; i++) {
    const { name, body } = ragdoll.parts[i];
    if (onTerrainImpact && (name === 'body' || name === 'head')) {
      body.onTerrainContact = (info) => onTerrainImpact(name, body, info);
    }
    if (onWaterEnter && name === 'body') {
      body.onWaterEnter = (b, wy) => onWaterEnter(b, wy);
    }
  }

  if (world.terrain) {
    ragdoll.nudgeOutOfTerrain(world.terrain, opts.impactNormalX ?? 0, opts.impactNormalY ?? -1);
  }

  return ragdoll;
}
