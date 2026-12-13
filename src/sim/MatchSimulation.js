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
  COMBAT_CONFIG,
  DAMAGE_CAUSE,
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
export function formatTurnEndDamageNotice(scrap, amount, hitSource, wasRetreat) {
  const name = scrap?.name || 'Active Scrap';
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
export function evaluateTeamSurvival(scraps, slots) {
  const aliveSlots = [];
  for (let i = 0; i < slots.length; i++) {
    const slotId = slots[i];
    if (scraps.some((s) => s.teamId === slotId && s.alive)) {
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
          filter: (b) => !b.userData?.isLiveScrapRagdoll,
        }
      );
    }

    // 3. Radial splash damage & lofted knockback against all living Scraps (including self-splash!)
    const attackerSlot = hitSource?.attackerTeamId;
    const teamDmgScale = attackerSlot ? getTeamRule(host.rules, attackerSlot).damageScale : 1.0;
    const effectiveRadius = blastRadius + COMBAT_CONFIG.BLAST_SCRAP_RADIUS_PAD_PX;
    const hits = [];

    for (const s of host.scraps) {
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
      hits.push({ scrap: s, damage: dmg, impX, impY });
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
  resolveScrapCollisions({ enableRagdollOnHit = true, onCollisionImpact = null, timestamp = null } = {}) {
    const host = this.host;
    if (!host.physicsWorld) return;

    host.physicsWorld.characterController.resolveCharacterCollisions(
      host.scraps,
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
        const tryRagdollOnScrapHit = (sc, other) => {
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
          tryRagdollOnScrapHit(striker, victim || (striker === a ? b : a));
        } else if (!striker) {
          tryRagdollOnScrapHit(a, b);
          tryRagdollOnScrapHit(b, a);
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
}
