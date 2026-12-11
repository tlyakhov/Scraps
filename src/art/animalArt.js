import {
  fillPaperShape,
  roundedRectPath,
  polyPath,
  ellipsePath,
  drawPivotedLeg,
  getLegAngles,
} from './paperPrimitives.js';
import {
  drawBackAccessory,
  drawNeckwearAccessory,
  drawEyewearAccessory,
  drawHeadAccessory,
  getDefaultAccessories,
} from './accessories.js';

export const SCRAP_POSES = ['idle', 'walk1', 'walk2', 'jump', 'tumble1', 'tumble2', 'shoot'];

function drawExpressiveEye(ctx, x, y, pose, opts = {}) {
  const { sleepy = false, r = 3.6 } = opts;
  const isTumble = pose === 'tumble1' || pose === 'tumble2';
  if (pose === 'jump' || isTumble) {
    const rad = isTumble ? r + 1.3 : r + 0.6;
    fillPaperShape(ctx, (c) => ellipsePath(c, x, y, rad, rad), '#FAF5EA', {
      shadow: false,
      bevel: false,
      grain: false,
    });
    fillPaperShape(ctx, (c) => ellipsePath(c, x + 0.4, y, rad * 0.6, rad * 0.6), '#3B291F', {
      shadow: false,
      bevel: false,
      grain: false,
    });
    fillPaperShape(ctx, (c) => ellipsePath(c, x + 1.3, y - 1.2, 1.3, 1.3), '#FFF9EE', {
      shadow: false,
      bevel: false,
      grain: false,
    });
  } else if (pose === 'shoot') {
    fillPaperShape(ctx, (c) => roundedRectPath(c, x - 4.5, y - 1.5, 9, 3.2, 1.5), '#3B291F', {
      shadow: false,
      bevel: false,
      grain: false,
    });
  } else if (sleepy) {
    fillPaperShape(ctx, (c) => roundedRectPath(c, x - 4.5, y - 1.8, 9.5, 4, 2), '#3B291F', {
      shadow: false,
      bevel: false,
      grain: false,
    });
  } else {
    fillPaperShape(ctx, (c) => ellipsePath(c, x, y, r, r * 1.1), '#3B291F', {
      shadow: false,
      bevel: false,
      grain: false,
    });
    fillPaperShape(ctx, (c) => ellipsePath(c, x + 1.1, y - 1.2, 1.2, 1.2), '#FFF9EE', {
      shadow: false,
      bevel: false,
      grain: false,
    });
  }
}

/** 1. CAPYBARA */
function drawCapybara(ctx, team, pose, acc) {
  const p = getLegAngles(pose);
  ctx.save();
  ctx.translate(p.bodyDx, p.bodyDy);

  drawBackAccessory(ctx, acc.extra, acc.neckwear, { x: 40, y: 60 }, team, pose);
  drawPivotedLeg(ctx, 41, 88, 15, 25, p.bBack, '#7E5438');
  drawPivotedLeg(ctx, 81, 88, 15, 25, p.bFront, '#7E5438');

  fillPaperShape(
    ctx,
    (c) => {
      c.moveTo(26, 74);
      c.quadraticCurveTo(22, 49, 46, 46);
      c.lineTo(78, 46);
      c.quadraticCurveTo(100, 48, 98, 74);
      c.quadraticCurveTo(96, 98, 62, 99);
      c.quadraticCurveTo(28, 99, 26, 74);
      c.closePath();
    },
    '#B8845A',
    { shadowBlur: 5, foldLine: { x1: 35, y1: 66, x2: 88, y2: 66 } }
  );
  fillPaperShape(ctx, (c) => ellipsePath(c, 60, 84, 24, 11), '#D5AA82', {
    shadowBlur: 2,
    bevel: false,
  });

  drawPivotedLeg(ctx, 49, 90, 15, 24, p.fBack, '#9B6B46');
  drawPivotedLeg(ctx, 88, 90, 15, 24, p.fFront, '#9B6B46');
  drawNeckwearAccessory(ctx, acc.neckwear, { x: 78, y: 62 }, team, pose);

  ctx.save();
  ctx.translate(82, 48);
  ctx.rotate(p.headRot);
  ctx.translate(-82, -48);

  fillPaperShape(ctx, (c) => ellipsePath(c, 74, 34, 6, 8, -0.2), '#8E5E3D', { shadowBlur: 2 });
  fillPaperShape(
    ctx,
    (c) => {
      c.moveTo(64, 38);
      c.quadraticCurveTo(68, 25, 86, 26);
      c.lineTo(106, 30);
      c.quadraticCurveTo(116, 33, 115, 48);
      c.quadraticCurveTo(114, 61, 98, 62);
      c.lineTo(74, 61);
      c.quadraticCurveTo(62, 58, 64, 38);
      c.closePath();
    },
    '#C49066',
    { shadowBlur: 5 }
  );
  fillPaperShape(ctx, (c) => roundedRectPath(c, 96, 33, 17, 25, 6), '#A4714C', {
    shadowBlur: 2,
    bevel: false,
  });
  fillPaperShape(ctx, (c) => ellipsePath(c, 69, 34, 6.5, 8.5, -0.35), '#A4714C', { shadowBlur: 3 });
  fillPaperShape(ctx, (c) => ellipsePath(c, 69, 35, 3, 4.5, -0.35), '#D8B192', {
    shadow: false,
    bevel: false,
  });
  drawExpressiveEye(ctx, 88, 39, pose, { sleepy: true, r: 3.8 });
  fillPaperShape(ctx, (c) => ellipsePath(c, 86, 48, 5, 3.2), '#DF9B86', {
    shadow: false,
    bevel: false,
    grain: false,
  });
  fillPaperShape(ctx, (c) => roundedRectPath(c, 106, 37, 8, 9, 3), '#4A3327', {
    shadowBlur: 1.5,
    bevel: false,
  });

  drawEyewearAccessory(ctx, acc.eyewear, { x: 89, y: 39 });
  drawHeadAccessory(ctx, acc.hat, acc.extra, { x: 88, y: 25 }, team, pose);
  ctx.restore();
  ctx.restore();
}

