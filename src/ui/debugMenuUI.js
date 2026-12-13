'use strict';

/**
 * Hidden Main Menu "Debug" Submenu Controller (`DebugMenuUI`).
 *
 * Hidden by default so regular gameplay menus stay uncluttered.
 * Pressing **F8** toggles Debug Mode on/off:
 *  - Reveals or hides the "Debug" submenu button on the Main Menu (`#btn-open-debug-menu`)
 *  - Reveals or hides in-game debug buttons (`#btn-perf-toggle` on HUD, `#btn-pause-testcases` on Pause)
 *  - Houses all debug UIs inside `#debug-menu-modal`:
 *      1. Scrap Debug View (`DebugShowcaseUI`)
 *      2. Test Cases & Saved States (`TestCasesUI` -> `cases` tab)
 *      3. Headless AI-vs-AI Simulator (`TestCasesUI` -> `aisim` tab)
 *      4. Performance Profiler Overlay (`PerfOverlayUI`)
 */
export class DebugMenuUI {
  constructor(nav, deps = {}) {
    this.nav = nav;
    this.debugShowcaseUI = deps.debugShowcaseUI || null;
    this.testCasesUI = deps.testCasesUI || null;
    this.perfUI = deps.perfUI || null;
    this._doc = deps.doc || (typeof document !== 'undefined' ? document : null);
    this._win = deps.win || (typeof window !== 'undefined' ? window : null);

    this.debugEnabled = false;

    const get = (id) => (this._doc ? this._doc.getElementById(id) : null);
    this.els = {
      modal: get('debug-menu-modal'),
      btnOpenMenu: get('btn-open-debug-menu'),
      btnCloseMenu: get('btn-close-debug-menu'),
      btnOpenAiSim: get('btn-open-aisim'),
      btnTogglePerf: get('btn-debug-perf'),
      perfStatus: get('debug-perf-status'),
      btnHudPerf: get('btn-perf-toggle'),
      btnPauseTestCases: get('btn-pause-testcases'),
    };

    this._onKeyDown = (e) => {
      if (e.key === 'F8' || e.code === 'F8' || e.keyCode === 119) {
        if (e.repeat) return;
        e.preventDefault?.();
        this.toggleDebugMode();
      }
    };

    this._bindEvents();
    this._syncDebugVisibility();
    this.syncPerfStatus();
  }

  _bindEvents() {
    this.els.btnOpenMenu?.addEventListener('click', () => this.open());
    this.els.btnCloseMenu?.addEventListener('click', () => this.close());

    this.els.btnOpenAiSim?.addEventListener('click', () => {
      this.hideModal();
      this.testCasesUI?.open('debug', 'aisim');
    });

    this.els.btnTogglePerf?.addEventListener('click', () => {
      this.perfUI?.toggle();
      this.syncPerfStatus();
    });

    this._win?.addEventListener('keydown', this._onKeyDown, true);
  }

  _syncDebugVisibility() {
    const hide = !this.debugEnabled;
    const setHidden = (el) => {
      if (!el) return;
      el.classList.toggle('hidden', hide);
      el.hidden = hide;
    };
    setHidden(this.els.btnOpenMenu);
    setHidden(this.els.btnHudPerf);
    setHidden(this.els.btnPauseTestCases);
  }

  /**
   * Updates the live `On` / `Off` pill next to the Performance Profiler entry.
   */
  syncPerfStatus() {
    const active = !!this.perfUI?.visible;
    if (this.els.perfStatus) {
      this.els.perfStatus.textContent = active ? 'On' : 'Off';
      this.els.perfStatus.classList.toggle('active', active);
    }
  }

  /**
   * Toggles whether Debug Mode (and its Main Menu / HUD / Pause entry points) is revealed.
   * @param {boolean} enabled
   * @returns {boolean}
   */
  setDebugMode(enabled) {
    const next = !!enabled;
    if (this.debugEnabled === next) return this.debugEnabled;
    this.debugEnabled = next;
    this._syncDebugVisibility();

    if (!this.debugEnabled) {
      const wasInDebugMenu = !!(this.els.modal && !this.els.modal.classList.contains('hidden'));
      const wasInShowcase = !!(
        this.debugShowcaseUI?.els?.modal &&
        !this.debugShowcaseUI.els.modal.classList.contains('hidden')
      );
      const wasInTestCasesFromDebug = !!(
        this.testCasesUI?.els?.modal &&
        !this.testCasesUI.els.modal.classList.contains('hidden') &&
        this.testCasesUI.returnTarget === 'debug'
      );

      this.hideModal();
      if (wasInShowcase) this.debugShowcaseUI.hideModal();
      if (wasInTestCasesFromDebug) this.testCasesUI.hideModal();
      if (this.perfUI?.visible) {
        this.perfUI.hide();
      }
      if (wasInDebugMenu || wasInShowcase || wasInTestCasesFromDebug) {
        this.nav.showTitleModal();
      }
    }
    return this.debugEnabled;
  }

  toggleDebugMode() {
    return this.setDebugMode(!this.debugEnabled);
  }

  open() {
    if (!this.debugEnabled) return;
    this.nav.hideOverlaysForModal();
    this.syncPerfStatus();
    if (this.els.modal) {
      this.els.modal.hidden = false;
      this.els.modal.classList.remove('hidden');
    }
  }

  hideModal() {
    if (this.els.modal) {
      this.els.modal.hidden = true;
      this.els.modal.classList.add('hidden');
    }
  }

  close() {
    this.hideModal();
    this.nav.showTitleModal();
  }

  destroy() {
    this._win?.removeEventListener('keydown', this._onKeyDown, true);
  }
}
