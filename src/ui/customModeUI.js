'use strict';

import { TEAM_SLOT_IDS } from '../game/constants.js';
import { teamStore } from '../game/teamStore.js';
import {
  MAP_SIZE_PRESETS,
  TERRAIN_ARCHETYPE_OPTIONS,
  START_TIME_OPTIONS,
  CUSTOM_MODE_PRESETS,
  SLOT_CONTROL_OPTIONS,
  normalizeMatchRules,
  isAllAiMatchup,
  matchConfigStore,
} from '../game/matchConfig.js';
import { customLevelStore } from '../game/customLevelStore.js';
import { BIOME_MIX_OPTIONS } from '../game/biomes.js';
import { escapeHtml, formatTeamRole } from './uiUtils.js';

/**
 * Full-Custom Game Mode Configurator Modal UI.
 */
export class CustomModeUI {
  constructor(scene, nav) {
    this.scene = scene;
    this.nav = nav;
    this.draft = matchConfigStore.getRules();

    this.els = {
      modal: document.getElementById('custom-modal'),
      btnOpen: document.getElementById('btn-open-custom'),
      btnClose: document.getElementById('btn-close-custom'),
      presetsBar: document.getElementById('custom-presets-bar'),
      cmCustomLevel: document.getElementById('cm-custom-level'),
      btnCmOpenEditor: document.getElementById('btn-cm-open-editor'),
      cmTheme: document.getElementById('cm-theme'),
      cmBiomeMix: document.getElementById('cm-biome-mix'),
      cmMapSize: document.getElementById('cm-map-size'),
      cmArchetype: document.getElementById('cm-archetype'),
      cmTerrainPct: document.getElementById('cm-terrain-pct'),
      cmWaterPct: document.getElementById('cm-water-pct'),
      cmTerrainLbl: document.getElementById('cm-terrain-lbl'),
      cmWaterLbl: document.getElementById('cm-water-lbl'),
      cmTerrainPctVal: document.getElementById('cm-terrain-pct-val'),
      cmWaterPctVal: document.getElementById('cm-water-pct-val'),
      cmEmptyPctVal: document.getElementById('cm-empty-pct-val'),
      cmBarTerrain: document.getElementById('cm-bar-terrain'),
      cmBarWater: document.getElementById('cm-bar-water'),
      cmBarEmpty: document.getElementById('cm-bar-empty'),
      cmTeamCount: document.getElementById('cm-team-count'),
      btnCmAiDemo: document.getElementById('btn-cm-ai-demo'),
      cmTeamSlots: {
        teamA: {
          box: document.getElementById('cm-sub-teamA'),
          team: document.getElementById('cm-teama-team'),
          control: document.getElementById('cm-teama-control'),
          count: document.getElementById('cm-teama-count'),
          countVal: document.getElementById('cm-teama-count-val'),
          hp: document.getElementById('cm-teama-hp'),
          hpVal: document.getElementById('cm-teama-hp-val'),
          dmg: document.getElementById('cm-teama-dmg'),
          dmgVal: document.getElementById('cm-teama-dmg-val'),
          spread: document.getElementById('cm-teama-spread'),
          spreadVal: document.getElementById('cm-teama-spread-val'),
        },
        teamB: {
          box: document.getElementById('cm-sub-teamB'),
          team: document.getElementById('cm-teamb-team'),
          control: document.getElementById('cm-teamb-control'),
          count: document.getElementById('cm-teamb-count'),
          countVal: document.getElementById('cm-teamb-count-val'),
          hp: document.getElementById('cm-teamb-hp'),
          hpVal: document.getElementById('cm-teamb-hp-val'),
          dmg: document.getElementById('cm-teamb-dmg'),
          dmgVal: document.getElementById('cm-teamb-dmg-val'),
          spread: document.getElementById('cm-teamb-spread'),
          spreadVal: document.getElementById('cm-teamb-spread-val'),
        },
        teamC: {
          box: document.getElementById('cm-sub-teamC'),
          team: document.getElementById('cm-teamc-team'),
          control: document.getElementById('cm-teamc-control'),
          count: document.getElementById('cm-teamc-count'),
          countVal: document.getElementById('cm-teamc-count-val'),
          hp: document.getElementById('cm-teamc-hp'),
          hpVal: document.getElementById('cm-teamc-hp-val'),
          dmg: document.getElementById('cm-teamc-dmg'),
          dmgVal: document.getElementById('cm-teamc-dmg-val'),
          spread: document.getElementById('cm-teamc-spread'),
          spreadVal: document.getElementById('cm-teamc-spread-val'),
        },
        teamD: {
          box: document.getElementById('cm-sub-teamD'),
          team: document.getElementById('cm-teamd-team'),
          control: document.getElementById('cm-teamd-control'),
          count: document.getElementById('cm-teamd-count'),
          countVal: document.getElementById('cm-teamd-count-val'),
          hp: document.getElementById('cm-teamd-hp'),
          hpVal: document.getElementById('cm-teamd-hp-val'),
          dmg: document.getElementById('cm-teamd-dmg'),
          dmgVal: document.getElementById('cm-teamd-dmg-val'),
          spread: document.getElementById('cm-teamd-spread'),
          spreadVal: document.getElementById('cm-teamd-spread-val'),
        },
      },
      cmSpawnLayout: document.getElementById('cm-spawn-layout'),
      cmTurnTime: document.getElementById('cm-turn-time'),
      cmTurnTimeVal: document.getElementById('cm-turn-time-val'),
      cmRetreatTime: document.getElementById('cm-retreat-time'),
      cmRetreatTimeVal: document.getElementById('cm-retreat-time-val'),
      cmMaxWind: document.getElementById('cm-max-wind'),
      cmMaxWindVal: document.getElementById('cm-max-wind-val'),
      cmGravity: document.getElementById('cm-gravity'),
      cmGravityVal: document.getElementById('cm-gravity-val'),
      cmKnockback: document.getElementById('cm-knockback'),
      cmKnockbackVal: document.getElementById('cm-knockback-val'),
      cmCrater: document.getElementById('cm-crater'),
      cmCraterVal: document.getElementById('cm-crater-val'),
      cmFallDmg: document.getElementById('cm-fall-dmg'),
      cmFallDmgVal: document.getElementById('cm-fall-dmg-val'),
      cmMovement: document.getElementById('cm-movement'),
      cmMovementVal: document.getElementById('cm-movement-val'),
      cmAmmoMode: document.getElementById('cm-ammo-mode'),
      cmDayTurns: document.getElementById('cm-day-turns'),
      cmDayTurnsVal: document.getElementById('cm-day-turns-val'),
      cmStartTime: document.getElementById('cm-start-time'),
      cmSuddenDeath: document.getElementById('cm-sudden-death'),
      cmSuddenDeathVal: document.getElementById('cm-sudden-death-val'),
      btnReset: document.getElementById('btn-cm-reset'),
      btnSave: document.getElementById('btn-cm-save'),
      btnLaunch: document.getElementById('btn-cm-launch'),
    };

    this._populateDropdowns();
    this._bindEvents();
  }

