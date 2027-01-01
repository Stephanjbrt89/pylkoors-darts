'use client';

import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import * as CANNON from 'cannon-es';
import {
  BARREL_DIAMETER,
  BARREL_HEIGHT,
  BARREL_POINTS,
  BOARD_ORDER,
  CASTLE_BOARD_CENTER_X,
  CASTLE_BOARD_CENTER_Y,
  CASTLE_BOARD_RADIUS,
  boardLocalToSegment,
  getCastleBlueprint,
  mapDartToCastleTarget,
  type CastleBlueprint,
  type CastlePieceSpec,
} from '@/lib/engines/castleCrushers';
import { CastleCrushersAudio } from '@/lib/services/castleCrushersAudio';

export interface ActiveCastleShot {
  id: number;
  segment: string;
  coords?: { x: number; y: number } | null;
}

export interface CastleShotResult {
  shotId: number;
  rawSegment: string;
  shotScore: number;
  chainCount: number;
  barrelsBlown: number;
  blocksAffected: number;
  destroyedPct: number;
}

interface CastleCrushersStageProps {
  level: number;
  castleInstanceKey: number;
  pendingShot: ActiveCastleShot | null;
  undoCounter: number;
  effectsOn: boolean;
  interactive: boolean;
  onManualDart: (segment: string, coords: { x: number; y: number }) => void;
  onShotComplete: (result: CastleShotResult) => void;
  onLiveScoreChange?: (score: number, blocks: number) => void;
  onBusyChange?: (busy: boolean) => void;
}

interface PieceRuntime {
  spec: CastlePieceSpec;
  mesh: THREE.Object3D;
  body: CANNON.Body;
  restPos: THREE.Vector3;
  restQuat: THREE.Quaternion;
  scored: boolean;
  detonated: boolean;
  ropes?: THREE.Mesh[];
  ropeConstraints?: CANNON.DistanceConstraint[];
}

interface SnapshotEntry {
  pieces: Array<{
    id: string;
    px: number;
    py: number;
    pz: number;
    qx: number;
    qy: number;
    qz: number;
    qw: number;
    scored: boolean;
    detonated: boolean;
    ropeAlive: boolean;
  }>;
}

interface ExplosionEffect {
  group: THREE.Group;
  core: THREE.Mesh;
  outer: THREE.Mesh;
  age: number;
  duration: number;
}

interface DebrisParticle {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  rotVel: THREE.Vector3;
  age: number;
  maxAge: number;
}

interface FloatingPopup {
  el: HTMLDivElement;
  worldPos: THREE.Vector3;
  age: number;
  maxAge: number;
  active: boolean;
}

const POPUP_POOL_SIZE = 24;

// Module-level reusable math helpers (zero GC inside render loop)
const _v3A = new THREE.Vector3();
const _v3B = new THREE.Vector3();
const _v3Proj = new THREE.Vector3();
const _qA = new THREE.Quaternion();
const _up = new THREE.Vector3(0, 1, 0);

const STONE_TINTS = [0xc4ad8e, 0xb69c7c, 0xa78b6b];
const TOWER_TINTS = [0xbda688, 0xb09778, 0xa18666];

function detectSoftwareWebGL(): boolean {
  if (typeof document === 'undefined') return false;
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return false;
  }
}

function createSkyBackdropTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createLinearGradient(0, 0, 0, 512);
  grad.addColorStop(0, '#5a6b69');
  grad.addColorStop(0.55, '#6c7e7b');
  grad.addColorStop(1, '#586764');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 512);
  // Subtle sunlit radial glow behind upper castle silhouette
  const glow = ctx.createRadialGradient(270, 210, 20, 270, 210, 280);
  glow.addColorStop(0, 'rgba(235, 224, 204, 0.22)');
  glow.addColorStop(1, 'rgba(235, 224, 204, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, 512, 512);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createStoneTexture(baseHex: string, mortarHex: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, 256, 256);

  // Subtle carved ashlar stone courses & speckles
  ctx.strokeStyle = mortarHex;
  ctx.lineWidth = 4;
  for (let row = 0; row < 4; row++) {
    const y = row * 64;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(256, y);
    ctx.stroke();
    const offset = row % 2 === 0 ? 0 : 64;
    for (let x = offset; x < 256; x += 128) {
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x, y + 64);
      ctx.stroke();
    }
  }
  for (let i = 0; i < 420; i++) {
    const sx = (i * 73) % 256;
    const sy = (i * 137) % 256;
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.06)' : 'rgba(60,42,28,0.08)';
    ctx.fillRect(sx, sy, 3, 3);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

function buildDartboardOverlay(maxAnisotropy: number): THREE.Group {
  const group = new THREE.Group();
  const r = CASTLE_BOARD_RADIUS;

  const wireMat = new THREE.LineBasicMaterial({
    color: 0xf4ead8,
    transparent: true,
    opacity: 0.48,
    depthTest: false,
  });

  // Concentric rings (outer edge, double inner, triple outer, triple inner, outer bull, bull)
  const ringRadii = [1.0, 0.855, 0.655, 0.525, 0.105, 0.045];
  ringRadii.forEach((ratio) => {
    const pts: THREE.Vector3[] = [];
    const segs = 96;
    for (let i = 0; i <= segs; i++) {
      const a = (i / segs) * Math.PI * 2;
      pts.push(new THREE.Vector3(Math.cos(a) * r * ratio, Math.sin(a) * r * ratio, 0));
    }
    const geo = new THREE.BufferGeometry().setFromPoints(pts);
    const line = new THREE.Line(geo, wireMat);
    line.renderOrder = 15;
    group.add(line);
  });

  // 20 radial wedge lines starting just outside outer bull
  for (let i = 0; i < 20; i++) {
    const deg = 90 - i * 18 + 9;
    const rad = (deg * Math.PI) / 180;
    const pts = [
      new THREE.Vector3(Math.cos(rad) * r * 0.105, Math.sin(rad) * r * 0.105, 0),
      new THREE.Vector3(Math.cos(rad) * r * 1.0, Math.sin(rad) * r * 1.0, 0),
    ];
    const geo = new THREE.BufferGeometry().setFromPoints(pts);
    const line = new THREE.Line(geo, wireMat);
    line.renderOrder = 15;
    group.add(line);
  }

  // Crisp transparent canvas texture for the 20 board numbers sitting nicely inside the rim
  const size = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, size, size);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '800 44px system-ui, -apple-system, sans-serif';

  BOARD_ORDER.forEach((num, i) => {
    const angleDeg = 90 - i * 18;
    const rad = (angleDeg * Math.PI) / 180;
    const nr = size * 0.46;
    const px = size / 2 + Math.cos(rad) * nr;
    const py = size / 2 - Math.sin(rad) * nr;
    ctx.strokeStyle = 'rgba(20, 26, 26, 0.55)';
    ctx.lineWidth = 6;
    ctx.strokeText(String(num), px, py);
    ctx.fillStyle = 'rgba(248, 240, 224, 0.78)';
    ctx.fillText(String(num), px, py);
  });

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;

  const numPlane = new THREE.Mesh(
    new THREE.PlaneGeometry(r * 2.02, r * 2.02),
    new THREE.MeshBasicMaterial({
      map: tex,
      transparent: true,
      depthWrite: false,
      depthTest: false,
    })
  );
  numPlane.renderOrder = 16;
  group.add(numPlane);

  // Align overlay directly on z = 0 (castle center plane) to eliminate perspective parallax!
  group.position.set(CASTLE_BOARD_CENTER_X, CASTLE_BOARD_CENTER_Y, 0.0);
  return group;
}

