'use strict';

import { TEAMS } from '../game/constants.js';
import { getPaperGrainCanvas } from './paperPrimitives.js';
import {
  DEFAULT_PERCH_POINT,
  DEFAULT_BIRD_FOOT_ORIGIN_Y,
  HULL_CANVAS_SIZE,
  measurePerchPointFromPixels,
  measureFootOriginYFromPixels,
  computeSpriteWorldPoint,
  buildAssetManifestPlan,
  measureCharacterCollisionHullOnContext,
} from './assetPixelUtils.js';

export {
  measurePerchPointFromPixels,
  measureFootOriginYFromPixels,
  computeSpriteWorldPoint,
};

const FRAME_SLICE_BUDGET_MS = 7;

function yieldToNextFrame() {
  return new Promise((resolve) => {
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => resolve());
    } else {
      setTimeout(resolve, 0);
    }
  });
}

function nowMs() {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();
}

/**
 * Loads modular SVG & PNG assets declared in assets/manifest.json on a background Web Worker
 * thread (`src/art/assetWorker.js`), streaming zero-copy ImageBitmaps + pre-measured pixel
 * collision hulls, perch points, and bird foot origins while reporting smooth live progress.
 *
 * All Canvas2D readback contexts explicitly pass `{ willReadFrequently: true }`, and Phaser
 * texture registration is time-sliced across animation frames so the UI never freezes at boot.
 */
class ModularAssetRegistry {
  constructor() {
    this.manifest = null;
    this.loaded = false;
    this.loadPromise = null;
    this.canvasCache = new Map(); // key -> HTMLCanvasElement
    this.svgTextCache = new Map(); // url -> raw svg string (fallback path)
    this.frameBanks = new Map(); // bankId -> [texKey0, texKey1, ...]
    this.characterCollisions = new Map(); // species -> exact pixel-derived hull in rig units
    this.perchPoints = new Map(); // texKey -> { normX, normY }
    this.footOrigins = new Map(); // texKey -> normalized bottom foot Y
    this.registeredInScene = new WeakSet();
    this.progressListeners = new Set();
    this.lastProgress = { pct: 0, stage: 'init', label: 'Preparing paper studio…', done: false };
  }

  onProgress(listener) {
    if (typeof listener !== 'function') return () => {};
    this.progressListeners.add(listener);
    listener(this.lastProgress);
    return () => this.progressListeners.delete(listener);
  }

  _emitProgress(info) {
    this.lastProgress = {
      pct: Math.max(0, Math.min(1, info.pct ?? this.lastProgress.pct)),
      stage: info.stage || this.lastProgress.stage,
      label: info.label || this.lastProgress.label,
      done: !!info.done,
    };
    for (const fn of this.progressListeners) {
      try {
        fn(this.lastProgress);
      } catch (_err) {
        // Keep loading resilient against UI callback errors
      }
    }
  }

  async ensureLoaded(scene = null, onProgressCb = null) {
    const unsub = onProgressCb ? this.onProgress(onProgressCb) : null;
    try {
      if (!this.loadPromise) {
        this.loadPromise = this._loadEverything();
      }
      await this.loadPromise;
      if (scene && !this.registeredInScene.has(scene)) {
        await this.registerAllInPhaserAsync(scene);
        this.registeredInScene.add(scene);
      }
      return this.manifest;
    } finally {
      if (unsub) unsub();
    }
  }

  async _loadEverything() {
    this._emitProgress({ pct: 0.01, stage: 'init', label: 'Starting paper workshop thread…' });

    const canUseWorker =
      typeof Worker !== 'undefined' && typeof window !== 'undefined' && typeof document !== 'undefined';

    if (canUseWorker) {
      try {
        await this._loadViaWorker();
        this.loaded = true;
        return;
      } catch (workerErr) {
        console.warn('Asset worker unavailable, falling back to time-sliced loader:', workerErr);
      }
    }

    await this._loadMainThreadFallback();
    this.loaded = true;
  }

