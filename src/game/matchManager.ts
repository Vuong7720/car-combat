import * as THREE from 'three';
import {
  BOT_PROFILES,
  BOUNTY,
  CAR_SPECS,
  CarTypeId,
  MATCH,
  OVERDRIVE,
  PHYSICS,
  POWERUP_INFO,
  UPGRADE_OPTIONS,
  UpgradeOption,
} from '../config/constants';
import { buildChibiCar } from '../models/chibiCars';
import { ArenaProps } from '../models/props';
import { ArenaVisuals } from '../scene/arena';
import { FloatingUISystem } from '../scene/floatingUI';
import { ParticleSystem } from '../scene/particles';
import { SynthAudio } from '../audio/synthAudio';
import { HUDController } from '../ui/hud';
import { updateBotAI } from './ai';
import { HazardSystem } from './hazards';
import { stepPhysics } from './physics';
import { PowerupSystem } from './powerups';
import { CarEntity, KillFeedItem } from './types';
import { WeaponSystem } from './weapons';
import { vibrate } from '../utils/mobile';

const SPAWN_POINTS: [number, number][] = [
  [0, 82],
  [-112, -58],
  [112, -58],
  [-112, 58],
  [112, 58],
  [0, -82],
  [-68, 76],
  [68, -76],
];

export class MatchManager {
  cars: CarEntity[] = [];
  player!: CarEntity;
  timeRemaining: number = MATCH.DURATION;
  elapsed = 0;
  killFeed: KillFeedItem[] = [];
  screenShake = 0;
  private suddenDeathAnnounced = false;
  private finished = false;
  private pendingUpgradeChoices: UpgradeOption[] | null = null;

  constructor(
    private scene: THREE.Scene,
    private arena: ArenaVisuals,
    private props: ArenaProps,
    private particles: ParticleSystem,
    private weapons: WeaponSystem,
    private hazards: HazardSystem,
    private powerups: PowerupSystem,
    private audio: SynthAudio,
    private floatingUI: FloatingUISystem
  ) {}

  startMatch(playerCarType: CarTypeId) {
    this.cleanup();
    this.timeRemaining = MATCH.DURATION;
    this.elapsed = 0;
    this.killFeed = [];
    this.screenShake = 0;
    this.suddenDeathAnnounced = false;
    this.finished = false;
    this.pendingUpgradeChoices = null;
    this.powerups.reset();
    this.weapons.clear();

    // Create Player
    const pSpec = CAR_SPECS[playerCarType];
    this.player = this.createCarEntity(
      'player',
      'BẠN',
      true,
      playerCarType,
      pSpec.defaultColor,
      pSpec.accentColor,
      '01',
      SPAWN_POINTS[0][0],
      SPAWN_POINTS[0][1]
    );
    this.cars.push(this.player);

    // Create 6 AI Bots across all 4 classes
    const carTypes: CarTypeId[] = ['buggy', 'tank', 'monster', 'rc'];
    for (let i = 0; i < MATCH.BOT_COUNT; i++) {
      const prof = BOT_PROFILES[i % BOT_PROFILES.length];
      const botType = carTypes[(i + 1) % carTypes.length];
      const sp = SPAWN_POINTS[(i + 1) % SPAWN_POINTS.length];
      const bot = this.createCarEntity(
        `bot_${i}`,
        prof.name,
        false,
        botType,
        prof.color,
        prof.accent,
        prof.number,
        sp[0],
        sp[1]
      );
      this.cars.push(bot);
    }
  }

  cleanup() {
    for (const c of this.cars) {
      this.scene.remove(c.rig.root);
    }
    this.cars = [];
    this.floatingUI.clear();
  }

