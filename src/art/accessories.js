'use strict';

export const ACCESSORY_CATALOG = {
  hat: [
    { id: 'none', label: 'No Hat' },
    { id: 'beanie', label: 'Knit Beanie' },
    { id: 'tophat', label: 'Top Hat' },
    { id: 'crown', label: 'Paper Crown' },
    { id: 'beret', label: 'Artist Beret' },
    { id: 'sunhat', label: 'Sun Hat' },
    { id: 'partyhat', label: 'Party Cone' },
    { id: 'propeller', label: 'Propeller Cap' },
    { id: 'sailor_cap', label: 'Sailor Cap' },
    { id: 'chef_hat', label: 'Chef Toque' },
  ],
  outfit: [
    { id: 'none', label: 'None' },
    { id: 'vest', label: 'Craft Vest' },
    { id: 'overalls', label: 'Denim Overalls' },
    { id: 'striped_tee', label: 'Sailor Stripes' },
    { id: 'hoodie', label: 'Cozy Hoodie' },
    { id: 'tutu', label: 'Origami Tutu' },
    { id: 'belt', label: 'Explorer Belt' },
  ],
  neckwear: [
    { id: 'bandana', label: 'Team Bandana' },
    { id: 'knit_scarf', label: 'Cozy Scarf' },
    { id: 'bowtie', label: 'Origami Bowtie' },
    { id: 'cape', label: 'Hero Cape' },
    { id: 'medal', label: 'Gold Medal' },
    { id: 'none', label: 'None' },
  ],
  extra: [
    { id: 'none', label: 'None' },
    { id: 'flower', label: 'Paper Flower' },
    { id: 'backpack', label: 'Craft Pack' },
    { id: 'wings', label: 'Origami Wings' },
    { id: 'bandaid', label: 'Paper Bandage' },
  ],
};

export function getDefaultAccessories(species) {
  return {
    hat: 'none',
    outfit: 'none',
    neckwear: species === 'giraffe' ? 'knit_scarf' : species === 'cat' ? 'bowtie' : 'bandana',
    extra: 'none',
  };
}

export function sanitizeAccessories(raw, species = 'capybara') {
  const def = getDefaultAccessories(species);
  const src = raw && typeof raw === 'object' ? raw : {};
  const valid = (slot, val) =>
    ACCESSORY_CATALOG[slot].some((item) => item.id === val) ? val : def[slot];
  return {
    hat: valid('hat', src.hat),
    outfit: valid('outfit', src.outfit),
    neckwear: valid('neckwear', src.neckwear),
    extra: valid('extra', src.extra),
  };
}
