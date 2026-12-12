'use strict';

export const DIFFICULTY_LABELS = Object.freeze({
  easy: 'Easy',
  medium: 'Medium',
  hard: 'Hard',
});

export function formatTeamRole(team) {
  if (!team) return 'Human';
  return team.type === 'cpu' ? `CPU • ${DIFFICULTY_LABELS[team.aiSkill] || 'Medium'}` : 'Human';
}

export function pickRandomItem(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

export function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function formatDayPhaseLabel(phase) {
  const p = ((Number(phase) % 1) + 1) % 1;
  if (p < 0.08 || p >= 0.94) return 'Sunrise';
  if (p < 0.2) return 'Morning';
  if (p < 0.36) return 'High Noon';
  if (p < 0.45) return 'Afternoon';
  if (p < 0.56) return 'Golden Sunset';
  if (p < 0.68) return 'Twilight';
  if (p < 0.84) return 'Moonlit Night';
  return 'Pre-Dawn';
}

export function populateAccessorySelect(sel, items, includeDefault = false) {
  if (!sel) return;
  const prefix = includeDefault ? '<option value="__default__">Species Default</option>' : '';
  sel.innerHTML =
    prefix + items.map((it) => `<option value="${it.id}">${it.label}</option>`).join('');
}
