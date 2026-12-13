'use strict';

import {
  WORLD_W,
  WATER_Y,
  SCRAP_WALK_SPEED,
  SCRAP_MAX_STEP,
  SCRAP_JUMP_VX,
  SCRAP_JUMP_VY,
  SCRAP_BACKFLIP_VX,
  SCRAP_BACKFLIP_VY,
  SCRAP_MAX_HP,
  TEAMS,
  SPECIES_CONFIG,
  COMBAT_CONFIG,
  RAGDOLL_CONFIG,
  DAMAGE_CAUSE,
  FX_CONFIG,
  getWeaponsForSpecies,
} from './constants.js';
import { createScrapRagdoll, CHARACTER_EVENT_FLAGS } from '../physics/index.js';
import { ScrapView } from '../art/scrapView.js';
import { sfx } from '../audio/sfx.js';
import { scrapVoices } from '../audio/scrapVoices.js';
import { defineBitmaskAccessors } from '../core/bitmask.js';
import { SCRAP_FLAGS, SCRAP_FLAG_ACCESSOR_MAP } from '../sim/scrapFlags.js';

export { SCRAP_FLAGS };

const SHOOT_POSE_DURATION_SEC = 0.42;
const KNOCK_LAUNCH_GRACE_SEC = 0.2;
const MIN_HP_CLAMP = 10;
const MAX_HP_CLAMP = 500;

function getBiomePuffTint(biomeId) {
  switch (biomeId) {
    case 'snow_ice':
      return 0xf2faff;
    case 'glass':
      return 0xdcf7fa;
    case 'shallow_water':
      return 0x9bd7e8;
    default:
      return 0xe8dcc4;
  }
}

/**
 * Functional Scrap gameplay entity.
 * Manages HP, arsenal/ammo, aiming, physics kinematics (via PhysicsWorld's CharacterController),
 * damage/fall/drown rules, and audio cues while delegating all Phaser rendering to ScrapView.
 */
export class Scrap {
  constructor(scene, opts) {
    this.scene = scene;
    this.id = opts.id;
    this.teamId = opts.teamId; // 'teamA' | 'teamB' | 'teamC' | 'teamD'
    // Single 16-bit bitmask storing all Scrap boolean state flags
    this.flags = SCRAP_FLAGS.ALIVE | (opts.isAI ? SCRAP_FLAGS.AI : 0);
    this.team = TEAMS[opts.teamId] || TEAMS.teamA;
    this.species = opts.species;
    this.speciesCfg = SPECIES_CONFIG[opts.species] || SPECIES_CONFIG.capybara;
    this.name = opts.name;
    this.accessories = opts.accessories || {};
    this.lastHitInfo = null;
    this.groundAngle = 0;

    this.x = opts.x;
    this.y = opts.y; // Foot ground contact Y
    this.vx = 0;
    this.vy = 0;
    this.facing = opts.facing || 1;
    this.aimAngle = -0.35;

    const startMaxHp = Number.isFinite(opts.maxHp)
      ? Math.max(MIN_HP_CLAMP, Math.min(MAX_HP_CLAMP, Math.round(opts.maxHp)))
      : SCRAP_MAX_HP;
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
    this.scrapCollisionCooldown = 0;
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

    const ammoMode = opts.ammoMode || scene.rules?.ammoMode || 'standard';
    this.weapons = getWeaponsForSpecies(this.species).map((w) => {
      if (ammoMode === 'unlimited') return { ...w, ammo: Infinity };
      if (ammoMode === 'double' && Number.isFinite(w.ammo)) return { ...w, ammo: w.ammo * 2 };
      return w;
    });
    this.selectedWeaponIndex = Number.isFinite(opts.selectedWeaponIndex)
      ? Math.max(0, Math.min(this.weapons.length - 1, Math.round(opts.selectedWeaponIndex)))
      : 0;

    // Presentation layer (modular SVG rig, weapon sprite, nameplate, pointer, aim reticle)
    this.view = new ScrapView(scene, this);
    this.rig = this.view.rig;
    this.hull = this.view.hull;
    this.headTagOffset = this.view.headTagOffset;

    if (scene.physicsWorld) {
      scene.physicsWorld.registerCharacter(this);
    }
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
    return this.weapons[this.selectedWeaponIndex];
  }

