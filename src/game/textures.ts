import * as THREE from 'three';

export interface ProceduralTexturePack {
  asphaltMap: THREE.CanvasTexture;
  zelbetDeckMap: THREE.CanvasTexture;
  parkingMap: THREE.CanvasTexture;
  concreteWallMap: THREE.CanvasTexture;
  startLineMap: THREE.CanvasTexture;
  shadowDiscMap: THREE.CanvasTexture;
  terrainGrassMap: THREE.CanvasTexture;
  terrainSandMap: THREE.CanvasTexture;
  terrainUrbanMap: THREE.CanvasTexture;
  waterMap: THREE.CanvasTexture;
  brakeBoardMap: THREE.CanvasTexture;
  chevronSignMap: THREE.CanvasTexture;
  dispose: () => void;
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

  // 1. Standard Asphalt Road Texture (with rubbered racing grooves, aggregate grain, tar seams & crisp lines)
  const asphaltCanvas = document.createElement('canvas');
  asphaltCanvas.width = 512;
  asphaltCanvas.height = 512;
  const actx = asphaltCanvas.getContext('2d')!;
  actx.fillStyle = '#252930';
  actx.fillRect(0, 0, 512, 512);
  actx.fillStyle = 'rgba(11, 13, 18, 0.48)';
  actx.fillRect(76, 0, 108, 512);
  actx.fillRect(328, 0, 108, 512);
  actx.fillStyle = 'rgba(64, 72, 86, 0.28)';
  actx.fillRect(0, 0, 36, 512);
  actx.fillRect(476, 0, 36, 512);
  for (let i = 0; i < 8200; i++) {
    const x = Math.random() * 512;
    const y = Math.random() * 512;
    const v = 28 + Math.floor(Math.random() * 42);
    actx.fillStyle = `rgb(${v},${v + 2},${v + 5})`;
    actx.fillRect(x, y, 2, 2);
  }
  actx.strokeStyle = 'rgba(12, 14, 18, 0.68)';
  actx.lineWidth = 2;
  for (let s = 0; s < 512; s += 128) {
    actx.beginPath();
    actx.moveTo(22, s);
    actx.lineTo(490, s + 6);
    actx.stroke();
  }
  actx.beginPath();
  actx.moveTo(132, 0);
  actx.lineTo(136, 512);
  actx.moveTo(378, 0);
  actx.lineTo(374, 512);
  actx.stroke();
  actx.fillStyle = '#f1f5f9';
  actx.fillRect(14, 0, 9, 512);
  actx.fillRect(489, 0, 9, 512);
  actx.fillStyle = '#e2e8f0';
  actx.fillRect(252, 24, 8, 198);
  actx.fillRect(252, 280, 8, 198);

