import * as THREE from "three";

type RenderConfiguration = {
  fps: number;
  duration: number;
  seed: number;
  width: number;
  height: number;
};

declare global {
  interface Window {
    FireworksRenderer: {
      initializeScene: (activity: Record<string, unknown>, config: RenderConfiguration) => void;
      renderFrame: (frameIndex: number) => void;
      disposeScene: () => void;
      setReducedMotion: (enabled: boolean) => void;
    };
  }
}

const palette = ["#ffca73", "#72d9ff", "#c99aff", "#ff8b79", "#a4f6db"];
let renderer: THREE.WebGLRenderer | undefined;
let scene: THREE.Scene | undefined;
let camera: THREE.PerspectiveCamera | undefined;
let overlay: HTMLDivElement | undefined;
let activityData: Record<string, unknown>;
let renderConfig: RenderConfiguration;
let fireworks: THREE.Points | undefined;
let snow: THREE.InstancedMesh | undefined;
let fireworkPositions: Float32Array;
let fireworkColors: Float32Array;
let fireworkMeta: Array<{ launch: number; x: number; z: number; dx: number; dy: number; dz: number; color: THREE.Color }>;
let glyphPoints: THREE.Points | undefined;
let glyphBasePositions: Float32Array | undefined;
let snowBasePositions: Float32Array | undefined;
let reducedMotion = false;
let disposed = false;

function randomGenerator(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state += 0x6d2b79f5;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

function material(color: string, roughness = 0.8): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color, roughness, metalness: 0.06 });
}

function addBox(parent: THREE.Object3D, x: number, y: number, z: number, sx: number, sy: number, sz: number, color: string): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), material(color));
  mesh.position.set(x, y, z);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

function addHouse(parent: THREE.Object3D, x: number, z: number, width: number, height: number, color: string, rand: () => number): void {
  const house = new THREE.Group();
  house.position.set(x, 0, z);
  const depth = 2.4 + rand() * 1.4;
  addBox(house, 0, height / 2, 0, width, height, depth, color);
  const roof = new THREE.Mesh(new THREE.ConeGeometry(width * 0.78, height * 0.35, 4), material("#d6e8ed"));
  roof.rotation.y = Math.PI / 4;
  roof.position.y = height + height * 0.16;
  roof.castShadow = true;
  house.add(roof);
  const windowMaterial = new THREE.MeshStandardMaterial({
    color: "#ffc978", emissive: "#c77a25", emissiveIntensity: 1.3, roughness: 0.45
  });
  const rows = Math.max(1, Math.floor(height / 1.65));
  const columns = Math.max(1, Math.floor(width / 1.25));
  for (let row = 0; row < rows; row += 1) {
    for (let column = 0; column < columns; column += 1) {
      const win = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.48, 0.055), windowMaterial);
      win.position.set(
        (column - (columns - 1) / 2) * (width / (columns + 0.4)),
        0.9 + row * 1.45,
        depth / 2 + 0.035
      );
      house.add(win);
    }
  }
  addBox(house, 0, 0.58, depth / 2 + 0.05, 0.58, 1.16, 0.12, "#533a39");
  parent.add(house);
}

function buildDuck(parent: THREE.Object3D, x: number, z: number): void {
  const duck = new THREE.Group();
  duck.position.set(x, 0.35, z);
  const yellow = material("#ffd13d");
  const purple = material("#8f62d9");
  const orange = material("#ff843f");
  const body = new THREE.Mesh(new THREE.SphereGeometry(0.72, 20, 14), yellow);
  body.scale.set(1.25, 0.83, 0.92);
  body.position.y = 0.72;
  duck.add(body);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.47, 20, 14), yellow);
  head.position.set(0.42, 1.35, 0);
  duck.add(head);
  const bill = new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.55, 6), orange);
  bill.rotation.z = -Math.PI / 2;
  bill.position.set(0.92, 1.28, 0);
  duck.add(bill);
  const muff = new THREE.Mesh(new THREE.SphereGeometry(0.19, 12, 8), purple);
  muff.position.set(0.28, 1.38, 0.43);
  duck.add(muff);
  const otherMuff = muff.clone();
  otherMuff.position.z = -0.43;
  duck.add(otherMuff);
  const band = new THREE.Mesh(new THREE.TorusGeometry(0.4, 0.075, 8, 24, Math.PI), purple);
  band.rotation.y = Math.PI / 2;
  band.rotation.z = Math.PI;
  band.position.set(0.42, 1.48, 0);
  duck.add(band);
  parent.add(duck);
}

