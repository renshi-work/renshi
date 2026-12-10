import { useEffect, useState, type ReactNode } from 'react'
import { Button } from '@renshi/design/components/button'
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@renshi/design/components/empty'
import { Spinner } from '@renshi/design/components/spinner'
import { AppMark } from '@/components/AppMark'
import { useOverlayHold } from '@/hooks/use-overlay-open'
import { ignore } from '@/lib/report'
import { keysCount, leftLine, type FirstLaunch, type LeftKey } from '../shared'
import { vqaImportClient } from './client'
import { closeFirstLaunch, useFirstLaunch, useFirstLaunchPhase } from './stores'
import { afterBringOver, firstStep, leave, RENAMED, type Step } from './steps'
import { settingsPlace, type SettingsPlace } from './settings-place'

/**
 * The first launch after the rename: a full-window screen under the opening animation, before the
 * app, in the onboarding welcome's layout. Each state has one way forward and one way out; no close button, Escape
 * does nothing. Shown on one launch only, and only when there is something to do (main's `firstLaunch`).
 * `onSettings` opens Settings where a key is entered again, once the screen is gone; `onKeysChanged` after a bring-over
 * (the agents' statuses checked again).
 */
export function RenshiWelcome({ onSettings, onKeysChanged }: { onSettings: (place: SettingsPlace) => void; onKeysChanged: () => Promise<void> }) {
  const phase = useFirstLaunchPhase()
  const launch = useFirstLaunch()
  // The embedded browser is a native view above the window: it steps aside while this covers it.
  useOverlayHold(phase !== 'closed')
  if (phase === 'closed') return null
  return (
    <div role="dialog" aria-modal aria-labelledby="renshi-welcome-title" className="fixed inset-0 z-40 flex flex-col bg-background text-foreground">
      <div className="h-11 shrink-0 app-drag" />
      {launch && <Steps launch={launch} onSettings={onSettings} onKeysChanged={onKeysChanged} />}
    </div>
  )
}

function Steps({ launch, onSettings, onKeysChanged }: { launch: FirstLaunch; onSettings: (place: SettingsPlace) => void; onKeysChanged: () => Promise<void> }) {
  const [step, setStep] = useState<Step>(() => firstStep(launch))
  const [busy, setBusy] = useState(false)

  const go = (then: LeftKey | null) => {
    const next = leave(launch, step, then)
    if (next.kind !== 'closed') return setStep(next)
    closeFirstLaunch()
    if (next.then) onSettings(settingsPlace(next.then))
  }

  const bringOver = () => {
    setStep({ kind: 'waiting' })
    vqaImportClient
      .bringOver()
      .catch(() => ({ outcome: 'failed' as const, brought: 0, left: launch.left }))
      .then((result) => {
        // Skipped while macOS asked: the screen has moved on, the keys still come over.
        setStep((now) => (now.kind === 'waiting' ? afterBringOver(result, launch) : now))
        return onKeysChanged()
      })
      .catch(ignore)
  }

  const remove = () => {
    setBusy(true)
    // A removal that fails is not the tester's problem: the screen closes all the same.
    vqaImportClient
      .removeOldApp()
      .catch(() => false)
      .finally(() => {
        setBusy(false)
        go(null)
      })
  }

  const enterLabel = (left: LeftKey[]) => (left.length === 1 ? 'Enter it in Settings' : 'Enter them in Settings')

  switch (step.kind) {
    case 'keys':
      return (
        <Frame key="keys" title={RENAMED} line={`${keysCount(launch.keys, 'saved')} to bring over`}>
          <Main onClick={bringOver}>Bring over</Main>
          <Way onClick={() => go(null)}>Skip</Way>
        </Frame>
      )
    case 'waiting':
      return (
        <Frame key="waiting" title={RENAMED} line="Waiting for your permission…">
          <Button disabled className="min-w-42">
            <Spinner data-icon="inline-start" />
            Bring over
          </Button>
          <LateSkip onClick={() => go(null)} />
        </Frame>
      )
    case 'brought':
      return (
        <Frame key="brought" title={`${keysCount(step.brought)} brought over`}>
          <Main onClick={() => go(null)}>Continue</Main>
        </Frame>
      )
    case 'failed':
      return (
        <Frame key="failed" title="Keys not brought over" line={leftLine(step.left)}>
          <Main onClick={bringOver}>Try again</Main>
          <Way onClick={() => go(step.left[0] ?? null)}>{enterLabel(step.left)}</Way>
        </Frame>
      )
    case 'partial':
      return (
        <Frame key="partial" title={`${step.brought} of ${step.brought + step.left.length} keys brought over`} line={leftLine(step.left)}>
          <Main onClick={() => go(step.left[0] ?? null)}>{enterLabel(step.left)}</Main>
          <Way onClick={() => go(null)}>Continue</Way>
        </Frame>
      )
    case 'enter-again':
      return (
        <Frame key="enter-again" title={RENAMED} line={leftLine(step.left)}>
          <Main onClick={() => go(step.left[0] ?? null)}>{enterLabel(step.left)}</Main>
          <Way onClick={() => go(null)}>Continue</Way>
        </Frame>
      )
    case 'old-app':
      return (
        <Frame key={`old-app:${step.title}`} title={step.title} line="The old vQA app is still installed">
          <Button disabled={busy} className="min-w-42" onClick={remove}>
            {busy && <Spinner data-icon="inline-start" />}
            Remove
          </Button>
          {!busy && <Way onClick={() => go(null)}>Keep</Way>}
        </Frame>
      )
  }
}

/** The welcome layout: the 40 px bare mark, the title, one muted line, the buttons stacked. */
function Frame({ title, line, children }: { title: string; line?: string; children: ReactNode }) {
  return (
    <Empty className="mb-11 animate-in border-none duration-500 fade-in slide-in-from-bottom-2">
      <EmptyHeader>
        <EmptyMedia>
          <AppMark className="size-10" />
        </EmptyMedia>
        <EmptyTitle id="renshi-welcome-title" className="text-lg">
          {title}
        </EmptyTitle>
        {line && <EmptyDescription>{line}</EmptyDescription>}
      </EmptyHeader>
      <EmptyContent className="mt-2 gap-1.5">{children}</EmptyContent>
    </Empty>
  )
}

function Main({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <Button className="min-w-42" onClick={onClick}>
      {children}
    </Button>
  )
}

/** How long the macOS prompt may wait before Skip shows again (the prompt can sit behind another window). */
const SKIP_AFTER_MS = 10_000

/** Skip, once macOS's prompt has waited a while. */
function LateSkip({ onClick }: { onClick: () => void }) {
  const [shown, setShown] = useState(false)
  useEffect(() => {
    const timer = setTimeout(() => setShown(true), SKIP_AFTER_MS)
    return () => clearTimeout(timer)
  }, [])
  return shown ? <Way onClick={onClick}>Skip</Way> : null
}

function Way({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <Button variant="ghost" size="sm" onClick={onClick}>
      {children}
    </Button>
  )
}
