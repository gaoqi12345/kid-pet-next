export type Personality = 'lively' | 'gentle' | 'greedy'

export interface Pet {
  personality: Personality
  bornAt: number
  hunger: number
  mood: number
  clean: number
  energy: number
  lastTickAt: number
  /** 喂养累计的成长值（决定宠物阶段） */
  growth?: number
  /** 已经庆祝过的宠物阶段 */
  seenStage?: number
  /** @deprecated 旧版按到家天数成长，仅迁移用 */
  sinceDay?: number
}

export interface LedgerEntry {
  id: string
  delta: number
  reason: string
  at: number
}

export interface CheckIn {
  habitId: string
  stars: number
  at: number
}

export interface Habit {
  id: string
  label: string
  icon: string
  stars: number
  maxPerDay: number
}

/** 一个孩子 = 一份完整档案（宠物 + 星星 + 打卡 + 背包） */
export interface Child {
  id: string
  name: string
  avatar: string
  pet: Pet
  stars: number
  ledger: LedgerEntry[]
  checkins: CheckIn[]
  inventory: Record<string, number>
  owned: string[]
  /** 已经摆到房间里的装饰 */
  placed: string[]
  activeDays: string[]
  /** 已经庆祝过的成长阶段，避免重复弹窗 */
  seenStage: number
  /** 这只宠物用的模型 id（不填则用默认） */
  modelId?: string
}

export type ItemKind = 'food' | 'toy' | 'decor'

export interface ShopItem {
  id: string
  kind: ItemKind
  name: string
  icon: string
  price: number
  reusable: boolean
  /** 解锁所需成长阶段 */
  minStage?: number
  effect?: Partial<Pick<Pet, 'hunger' | 'mood' | 'clean' | 'energy'>>
  /** 玩具：玩一次增加的成长值（不填按 GROWTH_PLAY） */
  growth?: number
  desc?: string
}
