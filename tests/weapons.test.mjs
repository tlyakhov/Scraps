'use strict';

import {
  ALL_SPECIES_IDS,
  SHARED_WEAPONS,
  UTILITY_WEAPONS,
  GRAVITY,
  WORLD_W,
  CTF_CONFIG,
  TURN_CONFIG,
  COMBAT_CONFIG,
  UTILITY_CONFIG,
  getWeaponsForSpecies,
  computeChargeRangeRatio,
  invertChargeRangeRatio,
  computeChargedWeaponSpeed,
  computeBoomerangAccel,
  computeShovelDigSteps,
} from '../src/game/constants.js';
import { WeaponSystem } from '../src/game/projectiles.js';
import { getHeldWeaponTextureKey, getWeaponIconSvg } from '../src/art/weaponArt.js';
import {
  createSuite,
  assert,
  assertEqual,
  assertNear,
  makeAnalyticTerrain,
  makeHeadlessCharacter,
  makeHeadlessScene,
} from './testHarness.mjs';

export const suite = createSuite('Weapons & Projectiles');
const { test } = suite;

function stepWeaponAndPhysics(scene, weapons, steps, dt = 1 / 60) {
  for (let i = 0; i < steps; i++) {
    scene.physicsWorld.stepFixed(dt);
    weapons.stepSimulation(dt, scene.terrainPhysics, scene.wind);
  }
}

// ---- Arsenal Composition & Weapon Art ----

test('Every Scrap species receives exactly 9 weapons (3 shared + 3 unique + 3 utility)', () => {
  for (const sp of ALL_SPECIES_IDS) {
    const list = getWeaponsForSpecies(sp);
    assertEqual(list.length, 9, `${sp} arsenal count`);
    assertEqual(list[0].id, 'rocket', `${sp} slot 1 is rocket`);
    assertEqual(list[1].id, 'grenade', `${sp} slot 2 is grenade`);
    assertEqual(list[2].id, 'slingshot', `${sp} slot 3 is slingshot`);
    assertEqual(list[6].id, 'shovel', `${sp} slot 7 is shovel`);
    assertEqual(list[7].id, 'grappling_hook', `${sp} slot 8 is grappling_hook`);
    assertEqual(list[8].id, 'wood_barrier', `${sp} slot 9 is wood_barrier`);
  }
});

test('Shared offensive weapons have infinite ammo while unique and utility weapons have finite ammo', () => {
  for (const w of SHARED_WEAPONS) {
    assert(w.ammo === Infinity, `Shared weapon ${w.id} has infinite ammo`);
  }
  for (const sp of ALL_SPECIES_IDS) {
    const uniqueAndUtil = getWeaponsForSpecies(sp).slice(3);
    for (const w of uniqueAndUtil) {
      assert(Number.isFinite(w.ammo) && w.ammo >= 1, `${sp}/${w.id} has finite positive ammo`);
    }
  }
});

test('Paper Slingshot is wind-proof, infinite-range, 2-shots-per-turn, just over half Rocket dmg, half Rocket splash', () => {
  const rocket = SHARED_WEAPONS.find((w) => w.id === 'rocket');
  const sling = SHARED_WEAPONS.find((w) => w.id === 'slingshot');
  assert(Boolean(sling), 'Slingshot exists in SHARED_WEAPONS');
  assertEqual(sling.ammo, Infinity, 'Slingshot has infinite ammo');
  assertEqual(sling.windFactor, 0, 'Slingshot unaffected by wind');
  assertEqual(sling.gravityFactor, 0, 'Slingshot has zero gravity for infinite straight-line distance');
  assertEqual(sling.shotsPerTurn, 2, 'Slingshot fires 2 shots per turn');
  assert(
    sling.damage > rocket.damage * 0.5 && sling.damage <= rocket.damage * 0.6,
    `Slingshot damage (${sling.damage}) is just over half Rocket damage (${rocket.damage})`
  );
  assertEqual(
    sling.blastRadius,
    rocket.blastRadius * 0.5,
    `Slingshot splash radius (${sling.blastRadius}) is exactly half Rocket splash radius (${rocket.blastRadius})`
  );

  // Verify zero wind drift & zero gravity drop across 1800px+ under extreme crosswind
  const terrain = makeAnalyticTerrain({ width: 3200, floorY: 700 });
  const character = makeHeadlessCharacter({ x: 300, y: 500, facing: 1, aimAngle: 0 });
  const scene = makeHeadlessScene({ terrain, wind: -280, characters: [character] });
  const weapons = new WeaponSystem(scene);
  character.selectWeaponById('slingshot');

  const res = weapons.fireWeapon(character, 1.0);
  assertEqual(res.fired, true, 'Slingshot fires cleanly');
  assertEqual(res.isMultiShot, true, 'Slingshot triggers 2-shot multi-shot turn');
  const proj = weapons.projectiles[0];
  const startY = proj.y;
  stepWeaponAndPhysics(scene, weapons, 80); // ~1.33s => ~1835px traveled
  assert(proj.alive && proj.x > 2000, `Slingshot traveled > 2000px unimpeded (x=${proj.x.toFixed(1)})`);
  assert(Math.abs(proj.y - startY) < 1.0, `Slingshot maintained exact straight line (dy=${Math.abs(proj.y - startY).toFixed(2)})`);
});

test('All utility weapons end the player turn (keepTurn === false)', () => {
  for (const u of UTILITY_WEAPONS) {
    assertEqual(u.utility, true, `${u.id} utility flag`);
    assertEqual(u.keepTurn, false, `${u.id} ends turn`);
  }
});

