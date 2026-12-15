import { useMemo } from 'react'
import { useSettings } from '@/hooks/use-settings'
import type { AppLinks, AppLinkTarget } from '@/lib/app-links'
import { createStore, useStore } from '@/lib/store'
import { AppLogo } from '../AppLogo'
import { appsClient } from '../client'
import { useApps } from '../use-apps'
import { openAppPages } from './app-pages'
import { lastUsedByItem, linkInstallations, linkTargets, rememberUsed, type LastUsed, type LinkInstallation, type UsedLink } from './link-targets'

/** The items the agents' connector calls named, for the launch: a link to one opens in the installation that named it last. */
const usedLinks = createStore<UsedLink[]>([])
appsClient.on('connectorUsed', ({ installationId, links }) => usedLinks.set((used) => rememberUsed(used, installationId, links)))

/** `lastUsedByItem` as JSON (a primitive, for `useStore`), worked out once per change of what was used. */
function lastUsedSelector(installations: LinkInstallation[]) {
  let read: UsedLink[] | undefined
  let json = '{}'
  return (used: UsedLink[]): string => {
    if (used !== read) {
      read = used
      json = JSON.stringify(lastUsedByItem(installations, used))
    }
    return json
  }
}

/** Answers kept per link: a transcript asks for the same ones at each render, and a streamed address is a new one at each step. */
const MAX_LINKS = 1000

function appLinks(sessionId: string, installations: LinkInstallation[], lastUsed: LastUsed): AppLinks {
  const known = new Map<string, AppLinkTarget[]>()
  const find = (href: string) =>
    linkTargets(installations, lastUsed, href).map(
      ({ installation, path, label }): AppLinkTarget => ({
        id: installation.id,
        app: installation.app,
        installation: label,
        icon: <AppLogo icon={installation.icon} name={installation.app} size="xs" className="size-full" />,
        open: (name) => openAppPages(sessionId, [{ installationId: installation.id, path, url: href, name }], 'user')
      })
    )
  return {
    targets: (href) => {
      let targets = known.get(href)
      if (!targets) {
        targets = find(href)
        if (known.size >= MAX_LINKS) known.clear()
        known.set(href, targets)
      }
      return targets
    }
  }
}

/**
 * The installed apps as the links of a session's chats see them: which apps open a link, the first one on a plain
 * click. Every link of the transcript reads it, so it stays the same object until an answer may change: what it is made
 * of is compared by value (settings and the apps' list come as new objects whenever anything in them changed).
 */
export function useAppLinks(sessionId: string): AppLinks | null {
  const { apps: installed } = useSettings()
  const apps = useApps()
  const key = useMemo(() => JSON.stringify(linkInstallations(installed, apps)), [installed, apps])
  const installations = useMemo(() => JSON.parse(key) as LinkInstallation[], [key])
  const lastUsed = useStore(usedLinks, useMemo(() => lastUsedSelector(installations), [installations]))
  return useMemo(
    () => (installations.length ? appLinks(sessionId, installations, JSON.parse(lastUsed) as LastUsed) : null),
    [sessionId, installations, lastUsed]
  )
}
