import { useEffect, useRef, useState } from 'react'
import { changesSite, fillsEmpty, isOptionalKey, isSecretKey, keyValue, siteLabel, siteOf, type AppHolder, type AppKeyDef, type AppSource, type KeysDescription } from '../../shared'
import { appsClient } from '../client'

/** The fields of an app's keys as they are typed (install, change, update, the card check_app waits on). */
export interface AppKeysForm {
  defs: AppKeyDef[]
  /** The fields to show, in the manifest's order: all, or those `only` and the app's `describeKeys` keep. */
  shown: AppKeyDef[]
  /** What a key's field shows. */
  text: (def: AppKeyDef) => string
  /** Its saved secret stays when the field is left blank. */
  kept: (def: AppKeyDef) => boolean
  set: (def: AppKeyDef, text: string) => void
  /** What is in the fields, by key name; blank ones left out, except an optional one ('' clears it). */
  typed: Record<string, string>
  ready: boolean
  /** The keys the app's check refused, and its own words for them. */
  refused: string[]
  refusedLines: Record<string, string>
  refuse: (names: string[], lines?: Record<string, string>) => void
  /** What the app's `describeKeys` said for the address typed (null before, or without one). */
  described: KeysDescription | null
  /** A field's choices, when there are several (a select). */
  choices: (def: AppKeyDef) => string[] | undefined
}

export interface AppKeysOptions {
  /** Whose `describeKeys` decides the fields (the site keys alone until one holds an address): an installed app's id, or the files being built. */
  of?: string | AppSource
  /**
   * Only these keys are shown and typed (Change key's secrets alone); the others keep their saved values. The app's
   * `describeKeys` still hides those its saved address does not need; until it answers, the optional ones wait.
   */
  only?: string[]
}

const DESCRIBE_DELAY = 400

/**
 * `saved`: what the app has already. Plain fields start with it; with several keys, a secret one left blank stays as it
 * is, unless the site changes: it was given for the other one. With `of`, the app's own `describeKeys` decides which
 * fields show, fills those the user has not typed in, and may refuse the address.
 */
export function useAppKeys(defs: AppKeyDef[], saved?: Pick<AppHolder, 'keys' | 'keyValues'>, options: AppKeysOptions = {}): AppKeysForm {
  const [texts, setTexts] = useState<Record<string, string>>({})
  const [refused, setRefused] = useState<{ names: string[]; lines: Record<string, string> }>({ names: [], lines: {} })
  const [description, setDescription] = useState<{ for: string; answer: KeysDescription | null } | null>(null)
  // The app has no describeKeys: asked once.
  const [none, setNone] = useState(false)
  const values = saved?.keyValues ?? {}
  const { only } = options
  const own = (def: AppKeyDef) => {
    const value = isSecretKey(def) ? '' : (values[def.name] ?? '')
    return texts[def.name] ?? (def.format === 'site' && value ? siteLabel(value) : value)
  }
  const sites = Object.fromEntries(defs.filter((def) => def.format === 'site').map((def) => [def.name, own(def).trim()]))
  const moved = changesSite(defs, values, sites)

  // What describeKeys is asked about: the plain fields as the user left them (never what it filled itself).
  const asked = Object.fromEntries(defs.filter((def) => !isSecretKey(def) && own(def).trim()).map((def) => [def.name, own(def).trim()]))
  // Asked from the start: before an address, it shows the site keys alone (the rest depends on it). An app without site
  // keys (an email and a password) is asked once a plain value is typed; before, its first plain key and its secrets show.
  const hasSites = defs.some((def) => def.format === 'site')
  const describable = !!options.of && !none
  const addressed = hasSites ? defs.some((def) => def.format === 'site' && !!asked[def.name] && !!siteOf(asked[def.name])) : Object.keys(asked).length > 0
  const askKey = !describable ? '' : hasSites ? JSON.stringify(addressed ? asked : {}) : addressed ? JSON.stringify(asked) : ''
  // Whose describeKeys: as text, so an AppSource made afresh at each render asks nothing again.
  const of = options.of === undefined ? '' : JSON.stringify(options.of)
  // The first ask goes at once; then typing waits for a pause.
  const answered = useRef(false)
  useEffect(() => {
    if (!askKey || !of) return
    let live = true
    const timer = setTimeout(() => {
      appsClient.describeKeys(JSON.parse(of) as string | AppSource, JSON.parse(askKey) as Record<string, string>).then(
        (answer) => {
          if (!live) return
          answered.current = true
          if (answer === null) setNone(true)
          setDescription({ for: askKey, answer })
        },
        () => live && setDescription({ for: askKey, answer: {} })
      )
    }, answered.current ? DESCRIBE_DELAY : 0)
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [askKey, of])
  // The last answer stays up while the next is asked, so the fields do not jump at each key typed.
  const described = askKey ? (description?.answer ?? null) : null
  const pending = !!askKey && description?.for !== askKey

  // Until the first answer, the site keys alone (what an app with describeKeys shows before an address), or the first plain
  // key and the secrets of an app without one.
  const firstPlain = defs.find((def) => !isSecretKey(def))
  const before = only
    ? defs.filter((def) => only.includes(def.name) && !isOptionalKey(def))
    : hasSites
      ? defs.filter((def) => def.format === 'site')
      : defs.filter((def) => isSecretKey(def) || def === firstPlain)
  const show = describable && (!askKey || !description) ? before.map((def) => def.name) : described?.show
  // A key its check refused shows, even one the description hid (a mail server found from the address, refused).
  const shownNames = new Set(
    defs.map((def) => def.name).filter((name) => (!only || only.includes(name)) && (!show || show.includes(name) || refused.names.includes(name)))
  )
  const shown = defs.filter((def) => shownNames.has(def.name))
  // Filled only where the user has not typed, and not over a saved value for the same site.
  const filled = (def: AppKeyDef) =>
    texts[def.name] === undefined && !isSecretKey(def) && def.format !== 'site' && (values[def.name] === undefined || moved) ? described?.fill?.[def.name] : undefined
  const text = (def: AppKeyDef) => filled(def) ?? own(def)

  const typed: Record<string, string> = {}
  for (const def of defs) {
    if (only && !only.includes(def.name)) continue
    // A field not shown is not kept (an optional plain one is cleared, any other keeps what it had), unless the app's description
    // fills it: a value found from what was typed (a mail server), shown in the secret's "Goes only to".
    const found = !isSecretKey(def) ? described?.fill?.[def.name]?.trim() : undefined
    const value = shownNames.has(def.name) ? text(def).trim() : (found ?? '')
    if (value || fillsEmpty(def)) typed[def.name] = value
  }
  // Change key's secrets alone: with several, one left blank stays (an MCP key added beside the API key).
  const kept = (def: AppKeyDef) => (!only || only.length > 1) && defs.length > 1 && isSecretKey(def) && !moved && !!saved?.keys?.includes(def.name)
  const ready =
    !pending &&
    !described?.problem &&
    shown.every((def) => (typed[def.name] ? !!keyValue(def, typed[def.name]) : isOptionalKey(def) || kept(def)))
  return {
    defs,
    shown,
    text,
    kept,
    set: (def, next) => {
      setTexts((all) => ({ ...all, [def.name]: next }))
      setRefused({ names: [], lines: {} })
    },
    typed,
    ready,
    refused: refused.names,
    refusedLines: refused.lines,
    refuse: (names, lines = {}) => setRefused({ names, lines }),
    described,
    choices: (def) => {
      const list = described?.choices?.[def.name]
      return list && list.length > 1 ? list : undefined
    }
  }
}
