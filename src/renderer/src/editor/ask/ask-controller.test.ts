import { describe, expect, it } from 'vitest'
import { getSchema } from '@tiptap/react'
import { Fragment, Node, type Schema } from '@tiptap/pm/model'
import { EditorState, TextSelection, type Transaction } from '@tiptap/pm/state'
import { history, undo, undoDepth } from '@tiptap/pm/history'
import { noteBlocks } from '../note-schema'
import { AskController, type AskRequest, type NoteAsk } from './ask-controller'
import { isUserEdit, proposalOf, proposalPlugin } from './proposal'

const schema: Schema = getSchema(noteBlocks('html', undefined, 'mail'))
const para = (text: string) => ({ type: 'paragraph', content: text ? [{ type: 'text', text }] : [] })
const docOf = (...lines: string[]) => Node.fromJSON(schema, { type: 'doc', content: lines.map(para) })

// The page's part, without a DOM: the selection as its text, an answer's paragraphs one per line.
const dom = {
  html: (state: EditorState, from: number, to: number) => state.doc.textBetween(from, to, '\n'),
  parse: (s: Schema, html: string) => Fragment.fromArray(html.split('\n').map((line) => s.node('paragraph', null, line ? [s.text(line)] : [])))
}

/** A fake `run`: each call waits for the test to answer it (`reply`, `fail`), with what it was asked. */
function fakeRun() {
  const calls: { request: AskRequest; signal: AbortSignal; onText?: (text: string) => void; reply: (html: string) => void; fail: (err: Error) => void }[] = []
  const ask: NoteAsk = {
    run: (request, { signal, onText }) =>
      new Promise((resolve, reject) => {
        calls.push({ request, signal, onText, reply: (html) => resolve({ html, agent: 'Claude Code' }), fail: reject })
      })
  }
  return { ask, calls }
}

function setup(d: Node, from: number, to = from, ask?: NoteAsk) {
  let state = EditorState.create({ doc: d, schema, plugins: [history(), proposalPlugin(() => false)] })
  state = state.apply(state.tr.setSelection(TextSelection.create(d, from, to)))
  const editor = {
    edits: 0,
    focused: 0,
    get state() {
      return state
    },
    schema,
    isEditable: true,
    isDestroyed: false,
    dispatch(tr: Transaction) {
      const applied = state.applyTransaction(tr)
      editor.edits += applied.transactions.filter(isUserEdit).length
      state = applied.state
    },
    focus() {
      editor.focused++
    }
  }
  return { editor, asker: new AskController(editor, () => ask, dom) }
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 0))
const LETTER = docOf('Hi Rui,', 'I just wanted to say that Friday works.', 'Best, Sam')
const SENTENCE = { from: 10, to: 49 } // "I just wanted to say that Friday works."

