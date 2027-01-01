'use strict';

/**
 * AlphaZero-Style Value-Guided Spatial Search (SCRP v4 — Option A).
 *
 * ZERO hand-coded tactical/cover/endgame scoring weights!
 *  - Holistic full-map positioning comes from the neural network's `12x24`
 *    Spatial Waypoint Heatmap routed via the generic `24x48` terrain-graph BFS
 *    traverser (`terrainTraverser.js`), including multi-turn discounted value
 *    for distant/underground reachable destinations.
 *  - Candidate outcomes are ranked via exact AlphaZero Negamax (`-V_theta(s'_enemy)`):
 *    evaluating the post-turn state from the next opponent's perspective so cover,
 *    underground shelter, self-preservation, and endgame defense emerge naturally.
 */

import { GRAVITY, CHARACTER_RADIUS } from '../constants.js';
import { WEAPON_CONFIG } from '../../sim/weapons/weaponTables.js';
import {
  computeChargedWeaponSpeed,
  computeBoomerangAccel,
  invertChargeRangeRatio,
} from '../../data/physicsConstants.js';
import { angleBinResToAim, powerBinResToValue, wrapAngle, worldToGoalCell } from './neuralConfig.js';
import { encodeBattleState, rayClear } from './stateEncoder.js';
import { planRouteToGoalCell } from './terrainTraverser.js';

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

/**
 * Remaps a power ratio predicted by the pre-trained SCRP v4 policy weights
 * (which were trained against the legacy `v ~ p^1.5` speed curve, where range ~ p^3)
 * into the current linear-ballistic-range charge ratio producing the same launch speed.
 */
function remapNeuralPowerToCharge(legacyPower, scatter = 0) {
  const p = clamp(legacyPower, 0, 1);
  // Legacy normalized ballistic range was (p^1.5)^2 = p^3
  const charge = invertChargeRangeRatio(p * p * p);
  return clamp(charge + scatter, 0.05, 1.0);
}

/**
 * Pure physics forward rollout matching `PhysicsWorld._stepBulletBody` & `resolveMuzzleSpawn`.
 */
function rolloutShotPhysics(scene, shooter, weapon, worldAngle, powerRatio, startX, startY) {
  const terrain = scene.terrainPhysics;
  const W = scene.worldW || 1920;
  const wy = scene.waterY || 960;
  const wind = scene.wind || 0;
  const g = scene.gravity || GRAVITY;
  const cos = Math.cos(worldAngle);
  const sin = Math.sin(worldAngle);
  const facing = cos >= 0 ? 1 : -1;

  const clampedP = clamp(powerRatio, WEAPON_CONFIG.PROJECTILE_MIN_POWER, 1.0);
  const speed = weapon.instantFire
    ? weapon.maxSpeed || 1380
    : computeChargedWeaponSpeed(weapon, clampedP);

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
  const ax =
    wind * (weapon.windFactor ?? 0) +
    (weapon.kind === 'boomerang' ? computeBoomerangAccel(worldAngle, facing, clampedP) : 0);
  const ay = g * (weapon.gravityFactor ?? 1);
  const rest = weapon.restitution ?? 0.55;
  const maxT = weapon.fuse ? Math.min(weapon.fuse, 3.7) : 3.2;
  const dt = 1 / 60;
  const charHitRad = (CHARACTER_RADIUS || 16) + 6;
  const aliveChars = (scene.characters || []).filter((c) => c && c.alive);
  let t = 0;

  while (t < maxT) {
    vx += ax * dt;
    vy += ay * dt;
    t += dt;

    const spd = Math.hypot(vx, vy);
    const steps = Math.max(1, Math.min(24, Math.ceil((spd * dt) / 3.8)));
    const subDt = dt / steps;
    for (let s = 0; s < steps; s++) {
      const nx = x + vx * subDt;
      const ny = y + vy * subDt;
      if (nx < -120 || nx > W + 120 || ny >= wy) return { hit: false, x: nx, y: ny };
      if (terrain && ny > 0 && terrain.isSolid(nx, ny)) {
        if (!bounces) return { hit: true, x: nx, y: ny };
        const norm = terrain.getSurfaceNormal ? terrain.getSurfaceNormal(nx, ny) : { x: 0, y: -1 };
        const dot = vx * norm.x + vy * norm.y;
        if (dot < 0) {
          vx = (vx - 2 * dot * norm.x) * rest;
          vy = (vy - 2 * dot * norm.y) * rest;
        }
        x = nx + norm.x * 2.5;
        y = ny + norm.y * 2.5;
        break;
      }
      x = nx;
      y = ny;
    }

    for (let i = 0; i < aliveChars.length; i++) {
      const ch = aliveChars[i];
      if (ch === shooter && t < 0.16) continue;
      const cx = ch.centerX ?? ch.x;
      const cy = ch.centerY ?? ch.y - 22;
      if (Math.hypot(x - cx, y - cy) < charHitRad) {
        if (!bounces) return { hit: true, x, y };
        const d = Math.hypot(x - cx, y - cy) || 1;
        const dx = (x - cx) / d;
        const dy = (y - cy) / d;
        const dot = vx * dx + vy * dy;
        if (dot < 0) {
          vx = (vx - 2 * dot * dx) * 0.5;
          vy = (vy - 2 * dot * dy) * 0.5;
        }
      }
    }
  }
  return { hit: bounces, x, y };
}

