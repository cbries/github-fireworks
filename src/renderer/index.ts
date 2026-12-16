import { spawn } from "node:child_process";
import { access, mkdir, readFile, rename, statfs, unlink, writeFile } from "node:fs/promises";
import { constants } from "node:fs";
import { once } from "node:events";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { Writable } from "node:stream";
import type { Activity } from "../model.js";
import { chromium, type Browser, type Page } from "playwright";

const moduleDirectory = dirname(fileURLToPath(import.meta.url));
const projectRoot = resolve(moduleDirectory, "../../..");
const bundlePath = join(projectRoot, "dist/renderer.js");
const chromiumArgs = ["--use-gl=angle", "--use-angle=swiftshader", "--enable-webgl", "--enable-unsafe-swiftshader"];
const pageErrors = new WeakMap<Page, string[]>();

export interface RenderConfig {
  fps: number;
  duration: number;
  seed: number;
  width: number;
  height: number;
}

function framePageMarkup(): string {
  return `<!doctype html><html><head><meta charset="utf-8"><style>
    *{box-sizing:border-box}html,body{margin:0;width:100%;height:100%;overflow:hidden;background:#071522}
    #scene{position:absolute;inset:0;width:100%;height:100%}#overlay{position:absolute;inset:0;pointer-events:none;
    display:flex;align-items:center;justify-content:center;text-align:center;color:#fff4d8;font-family:Georgia,serif;
    text-shadow:0 3px 16px #020913,0 0 32px #142b40}.title{position:absolute;top:10%;font-size:clamp(28px,5vw,68px);
    letter-spacing:.04em}.metrics{position:absolute;bottom:15%;font:600 clamp(17px,2.4vw,32px) system-ui,sans-serif;
    color:#ffdda0}.countdown{position:absolute;top:16%;font:700 clamp(72px,14vw,180px) system-ui,sans-serif;
    color:#fff1b1}.foot{position:absolute;bottom:8%;font:600 clamp(20px,3vw,42px) system-ui,sans-serif;color:#ffe1a0}
    .coverage{position:absolute;bottom:4%;font:500 14px system-ui,sans-serif;color:#ffe1a0}
    </style></head><body><canvas id="scene"></canvas><div id="overlay"><div class="title"></div><div class="metrics"></div>
    <div class="countdown"></div><div class="foot"></div><div class="coverage"></div></div></body></html>`;
}

export async function launchRenderer(): Promise<Browser> {
  return chromium.launch({ headless: true, chromiumSandbox: true, args: chromiumArgs });
}

async function countNonBackgroundPixels(png: Buffer): Promise<number> {
  const child = spawn("ffmpeg", [
    "-hide_banner", "-loglevel", "error", "-i", "pipe:0",
    "-frames:v", "1", "-f", "rawvideo", "-pix_fmt", "rgb24", "pipe:1"
  ], { stdio: ["pipe", "pipe", "pipe"] });
  const chunks: Buffer[] = [];
  let stderr = "";
  child.stdout.on("data", (chunk: Buffer) => chunks.push(chunk));
  child.stderr.setEncoding("utf8").on("data", (chunk: string) => { stderr += chunk; });
  const complete = new Promise<void>((resolvePromise, reject) => {
    child.once("error", reject);
    child.once("close", (code) => code === 0 ? resolvePromise() : reject(new Error(`FFmpeg could not inspect the rendered PNG: ${stderr.trim()}`)));
  });
  child.stdin.end(png);
  await complete;
  const pixels = Buffer.concat(chunks);
  if (pixels.length < 3) throw new Error("FFmpeg returned no pixels while inspecting the rendered PNG.");
  const background = [pixels[0]!, pixels[1]!, pixels[2]!];
  let nonBackground = 0;
  for (let index = 0; index + 2 < pixels.length; index += 3) {
    const difference = Math.abs(pixels[index]! - background[0]!)
      + Math.abs(pixels[index + 1]! - background[1]!)
      + Math.abs(pixels[index + 2]! - background[2]!);
    if (difference > 24) nonBackground += 1;
  }
  return nonBackground;
}

