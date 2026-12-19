import type { Point } from "./arrows";

// Closed polygons: where a line crosses one, the nearest point on it, and what's inside it

/**
 * Where the segment from `from` to `to` first crosses the polygon, as a fraction of the way
 * along it, or null when it doesn't.
 */
export function firstPolygonCrossing(polygon: readonly Point[], from: Point, to: Point): number | null {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  let best: number | null = null;
  for (let index = 0; index < polygon.length; index += 1) {
    const a = polygon[index]!;
    const b = polygon[(index + 1) % polygon.length]!;
    const ex = b.x - a.x;
    const ey = b.y - a.y;
    const denominator = dx * ey - dy * ex;
    if (denominator === 0) continue;
    const t = ((a.x - from.x) * ey - (a.y - from.y) * ex) / denominator;
    const u = ((a.x - from.x) * dy - (a.y - from.y) * dx) / denominator;
    if (t > 1e-9 && t <= 1 && u >= 0 && u <= 1 && (best === null || t < best)) best = t;
  }
  return best;
}

/** The point on the polygon's outline closest to `point`, and the outward normal of the edge it lies on. */
export function closestPolygonPoint(
  polygon: readonly Point[],
  point: Point
): { point: Point; normal: Point; distance: number } {
  // Clockwise on screen (y down) has a positive signed area, and its outward normal is (ey, -ex)
  let area = 0;
  for (let index = 0; index < polygon.length; index += 1) {
    const a = polygon[index]!;
    const b = polygon[(index + 1) % polygon.length]!;
    area += a.x * b.y - b.x * a.y;
  }
  const outwardSign = area >= 0 ? 1 : -1;

  let best = { point: polygon[0] ?? point, normal: { x: 0, y: -1 }, distance: Infinity };
  for (let index = 0; index < polygon.length; index += 1) {
    const a = polygon[index]!;
    const b = polygon[(index + 1) % polygon.length]!;
    const ex = b.x - a.x;
    const ey = b.y - a.y;
    const lengthSquared = ex * ex + ey * ey;
    if (lengthSquared === 0) continue;
    const t = Math.max(0, Math.min(1, ((point.x - a.x) * ex + (point.y - a.y) * ey) / lengthSquared));
    const candidate = { x: a.x + ex * t, y: a.y + ey * t };
    const distance = Math.hypot(point.x - candidate.x, point.y - candidate.y);
    if (distance < best.distance) {
      const length = Math.sqrt(lengthSquared);
      best = {
        point: candidate,
        normal: { x: (outwardSign * ey) / length, y: (outwardSign * -ex) / length },
        distance,
      };
    }
  }
  return best;
}

/** Whether `point` is inside `polygon`, by the even-odd rule. */
export function insidePolygon(polygon: readonly Point[], point: Point): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i, i += 1) {
    const a = polygon[i]!;
    const b = polygon[j]!;
    if (a.y > point.y !== b.y > point.y && point.x < ((b.x - a.x) * (point.y - a.y)) / (b.y - a.y) + a.x) {
      inside = !inside;
    }
  }
  return inside;
}
