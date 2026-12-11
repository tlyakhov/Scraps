#!/usr/bin/env python3
"""
Generates Scraps' modular paper-cutout SVG library under assets/svg/ and assets/manifest.json.

Features:
- Distinct body proportions & locomotion modes:
  * BIPEDAL Scraps (Orangutan, Sloth, Bear): upright torsos, articulated legs + swinging arms!
  * QUADRUPED Scraps (Capybara, Giraffe, Dog, Cat, Zebra, Armadillo, Fox): species-accurate
    proportions (long low barrel Capybara with blocky snout, tall slender Giraffe, sleek Fox, etc.)
- Multi-frame animated faces (idle blink, shoot, shock, 3-frame hurt)
- Multi-frame animated accessories (propeller cap, scarf, cape, wings) with team color tokens
- Detailed multi-petal paper flowers (daisy, tulip, cosmos) + rich varied terrain props
  (pine, round & birch trees, bushes, ferns, mushroom clusters, signposts, fences, stumps,
  swaying tall grass, boulders, fossils) + sun, clouds, marine life, and FX.
"""
import json
import math
import os
import re

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ASSETS_DIR = os.path.join(ROOT, "assets")
SVG_DIR = os.path.join(ASSETS_DIR, "svg")


def write_svg(rel_path, w, h, body_markup):
    full = os.path.join(SVG_DIR, rel_path)
    os.makedirs(os.path.dirname(full), exist_ok=True)
    svg = (
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w} {h}" '
        f'width="{w}" height="{h}">\n'
        f"{body_markup}\n"
        f"</svg>\n"
    )
    with open(full, "w", encoding="utf-8") as f:
        f.write(svg)
    return f"assets/svg/{rel_path}"


def el_recolor(el, color):
    return re.sub(r'fill="[^"]*"', f'fill="{color}"', el)


def el_strip_fill(el):
    return re.sub(r'fill="[^"]*"', 'fill="none"', el)


def paper_shape(el, bevel=True, shadow=True, sdx=2, sdy=2.8, sop=0.2):
    out = []
    if shadow:
        out.append(
            f'  <g transform="translate({sdx},{sdy})" opacity="{sop}">\n'
            f"    {el_recolor(el, '#2B1D13')}\n"
            f"  </g>"
        )
    out.append(f"  {el}")
    if bevel:
        out.append(
            f'  <g opacity="0.34" fill="none" stroke="#FFFBF0" stroke-width="1.4" '
            f'transform="translate(0.7,0.7)">\n'
            f"    {el_strip_fill(el)}\n"
            f"  </g>"
        )
    return "\n".join(out)


# =============================================================================
# 1. MULTI-FRAME EXPRESSIVE FACES (ViewBox 48 x 36, centered around 24, 18)
# =============================================================================
def build_face_svgs(prefix, opts=None):
    opts = opts or {}
    sleepy = opts.get("sleepy", False)
    smile = opts.get("smile", False)
    cheek_color = opts.get("cheek", "#E89C8A")
    nose_markup = opts.get("nose", '<ellipse cx="38" cy="19" rx="4" ry="3.2" fill="#3D2B22"/>')
    whiskers = opts.get("whiskers", "")
    tongue = opts.get("tongue", False)
    eye_x = opts.get("eye_x", 22)
    eye_y = opts.get("eye_y", 14)

    cheek = f'  <ellipse cx="{eye_x - 2.5}" cy="{eye_y + 8.5}" rx="5.2" ry="3.2" fill="{cheek_color}" opacity="0.78"/>'
    tongue_idle = '  <rect x="28.5" y="23" width="7" height="7.5" rx="3.4" fill="#E57A7A"/>' if tongue else ""
    tongue_big = '  <rect x="28.5" y="23" width="7.5" height="10" rx="3.6" fill="#E57A7A"/>' if tongue else ""
    smile_idle = (
        f'  <path d="M{eye_x + 3.5},{eye_y + 10.5} Q{eye_x + 10},{eye_y + 14.5} {eye_x + 15.5},{eye_y + 9.5}" '
        f'fill="none" stroke="#4A3327" stroke-width="2.5" stroke-linecap="round"/>'
        if smile else ""
    )

    # IDLE 0 (bold readable eyes!)
    if sleepy:
        eye_idle0 = (
            f'  <rect x="{eye_x - 6.5}" y="{eye_y - 2.4}" width="13" height="4.8" rx="2.4" fill="#3B291F"/>\n'
            f'  <circle cx="{eye_x + 2.0}" cy="{eye_y - 0.6}" r="1.4" fill="#FFF9EE"/>'
        )
    else:
        eye_idle0 = (
            f'  <ellipse cx="{eye_x}" cy="{eye_y}" rx="4.3" ry="4.9" fill="#3B291F"/>\n'
            f'  <circle cx="{eye_x + 1.5}" cy="{eye_y - 1.6}" r="1.6" fill="#FFF9EE"/>'
        )
    # IDLE 1 (gentle blink)
    eye_idle1 = (
        f'  <path d="M{eye_x - 5.5},{eye_y + 1} Q{eye_x},{eye_y - 3.2} {eye_x + 5.5},{eye_y + 1}" '
        f'fill="none" stroke="#3B291F" stroke-width="3.0" stroke-linecap="round"/>'
    )

    # SHOOT 0 & 1 (determined firing brow + open yell)
    eye_shoot0 = (
        f'  <polygon points="{eye_x - 6},{eye_y - 3.8} {eye_x + 6},{eye_y - 0.2} {eye_x + 6},{eye_y + 3.8} {eye_x - 6},{eye_y + 1.4}" fill="#3B291F"/>\n'
        f'  <circle cx="{eye_x + 1.2}" cy="{eye_y + 0.6}" r="1.1" fill="#FFF9EE"/>'
    )
    eye_shoot1 = (
        f'  <polygon points="{eye_x - 6},{eye_y - 2.8} {eye_x + 6},{eye_y + 0.8} {eye_x + 6},{eye_y + 4.4} {eye_x - 6},{eye_y + 2.0}" fill="#3B291F"/>\n'
        f'  <ellipse cx="{eye_x + 8.5}" cy="{eye_y + 11.5}" rx="3.4" ry="3.1" fill="#4A3327"/>'
    )

    # SHOCK 0 & 1 (super clear wide-eyed airborne panic!)
    eye_shock0 = (
        f'  <circle cx="{eye_x}" cy="{eye_y}" r="6.4" fill="#FAF5EA"/>\n'
        f'  <circle cx="{eye_x + 0.6}" cy="{eye_y}" r="3.4" fill="#3B291F"/>\n'
        f'  <circle cx="{eye_x + 1.8}" cy="{eye_y - 1.6}" r="1.5" fill="#FFF9EE"/>\n'
        f'  <ellipse cx="{eye_x + 8.5}" cy="{eye_y + 11.5}" rx="4.0" ry="4.8" fill="#4A3327"/>'
    )
    eye_shock1 = (
        f'  <circle cx="{eye_x}" cy="{eye_y}" r="6.8" fill="#FAF5EA"/>\n'
        f'  <circle cx="{eye_x - 0.8}" cy="{eye_y + 0.6}" r="3.1" fill="#3B291F"/>\n'
        f'  <circle cx="{eye_x + 1.4}" cy="{eye_y - 1.8}" r="1.5" fill="#FFF9EE"/>\n'
        f'  <ellipse cx="{eye_x + 8.5}" cy="{eye_y + 12}" rx="4.6" ry="5.4" fill="#4A3327"/>'
    )

    # HURT 0, 1, 2 (bold, super-readable 3-frame animated hurt expressions!)
    eye_hurt0 = (
        f'  <path d="M{eye_x - 6},{eye_y - 5} L{eye_x + 4},{eye_y} L{eye_x - 6},{eye_y + 5}" '
        f'fill="none" stroke="#3B291F" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"/>\n'
        f'  <path d="M{eye_x + 3},{eye_y + 12} Q{eye_x + 8},{eye_y + 8} {eye_x + 13},{eye_y + 12.5}" '
        f'fill="none" stroke="#4A3327" stroke-width="2.8" stroke-linecap="round"/>\n'
        f'  <circle cx="{eye_x - 7.5}" cy="{eye_y + 5.5}" r="2.8" fill="#7CC2DD"/>'
    )
    eye_hurt1 = (
        f'  <path d="M{eye_x - 5.5},{eye_y - 5} L{eye_x + 5.5},{eye_y + 5} M{eye_x + 5.5},{eye_y - 5} L{eye_x - 5.5},{eye_y + 5}" '
        f'fill="none" stroke="#3B291F" stroke-width="3.5" stroke-linecap="round"/>\n'
        f'  <ellipse cx="{eye_x + 8}" cy="{eye_y + 12}" rx="5.0" ry="3.8" fill="#4A3327"/>\n'
        f'  <ellipse cx="{eye_x + 8}" cy="{eye_y + 13.5}" rx="3.0" ry="1.8" fill="#E57A7A"/>\n'
        f'  <circle cx="{eye_x - 10}" cy="{eye_y + 2}" r="3.1" fill="#7CC2DD"/>'
    )
    eye_hurt2 = (
        f'  <circle cx="{eye_x}" cy="{eye_y}" r="6.4" fill="#FAF5EA"/>\n'
        f'  <path d="M{eye_x},{eye_y} m-1.2,0 a1.8,1.8 0 1,1 3.6,0 a4.0,4.0 0 1,1 -7.6,0" '
        f'fill="none" stroke="#3B291F" stroke-width="2.4" stroke-linecap="round"/>\n'
        f'  <path d="M{eye_x + 1.5},{eye_y + 12} Q{eye_x + 5},{eye_y + 9} {eye_x + 8.5},{eye_y + 12} Q{eye_x + 12},{eye_y + 14.5} {eye_x + 14.5},{eye_y + 10.5}" '
        f'fill="none" stroke="#4A3327" stroke-width="2.6" stroke-linecap="round"/>\n'
        f'  <polygon points="{eye_x - 8.5},{eye_y - 9.5} {eye_x - 6},{eye_y - 14.5} {eye_x - 3.5},{eye_y - 9.5}" fill="#F2B44E"/>'
    )

    def make(name, eye_part, extra=""):
        content = "\n".join(x for x in [cheek, eye_part, f"  {nose_markup}", whiskers, extra] if x)
        return write_svg(f"scraps/{prefix}/face_{name}.svg", 48, 36, content)

    return {
        "idle": [
            make("idle_0", eye_idle0, "\n".join(x for x in [tongue_idle, smile_idle] if x)),
            make("idle_1", eye_idle1, "\n".join(x for x in [tongue_idle, smile_idle] if x)),
        ],
        "shoot": [make("shoot_0", eye_shoot0), make("shoot_1", eye_shoot1)],
        "shock": [make("shock_0", eye_shock0, tongue_big), make("shock_1", eye_shock1, tongue_big)],
        "hurt": [make("hurt_0", eye_hurt0), make("hurt_1", eye_hurt1), make("hurt_2", eye_hurt2)],
    }


def build_leg_svg(species, slot, w, h, color, sock_color=None, foot_flare=False):
    vw = int(w + 14)
    vh = int(h + 12)
    cx = vw / 2
    r = min(6, w / 2)
    parts = [
        paper_shape(f'<rect x="{cx - w/2:.1f}" y="3" width="{w}" height="{h}" rx="{r:.1f}" fill="{color}"/>')
    ]
    if sock_color:
        parts.append(
            f'  <rect x="{cx - w/2:.1f}" y="{3 + h - 7:.1f}" width="{w}" height="7" rx="2.5" fill="{sock_color}"/>'
        )
    if foot_flare:
        parts.append(
            paper_shape(
                f'<ellipse cx="{cx + 2.5:.1f}" cy="{3 + h - 2:.1f}" rx="{w * 0.68:.1f}" ry="4.6" fill="{sock_color or color}"/>',
                bevel=False, sdx=1, sdy=1.5
            )
        )
    return write_svg(f"scraps/{species}/{slot}.svg", vw, vh, "\n".join(parts))


