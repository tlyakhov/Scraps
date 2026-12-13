'use strict';

/**
 * Pure Wave Function Collapse (WFC) Constraint Solver.
 *
 * Implements Minimum Remaining Values (MRV) cell selection using weighted Shannon
 * entropy H(c) = ln(sum(w_i)) - (sum(w_i * ln(w_i)) / sum(w_i)) combined with
 * queue-driven AC-3 arc consistency propagation across 4-neighbor sockets (N, E, S, W).
 * Retries deterministically on rare contradictions before falling back safely.
 */

import {
  WFC_CONFIG,
  WFC_TOPOLOGIES,
  WFC_MATERIAL_GROUPS,
  WFC_SOCKETS,
  WFC_TILE_CATALOG,
  TILE_COUNT,
  TILE_INDEX_BY_ID,
  SKY_AIR_IDX,
  WATER_CHANNEL_IDX,
  WFC_ADJ,
  DIR_DX,
  DIR_DY,
  getBiomeMaterialRule,
} from './wfcTileCatalog.js';

const S = WFC_SOCKETS;

/**
 * Selects the WFC topology mode and archetype profile from the requested archetype + RNG.
 */
export function resolveWfcArchetypePlan(forcedArchetype, rng) {
  const validArchetypes = [
    'swiss_cheese',
    'tiered_cliffs',
    'classic_hills',
    'twin_peaks',
    'mesa_valley',
    'archipelago',
    'floating_platforms',
  ];
  const randomPool = [
    'swiss_cheese',
    'classic_hills',
    'archipelago',
    'floating_platforms',
    'tiered_cliffs',
    'mesa_valley',
    'archipelago',
    'floating_platforms',
    'swiss_cheese',
    'twin_peaks',
  ];
  const archetype = validArchetypes.includes(forcedArchetype)
    ? forcedArchetype
    : randomPool[Math.floor(rng() * randomPool.length)];

  let topology = WFC_TOPOLOGIES.CONTINUOUS;
  let cavernBoost = 1.0;
  let floatBoost = 1.0;
  let islandCount = 1;

  switch (archetype) {
    case 'archipelago':
      topology = WFC_TOPOLOGIES.MULTI_ISLAND;
      islandCount = 2 + Math.floor(rng() * 3); // 2, 3, or 4 distinct islands in the water
      cavernBoost = 1.15;
      floatBoost = 1.1;
      break;
    case 'floating_platforms':
      topology = WFC_TOPOLOGIES.FLOATING_ISLANDS;
      islandCount = 2 + Math.floor(rng() * 2); // 2-3 lower anchor islets beneath sky platforms
      cavernBoost = 1.05;
      floatBoost = 2.6;
      break;
    case 'twin_peaks':
      topology = rng() < 0.55 ? WFC_TOPOLOGIES.MULTI_ISLAND : WFC_TOPOLOGIES.CONTINUOUS;
      islandCount = topology === WFC_TOPOLOGIES.MULTI_ISLAND ? 2 : 1;
      cavernBoost = 1.15;
      floatBoost = 1.0;
      break;
    case 'swiss_cheese':
      topology = WFC_TOPOLOGIES.CONTINUOUS;
      cavernBoost = 2.3;
      floatBoost = 1.05;
      break;
    case 'tiered_cliffs':
      topology = WFC_TOPOLOGIES.CONTINUOUS;
      cavernBoost = 1.3;
      floatBoost = 1.4;
      break;
    case 'mesa_valley':
      topology = WFC_TOPOLOGIES.CONTINUOUS;
      cavernBoost = 1.0;
      floatBoost = 1.15;
      break;
    default:
      // 'classic_hills'
      topology = WFC_TOPOLOGIES.CONTINUOUS;
      cavernBoost = 1.0;
      floatBoost = 0.95;
      break;
  }

  return { archetype, topology, islandCount, cavernBoost, floatBoost };
}

/**
 * Generates horizontal biome zones spanning [0..width] before WFC collapse so every
 * WFC grid column knows its material rules upfront.
 */
