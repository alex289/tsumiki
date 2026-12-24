import { useState, type ReactNode } from 'react'
import { fileUrl } from '../lib/files'
import { cn } from '../lib/utils'

// Shows an uploaded icon, or the children without one or when it cannot load.
export function IconImage({
  icon,
  className,
  children,
}: {
  icon?: string | null
  className?: string
  children: ReactNode
}) {
  const [failed, setFailed] = useState<string>()
  if (!icon || icon === failed) return children
  return (
    <img
      src={fileUrl(icon)}
      alt=""
      className={cn('shrink-0 object-cover', className)}
      onError={() => setFailed(icon)}
    />
  )
}
