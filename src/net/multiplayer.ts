import Peer, { DataConnection } from 'peerjs';
import { CarTypeId, UpgradeOption } from '../config/constants';
import { ActiveExtractionZone } from '../game/powerups';
import { CarInput, KillFeedItem } from '../game/types';
import type { RaceLink, RaceMessage } from '../race/raceNet';
import type { RaceTrackId } from '../race/raceTypes';

/** What the host has picked for the room to play. */
export interface RoomGame {
  mode: 'race' | 'battle';
  track: RaceTrackId;
}

export type NetRole = 'solo' | 'host' | 'client';

export interface LobbyPlayer {
  id: string;
  name: string;
  carType: CarTypeId;
  paint: string;
  isHost: boolean;
}

export interface RosterEntry {
  id: string;
  name: string;
  carType: CarTypeId;
  isHuman: boolean;
  color: string;
  accentColor: string;
  numberStr: string;
  spawnX: number;
  spawnZ: number;
}

/**
 * Compact per-car state synced at 20Hz from Host -> Clients:
 * [x, y, z, vx, vz, yaw, aimYaw, hp, maxHp, nitro, xp, nextLevelXp, level, weaponLevel,
 *  cores, bankedCores, kills, score, flags, extractProgress, respawnTimer]
 */
export type NetCarTuple = [
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number
];

export const NET_FLAG_ALIVE = 1 << 0;
export const NET_FLAG_NITRO = 1 << 1;
export const NET_FLAG_OVERDRIVE = 1 << 2;
export const NET_FLAG_GIANT = 1 << 3;
export const NET_FLAG_REFLECT = 1 << 4;
export const NET_FLAG_SPAWN_SHIELD = 1 << 5;
export const NET_FLAG_SPIKES = 1 << 6;
export const NET_FLAG_HIT_FLASH = 1 << 7;

export interface NetSnapshot {
  t: number; // timeRemaining
  e: number; // elapsed
  cars: NetCarTuple[];
  crateActive: boolean;
  crateY: number;
  crateCountdown: number;
  zones: ActiveExtractionZone[];
  xp: [number, number][];
  cores: [number, number][];
  mw: string | null; // mostWantedId
  kf: KillFeedItem[];
}

export type NetFxEvent =
  | { fx: 'explosion'; x: number; y: number; z: number; color: string; scale: number }
  | { fx: 'toy_ko'; x: number; y: number; z: number; color: string }
  | { fx: 'popup'; text: string; x: number; y: number; z: number; color: string; scale: number }
  | { fx: 'banner'; text: string; duration: number }
  | { fx: 'muzzle'; x: number; y: number; z: number; yaw: number; color: string; scale: number }
  | { fx: 'sound'; kind: 'bullet' | 'laser' | 'mortar' | 'explosion' | 'saw' | 'boing' | 'crash' | 'levelup' | 'bank' };

type NetMessage =
  | { type: 'join'; name: string; carType: CarTypeId; paint: string }
  | { type: 'car_change'; name: string; carType: CarTypeId; paint: string }
  | { type: 'lobby_state'; roomCode: string; players: LobbyPlayer[]; yourId?: string; game: RoomGame; playing: boolean }
  | { type: 'start_match'; roster: RosterEntry[] }
  | { type: 'input'; input: CarInput }
  | { type: 'upgrade_offer'; options: UpgradeOption[] }
  | { type: 'upgrade_pick'; index: number }
  | { type: 'snapshot'; data: NetSnapshot }
  | { type: 'fx'; event: NetFxEvent }
  | { type: 'match_end' }
  | { type: 'ping'; t: number }
  | { type: 'pong'; t: number }
  | RaceMessage;

const ROOM_PREFIX = 'apex-bounty-room-';
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const ICE_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: 'stun:stun2.l.google.com:19302' },
];

function generateRoomCode(): string {
  let out = '';
  for (let i = 0; i < 4; i++) {
    out += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
  }
  return out;
}

export interface MultiplayerCallbacks {
  onLobbyUpdate: (roomCode: string, players: LobbyPlayer[], role: NetRole, myId: string) => void;
  onMatchStart: (roster: RosterEntry[], role: NetRole, myId: string) => void;
  onSnapshot: (snap: NetSnapshot) => void;
  onFx: (ev: NetFxEvent) => void;
  onUpgradeOffer: (options: UpgradeOption[]) => void;
  onRemoteUpgradePick: (playerId: string, index: number) => void;
  onMatchEnd: () => void;
  onRaceMessage: (msg: RaceMessage, from: string) => void;
  onPlayerLeft: (id: string) => void;
  onError: (msg: string) => void;
  onRoomClosed: (reason: string) => void;
}

