import { NextResponse } from 'next/server'
import { z } from 'zod'
import { and, eq, ne, sql } from 'drizzle-orm'
import { hashSecret, readSession } from '@/server/auth'
import { rejectCrossSite } from '@/server/csrf'
import { db } from '@/server/db'
import { children, families, users } from '@/server/db/schema'

export const runtime = 'nodejs'

const patchSchema = z.object({
  name: z.string().trim().min(1).max(16).optional(),
  avatar: z.string().trim().min(1).max(8).optional(),
  account: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9_@.-]{3,32}$/)
    .optional(),
  password: z.string().min(4).max(64).optional().or(z.literal('')),
})

export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const csrf = rejectCrossSite(req)
  if (csrf) return csrf
  const session = await readSession()
  if (!session) return NextResponse.json({ ok: false }, { status: 401 })
  if (session.role !== 'teacher') return NextResponse.json({ ok: false }, { status: 403 })

  const { id } = await params
  const family = db
    .select()
    .from(families)
    .where(and(eq(families.id, id), eq(families.classroomId, session.classroomId)))
    .get()
  if (!family) {
    return NextResponse.json({ ok: false, error: 'not-found' }, { status: 404 })
  }

  const parsed = patchSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ ok: false, error: 'bad-request' }, { status: 400 })

  const { name, avatar, account, password } = parsed.data

  if (account && account.toLowerCase() !== family.code.toLowerCase()) {
    const lower = account.toLowerCase()
    const famHit = db
      .select({ id: families.id })
      .from(families)
      .where(and(eq(families.code, lower), ne(families.id, id)))
      .get()
    const usrHit = db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, lower))
      .get()
    if (famHit || usrHit) {
      return NextResponse.json({ ok: false, error: 'account-taken' }, { status: 409 })
    }
  }

  const passwordHash = password ? await hashSecret(password) : null

  db.transaction((tx) => {
    const famUpdate: Record<string, unknown> = {}
    if (name) famUpdate.name = name
    if (account) famUpdate.code = account.toLowerCase()
    if (passwordHash) {
      famUpdate.pinHash = passwordHash
      famUpdate.pinVersion = sql`${families.pinVersion} + 1`
    }
    if (Object.keys(famUpdate).length > 0) {
      tx.update(families).set(famUpdate).where(eq(families.id, id)).run()
    }

    const childUpdate: Record<string, unknown> = {}
    if (name) childUpdate.name = name.slice(0, 12)
    if (avatar) childUpdate.avatar = avatar
    if (Object.keys(childUpdate).length > 0) {
      tx.update(children)
        .set(childUpdate)
        .where(and(eq(children.familyId, id), eq(children.classroomId, session.classroomId)))
        .run()
    }
  })

  return NextResponse.json({ ok: true })
}

export async function DELETE(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const csrf = rejectCrossSite(req)
  if (csrf) return csrf
  const session = await readSession()
  if (!session) return NextResponse.json({ ok: false }, { status: 401 })
  if (session.role !== 'teacher') return NextResponse.json({ ok: false }, { status: 403 })

  const { id } = await params
  const res = db
    .delete(families)
    .where(and(eq(families.id, id), eq(families.classroomId, session.classroomId)))
    .run()

  if (res.changes === 0) {
    return NextResponse.json({ ok: false, error: 'not-found' }, { status: 404 })
  }
  return NextResponse.json({ ok: true })
}