function addCity(parent: THREE.Object3D, rand: () => number): void {
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(80, 60), material("#233d50"));
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.12;
  ground.receiveShadow = true;
  parent.add(ground);

  const river = new THREE.Mesh(
    new THREE.PlaneGeometry(52, 4),
    new THREE.MeshStandardMaterial({ color: "#164c69", metalness: 0.5, roughness: 0.24, emissive: "#092b46", emissiveIntensity: 0.7 })
  );
  river.rotation.x = -Math.PI / 2;
  river.position.set(0, -0.03, 5);
  parent.add(river);
  addBox(parent, 0, 0.16, -0.8, 60, 0.22, 0.14, "#b8d7dc");
  addBox(parent, 0, 0.16, 10.8, 60, 0.22, 0.14, "#b8d7dc");

  const street = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 48), material("#34434b"));
  street.rotation.x = -Math.PI / 2;
  street.position.set(0, -0.01, -8);
  parent.add(street);
  for (let dash = 0; dash < 10; dash += 1) addBox(parent, 0, 0.02, -28 + dash * 4.5, 0.1, 0.02, 2.1, "#f5d894");

  const colors = ["#315366", "#3b4e60", "#40566a", "#34505b", "#4b536b"];
  const positions = [
    [-12, -9], [-7.8, -9], [-3.8, -9], [3.8, -9], [8, -9], [12, -9],
    [-12, 0], [-8, 0], [-4, 0], [4, 0], [8, 0], [12, 0],
    [-12, 14], [-8, 14], [-4, 14], [4, 14], [8, 14], [12, 14]
  ];
  positions.forEach(([x, z], index) => {
    const height = 3.2 + rand() * 5.2;
    addHouse(parent, x!, z!, 2.7 + rand() * 1.2, height, colors[index % colors.length]!, rand);
  });

  const tower = new THREE.Group();
  tower.position.set(0, 0, -15);
  addBox(tower, 0, 4.2, 0, 2.4, 8.4, 2.4, "#526d79");
  const cap = new THREE.Mesh(new THREE.ConeGeometry(1.75, 2.4, 4), material("#d5e7e9"));
  cap.position.y = 9.5;
  cap.rotation.y = Math.PI / 4;
  tower.add(cap);
  const clockFace = new THREE.Mesh(new THREE.CircleGeometry(0.72, 28), material("#f4d28e"));
  clockFace.position.set(0, 5.5, 1.23);
  tower.add(clockFace);
  addBox(tower, 0, 5.5, 1.3, 0.08, 0.78, 0.08, "#563e37");
  parent.add(tower);

  for (let i = 0; i < 10; i += 1) {
    const lamp = new THREE.Group();
    const x = -17 + i * 3.8;
    const z = i % 2 === 0 ? 1.6 : -11;
    addBox(lamp, x, 1.1, z, 0.12, 2.2, 0.12, "#263d49");
    const glow = new THREE.PointLight("#ffc87a", 9, 6);
    glow.position.set(x, 2.4, z);
    lamp.add(glow);
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.18, 12, 8), new THREE.MeshBasicMaterial({ color: "#ffe1a3" }));
    bulb.position.copy(glow.position);
    lamp.add(bulb);
    parent.add(lamp);
  }

  buildDuck(parent, -10.5, 2.2);
}

function prepareParticles(activity: Record<string, unknown>, config: RenderConfiguration, rand: () => number): void {
  const stats = activity.statistics as { commits?: number; pullRequestsCreated?: number } | undefined;
  const total = Math.max(1, (stats?.commits ?? 0) + (stats?.pullRequestsCreated ?? 0));
  const burstCount = Math.max(4, Math.min(12, Math.round(Math.log10(total + 1) * 3)));
  const particlesPerBurst = 64;
  fireworkMeta = [];
  for (let burst = 0; burst < burstCount; burst += 1) {
    const launch = config.duration * (0.12 + (burst / burstCount) * 0.72);
    const x = -12 + rand() * 24;
    const z = -16 + rand() * 22;
    for (let particle = 0; particle < particlesPerBurst; particle += 1) {
      const theta = rand() * Math.PI * 2;
      const y = rand() * 2 - 1;
      const horizontal = Math.sqrt(1 - y * y);
      fireworkMeta.push({
        launch,
        x,
        z,
        dx: Math.cos(theta) * horizontal * (2.5 + rand() * 5),
        dy: y * (2.5 + rand() * 5),
        dz: Math.sin(theta) * horizontal * (2.5 + rand() * 5),
        color: new THREE.Color(palette[Math.floor(rand() * palette.length)]!)
      });
    }
  }
  fireworkPositions = new Float32Array(fireworkMeta.length * 3);
  fireworkColors = new Float32Array(fireworkMeta.length * 3);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(fireworkPositions, 3));
  geometry.setAttribute("color", new THREE.BufferAttribute(fireworkColors, 3));
  fireworks = new THREE.Points(geometry, new THREE.PointsMaterial({
    size: 0.28, vertexColors: true, transparent: true, opacity: 0.95,
    blending: THREE.AdditiveBlending, depthWrite: false
  }));
  scene!.add(fireworks);
}

