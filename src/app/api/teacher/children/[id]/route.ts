import { NextResponse } from 'next/server'
import { z } from 'zod'
import { and, eq } from 'drizzle-orm'
import { readSession } from '@/server/auth'
import { rejectCrossSite } from '@/server/csrf'
import { db } from '@/server/db'
import { children } from '@/server/db/schema'

export const runtime = 'nodejs'

const schema = z.object({
  name: z.string().trim().min(1).max(12),
  avatar: z.string().trim().min(1).max(8),
})

export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const csrf = rejectCrossSite(req)
  if (csrf) return csrf
  const session = await readSession()
  if (!session) return NextResponse.json({ ok: false }, { status: 401 })
  if (session.role !== 'teacher') return NextResponse.json({ ok: false }, { status: 403 })

  const { id } = await params
  const parsed = schema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ ok: false, error: 'bad-request' }, { status: 400 })

  const res = db
    .update(children)
    .set({ name: parsed.data.name, avatar: parsed.data.avatar })
    .where(and(eq(children.id, id), eq(children.classroomId, session.classroomId)))
    .run()

  if (res.changes === 0) {
    return NextResponse.json({ ok: false, error: 'not-found' }, { status: 404 })
  }
  return NextResponse.json({ ok: true })
}
