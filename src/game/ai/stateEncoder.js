'use strict';

/**
 * Permutation-Invariant Battlefield State Encoder (SCRP v3) for the Neural AI Policy.
 *
 * Produces compact Float32Array tensors consumed identically by the pure-JS browser
 * inference engine (`neuralInference.js`) and the offline PyTorch trainer:
 *   - `globalFeat`   [72]        : wind, gravity, actor status, species, ammo, safety,
 *                                  24-ray lidar, endgame survival & cover-shelter metrics
 *   - `localGrid`    [3, 16, 16] : ego-centric high-res terrain/water/entity patch (±192px)
 *   - `globalGrid`   [3, 12, 24] : full-arena terrain & team presence overview
 *   - `entityTokens` [16, 32]    : relative kinematics, LOS, high-arc, cluster, water risk, 8-pt ridge profile
 *   - `entityMask`   [16]        : 1.0 for valid tokens, 0.0 for padding
 *   - `weaponFeats`  [9, 16]     : explicit weapon physics descriptors (speed, gravity, wind, kind, blast, dmg)
 *   - `weaponMask`   [9]         : 1.0 for usable weapon slots (respecting ammo & multi-shot lock)
 */

import { WORLD_W, WORLD_H, WATER_Y, GRAVITY, ALL_SPECIES_IDS } from '../constants.js';
import { NEURAL_AI_SPEC } from './neuralConfig.js';

const SPECIES_INDEX = Object.freeze(
  Object.fromEntries(ALL_SPECIES_IDS.map((id, idx) => [id, idx]))
);

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

/**
 * Checks whether taking a step of `lookAheadPx` in direction `dir` stays safely on land
 * above water. Used both as a state feature and as a terrain safety guard during walking.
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

/**
 * Traces a realistic walkable/jumpable terrain path from `(startX, startY)` in direction `dir`
 * for up to `maxDistPx`, returning the furthest reachable safe ground point `{ x, y, dist, neededJump }`.
 */
export function traceReachableTerrainPoint(scene, startX, startY, dir, maxDistPx, allowJump = true) {
  const terrain = scene?.terrainPhysics;
  if (!terrain || !dir || maxDistPx <= 0) {
    return { x: startX, y: startY, dist: 0, neededJump: false };
  }
  const W = scene.worldW || WORLD_W;
  const wy = scene.waterY || WATER_Y;
  const stepPx = 14;
  let cx = startX;
  let cy = startY;
  let walked = 0;
  let neededJump = false;

  const maxClimbUp = allowJump ? 52 : 24;
  const maxDropDown = 72;

  while (walked + stepPx <= maxDistPx) {
    const nx = cx + dir * stepPx;
    if (nx < 46 || nx > W - 46) break;

    let ny = terrain.findGroundNear ? terrain.findGroundNear(nx, cy, maxClimbUp, maxDropDown) : null;
    if (ny === null) break;
    if (ny >= wy - 44) break;

    // Check head clearance at destination
    if (terrain.isSolid(nx, ny - 20)) break;

    const dyUp = cy - ny;
    if (dyUp > 20) {
      if (!allowJump) break;
      neededJump = true;
    }

    cx = nx;
    cy = ny;
    walked += stepPx;
  }

  return { x: cx, y: cy, dist: walked, neededJump };
}

export function measureCliffDrop(scene, character, dir, distPx = 44) {
  const terrain = scene?.terrainPhysics;
  if (!terrain) return 0;
  const W = scene.worldW || WORLD_W;
  const wy = scene.waterY || WATER_Y;
  const nx = character.x + dir * distPx;
  if (nx < 36 || nx > W - 36) return 1.0;
  const nearY = terrain.findGroundNear ? terrain.findGroundNear(nx, character.y, 32, 160) : null;
  const gy = nearY !== null ? nearY : terrain.findTopGroundY ? terrain.findTopGroundY(nx) : null;
  if (gy === null || gy >= wy - 20) return 1.0;
  return clamp((gy - character.y) / 140, 0, 1);
}

