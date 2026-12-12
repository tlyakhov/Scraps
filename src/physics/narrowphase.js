'use strict';

import {
  SHAPE_CIRCLE,
  SHAPE_BOX,
  SHAPE_CAPSULE,
  SHAPE_POLYGON,
} from './shapes.js';
import {
  EPSILON,
  dot,
  closestPointOnSegment,
  closestPointsBetweenSegments,
} from './math2d.js';

function isPolyShape(shape) {
  return shape.type === SHAPE_BOX || shape.type === SHAPE_POLYGON;
}

/**
 * Combines surface materials for two colliding rigid bodies (geometric mean friction, max restitution).
 */
export function combineMaterials(a, b) {
  return {
    restitution: Math.max(a.restitution, b.restitution),
    staticFriction: Math.sqrt(Math.max(0, a.staticFriction * b.staticFriction)),
    dynamicFriction: Math.sqrt(Math.max(0, a.dynamicFriction * b.dynamicFriction)),
  };
}

/**
 * Circle vs Circle narrowphase (normal points A -> B).
 */
function collideCircleCircle(a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const rSum = a.shape.radius + b.shape.radius;
  const distSq = dx * dx + dy * dy;
  if (distSq >= rSum * rSum) return null;

  const dist = Math.sqrt(distSq);
  let nx = 1;
  let ny = 0;
  if (dist > EPSILON) {
    nx = dx / dist;
    ny = dy / dist;
  }
  const pen = rSum - dist;
  const cx = a.x + nx * (a.shape.radius - pen * 0.5);
  const cy = a.y + ny * (a.shape.radius - pen * 0.5);

  return {
    bodyA: a,
    bodyB: b,
    normalX: nx,
    normalY: ny,
    contacts: [{ x: cx, y: cy, penetration: pen, featureId: 1 }],
    ...combineMaterials(a, b),
  };
}

/**
 * Circle (A) vs Box/Polygon (B) narrowphase (normal points A -> B).
 */
function collideCirclePoly(circleBody, polyBody, swapOrder = false) {
  const r = circleBody.shape.radius;
  const verts = polyBody.shape.getWorldVertices(polyBody.x, polyBody.y, polyBody.cos, polyBody.sin);
  const norms = polyBody.shape.getWorldNormals(polyBody.cos, polyBody.sin);
  const n = verts.length;

  // 1. Find edge with maximum signed separation from circle center
  let maxSep = -Infinity;
  let bestEdge = 0;
  for (let i = 0; i < n; i++) {
    const sep =
      (circleBody.x - verts[i].x) * norms[i].x +
      (circleBody.y - verts[i].y) * norms[i].y;
    if (sep > r) return null; // Clearly separated!
    if (sep > maxSep) {
      maxSep = sep;
      bestEdge = i;
    }
  }

  let nx;
  let ny;
  let pen;
  let cx;
  let cy;
  let featId = bestEdge + 1;

  if (maxSep <= 0) {
    // Circle center is inside polygon: push out along shallowest edge normal
    // Edge normal points poly -> outside, so A -> B is -edgeNormal
    const en = norms[bestEdge];
    nx = -en.x;
    ny = -en.y;
    pen = r - maxSep;
    cx = circleBody.x - en.x * r;
    cy = circleBody.y - en.y * r;
  } else {
    // Circle center is outside: check Voronoi regions of closest edge
    const v1 = verts[bestEdge];
    const v2 = verts[(bestEdge + 1) % n];
    const cp = closestPointOnSegment(circleBody.x, circleBody.y, v1.x, v1.y, v2.x, v2.y);
    const dx = cp.x - circleBody.x;
    const dy = cp.y - circleBody.y;
    const distSq = dx * dx + dy * dy;
    if (distSq >= r * r) return null;

    const dist = Math.sqrt(distSq);
    if (dist > EPSILON) {
      nx = dx / dist;
      ny = dy / dist;
    } else {
      nx = -norms[bestEdge].x;
      ny = -norms[bestEdge].y;
    }
    pen = r - dist;
    cx = cp.x;
    cy = cp.y;
    featId = bestEdge * 4 + (cp.t <= 0.001 ? 1 : cp.t >= 0.999 ? 2 : 3);
  }

  if (swapOrder) {
    return {
      bodyA: polyBody,
      bodyB: circleBody,
      normalX: -nx,
      normalY: -ny,
      contacts: [{ x: cx, y: cy, penetration: pen, featureId: featId }],
      ...combineMaterials(polyBody, circleBody),
    };
  }
  return {
    bodyA: circleBody,
    bodyB: polyBody,
    normalX: nx,
    normalY: ny,
    contacts: [{ x: cx, y: cy, penetration: pen, featureId: featId }],
    ...combineMaterials(circleBody, polyBody),
  };
}

