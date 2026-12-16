# Troubleshooting

- **`--doctor` cannot start Chromium:** rebuild the image and confirm the
  runtime architecture is supported by Playwright Chromium.
- **Chromium reports `No usable sandbox`:** the runtime must allow Chromium's
  sandbox for the non-root user (including the needed user-namespace support).
  This project's default keeps the Chromium sandbox enabled; do not add
  `--privileged`, `SYS_ADMIN`, or an unconfined seccomp profile as a workaround.
  On Ubuntu 24.04 runners, AppArmor can restrict user namespaces for Playwright's
  Chromium. CI therefore runs `--doctor` and all four export formats in the
  container job. The Node job checks the CLI with `--demo --analyze-only`.
  With Docker, pass `--security-opt seccomp=seccomp/chromium.json` (see
  [seccomp/README.md](../seccomp/README.md)). Rootless Podman is an alternative:

  ```sh
  podman build -t github-fireworks:local .
  podman run --rm --network none --shm-size=1gb \
    --userns=keep-id:uid=10001,gid=10001 \
    -v "$PWD/output:/output:Z" \
    github-fireworks:local --demo --preview --format all
  ```
- **WebGL2 or framebuffer test fails:** software rendering may be unavailable
  in the container/host. Do not treat a successful browser launch as proof of
  rendering support.
- **Chromium exits for shared-memory reasons:** increase Docker shared memory,
  for example `--shm-size=1gb` or the Compose `shm_size` setting.
- **FFmpeg has no `libx264`:** use a compatible FFmpeg build; preflight fails
  before rendering.
- **GitHub `401`/`403`:** confirm token expiry, selected repositories,
  organization approval, SSO, and endpoint permissions. The token is never
  included in the error message.
- **Partial coverage:** inspect the aggregate `repositoriesIncomplete` count.
  The application deliberately does not reveal failed repository names.
- **`EACCES: permission denied` on `/output`:** the container user cannot write
  the mounted folder. On SELinux hosts add `:Z` to the volume
  (`-v "$PWD/output:/output:Z"`). Also make sure `--user` (or `GF_UID`/`GF_GID`
  for Compose) matches the folder owner (`stat -c %u:%g output`). If the folder
  is missing, Docker creates it as `root`; recover with
  `rmdir output && mkdir output` (it is empty) and keep `mkdir -p output` before
  `docker run`.
- **Output already exists:** choose a new output directory or explicitly pass
  `--overwrite`.
- **Low speed or memory pressure:** use `--preview` to reduce dimensions,
  duration, and frame rate.

For a fully offline run use `--demo`, or provide a minimized activity file with
`--offline --render-only`.
