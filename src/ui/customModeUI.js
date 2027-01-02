'use strict';

import { TEAM_SLOT_IDS } from '../game/constants.js';
import { teamStore } from '../game/teamStore.js';
import {
  MAP_SIZE_PRESETS,
  TERRAIN_ARCHETYPE_OPTIONS,
  START_TIME_OPTIONS,
  CUSTOM_MODE_PRESETS,
  SLOT_CONTROL_OPTIONS,
  DEFAULT_SLOT_CONTROLS,
  normalizeMatchRules,
  isAllAiMatchup,
  matchConfigStore,
} from '../game/matchConfig.js';
import { customLevelStore } from '../game/customLevelStore.js';
import { BIOME_MIX_OPTIONS } from '../game/biomes.js';
import { escapeHtml, byIds, populateSelect, TEAM_SLOT_META, mountCustomModeControls } from './uiUtils.js';

/**
 * Full-Custom Game Mode Configurator Modal UI.
 */
export class CustomModeUI {
  constructor(scene, nav) {
    this.scene = scene;
    this.nav = nav;
    this.draft = matchConfigStore.getRules();

    mountCustomModeControls();
    const cmTeamSlots = {};
    for (const m of TEAM_SLOT_META) {
      cmTeamSlots[m.id] = byIds({
        box: `cm-sub-${m.id}`, team: `cm-${m.lo}-team`, control: `cm-${m.lo}-control`,
        count: `cm-${m.lo}-count`, countVal: `cm-${m.lo}-count-val`, hp: `cm-${m.lo}-hp`, hpVal: `cm-${m.lo}-hp-val`,
        dmg: `cm-${m.lo}-dmg`, dmgVal: `cm-${m.lo}-dmg-val`, spread: `cm-${m.lo}-spread`, spreadVal: `cm-${m.lo}-spread-val`,
      });
    }
    this.els = {
      ...byIds({
        modal: 'custom-modal', btnOpen: 'btn-open-custom', btnClose: 'btn-close-custom',
        presetsBar: 'custom-presets-bar', cmCustomLevel: 'cm-custom-level', btnCmOpenEditor: 'btn-cm-open-editor',
        cmTheme: 'cm-theme', cmBiomeMix: 'cm-biome-mix', cmMapSize: 'cm-map-size', cmArchetype: 'cm-archetype',
        cmTerrainPct: 'cm-terrain-pct', cmWaterPct: 'cm-water-pct', cmTerrainLbl: 'cm-terrain-lbl',
        cmWaterLbl: 'cm-water-lbl', cmTerrainPctVal: 'cm-terrain-pct-val', cmWaterPctVal: 'cm-water-pct-val',
        cmEmptyPctVal: 'cm-empty-pct-val', cmBarTerrain: 'cm-bar-terrain', cmBarWater: 'cm-bar-water',
        cmBarEmpty: 'cm-bar-empty', cmTeamCount: 'cm-team-count', btnCmAiDemo: 'btn-cm-ai-demo',
        cmSpawnLayout: 'cm-spawn-layout', cmTargetScore: 'cm-target-score', cmTargetScoreVal: 'cm-target-score-val',
        cmFlagReturn: 'cm-flag-return', cmFlagReturnVal: 'cm-flag-return-val',
        cmCooldownScale: 'cm-cooldown-scale', cmCooldownScaleVal: 'cm-cooldown-scale-val', cmMaxWind: 'cm-max-wind',
        cmMaxWindVal: 'cm-max-wind-val', cmGravity: 'cm-gravity', cmGravityVal: 'cm-gravity-val',
        cmKnockback: 'cm-knockback', cmKnockbackVal: 'cm-knockback-val', cmCrater: 'cm-crater',
        cmCraterVal: 'cm-crater-val', cmFallDmg: 'cm-fall-dmg', cmFallDmgVal: 'cm-fall-dmg-val',
        cmMovement: 'cm-movement', cmMovementVal: 'cm-movement-val', cmAmmoMode: 'cm-ammo-mode',
        cmDayTurns: 'cm-day-turns', cmDayTurnsVal: 'cm-day-turns-val', cmStartTime: 'cm-start-time',
        btnReset: 'btn-cm-reset', btnSave: 'btn-cm-save', btnLaunch: 'btn-cm-launch',
      }),
      cmTeamSlots,
    };

    this._populateDropdowns();
    this._bindEvents();
  }

