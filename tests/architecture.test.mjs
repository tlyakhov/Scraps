'use strict';

/**
 * Unit Tests for Refactored Architecture Foundations:
 *  - Centralized persistence adapter (`src/storage/storageAdapter.js`)
 *  - Split pure data catalogs (`src/data/*`)
 *  - Synchronous typed `EventBus` & `SIM_EVENTS` (`src/ecs/eventBus.js`)
 *  - Lightweight Hybrid `EcsWorld` & `COMPONENT` (`src/ecs/world.js`)
 *  - Unified Phaser-free `MatchSimulation` (`src/sim/MatchSimulation.js`)
 *  - Pure `MatchSummaryBuilder` (`src/modes/MatchSummaryBuilder.js`)
 *  - Event-driven `BattleAudioReactor` (`src/audio/battleAudioReactor.js`)
 */

import { createSuite, assert, assertEqual, assertNear } from './testHarness.mjs';
import {
  readJsonStorage,
  writeJsonStorage,
  removeStorageKey,
  readJsonWithMigration,
  clearMemoryStorage,
} from '../src/storage/storageAdapter.js';
import { EventBus, SIM_EVENTS } from '../src/ecs/eventBus.js';
import { EcsWorld, COMPONENT } from '../src/ecs/world.js';
import {
  MatchSimulation,
  formatTurnEndDamageNotice,
  evaluateTeamSurvival,
} from '../src/sim/MatchSimulation.js';
import { CharacterEntity } from '../src/sim/CharacterEntity.js';
import { HeadlessCharacter } from '../src/sim/HeadlessCharacter.js';
import { BATTLE_PHASE } from '../src/game/constants.js';
import {
  createEmptyTeamLog,
  createMatchTelemetry,
  buildMatchSummary,
} from '../src/modes/MatchSummaryBuilder.js';
import { BattleAudioReactor } from '../src/audio/battleAudioReactor.js';
import { TerrainPhysics } from '../src/game/terrainPhysics.js';
import { PhysicsWorld } from '../src/physics/index.js';
import { DAMAGE_CAUSE } from '../src/data/physicsConstants.js';
import { ACCESSORY_CATALOG, getDefaultAccessories, sanitizeAccessories } from '../src/data/accessoriesCatalog.js';
import { SHARED_WEAPONS, UTILITY_WEAPONS } from '../src/data/weaponsCatalog.js';
import { ALL_SPECIES_IDS, getWeaponsForSpecies } from '../src/data/speciesCatalog.js';
import { MAP_THEMES } from '../src/data/themesCatalog.js';

