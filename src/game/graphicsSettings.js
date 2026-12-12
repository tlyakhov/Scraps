'use strict';

/**
 * Persistent GPU Graphics Quality presets for Scraps.
 * Controls WebGL internal backbuffer resolution scaling and fragment-shader passes
 * so laptop & integrated GPUs sustain smooth 60 FPS even in large windows.
 */

const STORAGE_KEY = 'scraps_graphics_quality_v1';

export const GRAPHICS_PRESETS = Object.freeze({
  high: Object.freeze({
    id: 'high',
    label: 'High',
    desc: 'Native window resolution + full lighting & glass shaders',
    scaleFactor: 1.0,
    maxBufferDim: 4096,
    minBufferW: 480,
    minBufferH: 300,
    useLightingShaders: true,
    useGlassShader: true,
  }),
  balanced: Object.freeze({
    id: 'balanced',
    label: 'Balanced',
    desc: 'Smart GPU buffer cap (~1180px) + full lighting & glass shaders',
    scaleFactor: 0.82,
    maxBufferDim: 1180,
    minBufferW: 480,
    minBufferH: 300,
    useLightingShaders: true,
    useGlassShader: true,
  }),
  fast: Object.freeze({
    id: 'fast',
    label: 'Fast',
    desc: 'Compact GPU buffer (~920px) + lightweight shading (no FBO shaders)',
    scaleFactor: 0.65,
    maxBufferDim: 920,
    minBufferW: 480,
    minBufferH: 300,
    useLightingShaders: false,
    useGlassShader: false,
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
  scale = Math.max(0.35, Math.min(1.0, scale));

  const w = Math.max(preset.minBufferW, Math.round(safeW * scale));
  const h = Math.max(preset.minBufferH, Math.round(safeH * scale));
  return {
    width: Math.min(safeW, w),
    height: Math.min(safeH, h),
    scale: Math.min(safeW, w) / safeW,
  };
}

class GraphicsSettingsStore {
  constructor() {
    this._presetId = this._load();
    this._listeners = new Set();
  }

  _load() {
    try {
      if (typeof localStorage !== 'undefined') {
        const saved = localStorage.getItem(STORAGE_KEY);
        if (saved && GRAPHICS_PRESETS[saved]) return saved;
      }
    } catch {
      // ignore storage errors
    }
    return 'balanced';
  }

  getPresetId() {
    return this._presetId;
  }

  getPreset() {
    return GRAPHICS_PRESETS[this._presetId] || GRAPHICS_PRESETS.balanced;
  }

  setPreset(presetId) {
    if (!GRAPHICS_PRESETS[presetId] || presetId === this._presetId) {
      return this.getPreset();
    }
    this._presetId = presetId;
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(STORAGE_KEY, presetId);
      }
    } catch {
      // ignore storage errors
    }
    const preset = this.getPreset();
    for (const fn of this._listeners) {
      try {
        fn(preset);
      } catch {
        // ignore listener errors
      }
    }
    return preset;
  }

  cyclePreset() {
    const idx = GRAPHICS_PRESET_ORDER.indexOf(this._presetId);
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
