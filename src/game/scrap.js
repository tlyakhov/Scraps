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
    this.isBackflipping = false;
    this.backflipAngle = 0;
    this.launchGraceTimer = 0;
    this.fallStartY = opts.y;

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
  // ART-ASSET-BASED COLLISION HULL HELPERS
  // ===========================================================================

  /**
   * Returns horizontal [minOffX, maxOffX] of a silhouette slice mirrored by facing.
   */
  _sliceExtents(sl, facing) {
    if (facing < 0) {
      return { left: -sl.right, right: -sl.left };
    }
    return { left: sl.left, right: sl.right };
  }

  /**
   * Checks whether any point of the Scrap's art-asset silhouette (above minFootClearance)
   * overlaps solid terrain at candidate position (cx, cy).
   */
  _bodyOverlapsTerrain(cx, cy, terrain, facing, minFootClearance = 5) {
    const slices = this.hull.slices;
    for (let i = 0; i < slices.length; i++) {
      const sl = slices[i];
      if (sl.yFromFeet < minFootClearance) continue;
      const py = cy - sl.yFromFeet;
      const { left, right } = this._sliceExtents(sl, facing);
      // Inset by 1.5px so touching edges glide cleanly without snagging
      const lx = cx + Math.min(-2, left + 1.5);
      const rx = cx + Math.max(2, right - 1.5);
      if (terrain.isSolid(lx, py) || terrain.isSolid(cx, py) || terrain.isSolid(rx, py)) {
        return true;
      }
    }
    // Crown clearance check across top of head
    const crownY = cy - this.hull.height + 2;
    const crownW = Math.max(5, this.hull.halfW * 0.55);
    if (
      terrain.isSolid(cx - crownW, crownY) ||
      terrain.isSolid(cx, crownY) ||
      terrain.isSolid(cx + crownW, crownY)
    ) {
      return true;
    }
    return false;
  }

  /**
   * Checks specifically whether the leading side edge of the Scrap's art hull hits a wall.
   */
  _leadingEdgeHitsTerrain(cx, cy, dir, terrain, minFootClearance = 6) {
    const slices = this.hull.slices;
    for (let i = 0; i < slices.length; i++) {
      const sl = slices[i];
      if (sl.yFromFeet < minFootClearance) continue;
      const py = cy - sl.yFromFeet;
      const { left, right } = this._sliceExtents(sl, this.facing);
      const edgeX = dir >= 0 ? cx + Math.max(4, right - 1) : cx + Math.min(-4, left + 1);
      if (terrain.isSolid(edgeX, py)) return true;
    }
    return false;
  }

  /**
   * Checks whether the top crown of the Scrap's art hull hits an overhang/ceiling.
   */
  _ceilingHitsTerrain(cx, cy, terrain) {
    const topY = cy - this.hull.height + 1.5;
    const crownW = Math.max(6, this.hull.halfW * 0.65);
    return (
      terrain.isSolid(cx - crownW, topY) ||
      terrain.isSolid(cx, topY) ||
      terrain.isSolid(cx + crownW, topY)
    );
  }

  /**
   * Probes solid ground across the full foot stance width (left foot, center, right foot)
   * and returns the highest valid ground Y so feet rest ON top of terrain, never sunken inside!
   */
  _findSupportGroundY(cx, refY, terrain, maxStepUp = SCRAP_MAX_STEP, maxDropDown = 14) {
    const sw = Math.min(this.hull.stanceHalfW * 0.82, 13);
    const probes = [cx - sw, cx, cx + sw];
    let bestY = null;
    for (const px of probes) {
      const gy = terrain.findGroundNear(px, refY, maxStepUp, maxDropDown);
      if (gy !== null) {
        if (bestY === null || gy < bestY) bestY = gy;
      }
    }
    return bestY;
  }

  /**
   * Checks if any foot across the Scrap's stance width touches solid ground at (cx, cy).
   */
  _feetTouchSolid(cx, cy, terrain) {
    const sw = Math.min(this.hull.stanceHalfW * 0.78, 12);
    return (
      terrain.isSolid(cx, cy) ||
      terrain.isSolid(cx - sw, cy) ||
      terrain.isSolid(cx + sw, cy)
    );
  }

  /**
   * Resolves any residual overlap between the Scrap's art-asset hull and solid terrain
   * by nudging out along the shortest non-overlapping displacement (upward or horizontal).
   */
  _resolvePenetration(terrain) {
    if (!this._bodyOverlapsTerrain(this.x, this.y, terrain, this.facing, 6)) return;

    // 1. Try minimal horizontal push away from overlapping wall side
    for (let dist = 1; dist <= 16; dist++) {
      if (!this._bodyOverlapsTerrain(this.x - dist, this.y, terrain, this.facing, 6)) {
        this.x = Math.max(14, this.x - dist);
        return;
      }
      if (!this._bodyOverlapsTerrain(this.x + dist, this.y, terrain, this.facing, 6)) {
        this.x = Math.min((this.scene.worldW || WORLD_W) - 14, this.x + dist);
        return;
      }
    }
    // 2. Try pushing upward out of steep ground/ledge
    for (let dy = 1; dy <= 14; dy++) {
      if (!this._bodyOverlapsTerrain(this.x, this.y - dy, terrain, this.facing, 6)) {
        this.y -= dy;
        return;
      }
    }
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

  /**
   * Checks whether this Scrap at candidate (cx, cy) overlaps another alive Scrap's art hull.
   */
  _overlapsOtherScrap(cx, cy, other) {
    if (!other || other === this || !other.alive) return false;
    const minSepX = (this.hull.halfW + other.hull.halfW) * 0.78;
    const dx = Math.abs(cx - other.x);
    if (dx >= minSepX) return false;
    const myTop = cy - this.hull.height * 0.92;
    const myBot = cy;
    const oTop = other.y - other.hull.height * 0.92;
    const oBot = other.y;
    return myBot > oTop + 2 && myTop < oBot - 2;
  }

  /**
   * Returns the first alive Scrap blocking movement to (cx, cy) when moving closer to it.
   */
  _findBlockingScrap(cx, cy) {
    const list = this.scene.scraps || [];
    for (let i = 0; i < list.length; i++) {
      const other = list[i];
      if (!this._overlapsOtherScrap(cx, cy, other)) continue;
      // Allow moving away if already touching; block moving into/through other Scrap!
      const curDist = Math.abs(this.x - other.x);
      const nextDist = Math.abs(cx - other.x);
      if (nextDist <= curDist + 0.01) return other;
    }
    return null;
  }

  // ===========================================================================
  // MOVEMENT, JUMPING, DAMAGE & PHYSICS LOOP
  // ===========================================================================

  walk(dir, dt, terrain) {
    if (!this.alive || !this.grounded || this.isKnocked) return false;
    this.facing = dir >= 0 ? 1 : -1;
    const biome = terrain.getBiomeDefAt ? terrain.getBiomeDefAt(this.x, this.y + 4) : null;
    this.currentBiomeId = biome?.id || 'grass';
    const biomeSpeed = biome?.moveSpeedMult ?? 1.0;
    const friction = biome?.friction ?? 0.92;
    const moveScale = (this.scene.rules?.movementScale || 1.0) * biomeSpeed;
    const W = this.scene.worldW || WORLD_W;
    const walkSpeed = SCRAP_WALK_SPEED * moveScale;
    const stepX = dir * walkSpeed * dt;
    const margin = Math.max(24, Math.ceil(this.hull.halfW + 4));
    const nextX = Math.max(margin, Math.min(W - margin, this.x + stepX));

    // Build skating momentum on slippery surfaces (Snow/Ice & Glass!)
    if (friction < 0.5) {
      const targetSlide = dir * walkSpeed * 1.15;
      this.slideVx += (targetSlide - this.slideVx) * Math.min(1, dt * 6.5);
    } else {
      this.slideVx = 0;
    }

    const groundY = this._findSupportGroundY(nextX, this.y, terrain, SCRAP_MAX_STEP, 14);
    if (groundY !== null) {
      // Active-turn walk: stop cleanly against other Scraps (NEVER push them!)
      if (this._findBlockingScrap(nextX, groundY)) return false;
      // Verify the entire art-asset silhouette clears walls & overhangs at (nextX, groundY)!
      if (!this._bodyOverlapsTerrain(nextX, groundY, terrain, this.facing, 6)) {
        this.x = nextX;
        this.y = groundY;
        this.walkAnimTimer += dt * 7.5 * moveScale;
        this.isWalkingNow = true;
        this.fallStartY = this.y;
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
        return true;
      }
    } else {
      if (this._findBlockingScrap(nextX, this.y)) return false;
      // Stepping off a ledge: verify leading body edge isn't blocked by a cliff face
      if (!this._bodyOverlapsTerrain(nextX, this.y, terrain, this.facing, 6)) {
        this.x = nextX;
        this.grounded = false;
        this.vx = dir * walkSpeed * 0.75;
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
      this.scene.spawnPaperConfetti(this.x, this.centerY, 24, [
        this.team.color,
        '#F7F1E3',
        '#F2B44E',
      ]);
      this.rig.setVisible(false);
      this.weaponSprite.setVisible(false);
      this.tagContainer.setVisible(false);

      const gy = this.scene.terrainPhysics.findTopGroundY(this.x);
      const craneY = gy !== null && gy < wy ? Math.min(this.y, gy) : this.y;
      if (craneY < wy - 4) {
        this.craneSprite = this.scene.add
          .image(this.x, craneY - 2, 'mod_fx_crane_0')
          .setOrigin(0.5, 0.9)
          .setScale(0.36)
          .setDepth(24);
      }
    }
  }

  isSettled() {
    if (!this.alive) return true;
    return this.grounded && Math.abs(this.vx) < 4 && Math.abs(this.vy) < 4 && Math.abs(this.slideVx) < 10;
  }

  update(dt, time, terrain) {
    if (!this.alive) return;

    if (this.launchGraceTimer > 0) this.launchGraceTimer = Math.max(0, this.launchGraceTimer - dt);
    if (this.shootPoseTimer > 0) this.shootPoseTimer = Math.max(0, this.shootPoseTimer - dt);
    if (this.hurtTimer > 0) this.hurtTimer = Math.max(0, this.hurtTimer - dt);
    if (this.surfaceSplashCd > 0) this.surfaceSplashCd = Math.max(0, this.surfaceSplashCd - dt);
    if (this.scrapCollisionCooldown > 0) {
      this.scrapCollisionCooldown = Math.max(0, this.scrapCollisionCooldown - dt);
    }

    const W = this.scene.worldW || WORLD_W;
    const wy = this.scene.waterY || WATER_Y;
    const grav = this.scene.gravity ?? GRAVITY;
    const fallDmgScale = this.scene.rules?.fallDamageScale ?? 1.0;

    if (!this.grounded) {
      this.vy += grav * dt;
      const drag = this.isKnocked ? 0.985 : 0.93;
      this.vx *= Math.pow(drag, dt);

      const speed = Math.hypot(this.vx, this.vy);
      const steps = Math.max(1, Math.ceil((speed * dt) / 3));
      const subDt = dt / steps;

      for (let s = 0; s < steps; s++) {
        const nx = this.x + this.vx * subDt;
        const ny = this.y + this.vy * subDt;

        // Horizontal motion checked against actual art-asset leading silhouette edge!
        if (nx < 6 || nx > W - 6) {
          this.x = nx;
          if (nx < -60 || nx > W + 60) {
            this.die(true);
            return;
          }
        } else {
          const skipHorizWall = this.launchGraceTimer > 0 && this.vy < -40;
          const moveDir = this.vx >= 0 ? 1 : -1;
          if (!skipHorizWall && Math.abs(this.vx) > 0.1 && this._leadingEdgeHitsTerrain(nx, this.y, moveDir, terrain, 6)) {
            this.vx *= -0.45;
          } else if (!this.isKnocked && this._findBlockingScrap(nx, this.y)) {
            // Active-turn jump/backflip hits another Scrap: stop cleanly without pushing them!
            this.vx = 0;
          } else {
            this.x = nx;
          }
        }

        // Active-turn jump landing directly onto another Scrap's head: hop/slide off without pushing them!
        if (!this.isKnocked && this.vy >= 0) {
          const hitBelow = this._findBlockingScrap(this.x, ny);
          if (hitBelow) {
            const slideDir = this.x < hitBelow.x ? -1 : this.x > hitBelow.x ? 1 : -this.facing;
            this.vx = slideDir * 95;
            this.vy = -95;
            break;
          }
        }

        // Ceiling / overhang collision checked across actual head crown width!
        if (this.vy < 0 && this._ceilingHitsTerrain(this.x, ny, terrain)) {
          this.vy = Math.abs(this.vy) * 0.3;
        }

        // Landing check across the full art-asset foot stance width!
        if (this.vy >= 0 && this.launchGraceTimer <= 0 && this._feetTouchSolid(this.x, ny, terrain)) {
          let landY = ny;
          let guard = 0;
          while (landY > 0 && guard < 24 && this._feetTouchSolid(this.x, landY - 1, terrain)) {
            landY -= 1;
            guard++;
          }
          this.y = landY;
          this._resolvePenetration(terrain);

          const fallDist = this.y - this.fallStartY;
          if (this.isKnocked && this.vy > 185) {
            const n = terrain.getSurfaceNormal(this.x, this.y);
            const dot = this.vx * n.x + this.vy * n.y;
            this.vx = (this.vx - 2 * dot * n.x) * 0.48;
            this.vy = (this.vy - 2 * dot * n.y) * 0.48;
            sfx.playBounce(0.65);
            this.scene.spawnSmokePuff(this.x, this.y, 0.32, 0xf5ecdc);
            if (fallDist > 175 && fallDmgScale > 0) {
              const fallDmg = Math.round(Math.min(28, Math.floor((fallDist - 160) * 0.11)) * fallDmgScale);
              if (fallDmg > 0) this.applyDamage(fallDmg, 0, 0);
            }
            this.fallStartY = this.y;
            if (Math.abs(this.vy) < 75) {
              const landBiome = terrain.getBiomeDefAt ? terrain.getBiomeDefAt(this.x, this.y + 4) : null;
              if (landBiome && landBiome.friction < 0.5) {
                this.slideVx = this.vx * (1 - landBiome.friction) * 0.72;
              }
              this.vy = 0;
              this.vx = 0;
              this.grounded = true;
              this.isKnocked = false;
              this.isBackflipping = false;
            }
          } else {
            if (fallDist > 185 && fallDmgScale > 0) {
              const fallDmg = Math.round(Math.min(30, Math.floor((fallDist - 170) * 0.12)) * fallDmgScale);
              if (fallDmg > 0) this.applyDamage(fallDmg, 0, 0);
            }
            const landBiome = terrain.getBiomeDefAt ? terrain.getBiomeDefAt(this.x, this.y + 4) : null;
            if (landBiome && landBiome.friction < 0.5) {
              this.slideVx = this.vx * (1 - landBiome.friction) * 0.65;
            } else {
              this.slideVx = 0;
            }
            this.vx = 0;
            this.vy = 0;
            this.grounded = true;
            this.isKnocked = false;
            this.isBackflipping = false;
            this.scene.tweens.add({
              targets: this.rig,
              squashX: 1.12,
              squashY: 0.88,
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
      // Grounded: ensure full foot stance stays supported & resolve any residual terrain penetration
      const groundBiome = terrain.getBiomeDefAt ? terrain.getBiomeDefAt(this.x, this.y + 4) : null;
      this.currentBiomeId = groundBiome?.id || 'grass';

      // Slippery surface slide physics (Snow/Ice & Prismatic Glass!)
      if (groundBiome && groundBiome.friction < 0.5) {
        if (!this.isWalkingNow) {
          // Gentle downhill slope pull on steep icy/glassy slopes
          if (Math.abs(this.groundAngle) > 0.22) {
            this.slideVx += Math.sin(this.groundAngle) * (1 - groundBiome.friction) * 145 * dt;
          }
          const decel = 1.6 + groundBiome.friction * 9.0;
          this.slideVx *= Math.exp(-decel * dt);
          if (Math.abs(this.slideVx) < 5) this.slideVx = 0;
        }
        if (Math.abs(this.slideVx) > 5 && !this.isWalkingNow) {
          const margin = Math.max(24, Math.ceil(this.hull.halfW + 4));
          const sx = Math.max(margin, Math.min(W - margin, this.x + this.slideVx * dt));
          const gy = this._findSupportGroundY(sx, this.y, terrain, SCRAP_MAX_STEP, 14);
          if (gy !== null && !this._findBlockingScrap(sx, gy) && !this._bodyOverlapsTerrain(sx, gy, terrain, this.facing, 6)) {
            this.x = sx;
            this.y = gy;
            this.fallStartY = this.y;
          } else if (gy === null && !this._findBlockingScrap(sx, this.y) && !this._bodyOverlapsTerrain(sx, this.y, terrain, this.facing, 6)) {
            // Slid right off an icy cliff edge!
            this.x = sx;
            this.grounded = false;
            this.vx = this.slideVx;
            this.vy = 15;
            this.slideVx = 0;
            this.fallStartY = this.y;
          } else {
            this.slideVx *= -0.2;
          }
        }
      } else {
        this.slideVx = 0;
      }

      if (this.grounded) {
        if (!this._feetTouchSolid(this.x, this.y + 1, terrain) && !this._feetTouchSolid(this.x, this.y + 2, terrain)) {
          this.grounded = false;
          this.fallStartY = this.y;
        } else {
          let guard = 0;
          while (this.y > 40 && guard < 18 && this._feetTouchSolid(this.x, this.y - 1, terrain)) {
            this.y -= 1;
            guard++;
          }
          this._resolvePenetration(terrain);
        }
      }
    }

    if (this.y >= wy + 10) {
      this.die(true);
      return;
    }

    // Determine animation mode
    let mode = 'idle';
    if (this.shootPoseTimer > 0) {
      mode = 'shoot';
    } else if (!this.grounded) {
      if (this.isKnocked || this.isBackflipping) {
        mode = 'tumble';
        this.tumbleAnimTimer += dt * (this.isKnocked ? 6.5 : 5.0);
      } else {
        mode = 'jump';
      }
    } else if (this.isWalkingNow) {
      mode = 'walk';
    }

    // Smooth ground slope alignment across the Scrap's real foot stance width!
    if (this.grounded) {
      const targetSlope = this._computeGroundSlopeAngle(terrain);
      this.groundAngle += (targetSlope - this.groundAngle) * Math.min(1, dt * 14);
    }

    let yVisualOffset = 0;
    let rot = 0;
    if (!this.grounded) {
      if (this.isKnocked) {
        this.currentRotation += dt * 9.0 * Math.sign(this.vx || this.facing);
        rot = this.currentRotation;
      } else if (this.isBackflipping) {
        this.backflipAngle += dt * 11.5 * -this.facing;
        rot = this.backflipAngle;
        this.currentRotation = rot;
      } else {
        rot = Phaser.Math.Clamp(this.vy * 0.00085 * this.facing, -0.28, 0.28);
        this.currentRotation = rot;
      }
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

    const weaponAimActive = this.isActive && this.weaponVisible && !this.isKnocked;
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

  _computeGroundSlopeAngle(terrain) {
    const span = Math.max(8, Math.min(14, Math.round(this.hull.stanceHalfW)));
    const yL = terrain.findGroundNear(this.x - span, this.y, 18, 18);
    const yR = terrain.findGroundNear(this.x + span, this.y, 18, 18);
    let angle = 0;
    if (yL !== null && yR !== null) {
      angle = Math.atan2(yR - yL, span * 2);
    } else {
      const n = terrain.getSurfaceNormal(this.x, this.y + 1);
      angle = Math.atan2(n.x, -n.y);
    }
    return Phaser.Math.Clamp(angle, -0.55, 0.55);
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
    this.rig.destroy();
    this.weaponSprite.destroy();
    this.tagContainer.destroy();
    this.pointer.destroy();
    this.aimGfx.destroy();
    if (this.craneSprite) this.craneSprite.destroy();
  }
}
