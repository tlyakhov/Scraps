'use strict';

import {
  GRAVITY,
  WATER_Y,
  WORLD_W,
  COMBAT_CONFIG,
  UTILITY_CONFIG,
  computeChargedWeaponSpeed,
  computeBoomerangAccel,
  computeShovelDigSteps,
} from './constants.js';

export const AI_PLANNER_CONFIG = Object.freeze({
  HORIZON_TURNS: 3,
  SELF_BLAST_PENALTY_BASE: 3600,
  ALLY_BLAST_PENALTY_BASE: 1800,
  UNSAFE_SHOT_THRESHOLD: 2200,
  RETREAT_SAFE_WALK_MAX_SEC: 2.0,
  MAX_TARGETS_TO_EVAL: 3,
  KILL_BONUS_VALUE: 115,
  DROWN_POTENTIAL_BONUS: 90,
  HIGH_GROUND_BONUS_PER_100PX: 18,
  WATER_DANGER_DIST_PX: 155,
  WATER_ESCAPE_BONUS: 95,
  BARRIER_THREAT_REDUCTION: 0.62,
  SHOVEL_CORRIDOR_BONUS: 52,
  GRAPPLE_VANTAGE_BONUS: 46,
  AMMO_CONSERVATION_WEIGHT: 5.5,
  MULTI_SHOT_SECOND_FACTOR: 0.85,
  CLUSTER_EFFECTIVE_HITS: 1.9,
  NAPALM_EFFECTIVE_HITS: 1.75,
  SPREAD_EFFECTIVE_HITS: 2.25,
  AIRSTRIKE_EFFECTIVE_HITS: 2.0,
});

export const AI_DIFFICULTY_PROFILES = {
  easy: {
    id: 'easy',
    label: 'Easy',
    angleJitter: 0.24,
    powerJitter: 0.25,
    dartJitter: 0.26,
    airstrikeFuzz: 125,
    windReadFactor: 0.35,
    uniqueWeaponBias: 0.35,
    refineSearch: false,
    targetNoise: 160,
    planNoise: 95,
    selfSafetyWeight: 0.5,
    allySafetyWeight: 0.3,
    wanderChance: 0.48,
    lookaheadGamma2: 0.1,
    lookaheadGamma3: 0.05,
    utilityScale: 0.35,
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
    planNoise: 20,
    selfSafetyWeight: 1.0,
    allySafetyWeight: 0.85,
    wanderChance: 0.32,
    lookaheadGamma2: 0.52,
    lookaheadGamma3: 0.34,
    utilityScale: 0.88,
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
    planNoise: 4,
    selfSafetyWeight: 1.25,
    allySafetyWeight: 1.0,
    wanderChance: 0.18,
    lookaheadGamma2: 0.72,
    lookaheadGamma3: 0.52,
    utilityScale: 1.08,
  },
};

