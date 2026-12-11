import { and, count, eq, gte, sql } from 'drizzle-orm'
import { db } from './db'
import {
  activeDays,
  checkins,
  children,
  classrooms,
  dailyActions,
  habits,
  inventory,
  ledger,
  ownedItems,
  petArchives,
  pets,
  placedItems,
} from './db/schema'
import { computeTickedPet, dayKey } from './child'
import { clamp, FEED_ENERGY_GAIN } from '@/data/personalities'
import {
  careGrowthBonus,
  GROWTH_PLAY,
  GROWTH_WASH,
  growthFromFood,
  growthStage,
  SWITCH_MIN_STAGE,
} from '@/data/growth'
import { itemById } from '@/data/items'
import { ALL_MODELS } from '@/data/pets'
import { evolutionOf } from '@/data/evolutions'

export type ActionResult = {
  ok: boolean
  reason?: string
  growth?: number
  bonusGrowth?: number
  stage?: number
  levelUp?: boolean
  stars?: number
}

const uid = () => crypto.randomUUID()

type DailyAction = 'feed' | 'wash' | 'play'
type DailyLimits = Record<DailyAction, number>
type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0]

function loadLimits(tx: Tx, classroomId: string): DailyLimits {
  const classroom = tx.select().from(classrooms).where(eq(classrooms.id, classroomId)).get()
  return {
    feed: classroom?.feedLimit ?? 5,
    wash: classroom?.washLimit ?? 1,
    play: classroom?.playLimit ?? 3,
  }
}

function ensureActiveDay(tx: Tx, childId: string, today = dayKey()) {
  tx.insert(activeDays).values({ childId, day: today }).onConflictDoNothing().run()
}

/** 在事务里检查并累加今日次数；超过上限返回 false */
function bumpDaily(tx: Tx, childId: string, action: DailyAction, limits: DailyLimits, today = dayKey()): boolean {
  const row = tx
    .select()
    .from(dailyActions)
    .where(
      and(
        eq(dailyActions.childId, childId),
        eq(dailyActions.day, today),
        eq(dailyActions.action, action),
      ),
    )
    .get()
  const used = row?.count ?? 0
  if (used >= limits[action]) return false
  if (row) {
    tx.update(dailyActions)
      .set({ count: sql`${dailyActions.count} + 1` })
      .where(
        and(
          eq(dailyActions.childId, childId),
          eq(dailyActions.day, today),
          eq(dailyActions.action, action),
        ),
      )
      .run()
  } else {
    tx.insert(dailyActions).values({ childId, day: today, action, count: 1 }).run()
  }
  return true
}

function loadTickedPet(tx: Tx, childId: string, now = Date.now()) {
  const row = tx.select().from(pets).where(eq(pets.childId, childId)).get()
  return row ? computeTickedPet(row, now).pet : null
}

export function feed(childId: string, itemId: string): ActionResult {
  const item = itemById(itemId)
  if (!item || item.kind !== 'food') return { ok: false, reason: 'bad-item' }

  const gain = growthFromFood(item.effect?.hunger ?? 0)
  const now = Date.now()
  const today = dayKey(new Date(now))

  return db.transaction((tx) => {
    const child = tx.select().from(children).where(eq(children.id, childId)).get()
    if (!child) return { ok: false, reason: 'no-child' }

    const pet = loadTickedPet(tx, childId, now)
    if (!pet) return { ok: false, reason: 'no-pet' }

    const inv = tx
      .select()
      .from(inventory)
      .where(and(eq(inventory.childId, childId), eq(inventory.itemId, itemId)))
      .get()
    if (!inv || inv.qty <= 0) return { ok: false, reason: 'empty' }

    const limits = loadLimits(tx, child.classroomId)
    if (!bumpDaily(tx, childId, 'feed', limits, today)) {
      return { ok: false, reason: 'daily-limit' }
    }

    const invRes = tx
      .update(inventory)
      .set({ qty: sql`${inventory.qty} - 1` })
      .where(
        and(eq(inventory.childId, childId), eq(inventory.itemId, itemId), gte(inventory.qty, 1)),
      )
      .run()
    if (invRes.changes === 0) return { ok: false, reason: 'empty' }

    const before = growthStage(pet.growth)
    const bonusGrowth = careGrowthBonus(pet)
    const growth = pet.growth + gain + bonusGrowth
    const stage = growthStage(growth)

    tx.update(pets)
      .set({
        hunger: clamp(pet.hunger + (item.effect?.hunger ?? 0)),
        mood: clamp(pet.mood + (item.effect?.mood ?? 0)),
        clean: pet.clean,
        energy: clamp(pet.energy + (item.effect?.energy ?? FEED_ENERGY_GAIN)),
        growth,
        lastTickAt: new Date(now),
      })
      .where(eq(pets.childId, childId))
      .run()

    ensureActiveDay(tx, childId, today)
    return { ok: true, growth, bonusGrowth, stage, levelUp: stage > before }
  })
}

