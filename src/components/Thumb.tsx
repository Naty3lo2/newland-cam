import { Image } from 'lucide-react'
import { useState } from 'react'

export function Thumb({ src, alt }: { src?: string; alt: string }) {
  const [failed, setFailed] = useState(false)
  if (!src || failed) {
    return (
      <div className="grid h-full w-full place-items-center bg-[var(--nc-card-2)] text-[var(--nc-muted)]">
        <Image size={22} aria-hidden />
        {alt ? <span className="sr-only">{alt}</span> : null}
      </div>
    )
  }
  return <img src={src} alt={alt} className="h-full w-full object-cover" onError={() => setFailed(true)} />
}
