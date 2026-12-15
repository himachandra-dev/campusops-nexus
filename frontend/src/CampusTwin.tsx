import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { CSS2DRenderer, CSS2DObject } from "three/examples/jsm/renderers/CSS2DRenderer.js";
import { 
  Building2, ChevronDown, Maximize, MousePointer, Hand, ZoomIn, 
  ZoomOut, RotateCcw, ShieldCheck, AlertTriangle, X, RefreshCw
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
  incidents: number; 
  color: number; 
};

// Architectural accent palette: vermilion, lime, cobalt, amber and stone.
const buildingsData: Building[] = [
  { name: "Admin Building", code: "ADM", x: 0, z: 2, w: 9.0, d: 7.0, h: 5.5, floors: 5, incidents: 0, color: 0xff4a1c },
  { name: "Innovation Hub", code: "IC", x: -7, z: -8, w: 7.0, d: 5.5, h: 7.0, floors: 6, incidents: 1, color: 0xd8f26b },
  { name: "Library", code: "LIB", x: -16, z: -6, w: 6.5, d: 5.0, h: 4.8, floors: 4, incidents: 0, color: 0x2547ff },
  { name: "Engineering Block", code: "ENG", x: 12, z: -8, w: 7.5, d: 5.5, h: 6.0, floors: 5, incidents: 2, color: 0xe89b16 },
  { name: "Auditorium", code: "AUD", x: 14, z: 7, w: 7.0, d: 6.0, h: 4.5, floors: 3, incidents: 0, color: 0xff8a6b },
  { name: "Cafeteria", code: "CAF", x: -18, z: 5, w: 6.0, d: 5.0, h: 3.5, floors: 2, incidents: 2, color: 0x7ac6a8 },
  { name: "Student Plaza", code: "SP", x: -7, z: 12, w: 5.5, d: 4.5, h: 2.5, floors: 2, incidents: 0, color: 0xb9c7ff },
];

