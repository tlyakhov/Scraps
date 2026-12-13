'use strict';

/**
 * Immediate Utility & Close-Quarters Weapon Actions.
 *
 * Implements:
 *  - Chargeable Paper Shovel tunnel digging (`executeShovelDig`)
 *  - Wooden Barrier validation & construction (`canPlaceBarrier`, `buildWoodenBarrier`)
 *  - Close-range Melee Slam (`executeMeleeSlam`)
 */

import {
  WORLD_W,
  WATER_Y,
  CHARACTER_RADIUS,
  UTILITY_CONFIG,
  computeShovelDigSteps,
} from '../../game/constants.js';
import { getTeamRule } from '../../game/matchConfig.js';
import { SIM_EVENTS } from '../../ecs/eventBus.js';
import { sfx } from '../../audio/sfx.js';

/**
 * Validates whether a wooden plank barrier can be placed at (cx, cy, angle)
 * without exceeding build range, clipping world boundaries, or trapping any Scrap.
 */
export function canPlaceBarrier(ws, character, weapon, cx, cy, angle) {
  if (!character || !weapon) return false;
  const maxRange = weapon.buildRange || UTILITY_CONFIG.BARRIER_BUILD_RANGE_PX;
  if (Math.hypot(cx - character.centerX, cy - character.centerY) > maxRange) return false;

  const W = ws.scene.worldW || WORLD_W;
  const wy = ws.scene.waterY || WATER_Y;
  const margin = UTILITY_CONFIG.BARRIER_EDGE_MARGIN_PX;
  if (cx < margin || cx > W - margin || cy < margin || cy > wy - 14) return false;

  const halfW = (weapon.barrierLength || UTILITY_CONFIG.BARRIER_LENGTH_PX) * 0.5;
  const halfH = (weapon.barrierThickness || UTILITY_CONFIG.BARRIER_THICKNESS_PX) * 0.5;
  const pad = UTILITY_CONFIG.BARRIER_CHARACTER_CLEARANCE_PX;
  const cos = Math.cos(-angle);
  const sin = Math.sin(-angle);

  for (const s of ws.scene.characters || []) {
    if (!s.alive) continue;
    const dx = s.centerX - cx;
    const dy = s.centerY - cy;
    const lx = dx * cos - dy * sin;
    const ly = dx * sin + dy * cos;
    if (Math.abs(lx) < halfW + pad && Math.abs(ly) < halfH + pad) {
      return false;
    }
  }
  return true;
}


export function executeShovelDig(ws, character, weapon, angle, powerRatio = 0.5) {
  const terrain = ws.scene.terrainPhysics;
  const terrainArt = ws.scene.terrainArt;
  if (!terrain) return;

  const clampedPower = Number.isFinite(powerRatio) ? Math.max(0, Math.min(1, powerRatio)) : 0;
  const steps = computeShovelDigSteps(weapon, clampedPower);
  const stepDist = weapon.digStepDist || UTILITY_CONFIG.SHOVEL_DIG_STEP_DIST_PX;
  const baseRadius = weapon.digRadius || UTILITY_CONFIG.SHOVEL_DIG_RADIUS_PX;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const W = ws.scene.worldW || WORLD_W;
  const wy = ws.scene.waterY || WATER_Y;

  let lastDigX = character.centerX + cos * UTILITY_CONFIG.SHOVEL_DIG_START_DIST_PX;
  let lastDigY = character.centerY + sin * UTILITY_CONFIG.SHOVEL_DIG_START_DIST_PX;
  let digBiome = null;
  const scoopPoints = [];

  for (let i = 0; i < steps; i++) {
    const d = UTILITY_CONFIG.SHOVEL_DIG_START_DIST_PX + i * stepDist;
    const cx = Math.max(24, Math.min(W - 24, character.centerX + cos * d));
    const cy = Math.max(
      UTILITY_CONFIG.SHOVEL_MIN_CARVE_Y_PX,
      Math.min(wy - 6, character.centerY + sin * d)
    );
    const biome = terrain.getBiomeDefAt(cx, cy);
    if (!digBiome) digBiome = biome;
    const biomeFactor = Math.max(0.75, Math.min(1.15, biome?.craterMult ?? 1.0));
    const radius = Math.max(14, Math.round(baseRadius * biomeFactor));
    const craterPoly = terrain.carveCraterMask(cx, cy, radius);
    if (Array.isArray(ws.scene.carvedCraters)) {
      ws.scene.carvedCraters.push({ cx: Math.round(cx), cy: Math.round(cy), r: radius });
    }
    if (terrainArt) terrainArt.paintCrater(craterPoly);
    ws.scene.recordTerrainMutationForReplay?.();
    scoopPoints.push({ x: cx, y: cy });
    lastDigX = cx;
    lastDigY = cy;
  }

  // Gently nudge the Scrap into the freshly dug pocket if clear air (scales mildly with dig length)
  const stepForward =
    UTILITY_CONFIG.SHOVEL_STEP_FORWARD_MIN_PX +
    clampedPower * (UTILITY_CONFIG.SHOVEL_STEP_FORWARD_MAX_PX - UTILITY_CONFIG.SHOVEL_STEP_FORWARD_MIN_PX);
  const nextX = character.x + cos * stepForward;
  const nextY = character.y + sin * stepForward * 0.6;
  if (
    nextX > 24 &&
    nextX < W - 24 &&
    nextY < wy - 12 &&
    !terrain.isSolid(nextX, nextY - (character.hull?.centerYOffset || 14))
  ) {
    character.x = nextX;
    character.y = nextY;
    character.grounded = false;
    character.fallStartY = character.y;
  }

  // Lightly jostle any enemy Scrap caught along the carved tunnel
  for (const target of ws.scene.characters || []) {
    if (!target.alive || target === character) continue;
    const hitTunnel = scoopPoints.some(
      (pt) => Math.hypot(target.centerX - pt.x, target.centerY - pt.y) <= UTILITY_CONFIG.SHOVEL_NUDGE_RADIUS_PX
    );
    if (hitTunnel) {
      target.vx += cos * UTILITY_CONFIG.SHOVEL_NUDGE_IMPULSE_X;
      target.vy += UTILITY_CONFIG.SHOVEL_NUDGE_IMPULSE_Y;
      target.grounded = false;
      target.fallStartY = target.y;
    }
  }

  ws.events.emit(SIM_EVENTS.SHOVEL_DUG, { character, x: lastDigX, y: lastDigY, angle, steps });
  ws.fx.playShovelDigFx(character.centerX, character.centerY, angle, baseRadius);
  const digColors = digBiome?.confettiColors || ['#B7855E', '#8E5E3E', '#F4ECDD'];
  ws.scene.spawnPaperConfetti(lastDigX, lastDigY, 12 + steps * 2, digColors);
  ws.scene.spawnSmokePuff(lastDigX, lastDigY, 0.45 + clampedPower * 0.25, 0xe8dcc4);
}


