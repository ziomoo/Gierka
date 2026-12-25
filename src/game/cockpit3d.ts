import * as THREE from 'three';

export interface CockpitUpdateParams {
  steerAngleRad: number;
  speedKmh: number;
  rpm: number;
  redlineRpm: number;
  gear: number;
  braking: boolean;
  handbrake: boolean;
  nitroActive: boolean;
  throttle: number;
  turboBar: number;
  skyColorHex: number;
  isNight: boolean;
  dt: number;
}

export interface DetailedCockpitBundle {
  group: THREE.Group;
  update: (params: CockpitUpdateParams) => void;
  setMirrorTint: (skyHex: number, horizonHex: number) => void;
  dispose: () => void;
}

function createLeatherTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#14171e';
  ctx.fillRect(0, 0, 256, 256);

  let seed = 4242;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let i = 0; i < 3600; i++) {
    const x = rand() * 256;
    const y = rand() * 256;
    const v = 16 + Math.floor(rand() * 20);
    ctx.fillStyle = `rgb(${v},${v + 2},${v + 6})`;
    ctx.fillRect(x, y, 2, 2);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(4, 2);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createCarbonTrimTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#11151d';
  ctx.fillRect(0, 0, 64, 64);
  for (let y = 0; y < 64; y += 8) {
    for (let x = 0; x < 64; x += 8) {
      ctx.fillStyle = (x + y) % 16 === 0 ? '#1f2633' : '#141923';
      ctx.fillRect(x, y, 6, 4);
      ctx.fillStyle = (x + y) % 16 === 0 ? '#273041' : '#181e29';
      ctx.fillRect(x + 2, y + 4, 6, 4);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(8, 2);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createMirrorTexture(skyHex: number, horizonHex: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 64;
  const ctx = c.getContext('2d')!;
  const sky = `#${new THREE.Color(skyHex).getHexString()}`;
  const hor = `#${new THREE.Color(horizonHex).getHexString()}`;
  const g = ctx.createLinearGradient(0, 0, 0, 64);
  g.addColorStop(0.0, sky);
  g.addColorStop(0.46, hor);
  g.addColorStop(0.52, '#2d3748');
  g.addColorStop(1.0, '#111827');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 64);

  // Subtle reflected road perspective lines
  ctx.strokeStyle = 'rgba(226,232,240,0.45)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(64, 34);
  ctx.lineTo(18, 64);
  ctx.moveTo(64, 34);
  ctx.lineTo(110, 64);
  ctx.stroke();

  // Dashed center line
  ctx.strokeStyle = 'rgba(255,255,255,0.45)';
  ctx.setLineDash([4, 4]);
  ctx.beginPath();
  ctx.moveTo(64, 35);
  ctx.lineTo(64, 64);
  ctx.stroke();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Detailed modular 3D motorsport cockpit attached to the first-person camera.
 * Features textured leather/carbon dashboard, live canvas-rendered digital gauge cluster
 * with shift LEDs, center screen, air vents, rearview & wing mirrors, A-pillars, and
 * a sporty 3-spoke steering wheel that rotates accurately with steering input.
 */
export function buildDetailedCockpit(): DetailedCockpitBundle {
  const group = new THREE.Group();
  const ownedGeos: THREE.BufferGeometry[] = [];
  const ownedMats: THREE.Material[] = [];
  const ownedTex: THREE.Texture[] = [];

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    ownedGeos.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    ownedMats.push(m);
    return m;
  };

  const leatherTex = createLeatherTexture();
  const carbonTex = createCarbonTrimTexture();
  ownedTex.push(leatherTex, carbonTex);

  const dashMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: leatherTex,
      color: 0xffffff,
      roughness: 0.84,
      metalness: 0.06,
    }),
  );
  const carbonMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: carbonTex,
      color: 0xffffff,
      roughness: 0.42,
      metalness: 0.28,
    }),
  );
  const metalTrimMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x94a3b8,
      roughness: 0.34,
      metalness: 0.78,
    }),
  );
  const darkTrimMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x0b0e14,
      roughness: 0.72,
      metalness: 0.16,
    }),
  );
  const accentMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xf59e0b,
      emissive: 0xb45309,
      emissiveIntensity: 0.35,
      roughness: 0.36,
      metalness: 0.3,
    }),
  );
  const wheelGripMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x161920,
      roughness: 0.72,
      metalness: 0.08,
    }),
  );

  // Subtle ambient interior fill light (tiny range so it never affects the track!)
  const interiorLight = new THREE.PointLight(0xdbeafe, 0.32, 1.8, 2);
  interiorLight.position.set(0, 0.08, -0.25);
  group.add(interiorLight);

  // Main upper sculpted dashboard deck + lower knee panel
  const dashDeck = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.48, 0.16, 0.44)), dashMat);
  dashDeck.position.set(0, -0.37, -0.66);
  dashDeck.rotation.x = 0.06;
  group.add(dashDeck);

  const dashLip = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.42, 0.032, 0.04)), carbonMat);
  dashLip.position.set(0, -0.315, -0.455);
  group.add(dashLip);

  const amberStrip = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.36, 0.008, 0.012)), accentMat);
  amberStrip.position.set(0, -0.332, -0.44);
  group.add(amberStrip);

  const dashLower = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.44, 0.18, 0.24)), darkTrimMat);
  dashLower.position.set(0, -0.49, -0.54);
  group.add(dashLower);

  // Hooded instrument binnacle visor directly above the live digital cluster
  const binnacleHood = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.43, 0.024, 0.22)), dashMat);
  binnacleHood.position.set(0, -0.104, -0.56);
  binnacleHood.rotation.x = 0.08;
  group.add(binnacleHood);

  const binnacleBack = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.41, 0.15, 0.03)), darkTrimMat);
  binnacleBack.position.set(0, -0.175, -0.565);
  group.add(binnacleBack);

  const binnacleSideL = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.026, 0.15, 0.20)), dashMat);
  binnacleSideL.position.set(-0.205, -0.175, -0.56);
  const binnacleSideR = binnacleSideL.clone();
  binnacleSideR.position.x = 0.205;
  group.add(binnacleSideL, binnacleSideR);

  // Live canvas-rendered digital motorsport instrument cluster
  const gaugeCanvas = document.createElement('canvas');
  gaugeCanvas.width = 512;
  gaugeCanvas.height = 192;
  const gCtx = gaugeCanvas.getContext('2d')!;
  const gaugeTex = new THREE.CanvasTexture(gaugeCanvas);
  gaugeTex.colorSpace = THREE.SRGBColorSpace;
  ownedTex.push(gaugeTex);

  const gaugeScreen = new THREE.Mesh(
    trackGeo(new THREE.PlaneGeometry(0.365, 0.126)),
    trackMat(
      new THREE.MeshBasicMaterial({
        map: gaugeTex,
      }),
    ),
  );
  gaugeScreen.position.set(0, -0.174, -0.535);
  gaugeScreen.rotation.x = -0.05;
  group.add(gaugeScreen);

  // Center infotainment console & sculpted air vents
  const centerStack = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.27, 0.22, 0.1)), carbonMat);
  centerStack.position.set(0.325, -0.255, -0.555);
  centerStack.rotation.y = -0.24;
  group.add(centerStack);

  const screenCanvas = document.createElement('canvas');
  screenCanvas.width = 256;
  screenCanvas.height = 128;
  const sCtx = screenCanvas.getContext('2d')!;
  sCtx.fillStyle = '#090f1d';
  sCtx.fillRect(0, 0, 256, 128);
  sCtx.fillStyle = '#f59e0b';
  sCtx.fillRect(0, 0, 256, 8);
  sCtx.font = 'bold 20px system-ui, sans-serif';
  sCtx.fillStyle = '#e2e8f0';
  sCtx.fillText('ETERNITE TELEMETRY', 20, 42);
  sCtx.fillStyle = '#38bdf8';
  sCtx.font = 'bold 14px monospace';
  sCtx.fillText('MODE: RACE • ABS ON', 20, 72);
  sCtx.strokeStyle = '#38bdf8';
  sCtx.lineWidth = 3;
  sCtx.beginPath();
  sCtx.moveTo(20, 108);
  sCtx.quadraticCurveTo(85, 82, 130, 100);
  sCtx.quadraticCurveTo(185, 118, 236, 86);
  sCtx.stroke();
  const centerTex = new THREE.CanvasTexture(screenCanvas);
  centerTex.colorSpace = THREE.SRGBColorSpace;
  ownedTex.push(centerTex);

  const centerScreen = new THREE.Mesh(
    trackGeo(new THREE.PlaneGeometry(0.21, 0.105)),
    trackMat(new THREE.MeshBasicMaterial({ map: centerTex })),
  );
  centerScreen.position.set(0.312, -0.218, -0.499);
  centerScreen.rotation.y = -0.24;
  group.add(centerScreen);

  // Air vents left & right of binnacle
  const ventPositions = [
    [-0.36, -0.29, -0.54, 0.22],
    [0.24, -0.29, -0.54, -0.18],
  ];
  for (const [vx, vy, vz, vry] of ventPositions) {
    const ventFrame = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.11, 0.048, 0.03)), metalTrimMat);
    ventFrame.position.set(vx, vy, vz);
    ventFrame.rotation.y = vry;
    const ventCore = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.095, 0.036, 0.034)), darkTrimMat);
    ventCore.position.set(vx, vy, vz);
    ventCore.rotation.y = vry;
    group.add(ventFrame, ventCore);
  }

  // Sporty 3-spoke steering wheel + paddles + steering column
  const col = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.038, 0.048, 0.24, 12)), darkTrimMat);
  col.rotation.x = Math.PI / 2 - 0.22;
  col.position.set(0, -0.33, -0.44);
  group.add(col);

  const steeringWheel = new THREE.Group();
  steeringWheel.position.set(0, -0.335, -0.365);
  steeringWheel.rotation.x = -0.22;

  const rim = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(0.138, 0.018, 12, 32)), wheelGripMat);
  steeringWheel.add(rim);

  // Amber 12-o'clock motorsport center stripe
  const marker = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.022, 0.036, 0.04)), accentMat);
  marker.position.set(0, 0.138, 0);
  steeringWheel.add(marker);

  // Brushed metallic spokes + airbag boss
  const spokeH = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.256, 0.026, 0.018)), metalTrimMat);
  spokeH.position.set(0, -0.008, 0);
  const spokeV = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.032, 0.125, 0.018)), metalTrimMat);
  spokeV.position.set(0, -0.068, 0);
  const boss = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.048, 0.054, 0.036, 16)), darkTrimMat);
  boss.rotation.x = Math.PI / 2;
  const bossRing = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(0.031, 0.004, 6, 16)), accentMat);
  bossRing.position.z = 0.019;

  // Paddle shifters behind wheel
  const paddleGeo = trackGeo(new THREE.BoxGeometry(0.024, 0.08, 0.008));
  const paddleL = new THREE.Mesh(paddleGeo, metalTrimMat);
  paddleL.position.set(-0.082, 0.02, -0.025);
  const paddleR = paddleL.clone();
  paddleR.position.x = 0.082;

  steeringWheel.add(spokeH, spokeV, boss, bossRing, paddleL, paddleR);
  group.add(steeringWheel);

  // A-pillars & top windshield header trim
  const pillarGeo = trackGeo(new THREE.BoxGeometry(0.052, 0.78, 0.068));
  const pillarL = new THREE.Mesh(pillarGeo, dashMat);
  pillarL.position.set(-0.57, 0.06, -0.58);
  pillarL.rotation.set(0.18, 0.0, -0.25);
  const pillarR = new THREE.Mesh(pillarGeo, dashMat);
  pillarR.position.set(0.57, 0.06, -0.58);
  pillarR.rotation.set(0.18, 0.0, 0.25);

  const roofHeader = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.18, 0.055, 0.14)), darkTrimMat);
  roofHeader.position.set(0, 0.365, -0.56);
  group.add(pillarL, pillarR, roofHeader);

  // Interior rearview mirror mounted to windshield header
  const mirrorTexRef = { current: createMirrorTexture(0x3b82f6, 0xdbeafe) };
  ownedTex.push(mirrorTexRef.current);
  const mirrorStem = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.008, 0.008, 0.125, 8)), darkTrimMat);
  mirrorStem.position.set(0, 0.305, -0.52);
  const mirrorHousing = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.24, 0.07, 0.026)), darkTrimMat);
  mirrorHousing.position.set(0, 0.235, -0.505);
  mirrorHousing.rotation.y = 0.03;
  const mirrorGlassMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: mirrorTexRef.current,
      roughness: 0.08,
      metalness: 0.82,
      emissive: 0x334155,
      emissiveIntensity: 0.35,
    }),
  );
  const mirrorGlass = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(0.22, 0.055)), mirrorGlassMat);
  mirrorGlass.position.set(0, 0.235, -0.491);
  mirrorGlass.rotation.y = 0.03;
  group.add(mirrorStem, mirrorHousing, mirrorGlass);

  // Side wing mirror housings peeking at left & right A-pillar bases
  for (const side of [-1, 1] as const) {
    const housing = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.14, 0.082, 0.06)), darkTrimMat);
    housing.position.set(side * 0.675, -0.155, -0.62);
    housing.rotation.y = -side * 0.22;
    const glass = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(0.118, 0.062)), mirrorGlassMat);
    glass.position.set(side * 0.671, -0.155, -0.588);
    glass.rotation.y = -side * 0.22;
    group.add(housing, glass);
  }

  let canvasAccum = 0;
  let lastMirrorSky = 0;
  let lastMirrorHor = 0;

  const drawCluster = (p: CockpitUpdateParams) => {
    const w = gaugeCanvas.width;
    const h = gaugeCanvas.height;
    gCtx.fillStyle = '#070b14';
    gCtx.fillRect(0, 0, w, h);

    // Subtle bezel border
    gCtx.strokeStyle = p.nitroActive ? '#38bdf8' : '#1e293b';
    gCtx.lineWidth = 4;
    gCtx.strokeRect(2, 2, w - 4, h - 4);

    // Top RPM bar with progressive shift lights
    const rpmRatio = Math.max(0, Math.min(1, p.rpm / Math.max(1000, p.redlineRpm)));
    const segments = 24;
    const segW = (w - 48) / segments;
    for (let i = 0; i < segments; i++) {
      const f = i / (segments - 1);
      const lit = f <= rpmRatio;
      const col = f > 0.86 ? '#ef4444' : f > 0.7 ? '#f59e0b' : '#38bdf8';
      gCtx.fillStyle = lit ? col : '#172033';
      gCtx.fillRect(24 + i * segW, 18, segW - 4, 22);
    }

    // Center Gear Indicator
    const gearText = p.gear === 0 ? 'R' : p.gear < 0 ? 'N' : String(p.gear);
    gCtx.fillStyle = rpmRatio > 0.9 ? '#ef4444' : '#f59e0b';
    gCtx.font = '900 84px system-ui, -apple-system, sans-serif';
    gCtx.textAlign = 'center';
    gCtx.textBaseline = 'middle';
    gCtx.fillText(gearText, w * 0.5, 112);

    // Left: Speed (KM/H)
    gCtx.fillStyle = '#f8fafc';
    gCtx.font = '900 58px monospace';
    gCtx.textAlign = 'left';
    gCtx.fillText(String(Math.round(p.speedKmh)).padStart(3, '0'), 28, 108);
    gCtx.fillStyle = '#64748b';
    gCtx.font = 'bold 18px system-ui, sans-serif';
    gCtx.fillText('KM/H', 30, 148);

    // Right: RPM & Turbo
    gCtx.fillStyle = '#e2e8f0';
    gCtx.font = 'bold 34px monospace';
    gCtx.textAlign = 'right';
    gCtx.fillText(`${Math.round(p.rpm)}`, w - 28, 92);
    gCtx.fillStyle = '#64748b';
    gCtx.font = 'bold 15px system-ui, sans-serif';
    gCtx.fillText('RPM', w - 28, 118);

    gCtx.fillStyle = '#38bdf8';
    gCtx.font = 'bold 18px monospace';
    gCtx.fillText(`${p.turboBar.toFixed(1)} BAR`, w - 28, 152);

    // Bottom status pills (BRK / HB / N2O)
    const drawFlag = (x: number, label: string, active: boolean, activeCol: string) => {
      gCtx.fillStyle = active ? activeCol : '#131b2c';
      gCtx.fillRect(x, 162, 68, 20);
      gCtx.fillStyle = active ? '#0b0e14' : '#475569';
      gCtx.font = 'bold 12px system-ui, sans-serif';
      gCtx.textAlign = 'center';
      gCtx.fillText(label, x + 34, 173);
    };
    drawFlag(128, 'BRK', p.braking, '#ef4444');
    drawFlag(222, 'HANDB', p.handbrake, '#f59e0b');
    drawFlag(316, 'N2O', p.nitroActive, '#38bdf8');

    gaugeTex.needsUpdate = true;
  };

  drawCluster({
    steerAngleRad: 0,
    speedKmh: 0,
    rpm: 900,
    redlineRpm: 7000,
    gear: 1,
    braking: false,
    handbrake: false,
    nitroActive: false,
    throttle: 0,
    turboBar: 0,
    skyColorHex: 0x3b82f6,
    isNight: false,
    dt: 0.016,
  });

  return {
    group,
    update(params: CockpitUpdateParams) {
      steeringWheel.rotation.z = -params.steerAngleRad * 2.45;
      interiorLight.intensity = params.isNight ? 0.58 : 0.24;
      canvasAccum += params.dt;
      if (canvasAccum >= 0.05) {
        canvasAccum = 0;
        drawCluster(params);
      }
    },
    setMirrorTint(skyHex: number, horizonHex: number) {
      if (skyHex === lastMirrorSky && horizonHex === lastMirrorHor) return;
      lastMirrorSky = skyHex;
      lastMirrorHor = horizonHex;
      const oldTex = mirrorTexRef.current;
      const nextTex = createMirrorTexture(skyHex, horizonHex);
      mirrorTexRef.current = nextTex;
      mirrorGlassMat.map = nextTex;
      mirrorGlassMat.needsUpdate = true;
      oldTex.dispose();
      const idx = ownedTex.indexOf(oldTex);
      if (idx >= 0) ownedTex[idx] = nextTex;
      else ownedTex.push(nextTex);
    },
    dispose() {
      for (const g of ownedGeos) g.dispose();
      for (const m of ownedMats) m.dispose();
      for (const t of ownedTex) t.dispose();
    },
  };
}
