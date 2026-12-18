import * as THREE from 'three';
import { isWetAsphaltZone, TrackSpline } from './spline';
import { ProceduralTexturePack } from './textures';
import { TrackDefinition } from './types';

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
      const innerX = s.x + s.rx * side * (hw - 0.15);
      const innerZ = s.z + s.rz * side * (hw - 0.15);
      const outerX = s.x + s.rx * side * (hw + curbWidth);
      const outerZ = s.z + s.rz * side * (hw + curbWidth);

      const isAlt = Math.floor(i / 2) % 2 === 0;
      const r = isZelbet ? (isAlt ? 0.96 : 0.14) : isAlt ? 0.92 : 0.92;
      const g = isZelbet ? (isAlt ? 0.62 : 0.16) : isAlt ? 0.22 : 0.92;
      const b = isZelbet ? (isAlt ? 0.06 : 0.18) : isAlt ? 0.2 : 0.94;

      positions.push(innerX, s.y + 0.045, innerZ);
      normals.push(0, 1, 0);
      colors.push(r, g, b);

      positions.push(outerX, s.y + 0.045, outerZ);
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

// Replaced continuous strip with segmented breakable InstancedMesh barriers in buildTrackEnvironment

function createSculptedTerrainGeometry(
  spline: TrackSpline,
  centerX: number,
  centerZ: number,
  span: number,
  theme: TrackDefinition['theme'],
): THREE.BufferGeometry {
  const segs = 64;
  const size = span * 2.15;
  const geo = new THREE.PlaneGeometry(size, size, segs, segs);
  geo.rotateX(-Math.PI / 2);

  const pos = geo.attributes.position as THREE.BufferAttribute;
  const colors = new Float32Array(pos.count * 3);
  const samples = spline.samples;
  const sampleStep = Math.max(2, Math.floor(samples.length / 80));
  const clearRadius = spline.halfWidth + 15;
  const blendBand = 26;

  const isMountain = theme === 'tatry_alpine' || theme === 'mountains_sowie' || theme === 'nurburgring';
  const hillAmp =
    theme === 'tatry_alpine'
      ? 1.85
      : isMountain
        ? 1.25
        : theme === 'zelbet_sky'
          ? 0.2
          : 0.42;

  for (let i = 0; i < pos.count; i++) {
    const wx = pos.getX(i) + centerX;
    const wz = pos.getZ(i) + centerZ;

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
    const blend = Math.max(0, Math.min(1, (dist - clearRadius) / blendBand));
    const smoothBlend = blend * blend * (3 - 2 * blend);

    const wave =
      Math.sin(wx * 0.017) * Math.cos(wz * 0.019) * 10.5 +
      Math.sin((wx + wz) * 0.008) * 13.5 +
      Math.cos(wx * 0.041 - wz * 0.032) * 3.8;

    const corridorY = Math.min(-0.35, nearY - 0.55);
    const outerY = Math.max(-0.5, nearY - 0.4 + Math.max(0, wave + 4) * hillAmp);
    const finalY = theme === 'zelbet_sky' ? -1.4 : corridorY * (1 - smoothBlend) + outerY * smoothBlend;

    pos.setXYZ(i, wx, finalY, wz);

    // Rich vertex shading by theme & elevation
    let r = 0.72, g = 0.75, b = 0.7;
    if (isMountain) {
      const elevNorm = Math.max(0, Math.min(1, finalY / 28));
      if (theme === 'tatry_alpine') {
        r = 0.55 + elevNorm * 0.36;
        g = 0.68 + elevNorm * 0.24;
        b = 0.55 + elevNorm * 0.36;
      } else {
        r = 0.68 + elevNorm * 0.2;
        g = 0.78 + elevNorm * 0.14;
        b = 0.62 + elevNorm * 0.12;
      }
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
      r = 0.74 - t * 0.08;
      g = 0.76 - t * 0.06;
      b = 0.72 - t * 0.08;
    }
    colors[i * 3] = r;
    colors[i * 3 + 1] = g;
    colors[i * 3 + 2] = b;
  }

  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  return geo;
}

