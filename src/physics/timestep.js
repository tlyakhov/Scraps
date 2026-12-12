'use strict';

import { clamp } from './math2d.js';

export const FIXED_TIMESTEP_HZ = 60;
export const FIXED_TIMESTEP_DT = 1 / FIXED_TIMESTEP_HZ;
export const MAX_FRAME_TIME_SEC = 0.25; // Glenn Fiedler's spiral-of-death cap (250ms)
export const MAX_SUBSTEPS_PER_FRAME = 15; // 0.25s / (1/60s)
export const MIN_TIME_SCALE = 0.1;
export const MAX_TIME_SCALE = 4.0;
const STEP_EPSILON = 1e-9;

/**
 * Linear interpolation between previous simulation state `prev` and current `curr`
 * using the fractional accumulator remainder `alpha` in [0, 1].
 */
export function lerp(prev, curr, alpha) {
  return prev + (curr - prev) * alpha;
}

/**
 * Shortest-arc angular interpolation between `prevAngle` and `currAngle` (radians)
 * so fast-spinning bodies never glitch when wrapping across +/- PI.
 */
export function lerpAngle(prevAngle, currAngle, alpha) {
  let delta = currAngle - prevAngle;
  while (delta > Math.PI) delta -= Math.PI * 2;
  while (delta < -Math.PI) delta += Math.PI * 2;
  return prevAngle + delta * alpha;
}

/**
 * Glenn Fiedler's "Fix Your Timestep!" fixed-dt accumulator loop:
 *   - Decouples deterministic fixed-rate simulation (60 Hz) from arbitrary display refresh rates.
 *   - Caps incoming frame delta (`maxFrameTime = 0.25s`) to prevent spiral-of-death stalls.
 *   - Produces normalized interpolation factor `alpha = accumulator / fixedDt` in [0, 1)
 *     so rendering smoothly blends `prevState * (1 - alpha) + currState * alpha`.
 */
export class FixedTimestepLoop {
  constructor(opts = {}) {
    this.fixedDt = opts.fixedDt ?? FIXED_TIMESTEP_DT;
    this.maxFrameTime = opts.maxFrameTime ?? MAX_FRAME_TIME_SEC;
    this.maxSubSteps = opts.maxSubSteps ?? MAX_SUBSTEPS_PER_FRAME;
    this.timeScale = 1.0;
    this.accumulator = 0;
    this.simTime = 0;
    this.tickCount = 0;
    this.alpha = 0;
  }

  reset(simTime = 0) {
    this.accumulator = 0;
    this.simTime = simTime;
    this.tickCount = 0;
    this.alpha = 0;
  }

  setTimeScale(scale) {
    this.timeScale = clamp(Number(scale) || 1.0, MIN_TIME_SCALE, MAX_TIME_SCALE);
  }

  /**
   * Feeds a raw display-frame elapsed time (seconds) into the accumulator, invokes
   * `onFixedStep(fixedDt, simTime, tickIndex)` for each discrete simulation tick,
   * and returns `{ steps, alpha, simTime, tickCount }`.
   */
  advance(rawFrameDtSec, onFixedStep) {
    const safeDt = Number.isFinite(rawFrameDtSec) ? Math.max(0, rawFrameDtSec) : 0;
    const clampedFrame = Math.min(this.maxFrameTime, safeDt) * this.timeScale;
    this.accumulator += clampedFrame;

    let steps = 0;
    while (this.accumulator >= this.fixedDt - STEP_EPSILON && steps < this.maxSubSteps) {
      if (typeof onFixedStep === 'function') {
        onFixedStep(this.fixedDt, this.simTime, this.tickCount);
      }
      this.simTime += this.fixedDt;
      this.tickCount += 1;
      this.accumulator = Math.max(0, this.accumulator - this.fixedDt);
      steps += 1;
    }

    if (steps >= this.maxSubSteps && this.accumulator > this.fixedDt) {
      // Drop excess backlog only after hitting maxSubSteps cap
      this.accumulator = this.accumulator % this.fixedDt;
    }

    this.alpha = clamp(this.accumulator / this.fixedDt, 0, 1);
    return {
      steps,
      alpha: this.alpha,
      simTime: this.simTime,
      tickCount: this.tickCount,
    };
  }
}
