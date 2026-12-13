'use strict';

import { WORLD_W, WORLD_H, WATER_Y, RENDER_DEPTH, BIRD_STATE } from '../../game/constants.js';
import { modularAssets } from '../modularAssetLoader.js';

const BIRD_SPECIES = ['bird_cream', 'bird_slate', 'bird_ochre'];

const BIRD_STRATUM_CONFIG = Object.freeze({
  far: { depth: RENDER_DEPTH.BIRDS_FAR, scroll: 0.3, scaleMin: 0.64, scaleSpan: 0.2, alpha: 0.28, speedMin: 46, speedSpan: 22 },
  mid: { depth: RENDER_DEPTH.BIRDS_MID, scroll: 0.48, scaleMin: 0.88, scaleSpan: 0.24, alpha: 0.38, speedMin: 60, speedSpan: 28 },
  near: { depth: RENDER_DEPTH.BIRDS_NEAR, scroll: 1.0, scaleMin: 1.08, scaleSpan: 0.28, alpha: 0.5, speedMin: 76, speedSpan: 34 },
});

const VFORM_STRATUM_CONFIG = Object.freeze({
  far: { depth: RENDER_DEPTH.BIRDS_FAR, scroll: 0.3, scale: 0.8, alpha: 0.28, spacingX: 40, spacingY: 24, speedMin: 68 },
  mid: { depth: RENDER_DEPTH.BIRDS_MID, scroll: 0.48, scale: 1.04, alpha: 0.38, spacingX: 52, spacingY: 30, speedMin: 88 },
});

const SKY_BIRD_CONFIG = Object.freeze({
  FAR_BASE_COUNT: 3,
  FAR_MIN_COUNT: 2,
  MID_BASE_COUNT: 3,
  MID_MIN_COUNT: 2,
  NEAR_BASE_COUNT: 5,
  NEAR_MIN_COUNT: 3,
  EXPLOSION_STARTLE_PAD_PX: 270,
  LANDING_TOUCHDOWN_DIST_PX: 7,
  LANDING_TIMEOUT_SEC: 9.0,
  FLOCK_MAX_ACTIVE: 1,
  FLOCK_SEP_FAR_PX: 48,
  FLOCK_SEP_NEAR_PX: 64,
  VFORM_MIN_GEESE: 3,
  VFORM_EXTRA_GEESE: 3,
  VFORM_INITIAL_MIN_SEC: 9.0,
  VFORM_INITIAL_SPAN_SEC: 6.0,
  VFORM_RESPAWN_MIN_SEC: 26.0,
  VFORM_RESPAWN_SPAN_SEC: 18.0,
  FLY_ORIGIN_Y: 0.5,
  PERCH_BREATHE_RATE: 3.2,
  PERCH_BREATHE_SCALE_AMP: 0.038,
  PERCH_LIGHT_DEPTH_OFFSET: 0.1,
});

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

/**
 * Purely decorative, low-detail paper-cutout sky birds echoing PaperMarineLife:
 *  - 3 parallax depth strata:
 *      * `far`  (depth 4.2, scroll 0.30) — strictly BEHIND far paper mountains (depth 5)
 *      * `mid`  (depth 6.2, scroll 0.48) — in front of far mountains, BEHIND mid mountains (depth 8)
 *      * `near` (depth 17.3, scroll 1.0) — background scenery layer (depth 17), behind terrain (20)
 *  - Rich emergent behaviors:
 *      * Landing, perching (looking around/bobbing), and taking off from background trees,
 *        streetlamps, signposts, pillars, fences, & bushes (with startled burst on nearby blasts!)
 *      * Lazy elliptical thermal circling with alternating flap & glide phases
 *      * Dipping behind & emerging from behind the parallax mountain ridges
 *      * Dynamic Boids-style flocking where 2–4 birds rally and fly together across the sky
 *      * Periodic migrating goose-like V-formations gliding across the distant/mid sky!
 */
export class PaperSkyBirds {
  constructor(scene, opts = {}) {
    this.scene = scene;
    this.visible = true;
    this.terrainArt = opts.terrainArt || null;
    this.mountainRidges = opts.mountainRidges || {};
    this.birds = [];
    this.flocks = [];
    this.vFormation = null;
    this.reservedPerchIds = new Set();

    this.nextFlockTimer = 3.5 + Math.random() * 3.5;
    this.nextVFormTimer =
      SKY_BIRD_CONFIG.VFORM_INITIAL_MIN_SEC + Math.random() * SKY_BIRD_CONFIG.VFORM_INITIAL_SPAN_SEC;
    this.lighting = {
      nearTint: 0xffffff,
      midTint: 0xffffff,
      farTint: 0xffffff,
      nightWeight: 0,
      goldenWeight: 0,
    };

    this._spawnInitialBirds();
  }

