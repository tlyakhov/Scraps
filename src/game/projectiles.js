import { WORLD_W, WATER_Y, GRAVITY, SCRAP_RADIUS } from './constants.js';
import { sfx } from '../audio/sfx.js';

const WEAPON_TEX_MAP = {
  rocket: 'proj_rocket',
  grenade: 'proj_grenade',
  yuzu_cluster: 'proj_yuzu',
  yuzu_wedge: 'proj_yuzu_wedge',
  hot_spring: 'proj_geyser',
  melon_mortar: 'proj_melon',
  acacia_dart: 'proj_dart',
  acorn: 'proj_acorn',
  boomerang_bone: 'proj_bone',
  zoomie_pup: 'proj_zoomie',
  squeaky_mine: 'proj_mine',
  yarn_bomb: 'proj_yarn',
  triple_claw: 'proj_claw',
  catnip_napalm: 'proj_napalm',
  ember: 'proj_ember',
  // New species weapon projectiles
  coconut_cluster: 'proj_coconut',
  bananarang: 'proj_banana',
  moss_boulder: 'proj_boulder',
  canopy_mortar: 'proj_melon',
  moss_mine: 'proj_mine',
  stampede_runner: 'proj_zoomie',
  shell_ricochet: 'proj_boulder',
  burrow_mortar: 'proj_boulder',
  scute_fan: 'proj_claw',
  ember_lantern: 'proj_napalm',
  acorn_sniper: 'proj_dart',
  leaf_boomerang: 'proj_banana',
  honeycomb_cluster: 'proj_honeycomb',
  timber_geyser: 'proj_geyser',
  pinecone_mortar: 'proj_coconut',
};

export class WeaponSystem {
  constructor(scene) {
    this.scene = scene;
    this.projectiles = [];
    this.mines = [];
    this.airplanes = [];
  }

  hasActiveProjectiles() {
    return (
      this.projectiles.length > 0 ||
      this.airplanes.length > 0 ||
      this.mines.some((m) => m.triggered)
    );
  }

  getFocusObject() {
    if (this.projectiles.length > 0) return this.projectiles[0];
    if (this.airplanes.length > 0) return this.airplanes[0];
    return null;
  }

