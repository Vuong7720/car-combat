import * as THREE from 'three';
import { ARENA } from '../config/constants';
import {
  createGrassPitchTexture,
  createLEDBoardTexture,
  LEDBoardController,
} from '../models/textures';

function createRoundedRectShape(w: number, h: number, r: number): THREE.Shape {
  const hw = w / 2;
  const hh = h / 2;
  const shape = new THREE.Shape();
  shape.moveTo(-hw + r, -hh);
  shape.lineTo(hw - r, -hh);
  shape.quadraticCurveTo(hw, -hh, hw, -hh + r);
  shape.lineTo(hw, hh - r);
  shape.quadraticCurveTo(hw, hh, hw - r, hh);
  shape.lineTo(-hw + r, hh);
  shape.quadraticCurveTo(-hw, hh, -hw, hh - r);
  shape.lineTo(-hw, -hh + r);
  shape.quadraticCurveTo(-hw, -hh, -hw + r, -hh);
  return shape;
}

export interface ArenaVisuals {
  group: THREE.Group;
  ledBoard: LEDBoardController;
  centerRingMesh: THREE.Mesh;
  triggerCheer: (duration?: number) => void;
  update: (dt: number, elapsed: number, powerupCountdown: number, mostWantedColor?: string | null) => void;
}