function createHighDetailBuildingTexture(floors: number, cols: number) {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext("2d")!;

  ctx.fillStyle = "#e6dcc8";
  ctx.fillRect(0, 0, 512, 512);

  const padX = 16;
  const padY = 16;
  const colWidth = (512 - padX * 2) / cols;
  const floorHeight = (512 - padY * 2) / floors;

  for (let f = 0; f < floors; f++) {
    for (let c = 0; c < cols; c++) {
      const x = padX + c * colWidth + colWidth * 0.15;
      const y = padY + f * floorHeight + floorHeight * 0.2;
      const w = colWidth * 0.7;
      const h = floorHeight * 0.6;

      const isLit = (f * 3 + c * 5) % 7 === 0;
      ctx.fillStyle = isLit ? "#ffd9a3" : "#1b2730";
      ctx.shadowColor = isLit ? "#f2b96f" : "transparent";
      ctx.shadowBlur = isLit ? 6 : 0;
      ctx.fillRect(x, y, w, h);

      // Printed facade depth
      ctx.fillStyle = isLit ? "rgba(255, 255, 255, 0.35)" : "rgba(255, 255, 255, 0.08)";
      ctx.fillRect(x, y, w * 0.3, h);

      // Window Frame
      ctx.strokeStyle = "#9d9382";
      ctx.lineWidth = 3;
      ctx.strokeRect(x, y, w, h);
    }
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  return texture;
}

export default function CampusTwin({ incidents = [] }: { incidents?: any[] }) {
  const mountRef = useRef<HTMLDivElement>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const [selectedBuilding, setSelectedBuilding] = useState<Building | null>(buildingsData[0]);
  const [activeTool, setActiveTool] = useState<"pointer" | "pan">("pointer");
  const [isRotating, setIsRotating] = useState<boolean>(false);
  const [exploreOpen, setExploreOpen] = useState<boolean>(false);

  const liveBuildings = buildingsData.map(b => {
    const activeIncidents = incidents.filter(i => {
      const loc = String(i.location || "").toUpperCase();
      return loc.includes(b.code) || loc.includes(b.name.toUpperCase());
    }).filter(i => !["Resolved", "Closed", "Cancelled"].includes(i.status));

    return {
      ...b,
      incidents: activeIncidents.length
    };
  });

  const activeSelected = liveBuildings.find(b => b.code === selectedBuilding?.code) || liveBuildings[0];

  useEffect(() => {
    if (!mountRef.current) return;
    const host = mountRef.current;

    // --- THREE.JS SCENE SETUP ---
    const scene = new THREE.Scene();
    scene.background = new THREE.Color("#0a1118");
    scene.fog = new THREE.FogExp2("#0a1118", 0.01);

    const camera = new THREE.PerspectiveCamera(38, host.clientWidth / host.clientHeight, 0.1, 300);
    const narrow = host.clientWidth / Math.max(1, host.clientHeight) < 0.85;
    camera.position.set(narrow ? 40 : 28, narrow ? 30 : 24, narrow ? 50 : 38);

    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(host.clientWidth, host.clientHeight);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.02;
    host.appendChild(renderer.domElement);

    const labelRenderer = new CSS2DRenderer();
    labelRenderer.setSize(host.clientWidth, host.clientHeight);
    labelRenderer.domElement.style.position = 'absolute';
    labelRenderer.domElement.style.top = '0px';
    labelRenderer.domElement.style.left = '0px';
    labelRenderer.domElement.style.pointerEvents = 'none';
    host.appendChild(labelRenderer.domElement);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.05;
    controls.maxPolarAngle = Math.PI / 2.15;
    controls.minDistance = 12;
    controls.maxDistance = 100;
    controls.target.set(0, 0, 0);
    controlsRef.current = controls;

    // --- WARM ARCHITECTURAL LIGHTING ---
    const ambientLight = new THREE.AmbientLight(0xfff6e8, 1.05);
    scene.add(ambientLight);

    const hemiLight = new THREE.HemisphereLight(0xf1ece1, 0x111c24, 1.1);
    scene.add(hemiLight);

    const keyMoonLight = new THREE.DirectionalLight(0xfff1dc, 2.1);
    keyMoonLight.position.set(-25, 45, 25);
    keyMoonLight.castShadow = true;
    keyMoonLight.shadow.mapSize.width = 2048;
    keyMoonLight.shadow.mapSize.height = 2048;
    scene.add(keyMoonLight);

    // Warm central hub spotlight
    const hubSpot = new THREE.SpotLight(0xffb787, 3.2, 60, Math.PI / 4, 0.5);
    hubSpot.position.set(0, 25, 0);
    hubSpot.target.position.set(0, 0, 0);
    scene.add(hubSpot);
    scene.add(hubSpot.target);

    // --- GROUND & ROADS WITH LANTERN LIGHTS ---
    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(120, 100),
      new THREE.MeshStandardMaterial({ color: 0x101a21, roughness: 0.9, metalness: 0.1 })
    );
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.1;
    ground.receiveShadow = true;
    scene.add(ground);

    const roadMat = new THREE.MeshStandardMaterial({ color: 0x1c272e, roughness: 0.7 });
    const roads = [
      [0, -1, 75, 5],
      [0, -1, 5, 65],
      [-12, -8, 4, 45],
      [10, 5, 45, 4]
    ];
    roads.forEach(([x, z, w, d]) => {
      const road = new THREE.Mesh(new THREE.BoxGeometry(w, 0.05, d), roadMat);
      road.position.set(x, -0.05, z);
      scene.add(road);
    });

    // Street Lamp Posts along main roads
    const lampPositions = [
      [-20, 0, 2], [20, 0, 2], [0, 0, -25], [0, 0, 25],
      [-12, 0, -15], [10, 0, 15], [-18, 0, -18], [15, 0, -18]
    ];

    lampPositions.forEach(([lx, ly, lz]) => {
      const pole = new THREE.Mesh(
        new THREE.CylinderGeometry(0.08, 0.1, 3.5),
        new THREE.MeshStandardMaterial({ color: 0x536068, metalness: 0.5 })
      );
      pole.position.set(lx, 1.75, lz);
      scene.add(pole);

      const lampBulb = new THREE.Mesh(
        new THREE.SphereGeometry(0.25, 12, 12),
        new THREE.MeshBasicMaterial({ color: 0xffe1b0 })
      );
      lampBulb.position.set(lx, 3.6, lz);
      scene.add(lampBulb);

      const pLight = new THREE.PointLight(0xffcf9a, 1.6, 11);
      pLight.position.set(lx, 3.5, lz);
      scene.add(pLight);
    });

    // Environment foliage
    const treeCrownMat = new THREE.MeshStandardMaterial({ color: 0x43594a, roughness: 0.75 });
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x3a3228 });
    for (let i = 0; i < 70; i++) {
      const x = ((i * 17) % 76) - 38;
      const z = ((i * 11) % 64) - 32;
      if (liveBuildings.some(b => Math.abs(b.x - x) < 5 && Math.abs(b.z - z) < 5)) continue;

      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.18, 0.8, 6), trunkMat);
      trunk.position.set(x, 0.4, z);
      scene.add(trunk);

      const crown = new THREE.Mesh(new THREE.IcosahedronGeometry(0.65 + (i % 3) * 0.15, 1), treeCrownMat);
      crown.position.set(x, 1.2, z);
      crown.castShadow = true;
      scene.add(crown);
    }

    // --- HIGH-DETAIL COLORFUL BUILDINGS ---
    const pickables: THREE.Object3D[] = [];

    liveBuildings.forEach((b) => {
      const group = new THREE.Group();
      group.position.set(b.x, 0, b.z);

      const facadeTex = createHighDetailBuildingTexture(b.floors, Math.max(3, Math.floor(b.w)));
      const wallMat = new THREE.MeshStandardMaterial({
        map: facadeTex,
        color: 0xffffff,
        roughness: 0.72,
        metalness: 0.06,
      });

      // Main Building Body
      const mainMesh = new THREE.Mesh(new THREE.BoxGeometry(b.w, b.h, b.d), wallMat);
      mainMesh.position.y = b.h / 2;
      mainMesh.castShadow = true;
      mainMesh.receiveShadow = true;
      mainMesh.userData.building = b;
      group.add(mainMesh);
      pickables.push(mainMesh);

      // Glowing Architectural Roof Trims
      const roofCap = new THREE.Mesh(
        new THREE.BoxGeometry(b.w + 0.3, 0.25, b.d + 0.3),
        new THREE.MeshStandardMaterial({ color: 0x111c24, roughness: 0.6 })
      );
      roofCap.position.y = b.h + 0.12;
      group.add(roofCap);

      const roofLedge = new THREE.Mesh(
        new THREE.BoxGeometry(b.w + 0.1, 0.1, b.d + 0.1),
        new THREE.MeshBasicMaterial({ color: b.color })
      );
      roofLedge.position.y = b.h + 0.28;
      group.add(roofLedge);

      // Rooftop HVAC Equipment Details
      const hvac = new THREE.Mesh(
        new THREE.BoxGeometry(b.w * 0.3, 0.6, b.d * 0.3),
        new THREE.MeshStandardMaterial({ color: 0x64748b, metalness: 0.8 })
      );
      hvac.position.set(-b.w * 0.2, b.h + 0.55, 0);
      group.add(hvac);

      // Dedicated Point Light per Building for Neon Uplight Effect
      const buildingUplight = new THREE.PointLight(b.color, 1.1, 12);
      buildingUplight.position.set(0, b.h + 1.2, 0);
      group.add(buildingUplight);

      // Status Beacon Orb
      const beacon = new THREE.Mesh(
        new THREE.SphereGeometry(0.3, 16, 16),
        new THREE.MeshStandardMaterial({
          color: b.incidents > 0 ? 0xff4a1c : 0xd8f26b,
          emissive: b.incidents > 0 ? 0xff4a1c : 0xd8f26b,
          emissiveIntensity: 2.4
        })
      );
      beacon.position.set(b.w * 0.3, b.h + 0.7, 0);
      group.add(beacon);

      // Entrance Canopy
      const entrance = new THREE.Mesh(
        new THREE.BoxGeometry(b.w * 0.45, 1.1, 0.4),
        new THREE.MeshStandardMaterial({ color: 0xff4a1c, emissive: 0xb52c08, emissiveIntensity: 0.45, transparent: true, opacity: 0.92 })
      );
      entrance.position.set(0, 0.55, b.d / 2 + 0.2);
      group.add(entrance);

      scene.add(group);

      // Floating Pin Tags matching user preferences
      const tagDiv = document.createElement("div");
      tagDiv.className = "twin-pin-tag";
      tagDiv.innerHTML = `
        <div class="pin-card ${selectedBuilding?.code === b.code ? 'active' : ''}">
          <span class="pin-title">${b.name}</span>
          <div class="pin-health">
            <span class="dot ${b.incidents > 0 ? 'warning' : 'healthy'}"></span>
            <span>${b.incidents} Incident${b.incidents === 1 ? '' : 's'}</span>
          </div>
        </div>
      `;

      tagDiv.addEventListener("click", (e) => {
        e.stopPropagation();
        setSelectedBuilding(b);
      });

      const cssObj = new CSS2DObject(tagDiv);
      cssObj.position.set(b.x, b.h + 2.0, b.z);
      scene.add(cssObj);
    });

    const raycaster = new THREE.Raycaster();
    const mouse = new THREE.Vector2();

    const handleCanvasClick = (e: MouseEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      mouse.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      mouse.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;

      raycaster.setFromCamera(mouse, camera);
      const intersects = raycaster.intersectObjects(pickables, false);

      if (intersects.length > 0 && intersects[0].object.userData.building) {
        setSelectedBuilding(intersects[0].object.userData.building);
      }
    };

    renderer.domElement.addEventListener("click", handleCanvasClick);

    let animationFrameId: number;
    const animate = () => {
      animationFrameId = requestAnimationFrame(animate);
      controls.update();
      renderer.render(scene, camera);
      labelRenderer.render(scene, camera);
    };
    animate();

    const handleResize = () => {
      if (!host.clientWidth) return;
      camera.aspect = host.clientWidth / host.clientHeight;
      camera.updateProjectionMatrix();
      renderer.setSize(host.clientWidth, host.clientHeight);
      labelRenderer.setSize(host.clientWidth, host.clientHeight);
    };

    const observer = new ResizeObserver(handleResize);
    observer.observe(host);

    return () => {
      cancelAnimationFrame(animationFrameId);
      observer.disconnect();
      renderer.domElement.removeEventListener("click", handleCanvasClick);
      controls.dispose();
      renderer.dispose();
      labelRenderer.domElement.remove();
      if (host.contains(renderer.domElement)) {
        host.removeChild(renderer.domElement);
      }
      scene.clear();
    };
  }, [incidents, selectedBuilding]);

  // Zoom by scaling the camera offset from the orbit target. (@types/three 0.180 no
  // longer exposes the internal dollyIn/dollyOut helpers on OrbitControls.)
  const zoomBy = (factor: number) => {
    const controls = controlsRef.current;
    if (!controls) return;
    const offset = controls.object.position.clone().sub(controls.target).multiplyScalar(factor);
    controls.object.position.copy(controls.target).add(offset);
    controls.update();
  };
  const handleZoomIn = () => zoomBy(0.85);
  const handleZoomOut = () => zoomBy(1 / 0.85);
  const handleResetCamera = () => {
    if (controlsRef.current) {
      controlsRef.current.reset();
      controlsRef.current.target.set(0, 0, 0);
    }
  };
  const handleToggleRotate = () => {
    if (controlsRef.current) {
      controlsRef.current.autoRotate = !isRotating;
      controlsRef.current.autoRotateSpeed = 2.0;
      setIsRotating(!isRotating);
    }
  };

  const activeIncidentsList = incidents.filter(i => {
    const loc = String(i.location || "").toUpperCase();
    return loc.includes(activeSelected.code) || loc.includes(activeSelected.name.toUpperCase());
  });

  return (
    <div className="campus-digital-twin-container">
{/* Styles live in src/styles.css so the twin shares the app's visual system. */}

      <div className="twin-header">
        <div className="twin-title">Campus Digital Twin</div>
        <div className="twin-header-actions">
          <div style={{ position: "relative" }}>
            <button className="twin-btn primary" onClick={() => setExploreOpen(!exploreOpen)}>
              Explore <ChevronDown size={14} />
            </button>
            {exploreOpen && (
              <div style={{
                position: "absolute", top: "110%", left: 0, width: "180px",
                background: "rgba(15, 23, 42, 0.95)", border: "1px solid rgba(255,255,255,0.15)",
                borderRadius: "8px", overflow: "hidden", boxShadow: "0 10px 25px rgba(0,0,0,0.5)", zIndex: 20
              }}>
                {liveBuildings.map(b => (
                  <div
                    key={b.code}
                    onClick={() => { setSelectedBuilding(b); setExploreOpen(false); }}
                    style={{
                      padding: "8px 12px", fontSize: "12px", cursor: "pointer",
                      borderBottom: "1px solid rgba(255,255,255,0.05)",
                      color: selectedBuilding?.code === b.code ? "#38bdf8" : "#f8fafc"
                    }}
                  >
                    {b.name} ({b.incidents} active)
                  </div>
                ))}
              </div>
            )}
          </div>
          <button className="twin-btn" onClick={() => {
            if (document.fullscreenElement) {
              document.exitFullscreen();
            } else if (mountRef.current) {
              mountRef.current.parentElement?.requestFullscreen();
            }
          }}>
            Fullscreen <Maximize size={14} />
          </button>
        </div>
      </div>

      <div ref={mountRef} className="twin-stage-canvas" />

      <div className="twin-toolbar">
        <button 
          className={`tool-btn ${activeTool === "pointer" ? "active" : ""}`} 
          title="Select Tool"
          onClick={() => setActiveTool("pointer")}
        >
          <MousePointer size={16} />
        </button>
        <button 
          className={`tool-btn ${activeTool === "pan" ? "active" : ""}`} 
          title="Pan View"
          onClick={() => setActiveTool("pan")}
        >
          <Hand size={16} />
        </button>
        <button className="tool-btn" title="Zoom In" onClick={handleZoomIn}>
          <ZoomIn size={16} />
        </button>
        <button className="tool-btn" title="Zoom Out" onClick={handleZoomOut}>
          <ZoomOut size={16} />
        </button>
        <button className="tool-btn" title="Reset View" onClick={handleResetCamera}>
          <RotateCcw size={16} />
        </button>
        <button className={`tool-btn ${isRotating ? "active" : ""}`} title="Toggle Auto Rotation" onClick={handleToggleRotate}>
          <RefreshCw size={16} />
        </button>
      </div>

      {activeSelected && (
        <div className="twin-details-drawer">
          <div className="drawer-header">
            <div className="drawer-title">
              <Building2 size={16} color="#38bdf8" />
              {activeSelected.name}
            </div>
            <button 
              style={{ background: "transparent", border: "none", color: "#64748b", cursor: "pointer" }}
              onClick={() => setSelectedBuilding(null)}
            >
              <X size={16} />
            </button>
          </div>

          <div className="drawer-stats">
            <div>
              <div className="stat-val" style={{ color: activeSelected.incidents > 0 ? "#ef4444" : "#10b981" }}>
                {activeSelected.incidents}
              </div>
              <div className="stat-lbl">Active Incidents</div>
            </div>
            <div>
              <div className="stat-val">{activeSelected.floors}</div>
              <div className="stat-lbl">Floors</div>
            </div>
          </div>

          {activeIncidentsList.length > 0 ? (
            activeIncidentsList.slice(0, 2).map((inc: any) => (
              <div key={inc.id} className="incident-badge">
                <AlertTriangle size={14} color="#ef4444" />
                <span><b>#{inc.id}</b> {inc.title || inc.description}</span>
              </div>
            ))
          ) : (
            <div style={{ display: "flex", alignItems: "center", gap: "6px", fontSize: "12px", color: "#10b981", marginTop: "4px" }}>
              <ShieldCheck size={14} /> No active incidents reported for this facility.
            </div>
          )}
        </div>
      )}
    </div>
  );
}