  fireWeapon(scrap, powerRatio = 0.7, targetPoint = null) {
    const weapon = scrap.getSelectedWeapon();
    if (!weapon || weapon.ammo <= 0) return { fired: false };

    const angle = scrap.getWorldAimAngle();
    const spawnX = scrap.centerX + Math.cos(angle) * 24;
    const spawnY = scrap.centerY + Math.sin(angle) * 24;

    scrap.playShootAnim();

    if (weapon.kind === 'melee') {
      this._executeMeleeSlam(scrap, weapon, angle);
      scrap.consumeSelectedAmmo();
      return { fired: true, allowRetreat: true };
    }

    if (weapon.kind === 'airstrike') {
      const tx = targetPoint ? targetPoint.x : scrap.x + scrap.facing * 260;
      this._launchAirstrike(scrap, weapon, tx);
      scrap.consumeSelectedAmmo();
      return { fired: true, allowRetreat: true };
    }

    if (weapon.kind === 'mine') {
      this._dropMine(scrap, weapon);
      scrap.consumeSelectedAmmo();
      return { fired: true, allowRetreat: true };
    }

    if (weapon.kind === 'walker') {
      this._spawnWalker(scrap, weapon);
      scrap.consumeSelectedAmmo();
      return { fired: true, allowRetreat: false };
    }

    if (weapon.kind === 'spread') {
      const spreadAngles = [-0.14, 0, 0.14];
      sfx.playLaunch(1.35);
      for (const offset of spreadAngles) {
        const a = angle + offset;
        this._spawnProjectile({
          owner: scrap,
          weaponId: weapon.id,
          statWeaponId: weapon.id,
          kind: 'projectile',
          x: spawnX,
          y: spawnY,
          vx: Math.cos(a) * weapon.maxSpeed,
          vy: Math.sin(a) * weapon.maxSpeed,
          windFactor: weapon.windFactor,
          gravityFactor: weapon.gravityFactor,
          damage: weapon.damage,
          blastRadius: weapon.blastRadius,
          craterRadius: weapon.craterRadius,
          knockback: weapon.knockback,
          upwardBoost: weapon.upwardBoost,
          bounces: false,
          orientToVelocity: true,
        });
      }
      scrap.consumeSelectedAmmo();
      return { fired: true, allowRetreat: true };
    }

    if (weapon.kind === 'dart') {
      sfx.playLaunch(1.65);
      this._spawnProjectile({
        owner: scrap,
        weaponId: weapon.id,
        statWeaponId: weapon.id,
        kind: 'projectile',
        x: spawnX,
        y: spawnY,
        vx: Math.cos(angle) * weapon.maxSpeed,
        vy: Math.sin(angle) * weapon.maxSpeed,
        windFactor: weapon.windFactor,
        gravityFactor: weapon.gravityFactor,
        damage: weapon.damage,
        blastRadius: weapon.blastRadius,
        craterRadius: weapon.craterRadius,
        knockback: weapon.knockback,
        upwardBoost: weapon.upwardBoost,
        bounces: false,
        orientToVelocity: true,
      });
      return { fired: true, isMultiShot: true, allowRetreat: true };
    }

    const speed =
      weapon.minSpeed +
      (weapon.maxSpeed - weapon.minSpeed) * Math.max(0.08, Math.min(1, powerRatio));
    sfx.playLaunch(weapon.craterRadius >= 60 ? 0.72 : 1.0);

    this._spawnProjectile({
      owner: scrap,
      weaponId: weapon.id,
      statWeaponId: weapon.id,
      kind: weapon.kind,
      x: spawnX,
      y: spawnY,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      windFactor: weapon.windFactor ?? 0,
      gravityFactor: weapon.gravityFactor ?? 1,
      damage: weapon.damage,
      blastRadius: weapon.blastRadius,
      craterRadius: weapon.craterRadius,
      knockback: weapon.knockback,
      upwardBoost: weapon.upwardBoost,
      bounces: !!weapon.bounces,
      restitution: weapon.restitution ?? 0.55,
      fuse: weapon.fuse ?? null,
      clusterCount: weapon.clusterCount ?? 0,
      emberCount: weapon.emberCount ?? 0,
      orientToVelocity: weapon.id === 'rocket',
      spinSpeed: weapon.kind === 'boomerang' ? 14 : weapon.bounces ? 6 : 4,
      boomerangAccel:
        weapon.kind === 'boomerang'
          ? -Math.sign(Math.cos(angle) || scrap.facing) * 390
          : 0,
    });

    scrap.consumeSelectedAmmo();
    return { fired: true, allowRetreat: true };
  }

  triggerActiveWalker() {
    for (const p of this.projectiles) {
      if (p.kind === 'walker' && p.age > 0.25) {
        this._detonateProjectile(p);
        return true;
      }
    }
    return false;
  }

