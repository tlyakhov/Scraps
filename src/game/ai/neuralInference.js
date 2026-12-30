'use strict';

/**
 * Zero-Dependency Pure-JS Inference Engine for the Scraps Micro-Transformer Policy (SCRP v2).
 *
 * Loads quantized `int8` / `float32` binary weights (`SCRP` v2) exported by PyTorch
 * (`tools/train_ai/train.py`) and runs the exact 1:1 CNN + 2-layer Pre-LN Multi-Head
 * Entity+Weapon Transformer + Causal Factored Action Heads in ~1.5ms per turn.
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
        out[oOff + oh * outW + ow] = sum > 0 ? sum : 0;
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
      continue;
    }
    const e = Math.exp(logits[i] * invT - maxV);
    probs[i] = e;
    sum += e;
  }
  const invS = sum > 0 ? 1 / sum : 0;
  for (let i = 0; i < n; i++) probs[i] *= invS;
  return probs;
}

function sampleCategorical(logits, temp = 1.0, topP = 1.0, mask = null, rng = Math.random) {
  const probs = softmaxLogits(logits, temp, mask);
  if (temp <= 0.055) {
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

  let sampleProbs = probs;
  if (topP < 0.999) {
    const order = [];
    for (let i = 0; i < probs.length; i++) if (probs[i] > 0) order.push(i);
    order.sort((a, b) => probs[b] - probs[a]);
    sampleProbs = new Float32Array(probs.length);
    let cum = 0;
    let keptSum = 0;
    for (let k = 0; k < order.length; k++) {
      const idx = order[k];
      sampleProbs[idx] = probs[idx];
      keptSum += probs[idx];
      cum += probs[idx];
      if (cum >= topP) break;
    }
    if (keptSum > 0) {
      const inv = 1 / keptSum;
      for (let i = 0; i < sampleProbs.length; i++) sampleProbs[i] *= inv;
    }
  }

  let r = rng();
  let lastValid = 0;
  for (let i = 0; i < sampleProbs.length; i++) {
    if (sampleProbs[i] > 0) lastValid = i;
    r -= sampleProbs[i];
    if (r <= 0) return { index: i, probs };
  }
  return { index: lastValid, probs };
}

// ---------------------------------------------------------------------------
// Binary Weight Format (`SCRP` v2) Parser
// ---------------------------------------------------------------------------

/**
 * Parses a binary `SCRP` v2 policy file exported by `tools/train_ai/model.py`
 * into a `Map<string, { data: Float32Array, shape: number[] }>`.
 * Supports both `float32` (dtype=0) and per-tensor symmetric `int8` (dtype=1).
 */
export function parsePolicyWeightsBuffer(arrayBuffer) {
  const bytes =
    arrayBuffer instanceof Uint8Array
      ? arrayBuffer
      : new Uint8Array(arrayBuffer.buffer || arrayBuffer, arrayBuffer.byteOffset || 0, arrayBuffer.byteLength);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

  const magic = view.getUint32(0, true);
  const version = view.getUint32(4, true);
  const numTensors = view.getUint32(8, true);
  if (magic !== S.MAGIC || version !== S.VERSION) {
    throw new Error(`Unsupported Scraps neural policy header: magic=0x${magic.toString(16)} version=${version}`);
  }

  let offset = 16;
  const tensors = new Map();

  for (let t = 0; t < numTensors; t++) {
    const nameLen = view.getUint16(offset, true);
    offset += 2;
    let name = '';
    for (let i = 0; i < nameLen; i++) name += String.fromCharCode(bytes[offset + i]);
    offset += nameLen;
    offset = (offset + 3) & ~3;

    const dtype = bytes[offset];
    const ndim = bytes[offset + 1];
    offset += 4;

    const shape = [];
    let size = 1;
    for (let d = 0; d < ndim; d++) {
      const dim = view.getUint32(offset, true);
      shape.push(dim);
      size *= dim;
      offset += 4;
    }

    const scale = view.getFloat32(offset, true);
    offset += 4;

    const data = new Float32Array(size);
    if (dtype === 0) {
      for (let i = 0; i < size; i++) {
        data[i] = view.getFloat32(offset + i * 4, true);
      }
      offset += size * 4;
    } else if (dtype === 1) {
      for (let i = 0; i < size; i++) {
        const b = bytes[offset + i];
        data[i] = (b > 127 ? b - 256 : b) * scale;
      }
      offset += (size + 3) & ~3;
    } else {
      throw new Error(`Unsupported tensor dtype ${dtype} for ${name}`);
    }

    tensors.set(name, { data, shape });
  }

  return tensors;
}

