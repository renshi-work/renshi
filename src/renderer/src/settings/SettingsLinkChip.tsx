import type { ComponentProps, ReactNode } from 'react'
import { CircleAlertIcon, CircleCheckIcon, SettingsIcon } from 'lucide-react'
import { projectEnvironments } from '../../../shared/core/environments'
import type { SettingsLink } from '../../../shared/core/settings-links'
import { allSkills } from '../../../features/skills/shared'
import { variableTable, type VariableScope } from '../../../shared/variables'
import type { Settings } from '../../../shared/app-settings'
import { Button } from '@renshi/design/components/button'
import { VariableValuePopover } from '@/settings/VariableValuePopover'
import { useSettings } from '@/hooks/use-settings'
import { useSettingsLinkTarget } from '@/settings/settings-link-context'
import { projectPage, settingsPage, type SettingsPageId } from '@/settings/page-ids'

/** Where a settings link leads, and what its chip shows: a variable's status, or a page's row and current name. */
export type SettingsLinkLook =
  | { kind: 'variable'; key: string; scope: VariableScope; set: boolean; description?: string; page: SettingsPageId; row: string }
  | { kind: 'page'; label?: string; page: SettingsPageId; row?: string }

/** What a settings link in `project` shows and opens, with these settings; null when it names no page Renshi has. */
export function settingsLinkLook(link: SettingsLink, settings: Settings, project: string): SettingsLinkLook | null {
  if (link.kind === 'variable') {
    const row = variableTable(settings, project).find((r) => r.key === link.key)
    const cell = row?.cells[link.scope]
    const set = cell?.state === 'set' || cell?.state === 'inherited'
    return { kind: 'variable', key: link.key, scope: link.scope, set, description: row?.description, page: projectPage(project), row: `var:${link.key}:${link.scope}` }
  }
  const own = settings.projects[project]
  if (link.kind === 'environment') {
    return { kind: 'page', label: projectEnvironments(own).find((e) => e.id === link.id)?.name, page: projectPage(project), row: 'project-environments' }
  }
  if (link.kind === 'project') return { kind: 'page', page: projectPage(project), row: link.row }
  if (link.kind === 'skill') return { kind: 'page', label: allSkills(settings).find((s) => s.id === link.id)?.name, page: 'skills', row: `skill:${link.id}` }
  const known = settingsPage(link.page)
  return known ? { kind: 'page', page: known, row: link.row } : null
}

/**
 * A `renshi://settings/…` link in an answer: a chip that opens that setting. A variable's chip reads
 * its status live ("API_KEY · value missing" → "API_KEY · set") and opens a popover to enter the
 * value without leaving the chat; an environment's or a skill's chip shows its current name.
 */
export function SettingsLinkChip({ link, children }: { link: SettingsLink; children: ReactNode }) {
  const target = useSettingsLinkTarget()
  const settings = useSettings()
  // Outside a session (no project to resolve against): plain text.
  if (!target) return <>{children}</>
  const { project, openSettings } = target
  const look = settingsLinkLook(link, settings, project)
  if (!look) return <>{children}</>
  if (look.kind === 'variable') {
    return (
      <VariableValuePopover
        project={project}
        variable={look.key}
        scope={look.scope}
        description={look.description}
        set={look.set}
        onOpenSettings={() => openSettings(look.page, look.row)}
      >
        <VariableChipButton name={look.key} set={look.set} />
      </VariableValuePopover>
    )
  }
  return (
    <Button variant="outline" size="xs" className="mx-0.5 align-baseline" onClick={() => openSettings(look.page, look.row)}>
      <SettingsIcon data-icon="inline-start" />
      {look.label ?? children}
    </Button>
  )
}

/** A variable's chip: its name and whether a value reaches it. */
export function VariableChipButton({ name, set, ...props }: { name: string; set: boolean } & ComponentProps<typeof Button>) {
  return (
    <Button variant="outline" size="xs" className="mx-0.5 align-baseline font-mono" aria-label={`${name}: ${set ? 'set' : 'value missing'}`} {...props}>
      {set ? <CircleCheckIcon data-icon="inline-start" className="text-success" /> : <CircleAlertIcon data-icon="inline-start" className="text-warning" />}
      {name}
      <span className="font-sans text-muted-foreground">· {set ? 'set' : 'value missing'}</span>
      {!set && <span className="font-sans">· Enter value</span>}
    </Button>
  )
}
