import { Tour } from './race/tour';
import { TimeOfDay } from './race/shaders/mood';
import { SkateGame } from './skate/skateGame';
import { BOARDS, OUTFITS } from './skate/riderStyle';
import { SkaterModel } from './skate/skaterModel';
import { disposeGroupResources } from './race/disposeGroup';
import * as THREE from 'three';
import './style.css';
import { CarTypeId } from './config/constants';
import { buildChibiCar, ChibiCarRig, preloadVehicleModels } from './models/chibiCars';
import { createArenaProps } from './models/props';
import { createArena } from './scene/arena';
import { FloatingUISystem } from './scene/floatingUI';
import { GraphicsQuality, initSceneGraphics, nextQuality } from './scene/lighting';
import { ParticleSystem } from './scene/particles';
import { assistSteer } from './race/steerAssist';
import { touchSettings } from './ui/touchSettings';
import { HazardSystem } from './game/hazards';
import { MatchManager } from './game/matchManager';
import { PowerupSystem } from './game/powerups';
import { WeaponSystem } from './game/weapons';
import { musicLabel } from './ui/icons';
import { carColors, recordBattle, selectedPaint, selectPaint } from './game/progress';
import { SynthAudio } from './audio/synthAudio';
import { MultiplayerRoom, RosterEntry, NetRole, RoomGame } from './net/multiplayer';
import { createHUD, HUDController } from './ui/hud';
import { PlayModeType, renderEndScreen, renderExitedScreen, renderStartMenu } from './ui/menus';
import { createTouchControls, TouchControlsController } from './ui/touchControls';
import { RoomSeat } from './race/raceHUD';
import { createRaceHUD, RaceHUDController, renderRaceEndScreen } from './race/raceHUD';
import { buildRoomGrid, RaceManager } from './race/raceManager';
import { createRaceTouchControls, RaceTouchController } from './race/raceTouchControls';
import { RaceTrackId } from './race/raceTypes';
import { SceneEnvironmentMode } from './scene/lighting';
import {
  exitFullscreenAndUnlock,
  isPortrait,
  isTouchDevice,
  lockLandscapeOnly,
  requestFullscreenAndLandscape,
  syncMobileBodyClasses,
  toggleFullscreen,
} from './utils/mobile';
import { initPWAInstall, isStandalonePWA } from './utils/pwa';

const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
const uiRoot = document.getElementById('ui-root') as HTMLElement;

const gfx = initSceneGraphics(canvas);
const arena = createArena(gfx.scene);
const props = createArenaProps(gfx.scene);
const particles = new ParticleSystem(gfx.scene);
const weapons = new WeaponSystem(gfx.scene);
const hazards = new HazardSystem(gfx.scene);
const powerups = new PowerupSystem(gfx.scene);
const audio = new SynthAudio();
const floatingUI = new FloatingUISystem(gfx.scene);

const match = new MatchManager(
  gfx.scene,
  arena,
  props,
  particles,
  weapons,
  hazards,
  powerups,
  audio,
  floatingUI
);
const raceManager = new RaceManager(gfx.scene, particles, audio);

// Multiplayer Lobby UI state
const initialUrlRoom = new URLSearchParams(window.location.search).get('room')?.toUpperCase().slice(0, 6) || '';

type GameMode = 'menu' | 'touring' | 'skating' | 'playing' | 'racing' | 'ended' | 'exited';
let mode: GameMode = 'menu';
let tour: Tour | null = null;
let skate: SkateGame | null = null;
let skateTime: TimeOfDay = 'dusk';
let outfit = OUTFITS.find((o) => o.id === localStorage.getItem('apex_outfit')) ?? OUTFITS[0];
let board = (BOARDS.find((b) => b.id === localStorage.getItem('apex_board')) ?? BOARDS[0]).id;
let playMode: PlayModeType = initialUrlRoom.length >= 4 ? 'battle' : 'race';
let selectedTrack: RaceTrackId = 'sunset_bay';
let selectedCar: CarTypeId = 'buggy';
let playerName = localStorage.getItem('apex_player_name') || 'TAY ĐUA 01';
let autoAim = true;
let paused = false;
let hud: HUDController | null = null;
let raceHud: RaceHUDController | null = null;
let touchControls: TouchControlsController | null = null;
let raceTouchControls: RaceTouchController | null = null;

