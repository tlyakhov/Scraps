'use strict';

/**
 * Maximum-Speed Headless AI-vs-AI Battle Simulator (Zero Rendering / Zero DOM / Zero Phaser).
 *
 * Drives complete Scraps matches through the real production simulation stack
 * (`TerrainPhysics`, `PhysicsWorld`, `WeaponSystem`, `AIController`, `MatchSimulation`, `HeadlessCharacter`).
 */

import {
  BATTLE_PHASE,
  TURN_CONFIG,
  DAMAGE_CAUSE,
  TEAM_SLOT_IDS,
  TEAMS,
  ALL_SPECIES_IDS,
  SPECIES_CONFIG,
} from './constants.js';
import {
  DEFAULT_MATCH_RULES,
  normalizeMatchRules,
  getTeamRule,
  resolveWorldMetrics,
} from './matchConfig.js';
import { TerrainPhysics } from './terrainPhysics.js';
import { PhysicsWorld, FIXED_TIMESTEP_DT } from '../physics/index.js';
import { WeaponSystem } from './projectiles.js';
import { AIController, AI_DIFFICULTY_ORDER } from './ai.js';
import { MatchSimulation } from '../sim/MatchSimulation.js';
import { HeadlessCharacter } from '../sim/HeadlessCharacter.js';
import { aggregateHeadlessReports } from '../sim/headlessReports.js';
import { createFlagBits, defineBitmaskAccessors } from '../core/bitmask.js';

export { HeadlessCharacter, aggregateHeadlessReports };

const HEADLESS_SIM_FLAG_BITS = createFlagBits([
  'MATCH_RUNNING',
  'FINISHED',
  'CANCELLED',
  'FAST_INTRO',
  'RECORD_TURN_LOG',
  'ALLOW_RETREAT_AFTER_SHOT',
  'RESUME_PLAYING_AFTER_SHOT',
  'MULTI_SHOT_ACTIVE',
  'TURN_ENDED_BY_DAMAGE',
]);

export const HEADLESS_SIM_FLAGS = Object.freeze({
  ...HEADLESS_SIM_FLAG_BITS,
  SHOT_CONTINUATION_MASK:
    HEADLESS_SIM_FLAG_BITS.ALLOW_RETREAT_AFTER_SHOT |
    HEADLESS_SIM_FLAG_BITS.RESUME_PLAYING_AFTER_SHOT |
    HEADLESS_SIM_FLAG_BITS.MULTI_SHOT_ACTIVE,
  TURN_SHOT_STATE_MASK:
    HEADLESS_SIM_FLAG_BITS.ALLOW_RETREAT_AFTER_SHOT |
    HEADLESS_SIM_FLAG_BITS.RESUME_PLAYING_AFTER_SHOT |
    HEADLESS_SIM_FLAG_BITS.MULTI_SHOT_ACTIVE |
    HEADLESS_SIM_FLAG_BITS.TURN_ENDED_BY_DAMAGE,
});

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
const nowMs = () => (typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now());

/** Lightweight chainable Phaser DisplayObject / Graphics stub via Proxy. */
function makeNoopDisplayObj(x = 0, y = 0) {
  const state = { x, y, alpha: 1, scaleX: 1, scaleY: 1, rotation: 0, visible: true, destroyed: false };
  const proxy = new Proxy(state, {
    get(target, prop) {
      if (prop in target) return target[prop];
      if (prop === 'setPosition') return (nx, ny) => ((target.x = nx), (target.y = ny), proxy);
      if (prop === 'setScale') return (sx, sy = sx) => ((target.scaleX = sx), (target.scaleY = sy), proxy);
      if (prop === 'setRotation') return (r) => ((target.rotation = r), proxy);
      if (prop === 'setAlpha') return (a) => ((target.alpha = a), proxy);
      if (prop === 'setVisible') return (v) => ((target.visible = !!v), proxy);
      if (prop === 'destroy') return () => { target.destroyed = true; };
      return () => proxy;
    },
  });
  return proxy;
}

