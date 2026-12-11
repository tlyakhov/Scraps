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


_GRAD_COUNTER = 0


def _hex_to_rgb(h):
    h = h.lstrip("#")
    if len(h) == 3:
        h = "".join(c * 2 for c in h)
    return int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16)


def _rgb_to_hex(r, g, b):
    return "#{:02X}{:02X}{:02X}".format(
        max(0, min(255, int(round(r)))),
        max(0, min(255, int(round(g)))),
        max(0, min(255, int(round(b)))),
    )


def mix_hex(c1, c2, t):
    r1, g1, b1 = _hex_to_rgb(c1)
    r2, g2, b2 = _hex_to_rgb(c2)
    return _rgb_to_hex(r1 + (r2 - r1) * t, g1 + (g2 - g1) * t, b1 + (b2 - b1) * t)


def el_recolor(el, color):
    return re.sub(r'fill="[^"]*"', f'fill="{color}"', el)


def el_strip_fill(el):
    return re.sub(r'fill="[^"]*"', 'fill="none"', el)


def craft_stitch(d_or_shape, color="#FAF1DF", opacity=0.62, width=1.25):
    return (
        f'  <path d="{d_or_shape}" fill="none" stroke="{color}" '
        f'stroke-width="{width}" stroke-dasharray="3.0,2.5" stroke-linecap="round" opacity="{opacity}"/>'
    )


def origami_facet(points, shade="light", opacity=None):
    """Crisp folded-paper polygonal facet (sunlit upper plane or shaded lower plane)."""
    if shade == "light":
        col = "#FFFDF6"
        op = 0.22 if opacity is None else opacity
    elif shade == "dark":
        col = "#2C180C"
        op = 0.16 if opacity is None else opacity
    else:
        col = shade
        op = 0.24 if opacity is None else opacity
    return f'  <polygon points="{points}" fill="{col}" opacity="{op}"/>'


def origami_crease(x1, y1, x2, y2, opacity=0.45):
    """Crisp folded-paper mountain crease (bright paper ridge paired with subtle valley shadow)."""
    return (
        f'  <line x1="{x1}" y1="{y1}" x2="{x2}" y2="{y2}" stroke="#FFFBF0" '
        f'stroke-width="1.35" stroke-linecap="round" opacity="{opacity}"/>\n'
        f'  <line x1="{x1 + 0.8}" y1="{y1 + 1.0}" x2="{x2 + 0.8}" y2="{y2 + 1.0}" stroke="#331E12" '
        f'stroke-width="1.0" stroke-linecap="round" opacity="{opacity * 0.42:.2f}"/>'
    )


def paper_shape(el, bevel=True, shadow=True, sdx=1.8, sdy=2.4, sop=0.22, outline=True, origami_grad=True):
    """
    Renders a tactile Laika / LittleBigPlanet / Origami sculpted paper-craft shape:
    - Directional 3-stop warm studio cardstock shading gradient (upper-left key light -> lower-right shade)
    - Grounded soft paper cast shadow
    - Crisp cut-paper sunlit bevel + delicate warm-espresso craft ink silhouette rim
    """
    global _GRAD_COUNTER
    out = []
    fill_match = re.search(r'fill="(#[0-9A-Fa-f]{3,6})"', el)
    grad_el = el
    if origami_grad and fill_match:
        base_hex = fill_match.group(1)
        hi_hex = mix_hex(base_hex, "#FFF9EB", 0.22)
        lo_hex = mix_hex(base_hex, "#2A170C", 0.24)
        _GRAD_COUNTER += 1
        gid = f"pg{_GRAD_COUNTER}"
        out.append(
            f'  <defs><linearGradient id="{gid}" x1="12%" y1="6%" x2="88%" y2="94%">'
            f'<stop offset="0%" stop-color="{hi_hex}"/>'
            f'<stop offset="52%" stop-color="{base_hex}"/>'
            f'<stop offset="100%" stop-color="{lo_hex}"/>'
            f'</linearGradient></defs>'
        )
        grad_el = el.replace(f'fill="{base_hex}"', f'fill="url(#{gid})"', 1)

    if shadow:
        out.append(
            f'  <g transform="translate({sdx},{sdy})" opacity="{sop}">\n'
            f"    {el_recolor(el, '#26170E')}\n"
            f"  </g>"
        )
    out.append(f"  {grad_el}")
    if bevel:
        out.append(
            f'  <g opacity="0.46" fill="none" stroke="#FFFDF5" stroke-width="1.4" '
            f'transform="translate(0.65,0.65)">\n'
            f"    {el_strip_fill(el)}\n"
            f"  </g>"
        )
    if outline:
        out.append(
            f'  <g opacity="0.46" fill="none" stroke="#362217" stroke-width="1.45" stroke-linejoin="round">\n'
            f"    {el_strip_fill(el)}\n"
            f"  </g>"
        )
    return "\n".join(out)


