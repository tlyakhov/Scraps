'use strict';

import {
  WORLD_W,
  WORLD_H,
  WATER_Y,
  GRAVITY,
  MAX_WIND,
  TURN_DURATION,
  RETREAT_DURATION,
  TEAMS,
  TEAM_SLOT_IDS,
  MAP_THEMES,
  ALL_SPECIES_IDS,
  SPECIES_CONFIG,
  BATTLE_PHASE,
  CAMERA_CONFIG,
  TURN_CONFIG,
  COMBAT_CONFIG,
  DAMAGE_CAUSE,
  UTILITY_CONFIG,
  stepDayNightPhase,
  getAllWeaponDisplayNames,
} from './constants.js';
import {
  DEFAULT_MATCH_RULES,
  normalizeMatchRules,
  resolveWorldMetrics,
  getTeamRule,
  resolveSlotControl,
} from './matchConfig.js';
import {
  TRAINING_CONFIG,
  resolveTrainingWeaponIndex,
} from './trainingScenarios.js';
import { getDefaultAccessories } from '../art/accessories.js';
import {
  buildDioramaBackdrop,
  buildPaperOceanWaves,
} from '../art/envArt.js';
import { modularAssets } from '../art/modularAssetLoader.js';
import { generateWeaponAndProjectileTextures } from '../art/weaponArt.js';
import { TerrainArtRenderer } from '../art/terrainArt.js';
import { LandscapeLightingSystem } from '../art/lightingShader.js';
import { BattleEffectsPresenter } from '../art/battleEffects.js';
import { TerrainPhysics } from './terrainPhysics.js';
import { Scrap } from './scrap.js';
import { WeaponSystem } from './projectiles.js';
import { AIController } from './ai.js';
import { BattleInputController } from './inputController.js';
import { PaperMarineLife } from './marineLife.js';
import { PaperSkyBirds } from './skyBirds.js';
import { ScrapDebrisSystem } from './scrapDebris.js';
import { ActionReplayController } from './actionReplay.js';
import { PerfProfiler } from './perfProfiler.js';
import { graphicsSettings } from './graphicsSettings.js';
import { PhysicsWorld, FixedTimestepLoop, FIXED_TIMESTEP_DT } from '../physics/index.js';
import { teamStore } from './teamStore.js';
import { achievementStore } from './achievements.js';
import {
  customLevelStore,
  normalizeCustomLevel,
  EDITOR_PROP_KINDS,
} from './customLevelStore.js';
import { sfx } from '../audio/sfx.js';
import { scrapVoices } from '../audio/scrapVoices.js';
import { lofiMusic } from '../audio/lofiMusic.js';

/**
 * Main Phaser 4 Battle Scene for Scraps.
 * Orchestrates functional gameplay (turn state machine, input, camera, scoring)
 * while delegating all procedural art rendering cleanly to src/art/*.
 */
export class BattleScene extends Phaser.Scene {
  constructor() {
    super({ key: 'BattleScene' });
    this.hudCallbacks = null;
    this.selectedThemeId = 'random';
    const matchup = teamStore.getMatchup();
    this.activeSlotIds = [...matchup.activeSlotIds];
    this.slotConfigs = {};
    for (const slotId of TEAM_SLOT_IDS) {
      const t = matchup.slotTeams[slotId] || matchup.teamA;
      this.slotConfigs[slotId] = { ...t, slotId, isAI: t.type === 'cpu' };
    }
  }

  setHudCallbacks(callbacks) {
    this.hudCallbacks = callbacks;
  }

  create() {
    this.assetsReady = false;
    this._pendingStartOptions = null;
    this._pendingTestCase = null;
    this.activeTestCase = null;
    this.isCustomMode = false;
    this.rules = normalizeMatchRules(DEFAULT_MATCH_RULES);
    this.worldW = WORLD_W;
    this.worldH = WORLD_H;
    this.waterY = WATER_Y;
    this.targetWaterY = WATER_Y;
    this.gravity = GRAVITY;
    this.maxWind = MAX_WIND;
    this.turnDuration = TURN_DURATION;
    this.retreatDuration = RETREAT_DURATION;
    this.terrainSeed = 0;
    this.terrainSpec = { layout: 'random', craters: [] };
    this.carvedCraters = [];
    this._testCaseFixedWind = null;
    this._initialTeamCounts = { teamA: 4, teamB: 4 };
    this._initialTeamMaxHp = { teamA: 400, teamB: 400 };
    this.fieldAnimators = [];

    this.cameras.main.setBounds(0, 0, this.worldW, this.worldH);
    this.cameras.main.setBackgroundColor('#E8E4DA');

    this.isPaused = false;
    this.manualCamTimer = 0;
    this.camTargetX = WORLD_W / 2;
    this.camTargetY = 740;
    this.targetZoom = 1.05;

    this.inputController = new BattleInputController(this);
    this.simLoop = new FixedTimestepLoop({ fixedDt: FIXED_TIMESTEP_DT });
    this.actionReplay = new ActionReplayController(this);
    this.perf = new PerfProfiler();
    this._perfCountTick = 0;
    this._lastGameOverPayload = null;
    this.events.once('shutdown', () => this.inputController?.destroy());
    this.events.once('destroy', () => this.inputController?.destroy());

    this.scale.on('resize', () => this._updateDefaultZoom());

    this.matchRunning = false;
    this.phase = BATTLE_PHASE.TITLE;
    this.bgObjects = [];
    this.waterLayers = [];
    this.hangingClouds = [];
    this.scraps = [];
    this.terrainPhysics = null;
    this.physicsWorld = null;
    this.terrainArt = null;
    this.landscapeLighting = null;
    this.weapons = null;
    this.ai = null;
    this.marineLife = null;
    this.skyBirds = null;
    this.scrapDebris = null;
    this.fx = null;
    this.isTrainingMode = false;
    this.activeTrainingScenario = null;
    this._pendingTrainingScenario = null;
    this.lastMatchSetup = null;
    this.matchTelemetry = null;
    this.atmosphereTimeSec = 0;
    this.isEditorMode = false;
    this.editorLevel = null;
    this._pendingEditorLevel = null;
    this.editorUndoStack = [];
    this.editorTool = {
      tool: 'add',
      radius: 54,
      biome: 'grass',
      rectW: 180,
      rectH: 34,
      rectAngle: 0,
      boulderSize: 28,
      lightKind: 'streetlamp',
      propId: 'tree_pine',
      dayPhase: 0.18,
    };
    this._trainingDummyRespawnEvent = null;
    this._trainingPlayerRespawnEvent = null;

    const emitLoad = (info) => this.hudCallbacks?.onLoadProgress?.(info);
    const nextPaint = () =>
      new Promise((resolve) => {
        if (typeof requestAnimationFrame === 'function') {
          requestAnimationFrame(() => resolve());
        } else {
          setTimeout(resolve, 0);
        }
      });

    modularAssets
      .ensureLoaded(this, emitLoad)
      .then(async () => {
        emitLoad({ pct: 0.96, stage: 'weapons', label: 'Crafting paper arsenal…' });
        await nextPaint();
        generateWeaponAndProjectileTextures(this);

        emitLoad({ pct: 0.98, stage: 'diorama', label: 'Building paper diorama…' });
        await nextPaint();

        this.assetsReady = true;
        if (this._pendingEditorLevel !== null) {
          const lvl = this._pendingEditorLevel;
          this._pendingEditorLevel = null;
          this.startLevelEditor(lvl || null);
        } else if (this._pendingTrainingScenario) {
          const drill = this._pendingTrainingScenario;
          this._pendingTrainingScenario = null;
          this.startTrainingScenario(drill);
        } else if (this._pendingTestCase) {
          const tc = this._pendingTestCase;
          this._pendingTestCase = null;
          this.startTestCase(tc);
        } else if (this._pendingStartOptions) {
          const opts = this._pendingStartOptions;
          this._pendingStartOptions = null;
          this.startMatch(opts);
        } else {
          this._setupMatch('random', false);
        }

        emitLoad({ pct: 1.0, stage: 'ready', label: 'Diorama ready!', done: true });
      })
      .catch((err) => {
        console.error('Failed to load modular SVG/PNG assets:', err);
        emitLoad({ pct: 1.0, stage: 'error', label: 'Failed to load assets.', done: true });
      });
  }

  _updateDefaultZoom() {
    const cam = this.cameras.main;
    if (!cam) return;
    const minZoom = Math.max(
      CAMERA_CONFIG.MIN_ZOOM_FLOOR,
      cam.width / (this.worldW || WORLD_W),
      cam.height / (this.worldH || WORLD_H)
    );
    this.targetZoom = Phaser.Math.Clamp(this.targetZoom, minZoom, CAMERA_CONFIG.MAX_ZOOM);
  }

  togglePause() {
    this.setPaused(!this.isPaused);
  }

  setPaused(paused) {
    if (!this.matchRunning && paused) return;
    this.isPaused = !!paused;
    lofiMusic.setPaused(this.isPaused);
    if (this.tweens) {
      if (this.isPaused) this.tweens.pauseAll();
      else this.tweens.resumeAll();
    }
    if (this.hudCallbacks?.onPauseChange) {
      this.hudCallbacks.onPauseChange(this.isPaused);
    }
  }

  returnToTitle() {
    this.setPaused(false);
    this.activeTestCase = null;
    this.isTrainingMode = false;
    this.activeTrainingScenario = null;
    this.isEditorMode = false;
    this.inputController?.resetDragAndPaint();
    this.isCustomMode = false;
    this._testCaseFixedWind = null;
    this.demoSpeed = 1.0;
    this.simLoop?.setTimeScale(1.0);
    if (!this.assetsReady) return;
    this._setupMatch(this.selectedThemeId, false, DEFAULT_MATCH_RULES);
  }

  isAllAIMatch() {
    if (!this.matchRunning || this.isTrainingMode || this.isEditorMode) return false;
    const slots = this.activeSlotIds?.length ? this.activeSlotIds : ['teamA', 'teamB'];
    return slots.length >= 2 && slots.every((id) => !!this.slotConfigs?.[id]?.isAI);
  }

  setDemoSpeed(scale) {
    const allowed = [1, 2, 4];
    const next = allowed.includes(Number(scale)) ? Number(scale) : 1;
    this.demoSpeed = this.isAllAIMatch() ? next : 1;
    this.simLoop?.setTimeScale(this.demoSpeed);
    this.emitHudState();
    return this.demoSpeed;
  }

  startMatch(options = {}) {
    sfx.unlock();
    lofiMusic.unlockAndStart();
    lofiMusic.selectMatchTheme();
    this.setPaused(false);
    this.activeTestCase = null;
    this.isTrainingMode = false;
    this.activeTrainingScenario = null;
    this.isEditorMode = false;
    this.inputController?.resetDragAndPaint();
    this._testCaseFixedWind = null;
    if (!this.assetsReady) {
      this._pendingStartOptions = options;
      return;
    }

    const matchup = teamStore.getMatchup();
    const baseRules = options.rules
      ? normalizeMatchRules(options.rules)
      : normalizeMatchRules({
          ...DEFAULT_MATCH_RULES,
          teamCount: options.teamCount ?? matchup.teamCount ?? 2,
          themeId: typeof options === 'string' ? options : options.themeId || this.selectedThemeId,
          teamAControl: options.teamAControl ?? DEFAULT_MATCH_RULES.teamAControl,
          teamBControl: options.teamBControl ?? DEFAULT_MATCH_RULES.teamBControl,
          teamCControl: options.teamCControl ?? DEFAULT_MATCH_RULES.teamCControl,
          teamDControl: options.teamDControl ?? DEFAULT_MATCH_RULES.teamDControl,
          teamAScrapCount: options.teamAScrapCount ?? DEFAULT_MATCH_RULES.teamAScrapCount,
          teamBScrapCount: options.teamBScrapCount ?? DEFAULT_MATCH_RULES.teamBScrapCount,
          teamCScrapCount: options.teamCScrapCount ?? DEFAULT_MATCH_RULES.teamCScrapCount,
          teamDScrapCount: options.teamDScrapCount ?? DEFAULT_MATCH_RULES.teamDScrapCount,
        });

    this.selectedThemeId = baseRules.themeId;
    this.isCustomMode = !!options.isCustomMode;

    // Ensure teamStore has enough distinct teams when launching a 3- or 4-team match
    if (baseRules.teamCount > matchup.teamCount) {
      teamStore.setTeamCount(baseRules.teamCount);
    }
    const freshMatchup = teamStore.getMatchup();
    this.activeSlotIds = TEAM_SLOT_IDS.slice(0, baseRules.teamCount);
    this.slotConfigs = {};
    const slotTeamsSnapshot = {};
    for (const slotId of TEAM_SLOT_IDS) {
      const t =
        options.slotTeams?.[slotId] ||
        options[slotId] ||
        freshMatchup.slotTeams[slotId] ||
        freshMatchup.teamA;
      const cloned = {
        ...t,
        scraps: Array.isArray(t?.scraps)
          ? t.scraps.map((sc) => ({ ...sc, accessories: { ...(sc.accessories || {}) } }))
          : [],
      };
      slotTeamsSnapshot[slotId] = cloned;
      const controlMode = baseRules[`${slotId}Control`] || 'team';
      const resolvedCtrl = resolveSlotControl(cloned, controlMode);
      this.slotConfigs[slotId] = {
        ...cloned,
        slotId,
        type: resolvedCtrl.type,
        isAI: resolvedCtrl.isAI,
        aiSkill: resolvedCtrl.aiSkill,
      };
    }

    const allAi = this.activeSlotIds.every((id) => this.slotConfigs[id]?.isAI);
    this.demoSpeed = allAi && Number(options.demoSpeed) > 1 ? Number(options.demoSpeed) : 1.0;
    this.simLoop?.setTimeScale(this.demoSpeed);

    const customLevelName =
      this.isCustomMode && baseRules.customLevelId
        ? customLevelStore.getById(baseRules.customLevelId)?.name || null
        : null;
    const baseModeLabel = customLevelName
      ? `Custom Level • ${customLevelName}`
      : this.isCustomMode
        ? 'Full-Custom Match'
        : 'Standard Deathmatch';
    const modeLabel = allAi ? `${baseModeLabel} (AI vs AI Demo)` : baseModeLabel;

    this.lastMatchSetup = {
      kind: 'match',
      isCustomMode: this.isCustomMode,
      rules: { ...baseRules },
      slotTeams: slotTeamsSnapshot,
      modeLabel,
    };

    this._setupMatch(this.selectedThemeId, true, baseRules);
  }

  /**
   * Replays whatever match setup the player started with (Standard Deathmatch,
   * Full-Custom Mode with custom rules/level, Test Case, or Training Scenario).
   */
  replayLastSetup() {
    const setup = this.lastMatchSetup;
    if (!setup) {
      this.startMatch({ themeId: this.selectedThemeId, isCustomMode: this.isCustomMode });
      return;
    }
    switch (setup.kind) {
      case 'testcase':
        this.startTestCase(setup.testCase);
        return;
      case 'training':
        this.startTrainingScenario(setup.scenario);
        return;
      default:
        this.startMatch({
          rules: { ...setup.rules },
          slotTeams: setup.slotTeams,
          isCustomMode: setup.isCustomMode,
        });
        return;
    }
  }

