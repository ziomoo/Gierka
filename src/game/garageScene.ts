import * as THREE from 'three';
import { CAR_CATALOG } from './catalog';
import { CarId } from './types';

export interface GarageCarSlot {
  id: 'lift' | 'pit' | 'bay_left' | 'bay_right';
  x: number;
  y: number;
  z: number;
  rotY: number;
  label: string;
}

export const GARAGE_CAR_SLOTS: GarageCarSlot[] = [
  { id: 'lift', x: -4.75, y: 1.42, z: -6.95, rotY: 0.16, label: 'Podnośnik' },
  { id: 'pit', x: 4.55, y: 0.0, z: -7.15, rotY: -0.22, label: 'Kanał' },
  { id: 'bay_left', x: -10.1, y: 0.0, z: -0.6, rotY: 0.08, label: 'Stanowisko A' },
  { id: 'bay_right', x: 10.1, y: 0.0, z: -0.6, rotY: Math.PI - 0.08, label: 'Stanowisko B' },
];

const SANDBOX_SHOWCASE_ORDER: CarId[] = [
  'bmw_e39',
  'toyota_supra_mk4',
  'porsche_911_gt3rs',
  'audi_r8',
  'golf_5_gti',
  'polonez',
  'fiat_126p',
];

/**
 * Pure selector picking background cars to park on the lift, pit, and workshop bays.
 * In Campaign mode, strictly shows cars the player actually owns (newest purchases first).
 * In free modes (Sandbox / Training / Drift Tutorial), fills remaining slots with iconic cars.
 */
export function selectGarageBackgroundCars(
  ownedCars: CarId[],
  heroCarId: CarId,
  isFreeMode: boolean,
  maxCount: number,
): CarId[] {
  if (maxCount <= 0) return [];
  const result: CarId[] = [];
  const seen = new Set<CarId>([heroCarId]);

  const validOwned = [...ownedCars].reverse();
  for (const id of validOwned) {
    if (result.length >= maxCount) break;
    if (!seen.has(id) && id in CAR_CATALOG) {
      seen.add(id);
      result.push(id);
    }
  }

  if (isFreeMode) {
    for (const id of SANDBOX_SHOWCASE_ORDER) {
      if (result.length >= maxCount) break;
      if (!seen.has(id) && id in CAR_CATALOG) {
        seen.add(id);
        result.push(id);
      }
    }
  }

  return result;
}

export interface GarageSceneOptions {
  isMobile: boolean;
  isSoftwareGl: boolean;
  moteCount: number;
  extraLights: boolean;
  anisotropy?: number;
}

export interface GarageSceneBundle {
  group: THREE.Group;
  texturesToDispose: THREE.Texture[];
  update: (dt: number, elapsedSec: number) => void;
}

function makeCanvasTexture(
  w: number,
  h: number,
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void,
  opts: {
    srgb?: boolean;
    repeatX?: number;
    repeatY?: number;
    anisotropy?: number;
    store: THREE.Texture[];
  },
): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  draw(ctx, w, h);
  const tex = new THREE.CanvasTexture(c);
  if (opts.srgb !== false) {
    tex.colorSpace = THREE.SRGBColorSpace;
  }
  if (opts.repeatX || opts.repeatY) {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(opts.repeatX ?? 1, opts.repeatY ?? 1);
  }
  if (opts.anisotropy) {
    tex.anisotropy = Math.min(8, opts.anisotropy);
  }
  opts.store.push(tex);
  return tex;
}

function createHazardTexture(store: THREE.Texture[], repeatX = 6, repeatY = 1): THREE.CanvasTexture {
  return makeCanvasTexture(
    256,
    64,
    (ctx, w, h) => {
      ctx.fillStyle = '#eab308';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#18181b';
      for (let x = -h; x < w + h; x += 48) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x + 24, 0);
        ctx.lineTo(x - 16, h);
        ctx.lineTo(x - 40, h);
        ctx.closePath();
        ctx.fill();
      }
    },
    { srgb: true, repeatX, repeatY, store },
  );
}

function createEpoxyFloorTexture(
  store: THREE.Texture[],
  anisotropy: number,
  isMobile: boolean,
): THREE.CanvasTexture {
  const size = isMobile ? 512 : 1024;
  return makeCanvasTexture(
    size,
    size,
    (ctx, w, h) => {
      ctx.fillStyle = '#2d333d';
      ctx.fillRect(0, 0, w, h);

      // Subtle concrete aggregate & epoxy mottling
      let seed = 1337;
      const rand = () => {
        seed = (seed * 1664525 + 1013904223) >>> 0;
        return seed / 4294967296;
      };
      for (let i = 0; i < (isMobile ? 900 : 2800); i++) {
        const px = rand() * w;
        const py = rand() * h;
        const r = 1 + rand() * 5;
        const shade = Math.floor(38 + rand() * 26);
        ctx.fillStyle = `rgba(${shade}, ${shade + 4}, ${shade + 10}, 0.22)`;
        ctx.fillRect(px, py, r, r);
      }

      // Faint workshop oil scuffs & tire streaks
      for (let i = 0; i < 12; i++) {
        const gx = rand() * w;
        const gy = rand() * h;
        const gr = 18 + rand() * 68;
        const grad = ctx.createRadialGradient(gx, gy, 2, gx, gy, gr);
        grad.addColorStop(0, 'rgba(18, 20, 24, 0.26)');
        grad.addColorStop(1, 'rgba(18, 20, 24, 0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(gx, gy, gr, 0, Math.PI * 2);
        ctx.fill();
      }

      // Slab expansion joints (4x4 grid per tile)
      ctx.strokeStyle = 'rgba(15, 19, 25, 0.65)';
      ctx.lineWidth = Math.max(2, w / 256);
      const step = w / 4;
      for (let i = 0; i <= 4; i++) {
        const p = i * step;
        ctx.beginPath();
        ctx.moveTo(p, 0);
        ctx.lineTo(p, h);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(0, p);
        ctx.lineTo(w, p);
        ctx.stroke();
      }
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.08)';
      ctx.lineWidth = Math.max(1, w / 512);
      for (let i = 0; i <= 4; i++) {
        const p = i * step + 3;
        ctx.beginPath();
        ctx.moveTo(p, 0);
        ctx.lineTo(p, h);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(0, p);
        ctx.lineTo(w, p);
        ctx.stroke();
      }
    },
    { srgb: true, repeatX: 5, repeatY: 4.5, anisotropy, store },
  );
}

