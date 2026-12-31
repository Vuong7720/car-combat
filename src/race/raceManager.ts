import * as THREE from 'three';
import { SynthAudio } from '../audio/synthAudio';
import { BOT_PROFILES, CAR_SPECS, CarTypeId } from '../config/constants';
import { buildChibiCar } from '../models/chibiCars';
import { ParticleSystem } from '../scene/particles';
import { updateRaceAI } from './raceAI';
import { RACE_CAR_SPECS, RACE_CONFIG, RACE_ITEMS } from './raceConstants';
import { createAlpineEnvironment } from './alpineEnvironment';
import { createNeonCanyonEnvironment } from './cyberEnvironment';
import type { HdDress } from './hd/hdBay';
import { loadHdTextures } from './hd/hdTextures';
import { disposeGroupResources } from './disposeGroup';
import { SKY_MATERIALS } from '../scene/lighting';
import { moodFor, NATIVE_TIME, SkyKind, TimeOfDay } from './shaders/mood';
import { createStreetLights } from './streetLights';
import { createGlowPoints, GlowSpot } from './wonders';
import { cullPatches } from './sceneryKit';
import { createSunsetBayEnvironment, RaceEnvironmentVisuals } from './environment';
import { carColors, playerColors, recordLap, recordRace } from '../game/progress';
import { formatRaceTime, RaceHUDController, RaceResult } from './raceHUD';
import { applyTurbo, RaceItemCallbacks, RaceItemSystem } from './raceItems';
import { stepRacePhysics } from './racePhysics';
import { createRaceTrackVisuals, RaceTrackVisuals } from './trackMesh';
import { LobbyPlayer } from '../net/multiplayer';
import { assistSteer } from './steerAssist';
import {
  applyHitEffect, decodeCar, decodeStatus, encodeCar, encodeStatus,
  RaceEvent, RaceGridEntry, RaceLink, RaceMessage,
} from './raceNet';
import { RaceTrackSpline } from './trackSpline';
import { RaceCarEntity, RaceItemId, RaceTrackId } from './raceTypes';

/** Same colours as the drift meter in the HUD. */
const DRIFT_COLORS = { 1: '#8cc4ff', 2: '#ffb238', 3: '#cda6ff' } as const;

const BOT_CARS: CarTypeId[] = ['buggy', 'rc', 'monster', 'tank'];
const SEND_INTERVAL = 1 / 20;
/** A phone that has not finished loading by now joins the race when it can. */
const READY_TIMEOUT = 20;

const botEntry = (i: number): RaceGridEntry => {
  const bot = BOT_PROFILES[i];
  return {
    id: `race_bot_${i}`,
    name: bot.name,
    carType: BOT_CARS[i % BOT_CARS.length],
    isHuman: false,
    color: bot.color,
    accent: bot.accent,
    numberStr: bot.number,
  };
};

/** Bots start in front, people behind them in random order. */
export function buildRoomGrid(players: LobbyPlayer[]): RaceGridEntry[] {
  const people = players.slice(0, RACE_CONFIG.RACER_COUNT).map((p, i): RaceGridEntry => ({
    id: p.id,
    name: p.name,
    carType: p.carType,
    isHuman: true,
    ...playerColors(p, i),
    numberStr: String(i + 1).padStart(2, '0'),
  }));
  for (let i = people.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [people[i], people[j]] = [people[j], people[i]];
  }
  const bots = Array.from({ length: RACE_CONFIG.RACER_COUNT - people.length }, (_, i) => botEntry(i));
  return [...bots, ...people];
}

export class RaceManager {
  /** Set while racing with other people. */
  link: RaceLink | null = null;
  /** The result screen is up; a room race keeps running behind it. */
  private finishShown = false;
  /** Machines still loading. The countdown starts once everyone is on the grid. */
  private waitingFor = new Set<string>();
  private waiting = false;
  private waitTime = 0;
  private framesDrawn = 0;
  private sendTimer = 0;
  private lastNews = 0;
  private hud: RaceHUDController | null = null;
  private airborneCars = new Set<string>();
  private playerWasAirborne = false;
  private scrapeTimer = 0;
  readonly worldGroup = new THREE.Group();
  track!: RaceTrackSpline;
  currentTrackId: RaceTrackId = 'sunset_bay';
  private trackVisuals!: RaceTrackVisuals;
  private envVisuals!: RaceEnvironmentVisuals;
  private nativeSky!: THREE.Material;
  private otherSkies: Partial<Record<SkyKind, THREE.ShaderMaterial>> = {};
  /** Lamps and fireflies for a night on a track that is raced by day. */
  private nightLights: THREE.Group | null = null;
  /** Scenery patches that are skipped beyond their own distance. */
  private farPatches: THREE.Object3D[] = [];
  private itemSystem!: RaceItemSystem;
  private trackLoaded = false;

  cars: RaceCarEntity[] = [];
  player!: RaceCarEntity;

  raceElapsed = 0;
  countdownTimer = 0;
  raceStarted = false;
  raceFinished = false;
  finishDelayTimer = 0;
  screenShake = 0;

  private lastCountdownStage = -1;
  private camPosSmooth = new THREE.Vector3();
  private camLookSmooth = new THREE.Vector3();
  private camDesiredPos = new THREE.Vector3();
  private camDesiredLook = new THREE.Vector3();
  private camYawSmooth = 0;
  private camInitialized = false;
  private fireworkTimer = 0;
  private wallScrapeFxCooldown = 0;

  constructor(
    private scene: THREE.Scene,
    private particles: ParticleSystem,
    private audio: SynthAudio
  ) {
    this.worldGroup.visible = false;
    this.scene.add(this.worldGroup);
    this.loadTrack('sunset_bay');
  }

