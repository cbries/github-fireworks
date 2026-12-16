#!/usr/bin/env node
import { createHash } from "node:crypto";
import { mkdir, readFile, rename, stat, writeFile } from "node:fs/promises";
import { spawn } from "node:child_process";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describeError } from "./errors.js";
import { collectGitHubActivity, resolveToken } from "./github.js";
import { createDemoActivity, sanitizeActivity, type Activity } from "./model.js";
import { benchmark, preflight, renderArtifacts, type RenderConfig } from "./renderer/index.js";

type Options = {
  year?: number;
  timezone?: string;
  scope?: "all" | "personal" | "org";
  orgs?: string[];
  exclude?: string[];
  noSearch: boolean;
  output?: string;
  input?: string;
  tokenFile?: string;
  configFile?: string;
  format?: string;
  duration?: number;
  fps?: number;
  resolution?: string;
  orientation?: "landscape" | "portrait";
  seed?: number;
  demo: boolean;
  analyzeOnly: boolean;
  renderOnly: boolean;
  offline: boolean;
  doctor: boolean;
  preview: boolean;
  overwrite: boolean;
  failOnPartial: boolean;
  jsonProgress: boolean;
  benchmark: boolean;
  help: boolean;
  version: boolean;
};

const cliKeys = new Set<string>();

function usage(): string {
  return `github-fireworks - a private, deterministic GitHub year-in-review

Usage:
  github-fireworks --demo [options]
  github-fireworks --year 2026 [options]
  github-fireworks --input activity.json --render-only [options]

Modes:
  --demo                   Render synthetic sample data; makes no API requests
  --input FILE --offline   Load and sanitize a previously exported activity JSON file
  --render-only            Render --input only; never contacts GitHub
  --analyze-only           Write anonymized activity.json without starting Chromium
  --doctor                 Verify Chromium, WebGL2 pixels, FFmpeg and output permissions

Options:
  --year YEAR              Calendar year to analyze (default: current year)
  --timezone ZONE          IANA timezone (default: UTC)
  --scope SCOPE            all, personal, or org (default: all)
  --orgs A,B               Only these organizations (checked directly, even without membership)
  --exclude OWNER[/REPO]   Comma-separated owners or repositories to skip; always wins
  --no-search              Skip Search API supplementation for repositories outside the inventory
  --input FILE             Offline activity input
  --token-file FILE        Read a GitHub token from a mounted secret
  --output DIR             Output root (default: /output)
  --format FORMAT          mp4, gif, png, html, or all (default: all)
  --duration SECONDS       Animation length, 1..120 (default: 30)
  --fps FPS                Frames per second, 1..60 (default: 30)
  --resolution WxH         Output size (default: 1280x720; portrait 1080x1350)
  --orientation MODE       landscape or portrait (4:5, e.g. for LinkedIn/Instagram feeds);
                           any --resolution taller than wide also renders the portrait layout
  --seed INTEGER           Deterministic scene seed (default: 2026)
  --preview                Fast preview defaults: 960x540 (portrait 720x900), 24 FPS, 12 seconds
  --benchmark              Benchmark a representative two-second sample
  --overwrite              Replace existing output files
  --fail-on-partial        Return exit code 2 if repository coverage is incomplete
  --json-progress          Emit progress as JSON Lines
  --config FILE            Read supported options from a JSON config file
  --offline                Require --input; network access is never used
  --help                   Show this help
  --version                Show version

GitHub authentication is read from GH_TOKEN or GITHUB_TOKEN, or --token-file.
The token is never passed to Chromium or written to generated files.
Exit codes: 0 complete, 1 execution/validation error, 2 partial coverage or invalid options.`;
}

