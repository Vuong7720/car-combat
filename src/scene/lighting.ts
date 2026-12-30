import * as THREE from 'three';
import { RGBELoader } from 'three/examples/jsm/loaders/RGBELoader.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { isTouchDevice } from '../utils/mobile';

export type GraphicsQuality = 'high' | 'smooth';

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

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#091122');
  scene.fog = new THREE.FogExp2('#101c33', 0.00135);

  let battleHdrBg: THREE.Texture | null = null;
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  new RGBELoader().load('/assets/hdr/sunset_stadium.hdr', (hdrTex) => {
    hdrTex.mapping = THREE.EquirectangularReflectionMapping;
    const envRT = pmrem.fromEquirectangular(hdrTex);
    scene.environment = envRT.texture;
    scene.environmentIntensity = 0.72;
    battleHdrBg = hdrTex;
    scene.background = hdrTex;
    scene.backgroundBlurriness = 0.06;
    scene.backgroundIntensity = 0.68;
    pmrem.dispose();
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

  let envMode: SceneEnvironmentMode = 'battle';

  const setEnvironmentMode = (nextMode: SceneEnvironmentMode) => {
    envMode = nextMode;
    if (nextMode === 'race_sunset') {
      camera.far = 2600;
      camera.fov = 57;
      camera.updateProjectionMatrix();
      scene.fog = new THREE.FogExp2('#e88a68', 0.00042);
      scene.background = new THREE.Color('#ff7b3b');
      sunLight.color.set('#ffd29d');
      sunLight.intensity = 2.9;
      hemiLight.color.set('#ffc994');
      hemiLight.groundColor.set('#282d52');
      hemiLight.intensity = 0.48;
      scene.environmentIntensity = 0.78;
      useComposer = false;
      const raceMaxPR = quality === 'high' ? 1.5 : 1.0;
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, raceMaxPR));
      renderer.setSize(window.innerWidth, window.innerHeight);
    } else if (nextMode === 'race_neon') {
      camera.far = 2600;
      camera.fov = 57;
      camera.updateProjectionMatrix();
      scene.fog = new THREE.FogExp2('#1a0d36', 0.00055);
      scene.background = new THREE.Color('#09071a');
      sunLight.color.set('#a5f3fc');
      sunLight.intensity = 2.4;
      hemiLight.color.set('#c084fc');
      hemiLight.groundColor.set('#0f172a');
      hemiLight.intensity = 0.58;
      scene.environmentIntensity = 0.85;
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
      sunLight.position.set(x - 75, 58, z - 95);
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