test('Every weapon and utility tool applies a real-time per-Scrap cooldown without retreat', () => {
  const checkedKinds = new Set();
  for (const sp of ALL_SPECIES_IDS) {
    const arsenal = getWeaponsForSpecies(sp);
    for (const w of arsenal) {
      if (checkedKinds.has(w.kind)) continue;
      checkedKinds.add(w.kind);

      const character = makeHeadlessCharacter({ species: sp, x: 500, y: 500, aimAngle: -0.35 });
      const scene = makeHeadlessScene({ characters: [character] });
      const weapons = new WeaponSystem(scene);
      character.selectWeaponById(w.id);

      const targetPoint =
        w.kind === 'barrier'
          ? { x: 580, y: 460 }
          : w.kind === 'airstrike'
            ? { x: 800, y: 500 }
            : null;
      const res = weapons.fireWeapon(character, 0.5, targetPoint);
      assertEqual(res.fired, true, `${w.id} (${w.kind}) fired cleanly`);
      assert(res.cooldownSec > 0 && character.fireCooldown > 0, `${w.id} (${w.kind}) applies real-time cooldown`);
      assertEqual(res.allowRetreat, undefined, `${w.id} (${w.kind}) has no legacy retreat phase`);
    }
  }
  assert(
    checkedKinds.has('shovel') &&
      checkedKinds.has('grapple') &&
      checkedKinds.has('barrier') &&
      checkedKinds.has('walker'),
    'Verified all utility tools and walker'
  );
});

test('Every weapon ID resolves to a valid held texture key and non-empty SVG icon', () => {
  for (const sp of ALL_SPECIES_IDS) {
    for (const w of getWeaponsForSpecies(sp)) {
      const texKey = getHeldWeaponTextureKey(w.id);
      const svg = getWeaponIconSvg(w.id);
      assert(typeof texKey === 'string' && texKey.startsWith('held_'), `${w.id} held texture key`);
      assert(typeof svg === 'string' && svg.includes('<svg'), `${w.id} icon SVG`);
    }
  }
});

// ---- Charge Power Curve & Ballistics ----

test('computeChargedWeaponSpeed maps power=0 to minSpeed and power=1 to maxSpeed', () => {
  const rocket = SHARED_WEAPONS[0];
  assertNear(computeChargedWeaponSpeed(rocket, 0), rocket.minSpeed, 1e-6, 'power=0 -> minSpeed');
  assertNear(computeChargedWeaponSpeed(rocket, 1), rocket.maxSpeed, 1e-6, 'power=1 -> maxSpeed');
});

test('computeChargedWeaponSpeed clamps out-of-range and NaN power inputs safely', () => {
  const rocket = SHARED_WEAPONS[0];
  assertNear(computeChargedWeaponSpeed(rocket, -0.5), rocket.minSpeed, 1e-6, 'negative clamped to minSpeed');
  assertNear(computeChargedWeaponSpeed(rocket, 2.4), rocket.maxSpeed, 1e-6, 'above-1 clamped to maxSpeed');
  assertNear(computeChargedWeaponSpeed(rocket, NaN), rocket.minSpeed, 1e-6, 'NaN clamped to minSpeed');
});

test('computeChargedWeaponSpeed is strictly monotonically increasing on [0, 1]', () => {
  const rocket = SHARED_WEAPONS[0];
  let prev = -Infinity;
  for (let i = 0; i <= 20; i++) {
    const s = computeChargedWeaponSpeed(rocket, i / 20);
    assert(s > prev, `Speed increases at p=${i / 20}`);
    prev = s;
  }
});

test('computeChargedWeaponSpeed gives equal ballistic range increments across close, mid, and far charge bands', () => {
  const rocket = SHARED_WEAPONS[0];
  const rangeAt = (p) => {
    const v = computeChargedWeaponSpeed(rocket, p);
    return (v * v) / GRAVITY;
  };
  const r25 = rangeAt(0.25);
  const r50 = rangeAt(0.50);
  const r75 = rangeAt(0.75);
  const r100 = rangeAt(1.00);

  const dMid = r50 - r25;
  const dUpper = r75 - r50;
  const dFar = r100 - r75;
  assertNear(dMid, dUpper, 0.5, 'Mid band (25%->50%) equals upper band (50%->75%) ballistic range');
  assertNear(dUpper, dFar, 0.5, 'Upper band (50%->75%) equals far band (75%->100%) ballistic range');
  assert(dFar / r100 < 0.30, `Top 25% of charge stays linear (${((dFar / r100) * 100).toFixed(1)}% of max range)`);
  assert(r50 / r100 > 0.42 && r50 / r100 < 0.52, `Half charge reaches ~45-50% of max range (got ${((r50 / r100) * 100).toFixed(1)}%)`);
});

test('computeChargeRangeRatio is C1-smooth across quick-tap cushion knots', () => {
  const h = 1e-4;
  for (const knot of [TURN_CONFIG.CHARGE_TAP_THRESHOLD, TURN_CONFIG.CHARGE_TAP_BLEND_END]) {
    const leftSlope = (computeChargeRangeRatio(knot) - computeChargeRangeRatio(knot - h)) / h;
    const rightSlope = (computeChargeRangeRatio(knot + h) - computeChargeRangeRatio(knot)) / h;
    assertNear(leftSlope, rightSlope, 0.02, `Derivative is continuous across knot p=${knot}`);
  }
});

test('invertChargeRangeRatio cleanly inverts computeChargeRangeRatio across [0, 1]', () => {
  for (let i = 0; i <= 50; i++) {
    const p = i / 50;
    const r = computeChargeRangeRatio(p);
    const inv = invertChargeRangeRatio(r);
    assertNear(inv, p, 1e-5, `Inverse round-trip at p=${p}`);
  }
});

test('computeBoomerangAccel opposes launch direction for both right and left shots', () => {
  const accelRight = computeBoomerangAccel(-0.4, 1, 0.8);
  const accelLeft = computeBoomerangAccel(Math.PI + 0.4, -1, 0.8);
  assert(accelRight < 0, 'Rightward boomerang curves back left');
  assert(accelLeft > 0, 'Leftward boomerang curves back right');
});

