'use strict';

/**
 * ECS-Backed Weapon & Dynamic Entity Coordinator (`WeaponSystem`).
 *
 * Orchestrates firing, fixed-timestep simulation, and interpolated rendering for
 * all dynamic combat entities by delegating to focused modules under `src/sim/weapons/`:
 *  - `projectileSystem.js` — ballistic spawn, flight, cluster/napalm/geyser detonation
 *  - `tacticalEntities.js` — airstrikes, proximity mines, and hopping walkers
 *  - `grappleSystem.js`    — parabolic grappling hook & bouncy Hooke's Law spring reel
 *  - `utilityActions.js`   — chargeable shovel digging, wooden barriers, and melee slam
 *
 * Every spawned entity is registered in `this.ecs` (`EcsWorld`) and emits domain
 * signals on `this.events` (`EventBus`) so audio/UI observers remain decoupled.
 */

import {
  WORLD_W,
  computeChargedWeaponSpeed,
  computeBoomerangAccel,
} from './constants.js';
import { WeaponEffectsPresenter } from '../art/weaponEffects.js';
import { lerp, lerpAngle } from '../physics/index.js';
import { EcsWorld } from '../ecs/world.js';
import { EventBus, SIM_EVENTS } from '../ecs/eventBus.js';
import { sfx } from '../audio/sfx.js';
import { WEAPON_CONFIG } from '../sim/weapons/weaponTables.js';
import {
  launchGrapplingHook,
  updateActiveGrapple,
  finishGrappleReel,
  cleanupGrapple,
} from '../sim/weapons/grappleSystem.js';
import {
  canPlaceBarrier,
  executeShovelDig,
  buildWoodenBarrier,
  executeMeleeSlam,
} from '../sim/weapons/utilityActions.js';
import {
  launchAirstrike,
  dropMine,
  spawnWalker,
  updateWalker,
  updateMines,
  cleanupMine,
} from '../sim/weapons/tacticalEntities.js';
import {
  resolveMuzzleSpawn,
  spawnProjectile,
  updateBallisticProjectile,
  detonateProjectile,
  cleanupProjectile,
} from '../sim/weapons/projectileSystem.js';

export class WeaponSystem {
  /**
   * @param {ecs?:EcsWorld, events?:EventBus} scene - Owning battle scene or headless simulator.
   */
  constructor(scene) {
    this.scene = scene;
    this.ecs = scene?.ecs || new EcsWorld();
    this.events = scene?.events || new EventBus();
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

  // --- Modular Weapon System Delegates (src/sim/weapons/*) ---
  canPlaceBarrier(scrap, weapon, cx, cy, angle) { return canPlaceBarrier(this, scrap, weapon, cx, cy, angle); }
  _resolveMuzzleSpawn(originX, originY, angle, dist, bounces) { return resolveMuzzleSpawn(this, originX, originY, angle, dist, bounces); }
  _executeShovelDig(scrap, weapon, angle, powerRatio = 0.5) { return executeShovelDig(this, scrap, weapon, angle, powerRatio); }
  _launchGrapplingHook(scrap, weapon, angle, powerRatio) { return launchGrapplingHook(this, scrap, weapon, angle, powerRatio); }
  _updateActiveGrapple(dt, terrain) { return updateActiveGrapple(this, dt, terrain); }
  _finishGrappleReel(g, earlyRelease = false) { return finishGrappleReel(this, g, earlyRelease); }
  _cleanupGrapple() { return cleanupGrapple(this); }
  _buildWoodenBarrier(scrap, weapon, targetPoint, angle) { return buildWoodenBarrier(this, scrap, weapon, targetPoint, angle); }
  _executeMeleeSlam(scrap, weapon, angle) { return executeMeleeSlam(this, scrap, weapon, angle); }
  _launchAirstrike(scrap, weapon, targetX) { return launchAirstrike(this, scrap, weapon, targetX); }
  _dropMine(scrap, weapon) { return dropMine(this, scrap, weapon); }
  _spawnWalker(scrap, weapon) { return spawnWalker(this, scrap, weapon); }
  _spawnProjectile(cfg) { return spawnProjectile(this, cfg); }
  _updateWalker(p, dt) { return updateWalker(this, p, dt); }
  _updateBallisticProjectile(p, dt) { return updateBallisticProjectile(this, p, dt); }
  _detonateProjectile(p) { return detonateProjectile(this, p); }
  _updateMines(dt) { return updateMines(this, dt); }
  _cleanupMine(m) { return cleanupMine(this, m); }
  _cleanupProjectile(p) { return cleanupProjectile(this, p); }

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
        if (plane.entityId) this.ecs.destroyEntity(plane.entityId);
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


  destroy() {
    this._cleanupGrapple();
    for (const p of this.projectiles) this._cleanupProjectile(p);
    for (const m of this.mines) this._cleanupMine(m);
    for (const a of this.airplanes) {
      if (a.entityId) this.ecs.destroyEntity(a.entityId);
      a.sprite.destroy();
    }
    this.projectiles = [];
    this.mines = [];
    this.airplanes = [];
  }
}
