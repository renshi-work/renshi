import { GlobeIcon, XIcon } from 'lucide-react'
import { Button } from '@renshi/design/components/button'
import { useSettings } from '@/hooks/use-settings'
import { report } from '@/lib/report'
import { browserName, extensionNameList, type BrowserSettings, type SessionBrowser } from '../shared'
import { browsersClient } from './client'

/** What the hand-off card says (5c before the user takes the browser, 5d after) and its one button. */
export function handOffWords(browser: SessionBrowser, settings: Pick<BrowserSettings, 'browserIdentities'>): { title: string; line: string; action: string } | null {
  const { handOff } = browser
  if (!handOff) return null
  const name = browserName(browser, settings)
  if (handOff.taken) return { title: `You have the ${name} browser`, line: 'Sign in, then give it back. The agent goes on from there.', action: 'Give back and go on' }
  // What the agent's browser hides (5a) is back once the user takes it: a password manager, typically.
  const identity = browser.kind === 'identity' ? settings.browserIdentities.find((i) => i.id === browser.identity) : undefined
  const hidden = (identity?.extensions ?? []).filter((e) => !e.off && !e.agents).map((e) => e.name)
  return {
    title: `Sign in${handOff.site ? ` to ${handOff.site}` : ''} in ${name}`,
    line: hidden.length ? `Take the browser back: ${extensionNameList(hidden)} ${hidden.length > 1 ? 'show' : 'shows'} again there.` : 'Take the browser back to sign in yourself.',
    action: 'Take back'
  }
}

/**
 * The sign-in hand-off (`ask_user_to_sign_in`, boards 5c–5e) in the composer of the chat that asked, above the message
 * box: Take back gives the user the browser, "Give back and go on" returns it and sends the chat "Signed in … Go on.",
 * × drops the card. One card per browser handed over by this chat.
 */
export function HandOffCard({ browsers, chatId }: { browsers: SessionBrowser[] | undefined; chatId: string }) {
  const settings = useSettings()
  const mine = (browsers ?? []).filter((b) => b.handOff?.chat === chatId)
  return mine.map((browser) => {
    const words = handOffWords(browser, settings)
    if (!words) return null
    const act = browser.handOff?.taken
      ? () => report(browsersClient.handOffDone(browser.id, true), 'Could not give the browser back')
      : () => report(browsersClient.setDriver(browser.id, null), 'Could not take the browser back')
    return (
      <div
        key={browser.id}
        role="group"
        aria-label="Sign-in hand-off"
        className="flex animate-in items-center gap-2.5 rounded-2xl border bg-card py-2.5 pr-2 pl-3 shadow-xs duration-200 fade-in slide-in-from-bottom-1"
      >
        <GlobeIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
        <div className="flex min-w-0 flex-1 flex-col">
          <span className="text-sm font-medium wrap-anywhere">{words.title}</span>
          <span className="text-xs text-muted-foreground">{words.line}</span>
        </div>
        <Button size="sm" onClick={act}>
          {words.action}
        </Button>
        <Button variant="ghost" size="icon-sm" aria-label="Dismiss" onClick={() => report(browsersClient.handOffDone(browser.id, false), 'Could not dismiss the card')}>
          <XIcon />
        </Button>
      </div>
    )
  })
}