/**
 * Helper for SAT: finds the axis of minimum penetration of B's vertices onto A's face normals.
 */
function findAxisOfLeastPenetration(vertsA, normsA, vertsB) {
  let bestDist = -Infinity;
  let bestIdx = 0;

  for (let i = 0; i < normsA.length; i++) {
    const n = normsA[i];
    const va = vertsA[i];

    // Support point on B in direction -n
    let minProj = Infinity;
    for (let j = 0; j < vertsB.length; j++) {
      const vb = vertsB[j];
      const proj = (vb.x - va.x) * n.x + (vb.y - va.y) * n.y;
      if (proj < minProj) minProj = proj;
    }
    if (minProj > bestDist) {
      bestDist = minProj;
      bestIdx = i;
    }
  }
  return { separation: bestDist, edgeIdx: bestIdx };
}

/**
 * Sutherland-Hodgman line clip: keeps points on the side where dot(p, n) <= offset.
 */
function clipSegmentToLine(vIn, nx, ny, offset) {
  const vOut = [];
  if (vIn.length < 2) return vOut;
  const d0 = vIn[0].x * nx + vIn[0].y * ny - offset;
  const d1 = vIn[1].x * nx + vIn[1].y * ny - offset;

  if (d0 <= 0) vOut.push(vIn[0]);
  if (d1 <= 0) vOut.push(vIn[1]);

  if (d0 * d1 < 0) {
    const alpha = d0 / (d0 - d1);
    vOut.push({
      x: vIn[0].x + alpha * (vIn[1].x - vIn[0].x),
      y: vIn[0].y + alpha * (vIn[1].y - vIn[0].y),
      id: d0 > 0 ? vIn[0].id : vIn[1].id,
    });
  }
  return vOut;
}

/**
 * Box/Polygon vs Box/Polygon narrowphase using SAT + Sutherland-Hodgman 2-point Face Clipping!
 * Generates 1 or 2 persistent contact points for rock-solid, jitter-free stacking!
 */
