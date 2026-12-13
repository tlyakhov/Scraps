'use strict';

/**
 * Lightweight, zero-allocation-per-frame performance profiler for Scraps.
 *
 * Measures wall-clock frame pacing, JS update duration, non-JS (GPU / WebGL / compositor)
 * frame gap, per-subsystem CPU time across BattleScene.update(), and discrete hitch spikes
 * (e.g., crater Marching Squares redraws, explosions, HUD DOM syncs).
 */

export const PERF_CONFIG = Object.freeze({
  WINDOW_FRAMES: 120,
  SPIKE_WINDOW: 32,
  SLOW_FRAME_WARN_MS: 20.0,
  SLOW_FRAME_DROP_MS: 33.4,
  MAX_REASONABLE_FRAME_MS: 250.0,
});

function nowMs() {
  if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
    return performance.now();
  }
  return Date.now();
}

function computeRingStats(buf, count) {
  if (count <= 0) {
    return { avg: 0, p95: 0, max: 0, min: 0, last: 0 };
  }
  let sum = 0;
  let max = -Infinity;
  let min = Infinity;
  const scratch = new Float64Array(count);
  for (let i = 0; i < count; i++) {
    const v = buf[i];
    scratch[i] = v;
    sum += v;
    if (v > max) max = v;
    if (v < min) min = v;
  }
  scratch.sort();
  const p95Idx = Math.min(count - 1, Math.floor(count * 0.95));
  return {
    avg: sum / count,
    p95: scratch[p95Idx],
    max,
    min,
    last: buf[count - 1],
  };
}

class SectionTrack {
  constructor(name, windowSize) {
    this.name = name;
    this.windowSize = windowSize;
    this.samples = new Float64Array(windowSize);
    this.writeIdx = 0;
    this.count = 0;
    this.frameAccum = 0;
    this.activeStart = -1;
    this.callCountThisFrame = 0;
    this.totalCalls = 0;
    this.totalMs = 0;
    this.peakMs = 0;
  }

  begin(t) {
    this.activeStart = t;
  }

  end(t) {
    if (this.activeStart < 0) return 0;
    const elapsed = Math.max(0, t - this.activeStart);
    this.activeStart = -1;
    this.frameAccum += elapsed;
    this.callCountThisFrame += 1;
    this.totalCalls += 1;
    this.totalMs += elapsed;
    return elapsed;
  }

  commitFrame() {
    const v = this.frameAccum;
    this.samples[this.writeIdx] = v;
    this.writeIdx = (this.writeIdx + 1) % this.windowSize;
    if (this.count < this.windowSize) this.count += 1;
    if (v > this.peakMs) this.peakMs = v;
    this.frameAccum = 0;
    this.callCountThisFrame = 0;
    this.activeStart = -1;
  }

  reset() {
    this.samples.fill(0);
    this.writeIdx = 0;
    this.count = 0;
    this.frameAccum = 0;
    this.activeStart = -1;
    this.callCountThisFrame = 0;
    this.totalCalls = 0;
    this.totalMs = 0;
    this.peakMs = 0;
  }
}

class SpikeTrack {
  constructor(name, windowSize) {
    this.name = name;
    this.windowSize = windowSize;
    this.samples = new Float64Array(windowSize);
    this.writeIdx = 0;
    this.count = 0;
    this.totalCount = 0;
    this.totalMs = 0;
    this.maxMs = 0;
    this.lastMs = 0;
  }

  record(ms) {
    const v = Math.max(0, ms);
    this.samples[this.writeIdx] = v;
    this.writeIdx = (this.writeIdx + 1) % this.windowSize;
    if (this.count < this.windowSize) this.count += 1;
    this.totalCount += 1;
    this.totalMs += v;
    if (v > this.maxMs) this.maxMs = v;
    this.lastMs = v;
  }

