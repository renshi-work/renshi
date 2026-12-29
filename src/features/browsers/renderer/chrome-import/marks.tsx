import { useState } from 'react'
import { GlobeIcon } from 'lucide-react'
import { chromiumBrowserName, type ChromiumBrowser } from '../../shared'
import { cn } from '@/lib/utils'

// Simplified shapes in the vendors' colours (both themes), not their artwork: each its own file, loaded when shown.
const MARKS = import.meta.glob<string>('./marks/*.svg', { eager: true, query: '?no-inline', import: 'default' })

/** A Chromium browser's mark, drawn small: Chrome, Brave and Edge in their colours; the others a globe. */
export function BrowserMark({ browser, className }: { browser: ChromiumBrowser; className?: string }) {
  const name = chromiumBrowserName(browser)
  const src = MARKS[`./marks/${browser}.svg`]
  if (src) return <img src={src} alt={name} draggable={false} className={cn('size-4 shrink-0', className)} />
  return <GlobeIcon role="img" aria-label={name} className={cn('size-4 shrink-0 text-muted-foreground', className)} />
}

/**
 * A browser profile's avatar as the browser draws it: the Google account's picture, else its colour with its letter
 * (`color` is the browser's own, so it stays in both themes); without either, a muted circle. A picture that can't be
 * drawn (a damaged file) falls back to the letter.
 */
export function ProfileAvatar({
  profile,
  className
}: {
  profile: { name: string; initial?: string; color?: string; picture?: string }
  className?: string
}) {
  const [broken, setBroken] = useState<string>()
  const box = cn('size-8 shrink-0 rounded-full', className)
  if (profile.picture && broken !== profile.picture) {
    const picture = profile.picture
    return <img src={picture} alt="" aria-hidden className={cn(box, 'object-cover')} onError={() => setBroken(picture)} />
  }
  const letter = (profile.initial || profile.name.trim()[0] || '?').toUpperCase()
  return (
    <svg aria-hidden viewBox="0 0 32 32" className={box}>
      <circle cx="16" cy="16" r="16" fill={profile.color} className={profile.color ? undefined : 'fill-muted'} />
      <text
        x="16"
        y="16"
        dy="0.35em"
        textAnchor="middle"
        fontSize="14"
        fontWeight="500"
        className={profile.color ? 'fill-picture-foreground' : 'fill-muted-foreground'}
      >
        {letter}
      </text>
    </svg>
  )
}

/** A site's mark in the sign-ins list: its first letter on a tile (no favicon is read from the profile). */
export function SiteMark({ host, muted }: { host: string; muted?: boolean }) {
  const letter = host.replace(/^www\./, '')[0]?.toUpperCase() ?? '?'
  return (
    <span aria-hidden className={cn('flex size-4 shrink-0 items-center justify-center rounded-sm text-3xs font-semibold', muted ? 'bg-muted text-muted-foreground' : 'bg-foreground text-background')}>
      {letter}
    </span>
  )
}