function collidePolyPoly(a, b) {
  const vertsA = a.shape.getWorldVertices(a.x, a.y, a.cos, a.sin);
  const normsA = a.shape.getWorldNormals(a.cos, a.sin);
  const vertsB = b.shape.getWorldVertices(b.x, b.y, b.cos, b.sin);
  const normsB = b.shape.getWorldNormals(b.cos, b.sin);

  const axisA = findAxisOfLeastPenetration(vertsA, normsA, vertsB);
  if (axisA.separation > 0) return null;

  const axisB = findAxisOfLeastPenetration(vertsB, normsB, vertsA);
  if (axisB.separation > 0) return null;

  // Prefer keeping reference face consistent (small bias avoids axis flipping during stacking!)
  let refVerts, refNorms, incVerts, incNorms, refEdgeIdx;
  let flip = false;
  if (axisB.separation > axisA.separation * 0.98 + 0.01) {
    refVerts = vertsB;
    refNorms = normsB;
    incVerts = vertsA;
    incNorms = normsA;
    refEdgeIdx = axisB.edgeIdx;
    flip = true;
  } else {
    refVerts = vertsA;
    refNorms = normsA;
    incVerts = vertsB;
    incNorms = normsB;
    refEdgeIdx = axisA.edgeIdx;
    flip = false;
  }

  const refNormal = refNorms[refEdgeIdx];
  const refV1 = refVerts[refEdgeIdx];
  const refV2 = refVerts[(refEdgeIdx + 1) % refVerts.length];

  // Find incident face on the other polygon (most anti-parallel to refNormal)
  let incEdgeIdx = 0;
  let minDot = Infinity;
  for (let i = 0; i < incNorms.length; i++) {
    const d = dot(refNormal.x, refNormal.y, incNorms[i].x, incNorms[i].y);
    if (d < minDot) {
      minDot = d;
      incEdgeIdx = i;
    }
  }

  const incNext = (incEdgeIdx + 1) % incVerts.length;
  let clipped = [
    { x: incVerts[incEdgeIdx].x, y: incVerts[incEdgeIdx].y, id: (refEdgeIdx << 8) | (incEdgeIdx << 4) | 1 },
    { x: incVerts[incNext].x, y: incVerts[incNext].y, id: (refEdgeIdx << 8) | (incNext << 4) | 2 },
  ];

  // Side plane tangent along reference edge
  let sideX = refV2.x - refV1.x;
  let sideY = refV2.y - refV1.y;
  const sideLen = Math.hypot(sideX, sideY) || 1;
  sideX /= sideLen;
  sideY /= sideLen;

  const negSide = -(sideX * refV1.x + sideY * refV1.y);
  const posSide = sideX * refV2.x + sideY * refV2.y;

  // Clip incident segment against both side planes of reference edge
  clipped = clipSegmentToLine(clipped, -sideX, -sideY, negSide);
  if (clipped.length < 2) return null;
  clipped = clipSegmentToLine(clipped, sideX, sideY, posSide);
  if (clipped.length < 2) return null;

  // Keep only points behind (or touching) the reference face plane
  const refOffset = refNormal.x * refV1.x + refNormal.y * refV1.y;
  const contacts = [];
  for (let i = 0; i < clipped.length; i++) {
    const cp = clipped[i];
    const sep = cp.x * refNormal.x + cp.y * refNormal.y - refOffset;
    if (sep <= 0.05) {
      contacts.push({
        x: cp.x,
        y: cp.y,
        penetration: Math.max(0, -sep),
        featureId: cp.id | (flip ? 0x8000 : 0),
      });
    }
  }
  if (contacts.length === 0) return null;

  // Normal MUST point from bodyA -> bodyB
  const normalX = flip ? -refNormal.x : refNormal.x;
  const normalY = flip ? -refNormal.y : refNormal.y;

  return {
    bodyA: a,
    bodyB: b,
    normalX,
    normalY,
    contacts,
    ...combineMaterials(a, b),
  };
}

/**
 * Capsule (A) vs Circle (B) narrowphase (normal points A -> B).
 */
function collideCapsuleCircle(capBody, circleBody, swapOrder = false) {
  const seg = capBody.shape.getWorldEndpoints(capBody.x, capBody.y, capBody.cos, capBody.sin);
  const cp = closestPointOnSegment(circleBody.x, circleBody.y, seg.ax, seg.ay, seg.bx, seg.by);
  const dx = circleBody.x - cp.x;
  const dy = circleBody.y - cp.y;
  const rSum = capBody.shape.radius + circleBody.shape.radius;
  const distSq = dx * dx + dy * dy;
  if (distSq >= rSum * rSum) return null;

  const dist = Math.sqrt(distSq);
  const nx = dist > EPSILON ? dx / dist : 1;
  const ny = dist > EPSILON ? dy / dist : 0;
  const pen = rSum - dist;
  const cx = cp.x + nx * (capBody.shape.radius - pen * 0.5);
  const cy = cp.y + ny * (capBody.shape.radius - pen * 0.5);

  if (swapOrder) {
    return {
      bodyA: circleBody,
      bodyB: capBody,
      normalX: -nx,
      normalY: -ny,
      contacts: [{ x: cx, y: cy, penetration: pen, featureId: 10 }],
      ...combineMaterials(circleBody, capBody),
    };
  }
  return {
    bodyA: capBody,
    bodyB: circleBody,
    normalX: nx,
    normalY: ny,
    contacts: [{ x: cx, y: cy, penetration: pen, featureId: 10 }],
    ...combineMaterials(capBody, circleBody),
  };
}

