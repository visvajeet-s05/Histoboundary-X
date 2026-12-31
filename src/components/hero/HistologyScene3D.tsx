import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';

export type SceneMode3D = 'organoid' | 'seam_slice' | 'graph_links';

export interface HistologyScene3DProps {
  mode: SceneMode3D;
  className?: string;
}

/**
 * GPU-accelerated Three.js WebGL 3D research centerpiece fusing:
 *  - Iridescent geometric tetrahedron particle organoid (Dala reference)
 *  - Luminous skewed optical aperture portal rings (NUORBIT reference)
 *  - Translucent bioluminescent cell core + sweeping cross-tile seam laser plane (Genesys reference)
 *  - Interactive 3D bipartite reconciliation filaments across the tile seam
 *
 * Supports pointer drag-to-orbit and smooth mode transitions with zero external texture fetches.
 */
export function HistologyScene3D({ mode, className = '' }: HistologyScene3DProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const modeRef = useRef<SceneMode3D>(mode);
  const [webglUnavailable, setWebglUnavailable] = useState(false);

  useEffect(() => {
    modeRef.current = mode;
  }, [mode]);

  useEffect(() => {
    const container = hostRef.current;
    if (!container) return;

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: true,
        powerPreference: 'high-performance',
      });
    } catch {
      setWebglUnavailable(true);
      return;
    }

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setClearColor(0x000000, 0);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    container.appendChild(renderer.domElement);
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.touchAction = 'none';

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(36, 16 / 9, 0.1, 100);
    camera.position.set(0, 0.2, 7.6);

    // Master specimen group positioned toward the right third on wide viewports
    const specimen = new THREE.Group();
    scene.add(specimen);

    // Lighting rig: cool teal rim + cyan key + violet backlight (deep cinematic separation)
    const ambient = new THREE.AmbientLight(0x164e63, 1.4);
    scene.add(ambient);

    const keyLight = new THREE.PointLight(0x5eead4, 28, 22, 1.4);
    keyLight.position.set(4, 3.5, 5);
    scene.add(keyLight);

    const rimLight = new THREE.PointLight(0x38bdf8, 22, 22, 1.4);
    rimLight.position.set(-4.5, 1.5, -2);
    scene.add(rimLight);

    const violetLight = new THREE.PointLight(0xa78bfa, 16, 20, 1.5);
    violetLight.position.set(-2.5, -3.5, 2.5);
    scene.add(violetLight);

    // 1. Translucent inner biotech nucleus capsule (Genesys reference)
    const coreGeo = new THREE.IcosahedronGeometry(0.92, 4);
    const coreMat = new THREE.MeshPhysicalMaterial({
      color: 0x0d9488,
      emissive: 0x042f2e,
      emissiveIntensity: 0.75,
      roughness: 0.18,
      metalness: 0.1,
      transparent: true,
      opacity: 0.38,
      clearcoat: 1.0,
      clearcoatRoughness: 0.1,
      wireframe: false,
    });
    const coreMesh = new THREE.Mesh(coreGeo, coreMat);
    specimen.add(coreMesh);

    // Inner glowing nucleus wireframe cage
    const cageGeo = new THREE.IcosahedronGeometry(1.02, 2);
    const cageMat = new THREE.MeshBasicMaterial({
      color: 0x5eead4,
      wireframe: true,
      transparent: true,
      opacity: 0.22,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const cageMesh = new THREE.Mesh(cageGeo, cageMat);
    specimen.add(cageMesh);

    // Luminous inner DNA/chromatin core orb
    const innerOrb = new THREE.Mesh(
      new THREE.SphereGeometry(0.42, 24, 24),
      new THREE.MeshBasicMaterial({
        color: 0x99f6e4,
        transparent: true,
        opacity: 0.65,
        blending: THREE.AdditiveBlending,
      })
    );
    specimen.add(innerOrb);

    // 2. Luminous skewed optical portal rings (NUORBIT reference)
    const ringGroup = new THREE.Group();
    const primaryRingGeo = new THREE.TorusGeometry(2.08, 0.038, 20, 128);
    const primaryRingMat = new THREE.MeshBasicMaterial({
      color: 0xccfbf1,
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const primaryRing = new THREE.Mesh(primaryRingGeo, primaryRingMat);
    ringGroup.add(primaryRing);

    const glowRingGeo = new THREE.TorusGeometry(2.08, 0.095, 16, 128);
    const glowRingMat = new THREE.MeshBasicMaterial({
      color: 0x14b8a6,
      transparent: true,
      opacity: 0.28,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    ringGroup.add(new THREE.Mesh(glowRingGeo, glowRingMat));

    const outerRingGeo = new THREE.TorusGeometry(2.42, 0.011, 10, 128);
    const outerRingMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.42,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const outerRing = new THREE.Mesh(outerRingGeo, outerRingMat);
    outerRing.rotation.x = 0.55;
    ringGroup.add(outerRing);

    // Measurement ticks around the optical aperture
    const tickMat = new THREE.LineBasicMaterial({
      color: 0x5eead4,
      transparent: true,
      opacity: 0.35,
      blending: THREE.AdditiveBlending,
    });
    const tickPts: number[] = [];
    for (let i = 0; i < 64; i++) {
      const a = (i / 64) * Math.PI * 2;
      const r0 = 2.22;
      const r1 = i % 4 === 0 ? 2.34 : 2.27;
      tickPts.push(Math.cos(a) * r0, Math.sin(a) * r0, 0, Math.cos(a) * r1, Math.sin(a) * r1, 0);
    }
    const tickGeo = new THREE.BufferGeometry();
    tickGeo.setAttribute('position', new THREE.Float32BufferAttribute(tickPts, 3));
    ringGroup.add(new THREE.LineSegments(tickGeo, tickMat));

    ringGroup.rotation.set(0.28, -0.35, -0.18);
    specimen.add(ringGroup);

    // 3. Instanced 3D geometric crystal/tetrahedron particle organoid (Dala reference)
    const COUNT = 460;
    const triGeo = new THREE.TetrahedronGeometry(0.068, 0);
    const triMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.88,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const instanced = new THREE.InstancedMesh(triGeo, triMat, COUNT);

    // Deterministic seeded PRNG for consistent scientific presentation
    let seed = 4219;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };

    const palette = [
      new THREE.Color(0x2dd4bf), // bright teal
      new THREE.Color(0x5eead4), // mint cyan
      new THREE.Color(0x38bdf8), // electric cyan
      new THREE.Color(0xa78bfa), // bio-violet
      new THREE.Color(0xfcd34d), // warm gold nuclei accent
    ];

    interface InstData {
      basePos: THREE.Vector3;
      rot: THREE.Euler;
      scale: number;
      phase: number;
      speed: number;
      side: number; // -1 left tile, +1 right tile
    }
    const data: InstData[] = [];
    const dummy = new THREE.Object3D();

    for (let i = 0; i < COUNT; i++) {
      // Fibonacci-ish organic double-lobed shell distribution
      const u = rand() * 2 - 1;
      const theta = rand() * Math.PI * 2;
      const shell = rand() < 0.78 ? 1.48 + (rand() - 0.5) * 0.58 : 0.72 + rand() * 0.7;
      const radXY = Math.sqrt(Math.max(0, 1 - u * u));
      const x = radXY * Math.cos(theta) * shell * 1.12;
      const y = u * shell * 0.92;
      const z = radXY * Math.sin(theta) * shell * 0.96;

      data.push({
        basePos: new THREE.Vector3(x, y, z),
        rot: new THREE.Euler(rand() * Math.PI, rand() * Math.PI, rand() * Math.PI),
        scale: 0.55 + rand() * 1.45,
        phase: rand() * Math.PI * 2,
        speed: 0.4 + rand() * 0.9,
        side: x < 0 ? -1 : 1,
      });

      const colorPick = rand();
      const col =
        colorPick < 0.4
          ? palette[0]
          : colorPick < 0.62
          ? palette[1]
          : colorPick < 0.76
          ? palette[2]
          : colorPick < 0.9
          ? palette[3]
          : palette[4];
      instanced.setColorAt(i, col);

      dummy.position.set(x, y, z);
      dummy.rotation.copy(data[i].rot);
      dummy.scale.setScalar(data[i].scale);
      dummy.updateMatrix();
      instanced.setMatrixAt(i, dummy.matrix);
    }
    if (instanced.instanceColor) instanced.instanceColor.needsUpdate = true;
    specimen.add(instanced);

    // 4. Cross-tile seam laser scan plane (represents tile boundary slicing & reconstruction)
    const seamGroup = new THREE.Group();
    const seamPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(0.02, 4.4),
      new THREE.MeshBasicMaterial({
        color: 0x5eead4,
        transparent: true,
        opacity: 0.85,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    seamPlane.rotation.y = Math.PI / 2;
    const seamSheet = new THREE.Mesh(
      new THREE.PlaneGeometry(4.2, 4.2),
      new THREE.MeshBasicMaterial({
        color: 0x14b8a6,
        transparent: true,
        opacity: 0.12,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    seamSheet.rotation.y = Math.PI / 2;
    seamGroup.add(seamPlane);
    seamGroup.add(seamSheet);

    // Wireframe tile boundary square
    const borderGeo = new THREE.EdgesGeometry(new THREE.PlaneGeometry(4.2, 4.2));
    const borderLine = new THREE.LineSegments(
      borderGeo,
      new THREE.LineBasicMaterial({
        color: 0x5eead4,
        transparent: true,
        opacity: 0.48,
        blending: THREE.AdditiveBlending,
      })
    );
    borderLine.rotation.y = Math.PI / 2;
    seamGroup.add(borderLine);
    specimen.add(seamGroup);

    // 5. Dynamic 3D bipartite reconciliation graph filaments spanning across x = 0 seam
    const leftNodes = data.filter((d) => d.side < 0 && Math.abs(d.basePos.x) < 1.15).slice(0, 34);
    const rightNodes = data.filter((d) => d.side > 0 && Math.abs(d.basePos.x) < 1.15).slice(0, 34);
    const linkPositions: number[] = [];
    const linkColors: number[] = [];
    const cMatch = new THREE.Color(0x2dd4bf);
    const cReview = new THREE.Color(0xfcd34d);
    const cViolet = new THREE.Color(0xa78bfa);

    leftNodes.forEach((ln) => {
      // Find nearest node across the seam
      let best: InstData | null = null;
      let bestD = Infinity;
      for (const rn of rightNodes) {
        const d = ln.basePos.distanceTo(rn.basePos);
        if (d < bestD) {
          bestD = d;
          best = rn;
        }
      }
      if (best && bestD < 2.2) {
        linkPositions.push(
          ln.basePos.x,
          ln.basePos.y,
          ln.basePos.z,
          best.basePos.x,
          best.basePos.y,
          best.basePos.z
        );
        const lc = bestD < 1.15 ? cMatch : bestD < 1.65 ? cReview : cViolet;
        linkColors.push(lc.r, lc.g, lc.b, lc.r, lc.g, lc.b);
      }
    });

    const linkGeo = new THREE.BufferGeometry();
    linkGeo.setAttribute('position', new THREE.Float32BufferAttribute(linkPositions, 3));
    linkGeo.setAttribute('color', new THREE.Float32BufferAttribute(linkColors, 3));
    const linkMat = new THREE.LineBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.35,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const linkLines = new THREE.LineSegments(linkGeo, linkMat);
    specimen.add(linkLines);

    // Subtle deep-space ambient dust field
    const dustCount = 120;
    const dustPos = new Float32Array(dustCount * 3);
    for (let i = 0; i < dustCount; i++) {
      dustPos[i * 3] = (rand() - 0.5) * 16;
      dustPos[i * 3 + 1] = (rand() - 0.5) * 8;
      dustPos[i * 3 + 2] = (rand() - 0.5) * 8 - 2;
    }
    const dustGeo = new THREE.BufferGeometry();
    dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPos, 3));
    const dust = new THREE.Points(
      dustGeo,
      new THREE.PointsMaterial({
        color: 0x5eead4,
        size: 0.035,
        transparent: true,
        opacity: 0.32,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    scene.add(dust);

    // Responsive sizing & specimen focal alignment
    const resize = () => {
      const rect = container.getBoundingClientRect();
      const w = Math.max(1, rect.width);
      const h = Math.max(1, rect.height);
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      // Shift 3D specimen clearly right on desktop so left editorial copy has zero particle overlap
      specimen.position.x = w >= 860 ? 2.15 : w >= 640 ? 1.35 : 0;
      specimen.position.y = w >= 640 ? 0.08 : -0.15;
      specimen.scale.setScalar(w >= 860 ? 0.96 : w >= 640 ? 0.82 : 0.7);
    };
    resize();

    // Smooth drag-to-orbit + subtle mouse parallax
    let isDragging = false;
    let lastX = 0;
    let lastY = 0;
    let targetRotY = 0.25;
    let targetRotX = 0.08;
    let curRotY = 0.25;
    let curRotX = 0.08;

    const onPointerDown = (e: PointerEvent) => {
      isDragging = true;
      lastX = e.clientX;
      lastY = e.clientY;
    };
    const onPointerMove = (e: PointerEvent) => {
      if (isDragging) {
        targetRotY += (e.clientX - lastX) * 0.008;
        targetRotX = Math.max(-0.85, Math.min(0.85, targetRotX + (e.clientY - lastY) * 0.006));
        lastX = e.clientX;
        lastY = e.clientY;
      } else {
        const rect = container.getBoundingClientRect();
        const nx = (e.clientX - rect.left) / Math.max(1, rect.width) - 0.5;
        const ny = (e.clientY - rect.top) / Math.max(1, rect.height) - 0.5;
        targetRotX = ny * 0.22;
        if (!prefersReduced) {
          camera.position.x += (nx * 0.45 - camera.position.x) * 0.08;
          camera.position.y += (0.2 - ny * 0.28 - camera.position.y) * 0.08;
        }
      }
    };
    const onPointerUp = () => {
      isDragging = false;
    };

    container.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);

    let rafId = 0;
    let t = 0;
    let splitAmount = 0;
    let targetSeamOp = 0.14;
    let targetLinkOp = 0.28;

    const animate = () => {
      const m = modeRef.current;
      const desiredSplit = m === 'seam_slice' ? 0.62 : 0.0;
      splitAmount += (desiredSplit - splitAmount) * 0.07;

      const desiredSeam = m === 'seam_slice' ? 0.92 : m === 'graph_links' ? 0.55 : 0.14;
      targetSeamOp += (desiredSeam - targetSeamOp) * 0.08;
      (seamSheet.material as THREE.MeshBasicMaterial).opacity = targetSeamOp * 0.22;
      (seamPlane.material as THREE.MeshBasicMaterial).opacity = targetSeamOp;
      (borderLine.material as THREE.LineBasicMaterial).opacity = targetSeamOp * 0.72;

      const desiredLink = m === 'graph_links' ? 0.95 : m === 'seam_slice' ? 0.65 : 0.22;
      targetLinkOp += (desiredLink - targetLinkOp) * 0.08;
      linkMat.opacity = targetLinkOp;

      if (!isDragging && !prefersReduced) {
        targetRotY += m === 'seam_slice' ? 0.0022 : 0.0038;
      }
      curRotY += (targetRotY - curRotY) * 0.07;
      curRotX += (targetRotX - curRotX) * 0.07;

      specimen.rotation.y = curRotY;
      specimen.rotation.x = curRotX;

      ringGroup.rotation.z = -0.18 + t * 0.09;
      outerRing.rotation.y = t * 0.22;
      cageMesh.rotation.y = -t * 0.18;
      cageMesh.rotation.x = t * 0.1;

      const breath = 1 + Math.sin(t * 1.4) * 0.045;
      coreMesh.scale.setScalar(breath);
      innerOrb.scale.setScalar(1 + Math.sin(t * 2.2) * 0.09);

      // Update instanced particles (organic breathing + interactive cross-tile split!)
      for (let i = 0; i < COUNT; i++) {
        const d = data[i];
        const wave = Math.sin(t * d.speed + d.phase) * 0.075;
        const px = d.basePos.x * (1 + wave * 0.5) + d.side * splitAmount;
        const py = d.basePos.y + wave * 0.7;
        const pz = d.basePos.z * (1 + wave * 0.5);

        dummy.position.set(px, py, pz);
        dummy.rotation.set(d.rot.x + t * 0.3, d.rot.y + t * 0.25, d.rot.z);
        dummy.scale.setScalar(d.scale * (m === 'graph_links' ? 0.85 : 1.0));
        dummy.updateMatrix();
        instanced.setMatrixAt(i, dummy.matrix);
      }
      instanced.instanceMatrix.needsUpdate = true;

      camera.lookAt(specimen.position.x * 0.35, 0, 0);
      renderer.render(scene, camera);

      if (!prefersReduced) {
        t += 0.016;
        rafId = window.requestAnimationFrame(animate);
      }
    };

    animate();
    const ro = new ResizeObserver(resize);
    ro.observe(container);

    return () => {
      window.cancelAnimationFrame(rafId);
      ro.disconnect();
      container.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      renderer.dispose();
      coreGeo.dispose();
      coreMat.dispose();
      cageGeo.dispose();
      cageMat.dispose();
      primaryRingGeo.dispose();
      primaryRingMat.dispose();
      glowRingGeo.dispose();
      glowRingMat.dispose();
      outerRingGeo.dispose();
      outerRingMat.dispose();
      triGeo.dispose();
      triMat.dispose();
      tickGeo.dispose();
      tickMat.dispose();
      linkGeo.dispose();
      linkMat.dispose();
      borderGeo.dispose();
      dustGeo.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  if (webglUnavailable) {
    return (
      <div
        className={`pointer-events-none absolute inset-0 bg-[radial-gradient(50%_60%_at_72%_48%,rgba(45,212,191,0.22),transparent_72%)] ${className}`}
        aria-hidden="true"
      />
    );
  }

  return (
    <div
      ref={hostRef}
      className={`absolute inset-0 cursor-grab active:cursor-grabbing ${className}`}
      aria-label="Interactive 3D nuclei organoid and cross-tile seam model — drag to rotate"
      role="img"
    />
  );
}