function makeDigitPoints(text: string): Float32Array {
  const segments: Record<string, Array<[number, number, number, number]>> = {
    "0": [[0, 0, 0, 1], [0, 1, 1, 1], [1, 1, 1, 0], [1, 0, 0, 0], [0, 0, 0, 1]],
    "1": [[1, 0, 1, 1]],
    "2": [[0, 1, 1, 1], [1, 1, 1, 0.5], [1, 0.5, 0, 0.5], [0, 0.5, 0, 0], [0, 0, 1, 0]],
    "3": [[0, 1, 1, 1], [1, 1, 1, 0], [0, 0.5, 1, 0.5], [0, 0, 1, 0]],
    "4": [[0, 1, 0, 0.5], [0, 0.5, 1, 0.5], [1, 1, 1, 0]],
    "5": [[1, 1, 0, 1], [0, 1, 0, 0.5], [0, 0.5, 1, 0.5], [1, 0.5, 1, 0], [1, 0, 0, 0]],
    "6": [[1, 1, 0, 1], [0, 1, 0, 0], [0, 0, 1, 0], [1, 0, 1, 0.5], [1, 0.5, 0, 0.5]],
    "7": [[0, 1, 1, 1], [1, 1, 1, 0]],
    "8": [[0, 0, 0, 1], [0, 1, 1, 1], [1, 1, 1, 0], [1, 0, 0, 0], [0, 0.5, 1, 0.5]],
    "9": [[1, 0, 1, 1], [1, 1, 0, 1], [0, 1, 0, 0.5], [0, 0.5, 1, 0.5], [1, 0.5, 1, 0]]
  };
  const points: number[] = [];
  const width = text.length * 2.7;
  text.split("").forEach((digit, index) => {
    for (const [x1, y1, x2, y2] of segments[digit] ?? []) {
      const steps = 18;
      for (let step = 0; step < steps; step += 1) {
        const ratio = step / (steps - 1);
        points.push(
          index * 2.7 + x1 + (x2 - x1) * ratio - width / 2,
          10 + y1 * 2.6 + (y2 - y1) * ratio,
          -10
        );
      }
    }
  });
  return new Float32Array(points);
}

