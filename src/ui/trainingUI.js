'use strict';

import { getWeaponIconSvg } from '../art/weaponArt.js';
import { SPECIES_CONFIG } from '../game/constants.js';
import { TRAINING_CATEGORIES, TRAINING_SCENARIOS } from '../game/trainingScenarios.js';
import { escapeHtml } from './uiUtils.js';

/**
 * Training Mode Browser Modal & In-Drill Field Manual Guide Box UI.
 */
export class TrainingUI {
  constructor(scene, nav) {
    this.scene = scene;
    this.nav = nav;
    this.returnTarget = 'title';
    this.selectedCategory = 'all';
    this.lastRenderedScenarioId = null;

    this.els = {
      modal: document.getElementById('training-modal'),
      btnOpen: document.getElementById('btn-open-training'),
      btnClose: document.getElementById('btn-close-training'),
      btnPauseMenu: document.getElementById('btn-pause-training-menu'),
      categoryBar: document.getElementById('training-category-bar'),
      scenarioGrid: document.getElementById('training-scenario-grid'),
      guideBox: document.getElementById('training-guide-box'),
      btnTgToggle: document.getElementById('btn-tg-toggle'),
      tgIcon: document.getElementById('tg-icon'),
      tgTitle: document.getElementById('tg-title'),
      tgHow: document.getElementById('tg-how'),
      tgAim: document.getElementById('tg-aim'),
      tgWhen: document.getElementById('tg-when'),
      tgCovers: document.getElementById('tg-covers'),
      btnTgSelectTool: document.getElementById('btn-tg-select-tool'),
      btnTgReset: document.getElementById('btn-tg-reset'),
      btnTgPrev: document.getElementById('btn-tg-prev'),
      btnTgNext: document.getElementById('btn-tg-next'),
      btnTgMenu: document.getElementById('btn-tg-menu'),
    };

    this._bindEvents();
  }