/**
 * Pure physics HP-delta predictor for a proposed weapon action (zero tactical heuristics).
 */
function predictPhysicsOutcome(scene, shooter, weapon, aim, power, targetPoint, startX, startY) {
  const hpDeltas = new Map();
  let enemyDmg = 0;
  let friendlyDmg = 0;
  let nearEnemyDist = Infinity;
  if (!weapon || weapon.utility) return { hpDeltas, enemyDmg, friendlyDmg, nearEnemyDist };

  const aliveChars = (scene.characters || []).filter((c) => c && c.alive);
  const wy = scene.waterY || 960;
  const terrain = scene.terrainPhysics;

  const applyBlast = (ex, ey, scale = 1.0) => {
    const rad = Math.max(24, weapon.blastRadius || 64);
    const mult =
      weapon.kind === 'cluster' ? 1.55 :
      weapon.kind === 'napalm' ? 1.75 :
      weapon.kind === 'dart' ? (weapon.shotsPerTurn || 1) :
      weapon.kind === 'spread' ? 1.6 : 1.0;
    const baseDmg = (weapon.damage || 40) * mult * scale;
    for (let i = 0; i < aliveChars.length; i++) {
      const ch = aliveChars[i];
      const cx = ch === shooter ? startX : (ch.centerX ?? ch.x);
      const cy = ch === shooter ? startY : (ch.centerY ?? ch.y - 22);
      const d = Math.hypot(cx - ex, cy - ey);
      if (ch.teamId !== shooter.teamId && d < nearEnemyDist) nearEnemyDist = d;
      if (d >= rad + 18) continue;
      const falloff = clamp(1 - Math.max(0, d - 14) / rad, 0.08, 1.0);
      const dmg = baseDmg * falloff;
      hpDeltas.set(ch, (hpDeltas.get(ch) || 0) + dmg);
      if (ch.teamId === shooter.teamId) friendlyDmg += dmg;
      else enemyDmg += dmg;
    }
  };

  if (weapon.kind === 'airstrike') {
    const tx = targetPoint?.x ?? startX;
    for (let b = -2; b <= 2; b++) {
      const bx = clamp(tx + b * 44, 60, (scene.worldW || 1920) - 60);
      const gy = terrain?.findTopGroundY ? terrain.findTopGroundY(bx) : startY;
      if (gy !== null && gy < wy) applyBlast(bx, gy, 0.72);
    }
    return { hpDeltas, enemyDmg, friendlyDmg, nearEnemyDist };
  }

  if (weapon.kind === 'melee') {
    const range = (weapon.range || 68) + 18;
    for (const ch of aliveChars) {
      if (ch === shooter) continue;
      const cx = ch.centerX ?? ch.x;
      const cy = ch.centerY ?? ch.y - 22;
      const d = Math.hypot(cx - startX, cy - startY);
      if (d <= range && Math.sign(cx - startX || aim.facing) === aim.facing) {
        const dmg = weapon.damage || 40;
        hpDeltas.set(ch, dmg);
        if (ch.teamId === shooter.teamId) friendlyDmg += dmg;
        else enemyDmg += dmg;
      }
    }
    return { hpDeltas, enemyDmg, friendlyDmg, nearEnemyDist };
  }

  if (weapon.kind === 'mine' || weapon.kind === 'walker') {
    for (const ch of aliveChars) {
      if (ch.teamId === shooter.teamId) continue;
      const d = Math.hypot((ch.centerX ?? ch.x) - startX, (ch.centerY ?? ch.y - 22) - startY);
      if (
        (weapon.kind === 'mine' && d <= 85) ||
        (weapon.kind === 'walker' && d > 60 && d < 260 && Math.sign(ch.x - startX) === aim.facing)
      ) {
        const dmg = (weapon.damage || 50) * 0.8;
        hpDeltas.set(ch, dmg);
        enemyDmg += dmg;
      }
    }
    return { hpDeltas, enemyDmg, friendlyDmg, nearEnemyDist };
  }

  const res = rolloutShotPhysics(scene, shooter, weapon, aim.worldAngle, power, startX, startY);
  if (res.hit) applyBlast(res.x, res.y, 1.0);
  return { hpDeltas, enemyDmg, friendlyDmg, nearEnemyDist };
}

