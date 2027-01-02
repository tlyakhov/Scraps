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
  CTF_CONFIG,
  computeChargedWeaponSpeed,
  computeBoomerangAccel,
} from './constants.js';
import { WeaponEffectsPresenter } from '../art/weaponEffects.js';
import { lerp, lerpAngle } from '../physics/index.js';
import { EcsWorld } from '../ecs/world.js';
import { EventBus, SIM_EVENTS } from '../ecs/eventBus.js';
import { sfx } from '../audio/sfx.js';
import { WEAPON_CONFIG, getWeaponCooldownSec } from '../sim/weapons/weaponTables.js';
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
    this.activeGrapples = [];
  }

  get activeGrapple() {
    return this.activeGrapples[0] || null;
  }

  set activeGrapple(val) {
    if (!val) {
      this.activeGrapples = [];
    } else if (!this.activeGrapples.includes(val)) {
      this.activeGrapples = [val];
    }
  }

  getGrappleForOwner(owner) {
    if (!owner) return this.activeGrapples[0] || null;
    return this.activeGrapples.find((g) => g.owner === owner) || null;
  }

  hasActiveProjectiles() {
    return (
      this.activeGrapples.length > 0 ||
      this.projectiles.length > 0 ||
      this.airplanes.length > 0 ||
      this.mines.some((m) => m.triggered)
    );
  }

  getFocusObject(preferredOwner = null) {
    const ownedGrapple = preferredOwner ? this.getGrappleForOwner(preferredOwner) : this.activeGrapples[0];
    if (ownedGrapple) {
      if (ownedGrapple.phase === 'reeling' && ownedGrapple.owner) {
        return { x: ownedGrapple.owner.x, y: ownedGrapple.owner.centerY };
      }
      return { x: ownedGrapple.hookX, y: ownedGrapple.hookY };
    }
    if (this.projectiles.length > 0) return this.projectiles[0];
    if (this.airplanes.length > 0) return this.airplanes[0];
    return null;
  }

  // --- Modular Weapon System Delegates (src/sim/weapons/*) ---
  canPlaceBarrier(character, weapon, cx, cy, angle) { return canPlaceBarrier(this, character, weapon, cx, cy, angle); }
  _resolveMuzzleSpawn(originX, originY, angle, dist, bounces) { return resolveMuzzleSpawn(this, originX, originY, angle, dist, bounces); }
  _executeShovelDig(character, weapon, angle, powerRatio = 0.5) { return executeShovelDig(this, character, weapon, angle, powerRatio); }
  _launchGrapplingHook(character, weapon, angle, powerRatio) { return launchGrapplingHook(this, character, weapon, angle, powerRatio); }
  _updateActiveGrapple(dt, terrain) { return updateActiveGrapple(this, dt, terrain); }
  _finishGrappleReel(g, earlyRelease = false) { return finishGrappleReel(this, g, earlyRelease); }
  _cleanupGrapple(g = null) { return cleanupGrapple(this, g); }
  _cleanupGrappleForOwner(owner) {
    const existing = this.getGrappleForOwner(owner);
    if (existing) cleanupGrapple(this, existing);
  }
  _buildWoodenBarrier(character, weapon, targetPoint, angle) { return buildWoodenBarrier(this, character, weapon, targetPoint, angle); }
  _executeMeleeSlam(character, weapon, angle) { return executeMeleeSlam(this, character, weapon, angle); }
  _launchAirstrike(character, weapon, targetX) { return launchAirstrike(this, character, weapon, targetX); }
  _dropMine(character, weapon) { return dropMine(this, character, weapon); }
  _spawnWalker(character, weapon) { return spawnWalker(this, character, weapon); }
  _spawnProjectile(cfg) { return spawnProjectile(this, cfg); }
  _updateWalker(p, dt) { return updateWalker(this, p, dt); }
  _updateBallisticProjectile(p, dt) { return updateBallisticProjectile(this, p, dt); }
  _detonateProjectile(p) { return detonateProjectile(this, p); }
  _updateMines(dt) { return updateMines(this, dt); }
  _cleanupMine(m) { return cleanupMine(this, m); }
  _cleanupProjectile(p) { return cleanupProjectile(this, p); }

  _applyWeaponCooldown(character, weapon, overrideSec = null) {
    const scale = this.scene?.rules?.cooldownScale ?? 1.0;
    const cd = overrideSec !== null ? overrideSec : getWeaponCooldownSec(weapon, scale);
    character.fireCooldown = cd;
    character.fireCooldownMax = Math.max(0.1, cd);
    return cd;
  }

  fireWeapon(character, powerRatio = 0.7, targetPoint = null, opts = {}) {
    const weapon = character.getSelectedWeapon();
    if (!weapon || weapon.ammo <= 0) return { fired: false };
    if (!opts.ignoreCooldown && typeof character.canFireNow === 'function' && !character.canFireNow()) {
      return { fired: false, onCooldown: true };
    }

    const angle = character.getWorldAimAngle();
    const muzzle = this._resolveMuzzleSpawn(
      character.centerX,
      character.centerY,
      angle,
      WEAPON_CONFIG.SPAWN_MUZZLE_DIST,
      !!weapon.bounces
    );
    const spawnX = muzzle.x;
    const spawnY = muzzle.y;

    character.playShootAnim();

    switch (weapon.kind) {
      case 'shovel': {
        this._executeShovelDig(character, weapon, angle, powerRatio);
        character.consumeSelectedAmmo();
        const cooldownSec = this._applyWeaponCooldown(character, weapon);
        return { fired: true, cooldownSec, asyncAction: false };
      }

      case 'grapple': {
        this._launchGrapplingHook(character, weapon, angle, powerRatio);
        character.consumeSelectedAmmo();
        const cooldownSec = this._applyWeaponCooldown(character, weapon);
        return { fired: true, cooldownSec, asyncAction: true };
      }

      case 'barrier': {
        if (!targetPoint) return { fired: false };
        const built = this._buildWoodenBarrier(character, weapon, targetPoint, angle);
        if (!built) {
          sfx.playBeep(260);
          return { fired: false };
        }
        character.consumeSelectedAmmo();
        const cooldownSec = this._applyWeaponCooldown(character, weapon);
        return { fired: true, cooldownSec, asyncAction: false };
      }

      case 'melee': {
        this._executeMeleeSlam(character, weapon, angle);
        character.consumeSelectedAmmo();
        const cooldownSec = this._applyWeaponCooldown(character, weapon);
        return { fired: true, cooldownSec };
      }

      case 'airstrike': {
        const tx = targetPoint
          ? targetPoint.x
          : character.x + character.facing * WEAPON_CONFIG.AIRSTRIKE_DEFAULT_OFFSET_X;
        this._launchAirstrike(character, weapon, tx);
        character.consumeSelectedAmmo();
        const cooldownSec = this._applyWeaponCooldown(character, weapon);
        return { fired: true, cooldownSec };
      }

      case 'mine': {
        this._dropMine(character, weapon);
        character.consumeSelectedAmmo();
        const cooldownSec = this._applyWeaponCooldown(character, weapon);
        return { fired: true, cooldownSec };
      }

      case 'walker': {
        this._spawnWalker(character, weapon);
        character.consumeSelectedAmmo();
        const cooldownSec = this._applyWeaponCooldown(character, weapon);
        return { fired: true, cooldownSec };
      }

      case 'spread': {
        sfx.playLaunch(1.35);
        for (const offset of WEAPON_CONFIG.SPREAD_OFFSETS) {
          const a = angle + offset;
          const m = this._resolveMuzzleSpawn(
            character.centerX,
            character.centerY,
            a,
            WEAPON_CONFIG.SPAWN_MUZZLE_DIST,
            false
          );
          this._spawnProjectile({
            owner: character,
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
        character.consumeSelectedAmmo();
        const cooldownSec = this._applyWeaponCooldown(character, weapon);
        return { fired: true, cooldownSec };
      }

      case 'dart': {
        sfx.playLaunch(1.65);
        this._spawnProjectile({
          owner: character,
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
        const totalShots = weapon.shotsPerTurn || 1;
        if (totalShots > 1) {
          if (character.multiShotWeaponId === weapon.id && character.multiShotRemaining > 0) {
            character.multiShotRemaining -= 1;
          } else {
            character.multiShotWeaponId = weapon.id;
            character.multiShotRemaining = totalShots - 1;
          }
          if (character.multiShotRemaining > 0) {
            character.multiShotTimer = CTF_CONFIG.MULTI_SHOT_WINDOW_SEC;
            const shortCd = this._applyWeaponCooldown(
              character,
              weapon,
              WEAPON_CONFIG.INTER_MULTISHOT_COOLDOWN_SEC
            );
            return { fired: true, isMultiShot: true, cooldownSec: shortCd };
          }
          character.multiShotWeaponId = null;
          character.multiShotTimer = 0;
        }
        character.consumeSelectedAmmo();
        const cooldownSec = this._applyWeaponCooldown(character, weapon);
        return { fired: true, isMultiShot: true, cooldownSec };
      }

      default: {
        const clampedPower = Math.max(WEAPON_CONFIG.PROJECTILE_MIN_POWER, Math.min(1, powerRatio));
        const speed = computeChargedWeaponSpeed(weapon, clampedPower);
        sfx.playLaunch(weapon.craterRadius >= 60 ? 0.72 : 1.0);
        if (weapon.id === 'rocket') {
          // Visible rocket-launcher muzzle burst & recoilless exhaust backblast puff
          this.scene.spawnSmokePuff?.(spawnX, spawnY, 0.56, 0xf7f1e3);
          this.scene.spawnSmokePuff?.(
            character.centerX - Math.cos(angle) * 18,
            character.centerY - Math.sin(angle) * 18,
            0.4,
            0xdcd2c0
          );
        }

        // Launch angular velocity scales physically with throw speed: gentle drops barely
        // rotate, fast throws carry natural wrist-flick tumble, and boomerangs maintain
        // steady gyroscopic spin in their initial throw direction across apex reversal.
        const throwDir = Math.cos(angle) >= 0 ? 1 : -1;
        let initialOmega;
        if (weapon.kind === 'boomerang') {
          const gyroScale = Math.min(1, Math.max(0.12, speed / 340));
          initialOmega = throwDir * WEAPON_CONFIG.BOOMERANG_SPIN_SPEED * gyroScale;
        } else if (weapon.id === 'rocket') {
          initialOmega = 0;
        } else {
          const maxSpin = weapon.bounces
            ? WEAPON_CONFIG.BOUNCY_MAX_LAUNCH_SPIN
            : WEAPON_CONFIG.DEFAULT_MAX_LAUNCH_SPIN;
          const speedSpin = Math.min(maxSpin, speed / WEAPON_CONFIG.LAUNCH_SPIN_SPEED_DIV);
          initialOmega = throwDir * speedSpin;
        }

        this._spawnProjectile({
          owner: character,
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
          initialOmega,
          angularDamping: weapon.kind === 'boomerang' ? 0.06 : weapon.bounces ? 0.22 : 0.14,
          boomerangAccel:
            weapon.kind === 'boomerang'
              ? computeBoomerangAccel(angle, character.facing, clampedPower)
              : 0,
        });

        character.consumeSelectedAmmo();
        const cooldownSec = this._applyWeaponCooldown(character, weapon);
        return { fired: true, cooldownSec };
      }
    }
  }

  triggerActiveWalker(owner = null) {
    for (const p of this.projectiles) {
      if (
        p.kind === 'walker' &&
        (!owner || p.owner === owner) &&
        p.age > WEAPON_CONFIG.WALKER_MIN_DETONATE_AGE_SEC
      ) {
        this._detonateProjectile(p);
        return true;
      }
    }
    return false;
  }

  releaseActiveGrapple(owner = null) {
    const g = this.getGrappleForOwner(owner);
    if (!g || g.phase !== 'reeling') return false;
    this._finishGrappleReel(g, true);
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
          initialOmega: plane.dir * (2.2 + Math.random() * 1.4),
          angularDamping: 0.15,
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
        const r = p.orientToVelocity
          ? lerpAngle(p.prevRot ?? (p.simRot || 0), p.simRot ?? pose.angle, alpha)
          : pose.angle;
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