def build_arm_svg(species, slot, w, h, color, hand_color=None, claws=False):
    vw = int(w + 18)
    vh = int(h + 16)
    cx = vw / 2
    r = min(6, w / 2)
    parts = [
        paper_shape(f'<rect x="{cx - w/2:.1f}" y="3" width="{w}" height="{h}" rx="{r:.1f}" fill="{color}"/>')
    ]
    if hand_color:
        parts.append(
            paper_shape(
                f'<ellipse cx="{cx + 1:.1f}" cy="{3 + h:.1f}" rx="{w * 0.62:.1f}" ry="{w * 0.56:.1f}" fill="{hand_color}"/>',
                bevel=False, sdx=1, sdy=1.5
            )
        )
    if claws:
        # Three distinct curved sloth claws at the tip!
        cy = 3 + h + 2
        parts.append(
            f'  <path d="M{cx - 3:.1f},{cy:.1f} Q{cx - 1:.1f},{cy + 8:.1f} {cx + 5:.1f},{cy + 9:.1f}" '
            f'fill="none" stroke="#F4EBDC" stroke-width="2.6" stroke-linecap="round"/>\n'
            f'  <path d="M{cx + 1:.1f},{cy:.1f} Q{cx + 4:.1f},{cy + 8:.1f} {cx + 9:.1f},{cy + 7.5:.1f}" '
            f'fill="none" stroke="#EFE4D1" stroke-width="2.6" stroke-linecap="round"/>\n'
            f'  <path d="M{cx + 4.5:.1f},{cy - 1:.1f} Q{cx + 8:.1f},{cy + 5:.1f} {cx + 11:.1f},{cy + 4:.1f}" '
            f'fill="none" stroke="#E6D9C2" stroke-width="2.3" stroke-linecap="round"/>'
        )
    return write_svg(f"scraps/{species}/{slot}.svg", vw, vh, "\n".join(parts))


