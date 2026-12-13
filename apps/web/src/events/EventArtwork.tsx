import { useState } from 'react'

const images = new Map([
  ['concert', '/art/live-stage.jpg'],
  ['music', '/art/live-stage.jpg'],
  ['theatre', '/art/theatre.jpg'],
  ['theater', '/art/theatre.jpg'],
])

function Artwork({ src }: { src?: string }) {
  const [failed, setFailed] = useState(false)
  return (
    <div aria-hidden="true" className="event-artwork">
      <span className="artwork-mark">◇</span>
      {src && !failed && <img src={src} alt="" loading="lazy" onError={() => setFailed(true)} />}
    </div>
  )
}

export function EventArtwork({ category }: { category: string }) {
  const src = images.get(category.trim().toLowerCase())
  return <Artwork key={src ?? 'fallback'} src={src} />
}
