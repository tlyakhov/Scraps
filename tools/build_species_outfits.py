#!/usr/bin/env python3
"""
Generates 60 bespoke, species-tailored paper-cutout outfit SVGs
(10 Scrap species x 6 outfit accessories) in true side-profile perspective
for quadrupeds and 3/4-profile perspective for bipeds, locked 1:1 to each
species' exact body.svg silhouette with symmetric 12px bleed padding.

Also optionally renders a 10x6 composite contact sheet PNG via rsvg-convert
so every species x outfit pairing can be visually inspected in full rig context.
"""

import json
import math
import os
import re
import subprocess
import sys
import xml.etree.ElementTree as ET

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
MANIFEST_PATH = os.path.join(ROOT, "assets", "manifest.json")
PAD = 12  # Symmetric SVG bleed margin on all 4 sides (keeps origin 0.5,0.5 locked 1:1 to body.svg!)

OUTFIT_IDS = ["vest", "overalls", "striped_tee", "hoodie", "tutu", "belt"]

# Exact geometric profiles extracted from each species' live assets/svg/scraps/<sp>/body.svg
# Coordinates are in each species' native body.svg coordinate space.
SPECIES_BODIES = {
    "capybara": {
        "kind": "quad",
        "w": 82, "h": 58,
        "body_d": "M5,31 L11,11 L28,5 L59,7 L76,17 L77,35 L68,51 L19,52 L7,44 Z",
        "x0": 7, "x1": 76, "y0": 6, "y1": 52,
        "back_x": 16, "front_x": 68,
        "neck_x": 62, "neck_y": 13, "chest_x": 75, "chest_y": 28,
        "waist_x": 38, "hip_x": 27,
        "hood_anchor": (42, 8),
        "tutu_top_off": 5.5,
        "dome": False, "tall_neck": False,
    },
    "giraffe": {
        "kind": "quad",
        "w": 78, "h": 64,
        "body_d": "M7,41 L16,32 L60,32 L68,41 L66,55 L56,59 L16,59 L5,53 Z",
        "neck_d": "M44,37 L50,4 L64,6 L63,40 Z",
        "x0": 6, "x1": 68, "y0": 32, "y1": 59,
        "back_x": 16, "front_x": 61,
        "neck_x": 54, "neck_y": 31, "chest_x": 67, "chest_y": 43,
        "waist_x": 37, "hip_x": 26,
        "neck_collar": [(45, 29), (63, 30), (63, 37), (44, 36)],
        "hood_anchor": (42, 31),
        "dome": False, "tall_neck": True,
    },
    "dog": {
        "kind": "quad",
        "w": 78, "h": 48,
        "body_d": "M7,21 L17,7 L60,7 L71,19 L69,36 L58,43 L19,43 L6,34 Z",
        "x0": 7, "x1": 71, "y0": 7, "y1": 43,
        "back_x": 16, "front_x": 63,
        "neck_x": 58, "neck_y": 10, "chest_x": 70, "chest_y": 24,
        "waist_x": 37, "hip_x": 26,
        "hood_anchor": (44, 9),
        "dome": False, "tall_neck": False,
    },
    "cat": {
        "kind": "quad",
        "w": 74, "h": 46,
        "body_d": "M6,33 L12,11 L29,6 L53,6 L68,18 L66,35 L55,42 L18,42 Z",
        "x0": 7, "x1": 68, "y0": 6, "y1": 42,
        "back_x": 15, "front_x": 60,
        "neck_x": 56, "neck_y": 10, "chest_x": 67, "chest_y": 24,
        "waist_x": 36, "hip_x": 26,
        "hood_anchor": (42, 8),
        "dome": False, "tall_neck": False,
    },
    "zebra": {
        "kind": "quad",
        "w": 76, "h": 56,
        "body_d": "M7,30 L15,21 L59,21 L66,31 L63,47 L54,53 L16,53 L6,44 Z",
        "neck_d": "M44,39 L48,7 L64,10 L63,41 Z",
        "x0": 6, "x1": 66, "y0": 21, "y1": 53,
        "back_x": 15, "front_x": 59,
        "neck_x": 54, "neck_y": 20, "chest_x": 65, "chest_y": 33,
        "waist_x": 36, "hip_x": 25,
        "neck_collar": [(45, 18), (63, 20), (63, 27), (44, 25)],
        "hood_anchor": (41, 20),
        "dome": False, "tall_neck": True,
    },
    "armadillo": {
        "kind": "quad",
        "w": 72, "h": 58,
        "body_d": "M5,44 L12,20 L25,7 L47,7 L60,20 L67,44 L61,53 L11,53 Z",
        "x0": 6, "x1": 66, "y0": 7, "y1": 53,
        "back_x": 15, "front_x": 58,
        "neck_x": 54, "neck_y": 21, "chest_x": 65, "chest_y": 38,
        "waist_x": 33, "hip_x": 23,
        "hood_anchor": (37, 13),
        "tutu_top_off": 10.0,
        "dome": True, "tall_neck": False,
    },
    "fox": {
        "kind": "quad",
        "w": 74, "h": 44,
        "body_d": "M7,20 L17,6 L57,6 L68,18 L65,33 L54,39 L18,39 L6,30 Z",
        "x0": 7, "x1": 68, "y0": 6, "y1": 39,
        "back_x": 16, "front_x": 60,
        "neck_x": 55, "neck_y": 9, "chest_x": 67, "chest_y": 22,
        "waist_x": 36, "hip_x": 25,
        "hood_anchor": (42, 8),
        "dome": False, "tall_neck": False,
    },
    "bear": {
        "kind": "biped",
        "w": 90, "h": 48,
        "body_d": "M23,6 L45,3 L67,6 L83,19 L79,38 L64,44 L26,44 L11,38 L7,19 Z",
        "x0": 7, "x1": 83, "y0": 3, "y1": 44,
        "mid_x": 49.0,  # 3/4 view chest center shifted right (matches belly cx=48)
        "sh_l": 23, "sh_r": 67, "sh_y": 6,
        "arm_l": (22, 15), "arm_r": (68, 15),
        "waist_y": 30, "hip_l": 12, "hip_r": 78,
        "pear": False,
    },
    "sloth": {
        "kind": "biped",
        "w": 84, "h": 46,
        "body_d": "M22,6 L42,3 L62,6 L77,19 L73,36 L59,43 L25,43 L11,36 L7,19 Z",
        "x0": 7, "x1": 77, "y0": 3, "y1": 43,
        "mid_x": 45.5,  # 3/4 view chest center shifted right (matches belly cx=45)
        "sh_l": 22, "sh_r": 62, "sh_y": 6,
        "arm_l": (21, 13), "arm_r": (63, 13),
        "waist_y": 29, "hip_l": 12, "hip_r": 72,
        "pear": False,
    },
    "kangaroo": {
        "kind": "biped",
        "w": 86, "h": 52,
        "body_d": "M26,5 L43,3 L60,5 L75,20 L77,39 L63,48 L23,48 L9,39 L11,20 Z",
        "x0": 9, "x1": 77, "y0": 3, "y1": 48,
        "mid_x": 46.5,  # 3/4 view chest center shifted right (matches belly cx=46)
        "sh_l": 26, "sh_r": 60, "sh_y": 5,
        "arm_l": (22, 16), "arm_r": (64, 16),
        "waist_y": 33, "hip_l": 10, "hip_r": 76,
        "pear": True,
    },
}


def f(v):
    return f"{v:.2f}".rstrip("0").rstrip(".")


def paper_stroke(d, rim=True, shadow=True, sw=2.15):
    parts = []
    if rim:
        parts.append(
            f'  <path d="{d}" fill="none" stroke="#FFFDF5" stroke-width="1.85" '
            f'opacity="0.44" transform="translate(0.55,0.55)"/>'
        )
    parts.append(
        f'  <path d="{d}" fill="none" stroke="#362217" stroke-width="{f(sw)}" '
        f'stroke-linejoin="round" opacity="0.46"/>'
    )
    return "\n".join(parts)


def paper_shape(d, fill, rim=True, shadow=True, shadow_off=(1.3, 1.7), sw=2.15):
    parts = []
    if shadow:
        sx, sy = shadow_off
        parts.append(
            f'  <path d="{d}" fill="#26170E" opacity="0.20" transform="translate({f(sx)},{f(sy)})"/>'
        )
    parts.append(f'  <path d="{d}" fill="{fill}"/>')
    parts.append(paper_stroke(d, rim=rim, shadow=False, sw=sw))
    return "\n".join(parts)


def wrap_svg(spec, inner, defs="", clip_id=None):
    W = spec["w"] + PAD * 2
    H = spec["h"] + PAD * 2
    extra_defs = []
    if clip_id:
        neck_path = f'<path d="{spec["neck_d"]}"/>' if spec.get("neck_d") else ""
        extra_defs.append(
            f'  <clipPath id="{clip_id}"><path d="{spec["body_d"]}"/>{neck_path}</clipPath>'
        )
    if defs:
        extra_defs.append(defs)
    defs_block = "<defs>\n" + "\n".join(extra_defs) + "\n</defs>\n" if extra_defs else ""
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {H}" width="{W}" height="{H}">\n'
        f"{defs_block}"
        f'<g transform="translate({PAD},{PAD})">\n'
        f"{inner}\n"
        f"</g>\n"
        f"</svg>\n"
    )


# ==============================================================================
#  QUADRUPED SIDE-PROFILE OUTFITS (Facing Right, 7 bespoke silhouettes)
# ==============================================================================

