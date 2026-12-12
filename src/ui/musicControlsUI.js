'use strict';

import { sfx } from '../audio/sfx.js';
import { lofiMusic, LOFI_THEMES } from '../audio/lofiMusic.js';

/**
 * Procedural Lo-Fi Beat Tape & Global Audio Controls UI.
 * Syncs the Title Screen tape bar, HUD theme/mute buttons, and Pause Modal radio panel.
 */
export class MusicControlsUI {
  constructor() {
    this.els = {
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
    };

    this._populateThemes();
    this._bindEvents();
    this._bindFirstGestureUnlock();

    lofiMusic.subscribe((st) => this.sync(st));
    this.sync(lofiMusic.getState());
  }

  _populateThemes() {
    if (!this.els.pauseMusicTheme) return;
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

  _bindFirstGestureUnlock() {
    const unlockOnce = () => {
      lofiMusic.unlockAndStart();
      window.removeEventListener('pointerdown', unlockOnce);
      window.removeEventListener('keydown', unlockOnce);
    };
    window.addEventListener('pointerdown', unlockOnce, { passive: true });
    window.addEventListener('keydown', unlockOnce, { passive: true });
  }

  _bindEvents() {
    this.els.btnMute?.addEventListener('click', () => {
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
  }

  sync(st) {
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
}
