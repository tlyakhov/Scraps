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
  ],
  eyewear: [
    { id: 'none', label: 'None' },
    { id: 'sunglasses', label: 'Cool Shades' },
    { id: 'aviators', label: 'Aviators' },
    { id: 'round_glasses', label: 'Round Specs' },
    { id: 'star_shades', label: 'Star Shades' },
    { id: 'monocle', label: 'Gold Monocle' },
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
    { id: 'yuzu', label: 'Head Yuzu' },
    { id: 'flower', label: 'Paper Flower' },
    { id: 'backpack', label: 'Craft Pack' },
    { id: 'wings', label: 'Origami Wings' },
    { id: 'bandaid', label: 'Paper Bandage' },
  ],
};

export function getDefaultAccessories(species) {
  return {
    hat: 'none',
    eyewear: 'none',
    neckwear: species === 'giraffe' ? 'knit_scarf' : species === 'cat' ? 'bowtie' : 'bandana',
    extra: species === 'capybara' ? 'yuzu' : 'none',
  };
}
