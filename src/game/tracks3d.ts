import * as THREE from 'three';
import { isWetAsphaltZone, PARKING_BESTIA_LOT_BOUNDS, TrackSpline } from './spline';
import { ProceduralTexturePack } from './textures';
import { TrackDefinition } from './types';
import {
  addAtmosphericHorizonRidges,
  applyWindSwayToMaterial,
  createAtmosphericSkyShaderMaterial,
  createStylizedWaterShaderMaterial,
} from './trackShaders';

function createSoftParticleTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.35, 'rgba(255,255,255,0.75)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c);
  tex.needsUpdate = true;
  return tex;
}

function createSunGlowTexture(innerHex: string, midHex: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(64, 64, 4, 64, 64, 62);
  g.addColorStop(0, innerHex);
  g.addColorStop(0.28, midHex);
  g.addColorStop(0.62, 'rgba(255,220,160,0.14)');
  g.addColorStop(1, 'rgba(255,220,160,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createSkyDomeTexture(
  stops: Array<[number, string]>,
  opts: {
    cloudLit?: string;
    cloudShade?: string;
    cloudOpacity?: number;
    hazeColor?: string;
    isNight?: boolean;
    seed?: number;
  },
): THREE.CanvasTexture {
  const W = 1024;
  const H = 256;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const ctx = c.getContext('2d')!;
  const sg = ctx.createLinearGradient(0, 0, 0, H);
  for (const [stop, col] of stops) sg.addColorStop(stop, col);
  ctx.fillStyle = sg;
  ctx.fillRect(0, 0, W, H);

  const seed = opts.seed ?? 17;
  const rand = (n: number) => {
    const x = Math.sin(n * 127.1 + seed * 311.7) * 43758.5453123;
    return x - Math.floor(x);
  };

  if (opts.isNight) {
    // Subtle city-light dome glow along the horizon + delicate diagonal Milky Way band
    const hz = ctx.createLinearGradient(0, H * 0.42, 0, H * 0.62);
    hz.addColorStop(0, 'rgba(245,158,11,0)');
    hz.addColorStop(0.65, 'rgba(245,158,11,0.09)');
    hz.addColorStop(1, 'rgba(251,146,60,0.2)');
    ctx.fillStyle = hz;
    ctx.fillRect(0, H * 0.42, W, H * 0.2);

    ctx.save();
    ctx.globalAlpha = 0.08;
    for (let i = 0; i < 18; i++) {
      const mx = (i / 18) * W;
      const my = H * 0.14 + Math.sin(i * 0.45) * 18;
      const g = ctx.createRadialGradient(mx, my, 2, mx, my, 68);
      g.addColorStop(0, 'rgba(191,219,254,0.9)');
      g.addColorStop(1, 'rgba(191,219,254,0)');
      ctx.fillStyle = g;
      ctx.fillRect(mx - 68, my - 68, 136, 136);
    }
    ctx.restore();
  } else {
    // Soft seamless cirrus wisps + layered cumulus cloud banks above the horizon
    const lit = opts.cloudLit ?? 'rgba(255,255,255,0.92)';
    const shade = opts.cloudShade ?? 'rgba(148,163,184,0.55)';
    const alpha = opts.cloudOpacity ?? 0.48;

    // Helper draws horizontally wrapped ellipses so there is zero seam at x=0/W
    const drawPuff = (x: number, y: number, rx: number, ry: number, col: string, a: number) => {
      for (const ox of [-W, 0, W]) {
        const px = x + ox;
        if (px + rx < -10 || px - rx > W + 10) continue;
        ctx.save();
        ctx.translate(px, y);
        ctx.scale(1, ry / Math.max(1, rx));
        const g = ctx.createRadialGradient(0, -rx * 0.12, rx * 0.08, 0, 0, rx);
        g.addColorStop(0, col);
        g.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.globalAlpha = a;
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(0, 0, rx, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    };

    // High thin cirrus streaks
    for (let i = 0; i < 22; i++) {
      const x = rand(i * 3.1) * W;
      const y = H * (0.14 + rand(i * 5.7) * 0.22);
      const rx = 55 + rand(i * 7.3) * 85;
      const ry = 5 + rand(i * 9.1) * 7;
      drawPuff(x, y, rx, ry, lit, alpha * 0.36);
    }

    // Mid-altitude volumetric cumulus banks
    for (let b = 0; b < 16; b++) {
      const bx = (b / 16) * W + (rand(b * 11.3) - 0.5) * 44;
      const by = H * (0.31 + rand(b * 13.7) * 0.14);
      const bw = 42 + rand(b * 17.9) * 56;
      const puffs = 4 + Math.floor(rand(b * 19.3) * 3);
      // Soft shaded cloud underside first
      drawPuff(bx, by + 5, bw * 0.95, 11 + rand(b * 23.1) * 6, shade, alpha * 0.42);
      // Lit cumulus tops
      for (let p = 0; p < puffs; p++) {
        const px = bx + (p / (puffs - 1) - 0.5) * bw * 1.15;
        const py = by - Math.sin((p / (puffs - 1)) * Math.PI) * (6 + rand(b * 29 + p) * 6);
        const rx = 22 + rand(b * 31 + p) * 26;
        const ry = 10 + rand(b * 37 + p) * 8;
        drawPuff(px, py, rx, ry, lit, alpha * 0.72);
      }
    }
  }

  // Atmospheric horizon scatter band
  if (opts.hazeColor) {
    const hg = ctx.createLinearGradient(0, H * 0.44, 0, H * 0.56);
    hg.addColorStop(0, 'rgba(255,255,255,0)');
    hg.addColorStop(0.55, opts.hazeColor);
    hg.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = hg;
    ctx.fillRect(0, H * 0.44, W, H * 0.12);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.needsUpdate = true;
  return tex;
}

function createGantryBannerTexture(trackName: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(0, 0, 1024, 128);

  // Amber motorsport top & bottom stripes
  ctx.fillStyle = '#f59e0b';
  ctx.fillRect(0, 0, 1024, 14);
  ctx.fillRect(0, 114, 1024, 14);

  // Checkered racing flags on both ends
  const sq = 16;
  for (let side = 0; side < 2; side++) {
    const startX = side === 0 ? 0 : 1024 - sq * 5;
    for (let r = 0; r < 6; r++) {
      for (let col = 0; col < 5; col++) {
        ctx.fillStyle = (r + col) % 2 === 0 ? '#f8fafc' : '#0f172a';
        ctx.fillRect(startX + col * sq, 16 + r * sq, sq, sq);
      }
    }
  }

  // Crisp center typography
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#f59e0b';
  ctx.font = '900 44px system-ui, -apple-system, sans-serif';
  ctx.fillText('START  /  META', 512, 48);
  ctx.fillStyle = '#e2e8f0';
  ctx.font = '700 26px system-ui, -apple-system, sans-serif';
  const shortName = trackName.toUpperCase().slice(0, 26);
  ctx.fillText(`ETERNITE RACING  •  ${shortName}`, 512, 92);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

function createSponsorAdTexture(
  title: string,
  subtitle: string,
  bg: string,
  fg: string,
  accent: string,
): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 96;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 512, 96);

  // Diagonal racing accent slashes
  ctx.fillStyle = accent;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(66, 0);
  ctx.lineTo(36, 96);
  ctx.lineTo(0, 96);
  ctx.closePath();
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(476, 0);
  ctx.lineTo(512, 0);
  ctx.lineTo(512, 96);
  ctx.lineTo(446, 96);
  ctx.closePath();
  ctx.fill();

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = fg;
  ctx.font = '900 34px system-ui, -apple-system, sans-serif';
  ctx.fillText(title, 256, 38);
  ctx.fillStyle = accent;
  ctx.font = '700 18px system-ui, -apple-system, sans-serif';
  ctx.fillText(subtitle, 256, 70);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

function createFasciaSignTexture(
  title: string,
  subtitle: string,
  bg: string,
  fg: string,
  accent: string,
): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 96;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 512, 96);
  ctx.fillStyle = accent;
  ctx.fillRect(0, 0, 512, 8);
  ctx.fillRect(0, 88, 512, 8);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = fg;
  ctx.font = '900 34px system-ui, -apple-system, sans-serif';
  ctx.fillText(title, 256, subtitle ? 38 : 50);
  if (subtitle) {
    ctx.fillStyle = accent;
    ctx.font = '700 18px system-ui, -apple-system, sans-serif';
    ctx.fillText(subtitle, 256, 70);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

function createStackedTireGeometry(): THREE.BufferGeometry {
  // Merge two stacked horizontal rubber torus rings so corner tire stacks read as real stacked tires
  const ringA = new THREE.TorusGeometry(0.41, 0.165, 8, 14);
  ringA.rotateX(Math.PI / 2);
  ringA.translate(0, -0.22, 0);
  const ringB = new THREE.TorusGeometry(0.41, 0.165, 8, 14);
  ringB.rotateX(Math.PI / 2);
  ringB.translate(0, 0.11, 0);
  const ringC = new THREE.TorusGeometry(0.40, 0.16, 8, 14);
  ringC.rotateX(Math.PI / 2);
  ringC.translate(0, 0.43, 0);

  const posA = ringA.attributes.position.array as Float32Array;
  const posB = ringB.attributes.position.array as Float32Array;
  const posC = ringC.attributes.position.array as Float32Array;
  const normA = ringA.attributes.normal.array as Float32Array;
  const normB = ringB.attributes.normal.array as Float32Array;
  const normC = ringC.attributes.normal.array as Float32Array;
  const idxA = ringA.index!.array;
  const idxB = ringB.index!.array;
  const idxC = ringC.index!.array;

  const vCountA = posA.length / 3;
  const vCountB = posB.length / 3;
  const mergedPos = new Float32Array(posA.length + posB.length + posC.length);
  mergedPos.set(posA, 0);
  mergedPos.set(posB, posA.length);
  mergedPos.set(posC, posA.length + posB.length);
  const mergedNorm = new Float32Array(normA.length + normB.length + normC.length);
  mergedNorm.set(normA, 0);
  mergedNorm.set(normB, normA.length);
  mergedNorm.set(normC, normA.length + normB.length);

  const mergedIdx = new Uint16Array(idxA.length + idxB.length + idxC.length);
  mergedIdx.set(idxA, 0);
  for (let i = 0; i < idxB.length; i++) mergedIdx[idxA.length + i] = idxB[i] + vCountA;
  for (let i = 0; i < idxC.length; i++) mergedIdx[idxA.length + idxB.length + i] = idxC[i] + vCountA + vCountB;

  ringA.dispose();
  ringB.dispose();
  ringC.dispose();

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(mergedPos, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(mergedNorm, 3));
  geo.setIndex(new THREE.BufferAttribute(mergedIdx, 1));
  return geo;
}

function createGrassTuftGeometry(): THREE.BufferGeometry {
  // 3 crossed tapered grass blades (6 double-sided triangles) with dark-root to bright-tip vertex colors
  const positions: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  const bladeSpecs = [
    { angle: 0, h: 1.0, w: 0.48, tilt: 0.14 },
    { angle: Math.PI / 3, h: 0.88, w: 0.44, tilt: -0.12 },
    { angle: (Math.PI * 2) / 3, h: 0.94, w: 0.46, tilt: 0.1 },
  ];
  for (let b = 0; b < bladeSpecs.length; b++) {
    const { angle, h, w, tilt } = bladeSpecs[b];
    const cx = Math.cos(angle) * w;
    const cz = Math.sin(angle) * w;
    const tx = -Math.sin(angle) * tilt;
    const tz = Math.cos(angle) * tilt;
    const base = positions.length / 3;
    positions.push(-cx, 0, -cz, cx, 0, cz, tx, h, tz);
    // Root darker, tip brighter for crisp sunlight feel
    colors.push(0.45, 0.52, 0.38, 0.45, 0.52, 0.38, 1.0, 1.0, 0.88);
    indices.push(base, base + 1, base + 2);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function addDetailedGrassAndShrubs(
  group: THREE.Group,
  spline: TrackSpline,
  theme: TrackDefinition['theme'],
  grassCount: number,
  shrubCount: number,
  extraBounds?: { minX: number; maxX: number; minZ: number; maxZ: number },
  excludeDisc?: { x: number; z: number; r: number },
): void {
  const dummy = new THREE.Object3D();
  const color = new THREE.Color();
  const isBieszczady = theme === 'bieszczady';
  const isTatry = theme === 'tatry_alpine';
  const isMazury = theme === 'mazury_lake';
  const isSand = theme === 'coastal_hel';

  const tuftGeo = createGrassTuftGeometry();
  const tuftMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.94,
    metalness: 0.0,
    side: THREE.DoubleSide,
  });
  const windU = group.userData.windTimeUniform as { value: number } | undefined;
  if (windU) {
    applyWindSwayToMaterial(tuftMat, windU, 0.14, 2.2, 'grass-sway');
  }
  const tufts = new THREE.InstancedMesh(tuftGeo, tuftMat, grassCount);
  let gPlaced = 0;

  const shrubGeo = new THREE.DodecahedronGeometry(1.0, 0);
  const shrubMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.92 });
  if (windU) {
    applyWindSwayToMaterial(shrubMat, windU, 0.06, 1.5, 'shrub-sway');
  }
  const shrubs = new THREE.InstancedMesh(shrubGeo, shrubMat, shrubCount);
  let sPlaced = 0;

  const pickGrassHue = (i: number) => {
    if (isBieszczady) return { h: 0.11 + ((i * 19) % 10) * 0.008, s: 0.56, l: 0.34 + (i % 5) * 0.045 };
    if (isSand) return { h: 0.19 + (i % 4) * 0.02, s: 0.38, l: 0.36 + (i % 4) * 0.04 };
    if (isTatry) return { h: 0.28 + (i % 4) * 0.022, s: 0.4, l: 0.28 + (i % 4) * 0.04 };
    if (isMazury) return { h: 0.29 + (i % 5) * 0.015, s: 0.5, l: 0.27 + (i % 5) * 0.04 };
    return { h: 0.27 + (i % 5) * 0.018, s: 0.46, l: 0.28 + (i % 5) * 0.04 };
  };

  for (let i = 0; i < grassCount * 2 && gPlaced < grassCount; i++) {
    const s = spline.samples[(i * 3 + (i % 7)) % spline.samples.length];
    const side = i % 2 === 0 ? 1 : -1;
    const minOff = isSand ? spline.halfWidth + 2.8 : spline.halfWidth + 3.2;
    const maxExtra = isSand ? 12 : extraBounds ? 56 : 58;
    const offset = minOff + (((i * 37) % 100) / 100) * maxExtra;
    const gx = s.x + s.rx * side * offset + Math.sin(i * 1.9) * 1.8;
    const gz = s.z + s.rz * side * offset + Math.cos(i * 2.3) * 1.8;

    if (
      extraBounds &&
      gx > extraBounds.minX - 2 &&
      gx < extraBounds.maxX + 2 &&
      gz > extraBounds.minZ - 2 &&
      gz < extraBounds.maxZ + 2
    ) {
      continue;
    }
    if (excludeDisc && (gx - excludeDisc.x) ** 2 + (gz - excludeDisc.z) ** 2 < excludeDisc.r ** 2) {
      continue;
    }

    let blocked = false;
    for (let j = 0; j < spline.samples.length; j += 4) {
      const sj = spline.samples[j];
      if ((gx - sj.x) ** 2 + (gz - sj.z) ** 2 < (spline.halfWidth + 2.4) ** 2) {
        blocked = true;
        break;
      }
    }
    if (blocked) continue;

    const gy = isSand ? s.y - 0.3 : sampleTerrainY(spline, gx, gz, theme);
    const scW = 0.8 + ((i * 13) % 7) * 0.16;
    const scH = (isSand ? 0.95 : 0.72) + ((i * 11) % 6) * 0.18;
    dummy.position.set(gx, gy - 0.08, gz);
    dummy.rotation.set(0, i * 0.83, 0);
    dummy.scale.set(scW, scH, scW);
    dummy.updateMatrix();
    tufts.setMatrixAt(gPlaced, dummy.matrix);
    const c = pickGrassHue(i);
    color.setHSL(c.h, c.s, c.l);
    tufts.setColorAt(gPlaced, color);
    gPlaced++;
  }
  tufts.count = gPlaced;
  tufts.receiveShadow = true;
  tufts.computeBoundingSphere();
  if (gPlaced > 0) group.add(tufts);

  for (let i = 0; i < shrubCount * 3 && sPlaced < shrubCount; i++) {
    const s = spline.samples[(i * 11 + (i % 5)) % spline.samples.length];
    const side = i % 2 === 0 ? 1 : -1;
    const offset = spline.halfWidth + (isSand ? 5.5 : 8.5) + ((i * 23) % (isSand ? 9 : 46));
    const bx = s.x + s.rx * side * offset;
    const bz = s.z + s.rz * side * offset;
    if (
      extraBounds &&
      bx > extraBounds.minX - 3 &&
      bx < extraBounds.maxX + 3 &&
      bz > extraBounds.minZ - 3 &&
      bz < extraBounds.maxZ + 3
    ) {
      continue;
    }
    if (excludeDisc && (bx - excludeDisc.x) ** 2 + (bz - excludeDisc.z) ** 2 < excludeDisc.r ** 2) {
      continue;
    }
    let blocked = false;
    for (let j = 0; j < spline.samples.length; j += 4) {
      const sj = spline.samples[j];
      if ((bx - sj.x) ** 2 + (bz - sj.z) ** 2 < (spline.halfWidth + 5.2) ** 2) {
        blocked = true;
        break;
      }
    }
    if (blocked) continue;
    const gy = isSand ? s.y - 0.34 : sampleTerrainY(spline, bx, bz, theme);
    const sc = 0.85 + ((i * 7) % 6) * 0.24;
    dummy.position.set(bx, gy + sc * 0.38 - 0.2, bz);
    dummy.rotation.set(i * 0.2, i * 1.1, 0);
    dummy.scale.set(sc * 1.25, sc * 0.68, sc * 1.1);
    dummy.updateMatrix();
    shrubs.setMatrixAt(sPlaced, dummy.matrix);
    if (isBieszczady) {
      color.setHSL(0.08 + (sPlaced % 4) * 0.05, 0.52, 0.24 + (sPlaced % 4) * 0.04);
    } else {
      color.setHSL(0.28 + (sPlaced % 4) * 0.02, 0.45, 0.20 + (sPlaced % 4) * 0.035);
    }
    shrubs.setColorAt(sPlaced, color);
    sPlaced++;
  }
  shrubs.count = sPlaced;
  shrubs.castShadow = true;
  shrubs.receiveShadow = true;
  shrubs.computeBoundingSphere();
  if (sPlaced > 0) group.add(shrubs);
}

function addRoadsideTrees(
  group: THREE.Group,
  spline: TrackSpline,
  theme: TrackDefinition['theme'],
  treeCount: number,
  minOffsetExtra: number,
  hueBase: number,
  hueSpread: number,
  lightBase: number,
  broadleafRatio = 0.32,
  excludeDisc?: { x: number; z: number; r: number },
): void {
  const dummy = new THREE.Object3D();
  const color = new THREE.Color();
  const coniferMax = Math.max(1, Math.round(treeCount * (1 - broadleafRatio)));
  const broadleafMax = Math.max(0, treeCount - coniferMax);

  const trunkGeo = new THREE.CylinderGeometry(0.24, 0.44, 4.2, 7);
  const bough1Geo = new THREE.ConeGeometry(3.0, 5.4, 8);
  const bough2Geo = new THREE.ConeGeometry(2.3, 4.8, 8);
  const bough3Geo = new THREE.ConeGeometry(1.5, 4.2, 7);
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x3b2617, roughness: 0.96 });
  const crownMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.92, metalness: 0.0 });
  const windU = group.userData.windTimeUniform as { value: number } | undefined;
  if (windU) {
    applyWindSwayToMaterial(crownMat, windU, 0.24, 1.35, 'tree-crown-sway');
  }

  const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, coniferMax);
  const boughs1 = new THREE.InstancedMesh(bough1Geo, crownMat, coniferMax);
  const boughs2 = new THREE.InstancedMesh(bough2Geo, crownMat, coniferMax);
  const boughs3 = new THREE.InstancedMesh(bough3Geo, crownMat, coniferMax);

  const bTrunkGeo = new THREE.CylinderGeometry(0.26, 0.46, 5.0, 7);
  const bCanopyGeo = new THREE.DodecahedronGeometry(2.4, 1);
  const bTrunks = new THREE.InstancedMesh(bTrunkGeo, trunkMat, Math.max(1, broadleafMax));
  const bCanopyA = new THREE.InstancedMesh(bCanopyGeo, crownMat, Math.max(1, broadleafMax));
  const bCanopyB = new THREE.InstancedMesh(bCanopyGeo, crownMat, Math.max(1, broadleafMax));
  const bCanopyC = new THREE.InstancedMesh(bCanopyGeo, crownMat, Math.max(1, broadleafMax));

  const s0 = spline.samples[0];
  const footprints: Array<{ x: number; z: number; r: number }> = [{ x: s0.x, z: s0.z, r: 44 }];
  let cPlaced = 0;
  let bPlaced = 0;

  for (let i = 0; i < treeCount * 4 && cPlaced + bPlaced < treeCount; i++) {
    const s = spline.samples[(i * 7 + (i % 3)) % spline.samples.length];
    const side = i % 2 === 0 ? 1 : -1;
    const offset = spline.halfWidth + minOffsetExtra + ((i * 23) % 96);
    const tx = s.x + s.rx * side * offset;
    const tz = s.z + s.rz * side * offset;

    let blocked = false;
    if (excludeDisc && (tx - excludeDisc.x) ** 2 + (tz - excludeDisc.z) ** 2 < (excludeDisc.r + 4.5) ** 2) {
      blocked = true;
    }
    for (let j = 0; !blocked && j < spline.samples.length; j += 3) {
      const sj = spline.samples[j];
      const dx = tx - sj.x;
      const dz = tz - sj.z;
      if (dx * dx + dz * dz < (spline.halfWidth + Math.max(10.5, minOffsetExtra - 2.0)) ** 2) {
        blocked = true;
        break;
      }
    }
    if (!blocked) {
      for (let k = Math.max(0, footprints.length - 64); k < footprints.length; k++) {
        const fp = footprints[k];
        if ((tx - fp.x) ** 2 + (tz - fp.z) ** 2 < (fp.r + 3.2) ** 2) {
          blocked = true;
          break;
        }
      }
    }
    if (blocked) continue;
    footprints.push({ x: tx, z: tz, r: 3.2 });

    const scale = 0.78 + ((i * 17) % 8) * 0.14;
    const gy = sampleTerrainY(spline, tx, tz, theme) - 0.6;
    const wantBroadleaf = broadleafMax > 0 && bPlaced < broadleafMax && (i % 10 < broadleafRatio * 10 || cPlaced >= coniferMax);

    if (wantBroadleaf) {
      dummy.position.set(tx, gy + 2.2 * scale, tz);
      dummy.rotation.set(0, i * 0.91, 0);
      dummy.scale.set(scale, scale, scale);
      dummy.updateMatrix();
      bTrunks.setMatrixAt(bPlaced, dummy.matrix);

      // Layered asymmetric 3-lobe broadleaf crown
      dummy.position.set(tx, gy + 5.6 * scale, tz);
      dummy.scale.set(scale * 1.15, scale * 0.88, scale * 1.05);
      dummy.updateMatrix();
      bCanopyA.setMatrixAt(bPlaced, dummy.matrix);

      dummy.position.set(tx + Math.cos(i) * 1.25 * scale, gy + 4.9 * scale, tz + Math.sin(i) * 1.1 * scale);
      dummy.scale.set(scale * 0.82, scale * 0.7, scale * 0.82);
      dummy.updateMatrix();
      bCanopyB.setMatrixAt(bPlaced, dummy.matrix);

      dummy.position.set(tx - Math.cos(i * 1.3) * 1.05 * scale, gy + 6.3 * scale, tz - Math.sin(i * 1.3) * 0.95 * scale);
      dummy.scale.set(scale * 0.76, scale * 0.68, scale * 0.76);
      dummy.updateMatrix();
      bCanopyC.setMatrixAt(bPlaced, dummy.matrix);

      const h = hueBase + (((i * 37) % 100) / 100) * hueSpread;
      const richLight = Math.max(0.11, lightBase - 0.04) + (bPlaced % 4) * 0.028;
      color.setHSL(h, 0.50 + (bPlaced % 3) * 0.08, richLight);
      bCanopyA.setColorAt(bPlaced, color);
      color.offsetHSL(0.015, -0.04, -0.045);
      bCanopyB.setColorAt(bPlaced, color);
      color.offsetHSL(-0.012, 0.04, 0.055);
      bCanopyC.setColorAt(bPlaced, color);
      bPlaced++;
    } else if (cPlaced < coniferMax) {
      dummy.position.set(tx, gy + 1.9 * scale, tz);
      dummy.rotation.set(0, i * 0.91, 0);
      dummy.scale.set(scale, scale, scale);
      dummy.updateMatrix();
      trunks.setMatrixAt(cPlaced, dummy.matrix);

      dummy.position.set(tx, gy + 4.9 * scale, tz);
      dummy.updateMatrix();
      boughs1.setMatrixAt(cPlaced, dummy.matrix);

      dummy.position.set(tx, gy + 7.6 * scale, tz);
      dummy.updateMatrix();
      boughs2.setMatrixAt(cPlaced, dummy.matrix);

      dummy.position.set(tx, gy + 10.1 * scale, tz);
      dummy.updateMatrix();
      boughs3.setMatrixAt(cPlaced, dummy.matrix);

      const h = hueBase + (((i * 29) % 100) / 100) * hueSpread * 0.65;
      const cLight = Math.max(0.10, lightBase - 0.07) + (cPlaced % 4) * 0.02;
      color.setHSL(h, 0.48 + (cPlaced % 3) * 0.06, cLight);
      boughs1.setColorAt(cPlaced, color);
      color.offsetHSL(0, 0.02, 0.03);
      boughs2.setColorAt(cPlaced, color);
      color.offsetHSL(0, 0.03, 0.055);
      boughs3.setColorAt(cPlaced, color);
      cPlaced++;
    }
  }

  trunks.count = cPlaced;
  boughs1.count = cPlaced;
  boughs2.count = cPlaced;
  boughs3.count = cPlaced;
  if (cPlaced > 0) {
    trunks.castShadow = true;
    boughs1.castShadow = true;
    boughs2.castShadow = true;
    boughs3.castShadow = true;
    trunks.computeBoundingSphere();
    boughs1.computeBoundingSphere();
    boughs2.computeBoundingSphere();
    boughs3.computeBoundingSphere();
    group.add(trunks, boughs1, boughs2, boughs3);
  }

  if (bPlaced > 0) {
    bTrunks.count = bPlaced;
    bCanopyA.count = bPlaced;
    bCanopyB.count = bPlaced;
    bCanopyC.count = bPlaced;
    bTrunks.castShadow = true;
    bCanopyA.castShadow = true;
    bCanopyB.castShadow = true;
    bCanopyC.castShadow = true;
    bTrunks.computeBoundingSphere();
    bCanopyA.computeBoundingSphere();
    bCanopyB.computeBoundingSphere();
    bCanopyC.computeBoundingSphere();
    group.add(bTrunks, bCanopyA, bCanopyB, bCanopyC);
  }
}

