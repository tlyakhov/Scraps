'use strict';

import {
  GRAVITY,
  WATER_Y,
  WORLD_W,
  COMBAT_CONFIG,
  computeChargedWeaponSpeed,
  computeBoomerangAccel,
} from './constants.js';

export const AI_DIFFICULTY_PROFILES = {
  easy: {
    id: 'easy',
    label: 'Easy',
    angleJitter: 0.21,
    powerJitter: 0.22,
    dartJitter: 0.14,
    airstrikeFuzz: 110,
    windReadFactor: 0.4,
    uniqueWeaponBias: 0.35,
    refineSearch: false,
    targetNoise: 140,
    selfSafetyWeight: 0.55,
    allySafetyWeight: 0.35,
    wanderChance: 0.45,
  },
  medium: {
    id: 'medium',
    label: 'Medium',
    angleJitter: 0.085,
    powerJitter: 0.095,
    dartJitter: 0.065,
    airstrikeFuzz: 48,
    windReadFactor: 0.9,
    uniqueWeaponBias: 0.62,
    refineSearch: true,
    targetNoise: 60,
    selfSafetyWeight: 1.0,
    allySafetyWeight: 0.85,
    wanderChance: 0.32,
  },
  hard: {
    id: 'hard',
    label: 'Hard',
    angleJitter: 0.022,
    powerJitter: 0.024,
    dartJitter: 0.016,
    airstrikeFuzz: 14,
    windReadFactor: 1.0,
    uniqueWeaponBias: 0.82,
    refineSearch: true,
    deepRefine: true,
    targetNoise: 12,
    selfSafetyWeight: 1.25,
    allySafetyWeight: 1.0,
    wanderChance: 0.18,
  },
};

const SELF_BLAST_PENALTY_BASE = 3600;
const ALLY_BLAST_PENALTY_BASE = 1800;
const UNSAFE_SHOT_THRESHOLD = 2200;
const RETREAT_SAFE_WALK_MAX_SEC = 2.0;

/**
 * Pure functional artillery AI controller with 3 skill levels (Easy, Medium, Hard).
 * Supports target prioritization, cliff-safe walking, self/ally blast avoidance,
 * ballistic solving with wind & bounce compensation, and safe post-shot retreat.
 */
export class AIController {
  constructor(scene, difficulty = 'medium') {
    this.scene = scene;
    this.setDifficulty(difficulty);
    this.state = 'IDLE';
    this.timer = 0;
    this.plan = null;
    this.scrap = null;
    this._retreatDir = 0;
    this._retreatWalkTimer = 0;
  }

  setDifficulty(difficulty) {
    this.difficulty = AI_DIFFICULTY_PROFILES[difficulty] ? difficulty : 'medium';
    this.profile = AI_DIFFICULTY_PROFILES[this.difficulty];
  }

  startTurn(scrap) {
    this.scrap = scrap;
    this.state = 'THINK';
    this.timer = 0.75;
    this.plan = null;
    this._retreatDir = 0;
    this._retreatWalkTimer = 0;
  }

  cancel() {
    this.state = 'IDLE';
    this.scrap = null;
    this.plan = null;
    this._retreatDir = 0;
    this._retreatWalkTimer = 0;
  }

