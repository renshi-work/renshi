import type { MainKind } from '../../../main/attachables/kind'
import type { ArtifactRef } from '../shared'
import { artifactRefPrompt } from './agent-text'

/** An agent artifact handed back with a message: its path and, without the artifact tools, comments answered in the chat. */
export const artifactRefKind: MainKind<ArtifactRef> = {
  folder: 'artifact-refs',
  prompt: (a, { tools }) => artifactRefPrompt(a, tools?.artifacts ?? true),
  mainFile: (a) => a.path
}
