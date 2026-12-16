import * as THREE from "three";

type RenderConfiguration = {
  fps: number;
  duration: number;
  seed: number;
  width: number;
  height: number;
};

type MonthData = { month: number; commits: number; pullRequestsCreated: number; activeDays: number };
type BurstKind = "peony" | "chrysanthemum" | "ring" | "willow" | "palm" | "glitter" | "heart" | "glyph";
type RGB = [number, number, number];
type Burst = { time: number; x: number; y: number; z: number; kind: BurstKind; color: RGB; color2: RGB; scale: number };

declare global {
  interface Window {
    FireworksRenderer: {
      initializeScene: (activity: Record<string, unknown>, config: RenderConfiguration) => void;
      renderFrame: (frameIndex: number) => void;
      disposeScene: () => void;
      setReducedMotion: (enabled: boolean) => void;
      getKeyFrames: () => { cover: number; finale: number };
    };
  }
}

const MONTH_NAMES = ["Januar", "Februar", "März", "April", "Mai", "Juni", "Juli", "August", "September", "Oktober", "November", "Dezember"];
const MONTH_PALETTES: Array<[string, string, string]> = [
  ["#bfe6ff", "#6fb8ff", "#ffffff"], ["#d6c2ff", "#8f7bff", "#ffffff"], ["#9dffcf", "#3fd69a", "#fff3b0"],
  ["#ffd1f0", "#ff7ccf", "#ffffff"], ["#fff07a", "#7dff8a", "#ffffff"], ["#ffcf6a", "#ff7a3d", "#fff6d8"],
  ["#ff6b6b", "#ffd36a", "#ffffff"], ["#6ae4ff", "#ff7ae8", "#fff6d8"], ["#ffb86b", "#ff5e3a", "#ffe9a8"],
  ["#ff9f45", "#c9583b", "#ffe2a8"], ["#c7b8ff", "#6a8bff", "#ffffff"], ["#ffd56b", "#ff4f6d", "#ffffff"]
];
const GOLD: RGB = [1.0, 0.74, 0.32];
const EMBER: RGB = [0.75, 0.28, 0.06];
const WATER_SQUASH = 0.62;

let renderer: THREE.WebGLRenderer | undefined;
let scene: THREE.Scene | undefined;
let camera: THREE.PerspectiveCamera | undefined;
let overlay: HTMLDivElement | undefined;
let activityData: Record<string, unknown>;
let renderConfig: RenderConfiguration;
let reducedMotion = false;
let portrait = false;
// Horizontal compression and vertical spread of bursts so narrow (portrait) frames keep them in view.
let layout = { fov: 55, kx: 1, glyph: 1, yBase: 24, yRange: 15, lookY: 0 };

function computeLayout(config: RenderConfiguration): typeof layout {
  const aspect = config.width / config.height;
  const fov = aspect < 1 ? 66 : 55;
  const halfWidth = aspect * Math.tan(THREE.MathUtils.degToRad(fov / 2)) * 70;
  return {
    fov,
    kx: Math.min(1, (halfWidth * 0.72) / 40),
    glyph: Math.min(1, (halfWidth * 1.7) / 44),
    yBase: aspect < 1 ? 25 : 24,
    yRange: aspect < 1 ? 16 : 15,
    lookY: aspect < 1 ? 12 : 0
  };
}
let disposed = false;
let bursts: Burst[] = [];
let fireworkMaterial: THREE.ShaderMaterial | undefined;
let mirrorMaterial: THREE.ShaderMaterial | undefined;
let skyMaterial: THREE.ShaderMaterial | undefined;
let waterMaterial: THREE.ShaderMaterial | undefined;
let ambientMaterials: THREE.ShaderMaterial[] = [];
let flashLights: THREE.PointLight[] = [];
let timeline: ReturnType<typeof buildTimeline> | undefined;
let peakBurstTime = 0;
let ui: Record<string, HTMLElement> = {};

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

const rgb = (hex: string): RGB => {
  const color = new THREE.Color(hex);
  return [color.r, color.g, color.b];
};
const smooth = (edge0: number, edge1: number, value: number) => {
  const x = Math.max(0, Math.min(1, (value - edge0) / (edge1 - edge0)));
  return x * x * (3 - 2 * x);
};
const windowed = (t: number, start: number, end: number, fade: number) => smooth(start, start + fade, t) * (1 - smooth(end - fade, end, t));

// ---------------------------------------------------------------------------------------------
// Shaders
// ---------------------------------------------------------------------------------------------

const fireworkVertex = /* glsl */ `
  uniform float uTime;
  uniform float uScale;
  uniform float uMirror;
  uniform float uReduced;
  attribute vec3 aVel;
  attribute vec3 aColor;
  attribute vec3 aColor2;
  attribute vec4 aTime;
  attribute vec4 aMisc;
  varying vec3 vColor;
  varying float vAlpha;
  float hash(float n) { return fract(sin(n) * 43758.5453123); }
  void main() {
    float kind = floor(aTime.w);
    float seed = fract(aTime.w);
    float t = uTime - aTime.x - aTime.z;
    float life = aTime.y;
    if (t < 0.0 || t > life) {
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      gl_PointSize = 0.0;
      vColor = vec3(0.0);
      vAlpha = 0.0;
      return;
    }
    vec3 p;
    vec3 col;
    float alpha = 1.0;
    float size = aMisc.x;
    float trail = 1.0 - aMisc.w;
    if (kind < 0.5 || kind > 2.5) {
      float k = aMisc.y;
      float g = 9.0 * aMisc.z;
      float e = (1.0 - exp(-k * t)) / k;
      p = position + aVel * e;
      p.y += g / k * (e - t);
      float heat = 1.0 - smoothstep(0.0, 0.25, t);
      col = mix(aColor, aColor2, smoothstep(life * 0.3, life * 0.85, t));
      col = mix(col, vec3(1.0, 0.97, 0.9), heat * 0.55);
      alpha = 1.0 - smoothstep(life * 0.45, life, t);
      size *= 1.0 + heat * 0.35;
      if (kind > 2.5) {
        float flicker = hash(seed * 97.0 + floor(uTime * 24.0) * 7.31);
        alpha *= mix(step(0.42, flicker) * 1.7, 1.0, uReduced);
      }
    } else if (kind < 1.5) {
      float u = clamp(t / life, 0.0, 1.0);
      p = mix(position, aVel, 1.0 - pow(1.0 - u, 2.2));
      p.x += sin(t * 17.0 + seed * 40.0) * 0.1;
      col = aColor;
      alpha = 0.55 + 0.45 * hash(seed * 13.0 + floor(uTime * 30.0));
    } else {
      float form = 1.0 - exp(-t * 3.0);
      p = mix(position, aVel, form);
      float fall = max(0.0, t - life * 0.8);
      p.y -= fall * fall * 1.4;
      col = mix(vec3(1.0, 0.98, 0.92), aColor, smoothstep(0.1, 1.2, t));
      alpha = (0.78 + 0.22 * sin(uTime * 8.0 + seed * 60.0)) * (1.0 - smoothstep(life * 0.92, life, t));
    }
    alpha *= pow(trail, 1.5);
    size *= 0.4 + 0.6 * trail;
    if (uMirror > 0.5) {
      p.y = -p.y * ${WATER_SQUASH.toFixed(2)};
      p.x += sin(p.y * 1.9 + uTime * 2.4 + p.z * 0.7) * 0.45;
      alpha *= 0.3;
      size *= 1.35;
    }
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = clamp(size * uScale / -mv.z, 1.5, 110.0);
    vColor = col;
    vAlpha = alpha;
  }
`;

