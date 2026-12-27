import * as THREE from 'three';
import { ARENA, PHYSICS } from '../config/constants';
import { CarEntity } from './types';

export interface Projectile {
  kind: 'bullet' | 'missile' | 'mortar' | 'mine' | 'bomb';
  ownerId: string;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  damage: number;
  radius: number;
  bouncesLeft: number;
  aoeRadius: number;
  life: number;
  mesh: THREE.Mesh;
  warningMesh?: THREE.Mesh;
}

interface LaserBeam {
  mesh: THREE.Mesh;
  life: number;
  maxLife: number;
}

interface LaserCharge {
  ownerId: string;
  lockedYaw: number;
  range: number;
  damage: number;
  timeLeft: number;
  sightMesh: THREE.Mesh;
}

export interface WeaponCallbacks {
  onDamage: (victim: CarEntity, attackerId: string, dmg: number, knockX: number, knockZ: number) => void;
  onExplosion: (x: number, y: number, z: number, color: string, scale: number) => void;
  onSound: (kind: 'shoot_bullet' | 'shoot_laser' | 'shoot_mortar' | 'explosion' | 'saw') => void;
}

export class WeaponSystem {
  private projectiles: Projectile[] = [];
  private beams: LaserBeam[] = [];
  private laserCharges: LaserCharge[] = [];
  private group = new THREE.Group();
  private shotCounters = new Map<string, number>();

  private bulletGeo = new THREE.CapsuleGeometry(0.24, 1.35, 6, 10);
  private missileGeo = new THREE.ConeGeometry(0.38, 1.25, 8);
  private mortarGeo = new THREE.SphereGeometry(0.65, 12, 12);
  private mineGeo = new THREE.CylinderGeometry(0.58, 0.65, 0.3, 12);
  private bombGeo = new THREE.SphereGeometry(0.75, 12, 12);

  constructor(scene: THREE.Scene) {
    this.bulletGeo.rotateX(Math.PI / 2);
    this.missileGeo.rotateX(Math.PI / 2);
    scene.add(this.group);
  }

  clear() {
    for (const p of this.projectiles) {
      this.group.remove(p.mesh);
      if (p.warningMesh) this.group.remove(p.warningMesh);
    }
    for (const b of this.beams) {
      this.group.remove(b.mesh);
    }
    for (const lc of this.laserCharges) {
      this.group.remove(lc.sightMesh);
    }
    this.projectiles = [];
    this.beams = [];
    this.laserCharges = [];
    this.shotCounters.clear();
  }

  spawnBombDrop(ownerId: string, targetX: number, targetZ: number) {
    const warn = new THREE.Mesh(
      new THREE.RingGeometry(0.4, 3.2, 24),
      new THREE.MeshBasicMaterial({ color: '#ff3b5c', transparent: true, opacity: 0.55, side: THREE.DoubleSide })
    );
    warn.rotation.x = -Math.PI / 2;
    warn.position.set(targetX, 0.06, targetZ);
    this.group.add(warn);

    const mesh = new THREE.Mesh(
      this.bombGeo,
      new THREE.MeshStandardMaterial({ color: '#1e293b', emissive: '#ff3b5c', emissiveIntensity: 1.4 })
    );
    mesh.position.set(targetX, 22, targetZ);
    this.group.add(mesh);

    this.projectiles.push({
      kind: 'bomb',
      ownerId,
      x: targetX,
      y: 22,
      z: targetZ,
      vx: 0,
      vy: -24,
      vz: 0,
      damage: 34,
      radius: 0.65,
      bouncesLeft: 0,
      aoeRadius: 4.2,
      life: 2.5,
      mesh,
      warningMesh: warn,
    });
  }

  private findNearestTarget(car: CarEntity, cars: CarEntity[], range: number): CarEntity | null {
    let best: CarEntity | null = null;
    let bestDist = range;
    for (const other of cars) {
      if (other.id === car.id || !other.alive) continue;
      const d = Math.hypot(other.x - car.x, other.z - car.z);
      if (d < bestDist) {
        bestDist = d;
        best = other;
      }
    }
    return best;
  }

