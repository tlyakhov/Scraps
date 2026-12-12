'use strict';

/**
 * Multi-Biome Surface Catalog & Gameplay Physics Modifiers for Scraps.
 *
 * Each map mixes 2-4 distinct surface biomes seamlessly across the landscape:
 *  - grass         : Balanced traction & classic paper meadow
 *  - dirt          : Raw soft earth — deeper craters (+32%), dampened grenade bounces
 *  - high_grass    : Thick tall brush — slower walking (-28%), cushions splash damage (-20%)
 *  - shallow_water : Sparkling ankle-deep pools — heavy wading (-36% speed), absorbs splash (-25%)
 *  - snow_ice      : Alpine snow & glazed ice — very slippery low-friction glide, +25% bounce & knockback
 *  - concrete      : Reinforced concrete slab — blast-resistant (-48% crater), bouncy (+30%), quick footing
 *  - brick         : Craft masonry brick — sturdy (-32% crater), shrapnel boosts splash (+12%)
 *  - glass         : Translucent prismatic glass (WebGL shader!) — slick slide, +30% shatter splash, +48% crater
 */
export const BIOME_DEFINITIONS = {
  grass: {
    id: 'grass',
    label: 'Lush Grass',
    shortLabel: 'Grass',
    icon: '🌿',
    moveSpeedMult: 1.0,
    jumpMult: 1.0,
    friction: 0.92,
    splashDmgMult: 1.0,
    craterMult: 1.0,
    bounceMult: 1.0,
    knockbackMult: 1.0,
    effectHint: 'Balanced traction & standard blasts',
    badgeBg: '#E6F2DF',
    badgeColor: '#3B6332',
    confettiColors: ['#76A465', '#B7855E', '#F7F1E3'],
  },
  dirt: {
    id: 'dirt',
    label: 'Bare Dirt',
    shortLabel: 'Dirt',
    icon: '🪨',
    moveSpeedMult: 0.94,
    jumpMult: 0.96,
    friction: 0.95,
    splashDmgMult: 1.0,
    craterMult: 1.32,
    bounceMult: 0.72,
    knockbackMult: 0.92,
    effectHint: 'Soft earth: +32% craters, soft bounces',
    badgeBg: '#EFE2D3',
    badgeColor: '#6B482C',
    confettiColors: ['#A97954', '#7C5336', '#DFCBB2'],
  },
  high_grass: {
    id: 'high_grass',
    label: 'High Grass',
    shortLabel: 'Tall Grass',
    icon: '🌾',
    moveSpeedMult: 0.72,
    jumpMult: 0.92,
    friction: 0.96,
    splashDmgMult: 0.80,
    craterMult: 1.0,
    bounceMult: 0.65,
    knockbackMult: 0.85,
    effectHint: 'Thick brush: -28% speed, -20% splash dmg',
    badgeBg: '#DCECD4',
    badgeColor: '#2B5628',
    confettiColors: ['#5C8D4F', '#86B36D', '#E8DCAB'],
  },
  shallow_water: {
    id: 'shallow_water',
    label: 'Shallow Water',
    shortLabel: 'Shallows',
    icon: '💧',
    moveSpeedMult: 0.64,
    jumpMult: 0.84,
    friction: 0.94,
    splashDmgMult: 0.75,
    craterMult: 0.85,
    bounceMult: 0.55,
    knockbackMult: 0.90,
    effectHint: 'Wading pool: -36% speed, -25% splash dmg',
    badgeBg: '#D9EEF5',
    badgeColor: '#1E5B74',
    confettiColors: ['#69B3C9', '#A8DCEB', '#F4FBFE'],
  },
  snow_ice: {
    id: 'snow_ice',
    label: 'Snow & Ice',
    shortLabel: 'Snow / Ice',
    icon: '❄️',
    moveSpeedMult: 1.12,
    jumpMult: 1.0,
    friction: 0.14,
    splashDmgMult: 1.0,
    craterMult: 1.05,
    bounceMult: 1.25,
    knockbackMult: 1.25,
    effectHint: 'Slippery ice: slides, +25% knockback & bounce',
    badgeBg: '#E3F3FC',
    badgeColor: '#225978',
    confettiColors: ['#EBF7FE', '#9CD4EC', '#FFFFFF'],
  },
  concrete: {
    id: 'concrete',
    label: 'Concrete',
    shortLabel: 'Concrete',
    icon: '🏗️',
    moveSpeedMult: 1.08,
    jumpMult: 1.06,
    friction: 0.90,
    splashDmgMult: 0.88,
    craterMult: 0.52,
    bounceMult: 1.30,
    knockbackMult: 1.10,
    effectHint: 'Tough slab: -48% craters, +30% bounce',
    badgeBg: '#E5E8EC',
    badgeColor: '#454F59',
    confettiColors: ['#959DA6', '#C2C8CE', '#6A727B'],
  },
  brick: {
    id: 'brick',
    label: 'Brick Masonry',
    shortLabel: 'Brick',
    icon: '🧱',
    moveSpeedMult: 1.04,
    jumpMult: 1.03,
    friction: 0.92,
    splashDmgMult: 1.12,
    craterMult: 0.68,
    bounceMult: 1.18,
    knockbackMult: 1.05,
    effectHint: 'Brick wall: -32% craters, +12% shrapnel dmg',
    badgeBg: '#F4DFD8',
    badgeColor: '#7D3525',
    confettiColors: ['#BD5D46', '#984330', '#E8DAC6'],
  },
  glass: {
    id: 'glass',
    label: 'Prismatic Glass',
    shortLabel: 'Glass',
    icon: '💎',
    moveSpeedMult: 1.06,
    jumpMult: 1.0,
    friction: 0.28,
    splashDmgMult: 1.30,
    craterMult: 1.48,
    bounceMult: 1.22,
    knockbackMult: 1.15,
    effectHint: 'Fragile glass: slick, +30% shatter dmg, +48% crater',
    badgeBg: '#DCF7FA',
    badgeColor: '#16687A',
    confettiColors: ['#B4EEFA', '#FFFFFF', '#E9C4F8', '#9BF5DE'],
  },
};

