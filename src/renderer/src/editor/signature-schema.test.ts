import { describe, expect, it } from 'vitest'
import { getSchema, type JSONContent } from '@tiptap/react'
import { Node as PmNode, type DOMOutputSpec, type Schema, type TagParseRule } from '@tiptap/pm/model'
import { htmlTree, sameLayout, signatureOutput, type HtmlElement, type HtmlNode } from './html-tree'
import { writtenHtml } from './markdown-image'
import { noteBlocks } from './note-schema'

/*
 * The tests run in Node, without a DOM (HTML is text): the schema's parse rules are given elements read by `htmlTree`,
 * and its nodes are written by their `toDOM` specs. The built app is checked with `pnpm try`.
 */

const schema = getSchema(noteBlocks('html', undefined, 'signature'))
const mailSchema = getSchema(noteBlocks('html', undefined, 'mail'))

const escape = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/** A spec written as HTML, `inner` in its hole. */
function written(spec: DOMOutputSpec, inner: string): string {
  if (typeof spec === 'string') return escape(spec)
  const [tag, ...rest] = spec as [string, ...unknown[]]
  const attrs = rest[0] && typeof rest[0] === 'object' && !Array.isArray(rest[0]) ? (rest.shift() as Record<string, unknown>) : {}
  const open = `<${tag}${Object.entries(attrs)
    .filter(([, v]) => v !== null && v !== undefined)
    .map(([k, v]) => ` ${k}="${escape(String(v))}"`)
    .join('')}>`
  if (tag === 'img' || tag === 'br' || tag === 'hr') return open
  return `${open}${rest.map((child) => (child === 0 ? inner : written(child as DOMOutputSpec, inner))).join('')}</${tag}>`
}

/** A node as the editor's `getHTML` writes it. */
function html(node: PmNode): string {
  if (node.isText) return node.marks.reduceRight((inner, mark) => written(mark.type.spec.toDOM!(mark, true), inner), escape(node.text!))
  let inner = ''
  node.forEach((child) => (inner += html(child)))
  return node.type.name === 'doc' ? inner : written(node.type.spec.toDOM!(node), inner)
}

/** The fake element a parse rule reads: enough of HTMLElement for the rules of this schema. */
function element(node: HtmlElement): HTMLElement {
  const style = Object.fromEntries((node.attrs.get('style') ?? '').split(';').flatMap((d) => {
    const [p, ...v] = d.split(':')
    return p?.trim() ? [[p.trim().replace(/-(\w)/g, (_, c: string) => c.toUpperCase()), v.join(':').trim()]] : []
  }))
  const children = node.children.filter((c): c is HtmlElement => typeof c !== 'string').map(element)
  const outer = (n: HtmlNode): string => {
    if (typeof n === 'string') return escape(n)
    const open = `<${n.tag}${[...n.attrs].map(([k, v]) => ` ${k}="${escape(v)}"`).join('')}>`
    return n.tag === 'img' || n.tag === 'br' ? open : `${open}${n.children.map(outer).join('')}</${n.tag}>`
  }
  return {
    localName: node.tag,
    tagName: node.tag.toUpperCase(),
    nodeName: node.tag.toUpperCase(),
    getAttribute: (name: string) => node.attrs.get(name) ?? null,
    hasAttribute: (name: string) => node.attrs.has(name),
    style,
    children,
    outerHTML: outer(node),
    innerHTML: node.children.map(outer).join('')
  } as unknown as HTMLElement
}

/** The node or mark a tag of `html` is read as, with its attributes (the highest-priority rule that takes it). */
function parsed(target: Schema, html: string): { name: string; attrs: Record<string, unknown> } | null {
  const node = htmlTree(html).children[0] as HtmlElement
  const el = element(node)
  const rules = [
    ...Object.values(target.nodes).flatMap((type) => (type.spec.parseDOM ?? []).map((rule) => ({ rule, type }))),
    ...Object.values(target.marks).flatMap((type) => (type.spec.parseDOM ?? []).map((rule) => ({ rule, type })))
  ]
    .filter(({ rule }) => 'tag' in rule && rule.tag)
    .sort((a, b) => (b.rule.priority ?? 50) - (a.rule.priority ?? 50))
  for (const { rule, type } of rules) {
    const tagRule = rule as TagParseRule
    const [tag, attr] = /^([\w-]+|)(?:\[([\w-]+)\])?$/.exec(tagRule.tag!.split(/[,\s]/)[0])!.slice(1)
    if (tag && tag !== node.tag) continue
    if (attr && !node.attrs.has(attr)) continue
    const attrs = tagRule.getAttrs ? tagRule.getAttrs(el) : {}
    if (attrs === false) continue
    return { name: type.name, attrs: { ...(attrs ?? {}) } }
  }
  return null
}