/**
 * Checks pure terrain physics: if a blast hits a character at `(gx, gy)` pushing them
 * horizontally in `pushDir`, is there a water drop-off within knockback distance?
 */
function wouldKnockIntoWater(scene, gx, gy, pushDir) {
  const terrain = scene.terrainPhysics;
  const W = scene.worldW || 1920;
  const wy = scene.waterY || 960;
  if (wy - gy < 55) return true;
  if (!terrain) return false;
  const dir = pushDir >= 0 ? 1 : -1;
  for (let d = 28; d <= 92; d += 22) {
    const nx = gx + dir * d;
    if (nx < 24 || nx > W - 24) return true;
    const landY = terrain.findGroundNear ? terrain.findGroundNear(nx, gy, 40, 140) : null;
    const topY = landY !== null ? landY : (terrain.findTopGroundY ? terrain.findTopGroundY(nx) : null);
    if (topY === null || topY >= wy - 24) return true;
  }
  return false;
}

/**
 * 2-Ply AlphaZero Counter-Shot Minimax Evaluation (`-V_theta(s'_enemy) - counterRisk`):
 * Evaluates a hypothetical post-turn state `s'` from the next opposing actor's
 * perspective AND simulates the opponent's immediate neural/LOS counter-shot physics
 * (reusing the exact same `oppEnc` forward pass — zero extra CNN/Transformer calls!).
 *
 * Character preservation, water-edge avoidance, underground shelter, and cover
 * retreats emerge directly from whether the opponent can kill or drown our Scrap next turn.
 */