test('computeBoomerangAccel scales down cleanly at minimum charge', () => {
  const low = Math.abs(computeBoomerangAccel(-0.5, 1, 0));
  const full = Math.abs(computeBoomerangAccel(-0.5, 1, 1));
  assertNear(low, COMBAT_CONFIG.BOOMERANG_RETURN_ACCEL * COMBAT_CONFIG.BOOMERANG_MIN_ACCEL_SCALE, 0.5, 'Min power accel');
  assertNear(full, COMBAT_CONFIG.BOOMERANG_RETURN_ACCEL, 0.5, 'Full power accel');
});

test('All charged offensive weapons exceed half the 2x CTF battlefield width at full power', () => {
  const seen = new Set();
  for (const sp of ALL_SPECIES_IDS) {
    for (const w of getWeaponsForSpecies(sp)) {
      if (seen.has(w.id)) continue;
      seen.add(w.id);
      if (w.utility || w.instantFire || w.targetMap || !Number.isFinite(w.maxSpeed)) continue;
      const g = GRAVITY * (w.gravityFactor ?? 1);
      const maxRange = (w.maxSpeed * w.maxSpeed) / g;
      assert(maxRange > WORLD_W * 0.45, `${w.id} full-power range (${Math.round(maxRange)}px) > 45% of 2x WORLD_W`);
    }
  }
});

// ---- Minimum-Charge Close Explosion & Self-Splash ----

test('Minimum-charge Paper Rocket explodes right beside firing Scrap and damages self', () => {
  const character = makeHeadlessCharacter({ x: 500, y: 500, aimAngle: -0.75 });
  const scene = makeHeadlessScene({ characters: [character] });
  const weapons = new WeaponSystem(scene);
  character.selectWeaponById('rocket');

  const res = weapons.fireWeapon(character, TURN_CONFIG.CHARGE_START_RATIO);
  assert(res.fired === true, 'Rocket fired');
  stepWeaponAndPhysics(scene, weapons, 90);

  assert(scene.explosions.length === 1, 'Rocket detonated');
  const dist = Math.hypot(scene.explosions[0].x - character.x, scene.explosions[0].y - character.centerY);
  assert(dist < 56, `Rocket exploded right beside player (dist=${dist.toFixed(1)}px)`);
  assert(character.hp < 100, `Self-splash damaged firing Scrap (hp=${character.hp})`);
});

test('Minimum-charge Origami Grenade settles and detonates right beside firing Scrap', () => {
  const character = makeHeadlessCharacter({ x: 500, y: 500, aimAngle: -0.75 });
  const scene = makeHeadlessScene({ characters: [character] });
  const weapons = new WeaponSystem(scene);
  character.selectWeaponById('grenade');

  weapons.fireWeapon(character, TURN_CONFIG.CHARGE_START_RATIO);
  stepWeaponAndPhysics(scene, weapons, 240);

  assert(scene.explosions.length === 1, 'Grenade detonated after fuse');
  const dist = Math.hypot(scene.explosions[0].x - character.x, scene.explosions[0].y - character.centerY);
  assert(dist < 56, `Grenade exploded right beside player (dist=${dist.toFixed(1)}px)`);
  assert(character.hp < 100, 'Grenade self-splash damaged firing Scrap');
});

test('Minimum-charge ultra-bouncy Shell Ricochet settles right beside firing Scrap', () => {
  const character = makeHeadlessCharacter({ species: 'armadillo', x: 500, y: 500, aimAngle: -0.75 });
  const scene = makeHeadlessScene({ characters: [character] });
  const weapons = new WeaponSystem(scene);
  character.selectWeaponById('shell_ricochet');

  weapons.fireWeapon(character, TURN_CONFIG.CHARGE_START_RATIO);
  stepWeaponAndPhysics(scene, weapons, 260);

  assert(scene.explosions.length === 1, 'Shell Ricochet detonated');
  const weapon = character.getSelectedWeapon();
  const dist = Math.hypot(scene.explosions[0].x - character.x, scene.explosions[0].y - character.centerY);
  assert(
    dist < weapon.blastRadius + 28,
    `Shell Ricochet exploded within self-splash zone beside player (dist=${dist.toFixed(1)}px)`
  );
});

test('Rocket launch produces both muzzle smoke burst and recoilless exhaust backblast puff', () => {
  const character = makeHeadlessCharacter({ x: 500, y: 500, aimAngle: -0.3 });
  const scene = makeHeadlessScene({ characters: [character] });
  const weapons = new WeaponSystem(scene);
  character.selectWeaponById('rocket');

  weapons.fireWeapon(character, 0.5);
  assert(scene.smokePuffs.length >= 2, `Rocket launcher emits muzzle + backblast puffs (got ${scene.smokePuffs.length})`);
});

// ---- Ammo Consumption & Empty Guards ----

test('Firing a finite-ammo weapon consumes exactly 1 ammo', () => {
  const character = makeHeadlessCharacter({ species: 'capybara', x: 500, y: 500 });
  const scene = makeHeadlessScene({ characters: [character] });
  const weapons = new WeaponSystem(scene);
  character.selectWeaponById('hot_spring');
  const before = character.getSelectedWeapon().ammo;

  weapons.fireWeapon(character, 0.5);
  assertEqual(character.getSelectedWeapon().ammo, before - 1, 'Ammo decremented by 1');
});

test('Firing a weapon with 0 ammo returns fired=false and spawns nothing', () => {
  const character = makeHeadlessCharacter({ species: 'capybara', x: 500, y: 500 });
  const scene = makeHeadlessScene({ characters: [character] });
  const weapons = new WeaponSystem(scene);
  character.selectWeaponById('hot_spring');
  character.getSelectedWeapon().ammo = 0;

  const res = weapons.fireWeapon(character, 0.5);
  assertEqual(res.fired, false, 'Empty weapon refuses to fire');
  assertEqual(weapons.projectiles.length, 0, 'No projectile spawned');
});

// ---- Muzzle Spawn Safety ----

