'use strict';

import { readJsonStorage, writeJsonStorage } from '../storage/storageAdapter.js';

const SFX_STORAGE_KEY = 'scraps_sfx_settings_v1';
const SFX_DEFAULT_VOLUME = 0.85;

/**
 * Procedural Web Audio synthesizer tailored to tactile paper-craft artillery SFX.
 * Zero external audio assets required. Supports independent SFX enable/disable and volume.
 */
class SoundFX {
  constructor() {
    this.ctx = null;
    this.masterGain = null;
    this.enabled = true;
    this.volume = SFX_DEFAULT_VOLUME;
    this._listeners = new Set();
    this._resumeListeners = new Set();
    this._hasUserGesture = false;
    this._lifecycleBound = false;
    this._loadPrefs();
    this._bindBrowserLifecycle();
  }

  _canStartAudioContext(fromGesture = false) {
    if (fromGesture || this._hasUserGesture) return true;
    try {
      if (typeof navigator !== 'undefined' && navigator.userActivation) {
        return !!(navigator.userActivation.isActive || navigator.userActivation.hasBeenActive);
      }
    } catch {
      // ignore
    }
    return false;
  }

  _bindBrowserLifecycle() {
    if (this._lifecycleBound || typeof window === 'undefined') return;
    this._lifecycleBound = true;

    const onUserGesture = () => {
      this._hasUserGesture = true;
      if (this.ctx && this.ctx.state !== 'running') {
        this.unlock({ fromGesture: true });
      } else if (!this.ctx && this._resumeListeners.size > 0) {
        this.unlock({ fromGesture: true });
      }
    };

    // Capture-phase listeners ensure any click, tap, or keypress resumes a tab-suspended AudioContext
    window.addEventListener('pointerdown', onUserGesture, { capture: true, passive: true });
    window.addEventListener('keydown', onUserGesture, { capture: true, passive: true });
    window.addEventListener('touchstart', onUserGesture, { capture: true, passive: true });

    const onReturnToTab = () => {
      if (typeof document !== 'undefined' && document.hidden) return;
      if (this.ctx && this.ctx.state !== 'running' && this._canStartAudioContext(false)) {
        this.ctx
          .resume()
          .then(() => {
            if (this.ctx && this.ctx.state === 'running') {
              this._syncMasterGain();
              this._emitResume();
            }
          })
          .catch(() => {});
      }
    };

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', onReturnToTab);
    }
    window.addEventListener('focus', onReturnToTab);
    window.addEventListener('pageshow', onReturnToTab);
  }

  onContextResume(fn) {
    if (typeof fn !== 'function') return () => {};
    this._resumeListeners.add(fn);
    return () => this._resumeListeners.delete(fn);
  }

  _emitResume() {
    if (!this.ctx || this.ctx.state !== 'running') return;
    for (const fn of this._resumeListeners) {
      try {
        fn(this.ctx);
      } catch {
        // ignore listener errors
      }
    }
  }

  _loadPrefs() {
    const parsed = readJsonStorage(SFX_STORAGE_KEY, null);
    if (!parsed || typeof parsed !== 'object') return;
    if (typeof parsed.enabled === 'boolean') this.enabled = parsed.enabled;
    if (typeof parsed.volume === 'number' && Number.isFinite(parsed.volume)) {
      this.volume = Math.max(0, Math.min(1, parsed.volume));
    }
  }

  _savePrefs() {
    writeJsonStorage(SFX_STORAGE_KEY, { enabled: this.enabled, volume: this.volume });
  }

  _syncMasterGain() {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const target = this.enabled && this.volume > 0.001 ? this.volume : 0.0001;
    this.masterGain.gain.setTargetAtTime(target, now, 0.02);
  }

  _emitState() {
    const st = this.getState();
    for (const fn of this._listeners) {
      try {
        fn(st);
      } catch {
        // ignore listener errors
      }
    }
    return st;
  }

  get muted() {
    return !this.enabled || this.volume <= 0.001;
  }

  set muted(val) {
    this.setEnabled(!val);
  }

  getState() {
    return {
      enabled: this.enabled,
      volume: this.volume,
      effectiveMuted: this.muted,
    };
  }

  subscribe(fn) {
    if (typeof fn !== 'function') return () => {};
    this._listeners.add(fn);
    return () => this._listeners.delete(fn);
  }

  unlock(opts = {}) {
    const fromGesture = !!(opts && opts.fromGesture);
    if (fromGesture) this._hasUserGesture = true;

    if (!this.ctx && typeof window !== 'undefined') {
      if (!this._canStartAudioContext(fromGesture)) {
        return false;
      }
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
        if (typeof this.ctx.addEventListener === 'function') {
          this.ctx.addEventListener('statechange', () => {
            if (this.ctx && this.ctx.state === 'running') {
              this._syncMasterGain();
              this._emitResume();
            }
          });
        }
      }
    }
    if (this.ctx && !this.masterGain) {
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.enabled && this.volume > 0.001 ? this.volume : 0.0001;
      this.masterGain.connect(this.ctx.destination);
    }
    if (this.ctx && this.ctx.state !== 'running') {
      if (!this._canStartAudioContext(fromGesture)) {
        return false;
      }
      this.ctx
        .resume()
        .then(() => {
          if (this.ctx && this.ctx.state === 'running') {
            this._syncMasterGain();
            this._emitResume();
          }
        })
        .catch(() => {});
    } else if (this.ctx && this.ctx.state === 'running') {
      this._emitResume();
    }
    return !!(this.ctx && this.ctx.state === 'running');
  }

  isContextReady() {
    return !!(this.ctx && this.ctx.state === 'running');
  }

  getOutputNode() {
    if (!this.ctx) return null;
    if (!this.masterGain) {
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.enabled && this.volume > 0.001 ? this.volume : 0.0001;
      this.masterGain.connect(this.ctx.destination);
    }
    return this.masterGain;
  }

  setEnabled(enabled) {
    this.enabled = !!enabled;
    this._savePrefs();
    this._syncMasterGain();
    this._emitState();
    return this.enabled;
  }

  toggleEnabled() {
    return this.setEnabled(!this.enabled);
  }

  setVolume(vol) {
    const num = Number(vol);
    this.volume = Number.isFinite(num) ? Math.max(0, Math.min(1, num)) : SFX_DEFAULT_VOLUME;
    this._savePrefs();
    this._syncMasterGain();
    this._emitState();
    return this.volume;
  }

  resetDefaults() {
    this.enabled = true;
    this.volume = SFX_DEFAULT_VOLUME;
    this._savePrefs();
    this._syncMasterGain();
    return this._emitState();
  }

  toggleMute() {
    this.setEnabled(!this.enabled);
    return this.muted;
  }

  _noiseBuffer(duration = 0.3) {
    const sr = this.ctx.sampleRate;
    const len = Math.max(1, Math.floor(sr * duration));
    const buf = this.ctx.createBuffer(1, len, sr);
    const ch = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      ch[i] = Math.random() * 2 - 1;
    }
    return buf;
  }

  _canPlay() {
    return !this.muted && this.isContextReady();
  }

  _tone(type, f0, f1, fDur, vol, dur, delay = 0) {
    const t = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(f0, t);
    if (f1 && fDur > 0) osc.frequency.exponentialRampToValueAtTime(f1, t + fDur);
    gain.gain.setValueAtTime(vol, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + dur);
    osc.connect(gain).connect(this.getOutputNode());
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  _noise(dur, filterType, f0, f1, fDur, q, vol) {
    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this._noiseBuffer(dur);
    const flt = this.ctx.createBiquadFilter();
    flt.type = filterType;
    flt.frequency.setValueAtTime(f0, t);
    if (f1 && fDur > 0) flt.frequency.exponentialRampToValueAtTime(f1, t + fDur);
    if (q) flt.Q.value = q;
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(vol, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(flt).connect(gain).connect(this.getOutputNode());
    src.start(t);
  }

  _playNotes(notes, stepSec, dur, vol) {
    if (!this._canPlay()) return;
    notes.forEach((f, idx) => this._tone('triangle', f, 0, 0, vol, dur, idx * stepSec));
  }

  playLaunch(pitch = 1.0) {
    if (!this._canPlay()) return;
    this._tone('triangle', 190 * pitch, 520 * pitch, 0.14, 0.18, 0.16);
    this._noise(0.14, 'bandpass', 900 * pitch, 0, 0, 1.4, 0.12);
  }

  playExplosion(scale = 1.0) {
    if (!this._canPlay()) return;
    const dur = Math.min(0.65, 0.28 + scale * 0.22);
    this._tone('sine', 140 / Math.sqrt(scale), 34, dur, Math.min(0.35, 0.24 * scale), dur);
    this._noise(dur, 'lowpass', 1600, 240, dur, 0, Math.min(0.28, 0.2 * scale));
  }

  playBounce(intensity = 1.0) {
    if (this._canPlay()) this._tone('sine', 220 + Math.random() * 60, 95, 0.07, Math.min(0.14, 0.1 * intensity), 0.075);
  }

  playJump(backflip = false) {
    if (this._canPlay()) this._tone('sine', backflip ? 280 : 210, backflip ? 580 : 410, 0.12, 0.12, 0.14);
  }

  playWhack() {
    if (this._canPlay()) this._tone('sawtooth', 320, 90, 0.13, 0.18, 0.14);
  }

  playHurt() {
    if (this._canPlay()) this._tone('triangle', 260, 115, 0.12, 0.13, 0.13);
  }

  playSplash() {
    if (this._canPlay()) this._noise(0.42, 'bandpass', 1100, 320, 0.4, 1.1, 0.22);
  }

  playBeep(freq = 760) {
    if (this._canPlay()) this._tone('sine', freq, 0, 0, 0.1, 0.08);
  }

  playTurnStart() {
    this._playNotes([440, 554.37, 659.25], 0.065, 0.16, 0.09);
  }

  playWeaponSwitch() {
    if (!this._canPlay()) return;
    this._noise(0.09, 'bandpass', 1400, 0, 0, 1.6, 0.11);
    this._tone('triangle', 360, 640, 0.07, 0.09, 0.08);
  }

  playDig() {
    if (!this._canPlay()) return;
    this._noise(0.22, 'bandpass', 520, 240, 0.2, 1.2, 0.22);
    this._tone('triangle', 160, 68, 0.14, 0.14, 0.15);
  }

  playGrappleClink() {
    if (!this._canPlay()) return;
    [1180, 1720].forEach((f, idx) =>
      this._tone(idx === 0 ? 'triangle' : 'sine', f, f * 0.86, 0.15, 0.12 / (idx + 1), 0.16, idx * 0.02)
    );
  }

  playWoodBuild() {
    if (!this._canPlay()) return;
    [290, 350].forEach((f, idx) => this._tone('triangle', f, 115, 0.08, 0.18, 0.09, idx * 0.09));
  }

  playVictory(won = true) {
    this._playNotes(won ? [523.25, 659.25, 783.99, 1046.5] : [392, 349.23, 311.13, 261.63], 0.11, 0.34, 0.12);
  }

  playTrophy(tierRank = 0) {
    const notes =
      tierRank >= 3
        ? [523.25, 659.25, 783.99, 1046.5, 1318.5]
        : tierRank >= 2
          ? [523.25, 659.25, 783.99, 1046.5]
          : [587.33, 739.99, 880];
    this._playNotes(notes, 0.075, 0.26, 0.11);
  }
}

export const sfx = new SoundFX();
