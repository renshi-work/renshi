import { useId, useRef } from 'react'
import { Button } from '@renshi/design/components/button'
import { Kbd } from '@renshi/design/components/kbd'
import { Tooltip, TooltipContent, TooltipTrigger } from '@renshi/design/components/tooltip'
import { ProfilePicker } from '@/chat/composer/ProfilePicker'
import { useSettings } from '@/hooks/use-settings'
import { shortcutLabel } from '@/lib/shortcuts'
import type { SettingsPageId } from '@/settings/page-ids'
import { AgentPicker, ModelPicker, pickAgent, PermissionsMenu, tellDropped, useCatalogs } from '../../agents/renderer'
import { chatModel, chatPermission, resolvedDefaults, type ModelValue } from '../../agents/shared'
import type { RoutineState } from '../shared'
import { changeRoutine, saveMessage } from './actions'
import { dropDraft, keepDraft, useMessageDraft } from './place'

/**
 * What the routine sends, in a box like the composer's: the message, changed in place (Cancel and Save come with the
 * first change), and the pickers of what a run starts with, each saved at once.
 */
export function RoutineMessage({ routine, onSettings }: { routine: RoutineState; onSettings: (page: SettingsPageId, target?: string) => void }) {
  const draft = useMessageDraft(routine.id)
  const text = draft?.text ?? routine.message
  const changed = draft !== undefined
  const outdated = changed && draft.from !== routine.message && text !== routine.message
  const box = useRef<HTMLTextAreaElement>(null)
  const cancel = () => {
    dropDraft(routine.id)
    box.current?.focus()
  }
  const save = () => {
    if (!text.trim()) return
    saveMessage(routine.id, text)
    box.current?.focus()
  }
  const id = useId()
  return (
    <div className="@container flex flex-col gap-1 overflow-hidden rounded-2xl border bg-card shadow-xs transition-[border-color] duration-200 focus-within:border-ring/60">
      <label htmlFor={id} className="sr-only">
        Message
      </label>
      <textarea
        ref={box}
        id={id}
        value={text}
        placeholder="What the agent should do"
        className="field-sizing-content max-h-64 min-h-12 resize-none bg-transparent px-4 pt-3 pb-1 text-sm/5.5 outline-none placeholder:text-muted-foreground"
        onChange={(e) => (e.target.value === routine.message ? dropDraft(routine.id) : keepDraft(routine.id, e.target.value, routine.message))}
        onKeyDown={(e) => {
          if (!changed || e.nativeEvent.isComposing) return
          if (e.key === 'Escape') {
            // Out of the box, the words kept: Cancel is what drops them.
            e.preventDefault()
            e.currentTarget.blur()
          } else if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
            e.preventDefault()
            save()
          }
        }}
      />
      {outdated && (
        <p role="status" className="px-4 pb-1 text-xs text-muted-foreground">
          The message was changed while you were editing. Save replaces it, Cancel shows it.
        </p>
      )}
      <div className="flex items-end gap-2 px-2 pb-2">
        <div className="flex min-w-6 flex-1 items-center gap-0.5 @lg:min-w-16">
          <ProfilePicker value={routine.profile} onChange={(profile) => changeRoutine(routine.id, { profile })} onManage={() => onSettings('profiles')} />
        </div>
        <div className="ml-auto flex min-w-0 flex-nowrap items-center gap-0.5">
          <AgentPickers routine={routine} onSettings={onSettings} />
          {changed && (
            <div className="ml-1.5 flex shrink-0 items-center gap-1">
              <Button variant="ghost" size="sm" onClick={cancel}>
                Cancel
              </Button>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button size="sm" disabled={!text.trim()} onClick={save}>
                    Save
                  </Button>
                </TooltipTrigger>
                <TooltipContent side="top">
                  Save
                  <Kbd>{shortcutLabel('mod+enter')}</Kbd>
                </TooltipContent>
              </Tooltip>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

/** The agent, its model and its permissions: a run's chat starts on them. */
function AgentPickers({ routine, onSettings }: { routine: RoutineState; onSettings: (page: SettingsPageId, target?: string) => void }) {
  const settings = useSettings()
  const catalogs = useCatalogs()
  const { provider } = routine
  const value: ModelValue = {
    provider,
    // Never picked: the CLI's default once its list is read (main takes it when the run starts).
    model: chatModel(settings, { provider, model: routine.model || resolvedDefaults(settings, provider, catalogs).model }),
    effort: routine.effort || resolvedDefaults(settings, provider, catalogs).effort,
    fast: !!routine.fast
  }
  const chosen = routine.permissionMode
  const { permissionMode, chosenPermission } = chatPermission(catalogs, provider, value.model, chosen)
  return (
    <>
      <AgentPicker
        narrow
        value={provider}
        onChange={(next) => {
          const { value: started, dropped } = pickAgent(catalogs, settings, value, chosen, next)
          changeRoutine(routine.id, started)
          tellDropped(dropped)
        }}
        onAddAgent={() => onSettings('agents')}
      />
      <ModelPicker
        narrow
        value={value}
        permission={chosen}
        onChange={(patch, dropped) => {
          changeRoutine(routine.id, patch)
          tellDropped(dropped)
        }}
        onEditDefaults={() => onSettings('models')}
        onConfigure={() => onSettings('agents', `agent:${routine.provider}`)}
      />
      <PermissionsMenu
        // Its notes are about a chat that began; what each mode does is all a routine needs.
        fixed
        value={permissionMode}
        chosen={chosenPermission}
        provider={provider}
        model={value.model}
        onChange={(mode) => changeRoutine(routine.id, { permissionMode: mode })}
      />
    </>
  )
}
