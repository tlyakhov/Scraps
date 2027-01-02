'use strict';

/**
 * Terrain Spawn Point Scanner & Multi-Team Distribution Planner.
 *
 * Scans vertical columns across the SDF field to locate both open-sky and
 * underground Swiss-cheese cavern floor surfaces with adequate floor thickness,
 * gentle local slope, and full vertical headroom for a Scrap collision hull.
 * Distributes 2–4 teams respecting independent spread ratios (`0.10..1.00`) and
 * `mixed` vs `opposed` layouts.
 */

export const SPAWN_PLANNER_CONFIG = Object.freeze({
  SCAN_STEP_X: 18,
  SCAN_STEP_Y: 4,
  HEADROOM_PX: 58,
  FLOOR_DEPTH_PX: 14,
  MAX_LOCAL_SLOPE_PX: 18,
  MIN_WATER_CLEARANCE_PX: 54,
  UNDERGROUND_SPAWN_SHARE: 0.38,
});

/**
 * Scans column `x` from sky downward to water, returning every air-to-solid
 * landing transition along with whether solid terrain existed overhead (`isUnderground`).
 *
 * @param {import('../terrainPhysics.js').TerrainPhysics} terrain
 * @param {number} x
 * @returns {Array<{ y: number, isUnderground: boolean }>}
 */
export function findAllGroundSurfaces(terrain, x) {
  if (x < 0 || x >= terrain.width) return [];
  const surfaces = [];
  const minY = Math.max(96, Math.round(terrain.height * 0.1));
  const maxY = terrain.waterY - SPAWN_PLANNER_CONFIG.MIN_WATER_CLEARANCE_PX;
  let prevSolid = terrain.sampleField(x, minY - 4) >= 0;
  let sawSolidAbove = prevSolid;

  for (let y = minY; y <= maxY; y += SPAWN_PLANNER_CONFIG.SCAN_STEP_Y) {
    const nowSolid = terrain.sampleField(x, y) >= 0;
    if (!prevSolid && nowSolid) {
      let ry = y;
      while (ry > minY && terrain.sampleField(x, ry - 1) >= 0) ry -= 1;
      surfaces.push({ y: ry, isUnderground: sawSolidAbove });
    }
    if (nowSolid) sawSolidAbove = true;
    prevSolid = nowSolid;
  }
  return surfaces;
}

/**
 * Collects all verified walkable spawn points (surface and underground cavern floors)
 * that satisfy thickness, local slope, and Scrap headroom invariants.
 *
 * @param {import('../terrainPhysics.js').TerrainPhysics} terrain
 * @returns {Array<{ x: number, y: number, isUnderground: boolean }>}
 */
export function collectSpawnCandidates(terrain) {
  const candidates = [];
  const margin = Math.max(120, Math.round(terrain.width * 0.06));
  const minY = Math.max(120, Math.round(terrain.height * 0.12));
  const maxY = terrain.waterY - SPAWN_PLANNER_CONFIG.MIN_WATER_CLEARANCE_PX;

  for (let x = margin; x < terrain.width - margin; x += SPAWN_PLANNER_CONFIG.SCAN_STEP_X) {
    const surfaces = findAllGroundSurfaces(terrain, x);
    for (const surf of surfaces) {
      const y = surf.y;
      if (y > maxY || y < minY) continue;
      if (
        !terrain.isSolid(x, y + 6) ||
        !terrain.isSolid(x, y + SPAWN_PLANNER_CONFIG.FLOOR_DEPTH_PX)
      ) {
        continue;
      }
      const yL = terrain.findGroundNear(x - 16, y, 16, 16);
      const yR = terrain.findGroundNear(x + 16, y, 16, 16);
      if (
        yL === null ||
        yR === null ||
        Math.abs(yL - yR) > SPAWN_PLANNER_CONFIG.MAX_LOCAL_SLOPE_PX
      ) {
        continue;
      }
      let clearSpace = true;
      for (let h = 8; h <= SPAWN_PLANNER_CONFIG.HEADROOM_PX; h += 8) {
        if (
          terrain.isSolid(x - 15, y - h) ||
          terrain.isSolid(x, y - h) ||
          terrain.isSolid(x + 15, y - h)
        ) {
          clearSpace = false;
          break;
        }
      }
      if (clearSpace) {
        candidates.push({
          x,
          y: Math.min(y, yL, yR),
          isUnderground: surf.isUnderground,
        });
      }
    }
  }
  return candidates;
}

