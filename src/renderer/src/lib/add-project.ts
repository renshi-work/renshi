import { FolderOpenIcon, GlobeIcon, type LucideIcon } from 'lucide-react'

export type AddProjectKind = 'folder' | 'clone'

/** The ways to add a project, as every menu lists them. */
export const ADD_PROJECT: { kind: AddProjectKind; label: string; icon: LucideIcon; shortcut?: string }[] = [
  { kind: 'folder', label: 'Open project…', icon: FolderOpenIcon, shortcut: 'mod+o' },
  { kind: 'clone', label: 'Clone from GitHub…', icon: GlobeIcon, shortcut: 'mod+shift+o' }
]
