import * as THREE from 'three';
import { ALL_RACE_ITEM_IDS, pickWeightedItemForRank, RACE_ITEMS } from './raceConstants';
import {
  createHexShieldMaterial,
  createItemBoxMaterial,
  createOilSlickMaterial,
} from './shaders/trackFxShader';
import { RaceTrackSpline } from './trackSpline';
import { RaceCarEntity, RaceItemId } from './raceTypes';

export interface RaceItemCallbacks {
  onItemPickup: (car: RaceCarEntity) => void;
  onItemLocked: (car: RaceCarEntity, item: RaceItemId) => void;
  onItemUsed: (car: RaceCarEntity, item: RaceItemId) => void;
  onCarHitByItem: (victim: RaceCarEntity, attacker: RaceCarEntity | null, item: RaceItemId, blocked: boolean) => void;
  onExplosionFx: (x: number, y: number, z: number, color: string, scale: number) => void;
  onBanner: (text: string, color: string) => void;
}

interface ItemBoxInstance {
  mesh: THREE.Group;
  t: number;
  lateral: number;
  pos: THREE.Vector3;
  respawnTimer: number;
  phase: number;
}

interface OilMineInstance {
  mesh: THREE.Mesh;
  x: number;
  y: number;
  z: number;
  ownerId: string;
  armTimer: number;
  life: number;
}

interface HomingProjectile {
  kind: 'rocket' | 'apex_strike';
  mesh: THREE.Group;
  owner: RaceCarEntity;
  target: RaceCarEntity | null;
  splineT: number;
  lateral: number;
  x: number;
  y: number;
  z: number;
  speed: number;
  life: number;
}

interface LightningBoltFx {
  mesh: THREE.Mesh;
  life: number;
  maxLife: number;
}

export class RaceItemSystem {
  readonly group = new THREE.Group();
  private boxes: ItemBoxInstance[] = [];
  private mines: OilMineInstance[] = [];
  private projectiles: HomingProjectile[] = [];
  private bolts: LightningBoltFx[] = [];

  private boxMat: THREE.ShaderMaterial;
  private shieldMat: THREE.ShaderMaterial;
  private oilMat: THREE.ShaderMaterial;
  private coreMat: THREE.MeshBasicMaterial;

  constructor(private track: RaceTrackSpline) {
    this.boxMat = createItemBoxMaterial();
    this.shieldMat = createHexShieldMaterial();
    this.oilMat = createOilSlickMaterial();
    this.coreMat = new THREE.MeshBasicMaterial({ color: '#ffc977', toneMapped: false });

    this.spawnItemBoxes();
  }

  private spawnItemBoxes() {
    const cubeGeo = new THREE.BoxGeometry(2.4, 2.4, 2.4);
    const coreGeo = new THREE.OctahedronGeometry(0.62, 0);
    const lanes = [-0.62, -0.21, 0.21, 0.62];

    for (const rowT of this.track.itemBoxRowsT) {
      const s = this.track.getSampleAtT(rowT);
      lanes.forEach((laneRatio, idx) => {
        const lateral = laneRatio * s.halfWidth;
        const pos = this.track.getWorldPoint(rowT, lateral);
        pos.y += 1.95;

        const g = new THREE.Group();
        const outer = new THREE.Mesh(cubeGeo, this.boxMat);
        const inner = new THREE.Mesh(coreGeo, this.coreMat);
        g.add(outer, inner);
        g.position.copy(pos);
        this.group.add(g);

        this.boxes.push({
          mesh: g,
          t: rowT,
          lateral,
          pos,
          respawnTimer: 0,
          phase: rowT * 18 + idx * 0.9,
        });
      });
    }
  }

