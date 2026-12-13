'use strict';

import {
  PAPER_GRAIN_SIZE,
  HULL_CANVAS_SIZE,
  buildAssetManifestPlan,
  scaleSvgDimensions,
  drawPaperGrainToContext,
  measurePerchPointFromPixels,
  measureFootOriginYFromPixels,
  measureCharacterCollisionHullOnContext,
} from './assetPixelUtils.js';

const FETCH_CONCURRENCY = 16;
const STREAM_BATCH_SIZE = 12;

let grainPatternCanvas = null;

function getWorkerGrainCanvas() {
  if (grainPatternCanvas) return grainPatternCanvas;
  const c = new OffscreenCanvas(PAPER_GRAIN_SIZE, PAPER_GRAIN_SIZE);
  const ctx = c.getContext('2d');
  drawPaperGrainToContext(ctx, PAPER_GRAIN_SIZE);
  grainPatternCanvas = c;
  return c;
}

async function detectWorkerSvgBitmapSupport() {
  if (typeof OffscreenCanvas === 'undefined' || typeof createImageBitmap !== 'function') {
    return false;
  }
  try {
    const probeSvg =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 4 4" width="4" height="4"><rect width="4" height="4" fill="#000"/></svg>';
    const blob = new Blob([probeSvg], { type: 'image/svg+xml;charset=utf-8' });
    const bmp = await createImageBitmap(blob);
    const ok = bmp && bmp.width > 0 && bmp.height > 0;
    bmp?.close();
    return ok;
  } catch {
    return false;
  }
}

async function runWithConcurrency(items, concurrency, workerFn) {
  let cursor = 0;
  const runners = [];
  const count = Math.min(concurrency, items.length);
  for (let i = 0; i < count; i++) {
    runners.push(
      (async () => {
        while (cursor < items.length) {
          const idx = cursor++;
          await workerFn(items[idx], idx);
        }
      })()
    );
  }
  await Promise.all(runners);
}