  _createEmptyTeamLog() {
    return {
      damage: 0,
      selfDamage: 0,
      totalKills: 0,
      drownKills: 0,
      weaponKills: {},
      shotsFired: 0,
      shotsHit: 0,
      biggestHit: 0,
    };
  }

  _initMatchTelemetry(modeLabel = 'Standard Deathmatch') {
    const scrapStats = {};
    for (const s of this.scraps) {
      scrapStats[s.id] = {
        id: s.id,
        name: s.name,
        species: s.species,
        teamId: s.teamId,
        damageDealt: 0,
        kills: 0,
        shotsFired: 0,
        biggestHit: 0,
      };
    }
    this.matchTelemetry = {
      startTimeMs: performance.now(),
      modeLabel,
      totalShots: 0,
      totalDamage: 0,
      drownings: 0,
      fallDamageTotal: 0,
      biggestHit: null,
      weaponDamage: {},
      scrapStats,
      activeShotTeamId: null,
      activeShotCredited: false,
    };
  }

  _buildTeamRoster(teamCfg, count) {
    const roster = [];
    const base = Array.isArray(teamCfg?.scraps) ? teamCfg.scraps : [];
    const usedSpecies = new Set();
    const extraNames = ['Sprout', 'Pebble', 'Clover', 'Pip', 'Tofu', 'Acorn', 'Miso', 'Ziggy'];

    for (let i = 0; i < count; i++) {
      if (i < base.length) {
        roster.push(base[i]);
        usedSpecies.add(base[i].species);
      } else {
        const pool = ALL_SPECIES_IDS.filter((id) => !usedSpecies.has(id));
        const sp = pool.length > 0 ? pool[(i - base.length) % pool.length] : ALL_SPECIES_IDS[i % ALL_SPECIES_IDS.length];
        usedSpecies.add(sp);
        roster.push({
          species: sp,
          name: extraNames[(i - base.length) % extraNames.length] || SPECIES_CONFIG[sp].defaultName,
          accessories: getDefaultAccessories(sp),
        });
      }
    }
    return roster;
  }

  startTestCase(testCase) {
    if (!testCase) return;
    sfx.unlock();
    this.setPaused(false);
    if (!this.assetsReady) {
      this._pendingTestCase = testCase;
      return;
    }

    this._clearMatch();
    achievementStore.endMatchTracking();
    this.activeTestCase = JSON.parse(JSON.stringify(testCase));
    this.lastMatchSetup = {
      kind: 'testcase',
      testCase: JSON.parse(JSON.stringify(testCase)),
      modeLabel: `Test Case • ${testCase.name || 'Custom Case'}`,
    };
    this.isTrainingMode = false;
    this.activeTrainingScenario = null;
    this.isCustomMode = false;
    this.rules = normalizeMatchRules(DEFAULT_MATCH_RULES);
    this.worldW = WORLD_W;
    this.worldH = WORLD_H;
    this.waterY = WATER_Y;
    this.targetWaterY = WATER_Y;
    this.gravity = GRAVITY;
    this.maxWind = MAX_WIND;
    this.turnDuration = TURN_DURATION;
    this.retreatDuration = RETREAT_DURATION;
    this.cameras.main.setBounds(0, 0, this.worldW, this.worldH);
    this.theme = this._pickTheme(testCase.themeId || 'meadow');

    const backdrop = buildDioramaBackdrop(this, this.theme);
    this.bgObjects = backdrop.bgObjects;
    this.sunObj = backdrop.sunObj;
    this.moonObj = backdrop.moonObj;
    this.hangingClouds = backdrop.hangingClouds;
    this.fieldAnimators = backdrop.fieldAnimators || [];
    this.dayNight = backdrop.dayNight;

    const startPhase = Number.isFinite(Number(testCase.dayPhase))
      ? ((Number(testCase.dayPhase) % 1) + 1) % 1
      : 0.16;
    this.dayCycleStartOffset = startPhase;
    this.dayPhase = startPhase;
    this.targetDayPhase = startPhase;
    this._lastTodLabel = '';

    this.terrainSeed = Number(testCase.seed) || 1337;
    const initialCraters = Array.isArray(testCase.craters)
      ? testCase.craters.map((c) => ({ cx: c.cx, cy: c.cy, r: c.r }))
      : [];
    this.terrainSpec = {
      layout: testCase.layout || 'flat_cliff',
      themeId: this.theme.id,
      biomeMix: testCase.biomeMix || 'mixed',
      craters: initialCraters,
    };
    this.carvedCraters = initialCraters.map((c) => ({ ...c }));

    this.terrainPhysics = new TerrainPhysics(this.terrainSeed, this.terrainSpec);
    this.physicsWorld = new PhysicsWorld({
      gravity: this.gravity,
      wind: this.wind,
      terrain: this.terrainPhysics,
    });
    this.terrainArt = new TerrainArtRenderer(this, this.terrainPhysics, this.theme);
    this.landscapeLighting = new LandscapeLightingSystem(this, this.terrainArt);

    this.waterLayers = buildPaperOceanWaves(this, this.theme);
    this.marineLife = new PaperMarineLife(this);
    this.skyBirds = new PaperSkyBirds(this, {
      terrainArt: this.terrainArt,
      mountainRidges: backdrop.mountainRidges,
    });
    this.scrapDebris = new ScrapDebrisSystem(this, this.physicsWorld);

    this.fx = new BattleEffectsPresenter(this);
    this.fx.initWindLeaves(this.worldW, this.waterY);
    this._syncAmbientGraphicsVisibility();

    const scrapSpecs = Array.isArray(testCase.scraps) && testCase.scraps.length > 0
      ? testCase.scraps
      : [{ teamId: 'teamA', isAI: false, species: 'capybara', name: 'Biscuit', x: 1200, y: 800, snapToGround: true, facing: 1, hp: 100 }];

    const presentSlots = TEAM_SLOT_IDS.filter((slotId) =>
      scrapSpecs.some((s) => (TEAM_SLOT_IDS.includes(s.teamId) ? s.teamId : 'teamA') === slotId)
    );
    this.activeSlotIds = presentSlots.length >= 2 ? presentSlots : ['teamA', 'teamB'];

    this.slotConfigs = {};
    for (const slotId of TEAM_SLOT_IDS) {
      const specsForSlot = scrapSpecs.filter(
        (s) => (TEAM_SLOT_IDS.includes(s.teamId) ? s.teamId : 'teamA') === slotId
      );
      const allAI = specsForSlot.length > 0 && specsForSlot.every((s) => s.isAI);
      const pal = TEAMS[slotId] || TEAMS.teamA;
      this.slotConfigs[slotId] = {
        id: `tc_${slotId}`,
        name: `${pal.slotLabel || slotId} (Test)`,
        type: allAI ? 'cpu' : 'human',
        aiSkill: 'medium',
        slotId,
        isAI: allAI,
      };
    }

    this.scraps = scrapSpecs.map((spec, idx) => {
      const teamId = TEAM_SLOT_IDS.includes(spec.teamId) ? spec.teamId : 'teamA';
      const x = Phaser.Math.Clamp(Number(spec.x) || 1200 + idx * 120, 100, WORLD_W - 100);
      let y = Number(spec.y) || 780;
      if (spec.snapToGround !== false) {
        const groundY = this.terrainPhysics.findTopGroundY(x);
        if (groundY !== null) y = groundY;
      }
      return new Scrap(this, {
        id: `tc_${teamId}_${idx}`,
        teamId,
        isAI: !!spec.isAI,
        species: spec.species || 'capybara',
        name: spec.name || `Scrap ${idx + 1}`,
        accessories: spec.accessories || {},
        x,
        y,
        facing: Number(spec.facing) < 0 ? -1 : 1,
        hp: spec.hp ?? 100,
        selectedWeaponIndex: spec.selectedWeaponIndex ?? 0,
      });
    });

    this._initialTeamCounts = {};
    this._initialTeamMaxHp = {};
    this.teamTurnIndex = {};
    this.matchLog = {};
    for (const slotId of this.activeSlotIds) {
      const list = this.scraps.filter((s) => s.teamId === slotId);
      this._initialTeamCounts[slotId] = list.length;
      this._initialTeamMaxHp[slotId] = Math.max(
        100,
        list.reduce((sum, s) => sum + (s.maxHp || 100), 0)
      );
      this.teamTurnIndex[slotId] = -1;
      this.matchLog[slotId] = this._createEmptyTeamLog();
    }
    this._initMatchTelemetry(`Test Case • ${testCase.name || 'Custom Case'}`);

    this.weapons = new WeaponSystem(this);
    this.ai = new AIController(this, 'medium');

    const firstTeam = this.scraps[0]?.teamId || this.activeSlotIds[0] || 'teamA';
    const firstIdx = Math.max(0, this.activeSlotIds.indexOf(firstTeam));
    this.turnNumber = 0;
    this.currentTeamId =
      this.activeSlotIds[(firstIdx - 1 + this.activeSlotIds.length) % this.activeSlotIds.length];
    this.activeScrap = null;
    this.turnTimer = TURN_DURATION;
    this.lastTickSecond = 6;
    this.retreatTimer = 0;
    this.settleTimer = 0;
    this.introTimer = 0;
    this.shotsRemainingThisTurn = 1;
    this._testCaseFixedWind = Number.isFinite(Number(testCase.wind)) ? Math.round(Number(testCase.wind)) : 0;
    this.wind = this._testCaseFixedWind;

    this.matchStats = {
      turns: 0,
      themeName: `${this.theme.name} • ${testCase.name}`,
    };

    const cam = this.cameras.main;
    const minZoom = Math.max(
      CAMERA_CONFIG.MIN_ZOOM_FLOOR,
      cam.width / (this.worldW || WORLD_W),
      cam.height / (this.worldH || WORLD_H)
    );
    this.targetZoom = Phaser.Math.Clamp(cam.width / 1420, minZoom, 1.18);
    cam.setZoom(this.targetZoom);
    const first = this.scraps[0];
    cam.centerOn(first ? first.x : WORLD_W / 2, first ? first.y - 45 : 740);

    this.matchRunning = true;
    this._beginNextTurn();
  }

  reloadActiveTestCase() {
    if (this.activeTestCase) {
      this.startTestCase(this.activeTestCase);
    }
  }

  startTrainingScenario(scenario) {
    if (!scenario) return;
    sfx.unlock();
    this.setPaused(false);
    if (!this.assetsReady) {
      this._pendingTrainingScenario = scenario;
      return;
    }

    this._clearMatch();
    achievementStore.endMatchTracking();
    this.activeTestCase = null;
    this.isCustomMode = false;
    this.isTrainingMode = true;
    this.activeTrainingScenario = scenario;
    this.lastMatchSetup = {
      kind: 'training',
      scenario: { ...scenario },
      modeLabel: `Training • ${scenario.title}`,
    };
    this._testCaseFixedWind = null;

    this.rules = normalizeMatchRules({
      ...DEFAULT_MATCH_RULES,
      ammoMode: 'unlimited',
      dayCycleTurns: 0,
      retreatDuration: RETREAT_DURATION,
      suddenDeathTurn: 0,
    });
    this.worldW = WORLD_W;
    this.worldH = WORLD_H;
    this.waterY = WATER_Y;
    this.targetWaterY = WATER_Y;
    this.gravity = GRAVITY;
    this.maxWind = MAX_WIND;
    this.turnDuration = TURN_DURATION;
    this.retreatDuration = this.rules.retreatDuration;
    this.cameras.main.setBounds(0, 0, this.worldW, this.worldH);
    this.theme = this._pickTheme(scenario.themeId || 'meadow');

    const backdrop = buildDioramaBackdrop(this, this.theme);
    this.bgObjects = backdrop.bgObjects;
    this.sunObj = backdrop.sunObj;
    this.moonObj = backdrop.moonObj;
    this.hangingClouds = backdrop.hangingClouds;
    this.fieldAnimators = backdrop.fieldAnimators || [];
    this.dayNight = backdrop.dayNight;

    const startPhase = Number.isFinite(Number(scenario.dayPhase))
      ? ((Number(scenario.dayPhase) % 1) + 1) % 1
      : 0.16;
    this.dayCycleStartOffset = startPhase;
    this.dayPhase = startPhase;
    this.targetDayPhase = startPhase;
    this._lastTodLabel = '';

    this.terrainSeed = Number(scenario.seed) || 1101;
    this.terrainSpec = {
      layout: scenario.layout || 'training_range',
      themeId: this.theme.id,
      biomeMix: scenario.biomeMix || 'meadow_classic',
      craters: [],
    };
    this.carvedCraters = [];
    this.wind = Number.isFinite(Number(scenario.wind)) ? Math.round(Number(scenario.wind)) : 0;

    this.terrainPhysics = new TerrainPhysics(this.terrainSeed, this.terrainSpec);
    this.physicsWorld = new PhysicsWorld({
      gravity: this.gravity,
      wind: this.wind,
      terrain: this.terrainPhysics,
    });
    this.terrainArt = new TerrainArtRenderer(this, this.terrainPhysics, this.theme);
    this.landscapeLighting = new LandscapeLightingSystem(this, this.terrainArt);

    this.waterLayers = buildPaperOceanWaves(this, this.theme);
    this.marineLife = new PaperMarineLife(this);
    this.skyBirds = new PaperSkyBirds(this, {
      terrainArt: this.terrainArt,
      mountainRidges: backdrop.mountainRidges,
    });
    this.scrapDebris = new ScrapDebrisSystem(this, this.physicsWorld);
    this.fx = new BattleEffectsPresenter(this);
    this.fx.initWindLeaves(this.worldW, this.waterY);
    this._syncAmbientGraphicsVisibility();

    this.activeSlotIds = [TRAINING_CONFIG.PLAYER_TEAM_ID, TRAINING_CONFIG.DUMMY_TEAM_ID];
    this.slotConfigs = {
      [TRAINING_CONFIG.PLAYER_TEAM_ID]: {
        id: 'training_player',
        name: 'Trainee',
        type: 'human',
        aiSkill: 'medium',
        slotId: TRAINING_CONFIG.PLAYER_TEAM_ID,
        isAI: false,
      },
      [TRAINING_CONFIG.DUMMY_TEAM_ID]: {
        id: 'training_dummy',
        name: 'Target Dummy',
        type: 'human',
        aiSkill: 'easy',
        slotId: TRAINING_CONFIG.DUMMY_TEAM_ID,
        isAI: false,
      },
    };

    const playerScrap = this._createTrainingScrap('player');
    const dummyScrap = this._createTrainingScrap('dummy');
    this.scraps = [playerScrap, dummyScrap];

    this._initialTeamCounts = {
      [TRAINING_CONFIG.PLAYER_TEAM_ID]: 1,
      [TRAINING_CONFIG.DUMMY_TEAM_ID]: 1,
    };
    this._initialTeamMaxHp = {
      [TRAINING_CONFIG.PLAYER_TEAM_ID]: playerScrap.maxHp,
      [TRAINING_CONFIG.DUMMY_TEAM_ID]: dummyScrap.maxHp,
    };
    this.teamTurnIndex = {
      [TRAINING_CONFIG.PLAYER_TEAM_ID]: -1,
      [TRAINING_CONFIG.DUMMY_TEAM_ID]: -1,
    };
    this.matchLog = {
      [TRAINING_CONFIG.PLAYER_TEAM_ID]: { damage: 0, totalKills: 0, drownKills: 0, weaponKills: {} },
      [TRAINING_CONFIG.DUMMY_TEAM_ID]: { damage: 0, totalKills: 0, drownKills: 0, weaponKills: {} },
    };

    this.weapons = new WeaponSystem(this);
    this.ai = new AIController(this, 'easy');

    this.turnNumber = 0;
    this.currentTeamId = TRAINING_CONFIG.DUMMY_TEAM_ID;
    this.activeScrap = null;
    this.turnTimer = TURN_DURATION;
    this.lastTickSecond = 6;
    this.retreatTimer = 0;
    this.settleTimer = 0;
    this.introTimer = 0;
    this.shotsRemainingThisTurn = 1;
    this.matchStats = {
      turns: 0,
      themeName: `Training • ${scenario.title}`,
    };

    const cam = this.cameras.main;
    const minZoom = Math.max(
      CAMERA_CONFIG.MIN_ZOOM_FLOOR,
      cam.width / (this.worldW || WORLD_W),
      cam.height / (this.worldH || WORLD_H)
    );
    this.targetZoom = Phaser.Math.Clamp(cam.width / 1420, minZoom, 1.12);
    cam.setZoom(this.targetZoom);
    const midX = (playerScrap.x + dummyScrap.x) * 0.5;
    const midY = (playerScrap.y + dummyScrap.y) * 0.5 - 50;
    cam.centerOn(midX, midY);

    this.matchRunning = true;
    this._beginNextTurn();
  }

