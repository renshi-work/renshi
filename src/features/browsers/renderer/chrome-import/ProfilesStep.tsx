import { ChevronRightIcon } from 'lucide-react'
import { Alert, AlertDescription, AlertTitle } from '@renshi/design/components/alert'
import { Skeleton } from '@renshi/design/components/skeleton'
import { Spinner } from '@renshi/design/components/spinner'
import { chromiumBrowserName, type ChromeBrowsers, type ChromeProfile, type InstalledBrowser } from '../../shared'
import { cn } from '@/lib/utils'
import { BrowserMark, ProfileAvatar } from './marks'
import { counted, installedBrowsers, profileCounts, profileEmpty, profileUsed } from './words'

/**
 * The profiles step (2, 2a–2d): every profile of every browser found, Chrome's first, each under its browser's name when
 * there are several (2b); one with nothing in it greyed (2d). A click goes on to what comes over.
 */
export function ProfilesStep({ found, onPick }: { found: ChromeBrowsers | null; onPick: (profile: ChromeProfile) => void }) {
  if (!found) {
    return (
      <div className="flex flex-col gap-3" aria-busy>
        <p className="flex items-center gap-2 text-2sm text-muted-foreground">
          <Spinner />
          Reading Chrome’s profiles…
        </p>
        <div className="flex flex-col divide-y overflow-hidden rounded-lg border bg-card">
          {[28, 40, 24].map((w) => (
            <div key={w} className="flex h-14 items-center gap-3 px-3.5">
              <Skeleton className="size-8 rounded-full" />
              <div className="flex flex-1 flex-col gap-1.5">
                <Skeleton className="h-3 w-32" />
                <Skeleton className={cn('h-2.5', w === 28 ? 'w-52' : w === 40 ? 'w-64' : 'w-44')} />
              </div>
            </div>
          ))}
        </div>
      </div>
    )
  }
  if ('error' in found) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Chrome’s profiles couldn’t be read</AlertTitle>
        <AlertDescription>{found.error}</AlertDescription>
      </Alert>
    )
  }
  const browsers = installedBrowsers(found) ?? []
  if (!browsers.length) return <p className="text-sm text-muted-foreground">No Chrome profile is on this computer any more.</p>
  const grouped = browsers.length > 1
  return (
    <div className="flex flex-col gap-3">
      {browsers.map((b) => (
        <ProfileGroup key={b.browser} browser={b} grouped={grouped} onPick={onPick} />
      ))}
    </div>
  )
}

/** "Chrome, Brave and Edge are on this computer…" (2b), else what the step is for (2). */
export function profilesIntro(found: ChromeBrowsers | null): string {
  const browsers = installedBrowsers(found) ?? []
  if (browsers.length > 1) {
    const names = new Intl.ListFormat('en', { type: 'conjunction' }).format(browsers.map((b) => chromiumBrowserName(b.browser)))
    return `${names} are on this computer. Pick a profile; you choose what comes over, next.`
  }
  return 'Pick the profile to bring into Renshi. Its sign-ins, bookmarks, history and extensions; you choose what, next.'
}

function ProfileGroup({ browser, grouped, onPick }: { browser: InstalledBrowser; grouped: boolean; onPick: (profile: ChromeProfile) => void }) {
  const name = chromiumBrowserName(browser.browser)
  return (
    <div role="group" aria-label={name} className="flex flex-col divide-y overflow-hidden rounded-lg border bg-card">
      {grouped && (
        <div className="flex h-8 items-center gap-2 bg-muted/50 px-3.5 text-xs font-medium text-muted-foreground">
          <BrowserMark browser={browser.browser} className="size-3.5" />
          {browser.profiles.length > 1 ? `${name} · ${counted(browser.profiles.length, 'profile')}` : name}
        </div>
      )}
      {browser.profiles.map((profile) => {
        const empty = profileEmpty(profile)
        return (
          <button
            key={profile.dir}
            type="button"
            disabled={empty}
            className="flex h-14 items-center gap-3 pr-3 pl-3.5 text-left outline-none hover:bg-muted/50 focus-visible:bg-muted/50 disabled:pointer-events-none disabled:opacity-50"
            onClick={() => onPick(profile)}
          >
            <ProfileAvatar profile={profile} />
            <span className="flex min-w-0 flex-1 flex-col gap-px">
              <span className="flex min-w-0 items-baseline gap-2">
                <span className="truncate text-sm font-medium">{profile.name}</span>
                <span className="truncate text-xs text-muted-foreground">{profile.email ?? 'Not signed in to Google'}</span>
              </span>
              <span className="truncate text-xs text-muted-foreground">{profileCounts(profile)}</span>
            </span>
            <span className="shrink-0 text-xs whitespace-nowrap text-muted-foreground">{profileUsed(profile.lastUsedAt)}</span>
            <ChevronRightIcon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
          </button>
        )
      })}
    </div>
  )
}
