import { describe, expect, it } from 'vitest'
import {
  accountViewsOf,
  actionVerb,
  andList,
  copyTime,
  countText,
  listTime,
  mailboxInitial,
  mailboxPatch,
  messageTime,
  newSignatureName,
  placeFromParams,
  recipientsLine,
  removedTitle,
  replyAllUseful,
  savedText,
  scopeOf,
  heldFor,
  sendingText,
  signaturesHelp,
  sizeText,
  sourceOf,
  movedCaret,
  webPicturesNote,
  withSavedPictures
} from '../../../../../resources/apps/vqa/mail/format'
import { MAIL_SERVER, REST_TOOL, setItem } from '../../../../../resources/apps/vqa/mail/items'
import * as sel from '../../../../../resources/apps/vqa/mail/selection'
import { conversationPath, mailboxLabel, mailboxTitle, placePath, type ListQuery, type ListRow } from '../../../../../resources/apps/vqa/mail/types'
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

/**
 * Mail's pure page helpers (resources/apps/vqa/mail): times, people, making a stranger's HTML safe; places with several
 * mailboxes, the selection, the set item a chat gets.
 */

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

  it('counts down a message being sent', () => {
    expect(sendingText(now + 10_000, now)).toBe('Sending in 10 s')
    expect(sendingText(now + 7_400, now)).toBe('Sending in 8 s')
    expect(sendingText(now + 1, now)).toBe('Sending in 1 s')
    expect(sendingText(now, now)).toBe('Sending…')
    expect(sendingText(now - 2000, now)).toBe('Sending…')
    // The review's: to whom.
    expect(sendingText(now + 8_000, now, 'Rui Tavares')).toBe('Sending to Rui Tavares in 8 s')
    expect(sendingText(now, now, 'Rui Tavares')).toBe('Sending to Rui Tavares…')
    // Its bar's whole: the least Undo send that holds what is left.
    expect(heldFor(8_000)).toBe(10_000)
    expect(heldFor(5_000)).toBe(5_000)
    expect(heldFor(29_000)).toBe(30_000)
    expect(heldFor(45_000)).toBe(30_000)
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

// ---- Mail, next: places with several mailboxes, the selection, the set item ----------------------------------------

describe('places of several mailboxes', () => {
  it('reads a page’s place from its path, every mailbox without /m/', () => {
    expect(placeFromParams({ box: 'inbox' })).toEqual({ box: 'inbox' })
    expect(placeFromParams({})).toEqual({ box: 'inbox' })
    expect(placeFromParams({ account: 'k3x9q2ab', box: 'sent' })).toEqual({ box: 'sent', account: 'k3x9q2ab' })
    expect(placeFromParams({ account: '1', folder: 'Customers/Meridian' })).toEqual({ folder: 'Customers/Meridian', account: '1' })
    expect(placeFromParams({ folder: 'Invoices' })).toEqual({ folder: 'Invoices' })
  })

  it('writes the paths back: v1’s without a mailbox, /m/<account>/… with one', () => {
    expect(placePath({ box: 'inbox' })).toBe('/inbox')
    expect(placePath({ folder: 'A/B' })).toBe('/folder/A%2FB')
    expect(placePath({ box: 'archive', account: 'k3x9q2ab' })).toBe('/m/k3x9q2ab/archive')
    expect(conversationPath({ folder: 'A/B', account: '1' }, 't1')).toBe('/m/1/folder/A%2FB/t1')
    for (const place of [{ box: 'drafts' as const, account: 'zz' }, { folder: 'Ünïcode / x', account: '1' }]) {
      const [, , account, ...rest] = placePath(place).split('/')
      const params = rest[0] === 'folder' ? { account, folder: decodeURIComponent(rest[1]) } : { account, box: rest[0] }
      expect(placeFromParams(params)).toEqual(place)
    }
  })

  it('names where a list looks, with its mailbox only when there are several', () => {
    const one = [{ id: '1', address: 'sam@harbourline.example' }]
    const three = [...one, { id: 'p', address: 'sam.okafor@tidemail.example' }, { id: 's', address: 'support@harbourline.example' }]
    expect(scopeOf({ box: 'inbox' }, 'Inbox', one)).toBe('Inbox')
    expect(scopeOf({ box: 'inbox' }, 'All inboxes', three)).toBe('All mailboxes')
    expect(scopeOf({ box: 'starred' }, 'Starred', three)).toBe('Starred · All mailboxes')
    expect(scopeOf({ box: 'inbox', account: 's' }, 'Inbox', three)).toBe('Inbox · support@harbourline.example')
    expect(scopeOf({ box: 'inbox', account: 'p' }, 'Inbox', [...one, { id: 'p', address: 'sam.okafor@tidemail.example', mailboxName: 'Personal' }])).toBe('Inbox · Personal')
    expect(andList(['A'])).toBe('A')
    expect(andList(['A', 'B', 'C'])).toBe('A, B and C')
    expect(mailboxInitial('sam@harbourline.example')).toBe('H')
    expect(mailboxInitial('ölaf@äpfel.example')).toBe('Ä')
    expect(mailboxInitial('sam@harbourline.example', ' work')).toBe('W')
    expect(mailboxInitial('sam@harbourline.example', '  ')).toBe('H')
  })

  it('names a mailbox by its name in Mail, else its address, with the address where there is room', () => {
    const address = 'sam@harbourline.example'
    expect(mailboxLabel({ address })).toBe(address)
    expect(mailboxLabel({ address, mailboxName: '  ' })).toBe(address)
    expect(mailboxLabel({ address, mailboxName: ' Work ' })).toBe('Work')
    expect(mailboxTitle({ address })).toBe(address)
    expect(mailboxTitle({ address, mailboxName: 'Work' })).toBe(`Work (${address})`)
    expect(mailboxTitle({ address, mailboxName: address })).toBe(address)
  })

  it('shows the mailboxes from Renshi’s accounts until server.ts’s view answers', () => {
    const views = accountViewsOf(
      [
        { id: '1', label: 'sam@harbourline.example', values: { MAIL_ADDRESS: 'sam@harbourline.example', IMAP_SERVER: 'imap.h.example:993' }, state: 'connected' },
        { id: 'k3x9q2ab', values: { MAIL_ADDRESS: 'support@harbourline.example' }, state: 'refused', line: 'Wrong password' }
      ],
      {
        name: 'Sam',
        signatures: [{ id: 's1', name: 'Full', html: '<p>—Sam</p>' }],
        mailboxName: 'Work',
        accounts: { k3x9q2ab: { name: 'Support', mailboxName: ' ' } },
        defaultAccount: 'k3x9q2ab'
      }
    )
    expect(views.map((v) => [v.id, v.address, v.mailboxName, v.name, v.default, v.color, v.state])).toEqual([
      ['1', 'sam@harbourline.example', 'Work', 'Sam', false, 0, 'connected'],
      ['k3x9q2ab', 'support@harbourline.example', undefined, 'Support', true, 1, 'refused']
    ])
    expect(views[0].imap).toBe('imap.h.example:993')
    expect(views[1].line).toBe('Wrong password')
    // Each one's signatures by name, the first the default when none is chosen.
    expect(views.map((v) => [v.signatures, v.defaultSignature])).toEqual([
      [[{ id: 's1', name: 'Full' }], 's1'],
      [[], undefined]
    ])
    expect(accountViewsOf([])).toEqual([])
  })

  it('saves a mailbox’s names where its mailbox keeps them, never its signatures', () => {
    const signatures = [{ id: 's1', name: 'Full', html: '<p>Sam</p>' }]
    const prefs = { name: 'Sam', accounts: { a: { name: 'A', signatures, defaultSignature: 's1', signature: 'v1 text' } } }
    expect(mailboxPatch(prefs, '1', { name: 'Sam O.' })).toEqual({ name: 'Sam O.' })
    // The others' entries carry their names only: `setPrefs` ignores signatures, so none is sent.
    expect(mailboxPatch(prefs, 'a', { name: 'Support' })).toEqual({ accounts: { a: { name: 'Support' } } })
    expect(mailboxPatch(prefs, 'b', { name: 'B' })).toEqual({ accounts: { a: { name: 'A' }, b: { name: 'B' } } })
    // Its name in Mail: the first mailbox's at the top too, the others' beside their name.
    expect(mailboxPatch(prefs, '1', { mailboxName: 'Work' })).toEqual({ mailboxName: 'Work' })
    expect(mailboxPatch(prefs, 'a', { mailboxName: 'Support' })).toEqual({ accounts: { a: { name: 'A', mailboxName: 'Support' } } })
    expect(mailboxPatch({ accounts: { a: { name: 'A', mailboxName: 'Desk' } } }, 'a', { name: 'Sam' })).toEqual({ accounts: { a: { name: 'Sam', mailboxName: 'Desk' } } })
  })

  it('says what a run of bulk does', () => {
    expect(actionVerb({ kind: 'archive' })).toBe('Archiving')
    expect(actionVerb({ kind: 'move', folder: 'INBOX/Customers' }, 'Customers')).toBe('Moving to Customers')
    expect(actionVerb({ kind: 'read', read: false })).toBe('Marking as unread')
    expect(countText(2480)).toBe('2,480')
  })
})

describe('the selection', () => {
  const order = ['a', 'b', 'c', 'd', 'e']
  const query: ListQuery = { place: { box: 'inbox' }, q: 'invoice' }

  it('toggles one row, which becomes the anchor', () => {
    const one = sel.toggle(sel.NONE, 'b')
    expect(one).toEqual({ mode: 'ids', ids: ['b'], anchor: 'b' })
    expect(sel.isSelected(one, 'b')).toBe(true)
    expect(sel.selectedCount(sel.toggle(one, 'b'))).toBe(0)
  })

  it('⇧-click selects or clears the range to the anchor, as the anchor is', () => {
    const ticked = sel.rangeTo(sel.toggle(sel.NONE, 'b'), order, 'd')
    expect(sel.selectedOf(ticked, order)).toEqual(['b', 'c', 'd'])
    expect(sel.anchorOf(ticked)).toBe('d')
    // From an unticked anchor the range is cleared.
    const cleared = sel.rangeTo(sel.toggle(ticked, 'c'), order, 'e')
    expect(sel.selectedOf(cleared, order)).toEqual(['b'])
    // Upwards too, and with no anchor it toggles.
    expect(sel.selectedOf(sel.rangeTo(sel.toggle(sel.NONE, 'd'), order, 'a'), order)).toEqual(['a', 'b', 'c', 'd'])
    expect(sel.selectedOf(sel.rangeTo(sel.NONE, order, 'c'), order)).toEqual(['c'])
  })

  it('⇧J / ⇧K tick the keyboard’s row and the next one', () => {
    const down = sel.extend(sel.NONE, order, 'b', 1)
    expect(down.at).toBe('c')
    expect(sel.selectedOf(down.selection, order)).toEqual(['b', 'c'])
    const up = sel.extend(down.selection, order, 'b', -1)
    expect(sel.selectedOf(up.selection, order)).toEqual(['a', 'b', 'c'])
    expect(sel.extend(sel.NONE, order, 'e', 1)).toMatchObject({ at: 'e' })
    expect(sel.extend(sel.NONE, order, undefined, -1).at).toBe('e')
  })

  it('selects all that match, past the loaded rows, unticking some', () => {
    const all = sel.all(query, 248)
    expect(sel.selectedCount(all)).toBe(248)
    expect(sel.isSelected(all, 'zz')).toBe(true)
    const less = sel.toggle(sel.toggle(all, 'c'), 'd')
    expect(less).toMatchObject({ mode: 'all', except: ['c', 'd'] })
    expect(sel.selectedCount(less)).toBe(246)
    expect(sel.idsOf(less, order)).toEqual(['a', 'b', 'e'])
    // The anchor, d, is unticked: the range to e is cleared.
    expect(sel.selectedOf(sel.rangeTo(less, order, 'e'), order)).toEqual(['a', 'b'])
    expect(sel.isEmpty(sel.toggle(sel.all(query, 1), 'a'))).toBe(true)
  })
})

describe('the set item', () => {
  const row = (i: number, account?: string): ListRow => ({
    thread: `t${i}`,
    subject: i === 0 ? ' ' : `Invoice ${i}`,
    people: 'Dana Whitlock',
    to: false,
    count: 1,
    unread: false,
    starred: false,
    attachments: false,
    draft: false,
    snippet: '',
    at: Date.UTC(2026, 11, 16, 14, 20),
    ...(account && { account })
  })
  const now = Date.UTC(2026, 11, 16, 15, 0)

  it('carries a selection’s first 50 rows and every id, the rest listed by id', () => {
    const rows = Array.from({ length: 60 }, (_, i) => row(i, i % 2 ? 's' : undefined))
    const item = setItem({ of: 'selection', count: 60, rows, ids: rows.map((r) => r.thread), scope: 'All mailboxes', path: '/inbox', mailbox: (r) => (r.account ? 'support@h.example' : undefined), at: now })
    expect(item.set).toMatchObject({ of: 'selection', count: 60, noun: 'conversation', scope: 'All mailboxes', at: now })
    expect(item.set!.rows).toHaveLength(50)
    expect(item.set!.rows[0]).toEqual({ id: 't0', title: 'No subject', line: `Dana Whitlock · ${listTime(rows[0].at, now)}` })
    expect(item.set!.rows[1].line).toContain('support@h.example')
    expect(item.set!.ids).toHaveLength(60)
    expect(item.set!.rest).toEqual({ server: MAIL_SERVER, tool: REST_TOOL, input: { threads: rows.map((r) => r.thread) } })
    expect(item.title).toBe('60 conversations')
    expect(item.text).toContain("10 more: read them with Mail's list_conversations tool.")
  })

  it('needs no rest for a small selection, and lists a select-all by its query but the unticked', () => {
    const small = setItem({ of: 'selection', count: 2, rows: [row(1), row(2)], ids: ['t1', 't2'], scope: 'Inbox', path: '/inbox' })
    expect(small.set!.rest).toBeUndefined()
    const all = setItem({ of: 'selection', count: 246, rows: [row(1)], query: { place: { box: 'inbox' } }, except: ['t9'], scope: 'Inbox', path: '/inbox' })
    expect(all.set!.ids).toBeUndefined()
    expect(all.set!.rest!.input).toEqual({ query: { place: { box: 'inbox' } }, except: ['t9'] })
  })

  it('makes a search an item: its words, its count, the tool for the rest', () => {
    const query: ListQuery = { place: { box: 'inbox' }, q: 'from:acme invoice' }
    const item = setItem({ of: 'search', count: 23, rows: [row(1), row(2)], q: 'from:acme invoice', query, scope: 'Inbox', path: '/inbox?q=from%3Aacme+invoice' })
    expect(item.title).toBe('Search: from:acme invoice')
    expect(item.meta).toBe('23 conversations · Inbox')
    expect(item.set).toMatchObject({ of: 'search', query: 'from:acme invoice', count: 23, rest: { tool: REST_TOOL, input: { query } } })
    expect(item.path).toBe('/inbox?q=from%3Aacme+invoice')
  })
})

describe('a mailbox’s signatures page', () => {
  const now = new Date(2026, 11, 18, 15, 0).getTime()

  it('says when a signature was saved', () => {
    expect(savedText(new Date(2026, 11, 18, 14, 46).getTime(), now)).toBe('Saved 14:46')
    expect(savedText(new Date(2026, 11, 15, 9, 5).getTime(), now)).toBe('Saved 15 Dec, 09:05')
  })

  it('names a new signature', () => {
    expect(newSignatureName([])).toBe('Signature')
    expect(newSignatureName(['Full', 'Short'])).toBe('Signature 3')
    expect(newSignatureName(['Signature'])).toBe('Signature 2')
    // One no other has.
    expect(newSignatureName(['Full', 'signature 3'])).toBe('Signature 4')
  })

  it('says where the signatures go, the default when there are several', () => {
    expect(signaturesHelp('Support', 1)).toBe('Added to what you write from Support: a new message, a reply and a forward.')
    expect(signaturesHelp('Support', 0)).toBe('Added to what you write from Support: a new message, a reply and a forward.')
    expect(signaturesHelp('Harbourline', 2)).toBe(
      'The default is added to what you write from Harbourline: a new message, a reply and a forward. In a message you can switch to another, or to none.'
    )
  })

  it('counts what the cleaner removed', () => {
    expect(removedTitle(3)).toBe('Mail removed 3 things from the pasted signature')
    expect(removedTitle(1, false)).toBe('Mail removed 1 thing from the signature')
  })

  it('says which web pictures were not added, and why', () => {
    expect(webPicturesNote([{ name: 'harbourline-logo.png', error: 'harbourline.example did not answer.' }])).toEqual({
      title: 'The picture was not added',
      description: 'harbourline.example did not answer for harbourline-logo.png. Messages go without it until it is added.'
    })
    expect(
      webPicturesNote([
        { name: 'logo.png', error: 'harbourline.example answered 404.' },
        { name: 'badge.svg', error: 'Not a PNG, JPEG, GIF or WebP picture.' }
      ])
    ).toEqual({
      title: '2 pictures were not added',
      description: 'harbourline.example answered 404 for logo.png. Not a PNG, JPEG, GIF or WebP picture for badge.svg. Messages go without them until they are added.'
    })
  })

  it('lays a signature’s HTML out in lines for the HTML tab', () => {
    const html =
      '<table cellpadding="0" style="font-family:Arial"><tr><td><img src="cid:a@renshi" alt="Logo &gt; all" width="52"></td><td style="padding-left:14px"><b>Sam Rivera</b><br><span>Berth planning</span> · <a href="https://harbourline.example">site</a></td></tr></table>'
    expect(sourceOf(html).split('\n')).toEqual([
      '<table cellpadding="0" style="font-family:Arial">',
      '  <tr>',
      '    <td>',
      '      <img src="cid:a@renshi" alt="Logo &gt; all" width="52">',
      '    </td>',
      '    <td style="padding-left:14px">',
      '      <b>Sam Rivera</b><br>',
      '      <span>Berth planning</span> · <a href="https://harbourline.example">site</a>',
      '    </td>',
      '  </tr>',
      '</table>'
    ])
    // Only whitespace between the lines changed: the same HTML once it is joined again.
    expect(sourceOf(html).replace(/\n\s*/g, '')).toBe(html)
    // A `>` inside an attribute's quotes stays in its tag; a rule stands alone.
    expect(sourceOf('<p title="a > b">Hi</p><hr><p>Bye</p>')).toBe('<p title="a > b">\n  Hi\n</p>\n<hr>\n<p>\n  Bye\n</p>')
    // Written in lines already (typed in the HTML tab): as it is.
    expect(sourceOf('<p>\n Hi</p>')).toBe('<p>\n Hi</p>')
    expect(sourceOf('')).toBe('')
    expect(sourceOf('Sam')).toBe('Sam')
  })

  it('shows the HTML tab its data: pictures as the mailbox’s cid: ones once saved, the rest as typed, the caret near', () => {
    const logo = `data:image/png;base64,${'A'.repeat(5000)}`
    const typed = `<table>\n  <tr><td><img alt="Logo" src="${logo}" width="52"></td>\n  <td>Sam <img src='cid:old@renshi'> <img src=${logo}></td></tr>\n</table>`
    const saved = `<table><tr><td><img src="cid:a@renshi" alt="Logo" width="52"></td><td>Sam <img src="cid:old@renshi"> <img src="cid:a@renshi"></td></tr></table>`
    const shown = withSavedPictures(typed, saved)!
    expect(shown).toBe(`<table>\n  <tr><td><img alt="Logo" src="cid:a@renshi" width="52"></td>\n  <td>Sam <img src='cid:old@renshi'> <img src=cid:a@renshi></td></tr>\n</table>`)
    // Saved again, it sends cid: only.
    expect(shown).not.toContain('data:')
    // No data: picture typed: nothing to change; the saved pictures not lining up: the saved HTML.
    expect(withSavedPictures('<p>Sam <img src="cid:a@renshi"></p>', '<p>Sam <img src="cid:a@renshi"></p>')).toBeUndefined()
    expect(withSavedPictures(`<p><img src="${logo}" alt="x"><img src="cid:other@renshi" alt="Other"></p>`, '<p><img src="cid:a@renshi" alt="x">Other</p>')).toBe(
      sourceOf('<p><img src="cid:a@renshi" alt="x">Other</p>')
    )
    // The caret: where it was before the change, as far from the end after it.
    const end = typed.indexOf('</table>')
    expect(movedCaret(typed, shown, 3)).toBe(3)
    expect(movedCaret(typed, shown, end)).toBe(shown.indexOf('</table>'))
  })
})
