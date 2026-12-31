'use strict';

/**
 * Neural Value-Guided Spatial AI Controller (`AIController`, SCRP v4 — Option A).
 *
 * Driven by a learned 24x48 Spatial U-Net + 2-Layer Entity+Weapon Transformer
 * (`neuralInference.js`), generic full-map terrain-graph routing (`terrainTraverser.js`),
 * and pure Neural Value Critic `V_theta(s')` evaluation (`policySearch.js`).
 *
 * Supports 5 calibrated CPU difficulty tiers (`novice`, `easy`, `medium`, `hard`, `master`).
 */

import {
  NEURAL_AI_SPEC,
  AI_DIFFICULTY_ORDER,
  AI_DIFFICULTY_PROFILES,
} from './ai/neuralConfig.js';
import { encodeBattleState, isWalkStepSafe } from './ai/stateEncoder.js';
import { selectBestNeuralPlan, selectBestNeuralRetreat } from './ai/policySearch.js';
import {
  getLoadedPolicy,
  loadPolicyWeights,
  setLoadedPolicyFromBuffer,
} from './ai/neuralInference.js';

export {
  NEURAL_AI_SPEC,
  AI_DIFFICULTY_ORDER,
  AI_DIFFICULTY_PROFILES,
  loadPolicyWeights,
  getLoadedPolicy,
  setLoadedPolicyFromBuffer,
};

export class AIController {
  constructor(scene, difficulty = 'medium') {
    this.scene = scene;
    this.setDifficulty(difficulty);
    this.state = 'IDLE';
    this.timer = 0;
    this.plan = null;
    this.character = null;
    this._retreatDir = 0;
    this._retreatWalkTimer = 0;
    this._retreatJump = false;
    this._retreatTargetX = null;
    this._jumpCooldown = 0;
    if (!getLoadedPolicy() && typeof fetch === 'function') {
      loadPolicyWeights();
    }
  }

  setDifficulty(difficulty) {
    this.difficulty = AI_DIFFICULTY_PROFILES[difficulty] ? difficulty : 'medium';
    this.profile = AI_DIFFICULTY_PROFILES[this.difficulty];
  }

  startTurn(character) {
    this.character = character;
    this.state = 'THINK';
    this.timer = this.scene?._multiShotActive ? 0.35 : this.profile.thinkTime;
    this.plan = null;
    this._retreatDir = 0;
    this._retreatWalkTimer = 0;
    this._retreatJump = false;
    this._retreatTargetX = null;
    this._jumpCooldown = 0;
  }

  cancel() {
    this.state = 'IDLE';
    this.character = null;
    this.plan = null;
    this._retreatDir = 0;
    this._retreatWalkTimer = 0;
    this._retreatJump = false;
    this._retreatTargetX = null;
    this._jumpCooldown = 0;
  }

  startRetreat(character) {
    this.character = character;
    this._retreatDir = 0;
    this._retreatWalkTimer = 0;
    this._retreatJump = false;
    this._retreatTargetX = null;
    this._jumpCooldown = 0;
    if (!character || !character.alive || !this.scene?.terrainPhysics) return;

    const policy = getLoadedPolicy();
    if (!policy) return;

    const obs = encodeBattleState(this.scene, character, { isRetreatPhase: true });
    const route = selectBestNeuralRetreat(this.scene, character, policy, obs, this.profile);
    if (route && route.dir !== 0 && isWalkStepSafe(this.scene, character, route.dir, 26)) {
      this._retreatDir = route.dir;
      this._retreatWalkTimer = route.duration;
      this._retreatJump = Boolean(route.jump);
      this._retreatTargetX = route.targetX ?? null;
    } else if (route && route.dir !== 0 && isWalkStepSafe(this.scene, character, -route.dir, 26)) {
      this._retreatDir = -route.dir;
      this._retreatWalkTimer = route.duration * 0.75;
    }
  }