  async _loadViaWorker() {
    const worker = new Worker(new URL('./assetWorker.js', import.meta.url), { type: 'module' });
    const pendingBitmaps = [];
    const pendingPayloads = [];
    let totalJobs = 1;
    let drainedBitmaps = 0;
    let drainedPayloads = 0;
    let draining = false;

    const drainQueues = async () => {
      if (draining) return;
      draining = true;
      try {
        while (pendingBitmaps.length > 0 || pendingPayloads.length > 0) {
          const sliceStart = nowMs();

          while (pendingBitmaps.length > 0 && nowMs() - sliceStart < FRAME_SLICE_BUDGET_MS) {
            const item = pendingBitmaps.shift();
            const canvas = document.createElement('canvas');
            canvas.width = item.width || item.bitmap.width;
            canvas.height = item.height || item.bitmap.height;
            const ctx = canvas.getContext('2d');
            ctx.drawImage(item.bitmap, 0, 0, canvas.width, canvas.height);
            item.bitmap.close();
            this.canvasCache.set(item.key, canvas);
            if (item.perchPoint) this.perchPoints.set(item.key, item.perchPoint);
            if (Number.isFinite(item.footOriginY)) this.footOrigins.set(item.key, item.footOriginY);
            drainedBitmaps++;
          }

          while (pendingPayloads.length > 0 && nowMs() - sliceStart < FRAME_SLICE_BUDGET_MS) {
            const item = pendingPayloads.shift();
            await this._rasterizePreparedPayload(item);
            drainedPayloads++;
            this._emitProgress({
              pct: 0.55 + (drainedPayloads / Math.max(1, totalJobs)) * 0.25,
              stage: 'rasterize',
              label: `Folding & cutting textures (${drainedPayloads} / ${totalJobs})…`,
            });
          }

          if (pendingBitmaps.length > 0 || pendingPayloads.length > 0) {
            await yieldToNextFrame();
          }
        }
      } finally {
        draining = false;
      }
    };

    const workerDone = new Promise((resolve, reject) => {
      worker.onerror = (err) => {
        reject(new Error(err?.message || 'Asset worker failed'));
      };
      worker.onmessage = (event) => {
        const msg = event.data || {};
        switch (msg.type) {
          case 'progress':
            this._emitProgress({ pct: msg.pct, stage: msg.stage, label: msg.label });
            break;

          case 'manifest':
            this.manifest = msg.manifest;
            totalJobs = msg.totalJobs || 1;
            this.frameBanks.clear();
            for (const [bankId, keys] of msg.frameBanks) {
              this.frameBanks.set(bankId, keys);
            }
            break;

          case 'bitmapBatch':
            for (const item of msg.items) pendingBitmaps.push(item);
            this._emitProgress({ pct: msg.pct, stage: 'rasterize', label: msg.label });
            drainQueues();
            break;

          case 'payloadBatch':
            for (const item of msg.items) pendingPayloads.push(item);
            this._emitProgress({ pct: msg.pct, stage: 'fetch', label: msg.label });
            drainQueues();
            break;

          case 'complete':
            resolve(msg);
            break;

          case 'error':
            reject(new Error(msg.message || 'Asset worker reported error'));
            break;

          default:
            break;
        }
      };
    });

    const teamsPayload = {};
    for (const [k, t] of Object.entries(TEAMS)) {
      teamsPayload[k] = { color: t.color, colorDark: t.colorDark };
    }

    worker.postMessage({
      type: 'start',
      baseUrl: new URL('./', window.location.href).href,
      teams: teamsPayload,
    });

    try {
      const completion = await workerDone;
      // Finish draining any remaining streamed items cleanly across animation frames
      while (pendingBitmaps.length > 0 || pendingPayloads.length > 0 || draining) {
        await drainQueues();
        if (pendingBitmaps.length > 0 || pendingPayloads.length > 0 || draining) {
          await yieldToNextFrame();
        }
      }

      if (Array.isArray(completion.hulls) && completion.hulls.length > 0) {
        for (const [species, hull] of completion.hulls) {
          this.characterCollisions.set(species, hull);
        }
      } else {
        await this._measureAllCharacterHullsTimeSliced();
      }
    } finally {
      worker.terminate();
    }
  }

  async _rasterizePreparedPayload(item) {
    let imgSrc = null;
    let revokeUrl = null;
    if (item.isSvg) {
      const blob = new Blob([item.svgText], { type: 'image/svg+xml;charset=utf-8' });
      imgSrc = URL.createObjectURL(blob);
      revokeUrl = imgSrc;
    } else {
      imgSrc = URL.createObjectURL(item.blob);
      revokeUrl = imgSrc;
    }

    const img = new Image();
    img.src = imgSrc;
    try {
      await img.decode();
    } catch {
      await new Promise((resolve, reject) => {
        img.onload = resolve;
        img.onerror = reject;
      });
    } finally {
      if (revokeUrl) URL.revokeObjectURL(revokeUrl);
    }

    const w = item.width || Math.max(2, Math.round((img.naturalWidth || img.width || 64) * (item.scale || 1.5)));
    const h = item.height || Math.max(2, Math.round((img.naturalHeight || img.height || 64) * (item.scale || 1.5)));
    const needsReadback = !!(item.measurePerch || item.measureFoot);

    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d', needsReadback ? { willReadFrequently: true } : undefined);
    ctx.drawImage(img, 0, 0, w, h);

    if (item.grain) {
      ctx.save();
      ctx.globalCompositeOperation = 'source-atop';
      const pat = ctx.createPattern(getPaperGrainCanvas(), 'repeat');
      if (pat) {
        ctx.fillStyle = pat;
        ctx.fillRect(0, 0, w, h);
      }
      ctx.restore();
    }

    if (needsReadback) {
      const data = ctx.getImageData(0, 0, w, h).data;
      if (item.measurePerch) {
        this.perchPoints.set(item.key, measurePerchPointFromPixels(data, w, h));
      }
      if (item.measureFoot) {
        this.footOrigins.set(item.key, measureFootOriginYFromPixels(data, w, h));
      }
    }

    this.canvasCache.set(item.key, canvas);
  }