const glowFragment = /* glsl */ `
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    vec2 c = gl_PointCoord * 2.0 - 1.0;
    float d = dot(c, c);
    if (d > 1.0) discard;
    float core = exp(-d * 16.0);
    float halo = exp(-d * 3.2) * 0.42 * (1.0 - d);
    vec3 color = vColor * halo + mix(vColor, vec3(1.0), 0.55) * core * 1.35;
    gl_FragColor = vec4(color * vAlpha, 1.0);
  }
`;

const staticGlowVertex = /* glsl */ `
  uniform float uTime;
  uniform float uScale;
  uniform float uMode;
  attribute vec3 aColor;
  attribute vec2 aInfo;
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    vec3 p = position;
    float alpha = 1.0;
    if (uMode > 1.5) {
      float h = 32.0;
      p.y = mod(position.y - uTime * (0.9 + aInfo.y * 1.4), h);
      p.x += sin(uTime * 0.8 + aInfo.y * 30.0) * 0.6;
      alpha = 0.55;
    } else if (uMode > 0.5) {
      alpha = 0.55 + 0.45 * sin(uTime * (1.5 + aInfo.y * 3.0) + aInfo.y * 50.0);
    }
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = clamp(aInfo.x * uScale / -mv.z, 1.0, 400.0);
    vColor = aColor;
    vAlpha = alpha;
  }
`;

// ---------------------------------------------------------------------------------------------
// Data-driven timeline
// ---------------------------------------------------------------------------------------------

function readMonths(activity: Record<string, unknown>): MonthData[] {
  const raw = Array.isArray(activity.months) ? activity.months as MonthData[] : [];
  return Array.from({ length: 12 }, (_, index) => {
    const entry = raw.find((item) => item && item.month === index + 1);
    return {
      month: index + 1,
      commits: Number(entry?.commits ?? 0),
      pullRequestsCreated: Number(entry?.pullRequestsCreated ?? 0),
      activeDays: Number(entry?.activeDays ?? 0)
    };
  });
}

function buildTimeline(duration: number) {
  return {
    introEnd: duration * 0.085,
    monthsStart: duration * 0.085,
    monthsEnd: duration * 0.66,
    statsEnd: duration * 0.8,
    countdownEnd: duration * 0.885,
    glyphStart: duration * 0.885,
    end: duration
  };
}

function planBursts(activity: Record<string, unknown>, config: RenderConfiguration, rand: () => number): Burst[] {
  const plan: Burst[] = [];
  const t = buildTimeline(config.duration);
  const months = readMonths(activity);
  const score = months.map((month) => month.commits + month.pullRequestsCreated * 2);
  const maxScore = Math.max(1, ...score);
  const peakMonth = score.indexOf(Math.max(...score));
  const slot = (t.monthsEnd - t.monthsStart) / 12;
  const position = (spread = 1): Pick<Burst, "x" | "y" | "z"> => ({
    x: (rand() * 2 - 1) * 30 * spread * layout.kx,
    y: layout.yBase + rand() * layout.yRange,
    z: -18 - rand() * 18
  });
  const push = (burst: Burst) => { plan.push(burst); };

  push({ time: t.introEnd * 0.45, ...position(0.5), kind: "glitter", color: rgb("#e6f2ff"), color2: rgb("#8fb8ff"), scale: 0.85 });
  push({ time: t.introEnd * 0.8, ...position(0.7), kind: "peony", color: rgb("#ffd56b"), color2: rgb("#ff8b5c"), scale: 0.9 });

  months.forEach((_, index) => {
    if (score[index]! <= 0) return;
    const intensity = Math.sqrt(score[index]! / maxScore);
    const count = 1 + Math.round(intensity * 4);
    const palette = MONTH_PALETTES[index]!;
    const prShare = months[index]!.pullRequestsCreated * 2 / Math.max(1, score[index]!);
    const start = t.monthsStart + index * slot;
    for (let item = 0; item < count; item += 1) {
      const kinds: BurstKind[] = rand() < prShare ? ["ring", "glitter"] : ["peony", "chrysanthemum", "palm", "peony"];
      const kind = kinds[Math.floor(rand() * kinds.length)]!;
      const color = rgb(palette[Math.floor(rand() * 2)]!);
      const color2 = rgb(palette[(Math.floor(rand() * 2) + 1) % 3]!);
      push({
        time: start + slot * (0.12 + (item / count) * 0.72 + rand() * 0.08),
        ...position(), kind, color, color2, scale: 0.7 + intensity * 0.45 + rand() * 0.15
      });
    }
    if (index === peakMonth) {
      peakBurstTime = start + slot * 0.22;
      push({ time: peakBurstTime, x: 0, y: 30 + layout.lookY * 0.6, z: -20, kind: "heart", color: rgb("#ff5c8a"), color2: rgb("#ffd1e0"), scale: 1.25 });
    }
  });

  for (let item = 0; item < 4; item += 1) {
    push({
      time: t.monthsEnd + (t.statsEnd - t.monthsEnd) * (0.1 + item * 0.22),
      x: (item % 2 === 0 ? -1 : 1) * (14 + rand() * 10) * layout.kx, y: layout.yBase + 7 + rand() * (layout.yRange * 0.4), z: -24 - rand() * 8,
      kind: "willow", color: GOLD, color2: EMBER, scale: 1
    });
  }

  const countdownStep = (t.countdownEnd - t.statsEnd) / 3;
  for (let tick = 0; tick < 3; tick += 1) {
    push({
      time: t.statsEnd + countdownStep * (tick + 0.15),
      x: (tick - 1) * 18 * layout.kx, y: layout.yBase + 2 + tick * (portrait ? 6 : 3), z: -22,
      kind: tick === 2 ? "chrysanthemum" : "ring", color: rgb("#fff3c4"), color2: rgb(tick === 2 ? "#ffcf5c" : "#7fc8ff"), scale: 0.9 + tick * 0.15
    });
  }

  push({ time: t.glyphStart, x: 0, y: 29 + layout.lookY, z: -14, kind: "glyph", color: rgb("#ffd76b"), color2: rgb("#ff7ab6"), scale: 1 });
  const stats = activity.statistics as { commits?: number; pullRequestsCreated?: number } | undefined;
  const total = (stats?.commits ?? 0) + (stats?.pullRequestsCreated ?? 0);
  const barrage = Math.round(Math.max(10, Math.min(30, 10 + Math.log10(total + 1) * 5)));
  const finaleKinds: BurstKind[] = ["peony", "chrysanthemum", "palm", "glitter", "ring", "peony"];
  for (let item = 0; item < barrage; item += 1) {
    const side = item % 2 === 0 ? -1 : 1;
    const palette = MONTH_PALETTES[Math.floor(rand() * 12)]!;
    push({
      time: t.glyphStart + 0.25 + rand() * (t.end - t.glyphStart) * 0.62,
      x: side * (15 + rand() * 18) * layout.kx, y: layout.yBase - 2 + rand() * (layout.yRange + 3), z: -18 - rand() * 16,
      kind: finaleKinds[item % finaleKinds.length]!, color: rgb(palette[0]), color2: rgb(palette[1]), scale: 0.85 + rand() * 0.4
    });
  }
  for (let item = 0; item < 5; item += 1) {
    push({
      time: t.glyphStart + (t.end - t.glyphStart) * (0.5 + item * 0.07),
      x: (item - 2) * 15 * layout.kx, y: layout.yBase + 12 + rand() * 3 + layout.lookY, z: -28,
      kind: "willow", color: GOLD, color2: EMBER, scale: 1.15
    });
  }
  return plan.sort((a, b) => a.time - b.time);
}

// ---------------------------------------------------------------------------------------------
// Particle generation
// ---------------------------------------------------------------------------------------------

class ParticleBuffer {
  position: number[] = [];
  velocity: number[] = [];
  color: number[] = [];
  color2: number[] = [];
  time: number[] = [];
  misc: number[] = [];

