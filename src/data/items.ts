import type { ShopItem } from '../types'

export const SHOP: ShopItem[] = [
  { id: 'cookie', kind: 'food', name: '小饼干', icon: '🍪', price: 2, reusable: false, effect: { hunger: 18, mood: 4 } },
  { id: 'milk', kind: 'food', name: '牛奶', icon: '🥛', price: 3, reusable: false, effect: { hunger: 26, mood: 4 } },
  { id: 'fish', kind: 'food', name: '小鱼干', icon: '🐟', price: 5, reusable: false, effect: { hunger: 40, mood: 10 } },
  { id: 'apple', kind: 'food', name: '苹果', icon: '🍎', price: 4, reusable: false, effect: { hunger: 30, mood: 2 } },

  { id: 'ball', kind: 'toy', name: '小球', icon: '⚽', price: 10, reusable: false, desc: '扔出去再捡回来', effect: { mood: 18, energy: -10 } },
  { id: 'yarn', kind: 'toy', name: '毛线团', icon: '🧶', price: 12, reusable: false, desc: '滚来滚去', effect: { mood: 22, energy: -12 } },
  { id: 'bubble', kind: 'toy', name: '泡泡机', icon: '🫧', price: 18, reusable: false, desc: '追泡泡', effect: { mood: 26, energy: -8 } },
  { id: 'frisbee', kind: 'toy', name: '飞盘', icon: '🥏', price: 8, reusable: false, desc: '跑远一点接住', effect: { mood: 18, energy: -8 } },
  { id: 'wand', kind: 'toy', name: '逗猫棒', icon: '🪄', price: 6, reusable: false, desc: '晃来晃去', effect: { mood: 14, energy: -6 } },

  { id: 'bed', kind: 'decor', name: '小窝', icon: '🛏️', price: 30, reusable: true, minStage: 1, desc: '房间多一个舒服的角落' },
  { id: 'lamp', kind: 'decor', name: '星星灯', icon: '🌟', price: 40, reusable: true, minStage: 2, desc: '夜里会有淡淡的光' },
  { id: 'plant', kind: 'decor', name: '小盆栽', icon: '🪴', price: 22, reusable: true, desc: '窗边多一抹绿' },
  { id: 'rug', kind: 'decor', name: '圆地毯', icon: '🟠', price: 26, reusable: true, desc: '踩上去软软的' },
  { id: 'balloons', kind: 'decor', name: '气球', icon: '🎈', price: 18, reusable: true, minStage: 1, desc: '庆祝一下' },
]

export const itemById = (id: string) => SHOP.find((i) => i.id === id)