# =============================================================================
# 1. SPECIES-SPECIFIC LAIKA / LITTLEBIGPLANET EXPRESSIVE FACES (1:1 HEAD-MATCHED!)
#    Every face SVG uses the EXACT same viewBox (vw x vh) as its head.svg with
#    faceOffset=[0,0], faceScale=1.0 so eyes, cheeks, noses, whiskers & mouths
#    align with sub-pixel accuracy and true 3/4 vs side-profile perspective!
# =============================================================================
def build_face_svgs(prefix, vw, vh, opts=None):
    opts = opts or {}
    eye_style = opts.get("eye_style", "round")
    cheek_color = opts.get("cheek", "#EC8F82")
    nose_markup = opts.get("nose", "")
    mouth_idle = opts.get("mouth_idle", "")
    whiskers = opts.get("whiskers", "")
    tongue_pos = opts.get("tongue_pos", None)  # (tx, ty)
    eyes = opts.get("eyes", [(24, 24, 1.0, 1.0)])  # 1 eye for profile, 2 eyes for 3/4-front!
    cheeks = opts.get("cheeks", [])
    mouth_pos = opts.get("mouth_pos", (38, 36))
    brow_col = opts.get("brow_col", "#4A3327")
    show_cheek = opts.get("show_cheek", True)
    mx, my = mouth_pos

    cheek_parts = []
    if show_cheek:
        for idx, (cx, cy) in enumerate(cheeks):
            rx = 4.8 if idx == 0 else 3.8
            ry = 2.8 if idx == 0 else 2.4
            cheek_parts.append(
                f'  <ellipse cx="{cx}" cy="{cy}" rx="{rx}" ry="{ry}" fill="{cheek_color}" opacity="0.66"/>\n'
                f'  <ellipse cx="{cx - 0.8}" cy="{cy - 0.7}" rx="{rx * 0.36:.1f}" ry="{ry * 0.32:.1f}" fill="#FFF7EE" opacity="0.42"/>'
            )
    cheek_markup = "\n".join(cheek_parts)

    tongue_idle = ""
    tongue_big = ""
    if tongue_pos:
        tx, ty = tongue_pos
        tongue_idle = (
            f'  <rect x="{tx - 3.2:.1f}" y="{ty:.1f}" width="6.4" height="6.8" rx="3.2" fill="#EC7A7A" stroke="#5A2A2A" stroke-width="0.9"/>\n'
            f'  <line x1="{tx:.1f}" y1="{ty + 1:.1f}" x2="{tx:.1f}" y2="{ty + 4.8:.1f}" stroke="#C65656" stroke-width="1.0" stroke-linecap="round"/>'
        )
        tongue_big = (
            f'  <rect x="{tx - 3.5:.1f}" y="{ty:.1f}" width="7.0" height="8.4" rx="3.5" fill="#EC7A7A" stroke="#5A2A2A" stroke-width="0.9"/>'
        )

    def wrap_eye(ex, ey, sx, sy, inner):
        if abs(sx - 1.0) < 0.01 and abs(sy - 1.0) < 0.01:
            return f'  <g transform="translate({ex},{ey})">\n{inner}\n  </g>'
        return f'  <g transform="translate({ex},{ey}) scale({sx},{sy})">\n{inner}\n  </g>'

    def render_idle_eye(is_far=False):
        sock = '    <ellipse cx="0" cy="0.6" rx="5.8" ry="5.4" fill="#3B2316" opacity="0.11"/>'
        if eye_style == "capy":
            return (
                f"{sock}\n"
                '    <ellipse cx="0" cy="0.9" rx="5.6" ry="3.3" fill="#2A1B14"/>\n'
                '    <path d="M-6.2,-1.1 Q0,-4.4 6.2,-0.7 Q0,0.6 -6.2,-1.1 Z" fill="#9E6A45" stroke="#4D301D" stroke-width="1.15"/>\n'
                '    <circle cx="2.0" cy="0.7" r="1.4" fill="#FFFDF6"/>\n'
                '    <circle cx="-1.6" cy="1.9" r="0.75" fill="#FBE5C2" opacity="0.8"/>'
            )
        if eye_style == "cat":
            # Mirrored slant for far eye so both almond cat eyes frame the nose naturally!
            if is_far:
                return (
                    f"{sock}\n"
                    '    <path d="M-6.2,-0.8 Q0,-6.4 6.4,0.4 Q0,6.2 -6.2,-0.8 Z" fill="#77AD6A" stroke="#36241B" stroke-width="1.3"/>\n'
                    '    <ellipse cx="0.2" cy="-0.2" rx="2.2" ry="4.2" fill="#221814"/>\n'
                    '    <circle cx="1.8" cy="-2.0" r="1.7" fill="#FFFDF6"/>\n'
                    '    <circle cx="-1.6" cy="1.9" r="0.9" fill="#E8FAD8" opacity="0.85"/>'
                )
            return (
                f"{sock}\n"
                '    <path d="M-6.4,0.4 Q0,-6.4 6.2,-0.8 Q0,6.2 -6.4,0.4 Z" fill="#77AD6A" stroke="#36241B" stroke-width="1.3"/>\n'
                '    <ellipse cx="0.4" cy="-0.2" rx="2.3" ry="4.2" fill="#221814"/>\n'
                '    <circle cx="2.0" cy="-2.0" r="1.75" fill="#FFFDF6"/>\n'
                '    <circle cx="-1.6" cy="1.9" r="0.9" fill="#E8FAD8" opacity="0.85"/>'
            )
        if eye_style == "fox":
            return (
                f"{sock}\n"
                '    <path d="M-5.8,1.2 Q0,-5.2 6.0,-1.8 Q1,4.6 -5.8,1.2 Z" fill="#291B14" stroke="#5E2D16" stroke-width="1.15"/>\n'
                '    <circle cx="1.8" cy="-1.4" r="1.7" fill="#FFFDF6"/>\n'
                '    <circle cx="-1.4" cy="1.4" r="0.85" fill="#F8D29B" opacity="0.82"/>\n'
                '    <path d="M-5.4,-4.6 Q0,-6.8 5.4,-4.6" fill="none" stroke="#8C3915" stroke-width="1.8" stroke-linecap="round"/>'
            )
        if eye_style == "sloth":
            return (
                '    <ellipse cx="0" cy="0.2" rx="4.3" ry="4.1" fill="#231914"/>\n'
                '    <circle cx="1.4" cy="-1.3" r="1.6" fill="#FFFDF6"/>\n'
                '    <circle cx="-1.2" cy="1.5" r="0.8" fill="#E9DEC9" opacity="0.8"/>\n'
                '    <path d="M-5.0,-2.0 Q0,-4.6 5.0,-1.4" fill="none" stroke="#231914" stroke-width="1.8" stroke-linecap="round"/>'
            )
        if eye_style == "giraffe":
            return (
                f"{sock}\n"
                '    <ellipse cx="0" cy="0" rx="4.4" ry="5.0" fill="#2B1C14" stroke="#5A3A24" stroke-width="1.0"/>\n'
                '    <circle cx="1.5" cy="-1.7" r="1.75" fill="#FFFDF6"/>\n'
                '    <circle cx="-1.3" cy="1.9" r="0.9" fill="#FBE6C2" opacity="0.85"/>\n'
                '    <path d="M-4.2,-3.4 L-7.0,-5.4 M-1.9,-4.4 L-3.8,-6.9" stroke="#3B291F" stroke-width="1.7" stroke-linecap="round"/>'
            )
        if eye_style == "primate":
            return (
                f"{sock}\n"
                '    <ellipse cx="0" cy="0" rx="4.6" ry="4.7" fill="#FAF2E2" stroke="#6B3219" stroke-width="1.1"/>\n'
                '    <circle cx="0.6" cy="0.2" r="3.1" fill="#2A1910"/>\n'
                '    <circle cx="1.8" cy="-1.3" r="1.45" fill="#FFFDF6"/>\n'
                '    <circle cx="-0.7" cy="1.7" r="0.8" fill="#F2C89B" opacity="0.82"/>\n'
                f'    <path d="M-5.0,-5.0 Q0,-7.0 5.0,-4.6" fill="none" stroke="{brow_col}" stroke-width="2.1" stroke-linecap="round"/>'
            )
        if eye_style == "bear":
            return (
                f"{sock}\n"
                '    <ellipse cx="0" cy="-6.6" rx="3.3" ry="1.7" fill="#D4A67C"/>\n'
                '    <ellipse cx="0" cy="0" rx="4.3" ry="4.7" fill="#24160F" stroke="#4D2F1E" stroke-width="1.05"/>\n'
                '    <circle cx="1.5" cy="-1.5" r="1.7" fill="#FFFDF6"/>\n'
                '    <circle cx="-1.2" cy="1.7" r="0.85" fill="#E8C6A2" opacity="0.8"/>'
            )
        if eye_style == "beady":
            return (
                f"{sock}\n"
                '    <circle cx="0" cy="0" r="4.1" fill="#261A13" stroke="#6B5342" stroke-width="1.0"/>\n'
                '    <circle cx="1.3" cy="-1.4" r="1.55" fill="#FFFDF6"/>\n'
                '    <circle cx="-1.2" cy="1.4" r="0.8" fill="#EBD8C0" opacity="0.8"/>\n'
                '    <path d="M-4.2,-4.0 Q0,-5.4 4.2,-3.6" fill="none" stroke="#8C735F" stroke-width="1.5" stroke-linecap="round"/>'
            )
        # round (Dog, Zebra)
        return (
            f"{sock}\n"
            '    <ellipse cx="0" cy="0" rx="4.6" ry="5.1" fill="#261811" stroke="#5C3D28" stroke-width="1.05"/>\n'
            '    <circle cx="1.6" cy="-1.8" r="1.85" fill="#FFFDF6"/>\n'
            '    <circle cx="-1.4" cy="1.8" r="0.9" fill="#F8DFC0" opacity="0.82"/>\n'
            f'    <path d="M-4.6,-6.0 Q0,-8.0 4.6,-5.6" fill="none" stroke="{brow_col}" stroke-width="1.9" stroke-linecap="round"/>'
        )

    def build_eyes_layer(inner_fn):
        return "\n".join(
            wrap_eye(ex, ey, sx, sy, inner_fn(idx == 1))
            for idx, (ex, ey, sx, sy) in enumerate(eyes)
        )

    # All 4 animation states rendered with true 1-eye (profile) or 2-eye (3/4 front) perspective!
    idle0_eyes = build_eyes_layer(lambda is_far: render_idle_eye(is_far))
    idle1_eyes = build_eyes_layer(
        lambda _f: '    <path d="M-4.8,0.8 Q0,-3.0 4.8,0.8" fill="none" stroke="#35241B" stroke-width="2.6" stroke-linecap="round"/>'
    )
    shoot0_eyes = build_eyes_layer(
        lambda is_far: (
            '    <polygon points="-5.2,-0.2 5.2,-3.6 5.2,1.2 -5.2,3.4" fill="#35241B"/>\n'
            '    <circle cx="1.0" cy="0.5" r="1.1" fill="#FFF9EE"/>'
            if is_far else
            '    <polygon points="-5.4,-3.6 5.4,-0.2 5.4,3.4 -5.4,1.2" fill="#35241B"/>\n'
            '    <circle cx="1.2" cy="0.5" r="1.1" fill="#FFF9EE"/>'
        )
    )
    shoot1_eyes = build_eyes_layer(
        lambda is_far: (
            '    <polygon points="-5.2,0.4 5.2,-2.6 5.2,1.8 -5.2,3.8" fill="#35241B"/>'
            if is_far else
            '    <polygon points="-5.4,-2.6 5.4,0.6 5.4,3.8 -5.4,1.8" fill="#35241B"/>'
        )
    ) + f'\n  <ellipse cx="{mx}" cy="{my}" rx="3.4" ry="2.9" fill="#4A3327"/>'

    shock0_eyes = build_eyes_layer(
        lambda _f: (
            '    <circle cx="0" cy="0" r="5.6" fill="#FAF5EA" stroke="#35241B" stroke-width="1.1"/>\n'
            '    <circle cx="0.6" cy="0" r="2.8" fill="#35241B"/>\n'
            '    <circle cx="1.6" cy="-1.3" r="1.3" fill="#FFF9EE"/>'
        )
    ) + f'\n  <ellipse cx="{mx}" cy="{my}" rx="3.8" ry="4.4" fill="#4A3327"/>'

    shock1_eyes = build_eyes_layer(
        lambda _f: (
            '    <circle cx="0" cy="0" r="5.9" fill="#FAF5EA" stroke="#35241B" stroke-width="1.1"/>\n'
            '    <circle cx="-0.6" cy="0.5" r="2.5" fill="#35241B"/>\n'
            '    <circle cx="1.2" cy="-1.5" r="1.3" fill="#FFF9EE"/>'
        )
    ) + f'\n  <ellipse cx="{mx}" cy="{my + 0.5}" rx="4.2" ry="4.9" fill="#4A3327"/>'

    tear_x, tear_y = eyes[0][0] - 6.5, eyes[0][1] + 5.2
    hurt0_eyes = build_eyes_layer(
        lambda is_far: (
            '    <path d="M4.8,-4.2 L-3.6,0 L4.8,4.2" fill="none" stroke="#35241B" stroke-width="3.0" stroke-linecap="round" stroke-linejoin="round"/>'
            if is_far else
            '    <path d="M-5.0,-4.2 L3.6,0 L-5.0,4.2" fill="none" stroke="#35241B" stroke-width="3.0" stroke-linecap="round" stroke-linejoin="round"/>'
        )
    ) + (
        f'\n  <path d="M{mx - 4.5},{my + 1.5} Q{mx},{my - 2.6} {mx + 4.5},{my + 1.5}" fill="none" stroke="#4A3327" stroke-width="2.5" stroke-linecap="round"/>\n'
        f'  <circle cx="{tear_x:.1f}" cy="{tear_y:.1f}" r="2.6" fill="#7CC2DD"/>'
    )

    hurt1_eyes = build_eyes_layer(
        lambda _f: '    <path d="M-4.6,-4.2 L4.6,4.2 M4.6,-4.2 L-4.6,4.2" fill="none" stroke="#35241B" stroke-width="3.0" stroke-linecap="round"/>'
    ) + (
        f'\n  <ellipse cx="{mx}" cy="{my}" rx="4.4" ry="3.4" fill="#4A3327"/>\n'
        f'  <ellipse cx="{mx}" cy="{my + 1.2}" rx="2.6" ry="1.6" fill="#E57A7A"/>\n'
        f'  <circle cx="{tear_x - 1.8:.1f}" cy="{tear_y - 2.8:.1f}" r="2.7" fill="#7CC2DD"/>'
    )

    hurt2_eyes = build_eyes_layer(
        lambda _f: (
            '    <circle cx="0" cy="0" r="5.5" fill="#FAF5EA" stroke="#35241B" stroke-width="1.0"/>\n'
            '    <path d="M-1.1,0 a1.6,1.6 0 1,1 3.2,0 a3.5,3.5 0 1,1 -6.8,0" fill="none" stroke="#35241B" stroke-width="2.1" stroke-linecap="round"/>'
        )
    ) + (
        f'\n  <path d="M{mx - 5.2},{my + 0.5} Q{mx - 2.2},{my - 2.4} {mx},{my + 0.5} Q{mx + 2.4},{my + 2.8} {mx + 5.2},{my - 0.6}" fill="none" stroke="#4A3327" stroke-width="2.3" stroke-linecap="round"/>'
    )

    def make(name, eye_part, extra=""):
        content = "\n".join(x for x in [cheek_markup, eye_part, f"  {nose_markup}" if nose_markup else "", whiskers, extra] if x)
        return write_svg(f"scraps/{prefix}/face_{name}.svg", vw, vh, content)

    idle_extras = "\n".join(x for x in [mouth_idle, tongue_idle] if x)
    return {
        "idle": [make("idle_0", idle0_eyes, idle_extras), make("idle_1", idle1_eyes, idle_extras)],
        "shoot": [make("shoot_0", shoot0_eyes), make("shoot_1", shoot1_eyes)],
        "shock": [make("shock_0", shock0_eyes, tongue_big), make("shock_1", shock1_eyes, tongue_big)],
        "hurt": [make("hurt_0", hurt0_eyes), make("hurt_1", hurt1_eyes), make("hurt_2", hurt2_eyes)],
    }


