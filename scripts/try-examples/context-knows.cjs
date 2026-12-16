// pnpm try scripts/try-examples/context-knows.cjs: an agent is told what changed (docs/adr/0010). The project's
// instructions and its environment's URL change while a chat is open: the Context tab lists them as going with the next
// message and still shows what the agent knows; that message carries them, the thread says so, and the tab follows. Then a
// Codex chat of the same session, opened before another change, has its own list.
const assert = require('assert/strict')

const OLD = { url: 'https://old.shop.test', instructions: 'Sign in as the clerk before anything.' }
const NEW = { url: 'https://staging.shop.test', instructions: 'Never pay with a real card.' }
const LAST_URL = 'https://preview.shop.test'

module.exports = async ({ page, shot, newSession, menu, step, prompts, project }) => {
  const apply = (action) => page.evaluate((a) => window.api.settings.apply(a), action)
  const setUrl = (url) => apply({ type: 'environment.save', project, environment: { id: 'default', name: 'Staging', url } })
  const setInstructions = (instructions) => apply({ type: 'project.fields', project, fields: { instructions } })

  const PENDING = /^(1 change goes|\d+ changes go) with your next message$/
  const heading = page.getByRole('heading', { name: PENDING })
  const pending = page.getByRole('list', { name: PENDING }).getByRole('listitem')
  const knows = (text) => page.getByText(text).first().waitFor()
  const knowsNot = async (text) => assert.equal(await page.getByText(text).count(), 0, `the Context tab shows "${text}"`)
  /** The pending rows, once there are some; the heading counts them. */
  const rows = async () => {
    await heading.waitFor()
    const texts = await pending.allInnerTexts()
    assert.ok((await heading.innerText()).startsWith(`${texts.length} change`), `${await heading.innerText()}: ${texts}`)
    return texts.map((t) => t.replace(/\s+/g, ' '))
  }
  const has = (list, ...wanted) => wanted.forEach((w) => assert.ok(list.some((row) => w.test(row)), `no ${w} in ${JSON.stringify(list)}`))

  /** Sends a message in the chat on screen; what its agent was sent, once the reply is there. */
  const send = async (text) => {
    const before = prompts().length
    const replies = page.getByText('A canned reply from the fake agent of pnpm try.')
    const shown = await replies.count()
    const composer = page.getByRole('textbox', { name: 'Message' })
    await composer.fill(text)
    await composer.press('Enter')
    await replies.nth(shown).waitFor({ timeout: 15_000 })
    const sent = prompts().slice(before)
    assert.equal(sent.length, 1, `one message sent, ${sent.length} received`)
    assert.ok(sent[0].text.includes(text), `the agent got: ${sent[0].text}`)
    return sent[0]
  }

  await step('a chat starts on the old settings', async () => {
    await setUrl(OLD.url)
    await setInstructions(OLD.instructions)
    await newSession()
    const sent = await send('Look at the shop')
    assert.equal(sent.agent, 'claude')
    for (const text of Object.values(OLD)) assert.ok(sent.systemAppend?.includes(text), `the briefing has no "${text}"`)
    await menu('Context')
    await page.getByText('What the agent knows now.').waitFor()
    await knows(OLD.instructions)
    assert.equal(await heading.count(), 0, 'nothing is pending yet')
  })

  await step('changes wait for the next message', async () => {
    await setInstructions(NEW.instructions)
    await setUrl(NEW.url)
    await page.getByTitle(NEW.url).waitFor()
    has(await rows(), /^Environment URL https:\/\/staging\.shop\.test/, /^Project instructions$/)
    await knows(OLD.instructions)
    await knowsNot(NEW.instructions)
    await shot('pending')
  })

  await step('the next message carries them', async () => {
    const { text } = await send('And now the cart')
    for (const value of Object.values(NEW)) assert.ok(text.includes(value), `the message has no "${value}": ${text}`)
    await page.getByText(/^Updated for the agent: .*environment URL/i).waitFor()
    await heading.waitFor({ state: 'detached' })
    await knows(NEW.instructions)
    await knowsNot(OLD.instructions)
    await shot('told')
    const again = await send('And the footer')
    assert.ok(!again.text.includes(NEW.url), `told twice: ${again.text}`)
  })

  await step('a Codex chat has its own list', async () => {
    const first = await page.evaluate(async () => {
      const [session] = await window.api.sessions.list()
      await window.api.chats.create(session.id, { provider: 'codex' })
      return session.chats[0].id
    })
    await page.getByText('What the agent will start with.').waitFor()
    assert.equal(await heading.count(), 0, 'nothing is pending before the first message')
    const started = await send('Look at the header')
    assert.equal(started.agent, 'codex')
    assert.ok(started.text.includes(NEW.instructions), 'the first message has no briefing')
    await page.getByText('What the agent knows now.').waitFor()

    await setUrl(LAST_URL)
    has(await rows(), /^Environment URL https:\/\/preview\.shop\.test/)
    await shot('codex-pending')
    const told = await send('And the menu')
    assert.ok(told.text.includes(LAST_URL), `the message has no new URL: ${told.text}`)
    assert.ok(!told.text.includes(NEW.instructions), `the whole briefing was sent again: ${told.text}`)
    await heading.waitFor({ state: 'detached' })

    // The first chat was not told: still on its list.
    await page.evaluate((id) => window.api.chats.activate(id), first)
    has(await rows(), /^Environment URL https:\/\/preview\.shop\.test/)
    await shot('first-chat-still-pending')
  })
}
