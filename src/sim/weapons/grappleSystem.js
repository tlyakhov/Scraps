'use strict';

/**
 * Parabolic Grappling Hook & Hooke's Law Spring-Swing System.
 *
 * Manages the full lifecycle of the Grappling Hook utility:
 *  - Launching a gravity-affected parabolic hook from the Scrap's muzzle
 *  - Anchoring into solid terrain (or retracting cleanly when exceeding max rope length)
 *  - Elastic spring-tension reeling (`F = k * stretch - c * v_radial`) with boosted
 *    corner bounciness so Scraps vault cleanly over ledges and overhangs
 *  - Mantle release & early-release momentum preservation, tracked in `ws.ecs`
 */

import {
  WORLD_W,
  WATER_Y,
  GRAVITY,
  CHARACTER_RADIUS,
  UTILITY_CONFIG,
  computeChargedWeaponSpeed,
} from '../../game/constants.js';
import {
  RigidBody,
  CircleShape,
  CAT_PROJECTILE,
  CAT_TERRAIN,
} from '../../physics/index.js';
import { COMPONENT } from '../../ecs/world.js';
import { SIM_EVENTS } from '../../ecs/eventBus.js';
import { sfx } from '../../audio/sfx.js';
import { WEAPON_CONFIG } from './weaponTables.js';

export function launchGrapplingHook(ws, character, weapon, angle, powerRatio) {
  ws._cleanupGrappleForOwner(character);

  const clampedPower = Math.max(WEAPON_CONFIG.PROJECTILE_MIN_POWER, Math.min(1, powerRatio));
  const speed = computeChargedWeaponSpeed(weapon, clampedPower);
  const spawnX = character.centerX + Math.cos(angle) * WEAPON_CONFIG.SPAWN_MUZZLE_DIST;
  const spawnY = character.centerY + Math.sin(angle) * WEAPON_CONFIG.SPAWN_MUZZLE_DIST;
  const { ropeGfx, hookSprite } = ws.fx.createGrappleView(spawnX, spawnY);
  hookSprite.setRotation(angle);

  sfx.playLaunch(1.45);

  const grapple = {
    owner: character,
    weapon,
    phase: 'flying', // 'flying' | 'reeling'
    hookX: spawnX,
    hookY: spawnY,
    anchorX: spawnX,
    anchorY: spawnY,
    ropeGfx,
    hookSprite,
    body: null,
    age: 0,
    reelAge: 0,
    restLength: 0,
    bounceCooldown: 0,
    bounceCount: 0,
    maxRopeLength: weapon.maxRopeLength || UTILITY_CONFIG.GRAPPLE_MAX_ROPE_PX,
    reelSpeed: weapon.reelSpeed || UTILITY_CONFIG.GRAPPLE_REEL_SPEED,
    alive: true,
  };

  const body = new RigidBody({
    label: 'utility_grapple_hook',
    shape: new CircleShape(4),
    x: spawnX,
    y: spawnY,
    vx: Math.cos(angle) * speed,
    vy: Math.sin(angle) * speed,
    mass: 0.45,
    bullet: true,
    windScale: weapon.windFactor ?? 0,
    gravityScale: weapon.gravityFactor ?? 1.0,
    restitution: 0.0,
    linearDamping: 0,
    category: CAT_PROJECTILE,
    mask: CAT_TERRAIN,
    allowSleep: false,
    userData: grapple,
    onTerrainContact: (info) => {
      if (!grapple.alive || grapple.phase !== 'flying') return true;
      grapple.anchorX = info.x;
      grapple.anchorY = info.y;
      grapple.hookX = info.x;
      grapple.hookY = info.y;
      grapple.phase = 'reeling';
      grapple.reelAge = 0;
      const initDist = Math.hypot(info.x - character.centerX, info.y - character.centerY);
      grapple.restLength = Math.max(
        UTILITY_CONFIG.GRAPPLE_MIN_REST_LEN_PX,
        initDist * 0.88
      );
      grapple.bounceCooldown = 0;
      grapple.bounceCount = 0;
      body._destroyed = true;

      character.isGrappling = true;
      character.grounded = false;
      character.isKnocked = false;
      character.isTumbling = false;
      character.isSliding = false;
      character.isBackflipping = false;
      // Kick off with a crisp upward-and-inward spring impulse so grounded Scraps lift cleanly
      const ux = initDist > 1 ? (info.x - character.centerX) / initDist : character.facing;
      const uy = initDist > 1 ? (info.y - character.centerY) / initDist : -1;
      character.vx = ux * 110;
      character.vy = Math.min(-115, uy * 140 - 65);
      character.y -= 3;
      character.fallStartY = character.y;

      sfx.playGrappleClink();
      ws.scene.spawnPaperConfetti(info.x, info.y, 10, ['#CFD8DD', '#E7BA5E', '#FAF3E3']);
      ws.scene.spawnSmokePuff(info.x, info.y, 0.36, 0xf5ecdc);
      return true;
    },
    onWaterEnter: (b, wy) => {
      if (!grapple.alive) return;
      const W = ws.scene.worldW || WORLD_W;
      if (b.x > 0 && b.x < W) {
        sfx.playSplash();
        ws.scene.spawnWaterSplash(b.x, wy);
      }
      grapple.alive = false;
      b._destroyed = true;
    },
  });

  grapple.body = body;
  if (ws.scene.physicsWorld) ws.scene.physicsWorld.addBody(body);
  const entityId = ws.ecs.createEntity('grapple');
  grapple.entityId = entityId;
  ws.ecs.addComponent(entityId, COMPONENT.GRAPPLE, grapple);
  ws.activeGrapples.push(grapple);
  ws.events.emit(SIM_EVENTS.GRAPPLE_FIRED, { character, weapon, grapple });
}


