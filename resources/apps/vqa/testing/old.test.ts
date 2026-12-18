import type { OldTestBatch } from '@renshi/app-sdk/server'
import { describe, expect, it } from 'vitest'
import { oldResult, oldRow, oldView } from './old'

/** As Renshi's built-in tests kept one: the last try of each browser, files by their full path. */
const dir = '/s/.renshi/sessions/s1/test-batches/1700-b1'
const failed = 'Error: \u001b[2mexpect(\u001b[22m\u001b[31mlocator\u001b[39m\u001b[2m).\u001b[22mtoBeVisible\u001b[2m()\u001b[22m failed\n\nLocator: getByRole(\'heading\', { name: \'Thank you\' })\nExpected: visible\nTimeout: 5000ms'
const batch: OldTestBatch = {
  id: 'b1',
  number: 3,
  createdAt: 1_000,
  finishedAt: 9_000,
  startedBy: 'agent',
  status: 'failed',
  config: 'playwright.config.ts',
  environment: 'Staging',
  command: 'npx playwright test tests/pay.spec.ts',
  selected: true,
  dir,
  runs: [
    {
      caseId: 'pays',
      title: 'Pays',
      describes: ['Checkout'],
      file: 'tests/pay.spec.ts',
      line: 4,
      status: 'failed',
      results: [
        {
          project: 'webkit',
          status: 'failed',
          outcome: 'unexpected',
          retry: 1,
          durationMs: 5200,
          errors: [{ message: failed, location: { file: 'tests/pay.spec.ts', line: 9, column: 5 } }],
          attachments: [
            { name: 'screenshot', contentType: 'image/png', path: `${dir}/output/a/test-failed-1.png` },
            { name: 'video', contentType: 'video/webm', path: `${dir}/output/a/video.webm` },
            { name: 'trace', contentType: 'application/zip', path: `${dir}/output/a/trace.zip` },
            { name: 'error-context', contentType: 'text/markdown', path: `${dir}/output/a/error-context.md` }
          ]
        },
        { project: 'chromium', status: 'passed', outcome: 'expected', retry: 0, durationMs: 800, errors: [], attachments: [] }
      ]
    },
    { caseId: 'refunds', title: 'Refunds', describes: ['Checkout'], file: 'tests/pay.spec.ts', line: 20, status: 'flaky', results: [{ project: 'chromium', status: 'passed', outcome: 'flaky', retry: 1, durationMs: 300, errors: [], attachments: [] }] },
    { caseId: 'finds', title: 'Finds', describes: [], file: 'tests/find.spec.ts', line: 2, status: 'did-not-run', results: [] }
  ]
}

describe('a batch of before Testing was an app', () => {
  it('is a row of the list like the others, read-only', () => {
    expect(oldRow(batch)).toEqual({
      id: 'b1',
      number: 3,
      name: '3 tests',
      status: 'failed',
      environment: { name: 'Staging' },
      startedBy: 'agent',
      createdAt: 1_000,
      finishedAt: 9_000,
      durationMs: 8_000,
      counts: { total: 3, passed: 0, failed: 1, flaky: 1, skipped: 0, notRun: 1 },
      old: true
    })
    expect(oldRow({ ...batch, selected: false }).name).toBe('All tests')
    expect(oldRow({ ...batch, runs: batch.runs.slice(0, 1) }).name).toBe('Pays')
  })

  it('says why it ended early', () => {
    expect(oldRow({ ...batch, status: 'errored', error: 'Error: Cannot find module \'@playwright/test\'\n    at x', runs: [] })).toMatchObject({
      status: 'not-started',
      problem: { kind: 'other', headline: "Cannot find module '@playwright/test'" }
    })
    expect(oldRow({ ...batch, status: 'stopped' }).status).toBe('stopped')
  })

  it('opens with its tests in a line each, the failure in words and the browsers it fails in alone', () => {
    const view = oldView(batch)
    expect(view).toMatchObject({ config: 'playwright.config.ts', command: 'npx playwright test tests/pay.spec.ts', outputFile: `${dir}/output.log`, old: true })
    expect(view.results.map((r) => [r.title, r.verdict, r.headline, r.only])).toEqual([
      ['Pays', 'failed', 'The heading “Thank you” never appeared', ['webkit']],
      ['Refunds', 'flaky', undefined, undefined],
      ['Finds', 'not-run', undefined, undefined]
    ])
  })

  it('opens one test with its kept files where Testing shows them, failing browser first', () => {
    const result = oldResult(batch, 'pays')
    expect(result.batch).toEqual({ id: 'b1', number: 3, environment: { name: 'Staging' }, status: 'failed', startedBy: 'agent', old: true })
    expect(result.projects.map((p) => [p.name, p.verdict])).toEqual([
      ['webkit', 'failed'],
      ['chromium', 'passed']
    ])
    const [shown] = result.projects[0].tries
    expect(shown).toMatchObject({ retry: 1, verdict: 'failed', durationMs: 5200, steps: [], code: [], files: [] })
    expect(shown.failures[0]).toMatchObject({ headline: 'The heading “Thank you” never appeared', file: 'tests/pay.spec.ts', line: 9 })
    expect(shown.pictures.map((f) => f.path)).toEqual([`${dir}/output/a/test-failed-1.png`])
    expect(shown.videos).toEqual([{ name: 'video', type: 'video/webm', path: `${dir}/output/a/video.webm`, fromMs: 0 }])
    expect([shown.trace?.path, shown.outline?.path]).toEqual([`${dir}/output/a/trace.zip`, `${dir}/output/a/error-context.md`])
    expect(() => oldResult(batch, 'gone')).toThrow('This test is not in batch 3.')
  })
})
