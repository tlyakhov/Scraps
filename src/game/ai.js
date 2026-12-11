import { GRAVITY, WATER_Y, WORLD_W } from './constants.js';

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
  },
  hard: {
    id: 'hard',
    label: 'Hard',
    angleJitter: 0.024,
    powerJitter: 0.028,
    dartJitter: 0.018,
    airstrikeFuzz: 16,
    windReadFactor: 1.0,
    uniqueWeaponBias: 0.82,
    refineSearch: true,
    deepRefine: true,
    targetNoise: 15,
  },
};

/**
 * Pure functional artillery AI controller with 3 skill levels (Easy, Medium, Hard).
 */
export class AIController {
  constructor(scene, difficulty = 'medium') {
    this.scene = scene;
    this.setDifficulty(difficulty);
    this.state = 'IDLE';
    this.timer = 0;
    this.plan = null;
    this.scrap = null;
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
  }

  cancel() {
    this.state = 'IDLE';
    this.scrap = null;
    this.plan = null;
  }

  update(dt) {
    if (this.state === 'IDLE' || this.state === 'DONE' || !this.scrap || !this.scrap.alive) {
      return;
    }

    const s = this.scrap;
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
      const wy = this.scene.waterY || WATER_Y;
      this.timer -= dt;
      const moved = s.walk(this.plan.walkDir, dt, terrain);
      const aheadY = terrain.findTopGroundY(s.x + this.plan.walkDir * 24);
      if (!moved || aheadY === null || aheadY > wy - 35 || this.timer <= 0) {
        this.plan = this._solveForWeapon(s, this.plan.weaponIdx, this.plan.target);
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
    const nearLeftWater =
      terrain.findTopGroundY(scrap.x - 32) === null ||
      terrain.findTopGroundY(scrap.x - 32) > wy - 40;
    const nearRightWater =
      terrain.findTopGroundY(scrap.x + 32) === null ||
      terrain.findTopGroundY(scrap.x + 32) > wy - 40;
    if (nearLeftWater && !nearRightWater) {
      walkDir = 1;
      walkDuration = 0.7;
    } else if (nearRightWater && !nearLeftWater) {
      walkDir = -1;
      walkDuration = 0.7;
    } else if (Math.random() < 0.45) {
      walkDir = Math.random() < 0.7 ? facing : -facing;
      walkDuration = 0.45 + Math.random() * 0.65;
    }

    const availableIdx = scrap.weapons
      .map((w, i) => ({ w, i }))
      .filter(({ w }) => w.ammo > 0);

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

    const solved = this._solveForWeapon(scrap, chosenIdx, bestTarget);
    return { ...solved, walkDir, walkDuration };
  }

  _hasLineOfSight(from, to) {
    const terrain = this.scene.terrainPhysics;
    const x0 = from.centerX;
    const y0 = from.centerY;
    const x1 = to.centerX;
    const y1 = to.centerY;
    const dist = Math.hypot(x1 - x0, y1 - y0);
    const steps = Math.ceil(dist / 8);
    for (let i = 2; i < steps - 1; i++) {
      const t = i / steps;
      if (terrain.isSolid(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t)) return false;
    }
    return true;
  }

  _solveForWeapon(scrap, weaponIdx, target) {
    const prof = this.profile;
    const weapon = scrap.weapons[weaponIdx];
    const dx = target.centerX - scrap.centerX;
    const dy = target.centerY - scrap.centerY;
    const facing = dx >= 0 ? 1 : -1;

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
        targetPoint: {
          x: Math.max(140, Math.min(W - 140, target.x + fuzz)),
          y: target.y,
        },
      };
    }

