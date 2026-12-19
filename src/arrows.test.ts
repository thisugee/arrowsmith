import { describe, expect, it } from "vitest";
import {
  createArrowBinding,
  createAutoBinding,
  createBinding,
  createInsideBinding,
  getArrowInsideGuides,
  getArrowLabelPoint,
  getArrowMidpoint,
  getArrowPointAt,
  getClosestEdgePoint,
  getEdgeAnchors,
  getElbowSegmentHandles,
  isPinnedArrowEnd,
  isWithinOutline,
  moveElbowSegment,
  rebindToSwappedTarget,
  resolveArrowEndpoints,
  resolveArrowPoints,
  switchArrowEnd,
  type Arrow,
  type Binding,
  type Target,
} from "./arrows";
import { tetherRoute } from "./tether";

interface Bound extends Binding {
  id: string;
}

const boxes: Record<string, Target> = {
  a: { box: { x: 0, y: 0, width: 100, height: 100 } },
  b: { box: { x: 300, y: 0, width: 100, height: 100 } },
  low: { box: { x: 300, y: 300, width: 100, height: 100 } },
  round: { box: { x: 300, y: 0, width: 100, height: 100 }, outline: "circle" },
  diamond: {
    box: { x: 300, y: 0, width: 100, height: 100 },
    outline: {
      polygon: [
        { x: 0.5, y: 0 },
        { x: 1, y: 0.5 },
        { x: 0.5, y: 1 },
        { x: 0, y: 0.5 },
      ],
    },
  },
};
const targets = (binding: Bound) => boxes[binding.id];
const middle = { nx: 0.5, ny: 0.5 };

function arrow(start: string, end: string, extra: Partial<Arrow<Bound>> = {}): Arrow<Bound> {
  return {
    points: [50, 50, 350, 50],
    start: { id: start, anchor: middle },
    end: { id: end, anchor: middle },
    ...extra,
  };
}

describe("ends bound to a whole target", () => {
  it("stop short of each box, facing each other", () => {
    expect(resolveArrowPoints(arrow("a", "b"), targets)).toEqual([104, 50, 296, 50]);
  });

  it("stop short of a circle and a polygon", () => {
    expect(resolveArrowEndpoints(arrow("a", "round"), targets).end).toEqual({ x: 296, y: 50 });
    // The diamond's left point is on the line between the middles
    expect(resolveArrowEndpoints(arrow("a", "diamond"), targets).end.x).toBeCloseTo(296);
  });

  it("free ends stay where they are", () => {
    expect(resolveArrowPoints({ points: [0, 0, 10, 20] }, targets)).toEqual([0, 0, 10, 20]);
  });

  it("show where the end heads inside its target", () => {
    const guides = getArrowInsideGuides(arrow("a", "b"), targets);
    expect(guides.map(guide => [guide.endpoint, guide.inner, guide.edge])).toEqual([
      ["start", { x: 50, y: 50 }, { x: 104, y: 50 }],
      ["end", { x: 350, y: 50 }, { x: 296, y: 50 }],
    ]);
  });
});

describe("ends pinned to the outline", () => {
  it("stay at their anchor, stepped out to touch the outline's stroke", () => {
    const pinned: Arrow<Bound> = {
      points: [0, 0, 0, 0],
      start: { id: "a", ...createBinding(boxes.a!, 100, 30) },
      end: { id: "b", ...createBinding(boxes.b!, 300, 80) },
      strokeWidth: 2,
    };
    expect(resolveArrowEndpoints(pinned, targets)).toEqual({ start: { x: 101, y: 30 }, end: { x: 299, y: 80 } });
  });

  it("switch to the whole target and back", () => {
    const pinned: Arrow<Bound> = { points: [0, 0, 0, 0], start: { id: "a", anchor: { nx: 1, ny: 0.3 } } };
    const whole = switchArrowEnd(pinned, targets, "start")!;
    expect(whole.start).toEqual({ id: "a", anchor: middle });
    expect(switchArrowEnd(whole, targets, "start")!.start!.id).toBe("a");
  });
});

describe("bindings", () => {
  it("tell a point inside the outline from one in a corner of the box it doesn't reach", () => {
    expect(isWithinOutline(boxes.diamond!, 350, 50)).toBe(true);
    expect(isWithinOutline(boxes.diamond!, 305, 5)).toBe(false);
  });

  it("snap a press near the outline onto it, and one deep inside to the whole target", () => {
    expect(createArrowBinding(boxes.a!, 98, 40)).toEqual({ anchor: { nx: 1, ny: 0.4 } });
    expect(createArrowBinding(boxes.a!, 50, 52)).toEqual(createAutoBinding(boxes.a!));
    expect(createInsideBinding(boxes.a!, 20, 30)).toEqual({ anchor: { nx: 0.2, ny: 0.3 }, inside: true });
  });

  it("move onto a new outline when the target is swapped for another", () => {
    const corner: Bound = { id: "b", anchor: { nx: 0, ny: 0 } };
    const moved = rebindToSwappedTarget(corner, boxes.b!, boxes.diamond!);
    expect(moved.id).toBe("b");
    expect(moved.anchor.nx).toBeCloseTo(0.25);
    expect(moved.anchor.ny).toBeCloseTo(0.25);
  });
});