export class HeadlessBattleSimulator {
  constructor(options = {}) {
    const rawRules = options.rules || {};
    this.sim = new MatchSimulation(this);
    this.ecs = this.sim.ecs;
    this.events = this.sim.events;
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
    this.stateFlags =
      HEADLESS_SIM_FLAGS.MATCH_RUNNING |
      (options.recordTurnLog !== false ? HEADLESS_SIM_FLAGS.RECORD_TURN_LOG : 0) |
      (options.fastIntro !== false ? HEADLESS_SIM_FLAGS.FAST_INTRO : 0);

    const metrics = resolveWorldMetrics(this.rules);
    Object.assign(this, {
      worldW: metrics.worldW,
      worldH: metrics.worldH,
      waterY: metrics.waterY,
      targetWaterY: metrics.waterY,
      gravity: metrics.gravity,
      maxWind: this.rules.maxWind,
      turnDuration: this.rules.turnDuration,
      retreatDuration: this.rules.retreatDuration,
      fixedWind: Number.isFinite(options.fixedWind) ? options.fixedWind : null,
      themeId: this.rules.themeId && this.rules.themeId !== 'random' ? this.rules.themeId : 'meadow',
      activeSlotIds: TEAM_SLOT_IDS.slice(0, this.rules.teamCount),
      slotConfigs: {},
      _delayedCalls: [],
      simTime: 0,
      tickCount: 0,
      wind: 0,
      turnNumber: 0,
      currentTeamId: null,
      activeCharacter: null,
      turnTimer: this.rules.turnDuration,
      retreatTimer: 0,
      settleTimer: 0,
      introTimer: 0,
      shotsRemainingThisTurn: 1,
      _activeTurnEntry: null,
      phase: BATTLE_PHASE.TURN_INTRO,
      _phaseElapsedSec: 0,
      winnerSlot: null,
      outcome: null,
    });

    const { teamSkills = {}, teamNames = {}, teamSpecies = {} } = options;
    const fallbackSkills = ['medium', 'medium', 'hard', 'easy'];
    for (let i = 0; i < this.activeSlotIds.length; i++) {
      const slotId = this.activeSlotIds[i];
      this.slotConfigs[slotId] = {
        slotId,
        name: teamNames[slotId] || TEAMS[slotId]?.name || slotId,
        isAI: true,
        aiSkill: AI_DIFFICULTY_ORDER.includes(teamSkills[slotId]) ? teamSkills[slotId] : fallbackSkills[i],
        species:
          Array.isArray(teamSpecies[slotId]) && teamSpecies[slotId].length > 0
            ? teamSpecies[slotId]
            : DEFAULT_TEAM_SPECIES[slotId] || ALL_SPECIES_IDS.slice(0, 4),
      };
    }

    // Minimal no-op Phaser stubs consumed by WeaponSystem
    this.time = {
      now: 0,
      delayedCall: (delayMs, cb) => {
        const entry = {
          fireAt: this.simTime + Math.max(0, (delayMs || 0) / 1000),
          cb,
          cancelled: false,
          remove() { this.cancelled = true; },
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
        if (typeof cfg?.onComplete === 'function') this.time.delayedCall(cfg.duration || 0, cfg.onComplete);
        return { stop() {} };
      },
    };
    this.cameras = { main: { shake() {} } };
    this.terrainArt = { paintCrater() {}, paintWoodenBarrier() {} };
    this.fx = { clearAirstrikeReticle() {}, playExplosionFx() {} };

    const layout = PRESET_LAYOUTS.has(this.rules.terrainArchetype) ? this.rules.terrainArchetype : 'random';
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
        slotId, name: this.slotConfigs[slotId].name, aiSkill: this.slotConfigs[slotId].aiSkill,
        turnsTaken: 0, shotsFired: 0, shotsHit: 0, enemyDamage: 0, selfDamage: 0, friendlyDamage: 0,
        fallDamageTaken: 0, kills: 0, selfKills: 0, drownKills: 0, waterSuicides: 0,
        turnsTimedOut: 0, noActionTurns: 0, weaponsUsed: {},
      };
      teamSpecs.push({ slotId, count: tr.count, spread: tr.spread });
    }

