import { describe, expect, test } from "vitest";
import { defaultAnimation, keyframe, type Animation } from "../src/model/animation.ts";
import { generateCss, parseColor, parseKeyframesCss } from "../src/model/css.ts";
import { PRESETS, loadPreset } from "../src/model/presets.ts";

const strip = (a: Animation) => ({ ...a, keyframes: a.keyframes.map(({ id: _id, ...rest }) => rest) });

describe("generateCss", () => {
  test("writes keyframes, the element rule and a reduced-motion fallback", () => {
    const css = generateCss(defaultAnimation());
    expect(css).toBe(`@keyframes my-animation {
  0% {
    transform: translate(0px, 0px) rotate(0deg);
  }
  100% {
    transform: translate(160px, 0px) rotate(90deg);
  }
}

.box {
  background-color: #257de0;
  border-radius: 16%;
  animation: my-animation 1000ms ease-in-out infinite alternate both;
}

@media (prefers-reduced-motion: reduce) {
  .box {
    animation: none;
  }
}
`);
  });

  test("properties that never change move to the element rule", () => {
    const a: Animation = {
      ...defaultAnimation(),
      keyframes: [keyframe(0, { opacity: 0, scale: 2 }), keyframe(100, { opacity: 1, scale: 2 })],
    };
    const css = generateCss(a, { reducedMotion: false });
    expect(css).toContain("0% {\n    opacity: 0;\n  }");
    expect(css).toContain(".box {\n  background-color: #257de0;\n  border-radius: 16%;\n  transform: scale(2);");
  });

  test("every keyframe lists the same transform functions", () => {
    const a: Animation = {
      ...defaultAnimation(),
      keyframes: [keyframe(0), keyframe(50, { y: -20 }), keyframe(100, { scale: 1.5 })],
    };
    const transforms = generateCss(a).match(/transform: [^;]+/g)!;
    expect(transforms).toEqual([
      "transform: translate(0px, 0px) scale(1)",
      "transform: translate(0px, -20px) scale(1)",
      "transform: translate(0px, 0px) scale(1.5)",
    ]);
  });

  test("per-keyframe easing, delays and a custom selector", () => {
    const a: Animation = {
      ...defaultAnimation(),
      delay: 250,
      iterations: 3,
      keyframes: [keyframe(0, {}, { kind: "steps", count: 4, position: "end" }), keyframe(100, { x: 10 })],
    };
    const css = generateCss(a, { selector: ".card" });
    expect(css).toContain("animation-timing-function: steps(4);");
    expect(css).toContain(".card {");
    expect(css).toContain("animation: my-animation 1000ms ease-in-out 250ms 3 alternate both;");
  });
});