export function createArena(scene: THREE.Scene): ArenaVisuals {
  const group = new THREE.Group();

  // 1. Outer Concrete/Asphalt Stadium Apron
  const outerBaseGeo = new THREE.PlaneGeometry(760, 640);
  const outerBaseMat = new THREE.MeshStandardMaterial({
    color: '#0e1524',
    roughness: 0.92,
    metalness: 0.1,
  });
  const outerBase = new THREE.Mesh(outerBaseGeo, outerBaseMat);
  outerBase.rotation.x = -Math.PI / 2;
  outerBase.position.y = -0.2;
  outerBase.receiveShadow = true;
  group.add(outerBase);

  // 2. Multi-Zone Arena Surface (Outer High-Speed Asphalt Ring + Inner Pro Emerald Turf)
  const pitchShape = createRoundedRectShape(ARENA.WIDTH, ARENA.DEPTH, ARENA.CORNER_RADIUS);
  const pitchGeo = new THREE.ShapeGeometry(pitchShape, 28);
  pitchGeo.rotateX(-Math.PI / 2);

  const posAttr = pitchGeo.attributes.position;
  const uvAttr = pitchGeo.attributes.uv;
  for (let i = 0; i < posAttr.count; i++) {
    const x = posAttr.getX(i);
    const z = posAttr.getZ(i);
    const u = (x + ARENA.HALF_W) / ARENA.WIDTH;
    const v = 1 - (z + ARENA.HALF_D) / ARENA.DEPTH;
    uvAttr.setXY(i, u, v);
  }
  uvAttr.needsUpdate = true;

  const grassTex = createGrassPitchTexture();
  const pitchMat = new THREE.MeshStandardMaterial({
    map: grassTex,
    roughness: 0.85,
    metalness: 0.06,
  });
  const pitchMesh = new THREE.Mesh(pitchGeo, pitchMat);
  pitchMesh.receiveShadow = true;
  group.add(pitchMesh);

  // Center powerup indicator ring
  const centerRingGeo = new THREE.RingGeometry(4.8, 6.0, 48);
  centerRingGeo.rotateX(-Math.PI / 2);
  const centerRingMat = new THREE.MeshBasicMaterial({
    color: '#f59e0b',
    transparent: true,
    opacity: 0.45,
    side: THREE.DoubleSide,
  });
  const centerRingMesh = new THREE.Mesh(centerRingGeo, centerRingMat);
  centerRingMesh.position.y = 0.04;
  group.add(centerRingMesh);

  // 3. Carbon-Steel Armored Perimeter Barrier Wall
  const outerWallShape = createRoundedRectShape(
    ARENA.WIDTH + ARENA.WALL_THICKNESS * 2,
    ARENA.DEPTH + ARENA.WALL_THICKNESS * 2,
    ARENA.CORNER_RADIUS + ARENA.WALL_THICKNESS
  );
  const innerHole = createRoundedRectShape(ARENA.WIDTH, ARENA.DEPTH, ARENA.CORNER_RADIUS);
  outerWallShape.holes.push(innerHole);

  const wallGeo = new THREE.ExtrudeGeometry(outerWallShape, {
    depth: ARENA.WALL_HEIGHT,
    bevelEnabled: true,
    bevelThickness: 0.35,
    bevelSize: 0.3,
    bevelSegments: 3,
    curveSegments: 28,
  });
  wallGeo.rotateX(-Math.PI / 2);

  const wallMat = new THREE.MeshStandardMaterial({
    color: '#1e293b',
    roughness: 0.38,
    metalness: 0.68,
  });
  const wallMesh = new THREE.Mesh(wallGeo, wallMat);
  wallMesh.castShadow = true;
  wallMesh.receiveShadow = true;
  group.add(wallMesh);

  // Dual Neon eSports LED Rim Strip along top of barrier wall
  const neonRimShape = createRoundedRectShape(
    ARENA.WIDTH + 1.1,
    ARENA.DEPTH + 1.1,
    ARENA.CORNER_RADIUS + 0.55
  );
  const neonInner = createRoundedRectShape(
    ARENA.WIDTH + 0.15,
    ARENA.DEPTH + 0.15,
    ARENA.CORNER_RADIUS + 0.08
  );
  neonRimShape.holes.push(neonInner);
  const neonGeo = new THREE.ExtrudeGeometry(neonRimShape, {
    depth: 0.28,
    bevelEnabled: false,
    curveSegments: 28,
  });
  neonGeo.rotateX(-Math.PI / 2);
  const neonMat = new THREE.MeshStandardMaterial({
    color: '#38bdf8',
    emissive: '#38bdf8',
    emissiveIntensity: 0.92,
    roughness: 0.25,
  });
  const neonRim = new THREE.Mesh(neonGeo, neonMat);
  neonRim.position.y = ARENA.WALL_HEIGHT + 0.25;
  group.add(neonRim);

  // 4. Modern Architectural eSports Stadium Colosseum (North, West, East — open South for broadcast camera)
  const steelDarkMat = new THREE.MeshStandardMaterial({
    color: '#161f33',
    roughness: 0.45,
    metalness: 0.72,
  });
  const steelMidMat = new THREE.MeshStandardMaterial({
    color: '#28354d',
    roughness: 0.38,
    metalness: 0.78,
  });
  const accentStripMat = new THREE.MeshStandardMaterial({
    color: '#f59e0b',
    emissive: '#f59e0b',
    emissiveIntensity: 0.82,
    roughness: 0.25,
  });
  const cyanStripMat = new THREE.MeshStandardMaterial({
    color: '#00f5d4',
    emissive: '#00f5d4',
    emissiveIntensity: 0.82,
    roughness: 0.25,
  });

  // 3 sleek illuminated stadium decks (NO childish pill-spectators!)
  for (let t = 0; t < 3; t++) {
    const pad = 12 + t * 11;
    const h = 4.5 + t * 5.0;
    const stripMat = t % 2 === 0 ? cyanStripMat : accentStripMat;

    // North grand deck
    const northDeck = new THREE.Mesh(
      new THREE.BoxGeometry(ARENA.WIDTH + pad * 2 + 12, h, 9.5),
      t % 2 === 0 ? steelDarkMat : steelMidMat
    );
    northDeck.position.set(0, h / 2, -(ARENA.HALF_D + pad + 4));
    northDeck.receiveShadow = true;
    group.add(northDeck);

    const northLED = new THREE.Mesh(
      new THREE.BoxGeometry(ARENA.WIDTH + pad * 2 + 12.2, 0.55, 0.4),
      stripMat
    );
    northLED.position.set(0, h - 0.5, -(ARENA.HALF_D + pad - 0.8));
    group.add(northLED);

    // West & East grand decks
    const sideLen = ARENA.DEPTH + pad + 8;
    for (const side of [-1, 1]) {
      const deck = new THREE.Mesh(
        new THREE.BoxGeometry(9.5, h, sideLen),
        t % 2 === 0 ? steelDarkMat : steelMidMat
      );
      deck.position.set(side * (ARENA.HALF_W + pad + 4), h / 2, -pad * 0.4);
      deck.receiveShadow = true;
      group.add(deck);

      const led = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.55, sideLen), stripMat);
      led.position.set(side * (ARENA.HALF_W + pad - 0.8), h - 0.5, -pad * 0.4);
      group.add(led);
    }
  }

  // Sweeping Architectural Steel Roof Arches along North & Side decks (Rocket League Colosseum vibe!)
  const archGeo = new THREE.TorusGeometry(26, 1.15, 10, 24, Math.PI * 0.58);
  for (let i = -5; i <= 5; i++) {
    const x = i * 28;
    const arch = new THREE.Mesh(archGeo, steelMidMat);
    arch.position.set(x, 12, -(ARENA.HALF_D + 36));
    arch.rotation.y = Math.PI / 2;
    arch.rotation.z = -0.15;
    group.add(arch);
  }
  for (const side of [-1, 1]) {
    for (let i = -3; i <= 2; i++) {
      const z = i * 32;
      const arch = new THREE.Mesh(archGeo, steelMidMat);
      arch.position.set(side * (ARENA.HALF_W + 36), 12, z);
      arch.rotation.y = side > 0 ? Math.PI : 0;
      arch.rotation.z = -0.15;
      group.add(arch);
    }
  }

  // 5. 6 Towering Steel Stadium Floodlight Masts
  const towerPositions = [
    [-ARENA.HALF_W - 22, -ARENA.HALF_D - 18],
    [0, -ARENA.HALF_D - 38],
    [ARENA.HALF_W + 22, -ARENA.HALF_D - 18],
    [-ARENA.HALF_W - 26, 0],
    [ARENA.HALF_W + 26, 0],
    [-ARENA.HALF_W - 36, ARENA.HALF_D + 6],
    [ARENA.HALF_W + 36, ARENA.HALF_D + 6],
  ];
  const lampPanelMat = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    emissive: '#fff4d6',
    emissiveIntensity: 2.2,
  });

  for (const [tx, tz] of towerPositions) {
    const tower = new THREE.Group();
    tower.position.set(tx, 0, tz);
    tower.lookAt(0, 0, 0);

    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 1.45, 42, 10), steelMidMat);
    pole.position.y = 21;
    tower.add(pole);

    const headBox = new THREE.Mesh(new THREE.BoxGeometry(12, 4.6, 1.8), steelDarkMat);
    headBox.position.set(0, 42, 0.8);
    headBox.rotation.x = 0.45;
    tower.add(headBox);

    const lampFace = new THREE.Mesh(new THREE.PlaneGeometry(10.8, 3.6), lampPanelMat);
    lampFace.position.set(0, 41.7, 1.8);
    lampFace.rotation.x = 0.45;
    tower.add(lampFace);

    group.add(tower);
  }

  // 6. Giant Suspended eSports Jumbotron at North Rim
  const ledBoard = createLEDBoardTexture();
  const boardGroup = new THREE.Group();
  boardGroup.position.set(0, 24, -ARENA.HALF_D - 18);

  const pillarGeo = new THREE.CylinderGeometry(1.1, 1.4, 24, 10);
  const pillarL = new THREE.Mesh(pillarGeo, steelMidMat);
  pillarL.position.set(-18, -11, 0);
  const pillarR = new THREE.Mesh(pillarGeo, steelMidMat);
  pillarR.position.set(18, -11, 0);
  boardGroup.add(pillarL, pillarR);

  const frameMesh = new THREE.Mesh(new THREE.BoxGeometry(46, 14.5, 2.2), steelDarkMat);
  boardGroup.add(frameMesh);

  const screenMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(43.5, 12.6),
    new THREE.MeshBasicMaterial({ map: ledBoard.texture })
  );
  screenMesh.position.z = 1.2;
  boardGroup.add(screenMesh);
  group.add(boardGroup);

  scene.add(group);

  let flashTimer = 0;

  const triggerCheer = (duration = 2.0) => {
    flashTimer = Math.max(flashTimer, duration);
  };

  const defaultNeonColor = new THREE.Color('#38bdf8');
  const targetNeonColor = new THREE.Color('#38bdf8');

  const update = (
    dt: number,
    elapsed: number,
    powerupCountdown: number,
    mostWantedColor?: string | null
  ) => {
    // Tint perimeter LED wall to the Most Wanted carrier's color
    if (mostWantedColor) {
      targetNeonColor.set(mostWantedColor);
    } else {
      targetNeonColor.copy(defaultNeonColor);
    }
    neonMat.color.lerp(targetNeonColor, Math.min(1, dt * 4));
    neonMat.emissive.lerp(targetNeonColor, Math.min(1, dt * 4));

    // Stadium neon pulse on KO celebration
    if (flashTimer > 0) {
      flashTimer = Math.max(0, flashTimer - dt);
      const pulse = 1.1 + Math.abs(Math.sin(elapsed * 18)) * 0.8;
      neonMat.emissiveIntensity = pulse;
      accentStripMat.emissiveIntensity = pulse;
    } else {
      neonMat.emissiveIntensity = mostWantedColor ? 1.15 : 0.92;
      accentStripMat.emissiveIntensity = 0.82;
    }

    // Center powerup ring pulse
    if (powerupCountdown > 0) {
      const pulse = 0.6 + 0.4 * Math.sin(elapsed * 14);
      centerRingMat.opacity = 0.45 + pulse * 0.45;
      centerRingMat.color.set('#00f5d4');
      centerRingMesh.scale.setScalar(1 + pulse * 0.16);
    } else {
      centerRingMat.opacity = 0.35 + 0.1 * Math.sin(elapsed * 2.5);
      centerRingMat.color.set('#f59e0b');
      centerRingMesh.scale.setScalar(1);
    }
  };

  return {
    group,
    ledBoard,
    centerRingMesh,
    triggerCheer,
    update,
  };
}
