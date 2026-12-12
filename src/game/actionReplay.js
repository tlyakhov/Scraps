'use strict';

import { FIXED_TIMESTEP_DT, lerp, lerpAngle } from '../physics/timestep.js';
import { RENDER_DEPTH, WATER_Y } from './constants.js';
import { sfx } from '../audio/sfx.js';
import { scrapVoices } from '../audio/scrapVoices.js';

export const REPLAY_CONFIG = Object.freeze({
  WINDOW_SEC: 10.0,
  FIXED_DT: FIXED_TIMESTEP_DT,
  CAPTURE_TICK_STRIDE: 2, // Record at 30 Hz (smoothly interpolated at 60-144 FPS -> 2x lower GC pressure!)
  END_HOLD_SEC: 0.9,
  NORMAL_SPEED: 1.0,
  SLOWMO_SPEED: 0.5,
  MIN_CLIP_FRAMES: 6,
  CAM_SMOOTH_RATE: 14.0,
});

/**
 * Pure interpolation sampler for a finalized Action Replay clip.
 * Given `elapsedSec`, locates bracketing frames `frameA` and `frameB` and fractional `alpha` in [0, 1].
 */
export function sampleReplayClip(clip, elapsedSec) {
  if (!clip || !Array.isArray(clip.frames) || clip.frames.length === 0) {
    return { frameA: null, frameB: null, alpha: 0, cursorTick: 0, progress: 1, finished: true };
  }

  const frames = clip.frames;
  const duration = Math.max(REPLAY_CONFIG.FIXED_DT, clip.durationSec || 0);
  const clampedSec = Math.max(0, Math.min(duration, elapsedSec));
  const progress = Math.max(0, Math.min(1, clampedSec / duration));
  const floatIndex = progress * (frames.length - 1);
  const idxA = Math.min(frames.length - 1, Math.floor(floatIndex));
  const idxB = Math.min(frames.length - 1, idxA + 1);
  const alpha = idxB > idxA ? floatIndex - idxA : 0;
  const frameA = frames[idxA];
  const frameB = frames[idxB];
  const cursorTick = frameA.tick + (frameB.tick - frameA.tick) * alpha;

  return {
    frameA,
    frameB,
    alpha,
    cursorTick,
    progress,
    finished: elapsedSec >= duration + REPLAY_CONFIG.END_HOLD_SEC,
  };
}

/**
 * Rolling fixed-timestep state & event recorder for the current turn.
 * Retains the last ~10 seconds of decoupled 60 Hz simulation frames plus exact terrain
 * snapshots and discrete FX/audio cues so a winning turn replays losslessly.
 */
export class ActionReplayRecorder {
  constructor(opts = {}) {
    this.windowSec = opts.windowSec ?? REPLAY_CONFIG.WINDOW_SEC;
    this.fixedDt = opts.fixedDt ?? REPLAY_CONFIG.FIXED_DT;
    this.maxFrames = Math.max(12, Math.round(this.windowSec / this.fixedDt));
    this._ring = new Array(this.maxFrames);
    this.reset();
  }

  get frameCount() {
    return this._count;
  }

  reset() {
    this._ring.fill(null);
    this._head = 0;
    this._count = 0;
    this.events = [];
    this._eventHead = 0;
    this.baseField = null;
    this.active = false;
  }

  beginTurn(terrainField = null) {
    this._ring.fill(null);
    this._head = 0;
    this._count = 0;
    this.events = [];
    this._eventHead = 0;
    this.baseField = terrainField ? new Float32Array(terrainField) : null;
    this.active = true;
  }

  /**
   * O(1) circular ring-buffer frame insertion (zero Array.shift() copies!).
   */
  recordFrame(frame) {
    if (!this.active || !frame) return;
    if (this._count < this.maxFrames) {
      const writeIdx = (this._head + this._count) % this.maxFrames;
      this._ring[writeIdx] = frame;
      this._count++;
    } else {
      // Overwrite oldest slot in O(1) and advance head pointer
      this._ring[this._head] = frame;
      this._head = (this._head + 1) % this.maxFrames;
      const oldestFrame = this._ring[this._head];
      if (oldestFrame) {
        this._pruneOldEvents(oldestFrame.tick);
      }
    }
  }

