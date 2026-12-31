import * as THREE from 'three';
import { SynthAudio } from '../audio/synthAudio';
import { BOT_PROFILES, CAR_SPECS, CarTypeId } from '../config/constants';
import { buildChibiCar } from '../models/chibiCars';
import { ParticleSystem } from '../scene/particles';
import { updateRaceAI } from './raceAI';
import { RACE_CAR_SPECS, RACE_CONFIG, RACE_ITEMS } from './raceConstants';
import { createAlpineEnvironment } from './alpineEnvironment';
import { createNeonCanyonEnvironment } from './cyberEnvironment';
import { disposeGroupResources } from './disposeGroup';
import { createSunsetBayEnvironment, RaceEnvironmentVisuals } from './environment';
import { carColors, recordLap, recordRace } from '../game/progress';
import { formatRaceTime, RaceHUDController, RaceResult } from './raceHUD';
import { RaceItemSystem } from './raceItems';
import { stepRacePhysics } from './racePhysics';
import { createRaceTrackVisuals, RaceTrackVisuals } from './trackMesh';
import { RaceTrackSpline } from './trackSpline';
import { RaceCarEntity, RaceTrackId } from './raceTypes';

/** Same colours as the drift meter in the HUD. */
const DRIFT_COLORS = { 1: '#8cc4ff', 2: '#ffb238', 3: '#cda6ff' } as const;

export class RaceManager {
  private airborneCars = new Set<string>();
  private playerWasAirborne = false;
  private scrapeTimer = 0;
  readonly worldGroup = new THREE.Group();
  track!: RaceTrackSpline;
  currentTrackId: RaceTrackId = 'sunset_bay';
  private trackVisuals!: RaceTrackVisuals;
  private envVisuals!: RaceEnvironmentVisuals;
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

  loadTrack(trackId: RaceTrackId) {
    if (this.trackLoaded && this.currentTrackId === trackId) return;

    if (this.trackLoaded) {
      this.cleanupCars();
      this.worldGroup.remove(this.envVisuals.group);
      this.worldGroup.remove(this.trackVisuals.group);
      this.worldGroup.remove(this.itemSystem.group);
      this.envVisuals.dispose();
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
    this.itemSystem = new RaceItemSystem(this.track);

    this.worldGroup.add(this.envVisuals.group);
    this.worldGroup.add(this.trackVisuals.group);
    this.worldGroup.add(this.itemSystem.group);
    this.trackLoaded = true;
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
    this.cleanupCars();
    this.itemSystem.reset();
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

    const carTypes: CarTypeId[] = ['buggy', 'rc', 'monster', 'tank'];

    // Build 8-car starting grid (2 columns x 4 rows right behind Start/Finish line)
    // Player starts in P6 for exciting overtakes right off the line!
    const roster: {
      id: string;
      name: string;
      isPlayer: boolean;
      carType: CarTypeId;
      color: string;
      accent: string;
      numberStr: string;
    }[] = [];

    for (let i = 0; i < 7; i++) {
      const bot = BOT_PROFILES[i];
      const ct = carTypes[i % carTypes.length];
      roster.push({
        id: `race_bot_${i}`,
        name: bot.name,
        isPlayer: false,
        carType: ct,
        color: bot.color,
        accent: bot.accent,
        numberStr: bot.number,
      });
    }

    const paint = carColors(playerCarType);
    roster.splice(5, 0, {
      id: 'race_player',
      name: playerName || 'TAY ĐUA 01',
      isPlayer: true,
      carType: playerCarType,
      color: paint.color,
      accent: paint.accent,
      numberStr: '01',
    });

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
      rig.turretGroup.visible = false;
      rig.root.position.copy(pos);
      rig.bodyGroup.rotation.y = yaw;
      this.worldGroup.add(rig.root);

      const car: RaceCarEntity = {
        id: entry.id,
        name: entry.name,
        isPlayer: entry.isPlayer,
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

    // 1. Countdown 3 - 2 - 1 - GO!
    let countdownText = '';
    if (!this.raceStarted) {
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
    if (this.raceStarted) {
      updateRaceAI(
        this.cars,
        this.cars,
        this.player,
        this.track,
        this.itemSystem.getActiveMines(),
        dt
      );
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
    this.itemSystem.update(this.cars, dt, this.raceElapsed, this.raceStarted, {
      onItemPickup: (car) => {
        if (car.isPlayer) this.audio.playItemPickup();
      },
      onItemLocked: (car, item) => {
        if (car.isPlayer) {
          this.audio.playItemLocked();
          const meta = RACE_ITEMS[item];
          hud.showBanner(meta.name, meta.color, 1.5);
        }
      },
      onItemUsed: (car, item) => {
        if (!car.isPlayer) return;
        if (item === 'turbo' || item === 'triple_turbo' || item === 'star') {
          this.audio.playBoost();
          this.screenShake = Math.max(this.screenShake, 0.42);
        } else if (item === 'emp') {
          this.screenShake = Math.max(this.screenShake, 0.65);
        } else if (item === 'rocket' || item === 'apex_strike') {
          this.audio.playLaser();
        } else if (item === 'shield') {
          this.audio.playBankSuccess();
        } else if (item === 'oil_mine') {
          this.audio.playMortar();
        }
      },
      onCarHitByItem: (victim, _attacker, item, blocked) => {
        if (victim.isPlayer) {
          if (blocked) {
            this.audio.playBankSuccess();
            hud.showBanner('Khiên đã chặn đòn', '#7ed3b2', 1.4);
          } else {
            this.screenShake = Math.max(this.screenShake, 0.72);
            const meta = RACE_ITEMS[item];
            hud.showBanner(`Trúng ${meta.name}!`, '#ff8a78', 1.5);
          }
        }
      },
      onExplosionFx: (x, y, z, color, scale) => {
        // The blast travels with the car it hit, so the player sees it instead of driving out of it.
        this.audio.playExplosion(this.loudness(x, z));
        const hit = this.cars.find((c) => Math.hypot(c.x - x, c.z - z) < 6);
        this.particles.emitBlast(x, y, z, color, 2.6 + scale * 1.5, hit ? hit.vx * 0.6 : 0, hit ? hit.vz * 0.6 : 0);
      },
      onLightningFx: (victim) => {
        this.audio.playEmpThunder(this.loudness(victim.x, victim.z));
        this.particles.emitLightning(victim.x + victim.vx * 0.12, victim.y, victim.z + victim.vz * 0.12, '#8cc4ff');
      },
      onProjectileTrail: (x, y, z, cold) => {
        this.particles.emitTrailPuff(x, y, z, cold ? '#8cc4ff' : '#ff9a3c', 0.6, 0.16, true);
        this.particles.emitTrailPuff(x, y, z, '#cfcac6', 0.5, 0.4, false);
      },
      onBanner: (text, color) => {
        hud.showBanner(text, color, 2.0);
      },
    });

    // Celebration fireworks at finish gantry once player finishes
    if (this.raceFinished) {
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
        onFinishCallback();
        return;
      }
    }

    // 5. Engine Audio
    this.updateDrivingSound(dt);

    // 6. Chase Camera with Dynamic FOV & Rear-View Support
    this.updateChaseCamera(camera, dt);
    this.envVisuals.update(dt, nowTime, camera.position);

    // 7. Update HUD
    hud.update(this.player, this.cars, this.raceElapsed, countdownText);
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
    this.cleanupCars();
    this.itemSystem.reset();
    this.worldGroup.visible = false;
  }
}
