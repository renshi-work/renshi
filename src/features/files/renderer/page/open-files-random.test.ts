import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { BACKUP_DELAY, createOpenFiles, isEditable, mergedText, type BackedUp, type DiskFile, type FilesAdapter, type OpenFiles } from './open-files'

/*
 * Random days of work: a user who types, saves, switches files, answers conflicts, restores versions, reloads and crashes;
 * an agent and other apps that write and delete the same files; a disk that is slow or fails. After every step, each
 * word the user typed and did not take back is somewhere: on disk, in the window, in a version or in the kept copy.
 * Fixed seeds: a failure names its own, to run alone with its steps.
 */

const SEEDS = 350
const STEPS = 60
const IDS = ['a', 'b', 'c']

function randomOf(seed: number) {
  let at = seed
  return () => {
    at = (at + 0x6d2b79f5) | 0
    let t = Math.imul(at ^ (at >>> 15), 1 | at)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const wordsOf = (text: string) => text.match(/U\d+\./g) ?? []
const agentsWordsOf = (text: string) => text.match(/A\d+/g) ?? []

/** One run; the first thing that went wrong, with the steps that led to it. */
async function run(seed: number, saving: 'auto' | 'manual'): Promise<string | null> {
  const random = randomOf(seed)
  const pick = <T>(list: readonly T[]) => list[Math.floor(random() * list.length)]
  const steps: string[] = []
  const problems: string[] = []
  let count = 0
  let clock = 0

  // ---- what outlives a window: the disk, the versions, the copies of unsaved edits ----
  const disk = new Map<string, { text: string; version: string } | null>()
  const versions = new Map<string, string[]>()
  const copies = new Map<string, BackedUp>()
  const put = (id: string, text: string) => void disk.set(id, { text, version: `v${++count}` })
  for (const id of IDS) {
    put(id, Array.from({ length: 8 }, (_, i) => `l${i}`).join('\n') + '\n')
    versions.set(id, [])
  }
  let failing = 0
  let slow = false

  // ---- what must not be lost ----
  /** The user's words that are not on disk yet, with when they were typed. */
  const typed = new Map(IDS.map((id) => [id, new Map<string, number>()]))
  /** The agent's words the user chose to write over, or deleted themselves. */
  const given = new Set<string>()
  const edited = new Set<string>()

  let window = 0
  const open = (): OpenFiles => {
    const mine = ++window
    const turn = () => new Promise<void>((done) => setTimeout(done, random() < 0.3 ? Math.floor(random() * (slow ? 3000 : 60)) : 0))
    const now = (id: string): DiskFile => {
      const file = disk.get(id)
      return file ? { kind: 'text', text: file.text, version: file.version, size: 1 } : { kind: 'missing' }
    }
    const adapter: FilesAdapter = {
      saving,
      async read(id) {
        await turn()
        if (random() < failing) throw new Error('read')
        const read = now(id)
        await turn()
        return read
      },
      async write(id, text, base) {
        await turn()
        if (random() < failing) throw new Error('write')
        const file = disk.get(id)
        if ((file?.version ?? null) !== base) {
          if (file?.text === text) return { ok: true, version: file.version }
          if (saving === 'auto') versions.get(id)!.push(text)
          const read = now(id)
          await turn()
          return { ok: false, disk: read }
        }
        for (const word of agentsWordsOf(file?.text ?? '')) if (!text.includes(word) && !given.has(`${id} ${word}`)) problems.push(`${word} of the agent in ${id} was written over`)
        put(id, text)
        const { version } = disk.get(id)!
        steps.push(`  (${id} on disk: ${JSON.stringify(text)})`)
        for (const word of wordsOf(text)) typed.get(id)!.delete(word)
        await turn()
        if (random() < failing) throw new Error('the answer was lost')
        return { ok: true, version }
      },
      ...(saving === 'auto' && { keepCopy: async (id: string, text: string) => void versions.get(id)!.push(text) }),
      async backUp(id, edits) {
        if (mine !== window) return
        if (edits) copies.set(id, { id, ...edits })
        else copies.delete(id)
      },
      async backedUp() {
        const all = [...copies.values()]
        await turn()
        return all
      }
    }
    return createOpenFiles(adapter)
  }

  // ---- the window ----
  let files = open()
  let shown = ''
  let leave = () => {}
  /** What the page shows: the text as of the last revision, with what the user typed in it since. */
  let page: { text: string; revision: number } | null = null
  const show = (id: string) => {
    const left = leave
    leave = files.open(id)
    left()
    shown = id
    page = null
  }
  const look = () => {
    const file = files.get(shown)
    if (file?.disk?.kind !== 'text') return null
    if (page?.revision !== file.revision) page = { text: file.text, revision: file.revision }
    return file
  }
  const drop = (id: string) => {
    typed.get(id)!.clear()
    edited.delete(id)
  }
  const startOver = () => {
    files.close()
    files = open()
    leave = () => {}
    show(pick(IDS))
  }
  const pass = async (ms: number) => {
    clock += ms
    await vi.advanceTimersByTimeAsync(ms)
  }

  function type() {
    const file = look()
    if (!file || !isEditable(file, saving)) return
    const before = page!.text
    const lines = before.split('\n')
    const at = Math.floor(random() * lines.length)
    const kind = random()
    const word = `U${++count}.`
    if (kind < 0.75) lines[at] += word
    else if (kind < 0.85) lines.splice(at, 1)
    else lines.splice(at, 0, word)
    const text = lines.join('\n')
    page!.text = text
    for (const old of wordsOf(before)) if (!text.includes(old)) typed.get(shown)!.delete(old)
    for (const old of agentsWordsOf(before)) if (!text.includes(old)) given.add(`${shown} ${old}`)
    if (text.includes(word)) typed.get(shown)!.set(word, clock)
    edited.add(shown)
    steps.push(`type in ${shown}: ${JSON.stringify(text)}`)
    files.edit(shown, random() < 0.5 ? text : () => text)
  }

  function someoneWrites() {
    const id = pick(IDS)
    if (random() < 0.2) disk.set(id, null)
    else {
      const lines = (disk.get(id)?.text ?? 'l0\nl1\n').split('\n')
      lines[Math.floor(random() * lines.length)] += ` A${++count}`
      put(id, lines.join('\n'))
    }
    const by = pick(['agent', 'other'] as const)
    steps.push(`${by} writes ${id}: ${JSON.stringify(disk.get(id)?.text ?? null)}`)
    const at = window
    const tell = (writing: boolean) => at === window && files.changed(id, { by, version: disk.get(id)?.version ?? null, writing })
    setTimeout(() => {
      tell(by === 'agent')
      if (by === 'agent') setTimeout(() => tell(false), 2000)
    }, pick([0, 100, 500]))
  }

  function answerStrip() {
    const file = look()
    if (!file || file.writing) return
    const id = shown
    if (file.deleted) {
      if (random() < 0.6) {
        steps.push(`save ${id} again`)
        void files.saveAgain(id)
      } else {
        steps.push(`close ${id}, deleted`)
        for (const word of agentsWordsOf(file.text)) given.add(`${id} ${word}`)
        drop(id)
        files.discard([id])
      }
    } else if (file.theirs) {
      const kind = random()
      if (kind < 0.4 && mergedText(file) !== null) {
        steps.push(`keep both of ${id}`)
        files.keepBoth(id)
      } else if (kind < 0.75) {
        steps.push(`keep mine of ${id}`)
        if (file.theirs.disk.kind === 'text') for (const word of agentsWordsOf(file.theirs.disk.text)) given.add(`${id} ${word}`)
        files.keepMine(id)
      } else {
        steps.push(`use theirs of ${id}`)
        // Artifacts keep what is dropped as a version: it still has to be found.
        if (saving === 'manual') drop(id)
        files.useTheirs(id)
      }
    }
  }

  function restoreVersion() {
    const id = shown
    files.settle(id)
    if (saving !== 'auto' || !disk.get(id) || !look()) return
    steps.push(`restore a version of ${id}`)
    versions.get(id)!.push(disk.get(id)!.text)
    put(id, 'an old\nversion\n')
    const { text, version } = disk.get(id)!
    files.show(id, { kind: 'text', text, version, size: 1 })
  }

  async function step() {
    const kind = random()
    if (kind < 0.08) {
      const id = pick(IDS)
      steps.push(`open ${id}`)
      show(id)
    } else if (kind < 0.5) type()
    else if (kind < 0.6) {
      const ms = pick([0, 10, 100, 350, 700, 1200, 4000])
      steps.push(`wait ${ms}`)
      await pass(ms)
    } else if (kind < 0.66) {
      steps.push(`save ${shown}`)
      void files.save(shown)
    } else if (kind < 0.8) someoneWrites()
    else if (kind < 0.87) answerStrip()
    else if (kind < 0.9) {
      failing = random() < 0.5 ? 0.4 : 0
      slow = random() < 0.5
      steps.push(`the disk: failing ${failing}, slow ${slow}`)
    } else if (kind < 0.93) {
      steps.push('don’t save')
      for (const id of files.unsaved()) {
        // Typed over again, the dropped text may go, with the agent's words it held.
        for (const word of agentsWordsOf(files.get(id)!.text)) given.add(`${id} ${word}`)
        if (saving === 'manual') drop(id)
      }
      files.discard()
    } else if (kind < 0.95) restoreVersion()
    else if (kind < 0.975) {
      steps.push('reload')
      files.leaving()
      // Nothing of the old window runs after this but what was already sent.
      await Promise.resolve()
      startOver()
    } else {
      steps.push('crash')
      for (const words of typed.values()) for (const [word, at] of words) if (clock - at <= BACKUP_DELAY) words.delete(word)
      startOver()
    }
  }

  function check() {
    const onPage = look() && page!.text
    for (const id of IDS) {
      const file = files.get(id)
      const places = [disk.get(id)?.text, file?.text, id === shown ? onPage : null, copies.get(id)?.text, ...versions.get(id)!]
      for (const word of typed.get(id)!.keys()) if (!places.some((text) => text?.includes(word))) problems.push(`${word} of ${id} is nowhere`)
      if (file?.dirty && !edited.has(id)) problems.push(`${id} is unsaved though nobody edited it`)
    }
    const file = files.get(shown)
    if (file?.disk?.kind === 'text' && !file.dirty && file.text !== onPage) problems.push(`the page of ${shown} does not show its text`)
  }

  show('a')
  for (let i = 0; i < STEPS && !problems.length; i++) {
    await step()
    check()
  }
  if (!problems.length) {
    // Then it is quiet: what is not waiting for an answer is as it is on disk.
    failing = 0
    slow = false
    await pass(10_000)
    for (const id of IDS) files.changed(id, { by: 'other', version: disk.get(id)?.version ?? null })
    await pass(10_000)
    for (const id of IDS) {
      const file = files.get(id)
      if (file?.disk?.kind !== 'text' || file.deleted || file.theirs) continue
      if (!file.dirty && file.text !== disk.get(id)?.text) problems.push(`${id} shows another text than the disk`)
      if (file.dirty && saving === 'auto') problems.push(`${id} was never saved`)
    }
    check()
  }
  files.close()
  vi.clearAllTimers()
  return problems.length ? `seed ${seed}: ${problems[0]}\n${steps.join('\n')}` : null
}

beforeEach(() => void vi.useFakeTimers())
afterEach(() => void vi.useRealTimers())

it.each(['manual', 'auto'] as const)('no word typed is lost, and none of the agent’s written over, where files save by %s', async (saving) => {
  for (let seed = 1; seed <= SEEDS; seed++) expect(await run(seed, saving)).toBeNull()
})
