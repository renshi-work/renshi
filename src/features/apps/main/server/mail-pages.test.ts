import { describe, expect, it } from 'vitest'
import { copyTime, listTime, messageTime, recipientsLine, replyAllUseful, sizeText } from '../../../../../resources/apps/vqa/mail/format'
import {
  cleanCss,
  cleanSrcset,
  imageUrl,
  isDesigned,
  linkHref,
  linkParts,
  sanitize,
  splitQuotedText,
  type SafeElement,
  type SafeNode
} from '../../../../../resources/apps/vqa/mail/safe-html'

/** Mail's pure page helpers (resources/apps/vqa/mail): times, people, and making a stranger's HTML safe. */

// ---- a tree with the members `sanitize` uses -------------------------------------------------------------------------

class FakeNode implements SafeNode {
  parent: FakeElement | null = null
  constructor(
    public nodeType: number,
    public nodeName: string,
    public data = ''
  ) {}
  get childNodes(): FakeNode[] {
    return []
  }
  remove() {
    if (!this.parent) return
    this.parent.children = this.parent.children.filter((c) => c !== this)
    this.parent = null
  }
}

class FakeElement extends FakeNode implements SafeElement {
  children: FakeNode[] = []
  attrs = new Map<string, string>()
  constructor(name: string, attrs: Record<string, string> = {}, children: (FakeNode | string)[] = []) {
    super(1, name.toUpperCase())
    for (const [k, v] of Object.entries(attrs)) this.attrs.set(k, v)
    for (const c of children) this.append(typeof c === 'string' ? new FakeNode(3, '#text', c) : c)
  }
  append(node: FakeNode) {
    node.parent = this
    this.children.push(node)
  }
  get childNodes() {
    return this.children
  }
  get attributes() {
    return [...this.attrs].map(([name, value]) => ({ name, value }))
  }
  get textContent(): string {
    return this.children.map((c) => (c instanceof FakeElement ? c.textContent : c.data)).join('')
  }
  set textContent(_: string | null) {}
  getAttribute(name: string) {
    return this.attrs.get(name) ?? null
  }
  setAttribute(name: string, value: string) {
    this.attrs.set(name, value)
  }
  removeAttribute(name: string) {
    this.attrs.delete(name)
  }
  replaceWith(...nodes: never[]) {
    const parent = this.parent!
    const at = parent.children.indexOf(this)
    for (const n of nodes as FakeNode[]) n.parent = parent
    parent.children.splice(at, 1, ...(nodes as FakeNode[]))
    this.parent = null
  }
  /** The tree back as HTML-ish text, attributes sorted. */
  html(): string {
    return this.children
      .map((c) => {
        if (!(c instanceof FakeElement)) return c.nodeType === 3 ? c.data : `<!--${c.data}-->`
        const name = c.nodeName.toLowerCase()
        const attrs = [...c.attrs].sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => ` ${k}="${v}"`).join('')
        return `<${name}${attrs}>${c.html()}</${name}>`
      })
      .join('')
  }
}

const h = (name: string, attrs: Record<string, string> = {}, ...children: (FakeNode | string)[]) => new FakeElement(name, attrs, children)
const comment = (text: string) => new FakeNode(8, '#comment', text)

