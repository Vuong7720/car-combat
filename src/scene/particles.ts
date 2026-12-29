import * as THREE from 'three';
import { isTouchDevice } from '../utils/mobile';

interface Particle {
  mesh: THREE.Object3D;
  mats: THREE.Material[];
  vx: number;
  vy: number;
  vz: number;
  rx: number;
  ry: number;
  rz: number;
  life: number;
  maxLife: number;
  gravity: number;
  scaleStart: number;
  scaleEnd: number;
  baseOpacity: number;
  alignToVelocity?: boolean;
}

export class ParticleSystem {
  private particles: Particle[] = [];
  private group = new THREE.Group();

  // Shared geometries & materials to avoid GC spikes (60 FPS target)
  private puffGeo = new THREE.SphereGeometry(0.42, 8, 8);
  private sparkStreakGeo = new THREE.BoxGeometry(0.08, 0.08, 0.62);
  private muzzleConeGeo = new THREE.ConeGeometry(0.28, 1.35, 8);
  private muzzleFlashCoreGeo = new THREE.SphereGeometry(0.24, 8, 8);
  private boltGeo = new THREE.CylinderGeometry(0.18, 0.18, 0.32, 6);
  private ringGeo = new THREE.RingGeometry(0.55, 0.88, 28);
  private confettiGeo = new THREE.PlaneGeometry(0.45, 0.25);
  private skidGeo = new THREE.PlaneGeometry(0.36, 0.95);

