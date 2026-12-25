import { NextResponse } from 'next/server'
import { sqlite } from '@/server/db'

export const runtime = 'nodejs'

export async function GET() {
  try {
    const row = sqlite.prepare('SELECT 1 AS ok').get() as { ok?: number } | undefined
    if (row?.ok !== 1) throw new Error('unexpected probe result')
    return NextResponse.json(
      { ok: true, db: 'ok' },
      { status: 200, headers: { 'Cache-Control': 'no-store' } },
    )
  } catch {
    return NextResponse.json(
      { ok: false, db: 'error' },
      { status: 503, headers: { 'Cache-Control': 'no-store' } },
    )
  }
}
