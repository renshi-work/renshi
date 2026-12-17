import type { PageContext } from './bridge'
import { LIMITS } from '../shared'

/**
 * What a page is told of where it is shown: the theme, Renshi's look in the standard's variables, its width and the
 * height it may reach. Never a path, the session's name or the user's.
 */

/** MCP Apps' style variables, each from one of Renshi's tokens (packages/design/src/styles/theme.css). */
const TOKENS = {
  '--color-background-primary': '--background',
  '--color-background-secondary': '--muted',
  '--color-background-tertiary': '--accent',
  '--color-background-inverse': '--primary',
  '--color-background-info': '--info',
  '--color-background-danger': '--destructive',
  '--color-background-success': '--success',
  '--color-background-warning': '--warning',
  '--color-background-disabled': '--muted',
  '--color-text-primary': '--foreground',
  '--color-text-secondary': '--muted-foreground',
  '--color-text-tertiary': '--muted-foreground',
  '--color-text-inverse': '--primary-foreground',
  '--color-text-info': '--info',
  '--color-text-danger': '--destructive',
  '--color-text-success': '--success-text',
  '--color-text-warning': '--warning-text',
  '--color-text-disabled': '--muted-foreground',
  '--color-border-primary': '--border',
  '--color-border-secondary': '--input',
  '--color-border-tertiary': '--border',
  '--color-border-inverse': '--primary',
  '--color-border-info': '--info',
  '--color-border-danger': '--destructive',
  '--color-border-success': '--success',
  '--color-border-warning': '--warning',
  '--color-ring-primary': '--ring',
  '--color-ring-danger': '--destructive'
} as const

/** The ones that are the same in both themes: the Tailwind scale the window is drawn with. */
const FIXED = {
  '--color-background-ghost': 'transparent',
  '--color-border-ghost': 'transparent',
  '--font-weight-normal': '400',
  '--font-weight-medium': '500',
  '--font-weight-semibold': '600',
  '--font-weight-bold': '700',
  '--font-text-xs-size': '0.75rem',
  '--font-text-xs-line-height': '1rem',
  '--font-text-sm-size': '0.875rem',
  '--font-text-sm-line-height': '1.25rem',
  '--font-text-md-size': '1rem',
  '--font-text-md-line-height': '1.5rem',
  '--font-text-lg-size': '1.125rem',
  '--font-text-lg-line-height': '1.75rem',
  '--border-width-regular': '1px',
  '--border-radius-full': '9999px'
} as const

/** Renshi's radius scale: `--radius` times these (theme.css). */
const RADII = { '--border-radius-sm': 0.6, '--border-radius-md': 0.8, '--border-radius-lg': 1, '--border-radius-xl': 1.4 } as const

export interface Look {
  dark: boolean
  /** A token's value now, with what it refers to resolved. */
  token(name: string): string
  fontSans: string
  fontMono: string
}

export function pageContext(look: Look, width: number, locale: string): PageContext {
  const variables: Record<string, string> = { ...FIXED }
  for (const [name, token] of Object.entries(TOKENS)) {
    const value = look.token(token)
    if (value) variables[name] = value
  }
  const radius = look.token('--radius')
  if (radius) for (const [name, times] of Object.entries(RADII)) variables[name] = `calc(${radius} * ${times})`
  if (look.fontSans) variables['--font-sans'] = look.fontSans
  if (look.fontMono) variables['--font-mono'] = look.fontMono
  return {
    theme: look.dark ? 'dark' : 'light',
    styles: { variables: variables as NonNullable<PageContext['styles']>['variables'] },
    displayMode: 'inline',
    availableDisplayModes: ['inline'],
    containerDimensions: { width, maxHeight: LIMITS.height },
    locale,
    platform: 'desktop'
  }
}

/** The window's look now. */
export function windowLook(): Look {
  const root = getComputedStyle(document.documentElement)
  return {
    dark: document.documentElement.classList.contains('dark'),
    token: (name) => root.getPropertyValue(name).trim(),
    fontSans: getComputedStyle(document.body).fontFamily,
    fontMono: root.getPropertyValue('--font-mono').trim()
  }
}
