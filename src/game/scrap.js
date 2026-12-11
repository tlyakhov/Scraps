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
import { getHeldWeaponTextureKey } from '../art/weaponArt.js';
import { sfx } from '../audio/sfx.js';

/**
 * Functional Scrap character controller:
 * movement, terrain slope alignment, jumping, backflips, knockback physics,
 * health, weapon switching, and aiming — completely decoupled from procedural art generation.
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
    this.texturePrefix = opts.texturePrefix; // Pre-rendered by src/art/scrapRenderer.js
    this.accessories = opts.accessories || {};
    this.lastHitInfo = null;
    this.groundAngle = 0;

    this.x = opts.x;
    this.y = opts.y; // Foot ground contact Y
    this.vx = 0;
    this.vy = 0;
    this.facing = opts.facing || 1;
    this.aimAngle = -0.35;

    this.hp = SCRAP_MAX_HP;
    this.alive = true;
    this.drowned = false;
    this.grounded = false;
    this.isKnocked = false;
    this.isBackflipping = false;
    this.backflipAngle = 0;
    this.launchGraceTimer = 0;
    this.fallStartY = opts.y;

    this.walkAnimTimer = 0;
    this.tumbleAnimTimer = 0;
    this.isWalkingNow = false;
    this.shootPoseTimer = 0;
    this.currentPose = 'idle';
    this.baseScale = 0.46;
    this.knockTrailTimer = 0;

    // True visual center-of-mass pivot for centered spins & slope alignment
    this.footOriginY = 0.89;
    this.pivotOriginY = this.species === 'giraffe' ? 0.52 : 0.55;
    this.visualCenterOffset = (this.footOriginY - this.pivotOriginY) * 128 * this.baseScale;

    this.weapons = getWeaponsForSpecies(this.species);
    this.selectedWeaponIndex = 0;

    this.sprite = scene.add
      .image(this.x, this.y - this.visualCenterOffset, this._poseKey('idle'))
      .setOrigin(0.5, this.pivotOriginY)
      .setScale(this.baseScale)
      .setDepth(30);

    this.weaponSprite = scene.add
      .image(this.x, this.y - 20, getHeldWeaponTextureKey(this.weapons[0].id))
      .setOrigin(0.32, 0.5)
      .setScale(0.58)
      .setDepth(32)
      .setVisible(false);
    this.weaponVisible = false;
    this.weaponRecoilOffset = 0;
    this.weaponSwitchScale = 1;
    this.weaponSwitchSpin = 0;

    this.tagContainer = scene.add.container(this.x, this.y - 72).setDepth(42).setAlpha(0.78);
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
      .image(this.x, this.y - 102, 'ui_pointer')
      .setScale(0.65)
      .setDepth(45)
      .setVisible(false);

    this.aimGfx = scene.add.graphics().setDepth(44);
    this.isActive = false;
    this.chargeRatio = 0;
    this.isCharging = false;
    this.craneSprite = null;
  }

  _poseKey(pose) {
    return `${this.texturePrefix}_${pose}`;
  }

  _setPose(pose) {
    if (this.currentPose === pose) return;
    this.currentPose = pose;
    this.sprite.setTexture(this._poseKey(pose));
  }

  get centerX() {
    return this.x;
  }

  get centerY() {
    return this.y - 19;
  }

  getWorldAimAngle() {
    return this.facing === 1 ? this.aimAngle : Math.PI - this.aimAngle;
  }

  getSelectedWeapon() {
    return this.weapons[this.selectedWeaponIndex];
  }

  selectWeapon(idx, animate = true) {
    if (idx < 0 || idx >= this.weapons.length) return false;
    if (this.weapons[idx].ammo <= 0) return false;
    const changed = idx !== this.selectedWeaponIndex;
    this.selectedWeaponIndex = idx;
    if (animate && (changed || !this.weaponVisible)) {
      this.playWeaponSwitchAnim();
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

  playWeaponSwitchAnim() {
    if (!this.alive) return;
    this._syncWeaponTexture();
    this.weaponVisible = true;
    this.weaponSprite.setVisible(true);
    sfx.playWeaponSwitch();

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
      targets: this.sprite,
      scaleX: this.baseScale * 1.1,
      scaleY: this.baseScale * 0.9,
      duration: 95,
      yoyo: true,
      ease: 'Quad.easeOut',
    });

    this.scene.spawnSmokePuff(this.x + this.facing * 14, this.y - 22, 0.28, 0xfaf4e6);
  }

  playShootAnim() {
    if (!this.alive) return;
    this.shootPoseTimer = 0.36;
    this._setPose('shoot');

    this.weaponRecoilOffset = -11;
    this.scene.tweens.add({
      targets: this,
      weaponRecoilOffset: 0,
      duration: 220,
      ease: 'Back.easeOut',
    });

    this.scene.tweens.add({
      targets: this.sprite,
      scaleX: this.baseScale * 0.88,
      scaleY: this.baseScale * 1.13,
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
      if (w.ammo === 0) {
        this._pendingResetToRocket = true;
      }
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
      const headOffset = this.species === 'giraffe' ? 84 : 72;
      this.pointer.setPosition(this.x, this.y - headOffset - 34);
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
    const pct = Math.max(0, Math.min(1, this.hp / SCRAP_MAX_HP));
    this.tagBg.fillStyle(0xdfd3be, 0.9);
    this.tagBg.fillRoundedRect(-w / 2 + 6, h / 2 - 5.5, w - 12, 3, 1.5);
    this.tagBg.fillStyle(this.team.accentHex, 0.95);
    this.tagBg.fillRoundedRect(-w / 2 + 6, h / 2 - 5.5, (w - 12) * pct, 3, 1.5);
    this.hpText.setText(`${Math.ceil(this.hp)}`);
  }

  walk(dir, dt, terrain) {
    if (!this.alive || !this.grounded || this.isKnocked) return false;
    this.facing = dir >= 0 ? 1 : -1;
    const stepX = dir * SCRAP_WALK_SPEED * dt;
    const nextX = Math.max(24, Math.min(WORLD_W - 24, this.x + stepX));

    const groundY = terrain.findGroundNear(nextX, this.y, SCRAP_MAX_STEP, 14);
    if (groundY !== null) {
      if (!terrain.isSolid(nextX, groundY - 14) && !terrain.isSolid(nextX, groundY - 26)) {
        this.x = nextX;
        this.y = groundY;
        this.walkAnimTimer += dt * 11;
        this.isWalkingNow = true;
        this.fallStartY = this.y;
        return true;
      }
    } else {
      if (!terrain.isSolid(nextX, this.y - 14)) {
        this.x = nextX;
        this.grounded = false;
        this.vx = dir * SCRAP_WALK_SPEED * 0.75;
        this.vy = 10;
        this.fallStartY = this.y;
        return true;
      }
    }
    return false;
  }

  jump(backflip = false) {
    if (!this.alive || !this.grounded || this.isKnocked) return false;
    this.grounded = false;
    this.y -= 3;
    this.fallStartY = this.y;
    this.isBackflipping = backflip;
    this.backflipAngle = 0;

    this.scene.tweens.add({
      targets: this.sprite,
      scaleX: this.baseScale * 0.86,
      scaleY: this.baseScale * 1.18,
      duration: 130,
      yoyo: true,
      ease: 'Quad.easeOut',
    });

    this.scene.spawnSmokePuff(this.x, this.y + 2, 0.28, 0xf5ecdc);

    if (backflip) {
      this.vx = this.facing * SCRAP_BACKFLIP_VX;
      this.vy = SCRAP_BACKFLIP_VY;
      sfx.playJump(true);
    } else {
      this.vx = this.facing * SCRAP_JUMP_VX;
      this.vy = SCRAP_JUMP_VY;
      sfx.playJump(false);
    }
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
      this._redrawTag();
      this.scene.spawnDamageNumber(this.x, this.y - 54, `-${dmg}`, this.team.color);

      this.scene.tweens.add({
        targets: this.sprite,
        scaleX: this.baseScale * 1.18,
        scaleY: this.baseScale * 0.82,
        duration: 95,
        yoyo: true,
        ease: 'Quad.easeOut',
      });
    }

    const impMag = Math.hypot(impulseX, impulseY);
    if (impMag > 20) {
      if (this.grounded) {
        this.y -= 5;
      }
      this.grounded = false;
      this.isKnocked = true;
      this.isBackflipping = false;
      this.launchGraceTimer = 0.14;
      this.vx += impulseX;
      this.vy = Math.min(this.vy + impulseY, impulseY);
      this.fallStartY = this.y;
    }

    if (this.hp <= 0) {
      this.die(false);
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

    if (fromWater) {
      sfx.playSplash();
      this.scene.spawnWaterSplash(this.x, WATER_Y, true);
      this.scene.spawnDamageNumber(this.x, WATER_Y - 38, 'SPLASH! DROWNED!', '#2E6F8E');
      this.sprite.setVisible(false);
      this.weaponSprite.setVisible(false);
      this.tagContainer.setVisible(false);
    } else {
      sfx.playExplosion(0.75);
      this.scene.spawnPaperConfetti(this.x, this.centerY, 24, [
        this.team.color,
        '#F7F1E3',
        '#F2B44E',
      ]);
      this.sprite.setVisible(false);
      this.weaponSprite.setVisible(false);
      this.tagContainer.setVisible(false);

      const gy = this.scene.terrainPhysics.findTopGroundY(this.x);
      const craneY = gy !== null && gy < WATER_Y ? Math.min(this.y, gy) : this.y;
      if (craneY < WATER_Y - 4) {
        this.craneSprite = this.scene.add
          .image(this.x, craneY - 2, 'origami_crane')
          .setOrigin(0.5, 0.9)
          .setScale(0.52)
          .setDepth(24);
      }
    }
  }

  isSettled() {
    if (!this.alive) return true;
    return this.grounded && Math.abs(this.vx) < 4 && Math.abs(this.vy) < 4;
  }

  update(dt, time, terrain) {
    if (!this.alive) return;

    if (this.launchGraceTimer > 0) this.launchGraceTimer = Math.max(0, this.launchGraceTimer - dt);
    if (this.shootPoseTimer > 0) this.shootPoseTimer = Math.max(0, this.shootPoseTimer - dt);

    if (!this.grounded) {
      this.vy += GRAVITY * dt;
      const drag = this.isKnocked ? 0.985 : 0.93;
      this.vx *= Math.pow(drag, dt);

      const speed = Math.hypot(this.vx, this.vy);
      const steps = Math.max(1, Math.ceil((speed * dt) / 4));
      const subDt = dt / steps;

      for (let s = 0; s < steps; s++) {
        const nx = this.x + this.vx * subDt;
        const ny = this.y + this.vy * subDt;

        if (nx < 6 || nx > WORLD_W - 6) {
          this.x = nx;
          if (nx < -60 || nx > WORLD_W + 60) {
            this.die(true);
            return;
          }
        } else {
          const skipHorizWall = this.launchGraceTimer > 0 && this.vy < -40;
          if (!skipHorizWall && terrain.isSolid(nx + Math.sign(this.vx) * 10, this.y - 16)) {
            this.vx *= -0.45;
          } else {
            this.x = nx;
          }
        }

        if (this.vy < 0 && terrain.isSolid(this.x, ny - 32)) {
          this.vy = Math.abs(this.vy) * 0.3;
        }

        if (this.vy >= 0 && this.launchGraceTimer <= 0 && terrain.isSolid(this.x, ny)) {
          let landY = ny;
          while (landY > 0 && terrain.isSolid(this.x, landY - 1)) landY -= 1;
          this.y = landY;

          const fallDist = this.y - this.fallStartY;
          if (this.isKnocked && this.vy > 185) {
            const n = terrain.getSurfaceNormal(this.x, this.y);
            const dot = this.vx * n.x + this.vy * n.y;
            this.vx = (this.vx - 2 * dot * n.x) * 0.48;
            this.vy = (this.vy - 2 * dot * n.y) * 0.48;
            sfx.playBounce(0.65);
            this.scene.spawnSmokePuff(this.x, this.y, 0.32, 0xf5ecdc);
            if (fallDist > 175) {
              const fallDmg = Math.min(28, Math.floor((fallDist - 160) * 0.11));
              if (fallDmg > 0) this.applyDamage(fallDmg, 0, 0);
            }
            this.fallStartY = this.y;
            if (Math.abs(this.vy) < 75) {
              this.vy = 0;
              this.vx = 0;
              this.grounded = true;
              this.isKnocked = false;
              this.isBackflipping = false;
            }
          } else {
            if (fallDist > 185) {
              const fallDmg = Math.min(30, Math.floor((fallDist - 170) * 0.12));
              if (fallDmg > 0) this.applyDamage(fallDmg, 0, 0);
            }
            this.vx = 0;
            this.vy = 0;
            this.grounded = true;
            this.isKnocked = false;
            this.isBackflipping = false;
            this.scene.tweens.add({
              targets: this.sprite,
              scaleX: this.baseScale * 1.12,
              scaleY: this.baseScale * 0.88,
              duration: 90,
              yoyo: true,
              ease: 'Quad.easeOut',
            });
          }
          break;
        } else {
          this.y = ny;
        }
      }

      if (this.isKnocked) {
        this.knockTrailTimer += dt;
        if (this.knockTrailTimer > 0.065) {
          this.knockTrailTimer = 0;
          this.scene.spawnSmokePuff(this.centerX, this.centerY, 0.28, 0xf7f1e3);
        }
      }
    } else {
      if (!terrain.isSolid(this.x, this.y + 1) && !terrain.isSolid(this.x, this.y + 2)) {
        this.grounded = false;
        this.fallStartY = this.y;
      } else {
        while (this.y > 40 && terrain.isSolid(this.x, this.y - 1)) this.y -= 1;
      }
    }

    if (this.y >= WATER_Y + 10) {
      this.die(true);
      return;
    }

    // Choose paper-cutout pose frame
    if (this.shootPoseTimer > 0) {
      this._setPose('shoot');
    } else if (!this.grounded) {
      if (this.isKnocked || this.isBackflipping) {
        this.tumbleAnimTimer += dt * (this.isKnocked ? 12 : 9.5);
        this._setPose(Math.floor(this.tumbleAnimTimer) % 2 === 0 ? 'tumble1' : 'tumble2');
      } else {
        this._setPose('jump');
      }
    } else if (this.isWalkingNow) {
      this._setPose(Math.floor(this.walkAnimTimer) % 2 === 0 ? 'walk1' : 'walk2');
    } else {
      this._setPose('idle');
    }

    // Smooth slope alignment on angled ground
    if (this.grounded) {
      const targetSlope = this._computeGroundSlopeAngle(terrain);
      this.groundAngle += (targetSlope - this.groundAngle) * Math.min(1, dt * 14);
    }

    this.sprite.setFlipX(this.facing < 0);

    let yVisualOffset = 0;
    let rot = 0;
    if (!this.grounded) {
      if (this.isKnocked) {
        rot = this.sprite.rotation + dt * 9.0 * Math.sign(this.vx || this.facing);
      } else if (this.isBackflipping) {
        this.backflipAngle += dt * 11.5 * -this.facing;
        rot = this.backflipAngle;
      } else {
        rot = Phaser.Math.Clamp(this.vy * 0.00085 * this.facing, -0.28, 0.28);
      }
    } else if (this.isWalkingNow) {
      yVisualOffset = -Math.abs(Math.sin(this.walkAnimTimer * Math.PI * 0.5)) * 4.5;
      rot = this.groundAngle + Math.sin(this.walkAnimTimer * Math.PI) * 0.075;
    } else {
      const breath = Math.sin(time * 0.0042 + this.x * 0.02);
      yVisualOffset = breath * 1.1;
      rot = this.groundAngle + breath * 0.015;
    }

    const currentOffset = (this.footOriginY - this.pivotOriginY) * 128 * this.sprite.scaleY;
    const slopeSink = this.grounded ? Math.abs(Math.sin(this.groundAngle)) * 4.5 : 0;
    const centerY = this.grounded
      ? this.y - currentOffset + slopeSink + yVisualOffset
      : this.y - this.visualCenterOffset + yVisualOffset;

    this.sprite.setPosition(this.x, centerY);
    this.sprite.setRotation(rot);
    this.isWalkingNow = false;

    this._updateHeldWeapon(time, yVisualOffset);

    const headOffset = this.species === 'giraffe' ? 84 : 72;
    this.tagContainer.setPosition(this.x, this.y - headOffset);

    if (this.isActive) {
      this.pointer.setVisible(true);
      this.pointer.setPosition(
        this.x,
        this.y - headOffset - 34 + Math.sin(time * 0.007) * 5
      );
      this._drawAimVisuals();
    } else {
      this.pointer.setVisible(false);
      this.aimGfx.clear();
    }
  }

  _computeGroundSlopeAngle(terrain) {
    const span = 11;
    const yL = terrain.findGroundNear(this.x - span, this.y, 18, 18);
    const yR = terrain.findGroundNear(this.x + span, this.y, 18, 18);
    let angle = 0;
    if (yL !== null && yR !== null) {
      angle = Math.atan2(yR - yL, span * 2);
    } else {
      const n = terrain.getSurfaceNormal(this.x, this.y + 1);
      angle = Math.atan2(n.x, -n.y);
    }
    return Phaser.Math.Clamp(angle, -0.6, 0.6);
  }

  _updateHeldWeapon(time, yVisualOffset) {
    if (!this.isActive || !this.alive || !this.weaponVisible || this.isKnocked) {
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
    const shoulderY = this.species === 'giraffe' ? this.y - 25 : this.y - 19;
    const bob = Math.sin(time * 0.006) * 1.2;

    const baseDist = 9 + this.weaponRecoilOffset;
    const wx = this.x + Math.cos(worldAngle) * baseDist + this.facing * 4;
    const wy = shoulderY + yVisualOffset + bob + Math.sin(worldAngle) * baseDist;

    this.weaponSprite.setPosition(wx, wy);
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
    this.sprite.destroy();
    this.weaponSprite.destroy();
    this.tagContainer.destroy();
    this.pointer.destroy();
    this.aimGfx.destroy();
    if (this.craneSprite) this.craneSprite.destroy();
  }
}
