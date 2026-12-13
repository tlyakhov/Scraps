'use strict';

import { getDefaultAccessories } from '../art/accessories.js';
import { ALL_SPECIES_IDS, SPECIES_CONFIG, TEAM_SLOT_IDS } from '../game/constants.js';
import { LANDSCAPE_PRESETS, testCaseStore } from '../game/testCaseStore.js';
import { AiSimUI } from './aiSimUI.js';
import { escapeHtml } from './uiUtils.js';

const MAX_TESTCASE_CHARACTERS = 12;
const DEFAULT_SEED = 1024;
const DEFAULT_CRATER_CX = 1440;
const DEFAULT_CRATER_CY = 810;
const DEFAULT_CRATER_R = 52;
const DEFAULT_CRATER_STEP_X = 90;
const DEFAULT_CHARACTER_START_X = 960;
const DEFAULT_CHARACTER_STEP_X = 120;
const DEFAULT_CHARACTER_MAX_X = 2200;
const DEFAULT_CHARACTER_Y = 800;
const DEFAULT_CHARACTER_FALLBACK_X = 1200;
const DEFAULT_CHARACTER_HP = 100;
const DEFAULT_DAY_PHASE = 0.16;

function formatPhaseWithNumeric(phase) {
  const p = ((Number(phase) || 0) % 1 + 1) % 1;
  let label = 'Daytime';
  if (p < 0.14 || p > 0.92) label = 'Sunrise';
  else if (p < 0.38) label = 'Daytime';
  else if (p < 0.56) label = 'Sunset';
  else label = 'Midnight';
  return `${label} (${p.toFixed(2)})`;
}

function formatWindValue(wind) {
  if (wind > 0) return `+${wind} →`;
  if (wind < 0) return `${wind} ←`;
  return '0 (Calm)';
}

/**
 * Test Cases & Saved Battlefield States Modal UI:
 * create, snapshot live battles, edit terrain/craters/scraps, save, and launch test scenarios.
 */
export class TestCasesUI {
  constructor(scene, nav) {
    this.scene = scene;
    this.nav = nav;
    this.returnTarget = 'title';
    this.editingTestCase = null;

    this.els = {
      modal: document.getElementById('testcase-modal'),
      modeTabs: document.getElementById('tc-mode-tabs'),
      panelCases: document.getElementById('tc-panel-cases'),
      panelAiSim: document.getElementById('tc-panel-aisim'),
      btnOpen: document.getElementById('btn-open-testcases'),
      btnClose: document.getElementById('btn-close-testcases'),
      btnPauseOpen: document.getElementById('btn-pause-testcases'),
      btnPauseReload: document.getElementById('btn-pause-reload-tc'),
      btnNew: document.getElementById('btn-tc-new'),
      btnSnapshot: document.getElementById('btn-tc-snapshot'),
      list: document.getElementById('tc-list'),
      nameInput: document.getElementById('tc-name-input'),
      themeSelect: document.getElementById('tc-theme-select'),
      layoutSelect: document.getElementById('tc-layout-select'),
      seedInput: document.getElementById('tc-seed-input'),
      windRange: document.getElementById('tc-wind-range'),
      windVal: document.getElementById('tc-wind-val'),
      phaseRange: document.getElementById('tc-phase-range'),
      phaseVal: document.getElementById('tc-phase-val'),
      craterCount: document.getElementById('tc-crater-count'),
      btnAddCrater: document.getElementById('btn-tc-add-crater'),
      btnClearCraters: document.getElementById('btn-tc-clear-craters'),
      characterCount: document.getElementById('tc-character-count'),
      charactersList: document.getElementById('tc-characters-list'),
      btnAddCharacter: document.getElementById('btn-tc-add-character'),
      btnRun: document.getElementById('btn-tc-run'),
      btnSave: document.getElementById('btn-tc-save'),
      status: document.getElementById('tc-status'),
      btnDelete: document.getElementById('btn-tc-delete'),
    };

    this._populateDropdowns();
    this._bindEvents();
    this.aiSimUI = new AiSimUI(scene, nav, () => this.hideModal());
  }

  _switchTab(tabId) {
    const showSim = tabId === 'aisim';
    if (this.els.modeTabs) {
      for (const btn of this.els.modeTabs.querySelectorAll('[data-tc-tab]')) {
        btn.classList.toggle('active', btn.dataset.tcTab === (showSim ? 'aisim' : 'cases'));
      }
    }
    this.els.panelCases?.classList.toggle('hidden', showSim);
    this.els.panelAiSim?.classList.toggle('hidden', !showSim);
    if (!showSim) this.aiSimUI?.stop();
  }

  _populateDropdowns() {
    if (this.els.layoutSelect) {
      this.els.layoutSelect.innerHTML = LANDSCAPE_PRESETS.map(
        (p) => `<option value="${p.id}">${p.label}</option>`
      ).join('');
    }
  }

