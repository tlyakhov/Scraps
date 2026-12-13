#!/usr/bin/env python3
"""
Audits and normalizes SVG stroke weights across all Scraps artwork so every
foreground and midground paper-cutout asset renders at a consistent effective
world-space line weight regardless of its viewBox or Phaser rig scale:

  - Primary foreground paper outline:   ~1.05 world px
  - Background atmospheric outline:     ~0.85 world px (clouds, sun/moon, marine)
  - Secondary internal detail / seam:   ~0.78 world px
  - Top-left cardstock rim highlight:   ~0.90 world px
  - Dashed cardstock sewing stitch:     ~0.68 world px
  - Distant sky birds:                  preserved soft (~0.45-0.55 world px)
"""

import glob
import os
import re
import sys
import xml.etree.ElementTree as ET
from collections import defaultdict

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SVG_ROOT = os.path.join(ROOT, "assets", "svg")

# Effective SVG-width-to-world-pixel scale per asset category
WORLD_SCALE = {
    "scraps/body": 0.485,
    "scraps/limb_tail": 0.485,
    "scraps/outfit": 0.485,
    "scraps/head": 0.595,
    "scraps/face": 0.595,
    "accessories/hat": 0.595,
    "accessories/body": 0.485,
    "terrain/tree_bush": 0.95,
    "terrain/light": 0.92,
    "terrain/other": 0.88,
    "marine": 0.72,
    "env": 0.80,
    "fx": 0.65,
    "sky": 0.70,
}

# Target effective world-pixel stroke weights by category & stroke role
TARGETS_WORLD_PX = {
    "scraps/body":       {"outline": 1.05, "rim": 0.90, "stitch": 0.68, "detail_min": 0.75, "detail_max": 1.15},
    "scraps/limb_tail":  {"outline": 1.05, "rim": 0.90, "stitch": 0.68, "detail_min": 0.62, "detail_max": 1.00},
    "scraps/outfit":     {"outline": 1.05, "rim": 0.90, "stitch": 0.68, "detail_min": 0.60, "detail_max": 1.05},
    "scraps/head":       {"outline": 1.05, "rim": 0.90, "stitch": 0.68, "detail_min": 0.75, "detail_max": 1.10},
    "scraps/face":       {"outline": 0.85, "rim": 0.85, "stitch": 0.68, "detail_min": 0.74, "detail_max": 1.20},
    "accessories/hat":   {"outline": 1.05, "rim": 0.90, "stitch": 0.68, "detail_min": 0.78, "detail_max": 1.15},
    "accessories/body":  {"outline": 1.05, "rim": 0.90, "stitch": 0.68, "detail_min": 0.78, "detail_max": 1.15},
    "terrain/tree_bush": {"outline": 1.05, "rim": 0.90, "stitch": 0.68, "detail_min": 0.72, "detail_max": 1.05},
    "terrain/light":     {"outline": 1.05, "rim": 0.90, "stitch": 0.68, "detail_min": 0.70, "detail_max": 1.05},
    "terrain/other":     {"outline": 1.05, "rim": 0.90, "stitch": 0.68, "detail_min": 0.80, "detail_max": 1.55},
    "marine":            {"outline": 0.85, "rim": 0.76, "stitch": 0.62, "detail_min": 0.75, "detail_max": 0.95},
    "env":               {"outline": 0.85, "rim": 0.76, "stitch": 0.62, "detail_min": 0.70, "detail_max": 0.95},
    "fx":                {"outline": 1.05, "rim": 0.90, "stitch": 0.68, "detail_min": 0.75, "detail_max": 1.15},
}

OUTLINE_COLS = {
    "#362217", "#3A2A20", "#2C1B12", "#26170E", "#2A1D16", "#3A281E",
    "#3D291C", "#2B1D14", "#261C15", "#3B2718", "#4D3316", "#4D301D",
}
RIM_COLS = {
    "#FFFDF5", "#FFFDF6", "#FFFDF8", "#FFFFFF", "#E4F2D3", "#B6C2CC",
}


def classify_file(rel):
    parts = rel.split(os.sep)
    top = parts[0]
    base = os.path.basename(rel)
    if top == "scraps":
        if base.startswith("face_"):
            return "scraps/face"
        if base.startswith("outfit_"):
            return "scraps/outfit"
        if base == "head.svg":
            return "scraps/head"
        if base == "body.svg":
            return "scraps/body"
        return "scraps/limb_tail"
    if top == "accessories":
        if base.startswith("hat_") or base in ("extra_flower.svg", "extra_bandaid.svg"):
            return "accessories/hat"
        return "accessories/body"
    if top == "terrain":
        if base.startswith(("tree_", "bush", "dry_shrub", "fern")):
            return "terrain/tree_bush"
        if base.startswith(("light_", "streetlamp")):
            return "terrain/light"
        return "terrain/other"
    return top


def fmt_sw(val):
    return f"{round(val, 2):.2f}".rstrip("0").rstrip(".")


