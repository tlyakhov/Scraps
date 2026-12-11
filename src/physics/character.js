import { clamp } from './math2d.js';

/**
 * Art-Hull 2D Character Controller integrated directly with the PhysicsWorld!
 *
 * Encapsulates all Scrap locomotion & collision mechanics so game entities contain
 * zero raw terrain-stepping or impulse math:
 *  - Pixel-accurate art-hull terrain clearance & wall/ceiling/foot-stance support
 *  - Slope climbing, ground slope alignment, and smooth surface biome speed/friction
 *  - Slippery ice/glass momentum skating, downhill slope slipping, & cliff-edge slide-offs
 *  - Non-pushing active-turn character blocking (active walker stops cleanly against others)
 *  - Swept airborne motion, knockback ground bouncing, fall-distance impact callbacks
 *  - Elastic character-vs-character domino knockback collisions when weapon-launched!
 */
export class CharacterController {
  constructor(world) {
    this.world = world;
  }

  _sliceExtents(sl, facing) {
    return facing < 0
      ? { left: -sl.right, right: -sl.left }
      : { left: sl.left, right: sl.right };
  }

  bodyOverlapsTerrain(cx, cy, hull, facing, terrain, minFootClearance = 5) {
    if (!terrain || !hull) return false;
    const slices = hull.slices || [];
    for (let i = 0; i < slices.length; i++) {
      const sl = slices[i];
      if (sl.yFromFeet < minFootClearance) continue;
      const py = cy - sl.yFromFeet;
      const { left, right } = this._sliceExtents(sl, facing);
      const lx = cx + Math.min(-2, left + 1.5);
      const rx = cx + Math.max(2, right - 1.5);
      if (terrain.isSolid(lx, py) || terrain.isSolid(cx, py) || terrain.isSolid(rx, py)) {
        return true;
      }
    }
    const crownY = cy - hull.height + 2;
    const crownW = Math.max(5, hull.halfW * 0.55);
    return (
      terrain.isSolid(cx - crownW, crownY) ||
      terrain.isSolid(cx, crownY) ||
      terrain.isSolid(cx + crownW, crownY)
    );
  }

  leadingEdgeHitsTerrain(cx, cy, dir, hull, facing, terrain, minFootClearance = 6) {
    if (!terrain || !hull) return false;
    const slices = hull.slices || [];
    for (let i = 0; i < slices.length; i++) {
      const sl = slices[i];
      if (sl.yFromFeet < minFootClearance) continue;
      const py = cy - sl.yFromFeet;
      const { left, right } = this._sliceExtents(sl, facing);
      const edgeX = dir >= 0 ? cx + Math.max(4, right - 1) : cx + Math.min(-4, left + 1);
      if (terrain.isSolid(edgeX, py)) return true;
    }
    return false;
  }

  ceilingHitsTerrain(cx, cy, hull, terrain) {
    if (!terrain || !hull) return false;
    const topY = cy - hull.height + 1.5;
    const crownW = Math.max(6, hull.halfW * 0.65);
    return (
      terrain.isSolid(cx - crownW, topY) ||
      terrain.isSolid(cx, topY) ||
      terrain.isSolid(cx + crownW, topY)
    );
  }

  findSupportGroundY(cx, refY, hull, terrain, maxStepUp = 13, maxDropDown = 14) {
    if (!terrain) return null;
    const sw = Math.min((hull?.stanceHalfW ?? 10) * 0.82, 13);
    const probes = [cx - sw, cx, cx + sw];
    let bestY = null;
    for (let i = 0; i < probes.length; i++) {
      const gy = terrain.findGroundNear(probes[i], refY, maxStepUp, maxDropDown);
      if (gy !== null && (bestY === null || gy < bestY)) {
        bestY = gy;
      }
    }
    return bestY;
  }

  feetTouchSolid(cx, cy, hull, terrain) {
    if (!terrain) return false;
    const sw = Math.min((hull?.stanceHalfW ?? 10) * 0.78, 12);
    return (
      terrain.isSolid(cx, cy) ||
      terrain.isSolid(cx - sw, cy) ||
      terrain.isSolid(cx + sw, cy)
    );
  }