function buildBarrelMesh(): THREE.Group {
  const g = new THREE.Group();
  const radius = BARREL_DIAMETER / 2;
  const height = BARREL_HEIGHT;

  // Bright crimson wooden stave barrel body
  const bodyGeo = new THREE.CylinderGeometry(radius * 0.94, radius * 0.94, height * 0.96, 12);
  const bodyMat = new THREE.MeshStandardMaterial({
    color: 0xd63636,
    roughness: 0.55,
    metalness: 0.08,
  });
  const bodyMesh = new THREE.Mesh(bodyGeo, bodyMat);
  bodyMesh.castShadow = true;
  bodyMesh.receiveShadow = true;
  g.add(bodyMesh);

  // Middle bulge stave band for iconic keg silhouette
  const midGeo = new THREE.CylinderGeometry(radius * 1.0, radius * 1.0, height * 0.52, 12);
  const midMesh = new THREE.Mesh(midGeo, bodyMat);
  midMesh.castShadow = true;
  g.add(midMesh);

  // Top & bottom dark iron hoops (high roughness/metalness contrast vs crimson staves)
  const hoopMat = new THREE.MeshStandardMaterial({
    color: 0x2f353b,
    roughness: 0.28,
    metalness: 0.85,
  });
  [-height * 0.34, 0, height * 0.34].forEach((hy, idx) => {
    const hr = idx === 1 ? radius * 1.02 : radius * 0.97;
    const hoop = new THREE.Mesh(new THREE.CylinderGeometry(hr, hr, 0.085, 14), hoopMat);
    hoop.position.y = hy;
    g.add(hoop);
  });

  // Top dark wood bung lid
  const lid = new THREE.Mesh(
    new THREE.CylinderGeometry(radius * 0.86, radius * 0.86, 0.05, 12),
    new THREE.MeshStandardMaterial({ color: 0x7c2222, roughness: 0.72, metalness: 0.05 })
  );
  lid.position.y = height * 0.48;
  g.add(lid);

  // Crisp subtle white rim outline so explosive barrels pop dramatically like the Dartsee screenshots
  const outlineMat = new THREE.MeshBasicMaterial({
    color: 0xf8fafc,
    side: THREE.BackSide,
    transparent: true,
    opacity: 0.78,
  });
  const outline = new THREE.Mesh(
    new THREE.CylinderGeometry(radius * 1.12, radius * 1.12, height * 1.06, 12),
    outlineMat
  );
  g.add(outline);

  return g;
}

function buildPieceMesh(
  spec: CastlePieceSpec,
  stoneTex: THREE.CanvasTexture,
  woodTex: THREE.CanvasTexture
): THREE.Object3D {
  if (spec.kind === 'BARREL') {
    return buildBarrelMesh();
  }

  if (spec.kind === 'TIMBER_BEAM') {
    const g = new THREE.Group();
    const woodMat = new THREE.MeshStandardMaterial({
      color: 0x624533,
      map: woodTex,
      roughness: 0.82,
      metalness: 0.05,
    });
    const beam = new THREE.Mesh(new THREE.BoxGeometry(spec.w, spec.h, spec.d), woodMat);
    beam.castShadow = true;
    beam.receiveShadow = true;
    g.add(beam);

    // Iron end-brackets for silhouette contrast
    const ironMat = new THREE.MeshStandardMaterial({
      color: 0x3b4046,
      roughness: 0.32,
      metalness: 0.82,
    });
    [-spec.w * 0.44, spec.w * 0.44].forEach((ox) => {
      const cap = new THREE.Mesh(
        new THREE.BoxGeometry(0.11, spec.h * 1.08, spec.d * 1.08),
        ironMat
      );
      cap.position.x = ox;
      g.add(cap);
    });
    return g;
  }

  if (spec.kind === 'TOWER_DRUM') {
    const g = new THREE.Group();
    const color = TOWER_TINTS[(spec.tintIndex ?? 0) % TOWER_TINTS.length];
    const mat = new THREE.MeshStandardMaterial({
      color,
      map: stoneTex,
      roughness: 0.86,
      metalness: 0.04,
      flatShading: true,
    });
    const r = spec.w / 2;
    const drum = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.98, r, spec.h, 12), mat);
    drum.castShadow = true;
    drum.receiveShadow = true;
    g.add(drum);

    // Subtle stone molding collar near top of each drum
    const rim = new THREE.Mesh(
      new THREE.CylinderGeometry(r * 1.03, r * 1.01, spec.h * 0.14, 12),
      new THREE.MeshStandardMaterial({ color: 0xb19a80, roughness: 0.9, metalness: 0.02 })
    );
    rim.position.y = spec.h * 0.43;
    g.add(rim);
    return g;
  }

  // STONE_BLOCK, CRENEL, ARCH_PILLAR, ARCH_LINTEL
  const tint = STONE_TINTS[(spec.tintIndex ?? 0) % STONE_TINTS.length];
  const mat = new THREE.MeshStandardMaterial({
    color: tint,
    map: stoneTex,
    roughness: 0.88,
    metalness: 0.03,
  });
  const g = new THREE.Group();
  const block = new THREE.Mesh(new THREE.BoxGeometry(spec.w, spec.h, spec.d), mat);
  block.castShadow = true;
  block.receiveShadow = true;
  g.add(block);

  // Subtle chamfer lip on arch lintels so bridges look architectural
  if (spec.kind === 'ARCH_LINTEL') {
    const keystone = new THREE.Mesh(
      new THREE.BoxGeometry(0.38, spec.h * 1.18, spec.d * 1.06),
      new THREE.MeshStandardMaterial({ color: 0xb49d84, roughness: 0.9, metalness: 0.04 })
    );
    g.add(keystone);
  }
  return g;
}

function buildCraneArmMesh(spec: NonNullable<CastleBlueprint['craneArm']>): THREE.Group {
  const g = new THREE.Group();
  const woodMat = new THREE.MeshStandardMaterial({
    color: 0x7b5b49,
    roughness: 0.86,
    metalness: 0.05,
  });
  const trimMat = new THREE.MeshStandardMaterial({
    color: 0x45352d,
    roughness: 0.65,
    metalness: 0.35,
  });

  // Curved multi-segment sweeping timber crane arm arching cleanly from right cliff over the castle
  const pts = [
    new THREE.Vector3(spec.baseX + 0.8, spec.baseY - 2.4, spec.baseZ),
    new THREE.Vector3(spec.baseX, spec.baseY + 2.8, spec.baseZ),
    new THREE.Vector3(spec.baseX - 1.4, spec.baseY + 6.4, spec.baseZ),
    new THREE.Vector3(spec.baseX - 4.4, spec.tipY, spec.baseZ),
    new THREE.Vector3(spec.tipX, spec.tipY, spec.tipZ),
  ];
  const curve = new THREE.CatmullRomCurve3(pts);
  const armGeo = new THREE.TubeGeometry(curve, 18, 0.42, 6, false);
  const armMesh = new THREE.Mesh(armGeo, woodMat);
  armMesh.castShadow = true;
  armMesh.receiveShadow = true;
  g.add(armMesh);

  // Iron binding straps along the boom
  [0.25, 0.55, 0.82].forEach((t) => {
    const p = curve.getPointAt(t);
    const strap = new THREE.Mesh(new THREE.SphereGeometry(0.49, 8, 6), trimMat);
    strap.position.copy(p);
    strap.scale.set(1, 0.55, 1);
    g.add(strap);
  });

  return g;
}

