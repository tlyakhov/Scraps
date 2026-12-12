'use strict';

import {
  WORLD_W,
  WATER_Y,
  GRAVITY,
  SCRAP_RADIUS,
  RETREAT_DURATION,
  UTILITY_CONFIG,
  COMBAT_CONFIG,
  computeChargedWeaponSpeed,
  computeBoomerangAccel,
  computeShovelDigSteps,
} from './constants.js';
import { getTeamRule } from './matchConfig.js';
import { WeaponEffectsPresenter } from '../art/weaponEffects.js';
import {
  RigidBody,
  CircleShape,
  CAT_PROJECTILE,
  CAT_MINE,
  CAT_WALKER,
  CAT_DEBRIS,
  CAT_TERRAIN,
  lerp,
  lerpAngle,
} from '../physics/index.js';
import { sfx } from '../audio/sfx.js';

const WEAPON_CONFIG = Object.freeze({
  SPAWN_MUZZLE_DIST: 24,
  SPREAD_OFFSETS: [-0.14, 0, 0.14],
  AIRSTRIKE_DEFAULT_OFFSET_X: 260,
  AIRSTRIKE_SPAWN_MARGIN_X: 90,
  AIRSTRIKE_ALTITUDE_Y: 92,
  AIRSTRIKE_SPEED: 560,
  AIRSTRIKE_BOMB_SPACING: 36,
  AIRSTRIKE_EXIT_MARGIN_X: 160,
  MINE_ARM_TIME_SEC: RETREAT_DURATION,
  MINE_TRIGGER_FUSE_SEC: 1.25,
  WALKER_MIN_DETONATE_AGE_SEC: 0.25,
  WALKER_RUN_SPEED: 155,
  WALKER_HOP_VX: 162,
  WALKER_HOP_VY: -205,
  BOOMERANG_RETURN_ACCEL: COMBAT_CONFIG.BOOMERANG_RETURN_ACCEL,
  BOOMERANG_SPIN_SPEED: 14,
  BOUNCY_SPIN_SPEED: 6,
  DEFAULT_SPIN_SPEED: 4,
  PROJECTILE_MIN_POWER: 0.0,
});

const WEAPON_TEX_MAP = {
  rocket: 'proj_rocket',
  grenade: 'proj_grenade',
  slingshot: 'proj_slingshot',
  yuzu_cluster: 'proj_yuzu',
  yuzu_wedge: 'proj_yuzu_wedge',
  hot_spring: 'proj_geyser',
  melon_mortar: 'proj_melon',
  acacia_dart: 'proj_dart',
  acorn: 'proj_acorn',
  boomerang_bone: 'proj_bone',
  zoomie_pup: 'proj_zoomie',
  squeaky_mine: 'proj_mine',
  yarn_bomb: 'proj_yarn',
  triple_claw: 'proj_claw',
  catnip_napalm: 'proj_napalm',
  ember: 'proj_ember',
  // Species weapon projectiles
  pouch_cluster: 'proj_pouch_cluster',
  outback_boomerang: 'proj_outback_boomerang',
  moss_boulder: 'proj_boulder',
  canopy_mortar: 'proj_melon',
  moss_mine: 'proj_mine',
  stampede_runner: 'proj_zoomie',
  shell_ricochet: 'proj_boulder',
  burrow_mortar: 'proj_boulder',
  scute_fan: 'proj_claw',
  ember_lantern: 'proj_napalm',
  acorn_sniper: 'proj_dart',
  leaf_boomerang: 'proj_banana',
  honeycomb_cluster: 'proj_honeycomb',
  timber_geyser: 'proj_geyser',
  pinecone_mortar: 'proj_coconut',
};

export class WeaponSystem {
  constructor(scene) {
    this.scene = scene;
    this.fx = new WeaponEffectsPresenter(scene);
    this.projectiles = [];
    this.mines = [];
    this.airplanes = [];
    this.activeGrapple = null;
  }

  hasActiveProjectiles() {
    return (
      !!this.activeGrapple ||
      this.projectiles.length > 0 ||
      this.airplanes.length > 0 ||
      this.mines.some((m) => m.triggered)
    );
  }

  getFocusObject() {
    if (this.activeGrapple) {
      if (this.activeGrapple.phase === 'reeling' && this.activeGrapple.owner) {
        return { x: this.activeGrapple.owner.x, y: this.activeGrapple.owner.centerY };
      }
      return { x: this.activeGrapple.hookX, y: this.activeGrapple.hookY };
    }
    if (this.projectiles.length > 0) return this.projectiles[0];
    if (this.airplanes.length > 0) return this.airplanes[0];
    return null;
  }

  /**
   * Validates whether a wooden plank barrier can be placed at (cx, cy, angle)
   * without exceeding build range, clipping world boundaries, or trapping any Scrap.
   */
  canPlaceBarrier(scrap, weapon, cx, cy, angle) {
    if (!scrap || !weapon) return false;
    const maxRange = weapon.buildRange || UTILITY_CONFIG.BARRIER_BUILD_RANGE_PX;
    if (Math.hypot(cx - scrap.centerX, cy - scrap.centerY) > maxRange) return false;

    const W = this.scene.worldW || WORLD_W;
    const wy = this.scene.waterY || WATER_Y;
    const margin = UTILITY_CONFIG.BARRIER_EDGE_MARGIN_PX;
    if (cx < margin || cx > W - margin || cy < margin || cy > wy - 14) return false;

    const halfW = (weapon.barrierLength || UTILITY_CONFIG.BARRIER_LENGTH_PX) * 0.5;
    const halfH = (weapon.barrierThickness || UTILITY_CONFIG.BARRIER_THICKNESS_PX) * 0.5;
    const pad = UTILITY_CONFIG.BARRIER_SCRAP_CLEARANCE_PX;
    const cos = Math.cos(-angle);
    const sin = Math.sin(-angle);

    for (const s of this.scene.scraps || []) {
      if (!s.alive) continue;
      const dx = s.centerX - cx;
      const dy = s.centerY - cy;
      const lx = dx * cos - dy * sin;
      const ly = dx * sin + dy * cos;
      if (Math.abs(lx) < halfW + pad && Math.abs(ly) < halfH + pad) {
        return false;
      }
    }
    return true;
  }

