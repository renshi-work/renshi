import { useRef, useState } from 'react'
import { LockIcon, LockOpenIcon } from 'lucide-react'
import type { Settings } from '../../../shared/app-settings'
import { parseDotEnv, scopeLabel, scopeVars, variableIdentity, type VariableScope } from '../../../shared/variables'
import { Button } from '@renshi/design/components/button'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@renshi/design/components/dialog'
import { Select, SelectContent, SelectTrigger, SelectValue } from '@renshi/design/components/select'
import { Textarea } from '@renshi/design/components/textarea'
import { Toggle } from '@renshi/design/components/toggle'
import { ScopeSelectItems, type ScopeChoice } from '@/settings/VariableDetailsDialog'
import { cn } from '@/lib/utils'
import { report } from '@/lib/report'

export interface ImportedVariable {
  key: string
  value: string
  /** New names only: whether to keep it secret. */
  secret?: boolean
}

type Effect = { kind: 'new' } | { kind: 'change'; text: string } | { kind: 'skip'; text: string }

/** What importing `key=value` into `scope` would do. */
function effectOf(
  settings: Pick<Settings, 'env' | 'projects'>,
  project: string,
  scope: VariableScope,
  key: string,
  value: string
): Effect {
  const own = scopeVars(settings, project, scope).find((v) => v.key === key)
  if (own) {
    if (own.value === value) return { kind: 'skip', text: 'Unchanged, skipped' }
    return { kind: 'change', text: own.value ? 'Changes the value' : 'Sets the missing value' }
  }
  // The wider scopes this one inherits from, nearest first.
  const wider: VariableScope[] = scope === 'global' ? [] : scope === 'project' ? ['global'] : ['project', 'global']
  for (const w of wider) {
    const entry = scopeVars(settings, project, w).find((v) => v.key === key && v.value)
    if (!entry) continue
    const label = scopeLabel(w, settings.projects[project])
    return entry.value === value ? { kind: 'skip', text: `Same as ${label}, skipped` } : { kind: 'change', text: `Overrides ${label}` }
  }
  return variableIdentity(settings, project, key).exists ? { kind: 'change', text: 'Sets the value' } : { kind: 'new' }
}

/** Pastes or reads a `.env` file into one scope, showing what each line adds, changes or skips. */
export function ImportVariablesDialog({
  open,
  onOpenChange,
  settings,
  project,
  scopes,
  onImport
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  settings: Pick<Settings, 'env' | 'projects'>
  /** The project (empty for the global page). */
  project: string
  /** Where it can go; the first is preselected. */
  scopes: ScopeChoice[]
  onImport: (scope: VariableScope, variables: ImportedVariable[]) => void
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-xl">
        {open && (
          <ImportForm settings={settings} project={project} scopes={scopes} onImport={onImport} onCancel={() => onOpenChange(false)} />
        )}
      </DialogContent>
    </Dialog>
  )
}

function ImportForm({
  settings,
  project,
  scopes,
  onImport,
  onCancel
}: {
  settings: Pick<Settings, 'env' | 'projects'>
  project: string
  scopes: ScopeChoice[]
  onImport: (scope: VariableScope, variables: ImportedVariable[]) => void
  onCancel: () => void
}) {
  const [scope, setScope] = useState<VariableScope>(scopes[0].scope)
  const [text, setText] = useState('')
  // New names made plain (secret is the default).
  const [plain, setPlain] = useState<Set<string>>(new Set())
  const file = useRef<HTMLInputElement>(null)

  const parsed = parseDotEnv(text).map((v) => ({ ...v, effect: effectOf(settings, project, scope, v.key, v.value) }))
  const kept = parsed.filter((v) => v.effect.kind !== 'skip')
  const added = parsed.filter((v) => v.effect.kind === 'new').length
  const changed = parsed.filter((v) => v.effect.kind === 'change').length
  const skipped = parsed.length - kept.length

  const togglePlain = (key: string) =>
    setPlain((set) => {
      const next = new Set(set)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })

  return (
    <div className="flex flex-col gap-4">
      <DialogHeader>
        <DialogTitle>Import variables</DialogTitle>
      </DialogHeader>
      <div className="flex items-center gap-2">
        {scopes.length > 1 && (
          <>
            <span className="text-sm text-muted-foreground">Into</span>
            <Select value={scope} onValueChange={(s) => setScope(s as VariableScope)}>
              <SelectTrigger size="sm" aria-label="Into">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <ScopeSelectItems scopes={scopes} />
              </SelectContent>
            </Select>
          </>
        )}
        <Button variant="outline" size="sm" className="ml-auto" onClick={() => file.current?.click()}>
          Choose file…
        </Button>
        <input
          ref={file}
          type="file"
          className="hidden"
          onChange={(e) => {
            const picked = e.target.files?.[0]
            e.target.value = ''
            if (picked) report(picked.text().then(setText), 'Could not read the file')
          }}
        />
      </div>
      <Textarea
        aria-label="Pasted .env"
        autoFocus
        rows={6}
        spellCheck={false}
        variant="mono"
        className="max-h-48"
        placeholder={'API_KEY=…\nTEST_USER_EMAIL=qa@example.com'}
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
      {parsed.length > 0 && (
        <div className="flex max-h-56 flex-col overflow-y-auto rounded-lg border">
          {parsed.map((v) => (
            <div key={v.key} className="flex min-h-9 items-center gap-2 border-t px-2.5 py-1 text-sm first:border-t-0">
              <span className="w-48 shrink-0 truncate font-mono text-xs">{v.key}</span>
              <span className={cn('min-w-0 flex-1 truncate text-xs', v.effect.kind === 'skip' && 'text-muted-foreground')}>
                {v.effect.kind === 'new' ? 'New' : v.effect.text}
              </span>
              {v.effect.kind === 'new' && (
                <Toggle size="sm" aria-label="Secret" pressed={!plain.has(v.key)} onPressedChange={() => togglePlain(v.key)}>
                  {plain.has(v.key) ? <LockOpenIcon /> : <LockIcon />}
                </Toggle>
              )}
            </div>
          ))}
        </div>
      )}
      <DialogFooter className="items-center">
        {parsed.length > 0 && (
          <span className="mr-auto text-sm text-muted-foreground">
            {[added && `${added} new`, changed && `${changed} changed`, skipped && `${skipped} skipped`].filter(Boolean).join(' · ')}
          </span>
        )}
        <Button variant="outline" onClick={onCancel}>
          Cancel
        </Button>
        <Button
          disabled={!kept.length}
          onClick={() => {
            onImport(
              scope,
              kept.map((v) => ({ key: v.key, value: v.value, ...(v.effect.kind === 'new' && { secret: !plain.has(v.key) }) }))
            )
            onCancel()
          }}
        >
          {kept.length ? `Import ${kept.length}` : 'Import'}
        </Button>
      </DialogFooter>
    </div>
  )
}