describe('sanitize', () => {
  it('drops what runs, loads or posts, and keeps the text', () => {
    const body = h(
      'body',
      {},
      h('script', {}, 'alert(1)'),
      h('p', { onclick: 'steal()', class: 'lead' }, 'Hello'),
      h('iframe', { src: 'https://tracker.example/' }),
      h('object', { data: 'x.swf' }),
      h('embed', { src: 'x.swf' }),
      h('form', { action: 'https://phish.example/' }, h('input', { name: 'password' }), h('button', {}, 'Sign in'), 'Text in the form'),
      h('base', { href: 'https://evil.example/' }),
      h('meta', { 'http-equiv': 'refresh', content: '0;url=https://evil.example/' }),
      h('link', { rel: 'stylesheet', href: 'https://evil.example/a.css' }),
      h('svg', {}, h('script', {}, 'x')),
      h('o:p', {}, ' '),
      comment('[if mso]><table><![endif]')
    )
    sanitize(body, false)
    expect(body.html()).toBe('<p class="lead">Hello</p>Text in the form')
  })

  it('keeps http(s), mailto and anchors on links, never javascript:', () => {
    const body = h(
      'body',
      {},
      h('a', { href: 'https://port.example/read', target: '_blank' }, 'read'),
      h('a', { href: ' JaVaScript:alert(1)' }, 'js'),
      h('a', { href: 'java\tscript:alert(1)' }, 'tab'),
      h('a', { href: 'mailto:sam@harbourline.example' }, 'mail'),
      h('a', { href: '#top' }, 'top'),
      h('a', { href: 'data:text/html,<script>alert(1)</script>' }, 'data'),
      h('a', { href: '//cdn.example/x' }, 'relative scheme'),
      h('a', { href: 'page.html' }, 'relative')
    )
    sanitize(body, false)
    const links = body.children as FakeElement[]
    expect(links.map((a) => a.getAttribute('href'))).toEqual(['https://port.example/read', null, null, 'mailto:sam@harbourline.example', '#top', null, 'https://cdn.example/x', null])
    expect(links.every((a) => a.getAttribute('rel') === 'noopener noreferrer' && a.getAttribute('target') === null)).toBe(true)
  })

  it('blocks remote pictures until shown, keeps data: ones', () => {
    const tree = () =>
      h(
        'body',
        { background: 'https://img.example/bg.png' },
        h('img', { src: 'https://img.example/a.png', alt: 'The quay' }),
        h('img', { src: 'data:image/png;base64,AAAA', alt: 'inline' }),
        h('img', { src: 'cid:part1@example' }),
        h('img', { srcset: 'https://img.example/a.png 1x, https://img.example/a2.png 2x' }),
        h('video', { poster: 'http://img.example/p.png' }),
        h('td', { style: 'background-image: url(https://img.example/c.png); color: red' })
      )
    const blocked = tree()
    expect(sanitize(blocked, false).blocked).toBe(6)
    expect(blocked.html()).toBe(
      '<img alt="The quay" data-blocked=""></img><img alt="inline" src="data:image/png;base64,AAAA"></img><img></img><img></img><video></video><td style="background-image: none; color: red"></td>'
    )
    expect(blocked.getAttribute('background')).toBeNull()

    const shown = tree()
    expect(sanitize(shown, true).blocked).toBe(0)
    const imgs = shown.children as FakeElement[]
    expect(imgs[0].getAttribute('src')).toBe('https://img.example/a.png')
    expect(imgs[4].getAttribute('poster')).toBe('https://img.example/p.png')
    expect(shown.getAttribute('background')).toBe('https://img.example/bg.png')
  })

  it('takes the style sheets out, cleaned', () => {
    const body = h('body', {}, h('style', {}, '@import url(https://evil.example/a.css); .a { background: url("https://img.example/x.png") }'), h('p', {}, 'x'))
    const { styles, blocked } = sanitize(body, false)
    expect(styles).toEqual([' .a { background: none }'])
    expect(blocked).toBe(2)
    expect(body.html()).toBe('<p>x</p>')
  })
})

describe('the addresses', () => {
  it('a link opens only the web and mail', () => {
    expect(linkHref('https://a.example')).toBe('https://a.example')
    expect(linkHref('vbscript:x')).toBeUndefined()
    expect(linkHref('file:///etc/passwd')).toBeUndefined()
    expect(linkHref('  ')).toBeUndefined()
  })

  it('a picture loads from data: or, shown, over https', () => {
    expect(imageUrl('data:image/gif;base64,R0lG', false)).toEqual({ url: 'data:image/gif;base64,R0lG', blocked: false })
    expect(imageUrl('data:text/html;base64,PHNjcmlwdD4=', true)).toEqual({ blocked: false })
    expect(imageUrl('http://img.example/a.png', true)).toEqual({ url: 'https://img.example/a.png', blocked: false })
    expect(imageUrl('//img.example/a.png', false)).toEqual({ blocked: true })
    expect(imageUrl('javascript:alert(1)', true)).toEqual({ blocked: false })
  })

  it('a srcset keeps what may load', () => {
    expect(cleanSrcset('data:image/png;base64,AA 1x, https://img.example/b.png 2x', false)).toEqual({ value: 'data:image/png;base64,AA 1x', blocked: 1 })
    expect(cleanSrcset('https://img.example/b.png 2x', true)).toEqual({ value: 'https://img.example/b.png 2x', blocked: 0 })
  })

  it('a srcset is read as the browser reads it: no remote picture hides after a comma without a space', () => {
    const sneaky = 'data:image/gif;base64,R0lGOD 1x,https://tracker.example/p.png?u=1 2x'
    expect(cleanSrcset(sneaky, false)).toEqual({ value: 'data:image/gif;base64,R0lGOD 1x', blocked: 1 })
    // Descriptors that are not a width or density take the candidate away.
    expect(cleanSrcset('data:image/png;base64,AA https://tracker.example/q.png', false)).toEqual({ blocked: 0 })
    expect(cleanSrcset('data:image/png;base64,AA,, https://img.example/c.png 3x', true)).toEqual({ value: 'data:image/png;base64,AA, https://img.example/c.png 3x', blocked: 0 })
  })
})