/**
 * Capsule vs Capsule narrowphase (normal points A -> B).
 */
function collideCapsuleCapsule(a, b) {
  const segA = a.shape.getWorldEndpoints(a.x, a.y, a.cos, a.sin);
  const segB = b.shape.getWorldEndpoints(b.x, b.y, b.cos, b.sin);
  const pair = closestPointsBetweenSegments(
    segA.ax, segA.ay, segA.bx, segA.by,
    segB.ax, segB.ay, segB.bx, segB.by
  );

  const dx = pair.bx - pair.ax;
  const dy = pair.by - pair.ay;
  const rSum = a.shape.radius + b.shape.radius;
  const distSq = dx * dx + dy * dy;
  if (distSq >= rSum * rSum) return null;

  const dist = Math.sqrt(distSq);
  const nx = dist > EPSILON ? dx / dist : 1;
  const ny = dist > EPSILON ? dy / dist : 0;
  const pen = rSum - dist;
  const cx = pair.ax + nx * (a.shape.radius - pen * 0.5);
  const cy = pair.ay + ny * (a.shape.radius - pen * 0.5);

  return {
    bodyA: a,
    bodyB: b,
    normalX: nx,
    normalY: ny,
    contacts: [{ x: cx, y: cy, penetration: pen, featureId: 20 }],
    ...combineMaterials(a, b),
  };
}

/**
 * Capsule vs Box/Polygon narrowphase: tests both capsule endpoints + segment-vs-edges
 * producing up to 2 contacts when a capsule lies flat on a box face!
 */
function collideCapsulePoly(capBody, polyBody, swapOrder = false) {
  const seg = capBody.shape.getWorldEndpoints(capBody.x, capBody.y, capBody.cos, capBody.sin);
  const r = capBody.shape.radius;
  const verts = polyBody.shape.getWorldVertices(polyBody.x, polyBody.y, polyBody.cos, polyBody.sin);
  const norms = polyBody.shape.getWorldNormals(polyBody.cos, polyBody.sin);

  // Test the two endpoint spheres and the midpoint against the polygon using exact circle-poly logic
  const samples = [
    { x: seg.ax, y: seg.ay, id: 1 },
    { x: seg.bx, y: seg.by, id: 2 },
  ];

  // Also check closest point between capsule segment and each polygon edge
  let bestEdgePair = null;
  let bestEdgeDistSq = Infinity;
  for (let i = 0; i < verts.length; i++) {
    const v1 = verts[i];
    const v2 = verts[(i + 1) % verts.length];
    const pair = closestPointsBetweenSegments(seg.ax, seg.ay, seg.bx, seg.by, v1.x, v1.y, v2.x, v2.y);
    const dSq = (pair.bx - pair.ax) ** 2 + (pair.by - pair.ay) ** 2;
    if (dSq < bestEdgeDistSq) {
      bestEdgeDistSq = dSq;
      bestEdgePair = { pair, edgeIdx: i };
    }
  }

  const hits = [];
  for (const s of samples) {
    const proxy = {
      x: s.x,
      y: s.y,
      shape: { radius: r },
      restitution: capBody.restitution,
      staticFriction: capBody.staticFriction,
      dynamicFriction: capBody.dynamicFriction,
    };
    const m = collideCirclePoly(proxy, polyBody, false);
    if (m) {
      hits.push({
        normalX: m.normalX,
        normalY: m.normalY,
        contact: { ...m.contacts[0], featureId: 30 + s.id },
      });
    }
  }

  if (hits.length === 0 && bestEdgePair && bestEdgeDistSq < r * r) {
    const { pair, edgeIdx } = bestEdgePair;
    const dx = pair.bx - pair.ax;
    const dy = pair.by - pair.ay;
    const dist = Math.sqrt(bestEdgeDistSq);
    const nx = dist > EPSILON ? dx / dist : -norms[edgeIdx].x;
    const ny = dist > EPSILON ? dy / dist : -norms[edgeIdx].y;
    const pen = r - dist;
    hits.push({
      normalX: nx,
      normalY: ny,
      contact: { x: pair.bx, y: pair.by, penetration: pen, featureId: 35 + edgeIdx },
    });
  }

  if (hits.length === 0) return null;

  // Choose deepest hit's normal as reference normal
  hits.sort((u, v) => v.contact.penetration - u.contact.penetration);
  const nx = hits[0].normalX;
  const ny = hits[0].normalY;
  const contacts = [hits[0].contact];
  if (hits.length > 1 && dot(nx, ny, hits[1].normalX, hits[1].normalY) > 0.75) {
    contacts.push(hits[1].contact);
  }

  if (swapOrder) {
    return {
      bodyA: polyBody,
      bodyB: capBody,
      normalX: -nx,
      normalY: -ny,
      contacts,
      ...combineMaterials(polyBody, capBody),
    };
  }
  return {
    bodyA: capBody,
    bodyB: polyBody,
    normalX: nx,
    normalY: ny,
    contacts,
    ...combineMaterials(capBody, polyBody),
  };
}

