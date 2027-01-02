'use strict';

/**
 * Core Gameplay Systems Unit Test Suite
 *
 * Each unit test validates ONE focused gameplay system element:
 *  - Match Rules & Custom Mode normalization (4-team slots, terrain/water/sky budgets)
 *  - Frame-rate-independent Day/Night cycle stepper
 *  - Multi-team Store matchups & match statistics recording
 *  - 20-Achievement Trophy system across 5 paper-pun tiers & replayDisplay behavior
 *  - Action Replay O(1) ring buffer, terrain event pruning, & keyframe interpolation
 *  - Graphics presets/toggles & independent SFX/Music volume/enable controls
 *  - Procedural Lo-Fi Hip-Hop 8-theme multi-section structure & adaptive mood engine
 *  - Ragdoll settle config, Training Scenarios, Test Case Store, Custom Level Store, & PerfProfiler
 */

import { createSuite, assert, assertEqual, assertNear } from './testHarness.mjs';
import {
  WORLD_W,
  WORLD_H,
  GRAVITY,
  CTF_CONFIG,
  BATTLE_PHASE,
  RAGDOLL_CONFIG,
  CAMERA_CONFIG,
  computeCameraZoomBounds,
  TURN_CONFIG,
  TEAM_SLOT_IDS,
  stepDayNightPhase,
  getWeaponsForSpecies,
} from '../src/game/constants.js';
import {
  DEFAULT_MATCH_RULES,
  DEFAULT_SLOT_CONTROLS,
  SLOT_CONTROL_OPTIONS,
  MAP_SIZE_PRESETS,
  normalizeMatchRules,
  getTeamRule,
  resolveWorldMetrics,
} from '../src/game/matchConfig.js';
import { teamStore } from '../src/game/teamStore.js';
import {
  TROPHY_TIERS,
  TROPHY_TIER_BY_ID,
  TROPHY_DEFINITIONS,
  ACHIEVEMENT_CONFIG,
  achievementStore,
} from '../src/game/achievements.js';
import {
  REPLAY_CONFIG,
  ActionReplayRecorder,
  ActionReplayController,
  sampleReplayClip,
} from '../src/game/actionReplay.js';
import { CharacterRig, sanitizeSquashFactor } from '../src/art/characterRig.js';
import {
  CharacterView,
  computeConstantSizeHudLayout,
  computeDraftsmanAimMetrics,
} from '../src/art/characterView.js';
import {
  applyPaperThicknessRim,
  nextPowerOfTwo,
  computeMipmapCanvasLayout,
} from '../src/art/assetPixelUtils.js';
import { computeTerrainZoomCachePlan } from '../src/art/terrain/TerrainZoomRenderer.js';
import {
  computeBackgroundPropTint,
  computeCharacterSceneTint,
} from '../src/art/sceneLightingTint.js';
import { modularAssets } from '../src/art/modularAssetLoader.js';
import { buildAssetManifestPlan } from '../src/art/assetPixelUtils.js';
import { TEAMS } from '../src/game/constants.js';
import {
  GRAPHICS_PRESETS,
  GRAPHICS_FLAGS,
  computeRenderBufferSize,
  graphicsSettings,
} from '../src/game/graphicsSettings.js';
import {
  createFlagBits,
  hasFlag,
  hasAnyFlag,
  hasAllFlags,
  hasNoneFlags,
  setFlag,
  toggleFlag,
  defineBitmaskAccessors,
} from '../src/core/bitmask.js';
import { RigidBody, BODY_FLAGS, CharacterStepEvents, CHARACTER_EVENT_FLAGS } from '../src/physics/index.js';
import { HeadlessCharacter } from '../src/sim/HeadlessCharacter.js';
import { CHARACTER_FLAGS, REPLAY_CHARACTER_FLAGS, packReplayCharacterFlags } from '../src/sim/characterFlags.js';
import { DebugMenuUI } from '../src/ui/debugMenuUI.js';
import { sfx } from '../src/audio/sfx.js';
import {
  characterVoices,
  VOICE_EVENTS,
  ALL_VOICE_SPECIES,
  getVoiceClipUrls,
  selectVoiceClipUrl,
} from '../src/audio/characterVoices.js';
import { lofiMusic, LOFI_MIX_CONFIG, LOFI_ENGINE_FLAGS } from '../src/audio/lofiMusic.js';
import {
  LOFI_THEMES,
  LOFI_MOOD_STATE,
  LOFI_SONG_ARRANGEMENT,
  TOTAL_SONG_BARS,
  JAZZ_QUOTATIONS,
  CHORD_ARTICULATION,
  CHORD_ARPEGGIO_PATTERNS,
  getThemeQuotationIds,
  resolveSongPosition,
  selectChordArticulation,
  createInitialLofiMoodState,
  computeLofiMoodTarget,
  applyDamageToLofiSurge,
  stepLofiMoodState,
} from '../src/audio/lofiMood.js';
import {
  TRAINING_SCENARIOS,
  TRAINING_CATEGORIES,
  getTrainingScenarioById,
  resolveTrainingWeaponIndex,
} from '../src/game/trainingScenarios.js';
import { testCaseStore, BUILTIN_TEST_CASES } from '../src/game/testCaseStore.js';
import {
  CustomLevelStore,
  SAMPLE_CUSTOM_LEVEL,
  normalizeCustomLevel,
} from '../src/game/customLevelStore.js';
import { PerfProfiler } from '../src/game/perfProfiler.js';

export const suite = createSuite('Core Gameplay Systems');
const { test } = suite;

// =========================================================================
// 1. MATCH RULES & CUSTOM MODE CONFIGURATION
// =========================================================================

test('normalizeMatchRules enforces terrainPct + waterPct + emptySpacePct = 100 with >= 15% sky', () => {
  const r = normalizeMatchRules({ terrainPct: 95, waterPct: 60 });
  assertEqual(r.terrainPct + r.waterPct + r.emptySpacePct, 100, 'budget must sum to 100%');
  assert(r.emptySpacePct >= 15, `expected >= 15% sky headroom, got ${r.emptySpacePct}%`);
});

test('normalizeMatchRules clamps teamCount into 2..4 and per-team scrap counts into 1..8', () => {
  const high = normalizeMatchRules({ teamCount: 9, teamACharacterCount: 20, teamDCharacterCount: 0 });
  const low = normalizeMatchRules({ teamCount: 1, teamBCharacterCount: -5 });
  assertEqual(high.teamCount, 4, 'teamCount max should be 4');
  assertEqual(low.teamCount, 2, 'teamCount min should be 2');
  assertEqual(high.teamACharacterCount, 8, 'scrap count max should be 8');
  assertEqual(high.teamDCharacterCount, 1, 'scrap count min should be 1');
  assertEqual(low.teamBCharacterCount, 1, 'negative scrap count should clamp to 1');
});

test('normalizeMatchRules lifts invalid low suddenDeathTurn (1..3 -> 4) and dayCycleTurns (1 -> 2)', () => {
  const r = normalizeMatchRules({ suddenDeathTurn: 2, dayCycleTurns: 1 });
  assertEqual(r.suddenDeathTurn, 4, 'suddenDeathTurn 2 should lift to 4');
  assertEqual(r.dayCycleTurns, 2, 'dayCycleTurns 1 should lift to 2');
});

test('getTeamRule returns per-slot count, startHp, damageScale, and spread for all 4 teams', () => {
  const rules = normalizeMatchRules({
    teamCCharacterCount: 3,
    teamCStartHp: 175,
    teamCDamageScale: 1.4,
    teamCSpread: 0.45,
  });
  const c = getTeamRule(rules, 'teamC');
  assertEqual(c.count, 3, 'teamC count');
  assertEqual(c.startHp, 175, 'teamC startHp');
  assertNear(c.damageScale, 1.4, 0.01, 'teamC damageScale');
  assertNear(c.spread, 0.45, 0.01, 'teamC spread');
});

test('resolveWorldMetrics maps preset sizes and scales gravity proportionally', () => {
  const compact = resolveWorldMetrics({ mapSize: 'compact', gravityScale: 0.5 });
  const epic = resolveWorldMetrics({ mapSize: 'epic', gravityScale: 1.5 });
  assertEqual(compact.worldW, MAP_SIZE_PRESETS.compact.worldW, 'compact worldW');
  assertEqual(compact.gravity, Math.round(GRAVITY * 0.5), 'half gravity');
  assertEqual(epic.worldW, MAP_SIZE_PRESETS.epic.worldW, 'epic worldW');
  assertEqual(epic.gravity, Math.round(GRAVITY * 1.5), '1.5x gravity');
});

test('DEFAULT_MATCH_RULES configures real-time CTF on 2x width battlefield without retreat', () => {
  assertEqual(WORLD_W, 5760, 'Standard CTF playfield is 2x width (5760px)');
  assertEqual(DEFAULT_MATCH_RULES.targetScore, 3, 'Default CTF targetScore is 3 flag captures');
  assertEqual(DEFAULT_MATCH_RULES.flagReturnTime, 15, 'Default dropped flag auto-return is 15s');
  assertEqual(DEFAULT_MATCH_RULES.classicCtfReturnRule, true, 'Classic CTF return rule enabled by default');
  assertEqual(BATTLE_PHASE.RETREAT, undefined, 'Retreat phase removed from BATTLE_PHASE');
});

// =========================================================================
// 2. FRAME-RATE-INDEPENDENT DAY/NIGHT CYCLE
// =========================================================================

test('stepDayNightPhase advances identically at 30 FPS and 144 FPS over 10 seconds', () => {
  let phase30 = 0.1;
  for (let i = 0; i < 300; i++) {
    phase30 = stepDayNightPhase({
      dayPhase: phase30,
      rawDt: 1 / 30,
      matchRunning: true,
      cycleTurns: 4,
    }).dayPhase;
  }

  let phase144 = 0.1;
  for (let i = 0; i < 1440; i++) {
    phase144 = stepDayNightPhase({
      dayPhase: phase144,
      rawDt: 1 / 144,
      matchRunning: true,
      cycleTurns: 4,
    }).dayPhase;
  }

  assertNear(phase30, phase144, 1e-6, 'dayPhase must be strictly FPS-independent');
  assert(phase30 > 0.1, 'dayPhase should advance during match');
});

test('stepDayNightPhase freezes time of day when cycleTurns is 0', () => {
  const out = stepDayNightPhase({
    dayPhase: 0.74,
    rawDt: 5.0,
    matchRunning: true,
    cycleTurns: 0,
  });
  assertEqual(out.dayPhase, 0.74, 'frozen cycleTurns=0 must not drift');
});

test('stepDayNightPhase smoothly approaches editorTargetPhase in editor mode', () => {
  const out = stepDayNightPhase({
    dayPhase: 0.1,
    rawDt: 0.25,
    isEditorMode: true,
    editorTargetPhase: 0.75,
  });
  assert(out.dayPhase > 0.1 && out.dayPhase < 0.75, `expected smooth lerp toward 0.75, got ${out.dayPhase}`);
  assertEqual(out.targetDayPhase, 0.75, 'targetDayPhase should report editorTargetPhase');
});

test('stepDayNightPhase drifts at TITLE_DAY_DRIFT_RATE on title screen', () => {
  const out = stepDayNightPhase({
    dayPhase: 0.2,
    rawDt: 2.0,
    matchRunning: false,
    isEditorMode: false,
  });
  assertNear(out.dayPhase, 0.2 + 2.0 * TURN_CONFIG.TITLE_DAY_DRIFT_RATE, 1e-6, 'title drift rate');
});

// =========================================================================
// 3. TEAM STORE & MULTI-TEAM MATCHUPS
// =========================================================================

test('teamStore.setTeamCount(4) ensures 4 distinct active team slots', () => {
  const prevMatchup = teamStore.getMatchup();
  try {
    const m = teamStore.setTeamCount(4);
    assertEqual(m.teamCount, 4, 'teamCount should be 4');
    assertEqual(m.activeSlotIds.length, 4, 'should expose 4 activeSlotIds');
    const uniqueIds = new Set(TEAM_SLOT_IDS.map((s) => m.slotTeams[s]?.id));
    assertEqual(uniqueIds.size, 4, 'all 4 team slots must hold distinct teams');
  } finally {
    teamStore.setTeamCount(prevMatchup.teamCount);
  }
});

test('teamStore.setSlotTeam swaps conflicting slots without duplicating a team', () => {
  const before = teamStore.getMatchup();
  const idA = before.teamA.id;
  const idB = before.teamB.id;
  try {
    teamStore.setSlotTeam('teamA', idB);
    const after = teamStore.getMatchup();
    assertEqual(after.teamA.id, idB, 'teamA should now hold former teamB');
    assertEqual(after.teamB.id, idA, 'teamB should swap to former teamA');
  } finally {
    teamStore.setSlotTeam('teamA', idA);
  }
});

