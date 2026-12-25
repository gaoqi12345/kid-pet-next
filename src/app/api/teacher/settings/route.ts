import { NextResponse } from 'next/server'
import { z } from 'zod'
import { eq } from 'drizzle-orm'
import { readSession } from '@/server/auth'
import { rejectCrossSite } from '@/server/csrf'
import { db } from '@/server/db'
import { classrooms } from '@/server/db/schema'

export const runtime = 'nodejs'

const schema = z
  .object({
    classroomName: z.string().trim().min(1).max(20).optional(),
    feedLimit: z.number().int().min(0).max(20).optional(),
    washLimit: z.number().int().min(0).max(10).optional(),
    playLimit: z.number().int().min(0).max(20).optional(),
    voice: z.boolean().optional(),
  })
  .refine((d) => Object.values(d).some((v) => v !== undefined), {
    message: 'at least one field is required',
  })

function readSettings(classroomId: string) {
  const row = db.select().from(classrooms).where(eq(classrooms.id, classroomId)).get()
  if (!row) return null
  return {
    classroomName: row.name,
    voice: row.voice,
    limits: { feed: row.feedLimit, wash: row.washLimit, play: row.playLimit },
  }
}

export async function GET() {
  const session = await readSession()
  if (!session) return NextResponse.json({ ok: false }, { status: 401 })
  if (session.role !== 'teacher') return NextResponse.json({ ok: false }, { status: 403 })
  const settings = readSettings(session.classroomId)
  if (!settings) return NextResponse.json({ ok: false }, { status: 404 })
  return NextResponse.json({ ok: true, settings })
}

export async function PATCH(req: Request) {
  const csrf = rejectCrossSite(req)
  if (csrf) return csrf
  const session = await readSession()
  if (!session) return NextResponse.json({ ok: false }, { status: 401 })
  if (session.role !== 'teacher') return NextResponse.json({ ok: false }, { status: 403 })

  const parsed = schema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ ok: false, error: 'bad-request' }, { status: 400 })

  const body = parsed.data
  const updates: Partial<typeof classrooms.$inferInsert> = {}
  if (body.classroomName !== undefined) updates.name = body.classroomName
  if (body.voice !== undefined) updates.voice = body.voice
  if (body.feedLimit !== undefined) updates.feedLimit = body.feedLimit
  if (body.washLimit !== undefined) updates.washLimit = body.washLimit
  if (body.playLimit !== undefined) updates.playLimit = body.playLimit

  const res = db
    .update(classrooms)
    .set(updates)
    .where(eq(classrooms.id, session.classroomId))
    .run()
  if (res.changes === 0) {
    return NextResponse.json({ ok: false, error: 'not-found' }, { status: 404 })
  }

  const settings = readSettings(session.classroomId)
  return NextResponse.json({ ok: true, settings })
}
