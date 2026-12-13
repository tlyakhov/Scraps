'use strict';

/**
 * Interactive Test Case Sandbox Mode Controller.
 *
 * Loads deterministic physics/weapon verification test cases, reloads active
 * scenarios cleanly, and captures snapshots of live battles as JSON test cases.
 */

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
  ALL_SPECIES_IDS,
  SPECIES_CONFIG,
  BATTLE_PHASE,
  CAMERA_CONFIG,
  computeCameraZoomBounds,
} from '../game/constants.js';
import {
  DEFAULT_MATCH_RULES,
  normalizeMatchRules,
  resolveWorldMetrics,
} from '../game/matchConfig.js';
import { getDefaultAccessories } from '../data/accessoriesCatalog.js';
import {
  buildDioramaBackdrop,
  buildPaperOceanWaves,
} from '../art/envArt.js';
import { TerrainArtRenderer } from '../art/terrainArt.js';
import { LandscapeLightingSystem } from '../art/lightingShader.js';
import { BattleEffectsPresenter } from '../art/battleEffects.js';
import { TerrainPhysics } from '../game/terrainPhysics.js';
import { Character } from '../game/character.js';
import { WeaponSystem } from '../game/projectiles.js';
import { AIController } from '../game/ai.js';
import { PaperMarineLife } from '../art/ambient/marineLife.js';
import { PaperSkyBirds } from '../art/ambient/skyBirds.js';
import { CharacterDebrisSystem } from '../art/ambient/characterDebris.js';
import { PhysicsWorld } from '../physics/index.js';
import { achievementStore } from '../game/achievements.js';
import { sfx } from '../audio/sfx.js';
import { lofiMusic } from '../audio/lofiMusic.js';

export class TestCaseController {
  /**
   * @param {import('../game/BattleScene.js').BattleScene} scene - Parent battle scene.
   */
  constructor(scene) {
    this.scene = scene;
  }

