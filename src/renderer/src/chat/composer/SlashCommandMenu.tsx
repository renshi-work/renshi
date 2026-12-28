import { useEffect, useRef } from 'react'
import type { AgentCommand, ProviderId } from '../../../../shared/core/agents'
import { Command, CommandEmpty, CommandGroup, CommandItem, CommandList } from '@renshi/design/components/command'
import { AppLogo } from '../../../../features/apps/renderer'
import { Spinner } from '@renshi/design/components/spinner'

/** What each agent's list holds: Claude Code has commands and skills, the others only skills. */
const LIST_TEXT: Record<ProviderId, { heading: string; empty: string }> = {
  claude: { heading: 'Commands and skills', empty: 'No matching commands or skills.' },
  codex: { heading: 'Skills', empty: 'No matching skills.' },
  copilot: { heading: 'Skills', empty: 'No matching skills.' },
  deepseek: { heading: 'Skills', empty: 'No matching skills.' }
}

/**
 * The list of commands and skills above the composer while a "/word" is typed: name, argument
 * hint and description only (no kind or source decoration but an app's logo on its skills, and a Codex plugin's icon in
 * front of its skills with the plugin's name muted at the end, so two plugins' skills of the same name tell apart). Drawn
 * inline (no portal), so the textarea keeps focus and the native browser view stays up.
 */
export function SlashCommandMenu({
  provider,
  items,
  active,
  loading,
  onActiveChange,
  onSelect
}: {
  provider: ProviderId
  items: AgentCommand[]
  active: number
  loading: boolean
  onActiveChange: (index: number) => void
  onSelect: (command: AgentCommand) => void
}) {
  const listRef = useRef<HTMLDivElement>(null)
  const selected = items[active]

  useEffect(() => {
    listRef.current?.querySelector('[data-selected=true]')?.scrollIntoView({ block: 'nearest' })
  }, [selected])

  return (
    <div
      className="absolute inset-x-0 bottom-full z-10 mb-2 overflow-hidden rounded-xl border bg-popover shadow-md"
      // Keeps the focus (and the caret) in the textarea while clicking an entry.
      onMouseDown={(e) => e.preventDefault()}
    >
      <Command
        shouldFilter={false}
        loop
        value={selected ? itemValue(selected) : ''}
        onValueChange={(value) => {
          const index = items.findIndex((c) => itemValue(c).toLowerCase() === value.toLowerCase())
          if (index !== -1) onActiveChange(index)
        }}
      >
        <CommandList ref={listRef}>
          {loading ? (
            <div className="flex items-center justify-center gap-2 py-6 text-sm text-muted-foreground">
              <Spinner />
              Looking for commands and skills…
            </div>
          ) : (
            <CommandEmpty>{LIST_TEXT[provider].empty}</CommandEmpty>
          )}
          {items.length > 0 && (
            <CommandGroup heading={LIST_TEXT[provider].heading}>
              {items.map((c) => (
                <CommandItem key={itemValue(c)} value={itemValue(c)} onSelect={() => onSelect(c)}>
                  {c.app && <AppLogo icon={c.app.icon} name={c.app.name} />}
                  <span className="shrink-0 font-medium">{c.insert.trim()}</span>
                  {c.argumentHint && <span className="shrink-0 text-muted-foreground">{c.argumentHint}</span>}
                  <span className="min-w-0 flex-1 truncate text-muted-foreground">{c.description}</span>
                  {c.source === 'plugin' && c.app && <span className="max-w-1/4 shrink-0 truncate pl-2 text-xs text-muted-foreground">{c.app.name}</span>}
                </CommandItem>
              ))}
            </CommandGroup>
          )}
        </CommandList>
      </Command>
    </div>
  )
}

function itemValue(c: AgentCommand) {
  return `${c.source}:${c.name}`
}
