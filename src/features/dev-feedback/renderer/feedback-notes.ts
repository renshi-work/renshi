/**
 * The review notes behind the development feedback widget: what a note and a
 * batch are, how the pointed element is described and found again, and the
 * prompt a batch is handed to the coding agent as. Apart from
 * `describeElement` (which reads the DOM) everything here is a pure function
 * over the state; `feedback-store.ts` keeps that state in localStorage.
 */

import type { LinearIssue, LinearLabelGroup, LinearTicket } from '../shared'
import { componentChain, type ComponentRef } from './react-components'
import type { FeedbackScreen } from './screen-context'

export type FeedbackTarget = {
  /** A CSS path that finds the element again on the same screen. */
  selector: string
  tag: string
  /** The start of the element's visible text. */
  text: string
  /** The heading of the section the element sits in, when there is one. */
  section?: string
  /** The nearest `data-slot` (set by the shadcn primitives), on the element or above it. */
  slot?: string
  /** The element's classes, clipped. */
  classes?: string
  /** The app components around the element, outermost first. */
  components?: ComponentRef[]
}

export type FeedbackNote = {
  id: string
  batchId: string
  /** The screen the note was written on; its pin only shows there. */
  screen: FeedbackScreen
  /** Workspace tab, sidebar, window size and theme when the note was written. */
  context: string
  /** Absent for a note about the whole screen. */
  target?: FeedbackTarget
  feedback: string
  /** Absolute path of the PNG of the element (or the window), when one was taken. */
  screenshot?: string
  /** Checked off by the reviewer after the change was verified. */
  done?: boolean
}

/**
 * A group of notes handed over as one prompt or one ticket. A batch collects
 * notes until it is copied, saved or pushed; new notes then go to the next one.
 */
export type FeedbackBatch = {
  id: string
  number: number
  /** ISO time the batch was first copied, saved or pushed. Absent while collecting. */
  sentAt?: string
  /** The Linear ticket it was pushed as. */
  ticket?: LinearIssue
}

export type FeedbackState = {
  batches: FeedbackBatch[]
  notes: FeedbackNote[]
  /** Whether the notes of the current screen show next to their elements. */
  showMarkers: boolean
}

export type BatchStatus = 'collecting' | 'sent' | 'done'

/**
 * Where the element of a note is now: still there with the same text, there
 * with other text (edited, or another element took its place), or gone.
 */
export type TargetStatus = 'found' | 'changed' | 'missing'

export const EMPTY_STATE: FeedbackState = {
  batches: [],
  notes: [],
  showMarkers: true
}

const TEXT_LIMIT = 140
const CLASS_LIMIT = 200

export function clip(text: string, limit = TEXT_LIMIT): string {
  const flat = text.replace(/\s+/g, ' ').trim()
  return flat.length > limit ? `${flat.slice(0, limit - 1)}…` : flat
}

function selectorFor(element: Element): string {
  const parts: string[] = []
  let current: Element | null = element
  while (current && current !== document.body) {
    // Ids from useId (Radix: "radix-_r_7a_") change between renders and reloads.
    if (current.id && !/^radix-|_r_|:r/.test(current.id)) {
      parts.unshift(`#${CSS.escape(current.id)}`)
      break
    }
    const tag = current.tagName.toLowerCase()
    const parent: Element | null = current.parentElement
    const sameTag = parent ? [...parent.children].filter((c) => c.tagName === current?.tagName) : []
    parts.unshift(sameTag.length > 1 ? `${tag}:nth-of-type(${sameTag.indexOf(current) + 1})` : tag)
    current = parent
  }
  // Without an id on the way, anchor at <body> (dialogs and menus are portals there).
  if (current === document.body) parts.unshift('body')
  return parts.join(' > ')
}

/** The text a note stores for its element, and compares against later. */
export function elementText(element: Element): string {
  return clip(
    element.textContent ||
      element.getAttribute('aria-label') ||
      element.getAttribute('title') ||
      element.getAttribute('alt') ||
      element.getAttribute('placeholder') ||
      ''
  )
}

/**
 * The element a pointer over `node` means: an icon's parts count as the icon.
 */
export function pickable(node: EventTarget | null): Element | null {
  if (!(node instanceof Element)) return null
  return node instanceof SVGElement ? (node.ownerSVGElement ?? node).closest('svg') : node
}

