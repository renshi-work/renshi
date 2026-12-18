import { join } from 'node:path'
import { fileOrFolder, type MainKind } from '../../../main/attachables/kind'
import type { Annotation, Clip, Recording, Screenshot } from '../shared'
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

/** Something of a page added to the chat: its title is the page's words. // wave 1: clips-main adds its pictures as images. */
export const clipKind: MainKind<Clip> = {
  folder: 'clips',
  prompt: (a) => clipPrompt(a),
  mainFile: (a) => fileOrFolder(a.dir, a.pictures[0]?.file),
  titleBy: () => WEB_PAGE
}