test('teamStore.recordMatchResult updates win/loss, damageDealt, totalKills, and weaponKills', () => {
  const t1 = teamStore.createTeam({ name: 'UnitTest Alpha', type: 'human' });
  const t2 = teamStore.createTeam({ name: 'UnitTest Beta', type: 'cpu', aiSkill: 'easy' });
  try {
    teamStore.recordMatchResult({
      slotTeamIds: { teamA: t1.id, teamB: t2.id },
      winnerSlot: 'teamA',
      matchLog: {
        teamA: { damage: 142.6, totalKills: 2, drownKills: 1, weaponKills: { rocket: 1, grenade: 1 } },
        teamB: { damage: 35, totalKills: 0, drownKills: 0, weaponKills: {} },
      },
    });
    const a = teamStore.getTeamById(t1.id);
    const b = teamStore.getTeamById(t2.id);
    assertEqual(a.stats.wins, 1, 'winner wins=1');
    assertEqual(a.stats.losses, 0, 'winner losses=0');
    assertEqual(a.stats.damageDealt, 143, 'winner damage rounded');
    assertEqual(a.stats.totalKills, 2, 'winner totalKills=2');
    assertEqual(a.stats.drownKills, 1, 'winner drownKills=1');
    assertEqual(a.stats.weaponKills.rocket, 1, 'winner rocket kill tracked');
    assertEqual(b.stats.losses, 1, 'loser losses=1');
  } finally {
    teamStore.deleteTeam(t1.id);
    teamStore.deleteTeam(t2.id);
  }
});

test('teamStore.deleteTeam protects against deleting down to fewer than 2 teams', () => {
  // Temporarily test on a fresh minimal roster by asserting non-existent delete returns false
  assertEqual(teamStore.deleteTeam('nonexistent_team_id_xyz'), false, 'unknown id cannot be deleted');
  assert(teamStore.getAllTeams().length >= 2, 'store always maintains at least 2 teams');
});

// =========================================================================
// 4. ACHIEVEMENTS & TROPHY SYSTEM
// =========================================================================

test('TROPHY_DEFINITIONS defines 20 unique achievements (4 per tier across 5 paper-pun tiers)', () => {
  assertEqual(TROPHY_TIERS.length, 5, 'must have 5 difficulty tiers');
  assertEqual(TROPHY_DEFINITIONS.length, 20, 'must have 20 trophies');
  const ids = new Set(TROPHY_DEFINITIONS.map((t) => t.id));
  assertEqual(ids.size, 20, 'all trophy IDs must be unique');
  for (const tier of TROPHY_TIERS) {
    const count = TROPHY_DEFINITIONS.filter((t) => t.tier === tier.id).length;
    assertEqual(count, 4, `tier "${tier.id}" should have 4 trophies, got ${count}`);
  }
});

test('lower tiers disable replayDisplay while Heavy Cardstock and above enable replayDisplay', () => {
  assertEqual(TROPHY_TIER_BY_ID.tissue.replayDisplay, false, 'tissue should not replayDisplay');
  assertEqual(TROPHY_TIER_BY_ID.notebook.replayDisplay, false, 'notebook should not replayDisplay');
  assertEqual(TROPHY_TIER_BY_ID.cardstock.replayDisplay, true, 'cardstock should replayDisplay');
  assertEqual(TROPHY_TIER_BY_ID.corrugated.replayDisplay, true, 'corrugated should replayDisplay');
  assertEqual(TROPHY_TIER_BY_ID.origami_god.replayDisplay, true, 'origami_god should replayDisplay');
});

test('achievementStore unlocks first_cut and heavy_hitter on human enemy damage & kill', () => {
  const savedRecords = JSON.parse(JSON.stringify(achievementStore.records));
  try {
    achievementStore.records = {};
    achievementStore.startMatch({
      enabled: true,
      activeSlotIds: ['teamA', 'teamB'],
      slotConfigs: { teamA: { isAI: false }, teamB: { isAI: true, aiSkill: 'medium' } },
      characters: [
        { teamId: 'teamA', species: 'capybara' },
        { teamId: 'teamB', species: 'bear' },
      ],
      initialTeamCounts: { teamA: 1, teamB: 1 },
    });
    achievementStore.onTurnStart('teamA');
    achievementStore.recordDamageDealt({
      attackerTeamId: 'teamA',
      victimTeamId: 'teamB',
      weaponId: 'rocket',
      amount: ACHIEVEMENT_CONFIG.HEAVY_HITTER_TURN_DMG,
    });
    achievementStore.recordElimination({
      attackerTeamId: 'teamA',
      attackerCharacterId: 's1',
      victimTeamId: 'teamB',
      victimTeamRemainingAlive: 0,
      weaponId: 'rocket',
    });
    assert(Boolean(achievementStore.records.heavy_hitter), 'heavy_hitter should unlock');
    assert(Boolean(achievementStore.records.first_cut), 'first_cut should unlock');
  } finally {
    achievementStore.endMatchTracking();
    achievementStore.records = savedRecords;
  }
});

test('achievementStore unlocks one_turn_wipe when eliminating an entire multi-Scrap enemy team in one turn', () => {
  const savedRecords = JSON.parse(JSON.stringify(achievementStore.records));
  try {
    achievementStore.records = {};
    achievementStore.startMatch({
      enabled: true,
      activeSlotIds: ['teamA', 'teamB'],
      slotConfigs: { teamA: { isAI: false }, teamB: { isAI: true, aiSkill: 'medium' } },
      characters: [],
      initialTeamCounts: { teamA: 2, teamB: 2 },
    });
    achievementStore.onTurnStart('teamA');
    achievementStore.recordElimination({
      attackerTeamId: 'teamA',
      victimTeamId: 'teamB',
      victimTeamRemainingAlive: 1,
    });
    achievementStore.recordElimination({
      attackerTeamId: 'teamA',
      victimTeamId: 'teamB',
      victimTeamRemainingAlive: 0,
    });
    assert(Boolean(achievementStore.records.one_turn_wipe), 'one_turn_wipe should unlock');
    assert(Boolean(achievementStore.records.double_fold), 'double_fold should also unlock');
  } finally {
    achievementStore.endMatchTracking();
    achievementStore.records = savedRecords;
  }
});

test('achievementStore suppresses repeat lower-tier awards but re-emits higher-tier replayDisplay awards', () => {
  const savedRecords = JSON.parse(JSON.stringify(achievementStore.records));
  const emitted = [];
  const unsub = achievementStore.onTrophyEvent((ev) => emitted.push(ev));
  try {
    // Seed both a tissue (first_cut) and cardstock (double_fold) trophy as already unlocked
    achievementStore.records = {
      first_cut: { unlockedAt: '2026-01-01T00:00:00.000Z', timesEarned: 1 },
      double_fold: { unlockedAt: '2026-01-01T00:00:00.000Z', timesEarned: 1 },
    };
    achievementStore.startMatch({
      enabled: true,
      activeSlotIds: ['teamA', 'teamB'],
      slotConfigs: { teamA: { isAI: false }, teamB: { isAI: true, aiSkill: 'medium' } },
      characters: [],
      initialTeamCounts: { teamA: 2, teamB: 3 },
    });
    achievementStore.onTurnStart('teamA');
    achievementStore.recordElimination({ attackerTeamId: 'teamA', victimTeamId: 'teamB', victimTeamRemainingAlive: 2 });
    achievementStore.recordElimination({ attackerTeamId: 'teamA', victimTeamId: 'teamB', victimTeamRemainingAlive: 1 });

    const ids = emitted.map((e) => e.trophy.id);
    assert(!ids.includes('first_cut'), 'already-unlocked tissue trophy should not re-emit');
    assert(ids.includes('double_fold'), 'already-unlocked cardstock trophy must re-emit via replayDisplay');
    assertEqual(achievementStore.records.double_fold.timesEarned, 2, 'double_fold timesEarned should increment to 2');
  } finally {
    unsub();
    achievementStore.endMatchTracking();
    achievementStore.records = savedRecords;
  }
});

// =========================================================================
// 5. ACTION REPLAY RECORDER & INTERPOLATION
// =========================================================================

test('ActionReplayRecorder O(1) circular ring buffer retains only the latest maxFrames', () => {
  const rec = new ActionReplayRecorder({ windowSec: 0.5, fixedDt: 1 / 30 }); // maxFrames = 15
  rec.beginTurn();
  for (let t = 1; t <= 40; t++) {
    rec.recordFrame({ tick: t, characters: [] });
  }
  const clip = rec.finalizeClip();
  assertEqual(clip.frames.length, rec.maxFrames, 'clip length should cap at maxFrames');
  assertEqual(clip.startTick, 40 - rec.maxFrames + 1, 'oldest retained tick should be 40 - maxFrames + 1');
  assertEqual(clip.endTick, 40, 'newest retained tick should be 40');
});

test('ActionReplayRecorder prunes expired terrain events and promotes baseField before startTick', () => {
  const rec = new ActionReplayRecorder({ windowSec: 0.4, fixedDt: 1 / 30 }); // maxFrames = 12
  const f0 = new Float32Array([1, 1, 1]);
  const f1 = new Float32Array([2, 2, 2]);
  const f2 = new Float32Array([3, 3, 3]);
  rec.beginTurn(f0);
  rec.recordEvent({ tick: 2, type: 'terrain', fieldAfter: f1 });
  rec.recordEvent({ tick: 22, type: 'terrain', fieldAfter: f2 });
  for (let t = 1; t <= 25; t++) {
    rec.recordFrame({ tick: t, characters: [] });
  }
  const clip = rec.finalizeClip(f2);
  // startTick = 14, so tick 2 terrain edit should be baked into initialField, while tick 22 remains in events
  assertEqual(clip.initialField[0], 2, 'expired terrain edit should become clip.initialField');
  assertEqual(clip.events.length, 1, 'only in-window event should remain');
  assertEqual(clip.events[0].tick, 22, 'remaining event should be tick 22');
});

test('ActionReplayRecorder.hasPlayableClip requires at least MIN_CLIP_FRAMES', () => {
  const rec = new ActionReplayRecorder({ windowSec: 2.0, fixedDt: 1 / 30 });
  rec.beginTurn();
  for (let t = 1; t < REPLAY_CONFIG.MIN_CLIP_FRAMES; t++) {
    rec.recordFrame({ tick: t, characters: [] });
  }
  assertEqual(rec.hasPlayableClip(), false, 'below MIN_CLIP_FRAMES should not be playable');
  assertEqual(rec.finalizeClip(), null, 'finalizeClip should return null when unplayable');
  rec.recordFrame({ tick: REPLAY_CONFIG.MIN_CLIP_FRAMES, characters: [] });
  assertEqual(rec.hasPlayableClip(), true, 'at MIN_CLIP_FRAMES should be playable');
});

test('sampleReplayClip computes exact bracketing frames, fractional alpha, and finished flag', () => {
  const clip = {
    frames: [
      { tick: 0 },
      { tick: 2 },
      { tick: 4 },
      { tick: 6 },
      { tick: 8 },
    ],
    durationSec: 4.0,
  };
  const mid = sampleReplayClip(clip, 1.5);
  assertEqual(mid.frameA.tick, 2, 'frameA at 1.5s should be tick 2');
  assertEqual(mid.frameB.tick, 4, 'frameB at 1.5s should be tick 4');
  assertNear(mid.alpha, 0.5, 1e-6, 'alpha at 1.5s should be 0.5');
  assertEqual(mid.finished, false, 'not finished at 1.5s');

  const done = sampleReplayClip(clip, 4.0 + REPLAY_CONFIG.END_HOLD_SEC + 0.05);
  assertEqual(done.finished, true, 'should be finished after duration + END_HOLD_SEC');
});

// =========================================================================
// 6. SETTINGS: GRAPHICS & INDEPENDENT AUDIO CONTROLS
// =========================================================================

test('computeRenderBufferSize preserves window aspect ratio and respects preset maxBufferDim', () => {
  const fast = computeRenderBufferSize(2560, 1440, 'fast');
  assert(fast.width <= GRAPHICS_PRESETS.fast.maxBufferDim, `fast width ${fast.width} exceeded maxBufferDim`);
  const origAspect = 2560 / 1440;
  const bufAspect = fast.width / fast.height;
  assertNear(bufAspect, origAspect, 0.02, 'buffer aspect ratio should match window aspect ratio');
});

