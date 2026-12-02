export {
  DB_NAME,
  DB_VERSION,
  STORE_FOLDERS,
  STORE_META,
  STORE_PAGES,
  STORE_SESSIONS,
  STORE_STROKES,
  type NewPageBackgroundMode,
  type PersistedTraceSessionRecord,
  type WorkspacePreferences,
} from './schema.ts';
export { StorageUnavailableError } from './indexedDb.ts';
export {
  WorkspaceRepository,
  createDefaultFolder,
  createDefaultPage,
  createDefaultPreferences,
  createWorkspaceRepository,
  getSharedWorkspaceRepository,
  type LoadedWorkspace,
} from './persistence.ts';
