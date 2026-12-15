import { useId, type ReactNode } from 'react'
import type { ScreenshotMark } from '../shared'
import {
  ARROW_HEAD,
  arrowGeometry,
  blurRadius,
  COLOR_CLASS,
  HIGHLIGHT_OPACITY,
  MARK_RADIUS,
  MARK_STROKE,
  numberLabels,
  PIN_FONT,
  PIN_RADIUS,
  PIN_RING,
  penPath,
  pinLabelDark,
  TEXT_BASELINE,
  TEXT_HALO,
  TEXT_LINE,
  textLines,
  type RectMark
} from './screenshot'
import { cn } from '@/lib/utils'

/**
 * A picture with the marks drawn on it, as one SVG in the picture's pixels (stretched to the element's box): the
 * same drawing `renderScreenshot` makes on a canvas. `hidden` leaves out a mark being edited; `children` are drawn last.
 */
export function ScreenshotMarkLayer({
  image,
  width,
  height,
  marks,
  unit,
  hidden,
  className,
  children
}: {
  image: string
  width: number
  height: number
  marks: ScreenshotMark[]
  /** The picture's pixels per CSS pixel. */
  unit: number
  hidden?: string | null
  className?: string
  children?: ReactNode
}) {
  const id = useId()
  const labels = numberLabels(marks)
  const blurs = marks.filter((m): m is RectMark => m.kind === 'blur')
  const stroke = MARK_STROKE * unit

  return (
    <svg viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" aria-hidden="true" className={cn('font-sans select-none', className)}>
      <defs>
        {blurs.map((m) => (
          <filter key={m.id} id={`${id}-${m.id}-blur`} x="-5%" y="-5%" width="110%" height="110%">
            <feGaussianBlur stdDeviation={blurRadius(m, unit)} />
          </filter>
        ))}
        {blurs.map((m) => (
          <clipPath key={m.id} id={`${id}-${m.id}`}>
            <rect x={m.x} y={m.y} width={m.w} height={m.h} />
          </clipPath>
        ))}
      </defs>
      <image href={image} width={width} height={height} preserveAspectRatio="none" />
      {blurs.map((m) => (
        <image
          key={m.id}
          href={image}
          width={width}
          height={height}
          preserveAspectRatio="none"
          filter={`url(#${id}-${m.id}-blur)`}
          clipPath={`url(#${id}-${m.id})`}
        />
      ))}
      {marks.map(
        (m) =>
          m.kind === 'highlight' && (
            <rect
              key={m.id}
              x={m.x}
              y={m.y}
              width={m.w}
              height={m.h}
              opacity={HIGHLIGHT_OPACITY}
              className={cn('fill-current mix-blend-multiply', COLOR_CLASS[m.color])}
            />
          )
      )}
      {marks.map((m) => {
        if (m.id === hidden) return null
        const color = COLOR_CLASS[m.color]
        if (m.kind === 'box') {
          return (
            <rect
              key={m.id}
              x={m.x}
              y={m.y}
              width={m.w}
              height={m.h}
              rx={MARK_RADIUS * unit}
              fill="none"
              strokeWidth={stroke}
              className={cn('stroke-current', color)}
            />
          )
        }
        if (m.kind === 'arrow') {
          const { tip, left, right, base } = arrowGeometry(m, ARROW_HEAD * unit)
          return (
            <g key={m.id} className={color}>
              <line x1={m.x1} y1={m.y1} x2={base.x} y2={base.y} strokeWidth={stroke} strokeLinecap="round" className="stroke-current" />
              <polygon points={`${tip.x},${tip.y} ${left.x},${left.y} ${right.x},${right.y}`} strokeLinejoin="round" className="fill-current" />
            </g>
          )
        }
        if (m.kind === 'pen') {
          return (
            <path
              key={m.id}
              d={penPath(m.points)}
              fill="none"
              strokeWidth={stroke}
              strokeLinecap="round"
              strokeLinejoin="round"
              className={cn('stroke-current', color)}
            />
          )
        }
        if (m.kind === 'number') {
          return (
            <g key={m.id} className={color}>
              <circle cx={m.x} cy={m.y} r={PIN_RADIUS * unit} strokeWidth={PIN_RING * 2 * unit} paintOrder="stroke" className="fill-current stroke-mark-halo" />
              <text
                x={m.x}
                y={m.y + unit}
                fontSize={PIN_FONT * unit}
                textAnchor="middle"
                dominantBaseline="central"
                className={cn('font-bold', pinLabelDark(m.color) ? 'fill-mark-ink' : 'fill-mark-halo')}
              >
                {labels.get(m.id)}
              </text>
            </g>
          )
        }
        if (m.kind === 'text') {
          return (
            <text
              key={m.id}
              fontSize={m.size}
              strokeWidth={m.size * TEXT_HALO}
              strokeLinejoin="round"
              paintOrder="stroke"
              className={cn('fill-current stroke-mark-halo font-bold whitespace-pre', color)}
            >
              {textLines(m.text).map((line, i) => (
                <tspan key={i} x={m.x} y={m.y + m.size * (TEXT_BASELINE + i * TEXT_LINE)}>
                  {line}
                </tspan>
              ))}
            </text>
          )
        }
        return null
      })}
      {children}
    </svg>
  )
}
