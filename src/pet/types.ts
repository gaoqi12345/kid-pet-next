/**
 * 3D 宠物舞台的一次性演出指令。nonce 每次触发都要变（如 Date.now()），同名指令也会重新播放。
 * - TapBody：摸摸 / 打招呼
 * - Shake：旧名，等同 wash（抖水）
 * - feed / wash / play：照顾成功
 * - spin：360° 转圈圈；highfive：跳起前倾击掌
 * - checkin：打卡拿星星；levelup：升级进化
 */
export type PetCueName =
  | 'TapBody'
  | 'Shake'
  | 'feed'
  | 'wash'
  | 'play'
  | 'spin'
  | 'highfive'
  | 'checkin'
  | 'levelup'

export interface PetCue {
  name: PetCueName
  nonce: number
}