export function buildArchitectureSuite() {
  const runner = createSuite('Architecture Foundations');

  // --- Centralized Storage Adapter ---
  runner.test('storageAdapter reads, writes, and removes JSON payloads via fallback store', () => {
    clearMemoryStorage();
    assertEqual(readJsonStorage('test_key_a', { ok: false }).ok, false, 'returns fallback when missing');
    assert(writeJsonStorage('test_key_a', { score: 42, tags: ['paper'] }), 'writeJsonStorage succeeds');
    const loaded = readJsonStorage('test_key_a', null);
    assertEqual(loaded.score, 42, 'reads written numeric field');
    assertEqual(loaded.tags[0], 'paper', 'reads written array element');
    removeStorageKey('test_key_a');
    assertEqual(readJsonStorage('test_key_a', 'gone'), 'gone', 'returns fallback after delete');
  });

  runner.test('storageAdapter readJsonWithMigration promotes legacy key to primary key', () => {
    clearMemoryStorage();
    writeJsonStorage('legacy_store_v1', { level: 7 });
    const migrated = readJsonWithMigration('new_store_v2', {
      legacyKeys: ['legacy_store_v1'],
      fallback: { level: 0 },
    });
    assertEqual(migrated.level, 7, 'reads payload from legacy key');
    const persisted = readJsonStorage('new_store_v2', null);
    assertEqual(persisted.level, 7, 'copies migrated payload into primary key');
  });

  // --- Split Pure Data Catalogs ---
  runner.test('Split data catalogs expose species, weapons, themes, and accessories without art imports', () => {
    assertEqual(ALL_SPECIES_IDS.length, 10, '10 playable species defined');
    assert(Object.keys(MAP_THEMES).length >= 3, 'map themes catalog populated');
    assert(SHARED_WEAPONS.length === 3 && UTILITY_WEAPONS.length === 3, 'weapons catalog defines 3 shared and 3 utility weapons');
    const weapons = getWeaponsForSpecies('capybara');
    assertEqual(weapons.length, 9, 'species catalog yields 9 weapons');
    const defAcc = getDefaultAccessories('fox');
    assert(defAcc && typeof defAcc.hat === 'string', 'default accessories resolved cleanly');
    assert(ACCESSORY_CATALOG.hat.length > 0, 'hat accessory choices populated');
    assertEqual(sanitizeAccessories({ hat: 'bogus_hat' }, 'fox').hat, defAcc.hat, 'sanitizes invalid hat to default');
  });

  // --- EventBus ---
  runner.test('EventBus delivers payloads synchronously and supports unsubscribe closures', () => {
    const bus = new EventBus();
    const received = [];
    const unsub = bus.on(SIM_EVENTS.EXPLOSION, (p) => received.push(p.x));
    assertEqual(bus.emit(SIM_EVENTS.EXPLOSION, { x: 120 }), 1, 'invokes 1 listener');
    unsub();
    assertEqual(bus.emit(SIM_EVENTS.EXPLOSION, { x: 240 }), 0, 'unsubscribed listener not invoked');
    assertEqual(received.length, 1, 'only first payload received');
    assertEqual(received[0], 120, 'payload value matches');
  });

  runner.test('EventBus once() fires a single time and handles re-entrant unsubscription safely', () => {
    const bus = new EventBus();
    let count = 0;
    bus.once(SIM_EVENTS.TURN_STARTED, () => {
      count += 1;
    });
    bus.emit(SIM_EVENTS.TURN_STARTED, {});
    bus.emit(SIM_EVENTS.TURN_STARTED, {});
    assertEqual(count, 1, 'once listener fired exactly once');
    assertEqual(bus.listenerCount(), 0, 'no dangling listeners remain');
  });

  // --- Hybrid EcsWorld ---
  runner.test('EcsWorld creates entities, manages components, and intersects multi-component queries', () => {
    const world = new EcsWorld();
    const e1 = world.createEntity('rocket');
    const e2 = world.createEntity('mine');
    const e3 = world.createEntity('rock');

    world.addComponent(e1, COMPONENT.TRANSFORM, { x: 10, y: 20 });
    world.addComponent(e1, COMPONENT.PROJECTILE, { kind: 'rocket' });
    world.addComponent(e2, COMPONENT.TRANSFORM, { x: 30, y: 40 });
    world.addComponent(e2, COMPONENT.MINE, { armed: true });
    world.addComponent(e3, COMPONENT.TRANSFORM, { x: 50, y: 60 });

    assertEqual(world.entityCount, 3, 'tracks 3 live entities');
    assertEqual(world.query(COMPONENT.TRANSFORM).length, 3, 'all 3 have transform');
    const rockets = world.query(COMPONENT.TRANSFORM, COMPONENT.PROJECTILE);
    assertEqual(rockets.length, 1, 'intersection finds only rocket entity');
    assertEqual(rockets[0], e1, 'returns matching entity ID');

    world.destroyEntity(e1);
    assert(!world.hasEntity(e1), 'destroyed entity is removed');
    assertEqual(world.query(COMPONENT.PROJECTILE).length, 0, 'components purged on destroyEntity');
  });

  runner.test('EcsWorld runs registered systems in ascending priority order', () => {
    const world = new EcsWorld();
    const order = [];
    world.addSystem('render_sync', () => order.push('render'), 30);
    world.addSystem('physics', () => order.push('physics'), 10);
    world.addSystem('weapons', () => order.push('weapons'), 20);
    world.runSystems(1 / 60, {});
    assertEqual(order.join(','), 'physics,weapons,render', 'systems execute in priority order');
    world.removeSystem('weapons');
    order.length = 0;
    world.runSystems(1 / 60, {});
    assertEqual(order.join(','), 'physics,render', 'removed system is skipped');
  });

  // --- Unified MatchSimulation ---
  runner.test('MatchSimulation.createExplosion carves terrain, damages nearby Scraps, and emits events', () => {
    const terrain = new TerrainPhysics(800, 600, 1234, { waterY: 540, layout: 'flat_cliff' });
    const surfY = terrain.findTopGroundY(300);
    const physicsWorld = new PhysicsWorld({ terrain, waterY: 540, gravity: 780 });

    const hits = [];
    const mockCharacter = {
      id: 's1',
      name: 'Capy',
      teamId: 'teamA',
      alive: true,
      x: 300,
      y: surfY,
      centerX: 300,
      centerY: surfY - 16,
      applyDamage(dmg, impX, impY, hitSource) {
        hits.push({ dmg, impX, impY, hitSource });
      },
    };

    const host = {
      terrainPhysics: terrain,
      physicsWorld,
      characters: [mockCharacter],
      rules: { craterScale: 1, knockbackScale: 1 },
    };
    const sim = new MatchSimulation(host);
    const emitted = [];
    sim.events.on(SIM_EVENTS.TERRAIN_CARVED, (e) => emitted.push(['carve', e.r]));
    sim.events.on(SIM_EVENTS.EXPLOSION, (e) => emitted.push(['blast', e.hitCount]));

    const res = sim.createExplosion(300, surfY - 6, {
      damage: 45,
      blastRadius: 65,
      craterRadius: 34,
      knockback: 360,
      upwardBias: 140,
      hitSource: { attackerTeamId: 'teamB', weaponId: 'rocket' },
    });

    assert(res.hits.length === 1, 'hits nearby Scrap');
    assert(hits[0].dmg >= 25, 'deals meaningful blast damage near center');
    assert(hits[0].impY < 0, 'applies upward knockback loft');
    assert(!terrain.isSolid(300, surfY + 4), 'carved crater removes solid ground');
    assertEqual(emitted.length, 2, 'emits TERRAIN_CARVED and EXPLOSION events');
    assertEqual(emitted[0][0], 'carve', 'emits TERRAIN_CARVED first');
    assertEqual(emitted[1][0], 'blast', 'emits EXPLOSION second');
  });

  runner.test('formatTurnEndDamageNotice produces structured kicker/message for each damage cause', () => {
    const character = { name: 'Pip' };
    const fall = formatTurnEndDamageNotice(character, 14, { cause: DAMAGE_CAUSE.FALL }, false);
    assert(fall.kicker.includes('FALL DAMAGE'), 'fall kicker mentions fall damage');
    assert(fall.kicker.includes('TURN ENDED'), 'playing phase uses TURN ENDED');

    const mine = formatTurnEndDamageNotice(character, 35, { cause: DAMAGE_CAUSE.MINE }, true);
    assert(mine.kicker.includes('RETREAT ENDED'), 'retreat phase uses RETREAT ENDED');
    assert(mine.message.includes('35'), 'mine message includes damage amount');
  });

  runner.test('evaluateTeamSurvival detects ongoing matches, sole survivors, and draws', () => {
    const slots = ['teamA', 'teamB'];
    const ongoing = evaluateTeamSurvival(
      [{ teamId: 'teamA', alive: true }, { teamId: 'teamB', alive: true }],
      slots
    );
    assertEqual(ongoing.isGameOver, false, '2 alive teams means ongoing');

    const winA = evaluateTeamSurvival(
      [{ teamId: 'teamA', alive: true }, { teamId: 'teamB', alive: false }],
      slots
    );
    assertEqual(winA.isGameOver, true, '1 alive team ends match');
    assertEqual(winA.winnerSlot, 'teamA', 'identifies winning slot');

    const draw = evaluateTeamSurvival(
      [{ teamId: 'teamA', alive: false }, { teamId: 'teamB', alive: false }],
      slots
    );
    assertEqual(draw.isDraw, true, '0 alive teams is a draw');
    assertEqual(draw.winnerSlot, null, 'draw has null winnerSlot');
  });

  // --- MatchSummaryBuilder ---
  runner.test('MatchSummaryBuilder computes accuracy, MVP Scrap, deadliest weapon, and outcome cleanly', () => {
    const tel = createMatchTelemetry({ modeLabel: 'Standard Deathmatch', startTimeMs: 1000 });
    tel.totalShots = 5;
    tel.totalDamage = 115;
    tel.weaponDamage = { rocket: 70, slingshot: 45 };
    tel.biggestHit = { amount: 46, attackerName: 'Mochi', victimName: 'Bramble', weaponId: 'rocket' };
    tel.characterStats = {
      s1: { id: 's1', name: 'Mochi', teamId: 'teamA', species: 'capybara', damageDealt: 80, kills: 2 },
      s2: { id: 's2', name: 'Bramble', teamId: 'teamB', species: 'fox', damageDealt: 35, kills: 0 },
    };

    const logA = { ...createEmptyTeamLog(), damage: 80, totalKills: 2, shotsFired: 4, shotsHit: 3, weaponKills: { rocket: 2 } };
    const logB = { ...createEmptyTeamLog(), damage: 35, totalKills: 0, shotsFired: 1, shotsHit: 1 };

    const summary = buildMatchSummary({
      winnerSlot: 'teamA',
      slots: ['teamA', 'teamB'],
      slotConfigsSnapshot: {
        teamA: { name: 'Paper Pals', isAI: false },
        teamB: { name: 'CPU Fold', isAI: true },
      },
      matchLogSnapshot: { teamA: logA, teamB: logB },
      characters: [
        { teamId: 'teamA', alive: true, hp: 72 },
        { teamId: 'teamB', alive: false, hp: 0 },
      ],
      initialTeamCounts: { teamA: 1, teamB: 1 },
      matchTelemetry: tel,
      matchStats: { turns: 6, themeName: 'Meadow' },
      nowMs: 61000,
    });

    assertEqual(summary.durationSec, 60, 'computes elapsed duration from timestamps');
    assertEqual(summary.playerOutcome, 'victory', 'human winner yields victory outcome');
    assertEqual(summary.teamRows[0].accuracyPct, 75, 'computes 3/4 = 75% accuracy');
    assertEqual(summary.highlights.mvpCharacter.name, 'Mochi', 'picks highest-damage Scrap as MVP');
    assertEqual(summary.highlights.deadliestWeapon.id, 'rocket', 'picks highest-KO weapon');
    assertNear(summary.totalDamage, 115, 0.01, 'reports total damage');
  });

  // --- BattleAudioReactor ---
  runner.test('BattleAudioReactor subscribes to SIM_EVENTS and unsubscribes cleanly on destroy()', () => {
    const bus = new EventBus();
    const reactor = new BattleAudioReactor(bus);
    assert(bus.listenerCount() >= 4, 'registers audio event subscriptions');
    reactor.destroy();
    assertEqual(bus.listenerCount(), 0, 'destroy() removes all audio subscriptions');
  });

  // --- Unified ScrapEntity & HeadlessScrap ---
  runner.test('HeadlessScrap inherits all core simulation methods directly from unified ScrapEntity', () => {
    const mockSim = { rules: {}, simTime: 0, telemetry: { ragdollTriggers: 0 }, characters: [] };
    const hs = new HeadlessCharacter(mockSim, {
      id: 'u1',
      teamId: 'teamA',
      species: 'kangaroo',
      x: 400,
      y: 300,
    });
    assert(hs instanceof CharacterEntity, 'HeadlessScrap extends ScrapEntity');
    assertEqual(HeadlessCharacter.prototype.walk, CharacterEntity.prototype.walk, 'shares walk() implementation');
    assertEqual(HeadlessCharacter.prototype.jump, CharacterEntity.prototype.jump, 'shares jump() implementation');
    assertEqual(HeadlessCharacter.prototype.applyDamage, CharacterEntity.prototype.applyDamage, 'shares applyDamage()');
    assertEqual(HeadlessCharacter.prototype.stepSimulation, CharacterEntity.prototype.stepSimulation, 'shares stepSimulation()');
    assertEqual(HeadlessCharacter.prototype.enterRagdoll, CharacterEntity.prototype.enterRagdoll, 'shares enterRagdoll()');
    assertEqual(HeadlessCharacter.prototype.exitRagdoll, CharacterEntity.prototype.exitRagdoll, 'shares exitRagdoll()');
  });

  // --- Unified MatchSimulation Turn State Machine ---
  runner.test('MatchSimulation drives full TURN_INTRO -> PLAYING -> FIRING -> RETREAT -> SETTLING cycle', () => {
    const characterA = {
      id: 'a0',
      teamId: 'teamA',
      alive: true,
      isAI: false,
      isCharging: false,
      chargeRatio: 0,
      ensureValidWeapon() {},
      consumeSelectedAmmo() {},
      setWeaponVisible() {},
      isSettled: () => true,
    };
    const characterB = { ...characterA, id: 'b0', teamId: 'teamB' };
    let hasProj = true;
    let nextTurns = 0;

    const host = {
      phase: BATTLE_PHASE.TURN_INTRO,
      matchRunning: true,
      introTimer: 0.2,
      turnTimer: 10,
      retreatDuration: 3.0,
      retreatTimer: 0,
      settleTimer: 0,
      shotsRemainingThisTurn: 1,
      _multiShotActive: false,
      _resumePlayingAfterShot: false,
      _allowRetreatAfterShot: false,
      _turnEndedByDamage: false,
      activeCharacter: characterA,
      characters: [characterA, characterB],
      weapons: { hasActiveProjectiles: () => hasProj },
      ai: { startTurn() {}, update() {}, cancel() {}, startRetreat() {}, updateRetreat() {} },
      _beginNextTurn() {
        nextTurns += 1;
      },
    };
    const sim = new MatchSimulation(host);

    // 1. Actor rotation
    const teamTurnIndex = { teamA: -1, teamB: -1 };
    const pick1 = sim.selectNextTurnActor({
      activeSlotIds: ['teamA', 'teamB'],
      currentTeamId: null,
      teamTurnIndex,
      characters: host.characters,
      initialTeamCounts: { teamA: 1, teamB: 1 },
    });
    assertEqual(pick1.gameOver, false);
    assertEqual(pick1.nextTeamId, 'teamA');
    assertEqual(pick1.nextCharacter, characterA);

    // 2. TURN_INTRO -> PLAYING
    sim.stepTurnStateMachine(0.25);
    assertEqual(host.phase, BATTLE_PHASE.PLAYING, 'transitions TURN_INTRO -> PLAYING');

    // 3. Fire standard weapon -> enters RETREAT immediately while projectiles fly
    sim.resolveWeaponShot({ id: 'rocket', kind: 'rocket' }, { fired: true, allowRetreat: true });
    assertEqual(host.phase, BATTLE_PHASE.RETREAT, 'standard weapon enters RETREAT immediately on fire');
    assertNear(host.retreatTimer, 3.0, 0.001, 'sets retreatTimer immediately from retreatDuration');

    // 4. Grappling Hook exception: waits in FIRING until grapple completes, then enters RETREAT
    host.phase = BATTLE_PHASE.PLAYING;
    sim.resolveWeaponShot(
      { id: 'grappling_hook', kind: 'grapple' },
      { fired: true, allowRetreat: true, asyncAction: true }
    );
    assertEqual(host.phase, BATTLE_PHASE.FIRING, 'grappling hook stays in FIRING while swinging');
    hasProj = false;
    sim.stepTurnStateMachine(0.05);
    assertEqual(host.phase, BATTLE_PHASE.RETREAT, 'grappling hook transitions FIRING -> RETREAT after completion');
    assertNear(host.retreatTimer, 3.0, 0.001, 'sets retreatTimer after grapple completes');

    // 5. Active Scrap takes damage during RETREAT -> immediately interrupts to SETTLING
    const dmgRes = sim.interruptActiveTurnOnDamage(characterA);
    assertEqual(dmgRes.interrupted, true, 'damage interrupts active retreat');
    assertEqual(dmgRes.wasRetreat, true, 'reports wasRetreat accurately');
    assertEqual(host.phase, BATTLE_PHASE.SETTLING, 'transitions RETREAT -> SETTLING on damage');

    // 6. Settling timer expires -> calls _beginNextTurn
    sim.stepTurnStateMachine(2.0);
    assertEqual(nextTurns, 1, 'advances cleanly to next turn once settled');
  });

  return runner;
}

export const suite = buildArchitectureSuite();

if (!globalThis.__SCRAPS_BATCH_TEST_RUN__) {
  const { failed } = suite.run();
  if (failed > 0) {
    throw new Error(`${failed} test(s) failed in Architecture Foundations`);
  }
}