  private wantHd = false;
  private dress: HdDress | null = null;

  /** Photographed scenery, on the tracks that have it. Resolves once it is on screen. */
  async setDetail(hd: boolean): Promise<void> {
    this.wantHd = hd;
    if (!hd) return this.undress();
    if (this.dress || this.currentTrackId !== 'sunset_bay') return;
    const [{ dressBay }, textures] = await Promise.all([import('./hd/hdBay'), loadHdTextures()]);
    if (!this.wantHd || this.dress || this.currentTrackId !== 'sunset_bay') return;
    this.dress = dressBay([this.envVisuals.group, this.trackVisuals.group], textures);
    this.setHour(this.hour);
  }

  /** True while the photographed scenery is shown. */
  get detailed(): boolean {
    return this.dress !== null;
  }

  private undress() {
    if (!this.dress) return;
    this.dress.undress();
    this.dress = null;
    this.setHour(this.hour);
  }

  loadTrack(trackId: RaceTrackId) {
    if (this.trackLoaded && this.currentTrackId === trackId) return;

    if (this.trackLoaded) {
      this.undress();
      this.cleanupCars();
      this.worldGroup.remove(this.envVisuals.group);
      this.worldGroup.remove(this.trackVisuals.group);
      this.worldGroup.remove(this.itemSystem.group);
      this.setHour(NATIVE_TIME[this.currentTrackId]);
      this.envVisuals.dispose();
      for (const m of Object.values(this.otherSkies)) m.dispose();
      this.otherSkies = {};
      this.nightLights?.traverse((o) => ((o as THREE.Mesh).material as THREE.Material | undefined)?.dispose());
      this.nightLights = null;
      this.trackVisuals.dispose();
      this.itemSystem.dispose();
      disposeGroupResources(this.envVisuals.group);
      disposeGroupResources(this.trackVisuals.group);
      disposeGroupResources(this.itemSystem.group);
    }

    this.currentTrackId = trackId;
    this.track = new RaceTrackSpline(trackId, 560);
    this.trackVisuals = createRaceTrackVisuals(this.track);
    this.envVisuals = {
      sunset_bay: createSunsetBayEnvironment,
      neon_canyon: createNeonCanyonEnvironment,
      frost_peak: createAlpineEnvironment,
    }[trackId](this.track);
    this.nativeSky = this.envVisuals.sky.material as THREE.Material;
    this.itemSystem = new RaceItemSystem(this.track);

    this.worldGroup.add(this.envVisuals.group);
    this.farPatches = [];
    this.envVisuals.group.traverse((o) => {
      if (o.userData.far < Infinity) this.farPatches.push(o);
    });
    this.worldGroup.add(this.trackVisuals.group);
    this.worldGroup.add(this.itemSystem.group);
    this.trackLoaded = true;
    this.hour = NATIVE_TIME[trackId];
    if (this.wantHd) void this.setDetail(true).catch(() => {});
  }

  setVisible(visible: boolean) {
    this.worldGroup.visible = visible;
  }

  /** Fastest lap and rewards of the local player in this race. */
  result: RaceResult = { bestLap: null, lapRecord: false, unlocked: [] };
  private lapStart = 0;

  private finishPlayerLap(hud: RaceHUDController): string {
    const lap = this.raceElapsed - this.lapStart;
    this.lapStart = this.raceElapsed;
    if (this.result.bestLap === null || lap < this.result.bestLap) this.result.bestLap = lap;
    const { best, unlocked } = recordLap(this.currentTrackId, lap);
    if (best) {
      this.result.lapRecord = true;
      this.result.unlocked.push(...unlocked);
      hud.showBest();
    }
    return `${formatRaceTime(lap)}${best ? ', kỷ lục mới' : ''}`;
  }

  startRace(playerCarType: CarTypeId, playerName: string) {
    const grid = Array.from({ length: 7 }, (_, i) => botEntry(i));
    // Player starts in P6 for exciting overtakes right off the line!
    grid.splice(5, 0, {
      id: 'race_player',
      name: playerName || 'TAY ĐUA 01',
      carType: playerCarType,
      isHuman: true,
      ...carColors(playerCarType),
      numberStr: '01',
    });
    this.startFromGrid(grid, 'race_player', null);
  }

  /** Dresses the track for an hour of the day; the lights themselves belong to the scene graphics. */
  private hour: TimeOfDay = 'dusk';
  setHour(time: TimeOfDay) {
    this.hour = time;
    const mood = moodFor(this.currentTrackId, time);
    const { sky, dayOnly, nightOnly } = this.envVisuals;
    sky.material =
      mood === moodFor(this.currentTrackId, NATIVE_TIME[this.currentTrackId]) ? (this.dress?.sky ?? this.nativeSky) : (this.otherSkies[mood.sky] ??= SKY_MATERIALS[mood.sky]());
    for (const o of dayOnly) o.visible = mood.sky !== 'night';
    for (const o of nightOnly) o.visible = mood.uLamp > 0.3;
    if (mood.uNight > 0 && !this.nightLights) this.buildNightLights();
    if (this.nightLights) this.nightLights.visible = mood.uNight > 0;
  }