  add(origin: number[], velocity: number[], color: RGB, color2: RGB, start: number, life: number, kind: number,
    seed: number, size: number, drag: number, gravity: number, trailSamples: number, trailDt: number): void {
    for (let sample = 0; sample < trailSamples; sample += 1) {
      this.position.push(origin[0]!, origin[1]!, origin[2]!);
      this.velocity.push(velocity[0]!, velocity[1]!, velocity[2]!);
      this.color.push(...color);
      this.color2.push(...color2);
      this.time.push(start, life, sample * trailDt, kind + Math.min(0.999, seed));
      this.misc.push(size, drag, gravity, sample / trailSamples);
    }
  }

  geometry(): THREE.BufferGeometry {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(this.position, 3));
    geometry.setAttribute("aVel", new THREE.Float32BufferAttribute(this.velocity, 3));
    geometry.setAttribute("aColor", new THREE.Float32BufferAttribute(this.color, 3));
    geometry.setAttribute("aColor2", new THREE.Float32BufferAttribute(this.color2, 3));
    geometry.setAttribute("aTime", new THREE.Float32BufferAttribute(this.time, 4));
    geometry.setAttribute("aMisc", new THREE.Float32BufferAttribute(this.misc, 4));
    return geometry;
  }
}

function sphereDirection(rand: () => number): number[] {
  const y = rand() * 2 - 1;
  const theta = rand() * Math.PI * 2;
  const r = Math.sqrt(1 - y * y);
  return [Math.cos(theta) * r, y, Math.sin(theta) * r];
}

function glyphTargets(text: string, rand: () => number): number[][] {
  const canvas = document.createElement("canvas");
  canvas.width = 640;
  canvas.height = 240;
  const context = canvas.getContext("2d")!;
  context.fillStyle = "#fff";
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.font = "bold 200px 'Liberation Sans', 'DejaVu Sans', Arial, sans-serif";
  context.fillText(text, canvas.width / 2, canvas.height / 2 + 6);
  const data = context.getImageData(0, 0, canvas.width, canvas.height).data;
  const points: number[][] = [];
  const step = 4;
  for (let y = 0; y < canvas.height; y += step) {
    for (let x = 0; x < canvas.width; x += step) {
      if (data[(y * canvas.width + x) * 4 + 3]! > 128) {
        const jx = x + (rand() - 0.5) * step * 0.8;
        const jy = y + (rand() - 0.5) * step * 0.8;
        const width = 44 * layout.glyph;
        points.push([(jx - canvas.width / 2) / canvas.width * width, 23 + layout.lookY + (canvas.height / 2 - jy) / canvas.width * width, -14, x / canvas.width]);
      }
    }
  }
  return points;
}

function buildFireworks(plan: Burst[], activity: Record<string, unknown>, config: RenderConfiguration, rand: () => number): THREE.BufferGeometry {
  const buffer = new ParticleBuffer();
  const t = buildTimeline(config.duration);
  for (const burst of plan) {
    const origin = [burst.x, burst.y, burst.z];
    const s = burst.scale * 1.3;
    const rocketLife = burst.kind === "glyph" ? 1.1 : 0.75 + rand() * 0.35;
    const launch = [burst.x * 0.92 + (rand() - 0.5) * 2, 0.5, burst.z + 2];
    buffer.add(launch, origin, rgb("#ffd9a0"), rgb("#ffd9a0"), burst.time - rocketLife, rocketLife, 1, rand(), 0.75, 1, 0, 12, 0.028);
    buffer.add(origin, [0, 0, 0], burst.color, burst.color2, burst.time, 0.32, 0, rand(), 5 * s, 1, 0, 1, 0);

    if (burst.kind === "glyph") {
      const targets = glyphTargets(String(Number(activity.year) + 1), rand);
      const life = (t.end - burst.time) / 0.92 + 0.05;
      for (const target of targets) {
        const mixRatio = target[3]!;
        const color: RGB = [
          burst.color[0] + (burst.color2[0] - burst.color[0]) * mixRatio,
          burst.color[1] + (burst.color2[1] - burst.color[1]) * mixRatio,
          burst.color[2] + (burst.color2[2] - burst.color[2]) * mixRatio
        ];
        buffer.add(origin, [target[0]!, target[1]!, target[2]!], color, color, burst.time + rand() * 0.2, life, 2, rand(), 0.95, 1, 0, 2, 0.05);
      }
      continue;
    }

    const shell = (count: number, radius: number, drag: number, gravity: number, life: number, size: number, trail: number, trailDt: number, kind = 0) => {
      for (let index = 0; index < count; index += 1) {
        const dir = sphereDirection(rand);
        const speed = radius * s * drag * (0.9 + rand() * 0.1);
        buffer.add(origin, dir.map((value) => value * speed), burst.color, burst.color2, burst.time, life * (0.9 + rand() * 0.2), kind, rand(), size, drag, gravity, trail, trailDt);
      }
    };
    switch (burst.kind) {
      case "peony":
        shell(150, 7.5, 1.7, 0.3, 2.4, 1.15, 4, 0.03);
        break;
      case "chrysanthemum":
        shell(170, 8.5, 1.5, 0.35, 2.8, 0.95, 9, 0.04);
        break;
      case "glitter":
        shell(140, 7, 1.6, 0.28, 2.6, 1.05, 3, 0.04, 3);
        break;
      case "willow":
        shell(140, 7, 2.3, 0.55, 4.2, 0.7, 16, 0.045, 3);
        break;
      case "ring": {
        const tilt = (rand() - 0.5) * 1.2;
        const spin = rand() * Math.PI;
        for (let index = 0; index < 110; index += 1) {
          const angle = (index / 110) * Math.PI * 2;
          const local = [Math.cos(angle), Math.sin(angle) * Math.cos(tilt), Math.sin(angle) * Math.sin(tilt)];
          const dir = [local[0]! * Math.cos(spin) - local[1]! * Math.sin(spin), local[0]! * Math.sin(spin) + local[1]! * Math.cos(spin), local[2]!];
          const speed = 8 * s * 1.8;
          buffer.add(origin, dir.map((value) => value * speed), burst.color, burst.color2, burst.time, 2.3, 0, rand(), 1.1, 1.8, 0.25, 5, 0.03);
        }
        for (let index = 0; index < 40; index += 1) {
          const dir = sphereDirection(rand);
          buffer.add(origin, dir.map((value) => value * 3.2 * s), burst.color2, burst.color, burst.time, 1.8, 3, rand(), 0.9, 1.8, 0.2, 2, 0.04);
        }
        break;
      }
      case "palm":
        for (let arm = 0; arm < 12; arm += 1) {
          const dir = sphereDirection(rand);
          dir[1] = Math.abs(dir[1]!) * 0.8 + 0.1;
          for (let index = 0; index < 12; index += 1) {
            const speed = 9 * s * 1.4 * (0.75 + index / 12 * 0.3);
            buffer.add(origin, dir.map((value) => value * speed), GOLD, burst.color, burst.time, 3, 0, rand(), 0.85, 1.4, 0.5, 14, 0.03);
          }
        }
        break;
      case "heart": {
        for (let index = 0; index < 180; index += 1) {
          const a = (index / 180) * Math.PI * 2;
          const hx = 16 * Math.sin(a) ** 3;
          const hy = 13 * Math.cos(a) - 5 * Math.cos(2 * a) - 2 * Math.cos(3 * a) - Math.cos(4 * a);
          const speed = 0.55 * s * 2;
          buffer.add(origin, [hx * speed, hy * speed, 0], burst.color, burst.color2, burst.time, 2.8, 0, rand(), 1.15, 2, 0.12, 5, 0.03);
        }
        break;
      }
    }
  }
  return buffer.geometry();
}

// ---------------------------------------------------------------------------------------------
// City
// ---------------------------------------------------------------------------------------------