export function updateActiveGrapple(ws, dt, terrain) {
  if (!ws.activeGrapples || ws.activeGrapples.length === 0) return;
  for (let i = ws.activeGrapples.length - 1; i >= 0; i--) {
    const g = ws.activeGrapples[i];
    _stepSingleGrapple(ws, g, dt, terrain);
  }
}

function _stepSingleGrapple(ws, g, dt, terrain) {
  if (!g) return;

  const owner = g.owner;
  if (!g.alive || !owner || !owner.alive) {
    ws._cleanupGrapple(g);
    return;
  }

  const W = ws.scene.worldW || WORLD_W;
  const wy = ws.scene.waterY || WATER_Y;

  switch (g.phase) {
    case 'flying': {
      g.age += dt;
      const b = g.body;
      if (b) {
        g.hookX = b.x;
        g.hookY = b.y;
        if (Math.hypot(b.vx, b.vy) > 12) {
          g.hookSprite.setRotation(Math.atan2(b.vy, b.vx));
        }
      }
      g.hookSprite.setPosition(g.hookX, g.hookY);

      const ropeDist = Math.hypot(g.hookX - owner.centerX, g.hookY - owner.centerY);
      ws.fx.drawGrappleRope(
        g.ropeGfx,
        owner.centerX,
        owner.centerY,
        g.hookX,
        g.hookY,
        false,
        Math.min(24, ropeDist * 0.06)
      );

      if (
        g.age > UTILITY_CONFIG.GRAPPLE_MAX_FLIGHT_SEC ||
        ropeDist > g.maxRopeLength ||
        g.hookX < -80 ||
        g.hookX > W + 80 ||
        g.hookY > wy + 30
      ) {
        ws._cleanupGrapple(g);
      }
      return;
    }

    case 'reeling': {
      g.reelAge += dt;
      if (g.bounceCooldown > 0) g.bounceCooldown = Math.max(0, g.bounceCooldown - dt);
      if (g.body && ws.scene.physicsWorld) {
        ws.scene.physicsWorld.removeBody(g.body);
        g.body = null;
      }

      // Pull toward a target slightly above the anchor so the Scrap arcs cleanly onto high ledges
      const targetX = g.anchorX;
      const targetY = g.anchorY - UTILITY_CONFIG.GRAPPLE_STEP_CLEARANCE_Y;
      const headOffset = owner.hull?.centerYOffset || 23;
      const dx = targetX - owner.x;
      const dy = targetY - owner.centerY;
      const dist = Math.hypot(dx, dy);

      if (
        dist <= UTILITY_CONFIG.GRAPPLE_ARRIVE_DIST_PX ||
        g.reelAge >= UTILITY_CONFIG.GRAPPLE_MAX_REEL_SEC
      ) {
        ws._finishGrappleReel(g, false);
        return;
      }

      // Smoothly winch in the spring rest length
      g.restLength = Math.max(
        UTILITY_CONFIG.GRAPPLE_MIN_REST_LEN_PX,
        g.restLength - g.reelSpeed * dt
      );

      const ux = dx / (dist || 1);
      const uy = dy / (dist || 1);
      const grav = ws.scene.gravity ?? GRAVITY;

      // Hooke's Law tension spring + gentle winch pull + radial damping (preserves tangential swing!)
      let ax = 0;
      let ay = grav * UTILITY_CONFIG.GRAPPLE_GRAVITY_SCALE;
      const stretch = dist - g.restLength;
      // Hooke's Law damped one-way tension spring (rope pulls only when taut, stretch > 0):
      //   a_radial = max(0, k_spring * (dist - restLength) - c_damp * (v . u_anchor))
      // Combined with steady winch acceleration along unit vector `u_anchor = (ux, uy)`,
      // this produces natural pendulum swinging and reliable corner-vaulting recoil.
      if (stretch > 0) {
        const springAccel = stretch * UTILITY_CONFIG.GRAPPLE_SPRING_STIFFNESS;
        const vRadial = owner.vx * ux + owner.vy * uy;
        const dampAccel = -vRadial * UTILITY_CONFIG.GRAPPLE_SPRING_DAMPING;
        const totalRadial = Math.max(0, springAccel + dampAccel);
        ax += ux * totalRadial;
        ay += uy * totalRadial;
      }
      // Steady winch tension keeps pulling toward the anchor even around corners/overhangs
      ax += ux * UTILITY_CONFIG.GRAPPLE_WINCH_ACCEL;
      ay += uy * UTILITY_CONFIG.GRAPPLE_WINCH_ACCEL;

      owner.vx += ax * dt;
      owner.vy += ay * dt;

      // Mild air drag & velocity cap for stable elastic swinging
      const drag = Math.pow(0.86, dt * 10);
      owner.vx *= drag;
      owner.vy *= drag;
      const spd = Math.hypot(owner.vx, owner.vy);
      if (spd > UTILITY_CONFIG.GRAPPLE_MAX_PULL_SPEED) {
        const s = UTILITY_CONFIG.GRAPPLE_MAX_PULL_SPEED / spd;
        owner.vx *= s;
        owner.vy *= s;
      }

      // Swept sub-stepped motion with high-restitution elastic terrain bouncing (never snaps on corners!)
      const totalMove = Math.hypot(owner.vx * dt, owner.vy * dt);
      const subSteps = Math.max(1, Math.min(8, Math.ceil(totalMove / 5)));
      const subDt = dt / subSteps;
      const probeR = UTILITY_CONFIG.GRAPPLE_PROBE_RADIUS_PX;
      const margin = 22;

      for (let stepIdx = 0; stepIdx < subSteps; stepIdx++) {
        let nextX = Math.max(margin, Math.min(W - margin, owner.x + owner.vx * subDt));
        let nextY = Math.max(headOffset + 8, owner.y + owner.vy * subDt);
        const nextCy = nextY - headOffset;

        let hitX = null;
        let hitY = null;
        let hitOx = 0;
        let hitOy = 0;
        if (terrain) {
          if (terrain.isSolid(nextX, nextCy)) {
            hitX = nextX;
            hitY = nextCy;
          } else {
            // 8-point circular perimeter probe around Scrap torso so corners/overhangs rebound cleanly
            const diagR = probeR * 0.7071;
            const offsets = [
              [probeR, 0],
              [-probeR, 0],
              [0, -probeR],
              [0, probeR],
              [diagR, -diagR],
              [-diagR, -diagR],
              [diagR, diagR],
              [-diagR, diagR],
            ];
            for (let k = 0; k < offsets.length; k++) {
              const ox = offsets[k][0];
              const oy = offsets[k][1];
              const px = nextX + ox;
              const py = nextCy + oy;
              if (terrain.isSolid(px, py)) {
                hitX = px;
                hitY = py;
                hitOx = ox;
                hitOy = oy;
                break;
              }
            }
          }
        }

        if (hitX !== null && terrain) {
          const rawN = terrain.getSurfaceNormal
            ? terrain.getSurfaceNormal(hitX, hitY)
            : null;
          let rawNx = rawN ? rawN.x : 0;
          let rawNy = rawN ? rawN.y : 0;
          if (Math.hypot(rawNx, rawNy) < 0.01) {
            if (hitOx !== 0 || hitOy !== 0) {
              rawNx = -hitOx;
              rawNy = -hitOy;
            } else {
              rawNx = -Math.sign(owner.vx || 1);
              rawNy = -1;
            }
          }
          const nLen = Math.hypot(rawNx, rawNy) || 1;
          const snx = rawNx / nLen;
          const sny = rawNy / nLen;

          // Push cleanly out of solid terrain along outward normal
          let outX = owner.x + snx * 2.5;
          let outY = owner.y + sny * 2.5;
          for (let push = 0; push < 6; push++) {
            const outCy = outY - headOffset;
            if (!terrain.isSolid(outX, outCy) && !terrain.isSolid(outX + hitOx, outCy + hitOy)) {
              break;
            }
            outX += snx * 2.5;
            outY += sny * 2.5;
          }
          owner.x = Math.max(margin, Math.min(W - margin, outX));
          owner.y = Math.max(headOffset + 8, outY);

          // Dramatically bouncy elastic rebound off corners/overhangs with slight tangential guide toward anchor
          const vn = owner.vx * snx + owner.vy * sny;
          if (vn < 0) {
            const rest = UTILITY_CONFIG.GRAPPLE_BOUNCE_RESTITUTION;
            const bounceImpulse = Math.max(
              -(1 + rest) * vn,
              UTILITY_CONFIG.GRAPPLE_MIN_CORNER_BOUNCE
            );
            owner.vx += snx * bounceImpulse;
            owner.vy += sny * bounceImpulse;

            // Add tangential assist along the surface toward the anchor so Scrap caroms around corners!
            const tx = -sny;
            const ty = snx;
            const tSign = tx * ux + ty * uy >= 0 ? 1 : -1;
            owner.vx += tx * tSign * 55;
            owner.vy += ty * tSign * 55;

            g.bounceCount += 1;
            if (g.bounceCooldown <= 0) {
              g.bounceCooldown = 0.14;
              sfx.playBounce(Math.min(1.0, 0.55 + Math.abs(vn) / 420));
              ws.scene.spawnSmokePuff(hitX, hitY, 0.34, 0xf7f1e3);
            }
          }
        } else {
          owner.x = nextX;
          owner.y = nextY;
        }

        if (owner.y > wy + 8) {
          ws._cleanupGrapple(g);
          owner.die?.(true);
          return;
        }
        if (Math.hypot(targetX - owner.x, targetY - (owner.y - headOffset)) <= UTILITY_CONFIG.GRAPPLE_ARRIVE_DIST_PX) {
          ws._finishGrappleReel(g, false);
          return;
        }
      }

      owner.facing = dx >= 0 ? 1 : -1;
      owner.fallStartY = owner.y;

      const curDist = Math.hypot(g.anchorX - owner.centerX, g.anchorY - owner.centerY);
      const sag = Math.max(0, Math.min(26, (g.restLength - curDist) * 0.22));
      g.hookSprite.setPosition(g.anchorX, g.anchorY);
      ws.fx.drawGrappleRope(
        g.ropeGfx,
        owner.centerX,
        owner.centerY,
        g.anchorX,
        g.anchorY,
        sag < 2,
        sag
      );
      return;
    }

    default:
      ws._cleanupGrapple(g);
      return;
  }
}