  _getWorldSize() {
    return {
      W: this.scene.worldW || WORLD_W,
      H: this.scene.worldH || WORLD_H,
      wy: this.scene.waterY || WATER_Y,
    };
  }

  _getSkyBounds(stratum) {
    const { W, wy } = this._getWorldSize();
    switch (stratum) {
      case 'far':
        return { minX: -120, maxX: W * 0.65 + 480, minY: 64, maxY: Math.max(240, wy * 0.62) };
      case 'mid':
        return { minX: -120, maxX: W * 0.8 + 420, minY: 74, maxY: Math.max(280, wy * 0.72) };
      default:
        return { minX: 90, maxX: W - 90, minY: 90, maxY: Math.max(280, wy - 190) };
    }
  }

  _getRidgeY(stratum, x) {
    const ridge = this.mountainRidges?.[stratum];
    if (ridge && typeof ridge.sampleRidgeY === 'function') {
      return ridge.sampleRidgeY(x);
    }
    const { wy } = this._getWorldSize();
    return stratum === 'far' ? wy * 0.56 : wy * 0.66;
  }

  _pickFreePerch(nearX = null) {
    if (!this.terrainArt || typeof this.terrainArt.getBirdPerches !== 'function') return null;
    const all = this.terrainArt.getBirdPerches().filter((p) => !this.reservedPerchIds.has(p.id));
    if (all.length === 0) return null;

    // Prefer perches reasonably near the bird if provided, while keeping nice variety
    if (nearX !== null) {
      const nearby = all.filter((p) => Math.abs(p.x - nearX) < 760);
      if (nearby.length > 0) {
        return nearby[Math.floor(Math.random() * nearby.length)];
      }
    }
    return all[Math.floor(Math.random() * all.length)];
  }

  _releasePerch(b) {
    if (b.perch) {
      this.reservedPerchIds.delete(b.perch.id);
      b.perch = null;
    }
  }

  _makeBird(stratum, species, x, y) {
    const flyFrames = modularAssets.getFrames(`mod_sky_${species}_fly`);
    const perchFrames = modularAssets.getFrames(`mod_sky_${species}_perch`);
    if (!flyFrames.length) return null;

    const cfg = BIRD_STRATUM_CONFIG[stratum] || BIRD_STRATUM_CONFIG.near;
    const perchFrame = perchFrames[0] || flyFrames[1] || flyFrames[0];
    const perchOriginY = modularAssets.getTextureFootOriginY(perchFrame);

    const scale = (cfg.scaleMin + Math.random() * cfg.scaleSpan) / 1.5;
    const sprite = this.scene.add
      .image(x, y, flyFrames[0])
      .setOrigin(0.5, SKY_BIRD_CONFIG.FLY_ORIGIN_Y)
      .setScale(scale)
      .setScrollFactor(cfg.scroll)
      .setDepth(cfg.depth)
      .setAlpha(cfg.alpha);

    const dir = Math.random() < 0.5 ? 1 : -1;
    const speed = cfg.speedMin + Math.random() * cfg.speedSpan;

    return {
      stratum,
      species,
      sprite,
      flyFrames,
      perchFrame,
      perchOriginY,
      baseDepth: cfg.depth,
      isPerchedPose: false,
      x,
      y,
      vx: dir * speed,
      vy: (Math.random() - 0.5) * 14,
      facing: dir,
      baseSpeed: speed,
      scale,
      baseAlpha: cfg.alpha,
      state: 'circle',
      stateTimer: 4 + Math.random() * 6,
      perch: null,
      flockId: null,

      // Thermal circling parameters
      circleCx: x,
      circleCy: y,
      circleRx: 95 + Math.random() * 140,
      circleRy: 26 + Math.random() * 44,
      circleAngle: Math.random() * Math.PI * 2,
      circleOmega: (Math.random() < 0.5 ? 1 : -1) * (0.42 + Math.random() * 0.35),

      // Mountain-weaving parameters (for far & mid birds dipping behind peaks!)
      weaveDir: dir,
      weavePhase: Math.random() * Math.PI * 2,
      weaveFreq: 0.0038 + Math.random() * 0.0024,
      weaveBehind: false,

      // Wingbeat & glide rhythm
      flapPhase: Math.random() * Math.PI * 2,
      flapRate: 6.5 + Math.random() * 2.5,
      glideTimer: Math.random() * 2.5,
      isGliding: false,
      lookTimer: 1.5 + Math.random() * 2.5,
      hopPhase: Math.random() * Math.PI * 2,
    };
  }

