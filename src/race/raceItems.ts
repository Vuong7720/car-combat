import * as THREE from 'three';
import { ALL_RACE_ITEM_IDS, pickWeightedItemForRank, RACE_ITEMS } from './raceConstants';
import {
  createHexShieldMaterial,
  createItemBoxMaterial,
  createOilSlickMaterial,
} from './shaders/trackFxShader';
import { applyHitEffect, RaceWorldState } from './raceNet';
import { RaceTrackSpline } from './trackSpline';
import { RaceCarEntity, RaceItemId } from './raceTypes';

export interface RaceItemCallbacks {
  onItemPickup: (car: RaceCarEntity) => void;
  onItemLocked: (car: RaceCarEntity, item: RaceItemId) => void;
  onItemUsed: (car: RaceCarEntity, item: RaceItemId) => void;
  onCarHitByItem: (victim: RaceCarEntity, attacker: RaceCarEntity | null, item: RaceItemId, blocked: boolean) => void;
  onExplosionFx: (x: number, y: number, z: number, color: string, scale: number) => void;
  onLightningFx: (victim: RaceCarEntity) => void;
  onProjectileTrail: (x: number, y: number, z: number, cold: boolean) => void;
  onBanner: (text: string, color: string) => void;
}

interface ItemBoxInstance {
  mesh: THREE.Group;
  t: number;
  lateral: number;
  pos: THREE.Vector3;
  respawnTimer: number;
  /** Client only: hidden here while the host confirms the pickup. */
  claimed: number;
  phase: number;
}

interface OilMineInstance {
  id: number;
  mesh: THREE.Mesh;
  x: number;
  y: number;
  z: number;
  ownerId: string;
  armTimer: number;
  life: number;
}

interface HomingProjectile {
  id: number;
  kind: 'rocket' | 'apex_strike';
  mesh: THREE.Group;
  owner: RaceCarEntity | null;
  target: RaceCarEntity | null;
  splineT: number;
  lateral: number;
  x: number;
  y: number;
  z: number;
  speed: number;
  life: number;
}

export function applyTurbo(car: RaceCarEntity) {
  car.boostTimer = Math.max(car.boostTimer, 1.85);
  car.boostPower = Math.max(car.boostPower, 0.56);
}

export class RaceItemSystem {
  readonly group = new THREE.Group();
  private boxes: ItemBoxInstance[] = [];
  private nextId = 1;
  private cb: RaceItemCallbacks | null = null;
  private mines: OilMineInstance[] = [];
  private projectiles: HomingProjectile[] = [];
  private parts: {
    hull: THREE.BufferGeometry;
    nose: THREE.BufferGeometry;
    fins: THREE.BufferGeometry[];
    hullMat: THREE.Material;
    rocketMat: THREE.Material;
    apexMat: THREE.Material;
  } | null = null;

  private boxMat: THREE.ShaderMaterial;
  private shieldMat: THREE.ShaderMaterial;
  private oilMat: THREE.ShaderMaterial;
  private coreMat: THREE.MeshBasicMaterial;
  private oilGeo = new THREE.PlaneGeometry(5.2, 5.2);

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
          claimed: 0,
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
    const orbCols = ['#ff6250', '#ffbe0b', '#8fe0ea', '#8cc4ff', '#c084fc'];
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

  /** Everything that moves on its own, whoever is in charge of the rules. */
  private animate(cars: RaceCarEntity[], elapsed: number) {
    this.boxMat.uniforms.uTime.value = elapsed;
    this.shieldMat.uniforms.uTime.value = elapsed;
    this.oilMat.uniforms.uTime.value = elapsed;

    for (const box of this.boxes) {
      box.mesh.rotation.y = elapsed * 1.8 + box.phase;
      box.mesh.rotation.x = Math.sin(elapsed * 1.4 + box.phase) * 0.35;
      box.mesh.position.y = box.pos.y + Math.sin(elapsed * 2.6 + box.phase) * 0.35;
    }
    for (const car of cars) {
      if (car.rouletteTimer > 0) car.rouletteDisplay = ALL_RACE_ITEM_IDS[Math.floor(elapsed * 16) % ALL_RACE_ITEM_IDS.length];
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
    }
  }

