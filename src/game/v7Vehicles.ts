import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { createWheelController } from '../three-adapter.mjs';
import { CAR_CATALOG } from './catalog';
import { CarId, CarLiveryConfig } from './types';

type WheelController = ReturnType<typeof createWheelController>;

export interface ManifestWheel {
  name: string;
  radius: number;
  steers: boolean;
}

export interface ManifestVehicleEntry {
  name: string;
  file: string;
  dimensionsMetres: {
    length: number;
    width: number;
    height: number;
  };
  wheels: ManifestWheel[];
  bytes?: number;
}

/**
 * Exact 1-to-1 mapping from every Eternite Racing CarId to its entry name in
 * public/vehicles/manifest.json (all 46 V7 GLB models).
 */
export const CAR_ID_TO_MANIFEST_NAME: Record<CarId, string> = {
  fiat_126p: 'Fiat 126p Maluch',
  kret_13: 'Toyota Yaris',
  peugeot_206: 'Peugeot 206',
  skoda_fabia_htp: 'Škoda Fabia 1.2 HTP',
  audi_a3_8p: 'Audi A3 8P 1.6',
  polonez: 'FSO Polonez Caro',
  ursus_c330: 'Ursus C-330',
  suzuki_swift: 'Suzuki Swift Sport',
  ursus_c360: 'Ursus C-360',
  opel_astra_h: 'Opel Astra H Hatchback',
  dacia_duster: 'Dacia Duster 4x4',
  buda_20: 'Seat Ibiza Cupra',
  passat_b5: 'Volkswagen Passat B5',
  toyota_gt86: 'Toyota GT86',
  wisla_coupe: 'Toyota RAV4 Hybrid AWD',
  golf_5_gti: 'VW Golf 5 GTI',
  audi_tt: 'Audi TT 2.0 TFSI quattro',
  hyundai_i30n: 'Hyundai i30 N Performance',
  bmw_e39: 'BMW E39 V8',
  toyota_supra_mk4: 'Toyota Supra MK4 2JZ-GTE',
  audi_a8: 'Audi A8 D3 V8',
  wilk_rs: 'Audi RS3 2.5 TFSI',
  sokol_gt: 'BMW M4 F82',
  chevrolet_corvette: 'Chevrolet Corvette C8',
  polestar_1: 'Polestar 1 Hybrid GT',
  porsche_911_gt3rs: 'Porsche 911 GT3 RS',
  zmija_track: 'Mercedes-AMG S63',
  aston_martin_vanquish: 'Aston Martin Vanquish V12',
  barka_6x6: 'Mercedes-AMG G63 6x6',
  ferrari_sf90: 'Ferrari SF90 Stradale',
  bugatti_veyron: 'Bugatti Veyron 16.4',
  blysk_1000: 'Rimac Nevera',
  husar_x: 'Koenigsegg Jesko Absolut',
  betoniarka_w16: 'Betoniarka W16 Quad Turbo',
  gierkowoz: 'Gierkowóz Prototype',
  honda_civic_fn2: 'Honda Civic Type R FN2',
  mercedes_w124: 'Mercedes-Benz W124',
  ford_focus_st: 'Ford Focus Mk2 ST',
  renault_clio_rs: 'Renault Clio III RS',
  alfa_romeo_159: 'Alfa Romeo 159',
  fiat_grande_punto: 'Fiat Grande Punto',
  skoda_octavia_combi: 'Skoda Octavia II Combi',
  volvo_s60_t6: 'Volvo S60 T6 R-Design',
  audi_r8: 'Audi R8',
  skoda_octavia_vrs: 'Skoda Octavia vRS',
  peugeot_rcz: 'Peugeot RCZ 1.6 THP',
};