describe('Ask agent', () => {
  it('sends the selection with a preset and proposes the answer; Accept keeps it as one step of undo', async () => {
    const { ask, calls } = fakeRun()
    const { editor, asker } = setup(LETTER, SENTENCE.from, SENTENCE.to, ask)
    expect(editor.state.doc.textBetween(SENTENCE.from, SENTENCE.to)).toBe('I just wanted to say that Friday works.')
    expect(asker.open()).toBe(true)
    expect(asker.phase().kind).toBe('open')
    const done = asker.submit('Make it shorter.', 'shorter', 'Shorter')
    expect(asker.phase().kind).toBe('writing')
    expect(calls[0].request).toEqual({ instruction: 'Make it shorter.', format: 'html', text: 'I just wanted to say that Friday works.', preset: 'shorter' })
    expect(calls[0].onText).toBeUndefined()
    calls[0].reply('Friday works.')
    await tick()
    const phase = asker.phase()
    expect(phase).toMatchObject({ kind: 'proposed', label: 'Shorter', agent: 'Claude Code', words: [8, 2] })
    expect(editor.edits).toBe(0)
    asker.answer('accepted')
    await done
    expect(asker.phase().kind).toBe('idle')
    expect(editor.state.doc.child(1).textContent).toBe('Friday works.')
    expect(editor.edits).toBe(1)
    expect(undoDepth(editor.state)).toBe(1)
    undo(editor.state, (tr) => editor.dispatch(tr))
    expect(editor.state.doc.eq(LETTER)).toBe(true)
  })

  it('asks again on Retry, and Discard leaves the text as it was', async () => {
    const { ask, calls } = fakeRun()
    const { editor, asker } = setup(LETTER, SENTENCE.from, SENTENCE.to, ask)
    asker.open()
    const done = asker.submit('Make it friendlier.')
    calls[0].reply('Friday is great!')
    await tick()
    asker.answer('retry')
    await tick()
    expect(editor.state.doc.eq(LETTER)).toBe(true)
    expect(calls).toHaveLength(2)
    expect(calls[1].request.text).toBe('I just wanted to say that Friday works.')
    calls[1].reply('Friday suits me!')
    await tick()
    expect(proposalOf(editor.state)).toBeTruthy()
    asker.close()
    await done
    expect(asker.phase().kind).toBe('idle')
    expect(editor.state.doc.eq(LETTER)).toBe(true)
    expect(editor.edits).toBe(0)
    expect(undoDepth(editor.state)).toBe(0)
  })

  it('streams at the caret, then proposes what was written there', async () => {
    const { ask, calls } = fakeRun()
    const end = LETTER.child(0).nodeSize - 1
    const { editor, asker } = setup(LETTER, end, end, ask)
    expect(asker.open()).toBe(true)
    expect(asker.phase().kind).toBe('line')
    const done = asker.submit('Say hello')
    expect(calls[0].request).toEqual({ instruction: 'Say hello', format: 'html' })
    calls[0].onText!('<p> Hello</p>')
    expect(editor.state.doc.eq(LETTER)).toBe(true) // shown as a decoration, not in the text
    calls[0].reply(' Hello there.')
    await tick()
    expect(asker.phase().kind).toBe('proposed')
    asker.answer('accepted')
    await done
    expect(editor.state.doc.child(0).textContent).toBe('Hi Rui, Hello there.')
    expect(editor.edits).toBe(1)
  })

  it('Stop aborts the request and goes back to the field with its words', async () => {
    const { ask, calls } = fakeRun()
    const { editor, asker } = setup(LETTER, SENTENCE.from, SENTENCE.to, ask)
    asker.open()
    const done = asker.submit('Make it clearer.')
    asker.stop()
    expect(calls[0].signal.aborted).toBe(true)
    expect(asker.phase()).toMatchObject({ kind: 'open', instruction: 'Make it clearer.' })
    calls[0].fail(new Error('aborted'))
    await done
    expect(asker.phase().kind).toBe('open')
    expect(editor.state.doc.eq(LETTER)).toBe(true)
  })

  it('a failure shows its message and can be retried', async () => {
    const { ask, calls } = fakeRun()
    const { asker } = setup(LETTER, SENTENCE.from, SENTENCE.to, ask)
    asker.open()
    const first = asker.submit('Fix it.')
    calls.at(-1)!.fail(new Error('The agent is not connected.'))
    await first
    expect(asker.phase()).toMatchObject({ kind: 'failed', message: 'The agent is not connected.' })
    const again = asker.submit('Fix it.')
    expect(asker.phase().kind).toBe('writing')
    calls.at(-1)!.reply('')
    await again
    expect(asker.phase()).toMatchObject({ kind: 'failed', message: 'The agent wrote nothing.' })
  })

  it('opens nothing without ask, read-only, or while busy', () => {
    expect(setup(LETTER, 1).asker.open()).toBe(false)
    const { editor, asker } = setup(LETTER, 1, 1, fakeRun().ask)
    editor.isEditable = false
    expect(asker.open()).toBe(false)
    editor.isEditable = true
    expect(asker.open()).toBe(true)
    expect(asker.open()).toBe(false)
  })
})