  reset() {
    this.samples.fill(0);
    this.writeIdx = 0;
    this.count = 0;
    this.totalCount = 0;
    this.totalMs = 0;
    this.maxMs = 0;
    this.lastMs = 0;
  }
}

export class PerfProfiler {
  constructor(opts = {}) {
    this.windowSize = Math.max(16, opts.windowSize ?? PERF_CONFIG.WINDOW_FRAMES);
    this.spikeWindow = Math.max(8, opts.spikeWindow ?? PERF_CONFIG.SPIKE_WINDOW);
    this.enabled = opts.enabled !== false;

    this.frameDeltaBuf = new Float64Array(this.windowSize);
    this.jsUpdateBuf = new Float64Array(this.windowSize);
    this.nonJsGapBuf = new Float64Array(this.windowSize);
    this.simStepsBuf = new Float64Array(this.windowSize);

    this.sections = new Map();
    this.spikes = new Map();
    this.counts = {};

    this.reset();
  }

  reset() {
    this.frameDeltaBuf.fill(0);
    this.jsUpdateBuf.fill(0);
    this.nonJsGapBuf.fill(0);
    this.simStepsBuf.fill(0);

    this.frameWriteIdx = 0;
    this.frameCount = 0;
    this.totalFrames = 0;
    this.slowFrames20ms = 0;
    this.slowFrames33ms = 0;

    this._lastFrameStartMs = -1;
    this._currentFrameStartMs = -1;
    this._currentFrameDeltaMs = 16.67;
    this._currentSimSteps = 0;
    this._lastRenderAlpha = 0;

    for (const sec of this.sections.values()) sec.reset();
    for (const sp of this.spikes.values()) sp.reset();
  }

  _getSection(name) {
    let sec = this.sections.get(name);
    if (!sec) {
      sec = new SectionTrack(name, this.windowSize);
      this.sections.set(name, sec);
    }
    return sec;
  }

  _getSpike(name) {
    let sp = this.spikes.get(name);
    if (!sp) {
      sp = new SpikeTrack(name, this.spikeWindow);
      this.spikes.set(name, sp);
    }
    return sp;
  }

  /**
   * Marks the start of one display frame (`BattleScene.update`).
   */
  beginFrame(reportedDeltaMs = null) {
    if (!this.enabled) return;
    const t = nowMs();
    let deltaMs;
    if (this._lastFrameStartMs >= 0) {
      deltaMs = t - this._lastFrameStartMs;
    } else if (Number.isFinite(reportedDeltaMs) && reportedDeltaMs > 0) {
      deltaMs = reportedDeltaMs;
    } else {
      deltaMs = 16.6667;
    }
    this._lastFrameStartMs = t;
    this._currentFrameStartMs = t;
    this._currentFrameDeltaMs = Math.min(
      PERF_CONFIG.MAX_REASONABLE_FRAME_MS,
      Math.max(0.1, deltaMs)
    );
    this._currentSimSteps = 0;
  }

  /**
   * Starts timing a named subsystem within the current frame.
   */
  begin(sectionName) {
    if (!this.enabled) return;
    this._getSection(sectionName).begin(nowMs());
  }

  /**
   * Ends timing a named subsystem within the current frame.
   */
  end(sectionName) {
    if (!this.enabled) return 0;
    return this._getSection(sectionName).end(nowMs());
  }

  /**
   * Records how many fixed-timestep simulation ticks ran this frame + interpolation alpha.
   */
  recordSimSteps(steps, alpha = 0) {
    if (!this.enabled) return;
    this._currentSimSteps = steps;
    this._lastRenderAlpha = alpha;
  }

  /**
   * Measures and records a discrete event spike (explosion, crater redraw, HUD sync, etc.).
   */
  recordSpike(name, elapsedMs) {
    if (!this.enabled) return;
    this._getSpike(name).record(elapsedMs);
  }

  /**
   * Helper for measuring a discrete event with start timestamp.
   */
  markStart() {
    return this.enabled ? nowMs() : 0;
  }

