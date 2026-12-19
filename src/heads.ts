import { DEFAULT_STROKE_WIDTH, type Routing } from "./arrows";

/** Angle between the shaft and each arrowhead wing, in radians. */
const HEAD_ANGLE = 0.55;
/** How far back along the shaft a head is aimed from, as a share of its length. */
const HEAD_AIM_SHARE = 0.5;

/**
 * An arrow's heads, each as three points: one wing's tip, the arrow's tip, the other wing's tip. An
 * end without a head is left out.
 */
export interface Arrowheads {
  start?: number[];
  end?: number[];
}

/** Which ends `getArrowheads` puts a head at, and how it sizes and aims them. */
export interface ArrowheadOptions {
  /** The arrow's stroke, which its heads are sized by (`arrowheadLength`). Unset is `DEFAULT_STROKE_WIDTH`. */
  strokeWidth?: number;
  /** Whether the start has a head. Unset is `false`. */
  start?: boolean;
  /** Whether the end has a head. Unset is `true`. */
  end?: boolean;
  /**
   * How far back along the route the start's head is aimed from, in head lengths: 0.5 unless set.
   * Farther for a head that reaches farther back (a crow's foot), so on a curve it lies along the
   * line rather than off it.
   */
  startAim?: number;
  /** The same for the end's head. */
  endAim?: number;
}

/**
 * The heads for a route from `resolveArrowPoints`: a polyline when straight or elbowed, a bezier
 * chain (start, then control 1, control 2, point for each stretch) when curved. Heads are even
 * open chevrons, both wings the same length at the same angle, so arrows side by side match. Each
 * is aimed along the route from a little way back from its tip, so on a curve that hooks at the tip
 * it follows the line as it looks. A route of no length has no heads.
 */
export function getArrowheads(
  points: readonly number[],
  routing: Routing = "straight",
  { strokeWidth = DEFAULT_STROKE_WIDTH, start = false, end = true, startAim, endAim }: ArrowheadOptions = {}
): Arrowheads {
  const chain = asChain(points, routing);
  const reaches = chain.some((value, index) => value !== chain[index % 2]);
  if (!reaches) return {};
  const length = arrowheadLength(strokeWidth);
  return {
    // The chain run backward is the same curves, ending where the arrow starts
    ...(start ? { start: arrowhead(reversePoints(chain), length, startAim) } : {}),
    ...(end ? { end: arrowhead(chain, length, endAim) } : {}),
  };
}

/** A route as a bezier chain: a curved route as it is, each straight stretch as a cubic along it. */
function asChain(points: readonly number[], routing: Routing): number[] {
  const chain = [points[0] ?? 0, points[1] ?? 0];
  if (routing === "curved" && points.length >= 8) {
    chain.push(...points.slice(2, 2 + Math.floor((points.length - 2) / 6) * 6));
    return chain;
  }
  for (let index = 2; index + 1 < points.length; index += 2) {
    const fromX = points[index - 2]!;
    const fromY = points[index - 1]!;
    const toX = points[index]!;
    const toY = points[index + 1]!;
    // Elbow routes repeat a corner when the ends line up; skip the empty stretch
    if (fromX === toX && fromY === toY) continue;
    const dx = toX - fromX;
    const dy = toY - fromY;
    chain.push(fromX + dx / 3, fromY + dy / 3, fromX + (dx * 2) / 3, fromY + (dy * 2) / 3, toX, toY);
  }
  return chain;
}

/** Flat [x, y, x, y, ...] points in the opposite order. */
function reversePoints(points: readonly number[]): number[] {
  const reversed: number[] = [];
  for (let index = points.length - 2; index >= 0; index -= 2) reversed.push(points[index]!, points[index + 1]!);
  return reversed;
}

/** The point at `t` (0 to 1) on a cubic bezier given as [start, control 1, control 2, end]. */
function pointOnCubic(segment: readonly number[], t: number): { x: number; y: number } {
  const [x0 = 0, y0 = 0, x1 = 0, y1 = 0, x2 = 0, y2 = 0, x3 = 0, y3 = 0] = segment;
  const u = 1 - t;
  const a = u * u * u;
  const b = 3 * u * u * t;
  const c = 3 * u * t * t;
  const d = t * t * t;
  return { x: a * x0 + b * x1 + c * x2 + d * x3, y: a * y0 + b * y1 + c * y2 + d * y3 };
}

/** Steps along the last curve, back from the tip, looking for the head's base. */
const HEAD_BASE_STEPS = 20;
/** Halvings that then close in on it, to well under a hundredth of a step. */
const HEAD_BASE_REFINEMENTS = 12;

/**
 * Where the chain is `length` back from its tip. Aiming the head from a little way back, rather
 * than along the exact end tangent, follows the line as it looks when the curve hooks at the tip.
 * It's found exactly, not at the first step past that length: on a long curve one step can be
 * several heads long, and a head aimed from that far back leans off the line it ends.
 */
function getHeadBase(chain: readonly number[], length: number): { x: number; y: number } {
  const segment = chain.slice(-8);
  const endX = chain[chain.length - 2] ?? 0;
  const endY = chain[chain.length - 1] ?? 0;
  if (segment.length < 8) return { x: chain[0] ?? 0, y: chain[1] ?? 0 };
  const reach = (t: number) => {
    const point = pointOnCubic(segment, t);
    return Math.hypot(endX - point.x, endY - point.y);
  };
  for (let step = 1; step <= HEAD_BASE_STEPS; step++) {
    let far = 1 - step / HEAD_BASE_STEPS;
    if (reach(far) < length) continue;
    // Between this step, a head length or more back, and the last, short of it
    let near = far + 1 / HEAD_BASE_STEPS;
    for (let index = 0; index < HEAD_BASE_REFINEMENTS; index++) {
      const middle = (far + near) / 2;
      if (reach(middle) >= length) far = middle;
      else near = middle;
    }
    return pointOnCubic(segment, far);
  }
  return { x: segment[0] ?? 0, y: segment[1] ?? 0 };
}

/** An arrowhead's length at a stroke width of 0, in the route's units. */
const HEAD_BASE_LENGTH = 5;
/**
 * How much longer a head is for each unit of stroke width, so a thick line's wings still stand
 * clear of its shaft where it bends, rather than one disappearing into it.
 */
const HEAD_LENGTH_PER_STROKE = 2.5;

/**
 * How long an arrowhead is: 12.5 at the default stroke width, longer for a thicker line, about
 * 25 at a width of 8.
 */
export function arrowheadLength(strokeWidth: number): number {
  return HEAD_BASE_LENGTH + strokeWidth * HEAD_LENGTH_PER_STROKE;
}

/** An even head at the chain's end: both wings the same length at the same angle. */
function arrowhead(chain: readonly number[], length: number, aim = HEAD_AIM_SHARE): number[] {
  const endX = chain[chain.length - 2] ?? 0;
  const endY = chain[chain.length - 1] ?? 0;
  // Aimed from halfway along it: the line's direction at the tip leans it one way where the line
  // bends, the chord from a whole head back the other
  const base = getHeadBase(chain, length * aim);
  const direction = Math.atan2(endY - base.y, endX - base.x);

  const wing = (side: 1 | -1) => {
    const angle = direction + Math.PI + side * HEAD_ANGLE;
    return [endX + Math.cos(angle) * length, endY + Math.sin(angle) * length];
  };

  return [...wing(1), endX, endY, ...wing(-1)];
}
