import * as THREE from 'three';
import { ARENA, BOUNTY, PHYSICS } from '../config/constants';
import { CarEntity } from './types';

export interface Projectile {
  kind: 'bullet' | 'missile' | 'rocket' | 'mortar' | 'mine' | 'bomb';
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
  maxLife: number;
  flightTime?: number;
  elapsed: number;
  trailTimer: number;
  mesh: THREE.Object3D;
  mats: THREE.Material[];
  warningGroup?: THREE.Group;
  warningFill?: THREE.Mesh;
  warningMats?: THREE.Material[];
}

interface LaserBeam {
  group: THREE.Group;
  geos: THREE.BufferGeometry[];
  mats: THREE.Material[];
  life: number;
  maxLife: number;
}

interface LaserCharge {
  ownerId: string;
  lockedYaw: number;
  spreadOffset: number;
  range: number;
  damage: number;
  weaponLevel: number;
  timeLeft: number;
  lockWindow: number;
  sightMesh: THREE.Mesh;
}

interface RocketSalvo {
  ownerId: string;
  remaining: number;
  interval: number;
  timer: number;
  shotIndex: number;
  damage: number;
  aoeRadius: number;
}

export interface WeaponCallbacks {
  onDamage: (victim: CarEntity, attackerId: string, dmg: number, knockX: number, knockZ: number) => void;
  onExplosion: (x: number, y: number, z: number, color: string, scale: number) => void;
  onMuzzleFlash: (x: number, y: number, z: number, yaw: number, color: string, scale: number) => void;
  onTrail: (x: number, y: number, z: number, color: string, scale: number, life: number, additive: boolean) => void;
  onSound: (kind: 'shoot_bullet' | 'shoot_laser' | 'shoot_mortar' | 'explosion' | 'saw') => void;
}

export class WeaponSystem {
  private projectiles: Projectile[] = [];
  private beams: LaserBeam[] = [];
  private laserCharges: LaserCharge[] = [];
  private rocketSalvos: RocketSalvo[] = [];
  private group = new THREE.Group();
  private shotCounters = new Map<string, number>();

  // Shared procedural geometries (60 FPS, zero external assets)
  private bulletCoreGeo = new THREE.CapsuleGeometry(0.085, 0.95, 5, 8);
  private bulletGlowGeo = new THREE.CapsuleGeometry(0.19, 1.28, 5, 8);
  private bulletTailGeo = new THREE.ConeGeometry(0.15, 1.25, 8);

  private missileBodyGeo = new THREE.CylinderGeometry(0.16, 0.18, 0.9, 8);
  private missileNoseGeo = new THREE.ConeGeometry(0.17, 0.45, 8);
  private missileThrusterGeo = new THREE.ConeGeometry(0.16, 0.85, 8);

  private mortarBodyGeo = new THREE.CylinderGeometry(0.32, 0.28, 0.85, 10);
  private mortarNoseGeo = new THREE.SphereGeometry(0.32, 10, 8);
  private mortarTailGeo = new THREE.ConeGeometry(0.28, 1.15, 8);

  private mineGeo = new THREE.CylinderGeometry(0.56, 0.64, 0.26, 12);
  private mineBeaconGeo = new THREE.SphereGeometry(0.18, 8, 8);

  private bombBodyGeo = new THREE.SphereGeometry(0.62, 12, 10);
  private bombBandGeo = new THREE.TorusGeometry(0.62, 0.08, 8, 16);

  private telegraphOuterGeo = new THREE.RingGeometry(0.92, 1.0, 32);
  private telegraphFillGeo = new THREE.CircleGeometry(1.0, 32);
  private beamPulseRingGeo = new THREE.RingGeometry(0.22, 0.42, 16);

  constructor(scene: THREE.Scene) {
    this.bulletCoreGeo.rotateX(Math.PI / 2);
    this.bulletGlowGeo.rotateX(Math.PI / 2);
    this.bulletTailGeo.rotateX(-Math.PI / 2);

    this.missileBodyGeo.rotateX(Math.PI / 2);
    this.missileNoseGeo.rotateX(Math.PI / 2);
    this.missileThrusterGeo.rotateX(-Math.PI / 2);

    this.mortarBodyGeo.rotateX(Math.PI / 2);
    this.mortarTailGeo.rotateX(-Math.PI / 2);

    this.telegraphOuterGeo.rotateX(-Math.PI / 2);
    this.telegraphFillGeo.rotateX(-Math.PI / 2);

    scene.add(this.group);
  }

  private disposeProjectile(p: Projectile) {
    this.group.remove(p.mesh);
    for (const m of p.mats) m.dispose();
    if (p.warningGroup) {
      this.group.remove(p.warningGroup);
      if (p.warningMats) {
        for (const m of p.warningMats) m.dispose();
      }
    }
  }

