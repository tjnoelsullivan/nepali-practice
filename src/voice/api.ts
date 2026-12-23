// Calls to the app's own /api functions, with the optional access code.

const CODE_KEY = 'saathi.accessCode'

export function getAccessCode(): string {
  try {
    return localStorage.getItem(CODE_KEY) ?? ''
  } catch {
    return ''
  }
}

export function setAccessCode(code: string) {
  try {
    localStorage.setItem(CODE_KEY, code.trim())
  } catch {
    /* private mode */
  }
}

export class ApiError extends Error {
  status: number
  code: string
  /** The rest of the server's JSON error, if any. */
  detail: Record<string, unknown>
  constructor(status: number, code: string, detail: Record<string, unknown> = {}) {
    super(code)
    this.status = status
    this.code = code
    this.detail = detail
  }
}

export async function api(path: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers)
  const code = getAccessCode()
  if (code) headers.set('x-saathi-code', code)
  const r = await fetch(path, { ...init, headers })
  if (!r.ok) {
    let code = 'http-' + r.status
    let detail: Record<string, unknown> = {}
    try {
      detail = (await r.clone().json()) as Record<string, unknown>
      if (typeof detail.error === 'string') code = detail.error
    } catch {
      /* not json */
    }
    throw new ApiError(r.status, code, detail)
  }
  return r
}

/** A short explanation for the UI when a voice/AI call fails. */
export function explainError(e: unknown): string {
  if (!navigator.onLine) return 'You are offline.'
  if (e instanceof ApiError) {
    if (e.code === 'access-code') return 'Enter your access code in Library > Settings.'
    if (e.code === 'azure-not-configured') return 'Azure Speech keys are not set in Vercel yet.'
    if (e.code === 'azure-busy') return 'The voice service is busy (free tier limit). Wait a minute and try again.'
    if (e.code.startsWith('azure-tts')) return `The voice service returned an error (${e.code.replace('azure-tts-', '')}). Try again in a minute.`
    if (e.code === 'claude-not-configured') return 'The Claude key is not set in Vercel yet.'
    if (e.code === 'too-long') return 'One slide has too much text to turn into sentences. Split that slide in two and try again.'
    if (e.status === 404) return 'Voice needs the deployed app (not available in this preview).'
    return `Server error (${e.code}).`
  }
  return 'Could not reach the server.'
}