  // ===========================================================================
  // ARSENAL & TURN STATE
  // ===========================================================================

  selectWeapon(idx, animate = true) {
    if (idx < 0 || idx >= this.weapons.length) return false;
    if (this.weapons[idx].ammo <= 0) return false;
    const changed = idx !== this.selectedWeaponIndex;
    this.selectedWeaponIndex = idx;
    if (animate && (changed || !this.view.weaponVisible)) {
      this.playWeaponSwitchAnim(changed);
    } else {
      this.view.syncWeaponTexture(this.getSelectedWeapon());
    }
    return true;
  }

  playWeaponSwitchAnim(playVoice = false) {
    if (!this.alive) return;
    this.view.playWeaponSwitchAnim(this.getSelectedWeapon());
    sfx.playWeaponSwitch();
    if (playVoice) {
      scrapVoices.play(this.species, 'weaponSwitch', { entityId: this.id });
    }
    this.scene.spawnSmokePuff(this.x + this.facing * 14, this.centerY, 0.28, 0xfaf4e6);
  }

  playShootAnim() {
    if (!this.alive) return;
    this.shootPoseTimer = SHOOT_POSE_DURATION_SEC;
    scrapVoices.play(this.species, 'shoot', { entityId: this.id });
    this.view.playShootAnim();
  }

  setWeaponVisible(visible) {
    this.view.setWeaponVisible(visible && this.alive && this.isActive);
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
    this.isActive = active;
    if (active && this.alive) {
      this.playWeaponSwitchAnim();
      this.view.setActiveState(true, this.scene.time.now);
    } else {
      this.isCharging = false;
      this.chargeRatio = 0;
      this.view.setActiveState(false, this.scene.time.now);
    }
  }

  // ===========================================================================
  // MOVEMENT, JUMPING, DAMAGE & PHYSICS LOOP
  // ===========================================================================

