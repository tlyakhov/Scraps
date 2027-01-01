'use strict';

/**
 * Tactical Autonomous Entity Systems: Airstrikes, Proximity Mines, and Walkers.
 *
 * Each spawned plane, mine, and hopping walker bomb is registered as an entity in
 * `ws.ecs` with its corresponding simulation component and physics body, then stepped
 * deterministically at the fixed simulation timestep.
 */

import {
  WORLD_W,
  WATER_Y,
  CHARACTER_RADIUS,
} from '../../game/constants.js';
import {
  RigidBody,
  CircleShape,
  BoxShape,
  CAT_MINE,
  CAT_WALKER,
  CAT_DEBRIS,
  CAT_TERRAIN,
} from '../../physics/index.js';
import { COMPONENT } from '../../ecs/world.js';
import { SIM_EVENTS } from '../../ecs/eventBus.js';
import { sfx } from '../../audio/sfx.js';
import { WEAPON_CONFIG, WEAPON_TEX_MAP } from './weaponTables.js';

export function launchAirstrike(ws, character, weapon, targetX) {
  const W = ws.scene.worldW || WORLD_W;
  const dir = targetX >= character.x ? 1 : -1;
  const startX =
    dir === 1
      ? -WEAPON_CONFIG.AIRSTRIKE_SPAWN_MARGIN_X
      : W + WEAPON_CONFIG.AIRSTRIKE_SPAWN_MARGIN_X;
  const y = WEAPON_CONFIG.AIRSTRIKE_ALTITUDE_Y;
  const speed = WEAPON_CONFIG.AIRSTRIKE_SPEED * dir;
  const sprite = ws.fx.createAirplaneSprite(startX, y, dir);

  sfx.playLaunch(0.85);

  // Lead bomb release horizontally so the carpet lands centered right on the player's target reticle!
  const g = (ws.scene.gravity || 520) * 0.95;
  const dropY = y + 14;
  const targetGroundY =
    ws.scene.terrainPhysics?.findTopGroundY(targetX) ?? ((ws.scene.waterY || WATER_Y) - 260);
  const dy = Math.max(120, targetGroundY - dropY);
  const vy0 = 75;
  const tFall = (-vy0 + Math.sqrt(vy0 * vy0 + 2 * g * dy)) / Math.max(1, g);
  const driftX = speed * 0.22 * tFall;
  const releaseCenterX = Math.max(20, Math.min(W - 20, targetX - driftX));

  const dropXs = [];
  const half = (weapon.bombCount - 1) / 2;
  for (let i = 0; i < weapon.bombCount; i++) {
    dropXs.push(releaseCenterX + (i - half) * WEAPON_CONFIG.AIRSTRIKE_BOMB_SPACING * dir);
  }

  const planeEntityId = ws.ecs.createEntity('airplane');
  const plane = {
    entityId: planeEntityId,
    owner: character,
    weapon,
    sprite,
    x: startX,
    y,
    vx: speed,
    dir,
    dropXs,
    nextDropIdx: 0,
  };
  ws.ecs.addComponent(planeEntityId, COMPONENT.AIRPLANE, plane);
  ws.airplanes.push(plane);
  ws.events.emit(SIM_EVENTS.AIRSTRIKE_CALLED, { character, weapon, targetX });
}


