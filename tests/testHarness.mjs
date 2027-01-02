'use strict';

import {
  GRAVITY,
  WORLD_W,
  WATER_Y,
  CTF_CONFIG,
  CHARACTER_HULL_CONFIG,
  getWeaponsForSpecies,
} from '../src/game/constants.js';
import { BIOME_DEFINITIONS } from '../src/game/biomes.js';
import { DEFAULT_MATCH_RULES } from '../src/game/matchConfig.js';
import { PhysicsWorld } from '../src/physics/index.js';

export const log = typeof print === 'function' ? print : console.log;

export function assert(cond, msg) {
  if (!cond) throw new Error(msg || 'Assertion failed');
}

export function assertEqual(actual, expected, msg) {
  if (actual !== expected) {
    throw new Error(`${msg || 'Equality failed'}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
  }
}

export function assertNear(actual, expected, tol = 1e-3, msg = '') {
  if (!Number.isFinite(actual) || Math.abs(actual - expected) > tol) {
    throw new Error(`${msg || 'assertNear failed'}: expected ${expected} ± ${tol}, got ${actual}`);
  }
}

/**
 * Lightweight per-category test suite collector.
 * Supports both standalone CLI execution and aggregated execution via `tests/runAll.mjs`.
 */
export function createSuite(suiteName) {
  const tests = [];
  return {
    name: suiteName,
    test(name, fn) {
      tests.push({ name, fn });
    },
    run({ quietPass = false } = {}) {
      let passed = 0;
      let failed = 0;
      const failures = [];
      log(`\n=== ${suiteName} ===`);
      for (const t of tests) {
        try {
          t.fn();
          passed++;
          if (!quietPass) log(`  PASS  ${t.name}`);
        } catch (err) {
          failed++;
          const message = err?.message || String(err);
          failures.push({ suite: suiteName, test: t.name, message });
          log(`  FAIL  ${t.name}`);
          log(`        ${message}`);
        }
      }
      log(`--- ${suiteName}: ${passed} passed, ${failed} failed ---`);
      return { suiteName, name: suiteName, passed, failed, total: passed + failed, failures };
    },
  };
}

export function makeDefaultHull() {
  return {
    halfW: CHARACTER_HULL_CONFIG.HALF_W,
    stanceHalfW: CHARACTER_HULL_CONFIG.STANCE_HALF_W,
    height: CHARACTER_HULL_CONFIG.HEIGHT,
    centerYOffset: CHARACTER_HULL_CONFIG.CENTER_Y_OFFSET,
    slices: CHARACTER_HULL_CONFIG.SLICE_SPECS.map((s) => ({
      yFromFeet: s.yFromFeet,
      left: -s.halfW,
      right: s.halfW,
    })),
  };
}

/**
 * Fast analytic flat/sloped/walled terrain mock matching TerrainPhysics's public query API.
 */
export function makeAnalyticTerrain({
  width = 2400,
  height = 1200,
  waterY = 960,
  floorY = 500,
  slope = 0,
  originX = 500,
  wallX = null,
  wallWidth = 14,
  ceilingY = null,
  cliffRightX = null,
  biome = BIOME_DEFINITIONS.grass,
} = {}) {
  const surfYAt = (x) => floorY + (x - originX) * slope;
  const normLen = Math.hypot(slope, 1);
  return {
    width,
    height,
    waterY,
    craters: [],
    barriers: [],
    sampleField(x, y) {
      if (cliffRightX !== null && x > cliffRightX) return -100;
      let d = y - surfYAt(x);
      if (wallX !== null) {
        const halfWall = wallWidth * 0.5;
        const dWall = halfWall - Math.abs(x - wallX);
        if (dWall > d) d = dWall;
      }
      if (ceilingY !== null) {
        const dCeil = ceilingY - y;
        if (dCeil > d) d = dCeil;
      }
      for (const c of this.craters) {
        const dist = Math.hypot(x - c.cx, y - c.cy) - c.r;
        if (dist < 0 && -dist > -d) {
          d = Math.min(d, dist);
        }
      }
      return d;
    },
    isSolid(x, y) {
      if (x < 0 || x >= this.width || y < 0 || y >= this.height) return false;
      if (cliffRightX !== null && x > cliffRightX) return false;
      for (const c of this.craters) {
        if (Math.hypot(x - c.cx, y - c.cy) <= c.r) return false;
      }
      for (const b of this.barriers) {
        const dx = x - b.cx;
        const dy = y - b.cy;
        const cos = Math.cos(-b.angle);
        const sin = Math.sin(-b.angle);
        const lx = dx * cos - dy * sin;
        const ly = dx * sin + dy * cos;
        if (Math.abs(lx) <= b.length * 0.5 && Math.abs(ly) <= b.thickness * 0.5) return true;
      }
      if (ceilingY !== null && y <= ceilingY) return true;
      if (wallX !== null && Math.abs(x - wallX) <= wallWidth * 0.5 && y <= surfYAt(x)) return true;
      return y >= surfYAt(x);
    },
    findGroundNear(x, y, maxStepUp = 14, maxDropDown = 18) {
      if (x < 0 || x >= this.width) return null;
      const start = Math.max(0, Math.round(y - maxStepUp));
      const end = Math.min(this.height - 1, Math.round(y + maxDropDown));
      for (let py = start; py <= end; py++) {
        if (this.isSolid(x, py) && (py === 0 || !this.isSolid(x, py - 1))) {
          return py;
        }
      }
      return null;
    },
    findTopGroundY(x) {
      if (x < 0 || x >= this.width) return null;
      const sy = Math.round(surfYAt(x));
      if (sy >= 0 && sy < this.height && this.isSolid(x, sy)) {
        for (let py = Math.max(0, sy - 60); py < this.height; py++) {
          if (this.isSolid(x, py)) return py;
        }
      }
      return null;
    },
    getSurfaceNormal(x, y) {
      for (const b of this.barriers) {
        const dx = x - b.cx;
        const dy = y - b.cy;
        const cos = Math.cos(-b.angle);
        const sin = Math.sin(-b.angle);
        const lx = dx * cos - dy * sin;
        const ly = dx * sin + dy * cos;
        const hw = b.length * 0.5;
        const hh = b.thickness * 0.5;
        if (Math.abs(lx) <= hw + 4 && Math.abs(ly) <= hh + 4) {
          const rx = Math.abs(lx) / (hw || 1);
          const ry = Math.abs(ly) / (hh || 1);
          const lnx = rx >= ry ? (lx >= 0 ? 1 : -1) : 0;
          const lny = rx >= ry ? 0 : (ly >= 0 ? 1 : -1);
          const wcos = Math.cos(b.angle);
          const wsin = Math.sin(b.angle);
          return { x: lnx * wcos - lny * wsin, y: lnx * wsin + lny * wcos };
        }
      }
      if (wallX !== null && Math.abs(x - wallX) <= wallWidth * 0.5 + 3) {
        return { x: x < wallX ? -1 : 1, y: 0 };
      }
      if (ceilingY !== null && y <= ceilingY + 3) {
        return { x: 0, y: 1 };
      }
      return { x: slope / normLen, y: -1 / normLen };
    },
    getBiomeDefAt() {
      return biome;
    },
    carveCraterMask(cx, cy, r) {
      this.craters.push({ cx, cy, r });
      return { cx, cy, r, poly: [] };
    },
    addWoodenBarrier(cx, cy, angle, length, thickness) {
      const b = { cx, cy, angle, length, thickness, poly: [{ x: cx, y: cy }] };
      this.barriers.push(b);
      return b;
    },
  };
}

/**
 * Analytic piecewise ramp terrain: flat plateau -> ramp at `tanSlope` -> lower flat floor.
 */
export function makeRampTerrain({
  tanSlope,
  rampStartX = 200,
  rampEndX = 520,
  topY = 220,
  biome = BIOME_DEFINITIONS.grass,
} = {}) {
  const floorY = topY + (rampEndX - rampStartX) * tanSlope;
  const surfYAt = (x) => {
    if (x <= rampStartX) return topY;
    if (x >= rampEndX) return floorY;
    return topY + (x - rampStartX) * tanSlope;
  };
  const normLen = Math.hypot(tanSlope, 1);
  return {
    width: 1600,
    height: Math.max(960, Math.ceil(floorY + 260)),
    waterY: Math.max(900, Math.ceil(floorY + 200)),
    topY,
    floorY,
    surfYAt,
    sampleField(x, y) {
      return y - surfYAt(x);
    },
    isSolid(x, y) {
      if (x < 0 || x >= this.width || y < 0 || y >= this.height) return false;
      return y >= surfYAt(x);
    },
    findGroundNear(x, y, maxStepUp = 14, maxDropDown = 18) {
      const sy = surfYAt(x);
      if (y - sy <= maxStepUp && sy - y <= maxDropDown) return sy;
      return null;
    },
    findTopGroundY(x) {
      if (x < 0 || x >= this.width) return null;
      return surfYAt(x);
    },
    getSurfaceNormal(x) {
      if (x > rampStartX && x < rampEndX) {
        return { x: tanSlope / normLen, y: -1 / normLen };
      }
      return { x: 0, y: -1 };
    },
    getBiomeDefAt() {
      return biome;
    },
  };
}

export function makeCharacter(x, y, overrides = {}) {
  const hull = overrides.hull || makeDefaultHull();
  return {
    alive: true,
    x,
    y,
    vx: 0,
    vy: 0,
    facing: 1,
    grounded: true,
    isKnocked: false,
    isSliding: false,
    isTumbling: false,
    isBackflipping: false,
    isRagdoll: false,
    isWalkingNow: false,
    slideVx: 0,
    groundAngle: 0,
    fallStartY: y,
    launchGraceTimer: 0,
    characterCollisionCooldown: 0,
    hull,
    get centerX() {
      return this.x;
    },
    get centerY() {
      return this.y - this.hull.centerYOffset;
    },
    ...overrides,
  };
}

/**
 * Creates a lightweight headless Scrap compatible with WeaponSystem & AIController.
 */
export function makeHeadlessCharacter({
  id = 'character_1',
  teamId = 'teamA',
  species = 'capybara',
  x = 500,
  y = 500,
  facing = 1,
  hp = 100,
  maxHp = 100,
  aimAngle = -0.5,
  isAI = false,
  selectedWeaponIndex = 0,
} = {}) {
  const hull = makeDefaultHull();
  const weapons = getWeaponsForSpecies(species).map((w) => ({ ...w, maxAmmo: w.ammo }));
  const character = {
    id,
    teamId,
    species,
    x,
    y,
    vx: 0,
    vy: 0,
    facing,
    hp,
    maxHp,
    alive: true,
    grounded: true,
    isKnocked: false,
    isSliding: false,
    isTumbling: false,
    isRagdoll: false,
    isBackflipping: false,
    isGrappling: false,
    isCharging: false,
    chargeRatio: 0,
    fireCooldown: 0,
    fireCooldownMax: 0,
    carryingFlag: null,
    aiStrategy: 'go_for_flag',
    aimAngle,
    isAI,
    fallStartY: y,
    hull,
    weapons,
    selectedWeaponIndex,
    damageLog: [],
    shootAnims: 0,
    get centerX() {
      return this.x;
    },
    get centerY() {
      return this.y - this.hull.centerYOffset;
    },
    canFireNow() {
      return this.alive && !this.isRagdoll && !this.isGrappling && this.fireCooldown <= 0;
    },
    refillAllAmmo() {
      for (const w of this.weapons) {
        if (Number.isFinite(w.maxAmmo)) w.ammo = w.maxAmmo;
      }
    },
    respawnAt(nx, ny) {
      this.x = nx;
      this.y = ny;
      this.vx = 0;
      this.vy = 0;
      this.hp = this.maxHp;
      this.alive = true;
      this.grounded = true;
      this.isKnocked = false;
      this.isTumbling = false;
      this.isSliding = false;
      this.isRagdoll = false;
      this.carryingFlag = null;
      this.fireCooldown = 0;
      this.refillAllAmmo();
    },
    getSelectedWeapon() {
      return this.weapons[this.selectedWeaponIndex];
    },
    selectWeapon(idx) {
      if (idx >= 0 && idx < this.weapons.length) {
        this.selectedWeaponIndex = idx;
      }
    },
    selectWeaponById(weaponId) {
      const idx = this.weapons.findIndex((w) => w.id === weaponId);
      if (idx >= 0) this.selectedWeaponIndex = idx;
      return idx;
    },
    getWorldAimAngle() {
      return this.facing === 1 ? this.aimAngle : Math.PI - this.aimAngle;
    },
    adjustAim(delta) {
      this.aimAngle = Math.max(-1.42, Math.min(1.25, this.aimAngle + delta));
    },
    consumeSelectedAmmo() {
      const w = this.getSelectedWeapon();
      if (w && Number.isFinite(w.ammo) && w.ammo > 0) {
        w.ammo -= 1;
      }
    },
    playShootAnim() {
      this.shootAnims++;
    },
    applyDamage(dmg, impX = 0, impY = 0, hitSource = null) {
      const rounded = Math.round(dmg);
      this.hp = Math.max(0, this.hp - rounded);
      this.vx += impX;
      this.vy += impY;
      if (Math.hypot(impX, impY) > 20) {
        this.grounded = false;
        this.isKnocked = true;
      }
      if (this.hp <= 0) this.alive = false;
      this.damageLog.push({ dmg: rounded, impX, impY, hitSource });
    },
    walk(dir, dt, terrain) {
      const step = dir * 129 * dt;
      const nx = this.x + step;
      const gy = terrain?.findGroundNear ? terrain.findGroundNear(nx, this.y, 14, 18) : this.y;
      if (gy === null) return false;
      this.facing = dir >= 0 ? 1 : -1;
      this.x = nx;
      this.y = gy;
      return true;
    },
  };
  return character;
}

function makeChainableDisplayObject(x = 0, y = 0) {
  const obj = {
    x,
    y,
    rotation: 0,
    alpha: 1,
    visible: true,
    destroyed: false,
    text: '',
    setPosition(nx, ny) { this.x = nx; this.y = ny; return this; },
    setRotation(r) { this.rotation = r; return this; },
    setScale() { return this; },
    setFlipX() { return this; },
    setFlipY() { return this; },
    setDepth() { return this; },
    setOrigin() { return this; },
    setAlpha(a) { this.alpha = a; return this; },
    setTint() { return this; },
    setVisible(v) { this.visible = v; return this; },
    setText(t) { this.text = t; return this; },
    clear() { return this; },
    lineStyle() { return this; },
    fillStyle() { return this; },
    beginPath() { return this; },
    moveTo() { return this; },
    lineTo() { return this; },
    arc() { return this; },
    strokePath() { return this; },
    fillCircle() { return this; },
    strokeCircle() { return this; },
    destroy() { this.destroyed = true; },
  };
  return obj;
}

/**
 * Headless Phaser Scene stub supporting real WeaponSystem, PhysicsWorld, and AIController.
 */
export function makeHeadlessScene({
  terrain = makeAnalyticTerrain(),
  wind = 0,
  gravity = GRAVITY,
  characters = [],
  rules = { ...DEFAULT_MATCH_RULES },
} = {}) {
  const physicsWorld = new PhysicsWorld({
    gravity,
    wind,
    waterY: terrain.waterY ?? WATER_Y,
    worldW: terrain.width ?? WORLD_W,
    terrain,
  });

  const scene = {
    worldW: terrain.width ?? WORLD_W,
    worldH: terrain.height ?? 1200,
    waterY: terrain.waterY ?? WATER_Y,
    gravity,
    wind,
    flagSystem: null,
    rules,
    terrainPhysics: terrain,
    terrainArt: {
      paintCrater() {},
      paintWoodenBarrier() {},
    },
    physicsWorld,
    characters,
    carvedCraters: [],
    explosions: [],
    smokePuffs: [],
    confettiEvents: [],
    waterSplashes: [],
    teamDamageLog: [],
    firedCalls: [],
    endedTurnEarly: 0,
    hudEmits: 0,
    add: {
      image: (x, y) => makeChainableDisplayObject(x, y),
      text: (x, y) => makeChainableDisplayObject(x, y),
      graphics: () => makeChainableDisplayObject(0, 0),
    },
    tweens: {
      add: (cfg) => {
        if (typeof cfg?.onComplete === 'function') cfg.onComplete();
      },
    },
    cameras: {
      main: { shake() {} },
    },
    createExplosion(x, y, cfg) {
      this.explosions.push({ x, y, ...cfg });
      if (this.terrainPhysics?.carveCraterMask && cfg.craterRadius > 0) {
        this.terrainPhysics.carveCraterMask(x, y, cfg.craterRadius);
      }
      const effR = (cfg.blastRadius || 48) + 28;
      for (const s of this.characters) {
        if (!s.alive) continue;
        const dist = Math.hypot(s.centerX - x, s.centerY - y);
        if (dist < effR) {
          const factor = Math.pow(1 - dist / effR, 1.25);
          const dmg = Math.max(1, Math.round((cfg.damage || 30) * factor));
          const dirX = dist > 1 ? (s.centerX - x) / dist : 1;
          const dirY = dist > 1 ? (s.centerY - y) / dist : -1;
          s.applyDamage(
            dmg,
            dirX * (cfg.knockback || 350) * factor,
            Math.min(-185 * factor, dirY * (cfg.knockback || 350) * factor),
            cfg.hitSource || null
          );
        }
      }
    },
    spawnSmokePuff(x, y, scale, tint) {
      this.smokePuffs.push({ x, y, scale, tint });
    },
    spawnPaperConfetti(x, y, count, colors) {
      this.confettiEvents.push({ x, y, count, colors });
    },
    spawnWaterSplash(x, y) {
      this.waterSplashes.push({ x, y });
    },
    recordTeamDamage(teamId, dmg) {
      this.teamDamageLog.push({ teamId, dmg });
    },
    emitHudState() {
      this.hudEmits++;
    },
    endTurnEarly() {
      this.endedTurnEarly++;
    },
    fireActiveWeapon(power, targetPoint = null) {
      this.firedCalls.push({ power, targetPoint });
    },
  };

  return scene;
}
