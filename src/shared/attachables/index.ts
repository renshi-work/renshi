/**
 * The Attachable union and its kinds as every process sees them: composed from each feature's kinds (docs/adr/0002).
 * A composition file: features never import it (their kinds are typed by the leaf ./kind.ts).
 */
import { artifactRefSharedKind, type ArtifactRef } from '../../features/agent-artifacts/shared'
import { appItemSharedKind, type AppItem } from '../../features/apps/shared'
import { annotationSharedKind, clipSharedKind, recordingSharedKind, screenshotSharedKind, type Annotation, type Clip, type Recording, type Screenshot } from '../../features/captures/shared'
import { downloadSharedKind, type Download } from '../../features/downloads/shared'
import { fileRefSharedKind, type FileRef } from '../../features/project-files/shared'
import { pluginRefSharedKind, type PluginRef } from '../../features/codex-plugins/shared'
import { quoteSharedKind, type TranscriptQuote } from '../../features/quotes/shared'
import type { ChatId } from '../core/ids'
import { NEEDS_NEWER } from '../core/newer'
import { testBatchSharedKind, testCasesSharedKind, type TestBatch, type TestCaseSelection } from '../../features/tests/shared'
import { uploadRefSharedKind, uploadSharedKind, type Upload, type UploadRef } from '../../features/uploads/shared'
import type { SharedKind } from './kind'

/**
 * Anything a session keeps that can go into a message to the agent (GLOSSARY.md): captures (Captures tab), test
 * batches (Test Results), downloads (Downloads), uploads (Uploads), and the references that live for one message.
 */
export type Attachable = Recording | Annotation | Screenshot | Clip | TestBatch | TestCaseSelection | Download | ArtifactRef | Upload | UploadRef | FileRef | PluginRef | AppItem | TranscriptQuote

export type AttachableKind = Attachable['kind']

/** Every kind's shared entry: a new kind fails typecheck until it is listed here (and in main's and the renderer's). */
export const SHARED_KINDS = {
  recording: recordingSharedKind,
  annotation: annotationSharedKind,
  screenshot: screenshotSharedKind,
  clip: clipSharedKind,
  'test-batch': testBatchSharedKind,
  'test-cases': testCasesSharedKind,
  download: downloadSharedKind,
  'artifact-ref': artifactRefSharedKind,
  upload: uploadSharedKind,
  'upload-ref': uploadRefSharedKind,
  'file-ref': fileRefSharedKind,
  'plugin-ref': pluginRefSharedKind,
  'app-item': appItemSharedKind,
  quote: quoteSharedKind
} satisfies { [K in AttachableKind]: SharedKind<Extract<Attachable, { kind: K }>> }

/** Whether this version has the kind: a session a newer Renshi saved may hold others (docs/adr/0002, Consequences). */
export const isKnownKind = (kind: string): kind is AttachableKind => Object.hasOwn(SHARED_KINDS, kind)

/** What stands for an Attachable of a kind only a newer Renshi knows: a name and nothing else, never swept. */
const unknownSharedKind: SharedKind<unknown> = { title: () => NEEDS_NEWER, singleUse: false, chatBound: false, recordsChat: false, movesWithSession: false }

/** The entry of `a`'s kind. */
export const sharedKind = <A extends Attachable>(a: A): SharedKind<A> => (isKnownKind(a.kind) ? SHARED_KINDS[a.kind] : unknownSharedKind) as unknown as SharedKind<A>

/** Its name on its pill, its chip and in the message the agent reads. */
export const attachableTitle = (a: Attachable): string => sharedKind(a).title(a)

/** The page it was captured on; '' for those without one. */
export const attachablePageUrl = (a: Attachable): string => sharedKind(a).pageUrl?.(a) ?? ''

/** How many things went wrong in it: a recording's page errors, a batch's failed tests. */
export const attachableProblems = (a: Attachable): number => sharedKind(a).problems?.(a) ?? 0

/** A single-use Attachable: these carry `sent` and the chat they were made in. */
export type SingleUse = Attachable & { sent?: true; capturedIn?: ChatId }

/** Goes out with one message only (`SharedKind.singleUse`). */
export const isSingleUse = (a: Attachable): a is SingleUse => sharedKind(a).singleUse

/** Goes out with one message of the chat it was made in (`SharedKind.chatBound`). */
export const isChatBound = (a: Attachable): a is SingleUse => sharedKind(a).chatBound

/** Why it does not reach the agent (`SharedKind.withheld`); undefined when it goes out. */
export const attachableWithheld = (a: Attachable): string | undefined => sharedKind(a).withheld?.(a)

/** Its kind can withhold one (`SharedKind.withheld`): such kinds say why on the pill instead of an error dot. */
export const withholds = (a: Attachable): boolean => !!sharedKind(a).withheld

/** Its short handle a chat may be named after (`SharedKind.key`). */
export const attachableKey = (a: Attachable): string | undefined => sharedKind(a).key?.(a)

/** Records the chat it was made for (`SharedKind.recordsChat`). */
export const recordsChat = (a: Attachable): a is Attachable & { capturedIn?: ChatId } => sharedKind(a).recordsChat

/** Moves with a session made again elsewhere (`SharedKind.movesWithSession`). */
export const movesWithSession = (a: Attachable): a is SingleUse => sharedKind(a).movesWithSession
