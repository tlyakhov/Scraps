'use strict';

/**
 * Parallel Headless Self-Play PPO Rollout Worker (JSC).
 *
 * Runs complete Scraps matches inside `HeadlessBattleSimulator` using the exact
 * production `NeuralPolicyModel` (`src/game/ai/neuralInference.js`) for teamA (learner)
 * vs. either itself or an opponent checkpoint from the historical league, computing
 * per-turn shaped + terminal match rewards and streaming PPO trajectories to stdout.
 *
 * Usage:
 *   jsc -m tools/train_ai/rollout_ppo.mjs -- <workerId> <numMatches> <baseSeed> <policyBin> [oppBin|self] [temp] [evalOnly]
 */

import { HeadlessBattleSimulator } from '../../src/game/headlessBattleSim.js';
import { ALL_SPECIES_IDS } from '../../src/game/constants.js';
import {
  NEURAL_AI_SPEC,
  MOVE_ACTIONS,
  RETREAT_ACTIONS,
  angleBinResToAim,
  powerBinResToValue,
} from '../../src/game/ai/neuralConfig.js';
import { encodeBattleState, isWalkStepSafe } from '../../src/game/ai/stateEncoder.js';
import { parsePolicyWeightsBuffer, NeuralPolicyModel } from '../../src/game/ai/neuralInference.js';

const B64_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

function bytesToBase64(bytes) {
  let out = '';
  const n = bytes.length;
  for (let i = 0; i < n; i += 3) {
    const b0 = bytes[i];
    const b1 = i + 1 < n ? bytes[i + 1] : 0;
    const b2 = i + 2 < n ? bytes[i + 2] : 0;
    out += B64_CHARS[b0 >> 2];
    out += B64_CHARS[((b0 & 3) << 4) | (b1 >> 4)];
    out += i + 1 < n ? B64_CHARS[((b1 & 15) << 2) | (b2 >> 6)] : '=';
    out += i + 2 < n ? B64_CHARS[b2 & 63] : '=';
  }
  return out;
}

function packObsBase64(obs) {
  const S = NEURAL_AI_SPEC;
  const total =
    S.GLOBAL_DIM +
    S.LOCAL_C * S.LOCAL_H * S.LOCAL_W +
    S.GLOBAL_MAP_C * S.GLOBAL_MAP_H * S.GLOBAL_MAP_W +
    S.MAX_ENTITIES * S.ENTITY_DIM +
    S.MAX_ENTITIES +
    S.N_WEAPONS;
  const flat = new Float32Array(total);
  let off = 0;
  flat.set(obs.globalFeat, off); off += obs.globalFeat.length;
  flat.set(obs.localGrid, off); off += obs.localGrid.length;
  flat.set(obs.globalGrid, off); off += obs.globalGrid.length;
  flat.set(obs.entityTokens, off); off += obs.entityTokens.length;
  flat.set(obs.entityMask, off); off += obs.entityMask.length;
  flat.set(obs.weaponMask, off);
  return bytesToBase64(new Uint8Array(flat.buffer));
}

