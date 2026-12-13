'use strict';

/**
 * Compatibility Barrel for Core Game Data & Tuning Constants.
 *
 * Data definitions now live in focused pure-data modules under `src/data/`:
 *  - `src/data/physicsConstants.js` — World, kinematics, hull, combat, ragdoll, camera, turn flow, teams
 *  - `src/data/weaponsCatalog.js`   — Shared standard weapons & utility tools
 *  - `src/data/speciesCatalog.js`   — 10 playable Scrap species & signature weapons
 *  - `src/data/themesCatalog.js`    — Diorama color palettes
 */

export * from '../data/physicsConstants.js';
export * from '../data/weaponsCatalog.js';
export * from '../data/speciesCatalog.js';
export * from '../data/themesCatalog.js';
