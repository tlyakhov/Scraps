'use strict';

import { getWeaponsForSpecies } from './constants.js';

export const TRAINING_CONFIG = Object.freeze({
  DUMMY_RESPAWN_DELAY_MS: 1450,
  PLAYER_RESPAWN_DELAY_MS: 900,
  INTRO_DURATION_SEC: 0.45,
  SETTLE_DURATION_SEC: 0.45,
  DUMMY_DEFAULT_HP: 100,
  DUMMY_TEAM_ID: 'teamB',
  PLAYER_TEAM_ID: 'teamA',
});

export const TRAINING_CATEGORIES = Object.freeze([
  { id: 'all', label: 'All Drills (17)' },
  { id: 'core', label: 'Core Arsenal' },
  { id: 'utility', label: 'Utility Tools' },
  { id: 'special', label: 'Species Specials' },
]);

/**
 * Hand-crafted single-Scrap + Target Dummy training scenarios covering every
 * core weapon, utility tool, and species special mechanic with infinite ammo
 * and easily traversable landscapes.
 */
export const TRAINING_SCENARIOS = [
  // ---- CORE ARSENAL ----
  {
    id: 'drill_rocket',
    category: 'core',
    title: 'Paper Rocket',
    subtitle: 'Wind-driven artillery fundamentals',
    weaponId: 'rocket',
    species: 'capybara',
    characterName: 'Biscuit',
    themeId: 'meadow',
    biomeMix: 'meadow_classic',
    layout: 'training_range',
    seed: 1101,
    wind: 80,
    dayPhase: 0.16,
    player: { x: 1140, facing: 1 },
    dummy: { species: 'bear', name: 'Target Dummy', x: 1620, facing: -1, hp: 100 },
    guide: {
      howToUse:
        'Aim with ↑/↓ (or W/S), hold Space to build power along the dotted gauge, and release Space to fire.',
      aimingTips:
        'Notice the pinwheel wind indicator at top-center (+8 →)! Rockets are strongly pushed by wind. Aim higher into a headwind or use less power with a tailwind.',
      whenToUse:
        'Your infinite-ammo workhorse for direct hits, blasting craters beneath enemies, or launching foes off ledges at medium-to-long range.',
      alsoCovers: 'Shared by all 10 Scrap species (Slot 1).',
    },
  },
  {
    id: 'drill_grenade',
    category: 'core',
    title: 'Origami Grenade',
    subtitle: 'Wind-proof arcs & banked bounces',
    weaponId: 'grenade',
    species: 'capybara',
    characterName: 'Biscuit',
    themeId: 'meadow',
    biomeMix: 'meadow_classic',
    layout: 'training_bunker',
    seed: 1102,
    wind: 110,
    dayPhase: 0.16,
    player: { x: 1160, facing: 1 },
    dummy: { species: 'fox', name: 'Target Dummy', x: 1640, facing: -1, hp: 100 },
    guide: {
      howToUse:
        'Aim with ↑/↓, hold Space to charge throw strength, and release. The grenade bounces off terrain and explodes after a 3-second fuse.',
      aimingTips:
        'Grenades completely ignore wind! Lob a high arc over the center hillock so it bounces once and settles right at the dummy’s feet before the fuse hits zero.',
      whenToUse:
        'Ideal during heavy wind, when enemies hide behind hills, or when you want to roll an explosive into a crater pocket.',
      alsoCovers: 'Shared by all 10 Scrap species (Slot 2).',
    },
  },

  // ---- UTILITY TOOLS ----
  {
    id: 'drill_shovel',
    category: 'utility',
    title: 'Paper Shovel',
    subtitle: 'Directional tunneling & foxholes',
    weaponId: 'shovel',
    species: 'bear',
    characterName: 'Barnaby',
    themeId: 'autumn',
    biomeMix: 'meadow_classic',
    layout: 'training_bunker',
    seed: 1201,
    wind: 0,
    dayPhase: 0.18,
    player: { x: 1320, facing: 1 },
    dummy: { species: 'cat', name: 'Target Dummy', x: 1640, facing: -1, hp: 100 },
    guide: {
      howToUse:
        'Aim straight ahead, diagonally down, or upward with ↑/↓, then hold Space to charge your tunnel length (watch the scoop rings extend!) and release to dig (ends turn after retreat).',
      aimingTips:
        'Walk right up to the earthen mound and dig horizontally through it to open a firing lane for your team, or angle downward to carve a protective foxhole.',
      whenToUse:
        'Use to escape deep craters, tunnel underneath enemy cover, or drop an enemy standing on a thin bridge into the water below.',
      alsoCovers: 'Shared Utility Tool for all Scraps (Slot 6 • Ends Turn).',
    },
  },
  {
    id: 'drill_grapple',
    category: 'utility',
    title: 'Grappling Hook',
    subtitle: 'Parabolic cliff climbing & high ground',
    weaponId: 'grappling_hook',
    species: 'kangaroo',
    characterName: 'Joey',
    themeId: 'coastal',
    biomeMix: 'meadow_classic',
    layout: 'training_cliff',
    seed: 1202,
    wind: 0,
    dayPhase: 0.16,
    player: { x: 1240, facing: 1 },
    dummy: { species: 'zebra', name: 'Target Dummy', x: 1620, facing: -1, hp: 100 },
    guide: {
      howToUse:
        'Aim upward toward the cliff lip with ↑/↓, hold Space to inspect the live parabolic dotted arc, and release to launch. Once it clinks onto rock, the spring rope reels you up and bounces cleanly off corners & overhangs! Press Space mid-swing to sling-launch early.',
      aimingTips:
        'Aim slightly above the cliff edge so the parabolic curve arcs over the rim and hooks the top surface. Grappling ignores wind and never deals landing fall damage.',
      whenToUse:
        'Use to claim high-ground firing angles for your next turn, escape low trenches near rising water, or reposition safely onto distant peaks.',
      alsoCovers: 'Shared Utility Tool for all Scraps (Slot 7 • Ends Turn).',
    },
  },
  {
    id: 'drill_barrier',
    category: 'utility',
    title: 'Wooden Barrier',
    subtitle: 'Constructible cover, roofs & ramps',
    weaponId: 'wood_barrier',
    species: 'capybara',
    characterName: 'Biscuit',
    themeId: 'meadow',
    biomeMix: 'meadow_classic',
    layout: 'training_range',
    seed: 1203,
    wind: 0,
    dayPhase: 0.16,
    player: { x: 1220, facing: 1 },
    dummy: { species: 'dog', name: 'Target Dummy', x: 1620, facing: -1, hp: 100 },
    guide: {
      howToUse:
        'Move your mouse inside the dashed build ring around your Scrap, rotate the timber plank with ↑/↓ (or W/S), and Left-Click (or press Space) to construct a solid wooden barrier!',
      aimingTips:
        'Rotate vertical (90°) for a rocket shield wall, horizontal (0°) for an overhead roof against airstrikes, or angled (~30°) for a walkable ramp. Red preview means too far or overlapping a Scrap.',
      whenToUse:
        'Build cover to protect your squad from incoming fire, plug a dangerous cliff drop-off so you cannot be knocked into water, or create a mid-air bridge for your team!',
      alsoCovers: 'Shared Utility Tool for all Scraps (Slot 8 • Ends Turn).',
    },
  },

  // ---- SPECIES SPECIALS ----
  {
    id: 'drill_cluster',
    category: 'special',
    title: 'Cluster Bombs',
    subtitle: 'Multi-bomblet area blanket (Yuzu Cluster)',
    weaponId: 'yuzu_cluster',
    species: 'capybara',
    characterName: 'Biscuit',
    themeId: 'meadow',
    biomeMix: 'meadow_classic',
    layout: 'training_range',
    seed: 1301,
    wind: 0,
    dayPhase: 0.16,
    player: { x: 1160, facing: 1 },
    dummy: { species: 'sloth', name: 'Target Dummy', x: 1560, facing: -1, hp: 100 },
    guide: {
      howToUse:
        'Hold Space and release to lob the bouncy cluster bomb. When its fuse expires, it splits into 4–5 mini-explosives that scatter across the area.',
      aimingTips:
        'Aim so the main shell comes to rest right beside or slightly above your target—tight detonation maximizes overlapping bomblet hits!',
      whenToUse:
        'Devastating against clustered enemies, wide flat ledges, or foes dug into shallow craters where bomblets rain right back in.',
      alsoCovers: 'Also covers: Honeycomb Cluster (Bear) & Pouch Poppers (Kangaroo).',
    },
  },
  {
    id: 'drill_geyser',
    category: 'special',
    title: 'Spring Geyser',
    subtitle: 'Skyward vertical knockback & drowning',
    weaponId: 'hot_spring',
    species: 'capybara',
    characterName: 'Biscuit',
    themeId: 'coastal',
    biomeMix: 'meadow_classic',
    layout: 'training_step',
    seed: 1302,
    wind: 0,
    dayPhase: 0.16,
    player: { x: 1200, facing: 1 },
    dummy: { species: 'armadillo', name: 'Target Dummy', x: 1520, facing: -1, hp: 100 },
    guide: {
      howToUse:
        'Hold Space and release to launch the geyser orb. On terrain impact, it erupts with a huge upward blast impulse.',
      aimingTips:
        'Land the orb just to the LEFT of the dummy (between you and the target) so the blast launches them both skyward and outward over the coastal cliff into the ocean!',
      whenToUse:
        'Best tool for instant-KO water knockoffs and triggering heavy fall damage—even against full-HP foes.',
      alsoCovers: 'Also covers: Timber Spring Geyser (Bear).',
    },
  },
  {
    id: 'drill_mortar',
    category: 'special',
    title: 'Heavy Mortar',
    subtitle: 'Maximum damage & deep cratering',
    weaponId: 'melon_mortar',
    species: 'capybara',
    characterName: 'Biscuit',
    themeId: 'autumn',
    biomeMix: 'meadow_classic',
    layout: 'training_range',
    seed: 1303,
    wind: 25,
    dayPhase: 0.18,
    player: { x: 1180, facing: 1 },
    dummy: { species: 'bear', name: 'Target Dummy', x: 1540, facing: -1, hp: 100 },
    guide: {
      howToUse:
        'Aim steep upward with ↑/↓, hold Space to charge, and release to drop a massive heavy shell.',
      aimingTips:
        'Heavy mortars have extra gravity (1.2x–1.25x) and barely budge in wind. Use a 45°–60° angle and generous charge power to reach medium range.',
      whenToUse:
        'Use for huge single-target burst damage (58–62 dmg) or to shatter thin rock bridges and wooden barriers in one shot.',
      alsoCovers: 'Also covers: Giant Pinecone Mortar (Bear), Canopy Mortar (Sloth) & Burrow Mortar (Armadillo).',
    },
  },
  {
    id: 'drill_dart',
    category: 'special',
    title: 'Precision Sniper Dart',
    subtitle: 'High-speed, flat-trajectory 2-shot burst',
    weaponId: 'acacia_dart',
    species: 'giraffe',
    characterName: 'Noodle',
    themeId: 'meadow',
    biomeMix: 'meadow_classic',
    layout: 'training_range',
    seed: 1304,
    wind: 0,
    dayPhase: 0.16,
    player: { x: 1140, facing: 1 },
    dummy: { species: 'cat', name: 'Target Dummy', x: 1620, facing: -1, hp: 100 },
    guide: {
      howToUse:
        'Line up the crosshair directly on your target with ↑/↓ and tap Space—no power charge needed! You automatically get 2 rapid shots per turn.',
      aimingTips:
        'Darts fly nearly straight with very low gravity (0.1x). Aim just a hair above long-distance targets and use your first shot to dial in the second!',
      whenToUse:
        'Pinpoint finishing blows, sniping through narrow gaps, or nudging a Scrap right off a narrow perch.',
      alsoCovers: 'Also covers: Acorn Sniper Rifle (Fox).',
    },
  },
  {
    id: 'drill_airstrike',
    category: 'special',
    title: 'Paper-Plane Airstrike',
    subtitle: 'Top-down carpet bomb over any cover',
    weaponId: 'canopy_airstrike',
    species: 'giraffe',
    characterName: 'Noodle',
    themeId: 'meadow',
    biomeMix: 'meadow_classic',
    layout: 'training_bunker',
    seed: 1305,
    wind: 0,
    dayPhase: 0.16,
    player: { x: 1160, facing: 1 },
    dummy: { species: 'kangaroo', name: 'Target Dummy', x: 1640, facing: -1, hp: 100 },
    guide: {
      howToUse:
        'Move your mouse reticle directly over the target on the battlefield and Left-Click (or press Space) to call in a folded paper airplane dropping 5 bombs!',
      aimingTips:
        'The plane flies from your Scrap’s side toward the target, spreading bombs across ~180px. Click slightly upwind if wind is strong.',
      whenToUse:
        'Unbeatable when an enemy is hidden behind tall hills or wooden walls—just avoid using it on targets tucked underneath solid cave roofs.',
      alsoCovers: 'Also covers: Savanna Airstrike (Zebra).',
    },
  },
  {
    id: 'drill_melee',
    category: 'special',
    title: 'Close-Range Melee Slam',
    subtitle: 'Instant knockback shove with zero self-damage',
    weaponId: 'neck_whip',
    species: 'giraffe',
    characterName: 'Noodle',
    themeId: 'coastal',
    biomeMix: 'meadow_classic',
    layout: 'training_step',
    seed: 1306,
    wind: 0,
    dayPhase: 0.16,
    player: { x: 1440, facing: 1 },
    dummy: { species: 'fox', name: 'Target Dummy', x: 1525, facing: -1, hp: 100 },
    guide: {
      howToUse:
        'Walk right up beside the dummy using →/D, aim slightly upward with ↑/↓, and tap Space for an instant high-knockback whack!',
      aimingTips:
        'Melee has a ~70px reach and launches enemies along your aim angle plus strong upward lift. Pair it with the Grappling Hook to close distance fast!',
      whenToUse:
        'Safest close-quarters finisher—zero risk of blowing yourself up, and an effortless way to bat cliffside enemies straight into the water.',
      alsoCovers: 'Also covers: Boxing Uppercut (Kangaroo) & Hoof Kick (Zebra).',
    },
  },
  {
    id: 'drill_boomerang',
    category: 'special',
    title: 'Boomerang Curve',
    subtitle: 'Reversing arc that loops around cover',
    weaponId: 'boomerang_bone',
    species: 'dog',
    characterName: 'Waffles',
    themeId: 'autumn',
    biomeMix: 'meadow_classic',
    layout: 'training_bunker',
    seed: 1307,
    wind: 0,
    dayPhase: 0.16,
    player: { x: 1180, facing: 1 },
    dummy: { species: 'sloth', name: 'Target Dummy', x: 1640, facing: -1, hp: 100 },
    guide: {
      howToUse:
        'Aim high over the center hill with ↑/↓, hold Space to charge, and release. The boomerang slows down mid-flight and curves back toward your side!',
      aimingTips:
        'Throw slightly PAST the target with extra charge—as it decelerates and reverses horizontally, it drops right behind cover onto the target’s back.',
      whenToUse:
        'Great for striking foes tucked tightly behind overhangs, vertical walls, or wooden barriers where straight shots cannot reach.',
      alsoCovers: 'Also covers: Outback Boomerang (Kangaroo) & Autumn Leaf Boomerang (Fox).',
    },
  },
  {
    id: 'drill_walker',
    category: 'special',
    title: 'Scampering Walker',
    subtitle: 'Terrain-hopping autonomous runner',
    weaponId: 'zoomie_pup',
    species: 'dog',
    characterName: 'Waffles',
    themeId: 'meadow',
    biomeMix: 'meadow_classic',
    layout: 'training_range',
    seed: 1308,
    wind: 0,
    dayPhase: 0.16,
    player: { x: 1180, facing: 1 },
    dummy: { species: 'capybara', name: 'Target Dummy', x: 1580, facing: -1, hp: 100 },
    guide: {
      howToUse:
        'Face toward your target and tap Space to release the scampering runner! It hops across hills automatically, explodes on contact—or press Space again to detonate early.',
      aimingTips:
        'Walkers bounce off steep vertical walls and reverse direction, so watch out for cliffs between you and your target (or clear a path with the Shovel first!).',
      whenToUse:
        'Fantastic on rolling terrain or when you want a huge 55-damage blast without guessing wind or arc power.',
      alsoCovers: 'Also covers: Stampede Runner (Zebra).',
    },
  },
  {
    id: 'drill_mine',
    category: 'special',
    title: 'Proximity Mine',
    subtitle: 'Area-denial trap with short fuse',
    weaponId: 'squeaky_mine',
    species: 'dog',
    characterName: 'Waffles',
    themeId: 'meadow',
    biomeMix: 'meadow_classic',
    layout: 'training_range',
    seed: 1309,
    wind: 0,
    dayPhase: 0.16,
    player: { x: 1460, facing: 1 },
    dummy: { species: 'bear', name: 'Target Dummy', x: 1545, facing: -1, hp: 100 },
    guide: {
      howToUse:
        'Walk close to the target and tap Space to toss a proximity mine right at your feet, then immediately walk away during your retreat!',
      aimingTips:
        'Mines arm right as your retreat window ends (3 seconds by default) and blink rapidly whenever any Scrap is within trigger range—then detonate 1.25 seconds later.',
      whenToUse:
        'Drop next to trapped enemies, guard narrow ledges/bridges, or plant beside your cover to punish melee rushers.',
      alsoCovers: 'Also covers: Moss Proximity Mine (Sloth).',
    },
  },
  {
    id: 'drill_ricochet',
    category: 'special',
    title: 'Bouncy Ricochet Bomb',
    subtitle: 'High-bounce 5-second bank shots',
    weaponId: 'yarn_bomb',
    species: 'cat',
    characterName: 'Mochi',
    themeId: 'autumn',
    biomeMix: 'meadow_classic',
    layout: 'training_bunker',
    seed: 1310,
    wind: 0,
    dayPhase: 0.16,
    player: { x: 1160, facing: 1 },
    dummy: { species: 'dog', name: 'Target Dummy', x: 1640, facing: -1, hp: 100 },
    guide: {
      howToUse:
        'Aim with ↑/↓, hold Space to charge, and release. With super-high elasticity (0.76+ bounce) and a long 5-second fuse, it ricochets repeatedly off slopes!',
      aimingTips:
        'Try banking it off the front slope of the hill or bouncing it at a shallow angle across flat ground to skip right up to the dummy.',
      whenToUse:
        'Perfect for trick shots into caves, bouncing around wooden barriers, or rolling down long valleys.',
      alsoCovers: 'Also covers: Moss Boulder (Sloth) & Shell Ricochet (Armadillo).',
    },
  },
  {
    id: 'drill_spread',
    category: 'special',
    title: 'Triple Spread Fan',
    subtitle: 'Instant 3-blade shotgun fan',
    weaponId: 'triple_claw',
    species: 'cat',
    characterName: 'Mochi',
    themeId: 'meadow',
    biomeMix: 'meadow_classic',
    layout: 'training_range',
    seed: 1311,
    wind: 0,
    dayPhase: 0.16,
    player: { x: 1260, facing: 1 },
    dummy: { species: 'giraffe', name: 'Target Dummy', x: 1520, facing: -1, hp: 100 },
    guide: {
      howToUse:
        'Point directly at the target with ↑/↓ and tap Space to fire 3 razor-sharp paper blades in a tight fan—instant fire with zero charge time!',
      aimingTips:
        'Get to short-to-medium range so all 3 blades converge on the same target (up to 66 total damage!). At long range, the fan widens to catch multiple foes.',
      whenToUse:
        'Shreds nearby enemies, clears thin terrain lips, or guarantees a hit on low-HP targets without worrying about bounce timing.',
      alsoCovers: 'Also covers: Scute Fan Burst (Armadillo).',
    },
  },
  {
    id: 'drill_napalm',
    category: 'special',
    title: 'Spark & Napalm Jar',
    subtitle: 'Shattering fiery blanket of paper embers',
    weaponId: 'catnip_napalm',
    species: 'cat',
    characterName: 'Mochi',
    themeId: 'autumn',
    biomeMix: 'meadow_classic',
    layout: 'training_range',
    seed: 1312,
    wind: 40,
    dayPhase: 0.16,
    player: { x: 1180, facing: 1 },
    dummy: { species: 'zebra', name: 'Target Dummy', x: 1560, facing: -1, hp: 100 },
    guide: {
      howToUse:
        'Aim high with ↑/↓, hold Space to charge, and release. On impact, the jar bursts into 9–11 bouncing fiery sparks that ignite the hillside!',
      aimingTips:
        'Watch the wind—both the jar and its drifting sparks ride the breeze! Aim slightly upwind of the dummy so the burning cascade washes right across them.',
      whenToUse:
        'Amazing for blanketing slopes, carving jagged trenches, and punishing multiple enemies perched on the same hillside.',
      alsoCovers: 'Also covers: Ember Lantern Jar (Fox).',
    },
  },
];

export function getTrainingScenarioById(id) {
  return TRAINING_SCENARIOS.find((s) => s.id === id) || TRAINING_SCENARIOS[0];
}

export function resolveTrainingWeaponIndex(scenario) {
  const weapons = getWeaponsForSpecies(scenario?.species || 'capybara');
  const idx = weapons.findIndex((w) => w.id === scenario?.weaponId);
  return idx >= 0 ? idx : 0;
}