  private createCarEntity(
    id: string,
    name: string,
    isPlayer: boolean,
    type: CarTypeId,
    color: string,
    accentColor: string,
    numberStr: string,
    x: number,
    z: number
  ): CarEntity {
    const spec = CAR_SPECS[type];
    const rig = buildChibiCar(type, color, accentColor, numberStr);
    rig.root.position.set(x, 0, z);
    this.scene.add(rig.root);

    return {
      id,
      name,
      isPlayer,
      spec,
      color,
      accentColor,
      numberStr,
      x,
      y: 0,
      z,
      vx: 0,
      vz: 0,
      vy: 0,
      yaw: Math.atan2(-x, -z),
      aimYaw: Math.atan2(-x, -z),
      steerVisual: 0,
      squashTimer: 0,
      hp: spec.maxHp,
      maxHp: spec.maxHp,
      nitro: PHYSICS.MAX_NITRO,
      xp: 0,
      level: 1,
      nextLevelXp: 60,
      weaponLevel: 1,
      ramBonus: 1,
      speedMult: 1,
      nitroRegenMult: 1,
      alive: true,
      respawnTimer: 0,
      spawnShieldTimer: MATCH.SPAWN_SHIELD,
      hitFlashTimer: 0,
      stunTimer: 0,
      slowTimer: 0,
      fireCooldown: 0,
      mineCooldown: 0,
      sawTickCooldown: 0,
      arcPulseCooldown: 0,
      dashCooldown: 0,
      giantTimer: 0,
      reflectTimer: 0,
      bombRainTimer: 0,
      bombTickTimer: 0,
      kills: 0,
      deaths: 0,
      score: 0,
      cores: 0,
      bankedCores: 0,
      onOverdriveLane: false,
      isUsingNitro: false,
      extractProgress: 0,
      coreScoreAccum: 0,
      lastDamagedBy: new Map(),
      aiStuckTimer: 0,
      aiReverseTimer: 0,
      aiReverseDir: 1,
      aiStrafeSign: 1,
      aiStrafeTimer: 1.5,
      input: { moveX: 0, moveZ: 0, nitro: false, fire: false },
      rig,
    };
  }

  private addShake(amount: number) {
    this.screenShake = Math.min(1.4, Math.max(this.screenShake, amount));
  }

  private applyUpgrade(car: CarEntity, opt: UpgradeOption) {
    if (opt.id === 'weapon_up') {
      car.weaponLevel = Math.min(3, car.weaponLevel + 1);
      car.rig.setWeaponLevel(car.weaponLevel);
      this.particles.emitShockwaveRing(car.x, car.y + 0.5, car.z, '#ffe066', 9.0);
      this.particles.emitConfetti(car.x, car.y + 0.8, car.z, 18);
      if (car.isPlayer) {
        vibrate([25, 30, 40]);
        const tierName = car.spec.tierNames[car.weaponLevel - 1];
        this.floatingUI.spawnPopup(
          `TIẾN HÓA CẤP ${car.weaponLevel}: ${tierName.toUpperCase()}!`,
          car.x,
          car.y + 1.4,
          car.z,
          '#ffe066',
          1.35
        );
      }
    } else if (opt.id === 'max_hp') {
      car.maxHp = Math.round(car.maxHp * 1.22);
      car.hp = Math.min(car.maxHp, car.hp + car.maxHp * 0.45);
    } else if (opt.id === 'ram_spikes') {
      car.ramBonus += 0.45;
      car.rig.spikeBumper.visible = true;
    } else if (opt.id === 'nitro_speed') {
      car.speedMult += 0.12;
      car.nitroRegenMult += 0.35;
    }
  }

  pickPlayerUpgradeByIndex(idx: number, hud: HUDController) {
    if (!this.pendingUpgradeChoices) return;
    const opt = this.pendingUpgradeChoices[idx];
    if (!opt) return;
    this.applyUpgrade(this.player, opt);
    this.pendingUpgradeChoices = null;
    hud.hideUpgradeChoices();
  }

  private giveXP(car: CarEntity, amount: number, hud: HUDController) {
    car.xp += amount;
    while (car.xp >= car.nextLevelXp) {
      car.xp -= car.nextLevelXp;
      car.level++;
      car.nextLevelXp = Math.round(car.nextLevelXp * 1.35);

      // Pick 3 random upgrade cards (exclude weapon_up once maxed at Lv3, customize title/desc for car's next tier!)
      const pool = (
        car.weaponLevel >= 3
          ? UPGRADE_OPTIONS.filter((u) => u.id !== 'weapon_up')
          : UPGRADE_OPTIONS
      ).map((u) => {
        if (u.id === 'weapon_up' && car.weaponLevel < 3) {
          const nextLv = car.weaponLevel + 1;
          return {
            ...u,
            badge: `TIẾN HÓA CẤP ${nextLv}`,
            title: car.spec.tierNames[nextLv - 1],
            desc: car.spec.tierDescs[nextLv - 1],
          };
        }
        return u;
      });
      const shuffled = [...pool].sort(() => Math.random() - 0.5).slice(0, 3);
      if (car.isPlayer) {
        this.audio.playLevelUp();
        this.floatingUI.spawnPopup('LEVEL UP!', car.x, car.y + 1.0, car.z, '#ffe066', 1.25);
        this.particles.emitConfetti(car.x, car.y, car.z, 14);
        this.pendingUpgradeChoices = shuffled;
        hud.showUpgradeChoices(shuffled, (opt) => {
          this.applyUpgrade(car, opt);
          this.pendingUpgradeChoices = null;
        });
      } else {
        this.applyUpgrade(car, shuffled[0]);
      }
    }
  }