  _applyPerchedPose(b, perch) {
    b.isPerchedPose = true;
    b.x = perch.x;
    b.y = perch.y;
    b.vx = 0;
    b.vy = 0;
    b.sprite.setTexture(b.perchFrame);
    b.sprite.setOrigin(0.5, b.perchOriginY);
    b.sprite.setScale(b.scale, b.scale);
    b.sprite.setRotation(0);
    b.sprite.setDepth(
      perch.isLight ? perch.depth + SKY_BIRD_CONFIG.PERCH_LIGHT_DEPTH_OFFSET : b.baseDepth
    );
    b.sprite.setPosition(b.x, b.y);
  }

  _applyFlightPose(b) {
    if (!b.isPerchedPose) return;
    b.isPerchedPose = false;
    const bodyShiftY = (b.perchOriginY - SKY_BIRD_CONFIG.FLY_ORIGIN_Y) * b.sprite.displayHeight;
    b.y -= bodyShiftY;
    b.sprite.setOrigin(0.5, SKY_BIRD_CONFIG.FLY_ORIGIN_Y);
    b.sprite.setScale(b.scale, b.scale);
    b.sprite.setDepth(b.baseDepth);
    b.sprite.setPosition(b.x, b.y);
  }

  _spawnInitialBirds() {
    const { W } = this._getWorldSize();
    const scaleFactor = Math.max(0.75, W / WORLD_W);

    const farCount = Math.max(
      SKY_BIRD_CONFIG.FAR_MIN_COUNT,
      Math.round(SKY_BIRD_CONFIG.FAR_BASE_COUNT * scaleFactor)
    );
    const midCount = Math.max(
      SKY_BIRD_CONFIG.MID_MIN_COUNT,
      Math.round(SKY_BIRD_CONFIG.MID_BASE_COUNT * scaleFactor)
    );
    const nearCount = Math.max(
      SKY_BIRD_CONFIG.NEAR_MIN_COUNT,
      Math.round(SKY_BIRD_CONFIG.NEAR_BASE_COUNT * scaleFactor)
    );

    // 1. Far mountain birds (behind far mountain layer!)
    const farBounds = this._getSkyBounds('far');
    for (let i = 0; i < farCount; i++) {
      const sp = BIRD_SPECIES[i % BIRD_SPECIES.length];
      const x = 60 + Math.random() * (farBounds.maxX - 180);
      const ridgeY = this._getRidgeY('far', x);
      const y = clamp(ridgeY - 60 - Math.random() * 180, farBounds.minY, farBounds.maxY);
      const b = this._makeBird('far', sp, x, y);
      if (!b) continue;
      if (i % 2 === 0) {
        this._enterMountainWeave(b);
      } else {
        this._enterCircle(b);
      }
      this.birds.push(b);
    }

    // 2. Mid mountain birds (between far & mid mountains — weave behind midground ridges!)
    const midBounds = this._getSkyBounds('mid');
    for (let i = 0; i < midCount; i++) {
      const sp = BIRD_SPECIES[(i + 1) % BIRD_SPECIES.length];
      const x = 80 + Math.random() * (midBounds.maxX - 200);
      const ridgeY = this._getRidgeY('mid', x);
      const y = clamp(ridgeY - 70 - Math.random() * 210, midBounds.minY, midBounds.maxY);
      const b = this._makeBird('mid', sp, x, y);
      if (!b) continue;
      if (i % 2 === 0) {
        this._enterMountainWeave(b);
      } else {
        this._enterCircle(b);
      }
      this.birds.push(b);
    }

    // 3. Foreground-sky birds (land/perch/takeoff on background scenery props, circle & flock!)
    const nearBounds = this._getSkyBounds('near');
    for (let i = 0; i < nearCount; i++) {
      const sp = BIRD_SPECIES[(i + 2) % BIRD_SPECIES.length];
      // Start roughly half of the near birds already perched on background trees/lamps/signposts!
      const perch = i < Math.ceil(nearCount * 0.45) ? this._pickFreePerch() : null;
      const x = perch ? perch.x : nearBounds.minX + Math.random() * (nearBounds.maxX - nearBounds.minX);
      const y = perch ? perch.y : nearBounds.minY + Math.random() * 220;
      const b = this._makeBird('near', sp, x, y);
      if (!b) continue;
      if (perch) {
        this.reservedPerchIds.add(perch.id);
        b.perch = perch;
        b.state = BIRD_STATE.PERCHED;
        b.stateTimer = 2.5 + Math.random() * 6.5;
        this._applyPerchedPose(b, perch);
      } else {
        this._enterCircle(b);
      }
      this.birds.push(b);
    }
  }