def quad_vest(sp, s):
    cid = f"clip_{sp}_vest"
    x0, x1, y0, y1 = s["x0"], s["x1"], s["y0"], s["y1"]
    bw, bh = x1 - x0, y1 - y0
    # Tailored side-view field vest covering back & flank, opening toward the chest (right)
    lx = x0 + bw * (0.14 if s["dome"] else 0.13)
    rx = x1 - bw * (0.14 if s["dome"] else 0.11)
    bot_y = y1 - bh * (0.14 if s["dome"] else 0.12)
    top_y = y0 - 2
    # Main garment silhouette inside body clip (curves cleanly around rear hip and chest)
    if s["dome"]:
        garment = (
            f"M{f(lx)},{f(y0-1)} L{f(rx-2)},{f(y0-1)} "
            f"Q{f(rx+6)},{f(y0+bh*0.50)} {f(rx-1)},{f(bot_y)} "
            f"Q{f(x0+bw*0.50)},{f(bot_y+3.5)} {f(lx-2)},{f(bot_y-1)} "
            f"Q{f(lx-5)},{f(y0+bh*0.52)} {f(lx)},{f(y0-1)} Z"
        )
    else:
        garment = (
            f"M{f(lx)},{f(top_y)} L{f(rx)},{f(top_y)} "
            f"Q{f(rx+3.5)},{f(y0+bh*0.44)} {f(rx-2)},{f(bot_y)} "
            f"Q{f(x0+bw*0.48)},{f(bot_y+3.0)} {f(lx+2)},{f(bot_y-1.5)} "
            f"Q{f(lx-4)},{f(y0+bh*0.48)} {f(lx)},{f(top_y)} Z"
        )

    # Front chest collar/lapel on the RIGHT side (facing direction!)
    lapel_top_x = rx - bw * 0.16
    lapel_top_y = y0 + bh * (0.20 if s["dome"] else 0.05)
    lapel_mid_x = rx + bw * 0.02
    lapel_mid_y = y0 + bh * (0.50 if s["dome"] else 0.42)
    lapel_bot_x = rx - bw * 0.13
    lapel_bot_y = y0 + bh * (0.56 if s["dome"] else 0.48)
    lapel = (
        f"M{f(lapel_top_x)},{f(lapel_top_y)} "
        f"L{f(lapel_top_x+9)},{f(lapel_top_y+2)} "
        f"L{f(lapel_mid_x)},{f(lapel_mid_y)} "
        f"L{f(lapel_bot_x)},{f(lapel_bot_y)} Z"
    )

    # Tall-neck species (giraffe, zebra) get a crisp collar wrapping around lower neck base
    neck_collar_svg = ""
    if s["tall_neck"]:
        c0, c1, c2, c3 = s["neck_collar"]
        cd = f"M{f(c0[0])},{f(c0[1])} L{f(c1[0])},{f(c1[1])} L{f(c2[0])},{f(c2[1])} L{f(c3[0])},{f(c3[1])} Z"
        neck_collar_svg = f'  <path d="{cd}" fill="{{{{TEAM_DARK}}}}"/>\n' + paper_stroke(cd, rim=False, sw=1.1)

    # Side-view flank patch pocket with flap & dashed cardstock stitching
    px = x0 + bw * 0.31
    py = y0 + bh * (0.44 if s["dome"] else 0.37)
    pw = bw * 0.24
    ph = bh * 0.31
    pocket = f"M{f(px)},{f(py)} L{f(px+pw)},{f(py)} L{f(px+pw-1)},{f(py+ph)} Q{f(px+pw*0.5)},{f(py+ph+2.2)} {f(px+1)},{f(py+ph)} Z"
    flap = f"M{f(px-0.8)},{f(py-0.5)} L{f(px+pw+0.8)},{f(py-0.5)} L{f(px+pw-0.4)},{f(py+ph*0.36)} L{f(px+0.4)},{f(py+ph*0.36)} Z"

    # Two foreshortened brass buttons near the right chest edge
    bx = rx - bw * 0.08
    b1y = y0 + bh * (0.58 if s["dome"] else 0.50)
    b2y = y0 + bh * (0.74 if s["dome"] else 0.70)

    # Top spine rim highlight & lower belly shadow for 3D cylindrical wrap
    hi_band = (
        f"M{f(lx)},{f(y0)} L{f(rx)},{f(y0)} L{f(rx)},{f(y0+bh*0.26)} L{f(lx)},{f(y0+bh*0.26)} Z"
    )
    lo_band = (
        f"M{f(lx)},{f(bot_y-bh*0.18)} L{f(rx)},{f(bot_y-bh*0.18)} L{f(rx)},{f(bot_y+4)} L{f(lx)},{f(bot_y+4)} Z"
    )

    inner = f"""  <g clip-path="url(#{cid})">
    <path d="{garment}" fill="#26170E" opacity="0.20" transform="translate(1.2,1.6)"/>
    <path d="{garment}" fill="{{{{TEAM_COLOR}}}}"/>
    <path d="{hi_band}" fill="#FFFDF6" opacity="0.22"/>
    <path d="{lo_band}" fill="#2C180C" opacity="0.16"/>
{neck_collar_svg}    <path d="{lapel}" fill="{{{{TEAM_DARK}}}}"/>
    <path d="{lapel}" fill="none" stroke="#362217" stroke-width="1.05" stroke-linejoin="round" opacity="0.45"/>
    <path d="M{f(lx+3)},{f(bot_y-2.2)} Q{f(x0+bw*0.50)},{f(bot_y+1.2)} {f(rx-4)},{f(bot_y-2.5)}" fill="none" stroke="#FAF2E0" stroke-width="1.15" stroke-dasharray="2.6,2.1" stroke-linecap="round" opacity="0.72"/>
    <path d="{garment}" fill="none" stroke="#362217" stroke-width="1.35" stroke-linejoin="round" opacity="0.46"/>
    <path d="{pocket}" fill="#26170E" opacity="0.18" transform="translate(0.9,1.2)"/>
    <path d="{pocket}" fill="{{{{TEAM_DARK}}}}"/>
    <path d="{pocket}" fill="none" stroke="#FAF2E0" stroke-width="0.95" stroke-dasharray="2.2,1.9" opacity="0.62"/>
    <path d="{flap}" fill="{{{{TEAM_COLOR}}}}"/>
    <path d="{flap}" fill="none" stroke="#362217" stroke-width="1.0" opacity="0.45"/>
    <circle cx="{f(bx)}" cy="{f(b1y)}" r="2.1" fill="#F2C14E" stroke="#6E4A1E" stroke-width="0.7"/>
    <circle cx="{f(bx-0.6)}" cy="{f(b2y)}" r="2.1" fill="#F2C14E" stroke="#6E4A1E" stroke-width="0.7"/>
  </g>
  <path d="{s['body_d']}" fill="none" stroke="#362217" stroke-width="1.15" stroke-linejoin="round" opacity="0.24"/>"""
    return wrap_svg(s, inner, clip_id=cid)


def quad_overalls(sp, s):
    cid = f"clip_{sp}_overalls"
    x0, x1, y0, y1 = s["x0"], s["x1"], s["y0"], s["y1"]
    bw, bh = x1 - x0, y1 - y0
    # Side-profile farmhand denim overalls: covers hindquarters/lower barrel + forward diagonal shoulder strap!
    defs = (
        f'  <linearGradient id="dn_{sp}" x1="10%" y1="5%" x2="90%" y2="95%">'
        f'<stop offset="0%" stop-color="#7696B2"/><stop offset="52%" stop-color="#537899"/>'
        f'<stop offset="100%" stop-color="#3E5C78"/></linearGradient>\n'
        f'  <linearGradient id="dn2_{sp}" x1="10%" y1="5%" x2="90%" y2="95%">'
        f'<stop offset="0%" stop-color="#64839E"/><stop offset="100%" stop-color="#3A536C"/></linearGradient>'
    )
    mid_y = y0 + bh * (0.44 if s["dome"] else 0.36)
    rear_x = x0 + bw * 0.08
    front_bib_x = x1 - bw * (0.20 if s["dome"] else 0.16)
    # Lower/rear denim saddle body wrapping rump and belly
    denim_body = (
        f"M{f(rear_x)},{f(y0+bh*0.24)} "
        f"Q{f(x0+bw*0.30)},{f(y0+bh*0.18)} {f(x0+bw*0.44)},{f(mid_y)} "
        f"L{f(front_bib_x)},{f(mid_y+bh*0.04)} "
        f"Q{f(front_bib_x+4)},{f(y0+bh*0.72)} {f(front_bib_x-2)},{f(y1+1)} "
        f"L{f(rear_x)},{f(y1+1)} Z"
    )
    # Diagonal shoulder strap going from rear upper back forward over chest/neck base
    st_x0, st_y0 = x0 + bw * 0.34, y0 + bh * (0.28 if s["dome"] else 0.22)
    st_x1, st_y1 = x1 - bw * (0.14 if s["dome"] else 0.10), y0 + bh * (0.26 if s["dome"] else 0.10)
    strap_w = 5.4
    strap = (
        f"M{f(st_x0)},{f(st_y0)} "
        f"Q{f((st_x0+st_x1)*0.5)},{f(min(st_y0,st_y1)-3)} {f(st_x1)},{f(st_y1)} "
        f"L{f(st_x1+2)},{f(st_y1+strap_w)} "
        f"Q{f((st_x0+st_x1)*0.5)},{f(min(st_y0,st_y1)+strap_w-2)} {f(st_x0+1)},{f(st_y0+strap_w)} Z"
    )
    # Secondary belly-to-chest strap connecting bib to neck collar
    chest_strap = (
        f"M{f(front_bib_x-5)},{f(mid_y+2)} "
        f"L{f(st_x1-2)},{f(st_y1+1)} "
        f"L{f(st_x1+4)},{f(st_y1+3)} "
        f"L{f(front_bib_x+1)},{f(mid_y+5)} Z"
    )

    # Stitched denim side pocket + team-color kerchief corner peeking out!
    px = x0 + bw * 0.24
    py = y0 + bh * (0.52 if s["dome"] else 0.46)
    pw = bw * 0.25
    ph = bh * 0.33
    pocket = f"M{f(px)},{f(py)} L{f(px+pw)},{f(py)} L{f(px+pw-1.5)},{f(py+ph)} Q{f(px+pw*0.5)},{f(py+ph+2.5)} {f(px+1.5)},{f(py+ph)} Z"
    kerchief = f"M{f(px+pw*0.48)},{f(py)} L{f(px+pw*0.78)},{f(py-4.5)} L{f(px+pw*0.92)},{f(py)} Z"

    # Brass overall buttons at strap junctions
    b1x, b1y = st_x0 + 2.5, st_y0 + 3.2
    b2x, b2y = front_bib_x - 2.5, mid_y + 3.6

    inner = f"""  <g clip-path="url(#{cid})">
    <path d="{strap}" fill="#26170E" opacity="0.20" transform="translate(1.0,1.4)"/>
    <path d="{strap}" fill="url(#dn2_{sp})"/>
    <path d="{strap}" fill="none" stroke="#362217" stroke-width="1.2" opacity="0.45"/>
    <path d="{chest_strap}" fill="url(#dn2_{sp})"/>
    <path d="{chest_strap}" fill="none" stroke="#362217" stroke-width="1.15" opacity="0.45"/>
    <path d="{denim_body}" fill="#26170E" opacity="0.20" transform="translate(1.2,1.6)"/>
    <path d="{denim_body}" fill="url(#dn_{sp})"/>
    <path d="{denim_body}" fill="none" stroke="#FFFDF5" stroke-width="1.2" opacity="0.34" transform="translate(0.5,0.5)"/>
    <path d="{denim_body}" fill="none" stroke="#362217" stroke-width="1.35" stroke-linejoin="round" opacity="0.46"/>
    <path d="{kerchief}" fill="{{{{TEAM_COLOR}}}}" stroke="#362217" stroke-width="0.9" opacity="0.92"/>
    <path d="{pocket}" fill="#446480" stroke="#362217" stroke-width="1.0" opacity="0.88"/>
    <path d="{pocket}" fill="none" stroke="#E8D2A4" stroke-width="1.05" stroke-dasharray="2.3,1.9" opacity="0.85"/>
    <path d="M{f(rear_x+4)},{f(y1-3.2)} Q{f(x0+bw*0.44)},{f(y1-0.5)} {f(front_bib_x-4)},{f(y1-3.2)}" fill="none" stroke="#E8D2A4" stroke-width="1.2" stroke-dasharray="2.8,2.2" stroke-linecap="round" opacity="0.85"/>
    <circle cx="{f(b1x)}" cy="{f(b1y)}" r="2.2" fill="#F2C14E" stroke="#6E4A1E" stroke-width="0.7"/>
    <circle cx="{f(b2x)}" cy="{f(b2y)}" r="2.3" fill="#F2C14E" stroke="#6E4A1E" stroke-width="0.7"/>
  </g>"""
    return wrap_svg(s, inner, defs=defs, clip_id=cid)


