'use strict';

/**
 * Pure, Phaser-Free Match Simulation Core (`MatchSimulation`).
 *
 * Single source of truth for Scraps combat physics and rules shared by BOTH:
 *  - `BattleScene` (live interactive Phaser 4 presentation + `BattleAudioReactor`)
 *  - `HeadlessBattleSimulator` (zero-render maximum-speed AI-vs-AI & balance runner)
 *
 * Responsibilities:
 *  - Owns the match `EcsWorld` (`this.ecs`) and `EventBus` (`this.events`)
 *  - Canonical crater carving, biome-weighted blast falloff, and knockback impulses
 *  - Scrap-to-Scrap elastic collision resolution, bonk damage, and ragdoll domino triggers
 *  - Pure turn-end damage banner formatting and team survival / victory evaluation
 *
 * Zero Phaser, DOM, or Web Audio dependencies — runs identically in browsers and JSC.
 */

import {
  BATTLE_PHASE,
  COMBAT_CONFIG,
  DAMAGE_CAUSE,
  TURN_CONFIG,
  getAllWeaponDisplayNames,
} from '../game/constants.js';
import { getTeamRule } from '../game/matchConfig.js';
import { EcsWorld } from '../ecs/world.js';
import { EventBus, SIM_EVENTS } from '../ecs/eventBus.js';

/**
 * Formats a concise player-facing banner descriptor explaining what damage cut
 * an active Scrap's turn (or retreat) short.
 *
 * @param {object} scrap - The active Scrap that took turn-ending damage.
 * @param {number} amount - Damage amount inflicted.
 * @param {object|null} hitSource - Damage provenance metadata (`cause`, `weaponId`, `weaponKind`).
 * @param {boolean} wasRetreat - Whether the Scrap was in its post-shot retreat window.
 * @returns {{cause:string, kicker:string, message:string}} Structured turn-end banner payload.
 */
export function formatTurnEndDamageNotice(character, amount, hitSource, wasRetreat) {
  const name = character?.name || 'Active Scrap';
  const cause =
    hitSource?.cause ||
    (hitSource?.weaponKind === 'mine'
      ? DAMAGE_CAUSE.MINE
      : hitSource?.weaponId
        ? DAMAGE_CAUSE.BLAST
        : DAMAGE_CAUSE.OTHER);
  const weaponNames = getAllWeaponDisplayNames();
  const weaponLabel = hitSource?.weaponId ? weaponNames[hitSource.weaponId] || hitSource.weaponId : null;
  const suffix = wasRetreat ? 'RETREAT ENDED' : 'TURN ENDED';

  switch (cause) {
    case DAMAGE_CAUSE.FALL:
      return {
        cause,
        kicker: `FALL DAMAGE — ${suffix}`,
        message: `${name} took ${amount} fall damage!`,
      };
    case DAMAGE_CAUSE.COLLISION:
      return {
        cause,
        kicker: `IMPACT DAMAGE — ${suffix}`,
        message: `${name} took ${amount} collision impact damage!`,
      };
    case DAMAGE_CAUSE.MINE:
      return {
        cause,
        kicker: `MINE TRIGGERED — ${suffix}`,
        message: `${name} took ${amount} damage from ${weaponLabel || 'a proximity mine'}!`,
      };
    case DAMAGE_CAUSE.WATER:
      return {
        cause,
        kicker: `WATER HAZARD — ${suffix}`,
        message: `${name} fell into the water!`,
      };
    case DAMAGE_CAUSE.BLAST:
      return {
        cause,
        kicker: `DAMAGE TAKEN — ${suffix}`,
        message: weaponLabel
          ? `${name} took ${amount} damage from ${weaponLabel}!`
          : `${name} took ${amount} blast damage!`,
      };
    default:
      return {
        cause,
        kicker: `DAMAGE TAKEN — ${suffix}`,
        message: `${name} took ${amount} damage!`,
      };
  }
}

/**
 * Evaluates living teams and determines whether the match has reached a victory or draw.
 *
 * @param {object[]} scraps - All Scraps in the match.
 * @param {string[]} slots - Active participating team slot IDs.
 * @returns {{aliveSlots:string[], winnerSlot:string|null, isGameOver:boolean, isDraw:boolean}}
 */