  /**
   * Plans a safe retreat walk (especially away from freshly dropped mines or nearby enemies)
   * without stepping off ledges into the water.
   */
  startRetreat(scrap) {
    this.scrap = scrap;
    this._retreatDir = 0;
    this._retreatWalkTimer = 0;
    if (!scrap || !scrap.alive) return;

    const terrain = this.scene.terrainPhysics;
    if (!terrain) return;

    // Prioritize moving away from any nearby proximity mine first, then nearest enemy
    let threatX = null;
    const mines = this.scene.weapons?.mines || [];
    let bestMineDist = 150;
    for (let i = 0; i < mines.length; i++) {
      const m = mines[i];
      if (!m || !m.alive) continue;
      const d = Math.hypot(m.x - scrap.x, m.y - scrap.y);
      if (d < bestMineDist) {
        bestMineDist = d;
        threatX = m.x;
      }
    }

    if (threatX === null) {
      const enemies = (this.scene.scraps || []).filter((o) => o.alive && o.teamId !== scrap.teamId);
      let bestEnemyDist = 260;
      for (let i = 0; i < enemies.length; i++) {
        const e = enemies[i];
        const d = Math.hypot(e.x - scrap.x, e.y - scrap.y);
        if (d < bestEnemyDist) {
          bestEnemyDist = d;
          threatX = e.x;
        }
      }
    }

    if (threatX === null) return;

    const preferredDir = scrap.x >= threatX ? 1 : -1;
    if (this._isWalkStepSafe(scrap, preferredDir, terrain, 28)) {
      this._retreatDir = preferredDir;
      this._retreatWalkTimer = bestMineDist < 150 ? RETREAT_SAFE_WALK_MAX_SEC : 1.1;
    } else if (this._isWalkStepSafe(scrap, -preferredDir, terrain, 28)) {
      this._retreatDir = -preferredDir;
      this._retreatWalkTimer = bestMineDist < 150 ? 1.4 : 0.7;
    }
  }

  updateRetreat(dt) {
    const s = this.scrap;
    if (!s || !s.alive || this._retreatDir === 0 || this._retreatWalkTimer <= 0) return;
    if (s.isRagdoll || s.isTumbling || s.isKnocked || !s.grounded) return;
    const terrain = this.scene.terrainPhysics;
    if (!terrain) return;

    if (!this._isWalkStepSafe(s, this._retreatDir, terrain, 26)) {
      this._retreatDir = 0;
      this._retreatWalkTimer = 0;
      return;
    }
    this._retreatWalkTimer -= dt;
    const moved = s.walk(this._retreatDir, dt, terrain);
    if (!moved) {
      this._retreatDir = 0;
      this._retreatWalkTimer = 0;
    }
  }

  _isWalkStepSafe(scrap, dir, terrain, lookAheadPx = 26) {
    if (!terrain) return false;
    const W = this.scene.worldW || WORLD_W;
    const wy = this.scene.waterY || WATER_Y;
    const nextX = scrap.x + dir * lookAheadPx;
    if (nextX < 42 || nextX > W - 42) return false;

    // Check near-foot floor first (works cleanly inside swiss-cheese caverns!)
    const nearY = terrain.findGroundNear ? terrain.findGroundNear(nextX, scrap.y, 26, 76) : null;
    if (nearY !== null) {
      return nearY < wy - 42;
    }

    // Fallback to top ground scan on open hills
    const topY = terrain.findTopGroundY ? terrain.findTopGroundY(nextX) : null;
    if (topY === null || topY > wy - 42) return false;
    return topY - scrap.y <= 90;
  }

