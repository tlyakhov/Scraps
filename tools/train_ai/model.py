"""
PyTorch 1:1 Mirror of Scraps Micro-Transformer Actor-Critic (`src/game/ai/neuralInference.js`).

Architecture (~195K params, ~205 KB quantized int8):
  - Local Terrain CNN:  [3, 16, 16] -> Conv3x3s2(16) -> Conv3x3s2(32) -> Conv3x3s2(32) -> FC(64)
  - Global Terrain CNN: [3, 12, 24] -> Conv3x3s2(16) -> Conv3x3s2(32) -> Avg+MaxPool(64) -> FC(64)
  - Global Context MLP: [40] -> FC(64) -> FC(64)
  - Entity Projection:  [16, 24] -> FC(64)
  - 2-Layer Pre-LN Multi-Head Self-Attention Transformer (d=64, 4 heads, FFN=128)
  - Factored Autoregressive Action Heads:
      move(7), retreat(5), weapon(9, masked),
      angle_bin(36) + angle_res(36) conditioned on weapon,
      power_bin(16) + power_res(16) conditioned on (weapon, angle_bin),
      target_pointer (dot-product attention over entity tokens),
      value(1) critic head.
"""

import struct
import math
import numpy as np
import torch
import torch.nn as nn
import torch.nn.functional as F

MAGIC = 0x50524353  # 'SCRP'
VERSION = 1

GLOBAL_DIM = 40
LOCAL_C, LOCAL_H, LOCAL_W = 3, 16, 16
GLOBAL_MAP_C, GLOBAL_MAP_H, GLOBAL_MAP_W = 3, 12, 24
MAX_ENTITIES = 16
ENTITY_DIM = 24

D_MODEL = 64
N_HEADS = 4
FFN_DIM = 128
N_LAYERS = 2
EMB_DIM = 16
COND_DIM = 96

N_MOVE = 7
N_WEAPONS = 9
N_ANGLE_BINS = 36
N_POWER_BINS = 16
N_RETREAT = 5


class PreLNTransformerBlock(nn.Module):
    def __init__(self, d_model=D_MODEL, n_heads=N_HEADS, ffn_dim=FFN_DIM):
        super().__init__()
        self.d_model = d_model
        self.n_heads = n_heads
        self.head_dim = d_model // n_heads
        self.ln1 = nn.LayerNorm(d_model, eps=1e-5)
        self.qkv = nn.Linear(d_model, 3 * d_model)
        self.proj = nn.Linear(d_model, d_model)
        self.ln2 = nn.LayerNorm(d_model, eps=1e-5)
        self.ff1 = nn.Linear(d_model, ffn_dim)
        self.ff2 = nn.Linear(ffn_dim, d_model)

    def forward(self, x, key_pad_mask):
        # x: [B, T, D], key_pad_mask: [B, T] (True = valid, False = pad)
        B, T, D = x.shape
        h = self.ln1(x)
        qkv = self.qkv(h).view(B, T, 3, self.n_heads, self.head_dim)
        q, k, v = qkv[:, :, 0].transpose(1, 2), qkv[:, :, 1].transpose(1, 2), qkv[:, :, 2].transpose(1, 2)
        scores = torch.matmul(q, k.transpose(-2, -1)) / math.sqrt(self.head_dim)  # [B, H, T, T]
        mask = key_pad_mask[:, None, None, :]  # [B, 1, 1, T]
        scores = scores.masked_fill(~mask, -1e9)
        attn = F.softmax(scores, dim=-1)
        out = torch.matmul(attn, v).transpose(1, 2).contiguous().view(B, T, D)
        x = x + self.proj(out)
        h2 = self.ln2(x)
        x = x + self.ff2(F.relu(self.ff1(h2)))
        return x


