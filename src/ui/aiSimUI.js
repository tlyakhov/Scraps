'use strict';

import { TEAM_SLOT_IDS, getAllWeaponDisplayNames } from '../game/constants.js';
import {
  DEFAULT_MATCH_RULES,
  TERRAIN_ARCHETYPE_OPTIONS,
  normalizeMatchRules,
} from '../game/matchConfig.js';
import {
  HeadlessBattleSimulator,
  aggregateHeadlessReports,
} from '../game/headlessBattleSim.js';
import { escapeHtml } from './uiUtils.js';

const TICKS_PER_UI_SLICE = 360; // ~6 simulated seconds per frame chunk -> responsive UI at max CPU speed
const SEED_STEP = 137;

/**
 * In-Game Debug / Testing Workflow for Maximum-Speed Headless AI-vs-AI Self-Play
 * (Zero Rendering, Zero WebGL, Zero DOM/Audio Overhead).
 *
 * Lives as a tab inside the Test Cases & Debug Lab modal so developers/players can
 * run multi-match AI sweeps in seconds, inspect weapon variety & anomaly diagnostics,
 * or click "Watch Live AI Demo" to observe the exact same matchup rendered on screen.
 */
export class AiSimUI {
  constructor(scene, nav, onCloseParent) {
    this.scene = scene;
    this.nav = nav;
    this.onCloseParent = onCloseParent;

    this._running = false;
    this._cancelRequested = false;
    this._timerId = null;
    this._activeSim = null;
    this._completedReports = [];
    this._totalMatches = 0;
    this._weaponNames = getAllWeaponDisplayNames();

    this.els = {
      matches: document.getElementById('aisim-matches'),
      teams: document.getElementById('aisim-teams'),
      characters: document.getElementById('aisim-characters'),
      skillA: document.getElementById('aisim-skill-a'),
      skillB: document.getElementById('aisim-skill-b'),
      skillC: document.getElementById('aisim-skill-c'),
      skillD: document.getElementById('aisim-skill-d'),
      skillCWrap: document.getElementById('aisim-skill-c-wrap'),
      skillDWrap: document.getElementById('aisim-skill-d-wrap'),
      archetype: document.getElementById('aisim-archetype'),
      mapSize: document.getElementById('aisim-mapsize'),
      seed: document.getElementById('aisim-seed'),
      progressFill: document.getElementById('aisim-progress-fill'),
      status: document.getElementById('aisim-status'),
      speedBadge: document.getElementById('aisim-speed-badge'),
      healthPill: document.getElementById('aisim-health-pill'),
      metricsGrid: document.getElementById('aisim-metrics-grid'),
      winsLine: document.getElementById('aisim-wins-line'),
      weaponsLine: document.getElementById('aisim-weapons-line'),
      anomaliesBox: document.getElementById('aisim-anomalies-box'),
      logPre: document.getElementById('aisim-log-pre'),
      btnRun: document.getElementById('btn-aisim-run'),
      btnStop: document.getElementById('btn-aisim-stop'),
      btnWatch: document.getElementById('btn-aisim-watch'),
    };

    this._populateDropdowns();
    this._bindEvents();
    this._syncSkillVisibility();
  }

  _populateDropdowns() {
    if (this.els.archetype) {
      this.els.archetype.innerHTML = TERRAIN_ARCHETYPE_OPTIONS.map(
        (a) => `<option value="${a.id}">${escapeHtml(a.label)}</option>`
      ).join('');
    }
  }

  _bindEvents() {
    this.els.teams?.addEventListener('change', () => this._syncSkillVisibility());
    this.els.btnRun?.addEventListener('click', () => this.startRun());
    this.els.btnStop?.addEventListener('click', () => this.stop());
    this.els.btnWatch?.addEventListener('click', () => this._launchRenderedDemo());
  }

  _syncSkillVisibility() {
    const count = Number(this.els.teams?.value) || 2;
    this.els.skillCWrap?.classList.toggle('hidden', count < 3);
    this.els.skillDWrap?.classList.toggle('hidden', count < 4);
  }

