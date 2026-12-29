import * as THREE from 'three';
import { RGBELoader } from 'three/examples/jsm/loaders/RGBELoader.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';

export type GraphicsQuality = 'high' | 'smooth';

export interface SceneGraphics {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  composer: EffectComposer;
  sunLight: THREE.DirectionalLight;
  updateShadowTarget: (x: number, z: number) => void;
  setQuality: (quality: GraphicsQuality) => void;
  getQuality: () => GraphicsQuality;
  resize: () => void;
}

export function initSceneGraphics(canvas: HTMLCanvasElement): SceneGraphics {
  let quality: GraphicsQuality = 'high';

  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    powerPreference: 'high-performance',
  });

  // Always start sharp (pixelRatio up to 2 on both PC & mobile) so mobile screens aren't blurry
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.98;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#091122');
  scene.fog = new THREE.FogExp2('#101c33', 0.00135);

  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  new RGBELoader().load('/assets/hdr/sunset_stadium.hdr', (hdrTex) => {
    hdrTex.mapping = THREE.EquirectangularReflectionMapping;
    const envRT = pmrem.fromEquirectangular(hdrTex);
    scene.environment = envRT.texture;
    scene.environmentIntensity = 0.72;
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
  sunLight.shadow.mapSize.set(2048, 2048);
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

  const updateShadowTarget = (x: number, z: number) => {
    sunLight.target.position.set(x, 0, z);
    sunLight.position.set(x + 55, 62, z + 42);
    sunLight.target.updateMatrixWorld();
  };

  const applyResolution = () => {
    const w = window.innerWidth;
    const h = window.innerHeight;
    const maxPR = quality === 'high' ? 2 : 1.25;
    const bloomScale = quality === 'high' ? 1.0 : 0.5;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, maxPR));
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h);
    composer.setSize(w, h);
    bloomPass.resolution.set(w * bloomScale, h * bloomScale);
  };

  const setQuality = (next: GraphicsQuality) => {
    quality = next;
    bloomPass.enabled = true;
    applyResolution();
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
    updateShadowTarget,
    setQuality,
    getQuality: () => quality,
    resize,
  };
}
