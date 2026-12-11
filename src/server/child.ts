import { and, count, eq, inArray } from 'drizzle-orm'
import { db } from './db'
import {
  activeDays,
  checkins,
  children,
  classrooms,
  dailyActions,
  habits,
  inventory,
  ownedItems,
  petArchives,
  pets,
  placedItems,
} from './db/schema'
import type { PetRow } from './db/schema'
import type { Session } from './auth'
import type { BootstrapData } from '@/types/api'
import { clamp, PERSONALITY } from '@/data/personalities'
import { growthStage } from '@/data/growth'

const DAY_FORMAT = new Intl.DateTimeFormat('en-CA', {
  timeZone: process.env.APP_TIMEZONE ?? 'Asia/Shanghai',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
})

export function dayKey(date = new Date()) {
  const parts = DAY_FORMAT.formatToParts(date)
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? ''
  return `${get('year')}-${get('month')}-${get('day')}`
}

export function canAccess(session: Session, child: { classroomId: string; familyId: string }) {
  if (session.role === 'teacher') return child.classroomId === session.classroomId
  return child.familyId === session.familyId
}

export function canAccessChildId(session: Session, childId: string): boolean {
  const row = db
    .select({ classroomId: children.classroomId, familyId: children.familyId })
    .from(children)
    .where(eq(children.id, childId))
    .get()
  return !!row && canAccess(session, row)
}

export function computeTickedPet(pet: PetRow, now = Date.now()): { pet: PetRow; changed: boolean } {
  const hours = Math.min(24, Math.max(0, (now - pet.lastTickAt.getTime()) / 3_600_000))
  if (hours < 0.05) return { pet, changed: false }
  const rate = PERSONALITY[pet.personality]
  return {
    changed: true,
    pet: {
      ...pet,
      hunger: Math.round(clamp(pet.hunger - rate.hunger * hours)),
      mood: Math.round(clamp(pet.mood - rate.mood * hours)),
      clean: Math.round(clamp(pet.clean - rate.clean * hours)),
      energy: Math.round(clamp(pet.energy + rate.energyRecover * hours)),
      lastTickAt: new Date(now),
    },
  }
}

export function tickPet(pet: PetRow, now = Date.now(), executor: Pick<typeof db, 'update'> = db): PetRow {
  const { pet: next, changed } = computeTickedPet(pet, now)
  if (!changed) return pet
  executor
    .update(pets)
    .set({
      hunger: next.hunger,
      mood: next.mood,
      clean: next.clean,
      energy: next.energy,
      lastTickAt: next.lastTickAt,
    })
    .where(eq(pets.childId, pet.childId))
    .run()
  return next
}

export function getBootstrapData(session: Session): BootstrapData {
  const rows =
    session.role === 'teacher'
      ? db.select().from(children).where(eq(children.classroomId, session.classroomId)).all()
      : db.select().from(children).where(eq(children.familyId, session.familyId ?? '')).all()

  const ids = rows.map((c) => c.id)
  const petRows = ids.length ? db.select().from(pets).where(inArray(pets.childId, ids)).all() : []
  const petByChild = new Map(petRows.map((p) => [p.childId, computeTickedPet(p).pet]))

  const classroom = db.select().from(classrooms).where(eq(classrooms.id, session.classroomId)).get()
  const habitRows = db
    .select()
    .from(habits)
    .where(eq(habits.classroomId, session.classroomId))
    .orderBy(habits.sort)
    .all()

  const list = rows.map((c) => {
    const pet = petByChild.get(c.id)
    const growth = pet?.growth ?? 0
    return {
      id: c.id,
      name: c.name,
      avatar: c.avatar,
      modelId: c.modelId,
      stars: c.stars,
      growth,
      stage: growthStage(growth),
      hunger: pet?.hunger ?? 0,
      mood: pet?.mood ?? 0,
      clean: pet?.clean ?? 0,
      energy: pet?.energy ?? 0,
    }
  })

  return {
    session: {
      role: session.role,
      name: session.name,
      classroomId: session.classroomId,
      familyId: session.familyId,
    },
    classroom: {
      id: session.classroomId,
      name: classroom?.name ?? '我的班级',
    },
    children: list,
    habits: habitRows,
    voice: classroom?.voice ?? true,
    limits: {
      feed: classroom?.feedLimit ?? 5,
      wash: classroom?.washLimit ?? 1,
      play: classroom?.playLimit ?? 3,
    },
  }
}

