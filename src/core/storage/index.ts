export {
  DB_NAME,
  DB_VERSION,
  STORE_FOLDERS,
  STORE_META,
  STORE_PAGES,
  STORE_STROKES,
  type NewPageBackgroundMode,
  type WorkspacePreferences,
} from './schema.ts';
export { StorageUnavailableError } from './indexedDb.ts';
export {
  WorkspaceRepository,
  createDefaultFolder,
  createDefaultPage,
  createDefaultPreferences,
  createWorkspaceRepository,
  type LoadedWorkspace,
} from './persistence.ts';
