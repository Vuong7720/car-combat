import * as THREE from 'three';
import { SynthAudio } from '../audio/synthAudio';
import { recordSkate, skateMedal, SkateResult } from '../game/progress';
import { disposeGroupResources } from '../race/disposeGroup';
import { RaceManager } from '../race/raceManager';
import { createRaceTouchControls, RaceTouchController } from '../race/raceTouchControls';
import { TimeOfDay } from '../race/shaders/mood';
import { SceneGraphics } from '../scene/lighting';
import { ParticleSystem } from '../scene/particles';
import { isTouchDevice } from '../utils/mobile';
import { SkateHUD } from './skateHud';
import { Rail, rampHeight, roadFrame, SkatePark } from './skatePark';
import { BoardId, Outfit } from './riderStyle';
import { SkaterModel, Spring, Stance } from './skaterModel';

const GRAVITY = 21;
const CRUISE = 20;
const TUCK = 25;
const SKY_SPEED = 30;
/** The rider is drawn a little larger than life so the board reads against a road built for cars. */
const SCALE = 1.12;
/** Seconds of plain rolling before a combo is paid out. */
const COMBO_TIME = 1.5;
/** Metres before the line where a run begins. */
const START = -16;

const { clamp, damp } = THREE.MathUtils;
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
/** Distance of an angle from the nearest half turn, signed. */
const offHalfTurn = (a: number) => a - Math.round(a / Math.PI) * Math.PI;

type State = 'ground' | 'air' | 'rail' | 'bail';

export interface SkateCallbacks {
  onHour: (time: TimeOfDay) => void;
  onToggleMute: () => boolean;
  onToggleFullscreen: () => void;
  onExit: () => void;
}

export class SkateGame {
  private readonly track;
  private readonly length: number;
  private readonly park: SkatePark;
  private readonly rider: SkaterModel;
  private readonly hud: SkateHUD;
  private readonly controls: RaceTouchController | null;
  private paused = false;
  private over = false;

  private state: State = 'ground';
  /** Metres along the lap, metres right of the middle, height above the sea. */
  private d = 0;
  private lat = 0;
  private y = 0;
  private vy = 0;
  private speed = 0;
  private boost = 0;
  /** Where the board points against the road, positive to the right. */
  private heading = 0;
  /** Where the rider's momentum goes. It follows the board as fast as the grip allows. */
  private travel = 0;
  /** Weight shifted into the turn. The board only turns once the body is over its edge. */
  private readonly shift = new Spring();
  private readonly tilt = new Spring();
  private lean = 0;
  private load = 0;
  private thrust = 0;
  private lastSpeed = 0;
  private bank = 0;
  private spinVel = 0;
  private stance = 0;
  private spin = 0;
  private flip = 0;
  private flipLeft = 0;
  private flipDir = 1;
  private grabTime = 0;
  private grabbing = false;
  private slideTime = 0;
  private slideAngle = 0;
  private slideDir = 1;
  private airTime = 0;
  private bailTime = 0;
  private rail: Rail | null = null;
  private railD = 0;
  private hop = 0;
  private lastRail: Rail | null = null;
  private railCooldown = 0;
  private lastRamp = false;
  private scrape = 0;
  private progress = 0;
  private elapsed = 0;
  private readonly pos = new THREE.Vector3();
  private readonly velocity = new THREE.Vector3();

  private score = 0;
  private combo: { name: string; points: number }[] = [];
  private comboRest = 0;
  private bestCombo = 0;
  private orbs = 0;
  private orbRun = 0;
  private orbTimer = 0;

  private readonly camPos = new THREE.Vector3();
  private readonly camDir = new THREE.Vector3();
  private camReady = false;
  private frames = 0;
  private fpsAt = performance.now();