  update(dt) {
    if (this.state === 'IDLE' || this.state === 'DONE' || !this.scrap || !this.scrap.alive) {
      return;
    }

    const s = this.scrap;
    if (s.isRagdoll || s.isTumbling || s.isKnocked) return;
    const terrain = this.scene.terrainPhysics;

    if (this.state === 'THINK') {
      this.timer -= dt;
      if (this.timer <= 0) {
        this.plan = this._buildPlan(s);
        if (!this.plan) {
          this.state = 'DONE';
          this.scene.endTurnEarly();
          return;
        }
        s.selectWeapon(this.plan.weaponIdx, true);
        this.scene.emitHudState();

        if (this.plan.walkDuration > 0.05) {
          this.state = 'MOVE';
          this.timer = this.plan.walkDuration;
        } else {
          this.state = 'AIM';
          this.timer = 0.85;
        }
      }
      return;
    }

    if (this.state === 'MOVE') {
      this.timer -= dt;
      const safeAhead = this._isWalkStepSafe(s, this.plan.walkDir, terrain, 26);
      const moved = safeAhead ? s.walk(this.plan.walkDir, dt, terrain) : false;
      const stillSafe = moved && this._isWalkStepSafe(s, this.plan.walkDir, terrain, 24);
      if (!moved || !stillSafe || this.timer <= 0) {
        this.plan = this._solveBestSafeShot(s, this.plan.weaponIdx, this.plan.target);
        s.selectWeapon(this.plan.weaponIdx, true);
        s.facing = this.plan.facing;
        this.state = 'AIM';
        this.timer = 0.85;
      }
      return;
    }

    if (this.state === 'AIM') {
      s.facing = this.plan.facing;
      const diff = this.plan.aimAngle - s.aimAngle;
      const step = Math.sign(diff) * Math.min(Math.abs(diff), dt * 2.1);
      s.aimAngle += step;
      this.timer -= dt;

      if (Math.abs(diff) < 0.03 && this.timer <= 0) {
        const w = s.getSelectedWeapon();
        if (w.instantFire || w.targetMap) {
          this.state = 'DONE';
          this.scene.fireActiveWeapon(1.0, this.plan.targetPoint || null);
        } else {
          s.isCharging = true;
          s.chargeRatio = 0.05;
          this.state = 'CHARGE';
        }
      }
      return;
    }

    if (this.state === 'CHARGE') {
      s.chargeRatio = Math.min(1, s.chargeRatio + dt * 0.85);
      if (s.chargeRatio >= this.plan.power) {
        const finalPower = s.chargeRatio;
        s.isCharging = false;
        s.chargeRatio = 0;
        this.state = 'DONE';
        this.scene.fireActiveWeapon(finalPower, null);
      }
    }
  }

  _isAirstrikeSafeForAllies(scrap, target) {
    const friends = (this.scene.scraps || []).filter((o) => o.alive && o.teamId === scrap.teamId);
    for (let i = 0; i < friends.length; i++) {
      if (Math.abs(friends[i].x - target.x) < 145) return false;
    }
    return true;
  }

  _buildPlan(scrap) {
    const enemies = this.scene.scraps.filter((o) => o.alive && o.teamId !== scrap.teamId);
    if (!enemies.length) return null;

    const prof = this.profile;
    const terrain = this.scene.terrainPhysics;

    const wy = this.scene.waterY || WATER_Y;
    let bestTarget = enemies[0];
    let bestScore = -Infinity;
    for (const e of enemies) {
      const dist = Math.hypot(e.x - scrap.x, e.y - scrap.y);
      const hpBonus = ((e.maxHp || 100) - e.hp) * (this.difficulty === 'hard' ? 2.1 : 1.3);
      const waterBonus = e.y > wy - 140 ? (this.difficulty === 'hard' ? 120 : 65) : 0;
      const score = 950 - dist * 0.45 + hpBonus + waterBonus + Math.random() * prof.targetNoise;
      if (score > bestScore) {
        bestScore = score;
        bestTarget = e;
      }
    }

    const dist = Math.hypot(bestTarget.x - scrap.x, bestTarget.y - scrap.y);
    const dx = bestTarget.x - scrap.x;
    const facing = dx >= 0 ? 1 : -1;

    let walkDir = facing;
    let walkDuration = 0;
    const leftSafe = this._isWalkStepSafe(scrap, -1, terrain, 32);
    const rightSafe = this._isWalkStepSafe(scrap, 1, terrain, 32);
    if (!leftSafe && rightSafe) {
      walkDir = 1;
      walkDuration = 0.7;
    } else if (!rightSafe && leftSafe) {
      walkDir = -1;
      walkDuration = 0.7;
    } else if (Math.random() < prof.wanderChance) {
      const candDir = Math.random() < 0.7 ? facing : -facing;
      if (this._isWalkStepSafe(scrap, candDir, terrain, 34)) {
        walkDir = candDir;
        walkDuration = 0.4 + Math.random() * 0.55;
      }
    }

    const availableIdx = scrap.weapons
      .map((w, i) => ({ w, i }))
      .filter(({ w }) => w.ammo > 0 && !w.utility);

    let chosenIdx = 0;
    const melee = availableIdx.find(({ w }) => w.kind === 'melee');
    const airstrike = availableIdx.find(({ w }) => w.kind === 'airstrike');
    const mine = availableIdx.find(({ w }) => w.kind === 'mine');
    const walker = availableIdx.find(({ w }) => w.kind === 'walker');
    const dart = availableIdx.find(({ w }) => w.kind === 'dart');
    const spread = availableIdx.find(({ w }) => w.kind === 'spread');

    if (melee && dist < 72) {
      chosenIdx = melee.i;
    } else if (mine && dist < 82 && this.difficulty !== 'easy') {
      chosenIdx = mine.i;
    } else if (
      airstrike &&
      dist > 280 &&
      this._isAirstrikeSafeForAllies(scrap, bestTarget) &&
      Math.random() < (this.difficulty === 'hard' ? 0.85 : this.difficulty === 'medium' ? 0.6 : 0.3)
    ) {
      chosenIdx = airstrike.i;
    } else if (spread && dist < 380 && this._hasLineOfSight(scrap, bestTarget)) {
      chosenIdx = spread.i;
    } else if (dart && dist < 850 && this._hasLineOfSight(scrap, bestTarget)) {
      chosenIdx = dart.i;
    } else if (
      walker &&
      dist < 380 &&
      dist > 95 &&
      Math.abs(bestTarget.y - scrap.y) < 90 &&
      Math.random() < 0.55
    ) {
      chosenIdx = walker.i;
    } else {
      const ranged = availableIdx.filter(
        ({ w }) =>
          w.kind === 'projectile' ||
          w.kind === 'cluster' ||
          w.kind === 'geyser' ||
          w.kind === 'boomerang' ||
          w.kind === 'napalm'
      );
      if (ranged.length > 0) {
        const uniques = ranged.filter(({ w }) => !w.shared);
        const pool =
          uniques.length > 0 && Math.random() < prof.uniqueWeaponBias ? uniques : ranged;
        chosenIdx = pool[Math.floor(Math.random() * pool.length)].i;
      }
    }

    const solved = this._solveBestSafeShot(scrap, chosenIdx, bestTarget);
    return { ...solved, walkDir, walkDuration };
  }