  _readConfig() {
    const matchCount = Math.max(1, Math.min(32, Number(this.els.matches?.value) || 4));
    const teamCount = Math.max(2, Math.min(4, Number(this.els.teams?.value) || 2));
    const charactersPerTeam = Math.max(1, Math.min(8, Number(this.els.characters?.value) || 3));
    const baseSeed = Math.max(1, Math.min(999999, Math.round(Number(this.els.seed?.value) || 5101)));
    const mapSize = this.els.mapSize?.value === 'standard' ? 'standard' : 'compact';
    const terrainArchetype = this.els.archetype?.value || 'random';
    const teamSkills = {
      teamA: this.els.skillA?.value || 'hard',
      teamB: this.els.skillB?.value || 'hard',
      teamC: this.els.skillC?.value || 'medium',
      teamD: this.els.skillD?.value || 'easy',
    };

    const rules = normalizeMatchRules({
      ...DEFAULT_MATCH_RULES,
      teamCount,
      teamACharacterCount: charactersPerTeam,
      teamBCharacterCount: charactersPerTeam,
      teamCCharacterCount: charactersPerTeam,
      teamDCharacterCount: charactersPerTeam,
      teamAControl: `cpu_${teamSkills.teamA}`,
      teamBControl: `cpu_${teamSkills.teamB}`,
      teamCControl: `cpu_${teamSkills.teamC}`,
      teamDControl: `cpu_${teamSkills.teamD}`,
      mapSize,
      terrainArchetype,
      suddenDeathTurn: 18,
    });

    return { matchCount, teamCount, charactersPerTeam, baseSeed, teamSkills, rules };
  }

  stop() {
    this._cancelRequested = true;
    this._running = false;
    if (this._timerId !== null) {
      clearTimeout(this._timerId);
      this._timerId = null;
    }
    this._activeSim = null;
    this._setRunningUi(false);
    if (this.els.status) {
      this.els.status.textContent = `Stopped (${this._completedReports.length}/${this._totalMatches} completed).`;
    }
  }

  _setRunningUi(running) {
    if (this.els.btnRun) this.els.btnRun.disabled = running;
    this.els.btnStop?.classList.toggle('hidden', !running);
  }

  startRun() {
    if (this._running) return;
    const cfg = this._readConfig();
    this._running = true;
    this._cancelRequested = false;
    this._completedReports = [];
    this._totalMatches = cfg.matchCount;
    this._setRunningUi(true);

    if (this.els.progressFill) this.els.progressFill.style.width = '2%';
    if (this.els.status) {
      this.els.status.textContent = `Simulating match 1 / ${cfg.matchCount} (no rendering)...`;
    }
    if (this.els.speedBadge) this.els.speedBadge.textContent = 'Running...';
    if (this.els.healthPill) {
      this.els.healthPill.textContent = 'Simulating';
      this.els.healthPill.className = 'aisim-health-pill running';
    }

    let matchIdx = 0;
    const startNextMatch = () => {
      if (this._cancelRequested) return;
      if (matchIdx >= cfg.matchCount) {
        this._running = false;
        this._activeSim = null;
        this._setRunningUi(false);
        if (this.els.progressFill) this.els.progressFill.style.width = '100%';
        const agg = aggregateHeadlessReports(this._completedReports);
        this._renderAggregate(agg, true);
        return;
      }

      const seed = cfg.baseSeed + matchIdx * SEED_STEP;
      this._activeSim = new HeadlessBattleSimulator({
        seed,
        teamCount: cfg.teamCount,
        teamSkills: cfg.teamSkills,
        rules: cfg.rules,
      });
      pumpSlice();
    };

    const pumpSlice = () => {
      if (this._cancelRequested || !this._activeSim) return;
      const stepRes = this._activeSim.stepBatch(TICKS_PER_UI_SLICE);

      if (stepRes.finished) {
        this._completedReports.push(this._activeSim.getReport());
        matchIdx += 1;
        const pct = Math.round((matchIdx / cfg.matchCount) * 100);
        if (this.els.progressFill) this.els.progressFill.style.width = `${pct}%`;
        const agg = aggregateHeadlessReports(this._completedReports);
        this._renderAggregate(agg, false);
        this._timerId = setTimeout(startNextMatch, 0);
      } else {
        const subPct = ((matchIdx + Math.min(0.92, stepRes.turnNumber / 24)) / cfg.matchCount) * 100;
        if (this.els.progressFill) this.els.progressFill.style.width = `${Math.round(subPct)}%`;
        if (this.els.status) {
          this.els.status.textContent = `Match ${matchIdx + 1}/${cfg.matchCount} • Turn ${stepRes.turnNumber} (${stepRes.simTimeSec.toFixed(0)}s sim)...`;
        }
        this._timerId = setTimeout(pumpSlice, 0);
      }
    };

    this._timerId = setTimeout(startNextMatch, 0);
  }