function facadeTextures(rand: () => number, count: number): Array<{ map: THREE.CanvasTexture; emissive: THREE.CanvasTexture }> {
  const result: Array<{ map: THREE.CanvasTexture; emissive: THREE.CanvasTexture }> = [];
  const lit = ["#ffd38a", "#ffbf66", "#ffe6b0", "#bfe3ff", "#ffcf7a"];
  for (let index = 0; index < count; index += 1) {
    const base = document.createElement("canvas");
    const glow = document.createElement("canvas");
    base.width = glow.width = 128;
    base.height = glow.height = 256;
    const b = base.getContext("2d")!;
    const g = glow.getContext("2d")!;
    const tone = 18 + Math.floor(rand() * 18);
    b.fillStyle = `rgb(${tone},${tone + 6},${tone + 20})`;
    b.fillRect(0, 0, 128, 256);
    g.fillStyle = "#000";
    g.fillRect(0, 0, 128, 256);
    const columns = 4;
    const rows = 8;
    for (let row = 0; row < rows; row += 1) {
      for (let column = 0; column < columns; column += 1) {
        const x = 10 + column * 29;
        const y = 12 + row * 30;
        const on = rand() < 0.48;
        b.fillStyle = on ? lit[Math.floor(rand() * lit.length)]! : "#0b1019";
        b.fillRect(x, y, 18, 20);
        if (on) {
          g.fillStyle = b.fillStyle;
          g.globalAlpha = 0.6 + rand() * 0.4;
          g.fillRect(x, y, 18, 20);
          g.globalAlpha = 1;
        }
      }
    }
    const map = new THREE.CanvasTexture(base);
    map.colorSpace = THREE.SRGBColorSpace;
    map.wrapS = map.wrapT = THREE.RepeatWrapping;
    const emissive = new THREE.CanvasTexture(glow);
    emissive.colorSpace = THREE.SRGBColorSpace;
    emissive.wrapS = emissive.wrapT = THREE.RepeatWrapping;
    result.push({ map, emissive });
  }
  return result;
}

function addBuilding(parent: THREE.Object3D, textures: ReturnType<typeof facadeTextures>, rand: () => number,
  x: number, z: number, width: number, height: number, depth: number, roof: "flat" | "gable" | "spire"): void {
  const texture = textures[Math.floor(rand() * textures.length)]!;
  const map = texture.map.clone();
  const emissiveMap = texture.emissive.clone();
  map.repeat.set(Math.max(1, Math.round(width / 3)), Math.max(1, height / 7.5));
  emissiveMap.repeat.copy(map.repeat);
  map.needsUpdate = emissiveMap.needsUpdate = true;
  const wall = new THREE.MeshStandardMaterial({ map, emissiveMap, emissive: "#ffffff", emissiveIntensity: 1.15, roughness: 0.85, metalness: 0.05 });
  const roofMaterial = new THREE.MeshStandardMaterial({ color: "#c9d8ec", roughness: 0.9 });
  const body = new THREE.Mesh(new THREE.BoxGeometry(width, height, depth), [wall, wall, roofMaterial, roofMaterial, wall, wall]);
  body.position.set(x, height / 2, z);
  parent.add(body);
  if (roof === "gable") {
    const shape = new THREE.Shape();
    shape.moveTo(-width / 2 - 0.2, 0);
    shape.lineTo(0, Math.min(3.2, width * 0.45));
    shape.lineTo(width / 2 + 0.2, 0);
    shape.closePath();
    const geometry = new THREE.ExtrudeGeometry(shape, { depth: depth + 0.3, bevelEnabled: false });
    const mesh = new THREE.Mesh(geometry, roofMaterial);
    mesh.position.set(x, height, z - depth / 2 - 0.15);
    parent.add(mesh);
  } else if (roof === "spire") {
    const spire = new THREE.Mesh(new THREE.ConeGeometry(width * 0.32, height * 0.35, 6), roofMaterial);
    spire.position.set(x, height + height * 0.175, z);
    parent.add(spire);
  }
}

function buildDuck(parent: THREE.Object3D, x: number, z: number): void {
  const duck = new THREE.Group();
  duck.position.set(x, 0.15, z);
  duck.rotation.y = 0.5;
  const yellow = new THREE.MeshStandardMaterial({ color: "#ffd13d", roughness: 0.55, emissive: "#3a2a00", emissiveIntensity: 0.6 });
  const purple = new THREE.MeshStandardMaterial({ color: "#8f62d9", roughness: 0.7 });
  const orange = new THREE.MeshStandardMaterial({ color: "#ff843f", roughness: 0.6 });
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
  for (const side of [-1, 1]) {
    const muff = new THREE.Mesh(new THREE.SphereGeometry(0.19, 12, 8), purple);
    muff.position.set(0.28, 1.38, 0.43 * side);
    duck.add(muff);
  }
  parent.add(duck);
}

function buildCity(rand: () => number): THREE.Group {
  const city = new THREE.Group();
  const textures = facadeTextures(rand, 8);
  const bank = new THREE.Mesh(new THREE.PlaneGeometry(400, 120), new THREE.MeshStandardMaterial({ color: "#1d2636", roughness: 1 }));
  bank.rotation.x = -Math.PI / 2;
  bank.position.set(0, 0, -59);
  city.add(bank);
  const quay = new THREE.Mesh(new THREE.BoxGeometry(400, 0.9, 0.8), new THREE.MeshStandardMaterial({ color: "#2b3446", roughness: 0.9 }));
  quay.position.set(0, -0.3, 0.6);
  city.add(quay);
  const snowEdge = new THREE.Mesh(new THREE.BoxGeometry(400, 0.12, 1.0), new THREE.MeshStandardMaterial({ color: "#dfe9f7", roughness: 1 }));
  snowEdge.position.set(0, 0.2, 0.5);
  city.add(snowEdge);

  const rows = [
    { z: -2.4, depth: 3, min: 3.5, max: 6.5, widthMin: 3.4, widthMax: 5.2, roof: ["gable", "gable", "flat"] as const, gap: 0.5 },
    { z: -9, depth: 4, min: 6, max: 10, widthMin: 4, widthMax: 6, roof: ["flat", "gable", "flat"] as const, gap: 0.8 },
    { z: -19, depth: 5, min: 9, max: 16, widthMin: 4.5, widthMax: 7, roof: ["flat", "spire", "flat", "flat"] as const, gap: 2.5 }
  ];
  for (const row of rows) {
    let x = -62 + rand() * 3;
    while (x < 62) {
      const width = row.widthMin + rand() * (row.widthMax - row.widthMin);
      const height = row.min + rand() * (row.max - row.min);
      const roof = row.roof[Math.floor(rand() * row.roof.length)]!;
      if (!(row.z === -2.4 && Math.abs(x + width / 2 + 9) < 3)) {
        addBuilding(city, textures, rand, x + width / 2, row.z - rand() * 1.2, width, height, row.depth, roof);
      }
      x += width + row.gap + rand() * row.gap;
    }
  }
  const tower = new THREE.Group();
  addBuilding(tower, textures, rand, 0, -12, 3.2, 14, 3.2, "spire");
  const clock = new THREE.Mesh(new THREE.CircleGeometry(1.0, 32), new THREE.MeshBasicMaterial({ color: "#ffe2a0" }));
  clock.position.set(0, 11.6, -10.35);
  tower.add(clock);
  city.add(tower);

  const farMaterial = new THREE.MeshBasicMaterial({ color: "#121a2c" });
  for (let index = 0; index < 46; index += 1) {
    const width = 4 + rand() * 7;
    const height = 6 + rand() * 12;
    const far = new THREE.Mesh(new THREE.BoxGeometry(width, height, 3), farMaterial);
    far.position.set(-110 + index * 4.9 + rand() * 2, height / 2, -48 - rand() * 10);
    city.add(far);
  }
  buildDuck(city, -9, -0.4);
  return city;
}

