import { useState } from 'react'
import { Button } from '@renshi/design/components/button'
import { ChromeImportDialog } from './ChromeImportDialog'
import { BrowserMark } from './marks'
import { useChromeBrowsers } from './store'
import { importLabel, installedBrowsers, offersImport } from './words'

/**
 * Settings → Browser's button beside New identity (1a): "Import from Chrome…", or "Import from a browser…" with
 * several browsers (1e); none when no browser is installed (1f). Its dialog's identity is given to no project (4f);
 * `onStarted` opens its page.
 */
export function ImportFromChromeButton({ onStarted }: { onStarted: (identity: string) => void }) {
  const found = useChromeBrowsers()
  const [open, setOpen] = useState(false)
  if (!found || !offersImport(found)) return null
  const browsers = installedBrowsers(found) ?? []
  return (
    <span id="setting-chrome-import" className="flex scroll-mt-6 rounded-lg">
      <Button variant="outline" size="sm" aria-haspopup="dialog" onClick={() => setOpen(true)}>
        <BrowserMark browser={browsers.length === 1 ? browsers[0].browser : 'chrome'} className="size-3.5" />
        {importLabel(found)}
      </Button>
      <ChromeImportDialog
        open={open}
        onOpenChange={setOpen}
        onStarted={(identity) => {
          setOpen(false)
          onStarted(identity)
        }}
      />
    </span>
  )
}