// ---------------------------------------------------------------------------
// Micro-Transformer Actor-Critic Policy (1:1 match with `tools/train_ai/model.py`)
// ---------------------------------------------------------------------------

export class NeuralPolicyModel {
  constructor(tensors) {
    this.t = tensors;
    this.ready = true;
  }

  _w(name) {
    const entry = this.t.get(name);
    if (!entry) throw new Error(`Missing policy tensor: ${name}`);
    return entry.data;
  }

  encode(obs) {
    const D = S.D_MODEL;

    // 1. Local Terrain CNN: [3,16,16] -> 16@8x8 -> 32@4x4 -> 32@2x2 (128) -> Linear(D) + ReLU
    const l1 = conv2d3x3s2p1(obs.localGrid, S.LOCAL_C, S.LOCAL_H, S.LOCAL_W, this._w('local_conv1.weight'), this._w('local_conv1.bias'), 16);
    const l2 = conv2d3x3s2p1(l1.data, 16, l1.h, l1.w, this._w('local_conv2.weight'), this._w('local_conv2.bias'), 32);
    const l3 = conv2d3x3s2p1(l2.data, 32, l2.h, l2.w, this._w('local_conv3.weight'), this._w('local_conv3.bias'), 32);
    const localTok = reluInPlace(linear(l3.data, this._w('local_fc.weight'), this._w('local_fc.bias'), D));

    // 2. Global Terrain CNN: [3,12,24] -> 16@6x12 -> 32@3x6 -> AvgPool+MaxPool (64) -> Linear(D) + ReLU
    const g1 = conv2d3x3s2p1(obs.globalGrid, S.GLOBAL_MAP_C, S.GLOBAL_MAP_H, S.GLOBAL_MAP_W, this._w('global_conv1.weight'), this._w('global_conv1.bias'), 16);
    const g2 = conv2d3x3s2p1(g1.data, 16, g1.h, g1.w, this._w('global_conv2.weight'), this._w('global_conv2.bias'), 32);
    const gPool = new Float32Array(64);
    const gSpatial = g2.h * g2.w;
    for (let c = 0; c < 32; c++) {
      let sum = 0;
      let mx = -Infinity;
      const base = c * gSpatial;
      for (let i = 0; i < gSpatial; i++) {
        const v = g2.data[base + i];
        sum += v;
        if (v > mx) mx = v;
      }
      gPool[c] = sum / gSpatial;
      gPool[32 + c] = mx;
    }
    const globalTok = reluInPlace(linear(gPool, this._w('global_fc.weight'), this._w('global_fc.bias'), D));

    // 3. Global Context + Lidar MLP: [64] -> Linear(D) -> ReLU -> Linear(D) -> ReLU
    const c1 = reluInPlace(linear(obs.globalFeat, this._w('ctx_fc1.weight'), this._w('ctx_fc1.bias'), D));
    const ctxTok = reluInPlace(linear(c1, this._w('ctx_fc2.weight'), this._w('ctx_fc2.bias'), D));

    // 4. Build active token sequence: [ctx(0), local(1), global(2), valid_entities..., valid_weapons...]
    const validEntityIdx = [];
    for (let i = 0; i < S.MAX_ENTITIES; i++) {
      if (obs.entityMask[i] > 0.5) validEntityIdx.push(i);
    }
    const validWeaponIdx = [];
    for (let i = 0; i < S.N_WEAPONS; i++) {
      if (obs.weaponMask[i] > 0.5) validWeaponIdx.push(i);
    }

    const nEnt = validEntityIdx.length;
    const nWeap = validWeaponIdx.length;
    const seqLen = 3 + nEnt + nWeap;
    const seq = new Float32Array(seqLen * D);
    const typeEmb = this._w('token_type_emb.weight'); // [5, D]

    for (let d = 0; d < D; d++) {
      seq[0 * D + d] = ctxTok[d] + typeEmb[0 * D + d];
      seq[1 * D + d] = localTok[d] + typeEmb[1 * D + d];
      seq[2 * D + d] = globalTok[d] + typeEmb[2 * D + d];
    }

    const entW = this._w('ent_fc.weight');
    const entB = this._w('ent_fc.bias');
    const entRow = new Float32Array(S.ENTITY_DIM);
    for (let k = 0; k < nEnt; k++) {
      const slot = validEntityIdx[k];
      const srcOff = slot * S.ENTITY_DIM;
      for (let j = 0; j < S.ENTITY_DIM; j++) entRow[j] = obs.entityTokens[srcOff + j];
      const proj = reluInPlace(linear(entRow, entW, entB, D));
      const dstOff = (3 + k) * D;
      for (let d = 0; d < D; d++) seq[dstOff + d] = proj[d] + typeEmb[3 * D + d];
    }

    const weapW = this._w('weap_fc.weight');
    const weapB = this._w('weap_fc.bias');
    const weapRow = new Float32Array(S.WEAPON_DIM);
    for (let k = 0; k < nWeap; k++) {
      const slot = validWeaponIdx[k];
      const srcOff = slot * S.WEAPON_DIM;
      for (let j = 0; j < S.WEAPON_DIM; j++) weapRow[j] = obs.weaponFeats[srcOff + j];
      const proj = reluInPlace(linear(weapRow, weapW, weapB, D));
      const dstOff = (3 + nEnt + k) * D;
      for (let d = 0; d < D; d++) seq[dstOff + d] = proj[d] + typeEmb[4 * D + d];
    }

    // 5. Two Pre-LN Multi-Head Self-Attention Transformer blocks
    for (let layer = 0; layer < S.N_LAYERS; layer++) {
      this._transformerBlockInPlace(seq, seqLen, `blocks.${layer}`);
    }

    // Final LayerNorm
    const normed = new Float32Array(seqLen * D);
    const flnW = this._w('final_ln.weight');
    const flnB = this._w('final_ln.bias');
    for (let s = 0; s < seqLen; s++) {
      layerNormRow(seq, s * D, D, flnW, flnB, normed, s * D);
    }

    // Pooled summary vector h = [ctx_tok, mean_pool(all non-ctx tokens)] -> [2 * D]
    const h = new Float32Array(2 * D);
    for (let d = 0; d < D; d++) h[d] = normed[d];
    const poolCount = Math.max(1, seqLen - 1);
    for (let s = 1; s < seqLen; s++) {
      const off = s * D;
      for (let d = 0; d < D; d++) h[D + d] += normed[off + d];
    }
    const invPool = 1 / poolCount;
    for (let d = 0; d < D; d++) h[D + d] *= invPool;

    // Extract per-slot hidden tables for entities [MAX_ENTITIES, D] and weapons [N_WEAPONS, D]
    const entityHidden = new Float32Array(S.MAX_ENTITIES * D);
    for (let k = 0; k < nEnt; k++) {
      const slot = validEntityIdx[k];
      entityHidden.set(normed.subarray((3 + k) * D, (3 + k + 1) * D), slot * D);
    }
    const weaponHidden = new Float32Array(S.N_WEAPONS * D);
    for (let k = 0; k < nWeap; k++) {
      const slot = validWeaponIdx[k];
      weaponHidden.set(normed.subarray((3 + nEnt + k) * D, (3 + nEnt + k + 1) * D), slot * D);
    }

    return { h, entityHidden, weaponHidden, validEntityIdx, validWeaponIdx };
  }