/**
 * Unified Body vs Body narrowphase dispatcher.
 * Always returns a manifold with `normal` pointing from `bodyA -> bodyB`, or `null`.
 */
export function collideBodies(a, b) {
  const ta = a.shape.type;
  const tb = b.shape.type;

  if (ta === SHAPE_CIRCLE && tb === SHAPE_CIRCLE) return collideCircleCircle(a, b);
  if (ta === SHAPE_CIRCLE && isPolyShape(b.shape)) return collideCirclePoly(a, b, false);
  if (isPolyShape(a.shape) && tb === SHAPE_CIRCLE) return collideCirclePoly(b, a, true);
  if (isPolyShape(a.shape) && isPolyShape(b.shape)) return collidePolyPoly(a, b);
  if (ta === SHAPE_CAPSULE && tb === SHAPE_CIRCLE) return collideCapsuleCircle(a, b, false);
  if (ta === SHAPE_CIRCLE && tb === SHAPE_CAPSULE) return collideCapsuleCircle(b, a, true);
  if (ta === SHAPE_CAPSULE && tb === SHAPE_CAPSULE) return collideCapsuleCapsule(a, b);
  if (ta === SHAPE_CAPSULE && isPolyShape(b.shape)) return collideCapsulePoly(a, b, false);
  if (isPolyShape(a.shape) && tb === SHAPE_CAPSULE) return collideCapsulePoly(b, a, true);
  return null;
}

/**
 * Multi-point Body vs Continuous Scalar-Field Terrain (`TerrainPhysics`) narrowphase!
 *
 * Returns a manifold where `bodyA = terrainBody` (static proxy), `bodyB = body`,
 * and `normal` points OUTWARD from terrain into the body (terrain -> body), with
 * biome-adjusted friction & restitution so ice/glass slip, concrete bounces, and
 * boxes/polygons rest flat across curved slopes with ZERO jitter!
 */
// Precomputed trigonometric offsets & zero-allocation scratch buffers for SDF terrain narrowphase
const CIRCLE8_COS = new Float64Array(8);
const CIRCLE8_SIN = new Float64Array(8);
for (let i = 0; i < 8; i++) {
  const ang = (i / 8) * Math.PI * 2;
  CIRCLE8_COS[i] = Math.cos(ang);
  CIRCLE8_SIN[i] = Math.sin(ang);
}
const CAPSULE6_DX = new Float64Array([0, 0, 1, -1, 0.70710678, -0.70710678]);
const CAPSULE6_DY = new Float64Array([1, -1, 0, 0, 0.70710678, 0.70710678]);

