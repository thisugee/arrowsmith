# arrowsmith API

Everything arrowsmith exports, by what it's for. The [README](./README.md) has the quick start.

## Targets and bindings

Every shape an arrow attaches to is a `Target`: the `Box` it sits in (its top-left corner and size, before it's turned) and its `outline` (a `TargetOutline`) in that box: a rectangle filling it, the circle in it, or any polygon, as `Point`s in the unit box stretched to fit. Distances are in whatever units your boxes are in, apart from the tether's, which are screen pixels. To change a polygon outline, give a new array rather than moving its points in place.

```ts
import type { Target } from "arrowsmith";

const shapes = {
  // A rectangle
  card: { box: { x: 0, y: 0, width: 160, height: 80 } },
  // A circle
  node: { box: { x: 400, y: 160, width: 80, height: 80 }, outline: "circle" },
  // Any polygon: a diamond turned 15° about its middle
  choice: {
    box: { x: 0, y: 240, width: 120, height: 80 },
    outline: {
      polygon: [
        { x: 0.5, y: 0 },
        { x: 1, y: 0.5 },
        { x: 0.5, y: 1 },
        { x: 0, y: 0.5 },
      ],
    },
    rotation: 15,
  },
} satisfies Record<string, Target>;
```

A target can also say how far short of its outline arrows stop (`gap`, `DEFAULT_GAP` or 4 unless set), its stroke width (so an end attached at a point touches the stroke rather than its middle), the point it turns about (`pivot`, its middle unless set), whether it picks where arrows meet it (`flexible`, like a graph's node), whether ends attach only at its outline (`outlineOnly`), and whether nothing is drawn round it (`bare`, like free text), so ends keep their gap from its box.

An arrow end is either free, at a point, or bound to a target. A `Binding` says where on the target it attaches, as fractions of its box (`anchor`, an `Anchor`), and whatever names the target. arrowsmith never reads the name: you pass a function that finds a binding's target (a `TargetLookup`), so bindings can carry an id, a reference, anything.

```ts
type Link = { to: keyof typeof shapes; anchor: { nx: number; ny: number }; inside?: boolean };

const targets = (binding: Link) => shapes[binding.to];
```

## Routes

`resolveArrowPoints` gives an arrow's route as flat `[x, y, ...]` points, and `routePath` turns them into SVG path data.

```ts
import { resolveArrowPoints, routePath, type Arrow } from "arrowsmith";

const middle = { nx: 0.5, ny: 0.5 };
const arrow: Arrow<Link> = {
  // Where each end was last drawn: used for a free end, or if a target goes away (and see Bends)
  points: [0, 0, 0, 0],
  start: { to: "card", anchor: middle },
  end: { to: "node", anchor: middle },
};

routePath(resolveArrowPoints(arrow, targets));
// "M163.66 77.18L399.79 182.13"
```

An end anchored inside its target, like these at the middle, is bound to the whole target: it heads for that point and stops where the line from the other end meets the outline, so it slides round as either target moves. An end anchored on the outline stays at that point (below).

An `Arrow` can also carry a `strokeWidth` (`DEFAULT_STROKE_WIDTH`, 3, unless set), which an end attached at a point on an outline steps out by half of. Set `routing` (a `Routing`: `"straight"`, the default, `"curved"` or `"elbow"`) for other routes:

```ts
const elbow: Arrow<Link> = { ...arrow, routing: "elbow" };
routePath(resolveArrowPoints(elbow, targets), "elbow");
// "M164 40L280 40L280 200L396 200"

// Points between the ends are bends: a curved arrow through one runs on the arc through it
const curved: Arrow<Link> = { ...arrow, routing: "curved", points: [80, 40, 300, 20, 440, 200] };
routePath(resolveArrowPoints(curved, targets), "curved");
// "M163.92 5.77C209.68 -3.15 257.07 1.81 300 20C360.45 45.62 407.36 95.45 429.28 157.34"
```

A curved route is a bezier chain (the start, then control 1, control 2 and point for each curve, below); straight and elbow routes are polylines. An elbow turns only to run square between two targets: until both its ends are attached, as while one is dragged to a target, it runs straight from end to end.

## Attaching where the pointer is

`createArrowBinding` binds an end dropped at a point: on or near the outline it attaches right there and stays put; deeper inside it binds to the whole target. Add your target's name to it.

```ts
import { createArrowBinding } from "arrowsmith";

const pinned: Arrow<Link> = {
  points: [0, 0, 0, 0],
  start: { to: "card", ...createArrowBinding(shapes.card, 158, 30) }, // { anchor: { nx: 1, ny: 0.375 } }
  end: { to: "choice", anchor: middle },
};
routePath(resolveArrowPoints(pinned, targets));
// "M161.5 30L75.51 241.81": out of the card's right side, into the turned diamond
```

`createBinding` always attaches to the nearest point on the outline, `createAutoBinding` to the whole target, `createInsideBinding` right where it was dropped inside (`inside: true`), and `createSideBinding` to the middle of a side (an `ArrowSide`: `"top"`, `"right"`, `"bottom"` or `"left"`). `switchArrowEnd` switches an `Endpoint` (`"start"` or `"end"`) between staying put and sliding round, as a double-click might. `rebindToSwappedTarget` keeps an end on the outline when a target changes its outline in the same box.

### While an end is dragged

These show where an end will land before it's dropped:

- `getAttachedEndPoint`: where an end let go at a point is drawn once `createArrowBinding` attaches it.
- `isWellInside`: whether a point is deep enough inside a target for an end to stay right there (`createInsideBinding`) rather than meet the outline.
- `isDeepInside`: whether a point is inside a target but further from its outline than a press on it reaches, so it binds to the whole target.
- `previewAutoEnd`: for an end bound to the whole target from a point, the point it heads for and where it meets the outline.
- `getArcAutoEnd`: the same for an arrow on an arc (curved, one bend), which meets the outline along the arc, with the guide on round it.
- `getArrowEndAim`: what an end heads for while it's dragged: its nearest bend, or the other end.

## Targets and the ends on them

- `isWithinOutline`: whether a point is inside a target's outline.
- `getClosestEdgePoint`: the point on a target's outline closest to a point.
- `getEdgeAnchors`: where arrows most likely attach, the middle of each side as the outline meets it, to show as dots.
- `getOutlineCrossing`: where the stretch from a point inside a target to one outside crosses its outline.
- `isPinnedArrowEnd`, `isArrowEndInside` and `getArrowBindingPoint`: whether a binding holds its end in one place, whether it holds it inside the target, and the point inside it the end is pinned at or heads for.
- `getArrowEndSide`: which side of its target's box an end meets.
- `getArrowInsideGuides`: for ends bound to a whole target, the point inside it each heads for and where it meets the outline (an `ArrowInsideGuide`), to show as a guide.
- `getArrowEndSurface`: the outline an end stops at, and which way is out, for heads that spread across it (a crow's foot).

## Bends

The pairs between an arrow's ends in `points` are where a straight or curved arrow bends. `getArrowBends` gives them as points, and `arrowPointsWithEnds` stores new ends round them. `resolveArrowEndpoints` gives where both ends are drawn.

A curved arrow with one bend runs on an arc, and as its targets move it carries the bend along with its ends, so the arc shifts rather than swells round a bend left behind. It carries it from the ends stored in `points`, so for such an arrow keep them where the ends were drawn when the bend was put. `getDrawnArrowBends` gives the bends where they're drawn now. `arrowPointsAsDrawn` gives the points to store when an arrow is rewritten from how it looks (an end let go, say), and `placeArrowBends` gives the arrow bent at points someone put, so the bend stays where it was put.

## Elbows shaped by hand

Each inner segment of an elbow can be dragged across. `getElbowSegmentHandles` gives them (`ElbowSegmentHandle`s), and `moveElbowSegment` moves one, keeping the others where they're drawn, so the route keeps its shape as the targets move. The arrow keeps the moves in `elbowSegments` (`ElbowSegment`s).

```ts
import { getElbowSegmentHandles, moveElbowSegment } from "arrowsmith";

const handle = getElbowSegmentHandles(elbow, targets)[0]!;
// { index: 1, of: 3, axis: "x", x: 280, y: 120, length: 160, moved: false }

const moved = moveElbowSegment(elbow, handle, 300, targets);
// moved.elbowSegments: [{ index: 1, of: 3, axis: "x", at: 300 }]
routePath(resolveArrowPoints(moved, targets), "elbow");
// "M164 40L300 40L300 200L396 200"
```

Pass `null` for `at` to put a segment back where the route puts it.

## Labels, and points along the route

`getArrowLabelPoint` puts a label on the route: halfway along it, or at `labelPosition` (0 to 1). On an elbow it sits on the longest segment, or the one in `labelSegment`, so it stays off the corners as the route changes. It reads only those fields (`LabelPlacement`), so they can sit on your arrow beside the rest. For a dragged label, `nearestArrowPosition` gives its `labelPosition`, and on an elbow `slideElbowLabel` gives both fields, kept off the ends and snapped to a segment's middle by the shares of the route you give it (`{ endMargin, snap }`).

```ts
import { getArrowLabelPoint } from "arrowsmith";

getArrowLabelPoint({ routing: "elbow" }, resolveArrowPoints(moved, targets));
// { x: 300, y: 120 }
```

`getArrowPointAt` gives the point any share of the way along a route, `getArrowMidpoint` the one halfway, and `arrowPolyline` the route as straight pieces (a curve traced), for hit tests and bounds.

## Bezier chains

A curved route is a bezier chain: flat `[x, y, ...]`, the start, then control 1, control 2 and point for each curve. `curveThrough` makes one through points (Catmull-Rom), as a curved route through several bends is drawn. `pointOnChain` gives the point at `t` along one of its curves, `traceChain` traces it in straight pieces, and `chainKnots` gives the points it passes through, its controls left out, to put handles on a curved route.

## Arrowheads

`getArrowheads` gives the heads for a route: even open chevrons, both wings the same length at the same angle, so arrows side by side match. Each is three points (one wing's tip, the arrow's tip, the other wing's tip), so `polylinePath` draws it.

```ts
import { getArrowheads, polylinePath } from "arrowsmith";

const points = resolveArrowPoints(arrow, targets);
const heads = getArrowheads(points, "straight", { strokeWidth: 2 });
// heads.end: [394.12, 173.89, 399.79, 182.13, 389.88, 183.44]
routePath(points) + polylinePath(heads.end ?? []);
// "M163.66 77.18L399.79 182.13M394.12 173.89L399.79 182.13L389.88 183.44"
```

A head goes at the end unless you say otherwise: set `start: true` for one at the start too, and `end: false` for none there. Heads are sized by `strokeWidth` (`DEFAULT_STROKE_WIDTH` unless set), and `arrowheadLength` gives how long they are for a stroke width. Each is aimed along the route from half a head back from its tip, so on a curve that hooks at the tip it follows the line as it looks; `startAim` and `endAim` aim it from farther back, in head lengths, for a head that reaches farther back along the line (a crow's foot). A route of no length has no heads.

## The tether

An end bound to a target, dragged off it, can hold on for a moment: `pullTether` gives where it's drawn as the pointer pulls (a `TetherPull`), stretching less and less, at most `TETHER_MAX_STRETCH` screen pixels, until the pointer is `TETHER_BREAK_DISTANCE` away and it tears free. Its options (`TetherOptions`) take your zoom as `scale` (screen pixels to a unit), so the pull feels the same however far in you are, other distances, and `depth`: how deep the target is along the pull, from `tetherDepth`, so a small one gives less.

```ts
import { pullTether, tetherDepth, tetherRoute } from "arrowsmith";

// Where the end is bound, the pointer pulling it, the box it's bound to, and the zoom
const toward = { x: pointer.x - anchor.x, y: pointer.y - anchor.y };
const pull = pullTether(anchor, pointer, { scale: zoom, depth: tetherDepth(box, anchor, toward) });
if (pull.broken) detach();
else draw(tetherRoute(resolveArrowPoints(arrow, targets), arrow.routing, "end", pull.offset));
```

`tetherRoute(route, routing, end, offset)` gives the route to draw while the end is held: the route as it's bound, from `resolveArrowPoints`, with that end moved by the pull's `offset` and the rest kept. A straight route's other end stays put, a curve's control beside the end moves with it, and an elbow's segment into the end slides across with it, so every corner stays square. Routed again to the end as a free point, an elbow could take another way round. Which end is held, and by how much, is yours to keep while the drag lasts: draw the arrow from `tetherRoute` then, and from its own route again once it's let go or torn free.

The target's edge goes with it. `tetherBend` describes the bend (a `TetherBend`): the edge at the end moves with it, and the pull fades out within `reach`, all within a `region` round the target (give it the bounds as drawn, turned, and room for strokes and shadows as `{ drawnBounds, margin }`). To draw it, `bendSource` gives where each drawn point comes from in the target at rest, as an SVG displacement map does it, and `bendWeight` gives how much of the pull a point gets by its distance from the tip. When it's let go, how it springs back is yours to animate: scale the pull down to none over time, as the demo does with a damped wobble.

## SVG path data

`routePath` draws a route from `resolveArrowPoints` (a bezier chain when curved, a polyline otherwise), `polylinePath` draws straight lines through flat points (a head from `getArrowheads` too), and `chainPath` a bezier chain. Numbers are rounded to two decimals.

## Performance

Routes are pure and cheap, but the lookup is called several times for each end of each route. Make it a map lookup rather than a search, and if your targets are costly to build (measured text), build them once a frame rather than once a call.
