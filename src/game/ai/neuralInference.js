'use strict';

/**
 * Zero-Dependency Pure-JS Inference Engine for the Scraps Micro-Transformer Policy.
 *
 * Loads quantized `int8` / `float32` binary weights (`SCRP` v1) exported by PyTorch
 * (`tools/train_ai/train.py`) and runs the exact same CNN + 2-layer Pre-LN
 * Multi-Head Entity Transformer + Factored Action Heads in ~0.8ms per turn.
 *
 * Supports:
 *  - Asynchronous `fetch()` loading in the browser (`loadPolicyWeights()`)
 *  - Synchronous `readFile(..., 'binary')` auto-loading in JavaScriptCore (`jsc`)
 *    for zero-setup headless tests and self-play rollouts.
 */

import { NEURAL_AI_SPEC } from './neuralConfig.js';

const S = NEURAL_AI_SPEC;

// ---------------------------------------------------------------------------
// Low-level Float32Array tensor operators (1:1 match with PyTorch)
// ---------------------------------------------------------------------------

function reluInPlace(x) {
  for (let i = 0; i < x.length; i++) if (x[i] < 0) x[i] = 0;
  return x;
}

function linear(x, w, b, outDim) {
  const inDim = x.length;
  const out = new Float32Array(outDim);
  for (let o = 0; o < outDim; o++) {
    let sum = b ? b[o] : 0;
    const row = o * inDim;
    for (let i = 0; i < inDim; i++) sum += x[i] * w[row + i];
    out[o] = sum;
  }
  return out;
}

function conv2d3x3s2p1(input, inC, inH, inW, weight, bias, outC) {
  const outH = (inH + 1) >> 1;
  const outW = (inW + 1) >> 1;
  const out = new Float32Array(outC * outH * outW);
  const inPlane = inH * inW;
  const outPlane = outH * outW;

  for (let oc = 0; oc < outC; oc++) {
    const bVal = bias[oc];
    const wOc = oc * inC * 9;
    const oOff = oc * outPlane;
    for (let oh = 0; oh < outH; oh++) {
      const ihBase = oh * 2 - 1;
      for (let ow = 0; ow < outW; ow++) {
        const iwBase = ow * 2 - 1;
        let sum = bVal;
        for (let ic = 0; ic < inC; ic++) {
          const iOff = ic * inPlane;
          const wIc = wOc + ic * 9;
          for (let kh = 0; kh < 3; kh++) {
            const ih = ihBase + kh;
            if (ih < 0 || ih >= inH) continue;
            const rowOff = iOff + ih * inW;
            const wkRow = wIc + kh * 3;
            for (let kw = 0; kw < 3; kw++) {
              const iw = iwBase + kw;
              if (iw < 0 || iw >= inW) continue;
              sum += input[rowOff + iw] * weight[wkRow + kw];
            }
          }
        }
        out[oOff + oh * outW + ow] = sum > 0 ? sum : 0; // fused ReLU
      }
    }
  }
  return { data: out, c: outC, h: outH, w: outW };
}

function layerNormRow(x, offset, dim, gamma, beta, out, outOffset) {
  let mean = 0;
  for (let i = 0; i < dim; i++) mean += x[offset + i];
  mean /= dim;
  let variance = 0;
  for (let i = 0; i < dim; i++) {
    const d = x[offset + i] - mean;
    variance += d * d;
  }
  const invStd = 1 / Math.sqrt(variance / dim + 1e-5);
  for (let i = 0; i < dim; i++) {
    out[outOffset + i] = (x[offset + i] - mean) * invStd * gamma[i] + beta[i];
  }
}

function softmaxLogits(logits, temp = 1.0, mask = null) {
  const n = logits.length;
  const invT = 1 / Math.max(0.02, temp);
  let maxV = -Infinity;
  for (let i = 0; i < n; i++) {
    if (mask && mask[i] <= 0.5) continue;
    const v = logits[i] * invT;
    if (v > maxV) maxV = v;
  }
  const probs = new Float32Array(n);
  if (!Number.isFinite(maxV)) {
    for (let i = 0; i < n; i++) probs[i] = 1 / n;
    return probs;
  }
  let sum = 0;
  for (let i = 0; i < n; i++) {
    if (mask && mask[i] <= 0.5) {
      probs[i] = 0;
    } else {
      const p = Math.exp(logits[i] * invT - maxV);
      probs[i] = p;
      sum += p;
    }
  }
  const invSum = sum > 0 ? 1 / sum : 1;
  for (let i = 0; i < n; i++) probs[i] *= invSum;
  return probs;
}

