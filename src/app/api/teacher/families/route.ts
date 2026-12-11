import { NextResponse } from 'next/server'
import { z } from 'zod'
import { sql } from 'drizzle-orm'
import { hashSecret, readSession } from '@/server/auth'
import { dayKey } from '@/server/child'
import { db } from '@/server/db'
import { activeDays, children, families, inventory, ledger, pets, users } from '@/server/db/schema'

export const runtime = 'nodejs'

const schema = z.object({
  name: z.string().trim().min(1).max(16),
  avatar: z.string().trim().min(1).max(8).optional(),
  account: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9_@.-]{3,32}$/)
    .optional()
    .or(z.literal('')),
  password: z.string().min(4).max(64),
  initPet: z.boolean().optional(),
})

function isAccountTaken(account: string): boolean {
  const lower = account.toLowerCase()
  const famHit = db
    .select({ id: families.id })
    .from(families)
    .where(sql`lower(${families.code}) = ${lower}`)
    .get()
  if (famHit) return true
  const usrHit = db
    .select({ id: users.id })
    .from(users)
    .where(sql`lower(${users.email}) = ${lower}`)
    .get()
  return !!usrHit
}

function generateMemberAccount(): string {
  for (let i = 1; i < 9999; i++) {
    const candidate = `stu${String(i).padStart(3, '0')}`
    if (!isAccountTaken(candidate)) return candidate
  }
  return `stu${Math.floor(10000 + Math.random() * 89999)}`
}

export async function POST(req: Request) {
  const session = await readSession()
  if (!session) return NextResponse.json({ ok: false }, { status: 401 })
  if (session.role !== 'teacher') return NextResponse.json({ ok: false }, { status: 403 })

  const parsed = schema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ ok: false, error: 'bad-request' }, { status: 400 })

  const account = parsed.data.account ? parsed.data.account.toLowerCase() : generateMemberAccount()
  if (isAccountTaken(account)) {
    return NextResponse.json({ ok: false, error: 'account-taken' }, { status: 409 })
  }

  const familyId = `fam_${crypto.randomUUID().slice(0, 8)}`
  const passwordHash = await hashSecret(parsed.data.password)
  const avatar = parsed.data.avatar || '🐣'
  const now = new Date()

  try {
    db.transaction((tx) => {
      tx.insert(families)
        .values({
          id: familyId,
          classroomId: session.classroomId,
          name: parsed.data.name,
          code: account,
          pinHash: passwordHash,
          pinVersion: 1,
          createdAt: now,
        })
        .run()

      if (parsed.data.initPet) {
        const childId = crypto.randomUUID()
        tx.insert(children)
          .values({
            id: childId,
            classroomId: session.classroomId,
            familyId,
            name: parsed.data.name,
            avatar,
            modelId: 'xueling',
            stars: 6,
            createdAt: now,
          })
          .run()
        tx.insert(pets)
          .values({
            childId,
            personality: 'lively',
            growth: 0,
            seenStage: 0,
            hunger: 70,
            mood: 80,
            clean: 90,
            energy: 90,
            lastTickAt: now,
          })
          .run()
        tx.insert(inventory).values({ childId, itemId: 'cookie', qty: 1 }).run()
        tx.insert(activeDays).values({ childId, day: dayKey(now) }).run()
        tx.insert(ledger)
          .values({
            id: crypto.randomUUID(),
            childId,
            delta: 6,
            kind: 'gift',
            reason: '见面礼',
            at: now,
          })
          .run()
      }
    })
  } catch (err) {
    if (String(err).includes('UNIQUE constraint failed')) {
      return NextResponse.json({ ok: false, error: 'account-taken' }, { status: 409 })
    }
    return NextResponse.json({ ok: false, error: 'server' }, { status: 500 })
  }

  return NextResponse.json({
    ok: true,
    family: { id: familyId, name: parsed.data.name, code: account },
  })
}
