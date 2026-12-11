# Scraps

A 2D browser-based, turn-based paper-cutout artillery game built with **Phaser 4**.

## Features
- **Modular SVG/PNG Paper-Cutout Asset System**: All 10 Scrap species, accessories, terrain props (boulders, trees, bushes, mushrooms, swaying wildflowers, buried fossils), animated sun, hanging clouds, marine life (fish, dolphins, sharks), and FX load from modular `.svg`/`.png` assets declared in `assets/manifest.json` with subtle cardstock paper-grain overlay.
- **Articulated Multi-Component Scraps & Frame Animations**: Each Scrap is composed at runtime from modular body, head, legs, tail, accessories, and multi-frame animated face components — supporting natural idle blinking, shooting expressions, airborne shock, a 3-frame animated hurt reaction on impact, articulated leg strides, splayed-leg tumble flailing, slope alignment, and animated accessories (spinning propeller cap, fluttering scarf/cape, flapping origami wings).
- **10 Playable Animal Scraps**: Capybara, Giraffe, Dog, Cat, Orangutan, Sloth, Zebra, Armadillo, Fox, and Bear — each with a 5-weapon arsenal (shared Paper Rocket & Origami Grenade + 3 unique species weapons).
- **Scrap Wardrobe, Debug View & Multi-Team Manager**: Create and save multiple Human or Computer teams (Easy / Medium / Hard AI), pick any 4 of the 10 animals per team, customize each Scrap with hats, torso outfits (vests, overalls, sailor stripes, hoodies, tutus, explorer belts), scarves/capes/bowties, and extra accessories — or inspect all 10 animated species side-by-side from the Title Screen's **Scrap Debug View**.
- **Career Statistics**: Tracks persistent per-team wins, losses, total eliminations, drowning kills, career damage, and kills by weapon.
- **Destructible Random Landscapes**: Procedurally generated islands, valleys, arches, and floating ledges across Meadow, Autumn, and Alpine dioramas.

## Running Locally
```bash
python3 serve.py
```
Then open `http://127.0.0.1:8080/` in your browser.

## Project Architecture
- `assets/manifest.json` & `assets/svg/` — Modular SVG paper-cutout assets (10 Scrap species parts + multi-frame faces, team-colored accessories, sun, clouds, terrain props, multi-frame swimming marine life, and FX). Drop-in compatible with `.png` replacements via `assets/manifest.json`.
- `tools/build_svg_assets.py` — Generator script that builds all modular SVG assets and `assets/manifest.json`.
- `src/art/` — Modular SVG/PNG loader & `ModularFrameAnimator` (`modularAssetLoader.js`), articulated multi-part `ScrapRig` (`scrapRig.js`), live preview compositor (`scrapRenderer.js`), accessory catalog (`accessories.js`), weapon art (`weaponArt.js`), backdrop (`envArt.js`), and cardboard terrain renderer (`terrainArt.js`).
- `src/game/` — Functional gameplay systems (destructible terrain solidity & collision physics, Scrap movement/slopes/knockback, ballistic & special weapons, 3-level AI solver, marine life swimming AI, persistent team & statistics store, turn-based Phaser 4 scene).
- `src/audio/` — Procedural Web Audio craft SFX (`sfx.js`) and species-specific cartoon animal formant voice synthesizer (`scrapVoices.js`) covering all 10 animals across 10 actions & reactions.
- `src/ui/` — Tactile paper-craft HUD, Team & Scrap Wardrobe customizer, pause menu, and career stats scrapbook.