# =============================================================================
# 2. ALL 10 MODULAR ANIMAL SCRAPS
#    Distinct proportions + Bipedal vs Quadruped rigs!
# =============================================================================
def generate_all_scraps():
    scraps_manifest = {}

    # -------------------------------------------------------------------------
    # 1. CAPYBARA (QUADRUPED — unmistakable low chunky barrel body + huge blocky snout!)
    # -------------------------------------------------------------------------
    sp = "capybara"
    body = write_svg(
        f"scraps/{sp}/body.svg", 98, 56,
        "\n".join([
            # Long heavy low-slung potato/barrel body
            paper_shape('<path d="M6,30 Q6,6 32,5 L70,7 Q93,10 92,31 Q91,51 50,51 Q8,51 6,30 Z" fill="#B57E52"/>'),
            # Subtle paper crease & lighter warm belly
            '  <path d="M16,22 Q48,18 82,23" fill="none" stroke="#FFFBF0" stroke-opacity="0.22" stroke-width="2"/>',
            '  <ellipse cx="48" cy="39" rx="31" ry="10" fill="#CFA178"/>',
            # Rear rump shading for chunky silhouette
            '  <path d="M8,31 Q12,12 28,9 Q18,22 20,46 Q10,44 8,31 Z" fill="#9A6842" opacity="0.45"/>',
        ])
    )
    head = write_svg(
        f"scraps/{sp}/head.svg", 74, 48,
        "\n".join([
            # Tiny rounded ears perched HIGH at back of crown
            paper_shape('<ellipse cx="18" cy="10" rx="5.5" ry="6.5" transform="rotate(-14 18 10)" fill="#8B5B39"/>', bevel=False),
            # Iconic BIG rectangular/blocky flat-topped capybara head & blunt muzzle!
            paper_shape('<path d="M8,17 Q10,6 28,6 L60,9 Q69,11 69,25 Q69,38 56,40 L18,40 Q7,38 8,17 Z" fill="#C48D60"/>'),
            # Distinct darker blunt front snout block
            '  <path d="M46,9 L60,10 Q68,12 68,25 Q68,37 56,39 L45,39 Q43,24 46,9 Z" fill="#A16E49"/>',
            # Front tiny rounded ear
            paper_shape('<ellipse cx="12" cy="11" rx="5.5" ry="7" transform="rotate(-22 12 11)" fill="#A16E49"/>', bevel=False),
            '  <ellipse cx="12" cy="12" rx="2.6" ry="3.8" transform="rotate(-22 12 12)" fill="#D8B08E"/>',
        ])
    )
    faces = build_face_svgs(sp, {
        "sleepy": True,
        "eye_x": 16,
        "eye_y": 13,
        "nose": (
            '<rect x="36" y="10" width="9.5" height="9" rx="3" fill="#4A3327"/>\n'
            '  <path d="M36,24 Q41,26 45,23" fill="none" stroke="#4A3327" stroke-width="2" stroke-linecap="round"/>'
        ),
    })
    scraps_manifest[sp] = {
        "locomotion": "quadruped",
        "gait": "waddle",
        "rigScale": 0.48,
        "parts": {
            "body": body,
            "head": head,
            "legBack": build_leg_svg(sp, "leg_back", 15, 19, "#7D5236", "#5E3D28"),
            "legFront": build_leg_svg(sp, "leg_front", 15, 18, "#9A6944", "#6B462E"),
            "tail": None,
        },
        "faces": faces,
        "rig": {
            "bodyPos": [54, 80],
            "headPos": [92, 59],
            "faceOffset": [9, 3],
            "legs": {
                "bBack": [27, 94], "bFront": [76, 94],
                "fBack": [37, 96], "fFront": [84, 96],
            },
            "anchors": {
                "back": [34, 68],
                "neck": [78, 73],
                "eye": [2, -3],
                "hat": [-2, -18],
            },
        },
    }

    # -------------------------------------------------------------------------
    # 2. GIRAFFE (QUADRUPED — super tall slender neck + extra-long legs!)
    # -------------------------------------------------------------------------
    sp = "giraffe"
    body = write_svg(
        f"scraps/{sp}/body.svg", 68, 86,
        "\n".join([
            # Tall upright slender neck rising high out of sloped shoulders
            paper_shape('<polygon points="36,56 44,2 58,4 56,60" fill="#E8BB5E"/>'),
            # Short upright mane notches along back of neck
            '  <polygon points="36,52 33,44 38,38 35,30 40,22 39,12 44,4 46,12 42,54" fill="#9A6237"/>',
            '  <polygon points="44,36 53,34 54,42 44,43" fill="#9A6237"/>',
            '  <polygon points="45,18 53,17 54,25 45,26" fill="#9A6237"/>',
            paper_shape('<rect x="7" y="52" width="50" height="28" rx="13" fill="#E8BB5E"/>'),
            '  <polygon points="16,58 25,56 27,64 17,66" fill="#9A6237"/>',
            '  <polygon points="31,63 40,61 42,69 32,71" fill="#9A6237"/>',
            '  <polygon points="13,69 21,69 20,76 12,75" fill="#9A6237"/>',
        ])
    )
    head = write_svg(
        f"scraps/{sp}/head.svg", 64, 44,
        "\n".join([
            paper_shape('<rect x="18" y="4" width="4" height="13" rx="2" fill="#C7963E"/>', bevel=False),
            '  <circle cx="20" cy="4" r="4" fill="#7D4E2D"/>',
            paper_shape('<rect x="27" y="3" width="4" height="13" rx="2" fill="#C7963E"/>', bevel=False),
            '  <circle cx="29" cy="3" r="4" fill="#7D4E2D"/>',
            paper_shape('<polygon points="17,16 4,13 9,22 18,22" fill="#D4A246"/>', bevel=False),
            paper_shape('<path d="M15,16 Q24,10 38,15 L53,21 Q57,30 48,32 L18,30 Q13,25 15,16 Z" fill="#ECC167"/>'),
            '  <ellipse cx="47" cy="26" rx="9" ry="6.5" fill="#F5E4C3"/>',
        ])
    )
    tail = write_svg(
        f"scraps/{sp}/tail.svg", 24, 24,
        "\n".join([
            paper_shape('<polygon points="20,4 6,14 8,19 22,9" fill="#D4A64A"/>', bevel=False),
            '  <ellipse cx="6" cy="17" rx="5" ry="4" transform="rotate(-22 6 17)" fill="#7D4E2D"/>',
        ])
    )
    faces = build_face_svgs(sp, {
        "eye_x": 18,
        "eye_y": 14,
        "nose": '<ellipse cx="36" cy="19" rx="2.2" ry="1.6" fill="#6B4229"/>',
    })
    scraps_manifest[sp] = {
        "locomotion": "quadruped",
        "gait": "stride",
        "rigScale": 0.50,
        "parts": {
            "body": body,
            "head": head,
            "legBack": build_leg_svg(sp, "leg_back", 8.5, 38, "#C3943E", "#6D452A"),
            "legFront": build_leg_svg(sp, "leg_front", 8.5, 38, "#E1B254", "#6D452A"),
            "tail": tail,
        },
        "faces": faces,
        "rig": {
            "bodyPos": [60, 48],
            "headPos": [85, 10],
            "faceOffset": [4, 2],
            "tailPos": [36, 72],
            "legs": {
                "bBack": [43, 76], "bFront": [72, 76],
                "fBack": [49, 76], "fFront": [77, 76],
            },
            "anchors": {
                "back": [40, 68],
                "neck": [75, 42],
                "eye": [1, -1],
                "hat": [-4, -12],
            },
        },
    }

    # -------------------------------------------------------------------------
    # 3. DOG (QUADRUPED — cheerful medium pup with floppy/perked ears & wagging tail)
    # -------------------------------------------------------------------------
    sp = "dog"
    body = write_svg(
        f"scraps/{sp}/body.svg", 70, 50,
        "\n".join([
            paper_shape('<rect x="6" y="6" width="58" height="38" rx="18" fill="#DC9B5B"/>'),
            '  <line x1="13" y1="22" x2="57" y2="22" stroke="#FFFBF0" stroke-opacity="0.24" stroke-width="2"/>',
            '  <ellipse cx="49" cy="28" rx="17" ry="15" transform="rotate(-12 49 28)" fill="#F5E8D3"/>',
        ])
    )
    head = write_svg(
        f"scraps/{sp}/head.svg", 64, 58,
        "\n".join([
            paper_shape('<polygon points="27,24 36,6 45,23" fill="#C48244"/>', bevel=False),
            paper_shape('<path d="M8,36 Q8,16 30,17 Q50,18 54,34 Q58,49 36,52 Q10,52 8,36 Z" fill="#E09F5E"/>'),
            '  <path d="M14,40 Q28,32 55,36 Q56,51 36,52 Q16,52 14,40 Z" fill="#F6EAD7"/>',
            paper_shape('<polygon points="13,24 18,5 31,21" fill="#D59352"/>', bevel=False),
            '  <polygon points="17,21 20,11 27,20" fill="#F5DFC4"/>',
        ])
    )
    tail = write_svg(
        f"scraps/{sp}/tail.svg", 28, 36,
        "\n".join([
            paper_shape('<path d="M20,32 Q4,20 12,4 Q24,2 26,18 Q28,30 20,32 Z" fill="#DF9F5E"/>'),
            '  <circle cx="15" cy="10" r="5.5" fill="#F6E8D2"/>',
        ])
    )
    faces = build_face_svgs(sp, {
        "eye_x": 19,
        "eye_y": 14,
        "tongue": True,
        "nose": '<ellipse cx="37" cy="20" rx="5.5" ry="4.2" fill="#3D2B22"/>',
    })
    scraps_manifest[sp] = {
        "locomotion": "quadruped",
        "gait": "trot",
        "rigScale": 0.46,
        "parts": {
            "body": body,
            "head": head,
            "legBack": build_leg_svg(sp, "leg_back", 12, 26, "#B8783E", "#F7EFE1"),
            "legFront": build_leg_svg(sp, "leg_front", 12, 24, "#D49252", "#F7EFE1"),
            "tail": tail,
        },
        "faces": faces,
        "rig": {
            "bodyPos": [60, 75],
            "headPos": [82, 37],
            "faceOffset": [5, 4],
            "tailPos": [34, 70],
            "legs": {
                "bBack": [43, 88], "bFront": [77, 88],
                "fBack": [50, 90], "fFront": [83, 90],
            },
            "anchors": {
                "back": [42, 66],
                "neck": [77, 61],
                "eye": [5, 0],
                "hat": [-2, -16],
            },
        },
    }

    # -------------------------------------------------------------------------
    # 4. CAT (QUADRUPED — sleek compact calico with arched back & tall S-tail)
    # -------------------------------------------------------------------------
    sp = "cat"
    body = write_svg(
        f"scraps/{sp}/body.svg", 64, 48,
        "\n".join([
            paper_shape('<path d="M6,36 Q3,8 26,6 L44,6 Q60,10 58,34 Q56,44 31,44 Q8,44 6,36 Z" fill="#EFE6D8"/>'),
            '  <polygon points="10,16 28,10 32,24 13,26" fill="#5C565B"/>',
            '  <polygon points="22,25 38,22 36,34 20,34" fill="#DE9A6B"/>',
        ])
    )
    head = write_svg(
        f"scraps/{sp}/head.svg", 60, 56,
        "\n".join([
            paper_shape('<polygon points="27,23 38,6 45,24" fill="#5C565B"/>', bevel=False),
            paper_shape('<ellipse cx="31" cy="35" rx="22" ry="19" fill="#F3ECE0"/>'),
            '  <polygon points="11,28 28,16 33,29 15,34" fill="#DE9A6B"/>',
            paper_shape('<polygon points="11,26 14,6 28,21" fill="#EFE6D8"/>', bevel=False),
            '  <polygon points="15,23 17,12 24,21" fill="#E8A39B"/>',
        ])
    )
    tail = write_svg(
        f"scraps/{sp}/tail.svg", 28, 52,
        paper_shape('<path d="M18,48 Q0,38 4,12 Q6,0 16,2 Q20,6 14,15 Q10,32 25,40 Z" fill="#5C565B"/>')
    )
    faces = build_face_svgs(sp, {
        "eye_x": 19,
        "eye_y": 14,
        "nose": '<polygon points="28,18 34,18 31,22" fill="#E38A84"/>',
        "whiskers": (
            '  <line x1="30" y1="21" x2="46" y2="18" stroke="#D3C5B4" stroke-width="2" stroke-linecap="round"/>\n'
            '  <line x1="30" y1="24" x2="45" y2="25" stroke="#D3C5B4" stroke-width="2" stroke-linecap="round"/>'
        ),
    })
    scraps_manifest[sp] = {
        "locomotion": "quadruped",
        "gait": "prance",
        "rigScale": 0.44,
        "parts": {
            "body": body,
            "head": head,
            "legBack": build_leg_svg(sp, "leg_back", 10, 25, "#CFC5B6"),
            "legFront": build_leg_svg(sp, "leg_front", 10, 24, "#F3ECE0"),
            "tail": tail,
        },
        "faces": faces,
        "rig": {
            "bodyPos": [62, 74],
            "headPos": [80, 38],
            "faceOffset": [6, 5],
            "tailPos": [36, 74],
            "legs": {
                "bBack": [44, 89], "bFront": [75, 89],
                "fBack": [50, 90], "fFront": [80, 90],
            },
            "anchors": {
                "back": [46, 66],
                "neck": [81, 61],
                "eye": [7, 2],
                "hat": [0, -15],
            },
        },
    }

    # -------------------------------------------------------------------------
    # 5. ORANGUTAN (BIPEDAL — upright shaggy ape, broad cheek flanges, HUGE long arms!)
    # -------------------------------------------------------------------------
    sp = "orangutan"
    body = write_svg(
        f"scraps/{sp}/body.svg", 64, 68,
        "\n".join([
            # Shaggy upright pear-shaped orangutan torso with broad shoulders & potbelly
            paper_shape(
                '<path d="M16,12 Q32,4 48,12 L56,30 Q60,54 46,62 L18,62 Q4,54 8,30 Z" fill="#C45B2C"/>'
            ),
            # Shaggy fur shoulder fringes
            '  <polygon points="8,24 3,34 11,36 5,45 14,48 13,22" fill="#A94920"/>',
            '  <polygon points="56,24 61,34 53,36 59,45 50,48 51,22" fill="#A94920"/>',
            # Lighter warm-rust round belly patch
            '  <ellipse cx="35" cy="41" rx="17" ry="16" fill="#DA7D4D"/>',
            '  <line x1="34" y1="12" x2="34" y2="58" stroke="#FFFBF0" stroke-opacity="0.18" stroke-width="2"/>',
        ])
    )
    head = write_svg(
        f"scraps/{sp}/head.svg", 66, 58,
        "\n".join([
            # Iconic wide shaggy head + broad flanged cheek pads!
            paper_shape('<polygon points="24,6 32,2 40,6 47,12 20,12" fill="#B54E24"/>', bevel=False),
            paper_shape('<ellipse cx="32" cy="31" rx="28" ry="23" fill="#C45B2C"/>'),
            # Broad distinctive orangutan cheek flanges (back & front pads)
            paper_shape('<ellipse cx="17" cy="34" rx="12" ry="16" fill="#9E421E"/>', bevel=False, sdx=1, sdy=1.5),
            paper_shape('<ellipse cx="47" cy="34" rx="11" ry="15" fill="#9E421E"/>', bevel=False, sdx=1, sdy=1.5),
            # Expressive warm tan primate face disc & projecting muzzle
            paper_shape('<ellipse cx="36" cy="30" rx="16" ry="15" fill="#E3B488"/>', bevel=False),
            '  <ellipse cx="43" cy="36" rx="10" ry="7.5" fill="#D49E70"/>',
            # Brow ridge
            '  <path d="M24,22 Q36,18 48,22" fill="none" stroke="#9E421E" stroke-width="3" stroke-linecap="round"/>',
        ])
    )
    faces = build_face_svgs(sp, {
        "eye_x": 19,
        "eye_y": 14,
        "smile": True,
        "nose": '<ellipse cx="31" cy="19" rx="3" ry="2" fill="#5A3420"/>',
    })
    scraps_manifest[sp] = {
        "locomotion": "bipedal",
        "gait": "knuckle_swing",
        "rigScale": 0.48,
        "parts": {
            "body": body,
            "head": head,
            "legBack": build_leg_svg(sp, "leg_back", 14, 24, "#9A4522", "#783418", foot_flare=True),
            "legFront": build_leg_svg(sp, "leg_front", 14, 24, "#B55228", "#883B1C", foot_flare=True),
            # Signature extra-long dangling orangutan arms!
            "armBack": build_arm_svg(sp, "arm_back", 12, 46, "#9E4622", "#C9966E"),
            "armFront": build_arm_svg(sp, "arm_front", 12, 46, "#C45B2C", "#DFAD82"),
            "tail": None,
        },
        "faces": faces,
        "rig": {
            "bodyPos": [62, 68],
            "headPos": [66, 26],
            "faceOffset": [8, 3],
            "legs": {
                "back": [53, 92],
                "front": [72, 92],
            },
            "arms": {
                "back": [76, 52],
                "front": [50, 52],
            },
            "anchors": {
                "back": [40, 62],
                "neck": [66, 48],
                "eye": [7, -1],
                "hat": [-2, -23],
            },
        },
    }

    # -------------------------------------------------------------------------
    # 6. SLOTH (BIPEDAL — upright pear-shaped tree sloth with dark eye bands & 3-clawed arms!)
    # -------------------------------------------------------------------------
    sp = "sloth"
    body = write_svg(
        f"scraps/{sp}/body.svg", 60, 64,
        "\n".join([
            # Upright pear-shaped cozy sloth torso
            paper_shape('<path d="M18,8 Q30,4 42,8 Q54,22 52,46 Q50,60 30,60 Q10,60 8,46 Q6,22 18,8 Z" fill="#9A8F83"/>'),
            # Creamy chest & tummy
            '  <ellipse cx="33" cy="39" rx="16" ry="17" fill="#CFC6B9"/>',
            '  <line x1="30" y1="12" x2="30" y2="56" stroke="#FFFBF0" stroke-opacity="0.2" stroke-width="2"/>',
        ])
    )
    head = write_svg(
        f"scraps/{sp}/head.svg", 58, 50,
        "\n".join([
            # Round fluffy sloth head
            paper_shape('<ellipse cx="28" cy="25" rx="24" ry="21" fill="#9A8F83"/>'),
            # Cream heart-shaped sloth face mask
            paper_shape('<path d="M16,22 Q16,10 29,12 Q36,12 40,10 Q50,12 49,25 Q49,40 33,40 Q16,40 16,22 Z" fill="#F2EADC"/>', bevel=False),
            # Signature dark brown curved sloth eye mask patches!
            '  <ellipse cx="29" cy="23" rx="9.5" ry="5.5" transform="rotate(14 29 23)" fill="#655A4F"/>',
            '  <ellipse cx="44" cy="23" rx="6.5" ry="4.8" transform="rotate(-10 44 23)" fill="#655A4F"/>',
        ])
    )
    faces = build_face_svgs(sp, {
        "sleepy": True,
        "smile": True,
        "eye_x": 18,
        "eye_y": 14,
        "nose": '<ellipse cx="33" cy="18" rx="4.4" ry="3.2" fill="#463B33"/>',
    })
    scraps_manifest[sp] = {
        "locomotion": "bipedal",
        "gait": "slow_waddle",
        "rigScale": 0.46,
        "parts": {
            "body": body,
            "head": head,
            "legBack": build_leg_svg(sp, "leg_back", 13, 22, "#7C7268", "#EFE6D6", foot_flare=True),
            "legFront": build_leg_svg(sp, "leg_front", 13, 22, "#8F8479", "#EFE6D6", foot_flare=True),
            # Signature long sloth arms with 3 pale curved claws!
            "armBack": build_arm_svg(sp, "arm_back", 11, 38, "#7D7369", "#8E8378", claws=True),
            "armFront": build_arm_svg(sp, "arm_front", 11, 38, "#9A8F83", "#A79C90", claws=True),
            "tail": None,
        },
        "faces": faces,
        "rig": {
            "bodyPos": [62, 70],
            "headPos": [66, 28],
            "faceOffset": [8, 2],
            "legs": {
                "back": [53, 92],
                "front": [71, 92],
            },
            "arms": {
                "back": [74, 54],
                "front": [50, 54],
            },
            "anchors": {
                "back": [42, 64],
                "neck": [66, 50],
                "eye": [7, -1],
                "hat": [-2, -21],
            },
        },
    }

    # -------------------------------------------------------------------------
    # 7. ZEBRA (QUADRUPED — crisp striped equine with spiky mane & hooves)
    # -------------------------------------------------------------------------
    sp = "zebra"
    body = write_svg(
        f"scraps/{sp}/body.svg", 68, 60,
        "\n".join([
            paper_shape('<polygon points="36,36 31,12 45,4 48,38" fill="#3F3B3B"/>', bevel=False),
            paper_shape('<polygon points="39,44 43,8 58,11 57,46" fill="#F5EFE3"/>'),
            '  <polygon points="42,20 55,18 55,23 42,25" fill="#423E3E"/>',
            paper_shape('<rect x="6" y="24" width="52" height="32" rx="14" fill="#F5EFE3"/>'),
            '  <polygon points="15,24 21,24 18,47 14,45" fill="#423E3E"/>',
            '  <polygon points="27,24 33,24 30,47 26,45" fill="#423E3E"/>',
            '  <polygon points="39,24 45,24 42,47 38,45" fill="#423E3E"/>',
        ])
    )
    head = write_svg(
        f"scraps/{sp}/head.svg", 56, 44,
        "\n".join([
            paper_shape('<polygon points="12,18 8,5 20,15" fill="#F5EFE3"/>', bevel=False),
            '  <polygon points="12,16 11,9 17,15" fill="#423E3E"/>',
            paper_shape('<path d="M10,17 Q22,10 38,17 L51,25 Q53,35 42,37 L14,33 Z" fill="#F5EFE3"/>'),
            '  <ellipse cx="44" cy="30" rx="8" ry="6.5" fill="#474343"/>',
        ])
    )
    tail = write_svg(
        f"scraps/{sp}/tail.svg", 24, 22,
        "\n".join([
            paper_shape('<polygon points="20,4 6,13 9,18 22,9" fill="#F2ECE0"/>', bevel=False),
            '  <ellipse cx="6" cy="16" rx="5" ry="4" fill="#3E3B3B"/>',
        ])
    )
    faces = build_face_svgs(sp, {
        "eye_x": 18,
        "eye_y": 14,
        "nose": '<ellipse cx="36" cy="20" rx="2.4" ry="1.8" fill="#2A2626"/>',
    })
    scraps_manifest[sp] = {
        "locomotion": "quadruped",
        "gait": "trot",
        "rigScale": 0.47,
        "parts": {
            "body": body,
            "head": head,
            "legBack": build_leg_svg(sp, "leg_back", 10, 30, "#DCD6CA", "#3E3B3B"),
            "legFront": build_leg_svg(sp, "leg_front", 10, 30, "#F5EFE3", "#3E3B3B"),
            "tail": tail,
        },
        "faces": faces,
        "rig": {
            "bodyPos": [61, 62],
            "headPos": [86, 30],
            "faceOffset": [4, 2],
            "tailPos": [36, 70],
            "legs": {
                "bBack": [42, 84], "bFront": [74, 84],
                "fBack": [49, 84], "fFront": [80, 84],
            },
            "anchors": {
                "back": [40, 65],
                "neck": [76, 54],
                "eye": [1, 0],
                "hat": [-5, -10],
            },
        },
    }

    # -------------------------------------------------------------------------
    # 8. ARMADILLO (QUADRUPED — low domed multi-banded shell, pointy snout & ears)
    # -------------------------------------------------------------------------
    sp = "armadillo"
    body = write_svg(
        f"scraps/{sp}/body.svg", 82, 50,
        "\n".join([
            paper_shape('<path d="M5,38 A36,33 0 0,1 77,38 Q77,46 41,46 Q5,46 5,38 Z" fill="#B59E88"/>'),
            paper_shape('<rect x="19" y="8" width="10" height="36" rx="4" fill="#9A8470"/>', sdx=1.2, sdy=1),
            paper_shape('<rect x="30" y="7" width="10" height="37" rx="4" fill="#C7B19B"/>', sdx=1.2, sdy=1),
            paper_shape('<rect x="41" y="7" width="10" height="37" rx="4" fill="#9A8470"/>', sdx=1.2, sdy=1),
            paper_shape('<rect x="52" y="9" width="10" height="35" rx="4" fill="#C7B19B"/>', sdx=1.2, sdy=1),
        ])
    )
    head = write_svg(
        f"scraps/{sp}/head.svg", 56, 48,
        "\n".join([
            paper_shape('<ellipse cx="18" cy="14" rx="5" ry="11" transform="rotate(-14 18 14)" fill="#C7AE98"/>', bevel=False),
            paper_shape('<ellipse cx="11" cy="16" rx="5.5" ry="11.5" transform="rotate(-22 11 16)" fill="#D4BC9F"/>', bevel=False),
            '  <ellipse cx="11" cy="17" rx="2.5" ry="6" transform="rotate(-22 11 17)" fill="#E8B8A8"/>',
            paper_shape('<path d="M8,28 Q19,18 36,26 L51,35 Q49,44 30,44 L10,43 Z" fill="#DFC8B0"/>'),
            paper_shape('<polygon points="11,23 30,22 26,29 10,30" fill="#A6907C"/>', bevel=False),
        ])
    )
    tail = write_svg(
        f"scraps/{sp}/tail.svg", 30, 22,
        paper_shape('<polygon points="26,4 4,13 9,19 29,12" fill="#9A8876"/>')
    )
    faces = build_face_svgs(sp, {
        "eye_x": 18,
        "eye_y": 14,
        "nose": '<ellipse cx="38" cy="18" rx="3.2" ry="2.6" fill="#5E493C"/>',
    })
    scraps_manifest[sp] = {
        "locomotion": "quadruped",
        "gait": "scurry",
        "rigScale": 0.45,
        "parts": {
            "body": body,
            "head": head,
            "legBack": build_leg_svg(sp, "leg_back", 11, 20, "#9C836E"),
            "legFront": build_leg_svg(sp, "leg_front", 11, 19, "#B89D86"),
            "tail": tail,
        },
        "faces": faces,
        "rig": {
            "bodyPos": [57, 76],
            "headPos": [93, 66],
            "faceOffset": [5, 7],
            "tailPos": [26, 86],
            "legs": {
                "bBack": [38, 92], "bFront": [74, 92],
                "fBack": [45, 93], "fFront": [80, 93],
            },
            "anchors": {
                "back": [46, 60],
                "neck": [84, 78],
                "eye": [2, 6],
                "hat": [-6, -6],
            },
        },
    }

    # -------------------------------------------------------------------------
    # 9. FOX (QUADRUPED — sleek agile body, sharp triangular face, big fluffy tail)
    # -------------------------------------------------------------------------
    sp = "fox"
    body = write_svg(
        f"scraps/{sp}/body.svg", 66, 44,
        "\n".join([
            paper_shape('<rect x="6" y="6" width="54" height="32" rx="15" fill="#DC713A"/>'),
            '  <line x1="11" y1="20" x2="55" y2="20" stroke="#FFFBF0" stroke-opacity="0.22" stroke-width="2"/>',
            '  <ellipse cx="47" cy="25" rx="15" ry="12" transform="rotate(-12 47 25)" fill="#FAF2E4"/>',
        ])
    )
    head = write_svg(
        f"scraps/{sp}/head.svg", 64, 56,
        "\n".join([
            paper_shape('<polygon points="24,25 34,5 41,24" fill="#BA5528"/>', bevel=False),
            '  <polygon points="31,12 34,5 37,12" fill="#423632"/>',
            paper_shape('<polygon points="5,37 15,19 37,21 59,38 39,51 11,49" fill="#E0763E"/>'),
            '  <polygon points="9,40 31,36 57,39 38,51 13,49" fill="#FAF2E4"/>',
            paper_shape('<polygon points="9,26 14,4 27,22" fill="#DC713A"/>', bevel=False),
            '  <polygon points="13,11 14,4 19,11" fill="#423632"/>',
            '  <polygon points="13,23 15,14 22,22" fill="#F7E7D0"/>',
        ])
    )
    tail = write_svg(
        f"scraps/{sp}/tail.svg", 42, 50,
        "\n".join([
            paper_shape('<path d="M35,46 Q4,36 6,10 Q20,0 35,18 Q42,32 35,46 Z" fill="#D96E38"/>'),
            '  <polygon points="6,12 15,3 25,13 14,23" fill="#FAF3E6"/>',
        ])
    )
    faces = build_face_svgs(sp, {
        "eye_x": 17,
        "eye_y": 14,
        "nose": '<ellipse cx="41" cy="19" rx="4.2" ry="3.3" fill="#382B25"/>',
    })
    scraps_manifest[sp] = {
        "locomotion": "quadruped",
        "gait": "nimble",
        "rigScale": 0.45,
        "parts": {
            "body": body,
            "head": head,
            "legBack": build_leg_svg(sp, "leg_back", 9.5, 27, "#B85427", "#423632"),
            "legFront": build_leg_svg(sp, "leg_front", 9.5, 26, "#D46832", "#423632"),
            "tail": tail,
        },
        "faces": faces,
        "rig": {
            "bodyPos": [60, 75],
            "headPos": [84, 36],
            "faceOffset": [8, 5],
            "tailPos": [36, 78],
            "legs": {
                "bBack": [43, 87], "bFront": [76, 87],
                "fBack": [49, 88], "fFront": [81, 88],
            },
            "anchors": {
                "back": [42, 66],
                "neck": [77, 61],
                "eye": [4, 4],
                "hat": [-6, -12],
            },
        },
    }

    # -------------------------------------------------------------------------
    # 10. BEAR (BIPEDAL — proud chunky upright grizzly/teddy standing on 2 sturdy legs!)
    # -------------------------------------------------------------------------
    sp = "bear"
    body = write_svg(
        f"scraps/{sp}/body.svg", 70, 68,
        "\n".join([
            paper_shape('<rect x="7" y="5" width="56" height="58" rx="25" fill="#82563C"/>'),
            '  <ellipse cx="38" cy="39" rx="19" ry="18" fill="#B58763"/>',
            '  <line x1="35" y1="10" x2="35" y2="58" stroke="#FFFBF0" stroke-opacity="0.16" stroke-width="2"/>',
        ])
    )
    head = write_svg(
        f"scraps/{sp}/head.svg", 64, 54,
        "\n".join([
            paper_shape('<circle cx="40" cy="11" r="8.5" fill="#6B4631"/>', bevel=False),
            paper_shape('<ellipse cx="30" cy="29" rx="24" ry="21" fill="#8B5E42"/>'),
            paper_shape('<circle cx="15" cy="12" r="9" fill="#82563C"/>', bevel=False),
            '  <circle cx="15" cy="13" r="4.5" fill="#BA8E6D"/>',
            '  <ellipse cx="47" cy="34" rx="11.5" ry="8.8" fill="#C99D76"/>',
        ])
    )
    tail = write_svg(
        f"scraps/{sp}/tail.svg", 18, 18,
        paper_shape('<circle cx="9" cy="9" r="7" fill="#6B4631"/>')
    )
    faces = build_face_svgs(sp, {
        "eye_x": 19,
        "eye_y": 13,
        "nose": '<ellipse cx="37" cy="20" rx="5" ry="3.8" fill="#3A271E"/>',
    })
    scraps_manifest[sp] = {
        "locomotion": "bipedal",
        "gait": "stomp",
        "rigScale": 0.50,
        "parts": {
            "body": body,
            "head": head,
            "legBack": build_leg_svg(sp, "leg_back", 16, 23, "#623F2B", "#4F3222", foot_flare=True),
            "legFront": build_leg_svg(sp, "leg_front", 16, 23, "#784E35", "#5C3A26", foot_flare=True),
            "armBack": build_arm_svg(sp, "arm_back", 14, 30, "#68442E", "#A67A5A"),
            "armFront": build_arm_svg(sp, "arm_front", 14, 30, "#85593E", "#BA8E6D"),
            "tail": tail,
        },
        "faces": faces,
        "rig": {
            "bodyPos": [62, 68],
            "headPos": [67, 25],
            "faceOffset": [6, 3],
            "tailPos": [36, 86],
            "legs": {
                "back": [51, 92],
                "front": [72, 92],
            },
            "arms": {
                "back": [79, 54],
                "front": [46, 54],
            },
            "anchors": {
                "back": [38, 60],
                "neck": [68, 46],
                "eye": [4, -3],
                "hat": [-2, -20],
            },
        },
    }

    # Apply expressive enlarged head & face scaling across every species so facial
    # expressions read super clearly on the battlefield while preserving species silhouettes!
    head_tuning = {
        "capybara":  (1.24, 1.18, -4),
        "giraffe":   (1.34, 1.22, -6),
        "dog":       (1.28, 1.18, -5),
        "cat":       (1.30, 1.18, -5),
        "orangutan": (1.28, 1.20, -7),
        "sloth":     (1.30, 1.20, -6),
        "zebra":     (1.32, 1.20, -5),
        "armadillo": (1.30, 1.20, -4),
        "fox":       (1.28, 1.18, -5),
        "bear":      (1.26, 1.18, -6),
    }
    for sp_key, (hs, fs, hl) in head_tuning.items():
        if sp_key in scraps_manifest:
            scraps_manifest[sp_key]["rig"]["headScale"] = hs
            scraps_manifest[sp_key]["rig"]["faceScale"] = fs
            scraps_manifest[sp_key]["rig"]["headLift"] = hl

    return scraps_manifest


