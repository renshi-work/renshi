/**
 * Every Attachable kind as the renderer shows it (docs/adr/0002). A composition file: features never import it (their
 * kinds are typed by the leaf ./kind.ts).
 */
import type { LucideIcon } from 'lucide-react'
import { downloadRendererKind } from '../../../features/downloads/renderer'
import { testBatchRendererKind, testCasesRendererKind } from '../../../features/tests/renderer'
import { uploadRefRendererKind, uploadRendererKind } from '../../../features/uploads/renderer'
import { fileRefRendererKind } from '../../../features/project-files/renderer'
import { pluginRefRendererKind } from '../../../features/codex-plugins/renderer'
import { isKnownKind, type Attachable, type AttachableKind } from '../../../shared/attachables'
import type { SessionData } from '../../../shared/core/sessions'
import type { MentionGroup } from '@/chat/composer/use-mentions'
import { appItemRendererKind } from '../../../features/apps/renderer'
import { annotationRendererKind, clipRendererKind, recordingRendererKind, screenshotRendererKind } from '../../../features/captures/renderer'
import { artifactRefRendererKind } from '../../../features/agent-artifacts/renderer'
import { quoteRendererKind } from '../../../features/quotes/renderer'
import { PAPERCLIP_GROUPS, type CommentedSession, type OpenAction, type OpenContext, type PaperclipGroup, type RendererKind, type RevealTarget } from './kind'
import { unknownRendererKind } from './unknown-kind'

export { attachablePageUrl, attachableProblems, attachableTitle, attachableWithheld, isChatBound, isSingleUse, withholds } from '../../../shared/attachables'

/** Every kind's renderer entry: a new kind fails typecheck until it is listed here. */
export const KINDS = {
  recording: recordingRendererKind,
  annotation: annotationRendererKind,
  screenshot: screenshotRendererKind,
  clip: clipRendererKind,
  'test-batch': testBatchRendererKind,
  'test-cases': testCasesRendererKind,
  download: downloadRendererKind,
  'artifact-ref': artifactRefRendererKind,
  upload: uploadRendererKind,
  'upload-ref': uploadRefRendererKind,
  'file-ref': fileRefRendererKind,
  'plugin-ref': pluginRefRendererKind,
  'app-item': appItemRendererKind,
  quote: quoteRendererKind
} satisfies { [K in AttachableKind]: RendererKind<Extract<Attachable, { kind: K }>> }

/** A kind's entry; a session a newer Renshi saved may hold kinds this one has not (docs/adr/0002, Consequences). */
const kindEntry = (kind: string): RendererKind<Attachable> => (isKnownKind(kind) ? KINDS[kind] : unknownRendererKind) as unknown as RendererKind<Attachable>

/** The entry of `a`'s kind. */
export const rendererKind = <A extends Attachable>(a: A): RendererKind<A> => kindEntry(a.kind) as unknown as RendererKind<A>

/** "Recording" / "Comment" / "Screenshot" / "Test batch" / "Test cases" / "Download" / "Artifact"… */
export const attachableKindLabel = (kind: AttachableKind): string => kindEntry(kind).label

/** The icon of a kind: a camera for recordings, a speech bubble for element comments, a flask for test batches… */
export const attachableKindIcon = (kind: AttachableKind): LucideIcon => kindEntry(kind).icon

/** The workspace tab an attachment pill opens, as its hover card names it. */
export const attachableTabLabel = (a: Attachable): string => rendererKind(a).tabLabel(a)

/** One line under its title. */
export const attachableSummary = (a: Attachable): string => rendererKind(a).summary(a)

/** Picture representing it, relative to its folder. */
export const attachableThumbnail = (a: Attachable): string | undefined => rendererKind(a).thumbnail?.(a)

/** Where a click on its pill shows it. */
export const attachableReveal = (a: Attachable, session: SessionData): RevealTarget => rendererKind(a).reveal(a, session)

/** Its group in the composer's @ menu; null: not offered there. */
export const mentionGroup = (a: Attachable): Exclude<MentionGroup, 'Files'> | null => rendererKind(a).mention?.(a) ?? null

/** Its group in the composer's paperclip; null: not offered there (`RendererKind.paperclip`). `attached`: the chat's attached ids. */
export const paperclipGroup = (a: Attachable, attached: readonly string[]): PaperclipGroup | null =>
  rendererKind(a).paperclip?.(a, { attached: attached.includes(a.id) }) ?? null

/** The paperclip's lists: what each group offers, newest first. */
export function paperclipGroups(attachables: readonly Attachable[], attached: readonly string[]): Record<PaperclipGroup, Attachable[]> {
  const groups = Object.fromEntries(PAPERCLIP_GROUPS.map((g) => [g, [] as Attachable[]])) as Record<PaperclipGroup, Attachable[]>
  for (const a of [...attachables].reverse()) {
    const group = paperclipGroup(a, attached)
    if (group) groups[group].push(a)
  }
  return groups
}

/** What a click on its pill does (`RendererKind.open`); none: shown in its tab. */
export const openAction = (a: Attachable, ctx: OpenContext): OpenAction => rendererKind(a).open?.(a, ctx) ?? 'reveal'

/** It holds text that can go back into the message box (`RendererKind.inlineText`). */
export const hasInlineText = (a: Attachable): boolean => rendererKind(a).inlineText?.has(a) ?? false

/** That text; rejects when it has none. */
export async function readInlineText(a: Attachable, sessionId: string): Promise<string> {
  const inline = rendererKind(a).inlineText
  if (!inline?.has(a)) throw new Error('This text could not be read back.')
  return inline.read(a, sessionId)
}

/** The comments on it that its next message would take (`PillKind.pendingComments`). */
export const pendingComments = (a: Attachable, session: CommentedSession): number => rendererKind(a).pill.pendingComments?.(a, session) ?? 0

/** The id of the whole item it stands for (`RendererKind.refersTo`). */
export const refersTo = (a: Attachable): string | undefined => rendererKind(a).refersTo?.(a)

/** The whole items the attached references stand for (the paperclip ticks those agent artifacts). */
export const wholeRefs = (attached: readonly Attachable[]): Set<string> => new Set(attached.flatMap((a) => refersTo(a) ?? []))