let mpModalOpen = initialUrlRoom.length >= 4;
let joinCodePrefill = initialUrlRoom;
let lobbyStatus = '';
let lobbyError = '';

const mp = new MultiplayerRoom({
  onLobbyUpdate: () => {
    if (mp.role === 'client') {
      playMode = mp.game.mode;
      selectedTrack = mp.game.track;
    }
    if (mode === 'menu') {
      renderCurrentStartMenu();
    }
  },
  onMatchStart: (roster, role, myId) => {
    startMultiplayerMatch(roster, role, myId);
  },
  onSnapshot: (snap) => {
    match.receiveSnapshot(snap);
  },
  onFx: (ev) => {
    if (hud) match.receiveFx(ev, hud);
  },
  onUpgradeOffer: (options) => {
    if (hud) match.receiveClientUpgradeOffer(options, hud);
  },
  onRemoteUpgradePick: (playerId, index) => {
    match.applyRemoteUpgradePick(playerId, index);
  },
  onMatchEnd: () => {
    if (mode === 'playing') endGame();
    else if (mode === 'racing') endRaceGame();
    raceManager.link = null;
  },
  onRaceMessage: (msg, from) => {
    if (msg.type === 'race_start') {
      selectedTrack = msg.track;
      startRaceGame(() => raceManager.startFromGrid(msg.grid, mp.myId, mp.raceLink()));
    } else {
      raceManager.receive(msg, from);
    }
  },
  onPlayerLeft: (id) => {
    if (raceManager.link) raceManager.playerLeft(id);
    else if (mode === 'playing') match.playerLeft(id);
  },
  onError: (msg) => {
    lobbyError = msg;
    lobbyStatus = '';
    if (mode === 'menu') renderCurrentStartMenu();
  },
  onRoomClosed: (reason) => {
    lobbyError = reason;
    lobbyStatus = '';
    mpModalOpen = true;
    showMenu();
  },
});
match.setMultiplayer(mp);
// Tell the others right away when this tab closes, instead of leaving them to time out.
window.addEventListener('pagehide', () => mp.leaveRoom(true));

const roomSeat = (): RoomSeat => (mp.role === 'solo' ? null : mp.role);
/** A shared match never stops for one player's menu or a phone held upright. */
const isFrozen = () => mp.role === 'solo' && (paused || (isTouchDevice() && isPortrait()));

function hostStartRace() {
  mp.hostStartRace({ type: 'race_start', track: selectedTrack, grid: buildRoomGrid(mp.players) });
}

/** Leave the finished match but keep everyone together. */
function backToLobby() {
  if (mp.role === 'host') {
    mp.hostBroadcastMatchEnd();
    mp.hostSetPlaying(false);
  }
  mpModalOpen = mp.role !== 'solo';
  showMenu();
}

// Sync mobile/portrait classes, PWA install hook & wire rotate overlay button
initPWAInstall();
syncMobileBodyClasses();
window.addEventListener('resize', () => {
  syncMobileBodyClasses();
});
window.addEventListener('orientationchange', () => {
  setTimeout(syncMobileBodyClasses, 120);
});
document.getElementById('btn-force-landscape')?.addEventListener('click', () => {
  requestFullscreenAndLandscape();
});

// 3D Preview Car on Center Podium in Menu
let previewRig: ChibiCarRig | null = null;
/** Photographed scenery and its film look, wherever a track that has them is on screen. */
function syncDetail(onTrack: boolean) {
  const wanted = gfx.getQuality() === 'ultra';
  if (!onTrack) return gfx.setCinematic(false);
  raceManager
    .setDetail(wanted)
    .catch(() => {})
    .finally(() => gfx.setCinematic(raceManager.detailed && raceManager.worldGroup.visible));
}

function changeQuality(next: GraphicsQuality) {
  gfx.setQuality(next);
  syncDetail(raceManager.worldGroup.visible);
}

let previewSkater: SkaterModel | null = null;