  constructor(
    root: HTMLElement,
    private readonly race: RaceManager,
    private readonly gfx: SceneGraphics,
    private readonly particles: ParticleSystem,
    private readonly audio: SynthAudio,
    outfit: Outfit,
    board: BoardId,
    private time: TimeOfDay,
    /** Roll on for as long as you like: no finish, nothing recorded. */
    private readonly endless: boolean,
    private readonly cb: SkateCallbacks
  ) {
    this.track = race.track;
    this.length = race.track.totalLength;
    this.park = new SkatePark(race.track, race.currentTrackId);
    this.rider = new SkaterModel(outfit, board);
    this.rider.root.scale.setScalar(SCALE);
    race.worldGroup.add(this.park.group, this.rider.root, this.rider.loose);
    this.hud = new SkateHUD(root, race.currentTrackId, endless, {
      onPause: () => this.setPaused(!this.paused),
      onRestart: () => this.restart(),
      onHour: (t) => this.setHour(t),
      onPhoto: () => void this.photo(),
      onToggleMute: cb.onToggleMute,
      onToggleFullscreen: cb.onToggleFullscreen,
      onExit: cb.onExit,
    });
    this.controls = isTouchDevice()
      ? createRaceTouchControls(this.hud.layer, { item: { icon: 'jump', label: 'Nhảy' }, drift: { icon: 'drift', label: 'Lướt' } })
      : null;
    this.setHour(time);
    this.restart();
  }

  private setHour(time: TimeOfDay) {
    this.time = time;
    this.cb.onHour(time);
    this.hud.markHour(time);
  }

  private setPaused(paused: boolean) {
    if (this.over) return;
    this.paused = paused;
    this.hud.setPaused(paused);
    this.audio.setPaused(paused);
    if (paused) this.audio.stopDriving();
  }

  private async photo() {
    const blob = await this.gfx.capture();
    if (!blob) return;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `apex-skate-${this.race.currentTrackId}-${this.time}-${Date.now()}.png`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  }

  restart() {
    this.paused = this.over = false;
    this.audio.setPaused(false);
    this.hud.reset();
    this.park.resetOrbs();
    this.particles.clear();
    Object.assign(this, {
      state: 'ground', d: START, lat: 1.5, vy: 0, speed: 6, boost: 0, heading: 0, travel: 0, lean: 0, load: 0, thrust: 0, lastSpeed: 6, spinVel: 0, stance: 0, spin: 0, flip: 0, flipLeft: 0,
      grabTime: 0, grabbing: false, slideTime: 0, slideAngle: 0, airTime: 0, bailTime: 0, rail: null, lastRail: null,
      railCooldown: 0, lastRamp: false, progress: 0, elapsed: 0, score: 0, combo: [], comboRest: 0, bestCombo: 0, orbs: 0, orbRun: 0, camReady: false,
    });
    this.shift.reset();
    this.tilt.reset();
    const f = roadFrame(this.track, this.d);
    this.y = f.pos.y + f.right.y * this.lat;
  }

  /** Only taps that must not be missed; held keys are read every frame. */
  onKey(code: string) {
    if (code === 'Escape') this.setPaused(!this.paused);
    else if (this.paused || this.over) return;
    else if (code === 'Space') this.jump();
    else if (code === 'KeyP') void this.photo();
  }

  // ---------- Tricks ----------

  private trick(name: string, points: number) {
    this.combo.push({ name, points });
    this.comboRest = 0;
    this.hud.trick(name, points);
  }

  private get multiplier() {
    return Math.min(12, this.combo.length);
  }

  private get comboPoints() {
    return this.combo.reduce((a, c) => a + c.points, 0);
  }

  private payOut() {
    if (!this.combo.length) return;
    const total = Math.round(this.comboPoints) * this.multiplier;
    this.score += total;
    this.bestCombo = Math.max(this.bestCombo, total);
    this.hud.banked(total);
    if (total >= 2500) this.audio.playBankSuccess();
    this.combo = [];
    this.comboRest = 0;
  }

  private jump(steer = this.steer) {
    if (this.state === 'bail') return;
    const flipOnly = this.state === 'air' || (this.state === 'rail' && this.hop > 0);
    if (flipOnly) {
      if (this.flipLeft > 0 || this.grabbing) return;
      this.flipDir = steer > 0.35 ? -1 : 1;
      const double = Math.abs(steer) <= 0.35 && this.vy > 4;
      this.flipLeft = double ? Math.PI * 4 : Math.PI * 2;
      this.trick(double ? 'Double flip' : steer > 0.35 ? 'Heelflip' : 'Kickflip', double ? 420 : 220);
      this.audio.playSkatePop(1.35);
      return;
    }
    if (this.state === 'rail') {
      if (this.rail!.sky) {
        this.hop = 0.01;
        this.vy = 8.4;
      } else {
        this.leaveRail(8.6);
        return;
      }
    } else {
      this.endSlide();
      this.state = 'air';
      this.vy = this.lastRamp ? 11.2 : 8.2;
    }
    this.airTime = 0;
    this.spin = 0;
    this.spinVel = 0;
    this.trick('Ollie', 80);
    this.audio.playSkatePop(1);
  }

