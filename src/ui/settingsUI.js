'use strict';

import { graphicsSettings } from '../game/graphicsSettings.js';
import { sfx } from '../audio/sfx.js';
import { lofiMusic, LOFI_THEMES } from '../audio/lofiMusic.js';

/**
 * Settings Submenu Controller (accessible from the Main Menu and In-Game Pause Menu).
 *
 * Manages:
 *  - Graphics & Performance presets (High / Balanced / Fast) + per-feature toggles
 *    (Marine Life, Sky Birds, Floating Confetti, Lighting & Shadows Shader, Glass Shimmer Shader)
 *  - Independent Audio Controls: Sound Effects (On/Off + Volume 0-100%) and
 *    Procedural Lo-Fi Music (On/Off + Volume 0-100% + Theme selector & mood readout)
 */
export class SettingsUI {
  constructor(scene, nav) {
    this.scene = scene;
    this.nav = nav;
    this.returnTo = 'title';

    this.els = {
      modal: document.getElementById('settings-modal'),
      btnOpenFromTitle: document.getElementById('btn-open-settings'),
      btnOpenFromPause: document.getElementById('btn-pause-settings'),
      btnClose: document.getElementById('btn-close-settings'),
      btnReset: document.getElementById('btn-settings-reset'),
      presetBtns: Array.from(document.querySelectorAll('.settings-preset-btn')),
      presetDesc: document.getElementById('settings-preset-desc'),

      optFullscreen: document.getElementById('opt-fullscreen'),
      optFullscreenHint: document.getElementById('opt-fullscreen-hint'),
      optMarineLife: document.getElementById('opt-marine-life'),
      optSkyBirds: document.getElementById('opt-sky-birds'),
      optFloatingConfetti: document.getElementById('opt-floating-confetti'),
      optLightingShaders: document.getElementById('opt-lighting-shaders'),
      optGlassShader: document.getElementById('opt-glass-shader'),

      optSfxEnabled: document.getElementById('opt-sfx-enabled'),
      sfxVolSlider: document.getElementById('settings-sfx-vol'),
      sfxVolVal: document.getElementById('settings-sfx-vol-val'),

      optMusicEnabled: document.getElementById('opt-music-enabled'),
      musicVolSlider: document.getElementById('settings-music-vol'),
      musicVolVal: document.getElementById('settings-music-vol-val'),
      musicThemeSelect: document.getElementById('settings-music-theme'),
      musicMoodBadge: document.getElementById('settings-music-mood'),
    };

    this._populateThemes();
    this._bindEvents();
    this._bindFirstGestureUnlock();

    graphicsSettings.subscribe((cfg) => this.syncGraphics(cfg));
    sfx.subscribe((st) => this.syncSfx(st));
    lofiMusic.subscribe((st) => this.syncMusic(st));

    this.syncAll();
  }

  _populateThemes() {
    const sel = this.els.musicThemeSelect;
    if (!sel) return;
    sel.innerHTML = '';

    const autoOpt = document.createElement('option');
    autoOpt.value = 'auto';
    autoOpt.textContent = 'Auto Shuffle (8 Themes)';
    sel.appendChild(autoOpt);

    for (const th of LOFI_THEMES) {
      const opt = document.createElement('option');
      opt.value = th.id;
      opt.textContent = `${th.name} — ${th.vibe}`;
      sel.appendChild(opt);
    }
  }

  _bindFirstGestureUnlock() {
    const unlockOnce = () => {
      sfx.unlock();
      lofiMusic.unlockAndStart();
      window.removeEventListener('pointerdown', unlockOnce);
      window.removeEventListener('keydown', unlockOnce);
    };
    window.addEventListener('pointerdown', unlockOnce, { passive: true });
    window.addEventListener('keydown', unlockOnce, { passive: true });
  }

