import { NextResponse } from 'next/server'
import { z } from 'zod'
import { and, count, eq } from 'drizzle-orm'
import { readSession } from '@/server/auth'
import { rejectCrossSite } from '@/server/csrf'
import { db } from '@/server/db'
import { habits } from '@/server/db/schema'

export const runtime = 'nodejs'

const schema = z.object({
  label: z.string().trim().min(1).max(12),
  icon: z.string().trim().min(1).max(16),
  stars: z.number().int().min(1).max(10),
  maxPerDay: z.number().int().min(1).max(10),
})

export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const csrf = rejectCrossSite(req)
  if (csrf) return csrf
  const session = await readSession()
  if (!session) return NextResponse.json({ ok: false }, { status: 401 })
  if (session.role !== 'teacher') return NextResponse.json({ ok: false }, { status: 403 })

  const { id } = await params
  const habit = db.select().from(habits).where(eq(habits.id, id)).get()
  if (!habit || habit.classroomId !== session.classroomId) {
    return NextResponse.json({ ok: false, error: 'not-found' }, { status: 404 })
  }

  const parsed = schema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ ok: false, error: 'bad-request' }, { status: 400 })

  db.update(habits)
    .set({
      label: parsed.data.label,
      icon: parsed.data.icon,
      stars: parsed.data.stars,
      maxPerDay: parsed.data.maxPerDay,
    })
    .where(eq(habits.id, id))
    .run()

  return NextResponse.json({ ok: true })
}

export async function DELETE(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const csrf = rejectCrossSite(req)
  if (csrf) return csrf
  const session = await readSession()
  if (!session) return NextResponse.json({ ok: false }, { status: 401 })
  if (session.role !== 'teacher') return NextResponse.json({ ok: false }, { status: 403 })

  const { id } = await params
  const total = db
    .select({ n: count() })
    .from(habits)
    .where(eq(habits.classroomId, session.classroomId))
    .get()
  if ((total?.n ?? 0) <= 1) {
    return NextResponse.json({ ok: false, error: 'last-habit' }, { status: 400 })
  }

  const res = db
    .delete(habits)
    .where(and(eq(habits.id, id), eq(habits.classroomId, session.classroomId)))
    .run()
  if (res.changes === 0) {
    return NextResponse.json({ ok: false, error: 'not-found' }, { status: 404 })
  }
  return NextResponse.json({ ok: true })
}