  private buildNightLights() {
    const lights = createStreetLights(this.track);
    const spots: GlowSpot[] = lights.glow;
    if (this.currentTrackId === 'sunset_bay') {
      const firefly = new THREE.Color(0.75, 0.95, 0.3);
      for (let i = 0; i < 420; i++) {
        const s = this.track.samples[Math.floor(Math.random() * this.track.samples.length)];
        if (s.zone === 'bridge' || s.zone === 'tunnel') continue;
        const lat = (Math.random() < 0.5 ? -1 : 1) * (s.halfWidth + 4 + Math.random() * 26);
        const p = s.pos.clone().addScaledVector(s.right, lat);
        p.y += 1 + Math.random() * 6;
        spots.push({ p, c: firefly, size: 0.9 + Math.random() * 0.8, blink: 1 });
      }
    }
    const { points } = createGlowPoints(spots);
    points.renderOrder = 12;
    this.nightLights = new THREE.Group();
    this.nightLights.add(lights.pools, points);
    this.envVisuals.group.add(this.nightLights);
  }

  /** One car, an empty road and no clock. */
  startTour(carType: CarTypeId, name: string) {
    this.startFromGrid([{ id: 'tourist', name, carType, isHuman: true, ...carColors(carType), numberStr: '01' }], 'tourist', null);
    this.raceStarted = true;
    this.itemSystem.group.visible = false;
  }

  /** The track with nobody on it, for the skateboard. */
  startEmpty() {
    this.link = null;
    this.cleanupCars();
    this.itemSystem.reset();
    this.itemSystem.group.visible = false;
    this.trackVisuals.setStartLights(0, true);
    this.worldGroup.visible = true;
  }

  updateWorld(dt: number, camera: THREE.Camera) {
    this.trackVisuals.update(performance.now() * 0.001);
    this.particles.update(dt);
    this.updateScenery(dt, camera);
  }

  updateTour(dt: number) {
    const p = this.player;
    this.raceElapsed += dt;
    this.trackVisuals.update(performance.now() * 0.001);
    this.particles.update(dt);
    const nothing = () => {};
    stepRacePhysics(this.cars, this.track, dt, this.raceElapsed, true, {
      onDriftSparks: (car, tier) => {
        const wheel = this.rearWheel(car, Math.random() < 0.5 ? -1 : 1);
        this.particles.emitSparks(wheel.x, wheel.y + 0.15, wheel.z, 3, DRIFT_COLORS[tier], car.vx * 0.55, car.vz * 0.55, 0.7);
      },
      onMiniTurboRelease: () => this.audio.playBoost(),
      onBoostPad: () => this.audio.playBoost(),
      onJumpRamp: nothing,
      onWallScrape: (car, x, y, z) => {
        this.scrapeTimer = 0.12;
        if (Math.random() < 0.45) this.particles.emitSparks(x, y, z, 4, '#ffa040', car.vx * 0.6, car.vz * 0.6);
      },
      onCarBump: nothing,
      onRam: nothing,
      // The drive never ends
      onLapComplete: (car) => (car.lap = 1),
      onFinishRace: nothing,
    });
    this.updateTyreFx(dt);
    this.updateDrivingSound(dt);
    p.itemUseQueued = false;
  }

  /** Animates the scenery around a camera placed by someone else. */
  updateScenery(dt: number, camera: THREE.Camera) {
    const now = performance.now() * 0.001;
    this.envVisuals.update(dt, now, camera.position);
    this.dress?.update(now);
    const sky = this.envVisuals.sky.material as THREE.ShaderMaterial;
    sky.uniforms.uTime.value = now;
    if (this.nightLights?.visible) {
      this.nightLights.traverse((o) => {
        const m = (o as THREE.Points).material as THREE.ShaderMaterial | undefined;
        if (m?.uniforms?.uTime) m.uniforms.uTime.value = now;
      });
    }
    cullPatches(this.farPatches, camera.position);
  }

  /** Parks the car at a place on the lap. */
  placePlayer(t: number) {
    const s = this.track.getSampleAtT(t);
    this.player.splineT = t;
    this.player.splineIdx = s.index;
    this.resetPlayerToTrack();
    this.player.airborne = false;
    this.player.boostTimer = 0;
  }

