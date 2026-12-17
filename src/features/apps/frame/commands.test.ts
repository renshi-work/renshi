import { describe, expect, it, vi } from 'vitest'
import type { PageCommandGroup } from '@renshi/app-sdk'
import { parseFrameOp } from '../shared/frame'
import { PageCommands } from './commands'

const press = (key: string, shiftKey = false) => ({ key, shiftKey, metaKey: false, ctrlKey: false, altKey: false })

/** A page's commands with a clock the test moves and the sends done at once (`flush`). */
function page() {
  const sent: unknown[] = []
  const tasks: (() => void)[] = []
  const shortcuts = vi.fn()
  let now = 0
  const commands = new PageCommands(
    (groups) => sent.push(groups),
    shortcuts,
    () => now,
    (task) => void tasks.push(task)
  )
  const flush = () => tasks.splice(0).forEach((t) => t())
  return { commands, sent, flush, shortcuts, wait: (ms: number) => void (now += ms) }
}

const group = (title: string, ...commands: [id: string, keys?: string | string[]][]) =>
  ({ title, commands: commands.map(([id, keys]) => ({ id, label: id, keys, run: vi.fn() })) }) satisfies PageCommandGroup

describe("a page's commands", () => {
  it('go to Renshi without their runs, the latest mounted first, once a task and only when they changed', () => {
    const { commands, sent, flush } = page()
    const layout = commands.slot()
    const conversation = commands.slot()
    commands.set(layout, [group('Mail', ['new', 'c'])])
    commands.set(conversation, [group('This conversation', ['archive', ['E', 'mod+e']], ['reply'])])
    flush()
    expect(sent).toEqual([
      [
        { title: 'This conversation', commands: [{ id: 'archive', label: 'archive', keys: ['e'] }, { id: 'reply', label: 'reply' }] },
        { title: 'Mail', commands: [{ id: 'new', label: 'new', keys: ['c'] }] }
      ]
    ])
    // Declared again as it was (each render): nothing goes.
    commands.set(layout, [group('Mail', ['new', 'c'])])
    flush()
    expect(sent).toHaveLength(1)
    // Unmounted: its groups go.
    commands.drop(conversation)
    flush()
    expect(sent.at(-1)).toEqual([{ title: 'Mail', commands: [{ id: 'new', label: 'new', keys: ['c'] }] }])
  })

  it('go after the current task by default', async () => {
    const send = vi.fn()
    const commands = new PageCommands(send, vi.fn())
    commands.set(commands.slot(), [group('Mail', ['new', 'c'])])
    expect(send).not.toHaveBeenCalled()
    await Promise.resolve()
    expect(send).toHaveBeenCalledOnce()
  })

  it('run by the id Renshi pushes; one gone since does nothing', () => {
    const { commands } = page()
    const mail = group('Mail', ['archive', 'e'])
    commands.set(commands.slot(), [mail])
    expect(commands.run('archive')).toBe(true)
    expect(mail.commands[0].run).toHaveBeenCalledOnce()
    expect(commands.run('gone')).toBe(false)
  })
})

describe("a page's keys", () => {
  it('run the command that has it, shift and all', () => {
    const { commands } = page()
    const mail = group('Mail', ['archive', 'e'], ['unread', 'shift+u'], ['delete', '#'])
    commands.set(commands.slot(), [mail])
    expect(commands.press(press('e'))).toBe(true)
    expect(commands.press(press('u'))).toBe(false)
    expect(commands.press(press('U', true))).toBe(true)
    expect(commands.press(press('#', true))).toBe(true)
    expect(mail.commands.map((c) => (c.run as ReturnType<typeof vi.fn>).mock.calls.length)).toEqual([1, 1, 1])
    expect(commands.press({ ...press('e'), metaKey: true })).toBe(false)
  })

  it('in two steps wait a second for the second; the first is taken meanwhile', () => {
    const { commands, wait } = page()
    const mail = group('Mail', ['inbox', 'g i'], ['starred', 'g s'], ['go', 'g'])
    commands.set(commands.slot(), [mail])
    const [inbox, starred, go] = mail.commands.map((c) => c.run as ReturnType<typeof vi.fn>)
    expect(commands.press(press('g'))).toBe(true)
    wait(900)
    expect(commands.press(press('i'))).toBe(true)
    expect(inbox).toHaveBeenCalledOnce()
    // Too late: the second key is a key of its own (none here).
    commands.press(press('g'))
    wait(1100)
    expect(commands.press(press('s'))).toBe(false)
    expect(starred).not.toHaveBeenCalled()
    // A key that starts a sequence is never its own command.
    expect(go).not.toHaveBeenCalled()
  })

  it('give `?` to Renshi’s sheet on a page with commands, unless one of them has it', () => {
    const { commands, shortcuts } = page()
    expect(commands.press(press('?', true))).toBe(false)
    const slot = commands.slot()
    commands.set(slot, [group('Mail', ['archive', 'e'])])
    expect(commands.press(press('?', true))).toBe(true)
    expect(shortcuts).toHaveBeenCalledOnce()
    const help = group('Help', ['help', '?'])
    commands.set(slot, [help])
    expect(commands.press(press('?', true))).toBe(true)
    expect(help.commands[0].run).toHaveBeenCalledOnce()
    expect(shortcuts).toHaveBeenCalledOnce()
  })

  it('keeps a sequence waiting through Shift, so "g ?" completes', () => {
    const { commands, flush } = page()
    const help = group('Mail', ['help', 'g ?'])
    commands.set(commands.slot(), [help])
    flush()
    expect(commands.press(press('g'))).toBe(true)
    expect(commands.press(press('Shift', true))).toBe(false)
    expect(commands.press(press('?', true))).toBe(true)
    expect(help.commands[0].run).toHaveBeenCalledOnce()
  })

  it('leaves ? to the page when none of its commands has a key', () => {
    const { commands, flush, shortcuts } = page()
    commands.set(commands.slot(), [group('Mail', ['compose'])])
    flush()
    expect(commands.press(press('?', true))).toBe(false)
    expect(shortcuts).not.toHaveBeenCalled()
  })

  it('runs an id declared in two groups in the group named', () => {
    const { commands, flush } = page()
    const one = group('This conversation', ['archive', 'e'])
    const many = group('3 conversations', ['archive'])
    commands.set(commands.slot(), [one, many])
    flush()
    expect(commands.run('archive', '3 conversations')).toBe(true)
    expect(many.commands[0].run).toHaveBeenCalledOnce()
    expect(one.commands[0].run).not.toHaveBeenCalled()
    // A group gone since: the first of that id.
    expect(commands.run('archive', 'Gone')).toBe(true)
    expect(one.commands[0].run).toHaveBeenCalledOnce()
  })

  it('cuts what it sends to what the op takes: one long label loses nothing else', () => {
    const { commands, sent, flush } = page()
    const long = 'Reply to ' + 'x'.repeat(400)
    commands.set(commands.slot(), [{ title: 'Mail', commands: [{ id: 'reply', label: long, run: vi.fn() }, { id: 'x'.repeat(300), label: 'Too long an id', run: vi.fn() }] }])
    flush()
    const [groups] = sent as { commands: { id: string; label: string }[] }[][]
    expect(groups[0].commands).toHaveLength(1)
    expect(groups[0].commands[0].label).toHaveLength(200)
    expect(parseFrameOp({ op: 'commands', groups })).toMatchObject({ ok: true })
  })
})
