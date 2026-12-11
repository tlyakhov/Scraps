import { modularAssets } from './modularAssetLoader.js';
import { getDefaultAccessories } from './accessories.js';

/**
 * Renders a live paper-cutout preview of a customized modular Scrap (bipedal or quadruped)
 * directly into an HTML5 <canvas> using the exact same loaded SVG/PNG assets!
 */
export function renderScrapPreviewCanvas(canvas, species, teamId, accessories) {
  if (!canvas || !modularAssets.loaded) return;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  const spec = modularAssets.getScrapSpec(species);
  if (!spec) return;
  const rig = spec.rig;
  const hull = modularAssets.getScrapCollision(species);
  const acc = { ...getDefaultAccessories(species), ...(accessories || {}) };
  const teamKey = teamId === 'teamB' ? 'teamB' : 'teamA';

  ctx.save();
  // Auto-fit preview neatly inside canvas while keeping distinct species proportions visible!
  const pad = 16;
  const artW = hull ? Math.max(78, hull.width + 26) : 112;
  const artH = hull ? Math.max(88, hull.height + 34) : 118;
  const fitScale = Math.min((canvas.width - pad) / artW, (canvas.height - pad) / artH);
  const cx = hull ? hull.pivotX : 64;
  const cy = hull ? hull.pivotY - 5 : 64;

  ctx.translate(canvas.width * 0.5, canvas.height * 0.54);
  ctx.scale(fitScale, fitScale);
  ctx.translate(-cx, -cy);

  const drawKey = (texKey, lx, ly, ox = 0.5, oy = 0.5) => {
    const src = modularAssets.getCanvas(texKey);
    if (!src) return;
    const dw = src.width / 2;
    const dh = src.height / 2;
    ctx.drawImage(src, lx - dw * ox, ly - dh * oy, dw, dh);
  };

  const drawAcc = (slot, itemId, lx, ly, ox = 0.5, oy = 0.5) => {
    if (!itemId || itemId === 'none') return;
    const frames = modularAssets.getFrames(`mod_acc_${slot}_${itemId}_${teamKey}`);
    if (frames.length) drawKey(frames[0], lx, ly, ox, oy);
  };

  const backA = rig.anchors.back;
  const neckA = rig.anchors.neck;
  const hp = rig.headPos;

  // 1. Back accessories
  if (acc.neckwear === 'cape') drawAcc('neckwear', 'cape', backA[0] - 8, backA[1] + 2, 0.72, 0.35);
  if (acc.extra === 'backpack') drawAcc('extra', 'backpack', backA[0] - 4, backA[1], 0.5, 0.5);
  if (acc.extra === 'wings') drawAcc('extra', 'wings', backA[0] - 6, backA[1] - 6, 0.78, 0.65);

  // 2. Tail
  if (spec.parts.tail && rig.tailPos) {
    drawKey(`mod_scrap_${species}_tail`, rig.tailPos[0], rig.tailPos[1], 0.85, 0.82);
  }

  // 3. Limbs + Body (Bipedal vs Quadruped)
  if (spec.locomotion === 'bipedal') {
    if (spec.parts.armBack && rig.arms?.back) {
      drawKey(`mod_scrap_${species}_armBack`, rig.arms.back[0], rig.arms.back[1], 0.5, 0.12);
    }
    drawKey(`mod_scrap_${species}_legBack`, rig.legs.back[0], rig.legs.back[1], 0.5, 0.14);
    drawKey(`mod_scrap_${species}_body`, rig.bodyPos[0], rig.bodyPos[1], 0.5, 0.5);
    drawKey(`mod_scrap_${species}_legFront`, rig.legs.front[0], rig.legs.front[1], 0.5, 0.14);
  } else {
    drawKey(`mod_scrap_${species}_legBack`, rig.legs.bBack[0], rig.legs.bBack[1], 0.5, 0.14);
    drawKey(`mod_scrap_${species}_legBack`, rig.legs.bFront[0], rig.legs.bFront[1], 0.5, 0.14);
    drawKey(`mod_scrap_${species}_body`, rig.bodyPos[0], rig.bodyPos[1], 0.5, 0.5);
    drawKey(`mod_scrap_${species}_legFront`, rig.legs.fBack[0], rig.legs.fBack[1], 0.5, 0.14);
    drawKey(`mod_scrap_${species}_legFront`, rig.legs.fFront[0], rig.legs.fFront[1], 0.5, 0.14);
  }

  // 4. Neckwear
  if (acc.neckwear && acc.neckwear !== 'none' && acc.neckwear !== 'cape') {
    drawAcc('neckwear', acc.neckwear, neckA[0], neckA[1], 0.56, 0.36);
  }

  // 5. Head + Face + Eyewear + Head Extra + Hat
  drawKey(`mod_scrap_${species}_head`, hp[0], hp[1], 0.5, 0.5);
  const fo = rig.faceOffset || [4, 2];
  const faceFrames = modularAssets.getFrames(`mod_scrap_${species}_face_idle`);
  if (faceFrames.length) drawKey(faceFrames[0], hp[0] + fo[0], hp[1] + fo[1], 0.5, 0.5);

  if (acc.eyewear && acc.eyewear !== 'none') {
    const ea = rig.anchors.eye;
    drawAcc('eyewear', acc.eyewear, hp[0] + ea[0], hp[1] + ea[1], 0.5, 0.48);
  }

  const ha = rig.anchors.hat;
  if (acc.extra === 'bandaid') drawAcc('extra', 'bandaid', hp[0] + ha[0] - 6, hp[1] + ha[1] + 9, 0.5, 0.5);
  else if (acc.extra === 'flower') drawAcc('extra', 'flower', hp[0] + ha[0] - 10, hp[1] + ha[1] + 2, 0.5, 0.5);
  else if (acc.extra === 'yuzu' && (!acc.hat || acc.hat === 'none')) {
    drawAcc('extra', 'yuzu', hp[0] + ha[0], hp[1] + ha[1] - 5, 0.5, 0.5);
  }

  if (acc.hat && acc.hat !== 'none') {
    drawAcc('hat', acc.hat, hp[0] + ha[0], hp[1] + ha[1] + 2, 0.5, 0.86);
  }

  // 6. Bipedal front arm over torso
  if (spec.locomotion === 'bipedal' && spec.parts.armFront && rig.arms?.front) {
    drawKey(`mod_scrap_${species}_armFront`, rig.arms.front[0], rig.arms.front[1], 0.5, 0.12);
  }

  ctx.restore();
}
