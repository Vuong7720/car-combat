import * as THREE from 'three';
import { createDuskSkyMaterial } from '../race/shaders/duskShaders';
import { createNightSkyMaterial } from '../race/shaders/nightShaders';
import { RGBELoader } from 'three/examples/jsm/loaders/RGBELoader.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { isTouchDevice } from '../utils/mobile';

export type GraphicsQuality = 'high' | 'smooth';

/** Reflection map rendered from the track's own sky, so paint and wet asphalt mirror the right scene. */
function createSkyReflections(renderer: THREE.WebGLRenderer, mode: 'race_sunset' | 'race_neon'): THREE.Texture {
  const night = mode === 'race_neon';
  const scene = new THREE.Scene();
  const skyMat = night ? createNightSkyMaterial() : createDuskSkyMaterial();
  const sky = new THREE.Mesh(new THREE.SphereGeometry(50, 32, 20), skyMat);
  const ground = new THREE.Mesh(
    new THREE.CircleGeometry(48, 24).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: night ? '#0b0d14' : '#5a4c42' })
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

export type SceneEnvironmentMode = 'battle' | 'race_sunset' | 'race_neon';

export interface SceneGraphics {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  composer: EffectComposer;
  sunLight: THREE.DirectionalLight;
  renderFrame: () => void;
  updateShadowTarget: (x: number, z: number) => void;
  setEnvironmentMode: (mode: SceneEnvironmentMode) => void;
  setQuality: (quality: GraphicsQuality) => void;
  getQuality: () => GraphicsQuality;
  resize: () => void;
}