  resolvePenetration(ch, terrain) {
    if (!terrain) return;
    if (!this.bodyOverlapsTerrain(ch.x, ch.y, ch.hull, ch.facing, terrain, 6)) return;
    const W = this.world.worldW;
    for (let dist = 1; dist <= 16; dist++) {
      if (!this.bodyOverlapsTerrain(ch.x - dist, ch.y, ch.hull, ch.facing, terrain, 6)) {
        ch.x = Math.max(14, ch.x - dist);
        return;
      }
      if (!this.bodyOverlapsTerrain(ch.x + dist, ch.y, ch.hull, ch.facing, terrain, 6)) {
        ch.x = Math.min(W - 14, ch.x + dist);
        return;
      }
    }
    for (let dy = 1; dy <= 14; dy++) {
      if (!this.bodyOverlapsTerrain(ch.x, ch.y - dy, ch.hull, ch.facing, terrain, 6)) {
        ch.y -= dy;
        return;
      }
    }
  }

  computeGroundSlopeAngle(ch, terrain) {
    if (!terrain) return 0;
    const span = Math.max(8, Math.min(14, Math.round(ch.hull?.stanceHalfW ?? 10)));
    const yL = terrain.findGroundNear(ch.x - span, ch.y, 18, 18);
    const yR = terrain.findGroundNear(ch.x + span, ch.y, 18, 18);
    let angle = 0;
    if (yL !== null && yR !== null) {
      angle = Math.atan2(yR - yL, span * 2);
    } else {
      const n = terrain.getSurfaceNormal(ch.x, ch.y + 1);
      angle = Math.atan2(n.x, -n.y);
    }
    return clamp(angle, -0.55, 0.55);
  }

  overlapsOtherCharacter(cx, cy, ch, other) {
    if (!other || other === ch || !other.alive) return false;
    const minSepX = (ch.hull.halfW + other.hull.halfW) * 0.78;
    if (Math.abs(cx - other.x) >= minSepX) return false;
    const myTop = cy - ch.hull.height * 0.92;
    const oTop = other.y - other.hull.height * 0.92;
    return cy > oTop + 2 && myTop < other.y - 2;
  }

  findBlockingCharacter(cx, cy, ch, characters) {
    if (!characters) return null;
    for (let i = 0; i < characters.length; i++) {
      const other = characters[i];
      if (!this.overlapsOtherCharacter(cx, cy, ch, other)) continue;
      if (Math.abs(cx - other.x) <= Math.abs(ch.x - other.x) + 0.01) {
        return other;
      }
    }
    return null;
  }

  /**
   * Executes one character walk step with biome speed/friction, non-pushing blocking,
   * and slippery surface skating momentum.
   */
  walkCharacter(ch, dir, dt, opts = {}) {
    const terrain = this.world.terrain;
    const characters = opts.characters || this.world.characters;
    if (!ch.alive || !ch.grounded || ch.isKnocked || !terrain) return { moved: false, biome: null };

    ch.facing = dir >= 0 ? 1 : -1;
    const biome = terrain.getBiomeDefAt ? terrain.getBiomeDefAt(ch.x, ch.y + 4) : null;
    const biomeSpeed = biome?.moveSpeedMult ?? 1.0;
    const friction = biome?.friction ?? 0.92;
    const baseSpeed = opts.walkSpeed ?? 98;
    const maxStep = opts.maxStep ?? 13;
    const moveScale = (opts.moveScale ?? 1.0) * biomeSpeed;
    const walkSpeed = baseSpeed * moveScale;
    const W = this.world.worldW;
    const margin = Math.max(24, Math.ceil(ch.hull.halfW + 4));
    const nextX = clamp(ch.x + dir * walkSpeed * dt, margin, W - margin);

    if (friction < 0.5) {
      const targetSlide = dir * walkSpeed * 1.15;
      ch.slideVx += (targetSlide - ch.slideVx) * Math.min(1, dt * 6.5);
    } else {
      ch.slideVx = 0;
    }

    const groundY = this.findSupportGroundY(nextX, ch.y, ch.hull, terrain, maxStep, 14);
    if (groundY !== null) {
      if (this.findBlockingCharacter(nextX, groundY, ch, characters)) {
        return { moved: false, biome };
      }
      if (!this.bodyOverlapsTerrain(nextX, groundY, ch.hull, ch.facing, terrain, 6)) {
        ch.x = nextX;
        ch.y = groundY;
        ch.fallStartY = ch.y;
        return { moved: true, biome, walkSpeed, moveScale };
      }
    } else {
      if (this.findBlockingCharacter(nextX, ch.y, ch, characters)) {
        return { moved: false, biome };
      }
      if (!this.bodyOverlapsTerrain(nextX, ch.y, ch.hull, ch.facing, terrain, 6)) {
        ch.x = nextX;
        ch.grounded = false;
        ch.vx = dir * walkSpeed * 0.75;
        ch.vy = 10;
        ch.fallStartY = ch.y;
        return { moved: true, biome, walkSpeed, moveScale, steppedOffLedge: true };
      }
    }
    return { moved: false, biome };
  }