  recordEvent(event) {
    if (!this.active || !event) return;
    this.events.push(event);
  }

  _pruneOldEvents(oldestTick) {
    const evs = this.events;
    let h = this._eventHead;
    const len = evs.length;
    while (h < len && evs[h].tick < oldestTick) {
      const ev = evs[h];
      if (ev.type === 'terrain' && ev.fieldAfter) {
        this.baseField = ev.fieldAfter;
      }
      evs[h] = null; // Release reference for GC immediately
      h++;
    }
    this._eventHead = h;
    // Periodically compact only when head drifts far (amortized O(1)!)
    if (h >= 128 && h * 2 >= len) {
      this.events = evs.slice(h);
      this._eventHead = 0;
    }
  }

  hasPlayableClip() {
    return this._count >= REPLAY_CONFIG.MIN_CLIP_FRAMES;
  }

  /**
   * Freezes the rolling circular ring buffer into a self-contained replay clip ready for playback.
   */
  finalizeClip(finalTerrainField = null, meta = {}) {
    if (!this.hasPlayableClip()) return null;
    const n = this._count;
    const frames = new Array(n);
    const cap = this.maxFrames;
    for (let i = 0; i < n; i++) {
      frames[i] = this._ring[(this._head + i) % cap];
    }
    const startTick = frames[0].tick;
    const endTick = frames[n - 1].tick;

    // Ensure baseField reflects all terrain edits strictly prior to startTick
    let initialField = this.baseField ? new Float32Array(this.baseField) : null;
    const clipEvents = [];
    for (let i = this._eventHead; i < this.events.length; i++) {
      const ev = this.events[i];
      if (!ev) continue;
      if (ev.tick < startTick) {
        if (ev.type === 'terrain' && ev.fieldAfter) {
          initialField = new Float32Array(ev.fieldAfter);
        }
      } else if (ev.tick <= endTick) {
        clipEvents.push(ev);
      }
    }

    const durationSec = Math.max(
      this.fixedDt,
      (frames.length - 1) * this.fixedDt
    );

    return {
      frames,
      events: clipEvents,
      initialField,
      finalField: finalTerrainField ? new Float32Array(finalTerrainField) : null,
      startTick,
      endTick,
      durationSec,
      winnerSlot: meta.winnerSlot || null,
      winnerName: meta.winnerName || 'Winner',
    };
  }
}

/**
 * Phaser presentation controller that captures frames from BattleScene during fixed ticks
 * and drives smooth interpolated Action Replay playback (normal or 0.5x slow-mo) on match victory.
 */
export class ActionReplayController {
  constructor(scene) {
    this.scene = scene;
    this.captureStride = REPLAY_CONFIG.CAPTURE_TICK_STRIDE;
    this.recorder = new ActionReplayRecorder({
      windowSec: REPLAY_CONFIG.WINDOW_SEC,
      fixedDt: REPLAY_CONFIG.FIXED_DT * this.captureStride,
    });
    this._tickCounter = 0;
    this.lastClip = null;
    this.isPlaying = false;
    this.elapsedSec = 0;
    this.playbackSpeed = REPLAY_CONFIG.NORMAL_SPEED;
    this.nextEventIdx = 0;
    this.onCompleteCallback = null;
    this.savedPostMatch = null;

    // Temporary replay presentation layers (destroyed cleanly on stop)
    this.projSprites = new Map(); // id -> { sprite, fuseText }
    this.debrisSprites = new Map(); // id -> sprite
    this.ragdollPartSprites = new Map(); // `${scrapId}:${partName}` -> sprite
    this.grappleGfx = null;
  }

  reset() {
    this.stopPlayback(false);
    this.recorder.reset();
    this.lastClip = null;
  }

  beginTurn() {
    if (this.isPlaying) return;
    this._tickCounter = 0;
    const field = this.scene.terrainPhysics?.field || null;
    this.recorder.beginTurn(field);
  }

  hasWinningClip() {
    return !!this.lastClip && this.lastClip.frames.length >= REPLAY_CONFIG.MIN_CLIP_FRAMES;
  }

