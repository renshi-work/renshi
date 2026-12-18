import { statSync } from 'node:fs'
import { join } from 'node:path'
import { fileOrFolder, type MainKind } from '../../../main/attachables/kind'
import type { Annotation, Clip, ClipPicture, Recording, Screenshot } from '../shared'
import { WEB_PAGE } from '../../../shared/core/untrusted'
import { annotationPrompt, clipPrompt, recordingPrompt, screenshotPrompt } from './agent-text'

/** A recording as main sees it: its video is the file shown in the file manager. */
export const recordingKind: MainKind<Recording> = {
  folder: 'recordings',
  prompt: (a) => recordingPrompt(a),
  mainFile: (a) => fileOrFolder(a.dir, a.video)
}

/** An element comment: its screenshot with the element outlined also goes to the agent as an image. */
export const annotationKind: MainKind<Annotation> = {
  folder: 'annotations',
  prompt: (a) => annotationPrompt(a),
  mainFile: (a) => fileOrFolder(a.dir, a.screenshot),
  images: (a) => (a.screenshot ? [join(a.dir, a.screenshot)] : []),
  // "Comment on button "Pay"": the element's name is the page's.
  titleBy: () => WEB_PAGE
}

export const screenshotKind: MainKind<Screenshot> = {
  folder: 'screenshots',
  prompt: (a) => screenshotPrompt(a),
  mainFile: (a) => fileOrFolder(a.dir, a.image),
  // The page's title; a pasted image is named by the user's own file.
  titleBy: (a) => (a.page ? WEB_PAGE : undefined)
}

/** Something of a page added to the chat: its pictures also go as images when they fit; its title is the page's words. */
export const clipKind: MainKind<Clip> = {
  folder: 'clips',
  prompt: (a, { inlineImages }) => clipPrompt(a, inlineImages),
  mainFile: (a) => fileOrFolder(a.dir, a.pictures[0]?.file),
  images: (a) => a.pictures.filter((p) => sendsAsImage(a, p)).map((p) => join(a.dir, p.file)),
  titleBy: () => WEB_PAGE
}

/**
 * The uploads' limits for a picture sent as an image (`IMAGE_MAX_SIDE`, `IMAGE_MAX_BYTES` in features/uploads/shared,
 * not imported: uploads reach browsers, which reach captures). Keep them equal.
 */
const IMAGE_MAX_SIDE = 8000
const IMAGE_MAX_BYTES = ((5 * 1024 * 1024) / 4) * 3

/** A clip's picture goes to the agents as an image (not only as its path) within the uploads' limits. */
function sendsAsImage(clip: Clip, picture: ClipPicture): boolean {
  if (Math.max(picture.width, picture.height) > IMAGE_MAX_SIDE) return false
  try {
    return statSync(join(clip.dir, picture.file)).size <= IMAGE_MAX_BYTES
  } catch {
    return false
  }
}
