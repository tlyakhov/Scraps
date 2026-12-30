"""Verifies exact numerical parity between PyTorch ScrapsPolicyNet and JS NeuralPolicyModel."""
import json
import subprocess
import tempfile
import os
import numpy as np
import torch
from model import (
    ScrapsPolicyNet, export_weights_bin,
    GLOBAL_DIM, LOCAL_C, LOCAL_H, LOCAL_W,
    GLOBAL_MAP_C, GLOBAL_MAP_H, GLOBAL_MAP_W,
    MAX_ENTITIES, ENTITY_DIM, N_WEAPONS
)

JSC = '/System/Library/Frameworks/JavaScriptCore.framework/Versions/A/Helpers/jsc'

torch.manual_seed(42)
np.random.seed(42)
model = ScrapsPolicyNet().eval()

# Random test observation with 5 valid entities
gf = np.random.randn(GLOBAL_DIM).astype(np.float32)
lg = np.random.rand(LOCAL_C, LOCAL_H, LOCAL_W).astype(np.float32)
gg = np.random.rand(GLOBAL_MAP_C, GLOBAL_MAP_H, GLOBAL_MAP_W).astype(np.float32)
et = np.zeros((MAX_ENTITIES, ENTITY_DIM), dtype=np.float32)
em = np.zeros(MAX_ENTITIES, dtype=np.float32)
for i in range(5):
    et[i] = np.random.randn(ENTITY_DIM).astype(np.float32)
    em[i] = 1.0
wm = np.array([1, 1, 1, 0, 1, 0, 1, 1, 1], dtype=np.float32)

with torch.no_grad():
    out_pt = model(
        torch.from_numpy(gf)[None],
        torch.from_numpy(lg)[None],
        torch.from_numpy(gg)[None],
        torch.from_numpy(et)[None],
        torch.from_numpy(em)[None],
        torch.from_numpy(wm)[None],
        torch.tensor([2]),
        torch.tensor([14]),
    )

with tempfile.TemporaryDirectory() as td:
    w_fp32 = os.path.join(td, 'w_fp32.bin')
    w_int8 = os.path.join(td, 'w_int8.bin')
    n_params, sz32 = export_weights_bin(model, w_fp32, quantize_int8=False)
    _, sz8 = export_weights_bin(model, w_int8, quantize_int8=True)
    print(f'Params: {n_params:,} | fp32: {sz32/1024:.1f} KB | int8: {sz8/1024:.1f} KB')

    obs_path = os.path.join(td, 'obs.json')
    with open(obs_path, 'w') as f:
        json.dump({
            'globalFeat': gf.tolist(),
            'localGrid': lg.reshape(-1).tolist(),
            'globalGrid': gg.reshape(-1).tolist(),
            'entityTokens': et.reshape(-1).tolist(),
            'entityMask': em.tolist(),
            'weaponMask': wm.tolist(),
        }, f)

    js_probe = os.path.join(td, 'probe.mjs')
    inf_path = os.path.abspath('src/game/ai/neuralInference.js')
    with open(js_probe, 'w') as f:
        f.write(f'''
import {{ parsePolicyWeightsBuffer, NeuralPolicyModel }} from '{inf_path}';
const [wPath, obsPath] = arguments;
const raw = readFile(wPath, 'binary');
const obsJson = JSON.parse(readFile(obsPath));
const obs = {{
  globalFeat: new Float32Array(obsJson.globalFeat),
  localGrid: new Float32Array(obsJson.localGrid),
  globalGrid: new Float32Array(obsJson.globalGrid),
  entityTokens: new Float32Array(obsJson.entityTokens),
  entityMask: new Float32Array(obsJson.entityMask),
  weaponMask: new Float32Array(obsJson.weaponMask),
}};
const m = new NeuralPolicyModel(parsePolicyWeightsBuffer(raw));
const t0 = Date.now();
let res;
for (let i = 0; i < 20; i++) {{
  res = m.act(obs, {{ temperature: 0.01, forcedMove: 0, forcedWeapon: 2, forcedAngleBin: 14, forcedPowerBin: 7, forcedRetreat: 0 }});
}}
const dt = (Date.now() - t0) / 20;
print(JSON.stringify({{ res, msPerCall: dt }}));
''')

    for label, wp, tol in [('fp32', w_fp32, 1e-4), ('int8', w_int8, 0.05)]:
        proc = subprocess.check_output([JSC, '-m', js_probe, '--', wp, obs_path], text=True)
        js_out = json.loads(proc.strip())
        r = js_out['res']
        val_diff = abs(r['value'] - float(out_pt['value'][0]))
        ang_res_diff = abs(r['angleResidual'] - float(out_pt['angle_res_all'][0, 14]))
        pwr_res_diff = abs(r['powerResidual'] - float(out_pt['power_res_all'][0, 7]))
        print(f'[{label}] val_diff={val_diff:.6f} ang_res_diff={ang_res_diff:.6f} pwr_res_diff={pwr_res_diff:.6f} | {js_out["msPerCall"]:.2f} ms/call')
        assert val_diff < tol and ang_res_diff < tol and pwr_res_diff < tol, f'Parity mismatch for {label}!'
print('PARITY VERIFIED!')
