import { createElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { VariableLink } from './asked-variables'
import { AnswerItemContext, AskVariablesContext, useAskVariables } from './ask-variables-context'

const LINK: VariableLink = { kind: 'variable', key: 'TEST_PASSWORD', scope: 'env:staging' }

/** A chip clicked as it renders: what it opened in the chat, and whether it opens a dialog of its own instead. */
function click(wrap: (chip: ReactNode) => ReactNode) {
  const opened: [string | null, VariableLink][] = []
  let own = false
  function Chip() {
    const ask = useAskVariables()
    if (ask) ask(LINK)
    else own = true
    return null
  }
  const chat = { open: (id: string | null, link: VariableLink) => void opened.push([id, link]) }
  renderToStaticMarkup(createElement(AskVariablesContext.Provider, { value: chat }, wrap(createElement(Chip))))
  return { opened, own }
}

describe('useAskVariables', () => {
  it('opens the chat’s dialog on the answer a chip is in', () => {
    expect(click((chip) => createElement(AnswerItemContext.Provider, { value: 'a1' }, chip)).opened).toEqual([['a1', LINK]])
  })

  // A dialog of the chip's own stayed over the next chat shown: every open chat stays mounted.
  it('opens the chat’s dialog from a subagent’s report too, which is no answer', () => {
    expect(click((chip) => chip)).toEqual({ opened: [[null, LINK]], own: false })
  })
})
