import { Extension, Node } from '@tiptap/react'
import { PluginKey } from '@tiptap/pm/state'
import { Suggestion, type SuggestionProps } from '@tiptap/suggestion'
import { ignore } from '@/lib/report'

/**
 * Someone (or something) "@" can mention, as its owner's search found them. `@renshi/app-sdk`'s `RichTextMention` has the
 * same shape on purpose: core does not import the SDK, and the kit's RichTextEditor passes an app's straight through.
 */
export interface MentionOption {
  id: string
  label: string
  /** A second, quieter line (an address). */
  detail?: string
}

/** What "@" does in a NoteEditor: its owner searches and writes the mention (an app's `RichTextEditor` `mentions`). */
export interface NoteMentions {
  /** Who matches what follows "@" ('' right after it). A rejection says the search failed. */
  search: (query: string) => Promise<MentionOption[]>
  /** The HTML that replaces "@query" once one is picked. A rejection leaves the text as typed. */
  insert: (option: MentionOption) => string | Promise<string>
  /** The element a mention is in the HTML (`a[data-vss-mention]`): one piece in the editor, written back as it came. */
  selector?: string
}

/** The "@" menu's state: the suggestion's, with why the last search failed. */
export type MentionMenuProps = SuggestionProps<MentionOption, MentionOption> & { failed?: string }

/**
 * A value the editor's extensions read at each use, set again by its owner after each render. Not a ref: an extension
 * is configured during render, where React's rules forbid handing it a function that reads one.
 */
export function createLatest<T>(value: T) {
  let current = value
  return {
    get: () => current,
    set: (next: T) => {
      current = next
    }
  }
}

/** How long "@" waits for the next key before searching. */
const PAUSE = 200

const mentionKey = new PluginKey('mentionCommand')

export interface MentionCommandOptions {
  /** The owner's mentions, read at each use (a new search function needs no new editor). */
  mentions: () => NoteMentions | undefined
  /** The menu opened, its query or items changed (props) or it closed (null). */
  onChange: (props: MentionMenuProps | null) => void
  /** Arrow keys and Enter while the menu is open; true when handled. */
  onKeyDown: (event: KeyboardEvent) => boolean
}

/** "@" opens the people menu, which the editor's React side renders from `onChange`; picking one puts its mention there. */
export const MentionCommand = Extension.create<MentionCommandOptions>({
  name: 'mentionCommand',

  addOptions() {
    return { mentions: () => undefined, onChange: () => {}, onKeyDown: () => false }
  },

  addProseMirrorPlugins() {
    const { options } = this
    let failed: string | undefined
    // While the next search is on its way, the last one's people stay (the plugin empties the list).
    let shown: MentionOption[] = []
    const show = (props: SuggestionProps<MentionOption, MentionOption>) => {
      if (!props.loading) shown = props.items
      options.onChange({ ...props, items: props.loading ? shown : props.items, failed: props.loading ? undefined : failed })
    }
    return [
      Suggestion<MentionOption, MentionOption>({
        editor: this.editor,
        pluginKey: mentionKey,
        char: '@',
        // Not in code, where "@" is just text.
        allow: ({ state, range }) => !!options.mentions() && !state.doc.resolve(range.from).parent.type.spec.code,
        debounce: PAUSE,
        items: async ({ query }) => {
          failed = undefined
          try {
            return (await options.mentions()?.search(query)) ?? []
          } catch (e) {
            failed = e instanceof Error ? e.message : String(e)
            throw e
          }
        },
        // The mention may be asked for (an id to look up): it replaces what "@" holds then, if the menu is still open.
        command: ({ editor, props: option }) => {
          const mentions = options.mentions()
          if (!mentions) return
          Promise.resolve(mentions.insert(option))
            .then((html) => {
              const state = mentionKey.getState(editor.state) as { active: boolean; range: { from: number; to: number } } | undefined
              if (state?.active) editor.chain().focus().insertContentAt(state.range, html).run()
            })
            .catch(ignore)
        },
        floatingUi: { strategy: 'fixed' },
        render: () => ({
          onStart: show,
          onUpdate: show,
          onExit: () => {
            shown = []
            options.onChange(null)
          },
          onKeyDown: ({ event }) => options.onKeyDown(event)
        })
      })
    ]
  }
})

/**
 * A mention (HTML or JSON mode: markdown has no element to keep): the element `selector` finds (an app's own markup), one piece the caret steps over and
 * Backspace removes whole. It keeps the element's tag, attributes and text as written, and gives them back unchanged.
 */
export const MentionNode = Node.create<{ selector: string }>({
  name: 'mention',
  group: 'inline',
  inline: true,
  atom: true,
  selectable: true,
  draggable: false,

  addOptions() {
    return { selector: '' }
  },

  addAttributes() {
    return {
      tag: { default: 'span', rendered: false, parseHTML: (el: HTMLElement) => el.tagName.toLowerCase() },
      attrs: { default: {}, rendered: false, parseHTML: (el: HTMLElement) => Object.fromEntries([...el.attributes].map((a) => [a.name, a.value])) },
      text: { default: '', rendered: false, parseHTML: (el: HTMLElement) => el.textContent ?? '' }
    }
  },

  // Before the link mark's `a[href]`, which would otherwise read it as a plain link.
  parseHTML() {
    return this.options.selector ? [{ tag: this.options.selector, priority: 100 }] : []
  },

  renderHTML({ node }) {
    return [node.attrs.tag as string, node.attrs.attrs as Record<string, string>, node.attrs.text as string]
  },

  renderText({ node }) {
    return node.attrs.text as string
  },

  // In the editor, a name: not a link a click would follow.
  addNodeView() {
    return ({ node }) => {
      const dom = document.createElement('span')
      dom.className = 'note-mention'
      dom.textContent = node.attrs.text as string
      return { dom }
    }
  }
})
