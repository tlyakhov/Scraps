import { fillPaperShape, roundedRectPath, polyPath, ellipsePath } from './paperPrimitives.js';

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

/**
 * Draws back-layer accessories (cape, backpack, origami wings) behind or on the torso.
 */
export function drawBackAccessory(ctx, extraId, neckwearId, anchor, team, pose) {
  const { x, y } = anchor;
  const flutter = pose === 'tumble1' ? -10 : pose === 'jump' || pose === 'walk1' ? -5 : 0;

  if (neckwearId === 'cape') {
    ctx.save();
    ctx.translate(x, y);
    fillPaperShape(
      ctx,
      (c) =>
        polyPath(c, [
          [12, -8],
          [-26, 2 + flutter],
          [-22, 22 + flutter],
          [8, 12],
        ]),
      team.color,
      { shadowBlur: 3.5, foldLine: { x1: 8, y1: -2, x2: -22, y2: 12 + flutter } }
    );
    fillPaperShape(
      ctx,
      (c) =>
        polyPath(c, [
          [10, -4],
          [-18, 12 + flutter],
          [-22, 22 + flutter],
          [8, 12],
        ]),
      team.colorDark,
      { shadow: false, bevel: false }
    );
    ctx.restore();
  }

  if (extraId === 'backpack') {
    ctx.save();
    ctx.translate(x, y);
    fillPaperShape(ctx, (c) => roundedRectPath(c, -16, -12, 20, 24, 6), '#6F8D65', {
      shadowBlur: 3.5,
    });
    fillPaperShape(ctx, (c) => roundedRectPath(c, -14, -10, 16, 9, 4), '#87A87C', {
      shadowBlur: 2,
    });
    fillPaperShape(ctx, (c) => roundedRectPath(c, -9, -2, 6, 4, 1.5), '#E7B453', {
      shadow: false,
      bevel: false,
    });
    ctx.restore();
  }

  if (extraId === 'wings') {
    ctx.save();
    ctx.translate(x, y - 4);
    ctx.rotate(flutter * 0.04);
    fillPaperShape(
      ctx,
      (c) =>
        polyPath(c, [
          [8, 4],
          [-20, -18],
          [-10, -2],
          [-22, 4],
          [4, 10],
        ]),
      '#FAF4E6',
      { shadowBlur: 3.5, foldLine: { x1: 5, y1: 4, x2: -17, y2: -13 } }
    );
    fillPaperShape(
      ctx,
      (c) =>
        polyPath(c, [
          [8, 4],
          [-14, -8],
          [-12, 6],
          [4, 10],
        ]),
      '#EBE1CE',
      { shadow: false, bevel: false }
    );
    ctx.restore();
  }
}

/**
 * Draws neckwear (bandana, knit scarf, bowtie, gold medal) at neck anchor.
 */
