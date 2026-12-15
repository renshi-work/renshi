import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { causeFromWords, MIN_VERSION, needsUpdateText, newerThanTestedNote, TESTED_VERSION } from './tested-versions'

const sdk = (name: string) => JSON.parse(readFileSync(`node_modules/${name}/package.json`, 'utf8')) as Record<string, unknown>

describe("the SDKs' versions", () => {
  // An SDK that stops saying it would silently let every version through.
  it('are read from the packages', () => {
    for (const id of ['claude', 'codex', 'copilot'] as const) expect(TESTED_VERSION[id], id).toMatch(/^\d+\.\d+\.\d+/)
    expect(MIN_VERSION.claude).toBe(sdk('@anthropic-ai/claude-agent-sdk').claudeCodeVersion)
    // The Codex SDK depends on the CLI of its own number.
    expect((sdk('@openai/codex-sdk').dependencies as Record<string, string>)['@openai/codex']).toBe(TESTED_VERSION.codex)
  })
})

describe('needsUpdateText', () => {
  it('says what is installed and what is needed', () => {
    expect(needsUpdateText('2.1.311 (Claude Code)', '2.1.326')).toBe('Version 2.1.311 is installed. Renshi needs 2.1.326 or newer.')
    expect(needsUpdateText(undefined, '2.1.326')).toBe('Renshi needs 2.1.326 or newer.')
    // A Copilot whose number is high enough and whose protocol is not.
    expect(needsUpdateText('1.0.120', '1.0.114')).toBe('Version 1.0.120 is installed. Renshi needs a newer one.')
  })
})

describe('newerThanTestedNote', () => {
  const tested = TESTED_VERSION.claude!
  const crash = 'Claude Code process exited with code 1'

  it('is for a version above the tested one', () => {
    expect(newerThanTestedNote('claude', '99.0.0', crash)).toBe(
      `You have Claude Code 99.0.0, newer than the version Renshi was tested with (${tested}). If this keeps happening, update Renshi.`
    )
    expect(newerThanTestedNote('claude', tested, crash)).toBeUndefined()
    expect(newerThanTestedNote('claude', '2.1.0', crash)).toBeUndefined()
    expect(newerThanTestedNote('claude', undefined, crash)).toBeUndefined()
    // No tested version known.
    expect(newerThanTestedNote('deepseek', '99.0.0', crash)).toBeUndefined()
  })

  it('is not for an error about something else', () => {
    expect(newerThanTestedNote('claude', '99.0.0', crash, 'account')).toBeUndefined()
    for (const [error, cause] of [
      ["You've hit your usage limit. Try again at 5 PM.", 'limit'],
      ['Invalid API key · Please run /login', 'account'],
      ['Not signed in to Codex', 'account'],
      ['exceeded retry limit, last status: 401 Unauthorized', 'account'],
      ['stream disconnected before completion', 'service'],
      ['getaddrinfo ENOTFOUND api.anthropic.com', 'service'],
      ['API Error: 529 Overloaded', 'service']
    ] as const) {
      expect(causeFromWords(error), error).toBe(cause)
      expect(newerThanTestedNote('claude', '99.0.0', error), error).toBeUndefined()
    }
    for (const error of [crash, 'unexpected argument --foo', 'Unknown event type: item.renamed']) expect(causeFromWords(error), error).toBeUndefined()
  })
})
