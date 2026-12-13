'use strict';

import { ACCESSORY_CATALOG, getDefaultAccessories } from '../art/accessories.js';
import { modularAssets } from '../art/modularAssetLoader.js';
import { renderCharacterAnimatedCanvas } from '../art/characterRenderer.js';
import { ALL_SPECIES_IDS, SPECIES_CONFIG } from '../game/constants.js';
import { characterVoices, VOICE_EVENTS } from '../audio/characterVoices.js';
import { populateAccessorySelect } from './uiUtils.js';

const DEBUG_CANVAS_SIZE = 180;
const DEBUG_SPEAK_HIGHLIGHT_MS = 420;
const DEBUG_MANUAL_FLASH_MS = 110;
const DEBUG_HURT_FLASH_PERIOD_S = 1.4;
const DEBUG_HURT_FLASH_DURATION_S = 0.095;
const DEBUG_TILE_PHASE_STAGGER_S = 0.08;

const ANIM_TO_VOICE = Object.freeze({
  idle: 'turnStart',
  walk: 'turnStart',
  jump: 'jump',
  tumble: 'knockback',
  shoot: 'shoot',
  hurt: 'hurt',
});

/**
 * Scrap Debug Showcase Modal: previews all 10 species, animations, fashion slots,
 * hit-flash, collision hulls, and cartoon species voices.
 */
export class DebugShowcaseUI {
  constructor(nav) {
    this.nav = nav;
    this.rafId = null;
    this.startTime = 0;
    this.manualFlashUntil = 0;
    this.canvases = [];

    this.els = {
      modal: document.getElementById('debug-modal'),
      btnOpen: document.getElementById('btn-open-debug'),
      btnClose: document.getElementById('btn-close-debug'),
      anim: document.getElementById('dbg-anim'),
      team: document.getElementById('dbg-team'),
      hat: document.getElementById('dbg-hat'),
      outfit: document.getElementById('dbg-outfit'),
      neckwear: document.getElementById('dbg-neckwear'),
      extra: document.getElementById('dbg-extra'),
      voice: document.getElementById('dbg-voice'),
      btnFlash: document.getElementById('btn-dbg-flash'),
      showHull: document.getElementById('dbg-show-hull'),
      speciesGrid: document.getElementById('debug-species-grid'),
    };

    this._populateDropdowns();
    this._bindEvents();
  }

  _populateDropdowns() {
    populateAccessorySelect(this.els.hat, ACCESSORY_CATALOG.hat, true);
    populateAccessorySelect(this.els.outfit, ACCESSORY_CATALOG.outfit, true);
    populateAccessorySelect(this.els.neckwear, ACCESSORY_CATALOG.neckwear, true);
    populateAccessorySelect(this.els.extra, ACCESSORY_CATALOG.extra, true);
    if (this.els.voice) {
      this.els.voice.innerHTML = VOICE_EVENTS.map(
        (v) => `<option value="${v.id}">${v.label}</option>`
      ).join('');
    }
  }

  _bindEvents() {
    this.els.btnOpen?.addEventListener('click', () => this.open());
    this.els.btnClose?.addEventListener('click', () => this.close());
    this.els.btnFlash?.addEventListener('click', () => {
      this.manualFlashUntil = performance.now() + DEBUG_MANUAL_FLASH_MS;
    });
    this.els.anim?.addEventListener('change', () => {
      const mapped = ANIM_TO_VOICE[this.els.anim.value];
      if (this.els.voice && mapped) {
        this.els.voice.value = mapped;
      }
    });
  }