export function sampleCategorical(logits, temp = 1.0, topP = 1.0, mask = null, rng = Math.random) {
  const probs = softmaxLogits(logits, temp, mask);
  if (temp <= 0.05) {
    let best = 0;
    let bestP = -1;
    for (let i = 0; i < probs.length; i++) {
      if (probs[i] > bestP) {
        bestP = probs[i];
        best = i;
      }
    }
    return { index: best, probs };
  }

  // Optional nucleus (top-p) truncation
  const idxs = [];
  for (let i = 0; i < probs.length; i++) {
    if (probs[i] > 0) idxs.push(i);
  }
  if (!idxs.length) return { index: 0, probs };
  if (topP < 0.999) {
    idxs.sort((a, b) => probs[b] - probs[a]);
    let cum = 0;
    const kept = [];
    for (let i = 0; i < idxs.length; i++) {
      kept.push(idxs[i]);
      cum += probs[idxs[i]];
      if (cum >= topP) break;
    }
    let r = rng() * cum;
    for (let i = 0; i < kept.length; i++) {
      r -= probs[kept[i]];
      if (r <= 0) return { index: kept[i], probs };
    }
    return { index: kept[0], probs };
  }

  let r = rng();
  for (let i = 0; i < idxs.length; i++) {
    r -= probs[idxs[i]];
    if (r <= 0) return { index: idxs[i], probs };
  }
  return { index: idxs[idxs.length - 1], probs };
}

// ---------------------------------------------------------------------------
// SCRP v1 Binary Weight Deserializer
// ---------------------------------------------------------------------------

export function parsePolicyWeightsBuffer(arrayBuffer) {
  const buf = arrayBuffer instanceof Uint8Array
    ? arrayBuffer.buffer.slice(arrayBuffer.byteOffset, arrayBuffer.byteOffset + arrayBuffer.byteLength)
    : arrayBuffer;
  const view = new DataView(buf);
  const bytes = new Uint8Array(buf);
  const magic = view.getUint32(0, true);
  const version = view.getUint32(4, true);
  const numTensors = view.getUint32(8, true);
  if (magic !== S.MAGIC || version !== S.VERSION) {
    throw new Error(`Invalid Scraps policy weight header (magic=0x${magic.toString(16)}, v=${version})`);
  }

  const tensors = new Map();
  let off = 16;
  for (let t = 0; t < numTensors; t++) {
    const nameLen = view.getUint16(off, true);
    off += 2;
    let name = '';
    for (let i = 0; i < nameLen; i++) name += String.fromCharCode(bytes[off + i]);
    off = (off + nameLen + 3) & ~3;

    const dtype = bytes[off];
    const ndim = bytes[off + 1];
    off += 4;

    const shape = [];
    let numel = 1;
    for (let d = 0; d < ndim; d++) {
      const dim = view.getUint32(off, true);
      shape.push(dim);
      numel *= dim;
      off += 4;
    }

    const scale = view.getFloat32(off, true);
    off += 4;

    const data = new Float32Array(numel);
    if (dtype === 0) {
      for (let i = 0; i < numel; i++) {
        data[i] = view.getFloat32(off + i * 4, true);
      }
      off += numel * 4;
    } else if (dtype === 1) {
      const i8 = new Int8Array(buf, off, numel);
      for (let i = 0; i < numel; i++) {
        data[i] = i8[i] * scale;
      }
      off = (off + numel + 3) & ~3;
    } else {
      throw new Error(`Unsupported tensor dtype ${dtype} for ${name}`);
    }
    tensors.set(name, { data, shape });
  }
  return tensors;
}

// ---------------------------------------------------------------------------
// Micro-Transformer Actor-Critic Forward Pass
// ---------------------------------------------------------------------------

