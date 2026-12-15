import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { usePrefersReducedMotion } from "./motion";

/**
 * "Campus Maquette" — an original daylight architectural model built procedurally
 * with Three.js. Cream massing blocks with printed facade grids sit on a stone
 * plinth with trees, a cobalt pond and a vermilion running track. No external
 * textures, models or assets are used.
 *
 * Falls back to an inline isometric SVG illustration when WebGL is unavailable,
 * and renders one static frame when the user prefers reduced motion.
 */

type Variant = "hero" | "auth";

function mulberry32(seed: number) {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function webglAvailable(): boolean {
  try {
    const canvas = document.createElement("canvas");
    return !!(canvas.getContext("webgl2") || canvas.getContext("webgl") || canvas.getContext("experimental-webgl"));
  } catch {
    return false;
  }
}

/** Printed facade grid for one building: base wall, dark glazing, a few lit vermilion windows. */
function facadeTexture(base: string, glass: string, accent: string, cols: number, rows: number, seed: number): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 160;
  canvas.height = 160;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, 160, 160);
    const rand = mulberry32(seed);
    const padX = 14;
    const padY = 12;
    const cw = (160 - padX * 2) / cols;
    const ch = (160 - padY * 2) / rows;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const x = padX + c * cw + cw * 0.18;
        const y = padY + r * ch + ch * 0.22;
        const w = cw * 0.64;
        const h = ch * 0.52;
        const pick = rand();
        ctx.fillStyle = pick > 0.88 ? accent : pick > 0.22 ? glass : "rgba(17,28,36,0.12)";
        ctx.fillRect(x, y, w, h);
      }
    }
    // floor slab line
    ctx.fillStyle = "rgba(17,28,36,0.10)";
    ctx.fillRect(0, 0, 160, 5);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

type BuildingSpec = {
  x: number; z: number; w: number; d: number; h: number;
  base: string; glass: string; roof: string; accent: string;
  cols: number; rows: number; dome?: boolean;
};

const BUILDINGS: BuildingSpec[] = [
  { x: -2.2, z: -1.8, w: 2.6, d: 2.4, h: 5.4, base: "#f8f4ea", glass: "#33444f", roof: "#efe7d7", accent: "#ff4a1c", cols: 4, rows: 8, dome: true },
  { x: 2.2, z: -3.4, w: 4.6, d: 2.0, h: 2.6, base: "#ece4d4", glass: "#33444f", roof: "#e2d8c4", accent: "#ff4a1c", cols: 8, rows: 4 },
  { x: 4.6, z: 0.2, w: 2.2, d: 2.6, h: 3.4, base: "#e2d8c4", glass: "#2c3e4a", roof: "#d7ccb6", accent: "#2547ff", cols: 4, rows: 6 },
  { x: -4.6, z: 0.4, w: 3.0, d: 2.4, h: 2.1, base: "#f8f4ea", glass: "#33444f", roof: "#ff4a1c", accent: "#111c24", cols: 5, rows: 3 },
  { x: 0.6, z: 2.6, w: 3.6, d: 2.2, h: 2.4, base: "#efe8da", glass: "#33444f", roof: "#ebe2d0", accent: "#ff4a1c", cols: 6, rows: 4 },
  { x: -1.4, z: 5.2, w: 2.0, d: 1.8, h: 1.5, base: "#e2d8c4", glass: "#33444f", roof: "#d7ccb6", accent: "#2547ff", cols: 3, rows: 2 },
  { x: 5.4, z: 3.4, w: 1.8, d: 1.8, h: 2.8, base: "#18272f", glass: "#9fb0b6", roof: "#111c24", accent: "#d8f26b", cols: 3, rows: 5 },
  { x: -5.8, z: -3.2, w: 1.8, d: 1.8, h: 1.8, base: "#e2d8c4", glass: "#33444f", roof: "#d7ccb6", accent: "#ff4a1c", cols: 3, rows: 3 },
];

