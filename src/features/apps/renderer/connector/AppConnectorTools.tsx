import { Fragment, useState, type ReactNode } from 'react'
import { ChevronRightIcon, SearchIcon } from 'lucide-react'
import { connectorSummary, connectorToolLabel, toolAccess, toolGroup, type ConnectorAccess, type AppConnectorState, type ConnectorTool } from '../../shared'
import { Badge } from '@renshi/design/components/badge'
import { Button } from '@renshi/design/components/button'
import { Card } from '@renshi/design/components/card'
import { InputGroup, InputGroupAddon, InputGroupInput } from '@renshi/design/components/input-group'
import { ItemSeparator } from '@renshi/design/components/item'
import { Spinner } from '@renshi/design/components/spinner'
import { ConnectorAccessSelect } from './ConnectorAccessSelect'
import { saveSettings } from '@/hooks/use-settings'
import { cn } from '@/lib/utils'

/** From this many tools the card has a search field. */
const SEARCH_FROM = 12

/** The one value every tool of a group has, else none ("Set all"). */
function groupAccess(state: AppConnectorState | undefined, tools: ConnectorTool[]): ConnectorAccess | undefined {
  const values = new Set(tools.map((t) => toolAccess(state, t)))
  return values.size === 1 ? [...values][0] : undefined
}

/**
 * A server's card: a first line saying what its tools' settings add up to ("Reads freely · asks before 7 changes · 2
 * off", or what is wrong), then its groups, Read-only (folded), Write and delete and, for an app's own tools that run the
 * project's code, Run the project's code (open: there Ask means once after an agent changed files), one Allow / Ask / Off
 * per tool and one per group; a click on a tool's name unfolds its description and its raw name. Tools standing in for a
 * vendor's server that is given say so on the first line instead, their choices still there to set. A tool added since is first
 * in its group, marked New until the tab was opened. From 12 tools a search field filters them into one flat list.
 */
