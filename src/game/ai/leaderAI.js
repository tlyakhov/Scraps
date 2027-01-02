'use strict';

/**
 * CPU Team Leader AI (`TeamLeaderAI`).
 *
 * Operates on fully-CPU teams using the exact same per-Scrap strategy directive API
 * (`character.aiStrategy`) that a human player sets from the Tactical Pause UI.
 *
 * Dynamically adapts squad roles in real time based on:
 *  - Own flag status (stolen or dropped -> rapid `intercept_carrier` response)
 *  - Allied flag carrier status (assigns an `escort_carrier` bodyguard)
 *  - Score advantage & surviving Scrap count (shifts defensive when leading or outnumbered)
 *  - Species role affinities (agile runners, heavy defenders, sappers, snipers)
 */

import { CTF_CONFIG } from '../constants.js';
import { FLAG_STATE } from '../../sim/FlagSystem.js';
import { SIM_EVENTS } from '../../ecs/eventBus.js';
import { AI_STRATEGY, AI_STRATEGY_LIST } from './ctfStrategies.js';
import { AI_DIFFICULTY_PROFILES } from './neuralConfig.js';

const RUNNER_SPECIES = new Set(['kangaroo', 'cat', 'fox', 'zebra']);
const DEFENDER_SPECIES = new Set(['bear', 'sloth', 'armadillo', 'dog']);
const SNIPER_SPECIES = new Set(['giraffe', 'fox', 'capybara']);

export class TeamLeaderAI {
  /**
   * @param {object} scene - Live `BattleScene` or `HeadlessBattleSimulator`.
   * @param {string} teamId - Team slot ID (`'teamA'`, `'teamB'`, etc.).
   * @param {string} [difficulty='medium']
   */
  constructor(scene, teamId, difficulty = 'medium') {
    this.scene = scene;
    this.teamId = teamId;
    this.setDifficulty(difficulty);
    this.evalTimer = 0;
  }

  setDifficulty(difficulty) {
    this.difficulty = AI_DIFFICULTY_PROFILES[difficulty] ? difficulty : 'medium';
    this.profile = AI_DIFFICULTY_PROFILES[this.difficulty];
    const tier = this.profile.tier || 3;
    // Higher difficulty leaders re-evaluate and react faster to flag events
    this.evalInterval =
      tier >= 5 ? 1.15 : tier === 4 ? 1.6 : tier === 3 ? CTF_CONFIG.LEADER_EVAL_INTERVAL_SEC : tier === 2 ? 3.2 : 4.8;
  }

  /**
   * Forces an immediate tactical re-evaluation (e.g. when a flag is picked up or dropped).
   */
  notifyUrgentEvent() {
    const tier = this.profile.tier || 3;
    // Novice leaders react sluggishly even to urgent events; Hard/Master react immediately
    this.evalTimer = Math.min(this.evalTimer, tier >= 4 ? 0.05 : tier === 3 ? 0.45 : 1.5);
  }

  update(dt) {
    this.evalTimer -= dt;
    if (this.evalTimer > 0) return;
    this.evalTimer = this.evalInterval;
    this.assignTeamStrategies();
  }

