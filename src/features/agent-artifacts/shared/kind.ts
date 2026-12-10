import type { SharedKind } from '../../../shared/attachables/kind'
import type { ArtifactRef } from './types'

/** An agent artifact (or a file inside a folder artifact) handed back with one message of the chat it was attached in. */
export const artifactRefSharedKind: SharedKind<ArtifactRef> = {
  title: (a) => a.title,
  singleUse: true,
  chatBound: true,
  recordsChat: true,
  movesWithSession: false
}

export const isArtifactRef = (a: { kind: string }): a is ArtifactRef => a.kind === 'artifact-ref'