  /**
   * Advances airborne & grounded kinematics (gravity, swept wall/ceiling/landing collision,
   * knockback bounce, slippery slope slide-off, slope angle alignment, and water check).
   */
  stepCharacter(ch, dt, opts = {}) {
    const terrain = this.world.terrain;
    const characters = opts.characters || this.world.characters;
    const W = this.world.worldW;
    const wy = this.world.waterY;
    const grav = this.world.gravity;
    const maxStep = opts.maxStep ?? 13;

    const events = {
      drowned: false,
      bounced: false,
      landed: false,
      fallDist: 0,
      biome: null,
    };

    if (!ch.grounded) {
      ch.vy += grav * dt;
      const drag = ch.isKnocked ? 0.985 : 0.93;
      ch.vx *= Math.pow(drag, dt);

      const speed = Math.hypot(ch.vx, ch.vy);
      const steps = Math.max(1, Math.ceil((speed * dt) / 3));
      const subDt = dt / steps;

      for (let s = 0; s < steps; s++) {
        const nx = ch.x + ch.vx * subDt;
        const ny = ch.y + ch.vy * subDt;

        if (nx < 6 || nx > W - 6) {
          ch.x = nx;
          if (nx < -60 || nx > W + 60) {
            events.drowned = true;
            return events;
          }
        } else {
          const skipHorizWall = (ch.launchGraceTimer || 0) > 0 && ch.vy < -40;
          const moveDir = ch.vx >= 0 ? 1 : -1;
          const risingBackflip = !!(ch.isBackflipping && !ch.isKnocked && ch.vy < 0);
          if (
            !skipHorizWall &&
            Math.abs(ch.vx) > 0.1 &&
            this.leadingEdgeHitsTerrain(nx, ch.y, moveDir, ch.hull, ch.facing, terrain, 6)
          ) {
            // While ascending in a backflip, glide cleanly up the ledge face without bouncing away
            // so preserved backwards momentum carries the character up and onto the ledge!
            if (!risingBackflip) {
              ch.vx *= -0.45;
            }
          } else if (!ch.isKnocked && this.findBlockingCharacter(nx, ch.y, ch, characters)) {
            // While ascending in a backflip next to another character, hold X until feet clear their head!
            if (!risingBackflip) {
              ch.vx = 0;
            }
          } else {
            ch.x = nx;
          }
        }

        // Active jump landing atop another character: hop off gently without pushing them
        if (!ch.isKnocked && ch.vy >= 0) {
          const hitBelow = this.findBlockingCharacter(ch.x, ny, ch, characters);
          if (hitBelow) {
            let slideDir = ch.x < hitBelow.x ? -1 : ch.x > hitBelow.x ? 1 : -ch.facing;
            if (ch.isBackflipping && Math.abs(ch.x - hitBelow.x) < 12) {
              slideDir = Math.sign(ch.vx) || -ch.facing;
            }
            ch.vx = slideDir * 95;
            ch.vy = -95;
            break;
          }
        }

        // Ceiling / overhang collision
        if (ch.vy < 0 && this.ceilingHitsTerrain(ch.x, ny, ch.hull, terrain)) {
          ch.vy = Math.abs(ch.vy) * 0.3;
        }

        // Foot landing across full stance width
        if (ch.vy >= 0 && (ch.launchGraceTimer || 0) <= 0 && this.feetTouchSolid(ch.x, ny, ch.hull, terrain)) {
          let landY = ny;
          let guard = 0;
          while (landY > 0 && guard < 24 && this.feetTouchSolid(ch.x, landY - 1, ch.hull, terrain)) {
            landY -= 1;
            guard++;
          }
          ch.y = landY;
          this.resolvePenetration(ch, terrain);

          const fallDist = ch.y - (ch.fallStartY ?? ch.y);
          const landBiome = terrain.getBiomeDefAt ? terrain.getBiomeDefAt(ch.x, ch.y + 4) : null;
          events.biome = landBiome;
          events.fallDist = fallDist;

          if (ch.isKnocked && ch.vy > 185) {
            const n = terrain.getSurfaceNormal(ch.x, ch.y);
            const bounceMult = landBiome?.bounceMult ?? 1.0;
            const bounceRest = clamp(0.48 * bounceMult, 0.25, 0.72);
            const dotN = ch.vx * n.x + ch.vy * n.y;
            ch.vx = (ch.vx - 2 * dotN * n.x) * bounceRest;
            ch.vy = (ch.vy - 2 * dotN * n.y) * bounceRest;
            events.bounced = true;
            ch.fallStartY = ch.y;
            if (Math.abs(ch.vy) < 75) {
              if (landBiome && landBiome.friction < 0.5) {
                ch.slideVx = ch.vx * (1 - landBiome.friction) * 0.72;
              }
              ch.vx = 0;
              ch.vy = 0;
              ch.grounded = true;
              ch.isKnocked = false;
              ch.isBackflipping = false;
            }
          } else {
            if (landBiome && landBiome.friction < 0.5) {
              ch.slideVx = ch.vx * (1 - landBiome.friction) * 0.65;
            } else {
              ch.slideVx = 0;
            }
            ch.vx = 0;
            ch.vy = 0;
            ch.grounded = true;
            ch.isKnocked = false;
            ch.isBackflipping = false;
            events.landed = true;
          }
          break;
        } else {
          ch.y = ny;
        }
      }
    } else {
      const groundBiome = terrain?.getBiomeDefAt ? terrain.getBiomeDefAt(ch.x, ch.y + 4) : null;
      events.biome = groundBiome;

      // Slippery surface slide physics (Snow/Ice & Prismatic Glass!)
      if (groundBiome && groundBiome.friction < 0.5) {
        if (!ch.isWalkingNow) {
          if (Math.abs(ch.groundAngle || 0) > 0.22) {
            ch.slideVx += Math.sin(ch.groundAngle) * (1 - groundBiome.friction) * 145 * dt;
          }
          const decel = 1.6 + groundBiome.friction * 9.0;
          ch.slideVx *= Math.exp(-decel * dt);
          if (Math.abs(ch.slideVx) < 5) ch.slideVx = 0;
        }
        if (Math.abs(ch.slideVx) > 5 && !ch.isWalkingNow) {
          const margin = Math.max(24, Math.ceil(ch.hull.halfW + 4));
          const sx = clamp(ch.x + ch.slideVx * dt, margin, W - margin);
          const gy = this.findSupportGroundY(sx, ch.y, ch.hull, terrain, maxStep, 14);
          if (
            gy !== null &&
            !this.findBlockingCharacter(sx, gy, ch, characters) &&
            !this.bodyOverlapsTerrain(sx, gy, ch.hull, ch.facing, terrain, 6)
          ) {
            ch.x = sx;
            ch.y = gy;
            ch.fallStartY = ch.y;
          } else if (
            gy === null &&
            !this.findBlockingCharacter(sx, ch.y, ch, characters) &&
            !this.bodyOverlapsTerrain(sx, ch.y, ch.hull, ch.facing, terrain, 6)
          ) {
            ch.x = sx;
            ch.grounded = false;
            ch.vx = ch.slideVx;
            ch.vy = 15;
            ch.slideVx = 0;
            ch.fallStartY = ch.y;
          } else {
            ch.slideVx *= -0.2;
          }
        }
      } else {
        ch.slideVx = 0;
      }

      if (ch.grounded && terrain) {
        if (
          !this.feetTouchSolid(ch.x, ch.y + 1, ch.hull, terrain) &&
          !this.feetTouchSolid(ch.x, ch.y + 2, ch.hull, terrain)
        ) {
          ch.grounded = false;
          ch.fallStartY = ch.y;
        } else {
          let guard = 0;
          while (ch.y > 40 && guard < 18 && this.feetTouchSolid(ch.x, ch.y - 1, ch.hull, terrain)) {
            ch.y -= 1;
            guard++;
          }
          this.resolvePenetration(ch, terrain);
        }
      }
    }

    if (ch.grounded && terrain) {
      const targetSlope = this.computeGroundSlopeAngle(ch, terrain);
      ch.groundAngle = (ch.groundAngle || 0) + (targetSlope - (ch.groundAngle || 0)) * Math.min(1, dt * 14);
    }

    if (ch.y >= wy + 10) {
      events.drowned = true;
    }

    return events;
  }

