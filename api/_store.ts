// A tiny key-value store on Upstash Redis (added from the Vercel Marketplace), over its REST API.
// Production and preview deployments use separate keys, so testing a preview never touches the real data.

function conf(): { url: string; token: string } | null {
  const url = process.env.KV_REST_API_URL ?? process.env.UPSTASH_REDIS_REST_URL
  const token = process.env.KV_REST_API_TOKEN ?? process.env.UPSTASH_REDIS_REST_TOKEN
  return url && token ? { url: url.replace(/\/$/, ''), token } : null
}

export const storeConfigured = () => conf() !== null

const key = (k: string) => `saathi:${process.env.VERCEL_ENV ?? 'dev'}:${k}`

async function command(args: (string | number)[]): Promise<unknown> {
  const c = conf()
  if (!c) throw new Error('store-not-configured')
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