function clearPreview() {
  if (previewRig) {
    gfx.scene.remove(previewRig.root);
    disposeGroupResources(previewRig.root);
    previewRig = null;
  }
  if (previewSkater) {
    for (const o of [previewSkater.root, previewSkater.loose]) {
      gfx.scene.remove(o);
      disposeGroupResources(o);
    }
    previewSkater = null;
  }
}

function setPreview() {
  if (playMode !== 'skate') {
    setPreviewCar(selectedCar);
    return;
  }
  clearPreview();
  previewSkater = new SkaterModel(outfit, board);
  previewSkater.root.scale.setScalar(1.6);
  gfx.scene.add(previewSkater.root, previewSkater.loose);
}

function setPreviewCar(type: CarTypeId) {
  clearPreview();
  const { color, accent } = carColors(type);
  previewRig = buildChibiCar(type, color, accent, '01');
  previewRig.setArmed(playMode === 'battle');
  previewRig.root.position.set(0, 0, 0);
  previewRig.root.scale.setScalar({ buggy: 1.38, rc: 1.32, tank: 1.24, monster: 1.08 }[type]);
  gfx.scene.add(previewRig.root);
}

const TRACK_WORLDS: Record<RaceTrackId, SceneEnvironmentMode> = {
  sunset_bay: 'race_sunset',
  neon_canyon: 'race_neon',
  frost_peak: 'race_alpine',
};

function setWorldVisibility(world: SceneEnvironmentMode) {
  const isRaceWorld = world !== 'battle';
  arena.group.visible = !isRaceWorld;
  props.group.visible = !isRaceWorld;
  raceManager.setVisible(isRaceWorld);
  gfx.setEnvironmentMode(world);
  syncDetail(world !== 'battle');
  particles.clear();
  particles.setMood(world === 'race_neon' ? 'night' : world === 'race_alpine' ? 'snow' : 'dusk');
}

function setPausedState(nextPaused: boolean) {
  if (mode === 'playing' && hud) {
    paused = nextPaused;
    hud.setPaused(paused);
  } else if (mode === 'racing' && raceHud) {
    paused = nextPaused;
    raceHud.setPaused(paused);
  } else {
    return;
  }
  if (paused) {
    keys.clear();
    mouseDown = false;
    audio.stopDriving();
  }
  if (mp.role === 'solo') audio.setPaused(paused);
}

// Browsers only allow sound after the first tap or key press.
for (const type of ['pointerdown', 'keydown']) {
  window.addEventListener(type, () => audio.unlock(), { once: true });
}
document.addEventListener('click', (e) => {
  if (!(e.target as Element).closest?.('[data-music-toggle]')) return;
  audio.toggleMusic();
  document.querySelectorAll('[data-music-toggle]').forEach((b) => (b.innerHTML = musicLabel()));
});

function exitGame() {
  tour?.destroy();
  tour = null;
  skate?.destroy();
  skate = null;
  mode = 'exited';
  paused = false;
  keys.clear();
  mouseDown = false;
  audio.stopDriving();
  audio.setCrowd(0);
  audio.playMusic('menu');
  mp.leaveRoom(true);
  if (touchControls) {
    touchControls.destroy();
    touchControls = null;
  }
  if (raceTouchControls) {
    raceTouchControls.destroy();
    raceTouchControls = null;
  }
  hud = null;
  raceHud = null;
  match.cleanup();
  raceManager.cleanup();
  setWorldVisibility('battle');
  exitFullscreenAndUnlock();
  try {
    window.close();
  } catch {
    // Browser may restrict window.close()
  }
  renderExitedScreen(uiRoot, () => {
    showMenu();
  });
}

