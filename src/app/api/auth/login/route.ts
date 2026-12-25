import { NextResponse } from 'next/server'
import { z } from 'zod'
import { createSessionToken, loginWithPassword, setSessionCookie } from '@/server/auth'
import { rejectCrossSite } from '@/server/csrf'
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

/** 纯账号维度上限略宽于单 IP，防止轮换/伪造 IP 爆破同一账号，同时容忍同班误输 */
const ACCOUNT_MAX_ATTEMPTS = 15

export async function POST(req: Request) {
  const csrf = rejectCrossSite(req)
  if (csrf) return csrf

  const parsed = schema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ ok: false, error: 'bad-request' }, { status: 400 })

  const { account, password } = parsed.data
  const normalized = account.toLowerCase()
  const ip = getClientIp(req)
  const ipKey = `${ip}|acct:${normalized}`
  const acctKey = `acct:${normalized}`

  const ipLimit = checkRateLimit(ipKey)
  const acctLimit = checkRateLimit(acctKey, ACCOUNT_MAX_ATTEMPTS)
  if (!ipLimit.allowed || !acctLimit.allowed) {
    const retryAfter = Math.max(ipLimit.retryAfterSec, acctLimit.retryAfterSec)
    return NextResponse.json(
      { ok: false, error: 'rate-limited', retryAfter },
      { status: 429, headers: { 'Retry-After': String(retryAfter) } },
    )
  }

  const session = await loginWithPassword(account, password)
  if (!session) {
    recordRateLimitFailure(ipKey)
    recordRateLimitFailure(acctKey)
    return NextResponse.json({ ok: false, error: 'bad-credentials' }, { status: 401 })
  }

  clearRateLimit(ipKey)
  clearRateLimit(acctKey)
  const token = await createSessionToken(session)
  await setSessionCookie(token)
  return NextResponse.json({ ok: true, session })
}
