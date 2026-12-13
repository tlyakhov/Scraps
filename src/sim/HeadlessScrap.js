'use strict';

/**
 * Pure Zero-Render Simulation Scrap Entity (`HeadlessScrap`).
 *
 * Implements the full `Scrap` simulation contract (walking, jumping, backflips,
 * weapon selection/ammo, knockback, articulated synthetic ragdoll settling,
 * fall damage, and water drowning) with zero Phaser or DOM dependencies.
 */

import {
  WORLD_W,
  WATER_Y,
  GRAVITY,
  SCRAP_WALK_SPEED,
  SCRAP_MAX_STEP,
  SCRAP_JUMP_VX,
  SCRAP_JUMP_VY,
  SCRAP_BACKFLIP_VX,
  SCRAP_BACKFLIP_VY,
  SCRAP_HULL_CONFIG,
  COMBAT_CONFIG,
  RAGDOLL_CONFIG,
  DAMAGE_CAUSE,
  TEAMS,
  SPECIES_CONFIG,
  getWeaponsForSpecies,
} from '../game/constants.js';
import { createScrapRagdoll, CHARACTER_EVENT_FLAGS } from '../physics/index.js';
import { defineBitmaskAccessors } from '../core/bitmask.js';
import { SCRAP_FLAGS, SCRAP_FLAG_ACCESSOR_MAP } from './scrapFlags.js';

export { SCRAP_FLAGS };

const KNOCK_LAUNCH_GRACE_SEC = 0.14;

function buildUniformHull() {
  return {
    halfW: SCRAP_HULL_CONFIG.HALF_W,
    stanceHalfW: SCRAP_HULL_CONFIG.STANCE_HALF_W,
    height: SCRAP_HULL_CONFIG.HEIGHT,
    centerYOffset: SCRAP_HULL_CONFIG.CENTER_Y_OFFSET,
    slices: SCRAP_HULL_CONFIG.SLICE_SPECS.map((s) => ({
      yFromFeet: s.yFromFeet,
      left: -s.halfW,
      right: s.halfW,
    })),
  };
}

/**
 * Pure simulation Scrap entity matching `src/game/scrap.js` physics, weapons, damage,
 * ragdoll settling, and drowning without any Phaser sprites or Web Audio playback.
 */
export class HeadlessScrap {
  constructor(sim, config) {
    this.scene = sim;
    this.id = config.id;
    this.teamId = config.teamId;
    this.team = TEAMS[config.teamId] || TEAMS.teamA;
    // Single 16-bit bitmask storing all Scrap boolean state flags
    this.flags =
      SCRAP_FLAGS.ALIVE |
      SCRAP_FLAGS.GROUNDED |
      (config.isAI !== false ? SCRAP_FLAGS.AI : 0);
    this.species = SPECIES_CONFIG[config.species] ? config.species : 'capybara';
    this.speciesConfig = SPECIES_CONFIG[this.species];
    this.name = config.name || this.speciesConfig.defaultName;

    this.maxHp = config.maxHp ?? 100;
    this.hp = config.hp ?? this.maxHp;

    this.x = config.x;
    this.y = config.y;
    this.vx = 0;
    this.vy = 0;
    this.slideVx = 0;
    this.facing = config.facing ?? 1;
    this.aimAngle = -0.35;
    this.groundAngle = 0;
    this.currentRotation = 0;
    this.chargeRatio = 0;
    this.fallStartY = config.y;
    this.launchGraceTimer = 0;
    this.scrapCollisionCooldown = 0;
    this.hurtTimer = 0;
    this.currentBiomeId = 'grass';
    this.lastHitInfo = null;

    this.ragdoll = null;
    this.ragdollAge = 0;
    this.ragdollSettleTimer = 0;
    this.ragdollRecoveryTimer = 0;

    this.hull = buildUniformHull();

    const ammoMode = config.ammoMode || 'standard';
    this.weapons = getWeaponsForSpecies(this.species).map((w) => {
      const copy = { ...w };
      if (Number.isFinite(copy.ammo)) {
        if (ammoMode === 'unlimited') copy.ammo = Infinity;
        else if (ammoMode === 'double') copy.ammo = copy.ammo * 2;
      }
      return copy;
    });
    this.selectedWeaponIndex = 0;
  }

  get centerX() {
    return this.x;
  }

  get centerY() {
    return this.y - this.hull.centerYOffset;
  }

  getWorldAimAngle() {
    return this.facing === 1 ? this.aimAngle : Math.PI - this.aimAngle;
  }