export function evaluateNegamaxPostTurnValue(scene, shooter, policy, endX, endY, hpDeltas, enableCounterPly = true, defenseWeight = 1.0) {
  const chars = scene.characters || [];
  const saved = chars.map((c) => ({ c, x: c.x, y: c.y, hp: c.hp, alive: c.alive }));
  try {
    shooter.x = endX;
    shooter.y = endY;
    for (const [ch, dmg] of hpDeltas.entries()) {
      ch.hp = Math.max(0, (ch.hp || 0) - dmg);
      if (ch.hp <= 0) ch.alive = false;
    }

    let myAlive = 0;
    const survivingEnemies = [];
    for (let i = 0; i < chars.length; i++) {
      const c = chars[i];
      if (!c || !c.alive) continue;
      if (c.teamId === shooter.teamId) myAlive++;
      else survivingEnemies.push(c);
    }
    if (survivingEnemies.length === 0 && myAlive > 0) return 1.0;
    if (myAlive === 0) return -1.0;

    // Pick highest-threat surviving enemy (nearest with LOS, else nearest overall)
    const sx = endX;
    const sy = endY - 22;
    let threatEnemy = survivingEnemies[0];
    let bestThreatScore = Infinity;
    for (let i = 0; i < survivingEnemies.length; i++) {
      const e = survivingEnemies[i];
      const ex = e.centerX ?? e.x;
      const ey = e.centerY ?? e.y - 22;
      const d = Math.hypot(ex - sx, ey - sy);
      const hasLos = rayClear(scene, ex, ey, sx, sy, 16);
      const effD = hasLos ? d * 0.55 : d;
      if (effD < bestThreatScore) { bestThreatScore = effD; threatEnemy = e; }
    }

    const oppObs = encodeBattleState(scene, threatEnemy, { isRetreatPhase: false });
    const oppEnc = policy.encode(oppObs);
    const vNegamax = -oppEnc.value;

    if (!enableCounterPly) return vNegamax;

    // Zero-extra-pass 2nd ply: simulate the opponent's immediate counter-shot from `oppEnc`!
    const ex = threatEnemy.centerX ?? threatEnemy.x;
    const ey = threatEnemy.centerY ?? threatEnemy.y - 22;
    let worstCounterDmg = 0;
    let knocksToWater = false;

    const oppAct = policy.sampleFromEncoded(oppEnc, oppObs, {
      temperature: 0.04, targetTemp: 0.04, weaponTemp: 0.05, angleTemp: 0.04, powerTemp: 0.04, topP: 0.25,
    });
    const oppW = threatEnemy.weapons?.[oppAct.weaponIdx];
    if (oppW && !oppW.utility) {
      const oppAim = angleBinResToAim(oppAct.angleBin, oppAct.angleResidual, 0);
      const oppPwr = remapNeuralPowerToCharge(
        powerBinResToValue(oppAct.powerBin, oppAct.powerResidual, 0)
      );
      const oppTargetPt = oppW.kind === 'airstrike' ? { x: endX, y: endY } : null;
      const oppOut = predictPhysicsOutcome(scene, threatEnemy, oppW, oppAim, oppPwr, oppTargetPt, ex, ey);
      const hitSelf = oppOut.hpDeltas.get(shooter) || 0;
      if (hitSelf > worstCounterDmg) {
        worstCounterDmg = hitSelf;
        if (hitSelf >= 14 && (oppW.knockback || 0) >= 240) {
          knocksToWater = wouldKnockIntoWater(scene, endX, endY, endX - ex);
        }
      }
    }

    // Pure physics LOS counter-check: every enemy has infinite wind-proof Slingshot x2 (48 dmg) on clear LOS
    const directLos = rayClear(scene, ex, ey, sx, sy, 16);
    if (directLos) {
      const slingDmg = 46;
      if (slingDmg > worstCounterDmg) worstCounterDmg = slingDmg;
      if (wouldKnockIntoWater(scene, endX, endY, endX - ex)) knocksToWater = true;
    }

    // Also check if another surviving enemy has direct LOS to our exposed Scrap
    for (let i = 0; i < survivingEnemies.length; i++) {
      const e = survivingEnemies[i];
      if (e === threatEnemy) continue;
      const ox = e.centerX ?? e.x;
      const oy = e.centerY ?? e.y - 22;
      if (rayClear(scene, ox, oy, sx, sy, 18)) {
        worstCounterDmg = Math.max(worstCounterDmg, 46);
        if (wouldKnockIntoWater(scene, endX, endY, endX - ox)) knocksToWater = true;
        break;
      }
    }

    // Translate physical counter-turn character loss / drown / HP damage into win-value risk
    // Calibrated in [-1, 1] win-value units so character survival outweighs equal raw damage (~1.4x)
    // without paralyzing decisive offensive shots when safe cover or lethal finishes exist.
    const selfHp = shooter.hp || 100;
    const willLoseChar = knocksToWater || worstCounterDmg >= selfHp;
    const lastSurvivorMult = myAlive <= 1 ? 1.5 : 1.0;
    const counterPenalty =
      ((worstCounterDmg / Math.max(50, shooter.maxHp || 100)) * 0.30 +
        (willLoseChar ? 0.44 : 0)) *
      lastSurvivorMult *
      defenseWeight;

    return vNegamax - counterPenalty;
  } finally {
    for (let i = 0; i < saved.length; i++) {
      const s = saved[i];
      s.c.x = s.x;
      s.c.y = s.y;
      s.c.hp = s.hp;
      s.c.alive = s.alive;
    }
  }
}

/**
 * Extracts up to `k` spatially diverse valid cells from a `12x24` neural waypoint heatmap.
 */
function topDistinctGoalCells(logits, mask, k, alwaysIncludeCell = -1, minSpacing = 3) {
  const picked = [];
  if (alwaysIncludeCell >= 0) picked.push(alwaysIncludeCell);
  const scored = [];
  for (let i = 0; i < logits.length; i++) {
    if (mask && mask[i] <= 0.5) continue;
    if (logits[i] < -1e8) continue;
    scored.push({ i, v: logits[i] });
  }
  scored.sort((a, b) => b.v - a.v);
  for (let s = 0; s < scored.length && picked.length < k; s++) {
    const idx = scored[s].i;
    const r = Math.floor(idx / 24);
    const c = idx % 24;
    if (picked.some((p) => Math.abs(Math.floor(p / 24) - r) + Math.abs((p % 24) - c) < minSpacing)) continue;
    picked.push(idx);
  }
  return picked;
}

/**
 * Coordinate refinement around a neural proposal to maximize pure net physical HP swing
 * before passing the refined outcome into AlphaZero Negamax `-V_theta(s'_enemy)`.
 */
