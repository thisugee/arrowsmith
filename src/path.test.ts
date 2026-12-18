import { describe, expect, it } from "vitest";
import { chainPath, polylinePath, routePath, sketchPath } from "./path";
import { sketchArrow } from "./sketch";

describe("path data", () => {
  it("joins a polyline's points with lines", () => {
    expect(polylinePath([0, 0, 10.004, 0, 10, 20])).toBe("M0 0L10 0L10 20");
  });

  it("draws a bezier chain as curves", () => {
    expect(chainPath([0, 0, 1, 2, 3, 4, 5, 6])).toBe("M0 0C1 2 3 4 5 6");
  });

  it("draws a curved route as curves and others as lines", () => {
    expect(routePath([0, 0, 1, 2, 3, 4, 5, 6], "curved")).toBe("M0 0C1 2 3 4 5 6");
    expect(routePath([0, 0, 1, 2, 3, 4, 5, 6], "elbow")).toBe("M0 0L1 2L3 4L5 6");
  });

  it("draws a sketched arrow's shaft and head", () => {
    const d = sketchPath(sketchArrow([0, 0, 100, 0], "straight", { seed: "a", sketchy: false }));
    expect(d.startsWith("M0 0C")).toBe(true);
    expect(d).toContain("L100 0L");
  });
});
