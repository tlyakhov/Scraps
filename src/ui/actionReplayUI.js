'use strict';

/**
 * Broadcast-style Paper-Cutout Action Replay Overlay UI.
 * Displays live replay progress, slow-motion toggle (0.5x / 1.0x), restart, and skip controls.
 */
export class ActionReplayUI {
  constructor(scene, nav) {
    this.scene = scene;
    this.nav = nav;

    this.els = {
      overlay: document.getElementById('replay-overlay'),
      winnerLabel: document.getElementById('replay-winner-label'),
      timeLabel: document.getElementById('replay-time-label'),
      progressFill: document.getElementById('replay-progress-fill'),
      btnSpeed: document.getElementById('btn-replay-speed'),
      btnRestart: document.getElementById('btn-replay-restart'),
      btnSkip: document.getElementById('btn-replay-skip'),
    };

    this._bindEvents();
  }

  _bindEvents() {
    this.els.btnSpeed?.addEventListener('click', () => {
      this.els.btnSpeed.blur();
      this.scene.toggleReplaySlowMo();
    });

    this.els.btnRestart?.addEventListener('click', () => {
      this.els.btnRestart.blur();
      this.scene.restartActionReplay();
    });

    this.els.btnSkip?.addEventListener('click', () => {
      this.els.btnSkip.blur();
      this.scene.skipActionReplay();
    });
  }

  hide() {
    this.els.overlay?.classList.add('hidden');
  }

  updateState({ active, progress = 0, durationSec = 0, elapsedSec = 0, speed = 1.0, winnerName = '' }) {
    if (!this.els.overlay) return;
    this.els.overlay.classList.toggle('hidden', !active);
    if (!active) return;

    this.nav.hideHudForReplay();

    if (this.els.winnerLabel) {
      this.els.winnerLabel.textContent = winnerName
        ? `Winning Turn • ${winnerName}`
        : 'Winning Turn Highlight';
    }
    if (this.els.timeLabel) {
      this.els.timeLabel.textContent = `${elapsedSec.toFixed(1)}s / ${durationSec.toFixed(1)}s`;
    }
    if (this.els.progressFill) {
      this.els.progressFill.style.width = `${Math.round(Math.max(0, Math.min(1, progress)) * 100)}%`;
    }
    if (this.els.btnSpeed) {
      const isSlow = speed < 0.75;
      this.els.btnSpeed.textContent = isSlow ? 'Speed: 0.5×' : 'Speed: 1.0×';
      this.els.btnSpeed.classList.toggle('active', isSlow);
    }
  }
}