  startFromGrid(roster: RaceGridEntry[], localId: string, link: RaceLink | null) {
    this.link = link;
    this.finishShown = false;
    this.waitingFor = new Set(link?.role === 'host' ? roster.filter((r) => r.isHuman && r.id !== localId).map((r) => r.id) : []);
    this.waiting = link !== null;
    this.waitTime = 0;
    this.framesDrawn = 0;
    this.sendTimer = 0;
    this.lastNews = performance.now();
    this.cleanupCars();
    this.itemSystem.reset();
    this.itemSystem.group.visible = true;
    this.setHour(NATIVE_TIME[this.currentTrackId]);
    this.worldGroup.visible = true;

    this.raceElapsed = 0;
    this.lapStart = 0;
    this.result = { bestLap: null, lapRecord: false, unlocked: [] };
    this.countdownTimer = RACE_CONFIG.COUNTDOWN_SECONDS;
    this.raceStarted = false;
    this.raceFinished = false;
    this.finishDelayTimer = 0;
    this.screenShake = 0;
    this.lastCountdownStage = -1;
    this.camInitialized = false;
    this.fireworkTimer = 0;
    this.trackVisuals.setStartLights(0, false);

    // 8-car starting grid: 2 columns x 4 rows right behind the Start/Finish line
    roster.forEach((entry, gridIdx) => {
      const row = Math.floor(gridIdx / 2);
      const col = gridIdx % 2 === 0 ? -1 : 1;
      const distBehind = 8 + row * 9.5;
      const startT = ((1 - distBehind / this.track.totalLength) % 1 + 1) % 1;
      const lateral = col * 4.4;
      const pos = this.track.getWorldPoint(startT, lateral);
      const sample = this.track.getSampleAtT(startT);
      const yaw = Math.atan2(sample.tangent.x, sample.tangent.z);

      const rig = buildChibiCar(entry.carType, entry.color, entry.accent, entry.numberStr);
      // Pure racing silhouette: hide battle weapon turret
      rig.setArmed(false);
      rig.root.position.copy(pos);
      rig.bodyGroup.rotation.y = yaw;
      this.worldGroup.add(rig.root);

      const car: RaceCarEntity = {
        id: entry.id,
        name: entry.name,
        isPlayer: entry.id === localId,
        isHuman: entry.isHuman,
        // The host drives itself and the bots; a client drives only itself.
        net:
          link && entry.id !== localId && (link.role === 'client' || entry.isHuman)
            ? { x: pos.x, y: pos.y, z: pos.z, yaw, vx: 0, vz: 0, yawVel: 0, age: 0 }
            : null,
        carType: entry.carType,
        spec: CAR_SPECS[entry.carType],
        raceSpec: RACE_CAR_SPECS[entry.carType],
        color: entry.color,
        accentColor: entry.accent,
        numberStr: entry.numberStr,

        x: pos.x,
        y: pos.y,
        z: pos.z,
        vx: 0,
        vy: 0,
        vz: 0,
        speed: 0,
        lateralVel: 0,
        yaw,
        yawVel: 0,
        steerAngle: 0,
        pitch: 0,
        roll: 0,
        suspPitch: 0,
        suspRoll: 0,
        steerVisual: 0,
        airborne: false,
        hopOffset: 0,
        hopVel: 0,

        driftDir: 0,
        driftCharge: 0,
        driftTier: 0,

        boostTimer: 0,
        boostPower: 0,
        starTimer: 0,
        shieldTimer: 0,
        spinTimer: 0,
        spinAngle: 0,
        shrinkTimer: 0,
        hitFlashTimer: 0,
        offRoad: false,
        invulnTimer: 0,

        splineIdx: sample.index,
        splineT: startT,
        lateralOffset: lateral,
        lap: 1,
        checkpointMask: 0,
        totalProgress: startT - 1,
        rank: gridIdx + 1,
        finished: false,
        finishTime: 0,
        wrongWay: false,
        wrongWayTimer: 0,
        lastBoostPadTime: -10,

        heldItem: null,
        heldCharges: 0,
        rouletteTimer: 0,
        rouletteDisplay: null,
        itemUseQueued: false,
        lockedByWarning: 0,

        aiLaneOffset: lateral,
        aiTargetLaneOffset: lateral,
        aiLaneTimer: 1.5 + Math.random() * 2,
        aiAggression: 0.4 + Math.random() * 0.5,
        aiItemDelay: 1.2 + Math.random() * 1.5,
        aiSkill: 0.93 + (gridIdx % 4) * 0.032,

        input: {
          throttle: 0,
          brake: 0,
          steer: 0,
          drift: false,
          useItem: false,
          rearView: false,
        },
        rig,
      };

      this.itemSystem.attachCarVisuals(car);
      this.cars.push(car);
      if (car.isPlayer) this.player = car;
    });
  }

