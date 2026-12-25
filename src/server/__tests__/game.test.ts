import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { before, beforeEach, describe, it } from 'node:test'
import { eq } from 'drizzle-orm'
import { migrate } from 'drizzle-orm/better-sqlite3/migrator'
import { growthFromToy, NEW_PET_STATS, WASH_CLEAN_GAIN } from '@/data/growth'
import { classroomHabitId } from '@/data/habits'
import { itemById } from '@/data/items'
import { VOICE_AUDIO_BY_TEXT } from '@/data/lines'
import { PERSONALITIES, randomPersonality } from '@/data/personalities'
import { BACKUP_MODELS, modelById, PET_MODELS } from '@/data/pets'
import { isSameOriginRequest, rejectCrossSite } from '../csrf'
import {
  checkRateLimit,
  clearRateLimit,
  getClientIp,
  MAX_BUCKETS,
  rateLimitBucketCount,
  recordRateLimitFailure,
  resetAllRateLimits,
} from '../rate-limit'

// 必须在动态加载 ../db 之前设置，避免 ESM 静态 import 提升导致操作本地 data/app.db
process.env.DB_PATH = ':memory:'

const [
  { db },
  schema,
  { computeTickedPet, dayKey, getBootstrapData, getClassroomWall },
  game,
  { getTeacherOverview },
  { ARCHIVED_HABIT_ID, computeStreak, getChildReport },
  { changeOwnPassword, hashSecret, loginWithPassword },
  healthRoute,
] = await Promise.all([
  import('../db'),
  import('../db/schema'),
  import('../child'),
  import('../game'),
  import('../teacher'),
  import('../report'),
  import('../auth'),
  import('@/app/api/health/route'),
])

const { checkins, children, classrooms, families, habits, inventory, ledger, petArchives, pets, users } =
  schema
const {
  buy,
  checkIn,
  feed,
  markSeen,
  play,
  restoreArchive,
  setModel,
  UNDO_CHECKIN_WINDOW_MS,
  undoCheckin,
  wash,
} = game

const CLS_ID = 'cls_test'
const FAM_ID = 'fam_test'
const CHILD_ID = 'child_test'

function resetFixture(
  opts: {
    stars?: number
    growth?: number
    hunger?: number
    mood?: number
    clean?: number
    energy?: number
    lastTickAt?: Date
  } = {},
) {
  db.delete(users).run()
  db.delete(classrooms).run()
  const now = new Date()
  db.insert(classrooms)
    .values({
      id: CLS_ID,
      name: '测试班',
      code: 'TEST01',
      voice: true,
      feedLimit: 2,
      washLimit: 1,
      playLimit: 3,
    })
    .run()
  db.insert(families)
    .values({
      id: FAM_ID,
      classroomId: CLS_ID,
      name: '测试家',
      code: 'famt01',
      pinHash: 'hash',
      createdAt: now,
    })
    .run()
  db.insert(children)
    .values({
      id: CHILD_ID,
      classroomId: CLS_ID,
      familyId: FAM_ID,
      name: '小测',
      avatar: '🐱',
      modelId: 'xueling',
      stars: opts.stars ?? 50,
      createdAt: now,
    })
    .run()
  db.insert(pets)
    .values({
      childId: CHILD_ID,
      personality: 'lively',
      growth: opts.growth ?? 0,
      seenStage: 0,
      hunger: opts.hunger ?? 50,
      mood: opts.mood ?? 70,
      clean: opts.clean ?? 80,
      energy: opts.energy ?? 50,
      lastTickAt: opts.lastTickAt ?? now,
    })
    .run()
  db.insert(habits)
    .values({
      id: 'h_brush',
      classroomId: CLS_ID,
      label: '刷牙',
      icon: '🪥',
      stars: 3,
      maxPerDay: 2,
      sort: 0,
    })
    .run()
  db.insert(inventory)
    .values([
      { childId: CHILD_ID, itemId: 'cookie', qty: 3 },
      { childId: CHILD_ID, itemId: 'ball', qty: 3 },
    ])
    .run()
}

