'use strict';

/**
 * Custom Landscape Level Editor Controller.
 *
 * Manages brush sculpting, biome painting, boulder and landscape-light placement,
 * undo history, live terrain canvas rebuilds, and persistence via `customLevelStore`.
 */

import {
  WORLD_W,
  WORLD_H,
  WATER_Y,
  GRAVITY,
  BATTLE_PHASE,
  CAMERA_CONFIG,
  computeCameraZoomBounds,
} from '../game/constants.js';
import {
  normalizeMatchRules,
  resolveWorldMetrics,
} from '../game/matchConfig.js';
import {
  buildDioramaBackdrop,
  buildPaperOceanWaves,
} from '../art/envArt.js';
import { TerrainArtRenderer } from '../art/terrainArt.js';
import { LandscapeLightingSystem } from '../art/lightingShader.js';
import { BattleEffectsPresenter } from '../art/battleEffects.js';
import { TerrainPhysics } from '../game/terrainPhysics.js';
import { PaperMarineLife } from '../art/ambient/marineLife.js';
import { PhysicsWorld } from '../physics/index.js';
import { achievementStore } from '../game/achievements.js';
import {
  customLevelStore,
  normalizeCustomLevel,
  EDITOR_PROP_KINDS,
} from '../game/customLevelStore.js';
import { sfx } from '../audio/sfx.js';

export class LevelEditorController {
  /**
   * @param {import('../game/BattleScene.js').BattleScene} scene - Parent battle scene.
   */
  constructor(scene) {
    this.scene = scene;
  }

  startLevelEditor(level = null) {
    sfx.unlock();
    this.scene.setPaused(false);
    if (!this.scene.assetsReady) {
      this.scene._pendingEditorLevel = level || false;
      return;
    }

    this.scene.activeTestCase = null;
    this.scene.isTrainingMode = false;
    this.scene.activeTrainingScenario = null;
    this.scene.isCustomMode = false;
    this.scene.matchRunning = false;
    this.scene.isEditorMode = true;
    this.scene.inputController?.resetDragAndPaint();
    this.scene.editorUndoStack = [];
    this.scene.editorLevel = level
      ? normalizeCustomLevel(JSON.parse(JSON.stringify(level)))
      : customLevelStore.createBlank('flat_island', 'meadow');

    this._rebuildEditorScene(false);
    this._notifyEditorState();
  }

  exitLevelEditor() {
    this.scene.isEditorMode = false;
    this.scene.inputController?.resetDragAndPaint();
    this.scene.fx?.clearAirstrikeReticle();
    this.scene.returnToTitle();
  }

  setEditorTool(patch = {}) {
    this.scene.editorTool = { ...this.scene.editorTool, ...patch };
    if (patch.dayPhase !== undefined && this.scene.isEditorMode) {
      this.scene.dayPhase = Number(patch.dayPhase) || 0.18;
      this.scene.targetDayPhase = this.scene.dayPhase;
    }
    this._notifyEditorState();
  }

  setEditorLevelMeta(patch = {}) {
    if (!this.scene.isEditorMode || !this.scene.editorLevel) return;
    const needsRebuild =
      (patch.themeId && patch.themeId !== this.scene.editorLevel.themeId) ||
      (patch.basePreset && patch.basePreset !== this.scene.editorLevel.basePreset);
    if (patch.name !== undefined) this.scene.editorLevel.name = String(patch.name);
    if (patch.themeId) this.scene.editorLevel.themeId = patch.themeId;
    if (patch.basePreset) this.scene.editorLevel.basePreset = patch.basePreset;
    if (needsRebuild) {
      this._rebuildEditorScene(true);
    }
    this._notifyEditorState();
  }

  _pushEditorUndo() {
    if (!this.scene.editorLevel) return;
    this.scene.editorUndoStack.push(
      JSON.stringify({
        strokes: this.scene.editorLevel.strokes,
        boulders: this.scene.editorLevel.boulders,
        lights: this.scene.editorLevel.lights,
        props: this.scene.editorLevel.props,
      })
    );
    if (this.scene.editorUndoStack.length > 40) this.scene.editorUndoStack.shift();
  }

