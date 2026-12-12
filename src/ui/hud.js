'use strict';

import { getWeaponIconSvg } from '../art/weaponArt.js';
import { ACCESSORY_CATALOG, getDefaultAccessories } from '../art/accessories.js';
import { modularAssets } from '../art/modularAssetLoader.js';
import { renderScrapPreviewCanvas, renderScrapAnimatedCanvas } from '../art/scrapRenderer.js';
import { ALL_SPECIES_IDS, SPECIES_CONFIG, TEAMS, TEAM_SLOT_IDS } from '../game/constants.js';
import { teamStore, WEAPON_DISPLAY_NAMES } from '../game/teamStore.js';
import { LANDSCAPE_PRESETS, testCaseStore } from '../game/testCaseStore.js';
import {
  TRAINING_CATEGORIES,
  TRAINING_SCENARIOS,
} from '../game/trainingScenarios.js';
import {
  TROPHY_TIERS,
  achievementStore,
  getTrophyMedalSvg,
} from '../game/achievements.js';
import {
  MAP_SIZE_PRESETS,
  TERRAIN_ARCHETYPE_OPTIONS,
  START_TIME_OPTIONS,
  CUSTOM_MODE_PRESETS,
  normalizeMatchRules,
  matchConfigStore,
} from '../game/matchConfig.js';
import {
  EDITOR_LIGHT_KINDS,
  EDITOR_PROP_KINDS,
  EDITOR_BASE_PRESETS,
  EDITOR_BIOME_CHOICES,
  customLevelStore,
} from '../game/customLevelStore.js';
import { BIOME_MIX_OPTIONS, BIOME_DEFINITIONS } from '../game/biomes.js';
import { sfx } from '../audio/sfx.js';
import { scrapVoices, VOICE_EVENTS } from '../audio/scrapVoices.js';
import { lofiMusic, LOFI_THEMES } from '../audio/lofiMusic.js';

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
    this.turnEndNoticeTimeout = null;
    this.lastRenderedWeaponKey = '';
    this.editingTeamId = null;
    this.editingScrapSlot = 0;
    this.draftScraps = [];
    this.teamsReturnTarget = 'title';

    this.els = {
      hudLayer: document.getElementById('hud-layer'),
      titleModal: document.getElementById('title-modal'),
      deathmatchModal: document.getElementById('deathmatch-modal'),
      teamsModal: document.getElementById('teams-modal'),
      pauseModal: document.getElementById('pause-modal'),
      gameoverModal: document.getElementById('gameover-modal'),
      turnBanner: document.getElementById('turn-banner'),
      bannerTeam: document.getElementById('banner-team'),
      bannerName: document.getElementById('banner-name'),
      turnEndNotice: document.getElementById('turn-end-notice'),
      turnEndKicker: document.getElementById('turn-end-kicker'),
      turnEndMessage: document.getElementById('turn-end-message'),
      airstrikeHint: document.getElementById('airstrike-hint'),

      hudPanels: {
        teamA: {
          card: document.getElementById('hud-panel-teamA'),
          name: document.getElementById('hud-teama-name'),
          pips: document.getElementById('teama-pips'),
          hpFill: document.getElementById('teama-hp-fill'),
        },
        teamB: {
          card: document.getElementById('hud-panel-teamB'),
          name: document.getElementById('hud-teamb-name'),
          pips: document.getElementById('teamb-pips'),
          hpFill: document.getElementById('teamb-hp-fill'),
        },
        teamC: {
          card: document.getElementById('hud-panel-teamC'),
          name: document.getElementById('hud-teamc-name'),
          pips: document.getElementById('teamc-pips'),
          hpFill: document.getElementById('teamc-hp-fill'),
        },
        teamD: {
          card: document.getElementById('hud-panel-teamD'),
          name: document.getElementById('hud-teamd-name'),
          pips: document.getElementById('teamd-pips'),
          hpFill: document.getElementById('teamd-hp-fill'),
        },
      },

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
      surfaceBiomePill: document.getElementById('surface-biome-pill'),
      surfaceBiomeIcon: document.getElementById('surface-biome-icon'),
      surfaceBiomeName: document.getElementById('surface-biome-name'),
      surfaceBiomeEffect: document.getElementById('surface-biome-effect'),

      teamCountPicker: document.getElementById('team-count-picker'),
      matchupGrid: document.getElementById('matchup-grid'),
      matchupSlots: {
        teamA: {
          box: document.getElementById('setup-box-teamA'),
          select: document.getElementById('select-team-a'),
          count: document.getElementById('select-teama-count'),
          record: document.getElementById('teama-record'),
          summary: document.getElementById('teama-summary'),
        },
        teamB: {
          box: document.getElementById('setup-box-teamB'),
          select: document.getElementById('select-team-b'),
          count: document.getElementById('select-teamb-count'),
          record: document.getElementById('teamb-record'),
          summary: document.getElementById('teamb-summary'),
        },
        teamC: {
          box: document.getElementById('setup-box-teamC'),
          select: document.getElementById('select-team-c'),
          count: document.getElementById('select-teamc-count'),
          record: document.getElementById('teamc-record'),
          summary: document.getElementById('teamc-summary'),
        },
        teamD: {
          box: document.getElementById('setup-box-teamD'),
          select: document.getElementById('select-team-d'),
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
      btnOpenTraining: document.getElementById('btn-open-training'),
      btnOpenCustom: document.getElementById('btn-open-custom'),
      btnOpenEditor: document.getElementById('btn-open-editor'),
      btnManageTeams: document.getElementById('btn-manage-teams'),
      btnOpenTrophies: document.getElementById('btn-open-trophies'),
      titleTrophyCount: document.getElementById('title-trophy-count'),
      btnOpenDebug: document.getElementById('btn-open-debug'),
      btnOpenTestCases: document.getElementById('btn-open-testcases'),

      // Trophies & Achievements Modal + Live Toast
      trophiesModal: document.getElementById('trophies-modal'),
      btnCloseTrophies: document.getElementById('btn-close-trophies'),
      trophiesProgressLabel: document.getElementById('trophies-progress-label'),
      trophiesProgressFill: document.getElementById('trophies-progress-fill'),
      trophiesTierSummary: document.getElementById('trophies-tier-summary'),
      trophiesFilterBar: document.getElementById('trophies-filter-bar'),
      trophiesGrid: document.getElementById('trophies-grid'),
      btnResetTrophies: document.getElementById('btn-reset-trophies'),
      trophyToast: document.getElementById('trophy-toast'),
      trophyToastMedal: document.getElementById('trophy-toast-medal'),
      trophyToastKicker: document.getElementById('trophy-toast-kicker'),
      trophyToastTier: document.getElementById('trophy-toast-tier'),
      trophyToastTitle: document.getElementById('trophy-toast-title'),
      trophyToastDesc: document.getElementById('trophy-toast-desc'),
      gameoverTrophies: document.getElementById('gameover-trophies'),

      // Training Mode Submenu & Open Field Manual Textbox
      trainingModal: document.getElementById('training-modal'),
      btnCloseTraining: document.getElementById('btn-close-training'),
      trainingCategoryBar: document.getElementById('training-category-bar'),
      trainingScenarioGrid: document.getElementById('training-scenario-grid'),
      trainingGuideBox: document.getElementById('training-guide-box'),
      tgIcon: document.getElementById('tg-icon'),
      tgTitle: document.getElementById('tg-title'),
      btnTgToggle: document.getElementById('btn-tg-toggle'),
      tgHow: document.getElementById('tg-how'),
      tgAim: document.getElementById('tg-aim'),
      tgWhen: document.getElementById('tg-when'),
      tgCovers: document.getElementById('tg-covers'),
      btnTgSelectTool: document.getElementById('btn-tg-select-tool'),
      btnTgReset: document.getElementById('btn-tg-reset'),
      btnTgPrev: document.getElementById('btn-tg-prev'),
      btnTgNext: document.getElementById('btn-tg-next'),
      btnTgMenu: document.getElementById('btn-tg-menu'),
      btnPauseTrainingMenu: document.getElementById('btn-pause-training-menu'),

      // Custom Level Editor Overlay
      editorLayer: document.getElementById('editor-layer'),
      edLevelName: document.getElementById('ed-level-name'),
      edLoadSelect: document.getElementById('ed-load-select'),
      btnEdLoad: document.getElementById('btn-ed-load'),
      btnEdNew: document.getElementById('btn-ed-new'),
      btnEdSave: document.getElementById('btn-ed-save'),
      btnEdDelete: document.getElementById('btn-ed-delete'),
      edStatus: document.getElementById('ed-status'),
      btnEdPlay: document.getElementById('btn-ed-play'),
      btnEdExit: document.getElementById('btn-ed-exit'),
      edToolGrid: document.getElementById('ed-tool-grid'),
      edOptBrush: document.getElementById('ed-opt-brush'),
      edOptBiome: document.getElementById('ed-opt-biome'),
      edOptRect: document.getElementById('ed-opt-rect'),
      edOptBoulder: document.getElementById('ed-opt-boulder'),
      edOptLight: document.getElementById('ed-opt-light'),
      edOptProp: document.getElementById('ed-opt-prop'),
      edRadius: document.getElementById('ed-radius'),
      edRadiusVal: document.getElementById('ed-radius-val'),
      edBiome: document.getElementById('ed-biome'),
      edRectW: document.getElementById('ed-rect-w'),
      edRectWVal: document.getElementById('ed-rect-w-val'),
      edRectAng: document.getElementById('ed-rect-ang'),
      edRectAngVal: document.getElementById('ed-rect-ang-val'),
      edBoulderSize: document.getElementById('ed-boulder-size'),
      edBoulderVal: document.getElementById('ed-boulder-val'),
      edLightKind: document.getElementById('ed-light-kind'),
      edPropKind: document.getElementById('ed-prop-kind'),
      edTheme: document.getElementById('ed-theme'),
      edBasePreset: document.getElementById('ed-base-preset'),
      edTodBar: document.getElementById('ed-tod-bar'),
      edCounts: document.getElementById('ed-counts'),
      btnEdUndo: document.getElementById('btn-ed-undo'),
      btnEdClear: document.getElementById('btn-ed-clear'),

      // Full-Custom Game Mode Modal
      customModal: document.getElementById('custom-modal'),
      btnCloseCustom: document.getElementById('btn-close-custom'),
      customPresetsBar: document.getElementById('custom-presets-bar'),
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
      cmTeamSlots: {
        teamA: {
          box: document.getElementById('cm-sub-teamA'),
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
      btnCmReset: document.getElementById('btn-cm-reset'),
      btnCmSave: document.getElementById('btn-cm-save'),
      btnCmLaunch: document.getElementById('btn-cm-launch'),

      // Test Cases & Saved States Modal
      testcaseModal: document.getElementById('testcase-modal'),
      btnCloseTestCases: document.getElementById('btn-close-testcases'),
      btnTcNew: document.getElementById('btn-tc-new'),
      btnTcSnapshot: document.getElementById('btn-tc-snapshot'),
      tcList: document.getElementById('tc-list'),
      tcNameInput: document.getElementById('tc-name-input'),
      tcThemeSelect: document.getElementById('tc-theme-select'),
      tcLayoutSelect: document.getElementById('tc-layout-select'),
      tcSeedInput: document.getElementById('tc-seed-input'),
      tcWindRange: document.getElementById('tc-wind-range'),
      tcWindVal: document.getElementById('tc-wind-val'),
      tcPhaseRange: document.getElementById('tc-phase-range'),
      tcPhaseVal: document.getElementById('tc-phase-val'),
      tcCraterCount: document.getElementById('tc-crater-count'),
      btnTcAddCrater: document.getElementById('btn-tc-add-crater'),
      btnTcClearCraters: document.getElementById('btn-tc-clear-craters'),
      tcScrapCount: document.getElementById('tc-scrap-count'),
      tcScrapsList: document.getElementById('tc-scraps-list'),
      btnTcAddScrap: document.getElementById('btn-tc-add-scrap'),
      btnTcRun: document.getElementById('btn-tc-run'),
      btnTcSave: document.getElementById('btn-tc-save'),
      tcStatus: document.getElementById('tc-status'),
      btnTcDelete: document.getElementById('btn-tc-delete'),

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
      btnPauseReloadTc: document.getElementById('btn-pause-reload-tc'),
      btnPauseTestCases: document.getElementById('btn-pause-testcases'),
      btnPauseNewMap: document.getElementById('btn-pause-newmap'),
      btnPauseTitle: document.getElementById('btn-pause-title'),
      btnSkip: document.getElementById('btn-skip'),
      btnMute: document.getElementById('btn-mute'),
      btnMusicTheme: document.getElementById('btn-music-theme'),
      btnMusicToggle: document.getElementById('btn-music-toggle'),
      btnTitleMusicToggle: document.getElementById('btn-title-music-toggle'),
      btnTitleMusicNext: document.getElementById('btn-title-music-next'),
      titleMusicName: document.getElementById('title-music-name'),
      titleMusicVibe: document.getElementById('title-music-vibe'),
      pauseMusicTheme: document.getElementById('pause-music-theme'),
      btnPauseMusicToggle: document.getElementById('btn-pause-music-toggle'),
      pauseMusicVol: document.getElementById('pause-music-vol'),
      pauseMusicMood: document.getElementById('pause-music-mood'),
      btnNewMap: document.getElementById('btn-newmap'),

      btnPlayAgain: document.getElementById('btn-play-again'),
      btnGameoverTitle: document.getElementById('btn-gameover-title'),
      btnGameoverTeams: document.getElementById('btn-gameover-teams'),
      gameoverKicker: document.getElementById('gameover-kicker'),
      gameoverTitle: document.getElementById('gameover-title'),
      gameoverSub: document.getElementById('gameover-sub'),
      victoryStats: document.getElementById('victory-stats'),
      gameoverTeamGrid: document.getElementById('gameover-team-grid'),
      gameoverHighlights: document.getElementById('gameover-highlights'),
    };

    this.debugRafId = null;
    this.debugStartTime = 0;
    this.debugManualFlashUntil = 0;
    this.debugCanvases = [];
    this.tcReturnTarget = 'title';
    this.trainingReturnTarget = 'title';
    this.selectedTrainingCategory = 'all';
    this.lastRenderedTrainingId = null;
    this.selectedTrophyFilter = 'all';
    this.trophyToastQueue = [];
    this.trophyToastActive = false;
    this._resetTrophyConfirm = false;
    this.editingTestCase = null;
    this.customDraft = matchConfigStore.getRules();

    this._populateStaticDropdowns();
    this._renderMatchupSelectors();
    this._syncTitleTrophyBadge();
    this._initMusicControls();
    this._bindEvents();
    this._animatePinwheel();
    achievementStore.onTrophyEvent((ev) => {
      this._syncTitleTrophyBadge();
      this._enqueueTrophyToast(ev);
    });
  }

  _populateStaticDropdowns() {
    const countOpts = Array.from({ length: 8 }, (_, i) => {
      const n = i + 1;
      return `<option value="${n}">${n} ${n === 1 ? 'Scrap' : 'Scraps'}</option>`;
    }).join('');
    for (const slotId of TEAM_SLOT_IDS) {
      const sel = this.els.matchupSlots[slotId]?.count;
      if (sel) sel.innerHTML = countOpts;
    }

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
    if (this.els.customPresetsBar) {
      this.els.customPresetsBar.innerHTML =
        '<span class="theme-picker-label">Quick Presets:</span>' +
        CUSTOM_MODE_PRESETS.map(
          (p) => `<button type="button" class="theme-pill" data-preset="${p.id}">${p.label}</button>`
        ).join('');
    }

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
    if (this.els.tcLayoutSelect) {
      this.els.tcLayoutSelect.innerHTML = LANDSCAPE_PRESETS.map(
        (p) => `<option value="${p.id}">${p.label}</option>`
      ).join('');
    }
    if (this.els.edBiome) {
      this.els.edBiome.innerHTML = EDITOR_BIOME_CHOICES.map((id) => {
        const b = BIOME_DEFINITIONS[id];
        return `<option value="${id}">${b?.icon || ''} ${b?.label || id}</option>`;
      }).join('');
    }
    if (this.els.edLightKind) {
      this.els.edLightKind.innerHTML = EDITOR_LIGHT_KINDS.map(
        (k) => `<option value="${k.id}">${k.label}</option>`
      ).join('');
    }
    if (this.els.edPropKind) {
      this.els.edPropKind.innerHTML = EDITOR_PROP_KINDS.map(
        (p) => `<option value="${p.id}">${p.label}</option>`
      ).join('');
    }
    if (this.els.edBasePreset) {
      this.els.edBasePreset.innerHTML = EDITOR_BASE_PRESETS.map(
        (p) => `<option value="${p.id}">${p.label}</option>`
      ).join('');
    }
  }

  _renderMatchupSelectors() {
    const teams = teamStore.getAllTeams();
    const matchup = teamStore.getMatchup();
    const rules = matchConfigStore.getRules();
    const teamCount = matchup.teamCount || 2;

    if (this.els.teamCountPicker) {
      for (const btn of this.els.teamCountPicker.querySelectorAll('[data-team-count]')) {
        btn.classList.toggle('active', Number(btn.dataset.teamCount) === teamCount);
      }
    }
    if (this.els.matchupGrid) {
      this.els.matchupGrid.classList.toggle('multi-team', teamCount > 2);
    }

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

    const fmtSquad = (t, count) => {
      const baseNames = t.scraps
        .slice(0, Math.min(4, count))
        .map((s) => SPECIES_CONFIG[s.species]?.label || s.species);
      const extra = count > 4 ? ` +${count - 4} recruits` : '';
      return `${formatTeamRole(t)} • ${baseNames.join(', ')}${extra}`;
    };

    TEAM_SLOT_IDS.forEach((slotId, idx) => {
      const ui = this.els.matchupSlots[slotId];
      if (!ui) return;
      const isActive = idx < teamCount;
      ui.box?.classList.toggle('hidden', !isActive);
      const team = matchup.slotTeams[slotId];
      if (!team) return;
      const countVal = rules[`${slotId}ScrapCount`] ?? 4;
      fillSelect(ui.select, team.id);
      if (ui.count) ui.count.value = String(countVal);
      if (ui.record) ui.record.textContent = `${team.stats.wins}W – ${team.stats.losses}L`;
      if (ui.summary) ui.summary.textContent = fmtSquad(team, countVal);
    });
  }

  _openDeathmatchModal() {
    this.els.titleModal.classList.add('hidden');
    this.els.teamsModal.classList.add('hidden');
    this.els.deathmatchModal.classList.remove('hidden');
    this._renderMatchupSelectors();
  }

  _closeDeathmatchModal() {
    this.els.deathmatchModal.classList.add('hidden');
    this.els.titleModal.classList.remove('hidden');
  }

  _openTeamManager(returnTarget = 'title') {
    this.teamsReturnTarget = returnTarget;
    this.els.titleModal.classList.add('hidden');
    this.els.deathmatchModal?.classList.add('hidden');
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
    } else if (this.teamsReturnTarget === 'deathmatch') {
      this.els.deathmatchModal?.classList.remove('hidden');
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
    if (this.els.teamCountPicker) {
      this.els.teamCountPicker.addEventListener('click', (e) => {
        const btn = e.target.closest('[data-team-count]');
        if (!btn) return;
        const count = Number(btn.dataset.teamCount) || 2;
        teamStore.setTeamCount(count);
        matchConfigStore.updateRules({ teamCount: count });
        this._renderMatchupSelectors();
      });
    }

    for (const slotId of TEAM_SLOT_IDS) {
      const ui = this.els.matchupSlots[slotId];
      if (ui?.select) {
        ui.select.addEventListener('change', () => {
          teamStore.setSlotTeam(slotId, ui.select.value);
          this._renderMatchupSelectors();
        });
      }
      if (ui?.count) {
        ui.count.addEventListener('change', () => {
          matchConfigStore.updateRules({ [`${slotId}ScrapCount`]: Number(ui.count.value) || 4 });
          this._renderMatchupSelectors();
        });
      }
    }

    this.els.themePicker.addEventListener('click', (e) => {
      const btn = e.target.closest('.theme-pill');
      if (!btn) return;
      this.selectedTheme = btn.dataset.theme;
      for (const pill of this.els.themePicker.querySelectorAll('.theme-pill')) {
        pill.classList.toggle('active', pill === btn);
      }
    });

    this.els.btnOpenDeathmatch?.addEventListener('click', () => this._openDeathmatchModal());
    this.els.btnCloseDeathmatch?.addEventListener('click', () => this._closeDeathmatchModal());
    this.els.btnDmTeams?.addEventListener('click', () => this._openTeamManager('deathmatch'));
    this.els.btnManageTeams.addEventListener('click', () => this._openTeamManager('title'));
    this.els.btnGameoverTeams.addEventListener('click', () => this._openTeamManager('gameover'));
    this.els.btnCloseTeams.addEventListener('click', () => this._closeTeamManager());
    this.els.btnOpenDebug.addEventListener('click', () => this._openDebugShowcase());
    this.els.btnCloseDebug.addEventListener('click', () => this._closeDebugShowcase());
    this.els.btnOpenTestCases.addEventListener('click', () => this._openTestCases('title'));
    this.els.btnCloseTestCases.addEventListener('click', () => this._closeTestCases());
    this.els.btnPauseTestCases.addEventListener('click', () => this._openTestCases('pause'));
    this.els.btnPauseReloadTc.addEventListener('click', () => {
      this.els.btnPauseReloadTc.blur();
      this.els.pauseModal.classList.add('hidden');
      this.scene.reloadActiveTestCase();
    });
    this._bindTestCaseEvents();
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

    this.els.btnOpenCustom.addEventListener('click', () => this._openCustomModal());
    this.els.btnCloseCustom.addEventListener('click', () => this._closeCustomModal());
    this._bindCustomModeEvents();
    this._bindTrainingEvents();
    this._bindTrophyEvents();
    this._bindEditorEvents();

    this.els.btnStart.addEventListener('click', () => {
      this.els.btnStart.blur();
      this.els.titleModal.classList.add('hidden');
      this.els.deathmatchModal?.classList.add('hidden');
      this.els.teamsModal.classList.add('hidden');
      this.els.gameoverModal.classList.add('hidden');
      this.els.hudLayer.classList.remove('hidden');
      const rules = matchConfigStore.getRules();
      const matchup = teamStore.getMatchup();
      this.scene.startMatch({
        themeId: this.selectedTheme,
        teamCount: matchup.teamCount,
        teamAScrapCount: rules.teamAScrapCount,
        teamBScrapCount: rules.teamBScrapCount,
        teamCScrapCount: rules.teamCScrapCount,
        teamDScrapCount: rules.teamDScrapCount,
        isCustomMode: false,
      });
    });

    this.els.btnPlayAgain.addEventListener('click', () => {
      this.els.btnPlayAgain.blur();
      this.els.gameoverModal.classList.add('hidden');
      this.els.hudLayer.classList.remove('hidden');
      this._restartCurrentMode();
    });

    this.els.btnGameoverTitle?.addEventListener('click', () => {
      this.els.btnGameoverTitle.blur();
      this._returnToTitleMenu();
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
      lofiMusic.syncGlobalMute();
      this.els.btnMute.textContent = muted ? 'Sound: Off' : 'Sound: On';
    });

    this.els.btnMusicTheme?.addEventListener('click', () => {
      this.els.btnMusicTheme.blur();
      lofiMusic.nextTheme();
    });

    this.els.btnMusicToggle?.addEventListener('click', () => {
      this.els.btnMusicToggle.blur();
      lofiMusic.toggleEnabled();
    });

    this.els.btnTitleMusicToggle?.addEventListener('click', () => {
      this.els.btnTitleMusicToggle.blur();
      lofiMusic.toggleEnabled();
    });

    this.els.btnTitleMusicNext?.addEventListener('click', () => {
      this.els.btnTitleMusicNext.blur();
      lofiMusic.nextTheme();
    });

    this.els.btnPauseMusicToggle?.addEventListener('click', () => {
      this.els.btnPauseMusicToggle.blur();
      lofiMusic.toggleEnabled();
    });

    this.els.pauseMusicTheme?.addEventListener('change', (e) => {
      lofiMusic.unlockAndStart();
      lofiMusic.setTheme(e.target.value);
    });

    this.els.pauseMusicVol?.addEventListener('input', (e) => {
      lofiMusic.unlockAndStart();
      lofiMusic.setVolume(Number(e.target.value) / 100);
    });

    this.els.btnNewMap.addEventListener('click', () => {
      this.els.btnNewMap.blur();
      this.els.gameoverModal.classList.add('hidden');
      this.els.pauseModal.classList.add('hidden');
      this._restartCurrentMode();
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
      this._restartCurrentMode();
    });

    this.els.btnPauseTitle.addEventListener('click', () => {
      this.els.btnPauseTitle.blur();
      this._returnToTitleMenu();
    });
  }

  _initMusicControls() {
    if (this.els.pauseMusicTheme) {
      this.els.pauseMusicTheme.innerHTML = '';
      const autoOpt = document.createElement('option');
      autoOpt.value = 'auto';
      autoOpt.textContent = 'Auto Shuffle (8 Themes)';
      this.els.pauseMusicTheme.appendChild(autoOpt);
      for (const th of LOFI_THEMES) {
        const opt = document.createElement('option');
        opt.value = th.id;
        opt.textContent = `${th.name} — ${th.vibe}`;
        this.els.pauseMusicTheme.appendChild(opt);
      }
    }

    // Unlock and start chill lo-fi music smoothly on the very first user gesture
    const unlockOnce = () => {
      lofiMusic.unlockAndStart();
      window.removeEventListener('pointerdown', unlockOnce);
      window.removeEventListener('keydown', unlockOnce);
    };
    window.addEventListener('pointerdown', unlockOnce, { passive: true });
    window.addEventListener('keydown', unlockOnce, { passive: true });

    lofiMusic.subscribe((st) => this._syncMusicUI(st));
    this._syncMusicUI(lofiMusic.getState());
  }

  _syncMusicUI(st) {
    if (!st) return;
    const onLabel = st.enabled ? 'Music: On' : 'Music: Off';
    if (this.els.btnMusicToggle) this.els.btnMusicToggle.textContent = onLabel;
    if (this.els.btnPauseMusicToggle) this.els.btnPauseMusicToggle.textContent = onLabel;
    if (this.els.btnTitleMusicToggle) {
      this.els.btnTitleMusicToggle.textContent = st.enabled ? '♪ On' : '♪ Off';
    }
    const sectionSuffix = st.sectionLabel ? ` • ${st.sectionLabel}` : '';
    if (this.els.btnMusicTheme) {
      this.els.btnMusicTheme.textContent = `♪ ${st.themeName}`;
      this.els.btnMusicTheme.title = `${st.themeName} (${st.themeVibe}) • ${st.moodLabel}${sectionSuffix} — click for next beat`;
    }
    if (this.els.titleMusicName) this.els.titleMusicName.textContent = st.themeName;
    if (this.els.titleMusicVibe) {
      this.els.titleMusicVibe.textContent = `${st.themeVibe}${sectionSuffix}`;
    }
    if (this.els.pauseMusicTheme) {
      this.els.pauseMusicTheme.value = st.autoTheme ? 'auto' : st.themeId;
    }
    if (this.els.pauseMusicVol) {
      this.els.pauseMusicVol.value = String(Math.round((st.volume ?? 0.44) * 100));
    }
    if (this.els.pauseMusicMood) {
      this.els.pauseMusicMood.textContent = `${st.moodLabel}${sectionSuffix}`;
      this.els.pauseMusicMood.className = `pause-music-mood mood-${st.moodId}`;
    }
  }

  _returnToTitleMenu() {
    this.els.pauseModal.classList.add('hidden');
    this.els.gameoverModal.classList.add('hidden');
    this.els.deathmatchModal?.classList.add('hidden');
    this.els.trainingModal?.classList.add('hidden');
    this.els.trainingGuideBox?.classList.add('hidden');
    this.els.hudLayer.classList.add('hidden');
    this._renderMatchupSelectors();
    this._syncTitleTrophyBadge();
    this.els.titleModal.classList.remove('hidden');
    this.scene.returnToTitle();
  }

  _bindTrainingEvents() {
    this.els.btnOpenTraining?.addEventListener('click', () => {
      this._openTrainingModal('title');
    });
    this.els.btnCloseTraining?.addEventListener('click', () => {
      this._closeTrainingModal();
    });
    this.els.btnPauseTrainingMenu?.addEventListener('click', () => {
      this.els.btnPauseTrainingMenu.blur();
      this._openTrainingModal('pause');
    });
    this.els.trainingCategoryBar?.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-training-cat]');
      if (!btn) return;
      this.selectedTrainingCategory = btn.dataset.trainingCat || 'all';
      this._renderTrainingModal();
    });
    this.els.btnTgToggle?.addEventListener('click', () => {
      this.els.btnTgToggle.blur();
      const collapsed = this.els.trainingGuideBox.classList.toggle('collapsed');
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
      this._stepTrainingScenario(-1);
    });
    this.els.btnTgNext?.addEventListener('click', () => {
      this.els.btnTgNext.blur();
      this._stepTrainingScenario(1);
    });
    this.els.btnTgMenu?.addEventListener('click', () => {
      this.els.btnTgMenu.blur();
      this.scene.setPaused(true);
      this._openTrainingModal('game');
    });
  }

  _openTrainingModal(returnTarget = 'title') {
    this.trainingReturnTarget = returnTarget;
    this.els.titleModal.classList.add('hidden');
    this.els.deathmatchModal?.classList.add('hidden');
    this.els.pauseModal.classList.add('hidden');
    this.els.trainingModal?.classList.remove('hidden');
    this._renderTrainingModal();
  }

  _closeTrainingModal() {
    this.els.trainingModal?.classList.add('hidden');
    switch (this.trainingReturnTarget) {
      case 'pause':
        this.els.pauseModal.classList.remove('hidden');
        break;
      case 'game':
        this.scene.setPaused(false);
        break;
      default:
        this.els.titleModal.classList.remove('hidden');
        break;
    }
  }

  _renderTrainingModal() {
    if (!this.els.trainingCategoryBar || !this.els.trainingScenarioGrid) return;
    this.els.trainingCategoryBar.innerHTML = TRAINING_CATEGORIES.map(
      (cat) =>
        `<button type="button" class="theme-pill ${cat.id === this.selectedTrainingCategory ? 'active' : ''}" data-training-cat="${cat.id}">${cat.label}</button>`
    ).join('');

    const list =
      this.selectedTrainingCategory === 'all'
        ? TRAINING_SCENARIOS
        : TRAINING_SCENARIOS.filter((s) => s.category === this.selectedTrainingCategory);

    const catLabels = { core: 'Core', utility: 'Utility', special: 'Special' };
    this.els.trainingScenarioGrid.innerHTML = '';
    for (const sc of list) {
      const card = document.createElement('button');
      card.type = 'button';
      card.className = `training-drill-card cat-${sc.category}`;
      const spLabel = SPECIES_CONFIG[sc.species]?.label || sc.species;
      card.innerHTML = `
        <div class="td-head">
          <div class="td-icon">${getWeaponIconSvg(sc.weaponId)}</div>
          <div>
            <div class="td-title">${this._escapeHtml(sc.title)}</div>
            <div class="td-sub">${this._escapeHtml(sc.subtitle)}</div>
          </div>
        </div>
        <div class="td-footer">
          <span class="td-badge ${sc.category}">${catLabels[sc.category] || sc.category}</span>
          <span class="td-species">${this._escapeHtml(sc.scrapName)} (${this._escapeHtml(spLabel)}) →</span>
        </div>
      `;
      card.addEventListener('click', () => {
        card.blur();
        this._launchTrainingScenario(sc);
      });
      this.els.trainingScenarioGrid.appendChild(card);
    }
  }

  _launchTrainingScenario(scenario) {
    if (!scenario) return;
    this.els.trainingModal?.classList.add('hidden');
    this.els.titleModal.classList.add('hidden');
    this.els.deathmatchModal?.classList.add('hidden');
    this.els.pauseModal.classList.add('hidden');
    this.els.gameoverModal.classList.add('hidden');
    this.els.hudLayer.classList.remove('hidden');
    this.lastRenderedTrainingId = null;
    this._renderTrainingGuide(scenario);
    this.scene.startTrainingScenario(scenario);
  }

  _stepTrainingScenario(delta) {
    const curId = this.scene.activeTrainingScenario?.id;
    const curIdx = Math.max(0, TRAINING_SCENARIOS.findIndex((s) => s.id === curId));
    const nextIdx = (curIdx + delta + TRAINING_SCENARIOS.length) % TRAINING_SCENARIOS.length;
    this._launchTrainingScenario(TRAINING_SCENARIOS[nextIdx]);
  }

  _renderTrainingGuide(scenario) {
    if (!this.els.trainingGuideBox || !scenario) return;
    this.lastRenderedTrainingId = scenario.id;
    this.els.trainingGuideBox.classList.remove('hidden', 'collapsed');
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

  _bindTrophyEvents() {
    this.els.btnOpenTrophies?.addEventListener('click', () => {
      this._openTrophiesModal();
    });
    this.els.btnCloseTrophies?.addEventListener('click', () => {
      this._closeTrophiesModal();
    });
    this.els.trophiesFilterBar?.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-trophy-filter]');
      if (!btn) return;
      this.selectedTrophyFilter = btn.dataset.trophyFilter || 'all';
      this._renderTrophiesModal();
    });
    this.els.btnResetTrophies?.addEventListener('click', () => {
      if (!this._resetTrophyConfirm) {
        this._resetTrophyConfirm = true;
        this.els.btnResetTrophies.textContent = 'Click Again to Confirm Reset';
        setTimeout(() => {
          this._resetTrophyConfirm = false;
          if (this.els.btnResetTrophies) this.els.btnResetTrophies.textContent = 'Reset Trophies';
        }, 3200);
        return;
      }
      this._resetTrophyConfirm = false;
      this.els.btnResetTrophies.textContent = 'Reset Trophies';
      achievementStore.resetAll();
      this._syncTitleTrophyBadge();
      this._renderTrophiesModal();
    });
  }

  _syncTitleTrophyBadge() {
    if (!this.els.titleTrophyCount) return;
    const sum = achievementStore.getSummary();
    this.els.titleTrophyCount.textContent = `${sum.unlocked} / ${sum.total}`;
  }

  _openTrophiesModal() {
    this.els.titleModal.classList.add('hidden');
    this.els.trophiesModal?.classList.remove('hidden');
    this._renderTrophiesModal();
  }

  _closeTrophiesModal() {
    this.els.trophiesModal?.classList.add('hidden');
    this._syncTitleTrophyBadge();
    this.els.titleModal.classList.remove('hidden');
  }

  _renderTrophiesModal() {
    if (!this.els.trophiesGrid) return;
    const sum = achievementStore.getSummary();
    const pct = Math.round((sum.unlocked / Math.max(1, sum.total)) * 100);
    if (this.els.trophiesProgressLabel) {
      this.els.trophiesProgressLabel.textContent = `${sum.unlocked} / ${sum.total} Unlocked (${pct}%)`;
    }
    if (this.els.trophiesProgressFill) {
      this.els.trophiesProgressFill.style.width = `${pct}%`;
    }
    if (this.els.trophiesTierSummary) {
      this.els.trophiesTierSummary.innerHTML = TROPHY_TIERS.map((tier) => {
        const st = sum.byTier[tier.id] || { unlocked: 0, total: 0 };
        return `<span class="trophy-tier-chip" style="background:${tier.bgColor};color:${tier.darkColor};">${tier.label}: ${st.unlocked}/${st.total}</span>`;
      }).join('');
    }

    if (this.els.trophiesFilterBar) {
      const filters = [
        { id: 'all', label: `All (${sum.total})` },
        ...TROPHY_TIERS.map((t) => ({ id: t.id, label: `${t.label} (${t.difficultyHint})` })),
        { id: 'unlocked', label: `Unlocked (${sum.unlocked})` },
        { id: 'locked', label: `Locked (${sum.total - sum.unlocked})` },
      ];
      this.els.trophiesFilterBar.innerHTML = filters
        .map(
          (f) =>
            `<button type="button" class="theme-pill ${f.id === this.selectedTrophyFilter ? 'active' : ''}" data-trophy-filter="${f.id}">${f.label}</button>`
        )
        .join('');
    }

    const all = achievementStore.getAllWithStatus();
    const filtered = all.filter((item) => {
      switch (this.selectedTrophyFilter) {
        case 'all':
          return true;
        case 'unlocked':
          return item.unlocked;
        case 'locked':
          return !item.unlocked;
        default:
          return item.tier === this.selectedTrophyFilter;
      }
    });

    this.els.trophiesGrid.innerHTML = '';
    if (filtered.length === 0) {
      this.els.trophiesGrid.innerHTML =
        '<div class="tm-empty-note" style="padding:18px;grid-column:1/-1;text-align:center;">No trophies match this filter yet — jump into a match to start folding your collection!</div>';
      return;
    }

    for (const item of filtered) {
      const tier = item.tierMeta;
      const card = document.createElement('div');
      card.className = `trophy-card ${item.unlocked ? 'unlocked' : 'locked'}`;
      card.style.setProperty('--tier-color', item.unlocked ? tier.color : '#B5AA99');
      const statusText = item.unlocked
        ? item.timesEarned > 1
          ? `✓ Unlocked • Earned ${item.timesEarned}×`
          : '✓ Unlocked'
        : 'Locked';
      card.innerHTML = `
        <div class="trophy-card-medal">${getTrophyMedalSvg(item, item.unlocked)}</div>
        <div class="trophy-card-body">
          <div class="trophy-card-top">
            <span class="trophy-tier-pill" style="background:${tier.bgColor};color:${tier.darkColor};">${tier.label}</span>
            ${tier.replayDisplay ? '<span class="trophy-encore-tag" title="Also announced live on repeat feats">Live Encore</span>' : ''}
          </div>
          <div class="trophy-card-title">${this._escapeHtml(item.title)}</div>
          <div class="trophy-card-desc">${this._escapeHtml(item.desc)}</div>
          <div class="trophy-card-status">${statusText}</div>
        </div>
      `;
      this.els.trophiesGrid.appendChild(card);
    }
  }

  _enqueueTrophyToast(event) {
    if (!this.els.trophyToast || !event?.trophy) return;
    this.trophyToastQueue.push(event);
    if (!this.trophyToastActive) {
      this._drainTrophyToastQueue();
    }
  }

  _drainTrophyToastQueue() {
    if (this.trophyToastQueue.length === 0) {
      this.trophyToastActive = false;
      return;
    }
    this.trophyToastActive = true;
    const ev = this.trophyToastQueue.shift();
    const { trophy, tier, isFirstUnlock, timesEarned } = ev;

    this.els.trophyToast.style.setProperty('--tier-color', tier.color);
    this.els.trophyToastMedal.innerHTML = getTrophyMedalSvg(trophy, true);
    this.els.trophyToastKicker.textContent = isFirstUnlock
      ? 'TROPHY UNLOCKED!'
      : `ENCORE FEAT! (×${timesEarned})`;
    this.els.trophyToastKicker.style.color = tier.darkColor;
    this.els.trophyToastTier.textContent = tier.label;
    this.els.trophyToastTier.style.background = tier.bgColor;
    this.els.trophyToastTier.style.color = tier.darkColor;
    this.els.trophyToastTitle.textContent = trophy.title;
    this.els.trophyToastDesc.textContent = trophy.desc;

    sfx.playTrophy(tier.rank);
    this.els.trophyToast.classList.add('show');

    setTimeout(() => {
      this.els.trophyToast.classList.remove('show');
      setTimeout(() => {
        this._drainTrophyToastQueue();
      }, 340);
    }, 3400);
  }

  // ===========================================================================
  // CUSTOM LEVEL EDITOR UI & FULL-CUSTOM LEVEL LOADER
  // ===========================================================================

  _bindEditorEvents() {
    this.els.btnOpenEditor?.addEventListener('click', () => {
      this._openLevelEditor();
    });
    this.els.btnCmOpenEditor?.addEventListener('click', () => {
      this.els.customModal.classList.add('hidden');
      const selectedId = this.els.cmCustomLevel?.value || '';
      const existing = selectedId ? customLevelStore.getById(selectedId) : null;
      this._openLevelEditor(existing);
    });
    this.els.btnEdExit?.addEventListener('click', () => {
      this.els.btnEdExit.blur();
      this.els.editorLayer?.classList.add('hidden');
      this.els.titleModal.classList.remove('hidden');
      this.scene.exitLevelEditor();
    });
    this.els.btnEdPlay?.addEventListener('click', () => {
      this.els.btnEdPlay.blur();
      const saved = this.scene.saveCurrentEditorLevel();
      this.els.editorLayer?.classList.add('hidden');
      this.scene.isEditorMode = false;
      this.scene.fx?.clearAirstrikeReticle();
      if (saved) {
        const nextRules = matchConfigStore.updateRules({
          ...matchConfigStore.getRules(),
          customLevelId: saved.id,
        });
        this.customDraft = nextRules;
      }
      this._openCustomModal();
    });

    this.els.edLevelName?.addEventListener('input', () => {
      this.scene.setEditorLevelMeta({ name: this.els.edLevelName.value });
    });
    this.els.edTheme?.addEventListener('change', () => {
      this.scene.setEditorLevelMeta({ themeId: this.els.edTheme.value });
    });
    this.els.edBasePreset?.addEventListener('change', () => {
      this.scene.setEditorLevelMeta({ basePreset: this.els.edBasePreset.value });
    });

    this.els.btnEdNew?.addEventListener('click', () => {
      this.els.btnEdNew.blur();
      const fresh = customLevelStore.createBlank(
        this.els.edBasePreset?.value || 'flat_island',
        this.els.edTheme?.value || 'meadow'
      );
      this.scene.startLevelEditor(fresh);
      this._setEditorStatus('New canvas created');
    });
    this.els.btnEdLoad?.addEventListener('click', () => {
      this.els.btnEdLoad.blur();
      const id = this.els.edLoadSelect?.value;
      const lvl = customLevelStore.getById(id);
      if (lvl) {
        this.scene.startLevelEditor(lvl);
        this._setEditorStatus(`Loaded "${lvl.name}"`);
      }
    });
    this.els.btnEdSave?.addEventListener('click', () => {
      this.els.btnEdSave.blur();
      const saved = this.scene.saveCurrentEditorLevel();
      if (saved) {
        this._refreshEditorLevelSelects(saved.id);
        this._setEditorStatus(`Saved "${saved.name}"!`);
      }
    });
    this.els.btnEdDelete?.addEventListener('click', () => {
      this.els.btnEdDelete.blur();
      const id = this.els.edLoadSelect?.value;
      if (customLevelStore.delete(id)) {
        this._refreshEditorLevelSelects();
        this._setEditorStatus('Deleted saved level');
      } else {
        this._setEditorStatus('Sample level cannot be deleted');
      }
    });

    this.els.edToolGrid?.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-ed-tool]');
      if (!btn) return;
      btn.blur();
      this.scene.setEditorTool({ tool: btn.dataset.edTool });
    });
    this.els.edRadius?.addEventListener('input', () => {
      const r = Number(this.els.edRadius.value) || 54;
      if (this.els.edRadiusVal) this.els.edRadiusVal.textContent = `${r}px`;
      this.scene.setEditorTool({ radius: r });
    });
    this.els.edBiome?.addEventListener('change', () => {
      this.scene.setEditorTool({ biome: this.els.edBiome.value });
    });
    this.els.edRectW?.addEventListener('input', () => {
      const w = Number(this.els.edRectW.value) || 180;
      if (this.els.edRectWVal) this.els.edRectWVal.textContent = `${w}px`;
      this.scene.setEditorTool({ rectW: w });
    });
    this.els.edRectAng?.addEventListener('input', () => {
      const a = Number(this.els.edRectAng.value) || 0;
      if (this.els.edRectAngVal) this.els.edRectAngVal.textContent = `${a}°`;
      this.scene.setEditorTool({ rectAngle: a });
    });
    this.els.edBoulderSize?.addEventListener('input', () => {
      const r = Number(this.els.edBoulderSize.value) || 28;
      if (this.els.edBoulderVal) this.els.edBoulderVal.textContent = `${r}px`;
      this.scene.setEditorTool({ boulderSize: r });
    });
    this.els.edLightKind?.addEventListener('change', () => {
      this.scene.setEditorTool({ lightKind: this.els.edLightKind.value });
    });
    this.els.edPropKind?.addEventListener('change', () => {
      this.scene.setEditorTool({ propId: this.els.edPropKind.value });
    });
    this.els.edTodBar?.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-ed-phase]');
      if (!btn) return;
      btn.blur();
      this.scene.setEditorTool({ dayPhase: Number(btn.dataset.edPhase) || 0.18 });
    });
    this.els.btnEdUndo?.addEventListener('click', () => {
      this.els.btnEdUndo.blur();
      this.scene.editorUndo();
    });
    this.els.btnEdClear?.addEventListener('click', () => {
      this.els.btnEdClear.blur();
      this.scene.editorClear();
      this._setEditorStatus('Cleared strokes & elements');
    });

    window.addEventListener('keydown', (e) => {
      if (!this.scene.isEditorMode) return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        this.scene.editorUndo();
      }
    });
  }

  _setEditorStatus(msg) {
    if (!this.els.edStatus) return;
    this.els.edStatus.textContent = msg;
    clearTimeout(this._edStatusTimer);
    this._edStatusTimer = setTimeout(() => {
      if (this.els.edStatus) this.els.edStatus.textContent = '';
    }, 2600);
  }

  _refreshEditorLevelSelects(selectedId = '') {
    const levels = customLevelStore.getAll();
    if (this.els.edLoadSelect) {
      const cur = selectedId || this.els.edLoadSelect.value;
      this.els.edLoadSelect.innerHTML = levels
        .map(
          (l) =>
            `<option value="${l.id}">${this._escapeHtml(l.name)}${l.builtin ? ' ★' : ''}</option>`
        )
        .join('');
      if (cur && levels.some((l) => l.id === cur)) {
        this.els.edLoadSelect.value = cur;
      }
    }
    if (this.els.cmCustomLevel) {
      const curCm = this.customDraft?.customLevelId || '';
      this.els.cmCustomLevel.innerHTML =
        '<option value="">Procedural Map (Use Archetype Below)</option>' +
        levels
          .map(
            (l) =>
              `<option value="${l.id}">Custom: ${this._escapeHtml(l.name)}</option>`
          )
          .join('');
      this.els.cmCustomLevel.value = levels.some((l) => l.id === curCm) ? curCm : '';
    }
  }

  _openLevelEditor(level = null) {
    this.els.titleModal.classList.add('hidden');
    this.els.deathmatchModal?.classList.add('hidden');
    this.els.customModal.classList.add('hidden');
    this.els.hudLayer.classList.add('hidden');
    this.els.editorLayer?.classList.remove('hidden');
    const targetLevel = level || customLevelStore.getAll()[0] || null;
    this._refreshEditorLevelSelects(targetLevel?.id || '');
    this.scene.startLevelEditor(targetLevel);
  }

  updateEditorState({ level, tool, canUndo }) {
    if (!level || !tool) return;
    if (this.els.edLevelName && document.activeElement !== this.els.edLevelName) {
      this.els.edLevelName.value = level.name;
    }
    if (this.els.edTheme) this.els.edTheme.value = level.themeId;
    if (this.els.edBasePreset) this.els.edBasePreset.value = level.basePreset;
    if (this.els.edBiome) this.els.edBiome.value = tool.biome;
    if (this.els.edLightKind) this.els.edLightKind.value = tool.lightKind;
    if (this.els.edPropKind) this.els.edPropKind.value = tool.propId;
    if (this.els.btnEdUndo) this.els.btnEdUndo.disabled = !canUndo;

    if (this.els.edToolGrid) {
      for (const btn of this.els.edToolGrid.querySelectorAll('[data-ed-tool]')) {
        btn.classList.toggle('active', btn.dataset.edTool === tool.tool);
      }
    }
    if (this.els.edTodBar) {
      for (const btn of this.els.edTodBar.querySelectorAll('[data-ed-phase]')) {
        btn.classList.toggle(
          'active',
          Math.abs(Number(btn.dataset.edPhase) - (tool.dayPhase ?? 0.18)) < 0.08
        );
      }
    }

    const t = tool.tool;
    this.els.edOptBrush?.classList.toggle('hidden', t !== 'add' && t !== 'erase');
    this.els.edOptBiome?.classList.toggle('hidden', t !== 'add' && t !== 'rect');
    this.els.edOptRect?.classList.toggle('hidden', t !== 'rect');
    this.els.edOptBoulder?.classList.toggle('hidden', t !== 'boulder');
    this.els.edOptLight?.classList.toggle('hidden', t !== 'light');
    this.els.edOptProp?.classList.toggle('hidden', t !== 'prop');

    if (this.els.edCounts) {
      this.els.edCounts.textContent =
        `${level.strokes.length} strokes • ${level.boulders.length} boulders • ${level.lights.length}/16 lights • ${level.props.length} props`;
    }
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

  _restartCurrentMode() {
    if (typeof this.scene.replayLastSetup === 'function' && this.scene.lastMatchSetup) {
      this.scene.replayLastSetup();
      return;
    }
    if (this.scene.isTrainingMode && this.scene.activeTrainingScenario) {
      this.scene.reloadActiveTrainingScenario();
      return;
    }
    if (this.scene.isCustomMode) {
      this.scene.startMatch({ rules: matchConfigStore.getRules(), isCustomMode: true });
    } else {
      const rules = matchConfigStore.getRules();
      const matchup = teamStore.getMatchup();
      this.scene.startMatch({
        themeId: this.selectedTheme,
        teamCount: matchup.teamCount,
        teamAScrapCount: rules.teamAScrapCount,
        teamBScrapCount: rules.teamBScrapCount,
        teamCScrapCount: rules.teamCScrapCount,
        teamDScrapCount: rules.teamDScrapCount,
        isCustomMode: false,
      });
    }
  }

  _openCustomModal() {
    const rules = matchConfigStore.getRules();
    const matchup = teamStore.getMatchup();
    this.customDraft = normalizeMatchRules({ ...rules, teamCount: matchup.teamCount });
    this.els.titleModal.classList.add('hidden');
    this.els.customModal.classList.remove('hidden');
    this._refreshEditorLevelSelects();
    this._syncCustomModalUI();
  }

  _closeCustomModal() {
    this.els.customModal.classList.add('hidden');
    this._renderMatchupSelectors();
    this.els.titleModal.classList.remove('hidden');
  }

  _bindCustomModeEvents() {
    this.els.customPresetsBar.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-preset]');
      if (!btn) return;
      const preset = CUSTOM_MODE_PRESETS.find((p) => p.id === btn.dataset.preset);
      if (!preset) return;
      this.customDraft = normalizeMatchRules(preset.rules);
      this._syncCustomModalUI();
    });

    const bindVal = (el, key, parseFn = (v) => v) => {
      const evt = el.tagName === 'SELECT' ? 'change' : 'input';
      el.addEventListener(evt, () => {
        this.customDraft = normalizeMatchRules({
          ...this.customDraft,
          [key]: parseFn(el.value),
        });
        this._syncCustomModalUI();
      });
    };

    bindVal(this.els.cmCustomLevel, 'customLevelId');
    bindVal(this.els.cmTheme, 'themeId');
    bindVal(this.els.cmBiomeMix, 'biomeMix');
    bindVal(this.els.cmMapSize, 'mapSize');
    bindVal(this.els.cmArchetype, 'terrainArchetype');
    bindVal(this.els.cmTerrainPct, 'terrainPct', Number);
    bindVal(this.els.cmWaterPct, 'waterPct', Number);
    if (this.els.cmTeamCount) {
      this.els.cmTeamCount.addEventListener('change', () => {
        const count = Number(this.els.cmTeamCount.value) || 2;
        teamStore.setTeamCount(count);
        this.customDraft = normalizeMatchRules({ ...this.customDraft, teamCount: count });
        this._syncCustomModalUI();
      });
    }
    for (const slotId of TEAM_SLOT_IDS) {
      const ui = this.els.cmTeamSlots[slotId];
      if (!ui) continue;
      bindVal(ui.count, `${slotId}ScrapCount`, Number);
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

    this.els.btnCmReset.addEventListener('click', () => {
      this.customDraft = matchConfigStore.resetDefaults();
      teamStore.setTeamCount(this.customDraft.teamCount);
      this._syncCustomModalUI();
    });

    this.els.btnCmSave.addEventListener('click', () => {
      this.customDraft = matchConfigStore.updateRules(this.customDraft);
      teamStore.setTeamCount(this.customDraft.teamCount);
      this._closeCustomModal();
    });

    this.els.btnCmLaunch.addEventListener('click', () => {
      this.els.btnCmLaunch.blur();
      const saved = matchConfigStore.updateRules(this.customDraft);
      teamStore.setTeamCount(saved.teamCount);
      this.els.customModal.classList.add('hidden');
      this.els.titleModal.classList.add('hidden');
      this.els.teamsModal.classList.add('hidden');
      this.els.gameoverModal.classList.add('hidden');
      this.els.hudLayer.classList.remove('hidden');
      this.scene.startMatch({ rules: saved, isCustomMode: true });
    });
  }

  _syncCustomModalUI() {
    const r = this.customDraft;
    if (this.els.cmCustomLevel) {
      this._refreshEditorLevelSelects();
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
    if (this.els.cmTeamCount) this.els.cmTeamCount.value = String(teamCount);
    TEAM_SLOT_IDS.forEach((slotId, idx) => {
      const ui = this.els.cmTeamSlots[slotId];
      if (!ui) return;
      ui.box?.classList.toggle('hidden', idx >= teamCount);
      const cnt = r[`${slotId}ScrapCount`] ?? 4;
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
    this.els.cmSpawnLayout.value = r.spawnLayout;

    this.els.cmTurnTime.value = String(r.turnDuration);
    this.els.cmTurnTimeVal.textContent = `${r.turnDuration}s`;
    this.els.cmRetreatTime.value = String(r.retreatDuration);
    this.els.cmRetreatTimeVal.textContent = r.retreatDuration <= 0 ? '0s (None)' : `${r.retreatDuration.toFixed(1)}s`;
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
    // Match closest start time option
    const closestTime = START_TIME_OPTIONS.reduce((best, opt) =>
      Math.abs(opt.phase - r.startDayPhase) < Math.abs(best.phase - r.startDayPhase) ? opt : best
    );
    this.els.cmStartTime.value = String(closestTime.phase);

    this.els.cmSuddenDeath.value = String(r.suddenDeathTurn);
    this.els.cmSuddenDeathVal.textContent =
      r.suddenDeathTurn === 0 ? 'Off' : `Turn ${r.suddenDeathTurn}+`;
  }

  _formatDayPhaseLabel(phase) {
    const p = ((Number(phase) || 0) % 1 + 1) % 1;
    let label = 'Daytime';
    if (p < 0.14 || p > 0.92) label = 'Sunrise';
    else if (p < 0.38) label = 'Daytime';
    else if (p < 0.56) label = 'Sunset';
    else label = 'Midnight';
    return `${label} (${p.toFixed(2)})`;
  }

  _openTestCases(returnTarget = 'title') {
    this.tcReturnTarget = returnTarget;
    this.els.titleModal.classList.add('hidden');
    this.els.pauseModal.classList.add('hidden');
    this.els.testcaseModal.classList.remove('hidden');

    const canSnapshot = returnTarget === 'pause' && this.scene.matchRunning;
    this.els.btnTcSnapshot.classList.toggle('hidden', !canSnapshot);

    const all = testCaseStore.getAll();
    if (!this.editingTestCase || !all.some((tc) => tc.id === this.editingTestCase.id)) {
      this.editingTestCase = JSON.parse(JSON.stringify(all[0]));
    }
    this.els.tcStatus.textContent = '';
    this._renderTestCaseModal();
  }

  _closeTestCases() {
    this.els.testcaseModal.classList.add('hidden');
    if (this.tcReturnTarget === 'pause') {
      this.els.pauseModal.classList.remove('hidden');
    } else {
      this.els.titleModal.classList.remove('hidden');
    }
  }

  _bindTestCaseEvents() {
    this.els.btnTcNew.addEventListener('click', () => {
      this.editingTestCase = testCaseStore.createBlank();
      this.els.tcStatus.textContent = 'New draft ready — click Save Test Case to store.';
      this._renderTestCaseModal();
      this.els.tcNameInput.focus();
      this.els.tcNameInput.select();
    });

    this.els.btnTcSnapshot.addEventListener('click', () => {
      const snap = this.scene.captureLiveTestCase();
      const saved = testCaseStore.save(snap);
      this.editingTestCase = JSON.parse(JSON.stringify(saved));
      this.els.tcStatus.textContent = 'Live battlefield state saved!';
      this._renderTestCaseModal();
    });

    this.els.tcNameInput.addEventListener('input', () => {
      if (!this.editingTestCase) return;
      this.editingTestCase.name = this.els.tcNameInput.value;
    });

    this.els.tcThemeSelect.addEventListener('change', () => {
      if (!this.editingTestCase) return;
      this.editingTestCase.themeId = this.els.tcThemeSelect.value;
    });

    this.els.tcLayoutSelect.addEventListener('change', () => {
      if (!this.editingTestCase) return;
      this.editingTestCase.layout = this.els.tcLayoutSelect.value;
    });

    this.els.tcSeedInput.addEventListener('input', () => {
      if (!this.editingTestCase) return;
      this.editingTestCase.seed = Number(this.els.tcSeedInput.value) || 1024;
    });

    this.els.tcWindRange.addEventListener('input', () => {
      if (!this.editingTestCase) return;
      const w = Number(this.els.tcWindRange.value) || 0;
      this.editingTestCase.wind = w;
      this.els.tcWindVal.textContent = w > 0 ? `+${w} →` : w < 0 ? `${w} ←` : '0 (Calm)';
    });

    this.els.tcPhaseRange.addEventListener('input', () => {
      if (!this.editingTestCase) return;
      const ph = Number(this.els.tcPhaseRange.value) || 0;
      this.editingTestCase.dayPhase = ph;
      this.els.tcPhaseVal.textContent = this._formatDayPhaseLabel(ph);
    });

    this.els.btnTcAddCrater.addEventListener('click', () => {
      if (!this.editingTestCase) return;
      if (!Array.isArray(this.editingTestCase.craters)) this.editingTestCase.craters = [];
      const offset = (this.editingTestCase.craters.length % 5 - 2) * 90;
      this.editingTestCase.craters.push({ cx: 1440 + offset, cy: 810, r: 52 });
      this.els.tcCraterCount.textContent = `${this.editingTestCase.craters.length}`;
      this.els.tcStatus.textContent = `Added crater (${this.editingTestCase.craters.length} total).`;
    });

    this.els.btnTcClearCraters.addEventListener('click', () => {
      if (!this.editingTestCase) return;
      this.editingTestCase.craters = [];
      this.els.tcCraterCount.textContent = '0';
      this.els.tcStatus.textContent = 'Cleared pre-carved craters.';
    });

    this.els.btnTcAddScrap.addEventListener('click', () => {
      if (!this.editingTestCase) return;
      if (this.editingTestCase.scraps.length >= 12) {
        this.els.tcStatus.textContent = 'Maximum 12 Scraps per test case.';
        return;
      }
      const idx = this.editingTestCase.scraps.length;
      const sp = ALL_SPECIES_IDS[idx % ALL_SPECIES_IDS.length];
      const teamId = idx % 2 === 0 ? 'teamA' : 'teamB';
      this.editingTestCase.scraps.push({
        teamId,
        isAI: false,
        species: sp,
        name: SPECIES_CONFIG[sp].defaultName,
        x: Math.min(2200, 960 + idx * 120),
        y: 800,
        snapToGround: true,
        facing: teamId === 'teamA' ? 1 : -1,
        hp: 100,
        selectedWeaponIndex: 0,
        accessories: getDefaultAccessories(sp),
      });
      this._renderTestCaseScraps();
    });

    this.els.btnTcSave.addEventListener('click', () => {
      if (!this.editingTestCase) return;
      const wasPreset = !!this.editingTestCase.builtin;
      const saved = testCaseStore.save(this.editingTestCase);
      this.editingTestCase = JSON.parse(JSON.stringify(saved));
      this.els.tcStatus.textContent = wasPreset
        ? 'Saved as new custom test case!'
        : 'Test case saved!';
      this._renderTestCaseModal();
    });

    this.els.btnTcDelete.addEventListener('click', () => {
      if (!this.editingTestCase || this.editingTestCase.builtin) return;
      if (testCaseStore.delete(this.editingTestCase.id)) {
        const all = testCaseStore.getAll();
        this.editingTestCase = JSON.parse(JSON.stringify(all[0]));
        this.els.tcStatus.textContent = 'Deleted custom test case.';
        this._renderTestCaseModal();
      }
    });

    this.els.btnTcRun.addEventListener('click', () => {
      if (!this.editingTestCase) return;
      this.els.btnTcRun.blur();
      this.els.testcaseModal.classList.add('hidden');
      this.els.titleModal.classList.add('hidden');
      this.els.pauseModal.classList.add('hidden');
      this.els.gameoverModal.classList.add('hidden');
      this.els.hudLayer.classList.remove('hidden');
      this.scene.startTestCase(this.editingTestCase);
    });
  }

  _renderTestCaseModal() {
    const all = testCaseStore.getAll();
    this.els.tcList.innerHTML = '';

    for (const tc of all) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `tm-team-item ${this.editingTestCase?.id === tc.id ? 'selected' : ''}`;
      btn.innerHTML = `
        <span class="tm-item-name">${this._escapeHtml(tc.name)}</span>
        <span class="tm-item-meta">
          <span class="tc-badge ${tc.builtin ? '' : 'saved'}">${tc.builtin ? 'Preset' : 'Saved'}</span>
          <span>${tc.scraps.length} Scraps • ${tc.craters.length} craters</span>
        </span>
      `;
      btn.addEventListener('click', () => {
        this.editingTestCase = JSON.parse(JSON.stringify(tc));
        this.els.tcStatus.textContent = '';
        this._renderTestCaseModal();
      });
      this.els.tcList.appendChild(btn);
    }

    const tc = this.editingTestCase;
    if (!tc) return;

    this.els.tcNameInput.value = tc.name;
    this.els.tcThemeSelect.value = tc.themeId || 'meadow';
    this.els.tcLayoutSelect.value = tc.layout || 'flat_cliff';
    this.els.tcSeedInput.value = tc.seed || 1024;
    this.els.tcWindRange.value = tc.wind || 0;
    this.els.tcWindVal.textContent =
      tc.wind > 0 ? `+${tc.wind} →` : tc.wind < 0 ? `${tc.wind} ←` : '0 (Calm)';
    this.els.tcPhaseRange.value = tc.dayPhase ?? 0.16;
    this.els.tcPhaseVal.textContent = this._formatDayPhaseLabel(tc.dayPhase ?? 0.16);
    this.els.tcCraterCount.textContent = `${(tc.craters || []).length}`;
    this.els.btnTcDelete.disabled = !!tc.builtin;
    this.els.btnTcSave.textContent = tc.builtin ? 'Save Copy' : 'Save Test Case';

    this._renderTestCaseScraps();
  }

  _renderTestCaseScraps() {
    const tc = this.editingTestCase;
    if (!tc) return;
    this.els.tcScrapCount.textContent = `${tc.scraps.length}`;
    this.els.tcScrapsList.innerHTML = '';

    const speciesOptions = ALL_SPECIES_IDS.map(
      (id) => `<option value="${id}">${SPECIES_CONFIG[id].label}</option>`
    ).join('');

    tc.scraps.forEach((sc, idx) => {
      const row = document.createElement('div');
      row.className = 'tc-scrap-row';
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
      btnDel.disabled = tc.scraps.length <= 1;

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
        sc.x = Number(inpX.value) || 1200;
        sc.snapToGround = true;
      });
      selFace.addEventListener('change', () => { sc.facing = Number(selFace.value); });
      inpHp.addEventListener('input', () => { sc.hp = Number(inpHp.value) || 100; });
      selWpn.addEventListener('change', () => { sc.selectedWeaponIndex = Number(selWpn.value) || 0; });
      btnDel.addEventListener('click', () => {
        if (tc.scraps.length <= 1) return;
        tc.scraps.splice(idx, 1);
        this._renderTestCaseScraps();
      });

      this.els.tcScrapsList.appendChild(row);
    });
  }

  setPaused(isPaused) {
    this.els.pauseModal.classList.toggle('hidden', !isPaused);
    if (!isPaused && this.els.testcaseModal) {
      this.els.testcaseModal.classList.add('hidden');
    }
    if (this.els.btnPauseReloadTc) {
      this.els.btnPauseReloadTc.classList.toggle('hidden', !this.scene.activeTestCase);
    }
    if (this.els.btnPauseTrainingMenu) {
      this.els.btnPauseTrainingMenu.classList.toggle('hidden', !this.scene.isTrainingMode);
    }
    if (this.els.btnPauseNewMap) {
      this.els.btnPauseNewMap.textContent = this.scene.isTrainingMode
        ? 'Reset Training Drill'
        : 'Restart (New Map)';
    }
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

  showTurnEndNotice({ kicker, message }) {
    if (!this.els.turnEndNotice) return;
    if (this.els.turnEndKicker) {
      this.els.turnEndKicker.textContent = kicker || 'DAMAGE TAKEN — TURN ENDED';
    }
    if (this.els.turnEndMessage) {
      this.els.turnEndMessage.textContent = message || 'Your turn ended after taking damage.';
    }
    this.els.turnEndNotice.classList.add('show');
    clearTimeout(this.turnEndNoticeTimeout);
    this.turnEndNoticeTimeout = setTimeout(() => {
      this.els.turnEndNotice?.classList.remove('show');
    }, 2600);
  }

  showGameOver({
    winnerSlot,
    activeSlotIds = null,
    slotConfigs,
    matchLog,
    stats,
    matchSummary = null,
    matchTrophies = [],
  }) {
    this.els.airstrikeHint.classList.add('hidden');
    this._renderMatchupSelectors();
    this._syncTitleTrophyBadge();

    const slots =
      Array.isArray(activeSlotIds) && activeSlotIds.length > 0
        ? activeSlotIds
        : TEAM_SLOT_IDS.filter((id) => slotConfigs?.[id]);

    const summary = matchSummary || {
      turns: stats?.turns || 0,
      durationSec: 0,
      themeName: stats?.themeName || 'Meadow',
      modeLabel: 'Standard Deathmatch',
      totalShots: 0,
      totalDamage: 0,
      totalKills: 0,
      drownings: 0,
      fallDamageTotal: 0,
      replayLabel: 'Replay Same Setup',
      playerOutcome: winnerSlot && winnerSlot !== 'draw' ? 'victory' : 'draw',
      teamRows: slots.map((slotId) => ({
        slotId,
        name: slotConfigs?.[slotId]?.name || slotId,
        isAI: !!slotConfigs?.[slotId]?.isAI,
        isWinner: winnerSlot === slotId,
        damage: matchLog?.[slotId]?.damage || 0,
        selfDamage: matchLog?.[slotId]?.selfDamage || 0,
        totalKills: matchLog?.[slotId]?.totalKills || 0,
        drownKills: matchLog?.[slotId]?.drownKills || 0,
        weaponKills: matchLog?.[slotId]?.weaponKills || {},
        shotsFired: matchLog?.[slotId]?.shotsFired || 0,
        shotsHit: matchLog?.[slotId]?.shotsHit || 0,
        accuracyPct: null,
        biggestHit: matchLog?.[slotId]?.biggestHit || 0,
        survivors: 0,
        startingCount: 0,
        remainingHp: 0,
      })),
      highlights: {},
    };

    const winnerCfg = winnerSlot && winnerSlot !== 'draw' ? slotConfigs?.[winnerSlot] : null;
    if (winnerCfg) {
      const pal = TEAMS[winnerSlot] || TEAMS.teamA;
      const others = slots
        .filter((id) => id !== winnerSlot && slotConfigs[id])
        .map((id) => slotConfigs[id].name);
      const othersText =
        others.length === 1
          ? others[0]
          : others.length > 1
            ? `${others.slice(0, -1).join(', ')} & ${others[others.length - 1]}`
            : 'all rivals';
      switch (summary.playerOutcome) {
        case 'defeat':
          this.els.gameoverKicker.textContent = 'Match Defeat';
          break;
        case 'cpu_win':
          this.els.gameoverKicker.textContent = 'Exhibition Complete';
          break;
        default:
          this.els.gameoverKicker.textContent = 'Scraps Victory!';
          break;
      }
      this.els.gameoverTitle.textContent = `${winnerCfg.name} Wins!`;
      this.els.gameoverTitle.style.color = pal.colorDark;
      this.els.gameoverSub.textContent = `Outplayed ${othersText} on ${summary.themeName} (${summary.modeLabel}).`;
    } else {
      this.els.gameoverKicker.textContent = 'Mutual Confetti!';
      this.els.gameoverTitle.textContent = 'It’s a Draw!';
      this.els.gameoverTitle.style.color = '#3A2A20';
      this.els.gameoverSub.textContent = `Every Scrap splashed out on ${summary.themeName} (${summary.modeLabel})!`;
    }

    const fmtDuration = (sec) => {
      const s = Math.max(0, Math.round(sec || 0));
      const m = Math.floor(s / 60);
      const r = s % 60;
      return `${m}:${String(r).padStart(2, '0')}`;
    };

    if (this.els.victoryStats) {
      const overviewBoxes = [
        { val: summary.turns, lbl: 'Turns' },
        { val: fmtDuration(summary.durationSec), lbl: 'Duration' },
        { val: summary.totalShots, lbl: 'Shots Fired' },
        { val: summary.totalDamage, lbl: 'Total Damage' },
        { val: summary.totalKills, lbl: 'Eliminations' },
      ];
      if (summary.drownings > 0) {
        overviewBoxes.push({ val: summary.drownings, lbl: 'Drownings' });
      }
      this.els.victoryStats.innerHTML = overviewBoxes
        .map(
          (b) =>
            `<div class="stat-box"><div class="stat-num">${b.val}</div><div class="stat-lbl">${b.lbl}</div></div>`
        )
        .join('');
    }

    if (this.els.gameoverTeamGrid) {
      this.els.gameoverTeamGrid.innerHTML = (summary.teamRows || [])
        .map((row) => {
          const pal = TEAMS[row.slotId] || TEAMS.teamA;
          const killParts = [];
          if (row.drownKills > 0) killParts.push(`${row.drownKills} drown`);
          for (const [wId, cnt] of Object.entries(row.weaponKills || {})) {
            killParts.push(`${cnt}× ${WEAPON_DISPLAY_NAMES[wId] || wId}`);
          }
          const accText = row.accuracyPct !== null ? `${row.accuracyPct}%` : '—';
          const badgeHtml = row.isWinner
            ? '<span class="gameover-team-badge winner">Winner</span>'
            : `<span class="gameover-team-badge">${row.isAI ? 'CPU' : 'Human'}</span>`;
          const survText = `${row.survivors}/${row.startingCount} left (${row.remainingHp} HP)`;
          const details = [
            `Survivors: ${survText}`,
            row.biggestHit > 0 ? `Best Hit: ${row.biggestHit}` : null,
            killParts.length ? `KOs: ${killParts.join(', ')}` : 'No KOs',
          ]
            .filter(Boolean)
            .join(' • ');

          return `
            <div class="gameover-team-card${row.isWinner ? ' is-winner' : ''}" style="border-top-color:${pal.color};">
              <div class="gameover-team-head">
                <span class="gameover-team-name" style="color:${pal.colorDark};">${this._escapeHtml(row.name)}</span>
                ${badgeHtml}
              </div>
              <div class="gameover-team-metrics">
                <div class="gameover-metric">
                  <div class="gameover-metric-val" style="color:${pal.colorDark};">${row.damage}</div>
                  <div class="gameover-metric-lbl">Damage</div>
                </div>
                <div class="gameover-metric">
                  <div class="gameover-metric-val">${row.totalKills}</div>
                  <div class="gameover-metric-lbl">KOs</div>
                </div>
                <div class="gameover-metric">
                  <div class="gameover-metric-val">${accText}</div>
                  <div class="gameover-metric-lbl">Accuracy</div>
                </div>
              </div>
              <div class="gameover-team-foot">${this._escapeHtml(details)}</div>
            </div>
          `;
        })
        .join('');
    }

    if (this.els.gameoverHighlights) {
      const chips = [];
      const hl = summary.highlights || {};
      if (hl.mvpScrap) {
        const spName = SPECIES_CONFIG[hl.mvpScrap.species]?.label || hl.mvpScrap.species;
        chips.push(
          `<span class="gameover-highlight-chip"><strong>MVP:</strong> ${this._escapeHtml(hl.mvpScrap.name)} (${this._escapeHtml(spName)}) — ${hl.mvpScrap.damageDealt} dmg${hl.mvpScrap.kills > 0 ? `, ${hl.mvpScrap.kills} KO` : ''}</span>`
        );
      }
      if (hl.biggestHit) {
        chips.push(
          `<span class="gameover-highlight-chip"><strong>Biggest Hit:</strong> ${hl.biggestHit.amount} dmg by ${this._escapeHtml(hl.biggestHit.attackerName)} (${this._escapeHtml(hl.biggestHit.weaponName)})</span>`
        );
      }
      if (hl.deadliestWeapon) {
        const detail =
          hl.deadliestWeapon.kills > 0
            ? `${hl.deadliestWeapon.kills} KO`
            : `${hl.deadliestWeapon.damage} dmg`;
        chips.push(
          `<span class="gameover-highlight-chip"><strong>Top Weapon:</strong> ${this._escapeHtml(hl.deadliestWeapon.name)} (${detail})</span>`
        );
      }
      if (summary.fallDamageTotal > 0) {
        chips.push(
          `<span class="gameover-highlight-chip"><strong>Fall Damage:</strong> ${summary.fallDamageTotal} total</span>`
        );
      }
      if (chips.length > 0) {
        this.els.gameoverHighlights.innerHTML = chips.join('');
        this.els.gameoverHighlights.classList.remove('hidden');
      } else {
        this.els.gameoverHighlights.classList.add('hidden');
      }
    }

    if (this.els.btnPlayAgain) {
      this.els.btnPlayAgain.textContent = summary.replayLabel || 'Replay Same Setup';
    }

    if (this.els.gameoverTrophies) {
      if (Array.isArray(matchTrophies) && matchTrophies.length > 0) {
        this.els.gameoverTrophies.classList.remove('hidden');
        this.els.gameoverTrophies.innerHTML = `
          <div class="gameover-trophies-head">Trophies Earned This Match (${matchTrophies.length})</div>
          <div class="gameover-trophies-list">
            ${matchTrophies
              .map(
                (ev) =>
                  `<span class="gameover-trophy-chip" style="background:${ev.tier.bgColor};color:${ev.tier.darkColor};">${ev.isFirstUnlock ? '★' : '↻'} ${this._escapeHtml(ev.trophy.title)}</span>`
              )
              .join('')}
          </div>
        `;
      } else {
        this.els.gameoverTrophies.classList.add('hidden');
      }
    }

    this.els.gameoverModal.classList.remove('hidden');
  }

  updateState(state) {
    const activeSlots = Array.isArray(state.activeSlotIds) && state.activeSlotIds.length
      ? state.activeSlotIds
      : ['teamA', 'teamB'];
    const teamsBySlot = {};
    if (Array.isArray(state.teams)) {
      for (const t of state.teams) teamsBySlot[t.slotId] = t;
    }

    const activeTurnSlot = state.activeScrap?.teamId || null;
    for (const slotId of TEAM_SLOT_IDS) {
      const panel = this.els.hudPanels[slotId];
      if (!panel?.card) continue;
      const isParticipating = activeSlots.includes(slotId);
      panel.card.classList.toggle('hidden', !isParticipating);
      if (!isParticipating) continue;

      const info = teamsBySlot[slotId];
      const cfg = info?.config || state.slotConfigs?.[slotId];
      if (cfg && panel.name) {
        panel.name.textContent = `${cfg.name} (${formatTeamRole(cfg)})`;
      }
      const hp = info ? info.hp : slotId === 'teamA' ? state.teamAHp : state.teamBHp;
      const maxHp = info
        ? info.maxHp
        : slotId === 'teamA'
          ? state.maxTeamAHp || state.maxTeamHp || 400
          : state.maxTeamBHp || state.maxTeamHp || 400;
      const alive = info ? info.alive : slotId === 'teamA' ? state.teamAAlive : state.teamBAlive;
      const total = info ? info.total : slotId === 'teamA' ? state.teamATotal || 4 : state.teamBTotal || 4;
      const pct = Math.max(0, Math.min(100, (hp / Math.max(1, maxHp)) * 100));
      if (panel.hpFill) panel.hpFill.style.width = `${pct}%`;
      if (panel.pips) this._renderPips(panel.pips, alive, slotId, total);
      panel.card.classList.toggle('active-turn', activeTurnSlot === slotId && alive > 0);
      panel.card.classList.toggle('eliminated', alive <= 0);
    }

    this.els.timerCard.classList.remove('urgent', 'retreat', 'training');
    if (state.isTrainingMode) {
      this.els.timerCard.classList.add('training');
      this.els.timerLabel.textContent = state.phase === 'RETREAT' ? 'RETREAT' : 'DRILL';
      this.els.timerValue.textContent =
        state.phase === 'RETREAT' ? `${Math.max(0, Math.ceil(state.retreatTimer))}s` : '∞';
    } else if (state.phase === 'RETREAT') {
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

    if (this.els.trainingGuideBox) {
      if (state.isTrainingMode && state.trainingScenario) {
        if (this.lastRenderedTrainingId !== state.trainingScenario.id) {
          this._renderTrainingGuide(state.trainingScenario);
        }
        this.els.trainingGuideBox.classList.remove('hidden');
      } else {
        this.els.trainingGuideBox.classList.add('hidden');
        this.lastRenderedTrainingId = null;
      }
    }
    if (this.els.btnNewMap) {
      this.els.btnNewMap.textContent = state.isTrainingMode ? 'Reset Drill' : 'New Map';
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
      !state.isTrainingMode &&
      state.activeScrap &&
      !state.activeScrap.isAI &&
      (state.phase === 'PLAYING' || state.phase === 'RETREAT');
    this.els.btnSkip.disabled = !isHumanControl;
    this.els.btnSkip.style.opacity = isHumanControl ? '1' : '0.45';
    this.els.btnSkip.classList.toggle('hidden', !!state.isTrainingMode);

    const sc = state.activeScrap;
    if (sc) {
      this.els.activeSpecies.textContent = sc.speciesLabel.toUpperCase();
      this.els.activeName.textContent = sc.name;
      this.els.activeName.className = `badge-name ${sc.teamId}`;

      if (sc.surfaceBiome && this.els.surfaceBiomePill) {
        this.els.surfaceBiomeIcon.textContent = sc.surfaceBiome.icon || '🌿';
        this.els.surfaceBiomeName.textContent = sc.surfaceBiome.label || 'Lush Grass';
        this.els.surfaceBiomeEffect.textContent = sc.surfaceBiome.effectHint || '';
        this.els.surfaceBiomePill.style.background = sc.surfaceBiome.badgeBg || '#E6F2DF';
        this.els.surfaceBiomePill.style.color = sc.surfaceBiome.badgeColor || '#3B6332';
      }

      const selectedWeapon = sc.weapons[sc.selectedWeaponIndex];
      if (selectedWeapon) {
        const tag = selectedWeapon.utility
          ? 'Utility'
          : selectedWeapon.shared
            ? 'Shared'
            : `${sc.speciesLabel} Unique`;
        this.els.weaponDesc.innerHTML = `<strong>${selectedWeapon.name}</strong> (${tag}): ${selectedWeapon.desc}`;
      }

      const showAirHint =
        !sc.isAI && state.phase === 'PLAYING' && selectedWeapon?.targetMap;
      if (showAirHint) {
        switch (selectedWeapon.kind) {
          case 'barrier':
            this.els.airstrikeHint.textContent =
              'Aim ↑/↓ to rotate wooden barrier • Click (or press Space) inside the dashed ring to build!';
            break;
          default:
            this.els.airstrikeHint.textContent =
              'Click anywhere on the battlefield (or press Space) to call Paper Airplane Airstrike!';
            break;
        }
      }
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

  _renderPips(container, aliveCount, slotId, totalCount = 4) {
    const slots = Math.max(1, Math.min(8, totalCount));
    let html = '';
    for (let i = 0; i < slots; i++) {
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
        w.utility ? 'utility' : !w.shared ? 'unique' : '',
        isSelected ? 'selected' : '',
        sc.teamId !== 'teamA' ? `${sc.teamId}-active` : '',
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