  updateRetreat(dt) {
    const s = this.character;
    if (!s || !s.alive || this._retreatDir === 0 || this._retreatWalkTimer <= 0) return;
    if (s.isRagdoll || s.isTumbling || s.isKnocked) return;
    const terrain = this.scene.terrainPhysics;
    if (!terrain) return;

    this._jumpCooldown = Math.max(0, this._jumpCooldown - dt);
    this._retreatWalkTimer -= dt;
    if (!s.grounded) return;

    if (Number.isFinite(this._retreatTargetX) && Math.abs(s.x - this._retreatTargetX) <= 14) {
      this._retreatDir = 0;
      this._retreatWalkTimer = 0;
      return;
    }
    if (!isWalkStepSafe(this.scene, s, this._retreatDir, 26)) {
      this._retreatDir = 0;
      this._retreatWalkTimer = 0;
      return;
    }

    const moved = s.walk(this._retreatDir, dt, terrain);
    if (!moved) {
      if (
        this._jumpCooldown <= 0 &&
        typeof s.jump === 'function' &&
        isWalkStepSafe(this.scene, s, this._retreatDir, 44) &&
        isWalkStepSafe(this.scene, s, this._retreatDir, 86)
      ) {
        s.facing = this._retreatDir;
        s.jump(false);
        this._jumpCooldown = 0.65;
      } else {
        this._retreatDir = 0;
        this._retreatWalkTimer = 0;
      }
    } else if (
      this._retreatJump &&
      this._jumpCooldown <= 0 &&
      typeof s.jump === 'function' &&
      isWalkStepSafe(this.scene, s, this._retreatDir, 86)
    ) {
      s.facing = this._retreatDir;
      s.jump(false);
      this._retreatJump = false;
      this._jumpCooldown = 0.75;
    }
  }

