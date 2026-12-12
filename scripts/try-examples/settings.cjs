// pnpm try scripts/try-examples/settings.cjs: a new session gets the fake agent's reply, then Settings → Agents shows
// the agents, a screenshot of each; a video of it all where there is an X display (Linux).
module.exports = async ({ page, shot, video, newSession, openSettings, step }) => {
  await video.start('settings')
  await step('a new session', async () => {
    const composer = await newSession()
    await composer.fill('Hello')
    await composer.press('Enter')
    await page.getByText('A canned reply from the fake agent of pnpm try.').first().waitFor({ timeout: 15_000 })
    await shot('session')
  })
  await step('Settings → Agents', async () => {
    await openSettings('Agents')
    await page.getByText('Claude Code').first().waitFor()
    await shot('settings-agents')
  })
  await video.stop()
}