function makeRng(seed) {
  let s = (seed >>> 0) || 1;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/**
 * Lightweight neural controller attached to `HeadlessBattleSimulator` during PPO rollouts.
 */
class RolloutNeuralAI {
  constructor(scene, learnerModel, oppModel, temp, rng, evalOnly) {
    this.scene = scene;
    this.learnerModel = learnerModel;
    this.oppModel = oppModel;
    this.temp = temp;
    this.rng = rng;
    this.evalOnly = evalOnly;

    this.state = 'IDLE';
    this.timer = 0;
    this.plan = null;
    this.character = null;
    this._retreatDir = 0;
    this._retreatWalkTimer = 0;
    this.steps = [];
    this._activeStep = null;
  }

  setDifficulty() {}

  startTurn(character) {
    this.character = character;
    this.state = 'THINK';
    this.timer = 0.08;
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

  _modelFor(teamId) {
    return teamId === 'teamA' || !this.oppModel ? this.learnerModel : this.oppModel;
  }

  _isLearner(teamId) {
    return teamId === 'teamA' || !this.oppModel;
  }

  _buildNeuralPlan(character, allowMove) {
    const obs = encodeBattleState(this.scene, character, { isRetreatPhase: false });
    const model = this._modelFor(character.teamId);
    const t = this.evalOnly ? 0.12 : this.temp;
    const act = model.act(obs, { temperature: t, topP: this.evalOnly ? 0.5 : 0.95, rng: this.rng });

    const mv = allowMove && !this.scene._multiShotActive ? MOVE_ACTIONS[act.moveAction] : MOVE_ACTIONS[0];
    const aim = angleBinResToAim(act.angleBin, act.angleResidual, 0);
    const power = powerBinResToValue(act.powerBin, act.powerResidual, 0);
    const w = character.weapons[act.weaponIdx];

    let targetPoint = null;
    if (w && w.kind === 'airstrike') {
      const ent = act.targetEntitySlot >= 0 ? obs.entities[act.targetEntitySlot] : null;
      const fallbackEnemy = obs.entities.find((e) => e.isEnemy);
      const chosen = ent && ent.isEnemy ? ent : fallbackEnemy;
      targetPoint = chosen ? { x: chosen.x, y: chosen.y } : { x: (this.scene.worldW || 1920) * power, y: 200 };
    } else if (w && w.kind === 'barrier') {
      const rad = 42 + power * 90;
      targetPoint = {
        x: (character.centerX ?? character.x) + Math.cos(aim.worldAngle) * rad,
        y: (character.centerY ?? character.y - 22) + Math.sin(aim.worldAngle) * rad,
      };
    }

    if (!this.evalOnly && this._isLearner(character.teamId) && (!allowMove || mv.duration <= 0.01)) {
      this._activeStep = {
        teamId: character.teamId,
        obs: packObsBase64(obs),
        move: act.moveAction,
        weapon: act.weaponIdx,
        angleBin: act.angleBin,
        powerBin: act.powerBin,
        retreat: act.retreatAction,
        logProb: act.logProb,
        value: act.value,
        reward: -0.02, // mild time pressure
      };
      this.steps.push(this._activeStep);
    }

    return {
      weaponIdx: act.weaponIdx,
      facing: aim.facing,
      aimAngle: aim.aimAngle,
      power,
      targetPoint,
      walkDir: mv.dir,
      walkDuration: mv.duration,
      jump: mv.jump,
    };
  }

  startRetreat(character) {
    this.character = character;
    this._retreatDir = 0;
    this._retreatWalkTimer = 0;
    if (!character || !character.alive) return;
    const obs = encodeBattleState(this.scene, character, { isRetreatPhase: true });
    const model = this._modelFor(character.teamId);
    const act = model.act(obs, { temperature: this.evalOnly ? 0.12 : this.temp, rng: this.rng });
    const r = RETREAT_ACTIONS[act.retreatAction];
    if (r.dir !== 0 && isWalkStepSafe(this.scene, character, r.dir, 26)) {
      this._retreatDir = r.dir;
      this._retreatWalkTimer = r.duration;
    }
  }

  updateRetreat(dt) {
    const s = this.character;
    if (!s || !s.alive || this._retreatDir === 0 || this._retreatWalkTimer <= 0) return;
    if (s.isRagdoll || s.isTumbling || s.isKnocked || !s.grounded) return;
    if (!isWalkStepSafe(this.scene, s, this._retreatDir, 26)) {
      this._retreatDir = 0;
      this._retreatWalkTimer = 0;
      return;
    }
    this._retreatWalkTimer -= dt;
    if (!s.walk(this._retreatDir, dt, this.scene.terrainPhysics)) {
      this._retreatDir = 0;
      this._retreatWalkTimer = 0;
    }
  }

  update(dt) {
    if (this.state === 'IDLE' || this.state === 'DONE' || !this.character?.alive) return;
    const s = this.character;
    if (s.isRagdoll || s.isTumbling || s.isKnocked) return;
    const terrain = this.scene.terrainPhysics;

    if (this.state === 'THINK') {
      this.timer -= dt;
      if (this.timer <= 0) {
        const hasEnemy = (this.scene.characters || []).some((c) => c.alive && c.teamId !== s.teamId);
        if (!hasEnemy) {
          this.state = 'DONE';
          this.scene.endTurnEarly();
          return;
        }
        this.plan = this._buildNeuralPlan(s, true);
        s.selectWeapon(this.plan.weaponIdx, true);
        if (this.plan.jump && s.grounded) {
          s.facing = this.plan.walkDir || s.facing;
          if (typeof s.jump === 'function') s.jump(false);
        }
        if (this.plan.walkDuration > 0.05 && !this.scene._multiShotActive) {
          this.state = 'MOVE';
          this.timer = this.plan.walkDuration;
        } else {
          this.state = 'AIM';
          this.timer = 0.05;
        }
      }
      return;
    }

    if (this.state === 'MOVE') {
      this.timer -= dt;
      const safeAhead = isWalkStepSafe(this.scene, s, this.plan.walkDir, 26);
      const moved = safeAhead ? s.walk(this.plan.walkDir, dt, terrain) : false;
      const stillSafe = moved && isWalkStepSafe(this.scene, s, this.plan.walkDir, 24);
      if (!moved || !stillSafe || this.timer <= 0) {
        this.plan = this._buildNeuralPlan(s, false);
        s.selectWeapon(this.plan.weaponIdx, true);
        s.facing = this.plan.facing;
        this.state = 'AIM';
        this.timer = 0.05;
      }
      return;
    }

    if (this.state === 'AIM') {
      s.facing = this.plan.facing;
      s.aimAngle = this.plan.aimAngle;
      this.timer -= dt;
      if (this.timer <= 0) {
        const w = s.getSelectedWeapon();
        if (w && (w.instantFire || w.targetMap)) {
          this.state = 'DONE';
          const fired = this.scene.fireActiveWeapon(1.0, this.plan.targetPoint || null);
          if (fired === false) this._fireFallback(s);
        } else {
          s.isCharging = true;
          s.chargeRatio = 0.05;
          this.state = 'CHARGE';
        }
      }
      return;
    }

    if (this.state === 'CHARGE') {
      s.chargeRatio = Math.min(1, s.chargeRatio + dt * 2.5);
      if (s.chargeRatio >= this.plan.power) {
        const p = s.chargeRatio;
        s.isCharging = false;
        s.chargeRatio = 0;
        this.state = 'DONE';
        const fired = this.scene.fireActiveWeapon(p, null);
        if (fired === false) this._fireFallback(s);
      }
    }
  }

  _fireFallback(s) {
    const idx = s.weapons.findIndex((w) => !w.utility && (w.ammo === Infinity || w.ammo > 0));
    if (idx < 0) return this.scene.endTurnEarly();
    s.selectWeapon(idx, true);
    this.scene.fireActiveWeapon(0.55, null);
  }
}

const ARCHETYPES = [
  'random', 'classic_hills', 'swiss_cheese', 'archipelago',
  'floating_platforms', 'tiered_cliffs', 'twin_peaks', 'flat_cliff', 'twin_towers',
];

const workerId = Number(arguments[0] || 0);
const numMatches = Number(arguments[1] || 16);
const baseSeed = Number(arguments[2] || 30001);
const policyPath = arguments[3];
const oppArg = arguments[4] || 'self';
const temp = Number(arguments[5] || 0.7);
const evalOnly = arguments[6] === '1';

const learnerModel = new NeuralPolicyModel(parsePolicyWeightsBuffer(readFile(policyPath, 'binary')));
const oppModel =
  oppArg && oppArg !== 'self'
    ? new NeuralPolicyModel(parsePolicyWeightsBuffer(readFile(oppArg, 'binary')))
    : null;
const rng = makeRng(baseSeed + workerId * 6151);

let winsA = 0, winsB = 0, draws = 0, totalEnemyDmg = 0, totalSelfDmg = 0, totalTimeouts = 0, totalStalls = 0;
const weaponsUsed = {};

for (let m = 0; m < numMatches; m++) {
  const seed = baseSeed + workerId * 1000 + m * 53;
  const archetype = ARCHETYPES[Math.floor(rng() * ARCHETYPES.length)];
  const pickSp = () => Array.from({ length: 4 }, () => ALL_SPECIES_IDS[Math.floor(rng() * ALL_SPECIES_IDS.length)]);

  const sim = new HeadlessBattleSimulator({
    seed,
    teamCount: 2,
    maxTurns: 34,
    teamSkills: { teamA: 'hard', teamB: 'hard' },
    teamSpecies: { teamA: pickSp(), teamB: pickSp() },
    rules: {
      mapSize: 'compact',
      terrainArchetype: archetype,
      teamACharacterCount: 2,
      teamBCharacterCount: 2,
      ammoMode: rng() < 0.6 ? 'standard' : 'double',
      suddenDeathTurn: 16,
    },
  });

  const neuralAi = new RolloutNeuralAI(sim, learnerModel, oppModel, temp, rng, evalOnly);
  sim.ai = neuralAi;

  // Hook turn finalization to attach per-turn dense shaped rewards to the active learner step
  const origFinalize = sim._finalizeActiveTurnLog.bind(sim);
  sim._finalizeActiveTurnLog = () => {
    const entry = sim._activeTurnEntry;
    if (entry && neuralAi._activeStep && neuralAi._activeStep.teamId === entry.teamId) {
      let r = -0.02;
      r += (entry.enemyDamage || 0) / 85.0;
      r -= (entry.selfDamage || 0) / 60.0;
      r -= (entry.friendlyDamage || 0) / 70.0;
      r += (entry.kills || 0) * 0.45;
      if (entry.timedOut) r -= 0.4;
      neuralAi._activeStep.reward = Number(r.toFixed(4));
      neuralAi._activeStep = null;
    }
    origFinalize();
  };

  const report = sim.runToCompletion();
  if (report.winnerSlot === 'teamA') winsA++;
  else if (report.winnerSlot === 'teamB') winsB++;
  else draws++;

  const tA = report.teams.find((t) => t.slotId === 'teamA');
  totalEnemyDmg += tA?.enemyDamage || 0;
  totalSelfDmg += tA?.selfDamage || 0;
  totalTimeouts += report.telemetry.turnsTimedOut || 0;
  totalStalls += report.telemetry.phaseStalls || 0;
  for (const [wid, cnt] of Object.entries(tA?.weaponsUsed || {})) {
    weaponsUsed[wid] = (weaponsUsed[wid] || 0) + cnt;
  }

  if (!evalOnly && neuralAi.steps.length > 0) {
    // Split trajectory per team so GAE computes exact per-team returns
    const byTeam = {};
    for (const st of neuralAi.steps) {
      if (!byTeam[st.teamId]) byTeam[st.teamId] = [];
      byTeam[st.teamId].push(st);
    }
    for (const [tid, traj] of Object.entries(byTeam)) {
      const outcomeReward = report.winnerSlot === 'draw' ? 0.0 : report.winnerSlot === tid ? 1.5 : -1.5;
      traj[traj.length - 1].reward = Number((traj[traj.length - 1].reward + outcomeReward).toFixed(4));
      print(JSON.stringify({ type: 'traj', steps: traj }));
    }
  }
}

print(JSON.stringify({
  type: 'summary',
  winsA, winsB, draws, numMatches,
  avgEnemyDmgA: Number((totalEnemyDmg / Math.max(1, numMatches)).toFixed(1)),
  avgSelfDmgA: Number((totalSelfDmg / Math.max(1, numMatches)).toFixed(1)),
  timeouts: totalTimeouts,
  stalls: totalStalls,
  uniqueWeaponsA: Object.keys(weaponsUsed).length,
}));
