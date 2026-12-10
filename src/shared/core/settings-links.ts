import type { VariableScope } from './projects'

/**
 * Links from the agent's answers to a settings screen (`renshi://settings/…`, internal: never an OS
 * protocol). The `project` tools hand them out; the chat renders them as chips that open
 * Settings on that row, for the session's own project.
 *
 *   renshi://settings/project/variables?var=API_KEY&scope=env:<id>   a variable's cell
 *   renshi://settings/project/environments?env=<id>                  an environment's card
 *   renshi://settings/project?row=project-setup                      a row of the project page
 *   renshi://settings/app/browser?row=…                              a page of the app's settings
 *   renshi://settings/app/skills?skill=<id>                          one skill in Settings → Skills
 */
export type SettingsLink =
  | { kind: 'variable'; key: string; scope: VariableScope }
  | { kind: 'environment'; id: string }
  | { kind: 'project'; row?: string }
  | { kind: 'page'; page: string; row?: string }
  | { kind: 'skill'; id: string }

export const SETTINGS_LINK_PREFIX = 'renshi://settings/'
/** Legacy vQA name, kept for data saved before the rename (old transcripts and notes): read as `SETTINGS_LINK_PREFIX`. */
const LEGACY_SETTINGS_LINK_PREFIX = 'vqa://settings/'

/** Whether `href` is a settings link, by its new prefix or its legacy one. */
export const isSettingsLink = (href: string | undefined): href is string =>
  !!href && (href.startsWith(SETTINGS_LINK_PREFIX) || href.startsWith(LEGACY_SETTINGS_LINK_PREFIX))

export function settingsLink(link: SettingsLink): string {
  const query = (params: Record<string, string | undefined>) => {
    const search = new URLSearchParams(Object.entries(params).filter((e): e is [string, string] => !!e[1])).toString()
    return search ? `?${search}` : ''
  }
  switch (link.kind) {
    case 'variable':
      return `${SETTINGS_LINK_PREFIX}project/variables${query({ var: link.key, scope: link.scope })}`
    case 'environment':
      return `${SETTINGS_LINK_PREFIX}project/environments${query({ env: link.id })}`
    case 'project':
      return `${SETTINGS_LINK_PREFIX}project${query({ row: link.row })}`
    case 'page':
      return `${SETTINGS_LINK_PREFIX}app/${link.page}${query({ row: link.row })}`
    case 'skill':
      return `${SETTINGS_LINK_PREFIX}app/skills${query({ skill: link.id })}`
  }
}

export function parseSettingsLink(href: string | undefined): SettingsLink | null {
  if (!isSettingsLink(href)) return null
  const prefix = href.startsWith(SETTINGS_LINK_PREFIX) ? SETTINGS_LINK_PREFIX : LEGACY_SETTINGS_LINK_PREFIX
  const [path, search = ''] = href.slice(prefix.length).split('?')
  const params = new URLSearchParams(search)
  const parts = path.split('/').filter(Boolean)
  if (parts[0] === 'project') {
    if (parts[1] === 'variables') {
      const key = params.get('var')
      const scope = params.get('scope') ?? 'project'
      if (!key || !(scope === 'global' || scope === 'project' || scope.startsWith('env:'))) return null
      return { kind: 'variable', key, scope: scope as VariableScope }
    }
    if (parts[1] === 'environments') {
      const id = params.get('env')
      return id ? { kind: 'environment', id } : { kind: 'project', row: 'project-environments' }
    }
    return { kind: 'project', row: params.get('row') ?? undefined }
  }
  if (parts[0] === 'app' && parts[1] === 'skills' && params.get('skill')) return { kind: 'skill', id: params.get('skill')! }
  if (parts[0] === 'app' && parts[1]) return { kind: 'page', page: parts[1], row: params.get('row') ?? undefined }
  return null
}
