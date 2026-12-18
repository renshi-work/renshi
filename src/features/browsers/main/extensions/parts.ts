import type { ExtensionInstaller } from './install'
import type { ExtensionRuntime } from './runtime'
import type { ExtensionWalls } from './walls'

/**
 * The three parts of `BrowserExtensions`, each reaching the others through this (they are made together in
 * `index.ts`): the runtime loads and shows extensions, the installer adds, updates and removes their files and
 * records, the walls keep them from a browser a chat controls.
 */
export interface ExtensionParts {
  readonly runtime: ExtensionRuntime
  readonly installer: ExtensionInstaller
  readonly walls: ExtensionWalls
}