  _enterCircle(b) {
    this._releasePerch(b);
    const bounds = this._getSkyBounds(b.stratum);
    b.state = 'circle';
    b.stateTimer = 5.5 + Math.random() * 7.5;
    b.circleRx = (b.stratum === 'far' ? 85 : 115) + Math.random() * 140;
    b.circleRy = (b.stratum === 'far' ? 22 : 30) + Math.random() * 44;
    b.circleCx = clamp(b.x + (Math.random() - 0.5) * 140, bounds.minX + b.circleRx, bounds.maxX - b.circleRx);
    const maxSafeY =
      b.stratum === 'near'
        ? bounds.maxY - 60
        : Math.min(bounds.maxY, this._getRidgeY(b.stratum, b.circleCx) - 70);
    b.circleCy = clamp(
      bounds.minY + 45 + Math.random() * Math.max(80, maxSafeY - bounds.minY - 60),
      bounds.minY + 35,
      Math.max(bounds.minY + 60, maxSafeY)
    );
    b.circleAngle = Math.atan2(b.y - b.circleCy, b.x - b.circleCx);
    b.circleOmega = (Math.random() < 0.5 ? 1 : -1) * (0.42 + Math.random() * 0.34);
  }

  _enterMountainWeave(b) {
    this._releasePerch(b);
    b.state = 'mountain_weave';
    b.stateTimer = 9 + Math.random() * 8;
    b.weaveDir = b.vx >= 0 ? 1 : -1;
    b.weavePhase = Math.random() * Math.PI * 2;
    b.weaveFreq = 0.0042 + Math.random() * 0.0022;
    // Periodically dip behind the mountain silhouette (+45..+85px below ridge!) then soar high above (-160px)
    b.weaveBehind = Math.random() < 0.55;
  }

  _enterLanding(b) {
    if (b.stratum !== 'near') {
      this._enterMountainWeave(b);
      return;
    }
    const perch = this._pickFreePerch(b.x);
    if (!perch) {
      this._enterCircle(b);
      return;
    }
    this._releasePerch(b);
    this.reservedPerchIds.add(perch.id);
    b.perch = perch;
    b.state = 'landing';
    b.stateTimer = 9.0; // timeout fallback if perch gets obstructed
    b.isGliding = false;
  }

  _enterTakeoff(b, startled = false, awayFromX = null) {
    this._applyFlightPose(b);
    this._releasePerch(b);
    b.state = 'takeoff';
    b.stateTimer = startled ? 0.95 + Math.random() * 0.45 : 0.7 + Math.random() * 0.45;
    let dir = b.facing;
    if (awayFromX !== null) {
      dir = b.x >= awayFromX ? 1 : -1;
    } else if (Math.random() < 0.4) {
      dir = -dir;
    }
    b.facing = dir;
    const burst = startled ? 1.45 : 1.05;
    b.vx = dir * b.baseSpeed * burst;
    b.vy = -(75 + Math.random() * 55) * burst;
    b.isGliding = false;
    b.flockId = null;
  }

  _tryFormSmallFlock() {
    // Pick a stratum (prefer near or mid so flocks are clearly visible and charming!)
    const candidateStrata = ['near', 'mid', 'far'];
    const stratum = candidateStrata[Math.floor(Math.random() * candidateStrata.length)];
    const free = this.birds.filter(
      (b) =>
        b.stratum === stratum &&
        b.flockId === null &&
        (b.state === 'circle' || b.state === 'mountain_weave' || b.state === 'perched')
    );
    if (free.length < 2) return;

    const targetSize = Math.min(free.length, 2 + Math.floor(Math.random() * 3)); // 2 to 4 birds!
    // Pick an anchor bird and grab the closest neighbors so they rally together organically
    const seed = free[Math.floor(Math.random() * free.length)];
    free.sort((a, b) => Math.hypot(a.x - seed.x, a.y - seed.y) - Math.hypot(b.x - seed.x, b.y - seed.y));
    const members = free.slice(0, targetSize);

    const bounds = this._getSkyBounds(stratum);
    const flockId = `flock_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`;
    const dir = Math.random() < 0.5 ? 1 : -1;
    const startX = clamp(seed.x, bounds.minX + 120, bounds.maxX - 120);
    const startY = clamp(
      seed.y - 60,
      bounds.minY + 45,
      Math.max(bounds.minY + 80, bounds.maxY - 90)
    );

    const flock = {
      id: flockId,
      stratum,
      members,
      waypointX: startX,
      waypointY: startY,
      dir,
      speed: (stratum === 'far' ? 58 : stratum === 'mid' ? 76 : 96) + Math.random() * 20,
      wavePhase: Math.random() * Math.PI * 2,
      life: 11 + Math.random() * 8,
    };

    for (const m of members) {
      if (m.state === 'perched') {
        this._enterTakeoff(m, false);
      } else {
        this._releasePerch(m);
      }
      m.flockId = flockId;
      m.state = 'flock';
      m.stateTimer = flock.life;
      m.isGliding = false;
    }

    this.flocks.push(flock);
  }