export function CastleCrushersStage({
  level,
  castleInstanceKey,
  pendingShot,
  undoCounter,
  effectsOn,
  interactive,
  onManualDart,
  onShotComplete,
  onLiveScoreChange,
  onBusyChange,
}: CastleCrushersStageProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const popupLayerRef = useRef<HTMLDivElement | null>(null);
  const [webglError, setWebglError] = useState(false);
  const [hoverSeg, setHoverSeg] = useState<string | null>(null);

  const propsRef = useRef({
    effectsOn,
    interactive,
    onManualDart,
    onShotComplete,
    onLiveScoreChange,
    onBusyChange,
  });

  useEffect(() => {
    propsRef.current = {
      effectsOn,
      interactive,
      onManualDart,
      onShotComplete,
      onLiveScoreChange,
      onBusyChange,
    };
  }, [effectsOn, interactive, onManualDart, onShotComplete, onLiveScoreChange, onBusyChange]);

  const apiRef = useRef<{
    rebuildCastle: (lvl: number) => void;
    fireShot: (shot: ActiveCastleShot) => void;
    undoSnapshot: () => void;
  } | null>(null);

  const lastInstanceKeyRef = useRef<number>(-1);
  const lastShotIdRef = useRef<number>(0);
  const lastUndoCounterRef = useRef<number>(undoCounter);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareWebGL();
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        powerPreference: 'high-performance',
      });
    } catch {
      const id = window.setTimeout(() => setWebglError(true), 0);
      return () => window.clearTimeout(id);
    }

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 0.94;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.setSize(container.clientWidth || window.innerWidth, container.clientHeight || window.innerHeight);

    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const onContextLost = (e: Event) => {
      e.preventDefault();
      setWebglError(true);
    };
    const onContextRestored = () => {
      setWebglError(false);
    };
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);
    renderer.domElement.addEventListener('webglcontextrestored', onContextRestored);

    const scene = new THREE.Scene();
    const skyTex = createSkyBackdropTexture();
    scene.background = skyTex;
    scene.fog = new THREE.FogExp2(0x586966, 0.015);

    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    pmrem.dispose();

    const width = container.clientWidth || window.innerWidth;
    const height = container.clientHeight || window.innerHeight;
    const camera = new THREE.PerspectiveCamera(37, width / height, 0.5, 90);
    // Framed closer & centered so castle fills the dartboard and top numbers clear VisitDartsBar
    const baseCamPos = new THREE.Vector3(0, 4.35, 17.6);
    camera.position.copy(baseCamPos);
    camera.lookAt(0, 4.05, 0);

    // Balanced warm/cool outdoor studio rig so stone blocks & red barrels pop cleanly on TVs
    const hemi = new THREE.HemisphereLight(0xe4eeec, 0x694c3c, 0.72);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xffe8c8, 1.28);
    keyLight.position.set(10, 15, 12);
    keyLight.castShadow = !isSoftwareGl;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.near = 2;
    keyLight.shadow.camera.far = 42;
    keyLight.shadow.camera.left = -10;
    keyLight.shadow.camera.right = 10;
    keyLight.shadow.camera.top = 12;
    keyLight.shadow.camera.bottom = -6;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.02;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0xb8dce2, 0.48);
    rimLight.position.set(-10, 9, -8);
    scene.add(rimLight);

    const maxAniso = renderer.capabilities.getMaxAnisotropy();
    const stoneTex = createStoneTexture('#c3b095', '#7c6650');
    const woodTex = createStoneTexture('#674835', '#422d20');

    // Translucent dartboard target ring + hover reticle + shot impact marker (all at z = 0)
    const boardOverlay = buildDartboardOverlay(maxAniso);
    scene.add(boardOverlay);

    const reticle = new THREE.Mesh(
      new THREE.RingGeometry(0.16, 0.27, 28),
      new THREE.MeshBasicMaterial({
        color: 0xfde047,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.92,
        depthTest: false,
      })
    );
    reticle.renderOrder = 20;
    reticle.visible = false;
    scene.add(reticle);

    // Impact ring pulse left briefly where the last dart struck so players can verify board accuracy
    const impactMarker = new THREE.Mesh(
      new THREE.RingGeometry(0.18, 0.34, 32),
      new THREE.MeshBasicMaterial({
        color: 0xff4d4d,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0,
        depthTest: false,
      })
    );
    impactMarker.renderOrder = 22;
    impactMarker.visible = false;
    scene.add(impactMarker);
    let impactMarkerAge = 99;
    const IMPACT_MARKER_LIFE = 1.45;

    // Invisible click plane aligned exactly with the dartboard overlay at z = 0
    const hitPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(CASTLE_BOARD_RADIUS * 2.15, CASTLE_BOARD_RADIUS * 2.15),
      new THREE.MeshBasicMaterial({ visible: false })
    );
    hitPlane.position.set(CASTLE_BOARD_CENTER_X, CASTLE_BOARD_CENTER_Y, 0.0);
    scene.add(hitPlane);

    // Castle & physics containers
    const castleGroup = new THREE.Group();
    scene.add(castleGroup);

    const effectsGroup = new THREE.Group();
    scene.add(effectsGroup);

    let world = new CANNON.World({
      gravity: new CANNON.Vec3(0, -19.5, 0),
    });
    world.allowSleep = true;
    (world.solver as CANNON.GSSolver).iterations = 10;

    const stonePhysMat = new CANNON.Material('stone');
    const groundPhysMat = new CANNON.Material('ground');
    world.addContactMaterial(
      new CANNON.ContactMaterial(stonePhysMat, stonePhysMat, {
        friction: 0.62,
        restitution: 0.14,
      })
    );
    world.addContactMaterial(
      new CANNON.ContactMaterial(stonePhysMat, groundPhysMat, {
        friction: 0.72,
        restitution: 0.08,
      })
    );

    let pieces: PieceRuntime[] = [];
    let explosions: ExplosionEffect[] = [];
    let debris: DebrisParticle[] = [];
    let flashLight: THREE.PointLight | null = null;
    let flashTimer = 0;
    let shakeIntensity = 0;
    let undoStack: SnapshotEntry[] = [];

    // Pooled DOM floating score popups (zero WebGL blur, zero React re-renders during collapse)
    const popupPool: FloatingPopup[] = [];
    const popupLayer = popupLayerRef.current;
    if (popupLayer) {
      popupLayer.innerHTML = '';
      for (let i = 0; i < POPUP_POOL_SIZE; i++) {
        const el = document.createElement('div');
        el.style.position = 'absolute';
        el.style.left = '0';
        el.style.top = '0';
        el.style.pointerEvents = 'none';
        el.style.opacity = '0';
        el.style.willChange = 'transform, opacity';
        el.style.fontWeight = '900';
        el.style.textShadow = '0 2px 6px rgba(0,0,0,0.9), 0 0 12px rgba(0,0,0,0.55)';
        el.style.whiteSpace = 'nowrap';
        el.style.fontVariantNumeric = 'tabular-nums';
        popupLayer.appendChild(el);
        popupPool.push({
          el,
          worldPos: new THREE.Vector3(),
          age: 0,
          maxAge: 1.0,
          active: false,
        });
      }
    }

    function clearPopups() {
      popupPool.forEach((p) => {
        p.active = false;
        p.el.style.opacity = '0';
      });
    }

    function spawnFloatingScore(
      worldPos: THREE.Vector3,
      label: string,
      tone: 'stone' | 'tower' | 'barrel' | 'chain'
    ) {
      let slot = popupPool.find((p) => !p.active);
      if (!slot) {
        // Reuse oldest active slot so big barrel chains always show fresh numbers
        slot = popupPool.reduce((oldest, curr) => (curr.age > oldest.age ? curr : oldest), popupPool[0]);
      }
      if (!slot) return;
      slot.active = true;
      slot.age = 0;
      slot.maxAge = tone === 'barrel' || tone === 'chain' ? 1.35 : 0.95;
      slot.worldPos.copy(worldPos);
      slot.el.textContent = label;
      slot.el.className = 'font-arcade tracking-wide leading-none';
      if (tone === 'barrel') {
        slot.el.style.fontSize = '2.1rem';
        slot.el.style.color = '#ffdf5c';
        slot.el.style.zIndex = '18';
      } else if (tone === 'chain') {
        slot.el.style.fontSize = '2.35rem';
        slot.el.style.color = '#ff7b3b';
        slot.el.style.zIndex = '19';
      } else if (tone === 'tower') {
        slot.el.style.fontSize = '1.55rem';
        slot.el.style.color = '#ffe599';
        slot.el.style.zIndex = '15';
      } else {
        slot.el.style.fontSize = '1.3rem';
        slot.el.style.color = '#ffffff';
        slot.el.style.zIndex = '12';
      }
      slot.el.style.opacity = '1';
    }

    // Active projectile & detonation tracking
    let activeShot: {
      id: number;
      rawSegment: string;
      isMiss: boolean;
      cannonMesh: THREE.Mesh;
      cannonBody: CANNON.Body;
      targetPos: THREE.Vector3;
      hasImpacted: boolean;
      launchTime: number;
      impactTime: number;
      wallStartMs: number;
      preShotPos: Map<string, THREE.Vector3>;
      preShotQuat: Map<string, THREE.Quaternion>;
      preShotDetonated: Set<string>;
      preShotScored: Set<string>;
      barrelsThisShot: number;
      chainCount: number;
      liveScore: number;
      liveBlocks: number;
      pendingBarrels: Array<{ barrel: PieceRuntime; triggerAt: number; chainIdx: number }>;
    } | null = null;

    let simTime = 0;
    let lastBarrelSoundAt = 0;
    let lastStoneSoundAt = 0;

    function clearGroup(group: THREE.Group) {
      while (group.children.length > 0) {
        const child = group.children[0];
        group.remove(child);
        child.traverse((node) => {
          if ((node as THREE.Mesh).isMesh) {
            const m = node as THREE.Mesh;
            m.geometry?.dispose();
            const mats = Array.isArray(m.material) ? m.material : [m.material];
            mats.forEach((mat) => {
              if (mat) mat.dispose();
            });
          }
        });
      }
    }

    function captureSnapshot(): SnapshotEntry {
      return {
        pieces: pieces.map((p) => ({
          id: p.spec.id,
          px: p.body.position.x,
          py: p.body.position.y,
          pz: p.body.position.z,
          qx: p.body.quaternion.x,
          qy: p.body.quaternion.y,
          qz: p.body.quaternion.z,
          qw: p.body.quaternion.w,
          scored: p.scored,
          detonated: p.detonated,
          ropeAlive: Boolean(p.ropeConstraints && p.ropeConstraints.length > 0),
        })),
      };
    }

    function spawnExplosionVisual(pos: THREE.Vector3, radiusScale = 1) {
      const grp = new THREE.Group();
      grp.position.copy(pos);

      const core = new THREE.Mesh(
        new THREE.IcosahedronGeometry(0.65 * radiusScale, 1),
        new THREE.MeshBasicMaterial({ color: 0xfff8dc, transparent: true, opacity: 1 })
      );
      const outer = new THREE.Mesh(
        new THREE.IcosahedronGeometry(1.15 * radiusScale, 1),
        new THREE.MeshBasicMaterial({ color: 0xff8c1a, transparent: true, opacity: 0.9 })
      );
      grp.add(outer);
      grp.add(core);
      effectsGroup.add(grp);
      explosions.push({ group: grp, core, outer, age: 0, duration: 0.48 });

      // Brief warm point flash
      if (!flashLight) {
        flashLight = new THREE.PointLight(0xffb347, 14, 16, 1.5);
        scene.add(flashLight);
      }
      flashLight.position.copy(pos);
      flashLight.intensity = 16;
      flashTimer = 0.24;

      // Low-poly stone/ember debris shards
      const count = isSoftwareGl ? 10 : 18;
      for (let i = 0; i < count; i++) {
        const isEmber = i % 3 === 0;
        const size = isEmber ? 0.14 : 0.18 + Math.random() * 0.22;
        const shard = new THREE.Mesh(
          new THREE.DodecahedronGeometry(size, 0),
          new THREE.MeshStandardMaterial({
            color: isEmber ? 0xffaa22 : STONE_TINTS[i % STONE_TINTS.length],
            emissive: isEmber ? 0xff6600 : 0x000000,
            emissiveIntensity: isEmber ? 1.4 : 0,
            roughness: 0.85,
          })
        );
        shard.position.copy(pos);
        const angle = Math.random() * Math.PI * 2;
        const spd = 4 + Math.random() * 9.5;
        effectsGroup.add(shard);
        debris.push({
          mesh: shard,
          vel: new THREE.Vector3(Math.cos(angle) * spd, 4.5 + Math.random() * 8.5, Math.sin(angle) * spd * 0.7),
          rotVel: new THREE.Vector3(Math.random() * 10, Math.random() * 10, Math.random() * 10),
          age: 0,
          maxAge: 0.85 + Math.random() * 0.75,
        });
      }
    }

    function detachRopes(piece: PieceRuntime) {
      if (piece.ropeConstraints && piece.ropeConstraints.length > 0) {
        piece.ropeConstraints.forEach((c) => world.removeConstraint(c));
        piece.ropeConstraints = [];
        if (propsRef.current.effectsOn) CastleCrushersAudio.playRopeSnap();
      }
      if (piece.ropes && piece.ropes.length > 0) {
        piece.ropes.forEach((r) => {
          r.visible = false;
        });
      }
    }

    function detonateBarrel(barrel: PieceRuntime, chainIdx: number) {
      if (barrel.detonated) return;
      barrel.detonated = true;
      const wasAlreadyScored = barrel.scored || (activeShot?.preShotScored.has(barrel.spec.id) ?? false);
      barrel.scored = true;
      barrel.mesh.visible = false;

      const blastPos = _v3A.set(barrel.body.position.x, barrel.body.position.y, barrel.body.position.z).clone();
      barrel.body.collisionResponse = false;
      barrel.body.position.set(0, -40, 0);
      barrel.body.velocity.set(0, 0, 0);
      barrel.body.sleep();

      spawnExplosionVisual(blastPos, 1.0 + Math.min(chainIdx * 0.14, 0.45));
      shakeIntensity = Math.min(0.62, shakeIntensity + 0.34);

      if (propsRef.current.effectsOn && simTime - lastBarrelSoundAt > 0.04) {
        CastleCrushersAudio.playBarrelExplosion(chainIdx);
        lastBarrelSoundAt = simTime;
      }

      if (activeShot) {
        activeShot.barrelsThisShot += 1;
        activeShot.chainCount = Math.max(activeShot.chainCount, chainIdx + 1);
        if (!wasAlreadyScored) {
          activeShot.liveScore += BARREL_POINTS;
          activeShot.liveBlocks += 1;
          spawnFloatingScore(
            blastPos.clone().add(new THREE.Vector3(0, 0.55, 0)),
            `+${BARREL_POINTS} BOOM!`,
            'barrel'
          );
        }
        if (activeShot.barrelsThisShot >= 2) {
          activeShot.liveScore += 25;
          spawnFloatingScore(
            blastPos.clone().add(new THREE.Vector3(0, 1.15, 0)),
            `+25 CHAIN ×${activeShot.barrelsThisShot}`,
            'chain'
          );
        }
        propsRef.current.onLiveScoreChange?.(activeShot.liveScore, activeShot.liveBlocks);
      }

      // Apply radial blast impulse to every nearby piece & queue neighboring barrels
      const blastRadius = 4.25;
      pieces.forEach((p) => {
        if (p === barrel || p.detonated) return;
        const dx = p.body.position.x - blastPos.x;
        const dy = p.body.position.y - blastPos.y;
        const dz = p.body.position.z - blastPos.z;
        const dist = Math.hypot(dx, dy, dz);
        if (dist <= blastRadius) {
          p.body.wakeUp();
          if (p.ropeConstraints && p.ropeConstraints.length > 0) {
            detachRopes(p);
          }
          const falloff = Math.max(0.2, 1 - dist / blastRadius);
          const safeDist = Math.max(0.25, dist);
          const impMag = 24 * falloff;
          p.body.applyImpulse(
            new CANNON.Vec3(
              (dx / safeDist) * impMag,
              ((dy / safeDist) * 0.7 + 0.55) * impMag,
              (dz / safeDist) * impMag * 0.65
            )
          );
          if (p.spec.kind === 'BARREL' && activeShot) {
            const alreadyQueued = activeShot.pendingBarrels.some((q) => q.barrel === p);
            if (!alreadyQueued) {
              activeShot.pendingBarrels.push({
                barrel: p,
                triggerAt: simTime + 0.11 + Math.random() * 0.05,
                chainIdx: chainIdx + 1,
              });
            }
          }
        }
      });
    }

    function clearActiveProjectile() {
      if (!activeShot) return;
      effectsGroup.remove(activeShot.cannonMesh);
      activeShot.cannonMesh.geometry.dispose();
      (activeShot.cannonMesh.material as THREE.Material).dispose();
      world.removeBody(activeShot.cannonBody);
      activeShot = null;
    }

    function rebuildCastle(lvl: number) {
      clearActiveProjectile();
      clearPopups();
      propsRef.current.onLiveScoreChange?.(0, 0);
      impactMarker.visible = false;
      clearGroup(castleGroup);
      clearGroup(effectsGroup);
      explosions = [];
      debris = [];
      pieces = [];
      undoStack = [];
      shakeIntensity = 0;

      // Reset physics world cleanly
      world = new CANNON.World({
        gravity: new CANNON.Vec3(0, -19.5, 0),
      });
      world.allowSleep = true;
      (world.solver as CANNON.GSSolver).iterations = 10;
      world.addContactMaterial(
        new CANNON.ContactMaterial(stonePhysMat, stonePhysMat, { friction: 0.62, restitution: 0.14 })
      );
      world.addContactMaterial(
        new CANNON.ContactMaterial(stonePhysMat, groundPhysMat, { friction: 0.72, restitution: 0.08 })
      );

      // Catch floor deep beneath cliffs
      const floorBody = new CANNON.Body({
        type: CANNON.Body.STATIC,
        shape: new CANNON.Plane(),
        material: groundPhysMat,
      });
      floorBody.position.set(0, -2.5, 0);
      floorBody.quaternion.setFromEuler(-Math.PI / 2, 0, 0);
      world.addBody(floorBody);

      const bp = getCastleBlueprint(lvl);

      // Build stepped warm terracotta cliffside terraces
      bp.terraces.forEach((t) => {
        const tMat = new THREE.MeshStandardMaterial({
          color: t.tint,
          roughness: 0.94,
          metalness: 0.02,
          flatShading: true,
        });
        const tMesh = new THREE.Mesh(new THREE.BoxGeometry(t.w, t.h, t.d), tMat);
        tMesh.position.set(t.x, t.y, t.z);
        tMesh.receiveShadow = true;
        tMesh.castShadow = true;
        castleGroup.add(tMesh);

        // Soft top-cap lip slightly brighter for crisp tier contrast
        const lip = new THREE.Mesh(
          new THREE.BoxGeometry(t.w + 0.08, 0.14, t.d + 0.08),
          new THREE.MeshStandardMaterial({ color: 0xa07e6b, roughness: 0.92, metalness: 0.02 })
        );
        lip.position.set(t.x, t.y + t.h / 2 - 0.06, t.z);
        lip.receiveShadow = true;
        castleGroup.add(lip);

        const tBody = new CANNON.Body({
          type: CANNON.Body.STATIC,
          shape: new CANNON.Box(new CANNON.Vec3(t.w / 2, t.h / 2, t.d / 2)),
          position: new CANNON.Vec3(t.x, t.y, t.z),
          material: groundPhysMat,
        });
        world.addBody(tBody);
      });

      // Overhanging crane arm (Level 4)
      if (bp.craneArm) {
        const craneMesh = buildCraneArmMesh(bp.craneArm);
        castleGroup.add(craneMesh);
      }

      // Build all destructible castle pieces
      bp.pieces.forEach((spec) => {
        const mesh = buildPieceMesh(spec, stoneTex, woodTex);
        mesh.position.set(spec.x, spec.y, spec.z);
        castleGroup.add(mesh);

        const isCylinder = spec.kind === 'TOWER_DRUM' || spec.kind === 'BARREL';
        const shape = isCylinder
          ? new CANNON.Cylinder(spec.w / 2, spec.w / 2, spec.h, 10)
          : new CANNON.Box(new CANNON.Vec3(spec.w / 2, spec.h / 2, spec.d / 2));

        const body = new CANNON.Body({
          mass: spec.mass,
          shape,
          position: new CANNON.Vec3(spec.x, spec.y, spec.z),
          material: stonePhysMat,
          linearDamping: 0.12,
          angularDamping: 0.18,
          sleepSpeedLimit: 0.25,
          sleepTimeLimit: 0.3,
        });
        body.sleep();
        world.addBody(body);

        const rt: PieceRuntime = {
          spec,
          mesh,
          body,
          restPos: new THREE.Vector3(spec.x, spec.y, spec.z),
          restQuat: new THREE.Quaternion(),
          scored: false,
          detonated: false,
        };

        // Suspended timber beam constraints & visual ropes from overhead crane arm
        if (spec.ropeAnchor) {
          const anchor = new CANNON.Body({ type: CANNON.Body.STATIC, mass: 0 });
          anchor.position.set(spec.ropeAnchor.x, spec.ropeAnchor.y, spec.ropeAnchor.z);
          world.addBody(anchor);

          const distLen = Math.hypot(
            spec.ropeAnchor.x - spec.x,
            spec.ropeAnchor.y - spec.y,
            spec.ropeAnchor.z - spec.z
          );
          const cLeft = new CANNON.DistanceConstraint(body, anchor, distLen);
          world.addConstraint(cLeft);
          rt.ropeConstraints = [cLeft];

          const ropeMat = new THREE.MeshStandardMaterial({ color: 0xb78446, roughness: 0.9, metalness: 0.05 });
          const ropeMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, distLen, 6), ropeMat);
          castleGroup.add(ropeMesh);
          rt.ropes = [ropeMesh];
        }

        // Collisions wake stone crunch sound & trigger barrel explosions on direct hard hits
        body.addEventListener('collide', (ev: { body: CANNON.Body; contact: CANNON.ContactEquation }) => {
          const impact = Math.abs(ev.contact.getImpactVelocityAlongNormal());
          if (impact > 4.2 && propsRef.current.effectsOn && simTime - lastStoneSoundAt > 0.07) {
            CastleCrushersAudio.playStoneHit(Math.min(1, impact / 18));
            lastStoneSoundAt = simTime;
          }
          if (rt.spec.kind === 'BARREL' && !rt.detonated && activeShot) {
            const isCannon = ev.body === activeShot.cannonBody;
            if (isCannon || impact > 6.4) {
              const queued = activeShot.pendingBarrels.some((q) => q.barrel === rt);
              if (!queued) {
                activeShot.pendingBarrels.push({
                  barrel: rt,
                  triggerAt: simTime + (isCannon ? 0.02 : 0.08),
                  chainIdx: 0,
                });
              }
            }
          }
          if (rt.ropeConstraints && rt.ropeConstraints.length > 0 && activeShot && ev.body === activeShot.cannonBody) {
            detachRopes(rt);
          }
        });

        pieces.push(rt);
      });

      propsRef.current.onBusyChange?.(false);
    }

    function undoSnapshot() {
      clearActiveProjectile();
      const snap = undoStack.pop();
      if (!snap) return;
      const byId = new Map(snap.pieces.map((p) => [p.id, p]));
      pieces.forEach((p) => {
        const s = byId.get(p.spec.id);
        if (!s) return;
        p.body.collisionResponse = !s.detonated;
        p.body.position.set(s.px, s.py, s.pz);
        p.body.quaternion.set(s.qx, s.qy, s.qz, s.qw);
        p.body.velocity.set(0, 0, 0);
        p.body.angularVelocity.set(0, 0, 0);
        p.body.sleep();
        p.mesh.position.set(s.px, s.py, s.pz);
        p.mesh.quaternion.set(s.qx, s.qy, s.qz, s.qw);
        p.mesh.visible = !s.detonated;
        p.scored = s.scored;
        p.detonated = s.detonated;
        if (p.ropes) {
          p.ropes.forEach((r) => {
            r.visible = s.ropeAlive;
          });
        }
      });
      clearPopups();
      propsRef.current.onLiveScoreChange?.(0, 0);
      propsRef.current.onBusyChange?.(false);
    }

    function fireShot(shot: ActiveCastleShot) {
      if (activeShot) {
        if (performance.now() - activeShot.wallStartMs > 4500) {
          finalizeActiveShot();
        } else {
          return;
        }
      }
      undoStack.push(captureSnapshot());
      if (undoStack.length > 10) undoStack.shift();

      propsRef.current.onBusyChange?.(true);
      try {
        const target = mapDartToCastleTarget(shot.segment, shot.coords);

      if (target.isMiss) {
        if (propsRef.current.effectsOn) CastleCrushersAudio.playMiss();
        window.setTimeout(() => {
          propsRef.current.onBusyChange?.(false);
          propsRef.current.onShotComplete({
            shotId: shot.id,
            rawSegment: 'MISS',
            shotScore: 0,
            chainCount: 0,
            barrelsBlown: 0,
            blocksAffected: 0,
            destroyedPct: computeDestroyedPct(),
          });
        }, 420);
        return;
      }

      if (propsRef.current.effectsOn) CastleCrushersAudio.playCannon();

      const preShotPos = new Map<string, THREE.Vector3>();
      const preShotQuat = new Map<string, THREE.Quaternion>();
      const preShotDetonated = new Set<string>();
      const preShotScored = new Set<string>();
      pieces.forEach((p) => {
        preShotPos.set(p.spec.id, new THREE.Vector3(p.body.position.x, p.body.position.y, p.body.position.z));
        preShotQuat.set(p.spec.id, new THREE.Quaternion(p.body.quaternion.x, p.body.quaternion.y, p.body.quaternion.z, p.body.quaternion.w));
        if (p.detonated) preShotDetonated.add(p.spec.id);
        if (p.scored) preShotScored.add(p.spec.id);
      });

      // Cast exact sightline ray from camera through the drawn dartboard dot (zero parallax!)
      _v3A.set(target.x, target.y, 0.0);
      const aimWorld = _v3A.clone();
      _v3Proj.copy(aimWorld).project(camera);
      const aimRay = new THREE.Raycaster();
      aimRay.setFromCamera(new THREE.Vector2(_v3Proj.x, _v3Proj.y), camera);
      const castleHits = aimRay.intersectObjects(castleGroup.children, true);
      const targetPos =
        castleHits.length > 0 ? castleHits[0].point.clone() : aimWorld.clone();

      // Show crisp impact ring exactly where the dart landed on the dartboard overlay
      impactMarker.position.set(target.x, target.y, 0.02);
      impactMarker.scale.setScalar(1);
      impactMarker.visible = true;
      (impactMarker.material as THREE.MeshBasicMaterial).opacity = 0.95;
      impactMarkerAge = 0;

      const cannonGeo = new THREE.SphereGeometry(0.32, 14, 10);
      const cannonMat = new THREE.MeshStandardMaterial({
        color: 0x26292e,
        roughness: 0.25,
        metalness: 0.88,
      });
      const cannonMesh = new THREE.Mesh(cannonGeo, cannonMat);
      cannonMesh.castShadow = true;

      // Launch straight from the camera's sightline so the cannonball flies right along the reticle
      const startX = targetPos.x * 0.12;
      const startY = baseCamPos.y - 0.65;
      const startZ = 14.0;
      cannonMesh.position.set(startX, startY, startZ);
      effectsGroup.add(cannonMesh);

      const flightTime = 0.24;
      const vx = (targetPos.x - startX) / flightTime;
      const vy = (targetPos.y - startY + 0.5 * 19.5 * flightTime * flightTime) / flightTime;
      const vz = (targetPos.z - startZ) / flightTime;

      const cannonBody = new CANNON.Body({
        mass: 10.5,
        shape: new CANNON.Sphere(0.32),
        position: new CANNON.Vec3(startX, startY, startZ),
        velocity: new CANNON.Vec3(vx, vy, vz),
        material: stonePhysMat,
      });
      world.addBody(cannonBody);

      propsRef.current.onLiveScoreChange?.(0, 0);

        activeShot = {
          id: shot.id,
          rawSegment: target.raw,
          isMiss: false,
          cannonMesh,
          cannonBody,
          targetPos,
          hasImpacted: false,
          launchTime: simTime,
          impactTime: 0,
          wallStartMs: performance.now(),
          preShotPos,
          preShotQuat,
          preShotDetonated,
          preShotScored,
          barrelsThisShot: 0,
          chainCount: 0,
          liveScore: 0,
          liveBlocks: 0,
          pendingBarrels: [],
        };
      } catch (err) {
        console.error('Castle Crushers fireShot failed:', err);
        clearActiveProjectile();
        propsRef.current.onLiveScoreChange?.(0, 0);
        propsRef.current.onBusyChange?.(false);
        propsRef.current.onShotComplete({
          shotId: shot.id,
          rawSegment: shot.segment || 'MISS',
          shotScore: 0,
          chainCount: 0,
          barrelsBlown: 0,
          blocksAffected: 0,
          destroyedPct: computeDestroyedPct(),
        });
      }
    }

    function computeDestroyedPct(): number {
      if (pieces.length === 0) return 0;
      let gone = 0;
      pieces.forEach((p) => {
        if (p.detonated || p.scored) {
          gone += 1;
          return;
        }
        const dist = _v3A
          .set(p.body.position.x, p.body.position.y, p.body.position.z)
          .distanceTo(p.restPos);
        if (dist > 0.45 || p.body.position.y < -0.5) gone += 1;
      });
      return Math.min(1, gone / pieces.length);
    }

    function finalizeActiveShot() {
      const shot = activeShot;
      if (!shot) return;

      // Catch any piece that finished toppling right on the final tick
      let addedAny = false;
      pieces.forEach((p) => {
        if (p.scored || p.detonated || shot.preShotScored.has(p.spec.id)) return;
        const currPos = _v3A.set(p.body.position.x, p.body.position.y, p.body.position.z);
        const moved = currPos.distanceTo(p.restPos);
        _qA.set(p.body.quaternion.x, p.body.quaternion.y, p.body.quaternion.z, p.body.quaternion.w);
        const tilt = _qA.angleTo(p.restQuat);
        if (moved > 0.36 || tilt > 0.36 || currPos.y < -0.5) {
          p.scored = true;
          shot.liveScore += p.spec.points;
          shot.liveBlocks += 1;
          addedAny = true;
          spawnFloatingScore(
            currPos.clone().add(new THREE.Vector3(0, 0.35, 0)),
            `+${p.spec.points}`,
            p.spec.points >= 18 ? 'tower' : 'stone'
          );
        }
      });
      if (addedAny) {
        propsRef.current.onLiveScoreChange?.(shot.liveScore, shot.liveBlocks);
      }

      const result: CastleShotResult = {
        shotId: shot.id,
        rawSegment: shot.rawSegment,
        shotScore: shot.liveScore,
        chainCount: shot.chainCount,
        barrelsBlown: shot.barrelsThisShot,
        blocksAffected: shot.liveBlocks,
        destroyedPct: computeDestroyedPct(),
      };

      clearActiveProjectile();
      propsRef.current.onLiveScoreChange?.(0, 0);
      propsRef.current.onBusyChange?.(false);
      propsRef.current.onShotComplete(result);
    }

    // Pointer hover/click aiming right on the 3D dartboard overlay
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();

    const getBoardHit = (clientX: number, clientY: number): { nx: number; ny: number; segment: string; wx: number; wy: number } | null => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObject(hitPlane);
      if (hits.length === 0) return null;
      const pt = hits[0].point;
      const nx = (pt.x - CASTLE_BOARD_CENTER_X) / CASTLE_BOARD_RADIUS;
      const ny = (pt.y - CASTLE_BOARD_CENTER_Y) / CASTLE_BOARD_RADIUS;
      const seg = boardLocalToSegment(nx, ny);
      return { nx, ny, segment: seg, wx: pt.x, wy: pt.y };
    };

    const handlePointerMove = (e: PointerEvent) => {
      if (!propsRef.current.interactive || activeShot) {
        reticle.visible = false;
        setHoverSeg(null);
        return;
      }
      const hit = getBoardHit(e.clientX, e.clientY);
      if (!hit || hit.segment === 'MISS') {
        reticle.visible = false;
        setHoverSeg(null);
        return;
      }
      reticle.position.set(hit.wx, hit.wy, 0.04);
      reticle.visible = true;
      setHoverSeg(hit.segment);
    };

    const handlePointerLeave = () => {
      reticle.visible = false;
      setHoverSeg(null);
    };

    const handleClick = (e: MouseEvent) => {
      if (!propsRef.current.interactive || activeShot) return;
      const hit = getBoardHit(e.clientX, e.clientY);
      if (!hit || hit.segment === 'MISS') return;
      reticle.visible = false;
      propsRef.current.onManualDart(hit.segment, { x: hit.nx, y: hit.ny });
    };

    renderer.domElement.addEventListener('pointermove', handlePointerMove);
    renderer.domElement.addEventListener('pointerleave', handlePointerLeave);
    renderer.domElement.addEventListener('click', handleClick);

    const handleResize = () => {
      const w = container.clientWidth || window.innerWidth;
      const h = container.clientHeight || window.innerHeight;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    window.addEventListener('resize', handleResize);

    // Expose safe controls to React effects
    apiRef.current = { rebuildCastle, fireShot, undoSnapshot };
    rebuildCastle(level);
    lastInstanceKeyRef.current = castleInstanceKey;

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    // Main animation loop (software-WebGL paced safely via afterDraw)
    let frameId = 0;
    let lastNow = performance.now();

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      if (!gl || !gl.fenceSync) {
        frameId = window.setTimeout(cb, 80);
        return;
      }
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    function stepSimulation(dt: number) {
      simTime += dt;
      world.step(1 / 60, dt, 3);

      // Sync physics bodies -> Three.js meshes & live crane rope cylinders
      pieces.forEach((p) => {
        if (!p.detonated) {
          p.mesh.position.set(p.body.position.x, p.body.position.y, p.body.position.z);
          p.mesh.quaternion.set(p.body.quaternion.x, p.body.quaternion.y, p.body.quaternion.z, p.body.quaternion.w);
        }
        if (p.ropes && p.spec.ropeAnchor && p.ropeConstraints && p.ropeConstraints.length > 0) {
          const rope = p.ropes[0];
          _v3A.set(p.spec.ropeAnchor.x, p.spec.ropeAnchor.y, p.spec.ropeAnchor.z);
          _v3B.set(p.body.position.x, p.body.position.y, p.body.position.z);
          rope.position.copy(_v3A).add(_v3B).multiplyScalar(0.5);
          const dir = _v3B.clone().sub(_v3A);
          const len = dir.length();
          rope.scale.set(1, Math.max(0.05, len / Math.max(0.05, _v3A.distanceTo(p.restPos))), 1);
          if (len > 0.01) {
            rope.quaternion.setFromUnitVectors(_up, dir.normalize());
          }
        }
      });

      // Active cannonball & barrel chain reaction queue
      if (activeShot) {
        activeShot.cannonMesh.position.set(
          activeShot.cannonBody.position.x,
          activeShot.cannonBody.position.y,
          activeShot.cannonBody.position.z
        );

        const elapsed = simTime - activeShot.launchTime;
        const distToTarget = Math.hypot(
          activeShot.cannonBody.position.x - activeShot.targetPos.x,
          activeShot.cannonBody.position.y - activeShot.targetPos.y,
          activeShot.cannonBody.position.z - activeShot.targetPos.z
        );

        // Trigger impact right at the exact raycasted hit point on the castle!
        if (
          !activeShot.hasImpacted &&
          (distToTarget <= 0.62 || activeShot.cannonBody.position.z <= activeShot.targetPos.z + 0.15 || elapsed > 0.3)
        ) {
          activeShot.hasImpacted = true;
          activeShot.impactTime = simTime;
          shakeIntensity = Math.min(0.42, shakeIntensity + 0.14);

          const cx = activeShot.targetPos.x;
          const cy = activeShot.targetPos.y;
          const cz = activeShot.targetPos.z;

          // Precision direct impact radius + generous barrel feel
          pieces.forEach((p) => {
            if (p.detonated) return;
            const dxy = Math.hypot(p.body.position.x - cx, p.body.position.y - cy);
            const d3 = Math.hypot(p.body.position.x - cx, p.body.position.y - cy, p.body.position.z - cz);
            if (d3 < 1.85 || dxy < 1.15) {
              p.body.wakeUp();
              if (p.ropeConstraints && p.ropeConstraints.length > 0 && dxy < 1.35) {
                detachRopes(p);
              }
              if (p.spec.kind === 'BARREL' && (d3 < 1.18 || dxy < 0.92)) {
                const queued = activeShot!.pendingBarrels.some((q) => q.barrel === p);
                if (!queued) {
                  activeShot!.pendingBarrels.push({ barrel: p, triggerAt: simTime + 0.02, chainIdx: 0 });
                }
              }
            }
            if (d3 < 1.45 && p.spec.kind !== 'BARREL') {
              const force = Math.max(0.4, 1 - d3 / 1.45);
              p.body.applyImpulse(
                new CANNON.Vec3((p.body.position.x - cx) * 4.5 * force, 2.2 * force, -6.5 * force)
              );
            }
          });
        }

        // Fire queued chain-reaction barrel explosions on schedule
        if (activeShot.pendingBarrels.length > 0) {
          const ready = activeShot.pendingBarrels.filter((q) => simTime >= q.triggerAt);
          if (ready.length > 0) {
            activeShot.pendingBarrels = activeShot.pendingBarrels.filter((q) => simTime < q.triggerAt);
            ready.forEach((q) => detonateBarrel(q.barrel, q.chainIdx));
          }
        }

        // Score every piece LIVE the exact instant it tumbles or falls so numbers erupt from the rubble!
        if (activeShot.hasImpacted) {
          let newlyScored = false;
          pieces.forEach((p) => {
            if (p.scored || p.detonated || activeShot!.preShotScored.has(p.spec.id)) return;
            const currPos = _v3A.set(p.body.position.x, p.body.position.y, p.body.position.z);
            const moved = currPos.distanceTo(p.restPos);
            _qA.set(p.body.quaternion.x, p.body.quaternion.y, p.body.quaternion.z, p.body.quaternion.w);
            const tilt = _qA.angleTo(p.restQuat);
            if (moved > 0.36 || tilt > 0.36 || currPos.y < -0.5) {
              p.scored = true;
              activeShot!.liveScore += p.spec.points;
              activeShot!.liveBlocks += 1;
              newlyScored = true;
              spawnFloatingScore(
                currPos.clone().add(new THREE.Vector3(0, 0.35, 0)),
                `+${p.spec.points}`,
                p.spec.points >= 18 ? 'tower' : 'stone'
              );
            }
          });
          if (newlyScored) {
            propsRef.current.onLiveScoreChange?.(activeShot.liveScore, activeShot.liveBlocks);
          }
        }

        // Check settle completion (max 2.9s after launch so play stays snappy!)
        if (activeShot.hasImpacted && activeShot.pendingBarrels.length === 0) {
          const afterImpact = simTime - activeShot.impactTime;
          let maxSpeed = 0;
          pieces.forEach((p) => {
            if (!p.detonated) {
              maxSpeed = Math.max(maxSpeed, p.body.velocity.length());
            }
          });
          if (afterImpact > 2.5 || (afterImpact > 1.05 && maxSpeed < 0.7)) {
            finalizeActiveShot();
          }
        }
        // Hard wall-clock safety net so backgrounded tabs or stalled frames never freeze input
        if (activeShot && performance.now() - activeShot.wallStartMs > 4800) {
          finalizeActiveShot();
        }
      }

      // Fade impact marker pulse cleanly
      if (impactMarker.visible) {
        impactMarkerAge += dt;
        const p = impactMarkerAge / IMPACT_MARKER_LIFE;
        if (p >= 1) {
          impactMarker.visible = false;
        } else {
          impactMarker.scale.setScalar(1 + p * 0.45);
          (impactMarker.material as THREE.MeshBasicMaterial).opacity = (1 - p) * 0.92;
        }
      }

      // Animate projected floating score popups smoothly at 60fps
      if (popupPool.length > 0) {
        const cw = renderer.domElement.clientWidth || window.innerWidth;
        const ch = renderer.domElement.clientHeight || window.innerHeight;
        for (let i = 0; i < popupPool.length; i++) {
          const pop = popupPool[i];
          if (!pop.active) continue;
          pop.age += dt;
          const t = pop.age / pop.maxAge;
          if (t >= 1) {
            pop.active = false;
            pop.el.style.opacity = '0';
            continue;
          }
          _v3Proj.copy(pop.worldPos);
          _v3Proj.y += t * 1.65;
          _v3Proj.project(camera);
          const sx = (_v3Proj.x * 0.5 + 0.5) * cw;
          const sy = (-_v3Proj.y * 0.5 + 0.5) * ch;
          const popScale = t < 0.16 ? 0.6 + (t / 0.16) * 0.62 : 1.22 - Math.min(0.22, (t - 0.16) * 0.3);
          const fade = t < 0.68 ? 1 : Math.max(0, 1 - (t - 0.68) / 0.32);
          pop.el.style.transform = `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0) translate(-50%, -50%) scale(${popScale.toFixed(2)})`;
          pop.el.style.opacity = fade.toFixed(2);
        }
      }

      // Update fireball shockwaves
      for (let i = explosions.length - 1; i >= 0; i--) {
        const ex = explosions[i];
        ex.age += dt;
        const t = ex.age / ex.duration;
        if (t >= 1) {
          effectsGroup.remove(ex.group);
          ex.core.geometry.dispose();
          ex.outer.geometry.dispose();
          (ex.core.material as THREE.Material).dispose();
          (ex.outer.material as THREE.Material).dispose();
          explosions.splice(i, 1);
          continue;
        }
        const scale = 0.65 + t * 2.95;
        ex.outer.scale.setScalar(scale);
        ex.core.scale.setScalar(scale * 0.68);
        ex.outer.rotation.y += dt * 3;
        (ex.outer.material as THREE.MeshBasicMaterial).opacity = (1 - t) * 0.85;
        (ex.core.material as THREE.MeshBasicMaterial).opacity = Math.max(0, 1 - t * 1.4);
      }

      // Update flying stone/ember shards
      for (let i = debris.length - 1; i >= 0; i--) {
        const d = debris[i];
        d.age += dt;
        if (d.age >= d.maxAge) {
          effectsGroup.remove(d.mesh);
          d.mesh.geometry.dispose();
          (d.mesh.material as THREE.Material).dispose();
          debris.splice(i, 1);
          continue;
        }
        d.vel.y -= 19.5 * dt;
        d.mesh.position.addScaledVector(d.vel, dt);
        d.mesh.rotation.x += d.rotVel.x * dt;
        d.mesh.rotation.y += d.rotVel.y * dt;
        d.mesh.scale.setScalar(Math.max(0.05, 1 - d.age / d.maxAge));
      }

      // Damp flash light & micro camera shake
      if (flashLight && flashTimer > 0) {
        flashTimer -= dt;
        flashLight.intensity = Math.max(0, (flashTimer / 0.24) * 16);
      }
      if (shakeIntensity > 0.002) {
        camera.position.set(
          baseCamPos.x + (Math.random() - 0.5) * shakeIntensity,
          baseCamPos.y + (Math.random() - 0.5) * shakeIntensity * 0.8,
          baseCamPos.z
        );
        shakeIntensity = THREE.MathUtils.damp(shakeIntensity, 0, 8.5, dt);
      } else {
        camera.position.copy(baseCamPos);
      }
    }

    function tick() {
      const now = performance.now();
      const dt = Math.min(0.05, Math.max(0.001, (now - lastNow) / 1000));
      lastNow = now;

      stepSimulation(dt);
      renderer.render(scene, camera);

      if (isSoftwareGl) afterDraw(tick);
      else frameId = requestAnimationFrame(tick);
    }

    frameId = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      window.removeEventListener('resize', handleResize);
      renderer.domElement.removeEventListener('pointermove', handlePointerMove);
      renderer.domElement.removeEventListener('pointerleave', handlePointerLeave);
      renderer.domElement.removeEventListener('click', handleClick);
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', onContextRestored);
      clearActiveProjectile();
      clearGroup(castleGroup);
      clearGroup(effectsGroup);
      stoneTex.dispose();
      woodTex.dispose();
      skyTex.dispose();
      envTex.dispose();
      renderer.dispose();
      apiRef.current = null;
    };
    // Mount WebGL canvas once; subsequent updates drive apiRef without tearing down context
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Rebuild fresh castle copy whenever player/level resets
  useEffect(() => {
    if (castleInstanceKey !== lastInstanceKeyRef.current && apiRef.current) {
      lastInstanceKeyRef.current = castleInstanceKey;
      apiRef.current.rebuildCastle(level);
    }
  }, [castleInstanceKey, level]);

  // Launch cannonball on new dart throw
  useEffect(() => {
    if (pendingShot && pendingShot.id !== lastShotIdRef.current && apiRef.current) {
      lastShotIdRef.current = pendingShot.id;
      apiRef.current.fireShot(pendingShot);
    }
  }, [pendingShot]);

  // Restore exact pre-shot 3D rubble state on Undo
  useEffect(() => {
    if (undoCounter !== lastUndoCounterRef.current && apiRef.current) {
      lastUndoCounterRef.current = undoCounter;
      apiRef.current.undoSnapshot();
    }
  }, [undoCounter]);

  if (webglError) {
    return (
      <div className="flex h-full w-full items-center justify-center bg-[#5d6e6c] p-8 text-center text-white">
        <div className="max-w-md rounded-2xl border border-white/25 bg-black/75 p-6">
          <h2 className="font-arcade text-2xl font-black uppercase text-amber-300">3D View Unavailable</h2>
          <p className="mt-2 text-sm text-white/80">
            WebGL could not initialize on this device. Please enable hardware acceleration or use a WebGL-capable browser.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="relative h-full w-full overflow-hidden">
      <div
        ref={mountRef}
        className={`h-full w-full ${interactive ? 'cursor-crosshair' : 'cursor-default'}`}
      />
      {/* Projected live floating score popups (+10 / +18 / +45 BOOM / +25 CHAIN) */}
      <div ref={popupLayerRef} className="pointer-events-none absolute inset-0 overflow-hidden" />
      {hoverSeg && interactive && (
        <div className="pointer-events-none absolute right-5 bottom-24 z-10 rounded-lg border border-amber-200/40 bg-black/75 px-3 py-1 font-arcade text-lg font-black text-amber-200 tabular-nums">
          Aim: {hoverSeg}
        </div>
      )}
    </div>
  );
}
