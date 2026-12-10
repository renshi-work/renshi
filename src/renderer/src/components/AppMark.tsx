import { cn } from '@/lib/utils'

/**
 * The Weave mark's eight bars (the brand charter's `mark/renshi-mark.svg`, viewBox 0 0 100 100), in four pairs taken
 * clockwise: top-left across, top-right down, bottom-right across, bottom-left down. Each pair is in the order the
 * splash grows it (`AppLogo`), from where the pair before ended.
 */
export const WEAVE = [
  { quadrant: 1, bars: [[17.5, 17.5, 29, 11], [17.5, 35.5, 29, 11]] },
  { quadrant: 2, bars: [[53.5, 17.5, 11, 29], [71.5, 17.5, 11, 29]] },
  { quadrant: 3, bars: [[53.5, 53.5, 29, 11], [53.5, 71.5, 29, 11]] },
  { quadrant: 4, bars: [[35.5, 53.5, 11, 29], [17.5, 53.5, 11, 29]] }
] as const

/** The app mark, Renshi's Weave, drawn bare in the current text color (never on a tile). */
export function AppMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 100 100" fill="currentColor" aria-hidden className={cn('shrink-0', className)}>
      {WEAVE.flatMap(({ bars }) => bars.map(([x, y, width, height]) => <rect key={`${x},${y}`} x={x} y={y} width={width} height={height} rx={1.5} />))}
    </svg>
  )
}
