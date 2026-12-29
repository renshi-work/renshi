import type { ReactNode } from 'react'
import { CircleAlertIcon, DownloadIcon, ExternalLinkIcon, MicIcon, MicOffIcon, RotateCwIcon, UnplugIcon } from 'lucide-react'
import { Button } from '@renshi/design/components/button'
import { Progress } from '@renshi/design/components/progress'
import { isMac } from '@/lib/platform'
import { cn } from '@/lib/utils'
import { speechModel, type DictationState, type SpeechModelId } from '../shared'
import type { DictationController } from './controller'
import { languageName, megabytes, type Popover } from './popovers'

/** The model's short name, as the first-use text says it ("Parakeet"). */
const shortName = (model: SpeechModelId) => speechModel(model).name.split(' ')[0]

function Body({ icon, alert, title, children, progress, actions }: { icon: ReactNode; alert?: boolean; title: string; children: ReactNode; progress?: ReactNode; actions?: ReactNode }) {
  return (
    <div role={alert ? 'alert' : undefined} className="flex gap-2.5">
      <span className={cn('flex shrink-0 pt-0.5 [&_svg]:size-4', alert ? 'text-destructive' : 'text-muted-foreground')}>{icon}</span>
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <p className="text-sm font-semibold">{title}</p>
        <p className="text-xs text-muted-foreground">{children}</p>
        {progress}
        {actions && <div className="flex items-center gap-1.5 pt-1">{actions}</div>}
      </div>
    </div>
  )
}

/** A download's bar and "312 of 740 MB", read live from main's state. */
function DownloadProgress({ model, state }: { model: SpeechModelId; state: DictationState | null }) {
  const status = state?.models[model]
  const total = status?.state === 'downloading' ? status.total : speechModel(model).file.size
  const received = status?.state === 'downloading' ? status.received : 0
  return (
    <div className="flex items-center gap-2.5 pt-0.5">
      <Progress value={total ? (received / total) * 100 : 0} aria-label="Downloaded" className="flex-1" />
      <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{`${Math.round(received / 1e6)} of ${megabytes(total)}`}</span>
    </div>
  )
}

