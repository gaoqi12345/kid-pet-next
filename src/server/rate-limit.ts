interface Bucket {
  count: number
  resetAt: number
}

const DEFAULT_WINDOW_MS = 15 * 60 * 1000
const DEFAULT_MAX_ATTEMPTS = 10
/** 内存桶硬上限：超出时先清过期桶，再按最久未使用（LRU）淘汰，防止伪造海量 IP/账号撑爆内存 */
export const MAX_BUCKETS = 2000

/** Map 的插入顺序即 LRU 顺序：每次读写都把 key 移到末尾 */
const buckets = new Map<string, Bucket>()

function touch(key: string, bucket: Bucket) {
  buckets.delete(key)
  buckets.set(key, bucket)
}

function enforceCap(now: number) {
  if (buckets.size < MAX_BUCKETS) return
  for (const [k, v] of buckets) {
    if (v.resetAt <= now) buckets.delete(k)
  }
  while (buckets.size >= MAX_BUCKETS) {
    const oldest = buckets.keys().next().value
    if (oldest === undefined) break
    buckets.delete(oldest)
  }
}

export function checkRateLimit(
  key: string,
  maxAttempts = DEFAULT_MAX_ATTEMPTS,
  now = Date.now(),
): { allowed: boolean; retryAfterSec: number } {
  const b = buckets.get(key)
  if (!b || b.resetAt <= now) {
    if (b) buckets.delete(key)
    return { allowed: true, retryAfterSec: 0 }
  }
  touch(key, b)
  if (b.count >= maxAttempts) {
    return { allowed: false, retryAfterSec: Math.max(1, Math.ceil((b.resetAt - now) / 1000)) }
  }
  return { allowed: true, retryAfterSec: 0 }
}

export function recordRateLimitFailure(
  key: string,
  windowMs = DEFAULT_WINDOW_MS,
  now = Date.now(),
) {
  const existing = buckets.get(key)
  if (!existing || existing.resetAt <= now) {
    if (existing) buckets.delete(key)
    enforceCap(now)
    buckets.set(key, { count: 1, resetAt: now + windowMs })
  } else {
    existing.count += 1
    touch(key, existing)
  }
}

export function clearRateLimit(key: string) {
  buckets.delete(key)
}

export function resetAllRateLimits() {
  buckets.clear()
}

export function rateLimitBucketCount() {
  return buckets.size
}

/**
 * 取客户端 IP（部署在 Caddy 反代之后）：
 * 1. 优先 X-Real-IP（由反代写入，客户端无法伪造）；
 * 2. 否则取 X-Forwarded-For 从右往左第 TRUSTED_PROXY_HOPS 个（默认 1，即最近一跳可信反代追加的地址）。
 *    最左侧的值可被客户端随意伪造，不能用来做限流键。
 */
export function getClientIp(req: Request): string {
  const real = req.headers.get('x-real-ip')?.trim()
  if (real) return real
  const fwd = req.headers.get('x-forwarded-for')
  if (fwd) {
    const parts = fwd
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
    if (parts.length) {
      const hops = Math.max(1, Number.parseInt(process.env.TRUSTED_PROXY_HOPS ?? '1', 10) || 1)
      return parts[Math.max(0, parts.length - hops)]
    }
  }
  return 'unknown'
}
