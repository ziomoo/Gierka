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

function makeWheelAssembly(
  radius: number,
  width: number,
  rimColor: number,
  caliperColor: number,
  sideSign: -1 | 1,
): { mount: THREE.Group; spin: THREE.Group } {
  const mount = new THREE.Group();
  const spin = new THREE.Group();
  mount.add(spin);

  const tireMat = new THREE.MeshStandardMaterial({ color: 0x15171b, roughness: 0.86, metalness: 0.06 });
  const rimMat = new THREE.MeshStandardMaterial({ color: rimColor, roughness: 0.22, metalness: 0.88 });
  const darkRimMat = new THREE.MeshStandardMaterial({ color: 0x1c2026, roughness: 0.45, metalness: 0.7 });
  const rotorMat = new THREE.MeshStandardMaterial({ color: 0x9ca3af, roughness: 0.35, metalness: 0.85 });
  const caliperMat = new THREE.MeshStandardMaterial({ color: caliperColor, roughness: 0.35, metalness: 0.45 });

  // Outer tire + rounded sidewall torus shoulders for realistic rubber profile
  const tire = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, width * 0.94, 28), tireMat);
  tire.rotation.x = Math.PI / 2;
  tire.castShadow = true;
  spin.add(tire);
  const sideShoulderGeo = new THREE.TorusGeometry(radius * 0.87, radius * 0.13, 8, 28);
  const outerShoulder = new THREE.Mesh(sideShoulderGeo, tireMat);
  outerShoulder.position.z = sideSign * (width * 0.36);
  const innerShoulder = new THREE.Mesh(sideShoulderGeo, tireMat);
  innerShoulder.position.z = -sideSign * (width * 0.36);
  spin.add(outerShoulder, innerShoulder);

  // Recessed inner rim barrel
  const barrel = new THREE.Mesh(
    new THREE.CylinderGeometry(radius * 0.67, radius * 0.67, width + 0.015, 22),
    darkRimMat,
  );
  barrel.rotation.x = Math.PI / 2;
  spin.add(barrel);

  // Outer machined metallic rim lip (flush with outer tire shoulder)
  const rimZ = sideSign * (width * 0.56);
  const rimRing = new THREE.Mesh(
    new THREE.TorusGeometry(radius * 0.65, radius * 0.044, 10, 24),
    rimMat,
  );
  rimRing.position.z = rimZ;
  spin.add(rimRing);

  // 5-pair Split Y-Spoke Forged Alloy Geometry (10 crisp visible spokes)
  const spokeGeo = new THREE.BoxGeometry(radius * 0.06, radius * 0.56, 0.032);
  for (let s = 0; s < 5; s++) {
    const baseAng = (s * Math.PI * 2) / 5;
    for (const spread of [-0.19, 0.19]) {
      const spoke = new THREE.Mesh(spokeGeo, rimMat);
      const a = baseAng + spread;
      spoke.position.set(Math.sin(a) * radius * 0.36, Math.cos(a) * radius * 0.36, rimZ - sideSign * 0.015);
      spoke.rotation.z = -(baseAng + spread * 1.45);
      spin.add(spoke);
    }
  }

  // Center hub + 5 lug bolts + painted center lock cap
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.19, radius * 0.19, width + 0.08, 14), rimMat);
  hub.rotation.x = Math.PI / 2;
  spin.add(hub);
  const lugGeo = new THREE.CylinderGeometry(radius * 0.028, radius * 0.028, 0.036, 6);
  lugGeo.rotateX(Math.PI / 2);
  for (let l = 0; l < 5; l++) {
    const la = (l * Math.PI * 2) / 5;
    const lug = new THREE.Mesh(lugGeo, darkRimMat);
    lug.position.set(Math.cos(la) * radius * 0.135, Math.sin(la) * radius * 0.135, rimZ + sideSign * 0.01);
    spin.add(lug);
  }
  const centerCap = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.084, radius * 0.084, width + 0.095, 12), caliperMat);
  centerCap.rotation.x = Math.PI / 2;
  spin.add(centerCap);

  // Static vented/slotted brake rotor & sculpted multi-piston caliper
  const rotor = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.52, radius * 0.52, 0.044, 20), rotorMat);
  rotor.rotation.x = Math.PI / 2;
  rotor.position.z = sideSign * (width * 0.15);
  mount.add(rotor);
  const rotorHat = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.25, radius * 0.25, 0.075, 14), darkRimMat);
  rotorHat.rotation.x = Math.PI / 2;
  rotorHat.position.z = sideSign * (width * 0.16);
  mount.add(rotorHat);

  const caliper = new THREE.Mesh(
    new THREE.BoxGeometry(radius * 0.26, radius * 0.42, 0.105),
    caliperMat,
  );
  caliper.position.set(radius * 0.31, radius * 0.14, sideSign * (width * 0.22));
  caliper.rotation.z = -0.35;
  mount.add(caliper);

  return { mount, spin };
}