  clear() {
    for (const p of this.projectiles) {
      this.disposeProjectile(p);
    }
    for (const b of this.beams) {
      this.group.remove(b.group);
      for (const g of b.geos) g.dispose();
      for (const m of b.mats) m.dispose();
    }
    for (const lc of this.laserCharges) {
      this.group.remove(lc.sightMesh);
      lc.sightMesh.geometry.dispose();
      (lc.sightMesh.material as THREE.Material).dispose();
    }
    this.projectiles = [];
    this.beams = [];
    this.laserCharges = [];
    this.rocketSalvos = [];
    this.shotCounters.clear();
  }

  private spawnTankRocket(
    car: CarEntity,
    shotIndex: number,
    damage: number,
    aoeRadius: number,
    cb: WeaponCallbacks
  ) {
    const giantMult = car.giantTimer > 0 ? 1.5 : 1.0;
    // Alternate left pod (-1.0), right pod (+1.0), and center barrel (0)
    const sidePattern = [-0.95, 0.95, 0];
    const spreadPattern = [-0.055, 0.055, 0];
    const slot = shotIndex % 3;

    const launchYaw = car.aimYaw + spreadPattern[slot];
    const dirX = Math.sin(launchYaw);
    const dirZ = Math.cos(launchYaw);
    const rightX = Math.cos(car.aimYaw);
    const rightZ = -Math.sin(car.aimYaw);

    const lateral = sidePattern[slot] * giantMult;
    const muzzleX = car.x + Math.sin(car.aimYaw) * (2.0 * giantMult) + rightX * lateral;
    const muzzleY = car.y + (slot === 2 ? 2.05 : 1.92) * giantMult;
    const muzzleZ = car.z + Math.cos(car.aimYaw) * (2.0 * giantMult) + rightZ * lateral;

    // Chunky explosive rocket mesh: steel body + fiery glowing warhead + bright flame thruster
    const rGroup = new THREE.Group();
    const bodyMat = new THREE.MeshStandardMaterial({
      color: '#334155',
      roughness: 0.38,
      metalness: 0.78,
    });
    const noseMat = new THREE.MeshStandardMaterial({
      color: '#fff3b0',
      emissive: '#ff4d00',
      emissiveIntensity: 2.2,
    });
    const thrustMat = new THREE.MeshBasicMaterial({
      color: '#ffb238',
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    rGroup.add(new THREE.Mesh(this.missileBodyGeo, bodyMat));
    const nose = new THREE.Mesh(this.missileNoseGeo, noseMat);
    nose.position.z = 0.65;
    rGroup.add(nose);
    const thrust = new THREE.Mesh(this.missileThrusterGeo, thrustMat);
    thrust.position.z = -0.82;
    rGroup.add(thrust);
    rGroup.scale.setScalar(1.32);

    rGroup.position.set(muzzleX, muzzleY, muzzleZ);
    rGroup.rotation.y = launchYaw;
    this.group.add(rGroup);

    cb.onMuzzleFlash(muzzleX, muzzleY, muzzleZ, launchYaw, '#ff7b00', 1.25);

    const speed = 35;
    this.projectiles.push({
      kind: 'rocket',
      ownerId: car.id,
      x: muzzleX,
      y: muzzleY,
      z: muzzleZ,
      vx: dirX * speed,
      vy: 0,
      vz: dirZ * speed,
      damage,
      radius: 0.85,
      bouncesLeft: 0,
      aoeRadius,
      life: 1.35,
      maxLife: 1.35,
      elapsed: 0,
      trailTimer: 0,
      mesh: rGroup,
      mats: [bodyMat, noseMat, thrustMat],
    });
    cb.onSound('shoot_mortar');
  }

  /**
   * Builds a readable ground impact telegraph with a crisp outer ring + expanding countdown fill disc.
   */
  private createGroundTelegraph(x: number, z: number, radius: number, color: string) {
    const g = new THREE.Group();
    g.position.set(x, 0.06, z);

    const outerMat = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const outer = new THREE.Mesh(this.telegraphOuterGeo, outerMat);
    outer.scale.setScalar(radius);
    g.add(outer);

    const fillMat = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.24,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const fill = new THREE.Mesh(this.telegraphFillGeo, fillMat);
    fill.position.y = 0.005;
    fill.scale.setScalar(0.1);
    g.add(fill);

    this.group.add(g);
    return { warningGroup: g, warningFill: fill, warningMats: [outerMat, fillMat] };
  }

  spawnBombDrop(ownerId: string, targetX: number, targetZ: number) {
    const aoeRadius = 4.2;
    const { warningGroup, warningFill, warningMats } = this.createGroundTelegraph(
      targetX,
      targetZ,
      aoeRadius,
      '#ff6250'
    );

    const bombGroup = new THREE.Group();
    const bodyMat = new THREE.MeshStandardMaterial({
      color: '#1e293b',
      roughness: 0.42,
      metalness: 0.72,
    });
    const bandMat = new THREE.MeshStandardMaterial({
      color: '#ff6250',
      emissive: '#ff6250',
      emissiveIntensity: 1.9,
      roughness: 0.2,
    });
    bombGroup.add(new THREE.Mesh(this.bombBodyGeo, bodyMat));
    const band = new THREE.Mesh(this.bombBandGeo, bandMat);
    band.rotation.x = Math.PI / 2;
    bombGroup.add(band);
    bombGroup.position.set(targetX, 22, targetZ);
    this.group.add(bombGroup);

    const flightTime = (22 - 0.25) / 24;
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
      aoeRadius,
      life: 2.5,
      maxLife: 2.5,
      flightTime,
      elapsed: 0,
      trailTimer: 0,
      mesh: bombGroup,
      mats: [bodyMat, bandMat],
      warningGroup,
      warningFill,
      warningMats,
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
      if (car.arcPulseCooldown > 0) car.arcPulseCooldown = Math.max(0, car.arcPulseCooldown - dt);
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

      const dmgMult = (1 + (car.weaponLevel - 1) * 0.18) * (1 + car.cores * BOUNTY.CORE_DMG_BONUS);

      // Monster Truck: Continuous Sawblade Ring + Lv2 Slow + Lv3 Magnetic Pull & Arc Pulse
      if (car.spec.id === 'monster') {
        const sawRadius = car.spec.weaponRange * (car.weaponLevel >= 2 ? 1.28 : 1.0);
        if (car.weaponLevel >= 3) {
          let enemyInPulse = false;
          for (const other of cars) {
            if (other.id === car.id || !other.alive) continue;
            const dx = car.x - other.x;
            const dz = car.z - other.z;
            const d = Math.hypot(dx, dz);
            if (d < sawRadius + 6.5 && d > 2.2) {
              other.vx += (dx / d) * 20 * dt;
              other.vz += (dz / d) * 20 * dt;
            }
            if (d < 11.5) enemyInPulse = true;
          }
          // Lv3 Vortex Arc Pulse every 3.0s when enemies are nearby
          if (enemyInPulse && car.arcPulseCooldown <= 0) {
            car.arcPulseCooldown = 3.0;
            cb.onExplosion(car.x, car.y + 0.6, car.z, '#8fe0ea', 11.5);
            cb.onSound('shoot_laser');
            for (const other of cars) {
              if (other.id === car.id || !other.alive || other.y > 2.0) continue;
              const dx = other.x - car.x;
              const dz = other.z - car.z;
              const d = Math.hypot(dx, dz);
              if (d < 11.5 && d > 0.01) {
                other.slowTimer = Math.max(other.slowTimer, 1.0);
                cb.onDamage(other, car.id, 22 * dmgMult, (dx / d) * 11, (dz / d) * 11);
              }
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
              if (car.weaponLevel >= 2) {
                other.slowTimer = Math.max(other.slowTimer, 0.8);
              }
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
        const mineGroup = new THREE.Group();
        const casingMat = new THREE.MeshStandardMaterial({
          color: '#1e293b',
          roughness: 0.45,
          metalness: 0.72,
        });
        const beaconMat = new THREE.MeshStandardMaterial({
          color: '#ff6250',
          emissive: '#ff6250',
          emissiveIntensity: 1.8,
        });
        mineGroup.add(new THREE.Mesh(this.mineGeo, casingMat));
        const beacon = new THREE.Mesh(this.mineBeaconGeo, beaconMat);
        beacon.position.y = 0.16;
        mineGroup.add(beacon);
        mineGroup.position.set(car.x, 0.14, car.z);
        this.group.add(mineGroup);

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
          maxLife: 6.5,
          elapsed: 0,
          trailTimer: 0,
          mesh: mineGroup,
          mats: [casingMat, beaconMat],
        });
      }

      // Firing Ranged Weapons (Nitro trade-off: paused while Nitro charging/ramming)
      const shouldFire =
        car.input.fire && !car.isUsingNitro && (car.input.aimWorldX !== undefined || target !== null);
      if (shouldFire && car.fireCooldown <= 0 && car.stunTimer <= 0) {
        car.fireCooldown = car.spec.weaponCooldown;
        const dirX = Math.sin(car.aimYaw);
        const dirZ = Math.cos(car.aimYaw);
        // Right vector perpendicular to aimYaw
        const rightX = dirZ;
        const rightZ = -dirX;
        const giantMult = car.giantTimer > 0 ? 1.5 : 1.0;

        if (car.spec.id === 'buggy') {
          const count = (this.shotCounters.get(car.id) ?? 0) + 1;
          this.shotCounters.set(car.id, count);

          // Lv1: alternating orange plasma | Lv2: faster cyan-gold bouncing plasma | Lv3: dual parallel bolts simultaneously
          const barrelSides =
            car.weaponLevel >= 3 ? [-0.26, 0.26] : [count % 2 === 0 ? 0.22 : -0.22];
          const boltSpeed = car.weaponLevel >= 2 ? 36 : 30;
          const glowColor = car.weaponLevel >= 2 ? '#8fe0ea' : '#ff9f1c';
          const tailColor = car.weaponLevel >= 3 ? '#ffe066' : car.weaponLevel >= 2 ? '#38bdf8' : '#ffb238';
          const perBoltDmg = car.spec.weaponDamage * dmgMult * (car.weaponLevel >= 3 ? 0.68 : 1.0);

          for (const side of barrelSides) {
            const barrelSide = side * giantMult;
            const muzzleX = car.x + dirX * (2.0 * giantMult) + rightX * barrelSide;
            const muzzleY = car.y + 1.9 * giantMult;
            const muzzleZ = car.z + dirZ * (2.0 * giantMult) + rightZ * barrelSide;

            const boltGroup = new THREE.Group();
            const coreMat = new THREE.MeshBasicMaterial({
              color: '#ffffff',
              transparent: true,
              opacity: 0.96,
              blending: THREE.AdditiveBlending,
              depthWrite: false,
            });
            const glowMat = new THREE.MeshBasicMaterial({
              color: glowColor,
              transparent: true,
              opacity: 0.72,
              blending: THREE.AdditiveBlending,
              depthWrite: false,
            });
            const tailMat = new THREE.MeshBasicMaterial({
              color: tailColor,
              transparent: true,
              opacity: 0.52,
              blending: THREE.AdditiveBlending,
              depthWrite: false,
            });
            boltGroup.add(new THREE.Mesh(this.bulletCoreGeo, coreMat));
            boltGroup.add(new THREE.Mesh(this.bulletGlowGeo, glowMat));
            const tail = new THREE.Mesh(this.bulletTailGeo, tailMat);
            tail.position.z = -0.82;
            boltGroup.add(tail);
            if (car.weaponLevel >= 2) boltGroup.scale.setScalar(1.15);

            boltGroup.position.set(muzzleX, muzzleY, muzzleZ);
            boltGroup.rotation.y = car.aimYaw;
            this.group.add(boltGroup);

            cb.onMuzzleFlash(muzzleX, muzzleY, muzzleZ, car.aimYaw, glowColor, 0.95);

            this.projectiles.push({
              kind: 'bullet',
              ownerId: car.id,
              x: muzzleX,
              y: muzzleY,
              z: muzzleZ,
              vx: dirX * boltSpeed,
              vy: 0,
              vz: dirZ * boltSpeed,
              damage: perBoltDmg,
              radius: car.weaponLevel >= 2 ? 0.68 : 0.6,
              bouncesLeft: car.weaponLevel >= 2 ? 1 : 0,
              aoeRadius: 0,
              life: 1.65,
              maxLife: 1.65,
              elapsed: 0,
              trailTimer: 0,
              mesh: boltGroup,
              mats: [coreMat, glowMat, tailMat],
            });
          }
          cb.onSound('shoot_bullet');

          // Lv3: Twin homing micro-missiles from left & right shoulder pods every 3rd shot
          if (car.weaponLevel >= 3 && count % 3 === 0) {
            for (const podSide of [-0.82, 0.82]) {
              const mGroup = new THREE.Group();
              const mBodyMat = new THREE.MeshStandardMaterial({
                color: '#e2e8f0',
                roughness: 0.35,
                metalness: 0.7,
              });
              const mNoseMat = new THREE.MeshStandardMaterial({
                color: '#ff6250',
                emissive: '#ff6250',
                emissiveIntensity: 1.8,
              });
              const mThrustMat = new THREE.MeshBasicMaterial({
                color: '#ffb238',
                transparent: true,
                opacity: 0.85,
                blending: THREE.AdditiveBlending,
                depthWrite: false,
              });
              mGroup.add(new THREE.Mesh(this.missileBodyGeo, mBodyMat));
              const nose = new THREE.Mesh(this.missileNoseGeo, mNoseMat);
              nose.position.z = 0.65;
              mGroup.add(nose);
              const thrust = new THREE.Mesh(this.missileThrusterGeo, mThrustMat);
              thrust.position.z = -0.82;
              mGroup.add(thrust);

              const mx = car.x + dirX * 1.1 + rightX * (podSide * giantMult);
              const my = car.y + 2.15 * giantMult;
              const mz = car.z + dirZ * 1.1 + rightZ * (podSide * giantMult);
              mGroup.position.set(mx, my, mz);
              const spreadYaw = car.aimYaw + podSide * 0.25;
              mGroup.rotation.y = spreadYaw;
              this.group.add(mGroup);

              this.projectiles.push({
                kind: 'missile',
                ownerId: car.id,
                x: mx,
                y: my,
                z: mz,
                vx: Math.sin(spreadYaw) * 24,
                vy: 0,
                vz: Math.cos(spreadYaw) * 24,
                damage: 16 * dmgMult,
                radius: 0.72,
                bouncesLeft: 0,
                aoeRadius: 3.0,
                life: 2.8,
                maxLife: 2.8,
                elapsed: 0,
                trailTimer: 0,
                mesh: mGroup,
                mats: [mBodyMat, mNoseMat, mThrustMat],
              });
            }
          }
        } else if (car.spec.id === 'tank') {
          // Salvo Rocket Pod: Lv1 = 2 rockets, Lv2 = 3 rockets, Lv3 = 3 rockets + Parabolic Inferno Mortar!
          const salvoCount = car.weaponLevel >= 2 ? 3 : 2;
          const aoeRadius = car.weaponLevel >= 2 ? 4.5 : 3.8;
          const perRocketDmg = car.spec.weaponDamage * dmgMult;

          this.spawnTankRocket(car, 0, perRocketDmg, aoeRadius, cb);
          if (salvoCount > 1) {
            this.rocketSalvos.push({
              ownerId: car.id,
              remaining: salvoCount - 1,
              interval: 0.13,
              timer: 0.13,
              shotIndex: 1,
              damage: perRocketDmg,
              aoeRadius,
            });
          }

          // Lv3: Launch high-arc Inferno Mortar Shell from dorsal mortar tubes
          if (car.weaponLevel >= 3) {
            const aimDist = target
              ? Math.min(car.spec.weaponRange, Math.hypot(target.x - car.x, target.z - car.z))
              : 24;
            const landX = target ? target.x : car.x + dirX * aimDist;
            const landZ = target ? target.z : car.z + dirZ * aimDist;
            const flightTime = 0.85;
            const startY = car.y + 3.0 * giantMult;
            const vx = (landX - car.x) / flightTime;
            const vz = (landZ - car.z) / flightTime;
            const vy = (0.25 - startY + 0.5 * PHYSICS.GRAVITY * flightTime * flightTime) / flightTime;

            const mortarAoe = 5.6;
            const { warningGroup, warningFill, warningMats } = this.createGroundTelegraph(
              landX,
              landZ,
              mortarAoe,
              '#ff5a1f'
            );

            const mGroup = new THREE.Group();
            const bodyMat = new THREE.MeshStandardMaterial({
              color: '#1e293b',
              roughness: 0.35,
              metalness: 0.8,
            });
            const noseMat = new THREE.MeshStandardMaterial({
              color: '#ffedd5',
              emissive: '#ff4d00',
              emissiveIntensity: 2.2,
            });
            const tailMat = new THREE.MeshBasicMaterial({
              color: '#ffb238',
              transparent: true,
              opacity: 0.85,
              blending: THREE.AdditiveBlending,
              depthWrite: false,
            });
            mGroup.add(new THREE.Mesh(this.mortarBodyGeo, bodyMat));
            const nose = new THREE.Mesh(this.mortarNoseGeo, noseMat);
            nose.position.z = 0.48;
            mGroup.add(nose);
            const tail = new THREE.Mesh(this.mortarTailGeo, tailMat);
            tail.position.z = -0.82;
            mGroup.add(tail);
            mGroup.position.set(car.x, startY, car.z);
            this.group.add(mGroup);

            this.projectiles.push({
              kind: 'mortar',
              ownerId: car.id,
              x: car.x,
              y: startY,
              z: car.z,
              vx,
              vy,
              vz,
              damage: 34 * dmgMult,
              radius: 0.9,
              bouncesLeft: 0,
              aoeRadius: mortarAoe,
              life: flightTime + 0.4,
              maxLife: flightTime + 0.4,
              flightTime,
              elapsed: 0,
              trailTimer: 0,
              mesh: mGroup,
              mats: [bodyMat, noseMat, tailMat],
              warningGroup,
              warningFill,
              warningMats,
            });
          }
        } else if (car.spec.id === 'rc') {
          // Track-then-Lock Pulse Railgun (Lv2 thicker violet-cyan, Lv3 Dual Hyper-Arc Beams!)
          const spread = car.isPlayer ? 0 : 0.04;
          const spreadOffset = (Math.random() - 0.5) * spread * 2;
          const lockedYaw = car.aimYaw + spreadOffset;
          const range = car.spec.weaponRange + (car.weaponLevel >= 2 ? 4 : 0);
          const muzzleOffset = 1.9 * giantMult;
          const beamLen = Math.max(1, range - muzzleOffset);
          const lDirX = Math.sin(lockedYaw);
          const lDirZ = Math.cos(lockedYaw);

          const sightGeo = new THREE.CylinderGeometry(
            car.weaponLevel >= 3 ? 0.09 : 0.045,
            car.weaponLevel >= 3 ? 0.09 : 0.045,
            beamLen,
            6
          );
          sightGeo.rotateX(Math.PI / 2);
          const sightMat = new THREE.MeshBasicMaterial({
            color: car.weaponLevel >= 2 ? '#b79bff' : '#ff6250',
            transparent: true,
            opacity: 0.58,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
          });
          const sightMesh = new THREE.Mesh(sightGeo, sightMat);
          sightMesh.position.set(
            car.x + lDirX * (muzzleOffset + beamLen * 0.5),
            car.y + 1.62 * giantMult,
            car.z + lDirZ * (muzzleOffset + beamLen * 0.5)
          );
          sightMesh.rotation.y = lockedYaw;
          this.group.add(sightMesh);

          this.laserCharges.push({
            ownerId: car.id,
            lockedYaw,
            spreadOffset,
            range,
            damage: car.spec.weaponDamage * dmgMult * (car.weaponLevel >= 3 ? 1.25 : 1.0),
            weaponLevel: car.weaponLevel,
            timeLeft: 0.22,
            lockWindow: 0.08,
            sightMesh,
          });
        }
      }
    }

    // Update Pending Tank Rocket Salvos
    for (let i = this.rocketSalvos.length - 1; i >= 0; i--) {
      const s = this.rocketSalvos[i];
      const owner = cars.find((c) => c.id === s.ownerId);
      if (!owner || !owner.alive || owner.stunTimer > 0) {
        this.rocketSalvos.splice(i, 1);
        continue;
      }
      s.timer -= dt;
      if (s.timer <= 0) {
        this.spawnTankRocket(owner, s.shotIndex, s.damage, s.aoeRadius, cb);
        s.shotIndex++;
        s.remaining--;
        if (s.remaining <= 0) {
          this.rocketSalvos.splice(i, 1);
        } else {
          s.timer = s.interval;
        }
      }
    }

    // Update Pending Railgun Laser Charges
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

      const giantMult = owner.giantTimer > 0 ? 1.5 : 1.0;
      const muzzleOffset = 1.9 * giantMult;
      const beamLen = Math.max(1, lc.range - muzzleOffset);
      const muzzleY = owner.y + 1.62 * giantMult;

      const sightMat = lc.sightMesh.material as THREE.MeshBasicMaterial;
      if (lc.timeLeft > lc.lockWindow) {
        lc.lockedYaw = owner.aimYaw + lc.spreadOffset;
        sightMat.color.set('#ff6250');
        sightMat.opacity = 0.55;
        lc.sightMesh.scale.set(1, 1, 1);
      } else {
        sightMat.color.set('#8fe0ea');
        sightMat.opacity = 0.92;
        lc.sightMesh.scale.set(1.75, 1.75, 1);
      }

      const lDirX = Math.sin(lc.lockedYaw);
      const lDirZ = Math.cos(lc.lockedYaw);
      lc.sightMesh.position.set(
        owner.x + lDirX * (muzzleOffset + beamLen * 0.5),
        muzzleY,
        owner.z + lDirZ * (muzzleOffset + beamLen * 0.5)
      );
      lc.sightMesh.rotation.y = lc.lockedYaw;

      if (lc.timeLeft <= 0) {
        this.group.remove(lc.sightMesh);
        lc.sightMesh.geometry.dispose();
        (lc.sightMesh.material as THREE.Material).dispose();
        this.laserCharges.splice(i, 1);

        const beamDist = lc.range;
        const beamHitBonus = lc.weaponLevel >= 3 ? 1.15 : lc.weaponLevel >= 2 ? 0.75 : 0.45;
        for (const other of cars) {
          if (other.id === owner.id || !other.alive || other.y > 1.8) continue;
          const ox = other.x - owner.x;
          const oz = other.z - owner.z;
          const proj = ox * lDirX + oz * lDirZ;
          if (proj > 0 && proj < beamDist) {
            const perpSq = ox * ox + oz * oz - proj * proj;
            const hitR = other.spec.radius * (other.giantTimer > 0 ? 1.5 : 1) + beamHitBonus;
            if (perpSq <= hitR * hitR) {
              cb.onDamage(other, owner.id, lc.damage, lDirX * 8.5, lDirZ * 8.5);
              cb.onExplosion(
                other.x,
                other.y + 1.1,
                other.z,
                lc.weaponLevel >= 3 ? '#b79bff' : '#8fe0ea',
                lc.weaponLevel >= 3 ? 3.8 : 2.4
              );
            }
          }
        }

        // Multi-layer Railgun Beam: Lv1 single cyan | Lv2 thick violet-cyan | Lv3 Dual Parallel Hyper-Arc!
        const beamGroup = new THREE.Group();
        const muzzleX = owner.x + lDirX * muzzleOffset;
        const muzzleZ = owner.z + lDirZ * muzzleOffset;
        beamGroup.position.set(muzzleX, muzzleY, muzzleZ);
        beamGroup.rotation.y = lc.lockedYaw;

        const coreR = lc.weaponLevel >= 2 ? 0.14 : 0.1;
        const sheathR = lc.weaponLevel >= 2 ? 0.42 : 0.32;
        const coreGeo = new THREE.CylinderGeometry(coreR, coreR, beamLen, 8);
        coreGeo.rotateX(Math.PI / 2);
        const coreMat = new THREE.MeshBasicMaterial({
          color: '#ffffff',
          transparent: true,
          opacity: 0.98,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        });

        const sheathGeo = new THREE.CylinderGeometry(sheathR, sheathR * 0.78, beamLen, 10);
        sheathGeo.rotateX(Math.PI / 2);
        const sheathMat = new THREE.MeshBasicMaterial({
          color: lc.weaponLevel >= 2 ? '#b79bff' : '#8fe0ea',
          transparent: true,
          opacity: 0.66,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        });

        const beamOffsets = lc.weaponLevel >= 3 ? [-0.42, 0.42] : [0];
        for (const bx of beamOffsets) {
          const coreMesh = new THREE.Mesh(coreGeo, coreMat);
          coreMesh.position.set(bx, 0, beamLen * 0.5);
          beamGroup.add(coreMesh);

          const sheathMesh = new THREE.Mesh(sheathGeo, sheathMat);
          sheathMesh.position.set(bx, 0, beamLen * 0.5);
          beamGroup.add(sheathMesh);
        }

        const ringMat = new THREE.MeshBasicMaterial({
          color: lc.weaponLevel >= 3 ? '#8fe0ea' : '#7dd3fc',
          transparent: true,
          opacity: 0.88,
          blending: THREE.AdditiveBlending,
          side: THREE.DoubleSide,
          depthWrite: false,
        });
        const ringPositions = lc.weaponLevel >= 3 ? [0.4, 2.2, 4.4, 7.2, 10.5] : [0.4, 2.2, 4.4];
        for (const rz of ringPositions) {
          const rMesh = new THREE.Mesh(this.beamPulseRingGeo, ringMat);
          rMesh.position.z = rz;
          if (lc.weaponLevel >= 3) rMesh.scale.setScalar(1.65);
          beamGroup.add(rMesh);
        }

        this.group.add(beamGroup);
        this.beams.push({
          group: beamGroup,
          geos: [coreGeo, sheathGeo],
          mats: [coreMat, sheathMat, ringMat],
          life: 0.26,
          maxLife: 0.26,
        });

        cb.onMuzzleFlash(muzzleX, muzzleY, muzzleZ, lc.lockedYaw, '#8fe0ea', 1.25);
        cb.onSound('shoot_laser');
      }
    }

    // Update Laser Beams (snap-pinch radius + smooth fade)
    for (let i = this.beams.length - 1; i >= 0; i--) {
      const b = this.beams[i];
      b.life -= dt;
      if (b.life <= 0) {
        this.group.remove(b.group);
        for (const g of b.geos) g.dispose();
        for (const m of b.mats) m.dispose();
        this.beams.splice(i, 1);
      } else {
        const t = b.life / b.maxLife; // 1 -> 0
        const radial = Math.max(0.06, t * t * 1.15);
        b.group.scale.set(radial, radial, 1);
        (b.mats[0] as THREE.MeshBasicMaterial).opacity = Math.min(1, t * 1.4);
        (b.mats[1] as THREE.MeshBasicMaterial).opacity = t * 0.62;
        (b.mats[2] as THREE.MeshBasicMaterial).opacity = t * 0.85;
      }
    }

    // Update Projectiles
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      p.life -= dt;
      p.elapsed += dt;
      p.trailTimer -= dt;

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
        if (p.trailTimer <= 0) {
          p.trailTimer = 0.045;
          cb.onTrail(p.x, p.y, p.z, '#ff9f1c', 0.34, 0.2, true);
        }
      }

      // Tank Salvo Rocket: fast flight with gentle forward-cone soft-homing + fire & smoke trail
      if (p.kind === 'rocket') {
        const curSpd = Math.hypot(p.vx, p.vz) || 1;
        const curDirX = p.vx / curSpd;
        const curDirZ = p.vz / curSpd;
        let bestTarget: CarEntity | null = null;
        let bestD = 22;
        for (const c of cars) {
          if (c.id === p.ownerId || !c.alive) continue;
          const dx = c.x - p.x;
          const dz = c.z - p.z;
          const d = Math.hypot(dx, dz);
          if (d < bestD && d > 0.1) {
            const dot = (dx / d) * curDirX + (dz / d) * curDirZ;
            if (dot > 0.35) {
              bestD = d;
              bestTarget = c;
            }
          }
        }
        const targetSpeed = Math.min(40, curSpd + 14 * dt);
        if (bestTarget) {
          const desiredX = ((bestTarget.x - p.x) / bestD) * targetSpeed;
          const desiredZ = ((bestTarget.z - p.z) / bestD) * targetSpeed;
          p.vx = THREE.MathUtils.lerp(p.vx, desiredX, dt * 4.2);
          p.vz = THREE.MathUtils.lerp(p.vz, desiredZ, dt * 4.2);
        } else {
          p.vx = curDirX * targetSpeed;
          p.vz = curDirZ * targetSpeed;
        }
        p.mesh.rotation.y = Math.atan2(p.vx, p.vz);

        if (p.trailTimer <= 0) {
          p.trailTimer = 0.03;
          cb.onTrail(p.x, p.y, p.z, '#ff6b00', 0.42, 0.2, true);
          cb.onTrail(p.x, p.y, p.z, '#cbd5e1', 0.36, 0.28, false);
        }
      }

      if (p.kind === 'mortar') {
        p.vy -= PHYSICS.GRAVITY * dt;
        if (p.trailTimer <= 0) {
          p.trailTimer = 0.04;
          cb.onTrail(p.x, p.y, p.z, '#ff7b00', 0.44, 0.24, true);
          cb.onTrail(p.x, p.y, p.z, '#cbd5e1', 0.38, 0.34, false);
        }
      }

      if (p.kind === 'bullet' && p.trailTimer <= 0) {
        p.trailTimer = 0.032;
        cb.onTrail(p.x, p.y, p.z, '#ffb238', 0.22, 0.12, true);
      }

      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      p.mesh.position.set(p.x, p.y, p.z);

      // Align mortar shell along its 3D parabolic flight vector
      if (p.kind === 'mortar') {
        p.mesh.lookAt(p.x + p.vx, p.y + p.vy, p.z + p.vz);
      }

      // Animate expanding countdown telegraph fill for mortar & bomb
      if (p.warningFill && p.flightTime && p.flightTime > 0) {
        const progress = THREE.MathUtils.clamp(p.elapsed / p.flightTime, 0.08, 1.0);
        p.warningFill.scale.setScalar(p.aoeRadius * progress);
      }

      let remove = p.life <= 0;
      let explodeRocket = false;

      // Wall impact for rockets (detonates with AoE!)
      if (p.kind === 'rocket') {
        if (Math.abs(p.x) > ARENA.HALF_W - 0.6 || Math.abs(p.z) > ARENA.HALF_D - 0.6) {
          explodeRocket = true;
          remove = true;
        } else if (remove) {
          explodeRocket = true;
        }
      }

      // Wall bounce for bullets (with heading rotation update!)
      if (p.kind === 'bullet') {
        let bounced = false;
        if (Math.abs(p.x) > ARENA.HALF_W - 0.5) {
          if (p.bouncesLeft > 0) {
            p.vx = -p.vx;
            p.x = Math.sign(p.x) * (ARENA.HALF_W - 0.6);
            p.bouncesLeft--;
            bounced = true;
          } else {
            remove = true;
          }
        }
        if (Math.abs(p.z) > ARENA.HALF_D - 0.5) {
          if (p.bouncesLeft > 0) {
            p.vz = -p.vz;
            p.z = Math.sign(p.z) * (ARENA.HALF_D - 0.6);
            p.bouncesLeft--;
            bounced = true;
          } else {
            remove = true;
          }
        }
        if (bounced) {
          const newYaw = Math.atan2(p.vx, p.vz);
          p.mesh.rotation.y = newYaw;
          cb.onMuzzleFlash(p.x, p.y, p.z, newYaw, '#ffe066', 0.7);
        }
      }

      // Ground impact for Mortar & Bomb
      if ((p.kind === 'mortar' || p.kind === 'bomb') && p.y <= 0.25) {
        cb.onExplosion(p.x, 0.2, p.z, p.kind === 'bomb' ? '#ff6250' : '#ff9f1c', p.aoeRadius * 1.35);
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

      // Direct hit check (bullets, missiles, rockets, mines)
      if (!remove && (p.kind === 'bullet' || p.kind === 'missile' || p.kind === 'rocket' || p.kind === 'mine')) {
        for (const c of cars) {
          if (!c.alive || c.id === p.ownerId) continue;
          if (p.kind === 'mine' && c.y > 0.9) continue;
          const hitR = c.spec.radius * (c.giantTimer > 0 ? 1.5 : 1) + p.radius;
          const dx = c.x - p.x;
          const dz = c.z - p.z;
          if (dx * dx + dz * dz < hitR * hitR) {
            // Reflect shield check!
            if (c.reflectTimer > 0 && (p.kind === 'bullet' || p.kind === 'rocket')) {
              p.ownerId = c.id;
              p.vx = -p.vx;
              p.vz = -p.vz;
              p.mesh.rotation.y = Math.atan2(p.vx, p.vz);
              p.life = 1.0;
              break;
            }
            if (p.kind === 'rocket') {
              explodeRocket = true;
              remove = true;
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

      // Rocket AoE detonation ("nổ bùm bùm")
      if (explodeRocket) {
        cb.onExplosion(p.x, Math.max(0.45, p.y * 0.45), p.z, '#ff6b00', p.aoeRadius * 1.3);
        cb.onSound('explosion');
        for (const c of cars) {
          if (!c.alive || c.id === p.ownerId) continue;
          const dx = c.x - p.x;
          const dz = c.z - p.z;
          const d = Math.hypot(dx, dz);
          const effectiveR = p.aoeRadius + c.spec.radius * (c.giantTimer > 0 ? 1.5 : 1);
          if (d < effectiveR) {
            const nx = d > 0.01 ? dx / d : 0;
            const nz = d > 0.01 ? dz / d : 1;
            const falloff = 1 - 0.4 * THREE.MathUtils.clamp(d / effectiveR, 0, 1);
            cb.onDamage(c, p.ownerId, p.damage * falloff, nx * 13, nz * 13);
          }
        }
      }

      if (remove) {
        this.disposeProjectile(p);
        this.projectiles.splice(i, 1);
      }
    }
  }
}
