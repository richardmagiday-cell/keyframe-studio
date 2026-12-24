import type { Animation } from "./animation.ts";
import { parseKeyframesCss } from "./css.ts";

// Starting points, written as ordinary CSS and loaded through the same
// importer users paste into, so every preset also exercises the parser.

export interface Preset {
  id: string;
  label: string;
  css: string;
}

export const PRESETS: Preset[] = [
  {
    id: "bounce",
    label: "Bounce",
    css: `@keyframes bounce {
  0% { transform: translateY(0px); animation-timing-function: cubic-bezier(0.33, 1, 0.68, 1); }
  45% { transform: translateY(-90px); animation-timing-function: cubic-bezier(0.32, 0, 0.67, 0); }
  90% { transform: translateY(0px); }
  100% { transform: translateY(0px); }
}
.box { animation: bounce 900ms linear infinite; }`,
  },
  {
    id: "pulse",
    label: "Pulse",
    css: `@keyframes pulse {
  0% { transform: scale(1); opacity: 1; }
  50% { transform: scale(1.15); opacity: 0.75; }
  100% { transform: scale(1); opacity: 1; }
}
.box { animation: pulse 1200ms ease-in-out infinite; }`,
  },
  {
    id: "shake",
    label: "Shake",
    css: `@keyframes shake {
  0% { transform: translateX(0px); }
  10% { transform: translateX(-12px); }
  20% { transform: translateX(12px); }
  30% { transform: translateX(-12px); }
  40% { transform: translateX(12px); }
  50% { transform: translateX(-6px); }
  60% { transform: translateX(0px); }
  100% { transform: translateX(0px); }
}
.box { animation: shake 1000ms ease-in-out infinite; }`,
  },
  {
    id: "spin",
    label: "Spin",
    css: `@keyframes spin {
  from { transform: rotate(0deg); }
  to { transform: rotate(1turn); }
}
.box { animation: spin 1200ms linear infinite; }`,
  },
  {
    id: "fade-in-up",
    label: "Fade in up",
    css: `@keyframes fade-in-up {
  from { opacity: 0; transform: translateY(48px); }
  to { opacity: 1; transform: translateY(0px); }
}
.box { animation: fade-in-up 700ms ease-out infinite alternate both; }`,
  },
  {
    id: "heartbeat",
    label: "Heartbeat",
    css: `@keyframes heartbeat {
  0% { transform: scale(1); }
  14% { transform: scale(1.25); }
  28% { transform: scale(1); }
  42% { transform: scale(1.25); }
  70% { transform: scale(1); }
  100% { transform: scale(1); }
}
.box { background-color: #e0405a; animation: heartbeat 1300ms ease-in-out infinite; }`,
  },
  {
    id: "wobble",
    label: "Wobble",
    css: `@keyframes wobble {
  0% { transform: translateX(0px) rotate(0deg); }
  15% { transform: translateX(-40px) rotate(-8deg); }
  30% { transform: translateX(30px) rotate(6deg); }
  45% { transform: translateX(-20px) rotate(-4deg); }
  60% { transform: translateX(10px) rotate(2deg); }
  75% { transform: translateX(0px) rotate(0deg); }
  100% { transform: translateX(0px) rotate(0deg); }
}
.box { animation: wobble 1400ms ease-in-out infinite; }`,
  },
  {
    id: "morph",
    label: "Morph",
    css: `@keyframes morph {
  0% { border-radius: 8%; transform: rotate(0deg); background-color: #257de0; }
  50% { border-radius: 50%; transform: rotate(180deg); background-color: #e0732f; }
  100% { border-radius: 8%; transform: rotate(360deg); background-color: #257de0; }
}
.box { animation: morph 3000ms ease-in-out infinite; }`,
  },
  {
    id: "steps",
    label: "Steps",
    css: `@keyframes steps {
  from { transform: translateX(-150px); }
  to { transform: translateX(150px); }
}
.box { animation: steps 2000ms steps(6, end) infinite alternate; }`,
  },
];

export function loadPreset(id: string): Animation {
  const preset = PRESETS.find((p) => p.id === id);
  if (preset === undefined) throw new Error(`Unknown preset ${id}`);
  const { animation, error } = parseKeyframesCss(preset.css);
  if (animation === null) throw new Error(`Preset ${id} doesn't parse: ${error}`);
  return animation;
}
