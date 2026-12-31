import * as THREE from 'three';
import { RaceCarEntity } from './raceTypes';

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const { clamp } = THREE.MathUtils;

/** Orbits the car, or lets go of it and flies. */
export class TourCamera {
  free = false;
  /** How far the car sits below the middle of the picture. */
  drop = 0.11;
  private orbitYaw = 0;
  private pitch = 0.2;
  private distance = 9.5;
  private zoom = 57;
  private idle = 0;
  private carYaw: number | null = null;
  private readonly at = new THREE.Vector3();
  private readonly focus = new THREE.Vector3();
  private lookYaw = 0;
  private lookPitch = 0;
  private readonly speed = new THREE.Vector3();

  /** Drag by this many pixels. */
  drag(dx: number, dy: number) {
    this.idle = 0;
    if (this.free) {
      const k = 0.0032 * (this.zoom / 57);
      this.lookYaw += dx * k;
      this.lookPitch = clamp(this.lookPitch + dy * k, -1.45, 1.45);
    } else {
      this.orbitYaw = wrap(this.orbitYaw - dx * 0.0055);
      this.pitch = clamp(this.pitch + dy * 0.004, -0.12, 1.35);
    }
  }

  /** `k` above 1 moves away. */
  zoomBy(k: number) {
    this.idle = 0;
    if (this.free) this.zoom = clamp(this.zoom * k, 18, 80);
    else this.distance = clamp(this.distance * k, 5, 42);
  }

  setFree(free: boolean, camera: THREE.PerspectiveCamera) {
    this.free = free;
    this.speed.set(0, 0, 0);
    this.zoom = 57;
    this.carYaw = null;
    if (!free) return;
    this.at.copy(camera.position);
    const d = camera.getWorldDirection(new THREE.Vector3());
    this.lookYaw = Math.atan2(d.x, d.z);
    this.lookPitch = Math.asin(clamp(d.y, -1, 1));
  }

  /** Turns the view so the car stands in front of `target`. */
  frame(car: RaceCarEntity, target: THREE.Vector3) {
    this.orbitYaw = wrap(Math.atan2(target.x - car.x, target.z - car.z) - car.yaw);
    this.pitch = 0.02;
    this.distance = 13;
    this.carYaw = null;
  }

  recentre() {
    this.orbitYaw = 0;
    this.pitch = 0.2;
    this.distance = 9.5;
  }

  /** `move`: right, up, forward, each -1..1. `returning` swings the view back behind the car after a while. */
  update(dt: number, camera: THREE.PerspectiveCamera, car: RaceCarEntity, move: THREE.Vector3, fast: boolean, returning: boolean) {
    if (Math.abs(camera.fov - this.zoom) > 0.05) {
      camera.fov += (this.zoom - camera.fov) * Math.min(1, dt * 8);
      camera.updateProjectionMatrix();
    }
    if (this.free) {
      const [s, c] = [Math.sin(this.lookYaw), Math.cos(this.lookYaw)];
      const flat = Math.cos(this.lookPitch);
      const v = fast ? 75 : 24;
      const want = new THREE.Vector3(
        (s * flat * move.z - c * move.x) * v,
        (Math.sin(this.lookPitch) * move.z + move.y) * v,
        (c * flat * move.z + s * move.x) * v
      );
      this.speed.lerp(want, 1 - Math.exp(-5 * dt));
      this.at.addScaledVector(this.speed, dt);
      this.at.set(clamp(this.at.x, -800, 800), clamp(this.at.y, 1.2, 420), clamp(this.at.z, -800, 800));
      camera.position.copy(this.at);
      camera.lookAt(this.at.x + s * flat, this.at.y + Math.sin(this.lookPitch), this.at.z + c * flat);
      return;
    }
    this.idle += dt;
    if (returning && this.idle > 2.5) this.orbitYaw *= Math.exp(-1.6 * dt);
    const fresh = this.carYaw === null;
    this.carYaw = fresh ? car.yaw : wrap(this.carYaw! + wrap(car.yaw - this.carYaw!) * (1 - Math.exp(-4 * dt)));
    const yaw = this.carYaw + this.orbitYaw;
    const flat = Math.cos(this.pitch) * this.distance;
    this.focus.set(car.x, car.y + 1.5, car.z);
    camera.position.set(car.x - Math.sin(yaw) * flat, Math.max(car.y + 0.5, car.y + 1.5 + Math.sin(this.pitch) * this.distance), car.z - Math.cos(yaw) * flat);
    // Looking slightly over the roof leaves more of the picture to the scenery
    this.focus.y += this.distance * this.drop * Math.max(0, 1 - Math.max(this.pitch, 0) * 1.4);
    camera.lookAt(this.focus);
  }
}
