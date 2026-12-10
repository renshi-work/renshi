import type { MainKind } from '../../../main/attachables/kind'
import type { TestBatch, TestCaseSelection } from '../shared'
import { testBatchPrompt, testCasesPrompt } from './agent-text'

/** A test batch, as main sees it: its results for the agent; the file manager shows its folder. */
export const testBatchKind: MainKind<TestBatch> = {
  folder: 'test-batches',
  prompt: (a) => testBatchPrompt(a),
  mainFile: (a) => a.dir
}

/** Test cases handed to the agent (with cases.json in its folder). */
export const testCasesKind: MainKind<TestCaseSelection> = {
  folder: 'test-cases',
  prompt: (a) => testCasesPrompt(a),
  mainFile: (a) => a.dir
}
