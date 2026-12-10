/** The Updates feature in main: what the rest of main may use (see ../CLAUDE.md). */
export { createUpdater, updateAvailability, type Updater, type UpdaterHost, type UpdateSource, type UpdateAvailability } from './updater'
export { electronUpdateSource } from './electron-source'
export { updatesHandlers } from './handlers'