  private damageCar(
    victim: CarEntity,
    attackerId: string | null,
    dmg: number,
    knockX: number,
    knockZ: number,
    hud: HUDController
  ) {
    if (!victim.alive || victim.spawnShieldTimer > 0) return;

    victim.hp -= dmg;
    victim.hitFlashTimer = 0.085;

    // Show floating damage popup for notable hits involving player or close to player
    if (dmg >= 6 && (victim.isPlayer || attackerId === this.player.id)) {
      this.floatingUI.spawnPopup(
        `-${Math.round(dmg)}`,
        victim.x,
        victim.y,
        victim.z,
        victim.isPlayer ? '#ff3b5c' : '#ffe066',
        dmg >= 25 ? 1.15 : 0.85
      );
    }

    if (victim.giantTimer <= 0) {
      victim.vx += knockX / victim.spec.mass;
      victim.vz += knockZ / victim.spec.mass;
    }

    if (attackerId && attackerId !== victim.id) {
      victim.lastDamagedBy.set(attackerId, this.elapsed);
    }

    if (victim.hp <= 0) {
      this.killCar(victim, attackerId, hud);
    }
  }

  private killCar(victim: CarEntity, directAttackerId: string | null, hud: HUDController) {
    victim.alive = false;
    victim.hp = 0;
    victim.deaths++;
    victim.respawnTimer = MATCH.RESPAWN_DELAY;
    victim.rig.root.visible = false;

    this.particles.emitToyExplosion(victim.x, victim.y, victim.z, victim.color);
    this.particles.emitConfetti(victim.x, victim.y, victim.z, 20);
    this.floatingUI.spawnPopup('BOOM! KO', victim.x, victim.y + 1.0, victim.z, '#ff3b5c', 1.35);
    this.powerups.spawnXP(victim.x, victim.z, 4, 22);
    this.audio.playExplosion();
    this.audio.playCrowdCheer();
    this.arena.triggerCheer(2.6);

    // Drop 70% of carried Bounty Cores on death (min 1 if carrying any)
    const prevVictimCores = victim.cores;
    let droppedCores = 0;
    if (prevVictimCores > 0) {
      droppedCores = Math.max(1, Math.round(prevVictimCores * BOUNTY.CORE_DROP_RATIO));
      victim.cores = 0;
      victim.extractProgress = 0;
      this.powerups.spawnCores(victim.x, victim.z, droppedCores);
    }

    if (victim.isPlayer || Math.hypot(victim.x - this.player.x, victim.z - this.player.z) < 25) {
      this.addShake(0.75);
      if (victim.isPlayer) vibrate(65);
    }

    // Determine Killer (direct attacker, or most recent attacker within ASSIST_WINDOW)
    let killerId = directAttackerId;
    if (!killerId) {
      let bestTime = -1;
      for (const [aid, t] of victim.lastDamagedBy.entries()) {
        if (this.elapsed - t <= MATCH.ASSIST_WINDOW && t > bestTime) {
          bestTime = t;
          killerId = aid;
        }
      }
    }

    const killer = killerId ? this.cars.find((c) => c.id === killerId) : undefined;
    if (killer && killer.id !== victim.id) {
      killer.kills++;
      killer.score += MATCH.KILL_SCORE;
      // Award Bounty Cores + small Kill Sustain heal (+15% HP)
      const addedCores = Math.min(BOUNTY.MAX_CORES - killer.cores, BOUNTY.KILL_CORES);
      killer.cores += addedCores;
      killer.hp = Math.min(killer.maxHp, killer.hp + killer.maxHp * 0.15);

      if (prevVictimCores >= BOUNTY.MOST_WANTED_MIN_CORES) {
        hud.showAnnouncement(
          `CHẶN ĐẦU THÀNH CÔNG! ${killer.name} HẠ ${victim.name} (RƠI ${droppedCores} LÕI)`,
          2.8
        );
        this.killFeed.unshift({
          text: `${killer.name} chặn đầu ${victim.name} (rơi ${droppedCores} Lõi!)`,
          color: '#ffe066',
          timeLeft: 5.0,
        });
      } else {
        this.killFeed.unshift({
          text: `${killer.name} hạ gục ${victim.name} (+${addedCores} Lõi)`,
          color: killer.color,
          timeLeft: 4.5,
        });
      }
    } else {
      this.killFeed.unshift({
        text: `${victim.name} nổ tung bởi Đấu Trường!`,
        color: '#ff3b5c',
        timeLeft: 4.5,
      });
    }

    // Assists
    for (const [aid, t] of victim.lastDamagedBy.entries()) {
      if (aid !== killerId && this.elapsed - t <= MATCH.ASSIST_WINDOW) {
        const assister = this.cars.find((c) => c.id === aid);
        if (assister) assister.score += MATCH.ASSIST_SCORE;
      }
    }
    victim.lastDamagedBy.clear();
  }

