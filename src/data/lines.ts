export interface VoiceEntry {
  id: string
  text: string
}

export const VOICE_ENTRIES = {
  feed: [
    { id: 'feed-1', text: '哇，好好吃呀！' },
    { id: 'feed-2', text: '还要还要嘛～' },
    { id: 'feed-3', text: '谢谢你喂我吃东西！' },
    { id: 'feed-4', text: '肚肚吃得饱饱啦～' },
  ],
  wash: [
    { id: 'wash-1', text: '温温的水好舒服呀～' },
    { id: 'wash-2', text: '泡泡香喷喷的！' },
    { id: 'wash-3', text: '洗得干干净净咯！' },
  ],
  play: [
    { id: 'play-1', text: '耶，再来一次嘛！' },
    { id: 'play-2', text: '嘻嘻，我追到啦！' },
    { id: 'play-3', text: '和你一起玩最开心啦！' },
  ],
  tap: [
    { id: 'tap-1', text: '嘻嘻，好开心呀～' },
    { id: 'tap-2', text: '在呢在呢，陪你一起玩！' },
    { id: 'tap-3', text: '摸摸头，最喜欢你啦～' },
    { id: 'tap-4', text: '哈哈，有点痒痒哒！' },
  ],
  spin: [
    { id: 'spin-1', text: '转圈圈咯，好看吗？' },
    { id: 'spin-2', text: '快看快看，我会转圈圈！' },
  ],
  highfive: [
    { id: 'highfive-1', text: '耶！击掌，我们最棒！' },
    { id: 'highfive-2', text: '哇，你好厉害呀！' },
  ],
  hungry: [
    { id: 'hungry-1', text: '小肚子有点饿啦…' },
    { id: 'hungry-2', text: '好想吃香香的小饼干呀～' },
  ],
  levelup: [
    { id: 'levelup-1', text: '哇！我长大啦，谢谢你的照顾！' },
  ],
  buy: [
    { id: 'buy-1', text: '哇，谢谢你买给我呀！' },
    { id: 'buy-2', text: '好喜欢这个新礼物呀！' },
  ],
  checkin: [
    { id: 'checkin-1', text: '太棒啦，又拿到小星星咯！' },
    { id: 'checkin-2', text: '好习惯打卡成功，你真棒！' },
  ],
  revisit: [
    { id: 'revisit-1', text: '好久不见呀，我好想你！' },
    { id: 'revisit-2', text: '我还记得和你一起打卡的日子呢～' },
    { id: 'revisit-3', text: '抱抱！我一直在这里陪着你哦！' },
    { id: 'revisit-4', text: '哇，你来看我啦，太开心啦！' },
  ],
  visit: [
    { id: 'visit-1', text: '你好呀小伙伴，欢迎来我家玩！' },
    { id: 'visit-2', text: '嘻嘻，很高兴认识你呀！' },
    { id: 'visit-3', text: '我们一起加油拿小星星吧！' },
  ],
} as const satisfies Record<string, readonly VoiceEntry[]>

export type LineKind = keyof typeof VOICE_ENTRIES

export const LINES: Record<LineKind, string[]> = Object.fromEntries(
  Object.entries(VOICE_ENTRIES).map(([k, list]) => [k, list.map((item) => item.text)]),
) as Record<LineKind, string[]>

/** 台词文本 -> 预置萌娃神经网络语音 MP3 路径 */
export const VOICE_AUDIO_BY_TEXT: Record<string, string> = Object.fromEntries(
  Object.values(VOICE_ENTRIES)
    .flat()
    .map((entry) => [entry.text, `/voices/${entry.id}.mp3`]),
)

export const pickLine = (kind: LineKind): string => {
  const arr = VOICE_ENTRIES[kind]
  return arr[Math.floor(Math.random() * arr.length)].text
}
