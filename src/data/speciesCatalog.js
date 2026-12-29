'use strict';

import { SHARED_WEAPONS, UTILITY_WEAPONS } from './weaponsCatalog.js';

/**
 * Playable Scrap Species Roster & Balanced Signature Weapon Loadouts.
 *
 * Each of the 10 animal species receives 3 signature weapons calibrated via
 * 360-match 10-species round-robin AI balance tournaments.
 */

const mkWeapon = (id, name, shortName, kind, ammo, stats, desc) => ({
  id, name, shortName, kind, ammo, shared: false, ...stats, desc,
});

const mkSpecies = (id, label, tagline, defaultName, uniqueWeapons) => ({
  id, label, tagline, defaultName, uniqueWeapons,
});

export const SPECIES_CONFIG = {
  capybara: mkSpecies('capybara', 'Capybara', 'Citrus Demolitionist', 'Biscuit', [
    mkWeapon('yuzu_cluster', 'Yuzu Cluster', 'Yuzu Bomb', 'cluster', 3, {
      windFactor: 0.0, gravityFactor: 1.0, minSpeed: 12, maxSpeed: 1265, damage: 32,
      blastRadius: 46, craterRadius: 34, knockback: 380, upwardBoost: 220, bounces: true, restitution: 0.42, fuse: 2.9, clusterCount: 5,
    }, 'Bouncy citrus bomb that splits into 5 juicy explosive wedges.'),
    mkWeapon('hot_spring', 'Hot Spring Geyser', 'Geyser', 'geyser', 3, {
      windFactor: 0.22, gravityFactor: 1.02, minSpeed: 16, maxSpeed: 1290, damage: 48,
      blastRadius: 76, craterRadius: 46, knockback: 620, upwardBoost: 420, bounces: false,
    }, 'Bath-bomb capsule that erupts upward, launching foes sky-high!'),
    mkWeapon('melon_mortar', 'Chill Melon Mortar', 'Melon', 'projectile', 2, {
      windFactor: 0.3, gravityFactor: 1.22, minSpeed: 18, maxSpeed: 1410, damage: 53,
      blastRadius: 63, craterRadius: 62, knockback: 540, upwardBoost: 295, bounces: false,
    }, 'Heavy watermelon shell that carves a massive seismic paper crater.'),
  ]),
  giraffe: mkSpecies('giraffe', 'Giraffe', 'Skyline Spotter', 'Noodle', [
    mkWeapon('acacia_dart', 'Acacia Sniper Dart', 'Sniper x2', 'dart', 3, {
      shotsPerTurn: 2, instantFire: true, windFactor: 0.0, gravityFactor: 0.04, minSpeed: 1480, maxSpeed: 1480,
      damage: 32, blastRadius: 34, craterRadius: 22, knockback: 410, upwardBoost: 210, bounces: false,
    }, 'Precision high-speed blowdart. Fires 2 crisp shots in one turn!'),
    mkWeapon('canopy_airstrike', 'Canopy Airstrike', 'Airstrike', 'airstrike', 1, {
      targetMap: true, damage: 35, blastRadius: 46, craterRadius: 36, knockback: 430, upwardBoost: 235, bombCount: 5,
    }, 'Click the map to call paper planes dropping 5 acorn bombs.'),
    mkWeapon('neck_whip', 'Neck Whip Slam', 'Neck Whip', 'melee', 3, {
      instantFire: true, range: 68, damage: 42, knockback: 760, upwardBoost: 340,
    }, 'Close-range giraffe swing that sends enemies flying into the sea!'),
  ]),
  dog: mkSpecies('dog', 'Dog', 'Loyal Sapper', 'Waffles', [
    mkWeapon('boomerang_bone', 'Boomerang Bone', 'Boomerang', 'boomerang', 4, {
      windFactor: 0.08, gravityFactor: 0.72, minSpeed: 18, maxSpeed: 1180, damage: 58,
      blastRadius: 66, craterRadius: 48, knockback: 530, upwardBoost: 275, bounces: false,
    }, 'Spinning paper bone that curves back around hills and overhangs.'),
    mkWeapon('zoomie_pup', 'Zoomie Dash-Bomb', 'Zoomie', 'walker', 3, {
      instantFire: true, fuse: 4.8, damage: 66, blastRadius: 74, craterRadius: 64, knockback: 590, upwardBoost: 320,
    }, 'Wind-up tennis ball hops across terrain! Press Space again to detonate.'),
    mkWeapon('squeaky_mine', 'Dig & Drop Mine', 'Mine', 'mine', 3, {
      instantFire: true, damage: 56, blastRadius: 64, craterRadius: 50, knockback: 560, upwardBoost: 310,
    }, 'Drops a squeaky paper mine that arms and triggers on nearby scraps.'),
  ]),
  cat: mkSpecies('cat', 'Cat', 'Agile Trickster', 'Mochi', [
    mkWeapon('yarn_bomb', 'Bouncy Yarn Bomb', 'Yarn Bomb', 'projectile', 3, {
      windFactor: 0.0, gravityFactor: 0.94, minSpeed: 10, maxSpeed: 1240, damage: 56,
      blastRadius: 66, craterRadius: 52, knockback: 515, upwardBoost: 265, bounces: true, restitution: 0.64, fuse: 2.9,
    }, 'Super-bouncy yarn ball that ricochets deep into trenches before popping.'),
    mkWeapon('triple_claw', 'Triple Claw Fan', 'Claw Fan', 'spread', 4, {
      instantFire: true, windFactor: 0.12, gravityFactor: 0.48, minSpeed: 900, maxSpeed: 900,
      damage: 25, blastRadius: 34, craterRadius: 23, knockback: 340, upwardBoost: 190, pelletCount: 3,
    }, 'Fires a 3-way fan of razor paper claws to shred cover and rivals.'),
    mkWeapon('catnip_napalm', 'Catnip Ember Jar', 'Ember Jar', 'napalm', 3, {
      windFactor: 0.25, gravityFactor: 1.0, minSpeed: 16, maxSpeed: 1270, damage: 22,
      blastRadius: 38, craterRadius: 20, knockback: 255, upwardBoost: 155, emberCount: 11, bounces: false,
    }, 'Shatters into 11 glowing paper embers that scorch terrain and scraps.'),
  ]),
  kangaroo: mkSpecies('kangaroo', 'Kangaroo', 'Outback Hopper', 'Joey', [
    mkWeapon('pouch_cluster', 'Pouch Poppers', 'Pouch Pop', 'cluster', 3, {
      windFactor: 0.0, gravityFactor: 1.05, minSpeed: 12, maxSpeed: 1295, damage: 34,
      blastRadius: 48, craterRadius: 36, knockback: 400, upwardBoost: 230, bounces: true, restitution: 0.42, fuse: 2.8, clusterCount: 5,
    }, 'Bouncy folded-paper parcel tossed from the pouch that bursts into 5 flying poppers.'),
    mkWeapon('outback_boomerang', 'Outback Boomerang', 'Boomerang', 'boomerang', 3, {
      windFactor: 0.12, gravityFactor: 0.68, minSpeed: 18, maxSpeed: 1150, damage: 51,
      blastRadius: 58, craterRadius: 45, knockback: 490, upwardBoost: 255, bounces: false,
    }, 'Carved paper-wood boomerang with painted bands that swoops around peaks and overhangs.'),
    mkWeapon('roo_uppercut', 'Boxing Uppercut', 'Uppercut', 'melee', 3, {
      instantFire: true, range: 68, damage: 44, knockback: 760, upwardBoost: 350,
    }, 'Spring-loaded red paper boxing glove uppercut that launches nearby foes toward the sea!'),
  ]),
  sloth: mkSpecies('sloth', 'Sloth', 'Cozy Heavyweight', 'Dozy', [
    mkWeapon('moss_boulder', 'Moss Boulder Roll', 'Moss Ball', 'projectile', 3, {
      windFactor: 0.0, gravityFactor: 1.15, minSpeed: 12, maxSpeed: 1350, damage: 48,
      blastRadius: 56, craterRadius: 52, knockback: 500, upwardBoost: 260, bounces: true, restitution: 0.62, fuse: 3.1,
    }, 'Heavy mossy rock that tumbles down valleys before a huge blast.'),
    mkWeapon('canopy_mortar', 'Canopy Nap Mortar', 'Nap Shell', 'projectile', 2, {
      windFactor: 0.35, gravityFactor: 1.24, minSpeed: 18, maxSpeed: 1420, damage: 49,
      blastRadius: 58, craterRadius: 62, knockback: 520, upwardBoost: 280, bounces: false,
    }, 'Slow, massive artillery shell that carves an enormous paper crater.'),
    mkWeapon('moss_mine', 'Camo Moss Mine', 'Moss Mine', 'mine', 2, {
      instantFire: true, damage: 44, blastRadius: 52, craterRadius: 46, knockback: 500, upwardBoost: 280,
    }, 'Places a sleepy proximity mine that wakes up with a bang!'),
  ]),
  zebra: mkSpecies('zebra', 'Zebra', 'Savanna Dasher', 'Zigzag', [
    mkWeapon('stampede_runner', 'Stampede Runner', 'Stampede', 'walker', 2, {
      instantFire: true, fuse: 4.8, damage: 52, blastRadius: 60, craterRadius: 56, knockback: 500, upwardBoost: 270,
    }, 'Wind-up runner bounds across hills! Press Space again to detonate.'),
    mkWeapon('savanna_airstrike', 'Savanna Air Drop', 'Air Drop', 'airstrike', 1, {
      targetMap: true, damage: 30, blastRadius: 42, craterRadius: 34, knockback: 400, upwardBoost: 220, bombCount: 5,
    }, 'Click the map to call paper planes dropping 5 savanna bombs.'),
    mkWeapon('hoof_kick', 'Hoof Kick Launch', 'Hoof Kick', 'melee', 3, {
      instantFire: true, range: 64, damage: 34, knockback: 700, upwardBoost: 320,
    }, 'Explosive close-range kick that sends opponents soaring overboard!'),
  ]),
  armadillo: mkSpecies('armadillo', 'Armadillo', 'Armored Roller', 'Rolly', [
    mkWeapon('shell_ricochet', 'Rolling Shell Bomb', 'Shell Bomb', 'projectile', 3, {
      windFactor: 0.0, gravityFactor: 0.96, minSpeed: 10, maxSpeed: 1260, damage: 56,
      blastRadius: 64, craterRadius: 52, knockback: 520, upwardBoost: 265, bounces: true, restitution: 0.66, fuse: 2.8,
    }, 'Ultra-bouncy armored shell that ricochets into tight paper caves.'),
    mkWeapon('scute_fan', 'Scute Shard Fan', 'Shard Fan', 'spread', 4, {
      instantFire: true, windFactor: 0.12, gravityFactor: 0.48, minSpeed: 900, maxSpeed: 900,
      damage: 24, blastRadius: 33, craterRadius: 23, knockback: 335, upwardBoost: 190, pelletCount: 3,
    }, 'Launches a 3-way burst of sharp cardboard armor plates.'),
    mkWeapon('burrow_mortar', 'Seismic Burrow Shell', 'Burrower', 'projectile', 2, {
      windFactor: 0.25, gravityFactor: 1.24, minSpeed: 18, maxSpeed: 1430, damage: 55,
      blastRadius: 66, craterRadius: 64, knockback: 555, upwardBoost: 290, bounces: false,
    }, 'Heavy tunneling shell that punches huge craters through hills.'),
  ]),
  fox: mkSpecies('fox', 'Fox', 'Clever Pyro', 'Rusty', [
    mkWeapon('acorn_sniper', 'Acorn Sniper x2', 'Sniper x2', 'dart', 3, {
      shotsPerTurn: 2, instantFire: true, windFactor: 0.0, gravityFactor: 0.04, minSpeed: 1480, maxSpeed: 1480,
      damage: 32, blastRadius: 34, craterRadius: 22, knockback: 400, upwardBoost: 205, bounces: false,
    }, 'Precision double-shot dart. Take two sharp shots in a single turn!'),
    mkWeapon('leaf_boomerang', 'Autumn Leaf Blade', 'Leaf Blade', 'boomerang', 4, {
      windFactor: 0.1, gravityFactor: 0.68, minSpeed: 18, maxSpeed: 1160, damage: 54,
      blastRadius: 60, craterRadius: 46, knockback: 500, upwardBoost: 260, bounces: false,
    }, 'Curving autumn paper blade that loops around cover.'),
    mkWeapon('ember_lantern', 'Ember Lantern Jar', 'Lantern', 'napalm', 3, {
      windFactor: 0.3, gravityFactor: 1.0, minSpeed: 16, maxSpeed: 1275, damage: 20,
      blastRadius: 36, craterRadius: 19, knockback: 245, upwardBoost: 150, emberCount: 11, bounces: false,
    }, 'Shatters into 11 fiery paper sparks that blanket the hillside.'),
  ]),
  bear: mkSpecies('bear', 'Bear', 'Timber Heavy', 'Barnaby', [
    mkWeapon('honeycomb_cluster', 'Honeycomb Cluster', 'Honeycomb', 'cluster', 3, {
      windFactor: 0.0, gravityFactor: 1.02, minSpeed: 12, maxSpeed: 1280, damage: 31,
      blastRadius: 46, craterRadius: 35, knockback: 380, upwardBoost: 225, bounces: true, restitution: 0.42, fuse: 2.9, clusterCount: 5,
    }, 'Bouncy golden hive that splits into 5 buzzing mini-explosives!'),
    mkWeapon('timber_geyser', 'Timber Spring Geyser', 'Geyser', 'geyser', 2, {
      windFactor: 0.28, gravityFactor: 1.05, minSpeed: 16, maxSpeed: 1295, damage: 42,
      blastRadius: 68, craterRadius: 44, knockback: 560, upwardBoost: 390, bounces: false,
    }, 'Mountain spring charge that blasts nearby scraps skyward!'),
    mkWeapon('pinecone_mortar', 'Giant Pinecone Mortar', 'Pinecone', 'projectile', 2, {
      windFactor: 0.36, gravityFactor: 1.24, minSpeed: 18, maxSpeed: 1420, damage: 48,
      blastRadius: 57, craterRadius: 62, knockback: 510, upwardBoost: 275, bounces: false,
    }, 'Colossal timber pinecone shell for maximum cratering & knockback.'),
  ]),
};

export const ALL_SPECIES_IDS = Object.keys(SPECIES_CONFIG);
export const DEFAULT_SQUAD_SPECIES = ['capybara', 'giraffe', 'dog', 'cat'];

export function getWeaponsForSpecies(speciesId) {
  const sp = SPECIES_CONFIG[speciesId] || SPECIES_CONFIG.capybara;
  return [...SHARED_WEAPONS, ...sp.uniqueWeapons, ...UTILITY_WEAPONS].map((w) => ({ ...w }));
}

export function getAllWeaponDisplayNames() {
  const map = {};
  for (const w of [...SHARED_WEAPONS, ...UTILITY_WEAPONS]) map[w.id] = w.name;
  for (const sp of Object.values(SPECIES_CONFIG)) {
    for (const w of sp.uniqueWeapons) map[w.id] = w.name;
  }
  return map;
}