function glowPoints(entries: Array<{ position: number[]; color: RGB; size: number; phase?: number }>, mode: number): THREE.Points {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(entries.flatMap((entry) => entry.position), 3));
  geometry.setAttribute("aColor", new THREE.Float32BufferAttribute(entries.flatMap((entry) => entry.color), 3));
  geometry.setAttribute("aInfo", new THREE.Float32BufferAttribute(entries.flatMap((entry) => [entry.size, entry.phase ?? 0]), 2));
  const materialInstance = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uScale: { value: 1 }, uMode: { value: mode } },
    vertexShader: staticGlowVertex, fragmentShader: glowFragment,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending
  });
  ambientMaterials.push(materialInstance);
  const points = new THREE.Points(geometry, materialInstance);
  points.frustumCulled = false;
  return points;
}

// ---------------------------------------------------------------------------------------------
// Overlay
// ---------------------------------------------------------------------------------------------

const overlayCss = `
  #overlay{--u:min(1vh,1.15vw);font-family:'Liberation Sans','DejaVu Sans',Arial,sans-serif;color:#fff6e3;overflow:hidden}
  #overlay .gf{position:absolute;opacity:0;will-change:opacity,transform}
  #overlay .gf-intro{left:0;right:0;top:17%;text-align:center}
  #overlay .gf-kicker{font-size:3.6u;font-weight:700;letter-spacing:.42em;text-transform:uppercase;color:#ffd99a;text-shadow:0 0 1.6u rgba(255,190,90,.8),0 .3u .8u rgba(0,0,0,.6)}
  #overlay .gf-year{font:700 23u/1 'Liberation Sans','DejaVu Sans',sans-serif;letter-spacing:.04em;margin-top:1.2u;
    background:linear-gradient(180deg,#fffaf0 0%,#ffd98a 55%,#ff9f5a 100%);-webkit-background-clip:text;background-clip:text;color:transparent;
    filter:drop-shadow(0 0 2.4u rgba(255,170,80,.6))}
  #overlay .gf-sub{font-size:3.8u;font-weight:700;color:#e2eeff;margin-top:1.6u;letter-spacing:.03em;text-shadow:0 .3u 1u rgba(0,0,0,.75)}
  #overlay .gf-month{left:3.5%;bottom:5%;padding:2u 3.6u 2.2u 3u;border-left:.8u solid #ffd27a;border-radius:0 1.6u 1.6u 0;
    background:linear-gradient(90deg,rgba(6,12,28,.86),rgba(6,12,28,.55) 75%,rgba(6,12,28,0));min-width:76u;white-space:nowrap}
  #overlay .gf-x{display:grid}
  #overlay .gf-x>span{grid-area:1/1}
  #overlay .gf-month-name{font-size:3.6u;font-weight:700;letter-spacing:.24em;text-transform:uppercase;color:#ffd27a}
  #overlay .gf-month-value{font-size:13u;font-weight:700;line-height:1;margin-top:.6u;text-shadow:0 0 2.4u rgba(255,200,120,.5)}
  #overlay .gf-month-value small{font-size:4.4u;font-weight:700;color:#d8e6ff;margin-left:1.4u;letter-spacing:.02em}
  #overlay .gf-month-pr{font-size:3.9u;font-weight:700;color:#cfe6ff;margin-top:1u}
  #overlay .gf-peak{display:inline-block;opacity:0;margin-top:1.4u;font-size:3.2u;font-weight:700;letter-spacing:.14em;color:#2a0614;text-transform:uppercase;
    background:linear-gradient(90deg,#ff9fc0,#ffd1e0);padding:.5u 1.4u;border-radius:.8u;box-shadow:0 0 2u rgba(255,120,170,.7)}
  #overlay .gf-bars{right:3.5%;bottom:5%;display:flex;gap:1.1u;align-items:flex-end;height:19u;padding:1.6u 2u 1.2u;border-radius:1.6u;background:rgba(6,12,28,.62)}
  #overlay .gf-bar{width:4.6u;display:flex;flex-direction:column;align-items:center;justify-content:flex-end;height:100%}
  #overlay .gf-bar i{position:relative;display:block;width:100%;border-radius:.7u .7u 0 0;background:rgba(160,190,255,.32)}
  #overlay .gf-bar i s{position:absolute;inset:0;border-radius:inherit;opacity:0;background:linear-gradient(180deg,#fff2c8,#ffb44f);box-shadow:0 0 2u rgba(255,190,90,.9)}
  #overlay .gf-bar b{font-size:2.5u;font-weight:700;color:#b5c7e6;margin-top:.7u}
  #overlay .gf-stats{left:0;right:0;top:8%;display:flex;justify-content:center;gap:7u;text-align:center}
  #overlay .gf-stat strong{display:block;font-size:15u;font-weight:700;line-height:1;
    background:linear-gradient(180deg,#ffffff,#ffd27a);-webkit-background-clip:text;background-clip:text;color:transparent;
    filter:drop-shadow(0 0 1.8u rgba(255,190,90,.6))}
  #overlay .gf-stat span{display:block;margin-top:1.4u;font-size:3.6u;font-weight:700;letter-spacing:.16em;text-transform:uppercase;color:#dbe8ff;text-shadow:0 .3u 1u rgba(0,0,0,.75)}
  #overlay .gf-stats-note{left:0;right:0;top:calc(10% + 23u);text-align:center;font-size:3.8u;font-weight:700;color:#ffe2b0;letter-spacing:.02em;text-shadow:0 .3u 1u rgba(0,0,0,.8)}
  #overlay .gf-countdown{left:0;right:0;top:9%;text-align:center;font:700 36u/1 'Liberation Sans','DejaVu Sans',sans-serif;color:#fff7dc;
    text-shadow:0 0 4u rgba(255,200,110,.9),0 0 10u rgba(255,140,60,.6)}
  #overlay .gf-finale{left:0;right:0;top:6%;text-align:center}
  #overlay .gf-finale-main{font-size:9.5u;font-weight:700;letter-spacing:.02em;text-shadow:0 0 2.6u rgba(255,180,90,.8),0 .4u 1.2u rgba(0,0,0,.6)}
  #overlay .gf-finale-sub{font-size:4.2u;font-weight:700;letter-spacing:.24em;text-transform:uppercase;color:#dbe9ff;margin-top:1.4u;text-shadow:0 .3u 1u rgba(0,0,0,.75)}
  #overlay .gf-badge{right:3%;top:4%;font-size:2.6u;font-weight:700;letter-spacing:.14em;text-transform:uppercase;color:#ffd6a0;
    border:.25u solid rgba(255,214,160,.55);padding:.7u 1.4u;border-radius:.8u;background:rgba(6,12,28,.5)}
  #overlay .gf-coverage{left:0;right:0;bottom:1%;text-align:center;font-size:2u;color:#bcd0ec;text-shadow:0 .2u .6u rgba(0,0,0,.8)}
  @media (max-aspect-ratio: 1/1) {
    #overlay{--u:min(1vh,1.25vw)}
    #overlay .gf-intro{top:9%}
    #overlay .gf-year{font-size:30u}
    #overlay .gf-sub{padding:0 6%}
    #overlay .gf-month{left:5%;right:5%;top:5%;bottom:auto;min-width:0;white-space:normal;text-align:center;border-left:none;border-top:.8u solid #ffd27a;
      border-radius:0 0 2u 2u;padding:1.6u 3u 1.8u;background:linear-gradient(180deg,rgba(6,12,28,.86),rgba(6,12,28,.35))}
    #overlay .gf-month-value{font-size:12.5u}
    #overlay .gf-month-pr{font-size:3.5u}
    #overlay .gf-peak{margin-top:1u}
    #overlay .gf-bars{left:50%;right:auto;bottom:4.5%;transform:translateX(-50%);height:15u;gap:1.1u}
    #overlay .gf-bar{width:5.6u}
    #overlay .gf-bar b{font-size:2.8u}
    #overlay .gf-stats{top:5%;flex-wrap:wrap;gap:3u 7u;padding:0 3%}
    #overlay .gf-stat:first-child{flex-basis:100%}
    #overlay .gf-stat:first-child strong{font-size:22u}
    #overlay .gf-stat strong{font-size:11.5u}
    #overlay .gf-stat span{font-size:3.2u;letter-spacing:.1em}
    #overlay .gf-stats-note{top:calc(5% + 50u);padding:0 6%;font-size:3.6u}
    #overlay .gf-countdown{top:10%;font-size:44u}
    #overlay .gf-finale{top:5%;padding:0 4%}
    #overlay .gf-finale-main{font-size:8.6u}
    #overlay .gf-coverage{padding:0 4%}
  }
`.replace(/(\d*\.?\d+)u\b/g, "calc($1 * var(--u))");

