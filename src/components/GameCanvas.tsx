import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { SSAOPass } from 'three/addons/postprocessing/SSAOPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { RacingAudioEngine } from '../game/audio';
import { AI_RIVAL_NAMES, CAR_CATALOG, TRACK_CATALOG } from '../game/catalog';
import { GamepadBrand, GamepadManager } from '../game/gamepad';
import { createV7VehicleRig, V7VehicleRig } from '../game/v7Vehicles';
import {
  AiRivalSim,
  computeAdjustedRaceStandings,
  computeCarStats,
  computeLiveRacePosition,
  ControlInputs,
  createAiRivals,
  createBossGierekRival,
  createInitialVehicleState,
  evaluateDriftAcademyDrill,
  FIXED_PHYSICS_DT,
  recoverVehicleToTrack,
  resolveCarToCarCollision,
  sampleGhostRun,
  stepAiRival,
  stepVehiclePhysics,
  VehicleSimState,
} from '../game/physics';
import {
  computeCarRating,
  computeRatingPayoutMultiplier,
  getRivalCarPoolForDifficulty,
} from '../game/rating';
import { getAutoPresetForEvent } from '../game/progress';
import { detectKeyConflicts } from '../game/settings';
import { buildTrackSpline, TrackSpline } from '../game/spline';
import { createProceduralTextures } from '../game/textures';
import {
  buildTrackEnvironment,
  buildTrainingRacingLineMesh,
  updateDynamicRacingLineColors,
} from '../game/tracks3d';
import {
  AppScreen,
  CameraMode,
  CarId,
  CarLiveryConfig,
  DriftDrillId,
  DriftDrillState,
  GameMode,
  GhostFrame,
  GridEntry,
  LiveTelemetry,
  MpPlayerPose,
  MpPlayerSummary,
  PlayerProgress,
  RatingPayoutInfo,
  RebindAction,
  RunResultSnapshot,
  TouchControlState,
  TrackGhostRun,
  TrackId,
} from '../game/types';

export interface MultiplayerSessionConfig {
  active: boolean;
  roomCode: string;
  myPlayerId: string | null;
  remotePlayers: MpPlayerSummary[];
  remotePosesRef: React.MutableRefObject<Record<string, MpPlayerPose>>;
  collisionsEnabled?: boolean;
  onSendPose?: (pose: Omit<MpPlayerPose, 'playerId'>) => void;
  onFinishMp?: (finishTimeSec: number, penaltySec: number) => void;
}

export interface GarageCameraCommand {
  zoomDelta: number;
  resetNonce: number;
  autoRotateNonce: number;
}

interface GameCanvasProps {
  screen: AppScreen;
  mode: GameMode;
  isBossDuel: boolean;
  trackId: TrackId;
  driftDrillId: DriftDrillId;
  difficulty: number;
  selectedLaps?: number;
  isGarageOpen?: boolean;
  garagePreviewCarId?: CarId | null;
  garageCameraCmdRef?: React.MutableRefObject<GarageCameraCommand>;
  carId: CarId;
  progress: PlayerProgress;
  cameraMode: CameraMode;
  transmissionMode: 'auto' | 'manual';
  runNonce: number;
  finishDriftTrigger: number;
  recoverTriggerNonce: number;
  resetDrillNonce: number;
  skipIntroNonce?: number;
  touchInputRef?: React.MutableRefObject<TouchControlState>;
  multiplayerSession?: MultiplayerSessionConfig;
  onTelemetry: (t: LiveTelemetry) => void;
  onDrillCompleted?: (drillId: DriftDrillId) => void;
  onSaveGhostRun?: (trackId: TrackId, ghostRun: TrackGhostRun) => void;
  onGamepadStatusChange?: (status: { connected: boolean; brand: GamepadBrand; name: string }) => void;
  onGamepadPause?: () => void;
  onGamepadConfirm?: () => void;
  onCycleCamera?: () => void;
  onToggleTransmission?: () => void;
  onRunComplete: (
    result: Omit<RunResultSnapshot, 'cashEarned' | 'xpEarned' | 'leveledUp' | 'newLevel' | 'wonCampaignLevel'>,
  ) => void;
}