export function wash(childId: string): ActionResult {
  const now = Date.now()
  const today = dayKey(new Date(now))

  return db.transaction((tx) => {
    const child = tx.select().from(children).where(eq(children.id, childId)).get()
    if (!child) return { ok: false, reason: 'no-child' }

    const pet = loadTickedPet(tx, childId, now)
    if (!pet) return { ok: false, reason: 'no-pet' }

    const limits = loadLimits(tx, child.classroomId)
    if (!bumpDaily(tx, childId, 'wash', limits, today)) {
      return { ok: false, reason: 'daily-limit' }
    }

    const before = growthStage(pet.growth)
    const bonusGrowth = careGrowthBonus(pet)
    const growth = pet.growth + GROWTH_WASH + bonusGrowth
    const stage = growthStage(growth)

    tx.update(pets)
      .set({
        hunger: pet.hunger,
        clean: clamp(pet.clean + 32),
        mood: clamp(pet.mood + 6),
        energy: clamp(pet.energy - 4),
        growth,
        lastTickAt: new Date(now),
      })
      .where(eq(pets.childId, childId))
      .run()

    ensureActiveDay(tx, childId, today)
    return { ok: true, growth, bonusGrowth, stage, levelUp: stage > before }
  })
}

export function play(childId: string, itemId: string): ActionResult {
  const item = itemById(itemId)
  if (!item || item.kind !== 'toy') return { ok: false, reason: 'no-toy' }

  const now = Date.now()
  const today = dayKey(new Date(now))

  return db.transaction((tx) => {
    const child = tx.select().from(children).where(eq(children.id, childId)).get()
    if (!child) return { ok: false, reason: 'no-child' }

    const pet = loadTickedPet(tx, childId, now)
    if (!pet) return { ok: false, reason: 'no-pet' }
    if (pet.energy < 15) return { ok: false, reason: 'tired' }
    if (pet.hunger < 15) return { ok: false, reason: 'hungry' }

    const inv = tx
      .select()
      .from(inventory)
      .where(and(eq(inventory.childId, childId), eq(inventory.itemId, itemId)))
      .get()
    if (!inv || inv.qty <= 0) return { ok: false, reason: 'no-toy' }

    const limits = loadLimits(tx, child.classroomId)
    if (!bumpDaily(tx, childId, 'play', limits, today)) {
      return { ok: false, reason: 'daily-limit' }
    }

    const invRes = tx
      .update(inventory)
      .set({ qty: sql`${inventory.qty} - 1` })
      .where(
        and(eq(inventory.childId, childId), eq(inventory.itemId, itemId), gte(inventory.qty, 1)),
      )
      .run()
    if (invRes.changes === 0) return { ok: false, reason: 'no-toy' }

    const before = growthStage(pet.growth)
    const bonusGrowth = careGrowthBonus(pet)
    const growth = pet.growth + GROWTH_PLAY + bonusGrowth
    const stage = growthStage(growth)

    tx.update(pets)
      .set({
        mood: clamp(pet.mood + (item.effect?.mood ?? 18)),
        energy: clamp(pet.energy + (item.effect?.energy ?? -10)),
        hunger: clamp(pet.hunger - 4),
        clean: clamp(pet.clean - 5),
        growth,
        lastTickAt: new Date(now),
      })
      .where(eq(pets.childId, childId))
      .run()

    ensureActiveDay(tx, childId, today)
    return { ok: true, growth, bonusGrowth, stage, levelUp: stage > before }
  })
}

