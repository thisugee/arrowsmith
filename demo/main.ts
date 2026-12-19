import {
  arrowPointsAsDrawn,
  bendWeight,
  createArrowBinding,
  getArrowBends,
  getArrowheads,
  getArrowLabelPoint,
  getElbowSegmentHandles,
  isWithinOutline,
  moveElbowSegment,
  placeArrowBends,
  polylinePath,
  pullTether,
  resolveArrowEndpoints,
  resolveArrowPoints,
  routePath,
  tetherBend,
  tetherDepth,
  tetherRoute,
  type Arrow,
  type Binding,
  type ElbowSegmentHandle,
  type Endpoint,
  type Point,
  type Routing,
  type Target,
} from "../src/index";

// Four shapes you can drag, and arrows between them in each route. arrowsmith gives the points;
// this file draws them as SVG and moves the shapes. Click a label to change its route, drag an
// elbow's middle segment, or drag an arrow's end: with the tether on, a bound end holds on, bending
// its shape's edge toward the pull, until it's pulled far enough to tear free.

const SVG = "http://www.w3.org/2000/svg";
/** How long a let-go end and its shape take to spring back. */
const SETTLE_MS = 520;

/** How much of the pull is left `t` of the way through springing back: a damped wobble past rest. */
function springRemainder(t: number): number {
  if (t >= 1) return 0;
  const omega = 2 * Math.PI * 2.2;
  return Math.exp(-0.32 * omega * t) * Math.cos(omega * t);
}
const STROKE = 2.5;

interface Shape {
  name: string;
  target: Target;
}

/** A binding names its shape by id; arrowsmith never reads it. */
interface Link extends Binding {
  to: string;
}

interface DemoArrow extends Arrow<Link> {
  id: string;
  routing: Routing;
  /** An end the tether holds, `offset` from where it's bound, while it's dragged. Never stored. */
  tether?: { end: Endpoint; offset: Point };
}

const DIAMOND = [
  { x: 0.5, y: 0 },
  { x: 1, y: 0.5 },
  { x: 0.5, y: 1 },
  { x: 0, y: 0.5 },
];

function startingShapes(): Record<string, Shape> {
  return {
    card: { name: "Box", target: { box: { x: 50, y: 90, width: 150, height: 70 } } },
    node: { name: "Circle", target: { box: { x: 520, y: 70, width: 100, height: 100 }, outline: "circle" } },
    choice: {
      name: "Diamond",
      target: { box: { x: 160, y: 285, width: 160, height: 100 }, outline: { polygon: DIAMOND } },
    },
    turned: { name: "Turned", target: { box: { x: 500, y: 300, width: 160, height: 70 }, rotation: -12 } },
  };
}

const middle = { nx: 0.5, ny: 0.5 };
const bind = (to: string): Link => ({ to, anchor: middle });

function startingArrows(): DemoArrow[] {
  return [
    { id: "a", routing: "straight", points: [0, 0, 0, 0], start: bind("card"), end: bind("node") },
    // One bend: an arc through it, carried along as the shapes move
    { id: "b", routing: "curved", points: [570, 120, 695, 235, 580, 335], start: bind("node"), end: bind("turned") },
    // Two bends: a smooth curve through both
    {
      id: "c",
      routing: "curved",
      points: [240, 335, 370, 395, 440, 300, 580, 335],
      start: bind("choice"),
      end: bind("turned"),
    },
    { id: "d", routing: "elbow", points: [0, 0, 0, 0], start: bind("card"), end: bind("choice") },
  ];
}

let shapes = startingShapes();
let arrows = startingArrows();
const targets = (binding: Link) => shapes[binding.to]?.target;

const canvas = document.querySelector<SVGSVGElement>("#canvas")!;
const status = document.querySelector<HTMLElement>("#status")!;
const tether = document.querySelector<HTMLInputElement>("#tether")!;

if (new URLSearchParams(location.search).has("record")) document.body.classList.add("record");

document.querySelector("#reset")!.addEventListener("click", () => {
  shapes = startingShapes();
  arrows = startingArrows();
  say("Drag the shapes. Click a label to change its route.");
  draw();
});

/**
 * What's being dragged: a shape by the point it was picked up at, an elbow's segment, or an arrow's
 * end, `held` by its target while the tether holds it.
 */
type Drag =
  | { kind: "shape"; id: string; from: Point; box: Point }
  | { kind: "segment"; arrow: string; handle: ElbowSegmentHandle }
  | { kind: "end"; arrow: DemoArrow; end: Endpoint; anchor: Point; held: boolean; offset: Point };