def build_leg_svg(species, slot, w, h, color, sock_color=None, foot_flare=False):
    """Tapered folded-paper origami limb with split light/shadow crease & LBP joint brad pin."""
    vw = int(w + 16)
    vh = int(h + 14)
    cx = vw / 2
    hw = w * 0.5
    top_hw = hw * 1.04
    bot_hw = hw * 0.84
    y0, y1 = 3.0, 3.0 + h
    poly = (
        f"M{cx - top_hw:.1f},{y0 + 3:.1f} Q{cx:.1f},{y0:.1f} {cx + top_hw:.1f},{y0 + 3:.1f} "
        f"L{cx + bot_hw:.1f},{y1 - 2:.1f} Q{cx:.1f},{y1 + 1:.1f} {cx - bot_hw:.1f},{y1 - 2:.1f} Z"
    )
    parts = [
        paper_shape(f'<path d="{poly}" fill="{color}"/>'),
        # Crisp folded origami two-plane split (sunlit front half vs shaded rear half!)
        origami_facet(
            f"{cx - top_hw + 1:.1f},{y0 + 3:.1f} {cx:.1f},{y0 + 1:.1f} {cx:.1f},{y1 - 1:.1f} {cx - bot_hw + 1:.1f},{y1 - 2:.1f}",
            "light", 0.22
        ),
        origami_facet(
            f"{cx:.1f},{y0 + 1:.1f} {cx + top_hw - 1:.1f},{y0 + 3:.1f} {cx + bot_hw - 1:.1f},{y1 - 2:.1f} {cx:.1f},{y1 - 1:.1f}",
            "dark", 0.14
        ),
        origami_crease(cx, y0 + 2.5, cx, y1 - 3, 0.38),
        # Cute LittleBigPlanet paper-puppet brass brad joint fastener
        f'  <circle cx="{cx:.1f}" cy="{y0 + 4.5:.1f}" r="1.8" fill="#E8C688" stroke="#5A3D22" stroke-width="0.9" opacity="0.82"/>',
    ]
    if sock_color:
        parts.append(
            f'  <path d="M{cx - bot_hw - 0.5:.1f},{y1 - 7.5:.1f} L{cx + bot_hw + 0.5:.1f},{y1 - 7.5:.1f} '
            f'L{cx + bot_hw:.1f},{y1 - 1.5:.1f} Q{cx:.1f},{y1 + 1:.1f} {cx - bot_hw:.1f},{y1 - 1.5:.1f} Z" '
            f'fill="{sock_color}" stroke="#382418" stroke-width="1.1" stroke-opacity="0.4"/>'
        )
    if foot_flare:
        parts.append(
            paper_shape(
                f'<ellipse cx="{cx + 2.8:.1f}" cy="{y1 - 1.5:.1f}" rx="{w * 0.68:.1f}" ry="4.8" fill="{sock_color or color}"/>',
                bevel=False, sdx=1, sdy=1.5
            )
        )
    return write_svg(f"scraps/{species}/{slot}.svg", vw, vh, "\n".join(parts))