function renderCurrentStartMenu() {
  renderStartMenu(
    uiRoot,
    {
      playMode,
      selectedTrack,
      selectedCar,
      skateTime,
      outfit: outfit.id,
      board,
      playerName,
      mpModalOpen,
      roomCode: mp.roomCode,
      joinCodePrefill,
      role: mp.role,
      myId: mp.myId,
      lobbyPlayers: mp.players,
      roomPlaying: mp.playing,
      lobbyStatus,
      lobbyError,
    },
    {
      onSelectPlayMode: (nextPlayMode) => {
        playMode = nextPlayMode;
        setPreview();
        renderCurrentStartMenu();
      },
      onSelectTrack: (trackId) => {
        selectedTrack = trackId;
        renderCurrentStartMenu();
      },
      onSelectCar: (id) => {
        selectedCar = id;
        setPreviewCar(id);
        if (mp.role === 'host' || mp.role === 'client') {
          mp.updateLocalCar(playerName, selectedCar, selectedPaint(selectedCar).id);
        }
        renderCurrentStartMenu();
      },
      onSelectPaint: (id) => {
        selectPaint(selectedCar, id);
        setPreviewCar(selectedCar);
        if (mp.role !== 'solo') mp.updateLocalCar(playerName, selectedCar, id);
        renderCurrentStartMenu();
      },
      onChangeName: (name) => {
        playerName = name.slice(0, 14);
        localStorage.setItem('apex_player_name', playerName);
        if (mp.role === 'host' || mp.role === 'client') {
          mp.updateLocalCar(playerName, selectedCar, selectedPaint(selectedCar).id);
        }
      },
      onStartSolo: () => {
        mp.leaveRoom(true);
        mpModalOpen = false;
        startSoloGame();
      },
      onStartRace: () => {
        mp.leaveRoom(true);
        mpModalOpen = false;
        startRaceGame();
      },
      onStartTour: startTour,
      onStartSkate: startSkate,
      onSelectSkateTime: (time) => {
        skateTime = time;
        renderCurrentStartMenu();
      },
      onSelectBoard: (id) => {
        board = id;
        localStorage.setItem('apex_board', id);
        setPreview();
        renderCurrentStartMenu();
      },
      onSelectOutfit: (id) => {
        outfit = OUTFITS.find((o) => o.id === id)!;
        localStorage.setItem('apex_outfit', id);
        setPreview();
        renderCurrentStartMenu();
      },
      onOpenMultiplayer: () => {
        mpModalOpen = true;
        lobbyError = '';
        lobbyStatus = '';
        renderCurrentStartMenu();
      },
      onCloseMultiplayer: () => {
        if (mp.role === 'solo') {
          mpModalOpen = false;
          renderCurrentStartMenu();
        } else {
          mp.leaveRoom(true);
          mpModalOpen = false;
          lobbyStatus = '';
          lobbyError = '';
          renderCurrentStartMenu();
        }
      },
      onCreateRoom: async () => {
        lobbyError = '';
        lobbyStatus = 'Đang khởi tạo phòng WebRTC...';
        renderCurrentStartMenu();
        mp.game = { mode: playMode === 'battle' ? 'battle' : 'race', track: selectedTrack };
        try {
          await mp.createRoom(playerName || 'HOST-01', selectedCar, selectedPaint(selectedCar).id);
          lobbyStatus = '';
          renderCurrentStartMenu();
        } catch (err) {
          lobbyStatus = '';
          lobbyError = err instanceof Error ? err.message : 'Lỗi tạo phòng.';
          renderCurrentStartMenu();
        }
      },
      onJoinRoom: async (code) => {
        joinCodePrefill = code.toUpperCase();
        lobbyError = '';
        lobbyStatus = `Đang kết nối vào phòng ${joinCodePrefill}...`;
        renderCurrentStartMenu();
        try {
          await mp.joinRoom(code, playerName || 'RACER', selectedCar, selectedPaint(selectedCar).id);
          lobbyStatus = '';
          renderCurrentStartMenu();
        } catch (err) {
          lobbyStatus = '';
          lobbyError = err instanceof Error ? err.message : 'Không vào được phòng.';
          renderCurrentStartMenu();
        }
      },
      onLeaveRoom: () => {
        mp.leaveRoom(true);
        lobbyStatus = '';
        lobbyError = '';
        renderCurrentStartMenu();
      },
      onCopyInviteLink: async () => {
        const url = mp.getInviteUrl();
        try {
          await navigator.clipboard.writeText(url);
          return true;
        } catch {
          return false;
        }
      },
      onHostStartMatch: () => {
        if (mp.role !== 'host') return;
        if (playMode === 'race') {
          hostStartRace();
          return;
        }
        const roster = match.buildMultiplayerRoster(mp.players);
        mp.hostStartMatch(roster);
      },
      onSetRoomGame: (game: RoomGame) => {
        playMode = game.mode;
        selectedTrack = game.track;
        if (previewRig) previewRig.setArmed(playMode === 'battle');
        mp.hostSetGame(game);
      },
      onToggleMute: () => audio.toggleMute(),
      isMuted: () => audio.isMuted(),
      onToggleQuality: () => {
        const next = nextQuality(gfx.getQuality());
        changeQuality(next);
        return next;
      },
      getQuality: () => gfx.getQuality(),
      onToggleFullscreen: toggleFullscreen,
      onExitGame: exitGame,
    }
  );
}

