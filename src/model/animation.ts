import { evaluate, type Easing } from "./easing.ts";

// The animation being edited. Every operation returns a new object and never
// mutates its input, which makes undo a stack of snapshots.

export interface Props {
  /** translateX in px */
  x: number;
  /** translateY in px */
  y: number;
  /** degrees */
  rotate: number;
  scale: number;
  /** 0 to 1 */
  opacity: number;
  /** #rrggbb */
  color: string;
  /** border-radius in % */
  radius: number;
}

export interface Keyframe {
  id: string;
  /** percentage, 0 to 100 */
  offset: number;
  props: Props;
  /** easing for the segment that starts at this keyframe; null uses the animation's */
  easing: Easing | null;
}

export type Direction = "normal" | "reverse" | "alternate" | "alternate-reverse";
export type FillMode = "none" | "forwards" | "backwards" | "both";

export interface Animation {
  name: string;
  /** ms */
  duration: number;
  /** ms */
  delay: number;
  iterations: number | "infinite";
  direction: Direction;
  fill: FillMode;
  easing: Easing;
  /** sorted by offset, at least two */
  keyframes: Keyframe[];
}

export const DEFAULT_PROPS: Props = { x: 0, y: 0, rotate: 0, scale: 1, opacity: 1, color: "#257de0", radius: 16 };

/** Allowed range and step for each numeric property, shared by the UI and validation. */
export const RANGES: Record<Exclude<keyof Props, "color">, { min: number; max: number; step: number; unit: string }> = {
  x: { min: -300, max: 300, step: 1, unit: "px" },
  y: { min: -300, max: 300, step: 1, unit: "px" },
  rotate: { min: -720, max: 720, step: 1, unit: "deg" },
  scale: { min: 0, max: 4, step: 0.05, unit: "" },
  opacity: { min: 0, max: 1, step: 0.05, unit: "" },
  radius: { min: 0, max: 50, step: 1, unit: "%" },
};

let counter = 0;
export const newId = (): string => `k${Date.now().toString(36)}${(counter++).toString(36)}`;

export function keyframe(offset: number, props: Partial<Props> = {}, easing: Easing | null = null): Keyframe {
  return { id: newId(), offset, props: { ...DEFAULT_PROPS, ...props }, easing };
}

export function defaultAnimation(): Animation {
  return {
    name: "my-animation",
    duration: 1000,
    delay: 0,
    iterations: "infinite",
    direction: "alternate",
    fill: "both",
    easing: { kind: "keyword", name: "ease-in-out" },
    keyframes: [keyframe(0), keyframe(100, { x: 160, rotate: 90 })],
  };
}

const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));
const round = (n: number, places = 2) => Math.round(n * 10 ** places) / 10 ** places;

/** Mixes two #rrggbb colours; t = 0 gives a, t = 1 gives b. */
export function mixColor(a: string, b: string, t: number): string {
  const channels = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const ca = channels(a);
  const cb = channels(b);
  return `#${ca.map((v, i) => Math.round(v + (cb[i]! - v) * t).toString(16).padStart(2, "0")).join("")}`;
}

function mixProps(a: Props, b: Props, t: number): Props {
  const mix = (p: number, q: number) => round(p + (q - p) * t);
  return {
    x: mix(a.x, b.x),
    y: mix(a.y, b.y),
    rotate: mix(a.rotate, b.rotate),
    scale: mix(a.scale, b.scale),
    opacity: mix(a.opacity, b.opacity),
    color: mixColor(a.color, b.color, t),
    radius: mix(a.radius, b.radius),
  };
}

/**
 * Property values at `offset` (0-100), as the browser would show them:
 * interpolated between the surrounding keyframes through that segment's easing.
 */
export function propsAt(animation: Animation, offset: number): Props {
  const frames = animation.keyframes;
  const first = frames[0]!;
  const last = frames.at(-1)!;
  if (offset <= first.offset) return { ...first.props };
  if (offset >= last.offset) return { ...last.props };
  const index = frames.findIndex((k) => k.offset > offset);
  const from = frames[index - 1]!;
  const to = frames[index]!;
  const progress = (offset - from.offset) / (to.offset - from.offset);
  return mixProps(from.props, to.props, evaluate(from.easing ?? animation.easing, progress));
}

function sorted(frames: Keyframe[]): Keyframe[] {
  return [...frames].sort((a, b) => a.offset - b.offset);
}

/**
 * Adds a keyframe at `offset` holding the values the animation already has
 * there, so adding one doesn't change the motion until it is edited. Returns
 * the animation unchanged if a keyframe already sits at that offset.
 */
export function addKeyframe(animation: Animation, offset: number): { animation: Animation; id: string | null } {
  const at = round(clamp(offset, 0, 100), 1);
  if (animation.keyframes.some((k) => Math.abs(k.offset - at) < 0.5)) return { animation, id: null };
  const created = { id: newId(), offset: at, props: propsAt(animation, at), easing: null };
  return { animation: { ...animation, keyframes: sorted([...animation.keyframes, created]) }, id: created.id };
}

/** Moves a keyframe, refusing to land on (or within half a percent of) another one. */
export function moveKeyframe(animation: Animation, id: string, offset: number): Animation {
  const at = round(clamp(offset, 0, 100), 1);
  if (animation.keyframes.some((k) => k.id !== id && Math.abs(k.offset - at) < 0.5)) return animation;
  return {
    ...animation,
    keyframes: sorted(animation.keyframes.map((k) => (k.id === id ? { ...k, offset: at } : k))),
  };
}

/** Removes a keyframe; an animation always keeps at least two. */
export function removeKeyframe(animation: Animation, id: string): Animation {
  if (animation.keyframes.length <= 2) return animation;
  return { ...animation, keyframes: animation.keyframes.filter((k) => k.id !== id) };
}

export function updateKeyframe(animation: Animation, id: string, change: Partial<Omit<Keyframe, "id">>): Animation {
  return {
    ...animation,
    keyframes: sorted(
      animation.keyframes.map((k) =>
        k.id === id ? { ...k, ...change, props: { ...k.props, ...(change.props ?? {}) } } : k,
      ),
    ),
  };
}

/** Clamps numbers to their ranges and fixes anything a hand-edited share link could break. */
export function sanitize(animation: Animation): Animation {
  const props = (p: Props): Props => ({
    x: clamp(p.x, RANGES.x.min, RANGES.x.max),
    y: clamp(p.y, RANGES.y.min, RANGES.y.max),
    rotate: clamp(p.rotate, RANGES.rotate.min, RANGES.rotate.max),
    scale: clamp(p.scale, RANGES.scale.min, RANGES.scale.max),
    opacity: clamp(p.opacity, RANGES.opacity.min, RANGES.opacity.max),
    color: /^#[0-9a-f]{6}$/i.test(p.color) ? p.color.toLowerCase() : DEFAULT_PROPS.color,
    radius: clamp(p.radius, RANGES.radius.min, RANGES.radius.max),
  });
  const name = animation.name.replace(/[^a-zA-Z0-9_-]/g, "-").replace(/^(?=\d|-\d|--)/, "a") || "animation";
  return {
    ...animation,
    name,
    duration: clamp(Math.round(animation.duration), 50, 60_000),
    delay: clamp(Math.round(animation.delay), -60_000, 60_000),
    iterations:
      animation.iterations === "infinite" ? "infinite" : clamp(Math.round(animation.iterations * 100) / 100, 0, 1000),
    keyframes: sorted(animation.keyframes.map((k) => ({ ...k, offset: clamp(k.offset, 0, 100), props: props(k.props) }))),
  };
}