def quad_striped_tee(sp, s):
    cid = f"clip_{sp}_tee"
    x0, x1, y0, y1 = s["x0"], s["x1"], s["y0"], s["y1"]
    bw, bh = x1 - x0, y1 - y0
    defs = (
        f'  <linearGradient id="cr_{sp}" x1="12%" y1="6%" x2="88%" y2="94%">'
        f'<stop offset="0%" stop-color="#FDF9F0"/><stop offset="55%" stop-color="#FAF4E7"/>'
        f'<stop offset="100%" stop-color="#D7CEC0"/></linearGradient>'
    )
    lx = x0 + bw * (0.14 if s["dome"] else 0.13)
    rx = x1 - bw * (0.11 if s["dome"] else 0.08)
    bot_y = y1 - bh * 0.06
    shirt = (
        f"M{f(lx)},{f(y0-2)} L{f(rx+3)},{f(y0-2)} "
        f"Q{f(rx+6)},{f(y0+bh*0.5)} {f(rx-2)},{f(bot_y)} "
        f"Q{f(x0+bw*0.48)},{f(bot_y+3)} {f(lx+1)},{f(bot_y-1)} "
        f"Q{f(lx-5)},{f(y0+bh*0.5)} {f(lx)},{f(y0-2)} Z"
    )
    # Circumferential Breton sailor stripes wrapping VERTICALLY around the horizontal barrel
    # (gently bowed forward/rightward for authentic 3D cylindrical volume!)
    stripes = []
    n_stripes = 4
    span = (rx - lx) * 0.84
    start_x = lx + (rx - lx) * 0.10
    stripe_w = max(3.6, span / (n_stripes * 2.05))
    bow = 5.5 if s["dome"] else 4.2
    for i in range(n_stripes):
        sx = start_x + i * (span / n_stripes)
        sd = (
            f"M{f(sx)},{f(y0-3)} "
            f"Q{f(sx+bow)},{f(y0+bh*0.5)} {f(sx)},{f(y1+3)} "
            f"L{f(sx+stripe_w)},{f(y1+3)} "
            f"Q{f(sx+stripe_w+bow)},{f(y0+bh*0.5)} {f(sx+stripe_w)},{f(y0-3)} Z"
        )
        stripes.append(f'    <path d="{sd}" fill="{{{{TEAM_COLOR}}}}" opacity="0.94"/>')

    # Ribbed sailor collar wrapping the neck opening (right side, or rising on tall-neck species)
    if s["tall_neck"]:
        c0, c1, c2, c3 = s["neck_collar"]
        neck_sleeve = (
            f"M{f(c0[0]-1)},{f(c0[1]-3)} L{f(c1[0]+1)},{f(c1[1]-3)} "
            f"L{f(c2[0]+1)},{f(c2[1]+3)} L{f(c3[0]-1)},{f(c3[1]+3)} Z"
        )
        collar_svg = (
            f'    <path d="{neck_sleeve}" fill="url(#cr_{sp})"/>\n'
            f'    <path d="M{f(c0[0]-1)},{f(c0[1]-1)} L{f(c1[0]+1)},{f(c1[1]-1)} L{f(c1[0]+1)},{f(c1[1]+2.8)} L{f(c0[0]-1)},{f(c0[1]+2.8)} Z" fill="{{{{TEAM_DARK}}}}"/>'
        )
    else:
        collar_d = (
            f"M{f(rx-4)},{f(y0-2)} Q{f(rx+3)},{f(y0+bh*0.44)} {f(rx-5)},{f(bot_y+1)} "
            f"L{f(rx)},{f(bot_y+1)} Q{f(rx+7)},{f(y0+bh*0.44)} {f(rx+1)},{f(y0-2)} Z"
        )
        collar_svg = f'    <path d="{collar_d}" fill="{{{{TEAM_DARK}}}}"/>'

    # Rear ribbed waist hem cuff on the left
    cuff_d = (
        f"M{f(lx-2)},{f(y0-2)} Q{f(lx+2.5)},{f(y0+bh*0.5)} {f(lx-1)},{f(bot_y+1)} "
        f"L{f(lx+3.2)},{f(bot_y+1)} Q{f(lx+6.5)},{f(y0+bh*0.5)} {f(lx+2.2)},{f(y0-2)} Z"
    )
    stripes_svg = "\n".join(stripes)
    hi_band = f"M{f(lx)},{f(y0)} L{f(rx+3)},{f(y0)} L{f(rx+3)},{f(y0+bh*0.24)} L{f(lx)},{f(y0+bh*0.24)} Z"
    lo_band = f"M{f(lx)},{f(y1-bh*0.20)} L{f(rx+3)},{f(y1-bh*0.20)} L{f(rx+3)},{f(y1+3)} L{f(lx)},{f(y1+3)} Z"

    inner = f"""  <g clip-path="url(#{cid})">
    <path d="{shirt}" fill="#26170E" opacity="0.18" transform="translate(1.2,1.6)"/>
    <path d="{shirt}" fill="url(#cr_{sp})"/>
{stripes_svg}
{collar_svg}
    <path d="{cuff_d}" fill="{{{{TEAM_DARK}}}}" opacity="0.88"/>
    <path d="{hi_band}" fill="#FFFDF6" opacity="0.24"/>
    <path d="{lo_band}" fill="#2C180C" opacity="0.14"/>
    <path d="{shirt}" fill="none" stroke="#362217" stroke-width="1.35" stroke-linejoin="round" opacity="0.46"/>
  </g>"""
    return wrap_svg(s, inner, defs=defs, clip_id=cid)