export function buildWoodenBarrier(ws, character, weapon, targetPoint, angle) {
  const cx = targetPoint.x;
  const cy = targetPoint.y;
  if (!ws.canPlaceBarrier(character, weapon, cx, cy, angle)) return false;

  const length = weapon.barrierLength || UTILITY_CONFIG.BARRIER_LENGTH_PX;
  const thickness = weapon.barrierThickness || UTILITY_CONFIG.BARRIER_THICKNESS_PX;
  const barrier = ws.scene.terrainPhysics.addWoodenBarrier(cx, cy, angle, length, thickness);
  if (ws.scene.terrainArt) {
    ws.scene.terrainArt.paintWoodenBarrier(barrier);
    ws.scene.recordTerrainMutationForReplay?.();
  }

  ws.events.emit(SIM_EVENTS.BARRIER_BUILT, { character, x: cx, y: cy, angle, length });
  ws.scene.spawnPaperConfetti(cx, cy, 18, ['#C78B54', '#9E6536', '#EBD082', '#F7F1E3']);
  ws.scene.spawnSmokePuff(cx, cy, 0.55, 0xf2e6d0);
  return true;
}


export function executeMeleeSlam(ws, character, weapon, angle) {
  sfx.playWhack();
  const reach = weapon.range;
  const hitX = character.centerX + Math.cos(angle) * 32;
  const hitY = character.centerY + Math.sin(angle) * 26;

  ws.fx.playMeleeSwingArc(character.centerX, character.centerY, angle);

  const dmgScale = getTeamRule(ws.scene.rules, character.teamId).damageScale;
  const kbScale = ws.scene.rules?.knockbackScale ?? 1.0;

  let hitAny = false;
  for (const target of ws.scene.characters) {
    if (!target.alive || target === character) continue;
    const dist = Math.hypot(target.centerX - hitX, target.centerY - hitY);
    if (dist <= reach) {
      hitAny = true;
      const knockDirX = Math.cos(angle);
      const knockDirY = Math.min(-0.55, Math.sin(angle) - 0.42);
      const len = Math.hypot(knockDirX, knockDirY) || 1;
      const scaledDmg = Math.max(1, Math.round(weapon.damage * dmgScale));
      target.applyDamage(
        scaledDmg,
        (knockDirX / len) * weapon.knockback * kbScale,
        ((knockDirY / len) * weapon.knockback - (weapon.upwardBoost || 180) * 0.45) * kbScale,
        {
          attackerTeamId: character.teamId,
          attackerCharacterId: character.id,
          weaponId: weapon.id,
          weaponKind: 'melee',
          bounces: false,
          windFactor: 0,
        }
      );
      if (target.teamId !== character.teamId) {
        ws.scene.recordTeamDamage(character.teamId, scaledDmg);
      }
      ws.scene.spawnPaperConfetti(target.centerX, target.centerY, 18, [
        '#E7BA5E',
        '#F7F1E3',
        '#D65A47',
      ]);
    }
  }
  if (hitAny) {
    ws.fx.playMeleeHitFeedback();
  }
}

