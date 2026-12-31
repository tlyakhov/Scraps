"""
PyTorch 1:1 Mirror of Scraps Value-Guided Spatial Policy SCRP v4 (`src/game/ai/neuralInference.js`).

Architecture (~235K params, ~240 KB quantized int8):
  - Local Terrain CNN:    [3, 16, 16] -> Conv3x3s2(16) -> Conv3x3s2(32) -> Conv3x3s2(32) -> FC(64)
  - Full-Arena U-Net CNN: [5, 24, 48] -> Conv3x3s2(16@12x24) -> Conv3x3s2(32@6x12) -> Conv3x3s2(32@3x6) -> Pool(64) -> FC(64)
  - Global Context MLP:   [32] -> FC(64) -> FC(64)
  - Entity Projection:    [16, 16] -> FC(64)
  - Weapon Projection:    [9, 16] -> FC(64)
  - 2-Layer Pre-LN Entity+Weapon Transformer (d=64, 4 heads, FFN=128)
  - 2D Spatial Waypoint Decoder: fuses 16@12x24 + upsampled (32@6x12 + goal_cond(h)) -> [2, 12, 24]
      Channel 0 = pre-shot full-map waypoint heatmap (288 cells)
      Channel 1 = post-shot retreat full-map waypoint heatmap (288 cells)
  - Causal Target(16) -> Weapon(9) -> Angle(72+res) -> Power(32+res) heads
  - Multi-Turn Value Critic V_theta(s) in [-1, 1] (tanh)
"""

import struct
import math
import numpy as np
import torch
import torch.nn as nn
import torch.nn.functional as F

MAGIC = 0x50524353  # 'SCRP'
VERSION = 4

GLOBAL_DIM = 32
LOCAL_C, LOCAL_H, LOCAL_W = 3, 16, 16
MAP_C, MAP_H, MAP_W = 5, 24, 48
GOAL_H, GOAL_W = 12, 24
N_GOAL_CELLS = GOAL_H * GOAL_W
MAX_ENTITIES = 16
ENTITY_DIM = 16
N_WEAPONS = 9
WEAPON_DIM = 16

D_MODEL = 64
N_HEADS = 4
FFN_DIM = 128
N_LAYERS = 2
EMB_DIM = 16
TARGET_COND_DIM = 96
AIM_COND_DIM = 128
AIM_HIDDEN_DIM = 96
POWER_COND_DIM = 96

N_ANGLE_BINS = 72
N_POWER_BINS = 32


class PreLNTransformerBlock(nn.Module):
    def __init__(self, d_model=D_MODEL, n_heads=N_HEADS, ffn_dim=FFN_DIM, dropout=0.06):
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
        self.drop = nn.Dropout(dropout)

    def forward(self, x, key_pad_mask):
        B, T, D = x.shape
        h = self.ln1(x)
        qkv = self.qkv(h).view(B, T, 3, self.n_heads, self.head_dim)
        q = qkv[:, :, 0].transpose(1, 2)
        k = qkv[:, :, 1].transpose(1, 2)
        v = qkv[:, :, 2].transpose(1, 2)
        scores = torch.matmul(q, k.transpose(-2, -1)) / math.sqrt(self.head_dim)
        mask = key_pad_mask[:, None, None, :]
        scores = scores.masked_fill(~mask, -1e9)
        attn = F.softmax(scores, dim=-1)
        out = torch.matmul(attn, v).transpose(1, 2).contiguous().view(B, T, D)
        x = x + self.drop(self.proj(out))
        h2 = self.ln2(x)
        x = x + self.drop(self.ff2(F.relu(self.ff1(h2))))
        return x