export function buildWfcBiomeZones(width, palette, rng) {
  const safePalette = Array.isArray(palette) && palette.length > 0 ? palette : ['grass'];
  const zoneCount =
    safePalette.length === 1
      ? 1
      : Math.max(3, Math.min(6, safePalette.length + (width > 3200 ? 1 : 0)));
  const weights = [];
  let totalW = 0;
  for (let i = 0; i < zoneCount; i++) {
    const wt = 0.72 + rng() * 0.58;
    weights.push(wt);
    totalW += wt;
  }
  const zones = [];
  let cursorX = 0;
  for (let i = 0; i < zoneCount; i++) {
    const span = i === zoneCount - 1 ? width - cursorX : (weights[i] / totalW) * width;
    zones.push({
      x0: cursorX,
      x1: cursorX + span,
      biome: safePalette[i % safePalette.length],
    });
    cursorX += span;
  }
  return zones;
}

/**
 * Computes which macro-columns are water channels vs landmass columns and each
 * landmass column's target surface elevation row (used to bias WFC tile domains).
 */
function buildColumnTopologyPlan(gridCols, gridRows, plan, fillRatio, colBiomes, rng) {
  const isChannel = new Uint8Array(gridCols);
  const targetSurfRow = new Int16Array(gridCols);
  targetSurfRow.fill(-1);

  const edgeCols = Math.max(
    WFC_CONFIG.ISLAND_EDGE_MARGIN_COLS,
    Math.min(Math.floor(gridCols * 0.16), Math.round(gridCols * (0.04 + (0.5 - fillRatio) * 0.22)))
  );

  // Outer left/right water margins so coastlines drop cleanly into the ocean
  for (let c = 0; c < edgeCols; c++) {
    isChannel[c] = 1;
    isChannel[gridCols - 1 - c] = 1;
  }

  const usableStart = edgeCols;
  const usableEnd = gridCols - 1 - edgeCols;
  const usableSpan = Math.max(4, usableEnd - usableStart + 1);

  if (plan.topology === WFC_TOPOLOGIES.MULTI_ISLAND || plan.topology === WFC_TOPOLOGIES.FLOATING_ISLANDS) {
    const numIslands = Math.max(2, Math.min(4, plan.islandCount));
    const channelW = gridCols >= 24 ? (plan.topology === WFC_TOPOLOGIES.FLOATING_ISLANDS ? 3 : 2) : 2;
    const totalChannels = numIslands - 1;
    const minIslandW = Math.max(3, Math.floor((usableSpan - totalChannels * channelW) / numIslands));
    if (minIslandW >= 3) {
      for (let i = 1; i < numIslands; i++) {
        const rawCenter = usableStart + Math.round((usableSpan * i) / numIslands);
        const jitter = Math.round((rng() - 0.5) * 2);
        const cStart = Math.max(
          usableStart + 2,
          Math.min(usableEnd - 2 - channelW, rawCenter + jitter - Math.floor(channelW * 0.5))
        );
        for (let k = 0; k < channelW; k++) {
          isChannel[cStart + k] = 1;
        }
      }
    }
  }

  // Compute each landmass column's target elevation row respecting material & archetype rules
  const skyReserveRows = Math.max(2, Math.min(4, Math.floor(gridRows * 0.24)));
  const lowestSurfRow = Math.max(skyReserveRows + 1, gridRows - 3);
  const highestSurfRow = skyReserveRows;
  const heightSpan = Math.max(1, lowestSurfRow - highestSurfRow);
  const baseFrac =
    plan.topology === WFC_TOPOLOGIES.FLOATING_ISLANDS
      ? Math.max(0.28, Math.min(0.62, fillRatio * 0.85))
      : Math.max(0.35, Math.min(0.82, fillRatio * 1.18));

  const phaseA = rng() * Math.PI * 2;
  const phaseB = rng() * Math.PI * 2;

  for (let c = 0; c < gridCols; c++) {
    if (isChannel[c]) {
      targetSurfRow[c] = -1;
      continue;
    }
    const u = (c + 0.5) / gridCols;
    const biome = colBiomes[c];
    const matRule = getBiomeMaterialRule(biome);

    let elevNorm = baseFrac;
    switch (plan.archetype) {
      case 'swiss_cheese':
        elevNorm = Math.min(
          0.92,
          baseFrac + 0.16 + Math.sin(u * Math.PI) * 0.22 + Math.sin(u * Math.PI * 4 + phaseA) * 0.08
        );
        break;
      case 'twin_peaks': {
        const p1 = Math.exp(-Math.pow((u - 0.26) / 0.15, 2)) * 0.44;
        const p2 = Math.exp(-Math.pow((u - 0.74) / 0.15, 2)) * 0.44;
        elevNorm = Math.min(0.92, baseFrac * 0.62 + p1 + p2);
        break;
      }
      case 'tiered_cliffs': {
        const tier = Math.floor(((Math.sin(u * Math.PI * 3.2 + phaseA) + 1) * 0.5) * 3.4) / 3;
        elevNorm = Math.min(0.92, baseFrac * 0.65 + tier * 0.42);
        break;
      }
      case 'mesa_valley': {
        const sq = Math.tanh(Math.sin(u * Math.PI * 3.5 + phaseA) * 3.2);
        elevNorm = Math.min(0.9, baseFrac + sq * 0.22);
        break;
      }
      case 'floating_platforms':
        elevNorm = Math.min(
          0.66,
          baseFrac * 0.72 + Math.sin(u * Math.PI * 3 + phaseA) * 0.12
        );
        break;
      default:
        elevNorm =
          baseFrac +
          Math.sin(u * Math.PI * 3.2 + phaseA) * 0.16 * matRule.hillAmplitude +
          Math.cos(u * Math.PI * 6.5 + phaseB) * 0.08 * matRule.hillAmplitude;
        break;
    }

    // Material-specific terrace quantization: masonry snaps to clean stepped levels!
    if (matRule.group === WFC_MATERIAL_GROUPS.MASONRY) {
      elevNorm = Math.round(elevNorm * 4) / 4;
    } else if (biome === 'shallow_water') {
      elevNorm = Math.max(0.24, elevNorm - 0.14);
    }

    const clamped = Math.max(0.18, Math.min(0.92, elevNorm));
    const row = Math.round(lowestSurfRow - clamped * heightSpan);
    targetSurfRow[c] = Math.max(highestSurfRow, Math.min(lowestSurfRow, row));
  }

  // Smooth extreme 3+ row jumps between adjacent non-masonry grounded columns so terrain is navigable
  for (let pass = 0; pass < 2; pass++) {
    for (let c = 1; c < gridCols - 1; c++) {
      if (isChannel[c]) continue;
      const mat = getBiomeMaterialRule(colBiomes[c]);
      const maxDelta = mat.group === WFC_MATERIAL_GROUPS.MASONRY ? 2 : 1;
      if (!isChannel[c - 1]) {
        const diff = targetSurfRow[c] - targetSurfRow[c - 1];
        if (Math.abs(diff) > maxDelta) {
          targetSurfRow[c] = targetSurfRow[c - 1] + Math.sign(diff) * maxDelta;
        }
      }
    }
  }

  return { isChannel, targetSurfRow };
}

