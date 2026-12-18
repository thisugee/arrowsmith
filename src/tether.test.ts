import { describe, expect, it } from "vitest";
import {
  bendSource,
  bendWeight,
  pullTether,
  springRemainder,
  TETHER_BREAK_DISTANCE,
  TETHER_MAX_STRETCH,
  tetherBend,
} from "./tether";

const box = { x: 0, y: 0, width: 200, height: 100 };

describe("pullTether", () => {
  it("holds the end and gives less than the pointer moves", () => {
    const pull = pullTether({ x: 200, y: 50 }, { x: 240, y: 50 });
    expect(pull.broken).toBe(false);
    if (pull.broken) return;
    expect(pull.offset.y).toBe(0);
    expect(pull.offset.x).toBeGreaterThan(0);
    expect(pull.offset.x).toBeLessThan(40);
    expect(pull.offset.x).toBeLessThan(TETHER_MAX_STRETCH);
  });

  it("gives more the further it is pulled", () => {
    const near = pullTether({ x: 0, y: 0 }, { x: 10, y: 0 });
    const far = pullTether({ x: 0, y: 0 }, { x: 40, y: 0 });
    if (near.broken || far.broken) throw new Error("expected held");
    expect(far.offset.x).toBeGreaterThan(near.offset.x);
  });

  it("tears free past the break distance, measured on screen", () => {
    expect(pullTether({ x: 0, y: 0 }, { x: TETHER_BREAK_DISTANCE, y: 0 }).broken).toBe(true);
    // Zoomed in 2x, half the distance is the same pull on screen
    expect(pullTether({ x: 0, y: 0 }, { x: TETHER_BREAK_DISTANCE / 2, y: 0 }, { scale: 2 }).broken).toBe(true);
    expect(pullTether({ x: 0, y: 0 }, { x: TETHER_BREAK_DISTANCE / 2, y: 0 }).broken).toBe(false);
  });

  it("stretches a shallow shape less", () => {
    const pull = pullTether({ x: 0, y: 0 }, { x: 40, y: 0 }, { depth: 10 });
    if (pull.broken) throw new Error("expected held");
    expect(pull.offset.x).toBeCloseTo(3);
  });
});

describe("tetherBend", () => {
  it("draws the pulled edge at the arrow end", () => {
    const anchor = { x: 200, y: 50 };
    const bend = tetherBend(box, anchor, { x: 20, y: 0 });
    expect(bend.tip).toEqual({ x: 220, y: 50 });
    expect(bendSource(bend, bend.tip)).toEqual(anchor);
  });

  it("follows a diagonal pull", () => {
    const anchor = { x: 150, y: 100 };
    const bend = tetherBend(box, anchor, { x: 6, y: 8 });
    const source = bendSource(bend, bend.tip);
    expect(source.x).toBeCloseTo(150);
    expect(source.y).toBeCloseTo(100);
  });

  it("leaves the rest of the shape as it is", () => {
    const bend = tetherBend(box, { x: 200, y: 50 }, { x: 10, y: 0 });
    // The far side, and the corners of the pulled side, are past the bend's reach
    for (const point of [
      { x: 0, y: 50 },
      { x: 200, y: 0 },
      { x: 200, y: 100 },
    ]) {
      expect(bendSource(bend, point)).toEqual(point);
    }
  });

  it("never folds over: points in a row along the pull stay in order", () => {
    const bend = tetherBend(box, { x: 200, y: 50 }, { x: 24, y: 0 });
    let last = -Infinity;
    for (let x = 100; x <= 300; x += 1) {
      const source = bendSource(bend, { x, y: 50 }).x;
      expect(source).toBeGreaterThan(last);
      last = source;
    }
  });

  it("holds the shape and the bend in its region", () => {
    const bend = tetherBend(box, { x: 200, y: 50 }, { x: 20, y: 0 });
    const { region } = bend;
    expect(region.x).toBeLessThan(0);
    expect(region.y).toBeLessThan(0);
    expect(region.x + region.width).toBeGreaterThan(bend.tip.x + bend.reach);
    expect(region.y + region.height).toBeGreaterThan(100);
  });
});

describe("bendWeight", () => {
  it("is whole at the tip and fades to none at the reach", () => {
    expect(bendWeight(0, 10)).toBe(1);
    expect(bendWeight(5, 10)).toBeCloseTo(0.5);
    expect(bendWeight(10, 10)).toBe(0);
    expect(bendWeight(20, 10)).toBe(0);
  });
});

describe("springRemainder", () => {
  it("starts bent, swings past rest and settles", () => {
    const values = Array.from({ length: 41 }, (_, index) => springRemainder(index / 40));
    expect(values[0]).toBe(1);
    expect(values.at(-1)).toBe(0);
    expect(Math.min(...values)).toBeLessThan(0);
  });
});
