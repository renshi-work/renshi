import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { PROVIDER_IDS } from '../shared'
import { AGENT_MARKS, AgentMark } from './AgentMark'

describe('AgentMark', () => {
  it('has a mark for every agent', () => {
    expect(Object.keys(AGENT_MARKS).sort()).toEqual([...PROVIDER_IDS].sort())
  })

  it('draws each one in the text colour, at 14 px', () => {
    for (const provider of PROVIDER_IDS) {
      const svg = renderToStaticMarkup(createElement(AgentMark, { provider }))
      expect(svg).toMatch(/^<svg [^>]*fill="currentColor"/)
      expect(svg).toContain('size-3.5')
      expect(svg).toMatch(/<path d="M[^"]+"/)
    }
  })

  it('gives each agent its own logo', () => {
    const drawn = PROVIDER_IDS.map((provider) => renderToStaticMarkup(createElement(AgentMark, { provider })))
    expect(new Set(drawn).size).toBe(PROVIDER_IDS.length)
  })
})