  update(
    dt: number,
    hud: RaceHUDController,
    camera: THREE.PerspectiveCamera,
    onFinishCallback: () => void
  ) {
    const nowTime = performance.now() * 0.001;
    this.trackVisuals.update(nowTime);
    this.particles.update(dt);
    this.screenShake = Math.max(0, this.screenShake - dt * 2.8);
    this.wallScrapeFxCooldown = Math.max(0, this.wallScrapeFxCooldown - dt);

    this.hud = hud;
    const online = this.link !== null;
    const isClient = this.link?.role === 'client';

    // 1. Countdown 3 - 2 - 1 - GO!
    let countdownText = '';
    if (this.waiting) {
      this.waitForEveryone(dt, hud);
    } else if (!this.raceStarted) {
      this.countdownTimer -= dt;
      if (this.countdownTimer > 2.4) {
        countdownText = '3';
        if (this.lastCountdownStage !== 3) {
          this.lastCountdownStage = 3;
          this.trackVisuals.setStartLights(2, false);
          this.audio.playCountdownBeep(false);
        }
      } else if (this.countdownTimer > 1.4) {
        countdownText = '2';
        if (this.lastCountdownStage !== 2) {
          this.lastCountdownStage = 2;
          this.trackVisuals.setStartLights(4, false);
          this.audio.playCountdownBeep(false);
        }
      } else if (this.countdownTimer > 0.4) {
        countdownText = '1';
        if (this.lastCountdownStage !== 1) {
          this.lastCountdownStage = 1;
          this.trackVisuals.setStartLights(5, false);
          this.audio.playCountdownBeep(false);
        }
      } else {
        this.raceStarted = true;
        countdownText = 'GO!';
        this.trackVisuals.setStartLights(5, true);
        this.audio.playCountdownBeep(true);
        hud.showBanner('Xuất phát!', '#ffb238', 1.4);
      }
    } else {
      this.raceElapsed += dt;
      if (this.raceElapsed < 0.75) {
        countdownText = 'GO!';
      }
    }

    // 2. AI Drivers
    if (this.raceStarted && !isClient) {
      const people = this.cars.filter((c) => c.isHuman && !c.finished);
      updateRaceAI(
        this.cars,
        this.cars,
        people.sort((a, b) => a.rank - b.rank)[0] ?? this.player,
        this.track,
        this.itemSystem.getActiveMines(),
        dt
      );
    }

    // Past the flag the car cruises on by itself instead of parking on the racing line.
    if (this.player.finished) {
      const input = this.player.input;
      input.throttle = 0.7;
      input.brake = 0;
      input.drift = false;
      input.steer = assistSteer(this.player, this.track, 0);
    }

    // 3. Racing Physics & Drift Mini-Turbo
    stepRacePhysics(this.cars, this.track, dt, this.raceElapsed, this.raceStarted, {
      onDriftSparks: (car, tier) => {
        const wheel = this.rearWheel(car, Math.random() < 0.5 ? -1 : 1);
        this.particles.emitSparks(wheel.x, wheel.y + 0.15, wheel.z, 3, DRIFT_COLORS[tier], car.vx * 0.55, car.vz * 0.55, 0.7);
      },
      onMiniTurboRelease: (car, tier) => {
        for (const side of [-1, 1]) {
          const wheel = this.rearWheel(car, side);
          this.particles.emitSparks(wheel.x, wheel.y + 0.3, wheel.z, 5 + tier * 3, DRIFT_COLORS[tier], car.vx * 0.6, car.vz * 0.6);
        }
        if (car.isPlayer) {
          this.audio.playBoost();
          this.screenShake = Math.max(this.screenShake, 0.25 + tier * 0.12);
        }
      },
      onBoostPad: (car) => {
        this.particles.emitSparks(car.x, car.y + 0.4, car.z, 14, '#ffb84d', car.vx * 0.6, car.vz * 0.6);
        if (car.isPlayer) {
          this.audio.playBoost();
          this.screenShake = Math.max(this.screenShake, 0.38);
        }
      },
      onJumpRamp: (car) => {
        this.particles.emitDust(car.x, car.y, car.z, 8, car.vx, car.vz);
        if (car.isPlayer) {
          this.audio.playBoost();
          this.screenShake = Math.max(this.screenShake, 0.32);
        }
      },
      onWallScrape: (car, x, y, z, impact) => {
        if (car.isPlayer) this.scrapeTimer = 0.12;
        if (Math.random() < 0.45) {
          this.particles.emitSparks(x, y, z, impact > 14 ? 9 : 4, '#ffa040', car.vx * 0.6, car.vz * 0.6);
        }
        if (car.isPlayer && impact > 11 && this.wallScrapeFxCooldown <= 0) {
          this.wallScrapeFxCooldown = 0.45;
          this.audio.playCrash();
          this.screenShake = Math.max(this.screenShake, Math.min(0.22, impact * 0.01));
        }
      },
      onCarBump: (a, b, x, y, z) => {
        this.particles.emitSparks(x, y, z, 9, '#ffb84d', a.vx * 0.65, a.vz * 0.65);
        if (a.isPlayer || b.isPlayer) {
          this.audio.playCrash();
          this.screenShake = Math.max(this.screenShake, 0.24);
        }
      },
      onRam: (victim) => {
        if (isClient) return;
        const blocked = victim.shieldTimer > 0;
        if (blocked) {
          victim.shieldTimer = 0;
          victim.invulnTimer = 1;
        } else {
          applyHitEffect(victim, 'ram');
        }
        this.emit({ e: 'hit', v: this.cars.indexOf(victim), item: 'ram', blocked });
      },
      onLapComplete: (car, newLap) => {
        if (car.isPlayer) {
          const isFinal = newLap === RACE_CONFIG.TOTAL_LAPS;
          const lapText = this.finishPlayerLap(hud);
          this.audio.playLapFanfare(isFinal);
          if (isFinal) this.audio.setMusicIntense(true);
          hud.showBanner(
            isFinal ? `Vòng cuối! ${lapText}` : `Xong vòng ${newLap - 1}: ${lapText}`,
            isFinal ? '#ff8a78' : '#ffd489',
            2.4
          );
        }
      },
      onFinishRace: (car) => {
        if (car.isPlayer && !this.raceFinished) {
          this.raceFinished = true;
          this.finishDelayTimer = 2.6;
          this.finishPlayerLap(hud);
          this.audio.playVictoryFanfare();
          hud.showBanner(
            car.rank === 1 ? 'Về nhất!' : `Về đích, hạng ${car.rank}`,
            '#ffd489',
            2.8
          );
        }
      },
    });

    if (this.raceStarted) this.updateTyreFx(dt);

    // 4. Items & Powerups System
    const itemCallbacks: RaceItemCallbacks = {
      onItemPickup: (car) => {
        if (car.isPlayer) this.audio.playItemPickup();
      },
      onItemLocked: (car, item) => {
        if (car.isPlayer) this.showItemWon(item);
      },
      onItemUsed: (car, item) => this.emit({ e: 'used', v: this.cars.indexOf(car), item }),
      onCarHitByItem: (victim, _attacker, item, blocked) =>
        this.emit({ e: 'hit', v: this.cars.indexOf(victim), item, blocked }),
      onExplosionFx: (x, y, z, color, scale) => this.emit({ e: 'boom', x, y, z, color, scale }),
      onLightningFx: (victim) => this.emit({ e: 'bolt', v: this.cars.indexOf(victim) }),
      onProjectileTrail: (x, y, z, cold) => {
        this.particles.emitTrailPuff(x, y, z, cold ? '#8cc4ff' : '#ff9a3c', 0.6, 0.16, true);
        this.particles.emitTrailPuff(x, y, z, '#cfcac6', 0.5, 0.4, false);
      },
      onBanner: (text, color) => this.emit({ e: 'banner', text, color }),
    };
    if (isClient) {
      for (const i of this.itemSystem.updateRemote(this.cars, this.player, dt, this.raceElapsed, itemCallbacks)) {
        if (this.raceStarted) this.link!.send({ type: 'race_box', i });
      }
      if (this.player.itemUseQueued) {
        this.player.itemUseQueued = false;
        if (this.player.heldItem && this.player.rouletteTimer <= 0) this.link!.send({ type: 'race_use' });
      }
    } else {
      this.itemSystem.update(this.cars, dt, this.raceElapsed, this.raceStarted, itemCallbacks);
    }
    if (online) this.sendState(dt, hud);

    // Celebration fireworks at finish gantry once player finishes
    if (this.raceFinished && !this.finishShown) {
      this.fireworkTimer -= dt;
      if (this.fireworkTimer <= 0) {
        this.fireworkTimer = 0.35;
        const s0 = this.track.getSampleAtT(0);
        const fxCols = ['#ffd489', '#8fe0ea', '#ff8a78', '#cda6ff', '#ffb238'];
        const col = fxCols[Math.floor(Math.random() * fxCols.length)];
        this.particles.emitFirework(
          s0.pos.x + (Math.random() - 0.5) * 32,
          s0.pos.y + 14 + Math.random() * 14,
          s0.pos.z + (Math.random() - 0.5) * 18,
          col
        );
      }

      this.finishDelayTimer -= dt;
      if (this.finishDelayTimer <= 0) {
        this.audio.stopDriving();
        const { unlocked } = recordRace(this.currentTrackId, this.player.rank, this.player.finishTime);
        this.result.unlocked.push(...unlocked);
        if (this.result.unlocked.length) this.audio.playUnlock();
        this.finishShown = true;
        onFinishCallback();
        return;
      }
    }

    // 5. Engine Audio
    if (!this.finishShown) this.updateDrivingSound(dt);

    // 6. Chase Camera with Dynamic FOV & Rear-View Support
    this.updateChaseCamera(camera, dt);
    this.envVisuals.update(dt, nowTime, camera.position);
    cullPatches(this.farPatches, camera.position);

    // 7. Update HUD
    hud.update(this.player, this.cars, this.raceElapsed, countdownText);
  }

