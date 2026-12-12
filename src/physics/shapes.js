'use strict';

import { EPSILON, crossVV } from './math2d.js';

export const SHAPE_CIRCLE = 'circle';
export const SHAPE_BOX = 'box';
export const SHAPE_CAPSULE = 'capsule';
export const SHAPE_POLYGON = 'polygon';

/**
 * Circular collision shape.
 */
export class CircleShape {
  constructor(radius = 10) {
    this.type = SHAPE_CIRCLE;
    this.radius = Math.max(1, radius);
    this.boundingRadius = this.radius;
  }

  computeArea() {
    return Math.PI * this.radius * this.radius;
  }

  computeInertia(mass) {
    return 0.5 * mass * this.radius * this.radius;
  }

  computeAABB(x, y, _cos, _sin, out) {
    const r = this.radius;
    out.minX = x - r;
    out.minY = y - r;
    out.maxX = x + r;
    out.maxY = y + r;
    return out;
  }
}

/**
 * Oriented Bounding Box (OBB) collision shape represented as a 4-vertex CCW convex polygon
 * for unified SAT + 2-point Sutherland-Hodgman face-clipping (jitter-free stacking!).
 */
export class BoxShape {
  constructor(width = 20, height = 20) {
    this.type = SHAPE_BOX;
    this.width = Math.max(2, width);
    this.height = Math.max(2, height);
    this.halfW = this.width * 0.5;
    this.halfH = this.height * 0.5;
    this.boundingRadius = Math.hypot(this.halfW, this.halfH);

    // Local vertices in CCW order in standard Y-down screen space (cross > 0 for outward right-hand normals)
    // Wait: in Y-down screen coordinates:
    //   v0=(-hw,-hh) -> v1=(hw,-hh) -> v2=(hw,hh) -> v3=(-hw,hh)
    //   edge (v1-v0) = (+2hw, 0). Outward normal = (0, -1) = (ey, -ex)!
    this.vertices = [
      { x: -this.halfW, y: -this.halfH },
      { x: this.halfW, y: -this.halfH },
      { x: this.halfW, y: this.halfH },
      { x: -this.halfW, y: this.halfH },
    ];
    this.normals = [
      { x: 0, y: -1 },
      { x: 1, y: 0 },
      { x: 0, y: 1 },
      { x: -1, y: 0 },
    ];
  }

  computeArea() {
    return this.width * this.height;
  }

  computeInertia(mass) {
    return (mass * (this.width * this.width + this.height * this.height)) / 12;
  }

  computeAABB(x, y, cos, sin, out) {
    const ex = Math.abs(cos) * this.halfW + Math.abs(sin) * this.halfH;
    const ey = Math.abs(sin) * this.halfW + Math.abs(cos) * this.halfH;
    out.minX = x - ex;
    out.minY = y - ey;
    out.maxX = x + ex;
    out.maxY = y + ey;
    return out;
  }

  getWorldVertices(x, y, cos, sin) {
    const verts = this.vertices;
    return [
      { x: x + verts[0].x * cos - verts[0].y * sin, y: y + verts[0].x * sin + verts[0].y * cos },
      { x: x + verts[1].x * cos - verts[1].y * sin, y: y + verts[1].x * sin + verts[1].y * cos },
      { x: x + verts[2].x * cos - verts[2].y * sin, y: y + verts[2].x * sin + verts[2].y * cos },
      { x: x + verts[3].x * cos - verts[3].y * sin, y: y + verts[3].x * sin + verts[3].y * cos },
    ];
  }

  getWorldNormals(cos, sin) {
    const norms = this.normals;
    return [
      { x: norms[0].x * cos - norms[0].y * sin, y: norms[0].x * sin + norms[0].y * cos },
      { x: norms[1].x * cos - norms[1].y * sin, y: norms[1].x * sin + norms[1].y * cos },
      { x: norms[2].x * cos - norms[2].y * sin, y: norms[2].x * sin + norms[2].y * cos },
      { x: norms[3].x * cos - norms[3].y * sin, y: norms[3].x * sin + norms[3].y * cos },
    ];
  }
}

/**
 * Capsule shape (line segment of length `2 * halfLen` swept by `radius`).
 * Oriented vertically along local Y axis by default (ideal for limbs & character hulls).
 */
export class CapsuleShape {
  constructor(radius = 8, halfLen = 10) {
    this.type = SHAPE_CAPSULE;
    this.radius = Math.max(1, radius);
    this.halfLen = Math.max(0, halfLen);
    this.boundingRadius = this.radius + this.halfLen;
  }

  computeArea() {
    return Math.PI * this.radius * this.radius + 4 * this.radius * this.halfLen;
  }

