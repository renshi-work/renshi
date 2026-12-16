# Skills for good UI: apps users create, and Renshi itself

Status: agreed and built, 2026-12-16 (parts 1 to 4; the real mailbox, part 5, is not started). Tickets: DUC-1569 (guidelines, templates, reference files), tested on DUC-1467 (email app).

## Summary

- shadcn's skill is already used in both places: in the repository (`.claude/skills/shadcn`) and inside the `build-app`
  skill users' agents follow. Its copy is close to upstream; what changed since is almost only a new "UI SDK" base we
  do not use.
- What is missing is UX. Our guidance says how an app must look to belong in Renshi. It does not say how to decide what
  a page is for, what comes first, or how to check the result.
- No outside skill fits as it is. The popular ones are made for landing pages and tell the agent to pick its own fonts
  and colours, against our rules. We take the parts that fit from a few of them, into our own files, with credits.
- The email app is the test: built once with today's skill and once with the new one, on the same fake mailbox.

## What we have today

| | Apps users create (`build-app`) | Renshi's own code |
|---|---|---|
| Components | `components.md` and shadcn's rules | shadcn's skill, for Claude Code only: Codex reads `.agents/skills`, where it is missing |
| Look | `design.md`: frame, colour, type, spacing, words, states | `CLAUDE.md` files and ESLint's token rules |
| Templates | `layouts.md`: 8 pages, almost all lists of tickets | none |
| UX method | none | none |
| Check | one screenshot, "hold it against design.md" | `pnpm try` screenshots, no checklist |

### Problems found

1. **The agent cannot do a check we ask for.** The skill says to check "600 px and wide", but `check_app` has no width
   or theme setting: it captures the preview at the size it happens to have on the user's screen (`captureApp`,
   `src/features/apps/main/apps.ts`).
2. **Our rules contradict each other.** `components.md` says to place a search icon in a `relative` wrapper; shadcn's
   rules and our own `layouts.md` use `InputGroup`. shadcn says a `SelectItem` always sits in a `SelectGroup`; recipe 2
   of `layouts.md` does not.
3. **Nothing covers** forms, saving and undo, confirming a deletion, long lists, or keyboard use beyond j / k and Esc.
4. **No template for reading** (a list beside the open item), which is what an email app is.
5. **Noise.** 8,830 of the 16,104 words of shadcn's skill shipped in `build-app` are about its CLI, registries and
   creating design systems, which the skill then tells the agent to skip.
6. `.claude/skills/tech-debt-audit` is a link to a folder that does not exist.

## Outside skills reviewed

Read in their repositories on 2026-12-16, in full or for the parts that concern us. Stars measure popularity, not fit.

| Skill | Stars | Verdict |
|---|---|---|
| shadcn/ui | 131k | **Keep.** Already used; trim what `build-app` ships. |
| Vercel, Web Interface Guidelines | 1.4k | **Use.** The best short checklist: accessibility, focus, forms, long content, state in the URL. Its Title Case rule conflicts with our sentence case. |
| Emil Kowalski, `break-ui` | 66k (whole collection) | **Use.** Feeds a screen realistic worst-case data and lists what breaks, with the cause and fix. |
| Impeccable | 127k | **Take parts.** Its "Operate" guidance (tools, not marketing) and its critique rubric are the best match for us. Whole, it is 53,000 words of references plus a downloaded program and its own project files. |
| Craft (Diego Fernandes) | 0.6k | **Take parts.** The catalogue of states: first use, partly failed, changed while viewing, undo. |
| dashboard-design | 1.5k | **Take parts** for a dashboard template. As is, it makes the agent end its answer with adverts for the author's products. |
| make-interfaces-feel-better | 4.6k | **Repository only, maybe later.** Polish of components, which our apps may not restyle. |
| Anthropic `frontend-design`, Taste, Hallmark | 209k (whole collection), 130k, 71k | **No.** Distinctive websites; asks for new fonts and palettes. Taste also installs a hook that runs a script each time the agent stops. |
| UI/UX Pro Max | 164k | **No.** A database of styles and palettes searched with Python, which users may not have. |

## Plan

### 1. One source for the rules

The design and UX rules live in `build-app`'s references. The repository's skill points at the same files, so an app a
user creates and a screen of Renshi follow the same principles. Renshi's rules win over any outside text.

### 2. Apps users create (`build-app`)

- **Design before code.** A short step: who uses it and for what, what they must see first, the main action, the
  template chosen, the states that apply. The agent says it in a few lines and goes on: no new approval for the user.
- **`references/ux.md`** (new, about 1,200 words): hierarchy, number of choices, forms, saving and undo, errors that say
  what to do, long lists, keyboard, accessibility, words.
