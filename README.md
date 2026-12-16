# GitHub Fireworks

**Every commit deserves a little fireworks.**

GitHub Fireworks turns verified GitHub contribution counts into a deterministic
procedural winter-city animation. It runs locally in Docker, uses no paid
generation service, and keeps GitHub credentials out of the browser and output.
The renderer is an early, working foundation; several features in the broader
product vision are not implemented yet.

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
include `--year`, `--timezone`, `--scope`, `--input`, `--token-file`, `--output`,
`--format`, `--duration`, `--fps`, `--resolution`, `--seed`, `--preview`,
`--benchmark`, `--overwrite`, `--fail-on-partial`, `--json-progress`,
`--offline`, `--demo`, `--analyze-only`, `--render-only`, `--doctor`,
`--config`, `--version`, and `--help`. Unsupported options intentionally fail
instead of being silently ignored.

Formats are `mp4`, `gif`, `png`, `html`, `all`, or a comma-separated selection.
The renderer currently uses 1280x720, 30 FPS, and 30 seconds by default;
`--preview` defaults to 640x360, 10 FPS, and 4 seconds.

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
