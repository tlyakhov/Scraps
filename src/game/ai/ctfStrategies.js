'use strict';

/**
 * Canonical Real-Time Capture the Flag AI Strategy Directives & Squad Presets.
 *
 * Shared by:
 *  - Human Tactical Pause Menu (`tacticalPauseUI.js`)
 *  - Live Squad HUD badges (`hud.js`)
 *  - Per-Scrap real-time AI controllers (`ai.js`)
 *  - CPU Team Leader AI (`leaderAI.js`)
 */

export const AI_STRATEGY = Object.freeze({
  GO_FOR_FLAG: 'go_for_flag',
  DEFEND_FLAG: 'defend_flag',
  KILL_NEARBY: 'kill_nearby',
  ESCORT_CARRIER: 'escort_carrier',
  INTERCEPT_CARRIER: 'intercept_carrier',
  DEMOLISH_FORTIFY: 'demolish_fortify',
});

export const AI_STRATEGY_LIST = Object.freeze([
  Object.freeze({
    id: AI_STRATEGY.GO_FOR_FLAG,
    label: 'Go for Flag',
    shortLabel: 'Flag',
    icon: '⚑',
    color: '#D65A47',
    desc: 'Push toward the opposing flag, grab it, and sprint home to score.',
  }),
  Object.freeze({
    id: AI_STRATEGY.KILL_NEARBY,
    label: 'Kill Nearby Enemies',
    shortLabel: 'Hunt',
    icon: '🎯',
    color: '#D98A3C',
    desc: 'Seek out and eliminate the closest or weakest enemy Scraps.',
  }),
  Object.freeze({
    id: AI_STRATEGY.DEFEND_FLAG,
    label: 'Defend Flag',
    shortLabel: 'Defend',
    icon: '🛡',
    color: '#4B82A6',
    desc: 'Hold high ground around your flag, plant mines/barriers, and repel raiders.',
  }),
  Object.freeze({
    id: AI_STRATEGY.ESCORT_CARRIER,
    label: 'Escort Flag Carrier',
    shortLabel: 'Escort',
    icon: '🤝',
    color: '#6E9B5B',
    desc: 'Shadow your flag carrier (or active Scrap) and suppress nearby threats.',
  }),
  Object.freeze({
    id: AI_STRATEGY.INTERCEPT_CARRIER,
    label: 'Intercept & Recover',
    shortLabel: 'Intercept',
    icon: '⚡',
    color: '#9C5AA6',
    desc: 'Chase down enemy flag carriers and rush to recover your dropped flag.',
  }),
  Object.freeze({
    id: AI_STRATEGY.DEMOLISH_FORTIFY,
    label: 'Sapper & Fortify',
    shortLabel: 'Sapper',
    icon: '⛏',
    color: '#8D6B48',
    desc: 'Dig attack tunnels, blast enemy cover, and build barriers at choke points.',
  }),
]);

export const AI_STRATEGY_MAP = Object.freeze(
  Object.fromEntries(AI_STRATEGY_LIST.map((s) => [s.id, s]))
);

export const SQUAD_STRATEGY_PRESETS = Object.freeze([
  Object.freeze({
    id: 'balanced',
    label: 'Balanced Squad',
    roles: [
      AI_STRATEGY.GO_FOR_FLAG,
      AI_STRATEGY.ESCORT_CARRIER,
      AI_STRATEGY.DEFEND_FLAG,
      AI_STRATEGY.KILL_NEARBY,
    ],
  }),
  Object.freeze({
    id: 'assault',
    label: 'All-Out Assault',
    roles: [
      AI_STRATEGY.GO_FOR_FLAG,
      AI_STRATEGY.GO_FOR_FLAG,
      AI_STRATEGY.ESCORT_CARRIER,
      AI_STRATEGY.KILL_NEARBY,
    ],
  }),
  Object.freeze({
    id: 'fortress',
    label: 'Fortress Defense',
    roles: [
      AI_STRATEGY.DEFEND_FLAG,
      AI_STRATEGY.DEFEND_FLAG,
      AI_STRATEGY.INTERCEPT_CARRIER,
      AI_STRATEGY.DEMOLISH_FORTIFY,
    ],
  }),
  Object.freeze({
    id: 'hunt',
    label: 'Seek & Destroy',
    roles: [
      AI_STRATEGY.KILL_NEARBY,
      AI_STRATEGY.KILL_NEARBY,
      AI_STRATEGY.GO_FOR_FLAG,
      AI_STRATEGY.INTERCEPT_CARRIER,
    ],
  }),
]);

export function normalizeAiStrategy(id) {
  return AI_STRATEGY_MAP[id] ? id : AI_STRATEGY.GO_FOR_FLAG;
}

export function getAiStrategyMeta(id) {
  return AI_STRATEGY_MAP[normalizeAiStrategy(id)];
}
