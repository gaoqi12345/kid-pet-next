import { NextResponse } from 'next/server'
import { readSession } from '@/server/auth'
import { getChildBundle } from '@/server/child'

export const runtime = 'nodejs'

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await readSession()
  if (!session) return NextResponse.json({ ok: false }, { status: 401 })
  const { id } = await params
  const child = getChildBundle(session, id)
  if (!child) return NextResponse.json({ ok: false, error: 'not-found' }, { status: 404 })
  return NextResponse.json({ ok: true, child })
}
