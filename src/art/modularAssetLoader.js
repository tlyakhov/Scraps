import { TEAMS } from '../game/constants.js';
import { getPaperGrainCanvas } from './paperPrimitives.js';

/**
 * Loads modular SVG & PNG assets declared in assets/manifest.json,
 * supports team-color SVG tokens ({{TEAM_COLOR}}, {{TEAM_DARK}}),
 * applies optional subtle cardstock paper grain on rasterization,
 * and registers crisp 2x textures into Phaser 4 + HTML preview cache.
 */
class ModularAssetRegistry {
  constructor() {
    this.manifest = null;
    this.loaded = false;
    this.loadPromise = null;
    this.canvasCache = new Map(); // key -> HTMLCanvasElement
    this.svgTextCache = new Map(); // url -> raw svg string
    this.frameBanks = new Map(); // bankId -> [texKey0, texKey1, ...]
    this.registeredInScene = new WeakSet();
  }

  async ensureLoaded(scene = null) {
    if (!this.loadPromise) {
      this.loadPromise = this._loadEverything();
    }
    await this.loadPromise;
    if (scene && !this.registeredInScene.has(scene)) {
      this.registerAllInPhaser(scene);
      this.registeredInScene.add(scene);
    }
    return this.manifest;
  }

  async _loadEverything() {
    const resp = await fetch('assets/manifest.json');
    if (!resp.ok) throw new Error(`Failed to load assets/manifest.json: ${resp.status}`);
    this.manifest = await resp.json();

    const tasks = [];

    const loadAssetToKey = (texKey, url, opts = {}) => {
      tasks.push(this._loadSingleAsset(texKey, url, opts));
    };

    // 1. All 10 modular Scrap species (parts + multi-frame animated faces)
    for (const [species, spec] of Object.entries(this.manifest.scraps)) {
      for (const [partName, url] of Object.entries(spec.parts)) {
        if (!url) continue;
        const key = `mod_scrap_${species}_${partName}`;
        loadAssetToKey(key, url, { grain: true, scale: 2 });
        this.frameBanks.set(key, [key]);
      }

      for (const [exprName, urls] of Object.entries(spec.faces)) {
        const bankKeys = [];
        urls.forEach((url, idx) => {
          const key = `mod_scrap_${species}_face_${exprName}_${idx}`;
          bankKeys.push(key);
          loadAssetToKey(key, url, { grain: false, scale: 2 });
        });
        this.frameBanks.set(`mod_scrap_${species}_face_${exprName}`, bankKeys);
      }
    }

    // 2. Modular accessories (both teamA & teamB palettes if SVG uses team tokens!)
    for (const [slot, items] of Object.entries(this.manifest.accessories)) {
      for (const [itemId, urls] of Object.entries(items)) {
        for (const teamKey of Object.keys(TEAMS)) {
          const team = TEAMS[teamKey];
          const bankKeys = [];
          urls.forEach((url, idx) => {
            const key = `mod_acc_${slot}_${itemId}_${teamKey}_${idx}`;
            bankKeys.push(key);
            loadAssetToKey(key, url, {
              grain: slot !== 'eyewear',
              scale: 2,
              tokens: {
                '{{TEAM_COLOR}}': team.color,
                '{{TEAM_DARK}}': team.colorDark,
              },
            });
          });
          this.frameBanks.set(`mod_acc_${slot}_${itemId}_${teamKey}`, bankKeys);
        }
      }
    }

    // 3. Field elements: sun, clouds, terrain props, marine life, FX
    const field = this.manifest.field;

    // Sun
    const sunKeys = [];
    field.sun.forEach((url, idx) => {
      const key = `mod_field_sun_${idx}`;
      sunKeys.push(key);
      loadAssetToKey(key, url, { grain: true, scale: 1.5 });
    });
    this.frameBanks.set('mod_field_sun', sunKeys);

    // Clouds
    const cloudKeys = [];
    field.clouds.forEach((url, idx) => {
      const key = `mod_field_cloud_${idx}`;
      cloudKeys.push(key);
      loadAssetToKey(key, url, { grain: true, scale: 1.25 });
    });
    this.frameBanks.set('mod_field_cloud', cloudKeys);

    // Terrain props (boulders, trees, bushes, mushrooms, flowers, fossils)
    for (const [propName, urls] of Object.entries(field.terrain)) {
      const keys = [];
      urls.forEach((url, idx) => {
        const key = `mod_terrain_${propName}_${idx}`;
        keys.push(key);
        loadAssetToKey(key, url, { grain: propName !== 'fossil', scale: 1.5 });
      });
      this.frameBanks.set(`mod_terrain_${propName}`, keys);
    }

    // Marine life (fish x4, dolphin, shark — each with multi-frame swimming!)
    for (const [creatureName, urls] of Object.entries(field.marine)) {
      const keys = [];
      urls.forEach((url, idx) => {
        const key = `mod_marine_${creatureName}_${idx}`;
        keys.push(key);
        loadAssetToKey(key, url, { grain: true, scale: 1.5 });
      });
      this.frameBanks.set(`mod_marine_${creatureName}`, keys);
    }

    // FX & UI indicators
    for (const [fxName, urls] of Object.entries(field.fx)) {
      const keys = [];
      urls.forEach((url, idx) => {
        const key = `mod_fx_${fxName}_${idx}`;
        keys.push(key);
        loadAssetToKey(key, url, { grain: fxName !== 'confetti', scale: 1.5 });
      });
      this.frameBanks.set(`mod_fx_${fxName}`, keys);
    }

    await Promise.all(tasks);
    this.loaded = true;
  }