function parseArgs(args: string[]): Options {
  const result: Options = {
    demo: false, noSearch: false, analyzeOnly: false, renderOnly: false, offline: false, doctor: false,
    preview: false, overwrite: false, failOnPartial: false, jsonProgress: false,
    benchmark: false, help: false, version: false
  };
  const valueOptions = new Map<string, (value: string) => void>([
    ["--year", (value) => { result.year = parseInteger(value, "year", 2008, 9998); }],
    ["--timezone", (value) => { result.timezone = value; }],
    ["--scope", (value) => {
      if (value !== "all" && value !== "personal" && value !== "org") throw new Error("--scope must be all, personal, or org.");
      result.scope = value;
    }],
    ["--orgs", (value) => { result.orgs = parseList(value, "orgs"); }],
    ["--exclude", (value) => { result.exclude = parseList(value, "exclude"); }],
    ["--output", (value) => { result.output = value; }],
    ["--input", (value) => { result.input = value; }],
    ["--token-file", (value) => { result.tokenFile = value; }],
    ["--config", (value) => { result.configFile = value; }],
    ["--format", (value) => { result.format = value; }],
    ["--duration", (value) => { result.duration = parseInteger(value, "duration", 1, 120); }],
    ["--fps", (value) => { result.fps = parseInteger(value, "fps", 1, 60); }],
    ["--resolution", (value) => {
      if (!/^\d{3,5}x\d{3,5}$/.test(value)) throw new Error("--resolution must look like 1280x720.");
      const [width, height] = value.split("x").map(Number);
      if (width! < 320 || width! > 3840 || height! < 320 || height! > 3840) throw new Error("Resolution dimensions must be from 320 to 3840 pixels.");
      result.resolution = value;
    }],
    ["--orientation", (value) => { result.orientation = parseOrientation(value); }],
    ["--seed", (value) => { result.seed = parseInteger(value, "seed", 0, 2_147_483_647); }]
  ]);
  const boolOptions: Record<string, keyof Options> = {
    "--demo": "demo", "--analyze-only": "analyzeOnly", "--render-only": "renderOnly",
    "--offline": "offline", "--doctor": "doctor", "--preview": "preview",
    "--overwrite": "overwrite", "--fail-on-partial": "failOnPartial",
    "--json-progress": "jsonProgress", "--benchmark": "benchmark", "--no-search": "noSearch",
    "--help": "help", "-h": "help", "--version": "version"
  };
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index]!;
    if (arg.startsWith("--") && arg.includes("=")) {
      const [key, ...rest] = arg.split("=");
      const setter = valueOptions.get(key!);
      if (!setter) throw new Error(`Unknown option: ${key}`);
      cliKeys.add(key!);
      setter(rest.join("="));
      continue;
    }
    if (valueOptions.has(arg)) {
      const value = args[index + 1];
      if (!value || value.startsWith("--")) throw new Error(`${arg} requires a value.`);
      cliKeys.add(arg);
      valueOptions.get(arg)!(value);
      index += 1;
    } else if (arg in boolOptions) {
      Object.assign(result, { [boolOptions[arg]!]: true });
      cliKeys.add(arg);
    } else {
      throw new Error(`Unknown option: ${arg}`);
    }
  }
  return result;
}

function parseList(value: string, label: string): string[] {
  const items = value.split(",").map((item) => item.trim()).filter(Boolean);
  if (!items.length || items.some((item) => !/^[A-Za-z0-9][A-Za-z0-9-]*(\/[A-Za-z0-9._-]+)?$/.test(item))) {
    throw new Error(`--${label} must be a comma-separated list of GitHub owners${label === "exclude" ? " or owner/repo names" : ""}.`);
  }
  if (label === "orgs" && items.some((item) => item.includes("/"))) throw new Error("--orgs accepts organization logins only.");
  return items;
}

function parseInteger(value: string, label: string, minimum: number, maximum: number): number {
  const number = Number(value);
  if (!Number.isInteger(number) || number < minimum || number > maximum) {
    throw new Error(`--${label} must be an integer from ${minimum} to ${maximum}.`);
  }
  return number;
}

function validTimezone(timezone: string): string {
  try {
    new Intl.DateTimeFormat("en", { timeZone: timezone });
    return timezone;
  } catch {
    throw new Error(`Invalid IANA timezone: ${timezone}`);
  }
}