  async _loadMainThreadFallback() {
    const resp = await fetch('assets/manifest.json');
    if (!resp.ok) throw new Error(`Failed to load assets/manifest.json: ${resp.status}`);
    this.manifest = await resp.json();

    const { frameBanks, jobs } = buildAssetManifestPlan(this.manifest, TEAMS);
    this.frameBanks.clear();
    for (const [bankId, keys] of frameBanks) {
      this.frameBanks.set(bankId, keys);
    }

    for (let i = 0; i < jobs.length; i++) {
      const job = jobs[i];
      const isSvg = job.url.toLowerCase().endsWith('.svg');
      if (isSvg) {
        let svgText = await this._fetchSvgText(job.url);
        if (job.tokens) {
          for (const [tok, val] of Object.entries(job.tokens)) {
            svgText = svgText.split(tok).join(val);
          }
        }
        await this._rasterizePreparedPayload({
          key: job.key,
          isSvg: true,
          svgText,
          grain: job.grain,
          scale: job.scale,
          measurePerch: job.measurePerch,
          measureFoot: job.measureFoot,
        });
      } else {
        const r = await fetch(job.url);
        const blob = await r.blob();
        await this._rasterizePreparedPayload({
          key: job.key,
          isSvg: false,
          blob,
          grain: job.grain,
          scale: job.scale,
          measurePerch: job.measurePerch,
          measureFoot: job.measureFoot,
        });
      }

      if (i % 8 === 0 || i === jobs.length - 1) {
        this._emitProgress({
          pct: 0.05 + ((i + 1) / Math.max(1, jobs.length)) * 0.72,
          stage: 'rasterize',
          label: `Folding & cutting textures (${i + 1} / ${jobs.length})…`,
        });
        await yieldToNextFrame();
      }
    }

    await this._measureAllCharacterHullsTimeSliced();
  }