describe("turned targets", () => {
  // Turned 90° about its top-left corner: local (x, y) goes to (-y, x) about it
  const turned: Target = { box: { x: 200, y: 0, width: 100, height: 40 }, rotation: 90, pivot: { x: 200, y: 0 } };

  it("meet arrows where they're drawn", () => {
    const end = resolveArrowEndpoints({ points: [180, 200, 0, 0], end: { anchor: middle } }, () => turned).end;
    expect(end.x).toBeCloseTo(180);
    expect(end.y).toBeCloseTo(104);
  });

  it("have their outline turned with them", () => {
    const edge = getClosestEdgePoint(turned, 150, 50);
    expect(edge.x).toBeCloseTo(160);
    expect(edge.y).toBeCloseTo(50);
    const anchors = getEdgeAnchors(turned);
    expect(anchors[0]!.x).toBeCloseTo(200);
    expect(anchors[0]!.y).toBeCloseTo(50);
  });

  it("bind a press near their outline at the point on it", () => {
    // Turned 30° about its middle, (50, 30): the middle of its right side is 50 out along 30°
    const leaning: Target = { box: { x: 0, y: 0, width: 100, height: 60 }, rotation: 30 };
    const along = { x: Math.cos(Math.PI / 6), y: Math.sin(Math.PI / 6) };
    // Pressed five inside that side
    const binding = createBinding(leaning, 50 + along.x * 45, 30 + along.y * 45);
    expect(binding.anchor.nx).toBeCloseTo(1);
    expect(binding.anchor.ny).toBeCloseTo(0.5);
    expect(isPinnedArrowEnd(leaning, binding)).toBe(true);
  });
});

describe("targets changed in place", () => {
  it("are met where they are now", () => {
    const moving: Target = { box: { x: 0, y: 0, width: 100, height: 100 }, outline: boxes.diamond!.outline };
    expect(isWithinOutline(moving, 50, 50)).toBe(true);
    moving.box.x = 500;
    expect(isWithinOutline(moving, 50, 50)).toBe(false);
    expect(isWithinOutline(moving, 550, 50)).toBe(true);
  });
});

describe("slivers of targets", () => {
  it("let an end bound to the whole of one slide round it", () => {
    const thin: Target = { box: { x: 0, y: 0, width: 2, height: 100 } };
    expect(isPinnedArrowEnd(thin, { anchor: middle })).toBe(false);
  });
});

describe("points along a route", () => {
  it("go by length along a curve, halfway included", () => {
    const curve = [0, 0, 0, 0, 90, 0, 100, 0];
    expect(getArrowPointAt(curve, "curved", 0.5).x).toBeCloseTo(getArrowPointAt(curve, "curved", 0.5001).x, 0);
    expect(getArrowMidpoint(curve, "curved")).toEqual(getArrowPointAt(curve, "curved", 0.5));
  });

  it("are the point itself on a route of one point", () => {
    expect(getArrowMidpoint([7, 9])).toEqual({ x: 7, y: 9 });
  });
});