/**
 * Computes per-cell initial allowed tile set & weights based on material rules,
 * column topology, elevation bands, floating-platform sky corridors, and light spacing.
 */
function buildCellDomainsAndWeights(
  gridCols,
  gridRows,
  colBiomes,
  topologyPlan,
  plan,
  rng
) {
  const cellCount = gridCols * gridRows;
  const domains = new Array(cellCount);
  const cellWeights = new Array(cellCount);

  // Pick 1–2 dedicated floating-platform sky rows depending on topology
  const floatRows = new Set();
  const minFloatRow = 2;
  const maxFloatRow = Math.max(3, Math.min(gridRows - 4, 5));
  if (plan.topology === WFC_TOPOLOGIES.FLOATING_ISLANDS) {
    floatRows.add(minFloatRow);
    if (maxFloatRow >= minFloatRow + 2) floatRows.add(minFloatRow + 2);
  } else {
    floatRows.add(minFloatRow + (rng() < 0.45 && maxFloatRow > minFloatRow ? 1 : 0));
  }

  // Decide floating platform horizontal spans gently so multi-tile sky bridges form reliably
  const floatSlots = new Uint8Array(cellCount);
  const targetFloatClusters =
    plan.topology === WFC_TOPOLOGIES.FLOATING_ISLANDS
      ? Math.max(3, Math.min(6, Math.round(gridCols / 4.5)))
      : Math.max(2, Math.min(4, Math.round(gridCols / 7.5)));

  const floatRowList = [...floatRows];
  for (let k = 0; k < targetFloatClusters; k++) {
    const r = floatRowList[k % floatRowList.length];
    const slotCenter = Math.round(
      2 + ((k + 0.5) / targetFloatClusters) * Math.max(4, gridCols - 5) + (rng() - 0.5) * 1.6
    );
    const spanLen = plan.topology === WFC_TOPOLOGIES.FLOATING_ISLANDS
      ? 2 + Math.floor(rng() * 3) // 2..4 tiles wide!
      : 1 + Math.floor(rng() * 2); // 1..2 tiles wide!
    const c0 = Math.max(2, Math.min(gridCols - 2 - spanLen, slotCenter - Math.floor(spanLen * 0.5)));

    // Verify open vertical clearance above ground (at least 2 full rows above targetSurfRow)
    let clear = true;
    for (let c = c0 - 1; c <= c0 + spanLen; c++) {
      if (c < 1 || c >= gridCols - 1) {
        clear = false;
        break;
      }
      const surfR = topologyPlan.targetSurfRow[c];
      if (surfR >= 0 && surfR <= r + 1) {
        clear = false;
        break;
      }
      if (floatSlots[r * gridCols + c]) {
        clear = false;
        break;
      }
    }
    if (!clear) continue;
    for (let c = c0; c < c0 + spanLen; c++) {
      floatSlots[r * gridCols + c] = spanLen === 1 ? 1 : c === c0 ? 2 : c === c0 + spanLen - 1 ? 4 : 3;
    }
  }

  for (let r = 0; r < gridRows; r++) {
    for (let c = 0; c < gridCols; c++) {
      const idx = r * gridCols + c;
      const dom = new Uint8Array(TILE_COUNT);
      const wts = new Float32Array(TILE_COUNT);
      const biome = colBiomes[c];
      const matRule = getBiomeMaterialRule(biome);
      const isChan = topologyPlan.isChannel[c] === 1;
      const surfR = topologyPlan.targetSurfRow[c];
      const fSlot = floatSlots[idx];

      // Top sky row (r === 0) is ALWAYS open sky air for headroom
      if (r === 0) {
        dom[SKY_AIR_IDX] = 1;
        wts[SKY_AIR_IDX] = 1.0;
        domains[idx] = dom;
        cellWeights[idx] = wts;
        continue;
      }

      // Floating platform slot (can even hover over water channels!)
      if (fSlot > 0) {
        const targetId =
          fSlot === 1
            ? 'float_solo'
            : fSlot === 2
              ? 'float_left'
              : fSlot === 3
                ? 'float_mid'
                : 'float_right';
        const fIdx = TILE_INDEX_BY_ID.get(targetId);
        dom[fIdx] = 1;
        wts[fIdx] = 3.0 * plan.floatBoost;
        // Also allow sky_air on non-floating topologies occasionally so WFC has genuine choice
        if (plan.topology !== WFC_TOPOLOGIES.FLOATING_ISLANDS && fSlot === 1) {
          dom[SKY_AIR_IDX] = 1;
          wts[SKY_AIR_IDX] = 0.35;
        }
        domains[idx] = dom;
        cellWeights[idx] = wts;
        continue;
      }

      // Open water channel column (below any floating platform)
      if (isChan) {
        const belowFloat = r > 0 && floatSlots[(r - 1) * gridCols + c] > 0;
        if (r >= gridRows - 3 && !belowFloat) {
          dom[WATER_CHANNEL_IDX] = 1;
          wts[WATER_CHANNEL_IDX] = 3.0;
        } else {
          dom[SKY_AIR_IDX] = 1;
          wts[SKY_AIR_IDX] = 3.0;
          // Allow WFC light fixtures right on top of a floating platform spanning a channel!
          if (r < gridRows - 1 && floatSlots[(r + 1) * gridCols + c] > 0) {
            enableMaterialLights(dom, wts, matRule, 1.35);
          }
          if (r >= gridRows - 4) {
            dom[WATER_CHANNEL_IDX] = 1;
            wts[WATER_CHANNEL_IDX] = 1.5;
          }
        }
        domains[idx] = dom;
        cellWeights[idx] = wts;
        continue;
      }

      // Grounded column: classify row relative to surfR
      if (r < surfR - 1) {
        dom[SKY_AIR_IDX] = 1;
        wts[SKY_AIR_IDX] = 4.0;
        if (r < gridRows - 1 && floatSlots[(r + 1) * gridCols + c] > 0) {
          enableMaterialLights(dom, wts, matRule, 1.45);
        }
      } else if (r === surfR - 1) {
        // Directly above ground surface: either open air OR a WFC light fixture tile!
        dom[SKY_AIR_IDX] = 1;
        wts[SKY_AIR_IDX] = 2.6;
        enableMaterialLights(dom, wts, matRule, 1.15);
      } else if (r === surfR) {
        // Ground surface tile: filter strictly to this column's material group!
        const leftIsWater = c > 0 && topologyPlan.isChannel[c - 1] === 1;
        const rightIsWater = c < gridCols - 1 && topologyPlan.isChannel[c + 1] === 1;
        for (let t = 0; t < TILE_COUNT; t++) {
          const tile = WFC_TILE_CATALOG[t];
          if (tile.category !== 'surface' || tile.group !== matRule.group) continue;

          const isLeftEdge = tile.sockets.W === S.WATER;
          const isRightEdge = tile.sockets.E === S.WATER;
          if (isLeftEdge && !leftIsWater) continue;
          if (isRightEdge && !rightIsWater) continue;
          if (!isLeftEdge && leftIsWater && (tile.sockets.W === S.SOLID || tile.sockets.W === S.SLOPE_HI)) {
            continue;
          }
          if (!isRightEdge && rightIsWater && (tile.sockets.E === S.SOLID || tile.sockets.E === S.SLOPE_HI)) {
            continue;
          }

          let w = tile.weight;
          if (tile.shapeKind === 'organic_basin') w *= matRule.basinBias;
          if (tile.element?.category === 'boulder') w *= matRule.boulderBias;
          if ((isLeftEdge && leftIsWater) || (isRightEdge && rightIsWater)) w *= 3.5;

          // Bias directional slopes toward neighboring target surface elevation
          if (!leftIsWater && !rightIsWater) {
            const prevR = c > 0 ? topologyPlan.targetSurfRow[c - 1] : surfR;
            const nextR = c < gridCols - 1 ? topologyPlan.targetSurfRow[c + 1] : surfR;
            if (prevR >= 0 && nextR >= 0) {
              if (nextR < surfR && (tile.shapeKind.endsWith('_up'))) w *= 2.4;
              if (nextR > surfR && (tile.shapeKind.endsWith('_dn'))) w *= 2.4;
            }
          }

          dom[t] = 1;
          wts[t] = Math.max(0.05, w);
        }
      } else {
        // Sub-surface interior row (r > surfR): solid core OR WFC cavern/bunker/geode!
        const depthBelowSurf = r - surfR;
        const rowsAboveSeabed = gridRows - 1 - r;
        const canCarveCavern =
          depthBelowSurf >= 1 &&
          rowsAboveSeabed >= 2 &&
          c >= 2 &&
          c <= gridCols - 3 &&
          !topologyPlan.isChannel[c - 1] &&
          !topologyPlan.isChannel[c + 1];

        for (let t = 0; t < TILE_COUNT; t++) {
          const tile = WFC_TILE_CATALOG[t];
          if (tile.group !== matRule.group) continue;
          if (tile.category === 'interior') {
            dom[t] = 1;
            wts[t] = tile.weight;
          } else if (tile.category === 'cavern' && canCarveCavern) {
            dom[t] = 1;
            wts[t] = tile.weight * matRule.cavernBias * plan.cavernBoost;
          }
        }
      }

      // Safety guard: guarantee non-empty domain
      let anyAllowed = false;
      for (let t = 0; t < TILE_COUNT; t++) {
        if (dom[t]) {
          anyAllowed = true;
          break;
        }
      }
      if (!anyAllowed) {
        dom[SKY_AIR_IDX] = 1;
        wts[SKY_AIR_IDX] = 1.0;
      }

      domains[idx] = dom;
      cellWeights[idx] = wts;
    }
  }

  return { domains, cellWeights };
}

