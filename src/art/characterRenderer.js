'use strict';

import { modularAssets } from './modularAssetLoader.js';
import { getDefaultAccessories } from './accessories.js';
import { QUADRUPED_SIT_CONFIG } from '../game/constants.js';

/**
 * Renders a customized modular Scrap into an HTML5 <canvas> using the exact same
 * loaded SVG/PNG assets, bipedal/quadruped articulation, multi-frame facial expressions,
 * fashion outfits, animated accessories, white hurt hit flash, and optional collision hull overlay!
 *
 * Used both by the Team Manager Wardrobe Preview (static idle) and the 60fps Scrap Debug Showcase!
 */
export function renderCharacterAnimatedCanvas(canvas, species, teamId, accessories, animOpts = null) {
  if (!canvas || !modularAssets.loaded) return;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  const spec = modularAssets.getCharacterSpec(species);
  if (!spec) return;
  const rig = spec.rig;
  const hull = modularAssets.getCharacterCollision(species);
  const acc = { ...getDefaultAccessories(species), ...(accessories || {}) };
  const teamKey =
    teamId === 'teamB' || teamId === 'teamC' || teamId === 'teamD' ? teamId : 'teamA';

  const mode = animOpts?.mode || 'idle'; // idle | walk | jump | tumble | shoot | hurt
  const t = animOpts?.timeSec || 0;
  const flashWhite = !!animOpts?.flashWhite;
  const showHull = !!animOpts?.showHull;

  const walkPhase = t * 7.5;
  const tumblePhase = t * 6.0;
  const locomotion = spec.locomotion || 'quadruped';
  const gait = spec.gait || 'trot';

  // Compute exact same pose articulation as in-game ScrapRig!
  let headRot = 0;
  let tailRot = 0;
  let hatBounce = 0;
  let bodyTilt = 0;
  let bodyBobY = 0;
  let capeSway = Math.sin(t * 3.8) * 0.05;

  let legF = 0, legB = 0, armF = 0, armB = 0;
  let elbowF = -0.55, elbowB = -0.5;
  let bBack = 0, bFront = 0, fBack = 0, fFront = 0;

  const isHurt = mode === 'hurt';
  const idleBreath = mode === 'idle' && animOpts ? Math.sin(t * 4.0) : 0;
  const idleTailWave = mode === 'idle' && animOpts ? Math.sin(t * 5.6) : 0;

  const effectiveMode = isHurt ? 'hurt' : mode;
  if (locomotion === 'bipedal') {
    const isKangaroo = gait === 'roo_hop';
    const isSloth = gait === 'slow_waddle';
    const isBear = gait === 'stomp';

    switch (effectiveMode) {
      case 'tumble': {
        const s = Math.sin(tumblePhase * Math.PI);
        const c = Math.cos(tumblePhase * Math.PI);
        legF = -0.95 + s * 0.45;
        legB = 0.95 - s * 0.45;
        armF = -2.1 + c * 0.6;
        armB = -1.65 - c * 0.6;
        elbowF = -0.65 - s * 0.28;
        elbowB = -0.58 + s * 0.28;
        headRot = s * 0.22;
        hatBounce = -5.5;
        bodyTilt = t * 5.2;
        capeSway = 0.42 + s * 0.2;
        break;
      }
      case 'jump':
        legF = -0.58;
        legB = 0.66;
        armF = isSloth ? -1.25 : -1.85;
        armB = isSloth ? -0.95 : -1.48;
        elbowF = isKangaroo ? -0.78 : -0.52;
        elbowB = isKangaroo ? -0.72 : -0.46;
        headRot = -0.09;
        hatBounce = -3.8;
        bodyBobY = -Math.abs(Math.sin(t * 3.6)) * 18;
        capeSway = 0.28;
        break;
      case 'walk': {
        const freq = isSloth ? 0.68 : isBear ? 0.85 : isKangaroo ? 1.1 : 1.0;
        const stride = Math.sin(walkPhase * Math.PI * freq);
        const legAmp = isSloth ? 0.44 : isBear ? 0.56 : isKangaroo ? 0.68 : 0.62;
        const armAmp = isKangaroo ? 0.64 : isSloth ? 0.56 : 0.54;
        const armBias = isSloth ? -0.18 : isKangaroo ? 0.08 : 0.12;
        const baseBend = isKangaroo ? 0.82 : isSloth ? 0.34 : 0.46;
        // Opposite-phase bipedal swing with dynamic forward elbow bend
        legF = stride * legAmp;
        legB = -stride * legAmp;
        armF = armBias - stride * armAmp;
        armB = armBias + stride * armAmp;
        elbowF = -(baseBend + Math.max(0, stride) * 0.42);
        elbowB = -(baseBend + Math.max(0, -stride) * 0.42);
        headRot = stride * (isKangaroo ? 0.07 : 0.05);
        bodyTilt = stride * (isKangaroo ? 0.08 : isBear ? 0.07 : 0.06);
        tailRot = isKangaroo ? -stride * 0.24 : 0;
        bodyBobY = -Math.abs(stride) * (isKangaroo ? 6.5 : 5);
        hatBounce = -Math.abs(stride) * (isBear ? 2.8 : isKangaroo ? 2.6 : 2.0);
        capeSway = 0.14 + stride * 0.08;
        break;
      }
      case 'shoot': {
        const aimSweep = -0.35 + Math.sin(t * 2.2) * 0.55;
        const targetArm = aimSweep - Math.PI * 0.5;
        legF = -0.18;
        legB = 0.22;
        armF = targetArm + 0.22;
        elbowF = -0.24;
        armB = targetArm + 0.36;
        elbowB = -0.30;
        headRot = aimSweep * 0.25;
        hatBounce = -1.5;
        break;
      }
      case 'hurt':
        headRot = Math.sin(t * 28) * 0.15;
        armF = -0.95 + Math.sin(t * 32) * 0.24;
        elbowF = -0.78;
        armB = -0.78 - Math.sin(t * 32) * 0.24;
        elbowB = -0.72;
        hatBounce = -3.0;
        bodyTilt = Math.sin(t * 22) * 0.08;
        break;
      default: {
        const armIdleBias = isSloth ? -0.14 : isKangaroo ? 0.16 : 0.18;
        const elbowIdleBias = isKangaroo ? -1.04 : isSloth ? -0.44 : -0.60;
        armF = armIdleBias + idleBreath * (isKangaroo ? 0.09 : 0.08);
        armB = armIdleBias - 0.22 - idleBreath * 0.07;
        elbowF = elbowIdleBias - idleBreath * 0.06;
        elbowB = elbowIdleBias + 0.08 + idleBreath * 0.05;
        headRot = idleBreath * 0.048;
        tailRot = idleTailWave * (isKangaroo ? 0.12 : 0.14);
        bodyBobY = 0;
        break;
      }
    }
  } else {
    const isWaddle = gait === 'waddle';
    const isScurry = gait === 'scurry';
    const isStride = gait === 'stride';

    switch (effectiveMode) {
      case 'tumble': {
        const s = Math.sin(tumblePhase * Math.PI);
        bBack = 1.15 + s * 0.25;
        bFront = -1.25 - s * 0.2;
        fBack = 1.2 - s * 0.25;
        fFront = -1.05 + s * 0.28;
        headRot = s * 0.2;
        tailRot = -0.55 + s * 0.35;
        hatBounce = -5.5;
        bodyTilt = t * 5.2;
        capeSway = 0.42 + s * 0.2;
        break;
      }
      case 'jump':
        bBack = 0.72;
        bFront = -0.68;
        fBack = 0.62;
        fFront = -0.78;
        headRot = -0.09;
        tailRot = -0.32;
        hatBounce = -3.5;
        bodyBobY = -Math.abs(Math.sin(t * 3.6)) * 18;
        capeSway = 0.28;
        break;
      case 'walk': {
        const freq = isScurry ? 1.45 : isWaddle ? 0.92 : isStride ? 0.85 : 1.05;
        const amp = isWaddle ? 0.36 : isScurry ? 0.52 : isStride ? 0.42 : 0.5;
        const stride = Math.sin(walkPhase * Math.PI * freq);
        bBack = -stride * amp;
        bFront = stride * amp;
        fBack = stride * (amp * 1.05);
        fFront = -stride * (amp * 1.05);
        headRot = stride * (isWaddle ? 0.035 : isStride ? 0.07 : 0.05);
        bodyTilt = isWaddle ? stride * 0.055 : stride * 0.035;
        bodyBobY = -Math.abs(stride) * 5;
        tailRot = -stride * 0.28;
        hatBounce = -Math.abs(stride) * (isWaddle ? 1.4 : 2.0);
        capeSway = 0.14 + stride * 0.08;
        break;
      }
      case 'shoot': {
        const aimSweep = -0.35 + Math.sin(t * 2.2) * 0.55;
        const sitTilt = QUADRUPED_SIT_CONFIG.TILT_RAD;
        bodyTilt = sitTilt;
        bodyBobY = hull && hull.sitFootY ? -(hull.sitFootY - hull.footY) : -6;
        bBack = QUADRUPED_SIT_CONFIG.HIND_BACK_ROT_RAD;
        fBack = QUADRUPED_SIT_CONFIG.HIND_FRONT_ROT_RAD;
        tailRot = QUADRUPED_SIT_CONFIG.TAIL_LIFT_ROT_RAD;
        fFront = aimSweep - Math.PI * 0.5 - sitTilt;
        bFront = fFront + QUADRUPED_SIT_CONFIG.FRONT_PAW_SUPPORT_OFFSET_RAD;
        headRot =
          QUADRUPED_SIT_CONFIG.HEAD_COUNTER_TILT_RAD +
          aimSweep * QUADRUPED_SIT_CONFIG.HEAD_AIM_FOLLOW_SCALE;
        hatBounce = -1.5;
        break;
      }
      case 'hurt':
        headRot = Math.sin(t * 28) * 0.14;
        hatBounce = -3.0;
        bodyTilt = Math.sin(t * 22) * 0.07;
        break;
      default:
        headRot = idleBreath * 0.045;
        tailRot = idleTailWave * 0.18;
        bodyBobY = 0;
        break;
    }
  }

  let faceState = 'idle';
  let faceFrameIdx = 0;
  switch (effectiveMode) {
    case 'hurt':
      faceState = 'hurt';
      faceFrameIdx = Math.floor(t * 7.5) % 3;
      break;
    case 'shoot':
      faceState = 'shoot';
      faceFrameIdx = Math.floor(t * 4.5) % 2;
      break;
    case 'jump':
    case 'tumble':
      faceState = 'shock';
      faceFrameIdx = Math.floor(t * 6.5) % 2;
      break;
    default: {
      faceState = 'idle';
      const blinkCycle = t % 2.8;
      faceFrameIdx = animOpts && blinkCycle > 2.62 ? 1 : 0;
      break;
    }
  }

  // Fit preview cleanly inside canvas
  const pad = 20;
  const artW = hull ? Math.max(82, hull.width + 28) : 114;
  const artH = hull ? Math.max(92, hull.height + 36) : 120;
  const fitScale = Math.min((canvas.width - pad) / artW, (canvas.height - pad) / artH);
  const cx = hull ? hull.pivotX : 64;
  const cy = hull ? hull.pivotY - 4 : 64;

  // Render into an offscreen scratch canvas when white hit flash is active so source-atop tints cleanly!
  let targetCtx = ctx;
  let scratch = null;
  if (flashWhite) {
    scratch = document.createElement('canvas');
    scratch.width = canvas.width;
    scratch.height = canvas.height;
    targetCtx = scratch.getContext('2d');
  }

  targetCtx.save();
  targetCtx.translate(canvas.width * 0.5, canvas.height * 0.56 + bodyBobY * fitScale);
  targetCtx.scale(fitScale, fitScale);
  targetCtx.rotate(bodyTilt);
  targetCtx.translate(-cx, -cy);

  const drawKey = (texKey, lx, ly, ox = 0.5, oy = 0.5, sx = 1, sy = sx, rot = 0) => {
    const src = modularAssets.getCanvas(texKey);
    if (!src) return;
    const dw = (src.width / 2) * sx;
    const dh = (src.height / 2) * sy;
    targetCtx.save();
    targetCtx.translate(lx, ly);
    if (rot) targetCtx.rotate(rot);
    targetCtx.drawImage(src, -dw * ox, -dh * oy, dw, dh);
    targetCtx.restore();
  };

  const drawAcc = (slot, itemId, lx, ly, ox = 0.5, oy = 0.5, sx = 1, sy = sx, rot = 0, fps = 0) => {
    if (!itemId || itemId === 'none') return;
    const frames = modularAssets.getFrames(`mod_acc_${slot}_${itemId}_${teamKey}`);
    if (!frames.length) return;
    const idx = frames.length > 1 && fps > 0 ? Math.floor(t * fps) % frames.length : 0;
    drawKey(frames[idx], lx, ly, ox, oy, sx, sy, rot);
  };

  const backA = rig.anchors.back;
  const neckA = rig.anchors.neck;
  const outfitA = rig.anchors.outfit || rig.bodyPos;
  const hp = rig.headPos;

  // 1. Back accessories (Hero Cape anchored at neck, Backpack, Flapping Origami Wings)
  if (acc.neckwear === 'cape') {
    drawAcc('neckwear', 'cape', neckA[0] - 4, neckA[1] - 1, 0.84, 0.21, 1, 1, capeSway, 4.5);
  }
  if (acc.extra === 'backpack') drawAcc('extra', 'backpack', backA[0] - 4, backA[1], 0.5, 0.5);
  if (acc.extra === 'wings') drawAcc('extra', 'wings', backA[0] - 6, backA[1] - 6, 0.78, 0.65, 1, 1, 0, 5.5);

  // 2. Tail (uses per-species tailOrigin tucked cleanly inside the rear body!)
  if (spec.parts.tail && rig.tailPos) {
    const to = rig.tailOrigin || [0.85, 0.82];
    drawKey(`mod_character_${species}_tail`, rig.tailPos[0], rig.tailPos[1], to[0], to[1], 1, 1, tailRot);
  }

  const drawBipedArm = (upperKey, foreKey, sx, sy, upperRot, elbowRot) => {
    const elbowOff = rig.arms?.elbowOffset ?? 14;
    targetCtx.save();
    targetCtx.translate(sx, sy);
    if (upperRot) targetCtx.rotate(upperRot);
    drawKey(upperKey, 0, 0, 0.5, 0.22, 1, 1, 0);
    if (foreKey) {
      drawKey(foreKey, 0, elbowOff, 0.5, 0.19, 1, 1, elbowRot);
    }
    targetCtx.restore();
  };

  // 3. Limbs + Body (Bipedal vs Quadruped — legs stay planted during idle breathing!)
  const bodyScaleX = 1 + idleBreath * 0.018;
  const bodyScaleY = 1 - idleBreath * 0.024;
  if (locomotion === 'bipedal') {
    if (spec.parts.armBack && rig.arms?.back) {
      drawBipedArm(
        `mod_character_${species}_armBack`,
        spec.parts.forearmBack ? `mod_character_${species}_forearmBack` : null,
        rig.arms.back[0],
        rig.arms.back[1] + idleBreath * 1.1,
        armB,
        elbowB
      );
    }
    drawKey(`mod_character_${species}_legBack`, rig.legs.back[0], rig.legs.back[1], 0.5, 0.14, 1, 1, legB);
    drawKey(`mod_character_${species}_body`, rig.bodyPos[0], rig.bodyPos[1] + idleBreath * 1.1, 0.5, 0.5, bodyScaleX, bodyScaleY);
    drawKey(`mod_character_${species}_legFront`, rig.legs.front[0], rig.legs.front[1], 0.5, 0.14, 1, 1, legF);
  } else {
    drawKey(`mod_character_${species}_legBack`, rig.legs.bBack[0], rig.legs.bBack[1], 0.5, 0.14, 1, 1, bBack);
    drawKey(`mod_character_${species}_legBack`, rig.legs.bFront[0], rig.legs.bFront[1], 0.5, 0.14, 1, 1, bFront);
    drawKey(`mod_character_${species}_body`, rig.bodyPos[0], rig.bodyPos[1] + idleBreath * 1.1, 0.5, 0.5, bodyScaleX, bodyScaleY);
    drawKey(`mod_character_${species}_legFront`, rig.legs.fBack[0], rig.legs.fBack[1], 0.5, 0.14, 1, 1, fBack);
    drawKey(`mod_character_${species}_legFront`, rig.legs.fFront[0], rig.legs.fFront[1], 0.5, 0.14, 1, 1, fFront);
  }

  // 3b. Torso Fashion Outfit (prefer species-tailored 1:1 body-locked variant!)
  if (acc.outfit && acc.outfit !== 'none') {
    const speciesOutfitFrames = modularAssets.getFrames(
      `mod_acc_outfit_${species}_${acc.outfit}_${teamKey}`
    );
    if (speciesOutfitFrames.length) {
      drawKey(
        speciesOutfitFrames[0],
        rig.bodyPos[0],
        rig.bodyPos[1] + idleBreath * 1.1,
        0.5,
        0.5,
        bodyScaleX,
        bodyScaleY
      );
    } else {
      const sx = (locomotion === 'bipedal' ? 1.28 : 1.12) * bodyScaleX;
      const sy = (locomotion === 'bipedal' ? 0.96 : 0.88) * bodyScaleY;
      drawAcc('outfit', acc.outfit, outfitA[0], outfitA[1] + idleBreath * 1.1, 0.5, 0.5, sx, sy);
    }
  }

  // 4. Neckwear (including front collar & gold clasp for Hero Cape!)
  if (acc.neckwear && acc.neckwear !== 'none') {
    const neckItem = acc.neckwear === 'cape' ? 'cape_collar' : acc.neckwear;
    drawAcc('neckwear', neckItem, neckA[0], neckA[1] + idleBreath * 1.3, 0.56, 0.36, 1, 1, 0, neckItem === 'knit_scarf' ? 3.5 : 0);
  }

  // 5. Enlarged Head + Bold Species Face + Head Extra + Hat
  const headScale = rig.headScale || 1.28;
  const faceScale = rig.faceScale ?? 1.0;
  const headLift = rig.headLift || -5;
  targetCtx.save();
  targetCtx.translate(hp[0], hp[1] + headLift + idleBreath * 1.6);
  targetCtx.rotate(headRot);
  targetCtx.scale(headScale, headScale);

  drawKey(`mod_character_${species}_head`, 0, 0, 0.5, 0.5);
  const fo = rig.faceOffset || [4, 2];
  const faceFrames = modularAssets.getFrames(`mod_character_${species}_face_${faceState}`);
  if (faceFrames.length) {
    drawKey(faceFrames[faceFrameIdx % faceFrames.length], fo[0], fo[1], 0.5, 0.5, faceScale, faceScale);
  }

  const ha = rig.anchors.hat;
  if (acc.extra === 'bandaid') drawAcc('extra', 'bandaid', ha[0] - 6, ha[1] + 9 + hatBounce, 0.5, 0.5);
  else if (acc.extra === 'flower') drawAcc('extra', 'flower', ha[0] - 10, ha[1] + 2 + hatBounce, 0.5, 0.5);

  if (acc.hat && acc.hat !== 'none') {
    drawAcc('hat', acc.hat, ha[0], ha[1] + 2 + hatBounce, 0.5, 0.86, 1, 1, 0, 12);
  }
  targetCtx.restore();

  // 6. Bipedal articulated 2-segment front arm over torso
  if (locomotion === 'bipedal' && spec.parts.armFront && rig.arms?.front) {
    drawBipedArm(
      `mod_character_${species}_armFront`,
      spec.parts.forearmFront ? `mod_character_${species}_forearmFront` : null,
      rig.arms.front[0],
      rig.arms.front[1] + idleBreath * 1.1,
      armF,
      elbowF
    );
  }

  targetCtx.restore();

  // White damage flash composite if active!
  if (flashWhite && scratch) {
    targetCtx.save();
    targetCtx.globalCompositeOperation = 'source-atop';
    targetCtx.fillStyle = '#FFFFFF';
    targetCtx.fillRect(0, 0, scratch.width, scratch.height);
    targetCtx.restore();
    ctx.drawImage(scratch, 0, 0);
  }

  // Optional Collision Hull Debug Overlay (visualizes pixel-measured art collision slices!)
  if (showHull && hull) {
    ctx.save();
    ctx.translate(canvas.width * 0.5, canvas.height * 0.56);
    ctx.scale(fitScale, fitScale);
    ctx.translate(-cx, -cy);

    ctx.strokeStyle = 'rgba(214, 90, 71, 0.85)';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(hull.minX, hull.minY, hull.width, hull.height);

    // Foot stance line
    ctx.strokeStyle = '#2E6F8E';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(hull.pivotX - hull.stanceHalfW, hull.footY);
    ctx.lineTo(hull.pivotX + hull.stanceHalfW, hull.footY);
    ctx.stroke();

    // Horizontal collision slices
    ctx.fillStyle = 'rgba(46, 111, 142, 0.9)';
    for (const sl of hull.slices) {
      const py = hull.footY - sl.yFromFeet;
      ctx.fillRect(hull.pivotX + sl.left - 2, py - 2, 4, 4);
      ctx.fillRect(hull.pivotX + sl.right - 2, py - 2, 4, 4);
    }
    ctx.restore();
  }
}

/**
 * Static idle preview helper used by the Team Manager Scrap Wardrobe.
 */
export function renderCharacterPreviewCanvas(canvas, species, teamId, accessories) {
  renderCharacterAnimatedCanvas(canvas, species, teamId, accessories, null);
}
