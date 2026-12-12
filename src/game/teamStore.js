'use strict';

import {
  SPECIES_CONFIG,
  ALL_SPECIES_IDS,
  DEFAULT_SQUAD_SPECIES,
  TEAM_SLOT_IDS,
  getAllWeaponDisplayNames,
} from './constants.js';
import { getDefaultAccessories } from '../art/accessories.js';

const TEAMS_STORAGE_KEY = 'scraps_teams_v2';
const MATCHUP_STORAGE_KEY = 'scraps_matchup_v2';

export const WEAPON_DISPLAY_NAMES = getAllWeaponDisplayNames();

function createEmptyStats() {
  return {
    matches: 0,
    wins: 0,
    losses: 0,
    draws: 0,
    damageDealt: 0,
    totalKills: 0,
    drownKills: 0,
    weaponKills: {},
  };
}

function makeScrapMember(species, name, accessories = null) {
  const migratedSpecies = species === 'orangutan' ? 'kangaroo' : species;
  const sp = SPECIES_CONFIG[migratedSpecies] ? migratedSpecies : 'capybara';
  const rawAcc = accessories || {};
  const extraVal = rawAcc.extra === 'yuzu' ? 'none' : (rawAcc.extra ?? getDefaultAccessories(sp).extra);
  const resolvedName =
    species === 'orangutan' && (!name || name === 'Mango')
      ? SPECIES_CONFIG[sp].defaultName
      : name || SPECIES_CONFIG[sp].defaultName;
  return {
    species: sp,
    name: resolvedName.trim().slice(0, 14),
    accessories: {
      ...getDefaultAccessories(sp),
      hat: rawAcc.hat ?? getDefaultAccessories(sp).hat,
      outfit: rawAcc.outfit ?? getDefaultAccessories(sp).outfit,
      neckwear: rawAcc.neckwear ?? getDefaultAccessories(sp).neckwear,
      extra: extraVal,
    },
  };
}

function getDefaultTeams() {
  return [
    {
      id: 'team_origami',
      name: 'Team Origami',
      type: 'human',
      aiSkill: 'medium',
      scraps: [
        makeScrapMember('capybara', 'Biscuit', { hat: 'none', outfit: 'belt', neckwear: 'bandana', extra: 'none' }),
        makeScrapMember('giraffe', 'Noodle', { hat: 'beret', outfit: 'striped_tee', neckwear: 'knit_scarf', extra: 'none' }),
        makeScrapMember('dog', 'Waffles', { hat: 'beanie', outfit: 'overalls', neckwear: 'bandana', extra: 'none' }),
        makeScrapMember('cat', 'Mochi', { hat: 'none', outfit: 'tutu', neckwear: 'bowtie', extra: 'flower' }),
      ],
      stats: createEmptyStats(),
    },
    {
      id: 'team_collage',
      name: 'Team Collage',
      type: 'cpu',
      aiSkill: 'medium',
      scraps: [
        makeScrapMember('fox', 'Rusty', { hat: 'sunhat', outfit: 'vest', neckwear: 'bandana', extra: 'none' }),
        makeScrapMember('bear', 'Barnaby', { hat: 'beanie', outfit: 'overalls', neckwear: 'knit_scarf', extra: 'backpack' }),
        makeScrapMember('zebra', 'Zigzag', { hat: 'sailor_cap', outfit: 'striped_tee', neckwear: 'cape', extra: 'none' }),
        makeScrapMember('armadillo', 'Rolly', { hat: 'propeller', outfit: 'belt', neckwear: 'medal', extra: 'none' }),
      ],
      stats: createEmptyStats(),
    },
    {
      id: 'team_canopy',
      name: 'Canopy Crew',
      type: 'cpu',
      aiSkill: 'hard',
      scraps: [
        makeScrapMember('kangaroo', 'Joey', { hat: 'crown', outfit: 'vest', neckwear: 'cape', extra: 'none' }),
        makeScrapMember('sloth', 'Dozy', { hat: 'tophat', outfit: 'hoodie', neckwear: 'bowtie', extra: 'none' }),
        makeScrapMember('fox', 'Ember', { hat: 'beret', outfit: 'belt', neckwear: 'knit_scarf', extra: 'wings' }),
        makeScrapMember('bear', 'Timber', { hat: 'chef_hat', outfit: 'overalls', neckwear: 'medal', extra: 'bandaid' }),
      ],
      stats: createEmptyStats(),
    },
    {
      id: 'team_cadets',
      name: 'Confetti Cadets',
      type: 'cpu',
      aiSkill: 'easy',
      scraps: [
        makeScrapMember('capybara', 'Tofu', { hat: 'partyhat', outfit: 'striped_tee', neckwear: 'bandana', extra: 'none' }),
        makeScrapMember('sloth', 'Nappy', { hat: 'sunhat', outfit: 'hoodie', neckwear: 'knit_scarf', extra: 'flower' }),
        makeScrapMember('armadillo', 'Pebble', { hat: 'beanie', outfit: 'belt', neckwear: 'bandana', extra: 'backpack' }),
        makeScrapMember('dog', 'Peanut', { hat: 'propeller', outfit: 'vest', neckwear: 'bowtie', extra: 'none' }),
      ],
      stats: createEmptyStats(),
    },
  ];
}