const SMOKE_POOL_SIZE = 220;
const SKID_POOL_SIZE = 260;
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
  selectedLaps,
  isGarageOpen = false,
  garagePreviewCarId = null,
  garageCameraCmdRef,
  carId,
  progress,
  cameraMode,
  transmissionMode,
  runNonce,
  finishDriftTrigger,
  recoverTriggerNonce,
  resetDrillNonce,
  skipIntroNonce = 0,
  touchInputRef,
  multiplayerSession,
  onTelemetry,
  onDrillCompleted,
  onSaveGhostRun,
  onGamepadStatusChange,
  onGamepadPause,
  onGamepadConfirm,
  onCycleCamera,
  onToggleTransmission,
  onRunComplete,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);

  const screenRef = useRef(screen);
  const modeRef = useRef(mode);
  const isBossDuelRef = useRef(isBossDuel);
  const trackIdRef = useRef(trackId);
  const driftDrillIdRef = useRef(driftDrillId);
  const difficultyRef = useRef(difficulty);
  const selectedLapsRef = useRef(selectedLaps);
  const isGarageOpenRef = useRef(isGarageOpen);
  const garagePreviewCarIdRef = useRef(garagePreviewCarId);
  const garageCmdRef = useRef(garageCameraCmdRef);
  const carIdRef = useRef(carId);
  const progressRef = useRef(progress);
  const cameraModeRef = useRef(cameraMode);
  const transmissionRef = useRef(transmissionMode);
  const onTelemetryRef = useRef(onTelemetry);
  const onDrillCompletedRef = useRef(onDrillCompleted);
  const onSaveGhostRunRef = useRef(onSaveGhostRun);
  const onGamepadStatusChangeRef = useRef(onGamepadStatusChange);
  const onGamepadPauseRef = useRef(onGamepadPause);
  const onGamepadConfirmRef = useRef(onGamepadConfirm);
  const onCycleCameraRef = useRef(onCycleCamera);
  const onToggleTransmissionRef = useRef(onToggleTransmission);
  const onRunCompleteRef = useRef(onRunComplete);
  const runNonceRef = useRef(runNonce);
  const finishDriftTriggerRef = useRef(finishDriftTrigger);
  const recoverTriggerNonceRef = useRef(recoverTriggerNonce);
  const resetDrillNonceRef = useRef(resetDrillNonce);
  const skipIntroNonceRef = useRef(skipIntroNonce);
  const touchControlsRef = useRef(touchInputRef);
  const mpSessionRef = useRef(multiplayerSession);

  screenRef.current = screen;
  modeRef.current = mode;
  isBossDuelRef.current = isBossDuel;
  trackIdRef.current = trackId;
  driftDrillIdRef.current = driftDrillId;
  difficultyRef.current = difficulty;
  selectedLapsRef.current = selectedLaps;
  isGarageOpenRef.current = isGarageOpen;
  garagePreviewCarIdRef.current = garagePreviewCarId;
  garageCmdRef.current = garageCameraCmdRef;
  carIdRef.current = carId;
  progressRef.current = progress;
  cameraModeRef.current = cameraMode;
  transmissionRef.current = transmissionMode;
  onTelemetryRef.current = onTelemetry;
  onDrillCompletedRef.current = onDrillCompleted;
  onSaveGhostRunRef.current = onSaveGhostRun;
  onGamepadStatusChangeRef.current = onGamepadStatusChange;
  onGamepadPauseRef.current = onGamepadPause;
  onGamepadConfirmRef.current = onGamepadConfirm;
  onCycleCameraRef.current = onCycleCamera;
  onToggleTransmissionRef.current = onToggleTransmission;
  onRunCompleteRef.current = onRunComplete;
  runNonceRef.current = runNonce;
  finishDriftTriggerRef.current = finishDriftTrigger;
  recoverTriggerNonceRef.current = recoverTriggerNonce;
  resetDrillNonceRef.current = resetDrillNonce;
  skipIntroNonceRef.current = skipIntroNonce;
  touchControlsRef.current = touchInputRef;
  mpSessionRef.current = multiplayerSession;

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
      0.25,
      3800,
    );

    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const studioEnvTexture = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
    pmremGenerator.dispose();
    scene.environment = studioEnvTexture;
    scene.environmentIntensity = 1.05;

    let composer: EffectComposer | null = null;
    let ssaoPass: SSAOPass | null = null;
    let bloomPass: UnrealBloomPass | null = null;
    let outputPass: OutputPass | null = null;
    if (!isSoftwareGl) {
      const initW = container.clientWidth || window.innerWidth;
      const initH = container.clientHeight || window.innerHeight;
      composer = new EffectComposer(renderer);
      const renderPass = new RenderPass(scene, camera);
      composer.addPass(renderPass);

      ssaoPass = new SSAOPass(scene, camera, initW, initH);
      ssaoPass.kernelRadius = 10;
      ssaoPass.minDistance = 0.004;
      ssaoPass.maxDistance = 0.14;
      composer.addPass(ssaoPass);

      const initBloomStrength =
        typeof progressRef.current.settings.bloomStrength === 'number'
          ? progressRef.current.settings.bloomStrength
          : 0.14;
      bloomPass = new UnrealBloomPass(
        new THREE.Vector2(Math.max(1, Math.floor(initW * 0.5)), Math.max(1, Math.floor(initH * 0.5))),
        initBloomStrength,
        0.28,
        1.05,
      );
      composer.addPass(bloomPass);

      outputPass = new OutputPass();
      composer.addPass(outputPass);
    }

    const createVolumetricConeMaterial = (colorHex: number, baseOpacity: number) =>
      new THREE.ShaderMaterial({
        uniforms: {
          uColor: { value: new THREE.Color(colorHex) },
          uOpacity: { value: baseOpacity },
          uTime: { value: 0 },
        },
        vertexShader: `
          varying vec2 vUv;
          varying vec3 vNormalView;
          varying vec3 vViewDir;
          void main() {
            vUv = uv;
            vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
            vNormalView = normalize(normalMatrix * normal);
            vViewDir = normalize(-mvPosition.xyz);
            gl_Position = projectionMatrix * mvPosition;
          }
        `,
        fragmentShader: `
          uniform vec3 uColor;
          uniform float uOpacity;
          uniform float uTime;
          varying vec2 vUv;
          varying vec3 vNormalView;
          varying vec3 vViewDir;
          void main() {
            float fresnel = pow(abs(dot(vNormalView, vViewDir)), 1.65);
            float verticalFade = smoothstep(0.0, 0.22, vUv.y) * smoothstep(1.0, 0.12, vUv.y);
            float shimmer = 0.88 + 0.12 * sin(vUv.y * 14.0 - uTime * 1.4 + vUv.x * 6.28318);
            float alpha = fresnel * verticalFade * shimmer * uOpacity;
            gl_FragColor = vec4(uColor, alpha);
          }
        `,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
      });

    const showcaseVolumetricMats: THREE.ShaderMaterial[] = [];
    let showcaseVolumetricGroup: THREE.Group | null = null;
    let trackVolumetricGroup: THREE.Group | null = null;
    let trackVolumetricMats: THREE.ShaderMaterial[] = [];
    let volumetricTime = 0;

    const hemiLight = new THREE.HemisphereLight(0xa5c8e8, 0x3b332b, 0.78);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xfff1d6, 1.9);
    keyLight.position.set(80, 120, 60);
    keyLight.castShadow = !isSoftwareGl;
    keyLight.shadow.mapSize.set(2048, 2048);
    keyLight.shadow.camera.near = 12;
    keyLight.shadow.camera.far = 250;
    keyLight.shadow.camera.left = -62;
    keyLight.shadow.camera.right = 62;
    keyLight.shadow.camera.top = 62;
    keyLight.shadow.camera.bottom = -62;
    keyLight.shadow.bias = -0.00035;
    keyLight.shadow.normalBias = 0.03;
    scene.add(keyLight);
    scene.add(keyLight.target);

    const rimLight = new THREE.DirectionalLight(0x88b8ff, 0.55);
    rimLight.position.set(-70, 50, -80);
    scene.add(rimLight);

    // Showroom fill light (follows camera loosely when inspecting car in Hub/Garage)
    const showroomFillLight = new THREE.PointLight(0xf8fafc, 0, 28, 1.3);
    showroomFillLight.position.set(6, 3.6, 6);
    scene.add(showroomFillLight);

    const textures = createProceduralTextures(renderer);
    const audio = new RacingAudioEngine();
    const gamepad = new GamepadManager();
    let lastGpKey = '';
    const showcaseTexturesToDispose: THREE.Texture[] = [];

    // Smoke pool
    const smokeGeo = new THREE.SphereGeometry(0.42, 8, 6);
    const smokeMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.94,
      transparent: true,
      opacity: 0.48,
      depthWrite: false,
    });
    const smokeMesh = new THREE.InstancedMesh(smokeGeo, smokeMat, SMOKE_POOL_SIZE);
    const smokeTintColor = new THREE.Color(0xe2e8f0);
    for (let i = 0; i < SMOKE_POOL_SIZE; i++) {
      smokeMesh.setColorAt(i, smokeTintColor);
    }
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
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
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
    let showcaseCarRig: V7VehicleRig | null = null;
    let showcaseCarId: CarId | null = null;
    let showcaseCarColor: string | undefined = undefined;
    let showcaseLiveryKey = '';

    let playerRig: V7VehicleRig | null = null;
    let ghostRig: V7VehicleRig | null = null;
    let racingLineMesh: THREE.Mesh | null = null;
    let racingLineColorAccum = 0;
    let rivalRigs: V7VehicleRig[] = [];
    let rivalPrevHeadings: number[] = [];
    const mpRemoteRigs = new Map<string, V7VehicleRig>();
    let currentSpline: TrackSpline | null = null;
    let playerSim: VehicleSimState | null = null;
    let rivalsSim: AiRivalSim[] = [];

    let elapsedRaceSec = 0;
    let introCutsceneSec = 0;
    let introCutsceneTotalSec = 4.4;
    let countdownSec = 3.0;
    let lastBeepSecond = 4;
    let activeRunNonce = -1;
    let activeFinishTrigger = finishDriftTrigger;
    let activeRecoverTrigger = recoverTriggerNonce;
    let activeResetDrillNonce = resetDrillNonce;
    let activeSkipIntroNonce = skipIntroNonce;
    let runReported = false;
    let drillReportedDone = false;
    let lastDrillState: DriftDrillState | null = null;
    let currentRatingInfo: RatingPayoutInfo | null = null;
    let currentIntroGrid: GridEntry[] = [];
    let gridCenterX = 0;
    let gridCenterY = 0;
    let gridCenterZ = 0;
    let gridHeading = 0;

    let candidateGhostFrames: GhostFrame[] = [];
    let ghostSampleAccum = 0;
    let activeSavedGhost: TrackGhostRun | undefined = undefined;
    let trainingSectorSplits: Array<number | null> = [null, null, null, null];
    let trainingSectorTimesForSave: number[] = [];
    let trainingPrevSectorIdx = 0;
    let trainingLastSectorIdx: number | null = null;
    let trainingLastSectorDeltaSec: number | null = null;
    let currentGraphicsQuality = progress.settings.graphicsQuality;
    let currentGraphicsKey = '';
    let currentVolumetricEnabled = progress.settings.volumetricLightEnabled !== false;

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

    const applyGraphicsSettings = (settings: PlayerProgress['settings'], isOnTrack = false) => {
      const quality = settings.graphicsQuality;
      const ibl = settings.iblEnabled !== false;
      const toneMapping = settings.toneMappingEnabled !== false;
      const softShadows = settings.softShadowsEnabled !== false;
      const ao = settings.ambientOcclusionEnabled !== false;
      const bloom = settings.bloomEnabled !== false;
      const userBloomStrength =
        typeof settings.bloomStrength === 'number' && Number.isFinite(settings.bloomStrength)
          ? Math.max(0, Math.min(0.5, settings.bloomStrength))
          : 0.14;
      // While driving on tracks, keep bloom strictly subtle at 8% (0.04 of 0.50 max).
      const bloomStrength = isOnTrack ? 0.04 : userBloomStrength;
      const volumetric = settings.volumetricLightEnabled !== false;

      const nextKey = `${quality}|${ibl ? 1 : 0}|${toneMapping ? 1 : 0}|${softShadows ? 1 : 0}|${ao ? 1 : 0}|${bloom ? 1 : 0}|${bloomStrength.toFixed(3)}|${isOnTrack ? 1 : 0}|${volumetric ? 1 : 0}`;
      if (nextKey === currentGraphicsKey) return;
      currentGraphicsKey = nextKey;
      currentGraphicsQuality = quality;
      currentVolumetricEnabled = volumetric;

      if (isSoftwareGl || quality === 'low') {
        renderer.setPixelRatio(1);
      } else if (quality === 'medium') {
        renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.35));
      } else {
        renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
      }

      // 1. Image-Based Lighting (IBL)
      scene.environment = ibl ? studioEnvTexture : null;
      scene.environmentIntensity = ibl ? 1.05 : 0.0;

      // 2. Tone Mapping (ACES Filmic vs Linear)
      renderer.toneMapping = toneMapping ? THREE.ACESFilmicToneMapping : THREE.NoToneMapping;
      renderer.toneMappingExposure = toneMapping ? 1.12 : 1.0;

      // 3. Soft Shadows (PCFSoftShadowMap)
      const shadowsOn = !isSoftwareGl && softShadows && quality !== 'low';
      renderer.shadowMap.enabled = shadowsOn;
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      keyLight.castShadow = shadowsOn;
      keyLight.shadow.radius = quality === 'high' ? 4 : 2.5;
      const wantShadowSize = quality === 'high' ? 2048 : 1024;
      if (keyLight.shadow.mapSize.x !== wantShadowSize) {
        keyLight.shadow.mapSize.set(wantShadowSize, wantShadowSize);
        keyLight.shadow.map?.dispose();
        keyLight.shadow.map = null;
      }

      // 4. Ambient Occlusion (SSAO) & 5. Bloom (UnrealBloomPass)
      if (ssaoPass) {
        ssaoPass.enabled = !isSoftwareGl && ao;
      }
      if (bloomPass) {
        bloomPass.strength = bloomStrength;
        bloomPass.enabled = !isSoftwareGl && bloom && bloomStrength > 0.001;
      }

      // 6. Volumetric Light Shafts
      if (showcaseVolumetricGroup) showcaseVolumetricGroup.visible = volumetric;
      if (trackVolumetricGroup) trackVolumetricGroup.visible = volumetric;
    };
    const initialOnTrack = screenRef.current === 'playing' || screenRef.current === 'paused' || screenRef.current === 'gameover';
    applyGraphicsSettings(progressRef.current.settings, initialOnTrack);

    const createTwilightSkyTexture = () => {
      const c = document.createElement('canvas');
      c.width = 512;
      c.height = 256;
      const ctx = c.getContext('2d')!;
      const grad = ctx.createLinearGradient(0, 0, 0, c.height);
      grad.addColorStop(0.0, '#050814');
      grad.addColorStop(0.28, '#0f1730');
      grad.addColorStop(0.46, '#271e42');
      grad.addColorStop(0.56, '#7a3329');
      grad.addColorStop(0.62, '#d97706');
      grad.addColorStop(0.66, '#0f1422');
      grad.addColorStop(1.0, '#070a11');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, c.width, c.height);

      // Subtle sunset glow disc behind the skyline
      const sunGrad = ctx.createRadialGradient(c.width * 0.52, c.height * 0.56, 6, c.width * 0.52, c.height * 0.56, 120);
      sunGrad.addColorStop(0, 'rgba(253, 224, 71, 0.72)');
      sunGrad.addColorStop(0.35, 'rgba(249, 115, 22, 0.42)');
      sunGrad.addColorStop(1, 'rgba(249, 115, 22, 0)');
      ctx.fillStyle = sunGrad;
      ctx.fillRect(0, 0, c.width, c.height);

      // Subtle stars near zenith
      for (let i = 0; i < 85; i++) {
        const sx = (i * 197) % c.width;
        const sy = (i * 53) % Math.floor(c.height * 0.42);
        const alpha = 0.25 + ((i * 29) % 55) / 100;
        ctx.fillStyle = `rgba(226, 232, 240, ${alpha})`;
        ctx.fillRect(sx, sy, i % 7 === 0 ? 2 : 1, i % 7 === 0 ? 2 : 1);
      }

      const tex = new THREE.CanvasTexture(c);
      tex.colorSpace = THREE.SRGBColorSpace;
      showcaseTexturesToDispose.push(tex);
      return tex;
    };

    const createSkyscraperWindowsTexture = () => {
      const c = document.createElement('canvas');
      c.width = 128;
      c.height = 256;
      const ctx = c.getContext('2d')!;
      ctx.fillStyle = '#070a12';
      ctx.fillRect(0, 0, c.width, c.height);

      for (let row = 8; row < c.height - 8; row += 12) {
        const litRow = (row * 17) % 5 !== 0;
        for (let col = 8; col < c.width - 8; col += 14) {
          const hash = (row * 31 + col * 13) % 100;
          if (litRow && hash > 34) {
            ctx.fillStyle =
              hash > 86 ? '#7dd3fc' : hash > 58 ? '#fcd34d' : '#f59e0b';
            ctx.globalAlpha = 0.45 + ((hash % 40) / 100);
            ctx.fillRect(col, row, 8, 5);
          } else {
            ctx.fillStyle = '#111827';
            ctx.globalAlpha = 0.85;
            ctx.fillRect(col, row, 8, 5);
          }
        }
      }
      ctx.globalAlpha = 1;
      const tex = new THREE.CanvasTexture(c);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.RepeatWrapping;
      showcaseTexturesToDispose.push(tex);
      return tex;
    };

    const createDeckGridTexture = () => {
      const c = document.createElement('canvas');
      c.width = 256;
      c.height = 256;
      const ctx = c.getContext('2d')!;
      ctx.fillStyle = '#141923';
      ctx.fillRect(0, 0, 256, 256);

      ctx.strokeStyle = 'rgba(148, 163, 184, 0.14)';
      ctx.lineWidth = 2;
      for (let p = 0; p <= 256; p += 64) {
        ctx.beginPath();
        ctx.moveTo(p, 0);
        ctx.lineTo(p, 256);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(0, p);
        ctx.lineTo(256, p);
        ctx.stroke();
      }
      // Faint damp specular patches
      for (let i = 0; i < 6; i++) {
        const rx = ((i * 73) % 210) + 20;
        const ry = ((i * 119) % 210) + 20;
        const g = ctx.createRadialGradient(rx, ry, 4, rx, ry, 48);
        g.addColorStop(0, 'rgba(56, 189, 248, 0.08)');
        g.addColorStop(1, 'rgba(56, 189, 248, 0)');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, 256, 256);
      }

      const tex = new THREE.CanvasTexture(c);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.RepeatWrapping;
      tex.repeat.set(9, 9);
      showcaseTexturesToDispose.push(tex);
      return tex;
    };

    const ensureShowcase = (
      targetCarId: CarId,
      targetColor?: string,
      targetLivery?: Partial<CarLiveryConfig>,
    ) => {
      if (!showcaseGroup) {
        showcaseGroup = new THREE.Group();

        // 1. Twilight gradient sky dome with sunset glow & stars
        const skyMat = new THREE.MeshBasicMaterial({
          map: createTwilightSkyTexture(),
          side: THREE.BackSide,
          fog: false,
        });
        const skyDome = new THREE.Mesh(new THREE.SphereGeometry(175, 32, 20), skyMat);
        skyDome.rotation.y = Math.PI * 0.92;
        showcaseGroup.add(skyDome);

        // 2. Reflective wet dark rooftop arena deck
        const deckMat = new THREE.MeshStandardMaterial({
          map: createDeckGridTexture(),
          color: 0x3b4454,
          roughness: 0.24,
          metalness: 0.45,
        });
        const paddockFloor = new THREE.Mesh(new THREE.CircleGeometry(56, 64), deckMat);
        paddockFloor.rotation.x = -Math.PI / 2;
        paddockFloor.position.y = -0.18;
        paddockFloor.receiveShadow = true;
        showcaseGroup.add(paddockFloor);

        // Checkered motorsport kerb ring around the outer turntable apron
        const kerbAmberMat = new THREE.MeshStandardMaterial({ color: 0xf59e0b, emissive: 0xd97706, emissiveIntensity: 0.3, roughness: 0.5 });
        const kerbDarkMat = new THREE.MeshStandardMaterial({ color: 0x161b26, roughness: 0.65 });
        const kerbSegs = 40;
        for (let i = 0; i < kerbSegs; i++) {
          const ang = (i / kerbSegs) * Math.PI * 2;
          const kb = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.08, 0.55), i % 2 === 0 ? kerbAmberMat : kerbDarkMat);
          kb.position.set(Math.cos(ang) * 11.4, -0.14, Math.sin(ang) * 11.4);
          kb.rotation.y = -ang + Math.PI / 2;
          showcaseGroup.add(kb);
        }

        // 3. Elevated carbon-steel turntable with dual neon halo rings
        const plinthMat = new THREE.MeshStandardMaterial({
          map: textures.zelbetDeckMap,
          color: 0x333c4b,
          roughness: 0.42,
          metalness: 0.45,
        });
        const plinth = new THREE.Mesh(new THREE.CylinderGeometry(5.35, 5.85, 0.18, 56), plinthMat);
        plinth.position.y = -0.09;
        plinth.receiveShadow = true;
        showcaseGroup.add(plinth);

        const steelLipMat = new THREE.MeshStandardMaterial({
          color: 0x1e2532,
          roughness: 0.32,
          metalness: 0.85,
        });
        const steelLip = new THREE.Mesh(new THREE.TorusGeometry(5.65, 0.09, 10, 64), steelLipMat);
        steelLip.rotation.x = Math.PI / 2;
        steelLip.position.y = -0.05;
        showcaseGroup.add(steelLip);

        const amberRingMat = new THREE.MeshStandardMaterial({
          color: 0xfbbf24,
          emissive: 0xf59e0b,
          emissiveIntensity: 2.1,
          roughness: 0.2,
        });
        const amberRing = new THREE.Mesh(new THREE.TorusGeometry(5.48, 0.04, 8, 64), amberRingMat);
        amberRing.rotation.x = Math.PI / 2;
        amberRing.position.y = 0.015;
        showcaseGroup.add(amberRing);

        const cyanRingMat = new THREE.MeshStandardMaterial({
          color: 0x7dd3fc,
          emissive: 0x38bdf8,
          emissiveIntensity: 1.85,
          roughness: 0.2,
        });
        const cyanRing = new THREE.Mesh(new THREE.TorusGeometry(7.2, 0.032, 8, 64), cyanRingMat);
        cyanRing.rotation.x = Math.PI / 2;
        cyanRing.position.y = -0.15;
        showcaseGroup.add(cyanRing);

        // Radial accent light ticks around plinth
        for (let i = 0; i < 8; i++) {
          const a = (i / 8) * Math.PI * 2;
          const tickMesh = new THREE.Mesh(
            new THREE.BoxGeometry(0.12, 0.025, 0.9),
            i % 2 === 0 ? amberRingMat : cyanRingMat,
          );
          tickMesh.position.set(Math.cos(a) * 6.45, -0.16, Math.sin(a) * 6.45);
          tickMesh.rotation.y = -a + Math.PI / 2;
          showcaseGroup.add(tickMesh);
        }

        // 4. Three angled LED motorsport light-arches framing the car
        const trussMat = new THREE.MeshStandardMaterial({
          color: 0x161c27,
          roughness: 0.5,
          metalness: 0.78,
        });
        const warmLedMat = new THREE.MeshBasicMaterial({ color: 0xfde68a });
        const coolLedMat = new THREE.MeshBasicMaterial({ color: 0x7dd3fc });
        const archConfigs = [
          { z: -7.5, span: 15.5, h: 6.2, tilt: 0.14, mat: warmLedMat },
          { z: -14.0, span: 19.2, h: 7.4, tilt: 0.08, mat: coolLedMat },
          { z: -21.5, span: 23.0, h: 8.6, tilt: 0.04, mat: warmLedMat },
        ];
        for (const cfg of archConfigs) {
          const arch = new THREE.Group();
          arch.position.set(0, 0, cfg.z);
          arch.rotation.x = cfg.tilt;
          const half = cfg.span * 0.5;
          const postL = new THREE.Mesh(new THREE.BoxGeometry(0.38, cfg.h, 0.42), trussMat);
          postL.position.set(-half, cfg.h * 0.5 - 0.18, 0);
          const postR = new THREE.Mesh(new THREE.BoxGeometry(0.38, cfg.h, 0.42), trussMat);
          postR.position.set(half, cfg.h * 0.5 - 0.18, 0);
          const beam = new THREE.Mesh(new THREE.BoxGeometry(cfg.span + 0.45, 0.4, 0.45), trussMat);
          beam.position.set(0, cfg.h - 0.18, 0);
          const ledH = new THREE.Mesh(new THREE.BoxGeometry(cfg.span * 0.78, 0.08, 0.12), cfg.mat);
          ledH.position.set(0, cfg.h - 0.42, 0.08);
          const ledL = new THREE.Mesh(new THREE.BoxGeometry(0.08, cfg.h * 0.7, 0.12), cfg.mat);
          ledL.position.set(-half + 0.24, cfg.h * 0.48, 0.1);
          const ledR = new THREE.Mesh(new THREE.BoxGeometry(0.08, cfg.h * 0.7, 0.12), cfg.mat);
          ledR.position.set(half - 0.24, cfg.h * 0.48, 0.1);
          arch.add(postL, postR, beam, ledH, ledL, ledR);
          showcaseGroup.add(arch);
        }

        // 5. Fresnel-softened volumetric spotlight cones (arena + overhead car key shafts)
        showcaseVolumetricGroup = new THREE.Group();
        const beamGroupL = new THREE.Group();
        beamGroupL.position.set(-14, 0, -24);
        const beamGroupR = new THREE.Group();
        beamGroupR.position.set(14, 0, -24);
        const beamGeo = new THREE.ConeGeometry(5.6, 42, 24, 1, true);
        beamGeo.translate(0, 21, 0);
        const beamMatCyan = createVolumetricConeMaterial(0x38bdf8, 0.14);
        const beamMatAmber = createVolumetricConeMaterial(0xf59e0b, 0.14);
        showcaseVolumetricMats.push(beamMatCyan, beamMatAmber);
        beamGroupL.add(new THREE.Mesh(beamGeo, beamMatCyan));
        beamGroupR.add(new THREE.Mesh(beamGeo, beamMatAmber));
        beamGroupL.rotation.z = -0.32;
        beamGroupR.rotation.z = 0.28;
        showcaseVolumetricGroup.add(beamGroupL, beamGroupR);

        // Two subtle overhead studio shafts illuminating the turntable car
        const heroBeamGeo = new THREE.ConeGeometry(4.4, 9.5, 24, 1, true);
        heroBeamGeo.translate(0, -4.75, 0);
        const heroMatWarm = createVolumetricConeMaterial(0xffedd5, 0.085);
        const heroMatCool = createVolumetricConeMaterial(0x7dd3fc, 0.075);
        showcaseVolumetricMats.push(heroMatWarm, heroMatCool);
        const heroShaftL = new THREE.Mesh(heroBeamGeo, heroMatWarm);
        heroShaftL.position.set(-2.6, 8.2, -1.6);
        heroShaftL.rotation.set(0.18, 0, -0.28);
        const heroShaftR = new THREE.Mesh(heroBeamGeo, heroMatCool);
        heroShaftR.position.set(2.8, 8.2, 1.8);
        heroShaftR.rotation.set(-0.18, 0, 0.28);
        showcaseVolumetricGroup.add(heroShaftL, heroShaftR);
        showcaseVolumetricGroup.visible = currentVolumetricEnabled;
        showcaseGroup.add(showcaseVolumetricGroup);

        // 6. Rich illuminated city skyline semicircle with aviation beacons
        const winTex = createSkyscraperWindowsTexture();
        const beaconMat = new THREE.MeshBasicMaterial({ color: 0xef4444 });
        const beaconGeo = new THREE.SphereGeometry(0.28, 6, 6);
        const towerDefs = [
          { a: -2.65, r: 44, w: 9, h: 32, d: 9 },
          { a: -2.35, r: 48, w: 11, h: 48, d: 10 },
          { a: -2.08, r: 42, w: 8, h: 28, d: 8 },
          { a: -1.82, r: 52, w: 13, h: 58, d: 12 },
          { a: -1.58, r: 58, w: 14, h: 66, d: 12 },
          { a: -1.32, r: 46, w: 10, h: 42, d: 10 },
          { a: -1.04, r: 50, w: 12, h: 54, d: 11 },
          { a: -0.78, r: 44, w: 9, h: 34, d: 9 },
          { a: -0.52, r: 48, w: 11, h: 45, d: 10 },
          { a: 0.45, r: 46, w: 10, h: 30, d: 9 },
          { a: 0.85, r: 52, w: 12, h: 44, d: 11 },
          { a: 1.38, r: 54, w: 13, h: 38, d: 12 },
          { a: 1.98, r: 50, w: 11, h: 36, d: 10 },
          { a: 2.55, r: 46, w: 10, h: 28, d: 9 },
        ];
        for (let i = 0; i < towerDefs.length; i++) {
          const td = towerDefs[i];
          const tx = Math.cos(td.a) * td.r;
          const tz = Math.sin(td.a) * td.r;
          const tMat = new THREE.MeshStandardMaterial({
            color: i % 3 === 0 ? 0x162032 : 0x1c2331,
            emissive: 0xffffff,
            emissiveMap: winTex,
            emissiveIntensity: 0.85,
            roughness: 0.45,
            metalness: 0.6,
          });
          const body = new THREE.Mesh(new THREE.BoxGeometry(td.w, td.h, td.d), tMat);
          body.position.set(tx, td.h * 0.5 - 6, tz);
          body.lookAt(0, td.h * 0.5 - 6, 0);
          showcaseGroup.add(body);

          if (td.h >= 40) {
            const crown = new THREE.Mesh(new THREE.BoxGeometry(td.w * 0.68, 3.2, td.d * 0.68), trussMat);
            crown.position.set(tx, td.h - 4.4, tz);
            showcaseGroup.add(crown);
            const beacon = new THREE.Mesh(beaconGeo, beaconMat);
            beacon.position.set(tx, td.h - 1.6, tz);
            showcaseGroup.add(beacon);
          }
        }

        // 7. Ambient glowing ember / dust motes
        const moteCount = isSoftwareGl ? 36 : 90;
        const motePositions = new Float32Array(moteCount * 3);
        const moteColors = new Float32Array(moteCount * 3);
        for (let i = 0; i < moteCount; i++) {
          const rad = 4 + Math.random() * 22;
          const ang = Math.random() * Math.PI * 2;
          motePositions[i * 3] = Math.cos(ang) * rad;
          motePositions[i * 3 + 1] = 0.4 + Math.random() * 8.5;
          motePositions[i * 3 + 2] = Math.sin(ang) * rad;
          const isAmber = i % 3 !== 0;
          moteColors[i * 3] = isAmber ? 0.98 : 0.28;
          moteColors[i * 3 + 1] = isAmber ? 0.68 : 0.78;
          moteColors[i * 3 + 2] = isAmber ? 0.18 : 0.98;
        }
        const moteGeo = new THREE.BufferGeometry();
        moteGeo.setAttribute('position', new THREE.BufferAttribute(motePositions, 3));
        moteGeo.setAttribute('color', new THREE.BufferAttribute(moteColors, 3));
        const moteCanvas = document.createElement('canvas');
        moteCanvas.width = 64;
        moteCanvas.height = 64;
        const mCtx = moteCanvas.getContext('2d')!;
        const mGrad = mCtx.createRadialGradient(32, 32, 0, 32, 32, 32);
        mGrad.addColorStop(0.0, 'rgba(255,255,255,1.0)');
        mGrad.addColorStop(0.32, 'rgba(255,255,255,0.65)');
        mGrad.addColorStop(1.0, 'rgba(255,255,255,0.0)');
        mCtx.fillStyle = mGrad;
        mCtx.fillRect(0, 0, 64, 64);
        const moteTex = new THREE.CanvasTexture(moteCanvas);
        showcaseTexturesToDispose.push(moteTex);

        const moteMat = new THREE.PointsMaterial({
          size: 0.24,
          map: moteTex,
          vertexColors: true,
          transparent: true,
          opacity: 0.62,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
        });
        const motes = new THREE.Points(moteGeo, moteMat);
        showcaseGroup.add(motes);

        // 7b. Overhead motorsport studio halo & outer light pillars (radius >= 15.8m so camera orbit never clips)
        const canopyGeo = new THREE.TorusGeometry(6.6, 0.085, 10, 64);
        const canopyMat = new THREE.MeshBasicMaterial({ color: 0xf8fafc });
        const canopyRing = new THREE.Mesh(canopyGeo, canopyMat);
        canopyRing.rotation.x = Math.PI / 2;
        canopyRing.position.y = 5.4;
        showcaseGroup.add(canopyRing);

        const canopyOuter = new THREE.Mesh(
          new THREE.TorusGeometry(7.05, 0.14, 10, 64),
          trussMat,
        );
        canopyOuter.rotation.x = Math.PI / 2;
        canopyOuter.position.y = 5.52;
        showcaseGroup.add(canopyOuter);

        for (let i = 0; i < 6; i++) {
          const ang = (i / 6) * Math.PI * 2 + Math.PI / 6;
          const px = Math.cos(ang) * 16.5;
          const pz = Math.sin(ang) * 16.5;
          const col = new THREE.Mesh(new THREE.BoxGeometry(0.55, 6.2, 0.55), trussMat);
          col.position.set(px, 2.9, pz);
          col.lookAt(0, 2.9, 0);
          showcaseGroup.add(col);
          const strip = new THREE.Mesh(
            new THREE.BoxGeometry(0.14, 4.6, 0.12),
            i % 2 === 0 ? warmLedMat : coolLedMat,
          );
          strip.position.set(Math.cos(ang) * 16.15, 2.8, Math.sin(ang) * 16.15);
          strip.lookAt(0, 2.8, 0);
          showcaseGroup.add(strip);
        }

        // Save animated handles
        showcaseGroup.userData.beamGroupL = beamGroupL;
        showcaseGroup.userData.beamGroupR = beamGroupR;
        showcaseGroup.userData.amberRingMat = amberRingMat;
        showcaseGroup.userData.cyanRingMat = cyanRingMat;
        showcaseGroup.userData.motes = motes;

        scene.add(showcaseGroup);
      }

      const livKey = targetLivery
        ? `${targetLivery.paintColor ?? ''}|${targetLivery.rimColor ?? ''}|${targetLivery.decalStyle ?? ''}|${targetLivery.decalColor ?? ''}`
        : '';
      if (showcaseCarId !== targetCarId) {
        if (showcaseCarRig) {
          showcaseGroup.remove(showcaseCarRig.root);
          showcaseCarRig.dispose();
        }
        showcaseCarRig = createV7VehicleRig(targetCarId, {
          shadowDiscMap: textures.shadowDiscMap,
          rideHeightDrop: 0.015,
          customPaintHex: targetColor,
          customLivery: targetLivery,
          isSoftwareGl,
          forceLod0: true,
        });
        showcaseGroup.add(showcaseCarRig.root);
        showcaseCarId = targetCarId;
        showcaseCarColor = targetColor;
        showcaseLiveryKey = livKey;
      } else if (showcaseCarRig && (showcaseCarColor !== targetColor || showcaseLiveryKey !== livKey)) {
        showcaseCarRig.setPaint(
          targetLivery?.paintColor || targetColor || '',
          targetLivery?.rimColor || '',
        );
        showcaseCarColor = targetColor;
        showcaseLiveryKey = livKey;
      }

      scene.background = new THREE.Color('#0c1222');
      scene.fog = new THREE.FogExp2('#161b30', 0.0085);
      keyLight.color.setHex(0xfff4e0);
      keyLight.intensity = 2.45;
      rimLight.color.setHex(0x38bdf8);
      rimLight.intensity = 1.65;
      hemiLight.color.setHex(0xdbeafe);
      hemiLight.groundColor.setHex(0x3b4458);
      hemiLight.intensity = 1.05;
    };

    const disposeWorldGroup = () => {
      for (const m of trackVolumetricMats) {
        m.dispose();
      }
      trackVolumetricMats = [];
      trackVolumetricGroup = null;
      if (worldGroup) {
        const amb = worldGroup.userData.ambientParticles as
          | { points: THREE.Points; texture?: THREE.Texture }
          | undefined;
        if (amb) {
          amb.points.geometry?.dispose();
          (amb.points.material as THREE.Material)?.dispose();
          amb.texture?.dispose();
        }
        const aw = worldGroup.userData.animatedWater as
          | {
              map?: THREE.Texture;
              bumpMap?: THREE.Texture;
              foamMat?: THREE.Material;
            }
          | undefined;
        if (aw) {
          aw.map?.dispose();
          aw.bumpMap?.dispose();
          aw.foamMat?.dispose();
        }
        // Detach and dispose V7 GLB vehicle rigs FIRST so cached template geometries
        // are NEVER disposed by the track worldGroup mesh traversal below!
        if (playerRig) {
          worldGroup.remove(playerRig.root);
          playerRig.dispose();
        }
        if (ghostRig) {
          worldGroup.remove(ghostRig.root);
          ghostRig.dispose();
        }
        for (const rRig of rivalRigs) {
          worldGroup.remove(rRig.root);
          rRig.dispose();
        }
        for (const mRig of mpRemoteRigs.values()) {
          worldGroup.remove(mRig.root);
          mRig.dispose();
        }
        mpRemoteRigs.clear();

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
      racingLineMesh = null;
      rivalRigs = [];
      rivalPrevHeadings = [];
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
      if (track.theme === 'katowice_night') {
        scene.fog = new THREE.Fog('#16162e', 110, 440);
        hemiLight.color.setHex(0x6366f1);
        hemiLight.groundColor.setHex(0x271e38);
        hemiLight.intensity = 0.85;
        keyLight.color.setHex(0xc4dbff);
        keyLight.intensity = 1.35;
        rimLight.color.setHex(0xf59e0b);
        rimLight.intensity = 0.72;
      } else if (track.isElevatedZelbet) {
        scene.fog = new THREE.Fog('#b46532', 140, 620);
        hemiLight.color.setHex(0xfcd34d);
        hemiLight.groundColor.setHex(0x3a2a24);
        hemiLight.intensity = 0.82;
        keyLight.color.setHex(0xffc978);
        keyLight.intensity = 2.05;
        rimLight.color.setHex(0x818cf8);
        rimLight.intensity = 0.78;
      } else if (track.theme === 'tatry_alpine') {
        scene.fog = new THREE.Fog('#c7ddf5', 140, 520);
        hemiLight.color.setHex(0xbfdbfe);
        hemiLight.groundColor.setHex(0x3b4958);
        hemiLight.intensity = 0.86;
        keyLight.color.setHex(0xffffff);
        keyLight.intensity = 1.95;
        rimLight.color.setHex(0x93c5fd);
        rimLight.intensity = 0.65;
      } else if (track.theme === 'coastal_hel') {
        scene.fog = new THREE.Fog('#bae6fd', 150, 540);
        hemiLight.color.setHex(0x7dd3fc);
        hemiLight.groundColor.setHex(0x6b5c43);
        hemiLight.intensity = 0.88;
        keyLight.color.setHex(0xfff7dc);
        keyLight.intensity = 1.98;
        rimLight.color.setHex(0x38bdf8);
        rimLight.intensity = 0.62;
      } else if (track.theme === 'nowa_huta' || track.theme === 'highway_a4') {
        scene.fog = new THREE.Fog('#94a3b8', 130, 480);
        hemiLight.color.setHex(0xcbd5e1);
        hemiLight.groundColor.setHex(0x3f3a34);
        hemiLight.intensity = 0.84;
        keyLight.color.setHex(0xffe7c2);
        keyLight.intensity = 1.78;
        rimLight.color.setHex(0x94a3b8);
        rimLight.intensity = 0.58;
      } else if (
        track.theme === 'parking_bestia' ||
        track.theme === 'parking_galeria' ||
        track.theme === 'drift_academy'
      ) {
        scene.fog = new THREE.Fog('#1e293b', 110, 400);
        hemiLight.color.setHex(0x94a3b8);
        hemiLight.groundColor.setHex(0x1f242e);
        hemiLight.intensity = 0.82;
        keyLight.color.setHex(0xffedd5);
        keyLight.intensity = 1.68;
        rimLight.color.setHex(0x60a5fa);
        rimLight.intensity = 0.72;
      } else {
        scene.fog = new THREE.Fog(track.fogColor, 130, 490);
        hemiLight.color.setHex(0x93c5fd);
        hemiLight.groundColor.setHex(0x3a422b);
        hemiLight.intensity = 0.8;
        keyLight.color.setHex(0xfff3d6);
        keyLight.intensity = 1.92;
        rimLight.color.setHex(0x7dd3fc);
        rimLight.intensity = 0.58;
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

      // Dynamic racing-line & braking-zone ribbon on race tracks (toggled by settings.dynamicRacingLine)
      if (track.eventType === 'race') {
        racingLineMesh = buildTrainingRacingLineMesh(spline);
        racingLineMesh.visible = prog.settings.dynamicRacingLine !== false || curMode === 'training';
        worldGroup.add(racingLineMesh);
      } else {
        racingLineMesh = null;
      }
      racingLineColorAccum = 0;
      // Atmospheric volumetric light shafts tinted to track mood (toggled by settings.volumetricLightEnabled)
      trackVolumetricGroup = new THREE.Group();
      const shaftColor =
        track.theme === 'katowice_night'
          ? 0x60a5fa
          : track.isElevatedZelbet
            ? 0xfbbf24
            : track.theme === 'bieszczady'
              ? 0xfde68a
              : track.theme === 'mazury_lake'
                ? 0xbae6fd
                : track.theme === 'silesia_gp'
                  ? 0xe2e8f0
                  : track.theme === 'tatry_alpine' || track.theme === 'coastal_hel'
                    ? 0xe0f2fe
                    : track.theme === 'parking_bestia' || track.theme === 'parking_galeria' || track.theme === 'drift_academy'
                      ? 0x93c5fd
                      : 0xffe6b0;
      const shaftOpacity = track.theme === 'katowice_night' ? 0.08 : 0.062;
      const shaftGeo = new THREE.ConeGeometry(24, 155, 18, 1, true);
      shaftGeo.translate(0, -77.5, 0);
      const shaftCount = 6;
      const stride = Math.max(1, Math.floor(spline.samples.length / shaftCount));
      for (let i = 0; i < shaftCount; i++) {
        const s = spline.samples[(i * stride) % spline.samples.length];
        const sMat = createVolumetricConeMaterial(
          track.theme === 'katowice_night' && i % 2 === 1 ? 0xf59e0b : shaftColor,
          shaftOpacity,
        );
        trackVolumetricMats.push(sMat);
        const shaft = new THREE.Mesh(shaftGeo, sMat);
        shaft.position.set(s.x + (i % 2 === 0 ? 22 : -22), s.y + 118, s.z);
        shaft.rotation.set(0.18, 0, -0.34);
        trackVolumetricGroup.add(shaft);
      }
      trackVolumetricGroup.visible = currentVolumetricEnabled;
      worldGroup.add(trackVolumetricGroup);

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
      const customLivery = prog.carLiveries?.[cId];
      playerRig = createV7VehicleRig(cId, {
        shadowDiscMap: textures.shadowDiscMap,
        rideHeightDrop: stats.rideHeightDrop,
        customPaintHex: customColor,
        customLivery,
        isSoftwareGl,
        forceLod0: true,
      });
      playerRig.root.rotation.order = 'YXZ';
      playerRig.root.position.set(playerSim.x, playerSim.y, playerSim.z);
      playerRig.root.rotation.y = -playerSim.heading;
      worldGroup.add(playerRig.root);

      // Ghost car in Training mode if saved ghost exists
      candidateGhostFrames = [];
      ghostSampleAccum = 0;
      trainingSectorSplits = [null, null, null, null];
      trainingSectorTimesForSave = [];
      trainingPrevSectorIdx = 0;
      trainingLastSectorIdx = null;
      trainingLastSectorDeltaSec = null;
      activeSavedGhost = curMode === 'training' ? prog.ghostRuns?.[tId] : undefined;
      if (curMode === 'training' && activeSavedGhost && activeSavedGhost.frames.length > 0) {
        const gCarId = activeSavedGhost.carId in CAR_CATALOG ? activeSavedGhost.carId : cId;
        ghostRig = createV7VehicleRig(gCarId, {
          shadowDiscMap: textures.shadowDiscMap,
          rideHeightDrop: 0.02,
          isSoftwareGl,
          isGhost: true,
          forceLod0: false,
        });
        ghostRig.root.rotation.order = 'YXZ';
        const f0 = activeSavedGhost.frames[0];
        ghostRig.root.position.set(f0.x, f0.y, f0.z);
        ghostRig.root.rotation.y = -f0.h;
        worldGroup.add(ghostRig.root);
      } else {
        ghostRig = null;
      }

      // Rivals: Multiplayer remote rigs, Boss 1v1, or 7 AI Rivals (with LOD1 support!)
      mpRemoteRigs.clear();
      const mpNowSetup = mpSessionRef.current;
      if (mpNowSetup?.active) {
        rivalsSim = [];
        rivalRigs = [];
        rivalPrevHeadings = [];
        for (const rp of mpNowSetup.remotePlayers) {
          if (rp.id === mpNowSetup.myPlayerId) continue;
          const rig = createV7VehicleRig(rp.carId, {
            shadowDiscMap: textures.shadowDiscMap,
            rideHeightDrop: 0.02,
            customPaintHex: rp.color,
            isSoftwareGl,
            forceLod0: false,
          });
          rig.root.rotation.order = 'YXZ';
          rig.root.position.set(playerSim.x, playerSim.y, playerSim.z);
          rig.root.rotation.y = -playerSim.heading;
          worldGroup.add(rig.root);
          mpRemoteRigs.set(rp.id, rig);
        }
      } else if (isBossDuelRef.current) {
        const boss = createBossGierekRival(spline);
        rivalsSim = [boss];
        const bossRig = createV7VehicleRig('gierkowoz', {
          shadowDiscMap: textures.shadowDiscMap,
          rideHeightDrop: 0.02,
          customPaintHex: '#7f1d1d',
          isSoftwareGl,
          forceLod0: false,
        });
        bossRig.root.rotation.order = 'YXZ';
        bossRig.root.position.set(boss.x, boss.y, boss.z);
        bossRig.root.rotation.y = -boss.heading;
        worldGroup.add(bossRig.root);
        rivalRigs = [bossRig];
        rivalPrevHeadings = [boss.heading];
      } else if (track.eventType === 'race' && curMode !== 'training' && curMode !== 'drift_tutorial') {
        const rivalPool = getRivalCarPoolForDifficulty(difficultyRef.current, cId);
        rivalsSim = createAiRivals(spline, difficultyRef.current, AI_RIVAL_NAMES, rivalPool);
        rivalRigs = rivalsSim.map((r) => {
          const rig = createV7VehicleRig(r.carId, {
            shadowDiscMap: textures.shadowDiscMap,
            rideHeightDrop: 0.02,
            isSoftwareGl,
            forceLod0: false,
          });
          rig.root.rotation.order = 'YXZ';
          rig.root.position.set(r.x, r.y, r.z);
          rig.root.rotation.y = -r.heading;
          worldGroup!.add(rig.root);
          return rig;
        });
        rivalPrevHeadings = rivalsSim.map((r) => r.heading);
      } else {
        rivalsSim = [];
        rivalRigs = [];
        rivalPrevHeadings = [];
      }

      // Compute player & rival car ratings + rating-based payout multiplier + grid scoreboard
      const playerRating = computeCarRating(stats);
      if (rivalsSim.length > 0) {
        const avgRivalRating = Math.round(
          rivalsSim.reduce((acc, r) => acc + (r.rating ?? 700), 0) / rivalsSim.length,
        );
        currentRatingInfo = computeRatingPayoutMultiplier(playerRating, avgRivalRating);
        currentIntroGrid = [
          {
            id: 'player',
            name: prog.nickname?.trim() || 'Gracz',
            carId: cId,
            carName: CAR_CATALOG[cId].shortName,
            rating: playerRating,
            isPlayer: true,
          },
          ...rivalsSim.map((r) => ({
            id: r.id,
            name: r.name,
            carId: r.carId,
            carName: CAR_CATALOG[r.carId].shortName,
            rating: r.rating ?? 700,
            isPlayer: false,
            skillPct: r.skillPct,
          })),
        ].sort((a, b) => b.rating - a.rating);

        // Align PHYSICAL starting grid slots with sorted intro scoreboard order (Pole = index 0)
        // so starting scoreboard rank === physical grid slot === initial HUD position!
        const nSamples = spline.samples.length;
        const arcStep = spline.totalLength / Math.max(1, nSamples);
        const samplesPerRow = Math.max(2, Math.round(7.4 / Math.max(0.5, arcStep)));
        const poleOffsetBack = Math.max(2, Math.round(8 / Math.max(0.5, arcStep)));
        const rivalById = new Map<string, { sim: AiRivalSim; rig: V7VehicleRig }>();
        rivalsSim.forEach((r, idx) => {
          rivalById.set(r.id, { sim: r, rig: rivalRigs[idx] });
        });

        currentIntroGrid.forEach((entry, slot) => {
          const row = Math.floor(slot / 2);
          const col = slot % 2;
          const lateral = col === 0 ? -2.85 : 2.85;
          const backSamples = poleOffsetBack + row * samplesPerRow + col * Math.max(1, Math.round(samplesPerRow * 0.32));
          const sIdx = ((nSamples - backSamples) % nSamples + nSamples) % nSamples;
          const s = spline.samples[sIdx];
          const gx = s.x + s.rx * lateral;
          const gz = s.z + s.rz * lateral;
          const heading = Math.atan2(s.tz, s.tx);

          if (entry.isPlayer && playerSim && playerRig) {
            playerSim.x = gx;
            playerSim.y = s.y;
            playerSim.z = gz;
            playerSim.heading = heading;
            playerSim.sampleIndex = sIdx;
            playerSim.lastT = s.t;
            playerSim.totalProgress = s.t - 1;
            playerSim.lastSafeCheckpointIdx = sIdx;
            playerRig.root.position.set(gx, s.y, gz);
            playerRig.root.rotation.y = -heading;
          } else {
            const pair = rivalById.get(entry.id);
            if (pair) {
              pair.sim.x = gx;
              pair.sim.y = s.y;
              pair.sim.z = gz;
              pair.sim.heading = heading;
              pair.sim.sampleIndex = sIdx;
              pair.sim.lastT = s.t;
              pair.sim.lateralTarget = lateral;
              pair.sim.totalProgress = s.t - 1;
              pair.sim.lap = 1;
              pair.sim.passedMidLap = false;
              pair.rig.root.position.set(gx, s.y, gz);
              pair.rig.root.rotation.y = -heading;
            }
          }
        });

        // Compute overhead camera center across all grid vehicles
        let sx = playerSim.x;
        let sy = playerSim.y;
        let sz = playerSim.z;
        for (const r of rivalsSim) {
          sx += r.x;
          sy += r.y;
          sz += r.z;
        }
        const total = 1 + rivalsSim.length;
        gridCenterX = sx / total;
        gridCenterY = sy / total;
        gridCenterZ = sz / total;
        gridHeading = playerSim.heading;
      } else {
        currentRatingInfo = computeRatingPayoutMultiplier(playerRating, playerRating);
        currentIntroGrid = [];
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
      const playAerialIntro =
        !mpSessionRef.current?.active &&
        track.eventType === 'race' &&
        curMode !== 'training' &&
        curMode !== 'drift_tutorial' &&
        rivalsSim.length > 0;
      introCutsceneTotalSec = 4.4;
      introCutsceneSec = playAerialIntro ? introCutsceneTotalSec : 0;
      // Instant start in Drift Academy, full 3..2..1 countdown after optional aerial intro!
      countdownSec = curMode === 'drift_tutorial' ? 0 : 3.0;
      lastBeepSecond = 4;
      runReported = false;
      drillReportedDone = false;
      lastDrillState = null;
      clearInputs();

      audio.init(stats.soundProfile, prog.muted, stats.isElectric, prog.settings, stats.hasTurbo);
    };

    const handleResize = () => {
      const w = container.clientWidth || window.innerWidth;
      const h = container.clientHeight || window.innerHeight;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      if (composer) {
        composer.setSize(w, h);
      }
      if (ssaoPass) {
        ssaoPass.setSize(w, h);
      }
      if (bloomPass) {
        bloomPass.resolution.set(Math.max(1, Math.floor(w * 0.5)), Math.max(1, Math.floor(h * 0.5)));
      }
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
    let showcaseAngle = 0.65;
    let orbitYaw = 0.65;
    let orbitPitch = 0.27;
    let orbitDist = 9.0;
    let orbitTargetYaw = 0.65;
    let orbitTargetPitch = 0.27;
    let orbitTargetDist = 9.0;
    let lastOrbitInteractSec = -100;
    let isDraggingOrbit = false;
    let dragLastX = 0;
    let dragLastY = 0;
    let activeResetCmdNonce = 0;
    let activeAutoCmdNonce = 0;
    let prevShowcaseView: 'title' | 'hub' | 'garage' | 'none' = 'none';

    const clampOrbit = () => {
      orbitTargetPitch = Math.max(0.12, Math.min(1.12, orbitTargetPitch));
      orbitTargetDist = Math.max(3.6, Math.min(13.5, orbitTargetDist));
    };

    const onOrbitPointerDown = (e: PointerEvent) => {
      const s = screenRef.current;
      if (s !== 'hub' && !(s === 'title' && isGarageOpenRef.current)) return;
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      isDraggingOrbit = true;
      dragLastX = e.clientX;
      dragLastY = e.clientY;
      lastOrbitInteractSec = performance.now() * 0.001;
      try {
        renderer.domElement.setPointerCapture(e.pointerId);
      } catch {
        // ignore pointer capture issues
      }
    };
    const onOrbitPointerMove = (e: PointerEvent) => {
      if (!isDraggingOrbit) return;
      const dx = e.clientX - dragLastX;
      const dy = e.clientY - dragLastY;
      dragLastX = e.clientX;
      dragLastY = e.clientY;
      orbitTargetYaw -= dx * 0.0085;
      orbitTargetPitch += dy * 0.0062;
      clampOrbit();
      lastOrbitInteractSec = performance.now() * 0.001;
    };
    const onOrbitPointerUp = () => {
      isDraggingOrbit = false;
    };
    const onOrbitWheel = (e: WheelEvent) => {
      const s = screenRef.current;
      if (s !== 'hub' && !isGarageOpenRef.current) return;
      e.preventDefault();
      orbitTargetDist += e.deltaY * 0.0075;
      clampOrbit();
      lastOrbitInteractSec = performance.now() * 0.001;
    };
    renderer.domElement.addEventListener('pointerdown', onOrbitPointerDown);
    renderer.domElement.addEventListener('pointermove', onOrbitPointerMove);
    renderer.domElement.addEventListener('pointerup', onOrbitPointerUp);
    renderer.domElement.addEventListener('pointercancel', onOrbitPointerUp);
    renderer.domElement.addEventListener('wheel', onOrbitWheel, { passive: false });

    const getEffectiveTrack = (tId: TrackId, curMode: GameMode) => {
      const base = TRACK_CATALOG[tId];
      if (base.eventType !== 'race' || mpSessionRef.current?.active || curMode === 'drift_tutorial') {
        return base;
      }
      const chosen = selectedLapsRef.current;
      if (typeof chosen === 'number' && chosen >= 1 && chosen !== base.laps) {
        return { ...base, laps: chosen };
      }
      return base;
    };

    const finalizeAndReportRun = (sim: VehicleSimState) => {
      if (runReported) return;
      runReported = true;
      const curMode = modeRef.current;
      const tId = curMode === 'drift_tutorial' ? 'drift_academy' : trackIdRef.current;
      const track = getEffectiveTrack(tId, curMode);
      const cId = carIdRef.current;

      const mpFinish = mpSessionRef.current;
      const baseTimeSec = sim.finished ? sim.finishTimeSec : elapsedRaceSec;
      const finalDriftPts = Math.round(sim.totalDriftPoints + (sim.eliminated ? 0 : sim.currentDriftPoints));

      let mpPosition = 1;
      let mpTotal = 1;
      if (mpFinish?.active) {
        const remotes = mpFinish.remotePlayers.filter((rp) => rp.id !== mpFinish.myPlayerId);
        mpTotal = 1 + remotes.length;
        for (const rp of remotes) {
          const pose = mpFinish.remotePosesRef.current[rp.id];
          const progRemote = pose ? pose.totalProgress : rp.totalProgress;
          if (progRemote > sim.totalProgress) mpPosition++;
        }
        mpFinish.onFinishMp?.(baseTimeSec, sim.penaltySec);
      }

      const standings = mpFinish?.active
        ? {
            playerAdjustedTimeSec: Number((baseTimeSec + sim.penaltySec).toFixed(2)),
            finalPosition: mpPosition,
            beatBoss: true,
          }
        : track.eventType === 'race' && currentSpline
          ? computeAdjustedRaceStandings(sim, rivalsSim, track, currentSpline, elapsedRaceSec)
          : {
              playerAdjustedTimeSec: Number((baseTimeSec + sim.penaltySec).toFixed(2)),
              finalPosition: 1,
              beatBoss: true,
            };

      if (curMode === 'training' && track.eventType === 'race' && sim.finished && !sim.eliminated && candidateGhostFrames.length > 4) {
        onSaveGhostRunRef.current?.(track.id, {
          carId: cId,
          adjustedTimeSec: standings.playerAdjustedTimeSec,
          frames: candidateGhostFrames,
          sectorTimes: trainingSectorTimesForSave.length > 0 ? trainingSectorTimesForSave : undefined,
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
        playerRating: currentRatingInfo?.playerRating,
        avgRivalRating: currentRatingInfo?.avgRivalRating,
        ratingDiffPct: currentRatingInfo?.diffPct,
        ratingPayoutMult: currentRatingInfo?.multiplier ?? 1,
        difficulty: difficultyRef.current,
        position: standings.finalPosition,
        totalRacers: mpFinish?.active
          ? mpTotal
          : isBossDuelRef.current
            ? 2
            : track.eventType === 'race' && curMode !== 'training'
              ? 8
              : 1,
        baseTimeSec,
        penaltySec: sim.penaltySec,
        recoveryCount: sim.recoveryCount,
        timeSec: standings.playerAdjustedTimeSec,
        driftPoints: finalDriftPts,
        maxComboMult: sim.maxComboMult,
        eliminated: sim.eliminated,
        eliminationReason: sim.eliminationReason,
        drillCompleted: curMode === 'drift_tutorial' && sim.drillCompleted ? driftDrillIdRef.current : undefined,
        totalDriftTimeSec: Number((sim.totalDriftTimeSec ?? 0).toFixed(2)),
        lapCount: track.laps,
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
      const isOnTrackNow = curScreen === 'playing' || curScreen === 'paused' || curScreen === 'gameover';
      audio.setVolumes(progNow.muted, progNow.settings);
      applyGraphicsSettings(progNow.settings, isOnTrackNow);
      volumetricTime += dt;
      if (currentVolumetricEnabled) {
        for (let i = 0; i < showcaseVolumetricMats.length; i++) {
          showcaseVolumetricMats[i].uniforms.uTime.value = volumetricTime;
        }
        for (let i = 0; i < trackVolumetricMats.length; i++) {
          trackVolumetricMats[i].uniforms.uTime.value = volumetricTime;
        }
      }

      // Poll Xbox / PlayStation Gamepad every frame for hot-plug detection & menu/drive inputs
      const gp = gamepad.poll(progNow.settings.steeringSensitivity);
      const gpKey = `${gp.connected ? 1 : 0}|${gp.brand}|${gp.name}`;
      if (gpKey !== lastGpKey) {
        lastGpKey = gpKey;
        onGamepadStatusChangeRef.current?.({
          connected: gp.connected,
          brand: gp.brand,
          name: gp.name,
        });
      }
      if (gp.connected) {
        if (gp.pausePressed) {
          if (curScreen === 'title') {
            onGamepadConfirmRef.current?.();
          } else {
            onGamepadPauseRef.current?.();
          }
        } else if (gp.confirmPressed && (curScreen === 'title' || (curScreen === 'playing' && introCutsceneSec > 0))) {
          onGamepadConfirmRef.current?.();
        }
        if (curScreen === 'playing') {
          if (gp.cameraPressed) onCycleCameraRef.current?.();
          if (gp.transmissionPressed) onToggleTransmissionRef.current?.();
          if (gp.recoverPressed) recoverQueued = true;
        }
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
        const garageOpen = isGarageOpenRef.current;
        const viewKey: 'title' | 'hub' | 'garage' = garageOpen ? 'garage' : curScreen;
        const displayCarId = (garageOpen && garagePreviewCarIdRef.current) ? garagePreviewCarIdRef.current : carIdRef.current;
        ensureShowcase(
          displayCarId,
          progNow.carColors?.[displayCarId],
          progNow.carLiveries?.[displayCarId],
        );
        if (showcaseGroup) showcaseGroup.visible = true;

        if (prevShowcaseView !== viewKey) {
          prevShowcaseView = viewKey;
          if (viewKey === 'garage') {
            orbitTargetDist = 6.25;
            orbitTargetPitch = 0.28;
          } else if (viewKey === 'hub') {
            // Pull back so narrowed left tracks panel & right car panel leave the hero car cleanly unobstructed!
            orbitTargetDist = 9.15;
            orbitTargetPitch = 0.26;
          } else {
            orbitTargetDist = 6.95;
            orbitTargetPitch = 0.22;
          }
        }

        // Handle garage toolbar zoom / reset / auto-rotate buttons
        const gCmd = garageCmdRef.current?.current;
        if (gCmd) {
          if (gCmd.zoomDelta !== 0) {
            orbitTargetDist += gCmd.zoomDelta;
            gCmd.zoomDelta = 0;
            clampOrbit();
            lastOrbitInteractSec = nowMs * 0.001;
          }
          if (gCmd.resetNonce !== activeResetCmdNonce) {
            activeResetCmdNonce = gCmd.resetNonce;
            orbitTargetYaw = 0.65;
            orbitTargetPitch = 0.28;
            orbitTargetDist = 6.25;
            lastOrbitInteractSec = nowMs * 0.001;
          }
          if (gCmd.autoRotateNonce !== activeAutoCmdNonce) {
            activeAutoCmdNonce = gCmd.autoRotateNonce;
            lastOrbitInteractSec = -100;
          }
        }

        if (viewKey === 'title') {
          showcaseAngle += dt * 0.22;
          orbitTargetYaw = showcaseAngle;
          orbitTargetPitch = 0.21 + Math.sin(showcaseAngle * 0.7) * 0.03;
        } else {
          const idleSec = nowMs * 0.001 - lastOrbitInteractSec;
          if (!isDraggingOrbit && idleSec >= 10.0) {
            // Resume gentle auto-rotation smoothly after 10 seconds of no manual camera interaction
            const ramp = Math.min(1, (idleSec - 10.0) / 1.5);
            orbitTargetYaw += dt * (viewKey === 'garage' ? 0.24 : 0.2) * ramp;
          }
          showcaseAngle = orbitTargetYaw;
        }

        const damp = 1 - Math.exp(-8.5 * dt);
        orbitYaw += (orbitTargetYaw - orbitYaw) * damp;
        orbitPitch += (orbitTargetPitch - orbitPitch) * damp;
        orbitDist += (orbitTargetDist - orbitDist) * damp;

        const horizR = Math.cos(orbitPitch) * orbitDist;
        const camX = Math.cos(orbitYaw) * horizR;
        const camY = Math.max(0.8, 0.55 + Math.sin(orbitPitch) * orbitDist);
        const camZ = Math.sin(orbitYaw) * horizR;
        camera.position.set(camX, camY, camZ);
        if (viewKey === 'title') {
          camera.lookAt(-Math.sin(orbitYaw) * 1.45, 0.62, Math.cos(orbitYaw) * 1.45);
        } else {
          camera.lookAt(0, 0.68, 0);
        }

        // Dynamic showroom fill light follows camera gently so every car angle is brightly lit
        showroomFillLight.intensity = viewKey === 'garage' ? 7.2 : 4.8;
        showroomFillLight.position.set(camX * 0.75, camY + 1.6, camZ * 0.75);

        if (showcaseGroup) {
          const bL = showcaseGroup.userData.beamGroupL as THREE.Group | undefined;
          const bR = showcaseGroup.userData.beamGroupR as THREE.Group | undefined;
          if (bL) bL.rotation.z = -0.32 + Math.sin(showcaseAngle * 1.15) * 0.24;
          if (bR) bR.rotation.z = 0.28 + Math.cos(showcaseAngle * 0.95) * 0.24;
          const aMat = showcaseGroup.userData.amberRingMat as THREE.MeshStandardMaterial | undefined;
          const cMat = showcaseGroup.userData.cyanRingMat as THREE.MeshStandardMaterial | undefined;
          if (aMat) aMat.emissiveIntensity = 1.9 + Math.sin(showcaseAngle * 2.2) * 0.35;
          if (cMat) cMat.emissiveIntensity = 1.65 + Math.cos(showcaseAngle * 1.8) * 0.3;
          const motes = showcaseGroup.userData.motes as THREE.Points | undefined;
          if (motes) {
            motes.rotation.y += dt * 0.08;
            const posAttr = motes.geometry.getAttribute('position') as THREE.BufferAttribute;
            const arr = posAttr.array as Float32Array;
            for (let i = 1; i < arr.length; i += 3) {
              arr[i] += dt * 0.35;
              if (arr[i] > 9.0) arr[i] = 0.4;
            }
            posAttr.needsUpdate = true;
          }
        }

        if (showcaseCarRig) {
          showcaseCarRig.updateWheels(dt, 0, Math.sin(showcaseAngle * 0.45) * 0.08);
        }
        keyLight.position.set(14, 22, 12);
        keyLight.target.position.set(0, 0, 0);
        audio.updateContinuous(800, 7000, 0, 0, 0, true);
      } else if (playerSim && playerRig && currentSpline) {
        prevShowcaseView = 'none';
        showroomFillLight.intensity = 0;
        if (worldGroup) worldGroup.visible = true;
        if (showcaseGroup) showcaseGroup.visible = false;

        const curMode = modeRef.current;
        const tId = curMode === 'drift_tutorial' ? 'drift_academy' : trackIdRef.current;
        const track = getEffectiveTrack(tId, curMode);
        const cId = carIdRef.current;
        const preset = getAutoPresetForEvent(track.eventType);
        const build = progNow.carBuilds[cId][preset];
        const stats = computeCarStats(cId, build, curMode, progNow.sandboxGierkowoz, progNow);

        // Handle Recover Request (from HUD button, keybind, or mobile touch button)
        if (recoverTriggerNonceRef.current !== activeRecoverTrigger) {
          activeRecoverTrigger = recoverTriggerNonceRef.current;
          recoverQueued = true;
        }

        // Handle skip aerial intro request
        if (skipIntroNonceRef.current !== activeSkipIntroNonce) {
          activeSkipIntroNonce = skipIntroNonceRef.current;
          if (introCutsceneSec > 0) {
            introCutsceneSec = 0;
          }
        }

        if (curScreen === 'playing') {
          const introStep = document.hidden ? 0 : Math.min(rawDt, 0.12);

          if (introCutsceneSec > 0) {
            introCutsceneSec = Math.max(0, introCutsceneSec - introStep);
          } else if (countdownSec > 0) {
            countdownSec = Math.max(0, countdownSec - introStep);
            const ceilSec = Math.ceil(countdownSec);
            if (ceilSec < lastBeepSecond && ceilSec >= 1) {
              lastBeepSecond = ceilSec;
              audio.playOneShot('countdown');
            }
            if (countdownSec === 0) {
              audio.playOneShot('go');
            }
          } else {
            elapsedRaceSec += document.hidden ? 0 : dt;
          }

          if (recoverQueued && !playerSim.eliminated && !playerSim.finished && introCutsceneSec <= 0) {
            recoverQueued = false;
            const applyPen = curMode !== 'training' && curMode !== 'drift_tutorial';
            recoverVehicleToTrack(playerSim, stats, track, currentSpline, applyPen);
            audio.playOneShot('recover');
          }

          const countdownActive = introCutsceneSec > 0 || countdownSec > 0;
          const tc = touchControlsRef.current?.current;

          const steerRawLeft = isActionActive('steerLeft') || Boolean(tc?.steerLeft) ? -1 : 0;
          const steerRawRight = isActionActive('steerRight') || Boolean(tc?.steerRight) ? 1 : 0;
          const targetDigitalSteer = steerRawLeft + steerRawRight;
          const steerSens = progNow.settings.steeringSensitivity;

          if (tc && typeof tc.steerAxis === 'number' && Math.abs(tc.steerAxis) > 0.02) {
            keyboardSteerRamp = Math.max(-1, Math.min(1, tc.steerAxis * steerSens));
          } else if (gp.connected && Math.abs(gp.steer) > 0.02) {
            keyboardSteerRamp = Math.max(-1, Math.min(1, gp.steer));
          } else if (targetDigitalSteer !== 0) {
            keyboardSteerRamp += (targetDigitalSteer - keyboardSteerRamp) * Math.min(1, dt * 10.5 * steerSens);
          } else {
            keyboardSteerRamp += (0 - keyboardSteerRamp) * Math.min(1, dt * 16);
            if (Math.abs(keyboardSteerRamp) < 0.01) keyboardSteerRamp = 0;
          }

          const digitalThrottle = isActionActive('throttle') || tc?.throttle ? 1 : 0;
          const digitalBrake = isActionActive('brake') || tc?.brake ? 1 : 0;
          const effThrottle = Math.max(digitalThrottle, gp.throttle);
          const effBrake = Math.max(digitalBrake, gp.brake);

          const inputs: ControlInputs = {
            throttle: effThrottle,
            brake: effBrake,
            steer: Math.max(-1, Math.min(1, keyboardSteerRamp)),
            handbrake: isActionActive('handbrake') || Boolean(tc?.handbrake) || gp.handbrake,
            clutch: isActionActive('clutch') || Boolean(tc?.clutch) || gp.clutch,
            nitro: isActionActive('nitro') || Boolean(tc?.nitro) || gp.nitro,
            shiftUpPressed: shiftUpQueued || Boolean(tc?.shiftUpQueued) || gp.shiftUpPressed,
            shiftDownPressed: shiftDownQueued || Boolean(tc?.shiftDownQueued) || gp.shiftDownPressed,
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
              if (gp.connected) {
                if (ev === 'crash' || ev === 'fall') {
                  gamepad.rumble(0.75, 0.9, 220);
                } else if (ev === 'nitro') {
                  gamepad.rumble(0.28, 0.14, 120);
                } else if (ev === 'przekladka') {
                  gamepad.rumble(0.2, 0.1, 90);
                }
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

            // Car-to-car collisions when enabled in Settings
            if (progNow.settings.collisionsEnabled !== false && !countdownActive && !playerSim.fallingOff) {
              for (let i = 0; i < rivalsSim.length; i++) {
                const r = rivalsSim[i];
                if (r.finished) continue;
                const rvx = Math.cos(r.heading) * r.speedMs;
                const rvz = Math.sin(r.heading) * r.speedMs;
                resolveCarToCarCollision(playerSim, r.x, r.z, rvx, rvz, 2.6, (dx, dz) => {
                  r.x += dx;
                  r.z += dz;
                  r.speedMs = Math.max(0, r.speedMs * 0.94);
                });
              }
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

          // Training Ghost Recording, 4-sector splits & Playback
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
            const curProgFrac = Math.max(0, playerSim.totalProgress);
            const curSectorGlobal = Math.floor(curProgFrac * 4);
            if (curSectorGlobal > trainingPrevSectorIdx && curSectorGlobal >= 1) {
              const splitTime = Number((elapsedRaceSec + playerSim.penaltySec).toFixed(2));
              const slotIdx = (curSectorGlobal - 1) % 4;
              trainingSectorSplits = [...trainingSectorSplits];
              trainingSectorSplits[slotIdx] = splitTime;
              trainingSectorTimesForSave[curSectorGlobal - 1] = splitTime;
              trainingLastSectorIdx = slotIdx;
              const ghostSplit = activeSavedGhost?.sectorTimes?.[curSectorGlobal - 1];
              if (typeof ghostSplit === 'number') {
                trainingLastSectorDeltaSec = Number((splitTime - ghostSplit).toFixed(2));
              }
              trainingPrevSectorIdx = curSectorGlobal;
            }
            if (ghostRig && activeSavedGhost) {
              const gPose = sampleGhostRun(activeSavedGhost, elapsedRaceSec);
              if (gPose) {
                ghostRig.root.visible = true;
                ghostRig.root.position.set(gPose.x, gPose.y, gPose.z);
                ghostRig.root.rotation.y = -gPose.h;
                ghostRig.root.rotation.z = gPose.p;
                ghostRig.bodyGroup.rotation.x = gPose.r;
                const gDist = ghostRig.root.position.distanceTo(camera.position);
                if (ghostRig.activeLod === 0 && gDist > 46) ghostRig.setLod(true);
                else if (ghostRig.activeLod === 1 && gDist < 38) ghostRig.setLod(false);
                ghostRig.updateWheels(dt, 18, 0);
              } else {
                ghostRig.root.visible = false;
              }
            }
          }

          // Dynamic racing line ribbon visibility & live color update (blue -> orange -> red)
          if (racingLineMesh) {
            const wantLine = progNow.settings.dynamicRacingLine !== false || curMode === 'training';
            racingLineMesh.visible = wantLine;
            if (wantLine) {
              racingLineColorAccum += dt;
              if (racingLineColorAccum >= 0.06) {
                racingLineColorAccum = 0;
                updateDynamicRacingLineColors(
                  racingLineMesh,
                  playerSim.sampleIndex,
                  Math.hypot(playerSim.vx, playerSim.vz),
                );
              }
            }
          }

          // Visual updates for player car (smoothly damped pitch/roll to avoid visual bounce)
          const playerSample = currentSpline.samples[playerSim.sampleIndex];
          const slopePitch = playerSample ? Math.asin(THREE.MathUtils.clamp(playerSample.ty, -0.35, 0.35)) : 0;
          const waterBob = playerSim.inWater ? Math.sin(elapsedRaceSec * 4.2) * 0.08 : 0;
          playerRig.root.position.set(playerSim.x, playerSim.y + waterBob, playerSim.z);
          playerRig.root.rotation.y = -playerSim.heading;
          playerRig.root.rotation.z += (slopePitch - playerRig.root.rotation.z) * Math.min(1, dt * 7.5);

          const fwdSpeed = playerSim.vx * Math.cos(playerSim.heading) + playerSim.vz * Math.sin(playerSim.heading);
          const latSpeed = -playerSim.vx * Math.sin(playerSim.heading) + playerSim.vz * Math.cos(playerSim.heading);
          const latG = (playerSim.angularVel * fwdSpeed * 0.08 + latSpeed * 0.45) / Math.max(0.7, stats.suspensionStiffness);
          const targetRoll = THREE.MathUtils.clamp(-latG * 0.012, -0.09, 0.09);
          const targetPitch = THREE.MathUtils.clamp((-playerSim.longAccelSmooth * 0.0038) / Math.max(0.7, stats.suspensionStiffness), -0.045, 0.045);
          playerRig.bodyGroup.rotation.x += (targetRoll - playerRig.bodyGroup.rotation.x) * Math.min(1, dt * 8.5);
          playerRig.bodyGroup.rotation.z += (targetPitch - playerRig.bodyGroup.rotation.z) * Math.min(1, dt * 7);

          // Drive V7 GLB wheels via createWheelController (dt, signed m/s, steer rad)
          playerRig.updateWheels(dt, fwdSpeed, playerSim.wheelSteerAngle);
          playerRig.setBraking(inputs.brake > 0 || inputs.handbrake);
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

            // Smooth front-wheel steer estimate from AI heading rate + real wheel spin from speedMs
            const prevH = rivalPrevHeadings[i] ?? r.heading;
            let dH = r.heading - prevH;
            while (dH > Math.PI) dH -= Math.PI * 2;
            while (dH < -Math.PI) dH += Math.PI * 2;
            rivalPrevHeadings[i] = r.heading;
            const rSteer = dt > 1e-4 ? THREE.MathUtils.clamp((dH / dt) * 0.24, -0.45, 0.45) : 0;
            rig.updateWheels(dt, r.speedMs, rSteer);

            // Distance-based LOD1 switching with hysteresis to eliminate flickering
            const rDist = rig.root.position.distanceTo(camera.position);
            if (rig.activeLod === 0 && rDist > 46) rig.setLod(true);
            else if (rig.activeLod === 1 && rDist < 38) rig.setLod(false);
          }

          // Real-Time Multiplayer Pose Streaming & Remote Car Interpolation
          const mpActive = mpSessionRef.current;
          if (mpActive?.active) {
            mpActive.onSendPose?.({
              x: Number(playerSim.x.toFixed(2)),
              y: Number(playerSim.y.toFixed(2)),
              z: Number(playerSim.z.toFixed(2)),
              heading: Number(playerSim.heading.toFixed(3)),
              speedMs: Number(Math.hypot(playerSim.vx, playerSim.vz).toFixed(2)),
              wheelSteerAngle: Number(playerSim.wheelSteerAngle.toFixed(3)),
              braking: inputs.brake > 0 || inputs.handbrake,
              lap: playerSim.lap,
              totalProgress: Number(playerSim.totalProgress.toFixed(4)),
              penaltySec: playerSim.penaltySec,
              finished: playerSim.finished,
              finishTimeSec: playerSim.finished ? playerSim.finishTimeSec : null,
            });
            const lerpT = 1 - Math.exp(-12 * dt);
            const nowWallMs = Date.now();
            for (const rp of mpActive.remotePlayers) {
              if (rp.id === mpActive.myPlayerId) continue;
              let rig = mpRemoteRigs.get(rp.id);
              if (!rig && worldGroup) {
                rig = createV7VehicleRig(rp.carId, {
                  shadowDiscMap: textures.shadowDiscMap,
                  rideHeightDrop: 0.02,
                  customPaintHex: rp.color,
                  isSoftwareGl,
                  forceLod0: false,
                });
                rig.root.rotation.order = 'YXZ';
                worldGroup.add(rig.root);
                mpRemoteRigs.set(rp.id, rig);
              }
              const pose = mpActive.remotePosesRef.current[rp.id];
              if (!rig || !pose) continue;
              // Brief velocity extrapolation for silky-smooth Supabase Broadcast sync
              const ageSec = pose.sentAtMs ? Math.max(0, Math.min(0.14, (nowWallMs - pose.sentAtMs) / 1000)) : 0;
              const targetX = pose.x + Math.cos(pose.heading) * pose.speedMs * ageSec;
              const targetZ = pose.z + Math.sin(pose.heading) * pose.speedMs * ageSec;
              const distJump = Math.hypot(targetX - rig.root.position.x, targetZ - rig.root.position.z);
              if (distJump > 32) {
                rig.root.position.set(targetX, pose.y, targetZ);
              } else {
                rig.root.position.x += (targetX - rig.root.position.x) * lerpT;
                rig.root.position.y += (pose.y - rig.root.position.y) * lerpT;
                rig.root.position.z += (targetZ - rig.root.position.z) * lerpT;
              }
              const targetRotY = -pose.heading;
              let dAng = targetRotY - rig.root.rotation.y;
              while (dAng > Math.PI) dAng -= Math.PI * 2;
              while (dAng < -Math.PI) dAng += Math.PI * 2;
              rig.root.rotation.y += dAng * lerpT;
              rig.updateWheels(dt, pose.speedMs, pose.wheelSteerAngle);
              rig.setBraking(pose.braking);

              const mDist = rig.root.position.distanceTo(camera.position);
              if (rig.activeLod === 0 && mDist > 46) rig.setLod(true);
              else if (rig.activeLod === 1 && mDist < 38) rig.setLod(false);

              if (mpActive.collisionsEnabled !== false && !countdownActive && !playerSim.fallingOff && !pose.finished) {
                resolveCarToCarCollision(
                  playerSim,
                  rig.root.position.x,
                  rig.root.position.z,
                  Math.cos(pose.heading) * pose.speedMs,
                  Math.sin(pose.heading) * pose.speedMs,
                  2.6,
                );
              }
            }
          }

          // Smoke, Water Spray & Skidmarks scaled by graphics quality (includes burnout / wet road spray!)
          const speedKmh = Math.hypot(playerSim.vx, playerSim.vz) * 3.6;
          const isSpinningWheels = (playerSim.wheelSpinRatio ?? 0) > 0.22;
          const isWetSurface = playerSim.inWater || playerSim.dominantSurface === 'wet_asphalt';
          const isSprayEmit = isWetSurface && speedKmh > 14 && !playerSim.fallingOff;
          const emitSmoke =
            currentGraphicsQuality !== 'low' &&
            (playerSim.isDrifting || isSpinningWheels || isSprayEmit || (inputs.handbrake && speedKmh > 18)) &&
            !playerSim.fallingOff;
          if (emitSmoke) {
            const burstCount = isSprayEmit ? 3 : playerSim.isDrifting ? 2 : 1;
            const drivenFront = stats.drivetrain === 'FWD' && isSpinningWheels && !playerSim.isDrifting;
            const axleSign = drivenFront ? 1.2 : -1.3;
            for (let b = 0; b < burstCount; b++) {
              const p = smokePool[smokeCursor];
              const idx = smokeCursor;
              smokeCursor = (smokeCursor + 1) % SMOKE_POOL_SIZE;
              p.active = true;
              const sideSpread = b === 0 ? (Math.random() - 0.5) * 1.15 : (b % 2 === 0 ? -0.95 : 0.95);
              p.x = playerSim.x + Math.cos(playerSim.heading) * axleSign + sideSpread;
              p.y = playerSim.y + (isSprayEmit ? 0.22 : 0.32);
              p.z = playerSim.z + Math.sin(playerSim.heading) * axleSign + (Math.random() - 0.5) * 1.15;
              p.vx = (Math.random() - 0.5) * (isSprayEmit ? 2.4 : 1.4);
              p.vy = isSprayEmit ? 1.45 + Math.random() * 1.85 : 0.85 + Math.random() * 1.15;
              p.vz = (Math.random() - 0.5) * (isSprayEmit ? 2.4 : 1.4);
              p.age = 0;
              p.maxAge = isSprayEmit ? 0.42 + Math.random() * 0.28 : 0.62 + Math.random() * 0.42;
              p.scale = playerSim.inWater ? 0.5 : isSprayEmit ? 0.44 : isSpinningWheels ? 0.72 : 0.64;

              if (isWetSurface) {
                smokeTintColor.setHex(playerSim.inWater ? 0xbae6fd : 0xcbd5e1);
              } else if (
                playerSim.dominantSurface === 'sand' ||
                playerSim.dominantSurface === 'gravel' ||
                playerSim.dominantSurface === 'grass'
              ) {
                smokeTintColor.setHex(playerSim.dominantSurface === 'sand' ? 0xf3d8a3 : 0xb5a68f);
              } else {
                smokeTintColor.setHex(0xe2e8f0);
              }
              smokeMesh.setColorAt(idx, smokeTintColor);
            }
            if (smokeMesh.instanceColor) smokeMesh.instanceColor.needsUpdate = true;

            if (!playerSim.inWater && !isSprayEmit) {
              skidEmitAccum += dt;
              if (skidEmitAccum >= (currentGraphicsQuality === 'medium' ? 0.08 : 0.045)) {
                skidEmitAccum = 0;
                const carDims = CAR_CATALOG[cId].dimensions;
                const axleDist = drivenFront ? -carDims.wheelBase * 0.5 : carDims.wheelBase * 0.5;
                const halfTrack = carDims.width * 0.45;
                const cosH = Math.cos(playerSim.heading);
                const sinH = Math.sin(playerSim.heading);
                const velAngle = speedKmh > 2 ? Math.atan2(playerSim.vz, playerSim.vx) : playerSim.heading;
                for (const side of [-1, 1]) {
                  const sm = skidPool[skidCursor];
                  skidCursor = (skidCursor + 1) % SKID_POOL_SIZE;
                  sm.active = true;
                  sm.x = playerSim.x - cosH * axleDist - sinH * (halfTrack * side);
                  sm.y = playerSim.y + 0.084;
                  sm.z = playerSim.z - sinH * axleDist + cosH * (halfTrack * side);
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
          audio.updateContinuous(
            playerSim.rpm,
            stats.redlineRpm,
            inputs.throttle,
            slipDeg,
            speedKmh,
            false,
            playerSim.turboBoostBar,
          );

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

        playerRig.setExteriorVisible(camMode !== 'first' || introCutsceneSec > 0);

        if (introCutsceneSec > 0) {
          // Aerial overhead sweep framing ALL vehicles lined up on the starting grid
          cockpitGroup.visible = false;
          const p = 1 - introCutsceneSec / Math.max(0.1, introCutsceneTotalSec);
          const orbitAngle = gridHeading + Math.PI * 0.78 - p * Math.PI * 0.62;
          const radius = 29 - p * 4.5;
          const elev = 25 - p * 3.5;
          _vec3A.set(
            gridCenterX + Math.cos(orbitAngle) * radius,
            gridCenterY + elev,
            gridCenterZ + Math.sin(orbitAngle) * radius,
          );
          _vec3B.set(gridCenterX, gridCenterY - 2.2, gridCenterZ);
          camPos.lerp(_vec3A, 1 - Math.exp(-8 * dt));
          camTarget.lerp(_vec3B, 1 - Math.exp(-8 * dt));
        } else if (camMode === 'first') {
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
            const lookDirX = velLen > 4 ? fwdX * 0.78 + (playerSim.vx / velLen) * 0.22 : fwdX;
            const lookDirZ = velLen > 4 ? fwdZ * 0.78 + (playerSim.vz / velLen) * 0.22 : fwdZ;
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

          const mpTel = mpSessionRef.current;
          const mpRemotes = mpTel?.active
            ? mpTel.remotePlayers.filter((rp) => rp.id !== mpTel.myPlayerId)
            : [];

          let position = 1;
          let topRival: AiRivalSim | null = null;
          let mpLeaderId: string | null = null;
          let mpLeaderProg = playerSim.totalProgress;
          if (mpTel?.active && mpRemotes.length > 0) {
            for (const rp of mpRemotes) {
              const p = mpTel.remotePosesRef.current[rp.id];
              const progR = p ? p.totalProgress : rp.totalProgress;
              if (progR > playerSim.totalProgress) position++;
              if (progR > mpLeaderProg) {
                mpLeaderProg = progR;
                mpLeaderId = rp.id;
              }
            }
          } else if (track.eventType === 'race' && rivalsSim.length > 0) {
            position = computeLiveRacePosition(playerSim, rivalsSim);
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
          const effThrottleNow = Math.max(isActionActive('throttle') || tcNow?.throttle ? 1 : 0, gp.throttle);
          const effBrakeNow = Math.max(isActionActive('brake') || tcNow?.brake ? 1 : 0, gp.brake);
          const maxPowerKwNow = stats.maxPowerKw ?? Math.round(stats.horsepower * 0.7457);
          const powerKwNow = stats.isElectric
            ? Math.round(maxPowerKwNow * Math.max(0, Math.min(1, effThrottleNow * (countdownSec > 0 ? 0.15 : 1))))
            : undefined;
          const regenPctNow = stats.isElectric ? Math.round(effBrakeNow * (speedKmh > 6 ? 100 : 0)) : 0;

          onTelemetryRef.current({
            carId: cId,
            horsepower: stats.horsepower,
            isElectric: stats.isElectric,
            powerKw: powerKwNow,
            maxPowerKw: maxPowerKwNow,
            regenPct: regenPctNow,
            playerRating: currentRatingInfo?.playerRating,
            avgRivalRating: currentRatingInfo?.avgRivalRating,
            ratingDiffPct: currentRatingInfo?.diffPct,
            ratingPayoutMult: currentRatingInfo?.multiplier,
            introCutsceneSec,
            introGridEntries: currentIntroGrid,
            speedKmh,
            rpm: Math.round(playerSim.rpm),
            redlineRpm: stats.redlineRpm,
            gear: playerSim.gear,
            clutchPressed: isActionActive('clutch') || Boolean(tcNow?.clutch) || gp.clutch,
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
            throttleInput: effThrottleNow,
            brakeInput: effBrakeNow,
            handbrakeActive: isActionActive('handbrake') || Boolean(tcNow?.handbrake) || gp.handbrake,
            latG: Number((playerSim.latAccelSmooth / 9.81).toFixed(2)),
            longG: Number((playerSim.longAccelSmooth / 9.81).toFixed(2)),
            lap: Math.min(track.laps, playerSim.lap),
            totalLaps: track.laps,
            position,
            totalRacers: mpTel?.active
              ? 1 + mpRemotes.length
              : isBossDuelRef.current
                ? 2
                : track.eventType === 'race' && curMode !== 'training'
                  ? 8
                  : 1,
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
            upcomingTurnDir: playerSim.upcomingTurnDir ?? null,
            upcomingTurnUrgency: playerSim.upcomingTurnUrgency ?? 0,
            ghostDeltaSec,
            sectorSplits: curMode === 'training' ? trainingSectorSplits : undefined,
            ghostSectorSplits: curMode === 'training' && activeSavedGhost?.sectorTimes
              ? activeSavedGhost.sectorTimes.slice(0, 4)
              : undefined,
            lastSectorDeltaSec: curMode === 'training' ? trainingLastSectorDeltaSec : null,
            lastSectorIdx: curMode === 'training' ? trainingLastSectorIdx : null,
            drillState: lastDrillState,
            inWater: playerSim.inWater,
            wheelCount: stats.wheelCount,
            minimapPoints: minimapPts,
            minimapObstacles,
            playerMinimapPos: { x: playerSim.x, z: playerSim.z, heading: playerSim.heading },
            rivalsMinimapPos: mpTel?.active
              ? mpRemotes
                  .map((rp) => {
                    const p = mpTel.remotePosesRef.current[rp.id];
                    if (!p) return null;
                    return {
                      x: p.x,
                      z: p.z,
                      name: rp.nickname,
                      ahead: p.totalProgress > playerSim!.totalProgress,
                      isLeader: rp.id === mpLeaderId,
                    };
                  })
                  .filter((x): x is NonNullable<typeof x> => x !== null)
              : rivalsSim.map((r) => ({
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

      if (worldGroup) {
        const turbines = worldGroup.userData.animatedTurbines as THREE.Group[] | undefined;
        if (turbines) {
          for (let i = 0; i < turbines.length; i++) {
            turbines[i].rotation.z += dt * (0.55 + (i % 3) * 0.14);
          }
        }
        const lhBeam = worldGroup.userData.lighthouseBeam as THREE.Group | undefined;
        if (lhBeam) {
          lhBeam.rotation.y += dt * 0.38;
        }
        const aw = worldGroup.userData.animatedWater as
          | {
              map?: THREE.Texture;
              bumpMap?: THREE.Texture;
              foamMat?: THREE.MeshBasicMaterial;
              speedX: number;
              speedY: number;
            }
          | undefined;
        if (aw) {
          if (aw.map) {
            aw.map.offset.x = (aw.map.offset.x + aw.speedX * dt) % 1;
            aw.map.offset.y = (aw.map.offset.y + aw.speedY * dt) % 1;
          }
          if (aw.bumpMap) {
            aw.bumpMap.offset.x = (aw.bumpMap.offset.x - aw.speedX * 0.72 * dt + 1) % 1;
            aw.bumpMap.offset.y = (aw.bumpMap.offset.y - aw.speedY * 0.65 * dt + 1) % 1;
          }
          if (aw.foamMat) {
            aw.foamMat.opacity = 0.48 + Math.sin(performance.now() * 0.0022) * 0.14;
          }
        }
        const amb = worldGroup.userData.ambientParticles as
          | {
              points: THREE.Points;
              velocities: Float32Array;
              centerX: number;
              centerZ: number;
              halfSpan: number;
              minY: number;
              maxY: number;
            }
          | undefined;
        if (amb) {
          const posAttr = amb.points.geometry.getAttribute('position') as THREE.BufferAttribute;
          const arr = posAttr.array as Float32Array;
          const vel = amb.velocities;
          const cnt = vel.length / 3;
          const { centerX: cx, centerZ: cz, halfSpan: hs, minY, maxY } = amb;
          for (let i = 0; i < cnt; i++) {
            const idx = i * 3;
            let px = arr[idx] + vel[idx] * dt;
            let py = arr[idx + 1] + vel[idx + 1] * dt;
            let pz = arr[idx + 2] + vel[idx + 2] * dt;
            if (px < cx - hs) px += hs * 2;
            else if (px > cx + hs) px -= hs * 2;
            if (pz < cz - hs) pz += hs * 2;
            else if (pz > cz + hs) pz -= hs * 2;
            if (py < minY) py = maxY;
            else if (py > maxY) py = minY;
            arr[idx] = px;
            arr[idx + 1] = py;
            arr[idx + 2] = pz;
          }
          posAttr.needsUpdate = true;
        }
      }

      if (composer && !isSoftwareGl && (ssaoPass?.enabled || bloomPass?.enabled)) {
        composer.render();
      } else {
        renderer.render(scene, camera);
      }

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
      renderer.domElement.removeEventListener('pointerdown', onOrbitPointerDown);
      renderer.domElement.removeEventListener('pointermove', onOrbitPointerMove);
      renderer.domElement.removeEventListener('pointerup', onOrbitPointerUp);
      renderer.domElement.removeEventListener('pointercancel', onOrbitPointerUp);
      renderer.domElement.removeEventListener('wheel', onOrbitWheel);
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', onContextRestored);
      audio.dispose();
      disposeWorldGroup();
      if (showcaseCarRig) {
        showcaseGroup?.remove(showcaseCarRig.root);
        showcaseCarRig.dispose();
        showcaseCarRig = null;
      }
      for (const m of showcaseVolumetricMats) {
        m.dispose();
      }
      for (const m of trackVolumetricMats) {
        m.dispose();
      }
      for (const tex of showcaseTexturesToDispose) {
        tex.dispose();
      }
      studioEnvTexture.dispose();
      ssaoPass?.dispose();
      bloomPass?.dispose();
      outputPass?.dispose();
      composer?.dispose();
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
      onPointerDown={() => {
        if (document.activeElement instanceof HTMLElement && document.activeElement !== document.body) {
          document.activeElement.blur();
        }
      }}
      className="fixed inset-0 w-full h-full overflow-hidden bg-[#121417]"
    />
  );
};
