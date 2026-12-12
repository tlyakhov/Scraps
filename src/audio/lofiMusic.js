'use strict';

import { sfx } from './sfx.js';
import {
  LOFI_THEMES,
  LOFI_MOOD_CONFIG,
  getLofiThemeById,
  midiToFreq,
  createInitialLofiMoodState,
  applyDamageToLofiSurge,
  stepLofiMoodState,
  selectChordForBar,
} from './lofiMood.js';

const STORAGE_KEY = 'scraps_lofi_music_v1';

const SEQUENCER_CONFIG = Object.freeze({
  SCHEDULER_INTERVAL_MS: 25,
  LOOKAHEAD_SEC: 0.13,
  STEPS_PER_BAR: 16,
  BARS_PER_PHRASE: 4,
  DEFAULT_VOLUME: 0.44,
  PAUSED_VOLUME_SCALE: 0.42,
  SNARE_LAIDBACK_OFFSET_SEC: 0.007,
  HUMANIZE_MAX_SEC: 0.006,
  CHORD_STRUM_STEP_SEC: 0.015,
  VINYL_BUFFER_SEC: 4.0,
  NOISE_BUFFER_SEC: 0.4,
  DELAY_FEEDBACK: 0.24,
  DELAY_FILTER_HZ: 1450,
  DELAY_WET_GAIN: 0.22,
});

/**
 * Procedural Lo-Fi Hip-Hop Music Engine built on Web Audio API.
 * Shares `sfx.ctx` so audio unlocks cleanly on first user interaction.
 *
 * Features:
 *  - 8 distinct chill lo-fi hip-hop themes (Rhodes, Wurlitzer, felt piano, nylon guitar, vibraphone)
 *  - Analog tape saturation, warm dynamic low-pass filter, vinyl crackle bed & tape echo
 *  - Smooth, subtle procedural morphing driven by match state:
 *      * Balanced healthy teams -> relaxed, low-intensity groove
 *      * High turn damage / KO  -> subtle rhythmic & melodic lift that decays organically
 *      * Low-HP team drama      -> modal chord substitutions, velvety tape strings & dark heartbeat tom
 */
class LofiMusicEngine {
  constructor() {
    this.enabled = true;
    this.volume = SEQUENCER_CONFIG.DEFAULT_VOLUME;
    this.autoTheme = true;
    this.themeIndex = 0;
    this.theme = LOFI_THEMES[0];

    this.mood = createInitialLofiMoodState();
    this.isPaused = false;
    this.isRunning = false;
    this.initializedGraph = false;

    this._timerId = null;
    this._nextStepTime = 0;
    this._stepInBar = 0;
    this._barInPhrase = 0;
    this._phraseCount = 0;
    this._listeners = new Set();

    // Web Audio nodes (lazily created once sfx.ctx is available)
    this._masterGain = null;
    this._masterFilter = null;
    this._compressor = null;
    this._saturator = null;
    this._delayNode = null;
    this._delayWet = null;
    this._vinylGain = null;
    this._vinylSource = null;
    this._shortNoiseBuffer = null;

    this._loadPrefs();
  }