export function AppConnectorTools({
  holderId,
  server,
  state,
  service,
  keyRefused,
  refreshing,
  seenAt,
  local = false,
  aside,
  onRetry,
  children
}: {
  holderId: string
  /** Its name in the app's manifest. */
  server: string
  state: AppConnectorState | undefined
  /** "Linear", for "Could not reach Linear". */
  service: string
  keyRefused: boolean
  refreshing: boolean
  /** When the tab was last opened before now: tools added after are New. */
  seenAt: number
  /** A program on this computer: it starts, or says why it did not. */
  local?: boolean
  /** The vendor's server these tools stand in for, while it is given: "Odoo's MCP server" (`standingAside`). */
  aside?: string
  onRetry: () => void
  /** The card's last line (`AppConnectorAgents`). */
  children?: ReactNode
}) {
  // A tool only the app's pages call (SDK 1.6) is never the agent's: nothing to choose.
  const tools = (state?.tools ?? []).filter((t) => !t.pageOnly)
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState<Record<string, boolean>>({ write: true, command: true })
  const [unfolded, setUnfolded] = useState<string | null>(null)
  const isNew = (t: ConnectorTool) => !!t.addedAt && t.addedAt > seenAt
  const set = (names: string[], access: ConnectorAccess) =>
    saveSettings({ type: 'app.connector.access', installation: holderId, server, access: Object.fromEntries(names.map((n) => [n, access])) })

  const ordered = (list: ConnectorTool[]) => [...list.filter(isNew), ...list.filter((t) => !isNew(t))]
  const groups = [
    { id: 'read', title: 'Read-only', tools: ordered(tools.filter((t) => toolGroup(t) === 'read')) },
    { id: 'write', title: 'Write and delete', tools: ordered(tools.filter((t) => toolGroup(t) === 'write')) },
    { id: 'command', title: 'Run the project’s code', tools: ordered(tools.filter((t) => toolGroup(t) === 'command')) }
  ].filter((g) => g.tools.length)
  const words = query.trim().toLowerCase()
  const matches = words ? tools.filter((t) => `${connectorToolLabel(t)} ${t.name}`.toLowerCase().includes(words)) : []

  const status = keyRefused ? (
    statusLine('warning', `Off until ${service} accepts the key`)
  ) : refreshing ? (
    <span className="flex items-center gap-2 text-sm text-muted-foreground">
      <Spinner />
      Connecting…
    </span>
  ) : aside ? (
    <span className="text-sm text-muted-foreground">Not used while {aside} is connected</span>
  ) : state?.error === 'missing' ? (
    <span className="flex items-center gap-2">
      <span className="text-sm text-muted-foreground">No MCP server at this address</span>
      <Button variant="outline" size="xs" onClick={onRetry}>
        Try again
      </Button>
    </span>
  ) : state?.error ? (
    <span className="flex items-center gap-2">
      {statusLine('warning', local ? 'Could not start' : tools.length ? `Could not reach ${service}` : 'Could not list its tools')}
      <Button variant="outline" size="xs" onClick={onRetry}>
        Try again
      </Button>
    </span>
  ) : tools.length ? (
    statusLine('success', connectorSummary(state))
  ) : (
    <span className="text-sm text-muted-foreground">No tools</span>
  )

  const row = (tool: ConnectorTool) => {
    const access = toolAccess(state, tool)
    const shown = unfolded === tool.name
    const label = connectorToolLabel(tool)
    return (
      <div key={tool.name} className="flex flex-col gap-1 px-4 py-2">
        <div className="flex items-center gap-2">
          <button
            type="button"
            aria-expanded={shown}
            className={cn('min-w-0 truncate text-left text-sm hover:underline', access === 'off' && 'text-muted-foreground')}
            onClick={() => setUnfolded(shown ? null : tool.name)}
          >
            {label}
          </button>
          {isNew(tool) && <Badge variant="secondary">New</Badge>}
          <span className="flex-1" />
          <ConnectorAccessSelect value={access} label={label} alwaysAsks={tool.asks === 'always'} onChange={(v) => set([tool.name], v)} />
        </div>
        {shown && (
          <div className="flex flex-col gap-1 pb-1">
            {tool.description && <p className="text-sm whitespace-pre-line text-muted-foreground">{tool.description}</p>}
            <code className="font-mono text-xs text-muted-foreground">{tool.name}</code>
          </div>
        )}
      </div>
    )
  }

  return (
    <Card padding="none">
      <div className="flex min-h-12 items-center gap-3 px-4 py-2">
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          {status}
          {local && state?.error && !refreshing && <code className="font-mono text-xs wrap-anywhere text-muted-foreground">{state.error}</code>}
        </div>
        {tools.length >= SEARCH_FROM && (
          <InputGroup className="w-48">
            <InputGroupAddon>
              <SearchIcon />
            </InputGroupAddon>
            <InputGroupInput placeholder="Search tools" aria-label="Search tools" value={query} onChange={(e) => setQuery(e.target.value)} />
          </InputGroup>
        )}
      </div>
      {words ? (
        <>
          <ItemSeparator className="my-0" />
          <p className="px-4 pt-2 text-xs text-muted-foreground">
            {matches.length} of {tools.length}
          </p>
          {matches.map(row)}
        </>
      ) : (
        groups.map((group) => {
          const expanded = !!open[group.id]
          return (
            <Fragment key={group.id}>
              <ItemSeparator className="my-0" />
              <div className="flex items-center gap-2 px-4 py-2">
                <button
                  type="button"
                  aria-expanded={expanded}
                  className="flex min-w-0 flex-1 items-center gap-1.5 text-left text-sm font-medium"
                  onClick={() => setOpen((o) => ({ ...o, [group.id]: !expanded }))}
                >
                  <ChevronRightIcon className={cn('size-4 shrink-0 text-muted-foreground transition-transform', expanded && 'rotate-90')} />
                  {group.title}
                  <span className="font-normal text-muted-foreground">{group.tools.length}</span>
                </button>
                <ConnectorAccessSelect
                  value={groupAccess(state, group.tools)}
                  label={group.id === 'command' ? 'Every tool that runs the project’s code' : `Every ${group.title.toLowerCase()} tool`}
                  onChange={(v) => set(group.tools.map((t) => t.name), v)}
                />
              </div>
              {expanded && <div className="flex flex-col pb-1 pl-5">{group.tools.map(row)}</div>}
            </Fragment>
          )
        })
      )}
      {children}
    </Card>
  )
}

/** The card's first line, after a status dot. */
const statusLine = (dot: 'success' | 'warning', line: string) => (
  <span className="flex items-center gap-1.5 text-sm font-medium">
    <span aria-hidden className={cn('size-2 shrink-0 rounded-full', dot === 'success' ? 'bg-success' : 'bg-warning')} />
    <span className="truncate">{line}</span>
  </span>
)