  // 2. Wielka Płyta Żelbet Concrete Deck Texture
  const zelbetCanvas = document.createElement('canvas');
  zelbetCanvas.width = 512;
  zelbetCanvas.height = 512;
  const zctx = zelbetCanvas.getContext('2d')!;
  zctx.fillStyle = '#686f78';
  zctx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 6200; i++) {
    const x = Math.random() * 512;
    const y = Math.random() * 512;
    const v = 80 + Math.floor(Math.random() * 48);
    zctx.fillStyle = `rgb(${v},${v + 1},${v + 4})`;
    zctx.fillRect(x, y, 3, 3);
  }
  zctx.fillStyle = 'rgba(20, 22, 26, 0.24)';
  zctx.fillRect(92, 0, 74, 512);
  zctx.fillRect(346, 0, 74, 512);
  zctx.strokeStyle = '#333840';
  zctx.lineWidth = 4;
  zctx.strokeRect(24, 2, 464, 254);
  zctx.strokeRect(24, 256, 464, 254);
  zctx.beginPath();
  zctx.moveTo(256, 0);
  zctx.lineTo(256, 512);
  zctx.stroke();
  zctx.fillStyle = '#30353c';
  for (const px of [64, 212, 300, 448]) {
    for (const py of [48, 208, 304, 464]) {
      zctx.fillRect(px, py, 9, 9);
    }
  }
  for (let y = 0; y < 512; y += 32) {
    zctx.fillStyle = (y / 32) % 2 === 0 ? '#f59e0b' : '#181a1f';
    zctx.fillRect(0, y, 22, 32);
    zctx.fillRect(490, y, 22, 32);
  }

  // 3. Parking Drift Asphalt
  const parkCanvas = document.createElement('canvas');
  parkCanvas.width = 512;
  parkCanvas.height = 512;
  const pctx = parkCanvas.getContext('2d')!;
  pctx.fillStyle = '#252930';
  pctx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 4200; i++) {
    const x = Math.random() * 512;
    const y = Math.random() * 512;
    const v = 30 + Math.floor(Math.random() * 26);
    pctx.fillStyle = `rgb(${v},${v + 2},${v + 4})`;
    pctx.fillRect(x, y, 2, 2);
  }
  pctx.strokeStyle = 'rgba(10, 12, 16, 0.35)';
  pctx.lineWidth = 10;
  pctx.beginPath();
  pctx.arc(165, 256, 70, 0, Math.PI * 1.4);
  pctx.stroke();
  pctx.fillStyle = '#eab308';
  for (let y = 0; y < 512; y += 128) {
    pctx.fillRect(8, y, 56, 5);
    pctx.fillRect(448, y, 56, 5);
  }
  pctx.fillStyle = '#f97316';
  pctx.fillRect(253, 0, 6, 512);

  // 4. Concrete Wielka Płyta Building Facade
  const wallCanvas = document.createElement('canvas');
  wallCanvas.width = 256;
  wallCanvas.height = 256;
  const wctx = wallCanvas.getContext('2d')!;
  wctx.fillStyle = '#6f757e';
  wctx.fillRect(0, 0, 256, 256);
  wctx.strokeStyle = '#474c54';
  wctx.lineWidth = 3;
  for (let y = 0; y < 256; y += 64) {
    for (let x = 0; x < 256; x += 64) {
      wctx.strokeRect(x, y, 64, 64);
      wctx.fillStyle = Math.random() > 0.35 ? '#1f2937' : '#f3c669';
      wctx.fillRect(x + 16, y + 16, 32, 28);
    }
  }

  // 5. Checkered Start/Finish Line
  const startCanvas = document.createElement('canvas');
  startCanvas.width = 256;
  startCanvas.height = 64;
  const sctx = startCanvas.getContext('2d')!;
  for (let y = 0; y < 4; y++) {
    for (let x = 0; x < 16; x++) {
      sctx.fillStyle = (x + y) % 2 === 0 ? '#f8fafc' : '#111827';
      sctx.fillRect(x * 16, y * 16, 16, 16);
    }
  }

  // 6. Soft Radial Contact Shadow Disc
  const shCanvas = document.createElement('canvas');
  shCanvas.width = 128;
  shCanvas.height = 128;
  const shctx = shCanvas.getContext('2d')!;
  const grad = shctx.createRadialGradient(64, 64, 12, 64, 64, 62);
  grad.addColorStop(0, 'rgba(0,0,0,0.72)');
  grad.addColorStop(0.6, 'rgba(0,0,0,0.32)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  shctx.fillStyle = grad;
  shctx.fillRect(0, 0, 128, 128);

  // 7. Tiled Grass / Alpine Turf Terrain Texture
  const grassCanvas = document.createElement('canvas');
  grassCanvas.width = 256;
  grassCanvas.height = 256;
  const gctx = grassCanvas.getContext('2d')!;
  gctx.fillStyle = '#335430';
  gctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 4200; i++) {
    const x = Math.random() * 256;
    const y = Math.random() * 256;
    gctx.fillStyle = Math.random() > 0.5 ? '#406a3b' : '#264224';
    gctx.fillRect(x, y, 4, 4);
  }
  for (let i = 0; i < 240; i++) {
    gctx.fillStyle = Math.random() > 0.5 ? '#554d38' : '#657845';
    gctx.fillRect(Math.random() * 256, Math.random() * 256, 6, 3);
  }

  // 8. Tiled Baltic Sand Texture
  const sandCanvas = document.createElement('canvas');
  sandCanvas.width = 256;
  sandCanvas.height = 256;
  const ndctx = sandCanvas.getContext('2d')!;
  ndctx.fillStyle = '#d4bd8a';
  ndctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 2800; i++) {
    ndctx.fillStyle = Math.random() > 0.5 ? '#e2ce9f' : '#bba16d';
    ndctx.fillRect(Math.random() * 256, Math.random() * 256, 5, 2);
  }

  // 9. Tiled Urban Concrete / Courtyard Terrain Texture
  const urbanCanvas = document.createElement('canvas');
  urbanCanvas.width = 256;
  urbanCanvas.height = 256;
  const uctx = urbanCanvas.getContext('2d')!;
  uctx.fillStyle = '#353a43';
  uctx.fillRect(0, 0, 256, 256);
  uctx.strokeStyle = '#252931';
  uctx.lineWidth = 2;
  for (let y = 0; y < 256; y += 32) {
    for (let x = 0; x < 256; x += 32) {
      uctx.strokeRect(x, y, 32, 32);
    }
  }
  for (let i = 0; i < 1800; i++) {
    const v = 42 + Math.floor(Math.random() * 28);
    uctx.fillStyle = `rgb(${v},${v + 2},${v + 6})`;
    uctx.fillRect(Math.random() * 256, Math.random() * 256, 3, 3);
  }

  // 10. Baltic Sea Water Ripples Texture
  const waterCanvas = document.createElement('canvas');
  waterCanvas.width = 256;
  waterCanvas.height = 256;
  const wtctx = waterCanvas.getContext('2d')!;
  wtctx.fillStyle = '#0e5a7a';
  wtctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 820; i++) {
    wtctx.fillStyle = Math.random() > 0.35 ? '#167599' : '#4ab5d8';
    wtctx.fillRect(Math.random() * 256, Math.random() * 256, 18, 2);
  }

  // 11. Braking Distance Marker Board (100m Motorsport Board)
  const bbCanvas = document.createElement('canvas');
  bbCanvas.width = 128;
  bbCanvas.height = 96;
  const bctx = bbCanvas.getContext('2d')!;
  bctx.fillStyle = '#f8fafc';
  bctx.fillRect(0, 0, 128, 96);
  bctx.strokeStyle = '#dc2626';
  bctx.lineWidth = 8;
  bctx.strokeRect(4, 4, 120, 88);
  bctx.fillStyle = '#0f172a';
  bctx.font = 'bold 46px sans-serif';
  bctx.textAlign = 'center';
  bctx.textBaseline = 'middle';
  bctx.fillText('100m', 64, 50);

  // 12. Polish U-1a / Motorsport Corner Chevron Sign
  const chCanvas = document.createElement('canvas');
  chCanvas.width = 128;
  chCanvas.height = 96;
  const chctx = chCanvas.getContext('2d')!;
  chctx.fillStyle = '#18181b';
  chctx.fillRect(0, 0, 128, 96);
  chctx.strokeStyle = '#f59e0b';
  chctx.lineWidth = 14;
  chctx.beginPath();
  chctx.moveTo(28, 18);
  chctx.lineTo(68, 48);
  chctx.lineTo(28, 78);
  chctx.moveTo(64, 18);
  chctx.lineTo(104, 48);
  chctx.lineTo(64, 78);
  chctx.stroke();

  const asphaltMap = configureColorTex(asphaltCanvas, 1, 1);
  const zelbetDeckMap = configureColorTex(zelbetCanvas, 1, 1);
  const parkingMap = configureColorTex(parkCanvas, 1, 1);
  const concreteWallMap = configureColorTex(wallCanvas, 2, 6);
  const startLineMap = configureColorTex(startCanvas, 1, 1);
  const shadowDiscMap = new THREE.CanvasTexture(shCanvas);
  const terrainGrassMap = configureColorTex(grassCanvas, 34, 34);
  const terrainSandMap = configureColorTex(sandCanvas, 28, 28);
  const terrainUrbanMap = configureColorTex(urbanCanvas, 36, 36);
  const waterMap = configureColorTex(waterCanvas, 30, 30);
  const brakeBoardMap = configureColorTex(bbCanvas, 1, 1);
  const chevronSignMap = configureColorTex(chCanvas, 1, 1);

  return {
    asphaltMap,
    zelbetDeckMap,
    parkingMap,
    concreteWallMap,
    startLineMap,
    shadowDiscMap,
    terrainGrassMap,
    terrainSandMap,
    terrainUrbanMap,
    waterMap,
    brakeBoardMap,
    chevronSignMap,
    dispose: () => {
      asphaltMap.dispose();
      zelbetDeckMap.dispose();
      parkingMap.dispose();
      concreteWallMap.dispose();
      startLineMap.dispose();
      shadowDiscMap.dispose();
      terrainGrassMap.dispose();
      terrainSandMap.dispose();
      terrainUrbanMap.dispose();
      waterMap.dispose();
      brakeBoardMap.dispose();
      chevronSignMap.dispose();
    },
  };
}