  private endSlide() {
    if (this.slideTime > 0.45) this.boost = Math.min(9, this.boost + 2 + this.slideTime * 4);
    if (this.slideTime > 1) this.audio.playBoost();
    this.slideTime = 0;
  }

  /** Common end of every jump, on the road and on a rail. False when the rider goes down. */
  private touchDown(force: number): boolean {
    const wonky = Math.abs(offHalfTurn(this.spin)) > 1.05 || this.flipLeft > 2.2;
    if (wonky) {
      this.bail();
      return false;
    }
    const halves = Math.round(Math.abs(this.spin) / Math.PI);
    if (halves > 0) this.trick(`${halves * 180}`, halves * 160);
    this.stance = wrap(this.stance + Math.round(this.spin / Math.PI) * Math.PI);
    this.spin = offHalfTurn(this.spin);
    this.flip = this.flipLeft = 0;
    if (this.grabTime > 0.12) this.trick('Grab', Math.round(80 + this.grabTime * 380));
    this.grabTime = 0;
    this.grabbing = false;
    this.audio.playLanding(clamp(force / 16, 0.15, 1));
    this.rider.land(force);
    this.spinVel = 0;
    return true;
  }

  private bail() {
    this.state = 'bail';
    this.bailTime = 0;
    this.combo = [];
    this.comboRest = 0;
    this.flip = this.flipLeft = this.grabTime = 0;
    this.grabbing = false;
    this.hud.bailed();
    this.audio.playCrash(0.45);
    this.particles.emitDust(this.pos.x, this.pos.y, this.pos.z, 6, this.velocity.x, this.velocity.z);
  }

  private boardRail(rail: Rail, i: number) {
    this.endSlide();
    if (this.state === 'air' && !this.touchDown(6)) return;
    this.state = 'rail';
    this.rail = rail;
    this.railD = i * rail.step;
    this.hop = 0;
    this.vy = 0;
    this.airTime = 0;
    this.trick(rail.name, rail.sky ? 300 : 120);
    if (rail.sky) {
      this.hud.place(rail.name);
      this.audio.playUnlock();
    } else this.audio.playSkatePop(0.7);
  }

  /** Back to the road (or the air above it) from wherever the rail was left. */
  private leaveRail(vy: number) {
    const rail = this.rail!;
    const p = this.railPoint();
    const hit = this.track.project(p.pos.x, p.pos.z);
    const from = this.d;
    this.d = hit.t * this.length;
    this.progress += (((this.d - from) % this.length) + this.length) % this.length;
    const f = roadFrame(this.track, this.d);
    this.lat = clamp(hit.lateralOffset, -f.halfWidth + 1, f.halfWidth - 1);
    this.travel = this.heading = clamp(Math.atan2(p.dir.dot(f.right), p.dir.dot(f.tangent)), -0.6, 0.6);
    this.y = p.pos.y + this.hop;
    this.vy = vy;
    this.state = 'air';
    this.airTime = 0;
    this.spin = 0;
    this.lastRail = rail;
    this.railCooldown = rail.sky ? 3 : 0.5;
    this.rail = null;
    this.hop = 0;
    this.audio.playSkatePop(1);
  }

  private railPoint() {
    const { points, step } = this.rail!;
    const f = clamp(this.railD / step, 0, points.length - 1.001);
    const i = Math.floor(f);
    const pos = points[i].clone().lerp(points[i + 1], f - i);
    // The tangent is taken over a few metres so the rider does not jitter from point to point
    const a = points[Math.max(0, i - 2)];
    const b = points[Math.min(points.length - 1, i + 3)];
    return { pos, dir: b.clone().sub(a).normalize() };
  }

