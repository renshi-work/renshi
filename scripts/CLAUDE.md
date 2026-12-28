# Scripts

Build, release and check scripts run with plain Node. `pnpm smoke` (`smoke.cjs`) and `pnpm try` (`try.cjs`) launch the
built app the same way (`app-launch.cjs`): a throwaway data folder, fake agent CLIs, Playwright's Electron launch, the app's menu, a close
killed after 5 s.

## Trying a change in the built app: `pnpm try`

`pnpm build`, then `pnpm try path/to/check.cjs [--timeout 120] [--out dir]`. Write the check as a few lines on the kit
rather than a launch script of your own; keep it out of the repository unless asked (`try-examples/settings.cjs` is the
example).

```js
module.exports = async ({ page, shot, video, newSession, openSettings, menu, dump, step }) => {
  await video.start('flow')                      // ffmpeg x11grab of the window; Linux only, a note elsewhere
  await step('send a message', async () => {
    const composer = await newSession()          // the composer of a new session in a throwaway project
    await composer.fill('Hello')
    await composer.press('Enter')
    await page.getByText('A canned reply').first().waitFor()
    await shot('reply')                          // NN-reply.png in the output folder it prints
  })
  await step('Settings → Git', () => openSettings('Git'))
  await menu('Toggle Terminal', 'View')          // a menu command (a key typed into the page skips the menu)
  await video.stop()
}
```

- The app runs at 1440×900 (on the kit's own Xvfb drawn at 2x: screenshots of 2880×1800, as on a Retina Mac; it notes
  when Inter, the closest font to macOS's, is not installed) with fake agent CLIs (`fake-agent.cjs`, first on the PATH
  and set as Settings → executables): Claude Code, Codex and Copilot answer any message with one canned reply, DeepSeek
  fails it. Nothing reaches a real agent.
- `prompts()`: the messages Claude Code and Codex were sent so far, oldest first, `{ agent, text, systemAppend? }`: the text
  as the agent got it, Catch-up notes and briefing included, and what its process was given after Claude Code's own system
  prompt. `try-examples/context-knows.cjs` reads them (an agent told of a settings change).
- To drive the chat's tools (the agent's browser), send Claude Code `try-tools: [{"server":"playwright","tool":
  "browser_navigate","args":{"url":"…"}}, …]`: the fake calls each on the chat's MCP servers (a row each in the chat, as Claude Code's) and replies with their text.
- The user's own MCP servers (the list behind the message box's MCP icon) come from the JSON file `RENSHI_TRY_MCP` names,
  read at each request: write it again in the check to play a sign-in (its keys: the top of `fake-agent.cjs`). Run such a
  check with a throwaway `HOME`, `CLAUDE_CONFIG_DIR`, `CODEX_HOME` and `COPILOT_HOME` (the list reads the agents' files), and
  replace `shell.openExternal` and `shell.openPath` through `app.evaluate`, so nothing opens on the computer.
- To make it ask for something (variables, by their `renshi://settings/…` links), write `try-reply.md` in the session's
  folder (`project`): Claude Code's next answer is its text, once.
- To show tool calls and their results without a server (images, a subagent's, one that takes a while), write
  `try-calls.json` there the same way (its fields: the top of `fake-agent.cjs`; Copilot and Codex show its MCP calls).
  One with a `server` runs on that MCP server of the chat (an app's connector), for Claude Code and Codex;
  `try-listed.log` says what each server listed. An MCP server's pages, for all three: `try-pages.json` (its servers,
  pages and the pages' calls; `try-page-calls.log` lists what they read and ran).
- `models({ codex: { delayMs, error, fullAccess, long }, … })`: how Claude Code, Codex and Copilot answer for their
  models from then on (late, failing in those words, Codex without Full access, a long-named model; `fake-agent.cjs`).
  `module.exports.models` sets it before the app opens. Their models come with descriptions, Codex's levels and Fast too.
- `module.exports.before({ data, project })` runs before the app opens (files it reads at launch). Codex's plugins: the
  fake `app-server` gives `$CODEX_HOME/try-plugins.json` as `plugin/installed` (run with a throwaway `CODEX_HOME`).
- A locator waits 5 s; the run ends after `--timeout` seconds. Either way it saves `failure.png`, prints `dump()` (the
  visible buttons, tabs and fields with their text, aria-label and title: read it before guessing another selector) and
  exits 1. Also `app` (Playwright's ElectronApplication), `project`, `out`.
- On Linux without a DISPLAY it starts its own Xvfb (no `xvfb-run` needed: its 640×480 screen is too small for a
  video). Electron, ffmpeg and Xvfb never outlive the run; never use Playwright's `recordVideo`, it hangs Electron.

## The agents' latest CLIs: `pnpm check:agents`

`pnpm check:agents [claude codex copilot deepseek]` (not part of `pnpm check`) drives each installed CLI with the app's
real runner against a mock model on 127.0.0.1, in a throwaway home: it starts, its models are read (not Copilot's: they
need a sign-in), a message is answered, Renshi's MCP servers connect, a skill an app brings (`testing:set-up`) reaches the model,
the Testing app's tools are listed (loaded up front where the agent can: `always`) and `run_tests` reaches them.

A tool runs, a tool's image arrives, a refused call reads as failed, an app connector's call is matched to its row (by its id, else its
arguments); for Claude Code, Copilot and Codex, a server's page and the whole result are read, and a page's call is asked first.
`RENSHI_<AGENT>_PATH` picks another install; DeepSeek needs the script run with Node.js 24.22.3 or later. No account and no
real model: the CLIs get the mock as their proxy, which refuses (and lists) any other address.

- `pnpm check:agents claude --real-model` asks the person's own model, on their sign-in and account (never in CI), to
  run the tests with nothing planned: whether it finds Testing's tools (still the mock's) by itself.
- The check is `src/features/agents/main/testing/check-agent.ts` (an agent = an entry of `TRIALS`), the model
  `mock-model.ts` beside it. Events the pinned SDK does not declare are a warning; after an SDK update, add its new ones.
- `.github/workflows/nightly-agents.yml` runs it every night on the latest npm versions, a job per agent. A failure opens
  the issue "Latest … breaks Renshi", or updates the open one; close it once fixed. Those jobs run third-party code:
  keep them without secrets, cache or a token that writes.

## The real Playwright: `pnpm check:playwright`

`pnpm check:playwright` (not part of `pnpm check`) runs Playwright on a tiny project through the app's own code: the
list, a pass with the session's variables, a failure with its screenshot, video and trace, a stopped batch that leaves
nothing running. The check is `src/features/tests/main/testing/check-playwright.ts`.

- `@playwright/test` and its headless Chromium (about 100 MB, once) are downloaded into
  `<temporary folder>/renshi-check-playwright-<version>`, kept for the next run; nothing is added to the app.
- `RENSHI_PLAYWRIGHT_VERSION` tries another version, `PLAYWRIGHT_BROWSERS_PATH` uses browsers already on the computer.