export function describeElement(element: Element): FeedbackTarget {
  const heading = element.closest('section, header, footer, nav, aside, [role="dialog"]')?.querySelector('h1, h2, h3, h4')
  const section = heading?.textContent ? clip(heading.textContent, 80) : ''
  const slot = element.closest('[data-slot]')?.getAttribute('data-slot') ?? ''
  const classes = clip(element.getAttribute('class') ?? '', CLASS_LIMIT)
  const components = componentChain(element)
  return {
    selector: selectorFor(element),
    tag: element.tagName.toLowerCase(),
    text: elementText(element),
    ...(section ? { section } : {}),
    ...(slot ? { slot } : {}),
    ...(classes ? { classes } : {}),
    ...(components.length ? { components } : {})
  }
}

/** `currentText` is null when the selector finds nothing visible. */
export function targetStatus(target: FeedbackTarget, currentText: string | null): TargetStatus {
  if (currentText === null) return 'missing'
  return currentText === target.text ? 'found' : 'changed'
}

export function notesOf(state: FeedbackState, batchId: string): FeedbackNote[] {
  return state.notes.filter((note) => note.batchId === batchId)
}

export function batchStatus(batch: FeedbackBatch, notes: FeedbackNote[]): BatchStatus {
  if (!batch.sentAt) return 'collecting'
  return notes.every((note) => note.done) ? 'done' : 'sent'
}

/** The batch new notes go to: the collecting one, or the next number. */
export function nextBatch(state: FeedbackState, newBatchId: string): FeedbackBatch {
  return (
    state.batches.find((batch) => !batch.sentAt) ?? {
      id: newBatchId,
      number: Math.max(0, ...state.batches.map((b) => b.number)) + 1
    }
  )
}

/** Adds a note to the collecting batch, and opens that batch when needed. */
export function addNote(state: FeedbackState, note: Omit<FeedbackNote, 'batchId' | 'done'>, newBatchId: string): FeedbackState {
  const batch = nextBatch(state, newBatchId)
  const known = state.batches.some((b) => b.id === batch.id)
  return {
    ...state,
    batches: known ? state.batches : [...state.batches, batch],
    notes: [...state.notes, { ...note, batchId: batch.id }]
  }
}

/** Closes a batch for new notes. A second copy keeps the first time. */
export function markSent(state: FeedbackState, batchId: string, now: string): FeedbackState {
  return {
    ...state,
    batches: state.batches.map((batch) => (batch.id === batchId && !batch.sentAt ? { ...batch, sentAt: now } : batch))
  }
}

/** Keeps the Linear ticket a batch was pushed as: the batch is then sent. */
export function setTicket(state: FeedbackState, batchId: string, ticket: LinearIssue, now: string): FeedbackState {
  const sent = markSent(state, batchId, now)
  return { ...sent, batches: sent.batches.map((batch) => (batch.id === batchId ? { ...batch, ticket } : batch)) }
}

export function setNoteDone(state: FeedbackState, noteId: string, done: boolean): FeedbackState {
  return {
    ...state,
    notes: state.notes.map((note) => (note.id === noteId ? { ...note, done } : note))
  }
}

export function setBatchDone(state: FeedbackState, batchId: string, done: boolean): FeedbackState {
  return {
    ...state,
    notes: state.notes.map((note) => (note.batchId === batchId ? { ...note, done } : note))
  }
}

/** Replaces the text of a note. An empty text keeps the old one. */
export function setNoteFeedback(state: FeedbackState, noteId: string, feedback: string): FeedbackState {
  const text = feedback.trim()
  if (!text) return state
  return {
    ...state,
    notes: state.notes.map((note) => (note.id === noteId ? { ...note, feedback: text } : note))
  }
}

/** Removes a note, and its batch with it when that was the last note. */
export function deleteNote(state: FeedbackState, noteId: string): FeedbackState {
  const notes = state.notes.filter((note) => note.id !== noteId)
  return {
    ...state,
    notes,
    batches: state.batches.filter((batch) => notes.some((note) => note.batchId === batch.id))
  }
}

export function deleteBatch(state: FeedbackState, batchId: string): FeedbackState {
  return {
    ...state,
    batches: state.batches.filter((batch) => batch.id !== batchId),
    notes: state.notes.filter((note) => note.batchId !== batchId)
  }
}

/**
 * The notes of one batch in prompt order: grouped by screen, screens in the
 * order of their first note. A note's place in this list is its number, in
 * the prompt and on its pin alike.
 */
export function orderNotes(notes: FeedbackNote[]): FeedbackNote[] {
  const keys = [...new Set(notes.map((note) => note.screen.key))]
  return keys.flatMap((key) => notes.filter((note) => note.screen.key === key))
}

