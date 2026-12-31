'use strict';

/**
 * Generic Full-Map Terrain-Graph Traverser (BFS over `24x48` walkable surface graph).
 *
 * Given ANY neural-chosen waypoint `(goalX, goalY)` anywhere on the arena —
 * including underground tunnels, cave floors, or hills on the far side of the map —
 * computes a multi-step walkable/jumpable path through `terrainPhysics` and returns
 * the immediate local movement step `{ dir, duration, jump, targetX, reachableX, reachableY, pathDist }`.
 *
 * Contains zero tactical scoring or combat heuristics: pure geometric pathfinding.
 */

import { WORLD_W, WATER_Y } from '../constants.js';
import { NEURAL_AI_SPEC, goalCellToWorld } from './neuralConfig.js';

const S = NEURAL_AI_SPEC;

/**
 * Traces a realistic local ground walk/jump segment from `(startX, startY)` in
 * direction `dir` for up to `maxDistPx`, stopping safely before water or walls.
 */
export function traceLocalTerrainStep(scene, startX, startY, dir, maxDistPx, allowJump = true) {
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
  const maxDropDown = 76;

  while (walked + stepPx <= maxDistPx) {
    const nx = cx + dir * stepPx;
    if (nx < 46 || nx > W - 46) break;

    const ny = terrain.findGroundNear ? terrain.findGroundNear(nx, cy, maxClimbUp, maxDropDown) : null;
    if (ny === null || ny >= wy - 44) break;
    if (terrain.isSolid(nx, ny - 20)) break;

    if (cy - ny > 20) {
      if (!allowJump) break;
      neededJump = true;
    }

    cx = nx;
    cy = ny;
    walked += stepPx;
  }

  return { x: cx, y: cy, dist: walked, neededJump };
}

/**
 * Runs a lightweight BFS on the `24x48` walkable surface graph derived from `obs.mapGrid`
 * to find a route from the character's current location to ANY target cell `goalCellIdx`
 * (even underground across the map), then translates the first leg into an executable
 * local movement command for this turn (up to `maxStepPx`).
 */
