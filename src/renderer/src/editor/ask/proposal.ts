import { Extension } from '@tiptap/react'
import { closeHistory } from '@tiptap/pm/history'
import type { Node as PmNode, Slice } from '@tiptap/pm/model'
import { Plugin, PluginKey, TextSelection, type EditorState, type Transaction } from '@tiptap/pm/state'
import type { Step } from '@tiptap/pm/transform'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import { carryMarks, proposalChanges, proposalMarks, type ProposalMarks } from './proposal-diff'

/**
 * A change the agent proposes, shown in the document until the user accepts or discards it: the steps that made it
 * (on `before`), so Discard undoes them exactly and Accept makes them again as one step of undo.
 */
export interface Proposal {
  before: PmNode
  steps: Step[]
  /** The document each step was applied to. */
  docs: PmNode[]
  selection: { anchor: number; head: number }
  /** The proposed text, in the document as proposed. */
  from: number
  to: number
  marks: ProposalMarks
}

interface ProposalState {
  proposal: Proposal | null
  /** The answer so far, at the caret, while it is written. */
  stream: { pos: number; text: string } | null
  decorations: DecorationSet
}

type ProposalMeta = { proposal: Proposal | null } | { stream: { pos: number; text: string } | null }

export const proposalKey = new PluginKey<ProposalState>('noteProposal')

/** The proposal shown, if any. */
export const proposalOf = (state: EditorState): Proposal | null => proposalKey.getState(state)?.proposal ?? null

/** A transaction a proposal made (shown, discarded, or the stream): never the user's edit (`onChange` skips it). */
export const isProposalStep = (tr: Transaction) => tr.getMeta(proposalKey) !== undefined

const widget = (text: string, className: string) => () => {
  const span = document.createElement('span')
  span.className = className
  span.textContent = text
  return span
}

function decorate(doc: PmNode, proposal: Proposal | null, stream: ProposalState['stream']): DecorationSet {
  const decorations: Decoration[] = []
  if (proposal) {
    for (const { from, to } of proposal.marks.inserted) decorations.push(Decoration.inline(from, to, { class: 'note-ask-ins' }))
    for (const { at, text } of proposal.marks.deleted) decorations.push(Decoration.widget(at, widget(text, 'note-ask-del'), { side: -1, key: `del-${at}-${text}`, marks: [] }))
  }
  if (stream?.text) decorations.push(Decoration.widget(stream.pos, widget(stream.text, 'note-ask-ins note-ask-stream'), { side: 1, key: `stream-${stream.text.length}` }))
  return DecorationSet.create(doc, decorations)
}

/**
 * The proposal plugin: its diff as decorations (`.note-ask-ins` on the new words, the old ones struck through beside
 * them, `.note-ask-del`), no other edit while it shows (so Discard gives back exactly the text before), and Esc /
 * Mod-Enter to discard or accept (`onKey`).
 */
export function proposalPlugin(onKey: (key: 'accept' | 'discard') => boolean) {
  return new Plugin<ProposalState>({
    key: proposalKey,
    state: {
      init: () => ({ proposal: null, stream: null, decorations: DecorationSet.empty }),
      apply(tr, value) {
        const meta = tr.getMeta(proposalKey) as ProposalMeta | undefined
        let { proposal, stream } = value
        if (meta && 'proposal' in meta) proposal = meta.proposal
        if (meta && 'stream' in meta) stream = meta.stream
        else if (stream && tr.docChanged) stream = { ...stream, pos: tr.mapping.map(stream.pos) }
        if (!meta && !tr.docChanged) return value
        return { proposal, stream, decorations: decorate(tr.doc, proposal, stream) }
      }
    },
    // While a proposal shows, only its own steps change the text: Discard must give back exactly what was there.
    filterTransaction: (tr, state) => !tr.docChanged || !proposalOf(state) || isProposalStep(tr),
    props: {
      decorations: (state) => proposalKey.getState(state)?.decorations,
      handleKeyDown(view, event) {
        if (!proposalOf(view.state)) return false
        if (event.key === 'Escape') return onKey('discard')
        if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) return onKey('accept')
        return false
      }
    }
  })
}