export function evaluateTeamSurvival(characters, slots) {
  const aliveSlots = [];
  for (let i = 0; i < slots.length; i++) {
    const slotId = slots[i];
    if (characters.some((s) => s.teamId === slotId && s.alive)) {
      aliveSlots.push(slotId);
    }
  }
  const isGameOver = aliveSlots.length <= 1;
  const winnerSlot = aliveSlots.length === 1 ? aliveSlots[0] : null;
  const isDraw = aliveSlots.length === 0;
  return { aliveSlots, winnerSlot, isGameOver, isDraw };
}

/**
 * Pure simulation coordinator shared between live Phaser battles and headless AI runs.
 */
export class MatchSimulation {
  /**
   * @param {object} host - Owning scene or headless simulator providing live references
   *   (`terrainPhysics`, `physicsWorld`, `scraps`, `rules`, optional `perf` / callbacks).
   * @param {{ecs?:EcsWorld, events?:EventBus}} [options] - Optional pre-created ECS / EventBus.
   */
  constructor(host, { ecs = null, events = null } = {}) {
    this.host = host;
    this.ecs = ecs || new EcsWorld();
    this.events = events || new EventBus();
  }

  /**
   * Executes a canonical blast explosion at `(x, y)`:
   *  1. Carves the destructible SDF terrain mask scaled by `rules.craterScale * impactBiome.craterMult`.
   *  2. Applies rigid-body radial blast impulse to nearby debris/mines (skipping live Scrap ragdolls).
   *  3. Applies nonlinear radial damage falloff and upward-biased knockback to every living Scrap
   *     within `effectiveRadius = blastRadius + BLAST_SCRAP_RADIUS_PAD_PX`:
   *
   *       falloff = 1 - (dist / effectiveRadius) ^ BLAST_FALLOFF_EXPONENT
   *       biomeSplashMult = 0.5 * (surfBiome.splashDmgMult + impactBiome.splashDmgMult)
   *       dmg = max(1, round(damage * falloff * teamDmgScale * biomeSplashMult))
   *
   *  4. Emits `SIM_EVENTS.TERRAIN_CARVED` and `SIM_EVENTS.EXPLOSION` on `this.events`.
   *
   * @param {number} x - World X coordinate of the blast center.
   * @param {number} y - World Y coordinate of the blast center.
   * @param {object} [opts={}] - Explosion configuration (`damage`, `blastRadius`, `craterRadius`,
   *   `knockback`, `upwardBias`, `confettiColors`, `hitSource`, `isMini`, `isGeyser`).
   * @returns {{craterPoly:object, scaledCraterRadius:number, impactBiome:object|null, mergedConfetti:string[], scale:number, hits:Array<{scrap:object, damage:number, impX:number, impY:number}>}}
   */
  createExplosion(x, y, opts = {}) {
    const host = this.host;
    const perf = host.perf;
    const {
      damage = 40,
      blastRadius = 46,
      craterRadius = 42,
      knockback = 300,
      upwardBias = 115,
      confettiColors = ['#E0674C', '#F2B44E', '#F7F1E3', '#B7855E'],
      hitSource = null,
      isMini = false,
      isGeyser = false,
    } = opts;

    // 1. Biome-hardness-scaled crater mask carve
    const impactBiome = host.terrainPhysics.getBiomeDefAt(x, y);
    const craterScale = (host.rules?.craterScale ?? 1.0) * (impactBiome?.craterMult ?? 1.0);
    const kbScale = host.rules?.knockbackScale ?? 1.0;
    const scaledCraterRadius = Math.max(10, Math.round(craterRadius * craterScale));

    const carveStart = perf?.markStart() || 0;
    const craterPoly = host.terrainPhysics.carveCraterMask(x, y, scaledCraterRadius);
    perf?.markEndSpike('explosion.carveMask', carveStart);

    const scale = Math.max(0.55, blastRadius / 46);
    const mergedConfetti = impactBiome?.confettiColors
      ? [...confettiColors, ...impactBiome.confettiColors]
      : confettiColors;

    this.events.emit(SIM_EVENTS.TERRAIN_CARVED, {
      cx: Math.round(x),
      cy: Math.round(y),
      r: scaledCraterRadius,
      craterPoly,
    });

    // 2. Blast nearby rigid-body debris & mines (excluding live Scrap ragdolls, which receive calibrated knockback below)
    if (host.physicsWorld) {
      host.physicsWorld.applyExplosion(
        x,
        y,
        blastRadius + COMBAT_CONFIG.BLAST_DEBRIS_RADIUS_PAD_PX,
        {
          force: knockback * kbScale,
          upwardBias: upwardBias * kbScale,
          filter: (b) => !b.userData?.isLiveCharacterRagdoll,
        }
      );
    }

    // 3. Radial splash damage & lofted knockback against all living Scraps (including self-splash!)
    const attackerSlot = hitSource?.attackerTeamId;
    const teamDmgScale = attackerSlot ? getTeamRule(host.rules, attackerSlot).damageScale : 1.0;
    const effectiveRadius = blastRadius + COMBAT_CONFIG.BLAST_CHARACTER_RADIUS_PAD_PX;
    const hits = [];

    for (const s of host.characters) {
      if (!s.alive) continue;
      const dx = s.centerX - x;
      const dy = s.centerY - y;
      const dist = Math.hypot(dx, dy);
      if (dist >= effectiveRadius) continue;

      const falloff = 1 - Math.pow(dist / effectiveRadius, COMBAT_CONFIG.BLAST_FALLOFF_EXPONENT);
      const surfBiome = host.terrainPhysics.getBiomeDefAt(s.x, s.y + 4);
      // Average impact-point & victim-footing splash modifiers (e.g., high grass cushions, glass amplifies)
      const biomeSplashMult =
        ((surfBiome?.splashDmgMult ?? 1.0) + (impactBiome?.splashDmgMult ?? 1.0)) * 0.5;
      const biomeKbMult = surfBiome?.knockbackMult ?? 1.0;
      const dmg = Math.max(1, Math.round(damage * falloff * teamDmgScale * biomeSplashMult));

      // Compute outward knockback normal and guarantee a minimum upward loft so victims arc cleanly
      let nx = dist > 3 ? dx / dist : Math.random() < 0.5 ? -0.65 : 0.65;
      let ny = dist > 3 ? dy / dist : -0.85;
      if (ny > -0.25) {
        ny = -0.35 - Math.abs(ny) * 0.45;
        const nLen = Math.hypot(nx, ny) || 1;
        nx /= nLen;
        ny /= nLen;
      }

      const totalKb = kbScale * biomeKbMult;
      const imp = knockback * totalKb * (0.48 + 0.58 * falloff);
      const impX = nx * imp;
      const impY = Math.min(
        ny * imp - upwardBias * totalKb * (0.45 + 0.55 * falloff),
        -(
          COMBAT_CONFIG.BLAST_MIN_UPWARD_BASE +
          upwardBias * COMBAT_CONFIG.BLAST_MIN_UPWARD_BIAS_FRAC * falloff
        ) * totalKb
      );

      if (attackerSlot && attackerSlot !== s.teamId && typeof host.recordTeamDamage === 'function') {
        host.recordTeamDamage(attackerSlot, dmg);
      }

      const blastHitSource = hitSource
        ? {
            ...hitSource,
            cause:
              hitSource.cause ||
              (hitSource.weaponKind === 'mine' ? DAMAGE_CAUSE.MINE : DAMAGE_CAUSE.BLAST),
          }
        : { cause: DAMAGE_CAUSE.BLAST };

      s.applyDamage(dmg, impX, impY, blastHitSource);
      hits.push({ character: s, damage: dmg, impX, impY });
    }

    this.events.emit(SIM_EVENTS.EXPLOSION, {
      x,
      y,
      blastRadius,
      craterRadius: scaledCraterRadius,
      scale,
      mergedConfetti,
      impactBiome,
      isMini,
      isGeyser,
      hitCount: hits.length,
    });

    return {
      craterPoly,
      scaledCraterRadius,
      impactBiome,
      mergedConfetti,
      scale,
      hits,
    };
  }

