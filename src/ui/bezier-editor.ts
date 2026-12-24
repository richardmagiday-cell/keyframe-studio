import { bezierPoints, evaluate, type Easing } from "../model/easing.ts";

// An SVG editor for cubic-bezier() curves. The square shows progress (x) from
// 0 to 1; there is headroom above and below because y may overshoot, which
// is how "back" curves are made (the standard ones stay within -0.6 to 1.6).
// Each handle can be dragged with a pointer or moved with the arrow keys.

const SIZE = 160;
const PAD = 14;
const Y_MIN = -0.6;
const Y_MAX = 1.6;
const NS = "http://www.w3.org/2000/svg";

const toPx = (x: number, y: number): [number, number] => [
  PAD + x * SIZE,
  PAD + (Y_MAX - y) * SIZE,
];
const fromPx = (px: number, py: number): [number, number] => [
  (px - PAD) / SIZE,
  Y_MAX - (py - PAD) / SIZE,
];
const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));
const round = (n: number) => Math.round(n * 100) / 100;

function svg<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number>): SVGElementTagNameMap[K] {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  return el;
}

export class BezierEditor {
  readonly element: SVGSVGElement;
  private easing: Easing = { kind: "keyword", name: "linear" };
  private readonly curve: SVGPathElement;
  private readonly arms: [SVGLineElement, SVGLineElement];
  private readonly handles: [SVGCircleElement, SVGCircleElement];
  private readonly onChange: (easing: Easing, committed: boolean) => void;

  constructor(onChange: (easing: Easing, committed: boolean) => void) {
    this.onChange = onChange;
    const width = SIZE + PAD * 2;
    const height = (Y_MAX - Y_MIN) * SIZE + PAD * 2;
    this.element = svg("svg", { viewBox: `0 0 ${width} ${height}`, class: "bezier", role: "group" });
    this.element.setAttribute("aria-label", "Easing curve editor");

    const [x0, y0] = toPx(0, 0);
    const [x1, y1] = toPx(1, 1);
    this.element.append(
      svg("rect", { x: x0, y: y1, width: x1 - x0, height: y0 - y1, class: "bezier-unit" }),
      svg("line", { x1: x0, y1: y0, x2: x1, y2: y1, class: "bezier-diagonal" }),
    );
    this.arms = [svg("line", { class: "bezier-arm" }), svg("line", { class: "bezier-arm" })];
    this.curve = svg("path", { class: "bezier-curve" });
    this.handles = [this.makeHandle(0), this.makeHandle(1)];
    this.element.append(...this.arms, this.curve, ...this.handles);
  }

  private makeHandle(index: 0 | 1): SVGCircleElement {
    const handle = svg("circle", { r: 8, class: "bezier-handle", tabindex: 0, role: "slider" });
    handle.setAttribute("aria-label", index === 0 ? "First control point" : "Second control point");

    handle.addEventListener("pointerdown", (e) => {
      if (this.easing.kind === "steps") return;
      handle.setPointerCapture(e.pointerId);
      const move = (ev: PointerEvent) => {
        const point = this.element.createSVGPoint();
        point.x = ev.clientX;
        point.y = ev.clientY;
        const local = point.matrixTransform(this.element.getScreenCTM()!.inverse());
        const [x, y] = fromPx(local.x, local.y);
        this.setPoint(index, x, y, false);
      };
      const up = () => {
        handle.removeEventListener("pointermove", move);
        handle.removeEventListener("pointerup", up);
        handle.removeEventListener("pointercancel", up);
        this.onChange(this.easing, true);
      };
      handle.addEventListener("pointermove", move);
      handle.addEventListener("pointerup", up);
      handle.addEventListener("pointercancel", up);
    });

    handle.addEventListener("keydown", (e) => {
      if (this.easing.kind === "steps") return;
      const step = e.shiftKey ? 0.1 : 0.01;
      const [x1, y1, x2, y2] = bezierPoints(this.easing);
      let [x, y] = index === 0 ? [x1, y1] : [x2, y2];
      if (e.key === "ArrowLeft") x -= step;
      else if (e.key === "ArrowRight") x += step;
      else if (e.key === "ArrowUp") y += step;
      else if (e.key === "ArrowDown") y -= step;
      else return;
      e.preventDefault();
      this.setPoint(index, x, y, true);
    });
    return handle;
  }

  private setPoint(index: 0 | 1, x: number, y: number, committed: boolean): void {
    if (this.easing.kind === "steps") return;
    const points = bezierPoints(this.easing);
    points[index * 2] = round(clamp(x, 0, 1));
    points[index * 2 + 1] = round(clamp(y, Y_MIN, Y_MAX));
    const [x1, y1, x2, y2] = points;
    this.easing = { kind: "bezier", x1, y1, x2, y2 };
    this.draw();
    this.onChange(this.easing, committed);
  }

  set(easing: Easing): void {
    this.easing = easing;
    this.draw();
  }

  private draw(): void {
    // The curve is drawn by sampling, which also works for steps().
    const samples = 120;
    let d = "";
    for (let i = 0; i <= samples; i++) {
      const x = i / samples;
      const [px, py] = toPx(x, evaluate(this.easing, x));
      d += `${i === 0 ? "M" : "L"}${px.toFixed(1)},${py.toFixed(1)}`;
    }
    this.curve.setAttribute("d", d);

    const easing = this.easing;
    for (const el of [...this.handles, ...this.arms]) el.style.display = easing.kind === "steps" ? "none" : "";
    if (easing.kind === "steps") return;
    const [x1, y1, x2, y2] = bezierPoints(easing);
    const ends: [number, number][] = [toPx(0, 0), toPx(1, 1)];
    const controls: [number, number][] = [toPx(x1, y1), toPx(x2, y2)];
    for (const i of [0, 1] as const) {
      const [cx, cy] = controls[i]!;
      const [ex, ey] = ends[i]!;
      this.handles[i].setAttribute("cx", cx.toFixed(1));
      this.handles[i].setAttribute("cy", cy.toFixed(1));
      this.handles[i].setAttribute("aria-valuetext", `x ${i === 0 ? x1 : x2}, y ${i === 0 ? y1 : y2}`);
      Object.entries({ x1: ex, y1: ey, x2: cx, y2: cy }).forEach(([k, v]) => this.arms[i].setAttribute(k, v.toFixed(1)));
    }
  }
}
