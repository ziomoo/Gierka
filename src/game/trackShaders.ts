import * as THREE from 'three';
import { TrackDefinition } from './types';

export interface AtmosphericSkyParams {
  zenithColor: number;
  midColor: number;
  horizonColor: number;
  groundColor: number;
  sunColor: number;
  sunDir: THREE.Vector3;
  cloudLitColor: number;
  cloudShadeColor: number;
  cloudDensity: number;
  cloudSpeed: number;
  starIntensity: number;
  cityGlowIntensity: number;
  sunDiscSize: number;
  sunHaloStrength: number;
  highQuality: boolean;
}

const SKY_VERTEX_SHADER = /* glsl */ `
  varying vec3 vWorldDir;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldDir = normalize(position);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const SKY_FRAGMENT_SHADER = /* glsl */ `
  uniform float uTime;
  uniform vec3 uSunDir;
  uniform vec3 uZenithColor;
  uniform vec3 uMidColor;
  uniform vec3 uHorizonColor;
  uniform vec3 uGroundColor;
  uniform vec3 uSunColor;
  uniform vec3 uCloudLitColor;
  uniform vec3 uCloudShadeColor;
  uniform float uCloudDensity;
  uniform float uCloudSpeed;
  uniform float uStarIntensity;
  uniform float uCityGlowIntensity;
  uniform float uSunDiscSize;
  uniform float uSunHaloStrength;
  uniform float uHighQuality;

  varying vec3 vWorldDir;

  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  float vnoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    float a = hash21(i);
    float b = hash21(i + vec2(1.0, 0.0));
    float c = hash21(i + vec2(0.0, 1.0));
    float d = hash21(i + vec2(1.0, 1.0));
    return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
  }

  float fbmClouds(vec2 p) {
    float v = 0.0;
    float amp = 0.52;
    mat2 rot = mat2(0.80, 0.60, -0.60, 0.80);
    v += amp * vnoise(p);
    p = rot * p * 2.04 + vec2(11.3, 4.7);
    amp *= 0.5;
    v += amp * vnoise(p);
    p = rot * p * 2.06 + vec2(5.1, 13.9);
    amp *= 0.5;
    v += amp * vnoise(p);
    if (uHighQuality > 0.5) {
      p = rot * p * 2.02 + vec2(2.7, 7.3);
      amp *= 0.48;
      v += amp * vnoise(p);
    }
    return v;
  }

  void main() {
    vec3 dir = normalize(vWorldDir);
    vec3 sunD = normalize(uSunDir);
    float elev = dir.y;
    float sunCos = max(dot(dir, sunD), 0.0);

    // Rayleigh-inspired vertical sky gradient
    vec3 sky;
    if (elev >= 0.0) {
      float tMid = smoothstep(0.0, 0.34, elev);
      float tZen = smoothstep(0.22, 0.92, elev);
      sky = mix(uHorizonColor, uMidColor, tMid);
      sky = mix(sky, uZenithColor, tZen);
    } else {
      float tGnd = smoothstep(0.0, -0.35, elev);
      sky = mix(uHorizonColor, uGroundColor, tGnd);
    }

    // Subtle warm horizon scattering band toward the sun azimuth
    float horizMask = exp(-abs(elev) * 6.5);
    float azimScatter = pow(sunCos, 3.0) * horizMask;
    sky += uSunColor * azimScatter * 0.28 * uSunHaloStrength;

    // Mie forward-scattering halo + soft solar/lunar disc
    float mieHalo = pow(sunCos, 10.0) * 0.32 + pow(sunCos, 72.0) * 0.55;
    float disc = smoothstep(uSunDiscSize - 0.0025, uSunDiscSize + 0.001, sunCos);
    float skyAbove = smoothstep(-0.04, 0.04, elev);
    sky += uSunColor * (mieHalo * uSunHaloStrength + disc * 0.95) * skyAbove;

    // Night procedural starfield + subtle horizon city-light glow dome
    if (uStarIntensity > 0.01 && elev > 0.02) {
      vec2 sp = dir.xz / (elev + 0.18) * 34.0;
      vec2 sid = floor(sp);
      vec2 sf = fract(sp) - 0.5;
      float sr = hash21(sid);
      if (sr > 0.962) {
        float twinkle = 0.65 + 0.35 * sin(uTime * 1.8 + sr * 120.0);
        float d = length(sf);
        float star = smoothstep(0.16, 0.02, d) * smoothstep(0.02, 0.24, elev);
        vec3 starCol = mix(vec3(0.78, 0.88, 1.0), vec3(1.0, 0.95, 0.84), fract(sr * 17.3));
        sky += starCol * star * twinkle * uStarIntensity;
      }
      // Subtle atmospheric aurora/high-altitude sheen
      if (uHighQuality > 0.5) {
        float aur = sin(dir.x * 5.2 + uTime * 0.18) * cos(dir.z * 4.1 - uTime * 0.12);
        float band = smoothstep(0.12, 0.42, elev) * (1.0 - smoothstep(0.45, 0.82, elev));
        sky += vec3(0.12, 0.32, 0.52) * max(aur, 0.0) * band * 0.08 * uStarIntensity;
      }
    }
    if (uCityGlowIntensity > 0.01) {
      float dome = exp(-abs(elev) * 9.0) * (0.6 + 0.4 * sin(atan(dir.z, dir.x) * 3.0 + 0.8));
      sky += vec3(0.95, 0.54, 0.18) * dome * 0.26 * uCityGlowIntensity;
    }

    // Animated drifting multi-octave FBM volumetric-feel clouds
    if (uCloudDensity > 0.01 && elev > 0.01) {
      vec2 cuv = dir.xz / (elev + 0.19);
      float drift = uTime * uCloudSpeed;
      vec2 p1 = cuv * 1.15 + vec2(drift, drift * 0.38);

      float nBase = fbmClouds(p1);
      float thresh = mix(0.68, 0.34, uCloudDensity);
      float cov = smoothstep(thresh, thresh + 0.26, nBase);

      // Directional self-shadowing offset toward the sun
      vec2 sunStep = normalize(sunD.xz + vec2(0.0001)) * 0.14;
      float nLit = fbmClouds(p1 + sunStep);
      float lightFactor = clamp(0.55 + (nBase - nLit) * 2.2, 0.0, 1.0);
      float silverLining = pow(sunCos, 6.0) * (1.0 - cov * 0.55) * cov * 0.65;

      vec3 cCol = mix(uCloudShadeColor, uCloudLitColor, lightFactor);
      cCol += uSunColor * silverLining * uSunHaloStrength;

      // High thin wispy cirrus layer (desktop/high quality)
      float cirrus = 0.0;
      if (uHighQuality > 0.5) {
        vec2 p2 = cuv * 0.62 + vec2(drift * 0.45 + 7.2, -drift * 0.22);
        float nc = fbmClouds(p2 * vec2(1.8, 0.72));
        cirrus = smoothstep(0.58, 0.86, nc) * 0.24 * uCloudDensity;
      }

      // Fade clouds smoothly near the horizon so they tuck naturally behind hills
      float horizonFade = smoothstep(0.015, 0.18, elev);
      float totalAlpha = clamp((cov * 0.86 + cirrus) * horizonFade, 0.0, 0.92);
      vec3 finalCloud = mix(uCloudLitColor, cCol, cov / max(cov + cirrus, 0.001));
      sky = mix(sky, finalCloud, totalAlpha);
    }

    // Gentle highlight roll-off so 10% bloom never washes out the sky
    sky = sky / (1.0 + max(sky - vec3(0.88), vec3(0.0)) * 0.55);
    gl_FragColor = vec4(sky, 1.0);
  }