  _spawnVFormation() {
    if (this.vFormation) return;
    const frames = modularAssets.getFrames('mod_sky_goose_fly');
    if (!frames.length) return;

    const stratum = Math.random() < 0.55 ? 'mid' : 'far';
    const vCfg = VFORM_STRATUM_CONFIG[stratum];
    const bounds = this._getSkyBounds(stratum);
    const dir = Math.random() < 0.5 ? 1 : -1;
    const count = SKY_BIRD_CONFIG.VFORM_MIN_GEESE + Math.floor(Math.random() * SKY_BIRD_CONFIG.VFORM_EXTRA_GEESE);
    const depth = vCfg.depth;
    const scroll = vCfg.scroll;
    const baseScale = vCfg.scale / 1.5;
    const alpha = vCfg.alpha;
    const speed = vCfg.speedMin + Math.random() * 18;

    const startX = dir === 1 ? bounds.minX - 130 : bounds.maxX + 130;
    const ridgeSample = this._getRidgeY(stratum, (bounds.minX + bounds.maxX) * 0.5);
    // Occasionally dip gently low enough that the V glides right past/behind a tall mountain peak!
    const baseY = clamp(
      ridgeSample - 95 - Math.random() * 145,
      bounds.minY + 40,
      Math.max(bounds.minY + 75, ridgeSample - 45)
    );

    const spacingX = vCfg.spacingX;
    const spacingY = vCfg.spacingY;
    const geese = [];

    for (let i = 0; i < count; i++) {
      const rank = Math.ceil(i / 2); // 0 = leader, 1,1, 2,2, 3,3
      const side = i === 0 ? 0 : i % 2 === 1 ? -1 : 1; // upper wing vs lower wing of the V
      // Natural slight asymmetry (one arm slightly longer/swept like real migrating geese)
      const offX = -dir * rank * spacingX - (side > 0 ? dir * 4 : 0);
      const offY = side * rank * spacingY;
      const sc = baseScale * (i === 0 ? 1.05 : 0.94 + Math.random() * 0.1);

      const sp = this.scene.add
        .image(startX + offX, baseY + offY, frames[0])
        .setOrigin(0.5, 0.55)
        .setScale(sc)
        .setFlipX(dir < 0)
        .setScrollFactor(scroll)
        .setDepth(depth)
        .setAlpha(alpha);

      geese.push({
        sprite: sp,
        offX,
        offY,
        wobblePhase: Math.random() * Math.PI * 2,
        flapPhase: i * 0.85 + Math.random() * 0.4,
        flapRate: 5.4 + Math.random() * 0.5,
      });
    }

    this.vFormation = {
      stratum,
      frames,
      geese,
      x: startX,
      y: baseY,
      baseY,
      dir,
      speed,
      age: 0,
      arcAmp: 34 + Math.random() * 38,
      arcFreq: 0.45 + Math.random() * 0.25,
      exitX: dir === 1 ? bounds.maxX + 240 : bounds.minX - 240,
    };
    this._applyLightingToVFormation();
  }

  /**
   * Called by BattleScene when an explosion detonates — startles any perched or landing
   * foreground-sky birds nearby so they burst dramatically into the air!
   */
  notifyExplosion(x, y, blastRadius = 50) {
    const startleR = blastRadius + SKY_BIRD_CONFIG.EXPLOSION_STARTLE_PAD_PX;
    for (const b of this.birds) {
      if (b.stratum !== 'near') continue;
      if (b.state !== BIRD_STATE.PERCHED && b.state !== BIRD_STATE.LANDING) continue;
      if (Math.hypot(b.x - x, b.y - y) <= startleR) {
        this._enterTakeoff(b, true, x);
      }
    }
  }

  setLightingState({ nearTint = 0xffffff, midTint = 0xffffff, farTint = 0xffffff, nightWeight = 0, goldenWeight = 0 }) {
    const prev = this.lighting;
    const tintChanged =
      !prev ||
      prev.nearTint !== nearTint ||
      prev.midTint !== midTint ||
      prev.farTint !== farTint;
    this.lighting = { nearTint, midTint, farTint, nightWeight, goldenWeight };
    if (!tintChanged) return;
    for (let i = 0; i < this.birds.length; i++) {
      const b = this.birds[i];
      const tint = b.stratum === 'far' ? farTint : b.stratum === 'mid' ? midTint : nearTint;
      b.sprite.setTint(tint);
    }
    this._applyLightingToVFormation();
  }

  _applyLightingToVFormation() {
    if (!this.vFormation) return;
    const tint = this.vFormation.stratum === 'far' ? this.lighting.farTint : this.lighting.midTint;
    for (const g of this.vFormation.geese) {
      g.sprite.setTint(tint);
    }
  }

