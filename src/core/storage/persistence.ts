import type { StorageDelta } from '../canvas/history.ts';
import {
  DEFAULT_CANONICAL_PAGE_HEIGHT,
  DEFAULT_CANONICAL_PAGE_WIDTH,
  DEFAULT_TOOL_SIZES,
  HIGHLIGHTER_PALETTE,
  LIGHT_INK_PALETTE,
  type FolderDocument,
  type PageDocument,
  type PaperBackground,
  type Stroke,
} from '../canvas/types.ts';
import {
  openTraceMindDatabase,
  requestToPromise,
  transactionDone,
} from './indexedDb.ts';
import {
  INDEX_STROKES_BY_PAGE_ID,
  META_KEY_FOLDERS,
  META_KEY_PREFERENCES,
  STORE_FOLDERS,
  STORE_META,
  STORE_PAGES,
  STORE_SESSIONS,
  STORE_STROKES,
  type MetaRecord,
  type PersistedTraceSessionRecord,
  type WorkspacePreferences,
} from './schema.ts';

export interface LoadedWorkspace {
  readonly folders: FolderDocument[];
  readonly pages: PageDocument[];
  readonly activePageId: string;
  readonly strokes: Stroke[];
  readonly preferences: WorkspacePreferences;
  readonly traceSessions: PersistedTraceSessionRecord[];
}

export function createDefaultPreferences(activePageId: string | null = null): WorkspacePreferences {
  return {
    activePageId,
    theme: 'light',
    activeTool: 'pen',
    penColor: LIGHT_INK_PALETTE[0] ?? '#18181b',
    highlighterColor: HIGHLIGHTER_PALETTE[0] ?? '#fde047',
    toolSizes: { ...DEFAULT_TOOL_SIZES },
    showReferenceGrid: false,
    pressureSensitivity: true,
    strokeSmoothing: 0.5,
    confirmBeforeClear: true,
    defaultNewPageBackground: 'inherit',
    rememberApiKeysInLocalStorage: false,
  };
}

export function createDefaultFolder(
  order = 0,
  name = `新建文件夹 ${order + 1}`,
): FolderDocument {
  const now = Date.now();
  return {
    id: crypto.randomUUID(),
    name,
    order,
    isExpanded: true,
    createdAt: now,
    updatedAt: now,
  };
}

export function createDefaultPage(
  order = 0,
  title = `第 ${order + 1} 页`,
  background: PaperBackground = 'dots',
  folderId: string | null = null,
  pageWidth = DEFAULT_CANONICAL_PAGE_WIDTH,
  pageHeight = DEFAULT_CANONICAL_PAGE_HEIGHT,
): PageDocument {
  const now = Date.now();
  return {
    id: crypto.randomUUID(),
    title,
    order,
    background,
    folderId,
    pageWidth,
    pageHeight,
    createdAt: now,
    updatedAt: now,
  };
}