  getSelectedWeapon() {
    return this.weapons[this.selectedWeaponIndex] || this.weapons[0];
  }

  selectWeapon(idx) {
    if (!this.alive || idx < 0 || idx >= this.weapons.length) return false;
    if (this.weapons[idx].ammo <= 0) return false;
    this.selectedWeaponIndex = idx;
    return true;
  }

  consumeSelectedAmmo() {
    const w = this.getSelectedWeapon();
    if (Number.isFinite(w.ammo)) {
      w.ammo = Math.max(0, w.ammo - 1);
      if (w.ammo === 0) this._pendingResetToRocket = true;
    }
  }

  ensureValidWeapon() {
    if (this._pendingResetToRocket || this.weapons[this.selectedWeaponIndex].ammo <= 0) {
      this._pendingResetToRocket = false;
      this.selectedWeaponIndex = 0;
    }
  }

  setActive(active) {
    this.isActive = !!active;
    if (!active) {
      this.isCharging = false;
      this.chargeRatio = 0;
    }
  }

  setWeaponVisible() {}
  playShootAnim() {}

  walk(dir, dt) {
    const ctrl = this.scene.physicsWorld?.characterController;
    if (!ctrl || !this.alive || !this.grounded || this.isKnocked || this.isRagdoll) return false;
    const res = ctrl.walkCharacter(this, dir, dt, {
      walkSpeed: SCRAP_WALK_SPEED,
      maxStep: SCRAP_MAX_STEP,
      moveScale: this.scene.rules?.movementScale || 1.0,
      characters: this.scene.scraps,
    });
    if (res.biome) this.currentBiomeId = res.biome.id;
    if (!res.moved) return false;
    if (!res.steppedOffLedge) this.isWalkingNow = true;
    return true;
  }

  jump(backflip = false) {
    if ((this.flags & SCRAP_FLAGS.JUMP_CHECK_MASK) !== SCRAP_FLAGS.ALIVE_GROUNDED) {
      return false;
    }
    this.flags &= ~SCRAP_FLAGS.CLEAR_ON_JUMP;
    if (backflip) {
      this.flags |= SCRAP_FLAGS.BACKFLIPPING;
    } else {
      this.flags &= ~SCRAP_FLAGS.BACKFLIPPING;
    }
    this.y -= 3;
    this.fallStartY = this.y;

    const biome = this.scene.terrainPhysics?.getBiomeDefAt?.(this.x, this.y + 6);
    const moveScale = this.scene.rules?.movementScale || 1.0;
    const jumpScale = Math.sqrt(moveScale) * (biome?.jumpMult ?? 1.0);
    if (backflip) {
      this.vx = this.facing * SCRAP_BACKFLIP_VX * jumpScale + this.slideVx * 0.35;
      this.vy = SCRAP_BACKFLIP_VY * jumpScale;
    } else {
      this.vx = this.facing * SCRAP_JUMP_VX * jumpScale + this.slideVx * 0.45;
      this.vy = SCRAP_JUMP_VY * jumpScale;
    }
    this.slideVx = 0;
    return true;
  }

  applyDamage(amount, impulseX = 0, impulseY = 0, hitSource = null) {
    if (!this.alive) return;
    if (hitSource && hitSource.attackerTeamId) {
      this.lastHitInfo = {
        attackerTeamId: hitSource.attackerTeamId,
        attackerScrapId: hitSource.attackerScrapId || null,
        weaponId: hitSource.weaponId || null,
        weaponKind: hitSource.weaponKind || null,
        bounces: !!hitSource.bounces,
        windFactor: hitSource.windFactor ?? 0,
        simTime: this.scene.simTime,
      };
    }

    const dmg = Math.round(amount);
    if (dmg > 0) {
      this.hp = Math.max(0, this.hp - dmg);
      this.hurtTimer = COMBAT_CONFIG.HURT_DURATION_SEC;
      this.scene.recordDamageEvent(this, dmg, hitSource);
    }

    const impMag = Math.hypot(impulseX, impulseY);
    if (impMag > 20) {
      if ((this.flags & SCRAP_FLAGS.RAGDOLL) !== 0 && this.ragdoll) {
        const spin = (impulseX >= 0 ? 1 : -1) * Math.min(7.5, 2.5 + impMag * 0.012);
        this.ragdoll.applyBlastVelocity(impulseX, impulseY, spin);
        this.ragdollSettleTimer = 0;
        this.flags |= SCRAP_FLAGS.RAGDOLL_CAN_DOMINO | SCRAP_FLAGS.KNOCKED;
      } else {
        if ((this.flags & SCRAP_FLAGS.GROUNDED) !== 0) this.y -= 5;
        this.flags = (this.flags & ~SCRAP_FLAGS.CLEAR_ON_KNOCK_LAUNCH) | SCRAP_FLAGS.KNOCKED;
        this.launchGraceTimer = KNOCK_LAUNCH_GRACE_SEC;
        this.vx += impulseX;
        this.vy = Math.min(this.vy + impulseY, impulseY);
        this.fallStartY = this.y;
      }
    }

    if (this.hp <= 0) {
      this.die(false);
    }
  }

