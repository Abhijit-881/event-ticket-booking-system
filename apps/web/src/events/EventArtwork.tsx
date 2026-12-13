import { useState } from 'react'

const images = new Map([
  ['concert', '/art/live-stage.jpg'],
  ['music', '/art/live-stage.jpg'],
  ['comedy', '/art/comedy-stage.jpg'],
  ['technology', '/art/tech-conference.jpg'],
  ['sports', '/art/cricket-stadium.jpg'],
  ['food', '/art/street-food.jpg'],
  ['theatre', '/art/theatre.jpg'],
  ['theater', '/art/theatre.jpg'],
])

const fallback = '/art/event-fallback.jpg'

function Artwork({ src }: { src: string }) {
  const [image, setImage] = useState<string | null>(src)
  return (
    <div aria-hidden="true" className="event-artwork">
      <span className="artwork-mark">◇</span>
      {image && <img key={image} src={image} alt="" loading="lazy" onError={() => setImage(image === fallback ? null : fallback)} />}
    </div>
  )
}

export function EventArtwork({ category }: { category: string }) {
  const src = images.get(category.trim().toLowerCase()) ?? fallback
  return <Artwork key={src} src={src} />
}
