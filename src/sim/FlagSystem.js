'use strict';

/**
 * Pure, Phaser-Free Capture the Flag Simulation System (`FlagSystem`).
 *
 * Shared verbatim by both live `BattleScene` and headless `HeadlessBattleSimulator`.
 *
 * Rules implemented:
 *  - Every participating team owns a home Flag planted on its base stand (`AT_BASE`).
 *  - Touching an opposing team's `AT_BASE` or `DROPPED` flag picks it up (`CARRIED`).
 *  - When a carrier is eliminated on land, the flag drops in place (`DROPPED`) with an
 *    auto-return timer (default 15s); defenders touching it return it immediately, while
 *    attackers can pick it back up. If the carrier drowns in water, the flag returns immediately.
 *  - Bringing an enemy flag to your own base stand scores +1 (under classic CTF rules,
 *    requiring your own flag to be `AT_BASE`), resets the enemy flag to its home stand,
 *    and respawns the capturing Scrap at their own flag with full HP and refilled ammo.
 */

import { CTF_CONFIG, TEAMS } from '../game/constants.js';
import { COMPONENT } from '../ecs/world.js';
import { SIM_EVENTS } from '../ecs/eventBus.js';

export const FLAG_STATE = Object.freeze({
  AT_BASE: 'AT_BASE',
  CARRIED: 'CARRIED',
  DROPPED: 'DROPPED',
});

export class FlagSystem {
  /**
   * @param {object} opts
   * @param {import('../ecs/world.js').EcsWorld} [opts.ecs]
   * @param {import('../ecs/eventBus.js').EventBus} [opts.events]
   * @param {number} [opts.targetScore]
   * @param {number} [opts.autoReturnSec]
   * @param {boolean} [opts.classicReturnRule]
   */
  constructor({
    ecs = null,
    events = null,
    targetScore = CTF_CONFIG.DEFAULT_TARGET_SCORE,
    autoReturnSec = CTF_CONFIG.FLAG_AUTO_RETURN_SEC,
    classicReturnRule = true,
  } = {}) {
    this.ecs = ecs;
    this.events = events;
    this.targetScore = Math.max(1, Math.round(targetScore || CTF_CONFIG.DEFAULT_TARGET_SCORE));
    this.autoReturnSec = Math.max(3, Number(autoReturnSec) || CTF_CONFIG.FLAG_AUTO_RETURN_SEC);
    this.classicReturnRule = classicReturnRule !== false;

    /** @type {Array<object>} */
    this.flags = [];
    /** @type {Map<string, object>} */
    this.byTeam = new Map();
    /** @type {Record<string, number>} */
    this.scores = {};
  }

  /**
   * Initializes one home flag per participating team slot at the supplied base pads.
   *
   * @param {string[]} slotIds
   * @param {Record<string, { x: number, y: number }>} flagBases
   * @param {Record<string, { name?: string, colorHex?: string }>} [teamMetaMap]
   */
  initFlags(slotIds, flagBases, teamMetaMap = {}) {
    this.clear();
    for (const slotId of slotIds || []) {
      const base = flagBases?.[slotId] || { x: 400, y: 500 };
      const meta = teamMetaMap[slotId] || TEAMS[slotId] || {};
      const flag = {
        teamId: slotId,
        teamName: meta.name || slotId,
        colorHex: meta.colorHex || '#D65A47',
        baseX: base.x,
        baseY: base.y,
        x: base.x,
        y: base.y,
        vy: 0,
        state: FLAG_STATE.AT_BASE,
        carrier: null,
        dropTimer: 0,
        entityId: null,
      };
      if (this.ecs) {
        flag.entityId = this.ecs.createEntity(`flag_${slotId}`);
        this.ecs.addComponent(flag.entityId, COMPONENT.FLAG, flag);
      }
      this.flags.push(flag);
      this.byTeam.set(slotId, flag);
      this.scores[slotId] = 0;
    }
  }

  getFlag(teamId) {
    return this.byTeam.get(teamId) || null;
  }

  getScore(teamId) {
    return this.scores[teamId] || 0;
  }

  getAllScores() {
    return { ...this.scores };
  }

  getWinnerByScore() {
    for (const [teamId, score] of Object.entries(this.scores)) {
      if (score >= this.targetScore) return teamId;
    }
    return null;
  }

  /**
   * Finds the flag currently carried by `character`, if any.
   */
  getCarriedFlag(character) {
    if (!character) return null;
    for (let i = 0; i < this.flags.length; i++) {
      if (this.flags[i].state === FLAG_STATE.CARRIED && this.flags[i].carrier === character) {
        return this.flags[i];
      }
    }
    return null;
  }