export function checkIn(childId: string, habitId: string): ActionResult {
  const now = new Date()
  const today = dayKey(now)

  return db.transaction((tx) => {
    const child = tx.select().from(children).where(eq(children.id, childId)).get()
    if (!child) return { ok: false, reason: 'no-child' }

    const habit = tx
      .select()
      .from(habits)
      .where(and(eq(habits.id, habitId), eq(habits.classroomId, child.classroomId)))
      .get()
    if (!habit) return { ok: false, reason: 'no-habit' }

    const same = tx
      .select({ n: count() })
      .from(checkins)
      .where(and(eq(checkins.childId, childId), eq(checkins.habitId, habitId), eq(checkins.day, today)))
      .get()
    if ((same?.n ?? 0) >= habit.maxPerDay) return { ok: false, reason: 'habit-full' }

    tx.insert(checkins)
      .values({
        id: uid(),
        childId,
        habitId,
        stars: habit.stars,
        day: today,
        at: now,
      })
      .run()
    tx.update(children)
      .set({ stars: sql`${children.stars} + ${habit.stars}` })
      .where(eq(children.id, childId))
      .run()
    tx.insert(ledger)
      .values({
        id: uid(),
        childId,
        delta: habit.stars,
        kind: 'checkin',
        reason: habit.label,
        at: now,
      })
      .run()
    ensureActiveDay(tx, childId, today)

    return { ok: true, stars: habit.stars }
  })
}

export function buy(childId: string, itemId: string): ActionResult {
  const item = itemById(itemId)
  if (!item) return { ok: false, reason: 'no-item' }

  const consumable = item.kind === 'food' || item.kind === 'toy'
  const now = new Date()
  const today = dayKey(now)

  return db.transaction((tx) => {
    const child = tx.select().from(children).where(eq(children.id, childId)).get()
    if (!child) return { ok: false, reason: 'no-child' }

    const pet = tx.select().from(pets).where(eq(pets.childId, childId)).get()
    const archives = tx
      .select({ growth: petArchives.growth })
      .from(petArchives)
      .where(eq(petArchives.childId, childId))
      .all()
    const unlockedStage = Math.max(
      growthStage(pet?.growth ?? 0),
      ...archives.map((a) => growthStage(a.growth)),
    )
    if (item.minStage != null && unlockedStage < item.minStage) return { ok: false, reason: 'locked' }

    if (!consumable) {
      const owned = tx
        .select()
        .from(ownedItems)
        .where(and(eq(ownedItems.childId, childId), eq(ownedItems.itemId, itemId)))
        .get()
      if (owned) return { ok: false, reason: 'owned' }
    }

    const debit = tx
      .update(children)
      .set({ stars: sql`${children.stars} - ${item.price}` })
      .where(and(eq(children.id, childId), gte(children.stars, item.price)))
      .run()
    if (debit.changes === 0) return { ok: false, reason: 'poor' }

    if (consumable) {
      const inv = tx
        .select()
        .from(inventory)
        .where(and(eq(inventory.childId, childId), eq(inventory.itemId, itemId)))
        .get()
      if (inv) {
        tx.update(inventory)
          .set({ qty: sql`${inventory.qty} + 1` })
          .where(and(eq(inventory.childId, childId), eq(inventory.itemId, itemId)))
          .run()
      } else {
        tx.insert(inventory).values({ childId, itemId, qty: 1 }).run()
      }
    } else {
      tx.insert(ownedItems).values({ childId, itemId }).run()
    }

    tx.insert(ledger)
      .values({
        id: uid(),
        childId,
        delta: -item.price,
        kind: 'buy',
        reason: `购买 ${item.name}`,
        at: now,
      })
      .run()
    ensureActiveDay(tx, childId, today)

    const updated = tx
      .select({ stars: children.stars })
      .from(children)
      .where(eq(children.id, childId))
      .get()
    return { ok: true, stars: updated?.stars ?? child.stars - item.price }
  })
}

