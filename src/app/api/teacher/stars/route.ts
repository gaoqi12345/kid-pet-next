import { NextResponse } from 'next/server'
import { z } from 'zod'
import { and, eq, inArray, sql } from 'drizzle-orm'
import { readSession } from '@/server/auth'
import { rejectCrossSite } from '@/server/csrf'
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
      .refine((n) => n !== 0, 'stars must be non-zero')
      .optional(),
    note: z.string().trim().max(20).optional(),
    /** 撤回某一笔老师发星流水（幂等：同一笔只能撤回一次） */
    undoLedgerId: z.string().min(1).optional(),
  })
  .refine((d) => !!d.undoLedgerId || !!d.childId || (d.childIds && d.childIds.length > 0), {
    message: 'childId or childIds required',
  })
  .refine((d) => !!d.undoLedgerId || d.stars !== undefined, {
    message: 'stars required',
  })

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0]

function undoAward(classroomId: string, undoLedgerId: string) {
  const now = new Date()
  try {
    return db.transaction((tx: Tx) => {
      const original = tx
        .select({
          id: ledger.id,
          childId: ledger.childId,
          delta: ledger.delta,
          kind: ledger.kind,
          refId: ledger.refId,
          classroomId: children.classroomId,
        })
        .from(ledger)
        .innerJoin(children, eq(children.id, ledger.childId))
        .where(eq(ledger.id, undoLedgerId))
        .get()
      if (!original || original.classroomId !== classroomId) {
        return { status: 404, body: { ok: false, error: 'not-found' } } as const
      }
      // 只允许撤回老师的正向发星（不能撤回“撤回”本身，也不能撤回打卡/购买流水）
      if (original.kind !== 'award' || original.delta <= 0 || original.refId) {
        return { status: 400, body: { ok: false, error: 'not-undoable' } } as const
      }
      const done = tx
        .select({ id: ledger.id })
        .from(ledger)
        .where(eq(ledger.refId, undoLedgerId))
        .get()
      if (done) return { status: 409, body: { ok: false, error: 'already-undone' } } as const

      const cur = tx
        .select({ stars: children.stars })
        .from(children)
        .where(eq(children.id, original.childId))
        .get()
      const balance = cur?.stars ?? 0
      if (balance <= 0) {
        return { status: 400, body: { ok: false, error: 'zero-balance' } } as const
      }

      // 孩子已经花掉一部分时，最多扣到 0，并如实记录实际扣回数量
      const actualDelta = -Math.min(balance, original.delta)
      tx.update(children)
        .set({ stars: sql`MAX(0, ${children.stars} + ${actualDelta})` })
        .where(eq(children.id, original.childId))
        .run()
      tx.insert(ledger)
        .values({
          id: crypto.randomUUID(),
          childId: original.childId,
          delta: actualDelta,
          kind: 'award',
          reason: '老师扣回 · 撤销误发',
          refId: undoLedgerId,
          at: now,
        })
        .run()
      const nextStars = balance + actualDelta
      return {
        status: 200,
        body: {
          ok: true,
          count: 1,
          changed: 1,
          stars: nextStars,
          undone: { ledgerId: undoLedgerId, delta: actualDelta, partial: -actualDelta < original.delta },
          updated: [{ id: original.childId, stars: nextStars, delta: actualDelta }],
        },
      } as const
    })
  } catch (error) {
    // 并发双击：ledger_ref_unique 唯一索引兜底
    if (String(error).includes('UNIQUE constraint failed')) {
      return { status: 409, body: { ok: false, error: 'already-undone' } } as const
    }
    throw error
  }
}

export async function POST(req: Request) {
  const csrf = rejectCrossSite(req)
  if (csrf) return csrf
  const session = await readSession()
  if (!session) return NextResponse.json({ ok: false }, { status: 401 })
  if (session.role !== 'teacher') return NextResponse.json({ ok: false }, { status: 403 })

  const parsed = schema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ ok: false, error: 'bad-request' }, { status: 400 })

  const { childId, childIds, note, undoLedgerId } = parsed.data

  if (undoLedgerId) {
    const res = undoAward(session.classroomId, undoLedgerId)
    return NextResponse.json(res.body, { status: res.status })
  }

  const stars = parsed.data.stars!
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
    const out: { id: string; stars: number; delta: number }[] = []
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
      out.push({ id, stars: nextStars, delta: actualDelta })
    }
    return out
  })

  const changed = updated.filter((u) => u.delta !== 0).length
  // 扣回时所有人余额都是 0：没有任何变化，不能给老师“扣回成功”的假提示
  if (changed === 0) {
    return NextResponse.json({ ok: false, error: 'zero-balance', count: targetIds.length, changed, updated }, { status: 400 })
  }

  return NextResponse.json({
    ok: true,
    count: targetIds.length,
    changed,
    stars: targetIds.length === 1 ? updated[0]?.stars : undefined,
    updated,
  })
}