export function dropMine(ws, character, weapon) {
  sfx.playBounce(0.9);
  const dropPos = ws._resolveMuzzleSpawn(
    character.x,
    character.y - 8,
    character.facing > 0 ? 0 : Math.PI,
    20,
    true
  );
  const mx = dropPos.x;
  const my = dropPos.y;
  const { sprite, indicator } = ws.fx.createMineView('proj_mine', mx, my);

  const retreatArmSec =
    Number.isFinite(ws.scene.retreatDuration) && ws.scene.retreatDuration > 0
      ? ws.scene.retreatDuration
      : WEAPON_CONFIG.MINE_ARM_TIME_SEC;

  const mine = {
    owner: character,
    weapon,
    sprite,
    indicator,
    body: null,
    x: mx,
    y: my,
    armTimer: retreatArmSec,
    armed: false,
    triggered: false,
    triggerFuse: WEAPON_CONFIG.MINE_TRIGGER_FUSE_SEC,
    blinkAcc: 0,
    alive: true,
  };

  const body = new RigidBody({
    label: 'weapon_mine',
    // Flat saucer hull matching the rendered proj_mine trapezoid so mines settle flat on slopes
    shape: new BoxShape(18, 9),
    x: mx,
    y: my,
    vx: character.facing * 48,
    vy: -65,
    omega: character.facing * 1.35,
    mass: 1.35,
    restitution: 0.18,
    staticFriction: 0.92,
    dynamicFriction: 0.78,
    linearDamping: 0.14,
    angularDamping: 1.4,
    category: CAT_MINE,
    mask: CAT_TERRAIN | CAT_DEBRIS | CAT_MINE,
    allowSleep: true,
    userData: mine,
    onWaterEnter: (b, wy) => {
      if (!mine.alive) return;
      mine.alive = false;
      b._destroyed = true;
      sfx.playSplash();
      ws.scene.spawnWaterSplash(b.x, wy);
    },
  });
  mine.body = body;
  if (ws.scene.physicsWorld) ws.scene.physicsWorld.addBody(body);

  const mineEntityId = ws.ecs.createEntity('mine');
  mine.entityId = mineEntityId;
  ws.ecs.addComponent(mineEntityId, COMPONENT.MINE, mine);
  ws.ecs.addComponent(mineEntityId, COMPONENT.PHYSICS_BODY, body);
  ws.mines.push(mine);
  ws.events.emit(SIM_EVENTS.MINE_PLANTED, { character, weapon, mine });
}


export function spawnWalker(ws, character, weapon) {
  sfx.playLaunch(1.25);
  const dropPos = ws._resolveMuzzleSpawn(
    character.x,
    character.y - 12,
    character.facing > 0 ? 0 : Math.PI,
    18,
    true
  );
  const sx = dropPos.x;
  const sy = dropPos.y;
  const { sprite, fuseText } = ws.fx.createWalkerView(sx, sy, character.facing, weapon.fuse);

  const walker = {
    owner: character,
    weaponId: weapon.id,
    statWeaponId: weapon.id,
    kind: 'walker',
    sprite,
    fuseText,
    body: null,
    x: sx,
    y: sy,
    vx: character.facing * 155,
    vy: -130,
    dir: character.facing,
    fuse: weapon.fuse,
    age: 0,
    damage: weapon.damage,
    blastRadius: weapon.blastRadius,
    craterRadius: weapon.craterRadius,
    knockback: weapon.knockback,
    upwardBoost: weapon.upwardBoost,
    turnCd: 0,
    hopCd: 0,
    alive: true,
  };

  const body = new RigidBody({
    label: 'weapon_walker',
    shape: new CircleShape(8),
    x: sx,
    y: sy,
    vx: character.facing * 155,
    vy: -130,
    mass: 1.0,
    fixedRotation: true,
    restitution: 0.0,
    staticFriction: 0.1,
    dynamicFriction: 0.08,
    linearDamping: 0.0,
    category: CAT_WALKER,
    mask: CAT_TERRAIN,
    allowSleep: false,
    userData: walker,
    onTerrainContact: (info) => {
      if (!walker.alive) return;
      if (Math.abs(info.normalX) > 0.62 && walker.turnCd <= 0) {
        walker.dir *= -1;
        walker.turnCd = 0.18;
        body.setVelocity(walker.dir * 155, Math.min(body.vy, -90));
        walker.sprite.setFlipX(walker.dir < 0);
        sfx.playBounce(0.6);
      } else if (info.normalY < -0.45 && walker.hopCd <= 0) {
        walker.hopCd = 0.12;
        body.setVelocity(walker.dir * 162, -205);
        sfx.playBounce(0.5);
      }
    },
    onWaterEnter: (b, wy) => {
      if (!walker.alive) return;
      walker.alive = false;
      b._destroyed = true;
      sfx.playSplash();
      ws.scene.spawnWaterSplash(b.x, wy);
    },
  });
  walker.body = body;
  if (ws.scene.physicsWorld) ws.scene.physicsWorld.addBody(body);

  const walkerEntityId = ws.ecs.createEntity('walker');
  walker.entityId = walkerEntityId;
  ws.ecs.addComponent(walkerEntityId, COMPONENT.WALKER, walker);
  ws.ecs.addComponent(walkerEntityId, COMPONENT.PHYSICS_BODY, body);
  ws.projectiles.push(walker);
  ws.events.emit(SIM_EVENTS.WALKER_LAUNCHED, { character, weapon, walker });
}


