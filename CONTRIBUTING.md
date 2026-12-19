# Contributing

Thanks for helping. The most useful contributions are arrows that come out wrong: an end in the wrong place, a route that doubles back, a label on a corner.

## Reporting an arrow that comes out wrong

[Open a bug report](https://github.com/thisugee/arrowsmith/issues/new?template=bug_report.yml) with the targets and the arrow as JSON (the `Target`s it attaches to and the `Arrow` you passed), what you expected and what you got. A screenshot helps.

## Setting up

You need Node 22 or later and pnpm 12 (`corepack enable` gives you the version in `package.json`).

```sh
pnpm install
pnpm demo        # drag shapes at http://localhost:3832, reloading as you change src/
pnpm test
pnpm typecheck
pnpm format
```

## Changing the geometry

- Tests use plain targets: a `box`, an `outline` and a lookup from a binding to its target. Bug fixes add the reported arrow to the tests.
- Routes are pure: they take the arrow and the targets and return points. Keep it that way, so they can run anywhere and every frame.
- No dependencies, and nothing from the DOM or Node in `src/`.

## Pull requests

- Keep them focused on one change, with tests.
- Add a line under **Unreleased** in `CHANGELOG.md` for anything a user would notice.

By contributing, you agree that your contributions are licensed under the MIT license.
