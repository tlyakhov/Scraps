'use strict';

export const DIFFICULTY_LABELS = Object.freeze({
  novice: 'Novice',
  easy: 'Easy',
  medium: 'Medium',
  hard: 'Hard',
  master: 'Master',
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

export const TEAM_SLOT_META = Object.freeze([
  { id: 'teamA', lo: 'teama', ch: 'a', label: 'Team 1 (Coral)', side: 'left', name: 'Team Origami (Human)', summary: 'Human • Capybara, Giraffe, Dog, Cat' },
  { id: 'teamB', lo: 'teamb', ch: 'b', label: 'Team 2 (Teal)', side: 'right', name: 'Team Collage (CPU • Medium)', summary: 'CPU (Medium) • Fox, Bear, Zebra, Armadillo' },
  { id: 'teamC', lo: 'teamc', ch: 'c', label: 'Team 3 (Emerald)', side: 'left', name: 'Canopy Crew (CPU • Hard)', summary: 'CPU (Hard) • Kangaroo, Sloth, Fox, Bear', hidden: true },
  { id: 'teamD', lo: 'teamd', ch: 'd', label: 'Team 4 (Plum)', side: 'right', name: 'Confetti Cadets (CPU • Easy)', summary: 'CPU (Easy) • Capybara, Sloth, Armadillo, Dog', hidden: true },
]);

export function byIds(map) {
  const out = {};
  for (const [k, id] of Object.entries(map)) out[k] = document.getElementById(id);
  return out;
}

export function populateSelect(sel, items, valKey = 'id', labelKey = 'label', prefixHtml = '') {
  if (!sel) return;
  sel.innerHTML = prefixHtml + items.map((it) => `<option value="${it[valKey]}">${it[labelKey]}</option>`).join('');
}

export function populateAccessorySelect(sel, items, includeDefault = false) {
  populateSelect(sel, items, 'id', 'label', includeDefault ? '<option value="__default__">Species Default</option>' : '');
}

export function mountHudTeamPanels() {
  const mkPanel = (m) => `
    <div id="hud-panel-${m.id}" class="paper-card team-panel ${m.side}${m.hidden ? ' hidden' : ''}">
      <div class="team-header">
        <span id="hud-${m.lo}-name" class="team-tag ${m.id}">${m.name}</span>
        <span id="hud-${m.lo}-score" class="team-flag-score ${m.id}">⚑ 0/3</span>
        <div id="${m.lo}-pips" class="team-pips"></div>
      </div>
      <div class="hp-track"><div id="${m.lo}-hp-fill" class="hp-fill ${m.id}" style="width: 100%"></div></div>
    </div>`;
  const left = document.getElementById('hud-stack-left');
  if (left && !document.getElementById('hud-panel-teamA')) {
    left.innerHTML = TEAM_SLOT_META.filter((m) => m.side === 'left').map(mkPanel).join('');
  }
  const right = document.getElementById('hud-stack-right');
  if (right && !document.getElementById('hud-panel-teamB')) {
    right.insertAdjacentHTML('afterbegin', TEAM_SLOT_META.filter((m) => m.side === 'right').map(mkPanel).join(''));
  }
}

export function mountDeathmatchTeamSlots() {
  const grid = document.getElementById('matchup-grid');
  if (!grid || document.getElementById('setup-box-teamA')) return;
  const mkBox = (m) => `
    <div id="setup-box-${m.id}" class="setup-box ${m.lo}-box${m.hidden ? ' hidden' : ''}">
      <div class="setup-box-head"><label for="select-team-${m.ch}" class="setup-label ${m.id}">${m.label}</label><span id="${m.lo}-record" class="record-pill">0W – 0L</span></div>
      <select id="select-team-${m.ch}" class="paper-select"></select>
      <div class="squad-count-row"><label for="select-${m.lo}-control" class="squad-count-lbl">Controller:</label><select id="select-${m.lo}-control" class="paper-select-sm squad-count-select"></select></div>
      <div class="squad-count-row"><label for="select-${m.lo}-count" class="squad-count-lbl">Participating Scraps:</label><select id="select-${m.lo}-count" class="paper-select-sm squad-count-select"></select></div>
      <div id="${m.lo}-summary" class="team-mini-summary">${m.summary}</div>
    </div>`;
  const [a, b, c, d] = TEAM_SLOT_META;
  grid.innerHTML = `${mkBox(a)}<div class="matchup-vs">VS</div>${mkBox(b)}${mkBox(c)}${mkBox(d)}`;
}

export function mountCustomModeControls() {
  const teamGrid = document.getElementById('cm-team-slots-grid');
  if (teamGrid && !document.getElementById('cm-sub-teamA')) {
    const mkRange = (id, label, val, min, max, step, def) =>
      `<div class="tm-field"><label for="${id}">${label}: <span id="${id}-val">${val}</span></label><input id="${id}" type="range" min="${min}" max="${max}" step="${step}" value="${def}" /></div>`;
    teamGrid.innerHTML = TEAM_SLOT_META.map((m) => `
      <div id="cm-sub-${m.id}" class="custom-team-subbox ${m.lo}-sub${m.hidden ? ' hidden' : ''}">
        <div class="custom-sub-title ${m.id}">${m.label}</div>
        <div class="cm-slot-ctrl-row"><select id="cm-${m.lo}-team" class="paper-select-sm" title="Saved Team Squad"></select><select id="cm-${m.lo}-control" class="paper-select-sm" title="Human or CPU Controller"></select></div>
        ${mkRange(`cm-${m.lo}-count`, 'Participating Scraps', '4', 1, 8, 1, 4)}
        ${mkRange(`cm-${m.lo}-hp`, 'Starting Health per Scrap', '100 HP', 25, 500, 25, 100)}
        ${mkRange(`cm-${m.lo}-dmg`, 'Damage Multiplier', '100%', 25, 300, 5, 100)}
        ${mkRange(`cm-${m.lo}-spread`, 'Map Spread', '85%', 10, 100, 5, 85)}
      </div>`).join('');
  }
  const rulesGrid = document.getElementById('cm-rules-grid');
  if (rulesGrid && !document.getElementById('cm-target-score')) {
    const specs = [
      ['cm-target-score', 'Flag Captures to Win', '3', 1, 10, 1, 3],
      ['cm-flag-return', 'Dropped Flag Auto-Return', '15s', 5, 60, 5, 15],
      ['cm-cooldown-scale', 'Weapon Cooldown Pace', '100%', 40, 200, 10, 100],
      ['cm-max-wind', 'Max Wind', '185', 0, 350, 5, 185],
      ['cm-gravity', 'Gravity', '100%', 30, 200, 5, 100],
      ['cm-knockback', 'Knockback Force', '100%', 25, 250, 5, 100],
      ['cm-crater', 'Crater Size', '100%', 25, 200, 5, 100],
      ['cm-fall-dmg', 'Fall Damage', '100%', 0, 250, 10, 100],
      ['cm-movement', 'Walk &amp; Jump Agility', '100%', 50, 200, 5, 100],
      ['select', 'cm-ammo-mode', 'Weapon Arsenal Ammo', '<option value="standard">Standard Ammo (Refills on Capture)</option><option value="double">Double Unique Ammo (2×)</option><option value="unlimited">Unlimited Everything (∞)</option>'],
      ['cm-day-turns', 'Day / Night Cycle Speed', '4', 0, 12, 1, 4],
      ['select', 'cm-start-time', 'Starting Time of Day', ''],
    ];
    rulesGrid.innerHTML = specs.map((s) => s[0] === 'select'
      ? `<div class="tm-field"><label for="${s[1]}">${s[2]}</label><select id="${s[1]}" class="paper-select-sm">${s[3]}</select></div>`
      : `<div class="tm-field"><label for="${s[0]}">${s[1]}: <span id="${s[0]}-val">${s[2]}</span></label><input id="${s[0]}" type="range" min="${s[3]}" max="${s[4]}" step="${s[5]}" value="${s[6]}" /></div>`
    ).join('');
  }
}

export function mountSettingsGfxToggles() {
  const list = document.getElementById('settings-gfx-toggles');
  if (!list || document.getElementById('opt-fullscreen')) return;
  const rows = [
    ['opt-fullscreen', 'Fullscreen Mode', 'Fill the entire display (supports up to 32:9 ultrawide)', false, 'opt-fullscreen-hint'],
    ['opt-marine-life', 'Marine Life', 'Fish schools, leaping dolphins, sharks &amp; water bubbles', true],
    ['opt-sky-birds', 'Sky Birds &amp; Flocks', 'Perching birds, mountain weavers &amp; migrating V-formations', true],
    ['opt-floating-confetti', 'Floating Confetti', 'Wind-blown paper diamonds drifting across the sky', true],
    ['opt-lighting-shaders', 'Dynamic Lighting &amp; Shadows', 'GPU day/night shader bloom, streetlamps &amp; soft shadows', true],
    ['opt-glass-shader', 'Glass Shimmer Shader', 'Prismatic refraction pass on transparent glass terrain', true],
  ];
  list.innerHTML = rows.map(([id, title, desc, checked, hintId]) => `
    <label class="settings-toggle-row" for="${id}">
      <span class="settings-toggle-copy"><strong>${title}</strong><small${hintId ? ` id="${hintId}"` : ''}>${desc}</small></span>
      <input type="checkbox" id="${id}" class="paper-switch"${checked ? ' checked' : ''} />
    </label>`).join('');
}
