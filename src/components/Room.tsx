import { memo } from 'react'

const EMPTY: string[] = []

/**
 * 宠物小窝背景（纯 CSS 绘制，无 backdrop-filter）。
 * 装饰按“左墙 / 顶部吊灯 / 两侧前景”错层摆放，避开左上角状态胶囊、右侧窗户和右下角性格标签。
 */
export const Room = memo(function Room({ placed = EMPTY }: { placed?: string[] }) {
  const has = (id: string) => placed.includes(id)
  return (
    <div className="room" aria-hidden>
      <div className="room-wall" />
      <div className="room-floor" />
      <div className="room-window">
        <span className="room-sun" />
        <span className="room-cloud c1" />
        <span className="room-cloud c2" />
      </div>

      {has('rug') && <div className="decor decor-rug" />}
      {has('lamp') && (
        <div className="decor decor-lamp">
          <span className="lamp-cord" />
          <span className="lamp-glow" />
          <span className="lamp-star">🌟</span>
        </div>
      )}
      {has('balloons') && (
        <div className="decor decor-balloons">
          <span className="balloon-string" />
          🎈
        </div>
      )}
      {has('bed') && (
        <div className="decor decor-bed">
          <span className="decor-shadow" />
          🛏️
        </div>
      )}
      {has('plant') && (
        <div className="decor decor-plant">
          <span className="decor-shadow" />
          🪴
        </div>
      )}
    </div>
  )
})