def quad_hoodie(sp, s):
    cid = f"clip_{sp}_hoodie"
    x0, x1, y0, y1 = s["x0"], s["x1"], s["y0"], s["y1"]
    bw, bh = x1 - x0, y1 - y0
    lx = x0 + bw * (0.13 if s["dome"] else 0.12)
    rx = x1 - bw * (0.10 if s["dome"] else 0.06)
    bot_y = y1 - bh * 0.06
    body_g = (
        f"M{f(lx)},{f(y0-2)} L{f(rx+3)},{f(y0-2)} "
        f"Q{f(rx+6)},{f(y0+bh*0.48)} {f(rx-2)},{f(bot_y)} "
        f"Q{f(x0+bw*0.48)},{f(bot_y+3)} {f(lx+1)},{f(bot_y-1)} "
        f"Q{f(lx-5)},{f(y0+bh*0.50)} {f(lx)},{f(y0-2)} Z"
    )
    # Ribbed rear waist band
    cuff = (
        f"M{f(lx-2)},{f(y0-2)} Q{f(lx+2.5)},{f(y0+bh*0.5)} {f(lx-1)},{f(bot_y+2)} "
        f"L{f(lx+4.2)},{f(bot_y+2)} Q{f(lx+7.5)},{f(y0+bh*0.5)} {f(lx+3.2)},{f(y0-2)} Z"
    )
    # Cozy side-view flank kangaroo pocket with diagonal entry
    px = x0 + bw * 0.34
    py = y0 + bh * (0.50 if s["dome"] else 0.44)
    pw = bw * 0.27
    ph = bh * 0.34
    pocket = (
        f"M{f(px+3)},{f(py)} L{f(px+pw)},{f(py+1.5)} "
        f"L{f(px+pw-2)},{f(py+ph)} Q{f(px+pw*0.5)},{f(py+ph+2.5)} {f(px)},{f(py+ph-1)} Z"
    )

    # Signature folded paper hood resting naturally BEHIND the neck on the upper back!
    # Drawn OUTSIDE the clipPath so the folded hood rises slightly off the spine like real paper!
    hx, hy = s["hood_anchor"]
    if s["tall_neck"]:
        hood_outer = (
            f"M{f(hx+15)},{f(hy-4)} Q{f(hx+4)},{f(hy-10)} {f(hx-10)},{f(hy-2)} "
            f"Q{f(hx-16)},{f(hy+3)} {f(hx-7)},{f(hy+8)} "
            f"Q{f(hx+4)},{f(hy+9)} {f(hx+16)},{f(hy+3)} Z"
        )
        hood_fold = (
            f"M{f(hx+11)},{f(hy-1)} Q{f(hx+1)},{f(hy-5)} {f(hx-8)},{f(hy+2)} "
            f"Q{f(hx+2)},{f(hy+5)} {f(hx+13)},{f(hy+2)} Z"
        )
        ds_x, ds_y = hx + 17, hy + 2
    elif s["dome"]:
        hood_outer = (
            f"M{f(hx+11)},{f(hy+3)} Q{f(hx+1)},{f(hy-10)} {f(hx-13)},{f(hy-5)} "
            f"Q{f(hx-19)},{f(hy+1)} {f(hx-10)},{f(hy+7)} "
            f"Q{f(hx+1)},{f(hy+10)} {f(hx+12)},{f(hy+8)} Z"
        )
        hood_fold = (
            f"M{f(hx+7)},{f(hy+4)} Q{f(hx-2)},{f(hy-4)} {f(hx-10)},{f(hy)} "
            f"Q{f(hx-3)},{f(hy+6)} {f(hx+8)},{f(hy+6)} Z"
        )
        ds_x, ds_y = s["neck_x"] + 2, s["neck_y"] + 8
    else:
        hood_outer = (
            f"M{f(hx+12)},{f(hy+1)} Q{f(hx+2)},{f(hy-10)} {f(hx-13)},{f(hy-5)} "
            f"Q{f(hx-19)},{f(hy+1)} {f(hx-10)},{f(hy+6)} "
            f"Q{f(hx+1)},{f(hy+9)} {f(hx+13)},{f(hy+6)} Z"
        )
        hood_fold = (
            f"M{f(hx+8)},{f(hy+2)} Q{f(hx-2)},{f(hy-4)} {f(hx-10)},{f(hy)} "
            f"Q{f(hx-3)},{f(hy+5)} {f(hx+9)},{f(hy+4)} Z"
        )
        ds_x, ds_y = min(x1 - 4, s["neck_x"] + 4), y0 + 9

    # Cute cream drawstrings dangling cleanly down the front chest (right side)
    ds_len = max(8.5, bh * 0.28)
    drawstrings = (
        f'  <path d="M{f(ds_x)},{f(ds_y)} Q{f(ds_x+2.2)},{f(ds_y+ds_len*0.55)} {f(ds_x+1.0)},{f(ds_y+ds_len)}" '
        f'fill="none" stroke="#FAF4E6" stroke-width="1.8" stroke-linecap="round"/>\n'
        f'  <path d="M{f(ds_x-2.6)},{f(ds_y+1)} Q{f(ds_x-1.2)},{f(ds_y+ds_len*0.55)} {f(ds_x-2.0)},{f(ds_y+ds_len*0.88)}" '
        f'fill="none" stroke="#EFE6D2" stroke-width="1.6" stroke-linecap="round"/>\n'
        f'  <circle cx="{f(ds_x+1.0)}" cy="{f(ds_y+ds_len)}" r="1.4" fill="#FAF4E6"/>'
    )

    hi_band = f"M{f(lx)},{f(y0)} L{f(rx+3)},{f(y0)} L{f(rx+3)},{f(y0+bh*0.24)} L{f(lx)},{f(y0+bh*0.24)} Z"
    lo_band = f"M{f(lx)},{f(y1-bh*0.20)} L{f(rx+3)},{f(y1-bh*0.20)} L{f(rx+3)},{f(y1+3)} L{f(lx)},{f(y1+3)} Z"

    inner = f"""  <g clip-path="url(#{cid})">
    <path d="{body_g}" fill="#26170E" opacity="0.20" transform="translate(1.2,1.6)"/>
    <path d="{body_g}" fill="{{{{TEAM_COLOR}}}}"/>
    <path d="{hi_band}" fill="#FFFDF6" opacity="0.20"/>
    <path d="{lo_band}" fill="#2C180C" opacity="0.16"/>
    <path d="{cuff}" fill="{{{{TEAM_DARK}}}}" opacity="0.88"/>
    <path d="{pocket}" fill="#26170E" opacity="0.18" transform="translate(0.9,1.2)"/>
    <path d="{pocket}" fill="{{{{TEAM_DARK}}}}"/>
    <path d="{pocket}" fill="none" stroke="#FAF2E0" stroke-width="1.0" stroke-dasharray="2.3,1.9" opacity="0.62"/>
    <path d="{body_g}" fill="none" stroke="#362217" stroke-width="1.35" stroke-linejoin="round" opacity="0.46"/>
  </g>
{paper_shape(hood_outer, "{{TEAM_COLOR}}", shadow_off=(1.1, 1.4), sw=1.25)}
  <path d="{hood_fold}" fill="{{{{TEAM_DARK}}}}" opacity="0.72"/>
{drawstrings}"""
    return wrap_svg(s, inner, clip_id=cid)


def quad_tutu(sp, s):
    x0, x1, y0, y1 = s["x0"], s["x1"], s["y0"], s["y1"]
    bw, bh = x1 - x0, y1 - y0
    # True side-profile ballet tutu: vertical ribbon waistband around the rear waist/hips,
    # with layered origami-pleated pink skirt petals flaring backward & outward around the hindquarters!
    defs = (
        f'  <linearGradient id="tu1_{sp}" x1="10%" y1="6%" x2="90%" y2="94%">'
        f'<stop offset="0%" stop-color="#F8C8D2"/><stop offset="55%" stop-color="#F1A9BA"/>'
        f'<stop offset="100%" stop-color="#C98395"/></linearGradient>\n'
        f'  <linearGradient id="tu2_{sp}" x1="10%" y1="6%" x2="90%" y2="94%">'
        f'<stop offset="0%" stop-color="#FDE4EA"/><stop offset="100%" stop-color="#F5BCC9"/></linearGradient>'
    )
    wx = s["hip_x"] + 6.5  # Waistband center x (just ahead of hips)
    top_y = y0 + s.get("tutu_top_off", 1.5)
    bot_y = y1 - 1.5
    mid_y = (top_y + bot_y) * 0.5
    flare_x = x0 - 4.0  # Flared origami skirt edge extends gracefully past the rump!
    top_flare_y = top_y - 2.8
    bot_flare_y = bot_y + 5.2

    # Outer scalloped origami pleated skirt fanning backward from the waistband
    p1y = top_flare_y + (bot_flare_y - top_flare_y) * 0.22
    p2y = top_flare_y + (bot_flare_y - top_flare_y) * 0.50
    p3y = top_flare_y + (bot_flare_y - top_flare_y) * 0.78
    outer_skirt = (
        f"M{f(wx-1)},{f(top_y)} "
        f"L{f(flare_x+4)},{f(top_flare_y)} "
        f"Q{f(flare_x-3)},{f(p1y-2)} {f(flare_x+1.5)},{f(p1y+2)} "
        f"Q{f(flare_x-5)},{f(p2y)} {f(flare_x+1.5)},{f(p3y-2)} "
        f"Q{f(flare_x-3)},{f(p3y+3)} {f(flare_x+5)},{f(bot_flare_y)} "
        f"L{f(wx-1)},{f(bot_y)} "
        f"Q{f(wx+3)},{f(mid_y)} {f(wx-1)},{f(top_y)} Z"
    )

    # Inner lighter pleated ruffle layer
    ix = flare_x + 5.5
    inner_skirt = (
        f"M{f(wx-0.5)},{f(top_y+2.5)} "
        f"L{f(ix+3)},{f(top_flare_y+4.5)} "
        f"Q{f(ix-2)},{f(p1y+1)} {f(ix+2)},{f(p2y-2)} "
        f"Q{f(ix-3)},{f(p2y+3)} {f(ix+2)},{f(p3y)} "
        f"L{f(ix+4)},{f(bot_flare_y-4.5)} "
        f"L{f(wx-0.5)},{f(bot_y-2.5)} "
        f"Q{f(wx+2.5)},{f(mid_y)} {f(wx-0.5)},{f(top_y+2.5)} Z"
    )

    # Origami radial pleat highlight lines radiating from waistband
    pleats = "\n".join([
        f'  <line x1="{f(wx)}" y1="{f(top_y+4)}" x2="{f(flare_x+4)}" y2="{f(p1y)}" stroke="#FFFDF8" stroke-width="1.1" opacity="0.65"/>',
        f'  <line x1="{f(wx+1)}" y1="{f(mid_y)}" x2="{f(flare_x+1)}" y2="{f(p2y)}" stroke="#D48499" stroke-width="1.0" opacity="0.45"/>',
        f'  <line x1="{f(wx)}" y1="{f(bot_y-4)}" x2="{f(flare_x+4)}" y2="{f(p3y)}" stroke="#FFFDF8" stroke-width="1.1" opacity="0.55"/>',
    ])

    # Curved vertical ribbon cinch waistband wrapping around the waist
    band = (
        f"M{f(wx-2.4)},{f(top_y-1.2)} "
        f"Q{f(wx+2.6)},{f(mid_y)} {f(wx-2.4)},{f(bot_y+1.2)} "
        f"L{f(wx+3.4)},{f(bot_y+1.2)} "
        f"Q{f(wx+8.4)},{f(mid_y)} {f(wx+3.4)},{f(top_y-1.2)} Z"
    )
    # Cute paper rosette bow on the flank of the waistband
    bow_x = wx + 3.2
    bow_y = mid_y - 2.0
    bow = (
        f'  <path d="M{f(bow_x)},{f(bow_y)} L{f(bow_x-4.2)},{f(bow_y-3.4)} L{f(bow_x-3.8)},{f(bow_y+3.2)} Z" fill="#FAF4E6" stroke="#362217" stroke-width="0.9" opacity="0.95"/>\n'
        f'  <path d="M{f(bow_x)},{f(bow_y)} L{f(bow_x+4.2)},{f(bow_y-3.2)} L{f(bow_x+3.8)},{f(bow_y+3.4)} Z" fill="#FAF4E6" stroke="#362217" stroke-width="0.9" opacity="0.95"/>\n'
        f'  <circle cx="{f(bow_x)}" cy="{f(bow_y)}" r="2.2" fill="#FFFDF6" stroke="#362217" stroke-width="0.85"/>'
    )

    inner = f"""{paper_shape(outer_skirt, f"url(#tu1_{sp})", shadow_off=(1.4, 1.8), sw=1.3)}
  <path d="{inner_skirt}" fill="url(#tu2_{sp})" opacity="0.90"/>
  <path d="{inner_skirt}" fill="none" stroke="#C78094" stroke-width="0.9" opacity="0.45"/>
{pleats}
{paper_shape(band, "{{TEAM_COLOR}}", shadow_off=(1.1, 1.4), sw=1.25)}
{bow}"""
    return wrap_svg(s, inner, defs=defs)