  /**
   * Resolves Scrap-to-Scrap elastic collisions via `CharacterController`, attributing
   * domino hits, inflicting high-speed bonk damage, and optionally ragdolling struck Scraps.
   *
   * @param {{enableRagdollOnHit?:boolean, onCollisionImpact?:(info:object)=>void, timestamp?:number}} [options]
   */
  resolveCharacterCollisions({ enableRagdollOnHit = true, onCollisionImpact = null, timestamp = null } = {}) {
    const host = this.host;
    if (!host.physicsWorld) return;

    host.physicsWorld.characterController.resolveCharacterCollisions(
      host.characters,
      ({ a, b, striker, victim, impactSpeed, midX, midY }) => {
        if (victim && striker?.lastHitInfo) {
          victim.lastHitInfo = {
            ...striker.lastHitInfo,
            ...(timestamp !== null
              ? { simTime: timestamp }
              : { timestamp: typeof performance !== 'undefined' ? performance.now() : Date.now() }),
          };
        }

        if (typeof onCollisionImpact === 'function') {
          onCollisionImpact({ a, b, striker, victim, impactSpeed, midX, midY });
        }

        if (impactSpeed > COMBAT_CONFIG.BONK_SPEED_THRESHOLD) {
          const bonkDmg = Math.min(
            COMBAT_CONFIG.BONK_DAMAGE_MAX,
            Math.max(
              COMBAT_CONFIG.BONK_DAMAGE_MIN,
              Math.round(
                (impactSpeed - COMBAT_CONFIG.BONK_SPEED_BASE) * COMBAT_CONFIG.BONK_DAMAGE_SCALE
              )
            )
          );
          if (victim) {
            victim.applyDamage(bonkDmg, 0, 0, {
              ...(striker?.lastHitInfo || {}),
              cause: DAMAGE_CAUSE.COLLISION,
            });
          } else {
            a.applyDamage(Math.ceil(bonkDmg * 0.5), 0, 0, {
              ...(b.lastHitInfo || {}),
              cause: DAMAGE_CAUSE.COLLISION,
            });
            b.applyDamage(Math.ceil(bonkDmg * 0.5), 0, 0, {
              ...(a.lastHitInfo || {}),
              cause: DAMAGE_CAUSE.COLLISION,
            });
          }
        }

        if (!enableRagdollOnHit) return;

        // Tumbling or falling Scraps colliding with another Scrap become live physics ragdolls
        const tryRagdollOnCharacterHit = (sc, other) => {
          if (!sc || !sc.alive || sc.isRagdoll || typeof sc.enterRagdoll !== 'function') return;
          const dx = sc.centerX - other.centerX;
          const dy = sc.centerY - other.centerY;
          const len = Math.hypot(dx, dy) || 1;
          sc.enterRagdoll({
            vx: sc.vx,
            vy: sc.vy,
            impactNormalX: dx / len,
            impactNormalY: dy / len,
            canDomino: true,
          });
        };

        if (striker && striker.alive && !striker.isRagdoll) {
          tryRagdollOnCharacterHit(striker, victim || (striker === a ? b : a));
        } else if (!striker) {
          tryRagdollOnCharacterHit(a, b);
          tryRagdollOnCharacterHit(b, a);
        }
      }
    );
  }