def normalize_tag_stroke(tag_text, cat, eff_scale):
    targets = TARGETS_WORLD_PX.get(cat)
    if not targets:
        return tag_text, False

    m_sw = re.search(r'stroke-width="([^"]+)"', tag_text)
    if not m_sw:
        return tag_text, False
    old_sw = float(m_sw.group(1))
    m_col = re.search(r'stroke="([^"]+)"', tag_text)
    col = m_col.group(1).upper() if m_col else ""
    is_dash = "stroke-dasharray" in tag_text

    if is_dash:
        target_world = targets["stitch"]
        new_sw = target_world / eff_scale
    elif col in RIM_COLS:
        target_world = targets["rim"]
        new_sw = target_world / eff_scale
    elif col in OUTLINE_COLS:
        # Differentiate primary outer silhouette outlines vs thin small accents (buttons/pockets/brads)
        cur_world = old_sw * eff_scale
        if cat == "scraps/outfit" and old_sw <= 1.06:
            # Small internal pocket/flap/button/bow border inside outfits -> crisp secondary weight
            target_world = 0.72
            new_sw = target_world / eff_scale
        elif cat == "terrain/light" and cur_world < 0.62:
            # Tiny brass brad / pin stroke -> secondary detail weight
            target_world = 0.72
            new_sw = target_world / eff_scale
        else:
            target_world = targets["outline"]
            new_sw = target_world / eff_scale
    else:
        # Detail / expressive strokes (mouths, brows, stems, veins, stripes, mullions):
        # clamp gently into the category's balanced world-px band to eliminate jarring outliers
        cur_world = old_sw * eff_scale
        lo = targets["detail_min"]
        hi = targets["detail_max"]
        clamped_world = max(lo, min(hi, cur_world))
        new_sw = clamped_world / eff_scale

    # Snap cleanly to 0.05 SVG increments for tidy markup
    new_sw = round(new_sw * 20) / 20.0
    if abs(new_sw - old_sw) < 0.03:
        return tag_text, False

    updated = tag_text[: m_sw.start(1)] + fmt_sw(new_sw) + tag_text[m_sw.end(1) :]
    return updated, True


def process_all(apply=True):
    changed_files = 0
    changed_strokes = 0
    for p in sorted(glob.glob(os.path.join(SVG_ROOT, "**", "*.svg"), recursive=True)):
        rel = os.path.relpath(p, SVG_ROOT)
        cat = classify_file(rel)
        if cat not in TARGETS_WORLD_PX:
            continue  # Leave sky birds & UI icons untouched

        txt = open(p, encoding="utf-8").read()
        root = ET.fromstring(txt.replace("{{TEAM_COLOR}}", "#D65A47").replace("{{TEAM_DARK}}", "#9E3829"))
        w = float(root.attrib.get("width", "64"))
        vb = root.attrib.get("viewBox", f"0 0 {w} {w}").split()
        vb_w = float(vb[2])
        vb_to_svg = w / vb_w
        eff_scale = vb_to_svg * WORLD_SCALE[cat]

        file_changed = 0

        def repl(match):
            nonlocal file_changed
            tag = match.group(0)
            new_tag, did = normalize_tag_stroke(tag, cat, eff_scale)
            if did:
                file_changed += 1
            return new_tag

        new_txt = re.sub(r"<[^>]+stroke-width=\"[^\"]+\"[^>]*>", repl, txt)
        if file_changed > 0:
            # Verify XML well-formedness before writing
            ET.fromstring(new_txt.replace("{{TEAM_COLOR}}", "#D65A47").replace("{{TEAM_DARK}}", "#9E3829"))
            if apply:
                with open(p, "w", encoding="utf-8") as fh:
                    fh.write(new_txt)
            changed_files += 1
            changed_strokes += file_changed

    mode = "Updated" if apply else "Would update"
    print(f"{mode} {changed_strokes} stroke widths across {changed_files} SVG files.")


def print_audit():
    stats = defaultdict(list)
    for p in sorted(glob.glob(os.path.join(SVG_ROOT, "**", "*.svg"), recursive=True)):
        rel = os.path.relpath(p, SVG_ROOT)
        cat = classify_file(rel)
        if cat not in WORLD_SCALE:
            continue
        txt = open(p, encoding="utf-8").read()
        root = ET.fromstring(txt.replace("{{TEAM_COLOR}}", "#D65A47").replace("{{TEAM_DARK}}", "#9E3829"))
        w = float(root.attrib.get("width", "64"))
        vb = root.attrib.get("viewBox", f"0 0 {w} {w}").split()
        vb_w = float(vb[2])
        eff_scale = (w / vb_w) * WORLD_SCALE[cat]
        for elem in root.iter():
            sw_s = elem.attrib.get("stroke-width")
            if not sw_s:
                continue
            sw = float(sw_s)
            col = (elem.attrib.get("stroke") or "").upper()
            dash = "stroke-dasharray" in elem.attrib
            kind = "stitch" if dash else ("rim" if col in RIM_COLS else ("outline" if col in OUTLINE_COLS else "detail"))
            stats[(cat, kind)].append((sw * eff_scale, sw))

    print(f'{"CATEGORY":20s} | {"KIND":8s} | {"N":4s} | {"SVG_SW":11s} | {"WORLD_PX (min..med..max)"}')
    print("-" * 82)
    for (cat, kind), arr in sorted(stats.items()):
        wpx = sorted(x[0] for x in arr)
        sws = sorted(x[1] for x in arr)
        med = wpx[len(wpx) // 2]
        print(f"{cat:20s} | {kind:8s} | {len(arr):4d} | {sws[0]:4.2f}..{sws[-1]:4.2f} | {wpx[0]:4.2f} .. {med:4.2f} .. {wpx[-1]:4.2f} px")


if __name__ == "__main__":
    apply = "--dry-run" not in sys.argv
    if "--audit-only" not in sys.argv:
        process_all(apply=apply)
    print_audit()