export function getChildBundle(session: Session, childId: string) {
  // 合并 children + pets + classrooms 为单次 JOIN；读路径纯内存计算衰减，零 SQLite 写锁竞争
  const core = db
    .select({
      child: children,
      pet: pets,
      classroom: classrooms,
    })
    .from(children)
    .innerJoin(pets, eq(pets.childId, children.id))
    .leftJoin(classrooms, eq(classrooms.id, children.classroomId))
    .where(eq(children.id, childId))
    .get()
  if (!core || !canAccess(session, core.child)) return null

  const { child, classroom } = core
  const pet = computeTickedPet(core.pet).pet

  const habitRows = db
    .select()
    .from(habits)
    .where(eq(habits.classroomId, child.classroomId))
    .orderBy(habits.sort)
    .all()

  const invRows = db.select().from(inventory).where(eq(inventory.childId, childId)).all()
  const ownedRows = db.select().from(ownedItems).where(eq(ownedItems.childId, childId)).all()
  const placedRows = db.select().from(placedItems).where(eq(placedItems.childId, childId)).all()
  const archiveRows = db
    .select()
    .from(petArchives)
    .where(eq(petArchives.childId, childId))
    .orderBy(petArchives.archivedAt)
    .all()
  const today = dayKey()
  const checkinRows = db
    .select()
    .from(checkins)
    .where(and(eq(checkins.childId, childId), eq(checkins.day, today)))
    .all()
  const active = db
    .select({ n: count() })
    .from(activeDays)
    .where(eq(activeDays.childId, childId))
    .get()
  const dailyRows = db
    .select()
    .from(dailyActions)
    .where(and(eq(dailyActions.childId, childId), eq(dailyActions.day, today)))
    .all()
  const daily = { feed: 0, wash: 0, play: 0 }
  for (const row of dailyRows) daily[row.action] = row.count

  const currentStage = growthStage(pet.growth)
  const archivedPets = archiveRows.map((r) => ({
    id: r.id,
    modelId: r.modelId,
    growth: r.growth,
    stage: growthStage(r.growth),
    personality: r.personality,
    archivedAt: r.archivedAt.getTime(),
  }))
  const unlockedStage = Math.max(currentStage, ...archivedPets.map((a) => a.stage))

  return {
    id: child.id,
    classroomId: child.classroomId,
    classroomName: classroom?.name ?? '我的班级',
    familyId: child.familyId,
    name: child.name,
    avatar: child.avatar,
    modelId: child.modelId,
    stars: child.stars,
    pet: {
      personality: pet.personality,
      growth: pet.growth,
      seenStage: pet.seenStage,
      hunger: pet.hunger,
      mood: pet.mood,
      clean: pet.clean,
      energy: pet.energy,
      lastTickAt: pet.lastTickAt.getTime(),
    },
    stage: currentStage,
    unlockedStage,
    habits: habitRows,
    voice: classroom?.voice ?? true,
    limits: {
      feed: classroom?.feedLimit ?? 5,
      wash: classroom?.washLimit ?? 1,
      play: classroom?.playLimit ?? 3,
    },
    inventory: Object.fromEntries(invRows.map((r) => [r.itemId, r.qty])),
    owned: ownedRows.map((r) => r.itemId),
    placed: placedRows.map((r) => r.itemId),
    archivedPets,
    checkinsToday: checkinRows.map((r) => ({ habitId: r.habitId, stars: r.stars, at: r.at.getTime() })),
    activeDays: active?.n ?? 0,
    dailyActions: daily,
  }
}

export type ChildBundle = NonNullable<ReturnType<typeof getChildBundle>>