  /**
   * Resets the ECS world for a fresh match (keeping EventBus listeners attached).
   */
  resetEntities() {
    this.ecs.clear(false);
  }

  /**
   * Internal phase setter honoring optional host phase-change hooks (e.g. headless stall timer reset).
   * @param {string} nextPhase
   */
  _setHostPhase(nextPhase) {
    if (typeof this.host._setPhase === 'function') {
      this.host._setPhase(nextPhase);
    } else {
      this.host.phase = nextPhase;
    }
  }

  /**
   * Selects the next living team slot and round-robin Scrap for a new turn, or signals
   * game over when <= 1 team remains standing.
   *
   * @param {{activeSlotIds?:string[], currentTeamId?:string|null, teamTurnIndex:Record<string,number>, scraps:object[], initialTeamCounts?:Record<string,number>}} params
   * @returns {{gameOver:boolean, winnerSlot?:string, nextTeamId?:string, nextScrap?:object, aliveSlots:string[]}}
   */
  selectNextTurnActor({
    activeSlotIds,
    currentTeamId,
    teamTurnIndex,
    characters,
    initialTeamCounts = null,
  }) {
    const slots = activeSlotIds?.length ? activeSlotIds : ['teamA', 'teamB'];
    const survival = evaluateTeamSurvival(characters, slots);
    const aliveSlots = survival.aliveSlots;
    const startedMultiTeams = initialTeamCounts
      ? slots.filter((id) => (initialTeamCounts[id] || 0) > 0).length >= 2
      : slots.length >= 2;

    if (aliveSlots.length === 0 || (startedMultiTeams && aliveSlots.length === 1)) {
      return {
        gameOver: true,
        winnerSlot: aliveSlots.length === 1 ? aliveSlots[0] : 'draw',
        aliveSlots,
      };
    }

    const prevIdx = currentTeamId ? slots.indexOf(currentTeamId) : -1;
    let nextTeamId = aliveSlots[0];
    for (let step = 1; step <= slots.length; step++) {
      const cand = slots[(prevIdx + step + slots.length) % slots.length];
      if (aliveSlots.includes(cand)) {
        nextTeamId = cand;
        break;
      }
    }

    const teamCharacters = characters.filter((s) => s.teamId === nextTeamId);
    const prevCharacterIdx = teamTurnIndex[nextTeamId] ?? -1;
    let nextCharacter = null;
    for (let step = 1; step <= teamCharacters.length; step++) {
      const nextIdx = (prevCharacterIdx + step) % teamCharacters.length;
      const cand = teamCharacters[nextIdx];
      if (cand.alive) {
        teamTurnIndex[nextTeamId] = nextIdx;
        nextCharacter = cand;
        break;
      }
    }

    if (!nextCharacter) {
      return { gameOver: true, winnerSlot: 'draw', aliveSlots };
    }
    return { gameOver: false, nextTeamId, nextCharacter, aliveSlots };
  }