  /**
   * Captures a compact, decoupled simulation snapshot at 30 Hz (every 2nd 60 Hz tick)
   * into the O(1) circular ring buffer for silky-smooth interpolated Action Replay!
   */
  captureTick(tick, simTime, force = false) {
    if (this.isPlaying || !this.recorder.active) return;
    const sc = this.scene;
    if (!sc.matchRunning || sc.isTrainingMode || sc.isEditorMode) return;
    const count = this._tickCounter++;
    if (!force && this.captureStride > 1 && count % this.captureStride !== 0) return;

    const cam = sc.cameras?.main;
    const camCenterX = cam ? cam.scrollX + cam.width * 0.5 : 1440;
    const camCenterY = cam ? cam.scrollY + cam.height * 0.5 : 640;

    const scraps = [];
    for (let i = 0; i < sc.scraps.length; i++) {
      const s = sc.scraps[i];
      const weapon = s.getSelectedWeapon ? s.getSelectedWeapon() : null;
      let ragdollParts = null;
      if (s.isRagdoll && s.view?.ragdollView?.partViews?.length) {
        ragdollParts = [];
        for (const pv of s.view.ragdollView.partViews) {
          const b = pv.body;
          if (!b) continue;
          const sprites = pv.container?.list || [];
          const texKeys = sprites
            .filter((ch) => ch && ch.texture?.key)
            .map((ch) => ({
              key: ch.texture.key,
              ox: ch.originX ?? 0.5,
              oy: ch.originY ?? 0.5,
              sx: ch.scaleX ?? 1,
              sy: ch.scaleY ?? 1,
              flipX: !!ch.flipX,
              tint: ch.tintTopLeft ?? 0xffffff,
            }));
          ragdollParts.push({
            name: pv.name,
            x: b.x,
            y: b.y,
            angle: b.angle,
            texKeys,
          });
        }
      }

      scraps.push({
        id: s.id,
        alive: !!s.alive,
        x: s.x,
        y: s.y,
        facing: s.facing,
        groundAngle: s.groundAngle || 0,
        rot: s.currentRotation || 0,
        hp: s.hp,
        maxHp: s.maxHp,
        isActive: !!s.isActive,
        isRagdoll: !!s.isRagdoll,
        grounded: !!s.grounded,
        isSliding: !!s.isSliding,
        isWalking: !!(s.wasWalkingLastTick || s.isWalkingNow),
        isKnocked: !!s.isKnocked,
        isTumbling: !!s.isTumbling,
        isBackflipping: !!s.isBackflipping,
        shootPose: s.shootPoseTimer > 0,
        hurtActive: s.hurtTimer > 0,
        walkPhase: s.walkAnimTimer || 0,
        tumblePhase: s.tumbleAnimTimer || 0,
        aimAngle: s.aimAngle || 0,
        weaponId: weapon?.id || null,
        weaponVisible: !!s.view?.weaponVisible,
        isCharging: !!s.isCharging,
        chargeRatio: s.chargeRatio || 0,
        ragdollParts,
      });
    }

    const projectiles = [];
    const ws = sc.weapons;
    if (ws) {
      for (let i = 0; i < ws.airplanes.length; i++) {
        const pl = ws.airplanes[i];
        projectiles.push({
          id: `plane_${i}`,
          texKey: pl.sprite?.texture?.key || null,
          x: pl.x,
          y: pl.y + Math.sin(pl.x * 0.02) * 3,
          rot: 0,
          scaleX: pl.sprite?.scaleX ?? 1,
          scaleY: pl.sprite?.scaleY ?? 1,
          flipX: !!pl.sprite?.flipX,
          fuseLabel: null,
        });
      }
      for (let i = 0; i < ws.projectiles.length; i++) {
        const p = ws.projectiles[i];
        if (!p.alive || !p.sprite) continue;
        projectiles.push({
          id: `proj_${p.body?.id ?? i}`,
          texKey: p.sprite.texture?.key || null,
          x: p.x,
          y: p.y,
          rot: p.simRot ?? p.sprite.rotation ?? 0,
          scaleX: p.sprite.scaleX ?? 1,
          scaleY: p.sprite.scaleY ?? 1,
          flipX: !!p.sprite.flipX,
          fuseLabel:
            p.fuse !== null && p.fuse !== undefined ? `${Math.max(1, Math.ceil(p.fuse))}` : null,
        });
      }
      for (let i = 0; i < ws.mines.length; i++) {
        const m = ws.mines[i];
        if (!m.alive || !m.sprite) continue;
        projectiles.push({
          id: `mine_${m.body?.id ?? i}`,
          texKey: m.sprite.texture?.key || null,
          x: m.x,
          y: m.y,
          rot: m.body?.angle ?? 0,
          scaleX: m.sprite.scaleX ?? 1,
          scaleY: m.sprite.scaleY ?? 1,
          flipX: false,
          fuseLabel: null,
        });
      }
    }

    let grapple = null;
    if (ws?.activeGrapple && ws.activeGrapple.owner?.alive) {
      const g = ws.activeGrapple;
      grapple = {
        sx: g.owner.centerX,
        sy: g.owner.centerY,
        ax: g.x,
        ay: g.y,
      };
    }

    const debris = [];
    if (sc.scrapDebris?.pieces?.length) {
      for (let i = 0; i < sc.scrapDebris.pieces.length; i++) {
        const p = sc.scrapDebris.pieces[i];
        const b = p.body;
        if (!b) continue;
        const firstSp = p.colorSprites?.[0];
        if (!firstSp?.texture?.key) continue;
        debris.push({
          id: `deb_${b.id}`,
          texKey: firstSp.texture.key,
          x: b.x,
          y: b.y,
          angle: b.angle,
          scaleX: firstSp.scaleX ?? 1,
          scaleY: firstSp.scaleY ?? 1,
          flipX: !!firstSp.flipX,
          inWater: !!p.inWater,
          tint: firstSp.tintTopLeft ?? 0xffffff,
        });
      }
    }

    this.recorder.recordFrame({
      tick,
      simTime,
      dayPhase: sc.dayPhase,
      waterY: sc.waterY,
      camX: camCenterX,
      camY: camCenterY,
      camZoom: cam ? cam.zoom : 1,
      scraps,
      projectiles,
      grapple,
      debris,
    });
  }