  _updateFlocks(dt) {
    for (let i = this.flocks.length - 1; i >= 0; i--) {
      const fl = this.flocks[i];
      fl.life -= dt;
      fl.wavePhase += dt * 0.9;
      const bounds = this._getSkyBounds(fl.stratum);

      fl.waypointX += fl.dir * fl.speed * dt;
      if (fl.waypointX > bounds.maxX - 90) {
        fl.dir = -1;
        fl.waypointX = bounds.maxX - 90;
      } else if (fl.waypointX < bounds.minX + 90) {
        fl.dir = 1;
        fl.waypointX = bounds.minX + 90;
      }

      const targetBaseY =
        fl.stratum === 'near'
          ? bounds.minY + 115 + Math.sin(fl.wavePhase * 0.7) * 65
          : this._getRidgeY(fl.stratum, fl.waypointX) - 70 + Math.sin(fl.wavePhase * 0.85) * 95;
      fl.waypointY += (clamp(targetBaseY, bounds.minY + 35, bounds.maxY - 20) - fl.waypointY) * Math.min(1, dt * 1.4);

      fl.members = fl.members.filter((m) => m.flockId === fl.id && m.state === 'flock');
      if (fl.life <= 0 || fl.members.length < 2) {
        for (const m of fl.members) {
          m.flockId = null;
          if (m.stratum === 'near' && Math.random() < 0.55) {
            this._enterLanding(m);
          } else if (m.stratum !== 'near' && Math.random() < 0.55) {
            this._enterMountainWeave(m);
          } else {
            this._enterCircle(m);
          }
        }
        this.flocks.splice(i, 1);
      }
    }
  }

  _updateVFormation(dt) {
    if (!this.vFormation) {
      this.nextVFormTimer -= dt;
      if (this.nextVFormTimer <= 0) {
        this._spawnVFormation();
      }
      return;
    }

    const vf = this.vFormation;
    vf.age += dt;
    vf.x += vf.dir * vf.speed * dt;
    const targetY = vf.baseY + Math.sin(vf.age * vf.arcFreq) * vf.arcAmp;
    const vy = (targetY - vf.y) / Math.max(0.016, dt);
    vf.y = targetY;

    const pitch = clamp(Math.atan2(vy, vf.speed) * 0.55, -0.22, 0.22);
    for (const g of vf.geese) {
      g.wobblePhase += dt * 2.1;
      g.flapPhase += dt * g.flapRate;
      const wx = Math.sin(g.wobblePhase) * 3.5;
      const wy = Math.cos(g.wobblePhase * 1.2) * 3.0;
      g.sprite.setPosition(vf.x + g.offX + wx, vf.y + g.offY + wy);
      g.sprite.setRotation(vf.dir === 1 ? pitch : -pitch);

      const frameIdx = Math.floor(g.flapPhase) % vf.frames.length;
      g.sprite.setTexture(vf.frames[frameIdx]);
    }

    const done = vf.dir === 1 ? vf.x > vf.exitX : vf.x < vf.exitX;
    if (done) {
      for (const g of vf.geese) g.sprite.destroy();
      this.vFormation = null;
      this.nextVFormTimer =
        SKY_BIRD_CONFIG.VFORM_RESPAWN_MIN_SEC + Math.random() * SKY_BIRD_CONFIG.VFORM_RESPAWN_SPAN_SEC;
    }
  }

