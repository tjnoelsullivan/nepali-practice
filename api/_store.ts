// A tiny key-value store on Redis (added from the Vercel Marketplace): Upstash over its REST API,
// or any Redis (such as Redis Cloud) over a normal connection when only REDIS_URL is set.
import { createClient } from 'redis'
// Production and preview deployments use separate keys, so testing a preview never touches the real data.

// Vercel names the variables differently depending on how the store was connected (KV_REST_API_URL,
// UPSTASH_REDIS_REST_URL, or either with a custom prefix such as STORAGE_KV_REST_API_URL), so accept any of them.
function findEnv(suffixes: string[], exclude = /READ_ONLY/): string | undefined {
  for (const suffix of suffixes) {
    if (process.env[suffix]) return process.env[suffix]
    const name = Object.keys(process.env).find((k) => k.endsWith('_' + suffix) && !exclude.test(k) && process.env[k])
    if (name) return process.env[name]
  }
  return undefined
}

function conf(): { url: string; token: string } | null {
  const url = findEnv(['KV_REST_API_URL', 'UPSTASH_REDIS_REST_URL', 'REDIS_REST_URL'])
  const token = findEnv(['KV_REST_API_TOKEN', 'UPSTASH_REDIS_REST_TOKEN', 'REDIS_REST_TOKEN'])
  if (url && token) return { url: url.replace(/\/$/, ''), token }
  // Only a connection string (REDIS_URL / KV_URL)? For Upstash it holds the REST host and token too.
  const conn = findEnv(['KV_URL', 'REDIS_URL'])
  if (conn) {
    try {
      const u = new URL(conn)
      if (u.hostname.endsWith('.upstash.io') && u.password) return { url: `https://${u.hostname}`, token: decodeURIComponent(u.password) }
    } catch {
      /* not a URL */
    }
  }
  return null
}

/** Names (never values) of variables that look like storage settings, to explain a setup problem. */
export function storeEnvNames(): string[] {
  return Object.keys(process.env)
    .filter((k) => /KV|REDIS|UPSTASH/.test(k))
    .sort()
}

/** A plain Redis connection string (redis:// or rediss://), used when there is no REST URL and token. */
function tcpUrl(): string | null {
  if (conf()) return null
  const conn = findEnv(['REDIS_URL', 'KV_URL'])
  return conn && /^rediss?:\/\//.test(conn) ? conn : null
}

export const storeConfigured = () => conf() !== null || tcpUrl() !== null

type Tcp = { sendCommand(args: string[]): Promise<unknown> }
let tcp: Promise<Tcp> | null = null
function tcpClient(url: string): Promise<Tcp> {
  // Reused while the function stays warm, so most requests skip the connection setup.
  const p =
    tcp ??
    (async (): Promise<Tcp> => {
      const c = createClient({ url, socket: { connectTimeout: 5000 } })
      c.on('error', (e: unknown) => console.error('redis', e))
      await c.connect()
      return c as unknown as Tcp
    })().catch((e: unknown) => {
      tcp = null
      throw e
    })
  tcp = p
  return p
}

const key = (k: string) => `saathi:${process.env.VERCEL_ENV ?? 'dev'}:${k}`

async function command(args: (string | number)[]): Promise<unknown> {
  const c = conf()
  if (!c) {
    const url = tcpUrl()
    if (!url) throw new Error('store-not-configured')
    const client = await tcpClient(url)
    return client.sendCommand(args.map(String))
  }
  const r = await fetch(c.url, {
    method: 'POST',
    headers: { authorization: `Bearer ${c.token}`, 'content-type': 'application/json' },
    body: JSON.stringify(args),
  })
  if (!r.ok) throw new Error(`store-${r.status}`)
  return ((await r.json()) as { result?: unknown }).result
}

export async function getJson<T>(k: string): Promise<T | null> {
  const v = await command(['GET', key(k)])
  if (typeof v !== 'string') return null
  try {
    return JSON.parse(v) as T
  } catch {
    return null
  }
}

export async function setJson(k: string, value: unknown, ttlSeconds?: number): Promise<void> {
  await command(ttlSeconds ? ['SET', key(k), JSON.stringify(value), 'EX', ttlSeconds] : ['SET', key(k), JSON.stringify(value)])
}

/** Set only if the key is new. Returns false if it already existed (used so a day's email goes out once). */
export async function claim(k: string, ttlSeconds: number): Promise<boolean> {
  return (await command(['SET', key(k), '1', 'NX', 'EX', ttlSeconds])) === 'OK'
}

export async function del(k: string): Promise<void> {
  await command(['DEL', key(k)])
}

/** Set a JSON value only if the key is new (kept 4 days). Returns false if it already existed. */
export async function claimJson(k: string, value: unknown, ttlSeconds = 4 * 86_400): Promise<boolean> {
  return (await command(['SET', key(k), JSON.stringify(value), 'NX', 'EX', ttlSeconds])) === 'OK'
}
