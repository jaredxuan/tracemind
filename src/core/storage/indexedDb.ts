import {
  DB_NAME,
  DB_VERSION,
  INDEX_FOLDERS_BY_ORDER,
  INDEX_PAGES_BY_ORDER,
  INDEX_STROKES_BY_PAGE_ID,
  STORE_FOLDERS,
  STORE_META,
  STORE_PAGES,
  STORE_SESSIONS,
  STORE_STROKES,
} from './schema.ts';

export class StorageUnavailableError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'StorageUnavailableError';
  }
}

export function requestToPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('IndexedDB request failed'));
  });
}

export function transactionDone(tx: IDBTransaction): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB transaction failed'));
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted'));
  });
}

export function openTraceMindDatabase(
  factory?: IDBFactory,
  onVersionChange?: () => void,
): Promise<IDBDatabase> {
  const idb = factory ?? globalThis.indexedDB;
  if (!idb) {
    return Promise.reject(
      new StorageUnavailableError('IndexedDB is not available in this environment.'),
    );
  }

  return new Promise<IDBDatabase>((resolve, reject) => {
    let settled = false;
    let request: IDBOpenDBRequest;

    // Fail-safe guard so an unresponsive IDB service never freezes the splash screen
    const timeoutId = globalThis.setTimeout(() => {
      if (settled) return;
      settled = true;
      reject(new StorageUnavailableError('IndexedDB open request timed out.'));
    }, 3000);

    const finishResolve = (db: IDBDatabase) => {
      if (settled) {
        db.close();
        return;
      }
      settled = true;
      globalThis.clearTimeout(timeoutId);
      db.onversionchange = () => {
        db.close();
        onVersionChange?.();
      };
      resolve(db);
    };

    const finishReject = (err: Error) => {
      if (settled) return;
      settled = true;
      globalThis.clearTimeout(timeoutId);
      reject(err);
    };

    try {
      request = idb.open(DB_NAME, DB_VERSION);
    } catch (error) {
      finishReject(new StorageUnavailableError('Failed to open IndexedDB.', { cause: error }));
      return;
    }

    request.onupgradeneeded = () => {
      const db = request.result;

      if (!db.objectStoreNames.contains(STORE_PAGES)) {
        const pagesStore = db.createObjectStore(STORE_PAGES, { keyPath: 'id' });
        pagesStore.createIndex(INDEX_PAGES_BY_ORDER, 'order', { unique: false });
      }

      if (!db.objectStoreNames.contains(STORE_FOLDERS)) {
        const foldersStore = db.createObjectStore(STORE_FOLDERS, { keyPath: 'id' });
        foldersStore.createIndex(INDEX_FOLDERS_BY_ORDER, 'order', { unique: false });
      }

      if (!db.objectStoreNames.contains(STORE_STROKES)) {
        const strokesStore = db.createObjectStore(STORE_STROKES, { keyPath: 'id' });
        strokesStore.createIndex(INDEX_STROKES_BY_PAGE_ID, 'pageId', { unique: false });
      }

      if (!db.objectStoreNames.contains(STORE_META)) {
        db.createObjectStore(STORE_META, { keyPath: 'key' });
      }

      if (!db.objectStoreNames.contains(STORE_SESSIONS)) {
        db.createObjectStore(STORE_SESSIONS, { keyPath: 'pageId' });
      }
    };

    request.onsuccess = () => {
      finishResolve(request.result);
    };

    request.onerror = () => {
      finishReject(
        new StorageUnavailableError('Unable to open IndexedDB database.', {
          cause: request.error,
        }),
      );
    };

    request.onblocked = () => {
      finishReject(
        new StorageUnavailableError('IndexedDB open request was blocked by another tab.'),
      );
    };
  });
}