  async _measureAllCharacterHullsTimeSliced() {
    this._emitProgress({
      pct: 0.80,
      stage: 'hulls',
      label: 'Measuring origami Scrap silhouettes…',
    });

    const canvas = document.createElement('canvas');
    canvas.width = HULL_CANVAS_SIZE;
    canvas.height = HULL_CANVAS_SIZE;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });

    const entries = Object.entries(this.manifest?.characters || this.manifest?.scraps || {});
    let sliceStart = nowMs();
    for (let i = 0; i < entries.length; i++) {
      const [species, spec] = entries[i];
      const hull = measureCharacterCollisionHullOnContext(
        ctx,
        species,
        spec,
        (texKey) => this.canvasCache.get(texKey) || null
      );
      this.characterCollisions.set(species, hull);

      if (nowMs() - sliceStart >= FRAME_SLICE_BUDGET_MS) {
        await yieldToNextFrame();
        sliceStart = nowMs();
      }
    }
  }

  async _fetchSvgText(url) {
    if (this.svgTextCache.has(url)) return this.svgTextCache.get(url);
    const r = await fetch(url);
    if (!r.ok) throw new Error(`Asset fetch failed (${r.status}): ${url}`);
    const txt = await r.text();
    this.svgTextCache.set(url, txt);
    return txt;
  }

  /**
   * Uploads all rasterized canvases into Phaser in smooth time-sliced batches (~7ms/frame)
   * so WebGL texture creation never stalls the loading progress animation.
   */
  async registerAllInPhaserAsync(scene) {
    const entries = Array.from(this.canvasCache.entries());
    const total = Math.max(1, entries.length);
    let sliceStart = nowMs();

    for (let i = 0; i < entries.length; i++) {
      const [key, canvas] = entries[i];
      if (scene.textures.exists(key)) {
        scene.textures.remove(key);
      }
      scene.textures.addCanvas(key, canvas);

      if (nowMs() - sliceStart >= FRAME_SLICE_BUDGET_MS || i === entries.length - 1) {
        this._emitProgress({
          pct: 0.84 + ((i + 1) / total) * 0.12,
          stage: 'upload',
          label: `Pinning paper cutouts to stage (${i + 1} / ${total})…`,
        });
        if (i < entries.length - 1) {
          await yieldToNextFrame();
          sliceStart = nowMs();
        }
      }
    }
  }

  registerAllInPhaser(scene) {
    for (const [key, canvas] of this.canvasCache.entries()) {
      if (scene.textures.exists(key)) {
        scene.textures.remove(key);
      }
      scene.textures.addCanvas(key, canvas);
    }
  }

  getFrames(bankId) {
    return this.frameBanks.get(bankId) || [];
  }

  /**
   * Returns the exact pixel-measured normalized perch spot { normX, normY } on a
   * terrain prop or light fixture texture so perched birds touch solid art.
   */
  getTexturePerchPoint(texKey) {
    if (!texKey) return { ...DEFAULT_PERCH_POINT };
    if (this.perchPoints.has(texKey)) return this.perchPoints.get(texKey);
    const canvas = this.canvasCache.get(texKey);
    if (!canvas) return { ...DEFAULT_PERCH_POINT };
    const scratch = document.createElement('canvas');
    scratch.width = canvas.width;
    scratch.height = canvas.height;
    const ctx = scratch.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(canvas, 0, 0);
    const imgData = ctx.getImageData(0, 0, scratch.width, scratch.height);
    const pt = measurePerchPointFromPixels(imgData.data, scratch.width, scratch.height);
    this.perchPoints.set(texKey, pt);
    return pt;
  }

  /**
   * Returns the exact normalized Y of the bottom of a perched bird's feet so its
   * sprite origin locks its toes directly onto the perch point.
   */
  getTextureFootOriginY(texKey) {
    if (!texKey) return DEFAULT_BIRD_FOOT_ORIGIN_Y;
    if (this.footOrigins.has(texKey)) return this.footOrigins.get(texKey);
    const canvas = this.canvasCache.get(texKey);
    if (!canvas) return DEFAULT_BIRD_FOOT_ORIGIN_Y;
    const scratch = document.createElement('canvas');
    scratch.width = canvas.width;
    scratch.height = canvas.height;
    const ctx = scratch.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(canvas, 0, 0);
    const imgData = ctx.getImageData(0, 0, scratch.width, scratch.height);
    const oy = measureFootOriginYFromPixels(imgData.data, scratch.width, scratch.height);
    this.footOrigins.set(texKey, oy);
    return oy;
  }

  getCanvas(texKey) {
    return this.canvasCache.get(texKey) || null;
  }

  getCharacterSpec(species) {
    const specs = this.manifest?.characters || this.manifest?.scraps;
    return specs?.[species] || specs?.capybara || null;
  }

  getCharacterCollision(species) {
    return this.characterCollisions.get(species) || this.characterCollisions.get('capybara') || null;
  }
}

export const modularAssets = new ModularAssetRegistry();

/**
 * Reusable multi-frame animator for ANY modular Phaser Image (Scrap faces,
 * spinning propeller hats, flapping wings, shimmering sun, swimming fish/dolphin/shark,
 * swaying wildflowers, explosion starbursts).
 */
export class ModularFrameAnimator {
  constructor(sprite, frames = [], fps = 6, loop = true) {
    this.sprite = sprite;
    this.frames = frames;
    this.fps = fps;
    this.loop = loop;
    this.elapsed = 0;
    this.frameIdx = 0;
    this.bankId = null;
    this._applyFrame();
  }

  setBank(bankId, fps = this.fps, loop = true) {
    if (this.bankId === bankId) {
      this.fps = fps;
      return;
    }
    this.bankId = bankId;
    this.frames = modularAssets.getFrames(bankId);
    this.fps = fps;
    this.loop = loop;
    this.elapsed = 0;
    this.frameIdx = 0;
    this._applyFrame();
  }

  update(dt) {
    if (!this.sprite || !this.sprite.visible || this.frames.length <= 1 || this.fps <= 0) return;
    this.elapsed += dt;
    const frameDur = 1 / this.fps;
    if (this.elapsed >= frameDur) {
      const steps = Math.floor(this.elapsed / frameDur);
      this.elapsed -= steps * frameDur;
      if (this.loop) {
        this.frameIdx = (this.frameIdx + steps) % this.frames.length;
      } else {
        this.frameIdx = Math.min(this.frames.length - 1, this.frameIdx + steps);
      }
      this._applyFrame();
    }
  }

  _applyFrame() {
    if (!this.sprite || !this.frames.length) return;
    const key = this.frames[this.frameIdx];
    if (key && this.sprite.texture?.key !== key) {
      this.sprite.setTexture(key);
    }
  }
}
