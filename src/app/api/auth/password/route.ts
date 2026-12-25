import { NextResponse } from 'next/server'
import { z } from 'zod'
import {
  changeOwnPassword,
  createSessionToken,
  readSession,
  setSessionCookie,
} from '@/server/auth'
import { checkRateLimit, clearRateLimit, recordRateLimitFailure } from '@/server/rate-limit'
import { rejectCrossSite } from '@/server/csrf'

export const runtime = 'nodejs'

const schema = z.object({
  currentPassword: z.string().min(1).max(64),
  newPassword: z.string().min(4).max(64),
})

export async function POST(req: Request) {
  const csrf = rejectCrossSite(req)
  if (csrf) return csrf
  const session = await readSession()
  if (!session) return NextResponse.json({ ok: false, error: 'unauthorized' }, { status: 401 })

  const rateKey = `pwd:${session.sub}`
  const limit = checkRateLimit(rateKey, 8)
  if (!limit.allowed) {
    return NextResponse.json(
      { ok: false, error: 'rate-limited', retryAfterSec: limit.retryAfterSec },
      { status: 429 },
    )
  }

  const parsed = schema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ ok: false, error: 'bad-request' }, { status: 400 })
  }

  const res = await changeOwnPassword(
    session,
    parsed.data.currentPassword,
    parsed.data.newPassword,
  )
  if (!res.ok) {
    if (res.error === 'wrong-password') {
      recordRateLimitFailure(rateKey)
    }
    return NextResponse.json(
      { ok: false, error: res.error },
      { status: res.error === 'not-found' ? 404 : 400 },
    )
  }

  clearRateLimit(rateKey)
  const token = await createSessionToken(res.session)
  await setSessionCookie(token)
  return NextResponse.json({ ok: true })
}
