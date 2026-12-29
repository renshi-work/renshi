import { useEffect, useState } from 'react'
import { PRIVATE_BOOKMARKS } from '../shared'
import { ChevronRightIcon, PlusIcon } from 'lucide-react'
import { BrowserKindMark } from './BrowserKindMark'
import { identityLastUsed, identityProjects } from './identities'
import { Button } from '@renshi/design/components/button'
import { Kbd } from '@renshi/design/components/kbd'
import { Switch } from '@renshi/design/components/switch'
import { BookmarksEditor } from './BookmarksEditor'
import { ImportFromChromeButton } from './chrome-import/ImportFromChromeButton'
import { IdentitySettings } from './IdentitySettings'
import { OpenLinksIn } from './OpenLinksIn'
import type { SettingsPageProps } from '@/settings/page-entry'
import { SettingRow } from '@/settings/SettingRow'
import { SettingsPage } from '@/settings/SettingsPage'
import { useProjects } from '@/hooks/use-projects'
import { applySettings, useSettings } from '@/hooks/use-settings'
import { errorMessage } from '@/lib/errors'

/** The list's columns: name, projects, last used, chevron. */
const ROW = 'grid h-12 grid-cols-[12rem_minmax(0,1fr)_8rem_1rem] items-center gap-4 px-4 text-sm'

/**
 * Settings → Browser: the browser identities kept on this computer (named sets of sign-ins, given to projects on each
 * identity's page). "New identity" names one in place; "Import from Chrome…" beside it brings a browser profile into
 * one and opens its page once started; a row opens its page (`IdentitySettings`), as does an `identity:<id>` target (a
 * browser group's "Identity settings…", a project's Browser tab).
 */
export function BrowserSettings({ target, mainBrowser, leaveForSession }: Pick<SettingsPageProps, 'target' | 'mainBrowser' | 'leaveForSession'>) {
  const settings = useSettings()
  const projects = useProjects()
  const names = new Map(projects.map((p) => [p.path, p.name]))
  const [open, setOpen] = useState<string | null>(null)
  const [naming, setNaming] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    // A link opens its identity (adjusting state to the new target).
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (target?.id.startsWith('identity:')) setOpen(target.id.slice('identity:'.length))
  }, [target])

  const current = open ? settings.browserIdentities.find((i) => i.id === open) : undefined
  if (current) {
    return <IdentitySettings key={current.id} identity={current} projects={identityProjects(settings, current.id, names)} onBack={() => setOpen(null)} leaveForSession={leaveForSession} />
  }

  const create = async (name: string) => {
    setNaming(false)
    if (!name) return
    setError('')
    try {
      await applySettings({ type: 'identity.create', name })
    } catch (err) {
      setError(errorMessage(err))
    }
  }

  return (
    <SettingsPage
      title="Browser"
      actions={
        <div className="flex items-center gap-2">
          <ImportFromChromeButton onStarted={setOpen} />
          <Button variant="outline" size="sm" onClick={() => setNaming(true)}>
            <PlusIcon data-icon="inline-start" />
            New identity
          </Button>
        </div>
      }
    >
      <SettingRow id="browser-identities" stacked label="Identities">
        {settings.browserIdentities.length === 0 && !naming ? (
          <p className="text-sm text-muted-foreground">No identities</p>
        ) : (
          <div className="flex flex-col divide-y overflow-hidden rounded-lg border bg-card">
            {settings.browserIdentities.map((identity) => {
              const users = identityProjects(settings, identity.id, names)
              return (
                <button
                  key={identity.id}
                  type="button"
                  className={`${ROW} text-left outline-none hover:bg-muted/50 focus-visible:bg-muted/50`}
                  onClick={() => setOpen(identity.id)}
                >
                  <span className="flex min-w-0 items-center gap-2.5 font-medium">
                    <BrowserKindMark kind="identity" />
                    <span className="truncate">{identity.name}</span>
                  </span>
                  <span className="truncate text-muted-foreground">{users.length ? users.join(', ') : 'No project'}</span>
                  <span className="truncate text-muted-foreground">{identityLastUsed(identity)}</span>
                  <ChevronRightIcon aria-hidden className="size-4 text-muted-foreground" />
                </button>
              )
            })}
            {naming && <NewIdentityRow onCommit={(name) => void create(name)} />}
          </div>
        )}
        {error && <p className="text-sm text-destructive">{error}</p>}
      </SettingRow>
      <OpenLinksIn mainBrowser={mainBrowser} />
      <SettingRow id="bookmarks-bar" label="Bookmarks bar">
        <Switch
          aria-label="Bookmarks bar"
          checked={settings.bookmarksBar}
          onCheckedChange={(value) => void applySettings({ type: 'preference', key: 'bookmarksBar', value }).catch(() => {})}
        />
      </SettingRow>
      <SettingRow id="private-bookmarks" stacked label="Private browsers' bookmarks">
        <BookmarksEditor owner={PRIVATE_BOOKMARKS} />
      </SettingRow>
    </SettingsPage>
  )
}

/** The identity being named, last in the list: Enter or leaving the field with a name creates it, Esc gives up. */
function NewIdentityRow({ onCommit }: { onCommit: (name: string) => void }) {
  const [draft, setDraft] = useState('')
  return (
    <div className={`${ROW} bg-muted/30`}>
      <span className="flex min-w-0 items-center gap-2.5">
        <BrowserKindMark kind="identity" className="text-muted-foreground" />
        <span className="flex h-8 min-w-0 flex-1 items-center gap-1.5 rounded-md bg-background pr-1.5 pl-2 ring-2 ring-ring/50">
          <input
            autoFocus
            aria-label="Identity name"
            placeholder="Name"
            spellCheck={false}
            maxLength={40}
            className="min-w-0 flex-1 bg-transparent font-medium outline-none"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={() => onCommit(draft.trim())}
            onKeyDown={(e) => {
              if (e.key === 'Enter') e.currentTarget.blur()
              else if (e.key === 'Escape') onCommit('')
            }}
          />
          <Kbd>↵</Kbd>
        </span>
      </span>
      <span className="truncate text-muted-foreground">No project yet</span>
    </div>
  )
}