  /**
   * Computes whether Sudden Death raises the target water level on `turnNumber`.
   *
   * @param {number} turnNumber
   * @param {number} currentTargetWaterY
   * @param {number} worldH
   * @param {object} rules
   * @returns {{rose:boolean, nextWaterY:number}}
   */
  computeSuddenDeathWaterStep(turnNumber, currentTargetWaterY, worldH, rules) {
    if (rules?.suddenDeathTurn > 0 && turnNumber >= rules.suddenDeathTurn) {
      const minWaterY = Math.round(worldH * TURN_CONFIG.SUDDEN_DEATH_MIN_WATER_Y_FRAC);
      const nextWaterY = Math.max(minWaterY, currentTargetWaterY - TURN_CONFIG.SUDDEN_DEATH_RISE_STEP_PX);
      if (nextWaterY < currentTargetWaterY) {
        return { rose: true, nextWaterY };
      }
    }
    return { rose: false, nextWaterY: currentTargetWaterY };
  }

  /**
   * Activates `nextCharacter`, rolls wind, increments turn number, steps Sudden Death water,
   * and resets per-turn timers/shot continuation state on `host`.
   */
  activateTurnActor(nextTeamId, nextCharacter, { fixedWind = null, aiSkill = null } = {}) {
    const host = this.host;
    host.currentTeamId = nextTeamId;
    if (host.activeCharacter && host.activeCharacter !== nextCharacter) {
      host.activeCharacter.setActive(false);
    }
    host.activeCharacter = nextCharacter;
    nextCharacter.ensureValidWeapon();
    nextCharacter.setActive(true);
    if (nextCharacter.isAI && aiSkill) host.ai?.setDifficulty(aiSkill);

    host.wind =
      fixedWind !== null
        ? fixedWind
        : host.maxWind > 0
          ? Math.round((Math.random() * 2 - 1) * host.maxWind)
          : 0;
    if (host.physicsWorld) host.physicsWorld.wind = host.wind;

    host.turnNumber += 1;
    const sd = this.computeSuddenDeathWaterStep(host.turnNumber, host.targetWaterY, host.worldH, host.rules);
    if (sd.rose) host.targetWaterY = sd.nextWaterY;

    host.turnTimer = host.turnDuration;
    host.shotsRemainingThisTurn = 1;
    host._allowRetreatAfterShot = false;
    host._resumePlayingAfterShot = false;
    host._multiShotActive = false;
    host._turnEndedByDamage = false;
    return sd;
  }