function showMenu() {
  tour?.destroy();
  tour = null;
  skate?.destroy();
  skate = null;
  mode = 'menu';
  paused = false;
  audio.stopDriving();
  audio.setPaused(false);
  audio.setCrowd(0);
  audio.playMusic('menu');
  if (touchControls) {
    touchControls.destroy();
    touchControls = null;
  }
  if (raceTouchControls) {
    raceTouchControls.destroy();
    raceTouchControls = null;
  }
  hud = null;
  raceHud = null;
  match.cleanup();
  raceManager.cleanup();
  setWorldVisibility('battle');
  setPreview();
  renderCurrentStartMenu();
}

function startRaceGame(start = () => raceManager.startRace(selectedCar, playerName || 'TAY ĐUA 01')) {
  mpModalOpen = false;
  audio.unlock();
  paused = false;
  const touch = isTouchDevice();
  if (touch) {
    if (isStandalonePWA()) {
      lockLandscapeOnly();
    } else {
      requestFullscreenAndLandscape();
    }
  }
  clearPreview();
  if (touchControls) {
    touchControls.destroy();
    touchControls = null;
  }
  if (raceTouchControls) {
    raceTouchControls.destroy();
    raceTouchControls = null;
  }
  hud = null;
  match.cleanup();
  raceManager.loadTrack(selectedTrack);
  setWorldVisibility(TRACK_WORLDS[selectedTrack]);
  audio.setPaused(false);
  audio.setCrowd(0);
  audio.playMusic(selectedTrack);
  mode = 'racing';

  raceHud = createRaceHUD(uiRoot, raceManager.track, {
    onToggleMute: () => audio.toggleMute(),
    onToggleFullscreen: toggleFullscreen,
    onTogglePause: () => setPausedState(!paused),
    onRestart: () => (mp.role === 'host' ? hostStartRace() : startRaceGame()),
    onBackToMenu: () => {
      mp.leaveRoom(true);
      showMenu();
    },
    onExitGame: () => exitGame(),
    onToggleQuality: () => {
      const next = nextQuality(gfx.getQuality());
      changeQuality(next);
      return next;
    },
    initialQuality: gfx.getQuality(),
    isTouch: touch,
    room: roomSeat(),
  });

  if (touch) {
    raceTouchControls = createRaceTouchControls(uiRoot);
  }
  start();
}

/** Drive, park and look around: the selected track without rivals or a clock. */
function startTour() {
  enterTrackAlone();
  raceManager.startTour(selectedCar, playerName);
  mode = 'touring';
  tour = new Tour(uiRoot, raceManager, gfx, {
    onHour: setTrackHour,
    onToggleMute: () => audio.toggleMute(),
    onToggleFullscreen: toggleFullscreen,
    onExit: showMenu,
  });
}

/** One rider on a board, tricks and rails of light above the scenery. */
function startSkate(endless: boolean) {
  enterTrackAlone();
  raceManager.startEmpty();
  mode = 'skating';
  skate = new SkateGame(uiRoot, raceManager, gfx, particles, audio, outfit, board, skateTime, endless, {
    onHour: (time) => {
      skateTime = time;
      setTrackHour(time);
    },
    onToggleMute: () => audio.toggleMute(),
    onToggleFullscreen: toggleFullscreen,
    onExit: showMenu,
  });
}

