import { NextResponse } from 'next/server'
import { readSession } from '@/server/auth'
import { getChildReport } from '@/server/report'

export const runtime = 'nodejs'

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await readSession()
  if (!session) return NextResponse.json({ ok: false }, { status: 401 })
  const { id } = await params

  const report = getChildReport(session, id)
  if (!report) return NextResponse.json({ ok: false, error: 'not-found' }, { status: 404 })
  return NextResponse.json(report)
}
