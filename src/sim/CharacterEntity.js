'use strict';

/**
 * Unified Pure-Simulation Scrap Entity (`ScrapEntity`).
 *
 * Single source of truth for all Scrap gameplay simulation logic shared by both:
 *  - `Scrap` (`src/game/scrap.js`) — live Phaser 4 presentation + audio/FX hooks
 *  - `HeadlessScrap` (`src/sim/HeadlessScrap.js`) — zero-render maximum-speed AI simulator
 *
 * Owns HP, weapon arsenal & ammo, aiming, walking, jumping/backflipping, knockback,
 * fall damage, drowning, articulated physics ragdoll settling/recovery, and fixed-step
 * interpolation state — with ZERO Phaser, DOM, or Web Audio dependencies.
 *
 * Subclasses override lightweight presentation/audio hook methods (`_on*`) instead of
 * branching on `headless` flags inside simulation logic.
 */

import {
  WORLD_W,
  WATER_Y,
  CHARACTER_WALK_SPEED,
  CHARACTER_MAX_STEP,
  CHARACTER_JUMP_VX,
  CHARACTER_JUMP_VY,
  CHARACTER_BACKFLIP_VX,
  CHARACTER_BACKFLIP_VY,
  CHARACTER_MAX_HP,
  CHARACTER_HULL_CONFIG,
  TEAMS,
  SPECIES_CONFIG,
  COMBAT_CONFIG,
  RAGDOLL_CONFIG,
  DAMAGE_CAUSE,
  FX_CONFIG,
  getWeaponsForSpecies,
} from '../game/constants.js';
import { createCharacterRagdoll, CHARACTER_EVENT_FLAGS } from '../physics/index.js';
import { defineBitmaskAccessors } from '../core/bitmask.js';
import { CHARACTER_FLAGS, CHARACTER_FLAG_ACCESSOR_MAP } from './characterFlags.js';

export { CHARACTER_FLAGS };

const SHOOT_POSE_DURATION_SEC = 0.42;
const KNOCK_LAUNCH_GRACE_SEC = 0.2;
const MIN_HP_CLAMP = 10;
const MAX_HP_CLAMP = 500;

/**
 * Builds the canonical uniform art-hull envelope used by `CharacterController`
 * when no Phaser `ScrapView` is attached.
 */
export function buildUniformCharacterHull() {
  return {
    halfW: CHARACTER_HULL_CONFIG.HALF_W,
    stanceHalfW: CHARACTER_HULL_CONFIG.STANCE_HALF_W,
    height: CHARACTER_HULL_CONFIG.HEIGHT,
    centerYOffset: CHARACTER_HULL_CONFIG.CENTER_Y_OFFSET,
    slices: CHARACTER_HULL_CONFIG.SLICE_SPECS.map((s) => ({
      yFromFeet: s.yFromFeet,
      left: -s.halfW,
      right: s.halfW,
    })),
  };
}