export class NeuralPolicyModel {
  constructor(tensors) {
    this.t = tensors;
    this.ready = Boolean(tensors && tensors.size > 0);
  }

  _w(name) {
    const entry = this.t.get(name);
    if (!entry) throw new Error(`Missing policy tensor: ${name}`);
    return entry.data;
  }

  /**
   * Runs the shared CNN + 2-layer Entity Transformer encoder and returns the
   * latent representations needed by all factored action heads.
   */
  encode(obs) {
    const D = S.D_MODEL;
    const H = S.N_HEADS;
    const HD = D / H;

    // 1. Local Terrain CNN: [3,16,16] -> [16,8,8] -> [32,4,4] -> [32,2,2] -> 128 -> 64
    let loc = conv2d3x3s2p1(obs.localGrid, 3, 16, 16, this._w('local_conv1.weight'), this._w('local_conv1.bias'), 16);
    loc = conv2d3x3s2p1(loc.data, 16, loc.h, loc.w, this._w('local_conv2.weight'), this._w('local_conv2.bias'), 32);
    loc = conv2d3x3s2p1(loc.data, 32, loc.h, loc.w, this._w('local_conv3.weight'), this._w('local_conv3.bias'), 32);
    const localTok = reluInPlace(linear(loc.data, this._w('local_fc.weight'), this._w('local_fc.bias'), D));

    // 2. Global Terrain CNN: [3,12,24] -> [16,6,12] -> [32,3,6] -> AvgPool+MaxPool(64) -> 64
    let glob = conv2d3x3s2p1(obs.globalGrid, 3, 12, 24, this._w('global_conv1.weight'), this._w('global_conv1.bias'), 16);
    glob = conv2d3x3s2p1(glob.data, 16, glob.h, glob.w, this._w('global_conv2.weight'), this._w('global_conv2.bias'), 32);
    const pool = new Float32Array(64);
    const spatial = glob.h * glob.w;
    for (let c = 0; c < 32; c++) {
      let sum = 0;
      let mx = -Infinity;
      const base = c * spatial;
      for (let i = 0; i < spatial; i++) {
        const v = glob.data[base + i];
        sum += v;
        if (v > mx) mx = v;
      }
      pool[c] = sum / spatial;
      pool[32 + c] = mx;
    }
    const globalTok = reluInPlace(linear(pool, this._w('global_fc.weight'), this._w('global_fc.bias'), D));

    // 3. Global Context MLP: 40 -> 64 -> 64
    const ctxH = reluInPlace(linear(obs.globalFeat, this._w('ctx_fc1.weight'), this._w('ctx_fc1.bias'), D));
    const ctxTok = reluInPlace(linear(ctxH, this._w('ctx_fc2.weight'), this._w('ctx_fc2.bias'), D));

    // 4. Assemble active token sequence: [ctxTok, localTok, globalTok, ...validEntityTokens]
    const validEntityIdx = [];
    for (let i = 0; i < S.MAX_ENTITIES; i++) {
      if (obs.entityMask[i] > 0.5) validEntityIdx.push(i);
    }
    const seqLen = 3 + validEntityIdx.length;
    const seq = new Float32Array(seqLen * D);
    seq.set(ctxTok, 0);
    seq.set(localTok, D);
    seq.set(globalTok, 2 * D);

    const entW = this._w('ent_fc.weight');
    const entB = this._w('ent_fc.bias');
    const entSlice = new Float32Array(S.ENTITY_DIM);
    for (let k = 0; k < validEntityIdx.length; k++) {
      const ei = validEntityIdx[k];
      entSlice.set(obs.entityTokens.subarray(ei * S.ENTITY_DIM, (ei + 1) * S.ENTITY_DIM));
      const proj = reluInPlace(linear(entSlice, entW, entB, D));
      seq.set(proj, (3 + k) * D);
    }

    // Add learned token-type embeddings (0=ctx, 1=local, 2=global, 3=entity)
    const typeEmb = this._w('token_type_emb.weight');
    for (let s = 0; s < seqLen; s++) {
      const tid = s < 3 ? s : 3;
      const tOff = tid * D;
      const sOff = s * D;
      for (let d = 0; d < D; d++) seq[sOff + d] += typeEmb[tOff + d];
    }

    // 5. 2-Layer Pre-LN Multi-Head Self-Attention + FFN Transformer
    const normBuf = new Float32Array(seqLen * D);
    const qBuf = new Float32Array(seqLen * D);
    const kBuf = new Float32Array(seqLen * D);
    const vBuf = new Float32Array(seqLen * D);
    const attnOut = new Float32Array(seqLen * D);
    const scores = new Float32Array(seqLen);
    const scale = 1 / Math.sqrt(HD);

    for (let layer = 0; layer < S.N_LAYERS; layer++) {
      const p = `blocks.${layer}`;
      const ln1W = this._w(`${p}.ln1.weight`);
      const ln1B = this._w(`${p}.ln1.bias`);
      const qkvW = this._w(`${p}.qkv.weight`);
      const qkvB = this._w(`${p}.qkv.bias`);
      const outW = this._w(`${p}.proj.weight`);
      const outB = this._w(`${p}.proj.bias`);

      for (let s = 0; s < seqLen; s++) {
        layerNormRow(seq, s * D, D, ln1W, ln1B, normBuf, s * D);
        const nRow = normBuf.subarray(s * D, (s + 1) * D);
        const qkv = linear(nRow, qkvW, qkvB, 3 * D);
        qBuf.set(qkv.subarray(0, D), s * D);
        kBuf.set(qkv.subarray(D, 2 * D), s * D);
        vBuf.set(qkv.subarray(2 * D, 3 * D), s * D);
      }

      // Multi-head scaled dot-product attention
      attnOut.fill(0);
      for (let h = 0; h < H; h++) {
        const hOff = h * HD;
        for (let i = 0; i < seqLen; i++) {
          const qi = i * D + hOff;
          let maxS = -Infinity;
          for (let j = 0; j < seqLen; j++) {
            const kj = j * D + hOff;
            let dot = 0;
            for (let d = 0; d < HD; d++) dot += qBuf[qi + d] * kBuf[kj + d];
            const sc = dot * scale;
            scores[j] = sc;
            if (sc > maxS) maxS = sc;
          }
          let sumExp = 0;
          for (let j = 0; j < seqLen; j++) {
            scores[j] = Math.exp(scores[j] - maxS);
            sumExp += scores[j];
          }
          const invSum = 1 / sumExp;
          const oi = i * D + hOff;
          for (let j = 0; j < seqLen; j++) {
            const w = scores[j] * invSum;
            const vj = j * D + hOff;
            for (let d = 0; d < HD; d++) attnOut[oi + d] += w * vBuf[vj + d];
          }
        }
      }

      // Output projection + residual
      for (let s = 0; s < seqLen; s++) {
        const proj = linear(attnOut.subarray(s * D, (s + 1) * D), outW, outB, D);
        const sOff = s * D;
        for (let d = 0; d < D; d++) seq[sOff + d] += proj[d];
      }

      // Pre-LN FFN + residual
      const ln2W = this._w(`${p}.ln2.weight`);
      const ln2B = this._w(`${p}.ln2.bias`);
      const ff1W = this._w(`${p}.ff1.weight`);
      const ff1B = this._w(`${p}.ff1.bias`);
      const ff2W = this._w(`${p}.ff2.weight`);
      const ff2B = this._w(`${p}.ff2.bias`);

      for (let s = 0; s < seqLen; s++) {
        layerNormRow(seq, s * D, D, ln2W, ln2B, normBuf, s * D);
        const h1 = reluInPlace(linear(normBuf.subarray(s * D, (s + 1) * D), ff1W, ff1B, S.FFN_DIM));
        const h2 = linear(h1, ff2W, ff2B, D);
        const sOff = s * D;
        for (let d = 0; d < D; d++) seq[sOff + d] += h2[d];
      }
    }

    // Final LayerNorm over all tokens
    const fnW = this._w('final_ln.weight');
    const fnB = this._w('final_ln.bias');
    for (let s = 0; s < seqLen; s++) {
      layerNormRow(seq, s * D, D, fnW, fnB, normBuf, s * D);
    }

    // Combined latent h [128] = [ctxOut(64), meanPool(local, global, entities)(64)]
    const h = new Float32Array(2 * D);
    h.set(normBuf.subarray(0, D), 0);
    const poolCount = Math.max(1, seqLen - 1);
    for (let s = 1; s < seqLen; s++) {
      const sOff = s * D;
      for (let d = 0; d < D; d++) h[D + d] += normBuf[sOff + d];
    }
    for (let d = 0; d < D; d++) h[D + d] /= poolCount;

    // Extract refined entity embeddings for pointer attention
    const entityHidden = normBuf.subarray(3 * D, seqLen * D);
    return { h, entityHidden, validEntityIdx };
  }

