import * as THREE from 'three';
import { CAR_CATALOG } from './catalog';
import { CarId, CarLiveryConfig } from './types';

export interface CarModelRig {
  root: THREE.Group;
  bodyGroup: THREE.Group;
  cabinExteriorParts: THREE.Object3D[];
  frontLeftPivot: THREE.Group;
  frontRightPivot: THREE.Group;
  wheels: THREE.Object3D[];
  brakeLightsMat: THREE.MeshStandardMaterial;
  nitroFlames: THREE.Mesh[];
  backfireFlames: THREE.Mesh[];
  mixerDrum?: THREE.Group;
}

type Pt2 = [number, number];

type BodyFamily =
  | 'maluch'
  | 'city_hatch'
  | 'hot_hatch'
  | 'suv'
  | 'wedge_sedan'
  | 'sedan'
  | 'luxury_sedan'
  | 'coupe'
  | 'fastback_911'
  | 'gt_long'
  | 'mid_super'
  | 'hyper_veyron'
  | 'hyper_ev'
  | 'hyper_jesko'
  | 'boss_muscle';

/** Linearly samples the upper Y boundary of a closed clockwise/CCW side-profile polygon at world X. */
function evalProfileTopY(pts: Pt2[], x: number, fallback: number): number {
  let maxY = -Infinity;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    const minX = Math.min(a[0], b[0]);
    const maxX = Math.max(a[0], b[0]);
    if (x >= minX - 1e-4 && x <= maxX + 1e-4) {
      const dx = b[0] - a[0];
      if (Math.abs(dx) < 1e-4) {
        maxY = Math.max(maxY, a[1], b[1]);
      } else {
        const t = THREE.MathUtils.clamp((x - a[0]) / dx, 0, 1);
        maxY = Math.max(maxY, a[1] + (b[1] - a[1]) * t);
      }
    }
  }
  return Number.isFinite(maxY) ? maxY : fallback;
}

/** Linearly samples the frontmost (+X) surface coordinate of a side profile at height Y. */
function evalProfileFrontX(pts: Pt2[], y: number, fallback: number): number {
  let best = -Infinity;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    const minY = Math.min(a[1], b[1]);
    const maxY = Math.max(a[1], b[1]);
    if (y >= minY - 1e-4 && y <= maxY + 1e-4) {
      const dy = b[1] - a[1];
      if (Math.abs(dy) < 1e-4) {
        best = Math.max(best, a[0], b[0]);
      } else {
        const t = THREE.MathUtils.clamp((y - a[1]) / dy, 0, 1);
        best = Math.max(best, a[0] + (b[0] - a[0]) * t);
      }
    }
  }
  return Number.isFinite(best) ? best : fallback;
}

/** Linearly samples the rearmost (-X) surface coordinate of a side profile at height Y. */
function evalProfileRearX(pts: Pt2[], y: number, fallback: number): number {
  let best = Infinity;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    const minY = Math.min(a[1], b[1]);
    const maxY = Math.max(a[1], b[1]);
    if (y >= minY - 1e-4 && y <= maxY + 1e-4) {
      const dy = b[1] - a[1];
      if (Math.abs(dy) < 1e-4) {
        best = Math.min(best, a[0], b[0]);
      } else {
        const t = THREE.MathUtils.clamp((y - a[1]) / dy, 0, 1);
        best = Math.min(best, a[0] + (b[0] - a[0]) * t);
      }
    }
  }
  return Number.isFinite(best) ? best : fallback;
}

function extrudeProfile(pts: Pt2[], depth: number, bevelSize = 0.032, bevelThickness = 0.036): THREE.ExtrudeGeometry {
  const s = new THREE.Shape();
  s.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) {
    s.lineTo(pts[i][0], pts[i][1]);
  }
  s.closePath();
  const geo = new THREE.ExtrudeGeometry(s, {
    depth,
    bevelEnabled: true,
    bevelThickness,
    bevelSize,
    bevelSegments: 2,
  });
  geo.translate(0, 0, -depth * 0.5);
  return geo;
}

function makeWheelAssembly(
  radius: number,
  width: number,
  rimColor: number,
  caliperColor: number,
  sideSign: -1 | 1,
  opts?: { knobbly?: boolean; tractorLug?: boolean; spokeCount?: number },
): { mount: THREE.Group; spin: THREE.Group } {
  const mount = new THREE.Group();
  const spin = new THREE.Group();
  mount.add(spin);

  const tireMat = new THREE.MeshStandardMaterial({ color: 0x171a20, roughness: 0.88, metalness: 0.05 });
  const rimMat = new THREE.MeshStandardMaterial({ color: rimColor, roughness: 0.2, metalness: 0.88 });
  const darkRimMat = new THREE.MeshStandardMaterial({ color: 0x1b2029, roughness: 0.48, metalness: 0.68 });
  const rotorMat = new THREE.MeshStandardMaterial({ color: 0xa1a8b3, roughness: 0.34, metalness: 0.84 });
  const caliperMat = new THREE.MeshStandardMaterial({ color: caliperColor, roughness: 0.36, metalness: 0.42 });

  const outerR = opts?.tractorLug ? radius * 0.94 : opts?.knobbly ? radius * 0.96 : radius;
  const tire = new THREE.Mesh(new THREE.CylinderGeometry(outerR, outerR, width * 0.92, 28), tireMat);
  tire.rotation.x = Math.PI / 2;
  tire.castShadow = true;
  spin.add(tire);

  const shoulderGeo = new THREE.TorusGeometry(outerR * 0.855, outerR * 0.145, 8, 28);
  const outerShoulder = new THREE.Mesh(shoulderGeo, tireMat);
  outerShoulder.position.z = sideSign * (width * 0.33);
  const innerShoulder = new THREE.Mesh(shoulderGeo, tireMat);
  innerShoulder.position.z = -sideSign * (width * 0.33);
  spin.add(outerShoulder, innerShoulder);

  // Off-road / Tractor raised tread lugs
  if (opts?.tractorLug || opts?.knobbly) {
    const lugCount = opts.tractorLug ? 18 : 20;
    const lugH = opts.tractorLug ? radius * 0.08 : radius * 0.045;
    const lugW = opts.tractorLug ? width * 0.56 : width * 0.42;
    const lugGeo = new THREE.BoxGeometry(radius * (opts.tractorLug ? 0.12 : 0.1), lugH, lugW);
    for (let i = 0; i < lugCount; i++) {
      const a = (i / lugCount) * Math.PI * 2;
      const side = i % 2 === 0 ? -1 : 1;
      const lug = new THREE.Mesh(lugGeo, tireMat);
      lug.position.set(Math.cos(a) * (outerR + lugH * 0.25), Math.sin(a) * (outerR + lugH * 0.25), side * width * 0.16);
      lug.rotation.z = a - Math.PI / 2;
      lug.rotation.y = opts.tractorLug ? side * 0.38 : 0;
      spin.add(lug);
    }
  }

  // Rim barrel & machined lip
  const rimRatio = opts?.tractorLug ? 0.56 : 0.66;
  const barrel = new THREE.Mesh(
    new THREE.CylinderGeometry(outerR * (rimRatio + 0.01), outerR * (rimRatio + 0.01), width * 0.98, 22),
    darkRimMat,
  );
  barrel.rotation.x = Math.PI / 2;
  spin.add(barrel);

  const rimZ = sideSign * (width * 0.49);
  const rimRing = new THREE.Mesh(
    new THREE.TorusGeometry(outerR * rimRatio, outerR * 0.048, 8, 24),
    rimMat,
  );
  rimRing.position.z = rimZ;
  spin.add(rimRing);

  // Dish / spokes
  if (opts?.tractorLug) {
    const dish = new THREE.Mesh(
      new THREE.CylinderGeometry(outerR * 0.52, outerR * 0.44, 0.055, 18),
      rimMat,
    );
    dish.rotation.x = Math.PI / 2;
    dish.position.z = rimZ - sideSign * 0.03;
    spin.add(dish);
    const boltGeo = new THREE.CylinderGeometry(outerR * 0.035, outerR * 0.035, 0.08, 6);
    boltGeo.rotateX(Math.PI / 2);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const b = new THREE.Mesh(boltGeo, darkRimMat);
      b.position.set(Math.cos(a) * outerR * 0.34, Math.sin(a) * outerR * 0.34, rimZ - sideSign * 0.01);
      spin.add(b);
    }
  } else {
    const spokes = opts?.spokeCount ?? 5;
    const spokeGeo = new THREE.BoxGeometry(outerR * 0.058, outerR * (rimRatio * 0.86), 0.032);
    for (let s = 0; s < spokes; s++) {
      const baseAng = (s * Math.PI * 2) / spokes;
      for (const spread of [-0.18, 0.18]) {
        const spoke = new THREE.Mesh(spokeGeo, rimMat);
        const a = baseAng + spread;
        spoke.position.set(Math.sin(a) * outerR * 0.34, Math.cos(a) * outerR * 0.34, rimZ - sideSign * 0.016);
        spoke.rotation.z = -(baseAng + spread * 1.4);
        spin.add(spoke);
      }
    }
  }

  // Center hub + lug nuts + center cap
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(outerR * 0.18, outerR * 0.18, width * 1.02, 14), rimMat);
  hub.rotation.x = Math.PI / 2;
  spin.add(hub);
  const centerCap = new THREE.Mesh(
    new THREE.CylinderGeometry(outerR * 0.082, outerR * 0.082, width * 1.06, 12),
    caliperMat,
  );
  centerCap.rotation.x = Math.PI / 2;
  spin.add(centerCap);

  // Static vented brake rotor + caliper (inside wheel barrel, never sticking through tire!)
  if (!opts?.tractorLug) {
    const rotor = new THREE.Mesh(new THREE.CylinderGeometry(outerR * 0.5, outerR * 0.5, 0.04, 18), rotorMat);
    rotor.rotation.x = Math.PI / 2;
    rotor.position.z = sideSign * (width * 0.14);
    mount.add(rotor);
    const caliper = new THREE.Mesh(new THREE.BoxGeometry(outerR * 0.24, outerR * 0.38, 0.095), caliperMat);
    caliper.position.set(outerR * 0.29, outerR * 0.12, sideSign * (width * 0.2));
    caliper.rotation.z = -0.35;
    mount.add(caliper);
  }

  return { mount, spin };
}

/** Creates a curved half-ring fender arch flare seated cleanly over a wheel well (no boxy slab crossing the hub!). */
function addWheelArchFlare(
  parent: THREE.Group,
  x: number,
  centerY: number,
  z: number,
  wheelR: number,
  flareWidth: number,
  tubeR: number,
  mat: THREE.Material,
  arcStart = -0.14,
  arcLen = Math.PI + 0.28,
): void {
  const arch = new THREE.Mesh(
    new THREE.TorusGeometry(wheelR * 1.13, tubeR, 8, 18, arcLen),
    mat,
  );
  arch.position.set(x, centerY, z);
  arch.rotation.z = arcStart;
  arch.scale.set(1, 0.94, flareWidth / Math.max(0.02, tubeR * 2));
  arch.castShadow = true;
  parent.add(arch);
}

/** Connects two 3D points cleanly with a cylinder rod (zero gaps or guesswork angles!). */
function makeTubeBetween(
  a: THREE.Vector3,
  b: THREE.Vector3,
  radiusTop: number,
  radiusBottom: number,
  mat: THREE.Material,
  radialSegments = 8,
): THREE.Mesh {
  const dir = new THREE.Vector3().subVectors(b, a);
  const len = Math.max(0.01, dir.length());
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radiusTop, radiusBottom, len, radialSegments), mat);
  mesh.position.addVectors(a, b).multiplyScalar(0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  mesh.castShadow = true;
  return mesh;
}