    const teamSpawns = this.terrainPhysics.findMultiTeamSpawnPoints(teamSpecs, { spawnLayout: this.rules.spawnLayout });
    this.characters = [];
    for (const slotId of this.activeSlotIds) {
      const tr = getTeamRule(this.rules, slotId);
      const cfg = this.slotConfigs[slotId];
      const pts = teamSpawns[slotId] || [];
      for (let idx = 0; idx < tr.count; idx++) {
        const sp = cfg.species[idx % cfg.species.length];
        const pt = pts[idx] || { x: this.worldW * 0.5, y: this.waterY - 220 };
        this.characters.push(
          new HeadlessCharacter(this, {
            id: `${slotId}_${idx}`, teamId: slotId, isAI: true, species: sp,
            name: `${SPECIES_CONFIG[sp]?.defaultName || sp}${idx > 0 ? idx + 1 : ''}`,
            x: pt.x, y: pt.y, facing: pt.x < this.worldW * 0.5 ? 1 : -1,
            maxHp: tr.startHp, hp: tr.startHp, ammoMode: this.rules.ammoMode,
          })
        );
      }
    }

    this.weapons = new WeaponSystem(this);
    this.ai = new AIController(this, this.slotConfigs[this.activeSlotIds[0]]?.aiSkill || 'medium');
    this.telemetry = {
      explosions: 0, ragdollTriggers: 0, nanErrors: 0, phaseStalls: 0,
      totalDamage: 0, totalEnemyDamage: 0, totalSelfDamage: 0, totalFriendlyDamage: 0,
      totalShots: 0, totalKills: 0, drownings: 0, suddenDeathDrowns: 0, waterSuicides: 0,
      turnsTimedOut: 0, noActionTurns: 0, weaponsUsed: {}, utilitiesUsed: {}, weaponDamage: {}, turnLog: [],
    };
    this._wallStartMs = nowMs();
    this._wallEndMs = null;
    this._beginNextTurn();
  }

  emitHudState() {}
  spawnSmokePuff() {}
  spawnWaterSplash() {}
  spawnPaperConfetti() {}
  spawnDamageNumber() {}
  recordTeamDamage() {}

  _setPhase(nextPhase) {
    this.phase = nextPhase;
    this._phaseElapsedSec = 0;
  }

  _flushDelayedCalls() {
    for (let i = 0; i < this._delayedCalls.length; ) {
      const entry = this._delayedCalls[i];
      if (entry.cancelled) {
        this._delayedCalls.splice(i, 1);
      } else if (this.simTime >= entry.fireAt) {
        this._delayedCalls.splice(i, 1);
        try { entry.cb(); } catch { /* ignore stub callbacks */ }
      } else {
        i++;
      }
    }
  }

  _finalizeActiveTurnLog() {
    const entry = this._activeTurnEntry;
    if (!entry) return;
    if (!entry.fired && !entry.timedOut && !entry.endedByDamage) {
      this.telemetry.noActionTurns += 1;
      if (this.teamStats[entry.teamId]) this.teamStats[entry.teamId].noActionTurns += 1;
    }
    if (this.recordTurnLog) this.telemetry.turnLog.push(entry);
    this._activeTurnEntry = null;
  }

  _beginNextTurn() {
    this._finalizeActiveTurnLog();
    const next = this.sim.selectNextTurnActor({
      activeSlotIds: this.activeSlotIds,
      currentTeamId: this.currentTeamId,
      teamTurnIndex: this.teamTurnIndex,
      characters: this.characters,
      initialTeamCounts: this._initialTeamCounts,
    });
    if (next.gameOver) return this._finishMatch(next.winnerSlot, next.winnerSlot !== 'draw' ? 'win' : 'draw');
    if (this.turnNumber >= this.maxTurns) return this._finishMatch('draw', 'timeout');

    const slotCfg = this.slotConfigs[next.nextTeamId];
    this.sim.activateTurnActor(next.nextTeamId, next.nextCharacter, {
      fixedWind: this.fixedWind,
      aiSkill: slotCfg?.aiSkill || 'medium',
    });
    if (this.teamStats[this.currentTeamId]) this.teamStats[this.currentTeamId].turnsTaken += 1;

    this._activeTurnEntry = {
      turn: this.turnNumber, teamId: this.currentTeamId, aiSkill: slotCfg?.aiSkill || 'medium',
      characterId: next.nextCharacter.id, characterName: next.nextCharacter.name, species: next.nextCharacter.species,
      wind: this.wind, fired: false, weaponId: null, weaponKind: null, power: null,
      enemyDamage: 0, selfDamage: 0, friendlyDamage: 0, kills: 0, timedOut: false, endedByDamage: false, shotCredited: false,
    };
    this._setPhase(BATTLE_PHASE.TURN_INTRO);
    this.introTimer = this.fastIntro ? HEADLESS_SIM_CONFIG.FAST_INTRO_SEC : TURN_CONFIG.INTRO_DURATION_SEC;
  }

  endTurnEarly() {
    this.sim.endTurnEarly({ settleSec: 0.2 });
  }

  fireActiveWeapon(powerRatio, targetPoint = null) {
    if (!this.activeCharacter?.alive) return false;
    const weapon = this.activeCharacter.getSelectedWeapon();
    const result = this.weapons.fireWeapon(this.activeCharacter, powerRatio, targetPoint);
    if (!result.fired) return false;

    const tStat = this.teamStats[this.activeCharacter.teamId];
    if (weapon) {
      this.telemetry.weaponsUsed[weapon.id] = (this.telemetry.weaponsUsed[weapon.id] || 0) + 1;
      if (tStat) tStat.weaponsUsed[weapon.id] = (tStat.weaponsUsed[weapon.id] || 0) + 1;
      if (weapon.utility) {
        this.telemetry.utilitiesUsed[weapon.id] = (this.telemetry.utilitiesUsed[weapon.id] || 0) + 1;
      } else {
        this.telemetry.totalShots += 1;
        if (tStat) tStat.shotsFired += 1;
      }
    }
    if (this._activeTurnEntry) {
      Object.assign(this._activeTurnEntry, {
        fired: true,
        weaponId: weapon?.id || null,
        weaponKind: weapon?.kind || null,
        power: Number((powerRatio ?? 0).toFixed(2)),
      });
    }
    this.sim.resolveWeaponShot(weapon, result, { isTrainingMode: false });
    return true;
  }

  recordDamageEvent(victim, amount, hitSource = null) {
    if (!this.matchRunning || amount <= 0) return;
    const dmg = Math.round(amount);
    this.telemetry.totalDamage += dmg;

    const atkTeam = hitSource?.attackerTeamId || null;
    const atkId = hitSource?.attackerCharacterId || null;
    const weaponId = hitSource?.weaponId || null;
    const entry = this._activeTurnEntry;

    if (hitSource?.cause === DAMAGE_CAUSE.FALL && victim && this.teamStats[victim.teamId]) {
      this.teamStats[victim.teamId].fallDamageTaken += dmg;
    }

    if (atkTeam && victim) {
      const tStat = this.teamStats[atkTeam];
      const sameTurn = entry && entry.teamId === atkTeam;
      if (atkTeam !== victim.teamId) {
        this.telemetry.totalEnemyDamage += dmg;
        if (tStat) {
          tStat.enemyDamage += dmg;
          if (sameTurn && !entry.shotCredited) {
            entry.shotCredited = true;
            tStat.shotsHit += 1;
          }
        }
        if (weaponId) this.telemetry.weaponDamage[weaponId] = (this.telemetry.weaponDamage[weaponId] || 0) + dmg;
        if (sameTurn) entry.enemyDamage += dmg;
      } else {
        const key = atkId && atkId === victim.id ? 'selfDamage' : 'friendlyDamage';
        this.telemetry[key === 'selfDamage' ? 'totalSelfDamage' : 'totalFriendlyDamage'] += dmg;
        if (tStat) tStat[key] += dmg;
        if (sameTurn) entry[key] += dmg;
      }
    } else if (victim === this.activeCharacter && hitSource?.cause === DAMAGE_CAUSE.FALL) {
      this.telemetry.totalSelfDamage += dmg;
      if (this.teamStats[victim.teamId]) this.teamStats[victim.teamId].selfDamage += dmg;
    }

    if (victim && victim === this.activeCharacter) this._handleActiveCharacterTurnEndingDamage(victim);
  }

  _handleActiveCharacterTurnEndingDamage(character) {
    const { interrupted } = this.sim.interruptActiveTurnOnDamage(character);
    if (interrupted && this._activeTurnEntry) this._activeTurnEntry.endedByDamage = true;
  }

  recordCharacterElimination(victim, fromWater) {
    if (!this.matchRunning) return;
    this.telemetry.totalKills += 1;
    if (fromWater) this.telemetry.drownings += 1;
    if (fromWater && victim === this.activeCharacter) this._handleActiveCharacterTurnEndingDamage(victim);

    const recentHit = victim.lastHitInfo && this.simTime - victim.lastHitInfo.simTime < 12.0 ? victim.lastHitInfo : null;
    const creditTeam = recentHit?.attackerTeamId && recentHit.attackerTeamId !== victim.teamId ? recentHit.attackerTeamId : null;

    if (creditTeam && this.teamStats[creditTeam]) {
      this.teamStats[creditTeam].kills += 1;
      if (fromWater) this.teamStats[creditTeam].drownKills += 1;
      if (this._activeTurnEntry?.teamId === creditTeam) this._activeTurnEntry.kills += 1;
    } else if (this.teamStats[victim.teamId]) {
      const isSuddenDeathRise =
        this.rules.suddenDeathTurn > 0 &&
        this.turnNumber >= this.rules.suddenDeathTurn &&
        this.waterY < resolveWorldMetrics(this.rules).waterY - 4;
      if (fromWater && isSuddenDeathRise && victim !== this.activeCharacter) {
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
    this.telemetry.explosions += 1;
    return this.sim.createExplosion(x, y, opts);
  }

  _resolveCharacterCollisions() {
    this.sim.resolveCharacterCollisions({ enableRagdollOnHit: false, timestamp: this.simTime });
  }

  _updateTurnStateMachine(dt) {
    this._phaseElapsedSec += dt;
    if (this._phaseElapsedSec > HEADLESS_SIM_CONFIG.PHASE_STALL_TIMEOUT_SEC) {
      this.telemetry.phaseStalls += 1;
      this.ai.cancel();
      this._setPhase(BATTLE_PHASE.SETTLING);
      this.settleTimer = 0.05;
      this._beginNextTurn();
      return;
    }
    this.sim.stepTurnStateMachine(dt, {
      isTrainingMode: false,
      onTurnTimeout: () => {
        this.telemetry.turnsTimedOut += 1;
        if (this.teamStats[this.currentTeamId]) this.teamStats[this.currentTeamId].turnsTimedOut += 1;
        if (this._activeTurnEntry) this._activeTurnEntry.timedOut = true;
      },
    });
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

  stepTick() {
    if (this.finished) return false;
    const dt = this.fixedDt;
    this.simTime += dt;
    this.tickCount += 1;
    this.time.now = this.simTime * 1000;
    this.sim.stepSuddenDeathWater(dt);
    this._flushDelayedCalls();
    this.physicsWorld.wind = this.wind;
    this.physicsWorld.stepFixed(dt);
    this.weapons.update(dt);

    for (const s of this.characters) {
      if (!s.alive) continue;
      s.stepSimulation(dt);
      if (!Number.isFinite(s.x) || !Number.isFinite(s.y) || !Number.isFinite(s.vx) || !Number.isFinite(s.vy)) {
        this.telemetry.nanErrors += 1;
        s.die(true);
      }
    }
    this._resolveCharacterCollisions();
    if (this.matchRunning) this._updateTurnStateMachine(dt);
    if (!this.finished && this.simTime >= this.maxSimSec) this._finishMatch('draw', 'timeout');
    return !this.finished;
  }

  stepBatch(maxTicks = 600) {
    let executed = 0;
    while (!this.finished && executed < maxTicks) {
      this.stepTick();
      executed++;
    }
    return { executed, finished: this.finished, turnNumber: this.turnNumber, simTimeSec: this.simTime };
  }

  runToCompletion() {
    while (!this.finished) this.stepTick();
    return this.getReport();
  }

  getReport() {
    const wallTimeMs = Math.max(0.1, (this._wallEndMs ?? nowMs()) - this._wallStartMs);
    const teams = this.activeSlotIds.map((slotId) => {
      const st = this.teamStats[slotId];
      const alive = this.characters.filter((s) => s.teamId === slotId && s.alive);
      return {
        ...st,
        accuracyPct: st.shotsFired > 0 ? Math.round((st.shotsHit / st.shotsFired) * 100) : 0,
        remainingAlive: alive.length,
        remainingHp: alive.reduce((sum, s) => sum + s.hp, 0),
        isWinner: this.winnerSlot === slotId,
      };
    });

    const selfDamageRatio = this.telemetry.totalSelfDamage / Math.max(1, this.telemetry.totalDamage);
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
      speedupFactor: Number((this.simTime / (wallTimeMs / 1000)).toFixed(1)),
      ticks: this.tickCount,
      telemetry: { ...this.telemetry, selfDamageRatio: Number(selfDamageRatio.toFixed(3)) },
      teams,
      anomalies,
    };
  }
}

defineBitmaskAccessors(HeadlessBattleSimulator.prototype, 'stateFlags', {
  matchRunning: HEADLESS_SIM_FLAGS.MATCH_RUNNING,
  finished: HEADLESS_SIM_FLAGS.FINISHED,
  cancelled: HEADLESS_SIM_FLAGS.CANCELLED,
  fastIntro: HEADLESS_SIM_FLAGS.FAST_INTRO,
  recordTurnLog: HEADLESS_SIM_FLAGS.RECORD_TURN_LOG,
  _allowRetreatAfterShot: HEADLESS_SIM_FLAGS.ALLOW_RETREAT_AFTER_SHOT,
  _resumePlayingAfterShot: HEADLESS_SIM_FLAGS.RESUME_PLAYING_AFTER_SHOT,
  _multiShotActive: HEADLESS_SIM_FLAGS.MULTI_SHOT_ACTIVE,
  _turnEndedByDamage: HEADLESS_SIM_FLAGS.TURN_ENDED_BY_DAMAGE,
});

export const runHeadlessMatch = (options = {}) => new HeadlessBattleSimulator(options).runToCompletion();

export function runHeadlessBatch({ matchCount = 4, baseSeed = 4001, seedStep = 137, ...matchOptions } = {}) {
  const reports = [];
  for (let i = 0; i < matchCount; i++) {
    reports.push(runHeadlessMatch({ ...matchOptions, seed: baseSeed + i * seedStep }));
  }
  return aggregateHeadlessReports(reports);
}
