import { useEffect, useMemo, useState } from 'react'
import { ArrowLeftIcon } from 'lucide-react'
import type { BrowserIdentity } from '../shared'
import { LANGUAGES, languageLabel, timeZoneLabel, timeZones } from '../shared'
import { BrowserKindMark } from './BrowserKindMark'
import { ClearIdentityDialog } from './ClearIdentityDialog'
import { DeleteIdentityDialog } from './DeleteIdentityDialog'
import { IdentityProjects } from './IdentityProjects'
import { identityLastUsed } from './identities'
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle
} from '@renshi/design/components/alert-dialog'
import { Button } from '@renshi/design/components/button'
import { Input } from '@renshi/design/components/input'
import { ToggleGroup, ToggleGroupItem } from '@renshi/design/components/toggle-group'
import { SearchSelect } from '@/settings/SearchSelect'
import { BookmarksEditor } from './BookmarksEditor'
import { IdentityExtensions } from './extensions/settings/IdentityExtensions'
import { ChromeRow } from './chrome-import/ChromeRow'
import { DraftTextarea } from '@/settings/DraftTextarea'
import { SettingRow } from '@/settings/SettingRow'
import { SettingsPage } from '@/settings/SettingsPage'
import { applySettings } from '@/hooks/use-settings'
import { useProjects } from '@/hooks/use-projects'
import { errorMessage } from '@/lib/errors'
import { browsersClient } from './client'
import { report } from '@/lib/report'

/** A settings change, as `applySettings` takes it. */
type SettingsAction = Parameters<typeof applySettings>[0]

/** The computer's own language and time zone, for "This computer's (…)". */
const COMPUTER_LANGUAGE = languageLabel(navigator.language)
const COMPUTER_TIME_ZONE = Intl.DateTimeFormat().resolvedOptions().timeZone

/**
 * Settings → Browser → an identity, its one editor: its name (click to rename), what it is (the agent reads it in every
 * project that has it), the projects it is given to, where its things came from (Import from Chrome), then what its pages get in every project and session (language,
 * time zone, light or dark; the computer's by default), its bookmarks, its extensions, history, sign-ins and Delete. `projects`: the
 * names of the projects that have it, for Delete.
 */
