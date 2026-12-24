import type { ComponentProps } from 'react'
import { Avatar, AvatarFallback, AvatarImage } from './ui/avatar'

// Shows the image from the identity provider, or the initials without one or while it cannot load.
export function UserAvatar({
  name,
  image,
  fallback,
  fallbackClassName,
  ...props
}: ComponentProps<typeof Avatar> & {
  name: string
  image?: string | null
  fallback?: string
  fallbackClassName?: string
}) {
  return (
    <Avatar {...props}>
      {image && <AvatarImage src={image} alt="" referrerPolicy="no-referrer" />}
      <AvatarFallback className={fallbackClassName}>
        {fallback ?? name.slice(0, 2).toUpperCase()}
      </AvatarFallback>
    </Avatar>
  )
}