  die(fromWater = false) {
    if (!this.alive) return;
    this.alive = false;
    this.drowned = !!fromWater;
    this.hp = 0;
    this.setActive(false);

    this.scene.recordScrapElimination(this, fromWater);

    if (this.ragdoll) {
      this.ragdoll.destroy();
      this.ragdoll = null;
    }
    this.isRagdoll = false;
    this.ragdollRecoveryTimer = 0;
    this.ragdollCanDomino = false;
  }

  isSettled() {
    if ((this.flags & SCRAP_FLAGS.ALIVE) === 0) return true;
    return (
      (this.flags & SCRAP_FLAGS.SETTLED_CHECK_MASK) === SCRAP_FLAGS.GROUNDED &&
      this.ragdollRecoveryTimer <= 0 &&
      Math.abs(this.vx) < COMBAT_CONFIG.SETTLED_VEL_EPS &&
      Math.abs(this.vy) < COMBAT_CONFIG.SETTLED_VEL_EPS &&
      Math.abs(this.slideVx) < COMBAT_CONFIG.SETTLED_SLIDE_EPS
    );
  }

  _buildSyntheticRagdollBlueprint() {
    const cx = this.centerX;
    const cy = this.centerY;
    return {
      locomotion: this.speciesConfig.locomotion || 'bipedal',
      facing: this.facing,
      parts: [
        { name: 'body', kind: 'body', x: cx, y: cy, rotation: 0, worldW: 24, worldH: 24, mass: 2.2 },
        { name: 'head', kind: 'head', x: cx, y: cy - 16, rotation: 0, worldW: 18, worldH: 18, mass: 1.3 },
        { name: 'legFront', kind: 'limb', x: cx - 5, y: cy + 14, rotation: 0, worldW: 9, worldH: 14, mass: 0.7 },
        { name: 'legBack', kind: 'limb', x: cx + 5, y: cy + 14, rotation: 0, worldW: 9, worldH: 14, mass: 0.7 },
      ],
      joints: [
        { bodyA: 'body', bodyB: 'head', kind: 'neck', worldAnchor: { x: cx, y: cy - 9 } },
        { bodyA: 'body', bodyB: 'legFront', kind: 'limb', worldAnchor: { x: cx - 5, y: cy + 8 } },
        { bodyA: 'body', bodyB: 'legBack', kind: 'limb', worldAnchor: { x: cx + 5, y: cy + 8 } },
      ],
    };
  }

  enterRagdoll({
    vx = this.vx,
    vy = this.vy,
    omega = null,
    impactNormalX = 0,
    impactNormalY = -1,
    canDomino = false,
  } = {}) {
    if (!this.alive || this.isRagdoll || !this.scene.physicsWorld) return false;
    this.ragdollRecoveryTimer = 0;

    let initVx = vx;
    let initVy = vy;
    let initOmega = omega;
    if (Math.abs(initVx) < 28 && initVy > 160) {
      const flopDir = this.facing >= 0 ? 1 : -1;
      initVx += flopDir * RAGDOLL_CONFIG.STRAIGHT_FALL_FLOP_VX;
      if (initOmega === null) initOmega = flopDir * RAGDOLL_CONFIG.STRAIGHT_FALL_FLOP_OMEGA;
    }
    if (initOmega === null) {
      const tangVel = initVx * -impactNormalY + initVy * impactNormalX;
      initOmega = Math.max(-8.5, Math.min(8.5, tangVel * 0.022 + Math.sign(initVx || this.facing) * 2.2));
    }

    const ragdoll = createScrapRagdoll(this.scene.physicsWorld, this._buildSyntheticRagdollBlueprint(), {
      vx: initVx,
      vy: initVy,
      omega: initOmega,
      impactNormalX,
      impactNormalY,
      scrapId: this.id,
      onWaterEnter: () => {
        if (this.alive) this.die(true);
      },
    });
    if (!ragdoll) return false;

    this.ragdoll = ragdoll;
    this.isRagdoll = true;
    this.grounded = false;
    this.isCharging = false;
    this.chargeRatio = 0;
    this.ragdollAge = 0;
    this.ragdollSettleTimer = 0;
    this.ragdollCanDomino = !!canDomino;
    this.scene.telemetry.ragdollTriggers += 1;
    return true;
  }

