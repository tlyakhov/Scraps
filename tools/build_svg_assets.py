#!/usr/bin/env python3
"""
Converts Scraps' procedural paper-cutout art definitions into clean, editable
modular SVG files under assets/svg/ and generates assets/manifest.json.

Every Scrap animal is split into modular SVG parts:
  body.svg, head.svg, leg_back.svg, leg_front.svg, tail.svg (if tailed),
  and multi-frame animated faces:
    face_idle_0/1.svg, face_shoot_0/1.svg, face_shock_0/1.svg, face_hurt_0/1/2.svg

Field elements (sun, clouds, terrain boulders/trees/bushes/mushrooms/flowers/fossils,
marine life fish/dolphin/shark with multi-frame swimming, FX, weapons) are also
exported as modular SVG assets using the exact same manifest format.
"""
import json
import math
import os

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


def shadow_wrap(inner, dx=2, dy=3, opacity=0.22):
    """Creates a clean paper-cutout layered drop-shadow clone without heavy SVG filters."""
    return (
        f'  <g transform="translate({dx},{dy})" opacity="{opacity}" '
        f'style="filter:brightness(0.15)">\n{inner}\n  </g>\n'
        f"  <g>\n{inner}\n  </g>"
    )


def paper_shape(el, bevel=True, shadow=True, sdx=2, sdy=2.8, sop=0.2):
    out = []
    if shadow:
        # Clean silhouette shadow behind cut paper piece
        out.append(
            f'  <g transform="translate({sdx},{sdy})" opacity="{sop}">\n'
            f"    {el_recolor(el, '#2B1D13')}\n"
            f"  </g>"
        )
    out.append(f"  {el}")
    if bevel:
        # Subtle sunlit top-left cut-paper rim highlight
        out.append(
            f'  <g opacity="0.34" fill="none" stroke="#FFFBF0" stroke-width="1.4" '
            f'transform="translate(0.7,0.7)">\n'
            f"    {el_strip_fill(el)}\n"
            f"  </g>"
        )
    return "\n".join(out)


def el_recolor(el, color):
    import re
    return re.sub(r'fill="[^"]*"', f'fill="{color}"', el)


def el_strip_fill(el):
    import re
    s = re.sub(r'fill="[^"]*"', 'fill="none"', el)
    return s