test('computeRenderBufferSize and computeCameraZoomBounds support 32:9 ultrawide (5120x1440) without distortion', () => {
  const highUW = computeRenderBufferSize(5120, 1440, 'high');
  assertEqual(highUW.width, 5120, 'high preset supports native 5120px ultrawide width');
  assertEqual(highUW.height, 1440, 'high preset supports native 1440px ultrawide height');

  const balUW = computeRenderBufferSize(5120, 1440, 'balanced');
  assertNear(balUW.width / balUW.height, 5120 / 1440, 0.02, 'balanced preset preserves exact 32:9 aspect ratio');

  const compactUW = computeRenderBufferSize(2560, 720, 'fast');
  assertNear(compactUW.width / compactUW.height, 2560 / 720, 0.03, 'fast preset preserves 32:9 ratio without vertical squashing');

  const zbUW = computeCameraZoomBounds(5120, 1440, WORLD_W, WORLD_H);
  assertEqual(zbUW.isUltrawide, true, '5120x1440 is classified as ultrawide');
  assert(zbUW.minZoom <= zbUW.defaultZoom && zbUW.defaultZoom <= zbUW.maxZoom, 'zoom bounds remain strictly ordered on 32:9');
  assert(
    zbUW.boundsPadX >= 0 && zbUW.boundsPadX < CAMERA_CONFIG.ULTRAWIDE_ART_PAD_X,
    'horizontal camera pad stays safely inside extended diorama art'
  );
  assert(
    5120 / zbUW.minZoom <= WORLD_W + CAMERA_CONFIG.ULTRAWIDE_ART_PAD_X * 2,
    'visible ultrawide viewport stays fully covered by extended diorama art'
  );

  const zb16x9 = computeCameraZoomBounds(1280, 720, WORLD_W, WORLD_H);
  assertEqual(zb16x9.isUltrawide, false, '1280x720 stays standard aspect');
  assertEqual(zb16x9.boundsPadX, 0, 'standard 16:9 uses zero horizontal pad');
});

test('graphicsSettings.setPreset("fast") turns off shaders & ambient wildlife while "high" enables them', () => {
  const prev = graphicsSettings.getSettings();
  try {
    const fast = graphicsSettings.setPreset('fast');
    assertEqual(fast.showMarineLife, false, 'fast disables marine life');
    assertEqual(fast.showSkyBirds, false, 'fast disables sky birds');
    assertEqual(fast.showFloatingConfetti, false, 'fast disables floating confetti');
    assertEqual(fast.useLightingShaders, false, 'fast disables lighting shaders');

    const high = graphicsSettings.setPreset('high');
    assertEqual(high.showMarineLife, true, 'high enables marine life');
    assertEqual(high.showSkyBirds, true, 'high enables sky birds');
    assertEqual(high.useGlassShader, true, 'high enables glass shader');
  } finally {
    graphicsSettings.setPreset(prev.presetId);
  }
});

test('graphicsSettings.setOption toggles individual visual features without altering presetId', () => {
  const prev = graphicsSettings.getSettings();
  try {
    graphicsSettings.setPreset('balanced');
    const updated = graphicsSettings.setOption('showSkyBirds', false);
    assertEqual(updated.presetId, 'balanced', 'presetId should remain balanced');
    assertEqual(updated.showSkyBirds, false, 'showSkyBirds should be toggled off');
    assertEqual(updated.showMarineLife, true, 'unrelated showMarineLife should stay true');
  } finally {
    graphicsSettings.setPreset(prev.presetId);
  }
});

test('sfx independent volume and enable controls compute effectiveMuted accurately', () => {
  const prev = sfx.getState();
  try {
    sfx.setEnabled(true);
    sfx.setVolume(0.6);
    assertEqual(sfx.muted, false, 'enabled at 0.6 volume should not be muted');
    sfx.setVolume(0);
    assertEqual(sfx.muted, true, '0 volume should count as effectiveMuted');
    sfx.setVolume(0.7);
    sfx.setEnabled(false);
    assertEqual(sfx.muted, true, 'disabled sfx should count as effectiveMuted');
  } finally {
    sfx.setEnabled(prev.enabled);
    sfx.setVolume(prev.volume);
  }
});

test('lofiMusic independent enable and volume controls do not affect sfx state', () => {
  const prevSfx = sfx.getState();
  const prevMus = lofiMusic.getState();
  try {
    sfx.setEnabled(true);
    sfx.setVolume(0.8);
    lofiMusic.setEnabled(false);
    lofiMusic.setVolume(0.25);
    assertEqual(lofiMusic.enabled, false, 'music disabled');
    assertNear(lofiMusic.volume, 0.25, 1e-6, 'music volume set to 0.25');
    assertEqual(sfx.enabled, true, 'sfx must remain enabled');
    assertNear(sfx.volume, 0.8, 1e-6, 'sfx volume must remain 0.8');
  } finally {
    sfx.setEnabled(prevSfx.enabled);
    sfx.setVolume(prevSfx.volume);
    lofiMusic.setEnabled(prevMus.enabled);
    lofiMusic.setVolume(prevMus.volume);
  }
});

test('sfx gates AudioContext startup behind user gesture and notifies resume listeners when running', () => {
  const prevGesture = sfx._hasUserGesture;
  const prevCtx = sfx.ctx;
  let resumedCount = 0;
  const unsub = sfx.onContextResume(() => {
    resumedCount += 1;
  });
  try {
    sfx._hasUserGesture = false;
    sfx.ctx = null;
    assertEqual(sfx._canStartAudioContext(false), false, 'disallows AudioContext creation before user gesture');
    assertEqual(sfx._canStartAudioContext(true), true, 'allows AudioContext creation during explicit user gesture');

    // Simulate a suspended AudioContext resuming cleanly after a user gesture
    let resumeCalled = 0;
    sfx.ctx = {
      state: 'suspended',
      currentTime: 1.0,
      createGain: () => ({ gain: { value: 1, setTargetAtTime() {} }, connect() {} }),
      destination: {},
      resume() {
        resumeCalled += 1;
        this.state = 'running';
        return Promise.resolve();
      },
    };
    sfx.masterGain = null;
    assertEqual(sfx.isContextReady(), false, 'suspended context reports not ready');
    sfx.unlock({ fromGesture: true });
    assertEqual(resumeCalled, 1, 'unlock from gesture calls ctx.resume()');
    assertEqual(sfx.isContextReady(), true, 'resumed context reports ready');
    // Calling unlock again while already running emits resume sync cleanly
    sfx.unlock({ fromGesture: true });
    assert(resumedCount >= 1, 'onContextResume listener notified when context runs');
  } finally {
    unsub();
    sfx._hasUserGesture = prevGesture;
    sfx.ctx = prevCtx;
    sfx.masterGain = null;
  }
});

// =========================================================================
// 7. PROCEDURAL LO-FI HIP-HOP STRUCTURE & ADAPTIVE MOOD ENGINE
// =========================================================================

test('LOFI_THEMES defines 8 distinct themes arranged as 104-bar A/B/Bridge songs (~4-8 min)', () => {
  assertEqual(LOFI_THEMES.length, 8, 'must have exactly 8 lo-fi themes');
  assertEqual(TOTAL_SONG_BARS, 104, 'full arrangement must be 104 bars');
  const ids = new Set(LOFI_THEMES.map((t) => t.id));
  assertEqual(ids.size, 8, 'all 8 theme IDs must be unique');

  const sectionKinds = new Set(LOFI_SONG_ARRANGEMENT.map((s) => s.kind));
  assert(sectionKinds.has('A') && sectionKinds.has('B') && sectionKinds.has('bridge'), 'arrangement must include A, B, and Bridge sections');

  for (const theme of LOFI_THEMES) {
    const durationMin = (TOTAL_SONG_BARS * 4) / theme.bpm;
    assert(
      durationMin >= 4.0 && durationMin <= 8.0,
      `theme ${theme.id} duration ${durationMin.toFixed(2)}m outside 4-8m range`
    );
  }
  const pos = resolveSongPosition(0);
  assertEqual(pos.section.id, 'intro', 'bar 0 should resolve to intro');
});

test('LOFI_THEMES weaves at least 20 distinct Jazz standard quotations with lyrical phrasing', () => {
  const catalogIds = Object.keys(JAZZ_QUOTATIONS);
  assert(catalogIds.length >= 20, `expected >= 20 jazz quotations in catalog, got ${catalogIds.length}`);
  assert(JAZZ_QUOTATIONS.the_lick && JAZZ_QUOTATIONS.take_five, 'must include The Lick and Take Five quotations');

  // Verify exact hallmark semitone interval DNA of "The Lick" (D E F G E C D -> +2,+1,+2,-3,-4,+2)
  const lickSemis = JAZZ_QUOTATIONS.the_lick.notes.map((n) => n[1]);
  const lickDiffs = lickSemis.slice(1).map((v, i) => v - lickSemis[i]);
  assertEqual(lickDiffs.join(','), '2,1,2,-3,-4,2', 'The Lick interval DNA must be exact');

  // Verify exact hallmark semitone interval DNA of "Take Five" (+5,+2,+1,+1,-2,-2,-5)
  const t5Semis = JAZZ_QUOTATIONS.take_five.notes.map((n) => n[1]);
  const t5Diffs = t5Semis.slice(1).map((v, i) => v - t5Semis[i]);
  assertEqual(t5Diffs.join(','), '5,2,1,1,-2,-2,-5', 'Take Five opening sax motif DNA must be exact');

  // Verify all 8 themes embed >= 3 distinct quotations each and >= 20 unique quotations globally
  const embeddedGlobal = new Set();
  const bridgeSignatures = new Set();

  for (const theme of LOFI_THEMES) {
    const qIds = getThemeQuotationIds(theme);
    assert(qIds.length >= 3, `theme ${theme.id} should embed >= 3 jazz quotations, got ${qIds.length}`);
    for (const qid of qIds) embeddedGlobal.add(qid);

    let hasHeldLyricalNote = false;
    let hasSlideArticulation = false;
    for (const partKey of ['A', 'B', 'bridge']) {
      const mel = theme.sections[partKey].melody;
      const minNotes = partKey === 'bridge' ? 32 : 18;
      assert(mel.length >= minNotes, `${theme.id}.${partKey} should have >= ${minNotes} phrased notes, got ${mel.length}`);
      for (const n of mel) {
        assert(n.note >= 57 && n.note <= 88, `${theme.id}.${partKey} note ${n.note} within singing lead range`);
        if (n.dur >= 5) hasHeldLyricalNote = true;
        if (n.slide) hasSlideArticulation = true;
      }
    }
    assert(hasHeldLyricalNote, `theme ${theme.id} must include sustained lyrical target notes`);
    assert(hasSlideArticulation, `theme ${theme.id} must include expressive pitch-scoop slides`);

    // Verify bridges are individually composed rather than transposed clones of one template
    const br = theme.sections.bridge.melody;
    const relContour = br.slice(1, 16).map((n, i) => `${n.note - br[i].note}@${n.step}`).join('|');
    bridgeSignatures.add(relContour);
  }

  assert(
    embeddedGlobal.size >= 20,
    `expected >= 20 unique jazz quotations woven across themes, got ${embeddedGlobal.size}`
  );
  assertEqual(bridgeSignatures.size, LOFI_THEMES.length, 'every theme must have its own unique Bridge melody');

  // Verify jazz syncopation (low beat-1 downbeat ratio, high off-quarter syncopation, barline anticipations)
  for (const theme of LOFI_THEMES) {
    let total = 0;
    let downbeats = 0;
    let offQuarters = 0;
    let anticipations = 0;
    for (const partKey of ['A', 'B', 'bridge']) {
      for (const n of theme.sections[partKey].melody) {
        total++;
        if (n.step === 0) downbeats++;
        if (n.step % 4 !== 0) offQuarters++;
        if (n.step >= 13 && n.step + n.dur > 16) anticipations++;
      }
    }
    assert(downbeats / total < 0.1, `theme ${theme.id} downbeat ratio (${(downbeats / total).toFixed(2)}) must stay < 10%`);
    assert(offQuarters / total >= 0.75, `theme ${theme.id} syncopation (${(offQuarters / total).toFixed(2)}) must be >= 75%`);
    assert(anticipations >= 15, `theme ${theme.id} should weave >= 15 barline anticipations, got ${anticipations}`);
  }

  // Verify lead melody is mixed softly tucked beneath the chords and boom-bap drums
  assert(
    LOFI_MIX_CONFIG.LEAD_BASE_GAIN <= 0.06 &&
      LOFI_MIX_CONFIG.LEAD_BASE_GAIN < LOFI_MIX_CONFIG.CHORD_BASE_GAIN * 0.25 &&
      LOFI_MIX_CONFIG.LEAD_BASE_GAIN < LOFI_MIX_CONFIG.SNARE_GAIN * 0.25 &&
      LOFI_MIX_CONFIG.LEAD_BASE_GAIN < LOFI_MIX_CONFIG.KICK_GAIN * 0.15,
    'lead melody gain must sit softly tucked inside the chord and drum mix'
  );

  // Verify occasional chord arpeggiation & lush rolls across a 104-bar arrangement (not every bar!)
  let blockBars = 0;
  let arpBars = 0;
  let rollBars = 0;
  for (let bar = 0; bar < TOTAL_SONG_BARS; bar++) {
    const pos = resolveSongPosition(bar);
    const artic = selectChordArticulation(pos.section, pos.barInSection, bar, 0);
    if (artic === CHORD_ARTICULATION.BLOCK) blockBars++;
    else if (artic === CHORD_ARTICULATION.LUSH_ROLL) rollBars++;
    else if (CHORD_ARPEGGIO_PATTERNS[artic]) arpBars++;
  }
  assert(blockBars >= 55 && blockBars <= 80, `block chords should anchor most bars (${blockBars}/104)`);
  assert(arpBars >= 15 && arpBars <= 35, `broken-chord arpeggios should appear occasionally (${arpBars}/104)`);
  assert(rollBars >= 6, `lush chord rolls should accent key arrivals (${rollBars}/104)`);
});

