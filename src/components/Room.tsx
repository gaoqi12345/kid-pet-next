import { memo } from 'react'

const EMPTY: string[] = []

export const Room = memo(function Room({ placed = EMPTY }: { placed?: string[] }) {
  return (
    <div className="room">
      <div className="room-wall" />
      <div className="room-floor" />
      <div className="room-window">
        <span className="room-sun" />
        <span className="room-cloud c1" />
        <span className="room-cloud c2" />
      </div>

      {placed.includes('rug') && <div className="decor decor-rug" />}
      {placed.includes('bed') && <div className="decor decor-bed">🛏️</div>}
      {placed.includes('lamp') && <div className="decor decor-lamp">🌟</div>}
      {placed.includes('plant') && <div className="decor decor-plant">🪴</div>}
      {placed.includes('balloons') && <div className="decor decor-balloons">🎈</div>}
    </div>
  )
})
