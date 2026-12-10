import type { CSSProperties } from 'react'
import { WEAVE } from '@/components/AppMark'
import { cn } from '@/lib/utils'

/** The name, outlined (the brand charter's `logo/renshi-logo.svg`), so no font is bundled. */
const NAME = 'M7.79 0V-61.6H28.6Q34.74 -61.6 39.48 -59.17Q44.22 -56.73 46.88 -52.47Q49.54 -48.2 49.54 -42.6Q49.54 -36.53 46.11 -31.97Q42.68 -27.4 37.13 -25.26L52 0H42.26L28.54 -23.62Q27.94 -23.55 27.35 -23.55Q26.76 -23.55 26.17 -23.55H16.48V0ZM16.48 -31.55H29.42Q32.56 -31.55 35.08 -32.97Q37.6 -34.39 39.13 -36.89Q40.66 -39.4 40.66 -42.6Q40.66 -47.5 37.22 -50.6Q33.77 -53.7 28.35 -53.7H16.48ZM78.6 1.06Q72.18 1.06 67.23 -1.89Q62.29 -4.84 59.47 -10.03Q56.66 -15.22 56.66 -22Q56.66 -28.78 59.49 -33.97Q62.32 -39.16 67.29 -42.11Q72.25 -45.06 78.66 -45.06Q84.7 -45.06 89.31 -42.02Q93.92 -38.98 96.52 -33.41Q99.13 -27.83 99.13 -20.21H65.17Q65.61 -13.74 69.53 -10.09Q73.45 -6.43 79.19 -6.43Q83.58 -6.43 86.53 -8.48Q89.49 -10.52 91.13 -13.77L98.39 -10.41Q96.63 -6.94 93.82 -4.35Q91.01 -1.76 87.2 -0.35Q83.38 1.06 78.6 1.06ZM65.74 -26.85H90.13Q89.86 -30.36 88.23 -32.79Q86.59 -35.22 84.06 -36.52Q81.53 -37.82 78.5 -37.82Q75.55 -37.82 72.72 -36.54Q69.9 -35.27 68 -32.81Q66.09 -30.36 65.74 -26.85ZM105.2 0V-44H113L113.36 -37.56Q115.54 -41.21 119 -43.13Q122.45 -45.06 127.03 -45.06Q132.21 -45.06 136.01 -42.96Q139.81 -40.87 141.9 -36.41Q144 -31.94 143.93 -24.73V0H135.63V-22.53Q135.63 -28.47 134.24 -31.64Q132.85 -34.8 130.43 -36.03Q128.01 -37.25 124.9 -37.28Q119.48 -37.33 116.49 -33.55Q113.5 -29.78 113.5 -22.84V0ZM168.04 1.06Q163.4 1.06 159.75 -0.33Q156.1 -1.73 153.58 -4.12Q151.07 -6.52 149.85 -9.53L157.08 -12.64Q158.49 -9.93 161.31 -8.16Q164.13 -6.39 167.53 -6.39Q171.36 -6.39 173.81 -7.8Q176.27 -9.21 176.27 -11.81Q176.27 -14.22 174.42 -15.63Q172.57 -17.05 169.08 -17.94L164.9 -19.04Q158.79 -20.67 155.37 -24Q151.95 -27.33 151.95 -31.58Q151.95 -37.99 156.12 -41.52Q160.29 -45.06 168.34 -45.06Q172.3 -45.06 175.58 -43.89Q178.87 -42.73 181.22 -40.62Q183.56 -38.51 184.58 -35.66L177.51 -32.5Q176.48 -35.13 173.92 -36.39Q171.36 -37.65 167.93 -37.65Q164.36 -37.65 162.35 -36.13Q160.34 -34.62 160.34 -31.89Q160.34 -30.33 162.05 -28.99Q163.77 -27.64 167.11 -26.79L171.82 -25.61Q176.13 -24.56 178.96 -22.41Q181.78 -20.26 183.2 -17.56Q184.62 -14.86 184.62 -11.95Q184.62 -7.99 182.45 -5.05Q180.28 -2.1 176.55 -0.52Q172.82 1.06 168.04 1.06ZM191.22 0V-61.6H199.53V-37.75Q201.73 -41.31 205.16 -43.18Q208.59 -45.06 213.05 -45.06Q218.23 -45.06 222.04 -42.96Q225.84 -40.87 227.93 -36.41Q230.02 -31.94 229.96 -24.73V0H221.65V-22.53Q221.65 -28.47 220.27 -31.64Q218.88 -34.8 216.46 -36.03Q214.04 -37.25 210.92 -37.28Q205.51 -37.33 202.52 -33.55Q199.53 -29.78 199.53 -22.84V0ZM238.84 0V-44H247.15V0ZM243.06 -53.37Q241.05 -53.37 239.54 -54.88Q238.03 -56.39 238.03 -58.4Q238.03 -60.51 239.54 -61.97Q241.05 -63.44 243.06 -63.44Q245.16 -63.44 246.63 -61.97Q248.09 -60.51 248.09 -58.4Q248.09 -56.39 246.63 -54.88Q245.16 -53.37 243.06 -53.37Z'

// Where each pair of bars grows from, and along which axis: from where the pair before ended, clockwise.
const GROW = {
  1: 'origin-left animate-weave-across',
  2: 'origin-top animate-weave-down',
  3: 'origin-right animate-weave-across',
  4: 'origin-bottom animate-weave-down'
} as const

/**
 * Renshi's logo in a line: the Weave mark, then the name, drawn in the current text color (the charter's
 * `logo/renshi-logo.svg`). With `play` it plays its intro, "Taking turns": the four pairs of bars grow clockwise, each
 * pair from where the last one ended, then the name comes in; `onPlayed` fires when the name is in.
 */
export function AppLogo({ className, play = false, onPlayed }: { className?: string; play?: boolean; onPlayed?: () => void }) {
  return (
    <svg viewBox="0 0 381.62 96" fill="currentColor" aria-hidden className={cn('shrink-0 overflow-visible', className)}>
      <g transform="scale(0.96)">
        {WEAVE.map(({ quadrant, bars }) =>
          bars.map(([x, y, width, height], i) => (
            <rect
              key={`${x},${y}`}
              x={x}
              y={y}
              width={width}
              height={height}
              rx={1.5}
              className={cn(play && ['transform-fill', GROW[quadrant]])}
              // The first pair at 0.1 s, each next one 0.18 s later, its second bar 0.06 s after its first.
              style={play ? ({ '--weave-delay': `${100 + (quadrant - 1) * 180 + i * 60}ms` } as CSSProperties) : undefined}
            />
          ))
        )}
      </g>
      {/* A group carries the offset: the name's own transform is the animation's. */}
      <g transform="translate(128 78.8)">
        <path
          d={NAME}
          className={cn(play && 'animate-logo-name')}
          onAnimationEnd={(e) => {
            e.stopPropagation()
            onPlayed?.()
          }}
        />
      </g>
    </svg>
  )
}
