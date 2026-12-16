import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { MedalIllustrationSvg } from './Illustrations';

interface TrophyCelebration3DProps {
  /** 1 = Gold, 2 = Silver, 3 = Bronze, 4+ = Royal Amethyst */
  rank: number;
  theme: 'dark' | 'light';
}

interface RankPalette {
  metalHex: number;
  accentHex: number;
  rimHex: number;
  gemHex: number;
  haloHex: number;
  emissiveHex: number;
  confettiHexes: number[];
}

function getRankPalette(rank: number): RankPalette {
  if (rank === 1) {
    return {
      metalHex: 0xfacc15,
      accentHex: 0xf59e0b,
      rimHex: 0xfef08a,
      gemHex: 0xfffbeb,
      haloHex: 0xfacc15,
      emissiveHex: 0x713f12,
      confettiHexes: [0xfacc15, 0xfef08a, 0xff7a45, 0x7c5cff, 0xffffff],
    };
  }
  if (rank === 2) {
    return {
      metalHex: 0xe2e8f0,
      accentHex: 0x94a3b8,
      rimHex: 0xf8fafc,
      gemHex: 0x38bdf8,
      haloHex: 0x38bdf8,
      emissiveHex: 0x1e293b,
      confettiHexes: [0xe2e8f0, 0x38bdf8, 0xbae6fd, 0x818cf8, 0xffffff],
    };
  }
  if (rank === 3) {
    return {
      metalHex: 0xd97736,
      accentHex: 0x9a4a1c,
      rimHex: 0xfdba74,
      gemHex: 0xff7a45,
      haloHex: 0xfb923c,
      emissiveHex: 0x431407,
      confettiHexes: [0xfb923c, 0xfdba74, 0xfacc15, 0xd97736, 0xfff7ed],
    };
  }
  return {
    metalHex: 0x8b5cf6,
    accentHex: 0x6d28d9,
    rimHex: 0xc4b5fd,
    gemHex: 0x38bdf8,
    haloHex: 0x7c5cff,
    emissiveHex: 0x2e1065,
    confettiHexes: [0x8b5cf6, 0x38bdf8, 0xfacc15, 0xc4b5fd, 0xff7a45],
  };
}

function createBrushedMetalBumpTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#808080';
    ctx.fillRect(0, 0, 256, 256);
    for (let y = 0; y < 256; y += 2) {
      const lum = 112 + Math.floor(Math.sin(y * 0.45) * 14 + ((y * 37) % 24));
      ctx.fillStyle = `rgb(${lum},${lum},${lum})`;
      ctx.fillRect(0, y, 256, 1);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 2);
  return tex;
}