/** Builds a realistic painted two-layer greenhouse cabin with distinct A/B/C pillars, recessed glass, and roof cap. */
function buildSculptedCabin(
  bodyGroup: THREE.Group,
  cabinExteriorParts: THREE.Object3D[],
  params: {
    xCenter: number;
    baseY: number;
    cabLen: number;
    cabH: number;
    cabWidth: number;
    frontTopFrac: number;
    rearTopFrac: number;
    roofColorMat: THREE.Material;
    pillarMat: THREE.Material;
    glassMat: THREE.Material;
    trimMat: THREE.Material;
    chromeMat: THREE.Material;
    hatchBack?: boolean;
    twoDoor?: boolean;
    mirrorMat?: THREE.Material;
    hasWipers?: boolean;
    hasSharkFin?: boolean;
    roofRailsMat?: THREE.Material;
  },
): { roofTopY: number; roofFrontX: number; roofRearX: number } {
  const {
    xCenter,
    baseY,
    cabLen,
    cabH,
    cabWidth,
    frontTopFrac,
    rearTopFrac,
    roofColorMat,
    pillarMat,
    glassMat,
    trimMat,
    chromeMat,
    hatchBack = false,
    twoDoor = false,
    mirrorMat,
    hasWipers = true,
    hasSharkFin = true,
    roofRailsMat,
  } = params;

  const xRearBase = xCenter - cabLen * 0.5;
  const xFrontBase = xCenter + cabLen * 0.5;
  const xFrontTop = xCenter + cabLen * frontTopFrac;
  const xRearTop = xCenter - cabLen * rearTopFrac;
  const topY = baseY + cabH;
  const baseHalfW = cabWidth * 0.5;
  const topHalfW = cabWidth * 0.43;

  // 1. Slightly inset tinted reflective glass greenhouse shell (sunk 0.05 into body so zero gap at beltline)
  const glassProfile: Pt2[] = [
    [xRearBase + 0.03, baseY - 0.05],
    [xFrontBase - 0.03, baseY - 0.05],
    [xFrontTop - 0.03, topY - 0.03],
    [xRearTop + 0.03, topY - 0.03],
  ];
  const glassMesh = new THREE.Mesh(extrudeProfile(glassProfile, cabWidth * 0.87, 0.025, 0.025), glassMat);
  glassMesh.castShadow = true;
  bodyGroup.add(glassMesh);
  cabinExteriorParts.push(glassMesh);

  // 2. Sculpted beveled painted roof cap capping the greenhouse cleanly
  const roofLen = Math.max(0.4, xFrontTop - xRearTop + 0.08);
  const roofX = (xFrontTop + xRearTop) * 0.5;
  const roofProfile: Pt2[] = [
    [roofX - roofLen * 0.5, topY - 0.04],
    [roofX + roofLen * 0.5, topY - 0.04],
    [roofX + roofLen * 0.44, topY + 0.055],
    [roofX - roofLen * 0.46, topY + 0.05],
  ];
  const roofCap = new THREE.Mesh(extrudeProfile(roofProfile, cabWidth * 0.84, 0.028, 0.032), roofColorMat);
  roofCap.castShadow = true;
  bodyGroup.add(roofCap);
  cabinExteriorParts.push(roofCap);

  // 3. Structural painted A-pillars, B-pillars, C-pillars & upper window cant rails framing the glass!
  for (const sz of [-1, 1]) {
    // A-pillar (front windshield frame)
    const aBot = new THREE.Vector3(xFrontBase - 0.02, baseY - 0.02, sz * baseHalfW * 0.92);
    const aTop = new THREE.Vector3(xFrontTop, topY + 0.005, sz * topHalfW * 0.96);
    const aPillar = makeTubeBetween(aBot, aTop, 0.038, 0.046, pillarMat, 6);
    bodyGroup.add(aPillar);
    cabinExteriorParts.push(aPillar);

    // Upper side roof cant rail connecting A-pillar top to C-pillar top
    const cTop = new THREE.Vector3(xRearTop, topY + 0.005, sz * topHalfW * 0.96);
    const cantRail = makeTubeBetween(aTop, cTop, 0.036, 0.036, pillarMat, 6);
    bodyGroup.add(cantRail);
    cabinExteriorParts.push(cantRail);

    // C-pillar (rear quarter sculpted strut)
    const cBot = new THREE.Vector3(xRearBase + 0.02, baseY - 0.02, sz * baseHalfW * 0.92);
    const cPillar = makeTubeBetween(cBot, cTop, hatchBack ? 0.055 : 0.048, hatchBack ? 0.075 : 0.068, pillarMat, 6);
    bodyGroup.add(cPillar);
    cabinExteriorParts.push(cPillar);

    // B-pillar divider (thinner blacked trim post splitting front/rear side glass)
    const bX = twoDoor ? xCenter - cabLen * 0.08 : xCenter - cabLen * 0.02;
    const bBot = new THREE.Vector3(bX, baseY - 0.01, sz * baseHalfW * 0.91);
    const bTop = new THREE.Vector3(bX - 0.04, topY, sz * topHalfW * 0.96);
    const bPillar = makeTubeBetween(bBot, bTop, 0.028, 0.034, trimMat, 6);
    bodyGroup.add(bPillar);
    cabinExteriorParts.push(bPillar);

    // Lower chrome/matte window beltline trim strip seated right at baseY
    const belt = new THREE.Mesh(new THREE.BoxGeometry(cabLen * 0.94, 0.024, 0.028), trimMat);
    belt.position.set(xCenter, baseY - 0.005, sz * baseHalfW * 0.935);
    bodyGroup.add(belt);
    cabinExteriorParts.push(belt);

    // Side mirrors connected firmly via angled stalk straight into the door shoulder/A-pillar base!
    const mirBase = new THREE.Vector3(xFrontBase - 0.14, baseY - 0.02, sz * (baseHalfW * 0.96));
    const mirHeadPos = new THREE.Vector3(xFrontBase - 0.19, baseY + 0.09, sz * (baseHalfW + 0.14));
    const stalk = makeTubeBetween(mirBase, mirHeadPos, 0.024, 0.03, trimMat, 6);
    const mirCap = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.08, 0.16), mirrorMat ?? pillarMat);
    mirCap.position.copy(mirHeadPos);
    mirCap.castShadow = true;
    const mirGlass = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.064, 0.135), chromeMat);
    mirGlass.position.set(mirHeadPos.x - 0.068, mirHeadPos.y, mirHeadPos.z);
    bodyGroup.add(stalk, mirCap, mirGlass);
    cabinExteriorParts.push(stalk, mirCap, mirGlass);
  }

  // Windshield resting wiper arms anchored at base of windshield
  if (hasWipers) {
    const wGeo = new THREE.BoxGeometry(0.035, 0.018, Math.min(0.38, cabWidth * 0.25));
    const wL = new THREE.Mesh(wGeo, trimMat);
    wL.position.set(xFrontBase - 0.02, baseY + 0.018, -cabWidth * 0.16);
    wL.rotation.y = 0.2;
    const wR = wL.clone();
    wR.position.z = cabWidth * 0.14;
    bodyGroup.add(wL, wR);
    cabinExteriorParts.push(wL, wR);
  }

  // Subtle shark-fin antenna grounded firmly into the roof cap
  if (hasSharkFin) {
    const antPts: Pt2[] = [
      [-0.09, 0],
      [0.09, 0],
      [-0.05, 0.075],
    ];
    const ant = new THREE.Mesh(extrudeProfile(antPts, 0.022, 0.006, 0.006), trimMat);
    ant.position.set(xRearTop + 0.2, topY + 0.032, 0);
    bodyGroup.add(ant);
    cabinExteriorParts.push(ant);
  }

  // Optional SUV/Estate roof rails anchored with front/mid/rear feet into roof
  if (roofRailsMat) {
    const rLen = roofLen * 0.8;
    for (const sz of [-1, 1]) {
      const rz = sz * topHalfW * 0.78;
      const bar = new THREE.Mesh(new THREE.BoxGeometry(rLen, 0.032, 0.036), roofRailsMat);
      bar.position.set(roofX, topY + 0.088, rz);
      bodyGroup.add(bar);
      cabinExteriorParts.push(bar);
      for (const fx of [roofX - rLen * 0.42, roofX, roofX + rLen * 0.42]) {
        const foot = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.065, 0.042), trimMat);
        foot.position.set(fx, topY + 0.055, rz);
        bodyGroup.add(foot);
        cabinExteriorParts.push(foot);
      }
    }
  }

  // Subtle dark interior seats, dash cowl & steering wheel inside greenhouse
  const seatGeo = new THREE.BoxGeometry(0.16, cabH * 0.56, Math.min(0.28, cabWidth * 0.2));
  const seatL = new THREE.Mesh(seatGeo, trimMat);
  seatL.position.set(xCenter - 0.06, baseY + cabH * 0.26, -cabWidth * 0.2);
  const seatR = seatL.clone();
  seatR.position.z = cabWidth * 0.2;
  const dash = new THREE.Mesh(new THREE.BoxGeometry(0.22, cabH * 0.34, cabWidth * 0.74), trimMat);
  dash.position.set(xFrontBase - 0.16, baseY + cabH * 0.12, 0);
  bodyGroup.add(seatL, seatR, dash);
  cabinExteriorParts.push(seatL, seatR, dash);

  return { roofTopY: topY + 0.05, roofFrontX: xFrontTop, roofRearX: xRearTop };
}

/** Attaches a rear wing with solid vertical/swan-neck pylons embedded INTO the trunk or roof surface. */
function attachGroundedWing(
  bodyGroup: THREE.Group,
  x: number,
  surfaceY: number,
  wingLift: number,
  span: number,
  chord: number,
  deckMat: THREE.Material,
  pylonMat: THREE.Material,
  endplateMat?: THREE.Material,
  opts?: { wideArched?: boolean; swanNeck?: boolean; pylonZFrac?: number; tilt?: number },
): void {
  const deckY = surfaceY + wingLift;
  const deck = new THREE.Mesh(new THREE.BoxGeometry(chord, 0.045, span), deckMat);
  deck.position.set(x, deckY, 0);
  deck.rotation.z = opts?.tilt ?? 0.12;
  deck.castShadow = true;
  bodyGroup.add(deck);

  const zFrac = opts?.wideArched ? 0.46 : opts?.pylonZFrac ?? 0.28;
  for (const sz of [-1, 1]) {
    const z = sz * span * zFrac;
    if (opts?.swanNeck) {
      // Curved swan-neck pylon rising cleanly from trunk up OVER the wing deck and dropping into its top!
      const pBot = new THREE.Vector3(x + chord * 0.18, surfaceY - 0.04, z);
      const pMid = new THREE.Vector3(x + chord * 0.12, deckY + 0.09, z);
      const pTop = new THREE.Vector3(x - chord * 0.04, deckY + 0.015, z);
      bodyGroup.add(makeTubeBetween(pBot, pMid, 0.026, 0.036, pylonMat, 6));
      bodyGroup.add(makeTubeBetween(pMid, pTop, 0.024, 0.026, pylonMat, 6));
    } else if (opts?.wideArched) {
      // Iconic Toyota Supra MK4 sculpted thick side hoop arches
      const legPts: Pt2[] = [
        [x - chord * 0.45, surfaceY - 0.05],
        [x + chord * 0.48, surfaceY - 0.05],
        [x + chord * 0.36, deckY + 0.01],
        [x - chord * 0.36, deckY + 0.01],
      ];
      const leg = new THREE.Mesh(extrudeProfile(legPts, 0.075, 0.012, 0.012), deckMat);
      leg.position.z = z;
      leg.castShadow = true;
      bodyGroup.add(leg);
    } else {
      const pylonH = Math.max(0.08, wingLift + 0.05);
      const pylon = new THREE.Mesh(new THREE.BoxGeometry(chord * 0.56, pylonH, 0.044), pylonMat);
      pylon.position.set(x, surfaceY + wingLift * 0.5 - 0.02, z);
      pylon.castShadow = true;
      bodyGroup.add(pylon);
    }

    if (endplateMat && !opts?.wideArched) {
      const ep = new THREE.Mesh(new THREE.BoxGeometry(chord * 1.18, Math.min(0.24, wingLift * 0.72 + 0.08), 0.03), endplateMat);
      ep.position.set(x, deckY - 0.01, sz * (span * 0.5));
      bodyGroup.add(ep);
    }
  }
}

function getBodyFamily(carId: CarId): BodyFamily {
  switch (carId) {
    case 'fiat_126p':
      return 'maluch';
    case 'kret_13':
    case 'peugeot_206':
    case 'skoda_fabia_htp':
    case 'suzuki_swift':
      return 'city_hatch';
    case 'audi_a3_8p':
    case 'opel_astra_h':
    case 'buda_20':
    case 'golf_5_gti':
    case 'hyundai_i30n':
    case 'wilk_rs':
      return 'hot_hatch';
    case 'dacia_duster':
    case 'wisla_coupe':
      return 'suv';
    case 'polonez':
      return 'wedge_sedan';
    case 'passat_b5':
    case 'bmw_e39':
      return 'sedan';
    case 'audi_a8':
    case 'zmija_track':
      return 'luxury_sedan';
    case 'toyota_gt86':
    case 'toyota_supra_mk4':
    case 'audi_tt':
      return 'coupe';
    case 'porsche_911_gt3rs':
      return 'fastback_911';
    case 'sokol_gt':
    case 'polestar_1':
    case 'aston_martin_vanquish':
      return 'gt_long';
    case 'chevrolet_corvette':
    case 'ferrari_sf90':
      return 'mid_super';
    case 'bugatti_veyron':
      return 'hyper_veyron';
    case 'blysk_1000':
      return 'hyper_ev';
    case 'husar_x':
      return 'hyper_jesko';
    case 'gierkowoz':
      return 'boss_muscle';
    default:
      return 'sedan';
  }
}

