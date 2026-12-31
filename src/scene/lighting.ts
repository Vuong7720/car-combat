import * as THREE from 'three';
import { createAlpineSkyMaterial } from '../race/shaders/alpineShaders';
import { createDuskSkyMaterial } from '../race/shaders/duskShaders';
import { applyMood, Mood, moodFor, SKY_UNIFORMS, NATIVE_TIME, SkyKind, TimeOfDay } from '../race/shaders/mood';
import { createNightSkyMaterial } from '../race/shaders/nightShaders';
import { RaceTrackId } from '../race/raceTypes';
import { linkSunShadow } from '../race/hd/hdMaterials';
import { CinematicFilter } from './cinematicFilter';
import { createResolutionGovernor } from './resolutionGovernor';
import { isTouchDevice } from '../utils/mobile';

export type GraphicsQuality = 'ultra' | 'high' | 'smooth';

/** Next setting when the graphics button is pressed. Phones have no photographed scenery. */
export const nextQuality = (q: GraphicsQuality): GraphicsQuality =>
  q === 'high' ? 'smooth' : q === 'smooth' ? (isTouchDevice() ? 'high' : 'ultra') : 'high';

export const SKY_MATERIALS: Record<SkyKind, () => THREE.ShaderMaterial> = {
  dusk: createDuskSkyMaterial, night: createNightSkyMaterial, snow: createAlpineSkyMaterial,
};

/** Reflection map rendered from the active mood's own sky, so paint and wet asphalt mirror the right scene. */
function createSkyReflections(renderer: THREE.WebGLRenderer, mood: Mood): THREE.Texture {
  const night = mood.sky === 'night';
  const scene = new THREE.Scene();
  const skyMat = SKY_MATERIALS[mood.sky]();
  const sky = new THREE.Mesh(new THREE.SphereGeometry(50, 32, 20), skyMat);
  const ground = new THREE.Mesh(
    new THREE.CircleGeometry(48, 24).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: mood.ground })
  );
  ground.position.y = -1.5;
  scene.add(sky, ground);
  // Rows of street lamps give car bodies moving-looking highlights
  const lampGeo = new THREE.SphereGeometry(0.9, 8, 6);
  const lampMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(9, 5.6, 2.6) });
  for (let i = 0; night && i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + 0.3;
    const lamp = new THREE.Mesh(lampGeo, lampMat);
    lamp.position.set(Math.cos(a) * 15, 8, Math.sin(a) * 15);
    scene.add(lamp);
  }
  const pmrem = new THREE.PMREMGenerator(renderer);
  const texture = pmrem.fromScene(scene, 0.01, 0.1, 100).texture;
  pmrem.dispose();
  for (const r of [sky.geometry, skyMat, ground.geometry, ground.material, lampGeo, lampMat]) r.dispose();
  return texture;
}

export type SceneEnvironmentMode = 'battle' | 'race_sunset' | 'race_neon' | 'race_alpine';

const TRACK_OF: Record<Exclude<SceneEnvironmentMode, 'battle'>, RaceTrackId> = {
  race_sunset: 'sunset_bay', race_neon: 'neon_canyon', race_alpine: 'frost_peak',
};

export interface SceneGraphics {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  sunLight: THREE.DirectionalLight;
  renderFrame: () => void;
  updateShadowTarget: (x: number, z: number) => void;
  /** `time` defaults to the hour the track is raced at. */
  setEnvironmentMode: (mode: SceneEnvironmentMode, time?: TimeOfDay) => void;
  /** Pool of light ahead of the car after dark. */
  setHeadlight: (at: { x: number; y: number; z: number } | null) => void;
  /** Renders the current view at high resolution. */
  capture: () => Promise<Blob | null>;
  setQuality: (quality: GraphicsQuality) => void;
  /** Turns on the film look and the wide sun shadow that belong to photographed scenery. */
  setCinematic: (on: boolean) => void;
  getQuality: () => GraphicsQuality;
  resize: () => void;
}