  private waitForEveryone(dt: number, hud: RaceHUDController) {
    this.waitTime += dt;
    // The first frames compile shaders; only then is this machine really ready.
    if (++this.framesDrawn === 4) {
      hud.showBanner('Đang chờ mọi người vào vạch xuất phát', '#f4f1ea', READY_TIMEOUT);
      if (this.link!.role === 'client') this.link!.send({ type: 'race_ready' });
    }
    if (this.link!.role === 'host' && this.framesDrawn > 4 && (this.waitingFor.size === 0 || this.waitTime > READY_TIMEOUT)) {
      this.link!.send({ type: 'race_go' });
      this.beginCountdown(0);
    }
  }

  private beginCountdown(late: number) {
    this.waiting = false;
    this.countdownTimer = RACE_CONFIG.COUNTDOWN_SECONDS - late;
    this.lastNews = performance.now();
    this.hud?.showBanner('', undefined, 0);
  }

  private sendState(dt: number, hud: RaceHUDController) {
    if (!this.raceStarted) return;
    this.sendTimer += dt;
    if (this.sendTimer >= SEND_INTERVAL) {
      this.sendTimer %= SEND_INTERVAL;
      const t = this.raceElapsed;
      if (this.link!.role === 'client') {
        this.link!.send({ type: 'race_state', t, car: encodeCar(this.player) });
      } else {
        this.link!.send({
          type: 'race_snap',
          t,
          cars: this.cars.map(encodeCar),
          status: this.cars.map(encodeStatus),
          world: this.itemSystem.worldState(),
        });
      }
    }
    if (this.link!.role === 'client' && performance.now() - this.lastNews > 2500) {
      this.lastNews = performance.now();
      hud.showBanner('Mất tín hiệu từ chủ phòng, đang chờ', '#ff8a78', 2.4);
    }
  }

  /** A message from another machine in the room. */
  receive(msg: RaceMessage, from: string) {
    if (!this.link || this.cars.length === 0) return;
    if (this.link.role === 'host') {
      const car = this.cars.find((c) => c.id === from && c.net);
      if (!car) return;
      if (msg.type === 'race_ready') this.waitingFor.delete(from);
      else if (msg.type === 'race_state' && this.raceStarted) decodeCar(car, msg.car, this.raceElapsed - msg.t);
      else if (msg.type === 'race_use') car.itemUseQueued = true;
      else if (msg.type === 'race_box' && this.raceStarted) this.itemSystem.claimBox(msg.i, car);
      return;
    }
    if (msg.type === 'race_go') this.beginCountdown(this.link.delay());
    else if (msg.type === 'race_event') this.play(msg.ev);
    else if (msg.type === 'race_snap') this.applySnapshot(msg);
  }

  private applySnapshot(msg: Extract<RaceMessage, { type: 'race_snap' }>) {
    this.lastNews = performance.now();
    // A phone that was still loading skips straight into the running race.
    if (this.waiting) this.beginCountdown(RACE_CONFIG.COUNTDOWN_SECONDS);
    if (!this.raceStarted) return;

    // Keep one shared clock, so lap and finish times are comparable.
    const late = this.link!.delay();
    const drift = msg.t + late - this.raceElapsed;
    this.raceElapsed += Math.abs(drift) > 0.5 ? drift : drift * 0.1;

    this.cars.forEach((car, i) => {
      if (car.net) decodeCar(car, msg.cars[i], late);
      const { heldItem, rouletteTimer } = car;
      decodeStatus(car, msg.status[i]);
      if (!car.isPlayer) return;
      if (rouletteTimer <= 0 && car.rouletteTimer > 0) this.audio.playItemPickup();
      if (car.heldItem && !heldItem) this.showItemWon(car.heldItem);
    });
    this.itemSystem.applyWorldState(msg.world, late);
  }

  /** Someone left mid-race: the computer drives their car home. */
  playerLeft(id: string) {
    this.waitingFor.delete(id);
    const car = this.cars.find((c) => c.id === id);
    if (!car || this.link?.role !== 'host') return;
    car.net = null;
    car.isHuman = false;
    this.emit({ e: 'banner', text: `${car.name} đã rời, máy lái thay`, color: '#f4f1ea' });
  }

