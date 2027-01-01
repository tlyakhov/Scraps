'use strict';

import {
  fillPaperShape,
  roundedRectPath,
  polyPath,
  ellipsePath,
  makeCanvasTexture,
} from './paperPrimitives.js';

const FLAT = Object.freeze({ shadow: false, bevel: false });
const toOpt = (o) => (o === 0 ? FLAT : typeof o === 'number' ? { shadowBlur: o } : o || {});

function drawPaperRecipe(ctx, layers) {
  for (const item of layers) {
    if (typeof item === 'function') {
      item(ctx);
      continue;
    }
    const [kind, args, color, opt] = item;
    const o = toOpt(opt);
    if (kind === 'p') fillPaperShape(ctx, (c) => polyPath(c, args), color, o);
    else if (kind === 'r') fillPaperShape(ctx, (c) => roundedRectPath(c, ...args), color, o);
    else if (kind === 'e') fillPaperShape(ctx, (c) => ellipsePath(c, ...args), color, o);
  }
}

const quadShape = (m, q1, l1, q2, color, blur = 3) => (ctx) =>
  fillPaperShape(
    ctx,
    (c) => {
      c.moveTo(...m);
      c.quadraticCurveTo(...q1);
      if (l1) c.lineTo(...l1);
      c.quadraticCurveTo(...q2);
      c.closePath();
    },
    color,
    { shadowBlur: blur }
  );

const yarnArcs = (a1, a2, lw) => (ctx) => {
  ctx.save();
  ctx.strokeStyle = '#F2C6CF';
  ctx.lineWidth = lw;
  for (const a of [a1, a2]) {
    ctx.beginPath();
    ctx.arc(...a);
    ctx.stroke();
  }
  ctx.restore();
};

