import { useState } from 'react'
import { CircleAlertIcon, InfoIcon, RotateCwIcon, TriangleAlertIcon } from 'lucide-react'
import { Button } from '@renshi/design/components/button'
import type { BrowserIdentity } from '../../shared'
import { report } from '@/lib/report'
import { cn } from '@/lib/utils'
import { SettingRow } from '@/settings/SettingRow'
import { chromeImportClient } from '../client'
import { ChromeImportDialog } from './ChromeImportDialog'
import { chromeRowWords, type ChromeRowNote } from './chrome-row'
import { BrowserMark, ProfileAvatar } from './marks'
import { useChromeBrowsers, useChromeImport } from './store'
import { importLabel, listedProfile, offersImport, profileListed } from './words'

const NOTE_ICONS = { muted: InfoIcon, warning: TriangleAlertIcon, destructive: CircleAlertIcon }
const NOTE_TONES = { muted: 'text-muted-foreground', warning: 'text-warning-text', destructive: 'text-destructive' }

/**
 * The identity page's Chrome row, after Projects (1b, 4, 4a–4e, 5, 6a, 6c, 6d): before any import what it does and the
 * button; while one runs, its progress with Cancel; after, where things came from and what couldn't come over, with
 * Try again (a denied Keychain, a failed part) and Bring over again. None when no browser is installed and nothing
 * was imported (1f). The words: `chrome-row.ts`.
 */
export function ChromeRow({ identity }: { identity: BrowserIdentity }) {
  const found = useChromeBrowsers()
  const progress = useChromeImport(identity.id)
  const record = identity.fromChrome
  const [dialog, setDialog] = useState<'import' | 'again' | null>(null)
  const from = progress ?? record
  const words = chromeRowWords({
    identity: identity.name,
    record,
    progress,
    listed: from ? profileListed(found, from.browser, from.profile.dir) : null,
    canImport: !!found && offersImport(found)
  })
  if (!words) return null

  const label = importLabel(found)
  const buttons = words.actions.map((action) => {
    switch (action) {
      case 'import':
        return (
          <Button key={action} variant="outline" size="sm" onClick={() => setDialog('import')}>
            <BrowserMark browser="chrome" className="size-3.5" />
            {label}
          </Button>
        )
      case 'cancel':
        return (
          <Button key={action} variant="outline" size="sm" onClick={() => report(chromeImportClient.cancel(identity.id), 'Could not stop the import')}>
            Cancel
          </Button>
        )
      case 'retry':
        return (
          <Button
            key={action}
            variant="outline"
            size="sm"
            onClick={() => words.kind === 'from' && words.retry && report(chromeImportClient.retry(identity.id, words.retry), 'Could not try again')}
          >
            <RotateCwIcon data-icon="inline-start" />
            Try again
          </Button>
        )
      case 'again':
        return (
          <Button key={action} variant="outline" size="sm" onClick={() => setDialog('again')}>
            <RotateCwIcon data-icon="inline-start" />
            Bring over again
          </Button>
        )
    }
  })

  const description =
    words.kind === 'none' ? (
      words.text
    ) : (
      <span className="flex flex-col gap-1.5">
        <span>
          {words.lead}{' '}
          <span className="inline-flex items-center gap-1 align-middle font-medium text-foreground">
            {words.browser !== 'chrome' && !listedProfile(found, words.browser, words.profile.dir) ? (
              <BrowserMark browser={words.browser} className="size-4" />
            ) : (
              <ProfileAvatar profile={listedProfile(found, words.browser, words.profile.dir) ?? words.profile} className="size-4.5" />
            )}
            {words.profile.name}
          </span>{' '}
          {words.rest}
        </span>
        {words.progress !== undefined && (
          <span role="progressbar" aria-label="Import" aria-valuemin={0} aria-valuemax={100} aria-valuenow={words.progress} className="block h-1.5 w-80 max-w-full overflow-hidden rounded-full bg-muted">
            <span className="block h-full rounded-full bg-primary transition-[width]" style={{ width: `${words.progress}%` }} />
          </span>
        )}
        {words.notes.map((note) => (
          <Note key={note.text} note={note} />
        ))}
      </span>
    )

  return (
    <>
      <SettingRow id="identity-chrome" label="Chrome" description={description}>
        {buttons}
      </SettingRow>
      <ChromeImportDialog
        open={!!dialog}
        onOpenChange={(open) => !open && setDialog(null)}
        identity={identity}
        again={dialog === 'again' && record ? { browser: record.browser, dir: record.profile.dir } : undefined}
        onStarted={() => setDialog(null)}
      />
    </>
  )
}

function Note({ note }: { note: ChromeRowNote }) {
  const Icon = NOTE_ICONS[note.tone]
  return (
    <span className={cn('flex items-start gap-1.5', NOTE_TONES[note.tone])}>
      <Icon aria-hidden className="mt-0.5 size-3.5 shrink-0" />
      <span>{note.text}</span>
    </span>
  )
}