export function initSceneGraphics(canvas: HTMLCanvasElement): SceneGraphics {
  const isMobile = isTouchDevice();
  let quality: GraphicsQuality = 'high';

  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    powerPreference: 'high-performance',
  });

  // Mobile: native hardware MSAA at crisp 1.75x DPR (sharp AND 60 FPS without HalfFloat Bloom overhead)
  const initialMaxPR = isMobile ? 1.75 : 2;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, initialMaxPR));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = isMobile ? THREE.PCFShadowMap : THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = isMobile ? 1.04 : 0.98;

  let envMode: SceneEnvironmentMode = 'battle';
  const scene = new THREE.Scene();
  const skyReflections = new Map<Mood, THREE.Texture>();
  /** Set when a track is shown at another hour than its own. */
  let movedSun: THREE.Vector3 | null = null;

  const camera = new THREE.PerspectiveCamera(46, window.innerWidth / window.innerHeight, 0.5, 650);
  camera.position.set(0, 26, 34);
  camera.lookAt(0, 0, 0);

  const hemiLight = new THREE.HemisphereLight('#ffe5c2', '#121e33', 0.42);
  hemiLight.position.set(0, 60, 0);
  scene.add(hemiLight);

  const sunLight = new THREE.DirectionalLight('#ffebd2', 2.25);
  sunLight.position.set(55, 62, 42);
  sunLight.castShadow = true;
  const shadowSize = isMobile ? 1024 : 2048;
  sunLight.shadow.mapSize.set(shadowSize, shadowSize);
  sunLight.shadow.camera.near = 10;
  sunLight.shadow.camera.far = 220;
  const d = 64;
  sunLight.shadow.camera.left = -d;
  sunLight.shadow.camera.right = d;
  sunLight.shadow.camera.top = d;
  sunLight.shadow.camera.bottom = -d;
  sunLight.shadow.bias = -0.00035;
  sunLight.shadow.normalBias = 0.025;
  scene.add(sunLight);
  scene.add(sunLight.target);

  const rimLight = new THREE.DirectionalLight('#7dd3fc', 0.75);
  rimLight.position.set(-55, 30, -48);
  scene.add(rimLight);

  const centerSpot = new THREE.PointLight('#e0f2fe', 10, 38, 1.5);
  centerSpot.position.set(0, 12, 2);
  scene.add(centerSpot);

  const setHeadlight: SceneGraphics['setHeadlight'] = (at) => {
    centerSpot.color.set(at ? '#ffe3b8' : '#e0f2fe');
    centerSpot.intensity = at ? 70 : 10;
    if (at) centerSpot.position.set(at.x, at.y, at.z);
    else centerSpot.position.set(0, 12, 2);
  };

  const setEnvironmentMode = (nextMode: SceneEnvironmentMode, time?: TimeOfDay) => {
    envMode = nextMode;
    const track = nextMode === 'battle' ? 'sunset_bay' : TRACK_OF[nextMode];
    const mood = moodFor(track, time ?? NATIVE_TIME[track]);
    movedSun = time && time !== NATIVE_TIME[track] ? mood.sunDir : null;
    applyMood(mood);
    setHeadlight(null);
    if (!skyReflections.has(mood)) skyReflections.set(mood, createSkyReflections(renderer, mood));
    scene.environment = skyReflections.get(mood)!;
    rimLight.intensity = nextMode === 'race_sunset' ? 0.75 : 1.1;
    if (mood.uNight) rimLight.intensity = 0.4;
    rimLight.color.set(nextMode === 'race_neon' ? '#ffb070' : nextMode === 'battle' ? '#ffe9cf' : '#7dd3fc');
    // In the arena this is the floodlights filling in from the camera side
    if (nextMode === 'battle') rimLight.position.set(35, 48, 70);
    else rimLight.position.set(-55, 30, -48);
    if (nextMode !== 'battle') {
      camera.far = 2600;
      camera.fov = 57;
      camera.updateProjectionMatrix();
      scene.fog = new THREE.FogExp2(...mood.fog);
      scene.background = new THREE.Color(mood.background);
      sunLight.color.set(mood.sun[0]);
      sunLight.intensity = mood.sun[1];
      hemiLight.color.set(mood.hemi[0]);
      hemiLight.groundColor.set(mood.hemi[1]);
      hemiLight.intensity = mood.hemi[2];
      scene.environmentIntensity = mood.envIntensity;
    } else {
      camera.far = 1400;
      camera.fov = 46;
      camera.updateProjectionMatrix();
      scene.fog = new THREE.FogExp2('#d9a88e', 0.0009);
      scene.background = new THREE.Color('#e8b594');
      sunLight.color.set('#ffc68c');
      sunLight.intensity = 3.3;
      hemiLight.color.set('#b9c8e8');
      hemiLight.groundColor.set('#6b523c');
      hemiLight.intensity = 0.75;
      scene.environmentIntensity = 0.75;
    }
    governor.reset();
    applyResolution();
  };

  const updateShadowTarget = (x: number, z: number) => {
    sunLight.target.position.set(x, 0, z);
    if (movedSun) {
      sunLight.position.set(x + movedSun.x * 150, movedSun.y * 150, z + movedSun.z * 150);
    } else if (envMode === 'race_sunset') {
      sunLight.position.set(x - 84, 46, z - 120);
    } else if (envMode === 'race_alpine') {
      sunLight.position.set(x - 87, 59, z - 92);
    } else if (envMode === 'race_neon') {
      sunLight.position.set(x + 65, 70, z - 90);
    } else {
      sunLight.position.set(x - 58, 58, z - 74);
    }
    // Tall trees far towards the low sun have to fit in as well
    if (filter) sunLight.position.sub(sunLight.target.position).multiplyScalar(2.3).add(sunLight.target.position);
    sunLight.target.updateMatrixWorld();
  };

  let filter: CinematicFilter | null = null;
  const setCinematic = (on: boolean) => {
    if (on === (filter !== null)) return;
    filter?.dispose();
    filter = on ? new CinematicFilter(renderer) : null;
    const cam = sunLight.shadow.camera;
    const reach = on ? 105 : 64;
    Object.assign(cam, { left: -reach, right: reach, top: reach, bottom: -reach, far: on ? 620 : 220 });
    cam.updateProjectionMatrix();
    governor.reset();
  };
  const draw = () => {
    if (!filter) return renderer.render(scene, camera);
    linkSunShadow(sunLight);
    filter.render(scene, camera, SKY_UNIFORMS.uSunDir.value, SKY_UNIFORMS.uSunCol.value);
  };

  const governor = createResolutionGovernor();
  const applyResolution = () => {
    const w = window.innerWidth;
    const h = window.innerHeight;
    // The race scenery is shaded per pixel, so it starts from a lower ceiling than the arena
    const maxPR =
      envMode === 'battle' ? (quality !== 'smooth' ? (isMobile ? 1.75 : 2) : isMobile ? 1.15 : 1.25) : quality !== 'smooth' ? 1.5 : 1.0;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, maxPR) * governor.scale);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h);
  };

  const setQuality = (next: GraphicsQuality) => {
    quality = next;
    applyResolution();
  };

  const renderFrame = () => {
    if (governor.frame(performance.now())) applyResolution();
    draw();
  };

  const capture = () => {
    renderer.setPixelRatio(Math.min(2, 3840 / window.innerWidth));
    draw();
    const blob = new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/png'));
    applyResolution();
    draw();
    return blob;
  };

  const resize = () => {
    applyResolution();
  };

  window.addEventListener('resize', resize);

  return {
    renderer,
    scene,
    camera,
    sunLight,
    renderFrame,
    updateShadowTarget,
    setEnvironmentMode,
    setHeadlight,
    capture,
    setQuality,
    setCinematic,
    getQuality: () => quality,
    resize,
  };
}