  startTestCase(testCase) {
    if (!testCase) return;
    sfx.unlock();
    this.scene.setPaused(false);
    if (!this.scene.assetsReady) {
      this.scene._pendingTestCase = testCase;
      return;
    }

    this.scene._clearMatch();
    achievementStore.endMatchTracking();
    this.scene.activeTestCase = JSON.parse(JSON.stringify(testCase));
    this.scene.lastMatchSetup = {
      kind: 'testcase',
      testCase: JSON.parse(JSON.stringify(testCase)),
      modeLabel: `Test Case • ${testCase.name || 'Custom Case'}`,
    };
    this.scene.isTrainingMode = false;
    this.scene.activeTrainingScenario = null;
    this.scene.isCustomMode = false;
    this.scene.rules = normalizeMatchRules(DEFAULT_MATCH_RULES);
    this.scene.worldW = WORLD_W;
    this.scene.worldH = WORLD_H;
    this.scene.waterY = WATER_Y;
    this.scene.targetWaterY = WATER_Y;
    this.scene.gravity = GRAVITY;
    this.scene.maxWind = MAX_WIND;
    this.scene.turnDuration = TURN_DURATION;
    this.scene.retreatDuration = RETREAT_DURATION;
    this.scene.cameras.main.setBounds(0, 0, this.scene.worldW, this.scene.worldH);
    this.scene.theme = this.scene._pickTheme(testCase.themeId || 'meadow');

    const backdrop = buildDioramaBackdrop(this.scene, this.scene.theme);
    this.scene.bgObjects = backdrop.bgObjects;
    this.scene.sunObj = backdrop.sunObj;
    this.scene.moonObj = backdrop.moonObj;
    this.scene.hangingClouds = backdrop.hangingClouds;
    this.scene.fieldAnimators = backdrop.fieldAnimators || [];
    this.scene.dayNight = backdrop.dayNight;

    const startPhase = Number.isFinite(Number(testCase.dayPhase))
      ? ((Number(testCase.dayPhase) % 1) + 1) % 1
      : 0.16;
    this.scene.dayCycleStartOffset = startPhase;
    this.scene.dayPhase = startPhase;
    this.scene.targetDayPhase = startPhase;
    this.scene._lastTodLabel = '';

    this.scene.terrainSeed = Number(testCase.seed) || 1337;
    const initialCraters = Array.isArray(testCase.craters)
      ? testCase.craters.map((c) => ({ cx: c.cx, cy: c.cy, r: c.r }))
      : [];
    this.scene.terrainSpec = {
      layout: testCase.layout || 'flat_cliff',
      themeId: this.scene.theme.id,
      biomeMix: testCase.biomeMix || 'mixed',
      craters: initialCraters,
    };
    this.scene.carvedCraters = initialCraters.map((c) => ({ ...c }));

    this.scene.terrainPhysics = new TerrainPhysics(this.scene.terrainSeed, this.scene.terrainSpec);
    this.scene.physicsWorld = new PhysicsWorld({
      gravity: this.scene.gravity,
      wind: this.scene.wind,
      terrain: this.scene.terrainPhysics,
    });
    this.scene.terrainArt = new TerrainArtRenderer(this.scene, this.scene.terrainPhysics, this.scene.theme);
    this.scene.landscapeLighting = new LandscapeLightingSystem(this.scene, this.scene.terrainArt);

    this.scene.waterLayers = buildPaperOceanWaves(this.scene, this.scene.theme);
    this.scene.marineLife = new PaperMarineLife(this.scene);
    this.scene.skyBirds = new PaperSkyBirds(this.scene, {
      terrainArt: this.scene.terrainArt,
      mountainRidges: backdrop.mountainRidges,
    });
    this.scene.characterDebris = new CharacterDebrisSystem(this.scene, this.scene.physicsWorld);

    this.scene.fx = new BattleEffectsPresenter(this.scene);
    this.scene.fx.initWindLeaves(this.scene.worldW, this.scene.waterY);
    this.scene._syncAmbientGraphicsVisibility();

    const characterSpecs = Array.isArray(testCase.characters) && testCase.characters.length > 0
      ? testCase.characters
      : [{ teamId: 'teamA', isAI: false, species: 'capybara', name: 'Biscuit', x: 1200, y: 800, snapToGround: true, facing: 1, hp: 100 }];

    const presentSlots = TEAM_SLOT_IDS.filter((slotId) =>
      characterSpecs.some((s) => (TEAM_SLOT_IDS.includes(s.teamId) ? s.teamId : 'teamA') === slotId)
    );
    this.scene.activeSlotIds = presentSlots.length >= 2 ? presentSlots : ['teamA', 'teamB'];

    this.scene.slotConfigs = {};
    for (const slotId of TEAM_SLOT_IDS) {
      const specsForSlot = characterSpecs.filter(
        (s) => (TEAM_SLOT_IDS.includes(s.teamId) ? s.teamId : 'teamA') === slotId
      );
      const allAI = specsForSlot.length > 0 && specsForSlot.every((s) => s.isAI);
      const pal = TEAMS[slotId] || TEAMS.teamA;
      this.scene.slotConfigs[slotId] = {
        id: `tc_${slotId}`,
        name: `${pal.slotLabel || slotId} (Test)`,
        type: allAI ? 'cpu' : 'human',
        aiSkill: 'medium',
        slotId,
        isAI: allAI,
      };
    }

    this.scene.characters = characterSpecs.map((spec, idx) => {
      const teamId = TEAM_SLOT_IDS.includes(spec.teamId) ? spec.teamId : 'teamA';
      const x = Phaser.Math.Clamp(Number(spec.x) || 1200 + idx * 120, 100, WORLD_W - 100);
      let y = Number(spec.y) || 780;
      if (spec.snapToGround !== false) {
        const groundY = this.scene.terrainPhysics.findTopGroundY(x);
        if (groundY !== null) y = groundY;
      }
      return new Character(this.scene, {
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

    this.scene._initialTeamCounts = {};
    this.scene._initialTeamMaxHp = {};
    this.scene.teamTurnIndex = {};
    this.scene.matchLog = {};
    for (const slotId of this.scene.activeSlotIds) {
      const list = this.scene.characters.filter((s) => s.teamId === slotId);
      this.scene._initialTeamCounts[slotId] = list.length;
      this.scene._initialTeamMaxHp[slotId] = Math.max(
        100,
        list.reduce((sum, s) => sum + (s.maxHp || 100), 0)
      );
      this.scene.teamTurnIndex[slotId] = -1;
      this.scene.matchLog[slotId] = this.scene._createEmptyTeamLog();
    }
    this.scene._initMatchTelemetry(`Test Case • ${testCase.name || 'Custom Case'}`);

    this.scene.weapons = new WeaponSystem(this.scene);
    this.scene.ai = new AIController(this.scene, 'medium');

    const firstTeam = this.scene.characters[0]?.teamId || this.scene.activeSlotIds[0] || 'teamA';
    const firstIdx = Math.max(0, this.scene.activeSlotIds.indexOf(firstTeam));
    this.scene.turnNumber = 0;
    this.scene.currentTeamId =
      this.scene.activeSlotIds[(firstIdx - 1 + this.scene.activeSlotIds.length) % this.scene.activeSlotIds.length];
    this.scene.activeCharacter = null;
    this.scene.turnTimer = TURN_DURATION;
    this.scene.lastTickSecond = 6;
    this.scene.retreatTimer = 0;
    this.scene.settleTimer = 0;
    this.scene.introTimer = 0;
    this.scene.shotsRemainingThisTurn = 1;
    this.scene._testCaseFixedWind = Number.isFinite(Number(testCase.wind)) ? Math.round(Number(testCase.wind)) : 0;
    this.scene.wind = this.scene._testCaseFixedWind;

    this.scene.matchStats = {
      turns: 0,
      themeName: `${this.scene.theme.name} • ${testCase.name}`,
    };

    const cam = this.scene.cameras.main;
    const W = this.scene.worldW || WORLD_W;
    const H = this.scene.worldH || WORLD_H;
    const zb = computeCameraZoomBounds(cam.width, cam.height, W, H);
    cam.setBounds(-zb.boundsPadX, 0, W + zb.boundsPadX * 2, H);
    this.scene.targetZoom = zb.defaultZoom;
    cam.setZoom(this.scene.targetZoom);
    const first = this.scene.characters[0];
    cam.centerOn(first ? first.x : WORLD_W / 2, first ? first.y - 45 : 740);

    this.scene.matchRunning = true;
    this.scene._beginNextTurn();
  }

  reloadActiveTestCase() {
    if (this.scene.activeTestCase) {
      this.startTestCase(this.scene.activeTestCase);
    }
  }


  captureLiveTestCase(customName = '') {
    const aliveCharacters = this.scene.characters.filter((s) => s.alive);
    const sourceCharacters = aliveCharacters.length > 0 ? aliveCharacters : this.scene.characters;
    return {
      name:
        (customName || '').trim() ||
        `Snapshot Turn ${Math.max(1, this.scene.turnNumber)} (${this.scene.theme?.name || 'Meadow'})`,
      description: `Captured live state on turn ${Math.max(1, this.scene.turnNumber)} with ${this.scene.carvedCraters.length} crater(s) and ${sourceCharacters.length} Scrap(s).`,
      themeId: this.scene.theme?.id || 'meadow',
      layout: this.scene.terrainSpec?.layout || 'random',
      seed: this.scene.terrainSeed || 1337,
      wind: Math.round(this.scene.wind || 0),
      dayPhase: Number(((((this.scene.dayPhase || 0.16) % 1) + 1) % 1).toFixed(2)),
      craters: this.scene.carvedCraters.map((c) => ({ cx: c.cx, cy: c.cy, r: c.r })),
      characters: sourceCharacters.map((s) => ({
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

}