test('computeLofiMoodTarget keeps evenly balanced full-HP teams at low chill intensity', () => {
  const target = computeLofiMoodTarget(
    {
      teamHealthRatios: [1.0, 1.0],
      lowestTeamAliveCount: 4,
      suddenDeathActive: false,
      turnTimer: 35,
      isPaused: false,
      isTraining: false,
    },
    0
  );
  assert(target.targetIntensity <= 0.3, `expected chill intensity <= 0.3, got ${target.targetIntensity}`);
  assertEqual(target.targetDrama, 0, 'evenly balanced full-HP teams should have 0 drama');
});

test('applyDamageToLofiSurge spikes damage surge on large hits and eliminations', () => {
  const minor = applyDamageToLofiSurge(0, 10, false);
  const big = applyDamageToLofiSurge(0, 65, true);
  assert(big > minor + 0.4, `expected big hit + elim surge (${big}) >> minor (${minor})`);
  assert(big <= 1.0, 'surge must clamp at 1.0');
});

test('stepLofiMoodState ramps drama and padLevel when a team is down to its last low-HP Scrap', () => {
  let state = createInitialLofiMoodState();
  state.damageSurge = 0.85;
  const criticalSnapshot = {
    matchRunning: true,
    teamHealthRatios: [0.92, 0.12],
    lowestTeamAliveCount: 1,
    suddenDeathActive: true,
    turnTimer: 6,
    isPaused: false,
    isTraining: false,
  };
  for (let i = 0; i < 60; i++) {
    state = stepLofiMoodState(state, criticalSnapshot, 0.1);
  }
  assert(state.drama >= 0.58, `expected high drama >= 0.58, got ${state.drama}`);
  assert(state.padLevel > 0.3, `expected atmospheric padLevel > 0.3, got ${state.padLevel}`);
  assert(
    state.moodId === LOFI_MOOD_STATE.DRAMATIC || state.moodId === LOFI_MOOD_STATE.CLIMAX,
    `expected dramatic/climax mood, got ${state.moodId}`
  );
});

// =========================================================================
// 8. RAGDOLL TIMING, TRAINING DRILLS, STORES & PERF PROFILER
// =========================================================================

test('RAGDOLL_CONFIG reflects halved settle delays for snappy post-tumble pop-up', () => {
  assertNear(RAGDOLL_CONFIG.MIN_RAGDOLL_SEC, 0.24, 1e-6, 'MIN_RAGDOLL_SEC should be 0.24s');
  assertNear(RAGDOLL_CONFIG.SETTLE_HOLD_SEC, 0.21, 1e-6, 'SETTLE_HOLD_SEC should be 0.21s');
  assertNear(RAGDOLL_CONFIG.MAX_RAGDOLL_SEC, 2.75, 1e-6, 'MAX_RAGDOLL_SEC should be 2.75s');
});

test('TRAINING_SCENARIOS covers core, utility, and special drills with valid weapons and guides', () => {
  assert(TRAINING_SCENARIOS.length >= 15, `expected >= 15 training scenarios, got ${TRAINING_SCENARIOS.length}`);
  const cats = new Set(TRAINING_SCENARIOS.map((s) => s.category));
  assert(cats.has('core') && cats.has('utility') && cats.has('special'), 'must cover core, utility, and special');
  for (const sc of TRAINING_SCENARIOS) {
    const idx = resolveTrainingWeaponIndex(sc);
    const arsenal = getWeaponsForSpecies(sc.species);
    assertEqual(arsenal[idx].id, sc.weaponId, `scenario ${sc.id} weaponId must exist on species ${sc.species}`);
    assert(sc.guide && sc.guide.howToUse.length > 10 && sc.guide.aimingTips.length > 10, `scenario ${sc.id} guide must be populated`);
  }
  assertEqual(getTrainingScenarioById('drill_rocket').id, 'drill_rocket', 'lookup by id works');
  assert(TRAINING_CATEGORIES.length >= 4, 'training categories present');
});

test('testCaseStore saves, exports/imports JSON, and deletes custom test cases cleanly', () => {
  assert(BUILTIN_TEST_CASES.length >= 3, 'builtin test cases present');
  const draft = testCaseStore.createBlank();
  draft.name = 'Unit Test Export Case';
  const saved = testCaseStore.save(draft);
  try {
    const json = testCaseStore.exportJson(saved);
    const reimported = testCaseStore.importJson(json);
    assertEqual(reimported.name, 'Unit Test Export Case', 'imported name should match');
    assert(testCaseStore.getById(reimported.id) !== null, 'reimported test case should be retrievable');
    assertEqual(testCaseStore.delete(reimported.id), true, 'reimported test case should delete cleanly');
  } finally {
    testCaseStore.delete(saved.id);
  }
});

test('CustomLevelStore normalizes strokes/lights/boulders and protects builtin sample level', () => {
  const mem = new Map();
  const mockStorage = {
    getItem: (k) => (mem.has(k) ? mem.get(k) : null),
    setItem: (k, v) => mem.set(k, String(v)),
  };
  const store = new CustomLevelStore(mockStorage);
  assertEqual(store.delete(SAMPLE_CUSTOM_LEVEL.id), false, 'builtin sample level cannot be deleted');

  const norm = normalizeCustomLevel({
    name: 'Test Citadel',
    worldW: 99999,
    strokes: [{ tool: 'add', x: 1000, y: 800, r: 500, biome: 'nonexistent' }],
    lights: [{ kind: 'invalid_lamp', x: 500, y: 700 }],
  });
  assertEqual(norm.worldW, 4320, 'worldW should clamp to max 4320');
  assertEqual(norm.strokes[0].r, 160, 'brush radius should clamp to max 160');
  assertEqual(norm.strokes[0].biome, 'grass', 'invalid biome falls back to grass');
  assertEqual(norm.lights[0].kind, 'streetlamp', 'invalid light falls back to streetlamp');

  const saved = store.save(norm);
  assert(store.getById(saved.id) !== null, 'saved custom level retrievable');
  assertEqual(store.delete(saved.id), true, 'saved custom level deletable');
});

test('PerfProfiler records rolling frame deltas, subsystem timings, and discrete spikes', () => {
  const prof = new PerfProfiler({ windowSize: 32, spikeWindow: 16 });
  for (let i = 0; i < 10; i++) {
    prof.beginFrame(16.67);
    prof.begin('physics');
    prof.end('physics');
    prof.recordSimSteps(1, 0.5);
    prof.endFrame();
  }
  prof.recordSpike('crater_rebuild', 4.25);

  const snap = prof.getSnapshot();
  assertEqual(snap.windowFrames, 10, 'windowFrames should be 10');
  assert(snap.frame.max >= 16.5, `first-frame reportedDeltaMs should be recorded (max=${snap.frame.max})`);
  assert(snap.frame.avg > 0 && snap.fps > 0, `rolling avg frame (${snap.frame.avg}) and fps (${snap.fps}) positive`);
  assertEqual(snap.sections[0].name, 'physics', 'physics section tracked');
  assertEqual(snap.spikes[0].name, 'crater_rebuild', 'spike tracked');
  assertNear(snap.spikes[0].maxMs, 4.25, 0.01, 'spike maxMs recorded');
});

test('PerfProfiler.formatTextReport outputs structured FPS and subsystem table', () => {
  const prof = new PerfProfiler({ windowSize: 16 });
  prof.beginFrame(20.0);
  prof.begin('ai_step');
  prof.end('ai_step');
  prof.endFrame();
  const report = prof.formatTextReport();
  assert(report.includes('SCRAPS PERFORMANCE REPORT'), 'report header present');
  assert(report.includes('FPS:'), 'FPS line present');
  assert(report.includes('ai_step'), 'section row present');
});

// Helper building a minimal Phaser-like scene with real 2D affine matrix composition
// so ScrapRig & ScrapView aspect-ratio and shear invariants can be verified mathematically.
function createMockTransformScene() {
  const makeMat = (x, y, rot, sx, sy) => {
    const c = Math.cos(rot);
    const s = Math.sin(rot);
    return {
      a: sx * c,
      b: sx * s,
      c: -sy * s,
      d: sy * c,
      e: x,
      f: y,
    };
  };
  const mulMat = (p, ch) => ({
    a: p.a * ch.a + p.c * ch.b,
    b: p.b * ch.a + p.d * ch.b,
    c: p.a * ch.c + p.c * ch.d,
    d: p.b * ch.c + p.d * ch.d,
    e: p.a * ch.e + p.c * ch.f + p.e,
    f: p.b * ch.e + p.d * ch.f + p.f,
  });
  const attachTransform = (obj) => {
    obj.parentContainer = null;
    obj.visible = true;
    obj.rotation = 0;
    obj.scaleX = 1;
    obj.scaleY = 1;
    obj.originX = 0.5;
    obj.originY = 0.5;
    obj.setPosition = (x, y) => {
      obj.x = x;
      obj.y = y;
      return obj;
    };
    obj.setOrigin = (ox, oy = ox) => {
      obj.originX = ox;
      obj.originY = oy;
      return obj;
    };
    obj.setScale = (sx, sy = sx) => {
      obj.scaleX = sx;
      obj.scaleY = sy;
      return obj;
    };
    obj.setRotation = (r) => {
      obj.rotation = r;
      return obj;
    };
    obj.setDepth = () => obj;
    obj.setAlpha = () => obj;
    obj.setVisible = (v) => {
      obj.visible = !!v;
      return obj;
    };
    obj.setFlipX = () => obj;
    obj.setFlipY = () => obj;
    obj.setTexture = (k) => {
      obj.texture = { key: k };
      return obj;
    };
    obj.destroy = () => {};
    obj.getWorldTransformMatrix = () => {
      const local = makeMat(obj.x, obj.y, obj.rotation, obj.scaleX, obj.scaleY);
      const m = obj.parentContainer
        ? mulMat(obj.parentContainer.getWorldTransformMatrix(), local)
        : local;
      return {
        ...m,
        transformPoint(px, py) {
          return {
            x: m.a * px + m.c * py + m.e,
            y: m.b * px + m.d * py + m.f,
          };
        },
      };
    };
    return obj;
  };

  const activeTweens = [];
  return {
    activeTweens,
    textures: { exists: () => true },
    tweens: {
      add(cfg) {
        const tw = {
          cfg,
          stopped: false,
          completed: false,
          stop() {
            if (this.stopped || this.completed) return;
            this.stopped = true;
            cfg.onStop?.();
          },
          complete() {
            if (this.stopped || this.completed) return;
            this.completed = true;
            cfg.onComplete?.();
          },
        };
        activeTweens.push(tw);
        return tw;
      },
    },
    add: {
      container(x, y) {
        const c = attachTransform({ x, y, list: [] });
        c.add = (child) => {
          const items = Array.isArray(child) ? child : [child];
          for (const it of items) {
            if (!it) continue;
            it.parentContainer = c;
            c.list.push(it);
          }
          return c;
        };
        return c;
      },
      image(x, y, key) {
        return attachTransform({ x, y, width: 64, height: 64, texture: { key } });
      },
      graphics() {
        return attachTransform({
          x: 0,
          y: 0,
          clear() {},
          fillStyle() {},
          fillRoundedRect() {},
          lineStyle() {},
          strokeCircle() {},
          fillCircle() {},
          beginPath() {},
          moveTo() {},
          lineTo() {},
          strokePath() {},
        });
      },
      text(x, y, txt) {
        return attachTransform({
          x,
          y,
          width: 48,
          text: txt,
          setText(t) {
            this.text = t;
            return this;
          },
        });
      },
    },
  };
}

test('sanitizeSquashFactor guards against NaN, Infinity, and extreme aspect distortion', () => {
  assertEqual(sanitizeSquashFactor(NaN), 1, 'NaN resets to 1');
  assertEqual(sanitizeSquashFactor(Infinity), 1, 'Infinity resets to 1');
  assertEqual(sanitizeSquashFactor(-Infinity), 1, '-Infinity resets to 1');
  assert(sanitizeSquashFactor(0.2) >= 0.78, 'extreme squash clamps to safe lower bound');
  assert(sanitizeSquashFactor(2.5) <= 1.24, 'extreme stretch clamps to safe upper bound');
  assertNear(sanitizeSquashFactor(1.12), 1.12, 1e-6, 'normal squash passes through unchanged');
});

