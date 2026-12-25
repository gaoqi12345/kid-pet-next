import { NextResponse } from 'next/server'
import { z } from 'zod'
import { eq } from 'drizzle-orm'
import { clearSessionCookie, readSession } from '@/server/auth'
import { rejectCrossSite } from '@/server/csrf'
import { db } from '@/server/db'
import { activeDays, children, inventory, ledger, pets } from '@/server/db/schema'
import { dayKey } from '@/server/child'
import { PET_MODELS } from '@/data/pets'
import { evolutionOf } from '@/data/evolutions'
import { NEW_PET_STATS } from '@/data/growth'
import { randomPersonality } from '@/data/personalities'

export const runtime = 'nodejs'

const schema = z.object({
  name: z.string().trim().min(1).max(12),
  avatar: z.string().trim().min(1).max(8),
  modelId: z.string().trim().min(1),
})

export async function POST(req: Request) {
  const csrf = rejectCrossSite(req)
  if (csrf) return csrf
  const session = await readSession()
  if (!session) {
    await clearSessionCookie()
    return NextResponse.json({ ok: false, error: 'session-expired' }, { status: 401 })
  }
  if (session.role !== 'parent' || !session.familyId) {
    return NextResponse.json({ ok: false, error: 'teacher' }, { status: 403 })
  }

  const existing = db
    .select({ id: children.id })
    .from(children)
    .where(eq(children.familyId, session.familyId))
    .get()
  if (existing) {
    return NextResponse.json({ ok: false, error: 'has-child' }, { status: 409 })
  }

  const parsed = schema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ ok: false, error: 'bad-request' }, { status: 400 })

  const body = parsed.data
  const model = PET_MODELS.find((m) => m.id === body.modelId)
  const evo = evolutionOf(body.modelId)
  if (!model || model.kind !== 'gltf' || (evo && evo.index !== 0)) {
    return NextResponse.json({ ok: false, error: 'bad-model' }, { status: 400 })
  }

  const id = crypto.randomUUID()
  const now = new Date()

  try {
    db.transaction((tx) => {
      tx.insert(children)
        .values({
          id,
          classroomId: session.classroomId,
          familyId: session.familyId!,
          name: body.name,
          avatar: body.avatar,
          modelId: body.modelId,
          stars: 6,
          createdAt: now,
        })
        .run()

      tx.insert(pets)
        .values({
          childId: id,
          personality: randomPersonality(),
          growth: 0,
          seenStage: 0,
          ...NEW_PET_STATS,
          lastTickAt: now,
        })
        .run()

      tx.insert(inventory).values({ childId: id, itemId: 'cookie', qty: 1 }).run()
      tx.insert(activeDays).values({ childId: id, day: dayKey(now) }).run()
      tx.insert(ledger)
        .values({ id: crypto.randomUUID(), childId: id, delta: 6, kind: 'gift', reason: '见面礼', at: now })
        .run()
    })
  } catch (error) {
    // 双击提交/两个标签页同时领养：唯一索引兜底，按“已有小朋友”返回
    if (String(error).includes('UNIQUE constraint failed')) {
      return NextResponse.json({ ok: false, error: 'has-child' }, { status: 409 })
    }
    // 旧 Cookie 指向已删除的家庭（数据库重置/换班）
    if (String(error).includes('FOREIGN KEY constraint failed')) {
      await clearSessionCookie()
      return NextResponse.json({ ok: false, error: 'session-expired' }, { status: 401 })
    }
    console.error('[adopt] failed', error)
    return NextResponse.json({ ok: false, error: 'server' }, { status: 500 })
  }

  return NextResponse.json({ ok: true, id })
}
