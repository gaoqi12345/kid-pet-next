import { and, count, desc, eq, gte, inArray } from 'drizzle-orm'
import type { Session } from './auth'
import { canAccess, dayKey } from './child'
import { db } from './db'
import { activeDays, checkins, children, habits, ledger } from './db/schema'

export interface ChildReportLedgerEntry {
  id: string
  delta: number
  kind: string
  reason: string
  at: number
}

export interface ChildReport {
  ok: true
  child: { id: string; name: string; avatar: string }
  days: { day: string; label: string; stars: number; count: number }[]
  totalStars: number
  awardStars: number
  totalCheckins: number
  activeDays: number
  /** 连续打卡天数（今天还没打卡时从昨天往前数，不会因为“今天还没来得及”就断掉） */
  streakDays: number
  habits: { id: string; label: string; icon: string; count: number }[]
  /** 最近 20 条星星收支明细（打卡 / 老师奖励 / 购买 / 见面礼…） */
  recentLedger: ChildReportLedgerEntry[]
}

/** 已删除行为项的历史打卡统一归到这一栏，保证“打卡次数”与“行为分布”对得上 */
export const ARCHIVED_HABIT_ID = '__archived__'

const STREAK_LOOKBACK_DAYS = 400

export function computeStreak(checkedDays: Set<string>, now = Date.now()): number {
  let offset = checkedDays.has(dayKey(new Date(now))) ? 0 : 1
  let streak = 0
  while (offset <= STREAK_LOOKBACK_DAYS) {
    const key = dayKey(new Date(now - offset * 86_400_000))
    if (!checkedDays.has(key)) break
    streak += 1
    offset += 1
  }
  return streak
}

export function getChildReport(session: Session, childId: string): ChildReport | null {
  const child = db.select().from(children).where(eq(children.id, childId)).get()
  if (!child || !canAccess(session, child)) return null

  const now = Date.now()
  const days = Array.from({ length: 7 }, (_, i) => dayKey(new Date(now - (6 - i) * 86_400_000)))
  const daySet = new Set(days)

  const rows = db
    .select()
    .from(checkins)
    .where(and(eq(checkins.childId, childId), inArray(checkins.day, days)))
    .all()

  const awardRows = db
    .select()
    .from(ledger)
    .where(
      and(
        eq(ledger.childId, childId),
        eq(ledger.kind, 'award'),
        gte(ledger.at, new Date(now - 8 * 86_400_000)),
      ),
    )
    .all()
    .filter((row) => daySet.has(dayKey(row.at)))

  const byDay = new Map(days.map((day) => [day, { day, label: day.slice(5), stars: 0, count: 0 }]))
  const byHabit = new Map<string, number>()
  for (const row of rows) {
    const d = byDay.get(row.day)
    if (d) {
      d.stars += row.stars
      d.count += 1
    }
    byHabit.set(row.habitId, (byHabit.get(row.habitId) ?? 0) + 1)
  }

  let awardStars = 0
  for (const row of awardRows) {
    awardStars += row.delta
    const d = byDay.get(dayKey(row.at))
    if (d) d.stars += row.delta
  }
  // 老师撤回上周误发的星星时，当天净值可能为负；柱状图与汇总都以 0 为下限
  for (const d of byDay.values()) d.stars = Math.max(0, d.stars)

  const habitRows = db
    .select()
    .from(habits)
    .where(eq(habits.classroomId, child.classroomId))
    .orderBy(habits.sort)
    .all()
  const active = db
    .select({ n: count() })
    .from(activeDays)
    .where(eq(activeDays.childId, childId))
    .get()

  const streakRows = db
    .selectDistinct({ day: checkins.day })
    .from(checkins)
    .where(
      and(
        eq(checkins.childId, childId),
        gte(checkins.day, dayKey(new Date(now - (STREAK_LOOKBACK_DAYS + 1) * 86_400_000))),
      ),
    )
    .all()
  const streakDays = computeStreak(new Set(streakRows.map((r) => r.day)), now)

  const recentLedger = db
    .select()
    .from(ledger)
    .where(eq(ledger.childId, childId))
    .orderBy(desc(ledger.at))
    .limit(20)
    .all()
    .map((r) => ({ id: r.id, delta: r.delta, kind: r.kind, reason: r.reason, at: r.at.getTime() }))

  const checkinStars = rows.reduce((n, r) => n + r.stars, 0)

  const validHabitIds = new Set(habitRows.map((h) => h.id))
  let archivedCount = 0
  for (const [habitId, n] of byHabit) {
    if (!validHabitIds.has(habitId)) archivedCount += n
  }
  const habitList = habitRows.map((h) => ({
    id: h.id,
    label: h.label,
    icon: h.icon,
    count: byHabit.get(h.id) ?? 0,
  }))
  if (archivedCount > 0) {
    habitList.push({ id: ARCHIVED_HABIT_ID, label: '已停用的习惯', icon: '📦', count: archivedCount })
  }

  return {
    ok: true,
    child: { id: child.id, name: child.name, avatar: child.avatar },
    days: [...byDay.values()],
    totalStars: Math.max(0, checkinStars + awardStars),
    awardStars,
    totalCheckins: rows.length,
    activeDays: active?.n ?? 0,
    streakDays,
    habits: habitList,
    recentLedger,
  }
}
