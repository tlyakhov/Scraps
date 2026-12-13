'use strict';

import { WORLD_W, WORLD_H, WATER_Y, MAP_THEMES } from './constants.js';
import { BIOME_DEFINITIONS } from './biomes.js';
import { readJsonStorage, writeJsonStorage } from '../storage/storageAdapter.js';

const STORAGE_KEY = 'scraps_custom_levels_v1';

export const EDITOR_LIGHT_KINDS = Object.freeze([
  { id: 'streetlamp', label: 'Streetlamp' },
  { id: 'tiki', label: 'Tiki Torch' },
  { id: 'lantern', label: 'Lantern Post' },
  { id: 'crystal', label: 'Crystal Beacon' },
]);

export const EDITOR_PROP_KINDS = Object.freeze([
  { id: 'tree_pine', label: 'Pine Tree', bank: 'mod_terrain_tree_pine', scale: 0.92 },
  { id: 'tree_round', label: 'Round Tree', bank: 'mod_terrain_tree_round', scale: 0.92 },
  { id: 'tree_snow_pine', label: 'Snow Pine', bank: 'mod_terrain_tree_snow_pine', scale: 0.92 },
  { id: 'bush', label: 'Paper Bush', bank: 'mod_terrain_bush', scale: 0.85 },
  { id: 'fence', label: 'Wooden Fence', bank: 'mod_terrain_fence', scale: 0.88 },
  { id: 'signpost', label: 'Signpost', bank: 'mod_terrain_signpost', scale: 0.86 },
  { id: 'flower_daisy', label: 'Daisy Flower', bank: 'mod_terrain_flower_daisy', scale: 0.9 },
  { id: 'mushroom', label: 'Mushroom', bank: 'mod_terrain_mushroom', scale: 0.82 },
  { id: 'glass_prism', label: 'Crystal Prism', bank: 'mod_terrain_glass_prism', scale: 0.85 },
]);

export const EDITOR_BASE_PRESETS = Object.freeze([
  { id: 'flat_island', label: 'Flat Starter Island' },
  { id: 'twin_peaks', label: 'Twin Peaks Base' },
  { id: 'swiss_cheese', label: 'Swiss-Cheese Base' },
  { id: 'blank', label: 'Blank Ocean Canvas' },
]);

export const EDITOR_BIOME_CHOICES = Object.freeze([
  'grass',
  'dirt',
  'snow_ice',
  'concrete',
  'brick',
  'high_grass',
  'shallow_water',
  'glass',
]);

export const SAMPLE_CUSTOM_LEVEL = Object.freeze({
  id: 'sample_origami_fortress',
  builtin: true,
  name: 'Origami Fortress (Sample)',
  themeId: 'meadow',
  basePreset: 'flat_island',
  worldW: WORLD_W,
  worldH: WORLD_H,
  waterY: WATER_Y,
  strokes: [
    // Left & right sculpted citadel towers + sky bridge + central cave tunnel
    { tool: 'rect', x: 920, y: 740, w: 220, h: 170, angle: 0, biome: 'brick' },
    { tool: 'rect', x: 1960, y: 740, w: 220, h: 170, angle: 0, biome: 'brick' },
    { tool: 'rect', x: 1440, y: 650, w: 420, h: 42, angle: 0, biome: 'glass' },
    { tool: 'erase', x: 1440, y: 895, r: 92 },
    { tool: 'erase', x: 1210, y: 925, r: 64 },
    { tool: 'erase', x: 1670, y: 925, r: 64 },
    { tool: 'add', x: 1440, y: 805, r: 78, biome: 'grass' },
  ],
  boulders: [
    { x: 1120, y: 830, rx: 32, ry: 24, variant: 0, seed: 101 },
    { x: 1760, y: 830, rx: 30, ry: 22, variant: 1, seed: 202 },
    { x: 1440, y: 735, rx: 28, ry: 20, variant: 2, seed: 303 },
  ],
  lights: [
    { kind: 'streetlamp', x: 850, y: 656, flipX: false },
    { kind: 'streetlamp', x: 2030, y: 656, flipX: true },
    { kind: 'crystal', x: 1440, y: 628, flipX: false },
    { kind: 'lantern', x: 1120, y: 840, flipX: false },
    { kind: 'lantern', x: 1760, y: 840, flipX: true },
    { kind: 'tiki', x: 1440, y: 985, flipX: false },
  ],
  props: [
    { propId: 'tree_pine', x: 740, y: 845, scale: 0.95, flipX: false },
    { propId: 'tree_round', x: 2140, y: 845, scale: 0.95, flipX: true },
    { propId: 'signpost', x: 1320, y: 745, scale: 0.85, flipX: false },
    { propId: 'flower_daisy', x: 1520, y: 750, scale: 0.9, flipX: false },
  ],
});

function validTheme(themeId) {
  return themeId && MAP_THEMES[themeId] ? themeId : 'meadow';
}

function validBiome(biome) {
  return biome && BIOME_DEFINITIONS[biome] ? biome : 'grass';
}

function validBasePreset(preset) {
  return EDITOR_BASE_PRESETS.some((p) => p.id === preset) ? preset : 'flat_island';
}

