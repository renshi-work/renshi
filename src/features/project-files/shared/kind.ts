import type { SharedKind } from '../../../shared/attachables/kind'
import type { FileRef } from './types'

export const isFileRef = (a: { kind: string }): a is FileRef => a.kind === 'file-ref'

/**
 * A project file or folder, as every process sees it: single-use like the other refs (one message), but a path is a
 * path, so its pill pasted into another chat stays a pill (not chat-bound).
 */
export const fileRefSharedKind: SharedKind<FileRef> = {
  title: (a) => a.file.split('/').pop() || a.file,
  singleUse: true,
  chatBound: false,
  recordsChat: true,
  movesWithSession: false
}
