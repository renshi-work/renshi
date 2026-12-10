import type { OpenInApp } from '../shared'
import { cachedIpc } from '@/hooks/cached-ipc'
import { openInClient } from './client'

/** Installed apps a session folder can be opened in, Finder first. Empty until detected (once, in main). */
export const useOpenInApps = cachedIpc<OpenInApp[]>(() => openInClient.apps(), [])