function createCorrugatedWallTexture(
  store: THREE.Texture[],
  repeatX: number,
  repeatY: number,
): THREE.CanvasTexture {
  return makeCanvasTexture(
    256,
    256,
    (ctx, w, h) => {
      ctx.fillStyle = '#252c36';
      ctx.fillRect(0, 0, w, h);
      const ribs = 8;
      const ribW = w / ribs;
      for (let i = 0; i < ribs; i++) {
        const x = i * ribW;
        const g = ctx.createLinearGradient(x, 0, x + ribW, 0);
        g.addColorStop(0.0, '#1a2029');
        g.addColorStop(0.25, '#333d4b');
        g.addColorStop(0.55, '#2b3440');
        g.addColorStop(0.85, '#1d242e');
        g.addColorStop(1.0, '#171c24');
        ctx.fillStyle = g;
        ctx.fillRect(x, 0, ribW, h);
      }
      // Subtle horizontal seam
      ctx.fillStyle = 'rgba(10, 12, 16, 0.35)';
      ctx.fillRect(0, h * 0.5, w, 3);
    },
    { srgb: true, repeatX, repeatY, store },
  );
}

function createRollupDoorTexture(store: THREE.Texture[]): THREE.CanvasTexture {
  return makeCanvasTexture(
    512,
    512,
    (ctx, w, h) => {
      ctx.fillStyle = '#333a44';
      ctx.fillRect(0, 0, w, h);
      const slats = 18;
      const sh = h / slats;
      for (let i = 0; i < slats; i++) {
        const y = i * sh;
        const g = ctx.createLinearGradient(0, y, 0, y + sh);
        g.addColorStop(0, '#47505e');
        g.addColorStop(0.45, '#38404d');
        g.addColorStop(0.92, '#222730');
        g.addColorStop(1, '#14171d');
        ctx.fillStyle = g;
        ctx.fillRect(0, y, w, sh);
      }
      // Small vision window row near middle
      ctx.fillStyle = '#1d2d44';
      for (let i = 0; i < 4; i++) {
        const wx = 44 + i * 116;
        const wy = sh * 6.18;
        ctx.fillRect(wx, wy, 76, sh * 0.65);
        ctx.strokeStyle = '#151920';
        ctx.lineWidth = 4;
        ctx.strokeRect(wx, wy, 76, sh * 0.65);
      }
      // Bottom hazard seal
      ctx.fillStyle = '#eab308';
      ctx.fillRect(0, h - 22, w, 22);
      ctx.fillStyle = '#14171d';
      for (let x = -24; x < w + 24; x += 48) {
        ctx.beginPath();
        ctx.moveTo(x, h - 22);
        ctx.lineTo(x + 22, h - 22);
        ctx.lineTo(x + 2, h);
        ctx.lineTo(x - 20, h);
        ctx.closePath();
        ctx.fill();
      }
    },
    { srgb: true, store },
  );
}

function createBannerTexture(
  store: THREE.Texture[],
  title: string,
  subtitle: string,
  accentHex: string,
): THREE.CanvasTexture {
  return makeCanvasTexture(
    1024,
    256,
    (ctx, w, h) => {
      ctx.fillStyle = '#11161f';
      ctx.fillRect(0, 0, w, h);

      // Subtle diagonal workshop stripe pattern
      ctx.fillStyle = 'rgba(255,255,255,0.03)';
      for (let x = -h; x < w + h; x += 72) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x + 28, 0);
        ctx.lineTo(x - 52, h);
        ctx.lineTo(x - 80, h);
        ctx.closePath();
        ctx.fill();
      }

      // Top & bottom motorsport trim
      ctx.fillStyle = accentHex;
      ctx.fillRect(0, 0, w, 12);
      ctx.fillRect(0, h - 14, w, 14);
      // Small Polish white-red stripe
      ctx.fillStyle = '#f8fafc';
      ctx.fillRect(0, h - 24, 180, 10);
      ctx.fillStyle = '#dc2626';
      ctx.fillRect(0, h - 14, 180, 14);

      ctx.strokeStyle = 'rgba(255,255,255,0.16)';
      ctx.lineWidth = 4;
      ctx.strokeRect(18, 26, w - 36, h - 62);

      ctx.fillStyle = '#f8fafc';
      ctx.font = 'bold 88px "Arial Black", "Segoe UI", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(title, w / 2, h * 0.44);

      ctx.fillStyle = accentHex;
      ctx.font = 'bold 34px "Segoe UI", Arial, sans-serif';
      ctx.fillText(subtitle, w / 2, h * 0.76);
    },
    { srgb: true, store },
  );
}

function createPegboardTexture(store: THREE.Texture[]): THREE.CanvasTexture {
  return makeCanvasTexture(
    512,
    256,
    (ctx, w, h) => {
      ctx.fillStyle = '#202630';
      ctx.fillRect(0, 0, w, h);
      // Grid of peg holes
      ctx.fillStyle = '#0f131a';
      for (let y = 12; y < h; y += 16) {
        for (let x = 12; x < w; x += 16) {
          ctx.fillRect(x - 2, y - 2, 4, 4);
        }
      }
      // Wrenches row
      ctx.fillStyle = '#94a3b8';
      for (let i = 0; i < 8; i++) {
        const x = 32 + i * 24;
        const len = 92 - i * 6;
        ctx.fillRect(x, 28, 7, len);
        ctx.beginPath();
        ctx.arc(x + 3.5, 28, 9, 0, Math.PI * 2);
        ctx.fill();
        ctx.beginPath();
        ctx.arc(x + 3.5, 28 + len, 7, 0, Math.PI * 2);
        ctx.fill();
      }
      // Screwdrivers with red/amber handles
      for (let i = 0; i < 6; i++) {
        const x = 250 + i * 28;
        ctx.fillStyle = i % 2 === 0 ? '#dc2626' : '#f59e0b';
        ctx.fillRect(x, 30, 12, 34);
        ctx.fillStyle = '#cbd5e1';
        ctx.fillRect(x + 4, 64, 4, 62);
      }
      // Pliers & hammer
      ctx.fillStyle = '#475569';
      ctx.fillRect(34, 152, 16, 62);
      ctx.fillStyle = '#eab308';
      ctx.fillRect(30, 148, 24, 16);
      ctx.fillStyle = '#92400e';
      ctx.fillRect(92, 150, 12, 76);
      ctx.fillStyle = '#cbd5e1';
      ctx.fillRect(74, 138, 48, 20);
      // Ratchets & sockets strip
      ctx.fillStyle = '#dc2626';
      ctx.fillRect(180, 164, 290, 14);
      ctx.fillStyle = '#cbd5e1';
      for (let i = 0; i < 12; i++) {
        ctx.fillRect(188 + i * 23, 148, 12, 22);
      }
    },
    { srgb: true, store },
  );
}

