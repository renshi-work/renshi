import { useEffect } from 'react'
import type { Settings } from '../../../shared/app-settings'

/** Applies the theme setting to `<html>` (following the OS while it is `system`) and returns whether it is dark now. */
export function useTheme(theme: Settings['theme']): boolean {
  const dark = theme === 'dark' || (theme === 'system' && matchMedia('(prefers-color-scheme: dark)').matches)
  useEffect(() => {
    const media = matchMedia('(prefers-color-scheme: dark)')
    const apply = () => document.documentElement.classList.toggle('dark', theme === 'dark' || (theme === 'system' && media.matches))
    apply()
    media.addEventListener('change', apply)
    return () => media.removeEventListener('change', apply)
  }, [theme])
  return dark
}