const WEAPON_RECIPES = [
  // ---- HELD WEAPONS ----
  ['held_rocket', 86, 46, [
    ['p', [[24, 26], [34, 26], [30, 42], [20, 42]], '#7E5637', 2.5],
    ['r', [32, 26, 9, 8, 2.5], '#544E48', { shadowBlur: 1.5, bevel: false }],
    ['p', [[49, 26], [56, 26], [55, 38], [48, 38]], '#6F4B30', 2],
    ['p', [[31, 6], [40, 6], [43, 14], [33, 14]], '#59544E', 2],
    ['p', [[63, 7], [68, 7], [68, 14], [62, 14]], '#59544E', 1.5],
    ['p', [[3, 10], [16, 14], [16, 30], [3, 34]], '#59544E', 2.5],
    ['p', [[3, 12], [7, 15], [7, 29], [3, 32]], '#2B241F', 0],
    ['r', [15, 13, 54, 18, 3.5], '#6D8861', 2.2],
    ['r', [16, 22, 52, 8.5, 2], '#57704D', 0],
    ['r', [14, 12, 5, 20, 1.5], '#C9A157', { shadowBlur: 1.4, bevel: false }],
    ['r', [33, 12.5, 13, 19, 2], '#EFE4CC', { shadowBlur: 1.4, bevel: false }],
    ['r', [37.5, 12.5, 4, 19, 1], '#D65A47', 0],
    ['e', [25, 21, 1.8, 1.8], '#E8BE6B', 0],
    ['e', [53, 21, 1.8, 1.8], '#E8BE6B', 0],
    ['p', [[66, 12], [82, 9], [82, 35], [66, 32]], '#58534D', 2.0],
    ['e', [80.5, 22, 3.2, 10.5], '#241C17', 0],
  ]],
  ['held_slingshot', 64, 44, [
    (ctx) => {
      ctx.save();
      ctx.strokeStyle = '#D96B52';
      ctx.lineWidth = 2.2;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(46, 9);
      ctx.lineTo(14, 21);
      ctx.lineTo(46, 33);
      ctx.stroke();
      ctx.restore();
    },
    ['r', [8, 16, 11, 10, 3], '#6E4C32', 1.5],
    ['e', [15, 21, 4.2, 4.2], '#8E8880', 1.5],
    ['p', [[24, 18], [36, 18], [35, 26], [24, 26]], '#9E6B40', 2.5],
    ['p', [[34, 19], [46, 6], [52, 10], [40, 22]], '#B57E4E', 2.5],
    ['p', [[34, 25], [46, 38], [52, 34], [40, 22]], '#8D5E36', 2.5],
    ['r', [26, 18, 6, 8, 1.5], '#EFE4CC', 0],
  ]],
  ['held_grenade', 48, 48, [
    // Brass paper spoon lever & looped pull ring
    ['p', [[30, 10], [39, 14], [41, 27], [36, 28], [34, 16]], '#B99864', 1.5],
    ['r', [21, 7, 10, 7, 2], '#C7A97A', 1.5],
    ['p', [[26, 13], [38, 20], [36, 35], [26, 40], [16, 35], [14, 20]], '#5C7D58', 2.2],
    // Layered corrugated craft rib band & cream tape stripe
    ['r', [15, 23, 22, 6, 2], '#EFE4CC', 0],
    ['r', [16, 25, 20, 2, 1], '#D65A47', 0],
    (ctx) => {
      ctx.save();
      ctx.strokeStyle = '#E8C57B';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(17.5, 11, 3.6, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    },
  ]],
  ['held_yuzu_cluster', 48, 48, [
    ['e', [26, 27, 13.5, 12], '#F2B23B', 2.2],
    // Layered citrus paper-tape belly wrapper & stitched leaf crown
    ['r', [14, 25, 24, 5, 2], '#FAF2DE', 0],
    ['e', [22, 21, 4.2, 3, -0.4], '#FCE49A', 0],
    ['p', [[25, 16], [17, 10], [22, 18]], '#5A8B4E', 1.5],
    ['p', [[26, 15], [38, 8], [34, 18]], '#6FA560', 1.8],
    ['e', [26, 15, 2.4, 2.4], '#7E5637', 0],
  ]],
  ['held_hot_spring', 48, 48, [
    // Ceramic onsen bath-bomb wrapped in festive craft stripe & twine loop
    (ctx) => {
      ctx.save();
      ctx.strokeStyle = '#C9A472';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(26, 12, 5.5, Math.PI, 0);
      ctx.stroke();
      ctx.restore();
    },
    ['r', [22, 11, 8, 5, 2], '#9E6E47', 1.4],
    ['e', [26, 26, 13.5, 13], '#76B5C5', 2.2],
    ['r', [13, 22, 26, 7, 2], '#FAF4E6', 0],
    ['r', [14, 24.5, 24, 2.2, 1], '#D65A47', 0],
    ['e', [21, 18, 3.2, 2.2, -0.4], '#CBEBF4', 0],
  ]],
  ['held_melon_mortar', 56, 52, [
    // Heavy striped paper-mache melon strapped in a kraft twine harness with wick
    (ctx) => {
      ctx.save();
      ctx.strokeStyle = '#D9B684';
      ctx.lineWidth = 2.2;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(30, 10);
      ctx.quadraticCurveTo(35, 4, 41, 7);
      ctx.stroke();
      ctx.restore();
    },
    ['e', [41.5, 7, 2.6, 2.6], '#F4A24E', 0],
    ['e', [30, 27, 17, 16], '#5A8F56', 2.4],
    ...[20, 30, 39].map((sx) => ['p', [[sx, 13], [sx + 4.5, 13], [sx + 2, 40], [sx - 2.5, 40]], '#3F6C3D', 0]),
    ['r', [14, 24, 32, 5.5, 2], '#C69D6B', 1.2],
    ['r', [25, 10, 10, 5, 2], '#8B5C38', 1.2],
  ]],
  ['held_acacia_dart', 82, 34, [
    // Jointed bamboo-cardboard blowgun with twine lashings & feathered leaf dart
    ['r', [6, 12, 6, 10, 2], '#7A5132', 1.5],
    ['r', [10, 13, 54, 8, 3], '#A47247', 2.0],
    ['r', [24, 12, 4, 10, 1.5], '#EFE2C8', 0],
    ['r', [45, 12, 5, 10, 1.5], '#E7BA5E', 0],
    ['r', [28, 7, 14, 6.5, 2], '#6D482C', 1.5],
    ['p', [[62, 12], [79, 17], [62, 22]], '#5B8C52', 1.8],
    ['p', [[62, 17], [77, 17], [62, 22]], '#477240', 0],
  ]],
  ['held_canopy_airstrike', 52, 52, [
    ['r', [29, 5, 3, 16, 1.5], '#7C6D60', 1.5],
    ['r', [16, 18, 20, 26, 4], '#D8B88C', 3],
    ['r', [19, 22, 14, 9, 2], '#6C9A6E', 0],
    ['e', [26, 36, 4, 4], '#D65A47', 0],
  ]],
  ['held_neck_whip', 70, 44, [
    ['p', [[10, 25], [58, 10], [64, 21], [14, 32]], '#E2B659', 3],
    ['r', [18, 22, 8, 9, 2], '#9A6338', 0],
  ]],
  ['held_boomerang_bone', 56, 44, [
    quadShape([14, 18], [30, 8, 46, 18], [46, 26], [30, 18, 14, 26], '#F5EDE0', 3),
    ...[[13, 17], [13, 27], [47, 17], [47, 27]].map(([x, y]) => ['e', [x, y, 5, 5], '#F5EDE0', { shadowBlur: 1.5, bevel: false }]),
  ]],
  ['held_zoomie_pup', 50, 48, [
    ['r', [8, 20, 9, 9, 3], '#E0B452', 1.5],
    ['e', [28, 24, 13, 13], '#BDD158', 3],
    ['p', [[20, 15], [23, 7], [28, 14]], '#D6995C', 1.5],
    ['p', [[30, 14], [35, 7], [38, 16]], '#D6995C', 1.5],
  ]],
  ['held_squeaky_mine', 50, 42, [
    ['p', [[9, 33], [15, 18], [37, 18], [43, 33]], '#6E665F', 2.0],
    ['r', [13, 26, 26, 4.5, 1.5], '#EFE2C8', 0],
    ['e', [26, 17, 6.5, 4.2], '#D95D4B', 1.4],
    ...[[15, 30], [26, 30], [37, 30]].map(([x, y]) => ['e', [x, y, 1.7, 1.7], '#E8C67A', 0]),
  ]],
  ['held_yarn_bomb', 48, 48, [
    // Knitting needle tucked through layered craft yarn ball
    ['p', [[10, 38], [39, 9], [41, 11], [12, 40]], '#C4A074', 1.2],
    ['e', [40, 10, 3.2, 3.2], '#E6C27A', 1.0],
    ['e', [26, 24, 13.5, 13.5], '#C76D7E', 2.2],
    yarnArcs([24, 24, 9.5, -0.8, 1.3], [29, 23, 8.5, 1.8, 3.8], 1.8),
    yarnArcs([25, 25, 5.5, 0.4, 2.5], [27, 22, 11, -2.5, -0.5], 1.3),
  ]],
  ['held_triple_claw', 56, 48, [
    ['p', [[14, 20], [38, 6], [52, 10], [28, 21]], '#F4ECE0', 2.0],
    ['p', [[14, 24], [40, 18], [54, 23], [28, 27]], '#F4ECE0', 2.0],
    ['p', [[14, 28], [38, 30], [50, 38], [26, 33]], '#F4ECE0', 2.0],
    ['r', [10, 18, 9, 14, 3], '#9B6B46', 1.5],
  ]],
  ['held_catnip_napalm', 46, 48, [
    (ctx) => {
      ctx.save();
      ctx.strokeStyle = '#DFC396';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(24, 9);
      ctx.quadraticCurveTo(28, 3, 33, 6);
      ctx.stroke();
      ctx.restore();
    },
    ['r', [19, 8, 10, 6, 2], '#B98A5C', 1.4],
    ['r', [14, 14, 20, 24, 6], '#E78A47', 2.2],
    ['r', [17, 19, 14, 12, 3], '#FAF0D6', 0],
    ['p', [[24, 21], [29, 25], [24, 29], [19, 25]], '#6B9C5E', 0],
  ]],
  ['held_outback_boomerang', 56, 44, [
    quadShape([12, 31], [28, 7, 49, 17], null, [33, 21, 20, 35], '#C47D44', 3),
    ['r', [28, 14, 7, 5, 1.5], '#F4E5C8', 0],
    ['r', [36, 15, 6, 4.5, 1.5], '#D65A47', 0],
  ]],
  ['held_pouch_cluster', 48, 48, [
    ['r', [13, 15, 24, 22, 6], '#CFA46E', 3],
    ['r', [22, 15, 5, 22, 1], '#D65A47', 0],
    ['r', [13, 24, 24, 4.5, 1], '#D65A47', 0],
    ['e', [24.5, 14, 5, 3], '#F2B44E', 0],
  ]],
  ['held_roo_uppercut', 54, 44, [
    ['r', [12, 17, 13, 12, 3], '#F5E9D4', 2],
    ['e', [33, 22, 14, 12], '#D6483B', 3],
    ['e', [29, 30, 6.5, 4.5], '#BF3A2F', 0],
    ['e', [36, 17, 5.5, 3], '#F28F7E', 0],
  ]],
  ['held_bananarang', 56, 44, [
    quadShape([14, 30], [30, 8, 48, 18], null, [34, 20, 20, 34], '#F2CB4E', 3),
    ['r', [12, 29, 6, 5, 2], '#7A5432', 0],
  ]],
  ['held_coconut_cluster', 48, 48, [
    ['e', [26, 26, 13.5, 12.5], '#7D5135', 2.2],
    ['r', [14, 24, 24, 4.5, 1.5], '#D8B482', 0],
    ...[[22, 21], [29, 20], [26, 30]].map(([x, y]) => ['e', [x, y, 2.2, 2.2], '#472D1D', 0]),
    ['p', [[25, 14], [32, 8], [30, 15]], '#6A9C5D', 1.2],
  ]],
  ['held_moss_boulder', 52, 52, [
    ['p', [[14, 30], [18, 15], [32, 13], [40, 24], [35, 37], [20, 38]], '#86827B', 2.2],
    ['p', [[18, 15], [32, 13], [36, 24], [22, 25]], '#A49F96', 0],
    ['e', [24, 17, 10.5, 4.8, -0.2], '#6D9C60', 1.2],
    ['p', [[28, 15], [34, 8], [32, 17]], '#83B374', 1.0],
  ]],
  ['held_honeycomb', 50, 48, [
    ['p', [[26, 9], [39, 17], [39, 32], [26, 40], [13, 32], [13, 17]], '#EAB241', 2.2],
    ['p', [[26, 16], [33, 20], [33, 28], [26, 32], [19, 28], [19, 20]], '#FCE08B', 0],
    // Golden paper honey drips along bottom edge
    ['r', [20, 34, 4, 8, 2], '#F4C652', 0],
    ['r', [27, 36, 4, 7, 2], '#F4C652', 0],
  ]],
  // ---- SHARED UTILITY TOOLS ----
  ['held_shovel', 76, 38, [
    ['r', [4, 12, 11, 14, 4], '#7E5434', 1.8],
    ['r', [7, 15, 5, 8, 2], '#FAF4E6', 0],
    ['r', [13, 16, 36, 6, 2.5], '#B88454', 1.8],
    ['p', [[46, 8], [62, 10], [72, 19], [62, 28], [46, 30], [49, 19]], '#9BA6AE', 2.0],
    ['p', [[49, 19], [62, 12], [70, 19]], '#C6D0D6', 0],
  ]],
  ['held_grappling_hook', 72, 46, [
    ['r', [6, 17, 16, 12, 4], '#C7A270', 1.8],
    ['r', [20, 19, 26, 8, 3], '#6D767D', 1.8],
    ['p', [[44, 21], [66, 23], [44, 25]], '#AEB8BF', 1.6],
    ['p', [[52, 21], [59, 6], [42, 12], [49, 14]], '#8B979F', 1.8],
    ['p', [[52, 25], [59, 40], [42, 34], [49, 32]], '#8B979F', 1.8],
    ['e', [53, 23, 4.5, 4.5], '#D8E0E5', { shadowBlur: 1.4, bevel: false }],
  ]],
  ['held_wood_barrier', 62, 50, [
    ['p', [[8, 12], [54, 12], [54, 23], [8, 23]], '#B97E49', 1.8],
    ['p', [[8, 27], [54, 27], [54, 38], [8, 38]], '#A66C3B', 1.8],
    ['r', [16, 8, 7, 34, 2], '#8D582E', 1.8],
    ['r', [39, 8, 7, 34, 2], '#8D582E', 1.8],
    ...[[19.5, 17], [19.5, 32], [42.5, 17], [42.5, 32]].map(([x, y]) => ['e', [x, y, 2.2, 2.2], '#E9CA7C', 0]),
  ]],
  // ---- PROJECTILES ----
  ['proj_rocket', 44, 24, [
    ['p', [[4, 4], [14, 9], [14, 15], [4, 20], [9, 12]], '#D65A47', 1.6],
    ['r', [11, 7, 20, 10, 3], '#F2E7D3', 1.8],
    ['p', [[29, 6], [41, 12], [29, 18]], '#D65A47', 1.8],
  ]],
  ['proj_grenade', 32, 36, [
    ['r', [12, 4, 8, 7, 2], '#C7A97A', 1.4],
    ['p', [[16, 9], [26, 15], [24, 29], [16, 33], [8, 29], [6, 15]], '#5C7D58', 2.0],
    ['r', [7, 19, 18, 4.5, 1.5], '#EFE4CC', 0],
  ]],
  ['proj_yuzu', 34, 34, [
    ['e', [17, 19, 12, 11], '#F2B23B', 3],
    ['p', [[17, 9], [26, 4], [23, 12]], '#689C5B', 1.5],
  ]],
  ['proj_yuzu_wedge', 24, 24, [
    (ctx) => {
      fillPaperShape(ctx, (c) => { c.arc(12, 12, 9, 0, Math.PI); c.closePath(); }, '#F5C44B', { shadowBlur: 2 });
      fillPaperShape(ctx, (c) => { c.arc(12, 12, 6, 0.15, Math.PI - 0.15); c.closePath(); }, '#FBE69B', FLAT);
    },
  ]],
  ['proj_geyser', 34, 34, [
    ['e', [17, 17, 12, 12], '#76B5C5', 3],
    ['r', [5, 14, 24, 6, 2], '#F5EDE0', 0],
  ]],
  ['proj_melon', 40, 40, [
    ['e', [20, 20, 15, 14], '#5A8F56', 3.5],
    ...[12, 23].map((sx) => ['p', [[sx, 8], [sx + 4, 8], [sx + 2, 31], [sx - 2, 31]], '#3F6C3D', 0]),
  ]],
  ['proj_dart', 40, 16, [
    ['p', [[3, 3], [13, 8], [3, 13]], '#E2B659', 1.5],
    ['r', [10, 6, 21, 4, 2], '#8B5A34', 1.5],
    ['p', [[29, 5], [38, 8], [29, 11]], '#5B8C52', 1.5],
  ]],
  ['proj_airplane', 72, 34, [
    ['p', [[4, 10], [68, 17], [16, 26]], '#F7F1E3', 2.0],
    ['p', [[18, 20], [68, 17], [22, 30]], '#DCD0BC', 1.6],
  ]],
  ['proj_acorn', 28, 32, [
    ['e', [14, 19, 9, 10], '#B37B48', 2.5],
    ['e', [14, 11, 11, 6], '#6F472A', 2],
  ]],
  ['proj_bone', 40, 26, [
    quadShape([9, 10], [20, 4, 31, 10], [31, 16], [20, 12, 9, 16], '#F5EDE0', 2.5),
    ...[[8, 9], [8, 17], [32, 9], [32, 17]].map(([x, y]) => ['e', [x, y, 4.5, 4.5], '#F5EDE0', { shadowBlur: 1.5, bevel: false }]),
  ]],
  ['proj_outback_boomerang', 40, 28, [
    quadShape([5, 21], [19, 3, 35, 11], null, [22, 14, 12, 24], '#C47D44', 2),
    ['r', [18, 9, 5, 4, 1], '#FAF0DC', 0],
    ['r', [24, 10, 4.5, 3.8, 1], '#D65A47', 0],
  ]],
  ['proj_pouch_cluster', 34, 34, [
    ['r', [6, 7, 22, 20, 5], '#CFA46E', 2],
    ['r', [15, 7, 4, 20, 1], '#D65A47', 0],
    ['r', [6, 15, 22, 4, 1], '#D65A47', 0],
  ]],
  ['proj_banana', 38, 26, [quadShape([5, 19], [19, 2, 34, 11], null, [21, 14, 10, 23], '#F2CB4E', 2.5)]],
  ['proj_coconut', 34, 34, [
    ['e', [17, 17, 12, 11], '#7D5135', 3],
    ['e', [14, 14, 2, 2], '#472D1D', 0],
    ['e', [20, 14, 2, 2], '#472D1D', 0],
  ]],
  ['proj_boulder', 38, 38, [
    ['p', [[6, 22], [11, 8], [25, 7], [33, 18], [28, 32], [12, 32]], '#86827B', 3],
    ['e', [17, 11, 9, 4, -0.2], '#6D9C60', 0],
  ]],
  ['proj_honeycomb', 34, 34, [['p', [[17, 4], [29, 11], [29, 24], [17, 30], [5, 24], [5, 11]], '#EAB241', 3]]],
  ['proj_zoomie', 36, 36, [
    ['r', [3, 14, 8, 8, 3], '#E0B452', 1.5],
    ['e', [20, 18, 12, 12], '#BDD158', 3],
    ['p', [[13, 9], [16, 3], [20, 9]], '#D6995C', 1.5],
    ['p', [[22, 9], [26, 3], [29, 10]], '#D6995C', 1.5],
    ['e', [24, 17, 2.5, 2.5], '#3A2A20', 0],
  ]],
  ['proj_mine', 34, 24, [
    ['p', [[4, 20], [9, 10], [25, 10], [30, 20]], '#6E665F', 2.5],
    ['e', [17, 10, 5, 3.5], '#D95D4B', 1.5],
  ]],
  ['proj_yarn', 34, 34, [
    ['e', [17, 17, 12, 12], '#C76D7E', 3],
    yarnArcs([15, 17, 9, -0.8, 1.3], [20, 16, 8, 1.8, 3.8], 1.6),
  ]],
  ['proj_claw', 30, 16, [['p', [[3, 12], [16, 3], [28, 7], [14, 13]], '#F4ECE0', 2]]],
  ['proj_napalm', 30, 34, [
    ['r', [10, 4, 10, 6, 2], '#B98A5C', 1.5],
    ['r', [6, 10, 18, 20, 6], '#E78A47', 3],
    ['r', [9, 15, 12, 10, 3], '#F9D678', 0],
  ]],
  ['proj_ember', 18, 18, [
    ['p', [[9, 2], [15, 9], [9, 16], [3, 9]], '#F28B3B', 2],
    ['e', [9, 9, 3.5, 3.5], '#FCE49A', 0],
  ]],
  ['proj_slingshot', 28, 22, [
    ['p', [[2, 11], [12, 7], [12, 15]], '#F6D37E', 0],
    ['p', [[10, 7], [17, 4], [25, 9], [24, 15], [16, 18], [10, 14]], '#8E8880', 2.5],
    ['p', [[14, 7], [21, 8], [18, 11]], '#CFC9BE', 0],
  ]],
  ['proj_grapple_hook', 40, 36, [
    ['e', [7, 18, 4.5, 4.5], '#C7A270', 1.5],
    ['r', [9, 15, 22, 6, 2], '#8E9AA2', 1.6],
    ['p', [[26, 15], [37, 18], [26, 21]], '#CFD8DD', 2],
    ['p', [[24, 16], [30, 3], [15, 8], [22, 11]], '#7B8790', 2],
    ['p', [[24, 20], [30, 33], [15, 28], [22, 25]], '#7B8790', 2],
  ]],
];

export function generateWeaponAndProjectileTextures(scene) {
  for (const [key, w, h, layers] of WEAPON_RECIPES) {
    makeCanvasTexture(scene, key, w, h, (ctx) => drawPaperRecipe(ctx, layers), { mipmap: true });
  }
}

const HELD_KEY_MAP = Object.freeze({
  rocket: 'held_rocket', grenade: 'held_grenade', slingshot: 'held_slingshot',
  yuzu_cluster: 'held_yuzu_cluster', hot_spring: 'held_hot_spring', melon_mortar: 'held_melon_mortar',
  acacia_dart: 'held_acacia_dart', canopy_airstrike: 'held_canopy_airstrike', neck_whip: 'held_neck_whip',
  boomerang_bone: 'held_boomerang_bone', zoomie_pup: 'held_zoomie_pup', squeaky_mine: 'held_squeaky_mine',
  yarn_bomb: 'held_yarn_bomb', triple_claw: 'held_triple_claw', catnip_napalm: 'held_catnip_napalm',
  pouch_cluster: 'held_pouch_cluster', roo_uppercut: 'held_roo_uppercut', outback_boomerang: 'held_outback_boomerang',
  moss_boulder: 'held_moss_boulder', canopy_mortar: 'held_melon_mortar', moss_mine: 'held_squeaky_mine',
  hoof_kick: 'held_neck_whip', stampede_runner: 'held_zoomie_pup', savanna_airstrike: 'held_canopy_airstrike',
  shell_ricochet: 'held_moss_boulder', burrow_mortar: 'held_moss_boulder', scute_fan: 'held_triple_claw',
  ember_lantern: 'held_catnip_napalm', acorn_sniper: 'held_acacia_dart', leaf_boomerang: 'held_bananarang',
  honeycomb_cluster: 'held_honeycomb', timber_geyser: 'held_hot_spring', pinecone_mortar: 'held_coconut_cluster',
  shovel: 'held_shovel', grappling_hook: 'held_grappling_hook', wood_barrier: 'held_wood_barrier',
});

export function getHeldWeaponTextureKey(weaponId) {
  return HELD_KEY_MAP[weaponId] || 'held_rocket';
}

const ICON_ALIAS = Object.freeze({
  hoof_kick: 'neck_whip', canopy_mortar: 'melon_mortar', moss_mine: 'squeaky_mine',
  stampede_runner: 'zoomie_pup', savanna_airstrike: 'canopy_airstrike', scute_fan: 'triple_claw',
  ember_lantern: 'catnip_napalm', acorn_sniper: 'acacia_dart', timber_geyser: 'hot_spring',
  shell_ricochet: 'moss_boulder', burrow_mortar: 'moss_boulder',
});

const ICON_SVG_BODY = Object.freeze({
  pouch_cluster: `<rect x="7" y="10" width="22" height="20" rx="4" fill="#CFA46E"/><rect x="16" y="10" width="4" height="20" fill="#D65A47"/><rect x="7" y="18" width="22" height="4" fill="#D65A47"/><ellipse cx="18" cy="9" rx="5" ry="2.8" fill="#F2B44E"/>`,
  outback_boomerang: `<path d="M6 25 Q18 5 31 13 Q20 17 11 28 Z" fill="#C47D44"/><rect x="17" y="11" width="4" height="4" rx="1" fill="#FAF0DC"/><rect x="22" y="12" width="4" height="3.5" rx="1" fill="#D65A47"/>`,
  roo_uppercut: `<rect x="6" y="14" width="8" height="10" rx="2" fill="#F5E9D4"/><ellipse cx="21" cy="18" rx="10" ry="9" fill="#D6483B"/><ellipse cx="17" cy="24" rx="4.5" ry="3.2" fill="#B53328"/><ellipse cx="23" cy="14" rx="3.8" ry="2" fill="#F28F7E"/>`,
  pinecone_mortar: `<circle cx="18" cy="19" r="11" fill="#7D5135"/><circle cx="15" cy="16" r="2" fill="#472D1D"/><circle cx="21" cy="16" r="2" fill="#472D1D"/><circle cx="18" cy="22" r="2" fill="#472D1D"/>`,
  leaf_boomerang: `<path d="M8 25 Q18 6 30 14 Q20 17 12 28 Z" fill="#DE7B42"/>`,
  moss_boulder: `<polygon points="8,24 12,11 24,10 30,20 26,30 13,30" fill="#8C867D"/><ellipse cx="18" cy="12" rx="8" ry="3.5" fill="#6D9C60"/>`,
  honeycomb_cluster: `<polygon points="18,6 28,12 28,24 18,30 8,24 8,12" fill="#EAB241"/><polygon points="18,12 23,15 23,21 18,24 13,21 13,15" fill="#FCE08B"/>`,
  rocket: `<g transform="rotate(-28 18 18)"><polygon points="10,21 15,21 13,29 8,29" fill="#7E5637"/><polygon points="2,13 7,15 7,21 2,23" fill="#59544E"/><rect x="6" y="14" width="18" height="8" rx="1.8" fill="#6D8861"/><rect x="12" y="13.5" width="5" height="9" rx="1" fill="#EFE4CC"/><rect x="13.8" y="13.5" width="1.6" height="9" fill="#D65A47"/><polygon points="12,11 16,11 17,14 13,14" fill="#59544E"/><polygon points="23,13.5 29,12 29,24 23,22.5" fill="#58534D"/><ellipse cx="28.3" cy="18" rx="1.4" ry="4.5" fill="#241C17"/><polygon points="29,15 35,18 29,21" fill="#D65A47"/></g>`,
  grenade: `<rect x="15" y="5" width="6" height="5" rx="1.5" fill="#B59365"/><polygon points="18,9 27,15 25,28 18,32 11,28 9,15" fill="#5C7D58"/><line x1="18" y1="9" x2="18" y2="32" stroke="#F7F1E3" stroke-opacity="0.35" stroke-width="1.5"/>`,
  slingshot: `<path d="M18 32 L18 20 L10 9 M18 20 L26 9" stroke="#9E6B40" stroke-width="4.2" stroke-linecap="round" stroke-linejoin="round"/><path d="M10 10 L18 17 L26 10" stroke="#D96B52" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/><circle cx="18" cy="17" r="3.6" fill="#7D7872"/>`,
  yuzu_cluster: `<circle cx="18" cy="21" r="10" fill="#F2B23B"/><circle cx="14" cy="18" r="2.2" fill="#FBE69B"/><polygon points="18,11 26,6 23,14" fill="#689C5B"/>`,
  hot_spring: `<circle cx="18" cy="22" r="9" fill="#76B5C5"/><rect x="9" y="20" width="18" height="4" fill="#F7F1E3"/><path d="M13 11 Q15 7 13 4 M18 10 Q20 6 18 3 M23 11 Q25 7 23 4" stroke="#76B5C5" stroke-width="2.2" stroke-linecap="round"/>`,
  melon_mortar: `<circle cx="18" cy="19" r="12" fill="#5A8F56"/><path d="M13 8 Q11 19 13 30 M23 8 Q25 19 23 30" stroke="#3B6439" stroke-width="2.6" stroke-linecap="round"/>`,
  acacia_dart: `<g transform="rotate(-32 18 18)"><polygon points="4,14 12,18 4,22" fill="#E2B659"/><rect x="10" y="16.5" width="16" height="3" rx="1.5" fill="#8B5A34"/><polygon points="25,15 33,18 25,21" fill="#5B8C52"/></g>`,
  canopy_airstrike: `<polygon points="4,13 32,9 14,20" fill="#F7F1E3"/><polygon points="14,17 32,9 18,25" fill="#D4C7B2"/><circle cx="12" cy="28" r="3" fill="#B37B48"/><circle cx="22" cy="29" r="3" fill="#B37B48"/>`,
  neck_whip: `<path d="M9 28 L15 11 L26 11 L24 18 L18 18 L15 29 Z" fill="#E7BA5E"/><circle cx="17" cy="14" r="2" fill="#9A6338"/><path d="M26 9 L32 6 M27 15 L33 15 M25 20 L30 24" stroke="#D65A47" stroke-width="2.2" stroke-linecap="round"/>`,
  boomerang_bone: `<g transform="rotate(-24 18 18)"><path d="M8,15 Q18,9 28,15 L28,21 Q18,16 8,21 Z" fill="#F5EDE0"/><circle cx="8" cy="15" r="3.5" fill="#F5EDE0"/><circle cx="8" cy="21" r="3.5" fill="#F5EDE0"/><circle cx="28" cy="15" r="3.5" fill="#F5EDE0"/><circle cx="28" cy="21" r="3.5" fill="#F5EDE0"/></g>`,
  zoomie_pup: `<rect x="4" y="15" width="6" height="6" rx="2" fill="#E0B452"/><circle cx="20" cy="19" r="10" fill="#BDD158"/><polygon points="14,11 16,5 20,11" fill="#D6995C"/><polygon points="22,11 26,5 28,12" fill="#D6995C"/><circle cx="24" cy="18" r="2" fill="#3A2A20"/>`,
  squeaky_mine: `<polygon points="5,27 10,16 26,16 31,27" fill="#6E665F"/><ellipse cx="18" cy="15" rx="5" ry="3.5" fill="#D95D4B"/><circle cx="18" cy="9" r="2" fill="#F2B44E"/>`,
  yarn_bomb: `<circle cx="18" cy="19" r="11" fill="#C76D7E"/><path d="M11 15 Q18 11 24 18 M12 24 Q19 18 26 22" stroke="#F4CAD3" stroke-width="2" stroke-linecap="round"/>`,
  triple_claw: `<polygon points="6,11 22,5 31,8 16,13" fill="#F4ECE0"/><polygon points="6,19 23,15 32,19 17,22" fill="#F4ECE0"/><polygon points="7,27 22,24 30,29 16,30" fill="#F4ECE0"/>`,
  catnip_napalm: `<rect x="14" y="5" width="8" height="5" rx="1.5" fill="#B98A5C"/><rect x="10" y="10" width="16" height="20" rx="5" fill="#E78A47"/><rect x="13" y="15" width="10" height="9" rx="2" fill="#FCE49A"/>`,
  shovel: `<g transform="rotate(-38 18 18)"><rect x="4" y="14" width="6" height="8" rx="2" fill="#7E5434"/><rect x="9" y="16.5" width="13" height="3" rx="1.2" fill="#B88454"/><polygon points="21,11 29,12 34,18 29,24 21,25 23,18" fill="#9BA6AE"/><polygon points="23,18 29,13 33,18" fill="#CFD8DD"/></g>`,
  grappling_hook: `<g transform="rotate(-32 18 18)"><line x1="4" y1="18" x2="21" y2="18" stroke="#C7A270" stroke-width="2.6" stroke-dasharray="3 2"/><rect x="15" y="16" width="13" height="4" rx="1.5" fill="#8B979F"/><polygon points="22,16 28,6 16,10 21,12" fill="#7B8790"/><polygon points="22,20 28,30 16,26 21,24" fill="#7B8790"/><polygon points="26,15 34,18 26,21" fill="#CFD8DD"/></g>`,
  wood_barrier: `<rect x="5" y="10" width="26" height="7" rx="1.5" fill="#B97E49"/><rect x="5" y="20" width="26" height="7" rx="1.5" fill="#A66C3B"/><rect x="10" y="7" width="4.5" height="23" rx="1" fill="#8D582E"/><rect x="21.5" y="7" width="4.5" height="23" rx="1" fill="#8D582E"/><circle cx="12.2" cy="13.5" r="1.4" fill="#E9CA7C"/><circle cx="23.7" cy="13.5" r="1.4" fill="#E9CA7C"/><circle cx="12.2" cy="23.5" r="1.4" fill="#E9CA7C"/><circle cx="23.7" cy="23.5" r="1.4" fill="#E9CA7C"/>`,
});

export function getWeaponIconSvg(weaponId) {
  const body = ICON_SVG_BODY[ICON_ALIAS[weaponId] || weaponId] || `<circle cx="18" cy="18" r="10" fill="#D65A47"/>`;
  return `<svg viewBox="0 0 36 36" width="28" height="28" fill="none" xmlns="http://www.w3.org/2000/svg">${body}</svg>`;
}
