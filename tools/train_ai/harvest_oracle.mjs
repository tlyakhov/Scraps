'use strict';

/**
 * Offline Physics Ballistic Bootstrap & Hindsight Value Harvester (JSC) for SCRP v4.
 *
 * Strictly an offline training script (`tools/train_ai/`).
 * Harvests:
 *  1. Exact-physics aiming targets `(targetSlot, weapon, angleBin/Res, powerBin/Res)`
 *  2. Pure hindsight spatial goals `(preGoalCell, retGoalCell)` from real winning
 *     repositioning & retreat destinations (no hand-coded cover/endgame formulas!)
 *  3. Real discounted win/loss value targets for BOTH pre-turn AND post-retreat states,
 *     including randomized-HP endgame & underground cavern matches so `V_theta(s)`
 *     learns survival, cover, and cross-map positioning organically.
 */

import { HeadlessBattleSimulator } from '../../src/game/headlessBattleSim.js';
import { ALL_SPECIES_IDS, GRAVITY } from '../../src/game/constants.js';
import { WEAPON_CONFIG } from '../../src/sim/weapons/weaponTables.js';
import { computeChargedWeaponSpeed, computeBoomerangAccel } from '../../src/data/physicsConstants.js';
import {
  NEURAL_AI_SPEC,
  aimToAngleBinRes,
  powerToBinRes,
  worldToGoalCell,
  wrapAngle,
} from '../../src/game/ai/neuralConfig.js';
import { encodeBattleState, isWalkStepSafe } from '../../src/game/ai/stateEncoder.js';
import { planRouteToGoalCell } from '../../src/game/ai/terrainTraverser.js';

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
    S.MAP_C * S.MAP_H * S.MAP_W +
    S.N_GOAL_CELLS +
    S.MAX_ENTITIES * S.ENTITY_DIM +
    S.MAX_ENTITIES +
    S.N_WEAPONS * S.WEAPON_DIM +
    S.N_WEAPONS;
  const flat = new Float32Array(total);
  let off = 0;
  flat.set(obs.globalFeat, off); off += obs.globalFeat.length;
  flat.set(obs.localGrid, off); off += obs.localGrid.length;
  flat.set(obs.mapGrid, off); off += obs.mapGrid.length;
  flat.set(obs.goalMask, off); off += obs.goalMask.length;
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

function simulateTrajectory(scene, shooter, weapon, worldAngle, powerRatio, startX, startY) {
  const terrain = scene.terrainPhysics;
  const W = scene.worldW || 1920;
  const wy = scene.waterY || 960;
  const wind = scene.wind || 0;
  const g = scene.gravity || GRAVITY;
  const cos = Math.cos(worldAngle);
  const sin = Math.sin(worldAngle);
  const facing = cos >= 0 ? 1 : -1;
  const clampedP = clamp(powerRatio, WEAPON_CONFIG.PROJECTILE_MIN_POWER, 1.0);
  const speed = weapon.instantFire ? weapon.maxSpeed || 1380 : computeChargedWeaponSpeed(weapon, clampedP);

  const muzzleDist = WEAPON_CONFIG.SPAWN_MUZZLE_DIST || 24;
  let x = startX + cos * muzzleDist;
  let y = startY + sin * muzzleDist;
  const bounces = Boolean(weapon.bounces);
  if (terrain) {
    for (let d = 4; d <= muzzleDist; d += 3) {
      const px = startX + cos * d;
      const py = startY + sin * d;
      if (terrain.isSolid(px, py)) {
        if (!bounces) return { hit: true, x: px, y: py };
        x = startX + cos * Math.max(2, d - 4);
        y = startY + sin * Math.max(2, d - 4);
        break;
      }
    }
  }

  let vx = cos * speed;
  let vy = sin * speed;
  const ax = wind * (weapon.windFactor ?? 0) + (weapon.kind === 'boomerang' ? computeBoomerangAccel(worldAngle, facing, clampedP) : 0);
  const ay = g * (weapon.gravityFactor ?? 1);
  const rest = weapon.restitution ?? 0.55;
  const maxT = weapon.fuse ? Math.min(weapon.fuse, 3.6) : 3.1;
  const dt = 1 / 48;
  const aliveChars = (scene.characters || []).filter((c) => c && c.alive);
  let t = 0;

  while (t < maxT) {
    vx += ax * dt;
    vy += ay * dt;
    t += dt;
    const spd = Math.hypot(vx, vy);
    const steps = Math.max(1, Math.min(18, Math.ceil((spd * dt) / 8)));
    const subDt = dt / steps;
    for (let s = 0; s < steps; s++) {
      const nx = x + vx * subDt;
      const ny = y + vy * subDt;
      if (nx < -80 || nx > W + 80 || ny >= wy) return { hit: false, x: nx, y: ny };
      if (terrain && ny > 0 && terrain.isSolid(nx, ny)) {
        if (!bounces) return { hit: true, x: nx, y: ny };
        const norm = terrain.getSurfaceNormal ? terrain.getSurfaceNormal(nx, ny) : { x: 0, y: -1 };
        const dot = vx * norm.x + vy * norm.y;
        if (dot < 0) {
          vx = (vx - 2 * dot * norm.x) * rest;
          vy = (vy - 2 * dot * norm.y) * rest;
        }
        x = nx + norm.x * 3;
        y = ny + norm.y * 3;
        break;
      }
      x = nx;
      y = ny;
    }
    for (let i = 0; i < aliveChars.length; i++) {
      const ch = aliveChars[i];
      if (ch === shooter && t < 0.16) continue;
      if (Math.hypot(x - (ch.centerX ?? ch.x), y - (ch.centerY ?? ch.y - 22)) < 22) {
        if (!bounces) return { hit: true, x, y };
      }
    }
  }
  return { hit: bounces, x, y };
}