  /**
   * Resets a flag safely back to its home stand.
   */
  returnFlagToBase(flag, reason = 'returned', returnedBy = null) {
    if (!flag) return;
    if (flag.carrier && flag.carrier.carryingFlag === flag) {
      flag.carrier.carryingFlag = null;
    }
    flag.carrier = null;
    flag.state = FLAG_STATE.AT_BASE;
    flag.x = flag.baseX;
    flag.y = flag.baseY;
    flag.vy = 0;
    flag.dropTimer = 0;
    this.events?.emit(SIM_EVENTS.FLAG_RETURNED, {
      flag,
      teamId: flag.teamId,
      reason,
      returnedBy,
    });
  }

  /**
   * Handles immediate drop/return when a Scrap carrying a flag dies or drowns.
   */
  handleCarrierEliminated(character, { drowned = false, waterY = 1212 } = {}) {
    const flag = this.getCarriedFlag(character);
    if (!flag) return;
    character.carryingFlag = null;
    flag.carrier = null;
    if (drowned || (character.y ?? 0) >= waterY - 12) {
      this.returnFlagToBase(flag, 'water', null);
      return;
    }
    flag.state = FLAG_STATE.DROPPED;
    flag.x = character.x;
    flag.y = Math.min(waterY - 20, character.y);
    flag.vy = -45;
    flag.dropTimer = this.autoReturnSec;
    this.events?.emit(SIM_EVENTS.FLAG_DROPPED, {
      flag,
      teamId: flag.teamId,
      x: flag.x,
      y: flag.y,
      formerCarrier: character,
    });
  }

  /**
   * Keeps base stands & dropped flags resting cleanly on destructible terrain.
   */
  _settlePointOnTerrain(x, y, terrain, waterY) {
    if (!terrain) return Math.min(waterY - 18, y);
    if (terrain.isSolid(x, y + 2)) {
      // Push gently up out of newly built barriers if buried
      let ry = y;
      let guard = 0;
      while (ry > 40 && terrain.isSolid(x, ry - 1) && guard < 40) {
        ry -= 1;
        guard++;
      }
      return Math.min(waterY - 18, ry);
    }
    const groundY = terrain.findGroundNear(x, y, 8, Math.max(80, waterY - y));
    if (groundY !== null && groundY < waterY - 12) {
      return groundY;
    }
    // Never let a home stand vanish below the ocean — float gently at water surface
    return waterY - 20;
  }

  /**
   * Advances flag physics, carrier tracking, pickups, recoveries, captures, and respawns.
   *
   * @param {number} dt
   * @param {object[]} characters
   * @param {object|null} terrain
   * @param {number} waterY
   * @returns {{ capturedBy: string|null, winnerTeamId: string|null }}
   */
  step(dt, characters, terrain, waterY = 1212) {
    let capturedBy = null;
    const pickupRad = CTF_CONFIG.FLAG_PICKUP_RADIUS_PX;
    const returnRad = CTF_CONFIG.FLAG_RETURN_RADIUS_PX;
    const captureRad = CTF_CONFIG.FLAG_CAPTURE_RADIUS_PX;

    // 1. Update base stand grounding, carried attachment, and dropped flag gravity/timers
    for (let i = 0; i < this.flags.length; i++) {
      const f = this.flags[i];
      // Keep home stand grounded if terrain below it was blasted away
      f.baseY = this._settlePointOnTerrain(f.baseX, f.baseY, terrain, waterY);

      if (f.state === FLAG_STATE.AT_BASE) {
        f.x = f.baseX;
        f.y = f.baseY;
      } else if (f.state === FLAG_STATE.CARRIED) {
        const c = f.carrier;
        if (!c || !c.alive) {
          this.handleCarrierEliminated(c || { x: f.x, y: f.y }, {
            drowned: !c || c.y >= waterY - 12,
            waterY,
          });
        } else {
          f.x = c.x - (c.facing || 1) * 10;
          f.y = c.y - 6;
        }
      } else if (f.state === FLAG_STATE.DROPPED) {
        // Settle dropped flag downward onto terrain or return immediately if it drops into water
        if (terrain && !terrain.isSolid(f.x, f.y + 2)) {
          f.vy = Math.min(420, f.vy + 520 * dt);
          const nextY = f.y + f.vy * dt;
          if (nextY >= waterY - 8) {
            this.returnFlagToBase(f, 'water', null);
            continue;
          }
          if (terrain.isSolid(f.x, nextY)) {
            let gy = nextY;
            while (gy > 40 && terrain.isSolid(f.x, gy - 1)) gy -= 1;
            f.y = gy;
            f.vy = 0;
          } else {
            f.y = nextY;
          }
        } else {
          f.vy = 0;
        }

        f.dropTimer -= dt;
        if (f.dropTimer <= 0) {
          this.returnFlagToBase(f, 'timeout', null);
        }
      }
    }

    // 2. Evaluate Scrap <-> Flag interactions (pickups, defender returns, & base captures)
    for (let ci = 0; ci < characters.length; ci++) {
      const ch = characters[ci];
      if (!ch || !ch.alive) continue;
      const cx = ch.centerX ?? ch.x;
      const cy = ch.centerY ?? (ch.y - 22);

      // 2a. Check capture if this Scrap is carrying an enemy flag
      const carried = this.getCarriedFlag(ch);
      if (carried) {
        const ownFlag = this.getFlag(ch.teamId);
        if (ownFlag) {
          const distToBase = Math.hypot(cx - ownFlag.baseX, cy - (ownFlag.baseY - 22));
          const canScore = !this.classicReturnRule || ownFlag.state === FLAG_STATE.AT_BASE;
          if (distToBase <= captureRad && canScore) {
            this._completeCapture(ch, carried, ownFlag, terrain, waterY);
            capturedBy = ch.teamId;
            continue;
          }
        }
      }

      // 2b. Check pickups (opposing flags) and returns (own dropped flag)
      for (let fi = 0; fi < this.flags.length; fi++) {
        const f = this.flags[fi];
        if (f.state === FLAG_STATE.CARRIED) continue;
        const dist = Math.hypot(cx - f.x, cy - (f.y - 22));

        if (f.teamId === ch.teamId) {
          // Own flag dropped in the field: touching returns it immediately!
          if (f.state === FLAG_STATE.DROPPED && dist <= returnRad) {
            this.returnFlagToBase(f, 'touched', ch);
          }
        } else if (!carried && dist <= pickupRad) {
          // Opposing flag: pick it up!
          f.state = FLAG_STATE.CARRIED;
          f.carrier = ch;
          f.dropTimer = 0;
          f.vy = 0;
          ch.carryingFlag = f;
          this.events?.emit(SIM_EVENTS.FLAG_PICKED_UP, {
            flag: f,
            teamId: f.teamId,
            carrier: ch,
          });
          break;
        }
      }
    }

    return {
      capturedBy,
      winnerTeamId: this.getWinnerByScore(),
    };
  }

