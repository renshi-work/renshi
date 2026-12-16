# The code highlighter's grammars and themes

`highlighter.tsx` loads the grammars and themes below from `@shikijs/langs` and `@shikijs/themes` (4.6.0), which package
other projects' work. Shiki's own license is with those packages. A language or theme added there needs its line here.
Projects are named as on GitHub.

| Grammar | Comes from | License |
|---|---|---|
| css | `microsoft/vscode-css`, from `atom/language-css` and `textmate/css.tmbundle` | MIT, TextMate bundle |
| diff | `textmate/diff.tmbundle` | TextMate bundle |
| html | `textmate/html.tmbundle` | TextMate bundle |
| javascript | `microsoft/TypeScript-TmLanguage` and `textmate/javascript.tmbundle` | MIT, TextMate bundle |
| json | `microsoft/vscode-JSON.tmLanguage` | MIT |
| jsx | `microsoft/TypeScript-TmLanguage` | MIT |
| markdown | `microsoft/vscode-markdown-tm-grammar` and `textmate/markdown.tmbundle` | MIT, TextMate bundle |
| python | `MagicStack/MagicPython` | MIT |
| shellscript | `jeff-hykin/better-shell-syntax`, from `atom/language-shellscript` | MIT |
| sql | `microsoft/vscode-mssql` | MIT |
| tsx | `microsoft/TypeScript-TmLanguage` | MIT |
| typescript | `microsoft/TypeScript-TmLanguage` | MIT |
| yaml | `textmate/yaml.tmbundle` | TextMate bundle |

All but yaml reach Shiki through Visual Studio Code (`microsoft/vscode`, MIT).

| Theme | Comes from | License |
|---|---|---|
| github-dark | `primer/github-vscode-theme` | MIT |
| github-light | `primer/github-vscode-theme` | MIT |

## MIT

Copyright (c) 2015 - present Microsoft Corporation (Visual Studio Code)
Copyright (c) Microsoft Corporation (vscode-css, TypeScript-TmLanguage, vscode-JSON.tmLanguage)
Copyright (c) 2016 Microsoft (vscode-mssql)
Copyright (c) Microsoft 2018 (vscode-markdown-tm-grammar)
Copyright (c) 2014 GitHub Inc. (language-css, language-shellscript)
Copyright (c) 2019 Jeff Hykin (better-shell-syntax)
Copyright (c) 2015-present MagicStack Inc. http://magic.io (MagicPython)
Copyright (c) 2020 Primer (github-vscode-theme)

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

## TextMate bundle

Copyright (c) the authors of css.tmbundle, diff.tmbundle, html.tmbundle, javascript.tmbundle, markdown.tmbundle and
yaml.tmbundle

Permission to copy, use, modify, sell and distribute this
software is granted. This software is provided "as is" without
express or implied warranty, and with no claim as to its
suitability for any purpose.