function createDynoScreenTexture(store: THREE.Texture[]): THREE.CanvasTexture {
  return makeCanvasTexture(
    256,
    160,
    (ctx, w, h) => {
      ctx.fillStyle = '#09111e';
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.18)';
      ctx.lineWidth = 1;
      for (let x = 20; x < w; x += 28) {
        ctx.beginPath();
        ctx.moveTo(x, 18);
        ctx.lineTo(x, h - 18);
        ctx.stroke();
      }
      for (let y = 20; y < h - 12; y += 24) {
        ctx.beginPath();
        ctx.moveTo(16, y);
        ctx.lineTo(w - 14, y);
        ctx.stroke();
      }
      // Power curve (amber)
      ctx.strokeStyle = '#f59e0b';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(20, 126);
      ctx.bezierCurveTo(82, 108, 148, 44, 224, 30);
      ctx.lineTo(240, 42);
      ctx.stroke();
      // Torque curve (cyan)
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(20, 114);
      ctx.bezierCurveTo(75, 58, 148, 56, 238, 76);
      ctx.stroke();
      ctx.fillStyle = '#e2e8f0';
      ctx.font = 'bold 12px monospace';
      ctx.fillText('DYNO · KM / Nm', 20, 16);
    },
    { srgb: true, store },
  );
}

function buildHydraulicLift(
  hazardMat: THREE.Material,
  frameMat: THREE.Material,
  darkSteelMat: THREE.Material,
  hydMat: THREE.Material,
  rubberMat: THREE.Material,
): THREE.Group {
  const g = new THREE.Group();
  const postHalfX = 1.58;
  const postZOffset = 0.0;
  const liftDeckY = 1.42; // Matches GARAGE_CAR_SLOTS[0].y so car tires rest cleanly on runways

  // Floor anchor plates + two heavy steel H-columns (car faces +X, so posts straddle Z axis!)
  for (const side of [-1, 1]) {
    const pz = side * postHalfX + postZOffset;
    const plate = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.04, 0.68), darkSteelMat);
    plate.position.set(0, 0.02, pz);
    g.add(plate);

    // 4 anchor bolts
    for (const bx of [-0.24, 0.24]) {
      for (const bz of [-0.24, 0.24]) {
        const bolt = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.05, 6), hazardMat);
        bolt.position.set(bx, 0.045, pz + bz);
        g.add(bolt);
      }
    }

    const col = new THREE.Mesh(new THREE.BoxGeometry(0.32, 4.18, 0.28), frameMat);
    col.position.set(0, 2.09, pz);
    col.castShadow = true;
    col.receiveShadow = true;
    g.add(col);

    // Safety hazard collar near bottom
    const collar = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.36, 0.3), hazardMat);
    collar.position.set(0, 0.34, pz);
    g.add(collar);

    // Hydraulic cylinder inside column
    const cyl = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 3.6, 10), hydMat);
    cyl.position.set(0, 1.9, pz - side * 0.14);
    g.add(cyl);

    // Lifting carriage sliding bracket
    const carriage = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.56, 0.24), hazardMat);
    carriage.position.set(0, liftDeckY - 0.18, pz - side * 0.18);
    g.add(carriage);
  }

  // Overhead equalizer crossbar connecting both posts
  const topBeam = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.28, postHalfX * 2 + 0.5), frameMat);
  topBeam.position.set(0, 4.22, 0);
  g.add(topBeam);
  const topStrip = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.08, postHalfX * 2 + 0.1), hazardMat);
  topStrip.position.set(0, 4.06, 0);
  g.add(topStrip);

  // Control box on front-facing column
  const ctrlBox = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.48, 0.18), darkSteelMat);
  ctrlBox.position.set(0.24, 1.48, postHalfX + 0.14);
  g.add(ctrlBox);
  const btnUp = new THREE.Mesh(
    new THREE.CylinderGeometry(0.032, 0.032, 0.04, 8),
    new THREE.MeshBasicMaterial({ color: 0x22c55e }),
  );
  btnUp.rotation.z = Math.PI / 2;
  btnUp.position.set(0.37, 1.57, postHalfX + 0.14);
  const btnDn = new THREE.Mesh(
    new THREE.CylinderGeometry(0.032, 0.032, 0.04, 8),
    new THREE.MeshBasicMaterial({ color: 0xef4444 }),
  );
  btnDn.rotation.z = Math.PI / 2;
  btnDn.position.set(0.37, 1.43, postHalfX + 0.14);
  g.add(btnUp, btnDn);

  // Two heavy crossbeams connecting carriages under the steel car runways
  for (const cx of [-0.72, 0.72]) {
    const cross = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.14, postHalfX * 2 - 0.16), darkSteelMat);
    cross.position.set(cx, liftDeckY - 0.16, 0);
    cross.castShadow = true;
    g.add(cross);
  }

  // Two longitudinal wheel-runway steel tracks (top flush at liftDeckY = 1.42!)
  for (const side of [-1, 1]) {
    const rz = side * 0.78;
    const runway = new THREE.Mesh(new THREE.BoxGeometry(4.65, 0.09, 0.56), darkSteelMat);
    runway.position.set(0, liftDeckY - 0.045, rz);
    runway.castShadow = true;
    runway.receiveShadow = true;
    g.add(runway);

    // Side safety lips
    const lipOut = new THREE.Mesh(new THREE.BoxGeometry(4.65, 0.06, 0.04), hazardMat);
    lipOut.position.set(0, liftDeckY + 0.01, rz + side * 0.28);
    g.add(lipOut);

    // Approach ramps folded down slightly at rear (-X)
    const ramp = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.06, 0.52), rubberMat);
    ramp.position.set(-2.55, liftDeckY - 0.22, rz);
    ramp.rotation.z = 0.55;
    g.add(ramp);

    // Front wheel stoppers (+X)
    const stop = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.11, 0.52), hazardMat);
    stop.position.set(2.26, liftDeckY + 0.045, rz);
    g.add(stop);
  }

  return g;
}