export function buildTrackEnvironment(
  track: TrackDefinition,
  spline: TrackSpline,
  textures: ProceduralTexturePack,
): THREE.Group {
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

  // 0. Atmospheric Sun / Moon Glow Disc on Horizon
  const isNight = track.theme === 'katowice_night';
  const isSunset = track.isElevatedZelbet;
  const orbColor = isNight ? 0xe0f2fe : isSunset ? 0xfbbf24 : 0xfef3c7;
  const sunOrb = new THREE.Mesh(
    new THREE.CircleGeometry(isNight ? 28 : 42, 24),
    new THREE.MeshBasicMaterial({ color: orbColor, fog: false }),
  );
  sunOrb.position.set(centerX + span * 0.55, isNight ? 185 : isSunset ? 130 : 210, centerZ - span * 0.65);
  sunOrb.lookAt(centerX, 0, centerZ);
  group.add(sunOrb);

  // 1. Sculpted Textured Terrain (or Baltic Sea water + sandy dunes for coastal_hel!)
  if (track.theme === 'coastal_hel') {
    const seaMat = new THREE.MeshStandardMaterial({
      map: textures.waterMap,
      color: 0xffffff,
      roughness: 0.22,
      metalness: 0.22,
    });
    const seaPlane = new THREE.Mesh(new THREE.PlaneGeometry(span * 2.4, span * 2.4), seaMat);
    seaPlane.rotation.x = -Math.PI / 2;
    seaPlane.position.set(centerX, -0.35, centerZ);
    group.add(seaPlane);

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
    });
    const sandMesh = new THREE.Mesh(sandGeo, sandMat);
    sandMesh.position.y = -0.18;
    sandMesh.receiveShadow = true;
    group.add(sandMesh);
  } else {
    const isGrassTheme =
      track.theme === 'mountains_sowie' ||
      track.theme === 'nurburgring' ||
      track.theme === 'tatry_alpine';
    const groundTex = isGrassTheme ? textures.terrainGrassMap : textures.terrainUrbanMap;
    const groundMat = new THREE.MeshStandardMaterial({
      map: groundTex,
      vertexColors: true,
      roughness: 0.93,
      metalness: 0.03,
    });
    const groundGeo = createSculptedTerrainGeometry(spline, centerX, centerZ, span, track.theme);
    const ground = new THREE.Mesh(groundGeo, groundMat);
    ground.receiveShadow = true;
    group.add(ground);
  }

  // 2. Road Ribbon Mesh (with earthen/stone embankment skirts on elevated ground tracks!)
  const roadTex = track.isElevatedZelbet
    ? textures.zelbetDeckMap
    : track.eventType === 'drift'
      ? textures.parkingMap
      : textures.asphaltMap;

  const roadMat = new THREE.MeshStandardMaterial({
    map: roadTex,
    color: 0xffffff,
    roughness: track.isElevatedZelbet ? 0.78 : 0.84,
    metalness: 0.06,
  });
  const skirtThickness = track.isElevatedZelbet ? 2.6 : track.eventType === 'race' ? 18.0 : 0.5;
  const skirtFlare = track.isElevatedZelbet ? 0 : track.eventType === 'race' ? 7.5 : 1.0;
  const roadGeo = createRoadGeometry(spline, skirtThickness, skirtFlare);
  const roadMesh = new THREE.Mesh(roadGeo, roadMat);
  roadMesh.receiveShadow = true;
  group.add(roadMesh);

  // 2b. Track Edge Curbs / Shoulders
  const curbGeo = createRoadCurbGeometry(spline, track.isElevatedZelbet);
  const curbMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.78,
    metalness: 0.05,
  });
  const curbMesh = new THREE.Mesh(curbGeo, curbMat);
  curbMesh.receiveShadow = true;
  group.add(curbMesh);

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
        s.x - s.rx * wetHw, s.y + 0.055, s.z - s.rz * wetHw,
        s.x + s.rx * wetHw, s.y + 0.055, s.z + s.rz * wetHw,
        next.x - next.rx * wetHw, next.y + 0.055, next.z - next.rz * wetHw,
        next.x + next.rx * wetHw, next.y + 0.055, next.z + next.rz * wetHw,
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
        color: 0x0f172a,
        roughness: 0.12,
        metalness: 0.35,
        transparent: true,
        opacity: 0.44,
        polygonOffset: true,
        polygonOffsetFactor: -1,
      });
      group.add(new THREE.Mesh(wetGeo, wetMat));
    }
  }

  // 2c. Continuous Vertex-Joined Breakable Steel Armco Guardrails + Chevrons, Braking Boards & Checkpoint Pylons
  if (!track.isElevatedZelbet && track.eventType === 'race') {
    const segCount = spline.barrierSegmentCount;
    const totalInstances = spline.barrierSegments.length;

    const railGeo = new THREE.BoxGeometry(1, 0.48, 0.2);
    const railMat = new THREE.MeshStandardMaterial({
      color: isNight ? 0x94a3b8 : 0xcbd5e1,
      roughness: 0.34,
      metalness: 0.78,
    });
    const railInst = new THREE.InstancedMesh(railGeo, railMat, totalInstances);

    const postGeo = new THREE.BoxGeometry(0.24, 0.98, 0.24);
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
        (seg.ay + seg.by) * 0.5 + 0.64,
        (seg.az + seg.bz) * 0.5,
      );
      scaleVec.set(exactLen + 0.22, 1, 1);
      mat4.compose(posVec, quat, scaleVec);
      railInst.setMatrixAt(idx, mat4);

      dummy.position.set(seg.ax, seg.ay + 0.47, seg.az);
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
    const chevronPts: Array<{ x: number; y: number; z: number; rotY: number }> = [];
    const tirePts: Array<{ x: number; y: number; z: number; rotY: number; isRed: boolean }> = [];
    const brakeBoardPts: Array<{ x: number; y: number; z: number; rotY: number }> = [];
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
          z: railPt.z + sPrev.rz * outsideSide * 0.95,
          rotY,
        });
        tirePts.push({
          x: railPt.x - sPrev.rx * outsideSide * 0.45,
          y: railPt.y + 0.45,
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
      chevronPts.forEach((pt, k) => {
        dummy.position.set(pt.x, pt.y, pt.z);
        dummy.rotation.set(0, pt.rotY, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        chevs.setMatrixAt(k, dummy.matrix);
      });
      chevs.computeBoundingSphere();
      group.add(chevs);

      const tireStackGeo = new THREE.CylinderGeometry(0.55, 0.58, 0.9, 10);
      const tireStackMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.72 });
      const tireStacks = new THREE.InstancedMesh(tireStackGeo, tireStackMat, tirePts.length);
      tirePts.forEach((pt, k) => {
        dummy.position.set(pt.x, pt.y, pt.z);
        dummy.rotation.set(0, pt.rotY, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        tireStacks.setMatrixAt(k, dummy.matrix);
        color.setHex(pt.isRed ? 0xdc2626 : 0xf8fafc);
        tireStacks.setColorAt(k, color);
      });
      tireStacks.computeBoundingSphere();
      group.add(tireStacks);
    }

    if (brakeBoardPts.length > 0) {
      const boardGeo = new THREE.BoxGeometry(1.65, 1.1, 0.16);
      const boardMat = new THREE.MeshStandardMaterial({ map: textures.brakeBoardMap, color: 0xffffff, roughness: 0.45 });
      const boards = new THREE.InstancedMesh(boardGeo, boardMat, brakeBoardPts.length);
      brakeBoardPts.forEach((pt, k) => {
        dummy.position.set(pt.x, pt.y, pt.z);
        dummy.rotation.set(0, pt.rotY, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        boards.setMatrixAt(k, dummy.matrix);
      });
      boards.computeBoundingSphere();
      group.add(boards);
    }
  }

  // 2d. 8-Sector Checkpoint Edge Markers on Race Tracks (clear visual gates without blocking road)
  if (track.eventType === 'race') {
    const cpPoleGeo = new THREE.CylinderGeometry(0.18, 0.22, 3.6, 8);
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
          smp.y + 1.8,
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
  }

  // 3. Start/Finish Complex: Checkered Strip, Starting Lights Gantry, Pit Wall, Timing Tower & Trybuna Grandstand
  const s0 = spline.samples[0];
  const startHeading = Math.atan2(s0.tz, s0.tx);
  const startStrip = new THREE.Mesh(
    new THREE.PlaneGeometry(3.4, spline.roadWidth * 0.92),
    new THREE.MeshStandardMaterial({
      map: textures.startLineMap,
      color: 0xffffff,
      roughness: 0.7,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    }),
  );
  startStrip.rotation.x = -Math.PI / 2;
  startStrip.rotation.z = -startHeading;
  startStrip.position.set(s0.x, s0.y + 0.08, s0.z);
  group.add(startStrip);

  const gantryGroup = new THREE.Group();
  gantryGroup.position.set(s0.x, s0.y, s0.z);
  gantryGroup.rotation.y = -startHeading;
  const pillarMat = new THREE.MeshStandardMaterial({ color: 0x1b2028, roughness: 0.4, metalness: 0.78 });
  const bannerMat = new THREE.MeshStandardMaterial({
    color: 0xf59e0b,
    emissive: 0x78350f,
    emissiveIntensity: 0.4,
    roughness: 0.3,
  });
  const hw = spline.halfWidth + 1.1;
  const pL = new THREE.Mesh(new THREE.BoxGeometry(0.7, 7.2, 0.7), pillarMat);
  pL.position.set(0, 3.6, -hw);
  const pR = pL.clone();
  pR.position.z = hw;
  const topBeam = new THREE.Mesh(new THREE.BoxGeometry(1.3, 1.35, hw * 2 + 1.4), bannerMat);
  topBeam.position.set(0, 7.0, 0);
  gantryGroup.add(pL, pR, topBeam);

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

    const standBase = new THREE.Mesh(new THREE.BoxGeometry(30, 4.5, 6.8), standMat);
    standBase.position.set(10, 2.0, -(spline.halfWidth + 8.8));
    const standTier = new THREE.Mesh(new THREE.BoxGeometry(29, 1.8, 4.2), stepMat);
    standTier.position.set(10, 4.5, -(spline.halfWidth + 9.4));
    const standRoof = new THREE.Mesh(new THREE.BoxGeometry(31, 0.35, 8.2), roofStandMat);
    standRoof.position.set(10, 6.6, -(spline.halfWidth + 8.5));
    const standPillarL = new THREE.Mesh(new THREE.BoxGeometry(0.45, 6.6, 0.45), pillarMat);
    standPillarL.position.set(-4, 3.3, -(spline.halfWidth + 11.8));
    const standPillarR = standPillarL.clone();
    standPillarR.position.x = 24;

    // Race Control Timing Tower next to Start Gantry
    const rcCore = new THREE.Mesh(new THREE.BoxGeometry(5.5, 13, 5.5), standMat);
    rcCore.position.set(-10, 6.2, spline.halfWidth + 7.2);
    const rcGlass = new THREE.Mesh(new THREE.BoxGeometry(6.4, 2.8, 6.4), towerGlassMat);
    rcGlass.position.set(-10, 12.2, spline.halfWidth + 7.2);
    const rcRoof = new THREE.Mesh(new THREE.BoxGeometry(6.8, 0.5, 6.8), roofStandMat);
    rcRoof.position.set(-10, 13.8, spline.halfWidth + 7.2);

    // Concrete Pit Wall Divider
    const pitWall = new THREE.Mesh(new THREE.BoxGeometry(38, 1.0, 0.6), standMat);
    pitWall.position.set(6, 0.5, -(spline.halfWidth + 3.8));
    gantryGroup.add(standBase, standTier, standRoof, standPillarL, standPillarR, rcCore, rcGlass, rcRoof, pitWall);
  }
  group.add(gantryGroup);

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
    const beaconCount = Math.floor(spline.samples.length / step) * 2;
    const beacons = new THREE.InstancedMesh(beaconGeo, beaconMat, beaconCount);
    let bIdx = 0;
    for (let i = 0; i < spline.samples.length; i += step) {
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

    // City Wielka Płyta apartment towers below + rooftop HVAC boxes
    const cityCount = 104;
    const cityGeo = new THREE.BoxGeometry(24, 1, 18);
    const cityBlocks = new THREE.InstancedMesh(cityGeo, blockMat, cityCount);
    const hvacGeo = new THREE.BoxGeometry(6, 2.8, 5);
    const hvacMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.7 });
    const hvacs = new THREE.InstancedMesh(hvacGeo, hvacMat, cityCount);
    for (let i = 0; i < cityCount; i++) {
      const angle = (i / cityCount) * Math.PI * 2 + (i % 3) * 0.2;
      const rad = span * 0.3 + ((i * 73) % 320);
      const bx = centerX + Math.cos(angle) * rad;
      const bz = centerZ + Math.sin(angle) * rad;
      const bh = 22 + ((i * 37) % 38);
      dummy.position.set(bx, bh * 0.5 - 1.4, bz);
      dummy.rotation.set(0, (i % 4) * (Math.PI / 2), 0);
      dummy.scale.set(0.85 + (i % 3) * 0.25, bh, 0.85 + (i % 2) * 0.3);
      dummy.updateMatrix();
      cityBlocks.setMatrixAt(i, dummy.matrix);
      color.setHSL(0.08, 0.08, 0.46 + (i % 5) * 0.07);
      cityBlocks.setColorAt(i, color);

      dummy.position.set(bx, bh - 0.1, bz);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      hvacs.setMatrixAt(i, dummy.matrix);
    }
    cityBlocks.computeBoundingSphere();
    hvacs.computeBoundingSphere();
    group.add(cityBlocks, hvacs);

    // 7 Composite Yellow Tower Cranes (Żurawie Budowlane) with counterweight & cab
    const craneMat = new THREE.MeshStandardMaterial({ color: 0xeab308, roughness: 0.45, metalness: 0.5 });
    const cwMat = new THREE.MeshStandardMaterial({ color: 0x3f3f46, roughness: 0.7 });
    for (let c = 0; c < 7; c++) {
      const ang = (c / 7) * Math.PI * 2 + 0.4;
      const rad = span * 0.36;
      const cx = centerX + Math.cos(ang) * rad;
      const cz = centerZ + Math.sin(ang) * rad;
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
      craneGrp.add(mast, jib, counterweight, peak);
      group.add(craneGrp);
    }
  } else if (
    track.theme === 'mountains_sowie' ||
    track.theme === 'nurburgring' ||
    track.theme === 'tatry_alpine'
  ) {
    const isTatry = track.theme === 'tatry_alpine';
    const treeCount = 155;
    const trunkGeo = new THREE.CylinderGeometry(0.28, 0.42, 3.4, 6);
    const crownLowGeo = new THREE.ConeGeometry(2.7, 7.2, 7);
    const crownTopGeo = new THREE.ConeGeometry(2.0, 6.2, 7);
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x4b3621, roughness: 0.9 });
    const crownMat = new THREE.MeshStandardMaterial({ color: 0x1e4620, roughness: 0.84 });

    const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, treeCount);
    const crownsLow = new THREE.InstancedMesh(crownLowGeo, crownMat, treeCount);
    const crownsTop = new THREE.InstancedMesh(crownTopGeo, crownMat, treeCount);

    let placed = 0;
    for (let i = 0; i < treeCount * 2 && placed < treeCount; i++) {
      const s = spline.samples[(i * 5) % spline.samples.length];
      const side = i % 2 === 0 ? 1 : -1;
      const offset = spline.halfWidth + 13 + ((i * 19) % 58);
      const tx = s.x + s.rx * side * offset;
      const tz = s.z + s.rz * side * offset;

      let tooClose = false;
      for (let j = 0; j < spline.samples.length; j += 3) {
        const sj = spline.samples[j];
        const dx = tx - sj.x;
        const dz = tz - sj.z;
        if (dx * dx + dz * dz < (spline.halfWidth + 10) * (spline.halfWidth + 10)) {
          tooClose = true;
          break;
        }
      }
      if (tooClose) continue;

      const scale = 0.85 + ((i * 13) % 6) * 0.14;
      const baseGroundY = Math.max(-0.2, s.y - 0.6);
      dummy.position.set(tx, baseGroundY + 1.5 * scale, tz);
      dummy.rotation.set(0, i * 0.7, 0);
      dummy.scale.set(scale, scale, scale);
      dummy.updateMatrix();
      trunks.setMatrixAt(placed, dummy.matrix);

      dummy.position.set(tx, baseGroundY + 5.2 * scale, tz);
      dummy.updateMatrix();
      crownsLow.setMatrixAt(placed, dummy.matrix);

      dummy.position.set(tx, baseGroundY + 8.6 * scale, tz);
      dummy.updateMatrix();
      crownsTop.setMatrixAt(placed, dummy.matrix);

      color.setHSL(isTatry ? 0.36 : 0.32, 0.44, 0.15 + (placed % 4) * 0.04);
      crownsLow.setColorAt(placed, color);
      crownsTop.setColorAt(placed, color);
      placed++;
    }
    trunks.count = placed;
    crownsLow.count = placed;
    crownsTop.count = placed;
    trunks.computeBoundingSphere();
    crownsLow.computeBoundingSphere();
    crownsTop.computeBoundingSphere();
    group.add(trunks, crownsLow, crownsTop);

    // Granite Rock Outcrops / Alpine Boulders along track shoulders
    const rockCount = 46;
    const rockGeo = new THREE.DodecahedronGeometry(1.0, 0);
    const rockMat = new THREE.MeshStandardMaterial({ color: isTatry ? 0x64748b : 0x57534e, roughness: 0.92 });
    const rocks = new THREE.InstancedMesh(rockGeo, rockMat, rockCount);
    let rPlaced = 0;
    for (let i = 0; i < rockCount * 2 && rPlaced < rockCount; i++) {
      const s = spline.samples[(i * 9) % spline.samples.length];
      const side = i % 2 === 0 ? 1 : -1;
      const offset = spline.halfWidth + 9 + ((i * 11) % 24);
      const rx = s.x + s.rx * side * offset;
      const rz = s.z + s.rz * side * offset;
      let near = false;
      for (let j = 0; j < spline.samples.length; j += 4) {
        const sj = spline.samples[j];
        if ((rx - sj.x) ** 2 + (rz - sj.z) ** 2 < (spline.halfWidth + 6.5) ** 2) {
          near = true;
          break;
        }
      }
      if (near) continue;
      const scXZ = 2.2 + (i % 4) * 1.4;
      const scY = 1.6 + (i % 3) * 1.2;
      dummy.position.set(rx, Math.max(0, s.y - 0.5) + scY * 0.45, rz);
      dummy.rotation.set(i * 0.3, i * 0.8, 0);
      dummy.scale.set(scXZ, scY, scXZ * 0.8);
      dummy.updateMatrix();
      rocks.setMatrixAt(rPlaced++, dummy.matrix);
    }
    rocks.count = rPlaced;
    rocks.computeBoundingSphere();
    group.add(rocks);

    // Alpine Wooden Mountain Chalets ("Schronisko") on Tatry & Pierzchały
    if (isTatry || track.theme === 'mountains_sowie') {
      const woodMat = new THREE.MeshStandardMaterial({ color: 0x78350f, roughness: 0.85 });
      const chaletRoofMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.7 });
      for (let c = 0; c < 4; c++) {
        const s = spline.samples[Math.floor(((c + 0.5) / 4) * spline.samples.length)];
        const side = c % 2 === 0 ? 1 : -1;
        const cx = s.x + s.rx * side * (spline.halfWidth + 24);
        const cz = s.z + s.rz * side * (spline.halfWidth + 24);
        const chalet = new THREE.Group();
        chalet.position.set(cx, Math.max(0, s.y - 0.5), cz);
        chalet.rotation.y = -Math.atan2(s.tz, s.tx);
        const walls = new THREE.Mesh(new THREE.BoxGeometry(11, 5.2, 7.5), woodMat);
        walls.position.y = 2.6;
        const roof = new THREE.Mesh(new THREE.ConeGeometry(7.8, 4.4, 4), chaletRoofMat);
        roof.rotation.y = Math.PI / 4;
        roof.position.y = 7.4;
        chalet.add(walls, roof);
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
    for (let p = 0; p < peakCount; p++) {
      const ang = (p / peakCount) * Math.PI * 2;
      const dist = span * 0.65 + (p % 3) * 60;
      const pScale = 0.85 + (p % 4) * 0.28;
      const px = centerX + Math.cos(ang) * dist;
      const pz = centerZ + Math.sin(ang) * dist;
      const peakH = isTatry ? 155 : 98;
      dummy.position.set(px, (peakH * 0.42) * pScale - 6, pz);
      dummy.rotation.set(0, p * 0.9, 0);
      dummy.scale.set(pScale, pScale, pScale);
      dummy.updateMatrix();
      peaks.setMatrixAt(p, dummy.matrix);
      if (snowCaps) {
        dummy.position.set(px, (peakH * 0.72) * pScale - 4, pz);
        dummy.updateMatrix();
        snowCaps.setMatrixAt(p, dummy.matrix);
      }
    }
    peaks.computeBoundingSphere();
    group.add(peaks);
    if (snowCaps) {
      snowCaps.computeBoundingSphere();
      group.add(snowCaps);
    }
  } else if (track.theme === 'coastal_hel') {
    // Wind turbines + red/white Baltic lighthouse + sailboats on sea + coastal pines + harbor pier
    const poleMat = new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.45 });
    const pineGeo = new THREE.ConeGeometry(2.2, 6.8, 7);
    const pineMat = new THREE.MeshStandardMaterial({ color: 0x22543d, roughness: 0.85 });
    const pines = new THREE.InstancedMesh(pineGeo, pineMat, 75);
    let pIdx = 0;
    for (let i = 0; i < 140 && pIdx < 75; i++) {
      const s = spline.samples[(i * 6) % spline.samples.length];
      const side = i % 2 === 0 ? 1 : -1;
      const offset = spline.halfWidth + 8 + ((i * 7) % 10);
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
      const sc = 0.75 + (i % 4) * 0.16;
      dummy.position.set(tx, s.y + 2.8 * sc, tz);
      dummy.rotation.set(0, i, 0);
      dummy.scale.set(sc, sc, sc);
      dummy.updateMatrix();
      pines.setMatrixAt(pIdx++, dummy.matrix);
    }
    pines.count = pIdx;
    pines.computeBoundingSphere();
    group.add(pines);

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

    // 7 Offshore Wind Turbines
    for (let w = 0; w < 7; w++) {
      const ang = (w / 7) * Math.PI * 2 + 0.3;
      const dist = span * 0.42;
      const wx = centerX + Math.cos(ang) * dist;
      const wz = centerZ + Math.sin(ang) * dist;
      const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 1.3, 44, 10), poleMat);
      mast.position.set(wx, 21.5, wz);
      const hub = new THREE.Mesh(new THREE.BoxGeometry(2.2, 1.8, 3.2), poleMat);
      hub.position.set(wx, 43.5, wz);
      hub.rotation.y = ang;
      for (let b = 0; b < 3; b++) {
        const blade = new THREE.Mesh(new THREE.BoxGeometry(0.45, 16, 1.2), poleMat);
        blade.position.set(wx, 43.5, wz);
        blade.rotation.z = (b * Math.PI * 2) / 3 + 0.4;
        blade.translateY(8);
        group.add(blade);
      }
      group.add(mast, hub);
    }

    // Iconic Red & White Baltic Lighthouse ("Latarnia Morska Hel") + Glowing Beam
    const lhX = centerX + span * 0.34;
    const lhZ = centerZ - span * 0.22;
    const lhBase = new THREE.Mesh(
      new THREE.CylinderGeometry(2.6, 4.2, 34, 12),
      new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.6 }),
    );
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
    const beamGeo = new THREE.ConeGeometry(16, 65, 14, 1, true);
    beamGeo.rotateZ(Math.PI / 2);
    const lhBeam = new THREE.Mesh(
      beamGeo,
      new THREE.MeshBasicMaterial({ color: 0xfef08a, transparent: true, opacity: 0.14, side: THREE.DoubleSide, depthWrite: false }),
    );
    lhBeam.position.set(lhX - 32, 35.5, lhZ);
    group.add(lhBase, lhBand, lhLantern, lhBeam);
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
    let placed = 0;
    for (let i = 0; i < count * 2 && placed < count; i++) {
      const s = spline.samples[(i * 7) % spline.samples.length];
      const side = i % 2 === 0 ? 1 : -1;
      const offset = spline.halfWidth + 20 + ((i * 29) % 48);
      const bx = s.x + s.rx * side * offset;
      const bz = s.z + s.rz * side * offset;
      let tooClose = false;
      for (let j = 0; j < spline.samples.length; j += 4) {
        const sj = spline.samples[j];
        if ((bx - sj.x) ** 2 + (bz - sj.z) ** 2 < (spline.halfWidth + 14) ** 2) {
          tooClose = true;
          break;
        }
      }
      if (tooClose) continue;
      const bh = 22 + (i % 6) * 10;
      dummy.position.set(bx, bh * 0.5 - 0.6, bz);
      dummy.rotation.set(0, Math.atan2(s.tz, s.tx), 0);
      dummy.scale.set(1, bh, 1);
      dummy.updateMatrix();
      bldgs.setMatrixAt(placed++, dummy.matrix);
    }
    bldgs.count = placed;
    bldgs.computeBoundingSphere();
    group.add(bldgs);

    // Trackside Streetlamps with warm glowing sodium/LED bulbs
    const poleGeo = new THREE.CylinderGeometry(0.14, 0.2, 7.5, 6);
    const lampGeo = new THREE.BoxGeometry(0.7, 0.3, 1.4);
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.7 });
    const lampMat = new THREE.MeshStandardMaterial({
      color: 0xfef08a,
      emissive: 0xf59e0b,
      emissiveIntensity: 2.3,
    });
    const lampStep = 6;
    const lampTotal = Math.floor(spline.samples.length / lampStep) * 2;
    const poles = new THREE.InstancedMesh(poleGeo, poleMat, lampTotal);
    const lamps = new THREE.InstancedMesh(lampGeo, lampMat, lampTotal);
    let lIdx = 0;
    for (let i = 0; i < spline.samples.length; i += lampStep) {
      const s = spline.samples[i];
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
        lamps.setMatrixAt(lIdx++, dummy.matrix);
      }
    }
    poles.count = lIdx;
    lamps.count = lIdx;
    poles.computeBoundingSphere();
    lamps.computeBoundingSphere();
    group.add(poles, lamps);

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

    // Iconic Katowice "Spodek" Saucer Arena with outer buttresses!
    const spodekBase = new THREE.Mesh(
      new THREE.CylinderGeometry(32, 20, 12, 20),
      new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.35, metalness: 0.7 }),
    );
    spodekBase.position.set(centerX, 7, centerZ);
    const spodekDome = new THREE.Mesh(
      new THREE.CylinderGeometry(16, 28, 5, 20),
      new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.4, metalness: 0.65 }),
    );
    spodekDome.position.set(centerX, 15.5, centerZ);
    const spodekRim = new THREE.Mesh(
      new THREE.TorusGeometry(31.5, 1.4, 8, 24),
      neonStripMat,
    );
    spodekRim.rotation.x = Math.PI / 2;
    spodekRim.position.set(centerX, 12.6, centerZ);
    group.add(spodekBase, spodekDome, spodekRim);
  } else if (track.theme === 'nowa_huta' || track.theme === 'highway_a4') {
    const bldgMat = new THREE.MeshStandardMaterial({
      map: textures.concreteWallMap,
      color: 0xffffff,
      roughness: 0.82,
    });
    const bldgGeo = new THREE.BoxGeometry(18, 1, 12);
    const count = 58;
    const bldgs = new THREE.InstancedMesh(bldgGeo, bldgMat, count);
    let placed = 0;

    for (let i = 0; i < count * 2 && placed < count; i++) {
      const s = spline.samples[(i * 9) % spline.samples.length];
      const side = i % 2 === 0 ? 1 : -1;
      const offset = spline.halfWidth + 24 + ((i * 29) % 44);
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
      if (tooClose) continue;

      const bh = track.theme === 'nowa_huta' ? 18 + (i % 5) * 6 : 9 + (i % 3) * 5;
      dummy.position.set(bx, bh * 0.5 - 0.6, bz);
      dummy.rotation.set(0, Math.atan2(s.tz, s.tx), 0);
      dummy.scale.set(1, bh, 1);
      dummy.updateMatrix();
      bldgs.setMatrixAt(placed++, dummy.matrix);
    }
    bldgs.count = placed;
    bldgs.computeBoundingSphere();
    group.add(bldgs);

    if (track.theme === 'nowa_huta') {
      // Iconic Steelworks Smokestacks + Blast Furnaces + Pipe Bridge (Huta Sendzimira)
      const stackMat = new THREE.MeshStandardMaterial({ color: 0x9ca3af, roughness: 0.75 });
      const capMat = new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.6 });
      const pipeMat = new THREE.MeshStandardMaterial({ color: 0x475569, metalness: 0.75, roughness: 0.4 });
      for (let k = 0; k < 5; k++) {
        const ang = (k / 5) * Math.PI * 2;
        const sx = centerX + Math.cos(ang) * 55;
        const sz = centerZ + Math.sin(ang) * 55;
        const stack = new THREE.Mesh(new THREE.CylinderGeometry(2.2, 3.8, 56, 12), stackMat);
        stack.position.set(sx, 27.5, sz);
        const cap = new THREE.Mesh(new THREE.CylinderGeometry(2.3, 2.5, 6.5, 12), capMat);
        cap.position.set(sx, 52, sz);
        const furnace = new THREE.Mesh(new THREE.CylinderGeometry(7, 8.5, 22, 10), pipeMat);
        furnace.position.set(sx + 14, 10, sz);
        group.add(stack, cap, furnace);
      }
    } else {
      // Highway A4 Green Motorway Overhead Gantry Signs + Orange Toll Plaza ("Bramki A4")!
      const signPostMat = new THREE.MeshStandardMaterial({ color: 0x64748b, metalness: 0.7 });
      const signMat = new THREE.MeshStandardMaterial({ color: 0x15803d, roughness: 0.45 });
      const tollMat = new THREE.MeshStandardMaterial({ color: 0xf97316, roughness: 0.5 });
      const stepG = Math.max(12, Math.floor(spline.samples.length / 5));
      for (let i = stepG; i < spline.samples.length; i += stepG) {
        const s = spline.samples[i];
        const hAng = Math.atan2(s.tz, s.tx);
        const arch = new THREE.Group();
        arch.position.set(s.x, s.y, s.z);
        arch.rotation.y = -hAng;
        const gW = spline.halfWidth + 2.2;
        const postL = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.3, 7.2, 8), signPostMat);
        postL.position.set(0, 3.6, -gW);
        const postR = postL.clone();
        postR.position.z = gW;
        const bar = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.4, gW * 2 + 0.6), signPostMat);
        bar.position.set(0, 7.2, 0);
        const board = new THREE.Mesh(new THREE.BoxGeometry(0.25, 1.9, 9.5), signMat);
        board.position.set(0, 6.8, -3.5);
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
      tollGrp.add(canopy);
      group.add(tollGrp);
    }
  } else if (track.theme === 'parking_bestia' || track.theme === 'parking_galeria') {
    // Shopping Hall / Market Facade + Tall Floodlight Masts + Parked Spectator Cars!
    const hallColor = track.theme === 'parking_bestia' ? 0x334155 : 0x263244;
    const signColor = track.theme === 'parking_bestia' ? 0xf59e0b : 0x38bdf8;
    const hall = new THREE.Mesh(
      new THREE.BoxGeometry(118, 15, 24),
      new THREE.MeshStandardMaterial({ color: hallColor, roughness: 0.75 }),
    );
    hall.position.set(centerX, 7.0, minZ - 40);
    const hallSign = new THREE.Mesh(
      new THREE.BoxGeometry(72, 3.4, 1.2),
      new THREE.MeshStandardMaterial({ color: signColor, emissive: signColor, emissiveIntensity: 0.7 }),
    );
    hallSign.position.set(centerX, 11.8, minZ - 27.5);
    const canopy = new THREE.Mesh(
      new THREE.BoxGeometry(42, 0.5, 8),
      new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.6 }),
    );
    canopy.position.set(centerX, 4.8, minZ - 25.0);
    group.add(hall, hallSign, canopy);

    // 8 Parking Floodlight Masts
    const mastMat = new THREE.MeshStandardMaterial({ color: 0x475569, metalness: 0.6 });
    const floodMat = new THREE.MeshStandardMaterial({ color: 0xfef9c3, emissive: 0xfef08a, emissiveIntensity: 2.0 });
    for (let m = 0; m < 8; m++) {
      const s = spline.samples[Math.floor((m / 8) * spline.samples.length)];
      const mx = s.x + s.rx * (spline.halfWidth + 5.8);
      const mz = s.z + s.rz * (spline.halfWidth + 5.8);
      const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.3, 12.5, 8), mastMat);
      mast.position.set(mx, 6.2, mz);
      const head = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.6, 0.9), floodMat);
      head.position.set(mx, 12.4, mz);
      group.add(mast, head);
    }

    // Parked Spectator Cars around outside parking bays (InstancedMesh)
    const specCarCount = 24;
    const specCarGeo = new THREE.BoxGeometry(4.2, 1.35, 1.85);
    const specCarMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.35, metalness: 0.5 });
    const specCars = new THREE.InstancedMesh(specCarGeo, specCarMat, specCarCount);
    const palette = [0xdc2626, 0x2563eb, 0xeab308, 0x94a3b8, 0x16a34a, 0x1e293b];
    let sPlaced = 0;
    for (let k = 0; k < specCarCount * 2 && sPlaced < specCarCount; k++) {
      const s = spline.samples[(k * 7) % spline.samples.length];
      const cx = s.x + s.rx * (spline.halfWidth + 11.5);
      const cz = s.z + s.rz * (spline.halfWidth + 11.5);
      let tooClose = false;
      for (let j = 0; j < spline.samples.length; j += 4) {
        const sj = spline.samples[j];
        if ((cx - sj.x) ** 2 + (cz - sj.z) ** 2 < (spline.halfWidth + 8.5) ** 2) {
          tooClose = true;
          break;
        }
      }
      if (tooClose) continue;
      dummy.position.set(cx, 0.72, cz);
      dummy.rotation.set(0, -Math.atan2(s.tz, s.tx) + Math.PI / 2, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      specCars.setMatrixAt(sPlaced, dummy.matrix);
      color.setHex(palette[sPlaced % palette.length]);
      specCars.setColorAt(sPlaced, color);
      sPlaced++;
    }
    specCars.count = sPlaced;
    specCars.computeBoundingSphere();
    group.add(specCars);
  } else if (track.theme === 'drift_academy') {
    // Wide concrete-asphalt Drift Academy pad + slalom cone rings + perimeter banner fence
    const padFloor = new THREE.Mesh(
      new THREE.PlaneGeometry(span * 1.4, span * 1.4),
      new THREE.MeshStandardMaterial({ map: textures.parkingMap, color: 0x3b4250, roughness: 0.88 }),
    );
    padFloor.rotation.x = -Math.PI / 2;
    padFloor.position.set(centerX, -0.08, centerZ);
    padFloor.receiveShadow = true;
    group.add(padFloor);

    // Practice circle markings
    const ringMat = new THREE.MeshBasicMaterial({ color: 0xf59e0b, side: THREE.DoubleSide });
    for (const [rx, rz] of [
      [0, -85],
      [95, -75],
      [-95, -75],
    ]) {
      const circleRing = new THREE.Mesh(new THREE.RingGeometry(15.5, 17.0, 36), ringMat);
      circleRing.rotation.x = -Math.PI / 2;
      circleRing.position.set(rx, 0.06, rz);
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
    cones.computeBoundingSphere();
    group.add(cones);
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
        new THREE.MeshBasicMaterial({ color: 0xf59e0b, side: THREE.DoubleSide, transparent: true, opacity: 0.78 }),
      );
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(obs.x, baseY + 0.08, obs.z);
      group.add(ring);
    }
  }

  return group;
}