  async _fetchSvgText(url) {
    if (this.svgTextCache.has(url)) return this.svgTextCache.get(url);
    const r = await fetch(url);
    if (!r.ok) throw new Error(`Asset fetch failed (${r.status}): ${url}`);
    const txt = await r.text();
    this.svgTextCache.set(url, txt);
    return txt;
  }

  async _loadSingleAsset(texKey, url, opts = {}) {
    const { grain = false, scale = 2, tokens = null } = opts;
    const isSvg = url.toLowerCase().endsWith('.svg');

    let imgSrc = url;
    let revokeUrl = null;

    if (isSvg) {
      let svgText = await this._fetchSvgText(url);
      if (tokens) {
        for (const [tok, val] of Object.entries(tokens)) {
          svgText = svgText.split(tok).join(val);
        }
      }
      const blob = new Blob([svgText], { type: 'image/svg+xml;charset=utf-8' });
      imgSrc = URL.createObjectURL(blob);
      revokeUrl = imgSrc;
    }

    const img = new Image();
    img.src = imgSrc;
    try {
      await img.decode();
    } catch {
      await new Promise((resolve, reject) => {
        img.onload = resolve;
        img.onerror = reject;
      });
    } finally {
      if (revokeUrl) URL.revokeObjectURL(revokeUrl);
    }

    const w = Math.max(2, Math.round((img.naturalWidth || img.width || 64) * scale));
    const h = Math.max(2, Math.round((img.naturalHeight || img.height || 64) * scale));

    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(img, 0, 0, w, h);

    // Subtle paper fiber grain clipped strictly to the SVG/PNG alpha silhouette!
    if (grain) {
      ctx.save();
      ctx.globalCompositeOperation = 'source-atop';
      const pat = ctx.createPattern(getPaperGrainCanvas(), 'repeat');
      if (pat) {
        ctx.fillStyle = pat;
        ctx.fillRect(0, 0, w, h);
      }
      ctx.restore();
    }

    this.canvasCache.set(texKey, canvas);
  }

  registerAllInPhaser(scene) {
    for (const [key, canvas] of this.canvasCache.entries()) {
      if (scene.textures.exists(key)) {
        scene.textures.remove(key);
      }
      scene.textures.addCanvas(key, canvas);
    }
  }

  getFrames(bankId) {
    return this.frameBanks.get(bankId) || [];
  }

  getCanvas(texKey) {
    return this.canvasCache.get(texKey) || null;
  }

  getScrapSpec(species) {
    return this.manifest?.scraps?.[species] || this.manifest?.scraps?.capybara || null;
  }
}

export const modularAssets = new ModularAssetRegistry();

/**
 * Reusable multi-frame animator for ANY modular Phaser Image (Scrap faces,
 * spinning propeller hats, flapping wings, shimmering sun, swimming fish/dolphin/shark,
 * swaying flowers, explosion starbursts).
 */
export class ModularFrameAnimator {
  constructor(sprite, frames = [], fps = 6, loop = true) {
    this.sprite = sprite;
    this.frames = frames;
    this.fps = fps;
    this.loop = loop;
    this.elapsed = 0;
    this.frameIdx = 0;
    this.bankId = null;
    this._applyFrame();
  }

  setBank(bankId, fps = this.fps, loop = true) {
    if (this.bankId === bankId) {
      this.fps = fps;
      return;
    }
    this.bankId = bankId;
    this.frames = modularAssets.getFrames(bankId);
    this.fps = fps;
    this.loop = loop;
    this.elapsed = 0;
    this.frameIdx = 0;
    this._applyFrame();
  }

  update(dt) {
    if (!this.sprite || !this.sprite.visible || this.frames.length <= 1 || this.fps <= 0) return;
    this.elapsed += dt;
    const frameDur = 1 / this.fps;
    if (this.elapsed >= frameDur) {
      const steps = Math.floor(this.elapsed / frameDur);
      this.elapsed -= steps * frameDur;
      if (this.loop) {
        this.frameIdx = (this.frameIdx + steps) % this.frames.length;
      } else {
        this.frameIdx = Math.min(this.frames.length - 1, this.frameIdx + steps);
      }
      this._applyFrame();
    }
  }

  _applyFrame() {
    if (!this.sprite || !this.frames.length) return;
    const key = this.frames[this.frameIdx];
    if (key && this.sprite.texture?.key !== key) {
      this.sprite.setTexture(key);
    }
  }
}
