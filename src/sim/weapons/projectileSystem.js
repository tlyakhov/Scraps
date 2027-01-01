'use strict';

/**
 * Ballistic Projectile Simulation & Detonation System.
 *
 * Handles:
 *  - Wall-aware muzzle spawn clearance (`resolveMuzzleSpawn`)
 *  - Rigid-body ballistic projectile spawning registered in `ws.ecs`
 *  - Wind, boomerang return acceleration, fuse countdown, and water/terrain collision
 *  - Multi-stage detonations (cluster splits, napalm ember bursts, geyser eruptions)
 */

import {
  WORLD_W,
  WATER_Y,
  GRAVITY,
  CHARACTER_RADIUS,
} from '../../game/constants.js';
import {
  RigidBody,
  CircleShape,
  CAT_PROJECTILE,
  CAT_DEBRIS,
  CAT_TERRAIN,
} from '../../physics/index.js';
import { COMPONENT } from '../../ecs/world.js';
import { sfx } from '../../audio/sfx.js';
import { WEAPON_CONFIG, WEAPON_TEX_MAP, WEAPON_ROLL_RADIUS_MAP } from './weaponTables.js';

export function resolveMuzzleSpawn(ws, originX, originY, angle, dist, bounces) {
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const terrain = ws.scene.terrainPhysics;
  if (terrain) {
    for (let d = 4; d <= dist; d += 3) {
      const px = originX + cos * d;
      const py = originY + sin * d;
      if (terrain.isSolid(px, py)) {
        if (bounces) {
          return {
            x: originX + cos * Math.max(2, d - 4),
            y: originY + sin * Math.max(2, d - 4),
            immediateImpact: false,
          };
        }
        return { x: px, y: py, immediateImpact: true };
      }
    }
  }
  return {
    x: originX + cos * dist,
    y: originY + sin * dist,
    immediateImpact: false,
  };
}


export function spawnProjectile(ws, cfg) {
  const tex = WEAPON_TEX_MAP[cfg.weaponId] || 'proj_rocket';
  const { sprite, fuseText } = ws.fx.createProjectileView(
    tex,
    cfg.x,
    cfg.y,
    cfg.fuse,
    cfg.weaponId === 'ember' ? 0.85 : 0.76
  );

  const initialAngle = cfg.orientToVelocity ? Math.atan2(cfg.vy || 0, cfg.vx || 1) : (cfg.initialAngle ?? 0);
  const initialOmega = Number.isFinite(cfg.initialOmega) ? cfg.initialOmega : 0;
  const rollRadius = cfg.rollRadius ?? WEAPON_ROLL_RADIUS_MAP[cfg.weaponId] ?? 10.0;
  if (sprite?.setRotation) sprite.setRotation(initialAngle);

  const p = {
    ...cfg,
    sprite,
    fuseText,
    body: null,
    simRot: initialAngle,
    prevRot: initialAngle,
    age: 0,
    trailTimer: 0,
    alive: true,
  };

  const body = new RigidBody({
    label: `proj_${cfg.weaponId}`,
    shape: new CircleShape(4.5),
    rollRadius,
    x: cfg.x,
    y: cfg.y,
    angle: initialAngle,
    vx: cfg.vx,
    vy: cfg.vy,
    omega: initialOmega,
    mass: 0.6,
    bullet: true,
    windScale: cfg.windFactor ?? 0,
    gravityScale: cfg.gravityFactor ?? 1,
    restitution: cfg.restitution ?? 0.55,
    linearDamping: 0,
    angularDamping: cfg.angularDamping ?? (cfg.bounces ? 0.22 : 0.14),
    category: CAT_PROJECTILE,
    mask: CAT_TERRAIN,
    allowSleep: false,
    userData: p,
    onTerrainContact: (info) => {
      if (!p.alive) return true;
      if (p.bounces) {
        if (info.impactSpeed > 45) {
          sfx.playBounce(Math.min(1, info.impactSpeed / 280));
        }
        return false; // Let PhysicsWorld apply biome-scaled elastic bounce!
      }
      p.x = info.x;
      p.y = info.y;
      body._destroyed = true;
      ws._detonateProjectile(p);
      return true;
    },
    onWaterEnter: (b, wy) => {
      if (!p.alive) return;
      const W = ws.scene.worldW || WORLD_W;
      if (b.x > 0 && b.x < W) {
        sfx.playSplash();
        ws.scene.spawnWaterSplash(b.x, wy);
      }
      p.alive = false;
      b._destroyed = true;
    },
  });
  p.body = body;
  if (ws.scene.physicsWorld) ws.scene.physicsWorld.addBody(body);

  ws.projectiles.push(p);

  if (cfg.immediateImpact && !cfg.bounces) {
    body._destroyed = true;
    ws._detonateProjectile(p);
  }
  return p;
}