# =============================================================================
# 1. SHARED MULTI-FRAME EXPRESSIVE FACES (reusable & per-species customizable!)
#    ViewBox: 48 x 36, centered around (24, 18)
# =============================================================================
def build_face_svgs(prefix, opts=None):
    opts = opts or {}
    sleepy = opts.get("sleepy", False)
    cheek_color = opts.get("cheek", "#E89C8A")
    nose_markup = opts.get("nose", '<ellipse cx="38" cy="19" rx="4" ry="3.2" fill="#3D2B22"/>')
    whiskers = opts.get("whiskers", "")
    tongue = opts.get("tongue", False)
    eye_x = opts.get("eye_x", 22)
    eye_y = opts.get("eye_y", 14)

    cheek = f'  <ellipse cx="{eye_x - 2}" cy="{eye_y + 8}" rx="4.5" ry="2.8" fill="{cheek_color}" opacity="0.72"/>'
    tongue_idle = '  <rect x="29" y="23" width="6" height="6.5" rx="3" fill="#E57A7A"/>' if tongue else ""
    tongue_big = '  <rect x="29" y="23" width="6.5" height="9" rx="3.2" fill="#E57A7A"/>' if tongue else ""

    # IDLE 0 (normal)
    if sleepy:
        eye_idle0 = f'  <rect x="{eye_x - 5}" y="{eye_y - 2}" width="10" height="4" rx="2" fill="#3B291F"/>'
    else:
        eye_idle0 = (
            f'  <ellipse cx="{eye_x}" cy="{eye_y}" rx="3.5" ry="4" fill="#3B291F"/>\n'
            f'  <circle cx="{eye_x + 1.2}" cy="{eye_y - 1.3}" r="1.2" fill="#FFF9EE"/>'
        )
    # IDLE 1 (gentle blink!)
    eye_idle1 = (
        f'  <path d="M{eye_x - 4.5},{eye_y + 1} Q{eye_x},{eye_y - 2.5} {eye_x + 4.5},{eye_y + 1}" '
        f'fill="none" stroke="#3B291F" stroke-width="2.4" stroke-linecap="round"/>'
    )

    # SHOOT 0 & 1 (focused squint + brow!)
    eye_shoot0 = (
        f'  <polygon points="{eye_x - 5},{eye_y - 3} {eye_x + 5},{eye_y} {eye_x + 5},{eye_y + 3} {eye_x - 5},{eye_y + 1}" fill="#3B291F"/>'
    )
    eye_shoot1 = (
        f'  <polygon points="{eye_x - 5},{eye_y - 2} {eye_x + 5},{eye_y + 1} {eye_x + 5},{eye_y + 3.5} {eye_x - 5},{eye_y + 1.5}" fill="#3B291F"/>\n'
        f'  <circle cx="{eye_x + 8}" cy="{eye_y + 11}" r="2.6" fill="#4A3327"/>'
    )

    # SHOCK 0 & 1 (jump / airborne tumble wide-eyed "whoa!")
    eye_shock0 = (
        f'  <circle cx="{eye_x}" cy="{eye_y}" r="5.2" fill="#FAF5EA"/>\n'
        f'  <circle cx="{eye_x + 0.5}" cy="{eye_y}" r="3.0" fill="#3B291F"/>\n'
        f'  <circle cx="{eye_x + 1.5}" cy="{eye_y - 1.4}" r="1.2" fill="#FFF9EE"/>\n'
        f'  <ellipse cx="{eye_x + 8}" cy="{eye_y + 11}" rx="3.2" ry="4" fill="#4A3327"/>'
    )
    eye_shock1 = (
        f'  <circle cx="{eye_x}" cy="{eye_y}" r="5.6" fill="#FAF5EA"/>\n'
        f'  <circle cx="{eye_x - 0.6}" cy="{eye_y + 0.5}" r="2.7" fill="#3B291F"/>\n'
        f'  <circle cx="{eye_x + 1.2}" cy="{eye_y - 1.6}" r="1.2" fill="#FFF9EE"/>\n'
        f'  <ellipse cx="{eye_x + 8}" cy="{eye_y + 11.5}" rx="3.8" ry="4.5" fill="#4A3327"/>'
    )

    # HURT 0, 1, 2 (3-frame animated hurt expression when hit by weapons!)
    # Frame 0: sharp "> <" wince + crinkled mouth
    eye_hurt0 = (
        f'  <path d="M{eye_x - 5},{eye_y - 4} L{eye_x + 3},{eye_y} L{eye_x - 5},{eye_y + 4}" '
        f'fill="none" stroke="#3B291F" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/>\n'
        f'  <path d="M{eye_x + 3},{eye_y + 11} Q{eye_x + 7},{eye_y + 8} {eye_x + 11},{eye_y + 11.5}" '
        f'fill="none" stroke="#4A3327" stroke-width="2.2" stroke-linecap="round"/>\n'
        f'  <circle cx="{eye_x - 6}" cy="{eye_y + 5}" r="2.2" fill="#8CC5DB"/>'
    )
    # Frame 1: dizzy "X" paper eye + open ouch mouth + flying teardrop!
    eye_hurt1 = (
        f'  <path d="M{eye_x - 4.5},{eye_y - 4} L{eye_x + 4.5},{eye_y + 4} M{eye_x + 4.5},{eye_y - 4} L{eye_x - 4.5},{eye_y + 4}" '
        f'fill="none" stroke="#3B291F" stroke-width="2.8" stroke-linecap="round"/>\n'
        f'  <ellipse cx="{eye_x + 7.5}" cy="{eye_y + 11.5}" rx="4.2" ry="3.2" fill="#4A3327"/>\n'
        f'  <ellipse cx="{eye_x + 7.5}" cy="{eye_y + 12.8}" rx="2.4" ry="1.4" fill="#E57A7A"/>\n'
        f'  <circle cx="{eye_x - 9}" cy="{eye_y + 2}" r="2.5" fill="#8CC5DB"/>'
    )
    # Frame 2: swirling dizzy spiral eye + wobbly grimace
    eye_hurt2 = (
        f'  <circle cx="{eye_x}" cy="{eye_y}" r="5.2" fill="#FAF5EA"/>\n'
        f'  <path d="M{eye_x},{eye_y} m-1,0 a1.5,1.5 0 1,1 3,0 a3.2,3.2 0 1,1 -6,0" '
        f'fill="none" stroke="#3B291F" stroke-width="1.9" stroke-linecap="round"/>\n'
        f'  <path d="M{eye_x + 2},{eye_y + 11.5} Q{eye_x + 5},{eye_y + 9} {eye_x + 8},{eye_y + 11.5} Q{eye_x + 11},{eye_y + 13.5} {eye_x + 13},{eye_y + 10.5}" '
        f'fill="none" stroke="#4A3327" stroke-width="2.1" stroke-linecap="round"/>\n'
        f'  <polygon points="{eye_x - 7},{eye_y - 9} {eye_x - 5},{eye_y - 13} {eye_x - 3},{eye_y - 9}" fill="#F2B44E"/>'
    )

    def make(name, eye_part, extra_tongue=""):
        content = "\n".join(x for x in [cheek, eye_part, f"  {nose_markup}", whiskers, extra_tongue] if x)
        return write_svg(f"scraps/{prefix}/face_{name}.svg", 48, 36, content)

    return {
        "idle": [make("idle_0", eye_idle0, tongue_idle), make("idle_1", eye_idle1, tongue_idle)],
        "shoot": [make("shoot_0", eye_shoot0), make("shoot_1", eye_shoot1)],
        "shock": [make("shock_0", eye_shock0, tongue_big), make("shock_1", eye_shock1, tongue_big)],
        "hurt": [make("hurt_0", eye_hurt0), make("hurt_1", eye_hurt1), make("hurt_2", eye_hurt2)],
    }