  markEndSpike(name, startMs) {
    if (!this.enabled || !startMs) return 0;
    const elapsed = Math.max(0, nowMs() - startMs);
    this.recordSpike(name, elapsed);
    return elapsed;
  }

  /**
   * Updates live entity/shader/viewport diagnostic counts.
   */
  setCounts(counts) {
    if (!this.enabled || !counts) return;
    this.counts = counts;
  }

  /**
   * Finalizes the current display frame and commits all rolling ring buffers.
   */
  endFrame() {
    if (!this.enabled || this._currentFrameStartMs < 0) return;
    const t = nowMs();
    const jsMs = Math.max(0, t - this._currentFrameStartMs);
    const frameMs = this._currentFrameDeltaMs;
    const nonJsGapMs = Math.max(0, frameMs - jsMs);

    const idx = this.frameWriteIdx;
    this.frameDeltaBuf[idx] = frameMs;
    this.jsUpdateBuf[idx] = jsMs;
    this.nonJsGapBuf[idx] = nonJsGapMs;
    this.simStepsBuf[idx] = this._currentSimSteps;

    this.frameWriteIdx = (idx + 1) % this.windowSize;
    if (this.frameCount < this.windowSize) this.frameCount += 1;
    this.totalFrames += 1;

    if (frameMs >= PERF_CONFIG.SLOW_FRAME_WARN_MS) this.slowFrames20ms += 1;
    if (frameMs >= PERF_CONFIG.SLOW_FRAME_DROP_MS) this.slowFrames33ms += 1;

    for (const sec of this.sections.values()) {
      sec.commitFrame();
    }
    this._currentFrameStartMs = -1;
  }

  /**
   * Builds a structured quantitative performance snapshot over the rolling window.
   */
  getSnapshot() {
    const n = this.frameCount;
    const frame = computeRingStats(this.frameDeltaBuf, n);
    const jsUpdate = computeRingStats(this.jsUpdateBuf, n);
    const nonJsGap = computeRingStats(this.nonJsGapBuf, n);
    const simSteps = computeRingStats(this.simStepsBuf, n);

    const fps = frame.avg > 0 ? 1000 / frame.avg : 0;

    const sections = [];
    for (const sec of this.sections.values()) {
      const st = computeRingStats(sec.samples, sec.count);
      sections.push({
        name: sec.name,
        avgMs: st.avg,
        p95Ms: st.p95,
        maxMs: st.max,
        peakMs: sec.peakMs,
        pctJs: jsUpdate.avg > 0.0001 ? (st.avg / jsUpdate.avg) * 100 : 0,
        pctFrame: frame.avg > 0.0001 ? (st.avg / frame.avg) * 100 : 0,
        totalCalls: sec.totalCalls,
      });
    }
    sections.sort((a, b) => b.avgMs - a.avgMs);

    const spikes = [];
    for (const sp of this.spikes.values()) {
      const st = computeRingStats(sp.samples, sp.count);
      spikes.push({
        name: sp.name,
        count: sp.totalCount,
        avgMs: st.avg,
        p95Ms: st.p95,
        maxMs: sp.maxMs,
        lastMs: sp.lastMs,
      });
    }
    spikes.sort((a, b) => b.maxMs - a.maxMs);

    return {
      windowFrames: n,
      totalFrames: this.totalFrames,
      fps,
      frame,
      jsUpdate,
      nonJsGap,
      simStepsAvg: simSteps.avg,
      renderAlpha: this._lastRenderAlpha,
      slowFrames20ms: this.slowFrames20ms,
      slowFrames33ms: this.slowFrames33ms,
      sections,
      spikes,
      counts: { ...this.counts },
    };
  }

