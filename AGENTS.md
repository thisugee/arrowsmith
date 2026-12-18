# Agent instructions

arrowsmith is arrow geometry for diagrams: arrows attached to shapes (rectangles, circles or any polygon, turned or not) or free at a point, routed straight, curved, along an arc or in square elbows, with elbow segments moved by hand, labels, a hand-drawn finish and an elastic pull on an end dragged off its shape. Published to npm as `arrowsmith`.

## Layout

- `src/arrows.ts`: targets, bindings, routes, elbows and labels. Most of the package.
- `src/arc.ts`, `src/curve.ts`, `src/polygon.ts`: circular arcs, bezier chains and polygon math under the routes.
- `src/sketch.ts`: the hand-drawn finish. `src/tether.ts`: the elastic pull. `src/path.ts`: SVG path data.
- `src/index.ts`: the public API, exported by name.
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
- **Pure functions.** Everything takes its inputs and returns new values. Nothing is cached between calls, and nothing it is given is changed.
- **The public API is what `src/index.ts` exports, by name.** The arc and polygon math, `rotatePoint` and the seeded random stay private. A new export is documented in the README in the same change. Changing a result's shape, a parameter's meaning or an exported name is a breaking change. Keep the README and `CHANGELOG.md` in step with it.
- **Tests on plain targets.** A fix comes with a test that fails without it, written with plain boxes and outlines.
- **Size matters.** It is about 11 KB minified and gzipped. Say in the pull request if a change grows it noticeably.

## Releasing

Add the version's notes to `CHANGELOG.md`, bump `version` in `package.json`, commit, and publish a GitHub release tagged `v<version>`. The release workflow publishes to npm with provenance.
