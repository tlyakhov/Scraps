'use strict';

import { readJsonStorage, writeJsonStorage } from '../storage/storageAdapter.js';

/**
 * Persistent Graphics & Performance Settings for Scraps.
 * Controls WebGL backbuffer resolution scaling, FBO shaders, and ambient scene elements
 * (marine life, sky birds, floating wind confetti) so players can tune visuals vs. FPS live.
 */

const STORAGE_KEY_V2 = 'scraps_graphics_settings_v2';
const LEGACY_STORAGE_KEY_V1 = 'scraps_graphics_quality_v1';

export const GRAPHICS_OPTION_KEYS = Object.freeze([
  'showMarineLife',
  'showSkyBirds',
  'showFloatingConfetti',
  'useLightingShaders',
  'useGlassShader',
]);

export const GRAPHICS_PRESETS = Object.freeze({
  high: Object.freeze({
    id: 'high',
    label: 'High',
    desc: 'Native resolution (up to 5120x1440 ultrawide), full shaders, wildlife & confetti',
    scaleFactor: 1.0,
    maxBufferDim: 5120,
    minBufferW: 480,
    minBufferH: 300,
    useLightingShaders: true,
    useGlassShader: true,
    showMarineLife: true,
    showSkyBirds: true,
    showFloatingConfetti: true,
  }),
  balanced: Object.freeze({
    id: 'balanced',
    label: 'Balanced',
    desc: 'Smart ~1180px GPU cap with full shaders, wildlife & confetti',
    scaleFactor: 0.82,
    maxBufferDim: 1180,
    minBufferW: 480,
    minBufferH: 300,
    useLightingShaders: true,
    useGlassShader: true,
    showMarineLife: true,
    showSkyBirds: true,
    showFloatingConfetti: true,
  }),
  fast: Object.freeze({
    id: 'fast',
    label: 'Fast',
    desc: 'Compact ~920px GPU cap, lightweight shading & ambient wildlife off',
    scaleFactor: 0.65,
    maxBufferDim: 920,
    minBufferW: 480,
    minBufferH: 300,
    useLightingShaders: false,
    useGlassShader: false,
    showMarineLife: false,
    showSkyBirds: false,
    showFloatingConfetti: false,
  }),
});

export const GRAPHICS_PRESET_ORDER = Object.freeze(['high', 'balanced', 'fast']);

/**
 * Pure helper computing the exact internal WebGL backbuffer size for a window & preset,
 * preserving exact window aspect ratio (zero letterboxing under Phaser.Scale.FIT).
 */
export function computeRenderBufferSize(winW, winH, presetId = 'balanced') {
  const preset = GRAPHICS_PRESETS[presetId] || GRAPHICS_PRESETS.balanced;
  const safeW = Math.max(320, Math.round(winW || 1280));
  const safeH = Math.max(240, Math.round(winH || 720));

  let scale = preset.scaleFactor;
  const longEdge = Math.max(safeW, safeH);
  if (longEdge * scale > preset.maxBufferDim) {
    scale = preset.maxBufferDim / longEdge;
  }
  // Preserve exact aspect ratio (including 32:9 ultrawide!) by lifting scale uniformly
  // if either dimension would otherwise fall below the minimum floor.
  const minScaleW = preset.minBufferW / safeW;
  const minScaleH = preset.minBufferH / safeH;
  scale = Math.max(0.35, minScaleW, minScaleH, scale);
  scale = Math.min(1.0, scale);

  const w = Math.min(safeW, Math.round(safeW * scale));
  const h = Math.min(safeH, Math.round(safeH * scale));
  return {
    width: w,
    height: h,
    scale: w / safeW,
  };
}

class GraphicsSettingsStore {
  constructor() {
    this._state = this._load();
    this._listeners = new Set();
  }

  _buildStateForPreset(presetId) {
    const preset = GRAPHICS_PRESETS[presetId] || GRAPHICS_PRESETS.balanced;
    return {
      presetId: preset.id,
      showMarineLife: preset.showMarineLife,
      showSkyBirds: preset.showSkyBirds,
      showFloatingConfetti: preset.showFloatingConfetti,
      useLightingShaders: preset.useLightingShaders,
      useGlassShader: preset.useGlassShader,
    };
  }

  _load() {
    const parsed = readJsonStorage(STORAGE_KEY_V2, null);
    if (parsed && typeof parsed === 'object') {
      const base = this._buildStateForPreset(parsed.presetId);
      for (const key of GRAPHICS_OPTION_KEYS) {
        if (typeof parsed[key] === 'boolean') {
          base[key] = parsed[key];
        }
      }
      return base;
    }
    // Migrate legacy v1 plain string preset ID if present
    try {
      const legacy = typeof localStorage !== 'undefined' ? localStorage.getItem(LEGACY_STORAGE_KEY_V1) : null;
      if (legacy && GRAPHICS_PRESETS[legacy]) {
        return this._buildStateForPreset(legacy);
      }
    } catch {
      // ignore restricted storage errors
    }
    return this._buildStateForPreset('balanced');
  }

  _save() {
    writeJsonStorage(STORAGE_KEY_V2, this._state);
  }

  _emit() {
    const snap = this.getSettings();
    for (const fn of this._listeners) {
      try {
        fn(snap);
      } catch {
        // ignore listener errors
      }
    }
    return snap;
  }

  getPresetId() {
    return this._state.presetId;
  }

  getPreset() {
    return GRAPHICS_PRESETS[this._state.presetId] || GRAPHICS_PRESETS.balanced;
  }

  getSettings() {
    const preset = this.getPreset();
    return Object.freeze({
      id: preset.id,
      presetId: preset.id,
      label: preset.label,
      desc: preset.desc,
      scaleFactor: preset.scaleFactor,
      maxBufferDim: preset.maxBufferDim,
      minBufferW: preset.minBufferW,
      minBufferH: preset.minBufferH,
      showMarineLife: !!this._state.showMarineLife,
      showSkyBirds: !!this._state.showSkyBirds,
      showFloatingConfetti: !!this._state.showFloatingConfetti,
      useLightingShaders: !!this._state.useLightingShaders,
      useGlassShader: !!this._state.useGlassShader,
    });
  }

  setPreset(presetId) {
    if (!GRAPHICS_PRESETS[presetId]) {
      return this.getSettings();
    }
    this._state = this._buildStateForPreset(presetId);
    this._save();
    return this._emit();
  }

  setOption(key, value) {
    if (!GRAPHICS_OPTION_KEYS.includes(key)) {
      return this.getSettings();
    }
    const nextVal = !!value;
    if (this._state[key] === nextVal) {
      return this.getSettings();
    }
    this._state = { ...this._state, [key]: nextVal };
    this._save();
    return this._emit();
  }

  resetDefaults() {
    return this.setPreset('balanced');
  }

  cyclePreset() {
    const idx = GRAPHICS_PRESET_ORDER.indexOf(this._state.presetId);
    const next = GRAPHICS_PRESET_ORDER[(idx + 1) % GRAPHICS_PRESET_ORDER.length];
    return this.setPreset(next);
  }

  subscribe(fn) {
    if (typeof fn !== 'function') return () => {};
    this._listeners.add(fn);
    return () => this._listeners.delete(fn);
  }
}

export const graphicsSettings = new GraphicsSettingsStore();
