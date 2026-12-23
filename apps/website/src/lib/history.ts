/** Undo and redo over immutable snapshots. Changes with the same key in quick succession (a slider drag) are one step. */
export class History<T> {
  private past: T[] = [];
  private future: T[] = [];
  private lastKey = "";
  private lastAt = 0;

  constructor(
    public state: T,
    private readonly onChange: (state: T) => void,
    private readonly now: () => number = Date.now,
  ) {}

  get canUndo(): boolean {
    return this.past.length > 0;
  }

  get canRedo(): boolean {
    return this.future.length > 0;
  }

  set(next: T, key = ""): void {
    const at = this.now();
    if (!key || key !== this.lastKey || at - this.lastAt > 700) this.past.push(this.state);
    this.lastKey = key;
    this.lastAt = at;
    this.future = [];
    this.state = next;
    this.onChange(next);
  }

  undo(): void {
    this.step(this.past, this.future);
  }

  redo(): void {
    this.step(this.future, this.past);
  }

  private step(from: T[], to: T[]): void {
    const next = from.pop();
    if (next === undefined) return;
    to.push(this.state);
    this.lastKey = "";
    this.state = next;
    this.onChange(next);
  }
}