  /**
   * Runs the full factored decision heads (`move`, `weapon`, `angle`, `power`, `target`, `retreat`, `value`).
   * Supports either sampling (with per-head temperature / top-p) or forced teacher actions for testing.
   */
  act(obs, opts = {}) {
    const { h, entityHidden, validEntityIdx } = this.encode(obs);
    const rng = opts.rng || Math.random;
    const temp = opts.temperature ?? 0.5;
    const weaponTemp = opts.weaponTemp ?? temp;
    const angleTemp = opts.angleTemp ?? temp;
    const powerTemp = opts.powerTemp ?? temp;
    const topP = opts.topP ?? 1.0;

    // Head 1: Movement & Retreat
    const moveLogits = linear(h, this._w('move_head.weight'), this._w('move_head.bias'), S.N_MOVE);
    const moveRes = sampleCategorical(moveLogits, temp, topP, null, rng);
    const moveAction = opts.forcedMove ?? moveRes.index;

    const retreatLogits = linear(h, this._w('retreat_head.weight'), this._w('retreat_head.bias'), S.N_RETREAT);
    const retreatRes = sampleCategorical(retreatLogits, temp, topP, null, rng);
    const retreatAction = opts.forcedRetreat ?? retreatRes.index;

    // Head 2: Weapon (masked by ammo / multi-shot lock)
    const weaponLogits = linear(h, this._w('weapon_head.weight'), this._w('weapon_head.bias'), S.N_WEAPONS);
    const weaponRes = sampleCategorical(weaponLogits, weaponTemp, topP, obs.weaponMask, rng);
    const weaponIdx = opts.forcedWeapon ?? weaponRes.index;

    // Condition on chosen weapon embedding
    const wEmbTable = this._w('weapon_emb.weight');
    const hAndW = new Float32Array(2 * S.D_MODEL + S.EMB_DIM);
    hAndW.set(h, 0);
    hAndW.set(wEmbTable.subarray(weaponIdx * S.EMB_DIM, (weaponIdx + 1) * S.EMB_DIM), 2 * S.D_MODEL);
    const hw = reluInPlace(linear(hAndW, this._w('weapon_cond.weight'), this._w('weapon_cond.bias'), S.COND_DIM));

    // Head 3: Aim Angle (36 bins + fine tanh residual in [-0.5, 0.5])
    const angleLogits = linear(hw, this._w('angle_head.weight'), this._w('angle_head.bias'), S.N_ANGLE_BINS);
    const angleRes = sampleCategorical(angleLogits, angleTemp, topP, null, rng);
    const angleBin = opts.forcedAngleBin ?? angleRes.index;
    const angleOffsetAll = linear(hw, this._w('angle_res_head.weight'), this._w('angle_res_head.bias'), S.N_ANGLE_BINS);
    const angleResidual = Math.tanh(angleOffsetAll[angleBin]) * 0.5;

    // Condition on chosen angle bin embedding for Power head
    const aEmbTable = this._w('angle_emb.weight');
    const hwAndA = new Float32Array(S.COND_DIM + S.EMB_DIM);
    hwAndA.set(hw, 0);
    hwAndA.set(aEmbTable.subarray(angleBin * S.EMB_DIM, (angleBin + 1) * S.EMB_DIM), S.COND_DIM);
    const hwa = reluInPlace(linear(hwAndA, this._w('power_cond.weight'), this._w('power_cond.bias'), S.COND_DIM));

    // Head 4: Charge Power (16 bins + fine tanh residual in [-0.5, 0.5])
    const powerLogits = linear(hwa, this._w('power_head.weight'), this._w('power_head.bias'), S.N_POWER_BINS);
    const powerRes = sampleCategorical(powerLogits, powerTemp, topP, null, rng);
    const powerBin = opts.forcedPowerBin ?? powerRes.index;
    const powerOffsetAll = linear(hwa, this._w('power_res_head.weight'), this._w('power_res_head.bias'), S.N_POWER_BINS);
    const powerResidual = Math.tanh(powerOffsetAll[powerBin]) * 0.5;

    // Head 5: Entity Target Pointer Attention (used for airstrikes / target metadata)
    let targetEntitySlot = -1;
    let targetLogits = null;
    if (validEntityIdx.length > 0) {
      const q = linear(hw, this._w('target_query.weight'), this._w('target_query.bias'), S.D_MODEL);
      targetLogits = new Float32Array(validEntityIdx.length);
      const tScale = 1 / Math.sqrt(S.D_MODEL);
      for (let k = 0; k < validEntityIdx.length; k++) {
        let dot = 0;
        const eOff = k * S.D_MODEL;
        for (let d = 0; d < S.D_MODEL; d++) dot += q[d] * entityHidden[eOff + d];
        targetLogits[k] = dot * tScale;
      }
      const tRes = sampleCategorical(targetLogits, temp, topP, null, rng);
      targetEntitySlot = validEntityIdx[tRes.index];
    }

    // Critic value (for PPO rollout telemetry)
    let value = 0;
    if (this.t.has('value_head.weight')) {
      value = linear(h, this._w('value_head.weight'), this._w('value_head.bias'), 1)[0];
    }

    const logProb =
      Math.log(Math.max(1e-8, moveRes.probs[moveAction])) +
      Math.log(Math.max(1e-8, weaponRes.probs[weaponIdx])) +
      Math.log(Math.max(1e-8, angleRes.probs[angleBin])) +
      Math.log(Math.max(1e-8, powerRes.probs[powerBin]));

    return {
      moveAction,
      weaponIdx,
      angleBin,
      angleResidual,
      powerBin,
      powerResidual,
      retreatAction,
      targetEntitySlot,
      value,
      logProb,
      retreatLogProb: Math.log(Math.max(1e-8, retreatRes.probs[retreatAction])),
    };
  }
}