  private seekRail(airborne: boolean) {
    const reach = airborne ? 1.9 : 0;
    for (const rail of this.park.rails) {
      if (rail === this.lastRail && this.railCooldown > 0) continue;
      // A rail of light is boarded through its ring, rolling or flying
      const last = rail.sky ? 9 : rail.points.length - 4;
      const near = rail.sky ? 3.3 : reach;
      if (!near) continue;
      for (let i = 0; i <= last; i++) {
        const p = rail.points[i];
        const dx = p.x - this.pos.x;
        const dz = p.z - this.pos.z;
        if (dx * dx + dz * dz > near * near) continue;
        const dy = this.pos.y - p.y;
        if (rail.sky ? dy > -4 && dy < 6 : dy > -0.35 && dy < 1.1 && this.vy < 2) {
          // Never step backwards along the rail
          let best = i;
          for (let k = i; k <= last; k++) if (rail.points[k].distanceToSquared(this.pos) < rail.points[best].distanceToSquared(this.pos)) best = k;
          this.boardRail(rail, best);
          return;
        }
      }
    }
  }

  // ---------- Every frame ----------

  private steer = 0;

  update(dt: number, keys: Set<string>) {
    if (this.paused) return;
    const held = (...codes: string[]) => codes.some((c) => keys.has(c));
    let steer = +held('KeyD', 'ArrowRight') - +held('KeyA', 'ArrowLeft');
    let trickHeld = held('ShiftLeft', 'ShiftRight');
    let tuck = held('KeyW', 'ArrowUp');
    let brake = held('KeyS', 'ArrowDown');
    if (this.over) {
      steer = 0;
      trickHeld = tuck = false;
      brake = true;
    } else if (this.controls) {
      const t = this.controls.getInput();
      steer = t.steer || steer;
      trickHeld ||= t.drift;
      if (t.useItem) this.jump(steer);
    }
    this.steer = steer;
    if (!this.over) this.elapsed += dt;
    this.railCooldown -= dt;

    if (this.state === 'rail') this.stepRail(dt, steer, trickHeld);
    else this.stepRoad(dt, steer, trickHeld, tuck, brake);
    this.collect(dt);

    const idle = this.state === 'ground' && this.slideTime === 0;
    if (idle && this.combo.length) {
      this.comboRest += dt;
      if (this.comboRest > COMBO_TIME) this.payOut();
    }
    if (!this.endless && !this.over && this.progress >= this.length - START && this.state !== 'rail') this.finish();

    this.pose(dt, tuck);
    this.updateCamera(dt);
    this.race.updateWorld(dt, this.gfx.camera);
    this.park.update(performance.now() * 0.001);
    this.gfx.updateShadowTarget(this.pos.x, this.pos.z);
    if (this.time === 'night') {
      const h = Math.atan2(this.velocity.x, this.velocity.z);
      this.gfx.setHeadlight({ x: this.pos.x + Math.sin(h) * 5, y: this.pos.y + 3, z: this.pos.z + Math.cos(h) * 5 });
    }
    this.audio.updateSkating({
      speed: this.speed / SKY_SPEED,
      rolling: this.state === 'ground',
      grinding: this.state === 'rail' && this.hop === 0 ? (this.rail!.sky ? 0.25 : 1) : 0,
      sliding: this.slideTime > 0 ? 1 : 0,
    });
    this.hud.update({
      score: this.score, orbs: this.orbs, orbTotal: this.park.orbs.length, progress: clamp(this.progress / (this.length - START), 0, 1),
      points: Math.round(this.comboPoints), mult: this.multiplier, rest: idle ? 1 - this.comboRest / COMBO_TIME : 1,
    });
    this.frames++;
    const now = performance.now();
    if (now - this.fpsAt > 500) {
      this.hud.fps(Math.round((this.frames * 1000) / (now - this.fpsAt)));
      this.frames = 0;
      this.fpsAt = now;
    }
  }

  /** Turning, flipping and grabbing, the same over the road and over a rail. */
  private airMoves(dt: number, steer: number, held: boolean) {
    this.airTime += dt;
    // Shoulders wind the body up, then it keeps turning by itself
    if (Math.abs(steer) > 0.25) this.spinVel = damp(this.spinVel, -steer * 9.4, 9, dt);
    else {
      // Let go and the board swings to the nearest half turn
      this.spinVel += (-offHalfTurn(this.spin) * 95 - this.spinVel * 15) * dt;
    }
    this.spin += this.spinVel * dt;
    if (this.flipLeft > 0) {
      const turn = Math.min(this.flipLeft, 15 * dt);
      this.flipLeft -= turn;
      this.flip += turn * this.flipDir;
      if (this.flipLeft === 0) this.flip = 0;
    }
    this.grabbing = held && this.flipLeft === 0 && this.airTime > 0.1;
    if (this.grabbing) this.grabTime += dt;
  }