/** 2. GIRAFFE */
function drawGiraffe(ctx, team, pose, acc) {
  const p = getLegAngles(pose);
  const isTumble = pose === 'tumble1' || pose === 'tumble2';
  ctx.save();
  ctx.translate(p.bodyDx, p.bodyDy);

  drawBackAccessory(ctx, acc.extra, acc.neckwear, { x: 42, y: 69 }, team, pose);
  drawPivotedLeg(ctx, 45, 82, 9, 32, p.bBack, '#C3943E', '#6D452A');
  drawPivotedLeg(ctx, 73, 82, 9, 32, p.bFront, '#C3943E', '#6D452A');

  const tailLift = isTumble ? -14 : pose === 'jump' || pose === 'walk1' ? -6 : 0;
  fillPaperShape(
    ctx,
    (c) => polyPath(c, [[37, 73], [24, 80 + tailLift], [26, 85 + tailLift], [39, 78]]),
    '#D4A64A',
    { shadowBlur: 2 }
  );
  fillPaperShape(ctx, (c) => ellipsePath(c, 24, 83 + tailLift, 5, 4, -0.4), '#7D4E2D', {
    shadowBlur: 2,
  });

  fillPaperShape(ctx, (c) => roundedRectPath(c, 36, 62, 48, 28, 13), '#E7BA5E', { shadowBlur: 4.5 });

  ctx.save();
  ctx.translate(74, 65);
  ctx.rotate(
    pose === 'tumble1' ? 0.24 : pose === 'tumble2' ? -0.2 : pose === 'shoot' ? -0.14 : pose === 'walk1' ? 0.08 : pose === 'jump' ? 0.12 : 0
  );
  ctx.translate(-74, -65);

  fillPaperShape(
    ctx,
    (c) => polyPath(c, [[63, 68], [70, 22], [84, 24], [82, 71]]),
    '#E7BA5E',
    { shadowBlur: 4.5, foldLine: { x1: 75, y1: 26, x2: 73, y2: 68 } }
  );
  for (const pts of [
    [[71, 48], [79, 46], [80, 54], [71, 55]],
    [[72, 34], [79, 33], [80, 40], [72, 41]],
  ]) {
    fillPaperShape(ctx, (c) => polyPath(c, pts), '#9A6338', { shadowBlur: 1.5, bevel: false });
  }

  drawNeckwearAccessory(ctx, acc.neckwear, { x: 75, y: 50 }, team, pose);

  fillPaperShape(ctx, (c) => roundedRectPath(c, 72, 8, 4, 13, 2), '#C7963E', { shadowBlur: 2 });
  fillPaperShape(ctx, (c) => ellipsePath(c, 74, 8, 4, 4), '#7D4E2D', { shadowBlur: 2 });
  fillPaperShape(ctx, (c) => roundedRectPath(c, 81, 7, 4, 13, 2), '#C7963E', { shadowBlur: 2 });
  fillPaperShape(ctx, (c) => ellipsePath(c, 83, 7, 4, 4), '#7D4E2D', { shadowBlur: 2 });
  fillPaperShape(ctx, (c) => polyPath(c, [[71, 20], [58, 17], [63, 26], [72, 26]]), '#D4A246', {
    shadowBlur: 2.5,
  });

  fillPaperShape(
    ctx,
    (c) => {
      c.moveTo(69, 20);
      c.quadraticCurveTo(78, 14, 92, 19);
      c.lineTo(106, 25);
      c.quadraticCurveTo(110, 34, 101, 36);
      c.lineTo(72, 34);
      c.quadraticCurveTo(67, 29, 69, 20);
      c.closePath();
    },
    '#ECC167',
    { shadowBlur: 4.5 }
  );
  fillPaperShape(ctx, (c) => ellipsePath(c, 100, 30, 9, 6.5), '#F5E4C3', {
    shadowBlur: 1.5,
    bevel: false,
  });
  drawExpressiveEye(ctx, 85, 24, pose, { r: 3.2 });
  fillPaperShape(ctx, (c) => ellipsePath(c, 103, 29, 2, 1.5), '#6B4229', {
    shadow: false,
    bevel: false,
    grain: false,
  });

  drawEyewearAccessory(ctx, acc.eyewear, { x: 86, y: 24 });
  drawHeadAccessory(ctx, acc.hat, acc.extra, { x: 80, y: 15 }, team, pose);
  ctx.restore();

  for (const pts of [
    [[45, 68], [54, 66], [56, 74], [46, 76]],
    [[59, 73], [67, 71], [69, 79], [60, 81]],
    [[42, 79], [50, 79], [49, 86], [41, 85]],
  ]) {
    fillPaperShape(ctx, (c) => polyPath(c, pts), '#9A6338', { shadowBlur: 1.5, bevel: false });
  }
  drawPivotedLeg(ctx, 51, 82, 9, 32, p.fBack, '#E1B254', '#6D452A');
  drawPivotedLeg(ctx, 78, 82, 9, 32, p.fFront, '#E1B254', '#6D452A');
  ctx.restore();
}