  _executeMeleeSlam(scrap, weapon, angle) {
    sfx.playWhack();
    const reach = weapon.range;
    const hitX = scrap.centerX + Math.cos(angle) * 32;
    const hitY = scrap.centerY + Math.sin(angle) * 26;

    const g = this.scene.add.graphics().setDepth(48);
    g.lineStyle(9, 0xf7f1e3, 0.9);
    g.beginPath();
    g.arc(scrap.centerX, scrap.centerY, 38, angle - 0.85, angle + 0.85);
    g.strokePath();
    g.lineStyle(4, 0xe7ba5e, 0.95);
    g.beginPath();
    g.arc(scrap.centerX, scrap.centerY, 42, angle - 0.7, angle + 0.7);
    g.strokePath();
    this.scene.tweens.add({
      targets: g,
      alpha: 0,
      duration: 240,
      onComplete: () => g.destroy(),
    });

    const dmgScale =
      scrap.teamId === 'teamA'
        ? this.scene.rules?.teamADamageScale ?? 1.0
        : this.scene.rules?.teamBDamageScale ?? 1.0;
    const kbScale = this.scene.rules?.knockbackScale ?? 1.0;

    let hitAny = false;
    for (const target of this.scene.scraps) {
      if (!target.alive || target === scrap) continue;
      const dist = Math.hypot(target.centerX - hitX, target.centerY - hitY);
      if (dist <= reach) {
        hitAny = true;
        const knockDirX = Math.cos(angle);
        const knockDirY = Math.min(-0.55, Math.sin(angle) - 0.42);
        const len = Math.hypot(knockDirX, knockDirY) || 1;
        const scaledDmg = Math.max(1, Math.round(weapon.damage * dmgScale));
        target.applyDamage(
          scaledDmg,
          (knockDirX / len) * weapon.knockback * kbScale,
          ((knockDirY / len) * weapon.knockback - (weapon.upwardBoost || 180) * 0.45) * kbScale,
          { attackerTeamId: scrap.teamId, weaponId: weapon.id }
        );
        if (target.teamId !== scrap.teamId) {
          this.scene.recordTeamDamage(scrap.teamId, scaledDmg);
        }
        this.scene.spawnPaperConfetti(target.centerX, target.centerY, 18, [
          '#E7BA5E',
          '#F7F1E3',
          '#D65A47',
        ]);
      }
    }
    if (hitAny) {
      this.scene.cameras.main.shake(150, 0.005);
    }
  }

  _launchAirstrike(scrap, weapon, targetX) {
    const W = this.scene.worldW || WORLD_W;
    const dir = targetX >= scrap.x ? 1 : -1;
    const startX = dir === 1 ? -90 : W + 90;
    const y = 92;
    const speed = 560 * dir;
    const sprite = this.scene.add
      .image(startX, y, 'proj_airplane')
      .setScale(0.95)
      .setFlipX(dir < 0)
      .setDepth(46);

    sfx.playLaunch(0.85);

    const spacing = 46;
    const dropXs = [];
    const half = (weapon.bombCount - 1) / 2;
    for (let i = 0; i < weapon.bombCount; i++) {
      dropXs.push(targetX + (i - half) * spacing * dir);
    }

    this.airplanes.push({
      owner: scrap,
      weapon,
      sprite,
      x: startX,
      y,
      vx: speed,
      dir,
      dropXs,
      nextDropIdx: 0,
    });
  }

  _dropMine(scrap, weapon) {
    sfx.playBounce(0.9);
    const mx = scrap.x + scrap.facing * 20;
    const my = scrap.y - 6;
    const sprite = this.scene.add.image(mx, my, 'proj_mine').setScale(0.7).setDepth(28);
    const indicator = this.scene.add.graphics().setDepth(29);

    this.mines.push({
      owner: scrap,
      weapon,
      sprite,
      indicator,
      x: mx,
      y: my,
      vx: scrap.facing * 45,
      vy: -60,
      armTimer: 1.8,
      armed: false,
      triggered: false,
      triggerFuse: 1.25,
      blinkAcc: 0,
      grounded: false,
    });
  }

  _spawnWalker(scrap, weapon) {
    sfx.playLaunch(1.25);
    const sprite = this.scene.add
      .image(scrap.x + scrap.facing * 18, scrap.y - 12, 'proj_zoomie')
      .setScale(0.82)
      .setFlipX(scrap.facing < 0)
      .setDepth(38);

    const fuseText = this.scene.add
      .text(scrap.x, scrap.y - 32, `${Math.ceil(weapon.fuse)}`, {
        fontFamily: '"Trebuchet MS", sans-serif',
        fontSize: '12px',
        fontStyle: 'bold',
        color: '#3A2A20',
        backgroundColor: '#F7F1E3',
        padding: { x: 4, y: 1 },
      })
      .setOrigin(0.5)
      .setDepth(45);

    this.projectiles.push({
      owner: scrap,
      weaponId: weapon.id,
      statWeaponId: weapon.id,
      kind: 'walker',
      sprite,
      fuseText,
      x: scrap.x + scrap.facing * 18,
      y: scrap.y - 12,
      vx: scrap.facing * 155,
      vy: -130,
      dir: scrap.facing,
      fuse: weapon.fuse,
      age: 0,
      damage: weapon.damage,
      blastRadius: weapon.blastRadius,
      craterRadius: weapon.craterRadius,
      knockback: weapon.knockback,
      upwardBoost: weapon.upwardBoost,
      hopTimer: 0.25,
      alive: true,
    });
  }