class ScrapsPolicyNet(nn.Module):
    def __init__(self, dropout=0.06):
        super().__init__()
        self.drop = nn.Dropout(dropout)

        # Local Terrain CNN
        self.local_conv1 = nn.Conv2d(LOCAL_C, 16, kernel_size=3, stride=2, padding=1)
        self.local_conv2 = nn.Conv2d(16, 32, kernel_size=3, stride=2, padding=1)
        self.local_conv3 = nn.Conv2d(32, 32, kernel_size=3, stride=2, padding=1)
        self.local_fc = nn.Linear(32 * 2 * 2, D_MODEL)

        # Full-Arena 24x48 Spatial U-Net Encoder
        self.map_conv1 = nn.Conv2d(MAP_C, 16, kernel_size=3, stride=2, padding=1)   # -> 16 @ 12x24
        self.map_conv2 = nn.Conv2d(16, 32, kernel_size=3, stride=2, padding=1)      # -> 32 @ 6x12
        self.map_conv3 = nn.Conv2d(32, 32, kernel_size=3, stride=2, padding=1)      # -> 32 @ 3x6
        self.map_fc = nn.Linear(64, D_MODEL)

        # Global Context MLP
        self.ctx_fc1 = nn.Linear(GLOBAL_DIM, D_MODEL)
        self.ctx_fc2 = nn.Linear(D_MODEL, D_MODEL)

        # Entity & Weapon Projections + Token Type Embedding
        self.ent_fc = nn.Linear(ENTITY_DIM, D_MODEL)
        self.weap_fc = nn.Linear(WEAPON_DIM, D_MODEL)
        self.token_type_emb = nn.Embedding(5, D_MODEL)

        # 2-Layer Entity+Weapon Transformer
        self.blocks = nn.ModuleList([PreLNTransformerBlock(dropout=dropout) for _ in range(N_LAYERS)])
        self.final_ln = nn.LayerNorm(D_MODEL, eps=1e-5)

        # 2D Spatial Waypoint Decoder (fuses m1[16@12x24] + upsampled(m2[32@6x12] + goal_cond(h)))
        self.goal_cond = nn.Linear(2 * D_MODEL, 32)
        self.goal_head = nn.Linear(48, 2)  # applied per spatial cell as a 1x1 conv

        # Target-conditioned weapon selector
        self.target_query = nn.Linear(2 * D_MODEL, D_MODEL)
        self.target_cond = nn.Linear(3 * D_MODEL + ENTITY_DIM, TARGET_COND_DIM)
        self.weapon_query = nn.Linear(TARGET_COND_DIM, D_MODEL)
        self.weapon_bias = nn.Linear(TARGET_COND_DIM, N_WEAPONS)

        # Target+Weapon-conditioned precision aim head
        self.aim_cond1 = nn.Linear(TARGET_COND_DIM + D_MODEL + WEAPON_DIM + 2, AIM_COND_DIM)
        self.aim_cond2 = nn.Linear(AIM_COND_DIM, AIM_HIDDEN_DIM)
        self.angle_head = nn.Linear(AIM_HIDDEN_DIM, N_ANGLE_BINS)
        self.angle_res_head = nn.Linear(AIM_HIDDEN_DIM, N_ANGLE_BINS)

        # Target+Weapon+Angle-conditioned precision power head
        self.angle_emb = nn.Embedding(N_ANGLE_BINS, EMB_DIM)
        self.power_cond = nn.Linear(AIM_HIDDEN_DIM + EMB_DIM + 2, POWER_COND_DIM)
        self.power_head = nn.Linear(POWER_COND_DIM, N_POWER_BINS)
        self.power_res_head = nn.Linear(POWER_COND_DIM, N_POWER_BINS)

        # Multi-Turn Win-Probability Critic V_theta(s) in [-1, 1]
        self.value_head = nn.Linear(2 * D_MODEL, 1)

    def encode(self, global_feat, local_grid, map_grid, goal_mask, entity_tokens, entity_mask, weapon_feats, weapon_mask):
        B = global_feat.shape[0]
        loc = F.relu(self.local_conv1(local_grid))
        loc = F.relu(self.local_conv2(loc))
        loc = F.relu(self.local_conv3(loc))
        local_tok = F.relu(self.local_fc(loc.flatten(1)))

        m1 = F.relu(self.map_conv1(map_grid))   # [B, 16, 12, 24]
        m2 = F.relu(self.map_conv2(m1))         # [B, 32, 6, 12]
        m3 = F.relu(self.map_conv3(m2))         # [B, 32, 3, 6]
        avg_p = m3.mean(dim=(2, 3))
        max_p = m3.amax(dim=(2, 3))
        map_tok = F.relu(self.map_fc(torch.cat([avg_p, max_p], dim=1)))

        ctx_tok = F.relu(self.ctx_fc2(F.relu(self.ctx_fc1(global_feat))))
        ent_tok = F.relu(self.ent_fc(entity_tokens))
        weap_tok = F.relu(self.weap_fc(weapon_feats))

        seq = torch.cat(
            [ctx_tok.unsqueeze(1), local_tok.unsqueeze(1), map_tok.unsqueeze(1), ent_tok, weap_tok],
            dim=1,
        )
        type_ids = torch.tensor(
            [0, 1, 2] + [3] * MAX_ENTITIES + [4] * N_WEAPONS,
            device=seq.device,
            dtype=torch.long,
        )
        seq = seq + self.token_type_emb(type_ids).unsqueeze(0)

        ones3 = torch.ones((B, 3), device=seq.device, dtype=torch.bool)
        valid_mask = torch.cat([ones3, entity_mask > 0.5, weapon_mask > 0.5], dim=1)

        for blk in self.blocks:
            seq = blk(seq, valid_mask)
        seq = self.final_ln(seq)

        pool_mask = valid_mask[:, 1:].float().unsqueeze(-1)
        pooled = (seq[:, 1:] * pool_mask).sum(dim=1) / pool_mask.sum(dim=1).clamp(min=1.0)
        h = torch.cat([seq[:, 0], pooled], dim=1)
        ent_hidden = seq[:, 3:3 + MAX_ENTITIES]
        weap_hidden = seq[:, 3 + MAX_ENTITIES:3 + MAX_ENTITIES + N_WEAPONS]

        # 2D Spatial Waypoint Decoder (nearest-neighbor 2x upsample matches r>>1, c>>1 in JS!)
        g_cond = F.relu(self.goal_cond(h)).unsqueeze(-1).unsqueeze(-1)  # [B, 32, 1, 1]
        m2_up = F.interpolate(m2, size=(GOAL_H, GOAL_W), mode='nearest')
        m2_fused = F.relu(m2_up + g_cond)                               # [B, 32, 12, 24]
        spatial = torch.cat([m1, m2_fused], dim=1)                      # [B, 48, 12, 24]
        spatial_flat = spatial.permute(0, 2, 3, 1).reshape(B, N_GOAL_CELLS, 48)
        goal_out = self.goal_head(spatial_flat)                         # [B, 288, 2]
        g_invalid = goal_mask <= 0.5
        pre_goal_logits = goal_out[:, :, 0].masked_fill(g_invalid, -1e9)
        ret_goal_logits = goal_out[:, :, 1].masked_fill(g_invalid, -1e9)

        value = torch.tanh(self.value_head(h).squeeze(-1))
        return h, ent_hidden, weap_hidden, pre_goal_logits, ret_goal_logits, value

    def forward(
        self,
        global_feat,
        local_grid,
        map_grid,
        goal_mask,
        entity_tokens,
        entity_mask,
        weapon_feats,
        weapon_mask,
        target_slot,
        weapon_idx,
        angle_bin,
        angle_res_override=None,
    ):
        B = global_feat.shape[0]
        batch_idx = torch.arange(B, device=global_feat.device)
        h, ent_hidden, weap_hidden, pre_goal_logits, ret_goal_logits, value = self.encode(
            global_feat, local_grid, map_grid, goal_mask, entity_tokens, entity_mask, weapon_feats, weapon_mask
        )

        is_enemy = (entity_mask > 0.5) & (entity_tokens[:, :, 7] > 0.5)
        has_enemy = is_enemy.any(dim=1, keepdim=True)
        t_mask = torch.where(has_enemy, is_enemy, entity_mask > 0.5)
        tq = self.target_query(h)
        target_logits = torch.bmm(ent_hidden, tq.unsqueeze(-1)).squeeze(-1) / math.sqrt(D_MODEL)
        target_logits = target_logits.masked_fill(~t_mask, -1e9)

        safe_ts = target_slot.clamp(0, MAX_ENTITIES - 1)
        t_hid = ent_hidden[batch_idx, safe_ts]
        t_raw = entity_tokens[batch_idx, safe_ts]
        ht = self.drop(F.relu(self.target_cond(torch.cat([h, t_hid, t_raw], dim=1))))

        wq = self.weapon_query(ht)
        w_bias = self.weapon_bias(ht)
        weapon_logits = (torch.bmm(weap_hidden, wq.unsqueeze(-1)).squeeze(-1) / math.sqrt(D_MODEL)) + w_bias
        weapon_logits = weapon_logits.masked_fill(weapon_mask <= 0.5, -1e9)

        safe_wp = weapon_idx.clamp(0, N_WEAPONS - 1)
        w_hid = weap_hidden[batch_idx, safe_wp]
        w_raw = weapon_feats[batch_idx, safe_wp]
        aim_in = torch.cat([ht, w_hid, w_raw, global_feat[:, 0:2]], dim=1)
        ha = self.drop(F.relu(self.aim_cond2(F.relu(self.aim_cond1(aim_in)))))
        angle_logits = self.angle_head(ha)
        angle_res_all = torch.tanh(self.angle_res_head(ha)) * 0.5

        safe_ab = angle_bin.clamp(0, N_ANGLE_BINS - 1)
        ar_used = angle_res_override if angle_res_override is not None else angle_res_all[batch_idx, safe_ab]
        bin_w = (2.0 * math.pi) / N_ANGLE_BINS
        approx_ang = -math.pi + (safe_ab.float() + 0.5 + ar_used) * bin_w
        a_emb = self.angle_emb(safe_ab)
        pwr_in = torch.cat([ha, a_emb, torch.cos(approx_ang).unsqueeze(1), torch.sin(approx_ang).unsqueeze(1)], dim=1)
        hp = self.drop(F.relu(self.power_cond(pwr_in)))
        power_logits = self.power_head(hp)
        power_res_all = torch.tanh(self.power_res_head(hp)) * 0.5

        return {
            'pre_goal_logits': pre_goal_logits,
            'ret_goal_logits': ret_goal_logits,
            'target_logits': target_logits,
            'weapon_logits': weapon_logits,
            'angle_logits': angle_logits,
            'angle_res_all': angle_res_all,
            'power_logits': power_logits,
            'power_res_all': power_res_all,
            'value': value,
        }


def export_weights_bin(model: nn.Module, path: str, quantize_int8: bool = True):
    """Exports model state_dict into compact SCRP v4 binary format."""
    sd = model.state_dict()
    chunks = [struct.pack('<IIII', MAGIC, VERSION, len(sd), 0)]

    total_params = 0
    for name, tensor in sd.items():
        arr = tensor.detach().cpu().contiguous().numpy().astype(np.float32)
        total_params += arr.size
        name_bytes = name.encode('ascii')
        name_pad = (4 - ((2 + len(name_bytes)) % 4)) % 4
        chunks.append(struct.pack('<H', len(name_bytes)) + name_bytes + (b'\x00' * name_pad))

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
    """Loads SCRP v4 binary weights (fp32 or int8) back into a `ScrapsPolicyNet`."""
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
