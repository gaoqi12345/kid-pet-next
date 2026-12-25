import { NextResponse } from 'next/server'
import { clearSessionCookie } from '@/server/auth'
import { rejectCrossSite } from '@/server/csrf'

export const runtime = 'nodejs'

export async function POST(req: Request) {
  const csrf = rejectCrossSite(req)
  if (csrf) return csrf
  await clearSessionCookie()
  return NextResponse.json({ ok: true })
}
