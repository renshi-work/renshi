/**
 * Every Attachable kind as main sees it (docs/adr/0002). A composition file: features never import it (their kinds are
 * typed by the leaf ./kind.ts).
 */
import { existsSync } from 'node:fs'
import { downloadKind } from '../../features/downloads/main'
import { isKnownKind, type Attachable, type AttachableKind } from '../../shared/attachables'
import { uploadKind, uploadRefKind } from '../../features/uploads/main'
import { testBatchKind, testCasesKind } from '../../features/tests/main'
import { fileRefKind } from '../../features/project-files/main'
import { pluginRefKind } from '../../features/codex-plugins/main'
import { artifactRefKind } from '../../features/agent-artifacts/main'
import { annotationKind, clipKind, recordingKind, screenshotKind } from '../../features/captures/main'
import { attachableDir } from '../sessions/files'
import { appItemKind } from '../../features/apps/main'
import { quoteKind } from '../../features/quotes/main'
import type { ProviderId } from '../../shared/core/agents'
import type { MainKind, PromptServer } from './kind'

/** Every kind's main entry: a new kind fails typecheck until it is listed here. */
export const MAIN_KINDS = {
  recording: recordingKind,
  annotation: annotationKind,
  screenshot: screenshotKind,
  clip: clipKind,
  'test-batch': testBatchKind,
  'test-cases': testCasesKind,
  download: downloadKind,
  'artifact-ref': artifactRefKind,
  upload: uploadKind,
  'upload-ref': uploadRefKind,
  'file-ref': fileRefKind,
  'plugin-ref': pluginRefKind,
  'app-item': appItemKind,
  quote: quoteKind
} satisfies { [K in AttachableKind]: MainKind<Extract<Attachable, { kind: K }>> }

/** An Attachable of a kind only a newer Renshi knows: the agent hears so, and where its files are. Never made here: no folder. */
const unknownMainKind: Omit<MainKind<Attachable>, 'folder'> = {
  prompt: (a) => `# Made by a newer Renshi\nThis version of Renshi cannot read it. Its files, if any: ${a.dir}`,
  mainFile: (a) => a.dir
}

/** The entry of `a`'s kind. */
const mainKind = <A extends Attachable>(a: A): Omit<MainKind<A>, 'folder'> => (isKnownKind(a.kind) ? MAIN_KINDS[a.kind] : unknownMainKind) as unknown as MainKind<A>

/**
 * An attached Attachable's section of the message. `label` ("Attachment 2") prefixes its heading, so the agent ties it
 * to the "[Attachment 2: …]" where the user put it in the text. `inlineImages` is false when the message sends its
 * images as paths only. `servers`: the apps' servers the chat's agent has (`PromptContext.servers`); `provider`: that agent.
 */
export function attachablePrompt(a: Attachable, appTools?: boolean, label?: string, inlineImages = true, servers?: PromptServer[], provider?: ProviderId): string {
  const section = mainKind(a).prompt(a, { appTools, inlineImages, ...(servers && { servers }), ...(provider && { provider }) })
  return label ? section.replace(/^# /m, `# ${label} · `) : section
}

/** The file the file manager selects for it: its video, picture or file, else its folder. */
export const attachableMainFile = (a: Attachable): string => mainKind(a).mainFile(a)

/** Who wrote its title when someone else did (`MainKind.titleBy`). */
export const attachableTitleBy = (a: Attachable): string | undefined => mainKind(a).titleBy?.(a)

/** The pictures it sends to the agent as images (not only as paths) that are still there. */
export const attachableImages = (a: Attachable): string[] => (mainKind(a).images?.(a) ?? []).filter((path) => existsSync(path))

/** A new folder for an Attachable of `kind`: <session files folder>/<its folder>/<time>-<id>. */
export const kindDir = (filesDir: string, kind: AttachableKind, id: string, at: number): string => attachableDir(filesDir, MAIN_KINDS[kind].folder, id, at)