let drag: Drag | null = null;
/** An arrow drawn other than as it's stored: one whose end is being dragged, or springing back. */
let preview: DemoArrow | null = null;
/** A shape whose edge a held end pulls on: bent by `offset` at `anchor`, where the end is bound. */
let bent: { shape: string; anchor: Point; offset: Point } | null = null;
let settling = 0;

canvas.addEventListener("pointerdown", event => {
  const element = event.target as Element;
  const at = scenePoint(event);
  const shapeId = element.closest("[data-shape]")?.getAttribute("data-shape");
  const label = element.closest("[data-label]")?.getAttribute("data-label");
  const segment = element.closest("[data-segment]");
  const endHandle = element.closest("[data-end]");
  if (endHandle) {
    cancelAnimationFrame(settling);
    preview = null;
    bent = null;
    const arrow = arrows.find(each => each.id === endHandle.getAttribute("data-arrow"))!;
    const end = endHandle.getAttribute("data-end") as Endpoint;
    const anchor = resolveArrowEndpoints(arrow, targets)[end];
    const held = tether.checked && arrow[end] !== undefined;
    drag = { kind: "end", arrow, end, anchor, held, offset: { x: 0, y: 0 } };
    if (!held) say("Free: drop it on a shape to attach it.");
  } else if (label) {
    nextRoute(label);
  } else if (segment) {
    const arrow = arrows.find(each => each.id === segment.getAttribute("data-arrow"))!;
    const handle = getElbowSegmentHandles(arrow, targets)[Number(segment.getAttribute("data-segment"))]!;
    drag = { kind: "segment", arrow: arrow.id, handle };
  } else if (shapeId) {
    const { x, y } = shapes[shapeId]!.target.box;
    drag = { kind: "shape", id: shapeId, from: at, box: { x, y } };
  } else {
    return;
  }
  canvas.setPointerCapture(event.pointerId);
  document.body.classList.toggle("dragging", drag?.kind === "shape");
});

canvas.addEventListener("pointermove", event => {
  if (!drag || event.buttons === 0) return;
  const at = scenePoint(event);
  if (drag.kind === "shape") {
    const shape = shapes[drag.id]!;
    const box = { ...shape.target.box, x: drag.box.x + at.x - drag.from.x, y: drag.box.y + at.y - drag.from.y };
    shapes = { ...shapes, [drag.id]: { ...shape, target: { ...shape.target, box } } };
  } else if (drag.kind === "end") {
    preview = dragEnd(drag, at);
  } else {
    const { arrow: id, handle } = drag;
    arrows = arrows.map(arrow => (arrow.id === id ? moveElbowSegment(arrow, handle, at[handle.axis], targets) : arrow));
  }
  draw();
});

const endDrag = (event: PointerEvent) => {
  if (drag?.kind === "end") dropEnd(drag, scenePoint(event));
  drag = null;
  document.body.classList.remove("dragging");
};
canvas.addEventListener("pointerup", endDrag);
canvas.addEventListener("pointercancel", endDrag);

/** The arrow as its dragged end is drawn: held by the tether, or free, or over a shape it would attach to. */
function dragEnd(drag: Extract<Drag, { kind: "end" }>, at: Point): DemoArrow {
  if (drag.held) {
    const box = targets(drag.arrow[drag.end]!)!.box;
    const toward = { x: at.x - drag.anchor.x, y: at.y - drag.anchor.y };
    const pull = pullTether(drag.anchor, at, { scale: zoom(), depth: tetherDepth(box, drag.anchor, toward) });
    if (!pull.broken) {
      drag.offset = pull.offset;
      bent = { shape: drag.arrow[drag.end]!.to, anchor: drag.anchor, offset: pull.offset };
      say("Held: pull further to tear it free.");
      return heldAt(drag.arrow, drag.end, pull.offset);
    }
    drag.held = false;
    bent = null;
    say("Torn free: drop it on a shape to attach it.");
  }
  const over = shapeAt(at);
  const binding = over ? { to: over, ...createArrowBinding(shapes[over]!.target, at.x, at.y) } : undefined;
  return endAt(drag.arrow, drag.end, at, binding);
}

/** Lets go of a dragged end: it springs back while still held, else stays where it was dropped. */
function dropEnd(drag: Extract<Drag, { kind: "end" }>, at: Point) {
  if (drag.held) {
    const { arrow, end, anchor, offset } = drag;
    const started = performance.now();
    const settle = (now: number) => {
      const t = (now - started) / SETTLE_MS;
      const left = springRemainder(t);
      const back = { x: offset.x * left, y: offset.y * left };
      preview = t < 1 ? heldAt(arrow, end, back) : null;
      bent = t < 1 ? { shape: arrow[end]!.to, anchor, offset: back } : null;
      draw();
      if (t < 1) settling = requestAnimationFrame(settle);
    };
    settling = requestAnimationFrame(settle);
    say("Let go: it springs back.");
    return;
  }
  const moved = dragEnd(drag, at);
  arrows = arrows.map(arrow => (arrow.id === moved.id ? moved : arrow));
  preview = null;
  const bound = moved[drag.end];
  say(bound ? `Attached to ${shapes[bound.to]!.name}.` : "Left free at a point.");
  draw();
}

