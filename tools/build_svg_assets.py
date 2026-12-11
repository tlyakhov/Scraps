#!/usr/bin/env python3
"""
Generates Scraps' modular paper-cutout SVG library under assets/svg/ and assets/manifest.json.

Features:
- Distinct body proportions & locomotion modes (Bipedal: Orangutan, Sloth, Bear;
  Quadruped: Capybara, Giraffe, Dog, Cat, Zebra, Armadillo, Fox)
- Species-accurate sculpted head shapes & detailed multi-frame expressive faces
  (idle blink, shoot, shock, 3-frame hurt) with zero face-blocking eyewear
- Rich fashion accessories: Hats (9), Torso Outfits (6), Neckwear (5 incl. curved Hero Cape
  with neck collar), and Extras (5)
- Modular field elements (sun, clouds, detailed botanical flowers, varied terrain props,
  multi-frame swimming marine life, FX)
"""
import glob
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
# 1. SPECIES-SPECIFIC MULTI-FRAME EXPRESSIVE FACES (ViewBox 52 x 40)
#    Each animal has distinct eye geometry, brows, nose/nostrils, and mouth!
# =============================================================================
def build_face_svgs(prefix, opts=None):
    opts = opts or {}
    eye_style = opts.get("eye_style", "round")  # round | capy | cat | fox | sloth | giraffe | primate | bear | beady
    cheek_color = opts.get("cheek", "#E89C8A")
    nose_markup = opts.get("nose", '<ellipse cx="40" cy="21" rx="4.2" ry="3.2" fill="#3D2B22"/>')
    mouth_idle = opts.get("mouth_idle", "")
    whiskers = opts.get("whiskers", "")
    tongue = opts.get("tongue", False)
    eye_x = opts.get("eye_x", 22)
    eye_y = opts.get("eye_y", 15)
    brow_col = opts.get("brow_col", "#4A3327")
    show_cheek = opts.get("show_cheek", True)

    cheek = (
        f'  <ellipse cx="{eye_x - 2.5}" cy="{eye_y + 8.5}" rx="5.0" ry="3.0" fill="{cheek_color}" opacity="0.72"/>'
        if show_cheek else ""
    )
    tongue_idle = '  <rect x="30" y="25" width="7" height="7.5" rx="3.4" fill="#E57A7A"/>' if tongue else ""
    tongue_big = '  <rect x="30" y="25" width="7.5" height="9.5" rx="3.6" fill="#E57A7A"/>' if tongue else ""

    # ---- IDLE 0: Species-specific distinctive eyes! ----
    if eye_style == "capy":
        # Iconic calm half-lidded horizontal capybara eye with serene brow crease
        eye_idle0 = (
            f'  <path d="M{eye_x - 6.5},{eye_y - 3.6} Q{eye_x},{eye_y - 5.2} {eye_x + 6.5},{eye_y - 3.0}" '
            f'fill="none" stroke="#7E5236" stroke-width="1.8" stroke-linecap="round"/>\n'
            f'  <rect x="{eye_x - 6.2}" y="{eye_y - 1.8}" width="12.4" height="4.5" rx="2.2" fill="#36241B"/>\n'
            f'  <circle cx="{eye_x + 2.2}" cy="{eye_y - 0.2}" r="1.4" fill="#FFF9EE"/>'
        )
    elif eye_style == "cat":
        # Almond slanty feline eye with amber iris & vertical slit pupil!
        eye_idle0 = (
            f'  <path d="M{eye_x - 6.5},{eye_y} Q{eye_x},{eye_y - 6.2} {eye_x + 6.5},{eye_y - 1.2} Q{eye_x},{eye_y + 5.5} {eye_x - 6.5},{eye_y} Z" fill="#82A86C"/>\n'
            f'  <ellipse cx="{eye_x + 0.4}" cy="{eye_y - 0.3}" rx="2.0" ry="4.1" fill="#2A201B"/>\n'
            f'  <circle cx="{eye_x + 2.0}" cy="{eye_y - 2.0}" r="1.5" fill="#FFFBF0"/>'
        )
    elif eye_style == "fox":
        # Clever tilted vulpine eye with sly upper slant
        eye_idle0 = (
            f'  <path d="M{eye_x - 6.0},{eye_y + 1.2} Q{eye_x},{eye_y - 5.2} {eye_x + 6.2},{eye_y - 2.2} Q{eye_x + 1},{eye_y + 4.2} {eye_x - 6.0},{eye_y + 1.2} Z" fill="#3A281E"/>\n'
            f'  <circle cx="{eye_x + 1.8}" cy="{eye_y - 1.4}" r="1.6" fill="#FFF9EE"/>\n'
            f'  <path d="M{eye_x - 5.5},{eye_y - 4.5} Q{eye_x},{eye_y - 6.8} {eye_x + 5.5},{eye_y - 4.8}" fill="none" stroke="#9C431C" stroke-width="1.8" stroke-linecap="round"/>'
        )
    elif eye_style == "sloth":
        # Warm sleepy smiling eyes nested cleanly in sloth eye-mask bands
        eye_idle0 = (
            f'  <ellipse cx="{eye_x}" cy="{eye_y}" rx="4.2" ry="3.8" fill="#2F241E"/>\n'
            f'  <path d="M{eye_x - 5.2},{eye_y - 2.6} Q{eye_x},{eye_y - 4.5} {eye_x + 5.2},{eye_y - 1.5}" fill="none" stroke="#2F241E" stroke-width="2.0" stroke-linecap="round"/>\n'
            f'  <circle cx="{eye_x + 1.4}" cy="{eye_y - 1.2}" r="1.5" fill="#FFF9EE"/>'
        )
    elif eye_style == "giraffe":
        # Big gentle almond giraffe eye with cute curved eyelashes!
        eye_idle0 = (
            f'  <ellipse cx="{eye_x}" cy="{eye_y}" rx="4.4" ry="5.0" fill="#3B291F"/>\n'
            f'  <circle cx="{eye_x + 1.5}" cy="{eye_y - 1.8}" r="1.7" fill="#FFF9EE"/>\n'
            f'  <path d="M{eye_x - 4.5},{eye_y - 3.8} L{eye_x - 7.5},{eye_y - 5.8} M{eye_x - 2.2},{eye_y - 4.8} L{eye_x - 4.2},{eye_y - 7.4}" '
            f'stroke="#3B291F" stroke-width="1.8" stroke-linecap="round"/>'
        )
    elif eye_style == "primate":
        # Expressive close-set primate eye with warm brow & bright sclera gleam
        eye_idle0 = (
            f'  <ellipse cx="{eye_x}" cy="{eye_y}" rx="4.6" ry="4.8" fill="#F8F1E2"/>\n'
            f'  <circle cx="{eye_x + 0.8}" cy="{eye_y + 0.2}" r="3.2" fill="#3A251A"/>\n'
            f'  <circle cx="{eye_x + 2.0}" cy="{eye_y - 1.3}" r="1.4" fill="#FFFBF0"/>\n'
            f'  <path d="M{eye_x - 5.5},{eye_y - 5.2} Q{eye_x},{eye_y - 7.4} {eye_x + 5.5},{eye_y - 4.8}" fill="none" stroke="{brow_col}" stroke-width="2.4" stroke-linecap="round"/>'
        )
    elif eye_style == "bear":
        # Warm friendly bear eye with cute light tan eyebrow dot!
        eye_idle0 = (
            f'  <ellipse cx="{eye_x}" cy="{eye_y - 6.8}" rx="3.4" ry="1.8" fill="#C99D76"/>\n'
            f'  <ellipse cx="{eye_x}" cy="{eye_y}" rx="4.2" ry="4.6" fill="#2E1E16"/>\n'
            f'  <circle cx="{eye_x + 1.4}" cy="{eye_y - 1.5}" r="1.6" fill="#FFF9EE"/>'
        )
    elif eye_style == "beady":
        # Bright curious armadillo eye with subtle lid rim
        eye_idle0 = (
            f'  <circle cx="{eye_x}" cy="{eye_y}" r="4.0" fill="#2F221A"/>\n'
            f'  <circle cx="{eye_x + 1.3}" cy="{eye_y - 1.4}" r="1.5" fill="#FFF9EE"/>\n'
            f'  <path d="M{eye_x - 4.2},{eye_y - 4.2} Q{eye_x},{eye_y - 5.8} {eye_x + 4.2},{eye_y - 3.8}" fill="none" stroke="#8C735F" stroke-width="1.6" stroke-linecap="round"/>'
        )
    else:
        # Cheerful expressive round eye (Dog, Zebra) with arched eyebrow
        eye_idle0 = (
            f'  <ellipse cx="{eye_x}" cy="{eye_y}" rx="4.5" ry="5.0" fill="#35241B"/>\n'
            f'  <circle cx="{eye_x + 1.6}" cy="{eye_y - 1.7}" r="1.7" fill="#FFF9EE"/>\n'
            f'  <path d="M{eye_x - 4.8},{eye_y - 6.2} Q{eye_x},{eye_y - 8.4} {eye_x + 4.8},{eye_y - 5.8}" fill="none" stroke="{brow_col}" stroke-width="2.1" stroke-linecap="round"/>'
        )

    # IDLE 1 (gentle happy blink!)
    eye_idle1 = (
        f'  <path d="M{eye_x - 5.5},{eye_y + 1} Q{eye_x},{eye_y - 3.4} {eye_x + 5.5},{eye_y + 1}" '
        f'fill="none" stroke="#35241B" stroke-width="3.0" stroke-linecap="round"/>'
    )

    # SHOOT 0 & 1 (determined firing brow + open yell)
    eye_shoot0 = (
        f'  <polygon points="{eye_x - 6.2},{eye_y - 4.2} {eye_x + 6.2},{eye_y - 0.2} {eye_x + 6.2},{eye_y + 3.8} {eye_x - 6.2},{eye_y + 1.4}" fill="#35241B"/>\n'
        f'  <circle cx="{eye_x + 1.4}" cy="{eye_y + 0.6}" r="1.2" fill="#FFF9EE"/>'
    )
    eye_shoot1 = (
        f'  <polygon points="{eye_x - 6.2},{eye_y - 3.0} {eye_x + 6.2},{eye_y + 0.8} {eye_x + 6.2},{eye_y + 4.4} {eye_x - 6.2},{eye_y + 2.0}" fill="#35241B"/>\n'
        f'  <ellipse cx="{eye_x + 9}" cy="{eye_y + 12}" rx="3.8" ry="3.3" fill="#4A3327"/>'
    )

    # SHOCK 0 & 1 (wide-eyed airborne panic!)
    eye_shock0 = (
        f'  <circle cx="{eye_x}" cy="{eye_y}" r="6.6" fill="#FAF5EA"/>\n'
        f'  <circle cx="{eye_x + 0.8}" cy="{eye_y}" r="3.4" fill="#35241B"/>\n'
        f'  <circle cx="{eye_x + 2.0}" cy="{eye_y - 1.6}" r="1.5" fill="#FFF9EE"/>\n'
        f'  <ellipse cx="{eye_x + 9}" cy="{eye_y + 12}" rx="4.2" ry="5.0" fill="#4A3327"/>'
    )
    eye_shock1 = (
        f'  <circle cx="{eye_x}" cy="{eye_y}" r="7.0" fill="#FAF5EA"/>\n'
        f'  <circle cx="{eye_x - 0.8}" cy="{eye_y + 0.6}" r="3.1" fill="#35241B"/>\n'
        f'  <circle cx="{eye_x + 1.4}" cy="{eye_y - 1.8}" r="1.5" fill="#FFF9EE"/>\n'
        f'  <ellipse cx="{eye_x + 9}" cy="{eye_y + 12.5}" rx="4.8" ry="5.6" fill="#4A3327"/>'
    )

    # HURT 0, 1, 2 (bold, super-readable 3-frame animated hurt cycle!)
    eye_hurt0 = (
        f'  <path d="M{eye_x - 6.2},{eye_y - 5.2} L{eye_x + 4.2},{eye_y} L{eye_x - 6.2},{eye_y + 5.2}" '
        f'fill="none" stroke="#35241B" stroke-width="3.6" stroke-linecap="round" stroke-linejoin="round"/>\n'
        f'  <path d="M{eye_x + 3.5},{eye_y + 12.5} Q{eye_x + 8.5},{eye_y + 8.2} {eye_x + 13.5},{eye_y + 13}" '
        f'fill="none" stroke="#4A3327" stroke-width="2.9" stroke-linecap="round"/>\n'
        f'  <circle cx="{eye_x - 7.8}" cy="{eye_y + 5.8}" r="3.0" fill="#7CC2DD"/>'
    )
    eye_hurt1 = (
        f'  <path d="M{eye_x - 5.8},{eye_y - 5.2} L{eye_x + 5.8},{eye_y + 5.2} M{eye_x + 5.8},{eye_y - 5.2} L{eye_x - 5.8},{eye_y + 5.2}" '
        f'fill="none" stroke="#35241B" stroke-width="3.6" stroke-linecap="round"/>\n'
        f'  <ellipse cx="{eye_x + 8.5}" cy="{eye_y + 12.5}" rx="5.2" ry="4.0" fill="#4A3327"/>\n'
        f'  <ellipse cx="{eye_x + 8.5}" cy="{eye_y + 14.0}" rx="3.1" ry="1.9" fill="#E57A7A"/>\n'
        f'  <circle cx="{eye_x - 10.5}" cy="{eye_y + 2}" r="3.2" fill="#7CC2DD"/>'
    )
    eye_hurt2 = (
        f'  <circle cx="{eye_x}" cy="{eye_y}" r="6.6" fill="#FAF5EA"/>\n'
        f'  <path d="M{eye_x},{eye_y} m-1.3,0 a1.9,1.9 0 1,1 3.8,0 a4.2,4.2 0 1,1 -8.0,0" '
        f'fill="none" stroke="#35241B" stroke-width="2.5" stroke-linecap="round"/>\n'
        f'  <path d="M{eye_x + 2},{eye_y + 12.5} Q{eye_x + 5.5},{eye_y + 9.2} {eye_x + 9},{eye_y + 12.5} Q{eye_x + 12.5},{eye_y + 15} {eye_x + 15},{eye_y + 11}" '
        f'fill="none" stroke="#4A3327" stroke-width="2.7" stroke-linecap="round"/>\n'
        f'  <polygon points="{eye_x - 8.8},{eye_y - 9.8} {eye_x - 6.2},{eye_y - 15} {eye_x - 3.6},{eye_y - 9.8}" fill="#F2B44E"/>'
    )

    def make(name, eye_part, extra=""):
        content = "\n".join(x for x in [cheek, eye_part, f"  {nose_markup}", whiskers, extra] if x)
        return write_svg(f"scraps/{prefix}/face_{name}.svg", 52, 40, content)

    idle_extras = "\n".join(x for x in [mouth_idle, tongue_idle] if x)
    return {
        "idle": [make("idle_0", eye_idle0, idle_extras), make("idle_1", eye_idle1, idle_extras)],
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
#    Rich species-authentic head shapes, distinct proportions & bipedal/quadruped rigs!
# =============================================================================
def generate_all_scraps():
    scraps_manifest = {}

    # 1. CAPYBARA (QUADRUPED — long low barrel + iconic rectangular flat-topped snout & split lip!)
    sp = "capybara"
    body = write_svg(
        f"scraps/{sp}/body.svg", 98, 56,
        "\n".join([
            paper_shape('<path d="M6,30 Q6,6 32,5 L70,7 Q93,10 92,31 Q91,51 50,51 Q8,51 6,30 Z" fill="#B57E52"/>'),
            '  <path d="M16,22 Q48,18 82,23" fill="none" stroke="#FFFBF0" stroke-opacity="0.22" stroke-width="2"/>',
            '  <ellipse cx="48" cy="39" rx="31" ry="10" fill="#CFA178"/>',
            '  <path d="M8,31 Q12,12 28,9 Q18,22 20,46 Q10,44 8,31 Z" fill="#9A6842" opacity="0.45"/>',
        ])
    )
    head = write_svg(
        f"scraps/{sp}/head.svg", 76, 50,
        "\n".join([
            # High-set tiny rounded capybara ears
            paper_shape('<ellipse cx="18" cy="10" rx="5.2" ry="6.2" transform="rotate(-14 18 10)" fill="#8B5B39"/>', bevel=False),
            # Signature long flat-topped rectangular snout with squared nose bridge
            paper_shape('<path d="M7,19 Q9,7 27,6 L61,8 Q71,10 71,24 Q71,38 58,41 L18,41 Q6,39 7,19 Z" fill="#C68E60"/>'),
            # Warm highlight along the flat top bridge of the snout
            '  <path d="M22,9 L59,11" fill="none" stroke="#E5B990" stroke-width="3" stroke-linecap="round" opacity="0.55"/>',
            # Distinct darker squared blunt muzzle end
            '  <path d="M48,9 L61,10 Q70,12 70,24 Q70,37 58,40 L47,40 Q45,25 48,9 Z" fill="#A16C47"/>',
            # Front tiny rounded ear
            paper_shape('<ellipse cx="11" cy="11" rx="5.5" ry="7" transform="rotate(-22 11 11)" fill="#A16C47"/>', bevel=False),
            '  <ellipse cx="11" cy="12" rx="2.6" ry="3.8" transform="rotate(-22 11 12)" fill="#D8B08E"/>',
        ])
    )
    faces = build_face_svgs(sp, {
        "eye_style": "capy",
        "eye_x": 17,
        "eye_y": 14,
        "nose": (
            '<path d="M36,12 Q42,10 47,13 Q48,18 45,21 L38,21 Q35,17 36,12 Z" fill="#462F22"/>\n'
            '  <circle cx="40" cy="16" r="1.4" fill="#2A1A12"/>\n'
            '  <circle cx="45" cy="16.5" r="1.3" fill="#2A1A12"/>'
        ),
        "mouth_idle": (
            '  <path d="M42,21 L42,25 M37,27 Q42,24 46,27" fill="none" stroke="#462F22" stroke-width="2.1" stroke-linecap="round"/>'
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
            "faceOffset": [10, 3],
            "legs": {
                "bBack": [27, 94], "bFront": [76, 94],
                "fBack": [37, 96], "fFront": [84, 96],
            },
            "anchors": {
                "back": [34, 68],
                "neck": [78, 73],
                "outfit": [54, 80],
                "hat": [-2, -18],
            },
        },
    }

    # 2. GIRAFFE (QUADRUPED — tall neck, ossicones, spotted blaze, big lashed eyes & tapered cream muzzle!)
    sp = "giraffe"
    body = write_svg(
        f"scraps/{sp}/body.svg", 68, 86,
        "\n".join([
            paper_shape('<polygon points="36,56 44,2 58,4 56,60" fill="#E8BB5E"/>'),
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
        f"scraps/{sp}/head.svg", 68, 48,
        "\n".join([
            # Iconic giraffe ossicones with furry dark brown knobs
            paper_shape('<rect x="19" y="5" width="4.2" height="14" rx="2" fill="#C7963E"/>', bevel=False),
            '  <circle cx="21" cy="5" r="4.4" fill="#784A29"/>',
            paper_shape('<rect x="29" y="4" width="4.2" height="14" rx="2" fill="#C7963E"/>', bevel=False),
            '  <circle cx="31" cy="4" r="4.4" fill="#784A29"/>',
            # Pointed leaf-shaped giraffe ear with cream inner ear
            paper_shape('<path d="M18,18 Q6,13 3,18 Q9,26 19,25 Z" fill="#D4A246"/>', bevel=False),
            '  <path d="M16,20 Q9,17 7,19 Q11,23 17,23 Z" fill="#F5E4C3"/>',
            # Sculpted long tapered giraffe face + forehead spot
            paper_shape('<path d="M15,17 Q24,10 38,15 L57,22 Q63,29 55,35 L20,33 Q13,28 15,17 Z" fill="#ECC167"/>'),
            '  <polygon points="24,15 31,15 30,21 23,20" fill="#9A6237" opacity="0.8"/>',
            # Soft cream giraffe muzzle
            '  <ellipse cx="51" cy="28" rx="10.5" ry="7.2" fill="#F6E6C6"/>',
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
        "eye_style": "giraffe",
        "eye_x": 19,
        "eye_y": 15,
        "nose": (
            '<ellipse cx="38" cy="19" rx="2.6" ry="1.8" transform="rotate(-18 38 19)" fill="#6B4229"/>\n'
            '  <ellipse cx="43.5" cy="19.5" rx="2.1" ry="1.5" transform="rotate(14 43.5 19.5)" fill="#6B4229"/>'
        ),
        "mouth_idle": '  <path d="M35,25 Q40,28.5 45,25" fill="none" stroke="#6B4229" stroke-width="2.0" stroke-linecap="round"/>',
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
            "faceOffset": [5, 3],
            "tailPos": [36, 72],
            "legs": {
                "bBack": [43, 76], "bFront": [72, 76],
                "fBack": [49, 76], "fFront": [77, 76],
            },
            "anchors": {
                "back": [40, 68],
                "neck": [75, 42],
                "outfit": [52, 61],
                "hat": [-3, -12],
            },
        },
    }

    # 3. DOG (QUADRUPED — sculpted puppy head, floppy+perked ear charm, shiny nose, w-mouth & happy tongue!)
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
        f"scraps/{sp}/head.svg", 68, 58,
        "\n".join([
            # Back perked ear
            paper_shape('<path d="M29,22 Q36,4 45,10 Q48,18 44,26 Z" fill="#BD7B3E"/>', bevel=False),
            # Sculpted canine head + projecting snout
            paper_shape('<path d="M9,35 Q9,15 31,16 Q49,17 55,27 L62,33 Q63,47 46,51 Q13,52 9,35 Z" fill="#E09F5E"/>'),
            # Warm cream canine muzzle & jowls
            '  <path d="M16,40 Q31,30 61,34 Q62,49 41,51 Q18,51 16,40 Z" fill="#F7EBD8"/>',
            # Cute cream eyebrow spot & freckle dots on muzzle
            '  <ellipse cx="38" cy="24" rx="4.5" ry="2.6" fill="#F7EBD8"/>',
            '  <circle cx="48" cy="42" r="1.2" fill="#B88250" opacity="0.65"/>',
            '  <circle cx="52" cy="40" r="1.2" fill="#B88250" opacity="0.65"/>',
            # Expressive floppy folded front dog ear!
            paper_shape('<path d="M26,20 Q12,16 7,30 Q6,41 16,41 Q24,38 26,20 Z" fill="#B8763A"/>', sdx=1.5, sdy=2),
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
        "eye_style": "round",
        "eye_x": 20,
        "eye_y": 15,
        "tongue": True,
        "nose": (
            '<ellipse cx="42" cy="19" rx="5.6" ry="4.4" fill="#36241B"/>\n'
            '  <ellipse cx="40.5" cy="17.4" rx="2.0" ry="1.1" fill="#FFF9EE" opacity="0.55"/>'
        ),
        "mouth_idle": (
            '  <path d="M41,23 L41,26 M34,26 Q38,29 41,26 Q44,29 47,26" fill="none" stroke="#4A3327" stroke-width="2.1" stroke-linecap="round"/>'
        ),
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
                "outfit": [60, 75],
                "hat": [-2, -16],
            },
        },
    }

    # 4. CAT (QUADRUPED — sculpted feline cheeks, tall pointed ears, green slit-pupil cat eyes, :3 mouth & whiskers!)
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
        f"scraps/{sp}/head.svg", 64, 58,
        "\n".join([
            paper_shape('<polygon points="29,23 41,4 49,25" fill="#5C565B"/>', bevel=False),
            '  <polygon points="34,21 41,10 45,22" fill="#E8A39B"/>',
            # Sculpted feline head with subtle fluffy cheek tufts!
            paper_shape('<path d="M10,36 Q10,17 32,17 Q54,17 55,35 Q56,45 48,50 Q33,55 16,50 Q7,45 10,36 Z" fill="#F4EDE2"/>'),
            '  <polygon points="12,28 30,17 35,29 16,35" fill="#DE9A6B"/>',
            # Classic forehead kitty stripe markings
            '  <path d="M35,19 L34,25 M40,19 L40,26 M45,20 L46,25" stroke="#5C565B" stroke-width="2.1" stroke-linecap="round" opacity="0.6"/>',
            paper_shape('<polygon points="10,27 13,5 29,21" fill="#EFE6D8"/>', bevel=False),
            '  <polygon points="14,23 16,11 25,21" fill="#E8A39B"/>',
        ])
    )
    tail = write_svg(
        f"scraps/{sp}/tail.svg", 28, 52,
        paper_shape('<path d="M18,48 Q0,38 4,12 Q6,0 16,2 Q20,6 14,15 Q10,32 25,40 Z" fill="#5C565B"/>')
    )
    faces = build_face_svgs(sp, {
        "eye_style": "cat",
        "eye_x": 20,
        "eye_y": 15,
        "nose": '<polygon points="31,19 38,19 34.5,23.5" fill="#E38A84"/>',
        "mouth_idle": '  <path d="M29,26 Q32,29 34.5,25.5 Q37,29 40,26" fill="none" stroke="#5C4942" stroke-width="2.0" stroke-linecap="round"/>',
        "whiskers": (
            '  <line x1="36" y1="21" x2="50" y2="17" stroke="#8C7E72" stroke-width="1.8" stroke-linecap="round"/>\n'
            '  <line x1="36" y1="23.5" x2="51" y2="23.5" stroke="#8C7E72" stroke-width="1.8" stroke-linecap="round"/>\n'
            '  <line x1="36" y1="26" x2="49" y2="29" stroke="#8C7E72" stroke-width="1.8" stroke-linecap="round"/>'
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
                "outfit": [62, 74],
                "hat": [0, -15],
            },
        },
    }

    # 5. ORANGUTAN (BIPEDAL — shaggy red crest, huge cheek flanges, soulful primate face & extra-long arms!)
    sp = "orangutan"
    body = write_svg(
        f"scraps/{sp}/body.svg", 64, 68,
        "\n".join([
            paper_shape('<path d="M16,12 Q32,4 48,12 L56,30 Q60,54 46,62 L18,62 Q4,54 8,30 Z" fill="#C45B2C"/>'),
            '  <polygon points="8,24 3,34 11,36 5,45 14,48 13,22" fill="#A94920"/>',
            '  <polygon points="56,24 61,34 53,36 59,45 50,48 51,22" fill="#A94920"/>',
            '  <ellipse cx="35" cy="41" rx="17" ry="16" fill="#DA7D4D"/>',
            '  <line x1="34" y1="12" x2="34" y2="58" stroke="#FFFBF0" stroke-opacity="0.18" stroke-width="2"/>',
        ])
    )
    head = write_svg(
        f"scraps/{sp}/head.svg", 68, 60,
        "\n".join([
            # Shaggy wispy rust-orange hair crest on crown
            paper_shape('<path d="M18,14 Q24,2 32,7 Q39,1 45,10 Q52,6 50,16 Z" fill="#B54E24"/>', bevel=False),
            paper_shape('<ellipse cx="34" cy="33" rx="29" ry="23" fill="#C45B2C"/>'),
            # Iconic wide ridged orangutan cheek flanges!
            paper_shape('<ellipse cx="16" cy="36" rx="13" ry="17" fill="#9E421E"/>', bevel=False, sdx=1, sdy=1.5),
            paper_shape('<ellipse cx="51" cy="36" rx="11" ry="15" fill="#9E421E"/>', bevel=False, sdx=1, sdy=1.5),
            '  <path d="M11,28 Q8,36 12,44 M55,28 Q58,36 54,44" fill="none" stroke="#7A3014" stroke-width="2" stroke-linecap="round" opacity="0.5"/>',
            # Warm primate face disc + prominent lower muzzle
            paper_shape('<ellipse cx="38" cy="32" rx="17" ry="16" fill="#E3B488"/>', bevel=False),
            '  <ellipse cx="44" cy="39" rx="11" ry="8.5" fill="#D49E70"/>',
            # Pronounced curved primate brow ridge
            '  <path d="M23,22 Q38,17 51,23" fill="none" stroke="#9A3E1B" stroke-width="3.6" stroke-linecap="round"/>',
        ])
    )
    faces = build_face_svgs(sp, {
        "eye_style": "primate",
        "eye_x": 20,
        "eye_y": 15,
        "brow_col": "#8A3516",
        "nose": (
            '<ellipse cx="33" cy="20" rx="4.4" ry="2.4" fill="#BA8258"/>\n'
            '  <circle cx="31.5" cy="20" r="1.4" fill="#5A3420"/>\n'
            '  <circle cx="35.2" cy="20" r="1.4" fill="#5A3420"/>'
        ),
        "mouth_idle": '  <path d="M26,27 Q34,32 42,26" fill="none" stroke="#5A3420" stroke-width="2.4" stroke-linecap="round"/>',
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
                "outfit": [62, 69],
                "hat": [-2, -23],
            },
        },
    }

    # 6. SLOTH (BIPEDAL — creamy heart face mask, sweeping dark teardrop eye bands, wide sloth smile & 3-clawed arms!)
    sp = "sloth"
    body = write_svg(
        f"scraps/{sp}/body.svg", 60, 64,
        "\n".join([
            paper_shape('<path d="M18,8 Q30,4 42,8 Q54,22 52,46 Q50,60 30,60 Q10,60 8,46 Q6,22 18,8 Z" fill="#9A8F83"/>'),
            '  <ellipse cx="33" cy="39" rx="16" ry="17" fill="#CFC6B9"/>',
            '  <line x1="30" y1="12" x2="30" y2="56" stroke="#FFFBF0" stroke-opacity="0.2" stroke-width="2"/>',
        ])
    )
    head = write_svg(
        f"scraps/{sp}/head.svg", 62, 54,
        "\n".join([
            # Fluffy shaggy sloth crown
            paper_shape('<ellipse cx="30" cy="27" rx="26" ry="22" fill="#9A8F83"/>'),
            '  <path d="M14,12 Q22,6 30,9 Q38,5 46,12" fill="none" stroke="#807569" stroke-width="3" stroke-linecap="round"/>',
            # Unmistakable cream heart-shaped sloth face mask
            paper_shape('<path d="M16,24 Q16,10 31,13 Q37,14 42,11 Q54,13 53,27 Q53,43 35,44 Q16,43 16,24 Z" fill="#F4EDE0"/>', bevel=False),
            # Signature bold dark-brown curved teardrop sloth eye masks sweeping down!
            '  <path d="M21,21 Q30,17 38,24 Q37,33 27,31 Q19,29 21,21 Z" fill="#5E5247"/>',
            '  <path d="M44,21 Q51,18 54,25 Q52,32 45,30 Q41,28 44,21 Z" fill="#5E5247"/>',
        ])
    )
    faces = build_face_svgs(sp, {
        "eye_style": "sloth",
        "eye_x": 18,
        "eye_y": 15,
        "show_cheek": False,
        "nose": (
            '<ellipse cx="31" cy="19" rx="4.4" ry="3.1" fill="#42362E"/>\n'
            '  <ellipse cx="30" cy="17.9" rx="1.5" ry="0.9" fill="#FFF9EE" opacity="0.45"/>'
        ),
        "mouth_idle": (
            '  <path d="M22,25.5 Q30,31 38,24.5" fill="none" stroke="#42362E" stroke-width="2.3" stroke-linecap="round"/>'
        ),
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
            "armBack": build_arm_svg(sp, "arm_back", 11, 38, "#7D7369", "#8E8378", claws=True),
            "armFront": build_arm_svg(sp, "arm_front", 11, 38, "#9A8F83", "#A79C90", claws=True),
            "tail": None,
        },
        "faces": faces,
        "rig": {
            "bodyPos": [62, 70],
            "headPos": [66, 28],
            "faceOffset": [5, 2],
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
                "outfit": [62, 71],
                "hat": [-2, -21],
            },
        },
    }

    # 7. ZEBRA (QUADRUPED — converging forehead stripes, spiky forelock tuft, dark equine muzzle!)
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
        f"scraps/{sp}/head.svg", 62, 48,
        "\n".join([
            # Spiky black-and-white forelock tuft + pointed striped ears
            paper_shape('<polygon points="16,17 19,3 28,15" fill="#3C3838"/>', bevel=False),
            paper_shape('<polygon points="10,20 6,5 20,16" fill="#F5EFE3"/>', bevel=False),
            '  <polygon points="10,17 9,9 16,16" fill="#3C3838"/>',
            # Sculpted angular equine head
            paper_shape('<path d="M10,19 Q23,10 40,17 L56,26 Q59,37 47,40 L15,36 Z" fill="#F6F0E4"/>'),
            # Bold zebra facial stripes converging toward nose!
            '  <polygon points="14,19 20,16 24,25 18,27" fill="#3C3838"/>',
            '  <polygon points="25,14 31,15 32,26 27,26" fill="#3C3838"/>',
            '  <polygon points="35,16 40,18 39,27 35,27" fill="#3C3838"/>',
            # Dark charcoal equine muzzle
            '  <ellipse cx="49" cy="32" rx="9.5" ry="7.4" fill="#444040"/>',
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
        "eye_style": "round",
        "eye_x": 19,
        "eye_y": 15,
        "brow_col": "#3C3838",
        "nose": (
            '<ellipse cx="39" cy="21" rx="2.6" ry="2.0" transform="rotate(-15 39 21)" fill="#242020"/>\n'
            '  <ellipse cx="44" cy="21.5" rx="2.2" ry="1.7" transform="rotate(15 44 21.5)" fill="#242020"/>'
        ),
        "mouth_idle": '  <path d="M36,27 Q41,29.5 46,26.5" fill="none" stroke="#242020" stroke-width="2.0" stroke-linecap="round"/>',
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
            "faceOffset": [3, 3],
            "tailPos": [36, 70],
            "legs": {
                "bBack": [42, 84], "bFront": [74, 84],
                "fBack": [49, 84], "fFront": [80, 84],
            },
            "anchors": {
                "back": [40, 65],
                "neck": [76, 54],
                "outfit": [58, 70],
                "hat": [-5, -10],
            },
        },
    }

    # 8. ARMADILLO (QUADRUPED — armored scale head-shield, extra-long pink-lined ears & long pointed snout!)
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
        f"scraps/{sp}/head.svg", 64, 52,
        "\n".join([
            # Extra-long iconic upright armadillo ears!
            paper_shape('<ellipse cx="21" cy="14" rx="5.5" ry="12.5" transform="rotate(-10 21 14)" fill="#C4AB94"/>', bevel=False),
            paper_shape('<ellipse cx="12" cy="16" rx="6" ry="13.5" transform="rotate(-22 12 16)" fill="#D6BE9F"/>', bevel=False),
            '  <ellipse cx="12" cy="17" rx="3.0" ry="7.5" transform="rotate(-22 12 17)" fill="#EAB8A8"/>',
            # Long pointed tapered armadillo snout
            paper_shape('<path d="M9,29 Q20,18 39,25 L59,36 Q57,46 37,46 L11,45 Z" fill="#E1CBB3"/>'),
            # Layered armored head-shield plate over crown & bridge of nose!
            paper_shape('<path d="M10,25 Q23,19 42,27 L39,33 Q24,28 10,32 Z" fill="#A58E79"/>', bevel=False, sdx=1, sdy=1.2),
            '  <path d="M18,24 L17,30 M26,24 L25,30 M34,26 L32,31" stroke="#85705D" stroke-width="1.6" opacity="0.65"/>',
        ])
    )
    tail = write_svg(
        f"scraps/{sp}/tail.svg", 30, 22,
        paper_shape('<polygon points="26,4 4,13 9,19 29,12" fill="#9A8876"/>')
    )
    faces = build_face_svgs(sp, {
        "eye_style": "beady",
        "eye_x": 19,
        "eye_y": 16,
        "nose": '<ellipse cx="46" cy="20" rx="3.8" ry="3.0" fill="#523E32"/>',
        "mouth_idle": '  <path d="M34,25 Q40,27.5 45,24.5" fill="none" stroke="#6E5546" stroke-width="1.9" stroke-linecap="round"/>',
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
            "faceOffset": [6, 8],
            "tailPos": [26, 86],
            "legs": {
                "bBack": [38, 92], "bFront": [74, 92],
                "fBack": [45, 93], "fFront": [80, 93],
            },
            "anchors": {
                "back": [46, 60],
                "neck": [84, 78],
                "outfit": [57, 76],
                "hat": [-6, -6],
            },
        },
    }

    # 9. FOX (QUADRUPED — sharp triangular snout, dark-tipped tall ears, zig-zag white cheek tufts & sly tilted eyes!)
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
        f"scraps/{sp}/head.svg", 68, 58,
        "\n".join([
            paper_shape('<polygon points="26,25 36,4 44,24" fill="#BA5528"/>', bevel=False),
            '  <polygon points="32,12 36,4 40,12" fill="#3B302C"/>',
            # Sharp sleek triangular fox face
            paper_shape('<polygon points="6,37 16,18 39,20 64,38 41,53 11,50" fill="#E1773E"/>'),
            # Zig-zagging fluffy white fox cheek & lower jaw fur!
            '  <polygon points="7,41 15,36 22,40 31,35 62,39 41,53 12,50" fill="#FBF4E7"/>',
            paper_shape('<polygon points="9,26 14,3 28,22" fill="#DC713A"/>', bevel=False),
            '  <polygon points="12,11 14,3 20,11" fill="#3B302C"/>',
            '  <polygon points="13,23 15,13 23,22" fill="#F7E7D0"/>',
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
        "eye_style": "fox",
        "eye_x": 18,
        "eye_y": 15,
        "nose": (
            '<ellipse cx="45" cy="19" rx="4.5" ry="3.4" fill="#32251F"/>\n'
            '  <circle cx="44" cy="18" r="1.2" fill="#FFF9EE" opacity="0.5"/>'
        ),
        "mouth_idle": '  <path d="M32,26 Q38,29.5 44,25" fill="none" stroke="#4D3529" stroke-width="2.0" stroke-linecap="round"/>',
        "whiskers": (
            '  <line x1="36" y1="22" x2="48" y2="21" stroke="#B89E8A" stroke-width="1.4" stroke-linecap="round"/>\n'
            '  <line x1="36" y1="24.5" x2="47" y2="26.5" stroke="#B89E8A" stroke-width="1.4" stroke-linecap="round"/>'
        ),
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
                "outfit": [60, 75],
                "hat": [-6, -12],
            },
        },
    }

    # 10. BEAR (BIPEDAL — big fuzzy round ears, tan eyebrow dots, broad bear muzzle, wide dark nose & inverted-Y smile!)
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
        f"scraps/{sp}/head.svg", 66, 56,
        "\n".join([
            paper_shape('<circle cx="42" cy="11" r="9" fill="#6B4631"/>', bevel=False),
            '  <circle cx="42" cy="12" r="4.5" fill="#A67A5A"/>',
            paper_shape('<ellipse cx="31" cy="30" rx="25" ry="22" fill="#8C5F43"/>'),
            paper_shape('<circle cx="15" cy="12" r="9.5" fill="#82563C"/>', bevel=False),
            '  <circle cx="15" cy="13" r="4.8" fill="#BA8E6D"/>',
            # Broad sculpted bear snout muzzle
            paper_shape('<ellipse cx="48" cy="36" rx="13" ry="10.2" fill="#CFA37C"/>', bevel=False, sdx=1, sdy=1.5),
        ])
    )
    tail = write_svg(
        f"scraps/{sp}/tail.svg", 18, 18,
        paper_shape('<circle cx="9" cy="9" r="7" fill="#6B4631"/>')
    )
    faces = build_face_svgs(sp, {
        "eye_style": "bear",
        "eye_x": 19,
        "eye_y": 15,
        "nose": (
            '<path d="M35,17 Q41,15 47,17 Q48,22 41,24 Q34,22 35,17 Z" fill="#352218"/>\n'
            '  <ellipse cx="39.5" cy="18.2" rx="2.2" ry="1.0" fill="#FFF9EE" opacity="0.4"/>'
        ),
        "mouth_idle": (
            '  <path d="M41,24 L41,28 M35,29 Q38,31 41,28 Q44,31 47,29" fill="none" stroke="#462E22" stroke-width="2.2" stroke-linecap="round"/>'
        ),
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
            "faceOffset": [7, 4],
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
                "outfit": [62, 69],
                "hat": [-2, -20],
            },
        },
    }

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
# 3. MODULAR FASHION ACCESSORIES (Hats, Torso Outfits, Neckwear, Extras — ZERO face-blocking eyewear!)
# =============================================================================
def generate_accessories():
    acc = {"hat": {}, "outfit": {}, "neckwear": {}, "extra": {}}

    # ---- HATS (9 options, viewBox 56 x 40) ----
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
    acc["hat"]["sailor_cap"] = [write_svg("accessories/hat_sailor.svg", 56, 40, "\n".join([
        paper_shape('<path d="M12,26 Q28,14 44,26 L41,35 L15,35 Z" fill="#FAF6EC"/>'),
        '  <rect x="14" y="30" width="28" height="5" rx="2" fill="#2E5F82"/>',
        '  <path d="M15,33 L9,39 M18,33 L13,39" stroke="#2E5F82" stroke-width="2.4" stroke-linecap="round"/>',
        '  <circle cx="28" cy="24" r="2.6" fill="{{TEAM_COLOR}}"/>',
    ]))]
    acc["hat"]["chef_hat"] = [write_svg("accessories/hat_chef.svg", 56, 40, "\n".join([
        paper_shape('<path d="M16,26 Q10,20 15,13 Q20,8 28,11 Q36,7 41,13 Q46,20 40,26 Z" fill="#FAF6EC"/>'),
        paper_shape('<rect x="16" y="25" width="24" height="10" rx="2.5" fill="#F2ECE0"/>', bevel=False),
        '  <line x1="22" y1="26" x2="22" y2="34" stroke="#D8CEBE" stroke-width="1.5"/>',
        '  <line x1="28" y1="26" x2="28" y2="34" stroke="#D8CEBE" stroke-width="1.5"/>',
        '  <line x1="34" y1="26" x2="34" y2="34" stroke="#D8CEBE" stroke-width="1.5"/>',
    ]))]

    # ---- TORSO OUTFITS / FASHION (replaces face-hiding eyewear! ViewBox 64 x 52, centered on torso) ----
    acc["outfit"]["vest"] = [write_svg("accessories/outfit_vest.svg", 64, 52, "\n".join([
        paper_shape('<path d="M14,10 L26,10 L32,20 L38,10 L50,10 L53,42 Q32,46 11,42 Z" fill="{{TEAM_COLOR}}"/>'),
        # Tailored dark lapels & brass buttons
        '  <polygon points="24,10 32,20 26,24 20,14" fill="{{TEAM_DARK}}"/>',
        '  <polygon points="40,10 32,20 38,24 44,14" fill="{{TEAM_DARK}}"/>',
        '  <line x1="32" y1="20" x2="32" y2="43" stroke="{{TEAM_DARK}}" stroke-width="1.8"/>',
        '  <circle cx="35.5" cy="27" r="2.2" fill="#F2C14E"/>',
        '  <circle cx="35.5" cy="35" r="2.2" fill="#F2C14E"/>',
    ]))]
    acc["outfit"]["overalls"] = [write_svg("accessories/outfit_overalls.svg", 64, 52, "\n".join([
        # Classic craft denim overalls with straps, bib pocket & brass buckles!
        paper_shape('<rect x="19" y="8" width="6.5" height="20" rx="2.5" fill="#4C6D8A"/>', bevel=False),
        paper_shape('<rect x="38.5" y="8" width="6.5" height="20" rx="2.5" fill="#4C6D8A"/>', bevel=False),
        paper_shape('<path d="M14,22 L50,22 L52,44 Q32,48 12,44 Z" fill="#5A7E9E"/>'),
        '  <rect x="24" y="27" width="16" height="11" rx="3" fill="#486985"/>',
        '  <circle cx="22.2" cy="23.5" r="2.3" fill="#F2C14E"/>',
        '  <circle cx="41.8" cy="23.5" r="2.3" fill="#F2C14E"/>',
        '  <path d="M16,42 Q32,45 48,42" fill="none" stroke="#E8D2A4" stroke-width="1.4" stroke-dasharray="3 2.5"/>',
    ]))]
    acc["outfit"]["striped_tee"] = [write_svg("accessories/outfit_striped_tee.svg", 64, 52, "\n".join([
        paper_shape('<path d="M14,12 Q32,8 50,12 L53,40 Q32,44 11,40 Z" fill="#FAF5EA"/>'),
        '  <rect x="13" y="16" width="38" height="4.5" rx="1.5" fill="{{TEAM_COLOR}}"/>',
        '  <rect x="12" y="25" width="40" height="4.5" rx="1.5" fill="{{TEAM_COLOR}}"/>',
        '  <rect x="12" y="34" width="40" height="4.5" rx="1.5" fill="{{TEAM_COLOR}}"/>',
    ]))]
    acc["outfit"]["hoodie"] = [write_svg("accessories/outfit_hoodie.svg", 64, 52, "\n".join([
        paper_shape('<path d="M12,13 Q32,7 52,13 L54,43 Q32,47 10,43 Z" fill="{{TEAM_COLOR}}"/>'),
        # Folded collar & kangaroo pocket + cream drawstrings
        '  <path d="M22,12 Q32,19 42,12" fill="none" stroke="{{TEAM_DARK}}" stroke-width="3.2" stroke-linecap="round"/>',
        '  <path d="M28,15 L27,25 M36,15 L37,25" stroke="#FAF4E6" stroke-width="2.0" stroke-linecap="round"/>',
        paper_shape('<path d="M20,30 L44,30 L46,41 Q32,43 18,41 Z" fill="{{TEAM_DARK}}"/>', bevel=False, sdx=1, sdy=1.2),
    ]))]
    acc["outfit"]["tutu"] = [write_svg("accessories/outfit_tutu.svg", 64, 52, "\n".join([
        # Layered pleated origami ballet tutu around the waist!
        paper_shape(
            '<path d="M14,29 L50,29 L60,42 Q50,47 42,42 Q32,48 22,42 Q14,47 4,42 Z" fill="#F2B4C2"/>',
            sdx=1.5, sdy=2.2
        ),
        '  <path d="M16,29 L48,29 L55,39 Q46,43 39,39 Q32,44 25,39 Q18,43 9,39 Z" fill="#FAD4DD" opacity="0.88"/>',
        paper_shape('<rect x="14" y="25" width="36" height="6" rx="3" fill="{{TEAM_COLOR}}"/>', bevel=False),
        '  <circle cx="32" cy="28" r="3.2" fill="#FAF4E6"/>',
    ]))]
    acc["outfit"]["belt"] = [write_svg("accessories/outfit_belt.svg", 64, 52, "\n".join([
        # Explorer leather utility belt with gold buckle & craft pouch
        paper_shape('<rect x="10" y="25" width="44" height="8.5" rx="3.5" fill="#6E4A32"/>'),
        paper_shape('<rect x="26" y="23.5" width="12" height="11.5" rx="2.5" fill="#F2C14E"/>', bevel=False),
        '  <rect x="29" y="26.2" width="6" height="6" rx="1" fill="#6E4A32"/>',
        paper_shape('<rect x="41" y="28" width="10" height="11" rx="3" fill="#8C6244"/>', bevel=False, sdx=1, sdy=1.5),
        '  <circle cx="46" cy="33" r="1.5" fill="#F2C14E"/>',
    ]))]

    # ---- NECKWEAR (5 options + Hero Cape collar!) ----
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
    acc["neckwear"]["cape"] = [
        write_svg("accessories/neck_cape_0.svg", 86, 66, "\n".join([
            paper_shape(
                '<path d="M72,14 C56,16 32,18 10,32 C16,42 22,52 16,60 C34,54 52,54 64,44 C70,34 73,24 72,14 Z" fill="{{TEAM_DARK}}"/>',
                bevel=False, sdx=2, sdy=3, sop=0.18
            ),
            paper_shape(
                '<path d="M73,13 C58,12 36,16 14,26 C8,34 10,44 6,52 C18,48 26,56 38,50 C48,46 58,48 66,38 C72,30 75,21 73,13 Z" fill="{{TEAM_COLOR}}"/>',
                sdx=2, sdy=2.8, sop=0.22
            ),
            '  <path d="M68,16 C52,20 34,26 16,38" fill="none" stroke="#FFFBF0" stroke-opacity="0.34" stroke-width="2.2" stroke-linecap="round"/>',
            '  <path d="M67,20 C52,27 36,35 22,48" fill="none" stroke="{{TEAM_DARK}}" stroke-opacity="0.42" stroke-width="2.4" stroke-linecap="round"/>',
            '  <path d="M69,24 C58,32 48,40 39,48" fill="none" stroke="{{TEAM_DARK}}" stroke-opacity="0.32" stroke-width="2.0" stroke-linecap="round"/>',
            '  <path d="M8,50 C18,46 27,54 38,48 C48,44 58,46 65,37" fill="none" stroke="#F4CA64" stroke-width="2.2" stroke-linecap="round" opacity="0.88"/>',
        ])),
        write_svg("accessories/neck_cape_1.svg", 86, 66, "\n".join([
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

    # ---- EXTRAS (4 options) ----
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
# 4. MODULAR FIELD ELEMENTS (Sun, Clouds, Detailed Flowers & Varied Terrain Props, Marine, FX)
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

    # Modular 2-frame glowing paper-cutout Crescent Moon!
    env["moon"] = [
        write_svg("env/moon_0.svg", 132, 132, "\n".join([
            '  <circle cx="66" cy="66" r="56" fill="#DCE8FA" opacity="0.16"/>',
            '  <circle cx="66" cy="66" r="46" fill="#EBF2FC" opacity="0.22"/>',
            paper_shape(
                '<path d="M84,22 A44,44 0 1,0 108,88 A34,34 0 1,1 84,22 Z" fill="#F4EFDC"/>',
                sdx=2.5, sdy=3.5, sop=0.22
            ),
            '  <circle cx="52" cy="58" r="5.5" fill="#DFD8BE" opacity="0.72"/>',
            '  <circle cx="64" cy="84" r="4.2" fill="#DFD8BE" opacity="0.65"/>',
            '  <circle cx="44" cy="76" r="3.0" fill="#DFD8BE" opacity="0.6"/>',
        ])),
        write_svg("env/moon_1.svg", 132, 132, "\n".join([
            '  <circle cx="66" cy="66" r="60" fill="#DCE8FA" opacity="0.22"/>',
            '  <circle cx="66" cy="66" r="49" fill="#EBF2FC" opacity="0.26"/>',
            paper_shape(
                '<path d="M84,22 A44,44 0 1,0 108,88 A34,34 0 1,1 84,22 Z" fill="#F8F3E2"/>',
                sdx=2.5, sdy=3.5, sop=0.22
            ),
            '  <circle cx="52" cy="58" r="5.5" fill="#DFD8BE" opacity="0.72"/>',
            '  <circle cx="64" cy="84" r="4.2" fill="#DFD8BE" opacity="0.65"/>',
            '  <circle cx="44" cy="76" r="3.0" fill="#DFD8BE" opacity="0.6"/>',
        ])),
    ]

    # Modular 2-frame twinkling paper-cutout Star!
    env["star"] = [
        write_svg("env/star_0.svg", 24, 24,
            f'  <polygon points="{star_pts(12,12,4,10,3.2,0)}" fill="#FFF8E0"/>'
        ),
        write_svg("env/star_1.svg", 24, 24,
            f'  <polygon points="{star_pts(12,12,4,7.5,2.4,0.38)}" fill="#F6E6B4"/>'
        ),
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
                '  <path d="M26,34 Q18,22 6,16 Q16,20 20,24 Q12,14 14,8 Q20,16 24,24" fill="#7BA470"/>',
                '  <path d="M26,34 Q26,18 26,4 Q30,14 28,24" fill="#8EB682"/>',
                '  <path d="M26,34 Q34,22 46,16 Q36,20 32,24 Q40,14 38,8 Q32,16 28,24" fill="#749B69"/>',
                '  <path d="M26,34 Q16,28 8,28 Q16,24 24,30" fill="#698F5F"/>',
                '  <path d="M26,34 Q36,28 44,28 Q36,24 28,30" fill="#698F5F"/>',
            ])),
        ],
        "mushroom": [
            write_svg("terrain/mushroom.svg", 42, 34, "\n".join([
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
        "flower_daisy": [
            write_svg("terrain/flower_daisy_0.svg", 44, 44, "\n".join([
                '  <path d="M21,42 Q19,30 16,18" fill="none" stroke="#6E9660" stroke-width="2.4" stroke-linecap="round"/>',
                '  <path d="M22,42 Q26,33 30,24" fill="none" stroke="#6E9660" stroke-width="2.1" stroke-linecap="round"/>',
                '  <path d="M20,36 Q10,33 9,26 Q16,27 20,33 Z" fill="#7DA66E"/>',
                '  <path d="M22,38 Q32,36 36,30 Q29,30 23,35 Z" fill="#7DA66E"/>',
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
                '  <path d="M21,44 Q11,34 10,20 Q17,27 21,40 Z" fill="#749E67"/>',
                '  <path d="M21,44 Q32,35 33,22 Q26,28 21,40 Z" fill="#82AC74"/>',
                '  <path d="M21,44 Q20,32 20,21" fill="none" stroke="#638B57" stroke-width="2.5" stroke-linecap="round"/>',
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
        "tree_snow_pine": [
            write_svg("terrain/tree_snow_pine.svg", 64, 96, "\n".join([
                paper_shape('<rect x="27" y="72" width="10" height="22" rx="2.5" fill="#7D6250"/>', bevel=False, sdx=1.5, sdy=2, sop=0.14),
                paper_shape('<polygon points="32,36 7,76 57,76" fill="#5D8280"/>', bevel=False, sdx=1.5, sdy=2, sop=0.14),
                '  <path d="M32,36 L17,60 Q24,56 32,61 Q40,56 47,60 Z" fill="#F2F8FC"/>',
                paper_shape('<polygon points="32,20 12,56 52,56" fill="#6D9492"/>', bevel=False, sdx=1.5, sdy=2, sop=0.14),
                '  <path d="M32,20 L20,42 Q26,38 32,43 Q38,38 44,42 Z" fill="#F7FBFF"/>',
                paper_shape('<polygon points="32,6 17,36 47,36" fill="#82ABA8"/>', bevel=False, sdx=1.5, sdy=2, sop=0.14),
                '  <path d="M32,6 L22,26 Q27,22 32,27 Q37,22 42,26 Z" fill="#FFFFFF"/>',
            ])),
        ],
        "ice_crystal": [
            write_svg("terrain/ice_crystal_0.svg", 48, 52, "\n".join([
                paper_shape('<polygon points="15,49 8,24 16,18 22,49" fill="#9ED6EE" fill-opacity="0.88"/>', bevel=False, sdx=1.2, sdy=1.8, sop=0.12),
                paper_shape('<polygon points="29,49 24,10 32,4 39,14 36,49" fill="#BDE9FA" fill-opacity="0.92"/>', bevel=False, sdx=1.2, sdy=1.8, sop=0.12),
                '  <polygon points="32,4 32,49 36,49 39,14" fill="#8CCAE6" fill-opacity="0.65"/>',
                paper_shape('<polygon points="34,49 37,27 43,23 45,49" fill="#DDF5FF" fill-opacity="0.9"/>', bevel=False, sdx=1.0, sdy=1.5, sop=0.1),
                '  <path d="M27,16 L31,12 L31,26" fill="none" stroke="#FFFFFF" stroke-width="1.8" stroke-linecap="round"/>',
            ])),
            write_svg("terrain/ice_crystal_1.svg", 48, 52, "\n".join([
                paper_shape('<polygon points="15,49 8,24 16,18 22,49" fill="#A8DCF2" fill-opacity="0.9"/>', bevel=False, sdx=1.2, sdy=1.8, sop=0.12),
                paper_shape('<polygon points="29,49 24,10 32,4 39,14 36,49" fill="#CEF0FD" fill-opacity="0.94"/>', bevel=False, sdx=1.2, sdy=1.8, sop=0.12),
                '  <polygon points="32,4 32,49 36,49 39,14" fill="#96D2EC" fill-opacity="0.6"/>',
                paper_shape('<polygon points="34,49 37,27 43,23 45,49" fill="#E9F9FF" fill-opacity="0.92"/>', bevel=False, sdx=1.0, sdy=1.5, sop=0.1),
                '  <circle cx="31" cy="14" r="2.2" fill="#FFFFFF"/>',
            ])),
        ],
        "cattail_reed": [
            write_svg("terrain/cattail_reed_0.svg", 44, 56, "\n".join([
                '  <path d="M18,54 Q13,34 11,14" fill="none" stroke="#6E9462" stroke-width="2.6" stroke-linecap="round"/>',
                '  <path d="M24,54 Q26,32 29,10" fill="none" stroke="#5E8554" stroke-width="2.8" stroke-linecap="round"/>',
                '  <path d="M22,54 Q32,40 38,26" fill="none" stroke="#7BA36E" stroke-width="2.4" stroke-linecap="round"/>',
                '  <path d="M19,54 Q8,42 5,30" fill="none" stroke="#7BA36E" stroke-width="2.2" stroke-linecap="round"/>',
                paper_shape('<rect x="8.2" y="13" width="5.8" height="14" rx="2.9" fill="#7D4F35"/>', bevel=False, sdx=1, sdy=1.5, sop=0.12),
                paper_shape('<rect x="26" y="9" width="6.2" height="15" rx="3.1" fill="#6F442C"/>', bevel=False, sdx=1, sdy=1.5, sop=0.12),
            ])),
            write_svg("terrain/cattail_reed_1.svg", 44, 56, "\n".join([
                '  <path d="M18,54 Q16,34 15,14" fill="none" stroke="#6E9462" stroke-width="2.6" stroke-linecap="round"/>',
                '  <path d="M24,54 Q28,32 33,11" fill="none" stroke="#5E8554" stroke-width="2.8" stroke-linecap="round"/>',
                '  <path d="M22,54 Q34,40 40,28" fill="none" stroke="#7BA36E" stroke-width="2.4" stroke-linecap="round"/>',
                '  <path d="M19,54 Q10,42 8,30" fill="none" stroke="#7BA36E" stroke-width="2.2" stroke-linecap="round"/>',
                paper_shape('<rect x="12.2" y="13" width="5.8" height="14" rx="2.9" fill="#7D4F35"/>', bevel=False, sdx=1, sdy=1.5, sop=0.12),
                paper_shape('<rect x="30" y="10" width="6.2" height="15" rx="3.1" fill="#6F442C"/>', bevel=False, sdx=1, sdy=1.5, sop=0.12),
            ])),
        ],
        "lily_pad": [
            write_svg("terrain/lily_pad.svg", 48, 28, "\n".join([
                paper_shape('<path d="M6,20 A18,7.5 0 1,1 38,16 L24,20 Z" fill="#689E68"/>', bevel=False, sdx=1, sdy=1.5, sop=0.12),
                '  <ellipse cx="22" cy="18" rx="10" ry="3.2" fill="#82B67C" fill-opacity="0.5"/>',
                paper_shape('<path d="M24,18 L18,10 L23,12 L26,6 L29,12 L34,10 L28,18 Z" fill="#F4A8B8"/>', bevel=False, sdx=1, sdy=1.2, sop=0.1),
                '  <circle cx="26" cy="14" r="2.2" fill="#F6D56A"/>',
            ])),
        ],
        "streetlamp": [
            write_svg("terrain/streetlamp.svg", 44, 88, "\n".join([
                paper_shape('<rect x="19" y="22" width="5.5" height="64" rx="2" fill="#525B63"/>', bevel=False, sdx=1.5, sdy=2, sop=0.14),
                paper_shape('<rect x="14" y="78" width="15.5" height="8" rx="2.5" fill="#464E56"/>', bevel=False, sdx=1.2, sdy=1.5, sop=0.14),
                '  <path d="M21.8,24 Q22,12 31,12" fill="none" stroke="#525B63" stroke-width="3.6" stroke-linecap="round"/>',
                paper_shape('<polygon points="24,12 38,12 35,23 27,23" fill="#FAE29C"/>', bevel=False, sdx=1, sdy=1.2, sop=0.12),
                '  <path d="M23,12 L39,12 L31,6 Z" fill="#464E56"/>',
                '  <rect x="26" y="22" width="10" height="2.4" rx="1" fill="#464E56"/>',
            ])),
        ],
        "traffic_cone": [
            write_svg("terrain/traffic_cone.svg", 34, 38, "\n".join([
                paper_shape('<rect x="5" y="31" width="24" height="5.5" rx="2" fill="#C9593B"/>', bevel=False, sdx=1, sdy=1.5, sop=0.14),
                paper_shape('<polygon points="14,6 20,6 26,32 8,32" fill="#E36D45"/>', bevel=False, sdx=1, sdy=1.5, sop=0.14),
                '  <polygon points="12.5,14 21.5,14 23,20 11,20" fill="#FAF4E8"/>',
                '  <polygon points="10.2,24 23.8,24 24.8,28 9.2,28" fill="#FAF4E8"/>',
            ])),
        ],
        "brick_pillar": [
            write_svg("terrain/brick_pillar.svg", 46, 62, "\n".join([
                paper_shape('<rect x="10" y="14" width="26" height="46" rx="2" fill="#B85F47"/>', bevel=False, sdx=1.5, sdy=2, sop=0.15),
                '  <line x1="10" y1="24" x2="36" y2="24" stroke="#E8DAC6" stroke-width="1.6"/>',
                '  <line x1="10" y1="34" x2="36" y2="34" stroke="#E8DAC6" stroke-width="1.6"/>',
                '  <line x1="10" y1="44" x2="36" y2="44" stroke="#E8DAC6" stroke-width="1.6"/>',
                '  <line x1="10" y1="54" x2="36" y2="54" stroke="#E8DAC6" stroke-width="1.6"/>',
                '  <line x1="23" y1="14" x2="23" y2="24" stroke="#E8DAC6" stroke-width="1.5"/>',
                '  <line x1="17" y1="24" x2="17" y2="34" stroke="#E8DAC6" stroke-width="1.5"/>',
                '  <line x1="29" y1="24" x2="29" y2="34" stroke="#E8DAC6" stroke-width="1.5"/>',
                '  <line x1="23" y1="34" x2="23" y2="44" stroke="#E8DAC6" stroke-width="1.5"/>',
                '  <line x1="17" y1="44" x2="17" y2="54" stroke="#E8DAC6" stroke-width="1.5"/>',
                '  <line x1="29" y1="44" x2="29" y2="54" stroke="#E8DAC6" stroke-width="1.5"/>',
                paper_shape('<rect x="6" y="8" width="34" height="7.5" rx="2" fill="#CFC6B8"/>', bevel=False, sdx=1.2, sdy=1.5, sop=0.14),
            ])),
        ],
        "glass_prism": [
            write_svg("terrain/glass_prism_0.svg", 50, 60, "\n".join([
                paper_shape('<polygon points="25,4 40,26 34,56 16,56 10,26" fill="#A6E4F7" fill-opacity="0.62"/>', bevel=False, sdx=1.2, sdy=1.8, sop=0.1),
                '  <polygon points="25,4 40,26 25,56" fill="#6DC5E4" fill-opacity="0.38"/>',
                '  <polygon points="25,4 17,28 25,56 33,28" fill="#FFFFFF" fill-opacity="0.35"/>',
                '  <polygon points="10,26 25,4 40,26 34,56 16,56" fill="none" stroke="#F4FDFF" stroke-width="1.8" stroke-opacity="0.88"/>',
                '  <polygon points="10,56 4,36 11,30 16,56" fill="#E8B8F4" fill-opacity="0.52" stroke="#FFFFFF" stroke-width="1.2"/>',
                '  <polygon points="34,56 40,34 46,38 42,56" fill="#9AF2DC" fill-opacity="0.52" stroke="#FFFFFF" stroke-width="1.2"/>',
            ])),
            write_svg("terrain/glass_prism_1.svg", 50, 60, "\n".join([
                paper_shape('<polygon points="25,4 40,26 34,56 16,56 10,26" fill="#BCEBFA" fill-opacity="0.66"/>', bevel=False, sdx=1.2, sdy=1.8, sop=0.1),
                '  <polygon points="25,4 40,26 25,56" fill="#7DD1EE" fill-opacity="0.34"/>',
                '  <polygon points="25,4 17,28 25,56 33,28" fill="#FFF7D6" fill-opacity="0.36"/>',
                '  <polygon points="10,26 25,4 40,26 34,56 16,56" fill="none" stroke="#FFFFFF" stroke-width="1.9" stroke-opacity="0.92"/>',
                '  <polygon points="10,56 4,36 11,30 16,56" fill="#9AF2DC" fill-opacity="0.55" stroke="#FFFFFF" stroke-width="1.2"/>',
                '  <polygon points="34,56 40,34 46,38 42,56" fill="#F6C2E8" fill-opacity="0.55" stroke="#FFFFFF" stroke-width="1.2"/>',
                '  <circle cx="23" cy="18" r="2.2" fill="#FFFFFF"/>',
            ])),
        ],
        "dry_shrub": [
            write_svg("terrain/dry_shrub.svg", 48, 36, "\n".join([
                '  <path d="M24,34 L24,14 M24,25 L12,16 M24,22 L35,14 M17,19 L14,10 M31,17 L34,9 M24,29 L9,26 M24,29 L39,25" '
                'fill="none" stroke="#8F6E4E" stroke-width="2.4" stroke-linecap="round"/>',
                '  <circle cx="12" cy="15" r="3" fill="#B5936B"/>',
                '  <circle cx="35" cy="14" r="2.8" fill="#A68259"/>',
                '  <circle cx="24" cy="12" r="3.2" fill="#C4A378"/>',
            ])),
        ],
    }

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
    # Remove old face-blocking eyewear & removed yuzu SVGs!
    for stale in glob.glob(os.path.join(SVG_DIR, "accessories", "eye_*.svg")):
        os.remove(stale)
    yuzu_path = os.path.join(SVG_DIR, "accessories", "extra_yuzu.svg")
    if os.path.exists(yuzu_path):
        os.remove(yuzu_path)

    manifest = {
        "version": 3,
        "scraps": generate_all_scraps(),
        "accessories": generate_accessories(),
        "field": generate_field_elements(),
    }
    manifest_path = os.path.join(ASSETS_DIR, "manifest.json")
    with open(manifest_path, "w", encoding="utf-8") as f:
        json.dump(manifest, f, indent=2)
    print(f"Generated modular SVG assets & manifest v3 at {manifest_path}")


if __name__ == "__main__":
    main()
