# arrowsmith

[![npm version](https://img.shields.io/npm/v/arrowsmith)](https://www.npmjs.com/package/arrowsmith)
[![size](https://img.shields.io/bundlephobia/minzip/arrowsmith)](https://bundlephobia.com/package/arrowsmith)
[![CI](https://github.com/thisugee/arrowsmith/actions/workflows/ci.yml/badge.svg)](https://github.com/thisugee/arrowsmith/actions/workflows/ci.yml)

![Shapes dragged with their arrows following, a straight arrow turned into an arc, an elbow's middle segment dragged, and an arrow's end pulled against its shape, then torn free and dropped on another](https://raw.githubusercontent.com/thisugee/arrowsmith/main/assets/demo.gif)

Arrows that connect shapes and stay connected. Give it your shapes and where each arrow's ends attach, and it gives back the route to draw: straight, curved or in square elbows, stopping just short of each outline, with heads and a place for a label.

- **Ends that stay attached**, at a point on the outline or sliding round the shape to face the other end.
- **Any outline**: rectangles, circles and polygons, turned or not.
- **Straight, curved or elbow routes**, with elbow segments you can drag.
- **Labels, arrowheads**, and an end that holds on for a moment when it's dragged off its shape.
- **No dependencies and no DOM.** Pure functions that give back points and SVG path data.

## Install

```sh
npm install arrowsmith
```

## Quick start

```ts
import { getArrowheads, polylinePath, resolveArrowPoints, routePath, type Arrow, type Target } from "arrowsmith";

// Your shapes, each the box it sits in and its outline (a rectangle unless set)
const shapes = {
  card: { box: { x: 0, y: 0, width: 160, height: 80 } },
  node: { box: { x: 400, y: 160, width: 80, height: 80 }, outline: "circle" },
} satisfies Record<string, Target>;

// Each end names a shape and where on it the end attaches, as shares of its box
type Link = { to: keyof typeof shapes; anchor: { nx: number; ny: number } };
const targets = (link: Link) => shapes[link.to];

const arrow: Arrow<Link> = {
  points: [0, 0, 0, 0], // where the ends were last drawn, for a free end
  start: { to: "card", anchor: { nx: 0.5, ny: 0.5 } },
  end: { to: "node", anchor: { nx: 0.5, ny: 0.5 } },
};

const points = resolveArrowPoints(arrow, targets);
const heads = getArrowheads(points);
routePath(points) + polylinePath(heads.end ?? []); // SVG path data for the arrow and its head
// "M163.66 77.18L399.79 182.13M392.71 171.83L399.79 182.13L387.4 183.77"
```

Move a shape, resolve again, and the arrow follows. Three ideas cover the rest:

- **A target** is a shape an arrow attaches to: its `box` (top-left corner and size, before it's turned) and its `outline`: a rectangle, `"circle"`, or `{ polygon }` with its corners as shares of the box. Add `rotation` to turn it.
- **A binding** is how an end attaches. arrowsmith reads only its `anchor`, so it can carry your id, a reference or anything else, and you give a lookup that finds its target.
- **Where it's anchored** decides how it behaves. Anchored inside, as at the middle above, the end is bound to the whole shape and slides round it to face the other end. Anchored on the outline, it stays at that point.

## Recipes

### Attach where an end is dropped

`createArrowBinding` binds an end dropped at a point: near the outline it stays right there, and deeper inside it binds to the whole shape.

```ts
import { createArrowBinding } from "arrowsmith";

const dropped = { ...arrow, end: { to: "node", ...createArrowBinding(shapes.node, 440, 158) } };
// end.anchor is { nx: 0.5, ny: 0 }: the top of the circle
```

### Curves and elbows

Set `routing` to `"curved"` or `"elbow"`, and pass it to `routePath` and `getArrowheads` too. Points between the ends in `points` are bends a straight or curved arrow passes through.

```ts
const elbow: Arrow<Link> = { ...arrow, routing: "elbow" };
routePath(resolveArrowPoints(elbow, targets), "elbow");
// "M164 40L280 40L280 200L396 200"
```

### Drag an elbow's segment

```ts
import { getElbowSegmentHandles, moveElbowSegment } from "arrowsmith";

const handle = getElbowSegmentHandles(elbow, targets)[0]!; // { axis: "x", x: 280, y: 120, ... }
const moved = moveElbowSegment(elbow, handle, 300, targets);
routePath(resolveArrowPoints(moved, targets), "elbow");
// "M164 40L300 40L300 200L396 200"
```

The move is kept on the arrow, so the segment stays where it was put as the shapes move.

### Place a label

```ts
import { getArrowLabelPoint } from "arrowsmith";

getArrowLabelPoint(moved, resolveArrowPoints(moved, targets));
// { x: 300, y: 120 }: halfway, or on an elbow's longest segment
```

### Hold on when an end is dragged off

`pullTether` lets a bound end resist being dragged off its shape, then tear free past `TETHER_BREAK_DISTANCE` screen pixels. While it holds, `tetherRoute` gives the route with only that end pulled, so it keeps its shape: an elbow stays square. `tetherBend` and `bendWeight` bend the shape's edge with the end, which is what makes the pull read as resistance. The demo's **Tether** switch turns it on and off.

```ts
import { pullTether, tetherDepth, tetherRoute } from "arrowsmith";

const toward = { x: pointer.x - anchor.x, y: pointer.y - anchor.y };
const pull = pullTether(anchor, pointer, { scale: zoom, depth: tetherDepth(box, anchor, toward) });
if (pull.broken) detach();
else draw(tetherRoute(resolveArrowPoints(arrow, targets), arrow.routing, "end", pull.offset));
```

## More

[API.md](./API.md) covers the rest: every target and arrow option, the other ways to bind an end, previews while an end is dragged, bends, labels you drag, bezier chains, heads at the start, and drawing the shape's edge bending with the tether. The [demo's code](./demo/main.ts) (`pnpm demo`) is a whole editor in about 400 lines of plain DOM.

[perfect-arrows](https://github.com/steveruizok/perfect-arrows) draws one nice curve between two points or boxes, and it's the right choice when that's all you need. arrowsmith is for diagrams, where arrows are attached to things and those things move.

## Limits

- **No routing round obstacles.** Routes run between their two shapes and don't steer round others in the way.
- **One kind of head.** `getArrowheads` gives open chevrons. For a filled triangle, a dot or a crow's foot, draw your own at the end of the route.
- **Exact lines.** For a hand-drawn look, wobble the route as you draw your other shapes.
- **Two ends.** A connector that forks is several arrows.

## Contributing

An arrow that comes out wrong is the most useful thing you can send: [open an issue](https://github.com/thisugee/arrowsmith/issues/new?template=bug_report.yml) with the targets and the arrow as JSON. See [CONTRIBUTING.md](./CONTRIBUTING.md) for working on the code.

## License

[MIT](./LICENSE)
