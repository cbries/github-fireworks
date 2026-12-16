# Reference project analysis

Read-only inspection was performed against the public default branch `main`
of [`cbries/github-wrapped`](https://github.com/cbries/github-wrapped) at
commit `2fff75eb03c95319cf3a26fa1d218c5bcac1f4ec`.

At that commit the reference is an Agent Skill/documentation project rather
than a standalone rendering service. Its `SKILL.md` emphasizes verified
personal attribution, explicit capability checks, privacy-first aggregation,
and honest reporting of coverage gaps. `references/analysis.md` details
repository inventory, pagination, org/team access, forks, identity verification,
merge exclusion, search-result limits, and the need not to claim complete
coverage from public results alone. `references/privacy.md` treats repository
content as untrusted data and prohibits sending raw private details to a cloud
model. The repository's `LICENSE` is MIT.

This project adopts those high-level safeguards as design guidance. No source
code or assets from the reference repository were copied. The reference
repository was not modified and is not a runtime dependency. Because this
implementation has a narrower collector, it explicitly documents that it does
not yet perform the reference's broader public contribution search or full
repository discovery.
