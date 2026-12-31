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
import {
  LobbyPlayer,
  MultiplayerRoom,
  NET_FLAG_ALIVE,
  NET_FLAG_GIANT,
  NET_FLAG_HIT_FLASH,
  NET_FLAG_NITRO,
  NET_FLAG_OVERDRIVE,
  NET_FLAG_REFLECT,
  NET_FLAG_SPAWN_SHIELD,
  NET_FLAG_SPIKES,
  NetCarTuple,
  NetFxEvent,
  NetRole,
  NetSnapshot,
  RosterEntry,
} from '../net/multiplayer';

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

const HUMAN_PALETTE: [string, string][] = [
  ['#e61c3d', '#ffbe0b'],
  ['#00f5d4', '#38bdf8'],
  ['#f59e0b', '#ffffff'],
  ['#a855f7', '#f472b6'],
  ['#10b981', '#ffe066'],
  ['#3b82f6', '#7dd3fc'],
  ['#fb7185', '#fef08a'],
  ['#fb923c', '#ffffff'],
];

function shortestAngleDiff(from: number, to: number): number {
  let diff = ((to - from + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return diff;
}

export class MatchManager {
  cars: CarEntity[] = [];
  player!: CarEntity;
  role: NetRole = 'solo';
  timeRemaining: number = MATCH.DURATION;
  elapsed = 0;
  killFeed: KillFeedItem[] = [];
  screenShake = 0;
  private suddenDeathAnnounced = false;
  private finished = false;
  private pendingUpgradeChoices: UpgradeOption[] | null = null;
  private remotePendingUpgrades = new Map<string, UpgradeOption[]>();
  private net: MultiplayerRoom | null = null;
  private snapshotAccum = 0;
  private latestSnapshot: NetSnapshot | null = null;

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

  setMultiplayer(net: MultiplayerRoom | null) {
    this.net = net;
  }

  buildMultiplayerRoster(lobbyPlayers: LobbyPlayer[]): RosterEntry[] {
    const roster: RosterEntry[] = [];
    const totalSlots = MATCH.BOT_COUNT + 1; // 8 cars

    // 1. Add all human players first
    for (let i = 0; i < Math.min(lobbyPlayers.length, totalSlots); i++) {
      const lp = lobbyPlayers[i];
      const sp = SPAWN_POINTS[i % SPAWN_POINTS.length];
      const [c1, c2] =
        i === 0
          ? [CAR_SPECS[lp.carType].defaultColor, CAR_SPECS[lp.carType].accentColor]
          : HUMAN_PALETTE[i % HUMAN_PALETTE.length];
      roster.push({
        id: lp.id,
        name: lp.name,
        carType: lp.carType,
        isHuman: true,
        color: c1,
        accentColor: c2,
        numberStr: String(i + 1).padStart(2, '0'),
        spawnX: sp[0],
        spawnZ: sp[1],
      });
    }

    // 2. Auto-fill remaining slots with AI bots up to 8 cars
    const carTypes: CarTypeId[] = ['buggy', 'tank', 'monster', 'rc'];
    let botIdx = 0;
    while (roster.length < totalSlots) {
      const slot = roster.length;
      const prof = BOT_PROFILES[botIdx % BOT_PROFILES.length];
      const sp = SPAWN_POINTS[slot % SPAWN_POINTS.length];
      roster.push({
        id: `bot_${botIdx}`,
        name: prof.name,
        carType: carTypes[(botIdx + 1) % carTypes.length],
        isHuman: false,
        color: prof.color,
        accentColor: prof.accent,
        numberStr: String(slot + 1).padStart(2, '0'),
        spawnX: sp[0],
        spawnZ: sp[1],
      });
      botIdx++;
    }

    return roster;
  }

  startMatch(playerCarType: CarTypeId, playerName = 'BẠN') {
    const roster = this.buildMultiplayerRoster([
      { id: 'player', name: playerName, carType: playerCarType, isHost: true },
    ]);
    this.startMatchFromRoster(roster, 'solo', 'player');
  }

  startMatchFromRoster(roster: RosterEntry[], role: NetRole, localPlayerId: string) {
    this.cleanup();
    this.role = role;
    this.timeRemaining = MATCH.DURATION;
    this.elapsed = 0;
    this.killFeed = [];
    this.screenShake = 0;
    this.suddenDeathAnnounced = false;
    this.finished = false;
    this.pendingUpgradeChoices = null;
    this.remotePendingUpgrades.clear();
    this.snapshotAccum = 0;
    this.latestSnapshot = null;
    this.powerups.reset();
    this.weapons.clear();

    for (const r of roster) {
      const isLocal = r.id === localPlayerId;
      const car = this.createCarEntity(
        r.id,
        r.name,
        isLocal,
        r.isHuman,
        r.carType,
        r.color,
        r.accentColor,
        r.numberStr,
        r.spawnX,
        r.spawnZ
      );
      this.cars.push(car);
      if (isLocal) {
        this.player = car;
      }
    }
    if (!this.player && this.cars.length > 0) {
      this.player = this.cars[0];
      this.player.isPlayer = true;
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
    isHuman: boolean,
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
      isHuman,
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
      this.particles.emitShockwaveRing(car.x, car.y + 0.5, car.z, '#ffd489', 9.0);
      this.particles.emitConfetti(car.x, car.y + 0.8, car.z, 18);
      if (car.isPlayer) {
        vibrate([25, 30, 40]);
        const tierName = car.spec.tierNames[car.weaponLevel - 1];
        this.floatingUI.spawnPopup(
          `TIẾN HÓA CẤP ${car.weaponLevel}: ${tierName.toUpperCase()}!`,
          car.x,
          car.y + 1.4,
          car.z,
          '#ffd489',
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
    if (this.role === 'client') {
      this.net?.sendClientUpgradePick(idx);
    } else {
      this.applyUpgrade(this.player, opt);
    }
    this.pendingUpgradeChoices = null;
    hud.hideUpgradeChoices();
  }

  applyRemoteUpgradePick(playerId: string, idx: number) {
    if (this.role !== 'host') return;
    const opts = this.remotePendingUpgrades.get(playerId);
    const car = this.cars.find((c) => c.id === playerId);
    if (!opts || !car) return;
    const chosen = opts[idx] ?? opts[0];
    if (chosen) {
      this.applyUpgrade(car, chosen);
    }
    this.remotePendingUpgrades.delete(playerId);
  }

  receiveClientUpgradeOffer(options: UpgradeOption[], hud: HUDController) {
    this.audio.playLevelUp();
    this.floatingUI.spawnPopup('LEVEL UP!', this.player.x, this.player.y + 1.0, this.player.z, '#ffd489', 1.25);
    this.particles.emitConfetti(this.player.x, this.player.y, this.player.z, 14);
    this.pendingUpgradeChoices = options;
    hud.showUpgradeChoices(options, (opt) => {
      const idx = options.indexOf(opt);
      this.net?.sendClientUpgradePick(Math.max(0, idx));
      this.pendingUpgradeChoices = null;
    });
  }

  /** How loud something at this spot is to the player, 0..1. */
  private loudness(x: number, z: number): number {
    if (!this.player) return 0.5;
    return 1 / (1 + Math.pow(Math.hypot(x - this.player.x, z - this.player.z) / 30, 2));
  }

  private updateDrivingSound(nitro: boolean) {
    const p = this.player;
    if (!p.alive) {
      this.audio.stopDriving();
      return;
    }
    const speed = Math.hypot(p.vx, p.vz);
    const sideways = speed > 6 ? Math.abs(Math.sin(Math.atan2(p.vx, p.vz) - p.yaw)) : 0;
    this.audio.updateDriving({
      speed,
      topSpeed: 34,
      throttle: Math.min(1, Math.hypot(p.input.moveX, p.input.moveZ)),
      boost: nitro && p.nitro > 2,
      slip: Math.max(0, sideways - 0.25) * 0.8,
      scraping: false,
      airborne: p.y > 0.5,
    });
  }

  receiveSnapshot(snap: NetSnapshot) {
    this.latestSnapshot = snap;
  }

  receiveFx(ev: NetFxEvent, hud: HUDController) {
    if (ev.fx === 'explosion') {
      this.particles.emitBlast(ev.x, ev.y, ev.z, ev.color, ev.scale * 0.55);
      this.audio.playExplosion(this.loudness(ev.x, ev.z));
      if (this.player && Math.hypot(ev.x - this.player.x, ev.z - this.player.z) < 25) {
        this.addShake(0.42);
      }
    } else if (ev.fx === 'toy_ko') {
      this.particles.emitToyExplosion(ev.x, ev.y, ev.z, ev.color);
      this.audio.playExplosion();
      this.audio.playCrowdCheer();
      this.arena.triggerCheer(2.2);
      if (this.player && Math.hypot(ev.x - this.player.x, ev.z - this.player.z) < 25) {
        this.addShake(0.7);
      }
    } else if (ev.fx === 'popup') {
      this.floatingUI.spawnPopup(ev.text, ev.x, ev.y, ev.z, ev.color, ev.scale);
    } else if (ev.fx === 'banner') {
      hud.showAnnouncement(ev.text, ev.duration);
    } else if (ev.fx === 'muzzle') {
      this.particles.emitMuzzleFlash(ev.x, ev.y, ev.z, ev.yaw, ev.color, ev.scale);
    } else if (ev.fx === 'sound') {
      if (ev.kind === 'bullet') this.audio.playBullet();
      else if (ev.kind === 'laser') this.audio.playLaser();
      else if (ev.kind === 'mortar') this.audio.playMortar();
      else if (ev.kind === 'explosion') this.audio.playExplosion();
      else if (ev.kind === 'saw') this.audio.playSaw();
      else if (ev.kind === 'boing') this.audio.playBoing();
      else if (ev.kind === 'crash') this.audio.playCrash();
      else if (ev.kind === 'levelup') this.audio.playLevelUp();
      else if (ev.kind === 'bank') this.audio.playBankSuccess();
    }
  }

  private giveXP(car: CarEntity, amount: number, hud: HUDController) {
    car.xp += amount;
    while (car.xp >= car.nextLevelXp) {
      car.xp -= car.nextLevelXp;
      car.level++;
      car.nextLevelXp = Math.round(car.nextLevelXp * 1.35);

      // Always guarantee Weapon Evolution card in slot #1 while weaponLevel < 3!
      let choices: UpgradeOption[];
      if (car.weaponLevel < 3) {
        const nextLv = car.weaponLevel + 1;
        const baseWeaponOpt = UPGRADE_OPTIONS.find((u) => u.id === 'weapon_up')!;
        const weaponEvoCard: UpgradeOption = {
          ...baseWeaponOpt,
          badge: `Tiến hóa vũ khí cấp ${nextLv}`,
          title: car.spec.tierNames[nextLv - 1],
          desc: car.spec.tierDescs[nextLv - 1],
          color: '#ffd489',
        };
        const others = UPGRADE_OPTIONS.filter((u) => u.id !== 'weapon_up')
          .sort(() => Math.random() - 0.5)
          .slice(0, 2);
        choices = [weaponEvoCard, ...others];
      } else {
        choices = UPGRADE_OPTIONS.filter((u) => u.id !== 'weapon_up')
          .sort(() => Math.random() - 0.5)
          .slice(0, 3);
      }

      if (car.isPlayer) {
        this.audio.playLevelUp();
        this.floatingUI.spawnPopup('LEVEL UP!', car.x, car.y + 1.0, car.z, '#ffd489', 1.25);
        this.particles.emitConfetti(car.x, car.y, car.z, 14);
        this.pendingUpgradeChoices = choices;
        hud.showUpgradeChoices(choices, (opt) => {
          this.applyUpgrade(car, opt);
          this.pendingUpgradeChoices = null;
        });
      } else if (car.isHuman && this.role === 'host') {
        this.remotePendingUpgrades.set(car.id, choices);
        this.net?.hostSendUpgradeOffer(car.id, choices);
      } else {
        this.applyUpgrade(car, choices[0]);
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
        victim.isPlayer ? '#ff6250' : '#ffd489',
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
    this.floatingUI.spawnPopup('BOOM! KO', victim.x, victim.y + 1.0, victim.z, '#ff6250', 1.35);
    this.net?.hostBroadcastFx({ fx: 'toy_ko', x: victim.x, y: victim.y, z: victim.z, color: victim.color });
    this.net?.hostBroadcastFx({
      fx: 'popup',
      text: 'BOOM! KO',
      x: victim.x,
      y: victim.y + 1.0,
      z: victim.z,
      color: '#ff6250',
      scale: 1.35,
    });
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
      // Award Bounty Cores + small Kill Sustain heal (+15% HP) + direct Kill XP (+35 XP)
      const addedCores = Math.min(BOUNTY.MAX_CORES - killer.cores, BOUNTY.KILL_CORES);
      killer.cores += addedCores;
      killer.hp = Math.min(killer.maxHp, killer.hp + killer.maxHp * 0.15);
      this.giveXP(killer, 35, hud);

      if (prevVictimCores >= BOUNTY.MOST_WANTED_MIN_CORES) {
        hud.showAnnouncement(
          `CHẶN ĐẦU THÀNH CÔNG! ${killer.name} HẠ ${victim.name} (RƠI ${droppedCores} LÕI)`,
          2.8
        );
        this.killFeed.unshift({
          text: `${killer.name} chặn đầu ${victim.name} (rơi ${droppedCores} Lõi!)`,
          color: '#ffd489',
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
        color: '#ff6250',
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

    // Client mode: send input to Host & smoothly interpolate Host snapshots at 60 FPS
    if (this.role === 'client') {
      this.updateClient(dt, hud, camera, autoAim);
      return;
    }

    this.elapsed += dt;
    this.timeRemaining = Math.max(0, this.timeRemaining - dt);
    this.screenShake = Math.max(0, this.screenShake - dt * 2.8);

    if (this.timeRemaining <= MATCH.FINAL_OVERDRIVE_TIME && !this.suddenDeathAnnounced) {
      this.suddenDeathAnnounced = true;
      const msg = '30 GIÂY CUỐI — FINAL OVERDRIVE: MỞ CẢ 2 TRẠM & x2 ĐIỂM NỘP LÕI!';
      hud.showAnnouncement(msg, 3.6);
      this.net?.hostBroadcastFx({ fx: 'banner', text: msg, duration: 3.6 });
    }

    if (this.timeRemaining <= 0) {
      this.finished = true;
      this.audio.stopDriving();
      this.net?.hostBroadcastMatchEnd();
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

    // AI Bot Decisions & Remote Human Inputs
    const crateAvail = this.powerups.isCrateAvailable();
    const xpOrbs = this.powerups.getOrbPositions();
    const coreOrbs = this.powerups.getCorePositions();
    const extractionZones = this.powerups.getActiveExtractionZones();
    for (const car of this.cars) {
      if (car.isHuman && !car.isPlayer) {
        const remote = this.net?.getRemoteInput(car.id);
        if (remote) {
          car.input.moveX = remote.moveX;
          car.input.moveZ = remote.moveZ;
          car.input.nitro = remote.nitro;
          car.input.fire = remote.fire;
          car.input.aimWorldX = remote.aimWorldX;
          car.input.aimWorldZ = remote.aimWorldZ;
        }
      } else if (!car.isHuman) {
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
        this.particles.emitSparks(x, 1.0, z, 10, '#8fe0ea');
        this.audio.playBoing();
        if (car.isPlayer) this.addShake(0.32);
      },
      onWallBounce: (car, impactSpeed) => {
        this.particles.emitSparks(car.x, 0.8, car.z, 5, '#ffd489');
        if (car.isPlayer && impactSpeed > 12) this.audio.playCrash();
      },
      onDriftSmoke: (car) => {
        const [fx, fz] = [Math.sin(car.yaw), Math.cos(car.yaw)];
        for (const side of [-1, 1]) {
          const x = car.x - fx * 1.5 + fz * side * 1.05;
          const z = car.z - fz * 1.5 - fx * side * 1.05;
          this.particles.emitTyreSmoke(x, car.y, z, car.vx, car.vz, car.input.nitro ? 0.4 : 0.75);
          if (!car.input.nitro) this.particles.emitSkid(car.id + side, x, car.y, z);
        }
      },
      onNitroAbility: (car) => {
        if (car.spec.id === 'tank') {
          // Tank Lv3: Nitro Shockwave blast
          car.dashCooldown = 2.6;
          this.particles.emitShockwaveRing(car.x, 0.3, car.z, '#ffb238', 13);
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
          this.particles.emitShockwaveRing(car.x, 0.4, car.z, '#8fe0ea', 7.5);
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
        this.particles.emitSparks(x, 0.9, z, 8, '#ffd489');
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
        this.particles.emitSparks(victim.x, victim.y + 0.8, victim.z, 5, '#ff9a5c');
        this.damageCar(victim, attackerId, dmg, kx, kz, hud);
      },
      onExplosion: (x, y, z, color, scale) => {
        this.particles.emitBlast(x, y, z, color, scale * 0.55);
        this.net?.hostBroadcastFx({ fx: 'explosion', x, y, z, color, scale });
        if (Math.hypot(x - this.player.x, z - this.player.z) < 22) {
          this.addShake(0.45);
        }
        this.audio.playExplosion(this.loudness(x, z));
      },
      onMuzzleFlash: (x, y, z, yaw, color, scale) => {
        this.particles.emitMuzzleFlash(x, y, z, yaw, color, scale);
        this.net?.hostBroadcastFx({ fx: 'muzzle', x, y, z, yaw, color, scale });
      },
      onTrail: (x, y, z, color, scale, life, additive) => {
        this.particles.emitTrailPuff(x, y, z, color, scale, life, additive);
      },
      onSound: (kind) => {
        if (kind === 'shoot_bullet') this.audio.playBullet();
        else if (kind === 'shoot_laser') this.audio.playLaser();
        else if (kind === 'shoot_mortar') this.audio.playMortar();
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
          this.particles.emitShockwaveRing(car.x, 0.1, car.z, '#ffb238', 5.5);
          this.audio.playBoing();
        },
        onTrapHit: (car) => {
          this.particles.emitSparks(car.x, 0.8, car.z, 12, '#8fe0ea');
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
            this.floatingUI.spawnPopup('+1 LÕI!', car.x, car.y + 1.0, car.z, '#8fe0ea', 1.15);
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
        this.giveXP(car, count * 25, hud);

        this.particles.emitConfetti(car.x, car.y, car.z, 24);
        this.floatingUI.spawnPopup(
          `+${bankedScore} ĐIỂM${overdriveMult > 1 ? ' (x2!)' : '!'}`,
          car.x,
          car.y + 1.2,
          car.z,
          '#8fe0ea',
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
          color: '#8fe0ea',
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

    this.updateDrivingSound(this.player.input.nitro);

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

    // Host broadcasts compact state snapshot at 20Hz to all connected peers
    if (this.role === 'host' && this.net) {
      this.snapshotAccum += dt;
      if (this.snapshotAccum >= 0.05) {
        this.snapshotAccum = 0;
        this.broadcastSnapshot(activeExtracts, mostWantedId);
      }
    }
  }

  private broadcastSnapshot(activeExtracts: ReturnType<PowerupSystem['getActiveExtractionZones']>, mostWantedId: string | null) {
    if (!this.net) return;
    const carTuples: NetCarTuple[] = this.cars.map((c) => {
      let flags = 0;
      if (c.alive) flags |= NET_FLAG_ALIVE;
      if (c.isUsingNitro) flags |= NET_FLAG_NITRO;
      if (c.onOverdriveLane) flags |= NET_FLAG_OVERDRIVE;
      if (c.giantTimer > 0) flags |= NET_FLAG_GIANT;
      if (c.reflectTimer > 0) flags |= NET_FLAG_REFLECT;
      if (c.spawnShieldTimer > 0) flags |= NET_FLAG_SPAWN_SHIELD;
      if (c.rig.spikeBumper.visible) flags |= NET_FLAG_SPIKES;
      if (c.hitFlashTimer > 0) flags |= NET_FLAG_HIT_FLASH;

      return [
        Math.round(c.x * 10) / 10,
        Math.round(c.y * 10) / 10,
        Math.round(c.z * 10) / 10,
        Math.round(c.vx * 10) / 10,
        Math.round(c.vz * 10) / 10,
        Math.round(c.yaw * 100) / 100,
        Math.round(c.aimYaw * 100) / 100,
        Math.round(c.hp),
        Math.round(c.maxHp),
        Math.round(c.nitro),
        Math.round(c.xp),
        Math.round(c.nextLevelXp),
        c.level,
        c.weaponLevel,
        c.cores,
        c.bankedCores,
        c.kills,
        c.score,
        flags,
        Math.round(c.extractProgress * 100) / 100,
        Math.round(c.respawnTimer * 10) / 10,
      ];
    });

    const crateVis = this.powerups.getCrateVisualState();
    const xpPositions: [number, number][] = this.powerups
      .getOrbPositions()
      .slice(0, 40)
      .map((o) => [Math.round(o.x * 10) / 10, Math.round(o.z * 10) / 10]);
    const corePositions: [number, number][] = this.powerups
      .getCorePositions()
      .map((o) => [Math.round(o.x * 10) / 10, Math.round(o.z * 10) / 10]);

    this.net.hostBroadcastSnapshot({
      t: Math.round(this.timeRemaining * 10) / 10,
      e: Math.round(this.elapsed * 100) / 100,
      cars: carTuples,
      crateActive: crateVis.active,
      crateY: Math.round(crateVis.y * 10) / 10,
      crateCountdown: Math.round(crateVis.countdown * 10) / 10,
      zones: activeExtracts,
      xp: xpPositions,
      cores: corePositions,
      mw: mostWantedId,
      kf: this.killFeed.slice(0, 4),
    });
  }

  private updateClient(
    dt: number,
    hud: HUDController,
    camera: THREE.PerspectiveCamera,
    autoAim: boolean
  ) {
    this.screenShake = Math.max(0, this.screenShake - dt * 2.8);

    // Send local player's controls to Host
    if (this.player) {
      if (autoAim) {
        this.player.input.fire = true;
        this.player.input.aimWorldX = undefined;
        this.player.input.aimWorldZ = undefined;
      }
      this.net?.sendClientInput(this.player.input);
    }

    const snap = this.latestSnapshot;
    if (snap) {
      this.timeRemaining = snap.t;
      this.elapsed = THREE.MathUtils.lerp(this.elapsed, snap.e, Math.min(1, dt * 10));
      this.killFeed = snap.kf;

      const lerpAlpha = Math.min(1, dt * 16);
      for (let i = 0; i < Math.min(this.cars.length, snap.cars.length); i++) {
        const car = this.cars[i];
        const tup = snap.cars[i];
        const [
          tx, ty, tz, tvx, tvz, tyaw, taim,
          hp, maxHp, nitro, xp, nextXp, lvl, wLvl,
          cores, bankedCores, kills, score, flags, extractProg, respawnT,
        ] = tup;

        const alive = (flags & NET_FLAG_ALIVE) !== 0;
        const wasAlive = car.alive;
        car.alive = alive;
        car.rig.root.visible = alive;

        // Teleport immediately on respawn, otherwise smoothly interpolate
        if (!wasAlive && alive) {
          car.x = tx;
          car.y = ty;
          car.z = tz;
          car.yaw = tyaw;
          car.aimYaw = taim;
        } else {
          car.x = THREE.MathUtils.lerp(car.x, tx, lerpAlpha);
          car.y = THREE.MathUtils.lerp(car.y, ty, lerpAlpha);
          car.z = THREE.MathUtils.lerp(car.z, tz, lerpAlpha);
          car.yaw += shortestAngleDiff(car.yaw, tyaw) * lerpAlpha;
          car.aimYaw += shortestAngleDiff(car.aimYaw, taim) * lerpAlpha;
        }

        car.vx = tvx;
        car.vz = tvz;
        car.hp = hp;
        car.maxHp = maxHp;
        car.nitro = nitro;
        car.xp = xp;
        car.nextLevelXp = nextXp;
        car.level = lvl;
        if (car.weaponLevel !== wLvl) {
          const evolved = wLvl > car.weaponLevel;
          car.weaponLevel = wLvl;
          car.rig.setWeaponLevel(wLvl);
          if (evolved) {
            this.particles.emitShockwaveRing(car.x, car.y + 0.5, car.z, '#ffd489', 9.0);
            this.particles.emitConfetti(car.x, car.y + 0.8, car.z, 18);
            if (car.isPlayer) {
              vibrate([25, 30, 40]);
              const tierName = car.spec.tierNames[wLvl - 1];
              this.floatingUI.spawnPopup(
                `TIẾN HÓA CẤP ${wLvl}: ${tierName.toUpperCase()}!`,
                car.x,
                car.y + 1.4,
                car.z,
                '#ffd489',
                1.35
              );
            }
          }
        }
        car.cores = cores;
        car.bankedCores = bankedCores;
        car.kills = kills;
        car.score = score;
        car.isUsingNitro = (flags & NET_FLAG_NITRO) !== 0;
        car.onOverdriveLane = (flags & NET_FLAG_OVERDRIVE) !== 0;
        car.giantTimer = (flags & NET_FLAG_GIANT) !== 0 ? 1 : 0;
        car.reflectTimer = (flags & NET_FLAG_REFLECT) !== 0 ? 1 : 0;
        car.spawnShieldTimer = (flags & NET_FLAG_SPAWN_SHIELD) !== 0 ? 1 : 0;
        car.rig.spikeBumper.visible = (flags & NET_FLAG_SPIKES) !== 0;
        car.rig.setHitFlash((flags & NET_FLAG_HIT_FLASH) !== 0);
        car.extractProgress = extractProg;
        car.respawnTimer = respawnT;

        if (car.reflectTimer > 0) car.rig.setShield('reflect', this.elapsed);
        else if (car.spawnShieldTimer > 0) car.rig.setShield('spawn', this.elapsed);
        else car.rig.setShield('none', this.elapsed);

        const targetScale = car.giantTimer > 0 ? 1.5 : 1.0;
        car.rig.root.scale.setScalar(THREE.MathUtils.lerp(car.rig.root.scale.x, targetScale, dt * 8));
        car.rig.root.position.set(car.x, 0, car.z);
        car.rig.bodyGroup.rotation.y = car.yaw;
        car.rig.turretGroup.rotation.y = shortestAngleDiff(car.yaw, car.aimYaw);
        car.rig.updateVisuals(dt, this.elapsed, Math.hypot(car.vx, car.vz), 0, car.isUsingNitro, car.y);
      }

      const mostWanted = snap.mw ? this.cars.find((c) => c.id === snap.mw) ?? null : null;
      this.powerups.syncClientVisuals(
        dt,
        this.elapsed,
        this.timeRemaining,
        this.cars,
        snap.crateActive,
        snap.crateY,
        snap.xp,
        snap.cores,
        snap.zones
      );
      this.props.update(dt, this.elapsed);
      this.arena.update(dt, this.elapsed, snap.crateCountdown, mostWanted ? mostWanted.color : null);
      this.particles.update(dt);
      this.floatingUI.update(dt, this.elapsed, this.cars, this.player, snap.mw);

      this.updateDrivingSound(this.player.isUsingNitro);

      const sorted = [...this.cars].sort((a, b) => b.score - a.score || b.kills - a.kills);
      const leader = sorted[0];
      const sec = Math.max(0, Math.ceil(this.timeRemaining));
      const timeStr = `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')}`;
      const ledBanner =
        sec <= MATCH.FINAL_OVERDRIVE_TIME
          ? 'FINAL OVERDRIVE — CẢ 2 TRẠM MỞ & x2 ĐIỂM!'
          : mostWanted
          ? `TRUY NÃ: ${mostWanted.name} (${mostWanted.cores} LÕI)`
          : snap.zones.length > 0
          ? `TRẠM THU HỒI MỞ: ${snap.zones[0].label}`
          : 'APEX BOUNTY CIRCUIT LIVE';
      this.arena.ledBoard.update(timeStr, leader.name, leader.score, sec <= MATCH.FINAL_OVERDRIVE_TIME, ledBanner);

      hud.update(
        this.player,
        this.cars,
        this.timeRemaining,
        this.killFeed,
        snap.crateActive && snap.crateY <= 1.8,
        snap.zones,
        mostWanted,
        camera,
        autoAim,
        this.audio.isMuted()
      );
    }
  }
}
