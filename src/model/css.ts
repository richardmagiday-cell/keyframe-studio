import {
  DEFAULT_PROPS,
  defaultAnimation,
  mixColor,
  newId,
  sanitize,
  type Animation,
  type Direction,
  type FillMode,
  type Keyframe,
  type Props,
} from "./animation.ts";
import { formatEasing, parseEasing, type Easing } from "./easing.ts";

// ----------------------------------------------------------------- generating

const num = (n: number): string => String(Math.round(n * 1000) / 1000);

type NumericProp = Exclude<keyof Props, "color">;

function varies(frames: Keyframe[], prop: keyof Props): boolean {
  return frames.some((k) => k.props[prop] !== frames[0]!.props[prop]);
}

/** The transform functions needed so every keyframe lists the same ones, in the same order. */
function transformParts(frames: Keyframe[]): { translate: boolean; rotate: boolean; scale: boolean } {
  const needed = (prop: NumericProp) => varies(frames, prop) || frames[0]!.props[prop] !== DEFAULT_PROPS[prop];
  return { translate: needed("x") || needed("y"), rotate: needed("rotate"), scale: needed("scale") };
}

function transformValue(props: Props, parts: ReturnType<typeof transformParts>): string {
  const out: string[] = [];
  if (parts.translate) out.push(`translate(${num(props.x)}px, ${num(props.y)}px)`);
  if (parts.rotate) out.push(`rotate(${num(props.rotate)}deg)`);
  if (parts.scale) out.push(`scale(${num(props.scale)})`);
  return out.length > 0 ? out.join(" ") : "none";
}

export function animationShorthand(a: Animation): string {
  const parts = [a.name, `${a.duration}ms`, formatEasing(a.easing)];
  if (a.delay !== 0) parts.push(`${a.delay}ms`);
  parts.push(String(a.iterations), a.direction, a.fill);
  return parts.join(" ");
}

export interface GenerateOptions {
  selector?: string;
  /** add a prefers-reduced-motion rule that turns the animation off */
  reducedMotion?: boolean;
}

/**
 * Writes the animation as CSS. Properties that never change go in the
 * element's rule rather than being repeated in every keyframe, and all
 * keyframes share one transform function list so browsers interpolate each
 * function separately instead of falling back to matrix interpolation.
 */
export function generateCss(a: Animation, options: GenerateOptions = {}): string {
  const selector = options.selector ?? ".box";
  const frames = a.keyframes;
  const first = frames[0]!.props;
  const parts = transformParts(frames);
  const transformVaries = varies(frames, "x") || varies(frames, "y") || varies(frames, "rotate") || varies(frames, "scale");

  const keyframeBlocks = frames.map((k) => {
    const lines: string[] = [];
    if (transformVaries) lines.push(`transform: ${transformValue(k.props, parts)};`);
    if (varies(frames, "opacity")) lines.push(`opacity: ${num(k.props.opacity)};`);
    if (varies(frames, "color")) lines.push(`background-color: ${k.props.color};`);
    if (varies(frames, "radius")) lines.push(`border-radius: ${num(k.props.radius)}%;`);
    if (k.easing !== null) lines.push(`animation-timing-function: ${formatEasing(k.easing)};`);
    const body = lines.length > 0 ? lines.map((l) => `    ${l}`).join("\n") : "    /* no changes */";
    return `  ${num(k.offset)}% {\n${body}\n  }`;
  });

  const base: string[] = [];
  if (!varies(frames, "color")) base.push(`background-color: ${first.color};`);
  if (!varies(frames, "radius")) base.push(`border-radius: ${num(first.radius)}%;`);
  if (!varies(frames, "opacity") && first.opacity !== 1) base.push(`opacity: ${num(first.opacity)};`);
  if (!transformVaries && transformValue(first, parts) !== "none") {
    base.push(`transform: ${transformValue(first, parts)};`);
  }
  base.push(`animation: ${animationShorthand(a)};`);

  let css = `@keyframes ${a.name} {\n${keyframeBlocks.join("\n")}\n}\n\n${selector} {\n${base.map((l) => `  ${l}`).join("\n")}\n}\n`;
  if (options.reducedMotion ?? true) {
    css += `\n@media (prefers-reduced-motion: reduce) {\n  ${selector} {\n    animation: none;\n  }\n}\n`;
  }
  return css;
}

// ----------------------------------------------------------------- parsing

export interface ParseResult {
  animation: Animation | null;
  warnings: string[];
  error?: string;
}

