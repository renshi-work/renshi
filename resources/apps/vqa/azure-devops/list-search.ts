import { useEffect, useRef, useState } from 'react'
import { asAdoError } from './parts'
import type { ChoiceAsk, Found } from './types'

/**
 * A long list (people, tags) searched in Azure DevOps as the user types: the first ones, every one after Load all, or
 * every one matching what is typed (a search never stops at a first page). Each answer is kept while the app runs, by
 * list and question.
 */

/** How long the search waits for the next key before asking. */
const PAUSE = 250

const answers = new Map<string, Found<unknown>>()

/** What a picker needs of a searched list (`Picker`'s `search`, `MoreRow`). */
export interface ListSearch {
  text: string
  setText: (text: string) => void
  /** Azure DevOps' answer to what is on screen is on its way. */
  waiting: boolean
  all: boolean
  complete: boolean
  total?: number
  loadAll: () => void
  /** The list is on screen: a lazy one asks now. */
  open: () => void
}

/**
 * `key` names the list (`load`'s answers depend on nothing else). `lazy`: nothing is asked before `open()`. `typed`:
 * false for a short list, loaded once and searched by the picker itself.
 */
export function useListSearch<T>(key: string, load: (ask: ChoiceAsk) => Promise<Found<T>>, { lazy = false, typed = true } = {}) {
  const [text, setText] = useState('')
  const [asked, setAsked] = useState('')
  const [all, setAll] = useState(false)
  const [opened, setOpened] = useState(!lazy)
  const [, update] = useState(0)
  const [failed, setFailed] = useState<Record<string, string>>({})
  useEffect(() => {
    if (!typed) return
    const timer = setTimeout(() => setAsked(text.trim()), PAUSE)
    return () => clearTimeout(timer)
  }, [text, typed])

  const id = JSON.stringify([key, asked, all])
  useEffect(() => {
    if (!opened || answers.has(id)) return
    let current = true
    load({ text: asked, all }).then(
      (found) => {
        answers.set(id, found)
        if (current) update((n) => n + 1)
      },
      (e: unknown) => current && setFailed((f) => ({ ...f, [id]: asAdoError(e).message }))
    )
    return () => {
      current = false
    }
    // Each question is asked once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, opened])

  // While the next answer comes, the last one of the same list stays on screen.
  const last = useRef<{ key: string; found: Found<T> }>(undefined)
  const answer = answers.get(id) as Found<T> | undefined
  if (answer) last.current = { key, found: answer }
  const found = answer ?? (last.current?.key === key ? last.current.found : undefined)
  const error = failed[id]

  const search: ListSearch = {
    text,
    setText: (t) => {
      setText(t)
      // Cleared (or the picker closed): the first ones at once, not after the pause.
      if (!t.trim()) setAsked('')
    },
    waiting: opened && ((!answer && !error) || (typed && text.trim() !== asked)),
    all,
    complete: !!found?.complete,
    total: found?.total,
    loadAll: () => setAll(true),
    open: () => setOpened(true)
  }
  return { found, error, search }
}