  recordTerrainMutation(tick) {
    if (this.isPlaying || !this.recorder.active || !this.scene.terrainPhysics?.field) return;
    this.recorder.recordEvent({
      tick,
      type: 'terrain',
      fieldAfter: new Float32Array(this.scene.terrainPhysics.field),
    });
  }

  recordEvent(tick, type, payload) {
    if (this.isPlaying || !this.recorder.active) return;
    this.recorder.recordEvent({ tick, type, ...payload });
  }

  finalizeWinningClip(meta = {}) {
    if (this.recorder.active && !this.isPlaying) {
      this.captureTick(this.scene.simLoop?.tickCount ?? 0, this.scene.simLoop?.simTime ?? 0, true);
    }
    const finalField = this.scene.terrainPhysics?.field || null;
    this.lastClip = this.recorder.finalizeClip(finalField, meta);
    this.recorder.active = false;
    return this.lastClip;
  }

  /**
   * Starts smooth interpolated Action Replay of the last ~10s of the winning turn.
   */
  startPlayback(clip = null, onComplete = null) {
    const targetClip = clip || this.lastClip;
    if (!targetClip || targetClip.frames.length < REPLAY_CONFIG.MIN_CLIP_FRAMES) {
      if (typeof onComplete === 'function') onComplete();
      return false;
    }

    if (this.isPlaying) {
      this._clearReplayVisuals();
    } else {
      this._saveLivePostMatchState();
    }

    this.lastClip = targetClip;
    this.onCompleteCallback = onComplete;
    this.isPlaying = true;
    this.elapsedSec = 0;
    this.nextEventIdx = 0;

    // Restore terrain contours to the exact pre-replay state
    if (targetClip.initialField && this.scene.terrainPhysics?.field) {
      this.scene.terrainPhysics.field.set(targetClip.initialField);
      this.scene.terrainArt?.refreshContours();
    }

    // Hide live post-match debris & weapons while replay drives temporary sprites
    this._setLiveDebrisVisible(false);
    this._setLiveWeaponsVisible(false);

    // Snap camera immediately to the replay opening frame
    const first = targetClip.frames[0];
    const cam = this.scene.cameras?.main;
    if (cam && first) {
      cam.setZoom(first.camZoom || 1);
      cam.centerOn(first.camX, first.camY);
    }

    this._emitHudReplayState(0);
    return true;
  }

