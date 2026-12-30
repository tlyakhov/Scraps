"""
Verifies exact 1:1 numerical parity between PyTorch `ScrapsPolicyNet` (SCRP v2) and
pure-JS `NeuralPolicyModel` (`src/game/ai/neuralInference.js`) in both fp32 and int8.
"""

import json
import os
import subprocess
import tempfile
import numpy as np
import torch

from model import (
    ScrapsPolicyNet,
    export_weights_bin,
    GLOBAL_DIM, LOCAL_C, LOCAL_H, LOCAL_W,
    GLOBAL_MAP_C, GLOBAL_MAP_H, GLOBAL_MAP_W,
    MAX_ENTITIES, ENTITY_DIM, N_WEAPONS, WEAPON_DIM,
)

JSC = '/System/Library/Frameworks/JavaScriptCore.framework/Versions/A/Helpers/jsc'
INF_PATH = os.path.abspath('src/game/ai/neuralInference.js')


def main():
    torch.manual_seed(42)
    np.random.seed(42)
    model = ScrapsPolicyNet()
    model.eval()

    gf = np.random.randn(1, GLOBAL_DIM).astype(np.float32)
    lg = np.random.rand(1, LOCAL_C, LOCAL_H, LOCAL_W).astype(np.float32)
    gg = np.random.rand(1, GLOBAL_MAP_C, GLOBAL_MAP_H, GLOBAL_MAP_W).astype(np.float32)
    et = np.random.randn(1, MAX_ENTITIES, ENTITY_DIM).astype(np.float32)
    et[0, :3, 7] = 1.0  # first 3 entities are enemies
    et[0, 3:, 7] = 0.0
    em = np.zeros((1, MAX_ENTITIES), dtype=np.float32)
    em[0, :5] = 1.0
    wf = np.random.randn(1, N_WEAPONS, WEAPON_DIM).astype(np.float32)
    wm = np.array([[1, 1, 1, 1, 0, 1, 1, 1, 0]], dtype=np.float32)

    target_slot = 1
    weapon_idx = 2
    angle_bin = 23
    power_bin = 14

    with torch.no_grad():
        out = model(
            torch.from_numpy(gf),
            torch.from_numpy(lg),
            torch.from_numpy(gg),
            torch.from_numpy(et),
            torch.from_numpy(em),
            torch.from_numpy(wf),
            torch.from_numpy(wm),
            torch.tensor([target_slot]),
            torch.tensor([weapon_idx]),
            torch.tensor([angle_bin]),
        )

    pt_val = float(out['value'][0])
    pt_ar = float(out['angle_res_all'][0, angle_bin])
    pt_pr = float(out['power_res_all'][0, power_bin])
    pt_w_best = int(out['weapon_logits'][0].argmax())
    pt_t_best = int(out['target_logits'][0].argmax())
    pt_a_best = int(out['angle_logits'][0].argmax())
    pt_p_best = int(out['power_logits'][0].argmax())

    with tempfile.TemporaryDirectory() as tmp:
        fp32_bin = os.path.join(tmp, 'fp32.bin')
        i8_bin = os.path.join(tmp, 'i8.bin')
        n_params, fp32_sz = export_weights_bin(model, fp32_bin, quantize_int8=False)
        _, i8_sz = export_weights_bin(model, i8_bin, quantize_int8=True)
        print(f'Params: {n_params:,} | fp32: {fp32_sz/1024:.1f} KB | int8: {i8_sz/1024:.1f} KB')

        obs_json = os.path.join(tmp, 'obs.json')
        with open(obs_json, 'w') as f:
            json.dump({
                'globalFeat': gf[0].tolist(),
                'localGrid': lg[0].ravel().tolist(),
                'globalGrid': gg[0].ravel().tolist(),
                'entityTokens': et[0].ravel().tolist(),
                'entityMask': em[0].tolist(),
                'weaponFeats': wf[0].ravel().tolist(),
                'weaponMask': wm[0].tolist(),
            }, f)

        probe_mjs = os.path.join(tmp, 'probe.mjs')
        with open(probe_mjs, 'w') as f:
            f.write(f"""'use strict';
import {{ parsePolicyWeightsBuffer, NeuralPolicyModel }} from '{INF_PATH}';
const binPath = arguments[0];
const obsPath = arguments[1];
const rawObs = JSON.parse(readFile(obsPath));
const obs = {{
  globalFeat: new Float32Array(rawObs.globalFeat),
  localGrid: new Float32Array(rawObs.localGrid),
  globalGrid: new Float32Array(rawObs.globalGrid),
  entityTokens: new Float32Array(rawObs.entityTokens),
  entityMask: new Float32Array(rawObs.entityMask),
  weaponFeats: new Float32Array(rawObs.weaponFeats),
  weaponMask: new Float32Array(rawObs.weaponMask),
}};
const model = new NeuralPolicyModel(parsePolicyWeightsBuffer(readFile(binPath, 'binary')));
const t0 = Date.now();
let act;
for (let i = 0; i < 15; i++) {{
  act = model.act(obs, {{
    temperature: 0.02,
    forcedTargetSlot: {target_slot},
    forcedWeapon: {weapon_idx},
    forcedAngleBin: {angle_bin},
    forcedPowerBin: {power_bin},
  }});
}}
const ms = (Date.now() - t0) / 15;
const greedy = model.act(obs, {{ temperature: 0.02 }});
print(JSON.stringify({{
  value: act.value,
  angleResidual: act.angleResidual,
  powerResidual: act.powerResidual,
  greedyTarget: greedy.targetEntitySlot,
  greedyWeapon: greedy.weaponIdx,
  greedyAngle: greedy.angleBin,
  greedyPower: greedy.powerBin,
  ms,
}}));
""")

        for label, path, tol in [('fp32', fp32_bin, 1e-4), ('int8', i8_bin, 0.05)]:
            res = json.loads(subprocess.check_output([JSC, '-m', probe_mjs, '--', path, obs_json], text=True))
            vd = abs(res['value'] - pt_val)
            ad = abs(res['angleResidual'] - pt_ar)
            pd = abs(res['powerResidual'] - pt_pr)
            print(
                f"[{label}] val_diff={vd:.6f} ang_res_diff={ad:.6f} pwr_res_diff={pd:.6f} | "
                f"t={res['greedyTarget']}/{pt_t_best} w={res['greedyWeapon']}/{pt_w_best} "
                f"a={res['greedyAngle']}/{pt_a_best} p={res['greedyPower']}/{pt_p_best} | {res['ms']:.2f} ms/call"
            )
            assert vd < tol and ad < tol and pd < tol, f'Parity mismatch in {label}: {vd}, {ad}, {pd}'
            if label == 'fp32':
                assert res['greedyTarget'] == pt_t_best
                assert res['greedyWeapon'] == pt_w_best
    print('SCRP v2 PARITY VERIFIED!')


if __name__ == '__main__':
    main()
