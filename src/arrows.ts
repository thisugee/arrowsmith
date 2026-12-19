import { arcAngle, arcBeziers, arcPoint, arcSweep, arcThrough, type Arc } from "./arc";
import { curveThrough, traceChain } from "./curve";
import { closestPolygonPoint, firstPolygonCrossing, insidePolygon } from "./polygon";

// Arrows between targets: anything with a box, turned or not, and an outline in it. The routes
// know nothing of what a target is drawn as; a caller describes each one as a `Target`, and tells
// the routes how a binding finds its target (`TargetLookup`).

export interface Point {
  x: number;
  y: number;
}

/** A box before it's turned: its top-left corner and size, neither width nor height negative. */
export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** A point in a target's box, as fractions of its width and height: 0, 0 is its top-left corner. */
export interface Anchor {
  nx: number;
  ny: number;
}

/**
 * An arrow end attached to a target. The routes never read which target: a `TargetLookup` finds it,
 * so a binding carries whatever names it (an id) beside these.
 */
export interface Binding {
  /** Where the end attaches, as fractions of the target's box: on its outline unless `inside`. */
  anchor: Anchor;
  /**
   * The end sits at `anchor` inside the target, where it was dropped, rather than stopping at the
   * outline. Without it an anchor inside the target is clipped to the outline facing the other end.
   */
  inside?: boolean;
}

/** How an arrow runs between its ends: straight lines through its bends, one smooth curve, or square corners. */
export type Routing = "straight" | "elbow" | "curved";

/** One of an arrow's two ends. */
export type Endpoint = "start" | "end";

/**
 * An inner segment of an elbow arrow moved by hand: the segment at `index` of a route `of`
 * segments long, which runs along `axis`'s other direction, sits at `at` on `axis` (a vertical
 * segment at x = `at`). It applies only while the arrow is routed the same way, so when its targets
 * move far enough to change the route, the route is worked out afresh until it comes back.
 */
export interface ElbowSegment {
  index: number;
  of: number;
  axis: "x" | "y";
  at: number;
}

/** An arrow, as the routes read it. */
export interface Arrow<B extends Binding = Binding> {
  /**
   * Flat [startX, startY, ...bends, endX, endY]. The pairs between the ends are the points a
   * straight or curved arrow bends at; an elbow routes itself and has none. A bound end's pair is
   * where it was last drawn, used once it comes loose, and by a curved arrow with one bend, which
   * carries its bend along as its ends move from there (`getDrawnArrowBends`): store them with
   * `arrowPointsAsDrawn` or `placeArrowBends`.
   */
  points: readonly number[];
  start?: B;
  end?: B;
  /** Unset is straight. */
  routing?: Routing;
  /** Elbow arrows only: inner segments moved by hand. */
  elbowSegments?: readonly ElbowSegment[];
  /** The arrow's stroke, which an end attached at a point on an outline steps out by half of. Unset is `DEFAULT_STROKE_WIDTH`. */
  strokeWidth?: number;
}

/**
 * The outline in a target's box that arrows meet: the box itself, the circle in it (a box as wide
 * as it is tall), or a closed polygon in the unit box (0 to 1 each way, clockwise on screen),
 * stretched to the box.
 */
export type TargetOutline = "box" | "circle" | { polygon: readonly Point[] };

/** Something arrows attach to. */
export interface Target {
  /** The box arrows attach to, before it's turned. Anchors are fractions of it. */
  box: Box;
  /** Degrees it's turned by, clockwise on screen, about `pivot`. */
  rotation?: number;
  /** The point it turns about. Unset is the middle of `box`. */
  pivot?: Point;
  /** Unset is `"box"`. */
  outline?: TargetOutline;
  /** How far short of the outline an end attached to the whole target stops. Unset is `DEFAULT_GAP`. */
  gap?: number;
  /** Its outline's stroke, which an end attached at a point on it steps out by half of, to touch it. Unset is 0. */
  strokeWidth?: number;
  /**
   * It picks where arrows meet it: the middle of whichever side of `box` faces the other end
   * (`"sides"`), changing side as either end moves. `"round"` is the same for a box drawn as a
   * circle (a graph's node), which a straight or curved arrow meets where the line to its other end
   * crosses the circle. Such a target holds no end at a point.
   */
  flexible?: "sides" | "round";
  /** Ends attach to it only on or near its outline, and never stay inside it. */
  outlineOnly?: boolean;
  /**
   * Nothing is drawn round it (free text): an end attached at a point on its box keeps `gap` from
   * it rather than touching it, and none stays inside it.
   */
  bare?: boolean;
}

/** Finds the target a binding is attached to, or undefined when it's gone. */
export type TargetLookup<B extends Binding = Binding> = (binding: B) => Target | undefined;

/** How far short of its outline an arrow attached to a whole target stops, unless the target says. */
export const DEFAULT_GAP = 4;
/** An arrow's stroke, unless it says. */
export const DEFAULT_STROKE_WIDTH = 3;

/** An elbow whose ends are this close across its axis runs as one line: a smaller jog reads as a kink. */
const ELBOW_MIN_JOG = 12;

// Anchors and edges are worked out on the unturned target, then turned about its pivot

