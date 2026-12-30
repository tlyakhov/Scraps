"""
Two-Stage Training Orchestrator for the Scraps Micro-Transformer AI Policy (SCRP v2):
  Stage 1: Parallel JSC Exact-Physics Oracle Distillation (supervised pre-training
           with smooth-neighbor angle/power targets + high-precision continuous residuals)
  Stage 2: Parallel JSC Self-Play PPO + Historical League + KL-anchor refinement
  Export : Quantized int8 SCRP v2 binary (`assets/ai/scraps_policy_v1.bin`)

Usage:
  tools/train_ai/.venv/bin/python tools/train_ai/train.py \
      --oracle-matches 540 --bc-epochs 55 --ppo-iters 16 --ppo-matches 64 --workers 6
"""

import argparse
import base64
import json
import os
import subprocess
import time
from concurrent.futures import ThreadPoolExecutor
import numpy as np
import torch
import torch.nn.functional as F

from model import (
    ScrapsPolicyNet,
    export_weights_bin,
    load_weights_bin,
    GLOBAL_DIM, LOCAL_C, LOCAL_H, LOCAL_W,
    GLOBAL_MAP_C, GLOBAL_MAP_H, GLOBAL_MAP_W,
    MAX_ENTITIES, ENTITY_DIM, N_WEAPONS, WEAPON_DIM,
    N_ANGLE_BINS, N_POWER_BINS,
)

JSC = '/System/Library/Frameworks/JavaScriptCore.framework/Versions/A/Helpers/jsc'
OBS_FLOATS = (
    GLOBAL_DIM
    + LOCAL_C * LOCAL_H * LOCAL_W
    + GLOBAL_MAP_C * GLOBAL_MAP_H * GLOBAL_MAP_W
    + MAX_ENTITIES * ENTITY_DIM
    + MAX_ENTITIES
    + N_WEAPONS * WEAPON_DIM
    + N_WEAPONS
)


def unpack_obs_batch(b64_list):
    n = len(b64_list)
    flat = np.empty((n, OBS_FLOATS), dtype=np.float32)
    for i, s in enumerate(b64_list):
        flat[i] = np.frombuffer(base64.b64decode(s), dtype=np.float32)
    off = 0
    gf = flat[:, off:off + GLOBAL_DIM]; off += GLOBAL_DIM
    l_sz = LOCAL_C * LOCAL_H * LOCAL_W
    lg = flat[:, off:off + l_sz].reshape(n, LOCAL_C, LOCAL_H, LOCAL_W); off += l_sz
    g_sz = GLOBAL_MAP_C * GLOBAL_MAP_H * GLOBAL_MAP_W
    gg = flat[:, off:off + g_sz].reshape(n, GLOBAL_MAP_C, GLOBAL_MAP_H, GLOBAL_MAP_W); off += g_sz
    e_sz = MAX_ENTITIES * ENTITY_DIM
    et = flat[:, off:off + e_sz].reshape(n, MAX_ENTITIES, ENTITY_DIM); off += e_sz
    em = flat[:, off:off + MAX_ENTITIES]; off += MAX_ENTITIES
    w_sz = N_WEAPONS * WEAPON_DIM
    wf = flat[:, off:off + w_sz].reshape(n, N_WEAPONS, WEAPON_DIM); off += w_sz
    wm = flat[:, off:off + N_WEAPONS]
    return gf, lg, gg, et, em, wf, wm


def run_oracle_worker(worker_id, matches_per_worker, base_seed):
    cmd = [JSC, '-m', 'tools/train_ai/harvest_oracle.mjs', '--', str(worker_id), str(matches_per_worker), str(base_seed)]
    out = subprocess.check_output(cmd, text=True)
    recs = []
    meta = None
    for line in out.splitlines():
        line = line.strip()
        if not line.startswith('{'):
            continue
        obj = json.loads(line)
        if obj.get('_meta'):
            meta = obj
        else:
            recs.append(obj)
    return recs, meta