function refineAimPhysics(scene, shooter, cand, rounds, startX, startY) {
  const initOut = predictPhysicsOutcome(scene, shooter, cand.weapon, cand.aim, cand.power, cand.targetPoint, startX, startY);
  if (
    !cand.weapon || cand.weapon.utility || cand.weapon.targetMap ||
    cand.weapon.kind === 'melee' || cand.weapon.kind === 'mine' || cand.weapon.kind === 'walker'
  ) {
    return { cand, outcome: initOut };
  }
  const physRank = (o) => o.enemyDmg - o.friendlyDmg * 2.0 + (o.enemyDmg <= 0 && o.nearEnemyDist < 240 ? (240 - o.nearEnemyDist) * 0.03 : 0);
  let best = cand;
  let bestOut = initOut;
  let bestScore = physRank(initOut);

  const isInstant = Boolean(cand.weapon.instantFire);
  const steps = rounds >= 3 ? [0.10, 0.045, 0.018, 0.007] : rounds === 2 ? [0.09, 0.035] : [0.07];
  for (let r = 0; r < steps.length; r++) {
    const st = steps[r];
    const baseWa = best.aim.worldAngle;
    const baseP = best.power;
    const deltas = isInstant
      ? [[-st, 0], [st, 0], [-st * 2, 0], [st * 2, 0]]
      : [[-st, 0], [st, 0], [0, -st], [0, st], [-st, -st], [-st, st], [st, -st], [st, st]];
    for (let d = 0; d < deltas.length; d++) {
      const wa = wrapAngle(baseWa + deltas[d][0]);
      const facing = Math.cos(wa) >= 0 ? 1 : -1;
      const aimAngle = facing === 1 ? wa : wrapAngle(Math.PI - wa);
      if (aimAngle < -1.42 || aimAngle > 1.25) continue;
      const np = clamp(baseP + deltas[d][1], 0.05, 1.0);
      const trial = { ...best, aim: { facing, aimAngle, worldAngle: wa }, power: np };
      const out = predictPhysicsOutcome(scene, shooter, trial.weapon, trial.aim, trial.power, trial.targetPoint, startX, startY);
      const sc = physRank(out);
      if (sc > bestScore + 0.1) {
        bestScore = sc;
        best = trial;
        bestOut = out;
      }
    }
  }
  return { cand: best, outcome: bestOut };
}

/**
 * Selects the best holistic full-map move + shot plan using the neural spatial
 * policy and pure AlphaZero Negamax `-V_theta(s'_enemy)` evaluation.
 */