  _spawnProjectile(cfg) {
    const tex = WEAPON_TEX_MAP[cfg.weaponId] || 'proj_rocket';
    const sprite = this.scene.add
      .image(cfg.x, cfg.y, tex)
      .setScale(cfg.weaponId === 'ember' ? 0.85 : 0.76)
      .setDepth(38);

    let fuseText = null;
    if (cfg.fuse !== null && cfg.fuse !== undefined) {
      fuseText = this.scene.add
        .text(cfg.x, cfg.y - 20, `${Math.ceil(cfg.fuse)}`, {
          fontFamily: '"Trebuchet MS", sans-serif',
          fontSize: '11px',
          fontStyle: 'bold',
          color: '#3A2A20',
          backgroundColor: '#F7F1E3',
          padding: { x: 3, y: 1 },
        })
        .setOrigin(0.5)
        .setDepth(45);
    }

    const p = {
      ...cfg,
      sprite,
      fuseText,
      age: 0,
      trailTimer: 0,
      alive: true,
    };
    this.projectiles.push(p);
    return p;
  }

  update(dt, terrain, wind) {
    for (let i = this.airplanes.length - 1; i >= 0; i--) {
      const plane = this.airplanes[i];
      plane.x += plane.vx * dt;
      plane.sprite.setPosition(plane.x, plane.y + Math.sin(plane.x * 0.02) * 3);

      while (
        plane.nextDropIdx < plane.dropXs.length &&
        ((plane.dir === 1 && plane.x >= plane.dropXs[plane.nextDropIdx]) ||
          (plane.dir === -1 && plane.x <= plane.dropXs[plane.nextDropIdx]))
      ) {
        plane.nextDropIdx++;
        sfx.playLaunch(1.3);
        this._spawnProjectile({
          owner: plane.owner,
          weaponId: 'acorn',
          statWeaponId: plane.weapon.id,
          kind: 'projectile',
          x: plane.x,
          y: plane.y + 14,
          vx: plane.vx * 0.22,
          vy: 75,
          windFactor: 0.2,
          gravityFactor: 0.95,
          damage: plane.weapon.damage,
          blastRadius: plane.weapon.blastRadius,
          craterRadius: plane.weapon.craterRadius,
          knockback: plane.weapon.knockback,
          upwardBoost: plane.weapon.upwardBoost,
          bounces: false,
          spinSpeed: 5,
        });
      }

      const W = this.scene.worldW || WORLD_W;
      if (plane.x < -160 || plane.x > W + 160) {
        plane.sprite.destroy();
        this.airplanes.splice(i, 1);
      }
    }

    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      if (!p.alive) {
        this._cleanupProjectile(p);
        this.projectiles.splice(i, 1);
        continue;
      }

      p.age += dt;
      if (p.kind === 'walker') {
        this._updateWalker(p, dt, terrain);
      } else {
        this._updateBallisticProjectile(p, dt, terrain, wind);
      }

      if (!p.alive) {
        this._cleanupProjectile(p);
        this.projectiles.splice(i, 1);
      }
    }

