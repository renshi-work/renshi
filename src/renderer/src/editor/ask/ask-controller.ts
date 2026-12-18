import type { Fragment, Schema } from '@tiptap/pm/model'
import type { EditorState, Transaction } from '@tiptap/pm/state'
import { errorMessage } from '@/lib/errors'
import { answerText, fitAnswer, wordCount } from './answer-html'
import { acceptProposal, discardProposal, proposalOf, proposeTr, streamTr } from './proposal'

/** A ready-made instruction (SDK 1.6 `WritePreset`). */
export type AskPreset = 'shorter' | 'clearer' | 'friendlier' | 'fix' | 'translate'

/** What the editor asks the agent to write (SDK 1.6 `WriteRequest`): the user's words, the selection as HTML. */
export interface AskRequest {
  instruction: string
  text?: string
  format: 'html'
  preset?: AskPreset
}

/** How an editor gets text written (an app's `RichTextEditorProps.ask`): `run` asks the agent, usually through `write`. */
export interface NoteAsk {
  presets?: AskPreset[]
  run(request: AskRequest, options: { signal: AbortSignal; onText?: (text: string) => void }): Promise<{ html: string; agent?: string }>
}

/** The user's answer to a proposed change. */
export type ProposalOutcome = 'accepted' | 'discarded' | 'retry'

/** A range of the text the agent works on (`from === to`: at the caret), kept in step with the edits. */
export interface AskTarget {
  from: number
  to: number
}

/**
 * Where Ask agent is: `open` over a selection (the presets and a field under the bar), `line` at the caret (⌘J: "Tell the
 * agent what to write"), `writing`, `failed`, `proposed` (Accept / Retry / Discard in the bar's place).
 */
export type AskPhase =
  | { kind: 'idle' }
  | { kind: 'open' | 'line'; target: AskTarget; instruction: string }
  | { kind: 'writing'; target: AskTarget; instruction: string; label: string; preset?: AskPreset }
  | { kind: 'failed'; target: AskTarget; instruction: string; label: string; preset?: AskPreset; message: string }
  | { kind: 'proposed'; target: AskTarget; label: string; agent?: string; words?: [number, number] }

/** The editor as the controller drives it (TipTap's `Editor`; a test's own). */
export interface AskEditor {
  readonly state: EditorState
  readonly schema: Schema
  readonly isEditable: boolean
  readonly isDestroyed: boolean
  dispatch(tr: Transaction): void
  focus(): void
}

/** What only the page can do: the selection as HTML, an answer's HTML read by the schema. */
export interface AskDom {
  html(state: EditorState, from: number, to: number): string
  parse(schema: Schema, html: string): Fragment
}

export const PRESET_INSTRUCTIONS: Record<Exclude<AskPreset, 'translate'>, { label: string; instruction: string }> = {
  shorter: { label: 'Shorter', instruction: 'Make it shorter.' },
  clearer: { label: 'Clearer', instruction: 'Make it clearer.' },
  friendlier: { label: 'Friendlier', instruction: 'Make it friendlier.' },
  fix: { label: 'Fix', instruction: 'Fix the spelling and grammar, nothing else.' }
}

const IDLE: AskPhase = { kind: 'idle' }

/**
 * Ask agent in one editor: the selection's rewrite and the caret's ⌘J, through the app's `run`, its answer shown as a
 * proposal (`proposal.ts`) to accept, retry or discard. A store for React (`subscribe`, `phase`).
 */
export class AskController {
  private current: AskPhase = IDLE
  private listeners = new Set<() => void>()
  private abort: AbortController | null = null
  private settle: ((outcome: ProposalOutcome) => void) | null = null

  constructor(
    private editor: AskEditor,
    private ask: () => NoteAsk | undefined,
    private dom: AskDom
  ) {}

