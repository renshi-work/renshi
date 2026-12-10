import { useEffect, useState } from 'react'
import { PlusIcon, SearchIcon } from 'lucide-react'
import { isSecret } from '../../../shared/core/environments'
import type { Settings, SettingsAction } from '../../../shared/app-settings'
import { scopeLabel } from '../../../shared/variables'
import { Button } from '@renshi/design/components/button'
import { Empty, EmptyHeader, EmptyTitle } from '@renshi/design/components/empty'
import { InputGroup, InputGroupAddon, InputGroupInput } from '@renshi/design/components/input-group'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@renshi/design/components/table'
import { ImportVariablesDialog } from '@/settings/ImportVariablesDialog'
import { VariableCell } from '@/settings/VariableCell'
import { VariableDetailsDialog } from '@/settings/VariableDetailsDialog'
import { VariableName } from '@/settings/VariableName'
import { VariableRowMenu } from '@/settings/VariableRowMenu'
import { variableRowId } from '@/settings/VariablesGrid'
import { applySettings, useSettings } from '@/hooks/use-settings'
import { errorMessage } from '@/lib/errors'
import { projectName } from '@/lib/sessions'

/** Where a project gives `key` its own value: "acme-web · All environments", "acme-web · Staging". */
function overriddenIn(settings: Settings, key: string): string[] {
  const places: string[] = []
  for (const [path, project] of Object.entries(settings.projects)) {
    if (project.env?.some((v) => v.key === key && v.value)) places.push(`${projectName(path)} · ${scopeLabel('project', project)}`)
    for (const e of project.environments ?? []) if (e.env?.some((v) => v.key === key && v.value)) places.push(`${projectName(path)} · ${e.name}`)
  }
  return places
}

/**
 * Settings → Variables (page id `environment`): the variables every project gets, the
 * one-column version of a project's Variables grid. A target `var:<NAME>:global` opens a row.
 */
export function EnvironmentSettings({ target }: { target?: { id: string; nonce: number } }) {
  const settings = useSettings()
  const rows = settings.env.filter((v) => v.key.trim()).sort((a, b) => a.key.localeCompare(b.key))
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState<string | null>(null)
  const [editing, setEditing] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const [importing, setImporting] = useState(false)
  const [error, setError] = useState('')

  const [seenTarget, setSeenTarget] = useState<number>()
  const focusKey = target?.id.startsWith('var:') ? target.id.slice(4).split(':')[0] : undefined
  if (target && target.nonce !== seenTarget) {
    setSeenTarget(target.nonce)
    if (focusKey) {
      setQuery('')
      setOpen(focusKey)
    }
  }
  useEffect(() => {
    if (focusKey) document.getElementById(variableRowId(focusKey))?.scrollIntoView({ block: 'center', behavior: 'smooth' })
  }, [focusKey, target?.nonce])

  /** Each change is a `variable.*` action at the global scope (project ''); a refusal shows above the table. */
  const apply = (action: SettingsAction) => {
    setError('')
    applySettings(action).catch((err) => setError(errorMessage(err)))
  }
  const words = query.trim().toLowerCase()
  const shown = rows.filter((v) => !words || v.key.toLowerCase().includes(words) || v.description?.toLowerCase().includes(words))
  const editingRow = rows.find((v) => v.key === editing)

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-8 pt-8 pb-16">
      <div className="flex items-baseline gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">Variables</h1>
        <span className="text-sm text-muted-foreground">All projects</span>
      </div>
      <div id="setting-env" className="flex scroll-mt-6 flex-col gap-3">
        <div className="flex items-center gap-2">
          <InputGroup className="w-56">
            <InputGroupAddon>
              <SearchIcon />
            </InputGroupAddon>
            <InputGroupInput aria-label="Filter variables" placeholder="Filter" value={query} onChange={(e) => setQuery(e.target.value)} />
          </InputGroup>
          <Button variant="outline" size="sm" className="ml-auto" onClick={() => setImporting(true)}>
            Import .env…
          </Button>
          <Button size="sm" onClick={() => setAdding(true)}>
            <PlusIcon data-icon="inline-start" />
            Add variable
          </Button>
        </div>
        {error && <p className="text-sm text-destructive">{error}</p>}
        <div className="rounded-lg border">
          {rows.length ? (
            <Table className="table-fixed">
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead>Variable</TableHead>
                  <TableHead className="w-48">Value</TableHead>
                  <TableHead className="w-44 border-l">Overridden in</TableHead>
                  <TableHead className="w-10" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {shown.map((v) => {
                  const places = overriddenIn(settings, v.key)
                  return (
                    <TableRow key={v.key} id={variableRowId(v.key)} className="scroll-mt-6 hover:bg-transparent">
                      <TableCell className="max-w-0 py-0">
                        <VariableName name={v.key} description={v.description} secret={isSecret(v)} />
                      </TableCell>
                      <TableCell className="max-w-0 p-0">
                        <VariableCell
                          name={v.key}
                          scopeLabel="All projects"
                          cell={v.value ? { state: 'set', value: v.value } : { state: 'declared' }}
                          secret={isSecret(v)}
                          ownValue={v.value}
                          chain={[]}
                          sourceLabel={(s) => s}
                          open={open === v.key}
                          onOpenChange={(next) => setOpen(next ? v.key : null)}
                          onSave={(value) => apply({ type: 'variable.set', project: '', scope: 'global', key: v.key, value })}
                        />
                      </TableCell>
                      <TableCell className="max-w-0 border-l">
                        <span className={places.length ? 'block truncate text-xs text-muted-foreground' : 'text-xs text-muted-foreground/40'}>
                          {places.length ? places.join(', ') : '—'}
                        </span>
                      </TableCell>
                      <TableCell className="px-1 py-0">
                        <VariableRowMenu
                          name={v.key}
                          onEdit={() => setEditing(v.key)}
                          onDelete={() => apply({ type: 'variable.remove', project: '', scope: 'global', key: v.key })}
                        />
                      </TableCell>
                    </TableRow>
                  )
                })}
              </TableBody>
            </Table>
          ) : (
            <Empty className="py-8">
              <EmptyHeader>
                <EmptyTitle>No variables</EmptyTitle>
              </EmptyHeader>
            </Empty>
          )}
          {rows.length > 0 && !shown.length && (
            <Empty className="py-8">
              <EmptyHeader>
                <EmptyTitle>No matching variables</EmptyTitle>
              </EmptyHeader>
            </Empty>
          )}
        </div>
      </div>

      <VariableDetailsDialog
        open={adding}
        onOpenChange={setAdding}
        taken={rows.map((v) => v.key)}
        onSave={({ key, description, secret, value }) =>
          apply({ type: 'variable.declare', project: '', scope: 'global', variable: { key, description, secret }, value })
        }
      />
      <VariableDetailsDialog
        open={!!editingRow}
        onOpenChange={(next) => !next && setEditing(null)}
        initial={editingRow && { key: editingRow.key, description: editingRow.description, secret: isSecret(editingRow) }}
        taken={rows.map((v) => v.key)}
        onSave={({ key, description, secret }) => {
          // Description and secrecy belong to the name: every project's entries follow.
          if (editingRow) apply({ type: 'variable.edit', project: '', key: editingRow.key, rename: key, description, secret, everyProject: true })
        }}
      />
      <ImportVariablesDialog
        open={importing}
        onOpenChange={setImporting}
        settings={settings}
        project=""
        scopes={[{ scope: 'global', label: 'All projects' }]}
        onImport={(scope, variables) => apply({ type: 'variable.import', project: '', scope, variables })}
      />
    </div>
  )
}
