import type { Box, Point } from "./arrows";

/**
 * The elastic pull of an arrow end dragged off the shape it is bound to. The end resists: it
 * follows the pointer less and less, bending the edge of the shape it holds, until the pointer
 * is far enough away to tear it free. The pull's distances are in screen pixels: with a zoom
 * (`scale`, screen pixels to a unit), they stay the same on screen however far in or out it is.
 */

/** How far, in screen pixels, the pointer pulls before the end tears free. */
export const TETHER_BREAK_DISTANCE = 44;
/** How far, in screen pixels, a held end can stretch at most. It nears this as the pull grows. */
export const TETHER_MAX_STRETCH = 24;
/** The most a shape stretches along the pull, as a share of its depth along it. */
const MAX_STRETCH_RATIO = 0.3;

/** How `pullTether` pulls. */
export interface TetherOptions {
  /** Screen pixels to one of the route's units, as zoomed. Unset is 1. */
  scale?: number;
  /** How deep the target is along the pull (`tetherDepth`), which limits how far it stretches. Unset is no limit. */
  depth?: number;
  /** How far, in screen pixels, the pointer pulls before the end tears free. Unset is `TETHER_BREAK_DISTANCE`. */
  breakDistance?: number;
  /** How far, in screen pixels, a held end can stretch at most. Unset is `TETHER_MAX_STRETCH`. */
  maxStretch?: number;
}

export type TetherPull =
  /** Still held: the end is drawn at `point`, `offset` from where it is bound. */
  | { broken: false; point: Point; offset: Point }
  /** Torn free: the end follows the pointer. */
  | { broken: true };

/**
 * Where an end bound at `anchor` is drawn while the pointer pulls it to `pointer`: held, stretching
 * less and less, until the pointer is `breakDistance` away, when it's torn free. A small target
 * (`depth`) gives less.
 */
export function pullTether(
  anchor: Point,
  pointer: Point,
  {
    scale = 1,
    depth = Infinity,
    breakDistance = TETHER_BREAK_DISTANCE,
    maxStretch = TETHER_MAX_STRETCH,
  }: TetherOptions = {}
): TetherPull {
  const zoom = scale > 0 ? scale : 1;
  const dx = pointer.x - anchor.x;
  const dy = pointer.y - anchor.y;
  const distance = Math.hypot(dx, dy);
  if (distance * zoom >= breakDistance) return { broken: true };
  if (distance === 0) return { broken: false, point: { ...anchor }, offset: { x: 0, y: 0 } };

  // A rubber band: it gives almost one for one at first, then stiffens toward its limit
  const reach = maxStretch / zoom;
  const stretch = Math.min(reach * (1 - Math.exp(-distance / reach)), depth * MAX_STRETCH_RATIO);
  const offset = { x: (dx / distance) * stretch, y: (dy / distance) * stretch };
  return { broken: false, point: { x: anchor.x + offset.x, y: anchor.y + offset.y }, offset };
}

/** How deep `bounds` are behind `anchor`, along the direction of `offset`. */
export function tetherDepth(bounds: Box, anchor: Point, offset: Point): number {
  const length = Math.hypot(offset.x, offset.y);
  if (length === 0) return Math.max(bounds.width, bounds.height);
  const ux = offset.x / length;
  const uy = offset.y / length;
  // The box's half extent along the pull, plus how far the anchor sits past its center
  const halfExtent = (Math.abs(ux) * Math.abs(bounds.width) + Math.abs(uy) * Math.abs(bounds.height)) / 2;
  const past = (anchor.x - (bounds.x + bounds.width / 2)) * ux + (anchor.y - (bounds.y + bounds.height / 2)) * uy;
  return Math.max(halfExtent + past, 1);
}

/**
 * A shape bent where an arrow end pulls on it: the edge at the end moves by `offset` to `tip`, and
 * the bend fades out within `reach` of it, so the rest of the shape stays as it is.
 */
export interface TetherBend {
  /** Where the pulled edge is drawn: the arrow end. */
  readonly tip: Point;
  /** How far the edge at `tip` has moved from where it rests. */
  readonly offset: Point;
  /** How far from `tip` the bend reaches. Past it the shape is untouched. */
  readonly reach: number;
  /** A box holding the shape and its bend, with `margin` round it, which the bend is drawn within. */
  readonly region: Box;
}

/** The bend spreads at least this many times as far as the edge moves, so it never folds over. */
const MIN_REACH_RATIO = 3;
/** How far the bend spreads along the edge, as a share of the shape's smaller side. */
const REACH_SIZE_RATIO = 0.4;
/** Room round the shape's bounds in the bend's region, for its stroke and anything drawn outside it. */
const REGION_MARGIN = 16;

/**
 * How the shape with `bounds` is bent by a pull on `anchor` by `offset`. Only the part near the
 * anchor moves: the edge there goes with the arrow end, exactly by `offset`, so they stay joined.
 * `drawnBounds` are the bounds of the shape as drawn, turned, when it is (`bounds` unless set), and
 * `margin` the room round them in the bend's region for strokes and shadows (16 unless set).
 */
export function tetherBend(
  bounds: Box,
  anchor: Point,
  offset: Point,
  { drawnBounds = bounds, margin = REGION_MARGIN }: { drawnBounds?: Box; margin?: number } = {}
): TetherBend {
  const length = Math.hypot(offset.x, offset.y);
  const size = Math.min(Math.abs(bounds.width), Math.abs(bounds.height));
  const reach = Math.max(length * MIN_REACH_RATIO, size * REACH_SIZE_RATIO, 1);
  const tip = { x: anchor.x + offset.x, y: anchor.y + offset.y };
  const left = Math.min(drawnBounds.x, tip.x - reach) - margin;
  const top = Math.min(drawnBounds.y, tip.y - reach) - margin;
  const right = Math.max(drawnBounds.x + drawnBounds.width, tip.x + reach) + margin;
  const bottom = Math.max(drawnBounds.y + drawnBounds.height, tip.y + reach) + margin;
  return { tip, offset, reach, region: { x: left, y: top, width: right - left, height: bottom - top } };
}

/**
 * How much of the pull a point `distance` from the tip gets: all of it at the tip, easing to none
 * at `reach`. Smooth at both ends, so the bend has no crease at the tip or where it meets the rest.
 */
export function bendWeight(distance: number, reach: number): number {
  if (!(reach > 0)) return distance <= 0 ? 1 : 0;
  const r = Math.min(Math.max(distance / reach, 0), 1);
  return 1 - r * r * (3 - 2 * r);
}

/**
 * Where a point of the bent shape at `point` is drawn from in the shape at rest. Drawing is a
 * lookup from each drawn point back into the shape, as an SVG displacement map does it.
 */
export function bendSource(bend: TetherBend, point: Point, amount = 1): Point {
  const weight = bendWeight(Math.hypot(point.x - bend.tip.x, point.y - bend.tip.y), bend.reach) * amount;
  return { x: point.x - bend.offset.x * weight, y: point.y - bend.offset.y * weight };
}

/** How long a released shape takes to settle back. */
export const TETHER_SETTLE_MS = 520;

/**
 * How much of its bend a released shape still has `t` of the way through settling: all of it at
 * the start, then a damped wobble that swings past rest and back until it settles at none.
 */
export function springRemainder(t: number, damping = 0.32, cycles = 2.2): number {
  if (t >= 1) return 0;
  const omega = 2 * Math.PI * cycles;
  return Math.exp(-damping * omega * t) * Math.cos(omega * t);
}