function setTrackHour(time: TimeOfDay) {
  const world = TRACK_WORLDS[selectedTrack];
  gfx.setEnvironmentMode(world, time);
  syncDetail(true);
  raceManager.setHour(time);
  particles.setMood(time === 'night' ? 'night' : world === 'race_alpine' ? 'snow' : 'dusk');
}

function enterTrackAlone() {
  mp.leaveRoom(true);
  mpModalOpen = false;
  audio.unlock();
  paused = false;
  if (isTouchDevice()) {
    if (isStandalonePWA()) lockLandscapeOnly();
    else requestFullscreenAndLandscape();
  }
  clearPreview();
  match.cleanup();
  raceManager.loadTrack(selectedTrack);
  setWorldVisibility(TRACK_WORLDS[selectedTrack]);
  audio.setPaused(false);
  audio.setCrowd(0);
  audio.playMusic(selectedTrack);
}

let raceResults: { refresh: () => void } | null = null;

function endRaceGame() {
  mode = 'ended';
  paused = false;
  if (raceTouchControls) {
    raceTouchControls.destroy();
    raceTouchControls = null;
  }
  raceResults = renderRaceEndScreen(
    uiRoot,
    raceManager.cars,
    selectedTrack,
    raceManager.result,
    roomSeat(),
    () => (mp.role === 'host' ? hostStartRace() : startRaceGame()),
    backToLobby
  );
}

function prepareMatchHUD() {
  setWorldVisibility('battle');
  raceManager.cleanup();
  raceHud = null;
  if (raceTouchControls) {
    raceTouchControls.destroy();
    raceTouchControls = null;
  }
  audio.unlock();
  paused = false;
  const touch = isTouchDevice();
  if (touch) {
    autoAim = true;
    if (isStandalonePWA()) {
      lockLandscapeOnly();
    } else {
      requestFullscreenAndLandscape();
    }
  }
  clearPreview();
  if (touchControls) {
    touchControls.destroy();
    touchControls = null;
  }
  audio.setPaused(false);
  audio.setCrowd(1);
  audio.playMusic('arena');
  mode = 'playing';
  hud = createHUD(
    uiRoot,
    () => audio.toggleMute(),
    () => {
      autoAim = !autoAim;
    },
    toggleFullscreen,
    () => setPausedState(!paused),
    () => {
      if (mp.role === 'host') {
        const roster = match.buildMultiplayerRoster(mp.players);
        mp.hostStartMatch(roster);
      } else if (mp.role === 'solo') {
        startSoloGame();
      } else {
        setPausedState(false);
      }
    },
    () => {
      mp.leaveRoom(true);
      mpModalOpen = false;
      showMenu();
    },
    () => exitGame(),
    () => {
      const next = nextQuality(gfx.getQuality());
      changeQuality(next);
      return next;
    },
    gfx.getQuality(),
    touch
  );
  if (touch) {
    touchControls = createTouchControls(uiRoot);
  }
}

function startSoloGame() {
  prepareMatchHUD();
  match.startMatch(selectedCar, playerName || 'BẠN');
}

function startMultiplayerMatch(roster: RosterEntry[], role: NetRole, myId: string) {
  mpModalOpen = false;
  prepareMatchHUD();
  match.startMatchFromRoster(roster, role, myId);
}

function endGame() {
  mode = 'ended';
  paused = false;
  if (touchControls) {
    touchControls.destroy();
    touchControls = null;
  }
  const won = !match.cars.some((c) => c.score > match.player.score || (c.score === match.player.score && c.kills > match.player.kills));
  const unlocked = recordBattle(won, match.player.kills);
  if (unlocked.length) audio.playUnlock();
  renderEndScreen(
    uiRoot,
    match.cars,
    unlocked,
    roomSeat(),
    () => {
      if (mp.role === 'host') mp.hostStartMatch(match.buildMultiplayerRoster(mp.players));
      else startSoloGame();
    },
    backToLobby
  );
}

// Input Handling
const keys = new Set<string>();
let mouseDown = false;
const mouseNDC = new THREE.Vector2();
const raycaster = new THREE.Raycaster();
const groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
const aimPoint = new THREE.Vector3();