function scorePureBlast(scene, shooter, weapon, ex, ey, startX, startY) {
  const rad = Math.max(24, weapon.blastRadius || 64);
  const mult =
    weapon.kind === 'cluster' ? 1.55 :
    weapon.kind === 'napalm' ? 1.75 :
    weapon.kind === 'dart' ? (weapon.shotsPerTurn || 1) :
    weapon.kind === 'spread' ? 1.6 : 1.0;
  const baseDmg = (weapon.damage || 40) * mult;
  const aliveChars = (scene.characters || []).filter((c) => c && c.alive);
  let score = 0;
  let selfPenalty = 0;
  for (const ch of aliveChars) {
    const cx = ch === shooter ? startX : (ch.centerX ?? ch.x);
    const cy = ch === shooter ? startY : (ch.centerY ?? ch.y - 22);
    const d = Math.hypot(cx - ex, cy - ey);
    if (d >= rad + 18) continue;
    const falloff = clamp(1 - Math.max(0, d - 14) / rad, 0.08, 1.0);
    const dmg = baseDmg * falloff;
    if (ch.teamId === shooter.teamId) {
      selfPenalty += dmg * 2.5;
      score -= dmg * 2.5;
    } else {
      score += dmg + (dmg >= (ch.hp || 100) ? 40 : 0);
    }
  }
  return { score, selfPenalty };
}

function solveBallisticCand(scene, weapon, startX, startY, tx, ty, T) {
  const ax = (scene.wind || 0) * (weapon.windFactor ?? 0);
  const ay = (scene.gravity || GRAVITY) * (weapon.gravityFactor ?? 1);
  const vx = (tx - startX - 0.5 * ax * T * T) / T;
  const vy = (ty - startY - 0.5 * ay * T * T) / T;
  const speed = Math.hypot(vx, vy);
  const minS = weapon.minSpeed ?? 12;
  const maxS = weapon.maxSpeed ?? 1300;
  if (speed < minS * 0.8 || speed > maxS * 1.03) return null;
  const worldAngle = Math.atan2(vy, vx);
  const facing = Math.cos(worldAngle) >= 0 ? 1 : -1;
  const aimAngle = facing === 1 ? worldAngle : wrapAngle(Math.PI - worldAngle);
  if (aimAngle < -1.42 || aimAngle > 1.25) return null;
  const ratio = clamp((clamp(speed, minS, maxS) - minS) / Math.max(1, maxS - minS), 0, 1);
  return { facing, aimAngle, worldAngle, power: clamp(Math.pow(ratio, 2 / 3), 0.06, 1.0) };
}

