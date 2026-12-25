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
import type { BootstrapData, ClassmatePetCard, ClassroomWallData } from '@/types/api'
import { clamp, PERSONALITY } from '@/data/personalities'
import { growthStage, petVitality } from '@/data/growth'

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

/**
 * 同班同学宠物参观墙（只读数据，严格限制在当前登录用户的 classroomId 内，不暴露任何账号等隐私字段）
 */
export function getClassroomWall(session: Session): ClassroomWallData {
  const classroom = db
    .select()
    .from(classrooms)
    .where(eq(classrooms.id, session.classroomId))
    .get()

  const joined = db
    .select({
      child: children,
      pet: pets,
    })
    .from(children)
    .innerJoin(pets, eq(pets.childId, children.id))
    .where(eq(children.classroomId, session.classroomId))
    .all()

  const ids = joined.map((r) => r.child.id)
  const today = dayKey()

  const placedRows = ids.length
    ? db.select().from(placedItems).where(inArray(placedItems.childId, ids)).all()
    : []
  const todayCheckinRows = ids.length
    ? db
        .select({ childId: checkins.childId })
        .from(checkins)
        .where(and(inArray(checkins.childId, ids), eq(checkins.day, today)))
        .all()
    : []
  const archiveRows = ids.length
    ? db
        .select({ childId: petArchives.childId, growth: petArchives.growth })
        .from(petArchives)
        .where(inArray(petArchives.childId, ids))
        .all()
    : []

  const placedByChild = new Map<string, string[]>()
  for (const r of placedRows) {
    const list = placedByChild.get(r.childId) ?? []
    list.push(r.itemId)
    placedByChild.set(r.childId, list)
  }

  const checkinsByChild = new Map<string, number>()
  for (const r of todayCheckinRows) {
    checkinsByChild.set(r.childId, (checkinsByChild.get(r.childId) ?? 0) + 1)
  }

  const archivesByChild = new Map<string, number>()
  const archiveGrowthByChild = new Map<string, number>()
  for (const r of archiveRows) {
    archivesByChild.set(r.childId, (archivesByChild.get(r.childId) ?? 0) + 1)
    archiveGrowthByChild.set(r.childId, (archiveGrowthByChild.get(r.childId) ?? 0) + r.growth)
  }

  const unsorted = joined.map(({ child, pet }) => {
    const ticked = computeTickedPet(pet).pet
    return {
      id: child.id,
      isMe: session.role === 'parent' && child.familyId === session.familyId,
      rank: 0,
      name: child.name,
      avatar: child.avatar,
      modelId: child.modelId,
      stars: child.stars,
      growth: ticked.growth,
      totalGrowth: ticked.growth + (archiveGrowthByChild.get(child.id) ?? 0),
      stage: growthStage(ticked.growth),
      personality: ticked.personality,
      vitality: petVitality(ticked),
      placed: placedByChild.get(child.id) ?? [],
      todayCheckins: checkinsByChild.get(child.id) ?? 0,
      graduatedCount: archivesByChild.get(child.id) ?? 0,
    } satisfies ClassmatePetCard
  })

  // 按「成长陪伴值」排名（当前 + 已毕业宠物的累计成长），而不是星星余额：
  // 花星星照顾宠物会让排名上升，而不是让「囤星不花」的孩子长期第一
  unsorted.sort(
    (a, b) =>
      b.totalGrowth - a.totalGrowth ||
      b.stars - a.stars ||
      a.name.localeCompare(b.name, 'zh-CN'),
  )

  const peers = unsorted.map((p, idx) => ({
    ...p,
    rank: idx + 1,
  }))

  return {
    ok: true,
    classroom: {
      id: session.classroomId,
      name: classroom?.name ?? '我的班级',
    },
    voice: classroom?.voice ?? true,
    role: session.role,
    peers,
  }
}
