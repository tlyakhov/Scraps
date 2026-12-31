'use strict';

/**
 * Raw Spatial Battlefield State Encoder (SCRP v4).
 *
 * Intentionally contains ZERO hand-engineered tactical heuristics (no manual
 * cover formulas, endgame survival flags, cliff scores, or ridge profiles).
 * Instead, it feeds the neural network raw high-resolution spatial tensors so
 * cover, underground routing, and endgame strategy emerge from self-play:
 *   - `globalFeat`   [32]        : wind, gravity, actor status, species one-hot, ammo
 *   - `localGrid`    [3, 16, 16] : ego-centric fine terrain/water/entities (±192px)
 *   - `mapGrid`      [5, 24, 48] : full-arena terrain, water, allies+HP, enemies+HP, walkable/mines
 *   - `goalMask`     [12 * 24]   : 1.0 on walkable land cells across the entire map
 *   - `entityTokens` [16, 16]    : raw entity kinematics, HP, team, LOS, water altitude
 *   - `entityMask`   [16]        : 1.0 for valid tokens
 *   - `weaponFeats`  [9, 16]     : raw weapon catalog physics
 *   - `weaponMask`   [9]         : 1.0 for usable weapon slots
 */

import { WORLD_W, WORLD_H, WATER_Y, GRAVITY, ALL_SPECIES_IDS } from '../constants.js';
import { NEURAL_AI_SPEC, worldToGoalCell } from './neuralConfig.js';

const SPECIES_INDEX = Object.freeze(
  Object.fromEntries(ALL_SPECIES_IDS.map((id, idx) => [id, idx]))
);

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

/**
 * Checks whether taking a step of `lookAheadPx` in direction `dir` stays safely on land above water.
 */
export function isWalkStepSafe(scene, character, dir, lookAheadPx = 26) {
  const terrain = scene?.terrainPhysics;
  if (!terrain || !character) return false;
  const W = scene.worldW || WORLD_W;
  const wy = scene.waterY || WATER_Y;
  const nextX = character.x + dir * lookAheadPx;
  if (nextX < 42 || nextX > W - 42) return false;

  const nearY = terrain.findGroundNear ? terrain.findGroundNear(nextX, character.y, 28, 80) : null;
  if (nearY !== null) return nearY < wy - 42;

  const topY = terrain.findTopGroundY ? terrain.findTopGroundY(nextX) : null;
  if (topY === null || topY > wy - 42) return false;
  return topY - character.y <= 92;
}

export function rayClear(scene, x1, y1, x2, y2, stepPx = 16) {
  if (scene.physicsWorld?.raycastTerrain) {
    return !scene.physicsWorld.raycastTerrain(x1, y1, x2, y2, stepPx).hit;
  }
  const terrain = scene.terrainPhysics;
  if (!terrain) return true;
  const dist = Math.hypot(x2 - x1, y2 - y1);
  const steps = Math.max(1, Math.ceil(dist / stepPx));
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    if (terrain.isSolid(x1 + (x2 - x1) * t, y1 + (y2 - y1) * t)) return false;
  }
  return true;
}

/**
 * Encodes the observable battlefield into raw spatial + entity + weapon tensors.
 */