  setPlaybackSpeed(speed) {
    this.playbackSpeed =
      speed <= 0.6 ? REPLAY_CONFIG.SLOWMO_SPEED : REPLAY_CONFIG.NORMAL_SPEED;
    if (this.isPlaying) {
      const sampled = sampleReplayClip(this.lastClip, this.elapsedSec);
      this._emitHudReplayState(sampled.progress);
    }
  }

  toggleSlowMo() {
    const next =
      this.playbackSpeed < 0.75 ? REPLAY_CONFIG.NORMAL_SPEED : REPLAY_CONFIG.SLOWMO_SPEED;
    this.setPlaybackSpeed(next);
    return this.playbackSpeed;
  }

  restartPlayback() {
    if (!this.lastClip) return;
    this.startPlayback(this.lastClip, this.onCompleteCallback);
  }

  skipPlayback() {
    if (!this.isPlaying) return;
    this.stopPlayback(true);
  }

  stopPlayback(invokeComplete = false) {
    if (!this.isPlaying) return;
    const cb = this.onCompleteCallback;
    this.isPlaying = false;
    this.onCompleteCallback = null;

    this._clearReplayVisuals();
    this._restoreLivePostMatchState();
    this._emitHudReplayState(1, false);

    if (invokeComplete && typeof cb === 'function') {
      cb();
    }
  }

  update(rawDt, timeMs) {
    if (!this.isPlaying || !this.lastClip) return;
    const safeDt = Math.min(0.1, Math.max(0, rawDt));
    this.elapsedSec += safeDt * this.playbackSpeed;

    const sampled = sampleReplayClip(this.lastClip, this.elapsedSec);
    if (!sampled.frameA || !sampled.frameB) {
      this.stopPlayback(true);
      return;
    }

    // 1. Trigger discrete events (craters, explosions, damage numbers, splashes, SFX) at exact tick
    const events = this.lastClip.events;
    while (this.nextEventIdx < events.length && events[this.nextEventIdx].tick <= sampled.cursorTick) {
      this._dispatchReplayEvent(events[this.nextEventIdx]);
      this.nextEventIdx++;
    }

    // 2. Render smoothly interpolated entities & camera at fractional `alpha`
    this._renderInterpolatedFrame(sampled.frameA, sampled.frameB, sampled.alpha, safeDt, timeMs);
    this._emitHudReplayState(sampled.progress, true);

    if (sampled.finished) {
      this.stopPlayback(true);
    }
  }

  _dispatchReplayEvent(ev) {
    const sc = this.scene;
    switch (ev.type) {
      case 'terrain':
        if (ev.fieldAfter && sc.terrainPhysics?.field) {
          sc.terrainPhysics.field.set(ev.fieldAfter);
          sc.terrainArt?.refreshContours();
        }
        break;
      case 'explosion':
        sfx.playExplosion(ev.scale ?? 1.0);
        sc.fx?.playExplosionFx(ev.x, ev.y, ev.blastRadius || 48, ev.confettiColors);
        break;
      case 'damagePopup':
        sc.fx?.spawnDamageNumber(ev.x, ev.y, ev.text, ev.color);
        break;
      case 'splash':
        sfx.playSplash();
        sc.fx?.spawnWaterSplash(ev.x, ev.y, sc.theme, !!ev.big);
        break;
      case 'confetti':
        sc.fx?.spawnPaperConfetti(ev.x, ev.y, ev.count || 16, ev.colors);
        break;
      case 'smoke':
        sc.fx?.spawnSmokePuff(ev.x, ev.y, ev.scale ?? 0.3, ev.tint);
        break;
      case 'geyser':
        sc.weapons?.fx?.spawnGeyserPlume(ev.x, ev.y);
        break;
      case 'voice':
        scrapVoices.play(ev.species, ev.voiceEvent, { entityId: `rep_${ev.entityId}`, force: true });
        break;
      default:
        break;
    }
  }

