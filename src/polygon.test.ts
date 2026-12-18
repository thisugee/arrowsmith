import { describe, expect, it } from "vitest";
import { closestPolygonPoint, firstPolygonCrossing, insidePolygon } from "./polygon";

describe("polygon helpers", () => {
  const square = [
    { x: 0, y: 0 },
    { x: 10, y: 0 },
    { x: 10, y: 10 },
    { x: 0, y: 10 },
  ];

  it("finds the first crossing along a segment", () => {
    expect(firstPolygonCrossing(square, { x: 5, y: 5 }, { x: 25, y: 5 })).toBeCloseTo(0.25);
  });

  it("finds the closest outline point and its outward normal", () => {
    const closest = closestPolygonPoint(square, { x: 12, y: 4 });
    expect(closest.point).toEqual({ x: 10, y: 4 });
    expect(closest.normal).toEqual({ x: 1, y: -0 });
  });

  it("tells points inside from points outside", () => {
    expect(insidePolygon(square, { x: 5, y: 5 })).toBe(true);
    expect(insidePolygon(square, { x: 15, y: 5 })).toBe(false);
  });
});