export function drawNeckwearAccessory(ctx, neckwearId, anchor, team, pose) {
  if (!neckwearId || neckwearId === 'none' || neckwearId === 'cape') return;
  const { x, y } = anchor;
  const wave = pose === 'tumble1' ? -10 : pose === 'walk1' || pose === 'jump' ? -5 : 0;

  ctx.save();
  ctx.translate(x, y);

  if (neckwearId === 'bandana') {
    fillPaperShape(
      ctx,
      (c) =>
        polyPath(c, [
          [-14, -5],
          [15, -3],
          [13, 7],
          [0, 17],
          [-13, 6],
        ]),
      team.color,
      { shadowBlur: 3.5, foldLine: { x1: -10, y1: 1, x2: 11, y2: 3 } }
    );
    fillPaperShape(
      ctx,
      (c) =>
        polyPath(c, [
          [-21, -4],
          [-11, -2],
          [-16, 8 + wave * 0.3],
          [-25, 3 + wave * 0.3],
        ]),
      team.colorDark,
      { shadowBlur: 2 }
    );
  } else if (neckwearId === 'knit_scarf') {
    // Trailing scarf tail
    fillPaperShape(
      ctx,
      (c) =>
        polyPath(c, [
          [-8, -2],
          [-28, 6 + wave],
          [-23, 15 + wave],
          [-3, 6],
        ]),
      team.colorDark,
      { shadowBlur: 3 }
    );
    // Wrap band
    fillPaperShape(ctx, (c) => roundedRectPath(c, -13, -6, 26, 10, 4.5), team.color, {
      shadowBlur: 3,
    });
    // Cream paper stripes
    fillPaperShape(ctx, (c) => roundedRectPath(c, -5, -6, 3.5, 10, 1), '#FAF4E6', {
      shadow: false,
      bevel: false,
    });
    fillPaperShape(ctx, (c) => roundedRectPath(c, 4, -6, 3.5, 10, 1), '#FAF4E6', {
      shadow: false,
      bevel: false,
    });
  } else if (neckwearId === 'bowtie') {
    fillPaperShape(
      ctx,
      (c) =>
        polyPath(c, [
          [-12, -5],
          [0, 0],
          [-12, 7],
        ]),
      team.color,
      { shadowBlur: 2.5 }
    );
    fillPaperShape(
      ctx,
      (c) =>
        polyPath(c, [
          [13, -5],
          [1, 0],
          [13, 7],
        ]),
      team.color,
      { shadowBlur: 2.5 }
    );
    fillPaperShape(ctx, (c) => ellipsePath(c, 0.5, 1, 3.8, 3.8), team.colorDark, {
      shadowBlur: 1.5,
    });
  } else if (neckwearId === 'medal') {
    // Ribbon collar + gold star medal
    fillPaperShape(ctx, (c) => roundedRectPath(c, -12, -4, 24, 6, 3), team.color, {
      shadowBlur: 2,
    });
    fillPaperShape(ctx, (c) => ellipsePath(c, 4, 8, 6.5, 6.5), '#F2C14E', {
      shadowBlur: 2.5,
    });
    fillPaperShape(ctx, (c) => ellipsePath(c, 4, 8, 3.5, 3.5), '#FBE396', {
      shadow: false,
      bevel: false,
    });
  }

  ctx.restore();
}

/**
 * Draws eyewear (sunglasses, aviators, round glasses, star shades, monocle) at eye anchor.
 */
export function drawEyewearAccessory(ctx, eyewearId, anchor) {
  if (!eyewearId || eyewearId === 'none') return;
  const { x, y } = anchor;

  ctx.save();
  ctx.translate(x, y);

  if (eyewearId === 'sunglasses') {
    // Ear temple arm
    fillPaperShape(ctx, (c) => roundedRectPath(c, -15, -2, 11, 3, 1.5), '#38302C', {
      shadow: false,
      bevel: false,
    });
    // Classic trapezoid paper shades
    fillPaperShape(
      ctx,
      (c) =>
        polyPath(c, [
          [-6, -5],
          [12, -5],
          [10, 5],
          [-4, 5],
        ]),
      '#2E2927',
      { shadowBlur: 2.5, shadowX: 1, shadowY: 2 }
    );
    // Diagonal paper shine stripe
    fillPaperShape(
      ctx,
      (c) =>
        polyPath(c, [
          [-1, -4],
          [3, -4],
          [0, 4],
          [-3, 4],
        ]),
      'rgba(250, 245, 232, 0.5)',
      { shadow: false, bevel: false, grain: false }
    );
  } else if (eyewearId === 'aviators') {
    fillPaperShape(ctx, (c) => roundedRectPath(c, -14, -3, 14, 2.5, 1), '#D4A84B', {
      shadow: false,
      bevel: false,
    });
    fillPaperShape(
      ctx,
      (c) => {
        c.moveTo(-4, -4);
        c.lineTo(11, -4);
        c.quadraticCurveTo(13, 5, 4, 7);
        c.quadraticCurveTo(-5, 6, -4, -4);
        c.closePath();
      },
      '#445E5E',
      { shadowBlur: 2.5 }
    );
    fillPaperShape(ctx, (c) => ellipsePath(c, 1, -1, 2.5, 1.4, -0.4), '#B9D6D4', {
      shadow: false,
      bevel: false,
      grain: false,
    });
  } else if (eyewearId === 'round_glasses') {
    ctx.strokeStyle = '#6E4C35';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(-14, -1);
    ctx.lineTo(-5, 0);
    ctx.stroke();

    fillPaperShape(ctx, (c) => ellipsePath(c, 3, 0, 7.2, 7.2), 'rgba(220, 240, 245, 0.45)', {
      shadow: false,
      bevel: false,
      grain: false,
    });
    ctx.strokeStyle = '#6E4C35';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(3, 0, 7.2, 0, Math.PI * 2);
    ctx.stroke();
  } else if (eyewearId === 'star_shades') {
    fillPaperShape(
      ctx,
      (c) => {
        const spikes = 5;
        for (let i = 0; i < spikes * 2; i++) {
          const r = i % 2 === 0 ? 9.5 : 4.5;
          const a = (i * Math.PI) / spikes - Math.PI / 2;
          const px = 3 + Math.cos(a) * r;
          const py = Math.sin(a) * r;
          if (i === 0) c.moveTo(px, py);
          else c.lineTo(px, py);
        }
        c.closePath();
      },
      '#E26A7E',
      { shadowBlur: 2.5 }
    );
    fillPaperShape(ctx, (c) => ellipsePath(c, 3, 0, 3.2, 3.2), '#FCE19B', {
      shadow: false,
      bevel: false,
    });
  } else if (eyewearId === 'monocle') {
    fillPaperShape(ctx, (c) => ellipsePath(c, 2, 0, 6.8, 6.8), 'rgba(246, 242, 224, 0.35)', {
      shadow: false,
      bevel: false,
      grain: false,
    });
    ctx.strokeStyle = '#E0AE46';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.arc(2, 0, 6.8, 0, Math.PI * 2);
    ctx.stroke();
    // Tiny hanging gold chain
    ctx.strokeStyle = '#D19F3C';
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.moveTo(-4, 4);
    ctx.quadraticCurveTo(-8, 12, -3, 18);
    ctx.stroke();
  }

  ctx.restore();
}

