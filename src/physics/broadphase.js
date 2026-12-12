'use strict';

import { aabbOverlaps } from './math2d.js';

/**
 * High-performance 2D Uniform Spatial Hash Grid Broadphase.
 * Provides O(N) candidate pair generation and fast AABB/radius spatial queries!
 */
export class SpatialHashGrid {
  constructor(cellSize = 72) {
    this.cellSize = Math.max(16, cellSize);
    this.invCellSize = 1 / this.cellSize;
    this.cells = new Map();
    this._usedBuckets = [];
    this._bucketPool = [];
    this._seenPairs = new Set();
    this._queryStamp = 1;
  }

  clear() {
    for (let i = 0; i < this._usedBuckets.length; i++) {
      const b = this._usedBuckets[i];
      b.length = 0;
      this._bucketPool.push(b);
    }
    this._usedBuckets.length = 0;
    this.cells.clear();
  }

  _hash(cx, cy) {
    // Fast integer key safe up to +/- 32,000 cells in each direction
    return ((cx + 32768) << 16) ^ (cy + 32768);
  }

  insert(body) {
    const aabb = body.aabb;
    const x0 = Math.floor(aabb.minX * this.invCellSize);
    const x1 = Math.floor(aabb.maxX * this.invCellSize);
    const y0 = Math.floor(aabb.minY * this.invCellSize);
    const y1 = Math.floor(aabb.maxY * this.invCellSize);

    for (let cy = y0; cy <= y1; cy++) {
      for (let cx = x0; cx <= x1; cx++) {
        const key = this._hash(cx, cy);
        let bucket = this.cells.get(key);
        if (!bucket) {
          bucket = this._bucketPool.length > 0 ? this._bucketPool.pop() : [];
          this.cells.set(key, bucket);
          this._usedBuckets.push(bucket);
        }
        bucket.push(body);
      }
    }
  }

  rebuild(bodies) {
    this.clear();
    for (let i = 0; i < bodies.length; i++) {
      const b = bodies[i];
      b.updateAABB();
      this.insert(b);
    }
  }

  /**
   * Returns deduplicated candidate colliding pairs whose AABBs overlap and collision masks match.
   */
  getCandidatePairs() {
    const pairs = [];
    const seen = this._seenPairs;
    seen.clear();

    for (let bi = 0; bi < this._usedBuckets.length; bi++) {
      const bucket = this._usedBuckets[bi];
      const len = bucket.length;
      if (len < 2) continue;
      for (let i = 0; i < len; i++) {
        const a = bucket[i];
        for (let j = i + 1; j < len; j++) {
          const b = bucket[j];
          if (a.sleeping && b.sleeping) continue;
          if (!a.canCollideWith(b)) continue;
          if (!aabbOverlaps(a.aabb, b.aabb)) continue;

          const idLo = a.id < b.id ? a.id : b.id;
          const idHi = a.id < b.id ? b.id : a.id;
          const pairKey = idLo * 1048576 + idHi;
          if (seen.has(pairKey)) continue;
          seen.add(pairKey);

          pairs.push(a.id < b.id ? [a, b] : [b, a]);
        }
      }
    }
    return pairs;
  }

  queryAABB(minX, minY, maxX, maxY, mask = 0xffffffff) {
    const results = [];
    const stamp = ++this._queryStamp;
    const x0 = Math.floor(minX * this.invCellSize);
    const x1 = Math.floor(maxX * this.invCellSize);
    const y0 = Math.floor(minY * this.invCellSize);
    const y1 = Math.floor(maxY * this.invCellSize);
    const box = { minX, minY, maxX, maxY };

    for (let cy = y0; cy <= y1; cy++) {
      for (let cx = x0; cx <= x1; cx++) {
        const bucket = this.cells.get(this._hash(cx, cy));
        if (!bucket) continue;
        for (let i = 0; i < bucket.length; i++) {
          const b = bucket[i];
          if (b._qStamp === stamp) continue;
          b._qStamp = stamp;
          if ((b.category & mask) === 0) continue;
          if (aabbOverlaps(b.aabb, box)) {
            results.push(b);
          }
        }
      }
    }
    return results;
  }

  queryRadius(cx, cy, radius, mask = 0xffffffff) {
    const candidates = this.queryAABB(cx - radius, cy - radius, cx + radius, cy + radius, mask);
    const out = [];
    for (let i = 0; i < candidates.length; i++) {
      const b = candidates[i];
      const maxD = radius + (b.shape?.boundingRadius || 0);
      const dx = b.x - cx;
      const dy = b.y - cy;
      if (dx * dx + dy * dy <= maxD * maxD) {
        out.push(b);
      }
    }
    return out;
  }
}
