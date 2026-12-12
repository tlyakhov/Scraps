'use strict';

/**
 * Maximum-Speed Headless AI-vs-AI Battle Simulator (Zero Rendering / Zero DOM / Zero Phaser).
 *
 * Runs complete Scraps matches through the real production gameplay engines:
 *   - TerrainPhysics (procedural maps, biomes, craters, wooden barriers, spawns)
 *   - PhysicsWorld + CharacterController + createScrapRagdoll
 *   - WeaponSystem (all projectiles, clusters, napalm, darts, spreads, melee, mines, airstrikes, walkers)
 *   - AIController (Easy / Medium / Hard target selection, movement, weapon choice, ballistic solving)
 *   - Full BattleScene turn state machine (TURN_INTRO -> PLAYING -> FIRING -> RETREAT -> SETTLING -> GAME_OVER)
 *
 * Usable both synchronously in headless CLI / integration tests (`runHeadlessMatch`, `runHeadlessBatch`)
 * and incrementally in chunked slices inside the browser Debug/Testing UI (`HeadlessBattleSimulator.stepBatch`).
 */

import {
  WORLD_W,
  WORLD_H,
  WATER_Y,
  GRAVITY,
  SCRAP_WALK_SPEED,
  SCRAP_MAX_STEP,
  SCRAP_JUMP_VX,
  SCRAP_JUMP_VY,
  SCRAP_BACKFLIP_VX,
  SCRAP_BACKFLIP_VY,
  SCRAP_HULL_CONFIG,
  BATTLE_PHASE,
  TURN_CONFIG,
  COMBAT_CONFIG,
  RAGDOLL_CONFIG,
  DAMAGE_CAUSE,
  TEAM_SLOT_IDS,
  TEAMS,
  ALL_SPECIES_IDS,
  SPECIES_CONFIG,
  getWeaponsForSpecies,
} from './constants.js';
import {
  DEFAULT_MATCH_RULES,
  normalizeMatchRules,
  getTeamRule,
  resolveWorldMetrics,
} from './matchConfig.js';
import { TerrainPhysics } from './terrainPhysics.js';
import { PhysicsWorld, createScrapRagdoll, FIXED_TIMESTEP_DT } from '../physics/index.js';
import { WeaponSystem } from './projectiles.js';
import { AIController } from './ai.js';

export const HEADLESS_SIM_CONFIG = Object.freeze({
  FIXED_DT: FIXED_TIMESTEP_DT,
  DEFAULT_MAX_TURNS: 80,
  DEFAULT_MAX_SIM_SEC: 1800,
  PHASE_STALL_TIMEOUT_SEC: 45,
  FAST_INTRO_SEC: 0.05,
  KNOCK_LAUNCH_GRACE_SEC: 0.14,
});

const DEFAULT_TEAM_SPECIES = Object.freeze({
  teamA: ['capybara', 'giraffe', 'dog', 'cat'],
  teamB: ['fox', 'bear', 'zebra', 'armadillo'],
  teamC: ['kangaroo', 'sloth', 'fox', 'bear'],
  teamD: ['capybara', 'sloth', 'armadillo', 'dog'],
});

const PRESET_LAYOUTS = new Set(['flat_cliff', 'steep_overhang', 'twin_towers', 'arch_canyon']);

function nowMs() {
  if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
    return performance.now();
  }
  return Date.now();
}

