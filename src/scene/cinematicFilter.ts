import * as THREE from 'three';

const QUAD_VERTEX = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';

/**
 * Contact shade, sunbeams and bloom over the finished picture. The scene is drawn into a multisampled
 * target already tone mapped, because the scenery shaders write display colours.
 */
export class CinematicFilter {
  private readonly scene: THREE.WebGLRenderTarget;
  private readonly shade: THREE.WebGLRenderTarget;
  private readonly soft: THREE.WebGLRenderTarget;
  private readonly glowA: THREE.WebGLRenderTarget;
  private readonly glowB: THREE.WebGLRenderTarget;
  private readonly rays: THREE.WebGLRenderTarget;
  private readonly quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
  private readonly flat = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly size = new THREE.Vector2();
  private readonly sun = new THREE.Vector3();
  private readonly mats: Record<'shade' | 'soften' | 'bright' | 'blur' | 'rays' | 'final', THREE.ShaderMaterial>;

  constructor(private readonly renderer: THREE.WebGLRenderer) {
    const target = (o: THREE.RenderTargetOptions = {}) => new THREE.WebGLRenderTarget(4, 4, { depthBuffer: false, ...o });
    this.scene = target({ samples: 2, depthBuffer: true, depthTexture: new THREE.DepthTexture(4, 4, THREE.UnsignedIntType), colorSpace: THREE.SRGBColorSpace });
    // Plain bytes: the shaders encode the colours themselves
    this.scene.texture.internalFormat = 'RGBA8';
    // Makes the renderer tone map and encode as it would for the screen
    (this.scene as THREE.WebGLRenderTarget & { isXRRenderTarget: boolean }).isXRRenderTarget = true;
    [this.shade, this.soft, this.glowA, this.glowB, this.rays] = [target(), target(), target(), target(), target()];
    this.quad.frustumCulled = false;

    const make = (uniforms: Record<string, unknown>, fragmentShader: string) =>
      new THREE.ShaderMaterial({
        uniforms: Object.fromEntries(Object.entries(uniforms).map(([k, value]) => [k, { value }])),
        vertexShader: QUAD_VERTEX, fragmentShader, depthTest: false, depthWrite: false, toneMapped: false,
      });
    const depth = this.scene.depthTexture;
    const linear = /* glsl */ `
      uniform highp sampler2D tDepth;
      uniform vec2 uClip;
      float eyeZ(vec2 uv) {
        float d = textureLod(tDepth, uv, 0.0).r * 2.0 - 1.0;
        return 2.0 * uClip.x * uClip.y / (uClip.y + uClip.x - d * (uClip.y - uClip.x));
      }
    `;
    this.mats = {
      shade: make({ tDepth: depth, uClip: new THREE.Vector2(), uTan: new THREE.Vector2(), uPx: new THREE.Vector2() }, /* glsl */ `
        varying vec2 vUv;
        uniform vec2 uTan, uPx;
        ${linear}
        vec3 eye(vec2 uv) { float z = eyeZ(uv); return vec3((uv * 2.0 - 1.0) * uTan * z, -z); }
        void main() {
          vec3 P = eye(vUv);
          float z = -P.z;
          if (z > 220.0) { gl_FragColor = vec4(1.0, 1.0, 0.0, 1.0); return; }
          vec3 dx1 = eye(vUv + vec2(uPx.x, 0.0)) - P, dx2 = P - eye(vUv - vec2(uPx.x, 0.0));
          vec3 dy1 = eye(vUv + vec2(0.0, uPx.y)) - P, dy2 = P - eye(vUv - vec2(0.0, uPx.y));
          vec3 N = normalize(cross(abs(dx1.z) < abs(dx2.z) ? dx1 : dx2, abs(dy1.z) < abs(dy2.z) ? dy1 : dy2));
          float R = 0.7 + z * 0.028;
          vec2 r = min(R / (uTan * z) * 0.5, vec2(0.16));
          float a = 6.2831 * fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
          float sum = 0.0;
          for (int i = 0; i < 8; i++) {
            float k = (float(i) + 0.5) / 8.0;
            float t = a + float(i) * 2.39996;
            vec3 d = eye(vUv + vec2(cos(t), sin(t)) * r * k) - P;
            float l = length(d);
            sum += max(dot(N, d) / (l + 1e-4) - 0.12, 0.0) * smoothstep(R * 1.6, R * 0.4, l);
          }
          float ao = clamp(1.0 - sum * 0.275, 0.0, 1.0);
          gl_FragColor = vec4(mix(ao, 1.0, smoothstep(120.0, 220.0, z)), min(z / 256.0, 1.0), fract(z), 1.0);
        }
      `),
      soften: make({ tMap: this.shade.texture, uPx: new THREE.Vector2() }, /* glsl */ `
        varying vec2 vUv;
        uniform sampler2D tMap;
        uniform vec2 uPx;
        void main() {
          vec2 c = textureLod(tMap, vUv, 0.0).rg;
          float s = 0.0, w = 0.0;
          for (int y = -1; y <= 2; y++) for (int x = -1; x <= 2; x++) {
            vec2 q = textureLod(tMap, vUv + (vec2(x, y) - 0.5) * uPx, 0.0).rg;
            float k = 1.0 / (1.0 + abs(q.g - c.g) * 900.0);
            s += q.r * k; w += k;
          }
          gl_FragColor = vec4(s / w, c.g, 0.0, 1.0);
        }
      `),
      bright: make({ tMap: this.scene.texture, tDepth: depth, uPx: new THREE.Vector2() }, /* glsl */ `
        varying vec2 vUv;
        uniform sampler2D tMap;
        uniform highp sampler2D tDepth;
        uniform vec2 uPx;
        void main() {
          vec3 c = vec3(0.0);
          for (int i = 0; i < 4; i++) c += texture2D(tMap, vUv + (vec2(i & 1, i >> 1) - 0.5) * uPx * 2.0).rgb * 0.25;
          float l = max(c.r, max(c.g, c.b));
          gl_FragColor = vec4(c * smoothstep(0.80, 1.0, l), step(0.99999, texture2D(tDepth, vUv).r) * smoothstep(0.55, 0.95, l));
        }
      `),
      blur: make({ tMap: null, uDir: new THREE.Vector2() }, /* glsl */ `
        varying vec2 vUv;
        uniform sampler2D tMap;
        uniform vec2 uDir;
        void main() {
          vec4 s = texture2D(tMap, vUv) * 0.196;
          s += (texture2D(tMap, vUv + uDir * 1.41) + texture2D(tMap, vUv - uDir * 1.41)) * 0.296;
          s += (texture2D(tMap, vUv + uDir * 3.29) + texture2D(tMap, vUv - uDir * 3.29)) * 0.094;
          s += (texture2D(tMap, vUv + uDir * 5.18) + texture2D(tMap, vUv - uDir * 5.18)) * 0.012;
          gl_FragColor = s;
        }
      `),
      rays: make({ tMap: this.glowA.texture, uSun: new THREE.Vector2(), uPower: 0, uAspect: 1 }, /* glsl */ `
        varying vec2 vUv;
        uniform sampler2D tMap;
        uniform vec2 uSun;
        uniform float uPower, uAspect;
        void main() {
          if (uPower < 0.01) { gl_FragColor = vec4(0.0); return; }
          float jitter = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
          vec2 to = (uSun - vUv) * 0.85;
          float s = 0.0, w = 1.0, total = 0.0;
          for (int i = 0; i < 28; i++) {
            vec2 q = vUv + to * ((float(i) + jitter) / 28.0);
            float near = 1.0 - smoothstep(0.0, 0.55, length((q - uSun) * vec2(uAspect, 1.0)));
            s += textureLod(tMap, q, 0.0).a * near * w;
            total += w;
            w *= 0.97;
          }
          gl_FragColor = vec4(vec3(s / total * uPower), 1.0);
        }
      `),
      final: make({ tMap: this.scene.texture, tShade: this.soft.texture, tGlow: this.glowA.texture, tRays: this.rays.texture, uSunCol: new THREE.Vector3(1, 0.7, 0.4) }, /* glsl */ `
        varying vec2 vUv;
        uniform sampler2D tMap, tShade, tGlow, tRays;
        uniform vec3 uSunCol;
        void main() {
          vec3 c = texture2D(tMap, vUv).rgb;
          c *= mix(vec3(0.30, 0.31, 0.40), vec3(1.0), texture2D(tShade, vUv).r);
          vec3 beam = uSunCol * texture2D(tRays, vUv).r * 0.62;
          c = 1.0 - (1.0 - c) * (1.0 - clamp(beam, 0.0, 1.0)) * (1.0 - texture2D(tGlow, vUv).rgb * 0.30);
          // A touch of contrast and colour, darker corners
          c = mix(c, c * c * (3.0 - 2.0 * c), 0.22);
          c = mix(vec3(dot(c, vec3(0.3, 0.59, 0.11))), c, 1.06);
          vec2 q = vUv - 0.5;
          c *= 1.0 - dot(q, q) * 0.34;
          c += (fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5) / 255.0;
          gl_FragColor = vec4(c, 1.0);
        }
      `),
    };
  }

