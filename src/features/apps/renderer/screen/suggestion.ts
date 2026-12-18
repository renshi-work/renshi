import type { DeclaredScreen, PlaceScreen } from '../commands/store'

/** What the chip and Ask agent's pill say of a screen context: "Mail · Search: from:acme invoice", then "· 23". */
export interface ScreenWords {
  text: string
  /** The count, apart (quieter): "· 23". */
  count?: string
  /** "in “invoice”": a selection made in a search, quieter still. */
  where?: string
}

/** A screen context in words: the app's name before it in the chat's chip (`named`), alone in Ask agent's pill. */
export function screenWords(context: DeclaredScreen, name?: string): ScreenWords {
  const prefix = name ? `${name} · ` : ''
  if (context.kind === 'search') {
    return { text: `${prefix}${context.query ? `Search: ${context.query}` : context.label}`, ...(context.count !== undefined && { count: `· ${context.count}` }) }
  }
  return { text: `${prefix}${context.label}`, ...(context.kind === 'selection' && context.query && { where: `in “${context.query}”` }) }
}

/** The same thing on screen, whichever place shows it: the app's installation and what it says. */
export const screenKey = (screen: Pick<PlaceScreen, 'installation' | 'name' | 'context'>): string =>
  JSON.stringify([screen.installation ?? screen.name, screen.context])

/** What the chip remembers per chat: what was dismissed, and the item each context became (its attachable's id). */
export interface ChipMemory {
  dismissed: Set<string>
  taken: Map<string, string>
}

export const newChipMemory = (): ChipMemory => ({ dismissed: new Set(), taken: new Map() })

/**
 * The chip the chat's message box offers (decision 8): the screen context of an app page in this session's workspace,
 * while the chat shows; never once dismissed, nor while the item it became is in the draft. It never adds itself.
 */
export function suggestion({
  screen,
  chatShown,
  memory,
  attached
}: {
  screen: PlaceScreen | undefined
  chatShown: boolean
  memory: ChipMemory
  /** The ids the draft carries. */
  attached: readonly string[]
}): PlaceScreen | undefined {
  if (!screen || !chatShown) return undefined
  const key = screenKey(screen)
  if (memory.dismissed.has(key)) return undefined
  const taken = memory.taken.get(key)
  if (taken && attached.includes(taken)) return undefined
  return screen
}