test('_resolveMuzzleSpawn triggers immediateImpact when firing non-bouncing rocket into adjacent wall', () => {
  const terrain = makeAnalyticTerrain({ floorY: 500, wallX: 512, wallWidth: 16 });
  const scene = makeHeadlessScene({ terrain });
  const weapons = new WeaponSystem(scene);

  const muzzle = weapons._resolveMuzzleSpawn(500, 477, 0, 24, false);
  assertEqual(muzzle.immediateImpact, true, 'Non-bouncing shot into close wall flags immediateImpact');
});

test('_resolveMuzzleSpawn pulls bouncing grenade back safely without immediateImpact next to wall', () => {
  const terrain = makeAnalyticTerrain({ floorY: 500, wallX: 512, wallWidth: 16 });
  const scene = makeHeadlessScene({ terrain });
  const weapons = new WeaponSystem(scene);

  const muzzle = weapons._resolveMuzzleSpawn(500, 477, 0, 24, true);
  assertEqual(muzzle.immediateImpact, false, 'Bouncing grenade backs off safely');
  assert(!terrain.isSolid(muzzle.x, muzzle.y), 'Pulled-back spawn point is clear air');
});

// ---- Unique Weapon Archetypes ----

test('Cluster weapon splits into clusterCount explosive sub-projectiles on fuse detonation', () => {
  const character = makeHeadlessCharacter({ species: 'capybara', x: 500, y: 500, aimAngle: -0.8 });
  const scene = makeHeadlessScene({ characters: [character] });
  const weapons = new WeaponSystem(scene);
  character.selectWeaponById('yuzu_cluster');
  const expectedCluster = character.getSelectedWeapon().clusterCount;

  weapons.fireWeapon(character, 0.3);
  const parent = weapons.projectiles[0];
  weapons._detonateProjectile(parent);

  // Parent detonated (1 explosion) and spawned clusterCount wedges
  assertEqual(scene.explosions.length, 1, 'Parent cluster blast triggered');
  assertEqual(
    weapons.projectiles.filter((p) => p.alive).length,
    expectedCluster,
    `Spawned ${expectedCluster} sub-projectiles`
  );
});

test('Napalm jar scatters emberCount burning embers upon terrain impact', () => {
  const character = makeHeadlessCharacter({ species: 'cat', x: 500, y: 500, aimAngle: -0.6 });
  const scene = makeHeadlessScene({ characters: [character] });
  const weapons = new WeaponSystem(scene);
  character.selectWeaponById('catnip_napalm');
  const expectedEmbers = character.getSelectedWeapon().emberCount;

  weapons.fireWeapon(character, 0.3);
  const parent = weapons.projectiles[0];
  weapons._detonateProjectile(parent);

  assertEqual(
    weapons.projectiles.filter((p) => p.alive && p.weaponId === 'ember').length,
    expectedEmbers,
    `Spawned ${expectedEmbers} glowing embers`
  );
});

test('Spread weapon spawns 3 distinct fan projectiles in a single attack', () => {
  const character = makeHeadlessCharacter({ species: 'cat', x: 500, y: 500, aimAngle: -0.2 });
  const scene = makeHeadlessScene({ characters: [character] });
  const weapons = new WeaponSystem(scene);
  character.selectWeaponById('triple_claw');

  const res = weapons.fireWeapon(character, 1.0);
  assertEqual(res.fired, true, 'Spread fired');
  assertEqual(weapons.projectiles.length, 3, 'Exactly 3 pellets spawned');
  const angles = weapons.projectiles.map((p) => Math.atan2(p.vy, p.vx));
  assert(angles[0] < angles[1] && angles[1] < angles[2], 'Fan pellets diverge at distinct angles');
});

test('Sniper dart returns isMultiShot=true and launches high-speed low-gravity projectile', () => {
  const character = makeHeadlessCharacter({ species: 'giraffe', x: 500, y: 500, aimAngle: -0.1 });
  const scene = makeHeadlessScene({ characters: [character] });
  const weapons = new WeaponSystem(scene);
  character.selectWeaponById('acacia_dart');

  const res = weapons.fireWeapon(character, 1.0);
  assertEqual(res.fired, true, 'Dart fired');
  assertEqual(res.isMultiShot, true, 'Dart supports multi-shot turn');
  assert(weapons.projectiles[0].gravityFactor < 0.2, 'Dart has crisp low gravity drop');
});

test('Melee slam damages and knocks back an enemy Scrap within weapon range', () => {
  const attacker = makeHeadlessCharacter({ id: 'a', teamId: 'teamA', species: 'kangaroo', x: 500, y: 500, facing: 1, aimAngle: 0 });
  const target = makeHeadlessCharacter({ id: 'b', teamId: 'teamB', species: 'dog', x: 545, y: 500, facing: -1 });
  const scene = makeHeadlessScene({ characters: [attacker, target] });
  const weapons = new WeaponSystem(scene);
  attacker.selectWeaponById('roo_uppercut');

  weapons.fireWeapon(attacker, 1.0);
  assert(target.hp < 100, `Target took melee damage (hp=${target.hp})`);
  assert(target.vx > 100 && target.vy < -100, 'Target knocked forward and upward');
  assertEqual(attacker.hp, 100, 'Attacker never takes self-damage from melee');
});

test('Melee slam misses an enemy standing beyond reach', () => {
  const attacker = makeHeadlessCharacter({ id: 'a', teamId: 'teamA', species: 'giraffe', x: 500, y: 500, facing: 1, aimAngle: 0 });
  const farEnemy = makeHeadlessCharacter({ id: 'b', teamId: 'teamB', species: 'dog', x: 640, y: 500 });
  const scene = makeHeadlessScene({ characters: [attacker, farEnemy] });
  const weapons = new WeaponSystem(scene);
  attacker.selectWeaponById('neck_whip');

  weapons.fireWeapon(attacker, 1.0);
  assertEqual(farEnemy.hp, 100, 'Out-of-range target takes zero damage');
});

