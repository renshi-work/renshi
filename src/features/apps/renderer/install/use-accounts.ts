import { useEffect, useState } from 'react'
import type { AppAccountInfo } from '@renshi/app-sdk'
import { accountInfos, appHolder, type AppManifest, type AppSource } from '../../shared'
import { useSettings } from '@/hooks/use-settings'
import { appsClient } from '../client'
import { useApp } from '../use-apps'

/**
 * SDK 1.6: a source's accounts as its pages see them (`useAccounts`, pushed in `FrameState`): never a secret. An
 * installation's from its manifest as Renshi read it; a preview's (only its own keys, account `1`) from its files, read
 * again with each build (`built`). None for an app whose manifest has no `accounts`.
 */
export function useAccountInfos(source: AppSource, built?: string): AppAccountInfo[] {
  const settings = useSettings()
  const found = appHolder(settings, source)
  const installed = useApp(found?.installation?.app)?.manifest
  const preview = usePreviewManifest(found?.installation ? undefined : source, built)
  const manifest = found?.installation ? installed : preview
  if (!found || !manifest?.accounts) return NONE
  const { installation } = found
  return accountInfos({ ...found, createdAt: installation?.createdAt, accounts: installation?.accounts }, manifest)
}

const NONE: AppAccountInfo[] = []

/** A preview's manifest, read from its files (none for an installation). */
function usePreviewManifest(source: AppSource | undefined, built?: string): AppManifest | undefined {
  const key = source && JSON.stringify(source)
  const [read, setRead] = useState<{ for: string; manifest: AppManifest } | null>(null)
  useEffect(() => {
    if (!key) return
    let live = true
    appsClient.sourceManifest(JSON.parse(key) as AppSource).then(
      (manifest) => live && setRead({ for: key, manifest }),
      () => {}
    )
    return () => {
      live = false
    }
  }, [key, built])
  return read && read.for === key ? read.manifest : undefined
}