  editorUndo() {
    if (!this.scene.isEditorMode || !this.scene.editorLevel || this.scene.editorUndoStack.length === 0) return false;
    const snap = JSON.parse(this.scene.editorUndoStack.pop());
    this.scene.editorLevel.strokes = snap.strokes || [];
    this.scene.editorLevel.boulders = snap.boulders || [];
    this.scene.editorLevel.lights = snap.lights || [];
    this.scene.editorLevel.props = snap.props || [];
    this._rebuildEditorScene(true);
    this._notifyEditorState();
    return true;
  }

  editorClear() {
    if (!this.scene.isEditorMode || !this.scene.editorLevel) return;
    this._pushEditorUndo();
    this.scene.editorLevel.strokes = [];
    this.scene.editorLevel.boulders = [];
    this.scene.editorLevel.lights = [];
    this.scene.editorLevel.props = [];
    this._rebuildEditorScene(true);
    this._notifyEditorState();
  }

  saveCurrentEditorLevel() {
    if (!this.scene.editorLevel) return null;
    const saved = customLevelStore.save(this.scene.editorLevel);
    this.scene.editorLevel = normalizeCustomLevel(JSON.parse(JSON.stringify(saved)));
    this._notifyEditorState();
    return saved;
  }

  _notifyEditorState() {
    if (this.scene.hudCallbacks?.onEditorUpdate && this.scene.editorLevel) {
      this.scene.hudCallbacks.onEditorUpdate({
        level: this.scene.editorLevel,
        tool: { ...this.scene.editorTool },
        canUndo: this.scene.editorUndoStack.length > 0,
      });
    }
  }

  _rebuildEditorScene(preserveCamera = true) {
    const cam = this.scene.cameras.main;
    const prevScrollX = cam.scrollX;
    const prevScrollY = cam.scrollY;
    const prevZoom = this.scene.targetZoom;

    this.scene._clearMatch();
    achievementStore.endMatchTracking();

    const lvl = this.scene.editorLevel;
    this.scene.worldW = lvl.worldW || WORLD_W;
    this.scene.worldH = lvl.worldH || WORLD_H;
    this.scene.waterY = lvl.waterY || WATER_Y;
    this.scene.targetWaterY = this.scene.waterY;
    this.scene.gravity = GRAVITY;
    this.scene.wind = 0;
    this.scene.cameras.main.setBounds(0, 0, this.scene.worldW, this.scene.worldH);

    this.scene.theme = this.scene._pickTheme(lvl.themeId || 'meadow');
    const backdrop = buildDioramaBackdrop(this.scene, this.scene.theme);
    this.scene.bgObjects = backdrop.bgObjects;
    this.scene.sunObj = backdrop.sunObj;
    this.scene.moonObj = backdrop.moonObj;
    this.scene.hangingClouds = backdrop.hangingClouds;
    this.scene.fieldAnimators = backdrop.fieldAnimators || [];
    this.scene.dayNight = backdrop.dayNight;
    this.scene.dayPhase = this.scene.editorTool.dayPhase ?? 0.18;
    this.scene.targetDayPhase = this.scene.dayPhase;

    this.scene.terrainSeed = 4242;
    this.scene.terrainSpec = {
      layout: 'custom_level',
      customLevel: lvl,
      themeId: this.scene.theme.id,
      biomeMix: 'meadow_classic',
      worldW: this.scene.worldW,
      worldH: this.scene.worldH,
      waterY: this.scene.waterY,
      craters: [],
    };
    this.scene.terrainPhysics = new TerrainPhysics(this.scene.terrainSeed, this.scene.terrainSpec);
    this.scene.physicsWorld = new PhysicsWorld({
      gravity: this.scene.gravity,
      wind: 0,
      terrain: this.scene.terrainPhysics,
    });
    this.scene.terrainArt = new TerrainArtRenderer(this.scene, this.scene.terrainPhysics, this.scene.theme);
    this.scene.landscapeLighting = new LandscapeLightingSystem(this.scene, this.scene.terrainArt);
    this.scene.waterLayers = buildPaperOceanWaves(this.scene, this.scene.theme);
    this.scene.marineLife = new PaperMarineLife(this.scene);
    this.scene.fx = new BattleEffectsPresenter(this.scene);
    this.scene.fx.initWindLeaves(this.scene.worldW, this.scene.waterY);
    this.scene._syncAmbientGraphicsVisibility();
    this.scene.characters = [];

    const zb = computeCameraZoomBounds(cam.width, cam.height, this.scene.worldW, this.scene.worldH);
    cam.setBounds(-zb.boundsPadX, 0, this.scene.worldW + zb.boundsPadX * 2, this.scene.worldH);
    if (preserveCamera) {
      this.scene.targetZoom = Phaser.Math.Clamp(prevZoom, zb.minZoom, zb.maxZoom);
      cam.setZoom(this.scene.targetZoom);
      cam.scrollX = prevScrollX;
      cam.scrollY = prevScrollY;
    } else {
      const fitZoom = zb.isUltrawide
        ? zb.minZoom
        : Math.max(zb.minZoom, Math.min(0.82, cam.width / this.scene.worldW));
      this.scene.targetZoom = fitZoom;
      cam.setZoom(fitZoom);
      cam.centerOn(this.scene.worldW * 0.5, this.scene.worldH * 0.56);
    }
  }

