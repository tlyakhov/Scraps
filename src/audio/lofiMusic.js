'use strict';

import { sfx } from './sfx.js';
import { readJsonStorage, writeJsonStorage } from '../storage/storageAdapter.js';
import { createFlagBits, defineBitmaskAccessors } from '../core/bitmask.js';

/**
 * 6-bit engine state bitmask for `LofiMusicEngine`.
 * Packs playback/configuration booleans into a single integer (`this.flags`).
 */
export const LOFI_ENGINE_FLAGS = createFlagBits([
  'ENABLED',
  'AUTO_THEME',
  'PAUSED',
  'RUNNING',
  'WANTS_PLAYBACK',
  'INITIALIZED_GRAPH',
]);
import {
  LOFI_THEMES,
  LOFI_MOOD_CONFIG,
  TOTAL_SONG_BARS,
  CHORD_ARTICULATION,
  CHORD_ARPEGGIO_PATTERNS,
  getLofiThemeById,
  midiToFreq,
  resolveSongPosition,
  createInitialLofiMoodState,
  applyDamageToLofiSurge,
  stepLofiMoodState,
  selectChordForBar,
  selectChordArticulation,
} from './lofiMood.js';

const STORAGE_KEY = 'scraps_lofi_music_v1';

const SEQUENCER_CONFIG = Object.freeze({
  SCHEDULER_INTERVAL_MS: 25,
  LOOKAHEAD_SEC: 0.13,
  STEPS_PER_BAR: 16,
  DEFAULT_VOLUME: 0.44,
  PAUSED_VOLUME_SCALE: 0.42,
  SNARE_LAIDBACK_OFFSET_SEC: 0.007,
  HUMANIZE_MAX_SEC: 0.006,
  CHORD_STRUM_STEP_SEC: 0.015,
  CHORD_LUSH_ROLL_STEP_SEC: 0.052,
  VINYL_BUFFER_SEC: 4.0,
  NOISE_BUFFER_SEC: 0.4,
  DELAY_FEEDBACK: 0.26,
  DELAY_FILTER_HZ: 1450,
  DELAY_WET_GAIN: 0.24,
});

/**
 * Lo-Fi Mix Balance Constants.
 * Keeps warm Rhodes/piano chords, bass, and dusty boom-bap drums prominent while
 * tucking the syncopated jazz lead and counter-melody comfortably inside the groove.
 */
export const LOFI_MIX_CONFIG = Object.freeze({
  CHORD_BASE_GAIN: 0.29,
  CHORD_INTENSITY_GAIN: 0.055,
  CHORD_BREAKDOWN_GAIN: 0.32,
  CHORD_COMP_BASE_GAIN: 0.105,
  CHORD_COMP_INTENSITY_GAIN: 0.05,
  CHORD_ARP_BED_SCALE: 0.44,
  CHORD_ARP_NOTE_GAIN: 0.115,
  BASS_ROOT_GAIN: 0.37,
  KICK_GAIN: 0.5,
  SNARE_GAIN: 0.33,
  HAT_BASE_GAIN: 0.098,
  LEAD_BASE_GAIN: 0.056,
  LEAD_DENSITY_GAIN: 0.018,
  LEAD_SOLO_MULT: 1.02,
  COUNTER_GAIN: 0.044,
});

/**
 * Procedural Lo-Fi Hip-Hop Music Engine built on Web Audio API.
 * Shares `sfx.ctx` so audio unlocks cleanly on first user interaction.
 *
 * Features:
 *  - 8 distinct chill lo-fi hip-hop themes, each arranged as a full 104-bar (~5–6 minute)
 *    multi-section song (Intro, Verse A, Verse A2, Chorus B, Breakdown, Bridge Solo, Finale, Outro)
 *  - Distinct 8-bar chord progressions & multi-bar composed melodies for A, B, and 16-bar Bridge
 *  - Section-evolving instrumentation (drums dropping in/out, counter-melody sparkle, secondary solo voice)
 *  - Smooth, subtle procedural adaptive morphing driven by match balance, turn damage, and low-HP drama
 */
