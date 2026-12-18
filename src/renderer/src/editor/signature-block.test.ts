import { describe, expect, it } from 'vitest'
import { getSchema, type JSONContent } from '@tiptap/react'
import { Node as PmNode } from '@tiptap/pm/model'
import { EditorState } from '@tiptap/pm/state'
import { history, undo } from '@tiptap/pm/history'
import { tagAttributes } from './html-tree'
import { noteBlocks } from './note-schema'
import { currentSignature, findSignatureBlock, setSignatureTr, signatureBlockHtml, signatureFixTr, signatureMarked, writtenSignature } from './signature-block'

const schema = getSchema(noteBlocks('html', undefined, 'mail'))

/** A signature as Mail stores it: a generator's HTML, quotes, entities and odd spacing kept exactly. */
const INNER = `<table cellpadding="0" style='font-family: "Segoe UI"'>\n  <tr><td>Ann &amp; co<br/></td></tr>\n</table><div><br></div>`
const BLOCK = { id: 'sig-1', name: 'Work & "main"', html: INNER }
const BODY = `<p>Hello Bob,</p><p></p>${signatureBlockHtml(BLOCK)}`

describe('the block in the text', () => {
  it('is found by its tags, nested divs counted, the last one when there are several', () => {
    const found = findSignatureBlock(BODY)!
    expect(found).toMatchObject({ id: 'sig-1', name: 'Work & "main"' })
    expect(BODY.slice(...found.inner)).toBe(INNER)
    expect(BODY.slice(found.start, found.end)).toBe(signatureBlockHtml(BLOCK))
    const two = `${signatureBlockHtml({ id: 'a', name: 'A', html: '<div><div>x</div></div>' })}<p>t</p>${signatureBlockHtml({ id: 'b', name: 'B', html: 'y' })}`
    expect(findSignatureBlock(two)?.id).toBe('b')
    expect(findSignatureBlock('<p>no signature</p>')).toBeUndefined()
    // A div written in a script's text is no div.
    expect(findSignatureBlock(signatureBlockHtml({ id: 'c', name: 'C', html: '<script>"</div>"</script>z' }))?.inner).toBeDefined()
  })

  it('comes back from the editor with its inside exactly as given', () => {
    const marked = signatureMarked(BODY)
    expect(marked.startsWith('<p>Hello Bob,</p><p></p><div ')).toBe(true)
    // The editor reads the marked div's attributes and writes them again (escaped as a DOM writes them).
    const block = findSignatureBlock(marked)!
    const attrs = tagAttributes(marked.slice(block.start, block.inner[0]).slice(4, -1))
    const node = schema.nodes.signatureBlock.create({ id: attrs.get('data-renshi-signature'), name: attrs.get('data-renshi-signature-name'), html: attrs.get('data-renshi-signature-html') })
    const [tag, rendered] = node.type.spec.toDOM!(node) as [string, Record<string, string>]
    const escape = (v: string) => v.replace(/&/g, '&amp;').replace(/"/g, '&quot;')
    const editorHtml = `<p>Hello Bob,</p><p></p><${tag}${Object.entries(rendered).map(([k, v]) => ` ${k}="${escape(v)}"`).join('')}></${tag}>`
    expect(writtenSignature(editorHtml)).toBe(BODY)
  })

  it('leaves text without a block as it is', () => {
    expect(signatureMarked('<p>Hi</p>')).toBe('<p>Hi</p>')
    expect(writtenSignature('<p>Hi</p><div></div>')).toBe('<p>Hi</p><div></div>')
  })
})

const p = (words?: string): JSONContent => ({ type: 'paragraph', ...(words && { content: [{ type: 'text', text: words }] }) })
const sig = (id: string, html = `<b>${id}</b>`): JSONContent => ({ type: 'signatureBlock', attrs: { id, name: id.toUpperCase(), html } })
const stateOf = (...content: JSONContent[]) => EditorState.create({ doc: PmNode.fromJSON(schema, { type: 'doc', content }), plugins: [history()] })
const shape = (state: EditorState) => state.doc.content.content.map((n) => (n.type.name === 'signatureBlock' ? `sig:${n.attrs.id}` : n.textContent || '¶'))

describe('setSignatureTr', () => {
  it('swaps the block for another, as one step of undo', () => {
    const state = stateOf(p('Hi'), p(), sig('a'))
    const after = state.apply(setSignatureTr(state, { id: 'b', name: 'B', html: '<i>b</i>' })!)
    expect(shape(after)).toEqual(['Hi', '¶', 'sig:b'])
    expect(currentSignature(after)).toEqual({ id: 'b', name: 'B', html: '<i>b</i>' })
    let undone = after
    undo(after, (tr) => (undone = after.apply(tr)))
    expect(shape(undone)).toEqual(['Hi', '¶', 'sig:a'])
  })

  it('adds one at the end, in a last empty line’s place, and takes it out with null', () => {
    const empty = stateOf(p('Hi'), p())
    const added = empty.apply(setSignatureTr(empty, { id: 'a', name: 'A', html: 'a' })!)
    expect(shape(added)).toEqual(['Hi', 'sig:a'])
    const typed = stateOf(p('Hi'))
    expect(shape(typed.apply(setSignatureTr(typed, { id: 'a', name: 'A', html: 'a' })!))).toEqual(['Hi', 'sig:a'])
    const none = added.apply(setSignatureTr(added, null)!)
    expect(shape(none)).toEqual(['Hi'])
    expect(currentSignature(none)).toBeNull()
  })

  it('changes nothing when the block is already that one, or there is none to take out', () => {
    const state = stateOf(p('Hi'), sig('a'))
    expect(setSignatureTr(state, { id: 'a', name: 'A', html: '<b>a</b>' })).toBeNull()
    expect(setSignatureTr(stateOf(p('Hi')), null)).toBeNull()
  })
})

describe('signatureFixTr', () => {
  it('keeps one block, last, with a line before it', () => {
    const moved = stateOf(p('Hi'), sig('a'), p('after'))
    expect(shape(moved.apply(signatureFixTr(moved)!))).toEqual(['Hi', 'after', 'sig:a'])
    const two = stateOf(sig('a'), p('Hi'), sig('b'))
    expect(shape(two.apply(signatureFixTr(two)!))).toEqual(['Hi', 'sig:b'])
    const alone = stateOf(sig('a'))
    expect(shape(alone.apply(signatureFixTr(alone)!))).toEqual(['¶', 'sig:a'])
  })

  it('leaves a text that is right as it is', () => {
    expect(signatureFixTr(stateOf(p('Hi'), sig('a')))).toBeNull()
    expect(signatureFixTr(stateOf(p('Hi')))).toBeNull()
  })
})