  private stepRail(dt: number, steer: number, held: boolean) {
    const rail = this.rail!;
    const want = rail.sky ? SKY_SPEED : Math.max(this.speed, CRUISE);
    this.speed = damp(this.speed, want, 1.2, dt);
    this.railD += this.speed * dt;
    if (this.hop > 0) {
      this.vy -= GRAVITY * dt;
      this.hop += this.vy * dt;
      this.airMoves(dt, steer, held);
      if (this.hop <= 0) {
        this.hop = 0;
        if (!this.touchDown(8)) {
          // Falling off the sky would end the view: pick the rider up on the rail instead
          this.state = 'rail';
          this.spin = 0;
        }
      }
    } else {
      this.combo[this.combo.length - 1] ??= { name: rail.name, points: 0 };
      this.combo[this.combo.length - 1].points += this.speed * dt * (rail.sky ? 5 : 14);
      if (Math.random() < dt * (rail.sky ? 22 : 45)) {
        this.particles.emitSparks(this.pos.x, this.pos.y, this.pos.z, rail.sky ? 1 : 3, rail.sky ? '#cfeaff' : '#ffb35c', this.velocity.x * 0.5, this.velocity.z * 0.5, 0.45);
      }
    }
    if (this.railD >= rail.length - 0.5) {
      this.leaveRail(rail.sky ? 5.5 : 4.5);
      return;
    }
    const p = this.railPoint();
    const old = this.pos.clone();
    this.pos.copy(p.pos).y += this.hop + 0.05;
    this.velocity.copy(p.dir).multiplyScalar(this.speed);
    const turn = wrap(Math.atan2(p.dir.x, p.dir.z) - this.railYaw);
    this.railYaw += turn;
    // Turning right makes the yaw fall
    if (old.distanceToSquared(this.pos) < 25 && dt > 0) this.balance(-turn / dt, steer * 0.12, dt);
    this.bank = damp(this.bank, 0, 5, dt);
  }
  private railYaw = 0;

  /** Lean until gravity cancels the pull of the turn. `rate` is the turn in the world, rad/s to the right. */
  private balance(rate: number, extra: number, dt: number) {
    const pull = clamp((rate * this.speed) / 17, -1.3, 1.3);
    this.lean = clamp(this.tilt.step(Math.atan(pull) + extra, 70, 12, dt), -0.92, 0.92);
    this.load = damp(this.load, Math.sqrt(1 + pull * pull) - 1, 8, dt);
  }

