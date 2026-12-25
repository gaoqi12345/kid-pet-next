/** 同一只宠物的成长形态链：数组下标 = 阶段（0 幼年 / 1 少年 / 2 成年）。 */
export interface EvolutionChain {
  id: string
  forms: string[]
}

/**
 * 只收“同一只宠物的不同形态”，不是同一只的（陶陶/毛毛/爪爪、黑化加尔等）不放进链。
 * 两条星光链是「星光 / 月光」两个分支，各自从小长到大。
 */
export const EVOLUTION_CHAINS: EvolutionChain[] = [
  { id: 'snow', forms: ['xueling', 'huanxue', 'yinxue'] },
  { id: 'cure', forms: ['cure', 'cure2', 'cure3'] },
  { id: 'spring', forms: ['chuntuan', 'chuntu', 'chunhua'] },
  { id: 'starfield', forms: ['aikqiu', 'xingmai', 'xuntian'] },
  { id: 'bird', forms: ['lio', 'lingyu', 'shengyu'] },
  { id: 'demon', forms: ['eding', 'dingding', 'baron'] },
  { id: 'star', forms: ['xingguang', 'lion'] },
  { id: 'star-moon', forms: ['xingguang_moon', 'lion_moon'] },
  { id: 'weasel', forms: ['diandian', 'pore'] },
  { id: 'abu', forms: ['abu', 'abu2'] },
  { id: 'poison', forms: ['xiaoluo', 'xiuluo'] },
  { id: 'spirit', forms: ['jialing', 'jiayi', 'jiaer'] },
  { id: 'tao', forms: ['hudie', 'maomao', 'taotao'] },
]

const BY_MODEL = new Map<string, { chain: EvolutionChain; index: number }>()
for (const chain of EVOLUTION_CHAINS) {
  chain.forms.forEach((id, index) => BY_MODEL.set(id, { chain, index }))
}

export function evolutionOf(modelId: string) {
  return BY_MODEL.get(modelId) ?? null
}

/**
 * 当前阶段应该显示的形态。
 * 只向前进化：选幼年体会随阶段变，选中间/成年形态不会退化。
 */
export function formForStage(modelId: string, stage: number): string {
  const info = evolutionOf(modelId)
  if (!info) return modelId
  const target = Math.max(info.index, Math.min(stage, info.chain.forms.length - 1))
  return info.chain.forms[target]
}

/** 是否是链上的幼年体（选它才会从头开始进化） */
export function isBaseForm(modelId: string) {
  return evolutionOf(modelId)?.index === 0
}