  /**
   * Smoothly eases `host.waterY` toward `host.targetWaterY` using frame-rate-independent
   * exponential smoothing and keeps `terrainPhysics` and `physicsWorld` synchronized.
   *
   * @param {number} dt
   */
  stepSuddenDeathWater(dt) {
    const host = this.host;
    if (Math.abs(host.targetWaterY - host.waterY) <= 0.25) return;
    const waterBlend = 1 - Math.exp(-TURN_CONFIG.WATER_RISE_LERP_RATE * dt);
    host.waterY += (host.targetWaterY - host.waterY) * waterBlend;
    if (host.terrainPhysics) host.terrainPhysics.waterY = host.waterY;
    if (host.physicsWorld) host.physicsWorld.waterY = host.waterY;
  }

  /**
   * Starts `BATTLE_PHASE.RETREAT` immediately on the host (shared by immediate post-shot
   * retreat and post-grapple retreat).
   */
  _enterRetreatPhase() {
    const host = this.host;
    host._allowRetreatAfterShot = false;
    this._setHostPhase(BATTLE_PHASE.RETREAT);
    host.retreatTimer = host.retreatDuration;
    if (host.activeCharacter?.isAI && typeof host.ai?.startRetreat === 'function') {
      host.ai.startRetreat(host.activeCharacter);
    }
  }

  /**
   * Applies canonical post-shot phase and continuation-flag transitions shared by both
   * live `BattleScene` and `HeadlessBattleSimulator`.
   *
   * All turn-ending weapons enter `RETREAT` immediately upon firing so players must
   * scramble to cover while projectiles fly; Grappling Hook is the sole exception
   * (waits in `FIRING` until the grapple swing completes before entering `RETREAT`).
   *
   * @param {object} weapon - Fired weapon definition.
   * @param {object} result - Result returned by `WeaponSystem.fireWeapon()`.
   * @param {{isTrainingMode?:boolean, onSyncWeapon?:()=>void, onStandardShot?:()=>void}} [options]
   */
  resolveWeaponShot(weapon, result, { isTrainingMode = false, onSyncWeapon = null, onStandardShot = null } = {}) {
    const host = this.host;
    const isGrapple = weapon?.kind === 'grapple' || !!result.asyncAction;
    const canRetreatNow =
      !isTrainingMode &&
      !isGrapple &&
      !!result.allowRetreat &&
      host.retreatDuration > 0 &&
      !!host.activeCharacter?.alive;

    if (result.keepTurn) {
      host._multiShotActive = false;
      host._allowRetreatAfterShot = false;
      if (result.asyncAction) {
        host._resumePlayingAfterShot = true;
        this._setHostPhase(BATTLE_PHASE.FIRING);
      } else {
        host._resumePlayingAfterShot = false;
        host.activeCharacter.ensureValidWeapon();
        onSyncWeapon?.();
      }
    } else if (result.isMultiShot) {
      if (!host._multiShotActive) {
        host._multiShotActive = true;
        host.shotsRemainingThisTurn = (weapon?.shotsPerTurn || 2) - 1;
        host.activeCharacter.consumeSelectedAmmo();
        this._setHostPhase(BATTLE_PHASE.FIRING);
        host._resumePlayingAfterShot = true;
      } else {
        host._multiShotActive = false;
        host.shotsRemainingThisTurn = 0;
        host._resumePlayingAfterShot = !!isTrainingMode;
        if (canRetreatNow) {
          this._enterRetreatPhase();
          onStandardShot?.();
        } else {
          this._setHostPhase(BATTLE_PHASE.FIRING);
          host._allowRetreatAfterShot = !isTrainingMode && !!result.allowRetreat;
        }
      }
    } else {
      host._multiShotActive = false;
      host._resumePlayingAfterShot = !!isTrainingMode;
      if (canRetreatNow) {
        this._enterRetreatPhase();
      } else {
        host._allowRetreatAfterShot = isTrainingMode ? false : !!result.allowRetreat;
        this._setHostPhase(BATTLE_PHASE.FIRING);
      }
      onStandardShot?.();
    }
  }

