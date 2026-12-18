import {
  chainPath,
  getArrowBends,
  getArrowLabelPoint,
  getElbowSegmentHandles,
  moveElbowSegment,
  placeArrowBends,
  resolveArrowEndpoints,
  resolveArrowPoints,
  sketchArrow,
  sketchArrowAgain,
  sketchPath,
  type Arrow,
  type Binding,
  type ElbowSegmentHandle,
  type Point,
  type Routing,
  type Target,
} from "../src/index";

// Four shapes you can drag, and arrows between them in each route. arrowsmith gives the points;
// this file draws them as SVG and moves the shapes. Click a label to change its route, drag an
// elbow's middle segment, and turn on the hand-drawn finish.

const SVG = "http://www.w3.org/2000/svg";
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
const sketchy = document.querySelector<HTMLInputElement>("#sketchy")!;

if (new URLSearchParams(location.search).has("record")) document.body.classList.add("record");

sketchy.addEventListener("change", () => {
  say(sketchy.checked ? "Hand-drawn." : "Drawn exactly.");
  draw();
});
document.querySelector("#reset")!.addEventListener("click", () => {
  shapes = startingShapes();
  arrows = startingArrows();
  say("Drag the shapes. Click a label to change its route.");
  draw();
});

/** What's being dragged: a shape by the point it was picked up at, or an elbow's segment. */
type Drag =
  | { kind: "shape"; id: string; from: Point; box: Point }
  | { kind: "segment"; arrow: string; handle: ElbowSegmentHandle };
let drag: Drag | null = null;

canvas.addEventListener("pointerdown", event => {
  const element = event.target as Element;
  const at = scenePoint(event);
  const shapeId = element.closest("[data-shape]")?.getAttribute("data-shape");
  const label = element.closest("[data-label]")?.getAttribute("data-label");
  const segment = element.closest("[data-segment]");
  if (label) {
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
  } else {
    const { arrow: id, handle } = drag;
    arrows = arrows.map(arrow => (arrow.id === id ? moveElbowSegment(arrow, handle, at[handle.axis], targets) : arrow));
  }
  draw();
});

const endDrag = () => {
  drag = null;
  document.body.classList.remove("dragging");
};
canvas.addEventListener("pointerup", endDrag);
canvas.addEventListener("pointercancel", endDrag);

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
  const hand = sketchy.checked;
  const layer: Element[] = [];
  for (const [id, shape] of Object.entries(shapes)) layer.push(drawShape(id, shape, hand));
  for (const arrow of arrows) {
    const points = resolveArrowPoints(arrow, targets);
    const sketch = sketchArrow(points, arrow.routing, { seed: arrow.id, strokeWidth: STROKE, sketchy: hand });
    layer.push(el("path", { class: "arrow", d: sketchPath(sketch) }));
    if (hand) layer.push(el("path", { class: "arrow", d: chainPath(sketchArrowAgain(sketch.shaft, arrow.id)) }));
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
    const label = getArrowLabelPoint(arrow, points);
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
  }
  canvas.replaceChildren(...layer);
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
function drawShape(id: string, shape: Shape, hand: boolean): Element {
  const { box, rotation = 0, outline = "box" } = shape.target;
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  const group = el("g", { "data-shape": id, transform: `rotate(${rotation} ${cx} ${cy})` });
  const ring = outlinePoints(box, outline);
  if (hand && outline === "circle") {
    // Two loose loops, as a circle is drawn by hand
    group.append(
      el("ellipse", {
        class: "shape",
        cx,
        cy,
        rx: box.width * 0.505,
        ry: box.height * 0.495,
        transform: `rotate(4 ${cx} ${cy})`,
      })
    );
    group.append(
      el("ellipse", {
        class: "shape-pass",
        cx,
        cy,
        rx: box.width * 0.49,
        ry: box.height * 0.51,
        transform: `rotate(-6 ${cx} ${cy})`,
      })
    );
  } else if (hand) {
    // The outline sketched like the arrows, each side bowing a little, and gone over again
    const flat = [...ring, ring[0]!].flatMap(point => [point.x, point.y]);
    const first = sketchArrow(flat, "straight", { seed: id, heads: { end: false } });
    group.append(el("path", { class: "shape", d: `${chainPath(first.shaft)}Z` }));
    group.append(el("path", { class: "shape-pass", d: chainPath(sketchArrowAgain(first.shaft, id)) }));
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