export function normalizeCustomLevel(raw = {}, forceNewId = false) {
  const worldW = Math.max(1920, Math.min(4320, Math.round(Number(raw.worldW) || WORLD_W)));
  const worldH = Math.max(1080, Math.min(1760, Math.round(Number(raw.worldH) || WORLD_H)));
  const waterY = Math.max(
    Math.round(worldH * 0.55),
    Math.min(worldH - 40, Math.round(Number(raw.waterY) || WATER_Y))
  );

  const strokes = Array.isArray(raw.strokes)
    ? raw.strokes.slice(0, 600).map((st) => {
        const tool = st?.tool === 'erase' || st?.tool === 'rect' ? st.tool : 'add';
        if (tool === 'rect') {
          return {
            tool: 'rect',
            x: Math.round(Number(st.x) || worldW * 0.5),
            y: Math.round(Number(st.y) || worldH * 0.6),
            w: Math.max(30, Math.min(640, Math.round(Number(st.w) || 160))),
            h: Math.max(16, Math.min(320, Math.round(Number(st.h) || 36))),
            angle: Number.isFinite(Number(st.angle)) ? Number(st.angle) : 0,
            biome: validBiome(st.biome),
          };
        }
        return {
          tool,
          x: Math.round(Number(st.x) || worldW * 0.5),
          y: Math.round(Number(st.y) || worldH * 0.6),
          r: Math.max(16, Math.min(160, Math.round(Number(st.r) || 52))),
          biome: tool === 'add' ? validBiome(st.biome) : undefined,
        };
      })
    : [];

  const boulders = Array.isArray(raw.boulders)
    ? raw.boulders.slice(0, 60).map((b, i) => ({
        x: Math.round(Number(b?.x) || worldW * 0.5),
        y: Math.round(Number(b?.y) || worldH * 0.6),
        rx: Math.max(14, Math.min(64, Math.round(Number(b?.rx) || 28))),
        ry: Math.max(12, Math.min(54, Math.round(Number(b?.ry) || 22))),
        variant: Math.abs(Math.round(Number(b?.variant) || 0)) % 3,
        seed: Math.round(Number(b?.seed) || 100 + i * 37),
      }))
    : [];

  const validLightSet = new Set(EDITOR_LIGHT_KINDS.map((k) => k.id));
  const lights = Array.isArray(raw.lights)
    ? raw.lights.slice(0, 16).map((lt) => ({
        kind: validLightSet.has(lt?.kind) ? lt.kind : 'streetlamp',
        x: Math.round(Number(lt?.x) || worldW * 0.5),
        y: Math.round(Number(lt?.y) || worldH * 0.6),
        flipX: !!lt?.flipX,
      }))
    : [];

  const validPropSet = new Set(EDITOR_PROP_KINDS.map((p) => p.id));
  const props = Array.isArray(raw.props)
    ? raw.props.slice(0, 80).map((pr) => ({
        propId: validPropSet.has(pr?.propId) ? pr.propId : 'tree_pine',
        x: Math.round(Number(pr?.x) || worldW * 0.5),
        y: Math.round(Number(pr?.y) || worldH * 0.6),
        scale: Math.max(0.5, Math.min(1.5, Number(pr?.scale) || 0.9)),
        flipX: !!pr?.flipX,
      }))
    : [];

  return {
    id:
      forceNewId || !raw.id
        ? `lvl_${Date.now().toString(36)}_${Math.floor(Math.random() * 9999)}`
        : String(raw.id),
    builtin: forceNewId ? false : !!raw.builtin,
    name: String(raw.name || 'Custom Diorama').trim().slice(0, 38) || 'Custom Diorama',
    themeId: validTheme(raw.themeId),
    basePreset: validBasePreset(raw.basePreset),
    worldW,
    worldH,
    waterY,
    strokes,
    boulders,
    lights,
    props,
    updatedAt: raw.updatedAt || new Date().toISOString(),
  };
}

export class CustomLevelStore {
  constructor(storage = null) {
    this._storage = storage;
    this.levels = this._load();
  }

  _load() {
    let parsed = null;
    if (this._storage) {
      try {
        const raw = this._storage.getItem(STORAGE_KEY);
        parsed = raw ? JSON.parse(raw) : null;
      } catch {
        parsed = null;
      }
    } else {
      parsed = readJsonStorage(STORAGE_KEY, null);
    }
    if (!Array.isArray(parsed)) return [];
    return parsed.map((lvl) => normalizeCustomLevel({ ...lvl, builtin: false }));
  }

  _persist() {
    if (this._storage) {
      try {
        this._storage.setItem(STORAGE_KEY, JSON.stringify(this.levels));
      } catch {
        // ignore storage quota errors
      }
      return;
    }
    writeJsonStorage(STORAGE_KEY, this.levels);
  }

  getAll() {
    return [
      normalizeCustomLevel(SAMPLE_CUSTOM_LEVEL),
      ...this.levels.map((l) => normalizeCustomLevel(l)),
    ];
  }

  getById(id) {
    if (!id) return null;
    return this.getAll().find((l) => l.id === id) || null;
  }

  createBlank(basePreset = 'flat_island', themeId = 'meadow') {
    return normalizeCustomLevel(
      {
        name: 'Untitled Landscape',
        themeId,
        basePreset,
        strokes: [],
        boulders: [],
        lights: [],
        props: [],
      },
      true
    );
  }

  save(level) {
    const isBuiltin = level?.builtin || level?.id === SAMPLE_CUSTOM_LEVEL.id;
    const normalized = normalizeCustomLevel(
      { ...level, updatedAt: new Date().toISOString() },
      isBuiltin || !level?.id
    );
    normalized.builtin = false;
    const idx = this.levels.findIndex((l) => l.id === normalized.id);
    if (idx >= 0) {
      this.levels[idx] = normalized;
    } else {
      this.levels.unshift(normalized);
    }
    this._persist();
    return normalized;
  }

  delete(id) {
    if (!id || id === SAMPLE_CUSTOM_LEVEL.id) return false;
    const idx = this.levels.findIndex((l) => l.id === id);
    if (idx === -1) return false;
    this.levels.splice(idx, 1);
    this._persist();
    return true;
  }
}

export const customLevelStore = new CustomLevelStore();
