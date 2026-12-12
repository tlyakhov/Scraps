'use strict';

import { graphicsSettings } from '../game/graphicsSettings.js';

/**
 * Live Performance Profiler HUD Overlay (toggled via F3 or the top-right "Perf" button).
 *
 * Refreshes on a low-frequency 250ms timer ONLY while visible so it adds zero DOM overhead
 * during normal gameplay and negligible overhead while inspecting live frame timings.
 */

const PERF_UI_CONFIG = Object.freeze({
  REFRESH_INTERVAL_MS: 250,
  MAX_VISIBLE_SECTIONS: 12,
  MAX_VISIBLE_SPIKES: 6,
  FPS_GOOD: 52,
  FPS_WARN: 35,
});

export class PerfOverlayUI {
  constructor(scene) {
    this.scene = scene;
    this.visible = false;
    this._timerId = null;

    this.els = {
      panel: document.getElementById('perf-overlay'),
      btnToggleHud: document.getElementById('btn-perf-toggle'),
      btnClose: document.getElementById('btn-perf-close'),
      btnReset: document.getElementById('btn-perf-reset'),
      btnCopy: document.getElementById('btn-perf-copy'),
      fpsVal: document.getElementById('perf-fps'),
      frameVal: document.getElementById('perf-frame-ms'),
      jsVal: document.getElementById('perf-js-ms'),
      gapVal: document.getElementById('perf-gap-ms'),
      metaLine: document.getElementById('perf-meta-line'),
      gpuLine: document.getElementById('perf-gpu-line'),
      shaderLine: document.getElementById('perf-shader-line'),
      qualityBtns: Array.from(document.querySelectorAll('.perf-q-btn')),
      sectionsBody: document.getElementById('perf-sections-body'),
      spikesBody: document.getElementById('perf-spikes-body'),
      countsLine: document.getElementById('perf-counts-line'),
    };

    this._bindEvents();
  }

  _bindEvents() {
    this.els.btnToggleHud?.addEventListener('click', () => {
      this.els.btnToggleHud.blur();
      this.toggle();
    });

    this.els.btnClose?.addEventListener('click', () => {
      this.hide();
    });

    this.els.btnReset?.addEventListener('click', () => {
      this.scene.perf?.reset();
      this.render();
    });

    this.els.btnCopy?.addEventListener('click', async () => {
      const report = this.scene.perf?.formatTextReport?.() || 'Profiler unavailable';
      console.log(report);
      if (navigator.clipboard?.writeText) {
        try {
          await navigator.clipboard.writeText(report);
          if (this.els.btnCopy) {
            this.els.btnCopy.textContent = 'Copied!';
            setTimeout(() => {
              if (this.els.btnCopy) this.els.btnCopy.textContent = 'Copy Report';
            }, 1200);
          }
          return;
        } catch {
          // Clipboard permission may be restricted; console output is always available
        }
      }
      if (this.els.btnCopy) {
        this.els.btnCopy.textContent = 'Logged!';
        setTimeout(() => {
          if (this.els.btnCopy) this.els.btnCopy.textContent = 'Copy Report';
        }, 1200);
      }
    });

    for (const btn of this.els.qualityBtns) {
      btn.addEventListener('click', () => {
        const q = btn.getAttribute('data-quality');
        if (q) {
          graphicsSettings.setPreset(q);
          this._syncQualityButtons();
          this.scene.perf?.reset();
          this.render();
        }
      });
    }
    this._syncQualityButtons();
    graphicsSettings.subscribe(() => this._syncQualityButtons());

    // Global F3 shortcut works on Title Screen, Pause Modal, Battle, and Level Editor
    window.addEventListener('keydown', (e) => {
      if (e.key === 'F3' || e.code === 'F3') {
        e.preventDefault();
        this.toggle();
      }
    });
  }

  show() {
    if (this.visible) return;
    this.visible = true;
    this.els.panel?.classList.remove('hidden');
    this.els.btnToggleHud?.classList.add('perf-active');
    this.render();
    this._timerId = setInterval(() => this.render(), PERF_UI_CONFIG.REFRESH_INTERVAL_MS);
  }

  hide() {
    if (!this.visible) return;
    this.visible = false;
    this.els.panel?.classList.add('hidden');
    this.els.btnToggleHud?.classList.remove('perf-active');
    if (this._timerId) {
      clearInterval(this._timerId);
      this._timerId = null;
    }
  }

  _syncQualityButtons() {
    const active = graphicsSettings.getPresetId();
    for (const btn of this.els.qualityBtns) {
      btn.classList.toggle('active', btn.getAttribute('data-quality') === active);
    }
  }