/** `arrow` as drawn while the tether holds its `end`, `offset` from where it's bound. */
function heldAt(arrow: DemoArrow, end: Endpoint, offset: Point): DemoArrow {
  return { ...arrow, tether: { end, offset } };
}

/** `arrow` with its `end` at `point`, bound by `binding` or free there. */
function endAt(arrow: DemoArrow, end: Endpoint, point: Point, binding?: Link): DemoArrow {
  const points = arrowPointsAsDrawn(arrow, targets, { [end]: true });
  const index = end === "start" ? 0 : points.length - 2;
  points[index] = point.x;
  points[index + 1] = point.y;
  return { ...arrow, points, elbowSegments: undefined, [end]: binding };
}

/** The shape whose outline holds `point`, if any. */
function shapeAt(point: Point): string | undefined {
  return Object.keys(shapes).find(id => isWithinOutline(shapes[id]!.target, point.x, point.y));
}

/** Screen pixels to one of the scene's units. */
function zoom(): number {
  return canvas.getScreenCTM()?.a ?? 1;
}

const ROUTES: Routing[] = ["straight", "curved", "elbow"];

/** Moves the arrow on to its next route, starting a curve with one bend off to the side. */
function nextRoute(id: string) {
  arrows = arrows.map(arrow => {
    if (arrow.id !== id) return arrow;
    const routing = ROUTES[(ROUTES.indexOf(arrow.routing) + 1) % ROUTES.length]!;
    const { start, end } = resolveArrowEndpoints(arrow, targets);
    const next: DemoArrow = { ...arrow, routing, points: [start.x, start.y, end.x, end.y], elbowSegments: undefined };
    say(routing === "curved" ? "An arc through one bend." : routing === "elbow" ? "Elbow." : "Straight.");
    // A bend someone puts: stored so the arc stays where it was put as the shapes move
    return routing === "curved" ? placeArrowBends(next, targets, [bendBeside(start, end)]) : next;
  });
  draw();
}

/** A bend a fifth of the way out from the middle of `start` to `end`, to the right going along. */
function bendBeside(start: Point, end: Point): Point {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  return { x: (start.x + end.x) / 2 - dy * 0.2, y: (start.y + end.y) / 2 + dx * 0.2 };
}

function draw() {
  const layer: Element[] = [];
  for (const [id, shape] of Object.entries(shapes)) layer.push(drawShape(id, shape));
  const ends: Element[] = [];
  for (const stored of arrows) {
    const arrow = preview?.id === stored.id ? preview : stored;
    const rest = resolveArrowPoints(arrow, targets);
    // A held end is drawn off its shape, the rest of the route as it was
    const points = arrow.tether ? tetherRoute(rest, arrow.routing, arrow.tether.end, arrow.tether.offset) : rest;
    const head = getArrowheads(points, arrow.routing, { strokeWidth: STROKE }).end ?? [];
    layer.push(el("path", { class: "arrow", d: routePath(points, arrow.routing) + polylinePath(head) }));
    if (arrow.routing === "elbow") {
      getElbowSegmentHandles(arrow, targets).forEach((handle, index) => {
        const long = handle.axis === "x" ? { width: 10, height: 26 } : { width: 26, height: 10 };
        layer.push(
          el("rect", {
            class: `handle handle-${handle.axis}`,
            x: handle.x - long.width / 2,
            y: handle.y - long.height / 2,
            ...long,
            rx: 5,
            "data-arrow": arrow.id,
            "data-segment": index,
          })
        );
      });
    }
    // The label stays where it rests, beside its elbow's handle
    const label = getArrowLabelPoint(arrow, rest);
    const name = arrow.routing === "curved" && getArrowBends(arrow).length === 1 ? "arc" : arrow.routing;
    // An elbow's label sits on its longest segment; keep it clear of the segment's handle
    const offset = arrow.routing === "elbow" ? labelOffset(arrow, label) : { x: 0, y: 0 };
    const text = el("text", {
      class: "arrow-label",
      x: label.x + offset.x,
      y: label.y + offset.y,
      "data-label": arrow.id,
    });
    text.textContent = name;
    layer.push(text);
    const drawn = { start: { x: points[0]!, y: points[1]! }, end: { x: points.at(-2)!, y: points.at(-1)! } };
    for (const end of ["start", "end"] as const) {
      ends.push(
        el("circle", {
          class: "end",
          cx: drawn[end].x,
          cy: drawn[end].y,
          r: 9,
          "data-arrow": arrow.id,
          "data-end": end,
        })
      );
    }
  }
  canvas.replaceChildren(...layer, ...ends);
}

