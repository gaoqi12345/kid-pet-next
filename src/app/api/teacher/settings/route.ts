import { NextResponse } from 'next/server'
import { z } from 'zod'
import { eq } from 'drizzle-orm'
import { readSession } from '@/server/auth'
import { db } from '@/server/db'
import { classrooms } from '@/server/db/schema'

export const runtime = 'nodejs'

const schema = z.object({
  feedLimit: z.number().int().min(0).max(20),
  washLimit: z.number().int().min(0).max(10),
  playLimit: z.number().int().min(0).max(20),
  voice: z.boolean(),
})

function readSettings(classroomId: string) {
  const row = db.select().from(classrooms).where(eq(classrooms.id, classroomId)).get()
  if (!row) return null
  return {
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
  const session = await readSession()
  if (!session) return NextResponse.json({ ok: false }, { status: 401 })
  if (session.role !== 'teacher') return NextResponse.json({ ok: false }, { status: 403 })

  const parsed = schema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ ok: false, error: 'bad-request' }, { status: 400 })

  const body = parsed.data
  db.update(classrooms)
    .set({
      voice: body.voice,
      feedLimit: body.feedLimit,
      washLimit: body.washLimit,
      playLimit: body.playLimit,
    })
    .where(eq(classrooms.id, session.classroomId))
    .run()

  return NextResponse.json({
    ok: true,
    settings: {
      voice: body.voice,
      limits: { feed: body.feedLimit, wash: body.washLimit, play: body.playLimit },
    },
  })
}