/**
 * Selects `count` evenly spaced valid spawn points across the terrain.
 *
 * @param {import('../terrainPhysics.js').TerrainPhysics} terrain
 * @param {number} count
 * @returns {Array<{ x: number, y: number }>}
 */
export function findSpawnPoints(terrain, count) {
  const candidates = collectSpawnCandidates(terrain);
  const points = [];
  if (candidates.length < count) {
    for (let i = 0; i < count; i++) {
      const denom = Math.max(1, count - 1);
      const x = Math.floor(220 + ((terrain.width - 440) * i) / denom);
      const y = terrain.findTopGroundY(x) || Math.round(terrain.waterY - 220);
      points.push({ x, y });
    }
    return points;
  }

  const minX = candidates[0].x;
  const maxX = candidates[candidates.length - 1].x;
  const span = maxX - minX;
  for (let i = 0; i < count; i++) {
    const targetX = minX + (span * (i + 0.5)) / count;
    let best = candidates[0];
    let bestDist = Infinity;
    for (const c of candidates) {
      const d = Math.abs(c.x - targetX);
      if (d < bestDist) {
        bestDist = d;
        best = c;
      }
    }
    points.push({ x: best.x, y: best.y });
  }
  return points;
}

/**
 * Computes non-overlapping spawn positions for 2 to 4 teams respecting independent
 * spread ratios (`0.10..1.00`), underground Swiss-cheese quota, and `mixed` vs `opposed` layout.
 *
 * @param {import('../terrainPhysics.js').TerrainPhysics} terrain
 * @param {Array<{ slotId: string, count: number, spread?: number }>} [teamSpecs=[]]
 * @param {{ spawnLayout?: 'mixed' | 'opposed' }} [opts={}]
 * @returns {Record<string, Array<{ x: number, y: number, isUnderground?: boolean }>>}
 */