export class MultiplayerRoom {
  role: NetRole = 'solo';
  roomCode = '';
  myId = 'player';
  players: LobbyPlayer[] = [];
  game: RoomGame = { mode: 'race', track: 'sunset_bay' };
  /** A match is running; newcomers wait in the lobby for the next one. */
  playing = false;
  private roundTrip = 0;
  private pingTimer = 0;

  private peer: Peer | null = null;
  private hostConn: DataConnection | null = null;
  private clientConns = new Map<string, DataConnection>();
  private remoteInputs = new Map<string, CarInput>();
  private lastInputSend = 0;

  constructor(private cb: MultiplayerCallbacks) {}

  getInviteUrl(): string {
    if (!this.roomCode) return window.location.href;
    const url = new URL(window.location.href);
    url.searchParams.set('room', this.roomCode);
    return url.toString();
  }

  getRemoteInput(playerId: string): CarInput | undefined {
    return this.remoteInputs.get(playerId);
  }

  createRoom(playerName: string, carType: CarTypeId, paint: string): Promise<string> {
    this.leaveRoom(true);
    const code = generateRoomCode();
    const safeName = playerName.trim().slice(0, 14) || 'HOST-01';

    return new Promise((resolve, reject) => {
      const peer = new Peer(`${ROOM_PREFIX}${code}`, {
        config: { iceServers: ICE_SERVERS },
      });
      this.peer = peer;

      let opened = false;
      const timeout = window.setTimeout(() => {
        if (!opened) {
          this.leaveRoom(true);
          reject(new Error('Không thể kết nối máy chủ tạo phòng. Hãy thử lại!'));
        }
      }, 10000);

      peer.on('open', () => {
        opened = true;
        window.clearTimeout(timeout);
        this.role = 'host';
        this.roomCode = code;
        this.myId = 'host';
        this.players = [{ id: 'host', name: safeName, carType, paint, isHost: true }];
        this.cb.onLobbyUpdate(this.roomCode, [...this.players], this.role, this.myId);
        resolve(code);
      });

      peer.on('connection', (conn) => {
        if (this.players.length >= 8) {
          conn.close();
          return;
        }
        const pid = `p_${conn.peer.slice(-6)}`;
        this.clientConns.set(pid, conn);

        conn.on('data', (raw) => {
          const msg = raw as NetMessage;
          if (!msg || typeof msg !== 'object') return;

          if (msg.type === 'join') {
            const existing = this.players.find((p) => p.id === pid);
            const cleanName = (msg.name || 'RACER').trim().slice(0, 14) || 'RACER';
            if (!existing) {
              this.players.push({ id: pid, name: cleanName, carType: msg.carType, paint: msg.paint, isHost: false });
            } else {
              existing.name = cleanName;
              existing.carType = msg.carType;
              existing.paint = msg.paint;
            }
            this.broadcastLobbyState(pid);
          } else if (msg.type === 'car_change') {
            const existing = this.players.find((p) => p.id === pid);
            if (existing) {
              existing.carType = msg.carType;
              existing.paint = msg.paint;
              if (msg.name) existing.name = msg.name.trim().slice(0, 14) || existing.name;
              this.broadcastLobbyState();
            }
          } else if (msg.type === 'ping') {
            conn.send({ type: 'pong', t: msg.t } satisfies NetMessage);
          } else if (msg.type.startsWith('race_')) {
            this.cb.onRaceMessage(msg as RaceMessage, pid);
          } else if (msg.type === 'input') {
            this.remoteInputs.set(pid, msg.input);
          } else if (msg.type === 'upgrade_pick') {
            this.cb.onRemoteUpgradePick(pid, msg.index);
          }
        });

        conn.on('close', () => {
          this.clientConns.delete(pid);
          this.remoteInputs.delete(pid);
          this.players = this.players.filter((p) => p.id !== pid);
          this.cb.onPlayerLeft(pid);
          this.broadcastLobbyState();
        });
      });

      peer.on('error', (err) => {
        window.clearTimeout(timeout);
        if (!opened) {
          this.leaveRoom(true);
          reject(new Error(`Lỗi tạo phòng (${err.type}). Vui lòng thử lại.`));
        } else {
          this.cb.onError(`Lỗi kết nối: ${err.type}`);
        }
      });
    });
  }

