import { describe, expect, it } from 'vitest'
import { otherFramework } from '../frameworks'
import type { TestResult, Try } from '../types'
import { askItem, failedTry, resultItem } from './ask'
import { batchMeta, clock, fileManager } from './when'

const tryOf = (over: Partial<Try> = {}): Try => ({
  retry: 0,
  verdict: 'failed',
  startedAt: 0,
  durationMs: 1000,
  steps: [],
  failures: [{ headline: 'The order total is €50.00, expected €45.00', message: 'Error: expect(locator)…', group: 'g1' }],
  code: [],
  videos: [],
  pictures: [],
  files: [],
  ...over
})

const resultOf = (id: string, tries: Try[], over: Partial<TestResult> = {}): TestResult => ({
  batch: { id: 'b4', number: 4, environment: { id: 'local', name: 'Local' }, status: 'failed', startedBy: 'person' },
  test: { id, title: `Test ${id}`, describes: ['checkout'], file: 'tests/checkout.spec.ts', line: 3, verdict: 'failed' },
  headline: 'The order total is €50.00, expected €45.00',
  projects: [{ name: 'chromium', verdict: 'failed', tries }],
  same: 0,
  ...over
})

describe('the asks', () => {
  it('says "the same error" only when every failure has the same group', () => {
    const same = askItem('fix', [resultOf('a', [tryOf()]), resultOf('b', [tryOf()])])
    expect(same.meta).toMatch(/^These fail with the same error\. Find why and fix it\./)
    const different = askItem('fix', [resultOf('a', [tryOf()]), resultOf('b', [tryOf({ failures: [{ headline: 'x', message: 'x', group: 'g2' }] })])])
    expect(different.meta).toMatch(/^These tests fail\. Find why and fix them\. Change the tests only if they are wrong/)
    const ungrouped = tryOf({ failures: [] })
    expect(askItem('fix', [resultOf('a', [ungrouped]), resultOf('b', [ungrouped])]).meta).toMatch(/^These tests fail\./)
  })

  it('asks why without changing anything, and names another environment', () => {
    const item = askItem('why', [resultOf('a', [tryOf()])], undefined, 'This session')
    expect(item.meta).toBe('Why does this fail? Don’t change anything yet.')
    expect(item.text).toContain('It ran on Local, not on this session’s environment (This session)')
    expect(item.path).toBe('/batches/4/a')
    expect(askItem('why', [resultOf('a', [tryOf()])], undefined, 'Local').text).not.toContain('not on this session')
  })

  it('sends the picture and the video of the failure, the picture first', () => {
    const files = { pictures: [{ name: 'p', type: 'image/png', path: '/f/p.png' }], videos: [{ name: 'v', type: 'video/webm', path: '/f/v.webm', fromMs: 0 }] }
    const item = resultItem(resultOf('a', [tryOf({ ...files, retry: 0 }), tryOf({ retry: 1, verdict: 'passed', failures: [] })]))
    expect(item.files).toEqual(['/f/p.png', '/f/v.webm'])
    expect(item.image).toBe('/f/p.png')
  })

  it('looks first at the last failed try of the first browser that failed', () => {
    const last = tryOf({ retry: 1 })
    expect(failedTry(resultOf('a', [tryOf(), last]))).toBe(last)
    expect(failedTry(resultOf('a', [tryOf({ verdict: 'passed' })]))).toBeUndefined()
  })
})

describe('when', () => {
  const now = new Date(2026, 11, 17, 15, 0).getTime()
  it('says the time today, yesterday, or the date', () => {
    expect(clock(new Date(2026, 11, 17, 13, 46).getTime(), now, 'en-US')).toBe('1:46 PM')
    expect(clock(new Date(2026, 11, 16, 17, 12).getTime(), now, 'en-US')).toBe('Yesterday, 5:12 PM')
    expect(clock(new Date(2026, 11, 12, 17, 12).getTime(), now, 'en-US')).toMatch(/^Dec 12, 5:12\sPM$/)
  })

  it('writes a batch line, with its length when asked', () => {
    const b = { createdAt: now, durationMs: 14_000, environment: { name: 'Local' }, startedBy: 'agent' as const, status: 'passed' as const }
    expect(batchMeta(b, true, now)).toMatch(/ · 14 s · Local · by the agent$/)
    expect(batchMeta(b, false, now)).not.toContain('14 s')
  })

  it('names the file manager of the system', () => {
    expect(fileManager('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)')).toBe('Finder')
    expect(fileManager('Mozilla/5.0 (Windows NT 10.0; Win64; x64)')).toBe('File Explorer')
    expect(fileManager('Mozilla/5.0 (X11; Linux x86_64)')).toBe('the file manager')
  })
})

describe('another framework', () => {
  it('names the one the project uses when it has no Playwright', () => {
    expect(otherFramework(JSON.stringify({ devDependencies: { vitest: '3' } }))).toBe('Vitest')
    expect(otherFramework(JSON.stringify({ devDependencies: { vitest: '3', '@playwright/test': '1.5' } }))).toBeUndefined()
    expect(otherFramework(JSON.stringify({ dependencies: { express: '5' } }))).toBeUndefined()
    expect(otherFramework('{ not json')).toBeUndefined()
    expect(otherFramework(undefined)).toBeUndefined()
  })
})