def harvest_oracle_dataset(total_matches, workers, base_seed, cache_path):
    t0 = time.time()
    per_w = max(1, (total_matches + workers - 1) // workers)
    all_recs = []
    dmg_sum = self_sum = 0.0
    m_sum = 0
    with ThreadPoolExecutor(max_workers=workers) as ex:
        futs = [ex.submit(run_oracle_worker, w, per_w, base_seed) for w in range(workers)]
        for f in futs:
            recs, meta = f.result()
            all_recs.extend(recs)
            if meta:
                dmg_sum += meta['avgOracleDmgA'] * meta['matches']
                self_sum += meta['avgOracleSelfA'] * meta['matches']
                m_sum += meta['matches']

    print(
        f'[ORACLE] Harvested {len(all_recs):,} exact-physics steps from {m_sum} matches '
        f'(oracle avg dmg={dmg_sum/max(1,m_sum):.0f}, self={self_sum/max(1,m_sum):.1f}) in {time.time()-t0:.1f}s'
    )
    b64s = [r['obs'] for r in all_recs]
    gf, lg, gg, et, em, wf, wm = unpack_obs_batch(b64s)

    data = {
        'gf': gf, 'lg': lg, 'gg': gg, 'et': et, 'em': em, 'wf': wf, 'wm': wm,
        'move': np.array([r['move'] for r in all_recs], dtype=np.int64),
        'target_slot': np.array([r['targetSlot'] for r in all_recs], dtype=np.int64),
        'weapon': np.array([r['weapon'] for r in all_recs], dtype=np.int64),
        'angle_bin': np.array([r['angleBin'] for r in all_recs], dtype=np.int64),
        'angle_res': np.array([r['angleRes'] for r in all_recs], dtype=np.float32),
        'power_bin': np.array([r['powerBin'] for r in all_recs], dtype=np.int64),
        'power_res': np.array([r['powerRes'] for r in all_recs], dtype=np.float32),
        'retreat': np.array([r['retreat'] for r in all_recs], dtype=np.int64),
        'val': np.array([r['val'] for r in all_recs], dtype=np.float32),
    }
    os.makedirs(os.path.dirname(cache_path), exist_ok=True)
    np.savez_compressed(cache_path, **data)
    return data


def smooth_circular_ce(logits, targets, n_bins, neighbor_w=0.075):
    """Circular label-smoothed cross-entropy so adjacent +-1 angle bins share gradient."""
    log_p = F.log_softmax(logits, dim=-1)
    n_prev = (targets - 1) % n_bins
    n_next = (targets + 1) % n_bins
    loss_c = -log_p.gather(1, targets.unsqueeze(1)).squeeze(1)
    loss_l = -log_p.gather(1, n_prev.unsqueeze(1)).squeeze(1)
    loss_r = -log_p.gather(1, n_next.unsqueeze(1)).squeeze(1)
    return ((1.0 - 2.0 * neighbor_w) * loss_c + neighbor_w * (loss_l + loss_r)).mean()


def smooth_linear_ce(logits, targets, n_bins, neighbor_w=0.075):
    """Linear neighbor-smoothed cross-entropy for ordered power bins."""
    log_p = F.log_softmax(logits, dim=-1)
    n_prev = (targets - 1).clamp(min=0)
    n_next = (targets + 1).clamp(max=n_bins - 1)
    loss_c = -log_p.gather(1, targets.unsqueeze(1)).squeeze(1)
    loss_l = -log_p.gather(1, n_prev.unsqueeze(1)).squeeze(1)
    loss_r = -log_p.gather(1, n_next.unsqueeze(1)).squeeze(1)
    return ((1.0 - 2.0 * neighbor_w) * loss_c + neighbor_w * (loss_l + loss_r)).mean()


def train_supervised(model, data, epochs=42, batch_size=256, lr=2.4e-3):
    N = data['gf'].shape[0]
    perm_all = torch.randperm(N)
    n_val = max(256, int(N * 0.10))
    val_idx = perm_all[:n_val]
    tr_idx = perm_all[n_val:]
    n_tr = len(tr_idx)

    opt = torch.optim.AdamW(model.parameters(), lr=lr, weight_decay=3e-4)
    sched = torch.optim.lr_scheduler.CosineAnnealingLR(opt, T_max=epochs, eta_min=1.2e-4)

    T = {k: torch.from_numpy(v) for k, v in data.items()}
    best_val_score = -1e9
    best_state = {k: v.detach().clone() for k, v in model.state_dict().items()}
    t0 = time.time()

    for ep in range(1, epochs + 1):
        model.train()
        perm = tr_idx[torch.randperm(n_tr)]
        tot_loss = 0.0
        n_batches = 0

        for start in range(0, n_tr, batch_size):
            idx = perm[start:start + batch_size]
            gf = T['gf'][idx]; lg = T['lg'][idx]; gg = T['gg'][idx]
            et = T['et'][idx]; em = T['em'][idx]
            wf = T['wf'][idx]; wm = T['wm'][idx]
            mv = T['move'][idx]; ts = T['target_slot'][idx]; wp = T['weapon'][idx]
            ab = T['angle_bin'][idx]; ar = T['angle_res'][idx]
            pb = T['power_bin'][idx]; pr = T['power_res'][idx]
            rt = T['retreat'][idx]; val = T['val'][idx]

            safe_ts = ts.clamp(min=0)
            safe_wp = wp.clamp(min=0)
            safe_ab = ab.clamp(min=0)
            out = model(gf, lg, gg, et, em, wf, wm, safe_ts, safe_wp, safe_ab, angle_res_override=ar)

            loss = torch.tensor(0.0)
            mv_m = mv >= 0
            if mv_m.any():
                loss = loss + 1.0 * F.cross_entropy(out['move_logits'][mv_m], mv[mv_m])

            ts_m = ts >= 0
            if ts_m.any():
                loss = loss + 1.2 * F.cross_entropy(out['target_logits'][ts_m], ts[ts_m])

            wp_m = wp >= 0
            if wp_m.any():
                loss = loss + 1.4 * F.cross_entropy(out['weapon_logits'][wp_m], wp[wp_m])
                loss = loss + 2.2 * smooth_circular_ce(out['angle_logits'][wp_m], ab[wp_m], N_ANGLE_BINS, 0.075)
                loss = loss + 1.8 * smooth_linear_ce(out['power_logits'][wp_m], pb[wp_m], N_POWER_BINS, 0.075)

                pred_ar = out['angle_res_all'][wp_m].gather(1, ab[wp_m].unsqueeze(1)).squeeze(1)
                pred_pr = out['power_res_all'][wp_m].gather(1, pb[wp_m].unsqueeze(1)).squeeze(1)
                loss = loss + 4.5 * F.smooth_l1_loss(pred_ar, ar[wp_m])
                loss = loss + 4.0 * F.smooth_l1_loss(pred_pr, pr[wp_m])

                ab_prev = (ab[wp_m] - 1) % N_ANGLE_BINS
                ab_next = (ab[wp_m] + 1) % N_ANGLE_BINS
                pred_ar_prev = out['angle_res_all'][wp_m].gather(1, ab_prev.unsqueeze(1)).squeeze(1)
                pred_ar_next = out['angle_res_all'][wp_m].gather(1, ab_next.unsqueeze(1)).squeeze(1)
                loss = loss + 0.6 * F.smooth_l1_loss(pred_ar_prev, torch.full_like(pred_ar_prev, 0.48))
                loss = loss + 0.6 * F.smooth_l1_loss(pred_ar_next, torch.full_like(pred_ar_next, -0.48))

            rt_m = rt >= 0
            if rt_m.any():
                loss = loss + 1.2 * F.cross_entropy(out['retreat_logits'][rt_m], rt[rt_m])

            loss = loss + 0.35 * F.mse_loss(out['value'], val)

            opt.zero_grad()
            loss.backward()
            torch.nn.utils.clip_grad_norm_(model.parameters(), 1.5)
            opt.step()

            tot_loss += float(loss.item())
            n_batches += 1

        sched.step()

        # Held-out validation evaluation for early-stopping (zero overfitting!)
        if ep == 1 or ep % 3 == 0 or ep == epochs:
            model.eval()
            with torch.no_grad():
                v_gf = T['gf'][val_idx]; v_lg = T['lg'][val_idx]; v_gg = T['gg'][val_idx]
                v_et = T['et'][val_idx]; v_em = T['em'][val_idx]
                v_wf = T['wf'][val_idx]; v_wm = T['wm'][val_idx]
                v_mv = T['move'][val_idx]; v_ts = T['target_slot'][val_idx]; v_wp = T['weapon'][val_idx]
                v_ab = T['angle_bin'][val_idx]; v_pb = T['power_bin'][val_idx]; v_rt = T['retreat'][val_idx]
                v_out = model(
                    v_gf, v_lg, v_gg, v_et, v_em, v_wf, v_wm,
                    v_ts.clamp(min=0), v_wp.clamp(min=0), v_ab.clamp(min=0)
                )
                wp_m = v_wp >= 0
                mv_m = v_mv >= 0
                rt_m = v_rt >= 0
                v_tgt = float((v_out['target_logits'][wp_m].argmax(1) == v_ts[wp_m]).float().mean()) * 100.0
                v_weap = float((v_out['weapon_logits'][wp_m].argmax(1) == v_wp[wp_m]).float().mean()) * 100.0
                a_diff = torch.minimum((v_out['angle_logits'][wp_m].argmax(1) - v_ab[wp_m]).abs(), N_ANGLE_BINS - (v_out['angle_logits'][wp_m].argmax(1) - v_ab[wp_m]).abs())
                v_ang = float((a_diff <= 1).float().mean()) * 100.0
                v_pwr = float(((v_out['power_logits'][wp_m].argmax(1) - v_pb[wp_m]).abs() <= 1).float().mean()) * 100.0
                v_mov = float((v_out['move_logits'][mv_m].argmax(1) == v_mv[mv_m]).float().mean()) * 100.0 if mv_m.any() else 0.0
                v_ret = float((v_out['retreat_logits'][rt_m].argmax(1) == v_rt[rt_m]).float().mean()) * 100.0 if rt_m.any() else 0.0
                v_score = 0.25 * v_weap + 0.30 * v_ang + 0.25 * v_pwr + 0.10 * v_mov + 0.10 * v_ret
                if v_score > best_val_score:
                    best_val_score = v_score
                    best_state = {k: v.detach().clone() for k, v in model.state_dict().items()}
            print(
                f'[DISTILL] Ep {ep:02d}/{epochs} | loss={tot_loss/n_batches:.3f} | '
                f'VAL tgt={v_tgt:.1f}% weap={v_weap:.1f}% ang(±5°)={v_ang:.1f}% pwr(±3%)={v_pwr:.1f}% '
                f'mov={v_mov:.1f}% ret={v_ret:.1f}% | {time.time()-t0:.1f}s'
            )

    model.load_state_dict(best_state)
    print(f'[DISTILL] Restored best validation checkpoint (val_score={best_val_score:.2f})')


def run_ppo_worker(worker_id, matches_per_worker, base_seed, policy_bin, opp_arg, temp, eval_only=False):
    cmd = [
        JSC, '-m', 'tools/train_ai/rollout_ppo.mjs', '--',
        str(worker_id), str(matches_per_worker), str(base_seed),
        policy_bin, opp_arg, str(temp), '1' if eval_only else '0',
    ]
    out = subprocess.check_output(cmd, text=True)
    trajs = []
    summary = None
    for line in out.splitlines():
        line = line.strip()
        if not line.startswith('{'):
            continue
        obj = json.loads(line)
        if obj.get('type') == 'traj':
            trajs.append(obj['steps'])
        elif obj.get('type') == 'summary':
            summary = obj
    return trajs, summary


def evaluate_policy(policy_bin, opp_bin, matches, workers, seed):
    per_w = max(1, (matches + workers - 1) // workers)
    winsA = winsB = draws = timeouts = stalls = 0
    dmgA = selfA = 0.0
    tot_m = 0
    with ThreadPoolExecutor(max_workers=workers) as ex:
        futs = [ex.submit(run_ppo_worker, w, per_w, seed, policy_bin, opp_bin, 0.05, True) for w in range(workers)]
        for f in futs:
            _, s = f.result()
            if not s:
                continue
            winsA += s['winsA']; winsB += s['winsB']; draws += s['draws']
            timeouts += s['timeouts']; stalls += s['stalls']
            dmgA += s['avgEnemyDmgA'] * s['numMatches']
            selfA += s['avgSelfDmgA'] * s['numMatches']
            tot_m += s['numMatches']
    wr = 100.0 * winsA / max(1, winsA + winsB)
    return {
        'winsA': winsA, 'winsB': winsB, 'draws': draws, 'winRate': wr,
        'avgEnemyDmg': dmgA / max(1, tot_m), 'avgSelfDmg': selfA / max(1, tot_m),
        'timeouts': timeouts, 'stalls': stalls,
    }


def train_ppo(model, ref_model, baseline_bin, out_dir, iters=12, matches_per_iter=60, workers=6,
              gamma=0.96, gae_lambda=0.94, clip_eps=0.16, kl_coef=0.05, lr=1.8e-4):
    os.makedirs(out_dir, exist_ok=True)
    opt = torch.optim.AdamW(model.parameters(), lr=lr, weight_decay=1e-4)
    league = [baseline_bin] if baseline_bin else []

    best_score = -1e9
    best_state = {k: v.detach().clone() for k, v in model.state_dict().items()}

    for it in range(1, iters + 1):
        t0 = time.time()
        cur_bin = os.path.join(out_dir, f'policy_v2_iter_{it}.bin')
        export_weights_bin(model, cur_bin, quantize_int8=True)
        if it == 1 or it % 3 == 0:
            league.append(cur_bin)

        per_w = max(1, (matches_per_iter + workers - 1) // workers)
        trajs = []
        roll_dmg = roll_self = 0.0
        roll_m = 0
        with ThreadPoolExecutor(max_workers=workers) as ex:
            futs = []
            for w in range(workers):
                opp = 'self' if (w % 2 == 0 or not league) else league[(it + w) % len(league)]
                futs.append(ex.submit(run_ppo_worker, w, per_w, 52000 + it * 733, cur_bin, opp, 0.32, False))
            for f in futs:
                tr, s = f.result()
                trajs.extend(tr)
                if s:
                    roll_dmg += s['avgEnemyDmgA'] * s['numMatches']
                    roll_self += s['avgSelfDmgA'] * s['numMatches']
                    roll_m += s['numMatches']

        b64s, moves, tslots, weapons, abins, pbins, old_lps, advs, rets = [], [], [], [], [], [], [], [], []
        for steps in trajs:
            t_len = len(steps)
            if t_len == 0:
                continue
            r = np.array([s['reward'] for s in steps], dtype=np.float32)
            v = np.array([s['value'] for s in steps], dtype=np.float32)
            adv = np.zeros(t_len, dtype=np.float32)
            last_gae = 0.0
            for t in reversed(range(t_len)):
                next_v = v[t + 1] if t + 1 < t_len else 0.0
                delta = r[t] + gamma * next_v - v[t]
                last_gae = delta + gamma * gae_lambda * last_gae
                adv[t] = last_gae
            ret = adv + v
            for t, s in enumerate(steps):
                b64s.append(s['obs'])
                moves.append(s['move'])
                tslots.append(s['targetSlot'])
                weapons.append(s['weapon'])
                abins.append(s['angleBin'])
                pbins.append(s['powerBin'])
                old_lps.append(s['logProb'])
                advs.append(adv[t])
                rets.append(ret[t])

        n_steps = len(b64s)
        if n_steps < 64:
            continue
        gf, lg, gg, et, em, wf, wm = unpack_obs_batch(b64s)
        t_gf = torch.from_numpy(gf); t_lg = torch.from_numpy(lg); t_gg = torch.from_numpy(gg)
        t_et = torch.from_numpy(et); t_em = torch.from_numpy(em)
        t_wf = torch.from_numpy(wf); t_wm = torch.from_numpy(wm)
        t_mv = torch.tensor(moves, dtype=torch.long)
        t_ts = torch.tensor(tslots, dtype=torch.long)
        t_wp = torch.tensor(weapons, dtype=torch.long)
        t_ab = torch.tensor(abins, dtype=torch.long)
        t_pb = torch.tensor(pbins, dtype=torch.long)
        t_old_lp = torch.tensor(old_lps, dtype=torch.float32)
        t_adv = torch.tensor(advs, dtype=torch.float32)
        t_adv = (t_adv - t_adv.mean()) / (t_adv.std() + 1e-6)
        t_ret = torch.tensor(rets, dtype=torch.float32)

        ref_t_p = ref_w_p = ref_a_p = ref_p_p = None
        if ref_model is not None and kl_coef > 0:
            with torch.no_grad():
                ref_out = ref_model(t_gf, t_lg, t_gg, t_et, t_em, t_wf, t_wm, t_ts, t_wp, t_ab)
                ref_t_p = F.softmax(ref_out['target_logits'], dim=-1)
                ref_w_p = F.softmax(ref_out['weapon_logits'], dim=-1)
                ref_a_p = F.softmax(ref_out['angle_logits'], dim=-1)
                ref_p_p = F.softmax(ref_out['power_logits'], dim=-1)

        model.train()
        batch_size = 256
        for _ in range(3):
            perm = torch.randperm(n_steps)
            for s0 in range(0, n_steps, batch_size):
                idx = perm[s0:s0 + batch_size]
                out = model(
                    t_gf[idx], t_lg[idx], t_gg[idx], t_et[idx], t_em[idx],
                    t_wf[idx], t_wm[idx], t_ts[idx], t_wp[idx], t_ab[idx]
                )

                lp_mv = F.log_softmax(out['move_logits'], dim=-1).gather(1, t_mv[idx].unsqueeze(1)).squeeze(1)
                lp_ts = F.log_softmax(out['target_logits'], dim=-1).gather(1, t_ts[idx].unsqueeze(1)).squeeze(1)
                lp_wp = F.log_softmax(out['weapon_logits'], dim=-1).gather(1, t_wp[idx].unsqueeze(1)).squeeze(1)
                lp_ab = F.log_softmax(out['angle_logits'], dim=-1).gather(1, t_ab[idx].unsqueeze(1)).squeeze(1)
                lp_pb = F.log_softmax(out['power_logits'], dim=-1).gather(1, t_pb[idx].unsqueeze(1)).squeeze(1)
                new_lp = lp_mv + lp_ts + lp_wp + lp_ab + lp_pb

                ratio = torch.exp((new_lp - t_old_lp[idx]).clamp(-4.0, 4.0))
                surr1 = ratio * t_adv[idx]
                surr2 = torch.clamp(ratio, 1.0 - clip_eps, 1.0 + clip_eps) * t_adv[idx]
                policy_loss = -torch.minimum(surr1, surr2).mean()
                value_loss = 0.5 * F.mse_loss(out['value'], t_ret[idx])

                ent = -(F.softmax(out['weapon_logits'], dim=-1) * F.log_softmax(out['weapon_logits'], dim=-1)).sum(-1).mean()
                loss = policy_loss + 0.5 * value_loss - 0.005 * ent

                if ref_w_p is not None:
                    kl = (
                        F.kl_div(F.log_softmax(out['target_logits'], dim=-1), ref_t_p[idx], reduction='batchmean')
                        + F.kl_div(F.log_softmax(out['weapon_logits'], dim=-1), ref_w_p[idx], reduction='batchmean')
                        + F.kl_div(F.log_softmax(out['angle_logits'], dim=-1), ref_a_p[idx], reduction='batchmean')
                        + F.kl_div(F.log_softmax(out['power_logits'], dim=-1), ref_p_p[idx], reduction='batchmean')
                    )
                    loss = loss + kl_coef * kl

                opt.zero_grad()
                loss.backward()
                torch.nn.utils.clip_grad_norm_(model.parameters(), 1.0)
                opt.step()

        eval_str = ''
        if baseline_bin and (it % 2 == 0 or it == iters):
            tmp_eval = os.path.join(out_dir, 'eval_v2_tmp.bin')
            export_weights_bin(model, tmp_eval, quantize_int8=True)
            ev = evaluate_policy(tmp_eval, baseline_bin, matches=18, workers=workers, seed=77001)
            score = ev['winRate'] + 0.25 * ev['avgEnemyDmg'] - 0.6 * ev['avgSelfDmg']
            if score > best_score:
                best_score = score
                best_state = {k: v.detach().clone() for k, v in model.state_dict().items()}
            eval_str = (
                f" | vsBase: {ev['winsA']}W-{ev['winsB']}L-{ev['draws']}D ({ev['winRate']:.0f}%) "
                f"dmg={ev['avgEnemyDmg']:.0f} self={ev['avgSelfDmg']:.1f}"
            )

        print(
            f"[PPO] Iter {it:02d}/{iters} | steps={n_steps:4d} | selfPlay dmg={roll_dmg/max(1,roll_m):.0f} "
            f"self={roll_self/max(1,roll_m):.1f}{eval_str} | {time.time()-t0:.1f}s"
        )

    model.load_state_dict(best_state)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--oracle-matches', type=int, default=540)
    ap.add_argument('--bc-epochs', type=int, default=55)
    ap.add_argument('--ppo-iters', type=int, default=12)
    ap.add_argument('--ppo-matches', type=int, default=60)
    ap.add_argument('--workers', type=int, default=6)
    ap.add_argument('--reuse-oracle', action='store_true')
    ap.add_argument('--init-weights', type=str, default='')
    ap.add_argument('--out', type=str, default='assets/ai/scraps_policy_v1.bin')
    args = ap.parse_args()

    torch.manual_seed(2026)
    np.random.seed(2026)

    model = ScrapsPolicyNet()
    os.makedirs('tools/train_ai/runs', exist_ok=True)
    baseline_bin = 'tools/train_ai/runs/baseline_v2.bin'

    if args.init_weights and os.path.exists(args.init_weights):
        load_weights_bin(model, args.init_weights)
        print(f'[INIT] Loaded existing SCRP v2 weights from {args.init_weights}')
    else:
        cache_path = 'tools/train_ai/data/oracle_v3_dataset.npz'
        if args.reuse_oracle and os.path.exists(cache_path):
            print(f'[ORACLE] Loading cached dataset from {cache_path}')
            loaded = np.load(cache_path)
            data = {k: loaded[k] for k in loaded.files}
        else:
            data = harvest_oracle_dataset(args.oracle_matches, args.workers, base_seed=15001, cache_path=cache_path)
        train_supervised(model, data, epochs=args.bc_epochs)

    export_weights_bin(model, baseline_bin, quantize_int8=True)
    ev0 = evaluate_policy(baseline_bin, 'self', matches=18, workers=args.workers, seed=75001)
    print(f"[DISTILL Self-Play Check] dmg={ev0['avgEnemyDmg']:.0f} self={ev0['avgSelfDmg']:.1f} timeouts={ev0['timeouts']} stalls={ev0['stalls']}")

    ref_model = ScrapsPolicyNet()
    ref_model.load_state_dict({k: v.detach().clone() for k, v in model.state_dict().items()})
    ref_model.eval()

    if args.ppo_iters > 0:
        train_ppo(
            model,
            ref_model,
            baseline_bin,
            'tools/train_ai/runs',
            iters=args.ppo_iters,
            matches_per_iter=args.ppo_matches,
            workers=args.workers,
        )

    os.makedirs(os.path.dirname(args.out), exist_ok=True)
    n_params, sz = export_weights_bin(model, args.out, quantize_int8=True)
    ev_final = evaluate_policy(args.out, baseline_bin, matches=24, workers=args.workers, seed=81001)
    print(f'\n[FINAL] Exported {args.out} ({n_params:,} params, {sz/1024:.1f} KB int8)')
    print(
        f"[FINAL Eval] vs Distill Baseline: {ev_final['winsA']}W-{ev_final['winsB']}L-{ev_final['draws']}D "
        f"({ev_final['winRate']:.0f}%) dmg={ev_final['avgEnemyDmg']:.0f} self={ev_final['avgSelfDmg']:.1f} "
        f"timeouts={ev_final['timeouts']} stalls={ev_final['stalls']}"
    )


if __name__ == '__main__':
    main()