export function IdentitySettings({
  identity,
  projects,
  onBack,
  leaveForSession
}: {
  identity: BrowserIdentity
  projects: string[]
  onBack: () => void
  /** Settings leave for the session they came from (its id; null: none): the Chrome Web Store opens there. */
  leaveForSession?: () => string | null
}) {
  const [renaming, setRenaming] = useState(false)
  const [clearing, setClearing] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [clearingHistory, setClearingHistory] = useState(false)
  const [pages, setPages] = useState<number | null>(null)
  const [error, setError] = useState('')
  const hasProjects = useProjects().length > 0
  useEffect(() => {
    let cancelled = false
    const read = () => void browsersClient.historyCount(identity.id).then((n) => !cancelled && setPages(n), () => {})
    read()
    const off = browsersClient.on('history', read)
    return () => {
      cancelled = true
      off()
    }
  }, [identity.id])
  const apply = (action: SettingsAction) => {
    setError('')
    return applySettings(action).catch((err) => {
      setError(errorMessage(err))
      throw err
    })
  }
  const configure = (settings: Extract<SettingsAction, { type: 'identity.configure' }>['settings']) =>
    void apply({ type: 'identity.configure', id: identity.id, settings }).catch(() => {})
  const languages = useMemo(() => LANGUAGES.map((tag) => ({ value: tag, label: languageLabel(tag) })).sort((a, b) => a.label.localeCompare(b.label)), [])
  const zones = useMemo(() => timeZones().map((zone) => ({ value: zone, label: timeZoneLabel(zone) })), [])

  return (
    <>
      <SettingsPage
        title={
          <span className="flex items-center gap-2">
            <Button variant="ghost" size="icon-sm" aria-label="Back to Browser" onClick={onBack}>
              <ArrowLeftIcon />
            </Button>
            <BrowserKindMark kind="identity" className="size-4" />
            {renaming ? (
              <RenameInput
                name={identity.name}
                onCommit={(name) => {
                  setRenaming(false)
                  if (name && name !== identity.name) void apply({ type: 'identity.rename', id: identity.id, name }).catch(() => {})
                }}
              />
            ) : (
              <button type="button" aria-label={`Rename ${identity.name}`} className="min-w-0 truncate rounded-md text-left outline-none focus-visible:ring-3 focus-visible:ring-ring/50" onClick={() => setRenaming(true)}>
                {identity.name}
              </button>
            )}
          </span>
        }
        description={identityLastUsed(identity)}
      >
        <SettingRow id="identity-description" stacked label="Description">
          <DraftTextarea
            key={identity.description ?? ''}
            rows={3}
            aria-label="Description"
            value={identity.description ?? ''}
            placeholder="What it is"
            onCommit={(description) => void apply({ type: 'identity.describe', id: identity.id, description }).catch(() => {})}
          />
        </SettingRow>
        {hasProjects && (
          <SettingRow id="identity-projects" stacked label="Projects">
            <IdentityProjects
              identity={identity}
              onChange={(project, given) => void apply({ type: given ? 'identity.use' : 'identity.remove', project, id: identity.id }).catch(() => {})}
            />
          </SettingRow>
        )}
        <ChromeRow identity={identity} />
        <SettingRow id="identity-language" label="Language">
          <SearchSelect
            label="Language"
            value={identity.language ?? ''}
            options={languages}
            computer={COMPUTER_LANGUAGE}
            placeholder="Search languages"
            onChange={(language) => configure({ language })}
          />
        </SettingRow>
        <SettingRow id="identity-time-zone" label="Time zone">
          <SearchSelect
            label="Time zone"
            value={identity.timeZone ?? ''}
            options={zones}
            computer={COMPUTER_TIME_ZONE.replace(/_/g, ' ')}
            placeholder="Search time zones"
            onChange={(timeZone) => configure({ timeZone })}
          />
        </SettingRow>
        <SettingRow id="identity-appearance" label="Appearance">
          <ToggleGroup
            type="single"
            variant="outline"
            size="sm"
            value={identity.colorScheme ?? 'computer'}
            onValueChange={(v) => v && configure({ colorScheme: v === 'computer' ? '' : (v as 'light' | 'dark') })}
          >
            <ToggleGroupItem value="computer">This computer's</ToggleGroupItem>
            <ToggleGroupItem value="light">Light</ToggleGroupItem>
            <ToggleGroupItem value="dark">Dark</ToggleGroupItem>
          </ToggleGroup>
        </SettingRow>
        <SettingRow id="identity-bookmarks" stacked label="Bookmarks">
          <BookmarksEditor owner={identity.id} />
        </SettingRow>
        <IdentityExtensions identity={identity} projects={projects} leaveForSession={leaveForSession} />
        <SettingRow id="identity-history" label="History" description={pages === null ? undefined : pages === 1 ? '1 page' : `${pages} pages`}>
          <Button variant="outline" size="sm" disabled={!pages} onClick={() => setClearingHistory(true)}>
            Clear history
          </Button>
        </SettingRow>
        <SettingRow id="identity-sign-ins" label="Sign-ins">
          <Button variant="outline" size="sm" onClick={() => setClearing(true)}>
            Clear sign-ins
          </Button>
        </SettingRow>
        <div className="flex flex-col items-start gap-2 pt-4">
          {error && <p className="text-sm text-destructive">{error}</p>}
          <Button variant="ghost-destructive" size="sm" className="-ml-2.5" onClick={() => setDeleting(true)}>
            Delete identity
          </Button>
        </div>
      </SettingsPage>
      <ClearIdentityDialog identity={clearing ? identity : null} onClose={() => setClearing(false)} />
      <AlertDialog open={clearingHistory} onOpenChange={setClearingHistory}>
        <AlertDialogContent size="sm">
          <AlertDialogHeader>
            <AlertDialogTitle>Clear {identity.name}&apos;s history in every project?</AlertDialogTitle>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <Button
              variant="destructive"
              onClick={() => {
                setClearingHistory(false)
                report(browsersClient.clearHistory(identity.id), 'Could not clear the history')
              }}
            >
              Clear
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <DeleteIdentityDialog
        identity={deleting ? { id: identity.id, name: identity.name, projects } : null}
        onDelete={(id) => {
          setDeleting(false)
          void apply({ type: 'identity.delete', id })
            .then(onBack)
            .catch(() => {})
        }}
        onClose={() => setDeleting(false)}
      />
    </>
  )
}

/** The name, edited in place: Enter or leaving the field saves, Esc gives up (`onCommit` with nothing). */
function RenameInput({ name, onCommit }: { name: string; onCommit: (name?: string) => void }) {
  const [draft, setDraft] = useState(name)
  return (
    <Input
      autoFocus
      aria-label="Identity name"
      variant="title"
      textSize="2xl"
      className="h-9 max-w-80"
      spellCheck={false}
      maxLength={40}
      value={draft}
      onFocus={(e) => e.target.select()}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => onCommit(draft.trim())}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur()
        else if (e.key === 'Escape') onCommit()
      }}
    />
  )
}
