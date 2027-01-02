'use strict';

/**
 * Weapon Simulation Constants & Projectile Texture Mapping.
 *
 * Centralizes tuning constants for airstrikes, proximity mines, walkers,
 * boomerangs, and projectile texture keys shared across ECS weapon systems.
 */

import { CTF_CONFIG, COMBAT_CONFIG } from '../../game/constants.js';

export const WEAPON_CONFIG = Object.freeze({
  SPAWN_MUZZLE_DIST: 24,
  SPREAD_OFFSETS: [-0.14, 0, 0.14],
  AIRSTRIKE_DEFAULT_OFFSET_X: 260,
  AIRSTRIKE_SPAWN_MARGIN_X: 90,
  AIRSTRIKE_ALTITUDE_Y: 92,
  AIRSTRIKE_SPEED: 560,
  AIRSTRIKE_BOMB_SPACING: 36,
  AIRSTRIKE_EXIT_MARGIN_X: 160,
  MINE_ARM_TIME_SEC: CTF_CONFIG.MINE_ARM_DURATION_SEC,
  MINE_TRIGGER_FUSE_SEC: 1.25,
  WALKER_MIN_DETONATE_AGE_SEC: 0.25,
  WALKER_RUN_SPEED: 155,
  WALKER_HOP_VX: 162,
  WALKER_HOP_VY: -205,
  BOOMERANG_RETURN_ACCEL: COMBAT_CONFIG.BOOMERANG_RETURN_ACCEL,
  BOOMERANG_SPIN_SPEED: 12.5,
  BOUNCY_MAX_LAUNCH_SPIN: 5.5,
  DEFAULT_MAX_LAUNCH_SPIN: 4.0,
  LAUNCH_SPIN_SPEED_DIV: 165,
  PROJECTILE_MIN_POWER: 0.0,
  INTER_MULTISHOT_COOLDOWN_SEC: 0.36,
});

/**
 * Computes the real-time per-Scrap reload cooldown (seconds) for any weapon or utility.
 *
 * @param {object} weapon
 * @param {number} [cooldownScale=1.0]
 * @returns {number}
 */
export function getWeaponCooldownSec(weapon, cooldownScale = 1.0) {
  const scale = Math.max(0.25, Math.min(3.0, Number(cooldownScale) || 1.0));
  if (!weapon) return CTF_CONFIG.DEFAULT_WEAPON_COOLDOWN_SEC * scale;
  let base;
  switch (weapon.kind) {
    case 'melee':
      base = 1.2;
      break;
    case 'shovel':
      base = 1.25;
      break;
    case 'grapple':
      base = 1.4;
      break;
    case 'dart':
      base = 1.55;
      break;
    case 'spread':
      base = 1.65;
      break;
    case 'boomerang':
      base = 1.85;
      break;
    case 'barrier':
      base = 2.15;
      break;
    case 'cluster':
    case 'geyser':
    case 'napalm':
      base = 2.3;
      break;
    case 'mine':
    case 'walker':
      base = 2.5;
      break;
    case 'airstrike':
      base = 3.0;
      break;
    default:
      base = (weapon.craterRadius || 0) >= 60 ? 2.4 : 1.9;
      break;
  }
  return base * scale;
}

/**
 * Visual rolling radii (in world px, matching scaled projectile sprites) so bouncy
 * projectiles roll without slipping (`omega = v_t / rollRadius`) against terrain.
 */
export const WEAPON_ROLL_RADIUS_MAP = Object.freeze({
  grenade: 10.5,
  yuzu_cluster: 10.0,
  yuzu_wedge: 7.5,
  hot_spring: 10.0,
  melon_mortar: 12.0,
  acorn: 8.5,
  boomerang_bone: 11.0,
  yarn_bomb: 10.0,
  catnip_napalm: 9.5,
  ember: 6.0,
  pouch_cluster: 10.0,
  outback_boomerang: 11.0,
  moss_boulder: 11.5,
  canopy_mortar: 12.0,
  shell_ricochet: 11.5,
  burrow_mortar: 11.5,
  ember_lantern: 9.5,
  leaf_boomerang: 10.5,
  honeycomb_cluster: 10.0,
  timber_geyser: 10.0,
  pinecone_mortar: 10.0,
});

export const WEAPON_TEX_MAP = {
  rocket: 'proj_rocket',
  grenade: 'proj_grenade',
  slingshot: 'proj_slingshot',
  yuzu_cluster: 'proj_yuzu',
  yuzu_wedge: 'proj_yuzu_wedge',
  hot_spring: 'proj_geyser',
  melon_mortar: 'proj_melon',
  acacia_dart: 'proj_dart',
  acorn: 'proj_acorn',
  boomerang_bone: 'proj_bone',
  zoomie_pup: 'proj_zoomie',
  squeaky_mine: 'proj_mine',
  yarn_bomb: 'proj_yarn',
  triple_claw: 'proj_claw',
  catnip_napalm: 'proj_napalm',
  ember: 'proj_ember',
  // Species weapon projectiles
  pouch_cluster: 'proj_pouch_cluster',
  outback_boomerang: 'proj_outback_boomerang',
  moss_boulder: 'proj_boulder',
  canopy_mortar: 'proj_melon',
  moss_mine: 'proj_mine',
  stampede_runner: 'proj_zoomie',
  shell_ricochet: 'proj_boulder',
  burrow_mortar: 'proj_boulder',
  scute_fan: 'proj_claw',
  ember_lantern: 'proj_napalm',
  acorn_sniper: 'proj_dart',
  leaf_boomerang: 'proj_banana',
  honeycomb_cluster: 'proj_honeycomb',
  timber_geyser: 'proj_geyser',
  pinecone_mortar: 'proj_coconut',
};