  _loadPrefs() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (typeof parsed.enabled === 'boolean') this.enabled = parsed.enabled;
      if (typeof parsed.volume === 'number' && Number.isFinite(parsed.volume)) {
        this.volume = Math.max(0, Math.min(1, parsed.volume));
      }
      if (typeof parsed.autoTheme === 'boolean') this.autoTheme = parsed.autoTheme;
      if (typeof parsed.themeId === 'string') {
        const idx = LOFI_THEMES.findIndex((t) => t.id === parsed.themeId);
        if (idx >= 0) {
          this.themeIndex = idx;
          this.theme = LOFI_THEMES[idx];
        }
      }
    } catch {
      // Ignore storage errors in restricted environments
    }
  }

  _savePrefs() {
    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          enabled: this.enabled,
          volume: this.volume,
          autoTheme: this.autoTheme,
          themeId: this.theme.id,
        })
      );
    } catch {
      // Ignore storage errors
    }
  }

  subscribe(fn) {
    if (typeof fn !== 'function') return () => {};
    this._listeners.add(fn);
    return () => this._listeners.delete(fn);
  }

  _emitState() {
    const st = this.getState();
    for (const fn of this._listeners) {
      try {
        fn(st);
      } catch {
        // Keep audio loop isolated from UI listener exceptions
      }
    }
  }

  getState() {
    return {
      enabled: this.enabled,
      effectiveMuted: !this.enabled || sfx.muted,
      volume: this.volume,
      autoTheme: this.autoTheme,
      theme: this.theme,
      themeId: this.theme.id,
      themeName: this.theme.name,
      themeVibe: this.theme.vibe,
      themes: LOFI_THEMES,
      moodId: this.mood.moodId,
      moodLabel: this.mood.moodLabel,
      intensity: this.mood.intensity,
      drama: this.mood.drama,
    };
  }

  /**
   * Unlocks the shared AudioContext and starts the lookahead lo-fi scheduler.
   */
  unlockAndStart() {
    sfx.unlock();
    const ctx = sfx.ctx;
    if (!ctx) return;

    if (!this.initializedGraph) {
      this._buildMasterBus(ctx);
    }
    this._syncMasterAudioParams();

    if (!this.isRunning) {
      this.isRunning = true;
      this._nextStepTime = ctx.currentTime + 0.08;
      this._timerId = window.setInterval(
        () => this._schedulerTick(),
        SEQUENCER_CONFIG.SCHEDULER_INTERVAL_MS
      );
    }
  }

  _buildMasterBus(ctx) {
    this.initializedGraph = true;

    this._masterGain = ctx.createGain();
    this._masterGain.gain.value = 0.0001;

    this._masterFilter = ctx.createBiquadFilter();
    this._masterFilter.type = 'lowpass';
    this._masterFilter.frequency.value = LOFI_MOOD_CONFIG.FILTER_CHILL_HZ;
    this._masterFilter.Q.value = 0.7;

    // Gentle analog tape soft-saturation curve
    this._saturator = ctx.createWaveShaper();
    this._saturator.curve = this._makeTapeCurve(256, 1.85);
    this._saturator.oversample = '2x';

    // Subtle lo-fi glue compressor
    this._compressor = ctx.createDynamicsCompressor();
    this._compressor.threshold.value = -16;
    this._compressor.knee.value = 18;
    this._compressor.ratio.value = 3.2;
    this._compressor.attack.value = 0.014;
    this._compressor.release.value = 0.19;

    // Warm filtered tape delay send
    this._delayNode = ctx.createDelay(1.0);
    this._delayNode.delayTime.value = this._getDelayTimeSec();
    const delayFilter = ctx.createBiquadFilter();
    delayFilter.type = 'lowpass';
    delayFilter.frequency.value = SEQUENCER_CONFIG.DELAY_FILTER_HZ;
    const delayFeedback = ctx.createGain();
    delayFeedback.gain.value = SEQUENCER_CONFIG.DELAY_FEEDBACK;
    this._delayWet = ctx.createGain();
    this._delayWet.gain.value = SEQUENCER_CONFIG.DELAY_WET_GAIN;

    this._delayNode.connect(delayFilter);
    delayFilter.connect(delayFeedback);
    delayFeedback.connect(this._delayNode);
    delayFilter.connect(this._delayWet);
    this._delayWet.connect(this._saturator);

    // Master chain: instruments -> saturator -> filter -> compressor -> masterGain -> destination
    this._saturator.connect(this._masterFilter);
    this._masterFilter.connect(this._compressor);
    this._compressor.connect(this._masterGain);
    this._masterGain.connect(ctx.destination);

    // Reusable noise buffer for brushed hats & snare
    this._shortNoiseBuffer = this._createNoiseBuffer(ctx, SEQUENCER_CONFIG.NOISE_BUFFER_SEC);

    // Continuous cozy vinyl crackle & subtle warm tape hiss bed
    this._startVinylBed(ctx);
  }

  _makeTapeCurve(samples, drive) {
    const curve = new Float32Array(samples);
    for (let i = 0; i < samples; i++) {
      const x = (i * 2) / (samples - 1) - 1;
      curve[i] = Math.tanh(x * drive) / Math.tanh(drive);
    }
    return curve;
  }

  _createNoiseBuffer(ctx, durationSec) {
    const len = Math.max(1, Math.floor(ctx.sampleRate * durationSec));
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const ch = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      ch[i] = Math.random() * 2 - 1;
    }
    return buf;
  }

  _startVinylBed(ctx) {
    const sr = ctx.sampleRate;
    const len = Math.floor(sr * SEQUENCER_CONFIG.VINYL_BUFFER_SEC);
    const buf = ctx.createBuffer(1, len, sr);
    const ch = buf.getChannelData(0);

    // Soft pink-ish tape warmth + sparse gentle vinyl micro-pops
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.997 * b0 + white * 0.029;
      b1 = 0.985 * b1 + white * 0.032;
      b2 = 0.950 * b2 + white * 0.048;
      let sample = (b0 + b1 + b2) * 0.16;

      // Occasional warm vinyl dust tick
      const r = Math.random();
      if (r < 0.00028) {
        sample += (Math.random() * 2 - 1) * 0.65;
      } else if (r < 0.00085) {
        sample += (Math.random() * 2 - 1) * 0.24;
      }
      ch[i] = sample;
    }

    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;

    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 380;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 4600;

    this._vinylGain = ctx.createGain();
    this._vinylGain.gain.value = 0.04 * (this.theme.vinylLevel || 0.22);

    src.connect(hp);
    hp.connect(lp);
    lp.connect(this._vinylGain);
    this._vinylGain.connect(this._masterGain);
    src.start(ctx.currentTime);
    this._vinylSource = src;
  }

  _getEffectiveBpm() {
    return this.theme.bpm * (this.mood.tempoScale || 1.0);
  }

  _getDelayTimeSec() {
    const beatSec = 60 / this._getEffectiveBpm();
    return Math.min(0.95, beatSec * 0.75); // dotted-eighth chill tape echo
  }

  _syncMasterAudioParams() {
    const ctx = sfx.ctx;
    if (!ctx || !this.initializedGraph) return;
    const now = ctx.currentTime;

    const shouldPlay = this.enabled && !sfx.muted;
    const pauseScale =
      1 - (1 - SEQUENCER_CONFIG.PAUSED_VOLUME_SCALE) * (this.mood.pauseDuck || 0);
    const targetGain = shouldPlay ? Math.max(0.0001, this.volume * pauseScale * 0.52) : 0.0001;

    this._masterGain.gain.setTargetAtTime(targetGain, now, 0.09);
    this._masterFilter.frequency.setTargetAtTime(
      Math.max(480, Math.min(4200, this.mood.filterHz || LOFI_MOOD_CONFIG.FILTER_CHILL_HZ)),
      now,
      0.16
    );
    if (this._vinylGain) {
      const vBase = (this.theme.vinylLevel || 0.22) * 0.14;
      this._vinylGain.gain.setTargetAtTime(shouldPlay ? vBase : 0.0001, now, 0.2);
    }
    if (this._delayNode) {
      this._delayNode.delayTime.setTargetAtTime(this._getDelayTimeSec(), now, 0.25);
    }
  }

  toggleEnabled() {
    this.enabled = !this.enabled;
    this._savePrefs();
    if (this.enabled) {
      this.unlockAndStart();
    } else {
      this._syncMasterAudioParams();
    }
    this._emitState();
    return this.enabled;
  }

  setEnabled(enabled) {
    this.enabled = !!enabled;
    this._savePrefs();
    if (this.enabled) {
      this.unlockAndStart();
    } else {
      this._syncMasterAudioParams();
    }
    this._emitState();
  }

  setVolume(vol) {
    this.volume = Math.max(0, Math.min(1, Number(vol) || 0));
    this._savePrefs();
    this._syncMasterAudioParams();
    this._emitState();
  }

  syncGlobalMute() {
    this._syncMasterAudioParams();
    this._emitState();
  }

  setPaused(paused) {
    this.isPaused = !!paused;
  }

  /**
   * Switches immediately to a specific theme ID (or `'auto'` to re-enable per-match shuffle).
   */
  setTheme(themeIdOrAuto) {
    if (themeIdOrAuto === 'auto') {
      this.autoTheme = true;
      this._savePrefs();
      this._emitState();
      return this.theme;
    }

    const idx = LOFI_THEMES.findIndex((t) => t.id === themeIdOrAuto);
    if (idx >= 0) {
      this.autoTheme = false;
      this.themeIndex = idx;
      this.theme = LOFI_THEMES[idx];
      this._savePrefs();
      this._syncMasterAudioParams();
      this._emitState();
    }
    return this.theme;
  }

  /**
   * Cycles manually to the next theme among all 8 chill lo-fi themes.
   */
  nextTheme() {
    this.themeIndex = (this.themeIndex + 1) % LOFI_THEMES.length;
    this.theme = LOFI_THEMES[this.themeIndex];
    this.autoTheme = false;
    this._savePrefs();
    this.unlockAndStart();
    this._syncMasterAudioParams();
    this._emitState();
    return this.theme;
  }

  /**
   * Automatically selects a fresh theme when starting a new match (if Auto Shuffle is enabled).
   */
  selectMatchTheme() {
    if (!this.autoTheme) {
      this._syncMasterAudioParams();
      return this.theme;
    }
    // Rotate to a different theme than the currently playing one so every match feels fresh
    const step = 1 + Math.floor(Math.random() * (LOFI_THEMES.length - 1));
    this.themeIndex = (this.themeIndex + step) % LOFI_THEMES.length;
    this.theme = LOFI_THEMES[this.themeIndex];
    this._barInPhrase = 0;
    this._stepInBar = 0;
    this.mood.damageSurge = 0;
    this._syncMasterAudioParams();
    this._emitState();
    return this.theme;
  }

  /**
   * Called whenever damage is dealt during a turn. Large bursts gently elevate the beat.
   */
  notifyDamage(amount, { isElimination = false } = {}) {
    if (amount <= 0 && !isElimination) return;
    this.mood.damageSurge = applyDamageToLofiSurge(
      this.mood.damageSurge,
      amount,
      isElimination
    );
  }

  notifyElimination() {
    this.mood.damageSurge = applyDamageToLofiSurge(this.mood.damageSurge, 0, true);
  }

  /**
   * Updates smooth procedural mood state from the current game snapshot.
   */
  update(dt, snapshot = {}) {
    const prevMoodId = this.mood.moodId;
    this.mood = stepLofiMoodState(
      this.mood,
      { ...snapshot, isPaused: snapshot.isPaused ?? this.isPaused },
      dt
    );
    this._syncMasterAudioParams();
    if (this.mood.moodId !== prevMoodId) {
      this._emitState();
    }
  }

  // ---------------------------------------------------------------------------
  // High-Precision Web Audio Lookahead Sequencer
  // ---------------------------------------------------------------------------

  _schedulerTick() {
    const ctx = sfx.ctx;
    if (!ctx || ctx.state !== 'running' || !this.initializedGraph) return;
    if (!this.enabled || sfx.muted) {
      this._nextStepTime = ctx.currentTime + 0.05;
      return;
    }

    // Recover cleanly if tab was backgrounded
    if (this._nextStepTime < ctx.currentTime - 0.35) {
      this._nextStepTime = ctx.currentTime + 0.05;
    }

    const stepDur = 60 / this._getEffectiveBpm() / 4; // 16th-note duration
    while (this._nextStepTime < ctx.currentTime + SEQUENCER_CONFIG.LOOKAHEAD_SEC) {
      this._scheduleStep(this._stepInBar, this._barInPhrase, this._nextStepTime, stepDur);

      this._nextStepTime += stepDur;
      this._stepInBar++;
      if (this._stepInBar >= SEQUENCER_CONFIG.STEPS_PER_BAR) {
        this._stepInBar = 0;
        this._barInPhrase = (this._barInPhrase + 1) % SEQUENCER_CONFIG.BARS_PER_PHRASE;
        if (this._barInPhrase === 0) {
          this._phraseCount++;
        }
      }
    }
  }

  _scheduleStep(step, bar, baseTime, stepDur) {
    const ctx = sfx.ctx;
    const theme = this.theme;
    const mood = this.mood;

    // Apply authentic chill lo-fi swing on odd 16th steps + micro-humanization
    const swingOffset = step % 2 === 1 ? stepDur * (theme.swing || 0.14) : 0;
    const humanize = (Math.random() - 0.5) * SEQUENCER_CONFIG.HUMANIZE_MAX_SEC;
    const t = Math.max(ctx.currentTime + 0.005, baseTime + swingOffset + humanize);

    const chord = selectChordForBar(theme, bar, mood.drama);

    // 1. Warm Lo-Fi Chords (downbeat of each bar + gentle syncopated comping on higher intensity)
    if (step === 0) {
      this._playChord(ctx, chord.notes, t, stepDur * 14.5, 0.24 + mood.intensity * 0.05);
      // Velvet dramatic tape string pad blooms subtly when a team is low on HP
      if (mood.padLevel > 0.03) {
        this._playDramaticPad(ctx, chord, t, stepDur * 16.5, mood.padLevel * 0.16);
      }
    } else if (step === 10 && mood.intensity > 0.42) {
      // Soft off-beat Rhodes ghost comping when the match heats up
      this._playChord(ctx, chord.notes.slice(1), t, stepDur * 4.5, 0.11 * mood.intensity);
    }

    // 2. Warm Bassline (root on downbeat; subtle passing / octave pickups as bassMotion rises)
    if (step === 0) {
      this._playBass(ctx, chord.bass, t, stepDur * 7.5, 0.34);
    } else if (step === 10 && mood.bassMotion > 0.28) {
      const pickupMidi = mood.drama > 0.48 ? chord.bass + 7 : chord.bass + 12;
      this._playBass(ctx, pickupMidi, t, stepDur * 4.2, 0.22 + mood.bassMotion * 0.08);
    } else if (step === 14 && mood.bassMotion > 0.52) {
      // Tasteful half-step or fifth lead-in to next bar's chord root
      const nextChord = selectChordForBar(theme, bar + 1, mood.drama);
      const approach = nextChord.bass > chord.bass ? nextChord.bass - 2 : nextChord.bass + 2;
      this._playBass(ctx, approach, t, stepDur * 2.1, 0.18 + mood.bassMotion * 0.07);
    }

    // 3. Dusty Boom-Bap Drums
    const kickVel = theme.drums.kick[step] || 0;
    if (kickVel > 0) {
      // Secondary kicks soften when ultra-chill, gain subtle weight with intensity
      const scale = step === 0 ? 1.0 : 0.68 + mood.drumDensity * 0.32;
      this._playKick(ctx, t, kickVel * scale * 0.44);
    }

    const snareVel = theme.drums.snare[step] || 0;
    if (snareVel > 0) {
      // Keep main backbeats (4, 12) always present; ghost snares emerge as intensity lifts
      const isGhost = step !== 4 && step !== 12;
      if (!isGhost || mood.drumDensity > 0.46) {
        const vel = snareVel * (isGhost ? 0.55 * mood.drumDensity : 0.85 + mood.intensity * 0.15);
        this._playSnare(ctx, t + SEQUENCER_CONFIG.SNARE_LAIDBACK_OFFSET_SEC, vel * 0.28);
      }
    }

    const hatVel = theme.drums.hat[step] || 0;
    if (hatVel > 0) {
      this._playHat(ctx, t, hatVel * (0.09 + mood.drumDensity * 0.06), false);
    }

    const ghostHatVel = theme.drums.ghostHat[step] || 0;
    if (ghostHatVel > 0 && mood.drumDensity > 0.34) {
      const ghostAmt = (mood.drumDensity - 0.34) / 0.66;
      this._playHat(ctx, t, ghostHatVel * ghostAmt * 0.12, true);
    }

    // Subtle dark muffled heartbeat tom pickup on dramatic turns (bar 1 & 3, step 14)
    if (mood.drama >= 0.38 && step === 14 && (bar === 1 || bar === 3)) {
      this._playDramaticTom(ctx, t, chord.bass + 5, 0.18 * mood.drama);
    }

    // 4. Sparse Chill Lead Motif (breathes across bars so it never feels busy!)
    const motif =
      mood.drama >= LOFI_MOOD_CONFIG.DRAMATIC_CHORD_PARTIAL_THRESHOLD
        ? theme.dramaticMelodySteps
        : theme.melodySteps;
    const hit = motif.find((m) => m.step === step);
    if (hit) {
      // Rest some bars when chill; play more phrases gently as leadDensity rises
      const barWindow = (bar + this._phraseCount) % 2 === 0;
      const playChance = barWindow ? 0.42 + mood.leadDensity * 0.52 : 0.12 + mood.leadDensity * 0.58;
      if (Math.random() < playChance) {
        const octShift = mood.intensity > 0.68 && bar === 3 ? 0 : 0;
        this._playLead(ctx, hit.note + octShift, t, stepDur * (hit.dur + 0.8), 0.15 + mood.leadDensity * 0.06);
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Procedural Lo-Fi Instrument Voices
  // ---------------------------------------------------------------------------

  _playChord(ctx, midiNotes, startTime, duration, volume) {
    const voice = this.theme.keysVoice;
    const wobble = this.theme.tapeWobbleCents || 6;
    const perNoteGain = volume / Math.max(3, midiNotes.length);

    midiNotes.forEach((midi, idx) => {
      const t = startTime + idx * SEQUENCER_CONFIG.CHORD_STRUM_STEP_SEC;
      const freq = midiToFreq(midi);
      const detuneDrift = (Math.random() - 0.5) * wobble;

      const osc1 = ctx.createOscillator();
      const osc2 = ctx.createOscillator();
      const flt = ctx.createBiquadFilter();
      const gain = ctx.createGain();

      flt.type = 'lowpass';
      switch (voice) {
        case 'wurlitzer':
          osc1.type = 'triangle';
          osc2.type = 'sine';
          osc2.frequency.setValueAtTime(freq * 2, t);
          flt.frequency.setValueAtTime(1950, t);
          flt.frequency.exponentialRampToValueAtTime(860, t + duration);
          break;
        case 'felt_piano':
          osc1.type = 'triangle';
          osc2.type = 'sine';
          osc2.frequency.setValueAtTime(freq, t);
          flt.frequency.setValueAtTime(1400, t);
          flt.frequency.exponentialRampToValueAtTime(520, t + duration);
          break;
        case 'nylon_pluck':
          osc1.type = 'triangle';
          osc2.type = 'sawtooth';
          osc2.frequency.setValueAtTime(freq, t);
          flt.frequency.setValueAtTime(2200, t);
          flt.frequency.exponentialRampToValueAtTime(640, t + Math.min(duration, 0.9));
          break;
        case 'vibraphone':
          osc1.type = 'sine';
          osc2.type = 'sine';
          osc2.frequency.setValueAtTime(freq * 2, t);
          flt.frequency.setValueAtTime(2600, t);
          break;
        default: // 'rhodes'
          osc1.type = 'sine';
          osc2.type = 'triangle';
          osc2.frequency.setValueAtTime(freq * 2, t);
          flt.frequency.setValueAtTime(1850, t);
          flt.frequency.exponentialRampToValueAtTime(760, t + duration);
          break;
      }

      osc1.frequency.setValueAtTime(freq, t);
      osc1.detune.setValueAtTime(detuneDrift, t);
      osc1.detune.linearRampToValueAtTime(-detuneDrift * 0.8, t + duration);
      osc2.detune.setValueAtTime(detuneDrift + 3.5, t);

      const g2 = ctx.createGain();
      g2.gain.value = voice === 'nylon_pluck' ? 0.16 : voice === 'vibraphone' ? 0.12 : 0.22;

      const attack = voice === 'nylon_pluck' ? 0.008 : 0.024;
      const decayDur = voice === 'nylon_pluck' ? Math.min(duration, 1.25) : duration;
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.linearRampToValueAtTime(perNoteGain, t + attack);
      gain.gain.exponentialRampToValueAtTime(perNoteGain * 0.34, t + decayDur * 0.45);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + decayDur);

      osc1.connect(flt);
      osc2.connect(g2);
      g2.connect(flt);
      flt.connect(gain);
      gain.connect(this._saturator);
      if (this._delayNode) gain.connect(this._delayNode);

      osc1.start(t);
      osc2.start(t);
      osc1.stop(t + decayDur + 0.04);
      osc2.stop(t + decayDur + 0.04);
    });
  }

  _playBass(ctx, midi, t, duration, volume) {
    const freq = midiToFreq(midi);
    const voice = this.theme.bassVoice;

    const osc = ctx.createOscillator();
    const flt = ctx.createBiquadFilter();
    const gain = ctx.createGain();
    flt.type = 'lowpass';

    switch (voice) {
      case 'upright':
        osc.type = 'triangle';
        flt.frequency.setValueAtTime(520, t);
        flt.frequency.exponentialRampToValueAtTime(160, t + Math.min(duration, 0.8));
        break;
      case 'muted_bass':
        osc.type = 'sawtooth';
        flt.frequency.setValueAtTime(420, t);
        flt.frequency.exponentialRampToValueAtTime(150, t + Math.min(duration, 0.65));
        break;
      default: // 'sub_sine'
        osc.type = 'sine';
        flt.frequency.setValueAtTime(280, t);
        break;
    }

    osc.frequency.setValueAtTime(freq, t);
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(volume, t + 0.018);
    gain.gain.exponentialRampToValueAtTime(volume * 0.55, t + duration * 0.55);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + duration);

    osc.connect(flt);
    flt.connect(gain);
    gain.connect(this._saturator);

    osc.start(t);
    osc.stop(t + duration + 0.03);
  }

  _playLead(ctx, midi, t, duration, volume) {
    const freq = midiToFreq(midi);
    const voice = this.theme.leadVoice;
    const wobble = (this.theme.tapeWobbleCents || 6) * 1.1;

    const osc = ctx.createOscillator();
    const flt = ctx.createBiquadFilter();
    const gain = ctx.createGain();
    flt.type = 'lowpass';

    let attack = 0.025;
    switch (voice) {
      case 'muted_horn':
        osc.type = 'sawtooth';
        flt.frequency.setValueAtTime(720, t);
        flt.frequency.linearRampToValueAtTime(1250, t + 0.14);
        flt.frequency.exponentialRampToValueAtTime(640, t + duration);
        flt.Q.value = 1.6;
        attack = 0.065;
        break;
      case 'jazz_flute':
        osc.type = 'sine';
        flt.frequency.setValueAtTime(2100, t);
        attack = 0.055;
        break;
      case 'kalimba':
        osc.type = 'triangle';
        flt.frequency.setValueAtTime(2500, t);
        flt.frequency.exponentialRampToValueAtTime(820, t + Math.min(duration, 0.45));
        attack = 0.005;
        break;
      default: // 'rhodes_bell'
        osc.type = 'sine';
        flt.frequency.setValueAtTime(2300, t);
        attack = 0.012;
        break;
    }

    osc.frequency.setValueAtTime(freq, t);
    osc.detune.setValueAtTime((Math.random() - 0.5) * wobble, t);

    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(volume, t + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + duration);

    osc.connect(flt);
    flt.connect(gain);
    gain.connect(this._saturator);
    if (this._delayNode) gain.connect(this._delayNode);

    osc.start(t);
    osc.stop(t + duration + 0.04);
  }

  /**
   * Velvety, low-passed warm tape string pad that blooms subtly when a team is low on HP.
   */
  _playDramaticPad(ctx, chord, t, duration, volume) {
    const padNotes = [chord.notes[0], chord.notes[1], chord.notes[3] || chord.notes[2]];
    const perGain = volume / padNotes.length;

    for (const midi of padNotes) {
      const freq = midiToFreq(midi);
      for (const det of [-6, 6]) {
        const osc = ctx.createOscillator();
        const flt = ctx.createBiquadFilter();
        const gain = ctx.createGain();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(freq, t);
        osc.detune.setValueAtTime(det, t);

        flt.type = 'lowpass';
        flt.frequency.setValueAtTime(760, t);
        flt.Q.value = 0.6;

        gain.gain.setValueAtTime(0.0001, t);
        gain.gain.linearRampToValueAtTime(perGain * 0.55, t + Math.min(1.1, duration * 0.35));
        gain.gain.linearRampToValueAtTime(perGain * 0.45, t + duration * 0.78);
        gain.gain.exponentialRampToValueAtTime(0.0001, t + duration);

        osc.connect(flt);
        flt.connect(gain);
        gain.connect(this._saturator);

        osc.start(t);
        osc.stop(t + duration + 0.05);
      }
    }
  }

  _playKick(ctx, t, volume) {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(118, t);
    osc.frequency.exponentialRampToValueAtTime(43, t + 0.095);

    gain.gain.setValueAtTime(0.001, t);
    gain.gain.linearRampToValueAtTime(volume, t + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.24);

    osc.connect(gain);
    gain.connect(this._saturator);
    osc.start(t);
    osc.stop(t + 0.26);
  }

  _playSnare(ctx, t, volume) {
    // Dusty brushed noise snap
    if (this._shortNoiseBuffer) {
      const src = ctx.createBufferSource();
      src.buffer = this._shortNoiseBuffer;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(1750, t);
      bp.Q.value = 1.1;
      const ng = ctx.createGain();
      ng.gain.setValueAtTime(volume * 0.9, t);
      ng.gain.exponentialRampToValueAtTime(0.0001, t + 0.14);
      src.connect(bp);
      bp.connect(ng);
      ng.connect(this._saturator);
      src.start(t);
      src.stop(t + 0.15);
    }

    // Warm woody rimshot/snare body
    const body = ctx.createOscillator();
    const bg = ctx.createGain();
    body.type = 'triangle';
    body.frequency.setValueAtTime(195, t);
    body.frequency.exponentialRampToValueAtTime(128, t + 0.075);
    bg.gain.setValueAtTime(volume * 0.52, t);
    bg.gain.exponentialRampToValueAtTime(0.0001, t + 0.09);
    body.connect(bg);
    bg.connect(this._saturator);
    body.start(t);
    body.stop(t + 0.1);
  }

  _playHat(ctx, t, volume, isGhost) {
    if (!this._shortNoiseBuffer) return;
    const src = ctx.createBufferSource();
    src.buffer = this._shortNoiseBuffer;

    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.setValueAtTime(isGhost ? 6200 : 7200, t);

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(10800, t);

    const gain = ctx.createGain();
    const dur = isGhost ? 0.036 : 0.055;
    gain.gain.setValueAtTime(volume, t);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);

    src.connect(hp);
    hp.connect(lp);
    lp.connect(gain);
    gain.connect(this._saturator);

    src.start(t);
    src.stop(t + dur + 0.01);
  }

  _playDramaticTom(ctx, t, midi, volume) {
    const freq = midiToFreq(midi);
    const osc = ctx.createOscillator();
    const flt = ctx.createBiquadFilter();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq * 1.15, t);
    osc.frequency.exponentialRampToValueAtTime(freq * 0.72, t + 0.22);

    flt.type = 'lowpass';
    flt.frequency.setValueAtTime(340, t);

    gain.gain.setValueAtTime(0.001, t);
    gain.gain.linearRampToValueAtTime(volume, t + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.28);

    osc.connect(flt);
    flt.connect(gain);
    gain.connect(this._saturator);
    osc.start(t);
    osc.stop(t + 0.3);
  }
}

export const lofiMusic = new LofiMusicEngine();
export { LOFI_THEMES, getLofiThemeById };
