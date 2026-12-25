import { NextResponse } from 'next/server'
import { z } from 'zod'
import { eq, sql } from 'drizzle-orm'
import { readSession } from '@/server/auth'
import { rejectCrossSite } from '@/server/csrf'
import { db } from '@/server/db'
import { habits } from '@/server/db/schema'
import { classroomHabitId } from '@/data/habits'

export const runtime = 'nodejs'

const schema = z.object({
  label: z.string().trim().min(1).max(12),
  icon: z.string().trim().min(1).max(16),
  stars: z.number().int().min(1).max(10),
  maxPerDay: z.number().int().min(1).max(10),
})

export async function POST(req: Request) {
  const csrf = rejectCrossSite(req)
  if (csrf) return csrf
  const session = await readSession()
  if (!session) return NextResponse.json({ ok: false }, { status: 401 })
  if (session.role !== 'teacher') return NextResponse.json({ ok: false }, { status: 403 })

  const parsed = schema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ ok: false, error: 'bad-request' }, { status: 400 })

  const maxSortRow = db
    .select({ maxSort: sql<number>`COALESCE(MAX(${habits.sort}), -1)` })
    .from(habits)
    .where(eq(habits.classroomId, session.classroomId))
    .get()
  const sort = (maxSortRow?.maxSort ?? -1) + 1
  const id = classroomHabitId(session.classroomId, crypto.randomUUID().slice(0, 8))

  db.insert(habits)
    .values({
      id,
      classroomId: session.classroomId,
      label: parsed.data.label,
      icon: parsed.data.icon,
      stars: parsed.data.stars,
      maxPerDay: parsed.data.maxPerDay,
      sort,
    })
    .run()

  return NextResponse.json({ ok: true, id })
}
