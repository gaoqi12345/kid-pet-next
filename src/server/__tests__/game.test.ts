import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { before, beforeEach, describe, it } from 'node:test'
import { eq } from 'drizzle-orm'
import { migrate } from 'drizzle-orm/better-sqlite3/migrator'
import { classroomHabitId } from '@/data/habits'
import { VOICE_AUDIO_BY_TEXT } from '@/data/lines'
import { BACKUP_MODELS, modelById, PET_MODELS } from '@/data/pets'
import {
  checkRateLimit,
  clearRateLimit,
  recordRateLimitFailure,
  resetAllRateLimits,
} from '../rate-limit'

// 必须在动态加载 ../db 之前设置，避免 ESM 静态 import 提升导致操作本地 data/app.db
process.env.DB_PATH = ':memory:'

const [
  { db },
  schema,
  { computeTickedPet, getBootstrapData, getClassroomWall },
  game,
  { getTeacherOverview },
  { getChildReport },
  { changeOwnPassword, hashSecret, loginWithPassword },
] = await Promise.all([
  import('../db'),
  import('../db/schema'),
  import('../child'),
  import('../game'),
  import('../teacher'),
  import('../report'),
  import('../auth'),
])

const { children, classrooms, families, habits, inventory, ledger, petArchives, pets, users } =
  schema
const { buy, checkIn, feed, play, restoreArchive, setModel, wash } = game

const CLS_ID = 'cls_test'
const FAM_ID = 'fam_test'
const CHILD_ID = 'child_test'