function renderFrame(frameIndex: number): void {
  if (!renderer || !scene || !camera || !overlay || disposed) throw new Error("Renderer is not initialized.");
  const frame = Math.max(0, Math.min(frameIndex, renderConfig.duration * renderConfig.fps - 1));
  const seconds = frame / renderConfig.fps;
  const year = Number(activityData.year);
  const finaleStart = renderConfig.duration * 0.82;
  camera.position.x = reducedMotion ? 0 : Math.sin((seconds / renderConfig.duration) * Math.PI * 2) * 1.8;
  camera.position.y = 16 + (reducedMotion ? 0 : Math.sin((seconds / renderConfig.duration) * Math.PI) * 1.8);
  camera.lookAt(0, 3, seconds < renderConfig.duration * 0.3 ? -4 : 0);

  const positions = fireworks!.geometry.getAttribute("position") as THREE.BufferAttribute;
  const colors = fireworks!.geometry.getAttribute("color") as THREE.BufferAttribute;
  for (let index = 0; index < fireworkMeta.length; index += 1) {
    const particle = fireworkMeta[index]!;
    const elapsed = seconds - particle.launch;
    const pos = index * 3;
    const rocketTime = 0.9;
    if (elapsed < 0 || elapsed > 3.8) {
      positions.array[pos] = 0;
      positions.array[pos + 1] = -100;
      positions.array[pos + 2] = 0;
      colors.array[pos] = 0;
      colors.array[pos + 1] = 0;
      colors.array[pos + 2] = 0;
      continue;
    }
    if (elapsed < rocketTime) {
      positions.array[pos] = particle.x * 0.25;
      positions.array[pos + 1] = 1.2 + (elapsed / rocketTime) * 8;
      positions.array[pos + 2] = particle.z * 0.25;
      colors.array[pos] = particle.color.r;
      colors.array[pos + 1] = particle.color.g;
      colors.array[pos + 2] = particle.color.b;
    } else {
      const age = elapsed - rocketTime;
      const fade = Math.max(0, 1 - age / 2.9);
      positions.array[pos] = particle.x + particle.dx * age;
      positions.array[pos + 1] = 9.2 + particle.dy * age - 2.8 * age * age;
      positions.array[pos + 2] = particle.z + particle.dz * age;
      colors.array[pos] = particle.color.r * fade;
      colors.array[pos + 1] = particle.color.g * fade;
      colors.array[pos + 2] = particle.color.b * fade;
    }
  }
  positions.needsUpdate = true;
  colors.needsUpdate = true;

  const timeToFinale = seconds - finaleStart;
  if (glyphPoints) {
    const glyph = glyphPoints.geometry.getAttribute("position") as THREE.BufferAttribute;
    const progress = Math.max(0, Math.min(1, timeToFinale / 1.7));
    for (let index = 0; index < glyph.count; index += 1) {
      const target = glyphBasePositions![index * 3 + 1]!;
      glyph.array[index * 3 + 1] = target + Math.sin(seconds * 3 + index) * (reducedMotion ? 0 : 0.08 * (1 - progress));
    }
    glyph.needsUpdate = true;
    glyphPoints.visible = timeToFinale > 0;
    (glyphPoints.material as THREE.PointsMaterial).opacity = Math.min(1, timeToFinale + 0.15);
  }

  const stats = activityData.statistics as { commits?: number; pullRequestsCreated?: number; activeDays?: number } | undefined;
  const title = overlay.querySelector<HTMLElement>(".title")!;
  const metrics = overlay.querySelector<HTMLElement>(".metrics")!;
  const countdown = overlay.querySelector<HTMLElement>(".countdown")!;
  const foot = overlay.querySelector<HTMLElement>(".foot")!;
  const coverage = overlay.querySelector<HTMLElement>(".coverage")!;
  title.style.opacity = seconds < 3.4 ? String(Math.min(1, seconds + 0.1)) : "0";
  title.textContent = `Mein Entwicklerjahr ${year}`;
  const metricStart = renderConfig.duration * 0.48;
  metrics.style.opacity = seconds >= metricStart && seconds < finaleStart ? "1" : "0";
  metrics.textContent = `${(stats?.commits ?? 0).toLocaleString("de-DE")} Commits  ·  ${(stats?.pullRequestsCreated ?? 0).toLocaleString("de-DE")} Pull Requests  ·  ${stats?.activeDays ?? 0} aktive Tage`;
  const remaining = Math.ceil(renderConfig.duration - seconds);
  countdown.style.opacity = seconds >= renderConfig.duration * 0.74 && remaining <= 5 && remaining > 0 ? "1" : "0";
  countdown.textContent = String(Math.max(1, Math.min(5, remaining)));
  foot.style.opacity = seconds > renderConfig.duration * 0.93 ? "1" : "0";
  foot.textContent = `Happy Coding ${year + 1}`;
  const coverageData = activityData.coverage as { complete?: boolean } | undefined;
  coverage.textContent = coverageData?.complete === false ? "Teilauswertung · nicht alle Daten verfügbar" : "";
  coverage.style.opacity = coverageData?.complete === false ? "0.85" : "0";

  if (snow && snowBasePositions) {
    const dummy = new THREE.Object3D();
    for (let index = 0; index < snow.count; index += 1) {
      const base = index * 3;
      const fall = reducedMotion ? 0 : (seconds * (0.25 + (index % 7) * 0.035)) % 18;
      dummy.position.set(snowBasePositions[base]!, 1 + ((snowBasePositions[base + 1]! - fall + 18) % 18), snowBasePositions[base + 2]!);
      dummy.scale.setScalar(0.4 + (index % 9) * 0.15);
      dummy.updateMatrix();
      snow.setMatrixAt(index, dummy.matrix);
    }
    snow.instanceMatrix.needsUpdate = true;
  }
  renderer.render(scene, camera);
}