export function toggleDecor(childId: string, itemId: string): ActionResult {
  const item = itemById(itemId)
  if (!item || item.kind !== 'decor') return { ok: false, reason: 'no-item' }

  return db.transaction((tx) => {
    const child = tx.select({ id: children.id }).from(children).where(eq(children.id, childId)).get()
    if (!child) return { ok: false, reason: 'no-child' }

    const owned = tx
      .select()
      .from(ownedItems)
      .where(and(eq(ownedItems.childId, childId), eq(ownedItems.itemId, itemId)))
      .get()
    if (!owned) return { ok: false, reason: 'not-owned' }

    const placed = tx
      .select()
      .from(placedItems)
      .where(and(eq(placedItems.childId, childId), eq(placedItems.itemId, itemId)))
      .get()

    if (placed) {
      tx.delete(placedItems)
        .where(and(eq(placedItems.childId, childId), eq(placedItems.itemId, itemId)))
        .run()
    } else {
      tx.insert(placedItems).values({ childId, itemId }).run()
    }
    return { ok: true }
  })
}

export function setModel(childId: string, modelId: string): ActionResult {
  const model = ALL_MODELS.find((m) => m.id === modelId)
  if (!model || model.kind !== 'gltf') return { ok: false, reason: 'bad-model' }
  // 只允许选幼年体，不能直接指定进化后的形态
  const nextInfo = evolutionOf(modelId)
  if (nextInfo && nextInfo.index !== 0) return { ok: false, reason: 'bad-model' }

  return db.transaction((tx) => {
    const child = tx.select().from(children).where(eq(children.id, childId)).get()
    if (!child) return { ok: false, reason: 'no-child' }
    if (child.modelId === modelId) return { ok: true }
    const pet = tx.select().from(pets).where(eq(pets.childId, childId)).get()
    if (!pet) return { ok: false, reason: 'no-pet' }

    // 同一只宠物的不同形态不算换宠物，避免误把成长清零
    const currentInfo = evolutionOf(child.modelId)
    if (currentInfo && nextInfo && currentInfo.chain.id === nextInfo.chain.id) {
      return { ok: false, reason: 'same-pet' }
    }
    if (growthStage(pet.growth) < SWITCH_MIN_STAGE) {
      return { ok: false, reason: 'too-young' }
    }

    // 旧宠物进入备份宠物，不再直接覆盖丢失
    tx.insert(petArchives)
      .values({
        id: uid(),
        childId,
        modelId: child.modelId,
        growth: pet.growth,
        personality: pet.personality,
        archivedAt: new Date(),
      })
      .run()
    tx.update(children).set({ modelId }).where(eq(children.id, childId)).run()
    tx.update(pets).set({ growth: 0, seenStage: 0 }).where(eq(pets.childId, childId)).run()
    return { ok: true }
  })
}

export function restoreArchive(childId: string, archiveId: string): ActionResult {
  const now = new Date()

  return db.transaction((tx) => {
    const child = tx.select().from(children).where(eq(children.id, childId)).get()
    if (!child) return { ok: false, reason: 'no-child' }

    const pet = tx.select().from(pets).where(eq(pets.childId, childId)).get()
    if (!pet) return { ok: false, reason: 'no-pet' }

    if (growthStage(pet.growth) < SWITCH_MIN_STAGE) {
      return { ok: false, reason: 'too-young' }
    }

    const archive = tx
      .select()
      .from(petArchives)
      .where(and(eq(petArchives.id, archiveId), eq(petArchives.childId, childId)))
      .get()
    if (!archive) return { ok: false, reason: 'no-archive' }

    // 先移除目标备份，再把当前成年宠物放进备份，最后以原成长值与性格恢复老朋友
    tx.delete(petArchives)
      .where(and(eq(petArchives.id, archiveId), eq(petArchives.childId, childId)))
      .run()
    tx.insert(petArchives)
      .values({
        id: uid(),
        childId,
        modelId: child.modelId,
        growth: pet.growth,
        personality: pet.personality,
        archivedAt: now,
      })
      .run()
    tx.update(children).set({ modelId: archive.modelId }).where(eq(children.id, childId)).run()
    tx.update(pets)
      .set({
        growth: archive.growth,
        seenStage: growthStage(archive.growth),
        personality: archive.personality,
        lastTickAt: now,
      })
      .where(eq(pets.childId, childId))
      .run()
    return { ok: true, growth: archive.growth, stage: growthStage(archive.growth) }
  })
}

export function markSeen(childId: string, stage: number): ActionResult {
  db.update(pets).set({ seenStage: stage }).where(eq(pets.childId, childId)).run()
  return { ok: true }
}