// ---------------------------------------------------------------------------
// Global Policy Singleton Loader (Browser async fetch + JSC sync readFile)
// ---------------------------------------------------------------------------

let sharedPolicy = null;
let loadingPromise = null;

export function getLoadedPolicy() {
  if (sharedPolicy) return sharedPolicy;
  // In JavaScriptCore (`jsc`) headless tests & training workers, load synchronously via `readFile`
  if (typeof readFile === 'function') {
    try {
      const bytes = readFile(S.WEIGHTS_URL, 'binary');
      if (bytes && bytes.byteLength > 16) {
        sharedPolicy = new NeuralPolicyModel(parsePolicyWeightsBuffer(bytes));
        return sharedPolicy;
      }
    } catch {
      // Weights not yet generated or custom path will be injected explicitly
    }
  }
  return sharedPolicy;
}

export function setLoadedPolicyFromBuffer(arrayBuffer) {
  sharedPolicy = new NeuralPolicyModel(parsePolicyWeightsBuffer(arrayBuffer));
  return sharedPolicy;
}

export function loadPolicyWeights(url = S.WEIGHTS_URL) {
  if (sharedPolicy) return Promise.resolve(sharedPolicy);
  if (loadingPromise) return loadingPromise;
  if (typeof fetch !== 'function') {
    return Promise.resolve(getLoadedPolicy());
  }
  loadingPromise = fetch(url)
    .then((resp) => {
      if (!resp.ok) throw new Error(`Failed to fetch neural AI weights (${resp.status}): ${url}`);
      return resp.arrayBuffer();
    })
    .then((buf) => {
      sharedPolicy = new NeuralPolicyModel(parsePolicyWeightsBuffer(buf));
      return sharedPolicy;
    })
    .catch((err) => {
      loadingPromise = null;
      console.warn('Neural AI policy weights failed to load:', err);
      return null;
    });
  return loadingPromise;
}