  _renderInterpolatedFrame(frameA, frameB, alpha, renderDt, timeMs) {
    const sc = this.scene;

    // Water level & camera
    const waterY = lerp(frameA.waterY ?? WATER_Y, frameB.waterY ?? WATER_Y, alpha);
    sc.waterY = waterY;
    const cam = sc.cameras?.main;
    if (cam) {
      const targetX = lerp(frameA.camX, frameB.camX, alpha);
      const targetY = lerp(frameA.camY, frameB.camY, alpha);
      const targetZoom = lerp(frameA.camZoom, frameB.camZoom, alpha);
      const blend = 1 - Math.exp(-REPLAY_CONFIG.CAM_SMOOTH_RATE * renderDt);
      cam.zoom += (targetZoom - cam.zoom) * blend;
      const curCx = cam.scrollX + cam.width * 0.5;
      const curCy = cam.scrollY + cam.height * 0.5;
      cam.centerOn(curCx + (targetX - curCx) * blend, curCy + (targetY - curCy) * blend);
    }

    // Scraps (interpolated across recorded ticks!)
    const bScrapMap = new Map();
    for (const bs of frameB.scraps) bScrapMap.set(bs.id, bs);
    const liveScrapMap = new Map();
    for (const ls of sc.scraps) liveScrapMap.set(ls.id, ls);

    const activeRagdollKeys = new Set();
    for (const sa of frameA.scraps) {
      const live = liveScrapMap.get(sa.id);
      if (!live?.view) continue;
      const sb = bScrapMap.get(sa.id) || sa;

      if (!sa.alive) {
        live.view.applyReplayHidden();
        continue;
      }

      const x = lerp(sa.x, sb.x, alpha);
      const y = lerp(sa.y, sb.y, alpha);

      if (sa.isRagdoll && Array.isArray(sa.ragdollParts) && sa.ragdollParts.length > 0) {
        live.view.applyReplayRagdollTag({
          x,
          y,
          hp: sb.hp,
          maxHp: sb.maxHp,
          isActive: sa.isActive,
          timeMs,
        });
        const bPartMap = new Map();
        if (Array.isArray(sb.ragdollParts)) {
          for (const bp of sb.ragdollParts) bPartMap.set(bp.name, bp);
        }
        for (const pa of sa.ragdollParts) {
          const pb = bPartMap.get(pa.name) || pa;
          const key = `${sa.id}:${pa.name}`;
          activeRagdollKeys.add(key);
          this._syncReplayRagdollPart(
            key,
            pa,
            lerp(pa.x, pb.x, alpha),
            lerp(pa.y, pb.y, alpha),
            lerpAngle(pa.angle, pb.angle, alpha)
          );
        }
      } else {
        live.view.applyReplayPose(
          {
            x,
            y,
            facing: sa.facing,
            groundAngle: lerpAngle(sa.groundAngle, sb.groundAngle, alpha),
            rot: lerpAngle(sa.rot, sb.rot, alpha),
            hp: sb.hp,
            maxHp: sb.maxHp,
            isActive: sa.isActive,
            grounded: sa.grounded,
            isSliding: sa.isSliding,
            isWalking: sa.isWalking,
            isKnocked: sa.isKnocked,
            isTumbling: sa.isTumbling,
            isBackflipping: sa.isBackflipping,
            shootPose: sa.shootPose,
            hurtActive: sa.hurtActive,
            walkPhase: lerp(sa.walkPhase, sb.walkPhase, alpha),
            tumblePhase: lerp(sa.tumblePhase, sb.tumblePhase, alpha),
            aimAngle: lerpAngle(sa.aimAngle, sb.aimAngle, alpha),
            weaponId: sa.weaponId,
            weaponVisible: sa.weaponVisible,
            isCharging: sa.isCharging,
            chargeRatio: lerp(sa.chargeRatio, sb.chargeRatio, alpha),
          },
          renderDt,
          timeMs
        );
      }
    }
    this._pruneSpriteMap(this.ragdollPartSprites, activeRagdollKeys);

    // Projectiles, mines & airstrike planes
    const bProjMap = new Map();
    for (const bp of frameB.projectiles) bProjMap.set(bp.id, bp);
    const activeProjIds = new Set();
    for (const pa of frameA.projectiles) {
      if (!pa.texKey || !sc.textures.exists(pa.texKey)) continue;
      const pb = bProjMap.get(pa.id) || pa;
      activeProjIds.add(pa.id);
      const px = lerp(pa.x, pb.x, alpha);
      const py = lerp(pa.y, pb.y, alpha);
      const prot = lerpAngle(pa.rot, pb.rot, alpha);

      let entry = this.projSprites.get(pa.id);
      if (!entry) {
        const sp = sc.add
          .image(px, py, pa.texKey)
          .setScale(pa.scaleX, pa.scaleY)
          .setFlipX(pa.flipX)
          .setDepth(RENDER_DEPTH.PROJECTILE);
        entry = { sprite: sp, fuseText: null };
        this.projSprites.set(pa.id, entry);
      } else {
        if (entry.sprite.texture?.key !== pa.texKey) entry.sprite.setTexture(pa.texKey);
        entry.sprite.setPosition(px, py).setRotation(prot).setFlipX(pa.flipX);
      }

      if (pa.fuseLabel) {
        if (!entry.fuseText) {
          entry.fuseText = sc.add
            .text(px, py - 20, pa.fuseLabel, {
              fontFamily: 'Fredoka, sans-serif',
              fontSize: '13px',
              fontStyle: 'bold',
              color: '#FAF3E3',
              stroke: '#3A281E',
              strokeThickness: 3,
            })
            .setOrigin(0.5)
            .setDepth(RENDER_DEPTH.PROJECTILE + 1);
        } else {
          entry.fuseText.setText(pa.fuseLabel).setPosition(px, py - 20);
        }
      } else if (entry.fuseText) {
        entry.fuseText.destroy();
        entry.fuseText = null;
      }
    }
    for (const [id, entry] of this.projSprites.entries()) {
      if (!activeProjIds.has(id)) {
        entry.sprite.destroy();
        if (entry.fuseText) entry.fuseText.destroy();
        this.projSprites.delete(id);
      }
    }

    // Grapple rope
    if (frameA.grapple) {
      const ga = frameA.grapple;
      const gb = frameB.grapple || ga;
      if (!this.grappleGfx) {
        this.grappleGfx = sc.add.graphics().setDepth(RENDER_DEPTH.PROJECTILE - 0.5);
      }
      this.grappleGfx.clear();
      this.grappleGfx.lineStyle(2.4, 0x5c4632, 0.92);
      this.grappleGfx.beginPath();
      this.grappleGfx.moveTo(lerp(ga.sx, gb.sx, alpha), lerp(ga.sy, gb.sy, alpha));
      this.grappleGfx.lineTo(lerp(ga.ax, gb.ax, alpha), lerp(ga.ay, gb.ay, alpha));
      this.grappleGfx.strokePath();
    } else if (this.grappleGfx) {
      this.grappleGfx.clear();
    }

    // Shattered paper debris pieces
    const bDebMap = new Map();
    for (const bd of frameB.debris) bDebMap.set(bd.id, bd);
    const activeDebIds = new Set();
    for (const da of frameA.debris) {
      if (!da.texKey || !sc.textures.exists(da.texKey)) continue;
      const db = bDebMap.get(da.id) || da;
      activeDebIds.add(da.id);
      const dx = lerp(da.x, db.x, alpha);
      const dy = lerp(da.y, db.y, alpha);
      const dang = lerpAngle(da.angle, db.angle, alpha);
      let sp = this.debrisSprites.get(da.id);
      if (!sp) {
        sp = sc.add
          .image(dx, dy, da.texKey)
          .setScale(da.scaleX, da.scaleY)
          .setFlipX(da.flipX)
          .setTint(da.tint)
          .setDepth(da.inWater ? 37.2 : RENDER_DEPTH.DEBRIS || 24);
        this.debrisSprites.set(da.id, sp);
      } else {
        sp.setPosition(dx, dy).setRotation(dang).setDepth(da.inWater ? 37.2 : RENDER_DEPTH.DEBRIS || 24);
      }
    }
    this._pruneSpriteMap(this.debrisSprites, activeDebIds);
  }