# =============================================================================
# 3. MODULAR ACCESSORIES (Hats, Eyewear, Neckwear, Extras — with multi-frame!)
# =============================================================================
def generate_accessories():
    acc = {"hat": {}, "eyewear": {}, "neckwear": {}, "extra": {}}

    acc["hat"]["beanie"] = [write_svg("accessories/hat_beanie.svg", 56, 40, "\n".join([
        paper_shape('<path d="M14,33 A14,14 0 0,1 42,33 Z" fill="{{TEAM_COLOR}}"/>'),
        paper_shape('<rect x="13" y="30" width="30" height="7" rx="3.5" fill="{{TEAM_DARK}}"/>', bevel=False),
        paper_shape('<circle cx="28" cy="18" r="5" fill="#FAF4E6"/>', bevel=False),
    ]))]
    acc["hat"]["tophat"] = [write_svg("accessories/hat_tophat.svg", 56, 40, "\n".join([
        paper_shape('<rect x="16" y="10" width="24" height="22" rx="3" fill="#413B38"/>'),
        '  <rect x="16" y="25" width="24" height="5" rx="1" fill="{{TEAM_COLOR}}"/>',
        paper_shape('<rect x="10" y="30" width="36" height="5.5" rx="2.7" fill="#35302D"/>'),
    ]))]
    acc["hat"]["crown"] = [write_svg("accessories/hat_crown.svg", 56, 40, "\n".join([
        paper_shape('<polygon points="15,35 13,20 22,28 28,17 34,28 43,20 41,35" fill="#F2C14E"/>'),
        '  <circle cx="28" cy="29" r="2.6" fill="#D65A47"/>',
        '  <circle cx="20" cy="30" r="2.0" fill="#2E6F8E"/>',
        '  <circle cx="36" cy="30" r="2.0" fill="#2E6F8E"/>',
    ]))]
    acc["hat"]["beret"] = [write_svg("accessories/hat_beret.svg", 56, 40, "\n".join([
        paper_shape('<ellipse cx="26" cy="28" rx="17" ry="9" transform="rotate(-10 26 28)" fill="#8C4454"/>'),
        '  <rect x="24" y="17" width="3" height="5" rx="1.5" fill="#5E2B37"/>',
    ]))]
    acc["hat"]["sunhat"] = [write_svg("accessories/hat_sunhat.svg", 56, 40, "\n".join([
        paper_shape('<ellipse cx="28" cy="33" rx="22" ry="5.5" fill="#E8CA8C"/>'),
        paper_shape('<path d="M17,32 A11,11 0 0,1 39,32 Z" fill="#F2D9A2"/>'),
        '  <rect x="17" y="29" width="22" height="3.5" rx="1.5" fill="{{TEAM_COLOR}}"/>',
    ]))]
    acc["hat"]["partyhat"] = [write_svg("accessories/hat_partyhat.svg", 56, 40, "\n".join([
        paper_shape('<polygon points="16,35 28,10 40,35" fill="#5B96B3"/>'),
        '  <circle cx="25" cy="27" r="2.2" fill="#F5D06B"/>',
        '  <circle cx="32" cy="31" r="2.2" fill="#E87662"/>',
        paper_shape('<circle cx="28" cy="9" r="4.2" fill="#F5D06B"/>', bevel=False),
    ]))]
    acc["hat"]["propeller"] = [
        write_svg("accessories/hat_propeller_0.svg", 56, 40, "\n".join([
            paper_shape('<path d="M15,34 A13,13 0 0,1 41,34 Z" fill="#E37C54"/>'),
            paper_shape('<rect x="30" y="31" width="16" height="4.5" rx="2" fill="#2E6F8E"/>', bevel=False),
            '  <rect x="26.5" y="17" width="3" height="5" rx="1" fill="#5C4A3D"/>',
            paper_shape('<ellipse cx="28" cy="16" rx="13" ry="3" fill="#F2C652"/>', bevel=False),
        ])),
        write_svg("accessories/hat_propeller_1.svg", 56, 40, "\n".join([
            paper_shape('<path d="M15,34 A13,13 0 0,1 41,34 Z" fill="#E37C54"/>'),
            paper_shape('<rect x="30" y="31" width="16" height="4.5" rx="2" fill="#2E6F8E"/>', bevel=False),
            '  <rect x="26.5" y="17" width="3" height="5" rx="1" fill="#5C4A3D"/>',
            paper_shape('<ellipse cx="28" cy="16" rx="6" ry="3.4" fill="#F2C652"/>', bevel=False),
        ])),
    ]

    acc["eyewear"]["sunglasses"] = [write_svg("accessories/eye_sunglasses.svg", 44, 34, "\n".join([
        '  <rect x="7" y="14" width="11" height="3" rx="1.5" fill="#38302C"/>',
        paper_shape('<polygon points="16,11 34,11 32,21 18,21" fill="#2E2927"/>'),
        '  <polygon points="21,12 25,12 22,20 19,20" fill="#FAF5E8" opacity="0.5"/>',
    ]))]
    acc["eyewear"]["aviators"] = [write_svg("accessories/eye_aviators.svg", 44, 34, "\n".join([
        '  <rect x="8" y="13" width="14" height="2.5" rx="1" fill="#D4A84B"/>',
        paper_shape('<path d="M18,12 L33,12 Q35,21 26,23 Q17,22 18,12 Z" fill="#445E5E"/>'),
        '  <ellipse cx="23" cy="15" rx="2.5" ry="1.4" transform="rotate(-22 23 15)" fill="#B9D6D4"/>',
    ]))]
    acc["eyewear"]["round_glasses"] = [write_svg("accessories/eye_round.svg", 44, 34, "\n".join([
        '  <line x1="8" y1="15" x2="17" y2="16" stroke="#6E4C35" stroke-width="2.4"/>',
        '  <circle cx="25" cy="16" r="7.2" fill="#DCF0F5" fill-opacity="0.45" stroke="#6E4C35" stroke-width="2.5"/>',
    ]))]
    acc["eyewear"]["star_shades"] = [write_svg("accessories/eye_star.svg", 44, 34, "\n".join([
        paper_shape('<polygon points="25,6.5 27.6,12.4 34,13.1 29.3,17.4 30.6,23.7 25,20.5 19.4,23.7 20.7,17.4 16,13.1 22.4,12.4" fill="#E26A7E"/>'),
        '  <circle cx="25" cy="16" r="3.2" fill="#FCE19B"/>',
    ]))]
    acc["eyewear"]["monocle"] = [write_svg("accessories/eye_monocle.svg", 44, 34, "\n".join([
        '  <circle cx="24" cy="16" r="6.8" fill="#F6F2E0" fill-opacity="0.35" stroke="#E0AE46" stroke-width="2.4"/>',
        '  <path d="M18,20 Q14,28 19,33" fill="none" stroke="#D19F3C" stroke-width="1.4"/>',
    ]))]

    acc["neckwear"]["bandana"] = [write_svg("accessories/neck_bandana.svg", 64, 44, "\n".join([
        paper_shape('<polygon points="15,12 25,14 20,24 11,19" fill="{{TEAM_DARK}}"/>', bevel=False),
        paper_shape('<polygon points="22,11 51,13 49,23 36,33 23,22" fill="{{TEAM_COLOR}}"/>'),
    ]))]
    acc["neckwear"]["knit_scarf"] = [
        write_svg("accessories/neck_scarf_0.svg", 64, 44, "\n".join([
            paper_shape('<polygon points="28,14 8,22 13,31 33,22" fill="{{TEAM_DARK}}"/>', bevel=False),
            paper_shape('<rect x="23" y="10" width="26" height="10" rx="4.5" fill="{{TEAM_COLOR}}"/>'),
            '  <rect x="31" y="10" width="3.5" height="10" rx="1" fill="#FAF4E6"/>',
            '  <rect x="40" y="10" width="3.5" height="10" rx="1" fill="#FAF4E6"/>',
        ])),
        write_svg("accessories/neck_scarf_1.svg", 64, 44, "\n".join([
            paper_shape('<polygon points="28,14 7,18 12,27 33,22" fill="{{TEAM_DARK}}"/>', bevel=False),
            paper_shape('<rect x="23" y="10" width="26" height="10" rx="4.5" fill="{{TEAM_COLOR}}"/>'),
            '  <rect x="31" y="10" width="3.5" height="10" rx="1" fill="#FAF4E6"/>',
            '  <rect x="40" y="10" width="3.5" height="10" rx="1" fill="#FAF4E6"/>',
        ])),
    ]
    acc["neckwear"]["bowtie"] = [write_svg("accessories/neck_bowtie.svg", 64, 44, "\n".join([
        paper_shape('<polygon points="24,11 36,16 24,23" fill="{{TEAM_COLOR}}"/>', bevel=False),
        paper_shape('<polygon points="49,11 37,16 49,23" fill="{{TEAM_COLOR}}"/>', bevel=False),
        paper_shape('<circle cx="36.5" cy="17" r="3.8" fill="{{TEAM_DARK}}"/>', bevel=False),
    ]))]
    # Hero Cape: flowing curved 2-frame billowing mantle + wrap-around neck collar clasp!
    # ViewBox 86 x 66, neck clasp pivot around (72, 14) so fabric flows gracefully behind shoulders!
    acc["neckwear"]["cape"] = [
        write_svg("accessories/neck_cape_0.svg", 86, 66, "\n".join([
            # Deep inner lining fold billowing behind
            paper_shape(
                '<path d="M72,14 C56,16 32,18 10,32 C16,42 22,52 16,60 C34,54 52,54 64,44 C70,34 73,24 72,14 Z" fill="{{TEAM_DARK}}"/>',
                bevel=False, sdx=2, sdy=3, sop=0.18
            ),
            # Main billowing curved cape outer drape with scalloped hem
            paper_shape(
                '<path d="M73,13 C58,12 36,16 14,26 C8,34 10,44 6,52 C18,48 26,56 38,50 C48,46 58,48 66,38 C72,30 75,21 73,13 Z" fill="{{TEAM_COLOR}}"/>',
                sdx=2, sdy=2.8, sop=0.22
            ),
            # Curved paper drape creases & sunlit top fold
            '  <path d="M68,16 C52,20 34,26 16,38" fill="none" stroke="#FFFBF0" stroke-opacity="0.34" stroke-width="2.2" stroke-linecap="round"/>',
            '  <path d="M67,20 C52,27 36,35 22,48" fill="none" stroke="{{TEAM_DARK}}" stroke-opacity="0.42" stroke-width="2.4" stroke-linecap="round"/>',
            '  <path d="M69,24 C58,32 48,40 39,48" fill="none" stroke="{{TEAM_DARK}}" stroke-opacity="0.32" stroke-width="2.0" stroke-linecap="round"/>',
            # Soft golden trim ribbon along curved bottom hem
            '  <path d="M8,50 C18,46 27,54 38,48 C48,44 58,46 65,37" fill="none" stroke="#F4CA64" stroke-width="2.2" stroke-linecap="round" opacity="0.88"/>',
        ])),
        write_svg("accessories/neck_cape_1.svg", 86, 66, "\n".join([
            # Frame 1: windswept upward wave in the cape hem!
            paper_shape(
                '<path d="M72,14 C55,14 30,14 8,24 C14,34 19,44 12,53 C30,49 50,51 64,42 C70,33 73,23 72,14 Z" fill="{{TEAM_DARK}}"/>',
                bevel=False, sdx=2, sdy=3, sop=0.18
            ),
            paper_shape(
                '<path d="M73,13 C56,10 34,12 10,19 C6,28 9,37 4,45 C16,42 26,50 38,44 C49,39 58,44 66,36 C72,29 75,20 73,13 Z" fill="{{TEAM_COLOR}}"/>',
                sdx=2, sdy=2.8, sop=0.22
            ),
            '  <path d="M68,15 C51,17 32,21 14,30" fill="none" stroke="#FFFBF0" stroke-opacity="0.34" stroke-width="2.2" stroke-linecap="round"/>',
            '  <path d="M67,19 C51,24 35,31 20,42" fill="none" stroke="{{TEAM_DARK}}" stroke-opacity="0.42" stroke-width="2.4" stroke-linecap="round"/>',
            '  <path d="M69,23 C58,30 48,37 39,43" fill="none" stroke="{{TEAM_DARK}}" stroke-opacity="0.32" stroke-width="2.0" stroke-linecap="round"/>',
            '  <path d="M6,43 C17,40 26,48 38,42 C49,37 58,42 65,35" fill="none" stroke="#F4CA64" stroke-width="2.2" stroke-linecap="round" opacity="0.88"/>',
        ])),
    ]
    # Matching front neck collar & gold clasp for the Hero Cape!
    acc["neckwear"]["cape_collar"] = [
        write_svg("accessories/neck_cape_collar.svg", 64, 44, "\n".join([
            paper_shape(
                '<path d="M20,12 Q36,21 51,13 Q52,19 49,21 Q36,27 21,19 Z" fill="{{TEAM_COLOR}}"/>',
                bevel=True, sdx=1.5, sdy=2, sop=0.2
            ),
            '  <path d="M22,16 Q36,23 49,17" fill="none" stroke="#F4CA64" stroke-width="1.6" stroke-linecap="round"/>',
            paper_shape('<circle cx="42" cy="19.5" r="4.2" fill="#F2C14E"/>', bevel=False, sdx=1, sdy=1.2, sop=0.2),
            '  <circle cx="42" cy="19.5" r="2.0" fill="#FFF3C4"/>',
        ]))
    ]
    acc["neckwear"]["medal"] = [write_svg("accessories/neck_medal.svg", 64, 44, "\n".join([
        paper_shape('<rect x="24" y="12" width="24" height="6" rx="3" fill="{{TEAM_COLOR}}"/>', bevel=False),
        paper_shape('<circle cx="40" cy="24" r="6.5" fill="#F2C14E"/>'),
        '  <circle cx="40" cy="24" r="3.5" fill="#FBE396"/>',
    ]))]

    acc["extra"]["yuzu"] = [write_svg("accessories/extra_yuzu.svg", 36, 36, "\n".join([
        paper_shape('<ellipse cx="17" cy="21" rx="9.5" ry="8.5" fill="#F2A83B"/>'),
        '  <ellipse cx="14" cy="18" rx="3" ry="2" transform="rotate(-22 14 18)" fill="#FAD37A"/>',
        paper_shape('<polygon points="17,13 26,8 28,14 20,15" fill="#679C5B"/>', bevel=False),
    ]))]
    acc["extra"]["flower"] = [write_svg("accessories/extra_flower.svg", 32, 32, "\n".join([
        *[
            f'  <ellipse cx="{16 + math.cos(i * math.tau / 5) * 6:.1f}" cy="{16 + math.sin(i * math.tau / 5) * 6:.1f}" rx="4.6" ry="3.2" transform="rotate({i * 72} {16 + math.cos(i * math.tau / 5) * 6:.1f} {16 + math.sin(i * math.tau / 5) * 6:.1f})" fill="#F29182"/>'
            for i in range(5)
        ],
        '  <circle cx="16" cy="16" r="3.4" fill="#F8D46A"/>',
    ]))]
    acc["extra"]["backpack"] = [write_svg("accessories/extra_backpack.svg", 40, 40, "\n".join([
        paper_shape('<rect x="8" y="8" width="20" height="24" rx="6" fill="#6F8D65"/>'),
        paper_shape('<rect x="10" y="10" width="16" height="9" rx="4" fill="#87A87C"/>', bevel=False),
        '  <rect x="15" y="18" width="6" height="4" rx="1.5" fill="#E7B453"/>',
    ]))]
    acc["extra"]["wings"] = [
        write_svg("accessories/extra_wings_0.svg", 48, 44, "\n".join([
            paper_shape('<polygon points="38,28 10,6 20,22 8,28 34,34" fill="#FAF4E6"/>'),
            '  <polygon points="38,28 16,16 18,30 34,34" fill="#EBE1CE"/>',
        ])),
        write_svg("accessories/extra_wings_1.svg", 48, 44, "\n".join([
            paper_shape('<polygon points="38,28 12,14 20,25 10,33 34,35" fill="#FAF4E6"/>'),
            '  <polygon points="38,28 18,21 19,32 34,35" fill="#EBE1CE"/>',
        ])),
    ]
    acc["extra"]["bandaid"] = [write_svg("accessories/extra_bandaid.svg", 28, 24, "\n".join([
        paper_shape('<rect x="6" y="8" width="16" height="7" rx="3" transform="rotate(-20 14 11)" fill="#F0D4B0"/>', bevel=False),
        '  <rect x="11" y="8" width="6" height="7" rx="1" transform="rotate(-20 14 11)" fill="#FAF1E2"/>',
    ]))]

    return acc


