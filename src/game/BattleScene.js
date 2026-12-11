import {
  WORLD_W,
  WORLD_H,
  WATER_Y,
  GRAVITY,
  MAX_WIND,
  TURN_DURATION,
  RETREAT_DURATION,
  TEAMS,
  MAP_THEMES,
  ALL_SPECIES_IDS,
  SPECIES_CONFIG,
} from './constants.js';
import {
  DEFAULT_MATCH_RULES,
  normalizeMatchRules,
  resolveWorldMetrics,
} from './matchConfig.js';
import { getDefaultAccessories } from '../art/accessories.js';
import {
  buildDioramaBackdrop,
  buildPaperOceanWaves,
} from '../art/envArt.js';
import { modularAssets, ModularFrameAnimator } from '../art/modularAssetLoader.js';
import { generateWeaponAndProjectileTextures } from '../art/weaponArt.js';
import { TerrainArtRenderer } from '../art/terrainArt.js';
import { LandscapeLightingSystem } from '../art/lightingShader.js';
import { TerrainPhysics } from './terrainPhysics.js';
import { Scrap } from './scrap.js';
import { WeaponSystem } from './projectiles.js';
import { AIController } from './ai.js';
import { PaperMarineLife } from './marineLife.js';
import { teamStore } from './teamStore.js';
import { sfx } from '../audio/sfx.js';
import { scrapVoices } from '../audio/scrapVoices.js';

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
    const { teamA, teamB } = teamStore.getMatchup();
    this.slotConfigs = {
      teamA: { ...teamA, slotId: 'teamA', isAI: teamA.type === 'cpu' },
      teamB: { ...teamB, slotId: 'teamB', isAI: teamB.type === 'cpu' },
    };
  }

  setHudCallbacks(callbacks) {
    this.hudCallbacks = callbacks;
  }

  create() {
    // Generate shared weapon & projectile textures once at boot
    generateWeaponAndProjectileTextures(this);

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
    this.fxAnimators = [];

    this.cameras.main.setBounds(0, 0, this.worldW, this.worldH);
    this.cameras.main.setBackgroundColor('#E8E4DA');

    // Keyboard controls (enableCapture = false so HTML inputs work natively!)
    this.keys = this.input.keyboard.addKeys(
      {
        left: Phaser.Input.Keyboard.KeyCodes.LEFT,
        right: Phaser.Input.Keyboard.KeyCodes.RIGHT,
        up: Phaser.Input.Keyboard.KeyCodes.UP,
        down: Phaser.Input.Keyboard.KeyCodes.DOWN,
        a: Phaser.Input.Keyboard.KeyCodes.A,
        d: Phaser.Input.Keyboard.KeyCodes.D,
        w: Phaser.Input.Keyboard.KeyCodes.W,
        s: Phaser.Input.Keyboard.KeyCodes.S,
        space: Phaser.Input.Keyboard.KeyCodes.SPACE,
        enter: Phaser.Input.Keyboard.KeyCodes.ENTER,
        backspace: Phaser.Input.Keyboard.KeyCodes.BACKSPACE,
        q: Phaser.Input.Keyboard.KeyCodes.Q,
        tab: Phaser.Input.Keyboard.KeyCodes.TAB,
        one: Phaser.Input.Keyboard.KeyCodes.ONE,
        two: Phaser.Input.Keyboard.KeyCodes.TWO,
        three: Phaser.Input.Keyboard.KeyCodes.THREE,
        four: Phaser.Input.Keyboard.KeyCodes.FOUR,
        five: Phaser.Input.Keyboard.KeyCodes.FIVE,
        esc: Phaser.Input.Keyboard.KeyCodes.ESC,
      },
      false
    );

    this.isPaused = false;
    this.input.keyboard.on('keydown-ESC', () => {
      if (this.matchRunning && this.phase !== 'TITLE' && this.phase !== 'GAME_OVER') {
        this.togglePause();
      }
    });

    window.addEventListener('focusin', (e) => {
      if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.tagName === 'SELECT')) {
        this.input.keyboard.enabled = false;
      }
    });
    window.addEventListener('focusout', (e) => {
      if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.tagName === 'SELECT')) {
        this.input.keyboard.enabled = true;
      }
    });

    window.addEventListener('keydown', (e) => {
      const tag = document.activeElement?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (
        ['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab', 'Backspace'].includes(
          e.code
        )
      ) {
        e.preventDefault();
      }
    });

    this.isDraggingCam = false;
    this.dragMoved = false;
    this.manualCamTimer = 0;
    this.camTargetX = WORLD_W / 2;
    this.camTargetY = 740;
    this.targetZoom = 1.05;

    this.input.on('pointerdown', (pointer) => {
      sfx.unlock();
      if (this.isPaused) return;
      this.isDraggingCam = true;
      this.dragMoved = false;
      this.dragStartX = pointer.x;
      this.dragStartY = pointer.y;
      this.camStartScrollX = this.cameras.main.scrollX;
      this.camStartScrollY = this.cameras.main.scrollY;
    });

    this.input.on('pointermove', (pointer) => {
      if (this.isDraggingCam && pointer.isDown) {
        const dx = pointer.x - this.dragStartX;
        const dy = pointer.y - this.dragStartY;
        if (Math.hypot(dx, dy) > 6) {
          this.dragMoved = true;
          this.manualCamTimer = 2.6;
          const zoom = this.cameras.main.zoom || 1;
          this.cameras.main.scrollX = this.camStartScrollX - dx / zoom;
          this.cameras.main.scrollY = this.camStartScrollY - dy / zoom;
        }
      }
    });

    this.input.on('pointerup', (pointer) => {
      const wasClick = this.isDraggingCam && !this.dragMoved;
      this.isDraggingCam = false;
      if (wasClick && this.matchRunning && !this.isPaused) {
        this._handleCanvasClick(pointer);
      }
    });

    this.input.on('wheel', (_pointer, _gameObjects, _dx, dy) => {
      if (this.isPaused) return;
      const cam = this.cameras.main;
      const minZoom = Math.max(0.42, cam.width / (this.worldW || WORLD_W), cam.height / (this.worldH || WORLD_H));
      this.targetZoom = Phaser.Math.Clamp(this.targetZoom - dy * 0.0006, minZoom, 1.4);
    });

    this.scale.on('resize', () => this._updateDefaultZoom());

    this.matchRunning = false;
    this.phase = 'TITLE';
    this.bgObjects = [];
    this.waterLayers = [];
    this.hangingClouds = [];
    this.particles = [];
    this.scraps = [];
    this.terrainPhysics = null;
    this.terrainArt = null;
    this.landscapeLighting = null;
    this.weapons = null;
    this.ai = null;
    this.marineLife = null;

    modularAssets
      .ensureLoaded(this)
      .then(() => {
        this.assetsReady = true;
        if (this._pendingTestCase) {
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
      })
      .catch((err) => {
        console.error('Failed to load modular SVG/PNG assets:', err);
      });
  }

  _updateDefaultZoom() {
    const cam = this.cameras.main;
    if (!cam) return;
    const minZoom = Math.max(0.42, cam.width / (this.worldW || WORLD_W), cam.height / (this.worldH || WORLD_H));
    this.targetZoom = Phaser.Math.Clamp(this.targetZoom, minZoom, 1.4);
  }

  togglePause() {
    this.setPaused(!this.isPaused);
  }

  setPaused(paused) {
    if (!this.matchRunning && paused) return;
    this.isPaused = !!paused;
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
    this.isCustomMode = false;
    this._testCaseFixedWind = null;
    if (!this.assetsReady) return;
    this._setupMatch(this.selectedThemeId, false, DEFAULT_MATCH_RULES);
  }

  startMatch(options = {}) {
    sfx.unlock();
    this.setPaused(false);
    this.activeTestCase = null;
    this._testCaseFixedWind = null;
    if (!this.assetsReady) {
      this._pendingStartOptions = options;
      return;
    }

    const baseRules = options.rules
      ? normalizeMatchRules(options.rules)
      : normalizeMatchRules({
          ...DEFAULT_MATCH_RULES,
          themeId: typeof options === 'string' ? options : options.themeId || this.selectedThemeId,
          teamAScrapCount: options.teamAScrapCount ?? DEFAULT_MATCH_RULES.teamAScrapCount,
          teamBScrapCount: options.teamBScrapCount ?? DEFAULT_MATCH_RULES.teamBScrapCount,
        });

    this.selectedThemeId = baseRules.themeId;
    this.isCustomMode = !!options.isCustomMode;

    const { teamA, teamB } = teamStore.getMatchup();
    const tA = options.teamA || teamA;
    const tB = options.teamB || teamB;
    this.slotConfigs = {
      teamA: { ...tA, slotId: 'teamA', isAI: tA.type === 'cpu' },
      teamB: { ...tB, slotId: 'teamB', isAI: tB.type === 'cpu' },
    };
    this._setupMatch(this.selectedThemeId, true, baseRules);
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
    this.activeTestCase = JSON.parse(JSON.stringify(testCase));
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
    this.fxAnimators = [];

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
    this.terrainArt = new TerrainArtRenderer(this, this.terrainPhysics, this.theme);
    this.landscapeLighting = new LandscapeLightingSystem(this, this.terrainArt);

    this.waterLayers = buildPaperOceanWaves(this, this.theme);
    this.marineLife = new PaperMarineLife(this);

    this.windLeaves = [];
    for (let i = 0; i < 28; i++) {
      const leaf = this.add
        .image(Math.random() * WORLD_W, 100 + Math.random() * (WATER_Y - 220), 'mod_fx_confetti_0')
        .setScale((0.55 + Math.random() * 0.45) / 1.5)
        .setTint(0xfaf3e3)
        .setAlpha(0.55)
        .setDepth(12);
      leaf.phase = Math.random() * Math.PI * 2;
      this.windLeaves.push(leaf);
    }

    const scrapSpecs = Array.isArray(testCase.scraps) && testCase.scraps.length > 0
      ? testCase.scraps
      : [{ teamId: 'teamA', isAI: false, species: 'capybara', name: 'Biscuit', x: 1200, y: 800, snapToGround: true, facing: 1, hp: 100 }];

    const teamASpecs = scrapSpecs.filter((s) => s.teamId !== 'teamB');
    const teamBSpecs = scrapSpecs.filter((s) => s.teamId === 'teamB');
    const teamAAllAI = teamASpecs.length > 0 && teamASpecs.every((s) => s.isAI);
    const teamBAllAI = teamBSpecs.length > 0 && teamBSpecs.every((s) => s.isAI);

    this.slotConfigs = {
      teamA: {
        id: 'tc_teamA',
        name: 'Team A (Test)',
        type: teamAAllAI ? 'cpu' : 'human',
        aiSkill: 'medium',
        slotId: 'teamA',
        isAI: teamAAllAI,
      },
      teamB: {
        id: 'tc_teamB',
        name: 'Team B (Test)',
        type: teamBAllAI ? 'cpu' : 'human',
        aiSkill: 'medium',
        slotId: 'teamB',
        isAI: teamBAllAI,
      },
    };

    this.scraps = scrapSpecs.map((spec, idx) => {
      const teamId = spec.teamId === 'teamB' ? 'teamB' : 'teamA';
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

    this._initialTeamCounts = {
      teamA: this.scraps.filter((s) => s.teamId === 'teamA').length,
      teamB: this.scraps.filter((s) => s.teamId === 'teamB').length,
    };
    this._initialTeamMaxHp = {
      teamA: Math.max(100, this.scraps.filter((s) => s.teamId === 'teamA').reduce((sum, s) => sum + (s.maxHp || 100), 0)),
      teamB: Math.max(100, this.scraps.filter((s) => s.teamId === 'teamB').reduce((sum, s) => sum + (s.maxHp || 100), 0)),
    };

    this.weapons = new WeaponSystem(this);
    this.ai = new AIController(this, 'medium');
    this.airstrikePreview = this.add.graphics().setDepth(47);

    const firstTeam = this.scraps[0]?.teamId || 'teamA';
    this.turnNumber = 0;
    this.currentTeamId = firstTeam === 'teamA' ? 'teamB' : 'teamA';
    this.teamTurnIndex = { teamA: -1, teamB: -1 };
    this.activeScrap = null;
    this.turnTimer = TURN_DURATION;
    this.lastTickSecond = 6;
    this.retreatTimer = 0;
    this.settleTimer = 0;
    this.introTimer = 0;
    this.shotsRemainingThisTurn = 1;
    this._testCaseFixedWind = Number.isFinite(Number(testCase.wind)) ? Math.round(Number(testCase.wind)) : 0;
    this.wind = this._testCaseFixedWind;

    this.matchLog = {
      teamA: { damage: 0, totalKills: 0, drownKills: 0, weaponKills: {} },
      teamB: { damage: 0, totalKills: 0, drownKills: 0, weaponKills: {} },
    };
    this.matchStats = {
      turns: 0,
      themeName: `${this.theme.name} • ${testCase.name}`,
    };

    const cam = this.cameras.main;
    this.targetZoom = Phaser.Math.Clamp(cam.width / 1420, 0.96, 1.18);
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
    for (const obj of this.bgObjects) obj.destroy();
    this.bgObjects = [];
    for (const wl of this.waterLayers) wl.img.destroy();
    this.waterLayers = [];
    this.hangingClouds = [];
    this.fieldAnimators = [];
    this.fxAnimators = [];
    for (const p of this.particles) {
      if (p.sprite) p.sprite.destroy();
    }
    this.particles = [];
    for (const s of this.scraps) s.destroy();
    this.scraps = [];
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
    if (this.airstrikePreview) {
      this.airstrikePreview.destroy();
      this.airstrikePreview = null;
    }
    if (this.windLeaves) {
      for (const l of this.windLeaves) l.destroy();
      this.windLeaves = [];
    }
    if (this.marineLife) {
      this.marineLife.destroy();
      this.marineLife = null;
    }
  }

  _setupMatch(themeId, activePlay, rulesInput = null) {
    this._clearMatch();

    const rules = normalizeMatchRules(
      rulesInput || { ...DEFAULT_MATCH_RULES, themeId: themeId || 'random' }
    );
    this.rules = rules;
    const metrics = resolveWorldMetrics(rules);
    this.worldW = metrics.worldW;
    this.worldH = metrics.worldH;
    this.waterY = metrics.waterY;
    this.targetWaterY = metrics.waterY;
    this.gravity = metrics.gravity;
    this.maxWind = rules.maxWind;
    this.turnDuration = rules.turnDuration;
    this.retreatDuration = rules.retreatDuration;

    this.cameras.main.setBounds(0, 0, this.worldW, this.worldH);

    this.theme = this._pickTheme(themeId || rules.themeId);
    const backdrop = buildDioramaBackdrop(this, this.theme);
    this.bgObjects = backdrop.bgObjects;
    this.sunObj = backdrop.sunObj;
    this.moonObj = backdrop.moonObj;
    this.hangingClouds = backdrop.hangingClouds;
    this.fieldAnimators = backdrop.fieldAnimators || [];
    this.dayNight = backdrop.dayNight;
    this.fxAnimators = [];

    // Configurable Day/Night Cycle state (default 4 turns = 1 full cycle; 0 = frozen time)
    this.dayCycleStartOffset = rules.startDayPhase ?? 0.06;
    this.dayPhase = this.dayCycleStartOffset;
    this.targetDayPhase = this.dayCycleStartOffset;
    this._lastTodLabel = '';

    // Decoupled terrain physics + modular cardboard terrain art with configurable size & proportions!
    const seed = Math.floor(Math.random() * 999999);
    this.terrainSeed = seed;
    const presetLayouts = ['flat_cliff', 'steep_overhang', 'twin_towers', 'arch_canyon'];
    const layout = presetLayouts.includes(rules.terrainArchetype) ? rules.terrainArchetype : 'random';
    this.terrainSpec = {
      layout,
      archetype: layout === 'random' ? rules.terrainArchetype : layout,
      themeId: this.theme.id,
      biomeMix: rules.biomeMix || 'mixed',
      worldW: this.worldW,
      worldH: this.worldH,
      waterY: this.waterY,
      terrainPct: rules.terrainPct,
      waterPct: rules.waterPct,
      craters: [],
    };
    this.carvedCraters = [];
    this.terrainPhysics = new TerrainPhysics(seed, this.terrainSpec);
    this.terrainArt = new TerrainArtRenderer(this, this.terrainPhysics, this.theme);
    this.landscapeLighting = new LandscapeLightingSystem(this, this.terrainArt);

    this.waterLayers = buildPaperOceanWaves(this, this.theme);
    this.marineLife = new PaperMarineLife(this);

    this.windLeaves = [];
    const leafCount = Math.max(18, Math.round(28 * (this.worldW / WORLD_W)));
    for (let i = 0; i < leafCount; i++) {
      const leaf = this.add
        .image(
          Math.random() * this.worldW,
          100 + Math.random() * Math.max(120, this.waterY - 220),
          'mod_fx_confetti_0'
        )
        .setScale((0.55 + Math.random() * 0.45) / 1.5)
        .setTint(0xfaf3e3)
        .setAlpha(0.55)
        .setDepth(12);
      leaf.phase = Math.random() * Math.PI * 2;
      this.windLeaves.push(leaf);
    }

    // Spawn configurable number of Scraps per team (1..8) with configurable map spread & starting HP!
    const countA = rules.teamAScrapCount;
    const countB = rules.teamBScrapCount;
    this._initialTeamCounts = { teamA: countA, teamB: countB };
    this._initialTeamMaxHp = {
      teamA: countA * rules.teamAStartHp,
      teamB: countB * rules.teamBStartHp,
    };

    const teamSpawns = this.terrainPhysics.findTeamSpawnPoints(countA, countB, {
      spawnLayout: rules.spawnLayout,
      teamASpread: rules.teamASpread,
      teamBSpread: rules.teamBSpread,
    });

    const cfgA = this.slotConfigs.teamA;
    const cfgB = this.slotConfigs.teamB;
    const rosterA = this._buildTeamRoster(cfgA, countA);
    const rosterB = this._buildTeamRoster(cfgB, countB);

    this.scraps = [];
    for (let idx = 0; idx < countA; idx++) {
      const mA = rosterA[idx];
      const aPt = teamSpawns.teamA[idx];
      this.scraps.push(
        new Scrap(this, {
          id: `teamA_${idx}`,
          teamId: 'teamA',
          isAI: cfgA.isAI,
          species: mA.species,
          name: mA.name,
          accessories: mA.accessories,
          x: aPt.x,
          y: aPt.y,
          facing: aPt.x < this.worldW / 2 ? 1 : -1,
          maxHp: rules.teamAStartHp,
          hp: rules.teamAStartHp,
          ammoMode: rules.ammoMode,
        })
      );
    }
    for (let idx = 0; idx < countB; idx++) {
      const mB = rosterB[idx];
      const bPt = teamSpawns.teamB[idx];
      this.scraps.push(
        new Scrap(this, {
          id: `teamB_${idx}`,
          teamId: 'teamB',
          isAI: cfgB.isAI,
          species: mB.species,
          name: mB.name,
          accessories: mB.accessories,
          x: bPt.x,
          y: bPt.y,
          facing: bPt.x < this.worldW / 2 ? 1 : -1,
          maxHp: rules.teamBStartHp,
          hp: rules.teamBStartHp,
          ammoMode: rules.ammoMode,
        })
      );
    }

    this.weapons = new WeaponSystem(this);
    this.ai = new AIController(this, cfgB.aiSkill || 'medium');
    this.airstrikePreview = this.add.graphics().setDepth(47);

    this.turnNumber = 0;
    this.currentTeamId = 'teamB';
    this.teamTurnIndex = { teamA: -1, teamB: -1 };
    this.activeScrap = null;
    this.turnTimer = this.turnDuration;
    this.lastTickSecond = 6;
    this.retreatTimer = 0;
    this.settleTimer = 0;
    this.introTimer = 0;
    this.shotsRemainingThisTurn = 1;
    this.wind = 0;
    this.matchLog = {
      teamA: { damage: 0, totalKills: 0, drownKills: 0, weaponKills: {} },
      teamB: { damage: 0, totalKills: 0, drownKills: 0, weaponKills: {} },
    };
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
      this.matchRunning = true;
      this._beginNextTurn();
    } else {
      this.matchRunning = false;
      this.phase = 'TITLE';
      this.emitHudState();
    }
  }

  _beginNextTurn() {
    const aAlive = this.scraps.filter((s) => s.alive && s.teamId === 'teamA');
    const bAlive = this.scraps.filter((s) => s.alive && s.teamId === 'teamB');

    const startedBothTeams =
      this._initialTeamCounts.teamA > 0 && this._initialTeamCounts.teamB > 0;
    const allDead = aAlive.length === 0 && bAlive.length === 0;
    if (allDead || (startedBothTeams && (aAlive.length === 0 || bAlive.length === 0))) {
      const winnerSlot = aAlive.length > 0 ? 'teamA' : bAlive.length > 0 ? 'teamB' : 'draw';
      this._triggerGameOver(winnerSlot);
      return;
    }

    let nextTeamId = this.currentTeamId === 'teamA' ? 'teamB' : 'teamA';
    if (nextTeamId === 'teamA' && aAlive.length === 0) nextTeamId = 'teamB';
    if (nextTeamId === 'teamB' && bAlive.length === 0) nextTeamId = 'teamA';
    this.currentTeamId = nextTeamId;
    const teamScraps = this.scraps.filter((s) => s.teamId === this.currentTeamId);

    let idx = this.teamTurnIndex[this.currentTeamId];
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

    // Sudden Death rising water!
    if (this.rules?.suddenDeathTurn > 0 && this.turnNumber >= this.rules.suddenDeathTurn) {
      const nextWater = Math.max(Math.round(this.worldH * 0.28), this.targetWaterY - 26);
      if (nextWater < this.targetWaterY) {
        this.targetWaterY = nextWater;
        this.spawnDamageNumber(this.worldW * 0.5, this.targetWaterY - 40, 'SUDDEN DEATH! WATER RISING!', '#2E6F8E');
      }
    }

    // Advance target Day/Night phase smoothly according to configured cycle turns (0 = frozen!)
    const cycleTurns = this.rules?.dayCycleTurns ?? 4;
    this.targetDayPhase =
      cycleTurns > 0
        ? this.dayCycleStartOffset + (this.turnNumber - 1) / cycleTurns
        : this.dayCycleStartOffset;
    this.turnTimer = this.turnDuration;
    this.lastTickSecond = 6;
    this.shotsRemainingThisTurn = 1;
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
    if (!this.activeScrap || !this.activeScrap.alive) return;
    const weapon = this.activeScrap.getSelectedWeapon();
    const result = this.weapons.fireWeapon(this.activeScrap, powerRatio, targetPoint);
    if (!result.fired) return;

    this.manualCamTimer = 0;
    this.airstrikePreview.clear();

    if (result.isMultiShot) {
      if (!this._multiShotActive) {
        this._multiShotActive = true;
        this.shotsRemainingThisTurn = (weapon.shotsPerTurn || 2) - 1;
        this.activeScrap.consumeSelectedAmmo();
        this.phase = 'FIRING';
        this._resumePlayingAfterShot = true;
      } else {
        this._multiShotActive = false;
        this.shotsRemainingThisTurn = 0;
        this._resumePlayingAfterShot = false;
        this.phase = 'FIRING';
        this._allowRetreatAfterShot = true;
      }
    } else {
      this._multiShotActive = false;
      this._resumePlayingAfterShot = false;
      this._allowRetreatAfterShot = !!result.allowRetreat;
      this.phase = 'FIRING';
      this.time.delayedCall(260, () => {
        if (this.phase === 'FIRING' || this.phase === 'RETREAT') {
          this.activeScrap?.setWeaponVisible(false);
        }
      });
    }

    this.emitHudState();
  }

  _handleCanvasClick(pointer) {
    if (this.phase !== 'PLAYING' || !this.activeScrap || this.activeScrap.isAI) return;
    const weapon = this.activeScrap.getSelectedWeapon();
    if (!weapon) return;
    if (weapon.targetMap) {
      const worldPt = this.cameras.main.getWorldPoint(pointer.x, pointer.y);
      this.fireActiveWeapon(1.0, { x: worldPt.x, y: worldPt.y });
    }
  }

  recordTeamDamage(attackerSlot, amount) {
    if (!this.matchLog?.[attackerSlot] || amount <= 0) return;
    this.matchLog[attackerSlot].damage += Math.round(amount);
  }

  recordScrapElimination(victim, fromWater) {
    if (!this.matchRunning || !this.matchLog) return;
    const opposingSlot = victim.teamId === 'teamA' ? 'teamB' : 'teamA';
    const hit = victim.lastHitInfo;
    const wasHitByOpponent = hit && hit.attackerTeamId === opposingSlot;
    const log = this.matchLog[opposingSlot];
    if (!log) return;

    if (fromWater) {
      log.totalKills += 1;
      log.drownKills += 1;
      if (wasHitByOpponent && hit.weaponId) {
        log.weaponKills[hit.weaponId] = (log.weaponKills[hit.weaponId] || 0) + 1;
      }
    } else if (wasHitByOpponent) {
      log.totalKills += 1;
      if (hit.weaponId) {
        log.weaponKills[hit.weaponId] = (log.weaponKills[hit.weaponId] || 0) + 1;
      }
    }
  }

  _triggerGameOver(winnerSlot) {
    this.matchRunning = false;
    this.phase = 'GAME_OVER';
    if (this.activeScrap) this.activeScrap.setActive(false);
    this.ai.cancel();

    if (!this.activeTestCase) {
      teamStore.recordMatchResult({
        teamAId: this.slotConfigs.teamA.id,
        teamBId: this.slotConfigs.teamB.id,
        winnerSlot,
        matchLog: this.matchLog,
      });
    }

    const winnerIsHuman =
      winnerSlot === 'teamA'
        ? !this.slotConfigs.teamA.isAI
        : winnerSlot === 'teamB'
          ? !this.slotConfigs.teamB.isAI
          : true;
    sfx.playVictory(winnerIsHuman);
    if (winnerSlot === 'teamA' || winnerSlot === 'teamB') {
      const winners = this.scraps.filter((s) => s.alive && s.teamId === winnerSlot);
      winners.forEach((s, idx) => {
        scrapVoices.play(s.species, 'victory', {
          entityId: s.id,
          delaySec: 0.32 + idx * 0.22,
          force: true,
        });
      });
    }
    this.emitHudState();
    if (this.hudCallbacks?.onGameOver) {
      this.hudCallbacks.onGameOver({
        winnerSlot,
        slotConfigs: {
          teamA: { ...this.slotConfigs.teamA },
          teamB: { ...this.slotConfigs.teamB },
        },
        matchLog: {
          teamA: { ...this.matchLog.teamA, weaponKills: { ...this.matchLog.teamA.weaponKills } },
          teamB: { ...this.matchLog.teamB, weaponKills: { ...this.matchLog.teamB.weaponKills } },
        },
        stats: { ...this.matchStats },
      });
    }
  }

  createExplosion(x, y, opts) {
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
    const craterPoly = this.terrainPhysics.carveCraterMask(x, y, scaledCraterRadius);
    this.carvedCraters.push({
      cx: Math.round(x),
      cy: Math.round(y),
      r: scaledCraterRadius,
    });
    this.terrainArt.paintCrater(craterPoly);

    // 2. SFX & camera shake
    const scale = Math.max(0.55, blastRadius / 46);
    sfx.playExplosion(scale);
    this.cameras.main.shake(
      Math.min(340, 140 + blastRadius * 2.2),
      Math.min(0.014, 0.003 + blastRadius * 0.00014)
    );

    // 3. Modular multi-frame paper starburst & confetti
    const starFrames = modularAssets.getFrames('mod_fx_starburst');
    const star = this.add
      .image(x, y, starFrames[0] || 'mod_fx_starburst_0')
      .setScale(0.18 / 1.5)
      .setRotation(Math.random() * Math.PI)
      .setDepth(50);
    const starAnim = starFrames.length > 1 ? new ModularFrameAnimator(star, starFrames, 14, true) : null;
    if (starAnim) this.fxAnimators.push(starAnim);
    this.tweens.add({
      targets: star,
      scale: (blastRadius * 2.05) / (116 * 1.5),
      alpha: 0,
      rotation: star.rotation + 0.45,
      duration: 320,
      ease: 'Cubic.easeOut',
      onComplete: () => {
        if (starAnim) {
          const i = this.fxAnimators.indexOf(starAnim);
          if (i !== -1) this.fxAnimators.splice(i, 1);
        }
        star.destroy();
      },
    });

    const mergedConfetti = impactBiome?.confettiColors
      ? [...confettiColors, ...impactBiome.confettiColors]
      : confettiColors;
    this.spawnPaperConfetti(x, y, Math.min(32, Math.round(10 + blastRadius * 0.3)), mergedConfetti);
    for (let i = 0; i < 4; i++) {
      this.spawnSmokePuff(
        x + (Math.random() - 0.5) * blastRadius * 0.8,
        y + (Math.random() - 0.5) * blastRadius * 0.8,
        0.5 + Math.random() * 0.4,
        0xf6efe1
      );
    }

    // 4. Blast damage & airborne knockback launch (with per-team damage scaling & knockback scaling)
    const attackerSlot = hitSource?.attackerTeamId;
    const teamDmgScale =
      attackerSlot === 'teamA'
        ? this.rules?.teamADamageScale ?? 1.0
        : attackerSlot === 'teamB'
          ? this.rules?.teamBDamageScale ?? 1.0
          : 1.0;
    const effectiveRadius = blastRadius + 28;
    for (const s of this.scraps) {
      if (!s.alive) continue;
      const dx = s.centerX - x;
      const dy = s.centerY - y;
      const dist = Math.hypot(dx, dy);
      if (dist < effectiveRadius) {
        const falloff = 1 - Math.pow(dist / effectiveRadius, 1.25);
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
          -(185 + upwardBias * 0.45 * falloff) * totalKb
        );

        if (attackerSlot && attackerSlot !== s.teamId) {
          this.recordTeamDamage(attackerSlot, dmg);
        }

        s.applyDamage(dmg, impX, impY, hitSource);
      }
    }
    this.emitHudState();
  }

  spawnPaperConfetti(x, y, count = 14, hexColors = ['#D65A47', '#F2B44E', '#F7F1E3']) {
    for (let i = 0; i < count; i++) {
      const colStr = hexColors[Math.floor(Math.random() * hexColors.length)];
      const col = Phaser.Display.Color.HexStringToColor(colStr).color;
      const sp = this.add
        .image(x, y, 'mod_fx_confetti_0')
        .setTint(col)
        .setScale((0.6 + Math.random() * 0.6) / 1.5)
        .setDepth(49);
      const ang = Math.random() * Math.PI * 2;
      const spd = 70 + Math.random() * 220;
      this.particles.push({
        sprite: sp,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - 95,
        rotSpeed: (Math.random() - 0.5) * 14,
        life: 0.75 + Math.random() * 0.65,
        gravity: 300,
        drag: 0.96,
      });
    }
  }

  spawnSmokePuff(x, y, scale = 0.45, tint = 0xf5efe2) {
    const sp = this.add
      .image(x, y, 'mod_fx_puff_0')
      .setTint(tint)
      .setScale((scale * 0.65) / 1.5)
      .setAlpha(0.8)
      .setDepth(37);
    this.tweens.add({
      targets: sp,
      y: y - 16 - Math.random() * 14,
      scale: (scale * 1.25) / 1.5,
      alpha: 0,
      duration: 460 + Math.random() * 200,
      ease: 'Quad.easeOut',
      onComplete: () => sp.destroy(),
    });
  }

  spawnWaterSplash(x, y, big = false) {
    const count = big ? 34 : 18;
    this.spawnPaperConfetti(x, y - 6, count, [
      this.theme.waterBack,
      this.theme.waterFront,
      '#FAF6EC',
    ]);
    if (big) {
      for (let i = 0; i < 6; i++) {
        this.spawnSmokePuff(
          x + (Math.random() - 0.5) * 44,
          y - 10 - Math.random() * 28,
          0.65 + Math.random() * 0.35,
          0xdfeff4
        );
      }
    }
  }

  spawnDamageNumber(x, y, text, color) {
    const lbl = this.add
      .text(x, y, text, {
        fontFamily: 'Georgia, serif',
        fontSize: '18px',
        fontStyle: 'bold',
        color,
        backgroundColor: '#FAF4E8',
        padding: { x: 6, y: 2 },
      })
      .setOrigin(0.5)
      .setDepth(60);

    this.tweens.add({
      targets: lbl,
      y: y - 44,
      alpha: 0,
      duration: 1100,
      ease: 'Cubic.easeOut',
      onComplete: () => lbl.destroy(),
    });
  }

  update(time, deltaMs) {
    if (!this.assetsReady || this.isPaused) return;
    const dt = Math.min(0.04, deltaMs / 1000);

    this._updateAtmosphere(time, dt);
    for (const a of this.fieldAnimators) a.update(dt);
    for (const a of this.fxAnimators) a.update(dt);
    if (this.terrainArt) this.terrainArt.update(dt);
    if (this.marineLife) this.marineLife.update(dt, time);
    this._updateParticles(dt);

    if (this.terrainPhysics) {
      for (const s of this.scraps) {
        s.update(dt, time, this.terrainPhysics);
      }
      this._resolveScrapCollisions(this.terrainPhysics);
      if (this.weapons) {
        this.weapons.update(dt, this.terrainPhysics, this.wind);
      }
    }

    if (this.matchRunning) {
      this._updateTurnStateMachine(dt);
    }

    this._updateCamera(dt);
  }

  /**
   * Inter-Scrap collision detection & elastic knockback domino physics.
   * - Scraps NEVER push each other during active-turn walking/jumping (handled by non-pushing blocks in Scrap).
   * - When at least one Scrap is knocked by a weapon (`isKnocked === true`), colliding with another
   *   Scrap transfers realistic 2D elastic momentum, pops the struck Scrap airborne, propagates
   *   attacker credit for domino drownings, and deals high-speed collision bonk damage!
   */
  _resolveScrapCollisions(terrain) {
    const scraps = this.scraps;
    const count = scraps.length;
    for (let i = 0; i < count; i++) {
      const a = scraps[i];
      if (!a.alive) continue;
      for (let j = i + 1; j < count; j++) {
        const b = scraps[j];
        if (!b.alive) continue;

        const minSepX = (a.hull.halfW + b.hull.halfW) * 0.78;
        const dx = b.centerX - a.centerX;
        const absDx = Math.abs(dx);
        if (absDx >= minSepX) continue;

        const minSepY = (a.hull.height + b.hull.height) * 0.44;
        const dy = b.centerY - a.centerY;
        const absDy = Math.abs(dy);
        if (absDy >= minSepY) continue;

        const overlapX = minSepX - absDx;
        const overlapY = minSepY - absDy;
        const dirX = dx >= 0 ? 1 : -1;

        const aKnocked = a.isKnocked;
        const bKnocked = b.isKnocked;

        if (!aKnocked && !bKnocked) {
          // Neither Scrap is weapon-knocked: never push a grounded Scrap!
          // If one is airborne (e.g., jumping), nudge only the airborne one clear.
          if (!a.grounded && b.grounded) {
            const nx = a.x - dirX * (overlapX + 1);
            if (!terrain.isSolid(nx, a.y - 12)) a.x = nx;
          } else if (a.grounded && !b.grounded) {
            const nx = b.x + dirX * (overlapX + 1);
            if (!terrain.isSolid(nx, b.y - 12)) b.x = nx;
          }
          continue;
        }

        // At least one Scrap is affected by a weapon -> full elastic knockback physics!
        const dist = Math.hypot(dx, dy) || 1;
        let nx = dx / dist;
        let ny = dy / dist;
        if (Math.abs(nx) < 0.25) {
          nx = dirX * 0.75;
          ny = ny < 0 ? -0.66 : 0.66;
        }

        // 1. Positional separation (respecting solid terrain)
        const pushX = dirX * (overlapX * 0.52 + 1);
        const W = this.worldW || WORLD_W;
        const aTargetX = Math.max(20, Math.min(W - 20, a.x - pushX));
        const bTargetX = Math.max(20, Math.min(W - 20, b.x + pushX));
        if (!terrain.isSolid(aTargetX, a.y - 14)) a.x = aTargetX;
        if (!terrain.isSolid(bTargetX, b.y - 14)) b.x = bTargetX;
        if (overlapY < overlapX && a.grounded !== b.grounded) {
          if (!a.grounded && a.y > b.y - b.hull.height) a.y -= Math.min(8, overlapY * 0.5);
          if (!b.grounded && b.y > a.y - a.hull.height) b.y -= Math.min(8, overlapY * 0.5);
        }

        // 2. Elastic velocity exchange & domino launch (guarded by short cooldown to prevent double-bonk)
        if (a.scrapCollisionCooldown > 0 && b.scrapCollisionCooldown > 0) continue;

        const rvx = b.vx - a.vx;
        const rvy = b.vy - a.vy;
        const relVn = rvx * nx + rvy * ny;

        if (relVn < -15) {
          const impactSpeed = -relVn;
          const restitution = 0.68;
          const jImp = (1 + restitution) * impactSpeed * 0.55;

          const impX = nx * jImp;
          const impY = ny * jImp;

          const striker = aKnocked && !bKnocked ? a : bKnocked && !aKnocked ? b : null;
          const victim = striker === a ? b : striker === b ? a : null;

          // Apply momentum transfer
          a.vx -= impX;
          a.vy -= impY;
          b.vx += impX;
          b.vy += impY;

          // Launch any newly struck grounded Scrap into an airborne domino knockback!
          const launchUp = Math.min(185, 95 + impactSpeed * 0.28);
          if (victim) {
            if (victim.grounded) victim.y -= 5;
            victim.grounded = false;
            victim.isKnocked = true;
            victim.isBackflipping = false;
            victim.launchGraceTimer = 0.1;
            victim.vy = Math.min(victim.vy, -launchUp);
            victim.vx =
              Math.abs(victim.vx) < 95
                ? (victim === b ? dirX : -dirX) * Math.max(105, Math.abs(impX) + 55)
                : victim.vx;
            victim.fallStartY = victim.y;

            // Propagate attacker credit so domino knock-offs count as weapon/drown kills!
            if (striker?.lastHitInfo) {
              victim.lastHitInfo = { ...striker.lastHitInfo, timestamp: performance.now() };
            }
          } else {
            // Both were airborne & knocked: give both a crisp pop!
            a.vy = Math.min(a.vy, -80);
            b.vy = Math.min(b.vy, -80);
          }

          a.scrapCollisionCooldown = 0.16;
          b.scrapCollisionCooldown = 0.16;

          const midX = (a.centerX + b.centerX) * 0.5;
          const midY = (a.centerY + b.centerY) * 0.5;
          sfx.playBounce(Math.min(1.0, 0.55 + impactSpeed / 450));
          this.spawnSmokePuff(midX, midY, 0.42, 0xfaf3e3);

          // High-speed body-slam bonk deals small collision damage + white hit flash + hurt face!
          if (impactSpeed > 185) {
            const bonkDmg = Math.min(14, Math.max(4, Math.round((impactSpeed - 150) * 0.04)));
            if (victim) {
              victim.applyDamage(bonkDmg, 0, 0, striker?.lastHitInfo || null);
            } else {
              a.applyDamage(Math.ceil(bonkDmg * 0.5), 0, 0, b.lastHitInfo || null);
              b.applyDamage(Math.ceil(bonkDmg * 0.5), 0, 0, a.lastHitInfo || null);
            }
            this.emitHudState();
          }
        }
      }
    }
  }

  _updateAtmosphere(time, dt) {
    const t = time * 0.001;

    // Smooth continuous Day/Night Cycle progression (configurable cycle turns; 0 = frozen time)
    if (this.dayNight) {
      const cycleTurns = this.rules?.dayCycleTurns ?? 4;
      if (this.matchRunning && this.turnNumber > 0) {
        if (cycleTurns > 0) {
          const step = 1 / cycleTurns;
          const turnBase = this.dayCycleStartOffset + (this.turnNumber - 1) * step;
          const dur = Math.max(1, this.turnDuration || TURN_DURATION);
          const turnProgress = Phaser.Math.Clamp((dur - this.turnTimer) / dur, 0, 0.92);
          const desired = turnBase + turnProgress * step;
          if (desired > this.targetDayPhase) {
            this.targetDayPhase = desired;
          }
        }
        const diff = this.targetDayPhase - this.dayPhase;
        this.dayPhase += diff * Math.min(1, dt * 1.6);
      } else {
        // Gentle scenic day/night drift on the Title Screen!
        this.dayPhase += dt * 0.018;
        this.targetDayPhase = this.dayPhase;
      }

      const meta = this.dayNight.applyPhase(this.dayPhase, t, {
        waterLayers: this.waterLayers,
        terrainArt: this.terrainArt,
      });
      if (this.landscapeLighting) {
        this.landscapeLighting.update(dt, meta, this.scraps);
      }
      if (meta && meta.label !== this._lastTodLabel) {
        this._lastTodLabel = meta.label;
        if (this.matchRunning) this.emitHudState();
      }
    }

    // Smooth Sudden Death rising tide!
    if (Math.abs(this.targetWaterY - this.waterY) > 0.25) {
      this.waterY += (this.targetWaterY - this.waterY) * Math.min(1, dt * 2.5);
      if (this.terrainPhysics) this.terrainPhysics.waterY = this.waterY;
    }

    for (const w of this.waterLayers) {
      w.baseY = this.waterY + (w.yOffset ?? 0);
      w.img.x = w.baseX + Math.sin(t * w.speed) * w.amp;
      w.img.y = w.baseY + Math.cos(t * Math.abs(w.speed) * 1.2) * 3;
    }

    for (const cl of this.hangingClouds) {
      const x = cl.baseX + Math.sin(t * 0.7 + cl.phase) * cl.amp;
      const y = cl.baseY + Math.cos(t * 0.9 + cl.phase) * 2.5;
      cl.img.setPosition(x, y);
      cl.stringGfx.clear();
      cl.stringGfx.lineStyle(1.4, 0x8d7b6b, 0.42);
      cl.stringGfx.beginPath();
      cl.stringGfx.moveTo(cl.baseX, 0);
      cl.stringGfx.lineTo(x, y - 22);
      cl.stringGfx.strokePath();
    }

    if (this.windLeaves) {
      const W = this.worldW || WORLD_W;
      for (const leaf of this.windLeaves) {
        leaf.x += (this.wind * 0.55 + 12) * dt;
        leaf.y += Math.sin(t * 2 + leaf.phase) * 14 * dt;
        leaf.rotation += (this.wind * 0.012 + 0.6) * dt;
        if (leaf.x > W + 20) leaf.x = -20;
        if (leaf.x < -20) leaf.x = W + 20;
      }
    }
  }

  _updateParticles(dt) {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        p.sprite.destroy();
        this.particles.splice(i, 1);
        continue;
      }
      p.vy += p.gravity * dt;
      p.vx *= Math.pow(p.drag, dt * 60);
      p.sprite.x += p.vx * dt;
      p.sprite.y += p.vy * dt;
      p.sprite.rotation += p.rotSpeed * dt;
      p.sprite.alpha = Math.min(1, p.life / 0.35);
    }
  }

  _updateTurnStateMachine(dt) {
    if (this.phase === 'TURN_INTRO') {
      this.introTimer -= dt;
      if (this.introTimer <= 0) {
        this.phase = 'PLAYING';
        if (this.activeScrap && this.activeScrap.isAI) {
          this.ai.startTurn(this.activeScrap);
        }
        this.emitHudState();
      }
      return;
    }

    if (this.phase === 'PLAYING') {
      if (!this.activeScrap || !this.activeScrap.alive) {
        this.ai.cancel();
        this.phase = 'SETTLING';
        this.settleTimer = 0.8;
        this.emitHudState();
        return;
      }

      this.turnTimer = Math.max(0, this.turnTimer - dt);
      const secCeil = Math.ceil(this.turnTimer);
      if (secCeil <= 5 && secCeil > 0 && secCeil < this.lastTickSecond) {
        this.lastTickSecond = secCeil;
        sfx.playBeep(secCeil === 1 ? 940 : 660);
      }

      if (this.turnTimer <= 0) {
        this.activeScrap.isCharging = false;
        this.activeScrap.chargeRatio = 0;
        this.ai.cancel();
        this.airstrikePreview.clear();
        this.phase = 'SETTLING';
        this.settleTimer = 0.6;
        this.emitHudState();
        return;
      }

      if (!this.activeScrap.isAI) {
        this._handleHumanControls(dt, true);
      } else {
        this.ai.update(dt);
      }

      this._throttledHudSync(dt);
      return;
    }

    if (this.phase === 'FIRING') {
      if (
        this.activeScrap &&
        !this.activeScrap.isAI &&
        Phaser.Input.Keyboard.JustDown(this.keys.space)
      ) {
        this.weapons.triggerActiveWalker();
      }

      if (!this.weapons.hasActiveProjectiles()) {
        if (this._resumePlayingAfterShot && this.activeScrap?.alive && this.turnTimer > 1) {
          this._resumePlayingAfterShot = false;
          this.phase = 'PLAYING';
          if (this.activeScrap.isAI) this.ai.startTurn(this.activeScrap);
          this.emitHudState();
        } else if (this._allowRetreatAfterShot && this.activeScrap?.alive && this.retreatDuration > 0) {
          this.phase = 'RETREAT';
          this.retreatTimer = this.retreatDuration;
          this.emitHudState();
        } else {
          this.phase = 'SETTLING';
          this.settleTimer = 0.85;
          this.emitHudState();
        }
      }
      return;
    }

    if (this.phase === 'RETREAT') {
      this.retreatTimer -= dt;
      if (this.activeScrap?.alive && !this.activeScrap.isAI) {
        this._handleHumanControls(dt, false);
      }
      if (this.retreatTimer <= 0 || !this.activeScrap?.alive) {
        this.phase = 'SETTLING';
        this.settleTimer = 0.7;
        this.emitHudState();
      }
      this._throttledHudSync(dt);
      return;
    }

    if (this.phase === 'SETTLING') {
      const allSettled =
        !this.weapons.hasActiveProjectiles() && this.scraps.every((s) => s.isSettled());

      if (allSettled) {
        this.settleTimer -= dt;
        if (this.settleTimer <= 0) this._beginNextTurn();
      } else {
        this.settleTimer = Math.max(this.settleTimer, 0.35);
      }
    }
  }

  _handleHumanControls(dt, allowWeapons) {
    const s = this.activeScrap;
    if (!s || !s.alive) return;

    if (allowWeapons && !s.isCharging) {
      if (Phaser.Input.Keyboard.JustDown(this.keys.one)) this.selectActiveWeapon(0);
      if (Phaser.Input.Keyboard.JustDown(this.keys.two)) this.selectActiveWeapon(1);
      if (Phaser.Input.Keyboard.JustDown(this.keys.three)) this.selectActiveWeapon(2);
      if (Phaser.Input.Keyboard.JustDown(this.keys.four)) this.selectActiveWeapon(3);
      if (Phaser.Input.Keyboard.JustDown(this.keys.five)) this.selectActiveWeapon(4);
      if (Phaser.Input.Keyboard.JustDown(this.keys.tab)) {
        this.endTurnEarly();
        return;
      }
    }

    if (!s.isCharging) {
      const moveLeft = this.keys.left.isDown || this.keys.a.isDown;
      const moveRight = this.keys.right.isDown || this.keys.d.isDown;
      if (moveLeft && !moveRight) {
        s.walk(-1, dt, this.terrainPhysics);
        this.manualCamTimer = 0;
      } else if (moveRight && !moveLeft) {
        s.walk(1, dt, this.terrainPhysics);
        this.manualCamTimer = 0;
      }

      if (Phaser.Input.Keyboard.JustDown(this.keys.enter)) {
        s.jump(false);
        this.manualCamTimer = 0;
      } else if (
        Phaser.Input.Keyboard.JustDown(this.keys.backspace) ||
        Phaser.Input.Keyboard.JustDown(this.keys.q)
      ) {
        s.jump(true);
        this.manualCamTimer = 0;
      }
    }

    if (!allowWeapons) {
      this.airstrikePreview.clear();
      return;
    }

    const aimUp = this.keys.up.isDown || this.keys.w.isDown;
    const aimDown = this.keys.down.isDown || this.keys.s.isDown;
    if (aimUp) s.adjustAim(-1.65 * dt);
    if (aimDown) s.adjustAim(1.65 * dt);

    const weapon = s.getSelectedWeapon();
    this.airstrikePreview.clear();
    if (weapon && weapon.targetMap) {
      const ptr = this.input.activePointer;
      const wp = this.cameras.main.getWorldPoint(ptr.x, ptr.y);
      this.airstrikePreview.lineStyle(2.5, 0xd65a47, 0.85);
      this.airstrikePreview.strokeCircle(wp.x, wp.y, 20);
      this.airstrikePreview.beginPath();
      this.airstrikePreview.moveTo(wp.x - 28, wp.y);
      this.airstrikePreview.lineTo(wp.x + 28, wp.y);
      this.airstrikePreview.moveTo(wp.x, 40);
      this.airstrikePreview.lineTo(wp.x, wp.y + 28);
      this.airstrikePreview.strokePath();

      if (Phaser.Input.Keyboard.JustDown(this.keys.space)) {
        this.fireActiveWeapon(1.0, { x: wp.x, y: wp.y });
      }
      return;
    }

    if (weapon.instantFire) {
      if (Phaser.Input.Keyboard.JustDown(this.keys.space)) {
        this.fireActiveWeapon(1.0);
      }
    } else {
      if (this.keys.space.isDown) {
        if (!s.isCharging) {
          s.isCharging = true;
          s.chargeRatio = 0.08;
        } else {
          s.chargeRatio = Math.min(1.0, s.chargeRatio + dt * 0.92);
          if (s.chargeRatio >= 1.0) {
            s.isCharging = false;
            s.chargeRatio = 0;
            this.fireActiveWeapon(1.0);
          }
        }
      } else if (s.isCharging) {
        const power = s.chargeRatio;
        s.isCharging = false;
        s.chargeRatio = 0;
        this.fireActiveWeapon(power);
      }
    }
  }

  _updateCamera(dt) {
    const cam = this.cameras.main;
    cam.zoom += (this.targetZoom - cam.zoom) * Math.min(1, dt * 8);

    if (this.manualCamTimer > 0) {
      this.manualCamTimer -= dt;
      return;
    }

    if (!this.matchRunning) {
      const W = this.worldW || WORLD_W;
      const H = this.worldH || WORLD_H;
      const panX = W / 2 + Math.sin(performance.now() * 0.00018) * Math.min(520, W * 0.18);
      cam.scrollX += (panX - cam.width / 2 - cam.scrollX) * Math.min(1, dt * 2.5);
      cam.scrollY += (H * 0.55 - cam.height / 2 - cam.scrollY) * Math.min(1, dt * 2.5);
      return;
    }

    let focusX = this.camTargetX;
    let focusY = this.camTargetY;
    const proj = this.weapons?.getFocusObject();
    const flyingScrap = !proj
      ? this.scraps.find((s) => s.alive && s.isKnocked && !s.grounded)
      : null;
    if (proj) {
      focusX = proj.x;
      focusY = proj.y;
    } else if (flyingScrap) {
      focusX = flyingScrap.x;
      focusY = flyingScrap.y - 30;
    } else if (this.activeScrap && this.activeScrap.alive) {
      focusX = this.activeScrap.x;
      focusY = this.activeScrap.y - 45;
    }

    this.camTargetX = focusX;
    this.camTargetY = focusY;

    const lerp = Math.min(1, dt * (proj ? 7.5 : 4.2));
    cam.scrollX += (focusX - cam.width / 2 - cam.scrollX) * lerp;
    cam.scrollY += (focusY - cam.height / 2 - cam.scrollY) * lerp;
  }

  _throttledHudSync(dt) {
    this._hudAcc = (this._hudAcc || 0) + dt;
    if (this._hudAcc >= 0.1) {
      this._hudAcc = 0;
      this.emitHudState();
    }
  }

  emitHudState() {
    if (!this.hudCallbacks?.onStateUpdate) return;
    const teamAHp = this.scraps
      .filter((s) => s.teamId === 'teamA')
      .reduce((sum, s) => sum + (s.alive ? s.hp : 0), 0);
    const teamBHp = this.scraps
      .filter((s) => s.teamId === 'teamB')
      .reduce((sum, s) => sum + (s.alive ? s.hp : 0), 0);

    this.hudCallbacks.onStateUpdate({
      phase: this.phase,
      turnNumber: this.turnNumber,
      turnTimer: this.turnTimer,
      retreatTimer: this.retreatTimer,
      wind: this.wind,
      maxWind: Math.max(1, this.maxWind || MAX_WIND),
      teamAHp,
      teamBHp,
      maxTeamHp: 400,
      maxTeamAHp: Math.max(1, this._initialTeamMaxHp?.teamA || 400),
      maxTeamBHp: Math.max(1, this._initialTeamMaxHp?.teamB || 400),
      teamATotal: Math.max(1, this._initialTeamCounts?.teamA || 4),
      teamBTotal: Math.max(1, this._initialTeamCounts?.teamB || 4),
      teamAAlive: this.scraps.filter((s) => s.teamId === 'teamA' && s.alive).length,
      teamBAlive: this.scraps.filter((s) => s.teamId === 'teamB' && s.alive).length,
      activeTestCaseName: this.activeTestCase?.name || null,
      slotConfigs: {
        teamA: { ...this.slotConfigs.teamA },
        teamB: { ...this.slotConfigs.teamB },
      },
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
  }
}
