import * as THREE from 'three';
import { RaceTrackId } from '../raceTypes';
import { NOISE_GLSL, NOISE_UNIFORMS } from './noise';

export type TimeOfDay = 'dawn' | 'day' | 'dusk' | 'night';
export type SkyKind = 'dusk' | 'snow' | 'night';
type RGB = [number, number, number];

/** Light, haze and cloud colours of one track at one hour. Every scenery shader reads the active one. */
interface MoodColors {
  uSunCol: RGB;
  uAmb: RGB;
  /** Horizon away from the sun, towards it, and right below it. */
  uHzA: RGB;
  uHzB: RGB;
  uHzC: RGB;
  uMid: RGB;
  uMidSun: RGB;
  uZenith: RGB;
  uHalo: RGB;
  uDisc: RGB;
  uCirrusA: RGB;
  uCirrusB: RGB;
  uShadeA: RGB;
  uShadeB: RGB;
  uLitA: RGB;
  uLitB: RGB;
  /** Tint of distant ranges. */
  uFar: RGB;
  /** Overhead sky as mirrored by water, ice and glass. */
  uSkyUp: RGB;
}

interface MoodLevels {
  /** 1 = cubic falloff of the horizon glow, 0 = the wide evening one. */
  uHzCubic: number;
  uHzCore: number;
  /** Extra lamps, glowing leaves and surf after dark. */
  uNight: number;
  /** Street and city lights. */
  uLamp: number;
  /** Brightness of foam, spray, petals and other things painted without a light model. */
  uWhite: number;
  /** Brightness of dark night-time albedos when the sun is up. */
  uLift: number;
  uAurora: number;
}

export interface Mood extends MoodColors, MoodLevels {
  sky: SkyKind;
  sunDir: THREE.Vector3;
  /** Settings for the engine's own lights, which light the road and the cars. */
  sun: [color: string, intensity: number];
  hemi: [sky: string, ground: string, intensity: number];
  envIntensity: number;
  fog: [color: string, density: number];
  background: string;
  /** Ground colour in the reflection map. */
  ground: string;
}

const dir = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z).normalize();

const SUNSET_DUSK: Mood = {
  sky: 'dusk',
  sunDir: dir(-0.56, 0.17, -0.8),
  uSunCol: [1.62, 1.06, 0.62], uAmb: [0.44, 0.5, 0.68],
  uHzA: [0.66, 0.6, 0.68], uHzB: [0.93, 0.7, 0.56], uHzC: [1, 0.77, 0.48], uHzCubic: 0, uHzCore: 1,
  uMid: [0.46, 0.55, 0.72], uMidSun: [0.78, 0.66, 0.64], uZenith: [0.17, 0.3, 0.53], uHalo: [1, 0.6, 0.26], uDisc: [5, 4.1, 2.6],
  uCirrusA: [0.86, 0.74, 0.76], uCirrusB: [1, 0.83, 0.66],
  uShadeA: [0.5, 0.48, 0.6], uShadeB: [0.78, 0.55, 0.5], uLitA: [0.96, 0.82, 0.76], uLitB: [1, 0.86, 0.62],
  uFar: [1, 1, 1], uSkyUp: [0.34, 0.45, 0.63],
  uNight: 0, uLamp: 1, uWhite: 1, uLift: 1, uAurora: 0,
  sun: ['#ffc284', 3.4], hemi: ['#b9c8e8', '#6b523c', 0.7], envIntensity: 0.7,
  fog: ['#d9a88e', 0.00085], background: '#e8b594', ground: '#5a4c42',
};

const FROST_DAY: Mood = {
  sky: 'snow',
  sunDir: dir(-0.62, 0.42, -0.66),
  uSunCol: [1.18, 1.07, 0.9], uAmb: [0.27, 0.36, 0.53],
  uHzA: [0.69, 0.79, 0.9], uHzB: [0.93, 0.92, 0.9], uHzC: [0.93, 0.92, 0.9], uHzCubic: 1, uHzCore: 0,
  uMid: [0.36, 0.58, 0.85], uMidSun: [0.36, 0.58, 0.85], uZenith: [0.12, 0.31, 0.63], uHalo: [1, 0.92, 0.78], uDisc: [6, 5.6, 4.8],
  uCirrusA: [0.97, 0.98, 1], uCirrusB: [0.97, 0.98, 1],
  uShadeA: [0.66, 0.73, 0.84], uShadeB: [0.66, 0.73, 0.84], uLitA: [1, 0.99, 0.96], uLitB: [1, 0.99, 0.96],
  uFar: [1, 1, 1], uSkyUp: [0.3, 0.5, 0.78],
  uNight: 0, uLamp: 1, uWhite: 1, uLift: 1, uAurora: 0,
  sun: ['#fff2dc', 3.1], hemi: ['#c2d8f5', '#aebccd', 0.6], envIntensity: 0.5,
  fog: ['#b9cbe0', 0.0009], background: '#b9cbe0', ground: '#aab6c6',
};

