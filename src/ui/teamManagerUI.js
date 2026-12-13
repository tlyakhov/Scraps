'use strict';

import { ACCESSORY_CATALOG, getDefaultAccessories } from '../art/accessories.js';
import { modularAssets } from '../art/modularAssetLoader.js';
import { renderCharacterPreviewCanvas } from '../art/characterRenderer.js';
import { ALL_SPECIES_IDS, SPECIES_CONFIG, TEAM_SLOT_IDS } from '../game/constants.js';
import { teamStore, WEAPON_DISPLAY_NAMES } from '../game/teamStore.js';
import {
  matchConfigStore,
  SLOT_CONTROL_OPTIONS,
  resolveSlotControl,
  isAllAiMatchup,
} from '../game/matchConfig.js';
import { characterVoices } from '../audio/characterVoices.js';
import {
  DIFFICULTY_LABELS,
  formatTeamRole,
  pickRandomItem,
  escapeHtml,
  populateAccessorySelect,
} from './uiUtils.js';

const RANDOM_TEAM_NAMES = Object.freeze([
  'Paper Tigers',
  'Origami Outlaws',
  'Kraft Commandos',
  'Scrapyard Scouts',
  'Cardstock Crew',
  'Folded Furies',
  'Scissors Squad',
  'Pinwheel Pirates',
  'Confetti Raiders',
  'Postcard Patrol',
]);

const RANDOM_CHARACTER_NAMES = Object.freeze([
  'Biscuit', 'Pebble', 'Yuzu', 'Miso', 'Clover', 'Tofu', 'Walnut',
  'Noodle', 'Stilts', 'Acacia', 'Twig', 'Sunny', 'Waffles', 'Barker',
  'Peanut', 'Pickles', 'Scout', 'Mochi', 'Socks', 'Nori', 'Matcha',
  'Mango', 'Dozy', 'Zigzag', 'Rolly', 'Rusty', 'Barnaby', 'Pepper',
]);

/**
 * Standard Deathmatch Setup Submenu & Team Manager / Scrap Wardrobe Modal UI.
 */
export class TeamManagerUI {
  constructor(scene, nav) {
    this.scene = scene;
    this.nav = nav;

    this.selectedTheme = 'random';
    this.editingTeamId = null;
    this.editingCharacterSlot = 0;
    this.draftCharacters = [];
    this._draftType = 'human';
    this._draftSkill = 'medium';
    this.returnTarget = 'title';

    this.els = {
      deathmatchModal: document.getElementById('deathmatch-modal'),
      teamsModal: document.getElementById('teams-modal'),
      teamCountPicker: document.getElementById('team-count-picker'),
      btnDmAiDemo: document.getElementById('btn-dm-ai-demo'),
      matchupGrid: document.getElementById('matchup-grid'),
      matchupSlots: {
        teamA: {
          box: document.getElementById('setup-box-teamA'),
          select: document.getElementById('select-team-a'),
          control: document.getElementById('select-teama-control'),
          count: document.getElementById('select-teama-count'),
          record: document.getElementById('teama-record'),
          summary: document.getElementById('teama-summary'),
        },
        teamB: {
          box: document.getElementById('setup-box-teamB'),
          select: document.getElementById('select-team-b'),
          control: document.getElementById('select-teamb-control'),
          count: document.getElementById('select-teamb-count'),
          record: document.getElementById('teamb-record'),
          summary: document.getElementById('teamb-summary'),
        },
        teamC: {
          box: document.getElementById('setup-box-teamC'),
          select: document.getElementById('select-team-c'),
          control: document.getElementById('select-teamc-control'),
          count: document.getElementById('select-teamc-count'),
          record: document.getElementById('teamc-record'),
          summary: document.getElementById('teamc-summary'),
        },
        teamD: {
          box: document.getElementById('setup-box-teamD'),
          select: document.getElementById('select-team-d'),
          control: document.getElementById('select-teamd-control'),
          count: document.getElementById('select-teamd-count'),
          record: document.getElementById('teamd-record'),
          summary: document.getElementById('teamd-summary'),
        },
      },
      themePicker: document.getElementById('theme-picker'),
      btnOpenDeathmatch: document.getElementById('btn-open-deathmatch'),
      btnCloseDeathmatch: document.getElementById('btn-close-deathmatch'),
      btnDmTeams: document.getElementById('btn-dm-teams'),
      btnStart: document.getElementById('btn-start-match'),
      btnManageTeams: document.getElementById('btn-manage-teams'),
      btnGameoverTeams: document.getElementById('btn-gameover-teams'),
      btnCloseTeams: document.getElementById('btn-close-teams'),
      btnCreateTeam: document.getElementById('btn-create-team'),
      tmTeamList: document.getElementById('tm-team-list'),
      tmNameInput: document.getElementById('tm-name-input'),
      tmTypeGroup: document.getElementById('tm-type-group'),
      tmSkillRow: document.getElementById('tm-skill-row'),
      tmSkillGroup: document.getElementById('tm-skill-group'),
      tmCharacterTabs: document.getElementById('tm-character-tabs'),
      characterPreviewCanvas: document.getElementById('character-preview-canvas'),
      characterPreviewWeapons: document.getElementById('character-preview-weapons'),
      tmCharacterName: document.getElementById('tm-character-name'),
      tmCharacterSpecies: document.getElementById('tm-character-species'),
      tmAccHat: document.getElementById('tm-acc-hat'),
      tmAccOutfit: document.getElementById('tm-acc-outfit'),
      tmAccNeckwear: document.getElementById('tm-acc-neckwear'),
      tmAccExtra: document.getElementById('tm-acc-extra'),
      btnTmRandomize: document.getElementById('btn-tm-randomize'),
      btnTmRandLook: document.getElementById('btn-tm-rand-look'),
      btnTmSave: document.getElementById('btn-tm-save'),
      tmSaveStatus: document.getElementById('tm-save-status'),
      btnTmDelete: document.getElementById('btn-tm-delete'),
      btnTmResetStats: document.getElementById('btn-tm-reset-stats'),
      tmStatWins: document.getElementById('tm-stat-wins'),
      tmStatLosses: document.getElementById('tm-stat-losses'),
      tmStatKills: document.getElementById('tm-stat-kills'),
      tmStatDrowns: document.getElementById('tm-stat-drowns'),
      tmWeaponKillsList: document.getElementById('tm-weapon-kills-list'),
    };

    this._populateDropdowns();
    this.renderMatchupSelectors();
    this._bindEvents();
  }