  private showItemWon(item: RaceItemId) {
    this.audio.playItemLocked();
    this.hud?.showBanner(RACE_ITEMS[item].name, RACE_ITEMS[item].color, 1.5);
  }

  /** Host (or solo): play a moment here and on every other machine. */
  private emit(ev: RaceEvent) {
    if (this.link?.role === 'host') this.link.send({ type: 'race_event', ev });
    this.play(ev);
  }

  private play(ev: RaceEvent) {
    const isClient = this.link?.role === 'client';
    const audible = !this.finishShown;
    if (ev.e === 'boom') {
      if (audible) this.audio.playExplosion(this.loudness(ev.x, ev.z));
      // The blast travels with the car it hit, so the player sees it instead of driving out of it.
      const hit = this.cars.find((c) => Math.hypot(c.x - ev.x, c.z - ev.z) < 6);
      this.particles.emitBlast(ev.x, ev.y, ev.z, ev.color, 2.6 + ev.scale * 1.5, hit ? hit.vx * 0.6 : 0, hit ? hit.vz * 0.6 : 0);
      return;
    }
    if (ev.e === 'banner') {
      this.hud?.showBanner(ev.text, ev.color, 2.0);
      return;
    }

    const car = this.cars[ev.v];
    if (!car) return;
    if (ev.e === 'bolt') {
      if (audible) this.audio.playEmpThunder(this.loudness(car.x, car.z));
      this.particles.emitLightning(car.x + car.vx * 0.12, car.y, car.z + car.vz * 0.12, '#8cc4ff');
    } else if (ev.e === 'used') {
      if (car.isPlayer) this.playOwnItem(car, ev.item, isClient);
    } else if (!ev.blocked && !car.isPlayer) {
      if (isClient) car.hitFlashTimer = 0.3;
    } else if (car.isPlayer) {
      if (isClient && !ev.blocked) applyHitEffect(car, ev.item);
      if (!ev.blocked) this.screenShake = Math.max(this.screenShake, 0.72);
      if (ev.item === 'ram') return;
      if (ev.blocked) {
        this.audio.playBankSuccess();
        this.hud?.showBanner('Khiên đã chặn đòn', '#7ed3b2', 1.4);
      } else {
        this.hud?.showBanner(`Trúng ${RACE_ITEMS[ev.item].name}!`, '#ff8a78', 1.5);
      }
    }
  }

  private playOwnItem(car: RaceCarEntity, item: RaceItemId, isClient: boolean) {
    if (item === 'turbo' || item === 'triple_turbo' || item === 'star') {
      this.audio.playBoost();
      this.screenShake = Math.max(this.screenShake, 0.42);
      if (item === 'star') {
        car.spinTimer = 0;
        this.hud?.showBanner('Siêu Sao Vô Địch!', '#ffe39a', 2);
      } else if (isClient) {
        applyTurbo(car);
      }
    } else if (item === 'emp') {
      this.screenShake = Math.max(this.screenShake, 0.65);
    } else if (item === 'rocket' || item === 'apex_strike') {
      this.audio.playLaser();
    } else if (item === 'shield') {
      this.audio.playBankSuccess();
    } else if (item === 'oil_mine') {
      this.audio.playMortar();
    }
  }

  /** How loud something at this spot is to the player, 0..1. */
  private loudness(x: number, z: number): number {
    return 1 / (1 + Math.pow(Math.hypot(x - this.player.x, z - this.player.z) / 26, 2));
  }

  private updateDrivingSound(dt: number) {
    const p = this.player;
    this.scrapeTimer = Math.max(0, this.scrapeTimer - dt);
    if (this.playerWasAirborne && !p.airborne) this.audio.playLanding(Math.abs(p.speed) / 50);
    this.playerWasAirborne = p.airborne;

    const speed = Math.abs(p.speed);
    let slip = 0;
    if (p.driftDir !== 0) slip = 0.75;
    else if (p.spinTimer > 0 && speed > 6) slip = 1;
    else if (p.input.brake > 0.5 && p.speed > 22) slip = 0.6;
    else if (this.raceStarted && this.raceElapsed < 0.8 && p.input.throttle > 0.5) slip = 0.8;

    const rivals = this.cars
      .filter((c) => c !== p)
      .map((c) => {
        const dx = c.x - p.x;
        const dz = c.z - p.z;
        const distance = Math.hypot(dx, dz);
        // Screen right is the car's right-hand side.
        const pan = (-dx * Math.cos(p.yaw) + dz * Math.sin(p.yaw)) / Math.max(4, distance);
        return { distance, pan, speed: Math.abs(c.speed) };
      })
      .sort((a, b) => a.distance - b.distance)
      .slice(0, 2);

    this.audio.updateDriving(
      {
        speed,
        topSpeed: 62,
        throttle: p.input.throttle,
        boost: p.boostTimer > 0 || p.starTimer > 0,
        slip,
        scraping: this.scrapeTimer > 0 && speed > 5,
        airborne: p.airborne,
      },
      rivals
    );
  }

  /** Contact point of a rear tyre, following the slope and banking of the road. */
  private rearWheel(car: RaceCarEntity, side: number) {
    const s = this.track.samples[car.splineIdx];
    const yaw = car.yaw + car.spinAngle;
    const [fx, fz] = [Math.sin(yaw), Math.cos(yaw)];
    const dx = -fx * 1.6 + fz * side * 1.05;
    const dz = -fz * 1.6 - fx * side * 1.05;
    const along = dx * s.tangent.x + dz * s.tangent.z;
    const across = dx * s.right.x + dz * s.right.z;
    return { x: car.x + dx, y: car.y + along * s.tangent.y + across * s.right.y, z: car.z + dz };
  }