export function initSceneGraphics(canvas: HTMLCanvasElement): SceneGraphics {
  const isMobile = isTouchDevice();
  let quality: GraphicsQuality = 'high';
  // On mobile, bypass heavy HalfFloat EffectComposer/Bloom and render directly with native hardware MSAA!
  let useComposer = !isMobile;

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
  scene.background = new THREE.Color('#091122');
  scene.fog = new THREE.FogExp2('#101c33', 0.00135);

  let battleHdrBg: THREE.Texture | null = null;
  let dayReflections: THREE.Texture | null = null;
  const skyReflections: Partial<Record<SceneEnvironmentMode, THREE.Texture>> = {};
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  new RGBELoader().load('/assets/hdr/sunset_stadium.hdr', (hdrTex) => {
    hdrTex.mapping = THREE.EquirectangularReflectionMapping;
    const envRT = pmrem.fromEquirectangular(hdrTex);
    dayReflections = envRT.texture;
    battleHdrBg = hdrTex;
    pmrem.dispose();
    // The HDR can finish loading after a race has started
    if (envMode !== 'battle') return;
    scene.environment = dayReflections;
    scene.environmentIntensity = 0.72;
    scene.background = hdrTex;
    scene.backgroundBlurriness = 0.06;
    scene.backgroundIntensity = 0.68;
  });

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

  // Multisampled WebGL2 render target keeps edges razor-sharp through post-processing
  const isWebGL2 = renderer.capabilities.isWebGL2;
  const pr = renderer.getPixelRatio();
  const renderTarget = new THREE.WebGLRenderTarget(
    Math.max(1, Math.floor(window.innerWidth * pr)),
    Math.max(1, Math.floor(window.innerHeight * pr)),
    {
      type: THREE.HalfFloatType,
      samples: isWebGL2 ? 4 : 0,
    }
  );
  const composer = new EffectComposer(renderer, renderTarget);
  composer.addPass(new RenderPass(scene, camera));

  const bloomPass = new UnrealBloomPass(
    new THREE.Vector2(window.innerWidth, window.innerHeight),
    0.18,
    0.32,
    1.05
  );
  composer.addPass(bloomPass);
  composer.addPass(new OutputPass());

  const setEnvironmentMode = (nextMode: SceneEnvironmentMode) => {
    envMode = nextMode;
    scene.environment =
      nextMode === 'battle' ? dayReflections : (skyReflections[nextMode] ??= createSkyReflections(renderer, nextMode));
    rimLight.intensity = nextMode === 'race_neon' ? 1.1 : 0.75;
    rimLight.color.set(nextMode === 'race_neon' ? '#ffb070' : '#7dd3fc');
    if (nextMode === 'race_sunset') {
      camera.far = 2600;
      camera.fov = 57;
      camera.updateProjectionMatrix();
      scene.fog = new THREE.FogExp2('#d9a88e', 0.00085);
      scene.background = new THREE.Color('#e8b594');
      sunLight.color.set('#ffc284');
      sunLight.intensity = 3.4;
      hemiLight.color.set('#b9c8e8');
      hemiLight.groundColor.set('#6b523c');
      hemiLight.intensity = 0.7;
      scene.environmentIntensity = 0.7;
      useComposer = false;
      const raceMaxPR = quality === 'high' ? 1.5 : 1.0;
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, raceMaxPR));
      renderer.setSize(window.innerWidth, window.innerHeight);
    } else if (nextMode === 'race_neon') {
      camera.far = 2600;
      camera.fov = 57;
      camera.updateProjectionMatrix();
      scene.fog = new THREE.FogExp2('#232848', 0.0013);
      scene.background = new THREE.Color('#0b1024');
      sunLight.color.set('#cfd8ff');
      sunLight.intensity = 1.9;
      hemiLight.color.set('#8fa2e0');
      hemiLight.groundColor.set('#2a2018');
      hemiLight.intensity = 1.25;
      scene.environmentIntensity = 1.25;
      useComposer = false;
      const raceMaxPR = quality === 'high' ? 1.5 : 1.0;
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, raceMaxPR));
      renderer.setSize(window.innerWidth, window.innerHeight);
    } else {
      camera.far = 650;
      camera.fov = 46;
      camera.updateProjectionMatrix();
      scene.fog = new THREE.FogExp2('#101c33', 0.00135);
      scene.background = battleHdrBg ?? new THREE.Color('#091122');
      sunLight.color.set('#ffebd2');
      sunLight.intensity = 2.25;
      hemiLight.color.set('#ffe5c2');
      hemiLight.groundColor.set('#121e33');
      hemiLight.intensity = 0.42;
      scene.environmentIntensity = 0.72;
      useComposer = !isMobile && quality === 'high';
      applyResolution();
    }
  };

  const updateShadowTarget = (x: number, z: number) => {
    sunLight.target.position.set(x, 0, z);
    if (envMode === 'race_sunset') {
      sunLight.position.set(x - 84, 46, z - 120);
    } else if (envMode === 'race_neon') {
      sunLight.position.set(x + 65, 70, z - 90);
    } else {
      sunLight.position.set(x + 55, 62, z + 42);
    }
    sunLight.target.updateMatrixWorld();
  };

  const applyResolution = () => {
    const w = window.innerWidth;
    const h = window.innerHeight;
    const maxPR =
      quality === 'high' ? (isMobile ? 1.75 : 2) : isMobile ? 1.15 : 1.25;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, maxPR));
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h);
    if (useComposer) {
      composer.setSize(w, h);
      const bloomScale = quality === 'high' ? 1.0 : 0.5;
      bloomPass.resolution.set(w * bloomScale, h * bloomScale);
    }
  };

  const setQuality = (next: GraphicsQuality) => {
    quality = next;
    useComposer = envMode === 'battle' && !isMobile && quality === 'high';
    applyResolution();
  };

  const renderFrame = () => {
    if (useComposer) {
      composer.render();
    } else {
      renderer.render(scene, camera);
    }
  };

  const resize = () => {
    applyResolution();
  };

  window.addEventListener('resize', resize);

  return {
    renderer,
    scene,
    camera,
    composer,
    sunLight,
    renderFrame,
    updateShadowTarget,
    setEnvironmentMode,
    setQuality,
    getQuality: () => quality,
    resize,
  };
}
