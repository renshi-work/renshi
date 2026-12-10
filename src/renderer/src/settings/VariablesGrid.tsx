import { useEffect, useState } from 'react'
import { PlusIcon, SearchIcon } from 'lucide-react'
import { APP_VARIABLES } from '../../../shared/core/app-variables'
import { defaultEnvironment, projectEnvironments } from '../../../shared/core/environments'
import type { SettingsAction } from '../../../shared/app-settings'
import { envScope, scopeChoiceLabel, scopeLabel, scopeVars, variableTable, type VariableScope } from '../../../shared/variables'
import { Badge } from '@renshi/design/components/badge'
import { Button } from '@renshi/design/components/button'
import { Empty, EmptyHeader, EmptyTitle } from '@renshi/design/components/empty'
import { InputGroup, InputGroupAddon, InputGroupInput } from '@renshi/design/components/input-group'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@renshi/design/components/table'
import { Toggle } from '@renshi/design/components/toggle'
import { ImportVariablesDialog } from '@/settings/ImportVariablesDialog'
import { VariableCell, type ChainLink } from '@/settings/VariableCell'
import { VariableDetailsDialog, type ScopeChoice } from '@/settings/VariableDetailsDialog'
import { VariableName } from '@/settings/VariableName'
import { VariableRowMenu } from '@/settings/VariableRowMenu'
import { applySettings, useSettings } from '@/hooks/use-settings'
import { errorMessage } from '@/lib/errors'
import { projectName } from '@/lib/sessions'
import { cn } from '@/lib/utils'

/** A cell to open, from a link (`var:<NAME>:<scope>`) or the HTTP sign-in "New variable". */
export interface VariableFocus {
  key: string
  scope: VariableScope
  nonce: number
}

/** Anchor of a variable's row, for links and settings search. */
export const variableRowId = (key: string) => `variable-${key}`

/**
 * A project's variables, one row each, one column per scope: All projects, All environments, then each
 * environment, so an environment's column reads as what its sessions get. Cells are edited in
 * place; the variables Renshi sets itself (RENSHI_*) close the list, read-only.
 */