/**
 * Multi-turn artillery AI controller with 3-turn lookahead planning (`HORIZON_TURNS = 3`)
 * across ALL available offensive weapons and utility tools (Paper Shovel, Grappling Hook,
 * Wooden Barrier, Paper Slingshot, Rockets, Grenades, and every species' unique arsenal).
 *
 * For each candidate Turn-1 action, projects:
 *   Turn 1: Immediate expected damage, kills, water-knockouts, self/ally safety, & hazard escape
 *   Turn 2: Simulated enemy counter-attack threat (mitigated by kills, barriers, cover & elevation)
 *   Turn 3: Projected follow-up damage & finishability unlocked by tunnels, grapples, or positioning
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
    this.timer = this.scene?._multiShotActive ? 0.35 : 0.72;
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
   * Plans a safe retreat walk (away from freshly dropped mines or nearby enemies)
   * without stepping off ledges into the water.
   */
  startRetreat(scrap) {
    this.scrap = scrap;
    this._retreatDir = 0;
    this._retreatWalkTimer = 0;
    if (!scrap || !scrap.alive) return;

    const terrain = this.scene.terrainPhysics;
    if (!terrain) return;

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
      this._retreatWalkTimer = bestMineDist < 150 ? AI_PLANNER_CONFIG.RETREAT_SAFE_WALK_MAX_SEC : 1.1;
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

    const nearY = terrain.findGroundNear ? terrain.findGroundNear(nextX, scrap.y, 26, 76) : null;
    if (nearY !== null) {
      return nearY < wy - 42;
    }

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

    switch (this.state) {
      case 'THINK': {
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

          if (this.plan.walkDuration > 0.05 && !this.scene._multiShotActive) {
            this.state = 'MOVE';
            this.timer = this.plan.walkDuration;
          } else {
            this.state = 'AIM';
            this.timer = this.scene._multiShotActive ? 0.42 : 0.78;
          }
        }
        return;
      }

      case 'MOVE': {
        this.timer -= dt;
        const safeAhead = this._isWalkStepSafe(s, this.plan.walkDir, terrain, 26);
        const moved = safeAhead ? s.walk(this.plan.walkDir, dt, terrain) : false;
        const stillSafe = moved && this._isWalkStepSafe(s, this.plan.walkDir, terrain, 24);
        if (!moved || !stillSafe || this.timer <= 0) {
          // Re-solve from the post-walk position cleanly
          this.plan = this._reSolveAfterMove(s, this.plan);
          s.selectWeapon(this.plan.weaponIdx, true);
          s.facing = this.plan.facing;
          this.state = 'AIM';
          this.timer = 0.72;
        }
        return;
      }

      case 'AIM': {
        s.facing = this.plan.facing;
        const diff = this.plan.aimAngle - s.aimAngle;
        const step = Math.sign(diff) * Math.min(Math.abs(diff), dt * 2.4);
        s.aimAngle += step;
        this.timer -= dt;

        if (Math.abs(diff) < 0.03 && this.timer <= 0) {
          const w = s.getSelectedWeapon();
          if (w && (w.instantFire || w.targetMap)) {
            this.state = 'DONE';
            const fired = this.scene.fireActiveWeapon(1.0, this.plan.targetPoint || null);
            if (fired === false) {
              // If a targetMap placement (e.g. barrier) became invalid after settling, immediately fire a safe fallback!
              this._fireEmergencyFallback(s);
            }
          } else {
            s.isCharging = true;
            s.chargeRatio = 0.05;
            this.state = 'CHARGE';
          }
        }
        return;
      }

      case 'CHARGE': {
        s.chargeRatio = Math.min(1, s.chargeRatio + dt * 0.85);
        if (s.chargeRatio >= this.plan.power) {
          const finalPower = s.chargeRatio;
          s.isCharging = false;
          s.chargeRatio = 0;
          this.state = 'DONE';
          const fired = this.scene.fireActiveWeapon(finalPower, null);
          if (fired === false) {
            this._fireEmergencyFallback(s);
          }
        }
        return;
      }

      default:
        return;
    }
  }

  _fireEmergencyFallback(scrap) {
    const enemies = (this.scene.scraps || []).filter((o) => o.alive && o.teamId !== scrap.teamId);
    if (!enemies.length) {
      this.scene.endTurnEarly();
      return;
    }
    const target = enemies[0];
    const fallbackIdx = scrap.weapons.findIndex((w) => !w.utility && w.ammo > 0);
    if (fallbackIdx < 0) {
      this.scene.endTurnEarly();
      return;
    }
    const sol = this._solveForWeapon(scrap, fallbackIdx, target);
    scrap.selectWeapon(fallbackIdx, true);
    scrap.facing = sol.facing;
    scrap.aimAngle = sol.aimAngle;
    this.scene.fireActiveWeapon(sol.power || 0.65, sol.targetPoint || null);
  }

  _reSolveAfterMove(scrap, prevPlan) {
    const w = scrap.weapons[prevPlan.weaponIdx];
    if (!w || w.ammo <= 0) {
      return this._buildPlan(scrap) || prevPlan;
    }
    if (w.utility) {
      const replanned = this._buildPlan(scrap);
      return replanned || prevPlan;
    }
    const solved = this._solveBestSafeShot(scrap, prevPlan.weaponIdx, prevPlan.target);
    return {
      ...solved,
      walkDir: prevPlan.walkDir,
      walkDuration: 0,
      horizonTurns: prevPlan.horizonTurns || AI_PLANNER_CONFIG.HORIZON_TURNS,
      lookahead: prevPlan.lookahead || null,
    };
  }

  _isAirstrikeSafeForAllies(scrap, target) {
    const friends = (this.scene.scraps || []).filter((o) => o.alive && o.teamId === scrap.teamId);
    for (let i = 0; i < friends.length; i++) {
      if (Math.abs(friends[i].x - target.x) < 145) return false;
    }
    return true;
  }

  _hasLineOfSight(from, to) {
    return this._hasLineOfSightBetween(
      from.centerX ?? from.x,
      from.centerY ?? (from.y - 23),
      to.centerX ?? to.x,
      to.centerY ?? (to.y - 23)
    );
  }

  _hasLineOfSightBetween(x1, y1, x2, y2) {
    if (this.scene.physicsWorld) {
      const ray = this.scene.physicsWorld.raycastTerrain(x1, y1, x2, y2, 8);
      return !ray.hit;
    }
    const terrain = this.scene.terrainPhysics;
    if (!terrain) return true;
    const dist = Math.hypot(x2 - x1, y2 - y1);
    const steps = Math.max(1, Math.ceil(dist / 12));
    for (let i = 1; i < steps; i++) {
      const t = i / steps;
      if (terrain.isSolid(x1 + (x2 - x1) * t, y1 + (y2 - y1) * t)) return false;
    }
    return true;
  }

  /**
   * Builds a 3-turn tactical plan (`HORIZON_TURNS = 3`), evaluating ALL available
   * offensive weapons (including Slingshot & species uniques) and ALL utility tools
   * (Paper Shovel, Grappling Hook, Wooden Barrier) against top enemy targets.
   */
  _buildPlan(scrap) {
    const enemies = (this.scene.scraps || []).filter((o) => o.alive && o.teamId !== scrap.teamId);
    if (!enemies.length) return null;

    const prof = this.profile;
    const terrain = this.scene.terrainPhysics;
    const wy = this.scene.waterY || WATER_Y;

    // Rank enemy targets by kill urgency, proximity, and water vulnerability
    const rankedEnemies = enemies
      .map((e) => {
        const dist = Math.hypot(e.x - scrap.x, e.y - scrap.y);
        const hpBonus = ((e.maxHp || 100) - e.hp) * (this.difficulty === 'hard' ? 2.2 : 1.35);
        const waterBonus = e.y > wy - 140 ? (this.difficulty === 'hard' ? 125 : 65) : 0;
        const losBonus = this._hasLineOfSight(scrap, e) ? 45 : 0;
        const priority =
          950 - dist * 0.45 + hpBonus + waterBonus + losBonus + Math.random() * prof.targetNoise;
        return { enemy: e, dist, priority };
      })
      .sort((a, b) => b.priority - a.priority);

    const bestTarget = rankedEnemies[0].enemy;

    // Multi-shot continuation (Shot 2 of Slingshot or Sniper Dart): keep locked weapon, pick best target!
    if (this.scene._multiShotActive) {
      const lockedIdx = scrap.selectedWeaponIndex;
      const lockedWeapon = scrap.weapons[lockedIdx];
      if (lockedWeapon && (lockedWeapon.ammo > 0 || lockedWeapon.ammo === Infinity || this.scene.shotsRemainingThisTurn > 0)) {
        const chosenTarget =
          rankedEnemies.find((r) => this._hasLineOfSight(scrap, r.enemy))?.enemy || bestTarget;
        const sol = this._solveForWeapon(scrap, lockedIdx, chosenTarget);
        const lookahead = this._evaluateThreeTurnPlan(scrap, lockedWeapon, sol, chosenTarget, enemies);
        return {
          ...sol,
          walkDir: sol.facing,
          walkDuration: 0,
          horizonTurns: AI_PLANNER_CONFIG.HORIZON_TURNS,
          lookahead,
        };
      }
    }

    // Decide safe pre-shot movement (always step away from an immediate cliff drop-off!)
    const dx = bestTarget.x - scrap.x;
    const primaryFacing = dx >= 0 ? 1 : -1;
    let walkDir = primaryFacing;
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
      const candDir = Math.random() < 0.7 ? primaryFacing : -primaryFacing;
      if (this._isWalkStepSafe(scrap, candDir, terrain, 34)) {
        walkDir = candDir;
        walkDuration = 0.35 + Math.random() * 0.48;
      }
    }

    // Generate candidate Turn-1 actions across ALL available offensive weapons + ALL 3 utility tools
    const candidates = [];
    const evalTargets = rankedEnemies.slice(0, AI_PLANNER_CONFIG.MAX_TARGETS_TO_EVAL);

    // 1. Offensive weapon candidates
    for (let wIdx = 0; wIdx < scrap.weapons.length; wIdx++) {
      const w = scrap.weapons[wIdx];
      if (!w || w.ammo <= 0 || w.utility) continue;

      for (let ti = 0; ti < evalTargets.length; ti++) {
        const { enemy: target, dist } = evalTargets[ti];
        // Fast applicability filters so we don't waste cycles on impossible weapon/range combos
        if (w.kind === 'melee' && dist > (w.range || 64) + 12) continue;
        if (w.kind === 'mine' && (dist > 88 || this.difficulty === 'easy')) continue;
        if (w.kind === 'airstrike' && (dist < 180 || !this._isAirstrikeSafeForAllies(scrap, target))) {
          continue;
        }
        if (w.kind === 'walker' && (dist < 85 || dist > 420 || Math.abs(target.y - scrap.y) > 105)) {
          continue;
        }
        if (w.kind === 'spread' && (dist > 420 || !this._hasLineOfSight(scrap, target))) continue;
        if (w.kind === 'dart') {
          const maxLosRange = w.gravityFactor === 0 ? Infinity : 950;
          if (dist > maxLosRange || !this._hasLineOfSight(scrap, target)) continue;
        }

        // For ballistic grid search, evaluate on primary target (instant-fire/airstrike/slingshot scan all top targets!)
        const isBallistic =
          !w.instantFire && !w.targetMap && w.kind !== 'melee' && w.kind !== 'mine' && w.kind !== 'walker';
        if (isBallistic && ti > 0) continue;

        // Solve coarse trajectory (we deep-refine only the final winner for blazing speed!)
        const sol = this._solveForWeapon(scrap, wIdx, target, null, true);
        if (isBallistic && (sol.score ?? 0) >= AI_PLANNER_CONFIG.UNSAFE_SHOT_THRESHOLD) {
          // Try opposite-facing lob out of a cave if direct side is blocked
          const altSol = this._solveForWeapon(scrap, wIdx, target, -(sol.facing || 1), true);
          const pick = (altSol.score ?? Infinity) < (sol.score ?? Infinity) ? altSol : sol;
          const lookahead = this._evaluateThreeTurnPlan(scrap, w, pick, target, enemies);
          candidates.push({ weaponIdx: wIdx, weapon: w, target, sol: pick, lookahead });
        } else {
          const lookahead = this._evaluateThreeTurnPlan(scrap, w, sol, target, enemies);
          candidates.push({ weaponIdx: wIdx, weapon: w, target, sol, lookahead });
        }
      }
    }

    // Track best purely offensive Turn-1 immediate value to inform utility tradeoffs
    let bestOffenseT1 = -Infinity;
    for (let i = 0; i < candidates.length; i++) {
      if (candidates[i].lookahead.turn1Value > bestOffenseT1) {
        bestOffenseT1 = candidates[i].lookahead.turn1Value;
      }
    }

    // 2. Utility tool candidates (Paper Shovel, Grappling Hook, Wooden Barrier) — planned 3 turns ahead!
    const shovelIdx = scrap.weapons.findIndex((w) => w.kind === 'shovel' && w.ammo > 0);
    if (shovelIdx >= 0) {
      const shovelCand = this._planShovelCandidate(scrap, shovelIdx, bestTarget, enemies, bestOffenseT1);
      if (shovelCand) candidates.push(shovelCand);
    }

    const grappleIdx = scrap.weapons.findIndex((w) => w.kind === 'grapple' && w.ammo > 0);
    if (grappleIdx >= 0) {
      const grappleCand = this._planGrappleCandidate(scrap, grappleIdx, bestTarget, enemies, bestOffenseT1);
      if (grappleCand) candidates.push(grappleCand);
    }

    const barrierIdx = scrap.weapons.findIndex((w) => w.kind === 'barrier' && w.ammo > 0);
    if (barrierIdx >= 0) {
      const barrierCand = this._planBarrierCandidate(scrap, barrierIdx, bestTarget, enemies, bestOffenseT1);
      if (barrierCand) candidates.push(barrierCand);
    }

    // Pick highest 3-turn net value candidate (with slight difficulty-scaled decision noise)
    if (!candidates.length) {
      const fallback = this._solveBestSafeShot(scrap, 0, bestTarget);
      return {
        ...fallback,
        walkDir,
        walkDuration,
        horizonTurns: AI_PLANNER_CONFIG.HORIZON_TURNS,
        lookahead: {
          turn1Value: 0,
          turn2CounterThreat: 0,
          turn3FollowUp: 0,
          totalValue: 0,
          strategy: 'fallback_shot',
        },
      };
    }

    let winner = candidates[0];
    let winnerScore = -Infinity;
    for (let i = 0; i < candidates.length; i++) {
      const c = candidates[i];
      const uniqueNudge = !c.weapon.shared && !c.weapon.utility ? prof.uniqueWeaponBias * 8 : 0;
      const noise = (Math.random() - 0.5) * prof.planNoise;
      const total = c.lookahead.totalValue + uniqueNudge + noise;
      if (total > winnerScore) {
        winnerScore = total;
        winner = c;
      }
    }

    // Perform full precision ballistic refinement on the winning offensive candidate
    let finalSol = winner.sol;
    if (
      !winner.weapon.utility &&
      !winner.weapon.instantFire &&
      !winner.weapon.targetMap &&
      winner.weapon.kind !== 'melee' &&
      winner.weapon.kind !== 'mine' &&
      winner.weapon.kind !== 'walker'
    ) {
      finalSol = this._solveForWeapon(scrap, winner.weaponIdx, winner.target, winner.sol.facing, false);
    }

    // Skip random wander walk if winner is a precision utility setup or melee/mine strike
    const skipWalk =
      winner.weapon.utility ||
      winner.weapon.kind === 'melee' ||
      winner.weapon.kind === 'mine';
    return {
      ...finalSol,
      walkDir,
      walkDuration: skipWalk && leftSafe && rightSafe ? 0 : walkDuration,
      horizonTurns: AI_PLANNER_CONFIG.HORIZON_TURNS,
      lookahead: winner.lookahead,
    };
  }

  /**
   * 3-Turn Lookahead Evaluator (`HORIZON_TURNS = 3`):
   *   Turn 1: Expected net immediate damage, kills, water knockouts, & self/ally risk
   *   Turn 2: Worst-case expected enemy counter-attack threat on our team next turn
   *   Turn 3: Follow-up tactical advantage & finishability on our subsequent turn
   */
  _evaluateThreeTurnPlan(scrap, weapon, sol, target, enemies) {
    const prof = this.profile;
    const wy = this.scene.waterY || WATER_Y;
    const targetHp = target.hp || 100;

    // --- TURN 1: Immediate combat outcome ---
    let expectedDmg = 0;
    let selfRisk = 0;
    let allyRisk = 0;
    let multiHitBonus = 0;
    let drownBonus = 0;

    switch (weapon.kind) {
      case 'melee': {
        const dist = Math.hypot(target.centerX - scrap.centerX, target.centerY - scrap.centerY);
        expectedDmg = dist <= (weapon.range || 64) + 10 ? weapon.damage : 0;
        if (expectedDmg > 0 && target.y > wy - 190) {
          drownBonus = AI_PLANNER_CONFIG.DROWN_POTENTIAL_BONUS * 1.15;
        }
        break;
      }
      case 'mine': {
        const dist = Math.hypot(target.centerX - scrap.centerX, target.centerY - scrap.centerY);
        expectedDmg = dist <= 88 ? weapon.damage * 0.92 : 0;
        if (target.y > wy - 180) drownBonus = AI_PLANNER_CONFIG.DROWN_POTENTIAL_BONUS * 0.7;
        break;
      }
      case 'walker': {
        const dist = Math.hypot(target.centerX - scrap.centerX, target.centerY - scrap.centerY);
        expectedDmg = dist >= 85 && dist <= 400 ? weapon.damage * 0.78 : 0;
        break;
      }
      case 'airstrike': {
        expectedDmg = weapon.damage * AI_PLANNER_CONFIG.AIRSTRIKE_EFFECTIVE_HITS;
        for (const other of enemies) {
          if (other !== target && Math.abs(other.x - target.x) < 160) {
            multiHitBonus += weapon.damage * 0.9;
          }
        }
        break;
      }
      case 'dart': {
        // 2-shot precision weapons (Slingshot & Sniper Dart): value BOTH shots cleanly!
        const shots = this.scene._multiShotActive ? 1 : weapon.shotsPerTurn || 2;
        const singleDmg = weapon.damage * (weapon.gravityFactor === 0 ? 0.96 : 0.93);
        expectedDmg =
          shots > 1
            ? singleDmg * (1 + AI_PLANNER_CONFIG.MULTI_SHOT_SECOND_FACTOR)
            : singleDmg;
        // Close-range self-splash check for slingshot/sniper
        const dist = Math.hypot(target.centerX - scrap.centerX, target.centerY - scrap.centerY);
        const dangerR = (weapon.blastRadius || 32) + COMBAT_CONFIG.BLAST_SCRAP_RADIUS_PAD_PX;
        if (dist < dangerR) {
          selfRisk = weapon.damage * 1.4 * prof.selfSafetyWeight;
        }
        if (target.y > wy - 140) drownBonus = AI_PLANNER_CONFIG.DROWN_POTENTIAL_BONUS * 0.45;
        break;
      }
      case 'spread': {
        const dist = Math.hypot(target.centerX - scrap.centerX, target.centerY - scrap.centerY);
        const hitMult = dist < 210 ? 2.5 : AI_PLANNER_CONFIG.SPREAD_EFFECTIVE_HITS;
        expectedDmg = weapon.damage * hitMult;
        if (dist < 48) selfRisk = weapon.damage * 1.2 * prof.selfSafetyWeight;
        break;
      }
      default: {
        // Ballistic projectile / cluster / geyser / boomerang / napalm
        const impactDist = sol.impactDist ?? sol.score ?? 999;
        const blastR = weapon.blastRadius || 60;
        const effectiveR = blastR + COMBAT_CONFIG.BLAST_SCRAP_RADIUS_PAD_PX;
        if ((sol.score ?? 0) >= AI_PLANNER_CONFIG.UNSAFE_SHOT_THRESHOLD) {
          selfRisk = 220 * prof.selfSafetyWeight;
          expectedDmg = 0;
        } else if (impactDist < effectiveR) {
          const falloff = Math.max(0.28, 1 - (impactDist / effectiveR) * 0.72);
          let baseDmg = weapon.damage;
          if (weapon.kind === 'cluster') baseDmg = weapon.damage * AI_PLANNER_CONFIG.CLUSTER_EFFECTIVE_HITS;
          else if (weapon.kind === 'napalm') baseDmg = weapon.damage * AI_PLANNER_CONFIG.NAPALM_EFFECTIVE_HITS;
          expectedDmg = baseDmg * falloff;

          if (target.y > wy - 175 && (weapon.knockback || 450) >= 480) {
            drownBonus = AI_PLANNER_CONFIG.DROWN_POTENTIAL_BONUS * falloff;
          }
          if (sol.hitX !== undefined && sol.hitY !== undefined) {
            for (const other of enemies) {
              if (other === target) continue;
              const od = Math.hypot(sol.hitX - other.centerX, sol.hitY - other.centerY);
              if (od < effectiveR) {
                multiHitBonus += weapon.damage * (1 - (od / effectiveR) * 0.65);
              }
            }
          }
        } else {
          // Near-miss partial credit so AI prefers getting close over throwing wildly
          expectedDmg = Math.max(0, 18 - (impactDist - effectiveR) * 0.08);
        }
        break;
      }
    }

    const projectedTargetHp = Math.max(0, targetHp - expectedDmg);
    const killsTarget = expectedDmg >= targetHp * 0.92 && expectedDmg > 0;
    const killBonus = killsTarget ? AI_PLANNER_CONFIG.KILL_BONUS_VALUE : 0;

    // Smart ammo conservation: don't blow a scarce 1-ammo nuke on a low-HP scrap when infinite ammo kills cleanly
    const ammoCost =
      weapon.ammo === Infinity
        ? 0
        : AI_PLANNER_CONFIG.AMMO_CONSERVATION_WEIGHT * (weapon.ammo <= 1 ? 2.2 : 1.0) *
          (killsTarget && targetHp < 34 ? 2.4 : 1.0);

    const turn1Value =
      expectedDmg * 1.65 + killBonus + drownBonus + multiHitBonus - selfRisk - allyRisk - ammoCost;

    // --- TURN 2: Simulated enemy counter-attack threat ---
    const turn2CounterThreat = this._estimateEnemyCounterThreat(scrap, enemies, {
      killedEnemy: killsTarget ? target : null,
      posX: scrap.centerX,
      posY: scrap.centerY,
      hasNewBarrier: false,
    });

    // --- TURN 3: Projected follow-up opportunity on our next turn ---
    let turn3FollowUp = 0;
    if (killsTarget) {
      // Eliminating a threat lets our next Scrap focus-fire remaining foes cleanly
      turn3FollowUp = 36;
    } else if (projectedTargetHp > 0 && projectedTargetHp <= 46) {
      // Target enters 1-turn Slingshot/Rocket kill range on Turn 3!
      turn3FollowUp = 28 + (46 - projectedTargetHp) * 0.5;
    }
    if (this._hasLineOfSight(scrap, target)) {
      turn3FollowUp += 12;
    }

    const totalValue =
      turn1Value -
      prof.lookaheadGamma2 * turn2CounterThreat +
      prof.lookaheadGamma3 * turn3FollowUp;

    return {
      turn1Value: Number(turn1Value.toFixed(1)),
      turn2CounterThreat: Number(turn2CounterThreat.toFixed(1)),
      turn3FollowUp: Number(turn3FollowUp.toFixed(1)),
      totalValue: Number(totalValue.toFixed(1)),
      strategy: killsTarget ? 'focus_kill' : 'offense',
    };
  }

  /**
   * Estimates the enemy team's best counter-attack damage & knockout threat on Turn 2
   * given our projected position, living enemies, and any newly built barrier cover.
   */
  _estimateEnemyCounterThreat(scrap, enemies, state) {
    const wy = this.scene.waterY || WATER_Y;
    let maxThreat = 0;
    const sx = state.posX;
    const sy = state.posY;
    const nearWater = sy > wy - AI_PLANNER_CONFIG.WATER_DANGER_DIST_PX;
    const hpRatio = (scrap.hp || 100) / (scrap.maxHp || 100);

    for (let i = 0; i < enemies.length; i++) {
      const e = enemies[i];
      if (!e.alive || e === state.killedEnemy) continue;
      const dist = Math.hypot(e.centerX - sx, e.centerY - sy);
      const hasLos = !state.hasNewBarrier && this._hasLineOfSightBetween(e.centerX, e.centerY, sx, sy);

      // Direct-LOS enemies threaten ~48 dmg via Slingshot/Sniper/Rocket; occluded enemies still threaten ~24 via arcs
      let threat = hasLos ? 48 : 22;
      if (dist < 420 && hasLos) threat += 10;
      if (e.centerY < sy - 70) threat += 8; // enemy holds high ground over us
      if (nearWater) threat += 34; // risk of getting knocked straight into the sea
      if (hpRatio <= 0.45 && threat >= (scrap.hp || 100) * 0.85) {
        threat += 38; // lethal counter-threat to our wounded Scrap!
      }
      if (threat > maxThreat) maxThreat = threat;
    }

    return state.hasNewBarrier ? maxThreat * (1 - AI_PLANNER_CONFIG.BARRIER_THREAT_REDUCTION) : maxThreat;
  }

  /**
   * Utility Planner 1: Paper Shovel (`shovel`)
   * Evaluates digging a charged tunnel toward an occluded enemy or upward out of a buried cavern,
   * projecting how the newly carved corridor unlocks a clean Turn-3 strike!
   */
  _planShovelCandidate(scrap, weaponIdx, target, enemies, bestOffenseT1) {
    const terrain = this.scene.terrainPhysics;
    if (!terrain) return null;
    const weapon = scrap.weapons[weaponIdx];
    const prof = this.profile;

    // Most valuable when direct line-of-sight is blocked and offensive Turn-1 shots are weak/risky
    const hasLos = this._hasLineOfSight(scrap, target);
    if (hasLos && bestOffenseT1 > 45) return null;

    const dx = target.centerX - scrap.centerX;
    const dy = target.centerY - scrap.centerY;
    const facing = dx >= 0 ? 1 : -1;
    const rawLocalAngle = Math.atan2(dy, Math.abs(dx));
    // Bias slightly upward when trapped underground so we breach toward open sky/target!
    const roofBlocked = terrain.isSolid(scrap.x, scrap.y - 68);
    const localAngle = Math.max(
      -1.15,
      Math.min(0.45, roofBlocked ? Math.min(rawLocalAngle, -0.58) : rawLocalAngle)
    );
    const worldAngle = facing === 1 ? localAngle : Math.PI - localAngle;

    // Verify there is actually solid terrain right ahead along the dig ray to carve!
    const cos = Math.cos(worldAngle);
    const sin = Math.sin(worldAngle);
    let solidHits = 0;
    let endX = scrap.centerX;
    let endY = scrap.centerY;
    const desiredPower = roofBlocked ? 0.85 : 0.72;
    const steps = computeShovelDigSteps(weapon, desiredPower);
    const maxDist = UTILITY_CONFIG.SHOVEL_DIG_START_DIST_PX + steps * UTILITY_CONFIG.SHOVEL_DIG_STEP_DIST_PX;

    for (let d = 16; d <= maxDist; d += 18) {
      const px = scrap.centerX + cos * d;
      const py = scrap.centerY + sin * d;
      if (terrain.isSolid(px, py)) {
        solidHits++;
      } else if (solidHits > 0) {
        endX = px;
        endY = py;
        break;
      }
      endX = px;
      endY = py;
    }

    if (solidHits < 1) return null;

    // Check if breaching through this rock opens Turn-3 LOS toward target or sky!
    const opensLos = this._hasLineOfSightBetween(endX, endY, target.centerX, target.centerY);
    const opensSky = !terrain.isSolid(endX, endY - 56);
    if (!opensLos && !opensSky && bestOffenseT1 > 20) return null;

    const turn1Value = (roofBlocked ? 22 : 10) * prof.utilityScale;
    const turn2CounterThreat =
      this._estimateEnemyCounterThreat(scrap, enemies, {
        killedEnemy: null,
        posX: scrap.centerX,
        posY: scrap.centerY,
        hasNewBarrier: false,
      }) * 0.72; // tunneling keeps partial cover on Turn 2
    const turn3FollowUp =
      ((opensLos ? AI_PLANNER_CONFIG.SHOVEL_CORRIDOR_BONUS + 42 : 0) +
        (opensSky ? 46 : 0) +
        (bestOffenseT1 < 15 ? 48 : 0)) *
      prof.utilityScale;

    const totalValue =
      turn1Value -
      prof.lookaheadGamma2 * turn2CounterThreat +
      prof.lookaheadGamma3 * turn3FollowUp;

    return {
      weaponIdx,
      weapon,
      target,
      sol: {
        weaponIdx,
        target,
        facing,
        aimAngle: localAngle,
        power: desiredPower,
        score: 0,
      },
      lookahead: {
        turn1Value: Number(turn1Value.toFixed(1)),
        turn2CounterThreat: Number(turn2CounterThreat.toFixed(1)),
        turn3FollowUp: Number(turn3FollowUp.toFixed(1)),
        totalValue: Number(totalValue.toFixed(1)),
        strategy: 'shovel_corridor',
      },
    };
  }

  /**
   * Utility Planner 2: Grappling Hook (`grappling_hook`)
   * Searches parabolic hook trajectories for elevated ledges / safe upper terrain,
   * valuing water escape on Turn 1, reduced threat on Turn 2, and high-ground LOS on Turn 3!
   */
  _planGrappleCandidate(scrap, weaponIdx, target, enemies, bestOffenseT1) {
    const terrain = this.scene.terrainPhysics;
    if (!terrain || !this.scene.physicsWorld) return null;
    const weapon = scrap.weapons[weaponIdx];
    const prof = this.profile;
    const wy = this.scene.waterY || WATER_Y;

    const nearWater = scrap.y > wy - AI_PLANNER_CONFIG.WATER_DANGER_DIST_PX;
    const hasLos = this._hasLineOfSight(scrap, target);
    if (!nearWater && (hasLos || bestOffenseT1 > 34)) return null;

    const targetDir = target.centerX >= scrap.centerX ? 1 : -1;
    const tryFacings = nearWater ? [targetDir, -targetDir] : [targetDir];
    const testAngles = [-1.18, -0.82, -0.52];
    const testPowers = [0.6, 0.88];

    let bestAnchor = null;
    let bestScore = -Infinity;

    for (const facing of tryFacings) {
      for (const localAng of testAngles) {
        for (const pwr of testPowers) {
          const worldAngle = facing === 1 ? localAng : Math.PI - localAng;
          const speed = computeChargedWeaponSpeed(weapon, pwr);
          const sim = this.scene.physicsWorld.simulateTrajectory({
            x: scrap.centerX + Math.cos(worldAngle) * 20,
            y: scrap.centerY + Math.sin(worldAngle) * 20,
            vx: Math.cos(worldAngle) * speed,
            vy: Math.sin(worldAngle) * speed,
            windFactor: 0,
            gravityFactor: 1.0,
            wind: 0,
            bounces: false,
            maxTime: 1.75,
            dt: 0.055,
            targetX: target.centerX,
            targetY: target.centerY,
          });

          if (!sim.hitTerrain || sim.hitWater) continue;
          const ropeLen = Math.hypot(sim.x - scrap.centerX, sim.y - scrap.centerY);
          if (ropeLen < 95 || ropeLen > (weapon.maxRopeLength || UTILITY_CONFIG.GRAPPLE_MAX_ROPE_PX) * 0.9) {
            continue;
          }
          // Anchor should lift us up noticeably AND have clear sky above the landing mantle
          const heightGain = scrap.y - sim.y;
          if (heightGain < (nearWater ? 55 : 85)) continue;
          if (sim.y > wy - 110 || sim.y < 110) continue;
          if (terrain.isSolid(sim.x, sim.y - 36) || terrain.isSolid(sim.x, sim.y - 62)) continue;

          const newLos = this._hasLineOfSightBetween(sim.x, sim.y - 24, target.centerX, target.centerY);
          const anchorScore =
            heightGain * 0.45 +
            (newLos ? 65 : 0) +
            (nearWater ? AI_PLANNER_CONFIG.WATER_ESCAPE_BONUS : 0);
          if (anchorScore > bestScore) {
            bestScore = anchorScore;
            bestAnchor = { facing, localAng, pwr, ax: sim.x, ay: sim.y, heightGain, newLos };
          }
        }
      }
    }

    if (!bestAnchor) return null;

    const turn1Value =
      ((nearWater ? AI_PLANNER_CONFIG.WATER_ESCAPE_BONUS : 12) +
        (bestAnchor.heightGain / 100) * AI_PLANNER_CONFIG.HIGH_GROUND_BONUS_PER_100PX) *
      prof.utilityScale;

    const turn2CounterThreat = this._estimateEnemyCounterThreat(scrap, enemies, {
      killedEnemy: null,
      posX: bestAnchor.ax,
      posY: bestAnchor.ay - 22,
      hasNewBarrier: false,
    });

    const turn3FollowUp =
      ((bestAnchor.newLos ? AI_PLANNER_CONFIG.GRAPPLE_VANTAGE_BONUS + 42 : 18) +
        (bestOffenseT1 < 22 ? 40 : 0)) *
      prof.utilityScale;

    const totalValue =
      turn1Value -
      prof.lookaheadGamma2 * turn2CounterThreat +
      prof.lookaheadGamma3 * turn3FollowUp;

    return {
      weaponIdx,
      weapon,
      target,
      sol: {
        weaponIdx,
        target,
        facing: bestAnchor.facing,
        aimAngle: bestAnchor.localAng,
        power: bestAnchor.pwr,
        score: 0,
      },
      lookahead: {
        turn1Value: Number(turn1Value.toFixed(1)),
        turn2CounterThreat: Number(turn2CounterThreat.toFixed(1)),
        turn3FollowUp: Number(turn3FollowUp.toFixed(1)),
        totalValue: Number(totalValue.toFixed(1)),
        strategy: nearWater ? 'grapple_escape' : 'grapple_high_ground',
      },
    };
  }

  /**
   * Utility Planner 3: Wooden Barrier (`wood_barrier`)
   * Builds protective vertical wooden cover directly between an exposed/wounded Scrap
   * and an enemy with direct LOS, dramatically cutting simulated Turn-2 counter-threat!
   */
  _planBarrierCandidate(scrap, weaponIdx, target, enemies, bestOffenseT1) {
    const weapon = scrap.weapons[weaponIdx];
    const prof = this.profile;
    const weaponsSys = this.scene.weapons;
    if (!weaponsSys || typeof weaponsSys.canPlaceBarrier !== 'function') return null;

    // Find the most dangerous enemy currently holding direct LOS on us
    let threatEnemy = null;
    let minThreatDist = Infinity;
    for (let i = 0; i < enemies.length; i++) {
      const e = enemies[i];
      if (!this._hasLineOfSight(e, scrap)) continue;
      const d = Math.hypot(e.centerX - scrap.centerX, e.centerY - scrap.centerY);
      if (d < minThreatDist) {
        minThreatDist = d;
        threatEnemy = e;
      }
    }

    const wounded = (scrap.hp || 100) <= (scrap.maxHp || 100) * 0.55;
    if (!threatEnemy || (!wounded && bestOffenseT1 > 48)) return null;

    const facing = threatEnemy.centerX >= scrap.centerX ? 1 : -1;
    // Near-vertical barrier angle (-1.38 rad local => vertical wall shielding the Scrap!)
    const localAngle = -1.38;
    const worldAngle = facing === 1 ? localAngle : Math.PI - localAngle;

    let validPoint = null;
    for (const distOff of [58, 76, 94, 48]) {
      const px = scrap.centerX + facing * distOff;
      const py = scrap.centerY - 6;
      if (weaponsSys.canPlaceBarrier(scrap, weapon, px, py, worldAngle)) {
        validPoint = { x: px, y: py };
        break;
      }
    }
    if (!validPoint) return null;

    const rawThreat = this._estimateEnemyCounterThreat(scrap, enemies, {
      killedEnemy: null,
      posX: scrap.centerX,
      posY: scrap.centerY,
      hasNewBarrier: false,
    });
    const shieldedThreat = this._estimateEnemyCounterThreat(scrap, enemies, {
      killedEnemy: null,
      posX: scrap.centerX,
      posY: scrap.centerY,
      hasNewBarrier: true,
    });

    const threatSaved = Math.max(0, rawThreat - shieldedThreat);
    const turn1Value = (wounded ? 36 : 16) * prof.utilityScale;
    const turn2CounterThreat = shieldedThreat;
    const turn3FollowUp = (threatSaved * 1.45 + (wounded ? 48 : 22) + (bestOffenseT1 < 24 ? 32 : 0)) * prof.utilityScale;

    const totalValue =
      turn1Value -
      prof.lookaheadGamma2 * turn2CounterThreat +
      prof.lookaheadGamma3 * turn3FollowUp;

    return {
      weaponIdx,
      weapon,
      target: threatEnemy,
      sol: {
        weaponIdx,
        target: threatEnemy,
        facing,
        aimAngle: localAngle,
        power: 1.0,
        score: 0,
        targetPoint: validPoint,
      },
      lookahead: {
        turn1Value: Number(turn1Value.toFixed(1)),
        turn2CounterThreat: Number(turn2CounterThreat.toFixed(1)),
        turn3FollowUp: Number(turn3FollowUp.toFixed(1)),
        totalValue: Number(totalValue.toFixed(1)),
        strategy: 'barrier_cover',
      },
    };
  }

  /**
   * Solves the preferred weapon and, if the shot would self-blast (e.g. inside a cave or
   * behind a steep wall), automatically falls back to shared grenade/rocket/slingshot if safer.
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

    if (!isBallistic || (primary.score ?? 0) < AI_PLANNER_CONFIG.UNSAFE_SHOT_THRESHOLD) {
      return primary;
    }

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

    if ((best.score ?? 0) >= AI_PLANNER_CONFIG.UNSAFE_SHOT_THRESHOLD) {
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

  _scoreTrajectory(scrap, weapon, hit, target) {
    if (hit.earlyBlocked) return 9999;

    const prof = this.profile;
    const targetDist = hit.impactDist ?? hit.minDist;
    let score = targetDist;
    const dangerR = (weapon.blastRadius || 48) + COMBAT_CONFIG.BLAST_SCRAP_RADIUS_PAD_PX + 12;

    const selfDist = Math.hypot(hit.x - scrap.centerX, hit.y - scrap.centerY);
    if (selfDist < dangerR) {
      const overlap = dangerR - selfDist;
      score += (AI_PLANNER_CONFIG.SELF_BLAST_PENALTY_BASE + overlap * 32) * prof.selfSafetyWeight;
    }

    const scraps = this.scene.scraps || [];
    for (let i = 0; i < scraps.length; i++) {
      const ally = scraps[i];
      if (!ally.alive || ally === scrap || ally.teamId !== scrap.teamId) continue;
      const allyDist = Math.hypot(hit.x - ally.centerX, hit.y - ally.centerY);
      if (allyDist < dangerR) {
        score += (AI_PLANNER_CONFIG.ALLY_BLAST_PENALTY_BASE + (dangerR - allyDist) * 18) * prof.allySafetyWeight;
      }
    }

    if (targetDist < (weapon.blastRadius || 46) && selfDist >= dangerR) {
      score -= 35;
    }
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

  _solveForWeapon(scrap, weaponIdx, target, forcedFacing = null, coarseOnly = false) {
    const prof = this.profile;
    const weapon = scrap.weapons[weaponIdx];
    const dx = target.centerX - scrap.centerX;
    const dy = target.centerY - scrap.centerY;
    const facing = forcedFacing !== null ? forcedFacing : dx >= 0 ? 1 : -1;

    const W = this.scene.worldW || WORLD_W;
    const grav = this.scene.gravity ?? GRAVITY;
    if (weapon.kind === 'airstrike') {
      const fuzz = coarseOnly ? 0 : (Math.random() - 0.5) * prof.airstrikeFuzz;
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
      const aimDy = dy - 0.5 * grav * (weapon.gravityFactor ?? 0) * tFlight * tFlight;
      const localAngle = Math.atan2(aimDy, Math.abs(dx));
      const fuzz = coarseOnly ? 0 : (Math.random() - 0.5) * prof.dartJitter;
      return {
        weaponIdx,
        target,
        facing,
        aimAngle: Math.max(-1.42, Math.min(1.25, localAngle + fuzz)),
        power: 1,
        score: 0,
      };
    }

    const perceivedWind = this.scene.wind * prof.windReadFactor;
    let bestAngle = -0.65;
    let bestPower = 0.52;
    let bestScore = Infinity;
    let bestHit = null;

    const angles =
      this.difficulty === 'easy'
        ? [-1.2, -0.82, -0.46, -0.14]
        : coarseOnly
          ? [-1.32, -1.02, -0.72, -0.42, -0.12]
          : [-1.35, -1.12, -0.88, -0.64, -0.4, -0.16, 0.04];
    const powers =
      this.difficulty === 'easy'
        ? [0.22, 0.45, 0.72, 0.92]
        : coarseOnly
          ? [0.18, 0.36, 0.56, 0.76, 0.94]
          : [0.14, 0.28, 0.44, 0.62, 0.78, 0.94];
    const simDt = coarseOnly ? 0.055 : 0.04;

    for (const ang of angles) {
      for (const pwr of powers) {
        const hit = this._simulateShot(scrap, weapon, facing, ang, pwr, perceivedWind, target, simDt);
        const sc = this._scoreTrajectory(scrap, weapon, hit, target);
        if (sc < bestScore) {
          bestScore = sc;
          bestAngle = ang;
          bestPower = pwr;
          bestHit = hit;
        }
      }
    }

    if (!coarseOnly && prof.refineSearch) {
      const stepA = prof.deepRefine ? 0.04 : 0.06;
      const stepP = prof.deepRefine ? 0.035 : 0.05;
      for (let da = -0.1; da <= 0.1; da += stepA) {
        for (let dp = -0.08; dp <= 0.08; dp += stepP) {
          const ang = Math.max(-1.42, Math.min(1.2, bestAngle + da));
          const pwr = Math.max(0.08, Math.min(1.0, bestPower + dp));
          const hit = this._simulateShot(scrap, weapon, facing, ang, pwr, perceivedWind, target, 0.035);
          const sc = this._scoreTrajectory(scrap, weapon, hit, target);
          if (sc < bestScore) {
            bestScore = sc;
            bestAngle = ang;
            bestPower = pwr;
            bestHit = hit;
          }
        }
      }
    }

    const angleJitter = coarseOnly ? 0 : (Math.random() - 0.5) * prof.angleJitter;
    const powerJitter = coarseOnly ? 0 : (Math.random() - 0.5) * prof.powerJitter;

    return {
      weaponIdx,
      target,
      facing,
      aimAngle: Math.max(-1.42, Math.min(1.2, bestAngle + angleJitter)),
      power: Math.max(0.08, Math.min(0.98, bestPower + powerJitter)),
      score: bestScore,
      impactDist: bestHit ? (bestHit.impactDist ?? bestHit.minDist) : 999,
      hitX: bestHit ? bestHit.x : undefined,
      hitY: bestHit ? bestHit.y : undefined,
    };
  }

  _simulateShot(scrap, weapon, facing, localAngle, power, wind, target, dt = 0.035) {
    const worldAngle = facing === 1 ? localAngle : Math.PI - localAngle;
    const speed = computeChargedWeaponSpeed(weapon, power);
    const boomAccel =
      weapon.kind === 'boomerang' ? computeBoomerangAccel(worldAngle, facing, power) : 0;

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
      maxTime: weapon.fuse ? weapon.fuse : 4.8,
      dt,
      targetX: target.centerX,
      targetY: target.centerY,
    });
  }
}