  computeInertia(mass) {
    const r = this.radius;
    const h = this.halfLen * 2;
    const rectArea = 2 * r * h;
    const capArea = Math.PI * r * r;
    const total = Math.max(EPSILON, rectArea + capArea);
    const mRect = mass * (rectArea / total);
    const mCap = mass * (capArea / total);
    const iRect = (mRect * (4 * r * r + h * h)) / 12;
    const iCap = mCap * (0.5 * r * r + this.halfLen * this.halfLen);
    return Math.max(1, iRect + iCap);
  }

  getWorldEndpoints(x, y, cos, sin) {
    // Local segment runs along Y: (0, -halfLen) to (0, +halfLen)
    const dx = -sin * this.halfLen;
    const dy = cos * this.halfLen;
    return {
      ax: x - dx,
      ay: y - dy,
      bx: x + dx,
      by: y + dy,
    };
  }

  computeAABB(x, y, cos, sin, out) {
    const dx = Math.abs(sin) * this.halfLen + this.radius;
    const dy = Math.abs(cos) * this.halfLen + this.radius;
    out.minX = x - dx;
    out.minY = y - dy;
    out.maxX = x + dx;
    out.maxY = y + dy;
    return out;
  }
}

/**
 * General Convex Polygon shape (auto-centered around its area centroid, normalized to Y-down CW winding
 * so outward edge normals are consistently (ey, -ex) / len, matching BoxShape!).
 */
export class ConvexPolygonShape {
  constructor(rawPoints) {
    this.type = SHAPE_POLYGON;
    const pts = rawPoints.map((p) => (Array.isArray(p) ? { x: p[0], y: p[1] } : { x: p.x, y: p.y }));
    if (pts.length < 3) {
      throw new Error('ConvexPolygonShape requires at least 3 vertices');
    }

    // Compute signed area & centroid
    let signedArea2 = 0;
    let cx = 0;
    let cy = 0;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % pts.length];
      const cr = crossVV(a.x, a.y, b.x, b.y);
      signedArea2 += cr;
      cx += (a.x + b.x) * cr;
      cy += (a.y + b.y) * cr;
    }

    // Ensure positive signed area in Y-down coordinates (matches BoxShape winding!)
    if (signedArea2 < 0) {
      pts.reverse();
      signedArea2 = -signedArea2;
    }

    const area = Math.max(EPSILON, signedArea2 * 0.5);
    this._area = area;
    const inv3Area2 = 1 / Math.max(EPSILON, 3 * signedArea2);
    const centX = cx * inv3Area2;
    const centY = cy * inv3Area2;

    this.vertices = pts.map((p) => ({ x: p.x - centX, y: p.y - centY }));
    this.normals = [];
    let maxR = 1;
    let numer = 0;
    let denom = 0;

    for (let i = 0; i < this.vertices.length; i++) {
      const a = this.vertices[i];
      const b = this.vertices[(i + 1) % this.vertices.length];
      maxR = Math.max(maxR, Math.hypot(a.x, a.y));

      const ex = b.x - a.x;
      const ey = b.y - a.y;
      const len = Math.hypot(ex, ey) || 1;
      // Outward normal for Y-down positive-cross winding: (ey / len, -ex / len)
      this.normals.push({ x: ey / len, y: -ex / len });

      const cr = Math.abs(crossVV(a.x, a.y, b.x, b.y));
      numer += cr * (a.x * a.x + a.x * b.x + b.x * b.x + a.y * a.y + a.y * b.y + b.y * b.y);
      denom += cr;
    }

    this.boundingRadius = maxR;
    this._unitInertia = denom > EPSILON ? numer / (6 * denom) : maxR * maxR * 0.5;
  }

  computeArea() {
    return this._area;
  }

  computeInertia(mass) {
    return Math.max(1, mass * this._unitInertia);
  }

  getWorldVertices(x, y, cos, sin) {
    const out = new Array(this.vertices.length);
    for (let i = 0; i < this.vertices.length; i++) {
      const v = this.vertices[i];
      out[i] = {
        x: x + v.x * cos - v.y * sin,
        y: y + v.x * sin + v.y * cos,
      };
    }
    return out;
  }

  getWorldNormals(cos, sin) {
    const out = new Array(this.normals.length);
    for (let i = 0; i < this.normals.length; i++) {
      const n = this.normals[i];
      out[i] = {
        x: n.x * cos - n.y * sin,
        y: n.x * sin + n.y * cos,
      };
    }
    return out;
  }

  computeAABB(x, y, cos, sin, out) {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (let i = 0; i < this.vertices.length; i++) {
      const v = this.vertices[i];
      const wx = x + v.x * cos - v.y * sin;
      const wy = y + v.x * sin + v.y * cos;
      if (wx < minX) minX = wx;
      if (wy < minY) minY = wy;
      if (wx > maxX) maxX = wx;
      if (wy > maxY) maxY = wy;
    }
    out.minX = minX;
    out.minY = minY;
    out.maxX = maxX;
    out.maxY = maxY;
    return out;
  }
}
