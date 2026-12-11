interface Bucket {
  count: number
  resetAt: number
}

const DEFAULT_WINDOW_MS = 15 * 60 * 1000
const DEFAULT_MAX_ATTEMPTS = 10

const buckets = new Map<string, Bucket>()

function prune(now: number) {
  if (buckets.size < 500) return
  for (const [k, v] of buckets) {
    if (v.resetAt <= now) buckets.delete(k)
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
  prune(now)
  const existing = buckets.get(key)
  if (!existing || existing.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs })
  } else {
    existing.count += 1
  }
}

export function clearRateLimit(key: string) {
  buckets.delete(key)
}

export function resetAllRateLimits() {
  buckets.clear()
}

export function getClientIp(req: Request): string {
  const fwd = req.headers.get('x-forwarded-for')
  if (fwd) return fwd.split(',')[0].trim()
  return req.headers.get('x-real-ip')?.trim() || 'unknown'
}
