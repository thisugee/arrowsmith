import type { Routing } from "./arrows";
import type { SketchedArrow } from "./sketch";

// SVG path data for what the rest gives: routes, bezier chains and sketched arrows

/** A number as path data: two decimals at most, which is finer than a screen draws. */
function n(value: number): string {
  return String(Math.round(value * 100) / 100);
}

/** Path data for flat [x, y, ...] points joined by straight lines. */
export function polylinePath(points: readonly number[]): string {
  if (points.length < 2) return "";
  let d = `M${n(points[0]!)} ${n(points[1]!)}`;
  for (let index = 2; index + 1 < points.length; index += 2) d += `L${n(points[index]!)} ${n(points[index + 1]!)}`;
  return d;
}

/** Path data for a bezier chain: the start, then control 1, control 2 and point for each curve. */
export function chainPath(chain: readonly number[]): string {
  if (chain.length < 2) return "";
  let d = `M${n(chain[0]!)} ${n(chain[1]!)}`;
  for (let index = 2; index + 5 < chain.length; index += 6) {
    d += `C${n(chain[index]!)} ${n(chain[index + 1]!)} ${n(chain[index + 2]!)} ${n(chain[index + 3]!)} ${n(chain[index + 4]!)} ${n(chain[index + 5]!)}`;
  }
  return d;
}

/**
 * Path data for an arrow's route from `resolveArrowPoints`: a curved arrow's bezier chain, or the
 * polyline of a straight or elbow one.
 */
export function routePath(points: readonly number[], routing: Routing = "straight"): string {
  return routing === "curved" && points.length >= 8 ? chainPath(points) : polylinePath(points);
}

/** Path data for a sketched arrow (`sketchArrow`): its shaft, and each head as an open chevron. */
export function sketchPath(sketch: SketchedArrow): string {
  return [
    chainPath(sketch.shaft),
    sketch.head && polylinePath(sketch.head),
    sketch.startHead && polylinePath(sketch.startHead),
  ]
    .filter(Boolean)
    .join("");
}
