import { server as calls } from '@renshi/app'
import type { BatchRow, BatchView, Cases, History, Marks, MissingVariables, RunRequest } from '../types'

/**
 * server.ts as the pages call it: Renshi adds the session of the tab as the last argument. The tools (`mcp.tests`) are
 * typed from their module already.
 */
export const server = calls as unknown as {
  cases(): Promise<Cases>
  listTests(): Promise<Cases>
  marks(): Promise<Marks>
  missingVariables(): Promise<MissingVariables | undefined>
  pickEnvironment(id: string): Promise<void>
  run(request: RunRequest): Promise<BatchRow>
  framework(): Promise<string | undefined>
  openTrace(number: number, test: string): Promise<void>
  batch(number: number): Promise<BatchView>
  output(number: number): Promise<string>
  readTrace(number: number, test: string): Promise<void>
  history(test: string): Promise<History>
  removeBatch(number: number): Promise<void>
}
