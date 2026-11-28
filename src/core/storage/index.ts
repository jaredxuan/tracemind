export {
  DB_NAME,
  DB_VERSION,
  STORE_META,
  STORE_PAGES,
  STORE_STROKES,
  type WorkspacePreferences,
} from './schema.ts';
export { StorageUnavailableError } from './indexedDb.ts';
export {
  WorkspaceRepository,
  createDefaultPage,
  createDefaultPreferences,
  createWorkspaceRepository,
  type LoadedWorkspace,
} from './persistence.ts';