function createRoadGeometry(
  spline: TrackSpline,
  extraThickness = 0,
  flareSkirt = 0,
): THREE.BufferGeometry {
  const samples = spline.samples;
  const n = samples.length;
  const hw = spline.halfWidth;

  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= n; i++) {
    const s = samples[i % n];
    const vCoord = (i / n) * (spline.totalLength / 14);

    positions.push(s.x - s.rx * hw, s.y + 0.03, s.z - s.rz * hw);
    normals.push(0, 1, 0);
    uvs.push(0, vCoord);

    positions.push(s.x + s.rx * hw, s.y + 0.03, s.z + s.rz * hw);
    normals.push(0, 1, 0);
    uvs.push(1, vCoord);

    if (i < n) {
      const a = i * 2;
      const b = i * 2 + 1;
      const c = (i + 1) * 2;
      const d = (i + 1) * 2 + 1;
      indices.push(a, b, c, b, d, c);
    }
  }

  // Side skirts / embankments (concrete slab on Żelbet, flared berm on elevated ground tracks)
  if (extraThickness > 0) {
    const baseVertexOffset = positions.length / 3;
    for (let i = 0; i <= n; i++) {
      const s = samples[i % n];
      const vCoord = (i / n) * (spline.totalLength / 14);
      const skirtOut = hw + flareSkirt;

      positions.push(s.x - s.rx * hw, s.y + 0.03, s.z - s.rz * hw);
      normals.push(-s.rx, 0, -s.rz);
      uvs.push(0, vCoord);

      positions.push(s.x - s.rx * skirtOut, s.y - extraThickness, s.z - s.rz * skirtOut);
      normals.push(-s.rx, 0, -s.rz);
      uvs.push(0.2, vCoord);

      positions.push(s.x + s.rx * hw, s.y + 0.03, s.z + s.rz * hw);
      normals.push(s.rx, 0, s.rz);
      uvs.push(0.8, vCoord);

      positions.push(s.x + s.rx * skirtOut, s.y - extraThickness, s.z + s.rz * skirtOut);
      normals.push(s.rx, 0, s.rz);
      uvs.push(1, vCoord);

      if (i < n) {
        const l0 = baseVertexOffset + i * 4;
        const l1 = l0 + 1;
        const l2 = l0 + 4;
        const l3 = l0 + 5;
        indices.push(l0, l2, l1, l1, l2, l3);

        const r0 = l0 + 2;
        const r1 = l0 + 3;
        const r2 = l0 + 6;
        const r3 = l0 + 7;
        indices.push(r0, r1, r2, r1, r3, r2);
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function createRoadCurbGeometry(spline: TrackSpline, isZelbet: boolean): THREE.BufferGeometry {
  const samples = spline.samples;
  const n = samples.length;
  const hw = spline.halfWidth;
  const curbWidth = 1.2;

  const positions: number[] = [];
  const normals: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];

  for (const side of [-1, 1]) {
    const baseOffset = positions.length / 3;
    for (let i = 0; i <= n; i++) {
      const s = samples[i % n];
      const innerX = s.x + s.rx * side * (hw - 0.02);
      const innerZ = s.z + s.rz * side * (hw - 0.02);
      const outerX = s.x + s.rx * side * (hw + curbWidth);
      const outerZ = s.z + s.rz * side * (hw + curbWidth);

      const isAlt = Math.floor(i / 2) % 2 === 0;
      const r = isZelbet ? (isAlt ? 0.86 : 0.14) : isAlt ? 0.72 : 0.78;
      const g = isZelbet ? (isAlt ? 0.55 : 0.16) : isAlt ? 0.14 : 0.78;
      const b = isZelbet ? (isAlt ? 0.06 : 0.18) : isAlt ? 0.13 : 0.80;

      positions.push(innerX, s.y + 0.062, innerZ);
      normals.push(0, 1, 0);
      colors.push(r, g, b);

      positions.push(outerX, s.y + 0.062, outerZ);
      normals.push(0, 1, 0);
      colors.push(r, g, b);

      if (i < n) {
        const a = baseOffset + i * 2;
        const bIdx = baseOffset + i * 2 + 1;
        const c = baseOffset + (i + 1) * 2;
        const d = baseOffset + (i + 1) * 2 + 1;
        if (side === 1) {
          indices.push(a, bIdx, c, bIdx, d, c);
        } else {
          indices.push(a, c, bIdx, bIdx, c, d);
        }
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function createShoulderEmbankmentGeometry(
  spline: TrackSpline,
  extraThickness: number,
  flareSkirt: number,
  isDrift: boolean,
  theme: TrackDefinition['theme'],
): THREE.BufferGeometry {
  const samples = spline.samples;
  const n = samples.length;
  const hw = spline.halfWidth;
  const isNight = theme === 'katowice_night';
  const isSand = theme === 'coastal_hel';
  const isGrass =
    theme === 'mountains_sowie' ||
    theme === 'nurburgring' ||
    theme === 'tatry_alpine' ||
    theme === 'mazury_lake' ||
    theme === 'silesia_gp';
  const isBieszczady = theme === 'bieszczady';

  // Realistic weathered gravel/asphalt runoff shoulder (no glowing white/pink glare)
  const shR = isDrift ? (isNight ? 0.20 : 0.30) : isSand ? 0.66 : isNight ? 0.22 : 0.32;
  const shG = isDrift ? (isNight ? 0.22 : 0.31) : isSand ? 0.59 : isNight ? 0.24 : 0.33;
  const shB = isDrift ? (isNight ? 0.27 : 0.34) : isSand ? 0.44 : isNight ? 0.29 : 0.30;

  const emR = isDrift ? shR * 0.72 : isSand ? 0.60 : isBieszczady ? 0.36 : isGrass ? 0.19 : isNight ? 0.16 : 0.27;
  const emG = isDrift ? shG * 0.72 : isSand ? 0.52 : isBieszczady ? 0.30 : isGrass ? 0.30 : isNight ? 0.18 : 0.29;
  const emB = isDrift ? shB * 0.72 : isSand ? 0.37 : isBieszczady ? 0.16 : isGrass ? 0.15 : isNight ? 0.23 : 0.25;

  const positions: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];

  for (const side of [-1, 1] as const) {
    const rail = side < 0 ? spline.leftRail : spline.rightRail;
    const baseOffset = positions.length / 3;

    for (let i = 0; i <= n; i++) {
      const idx = i % n;
      const s = samples[idx];
      const railPt = rail[idx];
      const dx = railPt.x - s.x;
      const dz = railPt.z - s.z;
      const railLat = dx * (s.rx * side) + dz * (s.rz * side);
      const minShelf = isDrift ? hw + 9.2 : hw + 5.2;
      const shelfOut = Math.min(isDrift ? hw + 13.5 : hw + 10.5, Math.max(minShelf, railLat + 2.4));
      const skirtOut = shelfOut + flareSkirt;

      const innerOut = hw + 0.04;
      const ix = s.x + s.rx * side * innerOut;
      const iz = s.z + s.rz * side * innerOut;
      const sx = s.x + s.rx * side * shelfOut;
      const sz = s.z + s.rz * side * shelfOut;
      const ex = s.x + s.rx * side * skirtOut;
      const ez = s.z + s.rz * side * skirtOut;

      positions.push(ix, s.y - 0.012, iz);
      colors.push(shR, shG, shB);

      positions.push(sx, s.y - 0.048, sz);
      colors.push(shR * 0.94, shG * 0.94, shB * 0.94);

      positions.push(ex, s.y - extraThickness, ez);
      colors.push(emR, emG, emB);

      if (i < n) {
        const a0 = baseOffset + i * 3;
        const a1 = a0 + 1;
        const a2 = a0 + 2;
        const b0 = a0 + 3;
        const b1 = a0 + 4;
        const b2 = a0 + 5;
        if (side === 1) {
          indices.push(a0, a1, b0, a1, b1, b0);
          indices.push(a1, a2, b1, a2, b2, b1);
        } else {
          indices.push(a0, b0, a1, a1, b0, b1);
          indices.push(a1, b1, a2, a2, b1, b2);
        }
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

// Replaced continuous strip with segmented breakable InstancedMesh barriers in buildTrackEnvironment

function sampleTerrainY(
  spline: TrackSpline,
  wx: number,
  wz: number,
  theme: TrackDefinition['theme'],
): number {
  if (theme === 'zelbet_sky') return -1.6;
  if (theme === 'coastal_hel') return -0.35;
  // Keep open home parking lot & adjacent house yard completely flat so grass never clips the tarmac
  if (theme === 'parking_bestia') {
    const b = PARKING_BESTIA_LOT_BOUNDS;
    if (wx > b.minX - 28 && wx < b.maxX + 95 && wz > b.minZ - 28 && wz < b.maxZ + 28) {
      return -0.28;
    }
  }
  const samples = spline.samples;
  // Tight sampling so NO curved roadbed vertex is ever skipped
  const sampleStep = Math.max(1, Math.floor(samples.length / 240));
  // Wide clear roadbed buffer (prevents coarse hillside triangles from slicing across asphalt, curbs, or cars!)
  const clearRadius = spline.halfWidth + 24;
  const blendBand = 64;
  const isMountain =
    theme === 'tatry_alpine' ||
    theme === 'mountains_sowie' ||
    theme === 'nurburgring' ||
    theme === 'bieszczady' ||
    theme === 'mazury_lake';
  const hillAmp =
    theme === 'tatry_alpine' || theme === 'bieszczady'
      ? 1.75
      : isMountain
        ? 1.2
        : theme === 'silesia_gp'
          ? 0.58
          : theme === 'parking_bestia'
            ? 0.14
            : 0.38;

  let minDistSq = Infinity;
  let nearY = 0;
  for (let j = 0; j < samples.length; j += sampleStep) {
    const s = samples[j];
    const dx = wx - s.x;
    const dz = wz - s.z;
    const dSq = dx * dx + dz * dz;
    if (dSq < minDistSq) {
      minDistSq = dSq;
      nearY = s.y;
    }
  }

  const dist = Math.sqrt(minDistSq);
  const corridorY = Math.min(-0.46, nearY - 0.58);
  if (dist <= clearRadius) {
    return corridorY;
  }
  const blend = Math.max(0, Math.min(1, (dist - clearRadius) / blendBand));
  const smoothBlend = blend * blend * (3 - 2 * blend);
  const gentleRamp = smoothBlend * smoothBlend; // keeps slopes gentle near the shoulder before rising into peaks!

  const wave =
    Math.sin(wx * 0.016) * Math.cos(wz * 0.018) * 10.5 +
    Math.sin((wx + wz) * 0.008) * 13.5 +
    Math.cos(wx * 0.039 - wz * 0.031) * 3.4;

  const outerY = Math.max(-0.56, nearY - 0.58 + Math.max(0, wave + 4) * hillAmp);
  return corridorY * (1 - gentleRamp) + outerY * gentleRamp;
}

function createSculptedTerrainGeometry(
  spline: TrackSpline,
  centerX: number,
  centerZ: number,
  span: number,
  theme: TrackDefinition['theme'],
): THREE.BufferGeometry {
  // High-resolution 136x136 terrain mesh eliminates coarse diagonal triangles slicing across roads!
  const segs = 136;
  const size = span * 2.18;
  const geo = new THREE.PlaneGeometry(size, size, segs, segs);
  geo.rotateX(-Math.PI / 2);

  const pos = geo.attributes.position as THREE.BufferAttribute;
  const colors = new Float32Array(pos.count * 3);
  const isMountain =
    theme === 'tatry_alpine' ||
    theme === 'mountains_sowie' ||
    theme === 'nurburgring' ||
    theme === 'bieszczady' ||
    theme === 'mazury_lake';

  const samples = spline.samples;
  const clampStep = Math.max(1, Math.floor(samples.length / 260));
  const hardClearSq = (spline.halfWidth + 24) ** 2;

  for (let i = 0; i < pos.count; i++) {
    const wx = pos.getX(i) + centerX;
    const wz = pos.getZ(i) + centerZ;
    let finalY = sampleTerrainY(spline, wx, wz, theme);

    // Final safety roadbed clamp guarantees zero terrain triangle ever rises above the asphalt or guardrail
    let nearDistSq = Infinity;
    let nearY = 0;
    for (let j = 0; j < samples.length; j += clampStep) {
      const s = samples[j];
      const dx = wx - s.x;
      const dz = wz - s.z;
      const dSq = dx * dx + dz * dz;
      if (dSq < nearDistSq) {
        nearDistSq = dSq;
        nearY = s.y;
      }
    }
    if (nearDistSq < hardClearSq) {
      finalY = Math.min(finalY, nearY - 0.62);
    }

    pos.setXYZ(i, wx, finalY, wz);
  }

  geo.computeVertexNormals();
  const normals = geo.attributes.normal as THREE.BufferAttribute;

  for (let i = 0; i < pos.count; i++) {
    const finalY = pos.getY(i);
    const slopeRock = Math.max(0, Math.min(1, (0.91 - normals.getY(i)) / 0.24));

    let r = 0.62, g = 0.72, b = 0.56;
    if (isMountain) {
      const elevNorm = Math.max(0, Math.min(1, finalY / 30));
      if (theme === 'tatry_alpine') {
        r = 0.52 + elevNorm * 0.34;
        g = 0.64 + elevNorm * 0.24;
        b = 0.52 + elevNorm * 0.34;
      } else if (theme === 'bieszczady') {
        // Golden autumn połoniny meadows blending to warm russet ridges
        r = 0.74 + elevNorm * 0.16;
        g = 0.62 - elevNorm * 0.04;
        b = 0.30 + elevNorm * 0.06;
      } else if (theme === 'mazury_lake') {
        r = 0.46 + elevNorm * 0.14;
        g = 0.72 + elevNorm * 0.1;
        b = 0.40 + elevNorm * 0.08;
      } else {
        r = 0.58 + elevNorm * 0.18;
        g = 0.72 + elevNorm * 0.12;
        b = 0.50 + elevNorm * 0.10;
      }
      // Steep hillsides blend cleanly into earthy rock / granite strata!
      if (slopeRock > 0) {
        const rockR = theme === 'bieszczady' ? 0.46 : 0.42;
        const rockG = theme === 'bieszczady' ? 0.39 : 0.42;
        const rockB = theme === 'bieszczady' ? 0.32 : 0.45;
        r = r * (1 - slopeRock) + rockR * slopeRock;
        g = g * (1 - slopeRock) + rockG * slopeRock;
        b = b * (1 - slopeRock) + rockB * slopeRock;
      }
    } else if (theme === 'silesia_gp') {
      r = 0.54;
      g = 0.70;
      b = 0.46;
    } else if (theme === 'katowice_night') {
      r = 0.36;
      g = 0.4;
      b = 0.5;
    } else if (theme === 'zelbet_sky') {
      r = 0.42;
      g = 0.44;
      b = 0.48;
    } else {
      const t = Math.max(0, Math.min(1, finalY / 12));
      r = 0.68 - t * 0.08;
      g = 0.74 - t * 0.06;
      b = 0.62 - t * 0.08;
    }
    colors[i * 3] = r;
    colors[i * 3 + 1] = g;
    colors[i * 3 + 2] = b;
  }

  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  return geo;
}

export function buildTrackEnvironment(
  track: TrackDefinition,
  spline: TrackSpline,
  textures: ProceduralTexturePack,
  options?: { isMobile?: boolean },
): THREE.Group {
  const isMobile = Boolean(options?.isMobile);
  const group = new THREE.Group();
  const dummy = new THREE.Object3D();
  const color = new THREE.Color();

  // Bounding box of track for terrain, sea, and horizon placement
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const s of spline.samples) {
    if (s.x < minX) minX = s.x;
    if (s.x > maxX) maxX = s.x;
    if (s.z < minZ) minZ = s.z;
    if (s.z > maxZ) maxZ = s.z;
  }
  const centerX = (minX + maxX) * 0.5;
  const centerZ = (minZ + maxZ) * 0.5;
  const span = Math.max(maxX - minX, maxZ - minZ) + 460;

  const extraTextures: THREE.Texture[] = [];
  const extraMaterials: THREE.Material[] = [];
  const shaderTimeUniforms: Array<{ value: number }> = [];
  const windTimeUniform = { value: 0 };
  shaderTimeUniforms.push(windTimeUniform);
  group.userData.windTimeUniform = windTimeUniform;

  // 0. Real-Time GLSL Atmospheric Sky Dome + Rayleigh/Mie Scattering + Animated FBM Clouds
  const isNight = track.theme === 'katowice_night';
  const isSunset = track.isElevatedZelbet;
  const isAlpine = track.theme === 'tatry_alpine';
  const isCoast = track.theme === 'coastal_hel';
  const isIndustrial = track.theme === 'nowa_huta' || track.theme === 'highway_a4';
  const isParking = track.theme === 'parking_bestia' || track.theme === 'parking_galeria' || track.theme === 'drift_academy';

  const sunPos = new THREE.Vector3(
    centerX + span * 0.55,
    isNight ? 195 : isSunset ? 115 : 225,
    centerZ - span * 0.65,
  );
  const sunDir = sunPos.clone().sub(new THREE.Vector3(centerX, 0, centerZ)).normalize();

  // Biome-matched GLSL sky parameters & fog color for seamless aerial perspective
  let skyParams = {
    zenithColor: 0x1a4ca8,
    midColor: 0x5294e8,
    horizonColor: 0xcbe3fa,
    groundColor: 0x4b5d50,
    sunColor: 0xfff1c9,
    cloudLitColor: 0xffffff,
    cloudShadeColor: 0x7a92b0,
    cloudDensity: 0.54,
    cloudSpeed: 0.014,
    starIntensity: 0.0,
    cityGlowIntensity: 0.0,
    sunDiscSize: 0.9991,
    sunHaloStrength: 0.95,
  };
  let fogColorHex = new THREE.Color(track.fogColor).getHex();

  if (isNight) {
    skyParams = {
      zenithColor: 0x020617,
      midColor: 0x0b1532,
      horizonColor: 0x261d3a,
      groundColor: 0x070a14,
      sunColor: 0xcfe8ff,
      cloudLitColor: 0x3b486b,
      cloudShadeColor: 0x0f172a,
      cloudDensity: 0.34,
      cloudSpeed: 0.011,
      starIntensity: 1.0,
      cityGlowIntensity: 1.0,
      sunDiscSize: 0.99935,
      sunHaloStrength: 0.72,
    };
    fogColorHex = 0x16162e;
  } else if (isSunset) {
    skyParams = {
      zenithColor: 0x151e3b,
      midColor: 0x62375c,
      horizonColor: 0xe6843c,
      groundColor: 0x3b241c,
      sunColor: 0xffd27d,
      cloudLitColor: 0xffcf96,
      cloudShadeColor: 0x5c2b29,
      cloudDensity: 0.62,
      cloudSpeed: 0.016,
      starIntensity: 0.22,
      cityGlowIntensity: 0.3,
      sunDiscSize: 0.9987,
      sunHaloStrength: 1.25,
    };
    fogColorHex = 0xb46532;
  } else if (isAlpine) {
    skyParams = {
      zenithColor: 0x123fb3,
      midColor: 0x3e84ec,
      horizonColor: 0xd4e6fa,
      groundColor: 0x516072,
      sunColor: 0xfff8e6,
      cloudLitColor: 0xffffff,
      cloudShadeColor: 0x7389a6,
      cloudDensity: 0.56,
      cloudSpeed: 0.017,
      starIntensity: 0.0,
      cityGlowIntensity: 0.0,
      sunDiscSize: 0.9991,
      sunHaloStrength: 1.0,
    };
    fogColorHex = 0xc7ddf5;
  } else if (isCoast) {
    skyParams = {
      zenithColor: 0x0369a1,
      midColor: 0x22a6e8,
      horizonColor: 0xd3eefc,
      groundColor: 0x3b7a9e,
      sunColor: 0xfff5d4,
      cloudLitColor: 0xffffff,
      cloudShadeColor: 0x70b4d8,
      cloudDensity: 0.52,
      cloudSpeed: 0.02,
      starIntensity: 0.0,
      cityGlowIntensity: 0.0,
      sunDiscSize: 0.999,
      sunHaloStrength: 1.05,
    };
    fogColorHex = 0xbae6fd;
  } else if (isIndustrial) {
    skyParams = {
      zenithColor: 0x263549,
      midColor: 0x586b82,
      horizonColor: 0xcfb99e,
      groundColor: 0x383e47,
      sunColor: 0xffdfad,
      cloudLitColor: 0xe6e8ec,
      cloudShadeColor: 0x4b5769,
      cloudDensity: 0.68,
      cloudSpeed: 0.018,
      starIntensity: 0.0,
      cityGlowIntensity: 0.25,
      sunDiscSize: 0.9989,
      sunHaloStrength: 0.9,
    };
    fogColorHex = 0x94a3b8;
  } else if (isParking) {
    const isHome = track.id === 'parking_bestia_home';
    skyParams = isHome
      ? {
          zenithColor: 0x1d3f6e,
          midColor: 0x4f83bd,
          horizonColor: 0xf4cfa0,
          groundColor: 0x424a52,
          sunColor: 0xffe4aa,
          cloudLitColor: 0xfff6e5,
          cloudShadeColor: 0x6c7c94,
          cloudDensity: 0.48,
          cloudSpeed: 0.013,
          starIntensity: 0.0,
          cityGlowIntensity: 0.0,
          sunDiscSize: 0.999,
          sunHaloStrength: 1.05,
        }
      : {
          zenithColor: 0x0a1324,
          midColor: 0x1e2c42,
          horizonColor: 0x404c61,
          groundColor: 0x0f172a,
          sunColor: 0xdbeafe,
          cloudLitColor: 0x52627a,
          cloudShadeColor: 0x1e293b,
          cloudDensity: 0.42,
          cloudSpeed: 0.012,
          starIntensity: 0.55,
          cityGlowIntensity: 0.65,
          sunDiscSize: 0.9993,
          sunHaloStrength: 0.68,
        };
    fogColorHex = 0x1e293b;
  } else if (track.theme === 'bieszczady') {
    skyParams = {
      zenithColor: 0x264266,
      midColor: 0x708fb0,
      horizonColor: 0xecd0a8,
      groundColor: 0x5e4c36,
      sunColor: 0xffd796,
      cloudLitColor: 0xfff2dc,
      cloudShadeColor: 0x7d6552,
      cloudDensity: 0.56,
      cloudSpeed: 0.014,
      starIntensity: 0.0,
      cityGlowIntensity: 0.0,
      sunDiscSize: 0.9989,
      sunHaloStrength: 1.12,
    };
  } else if (track.theme === 'mazury_lake') {
    skyParams = {
      zenithColor: 0x0369a1,
      midColor: 0x38a5e8,
      horizonColor: 0xd0edfd,
      groundColor: 0x3a6e7c,
      sunColor: 0xfff6d9,
      cloudLitColor: 0xffffff,
      cloudShadeColor: 0x78a4c2,
      cloudDensity: 0.52,
      cloudSpeed: 0.015,
      starIntensity: 0.0,
      cityGlowIntensity: 0.0,
      sunDiscSize: 0.999,
      sunHaloStrength: 1.0,
    };
  }

  const skyMat = createAtmosphericSkyShaderMaterial({
    ...skyParams,
    sunDir,
    highQuality: !isMobile,
  });
  extraMaterials.push(skyMat);
  shaderTimeUniforms.push(skyMat.uniforms.uTime);

  const skyRadius = isMobile ? 330 : Math.max(760, span * 1.12);
  const skyDome = new THREE.Mesh(
    new THREE.SphereGeometry(skyRadius, isMobile ? 20 : 32, isMobile ? 14 : 20),
    skyMat,
  );
  skyDome.position.set(centerX, isSunset ? -18 : 0, centerZ);
  group.userData.skyDome = skyDome;
  group.userData.skyMat = skyMat;
  group.userData.baseSkyUniforms = {
    zenith: skyMat.uniforms.uZenithColor.value.clone(),
    mid: skyMat.uniforms.uMidColor.value.clone(),
    horizon: skyMat.uniforms.uHorizonColor.value.clone(),
    ground: skyMat.uniforms.uGroundColor.value.clone(),
    sun: skyMat.uniforms.uSunColor.value.clone(),
    cloudLit: skyMat.uniforms.uCloudLitColor.value.clone(),
    cloudShade: skyMat.uniforms.uCloudShadeColor.value.clone(),
    cloudDensity: skyMat.uniforms.uCloudDensity.value as number,
    cloudSpeed: skyMat.uniforms.uCloudSpeed.value as number,
    starIntensity: skyMat.uniforms.uStarIntensity.value as number,
    cityGlow: skyMat.uniforms.uCityGlowIntensity.value as number,
    sunHalo: skyMat.uniforms.uSunHaloStrength.value as number,
  };
  group.add(skyDome);

  // Two-layer atmospheric distant mountain / skyline silhouettes on EVERY outdoor map
  const ridgeMats = addAtmosphericHorizonRidges(
    group,
    track.theme,
    centerX,
    centerZ,
    span,
    fogColorHex,
  );
  extraMaterials.push(...ridgeMats);

  // 1. Sculpted Textured Terrain (or Animated GLSL Baltic Sea water + sandy dunes for coastal_hel!)
  if (track.theme === 'coastal_hel') {
    const seaMat = createStylizedWaterShaderMaterial({
      deepColor: 0x0b4b75,
      shallowColor: 0x1693b8,
      skyColor: 0x8fd3f4,
      sunColor: 0xfff4cf,
      sunDir,
      fogColor: fogColorHex,
      fogNear: 150,
      fogFar: 540,
      waveScale: 1.0,
      waveSpeed: 1.0,
    });
    extraMaterials.push(seaMat);
    shaderTimeUniforms.push(seaMat.uniforms.uTime);

    const seaPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(span * 2.6, span * 2.6, isMobile ? 24 : 44, isMobile ? 24 : 44),
      seaMat,
    );
    seaPlane.rotation.x = -Math.PI / 2;
    seaPlane.position.set(centerX, -0.48, centerZ);
    group.add(seaPlane);

    // Coastal turquoise shallow halo + crisp white shoreline surf foam around Hel sand dunes
    const shallowGeo = createRoadGeometry(
      { ...spline, halfWidth: spline.halfWidth + 28 } as TrackSpline,
      0.2,
      10,
    );
    const shallowMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
    });
    const shallowMesh = new THREE.Mesh(shallowGeo, shallowMat);
    shallowMesh.position.y = -0.42;
    group.add(shallowMesh);

    const foamGeo = createRoadGeometry(
      { ...spline, halfWidth: spline.halfWidth + 21.5 } as TrackSpline,
      0.08,
      3,
    );
    const foamMat = new THREE.MeshBasicMaterial({
      color: 0xf0f9ff,
      transparent: true,
      opacity: 0.56,
      depthWrite: false,
    });
    const foamMesh = new THREE.Mesh(foamGeo, foamMat);
    foamMesh.position.y = -0.37;
    group.add(foamMesh);

    group.userData.animatedWater = {
      foamMat,
      speedX: 0.018,
      speedY: 0.011,
    };

    // Sandy causeway ribbon + grassy dune shoulder underneath the coastal road
    const sandGeo = createRoadGeometry(
      { ...spline, halfWidth: spline.halfWidth + 16 } as TrackSpline,
      0.9,
      8,
    );
    const sandMat = new THREE.MeshStandardMaterial({
      map: textures.terrainSandMap,
      color: 0xf4e3b8,
      roughness: 0.92,
      polygonOffset: true,
      polygonOffsetFactor: 3,
      polygonOffsetUnits: 3,
    });
    const sandMesh = new THREE.Mesh(sandGeo, sandMat);
    sandMesh.position.y = -0.26;
    sandMesh.receiveShadow = true;
    group.add(sandMesh);
    addDetailedGrassAndShrubs(group, spline, track.theme, 1200, 110);
  } else {
    const isGrassTheme =
      track.theme === 'mountains_sowie' ||
      track.theme === 'nurburgring' ||
      track.theme === 'tatry_alpine' ||
      track.theme === 'mazury_lake' ||
      track.theme === 'bieszczady' ||
      track.theme === 'silesia_gp' ||
      track.id === 'parking_bestia_home';
    const groundTex = isGrassTheme ? textures.terrainGrassMap : textures.terrainUrbanMap;
    const groundMat = new THREE.MeshStandardMaterial({
      map: groundTex,
      bumpMap: isGrassTheme ? textures.terrainGrassBumpMap : textures.concreteBumpMap,
      bumpScale: isGrassTheme ? 0.28 : 0.16,
      vertexColors: true,
      roughness: 0.93,
      metalness: 0.03,
      polygonOffset: true,
      polygonOffsetFactor: 4,
      polygonOffsetUnits: 4,
    });
    const groundGeo = createSculptedTerrainGeometry(spline, centerX, centerZ, span, track.theme);
    const ground = new THREE.Mesh(groundGeo, groundMat);
    ground.receiveShadow = true;
    group.add(ground);
  }

  // Special case: Huge Open Asphalt Parking Lot + Residential House ("Parking pod Domem")
  const isOpenHomeParking = track.id === 'parking_bestia_home';

  if (!isOpenHomeParking) {
    // 2. Road Ribbon Mesh (with earthen/stone embankment skirts on elevated ground tracks!)
    const roadTex = track.isElevatedZelbet
      ? textures.zelbetDeckMap
      : track.eventType === 'drift'
        ? textures.parkingMap
        : textures.asphaltMap;

    const roadMat = new THREE.MeshStandardMaterial({
      map: roadTex,
      bumpMap: track.isElevatedZelbet ? textures.concreteBumpMap : textures.asphaltBumpMap,
      bumpScale: track.isElevatedZelbet ? 0.12 : 0.042,
      color: 0xffffff,
      roughness: track.isElevatedZelbet ? 0.78 : 0.78,
      metalness: 0.09,
    });
    group.userData.roadMat = roadMat;
    group.userData.baseRoadRoughness = roadMat.roughness;
    group.userData.baseRoadMetalness = roadMat.metalness;
    const skirtThickness = track.isElevatedZelbet ? 2.6 : 0;
    const roadGeo = createRoadGeometry(spline, skirtThickness, 0);
    const roadMesh = new THREE.Mesh(roadGeo, roadMat);
    roadMesh.receiveShadow = true;
    group.add(roadMesh);

    // 2a. Flat Solid Shoulder Shelf + Sloped Embankment (so curbs, rails, posts & signs sit 100% grounded!)
    if (!track.isElevatedZelbet) {
      const isDriftTrack = track.eventType === 'drift';
      const shoulderGeo = createShoulderEmbankmentGeometry(
        spline,
        isDriftTrack ? 1.8 : 18.0,
        isDriftTrack ? 2.8 : 9.5,
        isDriftTrack,
        track.theme,
      );
      const shoulderMat = new THREE.MeshStandardMaterial({
        vertexColors: true,
        roughness: isDriftTrack ? 0.9 : 0.94,
        metalness: 0.03,
        polygonOffset: true,
        polygonOffsetFactor: 2,
        polygonOffsetUnits: 2,
      });
      const shoulderMesh = new THREE.Mesh(shoulderGeo, shoulderMat);
      shoulderMesh.receiveShadow = true;
      group.add(shoulderMesh);
    }

    // 2b. Track Edge Curbs / Shoulders
    const curbGeo = createRoadCurbGeometry(spline, track.isElevatedZelbet);
    const curbMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.88,
      metalness: 0.04,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    const curbMesh = new THREE.Mesh(curbGeo, curbMat);
    curbMesh.receiveShadow = true;
    group.add(curbMesh);
  }

  // 2b2. Wet Asphalt Reflective Puddle Overlay on Designated Damp Sectors
  if (!track.isElevatedZelbet && track.eventType === 'race') {
    const wetPositions: number[] = [];
    const wetIndices: number[] = [];
    let vOff = 0;
    const wetHw = spline.halfWidth * 0.88;
    for (let i = 0; i < spline.samples.length; i++) {
      const s = spline.samples[i];
      const next = spline.samples[(i + 1) % spline.samples.length];
      if (!isWetAsphaltZone(track, s.t)) continue;
      wetPositions.push(
        s.x - s.rx * wetHw, s.y + 0.072, s.z - s.rz * wetHw,
        s.x + s.rx * wetHw, s.y + 0.072, s.z + s.rz * wetHw,
        next.x - next.rx * wetHw, next.y + 0.072, next.z - next.rz * wetHw,
        next.x + next.rx * wetHw, next.y + 0.072, next.z + next.rz * wetHw,
      );
      wetIndices.push(vOff, vOff + 1, vOff + 2, vOff + 1, vOff + 3, vOff + 2);
      vOff += 4;
    }
    if (wetIndices.length > 0) {
      const wetGeo = new THREE.BufferGeometry();
      wetGeo.setAttribute('position', new THREE.Float32BufferAttribute(wetPositions, 3));
      wetGeo.setIndex(wetIndices);
      wetGeo.computeVertexNormals();
      const wetMat = new THREE.MeshStandardMaterial({
        color: 0x0b1220,
        roughness: 0.08,
        metalness: 0.45,
        transparent: true,
        opacity: 0.50,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      });
      group.userData.wetPuddleMat = wetMat;
      group.add(new THREE.Mesh(wetGeo, wetMat));
    }
  }

  // 2c. Continuous Grounded Barriers: Steel Armco on Race Tracks, Concrete Jersey Walls on Drift Arenas
  if (!track.isElevatedZelbet && track.eventType === 'race') {
    const segCount = spline.barrierSegmentCount;
    const totalInstances = spline.barrierSegments.length;

    const railGeo = new THREE.BoxGeometry(1, 0.54, 0.28);
    const railMat = new THREE.MeshStandardMaterial({
      color: isNight ? 0x94a3b8 : 0xcbd5e1,
      roughness: 0.34,
      metalness: 0.78,
    });
    const railInst = new THREE.InstancedMesh(railGeo, railMat, totalInstances);

    const postGeo = new THREE.BoxGeometry(0.24, 1.55, 0.24);
    const postMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.65, metalness: 0.45 });
    const postInst = new THREE.InstancedMesh(postGeo, postMat, totalInstances);

    const xAxis = new THREE.Vector3();
    const yAxis = new THREE.Vector3();
    const zAxis = new THREE.Vector3();
    const upVec = new THREE.Vector3(0, 1, 0);
    const mat4 = new THREE.Matrix4();
    const quat = new THREE.Quaternion();
    const posVec = new THREE.Vector3();
    const scaleVec = new THREE.Vector3();

    for (let idx = 0; idx < totalInstances; idx++) {
      const seg = spline.barrierSegments[idx];
      xAxis.set(seg.bx - seg.ax, seg.by - seg.ay, seg.bz - seg.az);
      const exactLen = Math.max(0.5, xAxis.length());
      xAxis.normalize();
      zAxis.crossVectors(xAxis, upVec).normalize();
      if (zAxis.lengthSq() < 0.01) zAxis.set(0, 0, 1);
      yAxis.crossVectors(zAxis, xAxis).normalize();

      mat4.makeBasis(xAxis, yAxis, zAxis);
      quat.setFromRotationMatrix(mat4);
      posVec.set(
        (seg.ax + seg.bx) * 0.5,
        (seg.ay + seg.by) * 0.5 + 0.66,
        (seg.az + seg.bz) * 0.5,
      );
      scaleVec.set(exactLen + 0.34, 1, 1);
      mat4.compose(posVec, quat, scaleVec);
      railInst.setMatrixAt(idx, mat4);

      dummy.position.set(seg.ax, seg.ay + 0.28, seg.az);
      dummy.rotation.set(0, -Math.atan2(seg.tz, seg.tx), 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      postInst.setMatrixAt(idx, dummy.matrix);
    }
    railInst.computeBoundingSphere();
    postInst.computeBoundingSphere();
    group.add(railInst, postInst);

    group.userData.breakBarrierSegment = (segmentIdx: number, side: -1 | 1) => {
      const sideIdx = side > 0 ? 1 : 0;
      const instIdx = (((segmentIdx % segCount) + segCount) % segCount) * 2 + sideIdx;
      dummy.position.set(0, -400, 0);
      dummy.scale.set(0.001, 0.001, 0.001);
      dummy.updateMatrix();
      railInst.setMatrixAt(instIdx, dummy.matrix);
      postInst.setMatrixAt(instIdx, dummy.matrix);
      railInst.instanceMatrix.needsUpdate = true;
      postInst.instanceMatrix.needsUpdate = true;
    };

    // Sharp corner Apex Chevrons + Red/White Safety Tire Barriers + Distance Braking Boards!
    const chevronPts: Array<{ x: number; y: number; groundY: number; z: number; rotY: number }> = [];
    const tirePts: Array<{ x: number; y: number; z: number; rotY: number; isRed: boolean }> = [];
    const brakeBoardPts: Array<{ x: number; y: number; groundY: number; z: number; rotY: number }> = [];
    const nS = spline.samples.length;
    for (let i = 0; i < nS; i += 4) {
      const sPrev = spline.samples[i];
      const sNext = spline.samples[(i + 5) % nS];
      const dot = sPrev.tx * sNext.tx + sPrev.tz * sNext.tz;
      if (dot < 0.93) {
        const crossY = sPrev.tx * sNext.tz - sPrev.tz * sNext.tx;
        const outsideSide = crossY > 0 ? -1 : 1;
        const railPt = outsideSide < 0 ? spline.leftRail[i] : spline.rightRail[i];
        const rotY = -Math.atan2(sPrev.tz, sPrev.tx);
        chevronPts.push({
          x: railPt.x + sPrev.rx * outsideSide * 0.95,
          y: railPt.y + 1.55,
          groundY: railPt.y,
          z: railPt.z + sPrev.rz * outsideSide * 0.95,
          rotY,
        });
        tirePts.push({
          x: railPt.x - sPrev.rx * outsideSide * 0.45,
          y: railPt.y + 0.44,
          z: railPt.z - sPrev.rz * outsideSide * 0.45,
          rotY,
          isRed: (i / 4) % 2 === 0,
        });
        if (i % 12 === 0) {
          const entryIdx = (i - 10 + nS) % nS;
          const sEntry = spline.samples[entryIdx];
          const entryRail = outsideSide < 0 ? spline.leftRail[entryIdx] : spline.rightRail[entryIdx];
          brakeBoardPts.push({
            x: entryRail.x + sEntry.rx * outsideSide * 1.15,
            y: entryRail.y + 1.45,
            groundY: entryRail.y,
            z: entryRail.z + sEntry.rz * outsideSide * 1.15,
            rotY: -Math.atan2(sEntry.tz, sEntry.tx) + Math.PI / 2,
          });
        }
      }
    }

    if (chevronPts.length > 0) {
      const chevMat = new THREE.MeshStandardMaterial({
        map: textures.chevronSignMap,
        color: 0xffffff,
        emissive: 0x78350f,
        emissiveIntensity: isNight ? 0.85 : 0.25,
        roughness: 0.4,
      });
      const chevs = new THREE.InstancedMesh(new THREE.BoxGeometry(0.18, 1.35, 2.0), chevMat, chevronPts.length);
      const signPostGeo = new THREE.BoxGeometry(0.14, 1.85, 0.14);
      const signPostMat = new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.7, metalness: 0.5 });
      const chevPosts = new THREE.InstancedMesh(signPostGeo, signPostMat, chevronPts.length);
      chevronPts.forEach((pt, k) => {
        dummy.position.set(pt.x, pt.y, pt.z);
        dummy.rotation.set(0, pt.rotY, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        chevs.setMatrixAt(k, dummy.matrix);

        dummy.position.set(pt.x, pt.groundY + 0.62, pt.z);
        dummy.rotation.set(0, pt.rotY, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        chevPosts.setMatrixAt(k, dummy.matrix);
      });
      chevs.computeBoundingSphere();
      chevPosts.computeBoundingSphere();
      group.add(chevs, chevPosts);

      const tireStackGeo = createStackedTireGeometry();
      const tireStackMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.82, metalness: 0.06 });
      const tireStacks = new THREE.InstancedMesh(tireStackGeo, tireStackMat, tirePts.length);
      tirePts.forEach((pt, k) => {
        dummy.position.set(pt.x, pt.y - 0.04, pt.z);
        dummy.rotation.set(0, pt.rotY, 0);
        dummy.scale.set(1.04, 1.0, 1.04);
        dummy.updateMatrix();
        tireStacks.setMatrixAt(k, dummy.matrix);
        color.setHex(pt.isRed ? 0xb91c1c : 0xe2e8f0);
        tireStacks.setColorAt(k, color);
      });
      tireStacks.computeBoundingSphere();
      group.add(tireStacks);
    }

    if (brakeBoardPts.length > 0) {
      const boardGeo = new THREE.BoxGeometry(1.65, 1.1, 0.16);
      const boardMat = new THREE.MeshStandardMaterial({ map: textures.brakeBoardMap, color: 0xffffff, roughness: 0.45 });
      const boards = new THREE.InstancedMesh(boardGeo, boardMat, brakeBoardPts.length);
      const boardPostGeo = new THREE.BoxGeometry(0.14, 1.75, 0.14);
      const boardPostMat = new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.7, metalness: 0.5 });
      const boardPosts = new THREE.InstancedMesh(boardPostGeo, boardPostMat, brakeBoardPts.length);
      brakeBoardPts.forEach((pt, k) => {
        dummy.position.set(pt.x, pt.y, pt.z);
        dummy.rotation.set(0, pt.rotY, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        boards.setMatrixAt(k, dummy.matrix);

        dummy.position.set(pt.x, pt.groundY + 0.55, pt.z);
        dummy.rotation.set(0, pt.rotY, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        boardPosts.setMatrixAt(k, dummy.matrix);
      });
      boards.computeBoundingSphere();
      boardPosts.computeBoundingSphere();
      group.add(boards, boardPosts);
    }
  } else if (!track.isElevatedZelbet && track.eventType === 'drift' && !isOpenHomeParking) {
    // Visible grounded concrete Jersey barriers matching exact physics collision segments on drift arenas
    const isAcademy = track.theme === 'drift_academy';
    const wallHeight = isAcademy ? 0.58 : 1.08;
    const wallThick = isAcademy ? 0.42 : 0.62;
    const totalInstances = spline.barrierSegments.length;
    const wallGeo = new THREE.BoxGeometry(1, wallHeight, wallThick);
    const wallMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85, metalness: 0.08 });
    const wallInst = new THREE.InstancedMesh(wallGeo, wallMat, totalInstances);

    const xAxis = new THREE.Vector3();
    const yAxis = new THREE.Vector3();
    const zAxis = new THREE.Vector3();
    const upVec = new THREE.Vector3(0, 1, 0);
    const mat4 = new THREE.Matrix4();
    const quat = new THREE.Quaternion();
    const posVec = new THREE.Vector3();
    const scaleVec = new THREE.Vector3();

    for (let idx = 0; idx < totalInstances; idx++) {
      const seg = spline.barrierSegments[idx];
      xAxis.set(seg.bx - seg.ax, seg.by - seg.ay, seg.bz - seg.az);
      const exactLen = Math.max(0.5, xAxis.length());
      xAxis.normalize();
      zAxis.crossVectors(xAxis, upVec).normalize();
      if (zAxis.lengthSq() < 0.01) zAxis.set(0, 0, 1);
      yAxis.crossVectors(zAxis, xAxis).normalize();

      mat4.makeBasis(xAxis, yAxis, zAxis);
      quat.setFromRotationMatrix(mat4);
      posVec.set(
        (seg.ax + seg.bx) * 0.5,
        (seg.ay + seg.by) * 0.5 + wallHeight * 0.46,
        (seg.az + seg.bz) * 0.5,
      );
      scaleVec.set(exactLen + 0.34, 1, 1);
      mat4.compose(posVec, quat, scaleVec);
      wallInst.setMatrixAt(idx, mat4);

      const isAlt = seg.segIdx % 2 === 0;
      if (isAcademy) {
        color.setHex(isAlt ? 0xdc2626 : 0xf1f5f9);
      } else {
        color.setHex(isAlt ? (isNight ? 0x64748b : 0x94a3b8) : 0xd97706);
      }
      wallInst.setColorAt(idx, color);
    }
    wallInst.computeBoundingSphere();
    group.add(wallInst);
  }

  // 2d. 8-Sector Checkpoint Edge Markers on Race Tracks (clear visual gates without blocking road)
  if (track.eventType === 'race') {
    const cpPoleGeo = new THREE.CylinderGeometry(0.18, 0.22, 3.9, 8);
    const cpPoleMat = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x0284c7,
      emissiveIntensity: 0.9,
      roughness: 0.3,
    });
    const cpInst = new THREE.InstancedMesh(cpPoleGeo, cpPoleMat, 14);
    let cpIdx = 0;
    for (let sNum = 1; sNum < 8; sNum++) {
      const smp = spline.samples[Math.floor((sNum / 8) * spline.samples.length)];
      for (const side of [-1, 1]) {
        dummy.position.set(
          smp.x + smp.rx * side * (spline.halfWidth + 1.45),
          smp.y + 1.7,
          smp.z + smp.rz * side * (spline.halfWidth + 1.45),
        );
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        cpInst.setMatrixAt(cpIdx++, dummy.matrix);
      }
    }
    cpInst.computeBoundingSphere();
    group.add(cpInst);

    // Polish U-1a roadside delineator posts with red reflector tops along track shoulders
    if (!track.isElevatedZelbet) {
      const delinStep = 5;
      const delinCount = Math.ceil(spline.samples.length / delinStep) * 2;
      const dBodyGeo = new THREE.BoxGeometry(0.14, 0.92, 0.08);
      const dBodyMat = new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.55 });
      const dRefGeo = new THREE.BoxGeometry(0.15, 0.16, 0.1);
      const dRefMat = new THREE.MeshStandardMaterial({
        color: 0xef4444,
        emissive: 0xdc2626,
        emissiveIntensity: isNight ? 1.8 : 0.45,
        roughness: 0.3,
      });
      const dBodies = new THREE.InstancedMesh(dBodyGeo, dBodyMat, delinCount);
      const dRefs = new THREE.InstancedMesh(dRefGeo, dRefMat, delinCount);
      let dIdx = 0;
      for (let i = 0; i < spline.samples.length && dIdx + 1 < delinCount; i += delinStep) {
        const smp = spline.samples[i];
        for (const side of [-1, 1]) {
          const px = smp.x + smp.rx * side * (spline.halfWidth + 2.0);
          const pz = smp.z + smp.rz * side * (spline.halfWidth + 2.0);
          dummy.position.set(px, smp.y + 0.46, pz);
          dummy.rotation.set(0, -Math.atan2(smp.tz, smp.tx), 0);
          dummy.scale.set(1, 1, 1);
          dummy.updateMatrix();
          dBodies.setMatrixAt(dIdx, dummy.matrix);

          dummy.position.set(px, smp.y + 0.78, pz);
          dummy.updateMatrix();
          dRefs.setMatrixAt(dIdx++, dummy.matrix);
        }
      }
      dBodies.count = dIdx;
      dRefs.count = dIdx;
      dBodies.computeBoundingSphere();
      dRefs.computeBoundingSphere();
      group.add(dBodies, dRefs);
    }
  }

  // 3. Start/Finish Complex: Checkered Strip, Starting Lights Gantry, Pit Wall, Timing Tower & Trybuna Grandstand
  const s0 = spline.samples[0];
  const startHeading = Math.atan2(s0.tz, s0.tx);
  // (Skip wide checkered strip & gantry on open home parking lot so there is zero white glare block or inner pillar)
  if (!isOpenHomeParking) {
  const startStrip = new THREE.Mesh(
    new THREE.PlaneGeometry(3.4, spline.roadWidth * 0.92),
    new THREE.MeshStandardMaterial({
      map: textures.startLineMap,
      color: 0xffffff,
      roughness: 0.7,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    }),
  );
  startStrip.rotation.x = -Math.PI / 2;
  startStrip.rotation.z = -startHeading;
  startStrip.position.set(s0.x, s0.y + 0.095, s0.z);
  group.add(startStrip);

  const gantryGroup = new THREE.Group();
  gantryGroup.position.set(s0.x, s0.y, s0.z);
  gantryGroup.rotation.y = -startHeading;
  const pillarMat = new THREE.MeshStandardMaterial({ color: 0x1b2028, roughness: 0.4, metalness: 0.78 });
  const gantryBannerTex = createGantryBannerTexture(track.name);
  extraTextures.push(gantryBannerTex);
  const bannerMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    roughness: 0.48,
    metalness: 0.55,
  });
  const bannerFaceMat = new THREE.MeshStandardMaterial({
    map: gantryBannerTex,
    emissive: 0x451a03,
    emissiveIntensity: isNight ? 0.65 : 0.14,
    roughness: 0.36,
    metalness: 0.1,
  });
  const hw = spline.halfWidth + 3.0;
  const pL = new THREE.Mesh(new THREE.BoxGeometry(0.78, 9.8, 0.78), pillarMat);
  pL.position.set(0, 2.8, -hw);
  pL.castShadow = true;
  pL.receiveShadow = true;
  const pR = pL.clone();
  pR.position.z = hw;
  // Grounded concrete plinths under gantry pillars
  const plinthMat = new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.88 });
  const plinthL = new THREE.Mesh(new THREE.BoxGeometry(1.6, 1.35, 1.6), plinthMat);
  plinthL.position.set(0, 0.35, -hw);
  const plinthR = plinthL.clone();
  plinthR.position.z = hw;
  // Diagonal steel truss knee-braces
  const braceGeo = new THREE.BoxGeometry(0.28, 3.0, 0.28);
  const braceL = new THREE.Mesh(braceGeo, pillarMat);
  braceL.position.set(0, 5.75, -hw + 1.15);
  braceL.rotation.x = Math.PI * 0.25;
  const braceR = new THREE.Mesh(braceGeo, pillarMat);
  braceR.position.set(0, 5.75, hw - 1.15);
  braceR.rotation.x = -Math.PI * 0.25;
  // Main structural beam + front & rear crisp START/META banners
  const topBeam = new THREE.Mesh(new THREE.BoxGeometry(1.15, 1.48, hw * 2 + 1.5), bannerMat);
  topBeam.position.set(0, 7.2, 0);
  topBeam.castShadow = true;
  const bannerFront = new THREE.Mesh(new THREE.PlaneGeometry(hw * 2 + 0.9, 1.42), bannerFaceMat);
  bannerFront.position.set(-0.6, 7.2, 0);
  bannerFront.rotation.y = -Math.PI / 2;
  const bannerBack = new THREE.Mesh(new THREE.PlaneGeometry(hw * 2 + 0.9, 1.42), bannerFaceMat);
  bannerBack.position.set(0.6, 7.2, 0);
  bannerBack.rotation.y = Math.PI / 2;
  gantryGroup.add(pL, pR, plinthL, plinthR, braceL, braceR, topBeam, bannerFront, bannerBack);

  // 5 Red/Amber Start Lights on Gantry
  const lightBoxMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.5 });
  const lightGlowMat = new THREE.MeshStandardMaterial({
    color: 0xef4444,
    emissive: 0xdc2626,
    emissiveIntensity: 1.6,
  });
  for (let l = -2; l <= 2; l++) {
    const housing = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.45, 0.45), lightBoxMat);
    housing.position.set(-0.65, 6.2, l * 1.1);
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.14, 8, 8), lightGlowMat);
    bulb.position.set(-0.82, 6.2, l * 1.1);
    gantryGroup.add(housing, bulb);
  }

  // Spectator Grandstand ("Trybuna"), Pit Wall & Race Control Timing Tower on Race Tracks
  if (track.eventType === 'race') {
    const standMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.8 });
    const stepMat = new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.75 });
    const roofStandMat = new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.4, metalness: 0.3 });
    const towerGlassMat = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      emissive: 0x38bdf8,
      emissiveIntensity: isNight ? 0.65 : 0.15,
      metalness: 0.75,
      roughness: 0.15,
    });

    const standBase = new THREE.Mesh(new THREE.BoxGeometry(30, 7.4, 6.8), standMat);
    standBase.position.set(10, 0.0, -(spline.halfWidth + 9.2));
    standBase.castShadow = true;
    standBase.receiveShadow = true;
    const standTier = new THREE.Mesh(new THREE.BoxGeometry(29, 1.5, 4.4), stepMat);
    standTier.position.set(10, 4.45, -(spline.halfWidth + 9.6));
    standTier.castShadow = true;
    standTier.receiveShadow = true;
    const standRoof = new THREE.Mesh(new THREE.BoxGeometry(31.5, 0.38, 8.6), roofStandMat);
    standRoof.position.set(10, 7.0, -(spline.halfWidth + 9.0));
    standRoof.castShadow = true;
    const standFasciaTex = createFasciaSignTexture('TRYBUNA GŁÓWNA', 'ETERNITE RACING POLSKA', '#0f172a', '#f8fafc', '#f59e0b');
    extraTextures.push(standFasciaTex);
    const standFascia = new THREE.Mesh(
      new THREE.PlaneGeometry(31.0, 1.1),
      new THREE.MeshStandardMaterial({ map: standFasciaTex, roughness: 0.4 }),
    );
    standFascia.position.set(10, 6.75, -(spline.halfWidth + 4.66));
    gantryGroup.add(standFascia);
    // Steel canopy support ribs along grandstand front
    for (let rib = 0; rib < 6; rib++) {
      const rx = -4.0 + rib * 5.6;
      const ribPost = new THREE.Mesh(new THREE.BoxGeometry(0.24, 3.2, 0.24), pillarMat);
      ribPost.position.set(rx, 5.4, -(spline.halfWidth + 5.1));
      gantryGroup.add(ribPost);
    }
    const standPillarL = new THREE.Mesh(new THREE.BoxGeometry(0.45, 7.0, 0.45), pillarMat);
    standPillarL.position.set(-4.6, 3.5, -(spline.halfWidth + 13.0));
    standPillarL.castShadow = true;
    const standPillarR = standPillarL.clone();
    standPillarR.position.x = 24.6;

    // Race Control Timing Tower clearly separated from pit garages (deep foundation plinth)
    const rcCore = new THREE.Mesh(new THREE.BoxGeometry(5.5, 16.5, 5.5), standMat);
    rcCore.position.set(-10, 4.45, spline.halfWidth + 7.6);
    rcCore.castShadow = true;
    rcCore.receiveShadow = true;
    const rcGlass = new THREE.Mesh(new THREE.BoxGeometry(6.4, 2.8, 6.4), towerGlassMat);
    rcGlass.position.set(-10, 12.2, spline.halfWidth + 7.6);
    rcGlass.castShadow = true;
    const rcRoof = new THREE.Mesh(new THREE.BoxGeometry(6.8, 0.5, 6.8), roofStandMat);
    rcRoof.position.set(-10, 13.8, spline.halfWidth + 7.6);
    rcRoof.castShadow = true;
    const timingTex = createFasciaSignTexture('LIVE TIMING', 'P1 • P2 • P3 • RACE CONTROL', '#090f1d', '#38bdf8', '#f59e0b');
    extraTextures.push(timingTex);
    const rcDisplayMat = new THREE.MeshStandardMaterial({
      map: timingTex,
      emissive: 0x0c4a6e,
      emissiveIntensity: isNight ? 0.85 : 0.25,
      roughness: 0.3,
    });
    // Approaching-side display facing the starting grid cars directly
    const rcDisplayFront = new THREE.Mesh(new THREE.PlaneGeometry(5.0, 1.35), rcDisplayMat);
    rcDisplayFront.position.set(-12.78, 9.5, spline.halfWidth + 7.6);
    rcDisplayFront.rotation.y = -Math.PI / 2;
    // Track-side display facing across the start/finish straight
    const rcDisplayTrack = new THREE.Mesh(new THREE.PlaneGeometry(5.0, 1.35), rcDisplayMat);
    rcDisplayTrack.position.set(-10, 9.5, spline.halfWidth + 4.82);
    rcDisplayTrack.rotation.y = Math.PI;
    // Architectural horizontal amber/dark trim ribs so the tower doesn't look like a blank block
    const rcTrimMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.65, metalness: 0.35 });
    for (const ty of [3.2, 6.2, 10.6]) {
      const band = new THREE.Mesh(new THREE.BoxGeometry(5.78, 0.28, 5.78), rcTrimMat);
      band.position.set(-10, ty, spline.halfWidth + 7.6);
      gantryGroup.add(band);
    }
    const rcStripe = new THREE.Mesh(new THREE.BoxGeometry(5.82, 0.22, 5.82), roofStandMat);
    rcStripe.position.set(-10, 8.2, spline.halfWidth + 7.6);
    const rcWinStrip = new THREE.Mesh(
      new THREE.BoxGeometry(0.14, 1.6, 4.2),
      towerGlassMat,
    );
    rcWinStrip.position.set(-12.76, 4.8, spline.halfWidth + 7.6);
    gantryGroup.add(rcDisplayFront, rcDisplayTrack, rcStripe, rcWinStrip);

    // Concrete Pit Wall Divider (grounded plinth, clear of guardrail & grandstand)
    const pitWall = new THREE.Mesh(new THREE.BoxGeometry(38, 3.2, 0.6), standMat);
    pitWall.position.set(6, -0.6, -(spline.halfWidth + 4.3));
    pitWall.castShadow = true;
    pitWall.receiveShadow = true;

    // Motorsport Pit Garage Boxes (shifted clear of Race Control Tower at x=-10!)
    const garageDoorMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.55, metalness: 0.45 });
    const garageGlowMat = new THREE.MeshStandardMaterial({
      color: 0xfef3c7,
      emissive: 0xf59e0b,
      emissiveIntensity: isNight ? 0.85 : 0.2,
      roughness: 0.4,
    });
    const whiteFlagMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.6, side: THREE.DoubleSide });
    const redFlagMat = new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.6, side: THREE.DoubleSide });
    for (let g = 0; g < 3; g++) {
      const gx = 2 + g * 12;
      const box = new THREE.Mesh(new THREE.BoxGeometry(10, 7.6, 6.2), standMat);
      box.position.set(gx, 0.4, spline.halfWidth + 11.2);
      box.castShadow = true;
      box.receiveShadow = true;
      const shutter = new THREE.Mesh(new THREE.BoxGeometry(7.2, 2.9, 0.16), garageDoorMat);
      shutter.position.set(gx, 1.45, spline.halfWidth + 8.05);
      const lintelLight = new THREE.Mesh(new THREE.BoxGeometry(6.8, 0.16, 0.24), garageGlowMat);
      lintelLight.position.set(gx, 3.05, spline.halfWidth + 8.0);
      const stripe = new THREE.Mesh(new THREE.BoxGeometry(10.2, 0.42, 6.4), roofStandMat);
      stripe.position.set(gx, 4.35, spline.halfWidth + 11.2);
      const boxTex = createFasciaSignTexture(`BOX 0${g + 1}`, 'PIT LANE', '#0f172a', '#f8fafc', '#f59e0b');
      extraTextures.push(boxTex);
      const boxSign = new THREE.Mesh(
        new THREE.PlaneGeometry(4.4, 0.85),
        new THREE.MeshStandardMaterial({ map: boxTex, roughness: 0.4 }),
      );
      boxSign.position.set(gx, 3.65, spline.halfWidth + 8.02);
      boxSign.rotation.y = Math.PI;
      gantryGroup.add(box, shutter, lintelLight, stripe, boxSign);
    }
    // Flagpoles strictly outside the grandstand footprint (x: -5..25)
    for (const fx of [-20, -13, 30, 36]) {
      const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 8.2, 6), pillarMat);
      mast.position.set(fx, 4.1, -(spline.halfWidth + 6.2));
      const fWhite = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.55, 0.05), whiteFlagMat);
      fWhite.position.set(fx + 0.9, 7.8, -(spline.halfWidth + 6.2));
      const fRed = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.55, 0.05), redFlagMat);
      fRed.position.set(fx + 0.9, 7.25, -(spline.halfWidth + 6.2));
      gantryGroup.add(mast, fWhite, fRed);
    }

    // Seated Colorful Spectators on Grandstand Tiers (InstancedMesh)
    const specGeo = new THREE.BoxGeometry(0.65, 0.95, 0.55);
    const specMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.78 });
    const spectators = new THREE.InstancedMesh(specGeo, specMat, 36);
    const specPalette = [0xef4444, 0xf8fafc, 0xf59e0b, 0x3b82f6, 0x22c55e, 0xe2e8f0, 0x0ea5e9];
    for (let sp = 0; sp < 36; sp++) {
      const row = sp % 2;
      const col = Math.floor(sp / 2);
      dummy.position.set(
        -3.5 + col * 1.55,
        row === 0 ? 4.75 : 5.75,
        -(spline.halfWidth + (row === 0 ? 6.9 : 8.8)),
      );
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 0.9 + (sp % 3) * 0.12, 1);
      dummy.updateMatrix();
      spectators.setMatrixAt(sp, dummy.matrix);
      color.setHex(specPalette[(sp * 3) % specPalette.length]);
      spectators.setColorAt(sp, color);
    }
    spectators.computeBoundingSphere();
    gantryGroup.add(spectators);

    // Trackside Crisp Textured Motorsport Advertising Boards along Pit Wall
    const adSpecs: Array<[string, string, string, string, string]> = [
      ['ŻELBET', 'MOTORSPORT POLSKA', '#0f172a', '#f8fafc', '#f59e0b'],
      ['ETERNITE OIL', 'RACING SYNTHETIC 10W-60', '#7f1d1d', '#fef2f2', '#f59e0b'],
      ['PRO-GRIP', 'OPONY WYŚCIGOWE', '#f8fafc', '#0f172a', '#dc2626'],
      ['DRIFT POLSKA', 'SEZON 2026', '#1e293b', '#f8fafc', '#38bdf8'],
    ];
    for (let a = 0; a < adSpecs.length; a++) {
      const [title, sub, bg, fg, acc] = adSpecs[a];
      const adTex = createSponsorAdTexture(title, sub, bg, fg, acc);
      extraTextures.push(adTex);
      const ad = new THREE.Mesh(
        new THREE.BoxGeometry(8.8, 0.96, 0.14),
        new THREE.MeshStandardMaterial({ map: adTex, roughness: 0.42 }),
      );
      ad.position.set(-7.5 + a * 9.2, 0.56, -(spline.halfWidth + 3.92));
      gantryGroup.add(ad);
    }

    gantryGroup.add(standBase, standTier, standRoof, standPillarL, standPillarR, rcCore, rcGlass, rcRoof, pitWall);
  }
  group.add(gantryGroup);
  }

  // 4. Theme-Specific Scenery & Landmarks!
  if (track.isElevatedZelbet) {
    // Żelbet Sky: Support towers + underside steel truss ribs + amber edge beacons + detailed tower cranes + Wielka Płyta city!
    const blockMat = new THREE.MeshStandardMaterial({
      map: textures.concreteWallMap,
      color: 0xffffff,
      roughness: 0.85,
      metalness: 0.05,
    });

    const supportIndices: number[] = [];
    for (let i = 0; i < spline.samples.length; i += 8) supportIndices.push(i);
    const towerGeo = new THREE.BoxGeometry(spline.roadWidth * 0.92, 1, 16);
    const towers = new THREE.InstancedMesh(towerGeo, blockMat, supportIndices.length);
    supportIndices.forEach((idx, k) => {
      const s = spline.samples[idx];
      const h = Math.max(10, s.y - 2.4);
      dummy.position.set(s.x, h * 0.5, s.z);
      dummy.rotation.set(0, -Math.atan2(s.tz, s.tx) + Math.PI / 2, 0);
      dummy.scale.set(1, h, 1);
      dummy.updateMatrix();
      towers.setMatrixAt(k, dummy.matrix);
    });
    towers.computeBoundingSphere();
    group.add(towers);

    // Amber edge warning beacons along Żelbet deck
    const beaconGeo = new THREE.BoxGeometry(0.32, 0.95, 0.32);
    const beaconMat = new THREE.MeshStandardMaterial({
      color: 0xf59e0b,
      emissive: 0xd97706,
      emissiveIntensity: 1.4,
    });
    const step = 6;
    const beaconCount = Math.ceil(spline.samples.length / step) * 2;
    const beacons = new THREE.InstancedMesh(beaconGeo, beaconMat, beaconCount);
    let bIdx = 0;
    for (let i = 0; i < spline.samples.length && bIdx + 1 < beaconCount; i += step) {
      const s = spline.samples[i];
      for (const side of [-1, 1]) {
        dummy.position.set(
          s.x + s.rx * side * (spline.halfWidth + 0.9),
          s.y + 0.48,
          s.z + s.rz * side * (spline.halfWidth + 0.9),
        );
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        beacons.setMatrixAt(bIdx++, dummy.matrix);
      }
    }
    beacons.count = bIdx;
    beacons.computeBoundingSphere();
    group.add(beacons);

    // City Wielka Płyta apartment towers below + rooftop HVAC boxes (strict track & block exclusion)
    const cityCount = 104;
    const cityGeo = new THREE.BoxGeometry(24, 1, 18);
    const cityBlocks = new THREE.InstancedMesh(cityGeo, blockMat, cityCount);
    const hvacGeo = new THREE.BoxGeometry(6, 2.8, 5);
    const hvacMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.7 });
    const hvacs = new THREE.InstancedMesh(hvacGeo, hvacMat, cityCount);
    const placedCity: Array<{ x: number; z: number; r: number }> = [];
    let cityPlaced = 0;
    const minTrackDistSq = (spline.halfWidth + 28) * (spline.halfWidth + 28);
    for (let i = 0; i < cityCount * 5 && cityPlaced < cityCount; i++) {
      const angle = (i / cityCount) * Math.PI * 2 + (i % 5) * 0.17;
      const rad = span * 0.28 + ((i * 73) % 340);
      const bx = centerX + Math.cos(angle) * rad;
      const bz = centerZ + Math.sin(angle) * rad;
      let blocked = false;
      for (let j = 0; j < spline.samples.length; j += 3) {
        const sj = spline.samples[j];
        if ((bx - sj.x) ** 2 + (bz - sj.z) ** 2 < minTrackDistSq) {
          blocked = true;
          break;
        }
      }
      if (!blocked) {
        for (const pc of placedCity) {
          if ((bx - pc.x) ** 2 + (bz - pc.z) ** 2 < (pc.r + 18) ** 2) {
            blocked = true;
            break;
          }
        }
      }
      if (blocked) continue;
      placedCity.push({ x: bx, z: bz, r: 17 });
      const bh = 22 + ((i * 37) % 38);
      dummy.position.set(bx, bh * 0.5 - 1.4, bz);
      dummy.rotation.set(0, (i % 4) * (Math.PI / 2), 0);
      dummy.scale.set(0.85 + (i % 3) * 0.25, bh, 0.85 + (i % 2) * 0.3);
      dummy.updateMatrix();
      cityBlocks.setMatrixAt(cityPlaced, dummy.matrix);
      color.setHSL(0.08, 0.08, 0.46 + (i % 5) * 0.07);
      cityBlocks.setColorAt(cityPlaced, color);

      dummy.position.set(bx, bh - 0.1, bz);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      hvacs.setMatrixAt(cityPlaced, dummy.matrix);
      cityPlaced++;
    }
    cityBlocks.count = cityPlaced;
    hvacs.count = cityPlaced;
    cityBlocks.computeBoundingSphere();
    hvacs.computeBoundingSphere();
    group.add(cityBlocks, hvacs);

    // 7 Composite Yellow Tower Cranes (Żurawie Budowlane) strictly clear of elevated road deck
    const craneMat = new THREE.MeshStandardMaterial({ color: 0xeab308, roughness: 0.45, metalness: 0.5 });
    const cwMat = new THREE.MeshStandardMaterial({ color: 0x3f3f46, roughness: 0.7 });
    const redBeaconMat = new THREE.MeshBasicMaterial({ color: 0xef4444 });
    const craneClearSq = (spline.halfWidth + 36) * (spline.halfWidth + 36);
    for (let c = 0; c < 7; c++) {
      const ang = (c / 7) * Math.PI * 2 + 0.4;
      let rad = span * 0.36;
      let cx = centerX + Math.cos(ang) * rad;
      let cz = centerZ + Math.sin(ang) * rad;
      for (let push = 0; push < 12; push++) {
        let tooClose = false;
        for (let j = 0; j < spline.samples.length; j += 3) {
          const sj = spline.samples[j];
          if ((cx - sj.x) ** 2 + (cz - sj.z) ** 2 < craneClearSq) {
            tooClose = true;
            break;
          }
        }
        if (!tooClose) break;
        rad += 18;
        cx = centerX + Math.cos(ang) * rad;
        cz = centerZ + Math.sin(ang) * rad;
      }
      const craneGrp = new THREE.Group();
      craneGrp.position.set(cx, 0, cz);
      craneGrp.rotation.y = ang;
      const mast = new THREE.Mesh(new THREE.BoxGeometry(2.6, 84, 2.6), craneMat);
      mast.position.set(0, 41, 0);
      const jib = new THREE.Mesh(new THREE.BoxGeometry(52, 2.2, 2.2), craneMat);
      jib.position.set(12, 82, 0);
      const counterweight = new THREE.Mesh(new THREE.BoxGeometry(7, 3.6, 3.6), cwMat);
      counterweight.position.set(-12, 81.5, 0);
      const peak = new THREE.Mesh(new THREE.ConeGeometry(2.4, 8, 4), craneMat);
      peak.position.set(0, 87, 0);
      const aviLight = new THREE.Mesh(new THREE.SphereGeometry(0.95, 8, 8), redBeaconMat);
      aviLight.position.set(0, 91.5, 0);
      craneGrp.add(mast, jib, counterweight, peak, aviLight);
      group.add(craneGrp);
    }

    // Dramatic low golden haze / cloud deck between the Wielka Płyta towers
    const hazeDeck = new THREE.Mesh(
      new THREE.PlaneGeometry(span * 2.2, span * 2.2),
      new THREE.MeshBasicMaterial({
        color: 0xf59e0b,
        transparent: true,
        opacity: 0.14,
        depthWrite: false,
      }),
    );
    hazeDeck.rotation.x = -Math.PI / 2;
    hazeDeck.position.set(centerX, 16, centerZ);
    group.add(hazeDeck);
  } else if (
    track.theme === 'mountains_sowie' ||
    track.theme === 'nurburgring' ||
    track.theme === 'tatry_alpine' ||
    track.theme === 'mazury_lake' ||
    track.theme === 'bieszczady'
  ) {
    const isTatry = track.theme === 'tatry_alpine';
    const isBieszczady = track.theme === 'bieszczady';
    const isMazury = track.theme === 'mazury_lake';
    const mountainFootprints: Array<{ x: number; z: number; r: number }> = [
      { x: s0.x, z: s0.z, r: 32 },
    ];
    let mazuryLake: { x: number; z: number; r: number } | undefined;
    if (isMazury) {
      const lakeX = centerX - 18;
      const lakeZ = centerZ + 8;
      let minRoadDist = Infinity;
      for (let j = 0; j < spline.samples.length; j += 2) {
        const sj = spline.samples[j];
        const d = Math.hypot(lakeX - sj.x, lakeZ - sj.z);
        if (d < minRoadDist) minRoadDist = d;
      }
      const lakeR = Math.max(42, Math.min(86, minRoadDist - spline.halfWidth - 18));
      mazuryLake = { x: lakeX, z: lakeZ, r: lakeR + 9 };
      mountainFootprints.push({ x: lakeX, z: lakeZ, r: lakeR + 12 });
    }
    const fitsMountain = (px: number, pz: number, r: number): boolean => {
      for (let j = 0; j < spline.samples.length; j += 4) {
        const sj = spline.samples[j];
        if ((px - sj.x) ** 2 + (pz - sj.z) ** 2 < (spline.halfWidth + Math.max(8, r)) ** 2) {
          return false;
        }
      }
      for (const fp of mountainFootprints) {
        if ((px - fp.x) ** 2 + (pz - fp.z) ** 2 < (fp.r + r) ** 2) {
          return false;
        }
      }
      return true;
    };

    // Detailed mixed forests: 3-tier conifers + broadleaf deciduous clusters!
    if (isBieszczady) {
      addRoadsideTrees(group, spline, track.theme, 420, 14, 0.05, 0.14, 0.26, 0.56);
    } else if (isMazury) {
      addRoadsideTrees(group, spline, track.theme, 440, 14, 0.27, 0.09, 0.21, 0.48, mazuryLake);
    } else if (isTatry) {
      addRoadsideTrees(group, spline, track.theme, 400, 14, 0.34, 0.05, 0.17, 0.15);
    } else {
      addRoadsideTrees(group, spline, track.theme, 420, 14, 0.28, 0.08, 0.19, 0.36);
    }

    // Lush 3D grass tufts & leafy shrubs along roadsides, meadows & slopes!
    addDetailedGrassAndShrubs(
      group,
      spline,
      track.theme,
      isMazury || isBieszczady ? 2200 : 1850,
      180,
      undefined,
      mazuryLake,
    );

    // Granite Rock Outcrops / Alpine Boulders grounded strictly to terrain height
    const rockCount = 62;
    const rockGeo = new THREE.DodecahedronGeometry(1.0, 1);
    const rockMat = new THREE.MeshStandardMaterial({ color: isTatry ? 0x64748b : 0x5f5a52, roughness: 0.94 });
    const rocks = new THREE.InstancedMesh(rockGeo, rockMat, rockCount);
    let rPlaced = 0;
    for (let i = 0; i < rockCount * 3 && rPlaced < rockCount; i++) {
      const s = spline.samples[(i * 9) % spline.samples.length];
      const side = i % 2 === 0 ? 1 : -1;
      const offset = spline.halfWidth + 10 + ((i * 11) % 34);
      const rx = s.x + s.rx * side * offset;
      const rz = s.z + s.rz * side * offset;
      const scXZ = 2.0 + (i % 4) * 1.3;
      if (!fitsMountain(rx, rz, scXZ + 2.5)) continue;
      mountainFootprints.push({ x: rx, z: rz, r: scXZ + 1.5 });
      const scY = 1.4 + (i % 3) * 1.1;
      const ry = sampleTerrainY(spline, rx, rz, track.theme);
      dummy.position.set(rx, ry + scY * 0.2 - 0.35, rz);
      dummy.rotation.set(i * 0.3, i * 0.8, 0);
      dummy.scale.set(scXZ, scY, scXZ * 0.8);
      dummy.updateMatrix();
      rocks.setMatrixAt(rPlaced++, dummy.matrix);
    }
    rocks.count = rPlaced;
    rocks.castShadow = true;
    rocks.receiveShadow = true;
    rocks.computeBoundingSphere();
    group.add(rocks);

    // Mazury scenic animated lake with ripple bump map, shallow turquoise shelf, shoreline foam, reeds & sailboats!
    if (isMazury && mazuryLake) {
      const lakeX = mazuryLake.x;
      const lakeZ = mazuryLake.z;
      const lakeR = mazuryLake.r - 9;
      const lakeMap = textures.waterMap.clone();
      lakeMap.wrapS = THREE.RepeatWrapping;
      lakeMap.wrapT = THREE.RepeatWrapping;
      lakeMap.repeat.set(5, 5);
      lakeMap.needsUpdate = true;
      const lakeBump = textures.waterBumpMap.clone();
      lakeBump.wrapS = THREE.RepeatWrapping;
      lakeBump.wrapT = THREE.RepeatWrapping;
      lakeBump.repeat.set(7, 7);
      lakeBump.needsUpdate = true;

      // Sandy lakebed rim + shallow turquoise water ring + animated deep center
      const shoreSand = new THREE.Mesh(
        new THREE.CircleGeometry(lakeR + 8.5, 48),
        new THREE.MeshStandardMaterial({ map: textures.terrainSandMap, color: 0xdec899, roughness: 0.94 }),
      );
      shoreSand.rotation.x = -Math.PI / 2;
      shoreSand.position.set(lakeX, -0.34, lakeZ);
      group.add(shoreSand);

      const shallowRing = new THREE.Mesh(
        new THREE.CircleGeometry(lakeR + 3.5, 48),
        new THREE.MeshBasicMaterial({ color: 0x22d3ee, transparent: true, opacity: 0.36, depthWrite: false }),
      );
      shallowRing.rotation.x = -Math.PI / 2;
      shallowRing.position.set(lakeX, -0.24, lakeZ);
      group.add(shallowRing);

      const lakeFoamMat = new THREE.MeshBasicMaterial({
        color: 0xf0f9ff,
        transparent: true,
        opacity: 0.56,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const lakeFoamRing = new THREE.Mesh(new THREE.RingGeometry(lakeR - 0.5, lakeR + 3.8, 56), lakeFoamMat);
      lakeFoamRing.rotation.x = -Math.PI / 2;
      lakeFoamRing.position.set(lakeX, -0.14, lakeZ);
      group.add(lakeFoamRing);

      const lakeMat = createStylizedWaterShaderMaterial({
        deepColor: 0x0e4d6c,
        shallowColor: 0x229db8,
        skyColor: 0x9cd6f7,
        sunColor: 0xfff5d4,
        sunDir,
        fogColor: fogColorHex,
        fogNear: 130,
        fogFar: 490,
        waveScale: 1.45,
        waveSpeed: 0.85,
      });
      extraMaterials.push(lakeMat);
      shaderTimeUniforms.push(lakeMat.uniforms.uTime);
      const lakeDisc = new THREE.Mesh(new THREE.CircleGeometry(lakeR, 48), lakeMat);
      lakeDisc.rotation.x = -Math.PI / 2;
      lakeDisc.position.set(lakeX, -0.16, lakeZ);
      group.add(lakeDisc);

      // Lakeside reeds / cattails around the shore (strictly clear of the road!)
      const reedCount = 180;
      const reedGeo = new THREE.CylinderGeometry(0.06, 0.12, 2.3, 5);
      const reedMat = new THREE.MeshStandardMaterial({ color: 0x4d7c0f, roughness: 0.9 });
      const reeds = new THREE.InstancedMesh(reedGeo, reedMat, reedCount);
      let reedPlaced = 0;
      for (let r = 0; r < reedCount; r++) {
        const ang = (r / reedCount) * Math.PI * 2 + Math.sin(r * 3.1) * 0.08;
        const rr = lakeR + 0.8 + (r % 5) * 1.1;
        const rx = lakeX + Math.cos(ang) * rr;
        const rz = lakeZ + Math.sin(ang) * rr;
        let nearRoad = false;
        for (let j = 0; j < spline.samples.length; j += 3) {
          const sj = spline.samples[j];
          if ((rx - sj.x) ** 2 + (rz - sj.z) ** 2 < (spline.halfWidth + 9) ** 2) {
            nearRoad = true;
            break;
          }
        }
        if (nearRoad) continue;
        dummy.position.set(rx, 0.6 + (r % 3) * 0.16, rz);
        dummy.rotation.set((r % 3 - 1) * 0.12, r * 0.9, (r % 2 - 0.5) * 0.12);
        dummy.scale.set(1, 0.78 + (r % 4) * 0.15, 1);
        dummy.updateMatrix();
        reeds.setMatrixAt(reedPlaced++, dummy.matrix);
      }
      reeds.count = reedPlaced;
      reeds.computeBoundingSphere();
      if (reedPlaced > 0) group.add(reeds);

      const dockMat = new THREE.MeshStandardMaterial({ color: 0x7c5c3e, roughness: 0.88 });
      const dockX = lakeX + lakeR - 6;
      const dockZ = lakeZ;
      const dock = new THREE.Mesh(new THREE.BoxGeometry(18, 0.55, 4.4), dockMat);
      dock.position.set(dockX, 0.42, dockZ);
      group.add(dock);
      for (let px = -6; px <= 6; px += 6) {
        for (const pz of [-1.7, 1.7]) {
          const piling = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.26, 2.4, 6), dockMat);
          piling.position.set(dockX + px, -0.35, dockZ + pz);
          group.add(piling);
        }
      }

      const boatHull = new THREE.InstancedMesh(
        new THREE.BoxGeometry(6.8, 1.35, 2.4),
        new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.35 }),
        5,
      );
      const boatSail = new THREE.InstancedMesh(
        new THREE.ConeGeometry(2.4, 8.6, 3),
        new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.48 }),
        5,
      );
      for (let b = 0; b < 5; b++) {
        const ang = (b / 5) * Math.PI * 2 + 0.35;
        const rr = Math.max(12, lakeR * (0.34 + (b % 3) * 0.15));
        const bx = lakeX + Math.cos(ang) * rr;
        const bz = lakeZ + Math.sin(ang) * rr;
        dummy.position.set(bx, 0.5, bz);
        dummy.rotation.set(0, ang + 0.8, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        boatHull.setMatrixAt(b, dummy.matrix);
        dummy.position.set(bx, 5.2, bz);
        dummy.updateMatrix();
        boatSail.setMatrixAt(b, dummy.matrix);
      }
      boatHull.computeBoundingSphere();
      boatSail.computeBoundingSphere();
      group.add(boatHull, boatSail);

      group.userData.animatedWater = {
        map: lakeMap,
        bumpMap: lakeBump,
        foamMat: lakeFoamMat,
        speedX: 0.015,
        speedY: 0.009,
      };
    }

    // Alpine Wooden Mountain Chalets ("Schronisko") grounded with deep stone foundations & glowing windows
    if (isTatry || isBieszczady || track.theme === 'mountains_sowie') {
      const woodMat = new THREE.MeshStandardMaterial({ color: 0x78350f, roughness: 0.85 });
      const plinthMat = new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.92 });
      const chaletRoofMat = new THREE.MeshStandardMaterial({ color: isTatry ? 0xe2e8f0 : 0x334155, roughness: 0.7 });
      const winGlowMat = new THREE.MeshBasicMaterial({ color: 0xfde047 });
      for (let c = 0; c < 4; c++) {
        const s = spline.samples[Math.floor(((c + 0.5) / 4) * spline.samples.length)];
        const side = c % 2 === 0 ? 1 : -1;
        const cx = s.x + s.rx * side * (spline.halfWidth + 28);
        const cz = s.z + s.rz * side * (spline.halfWidth + 28);
        if (!fitsMountain(cx, cz, 11)) continue;
        mountainFootprints.push({ x: cx, z: cz, r: 11 });
        const cy = sampleTerrainY(spline, cx, cz, track.theme);
        const chalet = new THREE.Group();
        chalet.position.set(cx, cy, cz);
        chalet.rotation.y = -Math.atan2(s.tz, s.tx);
        const plinth = new THREE.Mesh(new THREE.BoxGeometry(11.6, 5.2, 8.1), plinthMat);
        plinth.position.y = -2.2;
        plinth.receiveShadow = true;
        const walls = new THREE.Mesh(new THREE.BoxGeometry(11, 5.2, 7.5), woodMat);
        walls.position.y = 2.6;
        walls.castShadow = true;
        walls.receiveShadow = true;
        const roof = new THREE.Mesh(new THREE.ConeGeometry(7.8, 4.4, 4), chaletRoofMat);
        roof.rotation.y = Math.PI / 4;
        roof.position.y = 7.4;
        roof.castShadow = true;
        const winA = new THREE.Mesh(new THREE.BoxGeometry(1.5, 1.3, 0.14), winGlowMat);
        winA.position.set(-2.5, 2.8, 3.78);
        const winB = winA.clone();
        winB.position.x = 2.5;
        const winC = winA.clone();
        winC.position.set(-2.5, 2.8, -3.78);
        const winD = winA.clone();
        winD.position.set(2.5, 2.8, -3.78);
        chalet.add(plinth, walls, roof, winA, winB, winC, winD);
        group.add(chalet);
      }
    }

    // Distant Mountain Peaks Ring (snow-capped in Tatry!)
    const peakCount = 26;
    const peakGeo = new THREE.ConeGeometry(88, isTatry ? 155 : 98, 6);
    const peakMat = new THREE.MeshStandardMaterial({
      color: isTatry ? 0x475569 : 0x2d4637,
      roughness: 0.94,
    });
    const peaks = new THREE.InstancedMesh(peakGeo, peakMat, peakCount);
    let snowCaps: THREE.InstancedMesh | null = null;
    if (isTatry) {
      snowCaps = new THREE.InstancedMesh(
        new THREE.ConeGeometry(34, 54, 6),
        new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.8 }),
        peakCount,
      );
    }
    let peaksPlaced = 0;
    for (let p = 0; p < peakCount; p++) {
      const ang = (p / peakCount) * Math.PI * 2;
      let dist = span * 0.72 + (p % 3) * 65;
      let px = centerX + Math.cos(ang) * dist;
      let pz = centerZ + Math.sin(ang) * dist;
      // Ensure distant mountain peaks never encroach on crescent-shaped or outer road segments
      for (let attempt = 0; attempt < 5; attempt++) {
        let tooClose = false;
        for (let j = 0; j < spline.samples.length; j += 4) {
          const sj = spline.samples[j];
          if ((px - sj.x) ** 2 + (pz - sj.z) ** 2 < (spline.halfWidth + 135) ** 2) {
            tooClose = true;
            break;
          }
        }
        if (!tooClose) break;
        dist += 75;
        px = centerX + Math.cos(ang) * dist;
        pz = centerZ + Math.sin(ang) * dist;
      }
      const pScale = 0.85 + (p % 4) * 0.28;
      const peakH = isTatry ? 155 : 98;
      dummy.position.set(px, (peakH * 0.36) * pScale - 18, pz);
      dummy.rotation.set(0, p * 0.9, 0);
      dummy.scale.set(pScale, pScale, pScale);
      dummy.updateMatrix();
      peaks.setMatrixAt(peaksPlaced, dummy.matrix);
      if (snowCaps) {
        dummy.position.set(px, (peakH * 0.66) * pScale - 16, pz);
        dummy.updateMatrix();
        snowCaps.setMatrixAt(peaksPlaced, dummy.matrix);
      }
      peaksPlaced++;
    }
    peaks.count = peaksPlaced;
    peaks.computeBoundingSphere();
    group.add(peaks);
    if (snowCaps) {
      snowCaps.count = peaksPlaced;
      snowCaps.computeBoundingSphere();
      group.add(snowCaps);
    }
  } else if (track.theme === 'coastal_hel') {
    // Wind turbines + red/white Baltic lighthouse + sailboats on sea + coastal pines + harbor pier
    const poleMat = new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.45 });
    const pineB1Geo = new THREE.ConeGeometry(2.5, 4.4, 7);
    const pineB2Geo = new THREE.ConeGeometry(1.8, 4.0, 7);
    const pineB3Geo = new THREE.ConeGeometry(1.2, 3.2, 7);
    const pineTrunkGeo = new THREE.CylinderGeometry(0.24, 0.38, 3.0, 6);
    const pineMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95, metalness: 0.0 });
    applyWindSwayToMaterial(pineMat, windTimeUniform, 0.2, 1.45, 'hel-pine-sway');
    const pineTrunkMat = new THREE.MeshStandardMaterial({ color: 0x5c3d28, roughness: 0.94 });
    const pines1 = new THREE.InstancedMesh(pineB1Geo, pineMat, 180);
    const pines2 = new THREE.InstancedMesh(pineB2Geo, pineMat, 180);
    const pines3 = new THREE.InstancedMesh(pineB3Geo, pineMat, 180);
    const pineTrunks = new THREE.InstancedMesh(pineTrunkGeo, pineTrunkMat, 180);
    let pIdx = 0;
    for (let i = 0; i < 400 && pIdx < 180; i++) {
      const s = spline.samples[(i * 3) % spline.samples.length];
      const side = i % 2 === 0 ? 1 : -1;
      const offset = spline.halfWidth + 7.5 + ((i * 7) % 10.5);
      const tx = s.x + s.rx * side * offset;
      const tz = s.z + s.rz * side * offset;
      let tooClose = false;
      for (let j = 0; j < spline.samples.length; j += 4) {
        const sj = spline.samples[j];
        if ((tx - sj.x) ** 2 + (tz - sj.z) ** 2 < (spline.halfWidth + 5.5) ** 2) {
          tooClose = true;
          break;
        }
      }
      if (tooClose) continue;
      const sc = 0.72 + (i % 4) * 0.16;
      const sandY = s.y - 0.34;
      dummy.position.set(tx, sandY + 1.3 * sc, tz);
      dummy.rotation.set(0, i, 0);
      dummy.scale.set(sc, sc, sc);
      dummy.updateMatrix();
      pineTrunks.setMatrixAt(pIdx, dummy.matrix);
      dummy.position.set(tx, sandY + 3.8 * sc, tz);
      dummy.updateMatrix();
      pines1.setMatrixAt(pIdx, dummy.matrix);
      dummy.position.set(tx, sandY + 6.0 * sc, tz);
      dummy.updateMatrix();
      pines2.setMatrixAt(pIdx, dummy.matrix);
      dummy.position.set(tx, sandY + 7.9 * sc, tz);
      dummy.updateMatrix();
      pines3.setMatrixAt(pIdx, dummy.matrix);
      color.setHSL(0.32 + (pIdx % 4) * 0.015, 0.5, 0.12 + (pIdx % 4) * 0.02);
      pines1.setColorAt(pIdx, color);
      color.offsetHSL(0, 0.02, 0.025);
      pines2.setColorAt(pIdx, color);
      color.offsetHSL(0, 0.03, 0.035);
      pines3.setColorAt(pIdx, color);
      pIdx++;
    }
    pines1.count = pIdx;
    pines2.count = pIdx;
    pines3.count = pIdx;
    pineTrunks.count = pIdx;
    pines1.castShadow = true;
    pines2.castShadow = true;
    pines3.castShadow = true;
    pineTrunks.castShadow = true;
    pines1.computeBoundingSphere();
    pines2.computeBoundingSphere();
    pines3.computeBoundingSphere();
    pineTrunks.computeBoundingSphere();
    group.add(pineTrunks, pines1, pines2, pines3);

    // 14 Baltic Sailboats dotted across the lagoon water
    const hullMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.4 });
    const sailMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.5 });
    const hulls = new THREE.InstancedMesh(new THREE.BoxGeometry(7.2, 1.4, 2.6), hullMat, 14);
    const sails = new THREE.InstancedMesh(new THREE.ConeGeometry(2.6, 8.8, 3), sailMat, 14);
    for (let b = 0; b < 14; b++) {
      const ang = (b / 14) * Math.PI * 2 + 0.18;
      const dist = span * 0.31 + (b % 3) * 45;
      const bx = centerX + Math.cos(ang) * dist;
      const bz = centerZ + Math.sin(ang) * dist;
      dummy.position.set(bx, 0.35, bz);
      dummy.rotation.set(0, ang + 0.6, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      hulls.setMatrixAt(b, dummy.matrix);

      dummy.position.set(bx, 5.2, bz);
      dummy.updateMatrix();
      sails.setMatrixAt(b, dummy.matrix);
    }
    hulls.computeBoundingSphere();
    sails.computeBoundingSphere();
    group.add(hulls, sails);

    // 7 Animated Offshore Wind Turbines grounded on concrete sea-caissons
    const caissonMat = new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.85 });
    const animatedTurbines: THREE.Group[] = [];
    for (let w = 0; w < 7; w++) {
      const ang = (w / 7) * Math.PI * 2 + 0.3;
      const dist = span * 0.42;
      const wx = centerX + Math.cos(ang) * dist;
      const wz = centerZ + Math.sin(ang) * dist;
      const caisson = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 3.2, 4.0, 10), caissonMat);
      caisson.position.set(wx, -0.4, wz);
      const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 1.3, 44, 10), poleMat);
      mast.position.set(wx, 21.5, wz);
      mast.castShadow = true;
      const hubGrp = new THREE.Group();
      hubGrp.position.set(wx, 43.5, wz);
      hubGrp.rotation.y = ang;
      const nacelle = new THREE.Mesh(new THREE.BoxGeometry(2.2, 1.8, 3.2), poleMat);
      const rotor = new THREE.Group();
      rotor.position.set(0, 0, 1.9);
      for (let b = 0; b < 3; b++) {
        const bladeArm = new THREE.Group();
        bladeArm.rotation.z = (b * Math.PI * 2) / 3 + w * 0.5;
        const blade = new THREE.Mesh(new THREE.BoxGeometry(0.5, 16, 0.9), poleMat);
        blade.position.y = 8;
        bladeArm.add(blade);
        rotor.add(bladeArm);
      }
      hubGrp.add(nacelle, rotor);
      animatedTurbines.push(rotor);
      group.add(caisson, mast, hubGrp);
    }
    group.userData.animatedTurbines = animatedTurbines;

    // Wooden Coastal Harbor Pier with Mooring Bollards
    const pierMat = new THREE.MeshStandardMaterial({ color: 0x7c5c3e, roughness: 0.9 });
    const pierGrp = new THREE.Group();
    const sPier = spline.samples[Math.floor(spline.samples.length * 0.14)];
    pierGrp.position.set(sPier.x + sPier.rx * (spline.halfWidth + 18), 0.35, sPier.z + sPier.rz * (spline.halfWidth + 18));
    pierGrp.rotation.y = -Math.atan2(sPier.rz, sPier.rx);
    const pierDeck = new THREE.Mesh(new THREE.BoxGeometry(28, 0.6, 5.2), pierMat);
    pierDeck.position.set(14, 0.4, 0);
    pierGrp.add(pierDeck);
    for (let px = 4; px <= 26; px += 7) {
      for (const pz of [-2.1, 2.1]) {
        const piling = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.32, 3.2, 6), pierMat);
        piling.position.set(px, -0.3, pz);
        pierGrp.add(piling);
      }
    }
    group.add(pierGrp);

    // Iconic Red & White Baltic Lighthouse ("Latarnia Morska Hel") on rocky sea bastion + Rotating Beam
    const lhX = centerX + span * 0.34;
    const lhZ = centerZ - span * 0.22;
    const lhIsland = new THREE.Mesh(
      new THREE.CylinderGeometry(8.5, 12.0, 4.2, 12),
      caissonMat,
    );
    lhIsland.position.set(lhX, -0.6, lhZ);
    lhIsland.receiveShadow = true;
    group.add(lhIsland);
    const lhBase = new THREE.Mesh(
      new THREE.CylinderGeometry(2.6, 4.2, 34, 12),
      new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.6 }),
    );
    lhBase.castShadow = true;
    lhBase.position.set(lhX, 16.5, lhZ);
    const lhBand = new THREE.Mesh(
      new THREE.CylinderGeometry(3.0, 3.5, 10, 12),
      new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.6 }),
    );
    lhBand.position.set(lhX, 18, lhZ);
    const lhLantern = new THREE.Mesh(
      new THREE.CylinderGeometry(2.4, 2.4, 4.5, 12),
      new THREE.MeshStandardMaterial({ color: 0xfef08a, emissive: 0xfbbf24, emissiveIntensity: 2.0 }),
    );
    lhLantern.position.set(lhX, 35.5, lhZ);
    const beamPivot = new THREE.Group();
    beamPivot.position.set(lhX, 35.5, lhZ);
    const beamGeo = new THREE.ConeGeometry(16, 65, 14, 1, true);
    beamGeo.rotateZ(Math.PI / 2);
    const lhBeam = new THREE.Mesh(
      beamGeo,
      new THREE.MeshBasicMaterial({ color: 0xfef08a, transparent: true, opacity: 0.16, side: THREE.DoubleSide, depthWrite: false }),
    );
    lhBeam.position.set(-32, 0, 0);
    beamPivot.add(lhBeam);
    group.userData.lighthouseBeam = beamPivot;
    group.add(lhBase, lhBand, lhLantern, beamPivot);
  } else if (track.theme === 'katowice_night') {
    // Illuminated Skyscrapers + Glowing Streetlamps + DTŚ Tunnel Portal Arches + Detailed Spodek Arena!
    const bldgMat = new THREE.MeshStandardMaterial({
      map: textures.concreteWallMap,
      color: 0x94a3b8,
      emissive: 0x1e293b,
      emissiveIntensity: 0.55,
      roughness: 0.42,
      metalness: 0.62,
    });
    const bldgGeo = new THREE.BoxGeometry(18, 1, 14);
    const count = 64;
    const bldgs = new THREE.InstancedMesh(bldgGeo, bldgMat, count);
    const placedBldgs: Array<{ x: number; z: number; r: number }> = [
      { x: centerX, z: centerZ, r: 42 }, // Spodek Arena exclusion
      { x: s0.x, z: s0.z, r: 42 }, // Start/Finish grandstand & garages exclusion
    ];
    let placed = 0;
    for (let i = 0; i < count * 3 && placed < count; i++) {
      const s = spline.samples[(i * 7) % spline.samples.length];
      const side = i % 2 === 0 ? 1 : -1;
      const offset = spline.halfWidth + 22 + ((i * 29) % 52);
      const bx = s.x + s.rx * side * offset;
      const bz = s.z + s.rz * side * offset;
      let tooClose = false;
      for (let j = 0; j < spline.samples.length; j += 4) {
        const sj = spline.samples[j];
        if ((bx - sj.x) ** 2 + (bz - sj.z) ** 2 < (spline.halfWidth + 16) ** 2) {
          tooClose = true;
          break;
        }
      }
      if (!tooClose) {
        for (const fp of placedBldgs) {
          if ((bx - fp.x) ** 2 + (bz - fp.z) ** 2 < (fp.r + 12) ** 2) {
            tooClose = true;
            break;
          }
        }
      }
      if (tooClose) continue;
      placedBldgs.push({ x: bx, z: bz, r: 12 });
      const bh = 22 + (i % 6) * 10;
      const gy = sampleTerrainY(spline, bx, bz, track.theme);
      dummy.position.set(bx, gy + bh * 0.5 - 1.5, bz);
      dummy.rotation.set(0, Math.atan2(s.tz, s.tx), 0);
      dummy.scale.set(1, bh + 3, 1);
      dummy.updateMatrix();
      bldgs.setMatrixAt(placed++, dummy.matrix);
    }
    bldgs.count = placed;
    bldgs.castShadow = true;
    bldgs.receiveShadow = true;
    bldgs.computeBoundingSphere();
    group.add(bldgs);

    // Trackside Streetlamps with warm glowing sodium/LED bulbs + ground light pools!
    const poleGeo = new THREE.CylinderGeometry(0.14, 0.2, 7.5, 6);
    const lampGeo = new THREE.BoxGeometry(0.7, 0.3, 1.4);
    const poolGeo = new THREE.PlaneGeometry(11, 11);
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.7 });
    const lampMat = new THREE.MeshStandardMaterial({
      color: 0xfef08a,
      emissive: 0xf59e0b,
      emissiveIntensity: 2.3,
    });
    const poolMat = new THREE.MeshBasicMaterial({
      map: textures.lightPoolMap,
      transparent: true,
      opacity: 0.36,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    });
    const lampStep = 6;
    const lampTotal = Math.ceil(spline.samples.length / lampStep) * 2;
    const poles = new THREE.InstancedMesh(poleGeo, poleMat, lampTotal);
    const lamps = new THREE.InstancedMesh(lampGeo, lampMat, lampTotal);
    const pools = new THREE.InstancedMesh(poolGeo, poolMat, lampTotal);
    let lIdx = 0;
    const archSamples = [
      spline.samples[Math.floor(0.25 * spline.samples.length)],
      spline.samples[Math.floor(0.72 * spline.samples.length)],
    ];
    for (let i = 0; i < spline.samples.length; i += lampStep) {
      if (i < 8 || i > spline.samples.length - 8) continue;
      const s = spline.samples[i];
      const nearArch = archSamples.some((a) => (s.x - a.x) ** 2 + (s.z - a.z) ** 2 < 20 * 20);
      if (nearArch) continue;
      for (const side of [-1, 1]) {
        const px = s.x + s.rx * side * (spline.halfWidth + 4.0);
        const pz = s.z + s.rz * side * (spline.halfWidth + 4.0);
        dummy.position.set(px, s.y + 3.6, pz);
        dummy.rotation.set(0, -Math.atan2(s.tz, s.tx), 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        poles.setMatrixAt(lIdx, dummy.matrix);

        dummy.position.set(px - s.rx * side * 0.9, s.y + 7.2, pz - s.rz * side * 0.9);
        dummy.updateMatrix();
        lamps.setMatrixAt(lIdx, dummy.matrix);

        dummy.position.set(s.x + s.rx * side * (spline.halfWidth * 0.55), s.y + 0.088, s.z + s.rz * side * (spline.halfWidth * 0.55));
        dummy.rotation.set(-Math.PI / 2, 0, 0);
        dummy.updateMatrix();
        pools.setMatrixAt(lIdx++, dummy.matrix);
      }
    }
    poles.count = lIdx;
    lamps.count = lIdx;
    pools.count = lIdx;
    poles.computeBoundingSphere();
    lamps.computeBoundingSphere();
    pools.computeBoundingSphere();
    group.add(poles, lamps, pools);

    // DTŚ Glowing Neon Tunnel Portal Arches straddling key straights
    const archMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.5, metalness: 0.7 });
    const neonStripMat = new THREE.MeshStandardMaterial({ color: 0x38bdf8, emissive: 0x0284c7, emissiveIntensity: 1.8 });
    for (const frac of [0.25, 0.72]) {
      const s = spline.samples[Math.floor(frac * spline.samples.length)];
      const archGrp = new THREE.Group();
      archGrp.position.set(s.x, s.y, s.z);
      archGrp.rotation.y = -Math.atan2(s.tz, s.tx);
      const spanW = spline.halfWidth + 2.5;
      const wallL = new THREE.Mesh(new THREE.BoxGeometry(26, 7.5, 1.8), archMat);
      wallL.position.set(0, 3.75, -spanW);
      const wallR = wallL.clone();
      wallR.position.z = spanW;
      const ceiling = new THREE.Mesh(new THREE.BoxGeometry(26, 1.4, spanW * 2 + 1.8), archMat);
      ceiling.position.set(0, 7.6, 0);
      const neonRim = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.4, spanW * 2), neonStripMat);
      neonRim.position.set(-13, 6.7, 0);
      archGrp.add(wallL, wallR, ceiling, neonRim);
      group.add(archGrp);
    }

    // Iconic Katowice "Spodek" Saucer Arena grounded on exact terrain height
    const spodekY = sampleTerrainY(spline, centerX, centerZ, track.theme);
    const spodekBase = new THREE.Mesh(
      new THREE.CylinderGeometry(32, 20, 14, 20),
      new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.35, metalness: 0.7 }),
    );
    spodekBase.position.set(centerX, spodekY + 5.5, centerZ);
    spodekBase.castShadow = true;
    spodekBase.receiveShadow = true;
    const spodekDome = new THREE.Mesh(
      new THREE.CylinderGeometry(16, 28, 5, 20),
      new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.4, metalness: 0.65 }),
    );
    spodekDome.position.set(centerX, spodekY + 15.0, centerZ);
    spodekDome.castShadow = true;
    const spodekRim = new THREE.Mesh(
      new THREE.TorusGeometry(31.5, 1.4, 8, 24),
      neonStripMat,
    );
    spodekRim.rotation.x = Math.PI / 2;
    spodekRim.position.set(centerX, spodekY + 12.1, centerZ);
    group.add(spodekBase, spodekDome, spodekRim);
    // Urban boulevard trees around Katowice night circuit
    addRoadsideTrees(group, spline, track.theme, 120, 14, 0.34, 0.06, 0.14);
    addDetailedGrassAndShrubs(group, spline, track.theme, 360, 36);
  } else if (track.theme === 'silesia_gp') {
    // Modern Grand Prix circuit: grandstands, paddock garages, pit wall & lush forest trees!
    addRoadsideTrees(group, spline, track.theme, 260, 14, 0.29, 0.08, 0.22);
    addDetailedGrassAndShrubs(group, spline, track.theme, 1500, 130);

    const standMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.65, metalness: 0.3 });
    const roofMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.4, metalness: 0.45 });
    const redAccent = new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.5 });
    for (const frac of [0.08, 0.32, 0.62, 0.84]) {
      const s = spline.samples[Math.floor(frac * spline.samples.length)];
      const side = frac === 0.32 ? -1 : 1;
      const standGrp = new THREE.Group();
      const gx = s.x + s.rx * side * (spline.halfWidth + 24);
      const gz = s.z + s.rz * side * (spline.halfWidth + 24);
      const gy = sampleTerrainY(spline, gx, gz, track.theme);
      standGrp.position.set(gx, gy, gz);
      standGrp.rotation.y = -Math.atan2(s.tz, s.tx);
      const tiers = new THREE.Mesh(new THREE.BoxGeometry(46, 9, 14), standMat);
      tiers.position.y = 4.5;
      tiers.castShadow = true;
      tiers.receiveShadow = true;
      const canopy = new THREE.Mesh(new THREE.BoxGeometry(48, 0.9, 18), roofMat);
      canopy.position.set(0, 12.2, 0);
      canopy.castShadow = true;
      const stripe = new THREE.Mesh(new THREE.BoxGeometry(48, 1.0, 0.6), redAccent);
      stripe.position.set(0, 12.2, side * -9.1);
      standGrp.add(tiers, canopy, stripe);
      group.add(standGrp);
    }

    // Modern Pit/Paddock Control Tower in infield
    const towerGrp = new THREE.Group();
    towerGrp.position.set(s0.x + 28, sampleTerrainY(spline, s0.x + 28, s0.z + 32, track.theme), s0.z + 32);
    const tBase = new THREE.Mesh(new THREE.BoxGeometry(16, 22, 12), roofMat);
    tBase.position.y = 11;
    tBase.castShadow = true;
    const tGlass = new THREE.Mesh(
      new THREE.BoxGeometry(16.5, 5.5, 12.5),
      new THREE.MeshStandardMaterial({ color: 0x0f172a, metalness: 0.85, roughness: 0.15 }),
    );
    tGlass.position.y = 17.5;
    const tCap = new THREE.Mesh(new THREE.BoxGeometry(18, 1.2, 14), redAccent);
    tCap.position.y = 22.6;
    towerGrp.add(tBase, tGlass, tCap);
    group.add(towerGrp);
  } else if (track.theme === 'nowa_huta' || track.theme === 'highway_a4') {
    addDetailedGrassAndShrubs(group, spline, track.theme, track.theme === 'highway_a4' ? 880 : 480, 48);
    const bldgMat = new THREE.MeshStandardMaterial({
      map: textures.concreteWallMap,
      color: 0xffffff,
      roughness: 0.82,
    });
    const bldgGeo = new THREE.BoxGeometry(18, 1, 12);
    const count = 58;
    const bldgs = new THREE.InstancedMesh(bldgGeo, bldgMat, count);
    const nhPlaced: Array<{ x: number; z: number; r: number }> = [
      { x: s0.x, z: s0.z, r: 42 },
    ];
    if (track.theme === 'nowa_huta') {
      for (let k = 0; k < 5; k++) {
        const ang = (k / 5) * Math.PI * 2;
        nhPlaced.push({
          x: centerX + Math.cos(ang) * 55 + 7,
          z: centerZ + Math.sin(ang) * 55,
          r: 28,
        });
      }
    }
    let placed = 0;

    for (let i = 0; i < count * 3 && placed < count; i++) {
      const s = spline.samples[(i * 9) % spline.samples.length];
      const side = i % 2 === 0 ? 1 : -1;
      const offset = spline.halfWidth + 24 + ((i * 29) % 48);
      const bx = s.x + s.rx * side * offset;
      const bz = s.z + s.rz * side * offset;

      let tooClose = false;
      for (let j = 0; j < spline.samples.length; j += 4) {
        const sj = spline.samples[j];
        const dx = bx - sj.x;
        const dz = bz - sj.z;
        if (dx * dx + dz * dz < (spline.halfWidth + 16) * (spline.halfWidth + 16)) {
          tooClose = true;
          break;
        }
      }
      if (!tooClose) {
        for (const fp of nhPlaced) {
          if ((bx - fp.x) ** 2 + (bz - fp.z) ** 2 < (fp.r + 12) ** 2) {
            tooClose = true;
            break;
          }
        }
      }
      if (tooClose) continue;
      nhPlaced.push({ x: bx, z: bz, r: 12 });

      const bh = track.theme === 'nowa_huta' ? 18 + (i % 5) * 6 : 9 + (i % 3) * 5;
      const gy = sampleTerrainY(spline, bx, bz, track.theme);
      dummy.position.set(bx, gy + bh * 0.5 - 1.5, bz);
      dummy.rotation.set(0, Math.atan2(s.tz, s.tx), 0);
      dummy.scale.set(1, bh + 3, 1);
      dummy.updateMatrix();
      bldgs.setMatrixAt(placed++, dummy.matrix);
    }
    bldgs.count = placed;
    bldgs.castShadow = true;
    bldgs.receiveShadow = true;
    bldgs.computeBoundingSphere();
    group.add(bldgs);

    if (track.theme === 'nowa_huta') {
      // Iconic Steelworks Smokestacks + Blast Furnaces + Pipe Bridge + Layered Steam Plumes (Huta Sendzimira)
      const stackMat = new THREE.MeshStandardMaterial({ color: 0x9ca3af, roughness: 0.75 });
      const capMat = new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.6 });
      const pipeMat = new THREE.MeshStandardMaterial({ color: 0x475569, metalness: 0.75, roughness: 0.4 });
      const steamMat = new THREE.MeshBasicMaterial({
        color: 0xe2e8f0,
        transparent: true,
        opacity: 0.24,
        depthWrite: false,
      });
      const furnaceGlowMat = new THREE.MeshBasicMaterial({ color: 0xf97316 });
      for (let k = 0; k < 5; k++) {
        const ang = (k / 5) * Math.PI * 2;
        const sx = centerX + Math.cos(ang) * 55;
        const sz = centerZ + Math.sin(ang) * 55;
        const sy = sampleTerrainY(spline, sx, sz, track.theme) - 1.5;
        const stack = new THREE.Mesh(new THREE.CylinderGeometry(2.2, 3.8, 59, 12), stackMat);
        stack.position.set(sx, sy + 29.0, sz);
        stack.castShadow = true;
        const cap = new THREE.Mesh(new THREE.CylinderGeometry(2.3, 2.5, 6.5, 12), capMat);
        cap.position.set(sx, sy + 53.5, sz);
        const furnace = new THREE.Mesh(new THREE.CylinderGeometry(7, 8.5, 25, 10), pipeMat);
        furnace.position.set(sx + 14, sy + 11.5, sz);
        furnace.castShadow = true;
        const pipeBridge = new THREE.Mesh(new THREE.BoxGeometry(14, 1.8, 1.8), pipeMat);
        pipeBridge.position.set(sx + 7, sy + 17.5, sz);
        const glowVent = new THREE.Mesh(new THREE.BoxGeometry(4, 1.4, 0.5), furnaceGlowMat);
        glowVent.position.set(sx + 14, sy + 6.5, sz + 8.3);
        const puffA = new THREE.Mesh(new THREE.SphereGeometry(5.5, 8, 6), steamMat);
        puffA.position.set(sx + 4, sy + 63.5, sz - 2);
        const puffB = new THREE.Mesh(new THREE.SphereGeometry(8.2, 8, 6), steamMat);
        puffB.position.set(sx + 14, sy + 71.5, sz - 6);
        group.add(stack, cap, furnace, pipeBridge, glowVent, puffA, puffB);
      }
    } else {
      // Highway A4 Green Motorway Overhead Gantry Signs (textured "A4 WROCŁAW") + Orange Toll Plaza ("Bramki A4")!
      const signPostMat = new THREE.MeshStandardMaterial({ color: 0x64748b, metalness: 0.7 });
      const signMat = new THREE.MeshStandardMaterial({ map: textures.highwaySignMap, color: 0xffffff, roughness: 0.4 });
      const tollMat = new THREE.MeshStandardMaterial({ color: 0xf97316, roughness: 0.5 });
      const greenLampMat = new THREE.MeshBasicMaterial({ color: 0x4ade80 });
      const stepG = Math.max(12, Math.floor(spline.samples.length / 5));
      for (let i = stepG; i < spline.samples.length; i += stepG) {
        const s = spline.samples[i];
        const hAng = Math.atan2(s.tz, s.tx);
        const arch = new THREE.Group();
        arch.position.set(s.x, s.y, s.z);
        arch.rotation.y = -hAng;
        const gW = spline.halfWidth + 3.2;
        const postL = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.3, 7.2, 8), signPostMat);
        postL.position.set(0, 3.6, -gW);
        const postR = postL.clone();
        postR.position.z = gW;
        const bar = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.4, gW * 2 + 0.6), signPostMat);
        bar.position.set(0, 7.2, 0);
        const board = new THREE.Mesh(new THREE.BoxGeometry(0.32, 2.3, 9.6), signMat);
        board.position.set(0, 6.8, -2.5);
        arch.add(postL, postR, bar, board);
        group.add(arch);
      }

      // Bramki A4 Toll Canopy at 45% around highway loop
      const sToll = spline.samples[Math.floor(spline.samples.length * 0.45)];
      const tollGrp = new THREE.Group();
      tollGrp.position.set(sToll.x, sToll.y, sToll.z);
      tollGrp.rotation.y = -Math.atan2(sToll.tz, sToll.tx);
      const canopy = new THREE.Mesh(new THREE.BoxGeometry(8.5, 1.4, spline.roadWidth + 10), tollMat);
      canopy.position.set(0, 6.4, 0);
      for (const zOff of [-(spline.halfWidth + 2), spline.halfWidth + 2]) {
        const booth = new THREE.Mesh(new THREE.BoxGeometry(4.2, 5.8, 2.0), signPostMat);
        booth.position.set(0, 2.9, zOff);
        tollGrp.add(booth);
      }
      for (const laneZ of [-spline.halfWidth * 0.45, spline.halfWidth * 0.45]) {
        const laneLight = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.7, 0.7), greenLampMat);
        laneLight.position.set(-4.35, 6.4, laneZ);
        tollGrp.add(laneLight);
      }
      tollGrp.add(canopy);
      group.add(tollGrp);
    }
    // Lush roadside trees along Nowa Huta avenues and Autostrada A4!
    addRoadsideTrees(group, spline, track.theme, 190, 13, 0.28, 0.08, 0.19);
  } else if (isOpenHomeParking) {
    // HUGE OPEN ASPHALT PARKING LOT + REALISTIC POLISH RESIDENTIAL HOUSE ("Parking pod Domem")
    // Zero interior barriers or pillars — pure wide-open space for ripping donuts (bączki)!
    const { minX: lotMinX, maxX: lotMaxX, minZ: lotMinZ, maxZ: lotMaxZ } = PARKING_BESTIA_LOT_BOUNDS;
    const lotW = lotMaxX - lotMinX;
    const lotD = lotMaxZ - lotMinZ;
    const lotCX = (lotMinX + lotMaxX) * 0.5;
    const lotCZ = (lotMinZ + lotMaxZ) * 0.5;

    // 1. Massive Continuous Asphalt Pad (tiled parkingMap with donut arcs, zero highway lane stripes!)
    const lotAsphaltMap = textures.parkingMap.clone();
    lotAsphaltMap.wrapS = THREE.RepeatWrapping;
    lotAsphaltMap.wrapT = THREE.RepeatWrapping;
    lotAsphaltMap.repeat.set(10, 7);
    lotAsphaltMap.needsUpdate = true;
    const lotBumpMap = textures.asphaltBumpMap.clone();
    lotBumpMap.wrapS = THREE.RepeatWrapping;
    lotBumpMap.wrapT = THREE.RepeatWrapping;
    lotBumpMap.repeat.set(18, 12);
    lotBumpMap.needsUpdate = true;
    const lotMat = new THREE.MeshStandardMaterial({
      map: lotAsphaltMap,
      bumpMap: lotBumpMap,
      bumpScale: 0.055,
      color: 0xe2e8f0,
      roughness: 0.88,
      metalness: 0.04,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    group.userData.roadMat = lotMat;
    group.userData.baseRoadRoughness = lotMat.roughness;
    group.userData.baseRoadMetalness = lotMat.metalness;
    const lotFloor = new THREE.Mesh(new THREE.PlaneGeometry(lotW, lotD), lotMat);
    lotFloor.rotation.x = -Math.PI / 2;
    lotFloor.position.set(lotCX, 0.04, lotCZ);
    lotFloor.receiveShadow = true;
    group.add(lotFloor);

    // 2. Painted Parking Stalls strictly along North & South perimeter (keeping massive center 100% open!)
    const lineMat = new THREE.MeshBasicMaterial({
      color: 0xf8fafc,
      transparent: true,
      opacity: 0.82,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    const stallGeo = new THREE.PlaneGeometry(0.28, 12.5);
    stallGeo.rotateX(-Math.PI / 2);
    const stallsXCount = Math.floor((lotW - 36) / 6.5);
    const stalls = new THREE.InstancedMesh(stallGeo, lineMat, stallsXCount * 2);
    let stIdx = 0;
    for (let i = 0; i < stallsXCount; i++) {
      const sx = lotMinX + 18 + i * 6.5;
      // North edge stalls (near the house)
      dummy.position.set(sx, 0.08, lotMinZ + 7.5);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      stalls.setMatrixAt(stIdx++, dummy.matrix);
      // South edge stalls
      dummy.position.set(sx, 0.08, lotMaxZ - 7.5);
      dummy.updateMatrix();
      stalls.setMatrixAt(stIdx++, dummy.matrix);
    }
    stalls.count = stIdx;
    stalls.computeBoundingSphere();
    group.add(stalls);

    // Big yellow donut target rings painted in the huge open center (purely visual paint, zero collision!)
    const donutRingMat = new THREE.MeshBasicMaterial({
      color: 0xf59e0b,
      transparent: true,
      opacity: 0.72,
      side: THREE.DoubleSide,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    });
    for (const [rx, rz, innerR, outerR] of [
      [lotCX, lotCZ, 22, 23.4],
      [lotCX - 72, lotCZ + 8, 14, 15.1],
      [lotCX + 72, lotCZ + 8, 14, 15.1],
    ]) {
      const ring = new THREE.Mesh(new THREE.RingGeometry(innerR, outerR, 48), donutRingMat);
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(rx, 0.085, rz);
      group.add(ring);
    }

    // 3. Perimeter Concrete Curbs & Low Boundary Fence matching PARKING_BESTIA_LOT_BOUNDS
    const curbFenceMat = new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.85, metalness: 0.15 });
    const railH = 1.25;
    const northWall = new THREE.Mesh(new THREE.BoxGeometry(lotW + 2, railH, 1.0), curbFenceMat);
    northWall.position.set(lotCX, railH * 0.5, lotMinZ - 0.5);
    const southWall = new THREE.Mesh(new THREE.BoxGeometry(lotW + 2, railH, 1.0), curbFenceMat);
    southWall.position.set(lotCX, railH * 0.5, lotMaxZ + 0.5);
    const westWall = new THREE.Mesh(new THREE.BoxGeometry(1.0, railH, lotD + 2), curbFenceMat);
    westWall.position.set(lotMinX - 0.5, railH * 0.5, lotCZ);
    const eastWall = new THREE.Mesh(new THREE.BoxGeometry(1.0, railH, lotD + 2), curbFenceMat);
    eastWall.position.set(lotMaxX + 0.5, railH * 0.5, lotCZ);
    group.add(northWall, southWall, westWall, eastWall);

    // 4. Perimeter Floodlight Masts (kept outside the asphalt so center stays 100% open!)
    const mastMat = new THREE.MeshStandardMaterial({ color: 0x475569, metalness: 0.6 });
    const floodMat = new THREE.MeshStandardMaterial({ color: 0xfef9c3, emissive: 0xfef08a, emissiveIntensity: 1.4 });
    const lightCoords: Array<[number, number]> = [
      [lotMinX + 20, lotMinZ - 3],
      [lotCX - 48, lotMinZ - 3],
      [lotCX + 48, lotMinZ - 3],
      [lotMaxX - 20, lotMinZ - 3],
      [lotMinX + 20, lotMaxZ + 3],
      [lotCX, lotMaxZ + 3],
      [lotMaxX - 20, lotMaxZ + 3],
      [lotMinX - 3, lotCZ],
      [lotMaxX + 3, lotCZ],
    ];
    for (const [lx, lz] of lightCoords) {
      const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.34, 14, 8), mastMat);
      mast.position.set(lx, 7, lz);
      mast.castShadow = true;
      const head = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.7, 1.0), floodMat);
      head.position.set(lx, 14, lz);
      group.add(mast, head);
    }

    // 5. Large Realistic Polish Residential House / Villa framed directly ahead beside the East edge of the lot!
    // Facing West (-X) straight toward the open parking lot and spawn view so you immediately see home & garage.
    const houseX = lotMaxX + 34;
    const houseZ = -18;
    const houseGrp = new THREE.Group();
    houseGrp.position.set(houseX, 0, houseZ);
    houseGrp.rotation.y = -Math.PI / 2;

    // Manicured green yard & stone driveway connecting house to the parking lot
    const lawn = new THREE.Mesh(
      new THREE.PlaneGeometry(118, 62),
      new THREE.MeshStandardMaterial({ color: 0x3b6e38, roughness: 0.96 }),
    );
    lawn.rotation.x = -Math.PI / 2;
    lawn.position.set(0, 0.02, 2);
    lawn.receiveShadow = true;
    const driveway = new THREE.Mesh(
      new THREE.PlaneGeometry(24, 34),
      new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.88 }),
    );
    driveway.rotation.x = -Math.PI / 2;
    driveway.position.set(-14, 0.05, 19);
    driveway.receiveShadow = true;
    houseGrp.add(lawn, driveway);

    // Main 2-story plastered house body + foundation plinth
    const plasterMat = new THREE.MeshStandardMaterial({ color: 0xf5efe6, roughness: 0.82 });
    const trimMat = new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.7 });
    const roofTileMat = new THREE.MeshStandardMaterial({ color: 0x8b2f23, roughness: 0.72 });
    const winLitMat = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      emissive: 0xfde047,
      emissiveIntensity: 0.65,
      roughness: 0.18,
      metalness: 0.6,
    });
    const garageDoorMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.55, metalness: 0.35 });
    const woodDeckMat = new THREE.MeshStandardMaterial({ color: 0x7c5333, roughness: 0.88 });

    const plinth = new THREE.Mesh(new THREE.BoxGeometry(34, 1.4, 20), trimMat);
    plinth.position.set(8, 0.7, -4);
    const mainBody = new THREE.Mesh(new THREE.BoxGeometry(33, 12.2, 19), plasterMat);
    mainBody.position.set(8, 7.2, -4);
    mainBody.castShadow = true;
    mainBody.receiveShadow = true;

    // Pitched hipped terracotta roof
    const mainRoof = new THREE.Mesh(new THREE.ConeGeometry(24, 9.8, 4), roofTileMat);
    mainRoof.rotation.y = Math.PI / 4;
    mainRoof.scale.set(1.25, 1, 0.82);
    mainRoof.position.set(8, 18.0, -4);
    mainRoof.castShadow = true;

    // Brick chimney
    const chimney = new THREE.Mesh(new THREE.BoxGeometry(2.4, 7.2, 2.4), new THREE.MeshStandardMaterial({ color: 0x7c2d12, roughness: 0.9 }));
    chimney.position.set(15, 20.5, -6);

    // Double attached garage wing on left side facing parking lot
    const garage = new THREE.Mesh(new THREE.BoxGeometry(19, 7.2, 16), plasterMat);
    garage.position.set(-16, 3.6, -1.5);
    garage.castShadow = true;
    garage.receiveShadow = true;
    const garageRoof = new THREE.Mesh(new THREE.BoxGeometry(20.6, 0.9, 17.6), trimMat);
    garageRoof.position.set(-16, 7.6, -1.5);
    const doorL = new THREE.Mesh(new THREE.BoxGeometry(6.4, 4.6, 0.35), garageDoorMat);
    doorL.position.set(-20.2, 2.3, 6.55);
    const doorR = doorL.clone();
    doorR.position.x = -11.8;

    // Front wooden porch & terrace + front entrance door + glowing windows on front/back
    const terrace = new THREE.Mesh(new THREE.BoxGeometry(24, 0.55, 6.5), woodDeckMat);
    terrace.position.set(8, 0.28, 8.6);
    const frontDoor = new THREE.Mesh(new THREE.BoxGeometry(2.8, 4.8, 0.35), woodDeckMat);
    frontDoor.position.set(2.5, 3.5, 5.58);
    houseGrp.add(plinth, mainBody, mainRoof, chimney, garage, garageRoof, doorL, doorR, terrace, frontDoor);

    for (const wx of [-2, 8, 16, 22]) {
      // Ground floor window (skip center door slot)
      if (wx !== 2) {
        const winLow = new THREE.Mesh(new THREE.BoxGeometry(3.6, 2.8, 0.3), winLitMat);
        winLow.position.set(wx + (wx === -2 ? 12 : 0), 4.6, 5.55);
        if (wx !== -2) houseGrp.add(winLow);
      }
      // Upper floor window
      const winUp = new THREE.Mesh(new THREE.BoxGeometry(3.6, 2.8, 0.3), winLitMat);
      winUp.position.set(wx + (wx === -2 ? -0.5 : 0), 10.2, 5.55);
      houseGrp.add(winUp);
    }

    // Lush garden hedge & backyard trees framing the house
    const hedgeMat = new THREE.MeshStandardMaterial({ color: 0x1e4f27, roughness: 0.92 });
    const hedgeL = new THREE.Mesh(new THREE.BoxGeometry(32, 2.4, 2.2), hedgeMat);
    hedgeL.position.set(-39, 1.2, 22);
    const hedgeR = new THREE.Mesh(new THREE.BoxGeometry(46, 2.4, 2.2), hedgeMat);
    hedgeR.position.set(34, 1.2, 22);
    houseGrp.add(hedgeL, hedgeR);

    group.add(houseGrp);

    // Rich ring of 3-tier conifers & broadleaf trees + 3D grass tufts around the parking lot & house yard
    const treeCount = 210;
    const tTrunkGeo = new THREE.CylinderGeometry(0.28, 0.46, 4.4, 7);
    const tBough1Geo = new THREE.ConeGeometry(3.2, 5.6, 8);
    const tBough2Geo = new THREE.ConeGeometry(2.4, 5.0, 8);
    const tBough3Geo = new THREE.ConeGeometry(1.6, 4.2, 7);
    const tTrunkMat = new THREE.MeshStandardMaterial({ color: 0x4b331f, roughness: 0.94 });
    const tCrownMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85 });
    const tTrunks = new THREE.InstancedMesh(tTrunkGeo, tTrunkMat, treeCount);
    const tB1 = new THREE.InstancedMesh(tBough1Geo, tCrownMat, treeCount);
    const tB2 = new THREE.InstancedMesh(tBough2Geo, tCrownMat, treeCount);
    const tB3 = new THREE.InstancedMesh(tBough3Geo, tCrownMat, treeCount);
    let tp = 0;
    for (let i = 0; i < 460 && tp < treeCount; i++) {
      const ang = (i / treeCount) * Math.PI * 2 + (i % 5) * 0.08;
      const distX = (lotW * 0.5) + 26 + ((i * 29) % 140);
      const distZ = (lotD * 0.5) + 28 + ((i * 37) % 120);
      const tx = lotCX + Math.cos(ang) * distX;
      const tz = lotCZ + Math.sin(ang) * distZ;
      // Keep driveway & house footprint clean (house sits beside East edge facing the lot)
      if (tx > lotMaxX - 2 && tx < houseX + 36 && tz > houseZ - 58 && tz < houseZ + 58) continue;
      if (tx > lotMinX - 10 && tx < lotMaxX + 10 && tz > lotMinZ - 10 && tz < lotMaxZ + 10) continue;
      const sc = 0.88 + (i % 6) * 0.16;
      const gy = sampleTerrainY(spline, tx, tz, track.theme) - 0.55;
      dummy.position.set(tx, gy + 2.0 * sc, tz);
      dummy.rotation.set(0, i * 0.7, 0);
      dummy.scale.set(sc, sc, sc);
      dummy.updateMatrix();
      tTrunks.setMatrixAt(tp, dummy.matrix);
      dummy.position.set(tx, gy + 5.1 * sc, tz);
      dummy.updateMatrix();
      tB1.setMatrixAt(tp, dummy.matrix);
      dummy.position.set(tx, gy + 7.9 * sc, tz);
      dummy.updateMatrix();
      tB2.setMatrixAt(tp, dummy.matrix);
      dummy.position.set(tx, gy + 10.4 * sc, tz);
      dummy.updateMatrix();
      tB3.setMatrixAt(tp, dummy.matrix);
      color.setHSL(0.28 + (tp % 4) * 0.03, 0.46, 0.17 + (tp % 5) * 0.032);
      tB1.setColorAt(tp, color);
      color.offsetHSL(0, 0.02, 0.035);
      tB2.setColorAt(tp, color);
      color.offsetHSL(0, 0.03, 0.055);
      tB3.setColorAt(tp, color);
      tp++;
    }
    tTrunks.count = tp;
    tB1.count = tp;
    tB2.count = tp;
    tB3.count = tp;
    tTrunks.castShadow = true;
    tB1.castShadow = true;
    tB2.castShadow = true;
    tB3.castShadow = true;
    tTrunks.computeBoundingSphere();
    tB1.computeBoundingSphere();
    tB2.computeBoundingSphere();
    tB3.computeBoundingSphere();
    group.add(tTrunks, tB1, tB2, tB3);

    // Lush 3D grass tufts & bushes around the lot perimeter and house lawn (zero inside asphalt!)
    addDetailedGrassAndShrubs(group, spline, track.theme, 1100, 120, PARKING_BESTIA_LOT_BOUNDS);
  } else if (track.theme === 'parking_bestia' || track.theme === 'parking_galeria') {
    // Shopping Hall / Market Facade + Tall Floodlight Masts + Parked Spectator Cars!
    const hallColor = track.theme === 'parking_bestia' ? 0x334155 : 0x263244;
    const signColor = track.theme === 'parking_bestia' ? 0xf59e0b : 0x38bdf8;
    const hallY = sampleTerrainY(spline, centerX, minZ - 40, track.theme);
    const hall = new THREE.Mesh(
      new THREE.BoxGeometry(118, 18, 24),
      new THREE.MeshStandardMaterial({ color: hallColor, roughness: 0.75 }),
    );
    hall.position.set(centerX, hallY + 6.0, minZ - 40);
    hall.castShadow = true;
    hall.receiveShadow = true;
    const hallSign = new THREE.Mesh(
      new THREE.BoxGeometry(72, 3.4, 1.2),
      new THREE.MeshStandardMaterial({ color: signColor, emissive: signColor, emissiveIntensity: 0.7 }),
    );
    hallSign.position.set(centerX, hallY + 12.2, minZ - 27.5);
    const canopy = new THREE.Mesh(
      new THREE.BoxGeometry(42, 0.5, 8),
      new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.6 }),
    );
    canopy.position.set(centerX, hallY + 5.2, minZ - 25.0);
    canopy.castShadow = true;
    group.add(hall, hallSign, canopy);

    // 8 Parking Floodlight Masts grounded to exact terrain height with warm asphalt light pools
    const mastMat = new THREE.MeshStandardMaterial({ color: 0x475569, metalness: 0.6 });
    const floodMat = new THREE.MeshStandardMaterial({ color: 0xfef9c3, emissive: 0xfef08a, emissiveIntensity: 2.0 });
    const pPoolMat = new THREE.MeshBasicMaterial({
      map: textures.lightPoolMap,
      transparent: true,
      opacity: 0.28,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    });
    for (let m = 0; m < 8; m++) {
      const s = spline.samples[Math.floor((m / 8) * spline.samples.length)];
      const mx = s.x + s.rx * (spline.halfWidth + 5.8);
      const mz = s.z + s.rz * (spline.halfWidth + 5.8);
      const my = sampleTerrainY(spline, mx, mz, track.theme);
      const plinth = new THREE.Mesh(new THREE.BoxGeometry(0.95, 1.4, 0.95), mastMat);
      plinth.position.set(mx, my + 0.1, mz);
      const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.3, 12.8, 8), mastMat);
      mast.position.set(mx, my + 6.4, mz);
      mast.castShadow = true;
      const head = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.6, 0.9), floodMat);
      head.position.set(mx, my + 12.6, mz);
      const pool = new THREE.Mesh(new THREE.PlaneGeometry(18, 18), pPoolMat);
      pool.rotation.x = -Math.PI / 2;
      pool.position.set(s.x + s.rx * (spline.halfWidth * 0.4), s.y + 0.088, s.z + s.rz * (spline.halfWidth * 0.4));
      group.add(plinth, mast, head, pool);
    }

    // Parked Composite Spectator Cars (grounded + contact shadow discs + chassis skirt)
    const specCarCount = 24;
    const specBodyGeo = new THREE.BoxGeometry(4.2, 0.92, 1.85);
    const specCabGeo = new THREE.BoxGeometry(2.2, 0.64, 1.54);
    const specShadowGeo = new THREE.PlaneGeometry(5.2, 2.75);
    specShadowGeo.rotateX(-Math.PI / 2);
    const specCarMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.3, metalness: 0.58 });
    const specCabMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.12, metalness: 0.85 });
    const specShadowMat = new THREE.MeshBasicMaterial({
      map: textures.shadowDiscMap,
      transparent: true,
      opacity: 0.65,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4,
    });
    const specCars = new THREE.InstancedMesh(specBodyGeo, specCarMat, specCarCount);
    const specCabs = new THREE.InstancedMesh(specCabGeo, specCabMat, specCarCount);
    const specShadows = new THREE.InstancedMesh(specShadowGeo, specShadowMat, specCarCount);
    const palette = [0xdc2626, 0x2563eb, 0xeab308, 0x94a3b8, 0x16a34a, 0x1e293b];
    const specPlaced: Array<{ x: number; z: number }> = [];
    let sPlaced = 0;
    for (let k = 0; k < specCarCount * 3 && sPlaced < specCarCount; k++) {
      const s = spline.samples[(k * 7) % spline.samples.length];
      const cx = s.x + s.rx * (spline.halfWidth + 11.5);
      const cz = s.z + s.rz * (spline.halfWidth + 11.5);
      if (cz < minZ - 20 && Math.abs(cx - centerX) < 66) continue;
      let tooClose = false;
      for (let j = 0; j < spline.samples.length; j += 4) {
        const sj = spline.samples[j];
        if ((cx - sj.x) ** 2 + (cz - sj.z) ** 2 < (spline.halfWidth + 8.5) ** 2) {
          tooClose = true;
          break;
        }
      }
      if (!tooClose) {
        for (const p of specPlaced) {
          if ((cx - p.x) ** 2 + (cz - p.z) ** 2 < 6.5 * 6.5) {
            tooClose = true;
            break;
          }
        }
      }
      if (tooClose) continue;
      specPlaced.push({ x: cx, z: cz });
      const cy = sampleTerrainY(spline, cx, cz, track.theme);
      const rot = -Math.atan2(s.tz, s.tx) + Math.PI / 2;
      dummy.position.set(cx, cy + 0.05, cz);
      dummy.rotation.set(0, rot, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      specShadows.setMatrixAt(sPlaced, dummy.matrix);

      dummy.position.set(cx, cy + 0.56, cz);
      dummy.updateMatrix();
      specCars.setMatrixAt(sPlaced, dummy.matrix);
      color.setHex(palette[sPlaced % palette.length]);
      specCars.setColorAt(sPlaced, color);

      dummy.position.set(cx, cy + 1.24, cz);
      dummy.updateMatrix();
      specCabs.setMatrixAt(sPlaced, dummy.matrix);
      sPlaced++;
    }
    specCars.count = sPlaced;
    specCabs.count = sPlaced;
    specShadows.count = sPlaced;
    specCars.castShadow = true;
    specCars.receiveShadow = true;
    specCabs.castShadow = true;
    specCars.computeBoundingSphere();
    specCabs.computeBoundingSphere();
    specShadows.computeBoundingSphere();
    group.add(specShadows, specCars, specCabs);
  } else if (track.theme === 'drift_academy') {
    // Wide concrete-asphalt Drift Academy pad + slalom cone rings + perimeter banner fence
    const padFloor = new THREE.Mesh(
      new THREE.PlaneGeometry(span * 1.4, span * 1.4),
      new THREE.MeshStandardMaterial({
        map: textures.parkingMap,
        color: 0x3b4250,
        roughness: 0.88,
        polygonOffset: true,
        polygonOffsetFactor: 3,
        polygonOffsetUnits: 3,
      }),
    );
    padFloor.rotation.x = -Math.PI / 2;
    padFloor.position.set(centerX, -0.14, centerZ);
    padFloor.receiveShadow = true;
    group.add(padFloor);

    // Practice circle markings
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xf59e0b,
      side: THREE.DoubleSide,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    });
    for (const [rx, rz] of [
      [0, -85],
      [95, -75],
      [-95, -75],
    ]) {
      const circleRing = new THREE.Mesh(new THREE.RingGeometry(15.5, 17.0, 36), ringMat);
      circleRing.rotation.x = -Math.PI / 2;
      circleRing.position.set(rx, 0.09, rz);
      group.add(circleRing);
    }

    // Orange safety cones around Academy edges
    const coneGeo = new THREE.ConeGeometry(0.42, 0.95, 8);
    const coneMat = new THREE.MeshStandardMaterial({ color: 0xf97316, roughness: 0.5 });
    const coneStep = 4;
    const coneCount = Math.floor(spline.samples.length / coneStep) * 2;
    const cones = new THREE.InstancedMesh(coneGeo, coneMat, coneCount);
    let cIdx = 0;
    for (let i = 0; i < spline.samples.length; i += coneStep) {
      const s = spline.samples[i];
      for (const side of [-1, 1]) {
        const railPt = side < 0 ? spline.leftRail[i] : spline.rightRail[i];
        dummy.position.set(railPt.x, s.y + 0.48, railPt.z);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        cones.setMatrixAt(cIdx++, dummy.matrix);
      }
    }
    cones.count = cIdx;
    cones.castShadow = true;
    cones.computeBoundingSphere();
    group.add(cones);

    // Instructor Observation Tower with Amber Roof Trim on Drift Academy Pad (kept clear of track)
    const boothGrp = new THREE.Group();
    let boothX = centerX + 44;
    let boothZ = centerZ + 12;
    const boothClearSq = (spline.halfWidth + 14) * (spline.halfWidth + 14);
    for (let stepPush = 0; stepPush < 10; stepPush++) {
      let overlapsTrack = false;
      for (let j = 0; j < spline.samples.length; j += 3) {
        const sj = spline.samples[j];
        if ((boothX - sj.x) ** 2 + (boothZ - sj.z) ** 2 < boothClearSq) {
          overlapsTrack = true;
          break;
        }
      }
      if (!overlapsTrack) break;
      boothX += 10;
      boothZ += 6;
    }
    boothGrp.position.set(boothX, -0.14, boothZ);
    const bBase = new THREE.Mesh(
      new THREE.BoxGeometry(7, 4.5, 5.5),
      new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.75 }),
    );
    bBase.position.y = 2.25;
    const bGlass = new THREE.Mesh(
      new THREE.BoxGeometry(7.6, 2.4, 6.1),
      new THREE.MeshStandardMaterial({ color: 0x0f172a, emissive: 0x38bdf8, emissiveIntensity: 0.35, metalness: 0.7, roughness: 0.2 }),
    );
    bGlass.position.y = 5.4;
    const bRoof = new THREE.Mesh(
      new THREE.BoxGeometry(8.2, 0.5, 6.6),
      new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.4 }),
    );
    bRoof.position.y = 6.8;
    boothGrp.add(bBase, bGlass, bRoof);
    group.add(boothGrp);
  }

  // 5. Drift Arena Obstacles (Near-Miss Multiplier Targets!)
  if (track.obstacles.length > 0) {
    for (const obs of track.obstacles) {
      const obsMat = new THREE.MeshStandardMaterial({
        color:
          obs.kind === 'container'
            ? 0xd97706
            : obs.kind === 'planter'
              ? 0x475569
              : obs.kind === 'bollard'
                ? 0xef4444
                : 0x64748b,
        roughness: 0.68,
        metalness: obs.kind === 'container' ? 0.5 : 0.18,
      });

      const obsMesh =
        obs.kind === 'pillar' || obs.kind === 'bollard'
          ? new THREE.Mesh(new THREE.CylinderGeometry(obs.radius * 0.75, obs.radius * 0.85, obs.height, 14), obsMat)
          : new THREE.Mesh(new THREE.BoxGeometry(obs.radius * 1.7, obs.height, obs.radius * 1.4), obsMat);

      const baseY = track.isElevatedZelbet ? 48 : 0;
      obsMesh.position.set(obs.x, baseY + obs.height * 0.5, obs.z);
      obsMesh.castShadow = true;
      obsMesh.receiveShadow = true;
      group.add(obsMesh);

      const ring = new THREE.Mesh(
        new THREE.RingGeometry(obs.radius + 0.6, obs.radius + 1.25, 24),
        new THREE.MeshBasicMaterial({
          color: 0xf59e0b,
          side: THREE.DoubleSide,
          transparent: true,
          opacity: 0.78,
          depthWrite: false,
          polygonOffset: true,
          polygonOffsetFactor: -4,
          polygonOffsetUnits: -4,
        }),
      );
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(obs.x, baseY + 0.11, obs.z);
      group.add(ring);
    }
  }

  // 6. Rich Ambient Atmospheric Particles (water mist, snow, pollen, embers, drizzle, sunlit dust)
  const particleCount =
    track.theme === 'tatry_alpine' || track.theme === 'katowice_night'
      ? 620
      : track.theme === 'coastal_hel' || track.theme === 'mazury_lake'
        ? 480
        : 380;
  const pHalfSpan = Math.min(280, Math.max(150, span * 0.35));
  const pMinY = track.isElevatedZelbet ? 38 : 0.4;
  const pMaxY = track.isElevatedZelbet ? 86 : 44;
  const pPos = new Float32Array(particleCount * 3);
  const pVel = new Float32Array(particleCount * 3);

  let pColor = 0xfef3c7;
  let pSize = 1.65;
  let pOpacity = 0.52;
  let vxBase = 1.8;
  let vyBase = 0.35;
  let vzBase = 0.9;

  if (track.theme === 'coastal_hel' || track.theme === 'mazury_lake') {
    pColor = 0xe0f2fe; // Sea mist / lake water spray
    pSize = 2.4;
    pOpacity = 0.44;
    vxBase = 4.2;
    vyBase = 0.28;
    vzBase = 1.6;
  } else if (track.theme === 'tatry_alpine') {
    pColor = 0xf8fafc; // Crisp falling alpine snow
    pSize = 2.1;
    pOpacity = 0.72;
    vxBase = 2.0;
    vyBase = -4.2;
    vzBase = 0.8;
  } else if (track.theme === 'bieszczady') {
    pColor = 0xfdba74; // Warm drifting autumn leaves / pollen
    pSize = 2.0;
    pOpacity = 0.62;
    vxBase = 2.6;
    vyBase = -1.6;
    vzBase = 1.4;
  } else if (track.theme === 'katowice_night') {
    pColor = 0xbae6fd; // Night drizzle / neon bokeh mist
    pSize = 1.5;
    pOpacity = 0.46;
    vxBase = 1.2;
    vyBase = -7.5;
    vzBase = 0.6;
  } else if (track.isElevatedZelbet) {
    pColor = 0xfbbf24; // Golden concrete dust & embers
    pSize = 2.2;
    pOpacity = 0.54;
    vxBase = 2.4;
    vyBase = 1.4;
    vzBase = 1.1;
  }

  for (let i = 0; i < particleCount; i++) {
    const idx = i * 3;
    pPos[idx] = centerX + (Math.random() * 2 - 1) * pHalfSpan;
    pPos[idx + 1] = pMinY + Math.random() * (pMaxY - pMinY);
    pPos[idx + 2] = centerZ + (Math.random() * 2 - 1) * pHalfSpan;
    pVel[idx] = vxBase + (Math.random() - 0.5) * 2.2;
    pVel[idx + 1] = vyBase + (Math.random() - 0.5) * 1.1;
    pVel[idx + 2] = vzBase + (Math.random() - 0.5) * 2.2;
  }

  const pGeo = new THREE.BufferGeometry();
  pGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3));
  const pTex = createSoftParticleTexture();
  const pMat = new THREE.PointsMaterial({
    map: pTex,
    color: pColor,
    size: pSize,
    transparent: true,
    opacity: pOpacity,
    depthWrite: false,
    sizeAttenuation: true,
    blending: THREE.AdditiveBlending,
  });
  const pPoints = new THREE.Points(pGeo, pMat);
  pPoints.frustumCulled = false;
  group.add(pPoints);
  group.userData.ambientParticles = {
    points: pPoints,
    velocities: pVel,
    texture: pTex,
    centerX,
    centerZ,
    halfSpan: pHalfSpan,
    minY: pMinY,
    maxY: pMaxY,
  };
  group.userData.extraTextures = extraTextures;
  group.userData.extraMaterials = extraMaterials;
  group.userData.shaderTimeUniforms = shaderTimeUniforms;

  return group;
}