export class CharacterEntity {
  constructor(scene, opts = {}) {
    this.scene = scene;
    this.id = opts.id;
    this.teamId = opts.teamId; // 'teamA' | 'teamB' | 'teamC' | 'teamD'
    // Single 16-bit bitmask storing all Scrap boolean state flags
    this.flags =
      CHARACTER_FLAGS.ALIVE |
      (opts.isAI ? CHARACTER_FLAGS.AI : 0) |
      (opts.grounded ? CHARACTER_FLAGS.GROUNDED : 0);

    this.team = TEAMS[opts.teamId] || TEAMS.teamA;
    this.species = SPECIES_CONFIG[opts.species] ? opts.species : 'capybara';
    this.speciesCfg = SPECIES_CONFIG[this.species];
    this.speciesConfig = this.speciesCfg;
    this.name = opts.name || this.speciesCfg.defaultName;
    this.accessories = opts.accessories || {};
    this.lastHitInfo = null;
    this.groundAngle = 0;

    this.x = opts.x;
    this.y = opts.y; // Foot ground contact Y
    this.vx = 0;
    this.vy = 0;
    this.facing = opts.facing ?? 1;
    this.aimAngle = -0.35;

    const startMaxHp = Number.isFinite(opts.maxHp)
      ? Math.max(MIN_HP_CLAMP, Math.min(MAX_HP_CLAMP, Math.round(opts.maxHp)))
      : CHARACTER_MAX_HP;
    this.maxHp = startMaxHp;
    this.hp = Number.isFinite(opts.hp)
      ? Math.max(1, Math.min(this.maxHp, Math.round(opts.hp)))
      : this.maxHp;

    this.ragdoll = null;
    this.ragdollAge = 0;
    this.ragdollSettleTimer = 0;
    this.ragdollRecoveryTimer = 0;
    this.ragdollPeakY = opts.y;
    this.ragdollImpactSfxCd = 0;
    this.ragdollFallDmgCd = 0;
    this.backflipAngle = 0;
    this.launchGraceTimer = 0;
    this.fallStartY = opts.y;
    this.tumbleVoiceCd = 0;

    this.walkAnimTimer = 0;
    this.tumbleAnimTimer = 0;
    this.shootPoseTimer = 0;
    this.hurtTimer = 0;
    this.characterCollisionCooldown = 0;
    this.knockTrailTimer = 0;
    this.currentRotation = 0;
    this.slideVx = 0;
    this.currentBiomeId = 'grass';
    this.surfaceSplashCd = 0;

    // Previous fixed-step state for Glenn Fiedler render interpolation
    this.prevX = this.x;
    this.prevY = this.y;
    this.prevGroundAngle = this.groundAngle || 0;
    this.prevRotation = 0;
    this.prevAimAngle = this.aimAngle || 0;
    this.prevWalkAnimTimer = 0;
    this.prevTumbleAnimTimer = 0;

    this.chargeRatio = 0;

    // Real-time CTF combat cooldown, multi-shot, flag carrier, & strategy state
    this.fireCooldown = 0;
    this.fireCooldownMax = 0;
    this.multiShotWeaponId = null;
    this.multiShotRemaining = 0;
    this.multiShotTimer = 0;
    this.carryingFlag = null;
    this.aiStrategy = opts.aiStrategy || 'go_for_flag';

    const ammoMode = opts.ammoMode || scene?.rules?.ammoMode || 'standard';
    this.weapons = getWeaponsForSpecies(this.species).map((w) => {
      const copy = { ...w };
      if (Number.isFinite(copy.ammo)) {
        if (ammoMode === 'unlimited') copy.ammo = Infinity;
        else if (ammoMode === 'double') copy.ammo = copy.ammo * 2;
      }
      copy.maxAmmo = copy.ammo;
      return copy;
    });
    this.selectedWeaponIndex = Number.isFinite(opts.selectedWeaponIndex)
      ? Math.max(0, Math.min(this.weapons.length - 1, Math.round(opts.selectedWeaponIndex)))
      : 0;

    this.hull = buildUniformCharacterHull();
    this._initPresentation(opts);

    if (scene?.physicsWorld?.registerCharacter) {
      scene.physicsWorld.registerCharacter(this);
    }
  }

  // ===========================================================================
  // PRESENTATION / AUDIO HOOKS (NO-OPS ON PURE SIMULATION BASE CLASS)
  // ===========================================================================

  _initPresentation() {}
  _onWeaponSelected() {}
  _onPlayShootAnim() {}
  _onWeaponVisibilityChanged() {}
  _onActiveStateChanged() {}
  _onWalkMoved() {}
  _onJump() {}
  _onDamageApplied() {}
  _onPostDamageAudio() {}
  _onDie() {}
  _onPreEnterRagdoll() {}
  _onEnterRagdoll() {}
  _onRagdollTerrainImpact() {}
  _onRagdollAirborneTick() {}
  _onExitRagdoll() {
    return true;
  }
  _onStepBounce() {}
  _onStepPreRagdoll() {}
  _onStepLandedNoRagdoll() {}
  _onStepTelemetryFx() {}
  _onAirborneKnockTick() {}
  _onRespawnAtBase() {}
  _onDestroy() {}