/** The proposal plugin as a TipTap extension (NoteEditor adds it with `ask`). */
export const NoteProposals = Extension.create<{ onKey: (key: 'accept' | 'discard') => boolean }>({
  name: 'noteProposals',
  addOptions: () => ({ onKey: () => false }),
  addProseMirrorPlugins() {
    return [proposalPlugin((key) => this.options.onKey(key))]
  }
})

/**
 * Shows `slice` as the proposed replacement of `from`–`to`: the text changed in place, outside the undo history, the
 * old text's marks carried onto the words left unchanged. Null when there is a proposal already or it cannot apply.
 */
export function proposeTr(state: EditorState, from: number, to: number, slice: Slice): Transaction | null {
  if (proposalOf(state)) return null
  const tr = state.tr
  try {
    tr.replaceRange(from, to, slice)
  } catch {
    return null
  }
  if (!tr.docChanged) return null
  const start = tr.mapping.map(from, -1)
  const end = tr.mapping.map(to, 1)
  const changes = proposalChanges(state.doc, tr.doc, tr.mapping.maps)
  carryMarks(tr, state.doc, changes, start, end)
  const proposal: Proposal = {
    before: state.doc,
    steps: tr.steps.slice(),
    docs: tr.docs.slice(),
    selection: { anchor: state.selection.anchor, head: state.selection.head },
    from: start,
    to: end,
    marks: proposalMarks(state.doc, changes)
  }
  tr.setSelection(TextSelection.create(tr.doc, end))
  return tr.setMeta(proposalKey, { proposal, stream: null }).setMeta('addToHistory', false)
}

/** Takes the proposal back out: the document and selection exactly as before it, nothing in the undo history. */
export function discardTr(state: EditorState): Transaction | null {
  const proposal = proposalOf(state)
  if (!proposal) return null
  const tr = state.tr
  for (let i = proposal.steps.length - 1; i >= 0; i--) tr.step(proposal.steps[i].invert(proposal.docs[i]))
  const { anchor, head } = proposal.selection
  const size = tr.doc.content.size
  tr.setSelection(TextSelection.create(tr.doc, Math.min(anchor, size), Math.min(head, size)))
  return tr.setMeta(proposalKey, { proposal: null }).setMeta('addToHistory', false)
}

/** After `discardTr`: the proposal's steps made again, the user's edit this time, one step of undo. */
export function acceptTr(state: EditorState, proposal: Proposal): Transaction {
  const tr = state.tr
  for (const step of proposal.steps) tr.step(step)
  tr.setSelection(TextSelection.create(tr.doc, Math.min(proposal.to, tr.doc.content.size)))
  return closeHistory(tr).scrollIntoView()
}

/** Accepts the proposal shown: two transactions (the proposal out, then the change as the user's). */
export function acceptProposal(view: { state: EditorState; dispatch: (tr: Transaction) => void }): boolean {
  const proposal = proposalOf(view.state)
  const out = discardTr(view.state)
  if (!proposal || !out) return false
  view.dispatch(out)
  view.dispatch(acceptTr(view.state, proposal))
  return true
}

/** Discards the proposal shown. */
export function discardProposal(view: { state: EditorState; dispatch: (tr: Transaction) => void }): boolean {
  const tr = discardTr(view.state)
  if (tr) view.dispatch(tr)
  return !!tr
}

/** The answer so far, shown at `pos` while it is written (null: no more). */
export const streamTr = (state: EditorState, stream: { pos: number; text: string } | null) => state.tr.setMeta(proposalKey, { stream }).setMeta('addToHistory', false)

/** An edit of the user's, for `onChange`: a change to the text that no proposal made (shown, discarded, streamed). */
export const isUserEdit = (tr: Transaction) => tr.docChanged && !isProposalStep(tr)
