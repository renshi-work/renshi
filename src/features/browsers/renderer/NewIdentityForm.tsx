import { useState } from 'react'
import { PlusIcon } from 'lucide-react'
import { BrowserKindMark } from './BrowserKindMark'
import { Command, CommandGroup, CommandInput, CommandItem, CommandList, CommandShortcut } from '@renshi/design/components/command'
import { Kbd } from '@renshi/design/components/kbd'
import { applySettings, useSettings } from '@/hooks/use-settings'
import { unusedIdentities } from './identities'
import { errorMessage } from '@/lib/errors'
import { shortcutLabel } from '@/lib/shortcuts'
import { cn } from '@/lib/utils'

/**
 * "New identity…", a picker like the app's others: a name field over the app's identities the project does not use
 * yet (filtered while typing). The row Enter takes is the first one, highlighted and showing the key: `Create
 * "‹name›"` while no identity has that exact name, else that identity, which is attached instead of created twice
 * (cmdk highlights the first row after each keystroke, so the order is what makes Enter predictable). `onDone` gets
 * the identity's id.
 */
export function NewIdentityForm({ project, onDone }: { project: string; onDone: (id: string) => void }) {
  const settings = useSettings()
  const [name, setName] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const clean = name.replace(/\s+/g, ' ').trim()
  const query = clean.toLowerCase()
  const found = unusedIdentities(settings, project).filter((i) => i.name.toLowerCase().includes(query))
  const exact = found.find((i) => i.name.toLowerCase() === query)
  const matches = exact ? [exact, ...found.filter((i) => i !== exact)] : found
  const creates = !!query && !exact

  const submit = async (value: string) => {
    if (!value || busy) return
    setBusy(true)
    setError('')
    try {
      const next = await applySettings({ type: 'identity.create', name: value, project })
      const identity = next.browserIdentities.find((i) => i.name.toLowerCase() === value.toLowerCase())
      if (identity) onDone(identity.id)
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }
  // Only the highlighted row shows the key.
  const enter = (
    <CommandShortcut className="invisible group-data-selected/command-item:visible">
      <Kbd>{shortcutLabel('enter')}</Kbd>
    </CommandShortcut>
  )
  const rows = matches.length > 0 || creates
  return (
    <Command shouldFilter={false} className={cn(!rows && !error && 'pb-2')}>
      <CommandInput
        autoFocus
        aria-label="Identity name"
        aria-invalid={!!error || undefined}
        placeholder="Identity name"
        value={name}
        onValueChange={(value) => {
          setName(value)
          setError('')
        }}
      />
      {rows && (
        <CommandList>
          <CommandGroup>
            {creates && (
              <CommandItem value="create" disabled={busy} onSelect={() => void submit(clean)}>
                <PlusIcon className="text-muted-foreground" />
                <span className="truncate">Create “{clean}”</span>
                {enter}
              </CommandItem>
            )}
            {matches.map((identity) => (
              <CommandItem key={identity.id} value={`identity ${identity.id}`} disabled={busy} onSelect={() => void submit(identity.name)}>
                <BrowserKindMark kind="identity" className="text-muted-foreground" />
                <span className="truncate">{identity.name}</span>
                {enter}
              </CommandItem>
            ))}
          </CommandGroup>
        </CommandList>
      )}
      {error && (
        <p role="alert" className="px-3 py-2 text-xs text-destructive">
          {error}
        </p>
      )}
    </Command>
  )
}
