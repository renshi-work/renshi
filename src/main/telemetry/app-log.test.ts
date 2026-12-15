import { describe, expect, it } from 'vitest'
import { AppLog, logText, redactPaths, redactUrls } from './app-log'

const ROOTS = [
  { path: '/Users/ana', as: '~' },
  { path: '/Users/ana/work/shop', as: '<project>' },
  { path: '/Users/ana/Library/Application Support/Renshi/', as: '<data>' },
  { path: '/Applications/Renshi.app/Contents/Resources/app.asar', as: '<app>' }
]

describe('redactPaths', () => {
  it('replaces each known folder with its word, the longest first', () => {
    expect(redactPaths('read /Users/ana/work/shop/src/a.ts and /Users/ana/.zshrc', ROOTS)).toBe('read <project>/src/a.ts and ~/.zshrc')
    expect(redactPaths('at /Users/ana/Library/Application Support/Renshi/sessions/x.json', ROOTS)).toBe('at <data>/sessions/x.json')
    expect(redactPaths('at /Applications/Renshi.app/Contents/Resources/app.asar/out/main/index.js:12', ROOTS)).toBe('at <app>/out/main/index.js:12')
  })

  it('matches either slash and any case (Windows)', () => {
    const roots = [{ path: 'C:\\Users\\Ana', as: '~' }]
    expect(redactPaths('open c:\\users\\ana\\file and C:/Users/Ana/other', roots)).toBe('open ~\\file and ~/other')
  })

  it('leaves text without paths alone and ignores empty or root folders', () => {
    expect(redactPaths('nothing here', [...ROOTS, { path: '/', as: 'x' }, { path: '', as: 'y' }])).toBe('nothing here')
  })
})

describe('redactUrls', () => {
  it('keeps a web address’s scheme and host only', () => {
    expect(redactUrls('GET https://api.example.com/users/42?token=abc failed')).toBe('GET https://api.example.com/… failed')
    expect(redactUrls('at http://localhost:5173/src/App.tsx:12')).toBe('at http://localhost:5173/…')
    expect(redactUrls('socket wss://relay.example.org/room#x closed')).toBe('socket wss://relay.example.org/… closed')
  })

  it('leaves a bare host as it is', () => {
    expect(redactUrls('see https://example.com and https://example.com/')).toBe('see https://example.com and https://example.com/')
  })
})

describe('AppLog', () => {
  const log = (limits = { lines: 3, errors: 2 }) => new AppLog(() => ROOTS, () => Date.UTC(2026, 11, 12, 9, 30), limits)

  it('keeps the last lines, redacted and stamped', () => {
    const l = log()
    for (const n of [1, 2, 3, 4]) l.line('info', 'main', `line ${n} in /Users/ana/x`)
    expect(l.recentLines()).toEqual([
      '2026-12-12T09:30:00.000Z info main: line 2 in ~/x',
      '2026-12-12T09:30:00.000Z info main: line 3 in ~/x',
      '2026-12-12T09:30:00.000Z info main: line 4 in ~/x'
    ])
  })

  it('keeps the last errors with their event id, each also a line', () => {
    const l = log()
    l.error('main', 'first')
    l.error('renderer', 'second in /Users/ana/work/shop', 'abc')
    l.error('main', 'third')
    expect(l.recentErrors()).toEqual([
      { at: Date.UTC(2026, 11, 12, 9, 30), source: 'renderer', message: 'second in <project>', eventId: 'abc' },
      { at: Date.UTC(2026, 11, 12, 9, 30), source: 'main', message: 'third' }
    ])
    expect(l.recentLines().at(-1)).toContain('error main: third')
  })

  it('cuts a very long line', () => {
    const l = log()
    l.line('warn', 'main', 'x'.repeat(5000))
    expect(l.recentLines()[0].length).toBeLessThan(2100)
  })
})

describe('logText', () => {
  it('reads errors, strings and values', () => {
    expect(logText('plain')).toBe('plain')
    expect(logText({ a: 1 })).toBe('{"a":1}')
    const err = new Error('boom')
    err.stack = undefined
    expect(logText(err)).toBe('Error: boom')
  })
})
