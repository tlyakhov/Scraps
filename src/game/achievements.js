'use strict';

import { getWeaponsForSpecies } from './constants.js';
import { readJsonStorage, writeJsonStorage } from '../storage/storageAdapter.js';

const STORAGE_KEY = 'scraps_trophies_v1';

// [id, rank, label, difficultyHint, color, darkColor, bgColor, medalFill, medalRim, replayDisplay]
export const TROPHY_TIERS = Object.freeze(
  [
    ['tissue', 0, 'Tissue Paper', 'Novice', '#5F8F52', '#365A2E', '#E8F3E3', '#9CC48E', '#58824B', false],
    ['notebook', 1, 'Loose-Leaf', 'Easy', '#3A7EA0', '#21536C', '#E4F1F8', '#7DB8D6', '#2E6B8A', false],
    ['cardstock', 2, 'Heavy Cardstock', 'Intermediate', '#C78A24', '#7C510C', '#FBF0D9', '#EBC165', '#A86F14', true],
    ['corrugated', 3, 'Triple-Corrugated', 'Hard', '#C84B39', '#86291C', '#FCE9E5', '#E57A6B', '#9C3223', true],
    ['origami_god', 4, 'Unfoldable Legend', 'Impossible', '#7B4397', '#4E2266', '#F2E7FA', '#C08AE0', '#622D80', true],
  ].map(([id, rank, label, difficultyHint, color, darkColor, bgColor, medalFill, medalRim, replayDisplay]) =>
    ({ id, rank, label, difficultyHint, color, darkColor, bgColor, medalFill, medalRim, replayDisplay })
  )
);

export const TROPHY_TIER_BY_ID = Object.freeze(Object.fromEntries(TROPHY_TIERS.map((t) => [t.id, t])));

export const ACHIEVEMENT_CONFIG = Object.freeze({
  HEAVY_HITTER_TURN_DMG: 60,
  HIGH_WIND_THRESHOLD: 100,
  CLOSE_CALL_MAX_HP: 15,
  DOUBLE_FOLD_KILLS: 2,
  TRIPLE_KILL_COUNT: 3,
  ONE_TURN_WIPE_MIN_TEAM_SIZE: 2,
  IRON_SCRAP_KILLS: 4,
  MULTI_TEAM_MIN_COUNT: 3,
});

const BOUNCING_WEAPON_IDS = new Set([
  'grenade', 'yuzu_cluster', 'pouch_cluster', 'honeycomb_cluster', 'yarn_bomb', 'moss_boulder', 'shell_ricochet',
]);
const MELEE_OR_GEYSER_KINDS = new Set(['melee', 'geyser']);