const NEON_NIGHT: Mood = {
  ...SUNSET_DUSK,
  sky: 'night',
  sunDir: dir(0.42, 0.24, -0.88),
  uSunCol: [1.05, 0.9, 0.95], uAmb: [0.5, 0.6, 0.96],
  uHzA: [0.115, 0.135, 0.285], uHzB: [0.46, 0.25, 0.4], uHzC: [0.46, 0.25, 0.4], uHzCubic: 1, uHzCore: 0,
  uSkyUp: [0.04, 0.055, 0.14],
  sun: ['#cfd8ff', 1.9], hemi: ['#8fa2e0', '#2a2018', 1.25], envIntensity: 1.25,
  fog: ['#232848', 0.0013], background: '#0b1024', ground: '#0b0d14',
};

/** The other hours, as what changes in the sky; each track then adds its own light levels. */
const DAWN: Partial<Mood> = {
  sunDir: dir(0.6, 0.15, 0.79),
  uHzA: [0.6, 0.62, 0.77], uHzB: [0.95, 0.72, 0.71], uHzC: [1, 0.81, 0.62], uHzCubic: 0, uHzCore: 1,
  uMid: [0.54, 0.62, 0.81], uMidSun: [0.86, 0.71, 0.75], uZenith: [0.23, 0.36, 0.62], uHalo: [1, 0.62, 0.48], uDisc: [5, 4, 3.2],
  uCirrusA: [0.88, 0.78, 0.84], uCirrusB: [1, 0.82, 0.76],
  uShadeA: [0.56, 0.55, 0.7], uShadeB: [0.8, 0.6, 0.64], uLitA: [0.98, 0.85, 0.86], uLitB: [1, 0.87, 0.76],
  uSkyUp: [0.4, 0.5, 0.7],
};
const DAY: Partial<Mood> = {
  sunDir: dir(-0.5, 0.68, -0.53),
  uHzA: [0.68, 0.79, 0.89], uHzB: [0.79, 0.86, 0.91], uHzC: [0.88, 0.91, 0.92], uHzCubic: 0, uHzCore: 0.6,
  uMid: [0.38, 0.6, 0.87], uMidSun: [0.52, 0.69, 0.89], uZenith: [0.11, 0.32, 0.69], uHalo: [0.9, 0.85, 0.7], uDisc: [6, 5.8, 5],
  uCirrusA: [0.95, 0.97, 1], uCirrusB: [1, 0.99, 0.96],
  uShadeA: [0.64, 0.72, 0.83], uShadeB: [0.7, 0.75, 0.83], uLitA: [1, 1, 1], uLitB: [1, 0.99, 0.95],
  uSkyUp: [0.24, 0.47, 0.79],
};
const NIGHT: Partial<Mood> = {
  sky: 'night',
  sunDir: NEON_NIGHT.sunDir,
  uHzA: [0.085, 0.125, 0.265], uHzB: [0.27, 0.27, 0.45], uHzC: [0.27, 0.27, 0.45], uHzCubic: 1, uHzCore: 0,
  uSkyUp: NEON_NIGHT.uSkyUp, uNight: 1, uWhite: 0.26,
  sun: ['#b4c6ff', 1.05], hemi: ['#7f95d8', '#1b1c26', 0.8], envIntensity: 0.9,
  fog: ['#1a2342', 0.0012], background: '#0b1024', ground: '#0b0d14',
};
const DUSK: Partial<Mood> = (({ sunDir, uHzA, uHzB, uHzC, uMid, uMidSun, uZenith, uHalo, uDisc, uCirrusA, uCirrusB, uShadeA, uShadeB, uLitA, uLitB, uSkyUp }) => ({
  sunDir, uHzA, uHzB, uHzC, uHzCubic: 0, uHzCore: 1, uMid, uMidSun, uZenith, uHalo, uDisc, uCirrusA, uCirrusB, uShadeA, uShadeB, uLitA, uLitB, uSkyUp,
}))(SUNSET_DUSK);

const LIGHTS = {
  dawn: { sun: ['#ffc7a4', 3], hemi: ['#bccbf0', '#6a5a52', 0.8], envIntensity: 0.75, fog: ['#d5b0ad', 0.00085], background: '#dcb6b4', ground: '#5c5352' },
  day: { sun: ['#fff4e2', 3.5], hemi: ['#bcd6f8', '#7a705c', 0.75], envIntensity: 0.6, fog: ['#b7cce0', 0.0007], background: '#b7cce0', ground: '#77715f' },
  dusk: { sun: SUNSET_DUSK.sun, hemi: SUNSET_DUSK.hemi, envIntensity: 0.7, fog: SUNSET_DUSK.fog, background: SUNSET_DUSK.background, ground: SUNSET_DUSK.ground },
} satisfies Record<string, Pick<Mood, 'sun' | 'hemi' | 'envIntensity' | 'fog' | 'background' | 'ground'>>;

/** Canyon rock and towers are painted dark for the night, so daylight has to be stronger there. */
const CITY_DAY: Partial<Mood> = { sky: 'dusk', uLamp: 0.12, uLift: 4.5 };