  /**
   * Canonical active-Scrap turn-ending damage rule: any damage taken by the active
   * Scrap during `PLAYING`, `RETREAT`, or resumable `FIRING` cuts the turn/retreat short
   * and transitions cleanly into `SETTLING`.
   *
   * @param {object} scrap
   * @returns {{interrupted:boolean, wasRetreat:boolean}}
   */
  interruptActiveTurnOnDamage(character) {
    const host = this.host;
    if (host._turnEndedByDamage) {
      return { interrupted: false, wasRetreat: false };
    }
    const wasPlaying = host.phase === BATTLE_PHASE.PLAYING;
    const wasRetreat = host.phase === BATTLE_PHASE.RETREAT;
    const wasFiringResumable =
      host.phase === BATTLE_PHASE.FIRING &&
      (host._resumePlayingAfterShot || host._allowRetreatAfterShot || host._multiShotActive);

    if (!wasPlaying && !wasRetreat && !wasFiringResumable) {
      return { interrupted: false, wasRetreat: false };
    }

    host._turnEndedByDamage = true;
    host._multiShotActive = false;
    host._resumePlayingAfterShot = false;
    host._allowRetreatAfterShot = false;
    host.shotsRemainingThisTurn = 0;

    if (character) {
      character.isCharging = false;
      character.chargeRatio = 0;
      character.setWeaponVisible?.(false);
    }
    host.ai?.cancel();

    if (wasPlaying || wasRetreat) {
      this._setHostPhase(BATTLE_PHASE.SETTLING);
      host.settleTimer = TURN_CONFIG.SETTLE_AFTER_DAMAGE_SEC;
    }
    return { interrupted: true, wasRetreat };
  }

  /**
   * Canonical early turn end (e.g., player/AI skips remainder of `PLAYING` or `RETREAT`).
   *
   * @param {{settleSec?:number}} [options]
   * @returns {boolean} True if phase transitioned to `SETTLING`.
   */
  endTurnEarly({ settleSec = 0.55 } = {}) {
    const host = this.host;
    if (!host.matchRunning) return false;
    if (host.phase === BATTLE_PHASE.PLAYING || host.phase === BATTLE_PHASE.RETREAT) {
      if (host.activeCharacter) {
        host.activeCharacter.isCharging = false;
        host.activeCharacter.chargeRatio = 0;
      }
      host.ai?.cancel();
      host._multiShotActive = false;
      this._setHostPhase(BATTLE_PHASE.SETTLING);
      host.settleTimer = settleSec;
      return true;
    }
    return false;
  }