function withMockCharacterAssets(fn) {
  const prevManifest = modularAssets.manifest;
  const prevBanks = new Map(modularAssets.frameBanks);
  modularAssets.manifest = {
    characters: {
      kangaroo: {
        locomotion: 'bipedal',
        gait: 'roo_hop',
        rigScale: 0.46,
        parts: { tail: true, armBack: true, forearmBack: true, armFront: true, forearmFront: true },
        rig: {
          bodyPos: [64, 72],
          headPos: [64, 42],
          headScale: 1.24,
          faceScale: 1.0,
          faceOffset: [4, 2],
          headLift: -5,
          tailPos: [44, 86],
          tailOrigin: [0.85, 0.82],
          legs: { back: [76, 90], front: [48, 90] },
          arms: { back: [76, 62], front: [48, 62], elbowOffset: 14, handOffset: 16 },
          anchors: { back: [56, 70], neck: [64, 54], outfit: [64, 74], hat: [0, -22] },
        },
      },
      capybara: {
        locomotion: 'quadruped',
        gait: 'waddle',
        rigScale: 0.46,
        parts: { tail: false },
        rig: {
          bodyPos: [64, 76],
          headPos: [82, 54],
          headScale: 1.22,
          faceScale: 1.0,
          faceOffset: [4, 2],
          headLift: -4,
          legs: { bBack: [46, 90], bFront: [78, 90], fBack: [44, 92], fFront: [76, 92] },
          anchors: { back: [56, 70], neck: [74, 62], outfit: [64, 76], hat: [0, -20] },
        },
      },
    },
  };
  for (const sp of ['kangaroo', 'capybara']) {
    for (const st of ['idle', 'shoot', 'shock', 'hurt']) {
      modularAssets.frameBanks.set(`mod_character_${sp}_face_${st}`, [`mod_character_${sp}_face_${st}_0`]);
    }
  }
  try {
    return fn();
  } finally {
    modularAssets.manifest = prevManifest;
    modularAssets.frameBanks = prevBanks;
  }
}

test('ScrapRig keeps root container strictly uniform during squash so rotated child parts never shear', () => {
  withMockCharacterAssets(() => {
    const scene = createMockTransformScene();
    const rig = new CharacterRig(scene, { species: 'kangaroo', teamId: 'teamA', accessories: {} });
    rig.squashX = 1.2;
    rig.squashY = 0.8;

    for (const facing of [1, -1]) {
      rig.updateVisuals(0.016, {
        x: 400,
        y: 300,
        facing,
        rot: 0.28,
        mode: 'walk',
        walkPhase: 0.65,
        tumblePhase: 0,
        hurtActive: false,
        grounded: true,
        groundAngle: 0.25,
        time: 1200,
        weaponAimActive: true,
        aimAngle: -0.75,
        terrainSitLift: 0,
      });

      assertNear(
        Math.abs(rig.container.scaleX),
        rig.baseScale,
        1e-6,
        `container |scaleX| stays strictly uniform (facing=${facing})`
      );
      assertNear(
        rig.container.scaleY,
        rig.baseScale,
        1e-6,
        `container scaleY stays strictly uniform (facing=${facing})`
      );

      // Every rotated child sprite must have orthogonal world-matrix basis vectors (a*c + b*d === 0, zero shear!)
      const rotatedParts = [rig.headSprite, rig.legFront, rig.legBack, rig.armFront, rig.forearmFront, rig.tailSprite].filter(Boolean);
      assert(rotatedParts.length >= 4, 'biped rig should have rotated head/limb/tail sprites');
      for (const sp of rotatedParts) {
        const m = sp.getWorldTransformMatrix();
        const dot = m.a * m.c + m.b * m.d;
        const sx = Math.hypot(m.a, m.b);
        const sy = Math.hypot(m.c, m.d);
        assertNear(dot, 0, 1e-6, 'rotated child world matrix must have zero affine shear');
        assertNear(sx, sy, 1e-6, 'rotated child must preserve 1:1 art aspect ratio');
      }
    }
  });
});

test('ScrapRig.exportRagdollBlueprint and exportBreakApartPieces never bake transient squash or breath scale', () => {
  withMockCharacterAssets(() => {
    const scene = createMockTransformScene();
    const rig = new CharacterRig(scene, { species: 'capybara', teamId: 'teamA', accessories: {} });
    rig.squashX = 1.22;
    rig.squashY = 0.8;
    rig.updateVisuals(0.016, {
      x: 520,
      y: 410,
      facing: -1,
      rot: 0.4,
      mode: 'idle',
      walkPhase: 0,
      tumblePhase: 0,
      hurtActive: false,
      grounded: true,
      groundAngle: 0.1,
      time: 392.7, // peak idleBreath sin phase
      weaponAimActive: false,
      aimAngle: -0.35,
      terrainSitLift: 0,
    });

    const bp = rig.exportRagdollBlueprint();
    assert(bp && bp.parts.length >= 5, 'ragdoll blueprint should export body, head, and limbs');
    const bodyPart = bp.parts.find((p) => p.name === 'body');
    assert(bodyPart, 'ragdoll blueprint includes body part');
    assertNear(
      Math.abs(bodyPart.scaleX),
      Math.abs(bodyPart.scaleY),
      1e-6,
      'exported ragdoll body preserves exact 1:1 rest aspect ratio'
    );
    assertNear(
      Math.abs(bodyPart.scaleX),
      rig.baseScale * 0.5,
      1e-6,
      'exported ragdoll body scale matches neutral baseScale * 0.5'
    );

    const pieces = rig.exportBreakApartPieces();
    const bodyPiece = pieces.find((p) => p.kind === 'body');
    assert(bodyPiece, 'break-apart export includes body piece');
    assertNear(
      Math.abs(bodyPiece.scaleX),
      Math.abs(bodyPiece.scaleY),
      1e-6,
      'break-apart body piece preserves exact 1:1 rest aspect ratio'
    );
  });
});

test('ScrapView.playSquash cancels overlapping tweens and always restores neutral (1, 1) squash', () => {
  withMockCharacterAssets(() => {
    const scene = createMockTransformScene();
    const character = {
      species: 'capybara',
      teamId: 'teamA',
      team: { colorDark: '#3A2A20', accentHex: 0xd65a47 },
      name: 'Mochi',
      hp: 100,
      maxHp: 100,
      x: 300,
      y: 400,
      alive: true,
      isRagdoll: false,
      accessories: {},
      getSelectedWeapon: () => ({ id: 'rocket' }),
    };
    const view = new CharacterView(scene, character);

    // Trigger first squash and simulate it mid-flight at a squished value
    view.playSquash(1.2, 0.8, 105);
    assertEqual(scene.activeTweens.length, 1, 'first squash tween created');
    const firstTween = scene.activeTweens[0];
    view.rig.squashX = 1.18;
    view.rig.squashY = 0.82;

    // Trigger overlapping second squash (e.g. rapid hit or land->jump)
    view.playSquash(0.86, 1.18, 130);
    assertEqual(firstTween.stopped, true, 'prior squash tween must be stopped immediately');
    assertEqual(scene.activeTweens.length, 2, 'second squash tween created');
    const secondTween = scene.activeTweens[1];
    assertEqual(secondTween.cfg.squashX.from, 1, 'second tween explicitly starts from neutral squashX=1');
    assertEqual(secondTween.cfg.squashY.from, 1, 'second tween explicitly starts from neutral squashY=1');

    // Complete second tween and verify rig returns strictly to (1, 1)
    view.rig.squashX = 0.9;
    view.rig.squashY = 1.12;
    secondTween.complete();
    assertEqual(view.rig.squashX, 1, 'squashX restored to 1 on completion');
    assertEqual(view.rig.squashY, 1, 'squashY restored to 1 on completion');

    // Calling playSquash while in ragdoll must not create a hidden squash tween
    character.isRagdoll = true;
    view.playSquash(1.2, 0.8, 105);
    assertEqual(scene.activeTweens.length, 2, 'no squash tween started while ragdolled');
    assertEqual(view.rig.squashX, 1, 'squashX remains 1 while ragdolled');
    assertEqual(view.rig.squashY, 1, 'squashY remains 1 while ragdolled');
  });
});

test('buildAssetManifestPlan schedules per-species outfit variants with team color tokens', () => {
  const miniManifest = {
    characters: {
      capybara: {
        parts: { body: 'assets/svg/scraps/capybara/body.svg' },
        faces: {},
        outfits: {
          vest: 'assets/svg/scraps/capybara/outfit_vest.svg',
          tutu: 'assets/svg/scraps/capybara/outfit_tutu.svg',
        },
      },
      kangaroo: {
        parts: { body: 'assets/svg/scraps/kangaroo/body.svg' },
        faces: {},
        outfits: {
          hoodie: 'assets/svg/scraps/kangaroo/outfit_hoodie.svg',
        },
      },
    },
    accessories: {},
    field: {},
  };
  const { jobs, frameBanks } = buildAssetManifestPlan(miniManifest, TEAMS);
  const bankMap = new Map(frameBanks);

  assert(
    bankMap.has('mod_acc_outfit_capybara_vest_teamA'),
    'capybara vest bank emitted for teamA'
  );
  assert(
    bankMap.has('mod_acc_outfit_capybara_tutu_teamB'),
    'capybara tutu bank emitted for teamB'
  );
  assert(
    bankMap.has('mod_acc_outfit_kangaroo_hoodie_teamC'),
    'kangaroo hoodie bank emitted for teamC'
  );
  const job = jobs.find((j) => j.key === 'mod_acc_outfit_capybara_vest_teamB_0');
  assert(job, 'per-species outfit texture job exists');
  assertEqual(job.url, 'assets/svg/scraps/capybara/outfit_vest.svg', 'job points to species SVG');
  assertEqual(job.tokens['{{TEAM_COLOR}}'], TEAMS.teamB.color, 'team color token injected');
  assertEqual(job.tokens['{{TEAM_DARK}}'], TEAMS.teamB.colorDark, 'team dark token injected');
});

test('ScrapRig mounts species-tailored outfit 1:1 on bodyPos with uniform (0.5, 0.5) scale', () => {
  withMockCharacterAssets(() => {
    modularAssets.frameBanks.set('mod_acc_outfit_capybara_vest_teamA', [
      'mod_acc_outfit_capybara_vest_teamA_0',
    ]);
    const scene = createMockTransformScene();
    const rig = new CharacterRig(scene, {
      species: 'capybara',
      teamId: 'teamA',
      accessories: { outfit: 'vest' },
    });
    assert(rig.outfitSprite, 'species-tailored outfit sprite mounted');
    assertEqual(
      rig.outfitSprite.texture.key,
      'mod_acc_outfit_capybara_vest_teamA_0',
      'species-specific outfit texture selected over generic fallback'
    );
    assertNear(rig.outfitSprite.x, rig.bodySprite.x, 1e-6, 'outfit X locks 1:1 to bodyPos');
    assertNear(rig.outfitSprite.y, rig.bodySprite.y, 1e-6, 'outfit Y locks 1:1 to bodyPos');
    assertNear(rig.outfitBaseScaleX, 0.5, 1e-6, 'species outfit uses uniform 0.5 scaleX');
    assertNear(rig.outfitBaseScaleY, 0.5, 1e-6, 'species outfit uses uniform 0.5 scaleY');
  });
});

test('ActionReplayController preserves exact debris container scale and child overlays during replay', () => {
  const scene = createMockTransformScene();
  scene.matchRunning = true;
  scene.isTrainingMode = false;
  scene.isEditorMode = false;
  scene.dayPhase = 0.25;
  scene.waterY = 980;
  scene.cameras = { main: { scrollX: 0, scrollY: 0, width: 1280, height: 720, zoom: 1, centerOn() {}, setZoom() {} } };
  scene.characters = [];
  scene.weapons = { airplanes: [], projectiles: [], mines: [], activeGrapple: null };
  scene.characterDebris = {
    pieces: [
      {
        body: { id: 77, x: 640, y: 520, angle: 0.65 },
        container: { scaleX: -0.24, scaleY: 0.24 },
        baseDepth: 27.4,
        inWater: false,
        colorSprites: [
          {
            texture: { key: 'mod_character_capybara_head' },
            x: 0,
            y: 0,
            rotation: 0,
            originX: 0.5,
            originY: 0.5,
            scaleX: 1,
            scaleY: 1,
            flipX: false,
            tintTopLeft: 0xffffff,
          },
          {
            texture: { key: 'mod_character_capybara_face_hurt_1' },
            x: 8,
            y: 4,
            rotation: 0,
            originX: 0.5,
            originY: 0.5,
            scaleX: 1,
            scaleY: 1,
            flipX: false,
            tintTopLeft: 0xffffff,
          },
        ],
      },
    ],
  };

  // Add setTint stub to mock images created during replay rendering
  const origImage = scene.add.image;
  scene.add.image = (x, y, key) => {
    const img = origImage(x, y, key);
    img.setTint = () => img;
    return img;
  };

  const ctrl = new ActionReplayController(scene);
  ctrl.beginTurn();
  for (let t = 0; t < REPLAY_CONFIG.MIN_CLIP_FRAMES; t++) {
    ctrl.captureTick(t * 2, t * 0.033, true);
  }
  const frame = ctrl.recorder.finalizeClip().frames[0];
  assertEqual(frame.debris.length, 1, 'one shattered debris piece recorded');
  assertNear(frame.debris[0].scaleX, -0.24, 1e-6, 'effective debris scaleX includes container scale (-0.24, not 1.0)');
  assertNear(frame.debris[0].scaleY, 0.24, 1e-6, 'effective debris scaleY includes container scale (0.24, not 1.0)');
  assertEqual(frame.debris[0].sprites.length, 2, 'head debris preserves both head and XX-eye face overlay layers');

  ctrl._renderInterpolatedFrame(frame, frame, 0.5, 0.016, 1000);
  const rendered = ctrl.debrisSprites.get('deb_77');
  assert(rendered, 'replay debris container rendered');
  assertNear(rendered.scaleX, -0.24, 1e-6, 'rendered replay debris keeps exact -0.24 scaleX');
  assertNear(rendered.scaleY, 0.24, 1e-6, 'rendered replay debris keeps exact 0.24 scaleY');
  assertNear(rendered.rotation, 0.65, 1e-6, 'rendered replay debris applies initial rotation');
  assertEqual(rendered.list.length, 2, 'rendered replay debris container includes both head and face overlay');
  ctrl._clearReplayVisuals();
});

