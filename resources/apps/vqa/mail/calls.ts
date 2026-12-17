import { server } from '@renshi/app'
import type * as Server from './server'

/** server.ts's functions as the pages call them, typed from its exports (each answer crosses as JSON). */
type Calls = {
  [K in keyof typeof Server as (typeof Server)[K] extends (...args: never[]) => unknown ? K : never]: (typeof Server)[K] extends (...args: infer A) => infer R
    ? (...args: A) => Promise<Awaited<R>>
    : never
}

export const mail = server as unknown as Calls