const TERRAIN_MAX_SAMPLES = 32;
const _tSampleX = new Float64Array(TERRAIN_MAX_SAMPLES);
const _tSampleY = new Float64Array(TERRAIN_MAX_SAMPLES);
const _tSampleId = new Int32Array(TERRAIN_MAX_SAMPLES);

const _tHitX = new Float64Array(TERRAIN_MAX_SAMPLES);
const _tHitY = new Float64Array(TERRAIN_MAX_SAMPLES);
const _tHitPen = new Float64Array(TERRAIN_MAX_SAMPLES);
const _tHitNx = new Float64Array(TERRAIN_MAX_SAMPLES);
const _tHitNy = new Float64Array(TERRAIN_MAX_SAMPLES);
const _tHitId = new Int32Array(TERRAIN_MAX_SAMPLES);

export function collideBodyWithTerrain(body, terrain, terrainBody) {
  if (!terrain || !body.collideTerrain || body.invMass === 0) return null;

  // O(1) airborne broadphase early-out: skip SDF probing completely when above all solid terrain columns!
  if (typeof terrain.getColumnMinY === 'function' && body.aabb) {
    const aabb = body.aabb;
    if (aabb.maxY < terrain.getColumnMinY(aabb.minX, aabb.maxX)) {
      return null;
    }
  }

  const shape = body.shape;
  let sampleCount = 0;

  if (isPolyShape(shape)) {
    const verts = shape.getWorldVertices(body.x, body.y, body.cos, body.sin);
    const vLen = verts.length;
    for (let i = 0; i < vLen && sampleCount < TERRAIN_MAX_SAMPLES; i++) {
      _tSampleX[sampleCount] = verts[i].x;
      _tSampleY[sampleCount] = verts[i].y;
      _tSampleId[sampleCount] = 100 + i;
      sampleCount++;
    }
    // Also sample edge midpoints for wide boxes resting over curved peaks
    for (let i = 0; i < vLen && sampleCount < TERRAIN_MAX_SAMPLES; i++) {
      const next = verts[(i + 1) % vLen];
      _tSampleX[sampleCount] = (verts[i].x + next.x) * 0.5;
      _tSampleY[sampleCount] = (verts[i].y + next.y) * 0.5;
      _tSampleId[sampleCount] = 120 + i;
      sampleCount++;
    }
  } else if (shape.type === SHAPE_CAPSULE) {
    const seg = shape.getWorldEndpoints(body.x, body.y, body.cos, body.sin);
    const r = shape.radius;
    for (let d = 0; d < 6; d++) {
      const ox = CAPSULE6_DX[d] * r;
      const oy = CAPSULE6_DY[d] * r;
      _tSampleX[sampleCount] = seg.ax + ox;
      _tSampleY[sampleCount] = seg.ay + oy;
      _tSampleId[sampleCount] = 200 + d;
      sampleCount++;
      _tSampleX[sampleCount] = seg.bx + ox;
      _tSampleY[sampleCount] = seg.by + oy;
      _tSampleId[sampleCount] = 220 + d;
      sampleCount++;
    }
  } else {
    // Circle: sample 8 perimeter points + center (precomputed trig, zero allocations!)
    const r = shape.radius;
    const bx = body.x;
    const by = body.y;
    for (let i = 0; i < 8; i++) {
      _tSampleX[sampleCount] = bx + CIRCLE8_COS[i] * r;
      _tSampleY[sampleCount] = by + CIRCLE8_SIN[i] * r;
      _tSampleId[sampleCount] = 300 + i;
      sampleCount++;
    }
    _tSampleX[sampleCount] = bx;
    _tSampleY[sampleCount] = by;
    _tSampleId[sampleCount] = 320;
    sampleCount++;
  }

  let hitCount = 0;
  let primaryIdx = 0;
  let maxPen = -Infinity;
  const hNorm = 3.5;

  for (let i = 0; i < sampleCount; i++) {
    const px = _tSampleX[i];
    const py = _tSampleY[i];
    const sdf = terrain.sampleField(px, py);
    if (sdf > 0) {
      // Inline outward surface normal without allocating a { x, y } object
      const gx = terrain.sampleField(px + hNorm, py) - terrain.sampleField(px - hNorm, py);
      const gy = terrain.sampleField(px, py + hNorm) - terrain.sampleField(px, py - hNorm);
      const nLen = Math.hypot(-gx, -gy);
      let nx = 0;
      let ny = -1;
      if (nLen >= 1e-4) {
        nx = -gx / nLen;
        ny = -gy / nLen;
      }

      _tHitX[hitCount] = px;
      _tHitY[hitCount] = py;
      _tHitPen[hitCount] = sdf;
      _tHitNx[hitCount] = nx;
      _tHitNy[hitCount] = ny;
      _tHitId[hitCount] = _tSampleId[i];
      if (sdf > maxPen) {
        maxPen = sdf;
        primaryIdx = hitCount;
      }
      hitCount++;
    }
  }

  if (hitCount === 0) return null;

  const pX = _tHitX[primaryIdx];
  const pY = _tHitY[primaryIdx];
  const pPen = _tHitPen[primaryIdx];
  const pNx = _tHitNx[primaryIdx];
  const pNy = _tHitNy[primaryIdx];
  const pId = _tHitId[primaryIdx];

  // Compute averaged outward normal & pick deepest well-spaced secondary contact in O(hitCount)
  let sumNx = pNx * (pPen + 1);
  let sumNy = pNy * (pPen + 1);
  const minSep = Math.max(3, (shape.boundingRadius || 8) * 0.35);
  const minSepSq = minSep * minSep;
  let secondIdx = -1;
  let secondPen = -Infinity;

  for (let i = 0; i < hitCount; i++) {
    if (i === primaryIdx) continue;
    const hNx = _tHitNx[i];
    const hNy = _tHitNy[i];
    if (hNx * pNx + hNy * pNy > 0.55) {
      const hPen = _tHitPen[i];
      sumNx += hNx * (hPen + 1);
      sumNy += hNy * (hPen + 1);
      if (hPen > secondPen) {
        const dx = _tHitX[i] - pX;
        const dy = _tHitY[i] - pY;
        if (dx * dx + dy * dy > minSepSq) {
          secondPen = hPen;
          secondIdx = i;
        }
      }
    }
  }

  const nLen = Math.hypot(sumNx, sumNy) || 1;
  const normalX = sumNx / nLen;
  const normalY = sumNy / nLen;

  // Biome-driven surface friction & restitution!
  const biome = terrain.getBiomeDefAt ? terrain.getBiomeDefAt(pX, pY + 2) : null;
  const biomeFric = biome?.friction ?? 0.9;
  const biomeBounce = biome?.bounceMult ?? 1.0;

  const staticFriction = Math.max(0.03, Math.sqrt(body.staticFriction * biomeFric));
  const dynamicFriction = Math.max(0.02, Math.sqrt(body.dynamicFriction * biomeFric) * 0.85);
  const restitution = Math.min(0.92, Math.max(0, body.restitution * biomeBounce));

  const contacts =
    secondIdx >= 0
      ? [
          { x: pX, y: pY, penetration: pPen, featureId: pId },
          {
            x: _tHitX[secondIdx],
            y: _tHitY[secondIdx],
            penetration: _tHitPen[secondIdx],
            featureId: _tHitId[secondIdx],
          },
        ]
      : [{ x: pX, y: pY, penetration: pPen, featureId: pId }];

  return {
    bodyA: terrainBody,
    bodyB: body,
    normalX,
    normalY,
    biome,
    contacts,
    restitution,
    staticFriction,
    dynamicFriction,
    isTerrain: true,
  };
}
