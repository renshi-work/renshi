import { MonitorIcon, ScalingIcon, SmartphoneIcon, TabletIcon, type LucideIcon } from 'lucide-react'
import type { ViewportPreset } from '../shared'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuShortcut,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger
} from '@renshi/design/components/dropdown-menu'
import { ToolbarButton } from '@/components/ToolbarButton'

const VIEWPORTS: Array<{ id: ViewportPreset; label: string; size?: string; icon: LucideIcon }> = [
  { id: 'fit', label: 'Fit panel', icon: ScalingIcon },
  { id: 'desktop', label: 'Desktop', size: '1440 × 900', icon: MonitorIcon },
  { id: 'tablet', label: 'Tablet', size: '820 × 1180', icon: TabletIcon },
  { id: 'mobile', label: 'Mobile', size: '390 × 844', icon: SmartphoneIcon }
]

interface ViewportProps {
  value: ViewportPreset
  onChange: (preset: ViewportPreset) => void
}

const presetOf = (value: ViewportPreset) => VIEWPORTS.find((v) => v.id === value) ?? VIEWPORTS[0]

function ViewportItems({ value, onChange }: ViewportProps) {
  return (
    <DropdownMenuRadioGroup value={value} onValueChange={(v) => onChange(v as ViewportPreset)}>
      {VIEWPORTS.map((v) => (
        <DropdownMenuRadioItem key={v.id} value={v.id}>
          <v.icon />
          {v.label}
          {v.size && <DropdownMenuShortcut><span className="tracking-normal tabular-nums">{v.size}</span></DropdownMenuShortcut>}
        </DropdownMenuRadioItem>
      ))}
    </DropdownMenuRadioGroup>
  )
}

/**
 * Viewport emulation for the embedded page. The trigger shows the current
 * preset's icon and reads as "on" whenever the page is not simply filling the
 * panel, so an emulated size is never a surprise.
 */
export function BrowserViewportMenu({ value, onChange }: ViewportProps) {
  const current = presetOf(value)
  const Icon = current.icon
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <ToolbarButton
          variant={value === 'fit' ? 'ghost' : 'secondary'}
          data-focus-part="viewport"
          aria-label="Viewport"
          tooltip={`Viewport: ${current.label}${current.size ? ` (${current.size})` : ''}`}
        >
          <Icon />
        </ToolbarButton>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-52">
        <ViewportItems value={value} onChange={onChange} />
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** The same choices as a row of the toolbar's ⋯, where a narrow panel puts them; its icon is the current preset's. */
export function BrowserViewportSubmenu({ value, onChange }: ViewportProps) {
  const Icon = presetOf(value).icon
  return (
    <DropdownMenuSub>
      <DropdownMenuSubTrigger>
        <Icon />
        Viewport
      </DropdownMenuSubTrigger>
      <DropdownMenuSubContent className="min-w-52">
        <ViewportItems value={value} onChange={onChange} />
      </DropdownMenuSubContent>
    </DropdownMenuSub>
  )
}
