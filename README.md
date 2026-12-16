# GitHub Fireworks

**Every commit deserves a little fireworks.**

GitHub Fireworks turns verified GitHub contribution counts into a deterministic
procedural winter-city animation. It runs locally in Docker, uses no paid
generation service, and keeps GitHub credentials out of the browser and output.
The renderer is an early, working foundation; several features in the broader
product vision are not implemented yet.

## Watch a real example

<p align="center">
  <a href="docs/samples/github-fireworks-2026/github-fireworks-2026.mp4?raw=true">
    <picture>
      <source media="(prefers-reduced-motion: reduce)" srcset="docs/samples/github-fireworks-2026/github-fireworks-2026-cover.png">
      <img width="68%" src="docs/samples/landscape.webp" alt="Landscape MP4: fireworks over the skyline and a monthly contribution chart">
    </picture>
  </a>
  <a href="docs/samples/github-fireworks-2026-portrait/github-fireworks-2026-portrait.mp4?raw=true">
    <picture>
      <source media="(prefers-reduced-motion: reduce)" srcset="docs/samples/github-fireworks-2026-portrait/github-fireworks-2026-portrait-cover.png">
      <img width="30.6%" src="docs/samples/portrait.webp" alt="Portrait MP4: the same fireworks with contribution counts above the city">
    </picture>
  </a>
</p>

**Full videos** (30 seconds, German text, no audio):
[Landscape MP4 · 16:9](docs/samples/github-fireworks-2026/github-fireworks-2026.mp4?raw=true) ·
[Portrait MP4 · 4:5](docs/samples/github-fireworks-2026-portrait/github-fireworks-2026-portrait.mp4?raw=true)

Open [docs/index.html](docs/index.html) in a browser after cloning to play both
videos or explore the interactive versions. No Docker or token needed.
Both show the same anonymized activity through December 16, 2026. GitHub Search
results were incomplete, so some contributions may be missing.
[Browse all sample files](docs/samples/).

## Run with ChatGPT, Claude or GitHub Copilot

Copy the prompt below into a chat or coding agent. No skill installation is
required. Direct execution needs a terminal and Docker. For a personal recap,
set a [read-only `GH_TOKEN`](docs/github-authentication.md) in the agent's
local environment, **never in chat**. Change the year and time zone as needed.

```text
Create my GitHub Fireworks recap now using the existing renderer at
https://github.com/cbries/github-fireworks. Use the local checkout or clone
the repo. Follow SKILL.md and the Docker examples in README.md. Build
github-fireworks:local if missing. If you can't run Docker, give me the
exact commands to run locally instead.

I authorize read-only GitHub access using the GH_TOKEN I set for this run.
Never ask for or display its value. Use it only to collect my activity once:
--year 2026 --timezone Europe/Berlin --scope all --analyze-only
Mount the folder containing activity.json read-only at /input. Render
without the token:
--input /input/activity.json --offline --render-only --format all
If GH_TOKEN is missing, skip analysis and use --demo --preview --format all
instead. Clearly label the results as synthetic.

Render both landscape (16:9) and portrait (4:5, --orientation portrait)
with Docker networking disabled (--network none). Use a fresh output folder
separate from the analysis. Don't overwrite or publish anything. Check the
exit codes and each render-manifest.json. Verify the MP4s with FFprobe.
Give me the file paths and report any errors or gaps in coverage.
```

## Run a fully offline demo

```sh
docker build -t github-fireworks:local .
mkdir -p output && docker run --rm --network none --shm-size=1gb \
  --security-opt seccomp=seccomp/chromium.json \
  --user "$(id -u):$(id -g)" \
  -v "$PWD/output:/output:Z" \
  github-fireworks:local --demo --preview --format all
```

The demo creates an MP4, animated GIF, two PNG stills, a standalone interactive
HTML file, anonymized activity JSON, a render manifest, and SHA-256 checksums.
All demo counts are synthetic.

## Analyze your GitHub activity

Create a fine-grained token with read-only access to the repositories you want
included, then provide it through the environment (never as a CLI argument):

```sh
export GH_TOKEN=... # keep this value private
mkdir -p output && docker run --rm --shm-size=1gb \
  --security-opt seccomp=seccomp/chromium.json \
  --user "$(id -u):$(id -g)" \
  -e GH_TOKEN \
  -v "$PWD/output:/output:Z" \
  github-fireworks:local --year 2026 --scope all --format all
```

For private repositories, the token must be explicitly granted access and any
organization approval/SSO requirements must be satisfied. Only GitHub API
metadata and contribution records are requested. See
[GitHub authentication](docs/github-authentication.md) and
[coverage limits](docs/privacy.md).

### Include organization repositories

Like the sister project *github-wrapped*, the collector enumerates
`/user/repos?visibility=all&affiliation=owner,collaborator,organization_member`,
unions `/user/orgs` with every organization that owns one of those repositories,
reads `/orgs/{org}/repos?type=all`, deduplicates by repository id, and (for
`--scope all`) adds a Search API supplement for contributions to repositories
outside that inventory.

Organization visibility depends on the token. A shell `GITHUB_TOKEN` (for
example from an IDE or CI) often sees fewer repositories than your GitHub CLI
login. To use the `gh` keyring token without printing it:

