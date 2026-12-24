import { describe, expect, test } from "vitest";
import {
  addKeyframe,
  defaultAnimation,
  keyframe,
  moveKeyframe,
  propsAt,
  removeKeyframe,
  sanitize,
  updateKeyframe,
  type Animation,
} from "../src/model/animation.ts";
import { History } from "../src/model/history.ts";
import { decodeAnimation, encodeAnimation } from "../src/model/share.ts";

const linear = (frames = [keyframe(0, { x: 0 }), keyframe(100, { x: 100, color: "#ffffff" })]): Animation => ({
  ...defaultAnimation(),
  easing: { kind: "keyword", name: "linear" },
  keyframes: frames.map((k) => ({ ...k, props: { ...k.props, color: k.props.color } })),
});

describe("propsAt", () => {
  test("interpolates numbers and colours linearly with linear easing", () => {
    const a = linear([keyframe(0, { x: 0, color: "#000000" }), keyframe(100, { x: 100, color: "#ffffff" })]);
    expect(propsAt(a, 25).x).toBe(25);
    expect(propsAt(a, 50).color).toBe("#808080");
  });

  test("applies the segment's own easing when it has one", () => {
    const a = linear([
      keyframe(0, { x: 0 }, { kind: "steps", count: 2, position: "end" }),
      keyframe(100, { x: 100 }),
    ]);
    expect(propsAt(a, 40).x).toBe(0);
    expect(propsAt(a, 60).x).toBe(50);
  });

  test("holds the end values outside the keyframes", () => {
    const a = linear([keyframe(20, { x: 10 }), keyframe(80, { x: 70 })]);
    expect(propsAt(a, 0).x).toBe(10);
    expect(propsAt(a, 100).x).toBe(70);
  });
});

describe("editing keyframes", () => {
  test("a new keyframe takes the values already there, so nothing moves", () => {
    const { animation, id } = addKeyframe(linear(), 30);
    expect(id).not.toBeNull();
    expect(animation.keyframes.map((k) => k.offset)).toEqual([0, 30, 100]);
    expect(animation.keyframes[1]!.props.x).toBe(30);
  });

  test("no duplicate keyframes at the same offset", () => {
    const a = linear();
    expect(addKeyframe(a, 100.2)).toEqual({ animation: a, id: null });
  });

  test("moving re-sorts, clamps and refuses to collide", () => {
    const a = addKeyframe(linear(), 30).animation;
    const [first, middle] = a.keyframes;
    expect(moveKeyframe(a, middle!.id, 70).keyframes.map((k) => k.offset)).toEqual([0, 70, 100]);
    expect(moveKeyframe(a, first!.id, 50).keyframes.map((k) => k.offset)).toEqual([30, 50, 100]);
    expect(moveKeyframe(a, middle!.id, 100)).toBe(a); // would land on 100%
    expect(moveKeyframe(a, middle!.id, 99.8)).toBe(a); // within half a percent of it

    const inner = linear([keyframe(10), keyframe(90)]);
    expect(moveKeyframe(inner, inner.keyframes[0]!.id, -25).keyframes.map((k) => k.offset)).toEqual([0, 90]);
  });

  test("an animation always keeps two keyframes", () => {
    const a = linear();
    expect(removeKeyframe(a, a.keyframes[0]!.id)).toBe(a);
    const three = addKeyframe(a, 50).animation;
    expect(removeKeyframe(three, three.keyframes[1]!.id).keyframes).toHaveLength(2);
  });

  test("updates merge properties and never mutate the input", () => {
    const a = linear();
    const id = a.keyframes[1]!.id;
    const b = updateKeyframe(a, id, { props: { y: -40 } as never });
    expect(b.keyframes[1]!.props).toMatchObject({ x: 100, y: -40 });
    expect(a.keyframes[1]!.props.y).toBe(0);
  });
});

test("sanitize clamps values and repairs names", () => {
  const dirty = linear([keyframe(-10, { scale: 99, opacity: -1, color: "red" }), keyframe(150, { x: 9999 })]);
  const clean = sanitize({ ...dirty, name: "1 bad name!", duration: 5 });
  expect(clean.name).toBe("a1-bad-name-");
  expect(clean.duration).toBe(50);
  expect(clean.keyframes.map((k) => k.offset)).toEqual([0, 100]);
  expect(clean.keyframes[0]!.props).toMatchObject({ scale: 4, opacity: 0, color: "#257de0" });
  expect(clean.keyframes[1]!.props.x).toBe(300);
});

describe("History", () => {
  test("undo and redo walk the snapshots", () => {
    const h = new History(1);
    h.push(2);
    h.push(3);
    expect(h.undo()).toBe(2);
    expect(h.undo()).toBe(1);
    expect(h.canUndo).toBe(false);
    expect(h.redo()).toBe(2);
  });

  test("a new change clears the redo stack", () => {
    const h = new History("a");
    h.push("b");
    h.undo();
    h.push("c");
    expect(h.canRedo).toBe(false);
  });

  test("changes with the same key in quick succession share one undo step", () => {
    let t = 0;
    const h = new History(0, { now: () => t, windowMs: 500 });
    for (const v of [1, 2, 3]) {
      t += 100;
      h.push(v, "slider:x");
    }
    t += 1000;
    h.push(4, "slider:x");
    expect(h.undo()).toBe(3);
    expect(h.undo()).toBe(0);
  });

  test("the stack is bounded", () => {
    const h = new History(0, { limit: 3 });
    for (let i = 1; i <= 10; i++) h.push(i);
    h.undo();
    h.undo();
    h.undo();
    expect(h.canUndo).toBe(false);
    expect(h.current).toBe(7);
  });
});

describe("share links", () => {
  test("encode and decode round-trip", () => {
    const a = { ...defaultAnimation(), name: "émoji-✓" };
    const back = decodeAnimation(encodeAnimation(a))!;
    expect(back.keyframes.map((k) => k.props)).toEqual(a.keyframes.map((k) => k.props));
    expect(back.easing).toEqual(a.easing);
    expect(back.name).toBe("-moji--"); // sanitised to a valid CSS identifier
  });

  test("the payload is URL-safe", () => {
    expect(encodeAnimation(defaultAnimation())).toMatch(/^[A-Za-z0-9_-]+$/);
  });

  test.each(["", "not base64!", btoa("{}"), btoa(JSON.stringify({ v: 99, k: [] }))])("rejects %j", (payload) => {
    expect(decodeAnimation(payload)).toBeNull();
  });

  test("hand-edited values are clamped on the way in", () => {
    const a = defaultAnimation();
    a.keyframes[0]!.props.opacity = 7;
    expect(decodeAnimation(encodeAnimation(a))!.keyframes[0]!.props.opacity).toBe(1);
  });
});
