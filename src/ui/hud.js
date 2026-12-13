'use strict';

import { getWeaponIconSvg } from '../art/weaponArt.js';
import { TEAM_SLOT_IDS } from '../game/constants.js';
import { teamStore } from '../game/teamStore.js';
import { matchConfigStore } from '../game/matchConfig.js';
import { formatTeamRole } from './uiUtils.js';
import { SettingsUI } from './settingsUI.js';
import { TrophiesUI } from './trophiesUI.js';
import { TrainingUI } from './trainingUI.js';
import { TeamManagerUI } from './teamManagerUI.js';
import { CustomModeUI } from './customModeUI.js';
import { LevelEditorUI } from './levelEditorUI.js';
import { DebugMenuUI } from './debugMenuUI.js';
import { DebugShowcaseUI } from './debugShowcaseUI.js';
import { TestCasesUI } from './testCasesUI.js';
import { GameOverUI } from './gameOverUI.js';
import { ActionReplayUI } from './actionReplayUI.js';
import { LoadingUI } from './loadingUI.js';
import { PerfOverlayUI } from './perfOverlayUI.js';

const PINWHEEL_SPIN_SCALE = 0.045;
const WIND_CALM_THRESHOLD = 10;
const WIND_DISPLAY_DIVISOR = 10;
const URGENT_TIMER_SECS = 5;
const TURN_BANNER_DURATION_MS = 1500;
const TURN_END_NOTICE_DURATION_MS = 2600;
const DEFAULT_MAX_TEAM_HP = 400;
const MIN_TEAM_PIPS = 1;
const MAX_TEAM_PIPS = 8;

const TITLE_ONE_LINER_JOKES = Object.freeze([
  'Rock beats scissors, rocket beats paper, ocean beats everyone.',
  'Because nothing says tactical warfare like a capybara with a melon mortar.',
  'Keep your Scraps dry — cardboard does not float.',
  'Aim carefully. The wind holds a personal grudge.',
  '100% recycled cardstock, 0% OSHA compliance.',
  'If your grenade bounces back, pretend it was part of a 3-turn plan.',
  'Scientifically proven: sloths are terrifying when handed heavy artillery.',
  'Please do not fold, spindle, or blow up your own teammates.',
  'Now with extra bouncy grappling hooks for dignified cliff faceplants.',
  'Glass hills: gorgeous in the sunlight, terrible for hiding behind.',
  'A gentle reminder that minimum-charge rockets explode right at your feet.',
  'Paper cuts hurt. Cardboard bazookas hurt slightly more.',
  'Built for chill lo-fi beats and catastrophic cratering.',
  'Digging a tunnel with a paper shovel: somehow still safer than standing near water.',
  'Every giraffe here is strictly certified in unlicensed air-support.',
  'No real animals were harmed — just several reams of heavy cardstock.',
  'When in doubt, build a wooden barrier and hope nobody brought a mortar.',
  'The fox brought a boomerang. The boomerang had other plans.',
  'Caution: steep slopes may convert dignified combatants into floppy ragdolls.',
  'Slingshots ignore the wind. Gravity, unfortunately, does not ignore you.',
  'Where tactical genius meets accidentally tapping Spacebar too early.',
  'Tear along the dotted line — or just use a giant pinecone.',
  'Warning: may contain traces of explosive origami and questionable physics.',
  'Why did the kangaroo cross the island? Backflip plus questionable wind.',
]);

/**
 * PaperHUD: live Battle HUD overlay (team health bars, turn timer, wind pinwheel,
 * time-of-day badge, surface biome badge, weapon dock, banners, pause modal) and
 * top-level navigation coordinator for all per-mode UI modules.
 */
