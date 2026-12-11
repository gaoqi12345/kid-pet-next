import { and, count, eq, gte, inArray, like, or } from 'drizzle-orm'
import type { Session } from './auth'
import { canAccess, dayKey } from './child'
import { db } from './db'
import { activeDays, checkins, children, habits, ledger } from './db/schema'

export interface ChildReport {
  ok: true
  child: { id: string; name: string; avatar: string }
  days: { day: string; label: string; stars: number; count: number }[]
  totalStars: number
  awardStars: number
  totalCheckins: number
  activeDays: number
  habits: { id: string; label: string; icon: string; count: number }[]
}

export function getChildReport(session: Session, childId: string): ChildReport | null {
  const child = db.select().from(children).where(eq(children.id, childId)).get()
  if (!child || !canAccess(session, child)) return null

  const days = Array.from({ length: 7 }, (_, i) => dayKey(new Date(Date.now() - (6 - i) * 86_400_000)))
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
        gte(ledger.at, new Date(Date.now() - 8 * 86_400_000)),
        or(eq(ledger.kind, 'award'), like(ledger.reason, '老师奖励%')),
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

  const checkinStars = rows.reduce((n, r) => n + r.stars, 0)

  return {
    ok: true,
    child: { id: child.id, name: child.name, avatar: child.avatar },
    days: [...byDay.values()],
    totalStars: checkinStars + awardStars,
    awardStars,
    totalCheckins: rows.length,
    activeDays: active?.n ?? 0,
    habits: habitRows.map((h) => ({
      id: h.id,
      label: h.label,
      icon: h.icon,
      count: byHabit.get(h.id) ?? 0,
    })),
  }
}
