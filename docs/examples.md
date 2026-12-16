# Examples

All examples use synthetic data.

```sh
mkdir -p output && docker run --rm --network none --shm-size=1gb \
  --security-opt seccomp=seccomp/chromium.json \
  -v "$PWD/output:/output:Z" github-fireworks:local --demo --preview --format all
```

Render the supplied offline JSON:

```sh
mkdir -p output && docker run --rm --network none --shm-size=1gb \
  --security-opt seccomp=seccomp/chromium.json \
  -v "$PWD/examples:/input:ro,z" -v "$PWD/output:/output:Z" \
  github-fireworks:local --input /input/demo-data.json --offline --render-only --format mp4,png
```

Use an alternate deterministic seed:

```sh
mkdir -p output && docker run --rm --network none --shm-size=1gb \
  --security-opt seccomp=seccomp/chromium.json \
  -v "$PWD/output:/output:Z" github-fireworks:local --demo --preview --seed 44 --format mp4
```