const doc = (...content: JSONContent[]) => PmNode.fromJSON(schema, { type: 'doc', content })
const text = (words: string, marks?: JSONContent['marks']) => ({ type: 'text', text: words, ...(marks && { marks }) })
const line = (attrs: Record<string, unknown>, ...content: JSONContent[]) => ({ type: 'paragraph', attrs, content })
const cell = (attrs: Record<string, unknown>, ...content: JSONContent[]) => ({ type: 'tableCell', attrs, content })

/** A generator's signature, as the editor holds it once read. */
const GENERATED = doc(
  {
    type: 'table',
    attrs: { cellpadding: '0', cellspacing: '0', border: '0', style: 'font-family: Arial' },
    content: [
      {
        type: 'tableRow',
        content: [
          cell({ valign: 'top', style: 'padding-right: 12px; border-right: 2px solid #1a73e8' }, line({}, { type: 'image', attrs: { src: 'https://cdn.test/logo.png', alt: 'Acme', width: '80', height: '80', style: 'border-radius: 40px' } })),
          cell(
            { valign: 'top', style: 'padding-left: 12px' },
            line({}, text('Ann Lee', [{ type: 'bold' }, { type: 'textStyle', attrs: { color: '#1a73e8', fontSize: '16px' } }])),
            line({}, text('Head of Sales')),
            line({}, text('acme.test', [{ type: 'link', attrs: { href: 'https://acme.test', style: 'color: #888; text-decoration: none' } }]))
          )
        ]
      }
    ]
  },
  line({})
)

