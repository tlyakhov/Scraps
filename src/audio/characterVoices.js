'use strict';

import { sfx } from './sfx.js';

/**
 * Species-Specific Goofy Human Voice Bank for all 10 Scrap species.
 *
 * Plays pre-rendered, silence-trimmed, loudness-normalized, pitched-up human voice
 * clips (`assets/audio/voices/<species>/<event>_<idx>.m4a`) via Web Audio
 * `AudioBufferSourceNode` routed through the `sfx` master gain/mute bus:
 *   turnStart | weaponSwitch | jump | backflip | shoot | hurt | knockback | drown | defeat | victory
 *
 * Features:
 *  - Authentic species-specific human voice personas pitched up into a silly cartoon register
 *  - Subtle live per-playback pitch jitter (+/-4.5%) + variant alternation so quips stay fresh
 *  - Playful underwater lowpass + bubble-tremolo filter on `drown` reactions
 *  - Per-Scrap voice-stealing crossfade (18ms) so a character never talks over itself
 *  - Zero-blocking background preloading of match species + instant decode on AudioContext unlock
 */

export const VOICE_BANK_MANIFEST_URL = 'assets/audio/voices/manifest.json';

export const VOICE_EVENTS = [
  { id: 'turnStart', label: 'Turn Ready' },
  { id: 'jump', label: 'Jump' },
  { id: 'backflip', label: 'Backflip' },
  { id: 'weaponSwitch', label: 'Weapon Swap' },
  { id: 'shoot', label: 'Fire / Attack' },
  { id: 'hurt', label: 'Hurt / Ouch' },
  { id: 'knockback', label: 'Airborne Whoa!' },
  { id: 'drown', label: 'Water Splash / Glub' },
  { id: 'defeat', label: 'Defeat / KO' },
  { id: 'victory', label: 'Victory Cheer' },
];

export const ALL_VOICE_SPECIES = Object.freeze([
  'capybara',
  'giraffe',
  'dog',
  'cat',
  'kangaroo',
  'sloth',
  'zebra',
  'armadillo',
  'fox',
  'bear',
]);

// Default variant counts per event so URLs resolve deterministically even before manifest.json loads
const DEFAULT_VARIANT_COUNTS = Object.freeze({
  turnStart: 2,
  weaponSwitch: 1,
  jump: 2,
  backflip: 1,
  shoot: 2,
  hurt: 2,
  knockback: 1,
  drown: 1,
  defeat: 1,
  victory: 2,
});

const EVENT_GAINS = Object.freeze({
  turnStart: 0.72,
  weaponSwitch: 0.46,
  jump: 0.64,
  backflip: 0.68,
  shoot: 0.72,
  hurt: 0.80,
  knockback: 0.76,
  drown: 0.78,
  defeat: 0.78,
  victory: 0.82,
});

/**
 * Resolves the list of clip URLs for a given `(species, eventType)` from the loaded
 * manifest (or falls back cleanly to the deterministic asset path convention).
 */
export function getVoiceClipUrls(manifest, species, eventType) {
  const safeSpecies = ALL_VOICE_SPECIES.includes(species) ? species : 'capybara';
  const safeEvent = DEFAULT_VARIANT_COUNTS[eventType] ? eventType : 'turnStart';
  const fromManifest = manifest?.species?.[safeSpecies]?.events?.[safeEvent];
  if (Array.isArray(fromManifest) && fromManifest.length > 0) {
    return fromManifest;
  }
  const count = DEFAULT_VARIANT_COUNTS[safeEvent] || 1;
  const urls = [];
  for (let i = 0; i < count; i++) {
    urls.push(`assets/audio/voices/${safeSpecies}/${safeEvent}_${i}.m4a`);
  }
  return urls;
}

/**
 * Selects the next clip URL for `(species, eventType)`, avoiding immediate repeats
 * when multiple variants exist.
 */
export function selectVoiceClipUrl(manifest, species, eventType, lastIdx = -1, randFn = Math.random) {
  const urls = getVoiceClipUrls(manifest, species, eventType);
  if (!urls.length) return { url: null, index: -1 };
  if (urls.length === 1) return { url: urls[0], index: 0 };
  let idx = Math.floor(randFn() * urls.length);
  if (idx === lastIdx) {
    idx = (idx + 1) % urls.length;
  }
  return { url: urls[idx], index: idx };
}

class CharacterVoiceBank {
  constructor() {
    this.manifest = null;
    this._manifestPromise = null;
    this.rawAudioCache = new Map(); // url -> ArrayBuffer
    this.pendingFetches = new Map(); // url -> Promise<ArrayBuffer|null>
    this.bufferCache = new Map(); // url -> AudioBuffer
    this.pendingDecodes = new Map(); // url -> Promise<AudioBuffer|null>
    this.lastPlayedByKey = new Map(); // entityId|species -> timestamp ms
    this.lastVariantByKey = new Map(); // `${species}:${eventType}` -> last index
    this.activeSourceByEntity = new Map(); // entityKey -> { source, gain }
    this._decodedCtx = null;

    // Automatically decode pre-fetched voice clips as soon as the Web AudioContext unlocks
    if (typeof sfx?.onResume === 'function') {
      sfx.onResume(() => {
        this._decodeAllCachedRaw();
      });
    }
  }

