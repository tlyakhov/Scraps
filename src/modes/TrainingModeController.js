'use strict';

/**
 * Interactive Weapon & Utility Training Dojo Controller.
 *
 * Launches custom single-Scrap training drills with infinite ammo, accessible
 * target placement, automatic Scrap respawning, and open field-manual guides.
 */

import {
  WORLD_W,
  WORLD_H,
  WATER_Y,
  GRAVITY,
  MAX_WIND,
  TURN_DURATION,
  TEAMS,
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
import {
  TRAINING_CONFIG,
  resolveTrainingWeaponIndex,
} from '../game/trainingScenarios.js';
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
import { characterVoices } from '../audio/characterVoices.js';

export class TrainingModeController {
  /**
   * @param {import('../game/BattleScene.js').BattleScene} scene - Parent battle scene.
   */
  constructor(scene) {
    this.scene = scene;
  }

  startTrainingScenario(scenario) {
    if (!scenario) return;
    sfx.unlock();
    this.scene.setPaused(false);
    if (!this.scene.assetsReady) {
      this.scene._pendingTrainingScenario = scenario;
      return;
    }

    this.scene._clearMatch();
    achievementStore.endMatchTracking();
    this.scene.activeTestCase = null;
    this.scene.isCustomMode = false;
    this.scene.isTrainingMode = true;
    this.scene.activeTrainingScenario = scenario;
    this.scene.lastMatchSetup = {
      kind: 'training',
      scenario: { ...scenario },
      modeLabel: `Training • ${scenario.title}`,
    };
    this.scene._testCaseFixedWind = null;

    this.scene.rules = normalizeMatchRules({
      ...DEFAULT_MATCH_RULES,
      ammoMode: 'unlimited',
      dayCycleTurns: 0,
      retreatDuration: 0, // No retreat phase in Training Mode so players can fire weapons & tools immediately
      suddenDeathTurn: 0,
    });
    this.scene.worldW = WORLD_W;
    this.scene.worldH = WORLD_H;
    this.scene.waterY = WATER_Y;
    this.scene.targetWaterY = WATER_Y;
    this.scene.gravity = GRAVITY;
    this.scene.maxWind = MAX_WIND;
    this.scene.turnDuration = TURN_DURATION;
    this.scene.retreatDuration = this.scene.rules.retreatDuration;
    this.scene.cameras.main.setBounds(0, 0, this.scene.worldW, this.scene.worldH);
    this.scene.theme = this.scene._pickTheme(scenario.themeId || 'meadow');

    const backdrop = buildDioramaBackdrop(this.scene, this.scene.theme);
    this.scene.bgObjects = backdrop.bgObjects;
    this.scene.sunObj = backdrop.sunObj;
    this.scene.moonObj = backdrop.moonObj;
    this.scene.hangingClouds = backdrop.hangingClouds;
    this.scene.fieldAnimators = backdrop.fieldAnimators || [];
    this.scene.dayNight = backdrop.dayNight;

    const startPhase = Number.isFinite(Number(scenario.dayPhase))
      ? ((Number(scenario.dayPhase) % 1) + 1) % 1
      : 0.16;
    this.scene.dayCycleStartOffset = startPhase;
    this.scene.dayPhase = startPhase;
    this.scene.targetDayPhase = startPhase;
    this.scene._lastTodLabel = '';

    this.scene.terrainSeed = Number(scenario.seed) || 1101;
    this.scene.terrainSpec = {
      layout: scenario.layout || 'training_range',
      themeId: this.scene.theme.id,
      biomeMix: scenario.biomeMix || 'meadow_classic',
      craters: [],
    };
    this.scene.carvedCraters = [];
    this.scene.wind = Number.isFinite(Number(scenario.wind)) ? Math.round(Number(scenario.wind)) : 0;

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

    this.scene.activeSlotIds = [TRAINING_CONFIG.PLAYER_TEAM_ID, TRAINING_CONFIG.DUMMY_TEAM_ID];
    this.scene.slotConfigs = {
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

    const playerCharacter = this._createTrainingCharacter('player');
    const dummyCharacter = this._createTrainingCharacter('dummy');
    this.scene.characters = [playerCharacter, dummyCharacter];
    characterVoices.preloadSpecies([playerCharacter.species, dummyCharacter.species]);

    this.scene._initialTeamCounts = {
      [TRAINING_CONFIG.PLAYER_TEAM_ID]: 1,
      [TRAINING_CONFIG.DUMMY_TEAM_ID]: 1,
    };
    this.scene._initialTeamMaxHp = {
      [TRAINING_CONFIG.PLAYER_TEAM_ID]: playerCharacter.maxHp,
      [TRAINING_CONFIG.DUMMY_TEAM_ID]: dummyCharacter.maxHp,
    };
    this.scene.teamTurnIndex = {
      [TRAINING_CONFIG.PLAYER_TEAM_ID]: -1,
      [TRAINING_CONFIG.DUMMY_TEAM_ID]: -1,
    };
    this.scene.matchLog = {
      [TRAINING_CONFIG.PLAYER_TEAM_ID]: { damage: 0, totalKills: 0, drownKills: 0, weaponKills: {} },
      [TRAINING_CONFIG.DUMMY_TEAM_ID]: { damage: 0, totalKills: 0, drownKills: 0, weaponKills: {} },
    };

    this.scene.weapons = new WeaponSystem(this.scene);
    this.scene.ai = new AIController(this.scene, 'easy');

    this.scene.turnNumber = 0;
    this.scene.currentTeamId = TRAINING_CONFIG.DUMMY_TEAM_ID;
    this.scene.activeCharacter = null;
    this.scene.turnTimer = TURN_DURATION;
    this.scene.lastTickSecond = 6;
    this.scene.retreatTimer = 0;
    this.scene.settleTimer = 0;
    this.scene.introTimer = 0;
    this.scene.shotsRemainingThisTurn = 1;
    this.scene.matchStats = {
      turns: 0,
      themeName: `Training • ${scenario.title}`,
    };

    const cam = this.scene.cameras.main;
    const W = this.scene.worldW || WORLD_W;
    const H = this.scene.worldH || WORLD_H;
    const zb = computeCameraZoomBounds(cam.width, cam.height, W, H);
    cam.setBounds(-zb.boundsPadX, 0, W + zb.boundsPadX * 2, H);
    this.scene.targetZoom = Math.min(zb.defaultZoom, zb.isUltrawide ? zb.defaultZoom : 1.12);
    cam.setZoom(this.scene.targetZoom);
    const midX = (playerCharacter.x + dummyCharacter.x) * 0.5;
    const midY = (playerCharacter.y + dummyCharacter.y) * 0.5 - 50;
    cam.centerOn(midX, midY);

    this.scene.matchRunning = true;
    this.scene._beginNextTurn();
  }

  _createTrainingCharacter(role) {
    const sc = this.scene.activeTrainingScenario;
    const isPlayer = role === 'player';
    const x = isPlayer ? sc.player.x : sc.dummy.x;
    const groundY = this.scene.terrainPhysics.findTopGroundY(x);
    const y = groundY !== null ? groundY : this.scene.waterY - 260;
    const species = isPlayer ? sc.species : sc.dummy.species;
    const weaponIdx = isPlayer ? resolveTrainingWeaponIndex(sc) : 0;

    return new Character(this.scene, {
      id: `train_${role}_${Date.now().toString(36)}_${Math.floor(Math.random() * 999)}`,
      teamId: isPlayer ? TRAINING_CONFIG.PLAYER_TEAM_ID : TRAINING_CONFIG.DUMMY_TEAM_ID,
      isAI: false,
      species,
      name: isPlayer ? sc.characterName : sc.dummy.name || 'Target Dummy',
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

  _respawnTrainingCharacter(role) {
    if (!this.scene.isTrainingMode || !this.scene.activeTrainingScenario || !this.scene.matchRunning) return;
    const targetTeam =
      role === 'player' ? TRAINING_CONFIG.PLAYER_TEAM_ID : TRAINING_CONFIG.DUMMY_TEAM_ID;
    const prevWeaponIdx =
      role === 'player'
        ? this.scene.characters.find((s) => s.teamId === targetTeam)?.selectedWeaponIndex ??
          resolveTrainingWeaponIndex(this.scene.activeTrainingScenario)
        : 0;

    // Remove dead Scrap(s) on this side and replace with a fresh full-HP Scrap
    for (let i = this.scene.characters.length - 1; i >= 0; i--) {
      if (this.scene.characters[i].teamId === targetTeam) {
        if (this.scene.activeCharacter === this.scene.characters[i]) this.scene.activeCharacter = null;
        this.scene.characters[i].destroy();
        this.scene.characters.splice(i, 1);
      }
    }

    const fresh = this._createTrainingCharacter(role);
    if (role === 'player') {
      fresh.selectedWeaponIndex = prevWeaponIdx;
      this.scene.characters.unshift(fresh);
    } else {
      this.scene.characters.push(fresh);
    }

    this.scene.spawnPaperConfetti(fresh.x, fresh.centerY, 14, ['#F7F1E3', '#E7BA5E', '#6D9C60']);
    this.scene.spawnSmokePuff(fresh.x, fresh.centerY, 0.45, 0xfaf3e3);
    if (role === 'dummy') {
      this.scene.spawnDamageNumber(fresh.x, fresh.y - 48, 'FRESH TARGET READY!', '#2E6F8E');
    } else {
      this.scene.activeCharacter = fresh;
      fresh.setActive(true);
    }
    this.scene.emitHudState();
  }

  reloadActiveTrainingScenario() {
    if (this.scene.isTrainingMode && this.scene.activeTrainingScenario) {
      this.startTrainingScenario(this.scene.activeTrainingScenario);
    }
  }

  selectTrainingFeaturedWeapon() {
    if (!this.scene.isTrainingMode || !this.scene.activeTrainingScenario || !this.scene.activeCharacter) return;
    const idx = resolveTrainingWeaponIndex(this.scene.activeTrainingScenario);
    this.scene.selectActiveWeapon(idx);
  }

  // ===========================================================================
  // CUSTOM LEVEL EDITOR MODE
  // ===========================================================================

}