function enableMaterialLights(dom, wts, matRule, boost = 1.0) {
  const lw = matRule.lightWeights || {};
  const map = [
    ['light_streetlamp', lw.streetlamp || 0],
    ['light_lantern', lw.lantern || 0],
    ['light_tiki', lw.tiki || 0],
    ['light_crystal', lw.crystal || 0],
  ];
  for (let i = 0; i < map.length; i++) {
    const w = map[i][1];
    if (w <= 0) continue;
    const tIdx = TILE_INDEX_BY_ID.get(map[i][0]);
    dom[tIdx] = 1;
    wts[tIdx] = w * boost;
  }
}

/**
 * Runs true Wave Function Collapse:
 *   1. Initial AC-3 constraint propagation over all cells.
 *   2. Repeatedly selects the uncollapsed cell with minimum Shannon entropy (MRV + tiny noise).
 *   3. Collapses that cell to one allowed tile sampled proportionally to its rule weight.
 *   4. Propagates neighbor socket constraints via queue-based arc consistency until quiescent.
 *   5. Returns `{ ok: true, grid }` or `{ ok: false }` on contradiction (so caller retries with new seed).
 */
function runWfcSolveAttempt(gridCols, gridRows, initDomains, cellWeights, rng) {
  const cellCount = gridCols * gridRows;
  const doms = new Array(cellCount);
  const collapsed = new Int16Array(cellCount);
  collapsed.fill(-1);
  const queue = [];
  const inQueue = new Uint8Array(cellCount);

  const enqueue = (idx) => {
    if (!inQueue[idx]) {
      inQueue[idx] = 1;
      queue.push(idx);
    }
  };

  for (let i = 0; i < cellCount; i++) {
    doms[i] = new Uint8Array(initDomains[i]);
    let count = 0;
    let only = -1;
    for (let t = 0; t < TILE_COUNT; t++) {
      if (doms[i][t]) {
        count++;
        only = t;
      }
    }
    if (count === 0) return { ok: false, grid: null };
    if (count === 1) collapsed[i] = only;
    enqueue(i);
  }

  const propagate = () => {
    let head = 0;
    while (head < queue.length) {
      const cur = queue[head++];
      inQueue[cur] = 0;
      const cx = cur % gridCols;
      const cy = (cur - cx) / gridCols;
      const curDom = doms[cur];

      for (let d = 0; d < 4; d++) {
        const nx = cx + DIR_DX[d];
        const ny = cy + DIR_DY[d];
        if (nx < 0 || nx >= gridCols || ny < 0 || ny >= gridRows) continue;
        const nIdx = ny * gridCols + nx;
        const nDom = doms[nIdx];
        const adjDir = WFC_ADJ[d];

        let changed = false;
        let remaining = 0;
        let lastTile = -1;

        for (let nt = 0; nt < TILE_COUNT; nt++) {
          if (!nDom[nt]) continue;
          let supported = false;
          for (let ct = 0; ct < TILE_COUNT; ct++) {
            if (curDom[ct] && adjDir[ct][nt]) {
              supported = true;
              break;
            }
          }
          if (!supported) {
            nDom[nt] = 0;
            changed = true;
          } else {
            remaining++;
            lastTile = nt;
          }
        }

        if (remaining === 0) return false;
        if (changed) {
          if (remaining === 1) collapsed[nIdx] = lastTile;
          enqueue(nIdx);
        }
      }
    }
    queue.length = 0;
    return true;
  };

  if (!propagate()) return { ok: false, grid: null };

  // Main collapse loop: Minimum Shannon Entropy selection -> Weighted collapse -> AC-3 propagate
  for (let step = 0; step < cellCount; step++) {
    let bestIdx = -1;
    let bestEntropy = Infinity;

    for (let i = 0; i < cellCount; i++) {
      if (collapsed[i] !== -1) continue;
      const dom = doms[i];
      const wts = cellWeights[i];
      let sumW = 0;
      let sumWLogW = 0;
      let count = 0;
      let only = -1;
      for (let t = 0; t < TILE_COUNT; t++) {
        if (!dom[t]) continue;
        const w = wts[t] > 0 ? wts[t] : 0.01;
        sumW += w;
        sumWLogW += w * Math.log(w);
        count++;
        only = t;
      }
      if (count === 0) return { ok: false, grid: null };
      if (count === 1) {
        collapsed[i] = only;
        continue;
      }
      const entropy = Math.log(sumW) - sumWLogW / sumW + rng() * WFC_CONFIG.ENTROPY_NOISE_EPS;
      if (entropy < bestEntropy) {
        bestEntropy = entropy;
        bestIdx = i;
      }
    }

    if (bestIdx === -1) break; // All cells collapsed cleanly!

    // Weighted random collapse of bestIdx
    const dom = doms[bestIdx];
    const wts = cellWeights[bestIdx];
    let totalW = 0;
    for (let t = 0; t < TILE_COUNT; t++) {
      if (dom[t]) totalW += wts[t] > 0 ? wts[t] : 0.01;
    }
    let pick = rng() * totalW;
    let chosen = -1;
    for (let t = 0; t < TILE_COUNT; t++) {
      if (!dom[t]) continue;
      pick -= wts[t] > 0 ? wts[t] : 0.01;
      chosen = t;
      if (pick <= 0) break;
    }

    dom.fill(0);
    dom[chosen] = 1;
    collapsed[bestIdx] = chosen;
    enqueue(bestIdx);

    if (!propagate()) return { ok: false, grid: null };
  }

  return { ok: true, grid: collapsed };
}

