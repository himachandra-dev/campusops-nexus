import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { CSS2DRenderer, CSS2DObject } from "three/examples/jsm/renderers/CSS2DRenderer.js";
import {
  AlertTriangle, Building2, Cloud, CloudFog, CloudRain, ChevronDown, Hand, Maximize, Moon,
  MousePointer, RotateCcw, ShieldCheck, Sun, Sunrise, X, ZoomIn, ZoomOut, RefreshCw,
} from "lucide-react";

type Building = {
  name: string;
  code: string;
  x: number;
  z: number;
  w: number;
  d: number;
  h: number;
  floors: number;
  cols: number;
  rows: number;
  base: string;
  glass: string;
  roof: string;
  accent: string;
  dome?: boolean;
  tower?: boolean;
  rot?: number;
};

const BUILDINGS: Building[] = [
  { name: "Admin Building", code: "ADM", x: 0, z: 0, w: 9.0, d: 6.4, h: 6.2, floors: 5, cols: 9, rows: 5, base: "#d8c7a8", glass: "#2c3944", roof: "#3d3a44", accent: "#c9a35e", tower: true, dome: true },
  { name: "Innovation Hub", code: "IC", x: -10.5, z: 8.5, w: 6.6, d: 5.0, h: 5.4, floors: 5, cols: 6, rows: 4, base: "#c9b493", glass: "#26323c", roof: "#5b2733", accent: "#e2603f", rot: 0.12 },
  { name: "Library", code: "LIB", x: -16.5, z: -4.5, w: 7.0, d: 5.0, h: 5.2, floors: 4, cols: 7, rows: 4, base: "#c3b08e", glass: "#2a3640", roof: "#5a4636", accent: "#e3c588" },
  { name: "Engineering Block", code: "ENG", x: 14.0, z: -5.0, w: 8.2, d: 5.2, h: 6.4, floors: 6, cols: 8, rows: 5, base: "#b8a98c", glass: "#26343e", roof: "#35353e", accent: "#e3c588" },
  { name: "Auditorium", code: "AUD", x: 15.0, z: 10.5, w: 7.2, d: 5.8, h: 3.4, floors: 2, cols: 7, rows: 2, base: "#c9b493", glass: "#2a343e", roof: "#6b2a34", accent: "#e2603f", rot: -0.2 },
  { name: "Cafeteria", code: "CAF", x: -13.5, z: -14.0, w: 6.4, d: 4.6, h: 3.0, floors: 2, cols: 6, rows: 2, base: "#d5c3a4", glass: "#2d3a44", roof: "#8d6a3c", accent: "#d8f26b" },
  { name: "Student Plaza", code: "SP", x: 1.2, z: 13.5, w: 5.2, d: 3.8, h: 2.4, floors: 2, cols: 5, rows: 2, base: "#d9c8aa", glass: "#2a3742", roof: "#3d3a44", accent: "#c9a35e" },
];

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

function facadeTexture(b: Building, litWindows: boolean): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = b.base;
  ctx.fillRect(0, 0, 512, 512);
  const rand = mulberry32(b.code.length * 97 + b.cols * 13 + b.rows * 7);
  // subtle stone courses
  for (let i = 0; i < 16; i++) {
    ctx.fillStyle = `rgba(30, 22, 16, ${i % 2 ? 0.05 : 0.025})`;
    ctx.fillRect(0, (i / 16) * 512, 512, 5);
  }
  const padX = 18, padY = 18;
  const cw = (512 - padX * 2) / b.cols;
  const ch = (512 - padY * 2) / b.rows;
  for (let r = 0; r < b.rows; r++) {
    for (let c = 0; c < b.cols; c++) {
      const x = padX + c * cw + cw * 0.18;
      const y = padY + r * ch + ch * 0.2;
      const w = cw * 0.64;
      const h = ch * 0.58;
      ctx.fillStyle = "rgba(0,0,0,0.16)";
      ctx.fillRect(x - 3, y - 3, w + 6, h + 6);
      const on = litWindows && rand() > 0.42;
      const g = ctx.createLinearGradient(x, y, x, y + h);
      if (on) { g.addColorStop(0, "#ffdca4"); g.addColorStop(1, "#b0773a"); }
      else { g.addColorStop(0, "#3a4a58"); g.addColorStop(0.55, b.glass); g.addColorStop(1, "#141c23"); }
      ctx.fillStyle = g;
      ctx.fillRect(x, y, w, h);
      ctx.fillStyle = "rgba(16, 12, 10, 0.6)";
      ctx.fillRect(x + w / 2 - 1.5, y, 3, h);
      ctx.fillRect(x, y + h / 2 - 1.5, w, 3);
      ctx.fillStyle = "rgba(255, 240, 215, 0.25)";
      ctx.fillRect(x - 3, y + h + 2, w + 6, 3);
    }
    ctx.fillStyle = "rgba(26, 20, 16, 0.2)";
    ctx.fillRect(0, padY + r * ch, 512, 2.5);
  }
  ctx.fillStyle = "rgba(30, 22, 16, 0.45)";
  ctx.fillRect(0, 0, 512, 14);
  ctx.fillStyle = "rgba(255, 236, 205, 0.4)";
  ctx.fillRect(0, 14, 512, 4);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