  _snapEditorSurfaceY(x, y) {
    if (!this.scene.terrainPhysics) return Math.round(y);
    const snapped = this.scene.terrainPhysics.findGroundNear(x, y, 28, 36);
    return snapped !== null ? Math.round(snapped) : Math.round(y);
  }

  _applyEditorBrushPoint(wx, wy) {
    if (!this.scene.editorLevel || !this.scene.terrainPhysics || !this.scene.terrainArt) return;
    const t = this.scene.editorTool;
    const stroke = {
      tool: t.tool === 'erase' ? 'erase' : 'add',
      x: Math.round(wx),
      y: Math.round(wy),
      r: Math.round(t.radius || 54),
      biome: t.tool === 'erase' ? undefined : t.biome || 'grass',
    };
    this.scene.editorLevel.strokes.push(stroke);
    if (this.scene.editorLevel.strokes.length > 600) this.scene.editorLevel.strokes.shift();

    // If first time painting Prismatic Glass on a non-glass canvas, rebuild once to enable WebGL glass shader!
    if (stroke.biome === 'glass' && !this.scene.terrainArt.hasGlass) {
      this._rebuildEditorScene(true);
      this._notifyEditorState();
      return;
    }

    this.scene.terrainPhysics.applyCustomStroke(stroke);
    this.scene.terrainPhysics.commitInitialFieldSnapshot();
    this.scene.terrainArt.applyCustomStrokeVisual(stroke);
    this._notifyEditorState();
  }

  /**
   * Executes the active level-editor tool at world coordinates `(wx, wy)`.
   * Returns `true` when the tool begins a continuous brush stroke (add / erase).
   */
  handleEditorToolDown(wx, wy) {
    const t = this.scene.editorTool;

    switch (t.tool) {
      case 'add':
      case 'erase':
        this._pushEditorUndo();
        this._applyEditorBrushPoint(wx, wy);
        sfx.playBounce(0.5);
        return true;

      case 'rect':
        this._pushEditorUndo();
        this.scene.editorLevel.strokes.push({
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
        this.scene.editorLevel.boulders.push({
          x: Math.round(wx),
          y: Math.round(wy),
          rx,
          ry,
          variant: this.scene.editorLevel.boulders.length % 3,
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
        if (this.scene.editorLevel.lights.length >= 16) {
          this.scene.editorLevel.lights.shift();
        }
        this.scene.editorLevel.lights.push({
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
        this.scene.editorLevel.props.push({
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
        scan(this.scene.editorLevel.lights, 'lights');
        scan(this.scene.editorLevel.boulders, 'boulders');
        scan(this.scene.editorLevel.props, 'props');

        if (bestType && bestIdx >= 0) {
          this._pushEditorUndo();
          this.scene.editorLevel[bestType].splice(bestIdx, 1);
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

}
