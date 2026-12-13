#!/usr/bin/env python3
"""
Generates 150 realistic human voice clips (10 Scrap species x 10 gameplay events,
with 2 variants on frequent events) using macOS sampled human voices (`say`),
trims leading/trailing silence, resamples to a silly pitched-up cartoon register,
normalizes loudness consistently, and encodes compact mono AAC (.m4a) files under:
  assets/audio/voices/<species>/<event>_<idx>.m4a
along with `assets/audio/voices/manifest.json`.
"""

import json
import os
import struct
import subprocess
import tempfile
import wave

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT_ROOT = os.path.join(ROOT, "assets", "audio", "voices")

# Each species pairs a genuine sampled macOS human voice actor with a species-specific
# goofy persona, tailored speaking rate, and silly chipmunk/cartoon pitch-up multiplier.
VOICE_SPECS = {
    "capybara": {
        "voice": "Rishi",
        "rate": 144,
        "pitch": 1.44,
        "lines": {
            "turnStart": ["Stay chill!", "Totally fine!"],
            "weaponSwitch": ["Ooh, nice!"],
            "jump": ["Hop!", "Boop!"],
            "backflip": ["Wheee!"],
            "shoot": ["Heads up!", "Special delivery!"],
            "hurt": ["Ow! My zen!", "Hey, rude!"],
            "knockback": ["Whoa! No rush!"],
            "drown": ["Ooh, warm bath!"],
            "defeat": ["Okay, nap time..."],
            "victory": ["Peak chill!", "Spa day!"],
        },
    },
    "giraffe": {
        "voice": "Daniel",
        "rate": 162,
        "pitch": 1.52,
        "lines": {
            "turnStart": ["Lovely view!", "Right then!"],
            "weaponSwitch": ["Jolly good!"],
            "jump": ["Up we go!", "Hup!"],
            "backflip": ["Tally-ho!"],
            "shoot": ["Excuse me!", "Coming through!"],
            "hurt": ["Oh dear!", "My neck!"],
            "knockback": ["Good heavens!"],
            "drown": ["Terribly damp!"],
            "defeat": ["Cheerio then..."],
            "victory": ["Splendid!", "Spot on!"],
        },
    },
    "dog": {
        "voice": "Samantha",
        "rate": 182,
        "pitch": 1.54,
        "lines": {
            "turnStart": ["Ooh, my turn!", "Squirrel! Wait, go!"],
            "weaponSwitch": ["New toy!"],
            "jump": ["Boing!", "Yip!"],
            "backflip": ["Zoomies!"],
            "shoot": ["Fetch this!", "Go get it!"],
            "hurt": ["Ruff day!", "Hey, my tail!"],
            "knockback": ["Whoa, flying dog!"],
            "drown": ["Bath time? No!"],
            "defeat": ["Need belly rubs..."],
            "victory": ["Good boy!", "Treats please!"],
        },
    },
    "cat": {
        "voice": "Thomas",
        "rate": 154,
        "pitch": 1.48,
        "lines": {
            "turnStart": ["Purr-fect!", "Watch me!"],
            "weaponSwitch": ["Tres chic!"],
            "jump": ["Hup la!", "Graceful!"],
            "backflip": ["Voila!"],
            "shoot": ["Au revoir!", "Take that!"],
            "hurt": ["Mon dieu!", "My fur!"],
            "knockback": ["Oh la la!"],
            "drown": ["Wet paws! No!"],
            "defeat": ["So dramatic..."],
            "victory": ["Magnifique!", "Obviously!"],
        },
    },
    "kangaroo": {
        "voice": "Karen",
        "rate": 164,
        "pitch": 1.48,
        "lines": {
            "turnStart": ["G'day mate!", "Hop to it!"],
            "weaponSwitch": ["Ripper choice!"],
            "jump": ["Boing!", "Hup!"],
            "backflip": ["Flip-a-roo!"],
            "shoot": ["Cop this!", "Bombs away, mate!"],
            "hurt": ["Crikey!", "Ouch, my pouch!"],
            "knockback": ["Strewth!"],
            "drown": ["Too deep, mate!"],
            "defeat": ["Fair dinkum..."],
            "victory": ["Too easy, mate!", "Beauty!"],
        },
    },
    "sloth": {
        "voice": "Samantha",
        "rate": 98,
        "pitch": 1.28,
        "lines": {
            "turnStart": ["Hey... my turn.", "Waking up..."],
            "weaponSwitch": ["Ooh... shiny."],
            "jump": ["So... high.", "Hup..."],
            "backflip": ["Whoa... dizzy."],
            "shoot": ["Here... it goes.", "Boop..."],
            "hurt": ["Ow... eventually.", "Hey... slow down."],
            "knockback": ["Too... fast!"],
            "drown": ["Floating... nice."],
            "defeat": ["Goodnight..."],
            "victory": ["Yay... nap time.", "We... did it."],
        },
    },
    "zebra": {
        "voice": "Tessa",
        "rate": 166,
        "pitch": 1.48,
        "lines": {
            "turnStart": ["Stripe check!", "Let's gallop!"],
            "weaponSwitch": ["Sharp pick!"],
            "jump": ["Giddy-up!", "Hop!"],
            "backflip": ["Razzle dazzle!"],
            "shoot": ["Eat dust!", "Coming in hot!"],
            "hurt": ["Whoa, my stripes!", "Yowch!"],
            "knockback": ["Dizzy stripes!"],
            "drown": ["Stripes are running!"],
            "defeat": ["Out of gas..."],
            "victory": ["Photo finish!", "Earned my stripes!"],
        },
    },
    "armadillo": {
        "voice": "Paulina",
        "rate": 164,
        "pitch": 1.48,
        "lines": {
            "turnStart": ["Roll out!", "Vamos!"],
            "weaponSwitch": ["Ooh, spicy!"],
            "jump": ["Arriba!", "Boing!"],
            "backflip": ["Tuck and roll!"],
            "shoot": ["Fire away!", "Boom baby!"],
            "hurt": ["Ay caramba!", "My shell!"],
            "knockback": ["Keep rolling!"],
            "drown": ["Too heavy! Blub!"],
            "defeat": ["Shell shocked..."],
            "victory": ["Ole!", "Shell yeah!"],
        },
    },
    "fox": {
        "voice": "Moira",
        "rate": 170,
        "pitch": 1.52,
        "lines": {
            "turnStart": ["Ooh, sneaky!", "Watch this!"],
            "weaponSwitch": ["Clever!"],
            "jump": ["Whoop!", "Zip!"],
            "backflip": ["Ta-da!"],
            "shoot": ["Surprise!", "Catch this!"],
            "hurt": ["Yikes!", "Watch the tail!"],
            "knockback": ["Whoa, wicked!"],
            "drown": ["Soggy tail!"],
            "defeat": ["Outfoxed myself..."],
            "victory": ["Brilliant!", "Too clever!"],
        },
    },
    "bear": {
        "voice": "Daniel",
        "rate": 134,
        "pitch": 1.24,
        "lines": {
            "turnStart": ["Bear coming through!", "Honey time!"],
            "weaponSwitch": ["Big choice!"],
            "jump": ["Hup!", "Big bounce!"],
            "backflip": ["Timber!"],
            "shoot": ["Bear hug incoming!", "Kaboom!"],
            "hurt": ["Oof! My picnic!", "Hey, grumpy bear!"],
            "knockback": ["Whoa, flying bear!"],
            "drown": ["Freezing river!"],
            "defeat": ["Hibernation time..."],
            "victory": ["Honey victory!", "Unbearable!"],
        },
    },
}