export function VariablesGrid({ cwd, focus }: { cwd: string; focus?: VariableFocus }) {
  const settings = useSettings()
  const project = settings.projects[cwd]
  const environments = projectEnvironments(project)
  const defaultId = defaultEnvironment(project).id
  const rows = variableTable(settings, cwd)
  const [query, setQuery] = useState('')
  const [missingOnly, setMissingOnly] = useState(false)
  const [openCell, setOpenCell] = useState<{ key: string; scope: VariableScope } | null>(null)
  const [editing, setEditing] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const [importing, setImporting] = useState(false)
  const [error, setError] = useState('')

  // A link opens its cell (filters cleared so the row is there).
  const [seenFocus, setSeenFocus] = useState<number>()
  if (focus && focus.nonce !== seenFocus) {
    setSeenFocus(focus.nonce)
    setQuery('')
    setMissingOnly(false)
    // Opens once the row is there (a variable just declared arrives with the next settings).
    setOpenCell({ key: focus.key, scope: focus.scope })
  }
  const focusRowShown = !!focus && rows.some((r) => r.key === focus.key)
  useEffect(() => {
    if (focus && focusRowShown) document.getElementById(variableRowId(focus.key))?.scrollIntoView({ block: 'center', behavior: 'smooth' })
  }, [focus, focusRowShown])

  /** Each change is a `variable.*` action, run in main on its settings; a refusal shows above the grid. */
  const apply = (action: SettingsAction) => {
    setError('')
    applySettings(action).catch((err) => setError(errorMessage(err)))
  }
  const label = (scope: string) => scopeLabel(scope as VariableScope, project)
  // Where a new value can go: this project's scopes under its name, then every project.
  const choice = (scope: VariableScope, group?: string): ScopeChoice => ({ scope, label: scopeChoiceLabel(scope, project), group })
  const scopes: ScopeChoice[] = [
    choice('project', projectName(cwd)),
    ...environments.map((e) => choice(envScope(e.id), projectName(cwd))),
    choice('global')
  ]
  const columns: VariableScope[] = ['global', 'project', ...environments.map((e) => envScope(e.id))]

  const missingRows = rows.filter((r) => Object.values(r.cells).some((c) => c.state === 'missing'))
  const onlyMissing = missingOnly && missingRows.length > 0
  const words = query.trim().toLowerCase()
  const shown = (onlyMissing ? missingRows : rows).filter(
    (r) => !words || r.key.toLowerCase().includes(words) || r.description?.toLowerCase().includes(words)
  )
  const editingRow = rows.find((r) => r.key === editing)
  // What a session in each environment gets from Renshi itself.
  const appRows: { key: string; description: string; value: (environmentId: string) => { text?: string; mono?: boolean } }[] = [
    { ...APP_VARIABLES.rootPath, value: () => ({ text: cwd, mono: true }) },
    { ...APP_VARIABLES.workspacePath, value: () => ({ text: 'The session’s folder' }) },
    { ...APP_VARIABLES.environment, value: (id) => ({ text: environments.find((e) => e.id === id)?.name, mono: true }) },
    { ...APP_VARIABLES.appUrl, value: (id) => ({ text: environments.find((e) => e.id === id)?.url?.trim(), mono: true }) }
  ]

  const chainOf = (scope: VariableScope, key: string): ChainLink[] => {
    const own = (s: VariableScope) => scopeVars(settings, cwd, s).find((v) => v.key === key)?.value || undefined
    if (scope === 'global') return []
    if (scope === 'project') return [{ label: label('global'), value: own('global') }]
    return [
      { label: label('global'), value: own('global') },
      { label: label('project'), value: own('project') }
    ]
  }

  return (
    <div id="setting-project-env" className="flex scroll-mt-6 flex-col gap-3">
      <div className="flex items-center gap-2">
        <InputGroup className="w-56">
          <InputGroupAddon>
            <SearchIcon />
          </InputGroupAddon>
          <InputGroupInput aria-label="Filter variables" placeholder="Filter" value={query} onChange={(e) => setQuery(e.target.value)} />
        </InputGroup>
        <Toggle variant="outline" size="sm" pressed={onlyMissing} disabled={!missingRows.length} onPressedChange={setMissingOnly}>
          Missing only
          {missingRows.length > 0 && <Badge variant="warning">{missingRows.length}</Badge>}
        </Toggle>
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
        <Table className="table-fixed">
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead className="w-56 min-w-56">Variable</TableHead>
              <TableHead className="w-32">{label('global')}</TableHead>
              <TableHead className="w-32">{label('project')}</TableHead>
              {environments.map((e, i) => (
                <TableHead key={e.id} className={i === 0 ? 'w-36 border-l' : 'w-36'}>
                  <span className="flex min-w-0 items-center gap-1.5">
                    <span className="truncate">{e.name}</span>
                    {e.id === defaultId && environments.length > 1 && (
                      <Badge variant="secondary" className="font-normal">
                        Default
                      </Badge>
                    )}
                  </span>
                </TableHead>
              ))}
              <TableHead className="w-10" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {shown.map((row) => {
              const tags = [...(row.declaredBy === 'agent' ? ['Agent'] : []), ...(row.signIns.length ? ['HTTP sign-in'] : [])]
              const inGlobal = scopeVars(settings, cwd, 'global').some((v) => v.key === row.key)
              const inProject = columns.some((s) => s !== 'global' && scopeVars(settings, cwd, s).some((v) => v.key === row.key))
              return (
                <TableRow key={row.key} id={variableRowId(row.key)} className="scroll-mt-6 hover:bg-transparent">
                  <TableCell className="max-w-0 py-0">
                    <VariableName name={row.key} description={row.description} secret={row.secret} tags={tags} />
                  </TableCell>
                  {columns.map((scope, i) => {
                    const entry = scopeVars(settings, cwd, scope).find((v) => v.key === row.key)
                    const open = openCell?.key === row.key && openCell.scope === scope
                    return (
                      <TableCell key={scope} className={i === 2 ? 'max-w-0 border-l p-0' : 'max-w-0 p-0'}>
                        <VariableCell
                          name={row.key}
                          scopeLabel={label(scope)}
                          cell={row.cells[scope]}
                          secret={row.secret}
                          ownValue={entry?.value}
                          chain={chainOf(scope, row.key)}
                          sourceLabel={label}
                          open={open}
                          onOpenChange={(next) => setOpenCell(next ? { key: row.key, scope } : null)}
                          onSave={(value) => apply({ type: 'variable.set', project: cwd, scope, key: row.key, value })}
                          onRemove={entry ? () => apply({ type: 'variable.remove', project: cwd, scope, key: row.key }) : undefined}
                        />
                      </TableCell>
                    )
                  })}
                  <TableCell className="px-1 py-0">
                    <VariableRowMenu
                      name={row.key}
                      deleteLabel={inGlobal ? 'Remove from this project' : 'Delete'}
                      onEdit={() => setEditing(row.key)}
                      onDelete={
                        inProject
                          ? // Keep the value every project shares; only this project's go.
                            () => apply({ type: 'variable.delete', project: cwd, key: row.key, keepGlobal: inGlobal })
                          : undefined
                      }
                    />
                  </TableCell>
                </TableRow>
              )
            })}
            {!onlyMissing && !words && (
              <>
                <TableRow className="bg-muted/30 hover:bg-muted/30">
                  <TableCell colSpan={columns.length + 2} className="py-1.5">
                    <span className="text-xs text-muted-foreground">Set by Renshi in every session · read-only</span>
                  </TableCell>
                </TableRow>
                {appRows.map((app) => (
                  <TableRow key={app.key} className="hover:bg-transparent">
                    <TableCell className="max-w-0 py-0">
                      <VariableName name={app.key} description={app.description} muted />
                    </TableCell>
                    <TableCell />
                    <TableCell />
                    {environments.map((e, i) => {
                      const value = app.value(e.id)
                      return (
                        <TableCell key={e.id} className={i === 0 ? 'max-w-0 border-l' : 'max-w-0'}>
                          <span className={cn('block truncate text-xs text-muted-foreground', value.mono && 'font-mono')}>{value.text || '—'}</span>
                        </TableCell>
                      )
                    })}
                    <TableCell />
                  </TableRow>
                ))}
              </>
            )}
          </TableBody>
        </Table>
        {shown.length === 0 && (words || onlyMissing) && (
          <Empty className="py-8">
            <EmptyHeader>
              <EmptyTitle>No matching variables</EmptyTitle>
            </EmptyHeader>
          </Empty>
        )}
      </div>

      <VariableDetailsDialog
        open={adding}
        onOpenChange={setAdding}
        scopes={scopes}
        taken={rows.map((r) => r.key)}
        onSave={({ key, description, secret, scope = 'project', value }) =>
          apply({ type: 'variable.declare', project: cwd, scope, variable: { key, description, secret }, value })
        }
      />
      <VariableDetailsDialog
        open={!!editingRow}
        onOpenChange={(open) => !open && setEditing(null)}
        initial={editingRow && { key: editingRow.key, description: editingRow.description, secret: editingRow.secret }}
        taken={rows.map((r) => r.key)}
        onSave={({ key, description, secret }) => {
          if (editingRow) apply({ type: 'variable.edit', project: cwd, key: editingRow.key, rename: key, description, secret })
        }}
      />
      <ImportVariablesDialog
        open={importing}
        onOpenChange={setImporting}
        settings={settings}
        project={cwd}
        scopes={scopes}
        onImport={(scope, variables) => apply({ type: 'variable.import', project: cwd, scope, variables })}
      />
    </div>
  )
}
