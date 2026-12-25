import * as THREE from 'three';

export interface ProceduralTexturePack {
  asphaltMap: THREE.CanvasTexture;
  asphaltBumpMap: THREE.CanvasTexture;
  zelbetDeckMap: THREE.CanvasTexture;
  parkingMap: THREE.CanvasTexture;
  concreteWallMap: THREE.CanvasTexture;
  concreteBumpMap: THREE.CanvasTexture;
  startLineMap: THREE.CanvasTexture;
  shadowDiscMap: THREE.CanvasTexture;
  lightPoolMap: THREE.CanvasTexture;
  terrainGrassMap: THREE.CanvasTexture;
  terrainGrassBumpMap: THREE.CanvasTexture;
  terrainSandMap: THREE.CanvasTexture;
  terrainUrbanMap: THREE.CanvasTexture;
  waterMap: THREE.CanvasTexture;
  waterBumpMap: THREE.CanvasTexture;
  brakeBoardMap: THREE.CanvasTexture;
  chevronSignMap: THREE.CanvasTexture;
  highwaySignMap: THREE.CanvasTexture;
  dispose: () => void;
}

// Deterministic fast PRNG so procedural textures look sharp and consistent every reload
function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function createProceduralTextures(renderer: THREE.WebGLRenderer): ProceduralTexturePack {
  const maxAniso = renderer.capabilities.getMaxAnisotropy();

  const configureColorTex = (canvas: HTMLCanvasElement, repeatX = 1, repeatY = 1) => {
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeatX, repeatY);
    tex.anisotropy = maxAniso;
    return tex;
  };

  const configureLinearTex = (canvas: HTMLCanvasElement, repeatX = 1, repeatY = 1) => {
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.NoColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeatX, repeatY);
    tex.anisotropy = maxAniso;
    return tex;
  };

  // 1. High-detail Asphalt Road Albedo + Linear Bump Map
  const randA = mulberry32(101);
  const asphaltCanvas = document.createElement('canvas');
  asphaltCanvas.width = 512;
  asphaltCanvas.height = 512;
  const actx = asphaltCanvas.getContext('2d')!;
  actx.fillStyle = '#2a2f38';
  actx.fillRect(0, 0, 512, 512);

  // Subtle dusty shoulder edges & rubberized twin racing lanes
  const edgeGradL = actx.createLinearGradient(0, 0, 68, 0);
  edgeGradL.addColorStop(0, 'rgba(110, 102, 86, 0.32)');
  edgeGradL.addColorStop(1, 'rgba(42, 47, 56, 0)');
  actx.fillStyle = edgeGradL;
  actx.fillRect(0, 0, 68, 512);

  const edgeGradR = actx.createLinearGradient(444, 0, 512, 0);
  edgeGradR.addColorStop(0, 'rgba(42, 47, 56, 0)');
  edgeGradR.addColorStop(1, 'rgba(110, 102, 86, 0.32)');
  actx.fillStyle = edgeGradR;
  actx.fillRect(444, 0, 68, 512);

  // Smooth darkened rubber grooves
  for (const laneCenter of [126, 386]) {
    const lg = actx.createLinearGradient(laneCenter - 66, 0, laneCenter + 66, 0);
    lg.addColorStop(0, 'rgba(10, 12, 16, 0)');
    lg.addColorStop(0.5, 'rgba(10, 12, 16, 0.48)');
    lg.addColorStop(1, 'rgba(10, 12, 16, 0)');
    actx.fillStyle = lg;
    actx.fillRect(laneCenter - 66, 0, 132, 512);
  }

  // Subtle center oil/wear shadow
  const cg = actx.createLinearGradient(210, 0, 302, 0);
  cg.addColorStop(0, 'rgba(12, 14, 18, 0)');
  cg.addColorStop(0.5, 'rgba(12, 14, 18, 0.24)');
  cg.addColorStop(1, 'rgba(12, 14, 18, 0)');
  actx.fillStyle = cg;
  actx.fillRect(210, 0, 92, 512);

  // Multi-scale subtle mineral aggregate grain (realistic smooth dark tarmac)
  for (let i = 0; i < 9500; i++) {
    const x = randA() * 512;
    const y = randA() * 512;
    const sz = randA() > 0.9 ? 2 : 1;
    const v = 34 + Math.floor(randA() * 20);
    actx.fillStyle = `rgb(${v},${v + 2},${v + 4})`;
    actx.fillRect(x, y, sz, sz);
  }

  // Tar-sealed transverse joints & hairline patches
  actx.strokeStyle = 'rgba(14, 16, 22, 0.58)';
  actx.lineWidth = 2;
  for (let s = 32; s < 512; s += 128) {
    actx.beginPath();
    actx.moveTo(18, s);
    actx.bezierCurveTo(170, s + (randA() - 0.5) * 10, 340, s + (randA() - 0.5) * 10, 494, s + 2);
    actx.stroke();
  }
  // Longitudinal repair seam
  actx.strokeStyle = 'rgba(18, 20, 26, 0.42)';
  actx.beginPath();
  actx.moveTo(148, 0);
  actx.lineTo(152, 512);
  actx.moveTo(364, 0);
  actx.lineTo(360, 512);
  actx.stroke();

  // Crisp worn white edge markings & Polish center dashed line
  actx.fillStyle = '#e8edf3';
  actx.fillRect(14, 0, 9, 512);
  actx.fillRect(489, 0, 9, 512);
  actx.fillStyle = '#dde5ee';
  actx.fillRect(252, 22, 8, 186);
  actx.fillRect(252, 278, 8, 186);

  // Subtle weathered tire scuff dashes across road lines
  actx.fillStyle = 'rgba(20, 22, 28, 0.22)';
  for (let i = 0; i < 40; i++) {
    actx.fillRect(12 + randA() * 14, randA() * 512, 4, 14);
    actx.fillRect(486 + randA() * 14, randA() * 512, 4, 14);
  }

  // Asphalt Bump Map (smooth fine linear grayscale)
  const randAB = mulberry32(102);
  const asphaltBumpCanvas = document.createElement('canvas');
  asphaltBumpCanvas.width = 256;
  asphaltBumpCanvas.height = 256;
  const abctx = asphaltBumpCanvas.getContext('2d')!;
  abctx.fillStyle = '#808080';
  abctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 7500; i++) {
    const v = 114 + Math.floor(randAB() * 28);
    abctx.fillStyle = `rgb(${v},${v},${v})`;
    abctx.fillRect(randAB() * 256, randAB() * 256, 1, 1);
  }
  abctx.strokeStyle = '#525252';
  abctx.lineWidth = 2;
  for (let s = 16; s < 256; s += 64) {
    abctx.beginPath();
    abctx.moveTo(0, s);
    abctx.lineTo(256, s + 2);
    abctx.stroke();
  }

  // 2. Wielka Płyta Żelbet Concrete Deck Texture (slabs, anchors, rebar wear & hazard stripes)
  const randZ = mulberry32(202);
  const zelbetCanvas = document.createElement('canvas');
  zelbetCanvas.width = 512;
  zelbetCanvas.height = 512;
  const zctx = zelbetCanvas.getContext('2d')!;
  zctx.fillStyle = '#6f7782';
  zctx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 7500; i++) {
    const v = 86 + Math.floor(randZ() * 52);
    zctx.fillStyle = `rgb(${v},${v + 2},${v + 5})`;
    zctx.fillRect(randZ() * 512, randZ() * 512, 3, 3);
  }
  // Soft oil/tire darkening
  for (const laneCenter of [128, 384]) {
    const lg = zctx.createLinearGradient(laneCenter - 55, 0, laneCenter + 55, 0);
    lg.addColorStop(0, 'rgba(20, 22, 26, 0)');
    lg.addColorStop(0.5, 'rgba(20, 22, 26, 0.28)');
    lg.addColorStop(1, 'rgba(20, 22, 26, 0)');
    zctx.fillStyle = lg;
    zctx.fillRect(laneCenter - 55, 0, 110, 512);
  }
  // Precast slab joints
  zctx.strokeStyle = '#2e333c';
  zctx.lineWidth = 4;
  zctx.strokeRect(24, 2, 464, 254);
  zctx.strokeRect(24, 256, 464, 254);
  zctx.beginPath();
  zctx.moveTo(256, 0);
  zctx.lineTo(256, 512);
  zctx.stroke();
  // Crane lifting eye sockets
  zctx.fillStyle = '#262b32';
  for (const px of [64, 212, 300, 448]) {
    for (const py of [48, 208, 304, 464]) {
      zctx.fillRect(px, py, 10, 10);
      zctx.fillStyle = '#8b94a0';
      zctx.fillRect(px + 1, py + 1, 8, 2);
      zctx.fillStyle = '#262b32';
    }
  }
  // Amber/obsidian construction edge hazard strip
  for (let y = 0; y < 512; y += 32) {
    zctx.fillStyle = (y / 32) % 2 === 0 ? '#f59e0b' : '#181a1f';
    zctx.fillRect(0, y, 22, 32);
    zctx.fillRect(490, y, 22, 32);
  }
  // Subtle center warning arrows painted on slab
  zctx.fillStyle = 'rgba(245, 158, 11, 0.25)';
  zctx.fillRect(253, 30, 6, 160);
  zctx.fillRect(253, 290, 6, 160);

  // 3. Parking Drift Asphalt (donut rubber arcs, bay markings & subtle surface cracks)
  const randP = mulberry32(303);
  const parkCanvas = document.createElement('canvas');
  parkCanvas.width = 512;
  parkCanvas.height = 512;
  const pctx = parkCanvas.getContext('2d')!;
  pctx.fillStyle = '#262b33';
  pctx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 6500; i++) {
    const v = 30 + Math.floor(randP() * 34);
    pctx.fillStyle = `rgb(${v},${v + 2},${v + 5})`;
    pctx.fillRect(randP() * 512, randP() * 512, 2, 2);
  }
  // Layered tire drift arcs
  pctx.strokeStyle = 'rgba(10, 12, 16, 0.42)';
  pctx.lineWidth = 8;
  pctx.beginPath();
  pctx.arc(170, 240, 76, 0, Math.PI * 1.45);
  pctx.stroke();
  pctx.lineWidth = 5;
  pctx.beginPath();
  pctx.arc(345, 160, 62, Math.PI * 0.4, Math.PI * 1.6);
  pctx.stroke();
  // Crisp yellow bay lines & amber clipping center stripe
  pctx.fillStyle = '#eab308';
  for (let y = 0; y < 512; y += 128) {
    pctx.fillRect(8, y, 56, 5);
    pctx.fillRect(448, y, 56, 5);
  }
  pctx.fillStyle = '#f97316';
  pctx.fillRect(253, 0, 6, 512);

  // 4. Concrete Wielka Płyta Building Facade (balconies, varied windows, weathering gradients)
  const randW = mulberry32(404);
  const wallCanvas = document.createElement('canvas');
  wallCanvas.width = 512;
  wallCanvas.height = 512;
  const wctx = wallCanvas.getContext('2d')!;
  wctx.fillStyle = '#737a85';
  wctx.fillRect(0, 0, 512, 512);
  // Subtle vertical grime streaks
  for (let i = 0; i < 64; i++) {
    const gx = randW() * 512;
    const gg = wctx.createLinearGradient(0, 0, 0, 512);
    gg.addColorStop(0, 'rgba(30, 34, 42, 0.22)');
    gg.addColorStop(0.5, 'rgba(30, 34, 42, 0.04)');
    gg.addColorStop(1, 'rgba(20, 24, 30, 0.28)');
    wctx.fillStyle = gg;
    wctx.fillRect(gx, 0, 6 + randW() * 14, 512);
  }
  wctx.strokeStyle = '#3f4550';
  wctx.lineWidth = 3;
  for (let y = 0; y < 512; y += 64) {
    for (let x = 0; x < 512; x += 64) {
      wctx.strokeRect(x, y, 64, 64);
      // Window recess frame
      wctx.fillStyle = '#2b313c';
      wctx.fillRect(x + 12, y + 12, 40, 34);
      // Varied interior lighting: warm tungsten, cool TV glow, dark curtain
      const roll = randW();
      if (roll > 0.72) {
        wctx.fillStyle = '#f3c669';
      } else if (roll > 0.58) {
        wctx.fillStyle = '#93c5fd';
      } else if (roll > 0.45) {
        wctx.fillStyle = '#cbd5e1';
      } else {
        wctx.fillStyle = '#18212e';
      }
      wctx.fillRect(x + 15, y + 15, 34, 28);
      // Window mullions
      wctx.fillStyle = '#2b313c';
      wctx.fillRect(x + 31, y + 15, 2, 28);
      // Balcony ledge below half the windows
      if ((x / 64 + y / 64) % 2 === 0) {
        wctx.fillStyle = '#525965';
        wctx.fillRect(x + 8, y + 46, 48, 8);
        wctx.fillStyle = '#333a45';
        wctx.fillRect(x + 8, y + 46, 48, 2);
      }
    }
  }

  // Concrete Linear Bump Map
  const randCB = mulberry32(405);
  const concBumpCanvas = document.createElement('canvas');
  concBumpCanvas.width = 256;
  concBumpCanvas.height = 256;
  const cbctx = concBumpCanvas.getContext('2d')!;
  cbctx.fillStyle = '#808080';
  cbctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 6500; i++) {
    const v = 95 + Math.floor(randCB() * 70);
    cbctx.fillStyle = `rgb(${v},${v},${v})`;
    cbctx.fillRect(randCB() * 256, randCB() * 256, 3, 3);
  }
  cbctx.strokeStyle = '#303030';
  cbctx.lineWidth = 3;
  for (let y = 0; y < 256; y += 64) {
    cbctx.strokeRect(0, y, 256, 64);
  }

  // 5. Checkered Start/Finish Line with crisp amber trim
  const startCanvas = document.createElement('canvas');
  startCanvas.width = 512;
  startCanvas.height = 96;
  const sctx = startCanvas.getContext('2d')!;
  for (let y = 0; y < 4; y++) {
    for (let x = 0; x < 24; x++) {
      sctx.fillStyle = (x + y) % 2 === 0 ? '#f8fafc' : '#0f172a';
      sctx.fillRect((x * 512) / 24, 12 + y * 18, 512 / 24 + 1, 18);
    }
  }
  sctx.fillStyle = '#f59e0b';
  sctx.fillRect(0, 0, 512, 8);
  sctx.fillRect(0, 88, 512, 8);

  // 6. Soft Radial Contact Shadow Disc
  const shCanvas = document.createElement('canvas');
  shCanvas.width = 128;
  shCanvas.height = 128;
  const shctx = shCanvas.getContext('2d')!;
  const grad = shctx.createRadialGradient(64, 64, 10, 64, 64, 62);
  grad.addColorStop(0, 'rgba(0,0,0,0.78)');
  grad.addColorStop(0.55, 'rgba(0,0,0,0.36)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  shctx.fillStyle = grad;
  shctx.fillRect(0, 0, 128, 128);

  // 6b. Soft Warm Radial Light Pool (for streetlamps & parking floodlights)
  const lpCanvas = document.createElement('canvas');
  lpCanvas.width = 128;
  lpCanvas.height = 128;
  const lpctx = lpCanvas.getContext('2d')!;
  const lgrad = lpctx.createRadialGradient(64, 64, 4, 64, 64, 62);
  lgrad.addColorStop(0, 'rgba(255, 224, 145, 0.55)');
  lgrad.addColorStop(0.45, 'rgba(251, 191, 36, 0.22)');
  lgrad.addColorStop(1, 'rgba(251, 191, 36, 0)');
  lpctx.fillStyle = lgrad;
  lpctx.fillRect(0, 0, 128, 128);

  // 7. Rich Layered Grass / Soil / Clover / Wildflower Meadow Texture (512x512)
  const randG = mulberry32(505);
  const grassCanvas = document.createElement('canvas');
  grassCanvas.width = 512;
  grassCanvas.height = 512;
  const gctx = grassCanvas.getContext('2d')!;
  gctx.fillStyle = '#365a2f';
  gctx.fillRect(0, 0, 512, 512);
  // Broad tonal soil, moss, clover & sunlit meadow patches
  for (let i = 0; i < 240; i++) {
    const r = randG();
    gctx.fillStyle =
      r > 0.62
        ? 'rgba(84, 126, 58, 0.28)'
        : r > 0.28
          ? 'rgba(30, 58, 28, 0.30)'
          : 'rgba(92, 74, 48, 0.22)'; // earthy soil patch
    gctx.beginPath();
    gctx.ellipse(
      randG() * 512,
      randG() * 512,
      14 + randG() * 34,
      10 + randG() * 24,
      randG() * Math.PI,
      0,
      Math.PI * 2,
    );
    gctx.fill();
  }
  // Fine directional grass blades (thousands of crisp tilted strokes)
  for (let i = 0; i < 16000; i++) {
    const x = randG() * 512;
    const y = randG() * 512;
    const h = 3 + randG() * 5;
    const r = randG();
    gctx.fillStyle = r > 0.68 ? '#558742' : r > 0.32 ? '#3d6b34' : '#254422';
    gctx.fillRect(x, y, 2, h);
  }
  // Tiny pebbles, dry golden thatch, clover & meadow wildflowers
  for (let i = 0; i < 900; i++) {
    const r = randG();
    gctx.fillStyle =
      r > 0.90
        ? '#e7dfc0' // white/cream wildflower
        : r > 0.80
          ? '#d6b44c' // golden dandelion / dry blade
          : r > 0.45
            ? '#748a46' // sunlit thatch
            : '#5c523b'; // earthy pebble / soil grain
    gctx.fillRect(randG() * 512, randG() * 512, r > 0.80 ? 3 : 4, r > 0.80 ? 3 : 2);
  }

  // Grass Linear Bump Map (256x256 with directional tuft ridges)
  const randGB = mulberry32(506);
  const grassBumpCanvas = document.createElement('canvas');
  grassBumpCanvas.width = 256;
  grassBumpCanvas.height = 256;
  const gbctx = grassBumpCanvas.getContext('2d')!;
  gbctx.fillStyle = '#808080';
  gbctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 110; i++) {
    const v = 96 + Math.floor(randGB() * 64);
    gbctx.fillStyle = `rgba(${v},${v},${v},0.35)`;
    gbctx.beginPath();
    gbctx.arc(randGB() * 256, randGB() * 256, 8 + randGB() * 14, 0, Math.PI * 2);
    gbctx.fill();
  }
  for (let i = 0; i < 9200; i++) {
    const v = 72 + Math.floor(randGB() * 116);
    gbctx.fillStyle = `rgb(${v},${v},${v})`;
    gbctx.fillRect(randGB() * 256, randGB() * 256, 2, 4);
  }

  // 8. Wind-Rippled Baltic Sand Texture
  const randS = mulberry32(606);
  const sandCanvas = document.createElement('canvas');
  sandCanvas.width = 256;
  sandCanvas.height = 256;
  const ndctx = sandCanvas.getContext('2d')!;
  ndctx.fillStyle = '#d7c08e';
  ndctx.fillRect(0, 0, 256, 256);
  for (let y = 0; y < 256; y += 16) {
    ndctx.fillStyle = 'rgba(255, 245, 214, 0.22)';
    ndctx.fillRect(0, y, 256, 5);
    ndctx.fillStyle = 'rgba(154, 125, 74, 0.16)';
    ndctx.fillRect(0, y + 6, 256, 4);
  }
  for (let i = 0; i < 3600; i++) {
    ndctx.fillStyle = randS() > 0.5 ? '#e6d3a5' : '#b79d68';
    ndctx.fillRect(randS() * 256, randS() * 256, 4, 2);
  }

  // 9. Tiled Urban Concrete / Courtyard Pavers Texture
  const randU = mulberry32(707);
  const urbanCanvas = document.createElement('canvas');
  urbanCanvas.width = 256;
  urbanCanvas.height = 256;
  const uctx = urbanCanvas.getContext('2d')!;
  uctx.fillStyle = '#363c46';
  uctx.fillRect(0, 0, 256, 256);
  uctx.strokeStyle = '#232730';
  uctx.lineWidth = 2;
  for (let y = 0; y < 256; y += 32) {
    for (let x = 0; x < 256; x += 32) {
      uctx.fillStyle = `rgb(${50 + Math.floor(randU() * 14)}, ${55 + Math.floor(randU() * 14)}, ${64 + Math.floor(randU() * 14)})`;
      uctx.fillRect(x, y, 32, 32);
      uctx.strokeRect(x, y, 32, 32);
    }
  }
  for (let i = 0; i < 2200; i++) {
    const v = 42 + Math.floor(randU() * 34);
    uctx.fillStyle = `rgb(${v},${v + 2},${v + 6})`;
    uctx.fillRect(randU() * 256, randU() * 256, 3, 3);
  }

  // 10. Layered Deep/Shallow Water Texture with Caustic Web & Crisp Wave Crests (512x512)
  const randWt = mulberry32(808);
  const waterCanvas = document.createElement('canvas');
  waterCanvas.width = 512;
  waterCanvas.height = 512;
  const wtctx = waterCanvas.getContext('2d')!;
  wtctx.fillStyle = '#0a5272';
  wtctx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 280; i++) {
    const r = randWt();
    wtctx.fillStyle =
      r > 0.56
        ? 'rgba(20, 138, 178, 0.24)'
        : r > 0.24
          ? 'rgba(5, 52, 78, 0.26)'
          : 'rgba(56, 189, 212, 0.14)';
    wtctx.beginPath();
    wtctx.ellipse(
      randWt() * 512,
      randWt() * 512,
      26 + randWt() * 44,
      7 + randWt() * 12,
      (randWt() - 0.5) * 0.25,
      0,
      Math.PI * 2,
    );
    wtctx.fill();
  }
  // Caustic ripple arcs
  wtctx.lineWidth = 2;
  for (let i = 0; i < 340; i++) {
    const cx = randWt() * 512;
    const cy = randWt() * 512;
    const rx = 10 + randWt() * 26;
    wtctx.strokeStyle = randWt() > 0.45 ? 'rgba(125, 218, 246, 0.24)' : 'rgba(224, 247, 255, 0.18)';
    wtctx.beginPath();
    wtctx.ellipse(cx, cy, rx, rx * 0.34, 0, 0, Math.PI * 2);
    wtctx.stroke();
  }
  // Fine glistening wave crests & whitecaps
  for (let i = 0; i < 1800; i++) {
    const r = randWt();
    wtctx.fillStyle =
      r > 0.88
        ? 'rgba(240, 250, 255, 0.52)'
        : r > 0.45
          ? 'rgba(92, 198, 232, 0.42)'
          : 'rgba(20, 128, 164, 0.45)';
    wtctx.fillRect(randWt() * 512, randWt() * 512, 12 + randWt() * 22, r > 0.88 ? 2.5 : 2);
  }

  // 10b. Water Wave Ripple Bump Map (linear 256x256 for animated specular reflections!)
  const randWB = mulberry32(809);
  const waterBumpCanvas = document.createElement('canvas');
  waterBumpCanvas.width = 256;
  waterBumpCanvas.height = 256;
  const wbctx = waterBumpCanvas.getContext('2d')!;
  wbctx.fillStyle = '#808080';
  wbctx.fillRect(0, 0, 256, 256);
  for (let y = 0; y < 256; y += 8) {
    const gradWave = wbctx.createLinearGradient(0, y, 0, y + 8);
    gradWave.addColorStop(0, '#5a5a5a');
    gradWave.addColorStop(0.5, '#c8c8c8');
    gradWave.addColorStop(1, '#5a5a5a');
    wbctx.fillStyle = gradWave;
    wbctx.fillRect(0, y, 256, 8);
  }
  for (let i = 0; i < 420; i++) {
    const v = 90 + Math.floor(randWB() * 140);
    wbctx.fillStyle = `rgba(${v},${v},${v},0.35)`;
    wbctx.beginPath();
    wbctx.ellipse(randWB() * 256, randWB() * 256, 8 + randWB() * 18, 2 + randWB() * 4, 0, 0, Math.PI * 2);
    wbctx.fill();
  }

  // 11. Braking Distance Marker Board (100m Motorsport Board)
  const bbCanvas = document.createElement('canvas');
  bbCanvas.width = 160;
  bbCanvas.height = 104;
  const bctx = bbCanvas.getContext('2d')!;
  bctx.fillStyle = '#f8fafc';
  bctx.fillRect(0, 0, 160, 104);
  bctx.strokeStyle = '#dc2626';
  bctx.lineWidth = 10;
  bctx.strokeRect(5, 5, 150, 94);
  bctx.fillStyle = '#0f172a';
  bctx.font = 'bold 48px sans-serif';
  bctx.textAlign = 'center';
  bctx.textBaseline = 'middle';
  bctx.fillText('100m', 80, 54);

  // 12. Polish U-1a / Motorsport Corner Chevron Sign
  const chCanvas = document.createElement('canvas');
  chCanvas.width = 160;
  chCanvas.height = 104;
  const chctx = chCanvas.getContext('2d')!;
  chctx.fillStyle = '#111318';
  chctx.fillRect(0, 0, 160, 104);
  chctx.strokeStyle = '#f59e0b';
  chctx.lineWidth = 16;
  chctx.beginPath();
  chctx.moveTo(30, 18);
  chctx.lineTo(78, 52);
  chctx.lineTo(30, 86);
  chctx.moveTo(78, 18);
  chctx.lineTo(126, 52);
  chctx.lineTo(78, 86);
  chctx.stroke();

  // 13. Polish A4 Green Motorway Overhead Gantry Sign
  const hwCanvas = document.createElement('canvas');
  hwCanvas.width = 512;
  hwCanvas.height = 128;
  const hctx = hwCanvas.getContext('2d')!;
  hctx.fillStyle = '#15803d';
  hctx.fillRect(0, 0, 512, 128);
  hctx.strokeStyle = '#f8fafc';
  hctx.lineWidth = 8;
  hctx.strokeRect(6, 6, 500, 116);
  hctx.fillStyle = '#dc2626';
  hctx.fillRect(28, 28, 92, 46);
  hctx.fillStyle = '#ffffff';
  hctx.font = 'bold 30px sans-serif';
  hctx.textAlign = 'center';
  hctx.textBaseline = 'middle';
  hctx.fillText('A4', 74, 52);
  hctx.font = 'bold 40px sans-serif';
  hctx.textAlign = 'left';
  hctx.fillText('WROCŁAW', 142, 54);
  hctx.font = 'bold 24px sans-serif';
  hctx.fillStyle = '#e2e8f0';
  hctx.fillText('↓   KATOWICE / KRAKÓW   ↓', 142, 96);

  const asphaltMap = configureColorTex(asphaltCanvas, 1, 1);
  const asphaltBumpMap = configureLinearTex(asphaltBumpCanvas, 2, 2);
  const zelbetDeckMap = configureColorTex(zelbetCanvas, 1, 1);
  const parkingMap = configureColorTex(parkCanvas, 1, 1);
  const concreteWallMap = configureColorTex(wallCanvas, 2, 4);
  const concreteBumpMap = configureLinearTex(concBumpCanvas, 2, 4);
  const startLineMap = configureColorTex(startCanvas, 1, 1);
  const shadowDiscMap = new THREE.CanvasTexture(shCanvas);
  const lightPoolMap = new THREE.CanvasTexture(lpCanvas);
  const terrainGrassMap = configureColorTex(grassCanvas, 42, 42);
  const terrainGrassBumpMap = configureLinearTex(grassBumpCanvas, 42, 42);
  const terrainSandMap = configureColorTex(sandCanvas, 32, 32);
  const terrainUrbanMap = configureColorTex(urbanCanvas, 38, 38);
  const waterMap = configureColorTex(waterCanvas, 26, 26);
  const waterBumpMap = configureLinearTex(waterBumpCanvas, 22, 22);
  const brakeBoardMap = configureColorTex(bbCanvas, 1, 1);
  const chevronSignMap = configureColorTex(chCanvas, 1, 1);
  const highwaySignMap = configureColorTex(hwCanvas, 1, 1);

  return {
    asphaltMap,
    asphaltBumpMap,
    zelbetDeckMap,
    parkingMap,
    concreteWallMap,
    concreteBumpMap,
    startLineMap,
    shadowDiscMap,
    lightPoolMap,
    terrainGrassMap,
    terrainGrassBumpMap,
    terrainSandMap,
    terrainUrbanMap,
    waterMap,
    waterBumpMap,
    brakeBoardMap,
    chevronSignMap,
    highwaySignMap,
    dispose: () => {
      asphaltMap.dispose();
      asphaltBumpMap.dispose();
      zelbetDeckMap.dispose();
      parkingMap.dispose();
      concreteWallMap.dispose();
      concreteBumpMap.dispose();
      startLineMap.dispose();
      shadowDiscMap.dispose();
      lightPoolMap.dispose();
      terrainGrassMap.dispose();
      terrainGrassBumpMap.dispose();
      terrainSandMap.dispose();
      terrainUrbanMap.dispose();
      waterMap.dispose();
      waterBumpMap.dispose();
      brakeBoardMap.dispose();
      chevronSignMap.dispose();
      highwaySignMap.dispose();
    },
  };
}