export async function preflight(outputDirectory: string): Promise<Record<string, unknown>> {
  await mkdir(outputDirectory, { recursive: true });
  await access(outputDirectory, constants.W_OK);
  const outputProbe = join(outputDirectory, `.github-fireworks-doctor-${process.pid}`);
  await writeFile(outputProbe, "ok", { flag: "wx" });
  await unlink(outputProbe);
  const browser = await launchRenderer();
  try {
    const page = await browser.newPage({ viewport: { width: 256, height: 144 } });
    await page.setContent(framePageMarkup());
    await page.addScriptTag({ path: bundlePath });
    const graphics = await page.evaluate(() => {
      const canvas = document.querySelector("canvas")!;
      const gl = canvas.getContext("webgl2");
      if (!gl) return { webgl2: false, shaderCompiled: false, pixels: 0 };
      const vertex = gl.createShader(gl.VERTEX_SHADER)!;
      gl.shaderSource(vertex, "#version 300 es\nin vec4 position; void main(){gl_Position=position;}");
      gl.compileShader(vertex);
      const fragment = gl.createShader(gl.FRAGMENT_SHADER)!;
      gl.shaderSource(fragment, "#version 300 es\nprecision mediump float; out vec4 color; void main(){color=vec4(0.9,0.4,0.1,1.0);}");
      gl.compileShader(fragment);
      const program = gl.createProgram()!;
      gl.attachShader(program, vertex);
      gl.attachShader(program, fragment);
      gl.linkProgram(program);
      gl.useProgram(program);
      const buffer = gl.createBuffer()!;
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, 0, 1]), gl.STATIC_DRAW);
      const location = gl.getAttribLocation(program, "position");
      gl.enableVertexAttribArray(location);
      gl.vertexAttribPointer(location, 2, gl.FLOAT, false, 0, 0);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      const pixel = new Uint8Array(4);
      gl.readPixels(128, 72, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
      return {
        webgl2: true,
        shaderCompiled: gl.getShaderParameter(vertex, gl.COMPILE_STATUS) && gl.getShaderParameter(fragment, gl.COMPILE_STATUS)
          && gl.getProgramParameter(program, gl.LINK_STATUS),
        pixels: pixel[0]! + pixel[1]! + pixel[2]!,
        renderer: gl.getParameter(gl.RENDERER) as string
      };
    });
    await page.evaluate(() => {
      window.FireworksRenderer.initializeScene({
        year: 2026,
        statistics: { commits: 4, pullRequestsCreated: 2, activeDays: 3 },
        coverage: { complete: true }
      }, { fps: 1, duration: 1, seed: 1, width: 256, height: 144 });
      window.FireworksRenderer.renderFrame(0);
    });
    const scenePixels = await countNonBackgroundPixels(await page.screenshot({ type: "png" }));
    const ffmpeg = await commandOutput("ffmpeg", ["-hide_banner", "-encoders"]);
    const ffprobe = await commandOutput("ffprobe", ["-version"]);
    const memory = await readFile("/proc/meminfo", "utf8").catch(() => "");
    const availableMemoryKb = Number(memory.match(/^MemAvailable:\s+(\d+)/m)?.[1] ?? 0);
    const tempProbe = join("/tmp", `.github-fireworks-doctor-${process.pid}`);
    await writeFile(tempProbe, "ok", { flag: "wx" });
    await unlink(tempProbe);
    const tempSpace = await statfs("/tmp");
    const tempFreeBytes = Number(tempSpace.bavail) * Number(tempSpace.bsize);
    if (!graphics.webgl2 || !graphics.shaderCompiled || graphics.pixels === 0 || scenePixels < 20) {
      throw new Error(`Rendering preflight failed: WebGL2 shader, framebuffer, and rendered scene content were not verified (${JSON.stringify({ graphics, scenePixels })}).`);
    }
    if (!ffmpeg.stdout.includes("libx264")) throw new Error("Rendering preflight failed: FFmpeg has no libx264 encoder.");
    return {
      browser: "Chromium",
      webgl2: graphics.webgl2,
      shaderCompiled: graphics.shaderCompiled,
      framebufferPixelSum: graphics.pixels,
      sceneNonBackgroundPixels: scenePixels,
      renderer: graphics.renderer ?? "not reported",
      ffmpeg: "available (libx264)",
      ffprobe: "available",
      outputWritable: true,
      tempWritable: true,
      tempFreeBytes,
      availableMemoryKb
    };
  } finally {
    await browser.close();
  }
}