// [id, tier, title, desc, icon]
export const TROPHY_DEFINITIONS = Object.freeze(
  [
    ['first_cut', 'tissue', 'First Paper Cut', 'Eliminate an enemy Scrap in battle.', 'scissors'],
    ['splash_zone', 'tissue', 'Soggy Origami', 'Knock an enemy Scrap into the water to drown them.', 'wave'],
    ['crafty_builder', 'tissue', 'Arts & Crafts', 'Use a Paper Shovel, Grappling Hook, or Wooden Barrier during a match.', 'tools'],
    ['first_victory', 'tissue', 'Crisp Victory', 'Win a match with a human-controlled team.', 'crown'],
    ['heavy_hitter', 'notebook', 'Paperweight', 'Deal 60 or more total damage to enemies in a single turn.', 'burst'],
    ['billiard_bank', 'notebook', 'Bank Shot', 'Eliminate an enemy Scrap with a bouncing explosive (Grenade, Cluster, Yarn Bomb, or Ricochet).', 'bounce'],
    ['high_ground_hero', 'notebook', 'Cliffhanger', 'Launch a Grappling Hook and deal damage to an enemy on the very same turn.', 'hook'],
    ['tunnel_rat', 'notebook', 'Paper Shredder', 'Dig through terrain with the Paper Shovel and deal enemy damage on the same turn.', 'shovel'],
    ['double_fold', 'cardstock', 'Double Fold', 'Eliminate 2 or more enemy Scraps in a single turn.', 'double'],
    ['clean_sweep', 'cardstock', 'Mint Condition', 'Win a match without losing a single Scrap on your team.', 'shield'],
    ['wind_whisperer', 'cardstock', 'Against the Grain', 'Damage an enemy with a wind-affected weapon during strong wind (10+ on the gauge).', 'wind'],
    ['hard_boiled', 'cardstock', 'Origami Sensei', 'Defeat a Hard-difficulty CPU team in a match.', 'star'],
    ['domino_dunk', 'corrugated', 'Domino Dunk', 'Send an enemy Scrap into the water using a Melee Slam or Spring Geyser.', 'geyser'],
    ['close_call', 'corrugated', 'Hanging by a Thread', 'Win a match while your final surviving Scrap has 15 HP or less.', 'heart'],
    ['full_arsenal', 'corrugated', 'Master Crafter', 'Deal enemy damage with every offensive weapon available to your team in a single match.', 'arsenal'],
    ['four_way_crown', 'corrugated', 'Scrapbook Champion', 'Win a 3-team or 4-team free-for-all match.', 'trophy'],
    ['one_turn_wipe', 'origami_god', 'Total Paper Jam', 'Eliminate an entire enemy team (2+ Scraps) in a single turn!', 'lightning'],
    ['untouchable', 'origami_god', 'Zero Creases', 'Win a match without your team taking a single point of damage!', 'diamond'],
    ['triple_kill', 'origami_god', 'Confetti Apocalypse', 'Eliminate 3 or more enemy Scraps in a single turn!', 'comet'],
    ['iron_scrap', 'origami_god', 'Last Scrap Standing', 'Score 4 or more enemy eliminations with one individual Scrap in a single match.', 'laurel'],
  ].map(([id, tier, title, desc, icon]) => ({ id, tier, title, desc, icon }))
);

export const TROPHY_BY_ID = Object.freeze(Object.fromEntries(TROPHY_DEFINITIONS.map((t) => [t.id, t])));

const TOOL_EMBLEM = (hi) => `<path d="M12 24 L24 12 M15 11 L25 11 L25 21" stroke="${hi}" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" fill="none"/>`;
const MEDAL_EMBLEMS = {
  wave: (hi) => `<path d="M9 21 Q13 15 18 20 Q23 25 27 18" stroke="${hi}" stroke-width="2.6" stroke-linecap="round" fill="none"/><circle cx="18" cy="13" r="2.2" fill="${hi}"/>`,
  crown: (hi) => `<polygon points="10,24 11,14 15,18 18,12 21,18 25,14 26,24" fill="${hi}"/>`,
  shield: (hi) => `<path d="M18 10 L25 13 V19 C25 23 21.5 26 18 27.5 C14.5 26 11 23 11 19 V13 Z" fill="${hi}"/>`,
  lightning: (hi) => `<polygon points="19,9 11,20 17,20 15,28 25,16 19,16" fill="${hi}"/>`,
  diamond: (hi) => `<polygon points="18,9 26,18 18,27 10,18" fill="${hi}"/>`,
  heart: (hi) => `<path d="M18 26 C18 26 10 21 10 15.5 C10 12.8 12.2 11 14.6 11 C16.2 11 17.4 11.9 18 13.1 C18.6 11.9 19.8 11 21.4 11 C23.8 11 26 12.8 26 15.5 C26 21 18 26 18 26 Z" fill="${hi}"/>`,
  wind: (hi) => `<path d="M9 15 H22 C24 15 24 11.5 21.5 11.5 M9 20 H25 C27 20 27 23.5 24.5 23.5" stroke="${hi}" stroke-width="2.4" stroke-linecap="round" fill="none"/>`,
  double: (hi) => `<text x="18" y="23" text-anchor="middle" font-family="Georgia,serif" font-weight="800" font-size="13" fill="${hi}">2×</text>`,
  comet: (hi) => `<text x="18" y="23" text-anchor="middle" font-family="Georgia,serif" font-weight="800" font-size="13" fill="${hi}">3×</text>`,
  tools: TOOL_EMBLEM,
  shovel: TOOL_EMBLEM,
  hook: TOOL_EMBLEM,
  arsenal: (hi) => `<rect x="11" y="11" width="5.5" height="5.5" rx="1" fill="${hi}"/><rect x="19.5" y="11" width="5.5" height="5.5" rx="1" fill="${hi}"/><rect x="11" y="19.5" width="5.5" height="5.5" rx="1" fill="${hi}"/><rect x="19.5" y="19.5" width="5.5" height="5.5" rx="1" fill="${hi}"/>`,
};
const DEFAULT_EMBLEM = (hi) => `<polygon points="18,10 20.5,15.5 26.5,16 22,20 23.4,26 18,22.8 12.6,26 14,20 9.5,16 15.5,15.5" fill="${hi}"/>`;