  _updateBird(b, dt) {
    const bounds = this._getSkyBounds(b.stratum);
    b.stateTimer -= dt;

    switch (b.state) {
      case BIRD_STATE.PERCHED: {
        if (!b.perch || b.perch.ref?.destroyed) {
          this._enterTakeoff(b, true);
          return;
        }
        b.hopPhase += dt * SKY_BIRD_CONFIG.PERCH_BREATHE_RATE;
        b.lookTimer -= dt;
        if (b.lookTimer <= 0) {
          b.lookTimer = 1.2 + Math.random() * 2.6;
          b.facing = -b.facing;
        }
        // Keep toes planted directly on the perch point; animate subtle breathing via scaleY
        const breatheScaleY =
          b.scale * (1 + Math.sin(b.hopPhase) * SKY_BIRD_CONFIG.PERCH_BREATHE_SCALE_AMP);
        b.x = b.perch.x;
        b.y = b.perch.y;
        b.sprite.setTexture(b.perchFrame);
        b.sprite.setFlipX(b.facing < 0);
        b.sprite.setScale(b.scale, breatheScaleY);
        b.sprite.setRotation(0);
        b.sprite.setPosition(b.x, b.y);

        if (b.stateTimer <= 0) {
          if (this.lighting.nightWeight > 0.65 && Math.random() < 0.45) {
            b.stateTimer = 3.5 + Math.random() * 4.0;
          } else {
            this._enterTakeoff(b, false);
          }
        }
        return;
      }

      case BIRD_STATE.TAKEOFF:
        b.vy += 45 * dt;
        b.x += b.vx * dt;
        b.y += b.vy * dt;
        b.flapPhase += dt * (b.flapRate * 1.55);
        if (b.stateTimer <= 0) {
          if (Math.random() < 0.42) this._enterLanding(b);
          else this._enterCircle(b);
        }
        break;

      case BIRD_STATE.LANDING: {
        if (!b.perch || b.perch.ref?.destroyed || b.stateTimer <= 0) {
          this._enterCircle(b);
          break;
        }
        const targetY =
          b.perch.y - (b.perchOriginY - SKY_BIRD_CONFIG.FLY_ORIGIN_Y) * b.sprite.displayHeight;
        const dx = b.perch.x - b.x;
        const dy = targetY - b.y;
        const dist = Math.hypot(dx, dy);
        if (dist < SKY_BIRD_CONFIG.LANDING_TOUCHDOWN_DIST_PX) {
          b.state = BIRD_STATE.PERCHED;
          b.stateTimer = 3.5 + Math.random() * 6.5;
          this._applyPerchedPose(b, b.perch);
          return;
        }
        const approachOffset = dist > 55 ? -26 : -dist * 0.25;
        const desiredSpeed = clamp(dist * 1.35, 34, b.baseSpeed * 1.25);
        const adx = dx;
        const ady = dy + approachOffset;
        const alen = Math.hypot(adx, ady) || 1;
        const tvx = (adx / alen) * desiredSpeed;
        const tvy = (ady / alen) * desiredSpeed;
        b.vx += (tvx - b.vx) * Math.min(1, dt * 4.2);
        b.vy += (tvy - b.vy) * Math.min(1, dt * 4.2);
        b.x += b.vx * dt;
        b.y += b.vy * dt;
        b.flapPhase += dt * (dist < 65 ? b.flapRate * 1.5 : b.flapRate * 1.05);
        b.isGliding = false;
        break;
      }

      case BIRD_STATE.CIRCLE: {
        b.circleAngle += b.circleOmega * dt;
        const tx = b.circleCx + Math.cos(b.circleAngle) * b.circleRx;
        const ty = b.circleCy + Math.sin(b.circleAngle) * b.circleRy;
        const dx = tx - b.x;
        const dy = ty - b.y;
        const dist = Math.hypot(dx, dy) || 1;
        const spd = Math.min(b.baseSpeed * 1.1, Math.max(b.baseSpeed * 0.65, dist * 1.8));
        b.vx += ((dx / dist) * spd - b.vx) * Math.min(1, dt * 3.0);
        b.vy += ((dy / dist) * spd - b.vy) * Math.min(1, dt * 3.0);
        b.x += b.vx * dt;
        b.y += b.vy * dt;

        b.glideTimer -= dt;
        if (b.glideTimer <= 0) {
          b.isGliding = !b.isGliding;
          b.glideTimer = b.isGliding ? 1.1 + Math.random() * 1.6 : 1.4 + Math.random() * 1.8;
        }
        if (!b.isGliding) b.flapPhase += dt * b.flapRate;

        if (b.stateTimer <= 0) {
          if (b.stratum === 'near') {
            if (Math.random() < (this.lighting.nightWeight > 0.5 ? 0.72 : 0.48)) {
              this._enterLanding(b);
            } else {
              this._enterCircle(b);
            }
          } else if (Math.random() < 0.6) {
            this._enterMountainWeave(b);
          } else {
            this._enterCircle(b);
          }
        }
        break;
      }

      case BIRD_STATE.MOUNTAIN_WEAVE: {
        const targetVx = b.weaveDir * b.baseSpeed;
        const ridgeY = this._getRidgeY(b.stratum, b.x);
        const wave = Math.sin(b.x * b.weaveFreq + b.weavePhase);
        const targetY = clamp(
          ridgeY - 30 + wave * 125,
          bounds.minY + 25,
          Math.min(this._getWorldSize().wy - 40, ridgeY + 95)
        );
        const targetVy = clamp((targetY - b.y) * 1.35, -75, 75);
        b.vx += (targetVx - b.vx) * Math.min(1, dt * 2.5);
        b.vy += (targetVy - b.vy) * Math.min(1, dt * 2.4);
        b.x += b.vx * dt;
        b.y += b.vy * dt;

        if (b.x > bounds.maxX) b.weaveDir = -1;
        if (b.x < bounds.minX) b.weaveDir = 1;

        b.isGliding = b.vy > 14;
        if (!b.isGliding) b.flapPhase += dt * b.flapRate;

        if (b.stateTimer <= 0) {
          if (Math.random() < 0.45) this._enterCircle(b);
          else this._enterMountainWeave(b);
        }
        break;
      }

      case BIRD_STATE.FLOCK: {
        const fl = this.flocks.find((f) => f.id === b.flockId);
        if (!fl) {
          b.flockId = null;
          this._enterCircle(b);
          break;
        }
        let cohX = 0;
        let cohY = 0;
        let aliX = 0;
        let aliY = 0;
        let sepX = 0;
        let sepY = 0;
        let peers = 0;
        const sepDist =
          b.stratum === 'far' ? SKY_BIRD_CONFIG.FLOCK_SEP_FAR_PX : SKY_BIRD_CONFIG.FLOCK_SEP_NEAR_PX;

        for (const other of fl.members) {
          if (other === b) continue;
          peers++;
          cohX += other.x;
          cohY += other.y;
          aliX += other.vx;
          aliY += other.vy;
          const dx = b.x - other.x;
          const dy = b.y - other.y;
          const d = Math.hypot(dx, dy) || 0.1;
          if (d < sepDist) {
            const push = (sepDist - d) / sepDist;
            sepX += (dx / d) * push * 130;
            sepY += (dy / d) * push * 130;
          }
        }

        let steerX = (fl.waypointX - b.x) * 0.95;
        let steerY = (fl.waypointY - b.y) * 1.15;
        if (peers > 0) {
          steerX += (cohX / peers - b.x) * 0.7 + (aliX / peers - b.vx) * 0.55 + sepX;
          steerY += (cohY / peers - b.y) * 0.7 + (aliY / peers - b.vy) * 0.55 + sepY;
        }

        b.vx += steerX * dt * 2.2;
        b.vy += steerY * dt * 2.2;
        const spd = Math.hypot(b.vx, b.vy) || 1;
        const minSpd = fl.speed * 0.75;
        const maxSpd = fl.speed * 1.25;
        if (spd > maxSpd) {
          b.vx = (b.vx / spd) * maxSpd;
          b.vy = (b.vy / spd) * maxSpd;
        } else if (spd < minSpd) {
          b.vx = (b.vx / spd) * minSpd;
          b.vy = (b.vy / spd) * minSpd;
        }

        b.x += b.vx * dt;
        b.y += b.vy * dt;
        b.isGliding = b.vy > 18 && Math.sin(b.flapPhase * 0.35) > 0.4;
        if (!b.isGliding) b.flapPhase += dt * (b.flapRate * 1.08);
        break;
      }

      default:
        this._enterCircle(b);
        break;
    }

    // Update flying visuals (orientation, pitch & wingbeat frame)
    if (Math.abs(b.vx) > 6) {
      b.facing = b.vx >= 0 ? 1 : -1;
    }
    const pitch = clamp(Math.atan2(b.vy, Math.max(24, Math.abs(b.vx))) * 0.65, -0.42, 0.42);
    b.sprite.setFlipX(b.facing < 0);
    b.sprite.setRotation(b.facing === 1 ? pitch : -pitch);
    b.sprite.setPosition(b.x, b.y);

    if (b.isGliding) {
      b.sprite.setTexture(b.flyFrames[1] || b.flyFrames[0]);
    } else {
      const idx = Math.floor(b.flapPhase) % b.flyFrames.length;
      b.sprite.setTexture(b.flyFrames[idx]);
    }
  }

  setVisible(visible) {
    const next = !!visible;
    if (this.visible === next) return;
    this.visible = next;
    for (const b of this.birds) {
      b.sprite?.setVisible(next);
    }
    if (this.vFormation) {
      for (const g of this.vFormation.geese) {
        g.sprite?.setVisible(next);
      }
    }
  }

  update(dt) {
    if (!this.visible) return;
    if (!this.birds.length && !this.vFormation) return;

    this.nextFlockTimer -= dt;
    if (this.nextFlockTimer <= 0) {
      this.nextFlockTimer = 9 + Math.random() * 8;
      if (this.flocks.length < 2) {
        this._tryFormSmallFlock();
      }
    }

    this._updateFlocks(dt);
    this._updateVFormation(dt);

    for (const b of this.birds) {
      this._updateBird(b, dt);
    }
  }

  destroy() {
    for (const b of this.birds) {
      if (b.sprite) b.sprite.destroy();
    }
    this.birds = [];
    this.flocks = [];
    this.reservedPerchIds.clear();
    if (this.vFormation) {
      for (const g of this.vFormation.geese) {
        if (g.sprite) g.sprite.destroy();
      }
      this.vFormation = null;
    }
  }
}
