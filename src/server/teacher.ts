import { and, desc, eq, gte, inArray } from 'drizzle-orm'
import { db } from './db'
import { checkins, children, classrooms, families, habits, ledger, pets } from './db/schema'
import { dayKey } from './child'
import { growthStage } from '@/data/growth'

export interface TeacherChild {
  id: string
  name: string
  avatar: string
  modelId: string
  stars: number
  growth: number
  stage: number
  familyId: string
  familyCode: string
  weekStars: number
  todayStars: number
  todayCheckins: number
  checkedHabits: string[]
  lastCheckinAt: number | null
}

export interface TeacherFamily {
  id: string
  name: string
  code: string
  childId: string | null
  childName: string | null
  childAvatar: string | null
}

export interface TeacherAwardLog {
  id: string
  childId: string
  childName: string
  childAvatar: string
  delta: number
  reason: string
  at: number
  /** 这一笔发星已经被撤回过（前端显示「已撤回」并禁用按钮） */
  undone: boolean
  /** 这一笔本身就是撤回流水 */
  isUndo: boolean
}

export interface TeacherOverview {
  ok: true
  classroom: { id: string; name: string }
  today: string
  days: string[]
  classWeekStars: number
  children: TeacherChild[]
  families: TeacherFamily[]
  uncheckedIds: string[]
  habits: {
    id: string
    label: string
    icon: string
    stars: number
    maxPerDay: number
  }[]
  recentAwards: TeacherAwardLog[]
}

