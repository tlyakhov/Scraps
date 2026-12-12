'use strict';

import { TROPHY_TIERS, achievementStore, getTrophyMedalSvg } from '../game/achievements.js';
import { sfx } from '../audio/sfx.js';
import { escapeHtml } from './uiUtils.js';

/**
 * Achievements & Trophy Cabinet Modal + Live Unlock Toast Queue UI.
 */
export class TrophiesUI {
  constructor(nav) {
    this.nav = nav;
    this.selectedFilter = 'all';
    this.toastQueue = [];
    this.toastActive = false;
    this._resetConfirm = false;

    this.els = {
      modal: document.getElementById('trophies-modal'),
      btnOpen: document.getElementById('btn-open-trophies'),
      btnClose: document.getElementById('btn-close-trophies'),
      btnReset: document.getElementById('btn-reset-trophies'),
      titleCount: document.getElementById('title-trophy-count'),
      progressLabel: document.getElementById('trophies-progress-label'),
      progressFill: document.getElementById('trophies-progress-fill'),
      tierSummary: document.getElementById('trophies-tier-summary'),
      filterBar: document.getElementById('trophies-filter-bar'),
      grid: document.getElementById('trophies-grid'),
      toast: document.getElementById('trophy-toast'),
      toastMedal: document.getElementById('trophy-toast-medal'),
      toastKicker: document.getElementById('trophy-toast-kicker'),
      toastTier: document.getElementById('trophy-toast-tier'),
      toastTitle: document.getElementById('trophy-toast-title'),
      toastDesc: document.getElementById('trophy-toast-desc'),
    };

    this._bindEvents();
    this.syncTitleBadge();

    achievementStore.onTrophyEvent((event) => {
      this.syncTitleBadge();
      if (!this.els.modal?.classList.contains('hidden')) {
        this.renderModal();
      }
      this._enqueueToast(event);
    });
  }

  _bindEvents() {
    this.els.btnOpen?.addEventListener('click', () => this.openModal());
    this.els.btnClose?.addEventListener('click', () => this.closeModal());
    this.els.filterBar?.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-trophy-filter]');
      if (!btn) return;
      this.selectedFilter = btn.dataset.trophyFilter || 'all';
      this.renderModal();
    });
    this.els.btnReset?.addEventListener('click', () => {
      if (!this._resetConfirm) {
        this._resetConfirm = true;
        this.els.btnReset.textContent = 'Click Again to Confirm Reset';
        setTimeout(() => {
          this._resetConfirm = false;
          if (this.els.btnReset) this.els.btnReset.textContent = 'Reset Trophies';
        }, 3200);
        return;
      }
      this._resetConfirm = false;
      this.els.btnReset.textContent = 'Reset Trophies';
      achievementStore.resetAll();
      this.syncTitleBadge();
      this.renderModal();
    });
  }

  syncTitleBadge() {
    if (!this.els.titleCount) return;
    const sum = achievementStore.getSummary();
    this.els.titleCount.textContent = `${sum.unlocked} / ${sum.total}`;
  }

  openModal() {
    this.nav.hideTitleModal();
    this.els.modal?.classList.remove('hidden');
    this.renderModal();
  }

  closeModal() {
    this.els.modal?.classList.add('hidden');
    this.syncTitleBadge();
    this.nav.showTitleModal();
  }

  renderModal() {
    if (!this.els.grid) return;
    const sum = achievementStore.getSummary();
    const pct = Math.round((sum.unlocked / Math.max(1, sum.total)) * 100);
    if (this.els.progressLabel) {
      this.els.progressLabel.textContent = `${sum.unlocked} / ${sum.total} Unlocked (${pct}%)`;
    }
    if (this.els.progressFill) {
      this.els.progressFill.style.width = `${pct}%`;
    }
    if (this.els.tierSummary) {
      this.els.tierSummary.innerHTML = TROPHY_TIERS.map((tier) => {
        const st = sum.byTier[tier.id] || { unlocked: 0, total: 0 };
        return `<span class="trophy-tier-chip" style="background:${tier.bgColor};color:${tier.darkColor};">${tier.label}: ${st.unlocked}/${st.total}</span>`;
      }).join('');
    }

    if (this.els.filterBar) {
      const filters = [
        { id: 'all', label: `All (${sum.total})` },
        ...TROPHY_TIERS.map((t) => ({ id: t.id, label: `${t.label} (${t.difficultyHint})` })),
        { id: 'unlocked', label: `Unlocked (${sum.unlocked})` },
        { id: 'locked', label: `Locked (${sum.total - sum.unlocked})` },
      ];
      this.els.filterBar.innerHTML = filters
        .map(
          (f) =>
            `<button type="button" class="theme-pill ${f.id === this.selectedFilter ? 'active' : ''}" data-trophy-filter="${f.id}">${f.label}</button>`
        )
        .join('');
    }

    const all = achievementStore.getAllWithStatus();
    const filtered = all.filter((item) => {
      switch (this.selectedFilter) {
        case 'all':
          return true;
        case 'unlocked':
          return item.unlocked;
        case 'locked':
          return !item.unlocked;
        default:
          return item.tier === this.selectedFilter;
      }
    });

    this.els.grid.innerHTML = '';
    if (filtered.length === 0) {
      this.els.grid.innerHTML =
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
          <div class="trophy-card-title">${escapeHtml(item.title)}</div>
          <div class="trophy-card-desc">${escapeHtml(item.desc)}</div>
          <div class="trophy-card-status">${statusText}</div>
        </div>
      `;
      this.els.grid.appendChild(card);
    }
  }

  _enqueueToast(event) {
    if (!this.els.toast || !event?.trophy) return;
    this.toastQueue.push(event);
    if (!this.toastActive) {
      this._drainToastQueue();
    }
  }

  _drainToastQueue() {
    if (this.toastQueue.length === 0) {
      this.toastActive = false;
      return;
    }
    this.toastActive = true;
    const ev = this.toastQueue.shift();
    const { trophy, tier, isFirstUnlock, timesEarned } = ev;

    this.els.toast.style.setProperty('--tier-color', tier.color);
    this.els.toastMedal.innerHTML = getTrophyMedalSvg(trophy, true);
    this.els.toastKicker.textContent = isFirstUnlock
      ? 'TROPHY UNLOCKED!'
      : `ENCORE FEAT! (×${timesEarned})`;
    this.els.toastKicker.style.color = tier.darkColor;
    this.els.toastTier.textContent = tier.label;
    this.els.toastTier.style.background = tier.bgColor;
    this.els.toastTier.style.color = tier.darkColor;
    this.els.toastTitle.textContent = trophy.title;
    this.els.toastDesc.textContent = trophy.desc;

    sfx.playTrophy(tier.rank);
    this.els.toast.classList.add('show');

    setTimeout(() => {
      this.els.toast.classList.remove('show');
      setTimeout(() => {
        this._drainToastQueue();
      }, 340);
    }, 3400);
  }
}