async function commandOutput(command: string, args: string[]): Promise<{ stdout: string; code: number }> {
  return await new Promise((resolvePromise, reject) => {
    const child = spawn(command, args, { stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8").on("data", (chunk: string) => { stdout += chunk; });
    child.stderr.setEncoding("utf8").on("data", (chunk: string) => { stderr += chunk; });
    child.once("error", reject);
    child.once("close", (code) => {
      if (code !== 0) reject(new Error(`${command} exited with code ${code}: ${stderr.trim().slice(-500)}`));
      else resolvePromise({ stdout, code: code ?? 0 });
    });
  });
}

function waitForProcess(child: ReturnType<typeof spawn>): Promise<void> {
  return new Promise((resolvePromise, reject) => {
    child.once("error", reject);
    child.once("close", (code) => code === 0 ? resolvePromise() : reject(new Error(`ffmpeg exited with code ${code}.`)));
  });
}

async function waitForWritable(input: Writable, data: Buffer): Promise<void> {
  if (!input.write(data)) await once(input, "drain");
}

async function atomicWrite(path: string, data: string | Buffer): Promise<void> {
  const temporary = `${path}.tmp`;
  await writeFile(temporary, data);
  await rename(temporary, path);
}

async function removeTemporary(path: string): Promise<void> {
  try {
    await unlink(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
}

async function setUpPage(browser: Browser, activity: Activity, config: RenderConfig): Promise<Page> {
  const page = await browser.newPage({ viewport: { width: config.width, height: config.height }, deviceScaleFactor: 1 });
  const errors: string[] = [];
  pageErrors.set(page, errors);
  page.on("pageerror", (error) => { errors.push(error.message); });
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  await page.setContent(framePageMarkup());
  await page.addScriptTag({ path: bundlePath });
  await page.evaluate(({ model, settings }) => {
    window.FireworksRenderer.initializeScene(model, settings);
  }, {
    model: activity as unknown as Record<string, unknown>,
    settings: config
  });
  return page;
}

async function captureFrame(page: Page, frameIndex: number): Promise<Buffer> {
  await page.evaluate((frame) => window.FireworksRenderer.renderFrame(frame), frameIndex);
  return page.screenshot({ type: "png" });
}

async function encodeVideo(page: Page, activity: Activity, config: RenderConfig, target: string, progress: (frame: number, total: number) => void): Promise<number> {
  const temporary = `${target}.tmp.mp4`;
  const child = spawn("ffmpeg", [
    "-hide_banner", "-loglevel", "error", "-y",
    "-f", "image2pipe", "-vcodec", "png", "-framerate", String(config.fps), "-i", "pipe:0",
    "-an", "-c:v", "libx264", "-preset", "ultrafast", "-crf", "21",
    "-pix_fmt", "yuv420p", "-movflags", "+faststart", "-r", String(config.fps), temporary
  ], { stdio: ["pipe", "ignore", "pipe"] });
  const input = child.stdin;
  if (!input) throw new Error("FFmpeg input stream could not be opened.");
  let stderr = "";
  child.stderr.setEncoding("utf8").on("data", (chunk: string) => { stderr += chunk; });
  const complete = waitForProcess(child);
  const frames = config.duration * config.fps;
  const started = Date.now();
  try {
    for (let frame = 0; frame < frames; frame += 1) {
      const png = await captureFrame(page, frame);
      await waitForWritable(input, png);
      if (frame % Math.max(1, Math.floor(config.fps / 2)) === 0 || frame === frames - 1) progress(frame + 1, frames);
    }
    input.end();
    await complete;
    await rename(temporary, target);
  } catch (error) {
    input.destroy();
    child.kill("SIGTERM");
    await complete.catch(() => undefined);
    await removeTemporary(temporary);
    throw new Error(`Video rendering failed: ${error instanceof Error ? error.message : String(error)} ${stderr.slice(-400)}`.trim());
  }
  return Date.now() - started;
}

async function writeGif(videoPath: string, gifPath: string, durationSeconds: number): Promise<void> {
  const temporary = `${gifPath}.tmp.gif`;
  const seek = Math.max(0, durationSeconds - 8);
  try {
    await commandOutput("ffmpeg", [
      "-hide_banner", "-loglevel", "error", "-y", "-ss", String(seek), "-i", videoPath,
      "-filter_complex",
      "[0:v]fps=15,scale=800:-1:flags=lanczos,split[s0][s1];[s0]palettegen=stats_mode=diff[p];[s1][p]paletteuse=dither=sierra2_4a",
      "-loop", "0", temporary
    ]);
    await rename(temporary, gifPath);
  } catch (error) {
    await removeTemporary(temporary);
    throw error;
  }
}

export async function renderArtifacts(options: {
  activity: Activity;
  config: RenderConfig;
  directory: string;
  formats: string[];
  overwrite: boolean;
  progress: (frame: number, total: number) => void;
}): Promise<{ files: string[]; elapsedMs: number }> {
  const { activity, config, directory, formats, overwrite, progress } = options;
  await mkdir(directory, { recursive: true });
  const base = `github-fireworks-${activity.year}`;
  const destinations = new Map<string, string>();
  const mp4Requested = formats.includes("mp4");
  const intermediateMp4 = join(directory, `${base}.work.mp4`);
  if (mp4Requested || formats.includes("gif")) {
    destinations.set("mp4", join(directory, mp4Requested ? `${base}.mp4` : `${base}.work.mp4`));
  }
  if (formats.includes("gif")) destinations.set("gif", join(directory, `${base}.gif`));
  if (formats.includes("png")) {
    destinations.set("cover", join(directory, `${base}-cover.png`));
    destinations.set("finale", join(directory, `${base}-finale.png`));
  }
  if (formats.includes("html")) destinations.set("html", join(directory, `${base}.html`));
  if (mp4Requested) destinations.set("mp4", join(directory, `${base}.mp4`));
  if (!overwrite) {
    for (const target of destinations.values()) {
      try {
        await access(target);
        throw new Error(`Output already exists: ${target}. Use --overwrite to replace it.`);
      } catch (error) {
        if (error instanceof Error && error.message.startsWith("Output already exists:")) throw error;
      }
    }
  }

  const browser = await launchRenderer();
  let page: Page | undefined;
  const files: string[] = [];
  const started = Date.now();
  try {
    page = await setUpPage(browser, activity, config);
    if (destinations.has("mp4")) {
      const mp4 = destinations.get("mp4")!;
      await encodeVideo(page, activity, config, mp4, progress);
      if (mp4Requested) files.push(mp4);
    }
    if (destinations.has("cover")) {
      const cover = destinations.get("cover")!;
      const finale = destinations.get("finale")!;
      await atomicWrite(cover, await captureFrame(page, Math.min(config.fps * 2, config.duration * config.fps - 1)));
      await atomicWrite(finale, await captureFrame(page, Math.floor(config.duration * config.fps * 0.88)));
      files.push(cover, finale);
    }
    if (destinations.has("gif")) {
      const gif = destinations.get("gif")!;
      await writeGif(destinations.get("mp4")!, gif, config.duration);
      files.push(gif);
      if (!mp4Requested) await removeTemporary(intermediateMp4);
    }
    if (destinations.has("html")) {
      const bundle = (await readFile(bundlePath, "utf8")).replace(/<\/script/gi, "<\\/script");
      const model = JSON.stringify(activity).replace(/</g, "\\u003c");
      const settings = JSON.stringify(config);
      const html = standaloneHtml(bundle, model, settings);
      const htmlPath = destinations.get("html")!;
      await atomicWrite(htmlPath, html);
      files.push(htmlPath);
    }
    if (pageErrors.get(page)?.length) {
      throw new Error(`Browser rendering reported errors: ${pageErrors.get(page)!.join("; ").slice(0, 1000)}`);
    }
  } finally {
    if (!mp4Requested) await removeTemporary(intermediateMp4);
    if (page) {
      await page.evaluate(() => window.FireworksRenderer.disposeScene()).catch(() => undefined);
      await page.close();
    }
    await browser.close();
  }
  return { files, elapsedMs: Date.now() - started };
}

export async function benchmark(config: RenderConfig, activity: Activity): Promise<{ frames: number; elapsedMs: number; averageFrameMs: number }> {
  const browser = await launchRenderer();
  try {
    const page = await setUpPage(browser, activity, config);
    const frames = Math.min(config.fps * 2, config.duration * config.fps);
    const started = Date.now();
    for (let frame = 0; frame < frames; frame += 1) await captureFrame(page, frame);
    const elapsedMs = Date.now() - started;
    await page.close();
    return { frames, elapsedMs, averageFrameMs: elapsedMs / frames };
  } finally {
    await browser.close();
  }
}

function standaloneHtml(bundle: string, model: string, settings: string): string {
  return `<!doctype html>
<html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="dark"><title>GitHub Fireworks</title><style>
*{box-sizing:border-box}body{margin:0;background:#071522;color:#fff4d8;font:14px system-ui,sans-serif}
#scene{width:100vw;height:calc(100vh - 54px);display:block}nav{height:54px;display:flex;gap:8px;align-items:center;justify-content:center}
button{border:1px solid #7994a5;border-radius:6px;padding:8px 14px;background:#1a3445;color:#fff;cursor:pointer}
#overlay{position:absolute;inset:0 0 54px;pointer-events:none;display:flex;align-items:center;justify-content:center;text-align:center;
font-family:Georgia,serif;text-shadow:0 3px 16px #020913}.title,.metrics,.countdown,.foot,.coverage{position:absolute;transition:opacity .2s}
.title{top:9%;font-size:clamp(28px,5vw,68px)}.metrics{bottom:15%;font:600 clamp(14px,2.4vw,30px) system-ui;color:#ffdda0}
.countdown{top:16%;font:700 clamp(72px,14vw,180px) system-ui;color:#fff1b1}.foot{bottom:7%;font:600 clamp(20px,3vw,42px) system-ui}
.coverage{bottom:3%;font:500 14px system-ui;color:#ffe1a0}
@media(prefers-reduced-motion:reduce){*{scroll-behavior:auto!important}}#error{display:none;padding:2rem;color:#ffd9c9}
</style></head><body><canvas id="scene"></canvas><div id="overlay"><div class="title"></div><div class="metrics"></div>
<div class="countdown"></div><div class="foot"></div><div class="coverage"></div></div><div id="error" role="alert">WebGL2 wird von diesem Browser nicht unterstützt.</div>
<nav><button id="play">Pause</button><button id="restart">Neustart</button><button id="fullscreen">Vollbild</button>
<button id="motion">Bewegung reduzieren</button></nav>
<script>${bundle}</script><script>
const activity=${model},config=${settings},app=window.FireworksRenderer;
const canvas=document.querySelector("#scene"),overlay=document.querySelector("#overlay");
const error=document.querySelector("#error"); let frame=0,timer; const total=config.duration*config.fps;
function step(){app.renderFrame(frame);frame=(frame+1)%total}
try{if(!canvas.getContext("webgl2"))throw Error("webgl2");app.initializeScene(activity,config);timer=setInterval(step,1000/config.fps);step()}
catch(e){canvas.style.display="none";overlay.style.display="none";error.style.display="block"}
document.querySelector("#play").onclick=(e)=>{if(timer){clearInterval(timer);timer=null;e.currentTarget.textContent="Start"}else{timer=setInterval(step,1000/config.fps);e.currentTarget.textContent="Pause"}};
document.querySelector("#restart").onclick=()=>{frame=0;step()};document.querySelector("#fullscreen").onclick=()=>document.documentElement.requestFullscreen?.();
document.querySelector("#motion").onclick=(e)=>{document.body.classList.toggle("reduced");const reduced=document.body.classList.contains("reduced");app.setReducedMotion(reduced);e.currentTarget.setAttribute("aria-pressed",String(reduced))};
document.addEventListener("keydown",e=>{if(e.code==="Space"){e.preventDefault();document.querySelector("#play").click()}if(e.key==="r")document.querySelector("#restart").click()});
document.addEventListener("visibilitychange",()=>{if(document.hidden&&timer){clearInterval(timer);timer=null;document.querySelector("#play").textContent="Start"}});
</script></body></html>`;
}