export function encodeBattleState(scene, character, opts = {}) {
  const S = NEURAL_AI_SPEC;
  const W = scene.worldW || WORLD_W;
  const H = scene.worldH || WORLD_H;
  const wy = scene.waterY || WATER_Y;
  const terrain = scene.terrainPhysics;
  const wind = scene.wind || 0;
  const gravityScale = (scene.gravity || GRAVITY) / GRAVITY;

  const selfX = character.centerX ?? character.x;
  const selfY = character.centerY ?? character.y - 22;

  const globalFeat = new Float32Array(S.GLOBAL_DIM);
  const localGrid = new Float32Array(S.LOCAL_C * S.LOCAL_H * S.LOCAL_W);
  const mapGrid = new Float32Array(S.MAP_C * S.MAP_H * S.MAP_W);
  const goalMask = new Float32Array(S.N_GOAL_CELLS);
  const entityTokens = new Float32Array(S.MAX_ENTITIES * S.ENTITY_DIM);
  const entityMask = new Float32Array(S.MAX_ENTITIES);
  const weaponFeats = new Float32Array(S.N_WEAPONS * S.WEAPON_DIM);
  const weaponMask = new Float32Array(S.N_WEAPONS);

  const aliveChars = (scene.characters || []).filter((c) => c && c.alive);
  const activeMines = (scene.weapons?.mines || []).filter((m) => m && m.alive);
  const myTeamAlive = aliveChars.filter((c) => c.teamId === character.teamId).length;

  // 1. Raw global state scalars [32]
  globalFeat[0] = clamp(wind / 200, -2, 2);
  globalFeat[1] = clamp(gravityScale - 1.0, -1, 1.5);
  globalFeat[2] = clamp((wy - character.y) / 400, -0.5, 2.0);
  globalFeat[3] = clamp((character.x / W) * 2 - 1, -1, 1);
  globalFeat[4] = clamp((character.y / H) * 2 - 1, -1, 1);
  globalFeat[5] = clamp((character.hp || 0) / Math.max(1, character.maxHp || 100), 0, 2);
  globalFeat[6] = character.facing >= 0 ? 1 : -1;
  globalFeat[7] = character.grounded ? 1 : 0;
  globalFeat[8] = clamp((scene.turnNumber || 0) / 40, 0, 2);
  globalFeat[9] = clamp((scene.shotsRemainingThisTurn || 1) / 2, 0, 1);
  globalFeat[10] = scene._multiShotActive ? 1 : 0;
  globalFeat[11] = opts.isRetreatPhase ? 1 : 0;
  const sdTurn = scene.rules?.suddenDeathTurn || 0;
  globalFeat[12] = sdTurn > 0 && (scene.turnNumber || 0) >= sdTurn ? 1.0 : 0.0;

  const spIdx = SPECIES_INDEX[character.species] ?? 0;
  globalFeat[13 + spIdx] = 1.0; // [13..22] species one-hot

  const weapons = character.weapons || [];
  const lockedMulti = Boolean(scene._multiShotActive);
  const lockedIdx = character.selectedWeaponIndex ?? 0;
  for (let i = 0; i < S.N_WEAPONS; i++) {
    const w = weapons[i];
    const hasAmmo = Boolean(
      w && (w.ammo === Infinity || w.ammo > 0 || (lockedMulti && i === lockedIdx && (scene.shotsRemainingThisTurn || 0) > 0))
    );
    const ammoNorm = !w ? 0 : w.ammo === Infinity ? 1.0 : clamp(w.ammo / 4, 0, 1);
    const usable = hasAmmo && (!lockedMulti || i === lockedIdx) ? 1.0 : 0.0;
    globalFeat[23 + i] = ammoNorm; // [23..31] ammo
    weaponMask[i] = usable;

    if (w) {
      const wb = i * S.WEAPON_DIM;
      const shots = w.shotsPerTurn || 1;
      const pellets = w.pelletCount || 1;
      weaponFeats[wb + 0] = usable;
      weaponFeats[wb + 1] = ammoNorm;
      weaponFeats[wb + 2] = w.utility ? 1.0 : 0.0;
      weaponFeats[wb + 3] = w.instantFire ? 1.0 : 0.0;
      weaponFeats[wb + 4] = w.targetMap ? 1.0 : 0.0;
      weaponFeats[wb + 5] = w.kind === 'melee' ? 1.0 : 0.0;
      weaponFeats[wb + 6] = w.kind === 'mine' ? 1.0 : 0.0;
      weaponFeats[wb + 7] = w.kind === 'walker' ? 1.0 : 0.0;
      weaponFeats[wb + 8] = w.kind === 'boomerang' ? 1.0 : 0.0;
      weaponFeats[wb + 9] = w.bounces ? 1.0 : 0.0;
      weaponFeats[wb + 10] = clamp(w.windFactor ?? 0, 0, 2);
      weaponFeats[wb + 11] = clamp(w.gravityFactor ?? 0, 0, 2);
      weaponFeats[wb + 12] = clamp((w.maxSpeed || 0) / 1500, 0, 1.5);
      weaponFeats[wb + 13] = clamp(((w.damage || 0) * Math.max(shots, Math.min(2, pellets))) / 80, 0, 2);
      weaponFeats[wb + 14] = clamp((w.blastRadius || 0) / 90, 0, 1.5);
      weaponFeats[wb + 15] = w.kind === 'airstrike' ? 1.0 : 0.0;
    }
  }
  let anyValidWeapon = false;
  for (let i = 0; i < S.N_WEAPONS; i++) if (weaponMask[i] > 0.5) anyValidWeapon = true;
  if (!anyValidWeapon && weapons.length > 0) {
    weaponMask[0] = 1.0;
    weaponFeats[0] = 1.0;
  }

  // 2. Local ego-centric fine grid [3, 16, 16] (±192px)
  const lh = S.LOCAL_H;
  const lw = S.LOCAL_W;
  const lPlane = lh * lw;
  const cell = S.LOCAL_CELL_PX;
  const originX = selfX - (lw * 0.5 - 0.5) * cell;
  const originY = selfY - (lh * 0.5 - 0.5) * cell;
  for (let r = 0; r < lh; r++) {
    const wySample = originY + r * cell;
    const isWaterRow = wySample >= wy - 8 ? 1.0 : 0.0;
    for (let c = 0; c < lw; c++) {
      const wxSample = originX + c * cell;
      const idx = r * lw + c;
      if (terrain && terrain.isSolid(wxSample, wySample)) localGrid[idx] = 1.0;
      if (isWaterRow) localGrid[lPlane + idx] = 1.0;
    }
  }
  const stampLocal = (wx, wyPos, val) => {
    const c = Math.round((wx - originX) / cell);
    const r = Math.round((wyPos - originY) / cell);
    if (c >= 0 && c < lw && r >= 0 && r < lh) {
      localGrid[2 * lPlane + r * lw + c] = clamp(localGrid[2 * lPlane + r * lw + c] + val, -1, 1);
    }
  };
  for (let i = 0; i < aliveChars.length; i++) {
    const ch = aliveChars[i];
    if (ch === character) continue;
    stampLocal(ch.centerX ?? ch.x, ch.centerY ?? ch.y - 22, ch.teamId === character.teamId ? -0.8 : 1.0);
  }
  for (let i = 0; i < activeMines.length; i++) {
    stampLocal(activeMines[i].x, activeMines[i].y, 0.5);
  }

  // 3. Full-arena 5-channel spatial grid [5, 24, 48] + walkable goal mask [12, 24]
  const mh = S.MAP_H;
  const mw = S.MAP_W;
  const mPlane = mh * mw;
  const mapTop = 40;
  const mapSpanY = Math.max(200, wy + 20 - mapTop);

  for (let r = 0; r < mh; r++) {
    const wySample = mapTop + ((r + 0.5) / mh) * mapSpanY;
    const isWater = wySample >= wy - 6 ? 1.0 : 0.0;
    for (let c = 0; c < mw; c++) {
      const wxSample = ((c + 0.5) / mw) * W;
      const idx = r * mw + c;
      if (terrain && terrain.isSolid(wxSample, wySample)) mapGrid[idx] = 1.0;
      if (isWater) mapGrid[mPlane + idx] = 1.0;
    }
  }

  // Channel 4: mark walkable surface air cells (air above solid land above water) — reveals all
  // surface ridges, underground cave floors, islands, and floating platforms holistically!
  for (let r = 0; r < mh - 1; r++) {
    for (let c = 0; c < mw; c++) {
      const idx = r * mw + c;
      const below = (r + 1) * mw + c;
      if (mapGrid[idx] < 0.5 && mapGrid[mPlane + idx] < 0.5 && mapGrid[below] > 0.5 && mapGrid[mPlane + below] < 0.5) {
        mapGrid[4 * mPlane + idx] = 0.4;
        const gr = r >> 1;
        const gc = c >> 1;
        goalMask[gr * S.GOAL_W + gc] = 1.0;
      }
    }
  }
  // Always ensure the actor's own current goal cell is valid (for staying in place)
  const selfGoalCell = worldToGoalCell(character.x, character.y - 16, W, wy);
  goalMask[selfGoalCell] = 1.0;

  // Stamp characters (weighted by HP) and mines onto channels 2, 3, 4
  const stampMap = (wx, wyPos, chOffset, val) => {
    const c = clamp(Math.floor((wx / W) * mw), 0, mw - 1);
    const r = clamp(Math.floor(((wyPos - mapTop) / mapSpanY) * mh), 0, mh - 1);
    mapGrid[chOffset * mPlane + r * mw + c] = clamp(mapGrid[chOffset * mPlane + r * mw + c] + val, 0, 1);
  };
  for (let i = 0; i < aliveChars.length; i++) {
    const ch = aliveChars[i];
    const cx = ch.centerX ?? ch.x;
    const cy = ch.centerY ?? ch.y - 22;
    const hpW = clamp(0.25 + 0.75 * ((ch.hp || 0) / Math.max(1, ch.maxHp || 100)), 0.25, 1.0);
    if (ch === character) stampMap(cx, cy, 2, 1.0);
    else if (ch.teamId === character.teamId) stampMap(cx, cy, 2, 0.7 * hpW);
    else stampMap(cx, cy, 3, hpW);
  }
  for (let i = 0; i < activeMines.length; i++) {
    stampMap(activeMines[i].x, activeMines[i].y, 4, 1.0);
  }

  // 4. Raw entity tokens [16, 16]
  const teamAliveCounts = {};
  for (let i = 0; i < aliveChars.length; i++) {
    const tid = aliveChars[i].teamId;
    teamAliveCounts[tid] = (teamAliveCounts[tid] || 0) + 1;
  }

  const orderedChars = aliveChars
    .filter((c) => c !== character)
    .sort((a, b) => {
      const aEnemy = a.teamId !== character.teamId ? 0 : 1;
      const bEnemy = b.teamId !== character.teamId ? 0 : 1;
      if (aEnemy !== bEnemy) return aEnemy - bEnemy;
      return Math.hypot(a.x - selfX, a.y - selfY) - Math.hypot(b.x - selfX, b.y - selfY);
    })
    .slice(0, 12);

  const orderedMines = [...activeMines]
    .sort((a, b) => Math.hypot(a.x - selfX, a.y - selfY) - Math.hypot(b.x - selfX, b.y - selfY))
    .slice(0, Math.max(0, S.MAX_ENTITIES - orderedChars.length));

  const entities = [];
  let tokIdx = 0;

  for (let i = 0; i < orderedChars.length && tokIdx < S.MAX_ENTITIES; i++, tokIdx++) {
    const e = orderedChars[i];
    const ex = e.centerX ?? e.x;
    const ey = e.centerY ?? e.y - 22;
    const dx = ex - selfX;
    const dy = ey - selfY;
    const dist = Math.hypot(dx, dy);
    const bearing = Math.atan2(dy, dx);
    const isAlly = e.teamId === character.teamId;
    const isEnemy = !isAlly;
    const directLos = rayClear(scene, selfX, selfY, ex, ey, 16) ? 1.0 : 0.0;

    const base = tokIdx * S.ENTITY_DIM;
    entityTokens[base + 0] = clamp(dx / 600, -3, 3);
    entityTokens[base + 1] = clamp(dy / 400, -2, 2);
    entityTokens[base + 2] = clamp(dist / 800, 0, 3);
    entityTokens[base + 3] = Math.sin(bearing);
    entityTokens[base + 4] = Math.cos(bearing);
    entityTokens[base + 5] = clamp((e.hp || 0) / Math.max(1, e.maxHp || 100), 0, 2);
    entityTokens[base + 6] = isAlly ? 1.0 : 0.0;
    entityTokens[base + 7] = isEnemy ? 1.0 : 0.0;
    entityTokens[base + 8] = 0.0;
    entityTokens[base + 9] = clamp((wy - e.y) / 300, -0.5, 2.0);
    entityTokens[base + 10] = directLos;
    entityTokens[base + 11] = e.grounded ? 1.0 : 0.0;
    entityTokens[base + 12] = clamp((wind / 200) * (dx >= 0 ? 1 : -1), -2, 2);
    entityTokens[base + 13] = clamp((teamAliveCounts[e.teamId] || 1) / 4, 0, 1);
    entityTokens[base + 14] = clamp(myTeamAlive / 4, 0, 1);
    entityTokens[base + 15] = 1.0;

    entityMask[tokIdx] = 1.0;
    entities.push({ ref: e, x: ex, y: ey, isEnemy, isAlly, isMine: false });
  }

  for (let i = 0; i < orderedMines.length && tokIdx < S.MAX_ENTITIES; i++, tokIdx++) {
    const m = orderedMines[i];
    const dx = m.x - selfX;
    const dy = m.y - selfY;
    const dist = Math.hypot(dx, dy);
    const bearing = Math.atan2(dy, dx);
    const base = tokIdx * S.ENTITY_DIM;
    entityTokens[base + 0] = clamp(dx / 600, -3, 3);
    entityTokens[base + 1] = clamp(dy / 400, -2, 2);
    entityTokens[base + 2] = clamp(dist / 800, 0, 3);
    entityTokens[base + 3] = Math.sin(bearing);
    entityTokens[base + 4] = Math.cos(bearing);
    entityTokens[base + 8] = 1.0;
    entityTokens[base + 9] = clamp((wy - m.y) / 300, -0.5, 2.0);
    entityTokens[base + 15] = 1.0;

    entityMask[tokIdx] = 1.0;
    entities.push({ ref: m, x: m.x, y: m.y, isEnemy: false, isAlly: false, isMine: true });
  }

  return {
    globalFeat,
    localGrid,
    mapGrid,
    goalMask,
    entityTokens,
    entityMask,
    weaponFeats,
    weaponMask,
    entities,
    selfGoalCell,
  };
}