  update(dt: number, cars: CarEntity[], cb: WeaponCallbacks) {
    for (const car of cars) {
      if (!car.alive) continue;

      if (car.fireCooldown > 0) car.fireCooldown = Math.max(0, car.fireCooldown - dt);
      if (car.mineCooldown > 0) car.mineCooldown = Math.max(0, car.mineCooldown - dt);
      if (car.sawTickCooldown > 0) car.sawTickCooldown = Math.max(0, car.sawTickCooldown - dt);
      if (car.dashCooldown > 0) car.dashCooldown = Math.max(0, car.dashCooldown - dt);

      // Update aimYaw (manual cursor if provided, else auto-aim nearest enemy)
      const target = this.findNearestTarget(car, cars, car.spec.weaponRange);
      if (car.input.aimWorldX !== undefined && car.input.aimWorldZ !== undefined) {
        car.aimYaw = Math.atan2(car.input.aimWorldX - car.x, car.input.aimWorldZ - car.z);
      } else if (target) {
        car.aimYaw = Math.atan2(target.x - car.x, target.z - car.z);
      } else {
        car.aimYaw = car.yaw;
      }

      const dmgMult = 1 + (car.weaponLevel - 1) * 0.18;

      // Monster Truck: Continuous Sawblade Ring + Lv3 Magnetic Pull
      if (car.spec.id === 'monster') {
        const sawRadius = car.spec.weaponRange * (car.weaponLevel >= 2 ? 1.28 : 1.0);
        if (car.weaponLevel >= 3) {
          for (const other of cars) {
            if (other.id === car.id || !other.alive) continue;
            const dx = car.x - other.x;
            const dz = car.z - other.z;
            const d = Math.hypot(dx, dz);
            if (d < sawRadius + 5.5 && d > 2.2) {
              other.vx += (dx / d) * 18 * dt;
              other.vz += (dz / d) * 18 * dt;
            }
          }
        }
        if (car.sawTickCooldown <= 0) {
          let hitAny = false;
          for (const other of cars) {
            if (other.id === car.id || !other.alive || other.y > 1.8) continue;
            const dx = other.x - car.x;
            const dz = other.z - car.z;
            const d = Math.hypot(dx, dz);
            if (d < sawRadius) {
              const nx = d > 0.01 ? dx / d : 1;
              const nz = d > 0.01 ? dz / d : 0;
              cb.onDamage(other, car.id, car.spec.weaponDamage * dmgMult, nx * 8, nz * 8);
              hitAny = true;
            }
          }
          if (hitAny) {
            car.sawTickCooldown = car.spec.weaponCooldown;
            cb.onSound('saw');
          }
        }
        continue;
      }

      // RC Racer Lv2: Drop mini mines while drifting/turning fast
      if (
        car.spec.id === 'rc' &&
        car.weaponLevel >= 2 &&
        Math.abs(car.steerVisual) > 0.45 &&
        car.mineCooldown <= 0 &&
        car.y < 0.3
      ) {
        car.mineCooldown = 0.65;
        const mineMesh = new THREE.Mesh(
          this.mineGeo,
          new THREE.MeshStandardMaterial({ color: '#ff3b5c', emissive: '#ff3b5c', emissiveIntensity: 1.5 })
        );
        mineMesh.position.set(car.x, 0.14, car.z);
        this.group.add(mineMesh);
        this.projectiles.push({
          kind: 'mine',
          ownerId: car.id,
          x: car.x,
          y: 0.14,
          z: car.z,
          vx: 0,
          vy: 0,
          vz: 0,
          damage: 18 * dmgMult,
          radius: 1.1,
          bouncesLeft: 0,
          aoeRadius: 2.6,
          life: 6.5,
          mesh: mineMesh,
        });
      }

      // Firing Ranged Weapons
      const shouldFire = car.input.fire && (car.input.aimWorldX !== undefined || target !== null);
      if (shouldFire && car.fireCooldown <= 0 && car.stunTimer <= 0) {
        car.fireCooldown = car.spec.weaponCooldown;
        const dirX = Math.sin(car.aimYaw);
        const dirZ = Math.cos(car.aimYaw);

        if (car.spec.id === 'buggy') {
          const count = (this.shotCounters.get(car.id) ?? 0) + 1;
          this.shotCounters.set(car.id, count);

          // Bold, bright, readable glowing plasma tracer bolt
          const bulletMat = new THREE.MeshStandardMaterial({
            color: '#fffbeb',
            emissive: '#ff9f1c',
            emissiveIntensity: 2.4,
            roughness: 0.1,
          });
          const mesh = new THREE.Mesh(this.bulletGeo, bulletMat);
          mesh.position.set(car.x + dirX * 2.1, car.y + 1.55, car.z + dirZ * 2.1);
          mesh.rotation.y = car.aimYaw;
          this.group.add(mesh);

          // Muzzle flash
          cb.onExplosion(mesh.position.x, mesh.position.y, mesh.position.z, '#ffe066', 1.5);

          this.projectiles.push({
            kind: 'bullet',
            ownerId: car.id,
            x: mesh.position.x,
            y: mesh.position.y,
            z: mesh.position.z,
            vx: dirX * 29,
            vy: 0,
            vz: dirZ * 29,
            damage: car.spec.weaponDamage * dmgMult,
            radius: 0.6,
            bouncesLeft: car.weaponLevel >= 2 ? 1 : 0,
            aoeRadius: 0,
            life: 1.6,
            mesh,
          });
          cb.onSound('shoot_bullet');

          // Lv3: Homing mini-missile every 4th shot
          if (car.weaponLevel >= 3 && count % 4 === 0) {
            const mMesh = new THREE.Mesh(
              this.missileGeo,
              new THREE.MeshStandardMaterial({
                color: '#ffffff',
                emissive: '#ff2a55',
                emissiveIntensity: 2.2,
              })
            );
            mMesh.position.set(car.x, car.y + 2.0, car.z);
            mMesh.rotation.y = car.aimYaw;
            this.group.add(mMesh);
            this.projectiles.push({
              kind: 'missile',
              ownerId: car.id,
              x: car.x,
              y: car.y + 2.0,
              z: car.z,
              vx: dirX * 21,
              vy: 0,
              vz: dirZ * 21,
              damage: 18 * dmgMult,
              radius: 0.72,
              bouncesLeft: 0,
              aoeRadius: 2.8,
              life: 2.8,
              mesh: mMesh,
            });
          }
        } else if (car.spec.id === 'tank') {
          // Lobbed Fiery Mortar Shell with ground landing warning ring!
          const distToTarget = target
            ? Math.min(car.spec.weaponRange, Math.hypot(target.x - car.x, target.z - car.z))
            : 20;
          const flightTime = 1.05;
          const hSpeed = distToTarget / flightTime;
          const vy = (0.5 * PHYSICS.GRAVITY * flightTime * flightTime - 1.8) / flightTime;

          const landX = car.x + dirX * distToTarget;
          const landZ = car.z + dirZ * distToTarget;
          const warn = new THREE.Mesh(
            new THREE.RingGeometry(0.5, 4.2, 24),
            new THREE.MeshBasicMaterial({
              color: '#ff3b5c',
              transparent: true,
              opacity: 0.45,
              side: THREE.DoubleSide,
              depthWrite: false,
            })
          );
          warn.rotation.x = -Math.PI / 2;
          warn.position.set(landX, 0.06, landZ);
          this.group.add(warn);

          const mesh = new THREE.Mesh(
            this.mortarGeo,
            new THREE.MeshStandardMaterial({
              color: '#fff3b0',
              emissive: '#ff5400',
              emissiveIntensity: 2.4,
            })
          );
          mesh.position.set(car.x + dirX * 2.1, car.y + 2.2, car.z + dirZ * 2.1);
          this.group.add(mesh);

          cb.onExplosion(mesh.position.x, mesh.position.y, mesh.position.z, '#ff9f1c', 2.2);

          this.projectiles.push({
            kind: 'mortar',
            ownerId: car.id,
            x: mesh.position.x,
            y: mesh.position.y,
            z: mesh.position.z,
            vx: dirX * hSpeed,
            vy,
            vz: dirZ * hSpeed,
            damage: car.spec.weaponDamage * dmgMult,
            radius: 0.75,
            bouncesLeft: 0,
            aoeRadius: 4.8,
            life: 2.5,
            mesh,
            warningMesh: warn,
          });
          cb.onSound('shoot_mortar');
        } else if (car.spec.id === 'rc') {
          // Balanced Railgun: Lock angle + 0.36s visible targeting laser sight before firing
          // so moving/drifting opponents can dodge instead of eating unavoidable instant hits!
          const spread = car.isPlayer ? 0.035 : 0.09;
          const lockedYaw = car.aimYaw + (Math.random() - 0.5) * spread * 2;
          const range = car.spec.weaponRange;
          const lDirX = Math.sin(lockedYaw);
          const lDirZ = Math.cos(lockedYaw);

          const sightGeo = new THREE.CylinderGeometry(0.06, 0.06, range, 6);
          sightGeo.rotateX(Math.PI / 2);
          const sightMat = new THREE.MeshBasicMaterial({
            color: '#ff3b5c',
            transparent: true,
            opacity: 0.65,
          });
          const sightMesh = new THREE.Mesh(sightGeo, sightMat);
          sightMesh.position.set(
            car.x + lDirX * (range * 0.5),
            car.y + 1.35,
            car.z + lDirZ * (range * 0.5)
          );
          sightMesh.rotation.y = lockedYaw;
          this.group.add(sightMesh);

          this.laserCharges.push({
            ownerId: car.id,
            lockedYaw,
            range,
            damage: car.spec.weaponDamage * dmgMult,
            timeLeft: 0.36,
            sightMesh,
          });
        }
      }
    }

    // Update Pending Railgun Laser Charges (fire along locked angle after telegraph)
    for (let i = this.laserCharges.length - 1; i >= 0; i--) {
      const lc = this.laserCharges[i];
      lc.timeLeft -= dt;
      const owner = cars.find((c) => c.id === lc.ownerId);

      if (!owner || !owner.alive || owner.stunTimer > 0) {
        this.group.remove(lc.sightMesh);
        lc.sightMesh.geometry.dispose();
        (lc.sightMesh.material as THREE.Material).dispose();
        this.laserCharges.splice(i, 1);
        continue;
      }

      const lDirX = Math.sin(lc.lockedYaw);
      const lDirZ = Math.cos(lc.lockedYaw);
      lc.sightMesh.position.set(
        owner.x + lDirX * (lc.range * 0.5),
        owner.y + 1.35,
        owner.z + lDirZ * (lc.range * 0.5)
      );

      if (lc.timeLeft <= 0) {
        // Remove sightline and fire actual Railgun beam along the locked direction
        this.group.remove(lc.sightMesh);
        lc.sightMesh.geometry.dispose();
        (lc.sightMesh.material as THREE.Material).dispose();
        this.laserCharges.splice(i, 1);

        let hitDist = lc.range;
        let hitCar: CarEntity | null = null;

        for (const other of cars) {
          if (other.id === owner.id || !other.alive || other.y > 1.8) continue;
          const ox = other.x - owner.x;
          const oz = other.z - owner.z;
          const proj = ox * lDirX + oz * lDirZ;
          if (proj > 0 && proj < hitDist) {
            const perpSq = ox * ox + oz * oz - proj * proj;
            const hitR = other.spec.radius * (other.giantTimer > 0 ? 1.5 : 1) + 0.15;
            if (perpSq <= hitR * hitR) {
              hitDist = proj;
              hitCar = other;
            }
          }
        }

        if (hitCar) {
          cb.onDamage(hitCar, owner.id, lc.damage, lDirX * 7, lDirZ * 7);
          cb.onExplosion(hitCar.x, hitCar.y + 1.1, hitCar.z, '#00f5d4', 2.8);
        }

        const beamGeo = new THREE.CylinderGeometry(0.26, 0.26, hitDist, 8);
        beamGeo.rotateX(Math.PI / 2);
        const beamMat = new THREE.MeshStandardMaterial({
          color: '#ffffff',
          emissive: '#00f5d4',
          emissiveIntensity: 2.6,
          transparent: true,
          opacity: 0.96,
        });
        const beamMesh = new THREE.Mesh(beamGeo, beamMat);
        beamMesh.position.set(
          owner.x + lDirX * (hitDist * 0.5),
          owner.y + 1.4,
          owner.z + lDirZ * (hitDist * 0.5)
        );
        beamMesh.rotation.y = lc.lockedYaw;
        this.group.add(beamMesh);
        this.beams.push({ mesh: beamMesh, life: 0.25, maxLife: 0.25 });
        cb.onSound('shoot_laser');
      }
    }

    // Update Laser Beams
    for (let i = this.beams.length - 1; i >= 0; i--) {
      const b = this.beams[i];
      b.life -= dt;
      if (b.life <= 0) {
        this.group.remove(b.mesh);
        b.mesh.geometry.dispose();
        (b.mesh.material as THREE.Material).dispose();
        this.beams.splice(i, 1);
      } else {
        (b.mesh.material as THREE.MeshBasicMaterial).opacity = b.life / b.maxLife;
      }
    }

    // Update Projectiles
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      p.life -= dt;

      // Homing missile steer
      if (p.kind === 'missile') {
        let nearest: CarEntity | null = null;
        let bestD = 26;
        for (const c of cars) {
          if (c.id === p.ownerId || !c.alive) continue;
          const d = Math.hypot(c.x - p.x, c.z - p.z);
          if (d < bestD) {
            bestD = d;
            nearest = c;
          }
        }
        if (nearest) {
          const desiredX = (nearest.x - p.x) / bestD;
          const desiredZ = (nearest.z - p.z) / bestD;
          p.vx = THREE.MathUtils.lerp(p.vx, desiredX * 32, dt * 6);
          p.vz = THREE.MathUtils.lerp(p.vz, desiredZ * 32, dt * 6);
          p.mesh.rotation.y = Math.atan2(p.vx, p.vz);
        }
      }

      if (p.kind === 'mortar') {
        p.vy -= PHYSICS.GRAVITY * dt;
      }

      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      p.mesh.position.set(p.x, p.y, p.z);

      let remove = p.life <= 0;

      // Wall bounce for bullets
      if (p.kind === 'bullet') {
        if (Math.abs(p.x) > ARENA.HALF_W - 0.5) {
          if (p.bouncesLeft > 0) {
            p.vx = -p.vx;
            p.x = Math.sign(p.x) * (ARENA.HALF_W - 0.6);
            p.bouncesLeft--;
          } else {
            remove = true;
          }
        }
        if (Math.abs(p.z) > ARENA.HALF_D - 0.5) {
          if (p.bouncesLeft > 0) {
            p.vz = -p.vz;
            p.z = Math.sign(p.z) * (ARENA.HALF_D - 0.6);
            p.bouncesLeft--;
          } else {
            remove = true;
          }
        }
      }

      // Ground impact for Mortar & Bomb
      if ((p.kind === 'mortar' || p.kind === 'bomb') && p.y <= 0.25) {
        cb.onExplosion(p.x, 0.2, p.z, p.kind === 'bomb' ? '#ff3b5c' : '#ff9f1c', p.aoeRadius * 1.4);
        cb.onSound('explosion');
        for (const c of cars) {
          if (!c.alive || c.id === p.ownerId) continue;
          const dx = c.x - p.x;
          const dz = c.z - p.z;
          const d = Math.hypot(dx, dz);
          if (d < p.aoeRadius + c.spec.radius) {
            const nx = d > 0.01 ? dx / d : 0;
            const nz = d > 0.01 ? dz / d : 1;
            cb.onDamage(c, p.ownerId, p.damage, nx * 16, nz * 16);
          }
        }
        remove = true;
      }

      // Direct hit check (bullets, missiles, mines)
      if (!remove && (p.kind === 'bullet' || p.kind === 'missile' || p.kind === 'mine')) {
        for (const c of cars) {
          if (!c.alive || c.id === p.ownerId) continue;
          if (p.kind === 'mine' && c.y > 0.9) continue;
          const hitR = c.spec.radius * (c.giantTimer > 0 ? 1.5 : 1) + p.radius;
          const dx = c.x - p.x;
          const dz = c.z - p.z;
          if (dx * dx + dz * dz < hitR * hitR) {
            // Reflect shield check!
            if (c.reflectTimer > 0 && p.kind === 'bullet') {
              p.ownerId = c.id;
              p.vx = -p.vx;
              p.vz = -p.vz;
              p.life = 1.0;
              break;
            }
            const d = Math.hypot(dx, dz) || 1;
            cb.onDamage(c, p.ownerId, p.damage, (dx / d) * 7, (dz / d) * 7);
            if (p.kind === 'mine' || p.kind === 'missile') {
              cb.onExplosion(p.x, p.y, p.z, '#ff595e', 4.5);
              cb.onSound('explosion');
            }
            remove = true;
            break;
          }
        }
      }

      if (remove) {
        this.group.remove(p.mesh);
        (p.mesh.material as THREE.Material).dispose();
        if (p.warningMesh) {
          this.group.remove(p.warningMesh);
          (p.warningMesh.material as THREE.Material).dispose();
        }
        this.projectiles.splice(i, 1);
      }
    }
  }
}