  joinRoom(rawCode: string, playerName: string, carType: CarTypeId, paint: string): Promise<void> {
    this.leaveRoom(true);
    const code = rawCode.trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
    if (code.length < 4) {
      return Promise.reject(new Error('Mã phòng phải gồm 4 ký tự!'));
    }
    const safeName = playerName.trim().slice(0, 14) || 'RACER';

    return new Promise((resolve, reject) => {
      const peer = new Peer({
        config: { iceServers: ICE_SERVERS },
      });
      this.peer = peer;

      let connected = false;
      const timeout = window.setTimeout(() => {
        if (!connected) {
          this.leaveRoom(true);
          reject(new Error('Không tìm thấy phòng hoặc mạng chặn P2P. Kiểm tra lại mã phòng!'));
        }
      }, 11000);

      peer.on('open', () => {
        const conn = peer.connect(`${ROOM_PREFIX}${code}`, { reliable: true });
        this.hostConn = conn;

        conn.on('open', () => {
          connected = true;
          window.clearTimeout(timeout);
          this.role = 'client';
          this.roomCode = code;
          this.roundTrip = 0;
          this.pingTimer = window.setInterval(() => {
            if (conn.open) conn.send({ type: 'ping', t: performance.now() } satisfies NetMessage);
          }, 1000);
          conn.send({ type: 'join', name: safeName, carType, paint } satisfies NetMessage);
          resolve();
        });

        conn.on('data', (raw) => {
          const msg = raw as NetMessage;
          if (!msg || typeof msg !== 'object') return;
          if (msg.type === 'lobby_state') {
            this.roomCode = msg.roomCode;
            this.players = msg.players;
            this.game = msg.game;
            this.playing = msg.playing;
            if (msg.yourId) this.myId = msg.yourId;
            this.cb.onLobbyUpdate(this.roomCode, [...this.players], this.role, this.myId);
          } else if (msg.type === 'start_match') {
            this.cb.onMatchStart(msg.roster, this.role, this.myId);
          } else if (msg.type === 'snapshot') {
            this.cb.onSnapshot(msg.data);
          } else if (msg.type === 'fx') {
            this.cb.onFx(msg.event);
          } else if (msg.type === 'upgrade_offer') {
            this.cb.onUpgradeOffer(msg.options);
          } else if (msg.type === 'pong') {
            const rtt = (performance.now() - msg.t) / 1000;
            this.roundTrip = this.roundTrip === 0 ? rtt : this.roundTrip * 0.7 + rtt * 0.3;
          } else if (msg.type.startsWith('race_')) {
            this.cb.onRaceMessage(msg as RaceMessage, 'host');
          } else if (msg.type === 'match_end') {
            this.cb.onMatchEnd();
          }
        });

        conn.on('close', () => {
          if (connected) {
            this.leaveRoom(true);
            this.cb.onRoomClosed('Chủ phòng đã đóng phòng hoặc mất kết nối.');
          }
        });

        conn.on('error', () => {
          if (!connected) {
            window.clearTimeout(timeout);
            this.leaveRoom(true);
            reject(new Error('Không kết nối được tới Chủ Phòng!'));
          }
        });
      });

      peer.on('error', (err) => {
        window.clearTimeout(timeout);
        if (!connected) {
          this.leaveRoom(true);
          reject(
            new Error(
              err.type === 'peer-unavailable'
                ? `Không tìm thấy phòng "${code}". Kiểm tra lại mã!`
                : `Lỗi kết nối (${err.type}).`
            )
          );
        }
      });
    });
  }

  updateLocalCar(name: string, carType: CarTypeId, paint: string) {
    const safeName = name.trim().slice(0, 14) || 'RACER';
    if (this.role === 'host') {
      const me = this.players.find((p) => p.id === 'host');
      if (me) {
        me.name = safeName;
        me.carType = carType;
        me.paint = paint;
        this.broadcastLobbyState();
      }
    } else if (this.role === 'client' && this.hostConn?.open) {
      this.hostConn.send({ type: 'car_change', name: safeName, carType, paint } satisfies NetMessage);
    }
  }

