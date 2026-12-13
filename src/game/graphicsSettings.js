'use strict';

import { readJsonStorage, writeJsonStorage } from '../storage/storageAdapter.js';
import { createFlagBits, defineBitmaskAccessors } from '../core/bitmask.js';

/**
 * Persistent Graphics & Performance Settings for Scraps.
 * Controls WebGL backbuffer resolution scaling, FBO shaders, and ambient scene elements
 * (marine life, sky birds, floating wind confetti) so players can tune visuals vs. FPS live.
 */

const STORAGE_KEY_V2 = 'scraps_graphics_settings_v2';
const LEGACY_STORAGE_KEY_V1 = 'scraps_graphics_quality_v1';

/**
 * 5-bit visual feature bitmask for graphics presets and runtime settings.
 * Packs all 5 visual feature toggles into one 32-bit integer (`flags`).
 */
const GRAPHICS_FLAG_BITS = createFlagBits([
  'SHOW_MARINE_LIFE',
  'SHOW_SKY_BIRDS',
  'SHOW_FLOATING_CONFETTI',
  'USE_LIGHTING_SHADERS',
  'USE_GLASS_SHADER',
]);

export const GRAPHICS_FLAGS = Object.freeze({
  ...GRAPHICS_FLAG_BITS,
  NONE: 0,
  ALL:
    GRAPHICS_FLAG_BITS.SHOW_MARINE_LIFE |
    GRAPHICS_FLAG_BITS.SHOW_SKY_BIRDS |
    GRAPHICS_FLAG_BITS.SHOW_FLOATING_CONFETTI |
    GRAPHICS_FLAG_BITS.USE_LIGHTING_SHADERS |
    GRAPHICS_FLAG_BITS.USE_GLASS_SHADER,
});

export const GRAPHICS_OPTION_BITS = Object.freeze({
  showMarineLife: GRAPHICS_FLAGS.SHOW_MARINE_LIFE,
  showSkyBirds: GRAPHICS_FLAGS.SHOW_SKY_BIRDS,
  showFloatingConfetti: GRAPHICS_FLAGS.SHOW_FLOATING_CONFETTI,
  useLightingShaders: GRAPHICS_FLAGS.USE_LIGHTING_SHADERS,
  useGlassShader: GRAPHICS_FLAGS.USE_GLASS_SHADER,
});

export const GRAPHICS_OPTION_KEYS = Object.freeze(Object.keys(GRAPHICS_OPTION_BITS));

/**
 * Compact frozen preset/settings view backed by a single `flags` bitmask integer
 * with prototype getters for all 5 boolean visual toggles.
 */
class GraphicsFlagView {
  constructor(props, flags) {
    Object.assign(this, props);
    this.flags = flags;
    Object.freeze(this);
  }
}

defineBitmaskAccessors(GraphicsFlagView.prototype, 'flags', GRAPHICS_OPTION_BITS, {
  readOnly: true,
});

export const GRAPHICS_PRESETS = Object.freeze({
  high: new GraphicsFlagView(
    {
      id: 'high',
      label: 'High',
      desc: 'Native resolution (up to 5120x1440 ultrawide), full shaders, wildlife & confetti',
      scaleFactor: 1.0,
      maxBufferDim: 5120,
      minBufferW: 480,
      minBufferH: 300,
    },
    GRAPHICS_FLAGS.ALL
  ),
  balanced: new GraphicsFlagView(
    {
      id: 'balanced',
      label: 'Balanced',
      desc: 'Smart ~1180px GPU cap with full shaders, wildlife & confetti',
      scaleFactor: 0.82,
      maxBufferDim: 1180,
      minBufferW: 480,
      minBufferH: 300,
    },
    GRAPHICS_FLAGS.ALL
  ),
  fast: new GraphicsFlagView(
    {
      id: 'fast',
      label: 'Fast',
      desc: 'Compact ~920px GPU cap, lightweight shading & ambient wildlife off',
      scaleFactor: 0.65,
      maxBufferDim: 920,
      minBufferW: 480,
      minBufferH: 300,
    },
    GRAPHICS_FLAGS.NONE
  ),
});

export const GRAPHICS_PRESET_ORDER = Object.freeze(['high', 'balanced', 'fast']);
export const DEFAULT_GRAPHICS_PRESET = 'high';

/**
 * Pure helper computing the exact internal WebGL backbuffer size for a window & preset,
 * preserving exact window aspect ratio (zero letterboxing under Phaser.Scale.FIT).
 */
export function computeRenderBufferSize(winW, winH, presetId = DEFAULT_GRAPHICS_PRESET) {
  const preset = GRAPHICS_PRESETS[presetId] || GRAPHICS_PRESETS[DEFAULT_GRAPHICS_PRESET];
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
    const initial = this._load();
    this._presetId = initial.presetId;
    this._flags = initial.flags;
    this._listeners = new Set();
  }

  _buildStateForPreset(presetId) {
    const preset = GRAPHICS_PRESETS[presetId] || GRAPHICS_PRESETS[DEFAULT_GRAPHICS_PRESET];
    return {
      presetId: preset.id,
      flags: preset.flags,
    };
  }

  _load() {
    const parsed = readJsonStorage(STORAGE_KEY_V2, null);
    if (parsed && typeof parsed === 'object') {
      const base = this._buildStateForPreset(parsed.presetId);
      let flags =
        typeof parsed.flags === 'number' && Number.isInteger(parsed.flags)
          ? parsed.flags & GRAPHICS_FLAGS.ALL
          : base.flags;
      // Backward-compatible migration for legacy v2 JSON that stored individual booleans
      for (const key of GRAPHICS_OPTION_KEYS) {
        if (typeof parsed[key] === 'boolean') {
          const bit = GRAPHICS_OPTION_BITS[key];
          flags = parsed[key] ? flags | bit : flags & ~bit;
        }
      }
      return { presetId: base.presetId, flags };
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
    return this._buildStateForPreset(DEFAULT_GRAPHICS_PRESET);
  }

  _save() {
    writeJsonStorage(STORAGE_KEY_V2, {
      presetId: this._presetId,
      flags: this._flags,
    });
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
    return this._presetId;
  }

  getPreset() {
    return GRAPHICS_PRESETS[this._presetId] || GRAPHICS_PRESETS[DEFAULT_GRAPHICS_PRESET];
  }

  getFlags() {
    return this._flags;
  }

  hasFlag(bit) {
    return (this._flags & bit) !== 0;
  }

  getSettings() {
    const preset = this.getPreset();
    return new GraphicsFlagView(
      {
        id: preset.id,
        presetId: preset.id,
        label: preset.label,
        desc: preset.desc,
        scaleFactor: preset.scaleFactor,
        maxBufferDim: preset.maxBufferDim,
        minBufferW: preset.minBufferW,
        minBufferH: preset.minBufferH,
      },
      this._flags
    );
  }

  setPreset(presetId) {
    if (!GRAPHICS_PRESETS[presetId]) {
      return this.getSettings();
    }
    const next = this._buildStateForPreset(presetId);
    this._presetId = next.presetId;
    this._flags = next.flags;
    this._save();
    return this._emit();
  }

  setOption(key, value) {
    const bit = GRAPHICS_OPTION_BITS[key];
    if (!bit) {
      return this.getSettings();
    }
    const nextFlags = value ? this._flags | bit : this._flags & ~bit;
    if (nextFlags === this._flags) {
      return this.getSettings();
    }
    this._flags = nextFlags;
    this._save();
    return this._emit();
  }

  resetDefaults() {
    return this.setPreset(DEFAULT_GRAPHICS_PRESET);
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