  _createTrainingScrap(role) {
    const sc = this.activeTrainingScenario;
    const isPlayer = role === 'player';
    const x = isPlayer ? sc.player.x : sc.dummy.x;
    const groundY = this.terrainPhysics.findTopGroundY(x);
    const y = groundY !== null ? groundY : this.waterY - 260;
    const species = isPlayer ? sc.species : sc.dummy.species;
    const weaponIdx = isPlayer ? resolveTrainingWeaponIndex(sc) : 0;

    return new Scrap(this, {
      id: `train_${role}_${Date.now().toString(36)}_${Math.floor(Math.random() * 999)}`,
      teamId: isPlayer ? TRAINING_CONFIG.PLAYER_TEAM_ID : TRAINING_CONFIG.DUMMY_TEAM_ID,
      isAI: false,
      species,
      name: isPlayer ? sc.scrapName : sc.dummy.name || 'Target Dummy',
      accessories: getDefaultAccessories(species),
      x,
      y,
      facing: isPlayer ? sc.player.facing : sc.dummy.facing,
      hp: isPlayer ? 100 : sc.dummy.hp || TRAINING_CONFIG.DUMMY_DEFAULT_HP,
      maxHp: isPlayer ? 100 : sc.dummy.hp || TRAINING_CONFIG.DUMMY_DEFAULT_HP,
      ammoMode: 'unlimited',
      selectedWeaponIndex: weaponIdx,
    });
  }

  _respawnTrainingScrap(role) {
    if (!this.isTrainingMode || !this.activeTrainingScenario || !this.matchRunning) return;
    const targetTeam =
      role === 'player' ? TRAINING_CONFIG.PLAYER_TEAM_ID : TRAINING_CONFIG.DUMMY_TEAM_ID;
    const prevWeaponIdx =
      role === 'player'
        ? this.scraps.find((s) => s.teamId === targetTeam)?.selectedWeaponIndex ??
          resolveTrainingWeaponIndex(this.activeTrainingScenario)
        : 0;

    // Remove dead Scrap(s) on this side and replace with a fresh full-HP Scrap
    for (let i = this.scraps.length - 1; i >= 0; i--) {
      if (this.scraps[i].teamId === targetTeam) {
        if (this.activeScrap === this.scraps[i]) this.activeScrap = null;
        this.scraps[i].destroy();
        this.scraps.splice(i, 1);
      }
    }

    const fresh = this._createTrainingScrap(role);
    if (role === 'player') {
      fresh.selectedWeaponIndex = prevWeaponIdx;
      this.scraps.unshift(fresh);
    } else {
      this.scraps.push(fresh);
    }

    this.spawnPaperConfetti(fresh.x, fresh.centerY, 14, ['#F7F1E3', '#E7BA5E', '#6D9C60']);
    this.spawnSmokePuff(fresh.x, fresh.centerY, 0.45, 0xfaf3e3);
    if (role === 'dummy') {
      this.spawnDamageNumber(fresh.x, fresh.y - 48, 'FRESH TARGET READY!', '#2E6F8E');
    } else {
      this.activeScrap = fresh;
      fresh.setActive(true);
    }
    this.emitHudState();
  }

  reloadActiveTrainingScenario() {
    if (this.isTrainingMode && this.activeTrainingScenario) {
      this.startTrainingScenario(this.activeTrainingScenario);
    }
  }

  selectTrainingFeaturedWeapon() {
    if (!this.isTrainingMode || !this.activeTrainingScenario || !this.activeScrap) return;
    const idx = resolveTrainingWeaponIndex(this.activeTrainingScenario);
    this.selectActiveWeapon(idx);
  }

  // ===========================================================================
  // CUSTOM LEVEL EDITOR MODE
  // ===========================================================================

  startLevelEditor(level = null) {
    sfx.unlock();
    this.setPaused(false);
    if (!this.assetsReady) {
      this._pendingEditorLevel = level || false;
      return;
    }

    this.activeTestCase = null;
    this.isTrainingMode = false;
    this.activeTrainingScenario = null;
    this.isCustomMode = false;
    this.matchRunning = false;
    this.isEditorMode = true;
    this.inputController?.resetDragAndPaint();
    this.editorUndoStack = [];
    this.editorLevel = level
      ? normalizeCustomLevel(JSON.parse(JSON.stringify(level)))
      : customLevelStore.createBlank('flat_island', 'meadow');

    this._rebuildEditorScene(false);
    this._notifyEditorState();
  }

  exitLevelEditor() {
    this.isEditorMode = false;
    this.inputController?.resetDragAndPaint();
    this.fx?.clearAirstrikeReticle();
    this.returnToTitle();
  }

  setEditorTool(patch = {}) {
    this.editorTool = { ...this.editorTool, ...patch };
    if (patch.dayPhase !== undefined && this.isEditorMode) {
      this.dayPhase = Number(patch.dayPhase) || 0.18;
      this.targetDayPhase = this.dayPhase;
    }
    this._notifyEditorState();
  }

  setEditorLevelMeta(patch = {}) {
    if (!this.isEditorMode || !this.editorLevel) return;
    const needsRebuild =
      (patch.themeId && patch.themeId !== this.editorLevel.themeId) ||
      (patch.basePreset && patch.basePreset !== this.editorLevel.basePreset);
    if (patch.name !== undefined) this.editorLevel.name = String(patch.name);
    if (patch.themeId) this.editorLevel.themeId = patch.themeId;
    if (patch.basePreset) this.editorLevel.basePreset = patch.basePreset;
    if (needsRebuild) {
      this._rebuildEditorScene(true);
    }
    this._notifyEditorState();
  }

  _pushEditorUndo() {
    if (!this.editorLevel) return;
    this.editorUndoStack.push(
      JSON.stringify({
        strokes: this.editorLevel.strokes,
        boulders: this.editorLevel.boulders,
        lights: this.editorLevel.lights,
        props: this.editorLevel.props,
      })
    );
    if (this.editorUndoStack.length > 40) this.editorUndoStack.shift();
  }

  editorUndo() {
    if (!this.isEditorMode || !this.editorLevel || this.editorUndoStack.length === 0) return false;
    const snap = JSON.parse(this.editorUndoStack.pop());
    this.editorLevel.strokes = snap.strokes || [];
    this.editorLevel.boulders = snap.boulders || [];
    this.editorLevel.lights = snap.lights || [];
    this.editorLevel.props = snap.props || [];
    this._rebuildEditorScene(true);
    this._notifyEditorState();
    return true;
  }

  editorClear() {
    if (!this.isEditorMode || !this.editorLevel) return;
    this._pushEditorUndo();
    this.editorLevel.strokes = [];
    this.editorLevel.boulders = [];
    this.editorLevel.lights = [];
    this.editorLevel.props = [];
    this._rebuildEditorScene(true);
    this._notifyEditorState();
  }

  saveCurrentEditorLevel() {
    if (!this.editorLevel) return null;
    const saved = customLevelStore.save(this.editorLevel);
    this.editorLevel = normalizeCustomLevel(JSON.parse(JSON.stringify(saved)));
    this._notifyEditorState();
    return saved;
  }

  _notifyEditorState() {
    if (this.hudCallbacks?.onEditorUpdate && this.editorLevel) {
      this.hudCallbacks.onEditorUpdate({
        level: this.editorLevel,
        tool: { ...this.editorTool },
        canUndo: this.editorUndoStack.length > 0,
      });
    }
  }

  _rebuildEditorScene(preserveCamera = true) {
    const cam = this.cameras.main;
    const prevScrollX = cam.scrollX;
    const prevScrollY = cam.scrollY;
    const prevZoom = this.targetZoom;

    this._clearMatch();
    achievementStore.endMatchTracking();

    const lvl = this.editorLevel;
    this.worldW = lvl.worldW || WORLD_W;
    this.worldH = lvl.worldH || WORLD_H;
    this.waterY = lvl.waterY || WATER_Y;
    this.targetWaterY = this.waterY;
    this.gravity = GRAVITY;
    this.wind = 0;
    this.cameras.main.setBounds(0, 0, this.worldW, this.worldH);

    this.theme = this._pickTheme(lvl.themeId || 'meadow');
    const backdrop = buildDioramaBackdrop(this, this.theme);
    this.bgObjects = backdrop.bgObjects;
    this.sunObj = backdrop.sunObj;
    this.moonObj = backdrop.moonObj;
    this.hangingClouds = backdrop.hangingClouds;
    this.fieldAnimators = backdrop.fieldAnimators || [];
    this.dayNight = backdrop.dayNight;
    this.dayPhase = this.editorTool.dayPhase ?? 0.18;
    this.targetDayPhase = this.dayPhase;

    this.terrainSeed = 4242;
    this.terrainSpec = {
      layout: 'custom_level',
      customLevel: lvl,
      themeId: this.theme.id,
      biomeMix: 'meadow_classic',
      worldW: this.worldW,
      worldH: this.worldH,
      waterY: this.waterY,
      craters: [],
    };
    this.terrainPhysics = new TerrainPhysics(this.terrainSeed, this.terrainSpec);
    this.physicsWorld = new PhysicsWorld({
      gravity: this.gravity,
      wind: 0,
      terrain: this.terrainPhysics,
    });
    this.terrainArt = new TerrainArtRenderer(this, this.terrainPhysics, this.theme);
    this.landscapeLighting = new LandscapeLightingSystem(this, this.terrainArt);
    this.waterLayers = buildPaperOceanWaves(this, this.theme);
    this.marineLife = new PaperMarineLife(this);
    this.fx = new BattleEffectsPresenter(this);
    this.fx.initWindLeaves(this.worldW, this.waterY);
    this._syncAmbientGraphicsVisibility();
    this.scraps = [];

    if (preserveCamera) {
      this.targetZoom = prevZoom;
      cam.setZoom(prevZoom);
      cam.scrollX = prevScrollX;
      cam.scrollY = prevScrollY;
    } else {
      const fitZoom = Math.max(
        CAMERA_CONFIG.MIN_ZOOM_FLOOR,
        Math.min(0.82, cam.width / this.worldW)
      );
      this.targetZoom = fitZoom;
      cam.setZoom(fitZoom);
      cam.centerOn(this.worldW * 0.5, this.worldH * 0.56);
    }
  }

  _snapEditorSurfaceY(x, y) {
    if (!this.terrainPhysics) return Math.round(y);
    const snapped = this.terrainPhysics.findGroundNear(x, y, 28, 36);
    return snapped !== null ? Math.round(snapped) : Math.round(y);
  }

  _applyEditorBrushPoint(wx, wy) {
    if (!this.editorLevel || !this.terrainPhysics || !this.terrainArt) return;
    const t = this.editorTool;
    const stroke = {
      tool: t.tool === 'erase' ? 'erase' : 'add',
      x: Math.round(wx),
      y: Math.round(wy),
      r: Math.round(t.radius || 54),
      biome: t.tool === 'erase' ? undefined : t.biome || 'grass',
    };
    this.editorLevel.strokes.push(stroke);
    if (this.editorLevel.strokes.length > 600) this.editorLevel.strokes.shift();

    // If first time painting Prismatic Glass on a non-glass canvas, rebuild once to enable WebGL glass shader!
    if (stroke.biome === 'glass' && !this.terrainArt.hasGlass) {
      this._rebuildEditorScene(true);
      this._notifyEditorState();
      return;
    }

    this.terrainPhysics.applyCustomStroke(stroke);
    this.terrainPhysics.commitInitialFieldSnapshot();
    this.terrainArt.applyCustomStrokeVisual(stroke);
    this._notifyEditorState();
  }

  /**
   * Executes the active level-editor tool at world coordinates `(wx, wy)`.
   * Returns `true` when the tool begins a continuous brush stroke (add / erase).
   */
  handleEditorToolDown(wx, wy) {
    const t = this.editorTool;

    switch (t.tool) {
      case 'add':
      case 'erase':
        this._pushEditorUndo();
        this._applyEditorBrushPoint(wx, wy);
        sfx.playBounce(0.5);
        return true;

      case 'rect':
        this._pushEditorUndo();
        this.editorLevel.strokes.push({
          tool: 'rect',
          x: Math.round(wx),
          y: Math.round(wy),
          w: Math.round(t.rectW || 180),
          h: Math.round(t.rectH || 34),
          angle: ((t.rectAngle || 0) * Math.PI) / 180,
          biome: t.biome || 'grass',
        });
        this._rebuildEditorScene(true);
        sfx.playWoodBuild();
        this._notifyEditorState();
        return false;

      case 'boulder': {
        this._pushEditorUndo();
        const rx = Math.round(t.boulderSize || 28);
        const ry = Math.round(rx * 0.78);
        this.editorLevel.boulders.push({
          x: Math.round(wx),
          y: Math.round(wy),
          rx,
          ry,
          variant: this.editorLevel.boulders.length % 3,
          seed: Math.floor(100 + Math.random() * 9000),
        });
        this._rebuildEditorScene(true);
        sfx.playBounce(0.8);
        this._notifyEditorState();
        return false;
      }

      case 'light': {
        this._pushEditorUndo();
        const sy = this._snapEditorSurfaceY(wx, wy);
        if (this.editorLevel.lights.length >= 16) {
          this.editorLevel.lights.shift();
        }
        this.editorLevel.lights.push({
          kind: t.lightKind || 'streetlamp',
          x: Math.round(wx),
          y: sy,
          flipX: Math.random() < 0.5,
        });
        this._rebuildEditorScene(true);
        sfx.playWeaponSwitch();
        this._notifyEditorState();
        return false;
      }

      case 'prop': {
        this._pushEditorUndo();
        const sy = this._snapEditorSurfaceY(wx, wy);
        const def = EDITOR_PROP_KINDS.find((k) => k.id === t.propId) || EDITOR_PROP_KINDS[0];
        this.editorLevel.props.push({
          propId: def.id,
          x: Math.round(wx),
          y: sy,
          scale: def.scale || 0.9,
          flipX: Math.random() < 0.5,
        });
        this._rebuildEditorScene(true);
        sfx.playWeaponSwitch();
        this._notifyEditorState();
        return false;
      }

      case 'remove': {
        const hitRadius = 56;
        let bestType = null;
        let bestIdx = -1;
        let bestDist = hitRadius;

        const scan = (arr, type) => {
          arr.forEach((it, idx) => {
            const d = Math.hypot(it.x - wx, it.y - wy);
            if (d < bestDist) {
              bestDist = d;
              bestType = type;
              bestIdx = idx;
            }
          });
        };
        scan(this.editorLevel.lights, 'lights');
        scan(this.editorLevel.boulders, 'boulders');
        scan(this.editorLevel.props, 'props');

        if (bestType && bestIdx >= 0) {
          this._pushEditorUndo();
          this.editorLevel[bestType].splice(bestIdx, 1);
          this._rebuildEditorScene(true);
          sfx.playDig();
          this._notifyEditorState();
        }
        return false;
      }

      default:
        return false;
    }
  }