  _transformerBlockInPlace(seq, seqLen, prefix) {
    const D = S.D_MODEL;
    const H = S.N_HEADS;
    const Hd = D / H;
    const scale = 1 / Math.sqrt(Hd);

    const ln1 = new Float32Array(seqLen * D);
    const ln1W = this._w(`${prefix}.ln1.weight`);
    const ln1B = this._w(`${prefix}.ln1.bias`);
    for (let s = 0; s < seqLen; s++) {
      layerNormRow(seq, s * D, D, ln1W, ln1B, ln1, s * D);
    }

    const qkvW = this._w(`${prefix}.qkv.weight`);
    const qkvB = this._w(`${prefix}.qkv.bias`);
    const Q = new Float32Array(seqLen * D);
    const K = new Float32Array(seqLen * D);
    const V = new Float32Array(seqLen * D);

    for (let s = 0; s < seqLen; s++) {
      const src = s * D;
      const dst = s * D;
      for (let o = 0; o < 3 * D; o++) {
        let sum = qkvB[o];
        const row = o * D;
        for (let i = 0; i < D; i++) sum += ln1[src + i] * qkvW[row + i];
        if (o < D) Q[dst + o] = sum;
        else if (o < 2 * D) K[dst + (o - D)] = sum;
        else V[dst + (o - 2 * D)] = sum;
      }
    }

    const attnOut = new Float32Array(seqLen * D);
    const scores = new Float32Array(seqLen);

    for (let hIdx = 0; hIdx < H; hIdx++) {
      const hOff = hIdx * Hd;
      for (let i = 0; i < seqLen; i++) {
        const qOff = i * D + hOff;
        let maxS = -Infinity;
        for (let j = 0; j < seqLen; j++) {
          const kOff = j * D + hOff;
          let dot = 0;
          for (let d = 0; d < Hd; d++) dot += Q[qOff + d] * K[kOff + d];
          const sc = dot * scale;
          scores[j] = sc;
          if (sc > maxS) maxS = sc;
        }
        let sumE = 0;
        for (let j = 0; j < seqLen; j++) {
          const e = Math.exp(scores[j] - maxS);
          scores[j] = e;
          sumE += e;
        }
        const invE = 1 / sumE;
        const outOff = i * D + hOff;
        for (let j = 0; j < seqLen; j++) {
          const p = scores[j] * invE;
          const vOff = j * D + hOff;
          for (let d = 0; d < Hd; d++) attnOut[outOff + d] += p * V[vOff + d];
        }
      }
    }

    const projW = this._w(`${prefix}.proj.weight`);
    const projB = this._w(`${prefix}.proj.bias`);
    for (let s = 0; s < seqLen; s++) {
      const src = s * D;
      for (let o = 0; o < D; o++) {
        let sum = projB[o];
        const row = o * D;
        for (let i = 0; i < D; i++) sum += attnOut[src + i] * projW[row + i];
        seq[src + o] += sum;
      }
    }

    const ln2 = new Float32Array(seqLen * D);
    const ln2W = this._w(`${prefix}.ln2.weight`);
    const ln2B = this._w(`${prefix}.ln2.bias`);
    for (let s = 0; s < seqLen; s++) {
      layerNormRow(seq, s * D, D, ln2W, ln2B, ln2, s * D);
    }

    const ff1W = this._w(`${prefix}.ff1.weight`);
    const ff1B = this._w(`${prefix}.ff1.bias`);
    const ff2W = this._w(`${prefix}.ff2.weight`);
    const ff2B = this._w(`${prefix}.ff2.bias`);
    const hidden = new Float32Array(S.FFN_DIM);

    for (let s = 0; s < seqLen; s++) {
      const src = s * D;
      for (let o = 0; o < S.FFN_DIM; o++) {
        let sum = ff1B[o];
        const row = o * D;
        for (let i = 0; i < D; i++) sum += ln2[src + i] * ff1W[row + i];
        hidden[o] = sum > 0 ? sum : 0;
      }
      for (let o = 0; o < D; o++) {
        let sum = ff2B[o];
        const row = o * S.FFN_DIM;
        for (let i = 0; i < S.FFN_DIM; i++) sum += hidden[i] * ff2W[row + i];
        seq[src + o] += sum;
      }
    }
  }