const MOODS: Record<RaceTrackId, Record<TimeOfDay, Mood>> = {
  sunset_bay: {
    dawn: { ...SUNSET_DUSK, ...DAWN, ...LIGHTS.dawn, uSunCol: [1.5, 1.0, 0.8], uAmb: [0.46, 0.5, 0.72] },
    day: { ...SUNSET_DUSK, ...DAY, ...LIGHTS.day, uSunCol: [1.3, 1.22, 1.06], uAmb: [0.42, 0.52, 0.68] },
    dusk: SUNSET_DUSK,
    night: { ...SUNSET_DUSK, ...NIGHT, uSunCol: [0.3, 0.37, 0.58], uAmb: [0.1, 0.135, 0.27] },
  },
  neon_canyon: {
    dawn: { ...NEON_NIGHT, ...DAWN, ...LIGHTS.dawn, ...CITY_DAY, uLamp: 0.4, uSunCol: [2.7, 1.75, 1.35], uAmb: [0.95, 1.0, 1.4] },
    day: { ...NEON_NIGHT, ...DAY, ...LIGHTS.day, ...CITY_DAY, uSunCol: [2.5, 2.3, 2.0], uAmb: [0.95, 1.1, 1.4] },
    dusk: { ...NEON_NIGHT, ...DUSK, ...LIGHTS.dusk, ...CITY_DAY, uLamp: 0.55, uLift: 3.4, uSunCol: [2.9, 1.85, 1.05], uAmb: [0.88, 0.95, 1.3] },
    night: NEON_NIGHT,
  },
  frost_peak: {
    dawn: { ...FROST_DAY, ...DAWN, ...LIGHTS.dawn, uSunCol: [1.2, 0.84, 0.72], uAmb: [0.36, 0.41, 0.62], uFar: [0.95, 0.82, 0.86] },
    day: FROST_DAY,
    dusk: { ...FROST_DAY, ...DUSK, ...LIGHTS.dusk, uSunCol: [1.32, 0.82, 0.5], uAmb: [0.36, 0.4, 0.58], uFar: [0.98, 0.78, 0.7] },
    night: { ...FROST_DAY, ...NIGHT, uSunCol: [0.26, 0.33, 0.5], uAmb: [0.095, 0.135, 0.255], uAurora: 1 },
  },
};

/** The hour each track is raced at. */
export const NATIVE_TIME: Record<RaceTrackId, TimeOfDay> = { sunset_bay: 'dusk', neon_canyon: 'night', frost_peak: 'day' };

export const moodFor = (track: RaceTrackId, time: TimeOfDay): Mood => MOODS[track][time];

const COLOR_KEYS = [
  'uSunCol', 'uAmb', 'uHzA', 'uHzB', 'uHzC', 'uMid', 'uMidSun', 'uZenith', 'uHalo', 'uDisc', 'uCirrusA', 'uCirrusB',
  'uShadeA', 'uShadeB', 'uLitA', 'uLitB', 'uFar', 'uSkyUp',
] as const satisfies (keyof MoodColors)[];
const LEVEL_KEYS = ['uHzCubic', 'uHzCore', 'uNight', 'uLamp', 'uWhite', 'uLift', 'uAurora'] as const satisfies (keyof MoodLevels)[];

const colorUniforms = Object.fromEntries(COLOR_KEYS.map((k) => [k, { value: new THREE.Vector3() }])) as Record<keyof MoodColors, { value: THREE.Vector3 }>;
const levelUniforms = Object.fromEntries(LEVEL_KEYS.map((k) => [k, { value: 0 }])) as Record<keyof MoodLevels, { value: number }>;
const sunDirUniform = { value: new THREE.Vector3() };

/** Shared by every scenery material: changing the mood repaints them all at once. */
export const SKY_UNIFORMS = { ...NOISE_UNIFORMS, ...colorUniforms, ...levelUniforms, uSunDir: sunDirUniform };

export function applyMood(mood: Mood) {
  for (const k of COLOR_KEYS) colorUniforms[k].value.set(...mood[k]);
  for (const k of LEVEL_KEYS) levelUniforms[k].value = mood[k];
  sunDirUniform.value.copy(mood.sunDir);
}
applyMood(SUNSET_DUSK);

/** Noise, the active mood and the horizon colour that all haze fades into. */
export const MOOD_GLSL = /* glsl */ `
  uniform vec3 uSunDir;
  uniform vec3 ${COLOR_KEYS.join(', ')};
  uniform float ${LEVEL_KEYS.join(', ')};
  #define SUN_DIR uSunDir
  #define SUN_COL uSunCol
  ${NOISE_GLSL}

  vec3 horizonColor(vec3 dir) {
    float toSun = max(dot(normalize(vec3(dir.x, 0.0, dir.z) + 1e-4), normalize(vec3(SUN_DIR.x, 0.0, SUN_DIR.z))), 0.0);
    vec3 col = mix(uHzA, uHzB, mix(smoothstep(0.0, 0.75, toSun), toSun * toSun * toSun, uHzCubic));
    return mix(col, uHzC, pow(toSun, 9.0) * uHzCore);
  }
`;