export function planRouteToGoalCell(scene, character, mapGrid, goalCellIdx, maxStepPx = 220) {
  const W = scene.worldW || WORLD_W;
  const wy = scene.waterY || WATER_Y;
  const mh = S.MAP_H;
  const mw = S.MAP_W;
  const mPlane = mh * mw;
  const mapTop = 40;
  const mapSpanY = Math.max(200, wy + 20 - mapTop);

  const goalWorld = goalCellToWorld(goalCellIdx, W, wy);
  const startC = Math.max(0, Math.min(mw - 1, Math.floor((character.x / W) * mw)));
  const startR = Math.max(0, Math.min(mh - 1, Math.floor((((character.y - 16) - mapTop) / mapSpanY) * mh)));
  const goalC = Math.max(0, Math.min(mw - 1, Math.floor((goalWorld.x / W) * mw)));
  const goalR = Math.max(0, Math.min(mh - 1, Math.floor(((goalWorld.y - mapTop) / mapSpanY) * mh)));

  if (Math.abs(goalC - startC) <= 1 && Math.abs(goalR - startR) <= 1) {
    return {
      dir: 0,
      duration: 0,
      jump: false,
      targetX: character.x,
      endX: character.x,
      endY: character.y,
      reachable: true,
      stepsToGoal: 0,
    };
  }

  const isAirSafe = (r, c) => {
    if (r < 0 || r >= mh || c < 0 || c >= mw) return false;
    const idx = r * mw + c;
    return mapGrid[idx] < 0.5 && mapGrid[mPlane + idx] < 0.5;
  };
  const isWalkable = (r, c) => {
    if (!isAirSafe(r, c)) return false;
    return r + 1 < mh && mapGrid[(r + 1) * mw + c] > 0.5;
  };

  // BFS over walkable cells (supports walking flat, climbing up 1-2 cells via jump, dropping down 1-3 cells into tunnels/caverns)
  const total = mh * mw;
  const parent = new Int16Array(total).fill(-1);
  const dist = new Int16Array(total).fill(-1);
  const queue = new Int16Array(total);
  let qHead = 0;
  let qTail = 0;

  const startIdx = startR * mw + startC;
  dist[startIdx] = 0;
  queue[qTail++] = startIdx;

  let bestIdx = startIdx;
  let bestManh = Math.abs(goalC - startC) + Math.abs(goalR - startR);

  while (qHead < qTail) {
    const cur = queue[qHead++];
    const cr = Math.floor(cur / mw);
    const cc = cur % mw;
    const cd = dist[cur];

    const manh = Math.abs(goalC - cc) + Math.abs(goalR - cr);
    if (manh < bestManh) {
      bestManh = manh;
      bestIdx = cur;
      if (manh <= 1) break;
    }

    // Explore horizontal neighbors with climb/drop transitions (including entering underground tunnels!)
    for (let dc = -1; dc <= 1; dc += 2) {
      const nc = cc + dc;
      if (nc < 1 || nc >= mw - 1) continue;
      // Check flat (dr=0), climb/jump up (dr=-1, -2), drop down (dr=+1, +2, +3)
      for (let dr = -2; dr <= 3; dr++) {
        const nr = cr + dr;
        if (!isWalkable(nr, nc)) continue;
        // Ensure vertical clearance when climbing or dropping through a tunnel opening
        if (dr < 0 && !isAirSafe(cr - 1, cc)) continue;
        if (dr > 1 && !isAirSafe(cr, nc)) continue;
        const nIdx = nr * mw + nc;
        if (dist[nIdx] !== -1) continue;
        dist[nIdx] = cd + 1;
        parent[nIdx] = cur;
        queue[qTail++] = nIdx;
      }
    }
  }

  // Reconstruct path from startIdx -> bestIdx to find the first leg direction
  if (bestIdx === startIdx) {
    // Goal is unreachable on foot; stay put cleanly
    return {
      dir: 0,
      duration: 0,
      jump: false,
      targetX: character.x,
      endX: character.x,
      endY: character.y,
      reachable: false,
      stepsToGoal: 99,
    };
  }

  const path = [];
  let cur = bestIdx;
  while (cur !== -1 && cur !== startIdx) {
    path.push(cur);
    cur = parent[cur];
  }
  path.reverse();

  // Follow the initial contiguous horizontal direction along the BFS path up to maxStepPx
  const firstC = path[0] % mw;
  const dir = firstC >= startC ? 1 : -1;
  let desiredPx = 0;
  let prevC = startC;
  for (let i = 0; i < path.length; i++) {
    const pc = path[i] % mw;
    const stepDir = pc > prevC ? 1 : pc < prevC ? -1 : dir;
    if (stepDir !== dir) break;
    desiredPx += W / mw;
    prevC = pc;
    if (desiredPx >= maxStepPx) break;
  }

  const traced = traceLocalTerrainStep(scene, character.x, character.y, dir, Math.min(maxStepPx, desiredPx + 14), true);
  if (traced.dist < 18) {
    return {
      dir: 0,
      duration: 0,
      jump: false,
      targetX: character.x,
      endX: character.x,
      endY: character.y,
      reachable: false,
      stepsToGoal: path.length,
    };
  }

  const duration = Math.max(0.35, Math.min(2.6, traced.dist / 98 + (traced.neededJump ? 0.35 : 0.1)));
  const destR = Math.floor(bestIdx / mw);
  const destC = bestIdx % mw;
  const destX = ((destC + 0.5) / mw) * W;
  const destY = mapTop + ((destR + 0.5) / mh) * mapSpanY + 16;
  return {
    dir,
    duration,
    jump: traced.neededJump,
    targetX: traced.x,
    endX: traced.x,
    endY: traced.y,
    destX,
    destY,
    reachable: bestManh <= 2,
    stepsToGoal: path.length,
  };
}
