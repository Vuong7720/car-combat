import * as THREE from 'three';

interface Particle {
  mesh: THREE.Mesh;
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
}

export class ParticleSystem {
  private particles: Particle[] = [];
  private group = new THREE.Group();

  // Shared geometries & materials to avoid GC spikes
  private puffGeo = new THREE.SphereGeometry(0.45, 8, 8);
  private sparkGeo = new THREE.OctahedronGeometry(0.24, 0);
  private boltGeo = new THREE.CylinderGeometry(0.18, 0.18, 0.32, 6);
  private ringGeo = new THREE.RingGeometry(0.5, 0.85, 28);
  private confettiGeo = new THREE.PlaneGeometry(0.45, 0.25);
  private skidGeo = new THREE.PlaneGeometry(0.36, 0.95);

  private smokeMat = new THREE.MeshBasicMaterial({ color: '#e2e8f0', transparent: true, opacity: 0.7 });
  private nitroMat = new THREE.MeshBasicMaterial({ color: '#00f5d4', transparent: true, opacity: 0.85 });
  private sparkMat = new THREE.MeshBasicMaterial({ color: '#ffe066', transparent: true, opacity: 1.0 });
  private fireMat = new THREE.MeshBasicMaterial({ color: '#ff595e', transparent: true, opacity: 0.95 });
  private boltMat = new THREE.MeshStandardMaterial({ color: '#cbd5e1', metalness: 0.8, roughness: 0.25 });
  private skidMat = new THREE.MeshBasicMaterial({ color: '#14331b', transparent: true, opacity: 0.42, depthWrite: false });

  constructor(scene: THREE.Scene) {
    this.ringGeo.rotateX(-Math.PI / 2);
    this.skidGeo.rotateX(-Math.PI / 2);
    scene.add(this.group);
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
    scaleEnd: number
  ) {
    if (this.particles.length > 260) {
      const oldest = this.particles.shift()!;
      this.group.remove(oldest.mesh);
      (oldest.mesh.material as THREE.Material).dispose();
    }
    const clonedMat = mat.clone();
    const mesh = new THREE.Mesh(geo, clonedMat);
    mesh.position.set(x, y, z);
    mesh.scale.setScalar(scaleStart);
    this.group.add(mesh);

    this.particles.push({
      mesh,
      vx,
      vy,
      vz,
      rx: (Math.random() - 0.5) * 10,
      ry: (Math.random() - 0.5) * 10,
      rz: (Math.random() - 0.5) * 10,
      life: maxLife,
      maxLife,
      gravity,
      scaleStart,
      scaleEnd,
    });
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
      const spd = 4 + Math.random() * 9;
      this.spawn(
        this.sparkGeo,
        mat,
        x,
        y + 0.6,
        z,
        Math.cos(a) * spd,
        4 + Math.random() * 6,
        Math.sin(a) * spd,
        0.38 + Math.random() * 0.2,
        22,
        1.0,
        0.1
      );
    }
    mat.dispose();
  }

  emitToyExplosion(x: number, y: number, z: number, carColor: string) {
    // Sparks & fireballs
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

    // Flying toy bolts & gears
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
    // Glowing shockwave ring
    const mat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      emissive: color,
      emissiveIntensity: 2.2,
      transparent: true,
      opacity: 0.92,
      side: THREE.DoubleSide,
    });
    this.spawn(this.ringGeo, mat, x, y + 0.14, z, 0, 0, 0, 0.42, 0, 0.8, endScale);
    mat.dispose();

    // Bright fiery core flash sphere for punchy impact
    const flashMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      emissive: color,
      emissiveIntensity: 2.4,
      transparent: true,
      opacity: 0.95,
    });
    this.spawn(
      this.puffGeo,
      flashMat,
      x,
      y + 0.5,
      z,
      0,
      1.2,
      0,
      0.24,
      0,
      Math.max(0.8, endScale * 0.22),
      Math.max(1.4, endScale * 0.45)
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
    this.group.add(mesh);
    this.particles.push({
      mesh,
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
    });
  }

  update(dt: number) {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.group.remove(p.mesh);
        (p.mesh.material as THREE.Material).dispose();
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

      if (p.gravity !== 0) {
        p.mesh.rotation.x += p.rx * dt;
        p.mesh.rotation.y += p.ry * dt;
        p.mesh.rotation.z += p.rz * dt;
      }

      const t = 1 - p.life / p.maxLife;
      const scale = THREE.MathUtils.lerp(p.scaleStart, p.scaleEnd, t);
      p.mesh.scale.setScalar(scale);

      const mat = p.mesh.material as THREE.MeshBasicMaterial;
      if (mat.transparent) {
        mat.opacity = (1 - t) * 0.85;
      }
    }
  }
}
