import { cache } from 'react'
import { cookies } from 'next/headers'
import { SignJWT, jwtVerify } from 'jose'
import { compare, hash } from 'bcryptjs'
import { and, eq, sql } from 'drizzle-orm'
import { db } from './db'
import { classrooms, families, users } from './db/schema'

export const SESSION_COOKIE = 'kidpet_session'
export type Role = 'teacher' | 'parent'

export interface Session {
  sub: string
  role: Role
  name: string
  classroomId: string
  familyId?: string
  pinVersion?: number
}

const WEAK_SECRETS = new Set(['', 'dev-secret-change-me', 'change-me-to-a-long-random-string'])
let cachedSecret: Uint8Array | null = null

function getAuthSecret(): Uint8Array {
  if (cachedSecret) return cachedSecret
  const raw = process.env.AUTH_SECRET?.trim() ?? ''
  if (process.env.NODE_ENV === 'production') {
    if (WEAK_SECRETS.has(raw) || raw.length < 16) {
      throw new Error('AUTH_SECRET must be set to a random string of at least 16 characters in production')
    }
  }
  cachedSecret = new TextEncoder().encode(raw || 'dev-secret-change-me')
  return cachedSecret
}

const cookieBaseOptions = () => ({
  httpOnly: true,
  sameSite: 'lax' as const,
  secure: process.env.COOKIE_SECURE === 'true',
  path: '/',
})

export async function hashSecret(value: string) {
  return hash(value, 10)
}

export async function verifySecret(value: string, hashValue: string) {
  return compare(value, hashValue)
}

export async function createSessionToken(session: Session) {
  return new SignJWT({ ...session })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(session.sub)
    .setIssuedAt()
    .setExpirationTime('7d')
    .sign(getAuthSecret())
}

async function readSessionUncached(): Promise<Session | null> {
  const jar = await cookies()
  const token = jar.get(SESSION_COOKIE)?.value
  if (!token) return null
  try {
    const { payload } = await jwtVerify(token, getAuthSecret())
    if (payload.role !== 'teacher' && payload.role !== 'parent') return null
    if (typeof payload.classroomId !== 'string') return null
    const session: Session = {
      sub: String(payload.sub ?? ''),
      role: payload.role,
      name: String(payload.name ?? ''),
      classroomId: payload.classroomId,
      familyId: typeof payload.familyId === 'string' ? payload.familyId : undefined,
      pinVersion: typeof payload.pinVersion === 'number' ? payload.pinVersion : undefined,
    }

    // 数据库重建/换班或老师重置成员密码后，旧 Cookie 直接失效
    if (session.role === 'parent') {
      if (!session.familyId) return null
      const hit = db
        .select({ id: families.id, name: families.name, pinVersion: families.pinVersion })
        .from(families)
        .innerJoin(classrooms, eq(families.classroomId, classrooms.id))
        .where(and(eq(families.id, session.familyId), eq(classrooms.id, session.classroomId)))
        .get()
      if (!hit) return null
      if ((session.pinVersion ?? 1) !== hit.pinVersion) return null
      session.name = hit.name
    } else {
      const hit = db
        .select({ id: users.id, name: users.name })
        .from(users)
        .innerJoin(classrooms, eq(users.classroomId, classrooms.id))
        .where(
          and(
            eq(users.id, session.sub),
            eq(users.role, 'teacher'),
            eq(classrooms.id, session.classroomId),
          ),
        )
        .get()
      if (!hit) return null
      session.name = hit.name
    }

    return session
  } catch {
    return null
  }
}

export const readSession = cache(readSessionUncached)

export async function setSessionCookie(token: string) {
  const jar = await cookies()
  jar.set(SESSION_COOKIE, token, {
    ...cookieBaseOptions(),
    maxAge: 60 * 60 * 24 * 7,
  })
}

export async function clearSessionCookie() {
  const jar = await cookies()
  jar.set(SESSION_COOKIE, '', {
    ...cookieBaseOptions(),
    maxAge: 0,
  })
}

/**
 * 统一账号密码登录：
 * 1. 先匹配老师账号（users.email，不区分大小写）
 * 2. 再匹配班级成员账号（families.code，不区分大小写），自动带出所属班级
 */
export async function loginWithPassword(
  account: string,
  password: string,
): Promise<Session | null> {
  const normalized = account.trim().toLowerCase()
  if (!normalized || !password) return null

  const teacher = db
    .select()
    .from(users)
    .where(and(sql`lower(${users.email}) = ${normalized}`, eq(users.role, 'teacher')))
    .get()
  if (teacher && teacher.classroomId) {
    if (await verifySecret(password, teacher.passwordHash)) {
      return {
        sub: teacher.id,
        role: 'teacher',
        name: teacher.name,
        classroomId: teacher.classroomId,
      }
    }
    return null
  }

  const memberRow = db
    .select({
      family: families,
    })
    .from(families)
    .innerJoin(classrooms, eq(families.classroomId, classrooms.id))
    .where(sql`lower(${families.code}) = ${normalized}`)
    .get()
  if (!memberRow) return null
  if (!(await verifySecret(password, memberRow.family.pinHash))) return null

  return {
    sub: `family:${memberRow.family.id}`,
    role: 'parent',
    name: memberRow.family.name,
    classroomId: memberRow.family.classroomId,
    familyId: memberRow.family.id,
    pinVersion: memberRow.family.pinVersion,
  }
}

export type ChangePasswordResult =
  | { ok: true; session: Session }
  | { ok: false; error: 'not-found' | 'wrong-password' | 'same-password' }

/**
 * 当前登录用户（老师或班级成员）自主修改密码：
 * - 校验原密码
 * - 成员账号递增 pinVersion，使其他已登录设备旧 Cookie 自动失效，并返回新 Session 供本机续期
 */
export async function changeOwnPassword(
  session: Session,
  currentPassword: string,
  newPassword: string,
): Promise<ChangePasswordResult> {
  if (currentPassword === newPassword) {
    return { ok: false, error: 'same-password' }
  }

  if (session.role === 'teacher') {
    const user = db
      .select()
      .from(users)
      .where(and(eq(users.id, session.sub), eq(users.role, 'teacher')))
      .get()
    if (!user) return { ok: false, error: 'not-found' }
    if (!(await verifySecret(currentPassword, user.passwordHash))) {
      return { ok: false, error: 'wrong-password' }
    }
    const nextHash = await hashSecret(newPassword)
    db.update(users).set({ passwordHash: nextHash }).where(eq(users.id, user.id)).run()
    return { ok: true, session }
  }

  if (!session.familyId) return { ok: false, error: 'not-found' }
  const family = db
    .select()
    .from(families)
    .where(and(eq(families.id, session.familyId), eq(families.classroomId, session.classroomId)))
    .get()
  if (!family) return { ok: false, error: 'not-found' }
  if (!(await verifySecret(currentPassword, family.pinHash))) {
    return { ok: false, error: 'wrong-password' }
  }

  const nextHash = await hashSecret(newPassword)
  const nextVersion = family.pinVersion + 1
  db.update(families)
    .set({ pinHash: nextHash, pinVersion: nextVersion })
    .where(eq(families.id, family.id))
    .run()

  return {
    ok: true,
    session: {
      ...session,
      pinVersion: nextVersion,
    },
  }
}