/** 3. DOG */
function drawDog(ctx, team, pose, acc) {
  const p = getLegAngles(pose);
  const isTumble = pose === 'tumble1' || pose === 'tumble2';
  ctx.save();
  ctx.translate(p.bodyDx, p.bodyDy);

  drawBackAccessory(ctx, acc.extra, acc.neckwear, { x: 42, y: 66 }, team, pose);

  ctx.save();
  ctx.translate(34, 70);
  ctx.rotate(pose === 'tumble1' ? -0.62 : pose === 'tumble2' ? 0.42 : pose === 'walk1' ? -0.22 : pose === 'walk2' ? 0.18 : pose === 'jump' ? -0.3 : 0);
  ctx.translate(-34, -70);
  fillPaperShape(
    ctx,
    (c) => {
      c.moveTo(32, 74);
      c.quadraticCurveTo(16, 62, 24, 46);
      c.quadraticCurveTo(36, 44, 38, 60);
      c.quadraticCurveTo(40, 72, 32, 74);
      c.closePath();
    },
    '#DF9F5E',
    { shadowBlur: 3.5 }
  );
  fillPaperShape(ctx, (c) => ellipsePath(c, 27, 52, 5.5, 5.5), '#F6E8D2', { shadow: false, bevel: false });
  ctx.restore();

  drawPivotedLeg(ctx, 43, 88, 12, 26, p.bBack, '#B8783E', '#F7EFE1');
  drawPivotedLeg(ctx, 77, 88, 12, 26, p.bFront, '#B8783E', '#F7EFE1');
  fillPaperShape(ctx, (c) => roundedRectPath(c, 31, 56, 58, 38, 18), '#DC9B5B', {
    shadowBlur: 5,
    foldLine: { x1: 38, y1: 72, x2: 82, y2: 72 },
  });
  fillPaperShape(ctx, (c) => ellipsePath(c, 74, 78, 17, 15, -0.2), '#F5E8D3', {
    shadowBlur: 2,
    bevel: false,
  });
  drawPivotedLeg(ctx, 50, 90, 12, 24, p.fBack, '#D49252', '#F7EFE1');
  drawPivotedLeg(ctx, 83, 90, 12, 24, p.fFront, '#D49252', '#F7EFE1');

  drawNeckwearAccessory(ctx, acc.neckwear, { x: 77, y: 61 }, team, pose);

  ctx.save();
  ctx.translate(80, 44);
  ctx.rotate(p.headRot);
  ctx.translate(-80, -44);

  fillPaperShape(ctx, (c) => polyPath(c, [[77, 30], [86, 12], [95, 29]]), '#C48244', { shadowBlur: 3 });
  fillPaperShape(
    ctx,
    (c) => {
      c.moveTo(58, 42);
      c.quadraticCurveTo(58, 22, 80, 23);
      c.quadraticCurveTo(100, 24, 104, 40);
      c.quadraticCurveTo(108, 55, 86, 58);
      c.quadraticCurveTo(60, 58, 58, 42);
      c.closePath();
    },
    '#E09F5E',
    { shadowBlur: 5 }
  );
  fillPaperShape(
    ctx,
    (c) => {
      c.moveTo(64, 46);
      c.quadraticCurveTo(78, 38, 105, 42);
      c.quadraticCurveTo(106, 57, 86, 58);
      c.quadraticCurveTo(66, 58, 64, 46);
      c.closePath();
    },
    '#F6EAD7',
    { shadowBlur: 1.5, bevel: false }
  );
  fillPaperShape(ctx, (c) => polyPath(c, [[63, 30], [68, 11], [81, 27]]), '#D59352', { shadowBlur: 3.5 });
  fillPaperShape(ctx, (c) => polyPath(c, [[67, 27], [70, 17], [77, 26]]), '#F5DFC4', {
    shadow: false,
    bevel: false,
  });
  fillPaperShape(ctx, (c) => ellipsePath(c, 104, 43, 5.5, 4.2), '#3D2B22', {
    shadowBlur: 1.5,
    bevel: false,
  });
  drawExpressiveEye(ctx, 86, 37, pose, { r: 3.6 });
  fillPaperShape(ctx, (c) => ellipsePath(c, 82, 46, 5, 3.2), '#EA9C8A', {
    shadow: false,
    bevel: false,
    grain: false,
  });
  if (pose !== 'shoot') {
    const tongueH = isTumble ? 11 : pose === 'jump' ? 9 : 7;
    fillPaperShape(ctx, (c) => roundedRectPath(c, 95, 50, 6.5, tongueH, 3), '#E57A7A', {
      shadowBlur: 1.5,
      bevel: false,
    });
  }

  drawEyewearAccessory(ctx, acc.eyewear, { x: 87, y: 37 });
  drawHeadAccessory(ctx, acc.hat, acc.extra, { x: 80, y: 22 }, team, pose);
  ctx.restore();
  ctx.restore();
}