export function getTrophyMedalSvg(trophy, unlocked = true) {
  const tier = TROPHY_TIER_BY_ID[trophy?.tier] || TROPHY_TIERS[0];
  const fill = unlocked ? tier.medalFill : '#D5CCBC';
  const rim = unlocked ? tier.medalRim : '#9B907E';
  const hi = unlocked ? '#FAF4E6' : '#E7E0D3';
  const emblem = (MEDAL_EMBLEMS[trophy?.icon] || DEFAULT_EMBLEM)(hi);
  return `<svg viewBox="0 0 36 36" width="34" height="34" fill="none" xmlns="http://www.w3.org/2000/svg"><polygon points="18,2 31,9.5 31,26.5 18,34 5,26.5 5,9.5" fill="${fill}" stroke="${rim}" stroke-width="2"/><polygon points="18,5 28,11 28,25 18,31 8,25 8,11" fill="none" stroke="${hi}" stroke-opacity="0.38" stroke-width="1.2"/>${emblem}</svg>`;
}

export class AchievementStore {
  constructor(storage = null) {
    this._storage = storage;
    this.records = this._load();
    this.listeners = new Set();
    this.match = null;
  }

  _load() {
    let parsed = null;
    if (this._storage) {
      try {
        const raw = this._storage.getItem(STORAGE_KEY);
        parsed = raw ? JSON.parse(raw) : null;
      } catch {
        parsed = null;
      }
    } else {
      parsed = readJsonStorage(STORAGE_KEY, null);
    }
    return parsed && typeof parsed === 'object' ? parsed : {};
  }

  _persist() {
    if (this._storage) {
      try { this._storage.setItem(STORAGE_KEY, JSON.stringify(this.records)); } catch { /* ignore */ }
      return;
    }
    writeJsonStorage(STORAGE_KEY, this.records);
  }