describe('cleanCss', () => {
  it('keeps nothing fixed or sticky over the message', () => {
    expect(cleanCss('div{position:fixed;inset:0} p { position : -webkit-sticky }', false).css).toBe('div{position: static;inset:0} p { position: static }')
  })

  it('sees through escapes, comments and unclosed urls', () => {
    expect(cleanCss('background: \\75 rl(https://t.example/a.png)', false)).toEqual({ css: 'background: none', blocked: 1 })
    expect(cleanCss('background: u/**/rl(https://t.example/a.png)', false).css).toBe('background: none')
    expect(cleanCss('background: url(https://t.example/a.png', false)).toEqual({ css: 'background: none', blocked: 1 })
    expect(cleanCss("background: URL( 'https://t.example/a.png' )", true).css).toBe('background: url("https://t.example/a.png")')
  })

  it('drops what scripts or fetches another way', () => {
    expect(cleanCss('width: expression(alert(1)); behavior: url(x.htc); -moz-binding: url(x.xml#y)', true).css).toBe('width: invalid(alert(1)); ; ')
    expect(cleanCss('background-image: -webkit-image-set("https://t.example/a.png" 1x)', true).css).toBe('background-image: invalid("https://t.example/a.png" 1x)')
    expect(cleanCss('@import "https://t.example/a.css"; p { color: red }', true)).toEqual({ css: ' p { color: red }', blocked: 0 })
  })

  it('never styles the box the message sits in', () => {
    expect(cleanCss(':host { position: fixed } :HOST-context(body) p { color: red }', true).css).toBe(':not(*) { position: static } :not(*)(body) p { color: red }')
  })

  it('keeps an inline picture and quotes it safely', () => {
    expect(cleanCss('background: url(data:image/png;base64,AA")', false).css).toBe('background: url("data:image/png;base64,AA\\22 ")')
  })
})

describe('the text', () => {
  it('splits a quoted tail off, on one line or broken over two', () => {
    expect(splitQuotedText('Then it is settled.\n\nOn Tue 15 Dec 2026 at 15:40, Priya Raman wrote:\n> On call both nights.')).toEqual({
      text: 'Then it is settled.',
      quoted: 'On Tue 15 Dec 2026 at 15:40, Priya Raman wrote:\n> On call both nights.'
    })
    expect(splitQuotedText('Yes.\nOn Tue, 15 Dec 2026 at 15:40, Priya Raman <\npriya@harbourline.example> wrote:\n> x').quoted).toMatch(/^On Tue/)
    expect(splitQuotedText('Yes.\n\n> a\n> b\n')).toEqual({ text: 'Yes.', quoted: '> a\n> b' })
    expect(splitQuotedText('> a\nmy answer under it')).toEqual({ text: '> a\nmy answer under it' })
    expect(splitQuotedText('Just text')).toEqual({ text: 'Just text' })
  })

  it('finds the links in text-only mail', () => {
    expect(linkParts('See https://port.example/notice. Or www.port.example, or write to ops@port.example!')).toEqual([
      { text: 'See ' },
      { text: 'https://port.example/notice', href: 'https://port.example/notice' },
      { text: '. Or ' },
      { text: 'www.port.example', href: 'https://www.port.example' },
      { text: ', or write to ' },
      { text: 'ops@port.example', href: 'mailto:ops@port.example' },
      { text: '!' }
    ])
  })

  it('tells a designed message from a plain one', () => {
    expect(isDesigned('<table bgcolor="#12355b"><tr><td>Issue 214</td></tr></table>')).toBe(true)
    expect(isDesigned('<div dir="ltr">Perfect, thank you both.<br></div>')).toBe(false)
  })
})

describe('format', () => {
  const now = Date.UTC(2026, 11, 16, 15, 0)
  it('writes a row’s time by how old it is', () => {
    expect(listTime(Date.UTC(2026, 11, 16, 14, 44), now)).toBe('14:44')
    expect(listTime(Date.UTC(2026, 11, 15, 9, 0), now)).toBe('15 Dec')
    expect(listTime(Date.UTC(2025, 11, 15, 9, 0), now)).toBe('15 Dec 2025')
    expect(messageTime(Date.UTC(2026, 11, 15, 14, 8), now)).toBe('Tue 15 Dec, 14:08')
    expect(copyTime(Date.UTC(2026, 11, 16, 14, 2), now)).toBe('14:02')
  })

  it('writes sizes', () => {
    expect(sizeText(1.2 * 1024 * 1024)).toBe('1.2 MB')
    expect(sizeText(3 * 1024 * 1024)).toBe('3 MB')
    expect(sizeText(320 * 1024)).toBe('320 KB')
    expect(sizeText(740)).toBe('740 bytes')
  })

  const me = 'sam@harbourline.example'
  const aleks = { name: 'Aleksandra Wiśniewska-Kowalczyk', address: 'aleksandra@northwind.example' }
  const tomas = { name: 'Tomás Echeverría', address: 'tomas@harbourline.example' }
  const sam = { name: 'Sam Okafor', address: me }
  it('names whom a message went to, the user as "you"', () => {
    expect(recipientsLine({ to: [sam, tomas], cc: [{ address: 'priya@harbourline.example', name: 'Priya Raman' }], bcc: [] }, me)).toBe('to you, Tomás Echeverría, cc Priya Raman')
  })

  it('offers Reply all only with someone else to answer', () => {
    expect(replyAllUseful({ from: aleks, to: [sam], cc: [], replyTo: [], mine: false }, me)).toBe(false)
    expect(replyAllUseful({ from: aleks, to: [sam, tomas], cc: [], replyTo: [], mine: false }, me)).toBe(true)
    expect(replyAllUseful({ from: sam, to: [aleks], cc: [], replyTo: [], mine: true }, me)).toBe(false)
    expect(replyAllUseful({ from: sam, to: [aleks, tomas], cc: [], replyTo: [], mine: true }, me)).toBe(true)
  })
})
