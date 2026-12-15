import type { MainKind } from '../../../main/attachables/kind'
import type { FileRef } from '../shared'
import { fileRefPrompt } from './agent-text'

/** A project file or folder, as main sees it: its path and the comments on it for the agent (ref.json in its folder); the file manager shows the file itself. */
export const fileRefKind: MainKind<FileRef> = {
  folder: 'file-refs',
  prompt: (a, { tools }) => fileRefPrompt(a, tools?.artifacts ?? true),
  mainFile: (a) => a.path
}