/** What the mic says (the canvas's 1a–1h and 4a–4e), its actions on `controller`. */
export function DictationPopover({ popover, state, controller }: { popover: Popover; state: DictationState | null; controller: DictationController }) {
  const voiceSettings = (label = 'Voice settings') => (
    <Button variant="outline" size="xs" onClick={() => controller.openVoiceSettings()}>
      {label}
    </Button>
  )
  const notNow = (
    <Button variant="ghost" size="xs" onClick={() => controller.dismiss()}>
      Not now
    </Button>
  )
  switch (popover.kind) {
    case 'consent': {
      const { model } = popover
      return (
        <Body
          icon={<MicIcon />}
          title="Dictate on this computer"
          actions={
            <>
              <Button size="xs" onClick={() => controller.download(model)}>
                <DownloadIcon data-icon="inline-start" />
                Download and start
              </Button>
              {notNow}
            </>
          }
        >
          {`Renshi turns your voice into text here, with a voice model it downloads once (${shortName(model)}, ${megabytes(speechModel(model).file.size)}). Your audio never leaves this computer.`}
        </Body>
      )
    }
    case 'downloading':
      return (
        <Body
          icon={<DownloadIcon />}
          title="Downloading the voice model…"
          progress={<DownloadProgress model={popover.model} state={state} />}
          actions={
            <Button variant="ghost" size="xs" onClick={() => controller.cancelDownload(popover.model)}>
              Cancel
            </Button>
          }
        >
          {`Dictation starts by itself when it is done. ${speechModel(popover.model).name}, from Hugging Face.`}
        </Body>
      )
    case 'download-failed':
      return (
        <Body
          alert
          icon={<CircleAlertIcon />}
          title="Could not download the voice model"
          actions={
            <>
              <Button variant="outline" size="xs" onClick={() => controller.download(popover.model)}>
                <RotateCwIcon data-icon="inline-start" />
                Try again
              </Button>
              {notNow}
            </>
          }
        >
          {`${popover.error ? `${popover.error.replace(/\.?$/, '.')} ` : ''}Trying again continues from where it stopped.`}
        </Body>
      )
    case 'still-downloading':
      return (
        <Body
          icon={<DownloadIcon />}
          title={`${speechModel(popover.model).name} is still downloading`}
          progress={<DownloadProgress model={popover.model} state={state} />}
          actions={voiceSettings('Open Voice settings')}
        >
          Dictation starts by itself when it is there. Apple Speech works meanwhile if you pick it back.
        </Body>
      )
    case 'model': {
      const model = speechModel(popover.model)
      return (
        <Body
          alert
          icon={<CircleAlertIcon />}
          title="The voice model is missing or damaged"
          actions={
            popover.canDownload ? (
              <>
                <Button variant="outline" size="xs" onClick={() => controller.download(popover.model)}>
                  <DownloadIcon data-icon="inline-start" />
                  Download again
                </Button>
                {notNow}
              </>
            ) : (
              voiceSettings('Open Voice settings')
            )
          }
        >
          {popover.canDownload
            ? `${model.name} is not on this computer as expected. Download it again (${megabytes(model.file.size)}) to dictate.`
            : `${model.name} is not on this computer as expected. Download it again in Settings › Voice, or pick another engine there.`}
        </Body>
      )
    }
    case 'blocked':
      return (
        <Body
          alert
          icon={<MicOffIcon />}
          title="Microphone blocked"
          actions={
            <Button variant="outline" size="xs" onClick={() => controller.openMicrophoneSettings()}>
              <ExternalLinkIcon data-icon="inline-start" />
              {isMac ? 'Open System Settings' : 'Open privacy settings'}
            </Button>
          }
        >
          {isMac
            ? 'macOS does not let Renshi use the microphone. Allow Renshi under Privacy & Security › Microphone, then click the mic again.'
            : 'The system does not let Renshi use the microphone. Allow it in the privacy settings for the microphone, then click the mic again.'}
        </Body>
      )
    case 'no-mic':
      return (
        <Body alert icon={<MicOffIcon />} title="No microphone found" actions={voiceSettings()}>
          Plug one in, or pick one in Settings › Voice once it is there.
        </Body>
      )
    case 'no-speech':
      return (
        <Body icon={<MicIcon />} title="No speech heard">
          Nothing was added. If you did speak, check the microphone in Settings › Voice.
        </Body>
      )
    case 'disconnected':
      return (
        <Body alert icon={<UnplugIcon />} title="Microphone disconnected">
          {`${popover.device || 'The microphone'} stopped mid-way. What was heard lands in a second. Dictate again to go on.`}
        </Body>
      )
    case 'pack-failed': {
      const language = languageName(popover.locale)
      return (
        <Body
          alert
          icon={<CircleAlertIcon />}
          title={`macOS could not get the ${language ? `${language} ` : ''}speech pack`}
          actions={
            <>
              <Button variant="outline" size="xs" onClick={() => controller.retry()}>
                <RotateCwIcon data-icon="inline-start" />
                Try again
              </Button>
              <Button variant="ghost" size="xs" onClick={() => controller.openVoiceSettings()}>
                Voice settings
              </Button>
            </>
          }
        >
          Check the connection and try again, or pick a downloaded voice model in Settings › Voice.
        </Body>
      )
    }
    case 'failed':
      return (
        <Body
          alert
          icon={<CircleAlertIcon />}
          title="Could not dictate"
          actions={
            <Button variant="outline" size="xs" onClick={() => controller.retry()}>
              <RotateCwIcon data-icon="inline-start" />
              Try again
            </Button>
          }
        >
          {popover.message}
        </Body>
      )
  }
}