/**
 * Draws head hats & head-top extras (beanie, tophat, crown, beret, sunhat, partyhat, propeller, yuzu, flower, bandaid).
 */
export function drawHeadAccessory(ctx, hatId, extraId, headAnchor, team, pose) {
  const bounce =
    pose === 'tumble1'
      ? -6.5
      : pose === 'tumble2'
        ? -4.5
        : pose === 'jump'
          ? -3.5
          : pose === 'walk1'
            ? -1.5
            : 0;

  const { x, y } = headAnchor;

  // Draw extra head items (yuzu / flower / bandaid)
  if (extraId === 'bandaid') {
    ctx.save();
    ctx.translate(x - 6, y + 8);
    ctx.rotate(-0.35);
    fillPaperShape(ctx, (c) => roundedRectPath(c, -8, -3.5, 16, 7, 3), '#F0D4B0', {
      shadowBlur: 2,
    });
    fillPaperShape(ctx, (c) => roundedRectPath(c, -3, -3.5, 6, 7, 1), '#FAF1E2', {
      shadow: false,
      bevel: false,
    });
    ctx.restore();
  }

  if (extraId === 'flower') {
    ctx.save();
    ctx.translate(x - 10, y + 2 + bounce * 0.5);
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      fillPaperShape(
        ctx,
        (c) => ellipsePath(c, Math.cos(a) * 5.2, Math.sin(a) * 5.2, 4.2, 4.2),
        '#F29182',
        { shadowBlur: 1.5, bevel: false }
      );
    }
    fillPaperShape(ctx, (c) => ellipsePath(c, 0, 0, 3.6, 3.6), '#F8D46A', {
      shadow: false,
      bevel: false,
    });
    ctx.restore();
  }

  if (extraId === 'yuzu' && (!hatId || hatId === 'none')) {
    ctx.save();
    ctx.translate(x, y - 5 + bounce);
    fillPaperShape(ctx, (c) => ellipsePath(c, 0, 0, 9.5, 8.5), '#F2A83B', {
      shadowBlur: 3.5,
      shadowX: 1.5,
      shadowY: 2.5,
    });
    fillPaperShape(ctx, (c) => ellipsePath(c, -3, -3, 3, 2, -0.4), '#FAD37A', {
      shadow: false,
      bevel: false,
    });
    fillPaperShape(
      ctx,
      (c) =>
        polyPath(c, [
          [0, -8],
          [9, -13],
          [11, -7],
          [3, -6],
        ]),
      '#679C5B',
      { shadowBlur: 2 }
    );
    ctx.restore();
  }

  if (!hatId || hatId === 'none') return;

  ctx.save();
  ctx.translate(x, y + bounce);

  if (hatId === 'beanie') {
    fillPaperShape(
      ctx,
      (c) => {
        c.arc(0, 1, 14, Math.PI, 0);
        c.closePath();
      },
      team.color,
      { shadowBlur: 3 }
    );
    fillPaperShape(ctx, (c) => roundedRectPath(c, -15, -2, 30, 7, 3.5), team.colorDark, {
      shadowBlur: 2.5,
    });
    fillPaperShape(ctx, (c) => ellipsePath(c, 0, -14, 5, 5), '#FAF4E6', { shadowBlur: 2 });
  } else if (hatId === 'tophat') {
    fillPaperShape(ctx, (c) => roundedRectPath(c, -12, -23, 24, 21, 3), '#413B38', {
      shadowBlur: 3.5,
    });
    fillPaperShape(ctx, (c) => roundedRectPath(c, -12, -7, 24, 5, 1), team.color, {
      shadow: false,
      bevel: false,
    });
    fillPaperShape(ctx, (c) => roundedRectPath(c, -18, -3, 36, 5.5, 2.8), '#35302D', {
      shadowBlur: 3,
    });
  } else if (hatId === 'crown') {
    fillPaperShape(
      ctx,
      (c) =>
        polyPath(c, [
          [-13, 2],
          [-15, -13],
          [-6, -5],
          [0, -16],
          [6, -5],
          [15, -13],
          [13, 2],
        ]),
      '#F2C14E',
      { shadowBlur: 3.5 }
    );
    fillPaperShape(ctx, (c) => ellipsePath(c, 0, -4, 2.6, 2.6), '#D65A47', {
      shadow: false,
      bevel: false,
    });
    fillPaperShape(ctx, (c) => ellipsePath(c, -8, -3, 2.0, 2.0), '#2E6F8E', {
      shadow: false,
      bevel: false,
    });
    fillPaperShape(ctx, (c) => ellipsePath(c, 8, -3, 2.0, 2.0), '#2E6F8E', {
      shadow: false,
      bevel: false,
    });
  } else if (hatId === 'beret') {
    fillPaperShape(ctx, (c) => ellipsePath(c, -2, -5, 17, 9, -0.18), '#8C4454', {
      shadowBlur: 3.5,
    });
    fillPaperShape(ctx, (c) => roundedRectPath(c, -4, -15, 3, 5, 1.5), '#5E2B37', {
      shadow: false,
      bevel: false,
    });
  } else if (hatId === 'sunhat') {
    fillPaperShape(ctx, (c) => ellipsePath(c, 0, 0, 22, 5.5), '#E8CA8C', { shadowBlur: 3 });
    fillPaperShape(
      ctx,
      (c) => {
        c.arc(0, -1, 11, Math.PI, 0);
        c.closePath();
      },
      '#F2D9A2',
      { shadowBlur: 2.5 }
    );
    fillPaperShape(ctx, (c) => roundedRectPath(c, -11, -4, 22, 3.5, 1.5), team.color, {
      shadow: false,
      bevel: false,
    });
  } else if (hatId === 'partyhat') {
    fillPaperShape(
      ctx,
      (c) =>
        polyPath(c, [
          [-12, 2],
          [0, -23],
          [12, 2],
        ]),
      '#5B96B3',
      { shadowBlur: 3 }
    );
    fillPaperShape(ctx, (c) => ellipsePath(c, -3, -6, 2.2, 2.2), '#F5D06B', {
      shadow: false,
      bevel: false,
    });
    fillPaperShape(ctx, (c) => ellipsePath(c, 4, -2, 2.2, 2.2), '#E87662', {
      shadow: false,
      bevel: false,
    });
    fillPaperShape(ctx, (c) => ellipsePath(c, 0, -24, 4.2, 4.2), '#F5D06B', {
      shadowBlur: 2,
    });
  } else if (hatId === 'propeller') {
    fillPaperShape(
      ctx,
      (c) => {
        c.arc(0, 1, 13, Math.PI, 0);
        c.closePath();
      },
      '#E37C54',
      { shadowBlur: 3 }
    );
    fillPaperShape(ctx, (c) => roundedRectPath(c, 2, -2, 16, 4.5, 2), '#2E6F8E', {
      shadowBlur: 2,
    });
    fillPaperShape(ctx, (c) => roundedRectPath(c, -1.5, -16, 3, 5, 1), '#5C4A3D', {
      shadow: false,
      bevel: false,
    });
    fillPaperShape(ctx, (c) => ellipsePath(c, 0, -17, 13, 3), '#F2C652', { shadowBlur: 2 });
  }

  ctx.restore();
}
