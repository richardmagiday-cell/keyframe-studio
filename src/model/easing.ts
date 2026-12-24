// CSS easing functions: parsing, formatting and evaluation.

export type Keyword = "linear" | "ease" | "ease-in" | "ease-out" | "ease-in-out";
export type StepPosition = "start" | "end" | "jump-none" | "jump-both";

export type Easing =
  | { kind: "keyword"; name: Keyword }
  | { kind: "bezier"; x1: number; y1: number; x2: number; y2: number }
  | { kind: "steps"; count: number; position: StepPosition };

/** The control points each keyword stands for, from the CSS Easing spec. */
export const KEYWORD_POINTS: Record<Keyword, [number, number, number, number]> = {
  linear: [0, 0, 1, 1],
  ease: [0.25, 0.1, 0.25, 1],
  "ease-in": [0.42, 0, 1, 1],
  "ease-out": [0, 0, 0.58, 1],
  "ease-in-out": [0.42, 0, 0.58, 1],
};

export const KEYWORDS = Object.keys(KEYWORD_POINTS) as Keyword[];

/** Control points of any non-step easing. */
export function bezierPoints(easing: Exclude<Easing, { kind: "steps" }>): [number, number, number, number] {
  return easing.kind === "keyword" ? KEYWORD_POINTS[easing.name] : [easing.x1, easing.y1, easing.x2, easing.y2];
}

/**
 * Evaluates cubic-bezier(x1, y1, x2, y2) at progress x. The curve is
 * parametric in t, so first solve x(t) = x for t (Newton's method, falling
 * back to bisection where the slope is too flat), then return y(t).
 */
export function solveBezier(x1: number, y1: number, x2: number, y2: number, x: number): number {
  // Progress outside [0, 1] never reaches an easing here: animations clamp it.
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  if (x1 === y1 && x2 === y2) return x; // linear

  const cx = 3 * x1;
  const bx = 3 * (x2 - x1) - cx;
  const ax = 1 - cx - bx;
  const cy = 3 * y1;
  const by = 3 * (y2 - y1) - cy;
  const ay = 1 - cy - by;
  const sampleX = (t: number) => ((ax * t + bx) * t + cx) * t;
  const slopeX = (t: number) => (3 * ax * t + 2 * bx) * t + cx;
  const sampleY = (t: number) => ((ay * t + by) * t + cy) * t;

  let t = x;
  for (let i = 0; i < 8; i++) {
    const error = sampleX(t) - x;
    if (Math.abs(error) < 1e-7) return sampleY(t);
    const slope = slopeX(t);
    if (Math.abs(slope) < 1e-6) break;
    t -= error / slope;
  }
  // Bisection: x(t) is monotonic on [0, 1] because x1 and x2 are within [0, 1].
  let lo = 0;
  let hi = 1;
  t = x;
  for (let i = 0; i < 50; i++) {
    const value = sampleX(t);
    if (Math.abs(value - x) < 1e-7) break;
    if (value < x) lo = t;
    else hi = t;
    t = (lo + hi) / 2;
  }
  return sampleY(t);
}

/** Output of steps(count, position) at progress x in [0, 1]. */
export function solveSteps(count: number, position: StepPosition, x: number): number {
  const jumps = position === "jump-none" ? count - 1 : position === "jump-both" ? count + 1 : count;
  let step = Math.floor(x * count);
  if (position === "start" || position === "jump-both") step += 1;
  if (x >= 0 && step < 0) step = 0;
  if (x <= 1 && step > jumps) step = jumps;
  return step / jumps;
}

export function evaluate(easing: Easing, x: number): number {
  if (easing.kind === "steps") return solveSteps(easing.count, easing.position, Math.min(1, Math.max(0, x)));
  const [x1, y1, x2, y2] = bezierPoints(easing);
  return solveBezier(x1, y1, x2, y2, x);
}

const round = (n: number) => String(Math.round(n * 1000) / 1000);

export function formatEasing(easing: Easing): string {
  switch (easing.kind) {
    case "keyword":
      return easing.name;
    case "bezier": {
      // A curve that equals a keyword is written as the keyword.
      const match = KEYWORDS.find((k) =>
        KEYWORD_POINTS[k].every((v, i) => Math.abs(v - [easing.x1, easing.y1, easing.x2, easing.y2][i]!) < 1e-9),
      );
      if (match) return match;
      return `cubic-bezier(${[easing.x1, easing.y1, easing.x2, easing.y2].map(round).join(", ")})`;
    }
    case "steps":
      return easing.position === "end" ? `steps(${easing.count})` : `steps(${easing.count}, ${easing.position})`;
  }
}

export function parseEasing(css: string): Easing | null {
  const text = css.trim().toLowerCase();
  if ((KEYWORDS as string[]).includes(text)) return { kind: "keyword", name: text as Keyword };
  if (text === "step-start") return { kind: "steps", count: 1, position: "start" };
  if (text === "step-end") return { kind: "steps", count: 1, position: "end" };

  const bezier = /^cubic-bezier\(\s*([^,]+),([^,]+),([^,]+),([^,)]+)\)$/.exec(text);
  if (bezier) {
    const [x1, y1, x2, y2] = bezier.slice(1).map(Number) as [number, number, number, number];
    if ([x1, y1, x2, y2].some((v) => !Number.isFinite(v))) return null;
    if (x1 < 0 || x1 > 1 || x2 < 0 || x2 > 1) return null; // x values must stay in [0, 1]
    return { kind: "bezier", x1, y1, x2, y2 };
  }

  const steps = /^steps\(\s*(\d+)\s*(?:,\s*(start|end|jump-start|jump-end|jump-none|jump-both)\s*)?\)$/.exec(text);
  if (steps) {
    const count = Number(steps[1]);
    const raw = steps[2] ?? "end";
    const position: StepPosition = raw === "jump-start" ? "start" : raw === "jump-end" ? "end" : (raw as StepPosition);
    if (count < 1 || (position === "jump-none" && count < 2)) return null;
    return { kind: "steps", count, position };
  }
  return null;
}