export function getTeacherOverview(classroomId: string): TeacherOverview {
  const classroomRow = db.select().from(classrooms).where(eq(classrooms.id, classroomId)).get()
  const childRows = db
    .select()
    .from(children)
    .where(eq(children.classroomId, classroomId))
    .all()
  const ids = childRows.map((c) => c.id)

  const petRows = ids.length ? db.select().from(pets).where(inArray(pets.childId, ids)).all() : []
  const familyRows = db
    .select()
    .from(families)
    .where(eq(families.classroomId, classroomId))
    .all()
  const habitRows = db
    .select()
    .from(habits)
    .where(eq(habits.classroomId, classroomId))
    .orderBy(habits.sort)
    .all()

  const days = Array.from({ length: 7 }, (_, i) =>
    dayKey(new Date(Date.now() - (6 - i) * 86_400_000)),
  )
  const today = days[days.length - 1]
  const daySet = new Set(days)

  const checkinRows = ids.length
    ? db
        .select()
        .from(checkins)
        .where(and(inArray(checkins.childId, ids), inArray(checkins.day, days)))
        .all()
    : []

  // 老数据中「老师奖励%」的 other 流水已在 0007 迁移里归一为 kind = 'award'，这里只走 (child_id, kind, at) 索引
  const awardRows = ids.length
    ? db
        .select()
        .from(ledger)
        .where(
          and(
            inArray(ledger.childId, ids),
            eq(ledger.kind, 'award'),
            gte(ledger.at, new Date(Date.now() - 8 * 86_400_000)),
          ),
        )
        .all()
        .filter((row) => daySet.has(dayKey(row.at)))
    : []

  const recentAwardRows = ids.length
    ? db
        .select()
        .from(ledger)
        .where(and(inArray(ledger.childId, ids), eq(ledger.kind, 'award')))
        .orderBy(desc(ledger.at))
        .limit(12)
        .all()
    : []

  const recentIds = recentAwardRows.map((r) => r.id)
  const undoneIds = new Set(
    recentIds.length
      ? db
          .select({ refId: ledger.refId })
          .from(ledger)
          .where(inArray(ledger.refId, recentIds))
          .all()
          .map((r) => r.refId)
          .filter((id): id is string => !!id)
      : [],
  )
  const validHabitIds = new Set(habitRows.map((h) => h.id))

  const petByChild = new Map(petRows.map((p) => [p.childId, p]))
  const familyById = new Map(familyRows.map((f) => [f.id, f]))
  const childById = new Map(childRows.map((c) => [c.id, c]))
  const childByFamily = new Map(childRows.map((c) => [c.familyId, c]))

  const weekStars = new Map<string, number>()
  const todayStars = new Map<string, number>()
  const todayCheckins = new Map<string, number>()
  const todayHabits = new Map<string, Set<string>>()
  const lastCheckin = new Map<string, number>()

  for (const row of checkinRows) {
    weekStars.set(row.childId, (weekStars.get(row.childId) ?? 0) + row.stars)
    if (row.day === today) {
      todayStars.set(row.childId, (todayStars.get(row.childId) ?? 0) + row.stars)
      todayCheckins.set(row.childId, (todayCheckins.get(row.childId) ?? 0) + 1)
      // 只统计仍然有效的行为项，避免删除行为项后出现「今天 8/7 项」
      if (validHabitIds.has(row.habitId)) {
        const set = todayHabits.get(row.childId) ?? new Set<string>()
        set.add(row.habitId)
        todayHabits.set(row.childId, set)
      }
    }
    const at = row.at.getTime()
    if (at > (lastCheckin.get(row.childId) ?? 0)) lastCheckin.set(row.childId, at)
  }

  for (const row of awardRows) {
    weekStars.set(row.childId, (weekStars.get(row.childId) ?? 0) + row.delta)
    if (dayKey(row.at) === today) {
      todayStars.set(row.childId, (todayStars.get(row.childId) ?? 0) + row.delta)
    }
  }

  const list: TeacherChild[] = childRows.map((c) => {
    const pet = petByChild.get(c.id)
    const family = familyById.get(c.familyId)
    const growth = pet?.growth ?? 0
    return {
      id: c.id,
      name: c.name,
      avatar: c.avatar,
      modelId: c.modelId,
      stars: c.stars,
      growth,
      stage: growthStage(growth),
      familyId: c.familyId,
      familyCode: family?.code ?? '',
      // 撤回上周的发星可能让本周净值为负，展示上下限为 0
      weekStars: Math.max(0, weekStars.get(c.id) ?? 0),
      todayStars: Math.max(0, todayStars.get(c.id) ?? 0),
      todayCheckins: todayCheckins.get(c.id) ?? 0,
      checkedHabits: [...(todayHabits.get(c.id) ?? [])],
      lastCheckinAt: lastCheckin.get(c.id) ?? null,
    }
  })

  list.sort((a, b) => b.weekStars - a.weekStars || a.name.localeCompare(b.name, 'zh-CN'))

  return {
    ok: true,
    classroom: {
      id: classroomId,
      name: classroomRow?.name ?? '我的班级',
    },
    today,
    days,
    classWeekStars: list.reduce((n, c) => n + c.weekStars, 0),
    children: list,
    families: familyRows.map((f) => {
      const kid = childByFamily.get(f.id)
      return {
        id: f.id,
        name: f.name,
        code: f.code,
        childId: kid?.id ?? null,
        childName: kid?.name ?? null,
        childAvatar: kid?.avatar ?? null,
      }
    }),
    uncheckedIds: list.filter((c) => c.todayCheckins === 0).map((c) => c.id),
    habits: habitRows.map((h) => ({
      id: h.id,
      label: h.label,
      icon: h.icon,
      stars: h.stars,
      maxPerDay: h.maxPerDay,
    })),
    recentAwards: recentAwardRows.map((r) => {
      const kid = childById.get(r.childId)
      return {
        id: r.id,
        childId: r.childId,
        childName: kid?.name ?? '小朋友',
        childAvatar: kid?.avatar ?? '🐾',
        delta: r.delta,
        reason: r.reason,
        at: r.at.getTime(),
        undone: undoneIds.has(r.id),
        isUndo: !!r.refId,
      }
    }),
  }
}