  onTrophyEvent(cb) {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  resetAll() {
    this.records = {};
    this._persist();
  }

  getRecord(id) {
    const r = this.records[id];
    return r
      ? { unlocked: true, unlockedAt: r.unlockedAt || null, timesEarned: Math.max(1, Number(r.timesEarned) || 1) }
      : { unlocked: false, unlockedAt: null, timesEarned: 0 };
  }

  getAllWithStatus() {
    return TROPHY_DEFINITIONS.map((def) => ({ ...def, tierMeta: TROPHY_TIER_BY_ID[def.tier], ...this.getRecord(def.id) }));
  }

  getSummary() {
    let unlocked = 0;
    const byTier = Object.fromEntries(TROPHY_TIERS.map((t) => [t.id, { total: 0, unlocked: 0 }]));
    for (const def of TROPHY_DEFINITIONS) {
      byTier[def.tier].total += 1;
      if (this.records[def.id]) {
        unlocked += 1;
        byTier[def.tier].unlocked += 1;
      }
    }
    return { total: TROPHY_DEFINITIONS.length, unlocked, byTier };
  }

  getCurrentMatchAwards() {
    return this.match ? [...this.match.matchAwards] : [];
  }

  startMatch({ enabled = true, activeSlotIds = [], slotConfigs = {}, characters = [], initialTeamCounts = {} } = {}) {
    if (!enabled) {
      this.match = null;
      return;
    }
    const humanSlots = new Set(activeSlotIds.filter((id) => slotConfigs[id] && !slotConfigs[id].isAI));
    const hasHardCpu = activeSlotIds.some(
      (id) => slotConfigs[id]?.isAI && (slotConfigs[id]?.aiSkill === 'hard' || slotConfigs[id]?.aiSkill === 'master'),
    );
    const teamAvailableOffensiveWeapons = {};
    const teamWeaponsUsed = {};
    const teamDamageTaken = {};
    for (const slotId of activeSlotIds) {
      teamDamageTaken[slotId] = 0;
      teamWeaponsUsed[slotId] = new Set();
      const avail = new Set();
      for (const sc of characters.filter((s) => s.teamId === slotId)) {
        for (const w of Array.isArray(sc.weapons) ? sc.weapons : getWeaponsForSpecies(sc.species)) {
          if (!w.utility && w.ammo > 0) avail.add(w.id);
        }
      }
      teamAvailableOffensiveWeapons[slotId] = avail;
    }
    this.match = {
      activeSlotIds: [...activeSlotIds],
      slotConfigs: { ...slotConfigs },
      humanSlots,
      hasHardCpu,
      initialTeamCounts: { ...initialTeamCounts },
      teamAvailableOffensiveWeapons,
      teamWeaponsUsed,
      teamDamageTaken,
      killsByCharacterId: {},
      awardedThisMatch: new Set(),
      matchAwards: [],
      turn: this._createEmptyTurnState(null),
    };
  }

  endMatchTracking() {
    this.match = null;
  }

  _createEmptyTurnState(teamId) {
    return { teamId, damageDealt: 0, enemyKills: 0, killsPerVictimTeam: {}, usedGrapple: false, usedShovel: false };
  }

  onTurnStart(teamId) {
    if (this.match) this.match.turn = this._createEmptyTurnState(teamId);
  }

  recordUtilityUsed(teamId, weaponKind) {
    if (!this.match || !this.match.humanSlots.has(teamId)) return;
    this._award('crafty_builder');
    if (this.match.turn.teamId === teamId) {
      if (weaponKind === 'grapple') this.match.turn.usedGrapple = true;
      if (weaponKind === 'shovel') this.match.turn.usedShovel = true;
    }
  }

  recordDamageDealt({ attackerTeamId, victimTeamId, weaponId = null, windFactor = 0, wind = 0, amount = 0 }) {
    if (!this.match || amount <= 0) return;
    if (victimTeamId && this.match.teamDamageTaken[victimTeamId] !== undefined) {
      this.match.teamDamageTaken[victimTeamId] += amount;
    }
    if (!attackerTeamId || !this.match.humanSlots.has(attackerTeamId) || victimTeamId === attackerTeamId) return;

    if (this.match.turn.teamId === attackerTeamId) {
      this.match.turn.damageDealt += amount;
      if (this.match.turn.damageDealt >= ACHIEVEMENT_CONFIG.HEAVY_HITTER_TURN_DMG) this._award('heavy_hitter');
      if (this.match.turn.usedGrapple) this._award('high_ground_hero');
      if (this.match.turn.usedShovel) this._award('tunnel_rat');
    }
    if (windFactor > 0 && Math.abs(wind) >= ACHIEVEMENT_CONFIG.HIGH_WIND_THRESHOLD) this._award('wind_whisperer');

    const avail = weaponId ? this.match.teamAvailableOffensiveWeapons[attackerTeamId] : null;
    if (avail && avail.has(weaponId)) {
      this.match.teamWeaponsUsed[attackerTeamId].add(weaponId);
      if (avail.size > 0 && this.match.teamWeaponsUsed[attackerTeamId].size >= avail.size) this._award('full_arsenal');
    }
  }

  recordElimination({
    attackerTeamId, attackerCharacterId = null, victimTeamId, victimTeamRemainingAlive = 1,
    fromWater = false, weaponId = null, weaponKind = null, bounces = false,
  }) {
    if (!this.match || !attackerTeamId || !this.match.humanSlots.has(attackerTeamId) || victimTeamId === attackerTeamId) return;

    this._award('first_cut');
    if (fromWater) {
      this._award('splash_zone');
      if (MELEE_OR_GEYSER_KINDS.has(weaponKind)) this._award('domino_dunk');
    }
    if (bounces || (weaponId && BOUNCING_WEAPON_IDS.has(weaponId))) this._award('billiard_bank');

    if (attackerCharacterId) {
      const nextCount = (this.match.killsByCharacterId[attackerCharacterId] || 0) + 1;
      this.match.killsByCharacterId[attackerCharacterId] = nextCount;
      if (nextCount >= ACHIEVEMENT_CONFIG.IRON_SCRAP_KILLS) this._award('iron_scrap');
    }

    if (this.match.turn.teamId === attackerTeamId) {
      this.match.turn.enemyKills += 1;
      if (this.match.turn.enemyKills >= ACHIEVEMENT_CONFIG.DOUBLE_FOLD_KILLS) this._award('double_fold');
      if (this.match.turn.enemyKills >= ACHIEVEMENT_CONFIG.TRIPLE_KILL_COUNT) this._award('triple_kill');
      if (victimTeamId) {
        const vtKills = (this.match.turn.killsPerVictimTeam[victimTeamId] || 0) + 1;
        this.match.turn.killsPerVictimTeam[victimTeamId] = vtKills;
        const startCount = this.match.initialTeamCounts[victimTeamId] || 0;
        if (victimTeamRemainingAlive === 0 && startCount >= ACHIEVEMENT_CONFIG.ONE_TURN_WIPE_MIN_TEAM_SIZE && vtKills >= startCount) {
          this._award('one_turn_wipe');
        }
      }
    }
  }

  recordMatchEnd({ winnerSlot, characters = [] }) {
    if (!this.match || !winnerSlot || winnerSlot === 'draw' || !this.match.humanSlots.has(winnerSlot)) return;
    this._award('first_victory');
    const winnerChars = characters.filter((s) => s.teamId === winnerSlot);
    const alive = winnerChars.filter((s) => s.alive);
    const startCount = this.match.initialTeamCounts[winnerSlot] || winnerChars.length;
    if (startCount > 0 && alive.length >= startCount) this._award('clean_sweep');
    if (alive.length === 1 && alive[0].hp <= ACHIEVEMENT_CONFIG.CLOSE_CALL_MAX_HP) this._award('close_call');
    if ((this.match.teamDamageTaken[winnerSlot] || 0) === 0) this._award('untouchable');
    if (this.match.hasHardCpu) this._award('hard_boiled');
    if (this.match.activeSlotIds.length >= ACHIEVEMENT_CONFIG.MULTI_TEAM_MIN_COUNT) this._award('four_way_crown');
  }

  _award(trophyId) {
    const def = TROPHY_BY_ID[trophyId];
    if (!def || !this.match || this.match.awardedThisMatch.has(trophyId)) return false;
    const tier = TROPHY_TIER_BY_ID[def.tier];
    const existing = this.records[trophyId];
    const isFirstUnlock = !existing;
    if (!isFirstUnlock && !tier.replayDisplay) {
      this.match.awardedThisMatch.add(trophyId);
      return false;
    }
    const nextTimes = isFirstUnlock ? 1 : (Number(existing.timesEarned) || 1) + 1;
    this.records[trophyId] = { unlockedAt: existing?.unlockedAt || new Date().toISOString(), timesEarned: nextTimes };
    this._persist();
    this.match.awardedThisMatch.add(trophyId);
    const event = { trophy: def, tier, isFirstUnlock, timesEarned: nextTimes };
    this.match.matchAwards.push(event);
    for (const cb of this.listeners) {
      try { cb(event); } catch (err) { console.error('Trophy listener error:', err); }
    }
    return true;
  }
}

export const achievementStore = new AchievementStore();