  hideModal() {
    this.els.modal?.classList.add('hidden');
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  open() {
    this.nav.hideOverlaysForModal();
    characterVoices.preloadAll();
    this.els.modal?.classList.remove('hidden');

    const startShowcase = () => {
      this._buildSpeciesGrid();
      this.startTime = performance.now();
      this._startLoop();
    };

    if (!modularAssets.loaded) {
      modularAssets.ensureLoaded().then(startShowcase);
    } else {
      startShowcase();
    }
  }

  close() {
    this.hideModal();
    if (typeof this.nav.showDebugMenu === 'function') {
      this.nav.showDebugMenu();
    } else {
      this.nav.showTitleModal();
    }
  }

  _buildSpeciesGrid() {
    if (!this.els.speciesGrid) return;
    this.els.speciesGrid.innerHTML = '';
    this.canvases = [];

    for (const species of ALL_SPECIES_IDS) {
      const cfg = SPECIES_CONFIG[species];
      const spec = modularAssets.getCharacterSpec(species);
      const loco = spec?.locomotion === 'bipedal' ? 'Bipedal' : 'Quadruped';
      const gait = (spec?.gait || 'trot').replace(/_/g, ' ');

      const tile = document.createElement('div');
      tile.className = 'debug-character-tile';
      tile.title = `Click to hear ${cfg.label}'s cartoon voice!`;

      const badge = document.createElement('span');
      badge.className = 'debug-voice-badge';
      badge.textContent = '🔊 Voice';

      const canvas = document.createElement('canvas');
      canvas.width = DEBUG_CANVAS_SIZE;
      canvas.height = DEBUG_CANVAS_SIZE;

      const title = document.createElement('div');
      title.className = 'debug-tile-name';
      title.textContent = cfg.label;

      const meta = document.createElement('div');
      meta.className = 'debug-tile-meta';
      meta.textContent = `${loco} • ${gait}`;

      tile.addEventListener('click', () => {
        const voiceEvent = this.els.voice?.value || 'turnStart';
        characterVoices.play(species, voiceEvent, { entityId: `dbg_${species}`, force: true });
        tile.classList.add('speaking');
        clearTimeout(tile._speakTimer);
        tile._speakTimer = setTimeout(() => tile.classList.remove('speaking'), DEBUG_SPEAK_HIGHLIGHT_MS);
      });

      tile.appendChild(badge);
      tile.appendChild(canvas);
      tile.appendChild(title);
      tile.appendChild(meta);
      this.els.speciesGrid.appendChild(tile);
      this.canvases.push({ species, canvas });
    }
  }

  _startLoop() {
    if (this.rafId) cancelAnimationFrame(this.rafId);

    const tick = (now) => {
      if (!this.els.modal || this.els.modal.classList.contains('hidden')) {
        this.rafId = null;
        return;
      }
      const timeSec = (now - this.startTime) * 0.001;
      const mode = this.els.anim?.value || 'idle';
      const teamId = this.els.team?.value || 'teamA';
      const hatVal = this.els.hat?.value || '__default__';
      const outfitVal = this.els.outfit?.value || '__default__';
      const neckVal = this.els.neckwear?.value || '__default__';
      const extraVal = this.els.extra?.value || '__default__';
      const showHull = !!this.els.showHull?.checked;

      // Periodic 95ms white hit flash pulse every 1.4s when previewing Hurt, or manual flash button
      const autoHurtFlash =
        mode === 'hurt' && (timeSec % DEBUG_HURT_FLASH_PERIOD_S) < DEBUG_HURT_FLASH_DURATION_S;
      const flashWhite = autoHurtFlash || now < this.manualFlashUntil;

      for (let i = 0; i < this.canvases.length; i++) {
        const { species, canvas } = this.canvases[i];
        const def = getDefaultAccessories(species);
        const acc = {
          hat: hatVal === '__default__' ? def.hat : hatVal,
          outfit: outfitVal === '__default__' ? def.outfit : outfitVal,
          neckwear: neckVal === '__default__' ? def.neckwear : neckVal,
          extra: extraVal === '__default__' ? def.extra : extraVal,
        };
        renderCharacterAnimatedCanvas(canvas, species, teamId, acc, {
          mode,
          timeSec: timeSec + i * DEBUG_TILE_PHASE_STAGGER_S,
          flashWhite,
          showHull,
        });
      }

      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }
}
