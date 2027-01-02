'use strict';

import { SPECIES_CONFIG, TEAMS, TEAM_SLOT_IDS } from '../game/constants.js';
import { WEAPON_DISPLAY_NAMES } from '../game/teamStore.js';
import { escapeHtml } from './uiUtils.js';

const DRAW_TITLE_COLOR = '#3A2A20';

function formatMatchDuration(sec) {
  const s = Math.max(0, Math.round(sec || 0));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${String(r).padStart(2, '0')}`;
}

/**
 * Post-Match Game Over & Match Statistics Modal UI.
 */
export class GameOverUI {
  constructor(nav) {
    this.nav = nav;
    this.els = {
      modal: document.getElementById('gameover-modal'),
      kicker: document.getElementById('gameover-kicker'),
      title: document.getElementById('gameover-title'),
      sub: document.getElementById('gameover-sub'),
      victoryStats: document.getElementById('victory-stats'),
      teamGrid: document.getElementById('gameover-team-grid'),
      highlights: document.getElementById('gameover-highlights'),
      trophies: document.getElementById('gameover-trophies'),
      btnPlayAgain: document.getElementById('btn-play-again'),
      btnWatchReplay: document.getElementById('btn-watch-replay'),
      btnTitle: document.getElementById('btn-gameover-title'),
    };

    this._bindEvents();
  }

  _bindEvents() {
    this.els.btnPlayAgain?.addEventListener('click', () => {
      this.els.btnPlayAgain.blur();
      this.hideModal();
      this.nav.enterBattleView();
      this.nav.restartCurrentMode();
    });

    this.els.btnWatchReplay?.addEventListener('click', () => {
      this.els.btnWatchReplay.blur();
      this.hideModal();
      this.nav.watchWinningReplay();
    });

    this.els.btnTitle?.addEventListener('click', () => {
      this.els.btnTitle.blur();
      this.nav.returnToTitleMenu();
    });
  }

  hideModal() {
    this.els.modal?.classList.add('hidden');
  }

  showModal() {
    this.els.modal?.classList.remove('hidden');
  }

  show({
    winnerSlot,
    winReason = 'elimination',
    scores = null,
    targetScore = 3,
    activeSlotIds = null,
    slotConfigs,
    matchLog,
    stats,
    matchSummary = null,
    matchTrophies = [],
    hasReplay = false,
  }) {
    this.nav.hideAirstrikeHint();
    this.nav.refreshMatchupSelectors();
    this.nav.syncTitleTrophyBadge();
    this._lastWinReason = winReason;
    this._lastScores = scores || {};
    this._lastTargetScore = targetScore || 3;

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

    this._renderHeader(winnerSlot, slots, slotConfigs, summary);
    this._renderOverviewStats(summary);
    this._renderTeamCards(summary.teamRows || []);
    this._renderHighlights(summary);
    this._renderMatchTrophies(matchTrophies);

    if (this.els.btnPlayAgain) {
      this.els.btnPlayAgain.textContent = summary.replayLabel || 'Replay Same Setup';
    }
    if (this.els.btnWatchReplay) {
      this.els.btnWatchReplay.classList.toggle('hidden', !hasReplay);
    }

    this.showModal();
  }

  _renderHeader(winnerSlot, slots, slotConfigs, summary) {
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
      if (this.els.kicker) {
        switch (summary.playerOutcome) {
          case 'defeat':
            this.els.kicker.textContent = 'Match Defeat';
            break;
          case 'cpu_win':
            this.els.kicker.textContent = 'Exhibition Complete';
            break;
          default:
            this.els.kicker.textContent = 'Scraps Victory!';
            break;
        }
      }
      if (this.els.title) {
        this.els.title.textContent = `${winnerCfg.name} Wins!`;
        this.els.title.style.color = pal.colorDark;
      }
      if (this.els.sub) {
        const scoreParts = slots.map((id) => `${slotConfigs?.[id]?.name || id} ${this._lastScores?.[id] ?? 0}`);
        const reasonStr =
          this._lastWinReason === 'flag_capture'
            ? `Captured ${this._lastTargetScore} flags (${scoreParts.join(' – ')})`
            : `Eliminated ${othersText} (${scoreParts.join(' – ')})`;
        this.els.sub.textContent = `${reasonStr} on ${summary.themeName}.`;
      }
    } else {
      if (this.els.kicker) this.els.kicker.textContent = 'Mutual Confetti!';
      if (this.els.title) {
        this.els.title.textContent = 'It’s a Draw!';
        this.els.title.style.color = DRAW_TITLE_COLOR;
      }
      if (this.els.sub) {
        this.els.sub.textContent = `Every Scrap splashed out on ${summary.themeName} (${summary.modeLabel})!`;
      }
    }
  }

  _renderOverviewStats(summary) {
    if (!this.els.victoryStats) return;
    const overviewBoxes = [
      { val: summary.turns, lbl: 'Turns' },
      { val: formatMatchDuration(summary.durationSec), lbl: 'Duration' },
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

  _renderTeamCards(teamRows) {
    if (!this.els.teamGrid) return;
    this.els.teamGrid.innerHTML = teamRows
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
              <span class="gameover-team-name" style="color:${pal.colorDark};">${escapeHtml(row.name)}</span>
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
            <div class="gameover-team-foot">${escapeHtml(details)}</div>
          </div>
        `;
      })
      .join('');
  }

  _renderHighlights(summary) {
    if (!this.els.highlights) return;
    const chips = [];
    const hl = summary.highlights || {};
    if (hl.mvpCharacter) {
      const spName = SPECIES_CONFIG[hl.mvpCharacter.species]?.label || hl.mvpCharacter.species;
      chips.push(
        `<span class="gameover-highlight-chip"><strong>MVP:</strong> ${escapeHtml(hl.mvpCharacter.name)} (${escapeHtml(spName)}) — ${hl.mvpCharacter.damageDealt} dmg${hl.mvpCharacter.kills > 0 ? `, ${hl.mvpCharacter.kills} KO` : ''}</span>`
      );
    }
    if (hl.biggestHit) {
      chips.push(
        `<span class="gameover-highlight-chip"><strong>Biggest Hit:</strong> ${hl.biggestHit.amount} dmg by ${escapeHtml(hl.biggestHit.attackerName)} (${escapeHtml(hl.biggestHit.weaponName)})</span>`
      );
    }
    if (hl.deadliestWeapon) {
      const detail =
        hl.deadliestWeapon.kills > 0
          ? `${hl.deadliestWeapon.kills} KO`
          : `${hl.deadliestWeapon.damage} dmg`;
      chips.push(
        `<span class="gameover-highlight-chip"><strong>Top Weapon:</strong> ${escapeHtml(hl.deadliestWeapon.name)} (${detail})</span>`
      );
    }
    if (summary.fallDamageTotal > 0) {
      chips.push(
        `<span class="gameover-highlight-chip"><strong>Fall Damage:</strong> ${summary.fallDamageTotal} total</span>`
      );
    }
    if (chips.length > 0) {
      this.els.highlights.innerHTML = chips.join('');
      this.els.highlights.classList.remove('hidden');
    } else {
      this.els.highlights.classList.add('hidden');
    }
  }

  _renderMatchTrophies(matchTrophies) {
    if (!this.els.trophies) return;
    if (Array.isArray(matchTrophies) && matchTrophies.length > 0) {
      this.els.trophies.classList.remove('hidden');
      this.els.trophies.innerHTML = `
        <div class="gameover-trophies-head">Trophies Earned This Match (${matchTrophies.length})</div>
        <div class="gameover-trophies-list">
          ${matchTrophies
            .map(
              (ev) =>
                `<span class="gameover-trophy-chip" style="background:${ev.tier.bgColor};color:${ev.tier.darkColor};">${ev.isFirstUnlock ? '★' : '↻'} ${escapeHtml(ev.trophy.title)}</span>`
            )
            .join('')}
        </div>
      `;
    } else {
      this.els.trophies.classList.add('hidden');
    }
  }
}