  private stepRoad(dt: number, steer: number, held: boolean, tuck: boolean, brake: boolean) {
    const ground = this.state === 'ground';
    let f = roadFrame(this.track, this.d);

    if (this.state === 'bail') {
      this.bailTime += dt;
      this.speed = damp(this.speed, 3, 2.2, dt);
      if (this.bailTime > 1.35) {
        this.state = 'ground';
        this.spin = 0;
      }
    } else if (ground) {
      // Slide: throw the board sideways, scrub a little speed, get it back with interest
      const sliding = held && this.speed > 9 && !this.over;
      if (sliding) {
        if (this.slideTime === 0) {
          this.slideDir = Math.abs(steer) > 0.2 ? -Math.sign(steer) : this.slideDir;
          this.trick('Powerslide', 60);
        }
        this.slideTime += dt;
        this.combo[this.combo.length - 1].points += dt * 210;
        this.comboRest = 0;
        this.speed = Math.max(12, this.speed - 4.5 * dt);
        if (Math.random() < dt * 40) this.particles.emitTyreSmoke(this.pos.x, this.pos.y, this.pos.z, this.velocity.x, this.velocity.z, 0.35);
      } else if (this.slideTime > 0) this.endSlide();
      this.boost = Math.max(0, this.boost - dt * 3.2);
      const slope = clamp(-f.tangent.y, -0.2, 0.2) * 22;
      const want = brake ? (this.over ? 0 : 7) : (tuck || this.controls ? TUCK : CRUISE) + slope + this.boost;
      if (!sliding) this.speed = damp(this.speed, want, brake ? 1.6 : want > this.speed && this.boost > 0 ? 3 : 0.9, dt);
      for (const pad of this.track.boostPads) {
        if (Math.abs(wrap((this.d / this.length - pad.t) * Math.PI * 2)) * this.length < pad.length * 3.2 && Math.abs(this.lat - pad.lateralOffset * f.halfWidth) < pad.width * 0.6 && this.boost < 6) {
          this.boost = 11;
          this.audio.playBoost();
        }
      }
    } else this.airMoves(dt, steer, held);

    // Weight first, turn second: steering tips the rider over, and the tilt is what bends the path
    const sliding = this.slideTime > 0;
    const down = this.state === 'bail';
    const weight = this.shift.step(down ? 0 : steer * (sliding ? 0.72 : 0.6), 90, 14, dt);
    const ahead = roadFrame(this.track, this.d + 5);
    // Bend of the road, 1/m, positive to the right
    const bend = Math.atan2(ahead.tangent.dot(f.right), ahead.tangent.dot(f.tangent)) / 5;
    this.roadBend = damp(this.roadBend, bend, 9, dt);
    // The rider follows most of the bend alone; the rest carries them towards the outside
    const carried = -this.roadBend * this.speed * (this.controls ? 0.11 : 0.19);
    const turn = ground ? (Math.tan(weight) * 34) / Math.max(this.speed, 13) : 0;
    const straighten = ground ? (Math.abs(steer) < 0.12 ? 1.35 : 0.7) : 0;
    this.heading = clamp(this.heading + (turn + (down ? 0 : carried) - straighten * this.heading) * dt, -0.72, 0.72);
    if (ground && !down) this.heading += this.gatePull(steer) * dt;
    const before = this.travel;
    this.travel = damp(this.travel, down ? 0 : this.heading, ground ? (sliding ? 1.5 : 6.5) : 0.25, dt);
    // Carving hard costs speed
    if (ground) this.speed -= Math.abs(this.heading - this.travel) * this.speed * 0.35 * dt;

    const edge = f.halfWidth - 1.1;
    // The outside of a bend is longer than the inside
    const next2 = roadFrame(this.track, this.d + 2);
    const stretch = clamp(next2.pos.clone().addScaledVector(next2.right, this.lat).distanceTo(f.pos.clone().addScaledVector(f.right, this.lat)) / 2, 0.6, 1.6);
    const step = (this.speed * Math.cos(this.travel) * dt) / stretch;
    this.d += step;
    this.progress += step;
    this.lat += this.speed * Math.sin(this.travel) * dt;
    this.scrape = 0;
    if (Math.abs(this.lat) > edge) {
      const out = Math.sign(this.lat);
      const hit = this.travel * out * this.speed;
      this.lat = out * edge;
      if (this.travel * out > 0) {
        // Thrown back by the barrier with part of the speed
        if (hit > 3) {
          this.audio.playCrash(0.2);
          this.particles.emitSparks(this.pos.x, this.pos.y + 0.4, this.pos.z, 5, '#ffb35c', this.velocity.x * 0.5, this.velocity.z * 0.5, 0.6);
          this.speed *= 0.93;
          this.shift.v -= out * 3;
        }
        this.travel *= -0.35;
        this.heading *= -0.2;
      }
      this.scrape = 1;
    }

    f = roadFrame(this.track, this.d);
    const road = f.pos.y + f.right.y * this.lat;
    const ramp = this.park.rampAt(this.d, this.lat);
    const floor = road + (ramp?.height ?? 0);
    if (this.state === 'air') {
      this.vy -= GRAVITY * dt;
      this.y += this.vy * dt;
      if (this.y <= floor && this.vy < f.tangent.y * this.speed + 1) {
        const force = -this.vy;
        this.y = floor;
        const flown = this.airTime;
        if (this.touchDown(force)) {
          this.state = 'ground';
          this.lastRail = null;
          if (flown > 1.15) this.trick('Bay cao', 200);
          if (force > 7) this.particles.emitDust(this.pos.x, this.pos.y, this.pos.z, 2, this.velocity.x * 0.6, this.velocity.z * 0.6);
        }
        this.vy = 0;
      }
    } else if (this.lastRamp && !ramp && this.state === 'ground' && this.rampTop > 0.6) {
      // Off the lip
      this.endSlide();
      this.state = 'air';
      this.vy = this.rampPop * clamp(this.speed / CRUISE, 0.6, 1.25);
      this.airTime = 0;
      this.spin = 0;
      this.y = road + this.rampTop;
      this.trick('Bay', 100);
      this.audio.playSkatePop(0.85);
    } else this.y = floor;
    this.lastRamp = ramp !== null && this.state !== 'air';
    if (ramp) {
      this.rampTop = Math.max(ramp.height, 0);
      this.rampPop = ramp.kicker.pop;
    }

    const next = f.tangent.clone().multiplyScalar(Math.cos(this.travel)).addScaledVector(f.right, Math.sin(this.travel));
    this.velocity.copy(next).multiplyScalar(this.speed);
    if (this.state === 'air') this.velocity.y = this.vy;
    else if (ramp) this.velocity.y += ((rampHeight(ramp.kicker, 1) + ramp.kicker.height) / ramp.kicker.length) * this.speed * 0.8;
    this.pos.copy(f.pos).addScaledVector(f.right, this.lat).y = this.y;
    if (this.state === 'ground') this.balance((this.travel - before) / Math.max(dt, 1e-3) + this.roadBend * this.speed, weight * 0.55, dt);
    else this.balance(0, weight * 0.35, dt);
    this.bank = damp(this.bank, this.state === 'air' ? 0 : -Math.asin(clamp(f.right.y, -0.5, 0.5)), 8, dt);
    this.thrust = damp(this.thrust, (this.speed - this.lastSpeed) / Math.max(dt, 1e-3), 10, dt);
    this.lastSpeed = this.speed;
    this.railYaw = Math.atan2(this.velocity.x, this.velocity.z);
    if (this.state !== 'bail' && !this.over) this.seekRail(this.state === 'air');
  }
  private roadBend = 0;
  /** Where the rings of light stand on the road. */
  private gates: { rail: Rail; d: number; lat: number }[] | null = null;

