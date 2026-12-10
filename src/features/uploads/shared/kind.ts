import type { SharedKind } from '../../../shared/attachables/kind'
import type { Upload, UploadRef } from './types'
import { UPLOAD_PROBLEMS, uploadTitle } from './uploads'

/** The upload kind of Attachable, as every process sees it: single-use until sent, but a pasted copy of its pill stays a pill in any chat. */
export const uploadSharedKind: SharedKind<Upload> = {
  title: uploadTitle,
  problems: (a) => (a.problem ? 1 : 0),
  singleUse: true,
  chatBound: false,
  withheld: (a) => (a.problem ? UPLOAD_PROBLEMS[a.problem] : undefined),
  recordsChat: true,
  movesWithSession: false
}

/** A file or folder inside an uploaded folder: one message of the chat it was made in. */
export const uploadRefSharedKind: SharedKind<UploadRef> = {
  title: (a) => a.file.split('/').pop() || a.file,
  singleUse: true,
  chatBound: true,
  recordsChat: true,
  movesWithSession: false
}
