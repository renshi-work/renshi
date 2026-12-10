import { IS_MAC, IS_WINDOWS } from '../../../shared/core/platform'

export const isMac = IS_MAC

/** The OS file manager, for "Open in …" when no other app is known. */
export const FILE_MANAGER = isMac ? 'Finder' : IS_WINDOWS ? 'File Explorer' : 'Files'

/** The label of the actions that reveal a file in the OS file manager. */
export const SHOW_IN_FOLDER = isMac ? 'Show in Finder' : IS_WINDOWS ? 'Show in Explorer' : 'Show in folder'