  /**
   * Runs one causal forward pass:
   *   Move / Retreat -> Target Pointer -> Weapon Pointer -> Precision Angle -> Precision Power
   */
  act(obs, opts = {}) {
    const enc = this.encode(obs);
    return this.sampleFromEncoded(enc, obs, opts);
  }

  /**
   * Samples one complete causal action from a pre-encoded Transformer state `enc`.
   * Allows Policy-Guided Neural Search to draw K proposals per turn while running
   * the CNN + 2-layer Transformer backbone only once.
   */
  sampleFromEncoded(enc, obs, opts = {}) {
    const D = S.D_MODEL;
    const { h, entityHidden, weaponHidden } = enc;
    const rng = opts.rng || Math.random;
    const temp = opts.temperature ?? 0.5;
    const targetTemp = opts.targetTemp ?? temp;
    const weaponTemp = opts.weaponTemp ?? temp;
    const angleTemp = opts.angleTemp ?? temp;
    const powerTemp = opts.powerTemp ?? temp;
    const topP = opts.topP ?? 1.0;

    // 1. Move & Retreat heads
    const moveLogits = linear(h, this._w('move_head.weight'), this._w('move_head.bias'), S.N_MOVE);
    const moveRes = sampleCategorical(moveLogits, temp, topP, null, rng);
    const moveAction = opts.forcedMove ?? moveRes.index;

    const retreatLogits = linear(h, this._w('retreat_head.weight'), this._w('retreat_head.bias'), S.N_RETREAT);
    const retreatRes = sampleCategorical(retreatLogits, temp, topP, null, rng);
    const retreatAction = opts.forcedRetreat ?? retreatRes.index;

    // 2. Target Pointer head over all valid entity tokens (preferring enemy mask if enemies exist)
    const enemyMask = new Float32Array(S.MAX_ENTITIES);
    let hasEnemyMask = false;
    for (let i = 0; i < S.MAX_ENTITIES; i++) {
      if (obs.entityMask[i] > 0.5 && obs.entityTokens[i * S.ENTITY_DIM + 7] > 0.5) {
        enemyMask[i] = 1.0;
        hasEnemyMask = true;
      }
    }
    const tMask = hasEnemyMask ? enemyMask : obs.entityMask;
    const tq = linear(h, this._w('target_query.weight'), this._w('target_query.bias'), D);
    const targetLogits = new Float32Array(S.MAX_ENTITIES);
    const tScale = 1 / Math.sqrt(D);
    for (let i = 0; i < S.MAX_ENTITIES; i++) {
      if (tMask[i] <= 0.5) {
        targetLogits[i] = -1e9;
        continue;
      }
      let dot = 0;
      const eOff = i * D;
      for (let d = 0; d < D; d++) dot += tq[d] * entityHidden[eOff + d];
      targetLogits[i] = dot * tScale;
    }
    const targetRes = sampleCategorical(targetLogits, targetTemp, topP, tMask, rng);
    const targetEntitySlot = opts.forcedTargetSlot ?? targetRes.index;

    // Build target-conditioned hidden vector ht = ReLU(target_cond([h, target_hidden, target_raw]))
    const htIn = new Float32Array(2 * D + D + S.ENTITY_DIM);
    htIn.set(h, 0);
    if (targetEntitySlot >= 0 && targetEntitySlot < S.MAX_ENTITIES) {
      htIn.set(entityHidden.subarray(targetEntitySlot * D, (targetEntitySlot + 1) * D), 2 * D);
      htIn.set(
        obs.entityTokens.subarray(targetEntitySlot * S.ENTITY_DIM, (targetEntitySlot + 1) * S.ENTITY_DIM),
        3 * D
      );
    }
    const ht = reluInPlace(
      linear(htIn, this._w('target_cond.weight'), this._w('target_cond.bias'), S.TARGET_COND_DIM)
    );

    // 3. Target-Conditioned Weapon Pointer Head (bilinear attention over 9 weapon tokens + slot bias)
    const wq = linear(ht, this._w('weapon_query.weight'), this._w('weapon_query.bias'), D);
    const wBias = linear(ht, this._w('weapon_bias.weight'), this._w('weapon_bias.bias'), S.N_WEAPONS);
    const weaponLogits = new Float32Array(S.N_WEAPONS);
    for (let i = 0; i < S.N_WEAPONS; i++) {
      if (obs.weaponMask[i] <= 0.5) {
        weaponLogits[i] = -1e9;
        continue;
      }
      let dot = 0;
      const wOff = i * D;
      for (let d = 0; d < D; d++) dot += wq[d] * weaponHidden[wOff + d];
      weaponLogits[i] = dot * tScale + wBias[i];
    }
    const weaponRes = sampleCategorical(weaponLogits, weaponTemp, topP, obs.weaponMask, rng);
    const weaponIdx = opts.forcedWeapon ?? weaponRes.index;

    // 4. Target+Weapon-Conditioned Precision Aim Head (72 bins x 5 deg + continuous residual)
    const aimIn = new Float32Array(S.TARGET_COND_DIM + D + S.WEAPON_DIM + 2);
    aimIn.set(ht, 0);
    aimIn.set(weaponHidden.subarray(weaponIdx * D, (weaponIdx + 1) * D), S.TARGET_COND_DIM);
    aimIn.set(
      obs.weaponFeats.subarray(weaponIdx * S.WEAPON_DIM, (weaponIdx + 1) * S.WEAPON_DIM),
      S.TARGET_COND_DIM + D
    );
    aimIn[S.TARGET_COND_DIM + D + S.WEAPON_DIM + 0] = obs.globalFeat[0]; // wind
    aimIn[S.TARGET_COND_DIM + D + S.WEAPON_DIM + 1] = obs.globalFeat[1]; // gravity
    const ha1 = reluInPlace(linear(aimIn, this._w('aim_cond1.weight'), this._w('aim_cond1.bias'), S.AIM_COND_DIM));
    const ha = reluInPlace(linear(ha1, this._w('aim_cond2.weight'), this._w('aim_cond2.bias'), S.AIM_HIDDEN_DIM));

    const angleLogits = linear(ha, this._w('angle_head.weight'), this._w('angle_head.bias'), S.N_ANGLE_BINS);
    const angleRes = sampleCategorical(angleLogits, angleTemp, topP, null, rng);
    const angleBin = opts.forcedAngleBin ?? angleRes.index;
    const angleOffsetAll = linear(ha, this._w('angle_res_head.weight'), this._w('angle_res_head.bias'), S.N_ANGLE_BINS);
    const angleResidual = Math.tanh(angleOffsetAll[angleBin]) * 0.5;

    // 5. Target+Weapon+Angle-Conditioned Precision Power Head (32 bins + continuous residual)
    const binWidth = (Math.PI * 2) / S.N_ANGLE_BINS;
    const approxWorldAngle = -Math.PI + (angleBin + 0.5 + angleResidual) * binWidth;
    const aEmbTable = this._w('angle_emb.weight');
    const pwrIn = new Float32Array(S.AIM_HIDDEN_DIM + S.EMB_DIM + 2);
    pwrIn.set(ha, 0);
    pwrIn.set(aEmbTable.subarray(angleBin * S.EMB_DIM, (angleBin + 1) * S.EMB_DIM), S.AIM_HIDDEN_DIM);
    pwrIn[S.AIM_HIDDEN_DIM + S.EMB_DIM + 0] = Math.cos(approxWorldAngle);
    pwrIn[S.AIM_HIDDEN_DIM + S.EMB_DIM + 1] = Math.sin(approxWorldAngle);
    const hp = reluInPlace(linear(pwrIn, this._w('power_cond.weight'), this._w('power_cond.bias'), S.POWER_COND_DIM));

    const powerLogits = linear(hp, this._w('power_head.weight'), this._w('power_head.bias'), S.N_POWER_BINS);
    const powerRes = sampleCategorical(powerLogits, powerTemp, topP, null, rng);
    const powerBin = opts.forcedPowerBin ?? powerRes.index;
    const powerOffsetAll = linear(hp, this._w('power_res_head.weight'), this._w('power_res_head.bias'), S.N_POWER_BINS);
    const powerResidual = Math.tanh(powerOffsetAll[powerBin]) * 0.5;

    let value = 0;
    if (this.t.has('value_head.weight')) {
      value = linear(h, this._w('value_head.weight'), this._w('value_head.bias'), 1)[0];
    }

    const logProb =
      Math.log(Math.max(1e-8, moveRes.probs[moveAction])) +
      Math.log(Math.max(1e-8, targetRes.probs[targetEntitySlot])) +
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
