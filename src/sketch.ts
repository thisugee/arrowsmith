import { DEFAULT_STROKE_WIDTH, type Routing } from "./arrows";

/** Largest sideways bow of a sketched segment, in the route's units. */
const MAX_BOW = 6;
/** Bow as a share of the segment's length, before the per-arrow wobble. */
const BOW_RATIO = 0.03;
/** Angle between the shaft and each arrowhead wing, in radians. */
const HEAD_ANGLE = 0.55;
/** How far back along the shaft a head is aimed from, as a share of its length. */
const HEAD_AIM_SHARE = 0.5;

/**
 * An arrow drawn as if by hand: the shaft bows slightly and the head is an even open chevron.
 * The wobble is seeded, so an arrow keeps its look from one render to the next.
 */
export interface SketchedArrow {
  /** Start point, then one (control 1, control 2, end) triple per cubic bezier segment. */
  shaft: number[];
  /**
   * The head at the arrow's end, as three points: one wing's tip, the arrow's tip, the other
   * wing's tip. Left out when the end has none.
   */
  head?: number[];
  /** The same at the arrow's start. */
  startHead?: number[];
}

/** Deterministic values in [0, 1) from a string. */
export function createRandom(seed: string): () => number {
  let state = 2166136261;
  for (let index = 0; index < seed.length; index++) {
    state = Math.imul(state ^ seed.charCodeAt(index), 16777619);
  }
  return () => {
    state = Math.imul(state ^ (state >>> 15), 2246822507);
    state = Math.imul(state ^ (state >>> 13), 3266489909);
    state ^= state >>> 16;
    return (state >>> 0) / 4294967296;
  };
}

/**
 * A straight segment as a cubic bezier whose controls lean slightly to one side, or not at all
 * when `maxBow` is 0. An end marked `straight` keeps its control on the line, so the segment
 * leaves or arrives along it: an arrowhead there points the way the line goes, at what it's aimed at.
 */
function sketchSegment(
  from: { x: number; y: number },
  to: { x: number; y: number },
  random: () => number,
  maxBow: number,
  straight: { from: boolean; to: boolean } = { from: false, to: false }
): number[] {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const length = Math.hypot(dx, dy);
  const bow = Math.min(maxBow, length * BOW_RATIO) * (random() < 0.5 ? -1 : 1);
  // Unequal pulls on the two controls keep the bow from looking like a perfect arc
  // Random values are still drawn for a straight end, so the rest of the arrow keeps its wobble
  const bow1 = straight.from ? (random(), 0) : bow * (0.6 + random() * 0.6);
  const bow2 = straight.to ? (random(), 0) : bow * (0.6 + random() * 0.6);
  const normalX = length ? -dy / length : 0;
  const normalY = length ? dx / length : 0;
  return [
    from.x + dx / 3 + normalX * bow1,
    from.y + dy / 3 + normalY * bow1,
    from.x + (dx * 2) / 3 + normalX * bow2,
    from.y + (dy * 2) / 3 + normalY * bow2,
    to.x,
    to.y,
  ];
}

/** How `sketchArrow` draws an arrow. */
export interface SketchOptions {
  /** Seeds the wobble, so an arrow keeps its look: its id, say. Unset is `""`. */
  seed?: string;
  /** The arrow's stroke, which its heads are sized by (`arrowheadLength`). Unset is `DEFAULT_STROKE_WIDTH`. */
  strokeWidth?: number;
  /** Drawn as if by hand. `false` draws it exactly, with the same heads. Unset is `true`. */
  sketchy?: boolean;
  /**
   * Which ends have a head: the end only, unless set. `startAim` and `endAim` say how far back
   * along the shaft each head is aimed from, in head lengths (0.5 unless set): farther for a head
   * that reaches farther back (a crow's foot), so on a curve it lies along the line rather than off it.
   */
  heads?: { start?: boolean; end?: boolean; startAim?: number; endAim?: number };
}

/**
 * Sketches an arrow from its resolved points (`resolveArrowPoints`): a polyline when straight or
 * elbowed, and a bezier chain (start, then control 1, control 2, point for each stretch) when
 * curved. Heads are even, so arrows side by side match. A route of no length has no heads.
 */
export function sketchArrow(
  points: readonly number[],
  routing: Routing = "straight",
  { seed = "", strokeWidth = DEFAULT_STROKE_WIDTH, sketchy = true, heads: wanted = {} }: SketchOptions = {}
): SketchedArrow {
  const heads = {
    start: wanted.start ?? false,
    end: wanted.end ?? true,
    startAim: wanted.startAim,
    endAim: wanted.endAim,
  };
  const headLength = arrowheadLength(strokeWidth);
  // Halfway values make every wobble its average
  const random = sketchy ? createRandom(seed) : () => 0.5;
  const maxBow = sketchy ? MAX_BOW : 0;
  const startX = points[0] ?? 0;
  const startY = points[1] ?? 0;
  const shaft = [startX, startY];

  if (routing === "curved" && points.length >= 8) {
    // Already a bezier chain, one curve per stretch between its bends
    shaft.push(...points.slice(2, 2 + Math.floor((points.length - 2) / 6) * 6));
  } else {
    for (let index = 2; index + 1 < points.length; index += 2) {
      const from = { x: points[index - 2] ?? 0, y: points[index - 1] ?? 0 };
      const to = { x: points[index] ?? 0, y: points[index + 1] ?? 0 };
      // Elbow routes repeat a corner when the ends line up; skip the empty segment
      if (from.x === to.x && from.y === to.y) continue;
      // Where a head sits, the shaft meets it on the line rather than bowed off to one side
      const straight = { from: heads.start && index === 2, to: heads.end && index + 2 >= points.length };
      shaft.push(...sketchSegment(from, to, random, maxBow, straight));
    }
  }

  // A route of no length points nowhere, so it has no heads to aim
  const reaches = shaft.some((value, index) => value !== shaft[index % 2]);
  if (!reaches) return { shaft };
  const head = sketchArrowhead(shaft, headLength, heads.endAim);
  return {
    shaft,
    ...(heads.end ? { head } : {}),
    // The shaft run backward is the same chain of curves, ending where the arrow starts
    ...(heads.start ? { startHead: sketchArrowhead(reversePoints(shaft), headLength, heads.startAim) } : {}),
  };
}