/** "App › SessionView › Chat" and the files those are written in, innermost first. */
function componentLines(components: ComponentRef[]): string[] {
  if (!components.length) return []
  const files = new Map<string, string[]>()
  for (const { name, file } of [...components].reverse()) {
    if (file) files.set(file, [...(files.get(file) ?? []), name])
  }
  return [
    `   Component: ${components.map((c) => c.name).join(' › ')}`,
    ...(files.size ? [`   Files: ${[...files].map(([file, names]) => `${file} (${names.join(', ')})`).join(' · ')}`] : [])
  ]
}

/** Where the note points: components, files, element, selector, context. */
function placeLines(note: FeedbackNote): string[] {
  const { target } = note
  const element = target
    ? [
        ...componentLines(target.components ?? []),
        `   Element: <${target.tag}${target.slot ? ` data-slot="${target.slot}"` : ''}>${target.text ? ` "${target.text}"` : ''}`,
        ...(target.section ? [`   Section: "${target.section}"`] : []),
        ...(target.classes ? [`   Classes: ${target.classes}`] : []),
        `   Selector: ${target.selector}`
      ]
    : ['   Element: the whole screen']
  return [...element, `   Context: ${note.context}`]
}

function noteLines(note: FeedbackNote, number: number): string[] {
  // The feedback leads; the lines under it say where in the code to make it.
  return [
    `${number}. ${note.feedback.trim().replace(/\n+/g, '\n   ')}`,
    ...placeLines(note),
    ...(note.screenshot ? [`   Screenshot: ${note.screenshot}`] : [])
  ]
}

/** The prompt handed to the coding agent: one batch, notes grouped by screen. */
export function buildPrompt(batch: FeedbackBatch, notes: FeedbackNote[]): string {
  const ordered = orderNotes(notes)
  const screens = [...new Map(ordered.map((note) => [note.screen.key, note.screen])).values()]
  const sections = screens.map((screen) =>
    [
      `## ${screen.label}`,
      ...(screen.details ? [screen.details] : []),
      '',
      ...ordered.flatMap((note, index) => (note.screen.key === screen.key ? [...noteLines(note, index + 1), ''] : []))
    ]
      .join('\n')
      .trimEnd()
  )
  return [
    `UI feedback batch ${batch.number} on the Renshi app (Electron renderer, src/renderer/src), ${notes.length} ${notes.length === 1 ? 'note' : 'notes'}.`,
    [
      'Each note starts with what to change, then names the React components around the element I pointed at (outermost first), the files they are written in and the element itself.',
      'Screenshots are PNG files you can open. Follow CLAUDE.md (design tokens, shadcn components), apply every note and run `pnpm check`.',
      'In your report, refer to each note by its number.'
    ].join(' '),
    ...sections
  ].join('\n\n')
}

/** One batch as a Linear ticket, with a title to start from: its first note. The batch's id is the ticket's: pushed twice, it stays one ticket. */
export function buildTicket(batch: FeedbackBatch, notes: FeedbackNote[]): Pick<LinearTicket, 'id' | 'title' | 'notes'> {
  const ordered = orderNotes(notes)
  const more = ordered.length - 1
  return {
    id: batch.id,
    title: `${clip(ordered[0]?.feedback.trim().split('\n')[0] ?? '', 100)}${more ? ` (+${more} ${more === 1 ? 'note' : 'notes'})` : ''}`,
    notes: ordered.map((note) => ({
      feedback: note.feedback.trim(),
      details: [`Screen: ${note.screen.label}`, ...(note.screen.details ? [note.screen.details] : []), ...placeLines(note).map((line) => line.trim())],
      ...(note.screenshot ? { screenshot: note.screenshot } : {})
    }))
  }
}

/** Picks a label or takes it out; picking one of a pick-one group takes the group's other one out. */
export function toggleLabel(groups: LinearLabelGroup[], picked: string[], id: string): string[] {
  if (picked.includes(id)) return picked.filter((one) => one !== id)
  const group = groups.find(({ labels }) => labels.some((label) => label.id === id))
  const replaced = group?.single ? group.labels.map((label) => label.id) : []
  return [...picked.filter((one) => !replaced.includes(one)), id]
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

/** Reads the stored state; anything unreadable counts as no notes. */
export function parseState(raw: string | null): FeedbackState {
  if (!raw) return EMPTY_STATE
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    // Unreadable storage is treated as no notes; the next save replaces it.
    return EMPTY_STATE
  }
  if (isRecord(parsed) && Array.isArray(parsed.batches) && Array.isArray(parsed.notes)) {
    return {
      batches: parsed.batches as FeedbackBatch[],
      notes: (parsed.notes as FeedbackNote[]).filter((note) => isRecord(note) && isRecord(note.screen)),
      showMarkers: parsed.showMarkers !== false
    }
  }
  return EMPTY_STATE
}
