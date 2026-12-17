/** The longest an app's server name gets for the agents. */
export const APP_SERVER_NAME_MAX = 40

/**
 * The name the agents know one of an app's MCP servers by: the installation's short name (`installationSlug`), then the
 * server's (`release_desk_testrail`); the only one, `default`, has the short name alone (`release_desk`). The first part
 * is cut to `max`; `end` goes last (a number). Its skills name it as `{{mcp.<server>}}`: a server that a chat had to
 * call otherwise (another has the name, its tools' names are very long) is the one its briefing lists.
 */
export function appServerName(slug: string, server: string, max = APP_SERVER_NAME_MAX, end = ''): string {
  const own = server === 'default' ? '' : `_${server}`
  const base = slug.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+/, '') || 'app'
  return `${base.slice(0, max - own.length - end.length).replace(/_+$/, '')}${own}${end}`
}
