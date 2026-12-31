"""
Two-Stage Training Orchestrator for SCRP v4 (Option A — Value-Guided Spatial Policy):
  Stage 1: Fast Physics Ballistic Bootstrap + Hindsight Spatial Goals & Value Critic
  Stage 2: Extended Pure Self-Play PPO + Post-Retreat Value Critic Training on
           win/loss outcomes (including randomized-HP endgames & underground caverns)
  Export : Quantized int8 SCRP v4 binary (`assets/ai/scraps_policy_v1.bin`, ~230 KB)

Usage:
  tools/train_ai/.venv/bin/python -u tools/train_ai/train.py \
      --bootstrap-matches 720 --bc-epochs 36 --ppo-iters 32 --ppo-matches 60 --workers 6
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
    MAP_C, MAP_H, MAP_W, N_GOAL_CELLS,
    MAX_ENTITIES, ENTITY_DIM, N_WEAPONS, WEAPON_DIM,
    N_ANGLE_BINS, N_POWER_BINS,
)

JSC = '/System/Library/Frameworks/JavaScriptCore.framework/Versions/A/Helpers/jsc'
OBS_FLOATS = (
    GLOBAL_DIM
    + LOCAL_C * LOCAL_H * LOCAL_W
    + MAP_C * MAP_H * MAP_W
    + N_GOAL_CELLS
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
    m_sz = MAP_C * MAP_H * MAP_W
    mg = flat[:, off:off + m_sz].reshape(n, MAP_C, MAP_H, MAP_W); off += m_sz
    gm = flat[:, off:off + N_GOAL_CELLS]; off += N_GOAL_CELLS
    e_sz = MAX_ENTITIES * ENTITY_DIM
    et = flat[:, off:off + e_sz].reshape(n, MAX_ENTITIES, ENTITY_DIM); off += e_sz
    em = flat[:, off:off + MAX_ENTITIES]; off += MAX_ENTITIES
    w_sz = N_WEAPONS * WEAPON_DIM
    wf = flat[:, off:off + w_sz].reshape(n, N_WEAPONS, WEAPON_DIM); off += w_sz
    wm = flat[:, off:off + N_WEAPONS]
    return gf, lg, mg, gm, et, em, wf, wm


def run_bootstrap_worker(worker_id, matches_per_worker, base_seed):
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


def harvest_bootstrap_dataset(total_matches, workers, base_seed, cache_path):
    t0 = time.time()
    per_w = max(1, (total_matches + workers - 1) // workers)
    all_recs = []
    dmg_sum = m_sum = 0.0
    with ThreadPoolExecutor(max_workers=workers) as ex:
        futs = [ex.submit(run_bootstrap_worker, w, per_w, base_seed) for w in range(workers)]
        for f in futs:
            recs, meta = f.result()
            all_recs.extend(recs)
            if meta:
                dmg_sum += meta['avgDmgA'] * meta['matches']
                m_sum += meta['matches']

    print(f'[BOOTSTRAP] Harvested {len(all_recs):,} steps from {int(m_sum)} matches (avg dmg={dmg_sum/max(1,m_sum):.0f}) in {time.time()-t0:.1f}s')
    b64s = [r['obs'] for r in all_recs]
    gf, lg, mg, gm, et, em, wf, wm = unpack_obs_batch(b64s)

    data = {
        'gf': gf, 'lg': lg, 'mg': mg, 'gm': gm, 'et': et, 'em': em, 'wf': wf, 'wm': wm,
        'pre_goal': np.array([r['preGoalCell'] for r in all_recs], dtype=np.int64),
        'ret_goal': np.array([r['retGoalCell'] for r in all_recs], dtype=np.int64),
        'target_slot': np.array([r['targetSlot'] for r in all_recs], dtype=np.int64),
        'weapon': np.array([r['weapon'] for r in all_recs], dtype=np.int64),
        'angle_bin': np.array([r['angleBin'] for r in all_recs], dtype=np.int64),
        'angle_res': np.array([r['angleRes'] for r in all_recs], dtype=np.float32),
        'power_bin': np.array([r['powerBin'] for r in all_recs], dtype=np.int64),
        'power_res': np.array([r['powerRes'] for r in all_recs], dtype=np.float32),
        'val': np.array([r['val'] for r in all_recs], dtype=np.float32),
    }
    os.makedirs(os.path.dirname(cache_path), exist_ok=True)
    np.savez_compressed(cache_path, **data)
    return data


def smooth_circular_ce(logits, targets, n_bins, neighbor_w=0.075):
    log_p = F.log_softmax(logits, dim=-1)
    n_prev = (targets - 1) % n_bins
    n_next = (targets + 1) % n_bins
    return (
        (1.0 - 2.0 * neighbor_w) * (-log_p.gather(1, targets.unsqueeze(1)).squeeze(1))
        + neighbor_w * (-log_p.gather(1, n_prev.unsqueeze(1)).squeeze(1) - log_p.gather(1, n_next.unsqueeze(1)).squeeze(1))
    ).mean()


def smooth_linear_ce(logits, targets, n_bins, neighbor_w=0.075):
    log_p = F.log_softmax(logits, dim=-1)
    n_prev = (targets - 1).clamp(min=0)
    n_next = (targets + 1).clamp(max=n_bins - 1)
    return (
        (1.0 - 2.0 * neighbor_w) * (-log_p.gather(1, targets.unsqueeze(1)).squeeze(1))
        + neighbor_w * (-log_p.gather(1, n_prev.unsqueeze(1)).squeeze(1) - log_p.gather(1, n_next.unsqueeze(1)).squeeze(1))
    ).mean()


def train_bootstrap(model, data, epochs=36, batch_size=256, lr=2.4e-3):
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
            gf = T['gf'][idx]; lg = T['lg'][idx]; mg = T['mg'][idx]; gm = T['gm'][idx]
            et = T['et'][idx]; em = T['em'][idx]; wf = T['wf'][idx]; wm = T['wm'][idx]
            pg = T['pre_goal'][idx]; rg = T['ret_goal'][idx]
            ts = T['target_slot'][idx]; wp = T['weapon'][idx]
            ab = T['angle_bin'][idx]; ar = T['angle_res'][idx]
            pb = T['power_bin'][idx]; pr = T['power_res'][idx]
            val = T['val'][idx]

            out = model(
                gf, lg, mg, gm, et, em, wf, wm,
                ts.clamp(min=0), wp.clamp(min=0), ab.clamp(min=0), angle_res_override=ar
            )

            loss = 0.8 * F.mse_loss(out['value'], val)
            pg_m = pg >= 0
            if pg_m.any():
                loss = loss + 0.75 * F.cross_entropy(out['pre_goal_logits'][pg_m], pg[pg_m])
            rg_m = rg >= 0
            if rg_m.any():
                loss = loss + 0.75 * F.cross_entropy(out['ret_goal_logits'][rg_m], rg[rg_m])

            ts_m = ts >= 0
            if ts_m.any():
                loss = loss + 1.1 * F.cross_entropy(out['target_logits'][ts_m], ts[ts_m])

            wp_m = wp >= 0
            if wp_m.any():
                loss = loss + 1.3 * F.cross_entropy(out['weapon_logits'][wp_m], wp[wp_m])
                loss = loss + 2.0 * smooth_circular_ce(out['angle_logits'][wp_m], ab[wp_m], N_ANGLE_BINS, 0.075)
                loss = loss + 1.7 * smooth_linear_ce(out['power_logits'][wp_m], pb[wp_m], N_POWER_BINS, 0.075)
                pred_ar = out['angle_res_all'][wp_m].gather(1, ab[wp_m].unsqueeze(1)).squeeze(1)
                pred_pr = out['power_res_all'][wp_m].gather(1, pb[wp_m].unsqueeze(1)).squeeze(1)
                loss = loss + 4.2 * F.smooth_l1_loss(pred_ar, ar[wp_m])
                loss = loss + 3.8 * F.smooth_l1_loss(pred_pr, pr[wp_m])

            opt.zero_grad()
            loss.backward()
            torch.nn.utils.clip_grad_norm_(model.parameters(), 1.5)
            opt.step()
            tot_loss += float(loss.item())
            n_batches += 1

        sched.step()

        if ep == 1 or ep % 4 == 0 or ep == epochs:
            model.eval()
            with torch.no_grad():
                v_out = model(
                    T['gf'][val_idx], T['lg'][val_idx], T['mg'][val_idx], T['gm'][val_idx],
                    T['et'][val_idx], T['em'][val_idx], T['wf'][val_idx], T['wm'][val_idx],
                    T['target_slot'][val_idx].clamp(min=0), T['weapon'][val_idx].clamp(min=0), T['angle_bin'][val_idx].clamp(min=0),
                )
                wp_m = T['weapon'][val_idx] >= 0
                v_weap = float((v_out['weapon_logits'][wp_m].argmax(1) == T['weapon'][val_idx][wp_m]).float().mean()) * 100.0
                a_diff = torch.minimum(
                    (v_out['angle_logits'][wp_m].argmax(1) - T['angle_bin'][val_idx][wp_m]).abs(),
                    N_ANGLE_BINS - (v_out['angle_logits'][wp_m].argmax(1) - T['angle_bin'][val_idx][wp_m]).abs(),
                )
                v_ang = float((a_diff <= 1).float().mean()) * 100.0
                v_pwr = float(((v_out['power_logits'][wp_m].argmax(1) - T['power_bin'][val_idx][wp_m]).abs() <= 1).float().mean()) * 100.0
                v_mse = float(F.mse_loss(v_out['value'], T['val'][val_idx]))
                v_score = 0.30 * v_weap + 0.35 * v_ang + 0.25 * v_pwr - 25.0 * v_mse
                if v_score > best_val_score:
                    best_val_score = v_score
                    best_state = {k: v.detach().clone() for k, v in model.state_dict().items()}
            print(
                f'[BOOT] Ep {ep:02d}/{epochs} | loss={tot_loss/n_batches:.3f} | '
                f'VAL weap={v_weap:.1f}% ang(±5°)={v_ang:.1f}% pwr(±3%)={v_pwr:.1f}% val_mse={v_mse:.3f} | {time.time()-t0:.1f}s'
            )

    model.load_state_dict(best_state)


def run_ppo_worker(worker_id, matches_per_worker, base_seed, policy_bin, opp_arg, temp, eval_only=False):
    cmd = [
        JSC, '-m', 'tools/train_ai/rollout_ppo.mjs', '--',
        str(worker_id), str(matches_per_worker), str(base_seed),
        policy_bin, opp_arg, str(temp), '1' if eval_only else '0',
    ]
    out = subprocess.check_output(cmd, text=True)
    trajs = []
    ret_vals = []
    summary = None
    for line in out.splitlines():
        line = line.strip()
        if not line.startswith('{'):
            continue
        obj = json.loads(line)
        t = obj.get('type')
        if t == 'traj':
            trajs.append(obj['steps'])
        elif t == 'retreat_val':
            ret_vals.extend(obj['samples'])
        elif t == 'summary':
            summary = obj
    return trajs, ret_vals, summary


def evaluate_policy(policy_bin, opp_bin, matches, workers, seed):
    per_w = max(1, (matches + workers - 1) // workers)
    winsA = winsB = draws = timeouts = stalls = 0
    dmgA = selfA = 0.0
    tot_m = 0
    with ThreadPoolExecutor(max_workers=workers) as ex:
        futs = [ex.submit(run_ppo_worker, w, per_w, seed, policy_bin, opp_bin, 0.05, True) for w in range(workers)]
        for f in futs:
            _, _, s = f.result()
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


def train_ppo(model, ref_model, baseline_bin, out_dir, iters=32, matches_per_iter=60, workers=6,
              gamma=0.98, gae_lambda=0.95, clip_eps=0.16, kl_coef=0.04, lr=2.0e-4):
    os.makedirs(out_dir, exist_ok=True)
    opt = torch.optim.AdamW(model.parameters(), lr=lr, weight_decay=1e-4)
    league = [baseline_bin] if baseline_bin else []

    best_score = -1e9
    best_state = {k: v.detach().clone() for k, v in model.state_dict().items()}

    for it in range(1, iters + 1):
        t0 = time.time()
        cur_bin = os.path.join(out_dir, f'policy_v4_iter_{it}.bin')
        export_weights_bin(model, cur_bin, quantize_int8=True)
        if it == 1 or it % 4 == 0:
            league.append(cur_bin)

        per_w = max(1, (matches_per_iter + workers - 1) // workers)
        trajs = []
        ret_vals = []
        roll_dmg = roll_self = 0.0
        roll_m = 0
        with ThreadPoolExecutor(max_workers=workers) as ex:
            futs = []
            for w in range(workers):
                opp = 'self' if (w % 2 == 0 or not league) else league[(it + w) % len(league)]
                futs.append(ex.submit(run_ppo_worker, w, per_w, 64000 + it * 733, cur_bin, opp, 0.36, False))
            for f in futs:
                tr, rv, s = f.result()
                trajs.extend(tr)
                ret_vals.extend(rv)
                if s:
                    roll_dmg += s['avgEnemyDmgA'] * s['numMatches']
                    roll_self += s['avgSelfDmgA'] * s['numMatches']
                    roll_m += s['numMatches']

        # Compute GAE advantages + pure win/loss outcome value targets
        b64s, pgoals, tslots, weapons, abins, pbins, old_lps, advs, z_targets = [], [], [], [], [], [], [], [], []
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
            for t, s in enumerate(steps):
                b64s.append(s['obs'])
                pgoals.append(s['preGoalCell'])
                tslots.append(s['targetSlot'])
                weapons.append(s['weapon'])
                abins.append(s['angleBin'])
                pbins.append(s['powerBin'])
                old_lps.append(s['logProb'])
                advs.append(adv[t])
                z_targets.append(s['outcomeZ'])

        n_steps = len(b64s)
        if n_steps < 64:
            continue

        gf, lg, mg, gm, et, em, wf, wm = unpack_obs_batch(b64s)
        t_gf = torch.from_numpy(gf); t_lg = torch.from_numpy(lg); t_mg = torch.from_numpy(mg); t_gm = torch.from_numpy(gm)
        t_et = torch.from_numpy(et); t_em = torch.from_numpy(em); t_wf = torch.from_numpy(wf); t_wm = torch.from_numpy(wm)
        t_pg = torch.tensor(pgoals, dtype=torch.long)
        t_ts = torch.tensor(tslots, dtype=torch.long)
        t_wp = torch.tensor(weapons, dtype=torch.long)
        t_ab = torch.tensor(abins, dtype=torch.long)
        t_pb = torch.tensor(pbins, dtype=torch.long)
        t_old_lp = torch.tensor(old_lps, dtype=torch.float32)
        t_adv = torch.tensor(advs, dtype=torch.float32)
        t_adv = (t_adv - t_adv.mean()) / (t_adv.std() + 1e-6)
        t_z = torch.tensor(z_targets, dtype=torch.float32)

        # Also unpack post-retreat samples so V_theta(s') & ret_goal_logits train directly on real counter-attacks!
        has_rv = len(ret_vals) >= 32
        if has_rv:
            rgf, rlg, rmg, rgm, ret, rem, rwf, rwm = unpack_obs_batch([x['obs'] for x in ret_vals])
            rt_gf = torch.from_numpy(rgf); rt_lg = torch.from_numpy(rlg); rt_mg = torch.from_numpy(rmg); rt_gm = torch.from_numpy(rgm)
            rt_et = torch.from_numpy(ret); rt_em = torch.from_numpy(rem); rt_wf = torch.from_numpy(rwf); rt_wm = torch.from_numpy(rwm)
            rt_rg = torch.tensor([x['retGoalCell'] for x in ret_vals], dtype=torch.long)
            rt_old_lp = torch.tensor([x['retLogProb'] for x in ret_vals], dtype=torch.float32)
            rt_z = torch.tensor([x['z'] for x in ret_vals], dtype=torch.float32)
            rt_adv = torch.tensor([x['adv'] for x in ret_vals], dtype=torch.float32)
            rt_adv = (rt_adv - rt_adv.mean()) / (rt_adv.std() + 1e-6)

        with torch.no_grad():
            ref_out = ref_model(t_gf, t_lg, t_mg, t_gm, t_et, t_em, t_wf, t_wm, t_ts, t_wp, t_ab)
            ref_w_p = F.softmax(ref_out['weapon_logits'], dim=-1)
            ref_a_p = F.softmax(ref_out['angle_logits'], dim=-1)
            ref_p_p = F.softmax(ref_out['power_logits'], dim=-1)

        model.train()
        batch_size = 256
        val_mse_acc = 0.0
        val_mse_n = 0
        for _ in range(3):
            perm = torch.randperm(n_steps)
            for s0 in range(0, n_steps, batch_size):
                idx = perm[s0:s0 + batch_size]
                out = model(
                    t_gf[idx], t_lg[idx], t_mg[idx], t_gm[idx], t_et[idx], t_em[idx],
                    t_wf[idx], t_wm[idx], t_ts[idx], t_wp[idx], t_ab[idx]
                )

                lp_pg = F.log_softmax(out['pre_goal_logits'], dim=-1).gather(1, t_pg[idx].unsqueeze(1)).squeeze(1)
                lp_ts = F.log_softmax(out['target_logits'], dim=-1).gather(1, t_ts[idx].unsqueeze(1)).squeeze(1)
                lp_wp = F.log_softmax(out['weapon_logits'], dim=-1).gather(1, t_wp[idx].unsqueeze(1)).squeeze(1)
                lp_ab = F.log_softmax(out['angle_logits'], dim=-1).gather(1, t_ab[idx].unsqueeze(1)).squeeze(1)
                lp_pb = F.log_softmax(out['power_logits'], dim=-1).gather(1, t_pb[idx].unsqueeze(1)).squeeze(1)
                new_lp = lp_pg + lp_ts + lp_wp + lp_ab + lp_pb

                ratio = torch.exp((new_lp - t_old_lp[idx]).clamp(-4.0, 4.0))
                surr1 = ratio * t_adv[idx]
                surr2 = torch.clamp(ratio, 1.0 - clip_eps, 1.0 + clip_eps) * t_adv[idx]
                policy_loss = -torch.minimum(surr1, surr2).mean()
                value_loss = F.mse_loss(out['value'], t_z[idx])
                val_mse_acc += float(value_loss.item())
                val_mse_n += 1

                # Encourage spatial goal exploration while preserving sharp ballistic aiming via KL anchor
                ent_goal = -(F.softmax(out['pre_goal_logits'], dim=-1) * F.log_softmax(out['pre_goal_logits'], dim=-1).clamp(min=-20)).sum(-1).mean()
                kl = (
                    F.kl_div(F.log_softmax(out['weapon_logits'], dim=-1), ref_w_p[idx], reduction='batchmean')
                    + F.kl_div(F.log_softmax(out['angle_logits'], dim=-1), ref_a_p[idx], reduction='batchmean')
                    + F.kl_div(F.log_softmax(out['power_logits'], dim=-1), ref_p_p[idx], reduction='batchmean')
                )

                loss = policy_loss + 1.1 * value_loss - 0.004 * ent_goal + kl_coef * kl
                opt.zero_grad()
                loss.backward()
                torch.nn.utils.clip_grad_norm_(model.parameters(), 1.0)
                opt.step()

            # Train post-retreat Value Critic V_theta(s') & ret_goal_logits directly!
            if has_rv:
                rperm = torch.randperm(len(ret_vals))
                for s0 in range(0, len(ret_vals), batch_size):
                    ridx = rperm[s0:s0 + batch_size]
                    _, _, _, _, ret_logits, r_val = model.encode(
                        rt_gf[ridx], rt_lg[ridx], rt_mg[ridx], rt_gm[ridx],
                        rt_et[ridx], rt_em[ridx], rt_wf[ridx], rt_wm[ridx]
                    )
                    lp_rg = F.log_softmax(ret_logits, dim=-1).gather(1, rt_rg[ridx].unsqueeze(1)).squeeze(1)
                    rratio = torch.exp((lp_rg - rt_old_lp[ridx]).clamp(-4.0, 4.0))
                    rsurr = -torch.minimum(rratio * rt_adv[ridx], torch.clamp(rratio, 1.0 - clip_eps, 1.0 + clip_eps) * rt_adv[ridx]).mean()
                    rv_loss = F.mse_loss(r_val, rt_z[ridx])
                    rloss = 0.6 * rsurr + 1.4 * rv_loss
                    opt.zero_grad()
                    rloss.backward()
                    torch.nn.utils.clip_grad_norm_(model.parameters(), 1.0)
                    opt.step()

        eval_str = ''
        if baseline_bin and (it % 4 == 0 or it == iters):
            tmp_eval = os.path.join(out_dir, 'eval_v4_tmp.bin')
            export_weights_bin(model, tmp_eval, quantize_int8=True)
            ev = evaluate_policy(tmp_eval, baseline_bin, matches=18, workers=workers, seed=79001)
            score = ev['winRate'] + 0.20 * ev['avgEnemyDmg'] - 0.55 * ev['avgSelfDmg']
            if score > best_score:
                best_score = score
                best_state = {k: v.detach().clone() for k, v in model.state_dict().items()}
            eval_str = (
                f" | vsBase: {ev['winsA']}W-{ev['winsB']}L-{ev['draws']}D ({ev['winRate']:.0f}%) "
                f"dmg={ev['avgEnemyDmg']:.0f} self={ev['avgSelfDmg']:.1f}"
            )

        print(
            f"[PPO] Iter {it:02d}/{iters} | steps={n_steps:4d} rv={len(ret_vals):4d} | "
            f"val_mse={val_mse_acc/max(1,val_mse_n):.3f} | dmg={roll_dmg/max(1,roll_m):.0f} "
            f"self={roll_self/max(1,roll_m):.1f}{eval_str} | {time.time()-t0:.1f}s"
        )

    model.load_state_dict(best_state)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--bootstrap-matches', type=int, default=720)
    ap.add_argument('--bc-epochs', type=int, default=34)
    ap.add_argument('--ppo-iters', type=int, default=32)
    ap.add_argument('--ppo-matches', type=int, default=60)
    ap.add_argument('--workers', type=int, default=6)
    ap.add_argument('--reuse-bootstrap', action='store_true')
    ap.add_argument('--init-weights', type=str, default='')
    ap.add_argument('--out', type=str, default='assets/ai/scraps_policy_v1.bin')
    args = ap.parse_args()

    torch.manual_seed(2026)
    np.random.seed(2026)

    model = ScrapsPolicyNet()
    os.makedirs('tools/train_ai/runs', exist_ok=True)
    baseline_bin = 'tools/train_ai/runs/baseline_v4.bin'

    if args.init_weights and os.path.exists(args.init_weights):
        load_weights_bin(model, args.init_weights)
        print(f'[INIT] Loaded SCRP v4 weights from {args.init_weights}')
    else:
        cache_path = 'tools/train_ai/data/bootstrap_v4_dataset.npz'
        if args.reuse_bootstrap and os.path.exists(cache_path):
            print(f'[BOOTSTRAP] Loading cached dataset from {cache_path}')
            loaded = np.load(cache_path)
            data = {k: loaded[k] for k in loaded.files}
        else:
            data = harvest_bootstrap_dataset(args.bootstrap_matches, args.workers, base_seed=31001, cache_path=cache_path)
        train_bootstrap(model, data, epochs=args.bc_epochs)

    export_weights_bin(model, baseline_bin, quantize_int8=True)
    ev0 = evaluate_policy(baseline_bin, 'self', matches=18, workers=args.workers, seed=75001)
    print(f"[BOOT Self-Play Check] dmg={ev0['avgEnemyDmg']:.0f} self={ev0['avgSelfDmg']:.1f} timeouts={ev0['timeouts']} stalls={ev0['stalls']}")

    ref_model = ScrapsPolicyNet()
    ref_model.load_state_dict({k: v.detach().clone() for k, v in model.state_dict().items()})
    ref_model.eval()

    if args.ppo_iters > 0:
        train_ppo(
            model, ref_model, baseline_bin, 'tools/train_ai/runs',
            iters=args.ppo_iters, matches_per_iter=args.ppo_matches, workers=args.workers,
        )

    os.makedirs(os.path.dirname(args.out), exist_ok=True)
    n_params, sz = export_weights_bin(model, args.out, quantize_int8=True)
    ev_final = evaluate_policy(args.out, baseline_bin, matches=24, workers=args.workers, seed=81001)
    print(f'\n[FINAL] Exported {args.out} ({n_params:,} params, {sz/1024:.1f} KB int8)')
    print(
        f"[FINAL Eval] vs Bootstrap: {ev_final['winsA']}W-{ev_final['winsB']}L-{ev_final['draws']}D "
        f"({ev_final['winRate']:.0f}%) dmg={ev_final['avgEnemyDmg']:.0f} self={ev_final['avgSelfDmg']:.1f} "
        f"timeouts={ev_final['timeouts']} stalls={ev_final['stalls']}"
    )


if __name__ == '__main__':
    main()