function solvePhysicsAttack(scene, shooter, obs, startX, startY) {
  const terrain = scene.terrainPhysics;
  const wy = scene.waterY || 960;
  const weapons = shooter.weapons || [];
  const enemyEntries = [];
  for (let i = 0; i < obs.entities.length; i++) {
    if (obs.entities[i].isEnemy) enemyEntries.push({ slot: i, ent: obs.entities[i] });
  }
  if (!enemyEntries.length) return null;

  let best = null;
  const consider = (c) => { if (!best || c.score > best.score) best = c; };

  for (let wIdx = 0; wIdx < weapons.length; wIdx++) {
    if (obs.weaponMask[wIdx] <= 0.5) continue;
    const w = weapons[wIdx];
    if (!w || w.utility) continue;

    if (w.kind === 'airstrike') {
      for (const { slot, ent } of enemyEntries) {
        let tot = 0;
        let safe = true;
        for (let b = -2; b <= 2; b++) {
          const bx = clamp(ent.x + b * 44, 60, (scene.worldW || 1920) - 60);
          const gy = terrain?.findTopGroundY ? terrain.findTopGroundY(bx) : ent.y;
          if (gy === null || gy >= wy) continue;
          const sc = scorePureBlast(scene, shooter, w, bx, gy, startX, startY);
          if (sc.selfPenalty > 1) { safe = false; break; }
          tot += sc.score * 0.72;
        }
        if (safe && tot > 24) {
          const ang = Math.atan2(ent.y - startY, ent.x - startX);
          const facing = Math.cos(ang) >= 0 ? 1 : -1;
          consider({
            score: tot + 4, targetSlot: slot, weaponIdx: wIdx, facing,
            aimAngle: clamp(facing === 1 ? ang : wrapAngle(Math.PI - ang), -1.42, 1.25),
            power: clamp(ent.x / (scene.worldW || 1920), 0.1, 0.9),
            targetPoint: { x: ent.x, y: ent.y },
          });
        }
      }
      continue;
    }

    if (w.kind === 'melee') {
      const range = (w.range || 68) + 18;
      for (const { slot, ent } of enemyEntries) {
        if (Math.hypot(ent.x - startX, ent.y - startY) <= range) {
          const facing = ent.x >= startX ? 1 : -1;
          const ang = Math.atan2(ent.y - startY, ent.x - startX);
          consider({
            score: (w.damage || 40) + 18, targetSlot: slot, weaponIdx: wIdx, facing,
            aimAngle: clamp(facing === 1 ? ang : wrapAngle(Math.PI - ang), -1.42, 1.25),
            power: 0.5, targetPoint: null,
          });
        }
      }
      continue;
    }

    if (w.kind === 'mine') {
      if (!isWalkStepSafe(scene, shooter, -1, 30) && !isWalkStepSafe(scene, shooter, 1, 30)) continue;
      for (const { slot, ent } of enemyEntries) {
        if (Math.hypot(ent.x - startX, ent.y - startY) <= 82) {
          consider({
            score: (w.damage || 50) * 0.9, targetSlot: slot, weaponIdx: wIdx,
            facing: ent.x >= startX ? 1 : -1, aimAngle: -0.25, power: 0.4, targetPoint: null,
          });
        }
      }
      continue;
    }

    if (w.kind === 'walker') {
      for (const { slot, ent } of enemyEntries) {
        const dx = ent.x - startX;
        const dy = ent.y - startY;
        if (Math.abs(dx) > 75 && Math.abs(dx) < 260 && Math.abs(dy) < 90 && isWalkStepSafe(scene, shooter, dx >= 0 ? 1 : -1, 34)) {
          consider({
            score: (w.damage || 55) * 0.78, targetSlot: slot, weaponIdx: wIdx,
            facing: dx >= 0 ? 1 : -1, aimAngle: -0.15, power: 0.5, targetPoint: null,
          });
        }
      }
      continue;
    }

    if (w.kind === 'dart' || w.kind === 'spread') {
      const g = scene.gravity || GRAVITY;
      const spd = w.maxSpeed || 1380;
      for (const { slot, ent } of enemyEntries) {
        const dx = ent.x - startX;
        const dy = ent.y - startY;
        const dist = Math.hypot(dx, dy);
        if (w.kind === 'spread' && dist > 460) continue;
        const tEst = dist / spd;
        const drop = 0.5 * g * (w.gravityFactor ?? 0) * tEst * tEst;
        const baseAng = Math.atan2(dy - drop, dx);
        for (const dAng of [0, -0.04, 0.04]) {
          const wa = wrapAngle(baseAng + dAng);
          const facing = Math.cos(wa) >= 0 ? 1 : -1;
          const aimAngle = facing === 1 ? wa : wrapAngle(Math.PI - wa);
          if (aimAngle < -1.42 || aimAngle > 1.25) continue;
          const simRes = simulateTrajectory(scene, shooter, w, wa, 1.0, startX, startY);
          if (!simRes.hit) continue;
          const sc = scorePureBlast(scene, shooter, w, simRes.x, simRes.y, startX, startY);
          if (sc.score > 14 && sc.selfPenalty < 1) {
            consider({ score: sc.score + 4, targetSlot: slot, weaponIdx: wIdx, facing, aimAngle, power: 0.9, targetPoint: null });
          }
        }
      }
      continue;
    }

    const times = w.bounces ? [0.6, 1.05, 1.55, 2.1] : [0.35, 0.65, 1.05, 1.5, 2.05, 2.55];
    for (const { slot, ent } of enemyEntries) {
      const dist = Math.hypot(ent.x - startX, ent.y - startY);
      for (const T of times) {
        if (T < 0.45 && dist > 500) continue;
        const cand = solveBallisticCand(scene, w, startX, startY, ent.x, ent.y - 8, T);
        if (!cand) continue;
        const simRes = simulateTrajectory(scene, shooter, w, cand.worldAngle, cand.power, startX, startY);
        if (!simRes.hit) continue;
        const sc = scorePureBlast(scene, shooter, w, simRes.x, simRes.y, startX, startY);
        if (sc.score > 10) {
          consider({ score: sc.score, targetSlot: slot, weaponIdx: wIdx, facing: cand.facing, aimAngle: cand.aimAngle, power: cand.power, targetPoint: null });
        }
      }
    }
  }

  if (!best || best.score <= 8) {
    const first = enemyEntries[0];
    const facing = first.ent.x >= startX ? 1 : -1;
    const wIdx = Math.max(0, weapons.findIndex((w, i) => obs.weaponMask[i] > 0.5 && !w.utility));
    const dist = Math.hypot(first.ent.x - startX, first.ent.y - startY);
    best = {
      score: 1, targetSlot: first.slot, weaponIdx: wIdx, facing,
      aimAngle: -0.95, power: clamp(0.35 + dist / 1400, 0.35, 0.92), targetPoint: null,
    };
  }
  return best;
}

