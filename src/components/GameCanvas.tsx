import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { RacingAudioEngine } from '../game/audio';
import { AI_RIVAL_NAMES, CAR_CATALOG, CAR_ORDER, TRACK_CATALOG } from '../game/catalog';
import { buildCarModel, CarModelRig } from '../game/models';
import {
  AiRivalSim,
  computeAdjustedRaceStandings,
  computeCarStats,
  ControlInputs,
  createAiRivals,
  createBossGierekRival,
  createInitialVehicleState,
  evaluateDriftAcademyDrill,
  FIXED_PHYSICS_DT,
  recoverVehicleToTrack,
  sampleGhostRun,
  stepAiRival,
  stepVehiclePhysics,
  VehicleSimState,
} from '../game/physics';
import { getAutoPresetForEvent } from '../game/progress';
import { detectKeyConflicts } from '../game/settings';
import { buildTrackSpline, TrackSpline } from '../game/spline';
import { createProceduralTextures } from '../game/textures';
import { buildTrackEnvironment, buildTrainingRacingLineMesh } from '../game/tracks3d';
import {
  AppScreen,
  CameraMode,
  CarId,
  DriftDrillId,
  DriftDrillState,
  GameMode,
  GhostFrame,
  LiveTelemetry,
  PlayerProgress,
  RebindAction,
  RunResultSnapshot,
  TouchControlState,
  TrackGhostRun,
  TrackId,
} from '../game/types';

interface GameCanvasProps {
  screen: AppScreen;
  mode: GameMode;
  isBossDuel: boolean;
  trackId: TrackId;
  driftDrillId: DriftDrillId;
  difficulty: number;
  carId: CarId;
  progress: PlayerProgress;
  cameraMode: CameraMode;
  transmissionMode: 'auto' | 'manual';
  runNonce: number;
  finishDriftTrigger: number;
  recoverTriggerNonce: number;
  resetDrillNonce: number;
  touchInputRef?: React.MutableRefObject<TouchControlState>;
  onTelemetry: (t: LiveTelemetry) => void;
  onDrillCompleted?: (drillId: DriftDrillId) => void;
  onSaveGhostRun?: (trackId: TrackId, ghostRun: TrackGhostRun) => void;
  onRunComplete: (
    result: Omit<RunResultSnapshot, 'cashEarned' | 'xpEarned' | 'leveledUp' | 'newLevel' | 'wonCampaignLevel'>,
  ) => void;
}

const SMOKE_POOL_SIZE = 120;
const SKID_POOL_SIZE = 240;
const DEBRIS_POOL_SIZE = 48;

interface SmokeParticle {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  maxAge: number;
  scale: number;
}

interface SkidMark {
  active: boolean;
  x: number;
  y: number;
  z: number;
  rotY: number;
}

interface DebrisShard {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  rx: number;
  ry: number;
  rz: number;
  age: number;
  maxAge: number;
}

const _vec3A = new THREE.Vector3();
const _vec3B = new THREE.Vector3();
const _dummyObj = new THREE.Object3D();