  private pass(m: THREE.ShaderMaterial, to: THREE.WebGLRenderTarget | null) {
    this.quad.material = m;
    this.renderer.setRenderTarget(to);
    this.renderer.render(this.quad, this.flat);
  }

  render(scene: THREE.Scene, camera: THREE.PerspectiveCamera, sunDir: THREE.Vector3, sunCol: THREE.Vector3) {
    const { renderer, mats, size } = this;
    renderer.getDrawingBufferSize(size);
    const [w, h] = [size.x, size.y];
    if (this.scene.width !== w || this.scene.height !== h) {
      this.scene.setSize(w, h);
      for (const t of [this.shade, this.soft]) t.setSize(w >> 1, h >> 1);
      for (const t of [this.glowA, this.glowB, this.rays]) t.setSize(w >> 2, h >> 2);
    }
    renderer.setRenderTarget(this.scene);
    renderer.render(scene, camera);

    const autoShadow = renderer.shadowMap.autoUpdate;
    renderer.shadowMap.autoUpdate = false;
    const tan = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    mats.shade.uniforms.uClip.value.set(camera.near, camera.far);
    mats.shade.uniforms.uTan.value.set(tan * camera.aspect, tan);
    mats.shade.uniforms.uPx.value.set(2 / w, 2 / h);
    this.pass(mats.shade, this.shade);
    mats.soften.uniforms.uPx.value.set(2 / w, 2 / h);
    this.pass(mats.soften, this.soft);

    mats.bright.uniforms.uPx.value.set(1 / w, 1 / h);
    this.pass(mats.bright, this.glowA);
    this.sun.copy(sunDir).multiplyScalar(1000).add(camera.position).project(camera);
    const facing = camera.getWorldDirection(new THREE.Vector3()).dot(sunDir);
    mats.rays.uniforms.uSun.value.set(this.sun.x * 0.5 + 0.5, this.sun.y * 0.5 + 0.5);
    mats.rays.uniforms.uPower.value = THREE.MathUtils.smoothstep(facing, 0.35, 0.8);
    mats.rays.uniforms.uAspect.value = camera.aspect;
    this.pass(mats.rays, this.rays);
    for (const k of [1, 2.2]) {
      mats.blur.uniforms.tMap.value = this.glowA.texture;
      mats.blur.uniforms.uDir.value.set((4 * k) / w, 0);
      this.pass(mats.blur, this.glowB);
      mats.blur.uniforms.tMap.value = this.glowB.texture;
      mats.blur.uniforms.uDir.value.set(0, (4 * k) / h);
      this.pass(mats.blur, this.glowA);
    }
    mats.final.uniforms.uSunCol.value.copy(sunCol).multiplyScalar(1 / Math.max(sunCol.x, sunCol.y, sunCol.z));
    this.pass(mats.final, null);
    renderer.shadowMap.autoUpdate = autoShadow;
  }

  dispose() {
    for (const t of [this.scene, this.shade, this.soft, this.glowA, this.glowB, this.rays]) t.dispose();
    this.scene.depthTexture?.dispose();
    for (const m of Object.values(this.mats)) m.dispose();
    this.quad.geometry.dispose();
  }
}
