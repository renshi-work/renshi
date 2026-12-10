import type { SharedKind } from '../../../shared/attachables/kind'
import type { TestBatch, TestCaseSelection } from './types'

export const isTestBatch = (a: { kind: string }): a is TestBatch => a.kind === 'test-batch'

export const isTestCaseSelection = (a: { kind: string }): a is TestCaseSelection => a.kind === 'test-cases'

/** A test batch, as every process sees it: kept for good, its failed tests counted as problems. */
export const testBatchSharedKind: SharedKind<TestBatch> = {
  title: (a) => `Test batch #${a.number}`,
  problems: (a) => a.runs.filter((r) => r.status === 'failed').length,
  singleUse: false,
  chatBound: false,
  recordsChat: false,
  movesWithSession: false
}

/** Test cases handed to the agent: one message of the chat they were attached in. */
export const testCasesSharedKind: SharedKind<TestCaseSelection> = {
  title: (a) => (a.cases.length === 1 ? a.cases[0].test.title : `${a.cases.length} test cases`),
  problems: (a) => a.cases.filter((c) => c.run?.status === 'failed').length,
  singleUse: true,
  chatBound: true,
  recordsChat: true,
  movesWithSession: false
}
