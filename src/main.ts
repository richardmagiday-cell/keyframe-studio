import "./style.css";
import {
  addKeyframe,
  moveKeyframe,
  RANGES,
  removeKeyframe,
  sanitize,
  updateKeyframe,
  type Animation as Anim,
  type Direction,
  type FillMode,
  type Keyframe,
  type Props,
} from "./model/animation.ts";
import { generateCss, parseKeyframesCss } from "./model/css.ts";
import { formatEasing, KEYWORDS, parseEasing, type Easing, type StepPosition } from "./model/easing.ts";
import { History } from "./model/history.ts";
import { loadPreset, PRESETS } from "./model/presets.ts";
import { decodeAnimation, encodeAnimation } from "./model/share.ts";
import { BezierEditor } from "./ui/bezier-editor.ts";
import { Timeline } from "./ui/timeline.ts";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

// ------------------------------------------------------------------ state

const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
const shared = location.hash.startsWith("#a=") ? decodeAnimation(location.hash.slice(3)) : null;
const history = new History<Anim>(shared ?? loadPreset("bounce"));
let selectedId = history.current.keyframes[0]!.id;
let easingTarget: "animation" | "keyframe" = "animation";
let playing = !reducedMotion;
let playhead = 0;

const anim = () => history.current;
const selected = (): Keyframe => anim().keyframes.find((k) => k.id === selectedId) ?? anim().keyframes[0]!;

function commit(next: Anim, coalesceKey?: string): void {
  if (next === anim()) return;
  history.push(next, coalesceKey);
  update();
}

// ------------------------------------------------------------------ preview

const box = document.querySelector<HTMLElement>("#stage .box")!;
const liveStyle = document.createElement("style");
document.head.append(liveStyle);

/** The CSSAnimation the browser created for the preview box, if it is running. */
const running = (): globalThis.Animation | undefined => box.getAnimations()[0];

/** Restarts the CSS animation from the beginning (needed after a finite one ends). */
function restart(): void {
  box.style.animationName = "none";
  void box.offsetWidth; // force a style flush so the next change starts a new animation
  box.style.animationName = "";
}

/** Shows the frame at keyframe offset `offset` (0-100) and pauses there. */
function seek(offset: number): void {
  const a = anim();
  let cssAnimation = running();
  if (cssAnimation === undefined) {
    restart();
    cssAnimation = running();
  }
  if (cssAnimation === undefined) return;
  cssAnimation.pause();
  const reversedFirst = a.direction === "reverse" || a.direction === "alternate-reverse";
  // Stay just inside the first iteration so a single-run animation doesn't finish.
  const progress = Math.min(offset / 100, 0.9999);
  cssAnimation.currentTime = a.delay + (reversedFirst ? 1 - progress : progress) * a.duration;
  playhead = offset;
  timeline.setPlayhead(offset);
  updateTimeLabel(cssAnimation);
}

function applyPlayback(): void {
  const cssAnimation = running();
  if (cssAnimation === undefined) return;
  cssAnimation.playbackRate = Number($<HTMLSelectElement>("speed").value);
  if (playing) {
    if (cssAnimation.playState !== "running") cssAnimation.play();
  } else {
    seek(playhead);
  }
}

function setPlaying(next: boolean): void {
  playing = next;
  $("play").textContent = playing ? "Pause" : "Play";
  if (playing) {
    const cssAnimation = running();
    if (cssAnimation === undefined || cssAnimation.playState === "finished") restart();
    else cssAnimation.play();
    applyPlayback();
  } else {
    running()?.pause();
  }
}

function updateTimeLabel(cssAnimation: globalThis.Animation): void {
  const timing = cssAnimation.effect?.getComputedTiming();
  if (!timing || timing.progress === null || timing.progress === undefined) {
    $("time").textContent = timing?.localTime != null && Number(timing.localTime) < anim().delay ? "waiting for delay" : "finished";
    return;
  }
  const iteration = (timing.currentIteration ?? 0) + 1;
  $("time").textContent = `${(timing.progress * 100).toFixed(0).padStart(3, " ")}% · iteration ${iteration}`;
}

