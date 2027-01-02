'use strict';

/**
 * Maximum-Speed Headless Real-Time CTF Simulator (Zero Rendering / Zero DOM / Zero Phaser).
 *
 * Drives complete real-time Capture the Flag matches through the production simulation stack
 * (`TerrainPhysics`, `PhysicsWorld`, `FlagSystem`, `WeaponSystem`, `TeamAIManager`,
 * `TeamLeaderAI`, `MatchSimulation`, `HeadlessCharacter`).
 */

import {
  BATTLE_PHASE,
  CTF_CONFIG,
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
import { TeamAIManager, AI_DIFFICULTY_ORDER } from './ai.js';
import { MatchSimulation } from '../sim/MatchSimulation.js';
import { FlagSystem } from '../sim/FlagSystem.js';
import { HeadlessCharacter } from '../sim/HeadlessCharacter.js';
import { aggregateHeadlessReports } from '../sim/headlessReports.js';
import { SIM_EVENTS } from '../ecs/eventBus.js';
import { createFlagBits, defineBitmaskAccessors } from '../core/bitmask.js';

export { HeadlessCharacter, aggregateHeadlessReports };

const HEADLESS_SIM_FLAG_BITS = createFlagBits([
  'MATCH_RUNNING',
  'FINISHED',
  'CANCELLED',
]);

export const HEADLESS_SIM_FLAGS = Object.freeze({
  ...HEADLESS_SIM_FLAG_BITS,
});

export const HEADLESS_SIM_CONFIG = Object.freeze({
  FIXED_DT: FIXED_TIMESTEP_DT,
  DEFAULT_MAX_SIM_SEC: 240,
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
    this.maxSimSec = Math.max(15, options.maxSimSec ?? HEADLESS_SIM_CONFIG.DEFAULT_MAX_SIM_SEC);
    this.fixedDt = options.fixedDt ?? HEADLESS_SIM_CONFIG.FIXED_DT;
    this.stateFlags = HEADLESS_SIM_FLAGS.MATCH_RUNNING;

    const metrics = resolveWorldMetrics(this.rules);
    Object.assign(this, {
      worldW: metrics.worldW,
      worldH: metrics.worldH,
      waterY: metrics.waterY,
      targetWaterY: metrics.waterY,
      gravity: metrics.gravity,
      maxWind: this.rules.maxWind,
      fixedWind: Number.isFinite(options.fixedWind) ? options.fixedWind : null,
      themeId: this.rules.themeId && this.rules.themeId !== 'random' ? this.rules.themeId : 'meadow',
      activeSlotIds: TEAM_SLOT_IDS.slice(0, this.rules.teamCount),
      slotConfigs: {},
      _delayedCalls: [],
      simTime: 0,
      matchTimeSec: 0,
      windShiftTimer: CTF_CONFIG.WIND_SHIFT_INTERVAL_SEC,
      tickCount: 0,
      wind: Number.isFinite(options.fixedWind) ? options.fixedWind : 0,
      targetWind: Number.isFinite(options.fixedWind) ? options.fixedWind : 0,
      phase: BATTLE_PHASE.LIVE,
      winnerSlot: null,
      outcome: null,
      winReason: null,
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
    this.teamStats = {};
    const teamSpecs = [];
    for (const slotId of this.activeSlotIds) {
      const tr = getTeamRule(this.rules, slotId);
      this._initialTeamCounts[slotId] = tr.count;
      this.teamStats[slotId] = {
        slotId, name: this.slotConfigs[slotId].name, aiSkill: this.slotConfigs[slotId].aiSkill,
        shotsFired: 0, shotsHit: 0, enemyDamage: 0, selfDamage: 0, friendlyDamage: 0,
        fallDamageTaken: 0, kills: 0, selfKills: 0, drownKills: 0, waterSuicides: 0,
        flagCaptures: 0, flagPickups: 0, flagReturns: 0, weaponsUsed: {},
      };
      teamSpecs.push({ slotId, count: tr.count, spread: tr.spread });
    }

    const flagBases = this.terrainPhysics.findTeamFlagBases(this.activeSlotIds);
    const teamSpawns =
      this.rules.spawnLayout === 'mixed'
        ? this.terrainPhysics.findMultiTeamSpawnPoints(teamSpecs, { spawnLayout: 'mixed' })
        : this.terrainPhysics.findTeamBaseSpawns(teamSpecs, flagBases);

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

    this.flagSystem = new FlagSystem({
      ecs: this.ecs,
      events: this.events,
      targetScore: this.rules.targetScore,
      autoReturnSec: this.rules.flagReturnTime,
      classicReturnRule: this.rules.classicCtfReturnRule,
    });
    const teamMetaMap = {};
    for (const slotId of this.activeSlotIds) {
      teamMetaMap[slotId] = {
        name: this.slotConfigs[slotId].name,
        colorHex: TEAMS[slotId]?.color || '#D65A47',
      };
    }
    this.flagSystem.initFlags(this.activeSlotIds, flagBases, teamMetaMap);

    this.weapons = new WeaponSystem(this);
    this.aiManager = new TeamAIManager(this);
    this.aiManager.initForMatch(this.characters, this.slotConfigs, null);

    this.telemetry = {
      explosions: 0, nanErrors: 0, totalDamage: 0, totalEnemyDamage: 0,
      totalSelfDamage: 0, totalFriendlyDamage: 0, totalShots: 0, totalKills: 0,
      drownings: 0, waterSuicides: 0, flagCaptures: 0, flagPickups: 0, flagReturns: 0,
      weaponsUsed: {}, utilitiesUsed: {}, weaponDamage: {},
    };

    this.events.on(SIM_EVENTS.FLAG_PICKED_UP, ({ carrier }) => {
      this.telemetry.flagPickups += 1;
      if (carrier && this.teamStats[carrier.teamId]) this.teamStats[carrier.teamId].flagPickups += 1;
    });
    this.events.on(SIM_EVENTS.FLAG_RETURNED, ({ returnedBy }) => {
      this.telemetry.flagReturns += 1;
      if (returnedBy && this.teamStats[returnedBy.teamId]) this.teamStats[returnedBy.teamId].flagReturns += 1;
    });
    this.events.on(SIM_EVENTS.FLAG_CAPTURED, ({ scoringTeam }) => {
      this.telemetry.flagCaptures += 1;
      if (this.teamStats[scoringTeam]) this.teamStats[scoringTeam].flagCaptures += 1;
    });

    this._wallStartMs = nowMs();
    this._wallEndMs = null;
  }

  emitHudState() {}
  spawnSmokePuff() {}
  spawnWaterSplash() {}
  spawnPaperConfetti() {}
  spawnDamageNumber() {}
  recordTeamDamage() {}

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

  fireCharacterWeapon(character, powerRatio, targetPoint = null) {
    if (!character?.alive) return false;
    const weapon = character.getSelectedWeapon();
    const result = this.weapons.fireWeapon(character, powerRatio, targetPoint);
    if (!result.fired) return false;

    const tStat = this.teamStats[character.teamId];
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
    character.ensureValidWeapon();
    return true;
  }

  recordDamageEvent(victim, amount, hitSource = null) {
    if (!this.matchRunning || amount <= 0) return;
    const dmg = Math.round(amount);
    this.telemetry.totalDamage += dmg;

    const atkTeam = hitSource?.attackerTeamId || null;
    const atkId = hitSource?.attackerCharacterId || null;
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
          tStat.shotsHit += 1;
        }
        if (weaponId) this.telemetry.weaponDamage[weaponId] = (this.telemetry.weaponDamage[weaponId] || 0) + dmg;
      } else {
        const key = atkId && atkId === victim.id ? 'selfDamage' : 'friendlyDamage';
        this.telemetry[key === 'selfDamage' ? 'totalSelfDamage' : 'totalFriendlyDamage'] += dmg;
        if (tStat) tStat[key] += dmg;
      }
    }
  }

  recordCharacterElimination(victim, fromWater) {
    if (!this.matchRunning) return;
    this.flagSystem?.handleCarrierEliminated(victim, { drowned: fromWater, waterY: this.waterY });
    this.telemetry.totalKills += 1;
    if (fromWater) this.telemetry.drownings += 1;

    const recentHit = victim.lastHitInfo && this.simTime - victim.lastHitInfo.simTime < 12.0 ? victim.lastHitInfo : null;
    const creditTeam = recentHit?.attackerTeamId && recentHit.attackerTeamId !== victim.teamId ? recentHit.attackerTeamId : null;

    if (creditTeam && this.teamStats[creditTeam]) {
      this.teamStats[creditTeam].kills += 1;
      if (fromWater) this.teamStats[creditTeam].drownKills += 1;
    } else if (this.teamStats[victim.teamId]) {
      this.teamStats[victim.teamId].selfKills += 1;
      if (fromWater) {
        this.teamStats[victim.teamId].waterSuicides += 1;
        this.telemetry.waterSuicides += 1;
      }
    }
  }

  createExplosion(x, y, opts = {}) {
    this.telemetry.explosions += 1;
    return this.sim.createExplosion(x, y, opts);
  }

  _finishMatch(winnerSlot, outcome, winReason = outcome) {
    if (this.finished) return;
    this.finished = true;
    this.matchRunning = false;
    this.winnerSlot = winnerSlot;
    this.outcome = outcome;
    this.winReason = winReason;
    this.phase = BATTLE_PHASE.GAME_OVER;
    this._wallEndMs = nowMs();
    this.aiManager?.destroy();
  }

  stepTick() {
    if (this.finished) return false;
    const dt = this.fixedDt;
    this.simTime += dt;
    this.tickCount += 1;
    this.time.now = this.simTime * 1000;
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
    this.sim.resolveCharacterCollisions({ enableRagdollOnHit: false, timestamp: this.simTime });

    if (this.matchRunning) {
      this.sim.stepRealTimeMatch(dt, {
        isTrainingMode: false,
        fixedWind: this.fixedWind !== null,
        onGameOver: (winnerSlot, reason) => {
          this._finishMatch(winnerSlot, winnerSlot !== 'draw' ? 'win' : 'draw', reason);
        },
        onLiveTick: (stepDt) => {
          this.aiManager.update(stepDt, null);
        },
      });
    }

    if (!this.finished && this.simTime >= this.maxSimSec) {
      // On time cap, highest flag score wins (or draw if tied)
      const scores = this.flagSystem.getAllScores();
      let bestSlot = 'draw';
      let bestScore = -1;
      let tied = false;
      for (const slotId of this.activeSlotIds) {
        const sc = scores[slotId] || 0;
        if (sc > bestScore) {
          bestScore = sc;
          bestSlot = slotId;
          tied = false;
        } else if (sc === bestScore) {
          tied = true;
        }
      }
      this._finishMatch(tied ? 'draw' : bestSlot, 'timeout', tied ? 'draw' : 'score_lead');
    }
    return !this.finished;
  }

  stepBatch(maxTicks = 600) {
    let executed = 0;
    while (!this.finished && executed < maxTicks) {
      this.stepTick();
      executed++;
    }
    return { executed, finished: this.finished, simTimeSec: this.simTime, scores: this.flagSystem.getAllScores() };
  }

  runToCompletion() {
    while (!this.finished) this.stepTick();
    return this.getReport();
  }

  getReport() {
    const wallTimeMs = Math.max(0.1, (this._wallEndMs ?? nowMs()) - this._wallStartMs);
    const scores = this.flagSystem ? this.flagSystem.getAllScores() : {};
    const teams = this.activeSlotIds.map((slotId) => {
      const st = this.teamStats[slotId];
      const alive = this.characters.filter((s) => s.teamId === slotId && s.alive);
      return {
        ...st,
        score: scores[slotId] || 0,
        accuracyPct: st.shotsFired > 0 ? Math.min(100, Math.round((st.shotsHit / st.shotsFired) * 100)) : 0,
        remainingAlive: alive.length,
        remainingHp: alive.reduce((sum, s) => sum + s.hp, 0),
        isWinner: this.winnerSlot === slotId,
      };
    });

    const selfDamageRatio = this.telemetry.totalSelfDamage / Math.max(1, this.telemetry.totalDamage);
    const anomalies = [];
    if (this.telemetry.nanErrors > 0) anomalies.push(`NaN physics coordinates (${this.telemetry.nanErrors})`);

    return {
      seed: this.seed,
      archetype: this.rules.terrainArchetype,
      biomeMix: this.rules.biomeMix,
      teamCount: this.rules.teamCount,
      winnerSlot: this.winnerSlot,
      winReason: this.winReason,
      winnerSkill: this.winnerSlot && this.slotConfigs[this.winnerSlot] ? this.slotConfigs[this.winnerSlot].aiSkill : null,
      outcome: this.outcome,
      scores,
      targetScore: this.flagSystem?.targetScore ?? this.rules.targetScore,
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
});

export const runHeadlessMatch = (options = {}) => new HeadlessBattleSimulator(options).runToCompletion();

export function runHeadlessBatch({ matchCount = 4, baseSeed = 4001, seedStep = 137, ...matchOptions } = {}) {
  const reports = [];
  for (let i = 0; i < matchCount; i++) {
    reports.push(runHeadlessMatch({ ...matchOptions, seed: baseSeed + i * seedStep }));
  }
  return aggregateHeadlessReports(reports);
}
