import { getWeaponIconSvg } from '../art/weaponArt.js';
import { ACCESSORY_CATALOG, getDefaultAccessories } from '../art/accessories.js';
import { modularAssets } from '../art/modularAssetLoader.js';
import { renderScrapPreviewCanvas, renderScrapAnimatedCanvas } from '../art/scrapRenderer.js';
import { ALL_SPECIES_IDS, SPECIES_CONFIG } from '../game/constants.js';
import { teamStore, WEAPON_DISPLAY_NAMES } from '../game/teamStore.js';
import { sfx } from '../audio/sfx.js';
import { scrapVoices, VOICE_EVENTS } from '../audio/scrapVoices.js';

const RANDOM_TEAM_NAMES = [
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
];

const RANDOM_SCRAP_NAMES = [
  'Biscuit', 'Pebble', 'Yuzu', 'Miso', 'Clover', 'Tofu', 'Walnut',
  'Noodle', 'Stilts', 'Acacia', 'Twig', 'Sunny', 'Waffles', 'Barker',
  'Peanut', 'Pickles', 'Scout', 'Mochi', 'Socks', 'Nori', 'Matcha',
  'Mango', 'Dozy', 'Zigzag', 'Rolly', 'Rusty', 'Barnaby', 'Pepper',
];

const DIFFICULTY_LABELS = {
  easy: 'Easy',
  medium: 'Medium',
  hard: 'Hard',
};

function formatTeamRole(team) {
  if (!team) return 'Human';
  return team.type === 'cpu' ? `CPU • ${DIFFICULTY_LABELS[team.aiSkill] || 'Medium'}` : 'Human';
}

