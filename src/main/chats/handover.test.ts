import { describe, expect, it } from 'vitest'
import type { TranscriptItem } from '../../shared/core/transcript'
import { handoverFile, handoverMarkdown } from './handover'

describe('the hand-over', () => {
  it('names its file after the chat’s slot', () => expect(handoverFile(3)).toBe('chat-3-earlier.md'))

  it('writes the conversation: messages, the agent’s words, its calls one line each, errors and stops', () => {
    const items: TranscriptItem[] = [
      { id: 'u1', kind: 'user', text: 'Check the login page', ts: 1 },
      { id: 'a1', kind: 'assistant', text: 'I will open staging.', ts: 2 },
      { id: 't1', kind: 'tool', name: 'Shell', input: { command: 'pnpm test', description: 'Run the tests' }, status: 'done', ts: 3 },
      { id: 't2', kind: 'tool', name: 'Read', input: { file_path: '/work/shop/src/login.ts' }, status: 'error', ts: 4 },
      { id: 't3', kind: 'tool', name: 'Read', input: { file_path: '/work/shop/src/sub.ts' }, status: 'done', ts: 5, parent: 't9' },
      { id: 'a2', kind: 'assistant', text: 'Two of three cases pass.', ts: 6 },
      { id: 'e1', kind: 'turn-end', ts: 7, agentRef: 'x' },
      { id: 'u2', kind: 'user', text: 'Now Firefox', ts: 8 },
      { id: 'n1', kind: 'notice', level: 'error', text: 'Overloaded', ts: 9 },
      { id: 'e2', kind: 'turn-end', ts: 10, stopped: true }
    ]
    expect(handoverMarkdown(items, 'Login checks')).toBe(`# Earlier conversation: "Login checks"

This chat was branched from the chat "Login checks". Below is what was said there up to the branch point, oldest first. Tool calls are listed by what they did; their output is not kept.

## The user

Check the login page

## You

I will open staging.

- Shell: Run the tests
- Read: /work/shop/src/login.ts (failed)

## You

Two of three cases pass.

## The user

Now Firefox

> Error: Overloaded

> The user stopped this turn.
`)
  })
})