function initializeScene(activity: Record<string, unknown>, config: RenderConfiguration): void {
  disposed = false;
  activityData = activity;
  renderConfig = config;
  const canvas = document.querySelector<HTMLCanvasElement>("#scene")!;
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, preserveDrawingBuffer: true });
  renderer.setPixelRatio(1);
  renderer.setSize(config.width, config.height, false);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.18;

  scene = new THREE.Scene();
  scene.background = new THREE.Color("#071522");
  scene.fog = new THREE.Fog("#071522", 36, 90);
  camera = new THREE.PerspectiveCamera(42, config.width / config.height, 0.1, 150);
  camera.position.set(0, 17, 35);

  scene.add(new THREE.HemisphereLight("#b5d9ff", "#182838", 2.0));
  const moonlight = new THREE.DirectionalLight("#b8dcff", 3.2);
  moonlight.position.set(-18, 35, 14);
  moonlight.castShadow = true;
  moonlight.shadow.mapSize.set(1024, 1024);
  scene.add(moonlight);
  const warm = new THREE.PointLight("#ff9e59", 65, 45);
  warm.position.set(0, 6, 8);
  scene.add(warm);

  const rand = randomGenerator(config.seed);
  addCity(scene, rand);
  const starGeometry = new THREE.BufferGeometry();
  const starPositions = new Float32Array(450 * 3);
  for (let index = 0; index < 450; index += 1) {
    starPositions[index * 3] = rand() * 70 - 35;
    starPositions[index * 3 + 1] = 13 + rand() * 22;
    starPositions[index * 3 + 2] = -25 - rand() * 30;
  }
  starGeometry.setAttribute("position", new THREE.BufferAttribute(starPositions, 3));
  scene.add(new THREE.Points(starGeometry, new THREE.PointsMaterial({ color: "#b9d8ee", size: 0.1, transparent: true, opacity: 0.7 })));

  const flakeGeometry = new THREE.IcosahedronGeometry(0.055, 0);
  snow = new THREE.InstancedMesh(flakeGeometry, new THREE.MeshBasicMaterial({ color: "#cce8f4" }), 280);
  const dummy = new THREE.Object3D();
  snowBasePositions = new Float32Array(snow.count * 3);
  for (let index = 0; index < snow.count; index += 1) {
    snowBasePositions[index * 3] = rand() * 44 - 22;
    snowBasePositions[index * 3 + 1] = rand() * 18 + 1;
    snowBasePositions[index * 3 + 2] = rand() * 44 - 22;
    dummy.position.set(snowBasePositions[index * 3]!, snowBasePositions[index * 3 + 1]!, snowBasePositions[index * 3 + 2]!);
    dummy.scale.setScalar(0.4 + rand() * 1.4);
    dummy.updateMatrix();
    snow.setMatrixAt(index, dummy.matrix);
  }
  scene.add(snow);

  const glyphGeometry = new THREE.BufferGeometry();
  glyphBasePositions = makeDigitPoints(String(Number(activity.year) + 1));
  glyphGeometry.setAttribute("position", new THREE.BufferAttribute(glyphBasePositions.slice(), 3));
  glyphPoints = new THREE.Points(glyphGeometry, new THREE.PointsMaterial({
    color: "#ffe08a", size: 0.17, transparent: true, opacity: 0,
    blending: THREE.AdditiveBlending, depthWrite: false
  }));
  glyphPoints.visible = false;
  scene.add(glyphPoints);

  overlay = document.querySelector<HTMLDivElement>("#overlay")!;
  prepareParticles(activity, config, rand);
  renderFrame(0);
}

function disposeScene(): void {
  disposed = true;
  scene?.traverse((object) => {
    if (object instanceof THREE.Mesh || object instanceof THREE.Points || object instanceof THREE.InstancedMesh) {
      object.geometry.dispose();
      const materials = Array.isArray(object.material) ? object.material : [object.material];
      materials.forEach((entry) => entry.dispose());
    }
  });
  renderer?.dispose();
  scene = undefined;
  renderer = undefined;
}

window.FireworksRenderer = {
  initializeScene,
  renderFrame,
  disposeScene,
  setReducedMotion: (enabled: boolean) => { reducedMotion = enabled; }
};
