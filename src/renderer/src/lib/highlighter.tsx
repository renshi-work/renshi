import * as React from 'react'
import {
  createHighlighterCore,
  type GrammarState,
  type HighlighterCore,
} from 'shiki/core'
import { createJavaScriptRegexEngine } from 'shiki/engine/javascript'

// A token's colors are variables on its own style, so the theme switches live.
export const TOKEN_CLASS = 'text-(--shiki-light) dark:text-(--shiki-dark)'

// Add the languages you need, and where each comes from to highlighter-LICENSE.md. Each one loads the first time it is
// used.
const languages = {
  bash: () => import('shiki/langs/shellscript.mjs'),
  css: () => import('shiki/langs/css.mjs'),
  diff: () => import('shiki/langs/diff.mjs'),
  html: () => import('shiki/langs/html.mjs'),
  javascript: () => import('shiki/langs/javascript.mjs'),
  json: () => import('shiki/langs/json.mjs'),
  jsx: () => import('shiki/langs/jsx.mjs'),
  markdown: () => import('shiki/langs/markdown.mjs'),
  python: () => import('shiki/langs/python.mjs'),
  sql: () => import('shiki/langs/sql.mjs'),
  tsx: () => import('shiki/langs/tsx.mjs'),
  typescript: () => import('shiki/langs/typescript.mjs'),
  yaml: () => import('shiki/langs/yaml.mjs'),
}

const aliases: Record<string, keyof typeof languages> = {
  js: 'javascript',
  md: 'markdown',
  py: 'python',
  sh: 'bash',
  shell: 'bash',
  shellscript: 'bash',
  ts: 'typescript',
  yml: 'yaml',
  zsh: 'bash',
}

let highlighter: Promise<HighlighterCore> | undefined

function getHighlighter() {
  highlighter ??= createHighlighterCore({
    themes: [
      import('shiki/themes/github-light.mjs'),
      import('shiki/themes/github-dark.mjs'),
    ],
    langs: [],
    engine: createJavaScriptRegexEngine({ forgiving: true }),
  })

  return highlighter
}

function getLanguage(language: string) {
  const name = language.toLowerCase()

  if (name === 'ansi') {
    return name
  }

  if (name in languages) {
    return name as keyof typeof languages
  }

  return aliases[name] ?? null
}

// Loads a language and returns a highlighter for it, or null for a language
// that is not listed.
export async function loadHighlighter(language: string) {
  const lang = getLanguage(language)

  if (!lang) {
    return null
  }

  const shiki = await getHighlighter()

  if (lang !== 'ansi' && !shiki.getLoadedLanguages().includes(lang)) {
    await shiki.loadLanguage(languages[lang])
  }

  // One list of tokens per line.
  const tokenize = (code: string, state?: GrammarState) => {
    const tokenizeText = (text: string) =>
      shiki.codeToTokens(text, {
        lang,
        themes: { light: 'github-light', dark: 'github-dark' },
        defaultColor: false,
        grammarState: state,
      }).tokens

    // ANSI has no grammar state, so each line is tokenized on its own and
    // gets the same colors whether it arrives in one piece or streams.
    return lang === 'ansi'
      ? code.split('\n').flatMap((line) => tokenizeText(line))
      : tokenizeText(code)
  }

  return {
    // One line as pieces of text with their style (both themes' colors, as
    // variables), and the grammar state after it: for the code editor, which
    // draws its own lines.
    tokenizeLine(line: string, state?: GrammarState) {
      const tokens = tokenize(line, state)

      return {
        pieces: tokens[0].map((token) => ({
          length: token.content.length,
          style: token.htmlStyle as Record<string, string>,
        })),
        state: shiki.getLastGrammarState(tokens),
      }
    },

    // Returns one React node per line, and the grammar state after the last
    // line. Pass that state back to continue where the code left off.
    highlight(code: string, state?: GrammarState) {
      const tokens = tokenize(code, state)

      return {
        lines: tokens.map((line) =>
          line.map((token, index) => (
            <span
              key={index}
              // eslint-disable-next-line shadcn/no-inline-styles -- The highlighter's theme variables, per token.
              style={token.htmlStyle as React.CSSProperties}
              className={TOKEN_CLASS}
            >
              {token.content}
            </span>
          ))
        ),
        state: shiki.getLastGrammarState(tokens),
      }
    },
  }
}

export type CodeHighlighter = NonNullable<
  Awaited<ReturnType<typeof loadHighlighter>>
>

// Whether what follows two states is highlighted the same way. The stack of
// grammar rules does not depend on the theme, so one theme's is enough.
export function sameGrammarState(
  a: GrammarState | undefined,
  b: GrammarState | undefined
) {
  if (!a || !b) {
    return a === b
  }

  const stack = a.getInternalStack('github-light')
  const other = b.getInternalStack('github-light')

  return !!stack && !!other && stack.equals(other as never)
}