`;

export function createAtmosphericSkyShaderMaterial(params: AtmosphericSkyParams): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexShader: SKY_VERTEX_SHADER,
    fragmentShader: SKY_FRAGMENT_SHADER,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      uTime: { value: 0 },
      uSunDir: { value: params.sunDir.clone().normalize() },
      uZenithColor: { value: new THREE.Color(params.zenithColor) },
      uMidColor: { value: new THREE.Color(params.midColor) },
      uHorizonColor: { value: new THREE.Color(params.horizonColor) },
      uGroundColor: { value: new THREE.Color(params.groundColor) },
      uSunColor: { value: new THREE.Color(params.sunColor) },
      uCloudLitColor: { value: new THREE.Color(params.cloudLitColor) },
      uCloudShadeColor: { value: new THREE.Color(params.cloudShadeColor) },
      uCloudDensity: { value: params.cloudDensity },
      uCloudSpeed: { value: params.cloudSpeed },
      uStarIntensity: { value: params.starIntensity },
      uCityGlowIntensity: { value: params.cityGlowIntensity },
      uSunDiscSize: { value: params.sunDiscSize },
      uSunHaloStrength: { value: params.sunHaloStrength },
      uHighQuality: { value: params.highQuality ? 1.0 : 0.0 },
    },
  });
}

export interface StylizedWaterParams {
  deepColor: number;
  shallowColor: number;
  skyColor: number;
  sunColor: number;
  sunDir: THREE.Vector3;
  fogColor: number;
  fogNear: number;
  fogFar: number;
  waveScale: number;
  waveSpeed: number;
  opacity?: number;
}

const WATER_VERTEX_SHADER = /* glsl */ `
  uniform float uTime;
  uniform float uWaveScale;
  uniform float uWaveSpeed;
  varying vec3 vWorldPos;
  varying float vWaveCrest;

  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    float t = uTime * uWaveSpeed;
    float w1 = sin(wp.x * 0.045 * uWaveScale + t * 1.4) * cos(wp.z * 0.038 * uWaveScale - t * 0.9);
    float w2 = sin((wp.x * 0.07 + wp.z * 0.05) * uWaveScale - t * 1.9);
    vWaveCrest = (w1 * 0.6 + w2 * 0.4);
    wp.y += vWaveCrest * 0.14;
    vWorldPos = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const WATER_FRAGMENT_SHADER = /* glsl */ `
  uniform float uTime;
  uniform vec3 uSunDir;
  uniform vec3 uDeepColor;
  uniform vec3 uShallowColor;
  uniform vec3 uSkyColor;
  uniform vec3 uSunColor;
  uniform vec3 uFogColor;
  uniform float uFogNear;
  uniform float uFogFar;
  uniform float uWaveScale;
  uniform float uWaveSpeed;
  uniform float uOpacity;

  varying vec3 vWorldPos;
  varying float vWaveCrest;

  vec2 waveGrad(vec2 p, float t) {
    vec2 g = vec2(0.0);
    float s1 = 0.095 * uWaveScale;
    g += vec2(cos(p.x * s1 + t * 1.6 + p.y * 0.04), sin(p.y * s1 - t * 1.2)) * 0.14;
    float s2 = 0.21 * uWaveScale;
    g += vec2(cos(p.x * s2 - p.y * 0.14 * uWaveScale + t * 2.3), -cos(p.y * s2 + p.x * 0.12 * uWaveScale - t * 2.0)) * 0.09;
    float s3 = 0.42 * uWaveScale;
    g += vec2(sin(p.x * s3 + t * 3.1), cos(p.y * s3 - t * 2.7)) * 0.045;
    return g;
  }

  void main() {
    float t = uTime * uWaveSpeed;
    vec2 g = waveGrad(vWorldPos.xz, t);
    vec3 N = normalize(vec3(-g.x, 1.0, -g.y));
    vec3 V = normalize(cameraPosition - vWorldPos);
    vec3 L = normalize(uSunDir);

    // Schlick Fresnel sky reflection
    float NoV = max(dot(N, V), 0.0);
    float fresnel = 0.06 + 0.94 * pow(1.0 - NoV, 4.0);
    fresnel = clamp(fresnel * 0.78, 0.0, 0.78);

    // Deep vs shallow crest tint + sky reflection
    float crestMix = smoothstep(-0.6, 0.9, vWaveCrest);
    vec3 baseCol = mix(uDeepColor, uShallowColor, crestMix * 0.65);
    vec3 col = mix(baseCol, uSkyColor, fresnel);

    // Crisp sun specular sparkle on ripples
    vec3 H = normalize(L + V);
    float spec = pow(max(dot(N, H), 0.0), 86.0) * 1.05 + pow(max(dot(N, H), 0.0), 18.0) * 0.16;
    col += uSunColor * spec;

    // Subtle sunlit foam caps on peaks
    float foam = smoothstep(0.62, 0.98, vWaveCrest + length(g) * 0.9) * 0.28;
    col = mix(col, vec3(0.92, 0.97, 1.0), foam);

    // Seamless scene fog blend
    float camDist = length(cameraPosition - vWorldPos);
    float fogFactor = smoothstep(uFogNear, uFogFar, camDist);
    col = mix(col, uFogColor, fogFactor);

    gl_FragColor = vec4(col, uOpacity);
  }
`;