function createSculptedBodyGeometry(
  length: number,
  lowerH: number,
  width: number,
  style: 'sedan' | 'hatch' | 'coupe' | 'wedge' | 'maluch' | 'veyron',
): THREE.BufferGeometry {
  const halfL = length * 0.5;
  const s = new THREE.Shape();
  s.moveTo(-halfL + 0.05, 0.04);
  s.lineTo(halfL - 0.05, 0.04);

  if (style === 'veyron') {
    s.lineTo(halfL, lowerH * 0.46);
    s.lineTo(halfL * 0.85, lowerH * 0.82);
    s.lineTo(halfL * 0.3, lowerH * 1.02);
    s.lineTo(-halfL * 0.5, lowerH * 1.05);
    s.lineTo(-halfL * 0.96, lowerH * 0.96);
    s.lineTo(-halfL, lowerH * 0.4);
  } else if (style === 'coupe') {
    s.lineTo(halfL, lowerH * 0.52);
    s.lineTo(halfL * 0.82, lowerH * 0.88);
    s.lineTo(halfL * 0.25, lowerH * 1.02);
    s.lineTo(-halfL * 0.65, lowerH * 1.04);
    s.lineTo(-halfL * 0.98, lowerH * 0.95);
    s.lineTo(-halfL, lowerH * 0.45);
  } else if (style === 'hatch') {
    s.lineTo(halfL, lowerH * 0.58);
    s.lineTo(halfL * 0.82, lowerH * 0.94);
    s.lineTo(halfL * 0.28, lowerH * 1.04);
    s.lineTo(-halfL * 0.94, lowerH * 1.02);
    s.lineTo(-halfL, lowerH * 0.48);
  } else if (style === 'wedge') {
    s.lineTo(halfL, lowerH * 0.52);
    s.lineTo(halfL * 0.86, lowerH * 0.84);
    s.lineTo(halfL * 0.24, lowerH * 1.0);
    s.lineTo(-halfL * 0.92, lowerH * 1.06);
    s.lineTo(-halfL, lowerH * 0.52);
  } else if (style === 'maluch') {
    s.lineTo(halfL, lowerH * 0.64);
    s.lineTo(halfL * 0.82, lowerH * 0.98);
    s.lineTo(halfL * 0.35, lowerH * 1.06);
    s.lineTo(-halfL * 0.92, lowerH * 1.02);
    s.lineTo(-halfL, lowerH * 0.56);
  } else {
    // Sedan
    s.lineTo(halfL, lowerH * 0.56);
    s.lineTo(halfL * 0.86, lowerH * 0.9);
    s.lineTo(halfL * 0.28, lowerH * 1.02);
    s.lineTo(-halfL * 0.62, lowerH * 1.02);
    s.lineTo(-halfL * 0.96, lowerH * 0.94);
    s.lineTo(-halfL, lowerH * 0.48);
  }
  s.closePath();

  const depth = width * 0.94;
  const geo = new THREE.ExtrudeGeometry(s, {
    depth,
    bevelEnabled: true,
    bevelThickness: 0.04,
    bevelSize: 0.035,
    bevelSegments: 2,
  });
  geo.translate(0, 0, -depth * 0.5);
  return geo;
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
  const clearance = Math.max(0.11, wheelRadius * 0.44 - rideHeightDrop);
  bodyGroup.position.y = clearance;
  root.add(bodyGroup);

  // Grounded radial contact shadow disc with polygonOffset to prevent asphalt Z-fighting
  const shadowMat = new THREE.MeshBasicMaterial({
    map: shadowTexture,
    transparent: true,
    opacity: 0.6,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -5,
    polygonOffsetUnits: -5,
  });
  const shadowMesh = new THREE.Mesh(new THREE.PlaneGeometry(length * 1.24, width * 1.48), shadowMat);
  shadowMesh.rotation.x = -Math.PI / 2;
  shadowMesh.position.y = 0.06;
  root.add(shadowMesh);

  // Materials
  const paintColor = new THREE.Color(livery?.paintColor || tintOverride || def.primaryColor);
  const paintMat = fastMaterial
    ? new THREE.MeshStandardMaterial({
        color: paintColor,
        metalness: carId === 'fiat_126p' || carId === 'polonez' ? 0.28 : 0.72,
        roughness: carId === 'fiat_126p' ? 0.32 : 0.18,
      })
    : new THREE.MeshPhysicalMaterial({
        color: paintColor,
        metalness: carId === 'fiat_126p' || carId === 'polonez' ? 0.28 : 0.72,
        roughness: carId === 'fiat_126p' ? 0.3 : 0.16,
        clearcoat: 1.0,
        clearcoatRoughness: 0.08,
        envMapIntensity: 1.25,
      });
  const accentMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(def.accentColor),
    metalness: 0.72,
    roughness: 0.26,
  });
  const trimMat = new THREE.MeshStandardMaterial({
    color: 0x16181e,
    roughness: 0.82,
    metalness: 0.18,
  });
  const chromeMat = new THREE.MeshStandardMaterial({
    color: 0xdbe2ea,
    roughness: 0.16,
    metalness: 0.92,
  });
  const glassMat = new THREE.MeshStandardMaterial({
    color: 0x0f1724,
    roughness: 0.08,
    metalness: 0.9,
  });
  const headLightMat = new THREE.MeshStandardMaterial({
    color: carId === 'blysk_1000' ? 0xe0f2fe : 0xfefce8,
    emissive: carId === 'blysk_1000' ? 0x38bdf8 : 0xfef08a,
    emissiveIntensity: 1.5,
    roughness: 0.1,
  });
  const drlMat = new THREE.MeshStandardMaterial({
    color: 0xe0f2fe,
    emissive: carId === 'blysk_1000' ? 0x06b6d4 : 0xbae6fd,
    emissiveIntensity: 1.8,
    roughness: 0.1,
  });
  const brakeLightsMat = new THREE.MeshStandardMaterial({
    color: 0x991b1b,
    emissive: 0xdc2626,
    emissiveIntensity: 0.65,
    roughness: 0.2,
  });

  let mixerDrum: THREE.Group | undefined;
  const frontX = wheelBase * 0.5;
  const rearX = -wheelBase * 0.5;
  const isSixWheel = def.wheelCount === 6;

  if (carId === 'betoniarka_w16') {
    // 1. Heavy steel chassis rails + side fuel tanks
    const frame = new THREE.Mesh(new THREE.BoxGeometry(length * 0.96, 0.34, width * 0.74), trimMat);
    frame.position.set(0, 0.42, 0);
    frame.castShadow = true;
    bodyGroup.add(frame);

    const tankGeo = new THREE.CylinderGeometry(0.24, 0.24, 1.35, 10);
    tankGeo.rotateZ(Math.PI / 2);
    const tankL = new THREE.Mesh(tankGeo, chromeMat);
    tankL.position.set(0.2, 0.4, -width * 0.42);
    const tankR = tankL.clone();
    tankR.position.z = width * 0.42;
    bodyGroup.add(tankL, tankR);

    // 2. Sculpted Cab-over Truck Nose (+X front)
    const cab = new THREE.Mesh(new THREE.BoxGeometry(1.95, 1.98, width * 0.94), paintMat);
    cab.position.set(length * 0.34, 1.44, 0);
    cab.castShadow = true;
    bodyGroup.add(cab);
    cabinExteriorParts.push(cab);

    const cabRoof = new THREE.Mesh(new THREE.BoxGeometry(1.65, 0.18, width * 0.88), accentMat);
    cabRoof.position.set(length * 0.33, 2.48, 0);
    bodyGroup.add(cabRoof);
    cabinExteriorParts.push(cabRoof);

    // Cab grille slats + front heavy bumper
    const grille = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.65, width * 0.72), trimMat);
    grille.position.set(length * 0.34 + 0.98, 1.0, 0);
    bodyGroup.add(grille);

    const windshield = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.82, width * 0.84), glassMat);
    windshield.position.set(length * 0.34 + 0.96, 1.82, 0);
    bodyGroup.add(windshield);
    cabinExteriorParts.push(windshield);

    const bumper = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.48, width * 0.99), trimMat);
    bumper.position.set(length * 0.495, 0.48, 0);
    bodyGroup.add(bumper);

    // Side mirrors on brackets
    const mirGeo = new THREE.BoxGeometry(0.16, 0.34, 0.12);
    const mirL = new THREE.Mesh(mirGeo, trimMat);
    mirL.position.set(length * 0.46, 1.65, -width * 0.56);
    const mirR = mirL.clone();
    mirR.position.z = width * 0.56;
    bodyGroup.add(mirL, mirR);
    cabinExteriorParts.push(mirL, mirR);

    // 3. Giant Rotating Concrete Mixer Drum (Gruszka)
    mixerDrum = new THREE.Group();
    mixerDrum.position.set(-0.78, 1.6, 0);
    mixerDrum.rotation.z = 0.18;
    const drumFront = new THREE.CylinderGeometry(0.88, 1.12, 2.2, 16);
    drumFront.rotateZ(Math.PI / 2);
    const drumFrontMesh = new THREE.Mesh(drumFront, paintMat);
    drumFrontMesh.position.x = 0.65;
    drumFrontMesh.castShadow = true;
    mixerDrum.add(drumFrontMesh);

    const drumRear = new THREE.CylinderGeometry(1.12, 0.72, 1.55, 16);
    drumRear.rotateZ(Math.PI / 2);
    const drumRearMesh = new THREE.Mesh(drumRear, paintMat);
    drumRearMesh.position.x = -1.2;
    drumRearMesh.castShadow = true;
    mixerDrum.add(drumRearMesh);

    const stripeGeo = new THREE.TorusGeometry(1.12, 0.08, 8, 16);
    stripeGeo.rotateY(Math.PI / 2);
    const stripe1 = new THREE.Mesh(stripeGeo, accentMat);
    stripe1.position.x = -0.35;
    mixerDrum.add(stripe1);
    const stripe2 = new THREE.Mesh(stripeGeo, accentMat);
    stripe2.position.x = 0.45;
    mixerDrum.add(stripe2);
    bodyGroup.add(mixerDrum);

    // Rear concrete chute + hopper
    const chute = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.22, 0.55), trimMat);
    chute.position.set(-length * 0.48, 1.05, 0);
    chute.rotation.z = -0.35;
    bodyGroup.add(chute);

    // Twin tall W16 chrome exhaust stacks behind cab
    const stackGeo = new THREE.CylinderGeometry(0.09, 0.1, 1.95, 10);
    const stackL = new THREE.Mesh(stackGeo, chromeMat);
    stackL.position.set(length * 0.14, 1.92, -width * 0.42);
    const stackR = stackL.clone();
    stackR.position.z = width * 0.42;
    bodyGroup.add(stackL, stackR);
  } else if (carId === 'ursus_c330' || carId === 'ursus_c360') {
    // Classic Polish Farm Tractor: Narrow engine hood, radiator grille, vertical exhaust stack, huge rear fenders & open rollbar!
    const is360 = carId === 'ursus_c360';
    const chassisMat = new THREE.MeshStandardMaterial({ color: is360 ? 0x26292e : 0x3b424c, roughness: 0.72, metalness: 0.45 });

    // Lower cast-iron engine block & gearbox spine
    const engineSpine = new THREE.Mesh(new THREE.BoxGeometry(length * 0.76, 0.56, width * 0.44), chassisMat);
    engineSpine.position.set(0.08, 0.48, 0);
    engineSpine.castShadow = true;
    bodyGroup.add(engineSpine);

    // Classic narrow painted hood
    const hood = new THREE.Mesh(new THREE.BoxGeometry(length * 0.52, 0.56, width * 0.46), paintMat);
    hood.position.set(length * 0.22, 0.94, 0);
    hood.castShadow = true;
    bodyGroup.add(hood);

    // Radiator nose grille + side stripes
    const nose = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.48, width * 0.42), accentMat);
    nose.position.set(length * 0.485, 0.92, 0);
    const grilleBar = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.38, width * 0.3), trimMat);
    grilleBar.position.set(length * 0.495, 0.92, 0);
    bodyGroup.add(nose, grilleBar);

    // Vertical tractor exhaust pipe
    const exh = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.055, 0.98, 8), trimMat);
    exh.position.set(length * 0.28, 1.56, -width * 0.26);
    const exhTip = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.05, 0.14, 8), chromeMat);
    exhTip.position.set(length * 0.28, 2.04, -width * 0.26);
    exhTip.rotation.z = -0.35;
    bodyGroup.add(exh, exhTip);

    // Tall rear mudguard fenders over the massive rear wheels
    const fenderGeo = new THREE.BoxGeometry(wheelRadius * 2.25, 0.12, 0.36);
    for (const sz of [-1, 1]) {
      const fTop = new THREE.Mesh(fenderGeo, paintMat);
      fTop.position.set(rearX, 1.24, sz * (width * 0.44));
      fTop.castShadow = true;
      const fBack = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.56, 0.36), paintMat);
      fBack.position.set(rearX - wheelRadius * 1.05, 0.96, sz * (width * 0.44));
      bodyGroup.add(fTop, fBack);
    }

    // Open safety cab / rollbar (Ursus C-360 gets a partial roof!)
    const seat = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.38, 0.44), trimMat);
    seat.position.set(rearX + 0.08, 1.05, 0);
    const steerCol = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.05, 0.58, 6), trimMat);
    steerCol.position.set(-0.08, 1.24, 0);
    steerCol.rotation.z = 0.45;
    const steerWheel = new THREE.Mesh(new THREE.TorusGeometry(0.19, 0.025, 6, 12), trimMat);
    steerWheel.position.set(-0.22, 1.48, 0);
    steerWheel.rotation.y = Math.PI / 2;
    steerWheel.rotation.z = -0.45;
    bodyGroup.add(seat, steerCol, steerWheel);

    const postGeo = new THREE.CylinderGeometry(0.036, 0.036, 1.12, 6);
    for (const px of [rearX - 0.32, rearX + 0.42]) {
      for (const sz of [-1, 1]) {
        const post = new THREE.Mesh(postGeo, trimMat);
        post.position.set(px, 1.68, sz * (width * 0.38));
        bodyGroup.add(post);
        cabinExteriorParts.push(post);
      }
    }
    const roof = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.09, width * 0.84), is360 ? paintMat : accentMat);
    roof.position.set(rearX + 0.05, 2.24, 0);
    bodyGroup.add(roof);
    cabinExteriorParts.push(roof);

    // Classic rear 3-point hitch bars
    const hitch = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.14, 0.52), trimMat);
    hitch.position.set(-length * 0.5, 0.42, 0);
    bodyGroup.add(hitch);
  } else if (carId === 'barka_6x6') {
    // Mercedes-AMG G63 6x6: Boxy iconic G-Wagon cabin + flatbed pickup deck + bullbar + portal fenders!
    const bedFloorMat = new THREE.MeshStandardMaterial({ color: 0x6b4423, roughness: 0.78 });
    const frame = new THREE.Mesh(new THREE.BoxGeometry(length * 0.94, 0.24, width * 0.78), trimMat);
    frame.position.set(0, 0.18, 0);
    bodyGroup.add(frame);

    // Lower body + long hood
    const lowerBody = new THREE.Mesh(new THREE.BoxGeometry(length * 0.94, 0.68, width * 0.9), paintMat);
    lowerBody.position.set(0, 0.62, 0);
    lowerBody.castShadow = true;
    lowerBody.receiveShadow = true;
    bodyGroup.add(lowerBody);

    // Boxy G-Class greenhouse cabin
    const cab = new THREE.Mesh(new THREE.BoxGeometry(length * 0.38, 0.78, width * 0.86), paintMat);
    cab.position.set(0.32, 1.32, 0);
    cab.castShadow = true;
    const cabGlass = new THREE.Mesh(new THREE.BoxGeometry(length * 0.39, 0.46, width * 0.88), glassMat);
    cabGlass.position.set(0.32, 1.35, 0);
    const roof = new THREE.Mesh(new THREE.BoxGeometry(length * 0.4, 0.1, width * 0.88), accentMat);
    roof.position.set(0.32, 1.72, 0);
    bodyGroup.add(cab, cabGlass, roof);
    cabinExteriorParts.push(cab, cabGlass, roof);

    // Rear pickup bed + teak deck + rollbar cage
    const bed = new THREE.Mesh(new THREE.BoxGeometry(length * 0.36, 0.08, width * 0.8), bedFloorMat);
    bed.position.set(-length * 0.27, 0.97, 0);
    const rollBarGeo = new THREE.CylinderGeometry(0.045, 0.045, 0.72, 8);
    for (const sz of [-1, 1]) {
      const rb = new THREE.Mesh(rollBarGeo, chromeMat);
      rb.position.set(-length * 0.16, 1.3, sz * (width * 0.36));
      const diag = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.95, 8), chromeMat);
      diag.position.set(-length * 0.28, 1.28, sz * (width * 0.36));
      diag.rotation.z = 0.85;
      bodyGroup.add(rb, diag);
    }
    bodyGroup.add(bed);

    // Carbon/matte wide portal fender flares over all 6 wheels
    const flareGeo = new THREE.BoxGeometry(wheelRadius * 2.15, 0.16, width * 1.04);
    for (const ax of [frontX, 0, rearX]) {
      const flare = new THREE.Mesh(flareGeo, trimMat);
      flare.position.set(ax, 0.42, 0);
      bodyGroup.add(flare);
    }

    // Front Panamericana chrome grille + bullbar + hood scoop
    const grille = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.42, width * 0.56), trimMat);
    grille.position.set(length * 0.475, 0.62, 0);
    const bullBar = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.32, width * 0.72), chromeMat);
    bullBar.position.set(length * 0.52, 0.42, 0);
    const hoodBulge = new THREE.Mesh(new THREE.BoxGeometry(length * 0.24, 0.09, width * 0.52), accentMat);
    hoodBulge.position.set(length * 0.31, 0.99, 0);
    bodyGroup.add(grille, bullBar, hoodBulge);
  } else {
    const isHatch =
      carId === 'opel_astra_h' ||
      carId === 'golf_5_gti' ||
      carId === 'skoda_fabia_htp' ||
      carId === 'suzuki_swift' ||
      carId === 'kret_13' ||
      carId === 'peugeot_206' ||
      carId === 'audi_a3_8p' ||
      carId === 'buda_20' ||
      carId === 'hyundai_i30n' ||
      carId === 'dacia_duster' ||
      carId === 'wisla_coupe' ||
      carId === 'wilk_rs';
    const isCoupe =
      carId === 'toyota_gt86' ||
      carId === 'toyota_supra_mk4' ||
      carId === 'audi_tt' ||
      carId === 'sokol_gt' ||
      carId === 'polestar_1' ||
      carId === 'aston_martin_vanquish';
    const isVeyron =
      carId === 'bugatti_veyron' ||
      carId === 'chevrolet_corvette' ||
      carId === 'porsche_911_gt3rs' ||
      carId === 'ferrari_sf90' ||
      carId === 'husar_x' ||
      carId === 'blysk_1000';
    const isWedge = carId === 'polonez' || carId === 'gierkowoz';
    const isMaluch = carId === 'fiat_126p';

    const bodyStyle: 'sedan' | 'hatch' | 'coupe' | 'wedge' | 'maluch' | 'veyron' = isVeyron
      ? 'veyron'
      : isCoupe
        ? 'coupe'
        : isHatch
          ? 'hatch'
          : isWedge
            ? 'wedge'
            : isMaluch
              ? 'maluch'
              : 'sedan';

    const lowerH = height * (isCoupe || isVeyron ? 0.48 : 0.44);

    // 1. Sculpted extruded lower chassis
    const lowerGeo = createSculptedBodyGeometry(length, lowerH, width, bodyStyle);
    const lowerBody = new THREE.Mesh(lowerGeo, paintMat);
    lowerBody.castShadow = true;
    lowerBody.receiveShadow = true;
    bodyGroup.add(lowerBody);

    // 2. Side skirts + Front Splitter + Rear Diffuser (offset past bevels to eliminate clipping)
    const skirtGeo = new THREE.BoxGeometry(wheelBase - wheelRadius * 1.9, 0.085, width * 1.03);
    const skirts = new THREE.Mesh(skirtGeo, trimMat);
    skirts.position.set(0, 0.045, 0);
    bodyGroup.add(skirts);

    const fSplitter = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.058, width * 1.02), trimMat);
    fSplitter.position.set(length * 0.465, 0.032, 0);
    bodyGroup.add(fSplitter);

    // Subtle amber/accent splitter lip line on sporty & super cars
    if (isCoupe || isVeyron || carId === 'bmw_e39' || carId === 'golf_5_gti') {
      const lipAccent = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.026, width * 1.045), accentMat);
      lipAccent.position.set(length * 0.5 + 0.145, 0.032, 0);
      bodyGroup.add(lipAccent);
    }

    // Rear diffuser with aerodynamic strakes
    const rDiffuser = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.14, width * 0.96), trimMat);
    rDiffuser.position.set(-length * 0.48, 0.08, 0);
    bodyGroup.add(rDiffuser);
    for (const fz of [-0.34, -0.11, 0.11, 0.34]) {
      const fin = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.13, 0.03), trimMat);
      fin.position.set(-length * 0.525, 0.075, width * fz);
      bodyGroup.add(fin);
    }

    // Recessed front air dam + exposed intercooler metallic fins
    const lowerIntake = new THREE.Mesh(new THREE.BoxGeometry(0.06, lowerH * 0.28, width * 0.58), trimMat);
    lowerIntake.position.set(length * 0.535, lowerH * 0.28, 0);
    bodyGroup.add(lowerIntake);
    for (let fin = -1; fin <= 1; fin++) {
      const slat = new THREE.Mesh(new THREE.BoxGeometry(0.072, 0.014, width * 0.52), chromeMat);
      slat.position.set(length * 0.54, lowerH * 0.28 + fin * 0.048, 0);
      bodyGroup.add(slat);
    }

    // Sculpted hood power dome + subtle crease ridges + side aerodynamic vents
    if (!isMaluch) {
      const dome = new THREE.Mesh(new THREE.BoxGeometry(length * 0.26, 0.042, width * 0.48), paintMat);
      dome.position.set(length * 0.26, lowerH + 0.056, 0);
      dome.rotation.z = -0.055;
      bodyGroup.add(dome);
    }
    if (isCoupe || isVeyron) {
      for (const sideZ of [-1, 1]) {
        const vent = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.11, 0.036), trimMat);
        vent.position.set(frontX - wheelRadius * 1.15, lowerH * 0.62, sideZ * (width * 0.505));
        const blade = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.03, 0.06), accentMat);
        blade.position.set(-0.08, 0.07, sideZ * (width * 0.53));
        bodyGroup.add(vent, blade);
      }
    }

    // Wheel arch flares (4 sculpted fenders framing wheels) + matte inner wheel-well liners
    const archGeo = new THREE.BoxGeometry(wheelRadius * 2.15, 0.105, width * 1.05);
    const archFront = new THREE.Mesh(archGeo, paintMat);
    archFront.position.set(frontX, lowerH * 0.56, 0);
    const archRear = new THREE.Mesh(archGeo, paintMat);
    archRear.position.set(rearX, lowerH * 0.56, 0);
    const linerGeo = new THREE.CylinderGeometry(wheelRadius * 0.94, wheelRadius * 0.94, width * 0.88, 12);
    linerGeo.rotateX(Math.PI / 2);
    const linerFront = new THREE.Mesh(linerGeo, trimMat);
    linerFront.position.set(frontX, wheelRadius * 0.58, 0);
    const linerRear = new THREE.Mesh(linerGeo, trimMat);
    linerRear.position.set(rearX, wheelRadius * 0.58, 0);
    bodyGroup.add(archFront, archRear, linerFront, linerRear);

    // 3. Sculpted Greenhouse / Cabin (hidden in 1st-person cockpit view!)
    const cabLen = isHatch
      ? length * 0.62
      : isVeyron
        ? length * 0.44
        : isCoupe
          ? length * 0.46
          : isWedge
            ? length * 0.56
            : length * 0.52;
    const cabX = isHatch ? -length * 0.12 : isCoupe ? -length * 0.08 : isVeyron ? -length * 0.02 : -length * 0.06;
    const cabH = height * (isCoupe || isVeyron ? 0.36 : 0.42);

    const profileShape = new THREE.Shape();
    profileShape.moveTo(-cabLen * 0.5, 0);
    profileShape.lineTo(cabLen * 0.5, 0);
    profileShape.lineTo(cabLen * (isVeyron ? 0.18 : 0.24), cabH);
    profileShape.lineTo(isHatch ? -cabLen * 0.38 : -cabLen * 0.28, cabH);
    profileShape.closePath();

    const cabGeo = new THREE.ExtrudeGeometry(profileShape, {
      depth: width * 0.84,
      bevelEnabled: true,
      bevelThickness: 0.04,
      bevelSize: 0.035,
      bevelSegments: 2,
    });
    cabGeo.translate(0, 0, -(width * 0.84) / 2);
    const cabin = new THREE.Mesh(cabGeo, glassMat);
    cabin.position.set(cabX, lowerH + 0.03, 0);
    cabin.castShadow = true;
    bodyGroup.add(cabin);
    cabinExteriorParts.push(cabin);

    // B-pillar window dividers + hood shutline + flush door handles
    const bPillarGeo = new THREE.BoxGeometry(0.09, cabH * 0.86, width * 0.88);
    const bPillar = new THREE.Mesh(bPillarGeo, trimMat);
    bPillar.position.set(cabX - cabLen * 0.03, lowerH + cabH * 0.46, 0);
    bodyGroup.add(bPillar);
    cabinExteriorParts.push(bPillar);

    const handleMat = carId === 'fiat_126p' || carId === 'polonez' || carId === 'audi_a8' ? chromeMat : paintMat;
    const handleGeo = new THREE.BoxGeometry(0.18, 0.038, 0.035);
    for (const sideZ of [-1, 1]) {
      const hFront = new THREE.Mesh(handleGeo, handleMat);
      hFront.position.set(0.08, lowerH * 0.78, sideZ * (width * 0.485));
      bodyGroup.add(hFront);
      if (!isCoupe && !isVeyron && !isMaluch) {
        const hRear = new THREE.Mesh(handleGeo, handleMat);
        hRear.position.set(-0.55, lowerH * 0.78, sideZ * (width * 0.485));
        bodyGroup.add(hRear);
      }
    }

    // Painted roof panel (blacked floating roof on Suzuki Swift / dark spine on Veyron!)
    const roofLen = isHatch ? cabLen * 0.62 : cabLen * 0.5;
    const roofMatToUse = carId === 'suzuki_swift' || isVeyron ? accentMat : paintMat;
    const roof = new THREE.Mesh(new THREE.BoxGeometry(roofLen, 0.065, width * 0.82), roofMatToUse);
    roof.position.set(cabX - (isHatch ? 0.08 : 0.02), lowerH + cabH + 0.04, 0);
    bodyGroup.add(roof);
    cabinExteriorParts.push(roof);

    // Interior racing seat headrests + dashboard cowl + steering wheel silhouette (hidden in 1st person)
    const seatGeo = new THREE.BoxGeometry(0.16, 0.28, 0.26);
    const seatL = new THREE.Mesh(seatGeo, trimMat);
    seatL.position.set(cabX - 0.08, lowerH + 0.22, -width * 0.2);
    const seatR = seatL.clone();
    seatR.position.z = width * 0.2;
    const dash = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.18, width * 0.72), trimMat);
    dash.position.set(cabX + cabLen * 0.28, lowerH + 0.14, 0);
    const steerWheel = new THREE.Mesh(new THREE.TorusGeometry(0.085, 0.016, 6, 12), chromeMat);
    steerWheel.rotation.y = Math.PI / 2;
    steerWheel.rotation.z = -0.35;
    steerWheel.position.set(cabX + cabLen * 0.16, lowerH + 0.21, -width * 0.2);
    // Windshield resting wiper arms
    const wiperGeo = new THREE.BoxGeometry(0.04, 0.02, 0.34);
    const wiperL = new THREE.Mesh(wiperGeo, trimMat);
    wiperL.position.set(cabX + cabLen * 0.44, lowerH + 0.075, -0.2);
    wiperL.rotation.y = 0.22;
    const wiperR = wiperL.clone();
    wiperR.position.z = 0.18;
    // Recessed fuel filler cap ring on right rear quarter
    const fuelCap = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.068, 0.025, 12), chromeMat);
    fuelCap.rotation.x = Math.PI / 2;
    fuelCap.position.set(rearX - 0.1, lowerH * 0.82, width * 0.502);
    bodyGroup.add(seatL, seatR, dash, steerWheel, wiperL, wiperR, fuelCap);
    cabinExteriorParts.push(seatL, seatR, dash, steerWheel, wiperL, wiperR);

    // Side mirrors with mounting stalks
    const stalkGeo = new THREE.BoxGeometry(0.07, 0.04, 0.12);
    const mirrorGeo = new THREE.BoxGeometry(0.15, 0.09, 0.19);
    const stalkL = new THREE.Mesh(stalkGeo, trimMat);
    stalkL.position.set(cabX + cabLen * 0.3, lowerH + 0.09, -width * 0.49);
    const stalkR = stalkL.clone();
    stalkR.position.z = width * 0.49;
    const mirL = new THREE.Mesh(mirrorGeo, carId === 'suzuki_swift' ? accentMat : paintMat);
    mirL.position.set(cabX + cabLen * 0.3, lowerH + 0.11, -width * 0.57);
    const mirR = mirL.clone();
    mirR.position.z = width * 0.57;
    bodyGroup.add(stalkL, stalkR, mirL, mirR);
    cabinExteriorParts.push(stalkL, stalkR, mirL, mirR);

    // Center racing stripe accent on iconic sport/hyper/boss models
    if (isVeyron || carId === 'gierkowoz' || carId === 'toyota_gt86' || carId === 'sokol_gt') {
      const hoodStripe = new THREE.Mesh(new THREE.BoxGeometry(length * 0.34, 0.018, width * 0.18), accentMat);
      hoodStripe.position.set(length * 0.27, lowerH + 0.068, 0);
      hoodStripe.rotation.z = -0.05;
      bodyGroup.add(hoodStripe);
    }

    // Subtle roof-top shark fin antenna on modern sedans/coupes/hypercars
    if (!isMaluch && carId !== 'polonez' && carId !== 'buda_20') {
      const ant = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.08, 0.032), trimMat);
      ant.position.set(cabX - roofLen * 0.38, lowerH + cabH + 0.1, 0);
      bodyGroup.add(ant);
      cabinExteriorParts.push(ant);
    }

    // Dual chrome exhaust tips (except Maluch/Fabia single tip)
    const pipeGeo = new THREE.CylinderGeometry(0.045, 0.05, 0.18, 8);
    pipeGeo.rotateZ(Math.PI / 2);
    const exL = new THREE.Mesh(pipeGeo, chromeMat);
    exL.position.set(-length * 0.5 - 0.02, 0.1, -width * 0.25);
    bodyGroup.add(exL);
    if (!isMaluch && carId !== 'skoda_fabia_htp') {
      const exR = exL.clone();
      exR.position.z = width * 0.25;
      bodyGroup.add(exR);
    }

    // 4. Iconic Per-Car Hero Details
    if (carId === 'bmw_e39') {
      // Twin kidney grilles + trunk M-lip
      const kL = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.17, 0.22), chromeMat);
      kL.position.set(length * 0.5 + 0.01, lowerH * 0.7, -0.15);
      const kR = kL.clone();
      kR.position.z = 0.15;
      bodyGroup.add(kL, kR);

      const lip = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.055, width * 0.88), accentMat);
      lip.position.set(-length * 0.47, lowerH + 0.06, 0);
      bodyGroup.add(lip);
    } else if (carId === 'golf_5_gti') {
      // Honeycomb grille + signature red GTI U-stripe + roof wing
      const grille = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.24, width * 0.6), trimMat);
      grille.position.set(length * 0.5, lowerH * 0.58, 0);
      const gtiStrip = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.055, width * 0.62), accentMat);
      gtiStrip.position.set(length * 0.5 + 0.01, lowerH * 0.72, 0);
      const wing = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.06, width * 0.84), paintMat);
      wing.position.set(-length * 0.46, lowerH + cabH + 0.05, 0);
      bodyGroup.add(grille, gtiStrip, wing);
    } else if (carId === 'audi_a8') {
      const grille = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.36, width * 0.46), chromeMat);
      grille.position.set(length * 0.5 + 0.01, lowerH * 0.54, 0);
      const rearBar = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.05, width * 0.76), chromeMat);
      rearBar.position.set(-length * 0.5 - 0.01, lowerH * 0.72, 0);
      bodyGroup.add(grille, rearBar);
    } else if (carId === 'skoda_fabia_htp') {
      // Chrome winged grille surround + black roof rails
      const grille = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.22, width * 0.46), chromeMat);
      grille.position.set(length * 0.5 + 0.01, lowerH * 0.66, 0);
      const railL = new THREE.Mesh(new THREE.BoxGeometry(roofLen * 0.88, 0.04, 0.04), trimMat);
      railL.position.set(cabX - 0.08, lowerH + cabH + 0.08, -width * 0.34);
      const railR = railL.clone();
      railR.position.z = width * 0.34;
      bodyGroup.add(grille, railL, railR);
      cabinExteriorParts.push(railL, railR);
    } else if (carId === 'suzuki_swift') {
      // Wide sport honeycomb grille + rally hatch spoiler
      const grille = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.28, width * 0.64), trimMat);
      grille.position.set(length * 0.5 + 0.01, lowerH * 0.5, 0);
      const wing = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.06, width * 0.86), accentMat);
      wing.position.set(-length * 0.46, lowerH + cabH + 0.07, 0);
      bodyGroup.add(grille, wing);
    } else if (carId === 'toyota_gt86') {
      // Aggressive front intake + vented fender trim + pedestal GT wing
      const intake = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.22, width * 0.68), trimMat);
      intake.position.set(length * 0.5 + 0.01, lowerH * 0.38, 0);
      const wingDeck = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.05, width * 0.96), accentMat);
      wingDeck.position.set(-length * 0.45, lowerH + 0.26, 0);
      const pylonL = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.22, 0.05), trimMat);
      pylonL.position.set(-length * 0.45, lowerH + 0.14, -width * 0.28);
      const pylonR = pylonL.clone();
      pylonR.position.z = width * 0.28;
      bodyGroup.add(intake, wingDeck, pylonL, pylonR);
    } else if (carId === 'toyota_supra_mk4') {
      // Iconic arched MK4 hoop wing + huge front intercooler + hood vent
      const fmic = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.22, width * 0.58), chromeMat);
      fmic.position.set(length * 0.5 + 0.01, lowerH * 0.36, 0);
      const hoodVent = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.04, 0.46), trimMat);
      hoodVent.position.set(length * 0.22, lowerH + 0.03, 0);
      const wingArch = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.06, width * 0.94), paintMat);
      wingArch.position.set(-length * 0.44, lowerH + 0.34, 0);
      const legL = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.32, 0.07), paintMat);
      legL.position.set(-length * 0.44, lowerH + 0.18, -width * 0.4);
      const legR = legL.clone();
      legR.position.z = width * 0.4;
      bodyGroup.add(fmic, hoodVent, wingArch, legL, legR);
    } else if (carId === 'bugatti_veyron') {
      // Two-tone obsidian spine + chrome horseshoe grille + twin roof air scoops + active rear wing!
      const spine = new THREE.Mesh(new THREE.BoxGeometry(length * 0.88, 0.05, width * 0.52), accentMat);
      spine.position.set(0.04, lowerH + 0.02, 0);
      const horseshoe = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.032, 6, 12), chromeMat);
      horseshoe.rotation.y = Math.PI / 2;
      horseshoe.position.set(length * 0.5 + 0.02, lowerH * 0.52, 0);
      const scoopGeo = new THREE.CylinderGeometry(0.09, 0.11, 0.45, 8);
      scoopGeo.rotateZ(Math.PI / 2);
      const scoopL = new THREE.Mesh(scoopGeo, chromeMat);
      scoopL.position.set(cabX - cabLen * 0.32, lowerH + cabH + 0.06, -0.22);
      const scoopR = scoopL.clone();
      scoopR.position.z = 0.22;
      const activeWing = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.045, width * 0.88), accentMat);
      activeWing.position.set(-length * 0.45, lowerH + 0.14, 0);
      activeWing.rotation.z = 0.12;
      bodyGroup.add(spine, horseshoe, scoopL, scoopR, activeWing);
      cabinExteriorParts.push(scoopL, scoopR);
    } else if (carId === 'passat_b5') {
      const grille = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.22, width * 0.5), chromeMat);
      grille.position.set(length * 0.5 + 0.01, lowerH * 0.68, 0);
      const rubL = new THREE.Mesh(new THREE.BoxGeometry(length * 0.72, 0.05, 0.04), trimMat);
      rubL.position.set(0, lowerH * 0.45, -width * 0.49);
      const rubR = rubL.clone();
      rubR.position.z = width * 0.49;
      bodyGroup.add(grille, rubL, rubR);
    } else if (carId === 'opel_astra_h') {
      const vBar = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.06, width * 0.52), chromeMat);
      vBar.position.set(length * 0.5 + 0.01, lowerH * 0.7, 0);
      const hatchLip = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.05, width * 0.8), paintMat);
      hatchLip.position.set(-length * 0.47, lowerH + cabH + 0.04, 0);
      bodyGroup.add(vBar, hatchLip);
    } else if (carId === 'polonez') {
      const bumperBar = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.14, width * 1.02), trimMat);
      bumperBar.position.set(length * 0.5, lowerH * 0.35, 0);
      const rearLouvers = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.05, width * 0.74), trimMat);
      rearLouvers.position.set(-length * 0.36, lowerH + 0.14, 0);
      rearLouvers.rotation.z = -0.3;
      bodyGroup.add(bumperBar, rearLouvers);
    } else if (carId === 'gierkowoz') {
      const hoodScoop = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.25, 0.65), accentMat);
      hoodScoop.position.set(length * 0.2, lowerH + 0.16, 0);
      const wing = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.07, width * 1.06), accentMat);
      wing.position.set(-length * 0.46, lowerH + 0.4, 0);
      const wingEndL = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.28, 0.04), trimMat);
      wingEndL.position.set(-length * 0.46, lowerH + 0.32, -width * 0.53);
      const wingEndR = wingEndL.clone();
      wingEndR.position.z = width * 0.53;
      bodyGroup.add(hoodScoop, wing, wingEndL, wingEndR);
    } else if (carId === 'fiat_126p') {
      const louver = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.24, width * 0.65), trimMat);
      louver.position.set(-length * 0.5 - 0.01, lowerH * 0.62, 0);
      const fBumper = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.1, width * 1.01), chromeMat);
      fBumper.position.set(length * 0.5 + 0.01, lowerH * 0.28, 0);
      bodyGroup.add(louver, fBumper);
    } else if (carId === 'kret_13' || carId === 'buda_20') {
      const bar = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.12, width * 0.98), trimMat);
      bar.position.set(length * 0.5 + 0.01, lowerH * 0.34, 0);
      const lip = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.06, width * 0.85), accentMat);
      lip.position.set(-length * 0.47, lowerH + 0.06, 0);
      bodyGroup.add(bar, lip);
    } else if (carId === 'sokol_gt' || carId === 'hyundai_i30n' || carId === 'audi_tt' || carId === 'polestar_1') {
      const scoop = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.08, 0.48), accentMat);
      scoop.position.set(length * 0.18, lowerH + 0.04, 0);
      const wing = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.055, width * 0.92), accentMat);
      wing.position.set(-length * 0.46, lowerH + (carId === 'hyundai_i30n' ? cabH + 0.06 : 0.24), 0);
      bodyGroup.add(scoop, wing);
    } else if (carId === 'porsche_911_gt3rs') {
      // Iconic giant swan-neck GT3 RS DRS wing + front fender louvers
      const wingDeck = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.06, width * 1.12), accentMat);
      wingDeck.position.set(-length * 0.44, lowerH + cabH + 0.16, 0);
      for (const sz of [-1, 1]) {
        const pylon = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.56, 0.05), trimMat);
        pylon.position.set(-length * 0.41, lowerH + cabH * 0.72, sz * width * 0.24);
        const endPlate = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.28, 0.04), paintMat);
        endPlate.position.set(-length * 0.44, lowerH + cabH + 0.14, sz * width * 0.56);
        bodyGroup.add(pylon, endPlate);
      }
      bodyGroup.add(wingDeck);
    } else if (carId === 'husar_x') {
      // Koenigsegg Jesko Absolut twin low-drag rear shark fins!
      for (const sz of [-1, 1]) {
        const fin = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.28, 0.04), accentMat);
        fin.position.set(-length * 0.28, lowerH + cabH * 0.65, sz * width * 0.34);
        fin.rotation.z = -0.14;
        bodyGroup.add(fin);
      }
      const splitter = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.045, width * 1.05), accentMat);
      splitter.position.set(length * 0.5 + 0.05, lowerH * 0.18, 0);
      bodyGroup.add(splitter);
    } else if (
      carId === 'wilk_rs' ||
      carId === 'zmija_track' ||
      carId === 'blysk_1000' ||
      carId === 'chevrolet_corvette' ||
      carId === 'ferrari_sf90' ||
      carId === 'aston_martin_vanquish'
    ) {
      const wingDeck = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.05, width * 0.98), accentMat);
      wingDeck.position.set(-length * 0.46, lowerH + (carId === 'zmija_track' ? 0.12 : 0.2), 0);
      const grille = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.26, width * 0.66), carId === 'zmija_track' ? chromeMat : trimMat);
      grille.position.set(length * 0.5 + 0.01, lowerH * 0.44, 0);
      bodyGroup.add(wingDeck, grille);
    } else if (carId === 'dacia_duster' || carId === 'wisla_coupe') {
      // SUV roof rails + rugged cladding
      for (const sz of [-1, 1]) {
        const rail = new THREE.Mesh(new THREE.BoxGeometry(roofLen * 0.9, 0.06, 0.05), chromeMat);
        rail.position.set(cabX - 0.06, lowerH + cabH + 0.09, sz * width * 0.35);
        bodyGroup.add(rail);
        cabinExteriorParts.push(rail);
      }
    }
  }

  // Dual-housing Headlights + DRL accents (+X front) & Taillight clusters (-X rear)
  // Offset past ±(length * 0.5 + 0.04) so lights & plates sit cleanly outside ExtrudeGeometry bevels!
  const fFace = carId === 'betoniarka_w16' ? length * 0.34 + 1.0 : carId === 'barka_6x6' ? length * 0.45 : length * 0.5 + 0.045;
  const rFace = carId === 'barka_6x6' ? -length * 0.535 : -length * 0.5 - 0.045;
  const bezelGeo = new THREE.BoxGeometry(0.055, 0.145, 0.32);
  const hlGeo = new THREE.BoxGeometry(0.068, 0.105, 0.26);
  const amberIndicatorMat = new THREE.MeshStandardMaterial({
    color: 0xd97706,
    emissive: 0xf59e0b,
    emissiveIntensity: 0.78,
    roughness: 0.2,
  });
  for (const sideZ of [-1, 1]) {
    const bezel = new THREE.Mesh(bezelGeo, trimMat);
    bezel.position.set(fFace - 0.015, height * 0.35, sideZ * width * 0.33);
    const hl = new THREE.Mesh(hlGeo, headLightMat);
    hl.position.set(fFace, height * 0.35, sideZ * width * 0.32);
    // Dual circular projector lens optics inside smoked bezel
    const projGeo = new THREE.CylinderGeometry(0.036, 0.036, 0.078, 10);
    projGeo.rotateZ(Math.PI / 2);
    const projInner = new THREE.Mesh(projGeo, drlMat);
    projInner.position.set(fFace + 0.012, height * 0.35, sideZ * width * 0.27);
    const projOuter = new THREE.Mesh(projGeo, headLightMat);
    projOuter.position.set(fFace + 0.012, height * 0.35, sideZ * width * 0.36);
    const amber = new THREE.Mesh(new THREE.BoxGeometry(0.068, 0.105, 0.058), amberIndicatorMat);
    amber.position.set(fFace - 0.004, height * 0.35, sideZ * width * 0.44);
    bodyGroup.add(bezel, hl, projInner, projOuter, amber);
  }

  const drlGeo = new THREE.BoxGeometry(0.068, 0.036, 0.28);
  const drlL = new THREE.Mesh(drlGeo, drlMat);
  drlL.position.set(fFace + 0.002, height * 0.265, -width * 0.33);
  const drlR = drlL.clone();
  drlR.position.z = width * 0.33;
  bodyGroup.add(drlL, drlR);

  const tlHousingGeo = new THREE.BoxGeometry(0.055, 0.145, 0.38);
  const tlGeo = new THREE.BoxGeometry(0.068, 0.11, 0.34);
  for (const sideZ of [-1, 1]) {
    const tlBox = new THREE.Mesh(tlHousingGeo, trimMat);
    tlBox.position.set(rFace + 0.015, height * 0.37, sideZ * width * 0.32);
    const tl = new THREE.Mesh(tlGeo, brakeLightsMat);
    tl.position.set(rFace, height * 0.37, sideZ * width * 0.32);
    bodyGroup.add(tlBox, tl);
  }

  // Signature connected rear LED light-bar on modern performance cars
  if (
    carId === 'bugatti_veyron' ||
    carId === 'wilk_rs' ||
    carId === 'zmija_track' ||
    carId === 'husar_x' ||
    carId === 'blysk_1000' ||
    carId === 'sokol_gt'
  ) {
    const lightBar = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.038, width * 0.72), brakeLightsMat);
    lightBar.position.set(rFace - 0.005, height * 0.37, 0);
    bodyGroup.add(lightBar);
  }
  // Center High-Mounted Stop Lamp (CHMSL) third brake light
  const chmsl = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.036, width * 0.28), brakeLightsMat);
  chmsl.position.set(carId === 'betoniarka_w16' ? length * 0.34 - 0.98 : -length * 0.26, height * 0.85, 0);
  bodyGroup.add(chmsl);

  // Front & Rear Polish license plate plaques + EU blue strip (cleanly outside bevel)
  const plateMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.4 });
  const euBlueMat = new THREE.MeshStandardMaterial({ color: 0x1d4ed8, roughness: 0.4 });
  const plateY = carId === 'betoniarka_w16' ? 0.42 : height * 0.24;
  const plate = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.11, 0.44), plateMat);
  plate.position.set(rFace - 0.008, plateY, 0);
  const plateStrip = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.11, 0.06), euBlueMat);
  plateStrip.position.set(rFace - 0.012, plateY, -0.19);
  const frontPlate = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.095, 0.42), plateMat);
  frontPlate.position.set(fFace + 0.006, plateY * 0.85, 0);
  bodyGroup.add(plate, plateStrip, frontPlate);

  // Nitro flame cones at rear exhaust
  const flameMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.9 });
  const flameGeo = new THREE.ConeGeometry(0.11, 0.72, 8);
  flameGeo.rotateZ(Math.PI / 2);
  const flameL = new THREE.Mesh(flameGeo, flameMat);
  flameL.position.set(-length * 0.5 - 0.38, 0.14, -width * 0.25);
  flameL.visible = false;
  const flameR = flameL.clone();
  flameR.position.z = width * 0.25;
  bodyGroup.add(flameL, flameR);

  // Exhaust backfire pop cones (amber/orange pops on high-RPM lifts & turbo shifts)
  const backfireMat = new THREE.MeshBasicMaterial({ color: 0xf97316, transparent: true, opacity: 0.92 });
  const backfireGeo = new THREE.ConeGeometry(0.085, 0.44, 7);
  if (carId === 'betoniarka_w16') {
    backfireGeo.rotateX(Math.PI);
  } else {
    backfireGeo.rotateZ(Math.PI / 2);
  }
  const backfireFlames: THREE.Mesh[] = [];
  if (carId === 'betoniarka_w16') {
    const bfL = new THREE.Mesh(backfireGeo, backfireMat);
    bfL.position.set(length * 0.14, 3.05, -width * 0.42);
    bfL.visible = false;
    const bfR = bfL.clone();
    bfR.position.z = width * 0.42;
    bodyGroup.add(bfL, bfR);
    backfireFlames.push(bfL, bfR);
  } else {
    const bfL = new THREE.Mesh(backfireGeo, backfireMat);
    bfL.position.set(-length * 0.5 - 0.24, 0.11, -width * 0.25);
    bfL.visible = false;
    bodyGroup.add(bfL);
    backfireFlames.push(bfL);
    if (carId !== 'fiat_126p' && carId !== 'skoda_fabia_htp') {
      const bfR = bfL.clone();
      bfR.position.z = width * 0.25;
      bodyGroup.add(bfR);
      backfireFlames.push(bfR);
    }
  }

  // Custom Decal Liveries (racing stripes, side bands, number circle, chevron, hazard)
  const decalStyle = livery?.decalStyle ?? 'none';
  if (decalStyle !== 'none' && carId !== 'betoniarka_w16' && carId !== 'ursus_c330' && carId !== 'ursus_c360') {
    const decalMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(livery?.decalColor || '#f8fafc'),
      metalness: 0.35,
      roughness: 0.32,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    const bodyTopY = height * 0.44;
    const roofY = height * 0.87;
    if (decalStyle === 'racing_stripes') {
      for (const zOff of [-width * 0.12, width * 0.12]) {
        const hoodStripe = new THREE.Mesh(new THREE.BoxGeometry(length * 0.94, 0.02, width * 0.095), decalMat);
        hoodStripe.position.set(0, bodyTopY + 0.015, zOff);
        bodyGroup.add(hoodStripe);
        const roofStripe = new THREE.Mesh(new THREE.BoxGeometry(length * 0.44, 0.02, width * 0.095), decalMat);
        roofStripe.position.set(-length * 0.06, roofY, zOff);
        bodyGroup.add(roofStripe);
      }
    } else if (decalStyle === 'side_band') {
      for (const side of [-1, 1]) {
        const band = new THREE.Mesh(new THREE.BoxGeometry(length * 0.72, height * 0.11, 0.025), decalMat);
        band.position.set(0, height * 0.24, side * (width * 0.505));
        bodyGroup.add(band);
      }
    } else if (decalStyle === 'number_circle') {
      const discGeo = new THREE.CylinderGeometry(height * 0.19, height * 0.19, 0.025, 18);
      discGeo.rotateX(Math.PI / 2);
      for (const side of [-1, 1]) {
        const disc = new THREE.Mesh(discGeo, decalMat);
        disc.position.set(length * 0.02, height * 0.27, side * (width * 0.508));
        bodyGroup.add(disc);
      }
      const hoodDiscGeo = new THREE.CylinderGeometry(width * 0.2, width * 0.2, 0.02, 18);
      const hoodDisc = new THREE.Mesh(hoodDiscGeo, decalMat);
      hoodDisc.position.set(length * 0.26, bodyTopY + 0.015, 0);
      bodyGroup.add(hoodDisc);
    } else if (decalStyle === 'zelbet_chevron') {
      for (const side of [-1, 1]) {
        const wing = new THREE.Mesh(new THREE.BoxGeometry(length * 0.28, 0.022, width * 0.1), decalMat);
        wing.position.set(length * 0.24, bodyTopY + 0.016, side * width * 0.16);
        wing.rotation.y = side * 0.45;
        bodyGroup.add(wing);
      }
    } else if (decalStyle === 'hazard') {
      const stripeW = width * 0.11;
      const darkMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.7 });
      for (let i = -3; i <= 3; i++) {
        const mat = Math.abs(i) % 2 === 0 ? decalMat : darkMat;
        const barF = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.11, stripeW), mat);
        barF.position.set(length * 0.505, 0.16, i * stripeW);
        const barR = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.11, stripeW), mat);
        barR.position.set(-length * 0.505, 0.16, i * stripeW);
        bodyGroup.add(barF, barR);
      }
    }
  }

  // 4 or 6 Detailed Wheel + Brake Assemblies (Front have steering pivots!)
  const wheelWidth = Math.min(0.36, width * (isSixWheel ? 0.2 : 0.165));
  const rimHex = livery?.rimColor
    ? new THREE.Color(livery.rimColor).getHex()
    : carId === 'bmw_e39' || carId === 'gierkowoz' || carId === 'husar_x' || carId === 'barka_6x6'
      ? 0xf59e0b
      : carId === 'toyota_supra_mk4' || carId === 'bugatti_veyron' || carId === 'blysk_1000'
        ? 0xe2e8f0
        : 0xcbd5e1;
  const caliperHex =
    carId === 'bugatti_veyron' || carId === 'golf_5_gti' || carId === 'bmw_e39' || carId === 'wilk_rs'
      ? 0xdc2626
      : carId === 'blysk_1000'
        ? 0x06b6d4
        : 0xf59e0b;
  const trackHalfZ = width * (isSixWheel ? 0.52 : 0.48);

  const isTractor = carId === 'ursus_c330' || carId === 'ursus_c360';
  const fWheelR = isTractor ? wheelRadius * 0.62 : wheelRadius;
  const rWheelR = isTractor ? wheelRadius * 1.38 : wheelRadius;
  const fWheelW = isTractor ? wheelWidth * 0.68 : wheelWidth;
  const rWheelW = isTractor ? wheelWidth * 1.45 : wheelWidth;

  const frontLeftPivot = new THREE.Group();
  frontLeftPivot.position.set(frontX, fWheelR, -trackHalfZ);
  const flAsm = makeWheelAssembly(fWheelR, fWheelW, rimHex, caliperHex, -1);
  frontLeftPivot.add(flAsm.mount);
  root.add(frontLeftPivot);

  const frontRightPivot = new THREE.Group();
  frontRightPivot.position.set(frontX, fWheelR, trackHalfZ);
  const frAsm = makeWheelAssembly(fWheelR, fWheelW, rimHex, caliperHex, 1);
  frontRightPivot.add(frAsm.mount);
  root.add(frontRightPivot);

  const rlAsm = makeWheelAssembly(rWheelR, rWheelW, rimHex, caliperHex, -1);
  rlAsm.mount.position.set(rearX, rWheelR, -trackHalfZ);
  root.add(rlAsm.mount);

  const rrAsm = makeWheelAssembly(rWheelR, rWheelW, rimHex, caliperHex, 1);
  rrAsm.mount.position.set(rearX, rWheelR, trackHalfZ);
  root.add(rrAsm.mount);

  const wheels: THREE.Object3D[] = [flAsm.spin, frAsm.spin, rlAsm.spin, rrAsm.spin];

  if (isSixWheel) {
    const mlAsm = makeWheelAssembly(wheelRadius, wheelWidth, rimHex, caliperHex, -1);
    mlAsm.mount.position.set(0, wheelRadius, -trackHalfZ);
    root.add(mlAsm.mount);

    const mrAsm = makeWheelAssembly(wheelRadius, wheelWidth, rimHex, caliperHex, 1);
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
    nitroFlames: [flameL, flameR],
    backfireFlames,
    mixerDrum,
  };
}
