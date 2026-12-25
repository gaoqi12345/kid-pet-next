import { NextResponse } from 'next/server'
import { z } from 'zod'
import { eq, sql } from 'drizzle-orm'
import { hashSecret, readSession } from '@/server/auth'
import { rejectCrossSite } from '@/server/csrf'
import { db } from '@/server/db'
import { families } from '@/server/db/schema'

export const runtime = 'nodejs'

const schema = z.object({
  password: z.string().min(4).max(64).optional(),
  pin: z.string().min(4).max(64).optional(),
})

export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const csrf = rejectCrossSite(req)
  if (csrf) return csrf
  const session = await readSession()
  if (!session) return NextResponse.json({ ok: false }, { status: 401 })
  if (session.role !== 'teacher') return NextResponse.json({ ok: false }, { status: 403 })

  const { id } = await params
  const family = db.select().from(families).where(eq(families.id, id)).get()
  if (!family || family.classroomId !== session.classroomId) {
    return NextResponse.json({ ok: false, error: 'not-found' }, { status: 404 })
  }

  const parsed = schema.safeParse(await req.json().catch(() => null))
  const nextSecret = parsed.success ? (parsed.data.password ?? parsed.data.pin) : null
  if (!nextSecret) return NextResponse.json({ ok: false, error: 'bad-request' }, { status: 400 })

  db.update(families)
    .set({
      pinHash: await hashSecret(nextSecret),
      pinVersion: sql`${families.pinVersion} + 1`,
    })
    .where(eq(families.id, id))
    .run()

  return NextResponse.json({ ok: true })
}