  /** Close to a ring of light the board is drawn in, unless the rider steers away from it. */
  private gatePull(steer: number): number {
    this.gates ??= this.park.rails.filter((r) => r.sky).map((rail) => {
      const at = this.track.project(rail.points[2].x, rail.points[2].z);
      return { rail, d: at.t * this.length, lat: at.lateralOffset };
    });
    for (const g of this.gates) {
      if (g.rail === this.lastRail && this.railCooldown > 0) continue;
      const ahead = (((g.d - this.d) % this.length) + this.length) % this.length;
      const side = g.lat - this.lat;
      if (ahead > 32 || ahead < 2 || Math.abs(side) > 6.5 || steer * side < -1.2) continue;
      return clamp(Math.atan2(side, ahead * 0.7) - this.heading, -0.4, 0.4) * 5;
    }
    return 0;
  }

  private rampTop = 0;
  private rampPop = 0;

  private collect(dt: number) {
    this.orbTimer -= dt;
    if (this.orbTimer < 0) this.orbRun = 0;
    this.park.orbs.forEach((o, i) => {
      if (o.taken || this.over) return;
      const dx = o.p.x - this.pos.x;
      const dz = o.p.z - this.pos.z;
      if (dx * dx + dz * dz > 3.6 || Math.abs(o.p.y - this.pos.y - 0.8) > 2.2) return;
      this.park.takeOrb(i);
      this.orbs++;
      this.orbRun++;
      this.orbTimer = 1.6;
      this.score += 50;
      this.audio.playOrb(this.orbRun);
      this.particles.emitTrailPuff(o.p.x, o.p.y, o.p.z, '#ffe2a8', 0.9, 0.3);
    });
  }