/** Beside the elbow's handle when the label sits on it, so neither hides the other. */
function labelOffset(arrow: DemoArrow, label: Point): Point {
  const handle = getElbowSegmentHandles(arrow, targets).find(
    each => Math.hypot(each.x - label.x, each.y - label.y) < 1
  );
  if (!handle) return { x: 0, y: 0 };
  return handle.axis === "x" ? { x: 34, y: 0 } : { x: 0, y: -18 };
}

/** A shape as its target describes it: a box, a circle or the polygon, turned about its middle. */
function drawShape(id: string, shape: Shape): Element {
  const { box, rotation = 0, outline = "box" } = shape.target;
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  const group = el("g", { "data-shape": id, transform: `rotate(${rotation} ${cx} ${cy})` });
  const ring = outlinePoints(box, outline);
  if (bent?.shape === id && (bent.offset.x !== 0 || bent.offset.y !== 0)) {
    group.append(el("path", { class: "shape", d: bentOutline(shape.target, bent.anchor, bent.offset) }));
  } else if (outline === "circle") {
    group.append(el("ellipse", { class: "shape", cx, cy, rx: box.width / 2, ry: box.height / 2 }));
  } else if (outline === "box") {
    group.append(el("rect", { class: "shape", x: box.x, y: box.y, width: box.width, height: box.height, rx: 4 }));
  } else {
    group.append(el("polygon", { class: "shape", points: ring.map(point => `${point.x},${point.y}`).join(" ") }));
  }
  const name = el("text", { class: "shape-name", x: cx, y: cy });
  name.textContent = shape.name;
  group.append(name);
  return group;
}

/**
 * The shape's outline, before it's turned, with its edge near `anchor` pulled by `offset`: each
 * point along it moves by as much of the pull as `bendWeight` gives it, all of it at the end and
 * none past the bend's reach.
 */
function bentOutline(target: Target, anchor: Point, offset: Point): string {
  const { box, rotation = 0, outline = "box" } = target;
  const center = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  // Into the shape's own frame, where it isn't turned
  const angle = (-rotation * Math.PI) / 180;
  const turn = (point: Point) => ({
    x: point.x * Math.cos(angle) - point.y * Math.sin(angle),
    y: point.x * Math.sin(angle) + point.y * Math.cos(angle),
  });
  const local = turn({ x: anchor.x - center.x, y: anchor.y - center.y });
  const at = { x: center.x + local.x, y: center.y + local.y };
  const pull = turn(offset);
  const { reach } = tetherBend(box, at, pull);
  const along =
    outline === "circle"
      ? Array.from({ length: 120 }, (_, i) => ({
          x: center.x + (box.width / 2) * Math.cos((i / 120) * 2 * Math.PI),
          y: center.y + (box.height / 2) * Math.sin((i / 120) * 2 * Math.PI),
        }))
      : outlinePoints(box, outline).flatMap((corner, i, ring) => {
          const next = ring[(i + 1) % ring.length]!;
          const steps = Math.max(1, Math.ceil(Math.hypot(next.x - corner.x, next.y - corner.y) / 3));
          return Array.from({ length: steps }, (_, step) => ({
            x: corner.x + ((next.x - corner.x) * step) / steps,
            y: corner.y + ((next.y - corner.y) * step) / steps,
          }));
        });
  const moved = along.map(point => {
    const weight = bendWeight(Math.hypot(point.x - at.x, point.y - at.y), reach);
    return `${point.x + pull.x * weight},${point.y + pull.y * weight}`;
  });
  return `M${moved.join("L")}Z`;
}

/** The outline's corners in scene space, before it's turned. A circle has none. */
function outlinePoints(box: Target["box"], outline: NonNullable<Target["outline"]>): Point[] {
  if (outline === "circle") return [];
  const unit =
    outline === "box"
      ? [
          { x: 0, y: 0 },
          { x: 1, y: 0 },
          { x: 1, y: 1 },
          { x: 0, y: 1 },
        ]
      : outline.polygon;
  return unit.map(point => ({ x: box.x + point.x * box.width, y: box.y + point.y * box.height }));
}

function el(name: string, attributes: Record<string, string | number> = {}): SVGElement {
  const element = document.createElementNS(SVG, name);
  for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, String(value));
  return element;
}

/** The pointer in the scene's own units, however the window has scaled it. */
function scenePoint(event: PointerEvent): Point {
  const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(canvas.getScreenCTM()!.inverse());
  return { x: point.x, y: point.y };
}

function say(text: string) {
  status.textContent = text;
}

draw();
