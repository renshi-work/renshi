import { existsSync } from 'node:fs'
import type { MainKind } from '../../../main/attachables/kind'
import { sendsAsImage, type Upload, type UploadRef } from '../shared'
import { uploadPrompt, uploadRefPrompt } from './agent-text'

/** The upload kind of Attachable, as main sees it: an image also goes to the agent as an image. */
export const uploadKind: MainKind<Upload> = {
  folder: 'uploads',
  prompt: (a, { inlineImages }) => uploadPrompt(a, inlineImages),
  mainFile: (a) => (existsSync(a.path) ? a.path : a.dir),
  images: (a) => (sendsAsImage(a) ? [a.path] : [])
}

export const uploadRefKind: MainKind<UploadRef> = {
  folder: 'upload-refs',
  prompt: (a) => uploadRefPrompt(a),
  mainFile: (a) => a.path
}