    if (weapon.kind === 'melee' || weapon.kind === 'mine' || weapon.kind === 'walker') {
      return { weaponIdx, target, facing, aimAngle: -0.28, power: 1 };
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
      };
    }

    const perceivedWind = this.scene.wind * prof.windReadFactor;
    let bestAngle = -0.65;
    let bestPower = 0.62;
    let bestDist = Infinity;

    const angles =
      this.difficulty === 'easy'
        ? [-1.1, -0.75, -0.42, -0.1]
        : [-1.25, -1.05, -0.85, -0.68, -0.5, -0.32, -0.15, 0.05];
    const powers =
      this.difficulty === 'easy'
        ? [0.35, 0.58, 0.82]
        : [0.25, 0.4, 0.55, 0.7, 0.85, 0.98];

    for (const ang of angles) {
      for (const pwr of powers) {
        const hit = this._simulateShot(scrap, weapon, facing, ang, pwr, perceivedWind, target);
        if (hit.minDist < bestDist) {
          bestDist = hit.minDist;
          bestAngle = ang;
          bestPower = pwr;
        }
      }
    }

    if (prof.refineSearch) {
      const stepA = prof.deepRefine ? 0.025 : 0.05;
      const stepP = prof.deepRefine ? 0.025 : 0.04;
      for (let da = -0.1; da <= 0.1; da += stepA) {
        for (let dp = -0.08; dp <= 0.08; dp += stepP) {
          const ang = Math.max(-1.42, Math.min(1.2, bestAngle + da));
          const pwr = Math.max(0.12, Math.min(1.0, bestPower + dp));
          const hit = this._simulateShot(scrap, weapon, facing, ang, pwr, perceivedWind, target);
          if (hit.minDist < bestDist) {
            bestDist = hit.minDist;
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
      power: Math.max(0.14, Math.min(0.98, bestPower + powerJitter)),
    };
  }

  _simulateShot(scrap, weapon, facing, localAngle, power, wind, target) {
    const terrain = this.scene.terrainPhysics;
    const worldAngle = facing === 1 ? localAngle : Math.PI - localAngle;
    const speed = weapon.minSpeed + (weapon.maxSpeed - weapon.minSpeed) * power;
    let x = scrap.centerX + Math.cos(worldAngle) * 24;
    let y = scrap.centerY + Math.sin(worldAngle) * 24;
    let vx = Math.cos(worldAngle) * speed;
    let vy = Math.sin(worldAngle) * speed;

    const windF = weapon.windFactor ?? 0;
    const gravF = weapon.gravityFactor ?? 1;
    const boomAccel =
      weapon.kind === 'boomerang' ? -Math.sign(Math.cos(worldAngle) || facing) * 390 : 0;

    const maxTime = weapon.fuse ? weapon.fuse : 4.8;
    const dt = 0.035;
    let minDist = Infinity;

    const W = this.scene.worldW || WORLD_W;
    const wy = this.scene.waterY || WATER_Y;
    const grav = this.scene.gravity ?? GRAVITY;
    for (let t = 0; t < maxTime; t += dt) {
      vx += (wind * windF + boomAccel) * dt;
      vy += grav * gravF * dt;
      x += vx * dt;
      y += vy * dt;

      const d = Math.hypot(x - target.centerX, y - target.centerY);
      if (d < minDist) minDist = d;

      if (t < 0.25 && terrain.isSolid(x, y) && !weapon.bounces) {
        return { minDist: 9999 };
      }

      if (x < 0 || x > W || y > wy) break;
      if (y > 0 && terrain.isSolid(x, y)) {
        if (weapon.bounces) {
          const n = terrain.getSurfaceNormal(x, y);
          const dot = vx * n.x + vy * n.y;
          if (dot < 0) {
            const rest = weapon.restitution ?? 0.55;
            vx = (vx - 2 * dot * n.x) * rest * 0.88;
            vy = (vy - 2 * dot * n.y) * rest;
          }
          x += n.x * 3;
          y += n.y * 3;
        } else {
          return { minDist: Math.min(minDist, d) };
        }
      }
    }
    if (weapon.fuse) {
      return { minDist: Math.hypot(x - target.centerX, y - target.centerY) };
    }
    return { minDist };
  }
}
