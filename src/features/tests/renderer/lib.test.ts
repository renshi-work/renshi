import { describe, expect, it } from 'vitest'
import type { TestBatch, TestBatchStatus, TestRunStatus } from '../shared'
import { batchHeadline, finishedRuns } from './lib'

const batch = (status: TestBatchStatus, runs: TestRunStatus[]): TestBatch => ({
  kind: 'test-batch',
  id: 'b1',
  dir: '/b1',
  createdAt: 0,
  number: 1,
  status,
  config: 'playwright.config.ts',
  command: 'npx playwright test',
  selected: false,
  log: 'output.log',
  runs: runs.map((s, i) => ({ caseId: `${i}`, title: `${i}`, describes: [], file: 'a.spec.ts', line: i, status: s, results: [] }))
})

describe('batchHeadline', () => {
  it('counts only the tests that finished in a stopped batch', () => {
    expect(batchHeadline(batch('stopped', ['passed', 'failed', 'did-not-run', 'did-not-run']))).toBe('Stopped after 2 of 4 tests')
  })

  it('counts those with a verdict, skipped ones too, while a batch runs', () => {
    const running = batch('running', ['passed', 'skipped', 'running', 'pending'])
    expect(finishedRuns(running)).toBe(2)
    expect(batchHeadline(running)).toBe('Running 4 tests… 2 done')
  })
})