/**
 * Coordinates IndexedDB persistence for folders, multi-page documents, strokes, and UI preferences.
 * Gracefully supports both dedicated `folders` object store (fresh/upgraded DB) and
 * legacy v1 DBs via `meta` storage without blocking open tabs.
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
      this.dbPromise = openTraceMindDatabase(this.factory, () => {
        this.dbPromise = null;
      }).catch((error) => {
        this.dbPromise = null;
        throw error;
      });
    }
    return this.dbPromise;
  }

  private hasDedicatedFoldersStore(db: IDBDatabase): boolean {
    return db.objectStoreNames.contains(STORE_FOLDERS);
  }

  private hasDedicatedSessionsStore(db: IDBDatabase): boolean {
    return db.objectStoreNames.contains(STORE_SESSIONS);
  }

  private async readAllFoldersFromTx(
    db: IDBDatabase,
    tx: IDBTransaction,
  ): Promise<FolderDocument[]> {
    if (this.hasDedicatedFoldersStore(db)) {
      return requestToPromise(
        tx.objectStore(STORE_FOLDERS).getAll() as IDBRequest<FolderDocument[]>,
      );
    }
    const metaRec = await requestToPromise(
      tx.objectStore(STORE_META).get(META_KEY_FOLDERS) as IDBRequest<
        MetaRecord<FolderDocument[]> | undefined
      >,
    );
    return Array.isArray(metaRec?.value) ? metaRec.value : [];
  }

  async loadWorkspace(): Promise<LoadedWorkspace> {
    const db = await this.getDb();
    const hasFoldersStore = this.hasDedicatedFoldersStore(db);
    const hasSessionsStore = this.hasDedicatedSessionsStore(db);
    const storeNames = [
      STORE_PAGES,
      STORE_META,
      ...(hasFoldersStore ? [STORE_FOLDERS] : []),
      ...(hasSessionsStore ? [STORE_SESSIONS] : []),
    ];

    const readTx = db.transaction(storeNames, 'readonly');
    const pagesStore = readTx.objectStore(STORE_PAGES);
    const metaStore = readTx.objectStore(STORE_META);

    const [rawPages, rawFolders, metaPref, rawSessions] = await Promise.all([
      requestToPromise(pagesStore.getAll() as IDBRequest<PageDocument[]>),
      this.readAllFoldersFromTx(db, readTx),
      requestToPromise(
        metaStore.get(META_KEY_PREFERENCES) as IDBRequest<
          MetaRecord<WorkspacePreferences> | undefined
        >,
      ),
      hasSessionsStore
        ? requestToPromise(
            readTx.objectStore(STORE_SESSIONS).getAll() as IDBRequest<
              PersistedTraceSessionRecord[]
            >,
          )
        : Promise.resolve([] as PersistedTraceSessionRecord[]),
    ]);
    await transactionDone(readTx);

    const folders = [...rawFolders]
      .sort((a, b) => a.order - b.order)
      .map((f) => ({
        ...f,
        isExpanded: f.isExpanded ?? true,
      }));
    const validFolderIds = new Set(folders.map((f) => f.id));

    // Smooth migration: legacy pages without folderId or referencing missing folders normalize to root (null)
    const pages: PageDocument[] = [...rawPages]
      .sort((a, b) => a.order - b.order)
      .map((page) => ({
        ...page,
        folderId:
          page.folderId && validFolderIds.has(page.folderId) ? page.folderId : null,
      }));
    let preferences: WorkspacePreferences = {
      ...createDefaultPreferences(),
      ...metaPref?.value,
    };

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
      preferences.activePageId !== null &&
      pages.some((page) => page.id === preferences.activePageId);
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

    const validPageIds = new Set(pages.map((p) => p.id));
    const traceSessions = rawSessions.filter(
      (rec) =>
        rec &&
        typeof rec.pageId === 'string' &&
        validPageIds.has(rec.pageId) &&
        rec.result &&
        typeof rec.result.diagnosis === 'string',
    );

    const strokes = await this.loadPageStrokes(resolvedActivePageId);

    return {
      folders,
      pages,
      activePageId: resolvedActivePageId,
      strokes,
      preferences,
      traceSessions,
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

  async loadAllStrokesGroupedByPage(): Promise<Record<string, Stroke[]>> {
    const db = await this.getDb();
    const tx = db.transaction(STORE_STROKES, 'readonly');
    const allStrokes = await requestToPromise(
      tx.objectStore(STORE_STROKES).getAll() as IDBRequest<Stroke[]>,
    );
    await transactionDone(tx);

    const grouped: Record<string, Stroke[]> = {};
    for (const stroke of allStrokes) {
      const bucket = grouped[stroke.pageId];
      if (bucket) {
        bucket.push(stroke);
      } else {
        grouped[stroke.pageId] = [stroke];
      }
    }
    for (const pageId of Object.keys(grouped)) {
      grouped[pageId]?.sort((a, b) => a.createdAt - b.createdAt);
    }
    return grouped;
  }

  async importPagesWithStrokes(
    items: ReadonlyArray<{ readonly page: PageDocument; readonly strokes: readonly Stroke[] }>,
    folders: readonly FolderDocument[] = [],
  ): Promise<void> {
    if (items.length === 0 && folders.length === 0) return;
    const db = await this.getDb();
    const hasFoldersStore = this.hasDedicatedFoldersStore(db);
    const storeNames = hasFoldersStore
      ? [STORE_FOLDERS, STORE_PAGES, STORE_STROKES]
      : [STORE_META, STORE_PAGES, STORE_STROKES];

    const tx = db.transaction(storeNames, 'readwrite');
    if (folders.length > 0) {
      if (hasFoldersStore) {
        const foldersStore = tx.objectStore(STORE_FOLDERS);
        for (const folder of folders) {
          foldersStore.put(folder);
        }
      } else {
        const existing = await this.readAllFoldersFromTx(db, tx);
        const merged = [...existing];
        for (const folder of folders) {
          const idx = merged.findIndex((f) => f.id === folder.id);
          if (idx >= 0) {
            merged[idx] = folder;
          } else {
            merged.push(folder);
          }
        }
        tx.objectStore(STORE_META).put({
          key: META_KEY_FOLDERS,
          value: merged,
        } satisfies MetaRecord<FolderDocument[]>);
      }
    }

    const pagesStore = tx.objectStore(STORE_PAGES);
    const strokesStore = tx.objectStore(STORE_STROKES);
    for (const item of items) {
      pagesStore.put(item.page);
      for (const stroke of item.strokes) {
        strokesStore.put(stroke);
      }
    }

    await transactionDone(tx);
  }

  async saveFolder(folder: FolderDocument): Promise<void> {
    const db = await this.getDb();
    if (this.hasDedicatedFoldersStore(db)) {
      const tx = db.transaction(STORE_FOLDERS, 'readwrite');
      tx.objectStore(STORE_FOLDERS).put(folder);
      await transactionDone(tx);
      return;
    }

    const tx = db.transaction(STORE_META, 'readwrite');
    const existing = await this.readAllFoldersFromTx(db, tx);
    const next = existing.some((f) => f.id === folder.id)
      ? existing.map((f) => (f.id === folder.id ? folder : f))
      : [...existing, folder];
    tx.objectStore(STORE_META).put({
      key: META_KEY_FOLDERS,
      value: next,
    } satisfies MetaRecord<FolderDocument[]>);
    await transactionDone(tx);
  }

  /**
   * Atomically deletes a folder and moves all child pages back to root (`folderId: null`)
   * in a single IndexedDB transaction so user notes can never be orphaned or deleted.
   */
  async deleteFolderAndMovePagesToRoot(folderId: string): Promise<void> {
    const db = await this.getDb();
    const hasFoldersStore = this.hasDedicatedFoldersStore(db);
    const storeNames = hasFoldersStore
      ? [STORE_FOLDERS, STORE_PAGES]
      : [STORE_META, STORE_PAGES];

    const tx = db.transaction(storeNames, 'readwrite');
    const pagesStore = tx.objectStore(STORE_PAGES);

    const allPages = await requestToPromise(
      pagesStore.getAll() as IDBRequest<PageDocument[]>,
    );
    const now = Date.now();
    for (const page of allPages) {
      if (page.folderId === folderId) {
        pagesStore.put({
          ...page,
          folderId: null,
          updatedAt: now,
        });
      }
    }

    if (hasFoldersStore) {
      tx.objectStore(STORE_FOLDERS).delete(folderId);
    } else {
      const existing = await this.readAllFoldersFromTx(db, tx);
      const next = existing.filter((f) => f.id !== folderId);
      tx.objectStore(STORE_META).put({
        key: META_KEY_FOLDERS,
        value: next,
      } satisfies MetaRecord<FolderDocument[]>);
    }

    await transactionDone(tx);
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
    const hasSessionsStore = this.hasDedicatedSessionsStore(db);
    const storeNames = hasSessionsStore
      ? [STORE_PAGES, STORE_STROKES, STORE_SESSIONS]
      : [STORE_PAGES, STORE_STROKES];
    const tx = db.transaction(storeNames, 'readwrite');
    tx.objectStore(STORE_PAGES).delete(pageId);
    if (hasSessionsStore) {
      tx.objectStore(STORE_SESSIONS).delete(pageId);
    }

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
        reject(
          keyCursorRequest.error ?? new Error('Failed to iterate page strokes for deletion'),
        );
      };
    });

    await transactionDone(tx);
  }

  async loadAllTraceSessions(): Promise<PersistedTraceSessionRecord[]> {
    const db = await this.getDb();
    if (!this.hasDedicatedSessionsStore(db)) {
      return [];
    }
    const tx = db.transaction(STORE_SESSIONS, 'readonly');
    const records = await requestToPromise(
      tx.objectStore(STORE_SESSIONS).getAll() as IDBRequest<PersistedTraceSessionRecord[]>,
    );
    await transactionDone(tx);
    return records.filter(
      (rec) =>
        rec &&
        typeof rec.pageId === 'string' &&
        rec.result &&
        typeof rec.result.diagnosis === 'string',
    );
  }

  async saveTraceSession(record: PersistedTraceSessionRecord): Promise<void> {
    const db = await this.getDb();
    if (!this.hasDedicatedSessionsStore(db)) {
      return;
    }
    const tx = db.transaction(STORE_SESSIONS, 'readwrite');
    tx.objectStore(STORE_SESSIONS).put(record);
    await transactionDone(tx);
  }

  async deleteTraceSession(pageId: string): Promise<void> {
    const db = await this.getDb();
    if (!this.hasDedicatedSessionsStore(db)) {
      return;
    }
    const tx = db.transaction(STORE_SESSIONS, 'readwrite');
    tx.objectStore(STORE_SESSIONS).delete(pageId);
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

let sharedWorkspaceRepository: WorkspaceRepository | null = null;

export function createWorkspaceRepository(factory?: IDBFactory): WorkspaceRepository {
  return new WorkspaceRepository(factory);
}

export function getSharedWorkspaceRepository(): WorkspaceRepository {
  if (!sharedWorkspaceRepository) {
    sharedWorkspaceRepository = createWorkspaceRepository();
  }
  return sharedWorkspaceRepository;
}