  _resolveMuzzleSpawn(originX, originY, angle, dist, bounces) {
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const terrain = this.scene.terrainPhysics;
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

  fireWeapon(scrap, powerRatio = 0.7, targetPoint = null) {
    const weapon = scrap.getSelectedWeapon();
    if (!weapon || weapon.ammo <= 0) return { fired: false };

    const angle = scrap.getWorldAimAngle();
    const muzzle = this._resolveMuzzleSpawn(
      scrap.centerX,
      scrap.centerY,
      angle,
      WEAPON_CONFIG.SPAWN_MUZZLE_DIST,
      !!weapon.bounces
    );
    const spawnX = muzzle.x;
    const spawnY = muzzle.y;

    scrap.playShootAnim();

    switch (weapon.kind) {
      case 'shovel':
        this._executeShovelDig(scrap, weapon, angle, powerRatio);
        scrap.consumeSelectedAmmo();
        return { fired: true, keepTurn: !!weapon.keepTurn, allowRetreat: true, asyncAction: false };

      case 'grapple':
        this._launchGrapplingHook(scrap, weapon, angle, powerRatio);
        scrap.consumeSelectedAmmo();
        return { fired: true, keepTurn: !!weapon.keepTurn, allowRetreat: true, asyncAction: true };

      case 'barrier': {
        if (!targetPoint) return { fired: false };
        const built = this._buildWoodenBarrier(scrap, weapon, targetPoint, angle);
        if (!built) {
          sfx.playBeep(260);
          return { fired: false };
        }
        scrap.consumeSelectedAmmo();
        return { fired: true, keepTurn: !!weapon.keepTurn, allowRetreat: true, asyncAction: false };
      }

      case 'melee':
        this._executeMeleeSlam(scrap, weapon, angle);
        scrap.consumeSelectedAmmo();
        return { fired: true, allowRetreat: true };

      case 'airstrike': {
        const tx = targetPoint
          ? targetPoint.x
          : scrap.x + scrap.facing * WEAPON_CONFIG.AIRSTRIKE_DEFAULT_OFFSET_X;
        this._launchAirstrike(scrap, weapon, tx);
        scrap.consumeSelectedAmmo();
        return { fired: true, allowRetreat: true };
      }

      case 'mine':
        this._dropMine(scrap, weapon);
        scrap.consumeSelectedAmmo();
        return { fired: true, allowRetreat: true };

      case 'walker':
        this._spawnWalker(scrap, weapon);
        scrap.consumeSelectedAmmo();
        return { fired: true, allowRetreat: true };

      case 'spread':
        sfx.playLaunch(1.35);
        for (const offset of WEAPON_CONFIG.SPREAD_OFFSETS) {
          const a = angle + offset;
          const m = this._resolveMuzzleSpawn(
            scrap.centerX,
            scrap.centerY,
            a,
            WEAPON_CONFIG.SPAWN_MUZZLE_DIST,
            false
          );
          this._spawnProjectile({
            owner: scrap,
            weaponId: weapon.id,
            statWeaponId: weapon.id,
            kind: 'projectile',
            x: m.x,
            y: m.y,
            vx: Math.cos(a) * weapon.maxSpeed,
            vy: Math.sin(a) * weapon.maxSpeed,
            windFactor: weapon.windFactor,
            gravityFactor: weapon.gravityFactor,
            damage: weapon.damage,
            blastRadius: weapon.blastRadius,
            craterRadius: weapon.craterRadius,
            knockback: weapon.knockback,
            upwardBoost: weapon.upwardBoost,
            bounces: false,
            orientToVelocity: true,
            immediateImpact: m.immediateImpact,
          });
        }
        scrap.consumeSelectedAmmo();
        return { fired: true, allowRetreat: true };

      case 'dart':
        sfx.playLaunch(1.65);
        this._spawnProjectile({
          owner: scrap,
          weaponId: weapon.id,
          statWeaponId: weapon.id,
          kind: 'projectile',
          x: spawnX,
          y: spawnY,
          vx: Math.cos(angle) * weapon.maxSpeed,
          vy: Math.sin(angle) * weapon.maxSpeed,
          windFactor: weapon.windFactor,
          gravityFactor: weapon.gravityFactor,
          damage: weapon.damage,
          blastRadius: weapon.blastRadius,
          craterRadius: weapon.craterRadius,
          knockback: weapon.knockback,
          upwardBoost: weapon.upwardBoost,
          bounces: false,
          orientToVelocity: true,
          immediateImpact: muzzle.immediateImpact,
        });
        return { fired: true, isMultiShot: true, allowRetreat: true };

      default: {
        const clampedPower = Math.max(WEAPON_CONFIG.PROJECTILE_MIN_POWER, Math.min(1, powerRatio));
        const speed = computeChargedWeaponSpeed(weapon, clampedPower);
        sfx.playLaunch(weapon.craterRadius >= 60 ? 0.72 : 1.0);
        if (weapon.id === 'rocket') {
          // Visible rocket-launcher muzzle burst & recoilless exhaust backblast puff
          this.scene.spawnSmokePuff?.(spawnX, spawnY, 0.56, 0xf7f1e3);
          this.scene.spawnSmokePuff?.(
            scrap.centerX - Math.cos(angle) * 18,
            scrap.centerY - Math.sin(angle) * 18,
            0.4,
            0xdcd2c0
          );
        }

        this._spawnProjectile({
          owner: scrap,
          weaponId: weapon.id,
          statWeaponId: weapon.id,
          kind: weapon.kind,
          x: spawnX,
          y: spawnY,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed,
          windFactor: weapon.windFactor ?? 0,
          gravityFactor: weapon.gravityFactor ?? 1,
          damage: weapon.damage,
          blastRadius: weapon.blastRadius,
          craterRadius: weapon.craterRadius,
          knockback: weapon.knockback,
          upwardBoost: weapon.upwardBoost,
          bounces: !!weapon.bounces,
          restitution: weapon.restitution ?? 0.55,
          fuse: weapon.fuse ?? null,
          clusterCount: weapon.clusterCount ?? 0,
          emberCount: weapon.emberCount ?? 0,
          orientToVelocity: weapon.id === 'rocket',
          immediateImpact: muzzle.immediateImpact,
          spinSpeed:
            weapon.kind === 'boomerang'
              ? WEAPON_CONFIG.BOOMERANG_SPIN_SPEED
              : weapon.bounces
                ? WEAPON_CONFIG.BOUNCY_SPIN_SPEED
                : WEAPON_CONFIG.DEFAULT_SPIN_SPEED,
          boomerangAccel:
            weapon.kind === 'boomerang'
              ? computeBoomerangAccel(angle, scrap.facing, clampedPower)
              : 0,
        });

        scrap.consumeSelectedAmmo();
        return { fired: true, allowRetreat: true };
      }
    }
  }

  triggerActiveWalker() {
    for (const p of this.projectiles) {
      if (p.kind === 'walker' && p.age > WEAPON_CONFIG.WALKER_MIN_DETONATE_AGE_SEC) {
        this._detonateProjectile(p);
        return true;
      }
    }
    return false;
  }

  releaseActiveGrapple() {
    if (!this.activeGrapple || this.activeGrapple.phase !== 'reeling') return false;
    this._finishGrappleReel(this.activeGrapple, true);
    return true;
  }

  _executeShovelDig(scrap, weapon, angle, powerRatio = 0.5) {
    const terrain = this.scene.terrainPhysics;
    const terrainArt = this.scene.terrainArt;
    if (!terrain) return;

    const clampedPower = Number.isFinite(powerRatio) ? Math.max(0, Math.min(1, powerRatio)) : 0;
    const steps = computeShovelDigSteps(weapon, clampedPower);
    const stepDist = weapon.digStepDist || UTILITY_CONFIG.SHOVEL_DIG_STEP_DIST_PX;
    const baseRadius = weapon.digRadius || UTILITY_CONFIG.SHOVEL_DIG_RADIUS_PX;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const W = this.scene.worldW || WORLD_W;
    const wy = this.scene.waterY || WATER_Y;

    let lastDigX = scrap.centerX + cos * UTILITY_CONFIG.SHOVEL_DIG_START_DIST_PX;
    let lastDigY = scrap.centerY + sin * UTILITY_CONFIG.SHOVEL_DIG_START_DIST_PX;
    let digBiome = null;
    const scoopPoints = [];

    for (let i = 0; i < steps; i++) {
      const d = UTILITY_CONFIG.SHOVEL_DIG_START_DIST_PX + i * stepDist;
      const cx = Math.max(24, Math.min(W - 24, scrap.centerX + cos * d));
      const cy = Math.max(
        UTILITY_CONFIG.SHOVEL_MIN_CARVE_Y_PX,
        Math.min(wy - 6, scrap.centerY + sin * d)
      );
      const biome = terrain.getBiomeDefAt(cx, cy);
      if (!digBiome) digBiome = biome;
      const biomeFactor = Math.max(0.75, Math.min(1.15, biome?.craterMult ?? 1.0));
      const radius = Math.max(14, Math.round(baseRadius * biomeFactor));
      const craterPoly = terrain.carveCraterMask(cx, cy, radius);
      if (Array.isArray(this.scene.carvedCraters)) {
        this.scene.carvedCraters.push({ cx: Math.round(cx), cy: Math.round(cy), r: radius });
      }
      if (terrainArt) terrainArt.paintCrater(craterPoly);
      this.scene.recordTerrainMutationForReplay?.();
      scoopPoints.push({ x: cx, y: cy });
      lastDigX = cx;
      lastDigY = cy;
    }

    // Gently nudge the Scrap into the freshly dug pocket if clear air (scales mildly with dig length)
    const stepForward =
      UTILITY_CONFIG.SHOVEL_STEP_FORWARD_MIN_PX +
      clampedPower * (UTILITY_CONFIG.SHOVEL_STEP_FORWARD_MAX_PX - UTILITY_CONFIG.SHOVEL_STEP_FORWARD_MIN_PX);
    const nextX = scrap.x + cos * stepForward;
    const nextY = scrap.y + sin * stepForward * 0.6;
    if (
      nextX > 24 &&
      nextX < W - 24 &&
      nextY < wy - 12 &&
      !terrain.isSolid(nextX, nextY - (scrap.hull?.centerYOffset || 14))
    ) {
      scrap.x = nextX;
      scrap.y = nextY;
      scrap.grounded = false;
      scrap.fallStartY = scrap.y;
    }

    // Lightly jostle any enemy Scrap caught along the carved tunnel
    for (const target of this.scene.scraps || []) {
      if (!target.alive || target === scrap) continue;
      const hitTunnel = scoopPoints.some(
        (pt) => Math.hypot(target.centerX - pt.x, target.centerY - pt.y) <= UTILITY_CONFIG.SHOVEL_NUDGE_RADIUS_PX
      );
      if (hitTunnel) {
        target.vx += cos * UTILITY_CONFIG.SHOVEL_NUDGE_IMPULSE_X;
        target.vy += UTILITY_CONFIG.SHOVEL_NUDGE_IMPULSE_Y;
        target.grounded = false;
        target.fallStartY = target.y;
      }
    }

    sfx.playDig();
    this.fx.playShovelDigFx(scrap.centerX, scrap.centerY, angle, baseRadius);
    const digColors = digBiome?.confettiColors || ['#B7855E', '#8E5E3E', '#F4ECDD'];
    this.scene.spawnPaperConfetti(lastDigX, lastDigY, 12 + steps * 2, digColors);
    this.scene.spawnSmokePuff(lastDigX, lastDigY, 0.45 + clampedPower * 0.25, 0xe8dcc4);
  }

  _launchGrapplingHook(scrap, weapon, angle, powerRatio) {
    if (this.activeGrapple) {
      this._cleanupGrapple();
    }

    const clampedPower = Math.max(WEAPON_CONFIG.PROJECTILE_MIN_POWER, Math.min(1, powerRatio));
    const speed = computeChargedWeaponSpeed(weapon, clampedPower);
    const spawnX = scrap.centerX + Math.cos(angle) * WEAPON_CONFIG.SPAWN_MUZZLE_DIST;
    const spawnY = scrap.centerY + Math.sin(angle) * WEAPON_CONFIG.SPAWN_MUZZLE_DIST;
    const { ropeGfx, hookSprite } = this.fx.createGrappleView(spawnX, spawnY);
    hookSprite.setRotation(angle);

    sfx.playLaunch(1.45);

    const grapple = {
      owner: scrap,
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
        const initDist = Math.hypot(info.x - scrap.centerX, info.y - scrap.centerY);
        grapple.restLength = Math.max(
          UTILITY_CONFIG.GRAPPLE_MIN_REST_LEN_PX,
          initDist * 0.88
        );
        grapple.bounceCooldown = 0;
        grapple.bounceCount = 0;
        body._destroyed = true;

        scrap.isGrappling = true;
        scrap.grounded = false;
        scrap.isKnocked = false;
        scrap.isTumbling = false;
        scrap.isSliding = false;
        scrap.isBackflipping = false;
        // Kick off with a crisp upward-and-inward spring impulse so grounded Scraps lift cleanly
        const ux = initDist > 1 ? (info.x - scrap.centerX) / initDist : scrap.facing;
        const uy = initDist > 1 ? (info.y - scrap.centerY) / initDist : -1;
        scrap.vx = ux * 110;
        scrap.vy = Math.min(-115, uy * 140 - 65);
        scrap.y -= 3;
        scrap.fallStartY = scrap.y;

        sfx.playGrappleClink();
        this.scene.spawnPaperConfetti(info.x, info.y, 10, ['#CFD8DD', '#E7BA5E', '#FAF3E3']);
        this.scene.spawnSmokePuff(info.x, info.y, 0.36, 0xf5ecdc);
        return true;
      },
      onWaterEnter: (b, wy) => {
        if (!grapple.alive) return;
        const W = this.scene.worldW || WORLD_W;
        if (b.x > 0 && b.x < W) {
          sfx.playSplash();
          this.scene.spawnWaterSplash(b.x, wy);
        }
        grapple.alive = false;
        b._destroyed = true;
      },
    });