type EnvTarget = {
  fogColor: THREE.Color; fogDensity: number;
  sunColor: THREE.Color; sunIntensity: number; sunPos: THREE.Vector3;
  hemiSky: THREE.Color; hemiGround: THREE.Color; hemiIntensity: number;
  ambient: THREE.Color; ambientIntensity: number;
  exposure: number; lampIntensity: number;
  groundColor: THREE.Color;
};

const ENV: Record<"day" | "dusk" | "night", Omit<EnvTarget, "sunPos">> = {
  day: {
    fogColor: new THREE.Color("#8fa6bd"), fogDensity: 0.0055,
    sunColor: new THREE.Color("#fff3dc"), sunIntensity: 2.4,
    hemiSky: new THREE.Color("#cfe2ff"), hemiGround: new THREE.Color("#5c5142"), hemiIntensity: 0.95,
    ambient: new THREE.Color("#ffffff"), ambientIntensity: 0.25,
    exposure: 1.0, lampIntensity: 0.35, groundColor: new THREE.Color("#8fa488"),
  },
  dusk: {
    fogColor: new THREE.Color("#7a4a44"), fogDensity: 0.0068,
    sunColor: new THREE.Color("#ffb066"), sunIntensity: 2.9,
    hemiSky: new THREE.Color("#ffd6b0"), hemiGround: new THREE.Color("#2b2028"), hemiIntensity: 0.72,
    ambient: new THREE.Color("#ffd2b0"), ambientIntensity: 0.24,
    exposure: 1.06, lampIntensity: 1.5, groundColor: new THREE.Color("#6b7c66"),
  },
  night: {
    fogColor: new THREE.Color("#0b0d16"), fogDensity: 0.0072,
    sunColor: new THREE.Color("#9db4ff"), sunIntensity: 0.55,
    hemiSky: new THREE.Color("#3c4a72"), hemiGround: new THREE.Color("#0c0b10"), hemiIntensity: 0.45,
    ambient: new THREE.Color("#4a5878"), ambientIntensity: 0.22,
    exposure: 1.12, lampIntensity: 2.1, groundColor: new THREE.Color("#5a6b60"),
  },
};

type Ctx3D = {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  controls: OrbitControls;
  labelRenderer: CSS2DRenderer;
  world: THREE.Group;
  sun: THREE.DirectionalLight;
  hemi: THREE.HemisphereLight;
  ambient: THREE.AmbientLight;
  lamps: THREE.PointLight[];
  lampBulbs: THREE.MeshBasicMaterial[];
  facadeMats: Record<string, THREE.MeshStandardMaterial[]>;
  facadeLit: Record<string, THREE.CanvasTexture>;
  facadeDim: Record<string, THREE.CanvasTexture>;
  beacons: Record<string, { mesh: THREE.Mesh; mat: THREE.MeshStandardMaterial }>;
  pins: Record<string, HTMLDivElement>;
  tween: { target: THREE.Vector3; pos: THREE.Vector3; active: boolean } | null;
  rain: THREE.Points | null;
  rainMat: THREE.PointsMaterial | null;
  env: EnvTarget;
};