class LofiMusicEngine {
  constructor() {
    this.flags = LOFI_ENGINE_FLAGS.ENABLED | LOFI_ENGINE_FLAGS.AUTO_THEME;
    this.volume = SEQUENCER_CONFIG.DEFAULT_VOLUME;
    this.themeIndex = 0;
    this.theme = LOFI_THEMES[0];

    this.mood = createInitialLofiMoodState();

    this._timerId = null;
    this._nextStepTime = 0;
    this._stepInBar = 0;
    this._songBar = 0;
    this._currentSectionLabel = resolveSongPosition(0).section.label;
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

    // Automatically rebuild/resync music whenever AudioContext resumes after a tab switch or user gesture
    sfx.onContextResume((ctx) => {
      if (!this._wantsPlayback || !ctx || ctx.state !== 'running') return;
      if (!this.initializedGraph) {
        this._buildMasterBus(ctx);
      }
      this._syncMasterAudioParams();
      this._nextStepTime = ctx.currentTime + 0.05;
      this._ensureSchedulerRunning(ctx);
    });
  }

  _loadPrefs() {
    const parsed = readJsonStorage(STORAGE_KEY, null);
    if (!parsed || typeof parsed !== 'object') return;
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
  }

  _savePrefs() {
    writeJsonStorage(STORAGE_KEY, {
      enabled: this.enabled,
      volume: this.volume,
      autoTheme: this.autoTheme,
      themeId: this.theme.id,
    });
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
      effectiveMuted: !this.enabled || this.volume <= 0.001,
      volume: this.volume,
      autoTheme: this.autoTheme,
      theme: this.theme,
      themeId: this.theme.id,
      themeName: this.theme.name,
      themeVibe: this.theme.vibe,
      themes: LOFI_THEMES,
      sectionLabel: this._currentSectionLabel,
      moodId: this.mood.moodId,
      moodLabel: this.mood.moodLabel,
      intensity: this.mood.intensity,
      drama: this.mood.drama,
    };
  }

  _ensureSchedulerRunning(ctx) {
    if (this.isRunning || !ctx || typeof window === 'undefined') return;
    this.isRunning = true;
    this._nextStepTime = ctx.currentTime + 0.08;
    this._timerId = window.setInterval(
      () => this._schedulerTick(),
      SEQUENCER_CONFIG.SCHEDULER_INTERVAL_MS
    );
  }

  unlockAndStart(opts = {}) {
    this._wantsPlayback = true;
    sfx.unlock(opts);
    const ctx = sfx.ctx;
    if (!ctx) return;

    if (!this.initializedGraph) {
      this._buildMasterBus(ctx);
    }
    this._syncMasterAudioParams();
    this._ensureSchedulerRunning(ctx);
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

    this._saturator.connect(this._masterFilter);
    this._masterFilter.connect(this._compressor);
    this._compressor.connect(this._masterGain);
    this._masterGain.connect(ctx.destination);

    this._shortNoiseBuffer = this._createNoiseBuffer(ctx, SEQUENCER_CONFIG.NOISE_BUFFER_SEC);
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

    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.997 * b0 + white * 0.029;
      b1 = 0.985 * b1 + white * 0.032;
      b2 = 0.950 * b2 + white * 0.048;
      let sample = (b0 + b1 + b2) * 0.16;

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
    return Math.min(0.95, beatSec * 0.75);
  }

  _syncMasterAudioParams() {
    const ctx = sfx.ctx;
    if (!ctx || !this.initializedGraph) return;
    const now = ctx.currentTime;

    const shouldPlay = this.enabled && this.volume > 0.001;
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

  _resetSongPointer() {
    this._songBar = 0;
    this._stepInBar = 0;
    this._currentSectionLabel = resolveSongPosition(0).section.label;
  }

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
      this._resetSongPointer();
      this._savePrefs();
      this._syncMasterAudioParams();
      this._emitState();
    }
    return this.theme;
  }

  nextTheme() {
    this.themeIndex = (this.themeIndex + 1) % LOFI_THEMES.length;
    this.theme = LOFI_THEMES[this.themeIndex];
    this.autoTheme = false;
    this._resetSongPointer();
    this._savePrefs();
    this.unlockAndStart();
    this._syncMasterAudioParams();
    this._emitState();
    return this.theme;
  }

  selectMatchTheme() {
    if (!this.autoTheme) {
      this._syncMasterAudioParams();
      return this.theme;
    }
    const step = 1 + Math.floor(Math.random() * (LOFI_THEMES.length - 1));
    this.themeIndex = (this.themeIndex + step) % LOFI_THEMES.length;
    this.theme = LOFI_THEMES[this.themeIndex];
    this._resetSongPointer();
    this.mood.damageSurge = 0;
    this._syncMasterAudioParams();
    this._emitState();
    return this.theme;
  }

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
  // High-Precision 104-Bar Multi-Section Lookahead Sequencer
  // ---------------------------------------------------------------------------

  _schedulerTick() {
    const ctx = sfx.ctx;
    if (!ctx || ctx.state !== 'running' || !this.initializedGraph) return;
    if (typeof document !== 'undefined' && document.hidden) {
      this._nextStepTime = ctx.currentTime + 0.05;
      return;
    }
    if (!this.enabled || this.volume <= 0.001) {
      this._nextStepTime = ctx.currentTime + 0.05;
      return;
    }

    if (this._nextStepTime < ctx.currentTime - 0.35) {
      this._nextStepTime = ctx.currentTime + 0.05;
    }

    const stepDur = 60 / this._getEffectiveBpm() / 4;
    while (this._nextStepTime < ctx.currentTime + SEQUENCER_CONFIG.LOOKAHEAD_SEC) {
      this._scheduleStep(this._stepInBar, this._songBar, this._nextStepTime, stepDur);

      this._nextStepTime += stepDur;
      this._stepInBar++;
      if (this._stepInBar >= SEQUENCER_CONFIG.STEPS_PER_BAR) {
        this._stepInBar = 0;
        this._songBar++;
        if (this._songBar >= TOTAL_SONG_BARS) {
          this._songBar = 0;
          // At the end of a full ~5-6 minute song, gently advance to a new theme in Auto mode!
          if (this.autoTheme) {
            this.themeIndex = (this.themeIndex + 1) % LOFI_THEMES.length;
            this.theme = LOFI_THEMES[this.themeIndex];
            this._syncMasterAudioParams();
          }
          this._emitState();
        }
      }
    }
  }

  _scheduleStep(step, songBar, baseTime, stepDur) {
    const ctx = sfx.ctx;
    const theme = this.theme;
    const mood = this.mood;
    const pos = resolveSongPosition(songBar);
    const section = pos.section;
    const barInSec = pos.barInSection;

    if (step === 0 && section.label !== this._currentSectionLabel) {
      this._currentSectionLabel = section.label;
      this._emitState();
    }

    const swingOffset = step % 2 === 1 ? stepDur * (theme.swing || 0.14) : 0;
    const humanize = (Math.random() - 0.5) * SEQUENCER_CONFIG.HUMANIZE_MAX_SEC;
    const t = Math.max(ctx.currentTime + 0.005, baseTime + swingOffset + humanize);

    const chord = selectChordForBar(theme, barInSec, mood.drama, section.part);
    const nextChord = selectChordForBar(theme, barInSec + 1, mood.drama, section.part);
    const secData = theme.sections[section.part] || theme.sections.A;

    // 1. Warm Lo-Fi Chords, Occasional Arpeggios / Harp Rolls & Velvet Pad
    const chordVol =
      section.drumMode === 'breakdown' || section.drumMode === 'outro_fade'
        ? LOFI_MIX_CONFIG.CHORD_BREAKDOWN_GAIN
        : LOFI_MIX_CONFIG.CHORD_BASE_GAIN + mood.intensity * LOFI_MIX_CONFIG.CHORD_INTENSITY_GAIN;
    // Subtle voicing lift on Finale B for organic harmonic freshness
    const chordNotes =
      section.id === 'B3' && barInSec >= 8
        ? chord.notes.map((n, idx) => (idx === 0 ? n + 12 : n))
        : chord.notes;
    const chordArtic = selectChordArticulation(section, barInSec, songBar, this.themeIndex);
    const arpPattern = CHORD_ARPEGGIO_PATTERNS[chordArtic] || null;

    if (step === 0) {
      if (arpPattern) {
        // Softly sustain the lower chord bed underneath so arpeggiated bars keep warm harmonic body
        this._playChord(
          ctx,
          chordNotes.slice(0, 3),
          t,
          stepDur * 14.0,
          chordVol * LOFI_MIX_CONFIG.CHORD_ARP_BED_SCALE
        );
      } else if (chordArtic === CHORD_ARTICULATION.LUSH_ROLL) {
        // Dreamy harp-like chord roll opening up the voicing with a gentle top octave shimmer
        const rolledNotes = [...chordNotes, chordNotes[0] + 12];
        this._playChord(
          ctx,
          rolledNotes,
          t,
          stepDur * 15.5,
          chordVol * 1.06,
          SEQUENCER_CONFIG.CHORD_LUSH_ROLL_STEP_SEC
        );
      } else {
        this._playChord(ctx, chordNotes, t, stepDur * 15.0, chordVol);
      }

      const padAmt = Math.max(section.padFloor * 0.55, mood.padLevel);
      if (padAmt > 0.03) {
        this._playDramaticPad(ctx, chord, t, stepDur * 16.5, padAmt * 0.15);
      }
    } else if (!arpPattern && step === 10 && (section.chordComp || mood.intensity > 0.42)) {
      const compGain =
        LOFI_MIX_CONFIG.CHORD_COMP_BASE_GAIN + mood.intensity * LOFI_MIX_CONFIG.CHORD_COMP_INTENSITY_GAIN;
      this._playChord(ctx, chord.notes.slice(1), t, stepDur * 4.5, compGain);
    }

    // Play syncopated broken-chord arpeggio notes in the theme's own keys timbre
    if (arpPattern) {
      for (let i = 0; i < arpPattern.length; i++) {
        const [arpStep, noteIdx, arpDur, arpVel] = arpPattern[i];
        if (arpStep !== step) continue;
        const midi = chordNotes[noteIdx % chordNotes.length];
        const arpGain = LOFI_MIX_CONFIG.CHORD_ARP_NOTE_GAIN * arpVel * (0.94 + mood.intensity * 0.12);
        this._playChord(ctx, [midi], t, stepDur * (arpDur + 1.2), arpGain * 3.0, 0);
      }
    }

    // 2. Warm Bassline (root anchor + tasteful section & mood walking/passing notes)
    const bassLevel = section.bassLevel;
    if (bassLevel > 0.01) {
      const outroMuteBass = section.drumMode === 'outro_fade' && barInSec >= 6;
      if (!outroMuteBass) {
        if (step === 0) {
          this._playBass(ctx, chord.bass, t, stepDur * 7.8, LOFI_MIX_CONFIG.BASS_ROOT_GAIN * bassLevel);
        } else if (step === 8 && (section.drumMode === 'chorus' || section.drumMode === 'halftime')) {
          this._playBass(ctx, chord.bass + 7, t, stepDur * 4.0, 0.21 * bassLevel);
        } else if (step === 10 && (mood.bassMotion > 0.28 || section.part === 'B')) {
          const pickupMidi = mood.drama > 0.48 ? chord.bass + 7 : chord.bass + 12;
          this._playBass(ctx, pickupMidi, t, stepDur * 4.2, (0.21 + mood.bassMotion * 0.07) * bassLevel);
        } else if (step === 14 && (mood.bassMotion > 0.45 || barInSec % 4 === 3)) {
          const approach = nextChord.bass > chord.bass ? nextChord.bass - 2 : nextChord.bass + 2;
          this._playBass(ctx, approach, t, stepDur * 2.1, (0.18 + mood.bassMotion * 0.06) * bassLevel);
        }
      }
    }

    // 3. Section-Aware Dusty Boom-Bap Drums
    this._scheduleSectionDrums(ctx, theme, section, barInSec, step, t, chord, mood);

    // 4. Multi-Bar Syncopated Jazz Melody (tucked comfortably inside the chord & drum pocket!)
    const patternBars = section.part === 'bridge' ? 16 : 8;
    const melBar = barInSec % patternBars;
    const melVoice = section.useSecondaryLead ? theme.secondaryLeadVoice : theme.leadVoice;

    for (let i = 0; i < secData.melody.length; i++) {
      const m = secData.melody[i];
      if (m.bar !== melBar || m.step !== step) continue;

      let shouldPlay = true;
      let notePitch = m.note;
      let noteVol =
        (LOFI_MIX_CONFIG.LEAD_BASE_GAIN + mood.leadDensity * LOFI_MIX_CONFIG.LEAD_DENSITY_GAIN) *
        (m.vel || 0.86);

      switch (section.leadMode) {
        case 'sparse':
          // Intro / Breakdown / Outro: play complete, unbroken 4-bar lyrical phrases
          // rather than dropping alternate notes (which would fragment jazz phrasing!)
          shouldPlay =
            (section.id === 'intro' && barInSec >= 4) ||
            (section.id === 'breakdown' && barInSec >= 2 && barInSec < 6) ||
            (section.id === 'outro' && barInSec < 4);
          noteVol *= section.id === 'outro' ? Math.max(0.45, 0.82 - barInSec * 0.1) : 0.78;
          break;
        case 'ornament':
          // Verse A3: playful subtle octave lift on non-quoted tail phrases (keep jazz quotes intact!)
          if (!m.quoteId && barInSec >= 4 && i % 4 === 0 && mood.intensity > 0.32) {
            notePitch += 12;
            noteVol *= 0.82;
          }
          break;
        case 'solo':
          // 16-bar Bridge Solo: expressive full phrasing on secondary lead voice
          noteVol *= LOFI_MIX_CONFIG.LEAD_SOLO_MULT;
          break;
        default:
          // Main A/B chorus & verse melody (keep jazz quotations intact & recognizable!)
          if (!m.quoteId && section.id === 'B3' && barInSec >= 8 && i % 5 === 0) {
            notePitch += 12;
            noteVol *= 0.84;
          }
          break;
      }

      if (shouldPlay) {
        // Subtle behind-the-beat jazz pocket on syncopated melody subdivisions
        const pocketLag = step % 4 >= 2 ? 0.007 : 0;
        this._playLead(ctx, notePitch, t + pocketLag, stepDur * (m.dur + 0.75), noteVol, melVoice, {
          slide: m.slide || 0,
          durSteps: m.dur,
        });
      }
    }

    // 5. Delicate Counter-Melody Sparkle Layer (joins in A2, B1, Breakdown, B2, Bridge, Finale B)
    const counterAmt = section.counterLevel * (0.65 + mood.intensity * 0.35);
    if (counterAmt > 0.05 && secData.counter) {
      const cBar = barInSec % 8;
      for (let i = 0; i < secData.counter.length; i++) {
        const c = secData.counter[i];
        if (c.bar !== cBar || c.step !== step) continue;
        this._playLead(
          ctx,
          c.note,
          t,
          stepDur * (c.dur + 1.0),
          LOFI_MIX_CONFIG.COUNTER_GAIN * counterAmt * (c.vel || 0.5),
          theme.counterVoice
        );
      }
    }
  }

  _scheduleSectionDrums(ctx, theme, section, barInSec, step, t, chord, mood) {
    const mode = section.drumMode;
    let playKick = true;
    let playSnare = true;
    let playHat = true;
    let useChorusKick = false;
    let halfTime = false;
    let drumGainScale = 1.0;

    switch (mode) {
      case 'intro_build':
        playKick = false;
        playSnare = barInSec === 7 && (step === 12 || step === 14);
        playHat = barInSec >= 4;
        drumGainScale = 0.72;
        break;
      case 'breakdown':
        playKick = barInSec >= 6 && step === 0;
        playSnare = barInSec === 7 && (step === 12 || step === 14 || step === 15);
        playHat = barInSec >= 4;
        drumGainScale = 0.7;
        break;
      case 'halftime':
        halfTime = true;
        drumGainScale = 0.84;
        break;
      case 'reentry':
        playKick = true;
        playSnare = barInSec >= 4;
        playHat = true;
        drumGainScale = barInSec < 4 ? 0.8 : 1.0;
        break;
      case 'outro_fade':
        playKick = barInSec < 4;
        playSnare = barInSec < 4;
        playHat = barInSec < 6;
        drumGainScale = Math.max(0.35, 1 - barInSec * 0.1);
        break;
      case 'chorus':
        useChorusKick = true;
        drumGainScale = 1.06;
        break;
      default: // 'full'
        break;
    }

    if (playKick) {
      const kickArr = useChorusKick && theme.drums.chorusKick ? theme.drums.chorusKick : theme.drums.kick;
      const kickVel = halfTime ? (step === 0 ? 0.95 : step === 10 ? 0.55 : 0) : kickArr[step] || 0;
      if (kickVel > 0) {
        const scale = step === 0 ? 1.0 : 0.68 + mood.drumDensity * 0.32;
        this._playKick(ctx, t, kickVel * scale * LOFI_MIX_CONFIG.KICK_GAIN * drumGainScale);
      }
    }

    if (playSnare) {
      let snareVel = 0;
      if (halfTime) {
        snareVel = step === 8 ? 0.84 : step === 15 ? 0.22 : 0;
      } else if (mode === 'intro_build' || mode === 'breakdown') {
        snareVel = step === 12 ? 0.65 : 0.42;
      } else {
        snareVel = theme.drums.snare[step] || 0;
      }
      if (snareVel > 0) {
        const isGhost = !halfTime && step !== 4 && step !== 12 && mode !== 'intro_build' && mode !== 'breakdown';
        if (!isGhost || mood.drumDensity > 0.44 || mode === 'chorus') {
          const vel = snareVel * (isGhost ? 0.55 * mood.drumDensity : 0.85 + mood.intensity * 0.15);
          this._playSnare(
            ctx,
            t + SEQUENCER_CONFIG.SNARE_LAIDBACK_OFFSET_SEC,
            vel * LOFI_MIX_CONFIG.SNARE_GAIN * drumGainScale
          );
        }
      }
    }

    if (playHat) {
      const hatVel = theme.drums.hat[step] || 0;
      if (hatVel > 0) {
        this._playHat(
          ctx,
          t,
          hatVel * (LOFI_MIX_CONFIG.HAT_BASE_GAIN + mood.drumDensity * 0.06) * drumGainScale,
          false
        );
      }

      const ghostHatVel = theme.drums.ghostHat[step] || 0;
      if (ghostHatVel > 0 && (mood.drumDensity > 0.34 || mode === 'chorus')) {
        const ghostAmt = Math.max(mode === 'chorus' ? 0.35 : 0, (mood.drumDensity - 0.34) / 0.66);
        this._playHat(ctx, t, ghostHatVel * ghostAmt * 0.115 * drumGainScale, true);
      }
    }

    // Subtle dark muffled heartbeat tom pickup on dramatic turns or section turnarounds
    if (mood.drama >= 0.38 && step === 14 && barInSec % 2 === 1) {
      this._playDramaticTom(ctx, t, chord.bass + 5, 0.18 * mood.drama);
    }
  }

  // ---------------------------------------------------------------------------
  // Procedural Lo-Fi Instrument Voices
  // ---------------------------------------------------------------------------

  _playChord(ctx, midiNotes, startTime, duration, volume, strumStepSec = SEQUENCER_CONFIG.CHORD_STRUM_STEP_SEC) {
    const voice = this.theme.keysVoice;
    const wobble = this.theme.tapeWobbleCents || 6;
    const perNoteGain = volume / Math.max(3, midiNotes.length);

    midiNotes.forEach((midi, idx) => {
      const t = startTime + idx * strumStepSec;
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

  /**
   * Synthesizes an expressive lo-fi jazz lead note with optional pitch-scoop (`slide`),
   * lyrical sustain-then-release envelope, subtle warmth overtone, and delayed vibrato
   * on held notes (`durSteps >= 4`) so melodies sing instead of decaying mechanically.
   *
   * @param {AudioContext} ctx - Shared Web Audio context.
   * @param {number} midi - Target MIDI pitch.
   * @param {number} t - Scheduled Web Audio start time (seconds).
   * @param {number} duration - Note duration (seconds).
   * @param {number} volume - Peak amplitude.
   * @param {string|null} [voiceOverride=null] - Optional voice override (`muted_horn`, `jazz_flute`, `kalimba`, `rhodes_bell`).
   * @param {{slide?:number, durSteps?:number}} [articulation={}] - Expressive phrasing metadata.
   */
  _playLead(ctx, midi, t, duration, volume, voiceOverride = null, articulation = {}) {
    const freq = midiToFreq(midi);
    const voice = voiceOverride || this.theme.leadVoice;
    const wobble = (this.theme.tapeWobbleCents || 6) * 1.05;
    const slide = articulation?.slide || 0;
    const durSteps = articulation?.durSteps || 2;
    const safeDur = Math.max(0.08, duration);

    const osc = ctx.createOscillator();
    const flt = ctx.createBiquadFilter();
    const gain = ctx.createGain();
    flt.type = 'lowpass';

    let attack = 0.022;
    let isSustainedVoice = false;
    let overtoneLevel = 0;

    switch (voice) {
      case 'muted_horn':
        osc.type = 'sawtooth';
        flt.frequency.setValueAtTime(620, t);
        flt.frequency.linearRampToValueAtTime(1180, t + Math.min(0.16, safeDur * 0.32));
        flt.frequency.exponentialRampToValueAtTime(560, t + safeDur);
        flt.Q.value = 1.5;
        attack = 0.055;
        isSustainedVoice = true;
        overtoneLevel = 0.14;
        break;
      case 'jazz_flute':
        osc.type = 'sine';
        flt.frequency.setValueAtTime(1780, t);
        flt.frequency.exponentialRampToValueAtTime(1150, t + safeDur);
        attack = 0.048;
        isSustainedVoice = true;
        overtoneLevel = 0.09;
        break;
      case 'kalimba':
        osc.type = 'triangle';
        flt.frequency.setValueAtTime(2200, t);
        flt.frequency.exponentialRampToValueAtTime(780, t + Math.min(safeDur, 0.48));
        attack = 0.005;
        overtoneLevel = 0.08;
        break;
      default: // 'rhodes_bell'
        osc.type = 'sine';
        flt.frequency.setValueAtTime(1920, t);
        flt.frequency.exponentialRampToValueAtTime(980, t + safeDur);
        attack = 0.012;
        isSustainedVoice = durSteps >= 4;
        overtoneLevel = 0.11;
        break;
    }

    // Soulful jazz pitch-scoop (e.g. blue-note or muted-horn bend into target pitch)
    if (slide !== 0) {
      const startFreq = midiToFreq(midi + slide);
      const slideSec = voice === 'kalimba' ? 0.026 : 0.056;
      osc.frequency.setValueAtTime(startFreq, t);
      osc.frequency.exponentialRampToValueAtTime(freq, t + Math.min(slideSec, safeDur * 0.4));
    } else {
      osc.frequency.setValueAtTime(freq, t);
    }
    const baseDetune = (Math.random() - 0.5) * wobble;
    osc.detune.setValueAtTime(baseDetune, t);

    // Optional soft 2nd-harmonic warmth oscillator so horns/flutes/bells have lyrical body
    let osc2 = null;
    if (overtoneLevel > 0) {
      osc2 = ctx.createOscillator();
      osc2.type = voice === 'muted_horn' ? 'triangle' : 'sine';
      const harmRatio = voice === 'muted_horn' ? 1.0 : 2.0;
      if (slide !== 0) {
        osc2.frequency.setValueAtTime(midiToFreq(midi + slide) * harmRatio, t);
        osc2.frequency.exponentialRampToValueAtTime(
          freq * harmRatio,
          t + Math.min(0.056, safeDur * 0.4)
        );
      } else {
        osc2.frequency.setValueAtTime(freq * harmRatio, t);
      }
      osc2.detune.setValueAtTime(baseDetune + (voice === 'muted_horn' ? -4 : 3), t);
      const g2 = ctx.createGain();
      g2.gain.value = overtoneLevel;
      osc2.connect(g2);
      g2.connect(flt);
    }

    // Subtle delayed jazz vibrato LFO on sustained horn/flute notes (`durSteps >= 4`)
    let vibOsc = null;
    if (isSustainedVoice && durSteps >= 4 && safeDur >= 0.34 && (voice === 'muted_horn' || voice === 'jazz_flute')) {
      vibOsc = ctx.createOscillator();
      const vibGain = ctx.createGain();
      vibOsc.type = 'sine';
      vibOsc.frequency.setValueAtTime(5.1, t);
      const vibDepthCents = voice === 'jazz_flute' ? 10.5 : 8.5;
      vibGain.gain.setValueAtTime(0.0001, t);
      vibGain.gain.setValueAtTime(0.0001, t + Math.min(0.14, safeDur * 0.3));
      vibGain.gain.linearRampToValueAtTime(vibDepthCents, t + Math.min(0.32, safeDur * 0.65));
      vibOsc.connect(vibGain);
      vibGain.connect(osc.detune);
      if (osc2) vibGain.connect(osc2.detune);
      vibOsc.start(t);
      vibOsc.stop(t + safeDur + 0.05);
    }

    // Singing sustain-then-release phrasing contour vs percussive pluck decay
    const atkEnd = t + Math.min(attack, safeDur * 0.35);
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(volume, atkEnd);
    if (isSustainedVoice && safeDur > 0.24) {
      const sustainEnd = t + safeDur * 0.64;
      const sustainLevel = voice === 'muted_horn' || voice === 'jazz_flute' ? volume * 0.72 : volume * 0.48;
      gain.gain.linearRampToValueAtTime(sustainLevel, sustainEnd);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + safeDur);
    } else {
      gain.gain.exponentialRampToValueAtTime(Math.max(0.0001, volume * 0.42), t + safeDur * 0.5);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + safeDur);
    }

    osc.connect(flt);
    flt.connect(gain);
    gain.connect(this._saturator);
    if (this._delayNode) gain.connect(this._delayNode);

    osc.start(t);
    osc.stop(t + safeDur + 0.05);
    if (osc2) {
      osc2.start(t);
      osc2.stop(t + safeDur + 0.05);
    }
  }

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

defineBitmaskAccessors(LofiMusicEngine.prototype, 'flags', {
  enabled: LOFI_ENGINE_FLAGS.ENABLED,
  autoTheme: LOFI_ENGINE_FLAGS.AUTO_THEME,
  isPaused: LOFI_ENGINE_FLAGS.PAUSED,
  isRunning: LOFI_ENGINE_FLAGS.RUNNING,
  _wantsPlayback: LOFI_ENGINE_FLAGS.WANTS_PLAYBACK,
  initializedGraph: LOFI_ENGINE_FLAGS.INITIALIZED_GRAPH,
});

export const lofiMusic = new LofiMusicEngine();
export { LOFI_THEMES, getLofiThemeById };