  /**
   * Attach visual shield sphere & star rainbow halo onto each car rig.
   */
  attachCarVisuals(car: RaceCarEntity) {
    const shieldSphere = new THREE.Mesh(new THREE.SphereGeometry(2.85, 18, 14), this.shieldMat);
    shieldSphere.position.y = 1.1;
    shieldSphere.visible = false;
    car.rig.root.add(shieldSphere);
    car.shieldMesh = shieldSphere;

    const starHalo = new THREE.Group();
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(2.6, 0.16, 8, 24),
      new THREE.MeshBasicMaterial({ color: '#fde047' })
    );
    ring.rotation.x = Math.PI / 2;
    starHalo.add(ring);

    const orbGeo = new THREE.OctahedronGeometry(0.45, 0);
    const orbCols = ['#ff3b5c', '#ffbe0b', '#00f5d4', '#38bdf8', '#c084fc'];
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      const orb = new THREE.Mesh(orbGeo, new THREE.MeshBasicMaterial({ color: orbCols[i] }));
      orb.position.set(Math.cos(a) * 2.6, 0.2, Math.sin(a) * 2.6);
      starHalo.add(orb);
    }
    starHalo.position.y = 1.25;
    starHalo.visible = false;
    car.rig.root.add(starHalo);
    car.starHalo = starHalo;
  }

  getActiveMines(): { x: number; z: number }[] {
    return this.mines;
  }

  update(
    cars: RaceCarEntity[],
    dt: number,
    elapsed: number,
    raceStarted: boolean,
    cb: RaceItemCallbacks
  ) {
    this.boxMat.uniforms.uTime.value = elapsed;
    this.shieldMat.uniforms.uTime.value = elapsed;
    this.oilMat.uniforms.uTime.value = elapsed;

    // 1. Update Item Boxes & Pickups
    for (const box of this.boxes) {
      if (box.respawnTimer > 0) {
        box.respawnTimer = Math.max(0, box.respawnTimer - dt);
        box.mesh.visible = box.respawnTimer <= 0;
        continue;
      }

      box.mesh.rotation.y = elapsed * 1.8 + box.phase;
      box.mesh.rotation.x = Math.sin(elapsed * 1.4 + box.phase) * 0.35;
      box.mesh.position.y = box.pos.y + Math.sin(elapsed * 2.6 + box.phase) * 0.35;

      if (!raceStarted) continue;

      for (const car of cars) {
        const dx = car.x - box.pos.x;
        const dy = car.y + 1.0 - box.pos.y;
        const dz = car.z - box.pos.z;
        if (dx * dx + dz * dz < 11.5 && Math.abs(dy) < 3.6) {
          box.respawnTimer = 4.0;
          box.mesh.visible = false;
          cb.onExplosionFx(box.pos.x, box.pos.y, box.pos.z, '#ffcf8a', 0.8);

          if (!car.heldItem && car.rouletteTimer <= 0) {
            car.rouletteTimer = 1.15;
            car.rouletteDisplay = ALL_RACE_ITEM_IDS[Math.floor(Math.random() * ALL_RACE_ITEM_IDS.length)];
            cb.onItemPickup(car);
          }
          break;
        }
      }
    }

    // 2. Update Car Roulettes, Visual Buffs & Item Usage
    for (const car of cars) {
      if (car.shieldMesh) {
        car.shieldMesh.visible = car.shieldTimer > 0;
        if (car.shieldTimer > 0) {
          car.shieldMesh.rotation.y = elapsed * 1.6;
        }
      }
      if (car.starHalo) {
        car.starHalo.visible = car.starTimer > 0;
        if (car.starTimer > 0) {
          car.starHalo.rotation.y = elapsed * 5.2;
          car.starHalo.position.y = 1.2 + Math.sin(elapsed * 9) * 0.25;
        }
      }

      if (car.rouletteTimer > 0) {
        car.rouletteTimer -= dt;
        const idx = Math.floor(elapsed * 16) % ALL_RACE_ITEM_IDS.length;
        car.rouletteDisplay = ALL_RACE_ITEM_IDS[idx];
        if (car.rouletteTimer <= 0) {
          car.rouletteTimer = 0;
          const won = pickWeightedItemForRank(car.rank);
          car.heldItem = won;
          car.heldCharges = RACE_ITEMS[won].charges;
          car.rouletteDisplay = won;
          cb.onItemLocked(car, won);
        }
      }

      // Consume queued item use
      if (raceStarted && (car.input.useItem || car.itemUseQueued)) {
        car.itemUseQueued = false;
        if (car.heldItem && car.rouletteTimer <= 0) {
          this.activateItem(car, cars, cb);
        }
      }
    }

    // 3. Update Oil Mines
    for (let i = this.mines.length - 1; i >= 0; i--) {
      const m = this.mines[i];
      m.life -= dt;
      if (m.armTimer > 0) m.armTimer -= dt;

      let triggered = false;
      for (const car of cars) {
        if (m.armTimer > 0 && car.id === m.ownerId) continue;
        if (car.airborne) continue;
        const dx = car.x - m.x;
        const dz = car.z - m.z;
        if (dx * dx + dz * dz < 11.5 && Math.abs(car.y - m.y) < 3.0) {
          this.applyHit(car, null, 'oil_mine', cb);
          triggered = true;
          break;
        }
      }

      if (triggered || m.life <= 0) {
        this.group.remove(m.mesh);
        this.mines.splice(i, 1);
      }
    }

    // 4. Update Homing Rockets & Apex Strikes
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      p.life -= dt;

      // Advance along spline
      p.splineT = (p.splineT + (p.speed * dt) / this.track.totalLength) % 1;

      // Refresh target for Apex Strike (always hunts current #1)
      if (p.kind === 'apex_strike') {
        const leader = cars.find((c) => c.rank === 1 && c.id !== p.owner.id);
        if (leader) p.target = leader;
      }

      if (p.target) {
        // Steer lateral offset smoothly toward target
        const tDiff = ((p.target.splineT - p.splineT + 1) % 1);
        if (tDiff < 0.14 || tDiff > 0.96) {
          p.lateral = THREE.MathUtils.lerp(p.lateral, p.target.lateralOffset, dt * 6.5);
          p.target.lockedByWarning = 0.45;
        }
      }

      const wp = this.track.getWorldPoint(p.splineT, p.lateral);
      p.x = wp.x;
      p.y = wp.y + (p.kind === 'apex_strike' ? 2.4 : 1.35);
      p.z = wp.z;

      const s = this.track.getSampleAtT(p.splineT);
      p.mesh.position.set(p.x, p.y, p.z);
      p.mesh.rotation.y = Math.atan2(s.tangent.x, s.tangent.z);
      p.mesh.rotation.z += dt * 7;

      // Check collision with mines (oil mine intercepts incoming rocket!)
      let exploded = false;
      if (p.kind === 'rocket') {
        for (let mIdx = this.mines.length - 1; mIdx >= 0; mIdx--) {
          const m = this.mines[mIdx];
          if (Math.hypot(p.x - m.x, p.z - m.z) < 3.6) {
            cb.onExplosionFx(p.x, p.y, p.z, '#a855f7', 1.1);
            this.group.remove(m.mesh);
            this.mines.splice(mIdx, 1);
            exploded = true;
            break;
          }
        }
      }

      // Check collision with cars
      if (!exploded) {
        for (const car of cars) {
          if (car.id === p.owner.id) continue;
          if (p.kind === 'apex_strike' && p.target && car.id !== p.target.id) continue;
          const dist = Math.hypot(car.x - p.x, car.z - p.z);
          if (dist < (p.kind === 'apex_strike' ? 5.2 : 3.8)) {
            if (p.kind === 'apex_strike') {
              // Area blast around Top 1!
              cb.onExplosionFx(p.x, p.y, p.z, '#38bdf8', 2.4);
              for (const near of cars) {
                if (Math.hypot(near.x - p.x, near.z - p.z) < 12.5) {
                  this.applyHit(near, p.owner, 'apex_strike', cb);
                }
              }
            } else {
              cb.onExplosionFx(p.x, p.y, p.z, '#ff3b5c', 1.45);
              this.applyHit(car, p.owner, 'rocket', cb);
            }
            exploded = true;
            break;
          }
        }
      }

      if (exploded || p.life <= 0) {
        this.group.remove(p.mesh);
        this.projectiles.splice(i, 1);
      }
    }

    // 5. Update EMP Lightning Bolts
    for (let i = this.bolts.length - 1; i >= 0; i--) {
      const b = this.bolts[i];
      b.life -= dt;
      const mat = b.mesh.material as THREE.MeshBasicMaterial;
      mat.opacity = Math.max(0, b.life / b.maxLife);
      if (b.life <= 0) {
        this.group.remove(b.mesh);
        b.mesh.geometry.dispose();
        mat.dispose();
        this.bolts.splice(i, 1);
      }
    }
  }

  private activateItem(car: RaceCarEntity, allCars: RaceCarEntity[], cb: RaceItemCallbacks) {
    const item = car.heldItem;
    if (!item) return;

    car.heldCharges -= 1;
    if (car.heldCharges <= 0) {
      car.heldItem = null;
      car.heldCharges = 0;
    }

    cb.onItemUsed(car, item);

    switch (item) {
      case 'turbo':
      case 'triple_turbo': {
        car.boostTimer = Math.max(car.boostTimer, 1.85);
        car.boostPower = Math.max(car.boostPower, 0.56);
        cb.onExplosionFx(car.x, car.y + 0.8, car.z, '#ff9f1c', 0.9);
        break;
      }
      case 'shield': {
        car.shieldTimer = 6.5;
        break;
      }
      case 'star': {
        car.starTimer = 6.5;
        car.shrinkTimer = 0;
        car.spinTimer = 0;
        if (car.isPlayer) cb.onBanner('Siêu Sao Vô Địch!', '#ffe39a');
        break;
      }
      case 'oil_mine': {
        const backX = car.x - Math.sin(car.yaw) * 4.2;
        const backZ = car.z - Math.cos(car.yaw) * 4.2;
        const mesh = new THREE.Mesh(new THREE.PlaneGeometry(5.2, 5.2), this.oilMat);
        mesh.rotation.x = -Math.PI / 2;
        mesh.position.set(backX, car.y + 0.14, backZ);
        this.group.add(mesh);
        this.mines.push({
          mesh,
          x: backX,
          y: car.y,
          z: backZ,
          ownerId: car.id,
          armTimer: 0.9,
          life: 28,
        });
        break;
      }
      case 'rocket': {
        // Pick nearest rival ahead in rank
        const ahead = allCars
          .filter((c) => c.id !== car.id && c.totalProgress > car.totalProgress - 0.02)
          .sort((a, b) => a.totalProgress - b.totalProgress);
        const target = ahead[0] ?? allCars.find((c) => c.id !== car.id) ?? null;
        this.spawnProjectile('rocket', car, target);
        break;
      }
      case 'apex_strike': {
        const leader = allCars.find((c) => c.rank === 1 && c.id !== car.id) ?? null;
        this.spawnProjectile('apex_strike', car, leader);
        cb.onBanner(`${car.name} phóng Apex Strike vào xe dẫn đầu!`, '#38bdf8');
        break;
      }
      case 'emp': {
        cb.onBanner(`${car.name} gọi bão sét EMP!`, '#38bdf8');
        for (const victim of allCars) {
          if (victim.id === car.id) continue;
          if (victim.rank < car.rank) {
            // Spawn dramatic sky-to-car lightning beam
            const boltMesh = new THREE.Mesh(
              new THREE.CylinderGeometry(0.45, 1.4, 55, 8),
              new THREE.MeshBasicMaterial({
                color: '#7dd3fc',
                transparent: true,
                opacity: 0.95,
                blending: THREE.AdditiveBlending,
              })
            );
            boltMesh.position.set(victim.x, victim.y + 27.5, victim.z);
            this.group.add(boltMesh);
            this.bolts.push({ mesh: boltMesh, life: 0.55, maxLife: 0.55 });
            cb.onExplosionFx(victim.x, victim.y + 1.2, victim.z, '#38bdf8', 1.5);
            this.applyHit(victim, car, 'emp', cb);
          }
        }
        break;
      }
    }
  }

  private spawnProjectile(kind: 'rocket' | 'apex_strike', owner: RaceCarEntity, target: RaceCarEntity | null) {
    const g = new THREE.Group();
    const isApex = kind === 'apex_strike';

    const body = new THREE.Mesh(
      isApex ? new THREE.SphereGeometry(1.15, 12, 12) : new THREE.ConeGeometry(0.65, 2.8, 8),
      new THREE.MeshStandardMaterial({
        color: isApex ? '#0ea5e9' : '#ff3b5c',
        emissive: isApex ? '#38bdf8' : '#ff3b5c',
        emissiveIntensity: 1.25,
        roughness: 0.25,
      })
    );
    if (!isApex) body.rotation.x = Math.PI / 2;
    g.add(body);

    if (isApex) {
      const wing = new THREE.Mesh(
        new THREE.BoxGeometry(3.4, 0.22, 1.1),
        new THREE.MeshBasicMaterial({ color: '#ffffff' })
      );
      g.add(wing);
    }

    g.position.set(owner.x, owner.y + 1.4, owner.z);
    this.group.add(g);

    this.projectiles.push({
      kind,
      mesh: g,
      owner,
      target,
      splineT: (owner.splineT + 0.004) % 1,
      lateral: owner.lateralOffset,
      x: owner.x,
      y: owner.y + 1.4,
      z: owner.z,
      speed: isApex ? 112 : 94,
      life: isApex ? 14 : 7.5,
    });
  }

  private applyHit(
    victim: RaceCarEntity,
    attacker: RaceCarEntity | null,
    item: RaceItemId,
    cb: RaceItemCallbacks
  ) {
    if (victim.starTimer > 0 || victim.invulnTimer > 0) {
      cb.onCarHitByItem(victim, attacker, item, true);
      return;
    }
    if (victim.shieldTimer > 0) {
      victim.shieldTimer = 0;
      victim.invulnTimer = 1.0;
      cb.onExplosionFx(victim.x, victim.y + 1.2, victim.z, '#00f5d4', 1.3);
      cb.onCarHitByItem(victim, attacker, item, true);
      return;
    }

    victim.hitFlashTimer = 0.3;
    victim.invulnTimer = 1.25;
    if (item === 'emp') {
      victim.shrinkTimer = 3.8;
      victim.spinTimer = 0.65;
      victim.speed *= 0.62;
    } else if (item === 'apex_strike') {
      victim.spinTimer = 1.65;
      victim.speed *= 0.42;
      victim.airborne = true;
      victim.vy = 11.5;
    } else {
      victim.spinTimer = 1.25;
      victim.speed *= 0.55;
    }
    cb.onCarHitByItem(victim, attacker, item, false);
  }

  reset() {
    for (const b of this.boxes) {
      b.respawnTimer = 0;
      b.mesh.visible = true;
    }
    for (const m of this.mines) this.group.remove(m.mesh);
    this.mines = [];
    for (const p of this.projectiles) this.group.remove(p.mesh);
    this.projectiles = [];
    for (const b of this.bolts) this.group.remove(b.mesh);
    this.bolts = [];
  }

  dispose() {
    this.reset();
    this.boxMat.dispose();
    this.shieldMat.dispose();
    this.oilMat.dispose();
    this.coreMat.dispose();
  }
}