  /**
   * Loads `assets/audio/voices/manifest.json` once in browser environments.
   */
  async ensureManifest() {
    if (this.manifest) return this.manifest;
    if (this._manifestPromise) return this._manifestPromise;
    if (typeof fetch !== 'function') return null;

    this._manifestPromise = fetch(VOICE_BANK_MANIFEST_URL)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data && data.species) {
          this.manifest = data;
        }
        return this.manifest;
      })
      .catch(() => null);
    return this._manifestPromise;
  }

  /**
   * Preloads voice clips in the background for the given species list (e.g. active match roster)
   * so gameplay voice reactions fire with zero latency.
   */
  async preloadSpecies(speciesList = ALL_VOICE_SPECIES) {
    if (typeof fetch !== 'function') return;
    await this.ensureManifest();

    const uniqueSpecies = [...new Set(speciesList)].filter((sp) => ALL_VOICE_SPECIES.includes(sp));
    const urls = [];
    for (const sp of uniqueSpecies) {
      for (const ev of VOICE_EVENTS) {
        const list = getVoiceClipUrls(this.manifest, sp, ev.id);
        for (const u of list) {
          if (!this.bufferCache.has(u) && !this.rawAudioCache.has(u)) {
            urls.push(u);
          }
        }
      }
    }
    if (!urls.length) return;

    // Gentle concurrency cap so background audio fetching never contends with rendering
    const concurrency = 4;
    let cursor = 0;
    const worker = async () => {
      while (cursor < urls.length) {
        const url = urls[cursor++];
        const raw = await this._fetchRaw(url);
        if (raw && sfx.ctx && sfx.ctx.state === 'running') {
          await this._decodeUrl(url, sfx.ctx);
        }
      }
    };
    const workers = [];
    for (let i = 0; i < Math.min(concurrency, urls.length); i++) {
      workers.push(worker());
    }
    await Promise.all(workers);
  }

  preloadAll() {
    return this.preloadSpecies(ALL_VOICE_SPECIES);
  }

  async _fetchRaw(url) {
    if (this.rawAudioCache.has(url)) return this.rawAudioCache.get(url);
    if (this.pendingFetches.has(url)) return this.pendingFetches.get(url);
    if (typeof fetch !== 'function') return null;

    const p = fetch(url)
      .then((res) => (res.ok ? res.arrayBuffer() : null))
      .then((buf) => {
        if (buf && buf.byteLength > 0) {
          this.rawAudioCache.set(url, buf);
        }
        return buf;
      })
      .catch(() => null)
      .finally(() => {
        this.pendingFetches.delete(url);
      });
    this.pendingFetches.set(url, p);
    return p;
  }

  async _decodeUrl(url, ctx) {
    if (!ctx) return null;
    // Invalidate decoded buffers if AudioContext was recreated
    if (this._decodedCtx && this._decodedCtx !== ctx) {
      this.bufferCache.clear();
      this.pendingDecodes.clear();
    }
    this._decodedCtx = ctx;

    if (this.bufferCache.has(url)) return this.bufferCache.get(url);
    if (this.pendingDecodes.has(url)) return this.pendingDecodes.get(url);

    const p = (async () => {
      const raw = await this._fetchRaw(url);
      if (!raw || !ctx || typeof ctx.decodeAudioData !== 'function') return null;
      try {
        // Slice a copy because decodeAudioData detaches the passed ArrayBuffer
        const copy = raw.slice(0);
        const decoded = await ctx.decodeAudioData(copy);
        if (decoded) {
          this.bufferCache.set(url, decoded);
        }
        return decoded;
      } catch (_err) {
        return null;
      }
    })().finally(() => {
      this.pendingDecodes.delete(url);
    });

    this.pendingDecodes.set(url, p);
    return p;
  }

  _decodeAllCachedRaw() {
    const ctx = sfx.ctx;
    if (!ctx || ctx.state !== 'running') return;
    for (const url of this.rawAudioCache.keys()) {
      if (!this.bufferCache.has(url) && !this.pendingDecodes.has(url)) {
        this._decodeUrl(url, ctx);
      }
    }
  }

  /**
   * Plays a species-specific pitched-up goofy human voice line for `species` and `eventType`.
   * @param {string} species - one of the 10 animal species IDs
   * @param {string} eventType - turnStart | weaponSwitch | jump | backflip | shoot | hurt | knockback | drown | defeat | victory
   * @param {object} [opts] - { entityId, delaySec, pitchJitter, force }
   */
  play(species, eventType, opts = {}) {
    if (sfx.muted) return false;
    const ctx = sfx.ctx;
    if (!ctx || ctx.state !== 'running') return false;

    const safeSpecies = ALL_VOICE_SPECIES.includes(species) ? species : 'capybara';
    const safeEvent = DEFAULT_VARIANT_COUNTS[eventType] ? eventType : 'turnStart';

    // Gentle cooldown per Scrap so rapid actions never spam or clip
    const priorityEvents =
      safeEvent === 'hurt' || safeEvent === 'drown' || safeEvent === 'defeat' || !!opts.force;
    const entityKey = opts.entityId || safeSpecies;
    const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const lastMs = this.lastPlayedByKey.get(entityKey) || 0;
    if (!priorityEvents && nowMs - lastMs < 130) return false;
    this.lastPlayedByKey.set(entityKey, nowMs);

    const varKey = `${safeSpecies}:${safeEvent}`;
    const lastIdx = this.lastVariantByKey.has(varKey) ? this.lastVariantByKey.get(varKey) : -1;
    const { url, index } = selectVoiceClipUrl(this.manifest, safeSpecies, safeEvent, lastIdx);
    if (!url) return false;
    this.lastVariantByKey.set(varKey, index);

    // Subtle live pitch variation (+/-4.5%) on top of the baked silly pitch-up!
    const jitter = opts.pitchJitter ?? 0.96 + Math.random() * 0.09;
    const delaySec = Math.max(0, opts.delaySec || 0);

    const cached = this.bufferCache.get(url);
    if (cached && (!this._decodedCtx || this._decodedCtx === ctx)) {
      this._playBuffer(ctx, cached, safeEvent, entityKey, delaySec, jitter);
      return true;
    }

    // Load & decode on demand; play immediately if ready quickly so timing stays crisp
    const requestedAt = nowMs;
    this._decodeUrl(url, ctx).then((buf) => {
      if (!buf || sfx.muted) return;
      const curCtx = sfx.ctx;
      if (!curCtx || curCtx.state !== 'running') return;
      const elapsedMs = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - requestedAt;
      if (elapsedMs > 450 && !priorityEvents) return;
      const remainingDelay = Math.max(0, delaySec - elapsedMs / 1000);
      this._playBuffer(curCtx, buf, safeEvent, entityKey, remainingDelay, jitter);
    });
    return true;
  }

  _playBuffer(ctx, audioBuffer, eventType, entityKey, delaySec, jitter) {
    const startTime = ctx.currentTime + delaySec;
    const masterOut = sfx.getOutputNode() || ctx.destination;

    // Fade out any previous voice clip on the same Scrap so it never talks over itself
    const prev = this.activeSourceByEntity.get(entityKey);
    if (prev) {
      try {
        prev.gain.gain.cancelScheduledValues(startTime);
        prev.gain.gain.setValueAtTime(Math.max(0.0001, prev.gain.gain.value || 0.5), startTime);
        prev.gain.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.018);
        prev.source.stop(startTime + 0.022);
      } catch (_err) {
        // Ignore already-ended sources
      }
      this.activeSourceByEntity.delete(entityKey);
    }

    const source = ctx.createBufferSource();
    source.buffer = audioBuffer;
    source.playbackRate.setValueAtTime(Math.max(0.6, Math.min(2.0, jitter)), startTime);

    const gain = ctx.createGain();
    const targetGain = EVENT_GAINS[eventType] ?? 0.72;
    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(targetGain, startTime + 0.01);

    if (eventType === 'drown') {
      // Playful underwater low-pass + bubbling AM tremolo for splash/drown quips!
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(1050, startTime);
      lp.frequency.exponentialRampToValueAtTime(480, startTime + Math.min(0.8, audioBuffer.duration));
      lp.Q.value = 3.2;

      const bubbleGain = ctx.createGain();
      bubbleGain.gain.setValueAtTime(0.68, startTime);
      const lfo = ctx.createOscillator();
      const lfoDepth = ctx.createGain();
      lfo.type = 'sine';
      lfo.frequency.setValueAtTime(16, startTime);
      lfo.frequency.linearRampToValueAtTime(9, startTime + Math.min(0.9, audioBuffer.duration));
      lfoDepth.gain.setValueAtTime(0.32, startTime);
      lfo.connect(lfoDepth).connect(bubbleGain.gain);

      source.connect(lp).connect(gain).connect(bubbleGain).connect(masterOut);
      lfo.start(startTime);
      lfo.stop(startTime + audioBuffer.duration / jitter + 0.08);
    } else {
      source.connect(gain).connect(masterOut);
    }

    const entry = { source, gain };
    this.activeSourceByEntity.set(entityKey, entry);
    source.onended = () => {
      if (this.activeSourceByEntity.get(entityKey) === entry) {
        this.activeSourceByEntity.delete(entityKey);
      }
    };

    source.start(startTime);
  }
}

export const characterVoices = new CharacterVoiceBank();
