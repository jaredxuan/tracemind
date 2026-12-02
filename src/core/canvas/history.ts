import type { Stroke } from './types.ts';

export interface StorageDelta {
  readonly upserts: readonly Stroke[];
  readonly deleteIds: readonly string[];
}

export interface CanvasCommand {
  readonly id: string;
  readonly pageId: string;
  readonly label: string;
  execute(strokes: readonly Stroke[]): Stroke[];
  undo(strokes: readonly Stroke[]): Stroke[];
  getStorageDelta(direction: 'execute' | 'undo'): StorageDelta;
}

export class AddStrokeCommand implements CanvasCommand {
  readonly id: string;
  readonly pageId: string;
  readonly label = 'Add stroke';
  private readonly stroke: Stroke;

  constructor(stroke: Stroke, commandId = crypto.randomUUID()) {
    this.id = commandId;
    this.pageId = stroke.pageId;
    this.stroke = stroke;
  }

  execute(strokes: readonly Stroke[]): Stroke[] {
    if (strokes.some((item) => item.id === this.stroke.id)) {
      return [...strokes];
    }
    return [...strokes, this.stroke];
  }

  undo(strokes: readonly Stroke[]): Stroke[] {
    return strokes.filter((item) => item.id !== this.stroke.id);
  }

  getStorageDelta(direction: 'execute' | 'undo'): StorageDelta {
    if (direction === 'execute') {
      return { upserts: [this.stroke], deleteIds: [] };
    }
    return { upserts: [], deleteIds: [this.stroke.id] };
  }
}

export class AddStrokesCommand implements CanvasCommand {
  readonly id: string;
  readonly pageId: string;
  readonly label: string;
  private readonly addedStrokes: readonly Stroke[];
  private readonly addedIdSet: ReadonlySet<string>;

  constructor(
    pageId: string,
    strokes: readonly Stroke[],
    label = 'Commit AI annotations',
    commandId = crypto.randomUUID(),
  ) {
    this.id = commandId;
    this.pageId = pageId;
    this.label = label;
    this.addedStrokes = [...strokes];
    this.addedIdSet = new Set(this.addedStrokes.map((s) => s.id));
  }

  execute(strokes: readonly Stroke[]): Stroke[] {
    const existingIds = new Set(strokes.map((s) => s.id));
    const additions = this.addedStrokes.filter((s) => !existingIds.has(s.id));
    return [...strokes, ...additions];
  }

  undo(strokes: readonly Stroke[]): Stroke[] {
    return strokes.filter((s) => !this.addedIdSet.has(s.id));
  }

  getStorageDelta(direction: 'execute' | 'undo'): StorageDelta {
    if (direction === 'execute') {
      return { upserts: this.addedStrokes, deleteIds: [] };
    }
    return {
      upserts: [],
      deleteIds: this.addedStrokes.map((s) => s.id),
    };
  }
}

export interface IndexedStrokeSnapshot {
  readonly index: number;
  readonly stroke: Stroke;
}

export class EraseStrokesCommand implements CanvasCommand {
  readonly id: string;
  readonly pageId: string;
  readonly label = 'Erase strokes';
  private readonly targets: readonly IndexedStrokeSnapshot[];
  private readonly targetIdSet: ReadonlySet<string>;

  constructor(
    pageId: string,
    targets: readonly IndexedStrokeSnapshot[],
    commandId = crypto.randomUUID(),
  ) {
    this.id = commandId;
    this.pageId = pageId;
    this.targets = [...targets].sort((a, b) => a.index - b.index);
    this.targetIdSet = new Set(this.targets.map((entry) => entry.stroke.id));
  }

  execute(strokes: readonly Stroke[]): Stroke[] {
    return strokes.filter((item) => !this.targetIdSet.has(item.id));
  }

  undo(strokes: readonly Stroke[]): Stroke[] {
    const next = [...strokes];
    for (const entry of this.targets) {
      if (next.some((item) => item.id === entry.stroke.id)) {
        continue;
      }
      const insertAt = Math.max(0, Math.min(entry.index, next.length));
      next.splice(insertAt, 0, entry.stroke);
    }
    return next;
  }

  getStorageDelta(direction: 'execute' | 'undo'): StorageDelta {
    if (direction === 'execute') {
      return {
        upserts: [],
        deleteIds: this.targets.map((entry) => entry.stroke.id),
      };
    }
    return {
      upserts: this.targets.map((entry) => entry.stroke),
      deleteIds: [],
    };
  }
}