// The playhead follows the running animation.
function tick(): void {
  const cssAnimation = running();
  if (playing && cssAnimation !== undefined) {
    const progress = cssAnimation.effect?.getComputedTiming().progress;
    if (progress !== null && progress !== undefined) {
      playhead = progress * 100;
      timeline.setPlayhead(playhead);
    }
    updateTimeLabel(cssAnimation);
  } else if (playing && cssAnimation === undefined) {
    $("time").textContent = "finished";
  }
  requestAnimationFrame(tick);
}

// ------------------------------------------------------------------ timeline

const timeline = new Timeline($("timeline"), {
  select(id) {
    selectedId = id;
    update();
    if (!playing) seek(selected().offset);
  },
  move(id, offset, committed) {
    const next = moveKeyframe(anim(), id, offset);
    if (next === anim() && committed) toast(`There's already a keyframe at ${Math.round(offset)}%`);
    commit(next, `move:${id}`);
  },
  add(offset) {
    const { animation, id } = addKeyframe(anim(), offset);
    if (id === null) {
      toast("There's already a keyframe there");
      return;
    }
    selectedId = id;
    commit(animation);
    timeline.focus(id);
  },
  remove(id) {
    removeSelected(id);
  },
  scrub(offset) {
    setPlaying(false);
    seek(offset);
  },
});

function removeSelected(id = selectedId): void {
  if (anim().keyframes.length <= 2) {
    toast("An animation needs at least two keyframes");
    return;
  }
  const index = anim().keyframes.findIndex((k) => k.id === id);
  const next = removeKeyframe(anim(), id);
  selectedId = next.keyframes[Math.max(0, index - 1)]!.id;
  commit(next);
  timeline.focus(selectedId);
}

$("add-keyframe").addEventListener("click", () => {
  const { animation, id } = addKeyframe(anim(), playhead);
  if (id === null) {
    toast("There's already a keyframe at the playhead");
    return;
  }
  selectedId = id;
  commit(animation);
});
$("remove-keyframe").addEventListener("click", () => removeSelected());

// ------------------------------------------------------------------ keyframe inspector

const PROP_LABELS: Record<Exclude<keyof Props, "color">, string> = {
  x: "Move X",
  y: "Move Y",
  rotate: "Rotate",
  scale: "Scale",
  opacity: "Opacity",
  radius: "Corners",
};

const propInputs = new Map<string, { range: HTMLInputElement; number: HTMLInputElement }>();
for (const [prop, label] of Object.entries(PROP_LABELS) as [Exclude<keyof Props, "color">, string][]) {
  const range = RANGES[prop];
  const row = document.createElement("div");
  row.className = "prop-row";
  const name = document.createElement("span");
  name.id = `label-${prop}`;
  name.textContent = range.unit ? `${label} (${range.unit})` : label;
  const slider = document.createElement("input");
  const number = document.createElement("input");
  for (const input of [slider, number]) {
    input.min = String(range.min);
    input.max = String(range.max);
    input.step = String(range.step);
    input.setAttribute("aria-labelledby", name.id);
  }
  slider.type = "range";
  number.type = "number";
  const set = (value: number, committed: boolean) => {
    if (!Number.isFinite(value)) return;
    const clamped = Math.min(range.max, Math.max(range.min, value));
    commit(updateKeyframe(anim(), selectedId, { props: { [prop]: clamped } as Partial<Props> as Props }), committed ? undefined : `prop:${selectedId}:${prop}`);
  };
  slider.addEventListener("input", () => set(slider.valueAsNumber, false));
  number.addEventListener("change", () => set(number.valueAsNumber, true));
  row.append(name, slider, number);
  $("prop-fields").append(row);
  propInputs.set(prop, { range: slider, number });
}