/**
 * Fixed-timestep simulation pass for airplanes, ballistic projectiles, walkers, mines, and grapple.
 */

export function updateBallisticProjectile(ws, p, dt) {
  const b = p.body;
  if (b) {
    // Boomerang aerodynamic return force applied directly through PhysicsWorld!
    if (p.boomerangAccel) {
      b.applyForce(p.boomerangAccel * b.mass, 0);
    }
    p.x = b.x;
    p.y = b.y;
    p.vx = b.vx;
    p.vy = b.vy;
  }

  if (p.fuse !== null && p.fuse !== undefined) {
    p.fuse -= dt;
    if (p.fuseText) {
      p.fuseText.setText(`${Math.max(1, Math.ceil(p.fuse))}`);
      p.fuseText.setPosition(p.x, p.y - 20);
    }
    if (p.fuse <= 0) {
      ws._detonateProjectile(p);
      return;
    }
  }

  const W = ws.scene.worldW || WORLD_W;
  if (p.x < -260 || p.x > W + 260 || (p.gravityFactor === 0 && p.y < -360)) {
    p.alive = false;
    return;
  }

  // Check direct hits against alive Scraps
  for (const sc of ws.scene.characters) {
    if (!sc.alive) continue;
    if (sc === p.owner && p.age < 0.16) continue;
    const dist = Math.hypot(sc.centerX - p.x, sc.centerY - p.y);
    if (dist < CHARACTER_RADIUS + 6) {
      if (p.bounces && b) {
        const dx = (p.x - sc.centerX) / (dist || 1);
        const dy = (p.y - sc.centerY) / (dist || 1);
        const dot = b.vx * dx + b.vy * dy;
        if (dot < 0) {
          b.setVelocity((b.vx - 2 * dot * dx) * 0.5, (b.vy - 2 * dot * dy) * 0.5);
          b.setPosition(sc.centerX + dx * (CHARACTER_RADIUS + 7), sc.centerY + dy * (CHARACTER_RADIUS + 7));
          // Couple tangential spin along the Scrap contact surface
          const tx = -dy;
          const ty = dx;
          const vt = b.vx * tx + b.vy * ty;
          const rRoll = Math.max(4, b.rollRadius || 10);
          b.omega = Math.max(-14, Math.min(14, b.omega * 0.5 + (vt / rRoll) * 0.5));
          p.x = b.x;
          p.y = b.y;
          sfx.playBounce(0.6);
        }
      } else {
        ws._detonateProjectile(p);
        return;
      }
    }
  }

  if (p.orientToVelocity) {
    if (Math.hypot(p.vx, p.vy) > 6) {
      p.simRot = Math.atan2(p.vy, p.vx);
    }
  } else if (b) {
    // True rigid-body rotational kinematics (launch torque, air damping, & terrain rolling)
    p.simRot = b.angle;
  }

  p.trailTimer += dt;
  if (p.trailTimer > (p.weaponId === 'ember' ? 0.09 : 0.045)) {
    p.trailTimer = 0;
    ws.scene.spawnSmokePuff(
      p.x,
      p.y,
      p.weaponId === 'ember' ? 0.25 : 0.34,
      p.weaponId === 'ember' ? 0xf29f4b : 0xf7f1e3
    );
  }
}