  _populateDropdowns() {
    if (this.els.cmMapSize) {
      this.els.cmMapSize.innerHTML = Object.values(MAP_SIZE_PRESETS)
        .map((m) => `<option value="${m.id}">${m.label}</option>`)
        .join('');
    }
    if (this.els.cmBiomeMix) {
      this.els.cmBiomeMix.innerHTML = BIOME_MIX_OPTIONS.map(
        (b) => `<option value="${b.id}">${b.label}</option>`
      ).join('');
    }
    if (this.els.cmArchetype) {
      this.els.cmArchetype.innerHTML = TERRAIN_ARCHETYPE_OPTIONS.map(
        (a) => `<option value="${a.id}">${a.label}</option>`
      ).join('');
    }
    if (this.els.cmStartTime) {
      this.els.cmStartTime.innerHTML = START_TIME_OPTIONS.map(
        (t) => `<option value="${t.phase}">${t.label}</option>`
      ).join('');
    }
    if (this.els.presetsBar) {
      this.els.presetsBar.innerHTML =
        '<span class="theme-picker-label">Quick Presets:</span>' +
        CUSTOM_MODE_PRESETS.map(
          (p) => `<button type="button" class="theme-pill" data-preset="${p.id}">${p.label}</button>`
        ).join('');
    }
    const ctrlOpts = SLOT_CONTROL_OPTIONS.map(
      (o) => `<option value="${o.id}">${o.label}</option>`
    ).join('');
    for (const slotId of TEAM_SLOT_IDS) {
      const sel = this.els.cmTeamSlots[slotId]?.control;
      if (sel) sel.innerHTML = ctrlOpts;
    }
  }

