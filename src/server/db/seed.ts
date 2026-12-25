import { hash } from 'bcryptjs'
import { eq } from 'drizzle-orm'
import { db } from './index'
import {
  activeDays,
  checkins,
  children,
  classrooms,
  families,
  habits,
  inventory,
  ledger,
  ownedItems,
  petArchives,
  pets,
  placedItems,
  users,
} from './schema'
import { classroomHabitId, DEFAULT_HABITS } from '@/data/habits'
import { dayKey } from '../child'

const uid = () => crypto.randomUUID()

interface SeedKid {
  id: string
  familyId: string
  familyName: string
  account: string
  name: string
  avatar: string
  modelId: string
  stars: number
  growth: number
  seenStage: number
  personality: 'lively' | 'gentle' | 'greedy'
  stats: readonly [number, number, number, number]
  archives?: {
    id: string
    modelId: string
    growth: number
    personality: 'lively' | 'gentle' | 'greedy'
  }[]
  recentCheckinDays?: number
}

interface SeedClassroom {
  id: string
  name: string
  code: string
  teacher: {
    id: string
    email: string
    password: string
    name: string
  }
  kids: SeedKid[]
  pendingMembers: {
    id: string
    name: string
    account: string
  }[]
}

const SEED_CLASSROOMS: SeedClassroom[] = [
  {
    id: 'cls_sun',
    name: '阳光班',
    code: 'SUN123',
    teacher: {
      id: 'usr_teacher',
      email: 'teacher@example.com',
      password: 'teacher123',
      name: '张老师',
    },
    kids: [
      {
        id: 'c_duoduo',
        familyId: 'fam_duoduo',
        familyName: '朵朵',
        account: 'duoduo',
        name: '朵朵',
        avatar: '🐱',
        modelId: 'xueling',
        stars: 40,
        growth: 36,
        seenStage: 0,
        personality: 'lively',
        stats: [76, 84, 88, 90],
        recentCheckinDays: 3,
      },
      {
        id: 'c_anan',
        familyId: 'fam_anan',
        familyName: '安安',
        account: 'anan',
        name: '安安',
        avatar: '🐈‍⬛',
        modelId: 'hudie',
        stars: 35,
        growth: 120,
        seenStage: 1,
        personality: 'gentle',
        stats: [68, 82, 84, 86],
        recentCheckinDays: 5,
      },
      {
        id: 'c_doudou',
        familyId: 'fam_doudou',
        familyName: '豆豆',
        account: 'doudou',
        name: '豆豆',
        avatar: '🐣',
        modelId: 'cure',
        stars: 52,
        growth: 300,
        seenStage: 2,
        personality: 'greedy',
        stats: [82, 92, 95, 78],
        archives: [{ id: 'arc_doudou_1', modelId: 'xueling', growth: 315, personality: 'lively' }],
        recentCheckinDays: 6,
      },
      {
        id: 'c_guoguo',
        familyId: 'fam_guoguo',
        familyName: '果果',
        account: 'guoguo',
        name: '果果',
        avatar: '🐰',
        modelId: 'chuntuan',
        stars: 96,
        growth: 185,
        seenStage: 1,
        personality: 'gentle',
        stats: [88, 94, 92, 88],
        recentCheckinDays: 7,
      },
      {
        id: 'c_xiaomi',
        familyId: 'fam_xiaomi',
        familyName: '小米',
        account: 'xiaomi',
        name: '小米',
        avatar: '🦊',
        modelId: 'xingguang',
        stars: 30,
        growth: 65,
        seenStage: 0,
        personality: 'greedy',
        // 饥饿/清洁偏低，方便直接测试 4 维状态提醒与照顾恢复
        stats: [22, 58, 24, 45],
        recentCheckinDays: 2,
      },
      {
        id: 'c_tiantian',
        familyId: 'fam_tiantian',
        familyName: '甜甜',
        account: 'tiantian',
        name: '甜甜',
        avatar: '🐼',
        modelId: 'lio',
        stars: 68,
        growth: 340,
        seenStage: 2,
        personality: 'lively',
        stats: [85, 90, 88, 82],
        archives: [
          { id: 'arc_tian_1', modelId: 'aikqiu', growth: 320, personality: 'gentle' },
          { id: 'arc_tian_2', modelId: 'hudie', growth: 305, personality: 'greedy' },
        ],
        recentCheckinDays: 6,
      },
    ],
    pendingMembers: [
      { id: 'fam_new', name: '乐乐', account: 'newkid' },
      { id: 'fam_new2', name: '阳阳', account: 'yangyang' },
    ],
  },
  {
    id: 'cls_moon',
    name: '月亮班',
    code: 'MOON88',
    teacher: {
      id: 'usr_teacher_moon',
      email: 'moon@example.com',
      password: 'teacher123',
      name: '王老师',
    },
    kids: [
      {
        id: 'c_xingxing',
        familyId: 'fam_xingxing',
        familyName: '星星',
        account: 'xingxing',
        name: '星星',
        avatar: '🦁',
        modelId: 'xingguang_moon',
        stars: 46,
        growth: 150,
        seenStage: 1,
        personality: 'lively',
        stats: [78, 86, 82, 80],
        recentCheckinDays: 4,
      },
      {
        id: 'c_nuonuo',
        familyId: 'fam_nuonuo',
        familyName: '糯糯',
        account: 'nuonuo',
        name: '糯糯',
        avatar: '🐻',
        modelId: 'eding',
        stars: 62,
        growth: 310,
        seenStage: 2,
        personality: 'greedy',
        stats: [84, 88, 90, 76],
        archives: [{ id: 'arc_nuonuo_1', modelId: 'chuntuan', growth: 308, personality: 'gentle' }],
        recentCheckinDays: 5,
      },
      {
        id: 'c_keke',
        familyId: 'fam_keke',
        familyName: '可可',
        account: 'keke',
        name: '可可',
        avatar: '🐸',
        modelId: 'abu',
        stars: 28,
        growth: 42,
        seenStage: 0,
        personality: 'gentle',
        stats: [74, 80, 86, 92],
        recentCheckinDays: 3,
      },
    ],
    pendingMembers: [{ id: 'fam_moon_new', name: '月月', account: 'yueyue' }],
  },
]