  update(dt) {
    if (this.state === 'IDLE' || this.state === 'DONE' || !this.character?.alive) return;
    const s = this.character;
    if (s.isRagdoll || s.isTumbling || s.isKnocked) return;
    const terrain = this.scene.terrainPhysics;
    this._jumpCooldown = Math.max(0, this._jumpCooldown - dt);

    switch (this.state) {
      case 'THINK': {
        this.timer -= dt;
        if (this.timer <= 0) {
          this.plan = this._buildPlan(s, true);
          if (!this.plan) {
            this.state = 'DONE';
            this.scene.endTurnEarly();
            return;
          }
          s.selectWeapon(this.plan.weaponIdx, true);
          this.scene.emitHudState();

          if (
            this.plan.jump &&
            s.grounded &&
            typeof s.jump === 'function' &&
            isWalkStepSafe(this.scene, s, this.plan.walkDir || s.facing, 86)
          ) {
            s.facing = this.plan.walkDir || s.facing;
            s.jump(false);
            this._jumpCooldown = 0.65;
          }

          if (this.plan.walkDuration > 0.05 && !this.scene._multiShotActive && (this.scene.turnTimer ?? 20) > 4.5) {
            this.state = 'MOVE';
            this.timer = Math.min(this.plan.walkDuration, Math.max(0.5, (this.scene.turnTimer ?? 20) - 4.2));
          } else {
            this.state = 'AIM';
            this.timer = this.scene._multiShotActive ? 0.42 : (this.profile.aimPause ?? 0.75);
          }
        }
        return;
      }

      case 'MOVE': {
        this.timer -= dt;
        const lowClock = (this.scene.turnTimer ?? 20) < 4.2;
        if (!s.grounded && !lowClock) return;

        const reachedTarget = Number.isFinite(this.plan.targetMoveX) && Math.abs(s.x - this.plan.targetMoveX) <= 14;
        const safeAhead = isWalkStepSafe(this.scene, s, this.plan.walkDir, 26);
        const moved = safeAhead && !reachedTarget && !lowClock ? s.walk(this.plan.walkDir, dt, terrain) : false;

        if (!moved && safeAhead && !reachedTarget && !lowClock && this.timer > 0.25 && this._jumpCooldown <= 0) {
          if (
            s.grounded &&
            typeof s.jump === 'function' &&
            isWalkStepSafe(this.scene, s, this.plan.walkDir, 44) &&
            isWalkStepSafe(this.scene, s, this.plan.walkDir, 86)
          ) {
            s.facing = this.plan.walkDir;
            s.jump(false);
            this._jumpCooldown = 0.65;
            return;
          }
        }

        const stillSafe = moved && isWalkStepSafe(this.scene, s, this.plan.walkDir, 24);
        if (!moved || !stillSafe || reachedTarget || lowClock || this.timer <= 0) {
          this.plan = this._reSolveAfterMove(s, this.plan);
          s.selectWeapon(this.plan.weaponIdx, true);
          this.scene.emitHudState();
          s.facing = this.plan.facing;
          this.state = 'AIM';
          this.timer = lowClock ? 0.22 : (this.profile.aimPause ?? 0.72);
        }
        return;
      }

      case 'AIM': {
        s.facing = this.plan.facing;
        const diff = this.plan.aimAngle - s.aimAngle;
        s.aimAngle += Math.sign(diff) * Math.min(Math.abs(diff), dt * 2.4);
        this.timer -= dt;

        if (Math.abs(diff) < 0.03 && this.timer <= 0) {
          s.aimAngle = this.plan.aimAngle;
          const w = s.getSelectedWeapon();
          if (w && (w.instantFire || w.targetMap)) {
            this.state = 'DONE';
            const fired = this.scene.fireActiveWeapon(1.0, this.plan.targetPoint || null);
            if (fired === false) this._fireEmergencyFallback(s);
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
          const finalPower = this.plan.power;
          s.aimAngle = this.plan.aimAngle;
          s.isCharging = false;
          s.chargeRatio = 0;
          this.state = 'DONE';
          const fired = this.scene.fireActiveWeapon(finalPower, null);
          if (fired === false) this._fireEmergencyFallback(s);
        }
        return;
      }

      default:
        return;
    }
  }

  _reSolveAfterMove(character, prevPlan) {
    return this._buildPlan(character, false) || prevPlan;
  }

  _buildPlan(character, allowMove = true) {
    const enemies = (this.scene.characters || []).filter((o) => o && o.alive && o.teamId !== character.teamId);
    if (!enemies.length) return null;

    const policy = getLoadedPolicy();
    if (!policy) return this._fallbackPlan(character, enemies);

    const obs = encodeBattleState(this.scene, character, { isRetreatPhase: false });
    const chosen = selectBestNeuralPlan(this.scene, character, policy, obs, this.profile, allowMove);
    const { act, aim, power, targetPoint, enemyEnt, route } = chosen;

    let walkDir = 0;
    let walkDuration = 0;
    let jump = false;
    let targetMoveX = null;
    if (allowMove && !this.scene._multiShotActive && route && route.dir !== 0 && isWalkStepSafe(this.scene, character, route.dir, 28)) {
      walkDir = route.dir;
      walkDuration = route.duration;
      jump = Boolean(route.jump);
      targetMoveX = route.targetX ?? null;
    }

    return {
      weaponIdx: act.weaponIdx,
      facing: aim.facing,
      aimAngle: aim.aimAngle,
      power,
      target: enemyEnt?.ref || enemies[0],
      targetPoint,
      walkDir,
      walkDuration,
      jump,
      targetMoveX,
      valueEstimate: act.value,
      difficulty: this.difficulty,
    };
  }

  _fallbackPlan(character, enemies) {
    const target = enemies[0];
    const idx = Math.max(0, character.weapons.findIndex((w) => !w.utility && (w.ammo === Infinity || w.ammo > 0)));
    return {
      weaponIdx: idx,
      facing: target.x >= character.x ? 1 : -1,
      aimAngle: -0.55,
      power: 0.55,
      target,
      targetPoint: null,
      walkDir: 0,
      walkDuration: 0,
      jump: false,
      targetMoveX: null,
      valueEstimate: 0,
      difficulty: this.difficulty,
    };
  }

  _fireEmergencyFallback(character) {
    const enemies = (this.scene.characters || []).filter((o) => o && o.alive && o.teamId !== character.teamId);
    if (!enemies.length) return this.scene.endTurnEarly();
    const idx = character.weapons.findIndex((w) => !w.utility && (w.ammo === Infinity || w.ammo > 0));
    if (idx < 0) return this.scene.endTurnEarly();
    character.selectWeapon(idx, true);
    character.facing = enemies[0].x >= character.x ? 1 : -1;
    character.aimAngle = -0.55;
    this.scene.fireActiveWeapon(0.55, null);
  }
}
