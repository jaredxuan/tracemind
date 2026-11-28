import type { StorageDelta } from '../canvas/history.ts';
import {
  DEFAULT_TOOL_SIZES,
  HIGHLIGHTER_PALETTE,
  LIGHT_INK_PALETTE,
  type PageDocument,
  type Stroke,
} from '../canvas/types.ts';
import {
  openTraceMindDatabase,
  requestToPromise,
  transactionDone,
} from './indexedDb.ts';
import {
  INDEX_STROKES_BY_PAGE_ID,
  META_KEY_PREFERENCES,
  STORE_META,
  STORE_PAGES,
  STORE_STROKES,
  type MetaRecord,
  type WorkspacePreferences,
} from './schema.ts';

export interface LoadedWorkspace {
  readonly pages: PageDocument[];
  readonly activePageId: string;
  readonly strokes: Stroke[];
  readonly preferences: WorkspacePreferences;
}

export function createDefaultPreferences(activePageId: string | null = null): WorkspacePreferences {
  return {
    activePageId,
    theme: 'light',
    activeTool: 'pen',
    penColor: LIGHT_INK_PALETTE[0] ?? '#18181b',
    highlighterColor: HIGHLIGHTER_PALETTE[0] ?? '#fde047',
    toolSizes: { ...DEFAULT_TOOL_SIZES },
  };
}

export function createDefaultPage(order = 0, title = `第 ${order + 1} 页`): PageDocument {
  const now = Date.now();
  return {
    id: crypto.randomUUID(),
    title,
    order,
    background: 'dots',
    createdAt: now,
    updatedAt: now,
  };
}

/**
 * Coordinates IndexedDB persistence for multi-page documents, strokes, and UI preferences.
 */
export class WorkspaceRepository {
  private readonly factory?: IDBFactory;
  private dbPromise: Promise<IDBDatabase> | null = null;

  constructor(factory?: IDBFactory) {
    if (factory) {
      this.factory = factory;
    }
  }

  private getDb(): Promise<IDBDatabase> {
    if (!this.dbPromise) {
      this.dbPromise = openTraceMindDatabase(this.factory).catch((error) => {
        this.dbPromise = null;
        throw error;
      });
    }
    return this.dbPromise;
  }

  async loadWorkspace(): Promise<LoadedWorkspace> {
    const db = await this.getDb();

    const readTx = db.transaction([STORE_PAGES, STORE_META], 'readonly');
    const pagesStore = readTx.objectStore(STORE_PAGES);
    const metaStore = readTx.objectStore(STORE_META);

    const [rawPages, metaPref] = await Promise.all([
      requestToPromise(pagesStore.getAll() as IDBRequest<PageDocument[]>),
      requestToPromise(
        metaStore.get(META_KEY_PREFERENCES) as IDBRequest<MetaRecord<WorkspacePreferences> | undefined>,
      ),
    ]);
    await transactionDone(readTx);

    const pages = [...rawPages].sort((a, b) => a.order - b.order);
    let preferences = metaPref?.value ?? createDefaultPreferences();

    if (pages.length === 0) {
      const firstPage = createDefaultPage(0);
      pages.push(firstPage);
      preferences = {
        ...preferences,
        activePageId: firstPage.id,
      };
      await Promise.all([this.savePage(firstPage), this.savePreferences(preferences)]);
    }

    const activeExists =
      preferences.activePageId !== null && pages.some((page) => page.id === preferences.activePageId);
    const activePage = activeExists
      ? pages.find((page) => page.id === preferences.activePageId)
      : pages[0];

    const resolvedActivePageId = activePage?.id ?? pages[0]!.id;
    if (preferences.activePageId !== resolvedActivePageId) {
      preferences = {
        ...preferences,
        activePageId: resolvedActivePageId,
      };
      await this.savePreferences(preferences);
    }

    const strokes = await this.loadPageStrokes(resolvedActivePageId);

    return {
      pages,
      activePageId: resolvedActivePageId,
      strokes,
      preferences,
    };
  }

  async loadPageStrokes(pageId: string): Promise<Stroke[]> {
    const db = await this.getDb();
    const tx = db.transaction(STORE_STROKES, 'readonly');
    const store = tx.objectStore(STORE_STROKES);
    const index = store.index(INDEX_STROKES_BY_PAGE_ID);
    const strokes = await requestToPromise(index.getAll(pageId) as IDBRequest<Stroke[]>);
    await transactionDone(tx);

    return [...strokes].sort((a, b) => a.createdAt - b.createdAt);
  }

  async applyStrokeDelta(delta: StorageDelta): Promise<void> {
    if (delta.upserts.length === 0 && delta.deleteIds.length === 0) {
      return;
    }

    const db = await this.getDb();
    const tx = db.transaction(STORE_STROKES, 'readwrite');
    const store = tx.objectStore(STORE_STROKES);

    for (const stroke of delta.upserts) {
      store.put(stroke);
    }
    for (const id of delta.deleteIds) {
      store.delete(id);
    }

    await transactionDone(tx);
  }

  async savePage(page: PageDocument): Promise<void> {
    const db = await this.getDb();
    const tx = db.transaction(STORE_PAGES, 'readwrite');
    tx.objectStore(STORE_PAGES).put(page);
    await transactionDone(tx);
  }

  async deletePageAndStrokes(pageId: string): Promise<void> {
    const db = await this.getDb();
    const tx = db.transaction([STORE_PAGES, STORE_STROKES], 'readwrite');
    tx.objectStore(STORE_PAGES).delete(pageId);

    const strokesStore = tx.objectStore(STORE_STROKES);
    const index = strokesStore.index(INDEX_STROKES_BY_PAGE_ID);
    const keyCursorRequest = index.openKeyCursor(pageId);

    await new Promise<void>((resolve, reject) => {
      keyCursorRequest.onsuccess = () => {
        const cursor = keyCursorRequest.result;
        if (!cursor) {
          resolve();
          return;
        }
        strokesStore.delete(cursor.primaryKey);
        cursor.continue();
      };
      keyCursorRequest.onerror = () => {
        reject(keyCursorRequest.error ?? new Error('Failed to iterate page strokes for deletion'));
      };
    });

    await transactionDone(tx);
  }

  async savePreferences(preferences: WorkspacePreferences): Promise<void> {
    const db = await this.getDb();
    const tx = db.transaction(STORE_META, 'readwrite');
    const record: MetaRecord<WorkspacePreferences> = {
      key: META_KEY_PREFERENCES,
      value: preferences,
    };
    tx.objectStore(STORE_META).put(record);
    await transactionDone(tx);
  }

  async close(): Promise<void> {
    if (!this.dbPromise) {
      return;
    }
    const db = await this.dbPromise;
    db.close();
    this.dbPromise = null;
  }
}

export function createWorkspaceRepository(factory?: IDBFactory): WorkspaceRepository {
  return new WorkspaceRepository(factory);
}