$<HTMLInputElement>("kf-color").addEventListener("input", (e) => {
  const color = (e.target as HTMLInputElement).value;
  commit(updateKeyframe(anim(), selectedId, { props: { color } as Props }), `color:${selectedId}`);
});

$<HTMLInputElement>("kf-offset").addEventListener("change", (e) => {
  const value = (e.target as HTMLInputElement).valueAsNumber;
  if (!Number.isFinite(value)) return;
  const next = moveKeyframe(anim(), selectedId, value);
  if (next === anim()) toast(`There's already a keyframe at ${value}%`);
  commit(next);
  update();
});

// ------------------------------------------------------------------ easing

const NAMED_CURVES: { label: string; css: string }[] = [
  ...KEYWORDS.map((k) => ({ label: k, css: k })),
  { label: "ease-out-cubic", css: "cubic-bezier(0.33, 1, 0.68, 1)" },
  { label: "ease-in-out-cubic", css: "cubic-bezier(0.65, 0, 0.35, 1)" },
  { label: "ease-in-back", css: "cubic-bezier(0.36, 0, 0.66, -0.56)" },
  { label: "ease-out-back", css: "cubic-bezier(0.34, 1.56, 0.64, 1)" },
  { label: "ease-in-out-back", css: "cubic-bezier(0.68, -0.6, 0.32, 1.6)" },
  { label: "steps", css: "steps(4)" },
];

const easingSelect = $<HTMLSelectElement>("easing-preset");
easingSelect.append(
  ...NAMED_CURVES.map((c) => new Option(c.label, c.css)),
  new Option("custom curve", "custom"),
);

const currentEasing = (): Easing =>
  easingTarget === "animation" ? anim().easing : (selected().easing ?? anim().easing);

function setEasing(easing: Easing, committed: boolean): void {
  const key = committed ? undefined : `easing:${easingTarget}:${selectedId}`;
  if (easingTarget === "animation") commit({ ...anim(), easing }, key);
  else commit(updateKeyframe(anim(), selectedId, { easing }), key);
}

const bezier = new BezierEditor((easing, committed) => setEasing(easing, committed));
$("bezier-host").append(bezier.element);

easingSelect.addEventListener("change", () => {
  if (easingSelect.value === "custom") return;
  const easing = parseEasing(easingSelect.value);
  if (easing) setEasing(easing, true);
});

document.querySelectorAll<HTMLInputElement>('input[name="easing-target"]').forEach((radio) => {
  radio.addEventListener("change", () => {
    easingTarget = radio.value as typeof easingTarget;
    update();
  });
});

$<HTMLInputElement>("kf-inherit").addEventListener("change", (e) => {
  const inherit = (e.target as HTMLInputElement).checked;
  commit(updateKeyframe(anim(), selectedId, { easing: inherit ? null : anim().easing }));
});

function setSteps(): void {
  const count = Math.max(1, Math.min(60, Math.round($<HTMLInputElement>("steps-count").valueAsNumber || 1)));
  const position = $<HTMLSelectElement>("steps-position").value as StepPosition;
  setEasing({ kind: "steps", count: position === "jump-none" ? Math.max(2, count) : count, position }, true);
}
$("steps-count").addEventListener("change", setSteps);
$("steps-position").addEventListener("change", setSteps);

// ------------------------------------------------------------------ animation settings

function bindNumber(id: string, apply: (value: number) => Anim): void {
  $<HTMLInputElement>(id).addEventListener("change", (e) => {
    const value = (e.target as HTMLInputElement).valueAsNumber;
    if (Number.isFinite(value)) commit(sanitize(apply(value)));
    else update();
  });
}
bindNumber("anim-duration", (duration) => ({ ...anim(), duration }));
bindNumber("anim-delay", (delay) => ({ ...anim(), delay }));
bindNumber("anim-iterations", (iterations) => ({ ...anim(), iterations }));

