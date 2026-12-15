import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  FIND_LIMIT,
  countLabel,
  findHost,
  findPattern,
  forwardToFind,
  historyEntry,
  matchBlock,
  registerFindHost,
  regexError,
  rememberFind,
  replacementFor,
  reveal,
  seedQuery,
  setFindScopeHidden,
  withCaseOf,
  type TextMatch
} from './find'
import { findBottom, setRoom } from './use-find-room'

const plain = { matchCase: false, wholeWord: false, regex: false }
const matches = (text: string, query: string, options = plain) => {
  const pattern = findPattern(query, options)
  if (!(pattern instanceof RegExp)) return pattern
  const out: TextMatch[] = []
  matchBlock(text, pattern, FIND_LIMIT, out)
  return out.map((m) => text.slice(m.index, m.end))
}

describe('findPattern', () => {
  it('escapes the query unless Regular expression is on, and has nothing for an empty one', () => {
    expect(findPattern('', plain)).toBeNull()
    expect(matches('a.b axb a.b', 'a.b')).toEqual(['a.b', 'a.b'])
    expect(matches('a.b axb', 'a.b', { ...plain, regex: true })).toEqual(['a.b', 'axb'])
    expect(findPattern('(', { ...plain, regex: true })).toBe('invalid')
  })

  it('ignores case unless Match case, never accents', () => {
    expect(matches('Café cafe CAFÉ', 'café')).toEqual(['Café', 'CAFÉ'])
    expect(matches('Café cafe CAFÉ', 'Café', { ...plain, matchCase: true })).toEqual(['Café'])
  })

  it('takes a whole word only between characters that are not letters, digits or underscores, in any script', () => {
    const whole = { ...plain, wholeWord: true }
    expect(matches('cat cats concat cat_ (cat) été', 'cat', whole)).toEqual(['cat', 'cat'])
    expect(matches('étéa été', 'été', whole)).toEqual(['été'])
  })
})

describe('matchBlock', () => {
  it('stops at the limit, skips empty matches and offsets the block', () => {
    const out: TextMatch[] = []
    matchBlock('aaaa', /a/gu, 3, out, 10)
    expect(out.map((m) => m.index)).toEqual([10, 11, 12])
    const empty: TextMatch[] = []
    matchBlock('ab', /x*/gu, 10, empty)
    expect(empty).toEqual([])
  })

  it('counts past the limit as "1000+"', () => {
    expect(countLabel({ count: FIND_LIMIT, index: 4, capped: true })).toBe(`5 of ${FIND_LIMIT}+`)
    expect(countLabel({ count: 0, index: -1, capped: false })).toBe('No results')
    expect(countLabel(null)).toBe('')
  })
})

describe('replacementFor', () => {
  const groups = ['John Smith', 'John', 'Smith']
  const regex = { ...plain, regex: true, preserveCase: false }

  it('fills $1…$99, $& and $$ with Regular expression on, as JavaScript does', () => {
    expect(replacementFor('$2, $1', groups, regex)).toBe('Smith, John')
    expect(replacementFor('[$&] costs $$5', groups, regex)).toBe('[John Smith] costs $5')
    expect(replacementFor('$12', groups, regex)).toBe('John2')
    expect(replacementFor('$9', groups, regex)).toBe('$9')
  })

  it('keeps the text as typed without Regular expression', () => {
    expect(replacementFor('$1', groups, { ...plain, preserveCase: false })).toBe('$1')
  })

  it("follows the match's case with Preserve case", () => {
    const keep = { ...plain, preserveCase: true }
    expect(replacementFor('dog', ['CAT'], keep)).toBe('DOG')
    expect(replacementFor('Dog', ['cat'], keep)).toBe('dog')
    expect(replacementFor('dog', ['Cat'], keep)).toBe('Dog')
    expect(withCaseOf('cAt', 'dog')).toBe('dog')
    expect(withCaseOf('123', 'Dog')).toBe('Dog')
  })
})

describe('the histories', () => {
  it('keep the last 20 entries once each, most recent last, and walk them with ↑ / ↓', () => {
    for (let i = 0; i < 25; i++) rememberFind('replace', `r${i}`)
    rememberFind('replace', 'r10')
    rememberFind('replace', '')
    expect(historyEntry('replace', '', -1)).toBe('r10')
    expect(historyEntry('replace', 'r10', -1)).toBe('r24')
    expect(historyEntry('replace', 'r10', 1)).toBeNull()
    expect(historyEntry('replace', '', 1)).toBeNull()
    expect(historyEntry('replace', 'r5', -1)).toBeNull()
    expect(historyEntry('replace', 'r5', 1)).toBe('r6')
    expect(historyEntry('replace', 'r4', -1)).toBe('r10')
    expect(historyEntry('find', 'x', -1)).toBeNull()
  })

  it('seed the query from a one-line selection, escaped for a regular expression', () => {
    expect(seedQuery('a.b', plain)).toBe('a.b')
    expect(seedQuery('a.b', { ...plain, regex: true })).toBe('a\\.b')
    expect(seedQuery('two\nlines', plain)).toBeNull()
  })
})