  private smokeMat = new THREE.MeshBasicMaterial({
    color: '#cbd5e1',
    transparent: true,
    opacity: 0.48,
    depthWrite: false,
  });
  private nitroMat = new THREE.MeshBasicMaterial({
    color: '#00f5d4',
    transparent: true,
    opacity: 0.78,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  private sparkMat = new THREE.MeshBasicMaterial({
    color: '#ffe066',
    transparent: true,
    opacity: 1.0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  private fireMat = new THREE.MeshBasicMaterial({
    color: '#ff595e',
    transparent: true,
    opacity: 0.88,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  private boltMat = new THREE.MeshStandardMaterial({
    color: '#cbd5e1',
    metalness: 0.8,
    roughness: 0.25,
  });
  private skidMat = new THREE.MeshBasicMaterial({
    color: '#14331b',
    transparent: true,
    opacity: 0.42,
    depthWrite: false,
  });

  constructor(scene: THREE.Scene) {
    this.ringGeo.rotateX(-Math.PI / 2);
    this.skidGeo.rotateX(-Math.PI / 2);
    this.muzzleConeGeo.rotateX(Math.PI / 2);
    scene.add(this.group);
  }

  private maxParticles = isTouchDevice() ? 115 : 280;

  private pushParticle(p: Particle) {
    if (this.particles.length > this.maxParticles) {
      const oldest = this.particles.shift()!;
      this.group.remove(oldest.mesh);
      for (const m of oldest.mats) m.dispose();
    }
    this.group.add(p.mesh);
    this.particles.push(p);
  }

  private spawn(
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    maxLife: number,
    gravity: number,
    scaleStart: number,
    scaleEnd: number,
    alignToVelocity = false
  ) {
    const clonedMat = mat.clone();
    const mesh = new THREE.Mesh(geo, clonedMat);
    mesh.position.set(x, y, z);
    mesh.scale.setScalar(scaleStart);
    const baseOpacity = 'opacity' in clonedMat ? (clonedMat as THREE.MeshBasicMaterial).opacity : 1;

    this.pushParticle({
      mesh,
      mats: [clonedMat],
      vx,
      vy,
      vz,
      rx: alignToVelocity ? 0 : (Math.random() - 0.5) * 10,
      ry: alignToVelocity ? 0 : (Math.random() - 0.5) * 10,
      rz: alignToVelocity ? 0 : (Math.random() - 0.5) * 10,
      life: maxLife,
      maxLife,
      gravity,
      scaleStart,
      scaleEnd,
      baseOpacity,
      alignToVelocity,
    });
  }

  /**
   * Directional weapon muzzle flash (white core + forward additive flare cone + 2 tight sparks).
   * Replaces heavy shockwave/explosion calls on regular gunfire.
   */
  emitMuzzleFlash(
    x: number,
    y: number,
    z: number,
    yaw: number,
    color = '#ffbe0b',
    scale = 1.0
  ) {
    const flashGroup = new THREE.Group();
    flashGroup.position.set(x, y, z);
    flashGroup.rotation.y = yaw;
    flashGroup.scale.setScalar(scale);

    const outerMat = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const cone = new THREE.Mesh(this.muzzleConeGeo, outerMat);
    cone.position.z = 0.55;
    flashGroup.add(cone);

    const coreMat = new THREE.MeshBasicMaterial({
      color: '#ffffff',
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const core = new THREE.Mesh(this.muzzleFlashCoreGeo, coreMat);
    flashGroup.add(core);

    this.pushParticle({
      mesh: flashGroup,
      mats: [outerMat, coreMat],
      vx: 0,
      vy: 0,
      vz: 0,
      rx: 0,
      ry: 0,
      rz: 0,
      life: 0.085,
      maxLife: 0.085,
      gravity: 0,
      scaleStart: scale,
      scaleEnd: scale * 0.25,
      baseOpacity: 0.95,
    });

    // 2 fast forward directional muzzle sparks
    const dirX = Math.sin(yaw);
    const dirZ = Math.cos(yaw);
    const sparkMat = this.sparkMat.clone();
    sparkMat.color.set(color);
    for (let i = 0; i < 2; i++) {
      const spread = (Math.random() - 0.5) * 0.45;
      const sx = Math.sin(yaw + spread);
      const sz = Math.cos(yaw + spread);
      const spd = 11 + Math.random() * 7;
      this.spawn(
        this.sparkStreakGeo,
        sparkMat,
        x + dirX * 0.2,
        y,
        z + dirZ * 0.2,
        sx * spd,
        (Math.random() - 0.3) * 3.5,
        sz * spd,
        0.13 + Math.random() * 0.06,
        14,
        0.75 * scale,
        0.15,
        true
      );
    }
    sparkMat.dispose();
  }

  /**
   * Lightweight projectile smoke or plasma trail puff.
   */
  emitTrailPuff(
    x: number,
    y: number,
    z: number,
    color: string,
    scaleStart = 0.45,
    life = 0.22,
    additive = true
  ) {
    const mat = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: additive ? 0.65 : 0.38,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      depthWrite: false,
    });
    this.spawn(
      this.puffGeo,
      mat,
      x + (Math.random() - 0.5) * 0.14,
      y + (Math.random() - 0.5) * 0.12,
      z + (Math.random() - 0.5) * 0.14,
      (Math.random() - 0.5) * 0.8,
      additive ? 0.35 : 0.9,
      (Math.random() - 0.5) * 0.8,
      life,
      0,
      scaleStart,
      additive ? scaleStart * 0.15 : scaleStart * 1.65
    );
    mat.dispose();
  }

  emitDriftSmoke(x: number, y: number, z: number, nitro = false) {
    const mat = nitro ? this.nitroMat : this.smokeMat;
    this.spawn(
      this.puffGeo,
      mat,
      x + (Math.random() - 0.5) * 0.5,
      y + 0.25,
      z + (Math.random() - 0.5) * 0.5,
      (Math.random() - 0.5) * 1.5,
      1.2 + Math.random() * 1.0,
      (Math.random() - 0.5) * 1.5,
      0.42,
      -0.5,
      0.45,
      1.25
    );
  }

  emitSparks(x: number, y: number, z: number, count = 8, color = '#ffe066') {
    const mat = this.sparkMat.clone();
    mat.color.set(color);
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 5 + Math.random() * 11;
      this.spawn(
        this.sparkStreakGeo,
        mat,
        x,
        y + 0.45,
        z,
        Math.cos(a) * spd,
        4.5 + Math.random() * 6.5,
        Math.sin(a) * spd,
        0.26 + Math.random() * 0.18,
        24,
        1.0,
        0.15,
        true
      );
    }
    mat.dispose();
  }

  emitToyExplosion(x: number, y: number, z: number, carColor: string) {
    this.emitSparks(x, y, z, 14, '#ff9f1c');
    const cMat = this.fireMat.clone();
    cMat.color.set(carColor);
    for (let i = 0; i < 10; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 5 + Math.random() * 10;
      this.spawn(
        this.puffGeo,
        i % 2 === 0 ? this.fireMat : cMat,
        x,
        y + 0.8,
        z,
        Math.cos(a) * spd,
        6 + Math.random() * 7,
        Math.sin(a) * spd,
        0.65,
        14,
        0.9,
        0.1
      );
    }
    cMat.dispose();

    for (let i = 0; i < 10; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 4 + Math.random() * 11;
      this.spawn(
        this.boltGeo,
        this.boltMat,
        x,
        y + 1.0,
        z,
        Math.cos(a) * spd,
        8 + Math.random() * 8,
        Math.sin(a) * spd,
        1.1 + Math.random() * 0.4,
        26,
        1.2,
        0.4
      );
    }
  }

  emitShockwaveRing(x: number, y: number, z: number, color: string, endScale = 12) {
    const mat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      emissive: color,
      emissiveIntensity: 1.9,
      transparent: true,
      opacity: 0.86,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.spawn(this.ringGeo, mat, x, y + 0.14, z, 0, 0, 0, 0.38, 0, 0.8, endScale);
    mat.dispose();

    const flashMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      emissive: color,
      emissiveIntensity: 2.0,
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.spawn(
      this.puffGeo,
      flashMat,
      x,
      y + 0.45,
      z,
      0,
      1.0,
      0,
      0.2,
      0,
      Math.max(0.6, endScale * 0.18),
      Math.max(1.2, endScale * 0.36)
    );
    flashMat.dispose();
  }

  emitConfetti(x: number, y: number, z: number, count = 18) {
    const colors = ['#ff3b5c', '#ffe066', '#00f5d4', '#ff9f1c', '#a855f7', '#ffffff'];
    for (let i = 0; i < count; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: colors[i % colors.length],
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 1,
      });
      const a = Math.random() * Math.PI * 2;
      const spd = 3 + Math.random() * 9;
      this.spawn(
        this.confettiGeo,
        mat,
        x,
        y + 1.4,
        z,
        Math.cos(a) * spd,
        9 + Math.random() * 7,
        Math.sin(a) * spd,
        1.5 + Math.random() * 0.5,
        12,
        1.0,
        0.7
      );
      mat.dispose();
    }
  }

  emitSkidMark(x: number, z: number, yaw: number) {
    const mat = this.skidMat.clone();
    const mesh = new THREE.Mesh(this.skidGeo, mat);
    mesh.position.set(x, 0.03, z);
    mesh.rotation.y = yaw;
    this.pushParticle({
      mesh,
      mats: [mat],
      vx: 0,
      vy: 0,
      vz: 0,
      rx: 0,
      ry: 0,
      rz: 0,
      life: 2.2,
      maxLife: 2.2,
      gravity: 0,
      scaleStart: 1,
      scaleEnd: 1,
      baseOpacity: 0.42,
    });
  }

  update(dt: number) {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.group.remove(p.mesh);
        for (const m of p.mats) m.dispose();
        this.particles.splice(i, 1);
        continue;
      }
      p.vy -= p.gravity * dt;
      p.mesh.position.x += p.vx * dt;
      p.mesh.position.y += p.vy * dt;
      p.mesh.position.z += p.vz * dt;

      if (p.mesh.position.y < 0.12 && p.gravity > 5) {
        p.mesh.position.y = 0.12;
        p.vy = Math.abs(p.vy) * 0.45;
      }

      if (p.alignToVelocity) {
        p.mesh.lookAt(
          p.mesh.position.x + p.vx,
          p.mesh.position.y + p.vy,
          p.mesh.position.z + p.vz
        );
      } else if (p.gravity !== 0) {
        p.mesh.rotation.x += p.rx * dt;
        p.mesh.rotation.y += p.ry * dt;
        p.mesh.rotation.z += p.rz * dt;
      }

      const t = 1 - p.life / p.maxLife;
      const scale = THREE.MathUtils.lerp(p.scaleStart, p.scaleEnd, t);
      p.mesh.scale.setScalar(scale);

      const alpha = (1 - t) * p.baseOpacity;
      for (const m of p.mats) {
        const bm = m as THREE.MeshBasicMaterial;
        if (bm.transparent) {
          bm.opacity = alpha;
        }
      }
    }
  }
}