export function findMultiTeamSpawnPoints(terrain, teamSpecs = [], opts = {}) {
  const specs = (teamSpecs || [])
    .filter((s) => s && s.slotId && (s.count || 0) > 0)
    .map((s) => ({
      slotId: s.slotId,
      count: Math.max(0, Math.round(s.count)),
      spread: Math.max(0.1, Math.min(1.0, Number(s.spread) || 0.85)),
    }));

  const result = {};
  for (const s of teamSpecs || []) {
    if (s?.slotId) result[s.slotId] = [];
  }
  if (specs.length === 0) return result;

  const spawnLayout = opts.spawnLayout === 'opposed' ? 'opposed' : 'mixed';
  const totalCount = specs.reduce((acc, s) => acc + s.count, 0);
  const candidates = collectSpawnCandidates(terrain);
  if (candidates.length < 2) {
    const fallback = findSpawnPoints(terrain, totalCount);
    let cursor = 0;
    for (const s of specs) {
      result[s.slotId] = fallback.slice(cursor, cursor + s.count);
      cursor += s.count;
    }
    return result;
  }

  const minX = candidates.reduce((m, c) => Math.min(m, c.x), Infinity);
  const maxX = candidates.reduce((m, c) => Math.max(m, c.x), -Infinity);
  const totalSpan = Math.max(120, maxX - minX);
  const undergroundCandidates = candidates.filter((c) => c.isUnderground);
  const surfaceCandidates = candidates.filter((c) => !c.isUnderground);
  const chosenPts = [];
  let undergroundPicked = 0;
  const targetUnderground =
    undergroundCandidates.length > 0
      ? Math.max(1, Math.round(totalCount * SPAWN_PLANNER_CONFIG.UNDERGROUND_SPAWN_SHARE))
      : 0;
  let spawnIndex = 0;

  const pickClosestUnused = (targetX, minSep = 38, preferUnderground = false) => {
    const searchPool = (pool, maxHorizDist = Infinity) => {
      let best = null;
      let bestScore = Infinity;
      for (const c of pool) {
        const tooClose = chosenPts.some((pt) => Math.hypot(pt.x - c.x, pt.y - c.y) < minSep);
        if (tooClose) continue;
        const d = Math.abs(c.x - targetX);
        if (d > maxHorizDist) continue;
        if (d < bestScore) {
          bestScore = d;
          best = c;
        }
      }
      return best;
    };

    let best = null;
    if (preferUnderground && undergroundCandidates.length > 0) {
      best = searchPool(undergroundCandidates, totalSpan * 0.34);
      if (!best && undergroundPicked === 0) {
        best = searchPool(undergroundCandidates, totalSpan * 0.65);
      }
    } else if (!preferUnderground && surfaceCandidates.length > 0) {
      best = searchPool(surfaceCandidates, totalSpan * 0.28);
    }

    if (!best) best = searchPool(candidates, Infinity);
    if (!best && minSep > 20) return pickClosestUnused(targetX, 20, preferUnderground);
    if (!best) {
      best = candidates.reduce((a, b) =>
        Math.abs(a.x - targetX) < Math.abs(b.x - targetX) ? a : b
      );
    }
    chosenPts.push({ x: best.x, y: best.y });
    if (best.isUnderground) undergroundPicked++;
    return { x: best.x, y: best.y, isUnderground: !!best.isUnderground };
  };

  const pickTeamWindow = (count, centerU, maxWindowFrac, spread) => {
    const winSpan = totalSpan * maxWindowFrac * spread;
    const half = winSpan * 0.5;
    const center = Math.max(minX + half, Math.min(maxX - half, minX + totalSpan * centerU));
    const start = center - half;
    const pts = [];
    for (let i = 0; i < count; i++) {
      const t = count === 1 ? 0.5 : i / (count - 1);
      const targetX = start + t * winSpan;
      const remainingSpawns = Math.max(1, totalCount - spawnIndex);
      const remainingNeed = Math.max(0, targetUnderground - undergroundPicked);
      const preferUnderground =
        remainingNeed > 0 && (remainingNeed >= remainingSpawns || spawnIndex % 2 === 1);
      spawnIndex++;
      pts.push(pickClosestUnused(targetX, spread < 0.25 ? 26 : 38, preferUnderground));
    }
    return pts;
  };

  const n = specs.length;
  const order = specs.map((_, idx) => idx);
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }

  if (spawnLayout === 'opposed') {
    const zoneFrac = Math.min(0.44, 0.88 / n);
    for (let i = 0; i < n; i++) {
      const spec = specs[order[i]];
      const centerU = (i + 0.5) / n;
      result[spec.slotId] = pickTeamWindow(spec.count, centerU, zoneFrac, spec.spread);
    }
    return result;
  }

  const allHighSpread = specs.every((s) => s.spread >= 0.78);
  if (allHighSpread) {
    for (let i = 0; i < n; i++) {
      const spec = specs[order[i]];
      const centerOffset = n === 1 ? 0.5 : 0.44 + (i / (n - 1)) * 0.12;
      result[spec.slotId] = pickTeamWindow(spec.count, centerOffset, 0.94, spec.spread);
    }
    return result;
  }

  for (let i = 0; i < n; i++) {
    const spec = specs[order[i]];
    const baseU = 0.16 + ((i + 0.5) / n) * 0.68;
    const jitter = (Math.random() - 0.5) * (0.14 / Math.max(1, n - 1));
    const anchor = Math.max(0.14, Math.min(0.86, baseU + jitter));
    result[spec.slotId] = pickTeamWindow(spec.count, anchor, 0.92, spec.spread);
  }
  return result;
}

/**
 * Selects well-spaced open-sky home flag base positions for each participating team.
 * For 2 teams, places `teamA` on the left base zone (~11% width) and `teamB` on the
 * right base zone (~89% width). For 3-4 teams, distributes bases evenly across the map.
 *
 * @param {import('../terrainPhysics.js').TerrainPhysics} terrain
 * @param {string[]} slotIds
 * @returns {Record<string, { x: number, y: number }>}
 */