  _populateDropdowns() {
    populateSelect(this.els.cmMapSize, Object.values(MAP_SIZE_PRESETS));
    populateSelect(this.els.cmBiomeMix, BIOME_MIX_OPTIONS);
    populateSelect(this.els.cmArchetype, TERRAIN_ARCHETYPE_OPTIONS);
    populateSelect(this.els.cmStartTime, START_TIME_OPTIONS, 'phase');
    if (this.els.presetsBar) {
      this.els.presetsBar.innerHTML =
        '<span class="theme-picker-label">Quick Presets:</span>' +
        CUSTOM_MODE_PRESETS.map((p) => `<button type="button" class="theme-pill" data-preset="${p.id}">${p.label}</button>`).join('');
    }
    for (const slotId of TEAM_SLOT_IDS) populateSelect(this.els.cmTeamSlots[slotId]?.control, SLOT_CONTROL_OPTIONS);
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
      const currentlyAllAi = isAllAiMatchup(this.draft);
      const patch = {};
      if (currentlyAllAi) {
        for (const slotId of TEAM_SLOT_IDS) {
          patch[`${slotId}Control`] = DEFAULT_SLOT_CONTROLS[slotId];
        }
      } else {
        const defaultCpuSkills = ['cpu_hard', 'cpu_medium', 'cpu_hard', 'cpu_easy'];
        TEAM_SLOT_IDS.forEach((slotId, idx) => {
          const cur = this.draft[`${slotId}Control`];
          patch[`${slotId}Control`] = cur && cur.startsWith('cpu_') ? cur : defaultCpuSkills[idx];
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
    bindVal(this.els.cmTargetScore, 'targetScore', Number);
    bindVal(this.els.cmFlagReturn, 'flagReturnTime', Number);
    bindVal(this.els.cmCooldownScale, 'cooldownScale', (v) => Number(v) / 100);
    bindVal(this.els.cmMaxWind, 'maxWind', Number);
    bindVal(this.els.cmGravity, 'gravityScale', (v) => Number(v) / 100);
    bindVal(this.els.cmKnockback, 'knockbackScale', (v) => Number(v) / 100);
    bindVal(this.els.cmCrater, 'craterScale', (v) => Number(v) / 100);
    bindVal(this.els.cmFallDmg, 'fallDamageScale', (v) => Number(v) / 100);
    bindVal(this.els.cmMovement, 'movementScale', (v) => Number(v) / 100);
    bindVal(this.els.cmAmmoMode, 'ammoMode');
    bindVal(this.els.cmDayTurns, 'dayCycleTurns', Number);
    bindVal(this.els.cmStartTime, 'startDayPhase', Number);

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
              `<option value="${t.id}" ${t.id === curTeam?.id ? 'selected' : ''}>${escapeHtml(t.name)}</option>`
          )
          .join('');
      }
      if (ui.control) {
        ui.control.value = r[`${slotId}Control`] || DEFAULT_SLOT_CONTROLS[slotId];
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

    const allAi = isAllAiMatchup(r);
    this.els.btnCmAiDemo?.classList.toggle('active', allAi);
    if (this.els.btnLaunch) {
      this.els.btnLaunch.textContent = allAi ? 'Watch Custom AI vs AI' : 'Launch Custom Match';
    }
    this.els.cmSpawnLayout.value = r.spawnLayout;

    if (this.els.cmTargetScore) {
      this.els.cmTargetScore.value = String(r.targetScore ?? 3);
      this.els.cmTargetScoreVal.textContent = `${r.targetScore ?? 3} Flags`;
    }
    if (this.els.cmFlagReturn) {
      this.els.cmFlagReturn.value = String(r.flagReturnTime ?? 15);
      this.els.cmFlagReturnVal.textContent = `${r.flagReturnTime ?? 15}s`;
    }
    if (this.els.cmCooldownScale) {
      const cdPct = Math.round((r.cooldownScale ?? 1.0) * 100);
      this.els.cmCooldownScale.value = String(cdPct);
      this.els.cmCooldownScaleVal.textContent = `${cdPct}%`;
    }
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
  }
}
