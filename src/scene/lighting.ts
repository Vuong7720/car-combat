import * as THREE from 'three';
import { RGBELoader } from 'three/examples/jsm/loaders/RGBELoader.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';

export interface SceneGraphics {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  composer: EffectComposer;
  sunLight: THREE.DirectionalLight;
  updateShadowTarget: (x: number, z: number) => void;
  resize: () => void;
}

export function initSceneGraphics(canvas: HTMLCanvasElement): SceneGraphics {
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    powerPreference: 'high-performance',
  });

  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.96;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#0c1426');
  scene.fog = new THREE.Fog('#18243d', 240, 560);

  // Load real Poly Haven Sunset HDRI for cinematic PBR car reflections & skybox
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  new RGBELoader().load('/assets/hdr/sunset_stadium.hdr', (hdrTex) => {
    hdrTex.mapping = THREE.EquirectangularReflectionMapping;
    const envRT = pmrem.fromEquirectangular(hdrTex);
    scene.environment = envRT.texture;
    scene.environmentIntensity = 0.85;
    scene.background = hdrTex;
    scene.backgroundBlurriness = 0.08;
    scene.backgroundIntensity = 0.72;
    pmrem.dispose();
  });

  const camera = new THREE.PerspectiveCamera(46, window.innerWidth / window.innerHeight, 0.5, 650);
  camera.position.set(0, 26, 34);
  camera.lookAt(0, 0, 0);

  // Subtle hemisphere fill
  const hemiLight = new THREE.HemisphereLight('#ffd6a5', '#1b263b', 0.35);
  hemiLight.position.set(0, 60, 0);
  scene.add(hemiLight);

  // Golden-hour Sunset Stadium Key Light (45-deg crisp shadows)
  const sunLight = new THREE.DirectionalLight('#ffdfb8', 2.2);
  sunLight.position.set(55, 62, 42);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(2048, 2048);
  sunLight.shadow.camera.near = 10;
  sunLight.shadow.camera.far = 220;
  const d = 62;
  sunLight.shadow.camera.left = -d;
  sunLight.shadow.camera.right = d;
  sunLight.shadow.camera.top = d;
  sunLight.shadow.camera.bottom = -d;
  sunLight.shadow.bias = -0.0004;
  sunLight.shadow.normalBias = 0.03;
  scene.add(sunLight);
  scene.add(sunLight.target);

  // Cool eSports Stadium Cyan-Blue Rim Light for metallic edge pop
  const rimLight = new THREE.DirectionalLight('#38bdf8', 0.75);
  rimLight.position.set(-55, 28, -45);
  scene.add(rimLight);

  // Post-processing: RenderPass -> Crisp selective Bloom -> OutputPass
  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));

  const bloomPass = new UnrealBloomPass(
    new THREE.Vector2(window.innerWidth, window.innerHeight),
    0.28, // clean subtle glow
    0.38,
    0.95  // strict threshold: ONLY projectiles, nitro, neon trims & explosions bloom
  );
  composer.addPass(bloomPass);
  composer.addPass(new OutputPass());

  const updateShadowTarget = (x: number, z: number) => {
    sunLight.target.position.set(x, 0, z);
    sunLight.position.set(x + 55, 62, z + 42);
    sunLight.target.updateMatrixWorld();
  };

  const resize = () => {
    const w = window.innerWidth;
    const h = window.innerHeight;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h);
    composer.setSize(w, h);
    bloomPass.resolution.set(w, h);
  };

  window.addEventListener('resize', resize);

  return {
    renderer,
    scene,
    camera,
    composer,
    sunLight,
    updateShadowTarget,
    resize,
  };
}