  handleEditorBrushDrag(wx, wy) {
    this._applyEditorBrushPoint(wx, wy);
  }

  captureLiveTestCase(customName = '') {
    const aliveScraps = this.scraps.filter((s) => s.alive);
    const sourceScraps = aliveScraps.length > 0 ? aliveScraps : this.scraps;
    return {
      name:
        (customName || '').trim() ||
        `Snapshot Turn ${Math.max(1, this.turnNumber)} (${this.theme?.name || 'Meadow'})`,
      description: `Captured live state on turn ${Math.max(1, this.turnNumber)} with ${this.carvedCraters.length} crater(s) and ${sourceScraps.length} Scrap(s).`,
      themeId: this.theme?.id || 'meadow',
      layout: this.terrainSpec?.layout || 'random',
      seed: this.terrainSeed || 1337,
      wind: Math.round(this.wind || 0),
      dayPhase: Number(((((this.dayPhase || 0.16) % 1) + 1) % 1).toFixed(2)),
      craters: this.carvedCraters.map((c) => ({ cx: c.cx, cy: c.cy, r: c.r })),
      scraps: sourceScraps.map((s) => ({
        teamId: s.teamId,
        isAI: !!s.isAI,
        species: s.species,
        name: s.name,
        x: Math.round(s.x),
        y: Math.round(s.y),
        snapToGround: false,
        facing: s.facing < 0 ? -1 : 1,
        hp: Math.max(1, Math.round(s.hp)),
        selectedWeaponIndex: s.selectedWeaponIndex || 0,
        accessories: { ...s.accessories },
      })),
    };
  }

  _pickTheme(themeId) {
    if (themeId && themeId !== 'random' && MAP_THEMES[themeId]) {
      return MAP_THEMES[themeId];
    }
    const keys = Object.keys(MAP_THEMES);
    return MAP_THEMES[keys[Math.floor(Math.random() * keys.length)]];
  }

  _clearMatch() {
    if (this._trainingDummyRespawnEvent) {
      this._trainingDummyRespawnEvent.remove(false);
      this._trainingDummyRespawnEvent = null;
    }
    if (this._trainingPlayerRespawnEvent) {
      this._trainingPlayerRespawnEvent.remove(false);
      this._trainingPlayerRespawnEvent = null;
    }
    for (const obj of this.bgObjects) obj.destroy();
    this.bgObjects = [];
    for (const wl of this.waterLayers) wl.img.destroy();
    this.waterLayers = [];
    this.hangingClouds = [];
    this.fieldAnimators = [];
    for (const s of this.scraps) s.destroy();
    this.scraps = [];
    if (this.fx) {
      this.fx.destroy();
      this.fx = null;
    }
    if (this.landscapeLighting) {
      this.landscapeLighting.destroy();
      this.landscapeLighting = null;
    }
    if (this.terrainArt) {
      this.terrainArt.destroy();
      this.terrainArt = null;
    }
    this.terrainPhysics = null;
    if (this.weapons) {
      this.weapons.destroy();
      this.weapons = null;
    }
    if (this.marineLife) {
      this.marineLife.destroy();
      this.marineLife = null;
    }
    if (this.skyBirds) {
      this.skyBirds.destroy();
      this.skyBirds = null;
    }
    if (this.scrapDebris) {
      this.scrapDebris.destroy();
      this.scrapDebris = null;
    }
    if (this.physicsWorld) {
      this.physicsWorld.destroy();
      this.physicsWorld = null;
    }
    this.simLoop?.reset();
    this.actionReplay?.reset();
    this._lastGameOverPayload = null;
  }

  _setupMatch(themeId, activePlay, rulesInput = null) {
    this._clearMatch();

    const rules = normalizeMatchRules(
      rulesInput || { ...DEFAULT_MATCH_RULES, themeId: themeId || 'random' }
    );
    this.rules = rules;
    const loadedCustomLevel =
      activePlay && rules.customLevelId ? customLevelStore.getById(rules.customLevelId) : null;
    const metrics = resolveWorldMetrics(rules);
    this.worldW = loadedCustomLevel ? loadedCustomLevel.worldW : metrics.worldW;
    this.worldH = loadedCustomLevel ? loadedCustomLevel.worldH : metrics.worldH;
    this.waterY = loadedCustomLevel ? loadedCustomLevel.waterY : metrics.waterY;
    this.targetWaterY = this.waterY;
    this.gravity = metrics.gravity;
    this.maxWind = rules.maxWind;
    this.turnDuration = rules.turnDuration;
    this.retreatDuration = rules.retreatDuration;

    this.cameras.main.setBounds(0, 0, this.worldW, this.worldH);

    this.theme = this._pickTheme(
      loadedCustomLevel ? loadedCustomLevel.themeId : themeId || rules.themeId
    );
    const backdrop = buildDioramaBackdrop(this, this.theme);
    this.bgObjects = backdrop.bgObjects;
    this.sunObj = backdrop.sunObj;
    this.moonObj = backdrop.moonObj;
    this.hangingClouds = backdrop.hangingClouds;
    this.fieldAnimators = backdrop.fieldAnimators || [];
    this.dayNight = backdrop.dayNight;

    // Configurable Day/Night Cycle state (default 4 turns = 1 full cycle; 0 = frozen time)
    this.dayCycleStartOffset = rules.startDayPhase ?? 0.06;
    this.dayPhase = this.dayCycleStartOffset;
    this.targetDayPhase = this.dayCycleStartOffset;
    this._lastTodLabel = '';

    // Decoupled terrain physics + modular cardboard terrain art with configurable size & proportions!
    const seed = Math.floor(Math.random() * 999999);
    this.terrainSeed = seed;
    const presetLayouts = ['flat_cliff', 'steep_overhang', 'twin_towers', 'arch_canyon'];
    const layout = loadedCustomLevel
      ? 'custom_level'
      : presetLayouts.includes(rules.terrainArchetype)
        ? rules.terrainArchetype
        : 'random';
    this.terrainSpec = {
      layout,
      customLevel: loadedCustomLevel || null,
      archetype: layout === 'random' ? rules.terrainArchetype : layout,
      themeId: this.theme.id,
      biomeMix: loadedCustomLevel ? 'meadow_classic' : rules.biomeMix || 'mixed',
      worldW: this.worldW,
      worldH: this.worldH,
      waterY: this.waterY,
      terrainPct: rules.terrainPct,
      waterPct: rules.waterPct,
      craters: [],
    };
    this.carvedCraters = [];
    this.terrainPhysics = new TerrainPhysics(seed, this.terrainSpec);
    this.physicsWorld = new PhysicsWorld({
      gravity: this.gravity,
      wind: this.wind,
      terrain: this.terrainPhysics,
    });
    this.terrainArt = new TerrainArtRenderer(this, this.terrainPhysics, this.theme);
    this.landscapeLighting = new LandscapeLightingSystem(this, this.terrainArt);

    this.waterLayers = buildPaperOceanWaves(this, this.theme);
    this.marineLife = new PaperMarineLife(this);
    this.skyBirds = new PaperSkyBirds(this, {
      terrainArt: this.terrainArt,
      mountainRidges: backdrop.mountainRidges,
    });
    this.scrapDebris = new ScrapDebrisSystem(this, this.physicsWorld);

    this.fx = new BattleEffectsPresenter(this);
    this.fx.initWindLeaves(this.worldW, this.waterY);
    this._syncAmbientGraphicsVisibility();

    // Spawn configurable number of Scraps per team (1..8 across 2..4 teams) with configurable spread & HP!
    const activeSlots = TEAM_SLOT_IDS.slice(0, rules.teamCount || 2);
    this.activeSlotIds = activeSlots;
    this._initialTeamCounts = {};
    this._initialTeamMaxHp = {};
    this.teamTurnIndex = {};
    this.matchLog = {};

    const teamSpecs = [];
    for (const slotId of activeSlots) {
      const tr = getTeamRule(rules, slotId);
      this._initialTeamCounts[slotId] = tr.count;
      this._initialTeamMaxHp[slotId] = tr.count * tr.startHp;
      this.teamTurnIndex[slotId] = -1;
      this.matchLog[slotId] = this._createEmptyTeamLog();
      teamSpecs.push({ slotId, count: tr.count, spread: tr.spread });
    }

    const teamSpawns = this.terrainPhysics.findMultiTeamSpawnPoints(teamSpecs, {
      spawnLayout: rules.spawnLayout,
    });

    this.scraps = [];
    for (const slotId of activeSlots) {
      const tr = getTeamRule(rules, slotId);
      const cfg = this.slotConfigs[slotId] || this.slotConfigs.teamA;
      const roster = this._buildTeamRoster(cfg, tr.count);
      const pts = teamSpawns[slotId] || [];
      for (let idx = 0; idx < tr.count; idx++) {
        const m = roster[idx];
        const pt = pts[idx] || { x: this.worldW * 0.5, y: this.waterY - 220 };
        this.scraps.push(
          new Scrap(this, {
            id: `${slotId}_${idx}`,
            teamId: slotId,
            isAI: cfg.isAI,
            species: m.species,
            name: m.name,
            accessories: m.accessories,
            x: pt.x,
            y: pt.y,
            facing: pt.x < this.worldW / 2 ? 1 : -1,
            maxHp: tr.startHp,
            hp: tr.startHp,
            ammoMode: rules.ammoMode,
          })
        );
      }
    }

    this._initMatchTelemetry(this.lastMatchSetup?.modeLabel || 'Standard Deathmatch');

    this.weapons = new WeaponSystem(this);
    const defaultAiCfg =
      activeSlots.map((id) => this.slotConfigs[id]).find((c) => c?.isAI) || this.slotConfigs.teamB;
    this.ai = new AIController(this, defaultAiCfg?.aiSkill || 'medium');

    this.turnNumber = 0;
    this.currentTeamId = null;
    this.activeScrap = null;
    this.turnTimer = this.turnDuration;
    this.lastTickSecond = 6;
    this.retreatTimer = 0;
    this.settleTimer = 0;
    this.introTimer = 0;
    this.shotsRemainingThisTurn = 1;
    this.wind = 0;
    this.matchStats = {
      turns: 0,
      themeName: this.theme.name,
    };

    const cam = this.cameras.main;
    const minZoom = Math.max(0.42, cam.width / this.worldW, cam.height / this.worldH);
    this.targetZoom = Phaser.Math.Clamp(cam.width / 1420, minZoom, 1.18);
    cam.setZoom(this.targetZoom);
    cam.centerOn(this.worldW / 2, Math.round(this.worldH * 0.55));

    if (activePlay) {
      achievementStore.startMatch({
        enabled: true,
        activeSlotIds: activeSlots,
        slotConfigs: this.slotConfigs,
        scraps: this.scraps,
        initialTeamCounts: this._initialTeamCounts,
      });
      this.matchRunning = true;
      this._beginNextTurn();
    } else {
      achievementStore.endMatchTracking();
      this.matchRunning = false;
      this.phase = 'TITLE';
      this.emitHudState();
    }
  }