  private touches(car: RaceCarEntity, box: ItemBoxInstance) {
    const dx = car.x - box.pos.x;
    const dz = car.z - box.pos.z;
    return dx * dx + dz * dz < 11.5 && Math.abs(car.y + 1 - box.pos.y) < 3.6;
  }

  private takeBox(box: ItemBoxInstance, car: RaceCarEntity, cb: RaceItemCallbacks) {
    if (box.respawnTimer <= 0) {
      box.respawnTimer = 4.0;
      box.mesh.visible = false;
      cb.onExplosionFx(box.pos.x, box.pos.y, box.pos.z, '#ffcf8a', 0.8);
    }
    if (!car.heldItem && car.rouletteTimer <= 0) {
      car.rouletteTimer = 1.15;
      cb.onItemPickup(car);
    }
  }

  /** Host: a player on another machine drove through this box. Someone may have beaten them by a blink; both get it. */
  claimBox(index: number, car: RaceCarEntity) {
    const box = this.boxes[index];
    if (box && this.cb && (box.respawnTimer <= 0 || box.respawnTimer > 3.4)) this.takeBox(box, car, this.cb);
  }

  worldState(): RaceWorldState {
    const r = (v: number) => Math.round(v * 1000) / 1000;
    return {
      boxes: this.boxes.flatMap((b, i) => (b.respawnTimer > 0 ? [i] : [])),
      mines: this.mines.map((m) => [m.id, r(m.x), r(m.y), r(m.z)]),
      shots: this.projectiles.map((p) => [p.id, p.kind === 'apex_strike' ? 1 : 0, Math.round(p.splineT * 1e5) / 1e5, r(p.lateral)]),
    };
  }

  /** Client: match what the host says is on the track. */
  applyWorldState(w: RaceWorldState, late: number) {
    const taken = new Set(w.boxes);
    this.boxes.forEach((b, i) => {
      b.respawnTimer = taken.has(i) ? 1 : 0;
      b.mesh.visible = b.respawnTimer <= 0 && b.claimed <= 0;
    });

    const mineIds = new Set(w.mines.map((m) => m[0]));
    this.mines = this.mines.filter((m) => mineIds.has(m.id) || (this.group.remove(m.mesh), false));
    for (const [id, x, y, z] of w.mines) {
      if (!this.mines.some((m) => m.id === id)) this.layMine(id, x, y, z, '');
    }

    const shotIds = new Set(w.shots.map((s) => s[0]));
    this.projectiles = this.projectiles.filter((p) => shotIds.has(p.id) || (this.group.remove(p.mesh), false));
    for (const [id, apex, t, lateral] of w.shots) {
      let p = this.projectiles.find((q) => q.id === id);
      if (!p) p = this.launch(id, apex ? 'apex_strike' : 'rocket', null, null, t, lateral);
      p.splineT = (t + (p.speed * late) / this.track.totalLength) % 1;
      p.lateral = lateral;
    }
  }

  /** Client: visuals only. Returns the boxes the local car just drove through, to be claimed from the host. */
  updateRemote(cars: RaceCarEntity[], player: RaceCarEntity, dt: number, elapsed: number, cb: RaceItemCallbacks): number[] {
    this.animate(cars, elapsed);
    for (const p of this.projectiles) this.moveProjectile(p, dt, cb);
    const claims: number[] = [];
    this.boxes.forEach((box, i) => {
      box.claimed = Math.max(0, box.claimed - dt);
      if (box.claimed <= 0 && box.respawnTimer <= 0 && this.touches(player, box)) {
        box.claimed = 0.8;
        box.mesh.visible = false;
        claims.push(i);
      }
    });
    return claims;
  }

