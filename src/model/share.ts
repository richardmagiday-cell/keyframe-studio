import { newId, sanitize, type Animation, type Keyframe, type Props } from "./animation.ts";
import { formatEasing, parseEasing, type Easing } from "./easing.ts";

// Share links keep the whole animation in the URL fragment, which never
// reaches a server. Easings are stored as their CSS text so the format stays
// readable and versionable.

const VERSION = 1;

interface Wire {
  v: number;
  n: string;
  d: number;
  dl: number;
  i: number | "infinite";
  dir: Animation["direction"];
  f: Animation["fill"];
  e: string;
  k: [offset: number, props: Props, easing: string | null][];
}

function toBase64Url(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(encoded: string): string {
  const binary = atob(encoded.replace(/-/g, "+").replace(/_/g, "/"));
  return new TextDecoder().decode(Uint8Array.from(binary, (c) => c.charCodeAt(0)));
}

export function encodeAnimation(a: Animation): string {
  const wire: Wire = {
    v: VERSION,
    n: a.name,
    d: a.duration,
    dl: a.delay,
    i: a.iterations,
    dir: a.direction,
    f: a.fill,
    e: formatEasing(a.easing),
    k: a.keyframes.map((k) => [k.offset, k.props, k.easing === null ? null : formatEasing(k.easing)]),
  };
  return toBase64Url(JSON.stringify(wire));
}

const isNumber = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

function readProps(raw: unknown): Props | null {
  if (typeof raw !== "object" || raw === null) return null;
  const p = raw as Record<string, unknown>;
  const keys = ["x", "y", "rotate", "scale", "opacity", "radius"] as const;
  if (!keys.every((k) => isNumber(p[k])) || typeof p.color !== "string") return null;
  return {
    x: p.x as number,
    y: p.y as number,
    rotate: p.rotate as number,
    scale: p.scale as number,
    opacity: p.opacity as number,
    radius: p.radius as number,
    color: p.color,
  };
}

/** Decodes a share link payload; null if it is damaged or from an unknown version. */
export function decodeAnimation(encoded: string): Animation | null {
  let wire: Partial<Wire>;
  try {
    wire = JSON.parse(fromBase64Url(encoded)) as Partial<Wire>;
  } catch {
    return null;
  }
  if (wire.v !== VERSION || !Array.isArray(wire.k) || wire.k.length < 2) return null;
  if (typeof wire.n !== "string" || !isNumber(wire.d) || !isNumber(wire.dl)) return null;
  if (!(wire.i === "infinite" || isNumber(wire.i))) return null;
  if (!["normal", "reverse", "alternate", "alternate-reverse"].includes(wire.dir as string)) return null;
  if (!["none", "forwards", "backwards", "both"].includes(wire.f as string)) return null;
  const easing = typeof wire.e === "string" ? parseEasing(wire.e) : null;
  if (easing === null) return null;

  const keyframes: Keyframe[] = [];
  for (const entry of wire.k) {
    if (!Array.isArray(entry) || !isNumber(entry[0])) return null;
    const props = readProps(entry[1]);
    if (props === null) return null;
    let kfEasing: Easing | null = null;
    if (entry[2] !== null) {
      kfEasing = typeof entry[2] === "string" ? parseEasing(entry[2]) : null;
      if (kfEasing === null) return null;
    }
    keyframes.push({ id: newId(), offset: entry[0], props, easing: kfEasing });
  }
  return sanitize({
    name: wire.n,
    duration: wire.d,
    delay: wire.dl,
    iterations: wire.i,
    direction: wire.dir!,
    fill: wire.f!,
    easing,
    keyframes,
  });
}