function buildServicePit(
  hazardMat: THREE.Material,
  darkSteelMat: THREE.Material,
  redMat: THREE.Material,
): THREE.Group {
  const g = new THREE.Group();
  const pitLen = 5.4;
  const pitW = 1.12;

  // Deep dark pit interior illusion (matte charcoal bottom + subtle rim walls)
  const pitBottom = new THREE.Mesh(
    new THREE.PlaneGeometry(pitLen, pitW),
    new THREE.MeshBasicMaterial({ color: 0x05070a }),
  );
  pitBottom.rotation.x = -Math.PI / 2;
  pitBottom.position.y = 0.012;
  g.add(pitBottom);

  // Subtle recessed inner side wall strips for strong visual depth
  const innerWallMat = new THREE.MeshStandardMaterial({ color: 0x11151d, roughness: 0.92, metalness: 0.1 });
  for (const side of [-1, 1]) {
    const curb = new THREE.Mesh(new THREE.BoxGeometry(pitLen + 0.22, 0.065, 0.12), hazardMat);
    curb.position.set(0, 0.032, side * (pitW * 0.5 + 0.06));
    g.add(curb);
    const liner = new THREE.Mesh(new THREE.BoxGeometry(pitLen, 0.045, 0.05), innerWallMat);
    liner.position.set(0, 0.024, side * (pitW * 0.5 - 0.025));
    g.add(liner);
  }
  for (const end of [-1, 1]) {
    const curbEnd = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.065, pitW + 0.24), hazardMat);
    curbEnd.position.set(end * (pitLen * 0.5 + 0.07), 0.032, 0);
    g.add(curbEnd);
  }

  // Steel grate section at the front end (+X) & ladder rungs illusion at rear (-X)
  for (let i = 0; i < 6; i++) {
    const bar = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.02, pitW - 0.06), darkSteelMat);
    bar.position.set(pitLen * 0.5 - 0.2 - i * 0.15, 0.022, 0);
    g.add(bar);
  }
  for (let i = 0; i < 4; i++) {
    const rung = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.02, pitW * 0.58), darkSteelMat);
    rung.position.set(-pitLen * 0.5 + 0.25 + i * 0.18, 0.02, 0);
    g.add(rung);
  }

  // Rolling red pit jack bridge spanning the rails
  const jackBeam = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.06, pitW + 0.08), redMat);
  jackBeam.position.set(-0.35, 0.038, 0);
  g.add(jackBeam);

  // Subtle warm mechanic trouble-lamp glow strip inside the pit edge
  const pitLamp = new THREE.Mesh(
    new THREE.BoxGeometry(1.4, 0.015, 0.04),
    new THREE.MeshBasicMaterial({ color: 0xfef08a }),
  );
  pitLamp.position.set(0.55, 0.028, pitW * 0.5 - 0.05);
  g.add(pitLamp);

  return g;
}

function buildToolCabinet(redMat: THREE.Material, darkMat: THREE.Material, chromeMat: THREE.Material): THREE.Group {
  const g = new THREE.Group();
  // Caster wheels
  const wheelGeo = new THREE.CylinderGeometry(0.055, 0.055, 0.035, 10);
  wheelGeo.rotateX(Math.PI / 2);
  for (const wx of [-0.52, 0.52]) {
    for (const wz of [-0.22, 0.22]) {
      const w = new THREE.Mesh(wheelGeo, darkMat);
      w.position.set(wx, 0.055, wz);
      g.add(w);
    }
  }
  // Main steel body
  const body = new THREE.Mesh(new THREE.BoxGeometry(1.26, 0.96, 0.58), redMat);
  body.position.y = 0.59;
  body.castShadow = true;
  body.receiveShadow = true;
  g.add(body);
  // Rubber top mat
  const topMat = new THREE.Mesh(new THREE.BoxGeometry(1.28, 0.04, 0.6), darkMat);
  topMat.position.y = 1.09;
  g.add(topMat);
  // 5 drawers with brushed steel pulls
  const drawerHeights = [0.22, 0.16, 0.14, 0.12, 0.12];
  let dy = 0.22;
  for (const dh of drawerHeights) {
    const face = new THREE.Mesh(new THREE.BoxGeometry(1.12, dh - 0.02, 0.025), redMat);
    face.position.set(0, dy + dh * 0.5, 0.295);
    g.add(face);
    const handle = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.022, 0.038), chromeMat);
    handle.position.set(0, dy + dh * 0.72, 0.312);
    g.add(handle);
    dy += dh;
  }
  // Side push bar
  const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.44, 8), chromeMat);
  bar.rotation.x = Math.PI / 2;
  bar.position.set(0.68, 0.98, 0);
  g.add(bar);
  return g;
}

function buildWorkbench(
  darkMat: THREE.Material,
  woodMat: THREE.Material,
  redMat: THREE.Material,
  chromeMat: THREE.Material,
  pegMat: THREE.Material,
  dynoMat: THREE.Material,
): THREE.Group {
  const g = new THREE.Group();
  // Legs
  for (const lx of [-1.25, 1.25]) {
    for (const lz of [-0.36, 0.36]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.9, 0.08), darkMat);
      leg.position.set(lx, 0.45, lz);
      g.add(leg);
    }
  }
  // Lower shelf
  const shelf = new THREE.Mesh(new THREE.BoxGeometry(2.58, 0.04, 0.74), darkMat);
  shelf.position.y = 0.24;
  g.add(shelf);
  // Butcher-block wooden top
  const top = new THREE.Mesh(new THREE.BoxGeometry(2.74, 0.09, 0.88), woodMat);
  top.position.y = 0.94;
  top.castShadow = true;
  top.receiveShadow = true;
  g.add(top);
  // Bench vice on left corner
  const viceBase = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.16, 0.26), redMat);
  viceBase.position.set(-1.05, 1.06, 0.22);
  const viceHandle = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.26, 6), chromeMat);
  viceHandle.rotation.z = Math.PI / 2;
  viceHandle.position.set(-1.05, 1.12, 0.38);
  g.add(viceBase, viceHandle);
  // Diagnostic monitor showing dyno graph
  const stand = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.18, 0.14), darkMat);
  stand.position.set(0.75, 1.07, -0.18);
  const screenBody = new THREE.Mesh(new THREE.BoxGeometry(0.74, 0.46, 0.04), darkMat);
  screenBody.position.set(0.75, 1.32, -0.18);
  const screenFace = new THREE.Mesh(new THREE.PlaneGeometry(0.68, 0.4), dynoMat);
  screenFace.position.set(0.75, 1.32, -0.156);
  g.add(stand, screenBody, screenFace);
  // Oil cans on shelf
  const jugA = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.26, 0.12), redMat);
  jugA.position.set(-0.6, 0.39, 0.08);
  const jugB = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.24, 0.12), new THREE.MeshStandardMaterial({ color: 0x2563eb, roughness: 0.45 }));
  jugB.position.set(-0.34, 0.38, 0.06);
  g.add(jugA, jugB);
  // Pegboard backpanel
  const pegFrame = new THREE.Mesh(new THREE.BoxGeometry(2.68, 1.18, 0.06), darkMat);
  pegFrame.position.set(0, 1.78, -0.4);
  const pegFace = new THREE.Mesh(new THREE.PlaneGeometry(2.58, 1.08), pegMat);
  pegFace.position.set(0, 1.78, -0.365);
  g.add(pegFrame, pegFace);
  return g;
}