/** 4. CAT */
function drawCat(ctx, team, pose, acc) {
  const p = getLegAngles(pose);
  ctx.save();
  ctx.translate(p.bodyDx, p.bodyDy);

  drawBackAccessory(ctx, acc.extra, acc.neckwear, { x: 46, y: 66 }, team, pose);

  ctx.save();
  ctx.translate(36, 74);
  ctx.rotate(pose === 'tumble1' ? -0.68 : pose === 'tumble2' ? 0.36 : pose === 'walk1' ? -0.18 : pose === 'walk2' ? 0.14 : pose === 'jump' ? -0.28 : 0);
  ctx.translate(-36, -74);
  fillPaperShape(
    ctx,
    (c) => {
      c.moveTo(34, 78);
      c.quadraticCurveTo(16, 68, 20, 42);
      c.quadraticCurveTo(22, 30, 32, 32);
      c.quadraticCurveTo(36, 36, 30, 45);
      c.quadraticCurveTo(26, 62, 41, 70);
      c.closePath();
    },
    '#5C565B',
    { shadowBlur: 3.5 }
  );
  ctx.restore();

  drawPivotedLeg(ctx, 44, 90, 11, 24, p.bBack, '#CFC5B6');
  drawPivotedLeg(ctx, 76, 90, 11, 24, p.bFront, '#CFC5B6');
  fillPaperShape(
    ctx,
    (c) => {
      c.moveTo(36, 86);
      c.quadraticCurveTo(33, 56, 56, 54);
      c.lineTo(76, 54);
      c.quadraticCurveTo(92, 58, 90, 84);
      c.quadraticCurveTo(88, 96, 62, 96);
      c.quadraticCurveTo(38, 96, 36, 86);
      c.closePath();
    },
    '#EFE6D8',
    { shadowBlur: 4.5 }
  );
  fillPaperShape(ctx, (c) => polyPath(c, [[40, 64], [59, 58], [63, 74], [43, 76]]), '#5C565B', {
    shadowBlur: 1.5,
    bevel: false,
  });
  fillPaperShape(ctx, (c) => polyPath(c, [[52, 74], [69, 71], [67, 84], [50, 84]]), '#DE9A6B', {
    shadowBlur: 1.5,
    bevel: false,
  });
  drawPivotedLeg(ctx, 50, 91, 11, 23, p.fBack, '#F3ECE0');
  drawPivotedLeg(ctx, 81, 91, 11, 23, p.fFront, '#F3ECE0');

  ctx.save();
  ctx.translate(81, 44);
  ctx.rotate(p.headRot);
  ctx.translate(-81, -44);

  fillPaperShape(ctx, (c) => polyPath(c, [[77, 29], [88, 12], [95, 30]]), '#5C565B', { shadowBlur: 3 });
  fillPaperShape(ctx, (c) => ellipsePath(c, 81, 41, 22, 19), '#F3ECE0', { shadowBlur: 5 });
  fillPaperShape(ctx, (c) => polyPath(c, [[61, 34], [78, 22], [83, 35], [65, 40]]), '#DE9A6B', {
    shadow: false,
    bevel: false,
  });
  fillPaperShape(ctx, (c) => polyPath(c, [[61, 32], [64, 12], [78, 27]]), '#EFE6D8', { shadowBlur: 3.5 });
  fillPaperShape(ctx, (c) => polyPath(c, [[65, 29], [67, 18], [74, 27]]), '#E8A39B', {
    shadow: false,
    bevel: false,
  });

  drawNeckwearAccessory(ctx, acc.neckwear, { x: 82, y: 61 }, team, pose);
  drawExpressiveEye(ctx, 87, 39, pose, { r: 3.6 });
  fillPaperShape(ctx, (c) => polyPath(c, [[96, 43], [102, 43], [99, 47]]), '#E38A84', {
    shadow: false,
    bevel: false,
  });
  ctx.save();
  ctx.strokeStyle = '#D3C5B4';
  ctx.lineWidth = 2;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(98, 46);
  ctx.lineTo(114, 43);
  ctx.moveTo(98, 49);
  ctx.lineTo(113, 50);
  ctx.stroke();
  ctx.restore();

  drawEyewearAccessory(ctx, acc.eyewear, { x: 88, y: 39 });
  drawHeadAccessory(ctx, acc.hat, acc.extra, { x: 80, y: 21 }, team, pose);
  ctx.restore();
  ctx.restore();
}