export function createStylizedWaterShaderMaterial(params: StylizedWaterParams): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexShader: WATER_VERTEX_SHADER,
    fragmentShader: WATER_FRAGMENT_SHADER,
    transparent: (params.opacity ?? 1.0) < 0.999,
    uniforms: {
      uTime: { value: 0 },
      uSunDir: { value: params.sunDir.clone().normalize() },
      uDeepColor: { value: new THREE.Color(params.deepColor) },
      uShallowColor: { value: new THREE.Color(params.shallowColor) },
      uSkyColor: { value: new THREE.Color(params.skyColor) },
      uSunColor: { value: new THREE.Color(params.sunColor) },
      uFogColor: { value: new THREE.Color(params.fogColor) },
      uFogNear: { value: params.fogNear },
      uFogFar: { value: params.fogFar },
      uWaveScale: { value: params.waveScale },
      uWaveSpeed: { value: params.waveSpeed },
      uOpacity: { value: params.opacity ?? 1.0 },
    },
  });
}

/**
 * Lightweight GLSL wind-sway vertex shader patch for instanced trees & grass tufts.
 * Modifies only vertices above the local base so trunks/roots stay grounded.
 */
export function applyWindSwayToMaterial(
  mat: THREE.MeshStandardMaterial,
  timeUniform: { value: number },
  strength = 0.22,
  speed = 1.6,
  cacheKey = 'wind-sway-v1',
): void {
  mat.customProgramCacheKey = () => `${cacheKey}-${strength.toFixed(2)}`;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uWindTime = timeUniform;
    shader.vertexShader =
      `uniform float uWindTime;\n` +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        /* glsl */ `
        #include <begin_vertex>
        float windH = clamp((position.y + 0.5) * 0.45, 0.0, 1.4);
        #ifdef USE_INSTANCING
          vec3 instPos = instanceMatrix[3].xyz;
        #else
          vec3 instPos = vec3(0.0);
        #endif
        float phase = instPos.x * 0.09 + instPos.z * 0.07 + position.x * 0.35;
        float sway = sin(uWindTime * ${speed.toFixed(2)} + phase) * ${strength.toFixed(3)} * windH;
        transformed.x += sway;
        transformed.z += cos(uWindTime * ${(speed * 0.82).toFixed(2)} + phase * 1.1) * ${(strength * 0.55).toFixed(3)} * windH;
        `,
      );
  };
}

