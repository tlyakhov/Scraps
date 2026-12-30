'use strict';

/**
 * Offline Exact-Physics Oracle Dataset Harvester (JSC) for SCRP v2 PyTorch Training.
 *
 * Strictly an OFFLINE training tool (`tools/train_ai/`): never imported by `src/`.
 * Runs parallel headless matches across diverse WFC archetypes, winds, gravities, and
 * all 10 species, solving exact physically verified trajectories against `terrainPhysics`
 * so the neural network learns sub-degree aiming, weapon selection, and safe retreats.
 *
 * Usage:
 *   jsc -m tools/train_ai/harvest_oracle.mjs -- <workerId> <numMatches> <baseSeed>
 */

import { HeadlessBattleSimulator } from '../../src/game/headlessBattleSim.js';
import { ALL_SPECIES_IDS, GRAVITY } from '../../src/game/constants.js';
import { WEAPON_CONFIG } from '../../src/sim/weapons/weaponTables.js';
import {
  computeChargedWeaponSpeed,
  computeBoomerangAccel,
} from '../../src/data/physicsConstants.js';
import {
  NEURAL_AI_SPEC,
  MOVE_ACTIONS,
  RETREAT_ACTIONS,
  aimToAngleBinRes,
  powerToBinRes,
  walkToMoveAction,
  retreatToAction,
  wrapAngle,
} from '../../src/game/ai/neuralConfig.js';
import {
  encodeBattleState,
  isWalkStepSafe,
  traceReachableTerrainPoint,
  evaluatePositionCover,
} from '../../src/game/ai/stateEncoder.js';

const B64_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

function bytesToBase64(bytes) {
  let out = '';
  const n = bytes.length;
  for (let i = 0; i < n; i += 3) {
    const b0 = bytes[i];
    const b1 = i + 1 < n ? bytes[i + 1] : 0;
    const b2 = i + 2 < n ? bytes[i + 2] : 0;
    out += B64_CHARS[b0 >> 2];
    out += B64_CHARS[((b0 & 3) << 4) | (b1 >> 4)];
    out += i + 1 < n ? B64_CHARS[((b1 & 15) << 2) | (b2 >> 6)] : '=';
    out += i + 2 < n ? B64_CHARS[b2 & 63] : '=';
  }
  return out;
}

function packObsBase64(obs) {
  const S = NEURAL_AI_SPEC;
  const total =
    S.GLOBAL_DIM +
    S.LOCAL_C * S.LOCAL_H * S.LOCAL_W +
    S.GLOBAL_MAP_C * S.GLOBAL_MAP_H * S.GLOBAL_MAP_W +
    S.MAX_ENTITIES * S.ENTITY_DIM +
    S.MAX_ENTITIES +
    S.N_WEAPONS * S.WEAPON_DIM +
    S.N_WEAPONS;
  const flat = new Float32Array(total);
  let off = 0;
  flat.set(obs.globalFeat, off); off += obs.globalFeat.length;
  flat.set(obs.localGrid, off); off += obs.localGrid.length;
  flat.set(obs.globalGrid, off); off += obs.globalGrid.length;
  flat.set(obs.entityTokens, off); off += obs.entityTokens.length;
  flat.set(obs.entityMask, off); off += obs.entityMask.length;
  flat.set(obs.weaponFeats, off); off += obs.weaponFeats.length;
  flat.set(obs.weaponMask, off);
  return bytesToBase64(new Uint8Array(flat.buffer));
}

