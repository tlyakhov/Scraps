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
import { MatchSimulation } from '../sim/MatchSimulation.js';

import { HeadlessScrap } from '../sim/HeadlessScrap.js';
import { aggregateHeadlessReports } from '../sim/headlessReports.js';
import { createFlagBits, defineBitmaskAccessors } from '../core/bitmask.js';

export { HeadlessScrap, aggregateHeadlessReports };

/**
 * 9-bit state bitmask for `HeadlessBattleSimulator`.
 * Packs match lifecycle, option, and turn shot-continuation flags into a single integer (`this.stateFlags`).
 */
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



/**
 * Full-match Headless Battle Simulator implementing the BattleScene contract with zero rendering.
 */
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
    this._activeTurnEntry = null;

    this.phase = BATTLE_PHASE.TURN_INTRO;
    this._phaseElapsedSec = 0;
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
    this.stateFlags &= ~HEADLESS_SIM_FLAGS.TURN_SHOT_STATE_MASK;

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
    if ((this.stateFlags & HEADLESS_SIM_FLAGS.TURN_ENDED_BY_DAMAGE) !== 0) return;
    const wasPlaying = this.phase === BATTLE_PHASE.PLAYING;
    const wasRetreat = this.phase === BATTLE_PHASE.RETREAT;
    const wasFiringResumable =
      this.phase === BATTLE_PHASE.FIRING &&
      (this.stateFlags & HEADLESS_SIM_FLAGS.SHOT_CONTINUATION_MASK) !== 0;
    if (!wasPlaying && !wasRetreat && !wasFiringResumable) return;

    this.stateFlags =
      (this.stateFlags & ~HEADLESS_SIM_FLAGS.SHOT_CONTINUATION_MASK) |
      HEADLESS_SIM_FLAGS.TURN_ENDED_BY_DAMAGE;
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
    this.telemetry.explosions += 1;
    return this.sim.createExplosion(x, y, opts);
  }

  _resolveScrapCollisions() {
    this.sim.resolveScrapCollisions({
      enableRagdollOnHit: false,
      timestamp: this.simTime,
    });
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