export function buildTrainingRacingLineMesh(spline: TrackSpline): THREE.Mesh {
  const samples = spline.samples;
  const n = samples.length;
  const ribbonHalfW = 0.85;

  const positions: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= n; i++) {
    const idx = i % n;
    const s = samples[idx];
    // Look slightly ahead for upcoming corner curvature -> red braking zone, amber coast, green throttle!
    let aheadCurv = 0;
    for (let k = 0; k <= 9; k++) {
      aheadCurv = Math.max(aheadCurv, Math.abs(samples[(idx + k) % n].curvature));
    }

    // Shift racing line gently toward corner inside apex
    const apexShift = Math.max(-spline.halfWidth * 0.42, Math.min(spline.halfWidth * 0.42, s.curvature * 18));
    const cx = s.x + s.rx * apexShift;
    const cz = s.z + s.rz * apexShift;

    let r = 0.14;
    let g = 0.86;
    let b = 0.36;
    if (aheadCurv >= 0.19) {
      // Heavy braking zone: bright red
      r = 0.94;
      g = 0.22;
      b = 0.22;
    } else if (aheadCurv >= 0.09) {
      // Corner entry / lift off: amber
      r = 0.96;
      g = 0.68;
      b = 0.12;
    }

    positions.push(cx - s.rx * ribbonHalfW, s.y + 0.09, cz - s.rz * ribbonHalfW);
    colors.push(r, g, b);
    positions.push(cx + s.rx * ribbonHalfW, s.y + 0.09, cz + s.rz * ribbonHalfW);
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
    opacity: 0.72,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
  });
  return new THREE.Mesh(geo, mat);
}