  _populateDropdowns() {
    const countOpts = Array.from({ length: 8 }, (_, i) => {
      const n = i + 1;
      return `<option value="${n}">${n} ${n === 1 ? 'Scrap' : 'Scraps'}</option>`;
    }).join('');
    const ctrlOpts = SLOT_CONTROL_OPTIONS.map(
      (o) => `<option value="${o.id}">${o.label}</option>`
    ).join('');
    for (const slotId of TEAM_SLOT_IDS) {
      const sel = this.els.matchupSlots[slotId]?.count;
      if (sel) sel.innerHTML = countOpts;
      const ctrlSel = this.els.matchupSlots[slotId]?.control;
      if (ctrlSel) ctrlSel.innerHTML = ctrlOpts;
    }

    if (this.els.tmCharacterSpecies) {
      this.els.tmCharacterSpecies.innerHTML = ALL_SPECIES_IDS.map(
        (id) => `<option value="${id}">${SPECIES_CONFIG[id].label}</option>`
      ).join('');
    }
    populateAccessorySelect(this.els.tmAccHat, ACCESSORY_CATALOG.hat);
    populateAccessorySelect(this.els.tmAccOutfit, ACCESSORY_CATALOG.outfit);
    populateAccessorySelect(this.els.tmAccNeckwear, ACCESSORY_CATALOG.neckwear);
    populateAccessorySelect(this.els.tmAccExtra, ACCESSORY_CATALOG.extra);
  }

