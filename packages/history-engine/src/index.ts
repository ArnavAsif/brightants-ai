import type { PatchTransaction } from "@webmorph/shared-schema";

export interface HistoryEntry {
  transaction: PatchTransaction;
  undo: () => void;
  redo: () => void;
}

export class HistoryEngine {
  private undoStack: HistoryEntry[] = [];
  private redoStack: HistoryEntry[] = [];
  private maxEntries: number;
  private listeners = new Set<() => void>();

  constructor(maxEntries = 200) {
    this.maxEntries = maxEntries;
  }

  push(entry: HistoryEntry): void {
    this.undoStack.push(entry);
    this.redoStack = [];
    if (this.undoStack.length > this.maxEntries) {
      this.undoStack.splice(0, this.undoStack.length - this.maxEntries);
    }
    this.notify();
  }

  canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  undo(): PatchTransaction | null {
    const entry = this.undoStack.pop();
    if (!entry) return null;
    entry.undo();
    this.redoStack.push(entry);
    this.notify();
    return entry.transaction;
  }

  redo(): PatchTransaction | null {
    const entry = this.redoStack.pop();
    if (!entry) return null;
    entry.redo();
    this.undoStack.push(entry);
    this.notify();
    return entry.transaction;
  }

  undoTransactionById(transactionId: string): boolean {
    const idx = this.undoStack.findIndex((e) => e.transaction.transactionId === transactionId);
    if (idx < 0) return false;
    // Roll back in reverse order down to target transaction so DOM stays consistent
    const removed = this.undoStack.splice(idx);
    for (let i = removed.length - 1; i >= 0; i--) {
      const item = removed[i];
      if (item) {
        item.undo();
        this.redoStack.push(item);
      }
    }
    this.notify();
    return true;
  }

  undoAll(): number {
    let count = 0;
    while (this.undoStack.length > 0) {
      const entry = this.undoStack.pop();
      if (entry) {
        entry.undo();
        this.redoStack.push(entry);
        count++;
      }
    }
    if (count > 0) this.notify();
    return count;
  }

  getTransactions(): PatchTransaction[] {
    return this.undoStack.map((e) => e.transaction);
  }

  getStateSummary(): { undoCount: number; redoCount: number; transactions: PatchTransaction[] } {
    return {
      undoCount: this.undoStack.length,
      redoCount: this.redoStack.length,
      transactions: this.getTransactions(),
    };
  }

  clear(): void {
    this.undoStack = [];
    this.redoStack = [];
    this.notify();
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private notify(): void {
    for (const l of this.listeners) l();
  }
}
