'use strict';

import {
  EDITOR_LIGHT_KINDS,
  EDITOR_PROP_KINDS,
  EDITOR_BASE_PRESETS,
  EDITOR_BIOME_CHOICES,
  customLevelStore,
} from '../game/customLevelStore.js';
import { matchConfigStore } from '../game/matchConfig.js';
import { BIOME_DEFINITIONS } from '../game/biomes.js';
import { escapeHtml } from './uiUtils.js';

/**
 * Custom Level Editor Overlay Toolbar & Save/Load Level Controls UI.
 */
export class LevelEditorUI {
  constructor(scene, nav) {
    this.scene = scene;
    this.nav = nav;
    this._statusTimer = null;

    this.els = {
      btnOpen: document.getElementById('btn-open-editor'),
      layer: document.getElementById('editor-layer'),
      levelName: document.getElementById('ed-level-name'),
      loadSelect: document.getElementById('ed-load-select'),
      btnLoad: document.getElementById('btn-ed-load'),
      btnNew: document.getElementById('btn-ed-new'),
      btnSave: document.getElementById('btn-ed-save'),
      btnDelete: document.getElementById('btn-ed-delete'),
      status: document.getElementById('ed-status'),
      btnPlay: document.getElementById('btn-ed-play'),
      btnExit: document.getElementById('btn-ed-exit'),
      toolGrid: document.getElementById('ed-tool-grid'),
      optBrush: document.getElementById('ed-opt-brush'),
      optBiome: document.getElementById('ed-opt-biome'),
      optRect: document.getElementById('ed-opt-rect'),
      optBoulder: document.getElementById('ed-opt-boulder'),
      optLight: document.getElementById('ed-opt-light'),
      optProp: document.getElementById('ed-opt-prop'),
      radius: document.getElementById('ed-radius'),
      radiusVal: document.getElementById('ed-radius-val'),
      biome: document.getElementById('ed-biome'),
      rectW: document.getElementById('ed-rect-w'),
      rectWVal: document.getElementById('ed-rect-w-val'),
      rectAng: document.getElementById('ed-rect-ang'),
      rectAngVal: document.getElementById('ed-rect-ang-val'),
      boulderSize: document.getElementById('ed-boulder-size'),
      boulderVal: document.getElementById('ed-boulder-val'),
      lightKind: document.getElementById('ed-light-kind'),
      propKind: document.getElementById('ed-prop-kind'),
      theme: document.getElementById('ed-theme'),
      basePreset: document.getElementById('ed-base-preset'),
      todBar: document.getElementById('ed-tod-bar'),
      counts: document.getElementById('ed-counts'),
      btnUndo: document.getElementById('btn-ed-undo'),
      btnClear: document.getElementById('btn-ed-clear'),
    };

    this._populateDropdowns();
    this._bindEvents();
  }

  _populateDropdowns() {
    if (this.els.biome) {
      this.els.biome.innerHTML = EDITOR_BIOME_CHOICES.map((id) => {
        const b = BIOME_DEFINITIONS[id];
        return `<option value="${id}">${b?.icon || ''} ${b?.label || id}</option>`;
      }).join('');
    }
    if (this.els.lightKind) {
      this.els.lightKind.innerHTML = EDITOR_LIGHT_KINDS.map(
        (k) => `<option value="${k.id}">${k.label}</option>`
      ).join('');
    }
    if (this.els.propKind) {
      this.els.propKind.innerHTML = EDITOR_PROP_KINDS.map(
        (p) => `<option value="${p.id}">${p.label}</option>`
      ).join('');
    }
    if (this.els.basePreset) {
      this.els.basePreset.innerHTML = EDITOR_BASE_PRESETS.map(
        (p) => `<option value="${p.id}">${p.label}</option>`
      ).join('');
    }
  }