class BootstrapHarvesterAI {
  constructor(scene, rng) {
    this.scene = scene;
    this.rng = rng;
    this.state = 'IDLE';
    this.timer = 0;
    this.plan = null;
    this.character = null;
    this._retreatDir = 0;
    this._retreatWalkTimer = 0;
    this._steps = [];
  }

  setDifficulty() {}

  startTurn(character) {
    this.character = character;
    this.state = 'THINK';
    this.timer = 0.05;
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

  _pickExploratoryGoalCell(obs, character) {
    const valid = [];
    for (let i = 0; i < obs.goalMask.length; i++) if (obs.goalMask[i] > 0.5) valid.push(i);
    if (!valid.length) return obs.selfGoalCell;
    // Mix staying put (40%) with exploring diverse walkable cells across the arena (60%)
    if (this.rng() < 0.40) return obs.selfGoalCell;
    // 50% pick a cell near a random enemy (encourages cross-map & underground traversal), 50% random walkable cell
    const enemies = obs.entities.filter((e) => e.isEnemy);
    if (enemies.length > 0 && this.rng() < 0.55) {
      const e = enemies[Math.floor(this.rng() * enemies.length)];
      const eCell = worldToGoalCell(e.x, e.y, this.scene.worldW || 1920, this.scene.waterY || 960);
      if (obs.goalMask[eCell] > 0.5) return eCell;
    }
    return valid[Math.floor(this.rng() * valid.length)];
  }

  _planAndRecord(character, allowMove) {
    const obs = encodeBattleState(this.scene, character, { isRetreatPhase: false });
    const selfX = character.centerX ?? character.x;
    const selfY = character.centerY ?? character.y - 22;
    const best = solvePhysicsAttack(this.scene, character, obs, selfX, selfY);
    if (!best) return null;

    let route = null;
    let chosenGoalCell = obs.selfGoalCell;
    if (allowMove && !this.scene._multiShotActive) {
      chosenGoalCell = this._pickExploratoryGoalCell(obs, character);
      if (chosenGoalCell !== obs.selfGoalCell) {
        route = planRouteToGoalCell(this.scene, character, obs.mapGrid, chosenGoalCell, 190);
        if (route.dir === 0) chosenGoalCell = obs.selfGoalCell;
      }
    }

    const angEnc = aimToAngleBinRes(best.facing, best.aimAngle);
    const pwrEnc = powerToBinRes(best.power);

    this._steps.push({
      teamId: character.teamId,
      turnIdx: this.scene.turnNumber || 0,
      isRetreatSample: false,
      obs: packObsBase64(obs),
      preGoalCell: allowMove ? chosenGoalCell : -1,
      retGoalCell: -1,
      targetSlot: best.targetSlot,
      weapon: best.weaponIdx,
      angleBin: angEnc.bin,
      angleRes: Number(angEnc.res.toFixed(4)),
      powerBin: pwrEnc.bin,
      powerRes: Number(pwrEnc.res.toFixed(4)),
      val: 0,
    });

    let execAngle = best.aimAngle;
    let execPower = best.power;
    if (character.teamId === 'teamB' && this.rng() < 0.30) {
      execAngle = clamp(execAngle + (this.rng() - 0.5) * 0.16, -1.42, 1.25);
      execPower = clamp(execPower + (this.rng() - 0.5) * 0.14, 0.08, 1.0);
    }

    return {
      weaponIdx: best.weaponIdx,
      facing: best.facing,
      aimAngle: execAngle,
      power: execPower,
      targetPoint: best.targetPoint,
      walkDir: route ? route.dir : 0,
      walkDuration: route ? route.duration : 0,
      jump: route ? route.jump : false,
    };
  }

  startRetreat(character) {
    this.character = character;
    this._retreatDir = 0;
    this._retreatWalkTimer = 0;
    if (!character || !character.alive) return;

    const obs = encodeBattleState(this.scene, character, { isRetreatPhase: true });
    // Exploratory retreat: sample a safe reachable retreat cell (away from mines if present)
    const activeMines = (this.scene.weapons?.mines || []).filter((m) => m && m.alive);
    const nearMine = activeMines.find((m) => Math.hypot(m.x - character.x, m.y - character.y) < 140);
    let retCell = obs.selfGoalCell;
    let route = { dir: 0, duration: 0, jump: false, endX: character.x, endY: character.y };

    if (nearMine) {
      const awayDir = nearMine.x >= character.x ? -1 : 1;
      const targetX = clamp(character.x + awayDir * 160, 60, (this.scene.worldW || 1920) - 60);
      retCell = worldToGoalCell(targetX, character.y - 16, this.scene.worldW || 1920, this.scene.waterY || 960);
      route = planRouteToGoalCell(this.scene, character, obs.mapGrid, retCell, 180);
    } else if (this.rng() < 0.72) {
      const dir = this.rng() < 0.5 ? -1 : 1;
      const dist = 60 + this.rng() * 140;
      const tx = clamp(character.x + dir * dist, 60, (this.scene.worldW || 1920) - 60);
      retCell = worldToGoalCell(tx, character.y - 16, this.scene.worldW || 1920, this.scene.waterY || 960);
      route = planRouteToGoalCell(this.scene, character, obs.mapGrid, retCell, 190);
      if (route.dir === 0) retCell = obs.selfGoalCell;
    }

    const finalCell = worldToGoalCell(route.endX, route.endY - 16, this.scene.worldW || 1920, this.scene.waterY || 960);
    this._steps.push({
      teamId: character.teamId,
      turnIdx: this.scene.turnNumber || 0,
      isRetreatSample: true,
      obs: packObsBase64(obs),
      preGoalCell: -1,
      retGoalCell: obs.goalMask[finalCell] > 0.5 ? finalCell : obs.selfGoalCell,
      targetSlot: -1,
      weapon: -1,
      angleBin: -1,
      angleRes: 0,
      powerBin: -1,
      powerRes: 0,
      val: 0,
    });

    if (route.dir !== 0 && isWalkStepSafe(this.scene, character, route.dir, 26)) {
      this._retreatDir = route.dir;
      this._retreatWalkTimer = route.duration;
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
        if (!this.plan) { this.state = 'DONE'; this.scene.endTurnEarly(); return; }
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
      const moved = isWalkStepSafe(this.scene, s, this.plan.walkDir, 26) ? s.walk(this.plan.walkDir, dt, terrain) : false;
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
          if (this.scene.fireActiveWeapon(1.0, this.plan.targetPoint || null) === false) this.scene.endTurnEarly();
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
        const p = this.plan.power;
        s.isCharging = false;
        s.chargeRatio = 0;
        this.state = 'DONE';
        if (this.scene.fireActiveWeapon(p, null) === false) this.scene.endTurnEarly();
      }
    }
  }
}