export const ALL_BIOME_IDS = [
  'grass',
  'dirt',
  'high_grass',
  'shallow_water',
  'snow_ice',
  'concrete',
  'brick',
  'glass',
];

export const BIOME_MIX_OPTIONS = [
  { id: 'mixed', label: 'Mixed Biomes (Auto Blend)' },
  { id: 'wild_mix', label: 'Wild Collage (All Biomes + Glass)' },
  { id: 'alpine_ice', label: 'Alpine Snow, Ice & Glass' },
  { id: 'urban_masonry', label: 'Concrete, Brick & Glass' },
  { id: 'wetlands', label: 'Grass, High Grass & Shallow Water' },
  { id: 'classic_single', label: 'Classic Single Biome (Grass)' },
  { id: 'glass_palace', label: 'Prismatic Glass Sanctuary' },
];

export function getBiomeDef(biomeId) {
  return BIOME_DEFINITIONS[biomeId] || BIOME_DEFINITIONS.grass;
}

/**
 * Selects a harmonious, visually exciting palette of 3-4 biomes for a map
 * based on the chosen diorama theme (`meadow`, `autumn`, `coastal`/alpine) and biomeMix mode.
 */
export function pickBiomePaletteForMap(themeId, biomeMix = 'mixed', rng = Math.random) {
  const isAlpine = themeId === 'coastal' || themeId === 'alpine';

  if (biomeMix === 'classic_single') {
    return isAlpine ? ['snow_ice', 'grass'] : ['grass'];
  }
  if (biomeMix === 'glass_palace') {
    return isAlpine ? ['glass', 'snow_ice', 'concrete'] : ['glass', 'concrete', 'brick'];
  }
  if (biomeMix === 'alpine_ice') {
    return ['snow_ice', 'glass', 'dirt', 'concrete'];
  }
  if (biomeMix === 'urban_masonry') {
    return ['concrete', 'brick', 'glass', 'dirt'];
  }
  if (biomeMix === 'wetlands') {
    return ['grass', 'high_grass', 'shallow_water', 'dirt'];
  }
  if (biomeMix === 'wild_mix') {
    const base = isAlpine
      ? ['snow_ice', 'glass', 'brick', 'concrete', 'dirt', 'grass']
      : ['grass', 'high_grass', 'shallow_water', 'brick', 'concrete', 'glass', 'dirt'];
    // Pick 4-5 distinct biomes guaranteeing glass is present!
    const others = base.filter((b) => b !== 'glass').sort(() => rng() - 0.5);
    return ['glass', ...others.slice(0, 3 + Math.floor(rng() * 2))].sort(() => rng() - 0.5);
  }

  // Default 'mixed': Rich natural diorama blend + crafted specialty section (always 3-4 distinct biomes!)
  if (isAlpine) {
    // Alpine always highlights snow/ice plus a crisp mix of glass, concrete/brick, or dirt/grass!
    const specialty = ['glass', 'concrete', 'brick'][Math.floor(rng() * 3)];
    const natural = ['dirt', 'grass', 'high_grass'][Math.floor(rng() * 3)];
    const extra = rng() < 0.55 ? 'glass' : ['brick', 'concrete'][Math.floor(rng() * 2)];
    return [...new Set(['snow_ice', natural, specialty, extra])];
  }

  // Meadow & Autumn: mix grass, high_grass / shallow_water / dirt + crafted concrete / brick / glass!
  const naturals = ['grass', 'high_grass', 'shallow_water', 'dirt'].sort(() => rng() - 0.5);
  const crafted = ['glass', 'brick', 'concrete'].sort(() => rng() - 0.5);
  // Guarantee 3-4 visually distinct biomes per map so every match showcases mixed biome strategy!
  return [naturals[0], naturals[1], crafted[0], rng() < 0.65 ? crafted[1] : naturals[2]];
}