describe("parseKeyframesCss", () => {
  test("reads a typical hand-written animation", () => {
    const { animation, warnings } = parseKeyframesCss(`
      /* from a stylesheet */
      .spinner { animation: spin 2s cubic-bezier(0.5, 0, 0.5, 1) infinite; background: tomato; }
      @keyframes spin {
        from { transform: rotate(0deg); }
        to   { transform: rotate(1turn); }
      }`);
    expect(warnings).toEqual([]);
    expect(animation!.name).toBe("spin");
    expect(animation!.duration).toBe(2000);
    expect(animation!.easing).toEqual({ kind: "bezier", x1: 0.5, y1: 0, x2: 0.5, y2: 1 });
    expect(animation!.keyframes.map((k) => [k.offset, k.props.rotate, k.props.color])).toEqual([
      [0, 0, "#ff6347"],
      [100, 360, "#ff6347"],
    ]);
  });

  test("selector lists and repeated offsets merge as in CSS", () => {
    const { animation } = parseKeyframesCss(`@keyframes blink {
      0%, 100% { opacity: 1; }
      50% { opacity: 0; }
      100% { transform: scale(2); }
    }`);
    expect(animation!.keyframes.map((k) => [k.offset, k.props.opacity, k.props.scale])).toEqual([
      [0, 1, 1],
      [50, 0, 1.5],
      [100, 1, 2],
    ]);
  });

  test("missing end keyframes take the element's own values", () => {
    const { animation } = parseKeyframesCss(`@keyframes fade { from { opacity: 0; } }`);
    expect(animation!.keyframes.map((k) => [k.offset, k.props.opacity])).toEqual([
      [0, 0],
      [100, 1],
    ]);
  });

  test("a property missing from a middle keyframe is interpolated", () => {
    const { animation } = parseKeyframesCss(`@keyframes move {
      0% { transform: translateX(0px); background-color: #000000; }
      25% { opacity: 0.5; }
      100% { transform: translateX(100px); background-color: #ffffff; }
    }`);
    const middle = animation!.keyframes[1]!.props;
    expect(middle.x).toBe(25);
    expect(middle.color).toBe("#404040");
  });

  test("unit conversions: turn, rad, rem, 3-digit hex, rgb()", () => {
    const { animation, warnings } = parseKeyframesCss(`@keyframes u {
      from { transform: translate(1rem, 2px) rotate(0.5rad); background: #abc; }
      to { transform: translateY(-2rem) rotate(0.25turn); background: rgb(0, 128, 255); }
    }`);
    const [from, to] = animation!.keyframes;
    expect(from!.props).toMatchObject({ x: 16, y: 2, color: "#aabbcc" });
    expect(from!.props.rotate).toBeCloseTo(28.65, 2);
    expect(to!.props).toMatchObject({ y: -32, rotate: 90, color: "#0080ff" });
    expect(warnings).toEqual(["rem lengths were converted at 16px each"]);
  });

  test("unsupported features are skipped with a warning each", () => {
    const { animation, warnings } = parseKeyframesCss(`@keyframes x {
      0% { transform: skewX(10deg) translateX(5px); box-shadow: 0 0 4px red; color: red; }
      100% { transform: translateX(50%); background: rgba(0, 0, 0, 0.5); }
    }`);
    expect(animation).not.toBeNull();
    expect(animation!.keyframes[0]!.props.x).toBe(5);
    expect(warnings).toEqual([
      "transform function skewx() isn't supported and was ignored",
      "box-shadow isn't supported and was ignored",
      "color isn't supported and was ignored",
      "percentage translations aren't supported; 50% was ignored",
      "colour transparency isn't supported; alpha was dropped",
    ]);
  });

  test("errors for input without usable keyframes", () => {
    expect(parseKeyframesCss(".a { color: red }").error).toBe("No @keyframes rule found");
    expect(parseKeyframesCss("@keyframes a { 0% { opacity: 0 }").error).toBe("The @keyframes rule isn't closed");
    expect(parseKeyframesCss("@keyframes a { }").error).toBe("The @keyframes rule is empty");
  });

  test("the animation is found even with other rules and media queries around", () => {
    const { animation } = parseKeyframesCss(`
      body { margin: 0; }
      @media (min-width: 600px) { .box { color: blue; } }
      @-webkit-keyframes slide { to { transform: translateX(40px); } }
      .box { animation-name: slide; animation-duration: 0.5s; animation-iteration-count: 2; animation-direction: reverse; }
    `);
    expect(animation).toMatchObject({ name: "slide", duration: 500, iterations: 2, direction: "reverse" });
  });
});

describe("round trips", () => {
  test("generate then parse gives back the same animation", () => {
    const original: Animation = {
      ...defaultAnimation(),
      name: "trip",
      duration: 1234,
      delay: -200,
      iterations: 2.5,
      direction: "alternate-reverse",
      fill: "forwards",
      easing: { kind: "bezier", x1: 0.2, y1: -0.4, x2: 0.6, y2: 1.4 },
      keyframes: [
        keyframe(0, { x: -40, opacity: 0.2, color: "#112233", radius: 50 }, { kind: "keyword", name: "ease-in" }),
        keyframe(37.5, { y: 12.5, rotate: -45, scale: 0.5 }),
        keyframe(100, { x: 40, color: "#ddeeff", radius: 0 }),
      ],
    };
    const parsed = parseKeyframesCss(generateCss(original));
    expect(parsed.warnings).toEqual([]);
    expect(strip(parsed.animation!)).toEqual(strip(original));
  });

  test.each(PRESETS.map((p) => p.id))("preset %s parses cleanly and round-trips", (id) => {
    const preset = PRESETS.find((p) => p.id === id)!;
    expect(parseKeyframesCss(preset.css).warnings).toEqual([]);
    const animation = loadPreset(id);
    expect(strip(parseKeyframesCss(generateCss(animation)).animation!)).toEqual(strip(animation));
  });
});

test("colour parsing", () => {
  const warnings: string[] = [];
  const warn = (m: string) => warnings.push(m);
  expect(parseColor("#ABCDEF", warn)).toBe("#abcdef");
  expect(parseColor("rgb(255 0 0)", warn)).toBe("#ff0000");
  expect(parseColor("rebeccapurple", warn)).toBe("#663399");
  expect(parseColor("#11223380", warn)).toBe("#112233");
  expect(parseColor("hsl(10 50% 50%)", warn)).toBeNull();
  expect(warnings).toEqual(["colour transparency isn't supported; alpha was dropped"]);
});