describe('the find hosts', () => {
  const setFindAvailable = vi.fn()
  let focusedInBar = false
  beforeEach(() => {
    vi.stubGlobal('window', { api: { system: { setFindAvailable } } })
    vi.stubGlobal('document', { activeElement: { closest: () => (focusedInBar ? {} : null) } })
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    setFindAvailable.mockClear()
    focusedInBar = false
  })

  it('gives the commands to the last host registered, skipping hidden scopes, and tells main when there is one', () => {
    const settings = { command: vi.fn() }
    const doc = { command: vi.fn() }
    const offSettings = registerFindHost(settings)
    const offDoc = registerFindHost(doc, 'workspace')
    expect(findHost()).toBe(doc)
    setFindScopeHidden('workspace', true)
    expect(findHost()).toBe(settings)
    setFindScopeHidden('workspace', false)
    offDoc()
    offSettings()
    expect(findHost()).toBeNull()
    expect(setFindAvailable.mock.calls).toEqual([[true], [false]])
  })

  it('takes a forwarded key only from a find field; the toggles never fall through', () => {
    const forward = vi.fn((what: string) => what === 'undo')
    const off = registerFindHost({ command: vi.fn(), forward })
    expect(forwardToFind('whole-word')).toBe(false)
    focusedInBar = true
    expect(forwardToFind('undo')).toBe(true)
    expect(forwardToFind('redo')).toBe(false)
    expect(forwardToFind('in-selection')).toBe(true)
    expect(forward).toHaveBeenCalledWith('in-selection')
    off()
  })
})

describe('regexError', () => {
  it('gives the reason a pattern does not compile, without repeating it', () => {
    expect(regexError('check(out')).toBe('Invalid regular expression: unterminated group')
    expect(regexError('a: (')).toBe('Invalid regular expression: unterminated group')
  })
})

describe('reveal', () => {
  const scroller = (covered: string) =>
    ({ scrollTop: 500, style: { scrollPaddingTop: covered }, getBoundingClientRect: () => ({ top: 100, bottom: 500, height: 400 }) }) as unknown as HTMLElement

  it('leaves a match in view alone and centres one that is not', () => {
    const el = scroller('')
    reveal(el, 130, 150)
    expect(el.scrollTop).toBe(500)
    reveal(el, 590, 610)
    expect(el.scrollTop).toBe(800)
  })

  it('counts what the find widget covers as off screen', () => {
    const el = scroller('40px')
    reveal(el, 130, 150)
    // To the middle of the open part, 140 to 500.
    expect(el.scrollTop).toBe(500 + 140 - 320)
  })
})

describe('setRoom', () => {
  /** A scroller whose own padding (a class) is `own`. */
  const scroller = (scrollTop: number, own = 0) => {
    const el = { scrollTop, style: { paddingTop: '', scrollPaddingTop: '' } }
    vi.stubGlobal('getComputedStyle', () => ({ paddingTop: el.style.paddingTop || `${own}px` }))
    return el as unknown as HTMLElement
  }
  const state = (el: HTMLElement) => [el.style.paddingTop, el.style.scrollPaddingTop, el.scrollTop]
  afterEach(() => vi.unstubAllGlobals())

  it('lets the text move at the very top', () => {
    const el = scroller(0)
    setRoom(el, 46)
    expect(state(el)).toEqual(['46px', '46px', 0])
    setRoom(el, 0)
    expect(state(el)).toEqual(['', '', 0])
  })

  it('keeps a scrolled text in place as the widget opens, unfolds and closes', () => {
    const el = scroller(300)
    setRoom(el, 46)
    expect(state(el)).toEqual(['46px', '46px', 346])
    setRoom(el, 78)
    expect(state(el)).toEqual(['78px', '78px', 378])
    setRoom(el, 0)
    expect(state(el)).toEqual(['', '', 300])
  })

  it("adds to the scroller's own padding", () => {
    const el = scroller(0, 16)
    setRoom(el, 46)
    expect(state(el)).toEqual(['62px', '46px', 0])
    setRoom(el, 78)
    expect(state(el)).toEqual(['94px', '78px', 0])
  })
})

describe('findBottom', () => {
  const widget = { offsetTop: 8, offsetHeight: 38, clientTop: 1 } as HTMLElement

  it('is the bottom of the widget, or of its callout while a message shows', () => {
    expect(findBottom(widget, null)).toBe(46)
    expect(findBottom(widget, { offsetTop: 0, offsetHeight: 0 } as HTMLElement)).toBe(46)
    // 4 px under the widget, two lines high.
    expect(findBottom(widget, { offsetTop: 41, offsetHeight: 42 } as HTMLElement)).toBe(92)
  })
})
