/**
 * The app's names before Renshi, read by the one-time migrations that let an older install open in Renshi: the data
 * folder, the browser identities' partitions, the files folder in a session's working folder, the user's apps folder,
 * localStorage keys and saved text. Each is spelled in pieces so that a bulk rename of the codebase cannot turn it into
 * the new name (which would make every migration a no-op): keep them so.
 */
const OLD = 'v' + 'qa'

export const LEGACY_NAMES = {
  /** Data folders of earlier versions (Electron's userData, named after the app), the most recent first. */
  dataFolders: ['v' + 'QA', 'Our Conductor'],
  /** The word in partitions (`persist:<slug>-…`), the working folder's `.<slug>/`, `~/<slug>/` and storage keys. */
  slug: OLD,
  /** The app's variables (`<prefix>ROOT_PATH`…) before the rename. */
  envPrefix: OLD.toUpperCase() + '_'
} as const

export const CURRENT_NAMES = {
  slug: 'renshi',
  envPrefix: 'RENSHI_'
} as const

/** The folder a session keeps its files in, inside the folder it works in: the old name and the current one. */
export const LEGACY_FILES_FOLDER = `.${LEGACY_NAMES.slug}`
export const FILES_FOLDER = `.${CURRENT_NAMES.slug}`
/** Either name: a session's files may still be in the old folder where it could not move (`legacy-files-folder.ts`). */
export const FILES_FOLDERS: readonly string[] = [FILES_FOLDER, LEGACY_FILES_FOLDER]
export const isFilesFolderName = (name: string) => FILES_FOLDERS.includes(name)

/** The app's variables' names after their prefix, in every name the app gave them (`OC_` first, then the old one). */
const APP_VARIABLE_NAMES = '(ROOT_PATH|WORKSPACE_PATH|ENVIRONMENT|APP_URL)'
const LEGACY_VARIABLES = new RegExp(`\\b(?:OC_|${LEGACY_NAMES.envPrefix})${APP_VARIABLE_NAMES}\\b`, 'g')
/** A skill of the app's plugin, run as `/<plugin>:<skill>`: at the start of a line or a word, quoted or bracketed (never in a path or address). */
const LEGACY_SKILL_COMMAND = new RegExp(`(^|[\\s([{"'\`>*_])/${LEGACY_NAMES.slug}:(?=[\\w-])`, 'g')

/**
 * Saved text (setup scripts, run commands, project instructions, profiles' instructions, skills) written before the
 * rename: the app's variables become `RENSHI_*` and its skills' commands `/renshi:<skill>`. Leaves current text as it
 * is, so it can run on every load.
 */
export function renameLegacyText<T extends string | undefined>(text: T): T {
  if (!text) return text
  return text.replace(LEGACY_VARIABLES, `${CURRENT_NAMES.envPrefix}$1`).replace(LEGACY_SKILL_COMMAND, `$1/${CURRENT_NAMES.slug}:`) as T
}
