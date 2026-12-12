import { Fragment, useState } from 'react'
import { ChevronRightIcon, SearchIcon } from 'lucide-react'
import { connectorSummary, connectorToolLabel, toolAccess, type ConnectorAccess, type ConnectorTool, type AppInstallation } from '../../shared'
import { Badge } from '@renshi/design/components/badge'
import { Button } from '@renshi/design/components/button'
import { Card } from '@renshi/design/components/card'
import { InputGroup, InputGroupAddon, InputGroupInput } from '@renshi/design/components/input-group'
import { ItemSeparator } from '@renshi/design/components/item'
import { Spinner } from '@renshi/design/components/spinner'
import { ConnectorAccessSelect } from './ConnectorAccessSelect'
import { saveSettings } from '@/hooks/use-settings'
import { cn } from '@/lib/utils'

const LABEL = 'text-xs font-medium text-muted-foreground'
/** From this many tools the card has a search field. */
const SEARCH_FROM = 12

/** Whose connector: an installation, or an app being built (its preview's own, `AppHolder`). */
type ConnectorHolder = Pick<AppInstallation, 'id' | 'connector'>

/** The one value every tool of a group has, else none ("Set all"). */
function groupAccess(installation: ConnectorHolder, tools: ConnectorTool[]): ConnectorAccess | undefined {
  const values = new Set(tools.map((t) => toolAccess(installation.connector, t)))
  return values.size === 1 ? [...values][0] : undefined
}

/**
 * "This app's connector": a first line saying what the tools' settings add up to ("Reads freely · asks before 7
 * changes · 2 off", or what is wrong), then two groups, Read-only (folded) and Write and delete (open), one
 * Allow / Ask / Off per tool and one per group; a click on a tool's name unfolds the vendor's description and
 * its raw name. A tool the vendor added since is first in its group, marked New until the tab was opened.
 * From 12 tools a search field filters them into one flat list.
 */
export function AppConnectorTools({
  installation,
  service,
  keyRefused,
  refreshing,
  seenAt,
  heading = true,
  onRetry
}: {
  installation: ConnectorHolder
  /** "Linear", for "Could not reach Linear". */
  service: string
  keyRefused: boolean
  refreshing: boolean
  /** When the tab was last opened before now: tools added after are New. */
  seenAt: number
  /** "This app's connector" above the card (an app being built shows the card alone). */
  heading?: boolean
  onRetry: () => void
}) {
  const state = installation.connector
  const tools = state?.tools ?? []
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState<Record<string, boolean>>({ write: true })
  const [unfolded, setUnfolded] = useState<string | null>(null)
  const isNew = (t: ConnectorTool) => !!t.addedAt && t.addedAt > seenAt
  const set = (names: string[], access: ConnectorAccess) =>
    saveSettings({ type: 'app.connector.access', installation: installation.id, access: Object.fromEntries(names.map((n) => [n, access])) })

  const ordered = (list: ConnectorTool[]) => [...list.filter(isNew), ...list.filter((t) => !isNew(t))]
  const groups = [
    { id: 'read', title: 'Read-only', tools: ordered(tools.filter((t) => t.readOnly)) },
    { id: 'write', title: 'Write and delete', tools: ordered(tools.filter((t) => !t.readOnly)) }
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
  ) : state?.error === 'missing' ? (
    <span className="flex items-center gap-2">
      <span className="text-sm text-muted-foreground">No MCP server at this address</span>
      <Button variant="outline" size="xs" onClick={onRetry}>
        Try again
      </Button>
    </span>
  ) : state?.error ? (
    <span className="flex items-center gap-2">
      {statusLine('warning', tools.length ? `Could not reach ${service}` : 'Could not list its tools')}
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
          <ConnectorAccessSelect value={access} label={label} onChange={(v) => set([tool.name], v)} />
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
    <section className="flex flex-col gap-2">
      {heading && <h2 className={LABEL}>This app's connector</h2>}
      <Card className="gap-0 py-0">
        <div className="flex min-h-12 items-center gap-3 px-4 py-2">
          <div className="min-w-0 flex-1">{status}</div>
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
                    value={groupAccess(installation, group.tools)}
                    label={`Every ${group.title.toLowerCase()} tool`}
                    onChange={(v) => set(group.tools.map((t) => t.name), v)}
                  />
                </div>
                {expanded && <div className="flex flex-col pb-1 pl-5">{group.tools.map(row)}</div>}
              </Fragment>
            )
          })
        )}
      </Card>
    </section>
  )
}

/** The card's first line, after a status dot. */
const statusLine = (dot: 'success' | 'warning', line: string) => (
  <span className="flex items-center gap-1.5 text-sm font-medium">
    <span aria-hidden className={cn('size-2 shrink-0 rounded-full', dot === 'success' ? 'bg-success' : 'bg-warning')} />
    <span className="truncate">{line}</span>
  </span>
)