def quad_belt(sp, s):
    x0, x1, y0, y1 = s["x0"], s["x1"], s["y0"], s["y1"]
    bw, bh = x1 - x0, y1 - y0
    # True side-profile explorer saddle-cinch belt: vertical leather strap wrapping
    # around the barrel midsection + brass buckle + side leather expedition pouch!
    defs = (
        f'  <linearGradient id="bl1_{sp}" x1="12%" y1="6%" x2="88%" y2="94%">'
        f'<stop offset="0%" stop-color="#967259"/><stop offset="52%" stop-color="#6E4A32"/>'
        f'<stop offset="100%" stop-color="#533522"/></linearGradient>\n'
        f'  <linearGradient id="bl2_{sp}" x1="12%" y1="6%" x2="88%" y2="94%">'
        f'<stop offset="0%" stop-color="#AD886B"/><stop offset="52%" stop-color="#8B6143"/>'
        f'<stop offset="100%" stop-color="#69462F"/></linearGradient>\n'
        f'  <linearGradient id="br_{sp}" x1="10%" y1="6%" x2="90%" y2="94%">'
        f'<stop offset="0%" stop-color="#FCE08D"/><stop offset="52%" stop-color="#F2C14E"/>'
        f'<stop offset="100%" stop-color="#BA8E30"/></linearGradient>'
    )
    cx = s["waist_x"] + 2.0
    top_y = y0 + (1.5 if s["dome"] else -0.5)
    bot_y = y1 + 0.5
    mid_y = (top_y + bot_y) * 0.5
    bow = 4.6 if s["dome"] else 3.8
    sw = 7.4  # Leather strap width

    # Vertical curved saddle strap wrapping from spine to belly
    strap = (
        f"M{f(cx-sw*0.5)},{f(top_y)} "
        f"Q{f(cx-sw*0.5+bow)},{f(mid_y)} {f(cx-sw*0.5)},{f(bot_y)} "
        f"Q{f(cx)},{f(bot_y+1.8)} {f(cx+sw*0.5)},{f(bot_y)} "
        f"Q{f(cx+sw*0.5+bow)},{f(mid_y)} {f(cx+sw*0.5)},{f(top_y)} "
        f"Q{f(cx)},{f(top_y-1.6)} {f(cx-sw*0.5)},{f(top_y)} Z"
    )
    # Dashed leather saddle stitch running down the center of the strap
    stitch = f"M{f(cx)},{f(top_y+2.5)} Q{f(cx+bow)},{f(mid_y)} {f(cx)},{f(bot_y-2.5)}"

    # Team-colored keeper loop right above the buckle
    ky = mid_y - 8.5
    kx = cx + bow * 0.85
    keeper = f"M{f(kx-4.5)},{f(ky)} L{f(kx+4.5)},{f(ky)} L{f(kx+4.5)},{f(ky+3.6)} L{f(kx-4.5)},{f(ky+3.6)} Z"

    # Gleaming brass buckle on the flank of the vertical strap
    bkx = cx + bow * 0.96
    bky = mid_y - 1.5
    buckle = f"M{f(bkx-5.4)},{f(bky-4.4)} L{f(bkx+5.4)},{f(bky-4.4)} L{f(bkx+5.4)},{f(bky+4.4)} L{f(bkx-5.4)},{f(bky+4.4)} Z"
    buckle_in = f"M{f(bkx-2.8)},{f(bky-2.1)} L{f(bkx+2.8)},{f(bky-2.1)} L{f(bkx+2.8)},{f(bky+2.1)} L{f(bkx-2.8)},{f(bky+2.1)} Z"

    # Stitched leather explorer pouch hanging behind the strap on the side flank
    px = cx - sw * 0.5 - 10.5
    py = mid_y + 0.5
    pw, ph = 11.5, 11.5
    pouch = (
        f"M{f(px+1)},{f(py)} L{f(px+pw-1)},{f(py)} "
        f"L{f(px+pw)},{f(py+ph-2)} Q{f(px+pw*0.5)},{f(py+ph+1.5)} {f(px)},{f(py+ph-2)} Z"
    )
    flap = (
        f"M{f(px-0.5)},{f(py-0.4)} L{f(px+pw+0.5)},{f(py-0.4)} "
        f"L{f(px+pw-0.5)},{f(py+5.2)} Q{f(px+pw*0.5)},{f(py+6.8)} {f(px+0.5)},{f(py+5.2)} Z"
    )

    inner = f"""{paper_shape(strap, f"url(#bl1_{sp})", shadow_off=(1.3, 1.6), sw=1.3)}
  <path d="{stitch}" fill="none" stroke="#E8D2A4" stroke-width="0.95" stroke-dasharray="2.4,2.1" opacity="0.68"/>
{paper_shape(pouch, f"url(#bl2_{sp})", shadow_off=(1.1, 1.5), sw=1.2)}
  <path d="{flap}" fill="url(#bl1_{sp})" stroke="#362217" stroke-width="1.05" opacity="0.92"/>
  <circle cx="{f(px+pw*0.5)}" cy="{f(py+4.8)}" r="1.45" fill="#F2C14E" stroke="#6E4A1E" stroke-width="0.6"/>
  <path d="{keeper}" fill="{{{{TEAM_COLOR}}}}" stroke="#362217" stroke-width="1.0" opacity="0.95"/>
{paper_shape(buckle, f"url(#br_{sp})", shadow_off=(0.9, 1.2), sw=1.15)}
  <path d="{buckle_in}" fill="#6E4A32"/>
  <line x1="{f(bkx-3.8)}" y1="{f(bky)}" x2="{f(bkx+0.8)}" y2="{f(bky)}" stroke="#FCE08D" stroke-width="1.5" stroke-linecap="round"/>"""
    return wrap_svg(s, inner, defs=defs)


# ==============================================================================
#  BIPED 3/4-PROFILE OUTFITS (Facing slightly Right: bear, sloth, kangaroo)
# ==============================================================================

def biped_vest(sp, s):
    cid = f"clip_{sp}_vest"
    x0, x1, y0, y1 = s["x0"], s["x1"], s["y0"], s["y1"]
    bw, bh = x1 - x0, y1 - y0
    mx = s["mid_x"]  # Shifted right for 3/4 view!
    alx, aly = s["arm_l"]
    arx, ary = s["arm_r"]
    # Tailored 3/4 vest: wraps over shoulders, cuts cleanly around near & far armholes,
    # and opens at a 3/4 right-shifted V-neck!
    vx_l = mx - 13.5
    vx_r = mx + 10.5
    v_bot_y = y0 + bh * 0.48
    hem_y = y1 - 2.5

    vest_d = (
        f"M{f(s['sh_l']-1)},{f(y0)} L{f(vx_l)},{f(y0)} "
        f"L{f(mx)},{f(v_bot_y)} "
        f"L{f(vx_r)},{f(y0)} L{f(s['sh_r']+2)},{f(y0)} "
        f"Q{f(arx-3)},{f(ary+5)} {f(x1+2)},{f(ary+10)} "
        f"L{f(x1+2)},{f(hem_y)} "
        f"Q{f(mx)},{f(hem_y+5)} {f(x0-2)},{f(hem_y)} "
        f"L{f(x0-2)},{f(aly+10)} "
        f"Q{f(alx+4)},{f(aly+5)} {f(s['sh_l']-1)},{f(y0)} Z"
    )
    lapel_l = f"M{f(vx_l-3)},{f(y0)} L{f(mx)},{f(v_bot_y)} L{f(mx-7)},{f(v_bot_y+3.5)} L{f(vx_l-9)},{f(y0+6)} Z"
    lapel_r = f"M{f(vx_r+2.5)},{f(y0)} L{f(mx)},{f(v_bot_y)} L{f(mx+6)},{f(v_bot_y+3)} L{f(vx_r+7.5)},{f(y0+6)} Z"

    # Near-left welt pocket (foreshortened naturally on the wider left flank!)
    px = x0 + bw * 0.19
    py = y0 + bh * 0.62
    pw = bw * 0.21
    ph = bh * 0.20
    pocket = f"M{f(px)},{f(py)} L{f(px+pw)},{f(py+1)} L{f(px+pw-1)},{f(py+ph)} L{f(px+1)},{f(py+ph-0.5)} Z"

    inner = f"""  <g clip-path="url(#{cid})">
    <path d="{vest_d}" fill="#26170E" opacity="0.20" transform="translate(1.2,1.6)"/>
    <path d="{vest_d}" fill="{{{{TEAM_COLOR}}}}"/>
    <path d="M{f(x0)},{f(y0)} L{f(mx)},{f(y0)} L{f(mx)},{f(y1)} L{f(x0)},{f(y1)} Z" fill="#FFFDF6" opacity="0.16"/>
    <path d="M{f(mx)},{f(y0)} L{f(x1)},{f(y0)} L{f(x1)},{f(y1)} L{f(mx)},{f(y1)} Z" fill="#2C180C" opacity="0.12"/>
    <path d="{lapel_l}" fill="{{{{TEAM_DARK}}}}"/>
    <path d="{lapel_r}" fill="{{{{TEAM_DARK}}}}"/>
    <line x1="{f(mx)}" y1="{f(v_bot_y)}" x2="{f(mx)}" y2="{f(hem_y+3)}" stroke="{{{{TEAM_DARK}}}}" stroke-width="1.9"/>
    <path d="M{f(x0+6)},{f(hem_y-2)} Q{f(mx)},{f(hem_y+2.5)} {f(x1-6)},{f(hem_y-2)}" fill="none" stroke="#FAF2E0" stroke-width="1.15" stroke-dasharray="2.6,2.1" opacity="0.68"/>
    <path d="{pocket}" fill="{{{{TEAM_DARK}}}}" stroke="#362217" stroke-width="0.95" opacity="0.90"/>
    <path d="{pocket}" fill="none" stroke="#FAF2E0" stroke-width="0.9" stroke-dasharray="2.1,1.8" opacity="0.60"/>
    <circle cx="{f(mx+3.6)}" cy="{f(v_bot_y+6.5)}" r="2.1" fill="#F2C14E" stroke="#6E4A1E" stroke-width="0.7"/>
    <circle cx="{f(mx+3.6)}" cy="{f(v_bot_y+14.5)}" r="2.1" fill="#F2C14E" stroke="#6E4A1E" stroke-width="0.7"/>
    <path d="{vest_d}" fill="none" stroke="#362217" stroke-width="1.35" stroke-linejoin="round" opacity="0.46"/>
  </g>
  <path d="{s['body_d']}" fill="none" stroke="#362217" stroke-width="1.1" stroke-linejoin="round" opacity="0.22"/>"""
    return wrap_svg(s, inner, clip_id=cid)