export const GameCanvas: React.FC<GameCanvasProps> = ({
  screen,
  mode,
  isBossDuel,
  trackId,
  driftDrillId,
  difficulty,
  carId,
  progress,
  cameraMode,
  transmissionMode,
  runNonce,
  finishDriftTrigger,
  recoverTriggerNonce,
  resetDrillNonce,
  touchInputRef,
  onTelemetry,
  onDrillCompleted,
  onSaveGhostRun,
  onRunComplete,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);

  const screenRef = useRef(screen);
  const modeRef = useRef(mode);
  const isBossDuelRef = useRef(isBossDuel);
  const trackIdRef = useRef(trackId);
  const driftDrillIdRef = useRef(driftDrillId);
  const difficultyRef = useRef(difficulty);
  const carIdRef = useRef(carId);
  const progressRef = useRef(progress);
  const cameraModeRef = useRef(cameraMode);
  const transmissionRef = useRef(transmissionMode);
  const onTelemetryRef = useRef(onTelemetry);
  const onDrillCompletedRef = useRef(onDrillCompleted);
  const onSaveGhostRunRef = useRef(onSaveGhostRun);
  const onRunCompleteRef = useRef(onRunComplete);
  const runNonceRef = useRef(runNonce);
  const finishDriftTriggerRef = useRef(finishDriftTrigger);
  const recoverTriggerNonceRef = useRef(recoverTriggerNonce);
  const resetDrillNonceRef = useRef(resetDrillNonce);
  const touchControlsRef = useRef(touchInputRef);

  screenRef.current = screen;
  modeRef.current = mode;
  isBossDuelRef.current = isBossDuel;
  trackIdRef.current = trackId;
  driftDrillIdRef.current = driftDrillId;
  difficultyRef.current = difficulty;
  carIdRef.current = carId;
  progressRef.current = progress;
  cameraModeRef.current = cameraMode;
  transmissionRef.current = transmissionMode;
  onTelemetryRef.current = onTelemetry;
  onDrillCompletedRef.current = onDrillCompleted;
  onSaveGhostRunRef.current = onSaveGhostRun;
  onRunCompleteRef.current = onRunComplete;
  runNonceRef.current = runNonce;
  finishDriftTriggerRef.current = finishDriftTrigger;
  recoverTriggerNonceRef.current = recoverTriggerNonce;
  resetDrillNonceRef.current = resetDrillNonce;
  touchControlsRef.current = touchInputRef;

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = (() => {
      const probe = document.createElement('canvas').getContext('webgl2');
      if (!probe) return true;
      const ext = probe.getExtension('WEBGL_debug_renderer_info');
      const param = ext ? ext.UNMASKED_RENDERER_WEBGL : probe.RENDERER;
      const gpu = String(probe.getParameter(param));
      probe.getExtension('WEBGL_lose_context')?.loseContext();
      return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    })();

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.setSize(container.clientWidth || window.innerWidth, container.clientHeight || window.innerHeight);
    container.appendChild(renderer.domElement);

    const onContextLost = (e: Event) => {
      e.preventDefault();
    };
    const onContextRestored = () => {
      renderer.setSize(container.clientWidth || window.innerWidth, container.clientHeight || window.innerHeight);
    };
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);
    renderer.domElement.addEventListener('webglcontextrestored', onContextRestored);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(
      62,
      (container.clientWidth || window.innerWidth) / (container.clientHeight || window.innerHeight),
      0.15,
      1400,
    );

    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    scene.environment = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
    pmremGenerator.dispose();

    const hemiLight = new THREE.HemisphereLight(0xa5c8e8, 0x3b332b, 0.78);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xfff1d6, 1.85);
    keyLight.position.set(80, 120, 60);
    keyLight.castShadow = !isSoftwareGl;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.near = 10;
    keyLight.shadow.camera.far = 360;
    keyLight.shadow.camera.left = -90;
    keyLight.shadow.camera.right = 90;
    keyLight.shadow.camera.top = 90;
    keyLight.shadow.camera.bottom = -90;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.02;
    scene.add(keyLight);
    scene.add(keyLight.target);

    const rimLight = new THREE.DirectionalLight(0x88b8ff, 0.55);
    rimLight.position.set(-70, 50, -80);
    scene.add(rimLight);

    const textures = createProceduralTextures(renderer);
    const audio = new RacingAudioEngine();

    // Smoke pool
    const smokeGeo = new THREE.SphereGeometry(0.42, 8, 6);
    const smokeMat = new THREE.MeshStandardMaterial({
      color: 0xe2e8f0,
      roughness: 0.96,
      transparent: true,
      opacity: 0.44,
      depthWrite: false,
    });
    const smokeMesh = new THREE.InstancedMesh(smokeGeo, smokeMat, SMOKE_POOL_SIZE);
    smokeMesh.frustumCulled = false;
    scene.add(smokeMesh);

    const smokePool: SmokeParticle[] = Array.from({ length: SMOKE_POOL_SIZE }, () => ({
      active: false,
      x: 0,
      y: -100,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      age: 0,
      maxAge: 1,
      scale: 0.1,
    }));
    let smokeCursor = 0;

    // Skidmark pool
    const skidGeo = new THREE.PlaneGeometry(0.3, 0.95);
    skidGeo.rotateX(-Math.PI / 2);
    const skidMat = new THREE.MeshBasicMaterial({
      color: 0x0b0d11,
      transparent: true,
      opacity: 0.56,
      depthWrite: false,
    });
    const skidMesh = new THREE.InstancedMesh(skidGeo, skidMat, SKID_POOL_SIZE);
    skidMesh.frustumCulled = false;
    scene.add(skidMesh);

    const skidPool: SkidMark[] = Array.from({ length: SKID_POOL_SIZE }, () => ({
      active: false,
      x: 0,
      y: -100,
      z: 0,
      rotY: 0,
    }));
    let skidCursor = 0;
    let skidEmitAccum = 0;

    // Barrier shard debris pool
    const debrisGeo = new THREE.BoxGeometry(1.15, 0.34, 0.16);
    const debrisMat = new THREE.MeshStandardMaterial({
      color: 0xcbd5e1,
      roughness: 0.38,
      metalness: 0.72,
    });
    const debrisMesh = new THREE.InstancedMesh(debrisGeo, debrisMat, DEBRIS_POOL_SIZE);
    debrisMesh.frustumCulled = false;
    scene.add(debrisMesh);

    const debrisPool: DebrisShard[] = Array.from({ length: DEBRIS_POOL_SIZE }, () => ({
      active: false,
      x: 0,
      y: -200,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      rx: 0,
      ry: 0,
      rz: 0,
      age: 0,
      maxAge: 1.8,
    }));
    let debrisCursor = 0;

    // Cockpit 1st-person dash & wheel
    const cockpitGroup = new THREE.Group();
    const dashMat = new THREE.MeshStandardMaterial({ color: 0x15171c, roughness: 0.8 });
    const wheelRimMat = new THREE.MeshStandardMaterial({ color: 0x1f242c, roughness: 0.65 });
    const wheelCenterMat = new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.4 });
    const dashTop = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.18, 0.45), dashMat);
    dashTop.position.set(0, -0.38, -0.62);
    cockpitGroup.add(dashTop);

    const steeringWheel = new THREE.Group();
    steeringWheel.position.set(0, -0.25, -0.46);
    steeringWheel.rotation.x = 0.25;
    const swTorus = new THREE.Mesh(new THREE.TorusGeometry(0.145, 0.018, 8, 22), wheelRimMat);
    const swSpokeH = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.025, 0.018), wheelRimMat);
    const swSpokeV = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.13, 0.018), wheelRimMat);
    swSpokeV.position.y = -0.065;
    const swMarker = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.032, 0.026), wheelCenterMat);
    swMarker.position.y = 0.145;
    steeringWheel.add(swTorus, swSpokeH, swSpokeV, swMarker);
    cockpitGroup.add(steeringWheel);

    const pillarGeo = new THREE.BoxGeometry(0.045, 0.7, 0.05);
    const pillarL = new THREE.Mesh(pillarGeo, dashMat);
    pillarL.position.set(-0.56, 0.04, -0.56);
    pillarL.rotation.z = -0.24;
    const pillarR = new THREE.Mesh(pillarGeo, dashMat);
    pillarR.position.set(0.56, 0.04, -0.56);
    pillarR.rotation.z = 0.24;
    cockpitGroup.add(pillarL, pillarR);
    cockpitGroup.visible = false;
    camera.add(cockpitGroup);
    scene.add(camera);

    // Runtime state
    let worldGroup: THREE.Group | null = null;
    let showcaseGroup: THREE.Group | null = null;
    let showcaseCarRig: CarModelRig | null = null;
    let showcaseCarId: CarId | null = null;
    let showcaseCarColor: string | undefined = undefined;

    let playerRig: CarModelRig | null = null;
    let ghostRig: CarModelRig | null = null;
    let rivalRigs: CarModelRig[] = [];
    let currentSpline: TrackSpline | null = null;
    let playerSim: VehicleSimState | null = null;
    let rivalsSim: AiRivalSim[] = [];

    let elapsedRaceSec = 0;
    let countdownSec = 3.0;
    let lastBeepSecond = 4;
    let activeRunNonce = -1;
    let activeFinishTrigger = finishDriftTrigger;
    let activeRecoverTrigger = recoverTriggerNonce;
    let activeResetDrillNonce = resetDrillNonce;
    let runReported = false;
    let drillReportedDone = false;
    let lastDrillState: DriftDrillState | null = null;

    let candidateGhostFrames: GhostFrame[] = [];
    let ghostSampleAccum = 0;
    let activeSavedGhost: TrackGhostRun | undefined = undefined;
    let currentGraphicsQuality = progress.settings.graphicsQuality;

    let minimapPts: Array<{ x: number; z: number }> = [];
    let minimapObstacles: Array<{ x: number; z: number }> = [];

    const camPos = new THREE.Vector3(0, 8, 16);
    const camTarget = new THREE.Vector3(0, 1, 0);

    // Input state
    const keysDown = new Set<string>();
    let shiftUpQueued = false;
    let shiftDownQueued = false;
    let recoverQueued = false;
    let keyboardSteerRamp = 0;

    const isActionActive = (action: RebindAction): boolean => {
      const bindings = progressRef.current.settings.keyBindings;
      const boundCode = bindings[action];
      if (keysDown.has(boundCode)) return true;

      // Secondary fallback defaults (only if that physical key isn't bound elsewhere)
      const fallbackMap: Partial<Record<RebindAction, string[]>> = {
        throttle: ['ArrowUp'],
        brake: ['ArrowDown'],
        steerLeft: ['ArrowLeft'],
        steerRight: ['ArrowRight'],
        clutch: ['KeyZ'],
        nitro: ['KeyX'],
        shiftUp: ['ShiftRight'],
        shiftDown: ['ControlRight'],
      };
      const fallbacks = fallbackMap[action];
      if (!fallbacks) return false;
      const { hasConflicts } = detectKeyConflicts(bindings);
      if (hasConflicts) return false;

      const allBoundCodes = new Set(Object.values(bindings));
      return fallbacks.some((fc) => !allBoundCodes.has(fc) && keysDown.has(fc));
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (screenRef.current !== 'playing') return;
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
        e.preventDefault();
      }
      if (!e.repeat) {
        const bindings = progressRef.current.settings.keyBindings;
        if (e.code === bindings.shiftUp || e.code === 'ShiftRight') {
          shiftUpQueued = true;
        }
        if (e.code === bindings.shiftDown || e.code === 'ControlRight') {
          shiftDownQueued = true;
        }
        if (e.code === bindings.recover) {
          recoverQueued = true;
        }
      }
      keysDown.add(e.code);
      audio.resume();
    };

    const onKeyUp = (e: KeyboardEvent) => {
      keysDown.delete(e.code);
    };

    const clearInputs = () => {
      keysDown.clear();
      shiftUpQueued = false;
      shiftDownQueued = false;
      recoverQueued = false;
      keyboardSteerRamp = 0;
      const tc = touchControlsRef.current?.current;
      if (tc) {
        tc.throttle = false;
        tc.brake = false;
        tc.steerLeft = false;
        tc.steerRight = false;
        tc.steerAxis = null;
        tc.handbrake = false;
        tc.clutch = false;
        tc.nitro = false;
        tc.shiftUpQueued = false;
        tc.shiftDownQueued = false;
        tc.recoverQueued = false;
      }
    };

    const onVisibility = () => {
      if (document.hidden) clearInputs();
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', clearInputs);
    document.addEventListener('visibilitychange', onVisibility);

    const applyGraphicsQuality = (quality: PlayerProgress['settings']['graphicsQuality']) => {
      currentGraphicsQuality = quality;
      if (isSoftwareGl || quality === 'low') {
        renderer.setPixelRatio(1);
        renderer.shadowMap.enabled = false;
        keyLight.castShadow = false;
      } else if (quality === 'medium') {
        renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.35));
        renderer.shadowMap.enabled = true;
        keyLight.castShadow = true;
      } else {
        renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
        renderer.shadowMap.enabled = true;
        keyLight.castShadow = true;
      }
    };
    applyGraphicsQuality(progressRef.current.settings.graphicsQuality);

    const ensureShowcase = (targetCarId: CarId, targetColor?: string) => {
      if (!showcaseGroup) {
        showcaseGroup = new THREE.Group();

        const floorMat = new THREE.MeshStandardMaterial({
          map: textures.zelbetDeckMap,
          color: 0x2a313c,
          roughness: 0.86,
          metalness: 0.08,
        });
        const paddockFloor = new THREE.Mesh(new THREE.CircleGeometry(46, 48), floorMat);
        paddockFloor.rotation.x = -Math.PI / 2;
        paddockFloor.position.y = -0.18;
        paddockFloor.receiveShadow = true;
        showcaseGroup.add(paddockFloor);

        const plinthMat = new THREE.MeshStandardMaterial({
          map: textures.zelbetDeckMap,
          color: 0x646e7d,
          roughness: 0.65,
          metalness: 0.25,
        });
        const plinth = new THREE.Mesh(new THREE.CylinderGeometry(5.6, 6.0, 0.18, 48), plinthMat);
        plinth.position.y = -0.09;
        plinth.receiveShadow = true;
        showcaseGroup.add(plinth);

        const steelLipMat = new THREE.MeshStandardMaterial({
          color: 0x1c212b,
          roughness: 0.45,
          metalness: 0.72,
        });
        const steelLip = new THREE.Mesh(new THREE.TorusGeometry(5.85, 0.09, 10, 56), steelLipMat);
        steelLip.rotation.x = Math.PI / 2;
        steelLip.position.y = -0.05;
        showcaseGroup.add(steelLip);

        const amberRingMat = new THREE.MeshStandardMaterial({
          color: 0xf59e0b,
          emissive: 0xf59e0b,
          emissiveIntensity: 1.5,
          roughness: 0.3,
        });
        const amberRing = new THREE.Mesh(new THREE.TorusGeometry(5.68, 0.032, 8, 64), amberRingMat);
        amberRing.rotation.x = Math.PI / 2;
        amberRing.position.y = 0.005;
        showcaseGroup.add(amberRing);

        const gantryMat = new THREE.MeshStandardMaterial({
          color: 0x151922,
          roughness: 0.6,
          metalness: 0.65,
        });
        const stripLightMat = new THREE.MeshBasicMaterial({ color: 0xffe4b5 });
        for (const gz of [-11.5, -21]) {
          const postL = new THREE.Mesh(new THREE.BoxGeometry(0.45, 7.2, 0.45), gantryMat);
          postL.position.set(-9.5, 3.4, gz);
          const postR = new THREE.Mesh(new THREE.BoxGeometry(0.45, 7.2, 0.45), gantryMat);
          postR.position.set(9.5, 3.4, gz);
          const beam = new THREE.Mesh(new THREE.BoxGeometry(19.6, 0.48, 0.52), gantryMat);
          beam.position.set(0, 6.9, gz);
          const strip = new THREE.Mesh(new THREE.BoxGeometry(11.5, 0.08, 0.14), stripLightMat);
          strip.position.set(0, 6.62, gz);
          showcaseGroup.add(postL, postR, beam, strip);
        }

        const towerMat = new THREE.MeshStandardMaterial({
          map: textures.concreteWallMap,
          color: 0x3b424f,
          roughness: 0.9,
        });
        const towerPositions = [
          [-26, 8, -32],
          [28, 12, -36],
          [-38, 15, -18],
          [34, 6, -16],
          [0, 18, -46],
        ];
        for (const [tx, ty, tz] of towerPositions) {
          const b = new THREE.Mesh(new THREE.BoxGeometry(11, 36, 11), towerMat);
          b.position.set(tx, ty - 14, tz);
          showcaseGroup.add(b);
        }
        scene.add(showcaseGroup);
      }

      if (showcaseCarId !== targetCarId || showcaseCarColor !== targetColor) {
        if (showcaseCarRig) {
          showcaseGroup.remove(showcaseCarRig.root);
        }
        showcaseCarRig = buildCarModel(targetCarId, textures.shadowDiscMap, 0.02, targetColor, isSoftwareGl);
        showcaseGroup.add(showcaseCarRig.root);
        showcaseCarId = targetCarId;
        showcaseCarColor = targetColor;
      }

      scene.background = new THREE.Color('#0c1016');
      scene.fog = new THREE.FogExp2('#0c1016', 0.017);
      keyLight.color.setHex(0xfff2db);
      keyLight.intensity = 2.05;
      rimLight.color.setHex(0x60a5fa);
      rimLight.intensity = 0.9;
      hemiLight.intensity = 0.72;
    };

    const disposeWorldGroup = () => {
      if (worldGroup) {
        scene.remove(worldGroup);
        worldGroup.traverse((obj) => {
          if ((obj as THREE.Mesh).isMesh) {
            const m = obj as THREE.Mesh;
            m.geometry?.dispose();
          }
        });
        worldGroup = null;
      }
      playerRig = null;
      ghostRig = null;
      rivalRigs = [];
    };

    const setupPlayableRun = () => {
      if (showcaseGroup) showcaseGroup.visible = false;
      disposeWorldGroup();

      const curMode = modeRef.current;
      const tId = curMode === 'drift_tutorial' ? 'drift_academy' : trackIdRef.current;
      const cId = carIdRef.current;
      const prog = progressRef.current;
      const track = TRACK_CATALOG[tId];

      scene.background = new THREE.Color(track.skyColor);
      scene.fog = new THREE.Fog(track.fogColor, 120, track.isElevatedZelbet ? 560 : 420);
      if (track.theme === 'katowice_night') {
        keyLight.color.setHex(0xc4dbff);
        keyLight.intensity = 1.4;
        hemiLight.intensity = 0.95;
      } else {
        keyLight.color.setHex(0xfff1d6);
        keyLight.intensity = 1.85;
        hemiLight.intensity = 0.78;
      }

      const spline = buildTrackSpline(track, 16);
      currentSpline = spline;

      minimapPts = [];
      for (let i = 0; i < spline.samples.length; i += Math.max(1, Math.floor(spline.samples.length / 56))) {
        const s = spline.samples[i];
        minimapPts.push({ x: s.x, z: s.z });
      }
      minimapObstacles = track.obstacles.map((o) => ({ x: o.x, z: o.z }));

      worldGroup = buildTrackEnvironment(track, spline, textures);

      // Training mode adds 3D racing-line & braking-zone ribbon
      if (curMode === 'training') {
        const lineMesh = buildTrainingRacingLineMesh(spline);
        worldGroup.add(lineMesh);
      }
      scene.add(worldGroup);

      const preset = getAutoPresetForEvent(track.eventType);
      const build = prog.carBuilds[cId][preset];
      const stats = computeCarStats(cId, build, curMode, prog.sandboxGierkowoz, prog);

      const playerStartIdx = track.eventType === 'race' ? spline.samples.length - 6 : 2;
      playerSim = createInitialVehicleState(
        spline,
        stats,
        playerStartIdx,
        track.eventType === 'race' && curMode !== 'training' ? -2.8 : 0,
      );
      if (track.eventType === 'race') {
        playerSim.totalProgress = playerSim.lastT - 1;
      }

      const customColor = prog.carColors?.[cId];
      playerRig = buildCarModel(cId, textures.shadowDiscMap, stats.rideHeightDrop, customColor, isSoftwareGl);
      playerRig.root.rotation.order = 'YXZ';
      playerRig.root.position.set(playerSim.x, playerSim.y, playerSim.z);
      playerRig.root.rotation.y = -playerSim.heading;
      worldGroup.add(playerRig.root);

      // Ghost car in Training mode if saved ghost exists
      candidateGhostFrames = [];
      ghostSampleAccum = 0;
      activeSavedGhost = curMode === 'training' ? prog.ghostRuns?.[tId] : undefined;
      if (curMode === 'training' && activeSavedGhost && activeSavedGhost.frames.length > 0) {
        const gCarId = activeSavedGhost.carId in CAR_CATALOG ? activeSavedGhost.carId : cId;
        ghostRig = buildCarModel(gCarId, textures.shadowDiscMap, 0.02, '#38bdf8', true);
        const ghostMat = new THREE.MeshBasicMaterial({
          color: 0x38bdf8,
          transparent: true,
          opacity: 0.36,
          depthWrite: false,
        });
        ghostRig.root.traverse((obj) => {
          if ((obj as THREE.Mesh).isMesh) {
            (obj as THREE.Mesh).material = ghostMat;
          }
        });
        ghostRig.root.rotation.order = 'YXZ';
        const f0 = activeSavedGhost.frames[0];
        ghostRig.root.position.set(f0.x, f0.y, f0.z);
        ghostRig.root.rotation.y = -f0.h;
        worldGroup.add(ghostRig.root);
      } else {
        ghostRig = null;
      }

      // Rivals: Boss 1v1 or 7 AI Rivals (solo in Drift, Training, or Drift Academy)
      if (isBossDuelRef.current) {
        const boss = createBossGierekRival(spline);
        rivalsSim = [boss];
        const bossRig = buildCarModel('gierkowoz', textures.shadowDiscMap, 0.02, '#7f1d1d', isSoftwareGl);
        bossRig.root.rotation.order = 'YXZ';
        bossRig.root.position.set(boss.x, boss.y, boss.z);
        bossRig.root.rotation.y = -boss.heading;
        worldGroup.add(bossRig.root);
        rivalRigs = [bossRig];
      } else if (track.eventType === 'race' && curMode !== 'training' && curMode !== 'drift_tutorial') {
        const rivalPool = CAR_ORDER.filter((id) => id !== 'gierkowoz' && id !== cId);
        rivalsSim = createAiRivals(spline, difficultyRef.current, AI_RIVAL_NAMES, rivalPool);
        rivalRigs = rivalsSim.map((r) => {
          const rig = buildCarModel(r.carId, textures.shadowDiscMap, 0.02, undefined, isSoftwareGl);
          rig.root.rotation.order = 'YXZ';
          rig.root.position.set(r.x, r.y, r.z);
          rig.root.rotation.y = -r.heading;
          worldGroup!.add(rig.root);
          return rig;
        });
      } else {
        rivalsSim = [];
        rivalRigs = [];
      }

      for (const p of smokePool) {
        p.active = false;
        p.y = -100;
      }
      for (let i = 0; i < SKID_POOL_SIZE; i++) {
        skidPool[i].active = false;
        skidPool[i].y = -100;
        _dummyObj.position.set(0, -200, 0);
        _dummyObj.scale.set(0.01, 0.01, 0.01);
        _dummyObj.updateMatrix();
        skidMesh.setMatrixAt(i, _dummyObj.matrix);
      }
      skidMesh.instanceMatrix.needsUpdate = true;
      skidEmitAccum = 0;

      for (let i = 0; i < DEBRIS_POOL_SIZE; i++) {
        debrisPool[i].active = false;
        debrisPool[i].y = -200;
        _dummyObj.position.set(0, -200, 0);
        _dummyObj.scale.set(0.01, 0.01, 0.01);
        _dummyObj.updateMatrix();
        debrisMesh.setMatrixAt(i, _dummyObj.matrix);
      }
      debrisMesh.instanceMatrix.needsUpdate = true;

      const fwdX = Math.cos(playerSim.heading);
      const fwdZ = Math.sin(playerSim.heading);
      camPos.set(playerSim.x - fwdX * 9.5, playerSim.y + 4.2, playerSim.z - fwdZ * 9.5);
      camTarget.set(playerSim.x + fwdX * 9, playerSim.y + 1.2, playerSim.z + fwdZ * 9);
      camera.position.copy(camPos);
      camera.lookAt(camTarget);

      elapsedRaceSec = 0;
      // Instant start in Drift Academy, full 3..2..1 countdown in Races & Boss Duel!
      countdownSec = curMode === 'drift_tutorial' ? 0 : 3.0;
      lastBeepSecond = 4;
      runReported = false;
      drillReportedDone = false;
      lastDrillState = null;
      clearInputs();

      audio.init(stats.soundProfile, prog.muted, stats.isElectric, prog.settings);
    };

    const handleResize = () => {
      const w = container.clientWidth || window.innerWidth;
      const h = container.clientHeight || window.innerHeight;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    const resizeObs = new ResizeObserver(handleResize);
    resizeObs.observe(container);

    let frameId = 0;
    let disposed = false;
    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) return;
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 70);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    let lastFrameMs = performance.now();
    let telemetryAccum = 0;
    let physicsAccum = 0;
    let showcaseAngle = 0.6;

    const finalizeAndReportRun = (sim: VehicleSimState) => {
      if (runReported) return;
      runReported = true;
      const curMode = modeRef.current;
      const tId = curMode === 'drift_tutorial' ? 'drift_academy' : trackIdRef.current;
      const track = TRACK_CATALOG[tId];
      const cId = carIdRef.current;

      const standings =
        track.eventType === 'race' && currentSpline
          ? computeAdjustedRaceStandings(sim, rivalsSim, track, currentSpline, elapsedRaceSec)
          : {
              playerAdjustedTimeSec: Number(((sim.finished ? sim.finishTimeSec : elapsedRaceSec) + sim.penaltySec).toFixed(2)),
              finalPosition: 1,
              beatBoss: true,
            };

      const baseTimeSec = sim.finished ? sim.finishTimeSec : elapsedRaceSec;
      const finalDriftPts = Math.round(sim.totalDriftPoints + (sim.eliminated ? 0 : sim.currentDriftPoints));

      if (curMode === 'training' && track.eventType === 'race' && sim.finished && !sim.eliminated && candidateGhostFrames.length > 4) {
        onSaveGhostRunRef.current?.(track.id, {
          carId: cId,
          adjustedTimeSec: standings.playerAdjustedTimeSec,
          frames: candidateGhostFrames,
        });
      }

      onRunCompleteRef.current({
        eventType: track.eventType,
        mode: curMode,
        isBossDuel: isBossDuelRef.current,
        trackId: track.id,
        trackName: track.name,
        carId: cId,
        carName: CAR_CATALOG[cId].name,
        difficulty: difficultyRef.current,
        position: standings.finalPosition,
        totalRacers: isBossDuelRef.current ? 2 : track.eventType === 'race' && curMode !== 'training' ? 8 : 1,
        baseTimeSec,
        penaltySec: sim.penaltySec,
        recoveryCount: sim.recoveryCount,
        timeSec: standings.playerAdjustedTimeSec,
        driftPoints: finalDriftPts,
        maxComboMult: sim.maxComboMult,
        eliminated: sim.eliminated,
        eliminationReason: sim.eliminationReason,
        drillCompleted: curMode === 'drift_tutorial' && sim.drillCompleted ? driftDrillIdRef.current : undefined,
      });
    };

    const tick = () => {
      if (disposed) return;
      const nowMs = performance.now();
      const rawDt = Math.max(0.001, (nowMs - lastFrameMs) / 1000);
      lastFrameMs = nowMs;
      const dt = Math.min(rawDt, 0.05);
      const curScreen = screenRef.current;

      const progNow = progressRef.current;
      audio.setVolumes(progNow.muted, progNow.settings);
      if (progNow.settings.graphicsQuality !== currentGraphicsQuality) {
        applyGraphicsQuality(progNow.settings.graphicsQuality);
      }

      if ((curScreen === 'playing' || curScreen === 'paused' || curScreen === 'gameover') && runNonceRef.current !== activeRunNonce) {
        activeRunNonce = runNonceRef.current;
        physicsAccum = 0;
        setupPlayableRun();
      }

      if (finishDriftTriggerRef.current !== activeFinishTrigger) {
        activeFinishTrigger = finishDriftTriggerRef.current;
        const activeTrackId = modeRef.current === 'drift_tutorial' ? 'drift_academy' : trackIdRef.current;
        if (playerSim && TRACK_CATALOG[activeTrackId].eventType === 'drift' && !runReported) {
          playerSim.finished = true;
          playerSim.finishTimeSec = elapsedRaceSec;
          finalizeAndReportRun(playerSim);
        }
      }

      if (resetDrillNonceRef.current !== activeResetDrillNonce) {
        activeResetDrillNonce = resetDrillNonceRef.current;
        if (playerSim && currentSpline && modeRef.current === 'drift_tutorial') {
          const track = TRACK_CATALOG.drift_academy;
          const preset = getAutoPresetForEvent('drift');
          const build = progNow.carBuilds[carIdRef.current][preset];
          const stats = computeCarStats(carIdRef.current, build, modeRef.current, progNow.sandboxGierkowoz, progNow);
          recoverVehicleToTrack(playerSim, stats, track, currentSpline, false);
          playerSim.drillProgressSec = 0;
          playerSim.drillCompleted = false;
          playerSim.drillFeedback = null;
          playerSim.transitionCount = 0;
          drillReportedDone = false;
        }
      }

      if (curScreen === 'title' || curScreen === 'hub') {
        if (worldGroup) worldGroup.visible = false;
        cockpitGroup.visible = false;
        ensureShowcase(carIdRef.current, progNow.carColors?.[carIdRef.current]);
        if (showcaseGroup) showcaseGroup.visible = true;

        showcaseAngle += dt * 0.28;
        const radius = curScreen === 'title' ? 6.2 : 6.6;
        const camY = curScreen === 'title' ? 1.85 : 2.15;
        camera.position.set(
          Math.cos(showcaseAngle) * radius,
          camY,
          Math.sin(showcaseAngle) * radius,
        );
        if (curScreen === 'title') {
          camera.lookAt(-Math.sin(showcaseAngle) * 1.45, 0.55, Math.cos(showcaseAngle) * 1.45);
        } else {
          camera.lookAt(0, 0.65, 0);
        }

        if (showcaseCarRig?.mixerDrum) {
          showcaseCarRig.mixerDrum.rotation.x += dt * 0.8;
        }
        keyLight.position.set(14, 22, 12);
        keyLight.target.position.set(0, 0, 0);
        audio.updateContinuous(800, 7000, 0, 0, 0, true);
      } else if (playerSim && playerRig && currentSpline) {
        if (worldGroup) worldGroup.visible = true;
        if (showcaseGroup) showcaseGroup.visible = false;

        const curMode = modeRef.current;
        const tId = curMode === 'drift_tutorial' ? 'drift_academy' : trackIdRef.current;
        const track = TRACK_CATALOG[tId];
        const cId = carIdRef.current;
        const preset = getAutoPresetForEvent(track.eventType);
        const build = progNow.carBuilds[cId][preset];
        const stats = computeCarStats(cId, build, curMode, progNow.sandboxGierkowoz, progNow);

        // Handle Recover Request (from HUD button, keybind, or mobile touch button)
        if (recoverTriggerNonceRef.current !== activeRecoverTrigger) {
          activeRecoverTrigger = recoverTriggerNonceRef.current;
          recoverQueued = true;
        }

        if (curScreen === 'playing') {
          const wallStep = document.hidden ? 0 : Math.min(rawDt, 0.25);

          if (countdownSec > 0) {
            countdownSec = Math.max(0, countdownSec - wallStep);
            const ceilSec = Math.ceil(countdownSec);
            if (ceilSec < lastBeepSecond && ceilSec >= 1) {
              lastBeepSecond = ceilSec;
              audio.playOneShot('countdown');
            }
            if (countdownSec === 0) {
              audio.playOneShot('go');
            }
          } else {
            elapsedRaceSec += wallStep;
          }

          if (recoverQueued && !playerSim.eliminated && !playerSim.finished) {
            recoverQueued = false;
            const applyPen = curMode !== 'training' && curMode !== 'drift_tutorial';
            recoverVehicleToTrack(playerSim, stats, track, currentSpline, applyPen);
            audio.playOneShot('recover');
          }

          const countdownActive = countdownSec > 0;
          const tc = touchControlsRef.current?.current;

          const steerRawLeft = isActionActive('steerLeft') || Boolean(tc?.steerLeft) ? -1 : 0;
          const steerRawRight = isActionActive('steerRight') || Boolean(tc?.steerRight) ? 1 : 0;
          const targetDigitalSteer = steerRawLeft + steerRawRight;
          const steerSens = progNow.settings.steeringSensitivity;

          if (tc && typeof tc.steerAxis === 'number' && Math.abs(tc.steerAxis) > 0.02) {
            keyboardSteerRamp = Math.max(-1, Math.min(1, tc.steerAxis * steerSens));
          } else if (targetDigitalSteer !== 0) {
            keyboardSteerRamp += (targetDigitalSteer - keyboardSteerRamp) * Math.min(1, dt * 8.5 * steerSens);
          } else {
            keyboardSteerRamp += (0 - keyboardSteerRamp) * Math.min(1, dt * 13);
            if (Math.abs(keyboardSteerRamp) < 0.01) keyboardSteerRamp = 0;
          }

          const inputs: ControlInputs = {
            throttle: isActionActive('throttle') || tc?.throttle ? 1 : 0,
            brake: isActionActive('brake') || tc?.brake ? 1 : 0,
            steer: Math.max(-1, Math.min(1, keyboardSteerRamp)),
            handbrake: isActionActive('handbrake') || Boolean(tc?.handbrake),
            clutch: isActionActive('clutch') || Boolean(tc?.clutch),
            nitro: isActionActive('nitro') || Boolean(tc?.nitro),
            shiftUpPressed: shiftUpQueued || Boolean(tc?.shiftUpQueued),
            shiftDownPressed: shiftDownQueued || Boolean(tc?.shiftDownQueued),
          };
          shiftUpQueued = false;
          shiftDownQueued = false;
          if (tc) {
            tc.shiftUpQueued = false;
            tc.shiftDownQueued = false;
            tc.recoverQueued = false;
          }

          // Fixed-timestep accumulator for frame-rate independent realistic physics
          physicsAccum = Math.min(physicsAccum + dt, FIXED_PHYSICS_DT * 6);
          while (physicsAccum >= FIXED_PHYSICS_DT) {
            physicsAccum -= FIXED_PHYSICS_DT;
            const stepInputs: ControlInputs = {
              ...inputs,
              shiftUpPressed: inputs.shiftUpPressed,
              shiftDownPressed: inputs.shiftDownPressed,
            };
            inputs.shiftUpPressed = false;
            inputs.shiftDownPressed = false;

            const stepRes = stepVehiclePhysics(
              playerSim,
              stats,
              stepInputs,
              track,
              currentSpline,
              transmissionRef.current,
              preset,
              FIXED_PHYSICS_DT,
              elapsedRaceSec,
              countdownActive,
            );

            for (const ev of stepRes.events) {
              if (ev === 'shift' || ev === 'crash' || ev === 'przekladka' || ev === 'bank' || ev === 'nitro' || ev === 'fall') {
                audio.playOneShot(ev);
              }
            }

            if (stepRes.brokenBarriers.length > 0 && worldGroup) {
              const breakFn = worldGroup.userData.breakBarrierSegment as
                | ((segmentIdx: number, side: -1 | 1) => void)
                | undefined;
              for (const bb of stepRes.brokenBarriers) {
                breakFn?.(bb.segmentIdx, bb.side);
                for (let shard = 0; shard < 4; shard++) {
                  const d = debrisPool[debrisCursor];
                  debrisCursor = (debrisCursor + 1) % DEBRIS_POOL_SIZE;
                  d.active = true;
                  d.x = bb.x + (Math.random() - 0.5) * 2.2;
                  d.y = bb.y + 0.3 + Math.random() * 0.5;
                  d.z = bb.z + (Math.random() - 0.5) * 2.2;
                  const spread = 0.45 + Math.random() * 0.7;
                  d.vx = playerSim.vx * spread + (Math.random() - 0.5) * 9;
                  d.vy = 4.5 + Math.random() * 6.5;
                  d.vz = playerSim.vz * spread + (Math.random() - 0.5) * 9;
                  d.rx = Math.random() * 3;
                  d.ry = Math.random() * 3;
                  d.rz = Math.random() * 3;
                  d.age = 0;
                  d.maxAge = 2.1;
                }
              }
            }

            for (let i = 0; i < rivalsSim.length; i++) {
              stepAiRival(
                rivalsSim[i],
                currentSpline,
                track,
                playerSim.totalProgress,
                FIXED_PHYSICS_DT,
                elapsedRaceSec,
                countdownActive,
              );
            }
          }

          // Drift Academy interactive drill evaluator
          if (curMode === 'drift_tutorial') {
            lastDrillState = evaluateDriftAcademyDrill(playerSim, inputs, driftDrillIdRef.current, dt);
            if (lastDrillState.completed && !drillReportedDone) {
              drillReportedDone = true;
              audio.playOneShot('bank');
              onDrillCompletedRef.current?.(driftDrillIdRef.current);
            }
          } else {
            lastDrillState = null;
          }

          // Training Ghost Recording & Playback
          if (curMode === 'training' && !countdownActive && !playerSim.finished && !playerSim.eliminated) {
            ghostSampleAccum += dt;
            if (ghostSampleAccum >= 0.1 && candidateGhostFrames.length < 1800) {
              ghostSampleAccum = 0;
              candidateGhostFrames.push({
                t: Number(elapsedRaceSec.toFixed(2)),
                x: Number(playerSim.x.toFixed(2)),
                y: Number(playerSim.y.toFixed(2)),
                z: Number(playerSim.z.toFixed(2)),
                h: Number(playerSim.heading.toFixed(3)),
                p: Number(playerRig.root.rotation.z.toFixed(3)),
                r: Number(playerRig.bodyGroup.rotation.x.toFixed(3)),
              });
            }
            if (ghostRig && activeSavedGhost) {
              const gPose = sampleGhostRun(activeSavedGhost, elapsedRaceSec);
              if (gPose) {
                ghostRig.root.visible = true;
                ghostRig.root.position.set(gPose.x, gPose.y, gPose.z);
                ghostRig.root.rotation.y = -gPose.h;
                ghostRig.root.rotation.z = gPose.p;
                ghostRig.bodyGroup.rotation.x = gPose.r;
              } else {
                ghostRig.root.visible = false;
              }
            }
          }

          // Visual updates for player car
          const playerSample = currentSpline.samples[playerSim.sampleIndex];
          const slopePitch = playerSample ? Math.asin(THREE.MathUtils.clamp(playerSample.ty, -0.35, 0.35)) : 0;
          const waterBob = playerSim.inWater ? Math.sin(elapsedRaceSec * 4.2) * 0.08 : 0;
          playerRig.root.position.set(playerSim.x, playerSim.y + waterBob, playerSim.z);
          playerRig.root.rotation.y = -playerSim.heading;
          playerRig.root.rotation.z += (slopePitch - playerRig.root.rotation.z) * Math.min(1, dt * 12);

          const fwdSpeed = playerSim.vx * Math.cos(playerSim.heading) + playerSim.vz * Math.sin(playerSim.heading);
          const latSpeed = -playerSim.vx * Math.sin(playerSim.heading) + playerSim.vz * Math.cos(playerSim.heading);
          const latG = (playerSim.angularVel * fwdSpeed * 0.08 + latSpeed * 0.45) / Math.max(0.7, stats.suspensionStiffness);
          const targetRoll = THREE.MathUtils.clamp(-latG * 0.012, -0.095, 0.095);
          const targetPitch = THREE.MathUtils.clamp((-playerSim.longAccelSmooth * 0.0045) / Math.max(0.7, stats.suspensionStiffness), -0.055, 0.055);
          playerRig.bodyGroup.rotation.x += (targetRoll - playerRig.bodyGroup.rotation.x) * Math.min(1, dt * 11);
          playerRig.bodyGroup.rotation.z += (targetPitch - playerRig.bodyGroup.rotation.z) * Math.min(1, dt * 11);

          playerRig.frontLeftPivot.rotation.y = -playerSim.wheelSteerAngle;
          playerRig.frontRightPivot.rotation.y = -playerSim.wheelSteerAngle;
          for (const w of playerRig.wheels) {
            w.rotation.z = -playerSim.wheelSpinAngle;
          }
          if (playerRig.mixerDrum) {
            playerRig.mixerDrum.rotation.x += dt * (1.2 + playerSim.rpm / 2000);
          }
          playerRig.brakeLightsMat.emissiveIntensity = inputs.brake > 0 || inputs.handbrake ? 3.0 : 0.65;
          for (const fl of playerRig.nitroFlames) {
            fl.visible = playerSim.nitroActive;
            if (playerSim.nitroActive) {
              fl.scale.x = 0.8 + Math.random() * 0.55;
            }
          }
          for (const bf of playerRig.backfireFlames) {
            bf.visible = playerSim.backfireTimer > 0 && !playerSim.nitroActive;
            if (bf.visible) {
              bf.scale.set(0.75 + Math.random() * 0.7, 0.9 + Math.random() * 0.35, 0.9 + Math.random() * 0.35);
            }
          }

          for (let i = 0; i < rivalsSim.length; i++) {
            const r = rivalsSim[i];
            const rig = rivalRigs[i];
            if (!rig) continue;
            const rSample = currentSpline.samples[r.sampleIndex];
            const rPitch = rSample ? Math.asin(THREE.MathUtils.clamp(rSample.ty, -0.35, 0.35)) : 0;
            rig.root.position.set(r.x, r.y, r.z);
            rig.root.rotation.y = -r.heading;
            rig.root.rotation.z = rPitch;
            for (const w of rig.wheels) w.rotation.z = -r.wheelSpinAngle;
            if (rig.mixerDrum) rig.mixerDrum.rotation.x += dt * 2.5;
          }

          // Smoke & Skidmarks scaled by graphics quality
          const speedKmh = Math.hypot(playerSim.vx, playerSim.vz) * 3.6;
          const emitSmoke = currentGraphicsQuality !== 'low' && (playerSim.isDrifting || (inputs.handbrake && speedKmh > 18)) && !playerSim.fallingOff;
          if (emitSmoke) {
            const p = smokePool[smokeCursor];
            smokeCursor = (smokeCursor + 1) % SMOKE_POOL_SIZE;
            p.active = true;
            p.x = playerSim.x - Math.cos(playerSim.heading) * 1.3 + (Math.random() - 0.5) * 1.0;
            p.y = playerSim.y + 0.32;
            p.z = playerSim.z - Math.sin(playerSim.heading) * 1.3 + (Math.random() - 0.5) * 1.0;
            p.vx = (Math.random() - 0.5) * 1.2;
            p.vy = 0.85 + Math.random() * 1.0;
            p.vz = (Math.random() - 0.5) * 1.2;
            p.age = 0;
            p.maxAge = 0.55 + Math.random() * 0.35;
            p.scale = playerSim.inWater ? 0.35 : 0.55;

            if (!playerSim.inWater) {
              skidEmitAccum += dt;
              if (skidEmitAccum >= (currentGraphicsQuality === 'medium' ? 0.08 : 0.045)) {
                skidEmitAccum = 0;
                const carDims = CAR_CATALOG[cId].dimensions;
                const rearDist = carDims.wheelBase * 0.5;
                const halfTrack = carDims.width * 0.45;
                const cosH = Math.cos(playerSim.heading);
                const sinH = Math.sin(playerSim.heading);
                const velAngle = Math.atan2(playerSim.vz, playerSim.vx);
                for (const side of [-1, 1]) {
                  const sm = skidPool[skidCursor];
                  skidCursor = (skidCursor + 1) % SKID_POOL_SIZE;
                  sm.active = true;
                  sm.x = playerSim.x - cosH * rearDist - sinH * (halfTrack * side);
                  sm.y = playerSim.y + 0.055;
                  sm.z = playerSim.z - sinH * rearDist + cosH * (halfTrack * side);
                  sm.rotY = -velAngle + Math.PI / 2;
                  _dummyObj.position.set(sm.x, sm.y, sm.z);
                  _dummyObj.rotation.set(0, sm.rotY, 0);
                  _dummyObj.scale.set(1, 1, 1);
                  _dummyObj.updateMatrix();
                  skidMesh.setMatrixAt(skidCursor, _dummyObj.matrix);
                }
                skidMesh.instanceMatrix.needsUpdate = true;
              }
            }
          }

          for (let i = 0; i < SMOKE_POOL_SIZE; i++) {
            const p = smokePool[i];
            if (p.active) {
              p.age += dt;
              if (p.age >= p.maxAge) {
                p.active = false;
                _dummyObj.position.set(0, -200, 0);
                _dummyObj.scale.set(0.01, 0.01, 0.01);
              } else {
                p.x += p.vx * dt;
                p.y += p.vy * dt;
                p.z += p.vz * dt;
                const life = p.age / p.maxAge;
                const s = (0.65 + life * 2.1) * p.scale;
                _dummyObj.position.set(p.x, p.y, p.z);
                _dummyObj.rotation.set(0, 0, 0);
                _dummyObj.scale.set(s, s, s);
              }
            } else {
              _dummyObj.position.set(0, -200, 0);
              _dummyObj.scale.set(0.01, 0.01, 0.01);
            }
            _dummyObj.updateMatrix();
            smokeMesh.setMatrixAt(i, _dummyObj.matrix);
          }
          smokeMesh.instanceMatrix.needsUpdate = true;

          let debrisDirty = false;
          for (let i = 0; i < DEBRIS_POOL_SIZE; i++) {
            const d = debrisPool[i];
            if (d.active) {
              debrisDirty = true;
              d.age += dt;
              if (d.age >= d.maxAge) {
                d.active = false;
                _dummyObj.position.set(0, -200, 0);
                _dummyObj.scale.set(0.01, 0.01, 0.01);
              } else {
                d.vy -= 18 * dt;
                d.x += d.vx * dt;
                d.y += d.vy * dt;
                d.z += d.vz * dt;
                if (d.y < playerSim.y + 0.15) {
                  d.y = playerSim.y + 0.15;
                  d.vy = Math.abs(d.vy) * 0.35;
                  d.vx *= 0.85;
                  d.vz *= 0.85;
                }
                d.rx += dt * 5.2;
                d.ry += dt * 4.1;
                d.rz += dt * 6.4;
                const fade = Math.max(0.1, 1 - d.age / d.maxAge);
                _dummyObj.position.set(d.x, d.y, d.z);
                _dummyObj.rotation.set(d.rx, d.ry, d.rz);
                _dummyObj.scale.set(fade, fade, fade);
              }
              _dummyObj.updateMatrix();
              debrisMesh.setMatrixAt(i, _dummyObj.matrix);
            }
          }
          if (debrisDirty) debrisMesh.instanceMatrix.needsUpdate = true;

          const slipRad = Math.atan2(latSpeed, Math.abs(fwdSpeed) + 0.1);
          const slipDeg = (slipRad * 180) / Math.PI;
          audio.updateContinuous(playerSim.rpm, stats.redlineRpm, inputs.throttle, slipDeg, speedKmh, false);

          if ((playerSim.finished || playerSim.eliminated) && !runReported) {
            finalizeAndReportRun(playerSim);
          }
        } else {
          audio.updateContinuous(stats.idleRpm, stats.redlineRpm, 0, 0, 0, true);
        }

        // Camera Rig with user camera sensitivity
        const camMode = cameraModeRef.current;
        const camSens = progNow.settings.cameraSensitivity;
        const fwdX = Math.cos(playerSim.heading);
        const fwdZ = Math.sin(playerSim.heading);
        const carHeight = CAR_CATALOG[cId].dimensions.height;

        for (const part of playerRig.cabinExteriorParts) {
          part.visible = camMode !== 'first';
        }

        if (camMode === 'first') {
          cockpitGroup.visible = true;
          steeringWheel.rotation.z = -playerSim.wheelSteerAngle * 2.2;
          _vec3A.set(playerSim.x + fwdX * 0.2, playerSim.y + carHeight * 0.85, playerSim.z + fwdZ * 0.2);
          _vec3B.set(playerSim.x + fwdX * 26, playerSim.y + carHeight * 0.72, playerSim.z + fwdZ * 26);
          camPos.lerp(_vec3A, 1 - Math.exp(-26 * camSens * dt));
          camTarget.lerp(_vec3B, 1 - Math.exp(-24 * camSens * dt));
        } else {
          cockpitGroup.visible = false;
          if (camMode === 'top') {
            _vec3A.set(playerSim.x - fwdX * 4, playerSim.y + 38, playerSim.z - fwdZ * 4);
            _vec3B.set(playerSim.x + fwdX * 8, playerSim.y, playerSim.z + fwdZ * 8);
          } else if (camMode === 'far') {
            _vec3A.set(playerSim.x - fwdX * 15.5, playerSim.y + 6.8, playerSim.z - fwdZ * 15.5);
            _vec3B.set(playerSim.x + fwdX * 10, playerSim.y + 1.4, playerSim.z + fwdZ * 10);
          } else {
            const velLen = Math.hypot(playerSim.vx, playerSim.vz);
            const lookDirX = velLen > 4 ? fwdX * 0.7 + (playerSim.vx / velLen) * 0.3 : fwdX;
            const lookDirZ = velLen > 4 ? fwdZ * 0.7 + (playerSim.vz / velLen) * 0.3 : fwdZ;
            _vec3A.set(playerSim.x - lookDirX * 8.4, playerSim.y + 3.4, playerSim.z - lookDirZ * 8.4);
            _vec3B.set(playerSim.x + fwdX * 9, playerSim.y + 1.25, playerSim.z + fwdZ * 9);
          }
          const dampK = (camMode === 'top' ? 10 : 12) * camSens;
          camPos.lerp(_vec3A, 1 - Math.exp(-dampK * dt));
          camTarget.lerp(_vec3B, 1 - Math.exp(-15 * camSens * dt));
        }

        const shake = playerSim.cameraTrauma * playerSim.cameraTrauma * 0.45;
        camera.position.set(
          camPos.x + (Math.random() - 0.5) * shake,
          camPos.y + (Math.random() - 0.5) * shake,
          camPos.z + (Math.random() - 0.5) * shake,
        );
        camera.lookAt(camTarget);

        keyLight.position.set(playerSim.x + 55, playerSim.y + 85, playerSim.z + 40);
        keyLight.target.position.set(playerSim.x, playerSim.y, playerSim.z);

        // Push Live Telemetry (~12Hz)
        telemetryAccum += dt;
        if (telemetryAccum >= 0.08) {
          telemetryAccum = 0;
          const speedKmh = Math.round(Math.hypot(playerSim.vx, playerSim.vz) * 3.6);
          const fwdSpeedNow = playerSim.vx * fwdX + playerSim.vz * fwdZ;
          const latSpeedNow = -playerSim.vx * fwdZ + playerSim.vz * fwdX;
          const slipDegNow = Math.round((Math.atan2(latSpeedNow, Math.abs(fwdSpeedNow) + 0.1) * 180) / Math.PI);

          let position = 1;
          let topRival: AiRivalSim | null = null;
          if (track.eventType === 'race' && rivalsSim.length > 0) {
            const standing = computeAdjustedRaceStandings(playerSim, rivalsSim, track, currentSpline, elapsedRaceSec);
            position = standing.finalPosition;
            for (const r of rivalsSim) {
              if (!topRival || r.totalProgress > topRival.totalProgress) topRival = r;
            }
          }

          const bossRival = isBossDuelRef.current ? rivalsSim[0] : null;
          const bossDialogue = isBossDuelRef.current
            ? countdownSec > 0
              ? 'Pomożecie?! Zobaczmy, czy dogonisz mój Gierkowóz!'
              : bossRival && playerSim.totalProgress > bossRival.totalProgress + 0.015
                ? 'Obywatelu, mocne tempo — ale partia łatwo nie odpuszcza!'
                : 'Polska rośnie w siłę, a mój Gierkowóz odjeżdża!'
            : null;

          // Compute ghost time delta in Training mode
          let ghostDeltaSec: number | null = null;
          if (curMode === 'training' && activeSavedGhost && activeSavedGhost.frames.length > 2) {
            const frac = Math.min(1, Math.max(0, playerSim.totalProgress / Math.max(1, track.laps)));
            const estGhostTimeAtFrac = frac * activeSavedGhost.adjustedTimeSec;
            ghostDeltaSec = Number((elapsedRaceSec + playerSim.penaltySec - estGhostTimeAtFrac).toFixed(2));
          }

          const tcNow = touchControlsRef.current?.current;
          onTelemetryRef.current({
            carId: cId,
            horsepower: stats.horsepower,
            speedKmh,
            rpm: Math.round(playerSim.rpm),
            redlineRpm: stats.redlineRpm,
            gear: playerSim.gear,
            clutchPressed: isActionActive('clutch') || Boolean(tcNow?.clutch),
            clutchSlip: playerSim.clutchSlip,
            turboBoostBar: Number(playerSim.turboBoostBar.toFixed(1)),
            nitroPct: Math.round(playerSim.nitroPct),
            nitroActive: playerSim.nitroActive,
            backfireActive: playerSim.backfireTimer > 0,
            steeringAngleDeg: Math.round((playerSim.wheelSteerAngle * 180) / Math.PI),
            slipAngleDeg: slipDegNow,
            isDrifting: playerSim.isDrifting,
            driftDirection: playerSim.driftDirection,
            currentDriftPoints: Math.round(playerSim.currentDriftPoints),
            totalDriftPoints: Math.round(playerSim.totalDriftPoints),
            driftDurationSec: Number(playerSim.driftDurationSec.toFixed(1)),
            baseComboMult: playerSim.baseComboMult,
            obstacleNearMult: playerSim.obstacleNearMult,
            edgeDangerMult: playerSim.edgeDangerMult,
            activeMultiplier: playerSim.activeMultiplier,
            nearObstacleLabel: playerSim.nearObstacleLabel,
            nearEdgeActive: playerSim.nearEdgeActive,
            transitionCount: playerSim.transitionCount,
            offTrackPenalty: playerSim.offTrackPenalty,
            surface: playerSim.dominantSurface,
            wheelSurfaces: playerSim.wheelSurfaces,
            wheelLoads: playerSim.wheelLoads,
            brokenBarriersCount: Math.floor(playerSim.brokenBarriers.size / 3),
            throttleInput: isActionActive('throttle') || tcNow?.throttle ? 1 : 0,
            brakeInput: isActionActive('brake') || tcNow?.brake ? 1 : 0,
            handbrakeActive: isActionActive('handbrake') || Boolean(tcNow?.handbrake),
            latG: Number((playerSim.latAccelSmooth / 9.81).toFixed(2)),
            longG: Number((playerSim.longAccelSmooth / 9.81).toFixed(2)),
            lap: Math.min(track.laps, playerSim.lap),
            totalLaps: track.laps,
            position,
            totalRacers: isBossDuelRef.current ? 2 : track.eventType === 'race' && curMode !== 'training' ? 8 : 1,
            elapsedTimeSec: elapsedRaceSec,
            baseTimeSec: elapsedRaceSec,
            recoveryCount: playerSim.recoveryCount,
            penaltySec: playerSim.penaltySec,
            adjustedTimeSec: elapsedRaceSec + playerSim.penaltySec,
            currentLapSec: playerSim.currentLapSec,
            bestLapSec: playerSim.bestLapSec,
            countdownSec,
            eliminated: playerSim.eliminated,
            eliminationReason: playerSim.eliminationReason,
            finished: playerSim.finished,
            cutWarning: playerSim.cutWarning,
            cutWarningText: playerSim.cutWarningText,
            trainingTurnHint: playerSim.trainingTurnHint,
            trainingSuggestedSpeedKmh: playerSim.trainingSuggestedSpeedKmh,
            ghostDeltaSec,
            drillState: lastDrillState,
            inWater: playerSim.inWater,
            wheelCount: stats.wheelCount,
            minimapPoints: minimapPts,
            minimapObstacles,
            playerMinimapPos: { x: playerSim.x, z: playerSim.z, heading: playerSim.heading },
            rivalsMinimapPos: rivalsSim.map((r) => ({
              x: r.x,
              z: r.z,
              name: r.name,
              ahead: r.totalProgress > playerSim!.totalProgress,
              isLeader: r === topRival,
            })),
            activePreset: preset,
            installedEngineName: stats.engineName,
            isBossDuel: isBossDuelRef.current,
            bossDialogue,
            transmissionMode: transmissionRef.current,
            cameraMode: cameraModeRef.current,
            lastCallout: playerSim.lastCallout,
          });
        }
      }

      renderer.render(scene, camera);

      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        frameId = requestAnimationFrame(tick);
      }
    };

    tick();

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      resizeObs.disconnect();
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', clearInputs);
      document.removeEventListener('visibilitychange', onVisibility);
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', onContextRestored);
      audio.dispose();
      textures.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  return (
    <div
      ref={mountRef}
      data-testid="zelbet-3d-canvas"
      className="fixed inset-0 w-full h-full overflow-hidden bg-[#121417]"
    />
  );
};