  _bindEvents() {
    this.els.btnOpen?.addEventListener('click', () => this.openModal());
    this.els.btnClose?.addEventListener('click', () => this.closeModal());

    this.els.btnCmOpenEditor?.addEventListener('click', () => {
      this.els.modal?.classList.add('hidden');
      const selectedId = this.els.cmCustomLevel?.value || '';
      const existing = selectedId ? customLevelStore.getById(selectedId) : null;
      this.nav.openLevelEditor(existing);
    });

    this.els.presetsBar?.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-preset]');
      if (!btn) return;
      const preset = CUSTOM_MODE_PRESETS.find((p) => p.id === btn.dataset.preset);
      if (!preset) return;
      this.draft = normalizeMatchRules(preset.rules);
      this.syncUI();
    });

    const bindVal = (el, key, parseFn = (v) => v) => {
      if (!el) return;
      const evt = el.tagName === 'SELECT' ? 'change' : 'input';
      el.addEventListener(evt, () => {
        this.draft = normalizeMatchRules({
          ...this.draft,
          [key]: parseFn(el.value),
        });
        this.syncUI();
      });
    };

    bindVal(this.els.cmCustomLevel, 'customLevelId');
    bindVal(this.els.cmTheme, 'themeId');
    bindVal(this.els.cmBiomeMix, 'biomeMix');
    bindVal(this.els.cmMapSize, 'mapSize');
    bindVal(this.els.cmArchetype, 'terrainArchetype');
    bindVal(this.els.cmTerrainPct, 'terrainPct', Number);
    bindVal(this.els.cmWaterPct, 'waterPct', Number);

    this.els.cmTeamCount?.addEventListener('change', () => {
      const count = Number(this.els.cmTeamCount.value) || 2;
      teamStore.setTeamCount(count);
      this.draft = normalizeMatchRules({ ...this.draft, teamCount: count });
      this.syncUI();
    });

    this.els.btnCmAiDemo?.addEventListener('click', () => {
      const matchup = teamStore.getMatchup();
      const currentlyAllAi = isAllAiMatchup(this.draft, matchup.slotTeams);
      const patch = {};
      if (currentlyAllAi) {
        for (const slotId of TEAM_SLOT_IDS) {
          patch[`${slotId}Control`] = 'team';
        }
      } else {
        const defaultCpuSkills = ['cpu_hard', 'cpu_medium', 'cpu_hard', 'cpu_easy'];
        TEAM_SLOT_IDS.forEach((slotId, idx) => {
          const team = matchup.slotTeams[slotId];
          patch[`${slotId}Control`] = team?.type === 'cpu' ? 'team' : defaultCpuSkills[idx];
        });
      }
      this.draft = normalizeMatchRules({ ...this.draft, ...patch });
      this.syncUI();
    });

    for (const slotId of TEAM_SLOT_IDS) {
      const ui = this.els.cmTeamSlots[slotId];
      if (!ui) continue;
      ui.team?.addEventListener('change', () => {
        teamStore.setSlotTeam(slotId, ui.team.value);
        this.syncUI();
      });
      bindVal(ui.control, `${slotId}Control`);
      bindVal(ui.count, `${slotId}CharacterCount`, Number);
      bindVal(ui.hp, `${slotId}StartHp`, Number);
      bindVal(ui.dmg, `${slotId}DamageScale`, (v) => Number(v) / 100);
      bindVal(ui.spread, `${slotId}Spread`, (v) => Number(v) / 100);
    }

    bindVal(this.els.cmSpawnLayout, 'spawnLayout');
    bindVal(this.els.cmTurnTime, 'turnDuration', Number);
    bindVal(this.els.cmRetreatTime, 'retreatDuration', Number);
    bindVal(this.els.cmMaxWind, 'maxWind', Number);
    bindVal(this.els.cmGravity, 'gravityScale', (v) => Number(v) / 100);
    bindVal(this.els.cmKnockback, 'knockbackScale', (v) => Number(v) / 100);
    bindVal(this.els.cmCrater, 'craterScale', (v) => Number(v) / 100);
    bindVal(this.els.cmFallDmg, 'fallDamageScale', (v) => Number(v) / 100);
    bindVal(this.els.cmMovement, 'movementScale', (v) => Number(v) / 100);
    bindVal(this.els.cmAmmoMode, 'ammoMode');
    bindVal(this.els.cmDayTurns, 'dayCycleTurns', Number);
    bindVal(this.els.cmStartTime, 'startDayPhase', Number);
    bindVal(this.els.cmSuddenDeath, 'suddenDeathTurn', Number);

    this.els.btnReset?.addEventListener('click', () => {
      this.draft = matchConfigStore.resetDefaults();
      teamStore.setTeamCount(this.draft.teamCount);
      this.syncUI();
    });

    this.els.btnSave?.addEventListener('click', () => {
      this.draft = matchConfigStore.updateRules(this.draft);
      teamStore.setTeamCount(this.draft.teamCount);
      this.closeModal();
    });

    this.els.btnLaunch?.addEventListener('click', () => {
      this.els.btnLaunch.blur();
      const saved = matchConfigStore.updateRules(this.draft);
      teamStore.setTeamCount(saved.teamCount);
      this.els.modal?.classList.add('hidden');
      this.nav.enterBattleView();
      this.scene.startMatch({ rules: saved, isCustomMode: true });
    });
  }

  hideModal() {
    this.els.modal?.classList.add('hidden');
  }

  openModal(customLevelIdOverride = null) {
    const rules = matchConfigStore.getRules();
    const matchup = teamStore.getMatchup();
    const patch = { ...rules, teamCount: matchup.teamCount };
    if (customLevelIdOverride) {
      patch.customLevelId = customLevelIdOverride;
    }
    this.draft = normalizeMatchRules(patch);
    this.nav.hideTitleModal();
    this.els.modal?.classList.remove('hidden');
    this.refreshCustomLevelDropdown();
    this.syncUI();
  }

  closeModal() {
    this.els.modal?.classList.add('hidden');
    this.nav.refreshMatchupSelectors();
    this.nav.showTitleModal();
  }

  refreshCustomLevelDropdown() {
    if (!this.els.cmCustomLevel) return;
    const levels = customLevelStore.getAll();
    const curCm = this.draft?.customLevelId || '';
    this.els.cmCustomLevel.innerHTML =
      '<option value="">Procedural Map (Use Archetype Below)</option>' +
      levels
        .map((l) => `<option value="${l.id}">Custom: ${escapeHtml(l.name)}</option>`)
        .join('');
    this.els.cmCustomLevel.value = levels.some((l) => l.id === curCm) ? curCm : '';
  }

  syncUI() {
    const r = this.draft;
    if (this.els.cmCustomLevel) {
      this.refreshCustomLevelDropdown();
      const usingCustom = !!r.customLevelId && !!customLevelStore.getById(r.customLevelId);
      this.els.cmCustomLevel.value = usingCustom ? r.customLevelId : '';
      this.els.cmArchetype.disabled = usingCustom;
      this.els.cmMapSize.disabled = usingCustom;
      this.els.cmBiomeMix.disabled = usingCustom;
    }
    this.els.cmTheme.value = r.themeId;
    if (this.els.cmBiomeMix) this.els.cmBiomeMix.value = r.biomeMix || 'mixed';
    this.els.cmMapSize.value = r.mapSize;
    this.els.cmArchetype.value = r.terrainArchetype;

    this.els.cmTerrainPct.value = String(r.terrainPct);
    this.els.cmWaterPct.value = String(r.waterPct);
    this.els.cmTerrainLbl.textContent = `${r.terrainPct}%`;
    this.els.cmWaterLbl.textContent = `${r.waterPct}%`;
    this.els.cmTerrainPctVal.textContent = `${r.terrainPct}%`;
    this.els.cmWaterPctVal.textContent = `${r.waterPct}%`;
    this.els.cmEmptyPctVal.textContent = `${r.emptySpacePct}%`;
    this.els.cmBarTerrain.style.width = `${r.terrainPct}%`;
    this.els.cmBarWater.style.width = `${r.waterPct}%`;
    this.els.cmBarEmpty.style.width = `${r.emptySpacePct}%`;

    const teamCount = r.teamCount || 2;
    const allTeams = teamStore.getAllTeams();
    const matchup = teamStore.getMatchup();
    if (this.els.cmTeamCount) this.els.cmTeamCount.value = String(teamCount);
    TEAM_SLOT_IDS.forEach((slotId, idx) => {
      const ui = this.els.cmTeamSlots[slotId];
      if (!ui) return;
      ui.box?.classList.toggle('hidden', idx >= teamCount);
      if (ui.team) {
        const curTeam = matchup.slotTeams[slotId];
        ui.team.innerHTML = allTeams
          .map(
            (t) =>
              `<option value="${t.id}" ${t.id === curTeam?.id ? 'selected' : ''}>${escapeHtml(t.name)} (${formatTeamRole(t)})</option>`
          )
          .join('');
      }
      if (ui.control) {
        ui.control.value = r[`${slotId}Control`] || 'team';
      }
      const cnt = r[`${slotId}CharacterCount`] ?? 4;
      const hp = r[`${slotId}StartHp`] ?? 100;
      const dmgPct = Math.round((r[`${slotId}DamageScale`] ?? 1.0) * 100);
      const spreadPct = Math.round((r[`${slotId}Spread`] ?? 0.85) * 100);
      ui.count.value = String(cnt);
      ui.countVal.textContent = `${cnt}`;
      ui.hp.value = String(hp);
      ui.hpVal.textContent = `${hp} HP`;
      ui.dmg.value = String(dmgPct);
      ui.dmgVal.textContent = `${dmgPct}%`;
      ui.spread.value = String(spreadPct);
      ui.spreadVal.textContent = `${spreadPct}%`;
    });

    const allAi = isAllAiMatchup(r, matchup.slotTeams);
    this.els.btnCmAiDemo?.classList.toggle('active', allAi);
    if (this.els.btnLaunch) {
      this.els.btnLaunch.textContent = allAi ? 'Watch Custom AI vs AI' : 'Launch Custom Match';
    }
    this.els.cmSpawnLayout.value = r.spawnLayout;

    this.els.cmTurnTime.value = String(r.turnDuration);
    this.els.cmTurnTimeVal.textContent = `${r.turnDuration}s`;
    this.els.cmRetreatTime.value = String(r.retreatDuration);
    this.els.cmRetreatTimeVal.textContent =
      r.retreatDuration <= 0 ? '0s (None)' : `${r.retreatDuration.toFixed(1)}s`;
    this.els.cmMaxWind.value = String(r.maxWind);
    this.els.cmMaxWindVal.textContent = r.maxWind === 0 ? '0 (Calm)' : `${r.maxWind}`;

    this.els.cmGravity.value = String(Math.round(r.gravityScale * 100));
    this.els.cmGravityVal.textContent = `${Math.round(r.gravityScale * 100)}%`;
    this.els.cmKnockback.value = String(Math.round(r.knockbackScale * 100));
    this.els.cmKnockbackVal.textContent = `${Math.round(r.knockbackScale * 100)}%`;
    this.els.cmCrater.value = String(Math.round(r.craterScale * 100));
    this.els.cmCraterVal.textContent = `${Math.round(r.craterScale * 100)}%`;
    this.els.cmFallDmg.value = String(Math.round(r.fallDamageScale * 100));
    this.els.cmFallDmgVal.textContent =
      r.fallDamageScale <= 0 ? 'Off (0%)' : `${Math.round(r.fallDamageScale * 100)}%`;
    this.els.cmMovement.value = String(Math.round(r.movementScale * 100));
    this.els.cmMovementVal.textContent = `${Math.round(r.movementScale * 100)}%`;
    this.els.cmAmmoMode.value = r.ammoMode;

    this.els.cmDayTurns.value = String(r.dayCycleTurns);
    this.els.cmDayTurnsVal.textContent =
      r.dayCycleTurns === 0 ? 'Frozen' : `${r.dayCycleTurns} Turns`;
    const closestTime = START_TIME_OPTIONS.reduce((best, opt) =>
      Math.abs(opt.phase - r.startDayPhase) < Math.abs(best.phase - r.startDayPhase) ? opt : best
    );
    this.els.cmStartTime.value = String(closestTime.phase);

    this.els.cmSuddenDeath.value = String(r.suddenDeathTurn);
    this.els.cmSuddenDeathVal.textContent =
      r.suddenDeathTurn === 0 ? 'Off' : `Turn ${r.suddenDeathTurn}+`;
  }
}