  private updateTyreFx(dt: number) {
    for (const car of this.cars) {
      const wasAirborne = this.airborneCars.has(car.id);
      if (car.airborne) {
        this.airborneCars.add(car.id);
        continue;
      }
      this.airborneCars.delete(car.id);
      if (Math.hypot(car.x - this.player.x, car.z - this.player.z) > 110) continue;
      if (wasAirborne) this.particles.emitDust(car.x, car.y, car.z, 10, car.vx, car.vz);

      const speed = Math.abs(car.speed);
      const spinning = car.spinTimer > 0 && speed > 8;
      const drifting = car.driftDir !== 0 && speed > 15;
      const braking = car.input.brake > 0.5 && car.speed > 22;
      const launching = this.raceElapsed < 1.1 && car.input.throttle > 0.5;
      const amount = spinning ? 1 : drifting ? 0.7 + Math.min(0.3, Math.abs(car.lateralVel) * 0.03) : launching ? 0.8 : braking ? 0.4 : 0;
      if (amount === 0) continue;
      const puffChance = dt * (car.isPlayer ? 42 : 22);
      for (const side of [-1, 1]) {
        const w = this.rearWheel(car, side);
        if (Math.random() < puffChance) this.particles.emitTyreSmoke(w.x, w.y, w.z, car.vx, car.vz, amount);
        this.particles.emitSkid(car.id + side, w.x, w.y, w.z, 0.46, 0.35 + amount * 0.25);
      }
    }
  }

  resetPlayerToTrack() {
    if (!this.player) return;
    const s = this.track.getSampleAtT(this.player.splineT);
    this.player.x = s.pos.x;
    this.player.y = s.pos.y + 0.5;
    this.player.z = s.pos.z;
    this.player.vx = 0;
    this.player.vy = 0;
    this.player.vz = 0;
    this.player.speed = 0;
    this.player.lateralVel = 0;
    this.player.yaw = Math.atan2(s.tangent.x, s.tangent.z);
    this.player.yawVel = 0;
    this.player.steerAngle = 0;
    this.player.spinTimer = 0;
    this.player.wrongWay = false;
  }

  private updateChaseCamera(camera: THREE.PerspectiveCamera, dt: number) {
    const p = this.player;
    const isBoost = p.boostTimer > 0 || p.starTimer > 0;
    const lookBack = p.input.rearView && !this.raceFinished;

    // Blend heading toward actual velocity direction when moving fast so drift slip is visibly felt!
    const velMag = Math.hypot(p.vx, p.vz);
    const velYaw = velMag > 8 ? Math.atan2(p.vx, p.vz) : p.yaw;
    let dVel = ((velYaw - p.yaw + Math.PI) % (Math.PI * 2)) - Math.PI;
    if (dVel < -Math.PI) dVel += Math.PI * 2;
    const blendedYaw = p.yaw + dVel * 0.42;
    const targetCamYaw = lookBack ? p.yaw + Math.PI : blendedYaw;

    if (!this.camInitialized) {
      this.camYawSmooth = targetCamYaw;
    } else {
      let diff = ((targetCamYaw - this.camYawSmooth + Math.PI) % (Math.PI * 2)) - Math.PI;
      if (diff < -Math.PI) diff += Math.PI * 2;
      const yawFollow = lookBack ? 18 : 6.5;
      this.camYawSmooth += diff * (1 - Math.exp(-yawFollow * dt));
    }

    const dist = isBoost ? 13.6 : 11.4;
    const height = isBoost ? 4.8 : 5.2;

    this.camDesiredPos.set(
      p.x - Math.sin(this.camYawSmooth) * dist,
      p.y + height,
      p.z - Math.cos(this.camYawSmooth) * dist
    );

    const lookAheadDist = lookBack ? -14 : 20;
    this.camDesiredLook.set(
      p.x + Math.sin(this.camYawSmooth) * lookAheadDist,
      p.y + 2.0,
      p.z + Math.cos(this.camYawSmooth) * lookAheadDist
    );

    if (!this.camInitialized) {
      this.camPosSmooth.copy(this.camDesiredPos);
      this.camLookSmooth.copy(this.camDesiredLook);
      this.camInitialized = true;
    } else {
      const followRate = lookBack ? 20 : 12.0;
      this.camPosSmooth.lerp(this.camDesiredPos, 1 - Math.exp(-followRate * dt));
      this.camLookSmooth.lerp(this.camDesiredLook, 1 - Math.exp(-15.0 * dt));
    }

    const shakeX = (Math.random() - 0.5) * this.screenShake;
    const shakeY = (Math.random() - 0.5) * this.screenShake;
    camera.position.set(
      this.camPosSmooth.x + shakeX,
      this.camPosSmooth.y + shakeY,
      this.camPosSmooth.z
    );
    camera.lookAt(this.camLookSmooth);

    // Dynamic FOV expansion when boosting
    const targetFov = isBoost ? 68 : 57;
    if (Math.abs(camera.fov - targetFov) > 0.05) {
      camera.fov = THREE.MathUtils.lerp(camera.fov, targetFov, dt * 6.5);
      camera.updateProjectionMatrix();
    }
  }

  cleanupCars() {
    for (const c of this.cars) {
      this.worldGroup.remove(c.rig.root);
      disposeGroupResources(c.rig.root);
    }
    this.cars = [];
  }

  cleanup() {
    this.link = null;
    this.cleanupCars();
    this.itemSystem.reset();
    this.worldGroup.visible = false;
  }
}