test('Airstrike spawns airplane with bombCount drop points centered around targetX', () => {
  const character = makeHeadlessCharacter({ species: 'giraffe', x: 400, y: 500 });
  const scene = makeHeadlessScene({ characters: [character] });
  const weapons = new WeaponSystem(scene);
  character.selectWeaponById('canopy_airstrike');

  const res = weapons.fireWeapon(character, 1.0, { x: 1400, y: 500 });
  assertEqual(res.fired, true, 'Airstrike launched');
  assertEqual(weapons.airplanes.length, 1, 'One paper airplane spawned');
  assertEqual(weapons.airplanes[0].dropXs.length, 5, 'Airplane carries 5 acorn bombs');
});

test('Proximity mine remains unarmed during short fuse delay and arms cleanly in real time', () => {
  const character = makeHeadlessCharacter({ species: 'dog', x: 500, y: 500 });
  const scene = makeHeadlessScene({ characters: [character] });
  const weapons = new WeaponSystem(scene);
  character.selectWeaponById('squeaky_mine');

  weapons.fireWeapon(character, 1.0);
  assertEqual(weapons.mines.length, 1, 'Mine placed');
  const mine = weapons.mines[0];
  assertNear(mine.armTimer, CTF_CONFIG.MINE_ARM_DURATION_SEC, 0.05, 'Mine arm timer equals CTF_CONFIG.MINE_ARM_DURATION_SEC');

  // Move scrap away and step 1.5s -> still unarmed
  character.x = 300;
  stepWeaponAndPhysics(scene, weapons, 90);
  assertEqual(mine.armed, false, 'Mine stays unarmed before arm delay elapses');

  // Step 1.0 more second -> now armed!
  stepWeaponAndPhysics(scene, weapons, 60);
  assertEqual(mine.armed, true, 'Mine arms once arm delay expires');
});

test('Armed proximity mine triggers and detonates when a Scrap walks nearby', () => {
  const owner = makeHeadlessCharacter({ id: 'o', teamId: 'teamA', species: 'dog', x: 300, y: 500 });
  const victim = makeHeadlessCharacter({ id: 'v', teamId: 'teamB', species: 'cat', x: 800, y: 500 });
  const scene = makeHeadlessScene({ characters: [owner, victim] });
  const weapons = new WeaponSystem(scene);
  owner.selectWeaponById('squeaky_mine');

  weapons.fireWeapon(owner, 1.0);
  const mine = weapons.mines[0];
  mine.armed = true;
  mine.armTimer = 0;

  // Place victim right next to the armed mine
  victim.x = mine.x + 12;
  victim.y = mine.y + 10;
  stepWeaponAndPhysics(scene, weapons, 10);
  assertEqual(mine.triggered, true, 'Nearby Scrap triggers armed mine');

  stepWeaponAndPhysics(scene, weapons, 90);
  assert(scene.explosions.length === 1, 'Triggered mine detonates after fuse');
  assert(victim.hp < 100, 'Mine blast damages nearby Scrap');
});

test('Walker bomb hops forward and detonates immediately when triggerActiveWalker is called', () => {
  const character = makeHeadlessCharacter({ species: 'dog', x: 500, y: 500, facing: 1 });
  const scene = makeHeadlessScene({ characters: [character] });
  const weapons = new WeaponSystem(scene);
  character.selectWeaponById('zoomie_pup');

  weapons.fireWeapon(character, 1.0);
  assertEqual(weapons.projectiles.length, 1, 'Walker spawned');
  stepWeaponAndPhysics(scene, weapons, 30);
  assert(weapons.projectiles[0].x > 530, 'Walker advances across terrain');

  const detonated = weapons.triggerActiveWalker();
  assertEqual(detonated, true, 'Spacebar re-press detonates walker early');
  assertEqual(scene.explosions.length, 1, 'Walker explosion fired');
});

// ---- Utility Weapons: Shovel, Wooden Barrier, Grappling Hook ----

test('Shovel carves terrain scoops along aimed direction and applies cooldown', () => {
  const terrain = makeAnalyticTerrain({ floorY: 500 });
  const character = makeHeadlessCharacter({ x: 500, y: 500, facing: 1, aimAngle: 0.65 });
  const scene = makeHeadlessScene({ terrain, characters: [character] });
  const weapons = new WeaponSystem(scene);
  character.selectWeaponById('shovel');

  const res = weapons.fireWeapon(character, 1.0);
  assertEqual(res.fired, true, 'Shovel executed');
  assert(res.cooldownSec > 0, 'Shovel applies real-time cooldown');
  assertEqual(terrain.craters.length, UTILITY_CONFIG.SHOVEL_DIG_MAX_STEPS, 'Full-charge shovel carves max configured dig scoops');
});