  _bindEvents() {
    this.els.btnOpen?.addEventListener('click', () => this.openModal('title'));
    this.els.btnClose?.addEventListener('click', () => this.closeModal());
    this.els.btnPauseMenu?.addEventListener('click', () => {
      this.els.btnPauseMenu.blur();
      this.openModal('pause');
    });
    this.els.categoryBar?.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-training-cat]');
      if (!btn) return;
      this.selectedCategory = btn.dataset.trainingCat || 'all';
      this.renderModal();
    });
    this.els.btnTgToggle?.addEventListener('click', () => {
      this.els.btnTgToggle.blur();
      const collapsed = this.els.guideBox.classList.toggle('collapsed');
      this.els.btnTgToggle.textContent = collapsed ? '+' : '−';
    });
    this.els.btnTgSelectTool?.addEventListener('click', () => {
      this.els.btnTgSelectTool.blur();
      this.scene.selectTrainingFeaturedWeapon();
    });
    this.els.btnTgReset?.addEventListener('click', () => {
      this.els.btnTgReset.blur();
      this.scene.reloadActiveTrainingScenario();
    });
    this.els.btnTgPrev?.addEventListener('click', () => {
      this.els.btnTgPrev.blur();
      this.stepScenario(-1);
    });
    this.els.btnTgNext?.addEventListener('click', () => {
      this.els.btnTgNext.blur();
      this.stepScenario(1);
    });
    this.els.btnTgMenu?.addEventListener('click', () => {
      this.els.btnTgMenu.blur();
      this.scene.setPaused(true);
      this.openModal('game');
    });
  }

  hideAll() {
    this.els.modal?.classList.add('hidden');
    this.els.guideBox?.classList.add('hidden');
  }

  openModal(returnTarget = 'title') {
    this.returnTarget = returnTarget;
    this.nav.hideOverlaysForModal();
    this.els.modal?.classList.remove('hidden');
    this.renderModal();
  }

  closeModal() {
    this.els.modal?.classList.add('hidden');
    switch (this.returnTarget) {
      case 'pause':
        this.nav.showPauseModal();
        break;
      case 'game':
        this.scene.setPaused(false);
        break;
      default:
        this.nav.showTitleModal();
        break;
    }
  }

  renderModal() {
    if (!this.els.categoryBar || !this.els.scenarioGrid) return;
    this.els.categoryBar.innerHTML = TRAINING_CATEGORIES.map(
      (cat) =>
        `<button type="button" class="theme-pill ${cat.id === this.selectedCategory ? 'active' : ''}" data-training-cat="${cat.id}">${cat.label}</button>`
    ).join('');

    const list =
      this.selectedCategory === 'all'
        ? TRAINING_SCENARIOS
        : TRAINING_SCENARIOS.filter((s) => s.category === this.selectedCategory);

    const catLabels = { core: 'Core', utility: 'Utility', special: 'Special' };
    this.els.scenarioGrid.innerHTML = '';
    for (const sc of list) {
      const card = document.createElement('button');
      card.type = 'button';
      card.className = `training-drill-card cat-${sc.category}`;
      const spLabel = SPECIES_CONFIG[sc.species]?.label || sc.species;
      card.innerHTML = `
        <div class="td-head">
          <div class="td-icon">${getWeaponIconSvg(sc.weaponId)}</div>
          <div>
            <div class="td-title">${escapeHtml(sc.title)}</div>
            <div class="td-sub">${escapeHtml(sc.subtitle)}</div>
          </div>
        </div>
        <div class="td-footer">
          <span class="td-badge ${sc.category}">${catLabels[sc.category] || sc.category}</span>
          <span class="td-species">${escapeHtml(sc.characterName)} (${escapeHtml(spLabel)}) →</span>
        </div>
      `;
      card.addEventListener('click', () => {
        card.blur();
        this.launchScenario(sc);
      });
      this.els.scenarioGrid.appendChild(card);
    }
  }

  launchScenario(scenario) {
    if (!scenario) return;
    this.els.modal?.classList.add('hidden');
    this.nav.enterBattleView();
    this.lastRenderedScenarioId = null;
    this.renderGuide(scenario);
    this.scene.startTrainingScenario(scenario);
  }

  stepScenario(delta) {
    const curId = this.scene.activeTrainingScenario?.id;
    const curIdx = Math.max(0, TRAINING_SCENARIOS.findIndex((s) => s.id === curId));
    const nextIdx = (curIdx + delta + TRAINING_SCENARIOS.length) % TRAINING_SCENARIOS.length;
    this.launchScenario(TRAINING_SCENARIOS[nextIdx]);
  }

  syncGuideState(isTrainingMode, trainingScenario) {
    if (isTrainingMode && trainingScenario) {
      if (this.lastRenderedScenarioId !== trainingScenario.id) {
        this.renderGuide(trainingScenario);
      } else {
        this.els.guideBox?.classList.remove('hidden');
      }
    } else {
      this.els.guideBox?.classList.add('hidden');
      this.lastRenderedScenarioId = null;
    }
  }

  renderGuide(scenario) {
    if (!this.els.guideBox || !scenario) return;
    this.lastRenderedScenarioId = scenario.id;
    this.els.guideBox.classList.remove('hidden', 'collapsed');
    if (this.els.btnTgToggle) this.els.btnTgToggle.textContent = '−';
    if (this.els.tgIcon) this.els.tgIcon.innerHTML = getWeaponIconSvg(scenario.weaponId);
    if (this.els.tgTitle) this.els.tgTitle.textContent = scenario.title;
    if (this.els.tgHow) this.els.tgHow.textContent = scenario.guide?.howToUse || '';
    if (this.els.tgAim) this.els.tgAim.textContent = scenario.guide?.aimingTips || '';
    if (this.els.tgWhen) this.els.tgWhen.textContent = scenario.guide?.whenToUse || '';
    if (this.els.tgCovers) {
      const covers = scenario.guide?.alsoCovers || '';
      this.els.tgCovers.textContent = covers;
      this.els.tgCovers.classList.toggle('hidden', !covers);
    }
  }
}
