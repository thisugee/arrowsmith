import type { Point } from "./arrows";

// Circular arcs, as a curved arrow with one bend runs along (`routeCurved` in `arrows.ts`)

/** A circle, and which way round it a path runs: 1 with the angle growing, -1 against it. */
export interface Arc {
  center: Point;
  radius: number;
  turn: 1 | -1;
}

/** Past this radius an arc is as good as straight, and is drawn as a line. */
const MAX_RADIUS = 1e6;

/**
 * The circle through `a`, `b` and `c`, run from `a` through `b` to `c`, or null when they're (nearly)
 * on one line.
 */
export function arcThrough(a: Point, b: Point, c: Point): Arc | null {
  const d = 2 * (a.x * (b.y - c.y) + b.x * (c.y - a.y) + c.x * (a.y - b.y));
  if (Math.abs(d) < 1e-9) return null;
  const a2 = a.x * a.x + a.y * a.y;
  const b2 = b.x * b.x + b.y * b.y;
  const c2 = c.x * c.x + c.y * c.y;
  const center = {
    x: (a2 * (b.y - c.y) + b2 * (c.y - a.y) + c2 * (a.y - b.y)) / d,
    y: (a2 * (c.x - b.x) + b2 * (a.x - c.x) + c2 * (b.x - a.x)) / d,
  };
  const radius = Math.hypot(a.x - center.x, a.y - center.y);
  if (!Number.isFinite(radius) || radius > MAX_RADIUS) return null;
  // Counterclockwise on a y-down screen is clockwise to the eye: the sign of the turn
  // from a through b to c says which way the angle grows along the path
  const cross = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
  return { center, radius, turn: cross > 0 ? 1 : -1 };
}

/** The angle of `point` about the arc's center. */
export function arcAngle(arc: Arc, point: Point): number {
  return Math.atan2(point.y - arc.center.y, point.x - arc.center.x);
}

/** The point at `angle` on the arc's circle. */
export function arcPoint(arc: Arc, angle: number): Point {
  return { x: arc.center.x + Math.cos(angle) * arc.radius, y: arc.center.y + Math.sin(angle) * arc.radius };
}

/** How far the angle turns going from `from` to `to` in `direction` (1 or -1): signed, never a full turn. */
export function arcSweep(from: number, to: number, direction: 1 | -1): number {
  const full = Math.PI * 2;
  const along = ((((to - from) * direction) % full) + full) % full;
  return along * direction;
}

/**
 * The arc from angle `from`, turning by `sweep`, as bezier stretches (control 1, control 2,
 * point) to follow its start: a quarter turn at most each, so they hug the circle.
 */
export function arcBeziers(arc: Arc, from: number, sweep: number): number[] {
  const count = Math.max(1, Math.ceil(Math.abs(sweep) / (Math.PI / 2) - 1e-9));
  const step = sweep / count;
  const reach = (4 / 3) * Math.tan(step / 4) * arc.radius;
  const out: number[] = [];
  for (let index = 0; index < count; index += 1) {
    const a0 = from + step * index;
    const a1 = a0 + step;
    const p0 = arcPoint(arc, a0);
    const p1 = arcPoint(arc, a1);
    out.push(
      p0.x - Math.sin(a0) * reach,
      p0.y + Math.cos(a0) * reach,
      p1.x + Math.sin(a1) * reach,
      p1.y - Math.cos(a1) * reach,
      p1.x,
      p1.y
    );
  }
  return out;
}