  _beginNextTurn() {
    if (this.isTrainingMode && this.activeTrainingScenario) {
      let player = this.scraps.find((s) => s.teamId === TRAINING_CONFIG.PLAYER_TEAM_ID && s.alive);
      if (!player) {
        this._respawnTrainingScrap('player');
        player = this.scraps.find((s) => s.teamId === TRAINING_CONFIG.PLAYER_TEAM_ID && s.alive);
      }
      const dummyAlive = this.scraps.some((s) => s.teamId === TRAINING_CONFIG.DUMMY_TEAM_ID && s.alive);
      if (!dummyAlive && !this._trainingDummyRespawnEvent) {
        this._respawnTrainingScrap('dummy');
      }
      if (!player) return;

      this.currentTeamId = TRAINING_CONFIG.PLAYER_TEAM_ID;
      if (this.activeScrap && this.activeScrap !== player) this.activeScrap.setActive(false);
      this.activeScrap = player;
      this.activeScrap.ensureValidWeapon();
      this.activeScrap.setActive(true);

      this.wind = Number.isFinite(Number(this.activeTrainingScenario.wind))
        ? Math.round(Number(this.activeTrainingScenario.wind))
        : 0;
      this.turnNumber++;
      this.matchStats.turns = this.turnNumber;
      this.turnTimer = TURN_DURATION;
      this.lastTickSecond = 6;
      this.shotsRemainingThisTurn = 1;
      this._turnEndedByDamage = false;
      this.manualCamTimer = 0;

      this.phase = BATTLE_PHASE.TURN_INTRO;
      this.introTimer = this.turnNumber === 1 ? TRAINING_CONFIG.INTRO_DURATION_SEC : 0.15;
      if (this.turnNumber === 1) {
        sfx.playTurnStart();
        scrapVoices.play(player.species, 'turnStart', {
          entityId: player.id,
          delaySec: 0.15,
        });
      }
      this.emitHudState();
      return;
    }

    const slots = this.activeSlotIds?.length ? this.activeSlotIds : ['teamA', 'teamB'];
    const aliveSlots = slots.filter((id) => this.scraps.some((s) => s.alive && s.teamId === id));
    const startedMultiTeams =
      slots.filter((id) => (this._initialTeamCounts?.[id] || 0) > 0).length >= 2;

    if (aliveSlots.length === 0 || (startedMultiTeams && aliveSlots.length === 1)) {
      const winnerSlot = aliveSlots.length === 1 ? aliveSlots[0] : 'draw';
      this._triggerGameOver(winnerSlot);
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
    achievementStore.onTurnStart(this.currentTeamId);
    const teamScraps = this.scraps.filter((s) => s.teamId === this.currentTeamId);

    let idx = this.teamTurnIndex[this.currentTeamId] ?? -1;
    let nextScrap = null;
    for (let step = 1; step <= teamScraps.length; step++) {
      const cand = teamScraps[(idx + step) % teamScraps.length];
      if (cand.alive) {
        this.teamTurnIndex[this.currentTeamId] = (idx + step) % teamScraps.length;
        nextScrap = cand;
        break;
      }
    }
    if (!nextScrap) return;

    if (this.activeScrap) this.activeScrap.setActive(false);
    this.activeScrap = nextScrap;
    this.activeScrap.ensureValidWeapon();
    this.activeScrap.setActive(true);

    const slotCfg = this.slotConfigs[this.currentTeamId];
    if (nextScrap.isAI) {
      this.ai.setDifficulty(slotCfg.aiSkill || 'medium');
    }

    if (this.activeTestCase && this.turnNumber === 0 && this._testCaseFixedWind !== null) {
      this.wind = this._testCaseFixedWind;
    } else {
      this.wind = this.maxWind > 0 ? Math.round((Math.random() * 2 - 1) * this.maxWind) : 0;
    }
    this.turnNumber++;
    this.matchStats.turns = this.turnNumber;
    this.actionReplay?.beginTurn();

    // Sudden Death rising water!
    if (this.rules?.suddenDeathTurn > 0 && this.turnNumber >= this.rules.suddenDeathTurn) {
      const nextWater = Math.max(Math.round(this.worldH * 0.28), this.targetWaterY - 26);
      if (nextWater < this.targetWaterY) {
        this.targetWaterY = nextWater;
        this.spawnDamageNumber(this.worldW * 0.5, this.targetWaterY - 40, 'SUDDEN DEATH! WATER RISING!', '#2E6F8E');
      }
    }

    this.turnTimer = this.turnDuration;
    this.lastTickSecond = 6;
    this.shotsRemainingThisTurn = 1;
    this._turnEndedByDamage = false;
    this.manualCamTimer = 0;

    this.phase = 'TURN_INTRO';
    this.introTimer = this.activeTestCase && this.turnNumber === 1 ? 0.55 : 1.15;

    sfx.playTurnStart();
    scrapVoices.play(nextScrap.species, 'turnStart', {
      entityId: nextScrap.id,
      delaySec: 0.17,
    });
    if (this.hudCallbacks?.onTurnBanner) {
      this.hudCallbacks.onTurnBanner({
        slotId: this.currentTeamId,
        teamPalette: TEAMS[this.currentTeamId],
        teamName: slotCfg.name,
        isAI: nextScrap.isAI,
        aiSkill: slotCfg.aiSkill,
        scrapName: nextScrap.name,
        speciesLabel: nextScrap.speciesCfg.label,
      });
    }
    this.emitHudState();
  }

  selectActiveWeapon(index) {
    if (!this.matchRunning || this.phase !== 'PLAYING') return;
    if (!this.activeScrap || this.activeScrap.isAI) return;
    if (this.activeScrap.isCharging) return;
    if (this.shotsRemainingThisTurn === 1 && this._multiShotActive) return;

    if (this.activeScrap.selectWeapon(index, true)) {
      this.emitHudState();
    }
  }

  endTurnEarly() {
    if (!this.matchRunning) return;
    if (this.phase === 'PLAYING' || this.phase === 'RETREAT') {
      if (this.activeScrap) {
        this.activeScrap.isCharging = false;
        this.activeScrap.chargeRatio = 0;
      }
      this.ai.cancel();
      this._multiShotActive = false;
      this.phase = 'SETTLING';
      this.settleTimer = 0.55;
      this.emitHudState();
    }
  }

  fireActiveWeapon(powerRatio, targetPoint = null) {
    if (!this.activeScrap || !this.activeScrap.alive) return false;
    const weapon = this.activeScrap.getSelectedWeapon();
    const result = this.weapons.fireWeapon(this.activeScrap, powerRatio, targetPoint);
    if (!result.fired) return false;

    this.manualCamTimer = 0;
    this.fx?.clearAirstrikeReticle();

    if (weapon?.utility) {
      achievementStore.recordUtilityUsed(this.activeScrap.teamId, weapon.kind);
    }

    if (this.matchTelemetry && !weapon?.utility) {
      this.matchTelemetry.totalShots += 1;
      this.matchTelemetry.activeShotTeamId = this.activeScrap.teamId;
      this.matchTelemetry.activeShotCredited = false;
      const tLog = this.matchLog?.[this.activeScrap.teamId];
      if (tLog) tLog.shotsFired = (tLog.shotsFired || 0) + 1;
      const scStat = this.matchTelemetry.scrapStats[this.activeScrap.id];
      if (scStat) scStat.shotsFired += 1;
    }

    if (result.keepTurn) {
      this._multiShotActive = false;
      this._allowRetreatAfterShot = false;
      if (result.asyncAction) {
        this._resumePlayingAfterShot = true;
        this.phase = BATTLE_PHASE.FIRING;
      } else {
        this._resumePlayingAfterShot = false;
        this.activeScrap.ensureValidWeapon();
        this.activeScrap.selectWeapon(this.activeScrap.selectedWeaponIndex, false);
      }
    } else if (result.isMultiShot) {
      if (!this._multiShotActive) {
        this._multiShotActive = true;
        this.shotsRemainingThisTurn = (weapon.shotsPerTurn || 2) - 1;
        this.activeScrap.consumeSelectedAmmo();
        this.phase = BATTLE_PHASE.FIRING;
        this._resumePlayingAfterShot = true;
      } else {
        this._multiShotActive = false;
        this.shotsRemainingThisTurn = 0;
        this._resumePlayingAfterShot = false;
        this.phase = BATTLE_PHASE.FIRING;
        this._allowRetreatAfterShot = true;
      }
    } else {
      this._multiShotActive = false;
      this._resumePlayingAfterShot = false;
      this._allowRetreatAfterShot = !!result.allowRetreat;
      this.phase = BATTLE_PHASE.FIRING;
      this.time.delayedCall(TURN_CONFIG.WEAPON_HIDE_DELAY_MS, () => {
        if (this.phase === BATTLE_PHASE.FIRING || this.phase === BATTLE_PHASE.RETREAT) {
          this.activeScrap?.setWeaponVisible(false);
        }
      });
    }

    this.emitHudState();
    return true;
  }

  recordTeamDamage(attackerSlot, amount) {
    if (!this.matchLog?.[attackerSlot] || amount <= 0) return;
    this.matchLog[attackerSlot].damage += Math.round(amount);
  }

  recordDamageEvent(victim, amount, hitSource = null) {
    if (!this.matchRunning || amount <= 0) return;

    const dmg = Math.round(amount);
    if (dmg > 0) {
      lofiMusic.notifyDamage(dmg);
    }
    if (this.matchTelemetry && dmg > 0) {
      const tel = this.matchTelemetry;
      tel.totalDamage += dmg;
      if (hitSource?.cause === DAMAGE_CAUSE.FALL) {
        tel.fallDamageTotal += dmg;
      }
      const atkSlot = hitSource?.attackerTeamId || null;
      const atkScrapId = hitSource?.attackerScrapId || null;
      const weaponId = hitSource?.weaponId || null;
      const isEnemyHit = !!(atkSlot && victim && atkSlot !== victim.teamId);

      if (atkSlot && victim && atkSlot === victim.teamId && this.matchLog?.[atkSlot]) {
        this.matchLog[atkSlot].selfDamage = (this.matchLog[atkSlot].selfDamage || 0) + dmg;
      }

      if (isEnemyHit) {
        const tLog = this.matchLog?.[atkSlot];
        if (tLog) {
          if (dmg > (tLog.biggestHit || 0)) tLog.biggestHit = dmg;
          if (tel.activeShotTeamId === atkSlot && !tel.activeShotCredited) {
            tel.activeShotCredited = true;
            tLog.shotsHit = (tLog.shotsHit || 0) + 1;
          }
        }
        if (weaponId) {
          tel.weaponDamage[weaponId] = (tel.weaponDamage[weaponId] || 0) + dmg;
        }
        if (atkScrapId && tel.scrapStats[atkScrapId]) {
          const st = tel.scrapStats[atkScrapId];
          st.damageDealt += dmg;
          if (dmg > st.biggestHit) st.biggestHit = dmg;
        }
        if (!tel.biggestHit || dmg > tel.biggestHit.amount) {
          const atkScrap = atkScrapId ? this.scraps.find((s) => s.id === atkScrapId) : null;
          tel.biggestHit = {
            amount: dmg,
            attackerName: atkScrap?.name || this.slotConfigs?.[atkSlot]?.name || 'Scrap',
            attackerTeamId: atkSlot,
            victimName: victim?.name || 'Rival',
            weaponId,
          };
        }
      }
    }

    if (!this.isTrainingMode && !this.activeTestCase) {
      achievementStore.recordDamageDealt({
        attackerTeamId: hitSource?.attackerTeamId || null,
        victimTeamId: victim?.teamId || null,
        weaponId: hitSource?.weaponId || null,
        windFactor: hitSource?.windFactor ?? 0,
        wind: this.wind || 0,
        amount,
      });
    }

    // Any damage taken by the active Scrap automatically ends its turn (or retreat / multi-shot)!
    if (victim && victim === this.activeScrap) {
      this._handleActiveScrapTurnEndingDamage(victim, amount, hitSource);
    }
  }

  _formatTurnEndDamageNotice(scrap, amount, hitSource, wasRetreat) {
    const name = scrap?.name || 'Active Scrap';
    const cause =
      hitSource?.cause ||
      (hitSource?.weaponKind === 'mine'
        ? DAMAGE_CAUSE.MINE
        : hitSource?.weaponId
          ? DAMAGE_CAUSE.BLAST
          : DAMAGE_CAUSE.OTHER);
    const weaponNames = getAllWeaponDisplayNames();
    const weaponLabel = hitSource?.weaponId ? weaponNames[hitSource.weaponId] || hitSource.weaponId : null;
    const suffix = wasRetreat ? 'RETREAT ENDED' : 'TURN ENDED';

    switch (cause) {
      case DAMAGE_CAUSE.FALL:
        return {
          cause,
          kicker: `FALL DAMAGE — ${suffix}`,
          message: `${name} took ${amount} fall damage!`,
        };
      case DAMAGE_CAUSE.COLLISION:
        return {
          cause,
          kicker: `IMPACT DAMAGE — ${suffix}`,
          message: `${name} took ${amount} collision impact damage!`,
        };
      case DAMAGE_CAUSE.MINE:
        return {
          cause,
          kicker: `MINE TRIGGERED — ${suffix}`,
          message: `${name} took ${amount} damage from ${weaponLabel || 'a proximity mine'}!`,
        };
      case DAMAGE_CAUSE.WATER:
        return {
          cause,
          kicker: `WATER HAZARD — ${suffix}`,
          message: `${name} fell into the water!`,
        };
      case DAMAGE_CAUSE.BLAST:
        return {
          cause,
          kicker: `DAMAGE TAKEN — ${suffix}`,
          message: weaponLabel
            ? `${name} took ${amount} damage from ${weaponLabel}!`
            : `${name} took ${amount} blast damage!`,
        };
      default:
        return {
          cause,
          kicker: `DAMAGE TAKEN — ${suffix}`,
          message: `${name} took ${amount} damage!`,
        };
    }
  }

  _handleActiveScrapTurnEndingDamage(scrap, amount, hitSource = null) {
    if (this._turnEndedByDamage) return;

    const wasPlaying = this.phase === BATTLE_PHASE.PLAYING;
    const wasRetreat = this.phase === BATTLE_PHASE.RETREAT;
    const wasFiringResumable =
      this.phase === BATTLE_PHASE.FIRING &&
      (this._resumePlayingAfterShot || this._allowRetreatAfterShot || this._multiShotActive);

    if (!wasPlaying && !wasRetreat && !wasFiringResumable) return;

    this._turnEndedByDamage = true;
    this._multiShotActive = false;
    this._resumePlayingAfterShot = false;
    this._allowRetreatAfterShot = false;
    this.shotsRemainingThisTurn = 0;

    if (scrap) {
      scrap.isCharging = false;
      scrap.chargeRatio = 0;
      scrap.setWeaponVisible(false);
    }
    this.ai?.cancel();
    this.fx?.clearAirstrikeReticle();

    if (wasPlaying || wasRetreat) {
      this.phase = BATTLE_PHASE.SETTLING;
      this.settleTimer = TURN_CONFIG.SETTLE_AFTER_DAMAGE_SEC;
    }

    const notice = this._formatTurnEndDamageNotice(scrap, amount, hitSource, wasRetreat);
    if (this.hudCallbacks?.onTurnEndNotice) {
      this.hudCallbacks.onTurnEndNotice(notice);
    }
    this.emitHudState();
  }

  recordScrapElimination(victim, fromWater) {
    if (!this.matchRunning) return;
    lofiMusic.notifyElimination();
    if (fromWater && victim === this.activeScrap) {
      this._handleActiveScrapTurnEndingDamage(victim, 0, { cause: DAMAGE_CAUSE.WATER });
    }
    if (this.isTrainingMode && this.activeTrainingScenario) {
      if (victim.teamId === TRAINING_CONFIG.DUMMY_TEAM_ID) {
        this.spawnDamageNumber(
          victim.x,
          Math.min(victim.y - 54, this.waterY - 68),
          'TARGET KNOCKED OUT!',
          '#4B8F52'
        );
        if (this._trainingDummyRespawnEvent) {
          this._trainingDummyRespawnEvent.remove(false);
        }
        this._trainingDummyRespawnEvent = this.time.delayedCall(
          TRAINING_CONFIG.DUMMY_RESPAWN_DELAY_MS,
          () => {
            this._trainingDummyRespawnEvent = null;
            this._respawnTrainingScrap('dummy');
          }
        );
      } else if (victim.teamId === TRAINING_CONFIG.PLAYER_TEAM_ID) {
        if (this._trainingPlayerRespawnEvent) {
          this._trainingPlayerRespawnEvent.remove(false);
        }
        this._trainingPlayerRespawnEvent = this.time.delayedCall(
          TRAINING_CONFIG.PLAYER_RESPAWN_DELAY_MS,
          () => {
            this._trainingPlayerRespawnEvent = null;
            this._respawnTrainingScrap('player');
          }
        );
      }
      return;
    }

    if (!this.matchLog) return;
    const hit = victim.lastHitInfo;
    const hasEnemyAttacker =
      hit &&
      hit.attackerTeamId &&
      hit.attackerTeamId !== victim.teamId &&
      this.matchLog[hit.attackerTeamId];

    // In 2-team matches, self-drowns still credit the sole rival; in 3-4 team matches, credit the last enemy attacker!
    let creditSlot = hasEnemyAttacker ? hit.attackerTeamId : null;
    if (!creditSlot && fromWater && (this.activeSlotIds?.length || 2) === 2) {
      creditSlot = (this.activeSlotIds || ['teamA', 'teamB']).find((id) => id !== victim.teamId) || null;
    }
    if (this.matchTelemetry) {
      if (fromWater) this.matchTelemetry.drownings += 1;
      if (hasEnemyAttacker && hit?.attackerScrapId && this.matchTelemetry.scrapStats[hit.attackerScrapId]) {
        this.matchTelemetry.scrapStats[hit.attackerScrapId].kills += 1;
      }
    }

    const log = creditSlot ? this.matchLog[creditSlot] : null;
    if (!log) return;

    if (fromWater) {
      log.totalKills += 1;
      log.drownKills += 1;
      if (hasEnemyAttacker && hit.weaponId) {
        log.weaponKills[hit.weaponId] = (log.weaponKills[hit.weaponId] || 0) + 1;
      }
    } else if (hasEnemyAttacker) {
      log.totalKills += 1;
      if (hit.weaponId) {
        log.weaponKills[hit.weaponId] = (log.weaponKills[hit.weaponId] || 0) + 1;
      }
    }

    if (!this.activeTestCase && !this.isTrainingMode && creditSlot) {
      const remainingAlive = this.scraps.filter(
        (s) => s.alive && s.teamId === victim.teamId
      ).length;
      achievementStore.recordElimination({
        attackerTeamId: creditSlot,
        attackerScrapId: hasEnemyAttacker ? hit.attackerScrapId || null : null,
        victimTeamId: victim.teamId,
        victimTeamRemainingAlive: remainingAlive,
        fromWater,
        weaponId: hasEnemyAttacker ? hit.weaponId || null : null,
        weaponKind: hasEnemyAttacker ? hit.weaponKind || null : null,
        bounces: hasEnemyAttacker ? !!hit.bounces : false,
      });
    }
  }

  _triggerGameOver(winnerSlot) {
    this.matchRunning = false;
    this.phase = 'GAME_OVER';
    this.demoSpeed = 1.0;
    this.simLoop?.setTimeScale(1.0);
    if (this.activeScrap) this.activeScrap.setActive(false);
    this.ai.cancel();

    const slots = this.activeSlotIds?.length ? this.activeSlotIds : ['teamA', 'teamB'];
    const slotTeamIds = {};
    const slotConfigsSnapshot = {};
    const matchLogSnapshot = {};
    for (const slotId of slots) {
      if (this.slotConfigs[slotId]) {
        slotTeamIds[slotId] = this.slotConfigs[slotId].id;
        slotConfigsSnapshot[slotId] = { ...this.slotConfigs[slotId] };
      }
      const log = this.matchLog?.[slotId] || { damage: 0, totalKills: 0, drownKills: 0, weaponKills: {} };
      matchLogSnapshot[slotId] = { ...log, weaponKills: { ...(log.weaponKills || {}) } };
    }

    if (!this.activeTestCase) {
      teamStore.recordMatchResult({
        slotTeamIds,
        winnerSlot,
        matchLog: this.matchLog,
      });
      achievementStore.recordMatchEnd({
        winnerSlot,
        scraps: this.scraps,
      });
    }
    const matchTrophies = achievementStore.getCurrentMatchAwards();
    achievementStore.endMatchTracking();

    const winnerCfg = winnerSlot && winnerSlot !== 'draw' ? this.slotConfigs[winnerSlot] : null;
    const winnerIsHuman = winnerCfg ? !winnerCfg.isAI : true;
    sfx.playVictory(winnerIsHuman);
    if (winnerCfg) {
      const winners = this.scraps.filter((s) => s.alive && s.teamId === winnerSlot);
      winners.forEach((s, idx) => {
        scrapVoices.play(s.species, 'victory', {
          entityId: s.id,
          delaySec: 0.32 + idx * 0.22,
          force: true,
        });
      });
    }
    const matchSummary = this._buildMatchSummary(winnerSlot, slots, slotConfigsSnapshot, matchLogSnapshot);
    const winningClip = !this.isTrainingMode
      ? this.actionReplay?.finalizeWinningClip({
          winnerSlot,
          winnerName: winnerCfg ? winnerCfg.name : 'Draw',
        })
      : null;

    const gameOverPayload = {
      winnerSlot,
      activeSlotIds: [...slots],
      slotConfigs: slotConfigsSnapshot,
      matchLog: matchLogSnapshot,
      stats: { ...this.matchStats },
      matchSummary,
      matchTrophies,
      hasReplay: !!winningClip,
    };
    this._lastGameOverPayload = gameOverPayload;

    this.emitHudState();
    if (winningClip && this.actionReplay) {
      this.actionReplay.startPlayback(winningClip, () => {
        this._presentGameOverModal(gameOverPayload);
      });
    } else {
      this._presentGameOverModal(gameOverPayload);
    }
  }

  _presentGameOverModal(payload) {
    if (this.hudCallbacks?.onGameOver) {
      this.hudCallbacks.onGameOver(payload);
    }
  }

  playWinningReplay() {
    if (!this.actionReplay?.hasWinningClip()) return false;
    return this.actionReplay.startPlayback(this.actionReplay.lastClip, () => {
      if (this._lastGameOverPayload) {
        this._presentGameOverModal(this._lastGameOverPayload);
      }
    });
  }

  toggleReplaySlowMo() {
    return this.actionReplay?.toggleSlowMo() ?? 1.0;
  }

  restartActionReplay() {
    this.actionReplay?.restartPlayback();
  }

  skipActionReplay() {
    this.actionReplay?.skipPlayback();
  }

  recordTerrainMutationForReplay() {
    this.actionReplay?.recordTerrainMutation(this.simLoop?.tickCount ?? 0);
  }

  _buildMatchSummary(winnerSlot, slots, slotConfigsSnapshot, matchLogSnapshot) {
    const tel = this.matchTelemetry || {};
    const elapsedSec = tel.startTimeMs
      ? Math.max(1, Math.round((performance.now() - tel.startTimeMs) / 1000))
      : 0;
    const weaponNames = getAllWeaponDisplayNames();

    const teamRows = [];
    let totalKills = 0;
    let totalTeamDamage = 0;
    const combinedWeaponKills = {};

    for (const slotId of slots) {
      const cfg = slotConfigsSnapshot[slotId];
      const log = matchLogSnapshot[slotId] || this._createEmptyTeamLog();
      const teamScraps = this.scraps.filter((s) => s.teamId === slotId);
      const aliveScraps = teamScraps.filter((s) => s.alive);
      const remainingHp = aliveScraps.reduce((sum, s) => sum + Math.max(0, Math.ceil(s.hp)), 0);
      const startingCount = this._initialTeamCounts?.[slotId] ?? teamScraps.length;
      const shotsFired = log.shotsFired || 0;
      const shotsHit = log.shotsHit || 0;
      const accuracyPct = shotsFired > 0 ? Math.min(100, Math.round((shotsHit / shotsFired) * 100)) : null;

      totalKills += log.totalKills || 0;
      totalTeamDamage += log.damage || 0;
      for (const [wId, cnt] of Object.entries(log.weaponKills || {})) {
        combinedWeaponKills[wId] = (combinedWeaponKills[wId] || 0) + cnt;
      }

      teamRows.push({
        slotId,
        name: cfg?.name || slotId,
        isAI: !!cfg?.isAI,
        isWinner: winnerSlot === slotId,
        damage: log.damage || 0,
        selfDamage: log.selfDamage || 0,
        totalKills: log.totalKills || 0,
        drownKills: log.drownKills || 0,
        weaponKills: { ...(log.weaponKills || {}) },
        shotsFired,
        shotsHit,
        accuracyPct,
        biggestHit: log.biggestHit || 0,
        survivors: aliveScraps.length,
        startingCount,
        remainingHp,
      });
    }

    // MVP Scrap (highest enemy damage dealt, tie-broken by KOs)
    let mvpScrap = null;
    for (const st of Object.values(tel.scrapStats || {})) {
      if (st.damageDealt <= 0 && st.kills <= 0) continue;
      if (
        !mvpScrap ||
        st.damageDealt > mvpScrap.damageDealt ||
        (st.damageDealt === mvpScrap.damageDealt && st.kills > mvpScrap.kills)
      ) {
        mvpScrap = { ...st };
      }
    }

    // Deadliest Weapon (most KOs, falling back to highest weapon damage)
    let deadliestWeapon = null;
    for (const [wId, cnt] of Object.entries(combinedWeaponKills)) {
      if (!deadliestWeapon || cnt > deadliestWeapon.kills) {
        deadliestWeapon = {
          id: wId,
          name: weaponNames[wId] || wId,
          kills: cnt,
          damage: tel.weaponDamage?.[wId] || 0,
        };
      }
    }
    if (!deadliestWeapon) {
      for (const [wId, dmg] of Object.entries(tel.weaponDamage || {})) {
        if (dmg > 0 && (!deadliestWeapon || dmg > deadliestWeapon.damage)) {
          deadliestWeapon = {
            id: wId,
            name: weaponNames[wId] || wId,
            kills: 0,
            damage: dmg,
          };
        }
      }
    }

    const biggestHit = tel.biggestHit
      ? {
          ...tel.biggestHit,
          weaponName: tel.biggestHit.weaponId
            ? weaponNames[tel.biggestHit.weaponId] || tel.biggestHit.weaponId
            : 'Impact',
        }
      : null;

    const setupKind = this.lastMatchSetup?.kind || 'match';
    const replayLabel =
      setupKind === 'testcase'
        ? 'Replay Test Case'
        : this.isCustomMode
          ? 'Replay Custom Setup'
          : 'Replay Same Setup';

    const anyHumanTeam = teamRows.some((r) => !r.isAI);
    const winnerRow = teamRows.find((r) => r.isWinner) || null;
    const playerOutcome = !winnerRow
      ? 'draw'
      : !anyHumanTeam
        ? 'cpu_win'
        : winnerRow.isAI
          ? 'defeat'
          : 'victory';

    return {
      turns: this.matchStats?.turns || 0,
      durationSec: elapsedSec,
      themeName: this.matchStats?.themeName || this.theme?.name || 'Meadow',
      modeLabel: tel.modeLabel || this.lastMatchSetup?.modeLabel || 'Standard Deathmatch',
      totalShots: tel.totalShots || 0,
      totalDamage: Math.max(tel.totalDamage || 0, totalTeamDamage),
      totalKills,
      drownings: tel.drownings || 0,
      fallDamageTotal: tel.fallDamageTotal || 0,
      replayLabel,
      playerOutcome,
      teamRows,
      highlights: {
        mvpScrap,
        biggestHit,
        deadliestWeapon,
      },
    };
  }

  createExplosion(x, y, opts) {
    const _perfExpStart = this.perf?.markStart() || 0;
    const {
      damage = 40,
      blastRadius = 46,
      craterRadius = 42,
      knockback = 300,
      upwardBias = 115,
      confettiColors = ['#E0674C', '#F2B44E', '#F7F1E3', '#B7855E'],
      hitSource = null,
    } = opts;

    // 1. Functional mask carve + visual torn-paper crater paint (scaled by match rules & biome hardness!)
    const impactBiome = this.terrainPhysics.getBiomeDefAt(x, y);
    const craterScale = (this.rules?.craterScale ?? 1.0) * (impactBiome?.craterMult ?? 1.0);
    const kbScale = this.rules?.knockbackScale ?? 1.0;
    const scaledCraterRadius = Math.max(10, Math.round(craterRadius * craterScale));
    const _perfCarveStart = this.perf?.markStart() || 0;
    const craterPoly = this.terrainPhysics.carveCraterMask(x, y, scaledCraterRadius);
    this.perf?.markEndSpike('explosion.carveMask', _perfCarveStart);
    this.carvedCraters.push({
      cx: Math.round(x),
      cy: Math.round(y),
      r: scaledCraterRadius,
    });
    const _perfPaintStart = this.perf?.markStart() || 0;
    this.terrainArt.paintCrater(craterPoly);
    this.perf?.markEndSpike('explosion.paintCrater', _perfPaintStart);
    const replayTick = this.simLoop?.tickCount ?? 0;
    const _perfReplayFieldStart = this.perf?.markStart() || 0;
    this.actionReplay?.recordTerrainMutation(replayTick);
    this.perf?.markEndSpike('explosion.replayFieldCopy', _perfReplayFieldStart);
    if (this.skyBirds) {
      this.skyBirds.notifyExplosion(x, y, blastRadius);
    }

    // 2. Explosion audio & presentation FX (delegated to BattleEffectsPresenter!)
    const scale = Math.max(0.55, blastRadius / 46);
    sfx.playExplosion(scale);
    const mergedConfetti = impactBiome?.confettiColors
      ? [...confettiColors, ...impactBiome.confettiColors]
      : confettiColors;
    if (this.fx) {
      this.fx.playExplosionFx(x, y, blastRadius, mergedConfetti);
    }
    this.actionReplay?.recordEvent(replayTick, 'explosion', {
      x,
      y,
      blastRadius,
      confettiColors: mergedConfetti,
      scale,
    });

    // 3. Blast damage & airborne knockback launch (with per-team damage scaling & knockback scaling)
    const attackerSlot = hitSource?.attackerTeamId;
    const teamDmgScale = attackerSlot ? getTeamRule(this.rules, attackerSlot).damageScale : 1.0;
    const effectiveRadius = blastRadius + COMBAT_CONFIG.BLAST_SCRAP_RADIUS_PAD_PX;
    // Blast any previously fallen Scrap pieces, detached debris, & mines via PhysicsWorld before shattering newly defeated Scraps
    // (Skip live Scrap ragdoll bodies here because `s.applyDamage` below applies calibrated combat knockback!)
    if (this.physicsWorld) {
      this.physicsWorld.applyExplosion(x, y, blastRadius + COMBAT_CONFIG.BLAST_DEBRIS_RADIUS_PAD_PX, {
        force: knockback * kbScale,
        upwardBias: upwardBias * kbScale,
        filter: (b) => !b.userData?.isLiveScrapRagdoll,
      });
    }
    for (const s of this.scraps) {
      if (!s.alive) continue;
      const dx = s.centerX - x;
      const dy = s.centerY - y;
      const dist = Math.hypot(dx, dy);
      if (dist < effectiveRadius) {
        const falloff = 1 - Math.pow(dist / effectiveRadius, COMBAT_CONFIG.BLAST_FALLOFF_EXPONENT);
        const surfBiome = this.terrainPhysics.getBiomeDefAt(s.x, s.y + 4);
        // Combine surface splash modifier (e.g. high_grass/shallow_water cushion vs glass/brick shatter!)
        const biomeSplashMult =
          ((surfBiome?.splashDmgMult ?? 1.0) + (impactBiome?.splashDmgMult ?? 1.0)) * 0.5;
        const biomeKbMult = surfBiome?.knockbackMult ?? 1.0;
        const dmg = Math.max(1, Math.round(damage * falloff * teamDmgScale * biomeSplashMult));

        let nx = dist > 3 ? dx / dist : Math.random() < 0.5 ? -0.65 : 0.65;
        let ny = dist > 3 ? dy / dist : -0.85;
        if (ny > -0.25) {
          ny = -0.35 - Math.abs(ny) * 0.45;
          const nLen = Math.hypot(nx, ny) || 1;
          nx /= nLen;
          ny /= nLen;
        }

        const totalKb = kbScale * biomeKbMult;
        const imp = knockback * totalKb * (0.48 + 0.58 * falloff);
        const impX = nx * imp;
        const impY = Math.min(
          ny * imp - upwardBias * totalKb * (0.45 + 0.55 * falloff),
          -(
            COMBAT_CONFIG.BLAST_MIN_UPWARD_BASE +
            upwardBias * COMBAT_CONFIG.BLAST_MIN_UPWARD_BIAS_FRAC * falloff
          ) * totalKb
        );

        if (attackerSlot && attackerSlot !== s.teamId) {
          this.recordTeamDamage(attackerSlot, dmg);
        }

        const blastHitSource = hitSource
          ? {
              ...hitSource,
              cause:
                hitSource.cause ||
                (hitSource.weaponKind === 'mine' ? DAMAGE_CAUSE.MINE : DAMAGE_CAUSE.BLAST),
            }
          : { cause: DAMAGE_CAUSE.BLAST };
        s.applyDamage(dmg, impX, impY, blastHitSource);
      }
    }
    this.emitHudState();
    this.perf?.markEndSpike('explosion.total', _perfExpStart);
  }

  spawnPaperConfetti(x, y, count = 14, hexColors = ['#D65A47', '#F2B44E', '#F7F1E3']) {
    this.fx?.spawnPaperConfetti(x, y, count, hexColors);
    this.actionReplay?.recordEvent(this.simLoop?.tickCount ?? 0, 'confetti', {
      x,
      y,
      count,
      colors: hexColors,
    });
  }

  spawnSmokePuff(x, y, scale = 0.45, tint = 0xf5efe2) {
    this.fx?.spawnSmokePuff(x, y, scale, tint);
    this.actionReplay?.recordEvent(this.simLoop?.tickCount ?? 0, 'smoke', { x, y, scale, tint });
  }

  spawnWaterSplash(x, y, big = false) {
    this.fx?.spawnWaterSplash(x, y, this.theme, big);
    this.actionReplay?.recordEvent(this.simLoop?.tickCount ?? 0, 'splash', { x, y, big });
  }

  spawnDamageNumber(x, y, text, color) {
    this.fx?.spawnDamageNumber(x, y, text, color);
    this.actionReplay?.recordEvent(this.simLoop?.tickCount ?? 0, 'damagePopup', {
      x,
      y,
      text,
      color,
    });
  }

  _updateProceduralMusic(rawDt) {
    const slots = this.activeSlotIds?.length ? this.activeSlotIds : ['teamA', 'teamB'];
    const teamHealthRatios = [];
    let lowestTeamAliveCount = Infinity;

    if (this.matchRunning && !this.isTrainingMode && !this.isEditorMode && this.scraps?.length) {
      for (const slotId of slots) {
        const members = this.scraps.filter((s) => s.teamId === slotId);
        if (members.length === 0) continue;
        let hpSum = 0;
        let maxHpSum = 0;
        let aliveCount = 0;
        for (const m of members) {
          const maxHp = Math.max(1, m.maxHp || SCRAP_MAX_HP);
          maxHpSum += maxHp;
          if (m.alive) {
            hpSum += Math.max(0, m.hp);
            aliveCount++;
          }
        }
        const ratio = maxHpSum > 0 ? hpSum / maxHpSum : 0;
        teamHealthRatios.push(ratio);
        if (aliveCount > 0 && aliveCount < lowestTeamAliveCount) {
          lowestTeamAliveCount = aliveCount;
        }
      }
    }
    if (!Number.isFinite(lowestTeamAliveCount)) lowestTeamAliveCount = 4;

    const suddenDeathActive = !!(
      this.matchRunning &&
      this.rules?.suddenDeathTurn > 0 &&
      this.turnNumber >= this.rules.suddenDeathTurn
    );

    lofiMusic.update(rawDt, {
      matchRunning: this.matchRunning,
      isPaused: this.isPaused,
      isTraining: this.isTrainingMode,
      isEditor: this.isEditorMode,
      gameOver: this.phase === BATTLE_PHASE.GAME_OVER,
      teamHealthRatios,
      lowestTeamAliveCount,
      suddenDeathActive,
      turnTimer: this.turnTimer ?? this.turnDuration ?? TURN_DURATION,
    });
  }

  _syncAmbientGraphicsVisibility(settings = null) {
    const cfg = settings || graphicsSettings.getSettings();
    if (this.marineLife?.setVisible) {
      this.marineLife.setVisible(cfg.showMarineLife !== false);
    }
    if (this.skyBirds?.setVisible) {
      this.skyBirds.setVisible(cfg.showSkyBirds !== false);
    }
    if (this.fx?.setWindLeavesVisible) {
      this.fx.setWindLeavesVisible(cfg.showFloatingConfetti !== false);
    }
  }

  applyGraphicsPreset(settings) {
    const cfg = settings || graphicsSettings.getSettings();
    if (this.landscapeLighting?.setShadersEnabled) {
      this.landscapeLighting.setShadersEnabled(cfg.useLightingShaders !== false);
    }
    if (this.terrainArt?.setGlassShaderEnabled) {
      this.terrainArt.setGlassShaderEnabled(cfg.useGlassShader !== false);
    }
    this._syncAmbientGraphicsVisibility(cfg);
    this._updateDefaultZoom();
    this._updatePerfCounts();
  }

  _getWebGLGpuLabel() {
    if (this._cachedGpuLabel) return this._cachedGpuLabel;
    const gl = this.sys?.renderer?.gl;
    if (!gl) {
      this._cachedGpuLabel = 'Canvas2D';
      return this._cachedGpuLabel;
    }
    try {
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      const raw = ext
        ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)
        : gl.getParameter(gl.RENDERER);
      this._cachedGpuLabel = String(raw || 'WebGL').replace(/^ANGLE \((.+)\)$/, '$1').slice(0, 54);
    } catch {
      this._cachedGpuLabel = 'WebGL';
    }
    return this._cachedGpuLabel;
  }