  /**
   * Executes a flag capture: increments team score, returns the captured flag to the
   * enemy base, and respawns the capturing Scrap at its own flag with full HP & ammo.
   */
  _completeCapture(carrier, capturedFlag, ownFlag, terrain, waterY) {
    const scoringTeam = carrier.teamId;
    const capturedFromTeam = capturedFlag.teamId;
    this.scores[scoringTeam] = (this.scores[scoringTeam] || 0) + 1;

    // Detach & reset the captured enemy flag back to its home stand
    carrier.carryingFlag = null;
    capturedFlag.carrier = null;
    capturedFlag.state = FLAG_STATE.AT_BASE;
    capturedFlag.x = capturedFlag.baseX;
    capturedFlag.y = capturedFlag.baseY;
    capturedFlag.vy = 0;
    capturedFlag.dropTimer = 0;

    // Respawn the capturing Scrap at their own home flag with full health & refilled ammo
    const spawnX = ownFlag.baseX;
    const spawnY = this._settlePointOnTerrain(ownFlag.baseX, ownFlag.baseY, terrain, waterY);
    if (typeof carrier.respawnAt === 'function') {
      carrier.respawnAt(spawnX, spawnY);
    } else {
      carrier.x = spawnX;
      carrier.y = spawnY;
      carrier.vx = 0;
      carrier.vy = 0;
      carrier.hp = carrier.maxHp || 100;
      carrier.grounded = true;
      carrier.isKnocked = false;
      carrier.isSliding = false;
      carrier.isTumbling = false;
      carrier.refillAllAmmo?.();
    }

    this.events?.emit(SIM_EVENTS.FLAG_CAPTURED, {
      scoringTeam,
      capturedFromTeam,
      carrier,
      ownFlag,
      capturedFlag,
      score: this.scores[scoringTeam],
      targetScore: this.targetScore,
    });
  }

  /**
   * Returns lightweight serializable flag snapshots for HUD, minimap, and AI state encoders.
   */
  getSnapshot() {
    return this.flags.map((f) => ({
      teamId: f.teamId,
      teamName: f.teamName,
      colorHex: f.colorHex,
      baseX: f.baseX,
      baseY: f.baseY,
      x: f.x,
      y: f.y,
      state: f.state,
      carrierId: f.carrier?.id ?? null,
      carrierName: f.carrier?.name ?? null,
      carrierTeamId: f.carrier?.teamId ?? null,
      dropTimer: f.dropTimer,
      score: this.scores[f.teamId] || 0,
    }));
  }

  clear() {
    if (this.ecs) {
      for (const f of this.flags) {
        if (f.entityId) this.ecs.destroyEntity(f.entityId);
      }
    }
    this.flags = [];
    this.byTeam.clear();
    this.scores = {};
  }
}