function pickRand(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

export class PaperHUD {
  constructor(scene) {
    this.scene = scene;
    this.selectedTheme = 'random';
    this.pinwheelAngle = 0;
    this.currentWind = 0;
    this.bannerTimeout = null;
    this.lastRenderedWeaponKey = '';
    this.editingTeamId = null;
    this.editingScrapSlot = 0;
    this.draftScraps = [];
    this.teamsReturnTarget = 'title';

    this.els = {
      hudLayer: document.getElementById('hud-layer'),
      titleModal: document.getElementById('title-modal'),
      teamsModal: document.getElementById('teams-modal'),
      pauseModal: document.getElementById('pause-modal'),
      gameoverModal: document.getElementById('gameover-modal'),
      turnBanner: document.getElementById('turn-banner'),
      bannerTeam: document.getElementById('banner-team'),
      bannerName: document.getElementById('banner-name'),
      airstrikeHint: document.getElementById('airstrike-hint'),

      teamAPips: document.getElementById('teama-pips'),
      teamBPips: document.getElementById('teamb-pips'),
      hudTeamAName: document.getElementById('hud-teama-name'),
      hudTeamBName: document.getElementById('hud-teamb-name'),
      teamAHpFill: document.getElementById('teama-hp-fill'),
      teamBHpFill: document.getElementById('teamb-hp-fill'),

      timerCard: document.getElementById('timer-card'),
      timerLabel: document.getElementById('timer-label'),
      timerValue: document.getElementById('timer-value'),
      windPinwheel: document.getElementById('wind-pinwheel'),
      windLabel: document.getElementById('wind-label'),
      windFill: document.getElementById('wind-fill'),
      todCard: document.getElementById('tod-card'),
      todIcon: document.getElementById('tod-icon'),
      todLabel: document.getElementById('tod-label'),
      activeSpecies: document.getElementById('active-species'),
      activeName: document.getElementById('active-name'),
      weaponSlots: document.getElementById('weapon-slots'),
      weaponDesc: document.getElementById('weapon-desc'),

      selectTeamA: document.getElementById('select-team-a'),
      selectTeamB: document.getElementById('select-team-b'),
      teamARecord: document.getElementById('teama-record'),
      teamBRecord: document.getElementById('teamb-record'),
      teamASummary: document.getElementById('teama-summary'),
      teamBSummary: document.getElementById('teamb-summary'),
      themePicker: document.getElementById('theme-picker'),
      btnStart: document.getElementById('btn-start-match'),
      btnManageTeams: document.getElementById('btn-manage-teams'),
      btnOpenDebug: document.getElementById('btn-open-debug'),

      // Scrap Debug Showcase Modal
      debugModal: document.getElementById('debug-modal'),
      btnCloseDebug: document.getElementById('btn-close-debug'),
      dbgAnim: document.getElementById('dbg-anim'),
      dbgTeam: document.getElementById('dbg-team'),
      dbgHat: document.getElementById('dbg-hat'),
      dbgOutfit: document.getElementById('dbg-outfit'),
      dbgNeckwear: document.getElementById('dbg-neckwear'),
      dbgExtra: document.getElementById('dbg-extra'),
      dbgVoice: document.getElementById('dbg-voice'),
      btnDbgFlash: document.getElementById('btn-dbg-flash'),
      dbgShowHull: document.getElementById('dbg-show-hull'),
      debugSpeciesGrid: document.getElementById('debug-species-grid'),

      // Team Manager & Scrap Wardrobe
      btnCloseTeams: document.getElementById('btn-close-teams'),
      btnCreateTeam: document.getElementById('btn-create-team'),
      tmTeamList: document.getElementById('tm-team-list'),
      tmNameInput: document.getElementById('tm-name-input'),
      tmTypeGroup: document.getElementById('tm-type-group'),
      tmSkillRow: document.getElementById('tm-skill-row'),
      tmSkillGroup: document.getElementById('tm-skill-group'),
      tmScrapTabs: document.getElementById('tm-scrap-tabs'),
      scrapPreviewCanvas: document.getElementById('scrap-preview-canvas'),
      scrapPreviewWeapons: document.getElementById('scrap-preview-weapons'),
      tmScrapName: document.getElementById('tm-scrap-name'),
      tmScrapSpecies: document.getElementById('tm-scrap-species'),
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

      btnPause: document.getElementById('btn-pause'),
      btnResume: document.getElementById('btn-resume'),
      btnPauseNewMap: document.getElementById('btn-pause-newmap'),
      btnPauseTitle: document.getElementById('btn-pause-title'),
      btnSkip: document.getElementById('btn-skip'),
      btnMute: document.getElementById('btn-mute'),
      btnNewMap: document.getElementById('btn-newmap'),

      btnPlayAgain: document.getElementById('btn-play-again'),
      btnGameoverTeams: document.getElementById('btn-gameover-teams'),
      gameoverKicker: document.getElementById('gameover-kicker'),
      gameoverTitle: document.getElementById('gameover-title'),
      gameoverSub: document.getElementById('gameover-sub'),
      statTurns: document.getElementById('stat-turns'),
      statTeamADmg: document.getElementById('stat-teama-dmg'),
      statTeamALbl: document.getElementById('stat-teama-lbl'),
      statTeamBDmg: document.getElementById('stat-teamb-dmg'),
      statTeamBLbl: document.getElementById('stat-teamb-lbl'),
      gameoverKillsSummary: document.getElementById('gameover-kills-summary'),
    };

    this.debugRafId = null;
    this.debugStartTime = 0;
    this.debugManualFlashUntil = 0;
    this.debugCanvases = [];

    this._populateStaticDropdowns();
    this._renderMatchupSelectors();
    this._bindEvents();
    this._animatePinwheel();
  }

  _populateStaticDropdowns() {
    this.els.tmScrapSpecies.innerHTML = ALL_SPECIES_IDS.map(
      (id) => `<option value="${id}">${SPECIES_CONFIG[id].label}</option>`
    ).join('');

    const fillAcc = (sel, items, includeDefault = false) => {
      if (!sel) return;
      const prefix = includeDefault ? '<option value="__default__">Species Default</option>' : '';
      sel.innerHTML =
        prefix + items.map((it) => `<option value="${it.id}">${it.label}</option>`).join('');
    };
    fillAcc(this.els.tmAccHat, ACCESSORY_CATALOG.hat);
    fillAcc(this.els.tmAccOutfit, ACCESSORY_CATALOG.outfit);
    fillAcc(this.els.tmAccNeckwear, ACCESSORY_CATALOG.neckwear);
    fillAcc(this.els.tmAccExtra, ACCESSORY_CATALOG.extra);

    // Populate Debug Showcase fashion & voice action dropdowns
    fillAcc(this.els.dbgHat, ACCESSORY_CATALOG.hat, true);
    fillAcc(this.els.dbgOutfit, ACCESSORY_CATALOG.outfit, true);
    fillAcc(this.els.dbgNeckwear, ACCESSORY_CATALOG.neckwear, true);
    fillAcc(this.els.dbgExtra, ACCESSORY_CATALOG.extra, true);
    if (this.els.dbgVoice) {
      this.els.dbgVoice.innerHTML = VOICE_EVENTS.map(
        (v) => `<option value="${v.id}">${v.label}</option>`
      ).join('');
    }
  }

  _renderMatchupSelectors() {
    const teams = teamStore.getAllTeams();
    const { teamA, teamB } = teamStore.getMatchup();

    const fillSelect = (sel, selectedId) => {
      sel.innerHTML = '';
      for (const t of teams) {
        const opt = document.createElement('option');
        opt.value = t.id;
        opt.textContent = `${t.name} (${formatTeamRole(t)})`;
        if (t.id === selectedId) opt.selected = true;
        sel.appendChild(opt);
      }
    };

    fillSelect(this.els.selectTeamA, teamA.id);
    fillSelect(this.els.selectTeamB, teamB.id);

    this.els.teamARecord.textContent = `${teamA.stats.wins}W – ${teamA.stats.losses}L`;
    this.els.teamBRecord.textContent = `${teamB.stats.wins}W – ${teamB.stats.losses}L`;
    const fmtSquad = (t) =>
      `${formatTeamRole(t)} • ${t.scraps.map((s) => SPECIES_CONFIG[s.species]?.label || s.species).join(', ')}`;
    this.els.teamASummary.textContent = fmtSquad(teamA);
    this.els.teamBSummary.textContent = fmtSquad(teamB);
  }

  _openTeamManager(returnTarget = 'title') {
    this.teamsReturnTarget = returnTarget;
    this.els.titleModal.classList.add('hidden');
    this.els.gameoverModal.classList.add('hidden');
    this.els.teamsModal.classList.remove('hidden');

    const teams = teamStore.getAllTeams();
    if (!this.editingTeamId || !teamStore.getTeamById(this.editingTeamId)) {
      this.editingTeamId = teams[0]?.id || null;
    }
    this.editingScrapSlot = 0;
    this._loadDraftForTeam(this.editingTeamId);
    this._renderTeamManager();
  }

  _loadDraftForTeam(teamId) {
    const active = teamStore.getTeamById(teamId) || teamStore.getAllTeams()[0];
    if (!active) return;
    this.editingTeamId = active.id;
    this.draftScraps = active.scraps.map((s) => ({
      species: s.species,
      name: s.name,
      accessories: { ...s.accessories },
    }));
  }

  _closeTeamManager() {
    this.els.teamsModal.classList.add('hidden');
    this._renderMatchupSelectors();
    if (this.teamsReturnTarget === 'gameover') {
      this.els.gameoverModal.classList.remove('hidden');
    } else {
      this.els.titleModal.classList.remove('hidden');
    }
  }

  _renderTeamManager() {
    const teams = teamStore.getAllTeams();
    this.els.tmTeamList.innerHTML = '';

    for (const t of teams) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `tm-team-item ${t.id === this.editingTeamId ? 'selected' : ''}`;
      btn.innerHTML = `
        <span class="tm-item-name">${this._escapeHtml(t.name)}</span>
        <span class="tm-item-meta">
          <span>${formatTeamRole(t)}</span>
          <span>${t.stats.wins}W–${t.stats.losses}L</span>
        </span>
      `;
      btn.addEventListener('click', () => {
        this.editingScrapSlot = 0;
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

    this._renderScrapSlotEditor();

    // Career statistics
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
      chips.push(`<span class="kill-chip">${this._escapeHtml(wName)}: ${count}</span>`);
    }
    if (s.damageDealt > 0) {
      chips.push(`<span class="kill-chip">Career Damage: ${s.damageDealt}</span>`);
    }
    this.els.tmWeaponKillsList.innerHTML =
      chips.length > 0
        ? chips.join('')
        : '<span class="tm-empty-note">No eliminations recorded yet. Play a match to build this team’s scrapbook!</span>';
  }

  _renderScrapSlotEditor() {
    const slot = this.editingScrapSlot;
    const scrap = this.draftScraps[slot];
    if (!scrap) return;

    const tabs = this.els.tmScrapTabs.querySelectorAll('.scrap-tab');
    tabs.forEach((tab, idx) => {
      const m = this.draftScraps[idx];
      tab.classList.toggle('active', idx === slot);
      tab.textContent = m ? `${m.name}` : `Scrap ${idx + 1}`;
    });

    this.els.tmScrapName.value = scrap.name;
    this.els.tmScrapSpecies.value = scrap.species;
    this.els.tmAccHat.value = scrap.accessories.hat || 'none';
    this.els.tmAccOutfit.value = scrap.accessories.outfit || 'none';
    this.els.tmAccNeckwear.value = scrap.accessories.neckwear || 'bandana';
    this.els.tmAccExtra.value = scrap.accessories.extra || 'none';

    const previewTeamId = this._draftType === 'cpu' ? 'teamB' : 'teamA';
    if (!modularAssets.loaded) {
      modularAssets.ensureLoaded().then(() => {
        if (!this.els.teamsModal.classList.contains('hidden')) {
          this._renderScrapSlotEditor();
        }
      });
    } else {
      renderScrapPreviewCanvas(
        this.els.scrapPreviewCanvas,
        scrap.species,
        previewTeamId,
        scrap.accessories
      );
    }

    const spCfg = SPECIES_CONFIG[scrap.species];
    if (spCfg) {
      this.els.scrapPreviewWeapons.textContent = spCfg.uniqueWeapons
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
    this._renderScrapSlotEditor();
  }

  _setEditorSkill(skill) {
    this._draftSkill = DIFFICULTY_LABELS[skill] ? skill : 'medium';
    for (const pill of this.els.tmSkillGroup.querySelectorAll('.choice-pill')) {
      pill.classList.toggle('active', pill.dataset.skill === this._draftSkill);
    }
  }

  _escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  _bindEvents() {
    this.els.selectTeamA.addEventListener('change', () => {
      const aId = this.els.selectTeamA.value;
      let bId = this.els.selectTeamB.value;
      if (aId === bId) {
        const other = teamStore.getAllTeams().find((t) => t.id !== aId);
        if (other) bId = other.id;
      }
      teamStore.setMatchup(aId, bId);
      this._renderMatchupSelectors();
    });

    this.els.selectTeamB.addEventListener('change', () => {
      let aId = this.els.selectTeamA.value;
      const bId = this.els.selectTeamB.value;
      if (aId === bId) {
        const other = teamStore.getAllTeams().find((t) => t.id !== bId);
        if (other) aId = other.id;
      }
      teamStore.setMatchup(aId, bId);
      this._renderMatchupSelectors();
    });

    this.els.themePicker.addEventListener('click', (e) => {
      const btn = e.target.closest('.theme-pill');
      if (!btn) return;
      this.selectedTheme = btn.dataset.theme;
      for (const pill of this.els.themePicker.querySelectorAll('.theme-pill')) {
        pill.classList.toggle('active', pill === btn);
      }
    });

    this.els.btnManageTeams.addEventListener('click', () => this._openTeamManager('title'));
    this.els.btnGameoverTeams.addEventListener('click', () => this._openTeamManager('gameover'));
    this.els.btnCloseTeams.addEventListener('click', () => this._closeTeamManager());
    this.els.btnOpenDebug.addEventListener('click', () => this._openDebugShowcase());
    this.els.btnCloseDebug.addEventListener('click', () => this._closeDebugShowcase());
    this.els.btnDbgFlash.addEventListener('click', () => {
      this.debugManualFlashUntil = performance.now() + 110;
    });
    this.els.dbgAnim.addEventListener('change', () => {
      const animToVoice = {
        idle: 'turnStart',
        walk: 'turnStart',
        jump: 'jump',
        tumble: 'knockback',
        shoot: 'shoot',
        hurt: 'hurt',
      };
      if (this.els.dbgVoice && animToVoice[this.els.dbgAnim.value]) {
        this.els.dbgVoice.value = animToVoice[this.els.dbgAnim.value];
      }
    });

    this.els.btnCreateTeam.addEventListener('click', () => {
      const created = teamStore.createTeam({
        name: pickRand(RANDOM_TEAM_NAMES),
        type: 'human',
        aiSkill: 'medium',
      });
      this.editingScrapSlot = 0;
      this._loadDraftForTeam(created.id);
      this.els.tmSaveStatus.textContent = 'New team created!';
      this._renderTeamManager();
      this.els.tmNameInput.focus();
      this.els.tmNameInput.select();
    });

    this.els.tmTypeGroup.addEventListener('click', (e) => {
      const btn = e.target.closest('.choice-pill');
      if (!btn) return;
      this._setEditorType(btn.dataset.type);
    });

    this.els.tmSkillGroup.addEventListener('click', (e) => {
      const btn = e.target.closest('.choice-pill');
      if (!btn) return;
      this._setEditorSkill(btn.dataset.skill);
    });

    // Scrap slot tabs
    this.els.tmScrapTabs.addEventListener('click', (e) => {
      const tab = e.target.closest('.scrap-tab');
      if (!tab) return;
      this.editingScrapSlot = Number(tab.dataset.slot) || 0;
      this._renderScrapSlotEditor();
    });

    // Live Scrap customization listeners
    this.els.tmScrapName.addEventListener('input', () => {
      const scrap = this.draftScraps[this.editingScrapSlot];
      if (!scrap) return;
      scrap.name = this.els.tmScrapName.value.trim() || SPECIES_CONFIG[scrap.species].defaultName;
      const activeTab = this.els.tmScrapTabs.querySelector(`.scrap-tab[data-slot="${this.editingScrapSlot}"]`);
      if (activeTab) activeTab.textContent = scrap.name;
    });

    this.els.tmScrapSpecies.addEventListener('change', () => {
      const scrap = this.draftScraps[this.editingScrapSlot];
      if (!scrap) return;
      const nextSpecies = this.els.tmScrapSpecies.value;
      const prevDefault = SPECIES_CONFIG[scrap.species]?.defaultName;
      scrap.species = nextSpecies;
      if (!scrap.name || scrap.name === prevDefault) {
        scrap.name = SPECIES_CONFIG[nextSpecies].defaultName;
      }
      scrapVoices.play(nextSpecies, 'turnStart', { force: true });
      this._renderScrapSlotEditor();
    });

    const bindAccessory = (el, slotKey) => {
      el.addEventListener('change', () => {
        const scrap = this.draftScraps[this.editingScrapSlot];
        if (!scrap) return;
        scrap.accessories[slotKey] = el.value;
        this._renderScrapSlotEditor();
      });
    };
    bindAccessory(this.els.tmAccHat, 'hat');
    bindAccessory(this.els.tmAccOutfit, 'outfit');
    bindAccessory(this.els.tmAccNeckwear, 'neckwear');
    bindAccessory(this.els.tmAccExtra, 'extra');

    this.els.btnTmRandLook.addEventListener('click', () => {
      const scrap = this.draftScraps[this.editingScrapSlot];
      if (!scrap) return;
      scrap.species = pickRand(ALL_SPECIES_IDS);
      scrap.name = pickRand(RANDOM_SCRAP_NAMES);
      scrap.accessories = {
        hat: pickRand(ACCESSORY_CATALOG.hat).id,
        outfit: pickRand(ACCESSORY_CATALOG.outfit).id,
        neckwear: pickRand(ACCESSORY_CATALOG.neckwear).id,
        extra: pickRand(ACCESSORY_CATALOG.extra).id,
      };
      this._renderScrapSlotEditor();
    });

    this.els.btnTmRandomize.addEventListener('click', () => {
      this.els.tmNameInput.value = pickRand(RANDOM_TEAM_NAMES);
      const speciesShuffle = [...ALL_SPECIES_IDS].sort(() => Math.random() - 0.5).slice(0, 4);
      this.draftScraps = speciesShuffle.map((sp) => ({
        species: sp,
        name: pickRand(RANDOM_SCRAP_NAMES),
        accessories: {
          ...getDefaultAccessories(sp),
          hat: pickRand(ACCESSORY_CATALOG.hat).id,
          outfit: Math.random() < 0.65 ? pickRand(ACCESSORY_CATALOG.outfit).id : 'none',
        },
      }));
      this._renderScrapSlotEditor();
    });

    this.els.btnTmSave.addEventListener('click', () => {
      if (!this.editingTeamId) return;
      teamStore.updateTeam(this.editingTeamId, {
        name: this.els.tmNameInput.value.trim() || 'Paper Squad',
        type: this._draftType,
        aiSkill: this._draftSkill,
        scraps: this.draftScraps,
      });
      this.els.tmSaveStatus.textContent = 'Saved!';
      this._loadDraftForTeam(this.editingTeamId);
      this._renderTeamManager();
      this._renderMatchupSelectors();
    });

    this.els.btnTmDelete.addEventListener('click', () => {
      if (!this.editingTeamId) return;
      if (teamStore.deleteTeam(this.editingTeamId)) {
        this.editingScrapSlot = 0;
        this._loadDraftForTeam(teamStore.getAllTeams()[0]?.id);
        this.els.tmSaveStatus.textContent = 'Team deleted.';
        this._renderTeamManager();
        this._renderMatchupSelectors();
      }
    });

    this.els.btnTmResetStats.addEventListener('click', () => {
      if (!this.editingTeamId) return;
      teamStore.resetTeamStats(this.editingTeamId);
      this.els.tmSaveStatus.textContent = 'Stats cleared.';
      this._renderTeamManager();
      this._renderMatchupSelectors();
    });

    this.els.btnStart.addEventListener('click', () => {
      this.els.btnStart.blur();
      this.els.titleModal.classList.add('hidden');
      this.els.teamsModal.classList.add('hidden');
      this.els.gameoverModal.classList.add('hidden');
      this.els.hudLayer.classList.remove('hidden');
      this.scene.startMatch({ themeId: this.selectedTheme });
    });

    this.els.btnPlayAgain.addEventListener('click', () => {
      this.els.btnPlayAgain.blur();
      this.els.gameoverModal.classList.add('hidden');
      this.els.hudLayer.classList.remove('hidden');
      this.scene.startMatch({ themeId: this.selectedTheme });
    });

    this.els.btnSkip.addEventListener('click', () => {
      this.els.btnSkip.blur();
      if (this.scene.activeScrap && !this.scene.activeScrap.isAI) {
        this.scene.endTurnEarly();
      }
    });

    this.els.btnMute.addEventListener('click', () => {
      this.els.btnMute.blur();
      sfx.unlock();
      const muted = sfx.toggleMute();
      this.els.btnMute.textContent = muted ? 'Sound: Off' : 'Sound: On';
    });

    this.els.btnNewMap.addEventListener('click', () => {
      this.els.btnNewMap.blur();
      this.els.gameoverModal.classList.add('hidden');
      this.els.pauseModal.classList.add('hidden');
      this.scene.startMatch({ themeId: this.selectedTheme });
    });

    this.els.btnPause.addEventListener('click', () => {
      this.els.btnPause.blur();
      this.scene.togglePause();
    });

    this.els.btnResume.addEventListener('click', () => {
      this.els.btnResume.blur();
      this.scene.setPaused(false);
    });

    this.els.btnPauseNewMap.addEventListener('click', () => {
      this.els.btnPauseNewMap.blur();
      this.els.pauseModal.classList.add('hidden');
      this.scene.startMatch({ themeId: this.selectedTheme });
    });

    this.els.btnPauseTitle.addEventListener('click', () => {
      this.els.btnPauseTitle.blur();
      this.els.pauseModal.classList.add('hidden');
      this.els.hudLayer.classList.add('hidden');
      this._renderMatchupSelectors();
      this.els.titleModal.classList.remove('hidden');
      this.scene.returnToTitle();
    });
  }

  _openDebugShowcase() {
    this.els.titleModal.classList.add('hidden');
    this.els.debugModal.classList.remove('hidden');

    const startShowcase = () => {
      this._buildDebugSpeciesGrid();
      this.debugStartTime = performance.now();
      this._startDebugLoop();
    };

    if (!modularAssets.loaded) {
      modularAssets.ensureLoaded().then(startShowcase);
    } else {
      startShowcase();
    }
  }

  _closeDebugShowcase() {
    this.els.debugModal.classList.add('hidden');
    if (this.debugRafId) {
      cancelAnimationFrame(this.debugRafId);
      this.debugRafId = null;
    }
    this.els.titleModal.classList.remove('hidden');
  }

  _buildDebugSpeciesGrid() {
    this.els.debugSpeciesGrid.innerHTML = '';
    this.debugCanvases = [];

    for (const species of ALL_SPECIES_IDS) {
      const cfg = SPECIES_CONFIG[species];
      const spec = modularAssets.getScrapSpec(species);
      const loco = spec?.locomotion === 'bipedal' ? 'Bipedal' : 'Quadruped';
      const gait = (spec?.gait || 'trot').replace(/_/g, ' ');

      const tile = document.createElement('div');
      tile.className = 'debug-scrap-tile';
      tile.title = `Click to hear ${cfg.label}'s cartoon voice!`;

      const badge = document.createElement('span');
      badge.className = 'debug-voice-badge';
      badge.textContent = '🔊 Voice';

      const canvas = document.createElement('canvas');
      canvas.width = 180;
      canvas.height = 180;

      const title = document.createElement('div');
      title.className = 'debug-tile-name';
      title.textContent = cfg.label;

      const meta = document.createElement('div');
      meta.className = 'debug-tile-meta';
      meta.textContent = `${loco} • ${gait}`;

      tile.addEventListener('click', () => {
        const voiceEvent = this.els.dbgVoice?.value || 'turnStart';
        scrapVoices.play(species, voiceEvent, { entityId: `dbg_${species}`, force: true });
        tile.classList.add('speaking');
        clearTimeout(tile._speakTimer);
        tile._speakTimer = setTimeout(() => tile.classList.remove('speaking'), 420);
      });

      tile.appendChild(badge);
      tile.appendChild(canvas);
      tile.appendChild(title);
      tile.appendChild(meta);
      this.els.debugSpeciesGrid.appendChild(tile);
      this.debugCanvases.push({ species, canvas });
    }
  }

  _startDebugLoop() {
    if (this.debugRafId) cancelAnimationFrame(this.debugRafId);

    const tick = (now) => {
      if (this.els.debugModal.classList.contains('hidden')) {
        this.debugRafId = null;
        return;
      }
      const timeSec = (now - this.debugStartTime) * 0.001;
      const mode = this.els.dbgAnim.value || 'idle';
      const teamId = this.els.dbgTeam.value || 'teamA';
      const hatVal = this.els.dbgHat.value;
      const outfitVal = this.els.dbgOutfit.value;
      const neckVal = this.els.dbgNeckwear.value;
      const extraVal = this.els.dbgExtra.value;
      const showHull = !!this.els.dbgShowHull.checked;

      // Periodic 90ms white hit flash pulse every 1.4s when previewing Hurt, OR manual flash button!
      const autoHurtFlash = mode === 'hurt' && (timeSec % 1.4) < 0.095;
      const flashWhite = autoHurtFlash || now < this.debugManualFlashUntil;

      for (let i = 0; i < this.debugCanvases.length; i++) {
        const { species, canvas } = this.debugCanvases[i];
        const def = getDefaultAccessories(species);
        const acc = {
          hat: hatVal === '__default__' ? def.hat : hatVal,
          outfit: outfitVal === '__default__' ? def.outfit : outfitVal,
          neckwear: neckVal === '__default__' ? def.neckwear : neckVal,
          extra: extraVal === '__default__' ? def.extra : extraVal,
        };
        renderScrapAnimatedCanvas(canvas, species, teamId, acc, {
          mode,
          timeSec: timeSec + i * 0.08,
          flashWhite,
          showHull,
        });
      }

      this.debugRafId = requestAnimationFrame(tick);
    };
    this.debugRafId = requestAnimationFrame(tick);
  }

  setPaused(isPaused) {
    this.els.pauseModal.classList.toggle('hidden', !isPaused);
  }

  _animatePinwheel() {
    const tick = () => {
      this.pinwheelAngle += this.currentWind * 0.045;
      if (this.els.windPinwheel) {
        this.els.windPinwheel.style.transform = `rotate(${this.pinwheelAngle}deg)`;
      }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }

  showTurnBanner({ teamPalette, teamName, isAI, scrapName, speciesLabel }) {
    const tName = (teamName || 'TEAM').toUpperCase();
    this.els.bannerTeam.textContent = isAI ? `CPU TURN — ${tName}` : `TURN — ${tName}`;
    this.els.bannerTeam.style.color = teamPalette.colorDark;
    this.els.bannerName.textContent = `${scrapName} the ${speciesLabel}`;
    this.els.turnBanner.classList.add('show');

    clearTimeout(this.bannerTimeout);
    this.bannerTimeout = setTimeout(() => {
      this.els.turnBanner.classList.remove('show');
    }, 1500);
  }

  showGameOver({ winnerSlot, slotConfigs, matchLog, stats }) {
    this.els.airstrikeHint.classList.add('hidden');
    this._renderMatchupSelectors();

    const cfgA = slotConfigs.teamA;
    const cfgB = slotConfigs.teamB;

    if (winnerSlot === 'teamA') {
      this.els.gameoverKicker.textContent = 'Scraps Victory!';
      this.els.gameoverTitle.textContent = `${cfgA.name} Wins!`;
      this.els.gameoverTitle.style.color = '#9E3829';
      this.els.gameoverSub.textContent = `Outplayed ${cfgB.name} on ${stats.themeName}. Career stats saved!`;
    } else if (winnerSlot === 'teamB') {
      this.els.gameoverKicker.textContent = 'Scraps Victory!';
      this.els.gameoverTitle.textContent = `${cfgB.name} Wins!`;
      this.els.gameoverTitle.style.color = '#1C4B62';
      this.els.gameoverSub.textContent = `Outplayed ${cfgA.name} on ${stats.themeName}. Career stats saved!`;
    } else {
      this.els.gameoverKicker.textContent = 'Mutual Confetti!';
      this.els.gameoverTitle.textContent = 'It’s a Draw!';
      this.els.gameoverTitle.style.color = '#3A2A20';
      this.els.gameoverSub.textContent = `Every Scrap splashed out on ${stats.themeName}!`;
    }

    this.els.statTurns.textContent = `${stats.turns}`;
    this.els.statTeamADmg.textContent = `${matchLog.teamA.damage}`;
    this.els.statTeamALbl.textContent = `${cfgA.name} Dmg`;
    this.els.statTeamBDmg.textContent = `${matchLog.teamB.damage}`;
    this.els.statTeamBLbl.textContent = `${cfgB.name} Dmg`;

    const fmtLog = (name, log) => {
      const parts = [];
      if (log.drownKills > 0) parts.push(`${log.drownKills} drown`);
      for (const [wId, cnt] of Object.entries(log.weaponKills || {})) {
        parts.push(`${cnt}× ${WEAPON_DISPLAY_NAMES[wId] || wId}`);
      }
      return `<strong>${this._escapeHtml(name)}</strong>: ${log.totalKills} KO${
        parts.length ? ` (${parts.join(', ')})` : ''
      }`;
    };

    this.els.gameoverKillsSummary.innerHTML = `${fmtLog(cfgA.name, matchLog.teamA)}<br />${fmtLog(
      cfgB.name,
      matchLog.teamB
    )}`;
    this.els.gameoverModal.classList.remove('hidden');
  }

  updateState(state) {
    if (state.slotConfigs) {
      const a = state.slotConfigs.teamA;
      const b = state.slotConfigs.teamB;
      this.els.hudTeamAName.textContent = `${a.name} (${formatTeamRole(a)})`;
      this.els.hudTeamBName.textContent = `${b.name} (${formatTeamRole(b)})`;
    }

    const aPct = Math.max(0, Math.min(100, (state.teamAHp / state.maxTeamHp) * 100));
    const bPct = Math.max(0, Math.min(100, (state.teamBHp / state.maxTeamHp) * 100));
    this.els.teamAHpFill.style.width = `${aPct}%`;
    this.els.teamBHpFill.style.width = `${bPct}%`;

    this._renderPips(this.els.teamAPips, state.teamAAlive, 'teamA');
    this._renderPips(this.els.teamBPips, state.teamBAlive, 'teamB');

    this.els.timerCard.classList.remove('urgent', 'retreat');
    if (state.phase === 'RETREAT') {
      this.els.timerCard.classList.add('retreat');
      this.els.timerLabel.textContent = 'RETREAT';
      this.els.timerValue.textContent = `${Math.max(0, Math.ceil(state.retreatTimer))}s`;
    } else {
      const secs = Math.max(0, Math.ceil(state.turnTimer));
      this.els.timerLabel.textContent = state.activeScrap?.isAI ? 'CPU' : 'TURN';
      this.els.timerValue.textContent = `${secs}`;
      if (secs <= 5 && state.phase === 'PLAYING') {
        this.els.timerCard.classList.add('urgent');
      }
    }

    this.currentWind = state.wind;
    const windPct = (Math.abs(state.wind) / state.maxWind) * 50;
    if (Math.abs(state.wind) < 10) {
      this.els.windLabel.textContent = 'WIND CALM';
      this.els.windFill.style.left = '50%';
      this.els.windFill.style.width = '0%';
    } else if (state.wind > 0) {
      this.els.windLabel.textContent = `WIND → ${Math.round(Math.abs(state.wind) / 10)}`;
      this.els.windFill.style.left = '50%';
      this.els.windFill.style.width = `${windPct}%`;
    } else {
      this.els.windLabel.textContent = `WIND ← ${Math.round(Math.abs(state.wind) / 10)}`;
      this.els.windFill.style.left = `${50 - windPct}%`;
      this.els.windFill.style.width = `${windPct}%`;
    }

    if (state.timeOfDay && this.els.todCard) {
      this.els.todIcon.textContent = state.timeOfDay.icon;
      this.els.todLabel.textContent = state.timeOfDay.label;
      this.els.todCard.classList.remove('day', 'dawn', 'dusk', 'night');
      this.els.todCard.classList.add(state.timeOfDay.tone || 'day');
    }

    const isHumanControl =
      state.activeScrap &&
      !state.activeScrap.isAI &&
      (state.phase === 'PLAYING' || state.phase === 'RETREAT');
    this.els.btnSkip.disabled = !isHumanControl;
    this.els.btnSkip.style.opacity = isHumanControl ? '1' : '0.45';

    const sc = state.activeScrap;
    if (sc) {
      this.els.activeSpecies.textContent = sc.speciesLabel.toUpperCase();
      this.els.activeName.textContent = sc.name;
      this.els.activeName.className = `badge-name ${sc.teamId}`;

      const selectedWeapon = sc.weapons[sc.selectedWeaponIndex];
      if (selectedWeapon) {
        const tag = selectedWeapon.shared ? 'Shared' : `${sc.speciesLabel} Unique`;
        this.els.weaponDesc.innerHTML = `<strong>${selectedWeapon.name}</strong> (${tag}): ${selectedWeapon.desc}`;
      }

      const showAirHint =
        !sc.isAI && state.phase === 'PLAYING' && selectedWeapon?.targetMap;
      this.els.airstrikeHint.classList.toggle('hidden', !showAirHint);

      const renderKey = `${sc.id}|${sc.selectedWeaponIndex}|${state.phase}|${sc.weapons
        .map((w) => w.ammo)
        .join(',')}`;
      if (renderKey !== this.lastRenderedWeaponKey) {
        this.lastRenderedWeaponKey = renderKey;
        this._renderWeapons(sc, state.phase);
      }
    }
  }

  _renderPips(container, aliveCount, slotId) {
    let html = '';
    for (let i = 0; i < 4; i++) {
      html += `<span class="pip ${i < aliveCount ? `alive ${slotId}` : ''}"></span>`;
    }
    container.innerHTML = html;
  }

  _renderWeapons(sc, phase) {
    const canClick = !sc.isAI && phase === 'PLAYING';
    this.els.weaponSlots.innerHTML = '';
    sc.weapons.forEach((w, idx) => {
      const btn = document.createElement('button');
      const isSelected = idx === sc.selectedWeaponIndex;
      btn.className = [
        'weapon-btn',
        !w.shared ? 'unique' : '',
        isSelected ? 'selected' : '',
        sc.teamId === 'teamB' ? 'teamB-active' : '',
      ]
        .filter(Boolean)
        .join(' ');
      btn.disabled = !canClick || w.ammo <= 0;
      const ammoStr = Number.isFinite(w.ammo) ? `x${w.ammo}` : '∞';
      btn.innerHTML = `
        <span class="weapon-key">${idx + 1}</span>
        <span class="weapon-ammo">${ammoStr}</span>
        ${getWeaponIconSvg(w.id)}
        <span class="weapon-name">${w.shortName}</span>
      `;
      btn.addEventListener('click', () => {
        btn.blur();
        this.scene.selectActiveWeapon(idx);
      });
      this.els.weaponSlots.appendChild(btn);
    });
  }
}
