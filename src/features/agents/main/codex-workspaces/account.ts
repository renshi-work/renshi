import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { agentsHost } from '../host'

export interface CodexAccount {
  auth?: 'ChatGPT login' | 'API key'
  email?: string
  plan?: string
  /** The ChatGPT workspace (personal or an organization's) it is signed in to: an id, never shown or logged. */
  workspace?: string
}

interface Claims {
  email?: string
  'https://api.openai.com/auth'?: { chatgpt_plan_type?: string; chatgpt_account_id?: string }
}

function claimsOf(token: string | undefined): Claims {
  const body = token?.split('.')[1]
  try {
    return body ? (JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as Claims) : {}
  } catch {
    return {}
  }
}

/** Where Codex keeps its sign-in, for the processes Renshi starts outside a project. */
const codexHome = () => agentsHost().agentEnv('', undefined, undefined).CODEX_HOME || process.env.CODEX_HOME || join(homedir(), '.codex')

interface AuthFile {
  auth_mode?: string
  OPENAI_API_KEY?: string | null
  tokens?: { id_token?: string; access_token?: string; account_id?: string | null }
}

/** Codex's auth.json, read only: Codex alone writes it. */
const authFile = (): AuthFile => JSON.parse(readFileSync(join(codexHome(), 'auth.json'), 'utf8')) as AuthFile

const signedInWithChatgpt = (file: AuthFile) => (file.auth_mode ? file.auth_mode.toLowerCase().includes('chatgpt') : !!file.tokens?.id_token)

/**
 * The account `codex login` saved: auth.json in CODEX_HOME, its ChatGPT tokens carrying email, plan and workspace. Empty
 * when Codex keeps its sign-in elsewhere (the system's keyring).
 */
export function codexAccount(): CodexAccount {
  try {
    const file = authFile()
    const { tokens } = file
    const id = claimsOf(tokens?.id_token)
    const chatgpt = signedInWithChatgpt(file)
    // After a switch only the access token is of the new workspace: the id token keeps the old one's plan until Codex
    // refreshes it.
    const of = (claims: Claims) => claims['https://api.openai.com/auth']
    const workspace = tokens?.account_id ?? of(id)?.chatgpt_account_id
    const access = of(claimsOf(tokens?.access_token))
    const plan = (access?.chatgpt_account_id === workspace && access?.chatgpt_plan_type) || of(id)?.chatgpt_plan_type
    return {
      auth: chatgpt ? 'ChatGPT login' : file.OPENAI_API_KEY ? 'API key' : undefined,
      email: id.email,
      plan: plan && `${plan.charAt(0).toUpperCase()}${plan.slice(1)}`,
      ...(chatgpt && workspace && { workspace })
    }
  } catch {
    return {}
  }
}

/** Codex's ChatGPT sign-in, to call ChatGPT as Codex does: never logged, sent anywhere else or written. */
export interface CodexChatgptTokens {
  accessToken: string
  /** The Codex workspace picked (`ChatGPT-Account-Id`). */
  accountId: string
}

/** The ChatGPT tokens of auth.json, read again at each call; undefined on an API key or a sign-in kept elsewhere. */
export function codexChatgptTokens(): CodexChatgptTokens | undefined {
  try {
    const file = authFile()
    const accessToken = file.tokens?.access_token
    const accountId = file.tokens?.account_id ?? claimsOf(accessToken)['https://api.openai.com/auth']?.chatgpt_account_id
    return signedInWithChatgpt(file) && accessToken && accountId ? { accessToken, accountId } : undefined
  } catch {
    return undefined
  }
}

/** The workspace Codex itself last said it uses, for a sign-in `codexAccount` cannot read. */
let told: string | undefined

export function noteCodexWorkspace(id: string | undefined) {
  told = id
}

/** The ChatGPT workspace Codex runs in now; undefined on an API key or while not known. */
export function codexWorkspace(): string | undefined {
  const { auth, workspace } = codexAccount()
  return auth ? workspace : told
}