async function applyConfig(options: Options): Promise<Options> {
  let config: Record<string, unknown> = {};
  if (options.configFile) {
    const parsed: unknown = JSON.parse(await readFile(options.configFile, "utf8"));
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) throw new Error("Config file must contain a JSON object.");
    config = parsed as Record<string, unknown>;
    const supported = new Set(["year", "timezone", "scope", "orgs", "exclude", "output", "format", "duration", "fps", "resolution", "orientation", "seed"]);
    const unsupported = Object.keys(config).filter((key) => !supported.has(key));
    if (unsupported.length) throw new Error(`Unsupported config key: ${unsupported[0]}`);
  }
  const env = process.env;
  const value = <T>(key: string, configKey: string, envKey: string, cliKey: string, current: T | undefined, parse: (raw: unknown) => T): T | undefined => {
    if (cliKeys.has(cliKey)) return current;
    if (env[envKey] !== undefined) return parse(env[envKey]);
    if (config[configKey] !== undefined) return parse(config[configKey]);
    return current;
  };
  const year = value("year", "year", "GF_YEAR", "--year", options.year, (raw) => parseInteger(String(raw), "year", 2008, 9998));
  const timezone = value("timezone", "timezone", "GF_TIMEZONE", "--timezone", options.timezone, (raw) => validTimezone(String(raw)));
  const scope = value("scope", "scope", "GF_SCOPE", "--scope", options.scope, (raw) => {
    if (raw !== "all" && raw !== "personal" && raw !== "org") throw new Error("scope must be all, personal, or org.");
    return raw;
  });
  const listValue = (raw: unknown, label: string) => parseList(Array.isArray(raw) ? raw.join(",") : String(raw), label);
  const orgs = value("orgs", "orgs", "GF_ORGS", "--orgs", options.orgs, (raw) => listValue(raw, "orgs"));
  const exclude = value("exclude", "exclude", "GF_EXCLUDE", "--exclude", options.exclude, (raw) => listValue(raw, "exclude"));
  const output = value("output", "output", "GF_OUTPUT", "--output", options.output, (raw) => String(raw));
  const format = value("format", "format", "GF_FORMAT", "--format", options.format, (raw) => String(raw));
  const duration = value("duration", "duration", "GF_DURATION", "--duration", options.duration, (raw) => parseInteger(String(raw), "duration", 1, 120));
  const fps = value("fps", "fps", "GF_FPS", "--fps", options.fps, (raw) => parseInteger(String(raw), "fps", 1, 60));
  const resolution = value("resolution", "resolution", "GF_RESOLUTION", "--resolution", options.resolution, (raw) => String(raw));
  const orientation = value("orientation", "orientation", "GF_ORIENTATION", "--orientation", options.orientation, (raw) => parseOrientation(String(raw)));
  const seed = value("seed", "seed", "GF_SEED", "--seed", options.seed, (raw) => parseInteger(String(raw), "seed", 0, 2_147_483_647));
  if (year !== undefined) options.year = year;
  if (timezone !== undefined) options.timezone = timezone;
  if (scope !== undefined) options.scope = scope;
  if (orgs !== undefined) options.orgs = orgs;
  if (exclude !== undefined) options.exclude = exclude;
  if (output !== undefined) options.output = output;
  if (format !== undefined) options.format = format;
  if (duration !== undefined) options.duration = duration;
  if (fps !== undefined) options.fps = fps;
  if (resolution !== undefined) options.resolution = resolution;
  if (orientation !== undefined) options.orientation = orientation;
  if (seed !== undefined) options.seed = seed;
  return options;
}

function progress(options: Options, stage: string, message: string, fields: Record<string, unknown> = {}): void {
  if (options.jsonProgress) {
    process.stdout.write(`${JSON.stringify({ type: "progress", stage, message, ...fields })}\n`);
  } else {
    process.stdout.write(`[${stage}] ${message}\n`);
  }
}

async function atomicJson(path: string, value: unknown): Promise<void> {
  const temporary = `${path}.tmp`;
  await writeFile(temporary, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600 });
  await rename(temporary, path);
}

async function checksum(path: string): Promise<string> {
  const bytes = await readFile(path);
  return createHash("sha256").update(bytes).digest("hex");
}