export function detonateProjectile(ws, p) {
  if (!p.alive) return;
  p.alive = false;

  const hitSource = {
    attackerTeamId: p.owner?.teamId || null,
    attackerCharacterId: p.owner?.id || null,
    weaponId: p.statWeaponId || p.weaponId,
    weaponKind: p.kind,
    bounces: !!p.bounces || !!p.fromBouncyParent,
    windFactor: p.windFactor ?? 0,
  };

  switch (p.kind) {
    case 'cluster': {
      ws.scene.createExplosion(p.x, p.y, {
        damage: p.damage,
        blastRadius: p.blastRadius,
        craterRadius: p.craterRadius,
        knockback: p.knockback,
        upwardBias: p.upwardBoost || 220,
        confettiColors: ['#F2B23B', '#FBE69B', '#689C5B'],
        hitSource,
      });
      const count = p.clusterCount || 5;
      for (let i = 0; i < count; i++) {
        const spread = -Math.PI * 0.72 + (i / (count - 1)) * (Math.PI * 0.44);
        const spd = 135 + Math.random() * 105;
        ws._spawnProjectile({
          owner: p.owner,
          weaponId: 'yuzu_wedge',
          statWeaponId: p.statWeaponId || p.weaponId,
          kind: 'projectile',
          x: p.x,
          y: p.y - 6,
          vx: Math.cos(spread) * spd,
          vy: Math.sin(spread) * spd - 55,
          windFactor: 0.2,
          gravityFactor: 1.0,
          damage: Math.max(22, Math.round((p.damage || 28) * 0.85)),
          blastRadius: Math.max(38, p.blastRadius || 42),
          craterRadius: 28,
          knockback: 340,
          upwardBoost: 190,
          bounces: false,
          fromBouncyParent: true,
          initialOmega: (Math.cos(spread) >= 0 ? 1 : -1) * (3.2 + (spd / 240) * 3.2),
          angularDamping: 0.16,
        });
      }
      return;
    }

    case 'napalm': {
      ws.scene.createExplosion(p.x, p.y, {
        damage: p.damage,
        blastRadius: p.blastRadius + 14,
        craterRadius: p.craterRadius,
        knockback: p.knockback,
        upwardBias: p.upwardBoost || 150,
        confettiColors: ['#E78A47', '#FCE49A', '#D65A47'],
        hitSource,
      });
      const count = p.emberCount || 11;
      for (let i = 0; i < count; i++) {
        const a =
          -Math.PI * 0.82 + (i / (count - 1)) * Math.PI * 0.64 + (Math.random() - 0.5) * 0.12;
        const spd = 75 + Math.random() * 125;
        ws._spawnProjectile({
          owner: p.owner,
          weaponId: 'ember',
          statWeaponId: p.statWeaponId || p.weaponId,
          kind: 'projectile',
          x: p.x,
          y: p.y - 5,
          vx: Math.cos(a) * spd,
          vy: Math.sin(a) * spd - 42,
          windFactor: 0.45,
          gravityFactor: 0.95,
          damage: p.damage,
          blastRadius: p.blastRadius,
          craterRadius: p.craterRadius,
          knockback: p.knockback,
          upwardBoost: p.upwardBoost,
          bounces: true,
          restitution: 0.28,
          fuse: 0.65 + Math.random() * 0.65,
          initialOmega: (Math.cos(a) >= 0 ? 1 : -1) * (2.2 + (spd / 200) * 3.4),
          angularDamping: 0.28,
        });
      }
      return;
    }

    case 'geyser':
      ws.scene.createExplosion(p.x, p.y, {
        damage: p.damage,
        blastRadius: p.blastRadius,
        craterRadius: p.craterRadius,
        knockback: p.knockback,
        upwardBias: p.upwardBoost || 410,
        confettiColors: ['#76B5C5', '#F7F1E3', '#A8D0E2'],
        hitSource,
      });
      ws.fx.spawnGeyserPlume(p.x, p.y);
      return;

    default:
      ws.scene.createExplosion(p.x, p.y, {
        damage: p.damage,
        blastRadius: p.blastRadius,
        craterRadius: p.craterRadius,
        knockback: p.knockback,
        upwardBias: p.upwardBoost || 235,
        hitSource,
      });
      return;
  }
}


export function cleanupProjectile(ws, p) {
  if (p?.entityId) ws.ecs.destroyEntity(p.entityId);
  if (p.body && ws.scene.physicsWorld) {
    ws.scene.physicsWorld.removeBody(p.body);
    p.body = null;
  }
  if (p.sprite) p.sprite.destroy();
  if (p.fuseText) p.fuseText.destroy();
}