/** 5. ORANGUTAN */
function drawOrangutan(ctx, team, pose, acc) {
  const p = getLegAngles(pose);
  ctx.save();
  ctx.translate(p.bodyDx, p.bodyDy);

  drawBackAccessory(ctx, acc.extra, acc.neckwear, { x: 40, y: 60 }, team, pose);
  // Long shaggy back arm + legs
  drawPivotedLeg(ctx, 43, 86, 13, 26, p.bBack, '#9C4B28');
  drawPivotedLeg(ctx, 79, 86, 13, 26, p.bFront, '#9C4B28');

  // Shaggy burnt-sienna paper torso
  fillPaperShape(
    ctx,
    (c) =>
      polyPath(c, [
        [30, 62],
        [44, 45],
        [78, 46],
        [92, 62],
        [94, 86],
        [78, 97],
        [44, 97],
        [28, 85],
      ]),
    '#C45F32',
    { shadowBlur: 5, foldLine: { x1: 60, y1: 48, x2: 60, y2: 95 } }
  );
  fillPaperShape(ctx, (c) => ellipsePath(c, 64, 78, 19, 14), '#D97C4E', {
    shadowBlur: 2,
    bevel: false,
  });

  // Iconic long orangutan front arms!
  drawPivotedLeg(ctx, 48, 72, 12, 38, p.fBack * 0.85, '#B25229');
  drawPivotedLeg(ctx, 84, 72, 12, 38, p.fFront * 0.85, '#B25229');

  drawNeckwearAccessory(ctx, acc.neckwear, { x: 74, y: 58 }, team, pose);

  ctx.save();
  ctx.translate(76, 40);
  ctx.rotate(p.headRot);
  ctx.translate(-76, -40);

  // Shaggy orange hair crown & cheek flanges!
  fillPaperShape(ctx, (c) => ellipsePath(c, 76, 39, 25, 22), '#C45F32', { shadowBlur: 5 });
  fillPaperShape(ctx, (c) => ellipsePath(c, 67, 43, 12, 15), '#A94D25', {
    shadowBlur: 2,
    bevel: false,
  });
  // Warm tan face oval
  fillPaperShape(ctx, (c) => ellipsePath(c, 84, 41, 16, 15), '#E3B48A', { shadowBlur: 2.5 });
  // Snout highlight + smile
  fillPaperShape(ctx, (c) => ellipsePath(c, 92, 46, 9, 7), '#D4A074', {
    shadow: false,
    bevel: false,
  });
  fillPaperShape(ctx, (c) => ellipsePath(c, 94, 43, 2.2, 1.5), '#5E3824', {
    shadow: false,
    bevel: false,
  });
  drawExpressiveEye(ctx, 84, 37, pose, { r: 3.4 });

  drawEyewearAccessory(ctx, acc.eyewear, { x: 85, y: 37 });
  drawHeadAccessory(ctx, acc.hat, acc.extra, { x: 76, y: 18 }, team, pose);
  ctx.restore();
  ctx.restore();
}

/** 6. SLOTH */
function drawSloth(ctx, team, pose, acc) {
  const p = getLegAngles(pose);
  ctx.save();
  ctx.translate(p.bodyDx, p.bodyDy);

  drawBackAccessory(ctx, acc.extra, acc.neckwear, { x: 42, y: 65 }, team, pose);
  drawPivotedLeg(ctx, 42, 86, 13, 26, p.bBack, '#7F756B', '#EDE4D3');
  drawPivotedLeg(ctx, 78, 86, 13, 26, p.bFront, '#7F756B', '#EDE4D3');

  // Plump taupe-gray paper body
  fillPaperShape(ctx, (c) => ellipsePath(c, 58, 74, 30, 22), '#9C9186', {
    shadowBlur: 5,
    foldLine: { x1: 35, y1: 72, x2: 82, y2: 72 },
  });
  fillPaperShape(ctx, (c) => ellipsePath(c, 64, 80, 18, 12), '#C7BDB1', {
    shadow: false,
    bevel: false,
  });

  drawPivotedLeg(ctx, 50, 88, 13, 25, p.fBack, '#8F8479', '#EDE4D3');
  drawPivotedLeg(ctx, 84, 88, 13, 25, p.fFront, '#8F8479', '#EDE4D3');
  drawNeckwearAccessory(ctx, acc.neckwear, { x: 76, y: 60 }, team, pose);

  ctx.save();
  ctx.translate(80, 44);
  ctx.rotate(p.headRot);
  ctx.translate(-80, -44);

  // Round sloth head
  fillPaperShape(ctx, (c) => ellipsePath(c, 81, 42, 22, 19), '#9C9186', { shadowBlur: 5 });
  // Cream sloth face mask
  fillPaperShape(ctx, (c) => ellipsePath(c, 87, 44, 16, 14), '#EFE7D8', { shadowBlur: 2 });
  // Signature dark-taupe eye mask teardrop!
  fillPaperShape(ctx, (c) => ellipsePath(c, 86, 41, 9, 5.5, 0.2), '#756A5F', {
    shadow: false,
    bevel: false,
  });
  drawExpressiveEye(ctx, 88, 41, pose, { sleepy: true, r: 3.3 });
  // Cute round dark nose
  fillPaperShape(ctx, (c) => ellipsePath(c, 100, 44, 4.2, 3.2), '#4D423A', {
    shadow: false,
    bevel: false,
  });

  drawEyewearAccessory(ctx, acc.eyewear, { x: 89, y: 41 });
  drawHeadAccessory(ctx, acc.hat, acc.extra, { x: 80, y: 22 }, team, pose);
  ctx.restore();
  ctx.restore();
}