  /**
   * Executes one fixed-timestep tick of the canonical 5-phase turn state machine
   * (`TURN_INTRO` -> `PLAYING` -> `FIRING` -> `RETREAT` -> `SETTLING`), shared
   * identically between `BattleScene` and `HeadlessBattleSimulator`.
   *
   * @param {number} dt - Fixed timestep delta in seconds.
   * @param {object} [hooks={}] - Optional host presentation/telemetry hooks.
   */
  stepTurnStateMachine(dt, hooks = {}) {
    const host = this.host;
    const isTrainingMode = !!hooks.isTrainingMode;

    switch (host.phase) {
      case BATTLE_PHASE.TURN_INTRO:
        host.introTimer -= dt;
        if (host.introTimer <= 0) {
          this._setHostPhase(BATTLE_PHASE.PLAYING);
          if (host.activeCharacter?.alive && host.activeCharacter.isAI) {
            host.ai.startTurn(host.activeCharacter);
          }
          hooks.onPhaseChanged?.();
        }
        return;

      case BATTLE_PHASE.PLAYING: {
        if (!host.activeCharacter || !host.activeCharacter.alive) {
          host.ai.cancel();
          this._setHostPhase(BATTLE_PHASE.SETTLING);
          host.settleTimer = TURN_CONFIG.SETTLE_AFTER_DEATH_SEC;
          hooks.onPhaseChanged?.();
          return;
        }

        if (!isTrainingMode) {
          host.turnTimer = Math.max(0, host.turnTimer - dt);
          hooks.onTurnTimerTick?.(host.turnTimer);

          if (host.turnTimer <= 0) {
            host.activeCharacter.isCharging = false;
            host.activeCharacter.chargeRatio = 0;
            host.ai.cancel();
            hooks.onTurnTimeout?.();
            this._setHostPhase(BATTLE_PHASE.SETTLING);
            host.settleTimer = TURN_CONFIG.SETTLE_AFTER_TIMEOUT_SEC;
            hooks.onPhaseChanged?.();
            return;
          }
        }

        if (host.activeCharacter.isAI) {
          host.ai.update(dt);
        } else {
          hooks.onHumanPlayingInput?.(dt);
        }

        hooks.onPlayingTick?.(dt);
        return;
      }

      case BATTLE_PHASE.FIRING:
        hooks.onFiringInput?.();

        if (!host.weapons.hasActiveProjectiles()) {
          if (
            host._resumePlayingAfterShot &&
            host.activeCharacter?.alive &&
            (isTrainingMode || host.turnTimer > 1)
          ) {
            host._resumePlayingAfterShot = false;
            this._setHostPhase(BATTLE_PHASE.PLAYING);
            if (isTrainingMode) {
              host.shotsRemainingThisTurn = 1;
              host._multiShotActive = false;
              host._turnEndedByDamage = false;
            }
            host.activeCharacter.ensureValidWeapon();
            hooks.onResumePlaying?.();
            if (host.activeCharacter.isAI) {
              host.ai.startTurn(host.activeCharacter);
            }
            hooks.onPhaseChanged?.();
          } else if (
            !isTrainingMode &&
            host._allowRetreatAfterShot &&
            host.activeCharacter?.alive &&
            host.retreatDuration > 0
          ) {
            this._enterRetreatPhase();
            hooks.onPhaseChanged?.();
          } else {
            this._setHostPhase(BATTLE_PHASE.SETTLING);
            host.settleTimer = TURN_CONFIG.SETTLE_AFTER_SHOT_SEC;
            hooks.onPhaseChanged?.();
          }
        }
        return;

      case BATTLE_PHASE.RETREAT:
        if (host.weapons.hasActiveProjectiles()) {
          hooks.onFiringInput?.();
        }
        host.retreatTimer -= dt;
        if (host.activeCharacter?.alive) {
          if (host.activeCharacter.isAI) {
            host.ai.updateRetreat?.(dt);
          } else {
            hooks.onHumanRetreatInput?.(dt);
          }
        }
        if (host.retreatTimer <= 0 || !host.activeCharacter?.alive) {
          this._setHostPhase(BATTLE_PHASE.SETTLING);
          host.settleTimer = TURN_CONFIG.SETTLE_AFTER_RETREAT_SEC;
          hooks.onPhaseChanged?.();
        }
        hooks.onRetreatTick?.(dt);
        return;

      case BATTLE_PHASE.SETTLING: {
        const allSettled =
          !host.weapons.hasActiveProjectiles() && host.characters.every((s) => s.isSettled());
        if (allSettled) {
          host.settleTimer -= dt;
          if (host.settleTimer <= 0) {
            if (typeof hooks.onBeginNextTurn === 'function') {
              hooks.onBeginNextTurn();
            } else {
              host._beginNextTurn();
            }
          }
        } else {
          host.settleTimer = Math.max(host.settleTimer, TURN_CONFIG.SETTLE_MIN_REMAINING_SEC);
        }
        return;
      }

      default:
        return;
    }
  }
}