  _updateRagdoll(dt) {
    const ragdoll = this.ragdoll;
    if (!ragdoll) {
      this.isRagdoll = false;
      return;
    }
    this.ragdollAge += dt;

    const root = ragdoll.getRootBody();
    const wy = this.scene.waterY || WATER_Y;
    const W = this.scene.worldW || WORLD_W;

    if (root) {
      this.x = root.x;
      this.y = root.y + this.hull.centerYOffset;
      this.vx = root.vx;
      this.vy = root.vy;
      this.currentRotation = root.angle;
      if (root.y > wy + 6 || root.x < -60 || root.x > W + 60) {
        this.die(true);
        return;
      }
    }

    const terrain = this.scene.terrainPhysics;
    const ctrl = this.scene.physicsWorld?.characterController;
    const resting = ragdoll.isRestingOnTerrain(terrain);
    const { linear, angular } = ragdoll.getMaxPartSpeed();
    if (resting && linear < RAGDOLL_CONFIG.SETTLE_SPEED_EPS && angular < RAGDOLL_CONFIG.SETTLE_OMEGA_EPS) {
      this.ragdollSettleTimer += dt;
    } else {
      this.ragdollSettleTimer = Math.max(0, this.ragdollSettleTimer - dt * 2.0);
    }

    const readyBySettle =
      this.ragdollAge >= RAGDOLL_CONFIG.MIN_RAGDOLL_SEC &&
      this.ragdollSettleTimer >= RAGDOLL_CONFIG.SETTLE_HOLD_SEC;
    const readyByTimeout =
      this.ragdollAge >= RAGDOLL_CONFIG.MAX_RAGDOLL_SEC && (resting || linear < 48);

    if (readyBySettle || readyByTimeout) {
      if (!readyByTimeout && terrain && ctrl && root) {
        const slopeProbe = { x: root.x, y: root.y + this.hull.centerYOffset, hull: this.hull };
        const trueSlope = ctrl.measureTrueSlopeAngle(slopeProbe, terrain);
        const biome = terrain.getBiomeDefAt?.(root.x, root.y + 8);
        const { tumbleAngle } = ctrl.getSlopeThresholds(biome);
        if (Math.abs(trueSlope) > tumbleAngle) {
          const downDir = trueSlope >= 0 ? 1 : -1;
          ragdoll.applyBlastVelocity(downDir * 72, -25, downDir * 3.0);
          this.ragdollSettleTimer = 0;
          this.isWalkingNow = false;
          return;
        }
      }
      this.exitRagdoll();
    }
    this.isWalkingNow = false;
  }

  exitRagdoll() {
    const ragdoll = this.ragdoll;
    const root = ragdoll?.getRootBody();
    const terrain = this.scene.terrainPhysics;
    const ctrl = this.scene.physicsWorld?.characterController;
    const W = this.scene.worldW || WORLD_W;
    const margin = Math.max(24, Math.ceil(this.hull.halfW + 4));

    if (root) {
      const targetX = Math.max(margin, Math.min(W - margin, root.x));
      const estFootY = root.y + this.hull.centerYOffset;
      let groundY = null;
      if (ctrl && terrain) {
        groundY = ctrl.findSupportGroundY(targetX, estFootY, this.hull, terrain, 38, 54);
        if (groundY === null) groundY = terrain.findGroundNear(targetX, estFootY, 54, 60);
      }
      this.x = targetX;
      this.y = groundY !== null ? groundY : estFootY;
      if (ctrl && terrain) {
        ctrl.resolvePenetration(this, terrain);
        this.groundAngle = ctrl.computeGroundSlopeAngle(this, terrain);
      }
      this.grounded = groundY !== null;
    }

    if (ragdoll) {
      ragdoll.destroy();
      this.ragdoll = null;
    }
    this.flags &= ~SCRAP_FLAGS.CLEAR_ON_RAGDOLL_EXIT;
    this.vx = 0;
    this.vy = 0;
    this.slideVx = 0;
    this.fallStartY = this.y;
    this.currentRotation = this.groundAngle || 0;
    this.ragdollRecoveryTimer = RAGDOLL_CONFIG.RECOVERY_DURATION_SEC;
  }