  /**
   * Solves the preferred weapon and, if the shot would self-blast (e.g. inside a cave or
   * behind a steep wall), automatically falls back to shared grenade/rocket if safer.
   */
  _solveBestSafeShot(scrap, primaryIdx, target) {
    const primary = this._solveForWeapon(scrap, primaryIdx, target);
    const primaryWeapon = scrap.weapons[primaryIdx];
    const isBallistic =
      primaryWeapon &&
      !primaryWeapon.instantFire &&
      !primaryWeapon.targetMap &&
      primaryWeapon.kind !== 'melee' &&
      primaryWeapon.kind !== 'mine' &&
      primaryWeapon.kind !== 'walker';

    if (!isBallistic || (primary.score ?? 0) < UNSAFE_SHOT_THRESHOLD) {
      return primary;
    }

    // Try shared Rocket (0) and Grenade (1) as safer fallbacks (e.g. bouncing grenade out of a cave!)
    let best = primary;
    const fallbackIndices = [1, 0];
    for (let i = 0; i < fallbackIndices.length; i++) {
      const idx = fallbackIndices[i];
      if (idx === primaryIdx) continue;
      const w = scrap.weapons[idx];
      if (!w || w.ammo <= 0 || w.utility) continue;
      const cand = this._solveForWeapon(scrap, idx, target);
      if ((cand.score ?? Infinity) < (best.score ?? Infinity) - 120) {
        best = cand;
      }
    }

    // If still boxed in by a cave wall on the target side, try a safe high-arc lob from the opposite facing
    if ((best.score ?? 0) >= UNSAFE_SHOT_THRESHOLD) {
      const altFacing = -(best.facing || 1);
      for (const idx of [1, 0]) {
        const w = scrap.weapons[idx];
        if (!w || w.ammo <= 0 || w.utility) continue;
        const cand = this._solveForWeapon(scrap, idx, target, altFacing);
        if ((cand.score ?? Infinity) < (best.score ?? Infinity) - 250) {
          best = cand;
        }
      }
    }
    return best;
  }