function createRidgeRingGeometry(
  innerRadius: number,
  segments: number,
  baseY: number,
  heightFn: (angle: number, idx: number) => number,
  radiusWobbleFn: (angle: number, idx: number) => number,
): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const ang = t * Math.PI * 2;
    const rr = innerRadius + radiusWobbleFn(ang, i);
    const x = Math.cos(ang) * rr;
    const z = Math.sin(ang) * rr;
    const h = heightFn(ang, i);

    positions.push(x, baseY, z);
    uvs.push(t * 8, 0);
    positions.push(x, baseY + h, z);
    uvs.push(t * 8, 1);

    if (i < segments) {
      const a = i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      // Face inward toward the track center
      indices.push(a, b, c, b, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Adds two-layer atmospheric distant horizon ridge silhouettes tailored to every track biome,
 * eliminating empty flat horizons while keeping draw calls minimal (2 meshes total).
 */
export function addAtmosphericHorizonRidges(
  group: THREE.Group,
  theme: TrackDefinition['theme'],
  centerX: number,
  centerZ: number,
  span: number,
  fogColor: number,
): THREE.Material[] {
  const mats: THREE.Material[] = [];
  const rNear = span * 0.66;
  const rFar = span * 0.86;

  if (theme === 'katowice_night') {
    // Distant silhouetted skyline with warm glowing horizon rim
    const farMat = new THREE.MeshBasicMaterial({
      color: 0x11172b,
      transparent: true,
      opacity: 0.92,
      fog: true,
      side: THREE.DoubleSide,
    });
    const nearMat = new THREE.MeshBasicMaterial({
      color: 0x0b1020,
      fog: true,
      side: THREE.DoubleSide,
    });
    mats.push(farMat, nearMat);
    const farGeo = createRidgeRingGeometry(
      rFar,
      72,
      -26,
      (a, i) => 28 + Math.max(0, Math.sin(a * 9 + 0.5)) * 42 + ((i * 17) % 11) * 5.2,
      () => 0,
    );
    const nearGeo = createRidgeRingGeometry(
      rNear,
      64,
      -24,
      (a, i) => 16 + Math.abs(Math.sin(a * 14 + 1.2)) * 28 + ((i * 13) % 7) * 4.5,
      (a) => Math.sin(a * 6) * 24,
    );
    const farMesh = new THREE.Mesh(farGeo, farMat);
    const nearMesh = new THREE.Mesh(nearGeo, nearMat);
    farMesh.position.set(centerX, 0, centerZ);
    nearMesh.position.set(centerX, 0, centerZ);
    group.add(farMesh, nearMesh);
    return mats;
  }

  let farCol = 0x7b9bc2;
  let nearCol = 0x4f715d;
  let ampFar = 92;
  let ampNear = 54;
  let baseFar = 34;
  let baseNear = 18;
  let jag = 1.0;

  if (theme === 'tatry_alpine') {
    farCol = 0x9cb4cf;
    nearCol = 0x52697f;
    ampFar = 152;
    ampNear = 96;
    baseFar = 64;
    baseNear = 36;
    jag = 1.65;
  } else if (theme === 'bieszczady') {
    farCol = 0xa9907d;
    nearCol = 0x7a6544;
    ampFar = 104;
    ampNear = 62;
    baseFar = 38;
    baseNear = 20;
  } else if (theme === 'zelbet_sky') {
    farCol = 0x593a4d;
    nearCol = 0x362a3d;
    ampFar = 115;
    ampNear = 78;
    baseFar = 28;
    baseNear = 12;
  } else if (theme === 'coastal_hel') {
    farCol = 0x8cc3df;
    nearCol = 0x56838d;
    ampFar = 26;
    ampNear = 16;
    baseFar = 8;
    baseNear = 4;
  } else if (theme === 'mazury_lake') {
    farCol = 0x7ba5b8;
    nearCol = 0x436954;
    ampFar = 46;
    ampNear = 26;
    baseFar = 18;
    baseNear = 8;
  } else if (theme === 'nowa_huta' || theme === 'highway_a4') {
    farCol = 0x7e8a9a;
    nearCol = 0x4d5563;
    ampFar = 58;
    ampNear = 36;
    baseFar = 24;
    baseNear = 14;
  } else if (theme === 'parking_bestia' || theme === 'parking_galeria' || theme === 'drift_academy') {
    farCol = 0x3b495e;
    nearCol = 0x263244;
    ampFar = 38;
    ampNear = 24;
    baseFar = 18;
    baseNear = 10;
  }

  // Blend far ridge halfway into scene fog for rich aerial perspective depth
  const cFar = new THREE.Color(farCol).lerp(new THREE.Color(fogColor), 0.42);
  const cNear = new THREE.Color(nearCol).lerp(new THREE.Color(fogColor), 0.22);

  const farMat = new THREE.MeshBasicMaterial({
    color: cFar,
    transparent: true,
    opacity: theme === 'coastal_hel' ? 0.62 : 0.88,
    fog: false,
    side: THREE.DoubleSide,
  });
  const nearMat = new THREE.MeshBasicMaterial({
    color: cNear,
    transparent: true,
    opacity: theme === 'coastal_hel' ? 0.72 : 0.94,
    fog: false,
    side: THREE.DoubleSide,
  });
  mats.push(farMat, nearMat);

  const farGeo = createRidgeRingGeometry(
    rFar,
    80,
    -28,
    (a) => {
      const m1 = Math.sin(a * 5.0 * jag + 0.7) * 0.5 + 0.5;
      const m2 = Math.sin(a * 11.0 * jag - 1.3) * 0.5 + 0.5;
      const m3 = Math.abs(Math.sin(a * 21.0 + 0.4));
      return baseFar + Math.pow(m1 * 0.58 + m2 * 0.30 + m3 * 0.12, theme === 'tatry_alpine' ? 1.45 : 1.0) * ampFar;
    },
    (a) => Math.cos(a * 4.0) * 32,
  );
  const nearGeo = createRidgeRingGeometry(
    rNear,
    72,
    -24,
    (a) => {
      const m1 = Math.sin(a * 6.0 * jag + 2.1) * 0.5 + 0.5;
      const m2 = Math.cos(a * 13.0 * jag + 0.4) * 0.5 + 0.5;
      return baseNear + (m1 * 0.62 + m2 * 0.38) * ampNear;
    },
    (a) => Math.sin(a * 5.0 + 0.9) * 26,
  );

  const farMesh = new THREE.Mesh(farGeo, farMat);
  const nearMesh = new THREE.Mesh(nearGeo, nearMat);
  farMesh.position.set(centerX, 0, centerZ);
  nearMesh.position.set(centerX, 0, centerZ);
  group.add(farMesh, nearMesh);

  return mats;
}