function el(className: string, html = ""): HTMLElement {
  const node = document.createElement("div");
  node.className = `gf ${className}`;
  node.innerHTML = html;
  return node;
}

function buildOverlay(container: HTMLDivElement, activity: Record<string, unknown>): void {
  container.innerHTML = "";
  if (!document.getElementById("gf-style")) {
    const style = document.createElement("style");
    style.id = "gf-style";
    style.textContent = overlayCss;
    document.head.appendChild(style);
  }
  const year = Number(activity.year);
  const months = readMonths(activity);
  const maxScore = Math.max(1, ...months.map((month) => month.commits + month.pullRequestsCreated));
  ui = {
    intro: el("gf-intro", `<div class="gf-kicker">Mein Entwicklerjahr</div><div class="gf-year">${year}</div><div class="gf-sub">ein Feuerwerk aus Commits &amp; Pull Requests</div>`),
    month: el("gf-month", `<div class="gf-month-name gf-x"><span></span><span></span></div><div class="gf-month-value"></div><div class="gf-month-pr gf-x"><span></span><span></span></div><div class="gf-peak">★ Spitzenmonat</div>`),
    bars: el("gf-bars", months.map((month, index) => {
      const height = Math.max(4, Math.round(Math.sqrt((month.commits + month.pullRequestsCreated) / maxScore) * 100));
      return `<div class="gf-bar" data-index="${index}"><i style="height:${height}%"><s></s></i><b>${MONTH_NAMES[index]!.slice(0, 3)}</b></div>`;
    }).join("")),
    stats: el("gf-stats", `<div class="gf-stat"><strong data-key="commits">0</strong><span>Commits</span></div>
      <div class="gf-stat"><strong data-key="pullRequestsCreated">0</strong><span>Pull Requests</span></div>
      <div class="gf-stat"><strong data-key="activeDays">0</strong><span>Aktive Tage</span></div>`),
    statsNote: el("gf-stats-note"),
    countdown: el("gf-countdown"),
    finale: el("gf-finale", `<div class="gf-finale-main">Frohes neues Jahr!</div><div class="gf-finale-sub">Happy Coding ${year + 1}</div>`),
    badge: el("gf-badge", "Demo · synthetische Daten"),
    coverage: el("gf-coverage")
  };
  Object.values(ui).forEach((node) => container.appendChild(node));
}

function formatNumber(value: number): string {
  return Math.round(value).toLocaleString("de-DE");
}

function updateOverlay(seconds: number): void {
  if (!timeline) return;
  const t = timeline;
  const year = Number(activityData.year);
  const months = readMonths(activityData);
  const scores = months.map((month) => month.commits + month.pullRequestsCreated * 2);
  const peak = scores.indexOf(Math.max(...scores));
  const set = (node: HTMLElement | undefined, opacity: number, transform = "") => {
    if (!node) return;
    node.style.opacity = opacity.toFixed(3);
    if (transform) node.style.transform = transform;
  };
  const introOpacity = windowed(seconds, 0, t.introEnd + 0.6, Math.min(0.8, t.introEnd * 0.35));
  set(ui.intro, introOpacity, `translateY(calc(${((1 - introOpacity) * -1.5).toFixed(3)} * var(--u)))`);

  const slot = (t.monthsEnd - t.monthsStart) / 12;
  const monthIndex = Math.max(0, Math.min(11, Math.floor((seconds - t.monthsStart) / slot)));
  const inMonths = seconds >= t.monthsStart && seconds < t.monthsEnd;
  // The card stays on screen for the whole month sequence; only its content crossfades, so month
  // changes never blink the panel or change its size.
  const crossfade = Math.min(0.4, slot * 0.3);
  const local = seconds - (t.monthsStart + monthIndex * slot);
  const swap = inMonths ? smooth(0, crossfade, local) : seconds >= t.monthsEnd ? 1 : 0;
  const cardOpacity = windowed(seconds, t.monthsStart, t.monthsEnd, 0.45);
  const month = months[monthIndex]!;
  const previous = monthIndex > 0 ? months[monthIndex - 1] : undefined;
  const label = (index: number) => `${MONTH_NAMES[index]} ${year}`;
  const detail = (entry: MonthData) => `${formatNumber(entry.pullRequestsCreated)} Pull Requests · ${entry.activeDays} aktive Tage`;
  const crossfadeText = (selector: string, incoming: string, outgoing: string) => {
    const [front, back] = Array.from(ui.month!.querySelectorAll<HTMLElement>(`${selector} > span`));
    const fadeIn = previous ? smooth(crossfade * 0.4, crossfade, local) : 1;
    front!.textContent = incoming;
    front!.style.opacity = (inMonths ? fadeIn : 1).toFixed(3);
    front!.style.transform = `translateY(calc(${((1 - fadeIn) * 0.8).toFixed(3)} * var(--u)))`;
    back!.textContent = outgoing;
    back!.style.opacity = (previous && inMonths ? 1 - smooth(0, crossfade * 0.4, local) : 0).toFixed(3);
  };
  if (ui.month) {
    crossfadeText(".gf-month-name", label(monthIndex), previous ? label(monthIndex - 1) : "");
    crossfadeText(".gf-month-pr", detail(month), previous ? detail(previous) : "");
    const from = previous?.commits ?? 0;
    const tween = 1 - (1 - smooth(0, slot * 0.55, local)) ** 2;
    ui.month.querySelector<HTMLElement>(".gf-month-value")!.innerHTML = `${formatNumber(from + (month.commits - from) * tween)}<small>Commits</small>`;
    const isPeak = (index: number) => index === peak && scores[peak]! > 0 ? 1 : 0;
    const peakLevel = previous ? isPeak(monthIndex) * swap + isPeak(monthIndex - 1) * (1 - swap) : isPeak(monthIndex);
    ui.month.querySelector<HTMLElement>(".gf-peak")!.style.opacity = peakLevel.toFixed(3);
  }
  set(ui.month, cardOpacity, portrait ? `translateY(calc(${((1 - cardOpacity) * -2).toFixed(3)} * var(--u)))` : `translateX(calc(${((1 - cardOpacity) * -2).toFixed(3)} * var(--u)))`);
  const barsOpacity = windowed(seconds, t.monthsStart, t.statsEnd, 0.5);
  set(ui.bars, barsOpacity);
  const afterMonths = seconds >= t.monthsEnd;
  ui.bars?.querySelectorAll<HTMLElement>(".gf-bar").forEach((bar, index) => {
    let on = 0;
    if (inMonths && index === monthIndex) on = monthIndex === 0 ? smooth(0, crossfade, local) : swap;
    else if (inMonths && index === monthIndex - 1) on = 1 - swap;
    else if (afterMonths && index === 11) on = 1 - smooth(t.monthsEnd, t.monthsEnd + crossfade, seconds);
    const done = afterMonths || (inMonths && index < monthIndex) ? 1 : 0;
    const mix = (a: number, b: number) => (a + (b - a) * done).toFixed(3);
    const fill = bar.querySelector<HTMLElement>("i")!;
    fill.style.background = `rgba(${mix(160, 255)},${mix(190, 200)},${mix(255, 120)},${mix(0.32, 0.62)})`;
    fill.querySelector<HTMLElement>("s")!.style.opacity = on.toFixed(3);
    const text = (a: number, b: number) => Math.round(a + (b - a) * on);
    bar.querySelector<HTMLElement>("b")!.style.color = `rgb(${text(181, 255)},${text(199, 225)},${text(230, 160)})`;
  });

  const statsOpacity = windowed(seconds, t.monthsEnd, t.statsEnd, 0.45);
  set(ui.stats, statsOpacity, `scale(${0.96 + statsOpacity * 0.04})`);
  const stats = (activityData.statistics ?? {}) as Record<string, number>;
  const count = smooth(t.monthsEnd, t.monthsEnd + (t.statsEnd - t.monthsEnd) * 0.55, seconds);
  ui.stats?.querySelectorAll<HTMLElement>("strong").forEach((node) => {
    node.textContent = formatNumber((stats[node.dataset.key ?? ""] ?? 0) * (1 - (1 - count) ** 3));
  });
  const coverage = (activityData.coverage ?? {}) as { repositoriesActive?: number; complete?: boolean; repositoriesIncomplete?: number };
  if (ui.statsNote) {
    ui.statsNote.textContent = `in ${formatNumber(coverage.repositoriesActive ?? 0)} aktiven Repositories · ${stats.activeMonths ?? 0} von 12 Monaten aktiv`;
  }
  set(ui.statsNote, windowed(seconds, t.monthsEnd + 0.4, t.statsEnd, 0.45));

  const step = (t.countdownEnd - t.statsEnd) / 3;
  const inCountdown = seconds >= t.statsEnd && seconds < t.countdownEnd;
  const tick = Math.floor((seconds - t.statsEnd) / step);
  const tickLocal = (seconds - t.statsEnd - tick * step) / step;
  if (ui.countdown) ui.countdown.textContent = String(3 - Math.max(0, Math.min(2, tick)));
  set(ui.countdown, inCountdown ? smooth(0, 0.15, tickLocal) * (1 - smooth(0.75, 1, tickLocal)) : 0, `scale(${1.25 - smooth(0, 0.6, tickLocal) * 0.25})`);

  set(ui.finale, smooth(t.glyphStart + 1.2, t.glyphStart + 2, seconds));
  set(ui.badge, activityData.synthetic === true ? 0.9 : 0);
  if (ui.coverage) {
    ui.coverage.textContent = coverage.complete === false
      ? coverage.repositoriesIncomplete === 0
        ? "Alle sichtbaren Repositories ausgewertet · Suchergänzung begrenzt"
        : "Teilauswertung · nicht alle Repositories lesbar"
      : "";
  }
  set(ui.coverage, coverage.complete === false ? 0.8 : 0);
}