def build_arm_svg(species, slot, w, h, color, hand_color=None, claws=False):
    """Tapered folded-paper origami arm with vertical ridge crease, paw & LBP shoulder brad."""
    vw = int(w + 20)
    vh = int(h + 18)
    cx = vw / 2
    hw = w * 0.5
    top_hw = hw * 1.05
    bot_hw = hw * 0.82
    y0, y1 = 3.0, 3.0 + h
    poly = (
        f"M{cx - top_hw:.1f},{y0 + 3:.1f} Q{cx:.1f},{y0:.1f} {cx + top_hw:.1f},{y0 + 3:.1f} "
        f"L{cx + bot_hw:.1f},{y1 - 2:.1f} Q{cx:.1f},{y1 + 1:.1f} {cx - bot_hw:.1f},{y1 - 2:.1f} Z"
    )
    parts = [
        paper_shape(f'<path d="{poly}" fill="{color}"/>'),
        origami_facet(
            f"{cx - top_hw + 1:.1f},{y0 + 3:.1f} {cx:.1f},{y0 + 1:.1f} {cx:.1f},{y1 - 1:.1f} {cx - bot_hw + 1:.1f},{y1 - 2:.1f}",
            "light", 0.22
        ),
        origami_facet(
            f"{cx:.1f},{y0 + 1:.1f} {cx + top_hw - 1:.1f},{y0 + 3:.1f} {cx + bot_hw - 1:.1f},{y1 - 2:.1f} {cx:.1f},{y1 - 1:.1f}",
            "dark", 0.14
        ),
        origami_crease(cx, y0 + 2.5, cx, y1 - 3, 0.4),
        f'  <circle cx="{cx:.1f}" cy="{y0 + 4.5:.1f}" r="2.0" fill="#E8C688" stroke="#5A3D22" stroke-width="0.9" opacity="0.84"/>',
    ]
    if hand_color:
        parts.append(
            paper_shape(
                f'<ellipse cx="{cx + 1:.1f}" cy="{y1 + 0.5:.1f}" rx="{w * 0.64:.1f}" ry="{w * 0.58:.1f}" fill="{hand_color}"/>',
                bevel=True, sdx=1, sdy=1.5
            )
        )
    if claws:
        cy = y1 + 2.2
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

    # 1. CAPYBARA (QUADRUPED — origami folded loaf barrel + sculpted flat-top snout & LBP craft stitching!)
    sp = "capybara"
    body = write_svg(
        f"scraps/{sp}/body.svg", 98, 56,
        "\n".join([
            paper_shape('<path d="M6,30 L12,11 L32,5 L71,7 L91,17 L92,34 L82,49 L22,50 L8,43 Z" fill="#B57E52"/>'),
            # Crisp origami planar fold facets across the back & flanks
            origami_facet("12,11 32,5 71,7 64,23 26,21", "light", 0.24),
            origami_facet("8,43 22,50 82,49 92,34 64,23 26,21", "dark", 0.14),
            origami_crease(18, 22, 82, 23, 0.52),
            origami_crease(32, 5, 26, 21, 0.36),
            origami_crease(71, 7, 64, 23, 0.36),
            paper_shape('<ellipse cx="49" cy="40" rx="30" ry="9.5" fill="#D5A880"/>', shadow=False, bevel=False, outline=False),
            craft_stitch("M22,39 Q49,33 76,39", "#FAF1DF", 0.65),
        ])
    )
    head = write_svg(
        f"scraps/{sp}/head.svg", 76, 50,
        "\n".join([
            paper_shape('<ellipse cx="18" cy="10" rx="5.4" ry="6.4" transform="rotate(-14 18 10)" fill="#8B5B39"/>', bevel=False),
            # Signature origami faceted capybara snout (flat folded bridge + angled cheek planes)
            paper_shape('<path d="M7,20 L13,8 L29,6 L62,8 L71,16 L71,32 L60,41 L19,41 L7,34 Z" fill="#C68E60"/>'),
            origami_facet("13,8 29,6 62,8 56,19 20,18", "light", 0.26),
            origami_facet("7,34 19,41 60,41 71,32 56,19 20,18", "dark", 0.14),
            origami_crease(18, 18, 66, 19, 0.52),
            paper_shape('<path d="M48,9 L62,9 L70,16 L70,32 L59,40 L47,40 L45,24 Z" fill="#A16C47"/>', shadow=False, bevel=False, outline=False),
            craft_stitch("M48,12 L46,37", "#F7E9D2", 0.52),
            paper_shape('<ellipse cx="11" cy="11" rx="5.8" ry="7.2" transform="rotate(-22 11 11)" fill="#A16C47"/>', bevel=False),
            '  <ellipse cx="11" cy="12" rx="2.7" ry="4.0" transform="rotate(-22 11 12)" fill="#E0B896"/>',
        ])
    )
    faces = build_face_svgs(sp, 76, 50, {
        "eye_style": "capy",
        "eyes": [(33.5, 19.0, 1.0, 1.0)],
        "cheeks": [(30.0, 28.5)],
        "mouth_pos": (61.5, 31.5),
        "nose": (
            '<path d="M57.5,18.0 Q63.5,16.2 68.0,19.2 Q68.8,23.5 66.2,26.0 L59.8,26.0 Q56.8,22.5 57.5,18.0 Z" fill="#462F22"/>\n'
            '  <circle cx="61.5" cy="21.8" r="1.4" fill="#2A1A12"/>\n'
            '  <circle cx="65.8" cy="22.2" r="1.3" fill="#2A1A12"/>'
        ),
        "mouth_idle": (
            '  <path d="M63.0,26.0 L63.0,29.5 M57.8,31.5 Q62.5,28.8 66.5,31.5" fill="none" stroke="#462F22" stroke-width="2.1" stroke-linecap="round"/>'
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
            "faceOffset": [0, 0],
            "faceScale": 1.0,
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

    # 2. GIRAFFE (QUADRUPED — origami folded tall neck, ossicones, patchwork spots & stitched muzzle!)
    sp = "giraffe"
    body = write_svg(
        f"scraps/{sp}/body.svg", 68, 86,
        "\n".join([
            paper_shape('<polygon points="36,56 44,2 58,4 56,60" fill="#E8BB5E"/>'),
            origami_facet("44,2 51,3 48,58 36,56", "light", 0.22),
            origami_crease(49, 4, 46, 56, 0.45),
            '  <polygon points="36,52 33,44 38,38 35,30 40,22 39,12 44,4 46,12 42,54" fill="#9A6237"/>',
            '  <polygon points="44,36 53,34 54,42 44,43" fill="#9A6237"/>',
            '  <polygon points="45,18 53,17 54,25 45,26" fill="#9A6237"/>',
            paper_shape('<path d="M9,62 L16,52 L50,52 L57,62 L55,76 L45,80 L16,80 L7,74 Z" fill="#E8BB5E"/>'),
            origami_facet("16,52 50,52 57,62 9,62", "light", 0.24),
            origami_crease(11, 63, 55, 63, 0.46),
            '  <polygon points="16,58 25,56 27,64 17,66" fill="#9A6237"/>',
            '  <polygon points="31,63 40,61 42,69 32,71" fill="#9A6237"/>',
            '  <polygon points="13,69 21,69 20,76 12,75" fill="#9A6237"/>',
            craft_stitch("M14,76 Q32,79 50,76", "#FFF5DF", 0.55),
        ])
    )
    head = write_svg(
        f"scraps/{sp}/head.svg", 68, 48,
        "\n".join([
            paper_shape('<rect x="19" y="5" width="4.4" height="14" rx="2" fill="#C7963E"/>', bevel=False),
            paper_shape('<circle cx="21" cy="5" r="4.5" fill="#784A29"/>', bevel=False, shadow=False),
            paper_shape('<rect x="29" y="4" width="4.4" height="14" rx="2" fill="#C7963E"/>', bevel=False),
            paper_shape('<circle cx="31" cy="4" r="4.5" fill="#784A29"/>', bevel=False, shadow=False),
            paper_shape('<polygon points="18,18 5,14 3,20 15,25" fill="#D4A246"/>', bevel=False),
            '  <polygon points="16,20 8,17 7,20 14,23" fill="#F5E4C3"/>',
            paper_shape('<polygon points="14,19 25,11 40,15 60,23 62,31 53,36 20,34 13,27" fill="#ECC167"/>'),
            origami_facet("14,19 25,11 40,15 58,23 18,24", "light", 0.25),
            origami_crease(16, 24, 56, 25, 0.48),
            '  <polygon points="24,15 31,15 30,21 23,20" fill="#9A6237" opacity="0.82"/>',
            paper_shape('<ellipse cx="51" cy="28.5" rx="10.8" ry="7.4" fill="#F6E6C6"/>', shadow=False, bevel=False, outline=False),
            craft_stitch("M42,24 Q40,29 44,34", "#C99F68", 0.6),
        ])
    )
    tail = write_svg(
        f"scraps/{sp}/tail.svg", 24, 24,
        "\n".join([
            paper_shape('<polygon points="20,4 6,14 8,19 22,9" fill="#D4A64A"/>', bevel=False),
            '  <ellipse cx="6" cy="17" rx="5" ry="4" transform="rotate(-22 6 17)" fill="#7D4E2D"/>',
        ])
    )
    faces = build_face_svgs(sp, 68, 48, {
        "eye_style": "giraffe",
        "eyes": [(33.0, 22.5, 0.96, 0.96)],
        "cheeks": [(29.5, 29.8)],
        "mouth_pos": (52.0, 32.0),
        "nose": (
            '<ellipse cx="51.0" cy="26.2" rx="2.5" ry="1.7" transform="rotate(-18 51.0 26.2)" fill="#6B4229"/>\n'
            '  <ellipse cx="56.2" cy="26.8" rx="2.0" ry="1.4" transform="rotate(14 56.2 26.8)" fill="#6B4229"/>'
        ),
        "mouth_idle": '  <path d="M47.5,31.8 Q52.2,34.8 57.0,31.5" fill="none" stroke="#6B4229" stroke-width="2.0" stroke-linecap="round"/>',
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
            "faceOffset": [0, 0],
            "faceScale": 1.0,
            "tailPos": [42, 66],
            "tailOrigin": [0.88, 0.28],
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

    # 3. DOG (QUADRUPED — folded origami puppy charm, stitched cream chest & floppy origami ear!)
    sp = "dog"
    body = write_svg(
        f"scraps/{sp}/body.svg", 70, 50,
        "\n".join([
            paper_shape('<path d="M8,22 L17,7 L53,7 L63,20 L61,37 L51,44 L18,44 L7,35 Z" fill="#DC9B5B"/>'),
            origami_facet("17,7 53,7 63,20 8,22", "light", 0.24),
            origami_facet("7,35 18,44 51,44 61,37 8,22", "dark", 0.13),
            origami_crease(10, 22, 60, 21, 0.48),
            paper_shape('<ellipse cx="49" cy="28" rx="17" ry="15" transform="rotate(-12 49 28)" fill="#F5E8D3"/>', shadow=False, bevel=False, outline=False),
            craft_stitch("M35,19 Q32,29 39,39", "#C28A54", 0.6),
        ])
    )
    head = write_svg(
        f"scraps/{sp}/head.svg", 68, 58,
        "\n".join([
            paper_shape('<polygon points="29,22 39,4 48,14 44,26" fill="#BD7B3E"/>', bevel=False),
            paper_shape('<path d="M9,35 L15,19 L34,15 L52,22 L62,33 L58,46 L44,52 L16,51 L8,43 Z" fill="#E09F5E"/>'),
            origami_facet("15,19 34,15 52,22 58,32 13,31", "light", 0.24),
            origami_crease(14, 31, 56, 32, 0.45),
            paper_shape('<path d="M16,40 Q31,30 61,34 Q61,48 41,51 Q18,51 16,40 Z" fill="#F7EBD8"/>', shadow=False, bevel=False, outline=False),
            craft_stitch("M20,39 Q38,32 57,36", "#C8925C", 0.55),
            '  <ellipse cx="38" cy="24" rx="4.5" ry="2.6" fill="#F7EBD8"/>',
            '  <circle cx="43.5" cy="39.5" r="1.2" fill="#B88250" opacity="0.65"/>',
            '  <circle cx="47.0" cy="37.8" r="1.2" fill="#B88250" opacity="0.65"/>',
            paper_shape('<polygon points="26,20 13,17 6,31 12,42 23,37" fill="#B8763A"/>', sdx=1.5, sdy=2),
            origami_crease(16, 20, 14, 39, 0.42),
        ])
    )
    tail = write_svg(
        f"scraps/{sp}/tail.svg", 28, 36,
        "\n".join([
            paper_shape('<path d="M20,32 Q4,20 12,4 Q24,2 26,18 Q28,30 20,32 Z" fill="#DF9F5E"/>'),
            '  <circle cx="15" cy="10" r="5.5" fill="#F6E8D2"/>',
        ])
    )
    faces = build_face_svgs(sp, 68, 58, {
        "eye_style": "round",
        "eyes": [(37.5, 30.0, 1.0, 1.0)],
        "cheeks": [(31.5, 39.0)],
        "mouth_pos": (51.5, 42.5),
        "tongue_pos": (48.0, 42.5),
        "nose": (
            '<ellipse cx="57.2" cy="34.5" rx="5.2" ry="4.0" fill="#36241B"/>\n'
            '  <ellipse cx="55.8" cy="33.1" rx="1.9" ry="1.0" fill="#FFF9EE" opacity="0.55"/>'
        ),
        "mouth_idle": (
            '  <path d="M55.0,38.4 L55.0,41.6 M46.5,41.8 Q50.8,45.0 55.0,41.6 Q57.2,43.8 59.5,41.5" fill="none" stroke="#4A3327" stroke-width="2.1" stroke-linecap="round"/>'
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
            "faceOffset": [0, 0],
            "faceScale": 1.0,
            "tailPos": [40, 76],
            "tailOrigin": [0.79, 0.81],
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

    # 4. CAT (QUADRUPED — crisp origami calico facets, tall folded ears, button emerald eyes & stitched patches!)
    sp = "cat"
    body = write_svg(
        f"scraps/{sp}/body.svg", 64, 48,
        "\n".join([
            paper_shape('<path d="M6,35 L11,12 L26,6 L46,6 L58,18 L57,36 L47,44 L17,44 Z" fill="#EFE6D8"/>'),
            origami_facet("11,12 26,6 46,6 58,18 10,22", "light", 0.25),
            origami_crease(10, 22, 56, 20, 0.45),
            '  <polygon points="10,16 28,10 32,24 13,26" fill="#5C565B"/>',
            '  <polygon points="22,25 38,22 36,34 20,34" fill="#DE9A6B"/>',
            craft_stitch("M14,25 L31,24 L36,34", "#FAF2E4", 0.58),
        ])
    )
    head = write_svg(
        f"scraps/{sp}/head.svg", 64, 58,
        "\n".join([
            paper_shape('<polygon points="29,23 41,3 50,25" fill="#5C565B"/>', bevel=False),
            '  <polygon points="34,21 41,10 45,22" fill="#E8A39B"/>',
            paper_shape('<polygon points="8,36 14,21 32,16 50,21 56,35 49,49 32,54 15,49" fill="#F4EDE2"/>'),
            origami_facet("14,21 32,16 50,21 54,32 10,32", "light", 0.26),
            origami_crease(32, 16, 32, 52, 0.35),
            '  <polygon points="11,29 30,17 35,29 15,36" fill="#DE9A6B"/>',
            craft_stitch("M14,34 L34,28", "#FAF2E4", 0.55),
            '  <path d="M35,19 L34,25 M40,19 L40,26 M45,20 L46,25" stroke="#5C565B" stroke-width="2.1" stroke-linecap="round" opacity="0.6"/>',
            paper_shape('<polygon points="10,27 13,4 29,21" fill="#EFE6D8"/>', bevel=False),
            '  <polygon points="14,23 16,11 25,21" fill="#E8A39B"/>',
        ])
    )
    tail = write_svg(
        f"scraps/{sp}/tail.svg", 28, 52,
        paper_shape('<path d="M18,48 Q0,38 4,12 Q6,0 16,2 Q20,6 14,15 Q10,32 25,40 Z" fill="#5C565B"/>')
    )
    faces = build_face_svgs(sp, 64, 58, {
        "eye_style": "cat",
        "eyes": [(23.5, 33.5, 1.0, 1.0), (43.5, 33.0, 0.86, 0.96)],
        "cheeks": [(17.5, 41.0), (48.0, 40.5)],
        "mouth_pos": (34.5, 45.2),
        "nose": '<polygon points="31.0,37.8 38.0,37.8 34.5,42.0" fill="#E38A84"/>',
        "mouth_idle": '  <path d="M29.0,45.2 Q31.8,48.4 34.5,44.8 Q37.2,48.4 40.0,45.2" fill="none" stroke="#5C4942" stroke-width="2.0" stroke-linecap="round"/>',
        "whiskers": (
            '  <line x1="18.0" y1="39.0" x2="5.0" y2="36.5" stroke="#8C7E72" stroke-width="1.65" stroke-linecap="round"/>\n'
            '  <line x1="17.5" y1="41.5" x2="4.5" y2="41.5" stroke="#8C7E72" stroke-width="1.65" stroke-linecap="round"/>\n'
            '  <line x1="18.0" y1="44.0" x2="6.0" y2="46.0" stroke="#8C7E72" stroke-width="1.65" stroke-linecap="round"/>\n'
            '  <line x1="47.0" y1="38.5" x2="59.0" y2="36.0" stroke="#8C7E72" stroke-width="1.65" stroke-linecap="round"/>\n'
            '  <line x1="47.5" y1="41.0" x2="59.5" y2="41.0" stroke="#8C7E72" stroke-width="1.65" stroke-linecap="round"/>\n'
            '  <line x1="47.0" y1="43.5" x2="58.5" y2="45.5" stroke="#8C7E72" stroke-width="1.65" stroke-linecap="round"/>'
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
            "faceOffset": [0, 0],
            "faceScale": 1.0,
            "tailPos": [43, 81],
            "tailOrigin": [0.79, 0.85],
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

    # 5. ORANGUTAN (BIPEDAL — origami faceted shaggy torso, sculpted Laika cheek flanges & stitched felt belly!)
    sp = "orangutan"
    body = write_svg(
        f"scraps/{sp}/body.svg", 64, 68,
        "\n".join([
            paper_shape('<polygon points="18,9 32,4 46,9 57,30 53,54 44,62 20,62 11,54 7,30" fill="#C45B2C"/>'),
            origami_facet("18,9 32,4 32,62 11,54 7,30", "light", 0.2),
            origami_facet("32,4 46,9 57,30 53,54 32,62", "dark", 0.14),
            origami_crease(32, 6, 32, 60, 0.45),
            '  <polygon points="8,24 3,34 11,36 5,45 14,48 13,22" fill="#A94920"/>',
            '  <polygon points="56,24 61,34 53,36 59,45 50,48 51,22" fill="#A94920"/>',
            paper_shape('<ellipse cx="35" cy="41" rx="17" ry="16" fill="#E08758"/>', shadow=False, bevel=False, outline=False),
            craft_stitch("M21,36 Q35,23 49,36 Q48,54 35,55 Q22,54 21,36", "#FCE7CE", 0.56),
        ])
    )
    head = write_svg(
        f"scraps/{sp}/head.svg", 68, 60,
        "\n".join([
            paper_shape('<polygon points="18,15 24,3 32,8 39,2 46,10 52,7 50,17" fill="#B54E24"/>', bevel=False),
            paper_shape('<ellipse cx="34" cy="33" rx="29" ry="23" fill="#C45B2C"/>'),
            paper_shape('<ellipse cx="16" cy="36" rx="13" ry="17" fill="#9E421E"/>', bevel=False, sdx=1, sdy=1.5),
            paper_shape('<ellipse cx="51" cy="36" rx="11" ry="15" fill="#9E421E"/>', bevel=False, sdx=1, sdy=1.5),
            origami_crease(13, 23, 13, 47, 0.35),
            origami_crease(53, 24, 53, 46, 0.32),
            paper_shape('<ellipse cx="38" cy="32" rx="17.5" ry="16.5" fill="#E6BA90"/>', bevel=False),
            '  <ellipse cx="39.5" cy="39.5" rx="11.2" ry="7.8" fill="#D49E70"/>',
            craft_stitch("M24,25 Q38,14 51,25", "#FFF4E2", 0.5),
            '  <path d="M23,22 Q38,17 51,23" fill="none" stroke="#8C3717" stroke-width="3.6" stroke-linecap="round"/>',
        ])
    )
    faces = build_face_svgs(sp, 68, 60, {
        "eye_style": "primate",
        "eyes": [(30.5, 29.0, 0.94, 0.94), (45.5, 29.0, 0.84, 0.90)],
        "cheeks": [(25.0, 36.8), (50.0, 36.5)],
        "mouth_pos": (39.0, 42.0),
        "brow_col": "#8A3516",
        "nose": (
            '<ellipse cx="39.0" cy="35.5" rx="4.4" ry="2.4" fill="#BA8258"/>\n'
            '  <circle cx="37.2" cy="35.6" r="1.35" fill="#5A3420"/>\n'
            '  <circle cx="40.8" cy="35.6" r="1.35" fill="#5A3420"/>'
        ),
        "mouth_idle": '  <path d="M31.5,41.8 Q39.0,46.6 46.5,41.2" fill="none" stroke="#5A3420" stroke-width="2.4" stroke-linecap="round"/>',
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
            "faceOffset": [0, 0],
            "faceScale": 1.0,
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

    # 6. SLOTH (BIPEDAL — cozy LBP stitched plush origami torso, sculpted cream heart mask & teardrop eye bands!)
    sp = "sloth"
    body = write_svg(
        f"scraps/{sp}/body.svg", 60, 64,
        "\n".join([
            paper_shape('<polygon points="18,8 30,4 42,8 53,24 51,48 41,60 19,60 9,48 7,24" fill="#9A8F83"/>'),
            origami_facet("18,8 30,4 30,60 9,48 7,24", "light", 0.2),
            origami_facet("30,4 42,8 53,24 51,48 30,60", "dark", 0.14),
            origami_crease(30, 6, 30, 58, 0.45),
            paper_shape('<ellipse cx="33" cy="39" rx="16.5" ry="17" fill="#D5CCC0"/>', shadow=False, bevel=False, outline=False),
            craft_stitch("M19,36 Q33,22 47,36 Q46,53 33,54 Q20,53 19,36", "#FAF4E8", 0.65),
        ])
    )
    head = write_svg(
        f"scraps/{sp}/head.svg", 62, 54,
        "\n".join([
            paper_shape('<polygon points="8,26 16,9 30,5 46,9 55,26 48,44 30,49 12,44" fill="#9A8F83"/>'),
            origami_facet("16,9 30,5 46,9 52,22 10,22", "light", 0.22),
            paper_shape('<path d="M16,24 Q16,10 31,13 Q37,14 42,11 Q54,13 53,27 Q53,43 35,44 Q16,43 16,24 Z" fill="#F6EFE2"/>', bevel=False),
            craft_stitch("M18,26 Q19,40 35,42 Q50,40 51,27", "#B8AB9B", 0.62),
            '  <path d="M18,22 Q26,17 34,23 Q34,32 25,31 Q17,29 18,22 Z" fill="#5E5247"/>',
            '  <path d="M40,22 Q47,18 52,24 Q51,31 44,30 Q39,28 40,22 Z" fill="#5E5247"/>',
        ])
    )
    faces = build_face_svgs(sp, 62, 54, {
        "eye_style": "sloth",
        "eyes": [(26.5, 25.5, 0.92, 0.92), (45.0, 25.2, 0.80, 0.88)],
        "show_cheek": False,
        "mouth_pos": (36.5, 37.5),
        "nose": (
            '<ellipse cx="37.0" cy="30.8" rx="4.2" ry="2.9" fill="#42362E"/>\n'
            '  <ellipse cx="36.0" cy="29.8" rx="1.4" ry="0.85" fill="#FFF9EE" opacity="0.45"/>'
        ),
        "mouth_idle": (
            '  <path d="M29.0,36.8 Q36.5,41.6 44.0,36.0" fill="none" stroke="#42362E" stroke-width="2.3" stroke-linecap="round"/>'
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
            "faceOffset": [0, 0],
            "faceScale": 1.0,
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

    # 7. ZEBRA (QUADRUPED — crisp angular origami stripes, spiky paper mane & sculpted dark muzzle!)
    sp = "zebra"
    body = write_svg(
        f"scraps/{sp}/body.svg", 68, 60,
        "\n".join([
            paper_shape('<polygon points="36,36 31,12 45,4 48,38" fill="#3F3B3B"/>', bevel=False),
            paper_shape('<polygon points="39,44 43,8 58,11 57,46" fill="#F5EFE3"/>'),
            origami_crease(50, 10, 48, 43, 0.42),
            '  <polygon points="42,20 55,18 55,23 42,25" fill="#423E3E"/>',
            paper_shape('<polygon points="8,33 15,24 52,24 58,34 55,50 47,56 16,56 6,47" fill="#F5EFE3"/>'),
            origami_facet("15,24 52,24 58,34 8,33", "light", 0.3),
            origami_crease(9, 34, 56, 34, 0.48),
            '  <polygon points="15,24 21,24 18,47 14,45" fill="#423E3E"/>',
            '  <polygon points="27,24 33,24 30,47 26,45" fill="#423E3E"/>',
            '  <polygon points="39,24 45,24 42,47 38,45" fill="#423E3E"/>',
            craft_stitch("M15,52 L48,52", "#9A9185", 0.5),
        ])
    )
    head = write_svg(
        f"scraps/{sp}/head.svg", 62, 48,
        "\n".join([
            paper_shape('<polygon points="16,17 19,3 28,15" fill="#3C3838"/>', bevel=False),
            paper_shape('<polygon points="10,20 6,5 20,16" fill="#F5EFE3"/>', bevel=False),
            '  <polygon points="10,17 9,9 16,16" fill="#3C3838"/>',
            paper_shape('<polygon points="10,19 25,10 42,17 57,26 57,36 47,40 15,36" fill="#F6F0E4"/>'),
            origami_facet("10,19 25,10 42,17 55,26 14,25", "light", 0.28),
            origami_crease(13, 25, 53, 27, 0.46),
            # Stripes cleanly frame BEHIND, ABOVE, and IN FRONT OF the eye with zero eye overlap!
            '  <polygon points="13,20 19,17 22,31 16,33" fill="#3C3838"/>',
            '  <polygon points="23,12 29,12 28,17.5 23,17.5" fill="#3C3838"/>',
            '  <polygon points="36.5,16.5 41.5,18.5 40.5,25.5 36.5,24.5" fill="#3C3838"/>',
            paper_shape('<ellipse cx="49" cy="32" rx="9.5" ry="7.4" fill="#444040"/>', shadow=False, bevel=False, outline=False),
        ])
    )
    tail = write_svg(
        f"scraps/{sp}/tail.svg", 24, 22,
        "\n".join([
            paper_shape('<polygon points="20,4 6,13 9,18 22,9" fill="#F2ECE0"/>', bevel=False),
            '  <ellipse cx="6" cy="16" rx="5" ry="4" fill="#3E3B3B"/>',
        ])
    )
    faces = build_face_svgs(sp, 62, 48, {
        "eye_style": "round",
        "eyes": [(29.8, 24.6, 0.90, 0.90)],
        "cheeks": [(26.8, 31.6)],
        "mouth_pos": (49.5, 35.5),
        "brow_col": "#3C3838",
        "nose": (
            '<ellipse cx="47.8" cy="29.5" rx="2.5" ry="1.9" transform="rotate(-15 47.8 29.5)" fill="#1E1A1A"/>\n'
            '  <ellipse cx="53.2" cy="30.2" rx="2.1" ry="1.6" transform="rotate(15 53.2 30.2)" fill="#1E1A1A"/>'
        ),
        "mouth_idle": '  <path d="M45.0,35.6 Q49.8,38.0 54.5,35.0" fill="none" stroke="#1E1A1A" stroke-width="2.0" stroke-linecap="round"/>',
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
            "faceOffset": [0, 0],
            "faceScale": 1.0,
            "tailPos": [41, 64],
            "tailOrigin": [0.88, 0.30],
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

    # 8. ARMADILLO (QUADRUPED — layered accordion-fold origami armor plates & stitched pink-lined ears!)
    sp = "armadillo"
    body = write_svg(
        f"scraps/{sp}/body.svg", 82, 50,
        "\n".join([
            paper_shape('<path d="M5,38 L13,18 L29,8 L53,8 L69,18 L77,38 L71,46 L11,46 Z" fill="#B59E88"/>'),
            paper_shape('<rect x="19" y="8" width="10" height="36" rx="4" fill="#9A8470"/>', sdx=1.2, sdy=1),
            paper_shape('<rect x="30" y="7" width="10" height="37" rx="4" fill="#C7B19B"/>', sdx=1.2, sdy=1),
            paper_shape('<rect x="41" y="7" width="10" height="37" rx="4" fill="#9A8470"/>', sdx=1.2, sdy=1),
            paper_shape('<rect x="52" y="9" width="10" height="35" rx="4" fill="#C7B19B"/>', sdx=1.2, sdy=1),
            origami_crease(12, 24, 70, 24, 0.45),
            craft_stitch("M12,42 L70,42", "#FAF0DE", 0.58),
        ])
    )
    head = write_svg(
        f"scraps/{sp}/head.svg", 64, 52,
        "\n".join([
            paper_shape('<ellipse cx="21" cy="14" rx="5.5" ry="12.5" transform="rotate(-10 21 14)" fill="#C4AB94"/>', bevel=False),
            paper_shape('<ellipse cx="12" cy="16" rx="6" ry="13.5" transform="rotate(-22 12 16)" fill="#D6BE9F"/>', bevel=False),
            '  <ellipse cx="12" cy="17" rx="3.0" ry="7.5" transform="rotate(-22 12 17)" fill="#EAB8A8"/>',
            paper_shape('<polygon points="9,29 22,19 41,25 60,36 56,46 37,46 11,45" fill="#E1CBB3"/>'),
            origami_facet("9,29 22,19 41,25 57,36 12,35", "light", 0.25),
            paper_shape('<polygon points="10,24 23,18 42,25 39,29 24,25 11,29" fill="#A58E79"/>', bevel=False, sdx=1, sdy=1.2),
            '  <path d="M18,22 L17,27 M26,22 L25,27 M34,24 L32,28" stroke="#6E5A49" stroke-width="1.6" opacity="0.65"/>',
        ])
    )
    tail = write_svg(
        f"scraps/{sp}/tail.svg", 30, 22,
        paper_shape('<polygon points="26,4 4,13 9,19 29,12" fill="#9A8876"/>')
    )
    faces = build_face_svgs(sp, 64, 52, {
        "eye_style": "beady",
        "eyes": [(31.5, 34.8, 0.94, 0.94)],
        "cheeks": [(26.5, 41.2)],
        "mouth_pos": (47.5, 42.8),
        "nose": '<ellipse cx="57.2" cy="38.2" rx="3.8" ry="2.9" fill="#523E32"/>',
        "mouth_idle": '  <path d="M42.5,42.5 Q47.8,45.0 52.8,42.2" fill="none" stroke="#6E5546" stroke-width="1.9" stroke-linecap="round"/>',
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
            "faceOffset": [0, 0],
            "faceScale": 1.0,
            "tailPos": [30, 88],
            "tailOrigin": [0.90, 0.36],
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

    # 9. FOX (QUADRUPED — razor-crisp geometric origami fox snout, dark-tipped ears & stitched cream ruff!)
    sp = "fox"
    body = write_svg(
        f"scraps/{sp}/body.svg", 66, 44,
        "\n".join([
            paper_shape('<polygon points="7,20 16,6 50,6 60,18 57,33 48,39 17,39 6,30" fill="#DC713A"/>'),
            origami_facet("16,6 50,6 60,18 7,20", "light", 0.25),
            origami_facet("6,30 17,39 48,39 57,33 7,20", "dark", 0.14),
            origami_crease(9, 20, 57, 19, 0.5),
            paper_shape('<ellipse cx="47" cy="25" rx="15" ry="12" transform="rotate(-12 47 25)" fill="#FAF2E4"/>', shadow=False, bevel=False, outline=False),
            craft_stitch("M35,19 Q33,27 40,34", "#C96A38", 0.55),
        ])
    )
    head = write_svg(
        f"scraps/{sp}/head.svg", 68, 58,
        "\n".join([
            paper_shape('<polygon points="26,25 36,3 45,24" fill="#BA5528"/>', bevel=False),
            '  <polygon points="32,12 36,3 40,12" fill="#3B302C"/>',
            paper_shape('<polygon points="6,37 16,18 39,20 64,38 41,53 11,50" fill="#E1773E"/>'),
            origami_facet("16,18 39,20 64,38 28,33 6,37", "light", 0.24),
            origami_crease(12, 36, 61, 38, 0.52),
            '  <polygon points="7,41 15,36 22,40 31,35 62,39 41,53 12,50" fill="#FBF4E7"/>',
            craft_stitch("M14,39 L30,36 L54,39", "#D18054", 0.5),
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
    faces = build_face_svgs(sp, 68, 58, {
        "eye_style": "fox",
        "eyes": [(33.5, 30.8, 0.98, 0.98)],
        "cheeks": [(28.5, 40.5)],
        "mouth_pos": (49.5, 44.8),
        "nose": (
            '<ellipse cx="61.5" cy="38.2" rx="4.4" ry="3.3" fill="#32251F"/>\n'
            '  <circle cx="60.5" cy="37.2" r="1.2" fill="#FFF9EE" opacity="0.5"/>'
        ),
        "mouth_idle": '  <path d="M43.5,44.8 Q49.5,48.2 55.2,43.8" fill="none" stroke="#4D3529" stroke-width="2.0" stroke-linecap="round"/>',
        "whiskers": (
            '  <line x1="46.0" y1="41.5" x2="57.0" y2="40.5" stroke="#B89E8A" stroke-width="1.35" stroke-linecap="round"/>\n'
            '  <line x1="46.0" y1="44.0" x2="56.5" y2="45.5" stroke="#B89E8A" stroke-width="1.35" stroke-linecap="round"/>'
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
            "faceOffset": [0, 0],
            "faceScale": 1.0,
            "tailPos": [41, 82],
            "tailOrigin": [0.83, 0.86],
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

    # 10. BEAR (BIPEDAL — plush LBP stitched teddy origami silhouette, sculpted broad snout & glossy button eyes!)
    sp = "bear"
    body = write_svg(
        f"scraps/{sp}/body.svg", 70, 68,
        "\n".join([
            paper_shape('<polygon points="18,8 35,4 52,8 63,26 60,52 49,63 21,63 10,52 7,26" fill="#82563C"/>'),
            origami_facet("18,8 35,4 35,63 10,52 7,26", "light", 0.2),
            origami_facet("35,4 52,8 63,26 60,52 35,63", "dark", 0.14),
            origami_crease(35, 6, 35, 61, 0.44),
            paper_shape('<ellipse cx="38" cy="39" rx="19" ry="18" fill="#BD8F6B"/>', shadow=False, bevel=False, outline=False),
            craft_stitch("M22,36 Q38,21 54,36 Q53,54 38,55 Q23,54 22,36", "#F7E9D4", 0.62),
        ])
    )
    head = write_svg(
        f"scraps/{sp}/head.svg", 66, 56,
        "\n".join([
            paper_shape('<circle cx="45" cy="11" r="9" fill="#6B4631"/>', bevel=False),
            '  <circle cx="45" cy="12" r="4.5" fill="#A67A5A"/>',
            paper_shape('<polygon points="8,30 15,13 32,7 49,13 56,30 49,47 31,52 14,47" fill="#8C5F43"/>'),
            origami_facet("15,13 32,7 49,13 54,26 10,26", "light", 0.22),
            origami_crease(32, 8, 31, 50, 0.36),
            paper_shape('<circle cx="15" cy="12" r="9.5" fill="#82563C"/>', bevel=False),
            '  <circle cx="15" cy="13" r="4.8" fill="#BA8E6D"/>',
            paper_shape('<ellipse cx="38.5" cy="37.5" rx="13.2" ry="10.2" fill="#D5A982"/>', bevel=False, sdx=1, sdy=1.5),
            craft_stitch("M27,34 Q27,42 35,46", "#F8ECDA", 0.56),
        ])
    )
    tail = write_svg(
        f"scraps/{sp}/tail.svg", 18, 18,
        paper_shape('<circle cx="9" cy="9" r="7" fill="#6B4631"/>')
    )
    faces = build_face_svgs(sp, 66, 56, {
        "eye_style": "bear",
        "eyes": [(25.5, 25.5, 0.94, 0.94), (44.0, 25.0, 0.84, 0.90)],
        "cheeks": [(19.0, 33.5), (49.5, 33.0)],
        "mouth_pos": (38.5, 42.5),
        "nose": (
            '<path d="M33.0,32.2 Q38.5,30.2 44.0,32.2 Q44.8,36.8 38.5,38.8 Q32.2,36.8 33.0,32.2 Z" fill="#352218"/>\n'
            '  <ellipse cx="37.0" cy="33.4" rx="2.1" ry="0.95" fill="#FFF9EE" opacity="0.42"/>'
        ),
        "mouth_idle": (
            '  <path d="M38.5,38.8 L38.5,42.2 M33.2,43.0 Q35.8,45.2 38.5,42.2 Q41.2,45.2 43.8,43.0" fill="none" stroke="#462E22" stroke-width="2.2" stroke-linecap="round"/>'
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
            "faceOffset": [0, 0],
            "faceScale": 1.0,
            "tailPos": [42, 85],
            "tailOrigin": [0.75, 0.50],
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
        "capybara":  (1.24, 1.0, -4),
        "giraffe":   (1.34, 1.0, -6),
        "dog":       (1.28, 1.0, -5),
        "cat":       (1.30, 1.0, -5),
        "orangutan": (1.28, 1.0, -7),
        "sloth":     (1.30, 1.0, -6),
        "zebra":     (1.32, 1.0, -5),
        "armadillo": (1.30, 1.0, -4),
        "fox":       (1.28, 1.0, -5),
        "bear":      (1.26, 1.0, -6),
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
        # Illuminated landscape light fixtures (drive real-time WebGL shader lights & shadows!)
        "light_streetlamp": [
            write_svg("terrain/light_streetlamp_0.svg", 56, 108, "\n".join([
                paper_shape('<rect x="17" y="96" width="22" height="9" rx="3" fill="#3E464E"/>', bevel=False, outline=True, origami_grad=True),
                paper_shape('<rect x="24.5" y="28" width="7" height="70" rx="2.5" fill="#4A545E"/>', bevel=False, outline=True, origami_grad=True),
                '  <path d="M20,36 Q28,28 36,36" fill="none" stroke="#4A545E" stroke-width="2.8" stroke-linecap="round"/>',
                # Old-timey hexagonal glass lantern cage + warm glowing flame/bulb!
                paper_shape('<polygon points="16,14 40,14 36,32 20,32" fill="#FFE79E"/>', bevel=False, outline=True, origami_grad=False),
                '  <ellipse cx="28" cy="23" rx="6" ry="6.5" fill="#FFFBF0"/>',
                '  <line x1="23" y1="14" x2="24" y2="32" stroke="#424A52" stroke-width="1.4"/>',
                '  <line x1="33" y1="14" x2="32" y2="32" stroke="#424A52" stroke-width="1.4"/>',
                paper_shape('<polygon points="12,15 28,3 44,15" fill="#3B434B"/>', bevel=False, outline=True, origami_grad=True),
                '  <circle cx="28" cy="3" r="2.4" fill="#E6B862"/>',
            ])),
            write_svg("terrain/light_streetlamp_1.svg", 56, 108, "\n".join([
                paper_shape('<rect x="17" y="96" width="22" height="9" rx="3" fill="#3E464E"/>', bevel=False, outline=True, origami_grad=True),
                paper_shape('<rect x="24.5" y="28" width="7" height="70" rx="2.5" fill="#4A545E"/>', bevel=False, outline=True, origami_grad=True),
                '  <path d="M20,36 Q28,28 36,36" fill="none" stroke="#4A545E" stroke-width="2.8" stroke-linecap="round"/>',
                paper_shape('<polygon points="16,14 40,14 36,32 20,32" fill="#FFDE82"/>', bevel=False, outline=True, origami_grad=False),
                '  <ellipse cx="28" cy="22.5" rx="7" ry="7.2" fill="#FFFDF4"/>',
                '  <line x1="23" y1="14" x2="24" y2="32" stroke="#424A52" stroke-width="1.4"/>',
                '  <line x1="33" y1="14" x2="32" y2="32" stroke="#424A52" stroke-width="1.4"/>',
                paper_shape('<polygon points="12,15 28,3 44,15" fill="#3B434B"/>', bevel=False, outline=True, origami_grad=True),
                '  <circle cx="28" cy="3" r="2.4" fill="#E6B862"/>',
            ])),
        ],
        "light_tiki_torch": [
            write_svg("terrain/light_tiki_torch_0.svg", 44, 88, "\n".join([
                paper_shape('<rect x="19" y="34" width="6" height="52" rx="2.5" fill="#9E7344"/>', bevel=False, outline=True, origami_grad=True),
                '  <line x1="19" y1="50" x2="25" y2="50" stroke="#6B4A28" stroke-width="2"/>',
                '  <line x1="19" y1="68" x2="25" y2="68" stroke="#6B4A28" stroke-width="2"/>',
                # Woven origami bamboo torch basket
                paper_shape('<polygon points="13,26 31,26 27,42 17,42" fill="#C48F52"/>', bevel=False, outline=True, origami_grad=True),
                '  <path d="M15,31 L29,31 M16,36 L28,36" stroke="#7A5229" stroke-width="1.5"/>',
                # Layered origami paper flames (frame 0)
                paper_shape('<polygon points="22,4 32,19 27,28 17,28 12,19" fill="#F27A38"/>', bevel=False, shadow=False, outline=False, origami_grad=False),
                '  <polygon points="22,10 28,21 22,27 16,21" fill="#FFD25A"/>',
                '  <polygon points="22,16 25,23 22,26 19,23" fill="#FFFBE8"/>',
            ])),
            write_svg("terrain/light_tiki_torch_1.svg", 44, 88, "\n".join([
                paper_shape('<rect x="19" y="34" width="6" height="52" rx="2.5" fill="#9E7344"/>', bevel=False, outline=True, origami_grad=True),
                '  <line x1="19" y1="50" x2="25" y2="50" stroke="#6B4A28" stroke-width="2"/>',
                '  <line x1="19" y1="68" x2="25" y2="68" stroke="#6B4A28" stroke-width="2"/>',
                paper_shape('<polygon points="13,26 31,26 27,42 17,42" fill="#C48F52"/>', bevel=False, outline=True, origami_grad=True),
                '  <path d="M15,31 L29,31 M16,36 L28,36" stroke="#7A5229" stroke-width="1.5"/>',
                # Flickering origami flame (frame 1)
                paper_shape('<polygon points="24,3 33,18 28,28 16,28 13,17" fill="#ED6A2E"/>', bevel=False, shadow=False, outline=False, origami_grad=False),
                '  <polygon points="23,9 29,20 22,27 17,19" fill="#FFDC6B"/>',
                '  <polygon points="22,15 25,22 22,26 19,22" fill="#FFFDF0"/>',
            ])),
        ],
        "light_lantern_post": [
            write_svg("terrain/light_lantern_post_0.svg", 58, 96, "\n".join([
                paper_shape('<rect x="14" y="20" width="7.5" height="74" rx="2.5" fill="#8C6240"/>', bevel=False, outline=True, origami_grad=True),
                paper_shape('<polygon points="14,22 44,18 44,24 14,28" fill="#785234"/>', bevel=False, outline=True, origami_grad=True),
                '  <line x1="38" y1="22" x2="38" y2="30" stroke="#4D3624" stroke-width="1.8"/>',
                # Hanging origami paper lantern
                paper_shape('<polygon points="31,30 45,30 48,43 44,54 32,54 28,43" fill="#FFCF70"/>', bevel=False, outline=True, origami_grad=False),
                '  <ellipse cx="38" cy="42" rx="6" ry="8" fill="#FFF8DC"/>',
                '  <line x1="30" y1="36" x2="46" y2="36" stroke="#C98A3A" stroke-width="1.1"/>',
                '  <line x1="29" y1="43" x2="47" y2="43" stroke="#C98A3A" stroke-width="1.1"/>',
                '  <line x1="31" y1="49" x2="45" y2="49" stroke="#C98A3A" stroke-width="1.1"/>',
                '  <rect x="33" y="28" width="10" height="3.2" rx="1" fill="#593B25"/>',
                '  <rect x="34" y="53" width="8" height="3" rx="1" fill="#593B25"/>',
            ])),
            write_svg("terrain/light_lantern_post_1.svg", 58, 96, "\n".join([
                paper_shape('<rect x="14" y="20" width="7.5" height="74" rx="2.5" fill="#8C6240"/>', bevel=False, outline=True, origami_grad=True),
                paper_shape('<polygon points="14,22 44,18 44,24 14,28" fill="#785234"/>', bevel=False, outline=True, origami_grad=True),
                '  <line x1="38" y1="22" x2="39" y2="30" stroke="#4D3624" stroke-width="1.8"/>',
                paper_shape('<polygon points="32,30 46,30 49,43 45,54 33,54 29,43" fill="#FFD980"/>', bevel=False, outline=True, origami_grad=False),
                '  <ellipse cx="39" cy="42" rx="6.8" ry="8.5" fill="#FFFDF0"/>',
                '  <line x1="31" y1="36" x2="47" y2="36" stroke="#C98A3A" stroke-width="1.1"/>',
                '  <line x1="30" y1="43" x2="48" y2="43" stroke="#C98A3A" stroke-width="1.1"/>',
                '  <line x1="32" y1="49" x2="46" y2="49" stroke="#C98A3A" stroke-width="1.1"/>',
                '  <rect x="34" y="28" width="10" height="3.2" rx="1" fill="#593B25"/>',
                '  <rect x="35" y="53" width="8" height="3" rx="1" fill="#593B25"/>',
            ])),
        ],
        "light_crystal_beacon": [
            write_svg("terrain/light_crystal_beacon_0.svg", 48, 86, "\n".join([
                paper_shape('<polygon points="14,82 34,82 30,44 18,44" fill="#6E8291"/>', bevel=False, outline=True, origami_grad=True),
                paper_shape('<rect x="11" y="76" width="26" height="8" rx="2" fill="#586A78"/>', bevel=False, outline=True, origami_grad=True),
                paper_shape('<polygon points="24,8 37,26 30,46 18,46 11,26" fill="#9AEBF7"/>', bevel=False, outline=True, origami_grad=False),
                '  <polygon points="24,13 31,26 24,42 17,26" fill="#ECFDFF"/>',
            ])),
            write_svg("terrain/light_crystal_beacon_1.svg", 48, 86, "\n".join([
                paper_shape('<polygon points="14,82 34,82 30,44 18,44" fill="#6E8291"/>', bevel=False, outline=True, origami_grad=True),
                paper_shape('<rect x="11" y="76" width="26" height="8" rx="2" fill="#586A78"/>', bevel=False, outline=True, origami_grad=True),
                paper_shape('<polygon points="24,7 38,26 30,46 18,46 10,26" fill="#B6F4FC"/>', bevel=False, outline=True, origami_grad=False),
                '  <polygon points="24,11 32,26 24,43 16,26" fill="#FFFFFF"/>',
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