  _updatePerfCounts() {
    if (!this.perf) return;
    const rendererType = this.sys?.renderer?.type === Phaser.WEBGL ? 'WebGL' : 'Canvas';
    const gl = this.sys?.renderer?.gl;
    const shaderNames = [];
    if (this.landscapeLighting?.terrainShader?.visible) {
      const fboTag = this.landscapeLighting.usesDownscaledFbo
        ? `(${this.landscapeLighting.terrainFboW}×${this.landscapeLighting.terrainFboH})`
        : '';
      shaderNames.push(`TerrainLightShadow${fboTag}`);
    }
    if (this.landscapeLighting?.atmosphereShader?.visible) {
      const fboTag = this.landscapeLighting.usesDownscaledFbo
        ? `(${this.landscapeLighting.atmoFboW}×${this.landscapeLighting.atmoFboH})`
        : '';
      shaderNames.push(`AtmosphericNightBloom${fboTag}`);
    }
    if (this.terrainArt?.glassIsShader && this.terrainArt?.glassDisplay?.visible) {
      const gb = this.terrainArt.glassBounds;
      const gTag = gb ? `(${gb.w}×${gb.h})` : '';
      shaderNames.push(`GlassTerrain${gTag}`);
    }

    const bodies = this.physicsWorld?.bodies || [];
    let awakeBodies = 0;
    for (let i = 0; i < bodies.length; i++) {
      if (!bodies[i].sleeping && !bodies[i].isStatic) awakeBodies++;
    }

    let visibleTerrainTiles = 0;
    const mainTiles = this.terrainArt?.mainTiles || [];
    for (let i = 0; i < mainTiles.length; i++) {
      if (mainTiles[i].sprite?.visible) visibleTerrainTiles++;
    }

    const activeLights = this.terrainArt?.lightsExtinguished
      ? 0
      : (this.terrainArt?.lights?.filter((l) => !l.destroyed).length || 0);

    this.perf.setCounts({
      renderer: rendererType,
      gpu: this._getWebGLGpuLabel(),
      quality: graphicsSettings.getPreset().label,
      dpr: typeof window !== 'undefined' ? Number((window.devicePixelRatio || 1).toFixed(2)) : 1,
      canvasW: gl ? gl.drawingBufferWidth : this.scale?.width || 0,
      canvasH: gl ? gl.drawingBufferHeight : this.scale?.height || 0,
      worldW: this.worldW || WORLD_W,
      worldH: this.worldH || WORLD_H,
      shaderCount: shaderNames.length,
      shaderNames,
      visibleTerrainTiles,
      totalTerrainTiles: mainTiles.length,
      scraps: this.scraps?.length || 0,
      bodies: bodies.length,
      awakeBodies,
      joints: this.physicsWorld?.joints?.length || 0,
      projectiles:
        (this.weapons?.projectiles?.length || 0) +
        (this.weapons?.mines?.length || 0) +
        (this.weapons?.airplanes?.length || 0),
      debris: this.scrapDebris?.pieces?.length || 0,
      decorations: this.terrainArt?.decorations?.length || 0,
      lights: this.terrainArt?.lights?.length || 0,
      activeLights,
      clouds: this.hangingClouds?.length || 0,
      birds: this.skyBirds?.visible ? this.skyBirds.birds?.length || 0 : 0,
      fish: this.marineLife?.visible ? this.marineLife.fish?.length || 0 : 0,
      replayFrames: this.actionReplay?.recorder?.frameCount ?? 0,
    });
  }