  private broadcastLobbyState(targetNewId?: string) {
    for (const [pid, conn] of this.clientConns.entries()) {
      if (!conn.open) continue;
      conn.send({
        type: 'lobby_state',
        roomCode: this.roomCode,
        players: this.players,
        yourId: pid === targetNewId ? pid : undefined,
        game: this.game,
        playing: this.playing,
      } satisfies NetMessage);
    }
    this.cb.onLobbyUpdate(this.roomCode, [...this.players], this.role, this.myId);
  }

  hostSetGame(game: RoomGame) {
    this.game = game;
    if (this.role === 'host') this.broadcastLobbyState();
  }

  private hostSend(msg: NetMessage) {
    for (const conn of this.clientConns.values()) {
      if (conn.open) conn.send(msg);
    }
  }

  hostSetPlaying(playing: boolean) {
    if (this.role !== 'host' || this.playing === playing) return;
    this.playing = playing;
    this.broadcastLobbyState();
  }

  /** The connection a race uses to talk to the other machines. */
  raceLink(): RaceLink {
    return {
      role: this.role === 'host' ? 'host' : 'client',
      delay: () => this.roundTrip / 2,
      send: (msg) => {
        if (this.role === 'host') this.hostSend(msg);
        else if (this.hostConn?.open) this.hostConn.send(msg);
      },
    };
  }

  hostStartRace(msg: Extract<RaceMessage, { type: 'race_start' }>) {
    if (this.role !== 'host') return;
    this.hostSetPlaying(true);
    this.hostSend(msg);
    this.cb.onRaceMessage(msg, this.myId);
  }

  hostStartMatch(roster: RosterEntry[]) {
    if (this.role !== 'host') return;
    this.hostSetPlaying(true);
    this.remoteInputs.clear();
    const msg: NetMessage = { type: 'start_match', roster };
    for (const conn of this.clientConns.values()) {
      if (conn.open) conn.send(msg);
    }
    this.cb.onMatchStart(roster, 'host', this.myId);
  }

  sendClientInput(input: CarInput) {
    if (this.role !== 'client' || !this.hostConn?.open) return;
    const now = performance.now();
    if (now - this.lastInputSend < 32) return; // ~30Hz
    this.lastInputSend = now;
    this.hostConn.send({ type: 'input', input } satisfies NetMessage);
  }

  sendClientUpgradePick(index: number) {
    if (this.role !== 'client' || !this.hostConn?.open) return;
    this.hostConn.send({ type: 'upgrade_pick', index } satisfies NetMessage);
  }

  hostSendUpgradeOffer(playerId: string, options: UpgradeOption[]) {
    if (this.role !== 'host') return;
    const conn = this.clientConns.get(playerId);
    if (conn?.open) {
      conn.send({ type: 'upgrade_offer', options } satisfies NetMessage);
    }
  }

  hostBroadcastSnapshot(data: NetSnapshot) {
    if (this.role !== 'host' || this.clientConns.size === 0) return;
    const msg: NetMessage = { type: 'snapshot', data };
    for (const conn of this.clientConns.values()) {
      if (conn.open) conn.send(msg);
    }
  }

  hostBroadcastFx(event: NetFxEvent) {
    if (this.role !== 'host' || this.clientConns.size === 0) return;
    const msg: NetMessage = { type: 'fx', event };
    for (const conn of this.clientConns.values()) {
      if (conn.open) conn.send(msg);
    }
  }

  hostBroadcastMatchEnd() {
    if (this.role !== 'host') return;
    const msg: NetMessage = { type: 'match_end' };
    for (const conn of this.clientConns.values()) {
      if (conn.open) conn.send(msg);
    }
  }

  leaveRoom(silent = false) {
    if (this.hostConn) {
      try {
        this.hostConn.close();
      } catch {
        // ignore
      }
      this.hostConn = null;
    }
    for (const conn of this.clientConns.values()) {
      try {
        conn.close();
      } catch {
        // ignore
      }
    }
    this.clientConns.clear();
    this.remoteInputs.clear();
    window.clearInterval(this.pingTimer);
    this.playing = false;
    if (this.peer) {
      try {
        this.peer.destroy();
      } catch {
        // ignore
      }
      this.peer = null;
    }
    this.role = 'solo';
    this.roomCode = '';
    this.myId = 'player';
    this.players = [];
    if (!silent) {
      this.cb.onLobbyUpdate('', [], 'solo', 'player');
    }
  }
}