window.addEventListener('keydown', (e) => {
  const code = e.code;
  if (code === 'Escape' && (mode === 'playing' || mode === 'racing')) {
    setPausedState(!paused);
    return;
  }
  if (paused) return;
  if (mode === 'skating' && !e.repeat) skate?.onKey(code);
  if (mode === 'touring') {
    if (code === 'Escape') showMenu();
    else if (!e.repeat) tour?.onKey(code);
  }
  keys.add(code);
  if (mode === 'playing' && hud) {
    if (code === 'Digit1' || code === 'KeyQ') match.pickPlayerUpgradeByIndex(0, hud);
    if (code === 'Digit2' || code === 'KeyE') match.pickPlayerUpgradeByIndex(1, hud);
    if (code === 'Digit3' || code === 'KeyR') match.pickPlayerUpgradeByIndex(2, hud);
  } else if (mode === 'racing' && raceManager.player) {
    if (code === 'Space' || code === 'KeyE') {
      raceManager.player.itemUseQueued = true;
    }
    if (code === 'KeyR') {
      raceManager.resetPlayerToTrack();
    }
  }
});

window.addEventListener('keyup', (e) => {
  keys.delete(e.code);
});

window.addEventListener('mousemove', (e) => {
  mouseNDC.x = (e.clientX / window.innerWidth) * 2 - 1;
  mouseNDC.y = -(e.clientY / window.innerHeight) * 2 + 1;
});

window.addEventListener('mousedown', (e) => {
  if (e.button === 0) mouseDown = true;
});

window.addEventListener('mouseup', (e) => {
  if (e.button === 0) mouseDown = false;
});

// Camera tracking target
const camLook = new THREE.Vector3(0, 0, 0);

// Preload all real .glb 3D vehicles before showing Start Menu
uiRoot.innerHTML = `<div class="loading-screen">Đang tải xe…</div>`;
preloadVehicleModels().then(() => {
  showMenu();
});

let lastTime = performance.now();
let menuElapsed = 0;
const STILL = new THREE.Vector3();

