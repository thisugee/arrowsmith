import { describe, expect, it } from "vitest";
import { arrowheadLength, getArrowheads } from "./heads";

describe("getArrowheads", () => {
  it("puts a head at the end of a route, its tip on the end", () => {
    const heads = getArrowheads([0, 0, 200, 0]);
    expect(heads.end!.slice(2, 4)).toEqual([200, 0]);
    expect(heads.start).toBeUndefined();
    // Both wings back from the tip, either side of the line
    expect(heads.end![0]).toBeLessThan(200);
    expect(heads.end![1]).toBeCloseTo(-heads.end![5]!);
  });

  it("puts a head at either end when asked", () => {
    const both = getArrowheads([0, 0, 200, 0], "straight", { start: true });
    expect(both.start!.slice(2, 4)).toEqual([0, 0]);
    expect(both.end!.slice(2, 4)).toEqual([200, 0]);
    expect(getArrowheads([0, 0, 200, 0], "straight", { end: false })).toEqual({});
  });

  it("aims an elbow's head along its last stretch", () => {
    const { end } = getArrowheads([0, 0, 100, 0, 100, 100, 100, 100], "elbow");
    const [ax = 0, , tipX = 0, , bx = 0] = end!;
    expect(tipX).toBe(100);
    // Coming down into the tip: the wings sit either side of it, left and right
    expect(Math.min(ax, bx)).toBeLessThan(100);
    expect(Math.max(ax, bx)).toBeGreaterThan(100);
  });

  it("sizes heads by stroke width", () => {
    expect(arrowheadLength(6)).toBeGreaterThan(arrowheadLength(2));
    const wing = (strokeWidth: number) => {
      const [ax = 0, ay = 0, tipX = 0, tipY = 0] = getArrowheads([0, 0, 200, 0], "straight", { strokeWidth }).end!;
      return Math.hypot(ax - tipX, ay - tipY);
    };
    expect(wing(6)).toBeCloseTo(arrowheadLength(6));
  });

  it("gives a route of no length no heads", () => {
    expect(getArrowheads([1, 1, 1, 1], "straight", { start: true })).toEqual({});
    expect(getArrowheads([], "straight")).toEqual({});
  });
});

describe("heads aimed along a curve", () => {
  // A curve that hooks hard at its end: heading right, then down into the tip at (100, 100)
  const hook = [0, 0, 80, 0, 100, 20, 100, 100];

  /** The angle a head points along, from between its wings to its tip. */
  const headAngle = (head: number[]) => {
    const [ax = 0, ay = 0, tipX = 0, tipY = 0, bx = 0, by = 0] = head;
    return Math.atan2(tipY - (ay + by) / 2, tipX - (ax + bx) / 2);
  };

  it("aims a head that reaches farther back from farther back, along the chord it covers", () => {
    const near = getArrowheads(hook, "curved").end!;
    const far = getArrowheads(hook, "curved", { endAim: 1.6 }).end!;
    // Both point down into the tip; the long head leans toward where the line comes from, the left
    expect(headAngle(near)).toBeGreaterThan(0);
    expect(Math.cos(headAngle(far))).toBeGreaterThan(Math.cos(headAngle(near)));
  });
});
