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
  SCRAP_MAX_HP,
  TEAMS,
  SPECIES_CONFIG,
  getWeaponsForSpecies,
} from './constants.js';
import { ScrapRig } from '../art/scrapRig.js';
import { getHeldWeaponTextureKey } from '../art/weaponArt.js';
import { sfx } from '../audio/sfx.js';
import { scrapVoices } from '../audio/scrapVoices.js';

/**
 * Functional Scrap character controller powered by a modular SVG ScrapRig.
 * Resolves all walking, jumping, landing, overhang, and knockback collisions
 * directly against the Scrap's pixel-measured art-asset silhouette hull!
 */
export class Scrap {
  constructor(scene, opts) {
    this.scene = scene;
    this.id = opts.id;
    this.teamId = opts.teamId; // 'teamA' | 'teamB'
    this.isAI = !!opts.isAI;
    this.team = TEAMS[opts.teamId];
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
      ? Math.max(10, Math.min(500, Math.round(opts.maxHp)))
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
    this.backflipAngle = 0;
    this.launchGraceTimer = 0;
    this.fallStartY = opts.y;
    this.tumbleVoiceCd = 0;

    this.walkAnimTimer = 0;
    this.tumbleAnimTimer = 0;
    this.isWalkingNow = false;
    this.shootPoseTimer = 0;
    this.hurtTimer = 0; // Drives 3-frame animated hurt face SVGs when damaged!
    this.scrapCollisionCooldown = 0;
    this.knockTrailTimer = 0;
    this.currentRotation = 0;
    this.slideVx = 0;
    this.currentBiomeId = 'grass';
    this.surfaceSplashCd = 0;

    const ammoMode = opts.ammoMode || scene.rules?.ammoMode || 'standard';
    this.weapons = getWeaponsForSpecies(this.species).map((w) => {
      if (ammoMode === 'unlimited') return { ...w, ammo: Infinity };
      if (ammoMode === 'double' && Number.isFinite(w.ammo)) return { ...w, ammo: w.ammo * 2 };
      return w;
    });
    this.selectedWeaponIndex = Number.isFinite(opts.selectedWeaponIndex)
      ? Math.max(0, Math.min(this.weapons.length - 1, Math.round(opts.selectedWeaponIndex)))
      : 0;

    // Modular multi-component SVG Scrap rig (distinct proportions + bipedal/quadruped!)
    this.rig = new ScrapRig(scene, {
      species: this.species,
      teamId: this.teamId,
      accessories: this.accessories,
    });

    // Exact world-pixel collision hull measured directly from the loaded SVG/PNG art!
    this.hull = this.rig.getWorldCollisionHull();
    this.headTagOffset = Math.round(this.hull.height + 24);

    this.weaponSprite = scene.add
      .image(
        this.x,
        this.y - this.hull.centerYOffset,
        getHeldWeaponTextureKey(this.weapons[this.selectedWeaponIndex].id)
      )
      .setOrigin(0.32, 0.5)
      .setScale(0.58)
      .setDepth(32)
      .setVisible(false);
    this.weaponVisible = false;
    this.weaponRecoilOffset = 0;
    this.weaponSwitchScale = 1;
    this.weaponSwitchSpin = 0;

    this.tagContainer = scene.add.container(this.x, this.y - this.headTagOffset).setDepth(42).setAlpha(0.78);
    this.tagBg = scene.add.graphics();
    this.nameText = scene.add
      .text(0, -6.5, this.name, {
        fontFamily: 'Georgia, "Times New Roman", serif',
        fontSize: '11.5px',
        fontStyle: 'bold',
        color: '#3A2A20',
      })
      .setOrigin(0.5, 0.5);
    this.hpText = scene.add
      .text(0, 6.5, `${this.hp}`, {
        fontFamily: '"Trebuchet MS", system-ui, sans-serif',
        fontSize: '10.5px',
        fontStyle: 'bold',
        color: this.team.colorDark,
      })
      .setOrigin(0.5, 0.5);

    this.tagContainer.add([this.tagBg, this.nameText, this.hpText]);
    this._redrawTag();

    this.pointer = scene.add
      .image(this.x, this.y - this.headTagOffset - 34, 'mod_fx_pointer_0')
      .setScale(0.44)
      .setDepth(45)
      .setVisible(false);

    this.aimGfx = scene.add.graphics().setDepth(44);
    this.isActive = false;
    this.chargeRatio = 0;
    this.isCharging = false;
    this.craneSprite = null;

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
  // WEAPONS & UI
  // ===========================================================================

  selectWeapon(idx, animate = true) {
    if (idx < 0 || idx >= this.weapons.length) return false;
    if (this.weapons[idx].ammo <= 0) return false;
    const changed = idx !== this.selectedWeaponIndex;
    this.selectedWeaponIndex = idx;
    if (animate && (changed || !this.weaponVisible)) {
      this.playWeaponSwitchAnim(changed);
    } else {
      this._syncWeaponTexture();
    }
    return true;
  }

  _syncWeaponTexture() {
    const w = this.getSelectedWeapon();
    if (!w) return;
    const key = getHeldWeaponTextureKey(w.id);
    if (this.scene.textures.exists(key)) {
      this.weaponSprite.setTexture(key);
    }
  }

  playWeaponSwitchAnim(playVoice = false) {
    if (!this.alive) return;
    this._syncWeaponTexture();
    this.weaponVisible = true;
    this.weaponSprite.setVisible(true);
    sfx.playWeaponSwitch();
    if (playVoice) {
      scrapVoices.play(this.species, 'weaponSwitch', { entityId: this.id });
    }

    if (this._switchTween) {
      this._switchTween.stop();
      this._switchTween = null;
    }

    this.weaponSwitchScale = 0.05;
    this.weaponSwitchSpin = -0.85;
    this._switchTween = this.scene.tweens.add({
      targets: this,
      weaponSwitchScale: 1.0,
      weaponSwitchSpin: 0,
      duration: 240,
      ease: 'Back.easeOut',
    });

    this.scene.tweens.add({
      targets: this.rig,
      squashX: 1.1,
      squashY: 0.9,
      duration: 95,
      yoyo: true,
      ease: 'Quad.easeOut',
    });

    this.scene.spawnSmokePuff(this.x + this.facing * 14, this.centerY, 0.28, 0xfaf4e6);
  }

  playShootAnim() {
    if (!this.alive) return;
    this.shootPoseTimer = 0.42;
    scrapVoices.play(this.species, 'shoot', { entityId: this.id });

    this.weaponRecoilOffset = -11;
    this.scene.tweens.add({
      targets: this,
      weaponRecoilOffset: 0,
      duration: 220,
      ease: 'Back.easeOut',
    });

    this.scene.tweens.add({
      targets: this.rig,
      squashX: 0.88,
      squashY: 1.13,
      duration: 110,
      yoyo: true,
      ease: 'Cubic.easeOut',
    });
  }

  setWeaponVisible(visible) {
    this.weaponVisible = visible && this.alive && this.isActive;
    this.weaponSprite.setVisible(this.weaponVisible);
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
    this.pointer.setVisible(active && this.alive);
    this.tagContainer.setAlpha(active ? 0.92 : 0.78);
    if (active && this.alive) {
      this.pointer.setPosition(this.x, this.y - this.headTagOffset - 34);
      this.playWeaponSwitchAnim();
      this._updateHeldWeapon(this.scene.time.now, 0);
    } else {
      this.isCharging = false;
      this.chargeRatio = 0;
      this.weaponVisible = false;
      this.weaponSprite.setVisible(false);
      this.aimGfx.clear();
    }
  }

  _redrawTag() {
    this.tagBg.clear();
    const w = Math.max(66, Math.ceil(this.nameText.width) + 22);
    const h = 38;
    this.tagBg.fillStyle(0x2a1b12, 0.16);
    this.tagBg.fillRoundedRect(-w / 2 + 2, -h / 2 + 3, w, h, 6);
    this.tagBg.fillStyle(0xf9f3e6, 0.88);
    this.tagBg.fillRoundedRect(-w / 2, -h / 2, w, h, 6);
    this.tagBg.fillStyle(this.team.accentHex, 0.95);
    this.tagBg.fillRoundedRect(-w / 2, -h / 2, w, 4, { tl: 6, tr: 6, bl: 0, br: 0 });
    const pct = Math.max(0, Math.min(1, this.hp / Math.max(1, this.maxHp || SCRAP_MAX_HP)));
    this.tagBg.fillStyle(0xdfd3be, 0.9);
    this.tagBg.fillRoundedRect(-w / 2 + 6, h / 2 - 5.5, w - 12, 3, 1.5);
    this.tagBg.fillStyle(this.team.accentHex, 0.95);
    this.tagBg.fillRoundedRect(-w / 2 + 6, h / 2 - 5.5, (w - 12) * pct, 3, 1.5);
    this.hpText.setText(`${Math.ceil(this.hp)}`);
  }

  // ===========================================================================
  // MOVEMENT, JUMPING, DAMAGE & PHYSICS LOOP (delegated to PhysicsWorld!)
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
      // Tactile splash / snow puff footprints on shallow water & snow/ice!
      if (this.surfaceSplashCd <= 0) {
        if (this.currentBiomeId === 'shallow_water') {
          this.surfaceSplashCd = 0.22;
          this.scene.spawnSmokePuff(this.x, this.y - 2, 0.22, 0x9bd7e8);
        } else if (this.currentBiomeId === 'snow_ice') {
          this.surfaceSplashCd = 0.28;
          this.scene.spawnSmokePuff(this.x, this.y - 1, 0.2, 0xf2faff);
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

    this.scene.tweens.add({
      targets: this.rig,
      squashX: 0.86,
      squashY: 1.18,
      duration: 130,
      yoyo: true,
      ease: 'Quad.easeOut',
    });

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
    this.aimAngle = Math.max(-Math.PI * 0.46, Math.min(Math.PI * 0.42, this.aimAngle + deltaRad));
  }

  applyDamage(amount, impulseX = 0, impulseY = 0, hitSource = null) {
    if (!this.alive) return;
    if (hitSource && hitSource.attackerTeamId) {
      this.lastHitInfo = {
        attackerTeamId: hitSource.attackerTeamId,
        weaponId: hitSource.weaponId || null,
        timestamp: performance.now(),
      };
    }
    const dmg = Math.round(amount);
    if (dmg > 0) {
      this.hp = Math.max(0, this.hp - dmg);
      // 1. Trigger 3-frame animated HURT face SVG sequence!
      this.hurtTimer = 2.0;
      // 2. Crisp 2-3 frame white hit flash across the entire modular Scrap silhouette!
      this.rig.triggerHitFlash(0.085);
      this._redrawTag();
      this.scene.spawnDamageNumber(this.x, this.y - this.hull.height - 10, `-${dmg}`, this.team.color);

      this.scene.tweens.add({
        targets: this.rig,
        squashX: 1.2,
        squashY: 0.8,
        duration: 105,
        yoyo: true,
        ease: 'Quad.easeOut',
      });
    }

    const impMag = Math.hypot(impulseX, impulseY);
    if (impMag > 20) {
      if (this.grounded) this.y -= 5;
      this.grounded = false;
      this.isKnocked = true;
      this.isSliding = false;
      this.isTumbling = false;
      this.isBackflipping = false;
      this.launchGraceTimer = 0.14;
      this.vx += impulseX;
      this.vy = Math.min(this.vy + impulseY, impulseY);
      this.fallStartY = this.y;
    }

    if (this.hp <= 0) {
      this.die(false);
    } else {
      // Expressive cartoon animal verbal reaction!
      if (dmg > 0) {
        scrapVoices.play(this.species, 'hurt', { entityId: this.id, force: true });
        if (impMag > 165) {
          scrapVoices.play(this.species, 'knockback', {
            entityId: this.id,
            delaySec: 0.16,
            force: true,
          });
        }
      } else if (impMag > 165) {
        scrapVoices.play(this.species, 'knockback', { entityId: this.id, force: true });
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
    // Break apart all modular paper-cutout body shapes into individual colliding physics pieces!
    if (this.scene.scrapDebris) {
      this.scene.scrapDebris.shatterScrap(this, { fromWater });
    }

    if (fromWater) {
      sfx.playSplash();
      scrapVoices.play(this.species, 'drown', { entityId: this.id, force: true });
      this.scene.spawnWaterSplash(this.x, wy, true);
      this.scene.spawnDamageNumber(this.x, wy - 38, 'SPLASH! DROWNED!', '#2E6F8E');
      this.rig.setVisible(false);
      this.weaponSprite.setVisible(false);
      this.tagContainer.setVisible(false);
    } else {
      sfx.playExplosion(0.75);
      scrapVoices.play(this.species, 'defeat', { entityId: this.id, force: true });
      this.scene.spawnPaperConfetti(this.x, this.centerY, 18, [
        this.team.color,
        '#F7F1E3',
        '#F2B44E',
      ]);
      this.rig.setVisible(false);
      this.weaponSprite.setVisible(false);
      this.tagContainer.setVisible(false);
    }
  }

  isSettled() {
    if (!this.alive) return true;
    return (
      this.grounded &&
      !this.isTumbling &&
      !this.isSliding &&
      Math.abs(this.vx) < 4 &&
      Math.abs(this.vy) < 4 &&
      Math.abs(this.slideVx) < 10
    );
  }

  update(dt, time, terrain) {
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

    if (ctrl) {
      const ev = ctrl.stepCharacter(this, dt, {
        maxStep: SCRAP_MAX_STEP,
        characters: this.scene.scraps,
      });

      if (ev.biome) this.currentBiomeId = ev.biome.id;

      if (ev.bounced) {
        sfx.playBounce(0.65);
        this.scene.spawnSmokePuff(this.x, this.y, 0.32, 0xf5ecdc);
        if (ev.fallDist > 175 && fallDmgScale > 0) {
          const fallDmg = Math.round(Math.min(28, Math.floor((ev.fallDist - 160) * 0.11)) * fallDmgScale);
          if (fallDmg > 0) this.applyDamage(fallDmg, 0, 0);
        }
      } else if (ev.landed) {
        if (ev.fallDist > 185 && fallDmgScale > 0) {
          const fallDmg = Math.round(Math.min(30, Math.floor((ev.fallDist - 170) * 0.12)) * fallDmgScale);
          if (fallDmg > 0) this.applyDamage(fallDmg, 0, 0);
        }
        this.scene.tweens.add({
          targets: this.rig,
          squashX: 1.12,
          squashY: 0.88,
          duration: 90,
          yoyo: true,
          ease: 'Quad.easeOut',
        });
      }

      if (!this.alive) return;

      if (ev.drowned) {
        this.die(true);
        return;
      }

      if (ev.startedTumble && this.tumbleVoiceCd <= 0) {
        this.tumbleVoiceCd = 1.4;
        scrapVoices.play(this.species, 'knockback', { entityId: this.id });
        this.scene.spawnSmokePuff(this.x, this.y, 0.3, 0xf5ecdc);
      }

      if (ev.sliding && this.surfaceSplashCd <= 0) {
        this.surfaceSplashCd = 0.16;
        const puffTint =
          this.currentBiomeId === 'snow_ice'
            ? 0xf2faff
            : this.currentBiomeId === 'glass'
              ? 0xdcf7fa
              : this.currentBiomeId === 'shallow_water'
                ? 0x9bd7e8
                : 0xe8dcc4;
        this.scene.spawnSmokePuff(this.x, this.y - 1, 0.22, puffTint);
      }

      if (!this.grounded && (this.isKnocked || this.isTumbling)) {
        this.knockTrailTimer += dt;
        if (this.knockTrailTimer > 0.065) {
          this.knockTrailTimer = 0;
          this.scene.spawnSmokePuff(this.centerX, this.centerY, 0.26, 0xf7f1e3);
        }
      }
    }

    // Determine animation mode
    let mode = 'idle';
    if (this.shootPoseTimer > 0) {
      mode = 'shoot';
    } else if (!this.grounded) {
      if (this.isKnocked || this.isTumbling || this.isBackflipping) {
        mode = 'tumble';
        this.tumbleAnimTimer += dt * (this.isKnocked || this.isTumbling ? 6.5 : 5.0);
      } else {
        mode = 'jump';
      }
    } else if (this.isSliding) {
      mode = 'jump';
    } else if (this.isWalkingNow) {
      mode = 'walk';
    }

    let yVisualOffset = 0;
    let rot = 0;
    if (!this.grounded) {
      if (this.isKnocked || this.isTumbling) {
        this.currentRotation += dt * (this.isKnocked ? 9.0 : 8.2) * Math.sign(this.vx || this.facing);
        rot = this.currentRotation;
      } else if (this.isBackflipping) {
        this.backflipAngle += dt * 11.5 * -this.facing;
        rot = this.backflipAngle;
        this.currentRotation = rot;
      } else {
        rot = Phaser.Math.Clamp(this.vy * 0.00085 * this.facing, -0.28, 0.28);
        this.currentRotation = rot;
      }
    } else if (this.isSliding) {
      // Lean slightly back against the downhill skid so sliding reads clearly!
      yVisualOffset = 1.5;
      rot = this.groundAngle * 1.15 - Math.sign(this.slideVx || 1) * 0.14;
      this.currentRotation = rot;
    } else if (this.isWalkingNow) {
      const bounceAmp = this.rig.locomotion === 'bipedal' ? 3.2 : 4.2;
      yVisualOffset = -Math.abs(Math.sin(this.walkAnimTimer * Math.PI * 0.5)) * bounceAmp;
      rot = this.groundAngle + Math.sin(this.walkAnimTimer * Math.PI) * 0.055;
      this.currentRotation = rot;
    } else {
      // Planted feet during idle: ZERO container vertical bob or tilt so feet stay glued to the landscape!
      yVisualOffset = 0;
      rot = this.groundAngle;
      this.currentRotation = rot;
    }

    const weaponAimActive = this.isActive && this.weaponVisible && !this.isKnocked && !this.isTumbling;
    this.rig.updateVisuals(dt, {
      x: this.x,
      y: this.y + yVisualOffset,
      facing: this.facing,
      rot,
      mode,
      walkPhase: this.walkAnimTimer,
      tumblePhase: this.tumbleAnimTimer,
      hurtActive: this.hurtTimer > 0,
      grounded: this.grounded,
      groundAngle: this.groundAngle,
      time,
      weaponAimActive,
      aimAngle: this.aimAngle,
    });

    this.isWalkingNow = false;
    this._updateHeldWeapon(time, yVisualOffset);

    this.tagContainer.setPosition(this.x, this.y - this.headTagOffset);

    if (this.isActive) {
      this.pointer.setVisible(true);
      this.pointer.setPosition(
        this.x,
        this.y - this.headTagOffset - 34 + Math.sin(time * 0.007) * 5
      );
      this._drawAimVisuals();
    } else {
      this.pointer.setVisible(false);
      this.aimGfx.clear();
    }
  }

  _updateHeldWeapon(time, yVisualOffset) {
    if (!this.isActive || !this.alive || !this.weaponVisible || this.isKnocked || this.isTumbling) {
      this.weaponSprite.setVisible(false);
      return;
    }
    const w = this.getSelectedWeapon();
    if (!w) {
      this.weaponSprite.setVisible(false);
      return;
    }
    this.weaponSprite.setVisible(true);
    const worldAngle = this.getWorldAimAngle();

    // Attach weapon directly to the bipedal hand or sitting quadruped front paw!
    const handPos = this.rig.getWeaponHandWorldPosition(this.weaponRecoilOffset, worldAngle);
    this.weaponSprite.setPosition(handPos.x, handPos.y);
    this.weaponSprite.setScale(0.58 * this.weaponSwitchScale);

    if (w.targetMap || w.kind === 'mine') {
      this.weaponSprite.setFlipX(this.facing < 0);
      this.weaponSprite.setFlipY(false);
      this.weaponSprite.setRotation(this.weaponSwitchSpin * this.facing);
    } else {
      this.weaponSprite.setFlipX(false);
      this.weaponSprite.setFlipY(this.facing < 0);
      this.weaponSprite.setRotation(worldAngle + this.weaponSwitchSpin * this.facing);
    }
  }

  _drawAimVisuals() {
    this.aimGfx.clear();
    const weapon = this.getSelectedWeapon();
    if (!weapon || weapon.targetMap || weapon.kind === 'mine') return;

    const ang = this.getWorldAimAngle();
    const cx = this.centerX;
    const cy = this.centerY;
    const dist = weapon.kind === 'melee' ? 46 : 64;
    const tx = cx + Math.cos(ang) * dist;
    const ty = cy + Math.sin(ang) * dist;

    this.aimGfx.lineStyle(2, 0x3a2a20, 0.35);
    for (let i = 1; i <= 4; i++) {
      const f0 = i / 5.5;
      const f1 = (i + 0.45) / 5.5;
      this.aimGfx.beginPath();
      this.aimGfx.moveTo(cx + Math.cos(ang) * dist * f0, cy + Math.sin(ang) * dist * f0);
      this.aimGfx.lineTo(cx + Math.cos(ang) * dist * f1, cy + Math.sin(ang) * dist * f1);
      this.aimGfx.strokePath();
    }

    this.aimGfx.fillStyle(0xf9f3e6, 0.92);
    this.aimGfx.fillCircle(tx, ty, 8.5);
    this.aimGfx.lineStyle(2.5, this.team.accentHex, 1);
    this.aimGfx.strokeCircle(tx, ty, 8.5);
    this.aimGfx.fillStyle(this.team.accentHex, 1);
    this.aimGfx.fillCircle(tx, ty, 2.5);

    if (this.isCharging && this.chargeRatio > 0.01) {
      const dots = 12;
      const lit = Math.ceil(this.chargeRatio * dots);
      for (let i = 0; i < lit; i++) {
        const t = (i + 1) / dots;
        const r = 20 + t * 56;
        const px = cx + Math.cos(ang) * r;
        const py = cy + Math.sin(ang) * r;
        const rad = 2.6 + t * 3.8;
        const col = t < 0.45 ? 0x76a465 : t < 0.78 ? 0xf2b44e : 0xd65a47;
        this.aimGfx.fillStyle(0x2a1b12, 0.22);
        this.aimGfx.fillCircle(px + 1, py + 1.5, rad);
        this.aimGfx.fillStyle(col, 0.96);
        this.aimGfx.fillCircle(px, py, rad);
      }
    }
  }

  destroy() {
    if (this.scene.physicsWorld) {
      this.scene.physicsWorld.unregisterCharacter(this);
    }
    this.rig.destroy();
    this.weaponSprite.destroy();
    this.tagContainer.destroy();
    this.pointer.destroy();
    this.aimGfx.destroy();
    if (this.craneSprite) this.craneSprite.destroy();
  }
}
