import { NextResponse } from 'next/server'
import { z } from 'zod'
import { createSessionToken, loginWithPassword, setSessionCookie } from '@/server/auth'
import {
  checkRateLimit,
  clearRateLimit,
  getClientIp,
  recordRateLimitFailure,
} from '@/server/rate-limit'

export const runtime = 'nodejs'

const schema = z.object({
  account: z.string().trim().min(1).max(64),
  password: z.string().min(1).max(64),
})

export async function POST(req: Request) {
  const parsed = schema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ ok: false, error: 'bad-request' }, { status: 400 })

  const { account, password } = parsed.data
  const ip = getClientIp(req)
  const limitKey = `${ip}|acct:${account.toLowerCase()}`

  const limit = checkRateLimit(limitKey)
  if (!limit.allowed) {
    return NextResponse.json(
      { ok: false, error: 'rate-limited', retryAfter: limit.retryAfterSec },
      { status: 429, headers: { 'Retry-After': String(limit.retryAfterSec) } },
    )
  }

  const session = await loginWithPassword(account, password)
  if (!session) {
    recordRateLimitFailure(limitKey)
    return NextResponse.json({ ok: false, error: 'bad-credentials' }, { status: 401 })
  }

  clearRateLimit(limitKey)
  const token = await createSessionToken(session)
  await setSessionCookie(token)
  return NextResponse.json({ ok: true, session })
}