$<HTMLInputElement>("anim-infinite").addEventListener("change", (e) => {
  const forever = (e.target as HTMLInputElement).checked;
  commit({ ...anim(), iterations: forever ? "infinite" : 1 });
  if (!forever) setPlaying(true); // restart so the finite run is visible
});
$<HTMLInputElement>("anim-name").addEventListener("change", (e) => {
  commit(sanitize({ ...anim(), name: (e.target as HTMLInputElement).value }));
});
$<HTMLSelectElement>("anim-direction").addEventListener("change", (e) => {
  commit({ ...anim(), direction: (e.target as HTMLSelectElement).value as Direction });
});
$<HTMLSelectElement>("anim-fill").addEventListener("change", (e) => {
  commit({ ...anim(), fill: (e.target as HTMLSelectElement).value as FillMode });
});

// ------------------------------------------------------------------ rendering

/** Sets an input's value unless the user is typing in it. */
function setValue(el: HTMLInputElement | HTMLSelectElement, value: string): void {
  if (document.activeElement !== el || el.type === "range") el.value = value;
}

let hashTimer: ReturnType<typeof setTimeout> | undefined;

function update(): void {
  const a = anim();
  if (!a.keyframes.some((k) => k.id === selectedId)) selectedId = a.keyframes[0]!.id;
  const k = selected();

  liveStyle.textContent = generateCss(a, { selector: "#stage .box", reducedMotion: false });
  applyPlayback();
  timeline.render(a.keyframes, selectedId);

  // keyframe
  $("kf-title").textContent = `at ${k.offset}%`;
  setValue($<HTMLInputElement>("kf-offset"), String(k.offset));
  for (const [prop, inputs] of propInputs) {
    const value = String(k.props[prop as keyof Props]);
    setValue(inputs.range, value);
    setValue(inputs.number, value);
  }
  setValue($<HTMLInputElement>("kf-color"), k.props.color);
  $<HTMLButtonElement>("remove-keyframe").disabled = a.keyframes.length <= 2;

  // easing
  const isLast = k.id === a.keyframes.at(-1)!.id;
  const keyframeTarget = easingTarget === "keyframe";
  $("inherit-row").hidden = !keyframeTarget;
  $<HTMLInputElement>("kf-inherit").checked = k.easing === null;
  $<HTMLInputElement>("kf-inherit").disabled = isLast;
  const easing = currentEasing();
  const editable = !keyframeTarget || (k.easing !== null && !isLast);
  easingSelect.disabled = !editable;
  bezier.element.classList.toggle("disabled", !editable);
  bezier.element.style.pointerEvents = editable ? "" : "none";
  bezier.element.style.opacity = editable ? "" : "0.5";
  bezier.set(easing);
  const css = formatEasing(easing);
  const named = NAMED_CURVES.find((c) => c.css === css || (easing.kind === "steps" && c.label === "steps"));
  easingSelect.value = named ? named.css : "custom";
  $("steps-controls").hidden = easing.kind !== "steps" || !editable;
  if (easing.kind === "steps") {
    setValue($<HTMLInputElement>("steps-count"), String(easing.count));
    setValue($<HTMLSelectElement>("steps-position"), easing.position);
  }
  $("easing-css").textContent = keyframeTarget && isLast ? "The last keyframe has no segment after it" : css;

  // animation
  setValue($<HTMLInputElement>("anim-name"), a.name);
  setValue($<HTMLInputElement>("anim-duration"), String(a.duration));
  setValue($<HTMLInputElement>("anim-delay"), String(a.delay));
  $<HTMLInputElement>("anim-infinite").checked = a.iterations === "infinite";
  $<HTMLInputElement>("anim-iterations").disabled = a.iterations === "infinite";
  setValue($<HTMLInputElement>("anim-iterations"), a.iterations === "infinite" ? "" : String(a.iterations));
  setValue($<HTMLSelectElement>("anim-direction"), a.direction);
  setValue($<HTMLSelectElement>("anim-fill"), a.fill);

  $("css-output").textContent = generateCss(a);
  $<HTMLButtonElement>("undo").disabled = !history.canUndo;
  $<HTMLButtonElement>("redo").disabled = !history.canRedo;

  clearTimeout(hashTimer);
  hashTimer = setTimeout(writeHash, 300);
}