function createRadialGlowTexture(colorHex: number, darkMode: boolean): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const color = new THREE.Color(colorHex);
    const r = Math.round(color.r * 255);
    const g = Math.round(color.g * 255);
    const b = Math.round(color.b * 255);
    const grad = ctx.createRadialGradient(128, 128, 8, 128, 128, 124);
    grad.addColorStop(0, `rgba(${r},${g},${b},${darkMode ? 0.55 : 0.38})`);
    grad.addColorStop(0.45, `rgba(${r},${g},${b},${darkMode ? 0.2 : 0.14})`);
    grad.addColorStop(1, `rgba(${r},${g},${b},0)`);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 256, 256);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createStarShape(outerRadius: number, innerRadius: number): THREE.Shape {
  const shape = new THREE.Shape();
  const points = 5;
  for (let i = 0; i < points * 2; i++) {
    const r = i % 2 === 0 ? outerRadius : innerRadius;
    const angle = (i * Math.PI) / points - Math.PI / 2;
    const x = Math.cos(angle) * r;
    const y = Math.sin(angle) * r;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  shape.closePath();
  return shape;
}

export const TrophyCelebration3D: React.FC<TrophyCelebration3DProps> = ({ rank, theme }) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [webglFailed, setWebglFailed] = useState(false);

  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;
    setWebglFailed(false);

    const palette = getRankPalette(rank);
    const darkMode = theme === 'dark';

    const width = Math.max(mount.clientWidth, 280);
    const height = Math.max(mount.clientHeight, 280);

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: true,
        powerPreference: 'high-performance',
      });
    } catch {
      setWebglFailed(true);
      return;
    }

    const gl = renderer.getContext();
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    const rendererString = dbg ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || '') : '';
    const isSoftwareGl = /swiftshader|llvmpipe|softpipe|mesa offscreen/i.test(rendererString);

    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height, false);
    renderer.setClearColor(0x000000, 0);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = darkMode ? 1.22 : 1.12;
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.cursor = 'grab';
    mount.appendChild(renderer.domElement);

    const scene = new THREE.Scene();

    // Studio PBR environment reflections so metallic gold/silver/bronze/purple pops realistically
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;

    const camera = new THREE.PerspectiveCamera(36, width / height, 0.1, 60);
    camera.position.set(0, 1.35, 7.25);

    // Touch & mouse rotatable orbit only — NO zoom, NO pan, NO UI buttons
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableRotate = true;
    controls.enableZoom = false;
    controls.enablePan = false;
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.06;
    controls.minPolarAngle = Math.PI * 0.22;
    controls.maxPolarAngle = Math.PI * 0.66;
    controls.target.set(0, 0.55, 0);
    controls.update();

    const onControlStart = () => {
      renderer.domElement.style.cursor = 'grabbing';
    };
    const onControlEnd = () => {
      renderer.domElement.style.cursor = 'grab';
    };
    controls.addEventListener('start', onControlStart);
    controls.addEventListener('end', onControlEnd);

    // Warm/cool contrast studio lighting
    const hemiLight = new THREE.HemisphereLight(0xf8fafc, darkMode ? 0x1e1b4b : 0x475569, 0.9);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xfff5e0, 2.2);
    keyLight.position.set(4.5, 7, 5);
    scene.add(keyLight);

    const fillLight = new THREE.DirectionalLight(0x93c5fd, 1.0);
    fillLight.position.set(-5, 3, -3.5);
    scene.add(fillLight);

    const accentPoint = new THREE.PointLight(palette.haloHex, 2.8, 12, 1.6);
    accentPoint.position.set(0, 2.6, 2.2);
    scene.add(accentPoint);

    // Shared procedural textures & PBR materials
    const brushedBump = createBrushedMetalBumpTexture();
    const glowDiscTex = createRadialGlowTexture(palette.haloHex, darkMode);

    const cupMetalMat = new THREE.MeshPhysicalMaterial({
      color: palette.metalHex,
      metalness: 0.92,
      roughness: 0.16,
      clearcoat: 0.85,
      clearcoatRoughness: 0.12,
      bumpMap: brushedBump,
      bumpScale: 0.008,
      emissive: palette.emissiveHex,
      emissiveIntensity: 0.16,
    });

    const accentMetalMat = new THREE.MeshPhysicalMaterial({
      color: palette.rimHex,
      metalness: 0.95,
      roughness: 0.12,
      clearcoat: 1.0,
      clearcoatRoughness: 0.08,
    });

    const innerCupMat = new THREE.MeshStandardMaterial({
      color: palette.accentHex,
      metalness: 0.88,
      roughness: 0.28,
      side: THREE.DoubleSide,
    });

    const plinthMat = new THREE.MeshPhysicalMaterial({
      color: darkMode ? 0x161623 : 0x1f2133,
      metalness: 0.25,
      roughness: 0.38,
      clearcoat: 0.4,
      clearcoatRoughness: 0.25,
    });

    const gemMat = new THREE.MeshPhysicalMaterial({
      color: palette.gemHex,
      emissive: palette.haloHex,
      emissiveIntensity: 0.55,
      metalness: 0.2,
      roughness: 0.08,
      clearcoat: 1.0,
    });

    // Root celebration group
    const trophyGroup = new THREE.Group();
    scene.add(trophyGroup);

    // 1. Soft radial floor glow disc beneath the plinth
    const glowPlane = new THREE.Mesh(
      new THREE.CircleGeometry(1.75, 40),
      new THREE.MeshBasicMaterial({
        map: glowDiscTex,
        transparent: true,
        depthWrite: false,
      })
    );
    glowPlane.rotation.x = -Math.PI / 2;
    glowPlane.position.y = -1.32;
    scene.add(glowPlane);

    // 2. Stepped Obsidian Plinth (3 tiered cylinders for classic trophy base)
    const lowerBase = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 1.08, 0.26, 32), plinthMat);
    lowerBase.position.y = -1.16;
    trophyGroup.add(lowerBase);

    const upperBase = new THREE.Mesh(new THREE.CylinderGeometry(0.76, 0.88, 0.34, 32), plinthMat);
    upperBase.position.y = -0.86;
    trophyGroup.add(upperBase);

    // 3. Metallic base collar & front plaque bar
    const baseCollar = new THREE.Mesh(new THREE.TorusGeometry(0.76, 0.045, 14, 40), accentMetalMat);
    baseCollar.rotation.x = Math.PI / 2;
    baseCollar.position.y = -0.68;
    trophyGroup.add(baseCollar);

    const plaqueGeo = new THREE.BoxGeometry(0.68, 0.2, 0.06);
    const plaque = new THREE.Mesh(plaqueGeo, accentMetalMat);
    plaque.position.set(0, -0.86, 0.81);
    trophyGroup.add(plaque);

    // 4. Sculpted Lathe Stem & Knop
    const stemPoints = [
      new THREE.Vector2(0.0, -0.68),
      new THREE.Vector2(0.54, -0.68),
      new THREE.Vector2(0.46, -0.56),
      new THREE.Vector2(0.22, -0.44),
      new THREE.Vector2(0.16, -0.22),
      new THREE.Vector2(0.28, -0.08), // decorative knop bulge
      new THREE.Vector2(0.17, 0.06),
      new THREE.Vector2(0.26, 0.18),
    ];
    const stemMesh = new THREE.Mesh(new THREE.LatheGeometry(stemPoints, 32), cupMetalMat);
    trophyGroup.add(stemMesh);

    // 5. Sculpted Classic Chalice Cup Body (LatheGeometry with smooth bell silhouette)
    const cupOuterPoints = [
      new THREE.Vector2(0.22, 0.16),
      new THREE.Vector2(0.48, 0.28),
      new THREE.Vector2(0.74, 0.56),
      new THREE.Vector2(0.84, 0.96),
      new THREE.Vector2(0.88, 1.36),
      new THREE.Vector2(0.98, 1.66),
      new THREE.Vector2(1.03, 1.74),
      new THREE.Vector2(0.96, 1.78),
      new THREE.Vector2(0.86, 1.71),
    ];
    const cupMesh = new THREE.Mesh(new THREE.LatheGeometry(cupOuterPoints, 40), cupMetalMat);
    trophyGroup.add(cupMesh);

    // Inner cup wall for authentic depth when looking from above
    const cupInnerPoints = [
      new THREE.Vector2(0.01, 0.35),
      new THREE.Vector2(0.42, 0.48),
      new THREE.Vector2(0.68, 0.92),
      new THREE.Vector2(0.84, 1.69),
    ];
    const cupInnerMesh = new THREE.Mesh(new THREE.LatheGeometry(cupInnerPoints, 32), innerCupMat);
    trophyGroup.add(cupInnerMesh);

    // 6. Decorative rim & belly accent rings
    const topRimRing = new THREE.Mesh(new THREE.TorusGeometry(0.97, 0.055, 16, 48), accentMetalMat);
    topRimRing.rotation.x = Math.PI / 2;
    topRimRing.position.y = 1.74;
    trophyGroup.add(topRimRing);

    const midBandRing = new THREE.Mesh(new THREE.TorusGeometry(0.835, 0.032, 12, 40), accentMetalMat);
    midBandRing.rotation.x = Math.PI / 2;
    midBandRing.position.y = 0.86;
    trophyGroup.add(midBandRing);

    // 7. Twin Sculpted S-Curve Ribbon Handles (TubeGeometry)
    for (const side of [-1, 1] as const) {
      const curve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(side * 0.92, 1.54, 0),
        new THREE.Vector3(side * 1.42, 1.56, 0),
        new THREE.Vector3(side * 1.48, 1.06, 0),
        new THREE.Vector3(side * 1.18, 0.62, 0),
        new THREE.Vector3(side * 0.66, 0.44, 0),
      ]);
      const handleGeo = new THREE.TubeGeometry(curve, 28, 0.068, 12, false);
      const handleMesh = new THREE.Mesh(handleGeo, accentMetalMat);
      trophyGroup.add(handleMesh);
    }

    // 8. Front Raised Star & Wreath Crest Emblem
    const starShape = createStarShape(0.28, 0.12);
    const starGeo = new THREE.ExtrudeGeometry(starShape, {
      depth: 0.06,
      bevelEnabled: true,
      bevelThickness: 0.025,
      bevelSize: 0.02,
      bevelSegments: 2,
    });
    starGeo.center();
    const starMesh = new THREE.Mesh(starGeo, accentMetalMat);
    starMesh.position.set(0, 1.18, 0.87);
    starMesh.rotation.x = -0.08;
    trophyGroup.add(starMesh);

    const crestRing = new THREE.Mesh(new THREE.TorusGeometry(0.36, 0.028, 10, 32), accentMetalMat);
    crestRing.position.set(0, 1.18, 0.83);
    crestRing.rotation.x = -0.08;
    trophyGroup.add(crestRing);

    // 9. Floating Victory Gem / Crown Sparkle hovering above the chalice
    const crownGroup = new THREE.Group();
    crownGroup.position.set(0, 2.08, 0);
    const centerGem = new THREE.Mesh(new THREE.OctahedronGeometry(0.24, 0), gemMat);
    centerGem.scale.set(0.9, 1.25, 0.9);
    crownGroup.add(centerGem);

    const crownHalo = new THREE.Mesh(
      new THREE.TorusGeometry(0.46, 0.018, 10, 36),
      new THREE.MeshBasicMaterial({
        color: palette.rimHex,
        transparent: true,
        opacity: 0.72,
      })
    );
    crownHalo.rotation.x = Math.PI / 2.2;
    crownGroup.add(crownHalo);
    trophyGroup.add(crownGroup);

    // 10. Orbiting Translucent Energy Rings
    const haloRing1 = new THREE.Mesh(
      new THREE.TorusGeometry(1.75, 0.016, 10, 64),
      new THREE.MeshBasicMaterial({
        color: palette.haloHex,
        transparent: true,
        opacity: darkMode ? 0.42 : 0.3,
      })
    );
    haloRing1.rotation.set(Math.PI / 2.6, 0.25, 0);
    haloRing1.position.y = 0.4;
    scene.add(haloRing1);

    const haloRing2 = new THREE.Mesh(
      new THREE.TorusGeometry(2.02, 0.012, 10, 64),
      new THREE.MeshBasicMaterial({
        color: palette.rimHex,
        transparent: true,
        opacity: darkMode ? 0.3 : 0.22,
      })
    );
    haloRing2.rotation.set(Math.PI / 2.1, -0.35, 0.2);
    haloRing2.position.y = 0.75;
    scene.add(haloRing2);

    // 11. 56 Instanced Celebratory Confetti Ribbons spiraling upward around the cup
    const confettiCount = 56;
    const confettiGeo = new THREE.BoxGeometry(0.11, 0.055, 0.016);
    const confettiMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.25,
      metalness: 0.55,
    });
    const confettiMesh = new THREE.InstancedMesh(confettiGeo, confettiMat, confettiCount);
    confettiMesh.frustumCulled = false;

    interface ConfettiSpec {
      angle: number;
      radius: number;
      baseY: number;
      riseSpeed: number;
      spinSpeed: number;
      orbitSpeed: number;
      scale: number;
      phase: number;
    }

    const confettiSpecs: ConfettiSpec[] = [];
    const tmpColor = new THREE.Color();
    for (let i = 0; i < confettiCount; i++) {
      const frac = i / confettiCount;
      confettiSpecs.push({
        angle: frac * Math.PI * 2 * 3.1,
        radius: 1.35 + ((i * 29) % 13) * 0.11,
        baseY: -1.2 + frac * 4.2,
        riseSpeed: 0.42 + ((i * 17) % 10) * 0.045,
        spinSpeed: 1.8 + ((i * 13) % 9) * 0.35,
        orbitSpeed: (i % 2 === 0 ? 1 : -1) * (0.25 + ((i * 7) % 5) * 0.06),
        scale: 0.72 + ((i * 11) % 7) * 0.09,
        phase: i * 0.73,
      });
      tmpColor.setHex(palette.confettiHexes[i % palette.confettiHexes.length]);
      confettiMesh.setColorAt(i, tmpColor);
    }
    if (confettiMesh.instanceColor) {
      confettiMesh.instanceColor.needsUpdate = true;
    }
    scene.add(confettiMesh);

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    // Pre-allocated scratch transforms (zero GC inside animation loop)
    const dummy = new THREE.Object3D();
    let disposed = false;
    let rafId = 0;
    let timerId = 0;
    let lastTime = performance.now();
    let elapsed = 0;

    // Schedule next frame safely on both GPU (60fps) and software WebGL (~12fps)
    const afterDraw = (fn: FrameRequestCallback) => {
      if (disposed) return;
      if (isSoftwareGl) {
        gl.finish();
        timerId = window.setTimeout(() => {
          if (!disposed) {
            rafId = window.requestAnimationFrame(fn);
          }
        }, 80);
      } else {
        rafId = window.requestAnimationFrame(fn);
      }
    };

    // Ease-out back curve for triumphant entrance pop
    const easeOutBack = (t: number) => {
      const c1 = 1.70158;
      const c3 = c1 + 1;
      const p = Math.min(1, Math.max(0, t));
      return 1 + c3 * Math.pow(p - 1, 3) + c1 * Math.pow(p - 1, 2);
    };

    const tick = (now: number) => {
      if (disposed) return;
      const dt = Math.min((now - lastTime) / 1000, 0.08);
      lastTime = now;
      elapsed += dt;

      // Celebratory entrance scale & rise over first 1.05s
      const entranceProgress = Math.min(1, elapsed / 1.05);
      const scaleVal = isSoftwareGl ? 1 : easeOutBack(entranceProgress);
      const riseOffset = isSoftwareGl ? 0 : (1 - entranceProgress) * -0.55;

      // Continuous graceful rotation + floating bob
      trophyGroup.scale.setScalar(Math.max(0.01, scaleVal));
      trophyGroup.position.y = riseOffset + Math.sin(elapsed * 1.9) * 0.075;
      trophyGroup.rotation.y += dt * 0.58;

      // Floating victory gem spins opposite & bobs gently
      crownGroup.position.y = 2.08 + Math.sin(elapsed * 2.8) * 0.07;
      centerGem.rotation.y = -elapsed * 1.45;
      crownHalo.rotation.z = elapsed * 0.9;

      // Orbiting energy rings
      haloRing1.rotation.z = elapsed * 0.35;
      haloRing2.rotation.z = -elapsed * 0.28;

      // Spiraling celebration confetti
      for (let i = 0; i < confettiCount; i++) {
        const s = confettiSpecs[i];
        const ySpan = 4.4;
        const y = -1.25 + (((s.baseY + 1.25 + elapsed * s.riseSpeed) % ySpan) + ySpan) % ySpan;
        const ang = s.angle + elapsed * s.orbitSpeed;
        const radialBreath = s.radius + Math.sin(elapsed * 1.6 + s.phase) * 0.12;
        dummy.position.set(Math.cos(ang) * radialBreath, y, Math.sin(ang) * radialBreath);
        dummy.rotation.set(
          elapsed * s.spinSpeed + s.phase,
          elapsed * s.spinSpeed * 0.8 + s.phase,
          elapsed * s.spinSpeed * 0.5
        );
        // Smooth fade-in/out scale near top and bottom of spiral
        const edgeFade = Math.min(1, (y + 1.25) * 1.4, (3.15 - y) * 1.4);
        dummy.scale.setScalar(Math.max(0.001, s.scale * edgeFade));
        dummy.updateMatrix();
        confettiMesh.setMatrixAt(i, dummy.matrix);
      }
      confettiMesh.instanceMatrix.needsUpdate = true;

      controls.update();
      renderer.render(scene, camera);

      afterDraw(tick);
    };

    // Draw initial visible frame immediately (with software WebGL showing full scale)
    if (isSoftwareGl) {
      elapsed = 1.2;
    }
    tick(performance.now());

    const onContextLost = (e: Event) => {
      e.preventDefault();
      setWebglFailed(true);
    };
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);

    // Handle responsive resizes cleanly (with fallback when ResizeObserver is unavailable)
    const handleResize = (nextW: number, nextH: number) => {
      if (disposed) return;
      const w = Math.max(Math.floor(nextW), 200);
      const h = Math.max(Math.floor(nextH), 200);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h, false);
    };

    let resizeObserver: ResizeObserver | null = null;
    const onWindowResize = () => handleResize(mount.clientWidth, mount.clientHeight);
    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver((entries) => {
        const entry = entries[0];
        if (!entry) return;
        handleResize(entry.contentRect.width, entry.contentRect.height);
      });
      resizeObserver.observe(mount);
    } else {
      window.addEventListener('resize', onWindowResize);
    }

    return () => {
      disposed = true;
      window.cancelAnimationFrame(rafId);
      window.clearTimeout(timerId);
      resizeObserver?.disconnect();
      window.removeEventListener('resize', onWindowResize);
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      controls.removeEventListener('start', onControlStart);
      controls.removeEventListener('end', onControlEnd);
      controls.dispose();
      pmrem.dispose();
      envTex.dispose();
      brushedBump.dispose();
      glowDiscTex.dispose();

      scene.traverse((obj) => {
        if (obj instanceof THREE.Mesh || obj instanceof THREE.InstancedMesh) {
          obj.geometry?.dispose();
          if (Array.isArray(obj.material)) {
            obj.material.forEach((m) => m.dispose());
          } else {
            obj.material?.dispose();
          }
        }
      });

      renderer.dispose();
      if (renderer.domElement.parentNode === mount) {
        mount.removeChild(renderer.domElement);
      }
    };
  }, [rank, theme]);

  if (webglFailed) {
    const tier = rank === 1 ? 'gold' : rank === 2 ? 'silver' : rank === 3 ? 'bronze' : 'special';
    return (
      <div
        data-testid="trophy-celebration-fallback"
        data-rank={rank}
        className="relative w-full h-[220px] sm:h-[260px] flex flex-col items-center justify-center gap-3"
      >
        <MedalIllustrationSvg tier={tier} className="w-32 h-32 animate-celebrate" />
        <p className="text-xs font-semibold text-zinc-500 dark:text-zinc-400">
          Rank #{rank} Trophy
        </p>
      </div>
    );
  }

  return (
    <div
      ref={mountRef}
      data-testid="trophy-celebration-3d"
      data-rank={rank}
      aria-label={`Animated 3D rank ${rank} trophy cup. Drag to rotate.`}
      className="relative w-full h-[300px] sm:h-[360px] select-none touch-none"
    />
  );
};