export class PaperHUD {
  constructor(scene) {
    this.scene = scene;
    this.pinwheelAngle = 0;
    this.currentWind = 0;
    this.bannerTimeout = null;
    this.turnEndNoticeTimeout = null;
    this.lastRenderedWeaponKey = '';

    this.els = {
      hudLayer: document.getElementById('hud-layer'),
      titleModal: document.getElementById('title-modal'),
      pauseModal: document.getElementById('pause-modal'),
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
      aiDemoCard: document.getElementById('ai-demo-card'),
      aiDemoSpeeds: document.getElementById('ai-demo-speeds'),
      activeSpecies: document.getElementById('active-species'),
      activeName: document.getElementById('active-name'),
      weaponSlots: document.getElementById('weapon-slots'),
      weaponDesc: document.getElementById('weapon-desc'),
      surfaceBiomePill: document.getElementById('surface-biome-pill'),
      surfaceBiomeIcon: document.getElementById('surface-biome-icon'),
      surfaceBiomeName: document.getElementById('surface-biome-name'),
      surfaceBiomeEffect: document.getElementById('surface-biome-effect'),

      btnPause: document.getElementById('btn-pause'),
      btnResume: document.getElementById('btn-resume'),
      btnPauseReloadTc: document.getElementById('btn-pause-reload-tc'),
      btnPauseTrainingMenu: document.getElementById('btn-pause-training-menu'),
      btnPauseNewMap: document.getElementById('btn-pause-newmap'),
      btnPauseTitle: document.getElementById('btn-pause-title'),
      btnSkip: document.getElementById('btn-skip'),
      btnNewMap: document.getElementById('btn-newmap'),
      titleJoke: document.getElementById('title-joke'),
    };

    this._lastTitleJokeIdx = -1;
    this._refreshTitleJoke();

    this.nav = this._createNavigationBridge();

    this.settingsUI = new SettingsUI(scene, this.nav);
    this.trophiesUI = new TrophiesUI(this.nav);
    this.teamManagerUI = new TeamManagerUI(scene, this.nav);
    this.trainingUI = new TrainingUI(scene, this.nav);
    this.customModeUI = new CustomModeUI(scene, this.nav);
    this.levelEditorUI = new LevelEditorUI(scene, this.nav);
    this.debugShowcaseUI = new DebugShowcaseUI(this.nav);
    this.testCasesUI = new TestCasesUI(scene, this.nav);
    this.gameOverUI = new GameOverUI(this.nav);
    this.actionReplayUI = new ActionReplayUI(scene, this.nav);
    this.loadingUI = new LoadingUI();
    this.perfUI = new PerfOverlayUI(scene, () => this.debugMenuUI?.syncPerfStatus());
    this.debugMenuUI = new DebugMenuUI(this.nav, {
      debugShowcaseUI: this.debugShowcaseUI,
      testCasesUI: this.testCasesUI,
      perfUI: this.perfUI,
    });

    this._bindBattleControls();
    this._animatePinwheel();
  }

  _refreshTitleJoke() {
    const el = this.els.titleJoke;
    if (!el || !TITLE_ONE_LINER_JOKES.length) return;
    let idx = Math.floor(Math.random() * TITLE_ONE_LINER_JOKES.length);
    if (TITLE_ONE_LINER_JOKES.length > 1 && idx === this._lastTitleJokeIdx) {
      idx = (idx + 1) % TITLE_ONE_LINER_JOKES.length;
    }
    this._lastTitleJokeIdx = idx;
    el.textContent = TITLE_ONE_LINER_JOKES[idx];
  }

