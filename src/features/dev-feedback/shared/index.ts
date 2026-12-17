import type { Rect } from '../../../shared/core/workspace'

/**
 * The IPC behind the development-only UI feedback widget (features/dev-feedback). Its own channels, not a contract:
 * a contract is in `CONTRACTS`, so the preload would build it and main would have to implement it in production too.
 * Main registers them and the preload exposes them as `window.devFeedback` only in `pnpm dev`; production builds drop
 * both.
 */
export const DEV_FEEDBACK_CHANNELS = {
  capture: 'dev-feedback:capture',
  saveImage: 'dev-feedback:save-image',
  saveBatch: 'dev-feedback:save-batch',
  copy: 'dev-feedback:copy',
  linearOptions: 'dev-feedback:linear-options',
  linearConnect: 'dev-feedback:linear-connect',
  linearPush: 'dev-feedback:linear-push'
} as const

/** Someone a ticket can go to. An agent gets it as Linear's delegate and starts by itself. */
export type LinearAssignee = { id: string; name: string; agent: boolean; you: boolean }

export type LinearLabel = { id: string; name: string; color: string }

/** A label group of Linear ("Type"), or the labels in no group (`name` absent). */
export type LinearLabelGroup = { id: string; name?: string; /** At most one label of the group per ticket. */ single: boolean; labels: LinearLabel[] }

/** What the push form offers, read from Linear each time it opens, and what it starts with. */
export type LinearOptions = {
  assignees: LinearAssignee[]
  labelGroups: LinearLabelGroup[]
  /** The assignee picked at first: the agent installed last, else you. */
  assigneeId: string
  labelIds: string[]
}

/** The options, or what is wrong with the API key: none saved yet, or Linear refuses it. */
export type LinearOptionsResult = { options: LinearOptions } | { key: 'missing' | 'refused' }

/** The error of a push whose key Linear no longer takes: the form then asks for another. */
export const KEY_REFUSED = 'Linear refused the API key.'

/** Linear's priorities, by their number in its API. */
export const LINEAR_PRIORITIES = ['None', 'Urgent', 'High', 'Medium', 'Low'] as const

export type LinearTicketNote = {
  feedback: string
  /** Where in the app and in the code, for the agent: one fact a line. */
  details: string[]
  /** Absolute path of the PNG `saveImage` wrote. */
  screenshot?: string
}

export type LinearTicket = {
  /** The ticket's own id (a UUID v4), the same on every try, so a second one never makes a second ticket. */
  id: string
  title: string
  notes: LinearTicketNote[]
  assignee: Pick<LinearAssignee, 'id' | 'agent'> | null
  /** An index of `LINEAR_PRIORITIES`. */
  priority: number
  labelIds: string[]
}

/** A ticket as Linear shows it: "DUC-1567" and its address. */
export type LinearIssue = { identifier: string; url: string }

export interface DevFeedbackApi {
  /** A PNG of the app window, cropped to `rect` (CSS pixels of the window) when given. */
  capture(rect: Rect | null): Promise<Uint8Array>
  /** Writes `<repo>/.dev-feedback/<name>.png` and returns its absolute path. */
  saveImage(name: string, png: Uint8Array): Promise<string>
  /** Writes `<repo>/.dev-feedback/batch-<number>.md` and returns its absolute path. */
  saveBatch(number: number, markdown: string): Promise<string>
  /** Puts `text` on the system clipboard (works without the page having focus). */
  copy(text: string): Promise<void>
  linearOptions(): Promise<LinearOptionsResult>
  /** Checks a Linear API key and keeps it, encrypted with the OS keychain; a refused one is not kept. */
  linearConnect(key: string): Promise<LinearOptionsResult>
  /** Uploads the screenshots and creates the ticket. */
  linearPush(ticket: LinearTicket): Promise<LinearIssue>
}