test('Shovel is chargeable and scales tunnel length monotonically from min tap to full charge', () => {
  const shovel = UTILITY_WEAPONS.find((w) => w.id === 'shovel');
  assert(!shovel.instantFire, 'Shovel must be chargeable (not instantFire)');
  assertEqual(computeShovelDigSteps(shovel, 0), UTILITY_CONFIG.SHOVEL_DIG_MIN_STEPS, 'Min charge uses SHOVEL_DIG_MIN_STEPS');
  assertEqual(computeShovelDigSteps(shovel, 1), UTILITY_CONFIG.SHOVEL_DIG_MAX_STEPS, 'Full charge uses SHOVEL_DIG_MAX_STEPS');
  assert(
    computeShovelDigSteps(shovel, 0.5) > computeShovelDigSteps(shovel, 0) &&
      computeShovelDigSteps(shovel, 1.0) > computeShovelDigSteps(shovel, 0.5),
    'Dig scoops increase strictly with charge power'
  );

  const terrainLow = makeAnalyticTerrain({ floorY: 500 });
  const characterLow = makeHeadlessCharacter({ x: 500, y: 500, facing: 1, aimAngle: 0.2 });
  const weaponsLow = new WeaponSystem(makeHeadlessScene({ terrain: terrainLow, characters: [characterLow] }));
  characterLow.selectWeaponById('shovel');
  weaponsLow.fireWeapon(characterLow, 0.0);

  const terrainHigh = makeAnalyticTerrain({ floorY: 500 });
  const characterHigh = makeHeadlessCharacter({ x: 500, y: 500, facing: 1, aimAngle: 0.2 });
  const weaponsHigh = new WeaponSystem(makeHeadlessScene({ terrain: terrainHigh, characters: [characterHigh] }));
  characterHigh.selectWeaponById('shovel');
  weaponsHigh.fireWeapon(characterHigh, 1.0);

  const lowFarX = terrainLow.craters[terrainLow.craters.length - 1].cx;
  const highFarX = terrainHigh.craters[terrainHigh.craters.length - 1].cx;
  assert(
    terrainHigh.craters.length > terrainLow.craters.length * 3 && highFarX > lowFarX + 100,
    `Full-charge shovel (${terrainHigh.craters.length} scoops, x=${highFarX}) digs far deeper than min tap (${terrainLow.craters.length} scoops, x=${lowFarX})`
  );
});

test('Shovel gently nudges an enemy Scrap standing directly in front of the dig pocket', () => {
  const character = makeHeadlessCharacter({ id: 'digger', teamId: 'teamA', x: 500, y: 500, facing: 1, aimAngle: 0 });
  const rival = makeHeadlessCharacter({ id: 'rival', teamId: 'teamB', x: 556, y: 500 });
  const scene = makeHeadlessScene({ characters: [character, rival] });
  const weapons = new WeaponSystem(scene);
  character.selectWeaponById('shovel');

  weapons.fireWeapon(character, 1.0);
  assert(rival.vx > 0 && rival.vy < 0 && !rival.grounded, 'Rival jostled by shovel scoop');
});

test('Wooden Barrier builds solid cover when placed cleanly inside build range', () => {
  const terrain = makeAnalyticTerrain({ floorY: 500 });
  const character = makeHeadlessCharacter({ x: 500, y: 500, aimAngle: Math.PI * 0.5 });
  const scene = makeHeadlessScene({ terrain, characters: [character] });
  const weapons = new WeaponSystem(scene);
  character.selectWeaponById('wood_barrier');

  const res = weapons.fireWeapon(character, 1.0, { x: 620, y: 440 });
  assertEqual(res.fired, true, 'Barrier built successfully');
  assert(res.cooldownSec > 0, 'Barrier applies real-time cooldown');
  assert(terrain.isSolid(620, 440), 'Barrier geometry added to solid terrain');
});

test('Wooden Barrier rejects placement beyond maximum build range without spending ammo', () => {
  const character = makeHeadlessCharacter({ x: 500, y: 500, aimAngle: Math.PI * 0.5 });
  const scene = makeHeadlessScene({ characters: [character] });
  const weapons = new WeaponSystem(scene);
  character.selectWeaponById('wood_barrier');
  const ammoBefore = character.getSelectedWeapon().ammo;

  const res = weapons.fireWeapon(character, 1.0, { x: 500 + UTILITY_CONFIG.BARRIER_BUILD_RANGE_PX + 100, y: 440 });
  assertEqual(res.fired, false, 'Out-of-range barrier rejected');
  assertEqual(character.getSelectedWeapon().ammo, ammoBefore, 'Ammo preserved on rejected placement');
});

test('Wooden Barrier rejects placement overlapping any alive Scrap', () => {
  const character = makeHeadlessCharacter({ id: 'a', x: 500, y: 500, aimAngle: 0 });
  const ally = makeHeadlessCharacter({ id: 'b', x: 580, y: 500 });
  const scene = makeHeadlessScene({ characters: [character, ally] });
  const weapons = new WeaponSystem(scene);
  character.selectWeaponById('wood_barrier');

  const allowed = weapons.canPlaceBarrier(character, character.getSelectedWeapon(), ally.centerX, ally.centerY, 0);
  assertEqual(allowed, false, 'Barrier blocked from overlapping a Scrap');
});

test('Grappling Hook launches parabolic hook, anchors into cliff wall, and begins reeling', () => {
  const terrain = makeAnalyticTerrain({ floorY: 500, wallX: 660, wallWidth: 30 });
  const character = makeHeadlessCharacter({ x: 500, y: 500, facing: 1, aimAngle: -0.35 });
  const scene = makeHeadlessScene({ terrain, characters: [character] });
  const weapons = new WeaponSystem(scene);
  character.selectWeaponById('grappling_hook');

  const res = weapons.fireWeapon(character, 0.75);
  assertEqual(res.fired, true, 'Grapple fired');
  assertEqual(res.asyncAction, true, 'Grapple flagged asyncAction');
  assert(res.cooldownSec > 0, 'Grapple applies real-time cooldown');
  assert(weapons.activeGrapple !== null, 'Active grapple created');

  stepWeaponAndPhysics(scene, weapons, 40);
  assert(
    weapons.activeGrapple === null || weapons.activeGrapple.phase === 'reeling',
    'Hook anchored into cliff and transitioned to reeling (or completed mantle)'
  );
  assert(character.x > 505, `Scrap pulled toward cliff anchor (x=${character.x.toFixed(1)})`);
});

test('Grappling Hook cleans up cleanly if fired into open sky past maxRopeLength', () => {
  const terrain = makeAnalyticTerrain({ floorY: 900 });
  const character = makeHeadlessCharacter({ x: 500, y: 500, facing: 1, aimAngle: -1.1 });
  const scene = makeHeadlessScene({ terrain, characters: [character] });
  const weapons = new WeaponSystem(scene);
  character.selectWeaponById('grappling_hook');

  weapons.fireWeapon(character, 1.0);
  stepWeaponAndPhysics(scene, weapons, 140);
  assertEqual(weapons.activeGrapple, null, 'Missed grapple exceeds rope limit and cleans up');
});