describe("elbows", () => {
  it("have no corners while their ends are at one point", () => {
    expect(resolveArrowPoints({ points: [10, 10, 10, 10], routing: "elbow" }, () => undefined)).toEqual([10, 10]);
  });

  it("run straight until both ends are attached, as while an end is dragged to a target", () => {
    const free = { points: [0, 0, 120, 80], routing: "elbow" as const };
    expect(resolveArrowPoints(free, () => undefined)).toEqual([0, 0, 120, 80]);
    expect(getElbowSegmentHandles(free, () => undefined)).toEqual([]);
    // One end attached, the other free where it's being dragged
    const dragged = { ...arrow("a", "low", { routing: "elbow" }), end: undefined, points: [0, 0, 120, 380] };
    const route = resolveArrowPoints(dragged, targets);
    expect(route).toHaveLength(4);
    expect(route.slice(2)).toEqual([120, 380]);
    // A binding to a target that isn't there leaves the end free
    expect(resolveArrowPoints({ ...dragged, end: { id: "gone", anchor: middle } }, targets)).toHaveLength(4);
    expect(resolveArrowPoints(arrow("a", "low", { routing: "elbow" }), targets).length).toBeGreaterThan(4);
  });

  it("put a label placed on a segment they don't have on the longest", () => {
    const route = [0, 0, 100, 0, 100, 20];
    const fallback = getArrowLabelPoint({ routing: "elbow" }, route);
    for (const index of [-1, 0.5, 7]) {
      expect(getArrowLabelPoint({ routing: "elbow", labelSegment: { index, of: 2 } }, route)).toEqual(fallback);
    }
  });

  it("route square between boxes side by side", () => {
    expect(resolveArrowPoints(arrow("a", "low", { routing: "elbow" }), targets)).toEqual([
      104, 50, 200, 50, 200, 350, 296, 350,
    ]);
  });

  it("keep a segment moved by hand", () => {
    const elbow = arrow("a", "low", { routing: "elbow" });
    const [handle] = getElbowSegmentHandles(elbow, targets);
    expect(handle).toMatchObject({ index: 1, of: 3, axis: "x", moved: false });
    const moved = moveElbowSegment(elbow, handle!, 150, targets);
    expect(moved.elbowSegments).toEqual([{ index: 1, of: 3, axis: "x", at: 150 }]);
    expect(resolveArrowPoints(moved, targets)).toEqual([104, 50, 150, 50, 150, 350, 296, 350]);
  });

  it("put a label on the longest segment", () => {
    const points = resolveArrowPoints(arrow("a", "low", { routing: "elbow" }), targets);
    expect(getArrowLabelPoint({ routing: "elbow" }, points)).toEqual({ x: 200, y: 200 });
  });
});

describe("curves", () => {
  it("run on the arc through a bend", () => {
    const curved = resolveArrowPoints(
      { ...arrow("a", "b"), routing: "curved", points: [50, 50, 200, -50, 350, 50] },
      targets
    );
    // A bezier chain: start, then two curves of three points, the first ending at the bend
    expect(curved).toHaveLength(14);
    expect(curved.slice(6, 8)).toEqual([200, -50]);
  });
});

describe("flexible targets", () => {
  const node: Target = { box: { x: 300, y: 0, width: 20, height: 20 }, flexible: "round", gap: 0 };

  it("meet a straight arrow on their circle, aimed at the middle", () => {
    const end = resolveArrowEndpoints({ points: [0, 10, 0, 0], end: { anchor: middle } }, () => node).end;
    expect(end).toEqual({ x: 300, y: 10 });
  });

  it("are bound at their middle wherever they're pressed", () => {
    expect(createBinding(node, 301, 1)).toEqual({ anchor: middle });
  });
});

describe("an end the tether holds", () => {
  const offset = { x: -10, y: 12 };
  const square = (route: number[]) => {
    for (let i = 0; i + 3 < route.length; i += 2) {
      expect(route[i] === route[i + 2] || route[i + 1] === route[i + 3]).toBe(true);
    }
  };

  it("moves only that end of a straight arrow", () => {
    const rest = resolveArrowPoints(arrow("a", "b"), targets);
    const held = tetherRoute(rest, "straight", "end", offset);
    expect(held).toEqual([rest[0], rest[1], rest[2]! - 10, rest[3]! + 12]);
  });

  it("keeps an elbow's route, sliding the segment into the end across with it", () => {
    const elbow = arrow("a", "low", { routing: "elbow" });
    expect(tetherRoute(resolveArrowPoints(elbow, targets), "elbow", "end", offset)).toEqual([
      104, 50, 200, 50, 200, 362, 286, 362,
    ]);
    const start = tetherRoute(resolveArrowPoints(elbow, targets), "elbow", "start", { x: 5, y: -8 });
    expect(start).toEqual([109, 42, 200, 42, 200, 350, 296, 350]);
    square(start);
  });

  it("keeps an elbow square whichever way its last segment runs", () => {
    const lookup = (binding: Bound) =>
      ({ top: boxes.a, under: { box: { x: 200, y: 300, width: 100, height: 100 } } })[binding.id];
    const elbow = arrow("top", "under", { routing: "elbow" });
    const rest = resolveArrowPoints(elbow, lookup);
    const held = tetherRoute(rest, "elbow", "end", offset);
    expect(held.slice(-2)).toEqual([rest.at(-2)! - 10, rest.at(-1)! + 12]);
    expect(held.length).toBe(rest.length);
    square(held);
  });

  it("moves a curve's end with the control beside it, so it leaves the end the same way", () => {
    const curved = arrow("a", "low", { routing: "curved", points: [50, 50, 300, 120, 350, 350] });
    const rest = resolveArrowPoints(curved, targets);
    const held = tetherRoute(rest, "curved", "end", offset);
    const moved = (point: number, index: number) => point + (index % 2 === 0 ? -10 : 12);
    expect(held.slice(0, -4)).toEqual(rest.slice(0, -4));
    expect(held.slice(-4)).toEqual(rest.slice(-4).map(moved));
  });
});