/** How far a sketchy arrow's second pass strays from its first, at most, in the route's units. */
const SECOND_PASS_DRIFT = 3;
/**
 * How far it strays at most on one stretch, as a share of the stretch's length: a short stretch,
 * such as the straight one a curve ends in under its head, stays with the first pass, where
 * straying would bend it sharply and show as a curl.
 */
const SECOND_PASS_STRETCH_DRIFT = 0.04;

/**
 * A sketchy arrow's second pass over its shaft (`SketchedArrow.shaft`), as a pen goes back over a
 * line. Each stretch of the chain has both its controls moved
 * the same way, so the second line parts from the first along it rather than wobbling, and meets it
 * again at the head. The start strays a little and inner points less than the controls. Seeded by
 * `seed`, so it keeps its look. Shorter arrows stray less, so their passes stay together. The
 * control beside its end stays where it is, so it reaches the end along the first pass.
 */
export function sketchArrowAgain(shaft: readonly number[], seed = ""): number[] {
  // A shaft with no stretch to go over is drawn once
  if (shaft.length < 8) return [...shaft];
  const random = createRandom(`${seed}:again`);
  const length = Math.hypot((shaft.at(-2) ?? 0) - (shaft[0] ?? 0), (shaft.at(-1) ?? 0) - (shaft[1] ?? 0));
  const drift = Math.min(SECOND_PASS_DRIFT, length * 0.04);
  const nudge = (reach: number) => {
    const angle = random() * Math.PI * 2;
    const distance = reach * (0.6 + random() * 0.4);
    return { x: Math.cos(angle) * distance, y: Math.sin(angle) * distance };
  };
  const again = [...shaft];
  // How long the stretch whose controls start at `index` is, from its start to its end
  const stretch = (index: number) =>
    Math.hypot(shaft[index + 4]! - shaft[index - 2]!, shaft[index + 5]! - shaft[index - 1]!);
  const start = nudge(Math.min(drift, stretch(2) * SECOND_PASS_STRETCH_DRIFT) * 0.3);
  again[0] = again[0]! + start.x;
  again[1] = again[1]! + start.y;
  // A chain: (control 1, control 2, point) after the start, each stretch's controls moved together
  for (let index = 2; index + 5 < again.length; index += 6) {
    const move = nudge(Math.min(drift, stretch(index) * SECOND_PASS_STRETCH_DRIFT));
    // The control beside the end stays, so the pass arrives along the first one, under its head:
    // moved, it would reach the tip at an angle and show as a curl beside the head
    for (const at of [index, index + 2]) {
      if (at + 4 === again.length) continue;
      again[at] = again[at]! + move.x;
      again[at + 1] = again[at + 1]! + move.y;
    }
    // A point between stretches strays a little, the end not at all
    if (index + 6 < again.length) {
      // As little as the shorter of the stretches either side of it allows
      const room = Math.min(stretch(index), stretch(index + 6)) * SECOND_PASS_STRETCH_DRIFT;
      const point = nudge(Math.min(drift, room) * 0.5);
      again[index + 4] = again[index + 4]! + point.x;
      again[index + 5] = again[index + 5]! + point.y;
    }
  }
  return again;
}

/** Flat [x, y, x, y, ...] points in the opposite order. */
function reversePoints(points: number[]): number[] {
  const reversed: number[] = [];
  for (let index = points.length - 2; index >= 0; index -= 2) reversed.push(points[index]!, points[index + 1]!);
  return reversed;
}

/** The point at `t` (0 to 1) on a cubic bezier given as [start, control 1, control 2, end]. */
function pointOnCubic(segment: number[], t: number): { x: number; y: number } {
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
 * Where the shaft is `length` back from its tip. Aiming the head from a little way back, rather
 * than along the exact end tangent, follows the line as it looks when the curve hooks at the tip.
 * It's found exactly, not at the first step past that length: on a long curve one step can be
 * several heads long, and a head aimed from that far back leans off the line it ends.
 */
function getHeadBase(shaft: number[], length: number): { x: number; y: number } {
  const segment = shaft.slice(-8);
  const endX = shaft[shaft.length - 2] ?? 0;
  const endY = shaft[shaft.length - 1] ?? 0;
  if (segment.length < 8) return { x: shaft[0] ?? 0, y: shaft[1] ?? 0 };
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

/**
 * An even head: both wings the same length at the same angle. The shaft carries the hand-drawn
 * wobble, so every arrow's head matches the others beside it rather than each leaning its own way.
 */
function sketchArrowhead(shaft: number[], length: number, aim = HEAD_AIM_SHARE): number[] {
  const endX = shaft[shaft.length - 2] ?? 0;
  const endY = shaft[shaft.length - 1] ?? 0;
  // Aimed from halfway along it: the line's direction at the tip leans it one way where the line
  // bends, the chord from a whole head back the other
  const base = getHeadBase(shaft, length * aim);
  const direction = Math.atan2(endY - base.y, endX - base.x);

  const wing = (side: 1 | -1) => {
    const angle = direction + Math.PI + side * HEAD_ANGLE;
    return [endX + Math.cos(angle) * length, endY + Math.sin(angle) * length];
  };

  return [...wing(1), endX, endY, ...wing(-1)];
}