// ---------------------------------------------------------------------------------------------
// Frame rendering
// ---------------------------------------------------------------------------------------------

function updateCamera(seconds: number): void {
  if (!camera || !timeline) return;
  const u = seconds / renderConfig.duration;
  if (reducedMotion) {
    camera.position.set(0, 4, 50);
    camera.lookAt(0, 17 + layout.lookY, -12);
    return;
  }
  const pull = smooth(timeline.statsEnd / renderConfig.duration, timeline.glyphStart / renderConfig.duration + 0.03, u);
  const x = Math.sin(u * Math.PI * 1.1 - 0.55) * 7 * layout.kx * (1 - pull * 0.8);
  const y = 3.2 + Math.sin(u * Math.PI) * 2.2 + pull * 1.5;
  const z = 52 - smooth(0, 0.6, u) * 7 + pull * 7;
  camera.position.set(x, y, z);
  camera.lookAt(x * 0.25, 16.5 + layout.lookY + pull * 2.5 + Math.sin(u * Math.PI * 2) * 0.6, -12);
}

function updateFlashes(seconds: number): THREE.Color {
  // Every term is continuous in time: a short attack instead of a one-frame jump, a smooth tail, and
  // a fixed light slot per burst (blended by weight) instead of re-ranking bursts every frame.
  const sky = new THREE.Color(0, 0, 0);
  const slots = flashLights.map(() => ({ weight: 0, x: 0, y: 0, z: 0, r: 0, g: 0, b: 0 }));
  bursts.forEach((burst, index) => {
    const age = seconds - burst.time;
    if (age < 0 || age > 1.6) return;
    const envelope = smooth(0, 0.09, age) * (Math.exp(-age * 3.2) - Math.exp(-1.6 * 3.2));
    const value = envelope * burst.scale * (burst.kind === "glyph" ? 1.6 : 1);
    sky.r += burst.color[0] * value * 0.03;
    sky.g += burst.color[1] * value * 0.03;
    sky.b += burst.color[2] * value * 0.03;
    const slot = slots[index % slots.length];
    if (!slot) return;
    slot.weight += value;
    slot.x += burst.x * value; slot.y += burst.y * value; slot.z += (burst.z + 6) * value;
    slot.r += burst.color[0] * value; slot.g += burst.color[1] * value; slot.b += burst.color[2] * value;
  });
  flashLights.forEach((light, index) => {
    const slot = slots[index]!;
    if (slot.weight <= 1e-5) {
      light.intensity = 0;
      return;
    }
    const w = slot.weight;
    light.position.set(slot.x / w, slot.y / w, slot.z / w);
    light.color.setRGB(slot.r / w, slot.g / w, slot.b / w);
    light.intensity = Math.min(w, 1.8) * 650;
  });
  const peak = Math.max(sky.r, sky.g, sky.b);
  if (peak > 0.09) sky.multiplyScalar(0.09 / peak);
  return sky;
}

function renderFrame(frameIndex: number): void {
  if (!renderer || !scene || !camera || !overlay || disposed) throw new Error("Renderer is not initialized.");
  const frame = Math.max(0, Math.min(frameIndex, renderConfig.duration * renderConfig.fps - 1));
  const seconds = frame / renderConfig.fps;
  updateCamera(seconds);
  const flash = updateFlashes(seconds);
  const scale = renderConfig.height / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)));
  for (const shader of [fireworkMaterial, mirrorMaterial, ...ambientMaterials]) {
    if (!shader) continue;
    shader.uniforms.uTime!.value = reducedMotion && shader.uniforms.uMode ? 0 : seconds;
    shader.uniforms.uScale!.value = scale;
    if (shader.uniforms.uReduced) shader.uniforms.uReduced.value = reducedMotion ? 1 : 0;
  }
  if (skyMaterial) (skyMaterial.uniforms.uFlash!.value as THREE.Color).copy(flash);
  if (waterMaterial) {
    waterMaterial.uniforms.uTime!.value = seconds;
    (waterMaterial.uniforms.uFlash!.value as THREE.Color).copy(flash);
  }
  updateOverlay(seconds);
  renderer.render(scene, camera);
}