export interface V7VehicleRig {
  carId: CarId;
  root: THREE.Group;
  bodyGroup: THREE.Group;
  nitroFlames: THREE.Mesh[];
  backfireFlames: THREE.Mesh[];
  loadState: 'loading' | 'ready' | 'error';
  activeLod: 0 | 1;
  lastError: string | null;
  updateWheels: (dt: number, speedMs: number, steerAngleRad: number) => void;
  setLod: (useLod1: boolean) => void;
  setBraking: (braking: boolean) => void;
  setHeadlights: (intensity: number) => void;
  setExteriorVisible: (visible: boolean) => void;
  setPaint: (paintHex?: string, rimHex?: string) => void;
  setDamage: (level: number) => void;
  getWheelDiagnostics: () => {
    ready: boolean;
    activeLod: 0 | 1;
    steeringRad: number;
    wheelSpinX: number | null;
    steerPivotY: number | null;
    wheelCount: number;
  };
  dispose: () => void;
}

export interface V7BuildOptions {
  shadowDiscMap: THREE.Texture;
  rideHeightDrop?: number;
  customPaintHex?: string;
  customLivery?: Partial<CarLiveryConfig>;
  isSoftwareGl?: boolean;
  isGhost?: boolean;
  forceLod0?: boolean;
  preferLod1?: boolean;
  disableShadows?: boolean;
}

interface ParsedTemplate {
  scene: THREE.Group;
  dimensionsMetres: { length: number; width: number; height: number };
}

interface ActiveDebugInfo {
  loadedLod0Count: number;
  loadedLod1Count: number;
  manifestCount: number;
  errors: string[];
  activeRigs: Set<V7VehicleRig>;
}

const _debugInfo: ActiveDebugInfo = {
  loadedLod0Count: 0,
  loadedLod1Count: 0,
  manifestCount: 0,
  errors: [],
  activeRigs: new Set(),
};

const gltfLoader = new GLTFLoader();
let manifestPromise: Promise<{
  lod0: Map<string, ManifestVehicleEntry>;
  lod1: Map<string, ManifestVehicleEntry>;
}> | null = null;
const templateCache = new Map<string, Promise<ParsedTemplate>>();

function normalizeManifestUrl(file: string): string {
  const clean = file.replace(/^\/+/, '');
  if (clean.startsWith('vehicles/')) return `/${clean}`;
  return `/vehicles/${clean}`;
}

function normalizeManifestList(raw: unknown): ManifestVehicleEntry[] {
  if (Array.isArray(raw)) return raw as ManifestVehicleEntry[];
  if (raw && typeof raw === 'object') {
    const obj = raw as Record<string, unknown>;
    if (Array.isArray(obj.vehicles)) return obj.vehicles as ManifestVehicleEntry[];
    if (Array.isArray(obj.models)) return obj.models as ManifestVehicleEntry[];
  }
  return [];
}

export function loadV7Manifests(): Promise<{
  lod0: Map<string, ManifestVehicleEntry>;
  lod1: Map<string, ManifestVehicleEntry>;
}> {
  if (manifestPromise) return manifestPromise;
  manifestPromise = (async () => {
    const [res0, res1] = await Promise.all([
      fetch('/vehicles/manifest.json'),
      fetch('/vehicles/manifest-lod1.json'),
    ]);
    if (!res0.ok) {
      throw new Error(`Failed to fetch /vehicles/manifest.json: HTTP ${res0.status}`);
    }
    if (!res1.ok) {
      throw new Error(`Failed to fetch /vehicles/manifest-lod1.json: HTTP ${res1.status}`);
    }
    const raw0 = await res0.json();
    const raw1 = await res1.json();
    const list0 = normalizeManifestList(raw0);
    const list1 = normalizeManifestList(raw1);

    const lod0 = new Map<string, ManifestVehicleEntry>();
    const lod1 = new Map<string, ManifestVehicleEntry>();
    for (const item of list0) lod0.set(item.name, item);
    for (const item of list1) lod1.set(item.name, item);

    _debugInfo.manifestCount = list0.length;
    publishDiagnostics();
    return { lod0, lod1 };
  })().catch((err) => {
    manifestPromise = null;
    const msg = err instanceof Error ? err.message : String(err);
    _debugInfo.errors.push(msg);
    publishDiagnostics();
    throw err;
  });
  return manifestPromise;
}