export function buildTrainingRacingLineMesh(spline: TrackSpline): THREE.Mesh {
  const samples = spline.samples;
  const n = samples.length;
  const ribbonHalfW = 0.85;

  const positions: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  const peakCurvs = new Float32Array(n + 1);

  for (let i = 0; i <= n; i++) {
    const idx = i % n;
    const s = samples[idx];
    let aheadCurv = 0;
    for (let k = 0; k <= 9; k++) {
      aheadCurv = Math.max(aheadCurv, Math.abs(samples[(idx + k) % n].curvature));
    }
    peakCurvs[i] = aheadCurv;

    // Shift racing line gently toward corner inside apex
    const apexShift = Math.max(-spline.halfWidth * 0.42, Math.min(spline.halfWidth * 0.42, s.curvature * 18));
    const cx = s.x + s.rx * apexShift;
    const cz = s.z + s.rz * apexShift;

    // Base color: blue cruising line, transitioning to orange/red in braking zones
    let r = 0.16;
    let g = 0.65;
    let b = 0.98;
    if (aheadCurv >= 0.19) {
      r = 0.96;
      g = 0.24;
      b = 0.18;
    } else if (aheadCurv >= 0.09) {
      r = 0.98;
      g = 0.56;
      b = 0.09;
    }

    positions.push(cx - s.rx * ribbonHalfW, s.y + 0.115, cz - s.rz * ribbonHalfW);
    colors.push(r, g, b);
    positions.push(cx + s.rx * ribbonHalfW, s.y + 0.115, cz + s.rz * ribbonHalfW);
    colors.push(r, g, b);

    if (i < n) {
      const a = i * 2;
      const bIdx = i * 2 + 1;
      const c = (i + 1) * 2;
      const d = (i + 1) * 2 + 1;
      indices.push(a, bIdx, c, bIdx, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();

  const mat = new THREE.MeshBasicMaterial({
    vertexColors: true,
    transparent: true,
    opacity: 0.78,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.userData.peakCurvs = peakCurvs;
  mesh.userData.sampleCount = n;
  return mesh;
}

/**
 * Dynamically recolors the racing line ribbon ahead of the player:
 * Blue (safe throttle) -> Orange (braking zone) -> Red (too fast / late braking).
 */
export function updateDynamicRacingLineColors(
  mesh: THREE.Mesh,
  playerSampleIndex: number,
  playerSpeedMs: number,
): void {
  const colorAttr = mesh.geometry.getAttribute('color') as THREE.BufferAttribute | undefined;
  const peakCurvs = mesh.userData.peakCurvs as Float32Array | undefined;
  const n = (mesh.userData.sampleCount as number) || 0;
  if (!colorAttr || !peakCurvs || n <= 0) return;

  const speedKmh = playerSpeedMs * 3.6;
  const arr = colorAttr.array as Float32Array;
  const windowAhead = 46;

  for (let offset = -4; offset <= windowAhead; offset++) {
    const i = ((playerSampleIndex + offset) % n + n) % n;
    const curv = peakCurvs[i];
    // Estimate ideal safe speed for this curvature
    const idealKmh = curv >= 0.24 ? 72 : curv >= 0.14 ? 112 : curv >= 0.08 ? 162 : 340;
    const distNorm = Math.max(0, 1 - Math.max(0, offset) / windowAhead);

    let r = 0.14;
    let g = 0.64;
    let b = 0.99;

    if (curv >= 0.08) {
      const overspeed = (speedKmh - idealKmh) / Math.max(24, idealKmh * 0.4);
      if (overspeed > 0.25 && distNorm > 0.22) {
        // Too late / too fast -> bright red pulsing slightly by proximity
        const t = Math.min(1, overspeed * 0.8 + distNorm * 0.25);
        r = 0.98 * t + 0.96 * (1 - t);
        g = 0.14 * t + 0.52 * (1 - t);
        b = 0.14 * t + 0.08 * (1 - t);
      } else if (overspeed > -0.18 || curv >= 0.16) {
        // Braking / lift-off zone -> orange
        const blend = Math.max(0, Math.min(1, (overspeed + 0.25) * 1.4 + (curv >= 0.19 ? 0.35 : 0)));
        r = 0.14 + (0.98 - 0.14) * blend;
        g = 0.64 + (0.55 - 0.64) * blend;
        b = 0.99 + (0.08 - 0.99) * blend;
      }
    }

    const base = i * 6;
    arr[base] = r;
    arr[base + 1] = g;
    arr[base + 2] = b;
    arr[base + 3] = r;
    arr[base + 4] = g;
    arr[base + 5] = b;
    if (i === 0) {
      const endBase = n * 6;
      arr[endBase] = r;
      arr[endBase + 1] = g;
      arr[endBase + 2] = b;
      arr[endBase + 3] = r;
      arr[endBase + 4] = g;
      arr[endBase + 5] = b;
    }
  }
  colorAttr.needsUpdate = true;
}