  _hasLineOfSight(from, to) {
    if (this.scene.physicsWorld) {
      const ray = this.scene.physicsWorld.raycastTerrain(
        from.centerX,
        from.centerY,
        to.centerX,
        to.centerY,
        8
      );
      return !ray.hit;
    }
    return true;
  }

  _scoreTrajectory(scrap, weapon, hit, target) {
    if (hit.earlyBlocked) return 9999;

    const prof = this.profile;
    const targetDist = hit.impactDist ?? hit.minDist;
    let score = targetDist;
    const dangerR = (weapon.blastRadius || 48) + COMBAT_CONFIG.BLAST_SCRAP_RADIUS_PAD_PX + 12;

    // Strong penalty if the explosion would hurt the shooter itself
    const selfDist = Math.hypot(hit.x - scrap.centerX, hit.y - scrap.centerY);
    if (selfDist < dangerR) {
      const overlap = dangerR - selfDist;
      score += (SELF_BLAST_PENALTY_BASE + overlap * 32) * prof.selfSafetyWeight;
    }

    // Penalty if the explosion would splash a teammate
    const scraps = this.scene.scraps || [];
    for (let i = 0; i < scraps.length; i++) {
      const ally = scraps[i];
      if (!ally.alive || ally === scrap || ally.teamId !== scrap.teamId) continue;
      const allyDist = Math.hypot(hit.x - ally.centerX, hit.y - ally.centerY);
      if (allyDist < dangerR) {
        score += (ALLY_BLAST_PENALTY_BASE + (dangerR - allyDist) * 18) * prof.allySafetyWeight;
      }
    }

    // Bonus if the blast hits the intended target cleanly inside blastRadius
    if (targetDist < (weapon.blastRadius || 46) && selfDist >= dangerR) {
      score -= 35;
    }
    // Also reward incidental hits on other enemies near impact
    for (let i = 0; i < scraps.length; i++) {
      const other = scraps[i];
      if (!other.alive || other === target || other.teamId === scrap.teamId) continue;
      const d = Math.hypot(hit.x - other.centerX, hit.y - other.centerY);
      if (d < (weapon.blastRadius || 46) + 16) {
        score -= 45;
      }
    }

    return score;
  }

