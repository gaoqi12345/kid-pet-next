import { NextResponse } from 'next/server'
import { z } from 'zod'
import { and, eq, inArray, sql } from 'drizzle-orm'
import { readSession } from '@/server/auth'
import { db } from '@/server/db'
import { children, ledger } from '@/server/db/schema'

export const runtime = 'nodejs'

const schema = z
  .object({
    childId: z.string().min(1).optional(),
    childIds: z.array(z.string().min(1)).min(1).max(100).optional(),
    stars: z
      .number()
      .int()
      .min(-100)
      .max(100)
      .refine((n) => n !== 0, 'stars must be non-zero'),
    note: z.string().trim().max(20).optional(),
  })
  .refine((d) => !!d.childId || (d.childIds && d.childIds.length > 0), {
    message: 'childId or childIds required',
  })

export async function POST(req: Request) {
  const session = await readSession()
  if (!session) return NextResponse.json({ ok: false }, { status: 401 })
  if (session.role !== 'teacher') return NextResponse.json({ ok: false }, { status: 403 })

  const parsed = schema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ ok: false, error: 'bad-request' }, { status: 400 })

  const { childId, childIds, stars, note } = parsed.data
  const targetIds = [...new Set(childIds ?? (childId ? [childId] : []))]

  const matched = db
    .select({ id: children.id, stars: children.stars })
    .from(children)
    .where(and(inArray(children.id, targetIds), eq(children.classroomId, session.classroomId)))
    .all()
  if (matched.length !== targetIds.length) {
    return NextResponse.json({ ok: false, error: 'not-found' }, { status: 404 })
  }

  const prefix = stars > 0 ? '老师奖励' : '老师扣回'
  const reason = note ? `${prefix} · ${note}` : prefix
  const now = new Date()

  const updated = db.transaction((tx) => {
    const out: { id: string; stars: number }[] = []
    for (const id of targetIds) {
      const cur = tx
        .select({ stars: children.stars })
        .from(children)
        .where(and(eq(children.id, id), eq(children.classroomId, session.classroomId)))
        .get()
      if (!cur) continue
      const nextStars = Math.max(0, cur.stars + stars)
      const actualDelta = nextStars - cur.stars
      if (actualDelta !== 0) {
        tx.update(children)
          .set({ stars: sql`MAX(0, ${children.stars} + ${actualDelta})` })
          .where(and(eq(children.id, id), eq(children.classroomId, session.classroomId)))
          .run()
        tx.insert(ledger)
          .values({
            id: crypto.randomUUID(),
            childId: id,
            delta: actualDelta,
            kind: 'award',
            reason,
            at: now,
          })
          .run()
      }
      out.push({ id, stars: nextStars })
    }
    return out
  })

  return NextResponse.json({
    ok: true,
    count: targetIds.length,
    stars: targetIds.length === 1 ? updated[0]?.stars : undefined,
    updated,
  })
}