    grapple.body = body;
    if (this.scene.physicsWorld) this.scene.physicsWorld.addBody(body);
    this.activeGrapple = grapple;
  }

  _updateActiveGrapple(dt, terrain) {
    const g = this.activeGrapple;
    if (!g) return;

    const owner = g.owner;
    if (!g.alive || !owner || !owner.alive) {
      this._cleanupGrapple();
      return;
    }

    const W = this.scene.worldW || WORLD_W;
    const wy = this.scene.waterY || WATER_Y;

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
        this.fx.drawGrappleRope(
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
          this._cleanupGrapple();
        }
        return;
      }

      case 'reeling': {
        g.reelAge += dt;
        if (g.bounceCooldown > 0) g.bounceCooldown = Math.max(0, g.bounceCooldown - dt);
        if (g.body && this.scene.physicsWorld) {
          this.scene.physicsWorld.removeBody(g.body);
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
          this._finishGrappleReel(g, false);
          return;
        }

        // Smoothly winch in the spring rest length
        g.restLength = Math.max(
          UTILITY_CONFIG.GRAPPLE_MIN_REST_LEN_PX,
          g.restLength - g.reelSpeed * dt
        );

        const ux = dx / (dist || 1);
        const uy = dy / (dist || 1);
        const grav = this.scene.gravity ?? GRAVITY;

        // Hooke's Law tension spring + gentle winch pull + radial damping (preserves tangential swing!)
        let ax = 0;
        let ay = grav * UTILITY_CONFIG.GRAPPLE_GRAVITY_SCALE;
        const stretch = dist - g.restLength;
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
                this.scene.spawnSmokePuff(hitX, hitY, 0.34, 0xf7f1e3);
              }
            }
          } else {
            owner.x = nextX;
            owner.y = nextY;
          }

          if (owner.y > wy + 8) {
            this._cleanupGrapple();
            owner.die?.(true);
            return;
          }
          if (Math.hypot(targetX - owner.x, targetY - (owner.y - headOffset)) <= UTILITY_CONFIG.GRAPPLE_ARRIVE_DIST_PX) {
            this._finishGrappleReel(g, false);
            return;
          }
        }

        owner.facing = dx >= 0 ? 1 : -1;
        owner.fallStartY = owner.y;

        const curDist = Math.hypot(g.anchorX - owner.centerX, g.anchorY - owner.centerY);
        const sag = Math.max(0, Math.min(26, (g.restLength - curDist) * 0.22));
        g.hookSprite.setPosition(g.anchorX, g.anchorY);
        this.fx.drawGrappleRope(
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
        this._cleanupGrapple();
        return;
    }
  }

  _finishGrappleReel(g, earlyRelease = false) {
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
    this._cleanupGrapple();
  }

  _cleanupGrapple() {
    const g = this.activeGrapple;
    if (!g) return;
    if (g.owner) g.owner.isGrappling = false;
    if (g.body && this.scene.physicsWorld) {
      this.scene.physicsWorld.removeBody(g.body);
      g.body = null;
    }
    if (g.ropeGfx) g.ropeGfx.destroy();
    if (g.hookSprite) g.hookSprite.destroy();
    this.activeGrapple = null;
  }

  _buildWoodenBarrier(scrap, weapon, targetPoint, angle) {
    const cx = targetPoint.x;
    const cy = targetPoint.y;
    if (!this.canPlaceBarrier(scrap, weapon, cx, cy, angle)) return false;

    const length = weapon.barrierLength || UTILITY_CONFIG.BARRIER_LENGTH_PX;
    const thickness = weapon.barrierThickness || UTILITY_CONFIG.BARRIER_THICKNESS_PX;
    const barrier = this.scene.terrainPhysics.addWoodenBarrier(cx, cy, angle, length, thickness);
    if (this.scene.terrainArt) {
      this.scene.terrainArt.paintWoodenBarrier(barrier);
      this.scene.recordTerrainMutationForReplay?.();
    }

    sfx.playWoodBuild();
    this.scene.spawnPaperConfetti(cx, cy, 18, ['#C78B54', '#9E6536', '#EBD082', '#F7F1E3']);
    this.scene.spawnSmokePuff(cx, cy, 0.55, 0xf2e6d0);
    return true;
  }

  _executeMeleeSlam(scrap, weapon, angle) {
    sfx.playWhack();
    const reach = weapon.range;
    const hitX = scrap.centerX + Math.cos(angle) * 32;
    const hitY = scrap.centerY + Math.sin(angle) * 26;

    this.fx.playMeleeSwingArc(scrap.centerX, scrap.centerY, angle);

    const dmgScale = getTeamRule(this.scene.rules, scrap.teamId).damageScale;
    const kbScale = this.scene.rules?.knockbackScale ?? 1.0;

    let hitAny = false;
    for (const target of this.scene.scraps) {
      if (!target.alive || target === scrap) continue;
      const dist = Math.hypot(target.centerX - hitX, target.centerY - hitY);
      if (dist <= reach) {
        hitAny = true;
        const knockDirX = Math.cos(angle);
        const knockDirY = Math.min(-0.55, Math.sin(angle) - 0.42);
        const len = Math.hypot(knockDirX, knockDirY) || 1;
        const scaledDmg = Math.max(1, Math.round(weapon.damage * dmgScale));
        target.applyDamage(
          scaledDmg,
          (knockDirX / len) * weapon.knockback * kbScale,
          ((knockDirY / len) * weapon.knockback - (weapon.upwardBoost || 180) * 0.45) * kbScale,
          {
            attackerTeamId: scrap.teamId,
            attackerScrapId: scrap.id,
            weaponId: weapon.id,
            weaponKind: 'melee',
            bounces: false,
            windFactor: 0,
          }
        );
        if (target.teamId !== scrap.teamId) {
          this.scene.recordTeamDamage(scrap.teamId, scaledDmg);
        }
        this.scene.spawnPaperConfetti(target.centerX, target.centerY, 18, [
          '#E7BA5E',
          '#F7F1E3',
          '#D65A47',
        ]);
      }
    }
    if (hitAny) {
      this.fx.playMeleeHitFeedback();
    }
  }

  _launchAirstrike(scrap, weapon, targetX) {
    const W = this.scene.worldW || WORLD_W;
    const dir = targetX >= scrap.x ? 1 : -1;
    const startX =
      dir === 1
        ? -WEAPON_CONFIG.AIRSTRIKE_SPAWN_MARGIN_X
        : W + WEAPON_CONFIG.AIRSTRIKE_SPAWN_MARGIN_X;
    const y = WEAPON_CONFIG.AIRSTRIKE_ALTITUDE_Y;
    const speed = WEAPON_CONFIG.AIRSTRIKE_SPEED * dir;
    const sprite = this.fx.createAirplaneSprite(startX, y, dir);

    sfx.playLaunch(0.85);

    // Lead bomb release horizontally so the carpet lands centered right on the player's target reticle!
    const g = (this.scene.gravity || 520) * 0.95;
    const dropY = y + 14;
    const targetGroundY =
      this.scene.terrainPhysics?.findTopGroundY(targetX) ?? ((this.scene.waterY || WATER_Y) - 260);
    const dy = Math.max(120, targetGroundY - dropY);
    const vy0 = 75;
    const tFall = (-vy0 + Math.sqrt(vy0 * vy0 + 2 * g * dy)) / Math.max(1, g);
    const driftX = speed * 0.22 * tFall;
    const releaseCenterX = Math.max(20, Math.min(W - 20, targetX - driftX));

    const dropXs = [];
    const half = (weapon.bombCount - 1) / 2;
    for (let i = 0; i < weapon.bombCount; i++) {
      dropXs.push(releaseCenterX + (i - half) * WEAPON_CONFIG.AIRSTRIKE_BOMB_SPACING * dir);
    }

    this.airplanes.push({
      owner: scrap,
      weapon,
      sprite,
      x: startX,
      y,
      vx: speed,
      dir,
      dropXs,
      nextDropIdx: 0,
    });
  }

  _dropMine(scrap, weapon) {
    sfx.playBounce(0.9);
    const dropPos = this._resolveMuzzleSpawn(
      scrap.x,
      scrap.y - 8,
      scrap.facing > 0 ? 0 : Math.PI,
      20,
      true
    );
    const mx = dropPos.x;
    const my = dropPos.y;
    const { sprite, indicator } = this.fx.createMineView('proj_mine', mx, my);

    const retreatArmSec =
      Number.isFinite(this.scene.retreatDuration) && this.scene.retreatDuration > 0
        ? this.scene.retreatDuration
        : WEAPON_CONFIG.MINE_ARM_TIME_SEC;

    const mine = {
      owner: scrap,
      weapon,
      sprite,
      indicator,
      body: null,
      x: mx,
      y: my,
      armTimer: retreatArmSec,
      armed: false,
      triggered: false,
      triggerFuse: WEAPON_CONFIG.MINE_TRIGGER_FUSE_SEC,
      blinkAcc: 0,
      alive: true,
    };

    const body = new RigidBody({
      label: 'weapon_mine',
      shape: new CircleShape(6),
      x: mx,
      y: my,
      vx: scrap.facing * 48,
      vy: -65,
      mass: 1.35,
      restitution: 0.28,
      staticFriction: 0.85,
      dynamicFriction: 0.65,
      linearDamping: 0.1,
      angularDamping: 0.4,
      category: CAT_MINE,
      mask: CAT_TERRAIN | CAT_DEBRIS | CAT_MINE,
      allowSleep: true,
      userData: mine,
      onWaterEnter: (b, wy) => {
        if (!mine.alive) return;
        mine.alive = false;
        b._destroyed = true;
        sfx.playSplash();
        this.scene.spawnWaterSplash(b.x, wy);
      },
    });
    mine.body = body;
    if (this.scene.physicsWorld) this.scene.physicsWorld.addBody(body);

    this.mines.push(mine);
  }

  _spawnWalker(scrap, weapon) {
    sfx.playLaunch(1.25);
    const dropPos = this._resolveMuzzleSpawn(
      scrap.x,
      scrap.y - 12,
      scrap.facing > 0 ? 0 : Math.PI,
      18,
      true
    );
    const sx = dropPos.x;
    const sy = dropPos.y;
    const { sprite, fuseText } = this.fx.createWalkerView(sx, sy, scrap.facing, weapon.fuse);

    const walker = {
      owner: scrap,
      weaponId: weapon.id,
      statWeaponId: weapon.id,
      kind: 'walker',
      sprite,
      fuseText,
      body: null,
      x: sx,
      y: sy,
      vx: scrap.facing * 155,
      vy: -130,
      dir: scrap.facing,
      fuse: weapon.fuse,
      age: 0,
      damage: weapon.damage,
      blastRadius: weapon.blastRadius,
      craterRadius: weapon.craterRadius,
      knockback: weapon.knockback,
      upwardBoost: weapon.upwardBoost,
      turnCd: 0,
      hopCd: 0,
      alive: true,
    };

    const body = new RigidBody({
      label: 'weapon_walker',
      shape: new CircleShape(8),
      x: sx,
      y: sy,
      vx: scrap.facing * 155,
      vy: -130,
      mass: 1.0,
      fixedRotation: true,
      restitution: 0.0,
      staticFriction: 0.1,
      dynamicFriction: 0.08,
      linearDamping: 0.0,
      category: CAT_WALKER,
      mask: CAT_TERRAIN,
      allowSleep: false,
      userData: walker,
      onTerrainContact: (info) => {
        if (!walker.alive) return;
        if (Math.abs(info.normalX) > 0.62 && walker.turnCd <= 0) {
          walker.dir *= -1;
          walker.turnCd = 0.18;
          body.setVelocity(walker.dir * 155, Math.min(body.vy, -90));
          walker.sprite.setFlipX(walker.dir < 0);
          sfx.playBounce(0.6);
        } else if (info.normalY < -0.45 && walker.hopCd <= 0) {
          walker.hopCd = 0.12;
          body.setVelocity(walker.dir * 162, -205);
          sfx.playBounce(0.5);
        }
      },
      onWaterEnter: (b, wy) => {
        if (!walker.alive) return;
        walker.alive = false;
        b._destroyed = true;
        sfx.playSplash();
        this.scene.spawnWaterSplash(b.x, wy);
      },
    });
    walker.body = body;
    if (this.scene.physicsWorld) this.scene.physicsWorld.addBody(body);

    this.projectiles.push(walker);
  }

  _spawnProjectile(cfg) {
    const tex = WEAPON_TEX_MAP[cfg.weaponId] || 'proj_rocket';
    const { sprite, fuseText } = this.fx.createProjectileView(
      tex,
      cfg.x,
      cfg.y,
      cfg.fuse,
      cfg.weaponId === 'ember' ? 0.85 : 0.76
    );

    const p = {
      ...cfg,
      sprite,
      fuseText,
      body: null,
      age: 0,
      trailTimer: 0,
      alive: true,
    };

    const body = new RigidBody({
      label: `proj_${cfg.weaponId}`,
      shape: new CircleShape(4.5),
      x: cfg.x,
      y: cfg.y,
      vx: cfg.vx,
      vy: cfg.vy,
      mass: 0.6,
      bullet: true,
      windScale: cfg.windFactor ?? 0,
      gravityScale: cfg.gravityFactor ?? 1,
      restitution: cfg.restitution ?? 0.55,
      linearDamping: 0,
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
        this._detonateProjectile(p);
        return true;
      },
      onWaterEnter: (b, wy) => {
        if (!p.alive) return;
        const W = this.scene.worldW || WORLD_W;
        if (b.x > 0 && b.x < W) {
          sfx.playSplash();
          this.scene.spawnWaterSplash(b.x, wy);
        }
        p.alive = false;
        b._destroyed = true;
      },
    });
    p.body = body;
    if (this.scene.physicsWorld) this.scene.physicsWorld.addBody(body);

    this.projectiles.push(p);

    if (cfg.immediateImpact && !cfg.bounces) {
      body._destroyed = true;
      this._detonateProjectile(p);
    }
    return p;
  }

  /**
   * Fixed-timestep simulation pass for airplanes, ballistic projectiles, walkers, mines, and grapple.
   */
  stepSimulation(dt, terrain, wind) {
    for (let i = this.airplanes.length - 1; i >= 0; i--) {
      const plane = this.airplanes[i];
      plane.prevX = plane.x;
      plane.prevY = plane.y;
      plane.x += plane.vx * dt;

      while (
        plane.nextDropIdx < plane.dropXs.length &&
        ((plane.dir === 1 && plane.x >= plane.dropXs[plane.nextDropIdx]) ||
          (plane.dir === -1 && plane.x <= plane.dropXs[plane.nextDropIdx]))
      ) {
        plane.nextDropIdx++;
        sfx.playLaunch(1.3);
        this._spawnProjectile({
          owner: plane.owner,
          weaponId: 'acorn',
          statWeaponId: plane.weapon.id,
          kind: 'projectile',
          x: plane.x,
          y: plane.y + 14,
          vx: plane.vx * 0.22,
          vy: 75,
          windFactor: 0.2,
          gravityFactor: 0.95,
          damage: plane.weapon.damage,
          blastRadius: plane.weapon.blastRadius,
          craterRadius: plane.weapon.craterRadius,
          knockback: plane.weapon.knockback,
          upwardBoost: plane.weapon.upwardBoost,
          bounces: false,
          spinSpeed: 5,
        });
      }

      const W = this.scene.worldW || WORLD_W;
      if (plane.x < -160 || plane.x > W + 160) {
        plane.sprite.destroy();
        this.airplanes.splice(i, 1);
      }
    }

    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      if (!p.alive) {
        this._cleanupProjectile(p);
        this.projectiles.splice(i, 1);
        continue;
      }

      p.prevRot = p.simRot ?? (p.sprite?.rotation || 0);
      p.age += dt;
      if (p.kind === 'walker') {
        this._updateWalker(p, dt, terrain);
      } else {
        this._updateBallisticProjectile(p, dt, terrain, wind);
      }

      if (!p.alive) {
        this._cleanupProjectile(p);
        this.projectiles.splice(i, 1);
      }
    }

    this._updateMines(dt, terrain);
    this._updateActiveGrapple(dt, terrain);
  }

  /**
   * Render pass: positions airplanes, projectiles, walkers, and mines at their
   * interpolated poses `alpha` in [0, 1].
   */
  render(_renderDt, alpha = 1) {
    for (let i = 0; i < this.airplanes.length; i++) {
      const plane = this.airplanes[i];
      const rx = lerp(plane.prevX ?? plane.x, plane.x, alpha);
      const ry = lerp(plane.prevY ?? plane.y, plane.y, alpha);
      plane.sprite.setPosition(rx, ry + Math.sin(rx * 0.02) * 3);
    }

    for (let i = 0; i < this.projectiles.length; i++) {
      const p = this.projectiles[i];
      if (!p.alive || !p.sprite) continue;
      const pose = p.body?.getInterpolatedTransform
        ? p.body.getInterpolatedTransform(alpha)
        : { x: p.x, y: p.y, angle: p.simRot || 0 };
      p.sprite.setPosition(pose.x, pose.y);
      if (p.kind === 'walker') {
        p.sprite.setRotation(Math.sin(p.age * 16) * 0.18);
        if (p.fuseText) {
          p.fuseText.setText(`${Math.max(1, Math.ceil(p.fuse))}`);
          p.fuseText.setPosition(pose.x, pose.y - 24);
        }
      } else {
        const r = lerpAngle(p.prevRot ?? (p.simRot || 0), p.simRot ?? pose.angle, alpha);
        p.sprite.setRotation(r);
        if (p.fuseText && p.fuse !== null && p.fuse !== undefined) {
          p.fuseText.setText(`${Math.max(1, Math.ceil(p.fuse))}`);
          p.fuseText.setPosition(pose.x, pose.y - 20);
        }
      }
    }

    for (let i = 0; i < this.mines.length; i++) {
      const m = this.mines[i];
      if (!m.alive || !m.sprite) continue;
      const pose = m.body?.getInterpolatedTransform
        ? m.body.getInterpolatedTransform(alpha)
        : { x: m.x, y: m.y, angle: 0 };
      m.sprite.setPosition(pose.x, pose.y);
      m.sprite.setRotation(pose.angle);
      if (m.indicator) {
        m.indicator.clear();
        if (m.triggered) {
          if (Math.floor(m.triggerFuse * 12) % 2 === 0) {
            m.indicator.fillStyle(0xe85a47, 1);
            m.indicator.fillCircle(pose.x, pose.y - 9, 4.5);
          }
        } else if (m.armed && Math.floor(performance.now() / 550) % 2 === 0) {
          m.indicator.fillStyle(0xd95d4b, 0.9);
          m.indicator.fillCircle(pose.x, pose.y - 8, 3);
        }
      }
    }
  }

  update(dt, terrain, wind) {
    this.stepSimulation(dt, terrain, wind);
    this.render(dt, 1);
  }

  _updateWalker(p, dt) {
    p.fuse -= dt;
    if (p.turnCd > 0) p.turnCd -= dt;
    if (p.hopCd > 0) p.hopCd -= dt;

    const b = p.body;
    const W = this.scene.worldW || WORLD_W;

    if (b) {
      // World edge wall turnaround
      if ((b.x < 24 && p.dir < 0) || (b.x > W - 24 && p.dir > 0)) {
        p.dir *= -1;
        b.setVelocity(p.dir * 155, b.vy);
        p.sprite.setFlipX(p.dir < 0);
        sfx.playBounce(0.6);
      }
      // Keep constant horizontal scamper speed
      if (Math.abs(b.vx) < 90) {
        b.vx = p.dir * 155;
      }
      p.x = b.x;
      p.y = b.y;
      p.vx = b.vx;
      p.vy = b.vy;
    }

    if (p.fuseText) {
      p.fuseText.setText(`${Math.max(1, Math.ceil(p.fuse))}`);
      p.fuseText.setPosition(p.x, p.y - 24);
    }

    p.sprite.setPosition(p.x, p.y);
    p.sprite.setRotation(Math.sin(p.age * 16) * 0.18);

    if (p.age > 0.35) {
      for (const s of this.scene.scraps) {
        if (!s.alive || (s === p.owner && p.age < 1.0)) continue;
        if (Math.hypot(s.centerX - p.x, s.centerY - p.y) < SCRAP_RADIUS + 11) {
          this._detonateProjectile(p);
          return;
        }
      }
    }

    if (p.fuse <= 0) {
      this._detonateProjectile(p);
    }
  }

  _updateBallisticProjectile(p, dt) {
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
        this._detonateProjectile(p);
        return;
      }
    }

    const W = this.scene.worldW || WORLD_W;
    if (p.x < -260 || p.x > W + 260 || (p.gravityFactor === 0 && p.y < -360)) {
      p.alive = false;
      return;
    }

    // Check direct hits against alive Scraps
    for (const sc of this.scene.scraps) {
      if (!sc.alive) continue;
      if (sc === p.owner && p.age < 0.16) continue;
      const dist = Math.hypot(sc.centerX - p.x, sc.centerY - p.y);
      if (dist < SCRAP_RADIUS + 6) {
        if (p.bounces && b) {
          const dx = (p.x - sc.centerX) / (dist || 1);
          const dy = (p.y - sc.centerY) / (dist || 1);
          const dot = b.vx * dx + b.vy * dy;
          if (dot < 0) {
            b.setVelocity((b.vx - 2 * dot * dx) * 0.5, (b.vy - 2 * dot * dy) * 0.5);
            b.setPosition(sc.centerX + dx * (SCRAP_RADIUS + 7), sc.centerY + dy * (SCRAP_RADIUS + 7));
            p.x = b.x;
            p.y = b.y;
            sfx.playBounce(0.6);
          }
        } else {
          this._detonateProjectile(p);
          return;
        }
      }
    }

    if (p.orientToVelocity) {
      p.simRot = Math.atan2(p.vy, p.vx);
    } else if (p.spinSpeed) {
      p.simRot = (p.simRot ?? (p.sprite?.rotation || 0)) + p.spinSpeed * dt * (p.vx >= 0 ? 1 : -1);
    } else if (b) {
      p.simRot = b.angle;
    }

    p.trailTimer += dt;
    if (p.trailTimer > (p.weaponId === 'ember' ? 0.09 : 0.045)) {
      p.trailTimer = 0;
      this.scene.spawnSmokePuff(
        p.x,
        p.y,
        p.weaponId === 'ember' ? 0.25 : 0.34,
        p.weaponId === 'ember' ? 0xf29f4b : 0xf7f1e3
      );
    }
  }

  _detonateProjectile(p) {
    if (!p.alive) return;
    p.alive = false;

    const hitSource = {
      attackerTeamId: p.owner?.teamId || null,
      attackerScrapId: p.owner?.id || null,
      weaponId: p.statWeaponId || p.weaponId,
      weaponKind: p.kind,
      bounces: !!p.bounces || !!p.fromBouncyParent,
      windFactor: p.windFactor ?? 0,
    };

    switch (p.kind) {
      case 'cluster': {
        this.scene.createExplosion(p.x, p.y, {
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
          this._spawnProjectile({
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
            spinSpeed: 10,
          });
        }
        return;
      }

      case 'napalm': {
        this.scene.createExplosion(p.x, p.y, {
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
          this._spawnProjectile({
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
            spinSpeed: 9,
          });
        }
        return;
      }

      case 'geyser':
        this.scene.createExplosion(p.x, p.y, {
          damage: p.damage,
          blastRadius: p.blastRadius,
          craterRadius: p.craterRadius,
          knockback: p.knockback,
          upwardBias: p.upwardBoost || 410,
          confettiColors: ['#76B5C5', '#F7F1E3', '#A8D0E2'],
          hitSource,
        });
        this.fx.spawnGeyserPlume(p.x, p.y);
        return;

      default:
        this.scene.createExplosion(p.x, p.y, {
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

  _updateMines(dt) {
    const W = this.scene.worldW || WORLD_W;
    for (let i = this.mines.length - 1; i >= 0; i--) {
      const m = this.mines[i];
      if (!m.alive) {
        this._cleanupMine(m);
        this.mines.splice(i, 1);
        continue;
      }

      if (m.body) {
        m.body.x = Math.max(20, Math.min(W - 20, m.body.x));
        m.x = m.body.x;
        m.y = m.body.y;
        m.sprite.setPosition(m.x, m.y);
        m.sprite.setRotation(m.body.angle);
      } else {
        m.sprite.setPosition(m.x, m.y);
      }

      if (!m.armed) {
        m.armTimer -= dt;
        if (m.armTimer <= 0) m.armed = true;
      }

      if (m.armed && !m.triggered) {
        for (const s of this.scene.scraps) {
          if (!s.alive) continue;
          if (Math.hypot(s.centerX - m.x, s.centerY - m.y) < 42) {
            m.triggered = true;
            sfx.playBeep(880);
            break;
          }
        }
      }

      m.indicator.clear();
      if (m.triggered) {
        m.triggerFuse -= dt;
        m.blinkAcc += dt;
        if (m.blinkAcc > 0.22) {
          m.blinkAcc = 0;
          sfx.playBeep(1040);
        }
        if (Math.floor(m.triggerFuse * 12) % 2 === 0) {
          m.indicator.fillStyle(0xe85a47, 1);
          m.indicator.fillCircle(m.x, m.y - 9, 4.5);
        }
        if (m.triggerFuse <= 0) {
          this.scene.createExplosion(m.x, m.y, {
            damage: m.weapon.damage,
            blastRadius: m.weapon.blastRadius,
            craterRadius: m.weapon.craterRadius,
            knockback: m.weapon.knockback,
            upwardBias: m.weapon.upwardBoost || 290,
            hitSource: {
              attackerTeamId: m.owner?.teamId || null,
              attackerScrapId: m.owner?.id || null,
              weaponId: m.weapon.id,
              weaponKind: 'mine',
              bounces: false,
              windFactor: 0,
            },
          });
          this._cleanupMine(m);
          this.mines.splice(i, 1);
        }
      } else if (m.armed) {
        if (Math.floor(performance.now() / 550) % 2 === 0) {
          m.indicator.fillStyle(0xd95d4b, 0.9);
          m.indicator.fillCircle(m.x, m.y - 8, 3);
        }
      }
    }
  }

  _cleanupMine(m) {
    if (m.body && this.scene.physicsWorld) {
      this.scene.physicsWorld.removeBody(m.body);
      m.body = null;
    }
    if (m.sprite) m.sprite.destroy();
    if (m.indicator) m.indicator.destroy();
  }

  _cleanupProjectile(p) {
    if (p.body && this.scene.physicsWorld) {
      this.scene.physicsWorld.removeBody(p.body);
      p.body = null;
    }
    if (p.sprite) p.sprite.destroy();
    if (p.fuseText) p.fuseText.destroy();
  }

  destroy() {
    this._cleanupGrapple();
    for (const p of this.projectiles) this._cleanupProjectile(p);
    for (const m of this.mines) this._cleanupMine(m);
    for (const a of this.airplanes) a.sprite.destroy();
    this.projectiles = [];
    this.mines = [];
    this.airplanes = [];
  }
}