  private respawnCar(car: CarEntity) {
    // Choose spawn point farthest from other alive cars
    let bestSp = SPAWN_POINTS[0];
    let bestMinDist = -1;
    for (const sp of SPAWN_POINTS) {
      let minD = Infinity;
      for (const other of this.cars) {
        if (!other.alive || other.id === car.id) continue;
        minD = Math.min(minD, Math.hypot(other.x - sp[0], other.z - sp[1]));
      }
      if (minD > bestMinDist) {
        bestMinDist = minD;
        bestSp = sp;
      }
    }

    car.x = bestSp[0];
    car.z = bestSp[1];
    car.y = 0;
    car.vx = 0;
    car.vz = 0;
    car.vy = 0;
    car.hp = car.maxHp;
    car.nitro = PHYSICS.MAX_NITRO;
    car.alive = true;
    car.spawnShieldTimer = MATCH.SPAWN_SHIELD;
    car.stunTimer = 0;
    car.slowTimer = 0;
    car.giantTimer = 0;
    car.reflectTimer = 0;
    car.bombRainTimer = 0;
    car.rig.root.visible = true;
    car.rig.root.position.set(car.x, 0, car.z);
  }

  update(
    dt: number,
    hud: HUDController,
    camera: THREE.PerspectiveCamera,
    autoAim: boolean,
    onMatchEnd: () => void
  ) {
    if (this.finished) return;

    this.elapsed += dt;
    this.timeRemaining = Math.max(0, this.timeRemaining - dt);
    this.screenShake = Math.max(0, this.screenShake - dt * 2.8);

    if (this.timeRemaining <= MATCH.FINAL_OVERDRIVE_TIME && !this.suddenDeathAnnounced) {
      this.suddenDeathAnnounced = true;
      hud.showAnnouncement('30 GIÂY CUỐI — FINAL OVERDRIVE: MỞ CẢ 2 TRẠM & x2 ĐIỂM NỘP LÕI!', 3.6);
    }

    if (this.timeRemaining <= 0) {
      this.finished = true;
      this.audio.updateEngine(false, 0, false);
      onMatchEnd();
      return;
    }

    // Decay kill feed
    for (let i = this.killFeed.length - 1; i >= 0; i--) {
      this.killFeed[i].timeLeft -= dt;
      if (this.killFeed[i].timeLeft <= 0) this.killFeed.splice(i, 1);
    }

    // Respawn timers
    for (const car of this.cars) {
      if (!car.alive) {
        car.respawnTimer -= dt;
        if (car.respawnTimer <= 0) {
          this.respawnCar(car);
        }
      }
    }

    // Passive Bounty Core score (+15 pts/sec per carried core) & identify Most Wanted
    let mostWanted: CarEntity | null = null;
    for (const car of this.cars) {
      if (!car.alive) continue;
      if (car.cores > 0) {
        car.coreScoreAccum += car.cores * BOUNTY.CORE_SCORE_PER_SEC * dt;
        if (car.coreScoreAccum >= 1) {
          const pts = Math.floor(car.coreScoreAccum);
          car.score += pts;
          car.coreScoreAccum -= pts;
        }
      }
      if (
        car.cores >= BOUNTY.MOST_WANTED_MIN_CORES &&
        (!mostWanted || car.cores > mostWanted.cores)
      ) {
        mostWanted = car;
      }
    }
    const mostWantedId = mostWanted ? mostWanted.id : null;

    // AI Bot Decisions
    const crateAvail = this.powerups.isCrateAvailable();
    const xpOrbs = this.powerups.getOrbPositions();
    const coreOrbs = this.powerups.getCorePositions();
    const extractionZones = this.powerups.getActiveExtractionZones();
    for (const car of this.cars) {
      if (!car.isPlayer) {
        updateBotAI(
          car,
          this.cars,
          this.props.electricTraps,
          xpOrbs,
          coreOrbs,
          crateAvail,
          extractionZones,
          mostWantedId,
          dt
        );
      }
    }

    // Auto-aim for player if toggled
    if (this.player.alive && autoAim) {
      this.player.input.fire = true;
      this.player.input.aimWorldX = undefined;
      this.player.input.aimWorldZ = undefined;
    }

    // Physics
    stepPhysics(this.cars, this.props.bumpers, this.props.sweepers, dt, this.elapsed, {
      onBumperHit: (car, x, z) => {
        this.particles.emitSparks(x, 1.0, z, 10, '#00f5d4');
        this.audio.playBoing();
        if (car.isPlayer) this.addShake(0.32);
      },
      onWallBounce: (car, impactSpeed) => {
        this.particles.emitSparks(car.x, 0.8, car.z, 5, '#ffe066');
        if (car.isPlayer && impactSpeed > 12) this.audio.playCrash();
      },
      onDriftSmoke: (car) => {
        this.particles.emitDriftSmoke(car.x, car.y, car.z, car.input.nitro);
        if (Math.random() < 0.45) {
          this.particles.emitSkidMark(car.x, car.z, car.yaw);
        }
      },
      onNitroAbility: (car) => {
        if (car.spec.id === 'tank') {
          // Tank Lv3: Nitro Shockwave blast
          car.dashCooldown = 2.6;
          this.particles.emitShockwaveRing(car.x, 0.3, car.z, '#ff9f1c', 13);
          this.audio.playExplosion();
          if (car.isPlayer) this.addShake(0.45);
          for (const other of this.cars) {
            if (other.id === car.id || !other.alive) continue;
            const dx = other.x - car.x;
            const dz = other.z - car.z;
            const d = Math.hypot(dx, dz);
            if (d < 13 && d > 0.01) {
              this.damageCar(other, car.id, 26, (dx / d) * 24, (dz / d) * 24, hud);
            }
          }
        } else if (car.spec.id === 'rc') {
          // RC Lv3: Electric Dash burst
          car.dashCooldown = 2.2;
          const fx = Math.sin(car.yaw);
          const fz = Math.cos(car.yaw);
          car.vx += fx * 26;
          car.vz += fz * 26;
          this.particles.emitShockwaveRing(car.x, 0.4, car.z, '#00f5d4', 7.5);
          this.audio.playLaser();
          for (const other of this.cars) {
            if (other.id === car.id || !other.alive) continue;
            const d = Math.hypot(other.x - car.x, other.z - car.z);
            if (d < 6.5) {
              other.stunTimer = Math.max(other.stunTimer, 0.55);
              this.damageCar(other, car.id, 24, fx * 14, fz * 14, hud);
            }
          }
        }
      },
      onCarCollide: (a, b, impactSpeed, x, z) => {
        this.particles.emitSparks(x, 0.9, z, 8, '#ffe066');
        if (a.isPlayer || b.isPlayer) {
          this.audio.playCrash();
          this.addShake(Math.min(0.45, impactSpeed * 0.015));
          vibrate(14);
        }
        // Ramming damage (boosted by Nitro charge trade-off)
        const speedFactor = Math.min(2.2, impactSpeed / 14);
        const aRamDmg =
          PHYSICS.RAM_BASE_DAMAGE *
          speedFactor *
          a.ramBonus *
          (a.isUsingNitro ? OVERDRIVE.NITRO_RAM_MULT : 1) *
          (a.giantTimer > 0 ? 2.1 : 1) *
          (a.spec.id === 'tank' && a.weaponLevel >= 2 ? 1.45 : 1);
        const bRamDmg =
          PHYSICS.RAM_BASE_DAMAGE *
          speedFactor *
          b.ramBonus *
          (b.isUsingNitro ? OVERDRIVE.NITRO_RAM_MULT : 1) *
          (b.giantTimer > 0 ? 2.1 : 1) *
          (b.spec.id === 'tank' && b.weaponLevel >= 2 ? 1.45 : 1);

        const dx = b.x - a.x;
        const dz = b.z - a.z;
        const d = Math.hypot(dx, dz) || 1;
        this.damageCar(b, a.id, aRamDmg, (dx / d) * 10, (dz / d) * 10, hud);
        this.damageCar(a, b.id, bRamDmg, (-dx / d) * 10, (-dz / d) * 10, hud);
      },
    });

    // Weapons
    this.weapons.update(dt, this.cars, {
      onDamage: (victim, attackerId, dmg, kx, kz) => {
        this.particles.emitSparks(victim.x, victim.y + 0.8, victim.z, 5, '#ff4d6d');
        this.damageCar(victim, attackerId, dmg, kx, kz, hud);
      },
      onExplosion: (x, y, z, color, scale) => {
        this.particles.emitShockwaveRing(x, y, z, color, scale);
        this.particles.emitSparks(x, y, z, 10, color);
        if (Math.hypot(x - this.player.x, z - this.player.z) < 22) {
          this.addShake(0.45);
        }
      },
      onMuzzleFlash: (x, y, z, yaw, color, scale) => {
        this.particles.emitMuzzleFlash(x, y, z, yaw, color, scale);
      },
      onTrail: (x, y, z, color, scale, life, additive) => {
        this.particles.emitTrailPuff(x, y, z, color, scale, life, additive);
      },
      onSound: (kind) => {
        if (kind === 'shoot_bullet') this.audio.playBullet();
        else if (kind === 'shoot_laser') this.audio.playLaser();
        else if (kind === 'shoot_mortar') this.audio.playMortar();
        else if (kind === 'explosion') this.audio.playExplosion();
        else if (kind === 'saw') this.audio.playSaw();
      },
    });

    // Hazards (Spring Pads & Electric Traps — no shrinking ring!)
    this.hazards.update(
      dt,
      this.cars,
      this.props.springPads,
      this.props.electricTraps,
      {
        onSpringLaunch: (car) => {
          this.particles.emitShockwaveRing(car.x, 0.1, car.z, '#ff9f1c', 5.5);
          this.audio.playBoing();
        },
        onTrapHit: (car) => {
          this.particles.emitSparks(car.x, 0.8, car.z, 12, '#00f5d4');
          this.damageCar(car, null, 22, 0, 0, hud);
        },
      }
    );

    // Powerups, Bounty Cores, Extraction Zones & XP
    const isFinalOverdrive = this.timeRemaining <= MATCH.FINAL_OVERDRIVE_TIME;
    this.powerups.update(dt, this.elapsed, this.timeRemaining, this.cars, {
      onXPPickup: (car, amt) => this.giveXP(car, amt, hud),
      onCorePickup: (car) => {
        if (car.cores < BOUNTY.MAX_CORES) {
          car.cores++;
          if (car.isPlayer) {
            this.audio.playLevelUp();
            this.floatingUI.spawnPopup('+1 LÕI!', car.x, car.y + 1.0, car.z, '#00f5d4', 1.15);
          }
        }
      },
      onExtractionOpen: (label, duration) => {
        hud.showAnnouncement(`TRẠM THU HỒI MỞ: ${label} (${duration}s) — MANG LÕI VỀ NỘP!`, 3.0);
      },
      onExtractTick: (car, ratio) => {
        if (car.isPlayer) {
          this.audio.playExtractTick(ratio);
        }
      },
      onExtractComplete: (car) => {
        const count = car.cores;
        if (count <= 0) return;
        const comboBonus = count >= BOUNTY.CORE_COMBO_THRESHOLD ? BOUNTY.CORE_COMBO_BONUS : 0;
        const overdriveMult = isFinalOverdrive ? 2 : 1;
        const bankedScore = (count * BOUNTY.CORE_BANK_VALUE + comboBonus) * overdriveMult;
        car.score += bankedScore;
        car.bankedCores += count;
        car.cores = 0;
        car.hp = Math.min(car.maxHp, car.hp + car.maxHp * BOUNTY.EXTRACTION_HEAL_RATIO);

        this.particles.emitConfetti(car.x, car.y, car.z, 24);
        this.floatingUI.spawnPopup(
          `+${bankedScore} ĐIỂM${overdriveMult > 1 ? ' (x2!)' : '!'}`,
          car.x,
          car.y + 1.2,
          car.z,
          '#00f5d4',
          1.45
        );
        if (car.isPlayer) {
          this.audio.playBankSuccess();
          vibrate([20, 25, 35]);
          hud.showAnnouncement(
            `NỘP THÀNH CÔNG ${count} LÕI (+${bankedScore} ĐIỂM${overdriveMult > 1 ? ' x2' : ''} & +40% HP)!`,
            2.8
          );
        }
        this.killFeed.unshift({
          text: `${car.name} nộp ${count} Lõi (+${bankedScore} điểm)`,
          color: '#00f5d4',
          timeLeft: 4.5,
        });
      },
      onPowerupSpawnSoon: () => hud.showAnnouncement('THÙNG LÕI SẮP RƠI GIỮA SÂN!', 2.6),
      onPowerupSpawned: () => {},
      onPowerupPickup: (car, type) => {
        const info = POWERUP_INFO[type];
        const addedCores = Math.min(BOUNTY.MAX_CORES - car.cores, BOUNTY.CRATE_CORES);
        car.cores += addedCores;
        hud.showAnnouncement(
          `${car.name} NHẬN: ${info.label}${addedCores > 0 ? ` (+${addedCores} LÕI)` : ''}`,
          2.4
        );
        this.audio.playLevelUp();
      },
      onSpawnBomb: (ownerId, bx, bz) => this.weapons.spawnBombDrop(ownerId, bx, bz),
      onEMPBlast: (owner) => {
        this.particles.emitShockwaveRing(owner.x, 0.2, owner.z, '#7209b7', 22);
        this.audio.playExplosion();
        for (const other of this.cars) {
          if (other.id === owner.id || !other.alive) continue;
          if (Math.hypot(other.x - owner.x, other.z - owner.z) < 16) {
            other.stunTimer = Math.max(other.stunTimer, 2.0);
            this.damageCar(other, owner.id, 18, 0, 0, hud);
          }
        }
      },
    });

    // Update Arena, Props, Particles, FloatingUI, Audio, LED Board, HUD
    const activeExtracts = this.powerups.getActiveExtractionZones();
    this.props.update(dt, this.elapsed);
    this.arena.update(
      dt,
      this.elapsed,
      this.powerups.getCountdown(),
      mostWanted ? mostWanted.color : null
    );
    this.particles.update(dt);
    this.floatingUI.update(dt, this.elapsed, this.cars, this.player, mostWantedId);

    const pSpd = Math.hypot(this.player.vx, this.player.vz);
    this.audio.updateEngine(this.player.alive, pSpd, this.player.input.nitro);

    const sorted = [...this.cars].sort((a, b) => b.score - a.score || b.kills - a.kills);
    const leader = sorted[0];
    const sec = Math.max(0, Math.ceil(this.timeRemaining));
    const timeStr = `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')}`;
    const ledBanner =
      sec <= MATCH.FINAL_OVERDRIVE_TIME
        ? 'FINAL OVERDRIVE — CẢ 2 TRẠM MỞ & x2 ĐIỂM!'
        : mostWanted
        ? `TRUY NÃ: ${mostWanted.name} (${mostWanted.cores} LÕI)`
        : activeExtracts.length > 0
        ? `TRẠM THU HỒI MỞ: ${activeExtracts[0].label}`
        : 'APEX BOUNTY CIRCUIT LIVE';
    this.arena.ledBoard.update(timeStr, leader.name, leader.score, sec <= MATCH.FINAL_OVERDRIVE_TIME, ledBanner);

    hud.update(
      this.player,
      this.cars,
      this.timeRemaining,
      this.killFeed,
      this.powerups.isCrateAvailable(),
      activeExtracts,
      mostWanted,
      camera,
      autoAim,
      this.audio.isMuted()
    );
  }
}