  private moveProjectile(p: HomingProjectile, dt: number, cb: RaceItemCallbacks) {
    p.splineT = (p.splineT + (p.speed * dt) / this.track.totalLength) % 1;
    const wp = this.track.getWorldPoint(p.splineT, p.lateral);
    p.x = wp.x;
    p.y = wp.y + (p.kind === 'apex_strike' ? 2.4 : 1.35);
    p.z = wp.z;

    const s = this.track.getSampleAtT(p.splineT);
    p.mesh.position.set(p.x, p.y, p.z);
    p.mesh.rotation.y = Math.atan2(s.tangent.x, s.tangent.z);
    p.mesh.rotation.z += dt * 7;
    const tail = p.kind === 'apex_strike' ? 2 : 1.3;
    cb.onProjectileTrail(p.x - s.tangent.x * tail, p.y, p.z - s.tangent.z * tail, p.kind === 'apex_strike');
  }

  update(
    cars: RaceCarEntity[],
    dt: number,
    elapsed: number,
    raceStarted: boolean,
    cb: RaceItemCallbacks
  ) {
    this.cb = cb;
    this.animate(cars, elapsed);

    // 1. Update Item Boxes & Pickups
    for (const box of this.boxes) {
      if (box.respawnTimer > 0) {
        box.respawnTimer = Math.max(0, box.respawnTimer - dt);
        box.mesh.visible = box.respawnTimer <= 0;
        continue;
      }
      if (!raceStarted) continue;
      // Cars on other machines claim their own boxes.
      const car = cars.find((c) => !c.net && this.touches(c, box));
      if (car) this.takeBox(box, car, cb);
    }

    // 2. Update Car Roulettes & Item Usage
    for (const car of cars) {
      if (car.rouletteTimer > 0) {
        car.rouletteTimer -= dt;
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

      // Refresh target for Apex Strike (always hunts current #1)
      if (p.kind === 'apex_strike') {
        const leader = cars.find((c) => c.rank === 1 && c.id !== p.owner?.id);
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

      this.moveProjectile(p, dt, cb);

      // Check collision with mines (oil mine intercepts incoming rocket!)
      let exploded = false;
      if (p.kind === 'rocket') {
        for (let mIdx = this.mines.length - 1; mIdx >= 0; mIdx--) {
          const m = this.mines[mIdx];
          if (Math.hypot(p.x - m.x, p.z - m.z) < 3.6) {
            cb.onExplosionFx(p.x, p.y, p.z, '#ff9a3c', 1.1);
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
          if (car.id === p.owner?.id) continue;
          if (p.kind === 'apex_strike' && p.target && car.id !== p.target.id) continue;
          const dist = Math.hypot(car.x - p.x, car.z - p.z);
          if (dist < (p.kind === 'apex_strike' ? 5.2 : 3.8)) {
            if (p.kind === 'apex_strike') {
              // Area blast around Top 1!
              cb.onExplosionFx(p.x, p.y, p.z, '#8cc4ff', 2.4);
              for (const near of cars) {
                if (Math.hypot(near.x - p.x, near.z - p.z) < 12.5) {
                  this.applyHit(near, p.owner, 'apex_strike', cb);
                }
              }
            } else {
              cb.onExplosionFx(p.x, p.y, p.z, '#ff6250', 1.45);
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
        applyTurbo(car);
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
        break;
      }
      case 'oil_mine': {
        const backX = car.x - Math.sin(car.yaw) * 4.2;
        const backZ = car.z - Math.cos(car.yaw) * 4.2;
        this.layMine(this.nextId++, backX, car.y, backZ, car.id);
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
        cb.onBanner(`${car.name} phóng Apex Strike vào xe dẫn đầu!`, '#8cc4ff');
        break;
      }
      case 'emp': {
        cb.onBanner(`${car.name} gọi bão sét EMP!`, '#8cc4ff');
        for (const victim of allCars) {
          if (victim.id === car.id) continue;
          if (victim.rank < car.rank) {
            cb.onLightningFx(victim);
            this.applyHit(victim, car, 'emp', cb);
          }
        }
        break;
      }
    }
  }

  private layMine(id: number, x: number, y: number, z: number, ownerId: string) {
    const mesh = new THREE.Mesh(this.oilGeo, this.oilMat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(x, y + 0.14, z);
    this.group.add(mesh);
    this.mines.push({ id, mesh, x, y, z, ownerId, armTimer: 0.9, life: 28 });
  }

  private projectileParts() {
    if (this.parts) return this.parts;
    const hull = new THREE.CylinderGeometry(0.34, 0.34, 2.1, 12).rotateX(Math.PI / 2);
    const nose = new THREE.SphereGeometry(0.34, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 2.2, 1).rotateX(Math.PI / 2).translate(0, 0, 1.05);
    const fins = [0, Math.PI / 2].map((a) => new THREE.BoxGeometry(1.5, 0.06, 0.6).translate(0, 0, -0.75).rotateZ(a));
    this.parts = {
      hull,
      nose,
      fins,
      hullMat: new THREE.MeshStandardMaterial({ color: '#d9dcdf', roughness: 0.35, metalness: 0.6 }),
      rocketMat: new THREE.MeshStandardMaterial({ color: '#d2451e', roughness: 0.4, metalness: 0.3 }),
      apexMat: new THREE.MeshStandardMaterial({ color: '#2d6fae', emissive: '#3f8fd8', emissiveIntensity: 0.8, roughness: 0.3, metalness: 0.4 }),
    };
    return this.parts;
  }

  private spawnProjectile(kind: 'rocket' | 'apex_strike', owner: RaceCarEntity, target: RaceCarEntity | null) {
    this.launch(this.nextId++, kind, owner, target, (owner.splineT + 0.004) % 1, owner.lateralOffset);
  }

  private launch(
    id: number,
    kind: 'rocket' | 'apex_strike',
    owner: RaceCarEntity | null,
    target: RaceCarEntity | null,
    splineT: number,
    lateral: number
  ): HomingProjectile {
    const g = new THREE.Group();
    const isApex = kind === 'apex_strike';

    const parts = this.projectileParts();
    const accent = isApex ? parts.apexMat : parts.rocketMat;
    g.add(new THREE.Mesh(parts.hull, parts.hullMat), new THREE.Mesh(parts.nose, accent));
    for (const fin of parts.fins) g.add(new THREE.Mesh(fin, accent));
    if (isApex) g.scale.setScalar(1.6);

    const at = this.track.getWorldPoint(splineT, lateral);
    g.position.set(at.x, at.y + 1.4, at.z);
    this.group.add(g);

    const shot: HomingProjectile = {
      id,
      kind,
      mesh: g,
      owner,
      target,
      splineT,
      lateral,
      x: at.x,
      y: at.y + 1.4,
      z: at.z,
      speed: isApex ? 112 : 94,
      life: isApex ? 14 : 7.5,
    };
    this.projectiles.push(shot);
    return shot;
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
      cb.onExplosionFx(victim.x, victim.y + 1.2, victim.z, '#8fe0ea', 1.3);
      cb.onCarHitByItem(victim, attacker, item, true);
      return;
    }

    applyHitEffect(victim, item);
    cb.onCarHitByItem(victim, attacker, item, false);
  }

  reset() {
    for (const b of this.boxes) {
      b.respawnTimer = 0;
      b.claimed = 0;
      b.mesh.visible = true;
    }
    for (const m of this.mines) this.group.remove(m.mesh);
    this.mines = [];
    for (const p of this.projectiles) this.group.remove(p.mesh);
    this.projectiles = [];
  }

  dispose() {
    this.reset();
    this.boxMat.dispose();
    this.shieldMat.dispose();
    this.oilMat.dispose();
    this.oilGeo.dispose();
    this.coreMat.dispose();
    if (this.parts) {
      const { hull, nose, fins, hullMat, rocketMat, apexMat } = this.parts;
      for (const r of [hull, nose, ...fins, hullMat, rocketMat, apexMat]) r.dispose();
      this.parts = null;
    }
  }
}
