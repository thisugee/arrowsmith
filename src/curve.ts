import type { Point } from "./arrows";

/** Straight pieces each curve of a chain is traced with, unless asked for another number. */
const CURVE_SEGMENTS = 24;

/**
 * A smooth curve through `points` as a bezier chain: the start, then (control 1, control 2, point)
 * for each point after it. Each inner point's tangent runs parallel to the line between its
 * neighbours (Catmull-Rom), and each end's mirrors its neighbour's, so three points trace the
 * quadratic through the middle one halfway along.
 */
export function curveThrough(points: readonly Point[]): number[] {
  const first = points[0];
  if (!first) return [];
  const chain = [first.x, first.y];
  const count = points.length;
  if (count < 2) return chain;
  const tangents: Point[] = points.map((_, index) => {
    const previous = points[Math.max(0, index - 1)]!;
    const next = points[Math.min(count - 1, index + 1)]!;
    return { x: (next.x - previous.x) / 2, y: (next.y - previous.y) / 2 };
  });
  if (count > 2) {
    const mirror = (end: number, neighbour: number) => {
      const at = points[end]!;
      const by = points[neighbour]!;
      const sign = end === 0 ? 1 : -1;
      return {
        x: sign * 2 * (by.x - at.x) - tangents[neighbour]!.x,
        y: sign * 2 * (by.y - at.y) - tangents[neighbour]!.y,
      };
    };
    tangents[0] = mirror(0, 1);
    tangents[count - 1] = mirror(count - 1, count - 2);
  } else {
    tangents[0] = tangents[1] = { x: points[1]!.x - first.x, y: points[1]!.y - first.y };
  }
  for (let index = 0; index + 1 < count; index += 1) {
    const from = points[index]!;
    const to = points[index + 1]!;
    chain.push(
      from.x + tangents[index]!.x / 3,
      from.y + tangents[index]!.y / 3,
      to.x - tangents[index + 1]!.x / 3,
      to.y - tangents[index + 1]!.y / 3,
      to.x,
      to.y
    );
  }
  return chain;
}

/** The point at `t` (0 to 1) along the `segment`th cubic of a bezier chain from `curveThrough`. */
export function pointOnChain(chain: readonly number[], segment: number, t: number): Point {
  const at = segment * 6;
  const [x0 = 0, y0 = 0, x1 = 0, y1 = 0, x2 = 0, y2 = 0, x3 = 0, y3 = 0] = chain.slice(at, at + 8);
  const u = 1 - t;
  const a = u * u * u;
  const b = 3 * u * u * t;
  const c = 3 * u * t * t;
  const d = t * t * t;
  return { x: a * x0 + b * x1 + c * x2 + d * x3, y: a * y0 + b * y1 + c * y2 + d * y3 };
}

/** Flat [x, y, ...] points along a bezier chain, `steps` straight pieces to each of its curves. */
export function traceChain(chain: readonly number[], steps = CURVE_SEGMENTS): number[] {
  const segments = Math.floor((chain.length - 2) / 6);
  const points = chain.slice(0, 2);
  for (let segment = 0; segment < segments; segment += 1) {
    for (let step = 1; step <= steps; step += 1) {
      const point = pointOnChain(chain, segment, step / steps);
      points.push(point.x, point.y);
    }
  }
  return points;
}

/** The points a bezier chain passes through, its controls left out: every third pair after the first. */
export function chainKnots(chain: readonly number[]): number[] {
  const knots: number[] = [];
  for (let index = 0; index + 1 < chain.length; index += 6) knots.push(chain[index]!, chain[index + 1]!);
  return knots;
}
