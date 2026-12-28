import * as THREE from 'three';
import { CarEntity } from '../game/types';

interface NameplateEntry {
  sprite: THREE.Sprite;
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  tex: THREE.CanvasTexture;
  lastKey: string;
}

interface FloatingPopup {
  sprite: THREE.Sprite;
  vy: number;
  life: number;
  maxLife: number;
}

export class FloatingUISystem {
  private group = new THREE.Group();
  private plates = new Map<string, NameplateEntry>();
  private popups: FloatingPopup[] = [];
  private lockRing: THREE.Mesh;

  constructor(scene: THREE.Scene) {
    scene.add(this.group);

    // Spinning Auto-Aim Target Lock Reticle on ground
    const ringGeo = new THREE.RingGeometry(2.3, 2.75, 24);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({
      color: '#ff3b5c',
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.lockRing = new THREE.Mesh(ringGeo, ringMat);
    this.lockRing.position.y = 0.06;
    this.lockRing.visible = false;
    this.group.add(this.lockRing);
  }

  clear() {
    for (const p of this.plates.values()) {
      this.group.remove(p.sprite);
      p.tex.dispose();
      p.sprite.material.dispose();
    }
    this.plates.clear();

    for (const pop of this.popups) {
      this.group.remove(pop.sprite);
      (pop.sprite.material as THREE.SpriteMaterial).map?.dispose();
      pop.sprite.material.dispose();
    }
    this.popups = [];
    this.lockRing.visible = false;
  }

  private getOrCreatePlate(car: CarEntity): NameplateEntry {
    let entry = this.plates.get(car.id);
    if (entry) return entry;

    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 76;
    const ctx = canvas.getContext('2d')!;
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;

    const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
    const sprite = new THREE.Sprite(mat);
    sprite.scale.set(5.4, 1.6, 1);
    sprite.renderOrder = 20;
    this.group.add(sprite);

    entry = { sprite, canvas, ctx, tex, lastKey: '' };
    this.plates.set(car.id, entry);
    return entry;
  }

  private redrawPlate(entry: NameplateEntry, car: CarEntity, isMostWanted: boolean) {
    const hpInt = Math.max(0, Math.ceil(car.hp));
    const maxHpInt = Math.round(car.maxHp);
    const key = `${car.name}|${car.level}|${hpInt}/${maxHpInt}|${car.giantTimer > 0}|${car.cores}|${isMostWanted}`;
    if (key === entry.lastKey) return;
    entry.lastKey = key;

    const { ctx, canvas } = entry;
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    // Name, Level & Core Bounty badge
    ctx.font = '900 20px Fredoka, Nunito, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const crown = isMostWanted ? '★ ' : '';
    const coreTag = car.cores > 0 ? ` [${car.cores} LÕI]` : '';
    const label = `${crown}Lv.${car.level} ${car.name}${coreTag}`;

    // Crisp dark outline
    ctx.lineWidth = 6;
    ctx.strokeStyle = 'rgba(12, 18, 36, 0.92)';
    ctx.strokeText(label, 128, 22);

    ctx.fillStyle = isMostWanted ? '#ff4d6d' : car.isPlayer ? '#ffe066' : '#ffffff';
    ctx.fillText(label, 128, 22);

    // HP Bar track
    const bx = 28;
    const by = 42;
    const bw = 200;
    const bh = 22;

    ctx.fillStyle = 'rgba(12, 18, 36, 0.88)';
    ctx.beginPath();
    ctx.roundRect(bx - 3, by - 3, bw + 6, bh + 6, 12);
    ctx.fill();

    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 3;
    ctx.stroke();

    const pct = Math.max(0, Math.min(1, car.hp / car.maxHp));
    if (pct > 0) {
      ctx.fillStyle = car.isPlayer
        ? '#2ec4b6'
        : pct > 0.5
        ? '#4ade80'
        : pct > 0.25
        ? '#facc15'
        : '#ff3b5c';
      ctx.beginPath();
      ctx.roundRect(bx, by, Math.max(8, bw * pct), bh, 9);
      ctx.fill();
    }

    entry.tex.needsUpdate = true;
  }

  spawnPopup(text: string, x: number, y: number, z: number, color = '#ffe066', scale = 1.0) {
    if (this.popups.length > 28) {
      const old = this.popups.shift()!;
      this.group.remove(old.sprite);
      (old.sprite.material as THREE.SpriteMaterial).map?.dispose();
      old.sprite.material.dispose();
    }

    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 96;
    const ctx = canvas.getContext('2d')!;
    ctx.font = '900 44px Fredoka, Nunito, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 9;
    ctx.strokeStyle = '#0f172a';
    ctx.strokeText(text, 128, 48);
    ctx.fillStyle = color;
    ctx.fillText(text, 128, 48);

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
    const sprite = new THREE.Sprite(mat);
    sprite.position.set(x + (Math.random() - 0.5) * 1.2, y + 3.2, z + (Math.random() - 0.5) * 1.2);
    sprite.scale.set(4.0 * scale, 1.5 * scale, 1);
    sprite.renderOrder = 25;
    this.group.add(sprite);

    this.popups.push({
      sprite,
      vy: 5.5,
      life: 0.85,
      maxLife: 0.85,
    });
  }

  update(
    dt: number,
    elapsed: number,
    cars: CarEntity[],
    player: CarEntity,
    mostWantedId: string | null = null
  ) {
    // Update Nameplates
    for (const car of cars) {
      const entry = this.getOrCreatePlate(car);
      entry.sprite.visible = car.alive;
      if (!car.alive) continue;
      this.redrawPlate(entry, car, car.id === mostWantedId);
      const giantOffset = car.giantTimer > 0 ? 1.8 : 0;
      entry.sprite.position.set(car.x, car.y + 3.8 + giantOffset, car.z);
    }

    // Update Auto-Aim Lock Reticle on nearest enemy in player weapon range
    let target: CarEntity | null = null;
    if (player && player.alive) {
      let bestD = player.spec.weaponRange + 1;
      for (const c of cars) {
        if (c.id === player.id || !c.alive) continue;
        const d = Math.hypot(c.x - player.x, c.z - player.z);
        if (d < bestD) {
          bestD = d;
          target = c;
        }
      }
    }

    if (target) {
      this.lockRing.visible = true;
      this.lockRing.position.set(target.x, 0.06, target.z);
      this.lockRing.rotation.z = elapsed * 3.0;
      const pulse = 1 + Math.sin(elapsed * 12) * 0.08;
      const giantScale = target.giantTimer > 0 ? 1.45 : 1.0;
      this.lockRing.scale.setScalar(pulse * giantScale);
    } else {
      this.lockRing.visible = false;
    }

    // Update Damage/KO Popups
    for (let i = this.popups.length - 1; i >= 0; i--) {
      const p = this.popups[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.group.remove(p.sprite);
        (p.sprite.material as THREE.SpriteMaterial).map?.dispose();
        p.sprite.material.dispose();
        this.popups.splice(i, 1);
        continue;
      }
      p.sprite.position.y += p.vy * dt;
      p.vy *= 0.94;
      const t = p.life / p.maxLife;
      (p.sprite.material as THREE.SpriteMaterial).opacity = Math.min(1, t * 2);
    }
  }
}