/** Inline isometric SVG maquette used when WebGL is not available. */
function MaquetteFallback() {
  const SX = 17.3, SY = 10, SYH = 20, CX = 320, CY = 300;
  const pt = (x: number, y: number, z: number): [number, number] => [CX + (x - z) * SX, CY + (x + z) * SY - y * SYH];
  const poly = (points: [number, number][]) => points.map((p) => `${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(" ");
  const box = (b: BuildingSpec, i: number) => {
    const { x, z, w, d, h } = b;
    const top: [number, number][] = [pt(x - w, h, z - d), pt(x + w, h, z - d), pt(x + w, h, z + d), pt(x - w, h, z + d)];
    const right: [number, number][] = [pt(x + w, 0, z - d), pt(x + w, h, z - d), pt(x + w, h, z + d), pt(x + w, 0, z + d)];
    const front: [number, number][] = [pt(x - w, 0, z + d), pt(x - w, h, z + d), pt(x + w, h, z + d), pt(x + w, 0, z + d)];
    const dark = b.base === "#18272f";
    const topFill = b.roof === "#ff4a1c" ? "#ff4a1c" : dark ? "#233640" : "#fbf8f0";
    const rightFill = dark ? "#16242c" : "#dcd1bc";
    const frontFill = dark ? "#1d2f38" : "#e8dfcd";
    return (
      <g key={i} stroke="#111c24" strokeWidth="0.8" strokeLinejoin="round">
        <polygon points={poly(right)} fill={rightFill} />
        <polygon points={poly(front)} fill={frontFill} />
        <polygon points={poly(top)} fill={topFill} />
        {Array.from({ length: 4 }).map((_, k) => {
          const wy = ((k + 1) / 5) * h;
          const a = pt(x + w, wy, z - d * 0.7);
          const c = pt(x + w, wy, z + d * 0.7);
          return <line key={k} x1={a[0]} y1={a[1]} x2={c[0]} y2={c[1]} stroke={dark ? "#d8f26b" : "#33444f"} strokeWidth="1.4" opacity="0.65" />;
        })}
        {b.dome && (
          <ellipse cx={pt(x, h, z)[0]} cy={pt(x, h, z)[1]} rx="13" ry="10" fill="#ff4a1c" stroke="#111c24" strokeWidth="0.8" />
        )}
      </g>
    );
  };
  const trees = [
    [-7.4, -1.2], [-6.6, 2.6], [-3.8, 7.4], [1.8, 7.6], [4.2, 6.2], [7.2, 5.4],
    [7.8, -0.4], [6.6, -4.4], [3.2, -6.6], [-0.8, -6.8], [-4.4, -6.0], [-7.2, -4.6],
  ];
  return (
    <div className="fallback-atmosphere">
      <svg viewBox="0 0 640 480" className="fallback-svg" aria-hidden="true">
        <ellipse cx="320" cy="322" rx="214" ry="106" fill="#14212b" />
        <ellipse cx="320" cy="310" rx="214" ry="106" fill="#e7dfcd" stroke="#111c24" strokeWidth="1.5" />
        <ellipse cx="320" cy="308" rx="196" ry="94" fill="#f2ece0" stroke="#111c24" strokeWidth="0.8" opacity="0.8" />
        <ellipse cx="262" cy="360" rx="58" ry="26" fill="none" stroke="#ff4a1c" strokeWidth="7" />
        <ellipse cx="430" cy="268" rx="26" ry="13" fill="#2547ff" />
        {trees.map(([tx, tz], i) => {
          const [sx, sy] = pt(tx, 0, tz);
          const r = 7 + (i % 3) * 2;
          return (
            <g key={i}>
              <rect x={sx - 1.4} y={sy - r * 0.9} width="2.8" height={r * 0.9} fill="#5b4a3a" />
              <circle cx={sx} cy={sy - r * 1.35} r={r} fill={i % 3 === 0 ? "#1f3d35" : i % 3 === 1 ? "#2a5247" : "#16302a"} />
            </g>
          );
        })}
        {[...BUILDINGS].sort((a, b) => (a.x + a.z) - (b.x + b.z)).map(box)}
      </svg>
    </div>
  );
}

export default function CinematicScene({ variant = "hero", className = "" }: { variant?: Variant; className?: string }) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const [failed, setFailed] = useState(false);
  const reduced = usePrefersReducedMotion();

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    if (!webglAvailable()) {
      setFailed(true);
      return;
    }

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "high-performance" });
    } catch {
      setFailed(true);
      return;
    }
    setFailed(false);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
    renderer.setClearColor(0x000000, 0);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.06;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    host.appendChild(renderer.domElement);

    const disposables: { dispose: () => void }[] = [];
    const track = <T extends { dispose: () => void }>(item: T): T => {
      disposables.push(item);
      return item;
    };

    const rand = mulberry32(9127);
    const scene = new THREE.Scene();
    scene.fog = new THREE.Fog(0xf2eee3, 26, 66);

    const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 120);
    const camBase = variant === "auth" ? new THREE.Vector3(11.2, 9.8, 17.4) : new THREE.Vector3(11.6, 9.4, 15.0);
    camera.position.copy(camBase);
    const target = new THREE.Vector3(0, 1.15, 0);
    camera.lookAt(target);

    // ---- studio lighting
    scene.add(new THREE.HemisphereLight(0xfffaf0, 0xb9ac93, 1.35));
    const sun = new THREE.DirectionalLight(0xfff0d8, 2.6);
    sun.position.set(9, 15, 8);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    sun.shadow.camera.near = 1;
    sun.shadow.camera.far = 52;
    sun.shadow.camera.left = -16;
    sun.shadow.camera.right = 16;
    sun.shadow.camera.top = 16;
    sun.shadow.camera.bottom = -16;
    sun.shadow.bias = -0.0012;
    sun.shadow.radius = 3;
    scene.add(sun);
    const fill = new THREE.DirectionalLight(0xdfe6ff, 0.6);
    fill.position.set(-11, 6, -9);
    scene.add(fill);

    const world = new THREE.Group();
    const baseRot = variant === "auth" ? 0.62 : 0.44;
    world.rotation.y = baseRot;
    scene.add(world);

    // ---- stone plinth
    const plinth = new THREE.Mesh(
      track(new THREE.CylinderGeometry(10.6, 10.9, 0.9, 72)),
      track(new THREE.MeshStandardMaterial({ color: 0xe7dfcd, roughness: 0.95 })),
    );
    plinth.position.y = -0.45;
    plinth.castShadow = true;
    plinth.receiveShadow = true;
    world.add(plinth);
    const rim = new THREE.Mesh(
      track(new THREE.CylinderGeometry(10.96, 10.96, 0.2, 72)),
      track(new THREE.MeshStandardMaterial({ color: 0x14212b, roughness: 0.8 })),
    );
    rim.position.y = -0.86;
    world.add(rim);
    const pad = new THREE.Mesh(
      track(new THREE.CircleGeometry(10.15, 64)),
      track(new THREE.MeshStandardMaterial({ color: 0xf3ede1, roughness: 1 })),
    );
    pad.rotation.x = -Math.PI / 2;
    pad.position.y = 0.012;
    pad.receiveShadow = true;
    world.add(pad);

    // ---- running track (vermilion ring)
    const trackRing = new THREE.Mesh(
      track(new THREE.TorusGeometry(2.3, 0.16, 8, 64)),
      track(new THREE.MeshStandardMaterial({ color: 0xff4a1c, roughness: 0.8 })),
    );
    trackRing.rotation.x = -Math.PI / 2;
    trackRing.scale.set(1.08, 0.8, 1);
    trackRing.position.set(-5.1, 0.05, 4.6);
    trackRing.receiveShadow = true;
    world.add(trackRing);
    const infield = new THREE.Mesh(
      track(new THREE.CircleGeometry(1.9, 40)),
      track(new THREE.MeshStandardMaterial({ color: 0xdfe6c9, roughness: 1 })),
    );
    infield.rotation.x = -Math.PI / 2;
    infield.scale.set(1.08, 0.8, 1);
    infield.position.set(-5.1, 0.032, 4.6);
    world.add(infield);

    // ---- cobalt pond
    const pond = new THREE.Mesh(
      track(new THREE.CircleGeometry(1.15, 44)),
      track(new THREE.MeshStandardMaterial({ color: 0x2547ff, roughness: 0.25, metalness: 0.1 })),
    );
    pond.rotation.x = -Math.PI / 2;
    pond.position.set(6.0, 0.036, -2.6);
    world.add(pond);
    const pondRim = new THREE.Mesh(
      track(new THREE.RingGeometry(1.15, 1.32, 44)),
      track(new THREE.MeshStandardMaterial({ color: 0x14212b, roughness: 0.7 })),
    );
    pondRim.rotation.x = -Math.PI / 2;
    pondRim.position.set(6.0, 0.034, -2.6);
    world.add(pondRim);

    // ---- campus buildings
    BUILDINGS.forEach((b, index) => {
      const roofMat = track(new THREE.MeshStandardMaterial({ color: new THREE.Color(b.roof), roughness: 0.85 }));
      const tex = track(facadeTexture(b.base, b.glass, b.accent, b.cols, b.rows, 300 + index * 17));
      const sideMat = track(new THREE.MeshStandardMaterial({ map: tex, roughness: 0.84 }));
      const mesh = new THREE.Mesh(track(new THREE.BoxGeometry(b.w, b.h, b.d)), [sideMat, sideMat, roofMat, roofMat, sideMat, sideMat]);
      mesh.position.set(b.x, b.h / 2 + 0.02, b.z);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      world.add(mesh);
      const cap = new THREE.Mesh(track(new THREE.BoxGeometry(b.w + 0.16, 0.14, b.d + 0.16)), roofMat);
      cap.position.set(b.x, b.h + 0.09, b.z);
      cap.castShadow = true;
      world.add(cap);
      if (b.dome) {
        const dome = new THREE.Mesh(
          track(new THREE.SphereGeometry(0.78, 22, 14, 0, Math.PI * 2, 0, Math.PI / 2)),
          track(new THREE.MeshStandardMaterial({ color: 0xff4a1c, roughness: 0.65 })),
        );
        dome.position.set(b.x, b.h + 0.16, b.z);
        dome.castShadow = true;
        world.add(dome);
        const spire = new THREE.Mesh(
          track(new THREE.CylinderGeometry(0.035, 0.035, 1.1, 8)),
          track(new THREE.MeshStandardMaterial({ color: 0x14212b, roughness: 0.6 })),
        );
        spire.position.set(b.x, b.h + 1.3, b.z);
        world.add(spire);
      }
    });

    // ---- trees around the plinth edge
    const trunkMat = track(new THREE.MeshStandardMaterial({ color: 0x5b4a3a, roughness: 1 }));
    const leafMats = [0x1f3d35, 0x2a5247, 0x16302a, 0x355f4d].map((c) => track(new THREE.MeshStandardMaterial({ color: c, roughness: 0.95 })));
    for (let i = 0; i < 30; i++) {
      const angle = (i / 30) * Math.PI * 2 + rand() * 0.16;
      const radius = 6.9 + rand() * 2.9;
      const x = Math.cos(angle) * radius;
      const z = Math.sin(angle) * radius;
      const size = 0.42 + rand() * 0.34;
      const trunk = new THREE.Mesh(track(new THREE.CylinderGeometry(0.055 * size, 0.075 * size, 0.6 * size, 6)), trunkMat);
      trunk.position.set(x, 0.3 * size, z);
      trunk.castShadow = true;
      world.add(trunk);
      const round = rand() > 0.45;
      const crown = new THREE.Mesh(
        round ? track(new THREE.SphereGeometry(size, 10, 8)) : track(new THREE.ConeGeometry(size * 0.8, size * 2.3, 7)),
        leafMats[i % leafMats.length],
      );
      crown.scale.set(1, round ? 1.25 : 1, 1);
      crown.position.set(x, round ? 0.68 * size + size * 0.9 : 0.55 * size + size * 1.15, z);
      crown.castShadow = true;
      world.add(crown);
    }

    // ---- paper dust motes
    const moteCount = 110;
    const motePos = new Float32Array(moteCount * 3);
    const moteCol = new Float32Array(moteCount * 3);
    const moteSpeed = new Float32Array(moteCount);
    for (let i = 0; i < moteCount; i++) {
      motePos[i * 3] = -11 + rand() * 22;
      motePos[i * 3 + 1] = 0.4 + rand() * 8;
      motePos[i * 3 + 2] = -11 + rand() * 22;
      moteSpeed[i] = 0.1 + rand() * 0.22;
      const warm = rand() > 0.72;
      moteCol[i * 3] = warm ? 1.0 : 0.25;
      moteCol[i * 3 + 1] = warm ? 0.36 : 0.34;
      moteCol[i * 3 + 2] = warm ? 0.12 : 0.4;
    }
    const moteGeo = track(new THREE.BufferGeometry());
    moteGeo.setAttribute("position", new THREE.BufferAttribute(motePos, 3));
    moteGeo.setAttribute("color", new THREE.BufferAttribute(moteCol, 3));
    const moteMat = track(new THREE.PointsMaterial({ size: 0.075, vertexColors: true, transparent: true, opacity: 0.5, depthWrite: false }));
    const motes = new THREE.Points(moteGeo, moteMat);
    world.add(motes);

    // ---- interaction, visibility and sizing
    const pointer = { x: 0, y: 0, tx: 0, ty: 0 };
    const onPointer = (event: PointerEvent) => {
      pointer.tx = (event.clientX / Math.max(1, window.innerWidth) - 0.5) * 2;
      pointer.ty = (event.clientY / Math.max(1, window.innerHeight) - 0.5) * 2;
    };
    let onScreen = true;
    let pageVisible = !document.hidden;
    const io = typeof IntersectionObserver !== "undefined"
      ? new IntersectionObserver((entries) => { onScreen = entries[0]?.isIntersecting ?? true; }, { threshold: 0.01 })
      : null;
    io?.observe(host);
    const onVisibility = () => { pageVisible = !document.hidden; };
    let rafId = 0;
    let elapsed = 0;
    let last = performance.now();
    let alive = true;

    const resize = () => {
      if (!alive) return;
      const w = host.clientWidth || 1;
      const h = host.clientHeight || 1;
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.render(scene, camera);
    };

    const frame = (now: number) => {
      rafId = requestAnimationFrame(frame);
      if (!onScreen || !pageVisible) {
        last = now;
        return;
      }
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      elapsed += dt;
      pointer.x += (pointer.tx - pointer.x) * 0.04;
      pointer.y += (pointer.ty - pointer.y) * 0.04;
      const sway = variant === "auth" ? 0.12 : 0.24;
      world.rotation.y = baseRot + Math.sin(elapsed * 0.08) * 0.045 + pointer.x * sway;
      camera.position.x = camBase.x + pointer.x * 0.9;
      camera.position.y = camBase.y - pointer.y * 0.55 + Math.sin(elapsed * 0.22) * 0.12;
      camera.lookAt(target);
      const position = moteGeo.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < moteCount; i++) {
        let y = position.getY(i) + moteSpeed[i] * dt;
        if (y > 8.6) y = 0.4;
        position.setY(i, y);
      }
      position.needsUpdate = true;
      renderer.render(scene, camera);
    };

    window.addEventListener("pointermove", onPointer, { passive: true });
    document.addEventListener("visibilitychange", onVisibility);
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(resize) : null;
    ro?.observe(host);
    resize();
    if (!reduced) {
      rafId = requestAnimationFrame(frame);
    } else {
      renderer.render(scene, camera);
    }

    return () => {
      alive = false;
      cancelAnimationFrame(rafId);
      window.removeEventListener("pointermove", onPointer);
      document.removeEventListener("visibilitychange", onVisibility);
      ro?.disconnect();
      io?.disconnect();
      for (const item of disposables) {
        try { item.dispose(); } catch { /* already disposed */ }
      }
      renderer.dispose();
      if (renderer.domElement.parentElement === host) host.removeChild(renderer.domElement);
    };
  }, [variant, reduced]);

  return (
    <div ref={hostRef} className={`scene-host ${failed ? "scene-fallback" : ""} ${className}`} aria-hidden="true">
      {failed && <MaquetteFallback />}
    </div>
  );
}