```sh
mkdir -p output && GH_TOKEN="$(env -u GITHUB_TOKEN -u GH_TOKEN gh auth token)" \
  docker run --rm --shm-size=1gb \
  --security-opt seccomp=seccomp/chromium.json \
  --user "$(id -u):$(id -g)" \
  -e GH_TOKEN \
  -v "$PWD/output:/output:Z" \
  github-fireworks:local --year 2026 --timezone Europe/Berlin --scope all --format all
```

- `--scope personal|org|all` selects repositories owned by you, by
  organizations, or both.
- `--orgs ORG1,ORG2` restricts organization repositories to an allowlist.
- `--exclude OWNER` or `--exclude OWNER/REPO` (comma-separated) always wins.
- `--no-search` disables the Search API supplement (it is also skipped when
  `--orgs` or `--exclude` is set, because search results cannot be filtered
  reliably). Search results are capped at 1,000 per query; when the cap is hit,
  coverage is reported as incomplete.

Classic tokens need `read:org` for private organization membership; SSO-enabled
organizations must authorize the token, and fine-grained tokens must be approved
by the organization owner.

## Offline rendering

Use the included synthetic input or a sanitized activity export:

```sh
mkdir -p output && docker run --rm --network none --shm-size=1gb \
  --security-opt seccomp=seccomp/chromium.json \
  --user "$(id -u):$(id -g)" \
  -v "$PWD/examples:/input:ro,z" -v "$PWD/output:/output:Z" \
  github-fireworks:local --input /input/demo-data.json --offline --render-only --format all
```

To export only the minimized model, use `--analyze-only`; it does not start
Chromium. To inspect the environment, run `--doctor`.

## CLI

Run `github-fireworks --help` for the supported flags. Implemented options
include `--year`, `--timezone`, `--scope`, `--orgs`, `--exclude`, `--no-search`, `--input`, `--token-file`, `--output`,
`--format`, `--duration`, `--fps`, `--resolution`, `--orientation`, `--seed`, `--preview`,
`--benchmark`, `--overwrite`, `--fail-on-partial`, `--json-progress`,
`--offline`, `--demo`, `--analyze-only`, `--render-only`, `--doctor`,
`--config`, `--version`, and `--help`. Unsupported options intentionally fail
instead of being silently ignored.

Formats are `mp4`, `gif`, `png`, `html`, `all`, or a comma-separated selection.
The renderer currently uses 1280x720, 30 FPS, and 30 seconds by default;
`--preview` defaults to 960x540, 24 FPS, and 12 seconds.

`--orientation portrait` renders a 4:5 portrait video (1080x1350, preview
720x900) for LinkedIn or Instagram feeds; `--resolution 1080x1920` gives 9:16
(stories). Any resolution taller than wide uses the portrait layout. Portrait
output goes to `github-fireworks-<year>-portrait/`, so both orientations can
coexist. Overlay text scales with the frame and stays readable at about 550 px
width, the typical size of a feed video.

## Development

Requirements for local development: Node.js 22, npm, FFmpeg with libx264, and
Playwright's Chromium. The end-user Docker image bundles the runtime.

```sh
npm ci
npm run typecheck
npm test
npm run build
npx playwright install --with-deps chromium
```

The compose demo is `docker compose up --build`; offline configuration is
`docker compose -f compose.offline.yaml up --build`. Compose runs as UID/GID
1000 by default; if your user differs, run
`GF_UID=$(id -u) GF_GID=$(id -g) docker compose up --build`.

Chromium sandbox support is required by the default renderer. Docker's default
seccomp profile blocks it, so the commands above use
[`seccomp/chromium.json`](seccomp/README.md), which only additionally allows
the namespace syscalls the sandbox needs. Volume mounts use `:Z`/`:z` so
SELinux hosts (Fedora, RHEL) permit container access; other hosts ignore it.
Do not work around a sandbox failure by running privileged or disabling
container security; see [troubleshooting](docs/troubleshooting.md).

## Current scope

Implemented: deterministic Three.js scene and fireworks, synthetic demo,
offline activity input, read-only GitHub repository collection and basic
contribution aggregation, privacy allowlisting, headless WebGL2 preflight,
streamed MP4 encoding, GIF/PNG/HTML exports, Docker packaging, and focused
automated tests.

Not implemented: broad GitHub Search discovery outside repositories returned
by the authenticated repository inventory; per-repository search for issues or
releases; explicit repository include/exclude filters; organization-specific
repository enumeration beyond accessible inventory; full motion/quality
presets, audio, render resume/checkpoints, configurable per-format GIF
highlight, responsive aspect-ratio-specific camera paths, and an exhaustive
visual acceptance review. Private activity coverage must therefore be reported
as partial whenever an accessible repository fails, and cannot be described as
an exhaustive account-wide contribution history.

There has not been a public image or release. `ghcr.io/cbries/github-fireworks`
is a planned registry path only, not a currently available image.

## Licenses

Project source is MIT licensed. Third-party dependencies retain their own
licenses; FFmpeg and the platform-provided fonts are not redistributed as
source assets by this repository. Review the dependency notices and the
licenses of the container base layers before redistributing a built image.

See [architecture](docs/architecture.md), [rendering](docs/rendering.md),
[privacy](docs/privacy.md), [troubleshooting](docs/troubleshooting.md), and
[contributing](CONTRIBUTING.md).