  _solveForWeapon(scrap, weaponIdx, target, forcedFacing = null) {
    const prof = this.profile;
    const weapon = scrap.weapons[weaponIdx];
    const dx = target.centerX - scrap.centerX;
    const dy = target.centerY - scrap.centerY;
    const facing = forcedFacing !== null ? forcedFacing : dx >= 0 ? 1 : -1;

    const W = this.scene.worldW || WORLD_W;
    const grav = this.scene.gravity ?? GRAVITY;
    if (weapon.kind === 'airstrike') {
      const fuzz = (Math.random() - 0.5) * prof.airstrikeFuzz;
      return {
        weaponIdx,
        target,
        facing,
        aimAngle: -0.45,
        power: 1,
        score: 0,
        targetPoint: {
          x: Math.max(140, Math.min(W - 140, target.x + fuzz)),
          y: target.y,
        },
      };
    }

    if (weapon.kind === 'melee' || weapon.kind === 'mine' || weapon.kind === 'walker') {
      return { weaponIdx, target, facing, aimAngle: -0.28, power: 1, score: 0 };
    }

    if (weapon.kind === 'dart' || weapon.kind === 'spread') {
      const dist = Math.hypot(dx, dy);
      const tFlight = dist / weapon.maxSpeed;
      const aimDy = dy - 0.5 * grav * weapon.gravityFactor * tFlight * tFlight;
      const localAngle = Math.atan2(aimDy, Math.abs(dx));
      const fuzz = (Math.random() - 0.5) * prof.dartJitter;
      return {
        weaponIdx,
        target,
        facing,
        aimAngle: Math.max(-1.4, Math.min(1.25, localAngle + fuzz)),
        power: 1,
        score: 0,
      };
    }

    const perceivedWind = this.scene.wind * prof.windReadFactor;
    let bestAngle = -0.65;
    let bestPower = 0.52;
    let bestScore = Infinity;

    const angles =
      this.difficulty === 'easy'
        ? [-1.2, -0.82, -0.46, -0.14]
        : [-1.38, -1.18, -0.98, -0.78, -0.58, -0.38, -0.18, 0.05];
    const powers =
      this.difficulty === 'easy'
        ? [0.22, 0.45, 0.72, 0.92]
        : [0.12, 0.22, 0.34, 0.48, 0.62, 0.78, 0.94];

    for (const ang of angles) {
      for (const pwr of powers) {
        const hit = this._simulateShot(scrap, weapon, facing, ang, pwr, perceivedWind, target);
        const sc = this._scoreTrajectory(scrap, weapon, hit, target);
        if (sc < bestScore) {
          bestScore = sc;
          bestAngle = ang;
          bestPower = pwr;
        }
      }
    }

    if (prof.refineSearch) {
      const stepA = prof.deepRefine ? 0.025 : 0.05;
      const stepP = prof.deepRefine ? 0.022 : 0.04;
      for (let da = -0.12; da <= 0.12; da += stepA) {
        for (let dp = -0.09; dp <= 0.09; dp += stepP) {
          const ang = Math.max(-1.42, Math.min(1.2, bestAngle + da));
          const pwr = Math.max(0.08, Math.min(1.0, bestPower + dp));
          const hit = this._simulateShot(scrap, weapon, facing, ang, pwr, perceivedWind, target);
          const sc = this._scoreTrajectory(scrap, weapon, hit, target);
          if (sc < bestScore) {
            bestScore = sc;
            bestAngle = ang;
            bestPower = pwr;
          }
        }
      }
    }

    const angleJitter = (Math.random() - 0.5) * prof.angleJitter;
    const powerJitter = (Math.random() - 0.5) * prof.powerJitter;

    return {
      weaponIdx,
      target,
      facing,
      aimAngle: Math.max(-1.42, Math.min(1.2, bestAngle + angleJitter)),
      power: Math.max(0.08, Math.min(0.98, bestPower + powerJitter)),
      score: bestScore,
    };
  }

  _simulateShot(scrap, weapon, facing, localAngle, power, wind, target) {
    const worldAngle = facing === 1 ? localAngle : Math.PI - localAngle;
    const speed = computeChargedWeaponSpeed(weapon, power);
    const boomAccel =
      weapon.kind === 'boomerang' ? computeBoomerangAccel(worldAngle, facing, power) : 0;

    // Match WeaponSystem._resolveMuzzleSpawn: reject non-bouncing shots obstructed right at the muzzle
    const terrain = this.scene.terrainPhysics;
    if (terrain && !weapon.bounces) {
      const cos = Math.cos(worldAngle);
      const sin = Math.sin(worldAngle);
      for (let r = 8; r <= 24; r += 8) {
        if (terrain.isSolid(scrap.centerX + cos * r, scrap.centerY + sin * r)) {
          return {
            x: scrap.centerX + cos * r,
            y: scrap.centerY + sin * r,
            vx: 0,
            vy: 0,
            minDist: 9999,
            endDist: 9999,
            hitTerrain: true,
            hitWater: false,
            directHit: false,
            earlyBlocked: true,
          };
        }
      }
    }

    return this.scene.physicsWorld.simulateTrajectory({
      x: scrap.centerX + Math.cos(worldAngle) * 24,
      y: scrap.centerY + Math.sin(worldAngle) * 24,
      vx: Math.cos(worldAngle) * speed,
      vy: Math.sin(worldAngle) * speed,
      windFactor: weapon.windFactor ?? 0,
      gravityFactor: weapon.gravityFactor ?? 1,
      wind,
      accelX: boomAccel,
      bounces: !!weapon.bounces,
      restitution: weapon.restitution ?? 0.55,
      fuse: weapon.fuse,
      maxTime: weapon.fuse ? weapon.fuse : 5.6,
      dt: 0.035,
      targetX: target.centerX,
      targetY: target.centerY,
    });
  }
}