  /**
   * Formats a clean monospace quantitative report for DevTools console or clipboard.
   */
  formatTextReport() {
    const s = this.getSnapshot();
    const lines = [];
    lines.push(`=== SCRAPS PERFORMANCE REPORT (window=${s.windowFrames} frames, total=${s.totalFrames}) ===`);
    lines.push(
      `FPS: ${s.fps.toFixed(1)} | Frame: avg ${s.frame.avg.toFixed(2)}ms, p95 ${s.frame.p95.toFixed(2)}ms, max ${s.frame.max.toFixed(2)}ms`
    );
    lines.push(
      `JS Update: avg ${s.jsUpdate.avg.toFixed(2)}ms, p95 ${s.jsUpdate.p95.toFixed(2)}ms, max ${s.jsUpdate.max.toFixed(2)}ms`
    );
    lines.push(
      `Non-JS / GPU / VSync Gap: avg ${s.nonJsGap.avg.toFixed(2)}ms, p95 ${s.nonJsGap.p95.toFixed(2)}ms`
    );
    lines.push(
      `Sim Steps/Frame: ${s.simStepsAvg.toFixed(2)} | Slow Frames: >20ms=${s.slowFrames20ms}, >33.4ms=${s.slowFrames33ms}`
    );

    const c = s.counts;
    if (c && Object.keys(c).length > 0) {
      lines.push('');
      lines.push('--- Scene & Render Context ---');
      lines.push(
        `Renderer: ${c.renderer || '?'} | Viewport: ${c.canvasW || 0}x${c.canvasH || 0} (DPR ${c.dpr || 1}) | World: ${c.worldW || 0}x${c.worldH || 0}`
      );
      lines.push(
        `Full-World Shaders (${c.shaderCount || 0}): ${(c.shaderNames || []).join(', ') || 'none'}`
      );
      lines.push(
        `Entities: scraps=${c.characters || 0}, bodies=${c.bodies || 0} (awake=${c.awakeBodies || 0}), joints=${c.joints || 0}, proj=${c.projectiles || 0}, debris=${c.debris || 0}`
      );
      lines.push(
        `Diorama: props=${c.decorations || 0}, lights=${c.activeLights || 0}/${c.lights || 0}, clouds=${c.clouds || 0}, birds=${c.birds || 0}, fish=${c.fish || 0}, replayFrames=${c.replayFrames || 0}`
      );
    }

    lines.push('');
    lines.push('--- Per-Frame JS Subsystems (sorted by avg ms) ---');
    lines.push('Section                  |   Avg ms |   P95 ms |   Max ms |  % JS | % Frame');
    lines.push('-------------------------+----------+----------+----------+-------+--------');
    for (const sec of s.sections) {
      const name = sec.name.padEnd(24, ' ');
      const avg = sec.avgMs.toFixed(3).padStart(8, ' ');
      const p95 = sec.p95Ms.toFixed(3).padStart(8, ' ');
      const max = sec.maxMs.toFixed(3).padStart(8, ' ');
      const pJs = `${sec.pctJs.toFixed(1)}%`.padStart(5, ' ');
      const pFr = `${sec.pctFrame.toFixed(1)}%`.padStart(6, ' ');
      lines.push(`${name} | ${avg} | ${p95} | ${max} | ${pJs} | ${pFr}`);
    }

    if (s.spikes.length > 0) {
      lines.push('');
      lines.push('--- Discrete Event Spikes ---');
      lines.push('Event                    | Count |   Avg ms |   Max ms |  Last ms');
      lines.push('-------------------------+-------+----------+----------+---------');
      for (const sp of s.spikes) {
        const name = sp.name.padEnd(24, ' ');
        const cnt = String(sp.count).padStart(5, ' ');
        const avg = sp.avgMs.toFixed(2).padStart(8, ' ');
        const max = sp.maxMs.toFixed(2).padStart(8, ' ');
        const last = sp.lastMs.toFixed(2).padStart(8, ' ');
        lines.push(`${name} | ${cnt} | ${avg} | ${max} | ${last}`);
      }
    }

    return lines.join('\n');
  }
}