    this._updateMines(dt, terrain);
  }

  _updateWalker(p, dt, terrain) {
    p.fuse -= dt;
    if (p.fuseText) {
      p.fuseText.setText(`${Math.max(1, Math.ceil(p.fuse))}`);
      p.fuseText.setPosition(p.x, p.y - 24);
    }

    const W = this.scene.worldW || WORLD_W;
    const wy = this.scene.waterY || WATER_Y;
    const grav = this.scene.gravity ?? GRAVITY;

    p.vy += grav * dt;
    const nx = p.x + p.vx * dt;
    const ny = p.y + p.vy * dt;

    if (nx < 24 || nx > W - 24 || terrain.isSolid(nx + p.dir * 10, p.y - 6)) {
      p.dir *= -1;
      p.vx = p.dir * 155;
      p.sprite.setFlipX(p.dir < 0);
      sfx.playBounce(0.6);
    } else {
      p.x = nx;
    }

    if (p.vy >= 0 && terrain.isSolid(p.x, ny + 8)) {
      let gy = ny + 8;
      while (gy > 20 && terrain.isSolid(p.x, gy - 1)) gy--;
      p.y = gy - 8;
      p.vy = -205;
      p.vx = p.dir * 162;
      sfx.playBounce(0.5);
    } else {
      p.y = ny;
    }

    p.sprite.setPosition(p.x, p.y);
    p.sprite.setRotation(Math.sin(p.age * 16) * 0.18);

    if (p.y > wy + 12) {
      sfx.playSplash();
      this.scene.spawnWaterSplash(p.x, wy);
      p.alive = false;
      return;
    }

    if (p.age > 0.35) {
      for (const s of this.scene.scraps) {
        if (!s.alive || (s === p.owner && p.age < 1.0)) continue;
        if (Math.hypot(s.centerX - p.x, s.centerY - p.y) < SCRAP_RADIUS + 11) {
          this._detonateProjectile(p);
          return;
        }
      }
    }

    if (p.fuse <= 0) {
      this._detonateProjectile(p);
    }
  }

  _updateBallisticProjectile(p, dt, terrain, wind) {
    if (p.fuse !== null && p.fuse !== undefined) {
      p.fuse -= dt;
      if (p.fuseText) {
        p.fuseText.setText(`${Math.max(1, Math.ceil(p.fuse))}`);
        p.fuseText.setPosition(p.x, p.y - 20);
      }
      if (p.fuse <= 0) {
        this._detonateProjectile(p);
        return;
      }
    }

    const W = this.scene.worldW || WORLD_W;
    const wy = this.scene.waterY || WATER_Y;
    const grav = this.scene.gravity ?? GRAVITY;

    p.vx += wind * (p.windFactor || 0) * dt;
    if (p.boomerangAccel) p.vx += p.boomerangAccel * dt;
    p.vy += grav * (p.gravityFactor ?? 1) * dt;

    const speed = Math.hypot(p.vx, p.vy);
    const steps = Math.max(1, Math.ceil((speed * dt) / 4));
    const subDt = dt / steps;

    for (let s = 0; s < steps; s++) {
      const nx = p.x + p.vx * subDt;
      const ny = p.y + p.vy * subDt;

      if (nx < -260 || nx > W + 260 || ny > wy + 20) {
        if (ny > wy + 8 && nx > 0 && nx < W) {
          sfx.playSplash();
          this.scene.spawnWaterSplash(nx, wy);
        }
        p.alive = false;
        return;
      }

      for (const sc of this.scene.scraps) {
        if (!sc.alive) continue;
        if (sc === p.owner && p.age < 0.16) continue;
        const dist = Math.hypot(sc.centerX - nx, sc.centerY - ny);
        if (dist < SCRAP_RADIUS + 5) {
          if (p.bounces) {
            const dx = (nx - sc.centerX) / (dist || 1);
            const dy = (ny - sc.centerY) / (dist || 1);
            const dot = p.vx * dx + p.vy * dy;
            if (dot < 0) {
              p.vx = (p.vx - 2 * dot * dx) * 0.5;
              p.vy = (p.vy - 2 * dot * dy) * 0.5;
              sfx.playBounce(0.6);
            }
          } else {
            p.x = nx;
            p.y = ny;
            this._detonateProjectile(p);
            return;
          }
        }
      }

      if (ny > 0 && terrain.isSolid(nx, ny)) {
        if (p.bounces) {
          const n = terrain.getSurfaceNormal(nx, ny);
          const surfBiome = terrain.getBiomeDefAt ? terrain.getBiomeDefAt(nx, ny) : null;
          const bounceMult = surfBiome?.bounceMult ?? 1.0;
          const dot = p.vx * n.x + p.vy * n.y;
          if (dot < 0) {
            const rest = Math.min(0.92, (p.restitution ?? 0.55) * bounceMult);
            p.vx = (p.vx - 2 * dot * n.x) * rest;
            p.vy = (p.vy - 2 * dot * n.y) * rest;
            p.vx *= surfBiome && surfBiome.friction < 0.4 ? 0.96 : 0.88;
            if (Math.hypot(p.vx, p.vy) > 45) {
              sfx.playBounce(Math.min(1, Math.hypot(p.vx, p.vy) / 280));
            }
          }
          p.x += n.x * 2.5;
          p.y += n.y * 2.5;
          break;
        } else {
          p.x = nx;
          p.y = ny;
          this._detonateProjectile(p);
          return;
        }
      } else {
        p.x = nx;
        p.y = ny;
      }
    }

    p.sprite.setPosition(p.x, p.y);
    if (p.orientToVelocity) {
      p.sprite.setRotation(Math.atan2(p.vy, p.vx));
    } else if (p.spinSpeed) {
      p.sprite.rotation += p.spinSpeed * dt * (p.vx >= 0 ? 1 : -1);
    }

    p.trailTimer += dt;
    if (p.trailTimer > (p.weaponId === 'ember' ? 0.09 : 0.045)) {
      p.trailTimer = 0;
      this.scene.spawnSmokePuff(
        p.x,
        p.y,
        p.weaponId === 'ember' ? 0.25 : 0.34,
        p.weaponId === 'ember' ? 0xf29f4b : 0xf7f1e3
      );
    }
  }

  _detonateProjectile(p) {
    if (!p.alive) return;
    p.alive = false;

    const hitSource = {
      attackerTeamId: p.owner?.teamId || null,
      weaponId: p.statWeaponId || p.weaponId,
    };

    if (p.kind === 'cluster') {
      this.scene.createExplosion(p.x, p.y, {
        damage: p.damage,
        blastRadius: p.blastRadius,
        craterRadius: p.craterRadius,
        knockback: p.knockback,
        upwardBias: p.upwardBoost || 220,
        confettiColors: ['#F2B23B', '#FBE69B', '#689C5B'],
        hitSource,
      });
      const count = p.clusterCount || 5;
      for (let i = 0; i < count; i++) {
        const spread = -Math.PI * 0.82 + (i / (count - 1)) * (Math.PI * 0.64);
        const spd = 240 + Math.random() * 140;
        this._spawnProjectile({
          owner: p.owner,
          weaponId: 'yuzu_wedge',
          statWeaponId: p.statWeaponId || p.weaponId,
          kind: 'projectile',
          x: p.x,
          y: p.y - 6,
          vx: Math.cos(spread) * spd,
          vy: Math.sin(spread) * spd - 65,
          windFactor: 0.25,
          gravityFactor: 1.0,
          damage: 24,
          blastRadius: 34,
          craterRadius: 28,
          knockback: 340,
          upwardBoost: 190,
          bounces: false,
          spinSpeed: 10,
        });
      }
      return;
    }

    if (p.kind === 'napalm') {
      sfx.playExplosion(0.75);
      this.scene.spawnPaperConfetti(p.x, p.y, 16, ['#E78A47', '#FCE49A', '#D65A47']);
      const count = p.emberCount || 11;
      for (let i = 0; i < count; i++) {
        const a = -Math.PI * 0.9 + (i / (count - 1)) * Math.PI * 0.8 + (Math.random() - 0.5) * 0.14;
        const spd = 120 + Math.random() * 210;
        this._spawnProjectile({
          owner: p.owner,
          weaponId: 'ember',
          statWeaponId: p.statWeaponId || p.weaponId,
          kind: 'projectile',
          x: p.x,
          y: p.y - 5,
          vx: Math.cos(a) * spd,
          vy: Math.sin(a) * spd - 50,
          windFactor: 0.7,
          gravityFactor: 0.9,
          damage: p.damage,
          blastRadius: p.blastRadius,
          craterRadius: p.craterRadius,
          knockback: p.knockback,
          upwardBoost: p.upwardBoost,
          bounces: true,
          restitution: 0.42,
          fuse: 1.2 + Math.random() * 1.1,
          spinSpeed: 9,
        });
      }
      return;
    }

    if (p.kind === 'geyser') {
      this.scene.createExplosion(p.x, p.y, {
        damage: p.damage,
        blastRadius: p.blastRadius,
        craterRadius: p.craterRadius,
        knockback: p.knockback,
        upwardBias: p.upwardBoost || 410,
        confettiColors: ['#76B5C5', '#F7F1E3', '#A8D0E2'],
        hitSource,
      });
      for (let k = 0; k < 8; k++) {
        this.scene.spawnSmokePuff(
          p.x + (Math.random() - 0.5) * 28,
          p.y - k * 14,
          0.55 + Math.random() * 0.3,
          0xe6f4f7
        );
      }
      return;
    }

    this.scene.createExplosion(p.x, p.y, {
      damage: p.damage,
      blastRadius: p.blastRadius,
      craterRadius: p.craterRadius,
      knockback: p.knockback,
      upwardBias: p.upwardBoost || 235,
      hitSource,
    });
  }

  _updateMines(dt, terrain) {
    const W = this.scene.worldW || WORLD_W;
    const wy = this.scene.waterY || WATER_Y;
    const grav = this.scene.gravity ?? GRAVITY;
    for (let i = this.mines.length - 1; i >= 0; i--) {
      const m = this.mines[i];

      if (!m.grounded || !terrain.isSolid(m.x, m.y + 4)) {
        m.grounded = false;
        m.vy += grav * dt;
        const nx = m.x + m.vx * dt;
        const ny = m.y + m.vy * dt;
        if (ny >= wy + 8) {
          sfx.playSplash();
          this.scene.spawnWaterSplash(m.x, wy);
          m.sprite.destroy();
          m.indicator.destroy();
          this.mines.splice(i, 1);
          continue;
        }
        if (m.vy >= 0 && terrain.isSolid(nx, ny + 4)) {
          let gy = ny + 4;
          while (gy > 20 && terrain.isSolid(nx, gy - 1)) gy--;
          m.x = nx;
          m.y = gy - 4;
          m.vx = 0;
          m.vy = 0;
          m.grounded = true;
        } else {
          m.x = Math.max(20, Math.min(W - 20, nx));
          m.y = ny;
        }
      }

      m.sprite.setPosition(m.x, m.y);

      if (!m.armed) {
        m.armTimer -= dt;
        if (m.armTimer <= 0) m.armed = true;
      }

      if (m.armed && !m.triggered) {
        for (const s of this.scene.scraps) {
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
          this.scene.createExplosion(m.x, m.y, {
            damage: m.weapon.damage,
            blastRadius: m.weapon.blastRadius,
            craterRadius: m.weapon.craterRadius,
            knockback: m.weapon.knockback,
            upwardBias: m.weapon.upwardBoost || 290,
            hitSource: {
              attackerTeamId: m.owner?.teamId || null,
              weaponId: m.weapon.id,
            },
          });
          m.sprite.destroy();
          m.indicator.destroy();
          this.mines.splice(i, 1);
        }
      } else if (m.armed) {
        if (Math.floor(performance.now() / 550) % 2 === 0) {
          m.indicator.fillStyle(0xd95d4b, 0.9);
          m.indicator.fillCircle(m.x, m.y - 8, 3);
        }
      }
    }
  }

  _cleanupProjectile(p) {
    if (p.sprite) p.sprite.destroy();
    if (p.fuseText) p.fuseText.destroy();
  }

  destroy() {
    for (const p of this.projectiles) this._cleanupProjectile(p);
    for (const m of this.mines) {
      m.sprite.destroy();
      m.indicator.destroy();
    }
    for (const a of this.airplanes) a.sprite.destroy();
    this.projectiles = [];
    this.mines = [];
    this.airplanes = [];
  }
}