function initializeScene(activity: Record<string, unknown>, config: RenderConfiguration): void {
  disposed = false;
  activityData = activity;
  renderConfig = config;
  ambientMaterials = [];
  timeline = buildTimeline(config.duration);
  portrait = config.height > config.width;
  layout = computeLayout(config);
  const canvas = document.querySelector<HTMLCanvasElement>("#scene")!;
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, preserveDrawingBuffer: true });
  renderer.setPixelRatio(1);
  renderer.setSize(config.width, config.height, false);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;

  scene = new THREE.Scene();
  scene.background = new THREE.Color("#050914");
  scene.fog = new THREE.FogExp2("#0b1226", 0.0085);
  camera = new THREE.PerspectiveCamera(layout.fov, config.width / config.height, 0.1, 700);
  camera.position.set(0, 4, 50);

  const rand = randomGenerator(config.seed);

  skyMaterial = new THREE.ShaderMaterial({
    uniforms: { uFlash: { value: new THREE.Color(0, 0, 0) } },
    vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `uniform vec3 uFlash; varying vec3 vDir;
      void main(){
        float h = vDir.y;
        vec3 top = vec3(0.006, 0.012, 0.045);
        vec3 mid = vec3(0.03, 0.05, 0.14);
        vec3 horizon = vec3(0.16, 0.11, 0.24);
        vec3 col = mix(horizon, mid, smoothstep(-0.02, 0.16, h));
        col = mix(col, top, smoothstep(0.16, 0.65, h));
        col += vec3(0.3, 0.14, 0.05) * exp(-max(h, 0.0) * 16.0) * 0.45;
        col += uFlash * (0.5 + 0.9 * exp(-abs(h - 0.12) * 5.0));
        gl_FragColor = vec4(col, 1.0);
      }`,
    side: THREE.BackSide, depthWrite: false, fog: false
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(500, 48, 24), skyMaterial);
  sky.renderOrder = -10;
  scene.add(sky);

  scene.add(new THREE.HemisphereLight("#41507f", "#0b0d16", 0.9));
  const moonLight = new THREE.DirectionalLight("#a9bfff", 0.8);
  moonLight.position.set(-60, 80, 40);
  scene.add(moonLight);
  const streetGlow = new THREE.PointLight("#ffb46b", 260, 0, 1.6);
  streetGlow.position.set(0, 4, 6);
  scene.add(streetGlow);
  flashLights = Array.from({ length: 4 }, () => {
    const light = new THREE.PointLight("#ffffff", 0, 0, 1.35);
    scene!.add(light);
    return light;
  });

  const city = buildCity(rand);
  scene.add(city);
  const mirroredCity = city.clone();
  mirroredCity.scale.set(1, -WATER_SQUASH, 1);
  scene.add(mirroredCity);

  const stars: Array<{ position: number[]; color: RGB; size: number; phase: number }> = [];
  for (let index = 0; index < 900; index += 1) {
    const theta = rand() * Math.PI * 2;
    const h = 0.08 + rand() * 0.9;
    const r = Math.sqrt(1 - h * h);
    const warm = rand();
    stars.push({
      position: [Math.cos(theta) * r * 420, h * 420, Math.sin(theta) * r * 420 - 60],
      color: warm > 0.8 ? [1, 0.85, 0.7] : [0.75, 0.85, 1],
      size: 2.2 + rand() * 4.2, phase: rand()
    });
  }
  scene.add(glowPoints(stars, 1));
  const moonDirection = new THREE.Vector3(-0.62, 0.36, -0.7).normalize().multiplyScalar(400);
  const moon = new THREE.Mesh(new THREE.CircleGeometry(9, 48), new THREE.MeshBasicMaterial({ color: "#fdf6e3", fog: false }));
  moon.position.copy(moonDirection);
  moon.lookAt(0, 0, 0);
  scene.add(moon);
  scene.add(glowPoints([{ position: moonDirection.clone().multiplyScalar(1.05).toArray(), color: [0.5, 0.55, 0.75], size: 120 }], 0));

  const lamps: Array<{ position: number[]; color: RGB; size: number }> = [];
  for (let x = -60; x <= 60; x += 6) {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, 2.6, 6), new THREE.MeshStandardMaterial({ color: "#1c2433" }));
    post.position.set(x, 1.3, -0.1);
    city.add(post);
    lamps.push({ position: [x, 2.7, -0.1], color: [1, 0.72, 0.38], size: 2.6 });
    lamps.push({ position: [x, -2.7 * WATER_SQUASH, -0.1], color: [0.5, 0.33, 0.16], size: 3.4 });
  }
  scene.add(glowPoints(lamps, 0));

  const flakes: Array<{ position: number[]; color: RGB; size: number; phase: number }> = [];
  for (let index = 0; index < 700; index += 1) {
    flakes.push({ position: [(rand() * 2 - 1) * 45, rand() * 32, -8 + rand() * 54], color: [0.55, 0.62, 0.72], size: 0.22 + rand() * 0.25, phase: rand() });
  }
  scene.add(glowPoints(flakes, 2));

  waterMaterial = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uFlash: { value: new THREE.Color(0, 0, 0) } },
    vertexShader: `varying vec3 vWorld; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vWorld = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: `uniform float uTime; uniform vec3 uFlash; varying vec3 vWorld;
      void main(){
        float r1 = sin(vWorld.z * 2.3 + uTime * 1.3 + sin(vWorld.x * 0.31 + uTime * 0.5) * 1.6) * 0.5 + 0.5;
        float r2 = sin(vWorld.z * 6.1 - uTime * 2.0 + vWorld.x * 0.17) * 0.5 + 0.5;
        float alpha = 0.42 + 0.32 * r1 * r2;
        vec3 col = vec3(0.008, 0.02, 0.045) + uFlash * 0.35 * r2;
        gl_FragColor = vec4(col, alpha);
      }`,
    transparent: true, depthWrite: false, fog: false
  });
  const water = new THREE.Mesh(new THREE.PlaneGeometry(500, 120), waterMaterial);
  water.rotation.x = -Math.PI / 2;
  water.position.set(0, 0.01, 61);
  water.renderOrder = 3;
  scene.add(water);

  bursts = planBursts(activity, config, rand);
  const geometry = buildFireworks(bursts, activity, config, rand);
  const shaderOptions = {
    vertexShader: fireworkVertex, fragmentShader: glowFragment,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending
  };
  fireworkMaterial = new THREE.ShaderMaterial({
    ...shaderOptions,
    uniforms: { uTime: { value: 0 }, uScale: { value: 1 }, uMirror: { value: 0 }, uReduced: { value: 0 } }
  });
  mirrorMaterial = new THREE.ShaderMaterial({
    ...shaderOptions,
    uniforms: { uTime: { value: 0 }, uScale: { value: 1 }, uMirror: { value: 1 }, uReduced: { value: 0 } }
  });
  const reflection = new THREE.Points(geometry, mirrorMaterial);
  reflection.frustumCulled = false;
  reflection.renderOrder = 2;
  scene.add(reflection);
  const fireworks = new THREE.Points(geometry, fireworkMaterial);
  fireworks.frustumCulled = false;
  fireworks.renderOrder = 4;
  scene.add(fireworks);

  overlay = document.querySelector<HTMLDivElement>("#overlay")!;
  buildOverlay(overlay, activity);
  renderFrame(0);
}

function getKeyFrames(): { cover: number; finale: number } {
  const last = renderConfig.duration * renderConfig.fps - 1;
  const coverTime = peakBurstTime > 0 ? peakBurstTime + 0.65 : renderConfig.duration * 0.35;
  return {
    cover: Math.min(last, Math.round(coverTime * renderConfig.fps)),
    finale: Math.min(last, Math.round(renderConfig.duration * 0.965 * renderConfig.fps))
  };
}

function disposeScene(): void {
  disposed = true;
  const textures = new Set<THREE.Texture>();
  scene?.traverse((object) => {
    if (object instanceof THREE.Mesh || object instanceof THREE.Points) {
      object.geometry.dispose();
      const materials = Array.isArray(object.material) ? object.material : [object.material];
      materials.forEach((entry: THREE.Material) => {
        const standard = entry as THREE.MeshStandardMaterial;
        if (standard.map) textures.add(standard.map);
        if (standard.emissiveMap) textures.add(standard.emissiveMap);
        entry.dispose();
      });
    }
  });
  textures.forEach((texture) => texture.dispose());
  renderer?.dispose();
  scene = undefined;
  renderer = undefined;
  bursts = [];
  ambientMaterials = [];
}

window.FireworksRenderer = {
  initializeScene,
  renderFrame,
  disposeScene,
  setReducedMotion: (enabled: boolean) => { reducedMotion = enabled; },
  getKeyFrames
};