def build_leg_svg(species, slot, w, h, color, sock_color=None):
    # Pivot is at top-center (w/2 + 4, 4)
    vw = int(w + 10)
    vh = int(h + 10)
    cx = vw / 2
    r = min(6, w / 2)
    parts = [
        paper_shape(f'<rect x="{cx - w/2:.1f}" y="3" width="{w}" height="{h}" rx="{r:.1f}" fill="{color}"/>')
    ]
    if sock_color:
        parts.append(
            f'  <rect x="{cx - w/2:.1f}" y="{3 + h - 7:.1f}" width="{w}" height="7" rx="2.5" fill="{sock_color}"/>'
        )
    return write_svg(f"scraps/{species}/{slot}.svg", vw, vh, "\n".join(parts))


# =============================================================================
# 2. ALL 10 MODULAR ANIMAL SCRAPS
#    Coordinate space of assembled Scrap rig: 128 x 128 (center of mass at 64, 70)
#    Each part SVG is cleanly sized & anchored in manifest.json!
# =============================================================================
def generate_all_scraps():
    scraps_manifest = {}

    # 1. CAPYBARA
    sp = "capybara"
    body = write_svg(
        f"scraps/{sp}/body.svg", 84, 62,
        "\n".join([
            paper_shape('<path d="M8,32 Q4,7 28,4 L60,4 Q82,6 80,32 Q78,56 44,57 Q10,57 8,32 Z" fill="#B8845A"/>'),
            '  <line x1="17" y1="24" x2="70" y2="24" stroke="#FFFBF0" stroke-opacity="0.24" stroke-width="2"/>',
            '  <ellipse cx="42" cy="42" rx="24" ry="11" fill="#D5AA82"/>',
        ])
    )
    head = write_svg(
        f"scraps/{sp}/head.svg", 68, 52,
        "\n".join([
            paper_shape('<ellipse cx="18" cy="14" rx="6" ry="8" transform="rotate(-12 18 14)" fill="#8E5E3D"/>', bevel=False),
            paper_shape('<path d="M8,18 Q12,5 30,6 L50,10 Q60,13 59,28 Q58,41 42,42 L18,41 Q6,38 8,18 Z" fill="#C49066"/>'),
            '  <rect x="40" y="13" width="17" height="25" rx="6" fill="#A4714C"/>',
            paper_shape('<ellipse cx="13" cy="14" rx="6.5" ry="8.5" transform="rotate(-20 13 14)" fill="#A4714C"/>', bevel=False),
            '  <ellipse cx="13" cy="15" rx="3" ry="4.5" transform="rotate(-20 13 15)" fill="#D8B192"/>',
        ])
    )
    faces = build_face_svgs(sp, {
        "sleepy": True,
        "eye_x": 18,
        "eye_y": 14,
        "nose": '<rect x="36" y="12" width="8" height="9" rx="3" fill="#4A3327"/>',
    })
    scraps_manifest[sp] = {
        "parts": {
            "body": body,
            "head": head,
            "legBack": build_leg_svg(sp, "leg_back", 15, 25, "#7E5438"),
            "legFront": build_leg_svg(sp, "leg_front", 15, 24, "#9B6B46"),
            "tail": None,
        },
        "faces": faces,
        "rig": {
            "bodyPos": [60, 72],
            "headPos": [88, 43],
            "faceOffset": [6, 3],
            "legs": {
                "bBack": [41, 88], "bFront": [81, 88],
                "fBack": [49, 90], "fFront": [88, 90],
            },
            "anchors": {
                "back": [40, 62],
                "neck": [78, 62],
                "eye": [1, -3],      # relative to headPos
                "hat": [0, -18],     # relative to headPos
            },
        },
    }

    # 2. GIRAFFE
    sp = "giraffe"
    body = write_svg(
        f"scraps/{sp}/body.svg", 64, 72,
        "\n".join([
            # Tall neck rising out of body
            paper_shape('<polygon points="34,46 41,2 55,4 53,49" fill="#E7BA5E"/>'),
            '  <polygon points="42,26 50,24 51,32 42,33" fill="#9A6338"/>',
            '  <polygon points="43,12 50,11 51,18 43,19" fill="#9A6338"/>',
            paper_shape('<rect x="7" y="40" width="48" height="28" rx="13" fill="#E7BA5E"/>'),
            '  <polygon points="16,46 25,44 27,52 17,54" fill="#9A6338"/>',
            '  <polygon points="30,51 38,49 40,57 31,59" fill="#9A6338"/>',
            '  <polygon points="13,57 21,57 20,64 12,63" fill="#9A6338"/>',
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
            paper_shape('<path d="M15,16 Q24,10 38,15 L52,21 Q56,30 47,32 L18,30 Q13,25 15,16 Z" fill="#ECC167"/>'),
            '  <ellipse cx="46" cy="26" rx="9" ry="6.5" fill="#F5E4C3"/>',
        ])
    )
    tail = write_svg(
        f"scraps/{sp}/tail.svg", 24, 22,
        "\n".join([
            paper_shape('<polygon points="20,4 6,12 8,17 22,9" fill="#D4A64A"/>', bevel=False),
            '  <ellipse cx="6" cy="15" rx="5" ry="4" transform="rotate(-22 6 15)" fill="#7D4E2D"/>',
        ])
    )
    faces = build_face_svgs(sp, {
        "eye_x": 18,
        "eye_y": 14,
        "nose": '<ellipse cx="36" cy="19" rx="2.2" ry="1.6" fill="#6B4229"/>',
    })
    scraps_manifest[sp] = {
        "parts": {
            "body": body,
            "head": head,
            "legBack": build_leg_svg(sp, "leg_back", 9, 32, "#C3943E", "#6D452A"),
            "legFront": build_leg_svg(sp, "leg_front", 9, 32, "#E1B254", "#6D452A"),
            "tail": tail,
        },
        "faces": faces,
        "rig": {
            "bodyPos": [61, 56],
            "headPos": [84, 24],
            "faceOffset": [4, 2],
            "tailPos": [38, 74],
            "legs": {
                "bBack": [45, 82], "bFront": [73, 82],
                "fBack": [51, 82], "fFront": [78, 82],
            },
            "anchors": {
                "back": [42, 69],
                "neck": [75, 50],
                "eye": [1, -1],
                "hat": [-4, -12],
            },
        },
    }

    # 3. DOG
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

    # 4. CAT
    sp = "cat"
    body = write_svg(
        f"scraps/{sp}/body.svg", 66, 52,
        "\n".join([
            paper_shape('<path d="M6,38 Q3,8 26,6 L46,6 Q62,10 60,36 Q58,48 32,48 Q8,48 6,38 Z" fill="#EFE6D8"/>'),
            '  <polygon points="10,16 29,10 33,26 13,28" fill="#5C565B"/>',
            '  <polygon points="22,26 39,23 37,36 20,36" fill="#DE9A6B"/>',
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
        "parts": {
            "body": body,
            "head": head,
            "legBack": build_leg_svg(sp, "leg_back", 11, 24, "#CFC5B6"),
            "legFront": build_leg_svg(sp, "leg_front", 11, 23, "#F3ECE0"),
            "tail": tail,
        },
        "faces": faces,
        "rig": {
            "bodyPos": [63, 74],
            "headPos": [80, 36],
            "faceOffset": [6, 5],
            "tailPos": [36, 74],
            "legs": {
                "bBack": [44, 90], "bFront": [76, 90],
                "fBack": [50, 91], "fFront": [81, 91],
            },
            "anchors": {
                "back": [46, 66],
                "neck": [82, 61],
                "eye": [7, 2],
                "hat": [0, -15],
            },
        },
    }

    # 5. ORANGUTAN
    sp = "orangutan"
    body = write_svg(
        f"scraps/{sp}/body.svg", 74, 60,
        "\n".join([
            paper_shape('<polygon points="8,21 22,4 56,5 70,21 72,45 56,56 22,56 6,44" fill="#C45F32"/>'),
            '  <line x1="38" y1="7" x2="38" y2="54" stroke="#FFFBF0" stroke-opacity="0.22" stroke-width="2"/>',
            '  <ellipse cx="42" cy="37" rx="19" ry="14" fill="#D97C4E"/>',
        ])
    )
    head = write_svg(
        f"scraps/{sp}/head.svg", 58, 52,
        "\n".join([
            paper_shape('<ellipse cx="29" cy="26" rx="25" ry="22" fill="#C45F32"/>'),
            '  <ellipse cx="20" cy="30" rx="12" ry="15" fill="#A94D25"/>',
            paper_shape('<ellipse cx="37" cy="28" rx="16" ry="15" fill="#E3B48A"/>', bevel=False),
            '  <ellipse cx="44" cy="33" rx="9" ry="7" fill="#D4A074"/>',
        ])
    )
    faces = build_face_svgs(sp, {
        "eye_x": 18,
        "eye_y": 14,
        "nose": '<ellipse cx="29" cy="20" rx="2.4" ry="1.7" fill="#5E3824"/>',
    })
    scraps_manifest[sp] = {
        "parts": {
            "body": body,
            "head": head,
            "legBack": build_leg_svg(sp, "leg_back", 13, 26, "#9C4B28"),
            "legFront": build_leg_svg(sp, "leg_front", 12, 36, "#B25229"),
            "tail": None,
        },
        "faces": faces,
        "rig": {
            "bodyPos": [60, 71],
            "headPos": [76, 39],
            "faceOffset": [8, 2],
            "legs": {
                "bBack": [43, 86], "bFront": [79, 86],
                "fBack": [48, 74], "fFront": [84, 74],
            },
            "anchors": {
                "back": [40, 60],
                "neck": [74, 58],
                "eye": [8, -2],
                "hat": [0, -21],
            },
        },
    }

    # 6. SLOTH
    sp = "sloth"
    body = write_svg(
        f"scraps/{sp}/body.svg", 68, 52,
        "\n".join([
            paper_shape('<ellipse cx="34" cy="26" rx="30" ry="22" fill="#9C9186"/>'),
            '  <line x1="11" y1="24" x2="58" y2="24" stroke="#FFFBF0" stroke-opacity="0.22" stroke-width="2"/>',
            '  <ellipse cx="40" cy="32" rx="18" ry="12" fill="#C7BDB1"/>',
        ])
    )
    head = write_svg(
        f"scraps/{sp}/head.svg", 56, 46,
        "\n".join([
            paper_shape('<ellipse cx="26" cy="23" rx="22" ry="19" fill="#9C9186"/>'),
            paper_shape('<ellipse cx="32" cy="25" rx="16" ry="14" fill="#EFE7D8"/>', bevel=False),
            '  <ellipse cx="31" cy="22" rx="9" ry="5.5" transform="rotate(12 31 22)" fill="#756A5F"/>',
        ])
    )
    faces = build_face_svgs(sp, {
        "sleepy": True,
        "eye_x": 19,
        "eye_y": 15,
        "nose": '<ellipse cx="32" cy="18" rx="4.2" ry="3.2" fill="#4D423A"/>',
    })
    scraps_manifest[sp] = {
        "parts": {
            "body": body,
            "head": head,
            "legBack": build_leg_svg(sp, "leg_back", 13, 26, "#7F756B", "#EDE4D3"),
            "legFront": build_leg_svg(sp, "leg_front", 13, 25, "#8F8479", "#EDE4D3"),
            "tail": None,
        },
        "faces": faces,
        "rig": {
            "bodyPos": [58, 74],
            "headPos": [81, 42],
            "faceOffset": [7, 2],
            "legs": {
                "bBack": [42, 86], "bFront": [78, 86],
                "fBack": [50, 88], "fFront": [84, 88],
            },
            "anchors": {
                "back": [42, 65],
                "neck": [76, 60],
                "eye": [7, -1],
                "hat": [-1, -20],
            },
        },
    }

    # 7. ZEBRA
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

    # 8. ARMADILLO
    sp = "armadillo"
    body = write_svg(
        f"scraps/{sp}/body.svg", 78, 52,
        "\n".join([
            paper_shape('<path d="M6,39 A34,34 0 0,1 74,39 Q74,48 40,48 Q6,48 6,39 Z" fill="#B59E88"/>'),
            paper_shape('<rect x="21" y="8" width="11" height="37" rx="4" fill="#9E8874"/>', sdx=1.5, sdy=1),
            paper_shape('<rect x="33" y="8" width="11" height="37" rx="4" fill="#C4AE98"/>', sdx=1.5, sdy=1),
            paper_shape('<rect x="45" y="8" width="11" height="37" rx="4" fill="#9E8874"/>', sdx=1.5, sdy=1),
        ])
    )
    head = write_svg(
        f"scraps/{sp}/head.svg", 56, 48,
        "\n".join([
            paper_shape('<ellipse cx="18" cy="14" rx="5" ry="11" transform="rotate(-14 18 14)" fill="#C7AE98"/>', bevel=False),
            paper_shape('<ellipse cx="11" cy="16" rx="5.5" ry="11.5" transform="rotate(-22 11 16)" fill="#D4BC9F"/>', bevel=False),
            '  <ellipse cx="11" cy="17" rx="2.5" ry="6" transform="rotate(-22 11 17)" fill="#E8B8A8"/>',
            paper_shape('<path d="M8,28 Q19,18 36,26 L50,35 Q48,44 30,44 L10,43 Z" fill="#DFC8B0"/>'),
            paper_shape('<polygon points="11,23 30,22 26,29 10,30" fill="#A6907C"/>', bevel=False),
        ])
    )
    tail = write_svg(
        f"scraps/{sp}/tail.svg", 28, 22,
        paper_shape('<polygon points="24,4 6,12 10,19 28,12" fill="#9A8876"/>')
    )
    faces = build_face_svgs(sp, {
        "eye_x": 18,
        "eye_y": 14,
        "nose": '<ellipse cx="38" cy="18" rx="3.2" ry="2.6" fill="#5E493C"/>',
    })
    scraps_manifest[sp] = {
        "parts": {
            "body": body,
            "head": head,
            "legBack": build_leg_svg(sp, "leg_back", 12, 23, "#9C836E"),
            "legFront": build_leg_svg(sp, "leg_front", 12, 22, "#B89D86"),
            "tail": tail,
        },
        "faces": faces,
        "rig": {
            "bodyPos": [58, 72],
            "headPos": [92, 60],
            "faceOffset": [5, 7],
            "tailPos": [29, 82],
            "legs": {
                "bBack": [40, 89], "bFront": [74, 89],
                "fBack": [47, 91], "fFront": [80, 91],
            },
            "anchors": {
                "back": [46, 56],
                "neck": [84, 74],
                "eye": [2, 6],
                "hat": [-6, -6],
            },
        },
    }

    # 9. FOX
    sp = "fox"
    body = write_svg(
        f"scraps/{sp}/body.svg", 66, 46,
        "\n".join([
            paper_shape('<rect x="6" y="6" width="54" height="34" rx="16" fill="#DC713A"/>'),
            '  <line x1="11" y1="20" x2="55" y2="20" stroke="#FFFBF0" stroke-opacity="0.22" stroke-width="2"/>',
            '  <ellipse cx="47" cy="26" rx="15" ry="13" transform="rotate(-12 47 26)" fill="#FAF2E4"/>',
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
        f"scraps/{sp}/tail.svg", 38, 48,
        "\n".join([
            paper_shape('<path d="M31,44 Q4,34 6,10 Q18,0 32,18 Q38,30 31,44 Z" fill="#D96E38"/>'),
            '  <polygon points="6,12 14,3 23,12 13,22" fill="#FAF3E6"/>',
        ])
    )
    faces = build_face_svgs(sp, {
        "eye_x": 17,
        "eye_y": 14,
        "nose": '<ellipse cx="41" cy="19" rx="4.2" ry="3.3" fill="#382B25"/>',
    })
    scraps_manifest[sp] = {
        "parts": {
            "body": body,
            "head": head,
            "legBack": build_leg_svg(sp, "leg_back", 10, 26, "#B85427", "#423632"),
            "legFront": build_leg_svg(sp, "leg_front", 10, 25, "#D46832", "#423632"),
            "tail": tail,
        },
        "faces": faces,
        "rig": {
            "bodyPos": [60, 75],
            "headPos": [84, 34],
            "faceOffset": [8, 5],
            "tailPos": [36, 78],
            "legs": {
                "bBack": [43, 88], "bFront": [76, 88],
                "fBack": [49, 89], "fFront": [81, 89],
            },
            "anchors": {
                "back": [42, 66],
                "neck": [77, 61],
                "eye": [4, 4],
                "hat": [-6, -12],
            },
        },
    }

    # 10. BEAR
    sp = "bear"
    body = write_svg(
        f"scraps/{sp}/body.svg", 84, 62,
        "\n".join([
            paper_shape('<rect x="6" y="5" width="72" height="52" rx="24" fill="#855A3E"/>'),
            '  <line x1="16" y1="27" x2="69" y2="27" stroke="#FFFBF0" stroke-opacity="0.22" stroke-width="2"/>',
            '  <ellipse cx="45" cy="39" rx="22" ry="14" fill="#A67858"/>',
        ])
    )
    head = write_svg(
        f"scraps/{sp}/head.svg", 64, 54,
        "\n".join([
            paper_shape('<circle cx="38" cy="11" r="8" fill="#6E4A35"/>', bevel=False),
            paper_shape('<ellipse cx="29" cy="29" rx="24" ry="21" fill="#8C6044"/>'),
            paper_shape('<circle cx="15" cy="12" r="8.5" fill="#855A3E"/>', bevel=False),
            '  <circle cx="15" cy="13" r="4.2" fill="#B98C6B"/>',
            '  <ellipse cx="46" cy="34" rx="11" ry="8.5" fill="#C79B74"/>',
        ])
    )
    tail = write_svg(
        f"scraps/{sp}/tail.svg", 18, 18,
        paper_shape('<circle cx="9" cy="9" r="7" fill="#6E4A35"/>')
    )
    faces = build_face_svgs(sp, {
        "eye_x": 19,
        "eye_y": 13,
        "nose": '<ellipse cx="36" cy="20" rx="4.8" ry="3.6" fill="#3A271E"/>',
    })
    scraps_manifest[sp] = {
        "parts": {
            "body": body,
            "head": head,
            "legBack": build_leg_svg(sp, "leg_back", 16, 27, "#64422E"),
            "legFront": build_leg_svg(sp, "leg_front", 16, 25, "#784F36"),
            "tail": tail,
        },
        "faces": faces,
        "rig": {
            "bodyPos": [61, 72],
            "headPos": [85, 39],
            "faceOffset": [6, 3],
            "tailPos": [27, 78],
            "legs": {
                "bBack": [41, 86], "bFront": [79, 86],
                "fBack": [49, 88], "fFront": [86, 88],
            },
            "anchors": {
                "back": [38, 60],
                "neck": [79, 60],
                "eye": [4, -3],
                "hat": [-2, -19],
            },
        },
    }

    return scraps_manifest


# =============================================================================
# 3. MODULAR ACCESSORIES (Hats, Eyewear, Neckwear, Extras — with multi-frame!)
#    Supports {{TEAM_COLOR}} & {{TEAM_DARK}} tokens replaced cleanly at load!
# =============================================================================
def generate_accessories():
    acc = {"hat": {}, "eyewear": {}, "neckwear": {}, "extra": {}}

    # Hats (viewBox 56 x 40, anchor bottom-center around (28, 34))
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
    # 2-frame spinning Propeller Cap!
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

    # Eyewear (viewBox 44 x 34, anchor at (22, 16))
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

    # Neckwear (viewBox 64 x 44, anchor at (36, 16))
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
        write_svg("accessories/neck_cape_0.svg", 64, 48, "\n".join([
            paper_shape('<polygon points="48,12 10,22 14,42 44,32" fill="{{TEAM_COLOR}}"/>'),
            '  <polygon points="46,16 18,32 14,42 44,32" fill="{{TEAM_DARK}}"/>',
        ])),
        write_svg("accessories/neck_cape_1.svg", 64, 48, "\n".join([
            paper_shape('<polygon points="48,12 8,16 13,36 44,32" fill="{{TEAM_COLOR}}"/>'),
            '  <polygon points="46,16 17,27 13,36 44,32" fill="{{TEAM_DARK}}"/>',
        ])),
    ]
    acc["neckwear"]["medal"] = [write_svg("accessories/neck_medal.svg", 64, 44, "\n".join([
        paper_shape('<rect x="24" y="12" width="24" height="6" rx="3" fill="{{TEAM_COLOR}}"/>', bevel=False),
        paper_shape('<circle cx="40" cy="24" r="6.5" fill="#F2C14E"/>'),
        '  <circle cx="40" cy="24" r="3.5" fill="#FBE396"/>',
    ]))]

    # Extras (head or back)
    acc["extra"]["yuzu"] = [write_svg("accessories/extra_yuzu.svg", 36, 36, "\n".join([
        paper_shape('<ellipse cx="17" cy="21" rx="9.5" ry="8.5" fill="#F2A83B"/>'),
        '  <ellipse cx="14" cy="18" rx="3" ry="2" transform="rotate(-22 14 18)" fill="#FAD37A"/>',
        paper_shape('<polygon points="17,13 26,8 28,14 20,15" fill="#679C5B"/>', bevel=False),
    ]))]
    acc["extra"]["flower"] = [write_svg("accessories/extra_flower.svg", 32, 32, "\n".join([
        *[
            f'  <circle cx="{16 + math.cos(i * math.tau / 5) * 5.2:.1f}" cy="{16 + math.sin(i * math.tau / 5) * 5.2:.1f}" r="4.2" fill="#F29182"/>'
            for i in range(5)
        ],
        '  <circle cx="16" cy="16" r="3.6" fill="#F8D46A"/>',
    ]))]
    acc["extra"]["backpack"] = [write_svg("accessories/extra_backpack.svg", 40, 40, "\n".join([
        paper_shape('<rect x="8" y="8" width="20" height="24" rx="6" fill="#6F8D65"/>'),
        paper_shape('<rect x="10" y="10" width="16" height="9" rx="4" fill="#87A87C"/>', bevel=False),
        '  <rect x="15" y="18" width="6" height="4" rx="1.5" fill="#E7B453"/>',
    ]))]
    # 2-frame flapping Origami Wings!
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
# 4. MODULAR FIELD ELEMENTS (Sun, Clouds, Terrain Props, Marine Life, FX)
# =============================================================================
def generate_field_elements():
    env = {}

    # Sun (2-frame shimmering rays + core)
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

    # Clouds (2 paper cutout variations)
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

    # Terrain Surface & Interior Modular Props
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
            write_svg("terrain/tree_pine.svg", 56, 86, "\n".join([
                '  <rect x="24" y="64" width="8" height="20" rx="2" fill="#7C5338"/>',
                paper_shape('<polygon points="28,6 6,70 50,70" fill="#76A465"/>', sdx=3, sdy=4),
                '  <polygon points="28,6 50,70 28,70" fill="#5C8A4E"/>',
            ])),
        ],
        "tree_round": [
            write_svg("terrain/tree_round.svg", 64, 78, "\n".join([
                '  <rect x="28" y="44" width="8" height="32" rx="2" fill="#7C5338"/>',
                paper_shape('<circle cx="38" cy="34" r="19" fill="#5C8A4E"/>', sdx=3, sdy=4),
                paper_shape('<circle cx="27" cy="29" r="21" fill="#76A465"/>', sdx=2, sdy=3),
            ])),
        ],
        "bush": [
            write_svg("terrain/bush.svg", 44, 30, "\n".join([
                paper_shape('<circle cx="28" cy="18" r="10" fill="#5C8A4E"/>', sdx=2, sdy=2),
                paper_shape('<circle cx="17" cy="16" r="12" fill="#76A465"/>', sdx=2, sdy=2),
                '  <circle cx="14" cy="14" r="2.2" fill="#E67A6B"/>',
                '  <circle cx="25" cy="18" r="2.2" fill="#F3C76B"/>',
            ])),
        ],
        "mushroom": [
            write_svg("terrain/mushroom.svg", 32, 32, "\n".join([
                paper_shape('<rect x="13" y="15" width="6" height="15" rx="2.5" fill="#F5ECDC"/>', bevel=False),
                paper_shape('<ellipse cx="16" cy="14" rx="12" ry="8" fill="#D65A47"/>'),
                '  <circle cx="11" cy="12" r="2.1" fill="#FAF4E6"/>',
                '  <circle cx="20" cy="14" r="1.8" fill="#FAF4E6"/>',
            ])),
        ],
        "flower": [
            write_svg("terrain/flower_0.svg", 24, 30, "\n".join([
                '  <rect x="11" y="12" width="2.2" height="17" rx="1" fill="#5B894D"/>',
                paper_shape('<circle cx="12" cy="10" r="6" fill="#E67A6B"/>', bevel=False),
                '  <circle cx="12" cy="10" r="2.4" fill="#F8E7A8"/>',
            ])),
            write_svg("terrain/flower_1.svg", 24, 30, "\n".join([
                '  <path d="M12,29 Q14,20 13,12" fill="none" stroke="#5B894D" stroke-width="2.2"/>',
                paper_shape('<circle cx="13" cy="10" r="6" fill="#F3C76B"/>', bevel=False),
                '  <circle cx="13" cy="10" r="2.4" fill="#FAF4E6"/>',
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

    # FX & Shared UI SVGs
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
    manifest = {
        "version": 1,
        "scraps": generate_all_scraps(),
        "accessories": generate_accessories(),
        "field": generate_field_elements(),
    }
    manifest_path = os.path.join(ASSETS_DIR, "manifest.json")
    with open(manifest_path, "w", encoding="utf-8") as f:
        json.dump(manifest, f, indent=2)
    print(f"Generated modular SVG assets & manifest at {manifest_path}")


if __name__ == "__main__":
    main()