export class TransformStrokesCommand implements CanvasCommand {
  readonly id: string;
  readonly pageId: string;
  readonly label: string;
  private readonly beforeMap: ReadonlyMap<string, Stroke>;
  private readonly afterMap: ReadonlyMap<string, Stroke>;

  constructor(
    pageId: string,
    beforeStrokes: readonly Stroke[],
    afterStrokes: readonly Stroke[],
    label = 'Edit objects',
    commandId = crypto.randomUUID(),
  ) {
    this.id = commandId;
    this.pageId = pageId;
    this.label = label;
    this.beforeMap = new Map(beforeStrokes.map((s) => [s.id, s]));
    this.afterMap = new Map(afterStrokes.map((s) => [s.id, s]));
  }

  execute(strokes: readonly Stroke[]): Stroke[] {
    return strokes.map((s) => this.afterMap.get(s.id) ?? s);
  }

  undo(strokes: readonly Stroke[]): Stroke[] {
    return strokes.map((s) => this.beforeMap.get(s.id) ?? s);
  }

  getStorageDelta(direction: 'execute' | 'undo'): StorageDelta {
    const source = direction === 'execute' ? this.afterMap : this.beforeMap;
    return {
      upserts: [...source.values()],
      deleteIds: [],
    };
  }
}

export class ClearPageCommand implements CanvasCommand {
  readonly id: string;
  readonly pageId: string;
  readonly label = 'Clear page';
  private readonly previousStrokes: readonly Stroke[];

  constructor(
    pageId: string,
    previousStrokes: readonly Stroke[],
    commandId = crypto.randomUUID(),
  ) {
    this.id = commandId;
    this.pageId = pageId;
    this.previousStrokes = [...previousStrokes];
  }

  execute(): Stroke[] {
    return [];
  }

  undo(): Stroke[] {
    return [...this.previousStrokes];
  }

  getStorageDelta(direction: 'execute' | 'undo'): StorageDelta {
    if (direction === 'execute') {
      return {
        upserts: [],
        deleteIds: this.previousStrokes.map((stroke) => stroke.id),
      };
    }
    return {
      upserts: [...this.previousStrokes],
      deleteIds: [],
    };
  }
}

interface PageHistory {
  undoStack: CanvasCommand[];
  redoStack: CanvasCommand[];
}

export interface CommandResult {
  readonly strokes: Stroke[];
  readonly delta: StorageDelta;
  readonly command: CanvasCommand;
}

/**
 * Manages per-page bounded Undo/Redo command stacks.
 */
export class HistoryManager {
  private readonly stacks = new Map<string, PageHistory>();
  private readonly maxDepth: number;

  constructor(maxDepth = 100) {
    this.maxDepth = Math.max(1, maxDepth);
  }

  execute(command: CanvasCommand, currentStrokes: readonly Stroke[]): CommandResult {
    const history = this.getOrCreateHistory(command.pageId);
    const nextStrokes = command.execute(currentStrokes);

    history.undoStack.push(command);
    if (history.undoStack.length > this.maxDepth) {
      history.undoStack.shift();
    }
    history.redoStack = [];

    return {
      strokes: nextStrokes,
      delta: command.getStorageDelta('execute'),
      command,
    };
  }

  undo(pageId: string, currentStrokes: readonly Stroke[]): CommandResult | null {
    const history = this.stacks.get(pageId);
    const command = history?.undoStack.pop();
    if (!history || !command) {
      return null;
    }

    const nextStrokes = command.undo(currentStrokes);
    history.redoStack.push(command);

    return {
      strokes: nextStrokes,
      delta: command.getStorageDelta('undo'),
      command,
    };
  }

  redo(pageId: string, currentStrokes: readonly Stroke[]): CommandResult | null {
    const history = this.stacks.get(pageId);
    const command = history?.redoStack.pop();
    if (!history || !command) {
      return null;
    }

    const nextStrokes = command.execute(currentStrokes);
    history.undoStack.push(command);

    return {
      strokes: nextStrokes,
      delta: command.getStorageDelta('execute'),
      command,
    };
  }

  canUndo(pageId: string): boolean {
    const history = this.stacks.get(pageId);
    return (history?.undoStack.length ?? 0) > 0;
  }

  canRedo(pageId: string): boolean {
    const history = this.stacks.get(pageId);
    return (history?.redoStack.length ?? 0) > 0;
  }

  clearPageHistory(pageId: string): void {
    this.stacks.delete(pageId);
  }

  private getOrCreateHistory(pageId: string): PageHistory {
    let history = this.stacks.get(pageId);
    if (!history) {
      history = { undoStack: [], redoStack: [] };
      this.stacks.set(pageId, history);
    }
    return history;
  }
}
