'use strict';

/**
 * Pure 2D Vector, Matrix, AABB & Inertia math helpers for the Scraps Physics Engine.
 */

export const EPSILON = 1e-6;

export function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

export function lerp(a, b, t) {
  return a + (b - a) * t;
}

export function normalizeAngle(a) {
  let r = a % (Math.PI * 2);
  if (r > Math.PI) r -= Math.PI * 2;
  if (r < -Math.PI) r += Math.PI * 2;
  return r;
}

export function dot(ax, ay, bx, by) {
  return ax * bx + ay * by;
}

/** 2D scalar cross product: a × b = ax*by - ay*bx */
export function crossVV(ax, ay, bx, by) {
  return ax * by - ay * bx;
}

/** 2D scalar × vector cross: s × v = (-s*vy, s*vx) */
export function crossSV(s, vx, vy) {
  return { x: -s * vy, y: s * vx };
}

/** 2D vector × scalar cross: v × s = (s*vy, -s*vx) */
export function crossVS(vx, vy, s) {
  return { x: s * vy, y: -s * vx };
}

export function rotateVec(x, y, cos, sin) {
  return {
    x: x * cos - y * sin,
    y: x * sin + y * cos,
  };
}

export function invRotateVec(x, y, cos, sin) {
  return {
    x: x * cos + y * sin,
    y: -x * sin + y * cos,
  };
}

export function aabbOverlaps(a, b) {
  return a.minX <= b.maxX && a.maxX >= b.minX && a.minY <= b.maxY && a.maxY >= b.minY;
}

/** Closest point on segment AB to point P */
export function closestPointOnSegment(px, py, ax, ay, bx, by) {
  const abx = bx - ax;
  const aby = by - ay;
  const lenSq = abx * abx + aby * aby;
  if (lenSq <= EPSILON) {
    return { x: ax, y: ay, t: 0 };
  }
  const t = clamp(((px - ax) * abx + (py - ay) * aby) / lenSq, 0, 1);
  return { x: ax + abx * t, y: ay + aby * t, t };
}

/** Closest points between two 2D segments AB and CD */
export function closestPointsBetweenSegments(ax, ay, bx, by, cx, cy, dx, dy) {
  const ux = bx - ax;
  const uy = by - ay;
  const vx = dx - cx;
  const vy = dy - cy;
  const wx = ax - cx;
  const wy = ay - cy;

  const a = ux * ux + uy * uy;
  const b = ux * vx + uy * vy;
  const c = vx * vx + vy * vy;
  const d = ux * wx + uy * wy;
  const e = vx * wx + vy * wy;
  const D = a * c - b * b;

  let sN, sD = D;
  let tN, tD = D;

  if (D < EPSILON) {
    sN = 0;
    sD = 1;
    tN = e;
    tD = c;
  } else {
    sN = b * e - c * d;
    tN = a * e - b * d;
    if (sN < 0) {
      sN = 0;
      tN = e;
      tD = c;
    } else if (sN > sD) {
      sN = sD;
      tN = e + b;
      tD = c;
    }
  }

  if (tN < 0) {
    tN = 0;
    if (-d < 0) {
      sN = 0;
    } else if (-d > a) {
      sN = sD;
    } else {
      sN = -d;
      sD = a;
    }
  } else if (tN > tD) {
    tN = tD;
    if (-d + b < 0) {
      sN = 0;
    } else if (-d + b > a) {
      sN = sD;
    } else {
      sN = -d + b;
      sD = a;
    }
  }

  const sc = Math.abs(sN) < EPSILON ? 0 : sN / sD;
  const tc = Math.abs(tN) < EPSILON ? 0 : tN / tD;

  return {
    ax: ax + sc * ux,
    ay: ay + sc * uy,
    bx: cx + tc * vx,
    by: cy + tc * vy,
  };
}
