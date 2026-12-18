import { useState, type ComponentProps, type ReactNode } from 'react'
import { CircleAlertIcon, CircleCheckIcon, SettingsIcon } from 'lucide-react'
import { projectEnvironments } from '../../../shared/core/environments'
import type { SettingsLink } from '../../../shared/core/settings-links'
import { isNoProject } from '../../../shared/core/no-project'
import { allSkills } from '../../../features/skills/shared'
import { variableTable, type VariableScope } from '../../../shared/variables'
import type { Settings } from '../../../shared/app-settings'
import { Button } from '@renshi/design/components/button'
import { useAskVariables } from '@/settings/ask-variables-context'
import type { VariableLink } from '@/settings/asked-variables'
import { VariablesDialog } from '@/settings/VariablesDialog'
import { useSettings } from '@/hooks/use-settings'
import { useSettingsLinkTarget, type SettingsLinkTarget } from '@/settings/settings-link-context'
import { projectPage, settingsPage, type SettingsPageId } from '@/settings/page-ids'

/** Where a settings link leads, and what its chip shows: a variable's status, or a page's row and current name. */
export type SettingsLinkLook =
  | { kind: 'variable'; key: string; scope: VariableScope; set: boolean }
  | { kind: 'page'; label?: string; page: SettingsPageId; row?: string }

/** What a settings link of the session in `target` shows and opens, with these settings; null when it names no page Renshi has. */
export function settingsLinkLook(link: SettingsLink, settings: Settings, { project, appSkills }: Pick<SettingsLinkTarget, 'project' | 'appSkills'>): SettingsLinkLook | null {
  // No project has no project settings page, environments or project variables: such links stay text.
  if (isNoProject(project) && (link.kind === 'environment' || link.kind === 'project' || (link.kind === 'variable' && link.scope !== 'global'))) return null
  if (link.kind === 'variable') {
    const cell = variableTable(settings, project).find((r) => r.key === link.key)?.cells[link.scope]
    const set = cell?.state === 'set' || cell?.state === 'inherited'
    return { kind: 'variable', key: link.key, scope: link.scope, set }
  }
  const own = settings.projects[project]
  if (link.kind === 'environment') {
    return { kind: 'page', label: projectEnvironments(own).find((e) => e.id === link.id)?.name, page: projectPage(project), row: 'project-environments' }
  }
  if (link.kind === 'project') return { kind: 'page', page: projectPage(project), row: link.row }
  if (link.kind === 'skill') return { kind: 'page', label: allSkills({ ...settings, appSkills }).find((s) => s.id === link.id)?.name, page: 'skills', row: `skill:${link.id}` }
  const known = settingsPage(link.page)
  return known ? { kind: 'page', page: known, row: link.row } : null
}

/**
 * A `renshi://settings/…` link in an answer: a chip that opens that setting. A variable's chip reads
 * its status live ("API_KEY · value missing" → "API_KEY · set") and opens a dialog to enter the values
 * without leaving the chat (every variable of the answer it is in, else its own); an environment's or a skill's chip shows its current name.
 */
export function SettingsLinkChip({ link, children }: { link: SettingsLink; children: ReactNode }) {
  const target = useSettingsLinkTarget()
  const settings = useSettings()
  // Outside a session (no project to resolve against): plain text.
  if (!target) return <>{children}</>
  const { project, openSettings } = target
  const look = settingsLinkLook(link, settings, target)
  if (!look) return <>{children}</>
  if (look.kind === 'variable') return <VariableChip project={project} variable={{ kind: 'variable', key: look.key, scope: look.scope }} set={look.set} />
  return (
    <Button variant="outline" size="xs" className="mx-0.5 align-baseline" onClick={() => openSettings(look.page, look.row)}>
      <SettingsIcon data-icon="inline-start" />
      {look.label ?? children}
    </Button>
  )
}

function VariableChip({ project, variable, set }: { project: string; variable: VariableLink; set: boolean }) {
  const ask = useAskVariables()
  return ask ? (
    <VariableChipButton name={variable.key} set={set} onClick={() => ask(variable)} />
  ) : (
    <OneVariable project={project} variable={variable}>
      {(open) => <VariableChipButton name={variable.key} set={set} onClick={open} />}
    </OneVariable>
  )
}

/** A variable asked for outside a chat (an artifact, an app's page, the Context tab): its dialog alone, which only saves. */
function OneVariable({ project, variable, children }: { project: string; variable: VariableLink; children: (open: () => void) => ReactNode }) {
  const [asked, setAsked] = useState({ n: 0, open: false })
  return (
    <>
      {children(() => setAsked(({ n }) => ({ n: n + 1, open: true })))}
      {asked.n > 0 && (
        <VariablesDialog key={asked.n} open={asked.open} onClose={() => setAsked(({ n }) => ({ n, open: false }))} project={project} variables={[variable]} clicked={variable} />
      )}
    </>
  )
}

/** A variable's chip: its name and whether a value reaches it. */
export function VariableChipButton({ name, set, ...props }: { name: string; set: boolean } & ComponentProps<typeof Button>) {
  return (
    <Button variant="outline" size="xs" className="mx-0.5 align-baseline" aria-label={`${name}: ${set ? 'set' : 'value missing'}`} {...props}>
      {set ? <CircleCheckIcon data-icon="inline-start" className="text-success" /> : <CircleAlertIcon data-icon="inline-start" className="text-warning" />}
      <span className="font-mono">{name}</span>
      <span className="font-sans text-muted-foreground">· {set ? 'set' : 'value missing'}</span>
      {!set && <span className="font-sans">· Enter value</span>}
    </Button>
  )
}
