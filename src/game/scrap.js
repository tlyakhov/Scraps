import {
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
  DAMAGE_CAUSE,
  FX_CONFIG,
  getWeaponsForSpecies,
} from './constants.js';
import { ScrapView } from '../art/scrapView.js';
import { sfx } from '../audio/sfx.js';
import { scrapVoices } from '../audio/scrapVoices.js';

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
    this.isAI = !!opts.isAI;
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

    this.alive = true;
    this.drowned = false;
    this.grounded = false;
    this.isKnocked = false;
    this.isSliding = false;
    this.isTumbling = false;
    this.isBackflipping = false;
    this.isGrappling = false;
    this.backflipAngle = 0;
    this.launchGraceTimer = 0;
    this.fallStartY = opts.y;
    this.tumbleVoiceCd = 0;

    this.walkAnimTimer = 0;
    this.tumbleAnimTimer = 0;
    this.isWalkingNow = false;
    this.shootPoseTimer = 0;
    this.hurtTimer = 0;
    this.scrapCollisionCooldown = 0;
    this.knockTrailTimer = 0;
    this.currentRotation = 0;
    this.slideVx = 0;
    this.currentBiomeId = 'grass';
    this.surfaceSplashCd = 0;

    this.isActive = false;
    this.chargeRatio = 0;
    this.isCharging = false;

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
    if (!ctrl || !this.alive || !this.grounded || this.isKnocked) return false;

    const res = ctrl.walkCharacter(this, dir, dt, {
      walkSpeed: SCRAP_WALK_SPEED,
      maxStep: SCRAP_MAX_STEP,
      moveScale: this.scene.rules?.movementScale || 1.0,
      characters: this.scene.scraps,
    });

    if (res.biome) this.currentBiomeId = res.biome.id;
    if (!res.moved) return false;

    if (!res.steppedOffLedge) {
      this.walkAnimTimer += dt * 7.5 * (res.moveScale || 1.0);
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
    if (!this.alive || !this.grounded || this.isKnocked || this.isTumbling) return false;
    this.grounded = false;
    this.isSliding = false;
    this.isTumbling = false;
    this.y -= 3;
    this.fallStartY = this.y;
    this.isBackflipping = backflip;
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
      this.view.playSquash(1.2, 0.8, 105, 'Quad.easeOut');
      this.scene.recordDamageEvent?.(this, dmg, hitSource);
    }

    const impMag = Math.hypot(impulseX, impulseY);
    if (impMag > 20) {
      if (this.grounded) this.y -= 5;
      this.grounded = false;
      this.isKnocked = true;
      this.isSliding = false;
      this.isTumbling = false;
      this.isBackflipping = false;
      this.launchGraceTimer = KNOCK_LAUNCH_GRACE_SEC;
      this.vx += impulseX;
      this.vy = Math.min(this.vy + impulseY, impulseY);
      this.fallStartY = this.y;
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
    if (!this.alive) return true;
    return (
      this.grounded &&
      !this.isGrappling &&
      !this.isTumbling &&
      !this.isSliding &&
      Math.abs(this.vx) < COMBAT_CONFIG.SETTLED_VEL_EPS &&
      Math.abs(this.vy) < COMBAT_CONFIG.SETTLED_VEL_EPS &&
      Math.abs(this.slideVx) < COMBAT_CONFIG.SETTLED_SLIDE_EPS
    );
  }

  update(dt, time) {
    if (!this.alive) return;

    if (this.launchGraceTimer > 0) this.launchGraceTimer = Math.max(0, this.launchGraceTimer - dt);
    if (this.shootPoseTimer > 0) this.shootPoseTimer = Math.max(0, this.shootPoseTimer - dt);
    if (this.hurtTimer > 0) this.hurtTimer = Math.max(0, this.hurtTimer - dt);
    if (this.surfaceSplashCd > 0) this.surfaceSplashCd = Math.max(0, this.surfaceSplashCd - dt);
    if (this.tumbleVoiceCd > 0) this.tumbleVoiceCd = Math.max(0, this.tumbleVoiceCd - dt);
    if (this.scrapCollisionCooldown > 0) {
      this.scrapCollisionCooldown = Math.max(0, this.scrapCollisionCooldown - dt);
    }

    const fallDmgScale = this.scene.rules?.fallDamageScale ?? 1.0;
    const ctrl = this.scene.physicsWorld?.characterController;

    if (ctrl && !this.isGrappling) {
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
        this.view.playSquash(1.12, 0.88, 90, 'Quad.easeOut');
      }

      if (!this.alive) return;

      if (ev.drowned) {
        this.die(true);
        return;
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

    this.view.syncVisuals(dt, time);
    this.isWalkingNow = false;
  }

  destroy() {
    if (this.scene.physicsWorld) {
      this.scene.physicsWorld.unregisterCharacter(this);
    }
    this.view.destroy();
  }
}
