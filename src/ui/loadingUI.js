'use strict';

import { modularAssets } from '../art/modularAssetLoader.js';

const FADE_OUT_MS = 380;

/**
 * Boot-time Paper-Cutout Loading Screen Overlay with live worker progress bar.
 */
export class LoadingUI {
  constructor() {
    this.maxPct = 0;
    this.dismissed = false;
    this.els = {
      overlay: document.getElementById('loading-overlay'),
      barFill: document.getElementById('loading-bar-fill'),
      pctText: document.getElementById('loading-pct'),
      statusText: document.getElementById('loading-status'),
    };

    // Subscribe directly so worker progress renders even before Phaser finishes booting
    this._unsub = modularAssets.onProgress((info) => this.updateProgress(info));
  }

  updateProgress({ pct = 0, label = '', done = false } = {}) {
    if (this.dismissed || !this.els.overlay) return;
    const clamped = Math.max(this.maxPct, Math.max(0, Math.min(1, pct)));
    this.maxPct = clamped;
    const pctInt = Math.round(clamped * 100);

    if (this.els.barFill) {
      this.els.barFill.style.width = `${pctInt}%`;
    }
    if (this.els.pctText) {
      this.els.pctText.textContent = `${pctInt}%`;
    }
    if (label && this.els.statusText) {
      this.els.statusText.textContent = label;
    }

    if (done) {
      this.dismiss();
    }
  }

  dismiss() {
    if (this.dismissed) return;
    this.dismissed = true;
    if (this._unsub) {
      this._unsub();
      this._unsub = null;
    }
    if (!this.els.overlay) return;
    this.els.overlay.classList.add('fade-out');
    setTimeout(() => {
      this.els.overlay?.classList.add('hidden');
    }, FADE_OUT_MS);
  }
}