export default function CampusTwin({ incidents = [], onOpenIncident }: { incidents?: any[]; onOpenIncident?: (id: number) => void }) {
  const mountRef = useRef<HTMLDivElement>(null);
  const ctxRef = useRef<Ctx3D | null>(null);
  const [selectedCode, setSelectedCode] = useState<string>("ADM");
  const [activeTool, setActiveTool] = useState<"pointer" | "pan">("pointer");
  const [isRotating, setIsRotating] = useState(false);
  const [exploreOpen, setExploreOpen] = useState(false);
  const [time, setTime] = useState<"day" | "dusk" | "night">("dusk");
  const [weather, setWeather] = useState<"clear" | "rain" | "fog">("clear");
  const onOpenRef = useRef(onOpenIncident);
  onOpenRef.current = onOpenIncident;

  const activeIncidents = useMemo(() => incidents.filter((i) => !["Resolved", "Closed", "Cancelled"].includes(i.status)), [incidents]);
  const incidentsFor = (b: Building) => activeIncidents.filter((i) => {
    const loc = String(i.location || "").toUpperCase();
    return loc.includes(b.code) || loc.includes(b.name.toUpperCase());
  });
  const liveBuildings = useMemo(() => BUILDINGS.map((b) => ({ ...b, incidents: incidentsFor(b).length })), [activeIncidents]);
  const activeSelected = liveBuildings.find((b) => b.code === selectedCode) || liveBuildings[0];
  const selectedIncidents = activeIncidents.filter((i) => {
    const loc = String(i.location || "").toUpperCase();
    return loc.includes(activeSelected.code) || loc.includes(activeSelected.name.toUpperCase());
  });

  // ---- build the 3D world once
  useEffect(() => {
    const host = mountRef.current;
    if (!host) return;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color("#3d2a2c");
    scene.fog = new THREE.FogExp2("#7a4a44", 0.0068);

    const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 420);
    camera.position.set(31, 21, 43);

    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.06;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    host.appendChild(renderer.domElement);

    const labelRenderer = new CSS2DRenderer();
    labelRenderer.domElement.style.position = "absolute";
    labelRenderer.domElement.style.top = "0px";
    labelRenderer.domElement.style.left = "0px";
    labelRenderer.domElement.style.pointerEvents = "none";
    host.appendChild(labelRenderer.domElement);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.055;
    controls.maxPolarAngle = Math.PI / 2.12;
    controls.minDistance = 11;
    controls.maxDistance = 105;
    controls.target.set(0, 2.6, 1);
    controls.autoRotateSpeed = 0.6;

    // lights
    const hemi = new THREE.HemisphereLight(0xffd6b0, 0x2b2028, 0.72);
    scene.add(hemi);
    const ambient = new THREE.AmbientLight(0xffd2b0, 0.24);
    scene.add(ambient);
    const sun = new THREE.DirectionalLight(0xffb066, 2.9);
    sun.position.set(-38, 24, -32);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.camera.near = 1;
    sun.shadow.camera.far = 140;
    sun.shadow.camera.left = -48;
    sun.shadow.camera.right = 48;
    sun.shadow.camera.top = 48;
    sun.shadow.camera.bottom = -48;
    sun.shadow.bias = -0.0006;
    sun.shadow.radius = 4;
    scene.add(sun);
    const fill = new THREE.DirectionalLight(0x9db4ff, 0.45);
    fill.position.set(34, 20, 36);
    scene.add(fill);

    const world = new THREE.Group();
    scene.add(world);

    // ground
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(230, 230), new THREE.MeshStandardMaterial({ color: 0x6b7c66, roughness: 1 }));
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    world.add(ground);

    // lawn + plaza + roads
    const lawnMat = new THREE.MeshStandardMaterial({ color: 0x4d6a44, roughness: 1 });
    const lawn = new THREE.Mesh(new THREE.PlaneGeometry(40, 30), lawnMat);
    lawn.rotation.x = -Math.PI / 2;
    lawn.position.set(0, 0.02, 2);
    lawn.receiveShadow = true;
    world.add(lawn);
    const plaza = new THREE.Mesh(new THREE.CircleGeometry(9.5, 56), new THREE.MeshStandardMaterial({ color: 0x9d8a70, roughness: 0.92 }));
    plaza.rotation.x = -Math.PI / 2;
    plaza.position.set(0, 0.04, 7.2);
    plaza.receiveShadow = true;
    world.add(plaza);
    const roadMat = new THREE.MeshStandardMaterial({ color: 0x2d2d33, roughness: 0.85 });
    const ring = new THREE.Mesh(new THREE.RingGeometry(25, 29.4, 96), roadMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(0, 0.045, 2);
    ring.receiveShadow = true;
    world.add(ring);
    const laneMat = new THREE.MeshBasicMaterial({ color: 0xd9b57c, transparent: true, opacity: 0.5 });
    const ringLine = new THREE.Mesh(new THREE.RingGeometry(27.1, 27.3, 96), laneMat);
    ringLine.rotation.x = -Math.PI / 2;
    ringLine.position.set(0, 0.06, 2);
    world.add(ringLine);
    const avenue = (x: number, z: number, w: number, d: number) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, 0.06, d), roadMat);
      m.position.set(x, 0.02, z);
      m.receiveShadow = true;
      world.add(m);
    };
    avenue(0, 19, 5.6, 26);
    avenue(0, -20, 4.8, 28);
    avenue(-20, 1, 10, 4.4);
    avenue(20, 1, 10, 4.4);
    for (let i = 0; i < 12; i++) {
      const dash = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.012, 1.1), laneMat);
      dash.position.set(0, 0.065, 9.5 + i * 2.1);
      world.add(dash);
    }

    // pond + fountain + gardens
    const pond = new THREE.Mesh(new THREE.CircleGeometry(3.2, 48), new THREE.MeshStandardMaterial({ color: 0x24485a, roughness: 0.12, metalness: 0.75 }));
    pond.rotation.x = -Math.PI / 2;
    pond.scale.set(1.3, 0.82, 1);
    pond.position.set(-6.5, 0.07, 7.2);
    world.add(pond);
    const pondRim = new THREE.Mesh(new THREE.RingGeometry(3.2, 3.45, 48), new THREE.MeshStandardMaterial({ color: 0xbfa987, roughness: 0.9 }));
    pondRim.rotation.x = -Math.PI / 2;
    pondRim.scale.set(1.3, 0.82, 1);
    pondRim.position.set(-6.5, 0.075, 7.2);
    world.add(pondRim);
    const hedgeMat = new THREE.MeshStandardMaterial({ color: 0x33492b, roughness: 1 });
    [[-13, 7.2, 0.6, 5.2], [-10.6, 4.6, 4.0, 0.6], [-10.6, 9.8, 4.0, 0.6], [8.6, 6.8, 0.6, 4.6], [10.8, 4.6, 3.8, 0.6], [10.8, 9.2, 3.8, 0.6]].forEach(([x, z, w, d]) => {
      const h = new THREE.Mesh(new THREE.BoxGeometry(w, 0.55, d), hedgeMat);
      h.position.set(x, 0.3, z);
      h.castShadow = true;
      h.receiveShadow = true;
      world.add(h);
    });

    // distant surroundings: low hills and a faint city silhouette
    const hillMat = new THREE.MeshStandardMaterial({ color: 0x3f4a44, roughness: 1 });
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2 + 0.4;
      const r = 95 + (i % 3) * 12;
      const hill = new THREE.Mesh(new THREE.ConeGeometry(22 + (i % 4) * 6, 10 + (i % 3) * 5, 6), hillMat);
      hill.position.set(Math.cos(a) * r, 2, Math.sin(a) * r + 2);
      world.add(hill);
    }

    // buildings
    const pickables: THREE.Object3D[] = [];
    const facadeMats: Ctx3D["facadeMats"] = {};
    const facadeLit: Ctx3D["facadeLit"] = {};
    const facadeDim: Ctx3D["facadeDim"] = {};
    const beacons: Ctx3D["beacons"] = {};
    const pins: Ctx3D["pins"] = {};
    const lamps: THREE.PointLight[] = [];
    const lampBulbs: THREE.MeshBasicMaterial[] = [];

    const addBox = (parent: THREE.Object3D, w: number, h: number, d: number, mat: THREE.Material | THREE.Material[], x: number, y: number, z: number) => {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat as any);
      mesh.position.set(x, y, z);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      parent.add(mesh);
      return mesh;
    };

    BUILDINGS.forEach((b) => {
      const group = new THREE.Group();
      group.position.set(b.x, 0, b.z);
      if (b.rot) group.rotation.y = b.rot;

      const dimTex = facadeTexture(b, false);
      const litTex = facadeTexture(b, true);
      facadeDim[b.code] = dimTex;
      facadeLit[b.code] = litTex;
      const mat = new THREE.MeshStandardMaterial({ map: litTex, roughness: 0.82 });
      facadeMats[b.code] = [mat];
      const stoneMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(b.base), roughness: 0.86 });
      const roofMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(b.roof), roughness: 0.65, metalness: b.dome ? 0.35 : 0.1 });

      const body = addBox(group, b.w, b.h, b.d, [mat, mat, roofMat, roofMat, mat, mat], 0, b.h / 2 + 0.02, 0);
      body.userData.building = b;
      pickables.push(body);

      addBox(group, b.w + 0.45, 0.36, b.d + 0.45, stoneMat, 0, 0.18, 0);
      addBox(group, b.w + 0.3, 0.18, b.d + 0.3, stoneMat, 0, b.h + 0.04, 0);
      addBox(group, b.w + 0.14, 0.14, b.d + 0.14, roofMat, 0, b.h + 0.22, 0);

      // entrance
      addBox(group, Math.min(2.6, b.w * 0.34), 1.6, 0.18, new THREE.MeshStandardMaterial({ color: 0x2b1c16, roughness: 0.6 }), 0, 0.82, b.d / 2 + 0.1);
      addBox(group, Math.min(3.2, b.w * 0.44), 0.14, 0.36, stoneMat, 0, 1.68, b.d / 2 + 0.2);

      // wings and cornice detail on larger blocks
      if (b.w > 7) {
        addBox(group, b.w * 0.22, b.h * 0.5, b.d + 1.2, [mat, mat, roofMat, roofMat, mat, mat], -b.w * 0.34, b.h * 0.25 + 0.02, 0);
        addBox(group, b.w * 0.22, b.h * 0.5, b.d + 1.2, [mat, mat, roofMat, roofMat, mat, mat], b.w * 0.34, b.h * 0.25 + 0.02, 0);
      }
      // rooftop plant
      addBox(group, b.w * 0.26, 0.4, b.d * 0.22, new THREE.MeshStandardMaterial({ color: 0x5b544c, roughness: 0.7, metalness: 0.4 }), -b.w * 0.22, b.h + 0.46, -b.d * 0.16);

      if (b.tower) {
        const tw = 3.2, th = 4.2;
        const towerMat = new THREE.MeshStandardMaterial({ map: litTex, roughness: 0.82 });
        facadeMats[b.code].push(towerMat);
        addBox(group, tw, th, tw, [towerMat, towerMat, roofMat, roofMat, towerMat, towerMat], 0, b.h + 0.2 + th / 2, 0);
        addBox(group, tw + 0.32, 0.18, tw + 0.32, stoneMat, 0, b.h + 0.2 + th, 0);
        const dial = new THREE.Mesh(new THREE.CircleGeometry(tw * 0.3, 24), new THREE.MeshBasicMaterial({ color: 0xf6e7c4 }));
        dial.position.set(0, b.h + 0.2 + th * 0.72, tw / 2 + 0.02);
        group.add(dial);
        const spire = new THREE.Mesh(new THREE.ConeGeometry(tw * 0.42, 1.7, 4), roofMat);
        spire.rotation.y = Math.PI / 4;
        spire.position.y = b.h + 0.2 + th + 1.05;
        spire.castShadow = true;
        group.add(spire);
        const finial = new THREE.Mesh(new THREE.SphereGeometry(0.13, 12, 10), new THREE.MeshStandardMaterial({ color: 0xe3c588, roughness: 0.3, metalness: 0.85 }));
        finial.position.y = b.h + 0.2 + th + 1.95;
        group.add(finial);
      }
      if (b.dome) {
        const domeMat = new THREE.MeshStandardMaterial({ color: 0x5f6a5c, roughness: 0.45, metalness: 0.55 });
        const dome = new THREE.Mesh(new THREE.SphereGeometry(b.w * 0.22, 24, 14, 0, Math.PI * 2, 0, Math.PI / 2), domeMat);
        dome.scale.set(1, 0.85, 1);
        dome.position.set(0, b.h + 0.22, -b.d * 0.24);
        dome.castShadow = true;
        group.add(dome);
      }

      // status beacon on the roof
      const beaconMat = new THREE.MeshStandardMaterial({ color: 0x7fb69a, emissive: 0x7fb69a, emissiveIntensity: 2.2 });
      const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.22, 14, 12), beaconMat);
      beacon.position.set(b.w * 0.32, b.h + 0.62, b.d * 0.18);
      group.add(beacon);
      beacons[b.code] = { mesh: beacon, mat: beaconMat };

      world.add(group);

      // CSS2D pin label
      const tagDiv = document.createElement("div");
      tagDiv.className = "twin-pin-tag";
      const card = document.createElement("div");
      card.className = "pin-card";
      const title = document.createElement("span");
      title.className = "pin-title";
      title.textContent = b.name;
      const health = document.createElement("div");
      health.className = "pin-health";
      const dot = document.createElement("span");
      dot.className = "dot healthy";
      const label = document.createElement("span");
      health.appendChild(dot); health.appendChild(label);
      card.appendChild(title); card.appendChild(health);
      tagDiv.appendChild(card);
      tagDiv.addEventListener("click", (e) => { e.stopPropagation(); setSelectedCode(b.code); });
      const cssObj = new CSS2DObject(tagDiv);
      cssObj.position.set(b.x, b.h + (b.tower ? 6.2 : 1.9), b.z);
      world.add(cssObj);
      pins[b.code] = tagDiv;
    });

    // trees
    const rand = mulberry32(7741);
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x4a382a, roughness: 1 });
    const leafMats = [0x33502e, 0x42603a, 0x2a4226, 0x4f6a3a].map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.95 }));
    for (let i = 0; i < 110; i++) {
      let x: number, z: number;
      if (i < 40) {
        const a = (i / 40) * Math.PI * 2;
        x = Math.cos(a) * (20 + rand() * 2);
        z = Math.sin(a) * (20 + rand() * 2) + 2;
        if (Math.abs(x) < 5 && z > 16) continue;
      } else {
        x = -42 + rand() * 84;
        z = -36 + rand() * 68;
        if (Math.abs(x) < 23 && z > -18 && z < 20) continue;
      }
      const s = 0.55 + rand() * 0.55;
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.07 * s, 0.11 * s, 0.95 * s, 6), trunkMat);
      trunk.position.set(x, 0.47 * s, z);
      trunk.castShadow = true;
      world.add(trunk);
      const crown = i % 3 === 0
        ? new THREE.Mesh(new THREE.ConeGeometry(s * 0.8, s * 2.5, 8), leafMats[i % 4])
        : new THREE.Mesh(new THREE.IcosahedronGeometry(s, 1), leafMats[i % 4]);
      crown.position.set(x, i % 3 === 0 ? 1.9 * s : 1.75 * s, z);
      crown.castShadow = true;
      world.add(crown);
    }

    // lamp posts
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      const x = Math.cos(a) * 10.2, z = Math.sin(a) * 10.2 + 7.2;
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.07, 2.6, 6), new THREE.MeshStandardMaterial({ color: 0x1e1c1e, metalness: 0.7, roughness: 0.5 }));
      pole.position.set(x, 1.3, z);
      world.add(pole);
      const bulbMat = new THREE.MeshBasicMaterial({ color: 0xffd69a });
      lampBulbs.push(bulbMat);
      const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.15, 10, 8), bulbMat);
      bulb.position.set(x, 2.62, z);
      world.add(bulb);
      if (i % 2 === 0) {
        const pl = new THREE.PointLight(0xffb874, 0.8, 10, 2);
        pl.position.set(x, 2.5, z);
        world.add(pl);
        lamps.push(pl);
      }
    }

    // rain particle system (hidden until weather = rain)
    const rainCount = 1400;
    const rainPos = new Float32Array(rainCount * 3);
    for (let i = 0; i < rainCount; i++) {
      rainPos[i * 3] = -50 + rand() * 100;
      rainPos[i * 3 + 1] = rand() * 45;
      rainPos[i * 3 + 2] = -50 + rand() * 100;
    }
    const rainGeo = new THREE.BufferGeometry();
    rainGeo.setAttribute("position", new THREE.BufferAttribute(rainPos, 3));
    const rainMat = new THREE.PointsMaterial({ color: 0xaec2dc, size: 0.16, transparent: true, opacity: 0.55, depthWrite: false });
    const rain = new THREE.Points(rainGeo, rainMat);
    rain.visible = false;
    world.add(rain);

    const env: EnvTarget = {
      fogColor: new THREE.Color("#7a4a44"), fogDensity: 0.0068,
      sunColor: new THREE.Color("#ffb066"), sunIntensity: 2.9, sunPos: new THREE.Vector3(-38, 24, -32),
      hemiSky: new THREE.Color("#ffd6b0"), hemiGround: new THREE.Color("#2b2028"), hemiIntensity: 0.72,
      ambient: new THREE.Color("#ffd2b0"), ambientIntensity: 0.24,
      exposure: 1.06, lampIntensity: 1.5, groundColor: new THREE.Color("#6b7c66"),
    };

    const ctx: Ctx3D = {
      renderer, scene, camera, controls, labelRenderer, world, sun, hemi, ambient,
      lamps, lampBulbs, facadeMats, facadeLit, facadeDim, beacons, pins, tween: null, rain, rainMat, env,
    };
    ctxRef.current = ctx;

    // click selection
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    const onClick = (e: MouseEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(pickables, false);
      if (hits.length && hits[0].object.userData.building) {
        setSelectedCode(hits[0].object.userData.building.code);
      }
    };
    renderer.domElement.addEventListener("click", onClick);

    let raf = 0;
    let last = performance.now();
    let elapsed = 0;
    const resize = () => {
      const w = host.clientWidth || 1, h = host.clientHeight || 1;
      renderer.setSize(w, h, false);
      labelRenderer.setSize(w, h);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    };
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(resize) : null;
    ro?.observe(host);
    resize();

    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      elapsed += dt;

      // lerp environment toward target
      const k = Math.min(1, dt * 2.2);
      const fog = scene.fog as THREE.FogExp2;
      fog.color.lerp(env.fogColor, k);
      fog.density += (env.fogDensity - fog.density) * k;
      (scene.background as THREE.Color).lerp(env.fogColor, k);
      sun.color.lerp(env.sunColor, k);
      sun.intensity += (env.sunIntensity - sun.intensity) * k;
      sun.position.lerp(env.sunPos, k);
      hemi.color.lerp(env.hemiSky, k);
      hemi.groundColor.lerp(env.hemiGround, k);
      hemi.intensity += (env.hemiIntensity - hemi.intensity) * k;
      ambient.color.lerp(env.ambient, k);
      ambient.intensity += (env.ambientIntensity - ambient.intensity) * k;
      renderer.toneMappingExposure += (env.exposure - renderer.toneMappingExposure) * k;
      lamps.forEach((l) => { l.intensity += (env.lampIntensity * 0.9 - l.intensity) * k; });
      (ground.material as THREE.MeshStandardMaterial).color.lerp(env.groundColor, k);

      // camera flight to selected building
      if (ctx.tween) {
        camera.position.lerp(ctx.tween.pos, Math.min(1, dt * 3.2));
        controls.target.lerp(ctx.tween.target, Math.min(1, dt * 3.2));
        if (camera.position.distanceTo(ctx.tween.pos) < 0.25) ctx.tween = null;
      }
      controls.update();

      // beacon pulse for buildings with incidents
      Object.values(beacons).forEach((b, i) => {
        const active = b.mat.userData.active === true;
        if (active) b.mat.emissiveIntensity = 1.8 + Math.sin(elapsed * 4 + i) * 1.1;
      });

      // rain animation
      if (rain.visible) {
        const pos = rainGeo.attributes.position as THREE.BufferAttribute;
        for (let i = 0; i < rainCount; i++) {
          let y = pos.getY(i) - dt * 34;
          if (y < 0) {
            y = 45;
            pos.setX(i, camera.position.x - 40 + Math.random() * 80);
            pos.setZ(i, camera.position.z - 40 + Math.random() * 80);
          }
          pos.setY(i, y);
        }
        pos.needsUpdate = true;
      }

      renderer.render(scene, camera);
      labelRenderer.render(scene, camera);
    };
    raf = requestAnimationFrame(frame);

    return () => {
      cancelAnimationFrame(raf);
      ro?.disconnect();
      renderer.domElement.removeEventListener("click", onClick);
      controls.dispose();
      scene.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.geometry) m.geometry.dispose();
        const mats = Array.isArray(m.material) ? m.material : m.material ? [m.material] : [];
        mats.forEach((mt) => {
          const anyMt = mt as any;
          if (anyMt.map) anyMt.map.dispose();
          mt.dispose();
        });
      });
      renderer.dispose();
      labelRenderer.domElement.remove();
      if (host.contains(renderer.domElement)) host.removeChild(renderer.domElement);
      ctxRef.current = null;
    };
  }, []);

  // ---- reflect live incident data on beacons and pin labels
  useEffect(() => {
    const ctx = ctxRef.current;
    if (!ctx) return;
    liveBuildings.forEach((b) => {
      const hasIncident = b.incidents > 0;
      const beacon = ctx.beacons[b.code];
      if (beacon) {
        beacon.mat.userData.active = hasIncident;
        beacon.mat.color.set(hasIncident ? 0xe2603f : 0x7fb69a);
        beacon.mat.emissive.set(hasIncident ? 0xe2603f : 0x7fb69a);
        beacon.mat.emissiveIntensity = hasIncident ? 2.4 : 1.2;
      }
      const pin = ctx.pins[b.code];
      if (pin) {
        const dot = pin.querySelector(".dot");
        const txt = pin.querySelector(".pin-health span:last-child");
        if (dot) dot.className = `dot ${hasIncident ? "warning" : "healthy"}`;
        if (txt) txt.textContent = `${b.incidents} incident${b.incidents === 1 ? "" : "s"}`;
      }
    });
    // selected pin highlight
    Object.entries(ctx.pins).forEach(([code, pin]) => {
      const card = pin.querySelector(".pin-card");
      if (card) card.classList.toggle("active", code === selectedCode);
    });
  }, [liveBuildings, selectedCode]);

  // ---- environment (time of day + weather)
  useEffect(() => {
    const ctx = ctxRef.current;
    if (!ctx) return;
    const base = ENV[time];
    ctx.env.fogColor.copy(base.fogColor);
    ctx.env.fogDensity = base.fogDensity;
    ctx.env.sunColor.copy(base.sunColor);
    ctx.env.sunIntensity = base.sunIntensity;
    ctx.env.hemiSky.copy(base.hemiSky);
    ctx.env.hemiGround.copy(base.hemiGround);
    ctx.env.hemiIntensity = base.hemiIntensity;
    ctx.env.ambient.copy(base.ambient);
    ctx.env.ambientIntensity = base.ambientIntensity;
    ctx.env.exposure = base.exposure;
    ctx.env.lampIntensity = base.lampIntensity;
    ctx.env.groundColor.copy(base.groundColor);
    if (time === "day") ctx.env.sunPos.set(-38, 46, -24);
    else if (time === "dusk") ctx.env.sunPos.set(-42, 16, -34);
    else ctx.env.sunPos.set(-24, 42, -26);

    if (weather === "fog") {
      ctx.env.fogDensity = time === "night" ? 0.02 : 0.017;
      ctx.env.sunIntensity *= 0.55;
      ctx.env.hemiIntensity *= 0.9;
      ctx.env.fogColor.lerp(new THREE.Color("#8e8a86"), 0.55);
    } else if (weather === "rain") {
      ctx.env.fogDensity = Math.max(base.fogDensity, 0.013);
      ctx.env.sunIntensity *= 0.35;
      ctx.env.hemiIntensity *= 0.72;
      ctx.env.fogColor.lerp(new THREE.Color("#4a505c"), 0.5);
      ctx.env.exposure = time === "night" ? 1.1 : 0.94;
    }
    if (ctx.rain) ctx.rain.visible = weather === "rain";

    // lit windows for night / dusk
    Object.entries(ctx.facadeMats).forEach(([code, mats]) => {
      const tex = time === "day" && weather === "clear" ? ctx.facadeDim[code] : ctx.facadeLit[code];
      mats.forEach((m) => { m.map = tex; m.needsUpdate = true; });
    });
  }, [time, weather]);

  // ---- fly the camera to the selected building
  useEffect(() => {
    const ctx = ctxRef.current;
    const b = liveBuildings.find((x) => x.code === selectedCode);
    if (!ctx || !b) return;
    const target = new THREE.Vector3(b.x, Math.min(3.2, b.h * 0.55), b.z);
    const dist = selectedCode === "ADM" ? 27 : 21;
    const dir = new THREE.Vector3(0.62, 0.62, 0.95).normalize();
    const pos = target.clone().add(dir.multiplyScalar(dist));
    ctx.tween = { target, pos, active: true };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedCode]);

  const zoomBy = (factor: number) => {
    const ctx = ctxRef.current;
    if (!ctx) return;
    const offset = ctx.camera.position.clone().sub(ctx.controls.target).multiplyScalar(factor);
    ctx.camera.position.copy(ctx.controls.target).add(offset);
    ctx.controls.update();
  };
  const resetCamera = () => {
    const ctx = ctxRef.current;
    if (!ctx) return;
    ctx.tween = { target: new THREE.Vector3(0, 2.6, 1), pos: new THREE.Vector3(31, 21, 43), active: true };
    setSelectedCode("ADM");
  };
  const toggleRotate = () => {
    const ctx = ctxRef.current;
    if (!ctx) return;
    ctx.controls.autoRotate = !isRotating;
    ctx.controls.autoRotateSpeed = 0.6;
    setIsRotating(!isRotating);
  };
  const goFullscreen = () => {
    const host = mountRef.current?.parentElement;
    if (document.fullscreenElement) document.exitFullscreen();
    else host?.requestFullscreen();
  };
  const changeTool = (tool: "pointer" | "pan") => {
    setActiveTool(tool);
    const ctx = ctxRef.current;
    if (ctx) {
      ctx.controls.enablePan = true;
      ctx.controls.enableRotate = tool === "pointer";
    }
  };

  return (
    <div className="campus-digital-twin-container">
      <div ref={mountRef} className="twin-stage-canvas" />

      <div className="twin-header">
        <div className="twin-title">Campus Digital Twin</div>
        <div className="twin-header-actions">
          <div style={{ position: "relative" }}>
            <button className="twin-btn primary" onClick={() => setExploreOpen(!exploreOpen)}>
              Explore <ChevronDown size={14} />
            </button>
            {exploreOpen && (
              <div style={{
                position: "absolute", top: "110%", right: 0, width: 220,
                background: "rgba(14, 15, 22, 0.96)", border: "1px solid var(--gold-line)",
                borderRadius: 12, overflow: "hidden", boxShadow: "0 18px 40px rgba(0,0,0,0.6)", zIndex: 30,
              }}>
                {liveBuildings.map((b) => (
                  <button
                    key={b.code}
                    onClick={() => { setSelectedCode(b.code); setExploreOpen(false); }}
                    style={{
                      display: "flex", justifyContent: "space-between", width: "100%", padding: "10px 13px",
                      background: selectedCode === b.code ? "rgba(201,163,94,0.14)" : "none",
                      border: "none", borderBottom: "1px solid var(--line)", cursor: "pointer",
                      color: selectedCode === b.code ? "var(--gold-2)" : "var(--ivory)", fontSize: 12, textAlign: "left",
                    }}
                  >
                    <span>{b.name}</span>
                    <span style={{ color: b.incidents ? "#f0a394" : "var(--sage)", fontFamily: "var(--font-mono)", fontSize: 10 }}>{b.incidents} active</span>
                  </button>
                ))}
              </div>
            )}
          </div>
          <button className="twin-btn" onClick={goFullscreen}>
            Fullscreen <Maximize size={14} />
          </button>
        </div>
      </div>

      <div className="twin-toolbar">
        <button className={`tool-btn ${activeTool === "pointer" ? "active" : ""}`} title="Orbit & select" onClick={() => changeTool("pointer")}><MousePointer size={16} /></button>
        <button className={`tool-btn ${activeTool === "pan" ? "active" : ""}`} title="Pan view" onClick={() => changeTool("pan")}><Hand size={16} /></button>
        <button className="tool-btn" title="Zoom in" onClick={() => zoomBy(0.85)}><ZoomIn size={16} /></button>
        <button className="tool-btn" title="Zoom out" onClick={() => zoomBy(1 / 0.85)}><ZoomOut size={16} /></button>
        <button className="tool-btn" title="Reset view" onClick={resetCamera}><RotateCcw size={16} /></button>
        <button className={`tool-btn ${isRotating ? "active" : ""}`} title="Toggle auto-rotate" onClick={toggleRotate}><RefreshCw size={16} /></button>
      </div>

      <div className="twin-env-panel">
        <span className="twin-env-title">ENVIRONMENT</span>
        <div className="seg" role="group" aria-label="Time of day">
          <button className={time === "day" ? "active" : ""} onClick={() => setTime("day")} title="Day"><Sun size={13} /> Day</button>
          <button className={time === "dusk" ? "active" : ""} onClick={() => setTime("dusk")} title="Dusk"><Sunrise size={13} /> Dusk</button>
        </div>
        <div className="seg" style={{ gridTemplateColumns: "1fr" }}>
          <button className={time === "night" ? "active" : ""} onClick={() => setTime("night")} title="Night"><Moon size={13} /> Night</button>
        </div>
        <span className="twin-env-title" style={{ marginTop: 4 }}>WEATHER</span>
        <div className="weather-row" role="group" aria-label="Weather">
          <button className={weather === "clear" ? "active" : ""} onClick={() => setWeather("clear")} title="Clear"><Sun size={14} /> Clear</button>
          <button className={weather === "rain" ? "active" : ""} onClick={() => setWeather("rain")} title="Rain"><CloudRain size={14} /> Rain</button>
          <button className={weather === "fog" ? "active" : ""} onClick={() => setWeather("fog")} title="Fog"><CloudFog size={14} /> Fog</button>
        </div>
        <span className="twin-env-title" style={{ marginTop: 4 }}>LAYERS</span>
        <div className="session-row" style={{ padding: "2px 0", fontSize: 11 }}>
          <span><span className="pin-health"><span className="dot warning" /></span> Incidents</span>
          <b>{activeIncidents.length} live</b>
        </div>
        <div className="session-row" style={{ padding: "2px 0", fontSize: 11, borderBottom: "none" }}>
          <span><span className="pin-health"><span className="dot healthy" /></span> Buildings</span>
          <b>{liveBuildings.length} sites</b>
        </div>
      </div>

      {activeSelected && (
        <div className="twin-details-drawer">
          <div className="drawer-header">
            <div className="drawer-title"><Building2 size={17} /> {activeSelected.name}</div>
            <button onClick={() => setSelectedCode("ADM")} aria-label="Back to overview"><X size={16} /></button>
          </div>
          <div className="drawer-stats">
            <div>
              <div className="stat-val" style={{ color: activeSelected.incidents > 0 ? "#f0a394" : "#a7d4bc" }}>{activeSelected.incidents}</div>
              <div className="stat-lbl">Active incidents</div>
            </div>
            <div>
              <div className="stat-val">{activeSelected.floors}</div>
              <div className="stat-lbl">Floors · code {activeSelected.code}</div>
            </div>
          </div>
          {selectedIncidents.length > 0 ? (
            selectedIncidents.slice(0, 3).map((inc: any) => (
              <div className="incident-badge" key={inc.id}>
                <AlertTriangle size={14} />
                <span><b>#{inc.id}</b> {inc.title || inc.description} · {inc.status}
                  {onOpenRef.current && (
                    <> · <button className="link-btn" onClick={() => onOpenRef.current?.(inc.id)}>open</button></>
                  )}
                </span>
              </div>
            ))
          ) : (
            <div className="twin-clear"><ShieldCheck size={14} /> No active incidents reported for this facility.</div>
          )}
          <div className="empty-inline" style={{ padding: 0, fontSize: 11 }}>
            <Cloud size={12} style={{ verticalAlign: "-2px", marginRight: 5 }} />
            {time === "day" ? "Daylight" : time === "dusk" ? "Golden hour" : "Night"} · {weather === "clear" ? "Clear sky" : weather === "rain" ? "Rain" : "Fog"}
          </div>
        </div>
      )}
    </div>
  );
}
