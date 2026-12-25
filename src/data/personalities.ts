import type { Personality } from '../types'

/** 每小时状态变化率：hunger/mood/clean 随时间衰减，energy 随休息自然恢复 */
export const PERSONALITY: Record<
  Personality,
  { hunger: number; mood: number; clean: number; energyRecover: number }
> = {
  lively: { hunger: 2.2, mood: 0.6, clean: 1.6, energyRecover: 6.0 },
  gentle: { hunger: 1.8, mood: 0.35, clean: 1.2, energyRecover: 7.0 },
  greedy: { hunger: 3.0, mood: 0.6, clean: 1.4, energyRecover: 5.5 },
}

/** 每次喂食顺带补充一点精力，避免宠物长期太累无法玩耍 */
export const FEED_ENERGY_GAIN = 6

export const PERSONALITIES: readonly Personality[] = ['lively', 'gentle', 'greedy']

/** 领养 / 老师建号 / 毕业换新宠时随机分配性格 */
export function randomPersonality(rand: () => number = Math.random): Personality {
  const idx = Math.min(PERSONALITIES.length - 1, Math.floor(rand() * PERSONALITIES.length))
  return PERSONALITIES[idx]
}

export const PERSONALITY_META: Record<Personality, { label: string; emoji: string; blurb: string }> = {
  lively: { label: '活泼', emoji: '⚡️', blurb: '爱跑爱跳，饿得也快' },
  gentle: { label: '温柔', emoji: '🌸', blurb: '安安静静，心情很稳' },
  greedy: { label: '贪吃', emoji: '🍖', blurb: '胃口很好，需要多喂一点' },
}

export const STAGE_META = [
  { label: '小宝宝', scale: 0.82 },
  { label: '小朋友', scale: 1.0 },
  { label: '大朋友', scale: 1.18 },
]

export const clamp = (n: number, min = 0, max = 100) => Math.max(min, Math.min(max, n))