- **Templates chosen by the job**, in `layouts.md`: keep the 8 pages and add *read* (list and open item side by side),
  *create or edit* (a form) and *monitor* (a real dashboard). A table at the top says which to use when.
- **`references/review.md`** (new): the check after `check_app`: first glance, worst-case data, states, widths, both
  themes, keyboard. Fix, then check again.
- **`check_app` gets `width` and `theme`**, so that the agent can see what the review asks about.
- Fix the contradictions and ship only shadcn's rules, not its CLI pages.

### 3. Renshi's own code

- **`renshi-ui`** (new skill in `.agents/skills`, linked from `.claude/skills`): used for any change to a screen of
  Renshi or an included app. It points to the shared rules, adds the desktop ones (menus and shortcuts, the native
  browser view, no tooltips on the session bar, three systems), and ends with screenshots from `pnpm try`.
- **Two outside skills, pinned** in `skills-lock.json` with their licence: Vercel's guidelines and `break-ui`. The
  guidelines come from their own MIT repository.
- Move shadcn's skill to `.agents/skills` so that Codex gets it too (`builtin-skills.ts` reads its path: update it).
- Remove the dead `tech-debt-audit` link.

### 4. Test on the email app

1. **A fake mailbox**: about 200 messages with long names, missing subjects, HTML newsletters, long threads,
   attachments, an empty folder and a failing request. No real mail in screenshots, and the same data for every run.
2. **Before and after**: the same request, agent and model, three runs with today's skill and three with the new one
   (one run proves little: results vary).
3. **Score without knowing which is which**, from screenshots at 600, 1,000 and 1,600 px in both themes: first glance,
   main action, layout for reading, states, worst-case data, keyboard, accessibility, belongs in Renshi.
4. **Keep only what helps.** A rule that changes nothing in the result is removed.
5. Repeat on a second kind of app (a dashboard), so the skill does not only learn emails.

### 5. A real mailbox, afterwards

Apps cannot sign in to Gmail or Outlook today. They know keys sent in web requests: there is no OAuth sign-in, and an
app's server code never sees a key's value, so it cannot open an IMAP connection with a password. A Google sign-in would
also need Google's review for access to mail. That is a project of its own and must not hold up the UI work. A service
with an API token could work with what exists (Fastmail offers one, to be verified).

Showing HTML mail safely is also to be designed: `@renshi/ui` has no component for it.

## Decided

1. A user's app always looks like Renshi, also when they ask for another style.
2. The email app reads and writes: reply, send, drafts, archive, star, delete.

Open: which real mailbox comes first.

## Results of the test

Thirteen apps built by the same model (Claude Sonnet 5.5) from the same words, each in the built Renshi on throwaway data
and its own copy of a fake service. Two judges per comparison scored pictures under letters in another order, not knowing
there were two skills; seven marks out of 10 per app. Then the same 12 actions were pressed and typed in each mail app and
the result read in the mailbox.

| | Today's skill | New skill |
|---|---|---|
| Mail, first version (3 apps each) | 4.7 | 6.5 |
| Mail, corrected version (3 new apps, the same 3 old ones) | 5.0 | 7.1 |
| Test-run dashboard (2 apps each) | 5.8 | 6.8 |
| Mail apps where all 12 actions worked | 1 of 3 | 0 of 3, then 3 of 3 |

Few apps and judges of the same maker as the builders: the direction is clear, the decimals are not. One old app lost marks
for a message drawn black on white that only shows when the theme changes while a message is open.

What the test changed:

- **Search lost letters.** `layouts.md`, shipped today, tied the field to the path, and the first new skill had
  copied it: in two of its three apps, "crane" typed fast became "crne". Both now use `useSearchBox`, tried key by key in the built app.
- **Typed addresses were dropped** on Tab in three of six apps: `page-form.md` has a tried field for people.
- **An old app redrew itself without end** between 900 and 1,000 px. Its agent had no way to see that width: `width` found it.
- **A rule of ours made newsletters worse** (shown as flat text): a message with a layout of its own is shown as it was made.
- After the last judging, only rules on Sent rows, newsletters, the reply's place, the form's column and the figures' grid
  changed. They were not put through another round of apps.

## Next

**Let the agent use its app.** All nine mail builders ended with "I could not click or type in it", and both bugs above were
of that kind. `check_app` could take steps (press, type, then a picture). To design first: a press in a preview reaches the
real service with the user's key, so it needs the question `call_app_api` asks before it writes.

## Credits

Adapted text keeps its notice in `NOTICE.md` beside the skills: Vercel (MIT), Emil Kowalski (MIT), Craft (MIT),
Impeccable (Apache-2.0), dashboard-design (MIT).
