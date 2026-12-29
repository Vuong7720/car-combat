import * as THREE from 'three';
import { RGBELoader } from 'three/examples/jsm/loaders/RGBELoader.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { isTouchDevice } from '../utils/mobile';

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
  const isMobile = isTouchDevice();

  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: !isMobile,
    powerPreference: 'high-performance',
  });

  renderer.setPixelRatio(Math.min(window.devicePixelRatio, isMobile ? 1.35 : 2));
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
  const shadowRes = isMobile ? 1024 : 2048;
  sunLight.shadow.mapSize.set(shadowRes, shadowRes);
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

  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));

  const bloomScale = isMobile ? 0.5 : 1.0;
  const bloomPass = new UnrealBloomPass(
    new THREE.Vector2(window.innerWidth * bloomScale, window.innerHeight * bloomScale),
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

  const resize = () => {
    const w = window.innerWidth;
    const h = window.innerHeight;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h);
    composer.setSize(w, h);
    bloomPass.resolution.set(w * bloomScale, h * bloomScale);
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