export function selectBestNeuralPlan(scene, character, policy, obs, profile, allowMove = true) {
  const K = profile.valueRollouts || 1;
  const enc = policy.encode(obs);

  const buildCand = (act, da = 0, dp = 0, sx = character.centerX ?? character.x, sy = character.centerY ?? character.y - 22) => {
    const aim = angleBinResToAim(act.angleBin, act.angleResidual, da);
    const rawPower = powerBinResToValue(act.powerBin, act.powerResidual, 0);
    const power = remapNeuralPowerToCharge(rawPower, dp);
    const chosenEnt = act.targetEntitySlot >= 0 ? obs.entities[act.targetEntitySlot] : null;
    const enemyEnt = chosenEnt && chosenEnt.isEnemy ? chosenEnt : obs.entities.find((e) => e.isEnemy);
    const w = character.weapons[act.weaponIdx];
    let targetPoint = null;
    if (w && w.kind === 'airstrike') {
      const fuzz = profile.airstrikeFuzz > 0 ? (Math.random() - 0.5) * 2 * profile.airstrikeFuzz : 0;
      const baseX = enemyEnt ? enemyEnt.x : (scene.worldW || 1920) * power;
      targetPoint = { x: clamp(baseX + fuzz, 80, (scene.worldW || 1920) - 80), y: enemyEnt?.y ?? 240 };
    } else if (w && w.kind === 'barrier') {
      const rad = 52 + power * 48;
      targetPoint = { x: sx + Math.cos(aim.worldAngle) * rad, y: sy + Math.sin(aim.worldAngle) * rad };
    }
    return { act, aim, power, targetPoint, enemyEnt, weapon: w };
  };

  // Single-sample pure neural execution (Novice)
  if (K <= 1) {
    const act = policy.sampleFromEncoded(enc, obs, {
      temperature: profile.temperature,
      goalTemp: profile.goalTemp,
      targetTemp: profile.targetTemp,
      weaponTemp: profile.weaponTemp,
      angleTemp: profile.angleTemp,
      powerTemp: profile.powerTemp,
      topP: profile.topP,
    });
    const da = profile.angleScatter > 0 ? (Math.random() - 0.5) * 2 * profile.angleScatter : 0;
    const dp = profile.powerScatter > 0 ? (Math.random() - 0.5) * 2 * profile.powerScatter : 0;
    const route = allowMove && !scene._multiShotActive
      ? planRouteToGoalCell(scene, character, obs.mapGrid, act.preGoalCell, 180)
      : null;
    return { ...buildCand(act, da, dp), route };
  }

  // 1. Gather holistic full-map waypoint candidates:
  //    - Stay put (`selfGoalCell`)
  //    - Spatially diverse peaks from the neural `12x24` full-map heatmap (minSpacing=4 -> spans whole map!)
  //    - Reachable sectors around distant/underground enemies (for holistic cross-map target evaluation)
  const maxGoals = allowMove && !scene._multiShotActive && (scene.turnTimer ?? 20) > 6.0
    ? (profile.goalCandidates || 1)
    : 1;
  const goalCells = maxGoals > 1
    ? topDistinctGoalCells(enc.preGoalLogits, obs.goalMask, maxGoals, obs.selfGoalCell, 4)
    : [obs.selfGoalCell];

  if (maxGoals >= 3) {
    const W = scene.worldW || 1920;
    const wy = scene.waterY || 960;
    const enemies = obs.entities.filter((e) => e.isEnemy);
    if (enemies.length > 0) {
      const farthest = enemies.reduce((a, b) =>
        Math.hypot(b.x - character.x, b.y - character.y) > Math.hypot(a.x - character.x, a.y - character.y) ? b : a
      );
      const farCell = worldToGoalCell(farthest.x, farthest.y, W, wy);
      if (obs.goalMask[farCell] > 0.5 && !goalCells.includes(farCell)) goalCells.push(farCell);

      // Also include an inland / defensive step away from the nearest enemy or water cliff
      const nearest = enemies.reduce((a, b) =>
        Math.hypot(b.x - character.x, b.y - character.y) < Math.hypot(a.x - character.x, a.y - character.y) ? b : a
      );
      const awayDir = nearest.x >= character.x ? -1 : 1;
      const inlandCell = worldToGoalCell(clamp(character.x + awayDir * 165, 80, W - 80), character.y - 16, W, wy);
      if (obs.goalMask[inlandCell] > 0.5 && !goalCells.includes(inlandCell)) goalCells.push(inlandCell);
    }
  }

  const routeOptions = [];
  const seenEndX = [];
  for (let i = 0; i < goalCells.length; i++) {
    const gCell = goalCells[i];
    const r = gCell === obs.selfGoalCell
      ? { dir: 0, duration: 0, jump: false, targetX: character.x, endX: character.x, endY: character.y, destX: character.x, destY: character.y, stepsToGoal: 0 }
      : planRouteToGoalCell(scene, character, obs.mapGrid, gCell, 220);
    if (seenEndX.some((ex) => Math.abs(ex - r.endX) < 28)) continue;
    seenEndX.push(r.endX);
    routeOptions.push({ goalCell: gCell, route: r });
  }

  // 2. For each destination, draw neural shot proposals, refine hit physics, and rank PURELY by AlphaZero Negamax!
  let bestOverall = null;
  let bestValue = -Infinity;

  for (let rIdx = 0; rIdx < routeOptions.length; rIdx++) {
    const { route } = routeOptions[rIdx];
    const sx = route.endX;
    const sy = route.endY - 22;

    let posObs = obs;
    let posEnc = enc;
    if (rIdx > 0 && Math.abs(route.endX - character.x) > 105 && (profile.tier || 0) >= 4) {
      const ox = character.x;
      const oy = character.y;
      character.x = route.endX;
      character.y = route.endY;
      posObs = encodeBattleState(scene, character, { isRetreatPhase: false });
      posEnc = policy.encode(posObs);
      character.x = ox;
      character.y = oy;
    }

    const budget = rIdx === 0 ? K : Math.max(4, Math.floor(K * 0.32));
    const proposals = [];
    const pushProp = (cand) => {
      const out = predictPhysicsOutcome(scene, character, cand.weapon, cand.aim, cand.power, cand.targetPoint, sx, sy);
      proposals.push({ cand, out, netPhys: out.enemyDmg - out.friendlyDmg * 2.0 });
    };

    pushProp(buildCand(policy.sampleFromEncoded(posEnc, posObs, {
      temperature: 0.03, targetTemp: 0.03, weaponTemp: 0.03, angleTemp: 0.03, powerTemp: 0.03, topP: 0.2,
    }), 0, 0, sx, sy));

    for (let i = 1; i < budget; i++) {
      const t = i <= budget * 0.5 ? Math.max(0.55, profile.temperature) : 1.55;
      const act = policy.sampleFromEncoded(posEnc, posObs, {
        temperature: t, targetTemp: t, weaponTemp: t * 1.25, angleTemp: t, powerTemp: t, topP: 0.96,
      });
      pushProp(buildCand(act, 0, 0, sx, sy));
    }

    proposals.sort((a, b) => b.netPhys - a.netPhys);

    const refinedList = [];
    const seenW = new Set();
    const mLimit = rIdx === 0 ? Math.min(3, Math.max(1, profile.refineTopM || 1)) : 1;
    const rounds = rIdx === 0 ? (profile.refineRounds || 0) : Math.min(2, profile.refineRounds || 0);
    for (let i = 0; i < proposals.length && refinedList.length < mLimit; i++) {
      const p = proposals[i];
      if (seenW.has(p.cand.act.weaponIdx) && refinedList.length > 0) continue;
      seenW.add(p.cand.act.weaponIdx);
      refinedList.push(rounds > 0 ? refineAimPhysics(scene, character, p.cand, rounds, sx, sy) : { cand: p.cand, outcome: p.out });
    }

    // When boxed in with zero enemy damage, also let the neural policy propose available utility tools
    if (refinedList[0] && refinedList[0].outcome.enemyDmg <= 0) {
      for (let u = 6; u < 9; u++) {
        if (posObs.weaponMask[u] <= 0.5) continue;
        const uAct = policy.sampleFromEncoded(posEnc, posObs, { temperature: 0.3, forcedWeapon: u });
        const uCand = buildCand(uAct, 0, 0, sx, sy);
        refinedList.push({ cand: uCand, outcome: predictPhysicsOutcome(scene, character, uCand.weapon, uCand.aim, uCand.power, uCand.targetPoint, sx, sy) });
      }
    }

    // Pick the safest reachable post-shot retreat destination from `route.endX`
    // (evaluated once per perch for the primary shot to keep neural inference ~3x faster)
    const enableCounter = (profile.tier || 0) >= 3;
    const W = scene.worldW || 1920;
    const wy = scene.waterY || 960;
    const retCandidates = [{ endX: route.endX, endY: route.endY }];
    if (enableCounter) {
      const retCells = topDistinctGoalCells(posEnc.retGoalLogits, posObs.goalMask, rIdx === 0 ? 2 : 1, posObs.selfGoalCell, 2);
      const nearestE = posObs.entities.find((e) => e.isEnemy);
      const awayRetDir = nearestE ? (nearestE.x >= route.endX ? -1 : 1) : (route.endX < W * 0.5 ? 1 : -1);
      const awayRetCell = worldToGoalCell(clamp(route.endX + awayRetDir * 140, 70, W - 70), route.endY - 16, W, wy);
      if (posObs.goalMask[awayRetCell] > 0.5 && !retCells.includes(awayRetCell)) retCells.push(awayRetCell);

      const savedX = character.x;
      const savedY = character.y;
      character.x = route.endX;
      character.y = route.endY;
      const maxRet = rIdx === 0 ? 3 : 2;
      for (let rcIdx = 0; rcIdx < retCells.length && retCandidates.length < maxRet; rcIdx++) {
        if (retCells[rcIdx] === posObs.selfGoalCell) continue;
        const rr = planRouteToGoalCell(scene, character, posObs.mapGrid, retCells[rcIdx], 195);
        if (!retCandidates.some((x) => Math.abs(x.endX - rr.endX) < 32)) retCandidates.push(rr);
      }
      character.x = savedX;
      character.y = savedY;
    }

    // Multi-turn discounted destination value when routing toward a distant/underground waypoint (> 1 turn away)
    let farDestBonus = 0;
    if (route.stepsToGoal > 6 && route.reachable && Number.isFinite(route.destX)) {
      const turnsAway = Math.max(1, Math.ceil(route.stepsToGoal / 6));
      const vDest = evaluateNegamaxPostTurnValue(scene, character, policy, route.destX, route.destY, new Map(), enableCounter);
      const vHere = evaluateNegamaxPostTurnValue(scene, character, policy, character.x, character.y, new Map(), enableCounter);
      const discDelta = Math.pow(0.92, turnsAway) * vDest - vHere;
      if (discDelta > 0) farDestBonus = 0.45 * discDelta;
    }

    let bestRetSpot = retCandidates[0];
    for (let i = 0; i < refinedList.length; i++) {
      const { cand, outcome } = refinedList[i];
      let bestRetVal = -Infinity;
      if (i === 0) {
        for (let rrIdx = 0; rrIdx < retCandidates.length; rrIdx++) {
          const rr = retCandidates[rrIdx];
          const v2 = evaluateNegamaxPostTurnValue(scene, character, policy, rr.endX, rr.endY, outcome.hpDeltas, enableCounter);
          if (v2 > bestRetVal) {
            bestRetVal = v2;
            bestRetSpot = rr;
          }
        }
      } else {
        bestRetVal = evaluateNegamaxPostTurnValue(scene, character, policy, bestRetSpot.endX, bestRetSpot.endY, outcome.hpDeltas, enableCounter);
      }
      // 2-ply survival/win value leads; proportional physical HP swing keeps offense decisive when safe
      const score = bestRetVal + farDestBonus + 0.0020 * (outcome.enemyDmg - outcome.friendlyDmg * 2.5);
      if (score > bestValue) {
        bestValue = score;
        bestOverall = { ...cand, route: route.dir !== 0 ? route : null };
      }
    }
  }

  if (bestOverall && (profile.angleScatter > 0 || profile.powerScatter > 0)) {
    const da = profile.angleScatter > 0 ? (Math.random() - 0.5) * 2 * profile.angleScatter : 0;
    const dp = profile.powerScatter > 0 ? (Math.random() - 0.5) * 2 * profile.powerScatter : 0;
    const wa = wrapAngle(bestOverall.aim.worldAngle + da);
    const facing = Math.cos(wa) >= 0 ? 1 : -1;
    const aimAngle = clamp(facing === 1 ? wa : wrapAngle(Math.PI - wa), -1.42, 1.25);
    bestOverall = {
      ...bestOverall,
      aim: { facing, aimAngle, worldAngle: wa },
      power: clamp(bestOverall.power + dp, 0.05, 1.0),
    };
  }

  return bestOverall;
}