export function findTeamFlagBases(terrain, slotIds = ['teamA', 'teamB']) {
  const slots = (slotIds || []).filter(Boolean);
  const bases = {};
  if (slots.length === 0) return bases;

  const candidates = collectSpawnCandidates(terrain);
  const surfaceCandidates = candidates.filter((c) => !c.isUnderground);
  const pool = surfaceCandidates.length >= slots.length ? surfaceCandidates : candidates;

  const W = terrain.width || 5760;
  const minX = pool.length > 0 ? pool.reduce((m, c) => Math.min(m, c.x), Infinity) : Math.round(W * 0.08);
  const maxX = pool.length > 0 ? pool.reduce((m, c) => Math.max(m, c.x), -Infinity) : Math.round(W * 0.92);
  const span = Math.max(200, maxX - minX);
  const chosen = [];

  for (let i = 0; i < slots.length; i++) {
    const slotId = slots[i];
    // For 2 teams: anchors at 8% and 92% of playable terrain span so CTF runs cross the full 2x map
    const frac = slots.length === 2
      ? (i === 0 ? 0.08 : 0.92)
      : (0.08 + (i / Math.max(1, slots.length - 1)) * 0.84);
    const targetX = minX + span * frac;

    let best = null;
    let bestScore = Infinity;
    for (const c of pool) {
      if (chosen.some((p) => Math.abs(p.x - c.x) < Math.min(360, span * 0.25))) continue;
      // Prefer flat, elevated dry spots well above water
      const waterClear = Math.max(0, (terrain.waterY || 1212) - c.y);
      const score = Math.abs(c.x - targetX) + (waterClear < 110 ? 180 : 0);
      if (score < bestScore) {
        bestScore = score;
        best = c;
      }
    }

    if (!best) {
      const fx = Math.round(Math.max(140, Math.min(W - 140, targetX)));
      const fy = terrain.findTopGroundY(fx) ?? Math.round((terrain.waterY || 1212) - 200);
      best = { x: fx, y: fy };
    }
    chosen.push(best);
    bases[slotId] = { x: best.x, y: best.y };
  }
  return bases;
}

/**
 * Computes CTF squad spawn positions clustered near each team's home flag base.
 *
 * @param {import('../terrainPhysics.js').TerrainPhysics} terrain
 * @param {Array<{ slotId: string, count: number, spread?: number }>} teamSpecs
 * @param {Record<string, { x: number, y: number }>} flagBases
 * @returns {Record<string, Array<{ x: number, y: number }>>}
 */
export function findTeamBaseSpawns(terrain, teamSpecs = [], flagBases = {}) {
  const candidates = collectSpawnCandidates(terrain);
  const surfacePool = candidates.filter((c) => !c.isUnderground);
  const pool = surfacePool.length >= 8 ? surfacePool : candidates;
  const used = [];
  const result = {};

  for (const spec of teamSpecs) {
    if (!spec?.slotId) continue;
    const count = Math.max(0, Math.round(spec.count || 0));
    const base = flagBases[spec.slotId];
    const pts = [];
    const baseX = base?.x ?? Math.round((terrain.width || 5760) * 0.5);
    const spreadPx = Math.max(140, Math.min(900, (spec.spread ?? 0.45) * 900));
    const inwardDir = baseX < (terrain.width || 5760) * 0.5 ? 1 : -1;

    for (let i = 0; i < count; i++) {
      // Arrange squad slightly in front of and around their home flag
      const offset = (i + 0.6) * (spreadPx / Math.max(1, count));
      const targetX = Math.max(
        100,
        Math.min((terrain.width || 5760) - 100, baseX + inwardDir * (56 + offset * 0.72))
      );

      let best = null;
      let bestDist = Infinity;
      for (const c of pool) {
        if (base && Math.hypot(c.x - base.x, c.y - base.y) < 34) continue;
        if (used.some((u) => Math.hypot(u.x - c.x, u.y - c.y) < 42)) continue;
        const d = Math.abs(c.x - targetX) + Math.abs(c.y - (base?.y ?? c.y)) * 0.18;
        if (d < bestDist) {
          bestDist = d;
          best = c;
        }
      }
      if (!best) {
        const fx = Math.round(targetX);
        const fy = terrain.findTopGroundY(fx) ?? (base?.y ?? Math.round((terrain.waterY || 1212) - 200));
        best = { x: fx, y: fy };
      }
      used.push(best);
      pts.push({ x: best.x, y: best.y });
    }
    result[spec.slotId] = pts;
  }
  return result;
}
