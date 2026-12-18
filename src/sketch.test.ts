import { describe, expect, it } from "vitest";
import { arrowheadLength, createRandom, sketchArrow, sketchArrowAgain } from "./sketch";

describe("sketchArrow", () => {
  it("draws the same arrow for the same seed, and an exact one when not sketchy", () => {
    expect(sketchArrow([0, 0, 200, 0], "straight", { seed: "a" })).toEqual(
      sketchArrow([0, 0, 200, 0], "straight", { seed: "a" })
    );
    const exact = sketchArrow([0, 0, 200, 0], "straight", { seed: "a", sketchy: false });
    // A straight segment as a cubic with its controls on the line, a third and two thirds along
    expect(exact.shaft).toEqual([0, 0, 200 / 3, 0, 400 / 3, 0, 200, 0]);
    expect(exact.head![2]).toBe(200);
    expect(exact.startHead).toBeUndefined();
  });

  it("puts a head at either end when asked", () => {
    const both = sketchArrow([0, 0, 200, 0], "straight", { seed: "a", sketchy: false, heads: { start: true } });
    expect(both.startHead!.slice(2, 4)).toEqual([0, 0]);
    expect(both.head!.slice(2, 4)).toEqual([200, 0]);
  });

  it("sizes heads by stroke width", () => {
    expect(arrowheadLength(6)).toBeGreaterThan(arrowheadLength(2));
  });

  it("gives the same values from the same seed", () => {
    const a = createRandom("seed");
    const b = createRandom("seed");
    expect([a(), a(), a()]).toEqual([b(), b(), b()]);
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
    const near = sketchArrow(hook, "curved", { seed: "a", sketchy: false }).head!;
    const far = sketchArrow(hook, "curved", { seed: "a", sketchy: false, heads: { endAim: 1.6 } }).head!;
    // Both point down into the tip; the long head leans toward where the line comes from, the left
    expect(headAngle(near)).toBeGreaterThan(0);
    expect(Math.cos(headAngle(far))).toBeGreaterThan(Math.cos(headAngle(near)));
  });
});

describe("a sketchy arrow's second pass", () => {
  it("reaches the end along the first pass, so it lies under the head", () => {
    for (const seed of ["a", "b", "c", "d"]) {
      const { shaft } = sketchArrow([0, 0, 300, 0], "straight", { seed, strokeWidth: 6 });
      const again = sketchArrowAgain(shaft, seed);
      expect(again.slice(-4)).toEqual(shaft.slice(-4));
      // It still parts from the first pass along the way
      expect(again.slice(0, 4)).not.toEqual(shaft.slice(0, 4));
    }
  });
});

describe("a curved sketchy arrow's second pass", () => {
  // A long curve, then the short straight stretch a curve ends in under its head
  const shaft = [900, 70, 600, 70, 300, 360, 70, 360, 78, 360, 87, 360, 95, 360].map((value, index) =>
    index % 2 === 0 && index > 6 ? value - 50 : value
  );

  it("keeps the short stretch under the head with the first pass", () => {
    for (const seed of ["a", "b", "c", "d", "e"]) {
      const again = sketchArrowAgain(shaft, seed);
      // Every point of the last stretch, and the one it starts from, within a unit of the first pass
      for (let index = shaft.length - 8; index < shaft.length; index++) {
        expect(Math.abs(again[index]! - shaft[index]!)).toBeLessThan(1);
      }
    }
  });

  it("still parts from the first pass along the long curve", () => {
    const parted = ["a", "b", "c", "d", "e"].some(seed => {
      const again = sketchArrowAgain(shaft, seed);
      return Math.hypot(again[2]! - shaft[2]!, again[3]! - shaft[3]!) > 1.5;
    });
    expect(parted).toBe(true);
  });

  it("draws a route of no length as its point, with no heads", () => {
    const still = sketchArrow([1, 1, 1, 1], "straight", { seed: "x" });
    expect(still.head).toBeUndefined();
    expect(sketchArrowAgain(still.shaft, "x").every(Number.isFinite)).toBe(true);
  });
});