  _bindEvents() {
    this.els.btnOpen?.addEventListener('click', () => this.open());

    this.els.btnExit?.addEventListener('click', () => {
      this.els.btnExit.blur();
      this.els.layer?.classList.add('hidden');
      this.nav.showTitleModal();
      this.scene.exitLevelEditor();
    });

    this.els.btnPlay?.addEventListener('click', () => {
      this.els.btnPlay.blur();
      const saved = this.scene.saveCurrentEditorLevel();
      this.els.layer?.classList.add('hidden');
      this.scene.isEditorMode = false;
      this.scene.fx?.clearAirstrikeReticle();
      if (saved) {
        matchConfigStore.updateRules({
          ...matchConfigStore.getRules(),
          customLevelId: saved.id,
        });
      }
      this.nav.openCustomModal(saved?.id || null);
    });

    this.els.levelName?.addEventListener('input', () => {
      this.scene.setEditorLevelMeta({ name: this.els.levelName.value });
    });
    this.els.theme?.addEventListener('change', () => {
      this.scene.setEditorLevelMeta({ themeId: this.els.theme.value });
    });
    this.els.basePreset?.addEventListener('change', () => {
      this.scene.setEditorLevelMeta({ basePreset: this.els.basePreset.value });
    });

    this.els.btnNew?.addEventListener('click', () => {
      this.els.btnNew.blur();
      const fresh = customLevelStore.createBlank(
        this.els.basePreset?.value || 'flat_island',
        this.els.theme?.value || 'meadow'
      );
      this.scene.startLevelEditor(fresh);
      this._setStatus('New canvas created');
    });

    this.els.btnLoad?.addEventListener('click', () => {
      this.els.btnLoad.blur();
      const id = this.els.loadSelect?.value;
      const lvl = customLevelStore.getById(id);
      if (lvl) {
        this.scene.startLevelEditor(lvl);
        this._setStatus(`Loaded "${lvl.name}"`);
      }
    });

    this.els.btnSave?.addEventListener('click', () => {
      this.els.btnSave.blur();
      const saved = this.scene.saveCurrentEditorLevel();
      if (saved) {
        this.refreshLevelSelect(saved.id);
        this.nav.refreshCustomLevels();
        this._setStatus(`Saved "${saved.name}"!`);
      }
    });

    this.els.btnDelete?.addEventListener('click', () => {
      this.els.btnDelete.blur();
      const id = this.els.loadSelect?.value;
      if (customLevelStore.delete(id)) {
        this.refreshLevelSelect();
        this.nav.refreshCustomLevels();
        this._setStatus('Deleted saved level');
      } else {
        this._setStatus('Sample level cannot be deleted');
      }
    });

    this.els.toolGrid?.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-ed-tool]');
      if (!btn) return;
      btn.blur();
      this.scene.setEditorTool({ tool: btn.dataset.edTool });
    });

    this.els.radius?.addEventListener('input', () => {
      const r = Number(this.els.radius.value) || 54;
      if (this.els.radiusVal) this.els.radiusVal.textContent = `${r}px`;
      this.scene.setEditorTool({ radius: r });
    });
    this.els.biome?.addEventListener('change', () => {
      this.scene.setEditorTool({ biome: this.els.biome.value });
    });
    this.els.rectW?.addEventListener('input', () => {
      const w = Number(this.els.rectW.value) || 180;
      if (this.els.rectWVal) this.els.rectWVal.textContent = `${w}px`;
      this.scene.setEditorTool({ rectW: w });
    });
    this.els.rectAng?.addEventListener('input', () => {
      const a = Number(this.els.rectAng.value) || 0;
      if (this.els.rectAngVal) this.els.rectAngVal.textContent = `${a}°`;
      this.scene.setEditorTool({ rectAngle: a });
    });
    this.els.boulderSize?.addEventListener('input', () => {
      const r = Number(this.els.boulderSize.value) || 28;
      if (this.els.boulderVal) this.els.boulderVal.textContent = `${r}px`;
      this.scene.setEditorTool({ boulderSize: r });
    });
    this.els.lightKind?.addEventListener('change', () => {
      this.scene.setEditorTool({ lightKind: this.els.lightKind.value });
    });
    this.els.propKind?.addEventListener('change', () => {
      this.scene.setEditorTool({ propId: this.els.propKind.value });
    });
    this.els.todBar?.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-ed-phase]');
      if (!btn) return;
      btn.blur();
      this.scene.setEditorTool({ dayPhase: Number(btn.dataset.edPhase) || 0.18 });
    });
    this.els.btnUndo?.addEventListener('click', () => {
      this.els.btnUndo.blur();
      this.scene.editorUndo();
    });
    this.els.btnClear?.addEventListener('click', () => {
      this.els.btnClear.blur();
      this.scene.editorClear();
      this._setStatus('Cleared strokes & elements');
    });

    window.addEventListener('keydown', (e) => {
      if (!this.scene.isEditorMode) return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        this.scene.editorUndo();
      }
    });
  }

  _setStatus(msg) {
    if (!this.els.status) return;
    this.els.status.textContent = msg;
    clearTimeout(this._statusTimer);
    this._statusTimer = setTimeout(() => {
      if (this.els.status) this.els.status.textContent = '';
    }, 2600);
  }

  refreshLevelSelect(selectedId = '') {
    if (!this.els.loadSelect) return;
    const levels = customLevelStore.getAll();
    const cur = selectedId || this.els.loadSelect.value;
    this.els.loadSelect.innerHTML = levels
      .map(
        (l) => `<option value="${l.id}">${escapeHtml(l.name)}${l.builtin ? ' ★' : ''}</option>`
      )
      .join('');
    if (cur && levels.some((l) => l.id === cur)) {
      this.els.loadSelect.value = cur;
    }
  }

  open(level = null) {
    this.nav.hideOverlaysForEditor();
    this.els.layer?.classList.remove('hidden');
    const targetLevel = level || customLevelStore.getAll()[0] || null;
    this.refreshLevelSelect(targetLevel?.id || '');
    this.scene.startLevelEditor(targetLevel);
  }

  updateState({ level, tool, canUndo }) {
    if (!level || !tool) return;
    if (this.els.levelName && document.activeElement !== this.els.levelName) {
      this.els.levelName.value = level.name;
    }
    if (this.els.theme) this.els.theme.value = level.themeId;
    if (this.els.basePreset) this.els.basePreset.value = level.basePreset;
    if (this.els.biome) this.els.biome.value = tool.biome;
    if (this.els.lightKind) this.els.lightKind.value = tool.lightKind;
    if (this.els.propKind) this.els.propKind.value = tool.propId;
    if (this.els.btnUndo) this.els.btnUndo.disabled = !canUndo;

    if (this.els.toolGrid) {
      for (const btn of this.els.toolGrid.querySelectorAll('[data-ed-tool]')) {
        btn.classList.toggle('active', btn.dataset.edTool === tool.tool);
      }
    }
    if (this.els.todBar) {
      for (const btn of this.els.todBar.querySelectorAll('[data-ed-phase]')) {
        btn.classList.toggle(
          'active',
          Math.abs(Number(btn.dataset.edPhase) - (tool.dayPhase ?? 0.18)) < 0.08
        );
      }
    }

    const t = tool.tool;
    this.els.optBrush?.classList.toggle('hidden', t !== 'add' && t !== 'erase');
    this.els.optBiome?.classList.toggle('hidden', t !== 'add' && t !== 'rect');
    this.els.optRect?.classList.toggle('hidden', t !== 'rect');
    this.els.optBoulder?.classList.toggle('hidden', t !== 'boulder');
    this.els.optLight?.classList.toggle('hidden', t !== 'light');
    this.els.optProp?.classList.toggle('hidden', t !== 'prop');

    if (this.els.counts) {
      this.els.counts.textContent =
        `${level.strokes.length} strokes • ${level.boulders.length} boulders • ${level.lights.length}/16 lights • ${level.props.length} props`;
    }
  }
}
