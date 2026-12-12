'use strict';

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
    try {
      if (typeof localStorage === 'undefined') return;
      const raw = localStorage.getItem(SFX_STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (typeof parsed.enabled === 'boolean') this.enabled = parsed.enabled;
      if (typeof parsed.volume === 'number' && Number.isFinite(parsed.volume)) {
        this.volume = Math.max(0, Math.min(1, parsed.volume));
      }
    } catch {
      // ignore storage errors
    }
  }

  _savePrefs() {
    try {
      if (typeof localStorage === 'undefined') return;
      localStorage.setItem(
        SFX_STORAGE_KEY,
        JSON.stringify({ enabled: this.enabled, volume: this.volume })
      );
    } catch {
      // ignore storage errors
    }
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

  playLaunch(pitch = 1.0) {
    if (this.muted || !this.isContextReady()) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(190 * pitch, t);
    osc.frequency.exponentialRampToValueAtTime(520 * pitch, t + 0.14);
    gain.gain.setValueAtTime(0.18, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.16);
    osc.connect(gain).connect(this.getOutputNode());
    osc.start(t);
    osc.stop(t + 0.17);

    // Paper whoosh burst
    const src = this.ctx.createBufferSource();
    src.buffer = this._noiseBuffer(0.14);
    const flt = this.ctx.createBiquadFilter();
    flt.type = 'bandpass';
    flt.frequency.setValueAtTime(900 * pitch, t);
    flt.Q.value = 1.4;
    const ng = this.ctx.createGain();
    ng.gain.setValueAtTime(0.12, t);
    ng.gain.exponentialRampToValueAtTime(0.001, t + 0.14);
    src.connect(flt).connect(ng).connect(this.getOutputNode());
    src.start(t);
  }

  playExplosion(scale = 1.0) {
    if (this.muted || !this.isContextReady()) return;
    const t = this.ctx.currentTime;
    const dur = Math.min(0.65, 0.28 + scale * 0.22);

    // Warm thump
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(140 / Math.sqrt(scale), t);
    osc.frequency.exponentialRampToValueAtTime(34, t + dur);
    gain.gain.setValueAtTime(Math.min(0.35, 0.24 * scale), t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + dur);
    osc.connect(gain).connect(this.getOutputNode());
    osc.start(t);
    osc.stop(t + dur + 0.02);

    // Paper-tear crackle noise
    const src = this.ctx.createBufferSource();
    src.buffer = this._noiseBuffer(dur);
    const flt = this.ctx.createBiquadFilter();
    flt.type = 'lowpass';
    flt.frequency.setValueAtTime(1600, t);
    flt.frequency.exponentialRampToValueAtTime(240, t + dur);
    const ng = this.ctx.createGain();
    ng.gain.setValueAtTime(Math.min(0.28, 0.2 * scale), t);
    ng.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(flt).connect(ng).connect(this.getOutputNode());
    src.start(t);
  }

  playBounce(intensity = 1.0) {
    if (this.muted || !this.isContextReady()) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(220 + Math.random() * 60, t);
    osc.frequency.exponentialRampToValueAtTime(95, t + 0.07);
    gain.gain.setValueAtTime(Math.min(0.14, 0.1 * intensity), t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.075);
    osc.connect(gain).connect(this.getOutputNode());
    osc.start(t);
    osc.stop(t + 0.08);
  }

  playJump(backflip = false) {
    if (this.muted || !this.isContextReady()) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(backflip ? 280 : 210, t);
    osc.frequency.exponentialRampToValueAtTime(backflip ? 580 : 410, t + 0.12);
    gain.gain.setValueAtTime(0.12, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.14);
    osc.connect(gain).connect(this.getOutputNode());
    osc.start(t);
    osc.stop(t + 0.15);
  }

  playWhack() {
    if (this.muted || !this.isContextReady()) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(320, t);
    osc.frequency.exponentialRampToValueAtTime(90, t + 0.13);
    gain.gain.setValueAtTime(0.18, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.14);
    osc.connect(gain).connect(this.getOutputNode());
    osc.start(t);
    osc.stop(t + 0.15);
  }

  playHurt() {
    if (this.muted || !this.isContextReady()) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(260, t);
    osc.frequency.exponentialRampToValueAtTime(115, t + 0.12);
    gain.gain.setValueAtTime(0.13, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.13);
    osc.connect(gain).connect(this.getOutputNode());
    osc.start(t);
    osc.stop(t + 0.14);
  }

  playSplash() {
    if (this.muted || !this.isContextReady()) return;
    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this._noiseBuffer(0.42);
    const flt = this.ctx.createBiquadFilter();
    flt.type = 'bandpass';
    flt.frequency.setValueAtTime(1100, t);
    flt.frequency.exponentialRampToValueAtTime(320, t + 0.4);
    flt.Q.value = 1.1;
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.22, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.42);
    src.connect(flt).connect(gain).connect(this.getOutputNode());
    src.start(t);
  }

  playBeep(freq = 760) {
    if (this.muted || !this.isContextReady()) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, t);
    gain.gain.setValueAtTime(0.1, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.08);
    osc.connect(gain).connect(this.getOutputNode());
    osc.start(t);
    osc.stop(t + 0.09);
  }

  playTurnStart() {
    if (this.muted || !this.isContextReady()) return;
    const notes = [440, 554.37, 659.25];
    notes.forEach((f, idx) => {
      const t = this.ctx.currentTime + idx * 0.065;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(f, t);
      gain.gain.setValueAtTime(0.09, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.16);
      osc.connect(gain).connect(this.getOutputNode());
      osc.start(t);
      osc.stop(t + 0.17);
    });
  }

  playWeaponSwitch() {
    if (this.muted || !this.isContextReady()) return;
    const t = this.ctx.currentTime;
    // Crisp paper rustle + wooden pop
    const src = this.ctx.createBufferSource();
    src.buffer = this._noiseBuffer(0.09);
    const flt = this.ctx.createBiquadFilter();
    flt.type = 'bandpass';
    flt.frequency.setValueAtTime(1400, t);
    flt.Q.value = 1.6;
    const ng = this.ctx.createGain();
    ng.gain.setValueAtTime(0.11, t);
    ng.gain.exponentialRampToValueAtTime(0.001, t + 0.09);
    src.connect(flt).connect(ng).connect(this.getOutputNode());
    src.start(t);

    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(360, t);
    osc.frequency.exponentialRampToValueAtTime(640, t + 0.07);
    gain.gain.setValueAtTime(0.09, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.08);
    osc.connect(gain).connect(this.getOutputNode());
    osc.start(t);
    osc.stop(t + 0.09);
  }

  playDig() {
    if (this.muted || !this.isContextReady()) return;
    const t = this.ctx.currentTime;
    // Tactile earthy crunch + spade scoop scrape
    const src = this.ctx.createBufferSource();
    src.buffer = this._noiseBuffer(0.22);
    const flt = this.ctx.createBiquadFilter();
    flt.type = 'bandpass';
    flt.frequency.setValueAtTime(520, t);
    flt.frequency.exponentialRampToValueAtTime(240, t + 0.2);
    flt.Q.value = 1.2;
    const ng = this.ctx.createGain();
    ng.gain.setValueAtTime(0.22, t);
    ng.gain.exponentialRampToValueAtTime(0.001, t + 0.22);
    src.connect(flt).connect(ng).connect(this.getOutputNode());
    src.start(t);

    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(160, t);
    osc.frequency.exponentialRampToValueAtTime(68, t + 0.14);
    gain.gain.setValueAtTime(0.14, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.15);
    osc.connect(gain).connect(this.getOutputNode());
    osc.start(t);
    osc.stop(t + 0.16);
  }

  playGrappleClink() {
    if (this.muted || !this.isContextReady()) return;
    const t = this.ctx.currentTime;
    const freqs = [1180, 1720];
    freqs.forEach((f, idx) => {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = idx === 0 ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(f, t + idx * 0.02);
      osc.frequency.exponentialRampToValueAtTime(f * 0.86, t + 0.15 + idx * 0.02);
      gain.gain.setValueAtTime(0.12 / (idx + 1), t + idx * 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.16 + idx * 0.02);
      osc.connect(gain).connect(this.getOutputNode());
      osc.start(t + idx * 0.02);
      osc.stop(t + 0.18 + idx * 0.02);
    });
  }

  playWoodBuild() {
    if (this.muted || !this.isContextReady()) return;
    // Double wooden hammer tap
    [0, 0.09].forEach((offset, idx) => {
      const t = this.ctx.currentTime + offset;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(idx === 0 ? 290 : 350, t);
      osc.frequency.exponentialRampToValueAtTime(115, t + 0.08);
      gain.gain.setValueAtTime(0.18, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.09);
      osc.connect(gain).connect(this.getOutputNode());
      osc.start(t);
      osc.stop(t + 0.1);
    });
  }

  playVictory(won = true) {
    if (this.muted || !this.isContextReady()) return;
    const notes = won ? [523.25, 659.25, 783.99, 1046.5] : [392, 349.23, 311.13, 261.63];
    notes.forEach((f, idx) => {
      const t = this.ctx.currentTime + idx * 0.11;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(f, t);
      gain.gain.setValueAtTime(0.12, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.34);
      osc.connect(gain).connect(this.getOutputNode());
      osc.start(t);
      osc.stop(t + 0.35);
    });
  }

  playTrophy(tierRank = 0) {
    if (this.muted || !this.isContextReady()) return;
    const notes =
      tierRank >= 3
        ? [523.25, 659.25, 783.99, 1046.5, 1318.5]
        : tierRank >= 2
          ? [523.25, 659.25, 783.99, 1046.5]
          : [587.33, 739.99, 880];
    notes.forEach((f, idx) => {
      const t = this.ctx.currentTime + idx * 0.075;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(f, t);
      gain.gain.setValueAtTime(0.11, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.26);
      osc.connect(gain).connect(this.getOutputNode());
      osc.start(t);
      osc.stop(t + 0.27);
    });
  }
}

export const sfx = new SoundFX();