  _syncReplayRagdollPart(key, partSpec, x, y, angle) {
    let cont = this.ragdollPartSprites.get(key);
    if (!cont) {
      cont = this.scene.add.container(x, y).setDepth(RENDER_DEPTH.SCRAP_RIG);
      for (const tk of partSpec.texKeys || []) {
        if (!this.scene.textures.exists(tk.key)) continue;
        const sp = this.scene.add
          .image(0, 0, tk.key)
          .setOrigin(tk.ox, tk.oy)
          .setScale(tk.sx, tk.sy)
          .setFlipX(tk.flipX)
          .setTint(tk.tint);
        cont.add(sp);
      }
      this.ragdollPartSprites.set(key, cont);
    }
    cont.setPosition(x, y).setRotation(angle);
  }

  _pruneSpriteMap(map, keepIds) {
    for (const [id, obj] of map.entries()) {
      if (!keepIds.has(id)) {
        obj.destroy(true);
        map.delete(id);
      }
    }
  }

  _clearReplayVisuals() {
    for (const entry of this.projSprites.values()) {
      entry.sprite.destroy();
      if (entry.fuseText) entry.fuseText.destroy();
    }
    this.projSprites.clear();
    for (const sp of this.debrisSprites.values()) sp.destroy();
    this.debrisSprites.clear();
    for (const cont of this.ragdollPartSprites.values()) cont.destroy(true);
    this.ragdollPartSprites.clear();
    if (this.grappleGfx) {
      this.grappleGfx.destroy();
      this.grappleGfx = null;
    }
  }