def biped_overalls(sp, s):
    cid = f"clip_{sp}_overalls"
    x0, x1, y0, y1 = s["x0"], s["x1"], s["y0"], s["y1"]
    bw, bh = x1 - x0, y1 - y0
    mx = s["mid_x"]
    defs = (
        f'  <linearGradient id="bdn_{sp}" x1="12%" y1="6%" x2="88%" y2="94%">'
        f'<stop offset="0%" stop-color="#7696B2"/><stop offset="52%" stop-color="#537899"/>'
        f'<stop offset="100%" stop-color="#3E5C78"/></linearGradient>\n'
        f'  <linearGradient id="bdn2_{sp}" x1="12%" y1="6%" x2="88%" y2="94%">'
        f'<stop offset="0%" stop-color="#64839E"/><stop offset="100%" stop-color="#3A536C"/></linearGradient>'
    )
    # 3/4 asymmetric straps: near-left strap slightly wider, far-right slightly narrower
    sl_x = mx - 16.5
    sr_x = mx + 10.0
    bib_y = y0 + bh * 0.36
    waist_y = y0 + bh * 0.54
    strap_l = f"M{f(sl_x)},{f(y0-1)} L{f(sl_x+6.4)},{f(y0-1)} L{f(sl_x+7.4)},{f(bib_y+4)} L{f(sl_x+0.8)},{f(bib_y+4)} Z"
    strap_r = f"M{f(sr_x)},{f(y0-1)} L{f(sr_x+5.4)},{f(y0-1)} L{f(sr_x+4.8)},{f(bib_y+4)} L{f(sr_x-0.6)},{f(bib_y+4)} Z"

    # High chest bib + wide lower pants hugging exact 3/4 torso hips
    pants = (
        f"M{f(sl_x-1)},{f(bib_y)} Q{f(mx)},{f(bib_y+2.5)} {f(sr_x+6.2)},{f(bib_y)} "
        f"L{f(sr_x+7.5)},{f(waist_y)} L{f(x1+2)},{f(waist_y-1)} "
        f"L{f(x1+2)},{f(y1+2)} L{f(x0-2)},{f(y1+2)} "
        f"L{f(x0-2)},{f(waist_y-1)} L{f(sl_x-2.5)},{f(waist_y)} Z"
    )
    # Chest bib pocket centered on 3/4 chest midline + subtle team-color bandana/tab
    pw, ph = 18.0, 10.5
    px, py = mx - pw * 0.5, bib_y + 5.5
    pocket = f"M{f(px)},{f(py)} L{f(px+pw)},{f(py)} L{f(px+pw-1)},{f(py+ph)} Q{f(mx)},{f(py+ph+2.5)} {f(px+1)},{f(py+ph)} Z"
    tab = f"M{f(px+pw*0.62)},{f(py)} L{f(px+pw*0.85)},{f(py-4.2)} L{f(px+pw*0.95)},{f(py)} Z"

    inner = f"""  <g clip-path="url(#{cid})">
    <path d="{strap_l}" fill="url(#bdn2_{sp})" stroke="#362217" stroke-width="1.2" opacity="0.96"/>
    <path d="{strap_r}" fill="url(#bdn2_{sp})" stroke="#362217" stroke-width="1.2" opacity="0.96"/>
    <path d="{pants}" fill="#26170E" opacity="0.20" transform="translate(1.2,1.6)"/>
    <path d="{pants}" fill="url(#bdn_{sp})"/>
    <path d="M{f(x0)},{f(y0)} L{f(mx)},{f(y0)} L{f(mx)},{f(y1)} L{f(x0)},{f(y1)} Z" fill="#FFFDF6" opacity="0.14"/>
    <path d="M{f(mx)},{f(y0)} L{f(x1)},{f(y0)} L{f(x1)},{f(y1)} L{f(mx)},{f(y1)} Z" fill="#2C180C" opacity="0.12"/>
    <path d="{pants}" fill="none" stroke="#362217" stroke-width="1.35" stroke-linejoin="round" opacity="0.46"/>
    <path d="{tab}" fill="{{{{TEAM_COLOR}}}}" stroke="#362217" stroke-width="0.9" opacity="0.95"/>
    <path d="{pocket}" fill="#446480" stroke="#362217" stroke-width="1.0" opacity="0.90"/>
    <path d="{pocket}" fill="none" stroke="#E8D2A4" stroke-width="1.0" stroke-dasharray="2.3,1.9" opacity="0.85"/>
    <path d="M{f(x0+8)},{f(y1-4.5)} Q{f(mx)},{f(y1-0.5)} {f(x1-8)},{f(y1-4.5)}" fill="none" stroke="#E8D2A4" stroke-width="1.25" stroke-dasharray="2.8,2.2" stroke-linecap="round" opacity="0.88"/>
    <circle cx="{f(sl_x+3.6)}" cy="{f(bib_y+2.4)}" r="2.3" fill="#F2C14E" stroke="#6E4A1E" stroke-width="0.7"/>
    <circle cx="{f(sr_x+2.4)}" cy="{f(bib_y+2.4)}" r="2.2" fill="#F2C14E" stroke="#6E4A1E" stroke-width="0.7"/>
  </g>"""
    return wrap_svg(s, inner, defs=defs, clip_id=cid)


def biped_striped_tee(sp, s):
    cid = f"clip_{sp}_tee"
    x0, x1, y0, y1 = s["x0"], s["x1"], s["y0"], s["y1"]
    bw, bh = x1 - x0, y1 - y0
    mx = s["mid_x"]
    defs = (
        f'  <linearGradient id="bcr_{sp}" x1="12%" y1="6%" x2="88%" y2="94%">'
        f'<stop offset="0%" stop-color="#FDF9F0"/><stop offset="55%" stop-color="#FAF4E7"/>'
        f'<stop offset="100%" stop-color="#D7CEC0"/></linearGradient>'
    )
    hem_y = y1 - 3.5
    shirt = (
        f"M{f(x0-2)},{f(y0-1)} L{f(x1+2)},{f(y0-1)} L{f(x1+2)},{f(hem_y)} "
        f"Q{f(mx)},{f(hem_y+4.5)} {f(x0-2)},{f(hem_y)} Z"
    )
    # Gently curved 3D horizontal Breton stripes (bowing slightly down across the round 3/4 belly!)
    stripes = []
    for frac in (0.24, 0.48, 0.72):
        sy = y0 + bh * frac
        sh = 4.6
        sd = (
            f"M{f(x0-3)},{f(sy)} Q{f(mx)},{f(sy+3.6)} {f(x1+3)},{f(sy)} "
            f"L{f(x1+3)},{f(sy+sh)} Q{f(mx)},{f(sy+sh+3.6)} {f(x0-3)},{f(sy+sh)} Z"
        )
        stripes.append(f'    <path d="{sd}" fill="{{{{TEAM_COLOR}}}}" opacity="0.95"/>')

    # 3/4 boat-neck ribbed collar shifted slightly right
    collar = (
        f"M{f(mx-15)},{f(y0-1)} Q{f(mx)},{f(y0+8.5)} {f(mx+13)},{f(y0-1)} "
        f"L{f(mx+16)},{f(y0-1)} Q{f(mx)},{f(y0+12.5)} {f(mx-18)},{f(y0-1)} Z"
    )
    stripes_svg = "\n".join(stripes)
    inner = f"""  <g clip-path="url(#{cid})">
    <path d="{shirt}" fill="url(#bcr_{sp})"/>
{stripes_svg}
    <path d="{collar}" fill="{{{{TEAM_DARK}}}}"/>
    <path d="M{f(x0)},{f(y0)} L{f(mx)},{f(y0)} L{f(mx)},{f(y1)} L{f(x0)},{f(y1)} Z" fill="#FFFDF6" opacity="0.16"/>
    <path d="M{f(mx)},{f(y0)} L{f(x1)},{f(y0)} L{f(x1)},{f(y1)} L{f(mx)},{f(y1)} Z" fill="#2C180C" opacity="0.12"/>
    <path d="{shirt}" fill="none" stroke="#362217" stroke-width="1.35" stroke-linejoin="round" opacity="0.46"/>
  </g>"""
    return wrap_svg(s, inner, defs=defs, clip_id=cid)


def biped_hoodie(sp, s):
    cid = f"clip_{sp}_hoodie"
    x0, x1, y0, y1 = s["x0"], s["x1"], s["y0"], s["y1"]
    bw, bh = x1 - x0, y1 - y0
    mx = s["mid_x"]
    hem_y = y1 - 2.0
    body_g = (
        f"M{f(x0-2)},{f(y0-1)} L{f(x1+2)},{f(y0-1)} L{f(x1+2)},{f(hem_y)} "
        f"Q{f(mx)},{f(hem_y+4)} {f(x0-2)},{f(hem_y)} Z"
    )
    # Ribbed bottom waistband
    rib = (
        f"M{f(x0-2)},{f(hem_y-4.5)} Q{f(mx)},{f(hem_y-1.0)} {f(x1+2)},{f(hem_y-4.5)} "
        f"L{f(x1+2)},{f(y1+2)} L{f(x0-2)},{f(y1+2)} Z"
    )
    # Cozy 3/4 kangaroo front pocket centered on right-shifted belly midline
    pw = bw * 0.42
    ph = bh * 0.28
    px = mx - pw * 0.50
    py = y0 + bh * 0.55
    pocket = (
        f"M{f(px+3.5)},{f(py)} L{f(px+pw-3.5)},{f(py)} "
        f"L{f(px+pw)},{f(py+ph)} Q{f(mx)},{f(py+ph+3)} {f(px)},{f(py+ph)} Z"
    )
    # Draped hood collar around shoulders (drawn cleanly over neckline, framing the shoulders)
    hood_rim = (
        f"M{f(mx-24)},{f(y0+4)} Q{f(mx-18)},{f(y0-4)} {f(mx-2)},{f(y0-3)} "
        f"Q{f(mx+15)},{f(y0-3)} {f(mx+21)},{f(y0+4)} "
        f"Q{f(mx)},{f(y0+15)} {f(mx-24)},{f(y0+4)} Z"
    )
    hood_inner = f"M{f(mx-17)},{f(y0+4)} Q{f(mx)},{f(y0+12)} {f(mx+15)},{f(y0+4)}"

    # Cream drawstrings dangling slightly right of center clearly below the chin
    ds_y0 = y0 + 10.5
    ds_y1 = y0 + 22.5
    drawstrings = (
        f'  <path d="M{f(mx-4.2)},{f(ds_y0)} Q{f(mx-5.5)},{f((ds_y0+ds_y1)*0.5)} {f(mx-4.8)},{f(ds_y1)}" fill="none" stroke="#FAF4E6" stroke-width="2.0" stroke-linecap="round"/>\n'
        f'  <path d="M{f(mx+4.0)},{f(ds_y0)} Q{f(mx+5.2)},{f((ds_y0+ds_y1)*0.5)} {f(mx+4.4)},{f(ds_y1-1.2)}" fill="none" stroke="#FAF4E6" stroke-width="2.0" stroke-linecap="round"/>\n'
        f'  <circle cx="{f(mx-4.8)}" cy="{f(ds_y1)}" r="1.4" fill="#FAF4E6"/>\n'
        f'  <circle cx="{f(mx+4.4)}" cy="{f(ds_y1-1.2)}" r="1.4" fill="#FAF4E6"/>'
    )

    inner = f"""  <g clip-path="url(#{cid})">
    <path d="{body_g}" fill="{{{{TEAM_COLOR}}}}"/>
    <path d="M{f(x0)},{f(y0)} L{f(mx)},{f(y0)} L{f(mx)},{f(y1)} L{f(x0)},{f(y1)} Z" fill="#FFFDF6" opacity="0.16"/>
    <path d="M{f(mx)},{f(y0)} L{f(x1)},{f(y0)} L{f(x1)},{f(y1)} L{f(mx)},{f(y1)} Z" fill="#2C180C" opacity="0.12"/>
    <path d="{rib}" fill="{{{{TEAM_DARK}}}}" opacity="0.86"/>
    <path d="{pocket}" fill="#26170E" opacity="0.18" transform="translate(0.9,1.2)"/>
    <path d="{pocket}" fill="{{{{TEAM_DARK}}}}"/>
    <path d="{pocket}" fill="none" stroke="#FAF2E0" stroke-width="1.0" stroke-dasharray="2.4,2.0" opacity="0.62"/>
    <path d="{body_g}" fill="none" stroke="#362217" stroke-width="1.35" stroke-linejoin="round" opacity="0.46"/>
  </g>
{paper_shape(hood_rim, "{{TEAM_COLOR}}", shadow_off=(1.0, 1.3), sw=1.2)}
  <path d="{hood_inner}" fill="none" stroke="{{{{TEAM_DARK}}}}" stroke-width="2.6" stroke-linecap="round"/>
{drawstrings}"""
    return wrap_svg(s, inner, clip_id=cid)