/** 7. ZEBRA */
function drawZebra(ctx, team, pose, acc) {
  const p = getLegAngles(pose);
  const isTumble = pose === 'tumble1' || pose === 'tumble2';
  ctx.save();
  ctx.translate(p.bodyDx, p.bodyDy);

  drawBackAccessory(ctx, acc.extra, acc.neckwear, { x: 40, y: 65 }, team, pose);
  drawPivotedLeg(ctx, 42, 84, 10, 30, p.bBack, '#DCD6CA', '#3E3B3B');
  drawPivotedLeg(ctx, 74, 84, 10, 30, p.bFront, '#DCD6CA', '#3E3B3B');

  // Tail with dark tuft
  const tailLift = isTumble ? -14 : pose === 'walk1' || pose === 'jump' ? -6 : 0;
  fillPaperShape(
    ctx,
    (c) => polyPath(c, [[35, 68], [21, 77 + tailLift], [24, 82 + tailLift], [37, 73]]),
    '#F2ECE0',
    { shadowBlur: 2 }
  );
  fillPaperShape(ctx, (c) => ellipsePath(c, 21, 80 + tailLift, 5, 4), '#3E3B3B', { shadowBlur: 2 });

  // Crisp ivory cardstock torso + torn charcoal stripes
  fillPaperShape(ctx, (c) => roundedRectPath(c, 33, 56, 52, 32, 14), '#F5EFE3', { shadowBlur: 5 });
  for (const sx of [42, 54, 66]) {
    fillPaperShape(
      ctx,
      (c) => polyPath(c, [[sx, 56], [sx + 6, 56], [sx + 3, 79], [sx - 1, 77]]),
      '#423E3E',
      { shadow: false, bevel: false }
    );
  }

  drawPivotedLeg(ctx, 49, 84, 10, 30, p.fBack, '#F5EFE3', '#3E3B3B');
  drawPivotedLeg(ctx, 80, 84, 10, 30, p.fFront, '#F5EFE3', '#3E3B3B');

  // Neck + upright mohawk mane + head
  ctx.save();
  ctx.translate(76, 60);
  ctx.rotate(p.headRot);
  ctx.translate(-76, -60);

  // Upright spiky paper mane
  fillPaperShape(
    ctx,
    (c) => polyPath(c, [[63, 54], [58, 30], [72, 22], [75, 56]]),
    '#3F3B3B',
    { shadowBlur: 2.5 }
  );
  fillPaperShape(ctx, (c) => polyPath(c, [[66, 62], [70, 26], [85, 29], [84, 64]]), '#F5EFE3', {
    shadowBlur: 4,
  });
  fillPaperShape(ctx, (c) => polyPath(c, [[69, 38], [82, 36], [82, 41], [69, 43]]), '#423E3E', {
    shadow: false,
    bevel: false,
  });
  drawNeckwearAccessory(ctx, acc.neckwear, { x: 76, y: 54 }, team, pose);

  // Ears
  fillPaperShape(ctx, (c) => polyPath(c, [[70, 25], [66, 12], [78, 22]]), '#F5EFE3', { shadowBlur: 2.5 });
  fillPaperShape(ctx, (c) => polyPath(c, [[70, 23], [69, 16], [75, 22]]), '#423E3E', {
    shadow: false,
    bevel: false,
  });

  // Zebra head + dark muzzle
  fillPaperShape(
    ctx,
    (c) => {
      c.moveTo(68, 24);
      c.quadraticCurveTo(80, 17, 96, 24);
      c.lineTo(109, 32);
      c.quadraticCurveTo(111, 42, 100, 44);
      c.lineTo(72, 40);
      c.closePath();
    },
    '#F5EFE3',
    { shadowBlur: 4.5 }
  );
  fillPaperShape(ctx, (c) => ellipsePath(c, 102, 37, 8, 6.5), '#474343', {
    shadow: false,
    bevel: false,
  });
  drawExpressiveEye(ctx, 86, 30, pose, { r: 3.3 });

  drawEyewearAccessory(ctx, acc.eyewear, { x: 87, y: 30 });
  drawHeadAccessory(ctx, acc.hat, acc.extra, { x: 80, y: 20 }, team, pose);
  ctx.restore();
  ctx.restore();
}

