"""
Self-Play PPO Training Orchestrator for the Scraps Micro-Transformer AI Policy.

Runs parallel JavaScriptCore (`jsc`) headless battle rollouts using the exact
production `NeuralPolicyModel` (`src/game/ai/neuralInference.js`), trains the
PyTorch mirror (`tools/train_ai/model.py`) with clipped PPO + GAE + historical
league opponents + optional KL-anchor regularization, and exports quantized int8
SCRP v1 weights (`assets/ai/scraps_policy_v1.bin`, ~158 KB).

Usage:
  # Continue self-play PPO refinement from existing weights:
  tools/train_ai/.venv/bin/python tools/train_ai/train.py \
      --init-weights assets/ai/scraps_policy_v1.bin --ppo-iters 12 --ppo-matches 64 --workers 6

  # Train from scratch via pure self-play PPO:
  tools/train_ai/.venv/bin/python tools/train_ai/train.py \
      --from-scratch --ppo-iters 40 --ppo-matches 64 --workers 6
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
    MAX_ENTITIES, ENTITY_DIM, N_WEAPONS,
)

JSC = '/System/Library/Frameworks/JavaScriptCore.framework/Versions/A/Helpers/jsc'
OBS_FLOATS = (
    GLOBAL_DIM
    + LOCAL_C * LOCAL_H * LOCAL_W
    + GLOBAL_MAP_C * GLOBAL_MAP_H * GLOBAL_MAP_W
    + MAX_ENTITIES * ENTITY_DIM
    + MAX_ENTITIES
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
    wm = flat[:, off:off + N_WEAPONS]
    return gf, lg, gg, et, em, wm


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
        futs = [ex.submit(run_ppo_worker, w, per_w, seed, policy_bin, opp_bin, 0.12, True) for w in range(workers)]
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


def train_ppo(model, ref_model, baseline_bin, out_dir, iters=12, matches_per_iter=64, workers=6,
              gamma=0.96, gae_lambda=0.94, clip_eps=0.18, kl_coef=0.03, lr=3.0e-4):
    os.makedirs(out_dir, exist_ok=True)
    opt = torch.optim.AdamW(model.parameters(), lr=lr, weight_decay=1e-4)
    league = [baseline_bin] if baseline_bin else []

    best_score = -1e9
    best_state = {k: v.detach().clone() for k, v in model.state_dict().items()}

    for it in range(1, iters + 1):
        t0 = time.time()
        cur_bin = os.path.join(out_dir, f'policy_iter_{it}.bin')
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
                futs.append(ex.submit(run_ppo_worker, w, per_w, 40000 + it * 700, cur_bin, opp, 0.55, False))
            for f in futs:
                tr, s = f.result()
                trajs.extend(tr)
                if s:
                    roll_dmg += s['avgEnemyDmgA'] * s['numMatches']
                    roll_self += s['avgSelfDmgA'] * s['numMatches']
                    roll_m += s['numMatches']

        # Compute GAE returns & advantages
        b64s, moves, weapons, abins, pbins, old_lps, advs, rets = [], [], [], [], [], [], [], []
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
                weapons.append(s['weapon'])
                abins.append(s['angleBin'])
                pbins.append(s['powerBin'])
                old_lps.append(s['logProb'])
                advs.append(adv[t])
                rets.append(ret[t])

        n_steps = len(b64s)
        if n_steps < 64:
            continue
        gf, lg, gg, et, em, wm = unpack_obs_batch(b64s)
        t_gf = torch.from_numpy(gf); t_lg = torch.from_numpy(lg); t_gg = torch.from_numpy(gg)
        t_et = torch.from_numpy(et); t_em = torch.from_numpy(em); t_wm = torch.from_numpy(wm)
        t_mv = torch.tensor(moves, dtype=torch.long)
        t_wp = torch.tensor(weapons, dtype=torch.long)
        t_ab = torch.tensor(abins, dtype=torch.long)
        t_pb = torch.tensor(pbins, dtype=torch.long)
        t_old_lp = torch.tensor(old_lps, dtype=torch.float32)
        t_adv = torch.tensor(advs, dtype=torch.float32)
        t_adv = (t_adv - t_adv.mean()) / (t_adv.std() + 1e-6)
        t_ret = torch.tensor(rets, dtype=torch.float32)

        ref_w_p = ref_a_p = ref_p_p = None
        if ref_model is not None and kl_coef > 0:
            with torch.no_grad():
                ref_out = ref_model(t_gf, t_lg, t_gg, t_et, t_em, t_wm, t_wp, t_ab)
                ref_w_p = F.softmax(ref_out['weapon_logits'], dim=-1)
                ref_a_p = F.softmax(ref_out['angle_logits'], dim=-1)
                ref_p_p = F.softmax(ref_out['power_logits'], dim=-1)

        model.train()
        batch_size = 256
        for _ in range(3):
            perm = torch.randperm(n_steps)
            for s0 in range(0, n_steps, batch_size):
                idx = perm[s0:s0 + batch_size]
                out = model(t_gf[idx], t_lg[idx], t_gg[idx], t_et[idx], t_em[idx], t_wm[idx], t_wp[idx], t_ab[idx])

                lp_mv = F.log_softmax(out['move_logits'], dim=-1).gather(1, t_mv[idx].unsqueeze(1)).squeeze(1)
                lp_wp = F.log_softmax(out['weapon_logits'], dim=-1).gather(1, t_wp[idx].unsqueeze(1)).squeeze(1)
                lp_ab = F.log_softmax(out['angle_logits'], dim=-1).gather(1, t_ab[idx].unsqueeze(1)).squeeze(1)
                lp_pb = F.log_softmax(out['power_logits'], dim=-1).gather(1, t_pb[idx].unsqueeze(1)).squeeze(1)
                new_lp = lp_mv + lp_wp + lp_ab + lp_pb

                ratio = torch.exp((new_lp - t_old_lp[idx]).clamp(-4.0, 4.0))
                surr1 = ratio * t_adv[idx]
                surr2 = torch.clamp(ratio, 1.0 - clip_eps, 1.0 + clip_eps) * t_adv[idx]
                policy_loss = -torch.minimum(surr1, surr2).mean()
                value_loss = 0.5 * F.mse_loss(out['value'], t_ret[idx])

                ent = -(F.softmax(out['weapon_logits'], dim=-1) * F.log_softmax(out['weapon_logits'], dim=-1)).sum(-1).mean()
                loss = policy_loss + 0.5 * value_loss - 0.008 * ent

                if ref_w_p is not None:
                    kl = (
                        F.kl_div(F.log_softmax(out['weapon_logits'], dim=-1), ref_w_p[idx], reduction='batchmean')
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
            tmp_eval = os.path.join(out_dir, 'eval_tmp.bin')
            export_weights_bin(model, tmp_eval, quantize_int8=True)
            ev = evaluate_policy(tmp_eval, baseline_bin, matches=18, workers=workers, seed=71001)
            score = ev['winRate'] + 0.15 * ev['avgEnemyDmg'] - 0.4 * ev['avgSelfDmg']
            if score > best_score:
                best_score = score
                best_state = {k: v.detach().clone() for k, v in model.state_dict().items()}
            eval_str = (
                f" | vsBase: {ev['winsA']}W-{ev['winsB']}L-{ev['draws']}D ({ev['winRate']:.0f}%) "
                f"dmg={ev['avgEnemyDmg']:.0f} self={ev['avgSelfDmg']:.0f}"
            )

        print(
            f"[PPO] Iter {it:02d}/{iters} | steps={n_steps:4d} | selfPlay dmg={roll_dmg/max(1,roll_m):.0f} "
            f"self={roll_self/max(1,roll_m):.0f}{eval_str} | {time.time()-t0:.1f}s"
        )

    model.load_state_dict(best_state)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--init-weights', type=str, default='assets/ai/scraps_policy_v1.bin')
    ap.add_argument('--from-scratch', action='store_true')
    ap.add_argument('--ppo-iters', type=int, default=12)
    ap.add_argument('--ppo-matches', type=int, default=64)
    ap.add_argument('--workers', type=int, default=6)
    ap.add_argument('--kl-coef', type=float, default=0.03)
    ap.add_argument('--out', type=str, default='assets/ai/scraps_policy_v1.bin')
    args = ap.parse_args()

    torch.manual_seed(1337)
    np.random.seed(1337)

    model = ScrapsPolicyNet()
    ref_model = None
    os.makedirs('tools/train_ai/runs', exist_ok=True)
    baseline_bin = 'tools/train_ai/runs/baseline.bin'

    if not args.from_scratch and args.init_weights and os.path.exists(args.init_weights):
        load_weights_bin(model, args.init_weights)
        ref_model = ScrapsPolicyNet()
        ref_model.load_state_dict({k: v.detach().clone() for k, v in model.state_dict().items()})
        ref_model.eval()
        print(f'[INIT] Loaded policy weights from {args.init_weights}')
    else:
        print('[INIT] Initializing fresh ScrapsPolicyNet from scratch')

    export_weights_bin(model, baseline_bin, quantize_int8=True)

    if args.ppo_iters > 0:
        train_ppo(
            model,
            ref_model,
            baseline_bin,
            'tools/train_ai/runs',
            iters=args.ppo_iters,
            matches_per_iter=args.ppo_matches,
            workers=args.workers,
            kl_coef=args.kl_coef if ref_model is not None else 0.0,
        )

    os.makedirs(os.path.dirname(args.out), exist_ok=True)
    n_params, sz = export_weights_bin(model, args.out, quantize_int8=True)
    ev = evaluate_policy(args.out, baseline_bin, matches=24, workers=args.workers, seed=81001)
    print(f'\n[FINAL] Exported {args.out} ({n_params:,} params, {sz/1024:.1f} KB int8)')
    print(
        f"[FINAL Eval] vs Baseline: {ev['winsA']}W-{ev['winsB']}L-{ev['draws']}D ({ev['winRate']:.0f}%) "
        f"dmg={ev['avgEnemyDmg']:.0f} self={ev['avgSelfDmg']:.0f} "
        f"timeouts={ev['timeouts']} stalls={ev['stalls']}"
    )


if __name__ == '__main__':
    main()
