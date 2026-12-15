/**
 * The Outgoing message (GLOSSARY.md): what the agent receives for one user message. Pure: `Chat.deliver` keeps the
 * side effects and their order, the memory the Catch-up notes compare against, and decides when each note is taken.
 * Snapshot-tested like the briefing (`outgoing.test.ts`): a change here changes what every agent reads.
 */
import type { Attachable } from '../../shared/attachables'
import { attachableTitle, attachableWithheld } from '../../shared/attachables'
import type { ProfileTools } from '../../shared/core/profiles'
import type { MessagePart } from '../../shared/core/transcript'
import { MESSAGE_IMAGES_MAX } from '../../features/uploads/shared'
import { hasUntrusted, untrusted, UNTRUSTED_RULE } from '../../shared/core/untrusted'
import { attachableImages, attachablePrompt, attachableTitleBy } from '../attachables'
import type { FolderFacts } from '../sessions/briefing'

export interface OutgoingInput {
  /** What the user wrote, with each Attachment where they put it. */
  parts: MessagePart[]
  /** The message's Attachments in their order: the one at index i is "Attachment i+1", withheld ones included. */
  attachables: Attachable[]
  /** The chat's profile tools: some sections word themselves by them. */
  tools: ProfileTools
  /** Catch-up notes in the order they go before the words; empty ones are left out. */
  notes: string[]
}

export interface OutgoingMessage {
  /** Everything the agent reads: the notes, the words, then each Attachment's section. */
  prompt: string
  /** The pictures sent as images (not only as paths): none past MESSAGE_IMAGES_MAX, then they all go as paths only. */
  images: string[]
  /** The Attachments that go out (all but the withheld ones). */
  sent: Attachable[]
}

/**
 * The images a message carries to the agent as images (not only as paths): uploaded pictures that
 * fit what agents take (`sendsAsImage`) and element comments' screenshots, whose files are still there (each kind's
 * `MainKind.images`).
 * None past MESSAGE_IMAGES_MAX: then they all go as paths only.
 */
function messageImages(artifacts: Attachable[]): string[] {
  const paths = artifacts.flatMap(attachableImages)
  return paths.length > MESSAGE_IMAGES_MAX ? [] : paths
}

/**
 * Builds the Outgoing message for one user message. Reads the image files' presence on disk, nothing else. What others
 * wrote (a ticket, a page) goes to the agent fenced (`untrusted`), the rule line before the first fence.
 */
export function outgoingMessage({ parts, attachables, tools, notes }: OutgoingInput): OutgoingMessage {
  const sent = attachables.filter((a) => !attachableWithheld(a))
  const label = (a: Attachable) => `Attachment ${attachables.indexOf(a) + 1}`
  const words = () =>
    parts
      .map((p) => {
        if ('text' in p) return p.text
        const a = 'artifactId' in p ? attachables.find((x) => x.id === p.artifactId) : undefined
        if (!a) return ''
        const withheld = attachableWithheld(a)
        const problem = withheld ? ` (not sent: ${withheld})` : ''
        const by = attachableTitleBy(a)
        return `[${label(a)}: ${by ? untrusted(by, attachableTitle(a)) : attachableTitle(a)}${problem}]`
      })
      .join('')
      .trim()
  const images = messageImages(sent)
  const sections = sent.map((a) => attachablePrompt(a, tools, label(a), images.length > 0))
  const paragraphs = [...notes, words(), ...sections].filter(Boolean)
  const first = paragraphs.findIndex(hasUntrusted)
  if (first >= 0) paragraphs.splice(first, 0, UNTRUSTED_RULE)
  return { prompt: paragraphs.join('\n\n'), images, sent }
}

/**
 * Catch-up note "Set since your last message: API_KEY" (names only, never values): the user entered values in
 * Settings or from a chip, so "done" is enough for the agent to carry on. `before` undefined (the first message after
 * a launch) only takes a baseline: no note.
 */
export function variablesSetNote(before: Record<string, string> | undefined, now: Record<string, string>): string {
  if (!before) return ''
  const set = changedVariables(before, now)
  return set.length ? `Set since your last message: ${set.join(', ')}` : ''
}

const changedVariables = (before: Record<string, string>, now: Record<string, string>) => Object.keys(now).filter((key) => now[key] && now[key] !== before[key])

/** A variable the user entered for the agent: where its value was saved, and whether that is the value the session gets. */
export interface EnteredVariable {
  key: string
  place: string
  used: boolean
}

/**
 * What the agent reads when the user entered the variables it asked for and it carries on without a message: in place
 * of `variablesSetNote`, with whatever else was set meanwhile. They are given, not found: after a launch there is no
 * `before`. Each says where it was saved, as one saved elsewhere (another environment, or a wider scope the session's
 * environment overrides) leaves the session's own value of that name as it was. `here`: the session's environment.
 */
export function resumeNote(entered: EnteredVariable[], here: string | undefined, before: Record<string, string> | undefined, now: Record<string, string>): string {
  const named = (variables: EnteredVariable[]) => variables.map((v) => `${v.key} (${v.place})`)
  const used = entered.filter((v) => v.used)
  const others = before ? changedVariables(before, now).filter((key) => !used.some((v) => v.key === key)) : []
  const elsewhere = entered.filter((v) => !v.used)
  return [
    used.length || others.length ? `Set since your last message: ${[...named(used), ...others].join(', ')}.` : '',
    elsewhere.length
      ? `Saved but not used in this session${here ? `, which works in the ${here}` : ''}: ${named(elsewhere).join(', ')}. A value this session has under such a name is another one.`
      : '',
    'The user entered the values you asked for: continue.'
  ]
    .filter(Boolean)
    .join(' ')
}

/**
 * Catch-up note: "Since your last message: the folder is now on develop; “Search facets” (Codex) started working in
 * this folder", when its branch or the other sessions working there changed; in a separate copy ('worktree'), "the
 * worktree is now on…". `before` undefined (a new process, briefed just now, or the first message) gives no note.
 */
export function folderNote(before: FolderFacts | undefined, now: FolderFacts, place: 'folder' | 'worktree' = 'folder'): string {
  if (!before) return ''
  const changes: string[] = []
  if (now.branch !== before.branch && now.branch) changes.push(`the ${place} is now on "${now.branch}"`)
  const was = new Set(before.peers.map((p) => p.title))
  const is = new Set(now.peers.map((p) => p.title))
  for (const p of now.peers) if (!was.has(p.title)) changes.push(`"${p.title}" (${p.agent}) started working in this folder`)
  for (const p of before.peers) if (!is.has(p.title)) changes.push(`"${p.title}" stopped working in this folder`)
  return changes.length ? `Since your last message: ${changes.join('; ')}.` : ''
}

/**
 * Catch-up note of a branched chat's first message: where the conversation comes from, and that the files may have
 * moved on since (every chat of a session works in the same folder). `handover`: the path of the file holding the
 * conversation, for an agent that does not remember it.
 */
export function branchNote(fromName: string, handover?: string): string {
  const files = 'Since that point the files in the folder may have changed (other chats work in it too): check a file again before relying on what the conversation says about it.'
  return handover
    ? `This chat was branched from the chat "${fromName}", which you do not remember. Read ${handover} first: it holds that conversation up to the branch point. ${files}`
    : `This chat was branched from the chat "${fromName}": you remember the conversation up to the branch point. ${files}`
}
