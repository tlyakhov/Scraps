import { makeCanvasTexture } from './paperPrimitives.js';
import { drawScrapToContext, SCRAP_POSES } from './animalArt.js';

/**
 * Generates all 7 pose Phaser textures for one customized Scrap instance.
 * Texture keys: `${prefix}_${pose}`
 */
export function buildScrapPoseTextures(scene, prefix, species, teamPalette, accessories) {
  for (const pose of SCRAP_POSES) {
    makeCanvasTexture(scene, `${prefix}_${pose}`, 128, 128, (ctx) => {
      drawScrapToContext(ctx, species, teamPalette, pose, accessories);
    });
  }
}

/**
 * Renders a live paper-cutout preview of a customized Scrap directly into a DOM <canvas>.
 */
export function renderScrapPreviewCanvas(canvas, species, teamPalette, accessories) {
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.save();
  const scale = Math.min(canvas.width / 128, canvas.height / 128);
  ctx.scale(scale, scale);
  drawScrapToContext(ctx, species, teamPalette, 'idle', accessories);
  ctx.restore();
}