export function finishGrappleReel(ws, g, earlyRelease = false) {
  const owner = g?.owner;
  if (owner && owner.alive) {
    owner.isGrappling = false;
    owner.grounded = false;
    owner.isKnocked = false;
    owner.isTumbling = false;
    owner.fallStartY = owner.y;
    const dir = Math.sign(g.anchorX - owner.x) || owner.facing;
    owner.facing = dir;
    if (!earlyRelease) {
      // Gentle upward ledge-mantle hop so the Scrap lands cleanly on top of high ground!
      owner.vx = dir * UTILITY_CONFIG.GRAPPLE_MANTLE_VX;
      owner.vy = Math.min(owner.vy * 0.35, UTILITY_CONFIG.GRAPPLE_MANTLE_VY);
    } else {
      // Early release preserves live spring-swing momentum for acrobatic sling launches!
      owner.vy = Math.min(owner.vy, -110);
    }
    sfx.playJump(false);
  }
  ws._cleanupGrapple(g);
}


export function cleanupGrapple(ws, targetGrapple = null) {
  if (!ws.activeGrapples || ws.activeGrapples.length === 0) return;
  const list = targetGrapple ? [targetGrapple] : ws.activeGrapples.slice();
  for (const g of list) {
    if (!g) continue;
    if (g.owner) g.owner.isGrappling = false;
    if (g.body && ws.scene.physicsWorld) {
      ws.scene.physicsWorld.removeBody(g.body);
      g.body = null;
    }
    if (g.ropeGfx) g.ropeGfx.destroy();
    if (g.hookSprite) g.hookSprite.destroy();
    if (g?.entityId) ws.ecs.destroyEntity(g.entityId);
    const idx = ws.activeGrapples.indexOf(g);
    if (idx >= 0) ws.activeGrapples.splice(idx, 1);
  }
}