def process_and_encode(in_wav, out_m4a, pitch_factor):
    with wave.open(in_wav, "rb") as wf:
        sr = wf.getframerate()
        n = wf.getnframes()
        raw = wf.readframes(n)
    if n < 64:
        raise RuntimeError(f"Empty audio from say for {out_m4a} ({n} frames)")

    samples = struct.unpack(f"<{n}h", raw)

    # Trim dead leading/trailing silence so reactions fire with crisp comedic timing
    thresh = 420
    start = 0
    while start < n and abs(samples[start]) < thresh:
        start += 1
    end = n - 1
    while end > start and abs(samples[end]) < thresh:
        end -= 1
    if end <= start + 32:
        start, end = 0, n - 1

    pad = int(sr * 0.012)
    seg = samples[max(0, start - pad) : min(n, end + pad)]
    m = len(seg)

    # Resample with 4-point Catmull-Rom cubic interpolation for crisp, artifact-free pitch-up!
    out_len = max(1, int(m / pitch_factor))
    resamp = [0.0] * out_len
    for i in range(out_len):
        pos = i * pitch_factor
        idx = int(pos)
        t = pos - idx
        p0 = seg[idx - 1] if idx > 0 else seg[0]
        p1 = seg[idx] if idx < m else seg[-1]
        p2 = seg[idx + 1] if idx + 1 < m else seg[-1]
        p3 = seg[idx + 2] if idx + 2 < m else seg[-1]
        val = 0.5 * (
            (2.0 * p1)
            + (-p0 + p2) * t
            + (2.0 * p0 - 5.0 * p1 + 4.0 * p2 - p3) * t * t
            + (-p0 + 3.0 * p1 - 3.0 * p2 + p3) * t * t * t
        )
        resamp[i] = val

    # Normalize loudness consistently across all voice actors (target RMS with peak limiter)
    rms = (sum(x * x for x in resamp) / max(1, out_len)) ** 0.5
    peak = max(1.0, max(abs(x) for x in resamp))
    target_rms = 32767 * 0.24
    gain = min((32767 * 0.90) / peak, target_rms / max(1.0, rms))

    fi = min(out_len // 4, int(sr * 0.008))
    fo = min(out_len // 4, int(sr * 0.018))
    out_ints = [0] * out_len
    for i, x in enumerate(resamp):
        g = gain
        if i < fi:
            g *= i / max(1, fi)
        elif i >= out_len - fo:
            g *= (out_len - 1 - i) / max(1, fo)
        out_ints[i] = max(-32767, min(32767, int(x * g)))

    proc_wav = in_wav + ".proc.wav"
    with wave.open(proc_wav, "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(sr)
        wf.writeframes(struct.pack(f"<{out_len}h", *out_ints))

    subprocess.run(
        ["afconvert", "-f", "m4af", "-d", "aac", "-b", "48000", proc_wav, out_m4a],
        check=True,
    )
    os.remove(proc_wav)
    return out_len / sr, os.path.getsize(out_m4a)


def main():
    os.makedirs(OUT_ROOT, exist_ok=True)
    manifest = {"version": 1, "species": {}}
    total_files = 0
    total_bytes = 0

    with tempfile.TemporaryDirectory() as tmpdir:
        for sp, cfg in VOICE_SPECS.items():
            sp_dir = os.path.join(OUT_ROOT, sp)
            os.makedirs(sp_dir, exist_ok=True)
            manifest["species"][sp] = {
                "voice": cfg["voice"],
                "pitch": cfg["pitch"],
                "events": {},
            }
            for ev, lines in cfg["lines"].items():
                urls = []
                for idx, text in enumerate(lines):
                    raw_wav = os.path.join(tmpdir, f"{sp}_{ev}_{idx}.wav")
                    subprocess.run(
                        [
                            "say",
                            "-v",
                            cfg["voice"],
                            "-r",
                            str(cfg["rate"]),
                            "--file-format=WAVE",
                            "--data-format=LEI16@22050",
                            text,
                            "-o",
                            raw_wav,
                        ],
                        check=True,
                    )
                    out_m4a = os.path.join(sp_dir, f"{ev}_{idx}.m4a")
                    dur, sz = process_and_encode(raw_wav, out_m4a, cfg["pitch"])
                    os.remove(raw_wav)
                    rel_url = f"assets/audio/voices/{sp}/{ev}_{idx}.m4a"
                    urls.append(rel_url)
                    total_files += 1
                    total_bytes += sz
                manifest["species"][sp]["events"][ev] = urls
            print(f"  Generated {sp:10s} ({cfg['voice']}, pitch {cfg['pitch']}x)")

    manifest_path = os.path.join(OUT_ROOT, "manifest.json")
    with open(manifest_path, "w", encoding="utf-8") as fh:
        json.dump(manifest, fh, indent=2)
        fh.write("\n")

    print(
        f"Done! Generated {total_files} pitched-up human voice clips "
        f"({total_bytes / 1024:.1f} KB total) + manifest.json."
    )


if __name__ == "__main__":
    main()