function loadGlbTemplate(url: string, entry: ManifestVehicleEntry, isLod1: boolean): Promise<ParsedTemplate> {
  const existing = templateCache.get(url);
  if (existing) return existing;

  const p = new Promise<ParsedTemplate>((resolve, reject) => {
    gltfLoader.load(
      url,
      (gltf) => {
        // IMPORTANT: Do NOT create an AnimationMixer or play gltf.animations!
        // Wheel rotation & steering are driven exclusively by createWheelController().
        gltf.scene.updateMatrixWorld(true);
        if (isLod1) _debugInfo.loadedLod1Count += 1;
        else _debugInfo.loadedLod0Count += 1;
        publishDiagnostics();
        resolve({
          scene: gltf.scene,
          dimensionsMetres: entry.dimensionsMetres,
        });
      },
      undefined,
      (error) => {
        const msg = `GLTFLoader failed for ${url}: ${error instanceof Error ? error.message : String(error)}`;
        _debugInfo.errors.push(msg);
        publishDiagnostics();
        reject(new Error(msg));
      },
    );
  });

  templateCache.set(url, p);
  p.catch(() => {
    templateCache.delete(url);
  });
  return p;
}

function cloneMaterialsOnModel(root: THREE.Object3D): {
  paintMats: THREE.MeshStandardMaterial[];
  rimMats: THREE.MeshStandardMaterial[];
  tailLampMats: THREE.MeshStandardMaterial[];
  headLampMats: THREE.MeshStandardMaterial[];
  ownedMats: THREE.Material[];
} {
  const paintMats: THREE.MeshStandardMaterial[] = [];
  const rimMats: THREE.MeshStandardMaterial[] = [];
  const tailLampMats: THREE.MeshStandardMaterial[] = [];
  const headLampMats: THREE.MeshStandardMaterial[] = [];
  const ownedMats: THREE.Material[] = [];
  const clonedCache = new Map<THREE.Material, THREE.Material>();

  const cloneOne = (mat: THREE.Material): THREE.Material => {
    const cached = clonedCache.get(mat);
    if (cached) return cached;
    const cloned = mat.clone();
    clonedCache.set(mat, cloned);
    ownedMats.push(cloned);

    const lower = (cloned.name || '').toLowerCase();
    if (cloned instanceof THREE.MeshStandardMaterial) {
      if (lower.includes('body paint')) {
        cloned.roughness = Math.min(cloned.roughness ?? 0.32, 0.28);
        cloned.metalness = Math.max(cloned.metalness ?? 0.35, 0.42);
        cloned.envMapIntensity = 1.15;
        paintMats.push(cloned);
      } else if (lower.includes('machined alloy') || lower.includes('rim') || lower.includes('alloy')) {
        cloned.roughness = Math.min(cloned.roughness ?? 0.28, 0.26);
        cloned.metalness = Math.max(cloned.metalness ?? 0.72, 0.8);
        cloned.envMapIntensity = 1.12;
        rimMats.push(cloned);
      } else if (lower.includes('tire') || lower.includes('tyre') || lower.includes('rubber')) {
        cloned.roughness = Math.max(cloned.roughness ?? 0.82, 0.88);
        cloned.metalness = Math.min(cloned.metalness ?? 0.08, 0.05);
        cloned.envMapIntensity = 0.32;
      } else if (lower.includes('tail lamp') || lower.includes('brake')) {
        if (cloned.emissive.getHex() === 0x000000) {
          cloned.emissive.setHex(0xef4444);
        }
        cloned.emissiveIntensity = 0.65;
        tailLampMats.push(cloned);
      } else if (
        lower.includes('head lamp') ||
        lower.includes('headlight') ||
        lower.includes('front lamp') ||
        lower.includes('drl')
      ) {
        if (cloned.emissive.getHex() === 0x000000) {
          cloned.emissive.setHex(0xfff7dc);
        }
        cloned.emissiveIntensity = 0.35;
        headLampMats.push(cloned);
      } else if (lower.includes('tinted glazing') || lower.includes('glass') || lower.includes('window')) {
        cloned.roughness = Math.min(cloned.roughness ?? 0.1, 0.08);
        cloned.envMapIntensity = 1.3;
      } else {
        cloned.envMapIntensity = Math.min(cloned.envMapIntensity ?? 0.85, 0.88);
      }
    }
    return cloned;
  };

  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    if (Array.isArray(mesh.material)) {
      mesh.material = mesh.material.map(cloneOne);
    } else if (mesh.material) {
      mesh.material = cloneOne(mesh.material);
    }
  });

  return { paintMats, rimMats, tailLampMats, headLampMats, ownedMats };
}

