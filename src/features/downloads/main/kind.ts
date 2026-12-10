import { fileOrFolder, type MainKind } from '../../../main/attachables/kind'
import type { Download } from '../shared'
import { WEB_PAGE } from '../../../shared/core/untrusted'
import { downloadPrompt } from './agent-text'

/** The download kind of Attachable, as main sees it. */
export const downloadKind: MainKind<Download> = {
  folder: 'downloads',
  prompt: (a) => downloadPrompt(a),
  mainFile: (a) => fileOrFolder(a.dir, a.file),
  // The name the site gave it.
  titleBy: () => WEB_PAGE
}
