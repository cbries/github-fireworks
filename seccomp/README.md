# Chromium seccomp profile

`chromium.json` is Docker's default seccomp profile from
[moby/profiles](https://github.com/moby/profiles/blob/9ee3204f0d0cfa19ca2c6a7b0fcf5a2b353954ae/seccomp/default.json)
(commit `9ee3204f0d0cfa19ca2c6a7b0fcf5a2b353954ae`, Apache-2.0) with one added
rule: `clone`, `unshare`, and `setns` are allowed without `CAP_SYS_ADMIN`.

Chromium's sandbox needs these calls to create unprivileged user/PID/network
namespaces for its renderer processes. The container still runs as a non-root
user with no added capabilities, and all other default restrictions stay in
place. This is far narrower than `--privileged`, `--cap-add SYS_ADMIN`, or
`seccomp=unconfined`, which must not be used.

Regenerate after updating the pinned upstream commit:

```sh
curl -fsSL https://raw.githubusercontent.com/moby/profiles/<commit>/seccomp/default.json \
  | python3 -c 'import json,sys; p=json.load(sys.stdin); p["syscalls"].append({"names":["clone","unshare","setns"],"action":"SCMP_ACT_ALLOW","comment":"Chromium namespace sandbox (unprivileged user namespaces)"}); print(json.dumps(p, indent=2))' \
  > seccomp/chromium.json
```

Rootless Podman usually does not need this profile.