function makeExhaustFlames(
  bodyGroup: THREE.Group,
  rearX: number,
  width: number,
): { nitroFlames: THREE.Mesh[]; backfireFlames: THREE.Mesh[] } {
  const nitroFlames: THREE.Mesh[] = [];
  const backfireFlames: THREE.Mesh[] = [];
  const pipeOffsets = width > 1.85 ? [-0.42, 0.42] : [-0.28, 0.28];

  const nitroGeo = new THREE.ConeGeometry(0.11, 0.95, 10);
  nitroGeo.rotateZ(Math.PI / 2);
  const nitroMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.85,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });

  const bfGeo = new THREE.ConeGeometry(0.085, 0.52, 8);
  bfGeo.rotateZ(Math.PI / 2);
  const bfMat = new THREE.MeshBasicMaterial({
    color: 0xf97316,
    transparent: true,
    opacity: 0.92,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });

  for (const pz of pipeOffsets) {
    const nf = new THREE.Mesh(nitroGeo, nitroMat);
    nf.position.set(rearX - 0.42, 0.34, pz);
    nf.visible = false;
    bodyGroup.add(nf);
    nitroFlames.push(nf);

    const bf = new THREE.Mesh(bfGeo, bfMat);
    bf.position.set(rearX - 0.22, 0.34, pz);
    bf.visible = false;
    bodyGroup.add(bf);
    backfireFlames.push(bf);
  }

  return { nitroFlames, backfireFlames };
}