export function rayClear(scene, x1, y1, x2, y2, stepPx = 14) {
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
 * Evaluates defensive exposure at ground point `(gx, gy)` against a list of alive enemies.
 * Returns `{ exposure: 0..1, expectedCounterDmg, losCount, coverScore: 0..1 }`.
 * Lower exposure / higher coverScore means the Scrap is tucked behind a hill, dip,
 * overhang, or wooden barrier where enemies cannot easily hit it next turn.
 */
export function evaluatePositionCover(scene, gx, gy, enemies, activeMines = []) {
  const terrain = scene?.terrainPhysics;
  const wy = scene?.waterY || WATER_Y;
  const cx = gx;
  const cy = gy - 22;

  if (!enemies || enemies.length === 0) {
    return { exposure: 0, expectedCounterDmg: 0, losCount: 0, coverScore: 1 };
  }

  let losCount = 0;
  let highArcCount = 0;
  let maxThreatDmg = 0;
  let sumThreat = 0;

  for (let i = 0; i < enemies.length; i++) {
    const e = enemies[i];
    const ex = e.centerX ?? e.x;
    const ey = e.centerY ?? e.y - 22;
    const dist = Math.hypot(ex - cx, ey - cy);
    const hasLos = rayClear(scene, ex, ey, cx, cy, 16);
    const midX = (ex + cx) * 0.5;
    const apexY = Math.min(ey, cy) - clamp(dist * 0.40, 90, 290);
    const hasHighArc =
      rayClear(scene, ex, ey, midX, apexY, 22) && rayClear(scene, midX, apexY, cx, cy, 22);

    let threat = 0;
    if (hasLos) {
      losCount++;
      // Direct LOS exposes Scrap to wind-proof Slingshot x2 (48 dmg) / Sniper (64) / Rocket (45)
      threat = dist < 130 ? 52 : dist < 520 ? 44 : 36;
    } else if (hasHighArc) {
      highArcCount++;
      // Indirect lob is harder to land, especially if Scrap is behind a tall ridge or dip
      threat = dist < 240 ? 28 : dist < 600 ? 20 : 12;
    } else {
      // Sheltered under overhang / deep behind tall wall
      threat = 5;
    }

    // Extra danger if standing right near water (knock-in risk)
    if (wy - gy < 120) threat += 16;
    if (threat > maxThreatDmg) maxThreatDmg = threat;
    sumThreat += threat;
  }

  // Proximity mine hazard penalty
  for (let i = 0; i < activeMines.length; i++) {
    const m = activeMines[i];
    const md = Math.hypot(m.x - cx, m.y - cy);
    if (md < 125) {
      maxThreatDmg += (125 - md) * 0.55;
    }
  }

  // Local flanking terrain shelter bonus (solid ground walls slightly above feet on left or right)
  let flankCover = 0;
  if (terrain) {
    if (terrain.isSolid(cx - 26, cy - 4) || terrain.isSolid(cx - 40, cy - 12)) flankCover += 0.14;
    if (terrain.isSolid(cx + 26, cy - 4) || terrain.isSolid(cx + 40, cy - 12)) flankCover += 0.14;
    if (terrain.isSolid(cx, cy - 48) || terrain.isSolid(cx, cy - 72)) flankCover += 0.22; // roof/overhang
  }

  const exposure = clamp((losCount * 1.0 + highArcCount * 0.42) / Math.max(1, enemies.length) - flankCover * 0.5, 0, 1);
  // Multi-enemy danger scales primarily with the strongest single counter-attacker + slight pressure from extra enemies
  const expectedCounterDmg = Math.max(0, maxThreatDmg + Math.max(0, sumThreat - maxThreatDmg) * 0.18 - flankCover * 18);
  const coverScore = clamp(1 - exposure, 0, 1);
  return { exposure, expectedCounterDmg, losCount, coverScore };
}

function castLidarRay(terrain, x, y, angle, maxDist = 240, stepPx = 12) {
  if (!terrain) return 1.0;
  const dx = Math.cos(angle);
  const dy = Math.sin(angle);
  for (let d = 16; d <= maxDist; d += stepPx) {
    if (terrain.isSolid(x + dx * d, y + dy * d)) {
      return clamp((d - 12) / maxDist, 0, 1);
    }
  }
  return 1.0;
}

function measureOverheadClearance(terrain, x, y, maxHeight = 140) {
  if (!terrain) return 1;
  for (let dy = 18; dy <= maxHeight; dy += 16) {
    if (terrain.isSolid(x, y - dy)) return clamp((dy - 18) / maxHeight, 0, 1);
  }
  return 1;
}

function sampleRidgeAboveLine(terrain, sx, lineY, wy) {
  if (!terrain) return -1.0;
  const topY = terrain.findTopGroundY ? terrain.findTopGroundY(sx) : null;
  if (topY === null || topY >= wy) return -1.0;
  let effY = topY;
  if (terrain.isSolid(sx, lineY)) {
    let y = lineY;
    while (y > 20 && terrain.isSolid(sx, y - 12)) y -= 12;
    effY = Math.min(effY, y);
  }
  return clamp((lineY - effY) / 240, -1.5, 1.5);
}

/**
 * Encodes the full observable battlefield state from `character`'s perspective.
 *
 * @param {object} scene - BattleScene or HeadlessBattleSimulator.
 * @param {object} character - Active AI-controlled character.
 * @param {{ isRetreatPhase?: boolean }} [opts]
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
  const globalGrid = new Float32Array(S.GLOBAL_MAP_C * S.GLOBAL_MAP_H * S.GLOBAL_MAP_W);
  const entityTokens = new Float32Array(S.MAX_ENTITIES * S.ENTITY_DIM);
  const entityMask = new Float32Array(S.MAX_ENTITIES);
  const weaponFeats = new Float32Array(S.N_WEAPONS * S.WEAPON_DIM);
  const weaponMask = new Float32Array(S.N_WEAPONS);

  const aliveChars = (scene.characters || []).filter((c) => c && c.alive);
  const activeMines = (scene.weapons?.mines || []).filter((m) => m && m.alive);
  const aliveEnemies = aliveChars.filter((c) => c.teamId !== character.teamId);
  const myTeamAlive = aliveChars.filter((c) => c.teamId === character.teamId).length;

  let nearestMineDx = 0;
  let nearestMineDy = 0;
  let nearestMineDist = 250;
  for (let i = 0; i < activeMines.length; i++) {
    const m = activeMines[i];
    const d = Math.hypot(m.x - selfX, m.y - selfY);
    if (d < nearestMineDist) {
      nearestMineDist = d;
      nearestMineDx = m.x - selfX;
      nearestMineDy = m.y - selfY;
    }
  }

  // 1. Global context vector (72 floats: 40 base + 24-ray lidar + 8 tactical/endgame channels)
  globalFeat[0] = clamp(wind / 200, -2, 2);
  globalFeat[1] = clamp(gravityScale - 1.0, -1, 1.5);
  globalFeat[2] = clamp((wy - character.y) / 400, -0.5, 2.0);
  globalFeat[3] = clamp((character.x / W) * 2 - 1, -1, 1);
  globalFeat[4] = clamp((character.y / H) * 2 - 1, -1, 1);
  globalFeat[5] = clamp((character.hp || 0) / Math.max(1, character.maxHp || 100), 0, 2);
  globalFeat[6] = character.facing >= 0 ? 1 : -1;
  globalFeat[7] = character.grounded ? 1 : 0;
  globalFeat[8] = isWalkStepSafe(scene, character, -1, 28) ? 1 : 0;
  globalFeat[9] = isWalkStepSafe(scene, character, 1, 28) ? 1 : 0;
  globalFeat[10] = measureCliffDrop(scene, character, -1, 44);
  globalFeat[11] = measureCliffDrop(scene, character, 1, 44);
  globalFeat[12] = clamp((scene.turnNumber || 0) / 40, 0, 2);
  globalFeat[13] = clamp((scene.shotsRemainingThisTurn || 1) / 2, 0, 1);
  globalFeat[14] = scene._multiShotActive ? 1 : 0;
  globalFeat[15] = opts.isRetreatPhase ? 1 : 0;

  const spIdx = SPECIES_INDEX[character.species] ?? 0;
  globalFeat[16 + spIdx] = 1.0;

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
    globalFeat[26 + i] = ammoNorm;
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

  globalFeat[35] = nearestMineDist < 250 ? clamp(nearestMineDx / 250, -1, 1) : 0;
  globalFeat[36] = nearestMineDist < 250 ? clamp(nearestMineDy / 250, -1, 1) : 0;
  globalFeat[37] = nearestMineDist < 250 ? 1.0 : 0.0;
  globalFeat[38] = measureOverheadClearance(terrain, selfX, selfY, 140);
  const sdTurn = scene.rules?.suddenDeathTurn || 0;
  globalFeat[39] = sdTurn > 0 && (scene.turnNumber || 0) >= sdTurn ? 1.0 : 0.0;

  // 24-ray local obstacle lidar (every 15 deg from -PI to +PI)
  for (let r = 0; r < 24; r++) {
    const ang = -Math.PI + (r / 24) * Math.PI * 2;
    globalFeat[40 + r] = castLidarRay(terrain, selfX, selfY, ang, 240, 12);
  }

  // 8 new tactical positioning, cover & endgame survival channels [64..71]
  const curCov = evaluatePositionCover(scene, character.x, character.y, aliveEnemies, activeMines);
  const leftReach = traceReachableTerrainPoint(scene, character.x, character.y, -1, 170, true);
  const rightReach = traceReachableTerrainPoint(scene, character.x, character.y, 1, 170, true);
  const leftCov = leftReach.dist > 20 ? evaluatePositionCover(scene, leftReach.x, leftReach.y, aliveEnemies, activeMines) : curCov;
  const rightCov = rightReach.dist > 20 ? evaluatePositionCover(scene, rightReach.x, rightReach.y, aliveEnemies, activeMines) : curCov;
  const minEnemyHp = aliveEnemies.reduce((mn, e) => Math.min(mn, e.hp || 100), 999);
  const canOneShotAny = minEnemyHp <= 54 || aliveEnemies.some((e) => wy - e.y < 110) ? 1.0 : 0.0;
  const isLastSurvivor = myTeamAlive <= 1 ? 1.0 : 0.0;
  const isFragileLast = isLastSurvivor > 0.5 && (character.hp || 0) <= 52 ? 1.0 : 0.0;
  const sdUrgency = sdTurn > 0 ? clamp(1 - Math.max(0, sdTurn - (scene.turnNumber || 0)) / 8, 0, 1) : 0;

  globalFeat[64] = clamp(myTeamAlive / 4, 0, 1);
  globalFeat[65] = clamp(aliveEnemies.length / 4, 0, 1);
  globalFeat[66] = isLastSurvivor;
  globalFeat[67] = isFragileLast;
  globalFeat[68] = curCov.exposure;
  globalFeat[69] = leftCov.coverScore;
  globalFeat[70] = rightCov.coverScore;
  globalFeat[71] = canOneShotAny * 0.65 + sdUrgency * 0.35;

  // 2. Local ego-centric high-res grid [3, 16, 16] (±192px around actor)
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

  // 3. Global arena overview grid [3, 12, 24]
  const gh = S.GLOBAL_MAP_H;
  const gw = S.GLOBAL_MAP_W;
  const gPlane = gh * gw;
  const mapTop = 60;
  const mapSpanY = Math.max(200, wy + 40 - mapTop);
  for (let r = 0; r < gh; r++) {
    const wySample = mapTop + ((r + 0.5) / gh) * mapSpanY;
    for (let c = 0; c < gw; c++) {
      const wxSample = ((c + 0.5) / gw) * W;
      if (terrain && terrain.isSolid(wxSample, wySample)) {
        globalGrid[r * gw + c] = 1.0;
      }
    }
  }
  const stampGlobal = (wx, wyPos, chOffset, val) => {
    const c = clamp(Math.floor((wx / W) * gw), 0, gw - 1);
    const r = clamp(Math.floor(((wyPos - mapTop) / mapSpanY) * gh), 0, gh - 1);
    globalGrid[chOffset * gPlane + r * gw + c] = clamp(globalGrid[chOffset * gPlane + r * gw + c] + val, 0, 1);
  };
  for (let i = 0; i < aliveChars.length; i++) {
    const ch = aliveChars[i];
    const cx = ch.centerX ?? ch.x;
    const cy = ch.centerY ?? ch.y - 22;
    if (ch === character) stampGlobal(cx, cy, 2, 1.0);
    else if (ch.teamId === character.teamId) stampGlobal(cx, cy, 2, 0.5);
    else stampGlobal(cx, cy, 1, 0.75);
  }

  // 4. Entity tokens (up to 12 alive characters sorted enemy-first by distance, plus up to 4 mines)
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

    const directLos = rayClear(scene, selfX, selfY, ex, ey, 14) ? 1.0 : 0.0;
    const midX = (selfX + ex) * 0.5;
    const apexY = Math.min(selfY, ey) - clamp(dist * 0.42, 95, 310);
    const highArcClear =
      rayClear(scene, selfX, selfY, midX, apexY, 20) && rayClear(scene, midX, apexY, ex, ey, 20) ? 1.0 : 0.0;

    let allyNear = 0;
    let enemyCluster = 0;
    for (let j = 0; j < aliveChars.length; j++) {
      const o = aliveChars[j];
      if (o.teamId === character.teamId) {
        if (Math.abs((o.centerX ?? o.x) - ex) < 165) allyNear = 1.0;
      } else if (o !== e && Math.hypot((o.centerX ?? o.x) - ex, (o.centerY ?? o.y) - ey) < 95) {
        enemyCluster += 1;
      }
    }

    const base = tokIdx * S.ENTITY_DIM;
    entityTokens[base + 0] = clamp(dx / 600, -3, 3);
    entityTokens[base + 1] = clamp(dy / 400, -2, 2);
    entityTokens[base + 2] = clamp(dist / 800, 0, 3);
    entityTokens[base + 3] = bearing / Math.PI;
    entityTokens[base + 4] = clamp((e.hp || 0) / Math.max(1, e.maxHp || 100), 0, 2);
    entityTokens[base + 5] = 0.0;
    entityTokens[base + 6] = isAlly ? 1.0 : 0.0;
    entityTokens[base + 7] = isEnemy ? 1.0 : 0.0;
    entityTokens[base + 8] = 0.0;
    entityTokens[base + 9] = clamp((wy - e.y) / 300, -0.5, 2.0);
    entityTokens[base + 10] = directLos;
    entityTokens[base + 11] = highArcClear;
    entityTokens[base + 12] = e.grounded ? 1.0 : 0.0;
    entityTokens[base + 13] = Math.sin(bearing);
    entityTokens[base + 14] = Math.cos(bearing);
    entityTokens[base + 15] = clamp((wind / 200) * (dx >= 0 ? 1 : -1), -2, 2);
    entityTokens[base + 16] = allyNear;
    entityTokens[base + 17] = clamp(enemyCluster / 3, 0, 1);
    entityTokens[base + 18] = measureCliffDrop(scene, e, -1, 56);
    entityTokens[base + 19] = measureCliffDrop(scene, e, 1, 56);
    entityTokens[base + 20] = (e.hp || 0) <= 50 ? 1.0 : 0.0;
    entityTokens[base + 21] = clamp((teamAliveCounts[e.teamId] || 1) / 4, 0, 1);
    entityTokens[base + 22] = dist < 130 ? 1.0 : 0.0;
    entityTokens[base + 23] = 1.0;

    for (let k = 0; k < 8; k++) {
      const t = (k + 1) / 9;
      const sx = selfX + dx * t;
      const ly = selfY + dy * t;
      entityTokens[base + 24 + k] = sampleRidgeAboveLine(terrain, sx, ly, wy);
    }

    entityMask[tokIdx] = 1.0;
    entities.push({ ref: e, x: ex, y: ey, isEnemy, isAlly, isMine: false, allyNear: allyNear > 0.5 });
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
    entityTokens[base + 3] = bearing / Math.PI;
    entityTokens[base + 8] = 1.0;
    entityTokens[base + 9] = clamp((wy - m.y) / 300, -0.5, 2.0);
    entityTokens[base + 13] = Math.sin(bearing);
    entityTokens[base + 14] = Math.cos(bearing);
    entityTokens[base + 22] = dist < 130 ? 1.0 : 0.0;
    entityTokens[base + 23] = 1.0;
    entityMask[tokIdx] = 1.0;
    entities.push({ ref: m, x: m.x, y: m.y, isEnemy: false, isAlly: false, isMine: true, allyNear: false });
  }

  return {
    globalFeat,
    localGrid,
    globalGrid,
    entityTokens,
    entityMask,
    weaponFeats,
    weaponMask,
    entities,
  };
}
