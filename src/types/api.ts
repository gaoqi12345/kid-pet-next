import type { Habit } from '../types'

export interface SessionInfo {
  role: 'teacher' | 'parent'
  name: string
  classroomId: string
  familyId?: string
}

export interface ChildSummary {
  id: string
  name: string
  avatar: string
  modelId: string
  stars: number
  growth: number
  stage: number
  hunger: number
  mood: number
  clean: number
  energy: number
}

export interface ClassroomInfo {
  id: string
  name: string
}

export interface ChildState {
  id: string
  classroomId: string
  classroomName: string
  familyId: string
  name: string
  avatar: string
  modelId: string
  stars: number
  pet: {
    personality: 'lively' | 'gentle' | 'greedy'
    growth: number
    seenStage: number
    hunger: number
    mood: number
    clean: number
    energy: number
    lastTickAt: number
  }
  stage: number
  /** 历史最高养成阶段（含备份宠物），用于商店永久解锁 */
  unlockedStage: number
  habits: Habit[]
  voice: boolean
  limits: { feed: number; wash: number; play: number }
  inventory: Record<string, number>
  owned: string[]
  placed: string[]
  archivedPets: {
    id: string
    modelId: string
    growth: number
    stage: number
    personality: 'lively' | 'gentle' | 'greedy'
    archivedAt: number
  }[]
  checkinsToday: { habitId: string; stars: number; at: number }[]
  activeDays: number
  dailyActions: { feed: number; wash: number; play: number }
}

export interface BootstrapData {
  session: SessionInfo
  classroom: ClassroomInfo
  children: ChildSummary[]
  habits: Habit[]
  voice: boolean
  limits: { feed: number; wash: number; play: number }
}

export interface ActionResult {
  ok: boolean
  reason?: string
  /** 照顾后的总成长值 */
  growth?: number
  /** 本次照顾的基础成长增量（不含 bonusGrowth），前端展示「成长 +gain+bonus」 */
  gain?: number
  bonusGrowth?: number
  stage?: number
  levelUp?: boolean
  stars?: number
  child?: ChildState | null
}

export interface ClassmatePetCard {
  id: string
  isMe: boolean
  rank: number
  name: string
  avatar: string
  modelId: string
  stars: number
  growth: number
  /** 成长陪伴值：当前宠物成长 + 已毕业备份宠物累计成长（宠物墙排名依据） */
  totalGrowth: number
  stage: number
  personality: 'lively' | 'gentle' | 'greedy'
  vitality: 'happy' | 'normal' | 'low'
  placed: string[]
  todayCheckins: number
  graduatedCount: number
}

export interface ClassroomWallData {
  ok: true
  classroom: ClassroomInfo
  voice: boolean
  role: 'teacher' | 'parent'
  peers: ClassmatePetCard[]
}