  _renderAggregate(agg, done) {
    if (this.els.speedBadge) {
      this.els.speedBadge.textContent = `${agg.avgSpeedup}× real-time`;
    }
    if (this.els.status && done) {
      this.els.status.textContent = `Simulated ${agg.matchCount} match${agg.matchCount === 1 ? '' : 'es'} (${agg.totalSimSec}s game time) in ${agg.totalWallMs}ms!`;
    }

    const healthy =
      agg.totalNanErrors === 0 &&
      agg.totalPhaseStalls === 0 &&
      agg.totalTimeouts === 0 &&
      agg.matchTimeouts === 0;
    if (this.els.healthPill) {
      this.els.healthPill.textContent = healthy
        ? agg.anomalies.length === 0
          ? 'All Checks Passed'
          : `${agg.anomalies.length} Advisory`
        : 'Anomalies Detected';
      this.els.healthPill.className = `aisim-health-pill ${
        healthy ? (agg.anomalies.length === 0 ? 'ok' : 'warn') : 'bad'
      }`;
    }

    if (this.els.metricsGrid) {
      this.els.metricsGrid.innerHTML = `
        <div class="aisim-stat-box"><span>Matches</span><strong>${agg.matchCount}</strong></div>
        <div class="aisim-stat-box"><span>Avg Turns</span><strong>${agg.avgTurns}</strong></div>
        <div class="aisim-stat-box"><span>Enemy Dmg</span><strong>${agg.totalEnemyDamage}</strong></div>
        <div class="aisim-stat-box"><span>Self-Dmg %</span><strong>${agg.selfDamagePct}%</strong></div>
      `;
    }

    if (this.els.winsLine) {
      const winParts = TEAM_SLOT_IDS.filter((s) => agg.winsBySlot[s])
        .map((s) => `${s.replace('team', 'Team ')}: ${agg.winsBySlot[s]}W`);
      if (agg.draws > 0) winParts.push(`Draws: ${agg.draws}`);
      this.els.winsLine.textContent = `Outcomes: ${winParts.join(' • ') || '—'} | Shots: ${agg.totalShots} | KOs: ${agg.totalKills} (Drowns: ${agg.totalDrownings}) | Timeouts: ${agg.totalTimeouts} | NaN: ${agg.totalNanErrors}`;
    }

    if (this.els.weaponsLine) {
      const top = Object.entries(agg.weaponsUsed)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 6)
        .map(([id, cnt]) => `${this._weaponNames[id] || id} (${cnt})`)
        .join(', ');
      this.els.weaponsLine.textContent = `Top Weapons: ${top || '—'}`;
    }

    if (this.els.anomaliesBox) {
      if (agg.anomalies.length === 0) {
        this.els.anomaliesBox.innerHTML =
          '<div class="aisim-anom-ok">Zero timeouts, zero phase stalls, zero NaN errors, healthy self-preservation!</div>';
      } else {
        this.els.anomaliesBox.innerHTML = agg.anomalies
          .slice(0, 5)
          .map((a) => `<div class="aisim-anom-item">Seed ${a.seed}: ${escapeHtml(a.message)}</div>`)
          .join('');
      }
    }

    const latest = agg.reports[agg.reports.length - 1];
    if (this.els.logPre && latest) {
      const lines = (latest.telemetry.turnLog || []).slice(-14).map((t) => {
        const wLabel = t.weaponId ? this._weaponNames[t.weaponId] || t.weaponId : 'No Shot';
        const dmgStr =
          t.enemyDamage > 0 || t.selfDamage > 0
            ? `dmg:${t.enemyDamage}${t.selfDamage > 0 ? ` self:${t.selfDamage}` : ''}`
            : 'miss';
        const skillTag = (t.aiSkill || 'med').slice(0, 3).toUpperCase();
        return `T${String(t.turn).padStart(2, '0')} [${t.teamId.slice(-1)}/${skillTag}] ${t.characterName}: ${wLabel} -> ${dmgStr}${t.kills ? ` (${t.kills} KO)` : ''}`;
      });
      this.els.logPre.textContent =
        lines.length > 0
          ? `Match #${agg.reports.length} (seed ${latest.seed} -> ${latest.winnerSlot || 'draw'} in ${latest.turns} turns, ${latest.speedupFactor}x):\n` +
            lines.join('\n')
          : 'No turn events recorded.';
    }
  }

  _launchRenderedDemo() {
    this.stop();
    const cfg = this._readConfig();
    if (typeof this.onCloseParent === 'function') this.onCloseParent();
    this.nav.enterBattleView();
    this.scene.startMatch({
      rules: cfg.rules,
      isCustomMode: true,
      demoSpeed: 2,
    });
  }
}
