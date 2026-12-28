import { DownloadIcon, EllipsisIcon, Trash2Icon } from 'lucide-react'
import { Fragment, type ReactNode } from 'react'
import { Button } from '@renshi/design/components/button'
import { Card } from '@renshi/design/components/card'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@renshi/design/components/dropdown-menu'
import { Item, ItemActions, ItemSeparator } from '@renshi/design/components/item'
import { RadioGroup, RadioGroupItem } from '@renshi/design/components/radio-group'
import { Tooltip, TooltipContent, TooltipTrigger } from '@renshi/design/components/tooltip'
import { cn } from '@/lib/utils'
import { isMac } from '@/lib/platform'
import { report } from '@/lib/report'
import { saveSettings } from '@/hooks/use-settings'
import { SPEECH_MODELS, isEngineId, type DictationEngineId, type DictationState, type ModelStatus, type SpeechModel } from '../shared'
import { dictationClient } from './client'
import { APPLE_LINE, here, megabytes, modelLine } from './voice-words'

/**
 * Settings → Voice's model list: Apple Speech first where it is there, then the downloadable models, one radio each.
 * Every row ends with one 28 px slot: nothing (built in), ⋯ (downloaded: Delete lives there), a download arrow (not on
 * this computer), a ring that cancels (downloading), a red arrow (damaged or failed). Picking a model that is not
 * here starts its download and selects it.
 */
export function VoiceModelList({ state }: { state: DictationState }) {
  const pick = (value: string) => {
    if (!isEngineId(value)) return
    saveSettings({ type: 'dictation.set', patch: { engine: value } })
    if (value !== 'apple' && needsDownload(state.models[value])) report(dictationClient.download(value), 'Could not start the download')
  }
  const rows: ReactNode[] = []
  if (state.apple.available) {
    rows.push(<ModelRow key="apple" value="apple" name="Apple Speech" line={<>{APPLE_LINE}</>} />)
  }
  for (const model of SPEECH_MODELS) {
    const status = state.models[model.id]
    const { lead, rest, alarm } = modelLine(model, status, {
      mac: isMac,
      recommended: !state.apple.available && !!model.recommended,
      userLanguage: navigator.language
    })
    rows.push(
      <ModelRow
        key={model.id}
        value={model.id}
        name={model.name}
        title={status.state === 'failed' ? status.error : undefined}
        line={
          <>
            <span className={cn(alarm && 'text-destructive')}>{lead}</span>
            {rest}
          </>
        }
        slot={<ModelSlot model={model} status={status} />}
      />
    )
  }
  return (
    <RadioGroup value={state.engine} onValueChange={pick} aria-label="Voice model" className="gap-0">
      <Card padding="none">
        {rows.map((row, i) => (
          <Fragment key={i}>
            {i > 0 && <ItemSeparator className="my-0" />}
            {row}
          </Fragment>
        ))}
      </Card>
    </RadioGroup>
  )
}

const needsDownload = (status: ModelStatus) => status.state === 'absent' || status.state === 'damaged' || status.state === 'failed'

function ModelRow({ value, name, line, title, slot }: { value: DictationEngineId; name: string; line: ReactNode; title?: string; slot?: ReactNode }) {
  const id = `voice-model-${value}`
  return (
    <Item variant="row" className="gap-3.5 pr-3.5 pl-4">
      <RadioGroupItem value={value} id={id} />
      {/* The whole text picks the row (a label: phrasing content only, so spans rather than ItemTitle's div). */}
      <label htmlFor={id} className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="truncate text-sm font-medium">{name}</span>
        <span className="truncate text-2sm text-muted-foreground" title={title}>
          {line}
        </span>
      </label>
      {/* The one slot every row has, empty for Apple Speech, so nothing moves from row to row. */}
      <ItemActions className="size-7 justify-center">{slot}</ItemActions>
    </Item>
  )
}

function ModelSlot({ model, status }: { model: SpeechModel; status: ModelStatus }) {
  switch (status.state) {
    case 'ready':
      return (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon-sm" aria-label={`${model.name}: more`}>
              <EllipsisIcon />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-max">
            <DropdownMenuItem variant="destructive" onSelect={() => report(dictationClient.remove(model.id), 'Could not delete the model')}>
              <Trash2Icon />
              Delete from {here(isMac)} · {megabytes(model.file.size)}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      )
    case 'downloading':
      return (
        <SlotButton label="Cancel the download" onClick={() => report(dictationClient.cancelDownload(model.id), 'Could not cancel the download')}>
          <ProgressRing ratio={status.total ? status.received / status.total : 0} />
        </SlotButton>
      )
    case 'absent':
      return (
        <SlotButton label={`Download · ${megabytes(model.file.size)}`} onClick={() => report(dictationClient.download(model.id), 'Could not start the download')}>
          <DownloadIcon />
        </SlotButton>
      )
    case 'damaged':
    case 'failed':
      return (
        <SlotButton label="Download again" destructive onClick={() => report(dictationClient.download(model.id), 'Could not start the download')}>
          <DownloadIcon />
        </SlotButton>
      )
  }
}

function SlotButton({ label, destructive, onClick, children }: { label: string; destructive?: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button variant={destructive ? 'ghost-destructive' : 'ghost'} size="icon-sm" aria-label={label} onClick={onClick}>
          {children}
        </Button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  )
}

const RADIUS = 8
const CIRCUMFERENCE = 2 * Math.PI * RADIUS

/** A download's progress, as a ring (the context gauge's drawing). */
function ProgressRing({ ratio }: { ratio: number }) {
  const percent = Math.round(Math.min(1, Math.max(0, ratio)) * 100)
  return (
    <svg viewBox="0 0 20 20" className="size-5 -rotate-90" role="img" aria-label={`Downloading, ${percent}%`}>
      <circle cx="10" cy="10" r={RADIUS} strokeWidth="2.5" className="fill-none stroke-border" />
      <circle
        cx="10"
        cy="10"
        r={RADIUS}
        strokeWidth="2.5"
        strokeLinecap="round"
        strokeDasharray={CIRCUMFERENCE}
        strokeDashoffset={CIRCUMFERENCE * (1 - percent / 100)}
        className="fill-none stroke-current"
      />
    </svg>
  )
}