class ScrapsPolicyNet(nn.Module):
    def __init__(self):
        super().__init__()
        # Local Terrain CNN
        self.local_conv1 = nn.Conv2d(LOCAL_C, 16, kernel_size=3, stride=2, padding=1)
        self.local_conv2 = nn.Conv2d(16, 32, kernel_size=3, stride=2, padding=1)
        self.local_conv3 = nn.Conv2d(32, 32, kernel_size=3, stride=2, padding=1)
        self.local_fc = nn.Linear(32 * 2 * 2, D_MODEL)

        # Global Terrain CNN
        self.global_conv1 = nn.Conv2d(GLOBAL_MAP_C, 16, kernel_size=3, stride=2, padding=1)
        self.global_conv2 = nn.Conv2d(16, 32, kernel_size=3, stride=2, padding=1)
        self.global_fc = nn.Linear(64, D_MODEL)

        # Global Context MLP
        self.ctx_fc1 = nn.Linear(GLOBAL_DIM, D_MODEL)
        self.ctx_fc2 = nn.Linear(D_MODEL, D_MODEL)

        # Entity Projection & Token Type Embedding
        self.ent_fc = nn.Linear(ENTITY_DIM, D_MODEL)
        self.token_type_emb = nn.Embedding(4, D_MODEL)

        # 2-Layer Entity Transformer
        self.blocks = nn.ModuleList([PreLNTransformerBlock() for _ in range(N_LAYERS)])
        self.final_ln = nn.LayerNorm(D_MODEL, eps=1e-5)

        # Factored Action Heads
        self.move_head = nn.Linear(2 * D_MODEL, N_MOVE)
        self.retreat_head = nn.Linear(2 * D_MODEL, N_RETREAT)
        self.weapon_head = nn.Linear(2 * D_MODEL, N_WEAPONS)

        self.weapon_emb = nn.Embedding(N_WEAPONS, EMB_DIM)
        self.weapon_cond = nn.Linear(2 * D_MODEL + EMB_DIM, COND_DIM)
        self.angle_head = nn.Linear(COND_DIM, N_ANGLE_BINS)
        self.angle_res_head = nn.Linear(COND_DIM, N_ANGLE_BINS)

        self.angle_emb = nn.Embedding(N_ANGLE_BINS, EMB_DIM)
        self.power_cond = nn.Linear(COND_DIM + EMB_DIM, COND_DIM)
        self.power_head = nn.Linear(COND_DIM, N_POWER_BINS)
        self.power_res_head = nn.Linear(COND_DIM, N_POWER_BINS)

        self.target_query = nn.Linear(COND_DIM, D_MODEL)
        self.value_head = nn.Linear(2 * D_MODEL, 1)

    def encode(self, global_feat, local_grid, global_grid, entity_tokens, entity_mask):
        B = global_feat.shape[0]
        loc = F.relu(self.local_conv1(local_grid))
        loc = F.relu(self.local_conv2(loc))
        loc = F.relu(self.local_conv3(loc))
        local_tok = F.relu(self.local_fc(loc.flatten(1)))  # [B, D]

        glob = F.relu(self.global_conv1(global_grid))
        glob = F.relu(self.global_conv2(glob))
        avg_p = glob.mean(dim=(2, 3))
        max_p = glob.amax(dim=(2, 3))
        global_tok = F.relu(self.global_fc(torch.cat([avg_p, max_p], dim=1)))  # [B, D]

        ctx_tok = F.relu(self.ctx_fc2(F.relu(self.ctx_fc1(global_feat))))  # [B, D]
        ent_tok = F.relu(self.ent_fc(entity_tokens))  # [B, MAX_ENT, D]

        seq = torch.cat([ctx_tok.unsqueeze(1), local_tok.unsqueeze(1), global_tok.unsqueeze(1), ent_tok], dim=1)
        type_ids = torch.tensor([0, 1, 2] + [3] * MAX_ENTITIES, device=seq.device, dtype=torch.long)
        seq = seq + self.token_type_emb(type_ids).unsqueeze(0)

        ones3 = torch.ones((B, 3), device=seq.device, dtype=torch.bool)
        valid_mask = torch.cat([ones3, entity_mask > 0.5], dim=1)  # [B, 3 + MAX_ENT]

        for blk in self.blocks:
            seq = blk(seq, valid_mask)
        seq = self.final_ln(seq)

        # Mean-pool over all valid non-ctx tokens (indices 1..end)
        pool_mask = valid_mask[:, 1:].float().unsqueeze(-1)  # [B, 2+MAX_ENT, 1]
        pooled = (seq[:, 1:] * pool_mask).sum(dim=1) / pool_mask.sum(dim=1).clamp(min=1.0)
        h = torch.cat([seq[:, 0], pooled], dim=1)  # [B, 2*D]
        ent_hidden = seq[:, 3:]  # [B, MAX_ENT, D]
        return h, ent_hidden

    def forward(self, global_feat, local_grid, global_grid, entity_tokens, entity_mask, weapon_mask,
                weapon_idx, angle_bin):
        h, ent_hidden = self.encode(global_feat, local_grid, global_grid, entity_tokens, entity_mask)
        move_logits = self.move_head(h)
        retreat_logits = self.retreat_head(h)
        weapon_logits = self.weapon_head(h).masked_fill(weapon_mask <= 0.5, -1e9)

        w_emb = self.weapon_emb(weapon_idx)
        hw = F.relu(self.weapon_cond(torch.cat([h, w_emb], dim=1)))
        angle_logits = self.angle_head(hw)
        angle_res_all = torch.tanh(self.angle_res_head(hw)) * 0.5

        a_emb = self.angle_emb(angle_bin)
        hwa = F.relu(self.power_cond(torch.cat([hw, a_emb], dim=1)))
        power_logits = self.power_head(hwa)
        power_res_all = torch.tanh(self.power_res_head(hwa)) * 0.5

        q = self.target_query(hw)  # [B, D]
        target_logits = torch.bmm(ent_hidden, q.unsqueeze(-1)).squeeze(-1) / math.sqrt(D_MODEL)
        target_logits = target_logits.masked_fill(entity_mask <= 0.5, -1e9)

        value = self.value_head(h).squeeze(-1)
        return {
            'move_logits': move_logits,
            'retreat_logits': retreat_logits,
            'weapon_logits': weapon_logits,
            'angle_logits': angle_logits,
            'angle_res_all': angle_res_all,
            'power_logits': power_logits,
            'power_res_all': power_res_all,
            'target_logits': target_logits,
            'value': value,
        }


