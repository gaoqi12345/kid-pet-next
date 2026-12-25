import { index, integer, primaryKey, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core'

export const classrooms = sqliteTable('classrooms', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  code: text('code').notNull().unique(),
  voice: integer('voice', { mode: 'boolean' }).notNull().default(true),
  feedLimit: integer('feed_limit').notNull().default(5),
  washLimit: integer('wash_limit').notNull().default(1),
  playLimit: integer('play_limit').notNull().default(3),
})

export const users = sqliteTable('users', {
  id: text('id').primaryKey(),
  email: text('email').unique(),
  passwordHash: text('password_hash').notNull(),
  role: text('role', { enum: ['teacher', 'parent'] }).notNull(),
  name: text('name').notNull(),
  classroomId: text('classroom_id').references(() => classrooms.id, { onDelete: 'set null' }),
  familyId: text('family_id'),
  /** 老师改密后递增，使其它设备上的旧 Cookie 失效 */
  passwordVersion: integer('password_version').notNull().default(1),
  createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
})

export const families = sqliteTable(
  'families',
  {
    id: text('id').primaryKey(),
    classroomId: text('classroom_id')
      .notNull()
      .references(() => classrooms.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    code: text('code').notNull().unique(),
    pinHash: text('pin_hash').notNull(),
    pinVersion: integer('pin_version').notNull().default(1),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
  },
  (t) => ({ classroomIdx: index('families_classroom_idx').on(t.classroomId) }),
)

export const children = sqliteTable(
  'children',
  {
    id: text('id').primaryKey(),
    classroomId: text('classroom_id')
      .notNull()
      .references(() => classrooms.id, { onDelete: 'cascade' }),
    familyId: text('family_id')
      .notNull()
      .references(() => families.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    avatar: text('avatar').notNull(),
    modelId: text('model_id').notNull().default('xueling'),
    stars: integer('stars').notNull().default(6),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
  },
  // 一个家庭账号 = 一个小朋友；同时为教师端按班级查全班提供索引
  (t) => ({
    familyUnique: uniqueIndex('children_family_unique').on(t.familyId),
    classroomIdx: index('children_classroom_idx').on(t.classroomId),
  }),
)

export const pets = sqliteTable('pets', {
  childId: text('child_id')
    .primaryKey()
    .references(() => children.id, { onDelete: 'cascade' }),
  personality: text('personality', { enum: ['lively', 'gentle', 'greedy'] }).notNull().default('lively'),
  growth: integer('growth').notNull().default(0),
  seenStage: integer('seen_stage').notNull().default(0),
  hunger: integer('hunger').notNull().default(70),
  mood: integer('mood').notNull().default(80),
  clean: integer('clean').notNull().default(90),
  energy: integer('energy').notNull().default(90),
  lastTickAt: integer('last_tick_at', { mode: 'timestamp_ms' }).notNull(),
})

export const petArchives = sqliteTable(
  'pet_archives',
  {
    id: text('id').primaryKey(),
    childId: text('child_id')
      .notNull()
      .references(() => children.id, { onDelete: 'cascade' }),
    modelId: text('model_id').notNull(),
    growth: integer('growth').notNull(),
    personality: text('personality', { enum: ['lively', 'gentle', 'greedy'] }).notNull(),
    archivedAt: integer('archived_at', { mode: 'timestamp_ms' }).notNull(),
  },
  (t) => ({ childAt: index('pet_archives_child_at_idx').on(t.childId, t.archivedAt) }),
)

export const habits = sqliteTable(
  'habits',
  {
    id: text('id').primaryKey(),
    classroomId: text('classroom_id')
      .notNull()
      .references(() => classrooms.id, { onDelete: 'cascade' }),
    label: text('label').notNull(),
    icon: text('icon').notNull(),
    stars: integer('stars').notNull().default(2),
    maxPerDay: integer('max_per_day').notNull().default(2),
    sort: integer('sort').notNull().default(0),
  },
  (t) => ({ classroom: index('habits_classroom_idx').on(t.classroomId) }),
)

export const checkins = sqliteTable(
  'checkins',
  {
    id: text('id').primaryKey(),
    childId: text('child_id')
      .notNull()
      .references(() => children.id, { onDelete: 'cascade' }),
    habitId: text('habit_id').notNull(),
    stars: integer('stars').notNull(),
    day: text('day').notNull(),
    at: integer('at', { mode: 'timestamp_ms' }).notNull(),
  },
  // (child_id, day, habit_id)：打卡上限校验与当天列表都走覆盖索引
  (t) => ({ childDayHabit: index('checkins_child_day_habit_idx').on(t.childId, t.day, t.habitId) }),
)

export const ledger = sqliteTable(
  'ledger',
  {
    id: text('id').primaryKey(),
    childId: text('child_id')
      .notNull()
      .references(() => children.id, { onDelete: 'cascade' }),
    delta: integer('delta').notNull(),
    kind: text('kind', { enum: ['checkin', 'award', 'buy', 'gift', 'other'] })
      .notNull()
      .default('other'),
    reason: text('reason').notNull(),
    /** 撤回流水指向的原流水 id（唯一，保证同一笔发星只能撤回一次） */
    refId: text('ref_id'),
    at: integer('at', { mode: 'timestamp_ms' }).notNull(),
  },
  (t) => ({
    childAt: index('ledger_child_at_idx').on(t.childId, t.at),
    childKindAt: index('ledger_child_kind_at_idx').on(t.childId, t.kind, t.at),
    refUnique: uniqueIndex('ledger_ref_unique').on(t.refId),
  }),
)

export const inventory = sqliteTable(
  'inventory',
  {
    childId: text('child_id')
      .notNull()
      .references(() => children.id, { onDelete: 'cascade' }),
    itemId: text('item_id').notNull(),
    qty: integer('qty').notNull().default(0),
  },
  (t) => ({ pk: primaryKey({ columns: [t.childId, t.itemId] }) }),
)

export const ownedItems = sqliteTable(
  'owned_items',
  {
    childId: text('child_id')
      .notNull()
      .references(() => children.id, { onDelete: 'cascade' }),
    itemId: text('item_id').notNull(),
  },
  (t) => ({ pk: primaryKey({ columns: [t.childId, t.itemId] }) }),
)

export const placedItems = sqliteTable(
  'placed_items',
  {
    childId: text('child_id')
      .notNull()
      .references(() => children.id, { onDelete: 'cascade' }),
    itemId: text('item_id').notNull(),
  },
  (t) => ({ pk: primaryKey({ columns: [t.childId, t.itemId] }) }),
)

export const activeDays = sqliteTable(
  'active_days',
  {
    childId: text('child_id')
      .notNull()
      .references(() => children.id, { onDelete: 'cascade' }),
    day: text('day').notNull(),
  },
  (t) => ({ pk: primaryKey({ columns: [t.childId, t.day] }) }),
)

export const dailyActions = sqliteTable(
  'daily_actions',
  {
    childId: text('child_id')
      .notNull()
      .references(() => children.id, { onDelete: 'cascade' }),
    day: text('day').notNull(),
    action: text('action', { enum: ['feed', 'wash', 'play'] }).notNull(),
    count: integer('count').notNull().default(0),
  },
  (t) => ({ pk: primaryKey({ columns: [t.childId, t.day, t.action] }) }),
)

export type ChildRow = typeof children.$inferSelect
export type PetRow = typeof pets.$inferSelect
export type HabitRow = typeof habits.$inferSelect
export type FamilyRow = typeof families.$inferSelect
export type UserRow = typeof users.$inferSelect