  /**
   * Evaluates battlefield state and assigns a concrete `AI_STRATEGY` to every alive
   * Scrap on `this.teamId`.
   */
  assignTeamStrategies() {
    const sc = this.scene;
    const chars = (sc.characters || []).filter((c) => c && c.alive);
    const allies = chars.filter((c) => c.teamId === this.teamId);
    const enemies = chars.filter((c) => c.teamId !== this.teamId);
    if (allies.length === 0) return;

    const tier = this.profile.tier || 3;
    const flagSys = sc.flagSystem;
    const ownFlag = flagSys?.getFlag(this.teamId) || null;
    const enemyFlags = (flagSys?.flags || []).filter((f) => f.teamId !== this.teamId);
    const primaryEnemyFlag = enemyFlags[0] || null;

    // Novice Leader AI occasionally picks unfocused strategies
    if (tier === 1 && Math.random() < 0.35) {
      for (const a of allies) {
        const randStrat = AI_STRATEGY_LIST[Math.floor(Math.random() * AI_STRATEGY_LIST.length)].id;
        this._setStrategy(a, randStrat);
      }
      return;
    }

    const myScore = flagSys?.getScore(this.teamId) || 0;
    const maxEnemyScore = enemyFlags.reduce((m, f) => Math.max(m, flagSys?.getScore(f.teamId) || 0), 0);
    const alliedCarrier = allies.find((a) => Boolean(a.carryingFlag)) || null;
    const ownFlagThreatened = ownFlag && ownFlag.state !== FLAG_STATE.AT_BASE;

    const assigned = new Map();

    // 1. Allied carrier ALWAYS focuses on scoring the flag!
    if (alliedCarrier) {
      assigned.set(alliedCarrier, AI_STRATEGY.GO_FOR_FLAG);
    }

    const remaining = () => allies.filter((a) => !assigned.has(a));

    // 2. Own flag stolen or dropped -> dispatch closest available Scrap(s) to intercept/recover!
    if (ownFlagThreatened && remaining().length > 0) {
      const fx = ownFlag.x;
      const fy = ownFlag.y;
      const sorted = remaining().sort(
        (a, b) => Math.hypot(a.x - fx, a.y - fy) - Math.hypot(b.x - fx, b.y - fy)
      );
      const interceptCount =
        tier >= 4 && sorted.length >= 2 && ownFlag.state === FLAG_STATE.CARRIED ? 2 : 1;
      for (let i = 0; i < Math.min(interceptCount, sorted.length); i++) {
        assigned.set(sorted[i], AI_STRATEGY.INTERCEPT_CARRIER);
      }
    }

    // 3. If an ally is carrying an enemy flag, assign nearest remaining Scrap as escort!
    if (alliedCarrier && remaining().length > 0 && tier >= 2) {
      const sorted = remaining().sort(
        (a, b) =>
          Math.hypot(a.x - alliedCarrier.x, a.y - alliedCarrier.y) -
          Math.hypot(b.x - alliedCarrier.x, b.y - alliedCarrier.y)
      );
      assigned.set(sorted[0], AI_STRATEGY.ESCORT_CARRIER);
    }

    // 4. If we still have no flag runner, pick best runner (healthy, close to enemy flag, agile species)
    if (!alliedCarrier && remaining().length > 0 && primaryEnemyFlag) {
      const efX = primaryEnemyFlag.x;
      const runnerScore = (c) => {
        const dist = Math.hypot(c.x - efX, c.y - primaryEnemyFlag.y);
        const hpBonus = (c.hp / Math.max(1, c.maxHp || 100)) * 380;
        const speciesBonus = RUNNER_SPECIES.has(c.species) ? 240 : 0;
        return hpBonus + speciesBonus - dist * 0.25;
      };
      const bestRunner = remaining().sort((a, b) => runnerScore(b) - runnerScore(a))[0];
      if (bestRunner) assigned.set(bestRunner, AI_STRATEGY.GO_FOR_FLAG);
    }

    // 5. Assign a dedicated Flag Defender near home base (especially when ahead or >= 2 Scraps left)
    if (ownFlag && remaining().length > 0) {
      const defScore = (c) => {
        const dist = Math.hypot(c.x - ownFlag.baseX, c.y - ownFlag.baseY);
        const speciesBonus = DEFENDER_SPECIES.has(c.species) ? 280 : 0;
        return speciesBonus - dist * 0.3;
      };
      const bestDef = remaining().sort((a, b) => defScore(b) - defScore(a))[0];
      if (bestDef) assigned.set(bestDef, AI_STRATEGY.DEFEND_FLAG);
    }

    // 6. Distribute remaining Scraps dynamically based on match pressure
    const leftovers = remaining();
    for (let i = 0; i < leftovers.length; i++) {
      const c = leftovers[i];
      if (enemies.length <= 2 && c.hp > 45) {
        // Enemy squad is nearly wiped -> hunt them down for elimination victory!
        assigned.set(c, AI_STRATEGY.KILL_NEARBY);
      } else if (myScore > maxEnemyScore && i === 0) {
        // Leading on captures -> fortify & disrupt
        assigned.set(c, tier >= 3 ? AI_STRATEGY.DEMOLISH_FORTIFY : AI_STRATEGY.DEFEND_FLAG);
      } else if (myScore < maxEnemyScore && i === 0) {
        // Trailing on captures -> push a second flag runner!
        assigned.set(c, AI_STRATEGY.GO_FOR_FLAG);
      } else if (SNIPER_SPECIES.has(c.species)) {
        assigned.set(c, AI_STRATEGY.KILL_NEARBY);
      } else {
        assigned.set(c, i % 2 === 0 ? AI_STRATEGY.KILL_NEARBY : AI_STRATEGY.DEMOLISH_FORTIFY);
      }
    }

    for (const [ch, strat] of assigned.entries()) {
      this._setStrategy(ch, strat);
    }
  }

  _setStrategy(character, strategy) {
    if (!character || character.aiStrategy === strategy) return;
    character.aiStrategy = strategy;
    this.scene?.events?.emit(SIM_EVENTS.STRATEGY_CHANGED, {
      character,
      teamId: character.teamId,
      strategy,
      source: 'leader_ai',
    });
  }
}
