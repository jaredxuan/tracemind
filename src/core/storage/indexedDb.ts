import {
  DB_NAME,
  DB_VERSION,
  INDEX_PAGES_BY_ORDER,
  INDEX_STROKES_BY_PAGE_ID,
  STORE_META,
  STORE_PAGES,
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

export function openTraceMindDatabase(factory?: IDBFactory): Promise<IDBDatabase> {
  const idb = factory ?? globalThis.indexedDB;
  if (!idb) {
    return Promise.reject(new StorageUnavailableError('IndexedDB is not available in this environment.'));
  }

  return new Promise<IDBDatabase>((resolve, reject) => {
    let request: IDBOpenDBRequest;
    try {
      request = idb.open(DB_NAME, DB_VERSION);
    } catch (error) {
      reject(new StorageUnavailableError('Failed to open IndexedDB.', { cause: error }));
      return;
    }

    request.onupgradeneeded = () => {
      const db = request.result;

      if (!db.objectStoreNames.contains(STORE_PAGES)) {
        const pagesStore = db.createObjectStore(STORE_PAGES, { keyPath: 'id' });
        pagesStore.createIndex(INDEX_PAGES_BY_ORDER, 'order', { unique: false });
      }

      if (!db.objectStoreNames.contains(STORE_STROKES)) {
        const strokesStore = db.createObjectStore(STORE_STROKES, { keyPath: 'id' });
        strokesStore.createIndex(INDEX_STROKES_BY_PAGE_ID, 'pageId', { unique: false });
      }

      if (!db.objectStoreNames.contains(STORE_META)) {
        db.createObjectStore(STORE_META, { keyPath: 'key' });
      }
    };

    request.onsuccess = () => {
      resolve(request.result);
    };

    request.onerror = () => {
      reject(
        new StorageUnavailableError('Unable to open IndexedDB database.', {
          cause: request.error,
        }),
      );
    };

    request.onblocked = () => {
      reject(new StorageUnavailableError('IndexedDB open request was blocked by another tab.'));
    };
  });
}