/** 8. ARMADILLO */
function drawArmadillo(ctx, team, pose, acc) {
  const p = getLegAngles(pose);
  ctx.save();
  ctx.translate(p.bodyDx, p.bodyDy);

  drawBackAccessory(ctx, acc.extra, acc.neckwear, { x: 46, y: 56 }, team, pose);

  // Armored segmented tail
  fillPaperShape(
    ctx,
    (c) => polyPath(c, [[29, 80], [11, 88], [15, 95], [33, 88]]),
    '#9A8876',
    { shadowBlur: 2.5 }
  );

  drawPivotedLeg(ctx, 40, 89, 12, 23, p.bBack, '#9C836E');
  drawPivotedLeg(ctx, 74, 89, 12, 23, p.bFront, '#9C836E');

  // Layered domed cardboard armor shell (3 overlapping shingle bands!)
  fillPaperShape(
    ctx,
    (c) => {
      c.arc(58, 86, 34, Math.PI, 0);
      c.quadraticCurveTo(92, 95, 58, 95);
      c.quadraticCurveTo(24, 95, 24, 86);
      c.closePath();
    },
    '#B59E88',
    { shadowBlur: 5 }
  );
  // Overlapping vertical armor shingle plates (authentic cut-paper bands!)
  for (const [bx, col] of [
    [39, '#9E8874'],
    [51, '#C4AE98'],
    [63, '#9E8874'],
  ]) {
    fillPaperShape(
      ctx,
      (c) => roundedRectPath(c, bx, 55, 11, 37, 4),
      col,
      { shadowBlur: 2.5, shadowX: 1.5, shadowY: 1 }
    );
  }

  drawPivotedLeg(ctx, 47, 91, 12, 22, p.fBack, '#B89D86');
  drawPivotedLeg(ctx, 80, 91, 12, 22, p.fFront, '#B89D86');
  drawNeckwearAccessory(ctx, acc.neckwear, { x: 84, y: 74 }, team, pose);

  ctx.save();
  ctx.translate(86, 68);
  ctx.rotate(p.headRot);
  ctx.translate(-86, -68);

  // Perky rabbit-like armadillo ears!
  fillPaperShape(ctx, (c) => ellipsePath(c, 84, 48, 5, 11, -0.25), '#C7AE98', { shadowBlur: 2.5 });
  fillPaperShape(ctx, (c) => ellipsePath(c, 77, 50, 5.5, 11.5, -0.4), '#D4BC9F', { shadowBlur: 3 });
  fillPaperShape(ctx, (c) => ellipsePath(c, 77, 51, 2.5, 6, -0.4), '#E8B8A8', {
    shadow: false,
    bevel: false,
  });

  // Pointy armadillo head + armored brow plate
  fillPaperShape(
    ctx,
    (c) => {
      c.moveTo(74, 62);
      c.quadraticCurveTo(85, 52, 102, 60);
      c.lineTo(116, 69);
      c.quadraticCurveTo(114, 78, 96, 78);
      c.lineTo(76, 77);
      c.closePath();
    },
    '#DFC8B0',
    { shadowBlur: 4 }
  );
  fillPaperShape(
    ctx,
    (c) => polyPath(c, [[77, 57], [96, 56], [92, 63], [76, 64]]),
    '#A6907C',
    { shadowBlur: 2 }
  );
  drawExpressiveEye(ctx, 93, 66, pose, { r: 3.1 });
  fillPaperShape(ctx, (c) => ellipsePath(c, 114, 70, 3.2, 2.6), '#5E493C', {
    shadow: false,
    bevel: false,
  });

  drawEyewearAccessory(ctx, acc.eyewear, { x: 94, y: 66 });
  drawHeadAccessory(ctx, acc.hat, acc.extra, { x: 85, y: 54 }, team, pose);
  ctx.restore();
  ctx.restore();
}

/** 9. FOX */
function drawFox(ctx, team, pose, acc) {
  const p = getLegAngles(pose);
  ctx.save();
  ctx.translate(p.bodyDx, p.bodyDy);

  drawBackAccessory(ctx, acc.extra, acc.neckwear, { x: 42, y: 66 }, team, pose);

  // Huge fluffy white-tipped paper fox tail!
  ctx.save();
  ctx.translate(36, 78);
  ctx.rotate(pose === 'tumble1' ? -0.58 : pose === 'tumble2' ? 0.35 : pose === 'walk1' ? -0.2 : pose === 'jump' ? -0.28 : 0);
  ctx.translate(-36, -78);
  fillPaperShape(
    ctx,
    (c) => {
      c.moveTo(35, 82);
      c.quadraticCurveTo(8, 72, 10, 48);
      c.quadraticCurveTo(22, 38, 36, 56);
      c.quadraticCurveTo(42, 68, 35, 82);
      c.closePath();
    },
    '#D96E38',
    { shadowBlur: 4 }
  );
  fillPaperShape(
    ctx,
    (c) => polyPath(c, [[10, 50], [18, 41], [27, 50], [17, 60]]),
    '#FAF3E6',
    { shadow: false, bevel: false }
  );
  ctx.restore();

  drawPivotedLeg(ctx, 43, 88, 10, 26, p.bBack, '#B85427', '#423632');
  drawPivotedLeg(ctx, 76, 88, 10, 26, p.bFront, '#B85427', '#423632');

  // Sleek rust-orange body + cream chest
  fillPaperShape(ctx, (c) => roundedRectPath(c, 33, 58, 54, 34, 16), '#DC713A', {
    shadowBlur: 5,
    foldLine: { x1: 38, y1: 72, x2: 82, y2: 72 },
  });
  fillPaperShape(ctx, (c) => ellipsePath(c, 74, 78, 15, 13, -0.2), '#FAF2E4', {
    shadowBlur: 2,
    bevel: false,
  });

  drawPivotedLeg(ctx, 49, 89, 10, 25, p.fBack, '#D46832', '#423632');
  drawPivotedLeg(ctx, 81, 89, 10, 25, p.fFront, '#D46832', '#423632');
  drawNeckwearAccessory(ctx, acc.neckwear, { x: 77, y: 61 }, team, pose);

  ctx.save();
  ctx.translate(80, 44);
  ctx.rotate(p.headRot);
  ctx.translate(-80, -44);

  // Tall pointed fox ears with dark tips
  fillPaperShape(ctx, (c) => polyPath(c, [[77, 30], [87, 10], [94, 29]]), '#BA5528', { shadowBlur: 3 });
  fillPaperShape(ctx, (c) => polyPath(c, [[84, 17], [87, 10], [90, 17]]), '#423632', {
    shadow: false,
    bevel: false,
  });

  // Angular fox head + cream cheeks
  fillPaperShape(
    ctx,
    (c) => polyPath(c, [[58, 42], [68, 24], [90, 26], [112, 43], [92, 56], [64, 54]]),
    '#E0763E',
    { shadowBlur: 5 }
  );
  fillPaperShape(
    ctx,
    (c) => polyPath(c, [[62, 45], [84, 41], [110, 44], [91, 56], [66, 54]]),
    '#FAF2E4',
    { shadow: false, bevel: false }
  );

  // Front ear
  fillPaperShape(ctx, (c) => polyPath(c, [[62, 31], [67, 9], [80, 27]]), '#DC713A', { shadowBlur: 3.5 });
  fillPaperShape(ctx, (c) => polyPath(c, [[66, 16], [67, 9], [72, 16]]), '#423632', {
    shadow: false,
    bevel: false,
  });
  fillPaperShape(ctx, (c) => polyPath(c, [[66, 28], [68, 19], [75, 27]]), '#F7E7D0', {
    shadow: false,
    bevel: false,
  });

  drawExpressiveEye(ctx, 86, 38, pose, { r: 3.4 });
  fillPaperShape(ctx, (c) => ellipsePath(c, 110, 43, 4.2, 3.3), '#382B25', {
    shadow: false,
    bevel: false,
  });

  drawEyewearAccessory(ctx, acc.eyewear, { x: 87, y: 38 });
  drawHeadAccessory(ctx, acc.hat, acc.extra, { x: 78, y: 23 }, team, pose);
  ctx.restore();
  ctx.restore();
}