function prepareWrappedModel(
  template: ParsedTemplate,
  carId: CarId,
  rideHeightDrop: number,
  isSoftwareGl: boolean,
  isGhost: boolean,
): {
  wrapper: THREE.Group;
  model: THREE.Object3D;
  controller: WheelController;
  paintMats: THREE.MeshStandardMaterial[];
  rimMats: THREE.MeshStandardMaterial[];
  tailLampMats: THREE.MeshStandardMaterial[];
  headLampMats: THREE.MeshStandardMaterial[];
  ownedMats: THREE.Material[];
  boxMinX: number;
  boxWidth: number;
  wheelCount: number;
} {
  const model = template.scene.clone(true);
  model.position.set(0, 0, 0);
  model.rotation.set(0, 0, 0);
  model.scale.set(1, 1, 1);

  // Build wheel controller in GLB's native space (+Z forward, +Y up, +steer = left)
  const controller = createWheelController(model);

  let wheelCount = 0;
  model.traverse((n) => {
    if (/^(Steer|Axle)_(F|R|R2)(L|R)$/.test(n.name)) wheelCount += 1;
  });

  const { paintMats, rimMats, tailLampMats, headLampMats, ownedMats } = cloneMaterialsOnModel(model);

  let ghostMat: THREE.MeshBasicMaterial | null = null;
  if (isGhost) {
    ghostMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.36,
      depthWrite: false,
    });
    ownedMats.push(ghostMat);
  }

  model.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    if (ghostMat) {
      mesh.material = ghostMat;
      mesh.castShadow = false;
      mesh.receiveShadow = false;
    } else {
      mesh.castShadow = !isSoftwareGl;
      mesh.receiveShadow = true;
    }
  });

  // Rotate GLB (+Z forward) by +PI/2 around Y so it faces game +X forward.
  // Verify: (0,0,+1) -> (+1,0,0), (+1,0,0) GLB left -> (0,0,-1) game left.
  const wrapper = new THREE.Group();
  wrapper.rotation.y = Math.PI / 2;
  wrapper.add(model);

  const carDef = CAR_CATALOG[carId];
  const measureGroup = new THREE.Group();
  measureGroup.add(wrapper);
  measureGroup.updateMatrixWorld(true);
  const rawBox = new THREE.Box3().setFromObject(measureGroup);
  const rawSize = rawBox.getSize(new THREE.Vector3());
  const rawCenter = rawBox.getCenter(new THREE.Vector3());

  // Uniform scale matching catalog physics length when drift > 4%, preserving exact aspect ratio
  const targetLen = carDef.dimensions.length;
  const ratio = rawSize.x > 0.2 ? targetLen / rawSize.x : 1.0;
  const scale = ratio > 0.96 && ratio < 1.04 ? 1.0 : Math.max(0.75, Math.min(1.25, ratio));
  wrapper.scale.setScalar(scale);

  // Re-measure after uniform scale so tires sit flush on ground (y = 0) minus rideHeightDrop
  measureGroup.updateMatrixWorld(true);
  const scaledBox = new THREE.Box3().setFromObject(measureGroup);
  const scaledCenter = scaledBox.getCenter(new THREE.Vector3());
  wrapper.position.set(
    -scaledCenter.x,
    -scaledBox.min.y - Math.min(0.06, Math.max(0, rideHeightDrop)),
    -scaledCenter.z,
  );
  measureGroup.remove(wrapper);

  const boxMinX = scaledBox.min.x - scaledCenter.x;
  const boxWidth = rawSize.z > 0.2 ? rawSize.z * scale : carDef.dimensions.width;

  // Keep rawCenter referenced cleanly (unused otherwise)
  void rawCenter;

  return {
    wrapper,
    model,
    controller,
    paintMats,
    rimMats,
    tailLampMats,
    headLampMats,
    ownedMats,
    boxMinX,
    boxWidth,
    wheelCount,
  };
}

function publishDiagnostics() {
  if (typeof window === 'undefined') return;
  const rigsSummary: Array<{
    carId: CarId;
    loadState: string;
    activeLod: 0 | 1;
    steeringRad: number;
    wheelSpinX: number | null;
    steerPivotY: number | null;
    wheelCount: number;
  }> = [];
  for (const r of _debugInfo.activeRigs) {
    const wd = r.getWheelDiagnostics();
    rigsSummary.push({
      carId: r.carId,
      loadState: r.loadState,
      activeLod: r.activeLod,
      steeringRad: Number(wd.steeringRad.toFixed(4)),
      wheelSpinX: wd.wheelSpinX !== null ? Number(wd.wheelSpinX.toFixed(4)) : null,
      steerPivotY: wd.steerPivotY !== null ? Number(wd.steerPivotY.toFixed(4)) : null,
      wheelCount: wd.wheelCount,
    });
  }
  (window as unknown as Record<string, unknown>).__ETERNITE_V7__ = {
    manifestCount: _debugInfo.manifestCount,
    loadedLod0Templates: _debugInfo.loadedLod0Count,
    loadedLod1Templates: _debugInfo.loadedLod1Count,
    errorCount: _debugInfo.errors.length,
    errors: _debugInfo.errors.slice(0, 10),
    activeRigCount: _debugInfo.activeRigs.size,
    rigs: rigsSummary,
  };
}

/**
 * Builds a real V7 GLB vehicle rig powered by GLTFLoader + createWheelController.
 * Never constructs fake primitive placeholder car bodies.
 */
