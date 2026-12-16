# Architecture

The CLI has three boundaries:

1. `src/github.ts` queries the authenticated GitHub REST API and immediately
   reduces responses to counts. Repository names, commit SHAs, titles, and
   source text are never fields in the exported model.
2. `src/model.ts` validates and allowlists the versioned activity data model.
   The offline renderer accepts only this sanitized projection.
3. `src/renderer/` builds a seeded Three.js scene, advances it by explicit
   frame index, streams PNG frames to FFmpeg, and writes the selected exports.

The browser process receives only the minimized activity object and render
settings. It has no GitHub token or API client. The CLI writes activity JSON,
video/image outputs, a manifest, a short summary, and checksums.

The implementation is currently a compact initial release, not the complete
multi-module architecture in the original proposal. Contribution discovery,
coverage claims, themes, aspect-ratio composition, audio, and resume support
have known gaps; see [privacy](privacy.md) and [performance](performance.md).