function buildTireRack(darkMat: THREE.Material, rubberMat: THREE.Material, alloyMat: THREE.Material): THREE.Group {
  const g = new THREE.Group();
  const w = 2.45;
  const h = 2.18;
  // Frame posts
  for (const lx of [-w * 0.5, w * 0.5]) {
    for (const lz of [-0.34, 0.34]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.06, h, 0.06), darkMat);
      post.position.set(lx, h * 0.5, lz);
      g.add(post);
    }
  }
  const tireGeo = new THREE.TorusGeometry(0.27, 0.105, 8, 18);
  const rimGeo = new THREE.CylinderGeometry(0.18, 0.18, 0.16, 12);
  rimGeo.rotateZ(Math.PI / 2);
  for (const ry of [0.36, 1.24]) {
    for (const rz of [-0.26, 0.26]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(w, 0.05, 0.05), darkMat);
      rail.position.set(0, ry, rz);
      g.add(rail);
    }
    for (let i = 0; i < 6; i++) {
      const tx = -w * 0.5 + 0.28 + i * 0.38;
      const tire = new THREE.Mesh(tireGeo, rubberMat);
      tire.rotation.y = Math.PI / 2;
      tire.position.set(tx, ry + 0.33, 0);
      tire.castShadow = true;
      g.add(tire);
      if (i % 2 === 0) {
        const rim = new THREE.Mesh(rimGeo, alloyMat);
        rim.position.set(tx, ry + 0.33, 0);
        g.add(rim);
      }
    }
  }
  return g;
}

function buildOilDrumCluster(darkMat: THREE.Material): THREE.Group {
  const g = new THREE.Group();
  const colors = [0xb91c1c, 0x1d4ed8, 0xd97706];
  const positions = [
    [-0.36, 0],
    [0.36, 0.06],
    [0.0, 0.58],
  ];
  const bodyGeo = new THREE.CylinderGeometry(0.29, 0.29, 0.88, 14);
  const ringGeo = new THREE.TorusGeometry(0.295, 0.015, 6, 16);
  ringGeo.rotateX(Math.PI / 2);
  for (let i = 0; i < positions.length; i++) {
    const mat = new THREE.MeshStandardMaterial({ color: colors[i], roughness: 0.42, metalness: 0.55 });
    const drum = new THREE.Mesh(bodyGeo, mat);
    drum.position.set(positions[i][0], 0.44, positions[i][1]);
    drum.castShadow = true;
    g.add(drum);
    for (const ry of [0.22, 0.64]) {
      const hoop = new THREE.Mesh(ringGeo, darkMat);
      hoop.position.set(positions[i][0], ry, positions[i][1]);
      g.add(hoop);
    }
  }
  return g;
}

function buildCompressor(blueMat: THREE.Material, darkMat: THREE.Material, chromeMat: THREE.Material): THREE.Group {
  const g = new THREE.Group();
  const tank = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 1.05, 14), blueMat);
  tank.rotation.z = Math.PI / 2;
  tank.position.set(0, 0.34, 0);
  g.add(tank);
  for (const wx of [-0.34, 0.34]) {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.2, 0.38), darkMat);
    leg.position.set(wx, 0.1, 0);
    g.add(leg);
  }
  const motor = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.3, 12), darkMat);
  motor.rotation.z = Math.PI / 2;
  motor.position.set(-0.22, 0.68, 0);
  const pump = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.28, 0.26), chromeMat);
  pump.position.set(0.24, 0.68, 0);
  g.add(motor, pump);
  return g;
}

function buildSafetyCone(orangeMat: THREE.Material, whiteMat: THREE.Material): THREE.Group {
  const g = new THREE.Group();
  const base = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.04, 0.32), orangeMat);
  base.position.y = 0.02;
  const cone = new THREE.Mesh(new THREE.ConeGeometry(0.125, 0.56, 10), orangeMat);
  cone.position.y = 0.31;
  const stripe = new THREE.Mesh(new THREE.CylinderGeometry(0.072, 0.088, 0.1, 10), whiteMat);
  stripe.position.y = 0.34;
  g.add(base, cone, stripe);
  return g;
}

/**
 * Constructs a grounded, enclosed Polish motorsport workshop garage ("ŻELBET GARAGE")
 * with a hydraulic 2-post car lift, recessed inspection pit, rolling tool cabinets,
 * workbenches, tire racks, banners, steel roof trusses, and overhead linear LED fixtures.
 */
