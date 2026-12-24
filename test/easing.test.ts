import { describe, expect, test } from "vitest";
import { evaluate, formatEasing, parseEasing, solveBezier, solveSteps, type Easing } from "../src/model/easing.ts";

describe("cubic-bezier evaluation", () => {
  test("linear returns its input", () => {
    for (const x of [0, 0.1, 0.5, 0.93, 1]) expect(solveBezier(0, 0, 1, 1, x)).toBeCloseTo(x, 6);
  });

  test("endpoints are fixed", () => {
    expect(solveBezier(0.25, 0.1, 0.25, 1, 0)).toBe(0);
    expect(solveBezier(0.25, 0.1, 0.25, 1, 1)).toBe(1);
  });

  test("ease-in-out is symmetric around the middle", () => {
    expect(solveBezier(0.42, 0, 0.58, 1, 0.5)).toBeCloseTo(0.5, 6);
    const a = solveBezier(0.42, 0, 0.58, 1, 0.2);
    const b = solveBezier(0.42, 0, 0.58, 1, 0.8);
    expect(a + b).toBeCloseTo(1, 6);
  });

  test("matches known values of `ease`", () => {
    // Reference values from an independent exact-arithmetic bisection of the curve.
    expect(solveBezier(0.25, 0.1, 0.25, 1, 0.25)).toBeCloseTo(0.408511, 5);
    expect(solveBezier(0.25, 0.1, 0.25, 1, 0.5)).toBeCloseTo(0.802403, 5);
    expect(solveBezier(0.25, 0.1, 0.25, 1, 0.75)).toBeCloseTo(0.960459, 5);
  });

  test("overshooting curves go outside [0, 1] in the middle", () => {
    const backOut = (x: number) => solveBezier(0.34, 1.56, 0.64, 1, x);
    expect(Math.max(...[0.5, 0.6, 0.7, 0.8].map(backOut))).toBeGreaterThan(1);
  });

  test("flat-slope curves still converge (bisection fallback)", () => {
    // x1 = x2 = 1 makes dx/dt vanish near the end, where Newton's method stalls.
    const y = solveBezier(1, 0, 1, 1, 0.999);
    expect(y).toBeGreaterThan(0);
    expect(y).toBeLessThan(1);
  });

  test("output increases monotonically for a monotonic curve", () => {
    let previous = -1;
    for (let i = 0; i <= 100; i++) {
      const y = solveBezier(0.42, 0, 0.58, 1, i / 100);
      expect(y).toBeGreaterThanOrEqual(previous);
      previous = y;
    }
  });
});

describe("steps()", () => {
  test("end (the default) jumps at the end of each interval", () => {
    expect([0, 0.24, 0.25, 0.99, 1].map((x) => solveSteps(4, "end", x))).toEqual([0, 0, 0.25, 0.75, 1]);
  });

  test("start jumps at the beginning", () => {
    expect([0, 0.1, 0.25, 1].map((x) => solveSteps(4, "start", x))).toEqual([0.25, 0.25, 0.5, 1]);
  });

  test("jump-none holds both ends; jump-both adds a step at each end", () => {
    expect([0, 0.5, 1].map((x) => solveSteps(3, "jump-none", x))).toEqual([0, 0.5, 1]);
    expect([0, 0.5, 1].map((x) => solveSteps(3, "jump-both", x))).toEqual([0.25, 0.5, 1]);
  });
});

describe("parsing and formatting", () => {
  test.each([
    ["ease", { kind: "keyword", name: "ease" }],
    ["  EASE-IN-OUT ", { kind: "keyword", name: "ease-in-out" }],
    ["cubic-bezier(0.1, -0.6, 0.2, 1.8)", { kind: "bezier", x1: 0.1, y1: -0.6, x2: 0.2, y2: 1.8 }],
    ["steps(5)", { kind: "steps", count: 5, position: "end" }],
    ["steps(2, jump-start)", { kind: "steps", count: 2, position: "start" }],
    ["step-end", { kind: "steps", count: 1, position: "end" }],
  ])("%j", (css, expected) => {
    expect(parseEasing(css)).toEqual(expected);
  });

  test.each(["cubic-bezier(1.5, 0, 0.5, 1)", "cubic-bezier(0, 0, 1)", "steps(0)", "steps(1, jump-none)", "bouncy", ""])(
    "rejects %j",
    (css) => {
      expect(parseEasing(css)).toBeNull();
    },
  );

  test("formatting round-trips and prefers keywords", () => {
    const cases: Easing[] = [
      { kind: "keyword", name: "ease-out" },
      { kind: "bezier", x1: 0.123456, y1: 1.5, x2: 0.5, y2: 1 },
      { kind: "steps", count: 3, position: "jump-both" },
    ];
    expect(cases.map(formatEasing)).toEqual(["ease-out", "cubic-bezier(0.123, 1.5, 0.5, 1)", "steps(3, jump-both)"]);
    expect(formatEasing({ kind: "bezier", x1: 0.42, y1: 0, x2: 0.58, y2: 1 })).toBe("ease-in-out");
    expect(formatEasing({ kind: "steps", count: 4, position: "end" })).toBe("steps(4)");
  });

  test("evaluate dispatches on the kind", () => {
    expect(evaluate({ kind: "keyword", name: "linear" }, 0.3)).toBeCloseTo(0.3);
    expect(evaluate({ kind: "steps", count: 2, position: "end" }, 0.6)).toBe(0.5);
  });
});