  _createNavigationBridge() {
    return {
      showTitleModal: () => {
        this._refreshTitleJoke();
        this.els.titleModal?.classList.remove('hidden');
      },
      hideTitleModal: () => this.els.titleModal?.classList.add('hidden'),
      showDebugMenu: () => {
        if (this.debugMenuUI?.debugEnabled) {
          this.debugMenuUI.open();
        } else {
          this._refreshTitleJoke();
          this.els.titleModal?.classList.remove('hidden');
        }
      },
      hideDebugMenu: () => this.debugMenuUI?.hideModal(),
      showPauseModal: () => this.els.pauseModal?.classList.remove('hidden'),
      hidePauseModal: () => this.els.pauseModal?.classList.add('hidden'),
      showGameOverModal: () => this.gameOverUI.showModal(),
      hideAirstrikeHint: () => this.els.airstrikeHint?.classList.add('hidden'),
      hideOverlaysForModal: () => {
        this.els.titleModal?.classList.add('hidden');
        this.els.pauseModal?.classList.add('hidden');
        this.gameOverUI.hideModal();
        this.teamManagerUI.hideModals();
        this.settingsUI.hideModal();
        this.debugMenuUI?.hideModal();
      },
      hideOverlaysForEditor: () => {
        this.els.titleModal?.classList.add('hidden');
        this.els.pauseModal?.classList.add('hidden');
        this.els.hudLayer?.classList.add('hidden');
        this.gameOverUI.hideModal();
        this.teamManagerUI.hideModals();
        this.settingsUI.hideModal();
        this.trainingUI.hideAll();
        this.customModeUI.hideModal();
        this.debugMenuUI?.hideModal();
        this.debugShowcaseUI.hideModal();
        this.testCasesUI.hideModal();
      },
      enterBattleView: () => {
        this.els.titleModal?.classList.add('hidden');
        this.els.pauseModal?.classList.add('hidden');
        this.gameOverUI.hideModal();
        this.teamManagerUI.hideModals();
        this.settingsUI.hideModal();
        this.customModeUI.hideModal();
        this.debugMenuUI?.hideModal();
        this.debugShowcaseUI.hideModal();
        this.testCasesUI.hideModal();
        this.els.hudLayer?.classList.remove('hidden');
      },
      openCustomModal: (customLevelId = null) => this.customModeUI.openModal(customLevelId),
      openLevelEditor: (level = null) => this.levelEditorUI.open(level),
      refreshCustomLevels: () => this.customModeUI.refreshCustomLevelDropdown(),
      refreshMatchupSelectors: () => this.teamManagerUI.renderMatchupSelectors(),
      syncTitleTrophyBadge: () => this.trophiesUI.syncTitleBadge(),
      hideHudForReplay: () => {
        this.els.hudLayer?.classList.add('hidden');
        this.els.airstrikeHint?.classList.add('hidden');
        this.gameOverUI.hideModal();
      },
      watchWinningReplay: () => {
        this.els.hudLayer?.classList.add('hidden');
        this.scene.playWinningReplay();
      },
      restartCurrentMode: () => this._restartCurrentMode(),
      returnToTitleMenu: () => this._returnToTitleMenu(),
    };
  }