  private pose(dt: number, tuck: boolean) {
    const { rider } = this;
    const flat = Math.hypot(this.velocity.x, this.velocity.z);
    const inAir = this.state === 'air' || this.hop > 0;
    const slope = this.state === 'air' ? 0 : -Math.atan2(this.velocity.y, Math.max(flat, 0.1));
    rider.root.position.copy(this.pos);
    if (flat > 0.05) rider.root.rotation.set(damp(rider.root.rotation.x, slope, 14, dt), Math.atan2(this.velocity.x, this.velocity.z), this.bank, 'YXZ');

    let stance: Stance = 'ride';
    if (this.over && this.speed < 9) stance = 'cheer';
    else if (this.state === 'rail' && !inAir) stance = this.rail!.sky ? 'glide' : 'grind';
    else if (inAir) stance = this.grabbing ? 'grab' : 'air';
    else if (this.slideTime > 0) stance = 'slide';
    else if (tuck || this.boost > 4) stance = 'tuck';
    this.slideAngle = damp(this.slideAngle, this.slideTime > 0 ? this.slideDir * 1.25 : 0, 11, dt);

    // Going down: over the shoulder once, then back on the board
    const fall = this.state === 'bail' ? clamp(this.bailTime / 0.75, 0, 1) : 0;
    const roll = fall < 1 ? (1 - Math.pow(1 - fall, 2)) * Math.PI * 2 : 0;
    rider.root.rotation.x += roll;
    if (roll) rider.root.position.y += Math.sin(fall * Math.PI) * 0.9;

    rider.update(dt, {
      stance,
      lean: this.lean,
      load: this.load,
      thrust: this.thrust,
      spin: this.stance + this.spin + this.slideAngle - (this.state === 'rail' ? 0 : this.heading - this.travel) + (this.state === 'rail' && !inAir && !this.rail!.sky ? 0.9 : 0),
      flip: this.flip,
      boardPitch: inAir ? clamp(this.vy * 0.035, -0.18, 0.4) : 0,
      wobble: this.state === 'rail' && !inAir ? 0.06 : 0.012,
      onRail: this.state === 'rail' && !inAir,
      velocity: this.velocity,
      streak: clamp((this.combo.length - 1) / 7, 0, 1),
    });
  }

  private updateCamera(dt: number) {
    const cam = this.gfx.camera;
    const sky = this.state === 'rail' && this.rail!.sky;
    const dir = this.velocity.clone();
    dir.y *= sky ? 0.55 : 0.3;
    if (dir.lengthSq() > 0.01) dir.normalize();
    const dist = sky ? 8.2 : 5.9;
    if (!this.camReady) this.camDir.copy(dir);
    this.camDir.lerp(dir, 1 - Math.exp(-(sky ? 2.6 : 4.5) * dt)).normalize();
    this.camDist = this.camReady ? damp(this.camDist, dist, 1.5, dt) : dist;
    const want = this.pos.clone().addScaledVector(this.camDir, -this.camDist);
    want.y = Math.max(want.y, this.pos.y - (sky ? 3 : 0)) + (sky ? 2.7 : 2.15);
    if (!this.camReady) this.camPos.copy(want);
    // Sideways and along the path it is rigid, so speed never pulls the rider out of frame; height is eased
    this.camPos.set(want.x, damp(this.camPos.y, want.y, 7, dt), want.z);
    this.camReady = true;
    cam.position.copy(this.camPos);
    cam.lookAt(this.pos.x + this.camDir.x * 5, damp(this.camPos.y, this.pos.y + 1.75, 1000, 1) + this.camDir.y * 2, this.pos.z + this.camDir.z * 5);
    // The horizon tips with the rider, much less than they do
    cam.rotateZ(-this.lean * (sky ? 0.16 : 0.13));
    const fov = 60 + clamp((this.speed - CRUISE) / 14, 0, 1) * 10;
    if (Math.abs(cam.fov - fov) > 0.05) {
      cam.fov = damp(cam.fov, fov, 3, dt);
      cam.updateProjectionMatrix();
    }
  }
  private camDist = 6;

  private finish() {
    this.payOut();
    this.over = true;
    const id = this.race.currentTrackId;
    const record = recordSkate(id, this.score);
    const result: SkateResult = {
      score: this.score, bestCombo: this.bestCombo, orbs: this.orbs, orbTotal: this.park.orbs.length, time: this.elapsed, medal: skateMedal(id, this.score), ...record,
    };
    this.audio.playVictoryFanfare();
    for (const side of [-4, 4]) this.particles.emitFirework(this.pos.x + side, this.pos.y + 9, this.pos.z + side, side < 0 ? '#ffb238' : '#8fe0ea');
    window.setTimeout(() => {
      if (this.over) this.hud.showResult(result);
    }, 1300);
  }

  destroy() {
    this.controls?.destroy();
    this.hud.destroy();
    this.over = false;
    const { worldGroup } = this.race;
    for (const o of [this.park.group, this.rider.root, this.rider.loose]) {
      worldGroup.remove(o);
      disposeGroupResources(o);
      o.traverse((c) => ((c as THREE.Mesh).material as THREE.Material | undefined)?.dispose?.());
    }
    this.audio.stopDriving();
  }
}