  update(time, deltaMs) {
    if (!this.assetsReady) return;
    const perf = this.perf;
    perf?.beginFrame(deltaMs);

    const rawDt = Math.min(TURN_CONFIG.MAX_CLOCK_DT_SEC, Math.max(0, deltaMs / 1000));
    perf?.begin('music');
    this._updateProceduralMusic(rawDt);
    perf?.end('music');
    if (this.isPaused) {
      perf?.endFrame();
      return;
    }

    const renderDt = Math.min(TURN_CONFIG.MAX_FRAME_DT_SEC, rawDt);
    this.atmosphereTimeSec += rawDt;

    // Ambient diorama presentation always updates at native display refresh rate
    this._updateAtmosphere(rawDt);

    perf?.begin('fieldAnim');
    for (const a of this.fieldAnimators) a.update(renderDt);
    perf?.end('fieldAnim');

    if (this.terrainArt) {
      perf?.begin('terrainArt');
      this.terrainArt.update(renderDt);
      perf?.end('terrainArt');
    }
    if (this.marineLife?.visible) {
      perf?.begin('marineLife');
      this.marineLife.update(renderDt, time);
      perf?.end('marineLife');
    }
    if (this.skyBirds?.visible) {
      perf?.begin('skyBirds');
      this.skyBirds.update(renderDt);
      perf?.end('skyBirds');
    }
    if (this.fx) {
      perf?.begin('fx');
      this.fx.update(renderDt);
      perf?.end('fx');
    }

    // During Action Replay, live simulation is paused while interpolated replay playback drives visuals
    if (this.actionReplay?.isPlaying) {
      perf?.begin('replay.play');
      this.actionReplay.update(rawDt, time);
      perf?.end('replay.play');
      perf?.endFrame();
      return;
    }

    // Glenn Fiedler's "Fix Your Timestep!":
    // Advance ALL physics & gameplay simulation in exact deterministic 60 Hz fixed steps,
    // then render once per display frame using the fractional accumulator remainder `alpha`.
    const { steps, alpha } = this.simLoop.advance(rawDt, (fixedDt, simTime, tick) => {
      this._stepSimulation(fixedDt, simTime, tick);
    });
    perf?.recordSimSteps(steps, alpha);

    this._renderFrame(renderDt, alpha, time);

    this._perfCountTick = (this._perfCountTick + 1) % 15;
    if (this._perfCountTick === 0) {
      this._updatePerfCounts();
    }
    perf?.endFrame();
  }

  /**
   * Executes one exact deterministic fixed-timestep (60 Hz) simulation tick,
   * completely decoupled from display frame rate.
   */
  _stepSimulation(fixedDt, simTime, tick) {
    const perf = this.perf;
    if (this.terrainPhysics && this.physicsWorld) {
      // Snapshot previous kinematic poses before integrating this fixed step
      perf?.begin('sim.physics');
      for (let i = 0; i < this.scraps.length; i++) {
        this.scraps[i].capturePreviousState();
      }

      this.physicsWorld.setGravity(this.gravity);
      this.physicsWorld.setWind(this.wind);
      this.physicsWorld.setWaterY(this.waterY);
      this.physicsWorld.stepFixed(fixedDt);
      perf?.end('sim.physics');

      perf?.begin('sim.scraps');
      for (let i = 0; i < this.scraps.length; i++) {
        this.scraps[i].stepSimulation(fixedDt);
      }
      this._resolveScrapCollisions();
      perf?.end('sim.scraps');

      if (this.scrapDebris) {
        perf?.begin('sim.debris');
        this.scrapDebris.stepSimulation(fixedDt);
        perf?.end('sim.debris');
      }
      if (this.weapons) {
        perf?.begin('sim.weapons');
        this.weapons.stepSimulation(fixedDt, this.terrainPhysics, this.wind);
        perf?.end('sim.weapons');
      }
    }

    if (this.matchRunning) {
      perf?.begin('sim.turn');
      this._updateTurnStateMachine(fixedDt);
      perf?.end('sim.turn');
      // Record the post-tick decoupled simulation frame into the rolling ~10s Action Replay buffer
      perf?.begin('sim.replayRec');
      this.actionReplay?.captureTick(tick, simTime);
      perf?.end('sim.replayRec');
    }
  }

  /**
   * Executes one display-rate presentation pass using state interpolation factor `alpha` in [0, 1].
   */
  _renderFrame(renderDt, alpha, time) {
    const perf = this.perf;
    // Coalesce any craters blasted during this frame's simulation ticks into ONE dirty-rect redraw!
    if (this.terrainArt?._pendingDirtyRect) {
      const tFlush = perf?.markStart() || 0;
      this.terrainArt.flushDirtyRedraw();
      perf?.markEndSpike('terrain.flushDirtyRedraw', tFlush);
    }

    if (this.terrainPhysics && this.physicsWorld) {
      perf?.begin('render.scraps');
      for (let i = 0; i < this.scraps.length; i++) {
        this.scraps[i].render(renderDt, alpha, time);
      }
      perf?.end('render.scraps');
      if (this.scrapDebris) {
        perf?.begin('render.debris');
        this.scrapDebris.render(renderDt, alpha);
        perf?.end('render.debris');
      }
      if (this.weapons) {
        perf?.begin('render.weapons');
        this.weapons.render(renderDt, alpha);
        perf?.end('render.weapons');
      }
    }

    perf?.begin('render.camera');
    this._updateCamera(renderDt);
    perf?.end('render.camera');
  }