  _saveLivePostMatchState() {
    const cam = this.scene.cameras?.main;
    this.savedPostMatch = {
      waterY: this.scene.waterY,
      camScrollX: cam ? cam.scrollX : 0,
      camScrollY: cam ? cam.scrollY : 0,
      camZoom: cam ? cam.zoom : 1,
    };
  }

  _restoreLivePostMatchState() {
    const sc = this.scene;
    if (this.lastClip?.finalField && sc.terrainPhysics?.field) {
      sc.terrainPhysics.field.set(this.lastClip.finalField);
      sc.terrainArt?.refreshContours();
    }
    for (const s of sc.scraps) {
      s.view?.restoreFromLiveScrap(sc.time?.now || 0);
    }
    this._setLiveDebrisVisible(true);
    this._setLiveWeaponsVisible(true);

    if (this.savedPostMatch) {
      sc.waterY = this.savedPostMatch.waterY;
      const cam = sc.cameras?.main;
      if (cam) {
        cam.setZoom(this.savedPostMatch.camZoom);
        cam.scrollX = this.savedPostMatch.camScrollX;
        cam.scrollY = this.savedPostMatch.camScrollY;
      }
      this.savedPostMatch = null;
    }
  }

  _setLiveDebrisVisible(visible) {
    const pieces = this.scene.scrapDebris?.pieces;
    if (!pieces) return;
    for (const p of pieces) {
      if (p.container) p.container.setVisible(visible);
    }
  }

  _setLiveWeaponsVisible(visible) {
    const ws = this.scene.weapons;
    if (!ws) return;
    for (const p of ws.projectiles) {
      if (p.sprite) p.sprite.setVisible(visible);
      if (p.fuseText) p.fuseText.setVisible(visible);
    }
    for (const m of ws.mines) {
      if (m.sprite) m.sprite.setVisible(visible);
      if (m.indicator) m.indicator.setVisible(visible);
    }
    for (const a of ws.airplanes) {
      if (a.sprite) a.sprite.setVisible(visible);
    }
  }

  _emitHudReplayState(progress, active = this.isPlaying) {
    if (this.scene.hudCallbacks?.onReplayState) {
      this.scene.hudCallbacks.onReplayState({
        active,
        progress: Math.max(0, Math.min(1, progress || 0)),
        durationSec: this.lastClip?.durationSec || 0,
        elapsedSec: Math.min(this.lastClip?.durationSec || 0, this.elapsedSec),
        speed: this.playbackSpeed,
        winnerName: this.lastClip?.winnerName || '',
      });
    }
  }

  destroy() {
    this._clearReplayVisuals();
    this.recorder.reset();
    this.lastClip = null;
    this.isPlaying = false;
  }
}
