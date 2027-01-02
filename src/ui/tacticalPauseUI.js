'use strict';

/**
 * Tactical Pause Command Panel (`TacticalPauseUI`).
 *
 * Mounted inside the Pause Modal during real-time Capture the Flag matches so
 * human players can pause the action at any moment and assign individual AI
 * strategies (`go_for_flag`, `kill_nearby`, `defend_flag`, `escort_carrier`,
 * `intercept_carrier`, `demolish_fortify`) or apply quick squad presets to their
 * non-player-controlled Scraps.
 */

import {
  AI_STRATEGY_LIST,
  SQUAD_STRATEGY_PRESETS,
  getAiStrategyMeta,
} from '../game/ai/ctfStrategies.js';
import { escapeHtml } from './uiUtils.js';

export class TacticalPauseUI {
  /**
   * @param {import('../game/BattleScene.js').BattleScene} scene
   */
  constructor(scene) {
    this.scene = scene;
    this.container = document.getElementById('pause-tactical-panel');
    this._bindEvents();
  }

  _bindEvents() {
    if (!this.container) return;

    this.container.addEventListener('change', (e) => {
      const sel = e.target.closest('[data-strategy-char]');
      if (!sel) return;
      const charId = sel.dataset.strategyChar;
      this.scene.setCharacterStrategy?.(charId, sel.value);
      this.render();
    });

    this.container.addEventListener('click', (e) => {
      const presetBtn = e.target.closest('[data-squad-preset]');
      if (presetBtn) {
        presetBtn.blur();
        this.scene.applySquadPreset?.(presetBtn.dataset.squadPreset);
        this.render();
        return;
      }
      const ctrlBtn = e.target.closest('[data-take-control]');
      if (ctrlBtn) {
        ctrlBtn.blur();
        this.scene.selectCharacterById?.(ctrlBtn.dataset.takeControl);
        this.render();
      }
    });
  }

  render() {
    const el = this.container;
    if (!el) return;
    const sc = this.scene;
    const show =
      sc &&
      sc.matchRunning &&
      !sc.isTrainingMode &&
      !sc.isEditorMode &&
      Boolean(sc.humanTeamId);

    el.classList.toggle('hidden', !show);
    if (!show) {
      el.innerHTML = '';
      return;
    }

    const squad = (sc.characters || []).filter((c) => c.teamId === sc.humanTeamId);
    const presetHtml = SQUAD_STRATEGY_PRESETS.map(
      (p) => `<button type="button" class="mini-craft-btn pause-preset-btn" data-squad-preset="${p.id}">${escapeHtml(p.label)}</button>`
    ).join('');

    const rowsHtml = squad
      .map((c) => {
        const isControlled = c === sc.activeCharacter && c.alive;
        const hpPct = c.alive ? Math.max(0, Math.min(100, Math.round((c.hp / Math.max(1, c.maxHp)) * 100))) : 0;
        const meta = getAiStrategyMeta(c.aiStrategy);
        const optionsHtml = AI_STRATEGY_LIST.map(
          (st) =>
            `<option value="${st.id}"${st.id === meta.id ? ' selected' : ''}>${st.icon} ${escapeHtml(st.label)}</option>`
        ).join('');
        const statusBadges = [
          isControlled ? '<span class="tp-badge controlled">CONTROLLED</span>' : '',
          c.carryingFlag ? '<span class="tp-badge flag">⚑ FLAG</span>' : '',
          !c.alive ? '<span class="tp-badge dead">KO</span>' : '',
        ]
          .filter(Boolean)
          .join('');

        return `
          <div class="tp-row${!c.alive ? ' ko' : ''}${isControlled ? ' active' : ''}">
            <div class="tp-info">
              <div class="tp-name-line">
                <strong>${escapeHtml(c.name)}</strong>
                <span class="tp-species">${escapeHtml(c.speciesCfg?.label || c.species)}</span>
                ${statusBadges}
              </div>
              <div class="tp-hp-track">
                <div class="tp-hp-fill" style="width:${hpPct}%"></div>
              </div>
              <div class="tp-strat-desc">${escapeHtml(meta.desc)}</div>
            </div>
            <div class="tp-controls">
              <select class="paper-select-sm tp-select" data-strategy-char="${escapeHtml(c.id)}" ${!c.alive ? 'disabled' : ''}>
                ${optionsHtml}
              </select>
              ${
                c.alive && !isControlled
                  ? `<button type="button" class="mini-craft-btn tp-ctrl-btn" data-take-control="${escapeHtml(c.id)}">Take Control</button>`
                  : ''
              }
            </div>
          </div>`;
      })
      .join('');

    el.innerHTML = `
      <div class="tp-header">
        <div>
          <div class="tp-kicker">SQUAD AI ORDERS</div>
          <div class="tp-sub">Assign strategies for teammates while you control another Scrap.</div>
        </div>
        <div class="tp-presets">${presetHtml}</div>
      </div>
      <div class="tp-list">${rowsHtml}</div>
    `;
  }
}