const NAMED_COLORS: Record<string, string> = {
  black: "#000000",
  white: "#ffffff",
  red: "#ff0000",
  green: "#008000",
  blue: "#0000ff",
  yellow: "#ffff00",
  orange: "#ffa500",
  purple: "#800080",
  pink: "#ffc0cb",
  gray: "#808080",
  grey: "#808080",
  teal: "#008080",
  navy: "#000080",
  cyan: "#00ffff",
  magenta: "#ff00ff",
  lime: "#00ff00",
  tomato: "#ff6347",
  gold: "#ffd700",
  coral: "#ff7f50",
  hotpink: "#ff69b4",
  rebeccapurple: "#663399",
};

export function parseColor(value: string, warn: (message: string) => void): string | null {
  const v = value.trim().toLowerCase();
  if (/^#[0-9a-f]{6}$/.test(v)) return v;
  if (/^#[0-9a-f]{3}$/.test(v)) return `#${[...v.slice(1)].map((c) => c + c).join("")}`;
  if (/^#[0-9a-f]{8}$/.test(v)) {
    warn("colour transparency isn't supported; alpha was dropped");
    return v.slice(0, 7);
  }
  const rgb = /^rgba?\(\s*(\d{1,3})[\s,]+(\d{1,3})[\s,]+(\d{1,3})(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/.exec(v);
  if (rgb) {
    if (rgb[4] !== undefined && Number.parseFloat(rgb[4]) < (rgb[4].endsWith("%") ? 100 : 1)) {
      warn("colour transparency isn't supported; alpha was dropped");
    }
    return `#${rgb.slice(1, 4).map((c) => Math.min(255, Number(c)).toString(16).padStart(2, "0")).join("")}`;
  }
  return NAMED_COLORS[v] ?? null;
}

function parseAngle(value: string): number | null {
  const m = /^(-?[\d.]+)(deg|turn|rad|grad)?$/.exec(value.trim());
  if (!m) return null;
  const n = Number(m[1]);
  if (!Number.isFinite(n)) return null;
  switch (m[2]) {
    case "turn":
      return n * 360;
    case "rad":
      return (n * 180) / Math.PI;
    case "grad":
      return n * 0.9;
    case "deg":
      return n;
    default:
      return n === 0 ? 0 : null; // only zero may be unitless
  }
}

function parseLength(value: string, warn: (message: string) => void): number | null {
  const m = /^(-?[\d.]+)(px|%|em|rem)?$/.exec(value.trim());
  if (!m) return null;
  const n = Number(m[1]);
  if (!Number.isFinite(n)) return null;
  if (m[2] === "px" || (m[2] === undefined && n === 0)) return n;
  if (m[2] === "em" || m[2] === "rem") {
    warn(`${m[2]} lengths were converted at 16px each`);
    return n * 16;
  }
  warn(`percentage translations aren't supported; ${value.trim()} was ignored`);
  return null;
}

/** Applies a CSS transform value to a partial set of properties. */
function applyTransform(value: string, into: Partial<Props>, warn: (message: string) => void): void {
  if (value.trim() === "none") {
    Object.assign(into, { x: 0, y: 0, rotate: 0, scale: 1 });
    return;
  }
  for (const m of value.matchAll(/([a-zA-Z0-9]+)\(([^)]*)\)/g)) {
    const fn = m[1]!.toLowerCase();
    const args = m[2]!.split(/\s*,\s*|\s+/).filter(Boolean);
    const length = (i: number) => (args[i] === undefined ? null : parseLength(args[i]!, warn));
    switch (fn) {
      case "translate":
      case "translate3d": {
        const x = length(0);
        const y = args.length > 1 ? length(1) : 0;
        if (x !== null) into.x = x;
        if (y !== null) into.y = y;
        if (fn === "translate3d" && args[2] !== undefined && parseLength(args[2], warn) !== 0) {
          warn("translate3d's z value was ignored");
        }
        break;
      }
      case "translatex": {
        const x = length(0);
        if (x !== null) into.x = x;
        break;
      }
      case "translatey": {
        const y = length(0);
        if (y !== null) into.y = y;
        break;
      }
      case "rotate":
      case "rotatez": {
        const angle = args[0] === undefined ? null : parseAngle(args[0]);
        if (angle !== null) into.rotate = angle;
        else warn(`couldn't read the angle in ${m[0]}`);
        break;
      }
      case "scale": {
        const sx = Number(args[0]);
        const sy = args[1] === undefined ? sx : Number(args[1]);
        if (Number.isFinite(sx)) into.scale = sx;
        if (Number.isFinite(sy) && sy !== sx) warn(`${m[0]} scales unevenly; only the x scale was kept`);
        break;
      }
      default:
        warn(`transform function ${fn}() isn't supported and was ignored`);
    }
  }
}

/** Finds the body of a block opening at `open` (the index of "{"), honouring nesting. */
function blockBody(css: string, open: number): { body: string; end: number } | null {
  let depth = 0;
  for (let i = open; i < css.length; i++) {
    if (css[i] === "{") depth++;
    else if (css[i] === "}") {
      depth--;
      if (depth === 0) return { body: css.slice(open + 1, i), end: i + 1 };
    }
  }
  return null;
}

function declarations(body: string): [string, string][] {
  return body
    .split(";")
    .map((d) => d.trim())
    .filter(Boolean)
    .map((d) => {
      const colon = d.indexOf(":");
      return colon === -1 ? ["", ""] : [d.slice(0, colon).trim().toLowerCase(), d.slice(colon + 1).trim()];
    })
    .filter((pair): pair is [string, string] => pair[0] !== "");
}

const DIRECTIONS: Direction[] = ["normal", "reverse", "alternate", "alternate-reverse"];
const FILLS: FillMode[] = ["none", "forwards", "backwards", "both"];

/** Reads the animation shorthand and longhands from the element's rule. */
function applyAnimationDeclarations(decls: [string, string][], into: Animation, warn: (message: string) => void): void {
  const time = (v: string) => {
    const m = /^(-?[\d.]+)(ms|s)$/.exec(v.trim());
    return m ? Number(m[1]) * (m[2] === "s" ? 1000 : 1) : null;
  };
  for (const [prop, value] of decls) {
    if (prop === "animation") {
      // Tokenise, keeping function calls like cubic-bezier(...) whole.
      const tokens = value.match(/[a-zA-Z-]+\([^)]*\)|[^\s]+/g) ?? [];
      let times = 0;
      for (const token of tokens) {
        const t = time(token);
        const easing = parseEasing(token);
        if (t !== null) {
          if (times === 0) into.duration = t;
          else into.delay = t;
          times++;
        } else if (easing !== null) into.easing = easing;
        else if (token === "infinite") into.iterations = "infinite";
        else if (/^[\d.]+$/.test(token)) into.iterations = Number(token);
        else if ((DIRECTIONS as string[]).includes(token)) into.direction = token as Direction;
        else if ((FILLS as string[]).includes(token)) into.fill = token as FillMode;
        else if (token === "running" || token === "paused") continue;
      }
    } else if (prop === "animation-duration") into.duration = time(value) ?? into.duration;
    else if (prop === "animation-delay") into.delay = time(value) ?? into.delay;
    else if (prop === "animation-timing-function") into.easing = parseEasing(value) ?? into.easing;
    else if (prop === "animation-iteration-count") {
      into.iterations = value === "infinite" ? "infinite" : Number(value) || into.iterations;
    } else if (prop === "animation-direction" && (DIRECTIONS as string[]).includes(value)) {
      into.direction = value as Direction;
    } else if (prop === "animation-fill-mode" && (FILLS as string[]).includes(value)) {
      into.fill = value as FillMode;
    } else if (prop.startsWith("animation") && prop !== "animation-name") {
      warn(`${prop} isn't supported and was ignored`);
    }
  }
}

/** Applies one declaration to a partial set of properties; returns false if it isn't supported. */
function applyDeclaration(prop: string, value: string, into: Partial<Props>, warn: (message: string) => void): boolean {
  switch (prop) {
    case "transform":
      applyTransform(value, into, warn);
      return true;
    case "opacity": {
      const n = value.endsWith("%") ? Number(value.slice(0, -1)) / 100 : Number(value);
      if (Number.isFinite(n)) into.opacity = n;
      return true;
    }
    case "background":
    case "background-color": {
      const color = parseColor(value, warn);
      if (color !== null) into.color = color;
      else warn(`couldn't read the colour "${value}"`);
      return true;
    }
    case "border-radius": {
      const first = value.split(/\s+/)[0] ?? "";
      const m = /^([\d.]+)(%|px)?$/.exec(first);
      if (m && (m[2] === "%" || Number(m[1]) === 0)) into.radius = Number(m[1]);
      else if (m) {
        warn("border-radius in px was converted assuming a 96px box");
        into.radius = Math.min(50, (Number(m[1]) / 96) * 100);
      }
      return true;
    }
    default:
      return false;
  }
}

/**
 * Reads the first @keyframes rule in a piece of CSS, plus the animation
 * settings and base values from the rule that uses it. Unsupported
 * properties are skipped with a warning rather than failing the import.
 */
export function parseKeyframesCss(input: string): ParseResult {
  const warnings = new Set<string>();
  const warn = (message: string) => warnings.add(message);
  const css = input.replace(/\/\*[\s\S]*?\*\//g, "");

  const header = /@(?:-webkit-)?keyframes\s+([^\s{]+)\s*\{/.exec(css);
  if (header === null) return { animation: null, warnings: [], error: "No @keyframes rule found" };
  const block = blockBody(css, header.index + header[0].length - 1);
  if (block === null) return { animation: null, warnings: [], error: "The @keyframes rule isn't closed" };
  const name = header[1]!.replace(/^["']|["']$/g, "");

  // Keyframes, merging repeated offsets the way CSS does (later wins).
  const byOffset = new Map<number, { props: Partial<Props>; easing: Easing | null }>();
  for (const m of block.body.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const offsets = m[1]!.split(",").map((s) => {
      const sel = s.trim().toLowerCase();
      if (sel === "from") return 0;
      if (sel === "to") return 100;
      const pct = /^([\d.]+)%$/.exec(sel);
      return pct && Number(pct[1]) <= 100 ? Number(pct[1]) : null;
    });
    if (offsets.some((o) => o === null)) {
      warn(`skipped keyframe selector "${m[1]!.trim()}"`);
      continue;
    }
    for (const offset of offsets as number[]) {
      const entry = byOffset.get(offset) ?? { props: {}, easing: null };
      for (const [prop, value] of declarations(m[2]!)) {
        if (prop === "animation-timing-function") {
          entry.easing = parseEasing(value);
          if (entry.easing === null) warn(`couldn't read the easing "${value}"`);
        } else if (!applyDeclaration(prop, value, entry.props, warn)) {
          warn(`${prop} isn't supported and was ignored`);
        }
      }
      byOffset.set(offset, entry);
    }
  }
  if (byOffset.size === 0) return { animation: null, warnings: [...warnings], error: "The @keyframes rule is empty" };

  // The element's rule: the one whose animation names this keyframes rule.
  const animation = { ...defaultAnimation(), name, delay: 0 };
  const base: Partial<Props> = {};
  const rest = css.slice(0, header.index) + css.slice(block.end);
  const withoutAtRules = rest.replace(/@[^{;]+\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g, "");
  const rules = [...withoutAtRules.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => declarations(m[2]!));
  const owner =
    rules.find((decls) =>
      decls.some(([p, v]) => (p === "animation" || p === "animation-name") && v.split(/[\s,]+/).includes(name)),
    ) ?? (rules.length === 1 ? rules[0] : undefined);
  if (owner !== undefined) {
    applyAnimationDeclarations(owner, animation, warn);
    for (const [prop, value] of owner) applyDeclaration(prop, value, base, () => {});
  }
  const baseProps: Props = { ...DEFAULT_PROPS, ...base };

  // CSS fills in a missing 0% or 100% keyframe from the element's own values.
  for (const end of [0, 100]) if (!byOffset.has(end)) byOffset.set(end, { props: {}, easing: null });
  const offsets = [...byOffset.keys()].sort((a, b) => a - b);
  const entries = offsets.map((offset) => ({ offset, ...byOffset.get(offset)! }));

  // A property missing from a keyframe is interpolated from its neighbours.
  for (const prop of Object.keys(DEFAULT_PROPS) as (keyof Props)[]) {
    for (const endIndex of [0, entries.length - 1]) {
      const entry = entries[endIndex]!;
      if (entry.props[prop] === undefined) (entry.props as Record<string, unknown>)[prop] = baseProps[prop];
    }
    for (let i = 1; i < entries.length - 1; i++) {
      if (entries[i]!.props[prop] !== undefined) continue;
      let before = i - 1;
      while (entries[before]!.props[prop] === undefined) before--;
      let after = i + 1;
      while (entries[after]!.props[prop] === undefined) after++;
      const a = entries[before]!;
      const b = entries[after]!;
      const t = (entries[i]!.offset - a.offset) / (b.offset - a.offset);
      (entries[i]!.props as Record<string, unknown>)[prop] =
        prop === "color"
          ? mixColor(a.props.color!, b.props.color!, t)
          : Math.round(((a.props[prop] as number) + ((b.props[prop] as number) - (a.props[prop] as number)) * t) * 100) / 100;
    }
  }

  animation.keyframes = entries.map((e) => ({ id: newId(), offset: e.offset, props: e.props as Props, easing: e.easing }));
  return { animation: sanitize(animation), warnings: [...warnings] };
}