async function validateVideo(path: string): Promise<Record<string, unknown>> {
  const { stdout } = await new Promise<{ stdout: string; code: number }>((resolvePromise, reject) => {
    const child = spawn("ffprobe", ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=codec_name,width,height,pix_fmt,r_frame_rate,nb_frames,duration", "-of", "json", path], { stdio: ["ignore", "pipe", "pipe"] });
    let output = "";
    let errors = "";
    child.stdout.setEncoding("utf8").on("data", (chunk: string) => { output += chunk; });
    child.stderr.setEncoding("utf8").on("data", (chunk: string) => { errors += chunk; });
    child.once("error", reject);
    child.once("close", (code) => code === 0 ? resolvePromise({ stdout: output, code }) : reject(new Error(`ffprobe failed: ${errors}`)));
  });
  const parsed = JSON.parse(stdout) as { streams?: Array<Record<string, unknown>> };
  const stream = parsed.streams?.[0];
  if (!stream || stream.codec_name !== "h264" || stream.pix_fmt !== "yuv420p") throw new Error("Output video failed H.264/yuv420p validation.");
  return stream;
}

function parseOrientation(value: string): "landscape" | "portrait" {
  if (value !== "landscape" && value !== "portrait") throw new Error("--orientation must be landscape or portrait.");
  return value;
}

function resolution(options: Options): { width: number; height: number } {
  const portrait = options.orientation === "portrait";
  const value = options.resolution ?? (portrait ? (options.preview ? "720x900" : "1080x1350") : (options.preview ? "960x540" : "1280x720"));
  if (!/^\d{3,5}x\d{3,5}$/.test(value)) throw new Error("--resolution must look like 1280x720.");
  const [width, height] = value.split("x").map(Number);
  if (width! < 320 || width! > 3840 || height! < 320 || height! > 3840) throw new Error("Resolution dimensions must be from 320 to 3840 pixels.");
  return { width: width!, height: height! };
}

async function readInput(path: string): Promise<Activity> {
  const parsed: unknown = JSON.parse(await readFile(path, "utf8"));
  const clean = sanitizeActivity(parsed);
  return { ...clean, source: "offline" };
}

async function main(): Promise<void> {
  const parsed = parseArgs(process.argv.slice(2));
  if (parsed.help) { process.stdout.write(usage()); return; }
  if (parsed.version) {
    const packagePath = resolve(dirname(fileURLToPath(import.meta.url)), "../../package.json");
    const manifest = JSON.parse(await readFile(packagePath, "utf8")) as { version: string };
    process.stdout.write(`${manifest.version}\n`);
    return;
  }
  const options = await applyConfig(parsed);
  if (options.demo && (options.input || options.renderOnly || options.offline)) {
    throw new Error("--demo cannot be combined with --input, --offline, or --render-only.");
  }
  if (options.analyzeOnly && options.renderOnly) throw new Error("--analyze-only and --render-only are mutually exclusive.");
  if ((options.renderOnly || options.offline) && !options.input) throw new Error("--offline and --render-only require --input.");
  if (options.doctor && (options.demo || options.input || options.analyzeOnly || options.renderOnly)) {
    throw new Error("--doctor is a standalone diagnostic mode.");
  }
  const year = options.year ?? new Date().getFullYear();
  const timezone = validTimezone(options.timezone ?? "UTC");
  const outputRoot = resolve(options.output ?? "/output");
  await mkdir(outputRoot, { recursive: true });
  const formatText = options.format ?? "all";
  const formats = formatText === "all" ? ["mp4", "gif", "png", "html"] : formatText.split(",").map((item) => item.trim());
  const supportedFormats = new Set(["mp4", "gif", "png", "html"]);
  if (!formats.length || formats.some((format) => !supportedFormats.has(format))) {
    throw new Error("--format must be mp4, gif, png, html, all, or a comma-separated combination.");
  }
  const size = resolution(options);

  if (options.doctor) {
    const report = await preflight(outputRoot);
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
    return;
  }

  const activity = options.input
    ? await readInput(options.input)
    : options.demo
      ? createDemoActivity(year)
      : await collectFromGitHub(options, year, timezone);
  const baseName = `github-fireworks-${activity.year}${size.height > size.width ? "-portrait" : ""}`;
  const directory = join(outputRoot, baseName);
  await mkdir(directory, { recursive: true });
  const activityPath = join(directory, "activity.json");
  if (!options.overwrite) {
    const planned = [
      activityPath,
      ...((formats.includes("mp4") || formats.includes("gif")) ? [join(directory, `${baseName}.mp4`)] : []),
      ...(formats.includes("gif") ? [join(directory, `${baseName}.gif`)] : []),
      ...(formats.includes("png") ? [join(directory, `${baseName}-cover.png`), join(directory, `${baseName}-finale.png`)] : []),
      ...(formats.includes("html") ? [join(directory, `${baseName}.html`)] : []),
      ...(!options.analyzeOnly ? [join(directory, "render-manifest.json"), join(directory, "summary.md"), join(directory, "checksums.sha256")] : [])
    ];
    for (const path of planned) await assertNewFile(path);
  }
  await atomicJson(activityPath, activity);
  if (options.analyzeOnly) {
    progress(options, "01/01", "Anonymized activity model written.", { output: "activity.json" });
    return;
  }
  if (options.failOnPartial && !activity.coverage.complete) {
    process.stderr.write("Analysis is incomplete; rendering stopped because --fail-on-partial was set.\n");
    process.exitCode = 2;
    return;
  }
  if (activity.statistics.commits + activity.statistics.pullRequestsCreated === 0 && !activity.synthetic) {
    throw new Error("No verified personal contributions were found. No personal recap was generated; try --demo for sample output.");
  }

  const defaults = options.preview
    ? { duration: 12, fps: 24 }
    : { duration: 30, fps: 30 };
  const config: RenderConfig = {
    duration: options.duration ?? defaults.duration,
    fps: options.fps ?? defaults.fps,
    seed: options.seed ?? 2026,
    ...size
  };
  progress(options, "01/04", "Checking rendering environment.");
  const diagnostics = await preflight(outputRoot);
  if (options.benchmark) {
    const measured = await benchmark({ ...config, duration: Math.min(config.duration, 2) }, activity);
    progress(options, "benchmark", "Measured representative rendering performance.", {
      ...measured, renderer: diagnostics.renderer, resolution: `${config.width}x${config.height}`
    });
    return;
  }
  progress(options, "02/04", "Rendering deterministic frames.", { totalFrames: config.duration * config.fps });
  const result = await renderArtifacts({
    activity, config, directory, formats, overwrite: options.overwrite, baseName,
    progress: (frame, total) => progress(options, "02/04", `Rendered ${frame}/${total} frames.`, { frame, total })
  });
  const outputMetadata: Record<string, unknown> = {};
  const validations: Record<string, unknown> = {};
  for (const file of result.files) {
    outputMetadata[file.split("/").pop()!] = await checksum(file);
    if (file.endsWith(".mp4")) validations.video = await validateVideo(file);
  }
  const manifest = {
    applicationVersion: "0.1.0", schemaVersion: 1, year: activity.year,
    period: activity.period, coverage: activity.coverage, durationSeconds: config.duration,
    fps: config.fps, resolution: `${config.width}x${config.height}`, seed: config.seed,
    renderer: diagnostics.renderer, framesRendered: config.duration * config.fps,
    renderDurationMs: result.elapsedMs, outputChecksumsSha256: outputMetadata, validation: validations
  };
  await atomicJson(join(directory, "render-manifest.json"), manifest);
  const summary = [
    `# GitHub Fireworks ${activity.year}`,
    "",
    activity.synthetic ? "This is a synthetic demo; the figures do not represent a real GitHub account." : "This recap contains only verified, aggregated contribution counts.",
    `Coverage: ${activity.coverage.complete
      ? "complete for the repositories visible to this token"
      : activity.coverage.repositoriesIncomplete === 0
        ? "all visible repositories were analyzed, but the Search API supplement was capped or incomplete, so contributions outside them may be missing"
        : "partial; some repositories could not be analyzed"}.`,
    `Repositories checked: ${activity.coverage.repositoriesChecked}; incomplete: ${activity.coverage.repositoriesIncomplete}.`,
    `Commits: ${activity.statistics.commits}; pull requests created: ${activity.statistics.pullRequestsCreated}; active days: ${activity.statistics.activeDays}.`,
    "The scene is generated from anonymized aggregates. Repository names, titles, code, and identifiers are not included.",
    "",
    `Rendering: ${config.width}x${config.height}, ${config.fps} FPS, ${config.duration} seconds.`,
    `Files: ${result.files.map((file) => file.split("/").pop()).join(", ")}`
  ].join("\n");
  await writeFile(join(directory, "summary.md"), `${summary}\n`);
  if (formats.includes("mp4")) {
    progress(options, "03/04", "Video validated with FFprobe.", { validation: validations.video });
  }
  await writeChecksums(directory, [...result.files, join(directory, "activity.json"), join(directory, "render-manifest.json"), join(directory, "summary.md")]);
  progress(options, "04/04", `Finished in ${(result.elapsedMs / 1000).toFixed(1)} seconds.`, { files: result.files.length });
  if (!activity.coverage.complete) process.exitCode = 2;
}

async function collectFromGitHub(options: Options, year: number, timezone: string): Promise<Activity> {
  const token = await resolveToken(options.tokenFile);
  if (!token) throw new Error("GitHub mode requires GH_TOKEN, GITHUB_TOKEN, or --token-file. Use --demo for an offline example.");
  progress(options, "01/04", "Reading authorized repository metadata.");
  return collectGitHubActivity({
    token, year, timezone, scope: options.scope ?? "all",
    ...(options.orgs ? { organizations: options.orgs } : {}),
    ...(options.exclude ? { exclude: options.exclude } : {}),
    search: !options.noSearch,
    onProgress: (message, fields) => progress(options, "01/04", message, fields)
  });
}

async function writeChecksums(directory: string, files: string[]): Promise<void> {
  const lines: string[] = [];
  for (const path of files) {
    const name = path.slice(directory.length + 1);
    lines.push(`${await checksum(path)}  ${name}`);
  }
  await writeFile(join(directory, "checksums.sha256"), `${lines.sort().join("\n")}\n`);
}

async function assertNewFile(path: string): Promise<void> {
  try {
    await stat(path);
    throw new Error(`Output already exists: ${path}. Use --overwrite to replace it.`);
  } catch (error) {
    if (error instanceof Error && error.message.startsWith("Output already exists:")) throw error;
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
}

main().catch(async (error: unknown) => {
  process.stderr.write(`github-fireworks: ${await describeError(error)}\n`);
  process.exitCode = 1;
});