self.onmessage = async (event) => {
  const { type, baseUrl, teams } = event.data || {};
  if (type !== 'start') return;

  try {
    const resolveUrl = (relPath) => new URL(relPath, baseUrl).href;

    self.postMessage({
      type: 'progress',
      stage: 'manifest',
      loaded: 0,
      total: 1,
      pct: 0.02,
      label: 'Reading paper asset manifest…',
    });

    const manifestResp = await fetch(resolveUrl('assets/manifest.json'));
    if (!manifestResp.ok) {
      throw new Error(`Failed to fetch manifest.json (${manifestResp.status})`);
    }
    const manifest = await manifestResp.json();
    const { frameBanks, jobs } = buildAssetManifestPlan(manifest, teams);

    self.postMessage({
      type: 'manifest',
      manifest,
      frameBanks,
      totalJobs: jobs.length,
    });

    // 1. Fetch every unique raw SVG/PNG URL in parallel off the main thread
    const uniqueUrls = Array.from(new Set(jobs.map((j) => j.url)));
    const rawCache = new Map(); // url -> { isSvg, text, blob }
    let fetchedCount = 0;

    await runWithConcurrency(uniqueUrls, FETCH_CONCURRENCY, async (url) => {
      const resp = await fetch(resolveUrl(url));
      if (!resp.ok) throw new Error(`Asset fetch failed (${resp.status}): ${url}`);
      const isSvg = url.toLowerCase().endsWith('.svg');
      if (isSvg) {
        rawCache.set(url, { isSvg: true, text: await resp.text() });
      } else {
        rawCache.set(url, { isSvg: false, blob: await resp.blob() });
      }
      fetchedCount++;
      if (fetchedCount % 10 === 0 || fetchedCount === uniqueUrls.length) {
        self.postMessage({
          type: 'progress',
          stage: 'fetch',
          loaded: fetchedCount,
          total: uniqueUrls.length,
          pct: 0.05 + (fetchedCount / Math.max(1, uniqueUrls.length)) * 0.30,
          label: `Fetching paper art (${fetchedCount} / ${uniqueUrls.length})…`,
        });
      }
    });

    const canRasterizeSvg = await detectWorkerSvgBitmapSupport();

    if (canRasterizeSvg) {
      // 2A. Full background-thread rasterization, paper-grain compositing, perch/foot/hull analysis!
      const grainCanvas = getWorkerGrainCanvas();
      const characterPartBitmaps = new Map(); // Keep Scrap structural parts temporarily for off-thread hull measurement
      const pendingBatch = [];
      const pendingTransfers = [];
      let completed = 0;

      const flushBatch = () => {
        if (pendingBatch.length === 0) return;
        self.postMessage(
          {
            type: 'bitmapBatch',
            items: pendingBatch.splice(0, pendingBatch.length),
            loaded: completed,
            total: jobs.length,
            pct: 0.35 + (completed / Math.max(1, jobs.length)) * 0.43,
            label: `Folding & cutting textures (${completed} / ${jobs.length})…`,
          },
          pendingTransfers.splice(0, pendingTransfers.length)
        );
      };

      const needCharacterHullPart = (key) =>
        key.startsWith('mod_character_') && !key.includes('_face_');

      await runWithConcurrency(jobs, 8, async (job) => {
        const raw = rawCache.get(job.url);
        let decodedBmp;
        let w;
        let h;

        if (raw.isSvg) {
          let svgText = raw.text;
          if (job.tokens) {
            for (const [tok, val] of Object.entries(job.tokens)) {
              svgText = svgText.split(tok).join(val);
            }
          }
          const scaled = scaleSvgDimensions(svgText, job.scale);
          w = scaled.width;
          h = scaled.height;
          const blob = new Blob([scaled.svgText], { type: 'image/svg+xml;charset=utf-8' });
          decodedBmp = await createImageBitmap(blob);
        } else {
          decodedBmp = await createImageBitmap(raw.blob);
          w = Math.max(2, Math.round(decodedBmp.width * job.scale));
          h = Math.max(2, Math.round(decodedBmp.height * job.scale));
        }

        const needsReadback = job.measurePerch || job.measureFoot;
        const off = new OffscreenCanvas(w, h);
        const ctx = off.getContext('2d', needsReadback ? { willReadFrequently: true } : undefined);
        ctx.drawImage(decodedBmp, 0, 0, w, h);
        decodedBmp.close();

        if (job.grain) {
          ctx.save();
          ctx.globalCompositeOperation = 'source-atop';
          const pat = ctx.createPattern(grainCanvas, 'repeat');
          if (pat) {
            ctx.fillStyle = pat;
            ctx.fillRect(0, 0, w, h);
          }
          ctx.restore();
        }

        let perchPoint = null;
        let footOriginY = null;
        if (needsReadback) {
          const imgData = ctx.getImageData(0, 0, w, h).data;
          if (job.measurePerch) {
            perchPoint = measurePerchPointFromPixels(imgData, w, h);
          }
          if (job.measureFoot) {
            footOriginY = measureFootOriginYFromPixels(imgData, w, h);
          }
        }

        const finalBmp = off.transferToImageBitmap();
        if (needCharacterHullPart(job.key)) {
          // Keep a tiny copy in worker only until hull measurement completes
          const cloneOff = new OffscreenCanvas(w, h);
          cloneOff.getContext('2d').drawImage(finalBmp, 0, 0);
          characterPartBitmaps.set(job.key, cloneOff);
        }

        pendingBatch.push({
          key: job.key,
          bitmap: finalBmp,
          width: w,
          height: h,
          perchPoint,
          footOriginY,
        });
        pendingTransfers.push(finalBmp);
        completed++;

        if (pendingBatch.length >= STREAM_BATCH_SIZE) {
          flushBatch();
        }
      });

      flushBatch();

      // 3. Measure all 10 Scrap species' exact collision silhouettes off-thread!
      self.postMessage({
        type: 'progress',
        stage: 'hulls',
        loaded: jobs.length,
        total: jobs.length,
        pct: 0.80,
        label: 'Measuring origami Scrap silhouettes…',
      });

      const hullCanvas = new OffscreenCanvas(HULL_CANVAS_SIZE, HULL_CANVAS_SIZE);
      const hullCtx = hullCanvas.getContext('2d', { willReadFrequently: true });
      const hulls = [];
      for (const [species, spec] of Object.entries(manifest.characters || manifest.scraps || {})) {
        const hull = measureCharacterCollisionHullOnContext(
          hullCtx,
          species,
          spec,
          (texKey) => characterPartBitmaps.get(texKey) || null
        );
        hulls.push([species, hull]);
      }
      characterPartBitmaps.clear();

      self.postMessage({
        type: 'complete',
        mode: 'bitmaps',
        hulls,
      });
    } else {
      // 2B. Fallback: Worker already fetched & substituted every asset; stream payloads for time-sliced main-thread decode
      const pendingBatch = [];
      let completed = 0;

      const flushPayloads = () => {
        if (pendingBatch.length === 0) return;
        self.postMessage({
          type: 'payloadBatch',
          items: pendingBatch.splice(0, pendingBatch.length),
          loaded: completed,
          total: jobs.length,
          pct: 0.35 + (completed / Math.max(1, jobs.length)) * 0.25,
          label: `Preparing paper cutouts (${completed} / ${jobs.length})…`,
        });
      };

      for (const job of jobs) {
        const raw = rawCache.get(job.url);
        if (raw.isSvg) {
          let svgText = raw.text;
          if (job.tokens) {
            for (const [tok, val] of Object.entries(job.tokens)) {
              svgText = svgText.split(tok).join(val);
            }
          }
          const scaled = scaleSvgDimensions(svgText, job.scale);
          pendingBatch.push({
            key: job.key,
            isSvg: true,
            svgText: scaled.svgText,
            width: scaled.width,
            height: scaled.height,
            grain: job.grain,
            scale: job.scale,
            measurePerch: job.measurePerch,
            measureFoot: job.measureFoot,
          });
        } else {
          pendingBatch.push({
            key: job.key,
            isSvg: false,
            blob: raw.blob,
            grain: job.grain,
            scale: job.scale,
            measurePerch: job.measurePerch,
            measureFoot: job.measureFoot,
          });
        }
        completed++;
        if (pendingBatch.length >= STREAM_BATCH_SIZE * 2) {
          flushPayloads();
        }
      }
      flushPayloads();

      self.postMessage({
        type: 'complete',
        mode: 'payloads',
        hulls: null,
      });
    }
  } catch (err) {
    self.postMessage({
      type: 'error',
      message: err?.message || String(err),
    });
  }
};