test('ActionReplayController records and renders both grappling hook rope and hook sprite', () => {
  const scene = createMockTransformScene();
  scene.matchRunning = true;
  scene.isTrainingMode = false;
  scene.isEditorMode = false;
  scene.dayPhase = 0.25;
  scene.waterY = 980;
  scene.cameras = { main: { scrollX: 0, scrollY: 0, width: 1280, height: 720, zoom: 1, centerOn() {}, setZoom() {} } };
  scene.characters = [];
  scene.characterDebris = { pieces: [] };

  let drawnRopeArgs = null;
  const activeGrapple = {
    owner: { alive: true, centerX: 300, centerY: 500 },
    phase: 'flying',
    hookX: 460,
    hookY: 360,
    anchorX: 300,
    anchorY: 500,
    restLength: 0,
    hookSprite: {
      texture: { key: 'proj_grapple_hook' },
      rotation: -0.72,
      scaleX: 0.84,
      scaleY: 0.84,
    },
  };
  scene.weapons = {
    airplanes: [],
    projectiles: [],
    mines: [],
    activeGrapple,
    fx: {
      drawGrappleRope(gfx, x0, y0, x1, y1, anchored, sag) {
        drawnRopeArgs = { x0, y0, x1, y1, anchored, sag };
      },
    },
  };

  const ctrl = new ActionReplayController(scene);
  ctrl.beginTurn();
  ctrl.captureTick(0, 0, true);

  // Switch grapple to reeling at anchor point and capture remaining frames
  activeGrapple.phase = 'reeling';
  activeGrapple.anchorX = 500;
  activeGrapple.anchorY = 320;
  activeGrapple.hookSprite.rotation = -0.82;
  for (let t = 1; t < REPLAY_CONFIG.MIN_CLIP_FRAMES; t++) {
    ctrl.captureTick(t * 2, t * 0.033, true);
  }

  const [f0, f1] = ctrl.recorder.finalizeClip().frames;
  assert(f0.grapple && Number.isFinite(f0.grapple.ax) && Number.isFinite(f0.grapple.ay), 'flying grapple records finite hookX/hookY');
  assertEqual(f0.grapple.ax, 460, 'flying grapple uses hookX');
  assertEqual(f0.grapple.ay, 360, 'flying grapple uses hookY');
  assertEqual(f0.grapple.texKey, 'proj_grapple_hook', 'grapple captures hook texture key');
  assertEqual(f1.grapple.ax, 500, 'reeling grapple uses anchorX');
  assertEqual(f1.grapple.ay, 320, 'reeling grapple uses anchorY');

  ctrl._renderInterpolatedFrame(f0, f1, 0.5, 0.016, 1000);
  assert(drawnRopeArgs, 'drawGrappleRope called during replay');
  assertNear(drawnRopeArgs.x1, 480, 1e-6, 'grapple rope endpoint X interpolates cleanly');
  assertNear(drawnRopeArgs.y1, 340, 1e-6, 'grapple rope endpoint Y interpolates cleanly');
  assert(ctrl.grappleHookSprite, 'grappleHookSprite created during replay');
  assertEqual(ctrl.grappleHookSprite.texture.key, 'proj_grapple_hook', 'hook sprite uses proj_grapple_hook texture');
  assertNear(ctrl.grappleHookSprite.x, 480, 1e-6, 'hook sprite X interpolates cleanly');
  assertNear(ctrl.grappleHookSprite.y, 340, 1e-6, 'hook sprite Y interpolates cleanly');
  assertNear(ctrl.grappleHookSprite.scaleX, 0.84, 1e-6, 'hook sprite preserves 0.84 scale');

  // When grapple ends, hook sprite hides cleanly
  const noGrappleFrame = { ...f1, grapple: null };
  ctrl._renderInterpolatedFrame(noGrappleFrame, noGrappleFrame, 0, 0.016, 1020);
  assertEqual(ctrl.grappleHookSprite.visible, false, 'hook sprite hidden when no grapple is active');
  ctrl._clearReplayVisuals();
  assertEqual(ctrl.grappleHookSprite, null, 'hook sprite cleaned up on replay end');
});

test('computeCameraZoomBounds allows zooming in until a Scrap fills half the viewport height', () => {
  const charH = CAMERA_CONFIG.MAX_ZOOM_CHAR_WORLD_HEIGHT_PX;
  for (const [w, h] of [
    [1280, 720],
    [1920, 1080],
    [5120, 1440],
  ]) {
    const zb = computeCameraZoomBounds(w, h, WORLD_W, WORLD_H);
    const renderedCharPx = charH * zb.maxZoom;
    assert(
      renderedCharPx >= h * 0.495,
      `at ${w}x${h}, maxZoom (${zb.maxZoom}) should render character at >=50% height (${renderedCharPx.toFixed(1)}/${h})`
    );
    assert(zb.minZoom <= zb.defaultZoom && zb.defaultZoom < zb.maxZoom, `zoom ordering valid at ${w}x${h}`);
  }
});

test('computeConstantSizeHudLayout and ScrapView keep name/HP HUD constant screen size across zoom', () => {
  for (const z of [0.5, 1.0, 3.5, 11.25]) {
    const layout = computeConstantSizeHudLayout({ x: 500, y: 400, hullHeight: 46, camZoom: z });
    // Screen-space tag scale = tagScale * z === 1.0 always!
    assertNear(layout.tagScale * z, 1.0, 1e-6, `tag screen scale stays 1.0 at zoom=${z}`);
    // Screen-space pointer scale = pointerScale * z === 0.44 always!
    assertNear(layout.pointerScale * z, 0.44, 1e-6, `pointer screen scale stays 0.44 at zoom=${z}`);
    // Screen-space clearance above character head/hat top (y - 60) stays constant 30 screen px!
    const headTopY = 400 - 60;
    const screenGapPx = (headTopY - layout.tagY) * z;
    assertNear(screenGapPx, 30, 1e-6, `tag clearance above head/hat stays 30 screen px at zoom=${z}`);
  }

  withMockCharacterAssets(() => {
    const scene = createMockTransformScene();
    scene.cameras = { main: { zoom: 7.5 } };
    const character = {
      species: 'capybara',
      teamId: 'teamA',
      team: { colorDark: '#3A2A20', accentHex: 0xd65a47 },
      name: 'Biscuit',
      hp: 100,
      maxHp: 100,
      x: 300,
      y: 400,
      alive: true,
      isActive: true,
      isRagdoll: false,
      accessories: {},
      getSelectedWeapon: () => ({ id: 'rocket' }),
    };
    const view = new CharacterView(scene, character);
    view._syncHeadHudTransform(300, 400, true, 0);
    assertNear(view.tagContainer.scaleX * 7.5, 1.0, 1e-6, 'ScrapView tagContainer cancels camera zoom');
    assertNear(view.tagContainer.scaleY * 7.5, 1.0, 1e-6, 'ScrapView tagContainer scaleY cancels camera zoom');
    assertNear(view.pointer.scaleX * 7.5, 0.44, 1e-6, 'ScrapView turn pointer cancels camera zoom');
  });
});

test('Training mode rules use fast cooldowns and unlimited ammo with no retreat', () => {
  const trainingRules = normalizeMatchRules({
    ...DEFAULT_MATCH_RULES,
    ammoMode: 'unlimited',
    cooldownScale: 0.45,
    dayCycleTurns: 0,
    suddenDeathTurn: 0,
  });
  assertEqual(trainingRules.ammoMode, 'unlimited', 'training mode keeps unlimited ammo');
  assertNear(trainingRules.cooldownScale, 0.45, 1e-6, 'training mode uses fast cooldowns');
});

test('scrapVoices resolves species-specific human voice clips, alternates variants, and plays AudioBuffers cleanly', () => {
  assertEqual(ALL_VOICE_SPECIES.length, 10, 'all 10 Scrap species registered in voice bank');
  assertEqual(VOICE_EVENTS.length, 10, 'all 10 gameplay voice events registered');

  for (const sp of ALL_VOICE_SPECIES) {
    for (const ev of VOICE_EVENTS) {
      const urls = getVoiceClipUrls(null, sp, ev.id);
      assert(urls.length >= 1, `${sp}/${ev.id} has at least one voice clip URL`);
      assert(urls[0].endsWith('.m4a'), `${sp}/${ev.id} uses compact AAC .m4a voice clip`);
    }
  }

  // Variant selection avoids immediate back-to-back repeats
  const first = selectVoiceClipUrl(null, 'kangaroo', 'turnStart', -1, () => 0.1);
  const second = selectVoiceClipUrl(null, 'kangaroo', 'turnStart', first.index, () => 0.1);
  assert(first.url !== second.url, 'multi-variant events alternate rather than repeating back-to-back');

  // Verify Web Audio buffer playback + drown underwater filter + per-entity voice stealing
  const prevCtx = sfx.ctx;
  const prevMuted = sfx.muted;
  const prevDecodedCtx = characterVoices._decodedCtx;
  const prevBufCache = new Map(characterVoices.bufferCache);
  const prevActive = new Map(characterVoices.activeSourceByEntity);

  const startedSources = [];
  let createdLowpass = 0;
  const mockParam = () => ({
    value: 1,
    setValueAtTime() {},
    linearRampToValueAtTime() {},
    exponentialRampToValueAtTime() {},
    cancelScheduledValues() {},
  });
  const mockNode = () => ({
    gain: mockParam(),
    frequency: mockParam(),
    Q: mockParam(),
    type: 'lowpass',
    connect(dest) {
      return dest;
    },
    start() {},
    stop() {},
  });
  const mockCtx = {
    state: 'running',
    currentTime: 10.0,
    destination: {},
    createGain: () => mockNode(),
    createOscillator: () => mockNode(),
    createBiquadFilter: () => {
      createdLowpass += 1;
      return mockNode();
    },
    createBufferSource: () => {
      const src = {
        buffer: null,
        playbackRate: mockParam(),
        stopped: false,
        startedAt: null,
        connect(dest) {
          return dest;
        },
        start(t) {
          this.startedAt = t;
          startedSources.push(this);
        },
        stop() {
          this.stopped = true;
        },
      };
      return src;
    },
  };

  try {
    sfx.ctx = mockCtx;
    sfx.muted = false;
    characterVoices._decodedCtx = mockCtx;
    const dummyBuf = { duration: 0.65 };
    for (const u of getVoiceClipUrls(null, 'kangaroo', 'turnStart')) {
      characterVoices.bufferCache.set(u, dummyBuf);
    }
    for (const u of getVoiceClipUrls(null, 'kangaroo', 'drown')) {
      characterVoices.bufferCache.set(u, dummyBuf);
    }

    const ok1 = characterVoices.play('kangaroo', 'turnStart', { entityId: 'test_roo', force: true });
    assertEqual(ok1, true, 'turnStart voice clip plays immediately from decoded AudioBuffer');
    assertEqual(startedSources.length, 1, 'first AudioBufferSourceNode started');

    const ok2 = characterVoices.play('kangaroo', 'drown', { entityId: 'test_roo', force: true });
    assertEqual(ok2, true, 'drown voice clip plays immediately');
    assertEqual(startedSources.length, 2, 'second AudioBufferSourceNode started');
    assertEqual(startedSources[0].stopped, true, 'previous voice on same entity cleanly stopped (no self-overlap)');
    assert(createdLowpass >= 1, 'drown event routes through playful underwater lowpass filter');
  } finally {
    sfx.ctx = prevCtx;
    sfx.muted = prevMuted;
    characterVoices._decodedCtx = prevDecodedCtx;
    characterVoices.bufferCache = prevBufCache;
    characterVoices.activeSourceByEntity = prevActive;
  }
});

