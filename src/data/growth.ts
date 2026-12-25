
/** 宠物成长值：喂一次涨多少（按食物饱食度换算） */
export const GROWTH_STAGE_1 = 100
export const GROWTH_STAGE_2 = 300
/** 长到成年（大朋友）后才允许换一只宠物 */
export const SWITCH_MIN_STAGE = 2

export const growthFromFood = (hunger: number) => Math.max(1, Math.round(hunger / 6.5))

/** 洗澡、玩耍也加一点成长值，喂食仍然是主要来源 */
export const GROWTH_WASH = 2
/** 玩具没有单独配置 growth 时的默认成长值 */
export const GROWTH_PLAY = 3

/** 玩一次某个玩具增加的基础成长值（贵的玩具长得更多） */
export const growthFromToy = (item?: { growth?: number } | null) => item?.growth ?? GROWTH_PLAY

/**
 * 洗一次澡恢复的清洁度。
 * 活泼宠物 24h 自然掉 ~38 清洁 + 玩 3 次再扣 15，每天 1 次洗澡必须能补回来，否则越勤快越脏。
 */
export const WASH_CLEAN_GAIN = 55

/** 新领养 / 毕业后换养的幼年体初始四维状态 */
export const NEW_PET_STATS = { hunger: 75, mood: 85, clean: 92, energy: 92 } as const

/** 状态保持得很好（开心且干净不饿）时，照顾额外奖励 +1 成长值 */
export const HAPPY_BONUS_GROWTH = 1

export interface PetStatsLike {
  hunger: number
  mood: number
  clean: number
  energy: number
}

export function careGrowthBonus(pet: PetStatsLike): number {
  return pet.mood >= 80 && pet.clean >= 50 && pet.hunger >= 40 ? HAPPY_BONUS_GROWTH : 0
}

export type PetVitality = 'happy' | 'normal' | 'low'

export function petVitality(pet: PetStatsLike): PetVitality {
  if (pet.hunger < 30 || pet.clean < 30 || pet.energy < 20 || pet.mood < 35) return 'low'
  if (pet.hunger >= 70 && pet.mood >= 75 && pet.clean >= 70 && pet.energy >= 40) return 'happy'
  return 'normal'
}

export function growthStage(growth: number): 0 | 1 | 2 {
  if (growth >= GROWTH_STAGE_2) return 2
  if (growth >= GROWTH_STAGE_1) return 1
  return 0
}

/** 当前阶段要攒到的成长值；成年后返回 null */
export function growthGoal(stage: number): number | null {
  if (stage >= 2) return null
  return stage === 1 ? GROWTH_STAGE_2 : GROWTH_STAGE_1
}

export interface Trick {
  id: 'spin' | 'highfive'
  label: string
  icon: string
  cue: 'Shake' | 'TapBody'
}

export const TRICKS: Trick[] = [
  { id: 'spin', label: '转圈圈', icon: '🌀', cue: 'Shake' },
  { id: 'highfive', label: '击个掌', icon: '🙌', cue: 'TapBody' },
]