async function main() {
  const now = new Date()
  const memberPwdHash = await hash('123456', 10)
  let addedMembers = 0

  for (const cls of SEED_CLASSROOMS) {
    db.insert(classrooms)
      .values({ id: cls.id, name: cls.name, code: cls.code, voice: true })
      .onConflictDoNothing()
      .run()

    const existingTeacher = db.select().from(users).where(eq(users.id, cls.teacher.id)).get()
    if (!existingTeacher) {
      db.insert(users)
        .values({
          id: cls.teacher.id,
          email: cls.teacher.email.toLowerCase(),
          passwordHash: await hash(cls.teacher.password, 10),
          role: 'teacher',
          name: cls.teacher.name,
          classroomId: cls.id,
          familyId: null,
          passwordVersion: 1,
          createdAt: now,
        })
        .onConflictDoNothing()
        .run()
    }

    // 若该班级尚无行为项，则初始化默认 8 项
    const clsHabits = db.select().from(habits).where(eq(habits.classroomId, cls.id)).all()
    if (clsHabits.length === 0) {
      DEFAULT_HABITS.forEach((h, i) => {
        db.insert(habits)
          .values({
            id: classroomHabitId(cls.id, h.id),
            classroomId: cls.id,
            label: h.label,
            icon: h.icon,
            stars: h.stars,
            maxPerDay: h.maxPerDay,
            sort: i,
          })
          .onConflictDoNothing()
          .run()
      })
    }
    const activeHabits = db.select().from(habits).where(eq(habits.classroomId, cls.id)).all()

    for (const k of cls.kids) {
      const famExists = db.select().from(families).where(eq(families.id, k.familyId)).get()
      if (!famExists) {
        db.insert(families)
          .values({
            id: k.familyId,
            classroomId: cls.id,
            name: k.familyName,
            code: k.account.toLowerCase(),
            pinHash: memberPwdHash,
            pinVersion: 1,
            createdAt: now,
          })
          .onConflictDoNothing()
          .run()
        addedMembers++
      }

      const kidExists = db.select().from(children).where(eq(children.id, k.id)).get()
      if (kidExists && kidExists.modelId === 'robot') {
        db.update(children).set({ modelId: k.modelId }).where(eq(children.id, k.id)).run()
      }
      if (!kidExists) {
        db.insert(children)
          .values({
            id: k.id,
            classroomId: cls.id,
            familyId: k.familyId,
            name: k.name,
            avatar: k.avatar,
            modelId: k.modelId,
            stars: k.stars,
            createdAt: now,
          })
          .run()

        db.insert(pets)
          .values({
            childId: k.id,
            personality: k.personality,
            growth: k.growth,
            seenStage: k.seenStage,
            hunger: k.stats[0],
            mood: k.stats[1],
            clean: k.stats[2],
            energy: k.stats[3],
            lastTickAt: now,
          })
          .run()

        db.insert(inventory)
          .values([
            { childId: k.id, itemId: 'cookie', qty: 4 },
            { childId: k.id, itemId: 'milk', qty: 2 },
            { childId: k.id, itemId: 'fish', qty: 2 },
            { childId: k.id, itemId: 'ball', qty: 2 },
            { childId: k.id, itemId: 'yarn', qty: 1 },
          ])
          .onConflictDoNothing()
          .run()

        db.insert(ownedItems)
          .values([
            { childId: k.id, itemId: 'rug' },
            { childId: k.id, itemId: 'plant' },
          ])
          .onConflictDoNothing()
          .run()
        db.insert(placedItems)
          .values([
            { childId: k.id, itemId: 'rug' },
            { childId: k.id, itemId: 'plant' },
          ])
          .onConflictDoNothing()
          .run()

        db.insert(ledger)
          .values({
            id: uid(),
            childId: k.id,
            delta: k.stars,
            kind: 'gift',
            reason: '演示初始星星',
            at: now,
          })
          .run()

        // 填充近几天打卡样本，方便直接看周报柱状图与教师排行榜
        const sampleDays = k.recentCheckinDays ?? 3
        for (let d = 0; d < sampleDays; d++) {
          const dt = new Date(now.getTime() - (d + 1) * 86_400_000)
          const dk = dayKey(dt)
          db.insert(activeDays).values({ childId: k.id, day: dk }).onConflictDoNothing().run()
          const h = activeHabits[d % Math.max(1, activeHabits.length)]
          if (h) {
            db.insert(checkins)
              .values({
                id: uid(),
                childId: k.id,
                habitId: h.id,
                stars: h.stars,
                day: dk,
                at: dt,
              })
              .run()
          }
        }
      }

      // 补齐已毕业的备份宠物样本（幂等）
      if (k.archives) {
        for (const arc of k.archives) {
          db.insert(petArchives)
            .values({
              id: arc.id,
              childId: k.id,
              modelId: arc.modelId,
              growth: arc.growth,
              personality: arc.personality,
              archivedAt: new Date(now.getTime() - 5 * 86_400_000),
            })
            .onConflictDoNothing()
            .run()
        }
      }
    }

    for (const pm of cls.pendingMembers) {
      const exists = db.select().from(families).where(eq(families.id, pm.id)).get()
      if (!exists) {
        db.insert(families)
          .values({
            id: pm.id,
            classroomId: cls.id,
            name: pm.name,
            code: pm.account.toLowerCase(),
            pinHash: memberPwdHash,
            pinVersion: 1,
            createdAt: now,
          })
          .onConflictDoNothing()
          .run()
        addedMembers++
      }
    }
  }

  console.log(`seed complete (added ${addedMembers} new member accounts)`)
  console.log('阳光班老师: teacher@example.com / teacher123')
  console.log('月亮班老师: moon@example.com / teacher123')
  console.log('阳光班成员: duoduo, anan, doudou, guoguo, xiaomi, tiantian, newkid, yangyang (密码均为 123456)')
  console.log('月亮班成员: xingxing, nuonuo, keke, yueyue (密码均为 123456)')
}

main()