function writeHash(): void {
  window.history.replaceState(null, "", `#a=${encodeAnimation(anim())}`);
}

// ------------------------------------------------------------------ toolbar

const presetSelect = $<HTMLSelectElement>("preset");
presetSelect.append(new Option("a preset…", ""), ...PRESETS.map((p) => new Option(p.label, p.id)));
presetSelect.addEventListener("change", () => {
  if (presetSelect.value === "") return;
  const next = loadPreset(presetSelect.value);
  selectedId = next.keyframes[0]!.id;
  commit(next);
  presetSelect.value = "";
  setPlaying(true);
});

function undo(): void {
  history.undo();
  update();
}
function redo(): void {
  history.redo();
  update();
}
$("undo").addEventListener("click", undo);
$("redo").addEventListener("click", redo);

document.addEventListener("keydown", (e) => {
  const target = e.target as HTMLElement;
  const typing = target.matches("input[type=text], input[type=number], textarea");
  if ((e.ctrlKey || e.metaKey) && !typing) {
    const key = e.key.toLowerCase();
    if (key === "z" && !e.shiftKey) {
      e.preventDefault();
      undo();
    } else if ((key === "z" && e.shiftKey) || key === "y") {
      e.preventDefault();
      redo();
    }
  } else if (e.key === " " && target === document.body) {
    e.preventDefault();
    setPlaying(!playing);
  }
});

$("play").addEventListener("click", () => setPlaying(!playing));
$("speed").addEventListener("change", applyPlayback);

$("copy-css").addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(generateCss(anim()));
    toast("CSS copied");
  } catch {
    toast("Couldn't copy: the browser blocked clipboard access");
  }
});

$("share").addEventListener("click", async () => {
  writeHash();
  try {
    await navigator.clipboard.writeText(location.href);
    toast("Link copied. It contains the whole animation; nothing is stored on a server.");
  } catch {
    toast("Couldn't copy: the browser blocked clipboard access");
  }
});

// ------------------------------------------------------------------ import

const dialog = $<HTMLDialogElement>("import-dialog");
$("import-open").addEventListener("click", () => {
  $("import-error").hidden = true;
  dialog.showModal();
  $("import-text").focus();
});
$("import-cancel").addEventListener("click", () => dialog.close());
$("import-form").addEventListener("submit", (e) => {
  const result = parseKeyframesCss($<HTMLTextAreaElement>("import-text").value);
  if (result.animation === null) {
    e.preventDefault();
    $("import-error").textContent = result.error ?? "Couldn't read that CSS";
    $("import-error").hidden = false;
    return;
  }
  selectedId = result.animation.keyframes[0]!.id;
  commit(result.animation);
  setPlaying(true);
  toast(
    result.warnings.length === 0
      ? `Imported "${result.animation.name}"`
      : `Imported with ${result.warnings.length} note${result.warnings.length > 1 ? "s" : ""}: ${result.warnings.join("; ")}`,
  );
});

// ------------------------------------------------------------------ toast

let toastTimer: ReturnType<typeof setTimeout> | undefined;
function toast(message: string): void {
  const el = $("toast");
  el.textContent = message;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (el.hidden = true), Math.max(2500, message.length * 60));
}

// ------------------------------------------------------------------ start

if (location.hash.startsWith("#a=") && shared === null) toast("That share link is damaged, so a preset was loaded instead");
$("motion-note").hidden = !reducedMotion;
update();
setPlaying(playing);
if (!playing) seek(0);
requestAnimationFrame(tick);
