'use strict';

/**
 * Neural Micro-Transformer AI Controller (`AIController`).
 *
 * Replaces hand-coded heuristics with a learned CNN + 2-layer Entity Self-Attention
 * Transformer (`src/game/ai/neuralInference.js`) trained via Behavior Cloning and
 * PPO self-play on `HeadlessBattleSimulator`.
 *
 * Supports 5 difficulty tiers (`novice`, `easy`, `medium`, `hard`, `master`)
 * calibrated via policy sampling temperature, nucleus cutoff, and execution scatter.
 */

import { WORLD_W } from './constants.js';
import {
  NEURAL_AI_SPEC,
  MOVE_ACTIONS,
  RETREAT_ACTIONS,
  AI_DIFFICULTY_ORDER,
  AI_DIFFICULTY_PROFILES,
  angleBinResToAim,
  powerBinResToValue,
} from './ai/neuralConfig.js';
import { encodeBattleState, isWalkStepSafe } from './ai/stateEncoder.js';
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
    // Kick off non-blocking fetch in browser environments if not already preloaded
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
    this.timer = this.scene?._multiShotActive ? 0.32 : this.profile.thinkTime;
    this.plan = null;
    this._retreatDir = 0;
    this._retreatWalkTimer = 0;
  }

  cancel() {
    this.state = 'IDLE';
    this.character = null;
    this.plan = null;
    this._retreatDir = 0;
    this._retreatWalkTimer = 0;
  }

  /**
   * Evaluates the neural policy's retreat head right after firing and walks safely
   * away from mines or close threats without stepping off cliffs into water.
   */
  startRetreat(character) {
    this.character = character;
    this._retreatDir = 0;
    this._retreatWalkTimer = 0;
    if (!character || !character.alive || !this.scene?.terrainPhysics) return;

    const policy = getLoadedPolicy();
    if (!policy) return;

    const obs = encodeBattleState(this.scene, character, { isRetreatPhase: true });
    const act = policy.act(obs, {
      temperature: this.profile.temperature,
      topP: this.profile.topP,
    });
    const r = RETREAT_ACTIONS[act.retreatAction] || RETREAT_ACTIONS[0];
    if (r.dir !== 0 && isWalkStepSafe(this.scene, character, r.dir, 26)) {
      this._retreatDir = r.dir;
      this._retreatWalkTimer = r.duration;
    } else if (r.dir !== 0 && isWalkStepSafe(this.scene, character, -r.dir, 26)) {
      this._retreatDir = -r.dir;
      this._retreatWalkTimer = r.duration * 0.75;
    }
  }

  updateRetreat(dt) {
    const s = this.character;
    if (!s || !s.alive || this._retreatDir === 0 || this._retreatWalkTimer <= 0) return;
    if (s.isRagdoll || s.isTumbling || s.isKnocked || !s.grounded) return;
    const terrain = this.scene.terrainPhysics;
    if (!terrain) return;

    if (!isWalkStepSafe(this.scene, s, this._retreatDir, 26)) {
      this._retreatDir = 0;
      this._retreatWalkTimer = 0;
      return;
    }
    this._retreatWalkTimer -= dt;
    if (!s.walk(this._retreatDir, dt, terrain)) {
      this._retreatDir = 0;
      this._retreatWalkTimer = 0;
    }
  }

  update(dt) {
    if (this.state === 'IDLE' || this.state === 'DONE' || !this.character?.alive) return;
    const s = this.character;
    if (s.isRagdoll || s.isTumbling || s.isKnocked) return;
    const terrain = this.scene.terrainPhysics;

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

          if (this.plan.jump && s.grounded && typeof s.jump === 'function') {
            s.facing = this.plan.walkDir || s.facing;
            s.jump(false);
          }

          if (this.plan.walkDuration > 0.05 && !this.scene._multiShotActive) {
            this.state = 'MOVE';
            this.timer = this.plan.walkDuration;
          } else {
            this.state = 'AIM';
            this.timer = this.scene._multiShotActive ? 0.35 : 0.62;
          }
        }
        return;
      }

      case 'MOVE': {
        this.timer -= dt;
        const safeAhead = isWalkStepSafe(this.scene, s, this.plan.walkDir, 26);
        const moved = safeAhead ? s.walk(this.plan.walkDir, dt, terrain) : false;
        const stillSafe = moved && isWalkStepSafe(this.scene, s, this.plan.walkDir, 24);
        if (!moved || !stillSafe || this.timer <= 0) {
          this.plan = this._reSolveAfterMove(s, this.plan);
          s.selectWeapon(this.plan.weaponIdx, true);
          s.facing = this.plan.facing;
          this.state = 'AIM';
          this.timer = 0.58;
        }
        return;
      }

      case 'AIM': {
        s.facing = this.plan.facing;
        const diff = this.plan.aimAngle - s.aimAngle;
        s.aimAngle += Math.sign(diff) * Math.min(Math.abs(diff), dt * 2.6);
        this.timer -= dt;

        if (Math.abs(diff) < 0.03 && this.timer <= 0) {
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
          const finalPower = s.chargeRatio;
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

  /**
   * Runs one forward pass of the loaded neural policy to produce a complete turn plan.
   */
  _buildPlan(character, allowMove = true) {
    const enemies = (this.scene.characters || []).filter((o) => o && o.alive && o.teamId !== character.teamId);
    if (!enemies.length) return null;

    const policy = getLoadedPolicy();
    if (!policy) {
      return this._fallbackPlan(character, enemies);
    }

    const obs = encodeBattleState(this.scene, character, { isRetreatPhase: false });
    const p = this.profile;
    const act = policy.act(obs, {
      temperature: p.temperature,
      weaponTemp: p.weaponTemp,
      angleTemp: p.angleTemp,
      powerTemp: p.powerTemp,
      topP: p.topP,
    });

    const angScatter = p.angleScatter > 0 ? (Math.random() - 0.5) * 2 * p.angleScatter : 0;
    const pwrScatter = p.powerScatter > 0 ? (Math.random() - 0.5) * 2 * p.powerScatter : 0;
    const aim = angleBinResToAim(act.angleBin, act.angleResidual, angScatter);
    const power = powerBinResToValue(act.powerBin, act.powerResidual, pwrScatter);

    const mv = allowMove && !this.scene._multiShotActive ? MOVE_ACTIONS[act.moveAction] : MOVE_ACTIONS[0];
    let walkDir = mv.dir;
    let walkDuration = mv.duration;
    let jump = mv.jump;
    if (walkDir !== 0 && !isWalkStepSafe(this.scene, character, walkDir, 28)) {
      walkDir = 0;
      walkDuration = 0;
      jump = false;
    }

    const chosenEnt = act.targetEntitySlot >= 0 ? obs.entities[act.targetEntitySlot] : null;
    const enemyEnt = chosenEnt && chosenEnt.isEnemy ? chosenEnt : obs.entities.find((e) => e.isEnemy);
    const targetRef = enemyEnt?.ref || enemies[0];

    const w = character.weapons[act.weaponIdx];
    let targetPoint = null;
    if (w && w.kind === 'airstrike') {
      const fuzz = p.airstrikeFuzz > 0 ? (Math.random() - 0.5) * 2 * p.airstrikeFuzz : 0;
      const baseX = enemyEnt ? enemyEnt.x : (this.scene.worldW || WORLD_W) * power;
      targetPoint = { x: Math.max(80, Math.min((this.scene.worldW || WORLD_W) - 80, baseX + fuzz)), y: enemyEnt?.y ?? 240 };
    } else if (w && w.kind === 'barrier') {
      const rad = 42 + power * 90;
      targetPoint = {
        x: (character.centerX ?? character.x) + Math.cos(aim.worldAngle) * rad,
        y: (character.centerY ?? character.y - 22) + Math.sin(aim.worldAngle) * rad,
      };
    }

    return {
      weaponIdx: act.weaponIdx,
      facing: aim.facing,
      aimAngle: aim.aimAngle,
      power,
      target: targetRef,
      targetPoint,
      walkDir,
      walkDuration,
      jump,
      valueEstimate: act.value,
      difficulty: this.difficulty,
    };
  }

  _fallbackPlan(character, enemies) {
    const target = enemies[0];
    const idx = Math.max(0, character.weapons.findIndex((w) => !w.utility && (w.ammo === Infinity || w.ammo > 0)));
    const facing = target.x >= character.x ? 1 : -1;
    return {
      weaponIdx: idx,
      facing,
      aimAngle: -0.55,
      power: 0.55,
      target,
      targetPoint: null,
      walkDir: 0,
      walkDuration: 0,
      jump: false,
      valueEstimate: 0,
      difficulty: this.difficulty,
    };
  }

  _fireEmergencyFallback(character) {
    const enemies = (this.scene.characters || []).filter((o) => o && o.alive && o.teamId !== character.teamId);
    if (!enemies.length) {
      this.scene.endTurnEarly();
      return;
    }
    const idx = character.weapons.findIndex((w) => !w.utility && (w.ammo === Infinity || w.ammo > 0));
    if (idx < 0) {
      this.scene.endTurnEarly();
      return;
    }
    const target = enemies[0];
    character.selectWeapon(idx, true);
    character.facing = target.x >= character.x ? 1 : -1;
    character.aimAngle = -0.55;
    this.scene.fireActiveWeapon(0.55, null);
  }
}