describe('core gameplay rules', () => {
  before(() => {
    migrate(db, { migrationsFolder: './drizzle' })
  })

  beforeEach(() => {
    resetFixture()
  })

  it('passes /api/health SQLite probe on migrated in-memory database', async () => {
    const res = await healthRoute.GET()
    assert.equal(res.status, 200)
    const body = (await res.json()) as { ok: boolean; db: string }
    assert.deepEqual(body, { ok: true, db: 'ok' })
  })

  it('recovers energy passively over time and during feeding (no permanent tired deadlock)', () => {
    resetFixture({ energy: 5 })
    const pet = db.select().from(pets).where(eq(pets.childId, CHILD_ID)).get()!
    const twoHoursLater = pet.lastTickAt.getTime() + 2 * 3_600_000
    const { pet: ticked, changed } = computeTickedPet(pet, twoHoursLater)
    assert.equal(changed, true)
    assert.ok(ticked.energy > 5, `expected energy to recover above 5, got ${ticked.energy}`)

    const fRes = feed(CHILD_ID, 'cookie')
    assert.equal(fRes.ok, true)
    const afterFeed = db.select().from(pets).where(eq(pets.childId, CHILD_ID)).get()!
    assert.ok(afterFeed.energy > 5, `expected feed to restore energy, got ${afterFeed.energy}`)
  })

  it('restores +55 cleanliness on wash so active pets never deadlock in a dirty state', () => {
    assert.equal(WASH_CLEAN_GAIN, 55)
    resetFixture({ clean: 25, mood: 60, hunger: 60, energy: 70 })
    const res = wash(CHILD_ID)
    assert.equal(res.ok, true)
    const afterWash = db.select().from(pets).where(eq(pets.childId, CHILD_ID)).get()!
    assert.equal(afterWash.clean, 80)
  })

  it('enforces daily limits for feed/wash/play and consumes inventory atomically', () => {
    db.update(classrooms).set({ playLimit: 2 }).where(eq(classrooms.id, CLS_ID)).run()

    assert.equal(feed(CHILD_ID, 'cookie').ok, true)
    assert.equal(feed(CHILD_ID, 'cookie').ok, true)
    const third = feed(CHILD_ID, 'cookie')
    assert.equal(third.ok, false)
    assert.equal(third.reason, 'daily-limit')

    const inv = db.select().from(inventory).where(eq(inventory.childId, CHILD_ID)).all()
    const cookie = inv.find((r) => r.itemId === 'cookie')
    assert.equal(cookie?.qty, 1)

    assert.equal(wash(CHILD_ID).ok, true)
    assert.equal(wash(CHILD_ID).reason, 'daily-limit')

    assert.equal(play(CHILD_ID, 'ball').ok, true)
    assert.equal(play(CHILD_ID, 'ball').ok, true)
    assert.equal(play(CHILD_ID, 'ball').reason, 'daily-limit')

    const invAfterPlay = db.select().from(inventory).where(eq(inventory.childId, CHILD_ID)).all()
    assert.equal(invAfterPlay.find((r) => r.itemId === 'ball')?.qty, 1)
    assert.equal(play(CHILD_ID, 'yarn').reason, 'no-toy')
  })

  it('differentiates single-use toy growth/mood tiers without Pareto-dominated items', () => {
    const apple = itemById('apple')!
    const wand = itemById('wand')!
    const frisbee = itemById('frisbee')!
    const ball = itemById('ball')!
    const yarn = itemById('yarn')!
    const bubble = itemById('bubble')!

    assert.equal(apple.effect?.mood, 6)
    assert.equal(growthFromToy(wand), 3)
    assert.equal(growthFromToy(frisbee), 4)
    assert.equal(growthFromToy(ball), 4)
    assert.ok((ball.effect?.mood ?? 0) > (frisbee.effect?.mood ?? 0))
    assert.equal(growthFromToy(yarn), 5)
    assert.equal(growthFromToy(bubble), 7)

    db.insert(inventory)
      .values([
        { childId: CHILD_ID, itemId: 'wand', qty: 1 },
        { childId: CHILD_ID, itemId: 'bubble', qty: 1 },
      ])
      .run()
    resetFixture({ hunger: 60, mood: 60, clean: 60, energy: 80 })
    db.insert(inventory)
      .values([
        { childId: CHILD_ID, itemId: 'wand', qty: 1 },
        { childId: CHILD_ID, itemId: 'bubble', qty: 1 },
      ])
      .run()

    const r1 = play(CHILD_ID, 'wand')
    assert.equal(r1.ok, true)
    assert.equal(r1.gain, 3)
    assert.equal(r1.bonusGrowth, 0)

    const r2 = play(CHILD_ID, 'bubble')
    assert.equal(r2.ok, true)
    assert.equal(r2.gain, 7)
  })

  it('enforces check-in maxPerDay, records checkin ledger kind, and supports 60s undoCheckin', () => {
    assert.equal(undoCheckin(CHILD_ID, 'h_brush').reason, 'no-checkin')

    assert.equal(checkIn(CHILD_ID, 'h_brush').ok, true)
    assert.equal(checkIn(CHILD_ID, 'h_brush').ok, true)
    const over = checkIn(CHILD_ID, 'h_brush')
    assert.equal(over.ok, false)
    assert.equal(over.reason, 'habit-full')

    let child = db.select().from(children).where(eq(children.id, CHILD_ID)).get()!
    assert.equal(child.stars, 56)

    // 超过 60s 窗口后不可撤回
    const expired = undoCheckin(CHILD_ID, 'h_brush', Date.now() + UNDO_CHECKIN_WINDOW_MS + 2_000)
    assert.equal(expired.ok, false)
    assert.equal(expired.reason, 'no-checkin')

    // 窗口期内正常撤回最近一笔打卡，退回名额并扣回星星
    const undone = undoCheckin(CHILD_ID, 'h_brush')
    assert.equal(undone.ok, true)
    assert.equal(undone.stars, 53)
    child = db.select().from(children).where(eq(children.id, CHILD_ID)).get()!
    assert.equal(child.stars, 53)

    // 若星星已花光（余额不足 3 星），拒绝撤回且保留打卡记录
    db.update(children).set({ stars: 1 }).where(eq(children.id, CHILD_ID)).run()
    const spent = undoCheckin(CHILD_ID, 'h_brush')
    assert.equal(spent.ok, false)
    assert.equal(spent.reason, 'spent')

    const entries = db.select().from(ledger).where(eq(ledger.childId, CHILD_ID)).all()
    assert.equal(entries.length, 3) // 2 笔打卡 + 1 笔撤回
    assert.ok(entries.every((e) => e.kind === 'checkin'))
  })

  it('unlocks shop decor by pet growth stage and prevents negative stars', () => {
    const locked = buy(CHILD_ID, 'bed')
    assert.equal(locked.ok, false)
    assert.equal(locked.reason, 'locked')

    resetFixture({ stars: 35, growth: 100 })
    const bought = buy(CHILD_ID, 'bed')
    assert.equal(bought.ok, true)
    assert.equal(bought.stars, 5)

    const dup = buy(CHILD_ID, 'bed')
    assert.equal(dup.ok, false)
    assert.equal(dup.reason, 'owned')

    const poor = buy(CHILD_ID, 'ball')
    assert.equal(poor.ok, false)
    assert.equal(poor.reason, 'poor')
    const child = db.select().from(children).where(eq(children.id, CHILD_ID)).get()!
    assert.equal(child.stars, 5)
  })

  it('switches pets at adult stage, resets new baby stats, randomizes personality, and caps markSeen', () => {
    assert.equal(randomPersonality(() => 0.0), 'lively')
    assert.equal(randomPersonality(() => 0.4), 'gentle')
    assert.equal(randomPersonality(() => 0.95), 'greedy')

    // markSeen 不能越界屏蔽后续进化弹窗
    const capped = markSeen(CHILD_ID, 4)
    assert.equal(capped.ok, true)
    assert.equal(capped.stage, 0)
    assert.equal(db.select().from(pets).where(eq(pets.childId, CHILD_ID)).get()!.seenStage, 0)

    const young = setModel(CHILD_ID, 'cure')
    assert.equal(young.ok, false)
    assert.equal(young.reason, 'too-young')

    // 旧宠毕业时又脏又饿又困，换新幼宠后必须重置为健康初始四维状态
    resetFixture({ growth: 300, hunger: 12, mood: 20, clean: 15, energy: 8 })
    const switched = setModel(CHILD_ID, 'cure')
    assert.equal(switched.ok, true)

    const child = db.select().from(children).where(eq(children.id, CHILD_ID)).get()!
    const pet = db.select().from(pets).where(eq(pets.childId, CHILD_ID)).get()!
    const archives = db.select().from(petArchives).where(eq(petArchives.childId, CHILD_ID)).all()
    assert.equal(child.modelId, 'cure')
    assert.equal(pet.growth, 0)
    assert.equal(pet.seenStage, 0)
    assert.ok(PERSONALITIES.includes(pet.personality))
    assert.equal(pet.hunger, NEW_PET_STATS.hunger)
    assert.equal(pet.mood, NEW_PET_STATS.mood)
    assert.equal(pet.clean, NEW_PET_STATS.clean)
    assert.equal(pet.energy, NEW_PET_STATS.energy)
    assert.equal(archives.length, 1)
    assert.equal(archives[0].modelId, 'xueling')
    assert.equal(archives[0].growth, 300)

    // 换新幼年体后，因历史已养大过一只大朋友，商店阶段 2 的星星灯仍保持解锁
    const lampRes = buy(CHILD_ID, 'lamp')
    assert.equal(lampRes.ok, true)
  })

  it('restores an archived pet preserving its growth/personality while settling offline decay (no free stat reset)', () => {
    resetFixture({ growth: 300 })
    assert.equal(setModel(CHILD_ID, 'cure').ok, true)
    const archive = db.select().from(petArchives).where(eq(petArchives.childId, CHILD_ID)).get()!
    assert.equal(restoreArchive(CHILD_ID, archive.id).reason, 'too-young')

    // 模拟当前成年宠已离线 10 小时未照顾，切换老朋友必须先结算衰减，不能白嫖满状态
    const tenHoursAgo = new Date(Date.now() - 10 * 3_600_000)
    db.update(pets)
      .set({
        growth: 320,
        personality: 'greedy',
        hunger: 90,
        mood: 90,
        clean: 90,
        energy: 40,
        lastTickAt: tenHoursAgo,
      })
      .where(eq(pets.childId, CHILD_ID))
      .run()

    const restored = restoreArchive(CHILD_ID, archive.id)
    assert.equal(restored.ok, true)
    assert.equal(restored.growth, 300)

    const child = db.select().from(children).where(eq(children.id, CHILD_ID)).get()!
    const pet = db.select().from(pets).where(eq(pets.childId, CHILD_ID)).get()!
    const nextArchives = db.select().from(petArchives).where(eq(petArchives.childId, CHILD_ID)).all()
    assert.equal(child.modelId, 'xueling')
    assert.equal(pet.growth, 300)
    assert.equal(pet.personality, 'lively')
    assert.ok(pet.hunger < 70, `expected offline hunger decay to persist, got ${pet.hunger}`)
    assert.ok(pet.clean < 82, `expected offline clean decay to persist, got ${pet.clean}`)
    assert.equal(nextArchives.length, 1)
    assert.equal(nextArchives[0].modelId, 'cure')
    assert.equal(nextArchives[0].growth, 320)
  })

  it('links 4 stats to care growth bonus, hunger play guard, and clean cost', () => {
    resetFixture({ hunger: 10, energy: 80 })
    assert.equal(play(CHILD_ID, 'ball').reason, 'hungry')

    // 状态好（mood>=80, clean>=50, hunger>=40）触发 +1 额外成长；ball 基础成长 4 + 1 = 5
    resetFixture({ hunger: 70, mood: 85, clean: 80, energy: 80 })
    const res = play(CHILD_ID, 'ball')
    assert.equal(res.ok, true)
    assert.equal(res.gain, 4)
    assert.equal(res.bonusGrowth, 1)
    assert.equal(res.growth, 5)
    const afterPlay = db.select().from(pets).where(eq(pets.childId, CHILD_ID)).get()!
    assert.equal(afterPlay.clean, 75)
  })

  it('keeps all selectable PET_MODELS valid glTFs on disk, moves heihua/live2d to BACKUP_MODELS, and fixes xuntian/shengyu textures', () => {
    const fallback = modelById('unknown_id')
    assert.equal(fallback.kind, 'gltf')
    assert.equal(PET_MODELS.every((m) => m.kind === 'gltf'), true)
    assert.equal(PET_MODELS.some((m) => m.id === 'robot'), false)
    assert.equal(PET_MODELS.some((m) => m.id === 'heihua'), false)
    assert.equal(BACKUP_MODELS.some((m) => m.id === 'robot'), true)
    assert.equal(BACKUP_MODELS.some((m) => m.id === 'heihua'), true)
    assert.equal(modelById('robot').path, '/models/backup/robot.glb')
    assert.equal(modelById('heihua').path, '/models/gltf/heihua.glb')
    assert.equal(modelById('tororo').kind, 'live2d')

    const xuntian = modelById('xuntian')
    assert.equal(
      xuntian.textures?.MI_Ill_HuanXing3_001_By2,
      '/models/gltf/hq/T_Ill_HuanXing3_001_By1_D.webp',
    )
    assert.equal('MI_Ill_HuanXing3_001_Fx' in (xuntian.textures ?? {}), false)
    const shengyu = modelById('shengyu')
    assert.equal('MI_Win_LiAo3_001_Fx' in (shengyu.textures ?? {}), false)

    // 即使已满级，也不能切换到备份模型 robot 或 3 阶黑化体 heihua
    resetFixture({ growth: 300 })
    assert.equal(setModel(CHILD_ID, 'robot').reason, 'bad-model')
    assert.equal(setModel(CHILD_ID, 'heihua').reason, 'bad-model')

    for (const m of [...PET_MODELS, ...BACKUP_MODELS.filter((b) => b.kind === 'gltf')]) {
      const diskPath = path.join(process.cwd(), 'public', m.path.replace(/^\//, ''))
      assert.equal(fs.existsSync(diskPath), true, `missing gltf model file: ${diskPath}`)
      for (const texUrl of Object.values(m.textures ?? {})) {
        const texDisk = path.join(process.cwd(), 'public', texUrl.replace(/^\//, ''))
        assert.equal(fs.existsSync(texDisk), true, `missing texture file: ${texDisk}`)
      }
    }

    assert.notEqual(classroomHabitId('cls_a', 'brush'), classroomHabitId('cls_b', 'brush'))
  })

  it('tracks idempotent award undo via ledger.refId, filters deleted habits, and computes report streak & recentLedger', () => {
    // 连续 3 天打卡（前天、昨天、今天）
    const now = Date.now()
    for (const daysAgo of [2, 1]) {
      const past = new Date(now - daysAgo * 86_400_000)
      db.insert(checkins)
        .values({
          id: `chk_past_${daysAgo}`,
          childId: CHILD_ID,
          habitId: 'h_deleted_old',
          stars: 2,
          day: dayKey(past),
          at: past,
        })
        .run()
    }
    // 今天还打过一个随后被老师删除的习惯，验证 checkedHabits 不会出现 2/1 > 100%
    db.insert(checkins)
      .values({
        id: 'chk_today_deleted',
        childId: CHILD_ID,
        habitId: 'h_deleted_old',
        stars: 2,
        day: dayKey(new Date(now)),
        at: new Date(now),
      })
      .run()
    assert.equal(checkIn(CHILD_ID, 'h_brush').ok, true)

    db.insert(ledger)
      .values({
        id: 'led_award_1',
        childId: CHILD_ID,
        delta: 5,
        kind: 'award',
        reason: '老师奖励 · 帮忙收玩具',
        at: new Date(now),
      })
      .run()

    // 插入一笔指向 led_award_1 的撤回流水，且唯一索引阻止重复撤回同一笔流水
    db.insert(ledger)
      .values({
        id: 'led_undo_1',
        childId: CHILD_ID,
        delta: -5,
        kind: 'award',
        reason: '老师扣回 · 撤销误发',
        refId: 'led_award_1',
        at: new Date(now + 10),
      })
      .run()
    assert.throws(() => {
      db.insert(ledger)
        .values({
          id: 'led_undo_dup',
          childId: CHILD_ID,
          delta: -5,
          kind: 'award',
          reason: '老师扣回 · 撤销误发',
          refId: 'led_award_1',
          at: new Date(now + 20),
        })
        .run()
    }, /UNIQUE constraint failed/)

    const overview = getTeacherOverview(CLS_ID)
    assert.equal(overview.habits.length, 1)
    assert.deepEqual(overview.children[0].checkedHabits, ['h_brush'])
    const origLog = overview.recentAwards.find((r) => r.id === 'led_award_1')!
    const undoLog = overview.recentAwards.find((r) => r.id === 'led_undo_1')!
    assert.equal(origLog.undone, true)
    assert.equal(origLog.isUndo, false)
    assert.equal(undoLog.isUndo, true)

    const report = getChildReport(
      { sub: 'usr_t', role: 'teacher', name: '张老师', classroomId: CLS_ID },
      CHILD_ID,
    )!
    assert.ok(report)
    assert.equal(report.streakDays, 3)
    assert.equal(report.totalCheckins, 4)
    const archivedBucket = report.habits.find((h) => h.id === ARCHIVED_HABIT_ID)
    assert.equal(archivedBucket?.count, 3)
    assert.ok(report.recentLedger.length >= 3)
    assert.ok(report.days.every((d) => d.stars >= 0))

    // 今天尚未打卡时，昨天连续 2 天仍算 2 天连胜不中断
    const yesterdayOnly = new Set([
      dayKey(new Date(now - 86_400_000)),
      dayKey(new Date(now - 2 * 86_400_000)),
    ])
    assert.equal(computeStreak(yesterdayOnly, now), 2)
  })

  it('authenticates teachers and class members with unified account + password and resolves classroom', async () => {
    const memberHash = await hashSecret('pass1234')
    const teacherHash = await hashSecret('teach5678')
    db.update(families).set({ code: 'xiaoming', pinHash: memberHash }).where(eq(families.id, FAM_ID)).run()
    db.insert(users)
      .values({
        id: 'usr_test_t',
        email: 'teacher@test.local',
        passwordHash: teacherHash,
        role: 'teacher',
        name: '李老师',
        classroomId: CLS_ID,
        familyId: null,
        createdAt: new Date(),
      })
      .run()

    const memberSession = await loginWithPassword('XiaoMing', 'pass1234')
    assert.ok(memberSession)
    assert.equal(memberSession.role, 'parent')
    assert.equal(memberSession.classroomId, CLS_ID)
    assert.equal(getBootstrapData(memberSession).classroom.name, '测试班')

    const teacherSession = await loginWithPassword('TEACHER@test.local', 'teach5678')
    assert.ok(teacherSession)
    assert.equal(teacherSession.role, 'teacher')
    assert.equal(teacherSession.classroomId, CLS_ID)
    assert.equal(teacherSession.passwordVersion, 1)

    assert.equal(await loginWithPassword('xiaoming', 'wrong'), null)
    assert.equal(await loginWithPassword('nonexistent_user', 'wrong'), null)
  })

  it('bumps pinVersion for members and passwordVersion for teachers on password change', async () => {
    const memberHash = await hashSecret('init1234')
    const teacherHash = await hashSecret('teach1234')
    db.update(families)
      .set({ code: 'member01', pinHash: memberHash, pinVersion: 1 })
      .where(eq(families.id, FAM_ID))
      .run()
    db.insert(users)
      .values({
        id: 'usr_pwd_t',
        email: 't@pwd.local',
        passwordHash: teacherHash,
        role: 'teacher',
        name: '周老师',
        classroomId: CLS_ID,
        familyId: null,
        passwordVersion: 1,
        createdAt: new Date(),
      })
      .run()

    const memberSession = (await loginWithPassword('member01', 'init1234'))!
    assert.equal(memberSession.pinVersion, 1)

    const wrongRes = await changeOwnPassword(memberSession, 'badpass', 'next5678')
    assert.equal(wrongRes.ok, false)
    if (!wrongRes.ok) assert.equal(wrongRes.error, 'wrong-password')

    const sameRes = await changeOwnPassword(memberSession, 'init1234', 'init1234')
    assert.equal(sameRes.ok, false)
    if (!sameRes.ok) assert.equal(sameRes.error, 'same-password')

    const okRes = await changeOwnPassword(memberSession, 'init1234', 'next5678')
    assert.equal(okRes.ok, true)
    if (okRes.ok) assert.equal(okRes.session.pinVersion, 2)

    assert.equal(await loginWithPassword('member01', 'init1234'), null)
    const relogin = await loginWithPassword('member01', 'next5678')
    assert.ok(relogin)
    assert.equal(relogin.pinVersion, 2)

    const teacherSession = (await loginWithPassword('t@pwd.local', 'teach1234'))!
    assert.equal(teacherSession.passwordVersion, 1)
    const tChanged = await changeOwnPassword(teacherSession, 'teach1234', 'newTeach99')
    assert.equal(tChanged.ok, true)
    if (tChanged.ok) assert.equal(tChanged.session.passwordVersion, 2)

    const updatedTeacherRow = db.select().from(users).where(eq(users.id, 'usr_pwd_t')).get()!
    assert.equal(updatedTeacherRow.passwordVersion, 2)
    assert.equal(await loginWithPassword('t@pwd.local', 'teach1234'), null)
    const tRelogin = await loginWithPassword('t@pwd.local', 'newTeach99')
    assert.ok(tRelogin)
    assert.equal(tRelogin.passwordVersion, 2)
  })

  it('ranks classroom pet wall by totalGrowth (current + graduated archives) instead of unspent star hoarding', () => {
    const now = new Date()
    // 小测：虽然花掉了星星（只剩 12 颗），但已养大毕业过 1 只 300 成长宠 + 当前 40 = totalGrowth 340
    db.update(children).set({ stars: 12 }).where(eq(children.id, CHILD_ID)).run()
    db.update(pets).set({ growth: 40 }).where(eq(pets.childId, CHILD_ID)).run()
    db.insert(petArchives)
      .values({
        id: 'arc_child_1',
        childId: CHILD_ID,
        modelId: 'hudie',
        growth: 300,
        personality: 'gentle',
        archivedAt: now,
      })
      .run()

    // 同班第二位同学果果：囤了 200 颗星不花，但成长值只有 120
    db.insert(families)
      .values({
        id: 'fam_peer2',
        classroomId: CLS_ID,
        name: '果果家',
        code: 'guoguo_t',
        pinHash: 'h',
        createdAt: now,
      })
      .run()
    db.insert(children)
      .values({
        id: 'child_peer2',
        classroomId: CLS_ID,
        familyId: 'fam_peer2',
        name: '果果',
        avatar: '🐰',
        modelId: 'cure',
        stars: 200,
        createdAt: now,
      })
      .run()
    db.insert(pets)
      .values({
        childId: 'child_peer2',
        personality: 'gentle',
        growth: 120,
        seenStage: 1,
        hunger: 80,
        mood: 90,
        clean: 85,
        energy: 80,
        lastTickAt: now,
      })
      .run()
    db.insert(schema.placedItems).values({ childId: 'child_peer2', itemId: 'rug' }).run()

    // 隔壁班同学（绝不能泄露到本班宠物墙）
    db.insert(classrooms)
      .values({ id: 'cls_other', name: '月亮班', code: 'MOON01' })
      .run()
    db.insert(families)
      .values({
        id: 'fam_other',
        classroomId: 'cls_other',
        name: '外班家',
        code: 'other_t',
        pinHash: 'h',
        createdAt: now,
      })
      .run()
    db.insert(children)
      .values({
        id: 'child_other',
        classroomId: 'cls_other',
        familyId: 'fam_other',
        name: '外班娃',
        avatar: '🐻',
        modelId: 'xueling',
        stars: 999,
        createdAt: now,
      })
      .run()
    db.insert(pets)
      .values({
        childId: 'child_other',
        personality: 'lively',
        growth: 999,
        seenStage: 2,
        hunger: 80,
        mood: 80,
        clean: 80,
        energy: 80,
        lastTickAt: now,
      })
      .run()

    assert.equal(checkIn(CHILD_ID, 'h_brush').ok, true)

    const wall = getClassroomWall({
      sub: `family:${FAM_ID}`,
      role: 'parent',
      name: '测试家',
      classroomId: CLS_ID,
      familyId: FAM_ID,
    })

    assert.equal(wall.classroom.name, '测试班')
    assert.equal(wall.peers.length, 2)
    // 积极花星养宠的小测（totalGrowth=340）排第 1，囤星不花的果果（totalGrowth=120）排第 2
    assert.equal(wall.peers[0].name, '小测')
    assert.equal(wall.peers[0].rank, 1)
    assert.equal(wall.peers[0].isMe, true)
    assert.equal(wall.peers[0].totalGrowth, 340)
    assert.equal(wall.peers[0].graduatedCount, 1)
    assert.equal(wall.peers[0].todayCheckins, 1)

    assert.equal(wall.peers[1].name, '果果')
    assert.equal(wall.peers[1].rank, 2)
    assert.equal(wall.peers[1].isMe, false)
    assert.equal(wall.peers[1].totalGrowth, 120)
    assert.deepEqual(wall.peers[1].placed, ['rug'])
  })

  it('ships a non-empty mp3 voice file in public/voices for every configured pet line', () => {
    const urls = Object.values(VOICE_AUDIO_BY_TEXT)
    assert.ok(urls.length >= 30)
    for (const url of urls) {
      const diskPath = path.join(process.cwd(), 'public', url.replace(/^\//, ''))
      assert.equal(fs.existsSync(diskPath), true, `missing voice audio: ${diskPath}`)
      const stat = fs.statSync(diskPath)
      assert.ok(stat.size > 1000, `voice audio too small: ${diskPath}`)
    }
  })
})

describe('login rate limiter & CSRF origin guard', () => {
  beforeEach(() => {
    resetAllRateLimits()
  })

  it('blocks after max failures and resets on clear', () => {
    const key = '127.0.0.1|acct:duoduo'
    const now = 1_000_000
    for (let i = 0; i < 3; i++) {
      assert.equal(checkRateLimit(key, 3, now).allowed, true)
      recordRateLimitFailure(key, 60_000, now)
    }
    const blocked = checkRateLimit(key, 3, now + 1000)
    assert.equal(blocked.allowed, false)
    assert.ok(blocked.retryAfterSec >= 59)

    clearRateLimit(key)
    assert.equal(checkRateLimit(key, 3, now + 1000).allowed, true)
  })

  it('caps in-memory buckets at MAX_BUCKETS via LRU eviction and resists spoofed leftmost X-Forwarded-For', () => {
    const now = 2_000_000
    for (let i = 0; i < MAX_BUCKETS + 250; i++) {
      recordRateLimitFailure(`ip_${i}|acct:u_${i}`, 600_000, now)
    }
    assert.equal(rateLimitBucketCount(), MAX_BUCKETS)

    // 客户端伪造 X-Forwarded-For: 1.2.3.4，反代追加真实地址 203.0.113.88
    const spoofedReq = new Request('http://192.168.1.10/api/auth/login', {
      method: 'POST',
      headers: { 'x-forwarded-for': '1.2.3.4, 203.0.113.88' },
    })
    assert.equal(getClientIp(spoofedReq), '203.0.113.88')

    const realIpReq = new Request('http://192.168.1.10/api/auth/login', {
      method: 'POST',
      headers: {
        'x-real-ip': '198.51.100.7',
        'x-forwarded-for': '1.2.3.4, 203.0.113.88',
      },
    })
    assert.equal(getClientIp(realIpReq), '198.51.100.7')
  })

  it('rejects cross-origin POST requests (including different port on same LAN IP) while allowing same-origin', () => {
    const sameOrigin = new Request('http://192.168.1.10/api/teacher/stars', {
      method: 'POST',
      headers: { origin: 'http://192.168.1.10', host: '192.168.1.10' },
    })
    assert.equal(isSameOriginRequest(sameOrigin), true)
    assert.equal(rejectCrossSite(sameOrigin), null)

    const crossPort = new Request('http://192.168.1.10/api/teacher/stars', {
      method: 'POST',
      headers: { origin: 'http://192.168.1.10:8080', host: '192.168.1.10' },
    })
    assert.equal(isSameOriginRequest(crossPort), false)
    assert.equal(rejectCrossSite(crossPort)?.status, 403)

    const nullOrigin = new Request('http://192.168.1.10/api/auth/logout', {
      method: 'POST',
      headers: { origin: 'null', host: '192.168.1.10' },
    })
    assert.equal(rejectCrossSite(nullOrigin)?.status, 403)

    const crossSiteFetch = new Request('http://192.168.1.10/api/auth/logout', {
      method: 'POST',
      headers: { 'sec-fetch-site': 'cross-site', host: '192.168.1.10' },
    })
    assert.equal(rejectCrossSite(crossSiteFetch)?.status, 403)
  })
})