test('Grappling Hook supports 1.5x extended range and anchors beyond 700px away', () => {
  assert(
    UTILITY_CONFIG.GRAPPLE_MAX_ROPE_PX >= 960,
    `Expected 1.5x max rope length >= 960, got ${UTILITY_CONFIG.GRAPPLE_MAX_ROPE_PX}`
  );
  assert(
    UTILITY_CONFIG.GRAPPLE_MAX_SPEED >= 1080,
    `Expected 1.5x max throw speed >= 1080, got ${UTILITY_CONFIG.GRAPPLE_MAX_SPEED}`
  );

  // Wall at x = 1280 is 780px away from Scrap at x = 500 (well past the old 640px rope cap)
  const terrain = makeAnalyticTerrain({ floorY: 600, wallX: 1280, wallWidth: 32 });
  const character = makeHeadlessCharacter({ x: 500, y: 600, facing: 1, aimAngle: -0.32 });
  const scene = makeHeadlessScene({ terrain, characters: [character] });
  const weapons = new WeaponSystem(scene);
  character.selectWeaponById('grappling_hook');

  weapons.fireWeapon(character, 1.0);
  stepWeaponAndPhysics(scene, weapons, 90);
  assert(
    weapons.activeGrapple !== null && weapons.activeGrapple.phase === 'reeling',
    'Grappling hook anchored on distant cliff beyond 700px and entered spring reeling'
  );
  assert(
    weapons.activeGrapple.anchorX >= 1250,
    `Anchor reached distant wall (anchorX=${weapons.activeGrapple.anchorX.toFixed(1)})`
  );
});

test('Grappling Hook bounces elastically off corners/overhangs without snapping and reaches high ledge', () => {
  assert(
    UTILITY_CONFIG.GRAPPLE_BOUNCE_RESTITUTION >= 0.8,
    `Expected high grapple bounce restitution >= 0.8, got ${UTILITY_CONFIG.GRAPPLE_BOUNCE_RESTITUTION}`
  );

  // Floor at y=580, high cliff wall at x=780, plus a protruding rock corner below the parabolic hook arc
  // that obstructs the direct reel chord so the Scrap must bounce around the corner!
  const terrain = makeAnalyticTerrain({ floorY: 580, wallX: 780, wallWidth: 32 });
  terrain.barriers.push({ cx: 645, cy: 525, angle: 0, length: 90, thickness: 70 });

  const character = makeHeadlessCharacter({ x: 500, y: 580, facing: 1, aimAngle: -0.95 });
  const scene = makeHeadlessScene({ terrain, characters: [character] });
  const weapons = new WeaponSystem(scene);
  character.selectWeaponById('grappling_hook');

  weapons.fireWeapon(character, 0.72);
  let sawReeling = false;
  let maxBounces = 0;
  let anchoredX = null;
  for (let i = 0; i < 240; i++) {
    stepWeaponAndPhysics(scene, weapons, 1);
    const g = weapons.activeGrapple;
    if (g && g.phase === 'reeling') {
      sawReeling = true;
      if (anchoredX === null) anchoredX = g.anchorX;
      if (g.bounceCount > maxBounces) maxBounces = g.bounceCount;
    }
    if (sawReeling && !weapons.activeGrapple) break;
  }

  assert(sawReeling && anchoredX >= 740, `Grapple arced over corner and anchored on cliff (anchorX=${anchoredX})`);
  assert(maxBounces >= 1, `Scrap bounced off corner/overhang instead of snapping (bounces=${maxBounces})`);
  assert(
    character.x > 660 && character.y < 520,
    `Scrap bounced past corner and climbed toward high anchor (x=${character.x.toFixed(1)}, y=${character.y.toFixed(1)})`
  );
});

test('Releasing Grappling Hook early preserves live spring-swing velocity', () => {
  const terrain = makeAnalyticTerrain({ floorY: 600, wallX: 760, wallWidth: 30 });
  const character = makeHeadlessCharacter({ x: 500, y: 600, facing: 1, aimAngle: -0.55 });
  const scene = makeHeadlessScene({ terrain, characters: [character] });
  const weapons = new WeaponSystem(scene);
  character.selectWeaponById('grappling_hook');

  weapons.fireWeapon(character, 0.85);
  for (let i = 0; i < 90; i++) {
    stepWeaponAndPhysics(scene, weapons, 1);
    if (weapons.activeGrapple?.phase === 'reeling' && weapons.activeGrapple.reelAge > 0.25) {
      break;
    }
  }
  assert(weapons.activeGrapple?.phase === 'reeling', 'Grapple is actively spring-reeling');
  const vxBefore = character.vx;
  const released = weapons.releaseActiveGrapple();
  assertEqual(released, true, 'Early grapple release returned true');
  assertEqual(weapons.activeGrapple, null, 'Active grapple cleared on release');
  assert(character.vx > 80 && Math.abs(character.vx - vxBefore) < 1e-6, 'Horizontal spring-swing velocity preserved');
  assert(character.vy <= -110, `Upward sling momentum preserved/boosted (vy=${character.vy.toFixed(1)})`);
});

// ---- Physically Accurate Rotational Kinematics ----