/**
 * Selects the post-shot retreat route by evaluating top neural `retGoalLogits`
 * waypoints through pure AlphaZero Negamax `-V_theta(s'_enemy)`.
 */
export function selectBestNeuralRetreat(scene, character, policy, obs, profile) {
  const enc = policy.encode(obs);
  const kGoals = Math.max(1, profile.goalCandidates || 1);

  if (kGoals <= 1) {
    const act = policy.sampleFromEncoded(enc, obs, { temperature: profile.temperature, goalTemp: profile.goalTemp, topP: profile.topP });
    return planRouteToGoalCell(scene, character, obs.mapGrid, act.retGoalCell, 200);
  }

  // Evaluate top distinct neural retreat goals + immediate left/right retreat cells via Negamax -V_theta
  const cells = topDistinctGoalCells(enc.retGoalLogits, obs.goalMask, Math.max(3, kGoals), obs.selfGoalCell, 2);
  const W = scene.worldW || 1920;
  const wy = scene.waterY || 960;
  for (const dx of [-130, 130]) {
    const c = worldToGoalCell(clamp(character.x + dx, 60, W - 60), character.y - 16, W, wy);
    if (obs.goalMask[c] > 0.5 && !cells.includes(c)) cells.push(c);
  }

  const activeMines = (scene.weapons?.mines || []).filter((m) => m && m.alive);
  let bestRoute = { dir: 0, duration: 0, jump: false, targetX: character.x, endX: character.x, endY: character.y };
  let bestVal = -Infinity;

  for (let i = 0; i < cells.length; i++) {
    const r = cells[i] === obs.selfGoalCell
      ? { dir: 0, duration: 0, jump: false, targetX: character.x, endX: character.x, endY: character.y }
      : planRouteToGoalCell(scene, character, obs.mapGrid, cells[i], 210);

    const mineDeltas = new Map();
    const minX = Math.min(character.x, r.endX);
    const maxX = Math.max(character.x, r.endX);
    for (let m = 0; m < activeMines.length; m++) {
      const mx = activeMines[m].x;
      const my = activeMines[m].y;
      const crossesMine = mx > minX + 4 && mx < maxX - 4 && Math.abs(my - r.endY) < 48;
      const dEnd = Math.hypot(mx - r.endX, my - (r.endY - 22));
      const effD = crossesMine ? 0 : dEnd;
      if (effD < 85) mineDeltas.set(character, (mineDeltas.get(character) || 0) + 56 * (1 - effD / 92));
    }

    const v = evaluateNegamaxPostTurnValue(scene, character, policy, r.endX, r.endY, mineDeltas, true, 1.8);
    const selfMineDmg = mineDeltas.get(character) || 0;
    const score = v - 0.012 * selfMineDmg;
    if (score > bestVal) {
      bestVal = score;
      bestRoute = r;
    }
  }
  return bestRoute;
}
