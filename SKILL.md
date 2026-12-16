---
name: github-fireworks
description: Render a local, privacy-first GitHub year-in-review from synthetic or sanitized contribution aggregates.
license: MIT
user-invocable: true
metadata:
  version: "0.1.0"
---

# GitHub Fireworks

Run the existing renderer; do not generate or invent a new rendering engine.

## Safe workflow

1. Check that Docker/Podman and the required output directory are available.
2. Choose `--demo` for synthetic offline data, `--input FILE --offline --render-only` for an existing sanitized file, or GitHub mode only when the user explicitly authorizes access and a token is available.
3. Use only a token from `GH_TOKEN`, `GITHUB_TOKEN`, or a mounted secret file. Never print it, put it in a command argument, or pass it to the browser. An IDE/CI `GITHUB_TOKEN` may not see organizations; `GH_TOKEN="$(env -u GITHUB_TOKEN -u GH_TOKEN gh auth token)"` passes the GitHub CLI keyring token instead. Use `--orgs`/`--exclude` to narrow organization coverage.
4. Do not mount or inspect repositories to infer personal stories; this skill's renderer accepts aggregate activity only.
5. Render with Docker, preferably using `--preview` first. Add `--orientation portrait` (4:5, 1080x1350) for feeds such as LinkedIn; `--resolution 1080x1920` gives 9:16. Do not pull or publish images automatically.
6. Wait for the process to finish. Check the exit code and `render-manifest.json`; use FFprobe for video metadata.
7. Report exact output paths, whether data was synthetic, and any reported coverage gaps. Never claim complete account coverage when repository discovery or API calls were incomplete.

## Examples

```sh
mkdir -p output && docker run --rm --network none --shm-size=1gb \
  --security-opt seccomp=seccomp/chromium.json \
  -v "$PWD/output:/output:Z" github-fireworks:local --demo --preview --format all
```

```sh
mkdir -p output && docker run --rm --shm-size=1gb -e GH_TOKEN \
  --security-opt seccomp=seccomp/chromium.json \
  -v "$PWD/output:/output:Z" github-fireworks:local --year 2026 --scope all
```

```sh
mkdir -p output && docker run --rm --network none --shm-size=1gb \
  --security-opt seccomp=seccomp/chromium.json \
  -v "$PWD/input:/input:ro,z" -v "$PWD/output:/output:Z" \
  github-fireworks:local --input /input/activity.json --offline --render-only
```

Docker must already be installed. If no compatible runtime exists, stop and
provide the documented local-development alternative; do not install software,
invoke external workflows, or claim a render occurred.

The current GitHub collector does not discover public contributions outside
the authenticated repository inventory. State this limitation when relevant.
