import { NextResponse } from 'next/server'
import { readSession } from '@/server/auth'
import { getClassroomWall } from '@/server/child'

export const runtime = 'nodejs'

export async function GET() {
  const session = await readSession()
  if (!session) return NextResponse.json({ ok: false }, { status: 401 })
  return NextResponse.json(getClassroomWall(session))
}
