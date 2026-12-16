import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { ChevronDown, ChevronUp, RotateCcw } from 'lucide-react';

interface ThreeStudyStageProps {
  mode: 'emblem' | 'podium';
  theme: 'dark' | 'light';
  winnerName?: string;
  heightClass?: string;
  compact?: boolean;
}

type CameraPreset = 'hero' | 'top' | 'side';
type FinishPreset = 'obsidian' | 'purple' | 'gold';

const _targetPos = new THREE.Vector3();
const _targetLook = new THREE.Vector3();
const _dummy = new THREE.Object3D();
const _color = new THREE.Color();

function detectSoftwareWebGL(): boolean {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

function createFlashcardFaceTexture(
  title: string,
  subtitle: string,
  accentHex: string,
  codeText: string,
  maxAnisotropy: number
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 640;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, 512, 640);
  grad.addColorStop(0, accentHex);
  grad.addColorStop(1, '#1E1B3A');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 640);

  // Subtle geometric grid
  ctx.strokeStyle = 'rgba(255,255,255,0.09)';
  ctx.lineWidth = 2;
  for (let x = 32; x < 512; x += 48) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, 640);
    ctx.stroke();
  }

  // Yellow top tag bar
  ctx.fillStyle = '#FACC15';
  ctx.fillRect(42, 46, 136, 18);

  // Typography
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '700 44px "Plus Jakarta Sans", sans-serif';
  ctx.fillText(title, 42, 146);

  ctx.fillStyle = 'rgba(255,255,255,0.82)';
  ctx.font = '500 28px "DM Sans", sans-serif';
  ctx.fillText(subtitle, 42, 198);

  // Code / Binary motif block
  ctx.fillStyle = 'rgba(14,14,19,0.45)';
  ctx.fillRect(42, 260, 428, 220);
  ctx.fillStyle = '#38BDF8';
  ctx.font = '600 32px "JetBrains Mono", monospace';
  ctx.fillText(codeText, 66, 352);
  ctx.fillStyle = '#FACC15';
  ctx.font = '600 26px "JetBrains Mono", monospace';
  ctx.fillText('FETCH -> DECODE -> EXEC', 66, 412);

  // Bottom corner seal
  ctx.beginPath();
  ctx.arc(412, 554, 40, 0, Math.PI * 2);
  ctx.fillStyle = '#FACC15';
  ctx.fill();
  ctx.fillStyle = '#14141F';
  ctx.font = '800 28px "Plus Jakarta Sans", sans-serif';
  ctx.fillText('103', 387, 565);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}

function createMicroBumpTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 600; i++) {
    const y = (i * 19) % 256;
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.08)';
    ctx.fillRect(0, y, 256, 1);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

function createContactShadowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(128, 128, 12, 128, 128, 120);
  grad.addColorStop(0, 'rgba(0,0,0,0.58)');
  grad.addColorStop(0.55, 'rgba(0,0,0,0.22)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

function createRoundedCardShape(w: number, h: number, r: number): THREE.Shape {
  const s = new THREE.Shape();
  const x = -w / 2;
  const y = -h / 2;
  s.moveTo(x + r, y);
  s.lineTo(x + w - r, y);
  s.quadraticCurveTo(x + w, y, x + w, y + r);
  s.lineTo(x + w, y + h - r);
  s.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  s.lineTo(x + r, y + h);
  s.quadraticCurveTo(x, y + h, x, y + h - r);
  s.lineTo(x, y + r);
  s.quadraticCurveTo(x, y, x + r, y);
  return s;
}

function createOctagonShape(radius: number): THREE.Shape {
  const shape = new THREE.Shape();
  for (let i = 0; i < 8; i++) {
    const angle = (i / 8) * Math.PI * 2 + Math.PI / 8;
    const px = Math.cos(angle) * radius;
    const py = Math.sin(angle) * radius;
    if (i === 0) shape.moveTo(px, py);
    else shape.lineTo(px, py);
  }
  shape.closePath();
  return shape;
}

export const ThreeStudyStage: React.FC<ThreeStudyStageProps> = ({
  mode,
  theme,
  winnerName,
  heightClass = 'h-72 sm:h-80',
  compact = false,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [cameraPreset, setCameraPreset] = useState<CameraPreset>('hero');
  const [finish, setFinish] = useState<FinishPreset>('obsidian');
  const [explode, setExplode] = useState(0);
  const [dockOpen, setDockOpen] = useState(!compact);
  const [webglError, setWebglError] = useState(false);

  const stateRef = useRef({
    cameraPreset: 'hero' as CameraPreset,
    finish: 'obsidian' as FinishPreset,
    explode: 0,
    theme,
    requestRender: () => {},
    triggerCameraPreset: (_preset: CameraPreset) => {},
  });

  stateRef.current.finish = finish;
  stateRef.current.explode = explode;
  stateRef.current.theme = theme;

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareWebGL();
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        powerPreference: 'high-performance',
        alpha: false,
      });
    } catch {
      setWebglError(true);
      return;
    }

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const width = Math.max(container.clientWidth, 300);
    const height = Math.max(container.clientHeight, 240);
    renderer.setSize(width, height);
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const bgHex = theme === 'dark' ? 0x12121a : 0xececf6;
    scene.background = new THREE.Color(bgHex);
    scene.fog = new THREE.FogExp2(bgHex, 0.045);

    // Mandatory studio environment map via PMREMGenerator + RoomEnvironment
    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const envTex = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    pmremGenerator.dispose();

    const camera = new THREE.PerspectiveCamera(40, width / height, 0.1, 100);
    camera.position.set(0, 2.35, 6.2);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(0, 1.2, 0);
    controls.enablePan = false;
    controls.minDistance = 3.6;
    controls.maxDistance = 10.5;
    controls.maxPolarAngle = Math.PI * 0.49;
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.07;

    // 3-Point Warm/Cool Studio Lighting Rig
    const hemi = new THREE.HemisphereLight(0xa5c8ff, 0x26213d, 0.85);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xfff1dc, 2.1);
    keyLight.position.set(4.5, 7.5, 5.5);
    keyLight.castShadow = !isSoftwareGl;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.left = -4.5;
    keyLight.shadow.camera.right = 4.5;
    keyLight.shadow.camera.top = 4.5;
    keyLight.shadow.camera.bottom = -4.5;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.02;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x7c5cff, 1.25);
    rimLight.position.set(-5.0, 4.0, -4.5);
    scene.add(rimLight);

    // Ground disc & radial contact shadow (offset >= 0.02 on Y to prevent Z-fighting)
    const bumpTex = createMicroBumpTexture();
    const shadowTex = createContactShadowTexture();
    const maxAniso = renderer.capabilities.getMaxAnisotropy();

    const floorGeo = new THREE.CircleGeometry(14, 48);
    const floorMat = new THREE.MeshStandardMaterial({
      color: theme === 'dark' ? 0x161622 : 0xe2e2f0,
      roughness: 0.88,
      metalness: 0.08,
      bumpMap: bumpTex,
      bumpScale: 0.015,
    });
    const floor = new THREE.Mesh(floorGeo, floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = 0;
    floor.receiveShadow = true;
    scene.add(floor);

    const contactGeo = new THREE.CircleGeometry(2.5, 36);
    const contactMat = new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.45,
    });
    const contactDisc = new THREE.Mesh(contactGeo, contactMat);
    contactDisc.rotation.x = -Math.PI / 2;
    contactDisc.position.y = 0.02;
    scene.add(contactDisc);

    // Composite 3D Subject Group (bottom-center pivoted flush at y = 0)
    const subjectGroup = new THREE.Group();
    scene.add(subjectGroup);

    const baseMaterial = new THREE.MeshStandardMaterial({
      color: 0x1f2030,
      roughness: 0.52,
      metalness: 0.35,
      bumpMap: bumpTex,
      bumpScale: 0.01,
    });

    const accentMetalMat = new THREE.MeshPhysicalMaterial({
      color: 0xfacc15,
      roughness: 0.18,
      metalness: 0.92,
      clearcoat: 0.6,
    });

    const purpleMat = new THREE.MeshStandardMaterial({
      color: 0x7c5cff,
      roughness: 0.32,
      metalness: 0.25,
    });

    const orangeMat = new THREE.MeshStandardMaterial({
      color: 0xff7a45,
      roughness: 0.36,
      metalness: 0.22,
    });

    const skyMat = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      roughness: 0.28,
      metalness: 0.3,
    });

    const explodableParts: Array<{ obj: THREE.Object3D; basePos: THREE.Vector3; offset: THREE.Vector3 }> = [];
    const disposableGeos: THREE.BufferGeometry[] = [floorGeo, contactGeo];
    const disposableMats: THREE.Material[] = [
      floorMat,
      contactMat,
      baseMaterial,
      accentMetalMat,
      purpleMat,
      orangeMat,
      skyMat,
    ];
    const disposableTex: THREE.Texture[] = [bumpTex, shadowTex, envTex];

    if (mode === 'emblem') {
      // 1. Beveled octagonal pedestal (ExtrudeGeometry)
      const pedGeo = new THREE.ExtrudeGeometry(createOctagonShape(1.55), {
        depth: 0.26,
        bevelEnabled: true,
        bevelThickness: 0.05,
        bevelSize: 0.05,
        bevelSegments: 3,
      });
      pedGeo.rotateX(-Math.PI / 2);
      disposableGeos.push(pedGeo);
      const pedestal = new THREE.Mesh(pedGeo, baseMaterial);
      pedestal.position.y = 0.05;
      pedestal.castShadow = true;
      pedestal.receiveShadow = true;
      subjectGroup.add(pedestal);

      // 2. Brushed gold collar (LatheGeometry)
      const collarPts = [
        new THREE.Vector2(1.18, 0),
        new THREE.Vector2(1.28, 0.06),
        new THREE.Vector2(1.24, 0.16),
        new THREE.Vector2(1.06, 0.2),
        new THREE.Vector2(1.06, 0),
      ];
      const collarGeo = new THREE.LatheGeometry(collarPts, 32);
      disposableGeos.push(collarGeo);
      const collar = new THREE.Mesh(collarGeo, accentMetalMat);
      collar.position.y = 0.34;
      collar.castShadow = true;
      subjectGroup.add(collar);
      explodableParts.push({ obj: collar, basePos: collar.position.clone(), offset: new THREE.Vector3(0, 0.2, 0) });

      // 3-5. Three layered beveled Flashcards (Primary Silhouette + Secondary Depth)
      const cardShape = createRoundedCardShape(1.36, 1.72, 0.16);
      const cardGeo = new THREE.ExtrudeGeometry(cardShape, {
        depth: 0.07,
        bevelEnabled: true,
        bevelThickness: 0.025,
        bevelSize: 0.025,
        bevelSegments: 3,
      });
      cardGeo.center();
      disposableGeos.push(cardGeo);

      const frontTex = createFlashcardFaceTexture('CSC 103', 'Study Deck', '#7C5CFF', '10110₂ = 22', maxAniso);
      disposableTex.push(frontTex);
      const facePlaneGeo = new THREE.PlaneGeometry(1.22, 1.56);
      disposableGeos.push(facePlaneGeo);
      const facePlaneMat = new THREE.MeshStandardMaterial({
        map: frontTex,
        color: 0xffffff,
        roughness: 0.42,
        metalness: 0.12,
      });
      disposableMats.push(facePlaneMat);

      // Back Orange Card
      const backCard = new THREE.Mesh(cardGeo, orangeMat);
      backCard.position.set(-0.42, 1.48, -0.34);
      backCard.rotation.set(0.05, -0.22, 0.16);
      backCard.castShadow = true;
      subjectGroup.add(backCard);
      explodableParts.push({ obj: backCard, basePos: backCard.position.clone(), offset: new THREE.Vector3(-0.65, 0.22, -0.45) });

      // Mid Sky-Blue Card
      const midCard = new THREE.Mesh(cardGeo, skyMat);
      midCard.position.set(0.42, 1.54, -0.16);
      midCard.rotation.set(-0.04, 0.2, -0.14);
      midCard.castShadow = true;
      subjectGroup.add(midCard);
      explodableParts.push({ obj: midCard, basePos: midCard.position.clone(), offset: new THREE.Vector3(0.65, 0.34, -0.2) });

      // Front Hero Purple Card with decal face
      const heroCardGroup = new THREE.Group();
      heroCardGroup.position.set(0, 1.64, 0.16);
      const heroCardMesh = new THREE.Mesh(cardGeo, purpleMat);
      heroCardMesh.castShadow = true;
      heroCardGroup.add(heroCardMesh);
      const faceMesh = new THREE.Mesh(facePlaneGeo, facePlaneMat);
      faceMesh.position.z = 0.064;
      heroCardGroup.add(faceMesh);
      subjectGroup.add(heroCardGroup);
      explodableParts.push({ obj: heroCardGroup, basePos: heroCardGroup.position.clone(), offset: new THREE.Vector3(0, 0.48, 0.45) });

      // 6. Sculptural Orbital Data Ring (TubeGeometry around closed CatmullRomCurve3)
      const orbitPts: THREE.Vector3[] = [];
      for (let i = 0; i < 24; i++) {
        const a = (i / 24) * Math.PI * 2;
        orbitPts.push(new THREE.Vector3(Math.cos(a) * 1.95, 1.45 + Math.sin(a * 2) * 0.18, Math.sin(a) * 1.35));
      }
      const orbitCurve = new THREE.CatmullRomCurve3(orbitPts, true);
      const orbitGeo = new THREE.TubeGeometry(orbitCurve, 64, 0.032, 10, true);
      disposableGeos.push(orbitGeo);
      const orbitMesh = new THREE.Mesh(orbitGeo, accentMetalMat);
      subjectGroup.add(orbitMesh);
      explodableParts.push({ obj: orbitMesh, basePos: orbitMesh.position.clone(), offset: new THREE.Vector3(0, 0.65, 0) });

      // 7. Instanced orbital logic nodes (>20 repeated instances)
      const nodeGeo = new THREE.OctahedronGeometry(0.085, 0);
      const nodeMat = new THREE.MeshStandardMaterial({ roughness: 0.25, metalness: 0.65 });
      disposableGeos.push(nodeGeo);
      disposableMats.push(nodeMat);
      const nodeCount = 24;
      const instNodes = new THREE.InstancedMesh(nodeGeo, nodeMat, nodeCount);
      const nodePalette = [0x7c5cff, 0xff7a45, 0x38bdf8, 0xfacc15];
      for (let i = 0; i < nodeCount; i++) {
        const a = (i / nodeCount) * Math.PI * 2;
        const r = 1.9 + (i % 3) * 0.24;
        _dummy.position.set(Math.cos(a) * r, 0.72 + ((i * 37) % 10) * 0.18, Math.sin(a) * r * 0.82);
        _dummy.rotation.set(a, a * 1.5, 0);
        const s = 0.85 + (i % 4) * 0.12;
        _dummy.scale.setScalar(s);
        _dummy.updateMatrix();
        instNodes.setMatrixAt(i, _dummy.matrix);
        _color.setHex(nodePalette[i % nodePalette.length]);
        instNodes.setColorAt(i, _color);
      }
      instNodes.instanceMatrix.needsUpdate = true;
      if (instNodes.instanceColor) instNodes.instanceColor.needsUpdate = true;
      instNodes.computeBoundingSphere();
      subjectGroup.add(instNodes);
    } else {
      // PODIUM CELEBRATION SCENE (Composite 9-part 3D Winner Podium & Golden Chalice)
      const makeStep = (w: number, h: number, d: number, x: number, mat: THREE.Material) => {
        const shape = createRoundedCardShape(w, d, 0.14);
        const geo = new THREE.ExtrudeGeometry(shape, {
          depth: h,
          bevelEnabled: true,
          bevelThickness: 0.04,
          bevelSize: 0.04,
          bevelSegments: 2,
        });
        geo.rotateX(-Math.PI / 2);
        disposableGeos.push(geo);
        const mesh = new THREE.Mesh(geo, mat);
        mesh.position.set(x, 0.04, 0);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        return mesh;
      };

      const step1 = makeStep(1.35, 1.05, 1.15, 0, purpleMat);
      const step2 = makeStep(1.15, 0.72, 1.05, -1.32, skyMat);
      const step3 = makeStep(1.15, 0.48, 1.05, 1.32, orangeMat);
      subjectGroup.add(step1, step2, step3);
      explodableParts.push(
        { obj: step2, basePos: step2.position.clone(), offset: new THREE.Vector3(-0.45, 0, 0) },
        { obj: step3, basePos: step3.position.clone(), offset: new THREE.Vector3(0.45, 0, 0) }
      );

      // Sculptural Champion Chalice Trophy (LatheGeometry + TubeGeometry handles + Floating Crown)
      const trophyGroup = new THREE.Group();
      trophyGroup.position.set(0, 1.13, 0);
      const chalicePts = [
        new THREE.Vector2(0.0, 0.0),
        new THREE.Vector2(0.34, 0.0),
        new THREE.Vector2(0.32, 0.09),
        new THREE.Vector2(0.11, 0.18),
        new THREE.Vector2(0.08, 0.42),
        new THREE.Vector2(0.24, 0.56),
        new THREE.Vector2(0.42, 0.92),
        new THREE.Vector2(0.46, 1.12),
        new THREE.Vector2(0.39, 1.12),
        new THREE.Vector2(0.34, 0.88),
        new THREE.Vector2(0.0, 0.62),
      ];
      const chaliceGeo = new THREE.LatheGeometry(chalicePts, 32);
      disposableGeos.push(chaliceGeo);
      const chalice = new THREE.Mesh(chaliceGeo, accentMetalMat);
      chalice.castShadow = true;
      trophyGroup.add(chalice);

      // Twin curved trophy handles (TubeGeometry)
      for (const side of [-1, 1]) {
        const handleCurve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(side * 0.36, 1.02, 0),
          new THREE.Vector3(side * 0.62, 0.96, 0),
          new THREE.Vector3(side * 0.56, 0.68, 0),
          new THREE.Vector3(side * 0.25, 0.6, 0),
        ]);
        const handleGeo = new THREE.TubeGeometry(handleCurve, 20, 0.036, 8, false);
        disposableGeos.push(handleGeo);
        const handle = new THREE.Mesh(handleGeo, accentMetalMat);
        trophyGroup.add(handle);
      }

      // Floating Crown Gem above chalice
      const crownGeo = new THREE.OctahedronGeometry(0.19, 0);
      disposableGeos.push(crownGeo);
      const crown = new THREE.Mesh(crownGeo, skyMat);
      crown.position.y = 1.46;
      trophyGroup.add(crown);
      subjectGroup.add(trophyGroup);
      explodableParts.push({ obj: trophyGroup, basePos: trophyGroup.position.clone(), offset: new THREE.Vector3(0, 0.55, 0) });

      // Instanced celebratory shards (>24 instances)
      const shardGeo = new THREE.BoxGeometry(0.11, 0.04, 0.16);
      const shardMat = new THREE.MeshStandardMaterial({ roughness: 0.3, metalness: 0.55 });
      disposableGeos.push(shardGeo);
      disposableMats.push(shardMat);
      const shardCount = 32;
      const shards = new THREE.InstancedMesh(shardGeo, shardMat, shardCount);
      const palette = [0xfacc15, 0x7c5cff, 0xff7a45, 0x38bdf8];
      for (let i = 0; i < shardCount; i++) {
        const a = (i / shardCount) * Math.PI * 2;
        const r = 1.4 + (i % 4) * 0.32;
        _dummy.position.set(Math.cos(a) * r, 0.9 + ((i * 29) % 12) * 0.16, Math.sin(a) * r * 0.7);
        _dummy.rotation.set(i * 0.5, i * 0.8, i * 0.3);
        _dummy.scale.setScalar(0.85 + (i % 3) * 0.15);
        _dummy.updateMatrix();
        shards.setMatrixAt(i, _dummy.matrix);
        _color.setHex(palette[i % palette.length]);
        shards.setColorAt(i, _color);
      }
      shards.instanceMatrix.needsUpdate = true;
      if (shards.instanceColor) shards.instanceColor.needsUpdate = true;
      shards.computeBoundingSphere();
      subjectGroup.add(shards);
    }

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    // Smooth camera preset transitions & on-demand coalesced rendering
    let frameId = 0;
    let renderBusy = false;
    let renderDirty = false;
    let transitionActive = false;
    let lastTime = performance.now();
    let currentExplode = 0;

    function applyCameraPresetTargets(preset: CameraPreset) {
      if (preset === 'hero') {
        _targetPos.set(0, 2.35, 6.2);
        _targetLook.set(0, 1.25, 0);
      } else if (preset === 'top') {
        _targetPos.set(0, 6.2, 2.2);
        _targetLook.set(0, 1.0, 0);
      } else {
        _targetPos.set(5.4, 2.0, 2.4);
        _targetLook.set(0, 1.25, 0);
      }
    }

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as Partial<WebGL2RenderingContext> | null;
      if (!gl || typeof gl.fenceSync !== 'function' || typeof gl.getSyncParameter !== 'function') {
        frameId = window.setTimeout(cb, 80);
        return;
      }
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE!, 0);
      gl.flush?.();
      const poll = () => {
        const state = sync && gl.getSyncParameter!(sync, gl.SYNC_STATUS!);
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync?.(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    function updateVisualState(dt: number) {
      // Apply finish palette
      if (stateRef.current.finish === 'obsidian') {
        baseMaterial.color.setHex(0x1f2030);
        accentMetalMat.color.setHex(0xfacc15);
      } else if (stateRef.current.finish === 'purple') {
        baseMaterial.color.setHex(0x3a2a75);
        accentMetalMat.color.setHex(0x38bdf8);
      } else {
        baseMaterial.color.setHex(0x2c2419);
        accentMetalMat.color.setHex(0xffb703);
      }

      // Apply theme background seamlessly
      const desiredBg = stateRef.current.theme === 'dark' ? 0x12121a : 0xececf6;
      scene.background = new THREE.Color(desiredBg);
      if (scene.fog instanceof THREE.FogExp2) scene.fog.color.setHex(desiredBg);
      floorMat.color.setHex(stateRef.current.theme === 'dark' ? 0x161622 : 0xe2e2f0);

      // Exponentially damped exploded-view separation
      const targetExplode = stateRef.current.explode;
      const factor = 1 - Math.exp(-8 * dt);
      currentExplode += (targetExplode - currentExplode) * factor;
      for (const part of explodableParts) {
        part.obj.position.copy(part.basePos).addScaledVector(part.offset, currentExplode);
      }

      let stillMoving = Math.abs(targetExplode - currentExplode) > 0.005;

      if (transitionActive) {
        camera.position.lerp(_targetPos, 1 - Math.exp(-7 * dt));
        controls.target.lerp(_targetLook, 1 - Math.exp(-7 * dt));
        if (camera.position.distanceTo(_targetPos) < 0.03) {
          camera.position.copy(_targetPos);
          controls.target.copy(_targetLook);
          transitionActive = false;
        } else {
          stillMoving = true;
        }
      }

      controls.update();
      return stillMoving;
    }

    function requestRender() {
      if (renderBusy) {
        renderDirty = true;
        return;
      }
      renderBusy = true;
      frameId = requestAnimationFrame((now) => {
        renderDirty = false;
        const dt = Math.min((now - lastTime) / 1000, 0.05);
        lastTime = now;

        const keepGoing = updateVisualState(dt);
        renderer.render(scene, camera);

        const done = () => {
          renderBusy = false;
          if (renderDirty || keepGoing) requestRender();
        };
        if (isSoftwareGl) afterDraw(done);
        else done();
      });
    }

    stateRef.current.requestRender = requestRender;
    stateRef.current.triggerCameraPreset = (preset: CameraPreset) => {
      stateRef.current.cameraPreset = preset;
      applyCameraPresetTargets(preset);
      transitionActive = true;
      requestRender();
    };

    controls.addEventListener('start', () => {
      transitionActive = false;
    });
    controls.addEventListener('change', requestRender);

    const onResize = () => {
      if (!container) return;
      const w = Math.max(container.clientWidth, 260);
      const h = Math.max(container.clientHeight, 220);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      requestRender();
    };

    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(onResize);
      resizeObserver.observe(container);
    } else {
      window.addEventListener('resize', onResize);
    }

    const onContextLost = (e: Event) => {
      e.preventDefault();
      setWebglError(true);
    };
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);

    requestRender();

    return () => {
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      resizeObserver?.disconnect();
      window.removeEventListener('resize', onResize);
      controls.dispose();
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      for (const g of disposableGeos) g.dispose();
      for (const m of disposableMats) m.dispose();
      for (const t of disposableTex) t.dispose();
      renderer.dispose();
    };
  }, [mode]);

  useEffect(() => {
    stateRef.current.requestRender();
  }, [finish, explode, theme]);

  const handlePreset = (p: CameraPreset) => {
    setCameraPreset(p);
    stateRef.current.triggerCameraPreset(p);
  };

  if (webglError) {
    return (
      <div
        className={`relative w-full ${heightClass} rounded-3xl overflow-hidden bg-[#161622] border border-white/10 flex flex-col items-center justify-center text-center p-6`}
        data-testid="three-stage-fallback"
      >
        <p className="font-display font-bold text-lg text-white">
          {mode === 'podium' ? (winnerName ? `${winnerName} takes the Podium` : 'CSC 103 Podium') : 'CSC 103 Interactive Core'}
        </p>
        <p className="text-sm text-zinc-400 mt-1">3D viewport preview paused on this device.</p>
      </div>
    );
  }

  return (
    <div
      className={`relative w-full ${heightClass} rounded-3xl overflow-hidden border border-black/10 dark:border-white/10 bg-[#ECECF6] dark:bg-[#12121A]`}
      data-testid="three-study-stage"
      data-mode={mode}
    >
      {/* Dedicated isolated WebGL canvas container */}
      <div ref={mountRef} className="w-full h-full cursor-grab active:cursor-grabbing" />

      {/* Minimal Top-Left Label (solid rgba, never backdrop-filter over WebGL) */}
      <div className="pointer-events-none absolute top-3 left-3 z-10 rounded-xl bg-[#14141F]/88 px-3 py-1.5 text-xs font-medium text-white">
        {mode === 'podium'
          ? winnerName
            ? `Champion · ${winnerName}`
            : '3D Winner Podium'
          : 'CSC 103 · 3D Deck Core'}
      </div>

      {/* Collapsible Bottom Control Dock (solid rgba, zero side clutter) */}
      <div className="absolute bottom-2.5 left-1/2 -translate-x-1/2 z-10 flex flex-col items-center w-[92%] max-w-md">
        <button
          type="button"
          onClick={() => setDockOpen((v) => !v)}
          className="mb-1.5 inline-flex items-center gap-1.5 rounded-xl bg-[#14141F]/90 px-3 py-1 text-xs font-medium text-zinc-200 hover:text-white border border-white/10 transition-colors"
          aria-expanded={dockOpen}
          aria-label={dockOpen ? 'Hide 3D controls' : 'Show 3D controls'}
        >
          {dockOpen ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronUp className="w-3.5 h-3.5" />}
          <span>{dockOpen ? 'Hide 3D Controls' : '3D Controls'}</span>
        </button>

        {dockOpen && (
          <div className="w-full rounded-2xl bg-[#14141F]/94 border border-white/12 px-3 py-2.5 text-white flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1" role="group" aria-label="3D Camera View">
              {(['hero', 'side', 'top'] as CameraPreset[]).map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => handlePreset(p)}
                  className={`px-2.5 py-1 rounded-lg text-xs font-medium capitalize transition-colors whitespace-nowrap ${
                    cameraPreset === p
                      ? 'bg-[#7C5CFF] text-white'
                      : 'bg-white/8 text-zinc-300 hover:bg-white/15'
                  }`}
                >
                  {p}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-1.5" role="group" aria-label="3D Finish">
              {(
                [
                  { id: 'obsidian', color: '#27273B', label: 'Obsidian finish' },
                  { id: 'purple', color: '#7C5CFF', label: 'Purple finish' },
                  { id: 'gold', color: '#FACC15', label: 'Gold finish' },
                ] as const
              ).map((sw) => (
                <button
                  key={sw.id}
                  type="button"
                  aria-label={sw.label}
                  onClick={() => setFinish(sw.id)}
                  className={`w-6 h-6 rounded-full border-2 transition-transform ${
                    finish === sw.id ? 'border-white scale-110' : 'border-white/25'
                  }`}
                  style={{ backgroundColor: sw.color }}
                />
              ))}
            </div>

            <div className="flex items-center gap-2 min-w-[110px]">
              <label htmlFor={`explode-${mode}`} className="text-[11px] text-zinc-300 whitespace-nowrap">
                Explode
              </label>
              <input
                id={`explode-${mode}`}
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={explode}
                onChange={(e) => setExplode(Number(e.target.value))}
                className="w-16 accent-[#7C5CFF]"
              />
              <button
                type="button"
                aria-label="Reset 3D view"
                onClick={() => {
                  setExplode(0);
                  setFinish('obsidian');
                  handlePreset('hero');
                }}
                className="p-1 rounded-lg text-zinc-300 hover:text-white hover:bg-white/10"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