function buildBodyProfile(family: BodyFamily, length: number, lowerH: number): Pt2[] {
  const hl = length * 0.5;
  switch (family) {
    case 'maluch':
      return [
        [-hl + 0.04, 0.02],
        [hl - 0.04, 0.02],
        [hl, lowerH * 0.58],
        [hl * 0.88, lowerH * 0.96],
        [hl * 0.36, lowerH * 1.04],
        [-hl * 0.92, lowerH * 1.0],
        [-hl, lowerH * 0.54],
      ];
    case 'city_hatch':
      return [
        [-hl + 0.04, 0.02],
        [hl - 0.04, 0.02],
        [hl, lowerH * 0.55],
        [hl * 0.86, lowerH * 0.9],
        [hl * 0.38, lowerH * 1.03],
        [-hl * 0.94, lowerH * 1.04],
        [-hl, lowerH * 0.46],
      ];
    case 'hot_hatch':
      return [
        [-hl + 0.04, 0.02],
        [hl - 0.04, 0.02],
        [hl, lowerH * 0.5],
        [hl * 0.87, lowerH * 0.86],
        [hl * 0.32, lowerH * 1.02],
        [-hl * 0.93, lowerH * 1.05],
        [-hl, lowerH * 0.46],
      ];
    case 'suv':
      return [
        [-hl + 0.05, 0.04],
        [hl - 0.05, 0.04],
        [hl, lowerH * 0.62],
        [hl * 0.9, lowerH * 0.95],
        [hl * 0.34, lowerH * 1.04],
        [-hl * 0.94, lowerH * 1.04],
        [-hl, lowerH * 0.52],
      ];
    case 'wedge_sedan':
      return [
        [-hl + 0.04, 0.02],
        [hl - 0.04, 0.02],
        [hl, lowerH * 0.48],
        [hl * 0.88, lowerH * 0.84],
        [hl * 0.28, lowerH * 0.98],
        [-hl * 0.86, lowerH * 1.06],
        [-hl, lowerH * 0.5],
      ];
    case 'luxury_sedan':
      return [
        [-hl + 0.04, 0.02],
        [hl - 0.04, 0.02],
        [hl, lowerH * 0.56],
        [hl * 0.9, lowerH * 0.89],
        [hl * 0.34, lowerH * 1.01],
        [-hl * 0.62, lowerH * 1.02],
        [-hl * 0.96, lowerH * 0.94],
        [-hl, lowerH * 0.48],
      ];
    case 'coupe':
    case 'gt_long':
      return [
        [-hl + 0.04, 0.02],
        [hl - 0.04, 0.02],
        [hl, lowerH * 0.46],
        [hl * 0.85, lowerH * 0.82],
        [hl * 0.24, lowerH * 1.0],
        [-hl * 0.66, lowerH * 1.04],
        [-hl * 0.97, lowerH * 0.94],
        [-hl, lowerH * 0.44],
      ];
    case 'fastback_911':
      return [
        [-hl + 0.04, 0.02],
        [hl - 0.04, 0.02],
        [hl, lowerH * 0.42],
        [hl * 0.86, lowerH * 0.78],
        [hl * 0.42, lowerH * 0.97],
        [-hl * 0.62, lowerH * 1.06],
        [-hl * 0.97, lowerH * 0.95],
        [-hl, lowerH * 0.44],
      ];
    case 'mid_super':
    case 'hyper_ev':
      return [
        [-hl + 0.04, 0.02],
        [hl - 0.04, 0.02],
        [hl, lowerH * 0.38],
        [hl * 0.84, lowerH * 0.74],
        [hl * 0.34, lowerH * 0.96],
        [-hl * 0.56, lowerH * 1.08],
        [-hl * 0.97, lowerH * 0.96],
        [-hl, lowerH * 0.42],
      ];
    case 'hyper_veyron':
      return [
        [-hl + 0.04, 0.02],
        [hl - 0.04, 0.02],
        [hl, lowerH * 0.44],
        [hl * 0.85, lowerH * 0.82],
        [hl * 0.3, lowerH * 1.02],
        [-hl * 0.56, lowerH * 1.06],
        [-hl * 0.96, lowerH * 0.95],
        [-hl, lowerH * 0.42],
      ];
    case 'hyper_jesko':
      return [
        [-hl + 0.04, 0.02],
        [hl - 0.04, 0.02],
        [hl, lowerH * 0.36],
        [hl * 0.82, lowerH * 0.72],
        [hl * 0.36, lowerH * 0.96],
        [-hl * 0.64, lowerH * 1.08],
        [-hl * 0.98, lowerH * 0.92],
        [-hl, lowerH * 0.38],
      ];
    case 'boss_muscle':
      return [
        [-hl + 0.04, 0.02],
        [hl - 0.04, 0.02],
        [hl, lowerH * 0.56],
        [hl * 0.9, lowerH * 0.92],
        [hl * 0.24, lowerH * 1.02],
        [-hl * 0.64, lowerH * 1.02],
        [-hl * 0.97, lowerH * 0.96],
        [-hl, lowerH * 0.48],
      ];
    default:
      // sedan
      return [
        [-hl + 0.04, 0.02],
        [hl - 0.04, 0.02],
        [hl, lowerH * 0.54],
        [hl * 0.88, lowerH * 0.88],
        [hl * 0.28, lowerH * 1.0],
        [-hl * 0.64, lowerH * 1.02],
        [-hl * 0.96, lowerH * 0.94],
        [-hl, lowerH * 0.46],
      ];
  }
}