  /**
   * Delegates inter-Scrap collision & elastic domino knockback physics to PhysicsWorld's
   * CharacterController and triggers game-level audio, smoke, credit propagation & bonk damage!
   */
  _resolveScrapCollisions() {
    if (!this.physicsWorld) return;
    this.physicsWorld.characterController.resolveCharacterCollisions(
      this.scraps,
      ({ a, b, striker, victim, impactSpeed, midX, midY }) => {
        if (victim && striker?.lastHitInfo) {
          victim.lastHitInfo = { ...striker.lastHitInfo, timestamp: performance.now() };
        }
        sfx.playBounce(Math.min(1.0, 0.55 + impactSpeed / 450));
        this.spawnSmokePuff(midX, midY, 0.42, 0xfaf3e3);

        if (impactSpeed > COMBAT_CONFIG.BONK_SPEED_THRESHOLD) {
          const bonkDmg = Math.min(
            COMBAT_CONFIG.BONK_DAMAGE_MAX,
            Math.max(
              COMBAT_CONFIG.BONK_DAMAGE_MIN,
              Math.round((impactSpeed - COMBAT_CONFIG.BONK_SPEED_BASE) * COMBAT_CONFIG.BONK_DAMAGE_SCALE)
            )
          );
          if (victim) {
            victim.applyDamage(bonkDmg, 0, 0, {
              ...(striker?.lastHitInfo || {}),
              cause: DAMAGE_CAUSE.COLLISION,
            });
          } else {
            a.applyDamage(Math.ceil(bonkDmg * 0.5), 0, 0, {
              ...(b.lastHitInfo || {}),
              cause: DAMAGE_CAUSE.COLLISION,
            });
            b.applyDamage(Math.ceil(bonkDmg * 0.5), 0, 0, {
              ...(a.lastHitInfo || {}),
              cause: DAMAGE_CAUSE.COLLISION,
            });
          }
          this.emitHudState();
        }

        // Tumbling/falling Scraps colliding with another Scrap turn into live physics ragdolls!
        const tryRagdollOnScrapHit = (sc, other) => {
          if (!sc || !sc.alive || sc.isRagdoll) return;
          const dx = sc.centerX - other.centerX;
          const dy = sc.centerY - other.centerY;
          const len = Math.hypot(dx, dy) || 1;
          sc.enterRagdoll({
            vx: sc.vx,
            vy: sc.vy,
            impactNormalX: dx / len,
            impactNormalY: dy / len,
            canDomino: true,
          });
        };

        if (striker && striker.alive && !striker.isRagdoll) {
          tryRagdollOnScrapHit(striker, victim || (striker === a ? b : a));
        } else if (!striker) {
          tryRagdollOnScrapHit(a, b);
          tryRagdollOnScrapHit(b, a);
        }
      }
    );
  }

  _updateAtmosphere(rawDt) {
    const perf = this.perf;
    const t = this.atmosphereTimeSec;

    // Frame-rate-independent, constant-velocity Day/Night Cycle progression (0 = frozen time)
    if (this.dayNight) {
      perf?.begin('atmo.dayNight');
      const cycleTurns = this.rules?.dayCycleTurns ?? 4;
      const stepped = stepDayNightPhase({
        dayPhase: this.dayPhase,
        targetDayPhase: this.targetDayPhase,
        rawDt,
        isEditorMode: this.isEditorMode,
        editorTargetPhase: this.editorTool.dayPhase ?? 0.18,
        matchRunning: this.matchRunning,
        cycleTurns,
      });
      this.dayPhase = stepped.dayPhase;
      this.targetDayPhase = stepped.targetDayPhase;

      const meta = this.dayNight.applyPhase(this.dayPhase, t, {
        waterLayers: this.waterLayers,
        terrainArt: this.terrainArt,
        scrapDebris: this.scrapDebris,
        skyBirds: this.skyBirds,
      });
      perf?.end('atmo.dayNight');

      if (this.landscapeLighting) {
        perf?.begin('atmo.lighting');
        this.landscapeLighting.update(rawDt, meta, this.scraps);
        perf?.end('atmo.lighting');
      }
      if (meta && meta.label !== this._lastTodLabel) {
        this._lastTodLabel = meta.label;
        if (this.matchRunning) this.emitHudState();
      }
    }

    perf?.begin('atmo.cloudsWater');
    // Smooth frame-rate-independent Sudden Death rising tide!
    if (Math.abs(this.targetWaterY - this.waterY) > 0.25) {
      const waterBlend = 1 - Math.exp(-TURN_CONFIG.WATER_RISE_LERP_RATE * rawDt);
      this.waterY += (this.targetWaterY - this.waterY) * waterBlend;
      if (this.terrainPhysics) this.terrainPhysics.waterY = this.waterY;
    }

    for (const w of this.waterLayers) {
      w.baseY = this.waterY + (w.yOffset ?? 0);
      w.img.x = w.baseX + Math.sin(t * w.speed) * w.amp;
      w.img.y = w.baseY + Math.cos(t * Math.abs(w.speed) * 1.2) * 3;
    }

    for (let i = 0; i < this.hangingClouds.length; i++) {
      const cl = this.hangingClouds[i];
      const x = cl.baseX + Math.sin(t * 0.7 + cl.phase) * cl.amp;
      const y = cl.baseY + Math.cos(t * 0.9 + cl.phase) * 2.5;
      cl.img.setPosition(x, y);
      if (cl.stringImg) {
        const dx = x - cl.baseX;
        const dy = Math.max(10, y - 22);
        cl.stringImg.setDisplaySize(2, Math.hypot(dx, dy));
        cl.stringImg.setRotation(-Math.atan2(dx, dy));
      }
    }

    if (this.fx) {
      this.fx.updateWindLeaves(rawDt, t, this.wind, this.worldW || WORLD_W);
    }
    perf?.end('atmo.cloudsWater');
  }

  _updateTurnStateMachine(dt) {
    switch (this.phase) {
      case BATTLE_PHASE.TURN_INTRO:
        this.introTimer -= dt;
        if (this.introTimer <= 0) {
          this.phase = BATTLE_PHASE.PLAYING;
          if (this.activeScrap && this.activeScrap.isAI) {
            this.ai.startTurn(this.activeScrap);
          }
          this.emitHudState();
        }
        return;

      case BATTLE_PHASE.PLAYING: {
        if (!this.activeScrap || !this.activeScrap.alive) {
          this.ai.cancel();
          this.phase = BATTLE_PHASE.SETTLING;
          this.settleTimer = TURN_CONFIG.SETTLE_AFTER_DEATH_SEC;
          this.emitHudState();
          return;
        }

        if (!this.isTrainingMode) {
          this.turnTimer = Math.max(0, this.turnTimer - dt);
          const secCeil = Math.ceil(this.turnTimer);
          if (
            secCeil <= TURN_CONFIG.URGENT_TICK_START_SEC &&
            secCeil > 0 &&
            secCeil < this.lastTickSecond
          ) {
            this.lastTickSecond = secCeil;
            sfx.playBeep(secCeil === 1 ? 940 : 660);
          }

          if (this.turnTimer <= 0) {
            this.activeScrap.isCharging = false;
            this.activeScrap.chargeRatio = 0;
            this.ai.cancel();
            this.fx?.clearAirstrikeReticle();
            this.phase = BATTLE_PHASE.SETTLING;
            this.settleTimer = TURN_CONFIG.SETTLE_AFTER_TIMEOUT_SEC;
            this.emitHudState();
            return;
          }
        }

        if (!this.activeScrap.isAI) {
          this.inputController.handleHumanControls(dt, true);
        } else {
          this.ai.update(dt);
        }

        this._throttledHudSync(dt);
        return;
      }

      case BATTLE_PHASE.FIRING:
        this.inputController.handleFiringInput();

        if (!this.weapons.hasActiveProjectiles()) {
          if (this._resumePlayingAfterShot && this.activeScrap?.alive && this.turnTimer > 1) {
            this._resumePlayingAfterShot = false;
            this.phase = BATTLE_PHASE.PLAYING;
            this.activeScrap.ensureValidWeapon();
            this.activeScrap.selectWeapon(this.activeScrap.selectedWeaponIndex, false);
            if (this.activeScrap.isAI) this.ai.startTurn(this.activeScrap);
            this.emitHudState();
          } else if (
            this._allowRetreatAfterShot &&
            this.activeScrap?.alive &&
            this.retreatDuration > 0
          ) {
            this.phase = BATTLE_PHASE.RETREAT;
            this.retreatTimer = this.retreatDuration;
            if (this.activeScrap.isAI) {
              this.ai.startRetreat(this.activeScrap);
            }
            this.emitHudState();
          } else {
            this.phase = BATTLE_PHASE.SETTLING;
            this.settleTimer = TURN_CONFIG.SETTLE_AFTER_SHOT_SEC;
            this.emitHudState();
          }
        }
        return;

      case BATTLE_PHASE.RETREAT:
        this.retreatTimer -= dt;
        if (this.activeScrap?.alive) {
          if (!this.activeScrap.isAI) {
            this.inputController.handleHumanControls(dt, false);
          } else {
            this.ai.updateRetreat(dt);
          }
        }
        if (this.retreatTimer <= 0 || !this.activeScrap?.alive) {
          this.phase = BATTLE_PHASE.SETTLING;
          this.settleTimer = TURN_CONFIG.SETTLE_AFTER_RETREAT_SEC;
          this.emitHudState();
        }
        this._throttledHudSync(dt);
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

  _updateCamera(dt) {
    const cam = this.cameras.main;
    cam.zoom += (this.targetZoom - cam.zoom) * Math.min(1, dt * CAMERA_CONFIG.ZOOM_LERP_RATE);

    if (this.isEditorMode) {
      this.inputController.updateEditorCameraPan(dt);
      return;
    }

    if (this.manualCamTimer > 0) {
      this.manualCamTimer -= dt;
      return;
    }

    if (!this.matchRunning) {
      const W = this.worldW || WORLD_W;
      const H = this.worldH || WORLD_H;
      const panAmp = Math.min(CAMERA_CONFIG.TITLE_PAN_MAX_AMPLITUDE, W * CAMERA_CONFIG.TITLE_PAN_WIDTH_FRAC);
      const panX = W / 2 + Math.sin(performance.now() * CAMERA_CONFIG.TITLE_PAN_SPEED) * panAmp;
      const titleLerp = Math.min(1, dt * CAMERA_CONFIG.TITLE_PAN_LERP);
      cam.scrollX += (panX - cam.width / 2 - cam.scrollX) * titleLerp;
      cam.scrollY += (H * CAMERA_CONFIG.TITLE_CENTER_Y_FRAC - cam.height / 2 - cam.scrollY) * titleLerp;
      return;
    }

    let focusX = this.camTargetX;
    let focusY = this.camTargetY;
    const proj = this.weapons?.getFocusObject();
    const flyingScrap = !proj
      ? this.scraps.find((s) => s.alive && (s.isRagdoll || ((s.isKnocked || s.isTumbling) && !s.grounded)))
      : null;
    if (proj) {
      focusX = proj.x;
      focusY = proj.y;
    } else if (flyingScrap) {
      focusX = flyingScrap.x;
      focusY = flyingScrap.y + CAMERA_CONFIG.FLYING_SCRAP_Y_OFFSET;
    } else if (this.activeScrap && this.activeScrap.alive) {
      focusX = this.activeScrap.x;
      focusY = this.activeScrap.y + CAMERA_CONFIG.ACTIVE_SCRAP_Y_OFFSET;
    }

    this.camTargetX = focusX;
    this.camTargetY = focusY;

    const lerpRate = proj ? CAMERA_CONFIG.FOLLOW_PROJECTILE_LERP : CAMERA_CONFIG.FOLLOW_SCRAP_LERP;
    const lerp = Math.min(1, dt * lerpRate);
    cam.scrollX += (focusX - cam.width / 2 - cam.scrollX) * lerp;
    cam.scrollY += (focusY - cam.height / 2 - cam.scrollY) * lerp;
  }

  _throttledHudSync(dt) {
    this._hudAcc = (this._hudAcc || 0) + dt;
    if (this._hudAcc >= TURN_CONFIG.HUD_SYNC_INTERVAL_SEC) {
      this._hudAcc = 0;
      this.emitHudState();
    }
  }

  emitHudState() {
    if (!this.hudCallbacks?.onStateUpdate) return;
    const _perfHudStart = this.perf?.markStart() || 0;
    const slots = this.activeSlotIds?.length ? this.activeSlotIds : ['teamA', 'teamB'];
    const teams = slots.map((slotId) => {
      const list = this.scraps.filter((s) => s.teamId === slotId);
      const hp = list.reduce((sum, s) => sum + (s.alive ? s.hp : 0), 0);
      const alive = list.filter((s) => s.alive).length;
      return {
        slotId,
        config: { ...(this.slotConfigs[slotId] || {}) },
        palette: TEAMS[slotId] || TEAMS.teamA,
        hp,
        maxHp: Math.max(1, this._initialTeamMaxHp?.[slotId] || 400),
        alive,
        total: Math.max(1, this._initialTeamCounts?.[slotId] || 4),
      };
    });
    const bySlot = Object.fromEntries(teams.map((t) => [t.slotId, t]));
    const slotConfigsSnap = {};
    for (const slotId of TEAM_SLOT_IDS) {
      if (this.slotConfigs[slotId]) slotConfigsSnap[slotId] = { ...this.slotConfigs[slotId] };
    }

    this.hudCallbacks.onStateUpdate({
      phase: this.phase,
      turnNumber: this.turnNumber,
      turnTimer: this.turnTimer,
      retreatTimer: this.retreatTimer,
      wind: this.wind,
      maxWind: Math.max(1, this.maxWind || MAX_WIND),
      activeSlotIds: [...slots],
      teams,
      teamAHp: bySlot.teamA?.hp ?? 0,
      teamBHp: bySlot.teamB?.hp ?? 0,
      maxTeamHp: 400,
      maxTeamAHp: bySlot.teamA?.maxHp ?? 400,
      maxTeamBHp: bySlot.teamB?.maxHp ?? 400,
      teamATotal: bySlot.teamA?.total ?? 4,
      teamBTotal: bySlot.teamB?.total ?? 4,
      teamAAlive: bySlot.teamA?.alive ?? 0,
      teamBAlive: bySlot.teamB?.alive ?? 0,
      activeTestCaseName: this.activeTestCase?.name || null,
      isTrainingMode: !!this.isTrainingMode,
      isAllAIMatch: this.isAllAIMatch(),
      demoSpeed: this.demoSpeed || 1,
      trainingScenario: this.isTrainingMode ? this.activeTrainingScenario : null,
      slotConfigs: slotConfigsSnap,
      activeScrap: this.activeScrap
        ? {
            id: this.activeScrap.id,
            name: this.activeScrap.name,
            teamId: this.activeScrap.teamId,
            isAI: this.activeScrap.isAI,
            species: this.activeScrap.species,
            speciesLabel: this.activeScrap.speciesCfg.label,
            hp: this.activeScrap.hp,
            weapons: this.activeScrap.weapons.map((w) => ({ ...w })),
            selectedWeaponIndex: this.activeScrap.selectedWeaponIndex,
            surfaceBiome: this.terrainPhysics
              ? this.terrainPhysics.getBiomeDefAt(this.activeScrap.x, this.activeScrap.y + 4)
              : null,
          }
        : null,
      activeBiomes: this.terrainPhysics ? this.terrainPhysics.getActiveBiomes() : [],
      themeName: this.theme?.name || 'Meadow Diorama',
      timeOfDay: this.dayNight?.lastMeta || { label: 'Daytime', icon: '☀️', tone: 'day' },
    });
    this.perf?.markEndSpike('hud.emitState', _perfHudStart);
  }
}