function animate(now: number) {
  requestAnimationFrame(animate);
  const dt = Math.min(0.05, (now - lastTime) / 1000);
  lastTime = now;

  if (mode === 'menu') {
    menuElapsed += dt;
    props.update(dt, menuElapsed);
    arena.update(dt, menuElapsed, 0);
    if (previewRig) {
      previewRig.root.rotation.y = menuElapsed * 0.65;
      previewRig.updateVisuals(dt, menuElapsed, 10, 0, false, 0);
    }
    if (previewSkater) {
      previewSkater.root.rotation.y = menuElapsed * 0.5;
      previewSkater.update(dt, {
        stance: 'ride', lean: 0, load: 0, thrust: 0, onRail: false, spin: 0, flip: 0, boardPitch: 0, wobble: 0.01, velocity: STILL, streak: 0.2,
      });
    }
    gfx.camera.position.lerp(new THREE.Vector3(0, 2.7, 9.8), dt * 4);
    camLook.lerp(new THREE.Vector3(0, 0.1, 0), dt * 4);
    gfx.camera.lookAt(camLook);
    gfx.updateShadowTarget(0, 0);
  } else if (mode === 'playing' && hud) {
    // Pause match simulation while paused or while phone is in portrait orientation
    if (isFrozen()) {
      gfx.renderFrame();
      return;
    }

    // Player Controls (Keyboard + Multi-Touch Joystick/Nitro)
    let mx = 0;
    let mz = 0;
    if (keys.has('KeyW') || keys.has('ArrowUp')) mz -= 1;
    if (keys.has('KeyS') || keys.has('ArrowDown')) mz += 1;
    if (keys.has('KeyA') || keys.has('ArrowLeft')) mx -= 1;
    if (keys.has('KeyD') || keys.has('ArrowRight')) mx += 1;

    let wantsNitro = keys.has('Space');
    if (touchControls) {
      const ti = touchControls.getInput();
      if (ti.joystickActive) {
        mx = ti.moveX;
        mz = ti.moveZ;
      }
      if (ti.nitro) wantsNitro = true;
    }

    match.player.input.moveX = mx;
    match.player.input.moveZ = mz;
    match.player.input.nitro = wantsNitro;

    if (!autoAim) {
      match.player.input.fire = mouseDown;
      raycaster.setFromCamera(mouseNDC, gfx.camera);
      if (raycaster.ray.intersectPlane(groundPlane, aimPoint)) {
        match.player.input.aimWorldX = aimPoint.x;
        match.player.input.aimWorldZ = aimPoint.z;
      }
    }

    match.update(dt, hud, gfx.camera, autoAim, endGame);

    if (touchControls) {
      touchControls.updateNitroVisual(
        match.player.nitro,
        match.player.isUsingNitro,
        match.player.onOverdriveLane
      );
    }

    // Smooth ~39-degree angled follow camera + screen shake (FOV 48)
    const targetX = match.player.x;
    const targetZ = match.player.z;
    camLook.x = THREE.MathUtils.lerp(camLook.x, targetX, dt * 8);
    camLook.y = THREE.MathUtils.lerp(camLook.y, 1.0, dt * 8);
    camLook.z = THREE.MathUtils.lerp(camLook.z, targetZ, dt * 8);

    const shakeX = (Math.random() - 0.5) * match.screenShake;
    const shakeY = (Math.random() - 0.5) * match.screenShake;

    const desiredCamPos = new THREE.Vector3(
      camLook.x + shakeX,
      26 + shakeY,
      camLook.z + 34
    );
    gfx.camera.position.lerp(desiredCamPos, dt * 9);
    gfx.camera.lookAt(camLook);

    // Dynamic FOV speed boost when Nitro is active
    const targetFov = match.player.alive && match.player.input.nitro && match.player.nitro > 4 ? 52 : 46;
    if (Math.abs(gfx.camera.fov - targetFov) > 0.05) {
      gfx.camera.fov = THREE.MathUtils.lerp(gfx.camera.fov, targetFov, dt * 7);
      gfx.camera.updateProjectionMatrix();
    }
    gfx.updateShadowTarget(camLook.x, camLook.z);
  } else if (mode === 'racing' && raceHud) {
    if (isFrozen()) {
      gfx.renderFrame();
      return;
    }

    const touch = isTouchDevice();
    let throttle = keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0;
    let brake = keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0;
    let steer = 0;
    if (keys.has('KeyA') || keys.has('ArrowLeft')) steer -= 1;
    if (keys.has('KeyD') || keys.has('ArrowRight')) steer += 1;
    let drift = keys.has('ShiftLeft') || keys.has('ShiftRight');
    const rearView = keys.has('KeyC');

    if (touch && raceTouchControls) {
      const rt = raceTouchControls.getInput();
      throttle = 1; // Auto-accelerate on mobile
      steer = touchSettings.assist
        ? assistSteer(raceManager.player, raceManager.track, rt.steer)
        : rt.steer;
      drift = rt.drift;
      if (rt.useItem) raceManager.player.itemUseQueued = true;
    }

    raceManager.player.input.throttle = throttle;
    raceManager.player.input.brake = brake;
    raceManager.player.input.steer = steer;
    raceManager.player.input.drift = drift;
    raceManager.player.input.rearView = rearView;

    raceManager.update(dt, raceHud, gfx.camera, endRaceGame);

    if (raceTouchControls) {
      raceTouchControls.updateItemVisual(
        raceManager.player.heldItem,
        raceManager.player.heldCharges,
        raceManager.player.driftTier
      );
    }

    gfx.updateShadowTarget(raceManager.player.x, raceManager.player.z);
  } else if (mode === 'skating' && skate) {
    if (!isFrozen()) skate.update(dt, keys);
  } else if (mode === 'touring' && tour) {
    if (!isFrozen()) tour.update(dt, keys);
  } else if (mode === 'ended' && raceManager.link && raceHud) {
    // Others in the room are still racing: keep the world and the standings alive behind the results.
    raceManager.update(dt, raceHud, gfx.camera, () => {});
    raceResults?.refresh();
    gfx.updateShadowTarget(raceManager.player.x, raceManager.player.z);
  } else if (mode === 'ended') {
    menuElapsed += dt;
    props.update(dt, menuElapsed);
    arena.update(dt, menuElapsed, 0);
  }

  gfx.renderFrame();
}

requestAnimationFrame(animate);