# =============================================================================
# 4. MODULAR FIELD ELEMENTS (Sun, Clouds, Rich Terrain Props & Detailed Flowers, Marine, FX)
# =============================================================================
def daisy_blossom(cx, cy, r_pet, petal_col, center_col, count=6, rot_deg=0):
    els = []
    for i in range(count):
        ang = math.radians(rot_deg + (i * 360.0 / count))
        px = cx + math.cos(ang) * (r_pet * 0.85)
        py = cy + math.sin(ang) * (r_pet * 0.85)
        deg = math.degrees(ang)
        els.append(
            f'  <ellipse cx="{px:.1f}" cy="{py:.1f}" rx="{r_pet * 0.64:.1f}" ry="{r_pet * 0.34:.1f}" '
            f'transform="rotate({deg:.1f} {px:.1f} {py:.1f})" fill="{petal_col}"/>'
        )
    els.append(f'  <circle cx="{cx:.1f}" cy="{cy:.1f}" r="{r_pet * 0.42:.1f}" fill="{center_col}"/>')
    els.append(f'  <circle cx="{cx - 1:.1f}" cy="{cy - 1:.1f}" r="{r_pet * 0.18:.1f}" fill="#FFF7D6" opacity="0.7"/>')
    return "\n".join(els)


def generate_field_elements():
    env = {}

    def star_pts(cx, cy, spikes, ro, ri, rot=0):
        pts = []
        for i in range(spikes * 2):
            r = ro if i % 2 == 0 else ri
            a = (i * math.pi) / spikes + rot
            pts.append(f"{cx + math.cos(a)*r:.1f},{cy + math.sin(a)*r:.1f}")
        return " ".join(pts)

    env["sun"] = [
        write_svg("env/sun_0.svg", 148, 148, "\n".join([
            paper_shape(f'<polygon points="{star_pts(74,74,12,68,50,0)}" fill="#F2C36B"/>', sdx=3, sdy=4),
            paper_shape('<circle cx="74" cy="74" r="42" fill="#FAE09E"/>', sdx=2, sdy=3),
        ])),
        write_svg("env/sun_1.svg", 148, 148, "\n".join([
            paper_shape(f'<polygon points="{star_pts(74,74,12,65,52,0.13)}" fill="#F2C36B"/>', sdx=3, sdy=4),
            paper_shape('<circle cx="74" cy="74" r="43" fill="#FAE09E"/>', sdx=2, sdy=3),
        ])),
    ]

    env["clouds"] = [
        write_svg("env/cloud_0.svg", 180, 96, paper_shape(
            '<path d="M28,74 Q14,74 16,56 Q18,36 42,38 Q54,14 88,16 Q120,16 130,38 Q162,36 164,58 Q164,74 144,74 Z" fill="#FAF6EC"/>',
            sdx=3, sdy=5, sop=0.18
        )),
        write_svg("env/cloud_1.svg", 180, 96, paper_shape(
            '<path d="M32,72 Q18,72 20,56 Q22,40 48,42 Q64,22 96,24 Q124,24 136,44 Q158,44 160,60 Q160,72 142,72 Z" fill="#F8F3E8"/>',
            sdx=3, sdy=5, sop=0.18
        )),
    ]

    # Terrain Interior + Background Scenery Modular Props
    # Note: Background props use softer, slightly lower-contrast botanical paper tones
    # (no heavy harsh rims) so the solid destructible cardboard terrain stands out crisply!
    env["terrain"] = {
        "boulder": [
            write_svg("terrain/boulder_0.svg", 64, 48, "\n".join([
                paper_shape('<polygon points="8,44 14,16 36,6 54,22 58,44" fill="#8E8880"/>'),
                '  <polygon points="8,44 14,16 36,6 28,32" fill="#ABA59C"/>',
                '  <polygon points="36,6 54,22 58,44 30,44" fill="#6F6A63" opacity="0.8"/>',
            ])),
            write_svg("terrain/boulder_1.svg", 64, 48, "\n".join([
                paper_shape('<polygon points="10,44 16,22 30,12 48,18 54,44" fill="#8B7F77"/>'),
                '  <polygon points="10,44 16,22 30,12 28,36" fill="#A89B92"/>',
                '  <polygon points="30,12 48,18 54,44 30,44" fill="#6A5F58" opacity="0.75"/>',
            ])),
            write_svg("terrain/boulder_2.svg", 64, 48, "\n".join([
                paper_shape('<polygon points="6,44 14,20 34,10 50,24 56,44" fill="#7D8790"/>'),
                '  <polygon points="6,44 14,20 34,10 26,34" fill="#9BA5AE"/>',
                '  <polygon points="34,10 50,24 56,44 28,44" fill="#5F6870" opacity="0.8"/>',
            ])),
        ],
        "tree_pine": [
            write_svg("terrain/tree_pine.svg", 62, 94, "\n".join([
                '  <rect x="27" y="70" width="8" height="22" rx="2" fill="#8B6B52"/>',
                paper_shape('<polygon points="31,34 6,75 56,75" fill="#7CA372"/>', bevel=False, sdx=2, sdy=3, sop=0.14),
                paper_shape('<polygon points="31,18 11,54 51,54" fill="#89B07E"/>', bevel=False, sdx=2, sdy=2.5, sop=0.14),
                paper_shape('<polygon points="31,4 17,34 45,34" fill="#98BD8E"/>', bevel=False, sdx=1.5, sdy=2, sop=0.14),
                '  <polygon points="31,4 45,34 31,34" fill="#6D9264" opacity="0.35"/>',
                '  <polygon points="31,18 51,54 31,54" fill="#6D9264" opacity="0.32"/>',
                '  <polygon points="31,34 56,75 31,75" fill="#6D9264" opacity="0.3"/>',
            ])),
        ],
        "tree_round": [
            write_svg("terrain/tree_round.svg", 68, 82, "\n".join([
                '  <rect x="30" y="46" width="8" height="34" rx="2" fill="#8C6C54"/>',
                '  <path d="M34,54 L23,44 M34,50 L45,42" stroke="#8C6C54" stroke-width="3" stroke-linecap="round"/>',
                paper_shape('<circle cx="42" cy="36" r="18" fill="#779E6E"/>', bevel=False, sdx=2, sdy=3, sop=0.14),
                paper_shape('<circle cx="25" cy="37" r="16" fill="#86AD7B"/>', bevel=False, sdx=2, sdy=2.5, sop=0.14),
                paper_shape('<circle cx="33" cy="24" r="19" fill="#95BA8A"/>', bevel=False, sdx=1.5, sdy=2, sop=0.14),
            ])),
        ],
        "tree_birch": [
            write_svg("terrain/tree_birch.svg", 64, 92, "\n".join([
                # Slender creamy birch trunk with dark papery bark dashes
                paper_shape('<rect x="28" y="34" width="7" height="56" rx="2" fill="#ECE4D4"/>', bevel=False, sdx=1.5, sdy=2, sop=0.12),
                '  <rect x="28" y="48" width="4" height="2" rx="1" fill="#6D6257" opacity="0.6"/>',
                '  <rect x="31" y="60" width="4" height="2" rx="1" fill="#6D6257" opacity="0.6"/>',
                '  <rect x="28" y="73" width="4.5" height="2" rx="1" fill="#6D6257" opacity="0.6"/>',
                paper_shape('<ellipse cx="42" cy="34" rx="14" ry="11" fill="#C9BA74"/>', bevel=False, sdx=1.5, sdy=2, sop=0.12),
                paper_shape('<ellipse cx="22" cy="32" rx="14" ry="12" fill="#D5C882"/>', bevel=False, sdx=1.5, sdy=2, sop=0.12),
                paper_shape('<ellipse cx="32" cy="20" rx="17" ry="13" fill="#DFD491"/>', bevel=False, sdx=1.5, sdy=2, sop=0.12),
            ])),
        ],
        "bush": [
            write_svg("terrain/bush.svg", 50, 34, "\n".join([
                paper_shape('<circle cx="33" cy="21" r="11" fill="#759B6D"/>', bevel=False, sdx=1.5, sdy=2, sop=0.14),
                paper_shape('<circle cx="17" cy="22" r="10" fill="#82A879"/>', bevel=False, sdx=1.5, sdy=2, sop=0.14),
                paper_shape('<circle cx="24" cy="17" r="12" fill="#92B788"/>', bevel=False, sdx=1.5, sdy=2, sop=0.14),
                '  <circle cx="18" cy="15" r="2.2" fill="#E38B7E"/>',
                '  <circle cx="31" cy="20" r="2.2" fill="#EED07E"/>',
                '  <circle cx="25" cy="12" r="2.0" fill="#E38B7E"/>',
            ])),
        ],
        "fern": [
            write_svg("terrain/fern.svg", 52, 36, "\n".join([
                # Feathery paper fern fronds fanning out from center base
                '  <path d="M26,34 Q18,22 6,16 Q16,20 20,24 Q12,14 14,8 Q20,16 24,24" fill="#7BA470"/>',
                '  <path d="M26,34 Q26,18 26,4 Q30,14 28,24" fill="#8EB682"/>',
                '  <path d="M26,34 Q34,22 46,16 Q36,20 32,24 Q40,14 38,8 Q32,16 28,24" fill="#749B69"/>',
                '  <path d="M26,34 Q16,28 8,28 Q16,24 24,30" fill="#698F5F"/>',
                '  <path d="M26,34 Q36,28 44,28 Q36,24 28,30" fill="#698F5F"/>',
            ])),
        ],
        "mushroom": [
            write_svg("terrain/mushroom.svg", 42, 34, "\n".join([
                # Pair of toadstools (tall + small sidekick)
                paper_shape('<rect x="26" y="21" width="5" height="11" rx="2" fill="#EFE6D6"/>', bevel=False, sdx=1, sdy=1.5, sop=0.14),
                paper_shape('<path d="M20,23 Q28.5,12 37,23 Z" fill="#C96F5D"/>', bevel=False, sdx=1, sdy=1.5, sop=0.14),
                '  <circle cx="27" cy="19" r="1.4" fill="#FAF4E6"/>',
                '  <circle cx="32" cy="20.5" r="1.2" fill="#FAF4E6"/>',
                paper_shape('<rect x="13" y="16" width="6.5" height="16" rx="2.5" fill="#F4ECE0"/>', bevel=False, sdx=1.5, sdy=1.5, sop=0.14),
                paper_shape('<path d="M4,18 Q16,3 28,18 Z" fill="#D56C5A"/>', bevel=False, sdx=1.5, sdy=2, sop=0.14),
                '  <circle cx="11" cy="12" r="2.2" fill="#FAF4E6"/>',
                '  <circle cx="19" cy="11" r="1.9" fill="#FAF4E6"/>',
                '  <circle cx="15" cy="15.5" r="1.5" fill="#FAF4E6"/>',
            ])),
        ],
        # DETAILED MULTI-PETAL FLOWERS (no more lollipop circles!)
        "flower_daisy": [
            write_svg("terrain/flower_daisy_0.svg", 44, 44, "\n".join([
                # Curved stems + pointed botanical leaves
                '  <path d="M21,42 Q19,30 16,18" fill="none" stroke="#6E9660" stroke-width="2.4" stroke-linecap="round"/>',
                '  <path d="M22,42 Q26,33 30,24" fill="none" stroke="#6E9660" stroke-width="2.1" stroke-linecap="round"/>',
                '  <path d="M20,36 Q10,33 9,26 Q16,27 20,33 Z" fill="#7DA66E"/>',
                '  <path d="M22,38 Q32,36 36,30 Q29,30 23,35 Z" fill="#7DA66E"/>',
                # Two detailed 6-petal paper daisies!
                daisy_blossom(16, 15, 9.2, "#FAF6EC", "#EFC050", count=6, rot_deg=12),
                daisy_blossom(31, 22, 6.8, "#F8EFE2", "#EFC050", count=6, rot_deg=28),
            ])),
            write_svg("terrain/flower_daisy_1.svg", 44, 44, "\n".join([
                '  <path d="M21,42 Q21,30 19,18" fill="none" stroke="#6E9660" stroke-width="2.4" stroke-linecap="round"/>',
                '  <path d="M22,42 Q28,33 33,24" fill="none" stroke="#6E9660" stroke-width="2.1" stroke-linecap="round"/>',
                '  <path d="M21,36 Q11,33 10,26 Q17,27 21,33 Z" fill="#7DA66E"/>',
                '  <path d="M23,38 Q33,36 37,30 Q30,30 24,35 Z" fill="#7DA66E"/>',
                daisy_blossom(19, 15, 9.2, "#FAF6EC", "#EFC050", count=6, rot_deg=20),
                daisy_blossom(33, 22, 6.8, "#F8EFE2", "#EFC050", count=6, rot_deg=36),
            ])),
        ],
        "flower_tulip": [
            write_svg("terrain/flower_tulip_0.svg", 42, 46, "\n".join([
                # Tall sword-like tulip leaves hugging the stem
                '  <path d="M21,44 Q11,34 10,20 Q17,27 21,40 Z" fill="#749E67"/>',
                '  <path d="M21,44 Q32,35 33,22 Q26,28 21,40 Z" fill="#82AC74"/>',
                '  <path d="M21,44 Q20,32 20,21" fill="none" stroke="#638B57" stroke-width="2.5" stroke-linecap="round"/>',
                # Layered 3-petal scalloped tulip cup!
                '  <path d="M12,14 Q20,4 28,14 L26,23 Q20,26 14,23 Z" fill="#E99A7E"/>',
                '  <path d="M10,12 Q12,24 20,24 Q19,15 10,12 Z" fill="#DC6F60"/>',
                '  <path d="M30,12 Q28,24 20,24 Q21,15 30,12 Z" fill="#CE5E50"/>',
                '  <path d="M15,10 Q20,17 25,10 Q23,23 20,24 Q17,23 15,10 Z" fill="#E67D6C"/>',
            ])),
            write_svg("terrain/flower_tulip_1.svg", 42, 46, "\n".join([
                '  <path d="M21,44 Q12,34 12,20 Q18,27 21,40 Z" fill="#749E67"/>',
                '  <path d="M21,44 Q33,35 35,22 Q27,28 21,40 Z" fill="#82AC74"/>',
                '  <path d="M21,44 Q22,32 23,21" fill="none" stroke="#638B57" stroke-width="2.5" stroke-linecap="round"/>',
                '  <g transform="translate(3,0) rotate(7 20 22)">',
                '    <path d="M12,14 Q20,4 28,14 L26,23 Q20,26 14,23 Z" fill="#E99A7E"/>',
                '    <path d="M10,12 Q12,24 20,24 Q19,15 10,12 Z" fill="#DC6F60"/>',
                '    <path d="M30,12 Q28,24 20,24 Q21,15 30,12 Z" fill="#CE5E50"/>',
                '    <path d="M15,10 Q20,17 25,10 Q23,23 20,24 Q17,23 15,10 Z" fill="#E67D6C"/>',
                '  </g>',
            ])),
        ],
        "flower_cosmos": [
            write_svg("terrain/flower_cosmos_0.svg", 46, 44, "\n".join([
                '  <path d="M23,42 Q18,30 14,19" fill="none" stroke="#6B945E" stroke-width="2.2" stroke-linecap="round"/>',
                '  <path d="M23,42 Q29,31 32,16" fill="none" stroke="#6B945E" stroke-width="2.2" stroke-linecap="round"/>',
                '  <path d="M21,36 Q11,34 8,28 Q16,29 21,34 Z" fill="#7BA36E"/>',
                '  <path d="M25,35 Q35,34 39,28 Q31,29 25,33 Z" fill="#7BA36E"/>',
                daisy_blossom(14, 17, 7.8, "#C69BD4", "#F4D16E", count=5, rot_deg=18),
                daisy_blossom(32, 14, 8.6, "#B484C4", "#F4D16E", count=5, rot_deg=35),
            ])),
            write_svg("terrain/flower_cosmos_1.svg", 46, 44, "\n".join([
                '  <path d="M23,42 Q20,30 17,19" fill="none" stroke="#6B945E" stroke-width="2.2" stroke-linecap="round"/>',
                '  <path d="M23,42 Q31,31 35,16" fill="none" stroke="#6B945E" stroke-width="2.2" stroke-linecap="round"/>',
                '  <path d="M22,36 Q12,34 9,28 Q17,29 22,34 Z" fill="#7BA36E"/>',
                '  <path d="M26,35 Q36,34 40,28 Q32,29 26,33 Z" fill="#7BA36E"/>',
                daisy_blossom(17, 17, 7.8, "#C69BD4", "#F4D16E", count=5, rot_deg=26),
                daisy_blossom(35, 14, 8.6, "#B484C4", "#F4D16E", count=5, rot_deg=44),
            ])),
        ],
        "signpost": [
            write_svg("terrain/signpost.svg", 46, 52, "\n".join([
                paper_shape('<rect x="20" y="10" width="6" height="40" rx="2" fill="#9E7B5D"/>', bevel=False, sdx=1.5, sdy=2, sop=0.14),
                paper_shape('<polygon points="8,14 34,14 41,20 34,26 8,26" fill="#C9A882"/>', bevel=False, sdx=1.5, sdy=2, sop=0.14),
                '  <line x1="13" y1="19" x2="31" y2="19" stroke="#856348" stroke-width="1.6" stroke-linecap="round" opacity="0.65"/>',
                '  <line x1="13" y1="22.5" x2="26" y2="22.5" stroke="#856348" stroke-width="1.4" stroke-linecap="round" opacity="0.5"/>',
            ])),
        ],
        "fence": [
            write_svg("terrain/fence.svg", 64, 34, "\n".join([
                '  <rect x="4" y="12" width="56" height="4.5" rx="1.5" fill="#C4A886"/>',
                '  <rect x="4" y="22" width="56" height="4.5" rx="1.5" fill="#B89B79"/>',
                *[
                    paper_shape(
                        f'<polygon points="{x},32 {x},9 {x+4},4 {x+8},9 {x+8},32" fill="#D5BC9D"/>',
                        bevel=False, sdx=1, sdy=1.5, sop=0.12
                    )
                    for x in (8, 22, 36, 50)
                ],
            ])),
        ],
        "stump": [
            write_svg("terrain/stump.svg", 44, 32, "\n".join([
                paper_shape('<path d="M8,30 L11,12 L33,12 L36,30 Q22,32 8,30 Z" fill="#9A7658"/>', bevel=False, sdx=1.5, sdy=2, sop=0.14),
                '  <ellipse cx="22" cy="12" rx="11" ry="4" fill="#D6BA96"/>',
                '  <ellipse cx="22" cy="12" rx="6.5" ry="2.2" fill="none" stroke="#A68262" stroke-width="1.2"/>',
                # Tiny green paper sprout on side of stump
                '  <path d="M33,22 Q38,17 40,12" fill="none" stroke="#759E68" stroke-width="2" stroke-linecap="round"/>',
                '  <ellipse cx="40" cy="11" rx="3.8" ry="2.2" transform="rotate(-35 40 11)" fill="#8BB57C"/>',
            ])),
        ],
        "tall_grass": [
            write_svg("terrain/tall_grass_0.svg", 38, 30, "\n".join([
                '  <path d="M19,29 Q14,18 9,8 Q16,15 19,26 Z" fill="#7CA36E"/>',
                '  <path d="M19,29 Q19,15 19,4 Q22,14 21,26 Z" fill="#8FB680"/>',
                '  <path d="M20,29 Q26,18 31,9 Q24,17 21,27 Z" fill="#739966"/>',
                '  <path d="M18,29 Q11,22 5,18 Q13,20 18,27 Z" fill="#6B905F"/>',
            ])),
            write_svg("terrain/tall_grass_1.svg", 38, 30, "\n".join([
                '  <path d="M19,29 Q16,18 12,8 Q18,15 19,26 Z" fill="#7CA36E"/>',
                '  <path d="M19,29 Q21,15 23,5 Q24,14 21,26 Z" fill="#8FB680"/>',
                '  <path d="M20,29 Q28,18 34,10 Q26,17 21,27 Z" fill="#739966"/>',
                '  <path d="M18,29 Q12,22 7,18 Q14,20 18,27 Z" fill="#6B905F"/>',
            ])),
        ],
        "fossil": [
            write_svg("terrain/fossil.svg", 40, 40, "\n".join([
                '  <circle cx="20" cy="20" r="16" fill="#F4EAD6" fill-opacity="0.38"/>',
                '  <path d="M20,20 m-1,0 a2,2 0 1,1 4,0 a5,5 0 1,1 -10,0 a9,9 0 1,1 18,0 a13,13 0 1,1 -26,0" '
                'fill="none" stroke="#543622" stroke-opacity="0.35" stroke-width="2.2" stroke-linecap="round"/>',
            ])),
        ],
    }

    # Marine Life (2-frame tail-swish animations!)
    env["marine"] = {}
    for name, body_c, fin_c, stripe_c in [
        ("fish_coral", "#E98569", "#D45D47", "#F9D6B5"),
        ("fish_gold", "#F0BD54", "#D99634", "#FBF0C9"),
        ("fish_mint", "#79B8A4", "#529380", "#D6EFE6"),
        ("fish_lilac", "#B98EC4", "#8E649B", "#EBD9F0"),
    ]:
        env["marine"][name] = [
            write_svg(f"marine/{name}_0.svg", 44, 28, "\n".join([
                paper_shape(f'<polygon points="13,14 3,6 6,14 3,22" fill="{fin_c}"/>', bevel=False),
                paper_shape(f'<polygon points="18,8 25,3 27,9" fill="{fin_c}"/>', bevel=False),
                paper_shape(f'<path d="M11,14 Q22,4 37,13 Q39,14 37,15 Q22,24 11,14 Z" fill="{body_c}"/>'),
                f'  <rect x="21" y="9" width="4" height="10" rx="2" fill="{stripe_c}"/>',
                '  <circle cx="31" cy="12.5" r="2.1" fill="#2E231D"/>',
                '  <circle cx="31.6" cy="11.9" r="0.8" fill="#FAF5EA"/>',
            ])),
            write_svg(f"marine/{name}_1.svg", 44, 28, "\n".join([
                paper_shape(f'<polygon points="13,14 5,9 7,14 5,19" fill="{fin_c}"/>', bevel=False),
                paper_shape(f'<polygon points="18,8 24,4 27,9" fill="{fin_c}"/>', bevel=False),
                paper_shape(f'<path d="M11,14 Q22,4 37,13 Q39,14 37,15 Q22,24 11,14 Z" fill="{body_c}"/>'),
                f'  <rect x="21" y="9" width="4" height="10" rx="2" fill="{stripe_c}"/>',
                '  <circle cx="31" cy="12.5" r="2.1" fill="#2E231D"/>',
                '  <circle cx="31.6" cy="11.9" r="0.8" fill="#FAF5EA"/>',
            ])),
        ]

    env["marine"]["dolphin"] = [
        write_svg("marine/dolphin_0.svg", 112, 62, "\n".join([
            paper_shape('<polygon points="22,34 6,22 13,35 7,48 24,39" fill="#5C91AE"/>', bevel=False),
            paper_shape('<path d="M46,22 Q51,5 65,11 Q59,19 62,23 Z" fill="#5C91AE"/>', bevel=False),
            paper_shape('<path d="M18,36 Q42,12 78,19 Q92,22 104,31 Q106,36 94,37 Q72,44 44,41 Q28,40 18,36 Z" fill="#77ADC8"/>'),
            '  <path d="M34,39 Q60,32 92,35 Q68,44 34,39 Z" fill="#DCEBF2"/>',
            paper_shape('<polygon points="62,36 52,51 71,42" fill="#5C91AE"/>', bevel=False),
            '  <circle cx="83" cy="28" r="2.5" fill="#2B2420"/>',
            '  <circle cx="83.7" cy="27.2" r="0.9" fill="#FAF5EA"/>',
        ])),
        write_svg("marine/dolphin_1.svg", 112, 62, "\n".join([
            paper_shape('<polygon points="22,36 7,29 14,39 10,53 25,41" fill="#5C91AE"/>', bevel=False),
            paper_shape('<path d="M46,22 Q51,5 65,11 Q59,19 62,23 Z" fill="#5C91AE"/>', bevel=False),
            paper_shape('<path d="M18,36 Q42,12 78,19 Q92,22 104,31 Q106,36 94,37 Q72,44 44,41 Q28,40 18,36 Z" fill="#77ADC8"/>'),
            '  <path d="M34,39 Q60,32 92,35 Q68,44 34,39 Z" fill="#DCEBF2"/>',
            paper_shape('<polygon points="62,36 56,52 73,41" fill="#5C91AE"/>', bevel=False),
            '  <circle cx="83" cy="28" r="2.5" fill="#2B2420"/>',
            '  <circle cx="83.7" cy="27.2" r="0.9" fill="#FAF5EA"/>',
        ])),
    ]

    env["marine"]["shark"] = [
        write_svg("marine/shark_0.svg", 124, 66, "\n".join([
            paper_shape('<polygon points="24,34 4,14 16,35 9,53 28,40" fill="#5B6E7A"/>', bevel=False),
            paper_shape('<polygon points="50,26 60,4 74,24" fill="#5B6E7A"/>', bevel=False),
            paper_shape('<path d="M20,36 Q56,16 98,24 L118,33 Q106,43 86,44 Q52,47 20,36 Z" fill="#738896"/>'),
            '  <path d="M34,40 Q68,35 108,36 Q96,45 62,45 Z" fill="#EAE7DF"/>',
            paper_shape('<polygon points="66,39 54,57 78,44" fill="#5B6E7A"/>', bevel=False),
            '  <line x1="77" y1="31" x2="76" y2="38" stroke="#2E3840" stroke-opacity="0.45" stroke-width="1.8"/>',
            '  <line x1="81" y1="31" x2="80" y2="38" stroke="#2E3840" stroke-opacity="0.45" stroke-width="1.8"/>',
            '  <line x1="85" y1="31" x2="84" y2="38" stroke="#2E3840" stroke-opacity="0.45" stroke-width="1.8"/>',
            '  <circle cx="98" cy="30" r="2.4" fill="#2B2420"/>',
            '  <polygon points="94,38 104,39 100,42 97,39 95,42" fill="#FAF6EC"/>',
        ])),
        write_svg("marine/shark_1.svg", 124, 66, "\n".join([
            paper_shape('<polygon points="24,35 9,20 18,36 13,50 28,40" fill="#5B6E7A"/>', bevel=False),
            paper_shape('<polygon points="50,26 60,4 74,24" fill="#5B6E7A"/>', bevel=False),
            paper_shape('<path d="M20,36 Q56,16 98,24 L118,33 Q106,43 86,44 Q52,47 20,36 Z" fill="#738896"/>'),
            '  <path d="M34,40 Q68,35 108,36 Q96,45 62,45 Z" fill="#EAE7DF"/>',
            paper_shape('<polygon points="66,39 58,56 79,43" fill="#5B6E7A"/>', bevel=False),
            '  <line x1="77" y1="31" x2="76" y2="38" stroke="#2E3840" stroke-opacity="0.45" stroke-width="1.8"/>',
            '  <line x1="81" y1="31" x2="80" y2="38" stroke="#2E3840" stroke-opacity="0.45" stroke-width="1.8"/>',
            '  <line x1="85" y1="31" x2="84" y2="38" stroke="#2E3840" stroke-opacity="0.45" stroke-width="1.8"/>',
            '  <circle cx="98" cy="30" r="2.4" fill="#2B2420"/>',
            '  <polygon points="94,38 104,39 100,42 97,39 95,42" fill="#FAF6EC"/>',
        ])),
    ]

    env["fx"] = {
        "starburst": [
            write_svg("fx/starburst_0.svg", 128, 128, "\n".join([
                paper_shape(f'<polygon points="{star_pts(64,64,11,58,32,-math.pi/2)}" fill="#E0674C"/>'),
                paper_shape(f'<polygon points="{star_pts(64,64,9,43,23,-math.pi/2)}" fill="#F2B44E"/>'),
                paper_shape(f'<polygon points="{star_pts(64,64,7,25,13,-math.pi/2)}" fill="#FBF3DF"/>'),
            ])),
            write_svg("fx/starburst_1.svg", 128, 128, "\n".join([
                paper_shape(f'<polygon points="{star_pts(64,64,11,61,35,-math.pi/2+0.15)}" fill="#E0674C"/>'),
                paper_shape(f'<polygon points="{star_pts(64,64,9,46,26,-math.pi/2-0.12)}" fill="#F2B44E"/>'),
                paper_shape(f'<polygon points="{star_pts(64,64,7,28,15,-math.pi/2+0.2)}" fill="#FBF3DF"/>'),
            ])),
        ],
        "puff": [
            write_svg("fx/puff.svg", 48, 48, paper_shape(
                '<path d="M16,35 A10,10 0 1,1 14,18 A12,12 0 1,1 34,19 A10,10 0 1,1 32,35 Z" fill="#F5EFE2"/>',
                sdx=1.5, sdy=2.5
            )),
        ],
        "confetti": [
            write_svg("fx/confetti.svg", 16, 12, paper_shape(
                '<polygon points="2,2 14,1 13,10 1,11" fill="#FFFFFF"/>', sdx=1, sdy=1
            )),
        ],
        "crane": [
            write_svg("fx/crane.svg", 64, 64, "\n".join([
                paper_shape('<polygon points="10,44 32,30 54,44 32,54" fill="#F5EDE0"/>'),
                paper_shape('<polygon points="24,38 12,16 36,32" fill="#EBE0CE"/>'),
                paper_shape('<polygon points="36,38 50,12 42,42" fill="#FBF6EC"/>'),
                paper_shape('<polygon points="48,14 58,18 49,20" fill="#E29E63"/>', bevel=False),
            ])),
        ],
        "pointer": [
            write_svg("fx/pointer.svg", 36, 36, paper_shape(
                '<polygon points="11,4 25,4 25,17 32,17 18,33 4,17 11,17" fill="#F7F1E3"/>'
            )),
        ],
    }

    return env


def main():
    os.makedirs(SVG_DIR, exist_ok=True)
    # Remove old lollipop flower SVGs if present
    for stale in ("terrain/flower_0.svg", "terrain/flower_1.svg"):
        p = os.path.join(SVG_DIR, stale)
        if os.path.exists(p):
            os.remove(p)

    manifest = {
        "version": 2,
        "scraps": generate_all_scraps(),
        "accessories": generate_accessories(),
        "field": generate_field_elements(),
    }
    manifest_path = os.path.join(ASSETS_DIR, "manifest.json")
    with open(manifest_path, "w", encoding="utf-8") as f:
        json.dump(manifest, f, indent=2)
    print(f"Generated modular SVG assets & manifest v2 at {manifest_path}")


if __name__ == "__main__":
    main()