test('bitmask utilities pack flags into 32-bit integers and support single-op checks', () => {
  const BITS = createFlagBits(['A', 'B', 'C', 'D', 'E']);
  assertEqual(BITS.A, 1);
  assertEqual(BITS.E, 16);

  let mask = 0;
  mask = setFlag(mask, BITS.A | BITS.D, true);
  assertEqual(hasFlag(mask, BITS.A), true);
  assertEqual(hasFlag(mask, BITS.B), false);
  assertEqual(hasAllFlags(mask, BITS.A | BITS.D), true);
  assertEqual(hasAllFlags(mask, BITS.A | BITS.B), false);
  assertEqual(hasAnyFlag(mask, BITS.B | BITS.D), true);
  assertEqual(hasNoneFlags(mask, BITS.B | BITS.C), true);

  mask = toggleFlag(mask, BITS.D);
  assertEqual(hasFlag(mask, BITS.D), false);

  let threw = false;
  try {
    createFlagBits(Array.from({ length: 32 }, (_, i) => `F${i}`));
  } catch (err) {
    threw = err instanceof RangeError;
  }
  assertEqual(threw, true, 'rejects >31 bits to keep bitmasks within non-negative 32-bit Smi range');

  class Dummy {
    constructor() {
      this.flags = BITS.A;
    }
  }
  defineBitmaskAccessors(Dummy.prototype, 'flags', { a: BITS.A, b: BITS.B, c: BITS.C });
  const d = new Dummy();
  assertEqual(Object.prototype.hasOwnProperty.call(d, 'a'), false, 'flag stored in bitmask, not own boolean slot');
  assertEqual(d.a, true);
  assertEqual(d.b, false);
  d.b = true;
  assertEqual(d.flags, BITS.A | BITS.B);
  assertEqual(d.hasAllFlags(BITS.A | BITS.B), true);
});

test('structs with >4 boolean flags store compact integer bitmasks with zero own boolean slots', () => {
  // 1. RigidBody (12 flags)
  const body = new RigidBody({ isStatic: false, bullet: true, fixedRotation: true });
  assertEqual(typeof body.flags, 'number');
  assertEqual(Object.prototype.hasOwnProperty.call(body, 'bullet'), false);
  assertEqual(Object.prototype.hasOwnProperty.call(body, 'sleeping'), false);
  assertEqual((body.flags & (BODY_FLAGS.BULLET | BODY_FLAGS.FIXED_ROTATION)) === (BODY_FLAGS.BULLET | BODY_FLAGS.FIXED_ROTATION), true);
  assertEqual(body.bullet, true);
  assertEqual(body.isStatic, false);
  body.sleep();
  assertEqual((body.flags & BODY_FLAGS.SLEEPING) !== 0, true);
  body.wake();
  assertEqual((body.flags & BODY_FLAGS.SLEEPING) === 0, true);

  // 2. CharacterStepEvents (7 flags)
  const ev = new CharacterStepEvents();
  assertEqual(ev.flags, 0);
  assertEqual(Object.prototype.hasOwnProperty.call(ev, 'hitWall'), false);
  ev.hitWall = true;
  ev.bounced = true;
  assertEqual((ev.flags & CHARACTER_EVENT_FLAGS.ANY_COLLISION) !== 0, true);
  assertEqual(ev.hasAllFlags(CHARACTER_EVENT_FLAGS.HIT_WALL | CHARACTER_EVENT_FLAGS.BOUNCED), true);

  // 3. HeadlessScrap (15+ flags via shared SCRAP_FLAGS) + ActionReplay packReplayScrapFlags (13 flags)
  const hs = new HeadlessCharacter({ rules: {}, simTime: 0 }, { id: 's1', teamId: 'teamA', species: 'capybara', x: 100, y: 100 });
  assertEqual(Object.prototype.hasOwnProperty.call(hs, 'alive'), false);
  assertEqual(Object.prototype.hasOwnProperty.call(hs, 'isRagdoll'), false);
  assertEqual((hs.flags & CHARACTER_FLAGS.ALIVE_GROUNDED) === CHARACTER_FLAGS.ALIVE_GROUNDED, true);
  hs.isCharging = true;
  hs.isActive = true;
  const repFlags = packReplayCharacterFlags(hs);
  assertEqual((repFlags & REPLAY_CHARACTER_FLAGS.ACTIVE_CHARGING) === REPLAY_CHARACTER_FLAGS.ACTIVE_CHARGING, true);
  assertEqual((repFlags & REPLAY_CHARACTER_FLAGS.GROUNDED) !== 0, true);
  assertEqual((repFlags & REPLAY_CHARACTER_FLAGS.RAGDOLL) === 0, true);

  // 4. GraphicsSettingsStore & GRAPHICS_PRESETS (5 flags)
  assertEqual(GRAPHICS_PRESETS.high.flags, GRAPHICS_FLAGS.ALL);
  assertEqual(GRAPHICS_PRESETS.fast.flags, GRAPHICS_FLAGS.NONE);
  assertEqual(Object.prototype.hasOwnProperty.call(GRAPHICS_PRESETS.high, 'showSkyBirds'), false);
  const prevGfx = graphicsSettings.getSettings();
  try {
    const snap = graphicsSettings.setPreset('fast');
    assertEqual(snap.flags, GRAPHICS_FLAGS.NONE);
    const updated = graphicsSettings.setOption('showSkyBirds', true);
    assertEqual(updated.flags, GRAPHICS_FLAGS.SHOW_SKY_BIRDS);
    assertEqual(updated.showSkyBirds, true);
    assertEqual(updated.useLightingShaders, false);
  } finally {
    graphicsSettings.setPreset(prevGfx.presetId);
  }

  // 5. LofiMusicEngine (6 flags)
  assertEqual(typeof lofiMusic.flags, 'number');
  assertEqual(Object.prototype.hasOwnProperty.call(lofiMusic, 'enabled'), false);
  assertEqual((lofiMusic.flags & LOFI_ENGINE_FLAGS.ENABLED) !== 0, lofiMusic.enabled);
});

test('DebugMenuUI hides all debug UIs by default and toggles the Debug submenu with F8', () => {
  const makeEl = (initiallyHidden = false) => {
    const classes = new Set(initiallyHidden ? ['hidden'] : []);
    const listeners = {};
    return {
      textContent: '',
      classList: {
        add: (c) => classes.add(c),
        remove: (c) => classes.delete(c),
        contains: (c) => classes.has(c),
        toggle: (c, force) => {
          if (force === undefined) {
            if (classes.has(c)) classes.delete(c);
            else classes.add(c);
          } else if (force) {
            classes.add(c);
          } else {
            classes.delete(c);
          }
        },
      },
      addEventListener: (ev, fn) => {
        (listeners[ev] ||= []).push(fn);
      },
      click: () => {
        for (const fn of listeners.click || []) fn();
      },
    };
  };

  const domMap = {
    'debug-menu-modal': makeEl(true),
    'btn-open-debug-menu': makeEl(true),
    'btn-close-debug-menu': makeEl(false),
    'btn-open-aisim': makeEl(false),
    'btn-debug-perf': makeEl(false),
    'debug-perf-status': makeEl(false),
    'btn-perf-toggle': makeEl(true),
    'btn-pause-testcases': makeEl(true),
  };
  const winListeners = {};
  const mockWin = {
    addEventListener: (ev, fn) => {
      (winListeners[ev] ||= []).push(fn);
    },
    removeEventListener: (ev, fn) => {
      winListeners[ev] = (winListeners[ev] || []).filter((f) => f !== fn);
    },
    dispatchKey: (key) => {
      for (const fn of winListeners.keydown || []) {
        fn({ key, code: key, repeat: false, preventDefault() {} });
      }
    },
  };

  let titleShown = 0;
  let overlaysHidden = 0;
  const openedTestCases = [];
  const mockPerf = {
    visible: false,
    toggle() {
      this.visible = !this.visible;
    },
    hide() {
      this.visible = false;
    },
  };
  const mockShowcase = { els: { modal: makeEl(true) }, hideModal() { this.els.modal.classList.add('hidden'); } };
  const mockTestCases = {
    returnTarget: 'debug',
    els: { modal: makeEl(true) },
    open(target, tab) {
      this.returnTarget = target;
      this.els.modal.classList.remove('hidden');
      openedTestCases.push({ target, tab });
    },
    hideModal() {
      this.els.modal.classList.add('hidden');
    },
  };

  const debugMenu = new DebugMenuUI(
    {
      showTitleModal: () => {
        titleShown += 1;
      },
      hideOverlaysForModal: () => {
        overlaysHidden += 1;
      },
    },
    {
      doc: { getElementById: (id) => domMap[id] || null },
      win: mockWin,
      debugShowcaseUI: mockShowcase,
      testCasesUI: mockTestCases,
      perfUI: mockPerf,
    }
  );

  // Hidden by default
  assertEqual(debugMenu.debugEnabled, false, 'debug mode starts disabled');
  assertEqual(domMap['btn-open-debug-menu'].classList.contains('hidden'), true, 'Debug main menu button hidden by default');
  assertEqual(domMap['debug-menu-modal'].classList.contains('hidden'), true, 'Debug submenu modal hidden by default');
  assertEqual(domMap['btn-perf-toggle'].classList.contains('hidden'), true, 'HUD Perf button hidden by default');
  assertEqual(domMap['btn-pause-testcases'].classList.contains('hidden'), true, 'Pause Test Cases button hidden by default');

  // Press F8 -> reveals Debug button & debug controls
  mockWin.dispatchKey('F8');
  assertEqual(debugMenu.debugEnabled, true, 'F8 enables debug mode');
  assertEqual(domMap['btn-open-debug-menu'].classList.contains('hidden'), false, 'Debug main menu button visible after F8');
  assertEqual(domMap['btn-perf-toggle'].classList.contains('hidden'), false, 'HUD Perf button visible after F8');
  assertEqual(domMap['btn-pause-testcases'].classList.contains('hidden'), false, 'Pause Test Cases button visible after F8');

  // Click Debug button -> opens Debug submenu modal
  domMap['btn-open-debug-menu'].click();
  assertEqual(overlaysHidden, 1, 'hides title/overlays when opening Debug submenu');
  assertEqual(domMap['debug-menu-modal'].classList.contains('hidden'), false, 'Debug submenu opens');

  // Toggle Perf from Debug submenu
  domMap['btn-debug-perf'].click();
  assertEqual(mockPerf.visible, true, 'Perf button toggles Performance Profiler on');
  assertEqual(domMap['debug-perf-status'].textContent, 'On', 'Perf status badge updates to On');

  // Open AI-vs-AI Simulator directly from Debug submenu
  domMap['btn-open-aisim'].click();
  assertEqual(openedTestCases.length, 1);
  assertEqual(openedTestCases[0].target, 'debug');
  assertEqual(openedTestCases[0].tab, 'aisim');

  // Press F8 again -> hides Debug mode, closes open debug modals & perf overlay, returns to title
  mockWin.dispatchKey('F8');
  assertEqual(debugMenu.debugEnabled, false, 'second F8 disables debug mode');
  assertEqual(domMap['btn-open-debug-menu'].classList.contains('hidden'), true, 'Debug main menu button hidden again');
  assertEqual(mockTestCases.els.modal.classList.contains('hidden'), true, 'open debug TestCases modal closed on F8 hide');
  assertEqual(mockPerf.visible, false, 'Performance Profiler hidden on F8 hide');
  assert(titleShown >= 1, 'returns to Title Menu when hiding Debug mode while in a debug modal');

  debugMenu.destroy();

  // Verify index.html markup & global .hidden CSS rule when `read` is available in JSC
  if (typeof read === 'function') {
    const html = read('index.html');
    assert(html.includes('id="btn-open-debug-menu" class="secondary-btn debug-open-btn main-menu-btn hidden" hidden'), 'Main menu Debug button is hidden by default in index.html');
    assert(html.includes('id="debug-menu-modal" class="modal-backdrop hidden" hidden'), 'Debug submenu modal exists and is hidden by default');
    assert(html.includes('id="btn-open-aisim"'), 'Debug submenu exposes Headless AI-vs-AI Simulator');
    assert(html.includes('id="btn-debug-perf"'), 'Debug submenu exposes Performance Profiler Overlay');

    const baseCss = read('styles/base.css');
    assert(/\.hidden\s*\{[^}]*display\s*:\s*none\s*!important/.test(baseCss), 'styles/base.css defines global .hidden { display: none !important; }');
  }
});

test('teams have no stored human/CPU default and controllers are strictly per-match', () => {
  const teams = teamStore.getAllTeams();
  assert(teams.length >= 2, 'default teams loaded');
  for (const t of teams) {
    assertEqual(t.type, undefined, `team ${t.id} should not store a human/cpu type`);
    assertEqual(t.aiSkill, undefined, `team ${t.id} should not store a default aiSkill`);
  }

  assertEqual(
    SLOT_CONTROL_OPTIONS.some((o) => o.id === 'team'),
    false,
    'SLOT_CONTROL_OPTIONS must not offer a Team Default option'
  );
  assertEqual(DEFAULT_MATCH_RULES.teamAControl, DEFAULT_SLOT_CONTROLS.teamA);
  assertEqual(DEFAULT_MATCH_RULES.teamBControl, DEFAULT_SLOT_CONTROLS.teamB);

  const normalized = normalizeMatchRules({ teamAControl: 'team', teamBControl: 'team' });
  assertEqual(normalized.teamAControl, 'human');
  assertEqual(normalized.teamBControl, 'cpu_medium');

  if (typeof read === 'function') {
    const html = read('index.html');
    assertEqual(html.includes('id="tm-type-group"'), false, 'Team Manager removes Control Type selector');
    assertEqual(html.includes('id="tm-skill-row"'), false, 'Team Manager removes AI Skill selector');
  }
});