  _bindBattleControls() {
    this.els.btnSkip?.addEventListener('click', () => {
      this.els.btnSkip.blur();
      if (this.scene.activeCharacter && !this.scene.activeCharacter.isAI) {
        this.scene.endTurnEarly();
      }
    });

    this.els.btnNewMap?.addEventListener('click', () => {
      this.els.btnNewMap.blur();
      this.gameOverUI.hideModal();
      this.els.pauseModal?.classList.add('hidden');
      this._restartCurrentMode();
    });

    this.els.btnPause?.addEventListener('click', () => {
      this.els.btnPause.blur();
      this.scene.togglePause();
    });

    this.els.btnResume?.addEventListener('click', () => {
      this.els.btnResume.blur();
      this.scene.setPaused(false);
    });

    this.els.btnPauseNewMap?.addEventListener('click', () => {
      this.els.btnPauseNewMap.blur();
      this.els.pauseModal?.classList.add('hidden');
      this._restartCurrentMode();
    });

    this.els.btnPauseTitle?.addEventListener('click', () => {
      this.els.btnPauseTitle.blur();
      this._returnToTitleMenu();
    });

    this.els.aiDemoSpeeds?.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-demo-speed]');
      if (!btn) return;
      btn.blur();
      const speed = Number(btn.dataset.demoSpeed) || 1;
      if (typeof this.scene.setDemoSpeed === 'function') {
        this.scene.setDemoSpeed(speed);
      }
    });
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
        themeId: this.teamManagerUI.selectedTheme,
        teamCount: matchup.teamCount,
        teamACharacterCount: rules.teamACharacterCount,
        teamBCharacterCount: rules.teamBCharacterCount,
        teamCCharacterCount: rules.teamCCharacterCount,
        teamDCharacterCount: rules.teamDCharacterCount,
        isCustomMode: false,
      });
    }
  }

  _returnToTitleMenu() {
    this.els.pauseModal?.classList.add('hidden');
    this.els.hudLayer?.classList.add('hidden');
    this.gameOverUI.hideModal();
    this.teamManagerUI.hideModals();
    this.settingsUI.hideModal();
    this.trainingUI.hideAll();
    this.customModeUI.hideModal();
    this.debugMenuUI?.hideModal();
    this.debugShowcaseUI.hideModal();
    this.testCasesUI.hideModal();
    this.actionReplayUI.hide();
    this.levelEditorUI.els.layer?.classList.add('hidden');
    this.teamManagerUI.renderMatchupSelectors();
    this.trophiesUI.syncTitleBadge();
    this._refreshTitleJoke();
    this.els.titleModal?.classList.remove('hidden');
    this.scene.returnToTitle();
  }

  setPaused(isPaused) {
    this.els.pauseModal?.classList.toggle('hidden', !isPaused);
    if (!isPaused) {
      this.testCasesUI.hideModal();
      this.settingsUI.hideModal();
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

  updateEditorState(info) {
    this.levelEditorUI.updateState(info);
  }

  updateReplayState(info) {
    this.actionReplayUI.updateState(info);
  }

  updateLoadProgress(info) {
    this.loadingUI.updateProgress(info);
  }

  showGameOver(info) {
    this.actionReplayUI.hide();
    this.gameOverUI.show(info);
  }

  showTurnBanner({ teamPalette, teamName, isAI, characterName, speciesLabel }) {
    const tName = (teamName || 'TEAM').toUpperCase();
    this.els.bannerTeam.textContent = isAI ? `CPU TURN — ${tName}` : `TURN — ${tName}`;
    this.els.bannerTeam.style.color = teamPalette.colorDark;
    this.els.bannerName.textContent = `${characterName} the ${speciesLabel}`;
    this.els.turnBanner.classList.add('show');

    clearTimeout(this.bannerTimeout);
    this.bannerTimeout = setTimeout(() => {
      this.els.turnBanner.classList.remove('show');
    }, TURN_BANNER_DURATION_MS);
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
    }, TURN_END_NOTICE_DURATION_MS);
  }

  updateState(state) {
    this._updateTeamPanels(state);
    this._updateTimerCard(state);
    this.trainingUI.syncGuideState(state.isTrainingMode, state.trainingScenario);

    if (this.els.btnNewMap) {
      this.els.btnNewMap.textContent = state.isTrainingMode ? 'Reset Drill' : 'New Map';
    }

    this._updateWindMeter(state);
    this._updateTimeOfDayBadge(state.timeOfDay);

    if (this.els.aiDemoCard) {
      const showDemo = !!state.isAllAIMatch;
      this.els.aiDemoCard.classList.toggle('hidden', !showDemo);
      if (showDemo && this.els.aiDemoSpeeds) {
        const curSpd = Number(state.demoSpeed) || 1;
        for (const btn of this.els.aiDemoSpeeds.querySelectorAll('[data-demo-speed]')) {
          btn.classList.toggle('active', Number(btn.dataset.demoSpeed) === curSpd);
        }
      }
    }

    const isHumanControl =
      !state.isTrainingMode &&
      !state.isAllAIMatch &&
      state.activeCharacter &&
      !state.activeCharacter.isAI &&
      (state.phase === 'PLAYING' || state.phase === 'RETREAT');
    if (this.els.btnSkip) {
      this.els.btnSkip.disabled = !isHumanControl;
      this.els.btnSkip.style.opacity = isHumanControl ? '1' : '0.45';
      this.els.btnSkip.classList.toggle('hidden', !!state.isTrainingMode || !!state.isAllAIMatch);
    }

    if (state.activeCharacter) {
      this._updateActiveCharacterDock(state.activeCharacter, state.phase);
    }
  }

  _updateTeamPanels(state) {
    const activeSlots =
      Array.isArray(state.activeSlotIds) && state.activeSlotIds.length
        ? state.activeSlotIds
        : ['teamA', 'teamB'];
    const teamsBySlot = {};
    if (Array.isArray(state.teams)) {
      for (const t of state.teams) teamsBySlot[t.slotId] = t;
    }

    const activeTurnSlot = state.activeCharacter?.teamId || null;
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
          ? state.maxTeamAHp || state.maxTeamHp || DEFAULT_MAX_TEAM_HP
          : state.maxTeamBHp || state.maxTeamHp || DEFAULT_MAX_TEAM_HP;
      const alive = info ? info.alive : slotId === 'teamA' ? state.teamAAlive : state.teamBAlive;
      const total = info
        ? info.total
        : slotId === 'teamA'
          ? state.teamATotal || 4
          : state.teamBTotal || 4;
      const pct = Math.max(0, Math.min(100, (hp / Math.max(1, maxHp)) * 100));
      if (panel.hpFill) panel.hpFill.style.width = `${pct}%`;
      if (panel.pips) this._renderPips(panel.pips, alive, slotId, total);
      panel.card.classList.toggle('active-turn', activeTurnSlot === slotId && alive > 0);
      panel.card.classList.toggle('eliminated', alive <= 0);
    }
  }

  _updateTimerCard(state) {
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
      this.els.timerLabel.textContent = state.activeCharacter?.isAI ? 'CPU' : 'TURN';
      this.els.timerValue.textContent = `${secs}`;
      if (secs <= URGENT_TIMER_SECS && state.phase === 'PLAYING') {
        this.els.timerCard.classList.add('urgent');
      }
    }
  }

  _updateWindMeter(state) {
    this.currentWind = state.wind;
    const windPct = (Math.abs(state.wind) / state.maxWind) * 50;
    if (Math.abs(state.wind) < WIND_CALM_THRESHOLD) {
      this.els.windLabel.textContent = 'WIND CALM';
      this.els.windFill.style.left = '50%';
      this.els.windFill.style.width = '0%';
    } else if (state.wind > 0) {
      this.els.windLabel.textContent = `WIND → ${Math.round(Math.abs(state.wind) / WIND_DISPLAY_DIVISOR)}`;
      this.els.windFill.style.left = '50%';
      this.els.windFill.style.width = `${windPct}%`;
    } else {
      this.els.windLabel.textContent = `WIND ← ${Math.round(Math.abs(state.wind) / WIND_DISPLAY_DIVISOR)}`;
      this.els.windFill.style.left = `${50 - windPct}%`;
      this.els.windFill.style.width = `${windPct}%`;
    }
  }

  _updateTimeOfDayBadge(timeOfDay) {
    if (!timeOfDay || !this.els.todCard) return;
    this.els.todIcon.textContent = timeOfDay.icon;
    this.els.todLabel.textContent = timeOfDay.label;
    this.els.todCard.classList.remove('day', 'dawn', 'dusk', 'night');
    this.els.todCard.classList.add(timeOfDay.tone || 'day');
  }

  _updateActiveCharacterDock(sc, phase) {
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

    const showAirHint = !sc.isAI && phase === 'PLAYING' && selectedWeapon?.targetMap;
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

    const renderKey = `${sc.id}|${sc.selectedWeaponIndex}|${phase}|${sc.weapons
      .map((w) => w.ammo)
      .join(',')}`;
    if (renderKey !== this.lastRenderedWeaponKey) {
      this.lastRenderedWeaponKey = renderKey;
      this._renderWeapons(sc, phase);
    }
  }

  _animatePinwheel() {
    let lastTs = 0;
    const tick = (ts) => {
      const hudVisible = this.els.hudLayer && !this.els.hudLayer.classList.contains('hidden');
      if (hudVisible && Math.abs(this.currentWind) > 0.5 && ts - lastTs >= 32) {
        lastTs = ts;
        this.pinwheelAngle = (this.pinwheelAngle + this.currentWind * PINWHEEL_SPIN_SCALE * 2) % 360;
        if (this.els.windPinwheel) {
          this.els.windPinwheel.style.transform = `rotate(${this.pinwheelAngle.toFixed(1)}deg)`;
        }
      }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }

  _renderPips(container, aliveCount, slotId, totalCount = 4) {
    const slots = Math.max(MIN_TEAM_PIPS, Math.min(MAX_TEAM_PIPS, totalCount));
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