export function updateWalker(ws, p, dt) {
  p.fuse -= dt;
  if (p.turnCd > 0) p.turnCd -= dt;
  if (p.hopCd > 0) p.hopCd -= dt;

  const b = p.body;
  const W = ws.scene.worldW || WORLD_W;

  if (b) {
    // World edge wall turnaround
    if ((b.x < 24 && p.dir < 0) || (b.x > W - 24 && p.dir > 0)) {
      p.dir *= -1;
      b.setVelocity(p.dir * 155, b.vy);
      p.sprite.setFlipX(p.dir < 0);
      sfx.playBounce(0.6);
    }
    // Keep constant horizontal scamper speed
    if (Math.abs(b.vx) < 90) {
      b.vx = p.dir * 155;
    }
    p.x = b.x;
    p.y = b.y;
    p.vx = b.vx;
    p.vy = b.vy;
  }

  if (p.fuseText) {
    p.fuseText.setText(`${Math.max(1, Math.ceil(p.fuse))}`);
    p.fuseText.setPosition(p.x, p.y - 24);
  }

  p.sprite.setPosition(p.x, p.y);
  p.sprite.setRotation(Math.sin(p.age * 16) * 0.18);

  if (p.age > 0.35) {
    for (const s of ws.scene.characters) {
      if (!s.alive || (s === p.owner && p.age < 1.0)) continue;
      if (Math.hypot(s.centerX - p.x, s.centerY - p.y) < CHARACTER_RADIUS + 11) {
        ws._detonateProjectile(p);
        return;
      }
    }
  }

  if (p.fuse <= 0) {
    ws._detonateProjectile(p);
  }
}


export function updateMines(ws, dt) {
  const W = ws.scene.worldW || WORLD_W;
  for (let i = ws.mines.length - 1; i >= 0; i--) {
    const m = ws.mines[i];
    if (!m.alive) {
      ws._cleanupMine(m);
      ws.mines.splice(i, 1);
      continue;
    }

    if (m.body) {
      m.body.x = Math.max(20, Math.min(W - 20, m.body.x));
      m.x = m.body.x;
      m.y = m.body.y;
      m.sprite.setPosition(m.x, m.y);
      m.sprite.setRotation(m.body.angle);
    } else {
      m.sprite.setPosition(m.x, m.y);
    }

    if (!m.armed) {
      m.armTimer -= dt;
      if (m.armTimer <= 0) m.armed = true;
    }

    if (m.armed && !m.triggered) {
      for (const s of ws.scene.characters) {
        if (!s.alive) continue;
        if (Math.hypot(s.centerX - m.x, s.centerY - m.y) < 42) {
          m.triggered = true;
          sfx.playBeep(880);
          break;
        }
      }
    }

    m.indicator.clear();
    if (m.triggered) {
      m.triggerFuse -= dt;
      m.blinkAcc += dt;
      if (m.blinkAcc > 0.22) {
        m.blinkAcc = 0;
        sfx.playBeep(1040);
      }
      if (Math.floor(m.triggerFuse * 12) % 2 === 0) {
        m.indicator.fillStyle(0xe85a47, 1);
        m.indicator.fillCircle(m.x, m.y - 9, 4.5);
      }
      if (m.triggerFuse <= 0) {
        ws.scene.createExplosion(m.x, m.y, {
          damage: m.weapon.damage,
          blastRadius: m.weapon.blastRadius,
          craterRadius: m.weapon.craterRadius,
          knockback: m.weapon.knockback,
          upwardBias: m.weapon.upwardBoost || 290,
          hitSource: {
            attackerTeamId: m.owner?.teamId || null,
            attackerCharacterId: m.owner?.id || null,
            weaponId: m.weapon.id,
            weaponKind: 'mine',
            bounces: false,
            windFactor: 0,
          },
        });
        ws._cleanupMine(m);
        ws.mines.splice(i, 1);
      }
    } else if (m.armed) {
      if (Math.floor(performance.now() / 550) % 2 === 0) {
        m.indicator.fillStyle(0xd95d4b, 0.9);
        m.indicator.fillCircle(m.x, m.y - 8, 3);
      }
    }
  }
}


export function cleanupMine(ws, m) {
  if (m?.entityId) ws.ecs.destroyEntity(m.entityId);
  if (m.body && ws.scene.physicsWorld) {
    ws.scene.physicsWorld.removeBody(m.body);
    m.body = null;
  }
  if (m.sprite) m.sprite.destroy();
  if (m.indicator) m.indicator.destroy();
}

