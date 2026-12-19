# Agent instructions

arrowsmith is arrow geometry for diagrams: arrows attached to shapes (rectangles, circles or any polygon, turned or not) or free at a point, routed straight, curved, along an arc or in square elbows, with elbow segments moved by hand, labels, arrowheads and an elastic pull on an end dragged off its shape. Published to npm as `arrowsmith`.

## Layout

- `src/arrows.ts`: targets, bindings, routes, elbows and labels. Most of the package.
- `src/arc.ts`, `src/curve.ts`, `src/polygon.ts`: circular arcs, bezier chains and polygon math under the routes.
- `src/heads.ts`: arrowheads. `src/tether.ts`: the elastic pull. `src/path.ts`: SVG path data.
- `src/index.ts`: the public API, exported by name.
- `README.md`: the quick start and the few recipes most users need. `API.md`: every export, by what it's for.
- `demo/`: shapes to drag with arrows between them, plain DOM and SVG.

## Commands

```sh
pnpm install
pnpm test        # vitest, src/*.test.ts
pnpm typecheck   # tsc, src and demo, then src on its own without the DOM
pnpm build       # tsdown: dist/index.js (ESM) and dist/index.cjs, with types
pnpm format      # prettier
pnpm demo        # the demo at http://localhost:3832
```

Run `pnpm typecheck`, `pnpm test` and `pnpm format:check` before calling a change done.

## Rules

- **No dependencies.** The package has none and must keep it that way. vite is a dev dependency for the demo only, and `src/` never imports it.
- **No DOM and no Node APIs in `src/`.** It runs in browsers, workers, Node and anywhere else JavaScript does. `pnpm typecheck` checks `src/` on its own with neither (`tsconfig.lib.json`), so a browser or Node global there fails it.
- **Pure functions.** Everything takes its inputs and returns new values. Nothing it is given is changed. The one cache is each target's outline polygon stretched to its box (`polygonOf`), kept by target object and worked out again when the box or the polygon array changes, but not when a polygon's points are changed in place.
- **The public API is what `src/index.ts` exports, by name.** The arc and polygon math and `rotatePoint` stay private. A new export is documented in `API.md` in the same change, and in the README only if most users need it. Changing a result's shape, a parameter's meaning or an exported name is a breaking change. Keep the README, `API.md` and `CHANGELOG.md` in step with it.
- **Tests on plain targets.** A fix comes with a test that fails without it, written with plain boxes and outlines.
- **Size matters.** It is about 11 KB minified and gzipped. Say in the pull request if a change grows it noticeably.

## Releasing

Add the version's notes to `CHANGELOG.md`, bump `version` in `package.json`, commit, and publish a GitHub release tagged `v<version>`. The release workflow publishes to npm with provenance.