  stepSimulation(dt) {
    if (!this.alive) return;
    if (this.launchGraceTimer > 0) this.launchGraceTimer = Math.max(0, this.launchGraceTimer - dt);
    if (this.hurtTimer > 0) this.hurtTimer = Math.max(0, this.hurtTimer - dt);
    if (this.ragdollRecoveryTimer > 0) {
      this.ragdollRecoveryTimer = Math.max(0, this.ragdollRecoveryTimer - dt);
    }
    if (this.scrapCollisionCooldown > 0) {
      this.scrapCollisionCooldown = Math.max(0, this.scrapCollisionCooldown - dt);
    }

    if (this.isRagdoll) {
      this._updateRagdoll(dt);
      return;
    }

    const fallDmgScale = this.scene.rules?.fallDamageScale ?? 1.0;
    const ctrl = this.scene.physicsWorld?.characterController;
    if (ctrl && !this.isGrappling) {
      const wasTumblingOrKnocked = this.isKnocked || this.isTumbling;
      const ev = ctrl.stepCharacter(this, dt, {
        maxStep: SCRAP_MAX_STEP,
        characters: this.scene.scraps,
      });

      if (ev.biome) this.currentBiomeId = ev.biome.id;

      if (ev.bounced) {
        if (ev.fallDist > COMBAT_CONFIG.FALL_BOUNCE_THRESHOLD_PX && fallDmgScale > 0) {
          const rawFall = Math.floor(
            (ev.fallDist - COMBAT_CONFIG.FALL_BOUNCE_OFFSET_PX) * COMBAT_CONFIG.FALL_BOUNCE_SCALE
          );
          const fallDmg = Math.round(Math.min(COMBAT_CONFIG.FALL_BOUNCE_MAX_DMG, rawFall) * fallDmgScale);
          if (fallDmg > 0) this.applyDamage(fallDmg, 0, 0, { cause: DAMAGE_CAUSE.FALL });
        }
      } else if (ev.landed) {
        if (ev.fallDist > COMBAT_CONFIG.FALL_LAND_THRESHOLD_PX && fallDmgScale > 0) {
          const rawFall = Math.floor(
            (ev.fallDist - COMBAT_CONFIG.FALL_LAND_OFFSET_PX) * COMBAT_CONFIG.FALL_LAND_SCALE
          );
          const fallDmg = Math.round(Math.min(COMBAT_CONFIG.FALL_LAND_MAX_DMG, rawFall) * fallDmgScale);
          if (fallDmg > 0) this.applyDamage(fallDmg, 0, 0, { cause: DAMAGE_CAUSE.FALL });
        }
      }

      if (!this.alive) return;
      if (ev.drowned) {
        this.die(true);
        return;
      }

      const hitAnything =
        (ev.flags & (CHARACTER_EVENT_FLAGS.ANY_COLLISION | CHARACTER_EVENT_FLAGS.LANDED)) !== 0 ||
        !!ev.hitScrap;
      const tumbleCollision =
        (wasTumblingOrKnocked || (this.flags & SCRAP_FLAGS.TUMBLING) !== 0) && hitAnything;
      const fallGroundCollision =
        (ev.flags & (CHARACTER_EVENT_FLAGS.LANDED | CHARACTER_EVENT_FLAGS.BOUNCED)) !== 0 &&
        (ev.fallDist >= RAGDOLL_CONFIG.FALL_DIST_TRIGGER_PX ||
          ev.impactVy >= RAGDOLL_CONFIG.FALL_IMPACT_VY_TRIGGER);
      const fallWallCollision =
        (ev.flags & CHARACTER_EVENT_FLAGS.HIT_WALL) !== 0 &&
        (ev.fallDist >= RAGDOLL_CONFIG.WALL_FALL_DIST_PX ||
          (ev.impactSpeed >= RAGDOLL_CONFIG.WALL_IMPACT_SPEED_TRIGGER &&
            ev.impactVy >= RAGDOLL_CONFIG.WALL_FALL_MIN_VY));
      const fallScrapCollision = ev.hitScrap && ev.fallDist >= RAGDOLL_CONFIG.SCRAP_FALL_DIST_PX;

      if (tumbleCollision || fallGroundCollision || fallWallCollision || fallScrapCollision) {
        this.enterRagdoll({
          vx: ev.impactVx || this.vx,
          vy: ev.impactVy || this.vy,
          impactNormalX: ev.impactNormalX,
          impactNormalY: ev.impactNormalY,
          canDomino: wasTumblingOrKnocked || this.isTumbling,
        });
      }
    }

    this.isWalkingNow = false;
  }
}

defineBitmaskAccessors(HeadlessScrap.prototype, 'flags', SCRAP_FLAG_ACCESSOR_MAP);