  _bindEvents() {
    this.els.btnOpenFromTitle?.addEventListener('click', () => {
      this.els.btnOpenFromTitle.blur();
      this.openModal('title');
    });

    this.els.btnOpenFromPause?.addEventListener('click', () => {
      this.els.btnOpenFromPause.blur();
      this.openModal('pause');
    });

    this.els.btnClose?.addEventListener('click', () => {
      this.els.btnClose.blur();
      this.closeModal();
    });

    this.els.btnReset?.addEventListener('click', () => {
      this.els.btnReset.blur();
      graphicsSettings.resetDefaults();
      sfx.resetDefaults();
      lofiMusic.setEnabled(true);
      lofiMusic.setVolume(0.44);
      lofiMusic.setTheme('auto');
      this.scene.perf?.reset();
      this.syncAll();
    });

    for (const btn of this.els.presetBtns) {
      btn.addEventListener('click', () => {
        btn.blur();
        const presetId = btn.getAttribute('data-quality');
        if (presetId) {
          graphicsSettings.setPreset(presetId);
          this.scene.perf?.reset();
        }
      });
    }

    const bindGfxToggle = (el, key) => {
      el?.addEventListener('change', () => {
        graphicsSettings.setOption(key, el.checked);
        this.scene.perf?.reset();
      });
    };
    bindGfxToggle(this.els.optMarineLife, 'showMarineLife');
    bindGfxToggle(this.els.optSkyBirds, 'showSkyBirds');
    bindGfxToggle(this.els.optFloatingConfetti, 'showFloatingConfetti');
    bindGfxToggle(this.els.optLightingShaders, 'useLightingShaders');
    bindGfxToggle(this.els.optGlassShader, 'useGlassShader');

    // Fullscreen Mode toggle (standard + Safari webkit fallback)
    this.els.optFullscreen?.addEventListener('change', () => {
      const wantFullscreen = !!this.els.optFullscreen.checked;
      this.setFullscreen(wantFullscreen);
    });
    const onFullscreenChange = () => this.syncFullscreen();
    document.addEventListener('fullscreenchange', onFullscreenChange);
    document.addEventListener('webkitfullscreenchange', onFullscreenChange);

    this.els.optSfxEnabled?.addEventListener('change', () => {
      sfx.unlock();
      sfx.setEnabled(this.els.optSfxEnabled.checked);
      if (this.els.optSfxEnabled.checked) {
        sfx.playBeep(660);
      }
    });

    this.els.sfxVolSlider?.addEventListener('input', (e) => {
      sfx.unlock();
      const pct = Number(e.target.value);
      if (pct > 0 && !sfx.enabled) {
        sfx.setEnabled(true);
      }
      sfx.setVolume(pct / 100);
    });

    this.els.sfxVolSlider?.addEventListener('change', () => {
      sfx.unlock();
      if (sfx.enabled && sfx.volume > 0.01) {
        sfx.playBeep(680);
      }
    });

    this.els.optMusicEnabled?.addEventListener('change', () => {
      sfx.unlock();
      lofiMusic.setEnabled(this.els.optMusicEnabled.checked);
    });

    this.els.musicVolSlider?.addEventListener('input', (e) => {
      lofiMusic.unlockAndStart();
      const pct = Number(e.target.value);
      if (pct > 0 && !lofiMusic.enabled) {
        lofiMusic.setEnabled(true);
      }
      lofiMusic.setVolume(pct / 100);
    });

    this.els.musicThemeSelect?.addEventListener('change', (e) => {
      lofiMusic.unlockAndStart();
      lofiMusic.setTheme(e.target.value);
    });

    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && this.isOpen() && this.returnTo === 'title') {
        e.preventDefault();
        this.closeModal();
      }
    });
  }

  openModal(origin = 'title') {
    this.returnTo = origin === 'pause' ? 'pause' : 'title';
    this.nav.hideOverlaysForModal();
    if (this.els.btnClose) {
      this.els.btnClose.textContent = this.returnTo === 'pause' ? 'Back to Pause' : 'Back to Title';
    }
    this.syncAll();
    this.els.modal?.classList.remove('hidden');
  }

  closeModal() {
    this.els.modal?.classList.add('hidden');
    if (this.returnTo === 'pause' && this.scene?.isPaused) {
      this.nav.showPauseModal();
    } else {
      this.nav.showTitleModal();
    }
  }

  hideModal() {
    this.els.modal?.classList.add('hidden');
  }

  isOpen() {
    return !!(this.els.modal && !this.els.modal.classList.contains('hidden'));
  }

  syncAll() {
    this.syncFullscreen();
    this.syncGraphics(graphicsSettings.getSettings());
    this.syncSfx(sfx.getState());
    this.syncMusic(lofiMusic.getState());
  }

  /**
   * Returns whether the browser Fullscreen API is supported on the current device.
   *
   * @returns {boolean}
   */
  isFullscreenSupported() {
    if (typeof document === 'undefined') return false;
    const root = document.documentElement;
    return !!(
      (document.fullscreenEnabled || document.webkitFullscreenEnabled) &&
      root &&
      (typeof root.requestFullscreen === 'function' || typeof root.webkitRequestFullscreen === 'function')
    );
  }

  /**
   * Returns whether the game is currently running in browser fullscreen mode.
   *
   * @returns {boolean}
   */
  isFullscreenActive() {
    if (typeof document === 'undefined') return false;
    return !!(document.fullscreenElement || document.webkitFullscreenElement);
  }

  /**
   * Enters or exits browser fullscreen mode cleanly from a Settings toggle gesture.
   *
   * @param {boolean} enabled - Desired fullscreen state.
   */
  async setFullscreen(enabled) {
    if (!this.isFullscreenSupported()) {
      this.syncFullscreen();
      return;
    }
    try {
      if (enabled && !this.isFullscreenActive()) {
        const root = document.documentElement;
        if (typeof root.requestFullscreen === 'function') {
          await root.requestFullscreen({ navigationUI: 'hide' }).catch(() => root.requestFullscreen());
        } else if (typeof root.webkitRequestFullscreen === 'function') {
          root.webkitRequestFullscreen();
        }
      } else if (!enabled && this.isFullscreenActive()) {
        if (typeof document.exitFullscreen === 'function') {
          await document.exitFullscreen();
        } else if (typeof document.webkitExitFullscreen === 'function') {
          document.webkitExitFullscreen();
        }
      }
    } catch {
      // Browser blocked or aborted fullscreen request; resync checkbox to actual DOM state
    } finally {
      this.syncFullscreen();
    }
  }

  /**
   * Synchronizes the Settings Fullscreen switch with the live browser fullscreen state.
   */
  syncFullscreen() {
    const el = this.els.optFullscreen;
    if (!el) return;
    const supported = this.isFullscreenSupported();
    el.disabled = !supported;
    el.checked = supported && this.isFullscreenActive();
    if (this.els.optFullscreenHint && !supported) {
      this.els.optFullscreenHint.textContent = 'Fullscreen is not supported by this browser';
    }
  }

  syncGraphics(cfg) {
    if (!cfg) return;
    for (const btn of this.els.presetBtns) {
      btn.classList.toggle('active', btn.getAttribute('data-quality') === cfg.presetId);
    }
    if (this.els.presetDesc) {
      this.els.presetDesc.textContent = cfg.desc;
    }
    if (this.els.optMarineLife) this.els.optMarineLife.checked = !!cfg.showMarineLife;
    if (this.els.optSkyBirds) this.els.optSkyBirds.checked = !!cfg.showSkyBirds;
    if (this.els.optFloatingConfetti) this.els.optFloatingConfetti.checked = !!cfg.showFloatingConfetti;
    if (this.els.optLightingShaders) this.els.optLightingShaders.checked = !!cfg.useLightingShaders;
    if (this.els.optGlassShader) this.els.optGlassShader.checked = !!cfg.useGlassShader;
  }

  syncSfx(st) {
    if (!st) return;
    const pct = Math.round((st.volume ?? 0.85) * 100);
    if (this.els.optSfxEnabled) this.els.optSfxEnabled.checked = !!st.enabled;
    if (this.els.sfxVolSlider) {
      this.els.sfxVolSlider.value = String(pct);
      this.els.sfxVolSlider.disabled = !st.enabled;
    }
    if (this.els.sfxVolVal) {
      this.els.sfxVolVal.textContent = st.enabled ? `${pct}%` : 'Off';
    }
  }

  syncMusic(st) {
    if (!st) return;
    const pct = Math.round((st.volume ?? 0.44) * 100);
    if (this.els.optMusicEnabled) this.els.optMusicEnabled.checked = !!st.enabled;
    if (this.els.musicVolSlider) {
      this.els.musicVolSlider.value = String(pct);
      this.els.musicVolSlider.disabled = !st.enabled;
    }
    if (this.els.musicVolVal) {
      this.els.musicVolVal.textContent = st.enabled ? `${pct}%` : 'Off';
    }
    if (this.els.musicThemeSelect) {
      this.els.musicThemeSelect.value = st.autoTheme ? 'auto' : st.themeId;
      this.els.musicThemeSelect.disabled = !st.enabled;
    }
    if (this.els.musicMoodBadge) {
      const sectionSuffix = st.sectionLabel ? ` • ${st.sectionLabel}` : '';
      this.els.musicMoodBadge.textContent = st.enabled
        ? `${st.themeName} • ${st.moodLabel}${sectionSuffix}`
        : 'Music Off';
      this.els.musicMoodBadge.className = `settings-music-mood ${st.enabled ? `mood-${st.moodId}` : 'mood-off'}`;
    }
  }
}
