import { RigidBody, CAT_RAGDOLL, CAT_ALL } from './body.js';
import { CircleShape, BoxShape, CapsuleShape } from './shapes.js';
import { RevoluteJoint } from './joints.js';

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

  applyImpulse(jx, jy) {
    for (const p of this.parts) {
      p.body.applyImpulse(jx * (p.body.mass / 2), jy * (p.body.mass / 2));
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