/** 10. BEAR */
function drawBear(ctx, team, pose, acc) {
  const p = getLegAngles(pose);
  ctx.save();
  ctx.translate(p.bodyDx, p.bodyDy);

  drawBackAccessory(ctx, acc.extra, acc.neckwear, { x: 38, y: 60 }, team, pose);
  // Little pom-pom bear tail
  fillPaperShape(ctx, (c) => ellipsePath(c, 26, 78, 7, 7), '#6E4A35', { shadowBlur: 2.5 });

  drawPivotedLeg(ctx, 41, 86, 16, 27, p.bBack, '#64422E');
  drawPivotedLeg(ctx, 79, 86, 16, 27, p.bFront, '#64422E');

  // Big cozy kraft-cocoa bear body
  fillPaperShape(ctx, (c) => roundedRectPath(c, 25, 46, 72, 52, 24), '#855A3E', {
    shadowBlur: 5,
    foldLine: { x1: 35, y1: 68, x2: 88, y2: 68 },
  });
  fillPaperShape(ctx, (c) => ellipsePath(c, 64, 80, 22, 14), '#A67858', {
    shadowBlur: 2,
    bevel: false,
  });

  drawPivotedLeg(ctx, 49, 88, 16, 25, p.fBack, '#784F36');
  drawPivotedLeg(ctx, 86, 88, 16, 25, p.fFront, '#784F36');
  drawNeckwearAccessory(ctx, acc.neckwear, { x: 79, y: 60 }, team, pose);

  ctx.save();
  ctx.translate(82, 42);
  ctx.rotate(p.headRot);
  ctx.translate(-82, -42);

  // Round bear ears
  fillPaperShape(ctx, (c) => ellipsePath(c, 92, 23, 8, 8), '#6E4A35', { shadowBlur: 2.5 });
  fillPaperShape(ctx, (c) => ellipsePath(c, 69, 24, 8.5, 8.5), '#855A3E', { shadowBlur: 3 });
  fillPaperShape(ctx, (c) => ellipsePath(c, 69, 25, 4.2, 4.2), '#B98C6B', {
    shadow: false,
    bevel: false,
  });

  // Sturdy round bear head + tan muzzle
  fillPaperShape(ctx, (c) => ellipsePath(c, 83, 41, 24, 21), '#8C6044', { shadowBlur: 5 });
  fillPaperShape(ctx, (c) => ellipsePath(c, 100, 46, 11, 8.5), '#C79B74', {
    shadowBlur: 2,
    bevel: false,
  });
  fillPaperShape(ctx, (c) => ellipsePath(c, 106, 43, 4.8, 3.6), '#3A271E', {
    shadow: false,
    bevel: false,
  });
  drawExpressiveEye(ctx, 89, 36, pose, { r: 3.5 });

  drawEyewearAccessory(ctx, acc.eyewear, { x: 90, y: 36 });
  drawHeadAccessory(ctx, acc.hat, acc.extra, { x: 82, y: 20 }, team, pose);
  ctx.restore();
  ctx.restore();
}

export const ANIMAL_DRAWERS = {
  capybara: drawCapybara,
  giraffe: drawGiraffe,
  dog: drawDog,
  cat: drawCat,
  orangutan: drawOrangutan,
  sloth: drawSloth,
  zebra: drawZebra,
  armadillo: drawArmadillo,
  fox: drawFox,
  bear: drawBear,
};

/**
 * Draws any scrap species with its team colors & custom accessories onto a 128x128 canvas context.
 */
export function drawScrapToContext(ctx, species, team, pose = 'idle', accessories = null) {
  const drawer = ANIMAL_DRAWERS[species] || drawCapybara;
  const acc = { ...getDefaultAccessories(species), ...(accessories || {}) };
  drawer(ctx, team, pose, acc);
}
