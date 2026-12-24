/**
 * Undo/redo over immutable snapshots. Rapid changes to the same thing (a
 * slider being dragged) can share one undo step by passing the same
 * `coalesceKey` within `windowMs`.
 */
export class History<T> {
  private past: T[] = [];
  private future: T[] = [];
  private lastKey: string | null = null;
  private lastAt = 0;
  private readonly limit: number;
  private readonly windowMs: number;
  private readonly now: () => number;
  current: T;

  constructor(initial: T, options: { limit?: number; windowMs?: number; now?: () => number } = {}) {
    this.current = initial;
    this.limit = options.limit ?? 200;
    this.windowMs = options.windowMs ?? 800;
    this.now = options.now ?? Date.now;
  }

  push(next: T, coalesceKey?: string): void {
    if (next === this.current) return;
    const now = this.now();
    const coalesce = coalesceKey !== undefined && coalesceKey === this.lastKey && now - this.lastAt < this.windowMs;
    if (!coalesce) {
      this.past.push(this.current);
      if (this.past.length > this.limit) this.past.shift();
    }
    this.current = next;
    this.future = [];
    this.lastKey = coalesceKey ?? null;
    this.lastAt = now;
  }

  /** Replaces the current state without an undo step (e.g. loading a document). */
  reset(state: T): void {
    this.current = state;
    this.past = [];
    this.future = [];
    this.lastKey = null;
  }

  get canUndo(): boolean {
    return this.past.length > 0;
  }

  get canRedo(): boolean {
    return this.future.length > 0;
  }

  undo(): T {
    const previous = this.past.pop();
    if (previous !== undefined) {
      this.future.push(this.current);
      this.current = previous;
    }
    this.lastKey = null;
    return this.current;
  }

  redo(): T {
    const next = this.future.pop();
    if (next !== undefined) {
      this.past.push(this.current);
      this.current = next;
    }
    this.lastKey = null;
    return this.current;
  }
}