  _bindEvents() {
    this.els.btnOpen?.addEventListener('click', () => this.open('debug', 'cases'));
    this.els.btnClose?.addEventListener('click', () => this.close());
    this.els.modeTabs?.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-tc-tab]');
      if (!btn) return;
      this._switchTab(btn.dataset.tcTab);
    });
    this.els.btnPauseOpen?.addEventListener('click', () => this.open('pause'));
    this.els.btnPauseReload?.addEventListener('click', () => {
      this.els.btnPauseReload.blur();
      this.nav.hidePauseModal();
      this.scene.reloadActiveTestCase();
    });

    this.els.btnNew?.addEventListener('click', () => {
      this.editingTestCase = testCaseStore.createBlank();
      if (this.els.status) {
        this.els.status.textContent = 'New draft ready — click Save Test Case to store.';
      }
      this.renderModal();
      this.els.nameInput?.focus();
      this.els.nameInput?.select();
    });

    this.els.btnSnapshot?.addEventListener('click', () => {
      const snap = this.scene.captureLiveTestCase();
      const saved = testCaseStore.save(snap);
      this.editingTestCase = JSON.parse(JSON.stringify(saved));
      if (this.els.status) this.els.status.textContent = 'Live battlefield state saved!';
      this.renderModal();
    });

    this.els.nameInput?.addEventListener('input', () => {
      if (!this.editingTestCase) return;
      this.editingTestCase.name = this.els.nameInput.value;
    });

    this.els.themeSelect?.addEventListener('change', () => {
      if (!this.editingTestCase) return;
      this.editingTestCase.themeId = this.els.themeSelect.value;
    });

    this.els.layoutSelect?.addEventListener('change', () => {
      if (!this.editingTestCase) return;
      this.editingTestCase.layout = this.els.layoutSelect.value;
    });

    this.els.seedInput?.addEventListener('input', () => {
      if (!this.editingTestCase) return;
      this.editingTestCase.seed = Number(this.els.seedInput.value) || DEFAULT_SEED;
    });

    this.els.windRange?.addEventListener('input', () => {
      if (!this.editingTestCase) return;
      const w = Number(this.els.windRange.value) || 0;
      this.editingTestCase.wind = w;
      if (this.els.windVal) this.els.windVal.textContent = formatWindValue(w);
    });

    this.els.phaseRange?.addEventListener('input', () => {
      if (!this.editingTestCase) return;
      const ph = Number(this.els.phaseRange.value) || 0;
      this.editingTestCase.dayPhase = ph;
      if (this.els.phaseVal) this.els.phaseVal.textContent = formatPhaseWithNumeric(ph);
    });

    this.els.btnAddCrater?.addEventListener('click', () => {
      if (!this.editingTestCase) return;
      if (!Array.isArray(this.editingTestCase.craters)) this.editingTestCase.craters = [];
      const offset = ((this.editingTestCase.craters.length % 5) - 2) * DEFAULT_CRATER_STEP_X;
      this.editingTestCase.craters.push({
        cx: DEFAULT_CRATER_CX + offset,
        cy: DEFAULT_CRATER_CY,
        r: DEFAULT_CRATER_R,
      });
      const count = this.editingTestCase.craters.length;
      if (this.els.craterCount) this.els.craterCount.textContent = `${count}`;
      if (this.els.status) this.els.status.textContent = `Added crater (${count} total).`;
    });

    this.els.btnClearCraters?.addEventListener('click', () => {
      if (!this.editingTestCase) return;
      this.editingTestCase.craters = [];
      if (this.els.craterCount) this.els.craterCount.textContent = '0';
      if (this.els.status) this.els.status.textContent = 'Cleared pre-carved craters.';
    });

    this.els.btnAddCharacter?.addEventListener('click', () => {
      if (!this.editingTestCase) return;
      if (this.editingTestCase.characters.length >= MAX_TESTCASE_CHARACTERS) {
        if (this.els.status) {
          this.els.status.textContent = `Maximum ${MAX_TESTCASE_CHARACTERS} Scraps per test case.`;
        }
        return;
      }
      const idx = this.editingTestCase.characters.length;
      const sp = ALL_SPECIES_IDS[idx % ALL_SPECIES_IDS.length];
      const teamId = idx % 2 === 0 ? 'teamA' : 'teamB';
      this.editingTestCase.characters.push({
        teamId,
        isAI: false,
        species: sp,
        name: SPECIES_CONFIG[sp].defaultName,
        x: Math.min(DEFAULT_CHARACTER_MAX_X, DEFAULT_CHARACTER_START_X + idx * DEFAULT_CHARACTER_STEP_X),
        y: DEFAULT_CHARACTER_Y,
        snapToGround: true,
        facing: teamId === 'teamA' ? 1 : -1,
        hp: DEFAULT_CHARACTER_HP,
        selectedWeaponIndex: 0,
        accessories: getDefaultAccessories(sp),
      });
      this._renderCharactersList();
    });

    this.els.btnSave?.addEventListener('click', () => {
      if (!this.editingTestCase) return;
      const wasPreset = !!this.editingTestCase.builtin;
      const saved = testCaseStore.save(this.editingTestCase);
      this.editingTestCase = JSON.parse(JSON.stringify(saved));
      if (this.els.status) {
        this.els.status.textContent = wasPreset
          ? 'Saved as new custom test case!'
          : 'Test case saved!';
      }
      this.renderModal();
    });

    this.els.btnDelete?.addEventListener('click', () => {
      if (!this.editingTestCase || this.editingTestCase.builtin) return;
      if (testCaseStore.delete(this.editingTestCase.id)) {
        const all = testCaseStore.getAll();
        this.editingTestCase = JSON.parse(JSON.stringify(all[0]));
        if (this.els.status) this.els.status.textContent = 'Deleted custom test case.';
        this.renderModal();
      }
    });

    this.els.btnRun?.addEventListener('click', () => {
      if (!this.editingTestCase) return;
      this.els.btnRun.blur();
      this.els.modal?.classList.add('hidden');
      this.nav.enterBattleView();
      this.scene.startTestCase(this.editingTestCase);
    });
  }

  hideModal() {
    this.aiSimUI?.stop();
    this.els.modal?.classList.add('hidden');
  }

  open(returnTarget = 'debug', initialTab = 'cases') {
    this.returnTarget = returnTarget;
    this.nav.hideOverlaysForModal();
    this.els.modal?.classList.remove('hidden');
    this._switchTab(initialTab);

    const canSnapshot = returnTarget === 'pause' && this.scene.matchRunning;
    this.els.btnSnapshot?.classList.toggle('hidden', !canSnapshot);

    const all = testCaseStore.getAll();
    if (!this.editingTestCase || !all.some((tc) => tc.id === this.editingTestCase.id)) {
      this.editingTestCase = JSON.parse(JSON.stringify(all[0]));
    }
    if (this.els.status) this.els.status.textContent = '';
    this.renderModal();
  }

  close() {
    this.aiSimUI?.stop();
    this.els.modal?.classList.add('hidden');
    switch (this.returnTarget) {
      case 'pause':
        this.nav.showPauseModal();
        break;
      case 'debug':
        if (typeof this.nav.showDebugMenu === 'function') {
          this.nav.showDebugMenu();
        } else {
          this.nav.showTitleModal();
        }
        break;
      default:
        this.nav.showTitleModal();
        break;
    }
  }

  renderModal() {
    const all = testCaseStore.getAll();
    if (this.els.list) {
      this.els.list.innerHTML = '';
      for (const tc of all) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `tm-team-item ${this.editingTestCase?.id === tc.id ? 'selected' : ''}`;
        btn.innerHTML = `
          <span class="tm-item-name">${escapeHtml(tc.name)}</span>
          <span class="tm-item-meta">
            <span class="tc-badge ${tc.builtin ? '' : 'saved'}">${tc.builtin ? 'Preset' : 'Saved'}</span>
            <span>${tc.characters.length} Scraps • ${tc.craters.length} craters</span>
          </span>
        `;
        btn.addEventListener('click', () => {
          this.editingTestCase = JSON.parse(JSON.stringify(tc));
          if (this.els.status) this.els.status.textContent = '';
          this.renderModal();
        });
        this.els.list.appendChild(btn);
      }
    }

    const tc = this.editingTestCase;
    if (!tc) return;

    if (this.els.nameInput) this.els.nameInput.value = tc.name;
    if (this.els.themeSelect) this.els.themeSelect.value = tc.themeId || 'meadow';
    if (this.els.layoutSelect) this.els.layoutSelect.value = tc.layout || 'flat_cliff';
    if (this.els.seedInput) this.els.seedInput.value = tc.seed || DEFAULT_SEED;
    if (this.els.windRange) this.els.windRange.value = tc.wind || 0;
    if (this.els.windVal) this.els.windVal.textContent = formatWindValue(tc.wind || 0);
    if (this.els.phaseRange) this.els.phaseRange.value = tc.dayPhase ?? DEFAULT_DAY_PHASE;
    if (this.els.phaseVal) {
      this.els.phaseVal.textContent = formatPhaseWithNumeric(tc.dayPhase ?? DEFAULT_DAY_PHASE);
    }
    if (this.els.craterCount) this.els.craterCount.textContent = `${(tc.craters || []).length}`;
    if (this.els.btnDelete) this.els.btnDelete.disabled = !!tc.builtin;
    if (this.els.btnSave) {
      this.els.btnSave.textContent = tc.builtin ? 'Save Copy' : 'Save Test Case';
    }

    this._renderCharactersList();
  }

  _renderCharactersList() {
    const tc = this.editingTestCase;
    if (!tc || !this.els.charactersList) return;
    if (this.els.characterCount) this.els.characterCount.textContent = `${tc.characters.length}`;
    this.els.charactersList.innerHTML = '';

    const speciesOptions = ALL_SPECIES_IDS.map(
      (id) => `<option value="${id}">${SPECIES_CONFIG[id].label}</option>`
    ).join('');

    tc.characters.forEach((sc, idx) => {
      const row = document.createElement('div');
      row.className = 'tc-character-row';
      row.innerHTML = `
        <select class="paper-select-sm tc-sc-team" title="Team">
          <option value="teamA">Team 1 (Coral)</option>
          <option value="teamB">Team 2 (Teal)</option>
          <option value="teamC">Team 3 (Emerald)</option>
          <option value="teamD">Team 4 (Plum)</option>
        </select>
        <select class="paper-select-sm tc-sc-ctrl" title="Control">
          <option value="human">Human</option>
          <option value="cpu">CPU</option>
        </select>
        <select class="paper-select-sm tc-sc-species" title="Species">${speciesOptions}</select>
        <input class="paper-input-sm left-align tc-sc-name" type="text" maxlength="14" title="Scrap Name" />
        <input class="paper-input-sm tc-sc-x" type="number" min="120" max="2760" step="20" title="World X" />
        <select class="paper-select-sm tc-sc-facing" title="Facing">
          <option value="1">Face →</option>
          <option value="-1">Face ←</option>
        </select>
        <input class="paper-input-sm tc-sc-hp" type="number" min="1" max="100" title="HP" />
        <select class="paper-select-sm tc-sc-wpn" title="Start Weapon">
          <option value="0">W1</option>
          <option value="1">W2</option>
          <option value="2">W3</option>
          <option value="3">W4</option>
          <option value="4">W5</option>
          <option value="5">W6</option>
          <option value="6">W7</option>
          <option value="7">W8</option>
        </select>
        <button type="button" class="tc-remove-btn" title="Remove Scrap">×</button>
      `;

      const selTeam = row.querySelector('.tc-sc-team');
      const selCtrl = row.querySelector('.tc-sc-ctrl');
      const selSp = row.querySelector('.tc-sc-species');
      const inpName = row.querySelector('.tc-sc-name');
      const inpX = row.querySelector('.tc-sc-x');
      const selFace = row.querySelector('.tc-sc-facing');
      const inpHp = row.querySelector('.tc-sc-hp');
      const selWpn = row.querySelector('.tc-sc-wpn');
      const btnDel = row.querySelector('.tc-remove-btn');

      selTeam.value = TEAM_SLOT_IDS.includes(sc.teamId) ? sc.teamId : 'teamA';
      selCtrl.value = sc.isAI ? 'cpu' : 'human';
      selSp.value = sc.species;
      inpName.value = sc.name;
      inpX.value = sc.x;
      selFace.value = sc.facing < 0 ? '-1' : '1';
      inpHp.value = sc.hp;
      selWpn.value = String(sc.selectedWeaponIndex || 0);
      btnDel.disabled = tc.characters.length <= 1;

      selTeam.addEventListener('change', () => { sc.teamId = selTeam.value; });
      selCtrl.addEventListener('change', () => { sc.isAI = selCtrl.value === 'cpu'; });
      selSp.addEventListener('change', () => {
        const prevDef = SPECIES_CONFIG[sc.species]?.defaultName;
        sc.species = selSp.value;
        if (!sc.name || sc.name === prevDef) {
          sc.name = SPECIES_CONFIG[sc.species].defaultName;
          inpName.value = sc.name;
        }
        sc.accessories = getDefaultAccessories(sc.species);
      });
      inpName.addEventListener('input', () => { sc.name = inpName.value; });
      inpX.addEventListener('input', () => {
        sc.x = Number(inpX.value) || DEFAULT_CHARACTER_FALLBACK_X;
        sc.snapToGround = true;
      });
      selFace.addEventListener('change', () => { sc.facing = Number(selFace.value); });
      inpHp.addEventListener('input', () => { sc.hp = Number(inpHp.value) || DEFAULT_CHARACTER_HP; });
      selWpn.addEventListener('change', () => { sc.selectedWeaponIndex = Number(selWpn.value) || 0; });
      btnDel.addEventListener('click', () => {
        if (tc.characters.length <= 1) return;
        tc.characters.splice(idx, 1);
        this._renderCharactersList();
      });

      this.els.charactersList.appendChild(row);
    });
  }
}
