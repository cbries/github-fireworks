# Contributing

Use Node.js 22 and npm. Run `npm ci`, `npm run typecheck`, `npm test`, and
`npm run build` before submitting a change. For rendering changes, build the
container and run `--doctor` plus a short synthetic `--demo --preview`.

Never use real credentials or private repository exports in tests. Add
synthetic fixtures and focused tests. Do not publish images, releases, or
personal activity data as part of a contribution.