def export_weights_bin(model: nn.Module, path: str, quantize_int8: bool = True):
    """Exports model state_dict into compact SCRP v1 binary format."""
    sd = model.state_dict()
    chunks = []
    # Header: magic, version, num_tensors, reserved
    chunks.append(struct.pack('<IIII', MAGIC, VERSION, len(sd), 0))

    total_params = 0
    for name, tensor in sd.items():
        arr = tensor.detach().cpu().contiguous().numpy().astype(np.float32)
        total_params += arr.size
        name_bytes = name.encode('ascii')
        name_pad = (4 - ((2 + len(name_bytes)) % 4)) % 4
        chunks.append(struct.pack('<H', len(name_bytes)) + name_bytes + (b'\x00' * name_pad))

        # Quantize 2D+ weight matrices to int8 (keep biases & 1D LayerNorm weights in float32)
        use_i8 = quantize_int8 and arr.ndim >= 2 and name.endswith('.weight')
        dtype_code = 1 if use_i8 else 0
        chunks.append(struct.pack('<BBH', dtype_code, arr.ndim, 0))
        for dim in arr.shape:
            chunks.append(struct.pack('<I', dim))

        if use_i8:
            max_abs = float(np.max(np.abs(arr))) if arr.size > 0 else 0.0
            scale = max(max_abs / 127.0, 1e-8)
            q = np.clip(np.round(arr / scale), -127, 127).astype(np.int8)
            raw = q.tobytes()
            pad = (4 - (len(raw) % 4)) % 4
            chunks.append(struct.pack('<f', scale) + raw + (b'\x00' * pad))
        else:
            chunks.append(struct.pack('<f', 1.0) + arr.tobytes())

    blob = b''.join(chunks)
    with open(path, 'wb') as f:
        f.write(blob)
    return total_params, len(blob)


def load_weights_bin(model: nn.Module, path: str):
    """Loads SCRP v1 binary weights (fp32 or int8) back into a `ScrapsPolicyNet`."""
    with open(path, 'rb') as f:
        buf = f.read()
    magic, version, num_tensors, _ = struct.unpack_from('<IIII', buf, 0)
    if magic != MAGIC or version != VERSION:
        raise ValueError(f'Unsupported policy weights header: magic={hex(magic)} version={version}')
    off = 16
    sd = {}
    for _ in range(num_tensors):
        (name_len,) = struct.unpack_from('<H', buf, off)
        off += 2
        name = buf[off:off + name_len].decode('ascii')
        off += name_len
        off += (4 - ((2 + name_len) % 4)) % 4
        dtype_code, ndim, _ = struct.unpack_from('<BBH', buf, off)
        off += 4
        shape = struct.unpack_from(f'<{ndim}I', buf, off)
        off += 4 * ndim
        (scale,) = struct.unpack_from('<f', buf, off)
        off += 4
        size = int(np.prod(shape))
        if dtype_code == 1:
            q = np.frombuffer(buf, dtype=np.int8, count=size, offset=off).astype(np.float32) * scale
            off += size + ((4 - (size % 4)) % 4)
            arr = q.reshape(shape)
        else:
            arr = np.frombuffer(buf, dtype=np.float32, count=size, offset=off).copy().reshape(shape)
            off += size * 4
        sd[name] = torch.from_numpy(arr)
    model.load_state_dict(sd, strict=True)
    return model