/**
 * Solves a full WFC grid for the given map dimensions, biome palette, and archetype plan.
 * Retries with derived seeded RNG on any contradiction, guaranteeing a valid collapsed grid.
 */
export function solveWfcTerrainGrid({
  width,
  height,
  waterY,
  terrainPct = 42,
  waterPct = 12,
  forcedArchetype = 'random',
  biomePalette = ['grass'],
  rng,
}) {
  const aboveWaterShare = Math.max(18, 100 - waterPct);
  const fillRatio = Math.max(0.16, Math.min(0.88, terrainPct / aboveWaterShare));
  const skyTop = Math.max(
    WFC_CONFIG.MIN_SKY_HEADROOM_PX,
    Math.round(height * WFC_CONFIG.MIN_SKY_HEADROOM_FRAC)
  );
  const usableH = Math.max(360, waterY + WFC_CONFIG.TILE_H - skyTop);

  const gridCols = Math.max(
    WFC_CONFIG.MIN_GRID_COLS,
    Math.min(WFC_CONFIG.MAX_GRID_COLS, Math.round(width / WFC_CONFIG.TILE_W))
  );
  const gridRows = Math.max(
    WFC_CONFIG.MIN_GRID_ROWS,
    Math.min(WFC_CONFIG.MAX_GRID_ROWS, Math.round(usableH / WFC_CONFIG.TILE_H))
  );
  const tileW = width / gridCols;
  const tileH = usableH / gridRows;

  const plan = resolveWfcArchetypePlan(forcedArchetype, rng);
  const biomeZones = buildWfcBiomeZones(width, biomePalette, rng);

  // Assign each macro-column its exact biome from biomeZones
  const colBiomes = new Array(gridCols);
  for (let c = 0; c < gridCols; c++) {
    const cx = (c + 0.5) * tileW;
    let b = biomeZones[biomeZones.length - 1].biome;
    for (let z = 0; z < biomeZones.length; z++) {
      if (cx >= biomeZones[z].x0 && cx <= biomeZones[z].x1) {
        b = biomeZones[z].biome;
        break;
      }
    }
    colBiomes[c] = b;
  }

  let solvedGrid = null;
  let solvedTopology = null;
  let attemptsUsed = 0;
  let usedFallback = false;

  for (let attempt = 0; attempt < WFC_CONFIG.MAX_SOLVE_ATTEMPTS; attempt++) {
    attemptsUsed = attempt + 1;
    const topoPlan = buildColumnTopologyPlan(gridCols, gridRows, plan, fillRatio, colBiomes, rng);
    const { domains, cellWeights } = buildCellDomainsAndWeights(
      gridCols,
      gridRows,
      colBiomes,
      topoPlan,
      plan,
      rng
    );
    const res = runWfcSolveAttempt(gridCols, gridRows, domains, cellWeights, rng);
    if (res.ok) {
      solvedGrid = res.grid;
      solvedTopology = topoPlan;
      break;
    }
  }

  // Deterministic fallback if all attempts hit a rare edge contradiction
  if (!solvedGrid) {
    usedFallback = true;
    solvedTopology = buildColumnTopologyPlan(gridCols, gridRows, plan, fillRatio, colBiomes, rng);
    solvedGrid = new Int16Array(gridCols * gridRows);
    for (let r = 0; r < gridRows; r++) {
      for (let c = 0; c < gridCols; c++) {
        const idx = r * gridCols + c;
        const mat = getBiomeMaterialRule(colBiomes[c]);
        if (solvedTopology.isChannel[c]) {
          solvedGrid[idx] = r >= gridRows - 3 ? WATER_CHANNEL_IDX : SKY_AIR_IDX;
        } else if (r < solvedTopology.targetSurfRow[c]) {
          solvedGrid[idx] = SKY_AIR_IDX;
        } else if (r === solvedTopology.targetSurfRow[c]) {
          const fallbackId =
            mat.group === WFC_MATERIAL_GROUPS.MASONRY
              ? 'mas_roof'
              : mat.group === WFC_MATERIAL_GROUPS.CRYSTALLINE
                ? 'cry_terrace'
                : mat.group === WFC_MATERIAL_GROUPS.ALPINE
                  ? 'alp_ridge'
                  : 'org_hill_crest';
          solvedGrid[idx] = TILE_INDEX_BY_ID.get(fallbackId);
        } else {
          const solidId =
            mat.group === WFC_MATERIAL_GROUPS.MASONRY
              ? 'mas_solid'
              : mat.group === WFC_MATERIAL_GROUPS.CRYSTALLINE
                ? 'cry_solid'
                : mat.group === WFC_MATERIAL_GROUPS.ALPINE
                  ? 'alp_solid'
                  : 'org_solid';
          solvedGrid[idx] = TILE_INDEX_BY_ID.get(solidId);
        }
      }
    }
  }

  return {
    gridCols,
    gridRows,
    tileW,
    tileH,
    skyTop,
    plan,
    biomeZones,
    colBiomes,
    topologyPlan: solvedTopology,
    grid: solvedGrid,
    attemptsUsed,
    usedFallback,
  };
}