  phase = (): AskPhase => this.current
  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => void this.listeners.delete(listener)
  }

  /** The bar shows the controller (its panel, the caret's line, the proposal) rather than the marks alone. */
  get active() {
    return this.current.kind !== 'idle'
  }

  /** Keeps the target on its text through edits (a transaction of the editor's). */
  mapThrough(tr: Transaction) {
    const phase = this.current
    if (phase.kind === 'idle' || !tr.docChanged || phase.kind === 'proposed') return
    const from = tr.mapping.map(phase.target.from, phase.target.from === phase.target.to ? 1 : -1)
    this.set({ ...phase, target: { from, to: Math.max(from, tr.mapping.map(phase.target.to, 1)) } })
  }

  /**
   * Opens Ask agent over the selection, else the caret's line, `instruction` in its field. False when there is nothing to
   * open (no `ask`, read-only, or busy with another).
   */
  open(instruction = ''): boolean {
    if (!this.ask() || !this.editor.isEditable || this.current.kind !== 'idle') return false
    const { from, to, empty } = this.editor.state.selection
    this.set({ kind: empty ? 'line' : 'open', target: { from, to }, instruction })
    return true
  }

  /** Closes it: what is being written is dropped, a proposal discarded. */
  close() {
    if (this.current.kind === 'proposed') return this.answer('discarded')
    this.abort?.abort()
    this.abort = null
    this.clearStream()
    this.set(IDLE)
    this.editor.focus()
  }

  /** Asks the agent: `instruction` (a preset's words, or the user's) on the target. */
  async submit(instruction: string, preset?: AskPreset, label = instruction): Promise<void> {
    const ask = this.ask()
    const phase = this.current
    if (!ask || !instruction.trim() || (phase.kind !== 'open' && phase.kind !== 'line' && phase.kind !== 'failed')) return
    const { target } = phase
    const caret = target.from === target.to
    const abort = new AbortController()
    this.abort = abort
    this.set({ kind: 'writing', target, instruction, label, ...(preset && { preset }) })
    const request: AskRequest = {
      instruction: instruction.trim(),
      format: 'html',
      ...(!caret && { text: this.dom.html(this.editor.state, target.from, target.to) }),
      ...(preset && { preset })
    }
    let answer: { html: string; agent?: string }
    try {
      answer = await ask.run(request, {
        signal: abort.signal,
        onText: caret ? (text) => !abort.signal.aborted && this.stream(answerText(text)) : undefined
      })
    } catch (err) {
      if (abort.signal.aborted) return
      this.clearStream()
      this.abort = null
      this.set({ kind: 'failed', target: this.targetNow(target), instruction, label, ...(preset && { preset }), message: errorMessage(err) })
      return
    }
    if (abort.signal.aborted) return
    this.abort = null
    this.clearStream()
    const now = this.targetNow(target)
    let outcome: ProposalOutcome
    try {
      outcome = await this.propose(caret ? 'caret' : now, answer.html, { label, agent: answer.agent })
    } catch (err) {
      this.set({ kind: 'failed', target: now, instruction, label, ...(preset && { preset }), message: errorMessage(err) })
      return
    }
    if (outcome === 'retry') {
      this.set({ kind: caret ? 'line' : 'open', target: now, instruction })
      return this.submit(instruction, preset, label)
    }
  }

  /** Stops what is being written: back to the field, its words kept. */
  stop() {
    const phase = this.current
    if (phase.kind !== 'writing') return
    this.abort?.abort()
    this.abort = null
    this.clearStream()
    this.set({ kind: phase.target.from === phase.target.to ? 'line' : 'open', target: phase.target, instruction: phase.instruction })
  }

  /**
   * Shows `html` as the proposed change of `range` (or text at the caret) until the user answers. Rejects when the answer
   * is empty or cannot go there.
   */
  propose(range: AskTarget | 'caret', html: string, meta: { label?: string; agent?: string } = {}): Promise<ProposalOutcome> {
    const { state } = this.editor
    if (this.editor.isDestroyed || proposalOf(state)) return Promise.reject(new Error('A change is already proposed.'))
    const size = state.doc.content.size
    const target = range === 'caret' ? { from: state.selection.head, to: state.selection.head } : { from: Math.max(0, Math.min(range.from, size)), to: Math.max(0, Math.min(range.to, size)) }
    if (target.from > target.to) return Promise.reject(new Error('That range is not in the text.'))
    const answer = this.dom.parse(this.editor.schema, html)
    if (!answer.size || !answer.textBetween(0, answer.size, ' ', ' ').trim()) return Promise.reject(new Error('The agent wrote nothing.'))
    const tr = proposeTr(state, target.from, target.to, fitAnswer(state.doc, target.from, target.to, answer))
    if (!tr) return Promise.reject(new Error('The answer does not fit there.'))
    const proposal = proposalOf(state.apply(tr))!
    const words: [number, number] | undefined =
      target.from === target.to ? undefined : [wordCount(state.doc.textBetween(target.from, target.to, ' ', ' ')), wordCount(tr.doc.textBetween(proposal.from, proposal.to, ' ', ' '))]
    this.editor.dispatch(tr)
    this.set({ kind: 'proposed', target: { from: proposal.from, to: proposal.to }, label: meta.label ?? 'Suggested change', ...(meta.agent && { agent: meta.agent }), ...(words && { words }) })
    this.editor.focus()
    return new Promise((resolve) => {
      this.settle = resolve
    })
  }

  /** The user's answer to the proposal shown. */
  answer(outcome: ProposalOutcome) {
    if (this.current.kind !== 'proposed') return
    const done = outcome === 'accepted' ? acceptProposal(this.editor) : discardProposal(this.editor)
    if (!done && !this.editor.isDestroyed && proposalOf(this.editor.state)) return
    const settle = this.settle
    this.settle = null
    this.set(IDLE)
    this.editor.focus()
    settle?.(outcome)
  }

  /** The editor goes: whatever is asked or shown ends (a proposal counts as discarded). */
  dispose() {
    this.abort?.abort()
    const settle = this.settle
    this.settle = null
    this.current = IDLE
    settle?.('discarded')
  }

  private targetNow(target: AskTarget): AskTarget {
    const phase = this.current
    return 'target' in phase ? phase.target : target
  }

  private stream(text: string) {
    const phase = this.current
    if (phase.kind !== 'writing') return
    this.editor.dispatch(streamTr(this.editor.state, { pos: phase.target.from, text }))
  }

  private clearStream() {
    if (!this.editor.isDestroyed) this.editor.dispatch(streamTr(this.editor.state, null))
  }

  private set(next: AskPhase) {
    this.current = next
    for (const listener of this.listeners) listener()
  }
}