test('applyPaperThicknessRim brightens upper-left cut edges and shades lower-right edges cleanly', () => {
  const w = 8;
  const h = 8;
  const data = new Uint8ClampedArray(w * h * 4);
  // Paint a solid 4x4 square in the center (x=2..5, y=2..5) with mid-tone brown (120, 90, 70, 255)
  for (let y = 2; y <= 5; y++) {
    for (let x = 2; x <= 5; x++) {
      const o = (y * w + x) * 4;
      data[o] = 120;
      data[o + 1] = 90;
      data[o + 2] = 70;
      data[o + 3] = 255;
    }
  }
  applyPaperThicknessRim(data, w, h);

  const topLeftR = data[(2 * w + 2) * 4];
  const centerR = data[(3 * w + 3) * 4];
  const botRightR = data[(5 * w + 5) * 4];
  const airA = data[(0 * w + 0) * 4 + 3];

  assert(topLeftR > centerR, `upper-left cut edge (${topLeftR}) should catch warm key highlight over interior (${centerR})`);
  assert(botRightR < centerR, `lower-right cut edge (${botRightR}) should darken slightly below interior (${centerR})`);
  assertEqual(centerR, 120, 'interior pixels remain untouched');
  assertEqual(airA, 0, 'transparent pixels remain completely transparent');
});

test('sceneLightingTint softens midground scenery and lights Scraps dynamically with day/night and nearby lamps', () => {
  const bgDay = computeBackgroundPropTint({ themeId: 'meadow', terrainTintHex: 0xffffff });
  assert(((bgDay >> 16) & 0xff) < 245, 'midground scenery props are softly desaturated below pure white');

  const dayTint = computeCharacterSceneTint({
    terrainTintHex: 0xffffff,
    x: 400,
    y: 500,
    nightWeight: 0,
    goldenWeight: 0,
  });
  assertEqual(dayTint, 0xffffff, 'bright daytime leaves Scrap tint crisp white');

  const nightDark = computeCharacterSceneTint({
    terrainTintHex: 0x8ea0c7,
    x: 400,
    y: 500,
    nightWeight: 1,
    lights: [{ x: 1400, y: 500, lightX: 1400, lightY: 450, radius: 320, color: [1, 0.85, 0.5], destroyed: false }],
    lightsExtinguished: false,
  });
  const nightLit = computeCharacterSceneTint({
    terrainTintHex: 0x8ea0c7,
    x: 400,
    y: 500,
    nightWeight: 1,
    lights: [{ x: 420, y: 500, lightX: 420, lightY: 455, radius: 340, color: [1, 0.85, 0.5], destroyed: false }],
    lightsExtinguished: false,
  });
  const darkR = (nightDark >> 16) & 0xff;
  const litR = (nightLit >> 16) & 0xff;
  assert(darkR > 0x8e, 'unlit night Scrap stays brighter than raw terrain tint for figure-ground clarity');
  assert(litR > darkR + 25, `nearby streetlamp visibly warms & brightens Scrap (${litR} vs ${darkR})`);

  const blastLit = computeCharacterSceneTint({
    terrainTintHex: 0x8ea0c7,
    x: 400,
    y: 500,
    nightWeight: 1,
    flashBoost: 0.9,
  });
  assert(((blastLit >> 16) & 0xff) > darkR + 40, 'nearby explosion flash adds warm bounce light');
});

test('Phase 2 biome Hero Landmarks are registered in manifest and authored as valid SVGs', () => {
  if (typeof read !== 'function') return;
  const manifest = JSON.parse(read('assets/manifest.json'));
  const terrain = manifest.field?.terrain || {};
  const expected = [
    'landmark_windmill',
    'landmark_alpine_chalet',
    'landmark_lighthouse',
    'landmark_brick_arch',
    'landmark_greenhouse',
  ];
  for (const key of expected) {
    const urls = terrain[key];
    assert(Array.isArray(urls) && urls.length >= 1, `manifest exposes terrain landmark ${key}`);
    for (const url of urls) {
      const svg = read(url);
      assert(svg.includes('<svg') && svg.includes('</svg>'), `${url} is a valid SVG file`);
      assert(svg.includes('linearGradient'), `${url} uses studio cardstock gradient shading`);
    }
  }
  assertEqual(terrain.landmark_windmill.length, 2, 'windmill landmark has 2 rotating sail frames');
});

test('Phase 3 CharacterRig toggles diegetic low-HP masking-tape wear and reactive flinch cleanly', () => {
  withMockCharacterAssets(() => {
    const scene = createMockTransformScene();
    const rig = new CharacterRig(scene, {
      species: 'kangaroo',
      teamId: 'teamA',
      accessories: { hat: 'none', outfit: 'none', neckwear: 'none', extra: 'none' },
    });

    assert(rig.liftShadow !== null, 'CharacterRig builds paper-lift diorama shadow behind silhouette');
    assert(rig.wearTapeSprite !== null, 'CharacterRig creates diegetic low-HP masking-tape wear sprite');
    assertEqual(rig.wearTapeSprite.visible, false, 'masking-tape wear is hidden at full health');

    rig.setHealthRatio(0.35);
    assertEqual(rig.wearTapeSprite.visible, true, 'masking-tape wear appears when HP <= 40%');

    rig.setHealthRatio(0.85);
    assertEqual(rig.wearTapeSprite.visible, false, 'masking-tape wear hides again when healed above 40%');

    rig.triggerFlinch(0.4);
    assert(rig.flinchTimer >= 0.39, 'triggerFlinch arms reactive nearby-blast flinch timer');
  });
});

test('Draftsman protractor aim instrument clears Scrap silhouette, hides when holstered, and slides on charge', () => {
  const idle = computeDraftsmanAimMetrics({
    weaponKind: 'rocket',
    weaponVisible: true,
    holsterBlend: 1,
    isCharging: false,
    camZoom: 1,
  });
  assertEqual(idle.visible, true, 'protractor is visible when idle with weapon drawn');
  assert(idle.arcRadius >= 54, `protractor arc clears Scrap silhouette cleanly (got ${idle.arcRadius})`);
  assertEqual(idle.pointerBaseR, idle.arcRadius, 'idle pointer rests on protractor rim');

  const stowed = computeDraftsmanAimMetrics({
    weaponKind: 'rocket',
    weaponVisible: true,
    holsterBlend: 0,
    isCharging: false,
  });
  assertEqual(stowed.visible, false, 'protractor hides cleanly while Scrap walks with weapon stowed');

  const retreat = computeDraftsmanAimMetrics({
    weaponKind: 'rocket',
    weaponVisible: false,
    holsterBlend: 1,
    isCharging: false,
  });
  assertEqual(retreat.visible, false, 'protractor hides cleanly during RETREAT / FIRING');

  const halfCharge = computeDraftsmanAimMetrics({
    weaponKind: 'rocket',
    weaponVisible: true,
    holsterBlend: 1,
    isCharging: true,
    chargeRatio: 0.5,
  });
  const fullCharge = computeDraftsmanAimMetrics({
    weaponKind: 'rocket',
    weaponVisible: true,
    holsterBlend: 1,
    isCharging: true,
    chargeRatio: 1.0,
  });
  assert(halfCharge.pointerBaseR > idle.arcRadius, 'charging slides pointer outward past protractor rim');
  assert(fullCharge.pointerBaseR > halfCharge.pointerBaseR, 'higher charge slides pointer further along gauge');

  const zoomedIn = computeDraftsmanAimMetrics({ weaponKind: 'rocket', camZoom: 2.5 });
  assert(zoomedIn.strokeScale < idle.strokeScale, 'zooming in thins strokeScale to stay crisp');
});

test('computeMipmapCanvasLayout packs non-POT sprites into power-of-two mipmap canvases cleanly', () => {
  assertEqual(nextPowerOfTwo(1), 2);
  assertEqual(nextPowerOfTwo(64), 64);
  assertEqual(nextPowerOfTwo(65), 128);
  assertEqual(nextPowerOfTwo(154), 256);

  const exactPot = computeMipmapCanvasLayout(128, 64);
  assertEqual(exactPot.padded, false, 'exact power-of-two texture requires no padding');
  assertEqual(exactPot.pow2W, 128);
  assertEqual(exactPot.pow2H, 64);

  const nonPot = computeMipmapCanvasLayout(152, 100);
  assertEqual(nonPot.padded, true, 'non-POT SVG sprite gets power-of-two mipmap container');
  assertEqual(nonPot.pow2W, 256);
  assertEqual(nonPot.pow2H, 128);
  assertEqual(nonPot.padX, 1, '1px transparent gutter prevents WebGL REPEAT wrap bleed');
  assertEqual(nonPot.padY, 1);
  assertEqual(nonPot.origW, 152, 'original __BASE frame width stays untouched');
  assertEqual(nonPot.origH, 100, 'original __BASE frame height stays untouched');
});

test('computeTerrainZoomCachePlan activates HD vector terrain on zoom, reuses overscan, and caps VRAM', () => {
  const normal = computeTerrainZoomCachePlan({
    camZoom: 1.0,
    viewRect: { x: 200, y: 100, width: 1280, height: 720 },
    worldW: 1920,
    worldH: 1080,
    terrainVersion: 1,
  });
  assertEqual(normal.active, false, 'HD zoom overlay stays inactive at normal 1x zoom');

  const zoomed = computeTerrainZoomCachePlan({
    camZoom: 4.0,
    viewRect: { x: 600, y: 300, width: 320, height: 180 },
    worldW: 1920,
    worldH: 1080,
    terrainVersion: 1,
  });
  assertEqual(zoomed.active, true, 'HD zoom overlay activates cleanly at 4x zoom');
  assertEqual(zoomed.needsRedraw, true, 'initial zoomed frame triggers vector rasterization');
  assert(zoomed.hdScale >= 2.5, `zoomed terrain scales up cleanly (got ${zoomed.hdScale})`);
  assert(zoomed.texW <= 1600 && zoomed.texH <= 960, 'HD texture stays bounded within VRAM cap');
  assertNear(zoomed.scaleX * zoomed.worldSpanW, zoomed.texW, 1e-6, 'exact horizontal world-to-canvas mapping prevents position drift');
  assertNear(zoomed.scaleY * zoomed.worldSpanH, zoomed.texH, 1e-6, 'exact vertical world-to-canvas mapping prevents position drift');

  // Wide viewport at modest zoom that cannot reach >= 1.15x inside VRAM cap stays on 1x tiles (zero squish!)
  const wideModest = computeTerrainZoomCachePlan({
    camZoom: 1.3,
    viewRect: { x: 0, y: 0, width: 1500, height: 900 },
    worldW: 1920,
    worldH: 1080,
    terrainVersion: 1,
    maxTexW: 1600,
    maxTexH: 960,
  });
  assertEqual(wideModest.active, false, 'falls back cleanly to 1x tiles instead of squishing when view exceeds VRAM cap');

  // Small camera pan inside overscan margin reuses cached texture at zero redraw cost!
  const smallPan = computeTerrainZoomCachePlan({
    camZoom: 4.05,
    viewRect: { x: 612, y: 308, width: 320, height: 180 },
    worldW: 1920,
    worldH: 1080,
    terrainVersion: 1,
    cachedPlan: zoomed,
  });
  assertEqual(smallPan.active, true);
  assertEqual(smallPan.needsRedraw, false, 'small pan inside overscan reuses cached HD vector texture');

  // Crater carving bumps terrainVersion -> forces immediate crisp vector redraw!
  const afterCrater = computeTerrainZoomCachePlan({
    camZoom: 4.05,
    viewRect: { x: 612, y: 308, width: 320, height: 180 },
    worldW: 1920,
    worldH: 1080,
    terrainVersion: 2,
    cachedPlan: zoomed,
  });
  assertEqual(afterCrater.needsRedraw, true, 'terrain crater update invalidates and redraws HD cache');

  // Large zoom-in jump (> 12%) triggers fresh higher-density vector sampling
  const deepZoom = computeTerrainZoomCachePlan({
    camZoom: 8.5,
    viewRect: { x: 680, y: 350, width: 150, height: 85 },
    worldW: 1920,
    worldH: 1080,
    terrainVersion: 2,
    cachedPlan: afterCrater,
  });
  assertEqual(deepZoom.needsRedraw, true, 'deep zoom triggers higher-density vector redraw');
  assert(deepZoom.hdScale >= 6.0, `8.5x zoom renders at high vector density (got ${deepZoom.hdScale})`);
});

// Standalone execution when invoked directly via `jsc -m tests/gameplaySystems.test.mjs`
if (!globalThis.__SCRAPS_BATCH_TEST_RUN__) {
  const res = suite.run();
  if (res.failed > 0) {
    throw new Error(`${res.suiteName}: ${res.failed} test(s) failed`);
  }
}