export function buildGarageScene(options: GarageSceneOptions): GarageSceneBundle {
  const { isMobile, isSoftwareGl, moteCount, extraLights, anisotropy = 4 } = options;
  const texturesToDispose: THREE.Texture[] = [];
  const group = new THREE.Group();

  const floorTex = createEpoxyFloorTexture(texturesToDispose, anisotropy, isMobile);
  const wallTex = createCorrugatedWallTexture(texturesToDispose, 8, 2);
  const doorTex = createRollupDoorTexture(texturesToDispose);
  const hazardTex = createHazardTexture(texturesToDispose, 8, 1);
  const pegTex = createPegboardTexture(texturesToDispose);
  const dynoTex = createDynoScreenTexture(texturesToDispose);
  const mainBannerTex = createBannerTexture(
    texturesToDispose,
    'ŻELBET GARAGE',
    'SERWIS  ·  TUNING  ·  DRIFT  ·  MOTORSPORT',
    '#f59e0b',
  );
  const leftBannerTex = createBannerTexture(
    texturesToDispose,
    'ETERNITE RACING',
    'WARSZTAT  GŁÓWNY  ·  SEZON  2026',
    '#38bdf8',
  );
  const rightBannerTex = createBannerTexture(
    texturesToDispose,
    'HAMOWNIA & DRIFT',
    'FWD  ·  RWD  ·  AWD  ·  CUSTOM  BUILDS',
    '#ef4444',
  );

  // Shared PBR material palette (varied roughness/metalness for crisp contrast)
  const floorMat = new THREE.MeshStandardMaterial({
    map: floorTex,
    color: 0xffffff,
    roughness: isMobile ? 0.56 : 0.42,
    metalness: isMobile ? 0.08 : 0.22,
  });
  const wallUpperMat = new THREE.MeshStandardMaterial({
    map: wallTex,
    color: 0x9aa6b8,
    roughness: 0.72,
    metalness: 0.35,
  });
  const dadoMat = new THREE.MeshStandardMaterial({
    color: 0x383f4a,
    roughness: 0.86,
    metalness: 0.05,
  });
  const ceilingMat = new THREE.MeshStandardMaterial({
    color: 0x181e27,
    roughness: 0.9,
    metalness: 0.15,
  });
  const steelMat = new THREE.MeshStandardMaterial({
    color: 0x1f2733,
    roughness: 0.44,
    metalness: 0.78,
  });
  const liftYellowMat = new THREE.MeshStandardMaterial({
    color: 0xeab308,
    roughness: 0.36,
    metalness: 0.35,
  });
  const hazardMat = new THREE.MeshStandardMaterial({
    map: hazardTex,
    roughness: 0.58,
    metalness: 0.18,
  });
  const hydBlueMat = new THREE.MeshStandardMaterial({
    color: 0x2563eb,
    roughness: 0.34,
    metalness: 0.65,
  });
  const redToolMat = new THREE.MeshStandardMaterial({
    color: 0xdc2626,
    roughness: 0.34,
    metalness: 0.42,
  });
  const chromeMat = new THREE.MeshStandardMaterial({
    color: 0xdbe4f0,
    roughness: 0.22,
    metalness: 0.92,
  });
  const woodMat = new THREE.MeshStandardMaterial({
    color: 0x8b5a2b,
    roughness: 0.74,
    metalness: 0.04,
  });
  const rubberMat = new THREE.MeshStandardMaterial({
    color: 0x14171c,
    roughness: 0.92,
    metalness: 0.04,
  });
  const stripeAmberMat = new THREE.MeshStandardMaterial({
    color: 0xf59e0b,
    roughness: 0.65,
    metalness: 0.05,
  });
  const stripeRedMat = new THREE.MeshStandardMaterial({
    color: 0xef4444,
    roughness: 0.62,
    metalness: 0.05,
  });
  const whitePaintMat = new THREE.MeshStandardMaterial({
    color: 0xe2e8f0,
    roughness: 0.7,
    metalness: 0.04,
  });
  const orangeMat = new THREE.MeshStandardMaterial({
    color: 0xf97316,
    roughness: 0.55,
    metalness: 0.05,
  });
  const pegMat = new THREE.MeshStandardMaterial({
    map: pegTex,
    roughness: 0.62,
    metalness: 0.35,
  });
  const dynoMat = new THREE.MeshBasicMaterial({ map: dynoTex });
  // Restrained emissive intensity keeps linear LEDs crisp without blooming into haze
  const ledWhiteMat = new THREE.MeshBasicMaterial({ color: 0xf1f5f9 });
  const ledWarmMat = new THREE.MeshBasicMaterial({ color: 0xfef3c7 });
  const windowGlassMat = new THREE.MeshBasicMaterial({ color: 0x4b6a92 });

  // 1. Workshop dimensions: X in [-14.5, 14.5] (29m), Z in [-13, 12] (25m), height 8.4m
  const W = 29;
  const D = 25;
  const H = 8.4;
  const zMin = -13;
  const zMax = 12;
  const zCenter = (zMin + zMax) * 0.5;

  const floor = new THREE.Mesh(new THREE.PlaneGeometry(W, D), floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.position.set(0, 0, zCenter);
  floor.receiveShadow = true;
  group.add(floor);

  // Subtle hero inspection bay pad (top at y = 0.008, cleanly below contact shadow disc at 0.025)
  const heroPadMat = new THREE.MeshStandardMaterial({
    color: 0x252c36,
    roughness: 0.72,
    metalness: 0.12,
  });
  const heroPad = new THREE.Mesh(new THREE.BoxGeometry(6.4, 0.008, 4.1), heroPadMat);
  heroPad.position.set(0, 0.004, 0);
  heroPad.receiveShadow = true;
  group.add(heroPad);

  const heroBorderMat = new THREE.MeshStandardMaterial({
    color: 0x64748b,
    roughness: 0.45,
    metalness: 0.65,
  });
  for (const sz of [-2.08, 2.08]) {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(6.52, 0.014, 0.08), heroBorderMat);
    rail.position.set(0, 0.007, sz);
    group.add(rail);
  }
  for (const sx of [-3.22, 3.22]) {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.014, 4.24), heroBorderMat);
    rail.position.set(sx, 0.007, 0);
    group.add(rail);
  }
  // Yellow workshop corner ticks framing hero car
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const lx = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.01, 0.12), stripeAmberMat);
      lx.position.set(sx * 3.05, 0.005, sz * 2.48);
      const lz = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.01, 0.95), stripeAmberMat);
      lz.position.set(sx * 3.47, 0.005, sz * 2.06);
      group.add(lx, lz);
    }
  }

  // Painted floor lane lines for side parking bays
  for (const bayX of [-10.1, 10.1]) {
    for (const dz of [-1.85, 1.85]) {
      const line = new THREE.Mesh(new THREE.BoxGeometry(4.8, 0.008, 0.08), whitePaintMat);
      line.position.set(bayX, 0.004, -0.6 + dz);
      group.add(line);
    }
  }
  // Painted rear service walkway line dividing hero zone from lift/pit zone
  const dividerLine = new THREE.Mesh(new THREE.BoxGeometry(W - 2.6, 0.008, 0.1), stripeAmberMat);
  dividerLine.position.set(0, 0.004, -3.75);
  group.add(dividerLine);

  // 2. Enclosed Walls + Concrete Dado + Red/Amber Workshop Stripe
  const addWall = (w: number, x: number, z: number, rotY: number) => {
    const wg = new THREE.Group();
    wg.position.set(x, 0, z);
    wg.rotation.y = rotY;

    const dado = new THREE.Mesh(new THREE.BoxGeometry(w, 2.2, 0.25), dadoMat);
    dado.position.y = 1.1;
    dado.receiveShadow = true;
    wg.add(dado);

    const stripeTop = new THREE.Mesh(new THREE.BoxGeometry(w, 0.14, 0.28), stripeRedMat);
    stripeTop.position.y = 2.24;
    const stripeLow = new THREE.Mesh(new THREE.BoxGeometry(w, 0.08, 0.28), stripeAmberMat);
    stripeLow.position.y = 2.08;
    const baseHazard = new THREE.Mesh(new THREE.BoxGeometry(w, 0.16, 0.27), hazardMat);
    baseHazard.position.y = 0.08;
    wg.add(stripeTop, stripeLow, baseHazard);

    const upper = new THREE.Mesh(new THREE.BoxGeometry(w, H - 2.28, 0.24), wallUpperMat);
    upper.position.y = 2.28 + (H - 2.28) * 0.5;
    wg.add(upper);

    group.add(wg);
  };
  addWall(W, 0, zMin, 0); // Back wall (-Z)
  addWall(W, 0, zMax, Math.PI); // Front wall (+Z)
  addWall(D, -W * 0.5, zCenter, Math.PI / 2); // Left wall (-X)
  addWall(D, W * 0.5, zCenter, -Math.PI / 2); // Right wall (+X)

  // High frosted clerestory windows along back wall (-Z) and left wall (-X)
  for (let i = -2; i <= 2; i++) {
    const win = new THREE.Mesh(new THREE.BoxGeometry(4.2, 1.35, 0.08), windowGlassMat);
    win.position.set(i * 5.2, 6.25, zMin + 0.14);
    const frame = new THREE.Mesh(new THREE.BoxGeometry(4.4, 1.5, 0.06), steelMat);
    frame.position.set(i * 5.2, 6.25, zMin + 0.11);
    group.add(frame, win);
  }
  for (let i = -1; i <= 1; i++) {
    const win = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.35, 5.2), windowGlassMat);
    win.position.set(-W * 0.5 + 0.14, 6.25, zCenter + i * 7.2);
    group.add(win);
  }

  // Rolling shutter garage doors on front (+Z) & right (+X) walls
  const doorMat = new THREE.MeshStandardMaterial({ map: doorTex, roughness: 0.55, metalness: 0.45 });
  const frontDoor = new THREE.Mesh(new THREE.BoxGeometry(6.8, 4.4, 0.12), doorMat);
  frontDoor.position.set(0, 2.2, zMax - 0.16);
  const frontDoorFrame = new THREE.Mesh(new THREE.BoxGeometry(7.2, 4.65, 0.1), steelMat);
  frontDoorFrame.position.set(0, 2.32, zMax - 0.12);
  group.add(frontDoorFrame, frontDoor);

  const sideDoor = new THREE.Mesh(new THREE.BoxGeometry(0.12, 4.2, 5.4), doorMat);
  sideDoor.position.set(W * 0.5 - 0.16, 2.1, 6.2);
  const sideDoorFrame = new THREE.Mesh(new THREE.BoxGeometry(0.1, 4.45, 5.8), steelMat);
  sideDoorFrame.position.set(W * 0.5 - 0.12, 2.22, 6.2);
  group.add(sideDoorFrame, sideDoor);

  // 3. Ceiling Deck, Steel I-beam Wall Columns & Overhead Roof Trusses
  const ceiling = new THREE.Mesh(new THREE.PlaneGeometry(W, D), ceilingMat);
  ceiling.rotation.x = Math.PI / 2;
  ceiling.position.set(0, H, zCenter);
  group.add(ceiling);

  const trussXPositions = [-14.2, -9.4, -4.7, 0, 4.7, 9.4, 14.2];
  for (const tx of trussXPositions) {
    // Wall columns tucked flush along wall face so mounted banners sit cleanly in front!
    const colBack = new THREE.Mesh(new THREE.BoxGeometry(0.28, H, 0.22), steelMat);
    colBack.position.set(tx, H * 0.5, zMin + 0.14);
    const colFront = new THREE.Mesh(new THREE.BoxGeometry(0.28, H, 0.22), steelMat);
    colFront.position.set(tx, H * 0.5, zMax - 0.14);
    group.add(colBack, colFront);
  }
  const trussZPositions = [-11.5, -5.8, 0, 5.8, 10.6];
  for (const tz of trussZPositions) {
    const beam = new THREE.Mesh(new THREE.BoxGeometry(W - 0.4, 0.32, 0.26), steelMat);
    beam.position.set(0, 7.25, tz);
    group.add(beam);
    const subBeam = new THREE.Mesh(new THREE.BoxGeometry(W - 0.4, 0.14, 0.14), steelMat);
    subBeam.position.set(0, 6.72, tz);
    group.add(subBeam);
  }

  // Suspended linear industrial LED light fixtures (aligned neatly above hero + lift + pit)
  const fixtureSpecs = [
    { x: 0, z: -1.6, len: 5.4, mat: ledWhiteMat },
    { x: 0, z: 1.6, len: 5.4, mat: ledWhiteMat },
    { x: -4.75, z: -6.95, len: 4.8, mat: ledWarmMat },
    { x: 4.55, z: -7.15, len: 4.8, mat: ledWhiteMat },
    { x: -10.1, z: -0.6, len: 4.0, mat: ledWarmMat },
    { x: 10.1, z: -0.6, len: 4.0, mat: ledWhiteMat },
  ];
  for (const fx of fixtureSpecs) {
    const housing = new THREE.Mesh(new THREE.BoxGeometry(fx.len, 0.12, 0.38), steelMat);
    housing.position.set(fx.x, 5.85, fx.z);
    const strip = new THREE.Mesh(new THREE.BoxGeometry(fx.len - 0.18, 0.05, 0.26), fx.mat);
    strip.position.set(fx.x, 5.77, fx.z);
    group.add(housing, strip);
    // Suspension rods
    for (const dx of [-fx.len * 0.38, fx.len * 0.38]) {
      const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 1.4, 6), steelMat);
      rod.position.set(fx.x + dx, 6.55, fx.z);
      group.add(rod);
    }
  }

  // 4. Banners & Signage mounted cleanly IN FRONT of the steel wall columns with backing frames
  const mainBannerBack = new THREE.Mesh(new THREE.BoxGeometry(11.1, 2.95, 0.08), steelMat);
  mainBannerBack.position.set(0, 4.15, zMin + 0.32);
  const mainBanner = new THREE.Mesh(
    new THREE.PlaneGeometry(10.8, 2.7),
    new THREE.MeshBasicMaterial({ map: mainBannerTex }),
  );
  mainBanner.position.set(0, 4.15, zMin + 0.37);
  group.add(mainBannerBack, mainBanner);

  const leftBannerBack = new THREE.Mesh(new THREE.BoxGeometry(0.08, 2.28, 8.48), steelMat);
  leftBannerBack.position.set(-W * 0.5 + 0.3, 4.1, -3.5);
  const leftBanner = new THREE.Mesh(
    new THREE.PlaneGeometry(8.2, 2.05),
    new THREE.MeshBasicMaterial({ map: leftBannerTex }),
  );
  leftBanner.rotation.y = Math.PI / 2;
  leftBanner.position.set(-W * 0.5 + 0.35, 4.1, -3.5);
  group.add(leftBannerBack, leftBanner);

  const rightBannerBack = new THREE.Mesh(new THREE.BoxGeometry(0.08, 2.28, 8.48), steelMat);
  rightBannerBack.position.set(W * 0.5 - 0.3, 4.1, -3.5);
  const rightBanner = new THREE.Mesh(
    new THREE.PlaneGeometry(8.2, 2.05),
    new THREE.MeshBasicMaterial({ map: rightBannerTex }),
  );
  rightBanner.rotation.y = -Math.PI / 2;
  rightBanner.position.set(W * 0.5 - 0.35, 4.1, -3.5);
  group.add(rightBannerBack, rightBanner);

  // 5. Hydraulic 2-Post Car Lift (Slot 0) & Recessed Service Pit (Slot 1)
  const liftSlot = GARAGE_CAR_SLOTS[0];
  const lift = buildHydraulicLift(hazardMat, liftYellowMat, steelMat, hydBlueMat, rubberMat);
  lift.position.set(liftSlot.x, 0, liftSlot.z);
  lift.rotation.y = liftSlot.rotY;
  group.add(lift);

  const pitSlot = GARAGE_CAR_SLOTS[1];
  const pit = buildServicePit(hazardMat, steelMat, redToolMat);
  pit.position.set(pitSlot.x, 0, pitSlot.z);
  pit.rotation.y = pitSlot.rotY;
  group.add(pit);

  // 6. Rich Workshop Equipment & Props (all grounded at y = 0)
  // Back wall center workbench + rolling tool cabinets flanking it
  const backBench = buildWorkbench(steelMat, woodMat, redToolMat, chromeMat, pegMat, dynoMat);
  backBench.position.set(0, 0, zMin + 0.72);
  group.add(backBench);

  const cabA = buildToolCabinet(redToolMat, steelMat, chromeMat);
  cabA.position.set(-2.25, 0, zMin + 0.65);
  group.add(cabA);

  const cabB = buildToolCabinet(redToolMat, steelMat, chromeMat);
  cabB.position.set(2.25, 0, zMin + 0.65);
  group.add(cabB);

  // Left wall tire rack & oil drums near lift bay
  const tireRackL = buildTireRack(steelMat, rubberMat, chromeMat);
  tireRackL.rotation.y = Math.PI / 2;
  tireRackL.position.set(-W * 0.5 + 0.62, 0, -8.2);
  group.add(tireRackL);

  const drumsL = buildOilDrumCluster(steelMat);
  drumsL.position.set(-12.2, 0, -10.8);
  group.add(drumsL);

  // Right wall tire rack & air compressor near service pit
  const tireRackR = buildTireRack(steelMat, rubberMat, chromeMat);
  tireRackR.rotation.y = -Math.PI / 2;
  tireRackR.position.set(W * 0.5 - 0.62, 0, -8.2);
  group.add(tireRackR);

  const compressor = buildCompressor(hydBlueMat, steelMat, chromeMat);
  compressor.position.set(11.6, 0, -11.4);
  group.add(compressor);

  // Extra rolling tool cabinet near right bay
  const cabSide = buildToolCabinet(redToolMat, steelMat, chromeMat);
  cabSide.rotation.y = -Math.PI / 2;
  cabSide.position.set(W * 0.5 - 0.65, 0, -4.4);
  group.add(cabSide);

  // Side left workbench near left bay
  const sideBench = buildWorkbench(steelMat, woodMat, redToolMat, chromeMat, pegMat, dynoMat);
  sideBench.rotation.y = Math.PI / 2;
  sideBench.position.set(-W * 0.5 + 0.72, 0, 5.4);
  group.add(sideBench);

  // Safety cones framing the lift columns and service pit approach
  const conePositions = [
    [-8.6, -5.2],
    [-2.7, -5.0],
    [2.5, -5.1],
    [8.2, -5.3],
  ];
  for (const [cx, cz] of conePositions) {
    const cone = buildSafetyCone(orangeMat, whitePaintMat);
    cone.position.set(cx, 0, cz);
    group.add(cone);
  }

  // Red floor jack ("żaba") resting beside the hero bay
  const floorJack = new THREE.Group();
  const fjBody = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.14, 0.28), redToolMat);
  fjBody.position.y = 0.09;
  const fjArm = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.06, 0.12), steelMat);
  fjArm.position.set(0.14, 0.18, 0);
  fjArm.rotation.z = -0.18;
  const fjHandle = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 1.05, 8), chromeMat);
  fjHandle.position.set(-0.48, 0.56, 0);
  fjHandle.rotation.z = 0.42;
  const fjWheelGeo = new THREE.CylinderGeometry(0.045, 0.045, 0.04, 8);
  fjWheelGeo.rotateX(Math.PI / 2);
  for (const wx of [-0.26, 0.26]) {
    for (const wz of [-0.15, 0.15]) {
      const fw = new THREE.Mesh(fjWheelGeo, rubberMat);
      fw.position.set(wx, 0.045, wz);
      floorJack.add(fw);
    }
  }
  floorJack.add(fjBody, fjArm, fjHandle);
  floorJack.position.set(-3.75, 0, -2.65);
  floorJack.rotation.y = 0.42;
  group.add(floorJack);

  // Fire extinguisher mounted near main garage door
  const extGroup = new THREE.Group();
  const extTank = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.48, 10), redToolMat);
  extTank.position.y = 0.24;
  const extNoz = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.08, 0.1), steelMat);
  extNoz.position.set(0.04, 0.52, 0);
  extGroup.add(extTank, extNoz);
  extGroup.position.set(4.1, 0.9, zMax - 0.34);
  group.add(extGroup);

  // Subtle bay PointLights on desktop GPU only (skipped on mobile & software GL)
  if (extraLights && !isMobile && !isSoftwareGl) {
    const liftLight = new THREE.PointLight(0xffedd5, 9.5, 14, 1.5);
    liftLight.position.set(liftSlot.x, 4.9, liftSlot.z + 0.6);
    const pitLight = new THREE.PointLight(0xe0f2fe, 8.5, 14, 1.5);
    pitLight.position.set(pitSlot.x, 4.8, pitSlot.z + 0.6);
    group.add(liftLight, pitLight);
  }

  // Optional gentle floating dust motes (desktop only; 0 on mobile!)
  let motes: THREE.Points | null = null;
  if (moteCount > 0) {
    const motePositions = new Float32Array(moteCount * 3);
    for (let i = 0; i < moteCount; i++) {
      motePositions[i * 3] = (Math.random() - 0.5) * 20;
      motePositions[i * 3 + 1] = 0.6 + Math.random() * 5.2;
      motePositions[i * 3 + 2] = (Math.random() - 0.5) * 18 - 1.5;
    }
    const moteGeo = new THREE.BufferGeometry();
    moteGeo.setAttribute('position', new THREE.BufferAttribute(motePositions, 3));
    const moteTex = makeCanvasTexture(
      32,
      32,
      (ctx, w, h) => {
        const gr = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
        gr.addColorStop(0, 'rgba(255,250,235,0.9)');
        gr.addColorStop(1, 'rgba(255,250,235,0)');
        ctx.fillStyle = gr;
        ctx.fillRect(0, 0, w, h);
      },
      { srgb: true, store: texturesToDispose },
    );
    const moteMat = new THREE.PointsMaterial({
      size: 0.09,
      map: moteTex,
      transparent: true,
      opacity: 0.36,
      depthWrite: false,
    });
    motes = new THREE.Points(moteGeo, moteMat);
    group.add(motes);
  }

  return {
    group,
    texturesToDispose,
    update(dt: number, elapsedSec: number) {
      if (motes) {
        motes.rotation.y += dt * 0.02;
        const pos = motes.geometry.getAttribute('position') as THREE.BufferAttribute;
        const arr = pos.array as Float32Array;
        for (let i = 1; i < arr.length; i += 3) {
          arr[i] += Math.sin(elapsedSec * 0.7 + i) * dt * 0.06;
          if (arr[i] > 5.8) arr[i] = 0.8;
          if (arr[i] < 0.6) arr[i] = 5.4;
        }
        pos.needsUpdate = true;
      }
    },
  };
}