  /**
   * Default lightweight 4-part articulated ragdoll blueprint for headless simulation.
   * Live `Scrap` overrides this to sample the exact live SVG rig part transforms.
   */
  _buildRagdollBlueprint() {
    const cx = this.centerX;
    const cy = this.centerY;
    return {
      locomotion: this.speciesCfg.locomotion || 'bipedal',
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

  // ===========================================================================
  // GEOMETRY, ARSENAL & TURN STATE
  // ===========================================================================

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

  selectWeapon(idx, animate = true) {
    if (!this.alive || idx < 0 || idx >= this.weapons.length) return false;
    if (this.weapons[idx].ammo <= 0) return false;
    const changed = idx !== this.selectedWeaponIndex;
    this.selectedWeaponIndex = idx;
    this._onWeaponSelected(changed, animate);
    return true;
  }

  playShootAnim() {
    if (!this.alive) return;
    this.shootPoseTimer = SHOOT_POSE_DURATION_SEC;
    this._onPlayShootAnim();
  }

  setWeaponVisible(visible) {
    this._onWeaponVisibilityChanged(!!(visible && this.alive && this.isActive));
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

  /**
   * Replenishes all finite special & utility weapon ammo back to starting capacity
   * (called when a Scrap respawns at its team's flag after completing a capture).
   */
  refillAllAmmo() {
    for (let i = 0; i < this.weapons.length; i++) {
      const w = this.weapons[i];
      if (Number.isFinite(w.maxAmmo)) {
        w.ammo = w.maxAmmo;
      }
    }
    this._pendingResetToRocket = false;
  }

  /**
   * Returns whether this Scrap is currently eligible to fire a weapon in real time.
   */
  canFireNow() {
    return this.alive && !this.isRagdoll && !this.isGrappling && this.fireCooldown <= 0;
  }

  /**
   * Respawns a living Scrap back at its team's home flag with full health and refilled ammo
   * after completing a flag capture.
   *
   * @param {number} x - Home flag world X.
   * @param {number} y - Home flag ground Y.
   */
  respawnAt(x, y) {
    if (this.isRagdoll && this.ragdoll) {
      this.ragdoll.destroy();
      this.ragdoll = null;
      this.flags &= ~CHARACTER_FLAGS.CLEAR_ON_RAGDOLL_EXIT;
    }
    this.x = x;
    this.y = y;
    this.vx = 0;
    this.vy = 0;
    this.slideVx = 0;
    this.hp = this.maxHp;
    this.alive = true;
    this.grounded = true;
    this.isKnocked = false;
    this.isSliding = false;
    this.isTumbling = false;
    this.isBackflipping = false;
    this.isGrappling = false;
    this.isCharging = false;
    this.chargeRatio = 0;
    this.fireCooldown = 0;
    this.fireCooldownMax = 0;
    this.multiShotWeaponId = null;
    this.multiShotRemaining = 0;
    this.multiShotTimer = 0;
    this.fallStartY = y;
    this.currentRotation = 0;
    this.groundAngle = 0;
    this.carryingFlag = null;
    this.refillAllAmmo();
    this.syncPreviousState();
    this._onRespawnAtBase(x, y);
  }

  setActive(active) {
    this.isActive = !!active;
    if (!this.isActive || !this.alive) {
      this.isCharging = false;
      this.chargeRatio = 0;
    }
    this._onActiveStateChanged(this.isActive && this.alive);
  }

  // ===========================================================================
  // MOVEMENT, JUMPING, DAMAGE & PHYSICS LOOP
  // ===========================================================================

  walk(dir, dt, _terrain) {
    const ctrl = this.scene.physicsWorld?.characterController;
    if (!ctrl || (this.flags & CHARACTER_FLAGS.WALK_CHECK_MASK) !== CHARACTER_FLAGS.ALIVE_GROUNDED) {
      return false;
    }

    const res = ctrl.walkCharacter(this, dir, dt, {
      walkSpeed: CHARACTER_WALK_SPEED,
      maxStep: CHARACTER_MAX_STEP,
      moveScale: this.scene.rules?.movementScale || 1.0,
      characters: this.scene.characters,
    });

    if (res.biome) this.currentBiomeId = res.biome.id;
    if (!res.moved) return false;

    if (!res.steppedOffLedge) {
      this.walkAnimTimer += dt * 9.5 * (res.moveScale || 1.0);
      this.isWalkingNow = true;
      this._onWalkMoved(dt, res.moveScale || 1.0);
    }
    return true;
  }

  jump(backflip = false) {
    if ((this.flags & CHARACTER_FLAGS.JUMP_CHECK_MASK) !== CHARACTER_FLAGS.ALIVE_GROUNDED) {
      return false;
    }
    this.flags &= ~CHARACTER_FLAGS.CLEAR_ON_JUMP;
    if (backflip) {
      this.flags |= CHARACTER_FLAGS.BACKFLIPPING;
    } else {
      this.flags &= ~CHARACTER_FLAGS.BACKFLIPPING;
    }
    this.y -= 3;
    this.fallStartY = this.y;
    this.backflipAngle = 0;

    const biome = this.scene.terrainPhysics?.getBiomeDefAt
      ? this.scene.terrainPhysics.getBiomeDefAt(this.x, this.y + 6)
      : null;
    const biomeJump = biome?.jumpMult ?? 1.0;
    const moveScale = this.scene.rules?.movementScale || 1.0;
    const jumpScale = Math.sqrt(moveScale) * biomeJump;
    if (backflip) {
      this.vx = this.facing * CHARACTER_BACKFLIP_VX * jumpScale + this.slideVx * 0.35;
      this.vy = CHARACTER_BACKFLIP_VY * jumpScale;
    } else {
      this.vx = this.facing * CHARACTER_JUMP_VX * jumpScale + this.slideVx * 0.45;
      this.vy = CHARACTER_JUMP_VY * jumpScale;
    }
    this.slideVx = 0;
    this._onJump(backflip);
    return true;
  }

  adjustAim(deltaRad) {
    this.aimAngle = Math.max(
      COMBAT_CONFIG.AIM_MIN_ANGLE_RAD,
      Math.min(COMBAT_CONFIG.AIM_MAX_ANGLE_RAD, this.aimAngle + deltaRad)
    );
  }

  applyDamage(amount, impulseX = 0, impulseY = 0, hitSource = null) {
    if (!this.alive) return;
    if (hitSource && hitSource.attackerTeamId) {
      this.lastHitInfo = {
        attackerTeamId: hitSource.attackerTeamId,
        attackerCharacterId: hitSource.attackerCharacterId || null,
        weaponId: hitSource.weaponId || null,
        weaponKind: hitSource.weaponKind || null,
        bounces: !!hitSource.bounces,
        windFactor: hitSource.windFactor ?? 0,
        simTime: this.scene.simTime ?? 0,
        timestamp: typeof performance !== 'undefined' ? performance.now() : Date.now(),
      };
    }

    const dmg = Math.round(amount);
    if (dmg > 0) {
      this.hp = Math.max(0, this.hp - dmg);
      this.hurtTimer = COMBAT_CONFIG.HURT_DURATION_SEC;
      this._onDamageApplied(dmg, hitSource);
      this.scene.recordDamageEvent?.(this, dmg, hitSource);
    }

    const impMag = Math.hypot(impulseX, impulseY);
    if (impMag > 20) {
      if ((this.flags & CHARACTER_FLAGS.RAGDOLL) !== 0 && this.ragdoll) {
        const spin = (impulseX >= 0 ? 1 : -1) * Math.min(7.5, 2.5 + impMag * 0.012);
        this.ragdoll.applyBlastVelocity(impulseX, impulseY, spin);
        this.ragdollSettleTimer = 0;
        this.flags |= CHARACTER_FLAGS.RAGDOLL_CAN_DOMINO | CHARACTER_FLAGS.KNOCKED;
      } else {
        if ((this.flags & CHARACTER_FLAGS.GROUNDED) !== 0) this.y -= 5;
        this.flags = (this.flags & ~CHARACTER_FLAGS.CLEAR_ON_KNOCK_LAUNCH) | CHARACTER_FLAGS.KNOCKED;
        this.launchGraceTimer = KNOCK_LAUNCH_GRACE_SEC;
        this.vx += impulseX;
        this.vy = Math.min(this.vy + impulseY, impulseY);
        this.fallStartY = this.y;
      }
    }

    if (this.hp <= 0) {
      this.die(false);
    } else if (dmg > 0) {
      this._onPostDamageAudio(dmg, impMag);
    }
  }

  die(fromWater = false) {
    if (!this.alive) return;
    this.alive = false;
    this.drowned = !!fromWater;
    this.hp = 0;
    this.setActive(false);

    if (this.scene.recordCharacterElimination) {
      this.scene.recordCharacterElimination(this, fromWater);
    }

    if (this.ragdoll) {
      this.ragdoll.destroy();
      this.ragdoll = null;
    }
    this.isRagdoll = false;
    this.ragdollRecoveryTimer = 0;
    this.ragdollCanDomino = false;

    this._onDie(fromWater);
  }

  isSettled() {
    if ((this.flags & CHARACTER_FLAGS.ALIVE) === 0) return true;
    return (
      (this.flags & CHARACTER_FLAGS.SETTLED_CHECK_MASK) === CHARACTER_FLAGS.GROUNDED &&
      this.ragdollRecoveryTimer <= 0 &&
      Math.abs(this.vx) < COMBAT_CONFIG.SETTLED_VEL_EPS &&
      Math.abs(this.vy) < COMBAT_CONFIG.SETTLED_VEL_EPS &&
      Math.abs(this.slideVx) < COMBAT_CONFIG.SETTLED_SLIDE_EPS
    );
  }

  /**
   * Converts this live Scrap into an articulated multi-body physics ragdoll inside `PhysicsWorld`.
   */
  enterRagdoll({
    vx = this.vx,
    vy = this.vy,
    omega = null,
    impactNormalX = 0,
    impactNormalY = -1,
    canDomino = false,
  } = {}) {
    if (!this.alive || this.isRagdoll || !this.scene.physicsWorld) return false;
    this._onPreEnterRagdoll();

    const blueprint = this._buildRagdollBlueprint();
    if (!blueprint) return false;

    let initVx = vx;
    let initVy = vy;
    let initOmega = omega;

    // Straight vertical falls get a natural sideways sprawl kick so the ragdoll flops expressively
    if (Math.abs(initVx) < 28 && initVy > 160) {
      const flopDir = this.facing >= 0 ? 1 : -1;
      initVx += flopDir * RAGDOLL_CONFIG.STRAIGHT_FALL_FLOP_VX;
      if (initOmega === null) {
        initOmega = flopDir * RAGDOLL_CONFIG.STRAIGHT_FALL_FLOP_OMEGA;
      }
    }

    if (initOmega === null) {
      const tangVel = initVx * -impactNormalY + initVy * impactNormalX;
      initOmega = Math.max(-8.5, Math.min(8.5, tangVel * 0.022 + Math.sign(initVx || this.facing) * 2.2));
    }

    const ragdoll = createCharacterRagdoll(this.scene.physicsWorld, blueprint, {
      vx: initVx,
      vy: initVy,
      omega: initOmega,
      impactNormalX,
      impactNormalY,
      characterId: this.id,
      onTerrainImpact: (partName, body, info) => this._handleRagdollTerrainImpact(partName, body, info),
    });
    if (!ragdoll) return false;

    this.isRagdoll = true;
    this.ragdoll = ragdoll;
    this.ragdollAge = 0;
    this.ragdollSettleTimer = 0;
    this.ragdollImpactSfxCd = RAGDOLL_CONFIG.IMPACT_SFX_COOLDOWN_SEC;
    this.ragdollFallDmgCd = RAGDOLL_CONFIG.FALL_DMG_COOLDOWN_SEC;
    this.ragdollCanDomino = canDomino || this.isKnocked || this.isTumbling;
    const root = ragdoll.getRootBody();
    this.ragdollPeakY = root ? root.y : this.centerY;

    this.grounded = false;
    this.isSliding = false;
    this.isBackflipping = false;
    this.isCharging = false;
    this.chargeRatio = 0;
    this.slideVx = 0;

    this._onEnterRagdoll(ragdoll, blueprint);
    return true;
  }

  _handleRagdollTerrainImpact(partName, body, info) {
    if (!this.alive || !this.isRagdoll) return;
    if (info.biome) this.currentBiomeId = info.biome.id;
    this._onRagdollTerrainImpact(partName, body, info);

    // Secondary cliff-drop fall damage if the ragdoll tumbles off a high ledge onto lower ground
    if (partName === 'body' && this.ragdollFallDmgCd <= 0 && info.normalY < -0.35) {
      const dropDist = body.y - this.ragdollPeakY;
      const fallDmgScale = this.scene.rules?.fallDamageScale ?? 1.0;
      if (dropDist >= RAGDOLL_CONFIG.SECONDARY_FALL_THRESHOLD_PX && fallDmgScale > 0) {
        const rawFall = Math.floor(
          (dropDist - COMBAT_CONFIG.FALL_BOUNCE_OFFSET_PX) * COMBAT_CONFIG.FALL_BOUNCE_SCALE
        );
        const fallDmg = Math.round(Math.min(COMBAT_CONFIG.FALL_BOUNCE_MAX_DMG, rawFall) * fallDmgScale);
        if (fallDmg > 0) {
          this.ragdollFallDmgCd = RAGDOLL_CONFIG.FALL_DMG_COOLDOWN_SEC;
          this.ragdollPeakY = body.y;
          this.applyDamage(fallDmg, 0, 0, { cause: DAMAGE_CAUSE.FALL });
        }
      }
    }
  }

  _updateRagdoll(dt) {
    const ragdoll = this.ragdoll;
    const root = ragdoll?.getRootBody();
    if (!ragdoll || !root) {
      this.exitRagdoll();
      return;
    }

    const terrain = this.scene.terrainPhysics;
    const ctrl = this.scene.physicsWorld?.characterController;
    const wy = this.scene.waterY || WATER_Y;
    const W = this.scene.worldW || WORLD_W;

    this.ragdollAge += dt;
    if (this.ragdollImpactSfxCd > 0) this.ragdollImpactSfxCd = Math.max(0, this.ragdollImpactSfxCd - dt);
    if (this.ragdollFallDmgCd > 0) this.ragdollFallDmgCd = Math.max(0, this.ragdollFallDmgCd - dt);

    // Sync gameplay coordinates continuously to torso RigidBody
    this.x = root.x;
    this.y = root.y + this.hull.centerYOffset;
    this.vx = root.vx;
    this.vy = root.vy;
    this.currentRotation = root.angle;
    const rootSpeed = Math.hypot(root.vx, root.vy);
    this.ragdollCanDomino = rootSpeed >= RAGDOLL_CONFIG.DOMINO_SPEED_TRIGGER;

    if (root.groundBiome) this.currentBiomeId = root.groundBiome.id;

    // Drowning / world-bounds exit check
    if (root.y >= wy + 12 || root.x < -60 || root.x > W + 60) {
      this.die(true);
      return;
    }

    // Track highest point reached while airborne for secondary cliff-drop fall damage
    const resting = ragdoll.isRestingOnTerrain(terrain);
    if (resting) {
      this.ragdollPeakY = root.y;
    } else if (root.y < this.ragdollPeakY) {
      this.ragdollPeakY = root.y;
    }

    if (!resting && rootSpeed > 150) {
      this._onRagdollAirborneTick(root, rootSpeed, dt);
    }

    // Check settling across all limbs & torso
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
      // If resting on an extremely sheer cliff wall before safety timeout, nudge outward to keep tumbling
      if (!readyByTimeout && terrain && ctrl) {
        const slopeProbe = { x: root.x, y: root.y + this.hull.centerYOffset, hull: this.hull };
        const trueSlope = ctrl.measureTrueSlopeAngle(slopeProbe, terrain);
        const biome = terrain.getBiomeDefAt ? terrain.getBiomeDefAt(root.x, root.y + 8) : null;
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
      if (!this.alive) return;
    }

    this.isWalkingNow = false;
  }

  /**
   * Stands the Scrap back up from ragdoll mode onto the nearest solid ground.
   */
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
        if (groundY === null) {
          groundY = terrain.findGroundNear(targetX, estFootY, 54, 60);
        }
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

    this.flags &= ~CHARACTER_FLAGS.CLEAR_ON_RAGDOLL_EXIT;
    this.vx = 0;
    this.vy = 0;
    this.slideVx = 0;
    this.fallStartY = this.y;
    this.currentRotation = this.groundAngle || 0;

    const startedRecovery = this._onExitRagdoll();
    this.ragdollRecoveryTimer = startedRecovery ? RAGDOLL_CONFIG.RECOVERY_DURATION_SEC : 0;
    this.syncPreviousState();
  }

  capturePreviousState() {
    this.prevX = this.x;
    this.prevY = this.y;
    this.prevGroundAngle = this.groundAngle || 0;
    this.prevRotation = this.currentRotation || 0;
    this.prevAimAngle = this.aimAngle || 0;
    this.prevWalkAnimTimer = this.walkAnimTimer || 0;
    this.prevTumbleAnimTimer = this.tumbleAnimTimer || 0;
  }

  syncPreviousState() {
    this.capturePreviousState();
  }

  _stepRotationState(dt) {
    if (!this.grounded) {
      if ((this.flags & CHARACTER_FLAGS.KNOCKED_OR_TUMBLING) !== 0) {
        const spinRate = this.isKnocked ? FX_CONFIG.KNOCK_SPIN_RATE : FX_CONFIG.TUMBLE_SPIN_RATE;
        this.currentRotation += dt * spinRate * Math.sign(this.vx || this.facing);
        this.tumbleAnimTimer += dt * 6.5;
      } else if (this.isBackflipping) {
        this.backflipAngle += dt * FX_CONFIG.BACKFLIP_SPIN_RATE * -this.facing;
        this.currentRotation = this.backflipAngle;
        this.tumbleAnimTimer += dt * 5.0;
      } else {
        this.currentRotation = Math.max(-0.28, Math.min(0.28, this.vy * 0.00085 * this.facing));
      }
    } else if (this.isSliding) {
      this.currentRotation =
        this.groundAngle * 1.15 - Math.sign(this.slideVx || 1) * FX_CONFIG.SLIDE_LEAN_ANGLE;
    } else if (this.isWalkingNow) {
      this.currentRotation = this.groundAngle + Math.sin(this.walkAnimTimer * Math.PI) * 0.055;
    } else {
      this.currentRotation = this.groundAngle;
    }
  }

  /**
   * Fixed-timestep simulation step (physics, timers, fall/drown damage, ragdoll settling).
   * Shared identically between live Phaser battles and headless AI self-play.
   */
  stepSimulation(dt) {
    if (!this.alive) return;
    this.wasWalkingLastTick = this.isWalkingNow;

    if (this.launchGraceTimer > 0) this.launchGraceTimer = Math.max(0, this.launchGraceTimer - dt);
    if (this.fireCooldown > 0) this.fireCooldown = Math.max(0, this.fireCooldown - dt);
    if (this.multiShotTimer > 0) {
      this.multiShotTimer = Math.max(0, this.multiShotTimer - dt);
      if (this.multiShotTimer <= 0 && this.multiShotRemaining > 0) {
        this.multiShotRemaining = 0;
        this.multiShotWeaponId = null;
      }
    }
    if (this.shootPoseTimer > 0) this.shootPoseTimer = Math.max(0, this.shootPoseTimer - dt);
    if (this.hurtTimer > 0) this.hurtTimer = Math.max(0, this.hurtTimer - dt);
    if (this.ragdollRecoveryTimer > 0) {
      this.ragdollRecoveryTimer = Math.max(0, this.ragdollRecoveryTimer - dt);
    }
    if (this.surfaceSplashCd > 0) this.surfaceSplashCd = Math.max(0, this.surfaceSplashCd - dt);
    if (this.tumbleVoiceCd > 0) this.tumbleVoiceCd = Math.max(0, this.tumbleVoiceCd - dt);
    if (this.characterCollisionCooldown > 0) {
      this.characterCollisionCooldown = Math.max(0, this.characterCollisionCooldown - dt);
    }

    if (this.isRagdoll) {
      this._updateRagdoll(dt);
      return;
    }

    const fallDmgScale = this.scene.rules?.fallDamageScale ?? 1.0;
    const ctrl = this.scene.physicsWorld?.characterController;

    if (ctrl && !this.isGrappling) {
      const wasTumblingOrKnocked = (this.flags & CHARACTER_FLAGS.KNOCKED_OR_TUMBLING) !== 0;
      const ev = ctrl.stepCharacter(this, dt, {
        maxStep: CHARACTER_MAX_STEP,
        characters: this.scene.characters,
      });

      if (ev.biome) this.currentBiomeId = ev.biome.id;

      if (ev.bounced) {
        this._onStepBounce(ev);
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

      // Turn tumbling or falling Scraps into live physics ragdolls on impact
      const hitAnything =
        (ev.flags & (CHARACTER_EVENT_FLAGS.ANY_COLLISION | CHARACTER_EVENT_FLAGS.LANDED)) !== 0 ||
        !!ev.hitCharacter;
      const tumbleCollision =
        (wasTumblingOrKnocked || (this.flags & CHARACTER_FLAGS.TUMBLING) !== 0) && hitAnything;
      const fallGroundCollision =
        (ev.flags & (CHARACTER_EVENT_FLAGS.LANDED | CHARACTER_EVENT_FLAGS.BOUNCED)) !== 0 &&
        (ev.fallDist >= RAGDOLL_CONFIG.FALL_DIST_TRIGGER_PX ||
          ev.impactVy >= RAGDOLL_CONFIG.FALL_IMPACT_VY_TRIGGER);
      const fallWallCollision =
        (ev.flags & CHARACTER_EVENT_FLAGS.HIT_WALL) !== 0 &&
        (ev.fallDist >= RAGDOLL_CONFIG.WALL_FALL_DIST_PX ||
          (ev.impactSpeed >= RAGDOLL_CONFIG.WALL_IMPACT_SPEED_TRIGGER &&
            ev.impactVy >= RAGDOLL_CONFIG.WALL_FALL_MIN_VY));
      const fallCharacterCollision = ev.hitCharacter && ev.fallDist >= RAGDOLL_CONFIG.CHARACTER_FALL_DIST_PX;

      if (tumbleCollision || fallGroundCollision || fallWallCollision || fallCharacterCollision) {
        this._onStepPreRagdoll(ev);
        const ragdollStarted = this.enterRagdoll({
          vx: ev.impactVx || this.vx,
          vy: ev.impactVy || this.vy,
          impactNormalX: ev.impactNormalX,
          impactNormalY: ev.impactNormalY,
          canDomino: wasTumblingOrKnocked || (this.flags & CHARACTER_FLAGS.TUMBLING) !== 0,
        });
        if (ragdollStarted) {
          this.isWalkingNow = false;
          return;
        }
      } else if (ev.landed) {
        this._onStepLandedNoRagdoll(ev);
      }

      this._onStepTelemetryFx(ev, dt);

      if (!this.grounded && (this.flags & CHARACTER_FLAGS.KNOCKED_OR_TUMBLING) !== 0) {
        this._onAirborneKnockTick(dt);
      }
    }

    this._stepRotationState(dt);
    this.isWalkingNow = false;
  }

  destroy() {
    if (this.ragdoll) {
      this.ragdoll.destroy();
      this.ragdoll = null;
    }
    this.isRagdoll = false;
    if (this.scene?.physicsWorld?.unregisterCharacter) {
      this.scene.physicsWorld.unregisterCharacter(this);
    }
    this._onDestroy();
  }
}

defineBitmaskAccessors(CharacterEntity.prototype, 'flags', CHARACTER_FLAG_ACCESSOR_MAP);
