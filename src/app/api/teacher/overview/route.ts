import { NextResponse } from 'next/server'
import { readSession } from '@/server/auth'
import { getTeacherOverview } from '@/server/teacher'

export const runtime = 'nodejs'

export async function GET() {
  const session = await readSession()
  if (!session) return NextResponse.json({ ok: false }, { status: 401 })
  if (session.role !== 'teacher') return NextResponse.json({ ok: false }, { status: 403 })

  return NextResponse.json(getTeacherOverview(session.classroomId))
}
