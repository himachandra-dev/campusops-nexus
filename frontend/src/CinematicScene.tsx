import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { usePrefersReducedMotion } from "./motion";

/**
 * "Midnight Atlas" cinematic campus — an original procedural Three.js scene:
 * golden-hour sky, a domed central hall with a clock tower, academic wings,
 * colonnades, cornices, ring roads, gardens, a reflecting pond, lamps and
 * mature trees. No external models or image textures are used.
 *
 * Variants:
 *  - hero: slow golden-hour orbit with pointer parallax
 *  - auth: tighter low angle for the sign-in screen
 *  - intro: cinematic aerial fly-through used by the opening sequence
 *
 * Falls back to an inline isometric SVG when WebGL is unavailable, and renders
 * a still frame for users who prefer reduced motion.
 */

type Variant = "hero" | "auth" | "intro";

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

/* ------------------------------------------------------------------ textures */

function skyTexture(top: string, mid: string, low: string, horizon: string, sunX: number): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 1024;
  canvas.height = 512;
  const ctx = canvas.getContext("2d")!;
  const g = ctx.createLinearGradient(0, 0, 0, 512);
  g.addColorStop(0, top);
  g.addColorStop(0.42, mid);
  g.addColorStop(0.72, low);
  g.addColorStop(1, horizon);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 1024, 512);

  // warm glow around the setting sun
  const glow = ctx.createRadialGradient(sunX, 360, 10, sunX, 360, 300);
  glow.addColorStop(0, "rgba(255, 224, 168, 0.95)");
  glow.addColorStop(0.16, "rgba(255, 183, 110, 0.55)");
  glow.addColorStop(0.45, "rgba(190, 96, 64, 0.22)");
  glow.addColorStop(1, "rgba(90, 40, 50, 0)");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, 1024, 512);
  const sun = ctx.createRadialGradient(sunX, 360, 0, sunX, 360, 34);
  sun.addColorStop(0, "rgba(255, 246, 220, 1)");
  sun.addColorStop(0.55, "rgba(255, 214, 150, 0.95)");
  sun.addColorStop(1, "rgba(255, 190, 120, 0)");
  ctx.fillStyle = sun;
  ctx.beginPath();
  ctx.arc(sunX, 360, 34, 0, Math.PI * 2);
  ctx.fill();

  // soft horizontal clouds
  const rand = mulberry32(77);
  for (let i = 0; i < 26; i++) {
    const y = 90 + rand() * 230;
    const w = 90 + rand() * 240;
    const h = 6 + rand() * 18;
    const x = rand() * 1024;
    const c = ctx.createRadialGradient(x, y, 2, x, y, w);
    c.addColorStop(0, `rgba(255, 214, 178, ${0.1 + rand() * 0.2})`);
    c.addColorStop(1, "rgba(255, 200, 170, 0)");
    ctx.fillStyle = c;
    ctx.beginPath();
    ctx.ellipse(x, y, w, h, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.mapping = THREE.EquirectangularReflectionMapping;
  return tex;
}

/** Printed facade: warm stone wall, recessed glazing, mullions, cornice band and a few lit windows. */
function facadeTexture(base: string, glass: string, lit: string, cols: number, rows: number, seed: number): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, 256, 256);
  const rand = mulberry32(seed);

  // subtle stone banding
  for (let i = 0; i < 8; i++) {
    ctx.fillStyle = `rgba(0,0,0,${i % 2 === 0 ? 0.03 : 0.015})`;
    ctx.fillRect(0, (i / 8) * 256, 256, 4);
  }

  const padX = 12;
  const padY = 12;
  const cw = (256 - padX * 2) / cols;
  const ch = (256 - padY * 2) / rows;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const x = padX + c * cw + cw * 0.18;
      const y = padY + r * ch + ch * 0.2;
      const w = cw * 0.64;
      const h = ch * 0.58;
      // stone surround
      ctx.fillStyle = "rgba(0,0,0,0.14)";
      ctx.fillRect(x - 2, y - 2, w + 4, h + 4);
      // glass with vertical sky reflection
      const g = ctx.createLinearGradient(x, y, x, y + h);
      const pick = rand();
      if (pick > 0.8) {
        g.addColorStop(0, lit);
        g.addColorStop(1, "#8a5a2c");
      } else if (pick > 0.3) {
        g.addColorStop(0, "#3c4c58");
        g.addColorStop(0.55, glass);
        g.addColorStop(1, "#1a232b");
      } else {
        g.addColorStop(0, "#2a3742");
        g.addColorStop(1, "#131a20");
      }
      ctx.fillStyle = g;
      ctx.fillRect(x, y, w, h);
      // mullions
      ctx.fillStyle = "rgba(20, 16, 14, 0.55)";
      ctx.fillRect(x + w / 2 - 0.8, y, 1.6, h);
      ctx.fillRect(x, y + h / 2 - 0.8, w, 1.6);
      // sill
      ctx.fillStyle = "rgba(255, 240, 215, 0.22)";
      ctx.fillRect(x - 2, y + h + 1, w + 4, 1.6);
    }
    // floor cornice line
    ctx.fillStyle = "rgba(30, 24, 20, 0.16)";
    ctx.fillRect(0, padY + r * ch, 256, 1.4);
  }
  // roof cornice
  ctx.fillStyle = "rgba(40, 30, 24, 0.35)";
  ctx.fillRect(0, 0, 256, 7);
  ctx.fillStyle = "rgba(255, 236, 205, 0.35)";
  ctx.fillRect(0, 7, 256, 2);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function groundTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#27301f";
  ctx.fillRect(0, 0, 512, 512);
  const rand = mulberry32(31);
  for (let i = 0; i < 7000; i++) {
    const x = rand() * 512;
    const y = rand() * 512;
    const g = 30 + Math.floor(rand() * 34);
    ctx.fillStyle = `rgba(${g + 14}, ${g + 24}, ${g - 6}, ${0.18 + rand() * 0.3})`;
    ctx.fillRect(x, y, 1 + rand() * 2, 1 + rand() * 2);
  }
  // faint meadow patches
  for (let i = 0; i < 22; i++) {
    const x = rand() * 512;
    const y = rand() * 512;
    const r = 24 + rand() * 46;
    const c = ctx.createRadialGradient(x, y, 2, x, y, r);
    c.addColorStop(0, rand() > 0.5 ? "rgba(74, 86, 48, 0.28)" : "rgba(28, 38, 24, 0.3)");
    c.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = c;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(9, 9);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

type BuildingSpec = {
  x: number; z: number; w: number; d: number; h: number;
  base: string; roof: string; glass?: string; lit?: string;
  cols: number; rows: number; rot?: number;
  tower?: boolean; dome?: boolean; colonnade?: boolean; pitched?: boolean; windmill?: string;
};

const BUILDINGS: BuildingSpec[] = [
  // central ceremonial hall with clock tower + dome
  { x: 0, z: 0, w: 7.4, d: 5.0, h: 4.4, base: "#d8c7a8", roof: "#3d3a44", glass: "#2c3944", lit: "#ffcf8a", cols: 9, rows: 4, tower: true, dome: true, colonnade: true },
  // academic wings left and right of the hall
  { x: -10.4, z: 2.4, w: 8.6, d: 4.2, h: 3.4, base: "#cbb795", roof: "#4a3a38", glass: "#2b3842", lit: "#ffc87e", cols: 10, rows: 3, colonnade: true },
  { x: 10.6, z: 2.6, w: 8.4, d: 4.0, h: 3.6, base: "#d3c1a2", roof: "#3f3a40", glass: "#2b3842", lit: "#ffc87e", cols: 10, rows: 3 },
  // library wing (set back left)
  { x: -11.5, z: -8.5, w: 7.0, d: 4.6, h: 4.6, base: "#c3b08e", roof: "#5a4636", glass: "#2a3640", lit: "#ffce88", cols: 8, rows: 5, pitched: true },
  // engineering block (back right)
  { x: 10.8, z: -8.0, w: 8.0, d: 4.8, h: 4.0, base: "#b8a98c", roof: "#35353e", glass: "#26343e", lit: "#ffd39a", cols: 9, rows: 4 },
  // auditorium (front right) with curved roof impression
  { x: 13.0, z: 11.5, w: 6.4, d: 5.2, h: 2.6, base: "#c9b493", roof: "#6b2a34", glass: "#2a343e", lit: "#ffcb8c", cols: 7, rows: 2, rot: -0.18 },
  // cafeteria / student commons (front left)
  { x: -12.6, z: 12.2, w: 6.2, d: 4.4, h: 2.4, base: "#d5c3a4", roof: "#8d6a3c", glass: "#2d3a44", lit: "#ffd79e", cols: 7, rows: 2, rot: 0.14 },
  // observatory tower (far left back)
  { x: -19.0, z: -4.0, w: 2.0, d: 2.0, h: 6.6, base: "#beab89", roof: "#3a3f52", glass: "#24313b", lit: "#ffd08e", cols: 2, rows: 7, tower: true },
  // gatehouse at the front
  { x: 0.4, z: 14.6, w: 2.6, d: 1.8, h: 2.0, base: "#cdb997", roof: "#3d3a44", glass: "#2a3742", lit: "#ffcb8c", cols: 3, rows: 2 },
  // small pavilion by the pond
  { x: -4.6, z: 10.6, w: 2.0, d: 2.0, h: 1.7, base: "#d9c8aa", roof: "#7c2a35", glass: "#2a3742", lit: "#ffd29a", cols: 2, rows: 2 },
];

function MaquetteFallback() {
  const SX = 15.5, SY = 8.5, SYH = 17, CX = 320, CY = 260;
  const pt = (x: number, y: number, z: number): [number, number] => [CX + (x - z) * SX, CY + (x + z) * SY - y * SYH];
  const poly = (points: [number, number][]) => points.map((p) => `${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(" ");
  const box = (b: BuildingSpec, i: number) => {
    const { x, z, w, d, h } = b;
    const top: [number, number][] = [pt(x - w, h, z - d), pt(x + w, h, z - d), pt(x + w, h, z + d), pt(x - w, h, z + d)];
    const right: [number, number][] = [pt(x + w, 0, z - d), pt(x + w, h, z - d), pt(x + w, h, z + d), pt(x + w, 0, z + d)];
    const front: [number, number][] = [pt(x - w, 0, z + d), pt(x - w, h, z + d), pt(x + w, h, z + d), pt(x + w, 0, z + d)];
    return (
      <g key={i} stroke="#2a1c14" strokeWidth="0.7" strokeLinejoin="round">
        <polygon points={poly(right)} fill="#8a6f52" />
        <polygon points={poly(front)} fill="#b99a72" />
        <polygon points={poly(top)} fill={b.roof === "#6b2a34" ? "#7c2a35" : "#e0cda8"} />
        {Array.from({ length: 3 }).map((_, k) => {
          const wy = ((k + 1) / 4) * h;
          const a = pt(x + w, wy, z - d * 0.7);
          const c = pt(x + w, wy, z + d * 0.7);
          return <line key={k} x1={a[0]} y1={a[1]} x2={c[0]} y2={c[1]} stroke="#ffcf8a" strokeWidth="1.1" opacity="0.65" />;
        })}
      </g>
    );
  };
  return (
    <div className="fallback-atmosphere">
      <svg viewBox="0 0 640 480" className="fallback-svg" aria-hidden="true">
        <rect width="640" height="480" fill="url(#sky)" />
        <defs>
          <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#1c1926" />
            <stop offset="0.6" stopColor="#6b2a33" />
            <stop offset="1" stopColor="#d99a5a" />
          </linearGradient>
        </defs>
        <circle cx="520" cy="150" r="34" fill="#ffe0a8" opacity="0.9" />
        <ellipse cx="320" cy="350" rx="300" ry="120" fill="#1d2418" />
        <ellipse cx="320" cy="340" rx="270" ry="104" fill="#2c3522" />
        {[...BUILDINGS].sort((a, b) => (a.x + a.z) - (b.x + b.z)).map(box)}
        <line x1={pt(0, 4.4, 0)[0]} y1={pt(0, 4.4, 0)[1]} x2={pt(0, 8.4, 0)[0]} y2={pt(0, 8.4, 0)[1]} stroke="#e0cda8" strokeWidth="12" />
        <circle cx={pt(0, 9.2, 0)[0]} cy={pt(0, 9.2, 0)[1]} r="12" fill="#7c2a35" />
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
    if (!webglAvailable()) { setFailed(true); return; }

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: "high-performance" });
    } catch { setFailed(true); return; }
    setFailed(false);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, variant === "intro" ? 1.8 : 1.6));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = variant === "intro" ? 1.12 : 1.06;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    host.appendChild(renderer.domElement);

    const disposables: { dispose: () => void }[] = [];
    const track = <T extends { dispose: () => void }>(item: T): T => { disposables.push(item); return item; };

    const rand = mulberry32(4017);
    const scene = new THREE.Scene();
    const sky = track(skyTexture("#141320", "#3d2034", "#b35f3d", "#e8a25f", 730));
    scene.background = sky;
    scene.fog = new THREE.FogExp2(variant === "intro" ? 0x3a2530 : 0x2a1e24, variant === "intro" ? 0.0085 : 0.0125);

    const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 420);

    // ---- golden-hour lighting
    scene.add(new THREE.HemisphereLight(0xffe2bd, 0x1f2028, 0.85));
    scene.add(new THREE.AmbientLight(0xffd9b0, 0.22));
    const sun = new THREE.DirectionalLight(0xffc07a, 3.1);
    sun.position.set(-42, 21, -34);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.camera.near = 1;
    sun.shadow.camera.far = 140;
    sun.shadow.camera.left = -44;
    sun.shadow.camera.right = 44;
    sun.shadow.camera.top = 44;
    sun.shadow.camera.bottom = -44;
    sun.shadow.bias = -0.0006;
    sun.shadow.radius = 4;
    scene.add(sun);
    // cool sky fill from the opposite side
    const fill = new THREE.DirectionalLight(0x8ea6d8, 0.55);
    fill.position.set(34, 18, 36);
    scene.add(fill);
    // low warm rim
    const rim = new THREE.DirectionalLight(0xff9d6a, 0.65);
    rim.position.set(8, 6, -40);
    scene.add(rim);

    const world = new THREE.Group();
    scene.add(world);

    // ---- terrain: meadow with a formal central campus lawn
    const groundMat = track(new THREE.MeshStandardMaterial({ map: track(groundTexture()), roughness: 1 }));
    const ground = new THREE.Mesh(track(new THREE.PlaneGeometry(220, 220)), groundMat);
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    world.add(ground);

    // lawn / plaza pads
    const lawnMat = track(new THREE.MeshStandardMaterial({ color: 0x3b4a2c, roughness: 1 }));
    const plazaMat = track(new THREE.MeshStandardMaterial({ color: 0x9d8a70, roughness: 0.92 }));
    const lawn = new THREE.Mesh(track(new THREE.PlaneGeometry(34, 26)), lawnMat);
    lawn.rotation.x = -Math.PI / 2;
    lawn.position.set(0, 0.02, 2);
    lawn.receiveShadow = true;
    world.add(lawn);

    const plaza = new THREE.Mesh(track(new THREE.CircleGeometry(11.5, 64)), plazaMat);
    plaza.rotation.x = -Math.PI / 2;
    plaza.position.set(0, 0.035, 8);
    plaza.receiveShadow = true;
    world.add(plaza);
    const plazaRing = new THREE.Mesh(
      track(new THREE.RingGeometry(11.5, 12.1, 64)),
      track(new THREE.MeshStandardMaterial({ color: 0xb99d74, roughness: 0.85 })),
    );
    plazaRing.rotation.x = -Math.PI / 2;
    plazaRing.position.set(0, 0.045, 8);
    world.add(plazaRing);

    // ---- roads: a ring boulevard plus avenues
    const roadMat = track(new THREE.MeshStandardMaterial({ color: 0x2b2b31, roughness: 0.82 }));
    const laneMat = track(new THREE.MeshBasicMaterial({ color: 0xd9b57c, transparent: true, opacity: 0.55 }));
    const ringRoad = new THREE.Mesh(track(new THREE.RingGeometry(23.5, 28.2, 96)), roadMat);
    ringRoad.rotation.x = -Math.PI / 2;
    ringRoad.position.set(0, 0.04, 2);
    ringRoad.receiveShadow = true;
    world.add(ringRoad);
    const ringLine = new THREE.Mesh(track(new THREE.RingGeometry(25.75, 25.95, 96)), laneMat);
    ringLine.rotation.x = -Math.PI / 2;
    ringLine.position.set(0, 0.055, 2);
    world.add(ringLine);
    const avenue = (x: number, z: number, w: number, d: number) => {
      const m = new THREE.Mesh(track(new THREE.BoxGeometry(w, 0.06, d)), roadMat);
      m.position.set(x, 0.02, z);
      m.receiveShadow = true;
      world.add(m);
    };
    avenue(0, 20, 5.2, 26);
    avenue(0, -19, 4.6, 28);
    avenue(-19, 2, 10, 4.2);
    avenue(19, 2, 10, 4.2);
    // dashed centre markings on the front avenue
    for (let i = 0; i < 12; i++) {
      const dash = new THREE.Mesh(track(new THREE.BoxGeometry(0.16, 0.012, 1.1)), laneMat);
      dash.position.set(0, 0.062, 10 + i * 2.1);
      world.add(dash);
    }
    // zebra crossing near the gatehouse
    for (let i = 0; i < 6; i++) {
      const stripe = new THREE.Mesh(track(new THREE.BoxGeometry(0.5, 0.012, 2.6)), laneMat);
      stripe.position.set(-2.1 + i * 0.84, 0.064, 16.2);
      world.add(stripe);
    }

    // ---- reflecting pond with stone rim (front left garden)
    const pond = new THREE.Mesh(
      track(new THREE.CircleGeometry(3.6, 56)),
      track(new THREE.MeshStandardMaterial({ color: 0x1d3c4a, roughness: 0.12, metalness: 0.72, envMapIntensity: 1.1 })),
    );
    pond.rotation.x = -Math.PI / 2;
    pond.scale.set(1.35, 0.82, 1);
    pond.position.set(-7.2, 0.065, 7.6);
    world.add(pond);
    const pondRim = new THREE.Mesh(
      track(new THREE.RingGeometry(3.6, 3.85, 56)),
      track(new THREE.MeshStandardMaterial({ color: 0xbfa987, roughness: 0.9 })),
    );
    pondRim.rotation.x = -Math.PI / 2;
    pondRim.scale.set(1.35, 0.82, 1);
    pondRim.position.set(-7.2, 0.07, 7.6);
    world.add(pondRim);
    // fountain jet
    const jetMat = track(new THREE.MeshBasicMaterial({ color: 0xe7d5b4, transparent: true, opacity: 0.45 }));
    const jet = new THREE.Mesh(track(new THREE.CylinderGeometry(0.04, 0.1, 1.5, 8)), jetMat);
    jet.position.set(-7.2, 0.8, 7.6);
    world.add(jet);
    const basin = new THREE.Mesh(
      track(new THREE.CylinderGeometry(0.55, 0.7, 0.28, 20)),
      track(new THREE.MeshStandardMaterial({ color: 0xd6c2a0, roughness: 0.85 })),
    );
    basin.position.set(-7.2, 0.2, 7.6);
    basin.castShadow = true;
    world.add(basin);

    // hedged parterre gardens beside the pond
    const hedgeMat = track(new THREE.MeshStandardMaterial({ color: 0x2f4426, roughness: 1 }));
    const hedgeLayout: [number, number, number, number][] = [
      [-13.2, 7.4, 0.6, 5.4], [-10.8, 4.8, 4.4, 0.6], [-10.8, 10.2, 4.4, 0.6],
      [8.6, 7.2, 0.6, 4.8], [11.0, 4.8, 4.2, 0.6], [11.0, 9.8, 4.2, 0.6],
    ];
    hedgeLayout.forEach(([x, z, w, d]) => {
      const h = new THREE.Mesh(track(new THREE.BoxGeometry(w, 0.55, d)), hedgeMat);
      h.position.set(x, 0.3, z);
      h.castShadow = true;
      h.receiveShadow = true;
      world.add(h);
    });

    // ---- buildings
    const pickMaterials: THREE.Material[] = [];
    const emissiveLamps: { mesh: THREE.Mesh; phase: number }[] = [];

    const addBox = (parent: THREE.Object3D, w: number, h: number, d: number, mat: THREE.Material | THREE.Material[], x: number, y: number, z: number, cast = true) => {
      const mesh = new THREE.Mesh(track(new THREE.BoxGeometry(w, h, d)), mat as any);
      mesh.position.set(x, y, z);
      mesh.castShadow = cast;
      mesh.receiveShadow = true;
      parent.add(mesh);
      return mesh;
    };

    const addColonnade = (parent: THREE.Object3D, width: number, depth: number, height: number, zFront: number, stoneMat: THREE.Material) => {
      const cols = Math.max(3, Math.round(width / 1.1));
      const colGeo = track(new THREE.CylinderGeometry(0.1, 0.12, height, 10));
      for (let i = 0; i < cols; i++) {
        const cx = -width / 2 + (i / (cols - 1)) * width;
        const col = new THREE.Mesh(colGeo, stoneMat);
        col.position.set(cx, height / 2, zFront + depth * 0.42);
        col.castShadow = true;
        parent.add(col);
      }
      addBox(parent, width + 0.35, 0.18, depth * 0.62, stoneMat, 0, height + 0.09, zFront + depth * 0.4);
      addBox(parent, width + 0.2, 0.12, depth * 0.55, stoneMat, 0, 0.06, zFront + depth * 0.4);
    };

    BUILDINGS.forEach((b, index) => {
      const group = new THREE.Group();
      group.position.set(b.x, 0, b.z);
      if (b.rot) group.rotation.y = b.rot;

      const stoneMat = track(new THREE.MeshStandardMaterial({ color: new THREE.Color(b.base), roughness: 0.86 }));
      const tex = track(facadeTexture(b.base, b.glass || "#2c3944", b.lit || "#ffce8a", b.cols, b.rows, 500 + index * 23));
      const facade = track(new THREE.MeshStandardMaterial({ map: tex, roughness: 0.82 }));
      const roofMat = track(new THREE.MeshStandardMaterial({ color: new THREE.Color(b.roof), roughness: 0.7, metalness: b.dome ? 0.35 : 0.08 }));

      const body = addBox(group, b.w, b.h, b.d, [facade, facade, roofMat, roofMat, facade, facade], 0, b.h / 2 + 0.02, 0);
      body.userData.building = b;

      // plinth
      addBox(group, b.w + 0.45, 0.34, b.d + 0.45, stoneMat, 0, 0.17, 0);
      // string course / cornice
      addBox(group, b.w + 0.3, 0.16, b.d + 0.3, stoneMat, 0, b.h + 0.04, 0);
      addBox(group, b.w + 0.14, 0.12, b.d + 0.14, roofMat, 0, b.h + 0.2, 0);

      // entrance portico + steps
      const doorW = Math.min(2.4, b.w * 0.34);
      addBox(group, doorW, 1.5, 0.16, track(new THREE.MeshStandardMaterial({ color: 0x2b1c16, roughness: 0.6 })), 0, 0.78, b.d / 2 + 0.08);
      addBox(group, doorW * 1.15, 0.12, 0.3, stoneMat, 0, 1.58, b.d / 2 + 0.18);
      addBox(group, doorW * 1.5, 0.1, 0.5, stoneMat, 0, 0.05, b.d / 2 + 0.55);
      addBox(group, doorW * 1.3, 0.08, 0.4, stoneMat, 0, 0.13, b.d / 2 + 0.4);
      if (b.colonnade) addColonnade(group, Math.min(b.w * 0.62, 5.4), 0.9, b.h * 0.72, b.d / 2, stoneMat);

      // rooftop parapets and details
      addBox(group, b.w * 0.28, 0.36, b.d * 0.24, track(new THREE.MeshStandardMaterial({ color: 0x6d655c, roughness: 0.7, metalness: 0.4 })), -b.w * 0.22, b.h + 0.42, -b.d * 0.15);
      addBox(group, b.w * 0.16, 0.24, b.d * 0.18, track(new THREE.MeshStandardMaterial({ color: 0x5c554e, roughness: 0.7, metalness: 0.4 })), b.w * 0.25, b.h + 0.36, -b.d * 0.2);

      if (b.pitched) {
        const roofH = 1.5;
        const roof = new THREE.Mesh(track(new THREE.ConeGeometry(Math.max(b.w, b.d) * 0.68, roofH, 4)), roofMat);
        roof.rotation.y = Math.PI / 4;
        roof.scale.set(b.w / Math.max(b.w, b.d), 1, b.d / Math.max(b.w, b.d));
        roof.position.y = b.h + 0.2 + roofH / 2;
        roof.castShadow = true;
        group.add(roof);
      }

      if (b.tower) {
        const towerH = b.w < 3 ? 2.2 : 3.6;
        const tw = b.w < 3 ? 1.7 : 3.0;
        const towerTex = track(facadeTexture(b.base, b.glass || "#2c3944", b.lit || "#ffce8a", 3, 4, 800 + index));
        const towerMat = track(new THREE.MeshStandardMaterial({ map: towerTex, roughness: 0.82 }));
        addBox(group, tw, towerH, tw, [towerMat, towerMat, roofMat, roofMat, towerMat, towerMat], 0, b.h + 0.2 + towerH / 2, 0);
        addBox(group, tw + 0.3, 0.16, tw + 0.3, stoneMat, 0, b.h + 0.2 + towerH, 0);
        // clock faces (emissive ivory dials)
        const clockMat = track(new THREE.MeshBasicMaterial({ color: 0xf6e7c4 }));
        const handMat = track(new THREE.MeshBasicMaterial({ color: 0x2a1c16 }));
        const dialZ = tw / 2 + 0.02;
        const dial = new THREE.Mesh(track(new THREE.CircleGeometry(tw * 0.3, 24)), clockMat);
        dial.position.set(0, b.h + 0.2 + towerH * 0.72, dialZ);
        group.add(dial);
        const hand1 = new THREE.Mesh(track(new THREE.BoxGeometry(0.05, tw * 0.22, 0.02)), handMat);
        hand1.position.set(0.02, b.h + 0.2 + towerH * 0.72 + tw * 0.08, dialZ + 0.02);
        group.add(hand1);
        const hand2 = new THREE.Mesh(track(new THREE.BoxGeometry(tw * 0.18, 0.05, 0.02)), handMat);
        hand2.position.set(tw * 0.07, b.h + 0.2 + towerH * 0.72, dialZ + 0.02);
        group.add(hand2);
        // lantern/spire
        const spire = new THREE.Mesh(track(new THREE.ConeGeometry(tw * 0.42, 1.5, 4)), roofMat);
        spire.rotation.y = Math.PI / 4;
        spire.position.y = b.h + 0.2 + towerH + 0.95;
        spire.castShadow = true;
        group.add(spire);
        const finial = new THREE.Mesh(track(new THREE.SphereGeometry(0.12, 12, 10)), track(new THREE.MeshStandardMaterial({ color: 0xe3c588, roughness: 0.3, metalness: 0.85 })));
        finial.position.y = b.h + 0.2 + towerH + 1.74;
        group.add(finial);
        // flag
        const pole = new THREE.Mesh(track(new THREE.CylinderGeometry(0.03, 0.03, 1.1, 6)), roofMat);
        pole.position.set(0, b.h + 0.2 + towerH + 2.2, 0);
        group.add(pole);
        const flag = addBox(group, 0.75, 0.44, 0.03, track(new THREE.MeshStandardMaterial({ color: 0x7c2334, roughness: 0.8, side: THREE.DoubleSide })), 0.4, b.h + 0.2 + towerH + 2.5, 0);
        flag.userData.flag = true;
      }

      if (b.dome) {
        const domeMat = track(new THREE.MeshStandardMaterial({ color: 0x5f6a5c, roughness: 0.45, metalness: 0.55 }));
        const dome = new THREE.Mesh(track(new THREE.SphereGeometry(b.w * 0.24, 26, 16, 0, Math.PI * 2, 0, Math.PI / 2)), domeMat);
        dome.scale.set(1, 0.85, 1);
        dome.position.set(0, b.h + 0.2, -b.d * 0.24);
        dome.castShadow = true;
        group.add(dome);
        const drum = new THREE.Mesh(track(new THREE.CylinderGeometry(b.w * 0.245, b.w * 0.25, 0.55, 28)), stoneMat);
        drum.position.set(0, b.h + 0.45, -b.d * 0.24);
        group.add(drum);
      }

      // warm window spill from entrances
      const doorGlow = new THREE.PointLight(0xffb46a, 1.4, 7, 2);
      doorGlow.position.set(0, 1.4, b.d / 2 + 0.7);
      group.add(doorGlow);

      // projecting balconies on taller blocks
      if (b.rows >= 4 && b.w >= 6) {
        for (let f = 1; f < b.rows - 1; f++) {
          addBox(group, b.w * 0.5, 0.07, 0.3, stoneMat, 0, (f / b.rows) * b.h, b.d / 2 + 0.16);
        }
      }

      world.add(group);
      pickMaterials.push(facade);
    });

    // ---- trees: mature round, conical and cypress-like clusters
    const trunkMat = track(new THREE.MeshStandardMaterial({ color: 0x4a382a, roughness: 1 }));
    const leafMats = [0x2c4026, 0x3a5230, 0x24361f, 0x455a32, 0x314a2a, 0x4f5a2c].map((c) => track(new THREE.MeshStandardMaterial({ color: c, roughness: 0.95 })));
    const treePositions: [number, number][] = [];
    // formal avenue rows along the front drive
    for (let i = 0; i < 6; i++) {
      treePositions.push([-5.6, 3.2 + i * 3.1]);
      treePositions.push([5.6, 3.2 + i * 3.1]);
    }
    // ring boulevard trees
    for (let i = 0; i < 54; i++) {
      const a = (i / 54) * Math.PI * 2;
      const under = 19.5 + rand() * 1.6;
      const x = Math.cos(a) * under;
      const z = Math.sin(a) * under + 2;
      if (Math.abs(x) < 4.4 && Math.abs(z - 2) > 16) continue;
      treePositions.push([x, z]);
    }
    // park clusters
    for (let i = 0; i < 46; i++) {
      const x = -36 + rand() * 72;
      const z = -32 + rand() * 58;
      if (Math.abs(x) < 22 && z > -15 && z < 18) continue;
      treePositions.push([x, z]);
    }
    treePositions.forEach(([x, z], i) => {
      const size = 0.52 + rand() * 0.5;
      const trunk = new THREE.Mesh(track(new THREE.CylinderGeometry(0.07 * size, 0.11 * size, 0.95 * size, 6)), trunkMat);
      trunk.position.set(x, 0.47 * size, z);
      trunk.castShadow = true;
      world.add(trunk);
      const kind = i % 4;
      const mat = leafMats[i % leafMats.length];
      if (kind === 0) {
        const crown = new THREE.Mesh(track(new THREE.IcosahedronGeometry(size * 1.05, 1)), mat);
        crown.scale.set(1, 1.15, 1);
        crown.position.set(x, 0.95 * size + size * 0.9, z);
        crown.castShadow = true;
        world.add(crown);
      } else if (kind === 1) {
        const crown = new THREE.Mesh(track(new THREE.ConeGeometry(size * 0.8, size * 2.7, 8)), mat);
        crown.position.set(x, 0.85 * size + size * 1.35, z);
        crown.castShadow = true;
        world.add(crown);
      } else if (kind === 2) {
        const crown = new THREE.Mesh(track(new THREE.SphereGeometry(size * 0.9, 10, 8)), mat);
        crown.position.set(x, 0.95 * size + size * 0.85, z);
        crown.castShadow = true;
        world.add(crown);
        const crown2 = new THREE.Mesh(track(new THREE.SphereGeometry(size * 0.62, 9, 7)), leafMats[(i + 2) % leafMats.length]);
        crown2.position.set(x + size * 0.55, 0.95 * size + size * 0.55, z + size * 0.2);
        crown2.castShadow = true;
        world.add(crown2);
      } else {
        const crown = new THREE.Mesh(track(new THREE.DodecahedronGeometry(size * 1.0, 0)), mat);
        crown.position.set(x, 0.95 * size + size * 0.9, z);
        crown.castShadow = true;
        world.add(crown);
      }
    });

    // ---- historic lamp posts around plaza and front avenue
    const lampPoleMat = track(new THREE.MeshStandardMaterial({ color: 0x1e1c1e, metalness: 0.7, roughness: 0.5 }));
    const lampGlowMat = track(new THREE.MeshBasicMaterial({ color: 0xffd69a }));
    const lampPositions: [number, number][] = [];
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2;
      lampPositions.push([Math.cos(a) * 12.3, Math.sin(a) * 12.3 + 8]);
    }
    for (let i = 0; i < 5; i++) {
      lampPositions.push([-3.4, 5.4 + i * 4.2]);
      lampPositions.push([3.4, 5.4 + i * 4.2]);
    }
    const glowGeo = track(new THREE.SphereGeometry(0.15, 10, 8));
    lampPositions.forEach(([x, z], i) => {
      const pole = new THREE.Mesh(track(new THREE.CylinderGeometry(0.045, 0.07, 2.5, 7)), lampPoleMat);
      pole.position.set(x, 1.25, z);
      pole.castShadow = true;
      world.add(pole);
      const arm = new THREE.Mesh(track(new THREE.BoxGeometry(0.36, 0.05, 0.05)), lampPoleMat);
      arm.position.set(x + 0.15, 2.5, z);
      world.add(arm);
      const bulb = new THREE.Mesh(glowGeo, lampGlowMat);
      bulb.position.set(x + 0.3, 2.42, z);
      world.add(bulb);
      emissiveLamps.push({ mesh: bulb, phase: i * 0.7 });
      if (i % 2 === 0) {
        const pl = new THREE.PointLight(0xffb874, 1.5, 8, 2);
        pl.position.set(x + 0.3, 2.4, z);
        world.add(pl);
      }
    });

    // ---- benches and low stone walls near the plaza
    const benchMat = track(new THREE.MeshStandardMaterial({ color: 0x4a3627, roughness: 0.9 }));
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + 0.3;
      const bx = Math.cos(a) * 10.4;
      const bz = Math.sin(a) * 10.4 + 8;
      const bench = new THREE.Mesh(track(new THREE.BoxGeometry(1.2, 0.1, 0.36)), benchMat);
      bench.position.set(bx, 0.34, bz);
      bench.rotation.y = -a + Math.PI / 2;
      bench.castShadow = true;
      world.add(bench);
    }

    // ---- drifting warm dust / pollen motes
    const moteCount = 130;
    const motePos = new Float32Array(moteCount * 3);
    const moteSpeed = new Float32Array(moteCount);
    for (let i = 0; i < moteCount; i++) {
      motePos[i * 3] = -34 + rand() * 68;
      motePos[i * 3 + 1] = 0.4 + rand() * 12;
      motePos[i * 3 + 2] = -30 + rand() * 60;
      moteSpeed[i] = 0.08 + rand() * 0.2;
    }
    const moteGeo = track(new THREE.BufferGeometry());
    moteGeo.setAttribute("position", new THREE.BufferAttribute(motePos, 3));
    const motes = new THREE.Points(moteGeo, track(new THREE.PointsMaterial({ color: 0xffd8a0, size: 0.09, transparent: true, opacity: 0.5, depthWrite: false })));
    world.add(motes);

    // dramatic shadowed foreground framing: a few cypress at the corners
    const cypressMat = track(new THREE.MeshStandardMaterial({ color: 0x20301c, roughness: 1 }));
    [[-19.5, 17.5], [19.5, 17.5], [-24, -16], [24, -16]].forEach(([x, z]) => {
      const t = new THREE.Mesh(track(new THREE.ConeGeometry(1.1, 5.8, 8)), cypressMat);
      t.position.set(x, 2.9, z);
      t.castShadow = true;
      world.add(t);
    });

    /* ---------------------------------------------------- camera behaviours */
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
    document.addEventListener("visibilitychange", onVisibility);

    let rafId = 0;
    let elapsed = 0;
    let last = performance.now();
    let alive = true;

    const target = new THREE.Vector3(0, 3.4, 1.5);
    const lookAt = new THREE.Vector3();

    const resize = () => {
      if (!alive) return;
      const w = host.clientWidth || 1;
      const h = host.clientHeight || 1;
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.render(scene, camera);
    };

    const placeCamera = (t: number) => {
      const aspect = (host.clientWidth || 1) / Math.max(1, host.clientHeight || 1);
      const narrow = aspect < 0.85;
      const wide = aspect > 1.7;
      if (variant === "intro") {
        // cinematic aerial descent: high wide establishing shot settling toward the tower
        const e = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
        const start = new THREE.Vector3(narrow ? 46 : 42, 34, narrow ? 62 : 56);
        const end = new THREE.Vector3(narrow ? 20 : 19, 10.2, narrow ? 38 : 33);
        camera.position.lerpVectors(start, end, e);
        camera.position.x += Math.sin(t * Math.PI * 0.9) * 6.5 * (1 - e * 0.35);
        camera.position.y += Math.sin(t * Math.PI) * 2.2;
        lookAt.set(0, 4.6 - e * 0.8, 0);
        camera.lookAt(lookAt);
        camera.fov = 36 - e * 2;
        camera.updateProjectionMatrix();
        return;
      }
      const base = variant === "auth"
        ? new THREE.Vector3(narrow ? 30 : 27, narrow ? 12 : 9.5, narrow ? 44 : 37)
        : new THREE.Vector3(narrow ? 34 : 31, narrow ? 19 : 17.5, narrow ? 48 : 43);
      const swing = variant === "auth" ? 0.07 : 0.09;
      camera.position.x = base.x + pointer.x * 3.4 + Math.sin(elapsed * 0.07) * 2.6;
      camera.position.y = base.y - pointer.y * 1.8 + Math.sin(elapsed * 0.16) * 0.35;
      camera.position.z = base.z + Math.cos(elapsed * 0.07) * 1.4;
      lookAt.set(target.x + pointer.x * 1.1, target.y, target.z);
      camera.lookAt(lookAt);
      world.rotation.y = Math.sin(elapsed * 0.05) * swing + pointer.x * 0.03;
    };

    const frame = (now: number) => {
      rafId = requestAnimationFrame(frame);
      if (!onScreen || !pageVisible) { last = now; return; }
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      elapsed += dt;
      pointer.x += (pointer.tx - pointer.x) * 0.035;
      pointer.y += (pointer.ty - pointer.y) * 0.035;

      const introDuration = 7.2;
      const t = reduced ? 0.85 : variant === "intro" ? Math.min(1, elapsed / introDuration) : 0;
      placeCamera(t);

      // pond shimmer
      const mat = pond.material as THREE.MeshStandardMaterial;
      mat.roughness = 0.1 + Math.sin(elapsed * 0.9) * 0.03;

      // lamp twinkle
      emissiveLamps.forEach(({ phase }) => {
        const s = 0.9 + Math.sin(elapsed * 1.6 + phase) * 0.12;
        // keep bulbs steady; just animate the jet
      });

      // dust drift
      const pos = moteGeo.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < moteCount; i++) {
        let y = pos.getY(i) + moteSpeed[i] * dt;
        let x = pos.getX(i) + Math.sin(elapsed * 0.2 + i) * 0.003;
        if (y > 12.6) y = 0.4;
        if (x > 34) x = -34;
        pos.setXY(i, x, y);
      }
      pos.needsUpdate = true;
      jet.scale.y = 0.85 + Math.sin(elapsed * 3.2) * 0.14;

      // flag flutter
      world.traverse((o) => {
        if (o.userData?.flag) o.rotation.y = Math.sin(elapsed * 3.1) * 0.22;
      });

      renderer.render(scene, camera);
    };

    window.addEventListener("pointermove", onPointer, { passive: true });
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(resize) : null;
    ro?.observe(host);
    resize();

    if (!reduced && variant !== "intro") {
      rafId = requestAnimationFrame(frame);
    } else if (variant === "intro" && !reduced) {
      // intro always runs its flythrough; reduced-motion users get a still frame
      rafId = requestAnimationFrame(frame);
    } else {
      placeCamera(0.85);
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
      sky.dispose();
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
