import type { Habit } from '../types'

export const DEFAULT_HABITS: Habit[] = [
  { id: 'brush', label: '刷牙', icon: '🪥', stars: 2, maxPerDay: 2 },
  { id: 'dress', label: '自己穿衣', icon: '👕', stars: 2, maxPerDay: 1 },
  { id: 'tidy', label: '收拾玩具', icon: '🧸', stars: 2, maxPerDay: 2 },
  { id: 'sleep', label: '按时睡觉', icon: '🌙', stars: 2, maxPerDay: 1 },
  { id: 'water', label: '喝水', icon: '💧', stars: 1, maxPerDay: 3 },
  { id: 'meal', label: '好好吃饭', icon: '🍚', stars: 2, maxPerDay: 2 },
  { id: 'outdoor', label: '出去玩', icon: '🏃', stars: 2, maxPerDay: 2 },
  { id: 'polite', label: '说谢谢', icon: '💬', stars: 3, maxPerDay: 2 },
]

/** 为不同班级生成带命名空间的行为项主键，避免多班级初始化时冲突 */
export const classroomHabitId = (classroomId: string, baseId: string) =>
  `${classroomId}_${baseId}`