/** `x, y` turned `degrees` about `centerX, centerY`. */
export function rotatePoint(x: number, y: number, centerX: number, centerY: number, degrees: number): Point {
  if (!degrees) return { x, y };
  const rad = (degrees * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const dx = x - centerX;
  const dy = y - centerY;
  return { x: centerX + dx * cos - dy * sin, y: centerY + dx * sin + dy * cos };
}

function centerOf(box: Box): Point {
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

function pivotOf(target: Target): Point {
  return target.pivot ?? centerOf(target.box);
}

/** `point`, in the target's unturned frame, turned as the target is. */
function turn(target: Target, point: Point): Point {
  const rotation = target.rotation ?? 0;
  if (!rotation) return point;
  const pivot = pivotOf(target);
  return rotatePoint(point.x, point.y, pivot.x, pivot.y, rotation);
}

/** `point` in the target's unturned frame. */
function unturn(target: Target, point: Point): Point {
  const rotation = target.rotation ?? 0;
  if (!rotation) return point;
  const pivot = pivotOf(target);
  return rotatePoint(point.x, point.y, pivot.x, pivot.y, -rotation);
}

/** A direction turned as the target is. */
function turnVector(target: Target, vector: Point): Point {
  const rotation = target.rotation ?? 0;
  return rotation ? rotatePoint(vector.x, vector.y, 0, 0, rotation) : vector;
}

function gapOf(target: Target): number {
  return target.gap ?? DEFAULT_GAP;
}

/** Each target's outline polygon, stretched to the box it was worked out for. */
const polygons = new WeakMap<Target, { box: Box; unit: readonly Point[]; polygon: Point[] }>();

/** The target's outline polygon in its unturned frame, or null when it meets arrows at its box or a circle. */
function polygonOf(target: Target): Point[] | null {
  const outline = target.outline;
  if (!outline || typeof outline === "string") return null;
  const { box } = target;
  const kept = polygons.get(target);
  // A target changed in place (moved, resized, given another outline) is worked out again
  if (
    kept &&
    kept.unit === outline.polygon &&
    kept.box.x === box.x &&
    kept.box.y === box.y &&
    kept.box.width === box.width &&
    kept.box.height === box.height
  ) {
    return kept.polygon;
  }
  const polygon = outline.polygon.map(point => ({ x: box.x + point.x * box.width, y: box.y + point.y * box.height }));
  polygons.set(target, { box: { ...box }, unit: outline.polygon, polygon });
  return polygon;
}

/** The circle a target drawn as one meets arrows at, in its unturned frame. */
function circleOf(target: Target): { x: number; y: number; radius: number } | null {
  if (target.outline !== "circle") return null;
  const { box } = target;
  return { ...centerOf(box), radius: Math.min(Math.abs(box.width), Math.abs(box.height)) / 2 };
}

function getAnchorPoint(target: Target, binding: Binding): Point {
  const { box } = target;
  return turn(target, { x: box.x + binding.anchor.nx * box.width, y: box.y + binding.anchor.ny * box.height });
}

/** Where the line from (fromX, fromY) to (toX, toY) first meets the target's outline, stepped back by its gap. */
function clipToEdge(target: Target, fromX: number, fromY: number, toX: number, toY: number): Point {
  const bounds = target.box;
  const localFrom = unturn(target, { x: fromX, y: fromY });
  const localTo = unturn(target, { x: toX, y: toY });
  const localFromX = localFrom.x;
  const localFromY = localFrom.y;

  const gap = gapOf(target);
  const dx = localTo.x - localFromX;
  const dy = localTo.y - localFromY;

  const circle = circleOf(target);
  if (circle) {
    // Out from the middle toward where the line comes from
    const outX = localFromX - circle.x;
    const outY = localFromY - circle.y;
    const dist = Math.hypot(outX, outY) || 1;
    return turn(target, {
      x: circle.x + (outX / dist) * (circle.radius + gap),
      y: circle.y + (outY / dist) * (circle.radius + gap),
    });
  }

  const polygon = polygonOf(target);
  if (polygon) {
    const t = firstPolygonCrossing(polygon, localFrom, localTo) ?? 1;
    const len = Math.hypot(dx, dy) || 1;
    return turn(target, { x: localFromX + dx * t - (dx / len) * gap, y: localFromY + dy * t - (dy / len) * gap });
  }

  const left = bounds.x;
  const top = bounds.y;
  const right = bounds.x + bounds.width;
  const bottom = bounds.y + bounds.height;

  const tValues: number[] = [];
  if (dx !== 0) {
    tValues.push((left - localFromX) / dx, (right - localFromX) / dx);
  }
  if (dy !== 0) {
    tValues.push((top - localFromY) / dy, (bottom - localFromY) / dy);
  }

  let bestT = 1;
  for (const t of tValues) {
    if (t > 0 && t < bestT) {
      const ix = localFromX + dx * t;
      const iy = localFromY + dy * t;
      if (ix >= left - 0.5 && ix <= right + 0.5 && iy >= top - 0.5 && iy <= bottom + 0.5) {
        bestT = t;
      }
    }
  }

  let edgeX = localFromX + dx * bestT;
  let edgeY = localFromY + dy * bestT;

  // Step back out of the target (the line runs from the other end into it), as circles do
  if (dx !== 0 || dy !== 0) {
    const len = Math.hypot(dx, dy) || 1;
    edgeX -= (dx / len) * gap;
    edgeY -= (dy / len) * gap;
  }

  return turn(target, { x: edgeX, y: edgeY });
}

/** A resolved arrow end, and which way it leaves its target when attached to the outline. */
interface ArrowEnd extends Point {
  normal: Point | null;
}

/**
 * A bound end pinned where it was attached: on the outline, or right at its anchor when bound
 * `inside`. A bare target, which has no outline drawn, keeps a little room around it. An arrow is
 * drawn a little off it, touching the target's stroke (`touchingOutline`). Null when the anchor is
 * inside the target without being bound there: an end bound to the whole target.
 */
function getPinnedEnd(target: Target, binding: Binding): ArrowEnd | null {
  if (binding.inside) return { ...getAnchorPoint(target, binding), normal: null };
  const bounds = target.box;
  const localX = bounds.x + binding.anchor.nx * bounds.width;
  const localY = bounds.y + binding.anchor.ny * bounds.height;
  let normal: Point | null = null;
  const polygon = polygonOf(target);
  const circle = circleOf(target);
  // How close to the outline an anchor is on it: a unit, or less on a sliver of a target, whose
  // middle would otherwise be on both its sides
  const reach = Math.min(1, Math.min(Math.abs(bounds.width), Math.abs(bounds.height)) / 4);

  if (polygon) {
    const closest = closestPolygonPoint(polygon, { x: localX, y: localY });
    if (closest.distance <= reach) normal = closest.normal;
  } else if (circle) {
    const dx = localX - circle.x;
    const dy = localY - circle.y;
    const distance = Math.hypot(dx, dy);
    if (distance > 0 && Math.abs(distance - circle.radius) <= reach) normal = { x: dx / distance, y: dy / distance };
  } else {
    const sides = [
      { distance: binding.anchor.nx * bounds.width, normal: { x: -1, y: 0 } },
      { distance: (1 - binding.anchor.nx) * bounds.width, normal: { x: 1, y: 0 } },
      { distance: binding.anchor.ny * bounds.height, normal: { x: 0, y: -1 } },
      { distance: (1 - binding.anchor.ny) * bounds.height, normal: { x: 0, y: 1 } },
    ];
    const nearest = sides.reduce((best, side) => (side.distance < best.distance ? side : best));
    if (nearest.distance <= reach) normal = nearest.normal;
  }
  if (!normal) return null;

  const gap = target.bare ? gapOf(target) : 0;
  const x = localX + normal.x * gap;
  const y = localY + normal.y * gap;
  if (!target.rotation) return { x, y, normal };
  return { ...turn(target, { x, y }), normal: turnVector(target, normal) };
}

/**
 * An end pinned on `target`'s outline (`getPinnedEnd`), stepped out just far enough that the arrow
 * touches the target: the tip of its rounded stroke meets the outside of the target's stroke, both
 * drawn centered on their lines. Bare targets keep their room, and ends pinned inside stay put.
 */
function touchingOutline(
  end: ArrowEnd | null,
  target: Target,
  binding: Binding,
  arrow: { strokeWidth?: number }
): ArrowEnd | null {
  if (!end?.normal || binding.inside || target.bare) return end;
  const step = ((target.strokeWidth ?? 0) + (arrow.strokeWidth ?? DEFAULT_STROKE_WIDTH)) / 2;
  return { ...end, x: end.x + end.normal.x * step, y: end.y + end.normal.y * step };
}

/**
 * Where `arrow`'s end let go at (x, y) on `target` is drawn once it attaches there
 * (`createArrowBinding`): on the outline, touching it (`touchingOutline`), so an end dragged or
 * drawn there is shown where it will land. (x, y) itself where it would bind to the whole target.
 */
export function getAttachedEndPoint(arrow: { strokeWidth?: number }, target: Target, x: number, y: number): Point {
  if (target.flexible) return { x, y };
  const binding = createArrowBinding(target, x, y);
  const end = touchingOutline(getPinnedEnd(target, binding), target, binding, arrow);
  return end?.normal ? { x: end.x, y: end.y } : { x, y };
}

/** The middle of the box arrows attach to, turned as the target is. */
function getAttachCenter(target: Target): Point {
  return turn(target, centerOf(target.box));
}

/**
 * Where an arrow meets a target that picks where arrows meet it (`Target.flexible`): the middle of
 * whichever side of its box faces `toward`, leaving square to that side. The side is picked again
 * as either end moves, so the arrow never has to cross the target to reach a point it was once
 * attached at. Null for targets that keep arrows where they were put.
 *
 * A straight or curved arrow at a round one meets the circle where the line to `toward` crosses it
 * instead, so it points at the target's middle.
 */
function getFlexibleEnd(target: Target, toward: Point, routing: Routing): ArrowEnd | null {
  if (!target.flexible) return null;
  const bounds = target.box;
  const center = centerOf(bounds);
  const round = target.flexible === "round";
  const local = unturn(target, toward);
  const dx = local.x - center.x;
  const dy = local.y - center.y;
  const distance = Math.hypot(dx, dy);
  if (round && routing !== "elbow" && distance > 0) {
    const normal = { x: dx / distance, y: dy / distance };
    // Just short of the circle, as an arrow stops short of any outline
    const radius = Math.min(bounds.width, bounds.height) / 2 + gapOf(target);
    const x = center.x + normal.x * radius;
    const y = center.y + normal.y * radius;
    if (!target.rotation) return { x, y, normal };
    return { ...turn(target, { x, y }), normal: turnVector(target, normal) };
  }
  // The side the other end is further out past, measured against the box's own shape
  const horizontal = Math.abs(dx) * bounds.height >= Math.abs(dy) * bounds.width;
  const normal = horizontal ? { x: dx < 0 ? -1 : 1, y: 0 } : { x: 0, y: dy < 0 ? -1 : 1 };
  // A round box is drawn, so the arrow stops short of it. Other boxes are only where arrows meet
  const gap = round ? gapOf(target) : 0;
  const x = center.x + normal.x * (bounds.width / 2 + gap);
  const y = center.y + normal.y * (bounds.height / 2 + gap);
  if (!target.rotation) return { x, y, normal };
  return { ...turn(target, { x, y }), normal: turnVector(target, normal) };
}

/**
 * Where an elbow arrow bound to `target` as a whole meets it: on the side of its box that `toward`
 * is further out past, measured against the box's own shape, where the line out from `inner` (the
 * point it's bound at, the middle unless dropped elsewhere) square to that side crosses the
 * outline. Leaves square to that side.
 */
function getAutoSideEnd(target: Target, toward: Point, inner: Point): ArrowEnd {
  const bounds = target.box;
  const center = centerOf(bounds);
  const local = unturn(target, toward);
  const from = unturn(target, inner);
  const dx = local.x - center.x;
  const dy = local.y - center.y;
  const horizontal = Math.abs(dx) * bounds.height >= Math.abs(dy) * bounds.width;
  const normal = horizontal ? { x: dx < 0 ? -1 : 1, y: 0 } : { x: 0, y: dy < 0 ? -1 : 1 };
  // In line with the point it heads for, where the outline runs flat along that side: otherwise
  // from the side's middle, a diamond's or a hexagon's point, so it doesn't meet a slope at a slant
  const along = horizontal ? "y" : "x";
  const leave = leavingAlong(target, normal, from[along]);
  const outside = horizontal
    ? { x: center.x + normal.x * (bounds.width / 2 + 1), y: leave }
    : { x: leave, y: center.y + normal.y * (bounds.height / 2 + 1) };
  const into = turn(target, horizontal ? { x: center.x, y: leave } : { x: leave, y: center.y });
  const start = turn(target, outside);
  const edge = clipToEdge(target, start.x, start.y, into.x, into.y);
  return { ...edge, normal: turnVector(target, normal) };
}

/** How far a moved or dropped point keeps clear of the ends of a flat run of outline, so it doesn't leave from a corner. */
const FLAT_RUN_MARGIN = 6;

/**
 * Where along the side of `target`'s box facing `normal` (in its unturned frame) an elbow leaves it,
 * wanting `at`: there, kept within the stretch the outline runs flat along that side, or the
 * side's middle where it touches it only at a point or a curve (a diamond's, an ellipse's).
 */
function leavingAlong(target: Target, normal: Point, at: number): number {
  const bounds = target.box;
  const along = normal.x !== 0 ? "y" : "x";
  const middle = along === "x" ? bounds.x + bounds.width / 2 : bounds.y + bounds.height / 2;
  const polygon = polygonOf(target);
  if (!polygon) return at;
  const across = along === "x" ? "y" : "x";
  const side =
    normal[across] > 0 ? (across === "x" ? bounds.x + bounds.width : bounds.y + bounds.height) : bounds[across];
  // The longest edge lying on the side
  let low = Infinity;
  let high = -Infinity;
  for (let index = 0; index < polygon.length; index += 1) {
    const a = polygon[index]!;
    const b = polygon[(index + 1) % polygon.length]!;
    if (Math.abs(a[across] - side) > 0.5 || Math.abs(b[across] - side) > 0.5) continue;
    const from = Math.min(a[along], b[along]);
    const to = Math.max(a[along], b[along]);
    if (to - from > high - low) {
      low = from;
      high = to;
    }
  }
  if (!(high - low > FLAT_RUN_MARGIN * 3)) return middle;
  return Math.min(high - FLAT_RUN_MARGIN, Math.max(low + FLAT_RUN_MARGIN, at));
}

/**
 * Where an end bound to `target` as a whole (`createAutoBinding`) meets it, heading for `toward`:
 * a target that picks its side (`getFlexibleEnd`), for an elbow the side facing it, and otherwise
 * where the line from it to the target's middle crosses the outline.
 */
function getAutoEnd(target: Target, toward: Point, routing: Routing, inner: Point): ArrowEnd {
  const flexible = getFlexibleEnd(target, toward, routing);
  if (flexible) return flexible;
  if (routing === "elbow") return getAutoSideEnd(target, toward, inner);
  return { ...clipToEdge(target, toward.x, toward.y, inner.x, inner.y), normal: null };
}

/**
 * Where an end bound to `target` as a whole heads: the point it's bound at, or the middle of a
 * target that picks its side (`Target.flexible`).
 */
function getAutoInner(target: Target, binding: Binding): Point {
  if (target.flexible) return getAttachCenter(target);
  const anchor = getAnchorPoint(target, binding);
  // A point in a corner of the box the outline doesn't reach (a diamond's, an ellipse's), left
  // there by a resize or another outline: no line to it crosses the outline, so the end heads for
  // the middle instead
  return isWithinOutline(target, anchor.x, anchor.y) ? anchor : getAttachCenter(target);
}

/**
 * What an arrow's `endpoint` heads for while it's dragged: the point it bends at nearest that end,
 * or else its other end: the middle of the target that end is bound to as a whole, where that end is
 * drawn, or where it is.
 */
export function getArrowEndAim<B extends Binding>(
  arrow: Arrow<B>,
  targets: TargetLookup<B>,
  endpoint: Endpoint
): Point {
  const bends = getDrawnArrowBends(arrow, targets);
  const bend = endpoint === "start" ? bends[0] : bends.at(-1);
  if (bend) return bend;
  const other = endpoint === "start" ? arrow.end : arrow.start;
  const otherTarget = other ? targets(other) : undefined;
  if (other && otherTarget && !getPinnedEnd(otherTarget, other)) return getAutoInner(otherTarget, other);
  return resolveArrowEndpoints(arrow, targets)[endpoint === "start" ? "end" : "start"];
}

/** Whether an arrow runs through points it bends at: a straight or a curved one. Elbows route themselves. */
function takesBends(arrow: Pick<Arrow<never>, "routing">): boolean {
  return arrow.routing !== "elbow";
}

/**
 * The points a straight or curved arrow bends at, between its ends, in order from its start. An
 * elbow arrow routes itself, so it has none.
 */
export function getArrowBends(arrow: Pick<Arrow<never>, "points" | "routing">): Point[] {
  if (!takesBends(arrow)) return [];
  const bends: Point[] = [];
  for (let index = 2; index + 3 < arrow.points.length; index += 2) {
    bends.push({ x: arrow.points[index]!, y: arrow.points[index + 1]! });
  }
  return bends;
}

/** An arrow's stored points with its ends at `start` and `end`, keeping the points it bends at. */
export function arrowPointsWithEnds(
  arrow: Pick<Arrow<never>, "points" | "routing">,
  start: Point,
  end: Point
): number[] {
  return [start.x, start.y, ...getArrowBends(arrow).flatMap(bend => [bend.x, bend.y]), end.x, end.y];
}

function resolveEnds<B extends Binding>(
  arrow: Arrow<B>,
  targets: TargetLookup<B>
): { start: ArrowEnd; end: ArrowEnd; arc?: Arc } {
  return resolveEndsThrough(arrow, targets, getDrawnArrowBends(arrow, targets));
}

/**
 * Where an arrow bends as it's drawn. A curved arrow with one bend, attached to a target, carries
 * its bend along with its ends: the bend is kept where it sat against the points its ends head for
 * as stored, moved, turned and scaled as those points move (`resolveAims`). So moving a target
 * shifts the arc rather than swelling it round a bend left behind. Carried a long way, it's
 * kept near them (`keepBendNear`). Other arrows bend where their points are.
 */
export function getDrawnArrowBends<B extends Binding>(arrow: Arrow<B>, targets: TargetLookup<B>): Point[] {
  const bends = getArrowBends(arrow);
  if (!carriesBend(arrow, bends)) return bends;
  const points = arrow.points;
  const from = { start: { x: points[0]!, y: points[1]! }, end: { x: points.at(-2)!, y: points.at(-1)! } };
  const aims = resolveAims(arrow, targets);
  const storedLength = Math.hypot(from.end.x - from.start.x, from.end.y - from.start.y);
  // Ends stored on top of each other (a new arrow) say nothing about where the bend sits against them
  if (storedLength < 1) return bends;
  const carried = carryWithEnds(bends[0]!, from, aims);
  // Grown far past the ends it was stored against, which were likely stored as something else
  // (where the ends met their outlines, say): kept near the ends instead
  const grown = Math.hypot(aims.end.x - aims.start.x, aims.end.y - aims.start.y) / storedLength;
  const kept = grown > MAX_CARRIED_GROWTH ? keepBendNear(carried, aims) : carried;
  // Carried round behind an end, the arc would swing most of the way round a circle: bowed
  // halfway between the ends instead, on the side it was
  const behind = isBehindAnEnd(kept, aims) && arcSweepThrough(aims.start, kept, aims.end) > MAX_CARRIED_SWEEP;
  return [behind ? bowHalfway(kept, aims) : kept];
}

/** How far round its circle, in radians, a curved arrow with a carried bend may run. */
const MAX_CARRIED_SWEEP = Math.PI * 1.5;

/** How far round the circle through them an arc from `start` through `bend` to `end` runs, or 0 if they're in a line. */
function arcSweepThrough(start: Point, bend: Point, end: Point): number {
  const arc = arcThrough(start, bend, end);
  if (!arc) return 0;
  const bendAngle = arcAngle(arc, bend);
  return (
    Math.abs(arcSweep(arcAngle(arc, start), bendAngle, arc.turn)) +
    Math.abs(arcSweep(bendAngle, arcAngle(arc, end), arc.turn))
  );
}

/** Whether `bend` is past `start` or `end`, along the line between them. */
function isBehindAnEnd(bend: Point, { start, end }: { start: Point; end: Point }): boolean {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const along = ((bend.x - start.x) * dx + (bend.y - start.y) * dy) / (dx * dx + dy * dy || 1);
  return along < 0 || along > 1;
}

/** `bend` moved to halfway along the line from `start` to `end`, as far to its side as it was, `BEND_ACROSS` at most. */
function bowHalfway(bend: Point, { start, end }: { start: Point; end: Point }): Point {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const length = Math.hypot(dx, dy);
  if (length < 1) return bend;
  const across = ((bend.x - start.x) * -dy + (bend.y - start.y) * dx) / (length * length);
  const kept = Math.min(BEND_ACROSS, Math.max(-BEND_ACROSS, across));
  return { x: start.x + dx / 2 - dy * kept, y: start.y + dy / 2 + dx * kept };
}

/**
 * The points an arrow's ends head for, which don't hang on how it bends: a floating end's point
 * inside its target, a pinned end where it's pinned, and a free end where it is. What a curved
 * arrow carries its bend against: they stay apart where targets touch or overlap, unlike where the
 * ends meet the outlines.
 */
function resolveAims<B extends Binding>(arrow: Arrow<B>, targets: TargetLookup<B>): { start: Point; end: Point } {
  const aim = (binding: B | undefined, index: number): Point => {
    const stored = { x: arrow.points[index] ?? 0, y: arrow.points[index + 1] ?? 0 };
    const target = binding ? targets(binding) : undefined;
    if (!binding || !target) return stored;
    const pinned = getPinnedEnd(target, binding);
    return pinned ? { x: pinned.x, y: pinned.y } : getAutoInner(target, binding);
  };
  return { start: aim(arrow.start, 0), end: aim(arrow.end, Math.max(2, arrow.points.length - 2)) };
}

/** How many times further apart a curved arrow's ends may get than as stored before its bend is kept near them. */
const MAX_CARRIED_GROWTH = 4;

/**
 * How far a curved arrow's one bend carried a long way may sit from its ends, against the distance
 * between the points they head for: along the line between them (from its start, as a share of
 * it) and out to the side of it. Kept within these, the arc doesn't swing round a huge circle.
 */
const BEND_ALONG = { least: -0.25, most: 1.25 };
const BEND_ACROSS = 1;

/** `bend` brought within `BEND_ALONG` and `BEND_ACROSS` of the line from `start` to `end`. */
function keepBendNear(bend: Point, { start, end }: { start: Point; end: Point }): Point {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const length = Math.hypot(dx, dy);
  if (length < 1) return bend;
  const ux = dx / length;
  const uy = dy / length;
  const along = ((bend.x - start.x) * ux + (bend.y - start.y) * uy) / length;
  const across = ((bend.x - start.x) * -uy + (bend.y - start.y) * ux) / length;
  const keptAlong = Math.min(BEND_ALONG.most, Math.max(BEND_ALONG.least, along));
  const keptAcross = Math.min(BEND_ACROSS, Math.max(-BEND_ACROSS, across));
  if (keptAlong === along && keptAcross === across) return bend;
  return {
    x: start.x + (ux * keptAlong - uy * keptAcross) * length,
    y: start.y + (uy * keptAlong + ux * keptAcross) * length,
  };
}

/** Whether `arrow` carries its bend along with its ends (`getDrawnArrowBends`). */
function carriesBend(arrow: Arrow<Binding>, bends: readonly Point[]): boolean {
  return arrow.routing === "curved" && bends.length === 1 && (!!arrow.start || !!arrow.end);
}

/** `point` moved, turned and scaled as the line between `from`'s ends becomes the line between `to`'s. */
function carryWithEnds(point: Point, from: { start: Point; end: Point }, to: { start: Point; end: Point }): Point {
  const ax = from.end.x - from.start.x;
  const ay = from.end.y - from.start.y;
  const bx = to.end.x - to.start.x;
  const by = to.end.y - to.start.y;
  const length = ax * ax + ay * ay;
  // The turn and scale from one line to the other, as a complex ratio
  const re = (bx * ax + by * ay) / length;
  const im = (by * ax - bx * ay) / length;
  const px = point.x - from.start.x;
  const py = point.y - from.start.y;
  return { x: to.start.x + re * px - im * py, y: to.start.y + im * px + re * py };
}

/**
 * An arrow's points as it's drawn now: its bends where they're drawn (`getDrawnArrowBends`), and its
 * ends where they meet their targets, or for one that carries its bend, the points they head for,
 * which it carries its bend against. Ends named in `freeing`, about to let go of their targets, are
 * stored where they're drawn. What to store when an arrow is rewritten from how it looks, so a
 * curved one's bend doesn't move against its ends.
 */
export function arrowPointsAsDrawn<B extends Binding>(
  arrow: Arrow<B>,
  targets: TargetLookup<B>,
  freeing: { start?: boolean; end?: boolean } = {}
): number[] {
  return pointsAround(arrow, targets, getDrawnArrowBends(arrow, targets), freeing);
}

/**
 * `arrow` bent right at `bends`, wherever its ends were stored: its ends stored as it carries its
 * bend against them, so a curved arrow's bend stays where it was put rather than being carried
 * along from ends stored elsewhere. For bends someone puts.
 */
export function placeArrowBends<B extends Binding, A extends Arrow<B>>(
  arrow: A,
  targets: TargetLookup<B>,
  bends: readonly Point[]
): A {
  return { ...arrow, points: pointsAround(arrow, targets, bends) };
}

/**
 * Stored points for `arrow` bent at `bends`: its ends where they're drawn, or for one that carries
 * its bend, the points they head for (`resolveAims`), but for ends in `freeing`.
 */
function pointsAround<B extends Binding>(
  arrow: Arrow<B>,
  targets: TargetLookup<B>,
  bends: readonly Point[],
  freeing: { start?: boolean; end?: boolean } = {}
): number[] {
  const drawn = resolveEndsThrough(arrow, targets, bends);
  const carries = carriesBend(arrow, bends);
  const aims = carries ? resolveAims(arrow, targets) : drawn;
  // An end let go of its target keeps where it's drawn, which is then where it heads for too
  const start = carries && !freeing.start ? aims.start : drawn.start;
  const end = carries && !freeing.end ? aims.end : drawn.end;
  return [start.x, start.y, ...bends.flatMap(bend => [bend.x, bend.y]), end.x, end.y];
}

/** `resolveEnds` with the arrow bent at `bends`. */
function resolveEndsThrough<B extends Binding>(
  arrow: Arrow<B>,
  targets: TargetLookup<B>,
  bends: readonly Point[]
): { start: ArrowEnd; end: ArrowEnd; arc?: Arc } {
  const resolve = (binding: B | undefined, index: number) => {
    const fallback = { x: arrow.points[index] ?? 0, y: arrow.points[index + 1] ?? 0 };
    const target = binding ? targets(binding) : undefined;
    if (!binding || !target) return { fallback };
    return {
      fallback,
      target,
      binding,
      pinned: touchingOutline(getPinnedEnd(target, binding), target, binding, arrow),
    };
  };
  const startEnd = resolve(arrow.start, 0);
  const endEnd = resolve(arrow.end, Math.max(2, arrow.points.length - 2));

  // An end bound to its target as a whole (`createAutoBinding`), or to one that picks its side,
  // finds its place on the outline again whenever either end moves
  const floats = (end: typeof startEnd) => !!end.target && !end.pinned;
  // What the other end heads for: a floating end's middle, since its place isn't picked yet
  const aim = (end: typeof startEnd): Point =>
    end.target && end.binding && floats(end) ? getAutoInner(end.target, end.binding) : (end.pinned ?? end.fallback);

  const clip = (end: typeof startEnd, other: Point): ArrowEnd => {
    const routing = arrow.routing ?? "straight";
    const flexible = end.target ? getFlexibleEnd(end.target, other, routing) : null;
    if (flexible) return flexible;
    if (end.pinned) return end.pinned;
    if (!end.target || !end.binding) return { ...end.fallback, normal: null };
    // An elbow leaves square from the side facing the other end
    if (routing === "elbow") return getAutoSideEnd(end.target, other, getAutoInner(end.target, end.binding));
    // A straight or curved one stops where the line from the other end meets the outline
    const anchor = getAutoInner(end.target, end.binding);
    return { ...clipToEdge(end.target, other.x, other.y, anchor.x, anchor.y), normal: null };
  };
  // An arrow that bends heads from each end to its nearest bend rather than to the other end
  const firstBend = bends[0];
  const lastBend = bends.at(-1);
  const start = clip(startEnd, firstBend ?? aim(endEnd));
  // A floating start is aimed at by its middle, so both ends pick places that face each other
  const end = clip(endEnd, lastBend ?? (floats(startEnd) ? aim(startEnd) : start));

  // A curved arrow with one bend runs on the circle through it and the points its ends head for,
  // and a floating end stops where that circle crosses its target's outline
  if (arrow.routing !== "curved" || bends.length !== 1) return { start, end };
  const bend = bends[0]!;
  const arc = arcThrough(aim(startEnd), bend, aim(endEnd));
  if (!arc) return { start, end };
  const onArc = (end: typeof startEnd, resolved: ArrowEnd, direction: 1 | -1): ArrowEnd => {
    if (!floats(end) || !end.target || !end.binding) return resolved;
    const entry = arcEntry(end.target, arc, arcAngle(arc, bend), arcAngle(arc, aim(end)), direction);
    return entry ? { ...entry, normal: null } : resolved;
  };
  const arcStart = onArc(startEnd, start, arc.turn === 1 ? -1 : 1);
  const arcEnd = onArc(endEnd, end, arc.turn);
  // Ends that didn't land on the circle (inside their target, or its bend is) are left off it
  if (!onCircle(arc, arcStart) || !onCircle(arc, arcEnd)) return { start, end };
  return { start: arcStart, end: arcEnd, arc };
}

function onCircle(arc: Arc, point: Point): boolean {
  return Math.abs(Math.hypot(point.x - arc.center.x, point.y - arc.center.y) - arc.radius) < 0.5;
}

/** Whether `point` is inside where arrows meet `target`: its outline, or the circle of a round flexible one. */
function isInsideAttachOutline(target: Target, point: Point): boolean {
  if (target.flexible !== "round") return isWithinOutline(target, point.x, point.y);
  const bounds = target.box;
  const center = getAttachCenter(target);
  return Math.hypot(point.x - center.x, point.y - center.y) < Math.min(bounds.width, bounds.height) / 2;
}

/** How many steps an arc is walked in to find where it enters a target. */
const ARC_ENTRY_STEPS = 64;

/**
 * Where `arc`, followed from angle `from` toward `to` (inside `target`) in `direction`, first
 * enters the target's outline, a gap short of it along the arc. Null when it starts inside already
 * or never enters.
 */
function arcEntry(target: Target, arc: Arc, from: number, to: number, direction: 1 | -1): Point | null {
  if (isInsideAttachOutline(target, arcPoint(arc, from))) return null;
  const sweep = arcSweep(from, to, direction);
  let outside = 0;
  let inside = -1;
  for (let step = 1; step <= ARC_ENTRY_STEPS; step += 1) {
    const t = step / ARC_ENTRY_STEPS;
    if (isInsideAttachOutline(target, arcPoint(arc, from + sweep * t))) {
      inside = t;
      break;
    }
    outside = t;
  }
  if (inside < 0) return null;
  for (let index = 0; index < 24; index += 1) {
    const middle = (outside + inside) / 2;
    if (isInsideAttachOutline(target, arcPoint(arc, from + sweep * middle))) inside = middle;
    else outside = middle;
  }
  const gap = gapOf(target) / arc.radius;
  return arcPoint(arc, from + sweep * outside - Math.sign(sweep) * gap);
}

/** An end of an arrow bound to a target as a whole: what a selected arrow shows as a guide (`getArrowInsideGuides`). */
export interface ArrowInsideGuide {
  endpoint: Endpoint;
  /** The point inside the target the end heads for. */
  inner: Point;
  /** Where the end is drawn, on the outline. */
  edge: Point;
  /** For an arrow on an arc, the guide on round it from `edge` to `inner`, as a bezier chain. */
  curve?: number[];
  /** Whether `inner` can be moved: not for a target that picks where arrows meet it (`Target.flexible`). */
  movable: boolean;
}

/**
 * The ends of `arrow` bound to a target as a whole, each with the point inside it that the end
 * heads for and where it is drawn on the outline: what a selected arrow shows as a guide, along
 * `curve` (a bezier chain from the edge) for an arrow on an arc.
 */
export function getArrowInsideGuides<B extends Binding>(arrow: Arrow<B>, targets: TargetLookup<B>): ArrowInsideGuide[] {
  const ends = resolveEnds(arrow, targets);
  // An elbow's ends as drawn, which a segment moved by hand may have taken to another side
  const elbow = arrow.routing === "elbow" ? routeElbowMoved(arrow, targets) : null;
  return (["start", "end"] as const).flatMap(endpoint => {
    const binding = arrow[endpoint];
    const target = binding ? targets(binding) : undefined;
    if (!binding || !target || getPinnedEnd(target, binding)) return [];
    let inner = getAutoInner(target, binding);
    let edge = { x: ends[endpoint].x, y: ends[endpoint].y };
    if (elbow) {
      const route = endpoint === "start" ? elbow : [...elbow].reverse();
      edge = { ...route[0]! };
      // Square into the target from where the elbow leaves it: only how far in comes from the point it heads for
      const next = route.find(point => point.x !== edge.x || point.y !== edge.y);
      if (next && segmentAxis(edge, next) === "y") inner = { x: inner.x, y: edge.y };
      else if (next && segmentAxis(edge, next) === "x") inner = { x: edge.x, y: inner.y };
    }
    if (Math.hypot(inner.x - edge.x, inner.y - edge.y) < 1) return [];
    const movable = !target.flexible;
    if (!ends.arc) return [{ endpoint, inner, edge, movable }];
    // An arrow on an arc heads on round it to the point
    const { arc } = ends;
    const from = arcAngle(arc, edge);
    const direction = endpoint === "end" ? arc.turn : arc.turn === 1 ? -1 : 1;
    const curve = [edge.x, edge.y, ...arcBeziers(arc, from, arcSweep(from, arcAngle(arc, inner), direction))];
    return [{ endpoint, inner, edge, curve, movable }];
  });
}

/**
 * Where `arrow`'s `endpoint`, bound by `binding` to a target as a whole (`createAutoBinding`), would
 * meet its outline when the arrow runs on an arc (a curved arrow with one bend), and the guide on
 * round the arc to the point it heads for: what the end is drawn at while dragged there, so it
 * stays on the arc. Null for other arrows, which meet the outline on the line from their bend or
 * other end.
 */
export function getArcAutoEnd<B extends Binding>(
  arrow: Arrow<B>,
  targets: TargetLookup<B>,
  endpoint: Endpoint,
  binding: B
): { edge: Point; curve: number[] } | null {
  if (arrow.routing !== "curved" || getArrowBends(arrow).length !== 1) return null;
  // Bent where it's drawn now, as it will be once dropped
  const bound: Arrow<B> = { ...arrow, [endpoint]: binding };
  const trial = placeArrowBends(bound, targets, getDrawnArrowBends(arrow, targets));
  const guide = getArrowInsideGuides(trial, targets).find(each => each.endpoint === endpoint);
  return guide?.curve ? { edge: guide.edge, curve: guide.curve } : null;
}

/**
 * The outline an arrow's `endpoint` stops at, as a line: its end, and which way is out of the
 * target there. For heads that spread across the end (a crow's foot), so each toe can reach the
 * outline. Null for an end attached to nothing or inside its target.
 */
export function getArrowEndSurface<B extends Binding>(
  arrow: Arrow<B>,
  targets: TargetLookup<B>,
  endpoint: Endpoint
): { x: number; y: number; normal: Point } | null {
  const binding = arrow[endpoint];
  if (!binding || binding.inside) return null;
  const target = targets(binding);
  if (!target) return null;
  const end = resolveArrowEndpoints(arrow, targets)[endpoint];
  // Pinned on the outline, it touches it, and the outline there says which way is out
  const pinned = target.flexible ? null : getPinnedEnd(target, binding);
  if (pinned?.normal) return { x: end.x, y: end.y, normal: pinned.normal };
  const edge = getClosestEdgePoint(target, end.x, end.y);
  const dx = end.x - edge.x;
  const dy = end.y - edge.y;
  const distance = Math.hypot(dx, dy);
  // An end on the outline itself (no gap) says nothing about which way is out
  if (distance < 0.5) return null;
  return { x: end.x, y: end.y, normal: { x: dx / distance, y: dy / distance } };
}

/** Where an arrow's ends are drawn. */
export function resolveArrowEndpoints<B extends Binding>(
  arrow: Arrow<B>,
  targets: TargetLookup<B>
): { start: Point; end: Point } {
  // An elbow with segments moved by hand may leave its targets from other sides than it would on its own
  if (arrow.routing === "elbow" && arrow.elbowSegments?.length) {
    const route = routeElbowMoved(arrow, targets);
    return { start: { ...route[0]! }, end: { ...route.at(-1)! } };
  }
  const { start, end } = resolveEnds(arrow, targets);
  return { start: { x: start.x, y: start.y }, end: { x: end.x, y: end.y } };
}

/** The axis-aligned direction closest to `vector`, pointing right when it has no length. */
function toAxisDirection(vector: Point): Point {
  if (Math.abs(vector.x) >= Math.abs(vector.y)) return { x: vector.x < 0 ? -1 : 1, y: 0 };
  return { x: 0, y: vector.y < 0 ? -1 : 1 };
}

/** How far off square an outline may slope, as the share of its normal across, before an elbow picks which way to leave it by the other end. */
const SLANTED_NORMAL = Math.sin(Math.PI / 8);

/**
 * The way an elbow leaves `end` for `other`: square out of the outline it's attached at, and from
 * an outline that slopes (a diamond's side), whichever of the two square ways out of it faces the
 * other end more, so a slope near 45° doesn't decide it by a hair. A free end heads for the other.
 */
function elbowLeaving(end: ArrowEnd, other: Point): Point {
  const toward = { x: other.x - end.x, y: other.y - end.y };
  const { normal } = end;
  if (!normal) return toAxisDirection(toward);
  if (Math.min(Math.abs(normal.x), Math.abs(normal.y)) < SLANTED_NORMAL) return toAxisDirection(normal);
  const across = { x: Math.sign(normal.x), y: 0 };
  const down = { x: 0, y: Math.sign(normal.y) };
  return toward.x * across.x >= toward.y * down.y ? across : down;
}

/** How far an elbow runs straight out of a target before it can turn back past it. */
const ELBOW_STUB = 20;

/**
 * An orthogonal route that leaves `start` along `startOut` (horizontal) and arrives at `end`
 * moving against `endOut`, so it meets both targets square.
 */
function routeElbowFromHorizontal(start: Point, startOut: Point, end: Point, endOut: Point): Point[] {
  if (endOut.x !== 0) {
    const ahead = (end.x - start.x) * startOut.x > 0;
    if (endOut.x !== startOut.x && ahead) {
      if (Math.abs(start.y - end.y) < ELBOW_MIN_JOG) return [start, end];
      const midX = (start.x + end.x) / 2;
      return [start, { x: midX, y: start.y }, { x: midX, y: end.y }, end];
    }
    if (endOut.x === startOut.x) {
      const x = startOut.x > 0 ? Math.max(start.x, end.x) + ELBOW_STUB : Math.min(start.x, end.x) - ELBOW_STUB;
      return [start, { x, y: start.y }, { x, y: end.y }, end];
    }
    // Back to back: out of each target, then across between them
    const midY = (start.y + end.y) / 2;
    const startX = start.x + startOut.x * ELBOW_STUB;
    const endX = end.x + endOut.x * ELBOW_STUB;
    return [start, { x: startX, y: start.y }, { x: startX, y: midY }, { x: endX, y: midY }, { x: endX, y: end.y }, end];
  }

  // Arriving vertically: one corner when the end is ahead and the start is on its outward side
  if ((end.x - start.x) * startOut.x > 0 && (start.y - end.y) * endOut.y > 0) {
    return [start, { x: end.x, y: start.y }, end];
  }
  const startX = start.x + startOut.x * ELBOW_STUB;
  const endY = end.y + endOut.y * ELBOW_STUB;
  return [start, { x: startX, y: start.y }, { x: startX, y: endY }, { x: end.x, y: endY }, end];
}

/** Whether `binding` attaches an end to a target that's there. */
function isAttached<B extends Binding>(binding: B | undefined, targets: TargetLookup<B>): boolean {
  return !!binding && !!targets(binding);
}

/** An elbow arrow's route as it works it out, before any segments moved by hand. */
function routeElbowAuto<B extends Binding>(arrow: Arrow<B>, targets: TargetLookup<B>): Point[] {
  const { start, end } = resolveEnds(arrow, targets);
  // Ends at one point, as an arrow is when drawing starts, have no route to turn on. An elbow turns
  // only to run square between two targets: until both its ends are attached it runs straight
  if (start.x === end.x && start.y === end.y) return [start, end];
  if (!isAttached(arrow.start, targets) || !isAttached(arrow.end, targets)) return [start, end];
  // A free end, or one inside its target, heads toward the other end
  const startOut = elbowLeaving(start, end);
  const endOut = elbowLeaving(end, start);

  const swap = (point: Point) => ({ x: point.y, y: point.x });
  const route =
    startOut.x !== 0
      ? routeElbowFromHorizontal(start, startOut, end, endOut)
      : routeElbowFromHorizontal(swap(start), swap(startOut), swap(end), swap(endOut)).map(swap);
  return route;
}

/** The axis a segment sits at a fixed place on: x for a vertical one, y for a horizontal one. Null for none. */
function segmentAxis(from: Point, to: Point): "x" | "y" | null {
  if (from.x === to.x && from.y !== to.y) return "x";
  if (from.y === to.y && from.x !== to.x) return "y";
  return null;
}

/**
 * An elbow route with the segments moved by hand put where they were moved to. Each moves both
 * its corners, so the segments either side stretch to meet it and the route stays square.
 */
function applyElbowSegments(route: Point[], segments: readonly ElbowSegment[] | undefined): Point[] {
  if (!segments?.length) return route;
  const count = route.length - 1;
  const moved = route.map(point => ({ ...point }));
  for (const segment of segments) {
    // The first and last segments leave and reach their targets, so they stay where the ends put them
    if (segment.of !== count || segment.index < 1 || segment.index > count - 2) continue;
    const from = route[segment.index]!;
    const to = route[segment.index + 1]!;
    if (segmentAxis(from, to) !== segment.axis) continue;
    moved[segment.index]![segment.axis] = segment.at;
    moved[segment.index + 1]![segment.axis] = segment.at;
  }
  return moved;
}

/** How far inside a target's side a moved segment must sit for the arrow to leave along it. */
const ELBOW_ALONG_MARGIN = 1;

/**
 * An end bound to `target` as a whole, refitted to the segment moved by hand beside it: `route`
 * runs from this end, `route[1]` to `route[2]` being that segment. Over the target, the arrow leaves
 * along it from the side it heads out of, and `route[1]` becomes the end too (a segment with no
 * length, so segments keep their places). Past the target, it leaves from the side facing it. As it
 * is otherwise. Turned targets keep the side the route picked.
 */
function refitElbowEnd(route: Point[], target: Target): Point[] {
  if (route.length < 4 || target.rotation) return route;
  const axis = segmentAxis(route[1]!, route[2]!);
  if (!axis) return route;
  const across = axis === "x" ? "y" : "x";
  const bounds = target.box;
  const low = { x: bounds.x, y: bounds.y };
  const high = { x: bounds.x + bounds.width, y: bounds.y + bounds.height };
  const middle = centerOf(bounds);
  const at = route[1]![axis];
  const point = (along: number, off: number): Point => (axis === "x" ? { x: along, y: off } : { x: off, y: along });
  const meet = (outside: Point, inner: Point, normal: Point): ArrowEnd => ({
    ...clipToEdge(target, outside.x, outside.y, inner.x, inner.y),
    normal,
  });
  const next = route.map(corner => ({ ...corner }));

  if (at > low[axis] + ELBOW_ALONG_MARGIN && at < high[axis] - ELBOW_ALONG_MARGIN) {
    // Over the target: out of the side the segment heads past, along the segment
    const far = route[2]![across];
    const direction = far > high[across] ? 1 : far < low[across] ? -1 : 0;
    if (!direction) return route;
    const side = direction > 0 ? high[across] + 1 : low[across] - 1;
    const normal = axis === "x" ? { x: 0, y: direction } : { x: direction, y: 0 };
    const end = meet(point(at, side), point(at, middle[across]), normal);
    next[0] = { x: end.x, y: end.y };
    next[1] = { x: end.x, y: end.y };
    return next;
  }
  // Past the target: out of the side facing the segment, at the height the route leaves it
  const direction = at >= high[axis] ? 1 : at <= low[axis] ? -1 : 0;
  if (!direction) return route;
  // Already leaving from that side
  if (direction > 0 ? route[0]![axis] >= high[axis] : route[0]![axis] <= low[axis]) return route;
  const leaving = route[0]![across];
  const side = direction > 0 ? high[axis] + 1 : low[axis] - 1;
  const normal = axis === "x" ? { x: direction, y: 0 } : { x: 0, y: direction };
  const end = meet(point(side, leaving), point(middle[axis], leaving), normal);
  next[0] = { x: end.x, y: end.y };
  return next;
}

/**
 * An elbow route with its segments moved by hand put in place, and each end bound to its target as
 * a whole meeting the target where the moved segment beside it needs: auto ends pick their side
 * for the route as it is, not for the one worked out before the move. A refitted end may share a
 * point with the corner after it, so segments keep their places.
 */
function routeElbowMoved<B extends Binding>(arrow: Arrow<B>, targets: TargetLookup<B>): Point[] {
  return routeElbowKept(arrow, targets) ?? routeElbowPartlyMoved(arrow, targets);
}

/**
 * The inner segments of a route `of` segments long, each moved by hand, in order: all of them, as
 * a drag keeps them (`moveElbowSegment`), turning each way in turn. Null when some are missing.
 */
function keptSegments(segments: readonly ElbowSegment[] | undefined): ElbowSegment[] | null {
  if (!segments?.length) return null;
  const of = segments[0]!.of;
  if (of < 3 || segments.length !== of - 2) return null;
  const ordered = [...segments].sort((a, b) => a.index - b.index);
  const whole = ordered.every(
    (segment, position) =>
      segment.of === of &&
      segment.index === position + 1 &&
      (position === 0 || segment.axis !== ordered[position - 1]!.axis)
  );
  return whole ? ordered : null;
}

/**
 * Where an elbow meets the target at one of its ends, given the inner segment beside it, which sits
 * at `at` on `axis`, and `far`, where on the other axis the route heads past that segment. The end
 * leaves square toward the segment, and `corner` is where it turns onto it. Bound to the target as a
 * whole, the end finds its side: over the target, out of the side the route heads past, along the
 * segment (the end is the corner then); past it, out of the side facing the segment. Pinned, it
 * stays where it is. Null where the route can't be kept: it would have to go into the target, or
 * the target is turned.
 */
function keptElbowEnd(
  end: ArrowEnd,
  target: Target | undefined,
  binding: Binding | undefined,
  axis: "x" | "y",
  at: number,
  far: number
): { end: Point; corner: Point } | null {
  const across = axis === "x" ? "y" : "x";
  const point = (onAxis: number, onAcross: number): Point =>
    axis === "x" ? { x: onAxis, y: onAcross } : { x: onAcross, y: onAxis };
  const floats = !!target && !!binding && !target.flexible && !getPinnedEnd(target, binding);
  if (!target || !binding || !floats) {
    const corner = point(at, end[across]);
    // A pinned end leaves out of its outline, not along it or back into the target
    if (end.normal) {
      const out = (corner.x - end.x) * end.normal.x + (corner.y - end.y) * end.normal.y;
      if (out <= 0.5 && Math.hypot(corner.x - end.x, corner.y - end.y) > 0.5) return null;
    }
    return { end: { x: end.x, y: end.y }, corner };
  }
  if (target.rotation) return null;
  const bounds = target.box;
  const low = { x: bounds.x, y: bounds.y };
  const high = { x: bounds.x + bounds.width, y: bounds.y + bounds.height };
  const middle = centerOf(bounds);
  if (at > low[axis] + ELBOW_ALONG_MARGIN && at < high[axis] - ELBOW_ALONG_MARGIN) {
    // Over the target: out of the side the route heads past, along the segment
    const direction = far > high[across] ? 1 : far < low[across] ? -1 : 0;
    if (!direction) return null;
    const side = direction > 0 ? high[across] + 1 : low[across] - 1;
    const edge = clipToEdge(target, ...xy(point(at, side)), ...xy(point(at, middle[across])));
    return { end: edge, corner: edge };
  }
  // Past it: out of the side facing the segment, in line with where the end heads where it can be
  const direction = at >= middle[axis] ? 1 : -1;
  const normal = point(direction, 0);
  const leave = leavingAlong(target, normal, getAutoInner(target, binding)[across]);
  const side = direction > 0 ? high[axis] + 1 : low[axis] - 1;
  const edge = clipToEdge(target, ...xy(point(side, leave)), ...xy(point(middle[axis], leave)));
  return { end: edge, corner: point(at, edge[across]) };
}

function xy(point: Point): [number, number] {
  return [point.x, point.y];
}

/**
 * The route an elbow was shaped into by hand, kept: every inner segment where it was moved to
 * (`keptSegments`), and the ends refitted to it as the targets move (`keptElbowEnd`). Null when it
 * has none kept, or they can't be kept where the targets are now, as when one moved past a segment.
 */
function routeElbowKept<B extends Binding>(arrow: Arrow<B>, targets: TargetLookup<B>): Point[] | null {
  const segments = keptSegments(arrow.elbowSegments);
  if (!segments) return null;
  const ends = resolveEnds(arrow, targets);
  const targetOf = (binding: B | undefined) => (binding ? targets(binding) : undefined);
  const first = segments[0]!;
  const last = segments.at(-1)!;
  const across = (segment: ElbowSegment) => (segment.axis === "x" ? "y" : "x");
  // Past the segment beside each end the route heads for the next segment, or the other end
  const startFar = segments[1]?.at ?? getElbowAim(arrow, targets, "end", ends.end)[across(first)];
  const endFar = segments.at(-2)?.at ?? getElbowAim(arrow, targets, "start", ends.start)[across(last)];
  const start = keptElbowEnd(ends.start, targetOf(arrow.start), arrow.start, first.axis, first.at, startFar);
  const end = keptElbowEnd(ends.end, targetOf(arrow.end), arrow.end, last.axis, last.at, endFar);
  if (!start || !end) return null;
  const corners = segments.slice(1).map((segment, position) => {
    const before = segments[position]!;
    return before.axis === "x" ? { x: before.at, y: segment.at } : { x: segment.at, y: before.at };
  });
  return [start.end, start.corner, ...corners, end.corner, end.end];
}

/** What an elbow's `endpoint` is aimed at from afar: where a floating end heads inside its target, or where it's drawn. */
function getElbowAim<B extends Binding>(
  arrow: Arrow<B>,
  targets: TargetLookup<B>,
  endpoint: Endpoint,
  drawn: Point
): Point {
  const binding = arrow[endpoint];
  const target = binding ? targets(binding) : undefined;
  if (binding && target && !getPinnedEnd(target, binding)) return getAutoInner(target, binding);
  return drawn;
}

/**
 * An elbow route worked out afresh where the targets are, with the segments moved by hand put in
 * place: they apply while it has as many segments as when they were moved.
 */
function routeElbowPartlyMoved<B extends Binding>(arrow: Arrow<B>, targets: TargetLookup<B>): Point[] {
  const route = applyElbowSegments(routeElbowAuto(arrow, targets), arrow.elbowSegments);
  const count = route.length - 1;
  const movedAt = (index: number) =>
    !!arrow.elbowSegments?.some(segment => segment.of === count && segment.index === index);
  const autoTarget = (binding: B | undefined) => {
    const target = binding ? targets(binding) : undefined;
    if (!binding || !target || target.flexible || getPinnedEnd(target, binding)) return null;
    return target;
  };
  let refitted = route;
  const startTarget = movedAt(1) ? autoTarget(arrow.start) : null;
  if (startTarget) refitted = refitElbowEnd(refitted, startTarget);
  const endTarget = movedAt(count - 2) ? autoTarget(arrow.end) : null;
  if (endTarget) refitted = refitElbowEnd([...refitted].reverse(), endTarget).reverse();
  return refitted;
}

function routeElbow<B extends Binding>(arrow: Arrow<B>, targets: TargetLookup<B>): number[] {
  const route = routeElbowMoved(arrow, targets);
  // Without the corners a refitted end shares, so the ends' segments, and the heads, have a direction
  const drawn = route.filter(
    (point, index) => index === 0 || point.x !== route[index - 1]!.x || point.y !== route[index - 1]!.y
  );
  return drawn.flatMap(point => [point.x, point.y]);
}

/**
 * A segment of an elbow arrow that can be moved by hand: each one between the two that leave and
 * reach the arrow's ends. It slides along `axis`, its middle at `x`, `y`.
 */
export interface ElbowSegmentHandle {
  index: number;
  of: number;
  axis: "x" | "y";
  x: number;
  y: number;
  /** The segment's length. */
  length: number;
  /** Moved by hand rather than where the route puts it. */
  moved: boolean;
}

/** The inner segments of an elbow arrow, as drawn, that can be dragged. None for other arrows. */
export function getElbowSegmentHandles<B extends Binding>(
  arrow: Arrow<B>,
  targets: TargetLookup<B>
): ElbowSegmentHandle[] {
  if (arrow.routing !== "elbow") return [];
  const kept = routeElbowKept(arrow, targets);
  if (kept) {
    const segments = keptSegments(arrow.elbowSegments)!;
    return segments.map(segment => {
      const from = kept[segment.index]!;
      const to = kept[segment.index + 1]!;
      return {
        index: segment.index,
        of: segment.of,
        axis: segment.axis,
        x: (from.x + to.x) / 2,
        y: (from.y + to.y) / 2,
        length: Math.hypot(to.x - from.x, to.y - from.y),
        moved: true,
      };
    });
  }
  const auto = routeElbowAuto(arrow, targets);
  const route = routeElbowMoved(arrow, targets);
  const count = route.length - 1;
  const handles: ElbowSegmentHandle[] = [];
  for (let index = 1; index <= count - 2; index += 1) {
    const from = route[index]!;
    const to = route[index + 1]!;
    const axis = segmentAxis(auto[index]!, auto[index + 1]!);
    if (!axis) continue;
    const moved = !!arrow.elbowSegments?.some(
      segment => segment.index === index && segment.of === count && segment.axis === axis
    );
    handles.push({
      index,
      of: count,
      axis,
      x: (from.x + to.x) / 2,
      y: (from.y + to.y) / 2,
      length: Math.hypot(to.x - from.x, to.y - from.y),
      moved,
    });
  }
  return handles;
}

/**
 * The arrow with the inner segment `handle` names moved to `at` on its axis, or put back where the
 * route puts it when `at` is null. Given the `targets`, a move keeps every other inner segment where
 * it's drawn now too, so the route keeps the shape it was given as the targets move
 * (`routeElbowKept`), rather than being worked out afresh round the one segment.
 */
export function moveElbowSegment<B extends Binding, A extends Arrow<B>>(
  arrow: A,
  handle: Pick<ElbowSegmentHandle, "index" | "of" | "axis">,
  at: number | null,
  targets?: TargetLookup<B>
): A {
  const drawn =
    targets && at !== null
      ? getElbowSegmentHandles(arrow, targets)
          .filter(each => each.of === handle.of)
          .map(each => ({ index: each.index, of: each.of, axis: each.axis, at: each[each.axis] }))
      : [];
  // Segments moved on a route of another length no longer apply: they're dropped with this change
  const others = [...(arrow.elbowSegments ?? []), ...drawn].filter(
    (segment, position, all) =>
      segment.of === handle.of &&
      segment.index !== handle.index &&
      all.findIndex(other => other.index === segment.index && other.of === segment.of) === position
  );
  const segments = at === null ? others : [...others, { index: handle.index, of: handle.of, axis: handle.axis, at }];
  segments.sort((a, b) => a.index - b.index);
  if (segments.length) return { ...arrow, elbowSegments: segments };
  const rest = { ...arrow };
  delete rest.elbowSegments;
  return rest;
}

/**
 * A curved arrow's route as a bezier chain: the start, then (control 1, control 2, point) for each
 * stretch. It runs where a straight arrow would, but through its bends in one smooth curve rather
 * than turning corners, so without any it's straight. Through one bend it's an arc of the circle
 * through its ends and the bend (`resolveEnds`), and through more `curveThrough` its points, as a
 * curved line.
 */
function routeCurved<B extends Binding>(arrow: Arrow<B>, targets: TargetLookup<B>): number[] {
  const bends = getDrawnArrowBends(arrow, targets);
  const { start, end, arc } = resolveEndsThrough(arrow, targets, bends);
  if (!arc || bends.length !== 1) return curveThrough([start, ...bends, end]);
  // One bend: along the circle through it, from the start to the bend and on to the end
  const bend = bends[0]!;
  const startAngle = arcAngle(arc, start);
  const bendAngle = arcAngle(arc, bend);
  const toBend = arcBeziers(arc, startAngle, arcSweep(startAngle, bendAngle, arc.turn));
  const toEnd = arcBeziers(arc, bendAngle, arcSweep(bendAngle, arcAngle(arc, end), arc.turn));
  // The bend and the end exactly where they are, not where the circle's sums put them
  toBend.splice(-2, 2, bend.x, bend.y);
  toEnd.splice(-2, 2, end.x, end.y);
  return [start.x, start.y, ...toBend, ...toEnd];
}

/**
 * The arrow's route as drawn, flat [x, y, ...]: the points of a straight or elbow arrow's
 * polyline, or a curved arrow's bezier chain (the start, then control 1, control 2 and point for
 * each stretch).
 */
export function resolveArrowPoints<B extends Binding>(arrow: Arrow<B>, targets: TargetLookup<B>): number[] {
  switch (arrow.routing ?? "straight") {
    case "elbow":
      return routeElbow(arrow, targets);
    case "curved":
      return routeCurved(arrow, targets);
    default: {
      const { start, end } = resolveEnds(arrow, targets);
      return arrowPointsWithEnds(arrow, start, end);
    }
  }
}

/** Binds to the point on the target's outline closest to (x, y), where the arrow stays attached. */
export function createBinding(target: Target, x: number, y: number): { anchor: Anchor } {
  // A target that picks where arrows meet it is bound at its middle, wherever it was pressed. The
  // end then stops where the line from the other end meets its edge, so the arrow points at it
  // from any side, and keeps doing so as either end moves.
  if (target.flexible) return { anchor: { nx: 0.5, ny: 0.5 } };
  const bounds = target.box;
  const edge = getClosestEdgePoint(target, x, y);
  const local = target.rotation ? unturn(target, edge) : edge;
  const nx = bounds.width > 0 ? (local.x - bounds.x) / bounds.width : 0.5;
  const ny = bounds.height > 0 ? (local.y - bounds.y) / bounds.height : 0.5;
  return { anchor: { nx: Math.min(1, Math.max(0, nx)), ny: Math.min(1, Math.max(0, ny)) } };
}

/** A press this close inside a target's outline attaches right there rather than on the facing side. */
const OUTLINE_PICK_DISTANCE = 12;

/**
 * Whether an arrow end dropped at (x, y) is far enough inside `target` to stay right there
 * (`Binding.inside`) rather than meet its outline. Targets that pick where arrows meet them, take
 * them only at their outline, or are bare never hold one inside.
 */
export function isWellInside(target: Target, x: number, y: number): boolean {
  if (target.bare || target.outlineOnly || target.flexible) return false;
  const edge = getClosestEdgePoint(target, x, y);
  if (Math.hypot(edge.x - x, edge.y - y) <= OUTLINE_PICK_DISTANCE) return false;
  return isWithinOutline(target, x, y);
}

/** Whether `x, y` is inside `target`'s outline: its box, or the circle or polygon in it. */
export function isWithinOutline(target: Target, x: number, y: number): boolean {
  const local = unturn(target, { x, y });
  const circle = circleOf(target);
  if (circle) return Math.hypot(local.x - circle.x, local.y - circle.y) < circle.radius;
  const bounds = target.box;
  const polygon = polygonOf(target);
  if (polygon) return insidePolygon(polygon, local);
  return (
    local.x > bounds.x && local.x < bounds.x + bounds.width && local.y > bounds.y && local.y < bounds.y + bounds.height
  );
}

/**
 * What an end dragged or drawn to (x, y), deep inside `target`, would be bound as
 * (`createAutoBinding`): the point inside it heads for, and where it meets the outline facing
 * `toward`, the arrow's other end (the target's middle when unset), on its `routing`, which the end
 * is drawn at.
 */
export function previewAutoEnd(
  target: Target,
  x: number,
  y: number,
  { toward, routing = "straight" }: { toward?: Point; routing?: Routing } = {}
): { inner: Point; edge: Point } {
  const inner = getAutoInner(target, createAutoBinding(target, x, y));
  const edge = getAutoEnd(target, toward ?? getAttachCenter(target), routing, inner);
  return { inner, edge: { x: edge.x, y: edge.y } };
}

/** Binds an arrow end right at (x, y) inside `target`, where it stays as the target moves and resizes. */
export function createInsideBinding(target: Target, x: number, y: number): { anchor: Anchor; inside: true } {
  const bounds = target.box;
  const local = unturn(target, { x, y });
  const nx = bounds.width > 0 ? (local.x - bounds.x) / bounds.width : 0.5;
  const ny = bounds.height > 0 ? (local.y - bounds.y) / bounds.height : 0.5;
  return { anchor: { nx: Math.min(1, Math.max(0, nx)), ny: Math.min(1, Math.max(0, ny)) }, inside: true };
}

/** `binding` at `anchor`, neither pinned inside nor anything else it said: the rest of it, its target's name, kept. */
function rebound<B extends Binding>(binding: B, anchor: Anchor): B {
  const next = { ...binding, anchor };
  delete next.inside;
  return next;
}

/**
 * `arrow` with its `endpoint` switched between pinned and bound to its target as a whole, as a
 * double-click on the end does. Pinned on the outline, it binds to the whole target, heading for
 * its middle; pinned inside (`inside`), it binds to the whole target heading where it was pinned.
 * Bound to the whole target, it's pinned where it meets the outline now. Null for an end bound to
 * nothing, or to a target that picks where arrows meet it (`Target.flexible`).
 */
export function switchArrowEnd<B extends Binding, A extends Arrow<B>>(
  arrow: A,
  targets: TargetLookup<B>,
  endpoint: Endpoint
): A | null {
  const binding = arrow[endpoint];
  const target = binding ? targets(binding) : undefined;
  if (!binding || !target || target.flexible) return null;
  let next: B;
  if (binding.inside) next = rebound(binding, binding.anchor);
  else if (getPinnedEnd(target, binding)) next = rebound(binding, { nx: 0.5, ny: 0.5 });
  else {
    const at = resolveArrowEndpoints(arrow, targets)[endpoint];
    next = rebound(binding, createBinding(target, at.x, at.y).anchor);
  }
  return { ...arrow, [endpoint]: next };
}

/** Whether `binding` holds its end in one place, on the outline or inside, rather than sliding round the target. */
export function isPinnedArrowEnd(target: Target, binding: Binding): boolean {
  return !target.flexible && !!getPinnedEnd(target, binding);
}

/**
 * Whether `binding` holds its end inside `target` rather than at a point on its outline: pinned
 * inside, or bound to the target as a whole, heading for a point inside it. Targets that pick where
 * arrows meet them hold none inside.
 */
export function isArrowEndInside(target: Target, binding: Binding): boolean {
  if (binding.inside) return true;
  return !target.flexible && !getPinnedEnd(target, binding);
}

/** The point inside `target` that an end bound by `binding` is pinned at or heads for. */
export function getArrowBindingPoint(target: Target, binding: Binding): Point {
  return getAnchorPoint(target, binding);
}

/**
 * Where the stretch from `from` to `to` crosses `target`'s outline, found by halving: `from`
 * inside the outline and `to` outside it. `to` when `from` isn't inside.
 */
export function getOutlineCrossing(target: Target, from: Point, to: Point): Point {
  if (!isWithinOutline(target, from.x, from.y)) return { x: to.x, y: to.y };
  let inside = 0;
  let outside = 1;
  for (let step = 0; step < 24; step++) {
    const middle = (inside + outside) / 2;
    const point = { x: from.x + (to.x - from.x) * middle, y: from.y + (to.y - from.y) * middle };
    if (isWithinOutline(target, point.x, point.y)) inside = middle;
    else outside = middle;
  }
  return { x: from.x + (to.x - from.x) * outside, y: from.y + (to.y - from.y) * outside };
}

/**
 * `binding` to `before`, for the target it became, `after`, drawn with another outline in the same
 * box. An end pinned on the old outline at a point the new one doesn't pass through moves onto the
 * new outline, where the line from the target's middle out through that point crosses it. Ends
 * that still meet the outline, or that aren't pinned on it, stay as they are.
 */
export function rebindToSwappedTarget<B extends Binding>(binding: B, before: Target, after: Target): B {
  if (binding.inside || after.flexible) return binding;
  if (!getPinnedEnd(before, binding) || getPinnedEnd(after, binding)) return binding;
  const center = getAttachCenter(after);
  const at = getAnchorPoint(after, binding);
  const dx = at.x - center.x;
  const dy = at.y - center.y;
  const length = Math.hypot(dx, dy);
  if (length < 1e-6) return binding;
  // From well outside the box, so the line meets the outline's outer edge first
  const bounds = after.box;
  const reach = (Math.abs(bounds.width) + Math.abs(bounds.height)) / length + 1;
  const edge = clipToEdge(after, center.x + dx * reach, center.y + dy * reach, center.x, center.y);
  const onOutline = getClosestEdgePoint(after, edge.x, edge.y);
  return { ...binding, ...createBinding(after, onOutline.x, onOutline.y) };
}

/** A side of a target's box, as it stands before it's turned. */
export type ArrowSide = "left" | "right" | "top" | "bottom";

/**
 * Binds an end to the middle of `side` of `target`, fixed there as the target and the other end
 * move: the point on the outline nearest the middle of that side of its box.
 */
export function createSideBinding(target: Target, side: ArrowSide): { anchor: Anchor } {
  const bounds = target.box;
  const center = centerOf(bounds);
  const local = {
    left: { x: bounds.x, y: center.y },
    right: { x: bounds.x + bounds.width, y: center.y },
    top: { x: center.x, y: bounds.y },
    bottom: { x: center.x, y: bounds.y + bounds.height },
  }[side];
  const turned = turn(target, local);
  return createBinding(target, turned.x, turned.y);
}

/**
 * The side of its target's box an end bound to it meets, as the target stands before it's turned:
 * where its end is drawn, `at`, relative to the box. "inside" for one held inside the target.
 */
export function getArrowEndSide(target: Target, binding: Binding, at: Point): ArrowSide | "inside" {
  if (binding.inside) return "inside";
  const bounds = target.box;
  const center = centerOf(bounds);
  const local = unturn(target, at);
  const dx = (local.x - center.x) / Math.max(bounds.width / 2, 1);
  const dy = (local.y - center.y) / Math.max(bounds.height / 2, 1);
  if (Math.abs(dx) >= Math.abs(dy)) return dx < 0 ? "left" : "right";
  return dy < 0 ? "top" : "bottom";
}

/** How near a target's middle, as a share of its shorter side, an end dropped inside snaps to it. */
const AUTO_CENTER_SNAP = 0.15;

/**
 * Binds an arrow end to `target` as a whole rather than to a point on its outline. It heads for
 * (x, y), where it was dropped inside, or the middle when dropped near it or given no point, and
 * stops where the line from the arrow's other end meets the outline: for an elbow on the side
 * facing it. So it moves round the target as either end moves. Stored as an anchor inside the
 * target, not `inside`.
 */
export function createAutoBinding(target: Target, x?: number, y?: number): { anchor: Anchor } {
  const center = { anchor: { nx: 0.5, ny: 0.5 } };
  if (x === undefined || y === undefined || target.flexible) return center;
  const bounds = target.box;
  const middle = centerOf(bounds);
  const local = unturn(target, { x, y });
  const snap = AUTO_CENTER_SNAP * Math.min(Math.abs(bounds.width), Math.abs(bounds.height));
  if (Math.hypot(local.x - middle.x, local.y - middle.y) <= snap) return center;
  const nx = bounds.width > 0 ? (local.x - bounds.x) / bounds.width : 0.5;
  const ny = bounds.height > 0 ? (local.y - bounds.y) / bounds.height : 0.5;
  // Short of the outline, so it isn't read as attached there
  return { anchor: { nx: Math.min(0.98, Math.max(0.02, nx)), ny: Math.min(0.98, Math.max(0.02, ny)) } };
}

/**
 * Binds an arrow end that was dropped at (x, y) on `target`. A press on or near the outline
 * attaches right where it was made, and stays there. One deeper inside binds to the target as a
 * whole (`createAutoBinding`) heading for that point, so the end finds its place on the outline as
 * targets move.
 */
export function createArrowBinding(target: Target, x: number, y: number): { anchor: Anchor } {
  return isDeepInside(target, x, y) ? createAutoBinding(target, x, y) : createBinding(target, x, y);
}

/**
 * Whether (x, y) is within `target`'s outline and further from it than a press on it reaches, so an
 * end dropped there binds to the whole target rather than at a point on the outline. In a corner of
 * the box that a diamond or an ellipse doesn't reach, a press is on the outline nearest it. Geometry
 * alone: `isWellInside` also asks whether the target holds an end inside.
 */
export function isDeepInside(target: Target, x: number, y: number): boolean {
  if (!isWithinOutline(target, x, y)) return false;
  const edge = getClosestEdgePoint(target, x, y);
  return Math.hypot(edge.x - x, edge.y - y) > OUTLINE_PICK_DISTANCE;
}

/**
 * The point halfway along an arrow's path, by length along it as drawn, given the points
 * `resolveArrowPoints` routes it through.
 */
export function getArrowMidpoint(points: readonly number[], routing: Routing = "straight"): Point {
  return getArrowPointAt(points, routing, 0.5);
}

/** The arrow's path as a polyline: a curved route traced, the rest as they are. */
export function arrowPolyline(points: readonly number[], routing: Routing = "straight"): readonly number[] {
  return routing === "curved" && points.length >= 8 ? traceChain(points, 24) : points;
}

/**
 * The point `position` of the way along the arrow's path (0 at its start, 1 at its end), by
 * length along the path as drawn. The middle is `getArrowMidpoint`'s.
 */
export function getArrowPointAt(points: readonly number[], routing: Routing = "straight", position = 0.5): Point {
  if (points.length < 4) return { x: points[0] ?? 0, y: points[1] ?? 0 };
  const line = arrowPolyline(points, routing);
  let total = 0;
  for (let index = 2; index + 1 < line.length; index += 2) {
    total += Math.hypot(line[index]! - line[index - 2]!, line[index + 1]! - line[index - 1]!);
  }
  let remaining = total * Math.min(1, Math.max(0, position));
  for (let index = 2; index + 1 < line.length; index += 2) {
    const x0 = line[index - 2]!;
    const y0 = line[index - 1]!;
    const length = Math.hypot(line[index]! - x0, line[index + 1]! - y0);
    if (remaining <= length && length > 0) {
      const t = remaining / length;
      return { x: x0 + (line[index]! - x0) * t, y: y0 + (line[index + 1]! - y0) * t };
    }
    remaining -= length;
  }
  return { x: line[line.length - 2]!, y: line[line.length - 1]! };
}

/** The segments of a route drawn through `points`, each from (x0, y0) by (dx, dy). */
function routeSegments(
  points: readonly number[]
): { x0: number; y0: number; dx: number; dy: number; length: number }[] {
  const segments = [];
  for (let index = 2; index + 1 < points.length; index += 2) {
    const x0 = points[index - 2]!;
    const y0 = points[index - 1]!;
    const dx = points[index]! - x0;
    const dy = points[index + 1]! - y0;
    segments.push({ x0, y0, dx, dy, length: Math.hypot(dx, dy) });
  }
  return segments;
}

/** The segment of an elbow route an unplaced label sits in the middle of: the longest, the one nearer the route's middle of two as long. */
function longestSegment(segments: readonly { length: number }[]): number {
  let best = 0;
  const middle = (segments.length - 1) / 2;
  segments.forEach((segment, index) => {
    const longest = segments[best]!.length;
    if (segment.length > longest + 0.5) best = index;
    else if (Math.abs(segment.length - longest) <= 0.5 && Math.abs(index - middle) < Math.abs(best - middle))
      best = index;
  });
  return best;
}

/** Where an arrow's label sits along it. */
export interface LabelPlacement {
  routing?: Routing;
  /**
   * Where along the arrow its label sits, from 0 at the start to 1 at the end, measured along the
   * path as drawn. Unset is the middle.
   */
  labelPosition?: number;
  /**
   * Elbow arrows only: the segment of the route as drawn its label sits on, the segment at `index`
   * of a route `of` segments long, `labelPosition` then measured along that segment alone (unset
   * is its middle). Unset puts the label in the middle of the longest segment, and so does a route
   * no longer `of` segments long.
   */
  labelSegment?: { index: number; of: number };
}

/**
 * Where `arrow`'s label is centered, on its route drawn through `points`. An elbow's label sits on
 * one of its straight segments (`labelSegment`), by default the longest, so it stays off its
 * corners as the route changes. Others, and elbows given a `labelPosition` but no
 * `labelSegment`, sit at `labelPosition` along the whole path.
 */
export function getArrowLabelPoint(arrow: LabelPlacement, points: readonly number[]): Point {
  if (arrow.routing !== "elbow" || points.length < 4)
    return getArrowPointAt(points, arrow.routing, arrow.labelPosition ?? 0.5);
  const segments = routeSegments(points);
  const placed = arrow.labelSegment;
  if (!placed && arrow.labelPosition !== undefined) return getArrowPointAt(points, "elbow", arrow.labelPosition);
  const fits =
    placed &&
    placed.of === segments.length &&
    Number.isInteger(placed.index) &&
    placed.index >= 0 &&
    placed.index < segments.length;
  const index = fits ? placed.index : longestSegment(segments);
  const t = placed && index === placed.index ? (arrow.labelPosition ?? 0.5) : 0.5;
  const segment = segments[index]!;
  return { x: segment.x0 + segment.dx * t, y: segment.y0 + segment.dy * t };
}

/**
 * Where an elbow's label slid toward `point` sits: on the segment of its route (through `points`)
 * nearest it, as far along it as `point` is, kept `endMargin` off the route's ends. Within `snap` of
 * a segment's middle it snaps there, and there on the segment a label sits on by default, it says
 * nothing (`undefined` both), so it keeps to the longest segment as the route changes. Both are
 * shares of the route's whole length, 0 unless set.
 */
export function slideElbowLabel(
  points: readonly number[],
  point: Point,
  { endMargin = 0, snap = 0 }: { endMargin?: number; snap?: number } = {}
): { labelSegment?: { index: number; of: number }; labelPosition?: number } {
  const segments = routeSegments(points);
  if (!segments.length) return {};
  let best = 0;
  let bestT = 0.5;
  let bestDistance = Infinity;
  segments.forEach((segment, index) => {
    const squared = segment.length ** 2;
    const t =
      squared === 0
        ? 0.5
        : Math.min(
            1,
            Math.max(0, ((point.x - segment.x0) * segment.dx + (point.y - segment.y0) * segment.dy) / squared)
          );
    const distance = Math.hypot(segment.x0 + segment.dx * t - point.x, segment.y0 + segment.dy * t - point.y);
    if (distance < bestDistance) {
      bestDistance = distance;
      best = index;
      bestT = t;
    }
  });
  const segment = segments[best]!;
  const total = segments.reduce((sum, each) => sum + each.length, 0);
  // Off the arrow's ends by the margin, measured along the route
  const margin = segment.length > 0 ? (endMargin * total) / segment.length : 0;
  let t = bestT;
  if (best === 0) t = Math.max(Math.min(margin, 0.5), t);
  if (best === segments.length - 1) t = Math.min(1 - Math.min(margin, 0.5), t);
  const middle = Math.abs(t - 0.5) * segment.length < snap * total;
  if (middle && best === longestSegment(segments)) return {};
  return { labelSegment: { index: best, of: segments.length }, ...(middle ? {} : { labelPosition: t }) };
}

/** How far along the arrow's path (0 to 1) its nearest point to `point` is. */
export function nearestArrowPosition(points: readonly number[], point: Point, routing: Routing = "straight"): number {
  const line = arrowPolyline(points, routing);
  let total = 0;
  let best = Infinity;
  let bestAt = 0;
  for (let index = 2; index + 1 < line.length; index += 2) {
    const x0 = line[index - 2]!;
    const y0 = line[index - 1]!;
    const dx = line[index]! - x0;
    const dy = line[index + 1]! - y0;
    const lengthSquared = dx * dx + dy * dy;
    const t =
      lengthSquared === 0 ? 0 : Math.min(1, Math.max(0, ((point.x - x0) * dx + (point.y - y0) * dy) / lengthSquared));
    const distance = Math.hypot(x0 + dx * t - point.x, y0 + dy * t - point.y);
    const length = Math.sqrt(lengthSquared);
    if (distance < best) {
      best = distance;
      bestAt = total + length * t;
    }
    total += length;
  }
  return total === 0 ? 0.5 : bestAt / total;
}

/** The point on `target`'s outline closest to (x, y). */
export function getClosestEdgePoint(target: Target, x: number, y: number): Point {
  const bounds = target.box;
  const local = unturn(target, { x, y });

  const circle = circleOf(target);
  if (circle) {
    const dx = local.x - circle.x;
    const dy = local.y - circle.y;
    const dist = Math.hypot(dx, dy) || 1;
    return turn(target, { x: circle.x + (dx / dist) * circle.radius, y: circle.y + (dy / dist) * circle.radius });
  }

  const polygon = polygonOf(target);
  if (polygon) return turn(target, closestPolygonPoint(polygon, local).point);

  // Clamp to the box
  const clampedX = Math.max(bounds.x, Math.min(bounds.x + bounds.width, local.x));
  const clampedY = Math.max(bounds.y, Math.min(bounds.y + bounds.height, local.y));

  // The nearest side
  const distToLeft = Math.abs(local.x - bounds.x);
  const distToRight = Math.abs(local.x - (bounds.x + bounds.width));
  const distToTop = Math.abs(local.y - bounds.y);
  const distToBottom = Math.abs(local.y - (bounds.y + bounds.height));

  if (Math.min(distToLeft, distToRight) < Math.min(distToTop, distToBottom)) {
    return turn(target, { x: distToLeft < distToRight ? bounds.x : bounds.x + bounds.width, y: clampedY });
  }
  return turn(target, { x: clampedX, y: distToTop < distToBottom ? bounds.y : bounds.y + bounds.height });
}

/**
 * Where an arrow most likely attaches to `target`: where the lines from its middle to the middle of
 * each side of its box (top, right, bottom, left) leave its outline.
 */
export function getEdgeAnchors(target: Target): Point[] {
  const bounds = target.box;
  const center = centerOf(bounds);

  const circle = circleOf(target);
  if (circle) {
    const r = circle.radius;
    return [
      { x: circle.x, y: circle.y - r },
      { x: circle.x + r, y: circle.y },
      { x: circle.x, y: circle.y + r },
      { x: circle.x - r, y: circle.y },
    ].map(point => turn(target, point));
  }

  const sides = [
    { x: center.x, y: bounds.y },
    { x: bounds.x + bounds.width, y: center.y },
    { x: center.x, y: bounds.y + bounds.height },
    { x: bounds.x, y: center.y },
  ];
  const polygon = polygonOf(target);
  if (polygon) {
    return sides.map(side => {
      const t = firstPolygonCrossing(polygon, center, side) ?? 1;
      return turn(target, { x: center.x + (side.x - center.x) * t, y: center.y + (side.y - center.y) * t });
    });
  }
  return sides.map(point => turn(target, point));
}
