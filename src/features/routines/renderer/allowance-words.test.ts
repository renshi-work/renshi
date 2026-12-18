import '@/test-window-api'
import { expect, it } from 'vitest'
import type { RoutineAllowance } from '../shared'
import { allowanceWords, allowedCount } from './allowance-words'

it.each<[RoutineAllowance, ReturnType<typeof allowanceWords>]>([
  [{ tool: 'Bash', what: 'pnpm test' }, { text: 'pnpm test', code: true }],
  [{ tool: 'Edit' }, { text: 'Edits in its folder' }],
  [{ tool: 'Edit', what: '/a.ts\n/b.ts' }, { text: 'Edit /a.ts, /b.ts' }],
  [{ tool: 'WebFetch', what: 'example.com' }, { text: 'Fetch example.com' }]
])('%o', (allowance, words) => expect(allowanceWords(allowance)).toEqual(words))

it('allowedCount names commands only when all are', () => {
  const bash = { tool: 'Bash', what: 'ls' }
  expect(allowedCount([bash])).toBe('1 command')
  expect(allowedCount([bash, bash])).toBe('2 commands')
  expect(allowedCount([bash, bash, { tool: 'Edit' }])).toBe('3 permissions')
})