def biped_tutu(sp, s):
    x0, x1, y0, y1 = s["x0"], s["x1"], s["y0"], s["y1"]
    bw, bh = x1 - x0, y1 - y0
    mx = s["mid_x"]
    wy = s["waist_y"]
    hl, hr = s["hip_l"], s["hip_r"]
    defs = (
        f'  <linearGradient id="btu1_{sp}" x1="10%" y1="6%" x2="90%" y2="94%">'
        f'<stop offset="0%" stop-color="#F8C8D2"/><stop offset="55%" stop-color="#F1A9BA"/>'
        f'<stop offset="100%" stop-color="#C98395"/></linearGradient>\n'
        f'  <linearGradient id="btu2_{sp}" x1="10%" y1="6%" x2="90%" y2="94%">'
        f'<stop offset="0%" stop-color="#FDE4EA"/><stop offset="100%" stop-color="#F5BCC9"/></linearGradient>'
    )
    # Flared 3/4 ballet tutu wrapping horizontally around the biped's exact waist/hips!
    fl_l = hl - 9.5
    fl_r = hr + 8.5
    sk_y = y1 + 5.5
    q1 = fl_l + (fl_r - fl_l) * 0.25
    q2 = mx
    q3 = fl_l + (fl_r - fl_l) * 0.75

    outer_skirt = (
        f"M{f(hl+1)},{f(wy)} Q{f(mx)},{f(wy+4)} {f(hr-1)},{f(wy)} "
        f"L{f(fl_r)},{f(sk_y-3)} "
        f"Q{f((q3+fl_r)*0.5)},{f(sk_y+4.5)} {f(q3)},{f(sk_y-0.5)} "
        f"Q{f((q2+q3)*0.5)},{f(sk_y+6.0)} {f(q2)},{f(sk_y+1.0)} "
        f"Q{f((q1+q2)*0.5)},{f(sk_y+6.0)} {f(q1)},{f(sk_y-0.5)} "
        f"Q{f((fl_l+q1)*0.5)},{f(sk_y+4.5)} {f(fl_l)},{f(sk_y-3)} Z"
    )
    inner_skirt = (
        f"M{f(hl+4)},{f(wy+1)} Q{f(mx)},{f(wy+4.5)} {f(hr-4)},{f(wy+1)} "
        f"L{f(fl_r-5)},{f(sk_y-6)} "
        f"Q{f(q3)},{f(sk_y+1)} {f(q2)},{f(sk_y-2)} "
        f"Q{f(q1)},{f(sk_y+1)} {f(fl_l+5)},{f(sk_y-6)} Z"
    )
    pleats = "\n".join([
        f'  <line x1="{f(mx-16)}" y1="{f(wy+3)}" x2="{f(q1)}" y2="{f(sk_y-1)}" stroke="#FFFDF8" stroke-width="1.1" opacity="0.65"/>',
        f'  <line x1="{f(mx)}" y1="{f(wy+4)}" x2="{f(q2)}" y2="{f(sk_y+1)}" stroke="#D48499" stroke-width="1.0" opacity="0.45"/>',
        f'  <line x1="{f(mx+14)}" y1="{f(wy+3)}" x2="{f(q3)}" y2="{f(sk_y-1)}" stroke="#FFFDF8" stroke-width="1.1" opacity="0.58"/>',
    ])
    # Curved 3D waistband following waist contour
    band = (
        f"M{f(hl-1)},{f(wy-3.4)} Q{f(mx)},{f(wy+1.6)} {f(hr+1)},{f(wy-3.4)} "
        f"L{f(hr+1)},{f(wy+2.6)} Q{f(mx)},{f(wy+7.6)} {f(hl-1)},{f(wy+2.6)} Z"
    )
    # Cream paper bow at 3/4 waist center
    by = wy + 1.8
    bow = (
        f'  <path d="M{f(mx)},{f(by)} L{f(mx-5.5)},{f(by-3.5)} L{f(mx-5.0)},{f(by+3.5)} Z" fill="#FAF4E6" stroke="#362217" stroke-width="0.9"/>\n'
        f'  <path d="M{f(mx)},{f(by)} L{f(mx+5.5)},{f(by-3.5)} L{f(mx+5.0)},{f(by+3.5)} Z" fill="#FAF4E6" stroke="#362217" stroke-width="0.9"/>\n'
        f'  <circle cx="{f(mx)}" cy="{f(by)}" r="2.4" fill="#FFFDF6" stroke="#362217" stroke-width="0.85"/>'
    )

    inner = f"""{paper_shape(outer_skirt, f"url(#btu1_{sp})", shadow_off=(1.4, 1.8), sw=1.3)}
  <path d="{inner_skirt}" fill="url(#btu2_{sp})" opacity="0.90"/>
  <path d="{inner_skirt}" fill="none" stroke="#C78094" stroke-width="0.9" opacity="0.45"/>
{pleats}
{paper_shape(band, "{{TEAM_COLOR}}", shadow_off=(1.1, 1.4), sw=1.25)}
{bow}"""
    return wrap_svg(s, inner, defs=defs)


def biped_belt(sp, s):
    x0, x1, y0, y1 = s["x0"], s["x1"], s["y0"], s["y1"]
    mx = s["mid_x"]
    wy = s["waist_y"]
    hl, hr = s["hip_l"], s["hip_r"]
    defs = (
        f'  <linearGradient id="bbl1_{sp}" x1="12%" y1="6%" x2="88%" y2="94%">'
        f'<stop offset="0%" stop-color="#967259"/><stop offset="52%" stop-color="#6E4A32"/>'
        f'<stop offset="100%" stop-color="#533522"/></linearGradient>\n'
        f'  <linearGradient id="bbl2_{sp}" x1="12%" y1="6%" x2="88%" y2="94%">'
        f'<stop offset="0%" stop-color="#AD886B"/><stop offset="52%" stop-color="#8B6143"/>'
        f'<stop offset="100%" stop-color="#69462F"/></linearGradient>\n'
        f'  <linearGradient id="bbr_{sp}" x1="10%" y1="6%" x2="90%" y2="94%">'
        f'<stop offset="0%" stop-color="#FCE08D"/><stop offset="52%" stop-color="#F2C14E"/>'
        f'<stop offset="100%" stop-color="#BA8E30"/></linearGradient>'
    )
    # Curved 3/4 waist utility belt wrapping snugly from left hip to right hip
    strap = (
        f"M{f(hl-1.5)},{f(wy-4.2)} Q{f(mx)},{f(wy+1.8)} {f(hr+1.5)},{f(wy-4.2)} "
        f"L{f(hr+1.5)},{f(wy+3.6)} Q{f(mx)},{f(wy+9.6)} {f(hl-1.5)},{f(wy+3.6)} Z"
    )
    stitch = f"M{f(hl+1)},{f(wy-0.3)} Q{f(mx)},{f(wy+5.7)} {f(hr-1)},{f(wy-0.3)}"

    # Team-colored keeper loop beside buckle
    kx = mx + 9.0
    ky = wy + 2.4
    keeper = f"M{f(kx-2.2)},{f(ky-4.5)} L{f(kx+2.2)},{f(ky-4.5)} L{f(kx+2.2)},{f(ky+4.5)} L{f(kx-2.2)},{f(ky+4.5)} Z"

    # Gleaming brass buckle at 3/4 waist center
    bky = wy + 2.6
    buckle = f"M{f(mx-6.2)},{f(bky-5.4)} L{f(mx+6.2)},{f(bky-5.4)} L{f(mx+6.2)},{f(bky+5.4)} L{f(mx-6.2)},{f(bky+5.4)} Z"
    buckle_in = f"M{f(mx-3.2)},{f(bky-2.7)} L{f(mx+3.2)},{f(bky-2.7)} L{f(mx+3.2)},{f(bky+2.7)} L{f(mx-3.2)},{f(bky+2.7)} Z"

    # Explorer leather satchel pouch hanging on the near-left hip!
    px = hl + 6.5
    py = wy + 0.5
    pw, ph = 12.5, 13.0
    pouch = (
        f"M{f(px+1)},{f(py)} L{f(px+pw-1)},{f(py)} "
        f"L{f(px+pw)},{f(py+ph-2)} Q{f(px+pw*0.5)},{f(py+ph+1.5)} {f(px)},{f(py+ph-2)} Z"
    )
    flap = (
        f"M{f(px-0.5)},{f(py-0.4)} L{f(px+pw+0.5)},{f(py-0.4)} "
        f"L{f(px+pw-0.5)},{f(py+5.5)} Q{f(px+pw*0.5)},{f(py+7.2)} {f(px+0.5)},{f(py+5.5)} Z"
    )

    inner = f"""{paper_shape(strap, f"url(#bbl1_{sp})", shadow_off=(1.3, 1.6), sw=1.3)}
  <path d="{stitch}" fill="none" stroke="#E8D2A4" stroke-width="0.95" stroke-dasharray="2.5,2.1" opacity="0.68"/>
{paper_shape(pouch, f"url(#bbl2_{sp})", shadow_off=(1.1, 1.5), sw=1.2)}
  <path d="{flap}" fill="url(#bbl1_{sp})" stroke="#362217" stroke-width="1.05" opacity="0.92"/>
  <circle cx="{f(px+pw*0.5)}" cy="{f(py+5.0)}" r="1.5" fill="#F2C14E" stroke="#6E4A1E" stroke-width="0.6"/>
  <path d="{keeper}" fill="{{{{TEAM_COLOR}}}}" stroke="#362217" stroke-width="1.0" opacity="0.95"/>
{paper_shape(buckle, f"url(#bbr_{sp})", shadow_off=(0.9, 1.2), sw=1.15)}
  <path d="{buckle_in}" fill="#6E4A32"/>
  <line x1="{f(mx-4.4)}" y1="{f(bky)}" x2="{f(mx+0.6)}" y2="{f(bky)}" stroke="#FCE08D" stroke-width="1.6" stroke-linecap="round"/>"""
    return wrap_svg(s, inner, defs=defs)