describe('signature mode', () => {
  it('has tables, a box of blocks and the mail marks, but no code nor to-dos', () => {
    expect(Object.keys(schema.nodes)).toEqual(expect.arrayContaining(['table', 'tableRow', 'tableCell', 'tableHeader', 'signatureBox', 'image']))
    expect(Object.keys(schema.nodes)).not.toEqual(expect.arrayContaining(['codeBlock']))
    expect(Object.keys(schema.nodes)).not.toContain('taskList')
    expect(Object.keys(schema.marks)).toEqual(expect.arrayContaining(['bold', 'italic', 'textStyle', 'link']))
    expect(Object.keys(schema.marks)).not.toContain('code')
    expect(Object.keys(schema.nodes)).not.toContain('signatureBlock')
    // The default block is the line.
    expect(schema.topNodeType.contentMatch.defaultType?.name).toBe('paragraph')
  })

  it('writes a generator’s table back as it was read: layout attributes, cell styles, sized pictures, styled links', () => {
    const out = signatureOutput(writtenHtml(html(GENERATED)))
    expect(out).not.toContain('colgroup')
    expect(out).not.toContain('min-width')
    expect(
      sameLayout(
        out,
        `<table cellpadding="0" cellspacing="0" border="0" style="font-family: Arial"><tr>
          <td valign="top" style="padding-right: 12px; border-right: 2px solid #1a73e8"><img src="https://cdn.test/logo.png" alt="Acme" width="80" height="80" style="border-radius: 40px"></td>
          <td valign="top" style="padding-left: 12px">
            <div><b><span style="color: #1a73e8; font-size: 16px">Ann Lee</span></b></div>
            <div>Head of Sales</div>
            <div><a href="https://acme.test" style="color: #888; text-decoration: none">acme.test</a></div>
          </td></tr></table>`
      )
    ).toBe(true)
  })

  it('writes a line as a <div>, a line read from a <p> as a <p>, and an empty one with its <br>', () => {
    const out = signatureOutput(html(doc(line({}, text('Ann')), line({ tag: 'p' }, text('Acme')), line({}), line({}, text('Call me')), line({}))))
    expect(out).toBe('<div>Ann</div><p>Acme</p><div><br></div><div>Call me</div>')
  })

  it('holds a grid as editable columns and writes it back as pasted: the same layout, nothing lost (onFit says it fits)', () => {
    const grid = '<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px"><div>Sam Okafor</div><div>Harbourline Shipping</div></div>'
    const box = parsed(schema, grid)
    expect(box).toMatchObject({ name: 'signatureBox', attrs: { style: 'display: grid; grid-template-columns: 1fr 1fr; gap: 8px' } })
    const columns = parsed(schema, '<div>Sam Okafor</div>')
    expect(columns).toMatchObject({ name: 'paragraph', attrs: { tag: 'div' } })
    const held = doc({ type: 'signatureBox', attrs: box!.attrs, content: [line(columns!.attrs, text('Sam Okafor')), line(columns!.attrs, text('Harbourline Shipping'))] })
    const out = signatureOutput(writtenHtml(html(held)))
    expect(out).toBe('<div style="display: grid; grid-template-columns: 1fr 1fr; gap: 8px"><div>Sam Okafor</div><div>Harbourline Shipping</div></div>')
    expect(sameLayout(out, grid)).toBe(true)
  })

  it('reads a line from a <div> without blocks, and a box from a <div> that holds some', () => {
    expect(parsed(schema, '<div style="color: red">Ann</div>')).toMatchObject({ name: 'paragraph', attrs: { tag: 'div', style: 'color: red' } })
    expect(parsed(schema, '<p>Ann</p>')).toMatchObject({ name: 'paragraph', attrs: { tag: 'p' } })
    expect(parsed(schema, '<div style="border-left: 2px solid #ccc; padding-left: 8px"><div>Ann</div><div>Acme</div></div>')).toMatchObject({
      name: 'signatureBox',
      attrs: { style: 'border-left: 2px solid #ccc; padding-left: 8px' }
    })
  })

  it('reads a cell’s layout attributes and cleaned style, a span’s spans', () => {
    expect(parsed(schema, '<td valign="top" width="120" bgcolor="#eee" colspan="2" style="padding: 4px; position: absolute">A</td>')).toMatchObject({
      name: 'tableCell',
      attrs: { valign: 'top', width: '120', bgcolor: '#eee', colspan: 2, rowspan: 1, style: 'padding: 4px' }
    })
    expect(parsed(schema, '<table cellpadding="0" cellspacing="0" border="0" width="400"><tr><td>A</td></tr></table>')).toMatchObject({
      name: 'table',
      attrs: { cellpadding: '0', cellspacing: '0', border: '0', width: '400' }
    })
  })

  it('reads a picture with its size and style, and a span’s colour and size apart from the rest of its style', () => {
    expect(parsed(schema, '<img src="https://cdn.test/a.png" width="80" height="40" style="border-radius: 4px; behavior: url(x)">')).toMatchObject({
      name: 'image',
      attrs: { src: 'https://cdn.test/a.png', width: '80', height: '40', style: 'border-radius: 4px' }
    })
    expect(parsed(schema, '<span style="color: #1a73e8; font-size: 16px; letter-spacing: 1px">A</span>')).toMatchObject({
      name: 'textStyle',
      attrs: { color: '#1a73e8', fontSize: '16px', style: 'letter-spacing: 1px' }
    })
  })

  it('reads a styled link with its style', () => {
    expect(parsed(schema, '<a href="https://acme.test" style="color: #888; text-decoration: none">A</a>')).toMatchObject({ name: 'link', attrs: { href: 'https://acme.test', style: 'color: #888; text-decoration: none' } })
  })
})

describe('mail mode is unchanged by signatures', () => {
  it('has no tables nor box, and its lines are <p>', () => {
    expect(Object.keys(mailSchema.nodes)).not.toContain('table')
    expect(Object.keys(mailSchema.nodes)).not.toContain('signatureBox')
    expect(Object.keys(mailSchema.nodes)).toContain('signatureBlock')
    expect(parsed(mailSchema, '<div>Ann</div>')).toBeNull()
    const line = PmNode.fromJSON(mailSchema, { type: 'doc', content: [{ type: 'paragraph', content: [text('Ann')] }] })
    expect(html(line)).toBe('<p>Ann</p>')
  })

  it('keeps no style on a block or a link', () => {
    expect(parsed(mailSchema, '<p style="color: red">Ann</p>')?.attrs).not.toHaveProperty('style')
    expect(parsed(mailSchema, '<a href="https://acme.test" style="color: red">A</a>')?.attrs).not.toHaveProperty('style')
  })
})