export function buildCarModel(
  carId: CarId,
  shadowTexture: THREE.Texture,
  rideHeightDrop = 0,
  tintOverride?: string,
  fastMaterial = false,
  livery?: Partial<CarLiveryConfig>,
): CarModelRig {
  const def = CAR_CATALOG[carId];
  const { length, width, height, wheelRadius, wheelBase } = def.dimensions;

  const root = new THREE.Group();
  const bodyGroup = new THREE.Group();
  const cabinExteriorParts: THREE.Object3D[] = [];
  const isTractor = carId === 'ursus_c330' || carId === 'ursus_c360';
  const isMixer = carId === 'betoniarka_w16';
  const isSixWheel = def.wheelCount === 6;
  const isEv = !!def.isElectric || carId === 'blysk_1000';

  const clearance = isTractor
    ? 0.02
    : isMixer
      ? 0.04
      : isSixWheel
        ? 0.14
        : Math.max(0.11, wheelRadius * 0.42 - rideHeightDrop);
  bodyGroup.position.y = clearance;
  root.add(bodyGroup);

  // Grounded contact shadow disc
  const shadowMat = new THREE.MeshBasicMaterial({
    map: shadowTexture,
    transparent: true,
    opacity: 0.62,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -5,
    polygonOffsetUnits: -5,
  });
  const shadowMesh = new THREE.Mesh(new THREE.PlaneGeometry(length * 1.24, width * 1.48), shadowMat);
  shadowMesh.rotation.x = -Math.PI / 2;
  shadowMesh.position.y = 0.055;
  root.add(shadowMesh);

  // Materials
  const paintColor = new THREE.Color(livery?.paintColor || tintOverride || def.primaryColor);
  const paintMat = fastMaterial
    ? new THREE.MeshStandardMaterial({
        color: paintColor,
        metalness: carId === 'fiat_126p' || carId === 'polonez' || isTractor ? 0.24 : 0.72,
        roughness: carId === 'fiat_126p' || isTractor ? 0.34 : 0.18,
      })
    : new THREE.MeshPhysicalMaterial({
        color: paintColor,
        metalness: carId === 'fiat_126p' || carId === 'polonez' || isTractor ? 0.24 : 0.72,
        roughness: carId === 'fiat_126p' || isTractor ? 0.32 : 0.15,
        clearcoat: 1.0,
        clearcoatRoughness: 0.08,
        envMapIntensity: 1.25,
      });
  const accentMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(def.accentColor),
    metalness: 0.68,
    roughness: 0.28,
  });
  const trimMat = new THREE.MeshStandardMaterial({
    color: 0x181b22,
    roughness: 0.84,
    metalness: 0.16,
  });
  const carbonMat = new THREE.MeshStandardMaterial({
    color: 0x1f242e,
    roughness: 0.42,
    metalness: 0.52,
  });
  const chromeMat = new THREE.MeshStandardMaterial({
    color: 0xdce4ee,
    roughness: 0.14,
    metalness: 0.94,
  });
  const glassMat = fastMaterial
    ? new THREE.MeshStandardMaterial({
        color: 0x0f1a2c,
        roughness: 0.12,
        metalness: 0.88,
      })
    : new THREE.MeshPhysicalMaterial({
        color: 0x0f1b2e,
        roughness: 0.06,
        metalness: 0.85,
        clearcoat: 1.0,
        clearcoatRoughness: 0.04,
      });
  const headLightMat = new THREE.MeshStandardMaterial({
    color: isEv ? 0xe0f2fe : 0xfefce8,
    emissive: isEv ? 0x38bdf8 : 0xfef08a,
    emissiveIntensity: 1.5,
    roughness: 0.1,
  });
  const drlMat = new THREE.MeshStandardMaterial({
    color: 0xe0f2fe,
    emissive: isEv ? 0x06b6d4 : 0xbae6fd,
    emissiveIntensity: 1.8,
    roughness: 0.1,
  });
  const amberMat = new THREE.MeshStandardMaterial({
    color: 0xd97706,
    emissive: 0xf59e0b,
    emissiveIntensity: 0.82,
    roughness: 0.2,
  });
  const brakeLightsMat = new THREE.MeshStandardMaterial({
    color: 0x991b1b,
    emissive: 0xdc2626,
    emissiveIntensity: 0.72,
    roughness: 0.18,
  });
  const plateMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.42 });
  const euBlueMat = new THREE.MeshStandardMaterial({ color: 0x1d4ed8, roughness: 0.4 });

  const frontX = wheelBase * 0.5;
  const rearX = -wheelBase * 0.5;
  const trackHalfZ = width * (isSixWheel ? 0.49 : isTractor ? 0.48 : 0.475);
  const fWheelR = isTractor ? wheelRadius * 0.62 : wheelRadius;
  const rWheelR = isTractor ? wheelRadius * 1.32 : wheelRadius;
  const wheelWidth = Math.min(0.38, width * (isSixWheel ? 0.19 : 0.165));
  const fWheelW = isTractor ? wheelWidth * 0.68 : wheelWidth;
  const rWheelW = isTractor ? wheelWidth * 1.35 : wheelWidth;

  let mixerDrum: THREE.Group | undefined;
  const nitroFlames: THREE.Mesh[] = [];
  const backfireFlames: THREE.Mesh[] = [];
  const flameMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.9 });
  const backfireMat = new THREE.MeshBasicMaterial({ color: 0xf97316, transparent: true, opacity: 0.92 });

  // =========================================================================
  // 1. BETONIARKA W16 QUAD TURBO (Detailed Cab-Over Mixer Truck, ZERO Gaps!)
  // =========================================================================
  if (isMixer) {
    const frameY = 0.72;
    const frameLen = length * 0.97;
    const frameHalf = frameLen * 0.5;

    // Twin heavy C-channel steel frame rails + crossmembers
    for (const sz of [-1, 1]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(frameLen, 0.28, 0.16), trimMat);
      rail.position.set(0, frameY, sz * width * 0.28);
      rail.castShadow = true;
      bodyGroup.add(rail);
    }
    for (const cx of [-frameHalf + 0.12, rearX, 0.15, frontX, frameHalf - 0.18]) {
      const cross = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.24, width * 0.72), trimMat);
      cross.position.set(cx, frameY, 0);
      bodyGroup.add(cross);
    }

    // Solid front & rear axle beams connecting directly into wheel hubs
    const fAxle = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.085, trackHalfZ * 2, 10), trimMat);
    fAxle.rotation.x = Math.PI / 2;
    fAxle.position.set(frontX, fWheelR - clearance, 0);
    const rAxle = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, trackHalfZ * 2, 10), trimMat);
    rAxle.rotation.x = Math.PI / 2;
    rAxle.position.set(rearX, rWheelR - clearance, 0);
    const rDiff = new THREE.Mesh(new THREE.SphereGeometry(0.22, 10, 10), trimMat);
    rDiff.position.set(rearX, rWheelR - clearance, 0);
    bodyGroup.add(fAxle, rAxle, rDiff);

    // Side diesel fuel tanks & air reservoirs bolted flush to frame rails
    for (const sz of [-1, 1]) {
      const tank = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 1.05, 14), chromeMat);
      tank.rotation.z = Math.PI / 2;
      tank.position.set(0.2, frameY - 0.08, sz * width * 0.41);
      bodyGroup.add(tank);
      for (const bx of [-0.14, 0.54]) {
        const bracket = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.34, 0.24), trimMat);
        bracket.position.set(bx, frameY - 0.02, sz * width * 0.35);
        bodyGroup.add(bracket);
      }
      // Curved wheel mudguard arches over front & rear axles
      addWheelArchFlare(bodyGroup, frontX, fWheelR - clearance, sz * width * 0.44, fWheelR * 1.02, 0.42, 0.055, trimMat, -0.08, Math.PI + 0.16);
      addWheelArchFlare(bodyGroup, rearX, rWheelR - clearance, sz * width * 0.44, rWheelR * 1.02, 0.48, 0.06, trimMat, -0.08, Math.PI + 0.16);
    }

    // Sculpted European Cab-Over Truck Cabin with beveled nose & real pillars/glass
    const cabX = length * 0.31;
    const cabFrontX = cabX + 0.96;
    const cabBackX = cabX - 0.9;
    const cabProfile: Pt2[] = [
      [cabBackX, frameY + 0.12],
      [cabFrontX, frameY + 0.12],
      [cabFrontX, frameY + 1.02],
      [cabFrontX - 0.12, frameY + 1.98],
      [cabBackX + 0.08, frameY + 2.02],
      [cabBackX, frameY + 1.15],
    ];
    const cabBody = new THREE.Mesh(extrudeProfile(cabProfile, width * 0.88, 0.05, 0.05), paintMat);
    cabBody.castShadow = true;
    bodyGroup.add(cabBody);
    cabinExteriorParts.push(cabBody);

    // Panoramic recessed truck windshield + side door windows
    const ws = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.72, width * 0.82), glassMat);
    ws.position.set(cabFrontX - 0.015, frameY + 1.48, 0);
    ws.rotation.z = 0.09;
    bodyGroup.add(ws);
    cabinExteriorParts.push(ws);

    const sideWin = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.62, width * 0.97), glassMat);
    sideWin.position.set(cabX + 0.34, frameY + 1.48, 0);
    bodyGroup.add(sideWin);
    cabinExteriorParts.push(sideWin);

    // Roof cap & amber sun visor bolted over windshield
    const visor = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.1, width * 0.92), accentMat);
    visor.position.set(cabFrontX - 0.02, frameY + 1.92, 0);
    visor.rotation.z = -0.18;
    const roofBeaconBar = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.12, width * 0.56), amberMat);
    roofBeaconBar.position.set(cabX + 0.12, frameY + 2.1, 0);
    bodyGroup.add(visor, roofBeaconBar);
    cabinExteriorParts.push(visor, roofBeaconBar);

    // Slatted front truck grille
    const grilleBg = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.66, width * 0.68), trimMat);
    grilleBg.position.set(cabFrontX + 0.035, frameY + 0.66, 0);
    bodyGroup.add(grilleBg);
    for (let i = -2; i <= 2; i++) {
      const slat = new THREE.Mesh(new THREE.BoxGeometry(0.095, 0.04, width * 0.62), chromeMat);
      slat.position.set(cabFrontX + 0.04, frameY + 0.66 + i * 0.11, 0);
      bodyGroup.add(slat);
    }

    // Heavy front bumper integrated seamlessly at cab base + flush headlights + plate
    const fBumper = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.42, width * 0.98), trimMat);
    fBumper.position.set(cabFrontX - 0.04, frameY + 0.04, 0);
    bodyGroup.add(fBumper);
    for (const sz of [-1, 1]) {
      const hl = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.15, 0.34), headLightMat);
      hl.position.set(cabFrontX + 0.11, frameY + 0.06, sz * width * 0.34);
      const ind = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.15, 0.08), amberMat);
      ind.position.set(cabFrontX + 0.11, frameY + 0.06, sz * width * 0.44);
      bodyGroup.add(hl, ind);

      // Door mirror mounted on tubular C-brackets attached straight into door frame
      const mTop = new THREE.Vector3(cabX + 0.72, frameY + 1.72, sz * width * 0.46);
      const mOutTop = new THREE.Vector3(cabX + 0.76, frameY + 1.72, sz * width * 0.56);
      const mOutBot = new THREE.Vector3(cabX + 0.76, frameY + 1.24, sz * width * 0.56);
      const mBot = new THREE.Vector3(cabX + 0.72, frameY + 1.24, sz * width * 0.46);
      const mirror = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.42, 0.12), trimMat);
      mirror.position.set(cabX + 0.78, frameY + 1.48, sz * width * 0.57);
      bodyGroup.add(
        makeTubeBetween(mTop, mOutTop, 0.018, 0.018, trimMat, 6),
        makeTubeBetween(mBot, mOutBot, 0.018, 0.018, trimMat, 6),
        makeTubeBetween(mOutTop, mOutBot, 0.02, 0.02, trimMat, 6),
        mirror,
      );
      cabinExteriorParts.push(mirror);
    }
    const fPlate = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.12, 0.48), plateMat);
    fPlate.position.set(cabFrontX + 0.13, frameY - 0.04, 0);
    bodyGroup.add(fPlate);

    // Solid steel front drum pedestal & rear roller cradle supporting the rotating mixer drum!
    const pedF = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.92, 0.72), trimMat);
    pedF.position.set(cabBackX - 0.34, frameY + 0.54, 0);
    const pedR = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.78, 0.95), trimMat);
    pedR.position.set(-frameHalf + 0.55, frameY + 0.46, 0);
    bodyGroup.add(pedF, pedR);

    // Twin tall W16 chrome exhaust stacks bracketed cleanly between cab and pedestal (ZERO drum clipping!)
    for (const sz of [-1, 1]) {
      const stX = cabBackX - 0.08;
      const stZ = sz * width * 0.43;
      const stack = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.095, 2.1, 12), chromeMat);
      stack.position.set(stX, frameY + 1.28, stZ);
      const brace = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.06, 0.28), trimMat);
      brace.position.set(stX + 0.04, frameY + 1.05, sz * width * 0.36);
      bodyGroup.add(stack, brace);

      const bf = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.46, 7), backfireMat);
      bf.position.set(stX, frameY + 2.55, stZ);
      bf.visible = false;
      bodyGroup.add(bf);
      backfireFlames.push(bf);
    }

    // Rotating Concrete Mixer Drum (Gruszka) with exact-fitted cone bands!
    mixerDrum = new THREE.Group();
    mixerDrum.position.set(-0.98, frameY + 1.08, 0);
    mixerDrum.rotation.z = 0.16;
    const drumFrontLen = 2.05;
    const drumRearLen = 1.45;
    const dFront = new THREE.Mesh(
      new THREE.CylinderGeometry(1.08, 0.76, drumFrontLen, 22).rotateZ(Math.PI / 2),
      paintMat,
    );
    dFront.position.x = drumFrontLen * 0.5 - 0.35;
    dFront.castShadow = true;
    const dRear = new THREE.Mesh(
      new THREE.CylinderGeometry(0.68, 1.08, drumRearLen, 22).rotateZ(Math.PI / 2),
      paintMat,
    );
    dRear.position.x = -0.35 - drumRearLen * 0.5;
    dRear.castShadow = true;
    mixerDrum.add(dFront, dRear);

    // Exact-radius reinforcement rings flush against the tapered drum skin (ZERO gap!)
    const ringSpecs = [
      { x: 0.92, r: 1.08 - (1.08 - 0.76) * ((0.92 + 0.35) / drumFrontLen) },
      { x: 0.22, r: 1.08 - (1.08 - 0.76) * ((0.22 + 0.35) / drumFrontLen) },
      { x: -0.35, r: 1.08 },
      { x: -1.05, r: 1.08 - (1.08 - 0.68) * ((-0.35 - -1.05) / drumRearLen) },
    ];
    for (const rs of ringSpecs) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(rs.r + 0.015, 0.044, 8, 24).rotateY(Math.PI / 2), accentMat);
      ring.position.x = rs.x;
      mixerDrum.add(ring);
    }
    // Spiral visual bands hugging tapered drum surface so spin is clearly readable
    for (let k = 0; k < 2; k++) {
      const sSign = k === 0 ? 1 : -1;
      const bandFront = new THREE.Mesh(new THREE.BoxGeometry(drumFrontLen * 0.85, 0.06, 0.08), accentMat);
      bandFront.position.set(drumFrontLen * 0.45 - 0.35, sSign * 0.91, 0);
      bandFront.rotation.z = -sSign * Math.atan2(1.08 - 0.76, drumFrontLen);
      mixerDrum.add(bandFront);
      const bandRear = new THREE.Mesh(new THREE.BoxGeometry(drumRearLen * 0.82, 0.06, 0.08), accentMat);
      bandRear.position.set(-0.35 - drumRearLen * 0.42, sSign * 0.89, 0);
      bandRear.rotation.z = sSign * Math.atan2(1.08 - 0.68, drumRearLen);
      mixerDrum.add(bandRear);
    }
    bodyGroup.add(mixerDrum);

    // Rear concrete hopper + bolted discharge chute + rear steel bumper beam with flush lights & plate!
    const hopper = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.26, 0.45, 10), trimMat);
    hopper.position.set(-frameHalf + 0.22, frameY + 1.25, 0);
    hopper.rotation.z = 0.28;
    const chute = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.16, 0.44), chromeMat);
    chute.position.set(-frameHalf - 0.12, frameY + 0.56, 0);
    chute.rotation.z = -0.38;
    bodyGroup.add(hopper, chute);

    const rBumper = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.26, width * 0.92), trimMat);
    rBumper.position.set(-frameHalf + 0.04, frameY - 0.06, 0);
    bodyGroup.add(rBumper);
    for (const sz of [-1, 1]) {
      const tl = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.14, 0.34), brakeLightsMat);
      tl.position.set(-frameHalf - 0.05, frameY - 0.06, sz * width * 0.34);
      bodyGroup.add(tl);
    }
    const rPlate = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.12, 0.46), plateMat);
    rPlate.position.set(-frameHalf - 0.05, frameY - 0.06, 0);
    const rStrip = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.12, 0.06), euBlueMat);
    rStrip.position.set(-frameHalf - 0.052, frameY - 0.06, -0.19);
    bodyGroup.add(rPlate, rStrip);
  }
  // =========================================================================
  // 2. URSUS C-330 & C-360 (Authentic Polish Farm Tractors, ZERO Floating Parts!)
  // =========================================================================
  else if (isTractor) {
    const is360 = carId === 'ursus_c360';
    const castMat = new THREE.MeshStandardMaterial({
      color: is360 ? 0x2a2f38 : 0x3b424d,
      roughness: 0.72,
      metalness: 0.48,
    });
    const canopyMat = is360 ? paintMat : accentMat;

    // Continuous heavy cast-iron tractor chassis spine (front bumper to rear differential!)
    const fAxleY = fWheelR - clearance;
    const rAxleY = rWheelR - clearance;
    const spine = new THREE.Mesh(new THREE.BoxGeometry(length * 0.84, 0.44, width * 0.36), castMat);
    spine.position.set(0.02, fAxleY + 0.24, 0);
    spine.castShadow = true;
    bodyGroup.add(spine);

    // Front oscillating axle beam & vertical kingpins connecting directly to front wheel hubs!
    const fAxleBeam = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.12, trackHalfZ * 2), castMat);
    fAxleBeam.position.set(frontX, fAxleY, 0);
    const fBolster = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.24, 0.38), castMat);
    fBolster.position.set(frontX, fAxleY + 0.16, 0);
    bodyGroup.add(fAxleBeam, fBolster);

    // Solid rear axle trumpet housings & differential casing joining rear wheels!
    const rAxleHousing = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, trackHalfZ * 2, 12).rotateX(Math.PI / 2), castMat);
    rAxleHousing.position.set(rearX, rAxleY, 0);
    const diffCase = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.56, 0.64), castMat);
    diffCase.position.set(rearX, rAxleY + 0.1, 0);
    bodyGroup.add(rAxleHousing, diffCase);

    // Rounded classic Ursus sheet-metal hood cowling (extruded profile seated straight on spine!)
    const hoodX0 = -0.02;
    const hoodFrontX = frontX + 0.36;
    const hoodProfile: Pt2[] = [
      [hoodX0, fAxleY + 0.4],
      [hoodFrontX - 0.04, fAxleY + 0.4],
      [hoodFrontX, fAxleY + 0.86],
      [hoodFrontX - 0.1, fAxleY + 0.98],
      [hoodX0, fAxleY + 1.02],
    ];
    const hood = new THREE.Mesh(extrudeProfile(hoodProfile, width * 0.42, 0.032, 0.035), paintMat);
    hood.castShadow = true;
    bodyGroup.add(hood);

    // Radiator nose trim + recessed black mesh grille + Ursus chrome badge bar
    const noseRing = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.5, width * 0.4), accentMat);
    noseRing.position.set(hoodFrontX + 0.02, fAxleY + 0.7, 0);
    const noseMesh = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.4, width * 0.31), trimMat);
    noseMesh.position.set(hoodFrontX + 0.035, fAxleY + 0.7, 0);
    bodyGroup.add(noseRing, noseMesh);
    for (let i = -2; i <= 2; i++) {
      const slat = new THREE.Mesh(new THREE.BoxGeometry(0.125, 0.022, width * 0.28), accentMat);
      slat.position.set(hoodFrontX + 0.04, fAxleY + 0.7 + i * 0.072, 0);
      bodyGroup.add(slat);
    }

    // Front steel counterweight bumper bolted to spine + round classic tractor headlamps on side stalks!
    const fWeight = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.28, width * 0.46), castMat);
    fWeight.position.set(hoodFrontX + 0.04, fAxleY + 0.3, 0);
    bodyGroup.add(fWeight);
    const fPlate = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.11, 0.38), plateMat);
    fPlate.position.set(hoodFrontX + 0.14, fAxleY + 0.28, 0);
    bodyGroup.add(fPlate);

    for (const sz of [-1, 1]) {
      const bracketA = new THREE.Vector3(hoodFrontX - 0.14, fAxleY + 0.66, sz * width * 0.2);
      const bracketB = new THREE.Vector3(hoodFrontX - 0.12, fAxleY + 0.66, sz * width * 0.34);
      bodyGroup.add(makeTubeBetween(bracketA, bracketB, 0.022, 0.022, castMat, 6));
      const lampHousing = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.068, 0.14, 12).rotateZ(Math.PI / 2), castMat);
      lampHousing.position.copy(bracketB);
      const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.072, 0.072, 0.03, 12).rotateZ(Math.PI / 2), headLightMat);
      lens.position.set(bracketB.x + 0.07, bracketB.y, bracketB.z);
      bodyGroup.add(lampHousing, lens);
    }

    // Continuous vertical exhaust stack with muffler bulge & hinged rain flap rising directly from hood!
    const exhX = frontX - 0.14;
    const exhZ = -width * 0.24;
    const exhLower = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.045, 0.35, 8), castMat);
    exhLower.position.set(exhX, fAxleY + 1.08, exhZ);
    const muffler = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.42, 10), trimMat);
    muffler.position.set(exhX, fAxleY + 1.42, exhZ);
    const exhTop = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.038, 0.34, 8), trimMat);
    exhTop.position.set(exhX, fAxleY + 1.78, exhZ);
    const rainFlap = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.052, 0.02, 8), chromeMat);
    rainFlap.position.set(exhX, fAxleY + 1.96, exhZ);
    rainFlap.rotation.z = 0.45;
    bodyGroup.add(exhLower, muffler, exhTop, rainFlap);

    // Classic curved quarter-circle rear mudguard fenders wrapping tightly over the HUGE rear tires!
    const fenderZ = trackHalfZ - 0.02;
    for (const sz of [-1, 1]) {
      const innerR = rWheelR + 0.06;
      const outerR = rWheelR + 0.12;
      const archShape = new THREE.Shape();
      const startA = -0.25;
      const endA = Math.PI + 0.18;
      archShape.absarc(0, 0, outerR, startA, endA, false);
      archShape.absarc(0, 0, innerR, endA, startA, true);
      archShape.closePath();
      const fenderGeo = new THREE.ExtrudeGeometry(archShape, {
        depth: rWheelW * 0.98,
        bevelEnabled: true,
        bevelThickness: 0.015,
        bevelSize: 0.01,
        bevelSegments: 1,
      });
      fenderGeo.translate(0, 0, -rWheelW * 0.49);
      const fenderMesh = new THREE.Mesh(fenderGeo, paintMat);
      fenderMesh.position.set(rearX, rAxleY, sz * fenderZ);
      fenderMesh.castShadow = true;
      bodyGroup.add(fenderMesh);

      // Rear taillight & amber indicator bolted DIRECTLY onto each curved mudguard rear!
      const tailHousing = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.11, 0.22), trimMat);
      tailHousing.position.set(rearX - outerR * 0.92, rAxleY + outerR * 0.42, sz * fenderZ);
      const tailLens = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.08, 0.12), brakeLightsMat);
      tailLens.position.set(rearX - outerR * 0.96, rAxleY + outerR * 0.42, sz * (fenderZ - 0.04));
      const turnLens = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.08, 0.06), amberMat);
      turnLens.position.set(rearX - outerR * 0.96, rAxleY + outerR * 0.42, sz * (fenderZ + 0.06));
      bodyGroup.add(tailHousing, tailLens, turnLens);
    }

    // Left-fender-mounted rear Polish license plate (ZERO floating behind seat!)
    const rPlate = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.12, 0.34), plateMat);
    rPlate.position.set(rearX - rWheelR - 0.14, rAxleY + 0.48, -fenderZ);
    const rEu = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.12, 0.05), euBlueMat);
    rEu.position.set(rearX - rWheelR - 0.145, rAxleY + 0.48, -fenderZ - 0.14);
    bodyGroup.add(rPlate, rEu);

    // Dashboard cowl, steering column, spoked wheel, floorboard plates & driver seat!
    const dashBox = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.48, width * 0.42), castMat);
    dashBox.position.set(-0.08, fAxleY + 0.72, 0);
    const steerCol = makeTubeBetween(
      new THREE.Vector3(-0.14, fAxleY + 0.9, 0),
      new THREE.Vector3(-0.34, fAxleY + 1.24, 0),
      0.03,
      0.036,
      trimMat,
      8,
    );
    const steerWheel = new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.026, 8, 16), trimMat);
    steerWheel.position.set(-0.35, fAxleY + 1.26, 0);
    steerWheel.rotation.y = Math.PI / 2;
    steerWheel.rotation.z = -0.58;
    const seatBase = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.1, 0.44), trimMat);
    seatBase.position.set(rearX + 0.04, rAxleY + 0.44, 0);
    const seatBack = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.38, 0.42), trimMat);
    seatBack.position.set(rearX - 0.14, rAxleY + 0.62, 0);
    seatBack.rotation.z = 0.14;
    const seatMount = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.18, 0.16), castMat);
    seatMount.position.set(rearX + 0.02, rAxleY + 0.34, 0);
    bodyGroup.add(dashBox, steerCol, steerWheel, seatBase, seatBack, seatMount);

    // Footrest plates bolted to chassis sides
    for (const sz of [-1, 1]) {
      const step = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.05, 0.24), castMat);
      step.position.set(-0.12, fAxleY + 0.16, sz * width * 0.28);
      bodyGroup.add(step);
    }

    // Connected safety cab / rollbar bolted straight into top of both curved mudguards!
    const postBotY = rAxleY + rWheelR + 0.08;
    const roofY = rAxleY + rWheelR + (is360 ? 1.02 : 0.96);
    for (const px of [rearX - 0.32, rearX + 0.4]) {
      for (const sz of [-1, 1]) {
        const p = makeTubeBetween(
          new THREE.Vector3(px, postBotY - 0.06, sz * (fenderZ - 0.04)),
          new THREE.Vector3(px, roofY, sz * (fenderZ - 0.06)),
          0.032,
          0.034,
          trimMat,
          8,
        );
        bodyGroup.add(p);
        cabinExteriorParts.push(p);
      }
    }
    const roof = new THREE.Mesh(new THREE.BoxGeometry(0.96, 0.09, fenderZ * 2.02), canopyMat);
    roof.position.set(rearX + 0.04, roofY + 0.03, 0);
    roof.castShadow = true;
    bodyGroup.add(roof);
    cabinExteriorParts.push(roof);

    // C-360 gets a proper enclosed front tractor windshield!
    if (is360) {
      const cabGlass = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.72, fenderZ * 1.72), glassMat);
      cabGlass.position.set(rearX + 0.4, (postBotY + roofY) * 0.5 + 0.04, 0);
      bodyGroup.add(cabGlass);
      cabinExteriorParts.push(cabGlass);
    }

    // Rear 3-point hydraulic hitch bolted straight onto differential casing
    for (const sz of [-1, 1]) {
      const arm = makeTubeBetween(
        new THREE.Vector3(rearX - 0.25, rAxleY - 0.08, sz * 0.24),
        new THREE.Vector3(rearX - 0.72, rAxleY - 0.14, sz * 0.3),
        0.03,
        0.035,
        castMat,
        6,
      );
      bodyGroup.add(arm);
    }
    const drawBar = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.06, 0.66), castMat);
    drawBar.position.set(rearX - 0.72, rAxleY - 0.14, 0);
    bodyGroup.add(drawBar);
  }
  // =========================================================================
  // 3. MERCEDES-AMG G63 6x6 (Iconic Boxy Portal-Axle Truck, ZERO Floating Parts!)
  // =========================================================================
  else if (carId === 'barka_6x6') {
    const frameY = 0.24;
    const bedWoodMat = new THREE.MeshStandardMaterial({ color: 0x7a4e26, roughness: 0.76, metalness: 0.05 });

    // Heavy ladder chassis + 3 portal axle beams connecting all 6 oversized tires
    const frame = new THREE.Mesh(new THREE.BoxGeometry(length * 0.92, 0.24, width * 0.68), trimMat);
    frame.position.set(0, frameY, 0);
    bodyGroup.add(frame);
    for (const ax of [frontX, 0, rearX]) {
      const axle = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, trackHalfZ * 2, 10).rotateX(Math.PI / 2), trimMat);
      axle.position.set(ax, wheelRadius - clearance, 0);
      bodyGroup.add(axle);
    }

    // Main G-Class sculpted lower tub (from rear bumper straight to flat front grille)
    const bodyBotY = frameY + 0.08;
    const bodyTopY = bodyBotY + 0.72;
    const bodyLen = length * 0.94;
    const lowerTub = new THREE.Mesh(new THREE.BoxGeometry(bodyLen, 0.72, width * 0.88), paintMat);
    lowerTub.position.set(0, bodyBotY + 0.36, 0);
    lowerTub.castShadow = true;
    lowerTub.receiveShadow = true;
    bodyGroup.add(lowerTub);

    // Classic G-Wagon flat raised hood + iconic corner fender turn-signal pods!
    const hoodLen = length * 0.28;
    const hood = new THREE.Mesh(new THREE.BoxGeometry(hoodLen, 0.1, width * 0.72), paintMat);
    hood.position.set(length * 0.31, bodyTopY + 0.04, 0);
    const bulge = new THREE.Mesh(new THREE.BoxGeometry(hoodLen * 0.76, 0.055, width * 0.42), accentMat);
    bulge.position.set(length * 0.31, bodyTopY + 0.1, 0);
    bodyGroup.add(hood, bulge);
    for (const sz of [-1, 1]) {
      const pod = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.09, 0.09), trimMat);
      pod.position.set(length * 0.41, bodyTopY + 0.045, sz * width * 0.39);
      const podLens = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.06, 0.07), amberMat);
      podLens.position.set(length * 0.426, bodyTopY + 0.045, sz * width * 0.39);
      bodyGroup.add(pod, podLens);
    }

    // Proper boxy G-Class greenhouse with real painted A/B/C pillars & inset windows!
    buildSculptedCabin(bodyGroup, cabinExteriorParts, {
      xCenter: 0.32,
      baseY: bodyTopY,
      cabLen: length * 0.4,
      cabH: 0.76,
      cabWidth: width * 0.86,
      frontTopFrac: 0.4,
      rearTopFrac: 0.46,
      roofColorMat: accentMat,
      pillarMat: paintMat,
      glassMat,
      trimMat,
      chromeMat,
      hatchBack: true,
      hasSharkFin: false,
      mirrorMat: paintMat,
    });

    // Overhead roof LED light bar bracketed cleanly above windshield header
    const ledBar = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.08, width * 0.66), trimMat);
    ledBar.position.set(length * 0.24, bodyTopY + 0.83, 0);
    const ledGlow = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.05, width * 0.6), headLightMat);
    ledGlow.position.set(length * 0.29, bodyTopY + 0.83, 0);
    bodyGroup.add(ledBar, ledGlow);
    cabinExteriorParts.push(ledBar, ledGlow);

    // Wide arched carbon portal fender flares over all 6 wheels + side running boards & side-exit exhausts!
    for (const sz of [-1, 1]) {
      for (const ax of [frontX, 0, rearX]) {
        addWheelArchFlare(
          bodyGroup,
          ax,
          wheelRadius - clearance,
          sz * width * 0.47,
          wheelRadius * 1.01,
          0.26,
          0.08,
          carbonMat,
          -0.06,
          Math.PI + 0.12,
        );
      }
      // Side running board between front and mid wheel
      const board = new THREE.Mesh(new THREE.BoxGeometry(wheelBase * 0.38, 0.07, 0.24), trimMat);
      board.position.set(frontX * 0.5, bodyBotY + 0.03, sz * width * 0.48);
      bodyGroup.add(board);
      // Twin side-exit AMG chrome exhaust pipes under rear cab door
      for (const exOff of [-0.14, 0.14]) {
        const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.22, 8).rotateX(Math.PI / 2), chromeMat);
        pipe.position.set(frontX * 0.45 + exOff, bodyBotY - 0.02, sz * width * 0.53);
        bodyGroup.add(pipe);
      }
    }

    // Teak pickup bed deck + bolted tubular chrome sports rollbar cage!
    const bedDeck = new THREE.Mesh(new THREE.BoxGeometry(length * 0.34, 0.06, width * 0.78), bedWoodMat);
    bedDeck.position.set(-length * 0.28, bodyTopY + 0.02, 0);
    bodyGroup.add(bedDeck);
    for (const sz of [-1, 1]) {
      const rz = sz * width * 0.35;
      const topFront = new THREE.Vector3(-length * 0.13, bodyTopY + 0.7, rz);
      const botFront = new THREE.Vector3(-length * 0.13, bodyTopY - 0.02, rz);
      const botRear = new THREE.Vector3(-length * 0.4, bodyTopY - 0.02, rz);
      bodyGroup.add(
        makeTubeBetween(botFront, topFront, 0.044, 0.044, chromeMat, 8),
        makeTubeBetween(topFront, botRear, 0.04, 0.04, chromeMat, 8),
      );
    }
    const crossBar = makeTubeBetween(
      new THREE.Vector3(-length * 0.13, bodyTopY + 0.7, -width * 0.35),
      new THREE.Vector3(-length * 0.13, bodyTopY + 0.7, width * 0.35),
      0.044,
      0.044,
      chromeMat,
      8,
    );
    bodyGroup.add(crossBar);

    // Flat-face Panamericana grille, round LED halo headlights & SOLID frame-mounted bullbar!
    const fFace = bodyLen * 0.5;
    const grille = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.42, width * 0.48), trimMat);
    grille.position.set(fFace + 0.01, bodyBotY + 0.42, 0);
    bodyGroup.add(grille);
    for (let i = -3; i <= 3; i++) {
      const slat = new THREE.Mesh(new THREE.BoxGeometry(0.095, 0.38, 0.022), chromeMat);
      slat.position.set(fFace + 0.015, bodyBotY + 0.42, i * 0.09);
      bodyGroup.add(slat);
    }
    const starRing = new THREE.Mesh(new THREE.TorusGeometry(0.09, 0.018, 8, 16).rotateY(Math.PI / 2), chromeMat);
    starRing.position.set(fFace + 0.055, bodyBotY + 0.42, 0);
    bodyGroup.add(starRing);

    for (const sz of [-1, 1]) {
      const bezel = new THREE.Mesh(new THREE.CylinderGeometry(0.145, 0.145, 0.06, 16).rotateZ(Math.PI / 2), trimMat);
      bezel.position.set(fFace + 0.015, bodyBotY + 0.42, sz * width * 0.34);
      const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.068, 16).rotateZ(Math.PI / 2), headLightMat);
      lens.position.set(fFace + 0.02, bodyBotY + 0.42, sz * width * 0.34);
      bodyGroup.add(bezel, lens);

      // Bullbar vertical brackets attached directly into front bumper
      const bStrut = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.14, 0.08), trimMat);
      bStrut.position.set(fFace + 0.05, bodyBotY + 0.18, sz * width * 0.28);
      bodyGroup.add(bStrut);
    }
    const bLower = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.16, width * 0.88), trimMat);
    bLower.position.set(fFace + 0.1, bodyBotY + 0.14, 0);
    const bBar = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, width * 0.62, 8).rotateX(Math.PI / 2), chromeMat);
    bBar.position.set(fFace + 0.14, bodyBotY + 0.46, 0);
    for (const sz of [-1, 1]) {
      bodyGroup.add(
        makeTubeBetween(
          new THREE.Vector3(fFace + 0.12, bodyBotY + 0.14, sz * width * 0.28),
          new THREE.Vector3(fFace + 0.14, bodyBotY + 0.46, sz * width * 0.28),
          0.034,
          0.034,
          chromeMat,
          8,
        ),
      );
    }
    const fPlate = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.11, 0.44), plateMat);
    fPlate.position.set(fFace + 0.15, bodyBotY + 0.14, 0);
    bodyGroup.add(bLower, bBar, fPlate);

    // Flush rear G-Class taillights & bumper plate
    const rFace = -bodyLen * 0.5;
    for (const sz of [-1, 1]) {
      const tl = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.13, 0.34), brakeLightsMat);
      tl.position.set(rFace - 0.015, bodyBotY + 0.42, sz * width * 0.34);
      bodyGroup.add(tl);
    }
    const rBumper = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.16, width * 0.92), trimMat);
    rBumper.position.set(rFace - 0.02, bodyBotY + 0.12, 0);
    const rPlate = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.11, 0.44), plateMat);
    rPlate.position.set(rFace - 0.095, bodyBotY + 0.12, 0);
    const rEu = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.11, 0.055), euBlueMat);
    rEu.position.set(rFace - 0.098, bodyBotY + 0.12, -0.19);
    bodyGroup.add(rBumper, rPlate, rEu);
  }
  // =========================================================================
  // 4. ALL 32 PASSENGER, HOT-HATCH, SUV, SEDAN, COUPE, SUPER & HYPERCARS
  //    Surface-anchored geometry — ZERO floating parts!
  // =========================================================================
  else {
    const family = getBodyFamily(carId);
    const isLow =
      family === 'coupe' ||
      family === 'gt_long' ||
      family === 'fastback_911' ||
      family === 'mid_super' ||
      family === 'hyper_veyron' ||
      family === 'hyper_ev' ||
      family === 'hyper_jesko';
    const isHatch = family === 'maluch' || family === 'city_hatch' || family === 'hot_hatch' || family === 'suv';
    const twoDoor =
      family === 'maluch' ||
      family === 'coupe' ||
      family === 'gt_long' ||
      family === 'fastback_911' ||
      family === 'mid_super' ||
      family === 'hyper_veyron' ||
      family === 'hyper_ev' ||
      family === 'hyper_jesko';

    const lowerH = height * (isLow ? 0.48 : family === 'suv' ? 0.46 : 0.44);
    const pts = buildBodyProfile(family, length, lowerH);
    const bodyDepth = width * 0.9;
    const bodyMesh = new THREE.Mesh(extrudeProfile(pts, bodyDepth, 0.032, 0.036), paintMat);
    bodyMesh.castShadow = true;
    bodyMesh.receiveShadow = true;
    bodyGroup.add(bodyMesh);

    const bodyHalfZ = bodyDepth * 0.5 + 0.036;

    // Grounded curved wheel-arch flares framing each tire cleanly + dark inner wheel-well liners
    const wheelCenterY = wheelRadius - clearance;
    const archMat =
      carId === 'dacia_duster' || carId === 'wisla_coupe' || carId === 'wilk_rs'
        ? carbonMat
        : paintMat;
    for (const sz of [-1, 1]) {
      addWheelArchFlare(bodyGroup, frontX, wheelCenterY, sz * (bodyHalfZ - 0.01), wheelRadius, 0.14, 0.048, archMat);
      addWheelArchFlare(bodyGroup, rearX, wheelCenterY, sz * (bodyHalfZ - 0.01), wheelRadius, 0.14, 0.048, archMat);
    }
    const linerGeo = new THREE.CylinderGeometry(wheelRadius * 0.93, wheelRadius * 0.93, bodyDepth * 0.92, 14).rotateX(Math.PI / 2);
    const linerF = new THREE.Mesh(linerGeo, trimMat);
    linerF.position.set(frontX, wheelCenterY, 0);
    const linerR = new THREE.Mesh(linerGeo, trimMat);
    linerR.position.set(rearX, wheelCenterY, 0);
    bodyGroup.add(linerF, linerR);

    // Side skirts spanning cleanly between front and rear wheel arches
    const skirtLen = Math.max(0.4, wheelBase - wheelRadius * 2.04);
    for (const sz of [-1, 1]) {
      const skirt = new THREE.Mesh(new THREE.BoxGeometry(skirtLen, 0.075, 0.1), family === 'suv' ? carbonMat : trimMat);
      skirt.position.set(0, 0.055, sz * (bodyHalfZ - 0.01));
      bodyGroup.add(skirt);
      if (carId === 'hyundai_i30n' || carId === 'golf_5_gti' || carId === 'buda_20') {
        const pin = new THREE.Mesh(new THREE.BoxGeometry(skirtLen * 0.96, 0.022, 0.025), accentMat);
        pin.position.set(0, 0.038, sz * (bodyHalfZ + 0.042));
        bodyGroup.add(pin);
      }
    }

    // Flush door handles + fuel filler cap on right rear quarter
    const handleMat = carId === 'fiat_126p' || carId === 'polonez' || carId === 'audi_a8' ? chromeMat : paintMat;
    for (const sz of [-1, 1]) {
      const hY = evalProfileTopY(pts, 0.1, lowerH) * 0.78;
      const hf = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.032, 0.028), handleMat);
      hf.position.set(0.1, hY, sz * (bodyHalfZ + 0.008));
      bodyGroup.add(hf);
      if (!twoDoor) {
        const hr = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.032, 0.028), handleMat);
        hr.position.set(-0.56, hY, sz * (bodyHalfZ + 0.008));
        bodyGroup.add(hr);
      }
    }
    const fuelCap = new THREE.Mesh(new THREE.CylinderGeometry(0.062, 0.062, 0.022, 12).rotateX(Math.PI / 2), chromeMat);
    fuelCap.position.set(rearX - 0.08, evalProfileTopY(pts, rearX, lowerH) * 0.82, bodyHalfZ + 0.006);
    bodyGroup.add(fuelCap);

    // Sculpted Two-Layer Greenhouse / Cabin seated INTO the beltline!
    const cabLen = isHatch
      ? length * (family === 'maluch' ? 0.6 : 0.62)
      : family === 'hyper_veyron'
        ? length * 0.44
        : family === 'mid_super' || family === 'hyper_jesko' || family === 'hyper_ev'
          ? length * 0.48
          : isLow
            ? length * 0.48
            : family === 'wedge_sedan'
              ? length * 0.56
              : length * 0.54;
    const cabX = isHatch
      ? -length * 0.12
      : family === 'mid_super' || family === 'hyper_jesko' || family === 'hyper_ev'
        ? length * 0.04
        : family === 'fastback_911'
          ? -length * 0.06
          : family === 'hyper_veyron'
            ? 0.0
            : -length * 0.05;
    const cabH = height * (isLow ? 0.36 : 0.42);
    const beltY = evalProfileTopY(pts, cabX, lowerH);
    const floatingDarkRoof =
      carId === 'suzuki_swift' ||
      carId === 'wisla_coupe' ||
      carId === 'sokol_gt' ||
      carId === 'bugatti_veyron' ||
      carId === 'husar_x' ||
      carId === 'ferrari_sf90';

    const cabInfo = buildSculptedCabin(bodyGroup, cabinExteriorParts, {
      xCenter: cabX,
      baseY: beltY,
      cabLen,
      cabH,
      cabWidth: bodyDepth * 0.96,
      frontTopFrac: family === 'hyper_veyron' || family === 'mid_super' || family === 'hyper_jesko' ? 0.14 : isLow ? 0.2 : 0.24,
      rearTopFrac: isHatch ? 0.42 : family === 'fastback_911' ? 0.22 : 0.3,
      roofColorMat: floatingDarkRoof ? carbonMat : paintMat,
      pillarMat: carId === 'suzuki_swift' || carId === 'wisla_coupe' ? trimMat : paintMat,
      glassMat,
      trimMat,
      chromeMat,
      hatchBack: isHatch,
      twoDoor,
      mirrorMat: carId === 'suzuki_swift' || carId === 'audi_tt' ? accentMat : paintMat,
      hasWipers: family !== 'hyper_jesko',
      hasSharkFin: !isLow && family !== 'maluch' && carId !== 'polonez',
      roofRailsMat: carId === 'dacia_duster' || carId === 'wisla_coupe' ? chromeMat : carId === 'skoda_fabia_htp' ? trimMat : undefined,
    });

    // CHMSL third brake light embedded cleanly at rear roof edge (NEVER floating behind car!)
    const chmsl = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.032, width * 0.28), brakeLightsMat);
    chmsl.position.set(cabInfo.roofRearX - 0.02, cabInfo.roofTopY - 0.025, 0);
    bodyGroup.add(chmsl);
    cabinExteriorParts.push(chmsl);

    // Front Splitter & Lower Air Dam seated tightly at exact front surface!
    const frontNoseY = lowerH * 0.2;
    const fTipX = evalProfileFrontX(pts, frontNoseY, length * 0.48);
    const fSplitter = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.052, width * 0.96), trimMat);
    fSplitter.position.set(fTipX - 0.02, 0.052, 0);
    bodyGroup.add(fSplitter);
    if (isLow || carId === 'golf_5_gti' || carId === 'hyundai_i30n' || carId === 'wilk_rs' || carId === 'buda_20') {
      const lipPin = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.024, width * 0.96), accentMat);
      lipPin.position.set(fTipX + 0.095, 0.048, 0);
      bodyGroup.add(lipPin);
    }

    // Rear Diffuser + Strakes seated cleanly into exact rear bumper face!
    const rTipX = evalProfileRearX(pts, lowerH * 0.16, -length * 0.48);
    const rDiffuser = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.13, width * 0.88), trimMat);
    rDiffuser.position.set(rTipX + 0.08, 0.09, 0);
    bodyGroup.add(rDiffuser);
    if (isLow || carId === 'wilk_rs' || carId === 'hyundai_i30n' || carId === 'gierkowoz') {
      for (const fz of [-0.3, -0.1, 0.1, 0.3]) {
        const fin = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.11, 0.028), trimMat);
        fin.position.set(rTipX + 0.04, 0.085, width * fz);
        bodyGroup.add(fin);
      }
    }

    // Surface-anchored Headlights, Projectors, Indicators & DRLs (EXACT front profile X!)
    const hlY = lowerH * (family === 'suv' || family === 'maluch' ? 0.68 : 0.62);
    const hlX = evalProfileFrontX(pts, hlY, length * 0.46) + 0.012;
    const isRoundLamp = carId === 'porsche_911_gt3rs' || carId === 'fiat_126p';
    for (const sz of [-1, 1]) {
      if (carId === 'porsche_911_gt3rs') {
        const bezel = new THREE.Mesh(new THREE.CylinderGeometry(0.125, 0.125, 0.07, 16).rotateZ(Math.PI / 2), trimMat);
        bezel.position.set(hlX - 0.02, hlY + 0.02, sz * width * 0.34);
        bezel.rotation.z = -0.35;
        const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.095, 0.095, 0.078, 16).rotateZ(Math.PI / 2), headLightMat);
        lens.position.set(hlX - 0.01, hlY + 0.02, sz * width * 0.34);
        lens.rotation.z = -0.35;
        bodyGroup.add(bezel, lens);
      } else {
        const wLamp = isRoundLamp ? 0.2 : isLow ? 0.32 : 0.28;
        const hLamp = isLow ? 0.085 : 0.115;
        const bezel = new THREE.Mesh(new THREE.BoxGeometry(0.075, hLamp + 0.03, wLamp + 0.04), trimMat);
        bezel.position.set(hlX - 0.025, hlY, sz * width * 0.32);
        const hl = new THREE.Mesh(new THREE.BoxGeometry(0.06, hLamp, wLamp), headLightMat);
        hl.position.set(hlX - 0.005, hlY, sz * width * 0.32);
        const drl = new THREE.Mesh(new THREE.BoxGeometry(0.062, 0.028, wLamp * 0.92), drlMat);
        drl.position.set(hlX, hlY - hLamp * 0.56, sz * width * 0.32);
        bodyGroup.add(bezel, hl, drl);
        if (carId === 'bmw_e39' || carId === 'sokol_gt') {
          for (const rz of [0.27, 0.36]) {
            const halo = new THREE.Mesh(new THREE.TorusGeometry(0.034, 0.009, 6, 12).rotateY(Math.PI / 2), drlMat);
            halo.position.set(hlX + 0.026, hlY, sz * width * rz);
            bodyGroup.add(halo);
          }
        }
      }
    }

    // Surface-anchored Taillights & License Plates (EXACT rear profile X!)
    const tlY = lowerH * 0.72;
    const tlX = evalProfileRearX(pts, tlY, -length * 0.48) - 0.01;
    for (const sz of [-1, 1]) {
      if (carId === 'toyota_supra_mk4' || carId === 'bugatti_veyron' || carId === 'ferrari_sf90') {
        for (const rz of [0.25, 0.37]) {
          const ring = new THREE.Mesh(new THREE.CylinderGeometry(0.058, 0.058, 0.055, 14).rotateZ(Math.PI / 2), trimMat);
          ring.position.set(tlX + 0.018, tlY, sz * width * rz);
          const core = new THREE.Mesh(new THREE.CylinderGeometry(0.044, 0.044, 0.062, 14).rotateZ(Math.PI / 2), brakeLightsMat);
          core.position.set(tlX + 0.014, tlY, sz * width * rz);
          bodyGroup.add(ring, core);
        }
      } else {
        const tlBox = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.125, 0.34), trimMat);
        tlBox.position.set(tlX + 0.024, tlY, sz * width * 0.32);
        const tl = new THREE.Mesh(new THREE.BoxGeometry(0.065, 0.095, 0.3), brakeLightsMat);
        tl.position.set(tlX + 0.008, tlY, sz * width * 0.32);
        bodyGroup.add(tlBox, tl);
      }
    }

    if (
      carId === 'bugatti_veyron' ||
      carId === 'wilk_rs' ||
      carId === 'zmija_track' ||
      carId === 'husar_x' ||
      carId === 'blysk_1000' ||
      carId === 'polestar_1' ||
      carId === 'audi_tt'
    ) {
      const bar = new THREE.Mesh(new THREE.BoxGeometry(0.048, 0.032, width * 0.66), brakeLightsMat);
      bar.position.set(tlX + 0.01, tlY, 0);
      bodyGroup.add(bar);
    }

    // Flush Front & Rear Polish license plates
    const rPlateY = lowerH * 0.42;
    const rPlateX = evalProfileRearX(pts, rPlateY, -length * 0.49) - 0.02;
    const rPlate = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.105, 0.42), plateMat);
    rPlate.position.set(rPlateX + 0.01, rPlateY, 0);
    const rEu = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.105, 0.055), euBlueMat);
    rEu.position.set(rPlateX + 0.007, rPlateY, -0.18);
    const fPlateY = lowerH * 0.34;
    const fPlateX = evalProfileFrontX(pts, fPlateY, length * 0.48) + 0.015;
    const fPlate = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.09, 0.4), plateMat);
    fPlate.position.set(fPlateX - 0.005, fPlateY, 0);
    bodyGroup.add(rPlate, rEu, fPlate);

    // Exhaust tips + Nitro/Backfire cones (OMITTED on EVs like Rimac Nevera!)
    const exX = evalProfileRearX(pts, 0.11, -length * 0.49);
    if (!isEv) {
      const exOffsets =
        carId === 'fiat_126p' || carId === 'skoda_fabia_htp'
          ? [-width * 0.24]
          : carId === 'porsche_911_gt3rs' || carId === 'ferrari_sf90'
            ? [-0.1, 0.1]
            : carId === 'bmw_e39' || carId === 'sokol_gt' || carId === 'zmija_track' || carId === 'chevrolet_corvette'
              ? [-width * 0.31, -width * 0.22, width * 0.22, width * 0.31]
              : [-width * 0.26, width * 0.26];
      const tipR = carId === 'wilk_rs' ? 0.068 : carId === 'toyota_supra_mk4' ? 0.062 : 0.044;
      const tipGeo = new THREE.CylinderGeometry(tipR, tipR * 1.06, 0.16, 12).rotateZ(Math.PI / 2);
      for (const ez of exOffsets) {
        const tip = new THREE.Mesh(tipGeo, chromeMat);
        tip.position.set(exX - 0.02, carId === 'ferrari_sf90' ? lowerH * 0.56 : 0.12, ez);
        bodyGroup.add(tip);
      }

      const flameGeo = new THREE.ConeGeometry(0.095, 0.65, 8).rotateZ(Math.PI / 2);
      const bfGeo = new THREE.ConeGeometry(0.075, 0.38, 7).rotateZ(Math.PI / 2);
      for (const fz of exOffsets.length === 1 ? [exOffsets[0]] : [exOffsets[0], exOffsets[exOffsets.length - 1]]) {
        const fy = carId === 'ferrari_sf90' ? lowerH * 0.56 : 0.12;
        const fl = new THREE.Mesh(flameGeo, flameMat);
        fl.position.set(exX - 0.34, fy, fz);
        fl.visible = false;
        bodyGroup.add(fl);
        nitroFlames.push(fl);

        const bf = new THREE.Mesh(bfGeo, backfireMat);
        bf.position.set(exX - 0.2, fy, fz);
        bf.visible = false;
        bodyGroup.add(bf);
        backfireFlames.push(bf);
      }
    }

    // -----------------------------------------------------------------------
    // 5. PER-CAR ICONIC REAL-LIFE SIGNATURE KITS (All grounded!)
    // -----------------------------------------------------------------------
    const gY = lowerH * 0.5;
    const gX = evalProfileFrontX(pts, gY, length * 0.47);
    const trunkX = -length * 0.43;
    const trunkY = evalProfileTopY(pts, trunkX, lowerH);

    if (carId === 'bmw_e39' || carId === 'sokol_gt') {
      // Twin signature BMW kidney grilles
      const kMat = carId === 'sokol_gt' ? trimMat : chromeMat;
      for (const sz of [-1, 1]) {
        const kRing = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.18, 0.22), kMat);
        kRing.position.set(gX - 0.01, gY + 0.06, sz * 0.14);
        const kCore = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.14, 0.18), trimMat);
        kCore.position.set(gX - 0.005, gY + 0.06, sz * 0.14);
        bodyGroup.add(kRing, kCore);
      }
      if (carId === 'sokol_gt') {
        const dome = new THREE.Mesh(new THREE.BoxGeometry(length * 0.28, 0.055, width * 0.38), paintMat);
        dome.position.set(length * 0.22, evalProfileTopY(pts, length * 0.22, lowerH) + 0.01, 0);
        bodyGroup.add(dome);
      }
      const lip = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.048, width * 0.84), accentMat);
      lip.position.set(trunkX - 0.01, trunkY + 0.015, 0);
      bodyGroup.add(lip);
    } else if (carId === 'golf_5_gti') {
      const grille = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.26, width * 0.56), trimMat);
      grille.position.set(gX - 0.01, gY + 0.02, 0);
      const redU = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.045, width * 0.58), accentMat);
      redU.position.set(gX - 0.005, gY + 0.12, 0);
      bodyGroup.add(grille, redU);
      // Grounded roof-edge hatch spoiler overlapping the rear roof cap
      const spoiler = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.055, width * 0.78), paintMat);
      spoiler.position.set(cabInfo.roofRearX - 0.06, cabInfo.roofTopY + 0.01, 0);
      bodyGroup.add(spoiler);
      cabinExteriorParts.push(spoiler);
    } else if (carId === 'audi_a3_8p' || carId === 'audi_a8' || carId === 'wilk_rs' || carId === 'audi_tt') {
      const sfMat = carId === 'wilk_rs' ? carbonMat : chromeMat;
      const sf = new THREE.Mesh(new THREE.BoxGeometry(0.075, lowerH * 0.48, width * 0.46), sfMat);
      sf.position.set(gX - 0.01, gY - 0.02, 0);
      const sfIn = new THREE.Mesh(new THREE.BoxGeometry(0.082, lowerH * 0.4, width * 0.4), trimMat);
      sfIn.position.set(gX - 0.005, gY - 0.02, 0);
      bodyGroup.add(sf, sfIn);
      if (carId === 'wilk_rs' || carId === 'audi_a3_8p') {
        const sp = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.05, width * 0.76), carId === 'wilk_rs' ? accentMat : paintMat);
        sp.position.set(cabInfo.roofRearX - 0.05, cabInfo.roofTopY + 0.005, 0);
        bodyGroup.add(sp);
        cabinExteriorParts.push(sp);
      } else if (carId === 'audi_tt') {
        const lip = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.045, width * 0.8), accentMat);
        lip.position.set(trunkX, trunkY + 0.015, 0);
        bodyGroup.add(lip);
      }
    } else if (carId === 'hyundai_i30n' || carId === 'buda_20' || carId === 'suzuki_swift' || carId === 'opel_astra_h') {
      const grille = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.24, width * 0.56), trimMat);
      grille.position.set(gX - 0.01, gY, 0);
      bodyGroup.add(grille);
      if (carId === 'opel_astra_h') {
        const vBar = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.042, width * 0.52), chromeMat);
        vBar.position.set(gX - 0.005, gY + 0.09, 0);
        bodyGroup.add(vBar);
      }
      // Roof-edge spoiler seated DIRECTLY onto cabInfo.roofRearX (never floating in mid-air!)
      const sp = new THREE.Mesh(
        new THREE.BoxGeometry(0.28, 0.055, width * 0.78),
        carId === 'opel_astra_h' ? paintMat : accentMat,
      );
      sp.position.set(cabInfo.roofRearX - 0.07, cabInfo.roofTopY + 0.008, 0);
      sp.rotation.z = 0.08;
      bodyGroup.add(sp);
      cabinExteriorParts.push(sp);
    } else if (carId === 'skoda_fabia_htp' || carId === 'passat_b5' || carId === 'zmija_track') {
      const grille = new THREE.Mesh(new THREE.BoxGeometry(0.075, lowerH * 0.36, width * 0.48), chromeMat);
      grille.position.set(gX - 0.01, gY + 0.02, 0);
      const inner = new THREE.Mesh(new THREE.BoxGeometry(0.08, lowerH * 0.28, width * 0.42), trimMat);
      inner.position.set(gX - 0.005, gY + 0.02, 0);
      bodyGroup.add(grille, inner);
      if (carId === 'zmija_track') {
        // Vertical Panamericana slats
        for (let i = -3; i <= 3; i++) {
          const s = new THREE.Mesh(new THREE.BoxGeometry(0.09, lowerH * 0.28, 0.02), chromeMat);
          s.position.set(gX, gY + 0.02, i * 0.085);
          bodyGroup.add(s);
        }
        const lip = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.042, width * 0.84), accentMat);
        lip.position.set(trunkX, trunkY + 0.015, 0);
        bodyGroup.add(lip);
      }
    } else if (carId === 'dacia_duster' || carId === 'wisla_coupe') {
      // Rugged silver skid plates front & rear + bold SUV grille
      const skidF = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.14, width * 0.56), chromeMat);
      skidF.position.set(fTipX - 0.02, 0.12, 0);
      const skidR = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.12, width * 0.56), chromeMat);
      skidR.position.set(rTipX + 0.02, 0.12, 0);
      const grille = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.24, width * 0.58), trimMat);
      grille.position.set(gX - 0.01, gY + 0.06, 0);
      bodyGroup.add(skidF, skidR, grille);
    } else if (carId === 'polonez') {
      const louvers = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.04, width * 0.68), trimMat);
      louvers.position.set(cabInfo.roofRearX - 0.1, cabInfo.roofTopY - 0.1, 0);
      louvers.rotation.z = -0.36;
      const bumper = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.12, width * 0.96), trimMat);
      bumper.position.set(fTipX - 0.02, lowerH * 0.34, 0);
      bodyGroup.add(louvers, bumper);
      cabinExteriorParts.push(louvers);
    } else if (carId === 'fiat_126p') {
      const bumper = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.08, width * 0.96), chromeMat);
      bumper.position.set(fTipX - 0.01, lowerH * 0.28, 0);
      const rBumper = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.08, width * 0.96), chromeMat);
      rBumper.position.set(rTipX + 0.02, lowerH * 0.28, 0);
      const rearVents = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.18, width * 0.6), trimMat);
      rearVents.position.set(tlX + 0.02, lowerH * 0.54, 0);
      bodyGroup.add(bumper, rBumper, rearVents);
    } else if (carId === 'toyota_gt86') {
      const intake = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.2, width * 0.62), trimMat);
      intake.position.set(gX - 0.01, gY - 0.06, 0);
      bodyGroup.add(intake);
      attachGroundedWing(bodyGroup, trunkX, trunkY, 0.22, width * 0.94, 0.26, accentMat, trimMat, accentMat);
    } else if (carId === 'toyota_supra_mk4') {
      // Big front intercooler + iconic arched MK4 hoop wing anchored tightly to rear deck!
      const fmic = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.22, width * 0.56), chromeMat);
      fmic.position.set(gX - 0.01, gY - 0.06, 0);
      const hoodVent = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.032, 0.44), trimMat);
      hoodVent.position.set(length * 0.22, evalProfileTopY(pts, length * 0.22, lowerH) + 0.01, 0);
      bodyGroup.add(fmic, hoodVent);
      attachGroundedWing(bodyGroup, trunkX, trunkY, 0.3, width * 0.92, 0.3, paintMat, paintMat, undefined, { wideArched: true });
    } else if (carId === 'porsche_911_gt3rs') {
      // Iconic giant swan-neck GT3 RS DRS wing + hood louvers
      const hVent = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.03, width * 0.52), trimMat);
      hVent.position.set(length * 0.26, evalProfileTopY(pts, length * 0.26, lowerH) + 0.01, 0);
      bodyGroup.add(hVent);
      attachGroundedWing(
        bodyGroup,
        trunkX - 0.02,
        trunkY,
        0.54,
        width * 1.06,
        0.4,
        accentMat,
        carbonMat,
        paintMat,
        { swanNeck: true, pylonZFrac: 0.22, tilt: 0.14 },
      );
    } else if (carId === 'chevrolet_corvette' || carId === 'ferrari_sf90') {
      // Recessed rear glass engine cover showing red V8 intake plenum!
      const bayX = -length * 0.25;
      const bayY = evalProfileTopY(pts, bayX, lowerH);
      const bay = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.04, width * 0.48), glassMat);
      bay.position.set(bayX, bayY + 0.015, 0);
      const v8Red = new THREE.Mesh(
        new THREE.BoxGeometry(0.62, 0.06, width * 0.28),
        new THREE.MeshStandardMaterial({ color: 0xb91c1c, roughness: 0.38, metalness: 0.4 }),
      );
      v8Red.position.set(bayX, bayY - 0.005, 0);
      bodyGroup.add(bay, v8Red);
      for (const sz of [-1, 1]) {
        const intake = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.18, 0.06), trimMat);
        intake.position.set(-0.28, lowerH * 0.62, sz * (bodyHalfZ + 0.004));
        bodyGroup.add(intake);
      }
      if (carId === 'chevrolet_corvette') {
        attachGroundedWing(bodyGroup, trunkX, trunkY, 0.22, width * 0.94, 0.28, accentMat, carbonMat, accentMat);
      } else {
        const lip = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.055, width * 0.88), accentMat);
        lip.position.set(trunkX - 0.02, trunkY + 0.02, 0);
        bodyGroup.add(lip);
      }
    } else if (carId === 'bugatti_veyron') {
      // Iconic chrome horseshoe grille + two-tone upper spine + FLUSH recessed rear NACA scoops + strut-mounted active wing!
      const horseshoe = new THREE.Mesh(new THREE.TorusGeometry(0.145, 0.028, 8, 16).rotateY(Math.PI / 2), chromeMat);
      horseshoe.position.set(gX - 0.005, gY - 0.02, 0);
      const spine = new THREE.Mesh(new THREE.BoxGeometry(length * 0.66, 0.04, width * 0.48), accentMat);
      spine.position.set(0.12, evalProfileTopY(pts, 0.12, lowerH) + 0.006, 0);
      bodyGroup.add(horseshoe, spine);
      // Recessed sculpted engine deck intake pods flush on the rear engine bay (NO floating cylinders on glass!)
      for (const sz of [-1, 1]) {
        const pod = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.09, 0.18), chromeMat);
        pod.position.set(-length * 0.2, evalProfileTopY(pts, -length * 0.2, lowerH) + 0.03, sz * 0.22);
        const inlet = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.068, 0.14), trimMat);
        inlet.position.set(-length * 0.2 + 0.34, evalProfileTopY(pts, -length * 0.2, lowerH) + 0.03, sz * 0.22);
        bodyGroup.add(pod, inlet);
      }
      attachGroundedWing(bodyGroup, trunkX, trunkY, 0.16, width * 0.86, 0.32, accentMat, chromeMat, undefined, { tilt: 0.14, pylonZFrac: 0.24 });
    } else if (carId === 'blysk_1000') {
      // Clean Rimac Nevera EV: smooth nose, glowing cyan side aero cravat blade, flush deck spoiler
      const cravatMat = drlMat;
      for (const sz of [-1, 1]) {
        const cravat = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.055, 0.045), carbonMat);
        cravat.position.set(0.1, lowerH * 0.56, sz * (bodyHalfZ + 0.008));
        const glow = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.018, 0.025), cravatMat);
        glow.position.set(0.45, lowerH * 0.56, sz * (bodyHalfZ + 0.024));
        bodyGroup.add(cravat, glow);
      }
      const evLip = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.045, width * 0.86), accentMat);
      evLip.position.set(trunkX, trunkY + 0.02, 0);
      bodyGroup.add(evLip);
    } else if (carId === 'husar_x') {
      // Koenigsegg Jesko Absolut twin low-drag vertical tail fins rooted SOLIDLY on the rear clamshell!
      for (const sz of [-1, 1]) {
        const finPts: Pt2[] = [
          [-length * 0.45, evalProfileTopY(pts, -length * 0.45, lowerH) - 0.04],
          [-length * 0.14, evalProfileTopY(pts, -length * 0.14, lowerH) - 0.04],
          [-length * 0.28, cabInfo.roofTopY + 0.02],
          [-length * 0.47, evalProfileTopY(pts, -length * 0.47, lowerH) + 0.22],
        ];
        const fin = new THREE.Mesh(extrudeProfile(finPts, 0.036, 0.008, 0.008), accentMat);
        fin.position.z = sz * width * 0.28;
        fin.castShadow = true;
        bodyGroup.add(fin);
      }
    } else if (carId === 'aston_martin_vanquish' || carId === 'polestar_1') {
      const grille = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.2, width * 0.62), carId === 'aston_martin_vanquish' ? chromeMat : trimMat);
      grille.position.set(gX - 0.01, gY - 0.04, 0);
      const lip = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.05, width * 0.86), accentMat);
      lip.position.set(trunkX, trunkY + 0.018, 0);
      bodyGroup.add(grille, lip);
    } else if (carId === 'gierkowoz') {
      // Boss Gierkowóz: flush hood blower scoop + heavy dual-pylon GT wing!
      const scoop = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.22, 0.62), accentMat);
      scoop.position.set(length * 0.22, evalProfileTopY(pts, length * 0.22, lowerH) + 0.09, 0);
      const intake = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.15, 0.5), trimMat);
      intake.position.set(length * 0.22 + 0.46, evalProfileTopY(pts, length * 0.22, lowerH) + 0.1, 0);
      bodyGroup.add(scoop, intake);
      attachGroundedWing(bodyGroup, trunkX, trunkY, 0.36, width * 1.04, 0.36, accentMat, trimMat, trimMat);
    }

    // Custom Decal Liveries anchored cleanly to actual body surface!
    const decalStyle = livery?.decalStyle ?? 'none';
    if (decalStyle !== 'none') {
      const decalMat = new THREE.MeshStandardMaterial({
        color: new THREE.Color(livery?.decalColor || '#f8fafc'),
        metalness: 0.35,
        roughness: 0.32,
        polygonOffset: true,
        polygonOffsetFactor: -2,
      });
      const hoodY = evalProfileTopY(pts, length * 0.25, lowerH);
      if (decalStyle === 'racing_stripes') {
        for (const zOff of [-width * 0.11, width * 0.11]) {
          const hoodStr = new THREE.Mesh(new THREE.BoxGeometry(length * 0.34, 0.018, width * 0.085), decalMat);
          hoodStr.position.set(length * 0.24, hoodY + 0.012, zOff);
          const roofStr = new THREE.Mesh(new THREE.BoxGeometry((cabInfo.roofFrontX - cabInfo.roofRearX) * 0.96, 0.018, width * 0.085), decalMat);
          roofStr.position.set((cabInfo.roofFrontX + cabInfo.roofRearX) * 0.5, cabInfo.roofTopY + 0.008, zOff);
          bodyGroup.add(hoodStr, roofStr);
          cabinExteriorParts.push(roofStr);
        }
      } else if (decalStyle === 'side_band') {
        for (const sz of [-1, 1]) {
          const band = new THREE.Mesh(new THREE.BoxGeometry(skirtLen * 0.96, lowerH * 0.16, 0.02), decalMat);
          band.position.set(0, lowerH * 0.42, sz * (bodyHalfZ + 0.008));
          bodyGroup.add(band);
        }
      } else if (decalStyle === 'number_circle') {
        const discGeo = new THREE.CylinderGeometry(lowerH * 0.26, lowerH * 0.26, 0.02, 18).rotateX(Math.PI / 2);
        for (const sz of [-1, 1]) {
          const disc = new THREE.Mesh(discGeo, decalMat);
          disc.position.set(0.02, lowerH * 0.52, sz * (bodyHalfZ + 0.01));
          bodyGroup.add(disc);
        }
      } else if (decalStyle === 'zelbet_chevron') {
        for (const sz of [-1, 1]) {
          const wing = new THREE.Mesh(new THREE.BoxGeometry(length * 0.24, 0.018, width * 0.09), decalMat);
          wing.position.set(length * 0.23, hoodY + 0.012, sz * width * 0.14);
          wing.rotation.y = sz * 0.42;
          bodyGroup.add(wing);
        }
      } else if (decalStyle === 'hazard') {
        const stripeW = width * 0.1;
        const darkMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.7 });
        for (let i = -3; i <= 3; i++) {
          const mat = Math.abs(i) % 2 === 0 ? decalMat : darkMat;
          const barF = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.09, stripeW), mat);
          barF.position.set(fTipX + 0.02, 0.14, i * stripeW);
          const barR = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.09, stripeW), mat);
          barR.position.set(rTipX - 0.02, 0.14, i * stripeW);
          bodyGroup.add(barF, barR);
        }
      }
    }
  }

  // =========================================================================
  // 6. WHEELS & STEERING PIVOTS (4 or 6 detailed assemblies)
  // =========================================================================
  const rimHex = livery?.rimColor
    ? new THREE.Color(livery.rimColor).getHex()
    : isTractor
      ? carId === 'ursus_c330'
        ? 0xfef08a
        : 0xe2e8f0
      : carId === 'bmw_e39' || carId === 'gierkowoz' || carId === 'husar_x' || carId === 'barka_6x6'
        ? 0xf59e0b
        : carId === 'toyota_supra_mk4' || carId === 'bugatti_veyron' || carId === 'blysk_1000'
          ? 0xe2e8f0
          : 0xcbd5e1;
  const caliperHex =
    carId === 'bugatti_veyron' ||
    carId === 'golf_5_gti' ||
    carId === 'bmw_e39' ||
    carId === 'wilk_rs' ||
    carId === 'porsche_911_gt3rs' ||
    carId === 'ferrari_sf90'
      ? 0xdc2626
      : isEv
        ? 0x06b6d4
        : 0xf59e0b;

  const wheelOpts = {
    tractorLug: isTractor,
    knobbly: isSixWheel || carId === 'dacia_duster',
    spokeCount: isSixWheel ? 6 : 5,
  };

  const frontLeftPivot = new THREE.Group();
  frontLeftPivot.position.set(frontX, fWheelR, -trackHalfZ);
  const flAsm = makeWheelAssembly(fWheelR, fWheelW, rimHex, caliperHex, -1, { ...wheelOpts, tractorLug: false });
  frontLeftPivot.add(flAsm.mount);
  root.add(frontLeftPivot);

  const frontRightPivot = new THREE.Group();
  frontRightPivot.position.set(frontX, fWheelR, trackHalfZ);
  const frAsm = makeWheelAssembly(fWheelR, fWheelW, rimHex, caliperHex, 1, { ...wheelOpts, tractorLug: false });
  frontRightPivot.add(frAsm.mount);
  root.add(frontRightPivot);

  const rlAsm = makeWheelAssembly(rWheelR, rWheelW, rimHex, caliperHex, -1, wheelOpts);
  rlAsm.mount.position.set(rearX, rWheelR, -trackHalfZ);
  root.add(rlAsm.mount);

  const rrAsm = makeWheelAssembly(rWheelR, rWheelW, rimHex, caliperHex, 1, wheelOpts);
  rrAsm.mount.position.set(rearX, rWheelR, trackHalfZ);
  root.add(rrAsm.mount);

  const wheels: THREE.Object3D[] = [flAsm.spin, frAsm.spin, rlAsm.spin, rrAsm.spin];

  if (isSixWheel) {
    const mlAsm = makeWheelAssembly(wheelRadius, wheelWidth, rimHex, caliperHex, -1, wheelOpts);
    mlAsm.mount.position.set(0, wheelRadius, -trackHalfZ);
    root.add(mlAsm.mount);
    const mrAsm = makeWheelAssembly(wheelRadius, wheelWidth, rimHex, caliperHex, 1, wheelOpts);
    mrAsm.mount.position.set(0, wheelRadius, trackHalfZ);
    root.add(mrAsm.mount);
    wheels.push(mlAsm.spin, mrAsm.spin);
  }

  return {
    root,
    bodyGroup,
    cabinExteriorParts,
    frontLeftPivot,
    frontRightPivot,
    wheels,
    brakeLightsMat,
    nitroFlames,
    backfireFlames,
    mixerDrum,
  };
}