GENERATORS = {
    "quad": {
        "vest": quad_vest,
        "overalls": quad_overalls,
        "striped_tee": quad_striped_tee,
        "hoodie": quad_hoodie,
        "tutu": quad_tutu,
        "belt": quad_belt,
    },
    "biped": {
        "vest": biped_vest,
        "overalls": biped_overalls,
        "striped_tee": biped_striped_tee,
        "hoodie": biped_hoodie,
        "tutu": biped_tutu,
        "belt": biped_belt,
    },
}


def generate_all():
    count = 0
    for sp, s in SPECIES_BODIES.items():
        out_dir = os.path.join(ROOT, "assets", "svg", "scraps", sp)
        os.makedirs(out_dir, exist_ok=True)
        for oid in OUTFIT_IDS:
            svg = GENERATORS[s["kind"]][oid](sp, s)
            # Validate XML well-formedness immediately
            ET.fromstring(svg.replace("{{TEAM_COLOR}}", "#D65A47").replace("{{TEAM_DARK}}", "#9E3829"))
            out_path = os.path.join(out_dir, f"outfit_{oid}.svg")
            with open(out_path, "w", encoding="utf-8") as fh:
                fh.write(svg)
            count += 1
    print(f"Generated and XML-validated {count} species-tailored outfit SVGs.")


def _inline_svg(path, prefix, tokens=None):
    txt = open(path, encoding="utf-8").read()
    if tokens:
        for k, v in tokens.items():
            txt = txt.replace(k, v)
    # Namespace IDs so multiple inlined SVGs don't collide inside one contact-sheet SVG
    ids = set(re.findall(r'\bid="([^"]+)"', txt))
    for i in ids:
        txt = txt.replace(f'id="{i}"', f'id="{prefix}_{i}"')
        txt = txt.replace(f'url(#{i})', f'url(#{prefix}_{i})')
    root = ET.fromstring(txt)
    w = float(root.attrib.get("width", "64"))
    h = float(root.attrib.get("height", "64"))
    # Strip outer <svg> tag
    m = re.search(r"<svg[^>]*>(.*)</svg>", txt, re.S)
    return w, h, m.group(1) if m else ""


def render_contact_sheet(out_png, team_color="#D65A47", team_dark="#9E3829"):
    manifest = json.load(open(MANIFEST_PATH, encoding="utf-8"))
    species_list = list(SPECIES_BODIES.keys())
    cell_w, cell_h = 150, 150
    pad_l, pad_t = 96, 48
    total_w = pad_l + cell_w * len(OUTFIT_IDS) + 20
    total_h = pad_t + cell_h * len(species_list) + 20
    tokens = {"{{TEAM_COLOR}}": team_color, "{{TEAM_DARK}}": team_dark}

    lines = [
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {total_w} {total_h}" width="{total_w}" height="{total_h}">',
        f'  <rect width="{total_w}" height="{total_h}" fill="#EFE8D8"/>',
    ]
    for ci, oid in enumerate(OUTFIT_IDS):
        cx = pad_l + ci * cell_w + cell_w * 0.5
        lines.append(
            f'  <text x="{cx}" y="30" text-anchor="middle" font-family="Trebuchet MS,sans-serif" '
            f'font-size="16" font-weight="bold" fill="#3A2A20">{oid}</text>'
        )

    uid = 0
    for ri, sp in enumerate(species_list):
        spec = manifest["scraps"][sp]
        rig = spec["rig"]
        parts = spec["parts"]
        loco = spec["locomotion"]
        cy_label = pad_t + ri * cell_h + cell_h * 0.5
        lines.append(
            f'  <text x="12" y="{cy_label+5}" font-family="Trebuchet MS,sans-serif" '
            f'font-size="15" font-weight="bold" fill="#3A2A20">{sp}</text>'
        )

        for ci, oid in enumerate(OUTFIT_IDS):
            ox = pad_l + ci * cell_w
            oy = pad_t + ri * cell_h
            lines.append(
                f'  <rect x="{ox+4}" y="{oy+4}" width="{cell_w-8}" height="{cell_h-8}" '
                f'rx="10" fill="#FAF5EA" stroke="#D5C7AE" stroke-width="1.2"/>'
            )

            def place(rel_path, x, y, anchor_x=0.5, anchor_y=0.5, scale=1.0, tok=None):
                nonlocal uid
                if not rel_path:
                    return ""
                full = os.path.join(ROOT, rel_path)
                if not os.path.exists(full):
                    return ""
                uid += 1
                w, h, inner = _inline_svg(full, f"u{uid}", tok)
                tx = x - w * anchor_x * scale
                ty = y - h * anchor_y * scale
                return f'    <g transform="translate({f(tx)},{f(ty)}) scale({f(scale)})">{inner}</g>'

            cell_parts = []
            # Exact ScrapRig draw order!
            if parts.get("tail") and rig.get("tailPos"):
                to = rig.get("tailOrigin", [0.85, 0.82])
                cell_parts.append(place(parts["tail"], rig["tailPos"][0], rig["tailPos"][1], to[0], to[1]))

            if loco == "bipedal":
                if parts.get("armBack") and rig.get("arms", {}).get("back"):
                    ax, ay = rig["arms"]["back"]
                    cell_parts.append(place(parts["armBack"], ax, ay, 0.5, 0.22))
                    if parts.get("forearmBack"):
                        cell_parts.append(place(parts["forearmBack"], ax, ay + rig["arms"].get("elbowOffset", 14), 0.5, 0.19))
                cell_parts.append(place(parts["legBack"], rig["legs"]["back"][0], rig["legs"]["back"][1], 0.5, 0.14))
                cell_parts.append(place(parts["body"], rig["bodyPos"][0], rig["bodyPos"][1], 0.5, 0.5))
                cell_parts.append(place(parts["legFront"], rig["legs"]["front"][0], rig["legs"]["front"][1], 0.5, 0.14))
            else:
                cell_parts.append(place(parts["legBack"], rig["legs"]["bBack"][0], rig["legs"]["bBack"][1], 0.5, 0.14))
                cell_parts.append(place(parts["legBack"], rig["legs"]["bFront"][0], rig["legs"]["bFront"][1], 0.5, 0.14))
                cell_parts.append(place(parts["body"], rig["bodyPos"][0], rig["bodyPos"][1], 0.5, 0.5))
                cell_parts.append(place(parts["legFront"], rig["legs"]["fBack"][0], rig["legs"]["fBack"][1], 0.5, 0.14))
                cell_parts.append(place(parts["legFront"], rig["legs"]["fFront"][0], rig["legs"]["fFront"][1], 0.5, 0.14))

            # Species-tailored Outfit locked 1:1 to bodyPos!
            outfit_rel = f"assets/svg/scraps/{sp}/outfit_{oid}.svg"
            cell_parts.append(place(outfit_rel, rig["bodyPos"][0], rig["bodyPos"][1], 0.5, 0.5, 1.0, tokens))

            # Head + idle face
            hp = rig["headPos"]
            hscale = rig.get("headScale", 1.24)
            hlift = rig.get("headLift", -4)
            fo = rig.get("faceOffset", [0, 0])
            fscale = rig.get("faceScale", 1.0)
            hx, hy = hp[0], hp[1] + hlift
            cell_parts.append(place(parts["head"], hx, hy, 0.5, 0.5, hscale))
            cell_parts.append(place(spec["faces"]["idle"][0], hx + fo[0] * hscale, hy + fo[1] * hscale, 0.5, 0.5, hscale * fscale))

            if loco == "bipedal" and parts.get("armFront") and rig.get("arms", {}).get("front"):
                ax, ay = rig["arms"]["front"]
                cell_parts.append(place(parts["armFront"], ax, ay, 0.5, 0.22))
                if parts.get("forearmFront"):
                    cell_parts.append(place(parts["forearmFront"], ax, ay + rig["arms"].get("elbowOffset", 14), 0.5, 0.19))

            # Center the 128x128 rig nicely inside the 150x150 cell
            lines.append(f'  <g transform="translate({ox+10},{oy+12}) scale(1.0)">')
            lines.extend(cell_parts)
            lines.append("  </g>")

    lines.append("</svg>")
    svg_path = out_png.replace(".png", ".svg")
    with open(svg_path, "w", encoding="utf-8") as fh:
        fh.write("\n".join(lines))
    subprocess.run(["rsvg-convert", "-w", "1400", svg_path, "-o", out_png], check=True)
    print(f"Rendered contact sheet: {out_png}")


if __name__ == "__main__":
    generate_all()
    if "--contact-sheet" in sys.argv:
        idx = sys.argv.index("--contact-sheet")
        out_png = sys.argv[idx + 1]
        render_contact_sheet(out_png)