  /**
   * Inter-character collision resolution & elastic weapon-knockback domino physics!
   *  - Grounded non-knocked characters NEVER push each other.
   *  - When at least one character is weapon-knocked (`isKnocked === true`), full elastic
   *    momentum transfer pops the struck character airborne & emits an impact event!
   */
  resolveCharacterCollisions(characters, onDominoImpact = null) {
    const terrain = this.world.terrain;
    const W = this.world.worldW;
    const count = characters.length;

    for (let i = 0; i < count; i++) {
      const a = characters[i];
      if (!a.alive) continue;
      for (let j = i + 1; j < count; j++) {
        const b = characters[j];
        if (!b.alive) continue;

        const minSepX = (a.hull.halfW + b.hull.halfW) * 0.78;
        const dx = b.centerX - a.centerX;
        const absDx = Math.abs(dx);
        if (absDx >= minSepX) continue;

        const minSepY = (a.hull.height + b.hull.height) * 0.44;
        const dy = b.centerY - a.centerY;
        const absDy = Math.abs(dy);
        if (absDy >= minSepY) continue;

        const overlapX = minSepX - absDx;
        const overlapY = minSepY - absDy;
        const dirX = dx >= 0 ? 1 : -1;

        const aKnocked = !!a.isKnocked;
        const bKnocked = !!b.isKnocked;

        if (!aKnocked && !bKnocked) {
          // Neither is weapon-knocked: never push grounded characters!
          if (!a.grounded && b.grounded) {
            const nx = a.x - dirX * (overlapX + 1);
            if (!terrain || !terrain.isSolid(nx, a.y - 12)) a.x = nx;
          } else if (a.grounded && !b.grounded) {
            const nx = b.x + dirX * (overlapX + 1);
            if (!terrain || !terrain.isSolid(nx, b.y - 12)) b.x = nx;
          }
          continue;
        }

        // Elastic weapon-knockback domino collision
        const dist = Math.hypot(dx, dy) || 1;
        let nx = dx / dist;
        let ny = dy / dist;
        if (Math.abs(nx) < 0.25) {
          nx = dirX * 0.75;
          ny = ny < 0 ? -0.66 : 0.66;
        }

        const pushX = dirX * (overlapX * 0.52 + 1);
        const aTargetX = clamp(a.x - pushX, 20, W - 20);
        const bTargetX = clamp(b.x + pushX, 20, W - 20);
        if (!terrain || !terrain.isSolid(aTargetX, a.y - 14)) a.x = aTargetX;
        if (!terrain || !terrain.isSolid(bTargetX, b.y - 14)) b.x = bTargetX;

        if (overlapY < overlapX && a.grounded !== b.grounded) {
          if (!a.grounded && a.y > b.y - b.hull.height) a.y -= Math.min(8, overlapY * 0.5);
          if (!b.grounded && b.y > a.y - a.hull.height) b.y -= Math.min(8, overlapY * 0.5);
        }

        if ((a.scrapCollisionCooldown || 0) > 0 && (b.scrapCollisionCooldown || 0) > 0) continue;

        const rvx = b.vx - a.vx;
        const rvy = b.vy - a.vy;
        const relVn = rvx * nx + rvy * ny;

        if (relVn < -15) {
          const impactSpeed = -relVn;
          const restitution = 0.68;
          const jImp = (1 + restitution) * impactSpeed * 0.55;
          const impX = nx * jImp;
          const impY = ny * jImp;

          const striker = aKnocked && !bKnocked ? a : bKnocked && !aKnocked ? b : null;
          const victim = striker === a ? b : striker === b ? a : null;

          a.vx -= impX;
          a.vy -= impY;
          b.vx += impX;
          b.vy += impY;

          const launchUp = Math.min(185, 95 + impactSpeed * 0.28);
          if (victim) {
            if (victim.grounded) victim.y -= 5;
            victim.grounded = false;
            victim.isKnocked = true;
            victim.isBackflipping = false;
            victim.launchGraceTimer = 0.1;
            victim.vy = Math.min(victim.vy, -launchUp);
            victim.vx =
              Math.abs(victim.vx) < 95
                ? (victim === b ? dirX : -dirX) * Math.max(105, Math.abs(impX) + 55)
                : victim.vx;
            victim.fallStartY = victim.y;
          } else {
            a.vy = Math.min(a.vy, -80);
            b.vy = Math.min(b.vy, -80);
          }

          a.scrapCollisionCooldown = 0.16;
          b.scrapCollisionCooldown = 0.16;

          if (onDominoImpact) {
            onDominoImpact({
              a,
              b,
              striker,
              victim,
              impactSpeed,
              midX: (a.centerX + b.centerX) * 0.5,
              midY: (a.centerY + b.centerY) * 0.5,
            });
          }
        }
      }
    }
  }
}