  _bindEvents() {
    this.els.teamCountPicker?.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-team-count]');
      if (!btn) return;
      const count = Number(btn.dataset.teamCount) || 2;
      teamStore.setTeamCount(count);
      matchConfigStore.updateRules({ teamCount: count });
      this.renderMatchupSelectors();
    });

    this.els.btnDmAiDemo?.addEventListener('click', () => {
      const matchup = teamStore.getMatchup();
      const rules = matchConfigStore.getRules();
      const currentlyAllAi = isAllAiMatchup({ ...rules, teamCount: matchup.teamCount }, matchup.slotTeams);
      const patch = {};
      if (currentlyAllAi) {
        for (const slotId of TEAM_SLOT_IDS) {
          patch[`${slotId}Control`] = 'team';
        }
      } else {
        const defaultCpuSkills = ['cpu_hard', 'cpu_medium', 'cpu_hard', 'cpu_easy'];
        TEAM_SLOT_IDS.forEach((slotId, idx) => {
          const team = matchup.slotTeams[slotId];
          const isAlreadyCpu = team?.type === 'cpu';
          patch[`${slotId}Control`] = isAlreadyCpu ? 'team' : defaultCpuSkills[idx];
        });
      }
      matchConfigStore.updateRules(patch);
      this.renderMatchupSelectors();
    });

    for (const slotId of TEAM_SLOT_IDS) {
      const ui = this.els.matchupSlots[slotId];
      ui?.select?.addEventListener('change', () => {
        teamStore.setSlotTeam(slotId, ui.select.value);
        this.renderMatchupSelectors();
      });
      ui?.control?.addEventListener('change', () => {
        matchConfigStore.updateRules({ [`${slotId}Control`]: ui.control.value });
        this.renderMatchupSelectors();
      });
      ui?.count?.addEventListener('change', () => {
        matchConfigStore.updateRules({ [`${slotId}CharacterCount`]: Number(ui.count.value) || 4 });
        this.renderMatchupSelectors();
      });
    }

    this.els.themePicker?.addEventListener('click', (e) => {
      const btn = e.target.closest('.theme-pill');
      if (!btn) return;
      this.selectedTheme = btn.dataset.theme;
      for (const pill of this.els.themePicker.querySelectorAll('.theme-pill')) {
        pill.classList.toggle('active', pill === btn);
      }
    });

    this.els.btnOpenDeathmatch?.addEventListener('click', () => this.openDeathmatchModal());
    this.els.btnCloseDeathmatch?.addEventListener('click', () => this.closeDeathmatchModal());
    this.els.btnDmTeams?.addEventListener('click', () => this.openTeamManager('deathmatch'));
    this.els.btnManageTeams?.addEventListener('click', () => this.openTeamManager('title'));
    this.els.btnGameoverTeams?.addEventListener('click', () => this.openTeamManager('gameover'));
    this.els.btnCloseTeams?.addEventListener('click', () => this.closeTeamManager());

    this.els.btnStart?.addEventListener('click', () => {
      this.els.btnStart.blur();
      this.hideModals();
      this.nav.enterBattleView();
      const rules = matchConfigStore.getRules();
      const matchup = teamStore.getMatchup();
      this.scene.startMatch({
        themeId: this.selectedTheme,
        teamCount: matchup.teamCount,
        teamAControl: rules.teamAControl,
        teamBControl: rules.teamBControl,
        teamCControl: rules.teamCControl,
        teamDControl: rules.teamDControl,
        teamACharacterCount: rules.teamACharacterCount,
        teamBCharacterCount: rules.teamBCharacterCount,
        teamCCharacterCount: rules.teamCCharacterCount,
        teamDCharacterCount: rules.teamDCharacterCount,
        isCustomMode: false,
      });
    });

    this.els.btnCreateTeam?.addEventListener('click', () => {
      const created = teamStore.createTeam({
        name: pickRandomItem(RANDOM_TEAM_NAMES),
        type: 'human',
        aiSkill: 'medium',
      });
      this.editingCharacterSlot = 0;
      this._loadDraftForTeam(created.id);
      this.els.tmSaveStatus.textContent = 'New team created!';
      this._renderTeamManager();
      this.els.tmNameInput.focus();
      this.els.tmNameInput.select();
    });

    this.els.tmTypeGroup?.addEventListener('click', (e) => {
      const btn = e.target.closest('.choice-pill');
      if (!btn) return;
      this._setEditorType(btn.dataset.type);
    });

    this.els.tmSkillGroup?.addEventListener('click', (e) => {
      const btn = e.target.closest('.choice-pill');
      if (!btn) return;
      this._setEditorSkill(btn.dataset.skill);
    });

    this.els.tmCharacterTabs?.addEventListener('click', (e) => {
      const tab = e.target.closest('.character-tab');
      if (!tab) return;
      this.editingCharacterSlot = Number(tab.dataset.slot) || 0;
      this._renderCharacterSlotEditor();
    });

    this.els.tmCharacterName?.addEventListener('input', () => {
      const character = this.draftCharacters[this.editingCharacterSlot];
      if (!character) return;
      character.name = this.els.tmCharacterName.value.trim() || SPECIES_CONFIG[character.species].defaultName;
      const activeTab = this.els.tmCharacterTabs.querySelector(`.character-tab[data-slot="${this.editingCharacterSlot}"]`);
      if (activeTab) activeTab.textContent = character.name;
    });

    this.els.tmCharacterSpecies?.addEventListener('change', () => {
      const character = this.draftCharacters[this.editingCharacterSlot];
      if (!character) return;
      const nextSpecies = this.els.tmCharacterSpecies.value;
      const prevDefault = SPECIES_CONFIG[character.species]?.defaultName;
      character.species = nextSpecies;
      if (!character.name || character.name === prevDefault) {
        character.name = SPECIES_CONFIG[nextSpecies].defaultName;
      }
      characterVoices.play(nextSpecies, 'turnStart', { force: true });
      this._renderCharacterSlotEditor();
    });

    const bindAccessory = (el, slotKey) => {
      el?.addEventListener('change', () => {
        const character = this.draftCharacters[this.editingCharacterSlot];
        if (!character) return;
        character.accessories[slotKey] = el.value;
        this._renderCharacterSlotEditor();
      });
    };
    bindAccessory(this.els.tmAccHat, 'hat');
    bindAccessory(this.els.tmAccOutfit, 'outfit');
    bindAccessory(this.els.tmAccNeckwear, 'neckwear');
    bindAccessory(this.els.tmAccExtra, 'extra');

    this.els.btnTmRandLook?.addEventListener('click', () => {
      const character = this.draftCharacters[this.editingCharacterSlot];
      if (!character) return;
      character.species = pickRandomItem(ALL_SPECIES_IDS);
      character.name = pickRandomItem(RANDOM_CHARACTER_NAMES);
      character.accessories = {
        hat: pickRandomItem(ACCESSORY_CATALOG.hat).id,
        outfit: pickRandomItem(ACCESSORY_CATALOG.outfit).id,
        neckwear: pickRandomItem(ACCESSORY_CATALOG.neckwear).id,
        extra: pickRandomItem(ACCESSORY_CATALOG.extra).id,
      };
      this._renderCharacterSlotEditor();
    });

    this.els.btnTmRandomize?.addEventListener('click', () => {
      this.els.tmNameInput.value = pickRandomItem(RANDOM_TEAM_NAMES);
      const speciesShuffle = [...ALL_SPECIES_IDS].sort(() => Math.random() - 0.5).slice(0, 4);
      this.draftCharacters = speciesShuffle.map((sp) => ({
        species: sp,
        name: pickRandomItem(RANDOM_CHARACTER_NAMES),
        accessories: {
          ...getDefaultAccessories(sp),
          hat: pickRandomItem(ACCESSORY_CATALOG.hat).id,
          outfit: Math.random() < 0.65 ? pickRandomItem(ACCESSORY_CATALOG.outfit).id : 'none',
        },
      }));
      this._renderCharacterSlotEditor();
    });

    this.els.btnTmSave?.addEventListener('click', () => {
      if (!this.editingTeamId) return;
      teamStore.updateTeam(this.editingTeamId, {
        name: this.els.tmNameInput.value.trim() || 'Paper Squad',
        type: this._draftType,
        aiSkill: this._draftSkill,
        characters: this.draftCharacters,
      });
      this.els.tmSaveStatus.textContent = 'Saved!';
      this._loadDraftForTeam(this.editingTeamId);
      this._renderTeamManager();
      this.renderMatchupSelectors();
    });

    this.els.btnTmDelete?.addEventListener('click', () => {
      if (!this.editingTeamId) return;
      if (teamStore.deleteTeam(this.editingTeamId)) {
        this.editingCharacterSlot = 0;
        this._loadDraftForTeam(teamStore.getAllTeams()[0]?.id);
        this.els.tmSaveStatus.textContent = 'Team deleted.';
        this._renderTeamManager();
        this.renderMatchupSelectors();
      }
    });

    this.els.btnTmResetStats?.addEventListener('click', () => {
      if (!this.editingTeamId) return;
      teamStore.resetTeamStats(this.editingTeamId);
      this.els.tmSaveStatus.textContent = 'Stats cleared.';
      this._renderTeamManager();
      this.renderMatchupSelectors();
    });
  }

  hideModals() {
    this.els.deathmatchModal?.classList.add('hidden');
    this.els.teamsModal?.classList.add('hidden');
  }

  openDeathmatchModal() {
    this.nav.hideTitleModal();
    this.els.teamsModal?.classList.add('hidden');
    this.els.deathmatchModal?.classList.remove('hidden');
    this.renderMatchupSelectors();
  }

  closeDeathmatchModal() {
    this.els.deathmatchModal?.classList.add('hidden');
    this.nav.showTitleModal();
  }

  openTeamManager(returnTarget = 'title') {
    this.returnTarget = returnTarget;
    characterVoices.preloadAll();
    this.nav.hideOverlaysForModal();
    this.els.deathmatchModal?.classList.add('hidden');
    this.els.teamsModal?.classList.remove('hidden');

    const teams = teamStore.getAllTeams();
    if (!this.editingTeamId || !teamStore.getTeamById(this.editingTeamId)) {
      this.editingTeamId = teams[0]?.id || null;
    }
    this.editingCharacterSlot = 0;
    this._loadDraftForTeam(this.editingTeamId);
    this._renderTeamManager();
  }

  closeTeamManager() {
    this.els.teamsModal?.classList.add('hidden');
    this.renderMatchupSelectors();
    switch (this.returnTarget) {
      case 'gameover':
        this.nav.showGameOverModal();
        break;
      case 'deathmatch':
        this.els.deathmatchModal?.classList.remove('hidden');
        break;
      default:
        this.nav.showTitleModal();
        break;
    }
  }

  renderMatchupSelectors() {
    const teams = teamStore.getAllTeams();
    const matchup = teamStore.getMatchup();
    const rules = matchConfigStore.getRules();
    const teamCount = matchup.teamCount || 2;

    if (this.els.teamCountPicker) {
      for (const btn of this.els.teamCountPicker.querySelectorAll('[data-team-count]')) {
        btn.classList.toggle('active', Number(btn.dataset.teamCount) === teamCount);
      }
    }
    this.els.matchupGrid?.classList.toggle('multi-team', teamCount > 2);

    const fillSelect = (sel, selectedId) => {
      if (!sel) return;
      sel.innerHTML = '';
      for (const t of teams) {
        const opt = document.createElement('option');
        opt.value = t.id;
        opt.textContent = `${t.name} (${formatTeamRole(t)})`;
        if (t.id === selectedId) opt.selected = true;
        sel.appendChild(opt);
      }
    };

    const fmtSquad = (t, count, controlMode) => {
      const resolved = resolveSlotControl(t, controlMode);
      const baseNames = t.characters
        .slice(0, Math.min(4, count))
        .map((s) => SPECIES_CONFIG[s.species]?.label || s.species);
      const extra = count > 4 ? ` +${count - 4} recruits` : '';
      return `${formatTeamRole(resolved)} • ${baseNames.join(', ')}${extra}`;
    };

    TEAM_SLOT_IDS.forEach((slotId, idx) => {
      const ui = this.els.matchupSlots[slotId];
      if (!ui) return;
      ui.box?.classList.toggle('hidden', idx >= teamCount);
      const team = matchup.slotTeams[slotId];
      if (!team) return;
      const countVal = rules[`${slotId}CharacterCount`] ?? 4;
      const ctrlVal = rules[`${slotId}Control`] || 'team';
      fillSelect(ui.select, team.id);
      if (ui.control) ui.control.value = ctrlVal;
      if (ui.count) ui.count.value = String(countVal);
      if (ui.record) ui.record.textContent = `${team.stats.wins}W – ${team.stats.losses}L`;
      if (ui.summary) ui.summary.textContent = fmtSquad(team, countVal, ctrlVal);
    });

    const allAi = isAllAiMatchup({ ...rules, teamCount }, matchup.slotTeams);
    this.els.btnDmAiDemo?.classList.toggle('active', allAi);
    if (this.els.btnStart) {
      this.els.btnStart.textContent = allAi ? 'Watch AI vs AI Match' : 'Start Deathmatch';
    }
  }

  _loadDraftForTeam(teamId) {
    const active = teamStore.getTeamById(teamId) || teamStore.getAllTeams()[0];
    if (!active) return;
    this.editingTeamId = active.id;
    this.draftCharacters = active.characters.map((s) => ({
      species: s.species,
      name: s.name,
      accessories: { ...s.accessories },
    }));
  }

  _renderTeamManager() {
    const teams = teamStore.getAllTeams();
    this.els.tmTeamList.innerHTML = '';

    for (const t of teams) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `tm-team-item ${t.id === this.editingTeamId ? 'selected' : ''}`;
      btn.innerHTML = `
        <span class="tm-item-name">${escapeHtml(t.name)}</span>
        <span class="tm-item-meta">
          <span>${formatTeamRole(t)}</span>
          <span>${t.stats.wins}W–${t.stats.losses}L</span>
        </span>
      `;
      btn.addEventListener('click', () => {
        this.editingCharacterSlot = 0;
        this._loadDraftForTeam(t.id);
        this.els.tmSaveStatus.textContent = '';
        this._renderTeamManager();
      });
      this.els.tmTeamList.appendChild(btn);
    }

    const active = teamStore.getTeamById(this.editingTeamId) || teams[0];
    if (!active) return;

    this.els.tmNameInput.value = active.name;
    this._setEditorType(active.type);
    this._setEditorSkill(active.aiSkill);
    this.els.btnTmDelete.disabled = teams.length <= 2;

    this._renderCharacterSlotEditor();

    const s = active.stats;
    this.els.tmStatWins.textContent = `${s.wins}`;
    this.els.tmStatLosses.textContent = `${s.losses}`;
    this.els.tmStatKills.textContent = `${s.totalKills}`;
    this.els.tmStatDrowns.textContent = `${s.drownKills}`;

    const chips = [];
    if (s.drownKills > 0) {
      chips.push(`<span class="kill-chip drown">Water Drowning: ${s.drownKills}</span>`);
    }
    const sortedWeapons = Object.entries(s.weaponKills || {}).sort((a, b) => b[1] - a[1]);
    for (const [wId, count] of sortedWeapons) {
      const wName = WEAPON_DISPLAY_NAMES[wId] || wId;
      chips.push(`<span class="kill-chip">${escapeHtml(wName)}: ${count}</span>`);
    }
    if (s.damageDealt > 0) {
      chips.push(`<span class="kill-chip">Career Damage: ${s.damageDealt}</span>`);
    }
    this.els.tmWeaponKillsList.innerHTML =
      chips.length > 0
        ? chips.join('')
        : '<span class="tm-empty-note">No eliminations recorded yet. Play a match to build this team’s scrapbook!</span>';
  }

  _renderCharacterSlotEditor() {
    const slot = this.editingCharacterSlot;
    const character = this.draftCharacters[slot];
    if (!character) return;

    const tabs = this.els.tmCharacterTabs.querySelectorAll('.character-tab');
    tabs.forEach((tab, idx) => {
      const m = this.draftCharacters[idx];
      tab.classList.toggle('active', idx === slot);
      tab.textContent = m ? `${m.name}` : `Scrap ${idx + 1}`;
    });

    this.els.tmCharacterName.value = character.name;
    this.els.tmCharacterSpecies.value = character.species;
    this.els.tmAccHat.value = character.accessories.hat || 'none';
    this.els.tmAccOutfit.value = character.accessories.outfit || 'none';
    this.els.tmAccNeckwear.value = character.accessories.neckwear || 'bandana';
    this.els.tmAccExtra.value = character.accessories.extra || 'none';

    const previewTeamId = this._draftType === 'cpu' ? 'teamB' : 'teamA';
    if (!modularAssets.loaded) {
      modularAssets.ensureLoaded().then(() => {
        if (!this.els.teamsModal.classList.contains('hidden')) {
          this._renderCharacterSlotEditor();
        }
      });
    } else {
      renderCharacterPreviewCanvas(
        this.els.characterPreviewCanvas,
        character.species,
        previewTeamId,
        character.accessories
      );
    }

    const spCfg = SPECIES_CONFIG[character.species];
    if (spCfg) {
      this.els.characterPreviewWeapons.textContent = spCfg.uniqueWeapons
        .map((w) => w.shortName)
        .join(' • ');
    }
  }

  _setEditorType(type) {
    this._draftType = type === 'cpu' ? 'cpu' : 'human';
    for (const pill of this.els.tmTypeGroup.querySelectorAll('.choice-pill')) {
      pill.classList.toggle('active', pill.dataset.type === this._draftType);
    }
    this.els.tmSkillRow.classList.toggle('hidden-row', this._draftType !== 'cpu');
    this._renderCharacterSlotEditor();
  }

  _setEditorSkill(skill) {
    this._draftSkill = DIFFICULTY_LABELS[skill] ? skill : 'medium';
    for (const pill of this.els.tmSkillGroup.querySelectorAll('.choice-pill')) {
      pill.classList.toggle('active', pill.dataset.skill === this._draftSkill);
    }
  }
}