function resetFixture(
  opts: { stars?: number; growth?: number; hunger?: number; mood?: number; clean?: number; energy?: number } = {},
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
      playLimit: 2,
    })
    .run()
  db.insert(families)
    .values({
      id: FAM_ID,
      classroomId: CLS_ID,
      name: '测试家',
      code: 'FAMT01',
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
      lastTickAt: now,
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

  it('enforces daily limits for feed/wash/play and consumes inventory atomically', () => {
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

  it('enforces check-in maxPerDay and records checkin ledger kind', () => {
    assert.equal(checkIn(CHILD_ID, 'h_brush').ok, true)
    assert.equal(checkIn(CHILD_ID, 'h_brush').ok, true)
    const over = checkIn(CHILD_ID, 'h_brush')
    assert.equal(over.ok, false)
    assert.equal(over.reason, 'habit-full')

    const child = db.select().from(children).where(eq(children.id, CHILD_ID)).get()!
    assert.equal(child.stars, 56)

    const entries = db.select().from(ledger).where(eq(ledger.childId, CHILD_ID)).all()
    assert.equal(entries.length, 2)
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

  it('only allows switching pets at adult stage and archives the previous pet', () => {
    const young = setModel(CHILD_ID, 'cure')
    assert.equal(young.ok, false)
    assert.equal(young.reason, 'too-young')

    resetFixture({ growth: 300 })
    const switched = setModel(CHILD_ID, 'cure')
    assert.equal(switched.ok, true)

    const child = db.select().from(children).where(eq(children.id, CHILD_ID)).get()!
    const pet = db.select().from(pets).where(eq(pets.childId, CHILD_ID)).get()!
    const archives = db.select().from(petArchives).where(eq(petArchives.childId, CHILD_ID)).all()
    assert.equal(child.modelId, 'cure')
    assert.equal(pet.growth, 0)
    assert.equal(archives.length, 1)
    assert.equal(archives[0].modelId, 'xueling')
    assert.equal(archives[0].growth, 300)

    // 换新幼年体后，因历史已养大过一只大朋友，商店阶段 2 的星星灯仍保持解锁
    const lampRes = buy(CHILD_ID, 'lamp')
    assert.equal(lampRes.ok, true)
  })

  it('restores an archived pet preserving its growth and personality', () => {
    resetFixture({ growth: 300 })
    assert.equal(setModel(CHILD_ID, 'cure').ok, true)
    // 当前宠物未满级时不能恢复老朋友
    const archive = db.select().from(petArchives).where(eq(petArchives.childId, CHILD_ID)).get()!
    assert.equal(restoreArchive(CHILD_ID, archive.id).reason, 'too-young')

    // 将当前宠物养到满级后，可把老朋友请回并保留原成长值 300
    db.update(pets).set({ growth: 320, personality: 'greedy' }).where(eq(pets.childId, CHILD_ID)).run()
    const restored = restoreArchive(CHILD_ID, archive.id)
    assert.equal(restored.ok, true)
    assert.equal(restored.growth, 300)

    const child = db.select().from(children).where(eq(children.id, CHILD_ID)).get()!
    const pet = db.select().from(pets).where(eq(pets.childId, CHILD_ID)).get()!
    const nextArchives = db.select().from(petArchives).where(eq(petArchives.childId, CHILD_ID)).all()
    assert.equal(child.modelId, 'xueling')
    assert.equal(pet.growth, 300)
    assert.equal(pet.personality, 'lively')
    assert.equal(nextArchives.length, 1)
    assert.equal(nextArchives[0].modelId, 'cure')
    assert.equal(nextArchives[0].growth, 320)
  })

  it('links 4 stats to care growth bonus, hunger play guard, and clean cost', () => {
    // 太饿时不能玩耍
    resetFixture({ hunger: 10, energy: 80 })
    assert.equal(play(CHILD_ID, 'ball').reason, 'hungry')

    // 状态好（mood>=80, clean>=50, hunger>=40）触发 +1 额外成长，玩耍会略微扣清洁度
    resetFixture({ hunger: 70, mood: 85, clean: 80, energy: 80 })
    const res = play(CHILD_ID, 'ball')
    assert.equal(res.ok, true)
    assert.equal(res.bonusGrowth, 1)
    assert.equal(res.growth, 4) // 3 + 1
    const afterPlay = db.select().from(pets).where(eq(pets.childId, CHILD_ID)).get()!
    assert.equal(afterPlay.clean, 75)
  })

  it('falls back to a gltf model on unknown id, hides backup models (including robot) from selection, and namespaces multi-class habits', () => {
    const fallback = modelById('unknown_id')
    assert.equal(fallback.kind, 'gltf')
    assert.equal(PET_MODELS.some((m) => m.id === 'robot'), false)
    assert.equal(BACKUP_MODELS.some((m) => m.id === 'robot'), true)
    assert.equal(modelById('robot').path, '/models/backup/robot.glb')

    // 即使已满级，也不能切换到备份模型 robot
    resetFixture({ growth: 300 })
    const rejectBackup = setModel(CHILD_ID, 'robot')
    assert.equal(rejectBackup.ok, false)
    assert.equal(rejectBackup.reason, 'bad-model')

    for (const m of BACKUP_MODELS) {
      const diskPath = path.join(process.cwd(), 'public', m.path.replace(/^\//, ''))
      assert.equal(fs.existsSync(diskPath), true, `missing backup model file: ${diskPath}`)
    }

    assert.notEqual(classroomHabitId('cls_a', 'brush'), classroomHabitId('cls_b', 'brush'))
  })

  it('keeps teacher overview and child report 7-day star totals consistent including awards', () => {
    assert.equal(checkIn(CHILD_ID, 'h_brush').ok, true)
    db.insert(ledger)
      .values({
        id: 'led_award_1',
        childId: CHILD_ID,
        delta: 5,
        kind: 'award',
        reason: '老师奖励 · 帮忙收玩具',
        at: new Date(),
      })
      .run()

    const overview = getTeacherOverview(CLS_ID)
    const report = getChildReport(
      { sub: 'usr_t', role: 'teacher', name: '张老师', classroomId: CLS_ID },
      CHILD_ID,
    )
    assert.ok(report)
    assert.equal(overview.children[0].weekStars, 8)
    assert.equal(report.totalStars, 8)
    assert.equal(report.awardStars, 5)
    assert.equal(overview.recentAwards.length, 1)
    assert.equal(overview.families[0].childName, '小测')
    assert.equal(overview.classroom.name, '测试班')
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

    assert.equal(await loginWithPassword('xiaoming', 'wrong'), null)
  })

  it('supports self-service password changes for members (bumping pinVersion) and teachers', async () => {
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
    const tChanged = await changeOwnPassword(teacherSession, 'teach1234', 'newTeach99')
    assert.equal(tChanged.ok, true)
    assert.equal(await loginWithPassword('t@pwd.local', 'teach1234'), null)
    assert.ok(await loginWithPassword('t@pwd.local', 'newTeach99'))
  })

  it('returns classroom pet wall scoped strictly to the current classroom with room decor and ranks', () => {
    const now = new Date()
    // 同班第二位同学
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
        stars: 88,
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
        growth: 200,
        seenStage: 1,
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
    assert.equal(wall.peers[0].name, '果果')
    assert.equal(wall.peers[0].rank, 1)
    assert.equal(wall.peers[0].isMe, false)
    assert.deepEqual(wall.peers[0].placed, ['rug'])

    assert.equal(wall.peers[1].name, '小测')
    assert.equal(wall.peers[1].rank, 2)
    assert.equal(wall.peers[1].isMe, true)
    assert.equal(wall.peers[1].todayCheckins, 1)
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

describe('login rate limiter', () => {
  beforeEach(() => {
    resetAllRateLimits()
  })

  it('blocks after max failures and resets on clear', () => {
    const key = '127.0.0.1|parent:SUN123:FAM001'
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
})