export function createV7VehicleRig(carId: CarId, options: V7BuildOptions): V7VehicleRig {
  const {
    shadowDiscMap,
    rideHeightDrop = 0.02,
    customPaintHex,
    customLivery,
    isSoftwareGl = false,
    isGhost = false,
    forceLod0 = false,
    preferLod1 = false,
    disableShadows = isSoftwareGl,
  } = options;

  const carDef = CAR_CATALOG[carId];
  const root = new THREE.Group();
  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);

  // Soft ground contact shadow disc (only visual while async GLB loads — NO fake car box!)
  const shadowGeo = new THREE.PlaneGeometry(carDef.dimensions.length * 1.18, carDef.dimensions.width * 1.38);
  const shadowMat = new THREE.MeshBasicMaterial({
    map: shadowDiscMap,
    transparent: true,
    opacity: isGhost ? 0.14 : 0.62,
    depthWrite: false,
  });
  const shadowPlane = new THREE.Mesh(shadowGeo, shadowMat);
  shadowPlane.rotation.x = -Math.PI / 2;
  shadowPlane.position.y = 0.025;
  root.add(shadowPlane);

  let disposed = false;
  let exteriorVisible = true;
  let desiredLod: 0 | 1 = forceLod0 ? 0 : 0;
  let braking = false;
  let headlightLevel = 0.35;
  let paintHex = customLivery?.paintColor || customPaintHex || '';
  let rimHex = customLivery?.rimColor || '';
  let lastSteerRad = 0;

  let lod0Slot: ReturnType<typeof prepareWrappedModel> | null = null;
  let lod1Slot: ReturnType<typeof prepareWrappedModel> | null = null;
  let nitroFlames: THREE.Mesh[] = [];
  let backfireFlames: THREE.Mesh[] = [];

  const applySlotPaint = (slot: ReturnType<typeof prepareWrappedModel> | null) => {
    if (!slot || isGhost) return;
    if (paintHex && /^#[0-9a-fA-F]{6}$/.test(paintHex)) {
      for (const m of slot.paintMats) {
        m.color.set(paintHex);
      }
    }
    if (rimHex && /^#[0-9a-fA-F]{6}$/.test(rimHex)) {
      for (const m of slot.rimMats) {
        m.color.set(rimHex);
      }
    }
  };

  const applySlotBraking = (slot: ReturnType<typeof prepareWrappedModel> | null) => {
    if (!slot || isGhost) return;
    const baseTail = headlightLevel > 0.9 ? 1.15 : 0.65;
    const targetIntensity = braking ? 3.0 : baseTail;
    for (const m of slot.tailLampMats) {
      m.emissiveIntensity = targetIntensity;
    }
  };

  const applySlotHeadlights = (slot: ReturnType<typeof prepareWrappedModel> | null) => {
    if (!slot || isGhost) return;
    for (const m of slot.headLampMats) {
      m.emissiveIntensity = headlightLevel;
    }
  };
  let damageLevel = 0;
  const applySlotDamage = (slot: typeof lod0Slot) => {
    if (!slot) return;
    const scuff = Math.max(0, Math.min(1, damageLevel));
    for (const mat of slot.paintMats) {
      mat.roughness = 0.28 + scuff * 0.34;
      mat.metalness = Math.max(0.18, 0.42 - scuff * 0.18);
      mat.envMapIntensity = Math.max(0.55, 1.15 - scuff * 0.42);
    }
  };

  const syncVisibility = () => {
    const showLod1 = !forceLod0 && desiredLod === 1 && lod1Slot !== null;
    if (lod0Slot) lod0Slot.wrapper.visible = exteriorVisible && !showLod1;
    if (lod1Slot) lod1Slot.wrapper.visible = exteriorVisible && showLod1;
    rig.activeLod = showLod1 ? 1 : 0;
  };

  const attachFlamesOnce = (boxMinX: number, boxWidth: number) => {
    if (isGhost || nitroFlames.length > 0) return;
    const fl = makeExhaustFlames(bodyGroup, boxMinX, boxWidth);
    nitroFlames = fl.nitroFlames;
    backfireFlames = fl.backfireFlames;
    rig.nitroFlames = nitroFlames;
    rig.backfireFlames = backfireFlames;
  };

  const rig: V7VehicleRig = {
    carId,
    root,
    bodyGroup,
    nitroFlames,
    backfireFlames,
    loadState: 'loading',
    activeLod: 0,
    lastError: null,
    updateWheels(dt: number, speedMs: number, steerAngleRad: number) {
      // Coordinate bridge: game +steer = right (+Z), GLB +steer = left (+X)
      const glbTargetSteer = -steerAngleRad;
      lastSteerRad = glbTargetSteer;
      if (lod0Slot) lod0Slot.controller.update(dt, speedMs, glbTargetSteer);
      if (lod1Slot) lod1Slot.controller.update(dt, speedMs, glbTargetSteer);
    },
    setLod(useLod1: boolean) {
      if (forceLod0) {
        desiredLod = 0;
        syncVisibility();
        return;
      }
      const next: 0 | 1 = useLod1 ? 1 : 0;
      if (desiredLod === next) return;
      desiredLod = next;
      syncVisibility();
    },
    setBraking(isBraking: boolean) {
      if (braking === isBraking) return;
      braking = isBraking;
      applySlotBraking(lod0Slot);
      applySlotBraking(lod1Slot);
    },
    setHeadlights(intensity: number) {
      const clamped = Math.max(0, Math.min(3.5, intensity));
      if (Math.abs(headlightLevel - clamped) < 0.04) return;
      headlightLevel = clamped;
      applySlotHeadlights(lod0Slot);
      applySlotHeadlights(lod1Slot);
      applySlotBraking(lod0Slot);
      applySlotBraking(lod1Slot);
    },
    setExteriorVisible(visible: boolean) {
      if (exteriorVisible === visible) return;
      exteriorVisible = visible;
      shadowPlane.visible = visible;
      syncVisibility();
    },
    setPaint(nextPaintHex?: string, nextRimHex?: string) {
      if (nextPaintHex !== undefined) paintHex = nextPaintHex;
      if (nextRimHex !== undefined) rimHex = nextRimHex;
      applySlotPaint(lod0Slot);
      applySlotPaint(lod1Slot);
    },
    setDamage(level: number) {
      const clamped = Math.max(0, Math.min(1, level));
      if (Math.abs(damageLevel - clamped) < 0.02) return;
      damageLevel = clamped;
      applySlotDamage(lod0Slot);
      applySlotDamage(lod1Slot);
    },
    getWheelDiagnostics() {
      const slot = rig.activeLod === 1 && lod1Slot ? lod1Slot : lod0Slot;
      if (!slot) {
        return {
          ready: false,
          activeLod: rig.activeLod,
          steeringRad: 0,
          wheelSpinX: null,
          steerPivotY: null,
          wheelCount: 0,
        };
      }
      let wheelSpinX: number | null = null;
      let steerPivotY: number | null = null;
      slot.model.traverse((n) => {
        if (steerPivotY === null && /^Steer_F[LR]$/.test(n.name)) {
          steerPivotY = n.rotation.y;
        }
        if (wheelSpinX === null && /^Wheel_.*_Spin$/.test(n.name)) {
          wheelSpinX = n.rotation.x;
        }
      });
      return {
        ready: true,
        activeLod: rig.activeLod,
        steeringRad: slot.controller.steering,
        wheelSpinX,
        steerPivotY,
        wheelCount: slot.wheelCount,
      };
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      _debugInfo.activeRigs.delete(rig);
      for (const slot of [lod0Slot, lod1Slot]) {
        if (!slot) continue;
        bodyGroup.remove(slot.wrapper);
        for (const m of slot.ownedMats) m.dispose();
      }
      lod0Slot = null;
      lod1Slot = null;
      shadowGeo.dispose();
      shadowMat.dispose();
      for (const fl of nitroFlames) fl.geometry.dispose();
      for (const bf of backfireFlames) bf.geometry.dispose();
      nitroFlames = [];
      backfireFlames = [];
      publishDiagnostics();
    },
  };

  _debugInfo.activeRigs.add(rig);
  publishDiagnostics();

  const manifestName = CAR_ID_TO_MANIFEST_NAME[carId];
  loadV7Manifests()
    .then(async ({ lod0, lod1 }) => {
      if (disposed) return;
      const entry0 = lod0.get(manifestName);
      if (!entry0) {
        throw new Error(`Car "${carId}" (${manifestName}) not found in public/vehicles/manifest.json`);
      }
      const entry1 = lod1.get(manifestName);

      // Fast lightweight path for background garage cars & mobile AI/remote rivals: load LOD1 only!
      if (preferLod1 && entry1) {
        try {
          const url1 = normalizeManifestUrl(entry1.file);
          const tpl1 = await loadGlbTemplate(url1, entry1, true);
          if (disposed) return;
          lod1Slot = prepareWrappedModel(tpl1, carId, rideHeightDrop, disableShadows, isGhost);
          applySlotPaint(lod1Slot);
          applySlotHeadlights(lod1Slot);
          applySlotBraking(lod1Slot);
          bodyGroup.add(lod1Slot.wrapper);
          attachFlamesOnce(lod1Slot.boxMinX, lod1Slot.boxWidth);
          if (lastSteerRad !== 0) lod1Slot.controller.update(0.016, 0, lastSteerRad);
          desiredLod = 1;
          rig.loadState = 'ready';
          syncVisibility();
          publishDiagnostics();
          return;
        } catch (err) {
          console.warn(`[v7-vehicles] LOD1-only load warning for ${carId}, falling back to LOD0:`, err);
        }
      }

      // Load LOD0 first (always shown for player & hero garage car)
      const url0 = normalizeManifestUrl(entry0.file);
      const tpl0 = await loadGlbTemplate(url0, entry0, false);
      if (disposed) return;

      lod0Slot = prepareWrappedModel(tpl0, carId, rideHeightDrop, disableShadows, isGhost);
      applySlotPaint(lod0Slot);
      applySlotHeadlights(lod0Slot);
      applySlotBraking(lod0Slot);
      bodyGroup.add(lod0Slot.wrapper);
      attachFlamesOnce(lod0Slot.boxMinX, lod0Slot.boxWidth);
      if (lastSteerRad !== 0) lod0Slot.controller.update(0.016, 0, lastSteerRad);
      rig.loadState = 'ready';
      syncVisibility();
      publishDiagnostics();

      // Load LOD1 in background for non-forced-LOD0 rigs (AI rivals & multiplayer remotes)
      if (!forceLod0 && entry1) {
        try {
          const url1 = normalizeManifestUrl(entry1.file);
          const tpl1 = await loadGlbTemplate(url1, entry1, true);
          if (disposed) return;
          lod1Slot = prepareWrappedModel(tpl1, carId, rideHeightDrop, disableShadows, isGhost);
          applySlotPaint(lod1Slot);
          applySlotHeadlights(lod1Slot);
          applySlotBraking(lod1Slot);
          bodyGroup.add(lod1Slot.wrapper);
          if (lastSteerRad !== 0) lod1Slot.controller.update(0.016, 0, lastSteerRad);
          syncVisibility();
          publishDiagnostics();
        } catch (err) {
          console.warn(`[v7-vehicles] LOD1 load warning for ${carId}:`, err);
        }
      }
    })
    .catch((err) => {
      if (disposed) return;
      const msg = err instanceof Error ? err.message : String(err);
      rig.loadState = 'error';
      rig.lastError = msg;
      console.error(`[v7-vehicles] ERROR loading ${carId}:`, msg);
      publishDiagnostics();
    });

  return rig;
}

/**
 * Helper used by unit tests or health checks to preload and verify manifest coverage.
 */
export function getV7ManifestDiagnosticSnapshot() {
  return {
    manifestCount: _debugInfo.manifestCount,
    loadedLod0Templates: _debugInfo.loadedLod0Count,
    loadedLod1Templates: _debugInfo.loadedLod1Count,
    errorCount: _debugInfo.errors.length,
    errors: [..._debugInfo.errors],
    activeRigCount: _debugInfo.activeRigs.size,
  };
}