test('Slow-rolling grenade matches no-slip rolling angular velocity and stops spinning at rest', () => {
  const terrain = makeAnalyticTerrain({ floorY: 500 });
  const character = makeHeadlessCharacter({ x: 300, y: 500, facing: 1, aimAngle: -0.1 });
  const scene = makeHeadlessScene({ terrain, characters: [character] });
  const weapons = new WeaponSystem(scene);
  character.selectWeaponById('grenade');

  // Spawn a grenade gently rolling along the ground at 32 px/s
  const proj = weapons._spawnProjectile({
    owner: character,
    weaponId: 'grenade',
    statWeaponId: 'grenade',
    kind: 'projectile',
    x: 340,
    y: 494,
    vx: 32,
    vy: 0,
    windFactor: 0,
    gravityFactor: 1,
    damage: 50,
    blastRadius: 82,
    craterRadius: 62,
    knockback: 510,
    upwardBoost: 265,
    bounces: true,
    restitution: 0.56,
    fuse: 5.0,
    initialOmega: 0.3,
  });

  // Step ~0.25s while rolling slowly — omega should track vx / rollRadius (not fake 6 rad/s!)
  stepWeaponAndPhysics(scene, weapons, 16);
  assert(proj.alive && proj.body, 'Grenade still rolling before fuse expires');
  const expectedRollOmega = proj.body.vx / proj.body.rollRadius;
  assert(
    Math.abs(proj.body.omega) < 3.5,
    `Slow-rolling grenade spins slowly (omega=${proj.body.omega.toFixed(2)} rad/s, vx=${proj.body.vx.toFixed(1)} px/s)`
  );
  assertNear(
    proj.body.omega,
    expectedRollOmega,
    0.75,
    `Rolling omega matches v_t / rollRadius (${expectedRollOmega.toFixed(2)} rad/s)`
  );
  assertNear(proj.simRot, proj.body.angle, 1e-6, 'Rendered simRot follows physics body.angle');

  // Step until grenade comes to rest on flat ground — spin must drop to ~0
  stepWeaponAndPhysics(scene, weapons, 140);
  assert(proj.alive && proj.body, 'Grenade still alive before 5s fuse');
  assert(
    Math.abs(proj.body.vx) < 2 && Math.abs(proj.body.omega) < 0.1,
    `Resting grenade stops spinning cleanly (vx=${proj.body.vx.toFixed(2)}, omega=${proj.body.omega.toFixed(3)})`
  );
});

test('Minimum-charge grenade drop launches with gentle spin rather than high fixed spin', () => {
  const character = makeHeadlessCharacter({ x: 500, y: 500, facing: 1, aimAngle: -0.75 });
  const scene = makeHeadlessScene({ characters: [character] });
  const weapons = new WeaponSystem(scene);
  character.selectWeaponById('grenade');

  weapons.fireWeapon(character, TURN_CONFIG.CHARGE_START_RATIO);
  const proj = weapons.projectiles[0];
  assert(proj && proj.body, 'Grenade spawned');
  assert(
    Math.abs(proj.body.omega) < 0.5,
    `Minimum-charge drop has gentle launch spin (omega=${proj.body.omega.toFixed(3)} rad/s)`
  );
});

test('Boomerang preserves gyroscopic spin direction when looping back in mid-air', () => {
  const character = makeHeadlessCharacter({ species: 'dog', x: 500, y: 500, facing: 1, aimAngle: -1.1 });
  const scene = makeHeadlessScene({ characters: [character] });
  const weapons = new WeaponSystem(scene);
  character.selectWeaponById('boomerang_bone');

  weapons.fireWeapon(character, 0.25);
  const proj = weapons.projectiles[0];
  assert(proj && proj.body, 'Boomerang spawned');
  const initialSign = Math.sign(proj.body.omega);
  assert(initialSign > 0, `Rightward boomerang spins clockwise (omega=${proj.body.omega.toFixed(2)})`);

  let reversedVx = false;
  for (let i = 0; i < 180 && proj.alive; i++) {
    stepWeaponAndPhysics(scene, weapons, 1);
    if (proj.alive && proj.body && proj.body.vx < -20) {
      reversedVx = true;
      assert(
        Math.sign(proj.body.omega) === initialSign,
        `Spin direction stays constant after reversal (vx=${proj.body.vx.toFixed(1)}, omega=${proj.body.omega.toFixed(2)})`
      );
      break;
    }
  }
  assert(reversedVx, 'Boomerang reversed horizontal direction in mid-air');
});

test('Left-facing Paper Rocket initializes rotation cleanly on spawn without 1-frame snap', () => {
  const character = makeHeadlessCharacter({ x: 500, y: 500, facing: -1, aimAngle: -0.25 });
  const scene = makeHeadlessScene({ characters: [character] });
  const weapons = new WeaponSystem(scene);
  character.selectWeaponById('rocket');

  weapons.fireWeapon(character, 0.5);
  const proj = weapons.projectiles[0];
  const expectedAngle = Math.atan2(proj.vy, proj.vx);
  assertNear(proj.simRot, expectedAngle, 1e-4, 'simRot initialized to launch angle');
  assertNear(proj.prevRot, expectedAngle, 1e-4, 'prevRot initialized to launch angle (no 1-frame flip)');
});

test('Dropped proximity mine settles flat on terrain instead of rolling away like a marble', () => {
  const terrain = makeAnalyticTerrain({ floorY: 500 });
  const character = makeHeadlessCharacter({ species: 'dog', x: 500, y: 500, facing: 1 });
  const scene = makeHeadlessScene({ terrain, characters: [character] });
  const weapons = new WeaponSystem(scene);
  character.selectWeaponById('squeaky_mine');

  weapons.fireWeapon(character, 0.5);
  const mine = weapons.mines[0];
  assert(mine && mine.body, 'Mine spawned');
  stepWeaponAndPhysics(scene, weapons, 120);
  assert(
    Math.abs(mine.body.omega) < 0.2 && Math.abs(mine.body.vx) < 5,
    `Mine settles calmly on flat ground (vx=${mine.body.vx.toFixed(2)}, omega=${mine.body.omega.toFixed(3)})`
  );
  assert(Math.abs(mine.body.x - character.x) < 120, `Mine stays near drop site (dx=${(mine.body.x - character.x).toFixed(1)}px)`);
});

if (!globalThis.__SCRAPS_BATCH_TEST_RUN__) {
  const res = suite.run();
  if (res.failed > 0) throw new Error(`${res.failed} test(s) failed in ${suite.name}`);
}
