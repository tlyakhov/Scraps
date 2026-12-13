<p align="center">
  <img src="assets/logo.svg" alt="Scraps Logo" width="112" height="112" />
</p>

# Scraps

A 2D browser-based, turn-based paper-cutout artillery game built with **Phaser 4**.

## Major Features

### Playable Scraps & Arsenal
- **10 Playable Animal Scraps**: Capybara, Giraffe, Dog, Cat, Kangaroo, Sloth, Zebra, Armadillo, Fox, and Bear — styled as folded-paper craft characters with distinct bipedal and quadruped postures.
- **9-Weapon Arsenal per Scrap**:
  - **Shared Weapons**: Paper Rocket (fired from a cardboard launcher), Origami Grenade, and Paper Slingshot (wind-proof, infinite-range double-shot).
  - **Species Specials**: 3 unique weapons per species spanning cluster bombs, napalm jars, boomerangs, sniper darts, spread fans, geysers, proximity mines, walking bombs, melee slams, and paper-airplane airstrikes.
  - **Utility Tools**: Chargeable Paper Shovel (tunneling), spring-physics Grappling Hook (long-range corner-bouncing climbing), and Wooden Barrier (constructible cover, roofs, and bridges).
- **Team Manager & Scrap Wardrobe**: Create and save custom Human or CPU squads, customize each Scrap with hats, outfits, neckwear, and extras, and track persistent career statistics per team.

### Game Modes
- **Standard Deathmatch**: Supports 2 to 4 participating teams with configurable Scrap counts per team, diorama selection, and Human or AI vs AI matchups.
- **Full-Custom Game Mode**: Configure map size, terrain/water/sky proportions, terrain archetypes, surface biome mixes, per-team health/damage/spread, turn and retreat timers, wind, gravity, knockback, crater size, fall damage, agility, ammo rules, day/night speed, Sudden Death rising water, and AI vs AI showcases.
- **Custom Level Editor**: Sculpt destructible landscapes with biome brushes, platforms, boulders, lights, and scenery; save, load, and play custom levels inside Full-Custom Mode.
- **Training Mode**: Guided single-Scrap drills with target dummies, infinite ammo, and in-game tactical tips covering core weapons, utility tools, and species specials.
- **AI vs AI Spectator Mode**: Set any Standard or Custom match to all-CPU with live spectator speed controls (`1×`, `2×`, `4×`) to demonstrate game mechanics.

### Destructible World, Biomes & Atmosphere
- **Wave Function Collapse Destructible Landscapes**: Generates material-aware continuous terrain, multi-island archipelagos, floating sky platforms, and Swiss-cheese caverns (rectangular concrete/brick, rolling dirt/grass hills, crystalline glass spires, and WFC-placed lights) with a bedrock layer above the ocean across Meadow, Autumn, and Alpine dioramas.
- **Multi-Biome Surfaces**: Mixes grass, dirt, snow/ice, concrete, brick, high grass, shallow water, and translucent glass on the same map — each modifying movement traction, slipperiness, crater depth, and splash damage.
- **Dynamic Day/Night Cycle & Lighting**: Continuous time-of-day progression with sun shadows and paper-craft terrain lights (streetlamps, tiki torches, lanterns, crystal beacons) that extinguish during daytime and illuminate the diorama at night.
- **Living Diorama Wildlife**: Transparent layered ocean water with swimming marine life (fish, dolphins, sharks) and flocking sky birds that circle, fly behind mountains, and perch on scenery.

### Custom 2D Physics & Combat Mechanics
- **Decoupled 2D Physics Engine**: Fixed-timestep rigid body simulation with continuous collision detection, stacking, friction, biome-scaled bouncing/slipping, and destructible SDF terrain.
- **Ragdolls, Falling & Shattering**: Scraps lose footing on sheer cliffs, convert into articulated physics ragdolls on hard falls or knockback collisions, recover cleanly, and break apart into colliding paper debris pieces that fade to grey upon defeat.
- **Turn Rules & Action Replay**: Taking damage (including fall damage or close-range self-splash) ends the active turn with a clear notice, and winning turns automatically play back a highlight **Action Replay** with speed controls before showing post-match stats and a one-click replay option.

### Audio, Progression & Settings
- **Procedural Lo-Fi Music & Craft Audio**: 8 multi-section lo-fi hip-hop themes that adapt subtly to match tension, big hits, and low-health showdowns, paired with procedural sound effects and animal formant voices.
- **Trophies & Achievements**: 20 global achievements across 5 paper-themed difficulty tiers, with live encore celebration toasts for higher-tier feats.
- **Settings & Background Loading**: Dedicated Settings menu (accessible from the Title and Pause menus) for graphics presets, shaders, ambient wildlife/confetti toggles, and independent SFX and Music enable/volume controls, backed by off-thread startup asset loading with a progress screen.

### Debug & Testing Workflows
- **Test Cases & Saved Battlefield States**: Build, snapshot from live matches, save, and reload custom terrain, wind, crater, and Scrap layouts to inspect specific physics or weapon interactions.
- **Headless Max-Speed AI Simulator**: Run multi-match AI vs AI sweeps with zero rendering directly from the Debug Lab UI or CLI to measure throughput, weapon variety, win rates, and behavioral anomalies.
- **Performance Profiler & Scrap Showcase**: Live in-game game-loop profiler (`F3`) and side-by-side Scrap Debug Showcase.

## Running Locally & on LAN
```bash
python3 serve.py
```
Then open `http://127.0.0.1:8080/` locally, or `http://<your-lan-ip>:8080/` from another device on the same network (printed automatically on startup). Optional arguments: `python3 serve.py [port] [host]`.

## Running Automated Tests
Using macOS JavaScriptCore (`jsc`):
```bash
# Run all categorized unit & AI integration test suites
/System/Library/Frameworks/JavaScriptCore.framework/Versions/Current/Helpers/jsc -m tests/runAll.mjs

# Run standalone max-speed headless AI self-play diagnostics
/System/Library/Frameworks/JavaScriptCore.framework/Versions/Current/Helpers/jsc -m tests/runAiSim.mjs

# Run legacy physics engine test suite
/System/Library/Frameworks/JavaScriptCore.framework/Versions/Current/Helpers/jsc -m tests/physics.test.mjs
```

## Project Layout
- `assets/` — Modular paper-cutout SVG assets (`assets/svg/`) and `assets/manifest.json`.
- `src/art/` — Background-loaded asset pipeline, Scrap rigs, accessories, weapon art, terrain rendering, lighting, and visual effects.
- `src/physics/` — Custom 2D rigid body, narrowphase/broadphase, joint, ragdoll, fixed-timestep, and character controller engine.
- `src/game/` — Core match rules, destructible terrain physics, weapons, AI controller, headless battle simulator, replays, trophies, training drills, level/test-case stores, and Phaser scene.
- `src/audio/` — Procedural lo-fi music engine, adaptive mood system, sound effects, and Scrap voices.
- `src/ui/` — Modular HUD and submenu controllers (Deathmatch, Full-Custom, Level Editor, Training, Trophies, Settings, Test Cases, AI Fast Sim, Action Replay, and Performance Overlay).
- `tests/` — Categorized unit tests, AI self-play integration tests, and CLI diagnostic runner.
