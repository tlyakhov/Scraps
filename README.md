# Scraps

A 2D browser-based, turn-based paper-cutout artillery game built with **Phaser 4**.

## Features
- **Handcrafted Paper-Cutout Art Style**: Procedurally generated cardstock grain, layered diorama drop shadows, non-overlapping cardboard boulders, corrugated peek-through patches, buried fossils, scalloped paper ocean waves, and decorative fish/dolphins/sharks.
- **10 Playable Animal Scraps**: Capybara, Giraffe, Dog, Cat, Orangutan, Sloth, Zebra, Armadillo, Fox, and Bear — each with 5-pose animations (idle, walk, jump, splayed-leg tumble, shoot), slope alignment, and a 5-weapon arsenal (shared Paper Rocket & Origami Grenade + 3 unique species weapons).
- **Scrap Wardrobe & Multi-Team Manager**: Create and save multiple Human or Computer teams (Easy / Medium / Hard AI), pick any 4 of the 10 animals per team, and customize each Scrap with hats, sunglasses/eyewear, scarves/capes/bowties, and extra accessories with a live preview.
- **Career Statistics**: Tracks persistent per-team wins, losses, total eliminations, drowning kills, career damage, and kills by weapon.
- **Destructible Random Landscapes**: Procedurally generated islands, valleys, arches, and floating ledges across Meadow, Autumn, and Alpine dioramas.

## Running Locally
```bash
python3 serve.py
```
Then open `http://127.0.0.1:8080/` in your browser.

## Project Architecture
- `src/art/` — Procedural paper-cutout art generators (primitives, 10 animal species, accessories, held/projectile weapons, environment backdrop, cardboard terrain renderer, live Scrap compositor).
- `src/game/` — Functional gameplay systems (destructible terrain solidity & collision physics, Scrap movement/slopes/knockback, ballistic & special weapons, 3-level AI solver, persistent team & statistics store, turn-based Phaser 4 scene).
- `src/audio/` — Procedural Web Audio craft SFX synthesizer.
- `src/ui/` — Tactile paper-craft HUD, Team & Scrap Wardrobe customizer, pause menu, and career stats scrapbook.