  walk(dir, dt, _terrain) {
    const ctrl = this.scene.physicsWorld?.characterController;
    if (!ctrl || (this.flags & SCRAP_FLAGS.WALK_CHECK_MASK) !== SCRAP_FLAGS.ALIVE_GROUNDED) {
      return false;
    }

    const res = ctrl.walkCharacter(this, dir, dt, {
      walkSpeed: SCRAP_WALK_SPEED,
      maxStep: SCRAP_MAX_STEP,
      moveScale: this.scene.rules?.movementScale || 1.0,
      characters: this.scene.scraps,
    });

    if (res.biome) this.currentBiomeId = res.biome.id;
    if (!res.moved) return false;

    if (!res.steppedOffLedge) {
      this.walkAnimTimer += dt * 9.5 * (res.moveScale || 1.0);
      this.isWalkingNow = true;
      if (this.surfaceSplashCd <= 0) {
        switch (this.currentBiomeId) {
          case 'shallow_water':
            this.surfaceSplashCd = 0.22;
            this.scene.spawnSmokePuff(this.x, this.y - 2, 0.22, 0x9bd7e8);
            break;
          case 'snow_ice':
            this.surfaceSplashCd = 0.28;
            this.scene.spawnSmokePuff(this.x, this.y - 1, 0.2, 0xf2faff);
            break;
          default:
            break;
        }
      }
    }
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
    this.backflipAngle = 0;

    this.view.playSquash(0.86, 1.18, 130, 'Quad.easeOut');
    this.scene.spawnSmokePuff(this.x, this.y + 2, 0.28, 0xf5ecdc);

    const biome = this.scene.terrainPhysics?.getBiomeDefAt
      ? this.scene.terrainPhysics.getBiomeDefAt(this.x, this.y + 6)
      : null;
    const biomeJump = biome?.jumpMult ?? 1.0;
    const moveScale = this.scene.rules?.movementScale || 1.0;
    const jumpScale = Math.sqrt(moveScale) * biomeJump;
    if (backflip) {
      this.vx = this.facing * SCRAP_BACKFLIP_VX * jumpScale + this.slideVx * 0.35;
      this.vy = SCRAP_BACKFLIP_VY * jumpScale;
      sfx.playJump(true);
      scrapVoices.play(this.species, 'backflip', { entityId: this.id });
    } else {
      this.vx = this.facing * SCRAP_JUMP_VX * jumpScale + this.slideVx * 0.45;
      this.vy = SCRAP_JUMP_VY * jumpScale;
      sfx.playJump(false);
      scrapVoices.play(this.species, 'jump', { entityId: this.id });
    }
    this.slideVx = 0;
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
        attackerScrapId: hitSource.attackerScrapId || null,
        weaponId: hitSource.weaponId || null,
        weaponKind: hitSource.weaponKind || null,
        bounces: !!hitSource.bounces,
        windFactor: hitSource.windFactor ?? 0,
        timestamp: performance.now(),
      };
    }
    const dmg = Math.round(amount);
    if (dmg > 0) {
      this.hp = Math.max(0, this.hp - dmg);
      this.hurtTimer = COMBAT_CONFIG.HURT_DURATION_SEC;
      this.view.triggerHitFlash();
      this.view.redrawTag();
      this.scene.spawnDamageNumber(this.x, this.y - this.hull.height - 10, `-${dmg}`, this.team.color);
      if (!this.isRagdoll) {
        this.view.playSquash(1.2, 0.8, 105, 'Quad.easeOut');
      }
      this.scene.recordDamageEvent?.(this, dmg, hitSource);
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
    } else if (dmg > 0) {
      sfx.playHurt();
      if (impMag > COMBAT_CONFIG.KNOCK_VOICE_IMPULSE_THRESHOLD) {
        scrapVoices.play(this.species, 'knockback', { entityId: this.id, force: true });
      } else {
        scrapVoices.play(this.species, 'hurt', { entityId: this.id, force: true });
      }
    }
  }

  die(fromWater = false) {
    if (!this.alive) return;
    this.alive = false;
    this.drowned = fromWater;
    this.hp = 0;
    this.setActive(false);

    if (this.scene.recordScrapElimination) {
      this.scene.recordScrapElimination(this, fromWater);
    }

    const wy = this.scene.waterY || WATER_Y;
    if (this.scene.scrapDebris) {
      this.scene.scrapDebris.shatterScrap(this, { fromWater });
    }
    if (this.ragdoll) {
      this.ragdoll.destroy();
      this.ragdoll = null;
    }
    this.isRagdoll = false;
    this.ragdollRecoveryTimer = 0;
    this.ragdollCanDomino = false;

    if (fromWater) {
      sfx.playSplash();
      scrapVoices.play(this.species, 'drown', { entityId: this.id, force: true });
      this.scene.spawnWaterSplash(this.x, wy, true);
      this.scene.spawnDamageNumber(this.x, wy - 38, 'SPLASH! DROWNED!', '#2E6F8E');
    } else {
      sfx.playExplosion(0.75);
      scrapVoices.play(this.species, 'defeat', { entityId: this.id, force: true });
      this.scene.spawnPaperConfetti(this.x, this.centerY, 18, [
        this.team.color,
        '#F7F1E3',
        '#F2B44E',
      ]);
    }
    this.view.hideForDefeat();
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

  /**
   * Converts this live Scrap into a fully articulated multi-body physics ragdoll
   * inside `PhysicsWorld` upon colliding with terrain or another Scrap while falling/tumbling!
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

    // If knocked into a fresh ragdoll mid-recovery, snap cleanly before sampling transforms
    if (this.view.isRecoveringFromRagdoll()) {
      this.view.finishRagdollRecovery(false);
      this.ragdollRecoveryTimer = 0;
    }

    // Clear any in-flight squash tween and ensure rig sits at clean rest scale before sampling!
    this.view.resetSquash?.();
    this.view.syncVisuals(0, this.scene.time?.now || 0);
    const blueprint = this.rig.exportRagdollBlueprint();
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

    const ragdoll = createScrapRagdoll(this.scene.physicsWorld, blueprint, {
      vx: initVx,
      vy: initVy,
      omega: initOmega,
      impactNormalX,
      impactNormalY,
      scrapId: this.id,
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

    this.view.enterRagdoll(ragdoll, blueprint);
    if (this.tumbleVoiceCd <= 0) {
      this.tumbleVoiceCd = COMBAT_CONFIG.TUMBLE_VOICE_COOLDOWN_SEC;
      scrapVoices.play(this.species, 'knockback', { entityId: this.id });
    }
    return true;
  }

  _handleRagdollTerrainImpact(partName, body, info) {
    if (!this.alive || !this.isRagdoll) return;
    if (info.biome) this.currentBiomeId = info.biome.id;

    if (info.impactSpeed >= RAGDOLL_CONFIG.IMPACT_SFX_SPEED && this.ragdollImpactSfxCd <= 0) {
      this.ragdollImpactSfxCd = RAGDOLL_CONFIG.IMPACT_SFX_COOLDOWN_SEC;
      sfx.playBounce(Math.min(0.85, 0.35 + info.impactSpeed / 520));
      this.scene.spawnSmokePuff(info.x, info.y, 0.28, getBiomePuffTint(this.currentBiomeId));
    }

    // Secondary cliff-drop fall damage if the ragdoll tumbles off a high ledge onto lower ground
    if (
      partName === 'body' &&
      this.ragdollFallDmgCd <= 0 &&
      info.normalY < -0.35
    ) {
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

  _updateRagdoll(dt, time) {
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

    // Faint paper dust trail while flying fast as a ragdoll
    if (!resting && rootSpeed > 150) {
      this.knockTrailTimer += dt;
      if (this.knockTrailTimer > FX_CONFIG.KNOCK_TRAIL_INTERVAL_SEC * 1.25) {
        this.knockTrailTimer = 0;
        this.scene.spawnSmokePuff(root.x, root.y, 0.24, 0xf7f1e3);
      }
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
      // If resting on an extremely sheer cliff wall before safety timeout, nudge outward to keep tumbling!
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
   * Cleanly stands the Scrap back up from ragdoll mode onto the nearest solid ground,
   * preserving exact terrain clearance and playing a bouncy recovery pop!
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

    this.flags &= ~SCRAP_FLAGS.CLEAR_ON_RAGDOLL_EXIT;
    this.vx = 0;
    this.vy = 0;
    this.slideVx = 0;
    this.fallStartY = this.y;
    this.currentRotation = this.groundAngle || 0;

    const startedRecovery = this.view.exitRagdoll(this.scene.time?.now || 0);
    this.ragdollRecoveryTimer = startedRecovery ? RAGDOLL_CONFIG.RECOVERY_DURATION_SEC : 0;
    this.syncPreviousState();
    if (this.alive) {
      this.scene.spawnSmokePuff(this.x, this.y, 0.28, getBiomePuffTint(this.currentBiomeId));
    }
  }

  /**
   * Snapshots current kinematic state prior to a fixed physics step (Fix Your Timestep!).
   */
  capturePreviousState() {
    this.prevX = this.x;
    this.prevY = this.y;
    this.prevGroundAngle = this.groundAngle || 0;
    this.prevRotation = this.currentRotation || 0;
    this.prevAimAngle = this.aimAngle || 0;
    this.prevWalkAnimTimer = this.walkAnimTimer || 0;
    this.prevTumbleAnimTimer = this.tumbleAnimTimer || 0;
  }

  /**
   * Synchronizes previous and current state immediately after spawns or teleports.
   */
  syncPreviousState() {
    this.capturePreviousState();
  }

  _stepRotationState(dt) {
    if (!this.grounded) {
      if (this.isKnocked || this.isTumbling) {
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
   * Completely decoupled from frame-rate rendering!
   */
  stepSimulation(dt) {
    if (!this.alive) return;
    this.wasWalkingLastTick = this.isWalkingNow;

    if (this.launchGraceTimer > 0) this.launchGraceTimer = Math.max(0, this.launchGraceTimer - dt);
    if (this.shootPoseTimer > 0) this.shootPoseTimer = Math.max(0, this.shootPoseTimer - dt);
    if (this.hurtTimer > 0) this.hurtTimer = Math.max(0, this.hurtTimer - dt);
    if (this.ragdollRecoveryTimer > 0) {
      this.ragdollRecoveryTimer = Math.max(0, this.ragdollRecoveryTimer - dt);
    }
    if (this.surfaceSplashCd > 0) this.surfaceSplashCd = Math.max(0, this.surfaceSplashCd - dt);
    if (this.tumbleVoiceCd > 0) this.tumbleVoiceCd = Math.max(0, this.tumbleVoiceCd - dt);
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
        sfx.playBounce(0.65);
        this.scene.spawnSmokePuff(this.x, this.y, 0.32, 0xf5ecdc);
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

      // Turn tumbling or falling Scraps into live physics ragdolls when they collide with something!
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
        if (
          (ev.flags &
            (CHARACTER_EVENT_FLAGS.HIT_WALL |
              CHARACTER_EVENT_FLAGS.HIT_CEILING |
              CHARACTER_EVENT_FLAGS.LANDED)) !==
            0 ||
          ev.hitScrap
        ) {
          sfx.playBounce(Math.min(0.85, 0.4 + (ev.impactSpeed || 140) / 500));
          this.scene.spawnSmokePuff(this.x, this.centerY, 0.3, getBiomePuffTint(this.currentBiomeId));
        }
        const ragdollStarted = this.enterRagdoll({
          vx: ev.impactVx || this.vx,
          vy: ev.impactVy || this.vy,
          impactNormalX: ev.impactNormalX,
          impactNormalY: ev.impactNormalY,
          canDomino: wasTumblingOrKnocked || this.isTumbling,
        });
        if (ragdollStarted) {
          this.isWalkingNow = false;
          return;
        }
      } else if (ev.landed) {
        this.view.playSquash(1.12, 0.88, 90, 'Quad.easeOut');
      }

      if (ev.startedTumble && this.tumbleVoiceCd <= 0) {
        this.tumbleVoiceCd = COMBAT_CONFIG.TUMBLE_VOICE_COOLDOWN_SEC;
        scrapVoices.play(this.species, 'knockback', { entityId: this.id });
        this.scene.spawnSmokePuff(this.x, this.y, 0.3, 0xf5ecdc);
      }

      if (ev.sliding && this.surfaceSplashCd <= 0) {
        this.surfaceSplashCd = FX_CONFIG.SLIDE_PUFF_INTERVAL_SEC;
        this.scene.spawnSmokePuff(this.x, this.y - 1, 0.22, getBiomePuffTint(this.currentBiomeId));
      }

      if (!this.grounded && (this.isKnocked || this.isTumbling)) {
        this.knockTrailTimer += dt;
        if (this.knockTrailTimer > FX_CONFIG.KNOCK_TRAIL_INTERVAL_SEC) {
          this.knockTrailTimer = 0;
          this.scene.spawnSmokePuff(this.centerX, this.centerY, 0.26, 0xf7f1e3);
        }
      }
    }

    this._stepRotationState(dt);
    this.isWalkingNow = false;
  }

  /**
   * Render pass: draws the Scrap at its smoothly interpolated pose `alpha` in [0, 1].
   */
  render(renderDt, alpha, time) {
    if (!this.alive) return;
    this.view.syncVisuals(renderDt, time, alpha);
  }

  update(dt, time) {
    this.capturePreviousState();
    this.stepSimulation(dt);
    this.render(dt, 1, time);
  }

  destroy() {
    if (this.ragdoll) {
      this.ragdoll.destroy();
      this.ragdoll = null;
    }
    this.isRagdoll = false;
    if (this.scene.physicsWorld) {
      this.scene.physicsWorld.unregisterCharacter(this);
    }
    this.view.destroy();
  }
}

defineBitmaskAccessors(Scrap.prototype, 'flags', SCRAP_FLAG_ACCESSOR_MAP);
