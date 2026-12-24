import type { Keyframe } from "../model/animation.ts";

// The 0-100% track with a marker per keyframe and a playhead.
// Markers are buttons: click to select, drag or use arrow keys to move,
// Delete to remove. Double-clicking the track adds a keyframe there.

export interface TimelineEvents {
  select(id: string): void;
  move(id: string, offset: number, committed: boolean): void;
  add(offset: number): void;
  remove(id: string): void;
  scrub(offset: number): void;
}

export class Timeline {
  private readonly track: HTMLElement;
  private readonly playhead: HTMLElement;
  private readonly events: TimelineEvents;
  private markers = new Map<string, HTMLButtonElement>();

  constructor(track: HTMLElement, events: TimelineEvents) {
    this.track = track;
    this.events = events;
    this.playhead = document.createElement("div");
    this.playhead.className = "playhead";
    this.track.append(this.playhead);

    this.track.addEventListener("dblclick", (e) => {
      if ((e.target as HTMLElement).closest(".marker")) return;
      this.events.add(this.offsetAt(e.clientX));
    });
    // Pressing on the empty track scrubs the preview.
    this.track.addEventListener("pointerdown", (e) => {
      if ((e.target as HTMLElement).closest(".marker")) return;
      this.events.scrub(this.offsetAt(e.clientX));
      this.track.setPointerCapture(e.pointerId);
      const move = (ev: PointerEvent) => this.events.scrub(this.offsetAt(ev.clientX));
      const up = () => {
        this.track.removeEventListener("pointermove", move);
        this.track.removeEventListener("pointerup", up);
      };
      this.track.addEventListener("pointermove", move);
      this.track.addEventListener("pointerup", up);
    });
  }

  private offsetAt(clientX: number): number {
    const rect = this.track.getBoundingClientRect();
    return Math.round(Math.min(1, Math.max(0, (clientX - rect.left) / rect.width)) * 1000) / 10;
  }

  setPlayhead(offset: number): void {
    this.playhead.style.left = `${offset}%`;
  }

  render(keyframes: Keyframe[], selectedId: string): void {
    const seen = new Set<string>();
    for (const k of keyframes) {
      seen.add(k.id);
      let marker = this.markers.get(k.id);
      if (marker === undefined) {
        marker = this.createMarker(k.id);
        this.markers.set(k.id, marker);
        this.track.append(marker);
      }
      marker.style.left = `${k.offset}%`;
      marker.style.setProperty("--swatch", k.props.color);
      marker.setAttribute("aria-label", `Keyframe at ${k.offset}%`);
      marker.setAttribute("aria-pressed", String(k.id === selectedId));
      marker.dataset.offset = String(k.offset);
      marker.querySelector(".marker-label")!.textContent = `${k.offset}%`;
    }
    for (const [id, marker] of this.markers) {
      if (!seen.has(id)) {
        marker.remove();
        this.markers.delete(id);
      }
    }
  }

  focus(id: string): void {
    this.markers.get(id)?.focus();
  }

  private createMarker(id: string): HTMLButtonElement {
    const marker = document.createElement("button");
    marker.type = "button";
    marker.className = "marker";
    const label = document.createElement("span");
    label.className = "marker-label";
    marker.append(label);

    marker.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      marker.focus();
      this.events.select(id);
      marker.setPointerCapture(e.pointerId);
      const startX = e.clientX;
      let dragging = false;
      const move = (ev: PointerEvent) => {
        if (!dragging && Math.abs(ev.clientX - startX) < 3) return; // a click, not a drag
        dragging = true;
        this.events.move(id, this.offsetAt(ev.clientX), false);
      };
      const up = (ev: PointerEvent) => {
        marker.removeEventListener("pointermove", move);
        marker.removeEventListener("pointerup", up);
        marker.removeEventListener("pointercancel", up);
        if (dragging) this.events.move(id, this.offsetAt(ev.clientX), true);
      };
      marker.addEventListener("pointermove", move);
      marker.addEventListener("pointerup", up);
      marker.addEventListener("pointercancel", up);
    });

    marker.addEventListener("keydown", (e) => {
      const offset = Number(marker.dataset.offset);
      const step = e.shiftKey ? 10 : 1;
      if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
        e.preventDefault();
        this.events.move(id, offset + (e.key === "ArrowLeft" ? -step : step), true);
      } else if (e.key === "Delete" || e.key === "Backspace") {
        e.preventDefault();
        this.events.remove(id);
      }
    });
    return marker;
  }
}