function makeNoopDisplayObj(x = 0, y = 0) {
  const obj = {
    x,
    y,
    alpha: 1,
    scaleX: 1,
    scaleY: 1,
    rotation: 0,
    visible: true,
    destroyed: false,
    setPosition(nx, ny) {
      this.x = nx;
      this.y = ny;
      return this;
    },
    setDepth() {
      return this;
    },
    setOrigin() {
      return this;
    },
    setScale(sx, sy = sx) {
      this.scaleX = sx;
      this.scaleY = sy;
      return this;
    },
    setDisplaySize() {
      return this;
    },
    setRotation(r) {
      this.rotation = r;
      return this;
    },
    setFlipX() {
      return this;
    },
    setAlpha(a) {
      this.alpha = a;
      return this;
    },
    setVisible(v) {
      this.visible = !!v;
      return this;
    },
    setTint() {
      return this;
    },
    clearTint() {
      return this;
    },
    setScrollFactor() {
      return this;
    },
    setText() {
      return this;
    },
    setColor() {
      return this;
    },
    setStyle() {
      return this;
    },
    clear() {
      return this;
    },
    lineStyle() {
      return this;
    },
    fillStyle() {
      return this;
    },
    beginPath() {
      return this;
    },
    moveTo() {
      return this;
    },
    lineTo() {
      return this;
    },
    strokePath() {
      return this;
    },
    fillCircle() {
      return this;
    },
    strokeCircle() {
      return this;
    },
    fillRect() {
      return this;
    },
    strokeRect() {
      return this;
    },
    arc() {
      return this;
    },
    closePath() {
      return this;
    },
    fillPath() {
      return this;
    },
    lineBetween() {
      return this;
    },
    fillTriangle() {
      return this;
    },
    strokeTriangle() {
      return this;
    },
    fillEllipse() {
      return this;
    },
    strokeEllipse() {
      return this;
    },
    fillPoints() {
      return this;
    },
    strokePoints() {
      return this;
    },
    destroy() {
      this.destroyed = true;
    },
  };
  return obj;
}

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
    this.isAI = config.isAI !== false;
    this.species = SPECIES_CONFIG[config.species] ? config.species : 'capybara';
    this.speciesConfig = SPECIES_CONFIG[this.species];
    this.name = config.name || this.speciesConfig.defaultName;

    this.maxHp = config.maxHp ?? 100;
    this.hp = config.hp ?? this.maxHp;
    this.alive = true;
    this.drowned = false;

    this.x = config.x;
    this.y = config.y;
    this.vx = 0;
    this.vy = 0;
    this.slideVx = 0;
    this.facing = config.facing ?? 1;
    this.aimAngle = -0.35;
    this.groundAngle = 0;
    this.currentRotation = 0;
    this.grounded = true;
    this.isKnocked = false;
    this.isSliding = false;
    this.isTumbling = false;
    this.isBackflipping = false;
    this.isGrappling = false;
    this.isWalkingNow = false;
    this.isActive = false;
    this.isCharging = false;
    this.chargeRatio = 0;
    this.fallStartY = config.y;
    this.launchGraceTimer = 0;
    this.scrapCollisionCooldown = 0;
    this.hurtTimer = 0;
    this.currentBiomeId = 'grass';
    this.lastHitInfo = null;

    this.ragdoll = null;
    this.isRagdoll = false;
    this.ragdollAge = 0;
    this.ragdollSettleTimer = 0;
    this.ragdollRecoveryTimer = 0;
    this.ragdollCanDomino = false;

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
    this._pendingResetToRocket = false;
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
    if (!this.alive || !this.grounded || this.isKnocked || this.isTumbling || this.isRagdoll) {
      return false;
    }
    this.grounded = false;
    this.isSliding = false;
    this.isTumbling = false;
    this.y -= 3;
    this.fallStartY = this.y;
    this.isBackflipping = backflip;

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
      if (this.isRagdoll && this.ragdoll) {
        const spin = (impulseX >= 0 ? 1 : -1) * Math.min(7.5, 2.5 + impMag * 0.012);
        this.ragdoll.applyBlastVelocity(impulseX, impulseY, spin);
        this.ragdollSettleTimer = 0;
        this.ragdollCanDomino = true;
        this.isKnocked = true;
      } else {
        if (this.grounded) this.y -= 5;
        this.grounded = false;
        this.isKnocked = true;
        this.isSliding = false;
        this.isTumbling = false;
        this.isBackflipping = false;
        this.launchGraceTimer = HEADLESS_SIM_CONFIG.KNOCK_LAUNCH_GRACE_SEC;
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
    if (!this.alive) return true;
    return (
      this.grounded &&
      !this.isRagdoll &&
      this.ragdollRecoveryTimer <= 0 &&
      !this.isGrappling &&
      !this.isTumbling &&
      !this.isSliding &&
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
    this.isRagdoll = false;
    this.isKnocked = false;
    this.isTumbling = false;
    this.isSliding = false;
    this.isBackflipping = false;
    this.ragdollCanDomino = false;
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

      const hitAnything = !!(ev.bounced || ev.landed || ev.hitWall || ev.hitCeiling || ev.hitScrap);
      const tumbleCollision = (wasTumblingOrKnocked || this.isTumbling) && hitAnything;
      const fallGroundCollision =
        (ev.landed || ev.bounced) &&
        (ev.fallDist >= RAGDOLL_CONFIG.FALL_DIST_TRIGGER_PX ||
          ev.impactVy >= RAGDOLL_CONFIG.FALL_IMPACT_VY_TRIGGER);
      const fallWallCollision =
        ev.hitWall &&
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

/**
 * Full-match Headless Battle Simulator implementing the BattleScene contract with zero rendering.
 */
export class HeadlessBattleSimulator {
  constructor(options = {}) {
    const rawRules = options.rules || {};
    this.rules = normalizeMatchRules({
      ...DEFAULT_MATCH_RULES,
      ...rawRules,
      teamCount: options.teamCount ?? rawRules.teamCount ?? 2,
    });

    this.seed = Number.isFinite(Number(options.seed))
      ? Math.max(1, Math.round(Number(options.seed)))
      : Math.floor(1 + Math.random() * 999998);
    this.maxTurns = Math.max(4, options.maxTurns ?? HEADLESS_SIM_CONFIG.DEFAULT_MAX_TURNS);
    this.maxSimSec = Math.max(30, options.maxSimSec ?? HEADLESS_SIM_CONFIG.DEFAULT_MAX_SIM_SEC);
    this.fixedDt = options.fixedDt ?? HEADLESS_SIM_CONFIG.FIXED_DT;
    this.recordTurnLog = options.recordTurnLog !== false;
    this.fastIntro = options.fastIntro !== false;

    const metrics = resolveWorldMetrics(this.rules);
    this.worldW = metrics.worldW;
    this.worldH = metrics.worldH;
    this.waterY = metrics.waterY;
    this.targetWaterY = this.waterY;
    this.gravity = metrics.gravity;
    this.maxWind = this.rules.maxWind;
    this.turnDuration = this.rules.turnDuration;
    this.retreatDuration = this.rules.retreatDuration;
    this.fixedWind = Number.isFinite(options.fixedWind) ? options.fixedWind : null;

    this.themeId =
      this.rules.themeId && this.rules.themeId !== 'random' ? this.rules.themeId : 'meadow';

    this.activeSlotIds = TEAM_SLOT_IDS.slice(0, this.rules.teamCount);
    this.slotConfigs = {};
    const teamSkills = options.teamSkills || {};
    const teamNames = options.teamNames || {};
    const teamSpecies = options.teamSpecies || {};

    for (let i = 0; i < this.activeSlotIds.length; i++) {
      const slotId = this.activeSlotIds[i];
      const defaultSkill = i === 0 ? 'medium' : i === 1 ? 'medium' : i === 2 ? 'hard' : 'easy';
      const skill = ['easy', 'medium', 'hard'].includes(teamSkills[slotId])
        ? teamSkills[slotId]
        : defaultSkill;
      this.slotConfigs[slotId] = {
        slotId,
        name: teamNames[slotId] || TEAMS[slotId]?.name || slotId,
        isAI: true,
        aiSkill: skill,
        species: Array.isArray(teamSpecies[slotId]) && teamSpecies[slotId].length > 0
          ? teamSpecies[slotId]
          : DEFAULT_TEAM_SPECIES[slotId] || ALL_SPECIES_IDS.slice(0, 4),
      };
    }

    // Minimal no-op Phaser-like stubs consumed by WeaponSystem
    this._delayedCalls = [];
    this.simTime = 0;
    this.tickCount = 0;
    this.time = {
      now: 0,
      delayedCall: (delayMs, cb) => {
        const entry = {
          fireAt: this.simTime + Math.max(0, (delayMs || 0) / 1000),
          cb,
          cancelled: false,
          remove() {
            this.cancelled = true;
          },
        };
        this._delayedCalls.push(entry);
        return entry;
      },
    };
    this.add = {
      image: (x, y) => makeNoopDisplayObj(x, y),
      text: (x, y) => makeNoopDisplayObj(x, y),
      graphics: () => makeNoopDisplayObj(0, 0),
    };
    this.tweens = {
      add: (cfg) => {
        if (cfg && typeof cfg.onComplete === 'function') {
          this.time.delayedCall(cfg.duration || 0, cfg.onComplete);
        }
        return { stop() {} };
      },
    };
    this.cameras = { main: { shake() {} } };
    this.terrainArt = {
      paintCrater() {},
      paintWoodenBarrier() {},
    };
    this.fx = {
      clearAirstrikeReticle() {},
      playExplosionFx() {},
    };

    // Build TerrainPhysics & PhysicsWorld identically to BattleScene
    const layout = PRESET_LAYOUTS.has(this.rules.terrainArchetype)
      ? this.rules.terrainArchetype
      : 'random';
    this.terrainPhysics = new TerrainPhysics(this.seed, {
      layout,
      archetype: layout === 'random' ? this.rules.terrainArchetype : layout,
      themeId: this.themeId,
      biomeMix: this.rules.biomeMix || 'mixed',
      worldW: this.worldW,
      worldH: this.worldH,
      waterY: this.waterY,
      terrainPct: this.rules.terrainPct,
      waterPct: this.rules.waterPct,
      craters: [],
    });

    this.wind = 0;
    this.physicsWorld = new PhysicsWorld({
      gravity: this.gravity,
      wind: this.wind,
      waterY: this.waterY,
      terrain: this.terrainPhysics,
    });

    this._initialTeamCounts = {};
    this.teamTurnIndex = {};
    this.teamStats = {};
    const teamSpecs = [];
    for (const slotId of this.activeSlotIds) {
      const tr = getTeamRule(this.rules, slotId);
      this._initialTeamCounts[slotId] = tr.count;
      this.teamTurnIndex[slotId] = -1;
      this.teamStats[slotId] = {
        slotId,
        name: this.slotConfigs[slotId].name,
        aiSkill: this.slotConfigs[slotId].aiSkill,
        turnsTaken: 0,
        shotsFired: 0,
        shotsHit: 0,
        enemyDamage: 0,
        selfDamage: 0,
        friendlyDamage: 0,
        fallDamageTaken: 0,
        kills: 0,
        selfKills: 0,
        drownKills: 0,
        waterSuicides: 0,
        turnsTimedOut: 0,
        noActionTurns: 0,
        weaponsUsed: {},
      };
      teamSpecs.push({ slotId, count: tr.count, spread: tr.spread });
    }

    const teamSpawns = this.terrainPhysics.findMultiTeamSpawnPoints(teamSpecs, {
      spawnLayout: this.rules.spawnLayout,
    });

    this.scraps = [];
    for (const slotId of this.activeSlotIds) {
      const tr = getTeamRule(this.rules, slotId);
      const cfg = this.slotConfigs[slotId];
      const pts = teamSpawns[slotId] || [];
      for (let idx = 0; idx < tr.count; idx++) {
        const sp = cfg.species[idx % cfg.species.length];
        const pt = pts[idx] || { x: this.worldW * 0.5, y: this.waterY - 220 };
        this.scraps.push(
          new HeadlessScrap(this, {
            id: `${slotId}_${idx}`,
            teamId: slotId,
            isAI: true,
            species: sp,
            name: `${SPECIES_CONFIG[sp]?.defaultName || sp}${idx > 0 ? idx + 1 : ''}`,
            x: pt.x,
            y: pt.y,
            facing: pt.x < this.worldW * 0.5 ? 1 : -1,
            maxHp: tr.startHp,
            hp: tr.startHp,
            ammoMode: this.rules.ammoMode,
          })
        );
      }
    }

    this.weapons = new WeaponSystem(this);
    this.ai = new AIController(this, this.slotConfigs[this.activeSlotIds[0]]?.aiSkill || 'medium');

    this.turnNumber = 0;
    this.currentTeamId = null;
    this.activeScrap = null;
    this.turnTimer = this.turnDuration;
    this.retreatTimer = 0;
    this.settleTimer = 0;
    this.introTimer = 0;
    this.shotsRemainingThisTurn = 1;
    this._multiShotActive = false;
    this._resumePlayingAfterShot = false;
    this._allowRetreatAfterShot = false;
    this._turnEndedByDamage = false;
    this._activeTurnEntry = null;

    this.phase = BATTLE_PHASE.TURN_INTRO;
    this._phaseElapsedSec = 0;
    this.matchRunning = true;
    this.finished = false;
    this.winnerSlot = null;
    this.outcome = null; // 'win' | 'draw' | 'timeout'

    this.telemetry = {
      explosions: 0,
      ragdollTriggers: 0,
      nanErrors: 0,
      phaseStalls: 0,
      totalDamage: 0,
      totalEnemyDamage: 0,
      totalSelfDamage: 0,
      totalFriendlyDamage: 0,
      totalShots: 0,
      totalKills: 0,
      drownings: 0,
      suddenDeathDrowns: 0,
      waterSuicides: 0,
      turnsTimedOut: 0,
      noActionTurns: 0,
      weaponsUsed: {},
      utilitiesUsed: {},
      weaponDamage: {},
      turnLog: [],
    };

    this._wallStartMs = nowMs();
    this._wallEndMs = null;

    this._beginNextTurn();
  }

  // ---- No-op Presentation Hooks Required by WeaponSystem / AIController ----
  emitHudState() {}
  spawnSmokePuff() {}
  spawnWaterSplash() {}
  spawnPaperConfetti() {}
  spawnDamageNumber() {}

  _setPhase(nextPhase) {
    this.phase = nextPhase;
    this._phaseElapsedSec = 0;
  }

  _flushDelayedCalls() {
    if (this._delayedCalls.length === 0) return;
    let i = 0;
    while (i < this._delayedCalls.length) {
      const entry = this._delayedCalls[i];
      if (entry.cancelled) {
        this._delayedCalls.splice(i, 1);
      } else if (this.simTime >= entry.fireAt) {
        this._delayedCalls.splice(i, 1);
        try {
          entry.cb();
        } catch {
          // ignore stub tween callbacks
        }
      } else {
        i++;
      }
    }
  }

  _finalizeActiveTurnLog() {
    if (!this._activeTurnEntry) return;
    const entry = this._activeTurnEntry;
    if (!entry.fired && !entry.timedOut && !entry.endedByDamage) {
      this.telemetry.noActionTurns += 1;
      if (this.teamStats[entry.teamId]) {
        this.teamStats[entry.teamId].noActionTurns += 1;
      }
    }
    if (this.recordTurnLog) {
      this.telemetry.turnLog.push(entry);
    }
    this._activeTurnEntry = null;
  }

  _beginNextTurn() {
    this._finalizeActiveTurnLog();

    const slots = this.activeSlotIds;
    const aliveSlots = slots.filter((id) => this.scraps.some((s) => s.alive && s.teamId === id));
    const startedMultiTeams = slots.filter((id) => (this._initialTeamCounts[id] || 0) > 0).length >= 2;

    if (aliveSlots.length === 0 || (startedMultiTeams && aliveSlots.length === 1)) {
      this._finishMatch(aliveSlots.length === 1 ? aliveSlots[0] : 'draw', aliveSlots.length === 1 ? 'win' : 'draw');
      return;
    }

    if (this.turnNumber >= this.maxTurns) {
      this._finishMatch('draw', 'timeout');
      return;
    }

    const prevIdx = this.currentTeamId ? slots.indexOf(this.currentTeamId) : -1;
    let nextTeamId = aliveSlots[0];
    for (let step = 1; step <= slots.length; step++) {
      const cand = slots[(prevIdx + step + slots.length) % slots.length];
      if (aliveSlots.includes(cand)) {
        nextTeamId = cand;
        break;
      }
    }
    this.currentTeamId = nextTeamId;
    const teamScraps = this.scraps.filter((s) => s.teamId === this.currentTeamId);
    const idx = this.teamTurnIndex[this.currentTeamId] ?? -1;
    let nextScrap = null;
    for (let step = 1; step <= teamScraps.length; step++) {
      const cand = teamScraps[(idx + step) % teamScraps.length];
      if (cand.alive) {
        this.teamTurnIndex[this.currentTeamId] = (idx + step) % teamScraps.length;
        nextScrap = cand;
        break;
      }
    }
    if (!nextScrap) {
      this._finishMatch('draw', 'draw');
      return;
    }

    if (this.activeScrap) this.activeScrap.setActive(false);
    this.activeScrap = nextScrap;
    this.activeScrap.ensureValidWeapon();
    this.activeScrap.setActive(true);

    const slotCfg = this.slotConfigs[this.currentTeamId];
    this.ai.setDifficulty(slotCfg?.aiSkill || 'medium');

    this.wind =
      this.fixedWind !== null
        ? this.fixedWind
        : this.maxWind > 0
          ? Math.round((Math.random() * 2 - 1) * this.maxWind)
          : 0;
    this.physicsWorld.wind = this.wind;

    this.turnNumber += 1;
    if (this.teamStats[this.currentTeamId]) {
      this.teamStats[this.currentTeamId].turnsTaken += 1;
    }

    // Sudden Death rising water
    if (this.rules.suddenDeathTurn > 0 && this.turnNumber >= this.rules.suddenDeathTurn) {
      const nextWater = Math.max(
        Math.round(this.worldH * TURN_CONFIG.SUDDEN_DEATH_MIN_WATER_Y_FRAC),
        this.targetWaterY - TURN_CONFIG.SUDDEN_DEATH_RISE_STEP_PX
      );
      if (nextWater < this.targetWaterY) {
        this.targetWaterY = nextWater;
      }
    }

    this.turnTimer = this.turnDuration;
    this.shotsRemainingThisTurn = 1;
    this._multiShotActive = false;
    this._resumePlayingAfterShot = false;
    this._allowRetreatAfterShot = false;
    this._turnEndedByDamage = false;

    this._activeTurnEntry = {
      turn: this.turnNumber,
      teamId: this.currentTeamId,
      aiSkill: slotCfg?.aiSkill || 'medium',
      scrapId: nextScrap.id,
      scrapName: nextScrap.name,
      species: nextScrap.species,
      wind: this.wind,
      fired: false,
      weaponId: null,
      weaponKind: null,
      power: null,
      enemyDamage: 0,
      selfDamage: 0,
      friendlyDamage: 0,
      kills: 0,
      timedOut: false,
      endedByDamage: false,
      shotCredited: false,
    };

    this._setPhase(BATTLE_PHASE.TURN_INTRO);
    this.introTimer = this.fastIntro ? HEADLESS_SIM_CONFIG.FAST_INTRO_SEC : TURN_CONFIG.INTRO_DURATION_SEC;
  }

  endTurnEarly() {
    if (!this.matchRunning) return;
    if (this.phase === BATTLE_PHASE.PLAYING || this.phase === BATTLE_PHASE.RETREAT) {
      if (this.activeScrap) {
        this.activeScrap.isCharging = false;
        this.activeScrap.chargeRatio = 0;
      }
      this.ai.cancel();
      this._multiShotActive = false;
      this._setPhase(BATTLE_PHASE.SETTLING);
      this.settleTimer = 0.2;
    }
  }

  fireActiveWeapon(powerRatio, targetPoint = null) {
    if (!this.activeScrap || !this.activeScrap.alive) return false;
    const weapon = this.activeScrap.getSelectedWeapon();
    const result = this.weapons.fireWeapon(this.activeScrap, powerRatio, targetPoint);
    if (!result.fired) return false;

    const teamId = this.activeScrap.teamId;
    const tStat = this.teamStats[teamId];
    if (weapon) {
      this.telemetry.weaponsUsed[weapon.id] = (this.telemetry.weaponsUsed[weapon.id] || 0) + 1;
      if (tStat) {
        tStat.weaponsUsed[weapon.id] = (tStat.weaponsUsed[weapon.id] || 0) + 1;
      }
      if (weapon.utility) {
        this.telemetry.utilitiesUsed[weapon.id] = (this.telemetry.utilitiesUsed[weapon.id] || 0) + 1;
      } else {
        this.telemetry.totalShots += 1;
        if (tStat) tStat.shotsFired += 1;
      }
    }
    if (this._activeTurnEntry) {
      this._activeTurnEntry.fired = true;
      this._activeTurnEntry.weaponId = weapon?.id || null;
      this._activeTurnEntry.weaponKind = weapon?.kind || null;
      this._activeTurnEntry.power = Number((powerRatio ?? 0).toFixed(2));
    }

    if (result.keepTurn) {
      this._multiShotActive = false;
      this._allowRetreatAfterShot = false;
      if (result.asyncAction) {
        this._resumePlayingAfterShot = true;
        this._setPhase(BATTLE_PHASE.FIRING);
      } else {
        this._resumePlayingAfterShot = false;
        this.activeScrap.ensureValidWeapon();
      }
    } else if (result.isMultiShot) {
      if (!this._multiShotActive) {
        this._multiShotActive = true;
        this.shotsRemainingThisTurn = (weapon.shotsPerTurn || 2) - 1;
        this.activeScrap.consumeSelectedAmmo();
        this._setPhase(BATTLE_PHASE.FIRING);
        this._resumePlayingAfterShot = true;
      } else {
        this._multiShotActive = false;
        this.shotsRemainingThisTurn = 0;
        this._resumePlayingAfterShot = false;
        this._setPhase(BATTLE_PHASE.FIRING);
        this._allowRetreatAfterShot = true;
      }
    } else {
      this._multiShotActive = false;
      this._resumePlayingAfterShot = false;
      this._allowRetreatAfterShot = !!result.allowRetreat;
      this._setPhase(BATTLE_PHASE.FIRING);
    }
    return true;
  }

  recordTeamDamage() {}

  recordDamageEvent(victim, amount, hitSource = null) {
    if (!this.matchRunning || amount <= 0) return;
    const dmg = Math.round(amount);
    this.telemetry.totalDamage += dmg;

    const atkTeam = hitSource?.attackerTeamId || null;
    const atkScrapId = hitSource?.attackerScrapId || null;
    const weaponId = hitSource?.weaponId || null;

    if (hitSource?.cause === DAMAGE_CAUSE.FALL && victim && this.teamStats[victim.teamId]) {
      this.teamStats[victim.teamId].fallDamageTaken += dmg;
    }

    if (atkTeam && victim) {
      const tStat = this.teamStats[atkTeam];
      if (atkTeam !== victim.teamId) {
        this.telemetry.totalEnemyDamage += dmg;
        if (tStat) {
          tStat.enemyDamage += dmg;
          if (this._activeTurnEntry && this._activeTurnEntry.teamId === atkTeam && !this._activeTurnEntry.shotCredited) {
            this._activeTurnEntry.shotCredited = true;
            tStat.shotsHit += 1;
          }
        }
        if (weaponId) {
          this.telemetry.weaponDamage[weaponId] = (this.telemetry.weaponDamage[weaponId] || 0) + dmg;
        }
        if (this._activeTurnEntry && this._activeTurnEntry.teamId === atkTeam) {
          this._activeTurnEntry.enemyDamage += dmg;
        }
      } else if (atkScrapId && atkScrapId === victim.id) {
        this.telemetry.totalSelfDamage += dmg;
        if (tStat) tStat.selfDamage += dmg;
        if (this._activeTurnEntry && this._activeTurnEntry.teamId === atkTeam) {
          this._activeTurnEntry.selfDamage += dmg;
        }
      } else {
        this.telemetry.totalFriendlyDamage += dmg;
        if (tStat) tStat.friendlyDamage += dmg;
        if (this._activeTurnEntry && this._activeTurnEntry.teamId === atkTeam) {
          this._activeTurnEntry.friendlyDamage += dmg;
        }
      }
    } else if (victim && victim === this.activeScrap && hitSource?.cause === DAMAGE_CAUSE.FALL) {
      this.telemetry.totalSelfDamage += dmg;
      if (this.teamStats[victim.teamId]) {
        this.teamStats[victim.teamId].selfDamage += dmg;
      }
    }

    // Any damage taken by the active Scrap ends its turn (matches BattleScene!)
    if (victim && victim === this.activeScrap) {
      this._handleActiveScrapTurnEndingDamage(victim);
    }
  }

  _handleActiveScrapTurnEndingDamage(scrap) {
    if (this._turnEndedByDamage) return;
    const wasPlaying = this.phase === BATTLE_PHASE.PLAYING;
    const wasRetreat = this.phase === BATTLE_PHASE.RETREAT;
    const wasFiringResumable =
      this.phase === BATTLE_PHASE.FIRING &&
      (this._resumePlayingAfterShot || this._allowRetreatAfterShot || this._multiShotActive);
    if (!wasPlaying && !wasRetreat && !wasFiringResumable) return;

    this._turnEndedByDamage = true;
    this._multiShotActive = false;
    this._resumePlayingAfterShot = false;
    this._allowRetreatAfterShot = false;
    this.shotsRemainingThisTurn = 0;

    if (scrap) {
      scrap.isCharging = false;
      scrap.chargeRatio = 0;
    }
    this.ai.cancel();
    if (this._activeTurnEntry) {
      this._activeTurnEntry.endedByDamage = true;
    }
    if (wasPlaying || wasRetreat) {
      this._setPhase(BATTLE_PHASE.SETTLING);
      this.settleTimer = TURN_CONFIG.SETTLE_AFTER_DAMAGE_SEC;
    }
  }

  recordScrapElimination(victim, fromWater) {
    if (!this.matchRunning) return;
    this.telemetry.totalKills += 1;
    if (fromWater) this.telemetry.drownings += 1;
    if (fromWater && victim === this.activeScrap) {
      this._handleActiveScrapTurnEndingDamage(victim);
    }

    const recentHit =
      victim.lastHitInfo && this.simTime - victim.lastHitInfo.simTime < 12.0
        ? victim.lastHitInfo
        : null;
    const creditTeam =
      recentHit?.attackerTeamId && recentHit.attackerTeamId !== victim.teamId
        ? recentHit.attackerTeamId
        : null;

    if (creditTeam && this.teamStats[creditTeam]) {
      this.teamStats[creditTeam].kills += 1;
      if (fromWater) this.teamStats[creditTeam].drownKills += 1;
      if (this._activeTurnEntry && this._activeTurnEntry.teamId === creditTeam) {
        this._activeTurnEntry.kills += 1;
      }
    } else if (this.teamStats[victim.teamId]) {
      const isSuddenDeathRise =
        this.rules.suddenDeathTurn > 0 &&
        this.turnNumber >= this.rules.suddenDeathTurn &&
        this.waterY < resolveWorldMetrics(this.rules).waterY - 4;
      if (fromWater && isSuddenDeathRise && victim !== this.activeScrap) {
        this.telemetry.suddenDeathDrowns += 1;
      } else {
        this.teamStats[victim.teamId].selfKills += 1;
        if (fromWater) {
          this.teamStats[victim.teamId].waterSuicides += 1;
          this.telemetry.waterSuicides += 1;
        }
      }
    }
  }

  createExplosion(x, y, opts = {}) {
    const {
      damage = 40,
      blastRadius = 46,
      craterRadius = 42,
      knockback = 300,
      upwardBias = 115,
      hitSource = null,
    } = opts;

    this.telemetry.explosions += 1;

    const impactBiome = this.terrainPhysics.getBiomeDefAt(x, y);
    const craterScale = (this.rules.craterScale ?? 1.0) * (impactBiome?.craterMult ?? 1.0);
    const kbScale = this.rules.knockbackScale ?? 1.0;
    const scaledCraterRadius = Math.max(10, Math.round(craterRadius * craterScale));
    this.terrainPhysics.carveCraterMask(x, y, scaledCraterRadius);

    const attackerSlot = hitSource?.attackerTeamId;
    const teamDmgScale = attackerSlot ? getTeamRule(this.rules, attackerSlot).damageScale : 1.0;
    const effectiveRadius = blastRadius + COMBAT_CONFIG.BLAST_SCRAP_RADIUS_PAD_PX;

    this.physicsWorld.applyExplosion(x, y, blastRadius + COMBAT_CONFIG.BLAST_DEBRIS_RADIUS_PAD_PX, {
      force: knockback * kbScale,
      upwardBias: upwardBias * kbScale,
      filter: (b) => !b.userData?.isLiveScrapRagdoll,
    });

    for (const s of this.scraps) {
      if (!s.alive) continue;
      const dx = s.centerX - x;
      const dy = s.centerY - y;
      const dist = Math.hypot(dx, dy);
      if (dist < effectiveRadius) {
        const falloff = 1 - Math.pow(dist / effectiveRadius, COMBAT_CONFIG.BLAST_FALLOFF_EXPONENT);
        const surfBiome = this.terrainPhysics.getBiomeDefAt(s.x, s.y + 4);
        const biomeSplashMult =
          ((surfBiome?.splashDmgMult ?? 1.0) + (impactBiome?.splashDmgMult ?? 1.0)) * 0.5;
        const biomeKbMult = surfBiome?.knockbackMult ?? 1.0;
        const dmg = Math.max(1, Math.round(damage * falloff * teamDmgScale * biomeSplashMult));

        let nx = dist > 3 ? dx / dist : Math.random() < 0.5 ? -0.65 : 0.65;
        let ny = dist > 3 ? dy / dist : -0.85;
        if (ny > -0.25) {
          ny = -0.35 - Math.abs(ny) * 0.45;
          const nLen = Math.hypot(nx, ny) || 1;
          nx /= nLen;
          ny /= nLen;
        }

        const totalKb = kbScale * biomeKbMult;
        const imp = knockback * totalKb * (0.48 + 0.58 * falloff);
        const impX = nx * imp;
        const impY = Math.min(
          ny * imp - upwardBias * totalKb * (0.55 + 0.45 * falloff),
          -(COMBAT_CONFIG.BLAST_MIN_UPWARD_BASE + knockback * COMBAT_CONFIG.BLAST_MIN_UPWARD_BIAS_FRAC * falloff) *
            totalKb
        );

        s.applyDamage(dmg, impX, impY, {
          ...(hitSource || {}),
          cause: hitSource?.weaponKind === 'mine' ? DAMAGE_CAUSE.MINE : DAMAGE_CAUSE.BLAST,
        });
      }
    }
  }

  _resolveScrapCollisions() {
    this.physicsWorld.characterController.resolveCharacterCollisions(
      this.scraps,
      ({ a, b, striker, victim, impactSpeed }) => {
        if (victim && striker?.lastHitInfo) {
          victim.lastHitInfo = { ...striker.lastHitInfo, simTime: this.simTime };
        }
        if (impactSpeed > COMBAT_CONFIG.BONK_SPEED_THRESHOLD) {
          const bonkDmg = Math.min(
            COMBAT_CONFIG.BONK_DAMAGE_MAX,
            Math.max(
              COMBAT_CONFIG.BONK_DAMAGE_MIN,
              Math.round((impactSpeed - COMBAT_CONFIG.BONK_SPEED_BASE) * COMBAT_CONFIG.BONK_DAMAGE_SCALE)
            )
          );
          if (victim) {
            victim.applyDamage(bonkDmg, 0, 0, {
              ...(striker?.lastHitInfo || {}),
              cause: DAMAGE_CAUSE.COLLISION,
            });
          } else {
            a.applyDamage(Math.ceil(bonkDmg * 0.5), 0, 0, {
              ...(b.lastHitInfo || {}),
              cause: DAMAGE_CAUSE.COLLISION,
            });
            b.applyDamage(Math.ceil(bonkDmg * 0.5), 0, 0, {
              ...(a.lastHitInfo || {}),
              cause: DAMAGE_CAUSE.COLLISION,
            });
          }
        }
      }
    );
  }

  _updateTurnStateMachine(dt) {
    this._phaseElapsedSec += dt;
    if (this._phaseElapsedSec > HEADLESS_SIM_CONFIG.PHASE_STALL_TIMEOUT_SEC) {
      // Safety net against any unforeseen phase deadlock
      this.telemetry.phaseStalls += 1;
      this.ai.cancel();
      this._setPhase(BATTLE_PHASE.SETTLING);
      this.settleTimer = 0.05;
      this._beginNextTurn();
      return;
    }

    switch (this.phase) {
      case BATTLE_PHASE.TURN_INTRO:
        this.introTimer -= dt;
        if (this.introTimer <= 0) {
          this._setPhase(BATTLE_PHASE.PLAYING);
          if (this.activeScrap?.alive && this.activeScrap.isAI) {
            this.ai.startTurn(this.activeScrap);
          }
        }
        return;

      case BATTLE_PHASE.PLAYING:
        if (!this.activeScrap || !this.activeScrap.alive) {
          this.ai.cancel();
          this._setPhase(BATTLE_PHASE.SETTLING);
          this.settleTimer = TURN_CONFIG.SETTLE_AFTER_DEATH_SEC;
          return;
        }
        this.turnTimer = Math.max(0, this.turnTimer - dt);
        if (this.turnTimer <= 0) {
          this.activeScrap.isCharging = false;
          this.activeScrap.chargeRatio = 0;
          this.ai.cancel();
          this.telemetry.turnsTimedOut += 1;
          if (this.teamStats[this.currentTeamId]) {
            this.teamStats[this.currentTeamId].turnsTimedOut += 1;
          }
          if (this._activeTurnEntry) {
            this._activeTurnEntry.timedOut = true;
          }
          this._setPhase(BATTLE_PHASE.SETTLING);
          this.settleTimer = TURN_CONFIG.SETTLE_AFTER_TIMEOUT_SEC;
          return;
        }
        this.ai.update(dt);
        return;

      case BATTLE_PHASE.FIRING:
        if (!this.weapons.hasActiveProjectiles()) {
          if (this._resumePlayingAfterShot && this.activeScrap?.alive && this.turnTimer > 1) {
            this._resumePlayingAfterShot = false;
            this._setPhase(BATTLE_PHASE.PLAYING);
            this.activeScrap.ensureValidWeapon();
            if (this.activeScrap.isAI) this.ai.startTurn(this.activeScrap);
          } else if (
            this._allowRetreatAfterShot &&
            this.activeScrap?.alive &&
            this.retreatDuration > 0
          ) {
            this._setPhase(BATTLE_PHASE.RETREAT);
            this.retreatTimer = this.retreatDuration;
            if (this.activeScrap.isAI && typeof this.ai.startRetreat === 'function') {
              this.ai.startRetreat(this.activeScrap);
            }
          } else {
            this._setPhase(BATTLE_PHASE.SETTLING);
            this.settleTimer = TURN_CONFIG.SETTLE_AFTER_SHOT_SEC;
          }
        }
        return;

      case BATTLE_PHASE.RETREAT:
        this.retreatTimer -= dt;
        if (this.activeScrap?.alive && this.activeScrap.isAI && typeof this.ai.updateRetreat === 'function') {
          this.ai.updateRetreat(dt);
        }
        if (this.retreatTimer <= 0 || !this.activeScrap?.alive) {
          this._setPhase(BATTLE_PHASE.SETTLING);
          this.settleTimer = TURN_CONFIG.SETTLE_AFTER_RETREAT_SEC;
        }
        return;

      case BATTLE_PHASE.SETTLING: {
        const allSettled =
          !this.weapons.hasActiveProjectiles() && this.scraps.every((s) => s.isSettled());
        if (allSettled) {
          this.settleTimer -= dt;
          if (this.settleTimer <= 0) this._beginNextTurn();
        } else {
          this.settleTimer = Math.max(this.settleTimer, TURN_CONFIG.SETTLE_MIN_REMAINING_SEC);
        }
        return;
      }

      default:
        return;
    }
  }

  _finishMatch(winnerSlot, outcome) {
    if (this.finished) return;
    this._finalizeActiveTurnLog();
    this.finished = true;
    this.matchRunning = false;
    this.winnerSlot = winnerSlot;
    this.outcome = outcome;
    this._setPhase(BATTLE_PHASE.GAME_OVER);
    this._wallEndMs = nowMs();
  }

  /**
   * Advances the simulation by exactly one fixed physics tick (`1/60s`).
   */
  stepTick() {
    if (this.finished) return false;
    const dt = this.fixedDt;
    this.simTime += dt;
    this.tickCount += 1;
    this.time.now = this.simTime * 1000;

    // Smooth Sudden Death rising tide
    if (Math.abs(this.targetWaterY - this.waterY) > 0.25) {
      const waterBlend = 1 - Math.exp(-TURN_CONFIG.WATER_RISE_LERP_RATE * dt);
      this.waterY += (this.targetWaterY - this.waterY) * waterBlend;
      this.terrainPhysics.waterY = this.waterY;
      this.physicsWorld.waterY = this.waterY;
    }

    this._flushDelayedCalls();

    this.physicsWorld.wind = this.wind;
    this.physicsWorld.stepFixed(dt);
    this.weapons.update(dt);

    for (let i = 0; i < this.scraps.length; i++) {
      const s = this.scraps[i];
      if (!s.alive) continue;
      s.stepSimulation(dt);
      if (!Number.isFinite(s.x) || !Number.isFinite(s.y) || !Number.isFinite(s.vx) || !Number.isFinite(s.vy)) {
        this.telemetry.nanErrors += 1;
        s.die(true);
      }
    }
    this._resolveScrapCollisions();

    if (this.matchRunning) {
      this._updateTurnStateMachine(dt);
    }

    if (!this.finished && this.simTime >= this.maxSimSec) {
      this._finishMatch('draw', 'timeout');
    }
    return !this.finished;
  }

  /**
   * Steps up to `maxTicks` synchronously (ideal for chunked browser UI runs).
   */
  stepBatch(maxTicks = 600) {
    let executed = 0;
    while (!this.finished && executed < maxTicks) {
      this.stepTick();
      executed++;
    }
    return {
      executed,
      finished: this.finished,
      turnNumber: this.turnNumber,
      simTimeSec: this.simTime,
    };
  }

  /**
   * Runs the entire match to completion at maximum CPU speed.
   */
  runToCompletion() {
    while (!this.finished) {
      this.stepTick();
    }
    return this.getReport();
  }

  getReport() {
    const wallTimeMs = Math.max(0.1, (this._wallEndMs ?? nowMs()) - this._wallStartMs);
    const speedupFactor = this.simTime / (wallTimeMs / 1000);
    const teamSummaries = this.activeSlotIds.map((slotId) => {
      const st = this.teamStats[slotId];
      const aliveScraps = this.scraps.filter((s) => s.teamId === slotId && s.alive);
      return {
        ...st,
        accuracyPct: st.shotsFired > 0 ? Math.round((st.shotsHit / st.shotsFired) * 100) : 0,
        remainingAlive: aliveScraps.length,
        remainingHp: aliveScraps.reduce((sum, s) => sum + s.hp, 0),
        isWinner: this.winnerSlot === slotId,
      };
    });

    const totalDmg = Math.max(1, this.telemetry.totalDamage);
    const selfDamageRatio = this.telemetry.totalSelfDamage / totalDmg;

    const anomalies = [];
    if (this.telemetry.nanErrors > 0) anomalies.push(`NaN physics coordinates (${this.telemetry.nanErrors})`);
    if (this.telemetry.phaseStalls > 0) anomalies.push(`Phase stalls (${this.telemetry.phaseStalls})`);
    if (this.telemetry.turnsTimedOut > 0) anomalies.push(`AI turn timeouts (${this.telemetry.turnsTimedOut})`);
    if (this.outcome === 'timeout') anomalies.push(`Reached max turn/time cap (${this.turnNumber} turns)`);
    if (selfDamageRatio > 0.35 && this.telemetry.totalDamage >= 80) {
      anomalies.push(`High AI self-damage (${Math.round(selfDamageRatio * 100)}%)`);
    }

    return {
      seed: this.seed,
      archetype: this.rules.terrainArchetype,
      biomeMix: this.rules.biomeMix,
      teamCount: this.rules.teamCount,
      winnerSlot: this.winnerSlot,
      winnerSkill: this.winnerSlot && this.slotConfigs[this.winnerSlot] ? this.slotConfigs[this.winnerSlot].aiSkill : null,
      outcome: this.outcome,
      turns: this.turnNumber,
      simTimeSec: Number(this.simTime.toFixed(2)),
      wallTimeMs: Number(wallTimeMs.toFixed(1)),
      speedupFactor: Number(speedupFactor.toFixed(1)),
      ticks: this.tickCount,
      telemetry: {
        ...this.telemetry,
        selfDamageRatio: Number(selfDamageRatio.toFixed(3)),
      },
      teams: teamSummaries,
      anomalies,
    };
  }
}

/**
 * Convenience function: runs a single headless AI-vs-AI match at maximum speed.
 */
export function runHeadlessMatch(options = {}) {
  const sim = new HeadlessBattleSimulator(options);
  return sim.runToCompletion();
}

/**
 * Aggregates multiple headless AI-vs-AI match reports into a summary report.
 */
export function aggregateHeadlessReports(reports) {
  const winsBySlot = {};
  const winsBySkill = {};
  const weaponsUsed = {};
  const utilitiesUsed = {};
  const weaponDamage = {};
  let totalTurns = 0;
  let totalSimSec = 0;
  let totalWallMs = 0;
  let totalShots = 0;
  let totalEnemyDamage = 0;
  let totalSelfDamage = 0;
  let totalFriendlyDamage = 0;
  let totalKills = 0;
  let totalDrownings = 0;
  let totalWaterSuicides = 0;
  let totalTimeouts = 0;
  let totalPhaseStalls = 0;
  let totalNanErrors = 0;
  let draws = 0;
  let matchTimeouts = 0;
  const allAnomalies = [];

  for (const r of reports) {
    totalTurns += r.turns;
    totalSimSec += r.simTimeSec;
    totalWallMs += r.wallTimeMs;
    totalShots += r.telemetry.totalShots;
    totalEnemyDamage += r.telemetry.totalEnemyDamage;
    totalSelfDamage += r.telemetry.totalSelfDamage;
    totalFriendlyDamage += r.telemetry.totalFriendlyDamage;
    totalKills += r.telemetry.totalKills;
    totalDrownings += r.telemetry.drownings;
    totalWaterSuicides += r.telemetry.waterSuicides;
    totalTimeouts += r.telemetry.turnsTimedOut;
    totalPhaseStalls += r.telemetry.phaseStalls;
    totalNanErrors += r.telemetry.nanErrors;

    if (r.outcome === 'timeout') {
      matchTimeouts += 1;
    } else if (r.outcome === 'draw' || !r.winnerSlot || r.winnerSlot === 'draw') {
      draws += 1;
    } else {
      winsBySlot[r.winnerSlot] = (winsBySlot[r.winnerSlot] || 0) + 1;
      if (r.winnerSkill) {
        winsBySkill[r.winnerSkill] = (winsBySkill[r.winnerSkill] || 0) + 1;
      }
    }

    for (const [wId, cnt] of Object.entries(r.telemetry.weaponsUsed || {})) {
      weaponsUsed[wId] = (weaponsUsed[wId] || 0) + cnt;
    }
    for (const [uId, cnt] of Object.entries(r.telemetry.utilitiesUsed || {})) {
      utilitiesUsed[uId] = (utilitiesUsed[uId] || 0) + cnt;
    }
    for (const [wId, dmg] of Object.entries(r.telemetry.weaponDamage || {})) {
      weaponDamage[wId] = (weaponDamage[wId] || 0) + dmg;
    }
    for (const a of r.anomalies || []) {
      allAnomalies.push({ seed: r.seed, message: a });
    }
  }

  const n = Math.max(1, reports.length);
  const totalDmg = Math.max(1, totalEnemyDamage + totalSelfDamage + totalFriendlyDamage);
  const avgSpeedup = totalWallMs > 0 ? totalSimSec / (totalWallMs / 1000) : 0;

  return {
    matchCount: reports.length,
    winsBySlot,
    winsBySkill,
    draws,
    matchTimeouts,
    avgTurns: Number((totalTurns / n).toFixed(1)),
    totalSimSec: Number(totalSimSec.toFixed(1)),
    totalWallMs: Number(totalWallMs.toFixed(1)),
    avgSpeedup: Number(avgSpeedup.toFixed(1)),
    totalShots,
    totalEnemyDamage,
    totalSelfDamage,
    totalFriendlyDamage,
    selfDamagePct: Number(((totalSelfDamage / totalDmg) * 100).toFixed(1)),
    totalKills,
    totalDrownings,
    totalWaterSuicides,
    totalTimeouts,
    totalPhaseStalls,
    totalNanErrors,
    weaponsUsed,
    utilitiesUsed,
    weaponDamage,
    anomalies: allAnomalies,
    reports,
  };
}

/**
 * Runs `matchCount` headless AI-vs-AI matches synchronously and returns the aggregated summary.
 */
export function runHeadlessBatch({
  matchCount = 4,
  baseSeed = 4001,
  seedStep = 137,
  ...matchOptions
} = {}) {
  const reports = [];
  for (let i = 0; i < matchCount; i++) {
    reports.push(
      runHeadlessMatch({
        ...matchOptions,
        seed: baseSeed + i * seedStep,
      })
    );
  }
  return aggregateHeadlessReports(reports);
}
