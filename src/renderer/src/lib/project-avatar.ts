import type { ProjectAvatarSettings } from '../../../shared/core/projects'
import { projectName } from './sessions'

/** How many project colours theme.css defines (`project-1` … `project-8`). */
export const PROJECT_COLORS = 8

/** The colours' names, 1–8 (the agent's `set_project_avatar` tool names them the same way). */
export const PROJECT_COLOR_NAMES = ['Violet', 'Cyan', 'Orange', 'Green', 'Blue', 'Pink', 'Amber', 'Teal']

export interface ProjectAvatarLook {
  /** One or two characters, upper case unless the project set its own. */
  letters: string
  /** 1–8: the `project-<n>` colour token. */
  color: number
}

/**
 * A project's avatar: the initials of the first two words of its name (web-shop → WS, mobile-api → MA, ourConductor → OC),
 * or the first two letters of a one-word name; one of the eight colours, from the path so it never changes on its own
 * (two projects of the same name still differ). The project's own settings win.
 */
export function projectAvatar(name: string, path: string, settings?: ProjectAvatarSettings): ProjectAvatarLook {
  const own = settings?.letters?.trim()
  const color = settings?.color
  return {
    letters: own ? [...own].slice(0, 2).join('') : initials(name) || initials(projectName(path)) || '?',
    color: color && Number.isInteger(color) && color >= 1 && color <= PROJECT_COLORS ? color : pathColor(path)
  }
}

export function initials(name: string): string {
  const words = name
    // camelCase and PascalCase start a word at each capital (ourConductor, HTTPServer → HTTP Server).
    .replace(/(\p{Ll})(\p{Lu})/gu, '$1 $2')
    .replace(/(\p{Lu})(\p{Lu}\p{Ll})/gu, '$1 $2')
    .split(/[\s\-_.]+/)
    .map((w) => [...w].filter((c) => /[\p{L}\p{N}]/u.test(c)))
    .filter((w) => w.length > 0)
  const letters = words.length > 1 ? [words[0][0], words[1][0]] : (words[0] ?? []).slice(0, 2)
  return letters.join('').toUpperCase()
}

/** 1–8, the same for a path on every launch (FNV-1a). */
export function pathColor(path: string): number {
  let hash = 0x811c9dc5
  for (let i = 0; i < path.length; i++) {
    hash ^= path.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193)
  }
  return ((hash >>> 0) % PROJECT_COLORS) + 1
}