const ARCHETYPES = [
  'random', 'classic_hills', 'swiss_cheese', 'swiss_cheese', 'archipelago',
  'floating_platforms', 'tiered_cliffs', 'twin_peaks', 'flat_cliff', 'twin_towers',
];

const workerId = Number(arguments[0] || 0);
const numMatches = Number(arguments[1] || 40);
const baseSeed = Number(arguments[2] || 31001);
const rng = makeRng(baseSeed + workerId * 7919);

let totSteps = 0;
let totDmg = 0;

for (let m = 0; m < numMatches; m++) {
  const seed = baseSeed + workerId * 2000 + m * 67;
  const archetype = ARCHETYPES[Math.floor(rng() * ARCHETYPES.length)];
  const isEndgameDrill = rng() < 0.25;
  const squadSz = isEndgameDrill ? 1 : (rng() < 0.65 ? 2 : 3);
  const startHpA = isEndgameDrill ? Math.round(20 + rng() * 80) : 100;
  const startHpB = isEndgameDrill ? Math.round(20 + rng() * 80) : 100;
  const pickSp = () => Array.from({ length: 4 }, () => ALL_SPECIES_IDS[Math.floor(rng() * ALL_SPECIES_IDS.length)]);

  const sim = new HeadlessBattleSimulator({
    seed,
    teamCount: 2,
    maxTurns: 30,
    teamSkills: { teamA: 'master', teamB: 'master' },
    teamSpecies: { teamA: pickSp(), teamB: pickSp() },
    rules: {
      mapSize: rng() < 0.65 ? 'compact' : 'standard',
      terrainArchetype: archetype,
      teamACharacterCount: squadSz,
      teamBCharacterCount: squadSz,
      teamAStartHp: startHpA,
      teamBStartHp: startHpB,
      ammoMode: rng() < 0.6 ? 'standard' : 'double',
      windScale: rng() < 0.25 ? 1.5 : 1.0,
      suddenDeathTurn: 18,
    },
  });

  const harvester = new BootstrapHarvesterAI(sim, rng);
  sim.ai = harvester;
  const report = sim.runToCompletion();
  totDmg += report.teams.find((t) => t.slotId === 'teamA')?.enemyDamage || 0;

  // Discounted pure win/loss outcome value for V_theta(s) + winning-team hindsight goal labels!
  const totalTurns = Math.max(1, report.turns || 1);
  for (const st of harvester._steps) {
    const won = report.winnerSlot === st.teamId;
    const draw = report.winnerSlot === 'draw';
    const rawZ = draw ? 0.0 : won ? 1.0 : -1.0;
    const turnsRem = Math.max(0, totalTurns - st.turnIdx);
    st.val = Number((rawZ * Math.pow(0.96, turnsRem)).toFixed(4));
    // Only supervise spatial goals from winning trajectories (pure hindsight!)
    if (!won) {
      st.preGoalCell = -1;
      st.retGoalCell = -1;
    }
    delete st.teamId;
    delete st.turnIdx;
    delete st.isRetreatSample;
    print(JSON.stringify(st));
    totSteps++;
  }
}

print(JSON.stringify({
  _meta: true,
  workerId,
  matches: numMatches,
  steps: totSteps,
  avgDmgA: Number((totDmg / Math.max(1, numMatches)).toFixed(1)),
}));