function makeRng(seed) {
  let s = (seed >>> 0) || 1;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

/**
 * Simulates one projectile trajectory matching `src/game/projectiles.js` physics.
 */
function simulateTrajectory(scene, shooter, weapon, worldAngle, powerRatio, startX, startY) {
  const terrain = scene.terrainPhysics;
  const W = scene.worldW || 1920;
  const wy = scene.waterY || 960;
  const wind = scene.wind || 0;
  const g = scene.gravity || GRAVITY;
  const facing = Math.cos(worldAngle) >= 0 ? 1 : -1;

  const clampedP = clamp(powerRatio, WEAPON_CONFIG.PROJECTILE_MIN_POWER, 1.0);
  const speed = weapon.instantFire
    ? weapon.maxSpeed || 1380
    : computeChargedWeaponSpeed(weapon, clampedP);

  const muzzleDist = WEAPON_CONFIG.SPAWN_MUZZLE_DIST || 28;
  let x = startX + Math.cos(worldAngle) * muzzleDist;
  let y = startY + Math.sin(worldAngle) * muzzleDist;

  // Immediate muzzle terrain collision check
  if (terrain && (terrain.isSolid(startX + Math.cos(worldAngle) * 14, startY + Math.sin(worldAngle) * 14) || terrain.isSolid(x, y))) {
    return { hit: true, x, y, hitTerrain: true, water: false, t: 0 };
  }

  let vx = Math.cos(worldAngle) * speed;
  let vy = Math.sin(worldAngle) * speed;
  const ax = wind * (weapon.windFactor ?? 0) + (weapon.kind === 'boomerang' ? computeBoomerangAccel(worldAngle, facing, clampedP) : 0);
  const ay = g * (weapon.gravityFactor ?? 1);
  const bounces = Boolean(weapon.bounces);
  const rest = weapon.restitution ?? 0.55;
  const maxT = weapon.fuse ? Math.min(weapon.fuse, 3.8) : 3.4;
  const dt = 1 / 45;

  const aliveChars = (scene.characters || []).filter((c) => c && c.alive);
  let t = 0;

  while (t < maxT) {
    vx += ax * dt;
    vy += ay * dt;
    const nx = x + vx * dt;
    const ny = y + vy * dt;
    t += dt;

    if (nx < -40 || nx > W + 40 || ny > wy + 12) {
      return { hit: false, x: nx, y: ny, water: true, t };
    }

    // Check direct hit on characters (skip shooter for first 0.14s)
    const subSteps = Math.max(1, Math.ceil(Math.hypot(nx - x, ny - y) / 14));
    for (let s = 1; s <= subSteps; s++) {
      const f = s / subSteps;
      const sx = x + (nx - x) * f;
      const sy = y + (ny - y) * f;

      for (let i = 0; i < aliveChars.length; i++) {
        const ch = aliveChars[i];
        if (ch === shooter && t < 0.14) continue;
        const cx = ch.centerX ?? ch.x;
        const cy = ch.centerY ?? ch.y - 22;
        if (Math.hypot(sx - cx, sy - cy) < 23) {
          if (!bounces) return { hit: true, x: sx, y: sy, directChar: ch, water: false, t };
        }
      }

      if (terrain && terrain.isSolid(sx, sy)) {
        if (!bounces) {
          return { hit: true, x: sx, y: sy, hitTerrain: true, water: false, t };
        }
        // Approximate surface normal & bounce
        let nrmX = 0;
        let nrmY = 0;
        for (let oy = -8; oy <= 8; oy += 8) {
          for (let ox = -8; ox <= 8; ox += 8) {
            if (ox === 0 && oy === 0) continue;
            if (!terrain.isSolid(sx + ox, sy + oy)) {
              nrmX += ox;
              nrmY += oy;
            }
          }
        }
        const nLen = Math.hypot(nrmX, nrmY);
        if (nLen > 0.01) {
          nrmX /= nLen;
          nrmY /= nLen;
        } else {
          nrmX = 0;
          nrmY = -1;
        }
        const dot = vx * nrmX + vy * nrmY;
        if (dot < 0) {
          vx = (vx - 2 * dot * nrmX) * rest;
          vy = (vy - 2 * dot * nrmY) * rest;
        }
        x = sx + nrmX * 4;
        y = sy + nrmY * 4;
        break;
      }
      if (s === subSteps) {
        x = nx;
        y = ny;
      }
    }
  }

  return { hit: bounces, x, y, water: false, t };
}

/**
 * Evaluates expected tactical score of an explosion at `(ex, ey)` with `weapon`.
 */
function scoreExplosion(scene, shooter, weapon, ex, ey, startX, startY) {
  const rad = Math.max(24, weapon.blastRadius || 64);
  const baseDmg = weapon.damage || 40;
  const mult =
    weapon.kind === 'cluster' ? 1.55 :
    weapon.kind === 'napalm' ? 1.8 :
    weapon.kind === 'dart' ? (weapon.shotsPerTurn || 1) :
    weapon.kind === 'spread' ? 1.65 : 1.0;
  const wy = scene.waterY || 960;
  const aliveChars = (scene.characters || []).filter((c) => c && c.alive);

  let enemyScore = 0;
  let selfPenalty = 0;
  let allyPenalty = 0;
  let enemyDmg = 0;

  for (let i = 0; i < aliveChars.length; i++) {
    const ch = aliveChars[i];
    const cx = ch === shooter ? startX : (ch.centerX ?? ch.x);
    const cy = ch === shooter ? startY : (ch.centerY ?? ch.y - 22);
    const d = Math.hypot(cx - ex, cy - ey);
    if (d >= rad + 18) continue;
    const falloff = clamp(1 - Math.max(0, d - 14) / rad, 0.08, 1.0);
    const estDmg = baseDmg * falloff * mult;

    if (ch === shooter) {
      selfPenalty += estDmg * 3.1 + (estDmg >= ch.hp ? 90 : 0);
    } else if (ch.teamId === shooter.teamId) {
      allyPenalty += estDmg * 2.6 + (estDmg >= ch.hp ? 75 : 0);
    } else {
      enemyDmg += estDmg;
      enemyScore += estDmg;
      if (estDmg >= ch.hp) enemyScore += 42;
      // Bonus for blasting an enemy near water/edge
      if (wy - cy < 160 && (weapon.knockback || 0) >= 350) {
        enemyScore += 18 * falloff;
      }
    }
  }

  return { score: enemyScore - selfPenalty - allyPenalty, enemyDmg, selfPenalty, allyPenalty };
}

/**
 * Analytically solves required `(worldAngle, power)` to hit `(tx, ty)` in flight time `T`,
 * then verifies with exact terrain simulation.
 */
function solveBallisticCandidate(scene, shooter, weapon, startX, startY, tx, ty, T) {
  const wind = scene.wind || 0;
  const g = scene.gravity || GRAVITY;
  const ax = wind * (weapon.windFactor ?? 0);
  const ay = g * (weapon.gravityFactor ?? 1);
  const dx = tx - startX;
  const dy = ty - startY;

  const vx = (dx - 0.5 * ax * T * T) / T;
  const vy = (dy - 0.5 * ay * T * T) / T;
  const speed = Math.hypot(vx, vy);
  const minS = weapon.minSpeed ?? 12;
  const maxS = weapon.maxSpeed ?? 1300;
  if (speed < minS * 0.8 || speed > maxS * 1.03) return null;

  const worldAngle = Math.atan2(vy, vx);
  const facing = Math.cos(worldAngle) >= 0 ? 1 : -1;
  const localAngle = facing === 1 ? worldAngle : wrapAngle(Math.PI - worldAngle);
  if (localAngle < -1.42 || localAngle > 1.25) return null;

  const clampedS = clamp(speed, minS, maxS);
  const ratio = clamp((clampedS - minS) / Math.max(1, maxS - minS), 0, 1);
  // Inverse of power^1.5 -> power^(2/3)
  const power = clamp(Math.pow(ratio, 2 / 3), 0.06, 1.0);
  return { facing, aimAngle: localAngle, worldAngle, power };
}

/**
 * Finds the physically optimal `(targetSlot, weaponIdx, facing, aimAngle, power, targetPoint)`
 * from `(startX, startY)` on the current battlefield.
 */
function solveBestAttackFrom(scene, shooter, obs, startX, startY) {
  const terrain = scene.terrainPhysics;
  const wy = scene.waterY || 960;
  const weapons = shooter.weapons || [];
  const enemyEntries = [];
  for (let i = 0; i < obs.entities.length; i++) {
    if (obs.entities[i].isEnemy) enemyEntries.push({ slot: i, ent: obs.entities[i] });
  }
  if (!enemyEntries.length) return null;

  let best = null;
  const consider = (cand) => {
    if (!best || cand.score > best.score) best = cand;
  };

  for (let wIdx = 0; wIdx < weapons.length; wIdx++) {
    if (obs.weaponMask[wIdx] <= 0.5) continue;
    const w = weapons[wIdx];
    if (!w || w.utility) continue;

    // 1. Airstrike (verify all 5 drop columns, strictly avoid hitting allies/self)
    if (w.kind === 'airstrike') {
      for (const { slot, ent } of enemyEntries) {
        if (ent.allyNear) continue;
        let totScore = 0;
        let safe = true;
        for (let b = -2; b <= 2; b++) {
          const bx = clamp(ent.x + b * 44, 60, (scene.worldW || 1920) - 60);
          const gy = terrain?.findTopGroundY ? terrain.findTopGroundY(bx) : ent.y;
          if (gy === null || gy >= wy) continue;
          const sc = scoreExplosion(scene, shooter, w, bx, gy, startX, startY);
          if (sc.selfPenalty > 1 || sc.allyPenalty > 1) { safe = false; break; }
          totScore += sc.score * 0.72;
        }
        if (safe && totScore > 26) {
          const ang = Math.atan2(ent.y - startY, ent.x - startX);
          const facing = Math.cos(ang) >= 0 ? 1 : -1;
          const aimAngle = clamp(facing === 1 ? ang : wrapAngle(Math.PI - ang), -1.42, 1.25);
          consider({
            score: totScore + 6,
            targetSlot: slot,
            weaponIdx: wIdx,
            facing,
            aimAngle,
            power: clamp(ent.x / (scene.worldW || 1920), 0.1, 0.9),
            targetPoint: { x: ent.x, y: ent.y },
          });
        }
      }
      continue;
    }

    // 2. Melee (close-range knock-off / slam)
    if (w.kind === 'melee') {
      const range = (w.range || 68) + 18;
      for (const { slot, ent } of enemyEntries) {
        const d = Math.hypot(ent.x - startX, ent.y - startY);
        if (d <= range) {
          const ang = Math.atan2(ent.y - startY, ent.x - startX);
          const facing = ent.x >= startX ? 1 : -1;
          const aimAngle = clamp(facing === 1 ? ang : wrapAngle(Math.PI - ang), -1.42, 1.25);
          const edgeBonus = wy - ent.y < 180 ? 36 : 0;
          const killBonus = (w.damage || 40) >= (ent.ref.hp || 100) ? 45 : 0;
          consider({
            score: (w.damage || 40) + edgeBonus + killBonus + 12,
            targetSlot: slot,
            weaponIdx: wIdx,
            facing,
            aimAngle,
            power: 0.5,
            targetPoint: null,
          });
        }
      }
      continue;
    }

    // 3. Mine (only if an enemy is very close and we have safe retreat room)
    if (w.kind === 'mine') {
      const canRetreat = isWalkStepSafe(scene, shooter, -1, 30) || isWalkStepSafe(scene, shooter, 1, 30);
      if (!canRetreat) continue;
      for (const { slot, ent } of enemyEntries) {
        const d = Math.hypot(ent.x - startX, ent.y - startY);
        if (d <= 82) {
          const facing = ent.x >= startX ? 1 : -1;
          consider({
            score: (w.damage || 50) * 0.95 + (d < 55 ? 16 : 0),
            targetSlot: slot,
            weaponIdx: wIdx,
            facing,
            aimAngle: -0.25,
            power: 0.4,
            targetPoint: null,
          });
        }
      }
      continue;
    }

    // 4. Walker (walks across ground toward enemy)
    if (w.kind === 'walker') {
      for (const { slot, ent } of enemyEntries) {
        const dx = ent.x - startX;
        const dy = ent.y - startY;
        const d = Math.hypot(dx, dy);
        if (d > 75 && d < 270 && Math.abs(dy) < 95) {
          const dir = dx >= 0 ? 1 : -1;
          if (isWalkStepSafe(scene, shooter, dir, 34)) {
            consider({
              score: (w.damage || 55) * 0.78,
              targetSlot: slot,
              weaponIdx: wIdx,
              facing: dir,
              aimAngle: -0.15,
              power: 0.5,
              targetPoint: null,
            });
          }
        }
      }
      continue;
    }

    // 5. Straight-line Dart (Slingshot / Acacia Dart / Acorn Sniper)
    if (w.kind === 'dart' || w.kind === 'spread') {
      const g = scene.gravity || GRAVITY;
      const spd = w.maxSpeed || 1380;
      for (const { slot, ent } of enemyEntries) {
        const dx = ent.x - startX;
        const dy = ent.y - startY;
        const dist = Math.hypot(dx, dy);
        if (w.kind === 'spread' && dist > 480) continue;
        const tEst = dist / spd;
        const drop = 0.5 * g * (w.gravityFactor ?? 0) * tEst * tEst;
        const baseAng = Math.atan2(dy - drop, dx);
        for (const dAng of [0, -0.045, 0.045, -0.09, 0.09]) {
          const worldAngle = wrapAngle(baseAng + dAng);
          const facing = Math.cos(worldAngle) >= 0 ? 1 : -1;
          const aimAngle = facing === 1 ? worldAngle : wrapAngle(Math.PI - worldAngle);
          if (aimAngle < -1.42 || aimAngle > 1.25) continue;
          const simRes = simulateTrajectory(scene, shooter, w, worldAngle, 1.0, startX, startY);
          if (!simRes.hit) continue;
          const sc = scoreExplosion(scene, shooter, w, simRes.x, simRes.y, startX, startY);
          if (sc.score > 14 && sc.selfPenalty < 1) {
            consider({
              score: sc.score + (w.kind === 'dart' ? 5 : 2),
              targetSlot: slot,
              weaponIdx: wIdx,
              facing,
              aimAngle,
              power: 0.9,
              targetPoint: null,
            });
          }
        }
      }
      continue;
    }

    // 6. Charged Ballistic Projectiles (Rocket, Grenade, Mortar, Cluster, Geyser, Napalm, Boomerang)
    const flightTimes = w.bounces
      ? [0.55, 0.9, 1.3, 1.75, 2.25]
      : [0.32, 0.55, 0.85, 1.2, 1.6, 2.05, 2.55];

    for (const { slot, ent } of enemyEntries) {
      const dist = Math.hypot(ent.x - startX, ent.y - startY);
      const aimOffsets = w.bounces ? [0, -28] : [0, -14];

      for (const yOff of aimOffsets) {
        for (const T of flightTimes) {
          if (T < 0.45 && dist > 500) continue;
          const cand = solveBallisticCandidate(scene, shooter, w, startX, startY, ent.x, ent.y + yOff, T);
          if (!cand) continue;
          const simRes = simulateTrajectory(scene, shooter, w, cand.worldAngle, cand.power, startX, startY);
          if (!simRes.hit) continue;
          const sc = scoreExplosion(scene, shooter, w, simRes.x, simRes.y, startX, startY);
          if (sc.score > 10) {
            consider({
              score: sc.score,
              targetSlot: slot,
              weaponIdx: wIdx,
              facing: cand.facing,
              aimAngle: cand.aimAngle,
              power: cand.power,
              targetPoint: null,
            });
          }
        }
      }
    }
  }

  // Fallback: lob rocket high toward closest enemy without hitting immediate wall
  if (!best || best.score <= 8) {
    const first = enemyEntries[0];
    const facing = first.ent.x >= startX ? 1 : -1;
    const rocketIdx = Math.max(0, weapons.findIndex((w, i) => obs.weaponMask[i] > 0.5 && !w.utility));
    const fallbackAngle = -0.95;
    const worldAngle = facing === 1 ? fallbackAngle : wrapAngle(Math.PI - fallbackAngle);
    const dist = Math.hypot(first.ent.x - startX, first.ent.y - startY);
    const pwr = clamp(0.32 + dist / 1400, 0.35, 0.92);
    best = {
      score: 1,
      targetSlot: first.slot,
      weaponIdx: rocketIdx,
      facing,
      aimAngle: fallbackAngle,
      power: pwr,
      targetPoint: null,
      worldAngle,
    };
  }

  // Fine local polish around best charged shot (+-2.5 deg, +-4% power) for sub-degree bullseyes!
  const bw = weapons[best.weaponIdx];
  if (bw && !bw.instantFire && !bw.targetMap && !bw.utility && best.score > 8) {
    const baseWorld = best.facing === 1 ? best.aimAngle : wrapAngle(Math.PI - best.aimAngle);
    const baseP = best.power;
    for (const da of [-0.04, -0.02, 0.02, 0.04]) {
      for (const dp of [-0.04, 0, 0.04]) {
        const wa = wrapAngle(baseWorld + da);
        const f = Math.cos(wa) >= 0 ? 1 : -1;
        const la = f === 1 ? wa : wrapAngle(Math.PI - wa);
        if (la < -1.42 || la > 1.25) continue;
        const np = clamp(baseP + dp, 0.06, 1.0);
        const simRes = simulateTrajectory(scene, shooter, bw, wa, np, startX, startY);
        if (!simRes.hit) continue;
        const sc = scoreExplosion(scene, shooter, bw, simRes.x, simRes.y, startX, startY);
        if (sc.score > best.score + 0.5) {
          best = {
            ...best,
            score: sc.score,
            facing: f,
            aimAngle: la,
            power: np,
          };
        }
      }
    }
  }

  return best;
}

function chooseBestRetreat(scene, character) {
  const activeMines = (scene.weapons?.mines || []).filter((m) => m && m.alive);
  const enemies = (scene.characters || []).filter((c) => c && c.alive && c.teamId !== character.teamId);
  const curCov = evaluatePositionCover(scene, character.x, character.y, enemies, activeMines);
  let bestIdx = 0;
  let bestUtil = -curCov.expectedCounterDmg + curCov.coverScore * 20;

  for (let i = 1; i < RETREAT_ACTIONS.length; i++) {
    const r = RETREAT_ACTIONS[i];
    const reach = traceReachableTerrainPoint(scene, character.x, character.y, r.dir, r.duration * 100, true);
    if (reach.dist < 24) continue;
    const cov = evaluatePositionCover(scene, reach.x, reach.y, enemies, activeMines);
    const elevBonus = (character.y - reach.y) * 0.03;
    const util = -cov.expectedCounterDmg + cov.coverScore * 24 + elevBonus;
    if (util > bestUtil + 1.8) {
      bestUtil = util;
      bestIdx = i;
    }
  }
  return bestIdx;
}

class OracleHarvestAI {
  constructor(scene, rng, records) {
    this.scene = scene;
    this.rng = rng;
    this.records = records;
    this.state = 'IDLE';
    this.timer = 0;
    this.plan = null;
    this.character = null;
    this._retreatDir = 0;
    this._retreatWalkTimer = 0;
    this._matchSteps = [];
  }

  setDifficulty() {}

  startTurn(character) {
    this.character = character;
    this.state = 'THINK';
    this.timer = 0.06;
    this.plan = null;
    this._retreatDir = 0;
    this._retreatWalkTimer = 0;
  }

  cancel() {
    this.state = 'IDLE';
    this.character = null;
    this.plan = null;
    this._retreatDir = 0;
    this._retreatWalkTimer = 0;
  }

  _planAndRecord(character, allowMove) {
    const obs = encodeBattleState(this.scene, character, { isRetreatPhase: false });
    const selfX = character.centerX ?? character.x;
    const selfY = character.centerY ?? character.y - 22;
    let best = solveBestAttackFrom(this.scene, character, obs, selfX, selfY);
    if (!best) return null;

    const aliveChars = (this.scene.characters || []).filter((c) => c && c.alive);
    const aliveEnemies = aliveChars.filter((c) => c.teamId !== character.teamId);
    const activeMines = (this.scene.weapons?.mines || []).filter((m) => m && m.alive);
    const myTeamAlive = aliveChars.filter((c) => c.teamId === character.teamId).length;
    const isFragileLast = myTeamAlive <= 1 && (character.hp || 100) <= 54;
    const survivalMult = isFragileLast ? 2.0 : myTeamAlive <= 1 ? 1.15 : 0.55;

    const evalSpot = (gx, gy, atk) => {
      const cov = evaluatePositionCover(this.scene, gx, gy, aliveEnemies, activeMines);
      let bestCov = cov;
      for (const rDir of [-1, 1]) {
        const rr = traceReachableTerrainPoint(this.scene, gx, gy, rDir, 180, true);
        if (rr.dist > 24) {
          const rc = evaluatePositionCover(this.scene, rr.x, rr.y, aliveEnemies, activeMines);
          if (rc.expectedCounterDmg < bestCov.expectedCounterDmg) bestCov = rc;
        }
      }
      let nearOrig = Infinity;
      let nearNew = Infinity;
      for (const e of aliveEnemies) {
        nearOrig = Math.min(nearOrig, Math.hypot(e.x - character.x, e.y - character.y));
        nearNew = Math.min(nearNew, Math.hypot(e.x - gx, e.y - gy));
      }
      const approach = !isFragileLast && nearOrig > 260 ? clamp(nearOrig - nearNew, -150, 240) * 0.055 : 0;
      const elev = clamp(character.y - gy, -100, 160) * 0.045;
      const lethalPenalty = isFragileLast && bestCov.expectedCounterDmg >= (character.hp || 100) - 6 ? 85 : 0;
      return (atk?.score || 0) - bestCov.expectedCounterDmg * survivalMult - lethalPenalty + bestCov.coverScore * 16 + approach + elev;
    };

    let moveAction = 0;
    if (allowMove && !this.scene._multiShotActive && aliveEnemies.length > 0) {
      let bestTwoPly = evalSpot(character.x, character.y, best);
      const nearestE = aliveEnemies.reduce((b, e) =>
        Math.hypot(e.x - character.x, e.y - character.y) < Math.hypot(b.x - character.x, b.y - character.y) ? e : b
      );
      const tDir = nearestE.x >= character.x ? 1 : -1;
      const probes = [
        { dir: tDir, dist: 95 },
        { dir: tDir, dist: 195 },
        { dir: -tDir, dist: 95 },
        { dir: -tDir, dist: 195 },
      ];
      for (const pr of probes) {
        const reach = traceReachableTerrainPoint(this.scene, character.x, character.y, pr.dir, pr.dist, true);
        if (reach.dist < 32) continue;
        const movedBest = solveBestAttackFrom(this.scene, character, obs, reach.x, reach.y - 22);
        const val = evalSpot(reach.x, reach.y, movedBest);
        if (val > bestTwoPly + 5) {
          bestTwoPly = val;
          const dur = clamp(reach.dist / 98 + (reach.neededJump ? 0.3 : 0.1), 0.45, 2.4);
          moveAction = walkToMoveAction(pr.dir, dur, reach.neededJump);
        }
      }
    }

    const mv = MOVE_ACTIONS[moveAction];
    const angEnc = aimToAngleBinRes(best.facing, best.aimAngle);
    const pwrEnc = powerToBinRes(best.power);

    // Record exact ground-truth training sample (both pre-move and post-move shots!)
    if (!allowMove || moveAction === 0) {
      this._matchSteps.push({
        teamId: character.teamId,
        obs: packObsBase64(obs),
        move: allowMove ? moveAction : 0,
        targetSlot: best.targetSlot,
        weapon: best.weaponIdx,
        angleBin: angEnc.bin,
        angleRes: Number(angEnc.res.toFixed(4)),
        powerBin: pwrEnc.bin,
        powerRes: Number(pwrEnc.res.toFixed(4)),
        retreat: -1,
        val: 0,
      });
    } else {
      // Record the move decision at pre-move state too
      this._matchSteps.push({
        teamId: character.teamId,
        obs: packObsBase64(obs),
        move: moveAction,
        targetSlot: best.targetSlot,
        weapon: best.weaponIdx,
        angleBin: angEnc.bin,
        angleRes: Number(angEnc.res.toFixed(4)),
        powerBin: pwrEnc.bin,
        powerRes: Number(pwrEnc.res.toFixed(4)),
        retreat: -1,
        val: 0,
      });
    }

    // Add tiny opponent-only scatter on teamB so matches explore diverse cratered states
    let execAngle = best.aimAngle;
    let execPower = best.power;
    if (character.teamId === 'teamB' && this.rng() < 0.35) {
      execAngle = clamp(execAngle + (this.rng() - 0.5) * 0.14, -1.42, 1.25);
      execPower = clamp(execPower + (this.rng() - 0.5) * 0.12, 0.08, 1.0);
    }

    return {
      weaponIdx: best.weaponIdx,
      facing: best.facing,
      aimAngle: execAngle,
      power: execPower,
      targetPoint: best.targetPoint,
      walkDir: mv.dir,
      walkDuration: mv.duration,
      jump: mv.jump,
    };
  }

  startRetreat(character) {
    this.character = character;
    this._retreatDir = 0;
    this._retreatWalkTimer = 0;
    if (!character || !character.alive) return;

    const rIdx = chooseBestRetreat(this.scene, character);
    const obs = encodeBattleState(this.scene, character, { isRetreatPhase: true });
    this._matchSteps.push({
      teamId: character.teamId,
      obs: packObsBase64(obs),
      move: -1,
      targetSlot: -1,
      weapon: -1,
      angleBin: -1,
      angleRes: 0,
      powerBin: -1,
      powerRes: 0,
      retreat: rIdx,
      val: 0,
    });

    const r = RETREAT_ACTIONS[rIdx];
    if (r.dir !== 0 && isWalkStepSafe(this.scene, character, r.dir, 26)) {
      this._retreatDir = r.dir;
      this._retreatWalkTimer = r.duration;
    }
  }

  updateRetreat(dt) {
    const s = this.character;
    if (!s || !s.alive || this._retreatDir === 0 || this._retreatWalkTimer <= 0) return;
    if (s.isRagdoll || s.isTumbling || s.isKnocked || !s.grounded) return;
    if (!isWalkStepSafe(this.scene, s, this._retreatDir, 26)) {
      this._retreatDir = 0;
      this._retreatWalkTimer = 0;
      return;
    }
    this._retreatWalkTimer -= dt;
    if (!s.walk(this._retreatDir, dt, this.scene.terrainPhysics)) {
      this._retreatDir = 0;
      this._retreatWalkTimer = 0;
    }
  }

  update(dt) {
    if (this.state === 'IDLE' || this.state === 'DONE' || !this.character?.alive) return;
    const s = this.character;
    if (s.isRagdoll || s.isTumbling || s.isKnocked) return;
    const terrain = this.scene.terrainPhysics;

    if (this.state === 'THINK') {
      this.timer -= dt;
      if (this.timer <= 0) {
        this.plan = this._planAndRecord(s, true);
        if (!this.plan) {
          this.state = 'DONE';
          this.scene.endTurnEarly();
          return;
        }
        s.selectWeapon(this.plan.weaponIdx, true);
        if (this.plan.walkDuration > 0.05 && !this.scene._multiShotActive) {
          this.state = 'MOVE';
          this.timer = this.plan.walkDuration;
        } else {
          this.state = 'AIM';
          this.timer = 0.04;
        }
      }
      return;
    }

    if (this.state === 'MOVE') {
      this.timer -= dt;
      const safeAhead = isWalkStepSafe(this.scene, s, this.plan.walkDir, 26);
      const moved = safeAhead ? s.walk(this.plan.walkDir, dt, terrain) : false;
      if (!moved || this.timer <= 0) {
        this.plan = this._planAndRecord(s, false) || this.plan;
        s.selectWeapon(this.plan.weaponIdx, true);
        s.facing = this.plan.facing;
        this.state = 'AIM';
        this.timer = 0.04;
      }
      return;
    }

    if (this.state === 'AIM') {
      s.facing = this.plan.facing;
      s.aimAngle = this.plan.aimAngle;
      this.timer -= dt;
      if (this.timer <= 0) {
        const w = s.getSelectedWeapon();
        if (w && (w.instantFire || w.targetMap)) {
          this.state = 'DONE';
          const fired = this.scene.fireActiveWeapon(1.0, this.plan.targetPoint || null);
          if (fired === false) this.scene.endTurnEarly();
        } else {
          s.isCharging = true;
          s.chargeRatio = 0.05;
          this.state = 'CHARGE';
        }
      }
      return;
    }

    if (this.state === 'CHARGE') {
      s.chargeRatio = Math.min(1, s.chargeRatio + dt * 2.8);
      if (s.chargeRatio >= this.plan.power) {
        const p = s.chargeRatio;
        s.isCharging = false;
        s.chargeRatio = 0;
        this.state = 'DONE';
        const fired = this.scene.fireActiveWeapon(p, null);
        if (fired === false) this.scene.endTurnEarly();
      }
    }
  }
}

const ARCHETYPES = [
  'random', 'classic_hills', 'swiss_cheese', 'archipelago',
  'floating_platforms', 'tiered_cliffs', 'twin_peaks', 'flat_cliff', 'twin_towers',
];

const workerId = Number(arguments[0] || 0);
const numMatches = Number(arguments[1] || 40);
const baseSeed = Number(arguments[2] || 15001);
const rng = makeRng(baseSeed + workerId * 7919);

let totDmg = 0;
let totSelf = 0;
let totSteps = 0;

for (let m = 0; m < numMatches; m++) {
  const seed = baseSeed + workerId * 2000 + m * 67;
  const archetype = ARCHETYPES[Math.floor(rng() * ARCHETYPES.length)];
  const squadSz = rng() < 0.65 ? 2 : 3;
  const pickSp = () => Array.from({ length: 4 }, () => ALL_SPECIES_IDS[Math.floor(rng() * ALL_SPECIES_IDS.length)]);

  const sim = new HeadlessBattleSimulator({
    seed,
    teamCount: 2,
    maxTurns: 30,
    teamSkills: { teamA: 'master', teamB: 'master' },
    teamSpecies: { teamA: pickSp(), teamB: pickSp() },
    rules: {
      mapSize: rng() < 0.7 ? 'compact' : 'standard',
      terrainArchetype: archetype,
      teamACharacterCount: squadSz,
      teamBCharacterCount: squadSz,
      ammoMode: rng() < 0.6 ? 'standard' : 'double',
      windScale: rng() < 0.25 ? 1.5 : 1.0,
      suddenDeathTurn: 18,
    },
  });

  const oracle = new OracleHarvestAI(sim, rng, null);
  sim.ai = oracle;
  const report = sim.runToCompletion();

  const tA = report.teams.find((t) => t.slotId === 'teamA');
  totDmg += tA?.enemyDamage || 0;
  totSelf += tA?.selfDamage || 0;

  for (const st of oracle._matchSteps) {
    st.val = report.winnerSlot === 'draw' ? 0.0 : report.winnerSlot === st.teamId ? 1.0 : -1.0;
    delete st.teamId;
    print(JSON.stringify(st));
    totSteps++;
  }
}

print(JSON.stringify({
  _meta: true,
  workerId,
  matches: numMatches,
  steps: totSteps,
  avgOracleDmgA: Number((totDmg / Math.max(1, numMatches)).toFixed(1)),
  avgOracleSelfA: Number((totSelf / Math.max(1, numMatches)).toFixed(1)),
}));