  toggle() {
    if (this.visible) this.hide();
    else this.show();
    return this.visible;
  }

  render() {
    if (!this.visible || !this.scene?.perf) return;
    const snap = this.scene.perf.getSnapshot();
    const c = snap.counts || {};

    if (this.els.fpsVal) {
      const fps = snap.fps;
      this.els.fpsVal.textContent = `${fps.toFixed(1)}`;
      this.els.fpsVal.classList.remove('perf-good', 'perf-warn', 'perf-bad');
      if (fps >= PERF_UI_CONFIG.FPS_GOOD) this.els.fpsVal.classList.add('perf-good');
      else if (fps >= PERF_UI_CONFIG.FPS_WARN) this.els.fpsVal.classList.add('perf-warn');
      else this.els.fpsVal.classList.add('perf-bad');
    }

    if (this.els.frameVal) {
      this.els.frameVal.textContent = `${snap.frame.avg.toFixed(1)} / p95 ${snap.frame.p95.toFixed(1)} ms`;
    }
    if (this.els.jsVal) {
      this.els.jsVal.textContent = `${snap.jsUpdate.avg.toFixed(2)} / max ${snap.jsUpdate.max.toFixed(1)} ms`;
    }
    if (this.els.gapVal) {
      this.els.gapVal.textContent = `${snap.nonJsGap.avg.toFixed(1)} ms`;
    }

    if (this.els.metaLine) {
      this.els.metaLine.textContent =
        `${c.renderer || '?'} (${c.quality || 'Balanced'}) • Backbuffer ${c.canvasW || 0}×${c.canvasH || 0} • ` +
        `Tiles ${c.visibleTerrainTiles ?? '?'}/${c.totalTerrainTiles ?? '?'} • Drops >33ms: ${snap.slowFrames33ms}`;
    }

    if (this.els.gpuLine) {
      this.els.gpuLine.textContent = `GPU: ${c.gpu || 'detecting…'} (DPR ${c.dpr || 1})`;
    }

    if (this.els.shaderLine) {
      const names = Array.isArray(c.shaderNames) && c.shaderNames.length ? c.shaderNames.join(', ') : 'None';
      this.els.shaderLine.textContent = `Active Shaders (${c.shaderCount || 0}): ${names}`;
    }

    if (this.els.sectionsBody) {
      const top = snap.sections.slice(0, PERF_UI_CONFIG.MAX_VISIBLE_SECTIONS);
      const maxBarMs = Math.max(0.5, top[0]?.avgMs || 0.5);
      const rows = [];
      for (let i = 0; i < top.length; i++) {
        const sec = top[i];
        const barPct = Math.min(100, (sec.avgMs / maxBarMs) * 100).toFixed(1);
        rows.push(
          `<div class="perf-row">` +
            `<span class="perf-sec-name">${sec.name}</span>` +
            `<div class="perf-bar-track"><div class="perf-bar-fill" style="width:${barPct}%"></div></div>` +
            `<span class="perf-sec-ms">${sec.avgMs.toFixed(2)}ms</span>` +
            `<span class="perf-sec-pct">${sec.pctJs.toFixed(0)}%</span>` +
          `</div>`
        );
      }
      this.els.sectionsBody.innerHTML = rows.join('');
    }

    if (this.els.spikesBody) {
      const topSpikes = snap.spikes.slice(0, PERF_UI_CONFIG.MAX_VISIBLE_SPIKES);
      if (topSpikes.length === 0) {
        this.els.spikesBody.innerHTML =
          '<div class="perf-empty">No discrete spikes recorded yet (fire a weapon or change turns).</div>';
      } else {
        const rows = [];
        for (let i = 0; i < topSpikes.length; i++) {
          const sp = topSpikes[i];
          rows.push(
            `<div class="perf-spike-row">` +
              `<span class="perf-sec-name">${sp.name}</span>` +
              `<span class="perf-spike-meta">×${sp.count} • avg ${sp.avgMs.toFixed(1)}ms • max ${sp.maxMs.toFixed(1)}ms</span>` +
            `</div>`
          );
        }
        this.els.spikesBody.innerHTML = rows.join('');
      }
    }

    if (this.els.countsLine) {
      this.els.countsLine.textContent =
        `Scraps ${c.scraps || 0} • Bodies ${c.awakeBodies || 0}/${c.bodies || 0} • Debris ${c.debris || 0} • ` +
        `Props ${c.decorations || 0} • Lights ${c.activeLights || 0}/${c.lights || 0} • ` +
        `Birds ${c.birds || 0} • Replay ${c.replayFrames || 0}f`;
    }
  }
}