function normalizeTeam(raw) {
  const scraps = [];
  for (let i = 0; i < 4; i++) {
    const rawM = raw?.scraps?.[i];
    if (rawM && typeof rawM === 'object') {
      scraps.push(makeScrapMember(rawM.species, rawM.name, rawM.accessories));
    } else {
      const sp = DEFAULT_SQUAD_SPECIES[i] || ALL_SPECIES_IDS[i % ALL_SPECIES_IDS.length];
      scraps.push(makeScrapMember(sp, SPECIES_CONFIG[sp].defaultName));
    }
  }

  const s = raw?.stats || {};
  const weaponKills = {};
  if (s.weaponKills && typeof s.weaponKills === 'object') {
    for (const [k, v] of Object.entries(s.weaponKills)) {
      if (Number.isFinite(v) && v > 0) weaponKills[k] = Math.floor(v);
    }
  }
  return {
    id: raw?.id || `team_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    name: (raw?.name || 'Untitled Scraps').trim().slice(0, 24),
    type: raw?.type === 'human' ? 'human' : 'cpu',
    aiSkill: ['easy', 'medium', 'hard'].includes(raw?.aiSkill) ? raw.aiSkill : 'medium',
    scraps,
    stats: {
      matches: Math.max(0, Math.floor(s.matches || 0)),
      wins: Math.max(0, Math.floor(s.wins || 0)),
      losses: Math.max(0, Math.floor(s.losses || 0)),
      draws: Math.max(0, Math.floor(s.draws || 0)),
      damageDealt: Math.max(0, Math.floor(s.damageDealt || 0)),
      totalKills: Math.max(0, Math.floor(s.totalKills || 0)),
      drownKills: Math.max(0, Math.floor(s.drownKills || 0)),
      weaponKills,
    },
  };
}

class TeamStore {
  constructor() {
    this.teams = this._loadTeams();
    this.matchup = this._loadMatchup();
  }

  _loadTeams() {
    try {
      const raw = localStorage.getItem(TEAMS_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length >= 2) {
          return parsed.map(normalizeTeam);
        }
      }
    } catch {
      // ignore storage errors
    }
    const defaults = getDefaultTeams();
    this._saveTeams(defaults);
    return defaults;
  }

  _saveTeams(teams = this.teams) {
    try {
      localStorage.setItem(TEAMS_STORAGE_KEY, JSON.stringify(teams));
    } catch {
      // ignore storage errors
    }
  }

  _buildNormalizedMatchup(raw = {}) {
    const maxPossible = Math.min(TEAM_SLOT_IDS.length, Math.max(2, this.teams.length));
    const reqCount = Number(raw?.teamCount);
    const teamCount = Number.isFinite(reqCount)
      ? Math.max(2, Math.min(maxPossible, Math.round(reqCount)))
      : 2;

    const rawIds = Array.isArray(raw?.teamIds)
      ? [...raw.teamIds]
      : [raw?.teamAId, raw?.teamBId, raw?.teamCId, raw?.teamDId];

    const used = new Set();
    const resolved = [];
    for (let i = 0; i < TEAM_SLOT_IDS.length; i++) {
      const candidate = rawIds[i];
      if (candidate && this.getTeamById(candidate) && !used.has(candidate)) {
        resolved.push(candidate);
        used.add(candidate);
      } else {
        const fallbackTeam = this.teams.find((t) => !used.has(t.id)) || this.teams[i % this.teams.length];
        if (fallbackTeam) {
          resolved.push(fallbackTeam.id);
          used.add(fallbackTeam.id);
        }
      }
    }
    return {
      teamCount,
      teamIds: resolved,
      teamAId: resolved[0],
      teamBId: resolved[1],
    };
  }

  _loadMatchup() {
    try {
      const raw = localStorage.getItem(MATCHUP_STORAGE_KEY);
      if (raw) {
        return this._buildNormalizedMatchup(JSON.parse(raw));
      }
    } catch {
      // ignore
    }
    return this._buildNormalizedMatchup({ teamCount: 2 });
  }

  _saveMatchup() {
    try {
      localStorage.setItem(MATCHUP_STORAGE_KEY, JSON.stringify(this.matchup));
    } catch {
      // ignore
    }
  }

  getAllTeams() {
    return this.teams;
  }

  getTeamById(id) {
    return this.teams.find((t) => t.id === id) || null;
  }

  getMatchup() {
    this.matchup = this._buildNormalizedMatchup(this.matchup);
    const activeSlotIds = TEAM_SLOT_IDS.slice(0, this.matchup.teamCount);
    const slotTeams = {};
    for (let i = 0; i < TEAM_SLOT_IDS.length; i++) {
      const slotId = TEAM_SLOT_IDS[i];
      const team = this.getTeamById(this.matchup.teamIds[i]) || this.teams[i % this.teams.length];
      if (team) slotTeams[slotId] = team;
    }
    return {
      teamCount: this.matchup.teamCount,
      activeSlotIds,
      slotTeams,
      teamA: slotTeams.teamA,
      teamB: slotTeams.teamB,
      teamC: slotTeams.teamC,
      teamD: slotTeams.teamD,
    };
  }

  setTeamCount(count) {
    const desired = Math.max(2, Math.min(TEAM_SLOT_IDS.length, Math.round(Number(count) || 2)));
    // Auto-add extra saved squads from default templates if the user deleted teams below desired count
    if (this.teams.length < desired) {
      const defaults = getDefaultTeams();
      for (const tpl of defaults) {
        if (this.teams.length >= desired) break;
        if (!this.teams.some((t) => t.name === tpl.name)) {
          this.createTeam({
            name: tpl.name,
            type: tpl.type,
            aiSkill: tpl.aiSkill,
            scraps: tpl.scraps,
          });
        }
      }
      while (this.teams.length < desired) {
        this.createTeam({ name: `Paper Squad ${this.teams.length + 1}`, type: 'cpu', aiSkill: 'medium' });
      }
    }
    this.matchup = this._buildNormalizedMatchup({
      ...this.matchup,
      teamCount: desired,
    });
    this._saveMatchup();
    return this.getMatchup();
  }

  setSlotTeam(slotIdOrIdx, teamId) {
    const idx =
      typeof slotIdOrIdx === 'number' ? slotIdOrIdx : TEAM_SLOT_IDS.indexOf(slotIdOrIdx);
    if (idx < 0 || idx >= TEAM_SLOT_IDS.length) return;
    if (!this.getTeamById(teamId)) return;

    this.matchup = this._buildNormalizedMatchup(this.matchup);
    const nextIds = [...this.matchup.teamIds];
    const prevId = nextIds[idx];
    if (prevId === teamId) return;

    const existingIdx = nextIds.indexOf(teamId);
    nextIds[idx] = teamId;
    if (existingIdx !== -1 && existingIdx !== idx) {
      nextIds[existingIdx] = prevId;
    }

    this.matchup = this._buildNormalizedMatchup({
      ...this.matchup,
      teamIds: nextIds,
    });
    this._saveMatchup();
  }

  setMatchup(teamAId, teamBId, extraTeamIds = null) {
    if (!this.getTeamById(teamAId) || !this.getTeamById(teamBId)) return;
    if (teamAId === teamBId) return;
    const nextIds = [
      teamAId,
      teamBId,
      ...(Array.isArray(extraTeamIds) ? extraTeamIds : this.matchup.teamIds.slice(2)),
    ];
    this.matchup = this._buildNormalizedMatchup({
      ...this.matchup,
      teamIds: nextIds,
    });
    this._saveMatchup();
  }

  createTeam({ name, type = 'human', aiSkill = 'medium', scraps = null }) {
    const pickedSpecies = [...ALL_SPECIES_IDS].sort(() => Math.random() - 0.5).slice(0, 4);
    const members =
      scraps ||
      pickedSpecies.map((sp) => makeScrapMember(sp, SPECIES_CONFIG[sp].defaultName));

    const team = normalizeTeam({
      id: `team_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      name: name || `Paper Squad ${this.teams.length + 1}`,
      type,
      aiSkill,
      scraps: members,
      stats: createEmptyStats(),
    });
    this.teams.push(team);
    this._saveTeams();
    return team;
  }

  updateTeam(id, patch) {
    const idx = this.teams.findIndex((t) => t.id === id);
    if (idx === -1) return null;
    const prev = this.teams[idx];
    const updated = normalizeTeam({
      ...prev,
      ...patch,
      id: prev.id,
      stats: patch.stats || prev.stats,
    });
    this.teams[idx] = updated;
    this._saveTeams();
    return updated;
  }

  deleteTeam(id) {
    if (this.teams.length <= 2) return false;
    const idx = this.teams.findIndex((t) => t.id === id);
    if (idx === -1) return false;
    this.teams.splice(idx, 1);
    this.getMatchup();
    this._saveTeams();
    this._saveMatchup();
    return true;
  }

  resetTeamStats(id) {
    const t = this.getTeamById(id);
    if (!t) return null;
    t.stats = createEmptyStats();
    this._saveTeams();
    return t;
  }

  recordMatchResult({ slotTeamIds = null, teamAId = null, teamBId = null, winnerSlot, matchLog = {} }) {
    const resolvedSlots =
      slotTeamIds && typeof slotTeamIds === 'object'
        ? slotTeamIds
        : {
            ...(teamAId ? { teamA: teamAId } : {}),
            ...(teamBId ? { teamB: teamBId } : {}),
          };

    const applyTeamStats = (team, slotKey, outcome) => {
      if (!team) return;
      const log = matchLog[slotKey] || { damage: 0, totalKills: 0, drownKills: 0, weaponKills: {} };
      team.stats.matches += 1;
      if (outcome === 'win') team.stats.wins += 1;
      else if (outcome === 'loss') team.stats.losses += 1;
      else team.stats.draws += 1;

      team.stats.damageDealt += Math.round(log.damage || 0);
      team.stats.totalKills += log.totalKills || 0;
      team.stats.drownKills += log.drownKills || 0;

      for (const [wId, count] of Object.entries(log.weaponKills || {})) {
        if (!count) continue;
        team.stats.weaponKills[wId] = (team.stats.weaponKills[wId] || 0) + count;
      }
    };

    const hasWinner = Boolean(winnerSlot && winnerSlot !== 'draw' && resolvedSlots[winnerSlot]);
    for (const [slotKey, teamId] of Object.entries(resolvedSlots)) {
      const team = this.getTeamById(teamId);
      const outcome = !hasWinner ? 'draw' : winnerSlot === slotKey ? 'win' : 'loss';
      applyTeamStats(team, slotKey, outcome);
    }
    this._saveTeams();
  }
}

export const teamStore = new TeamStore();
