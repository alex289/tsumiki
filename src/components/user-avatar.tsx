import type { ComponentProps } from 'react'
import { initials } from '../lib/utils'
import { Avatar, AvatarFallback, AvatarImage } from './ui/avatar'

// Shows the image from the identity provider, or the initials without one or while it cannot load.
export function UserAvatar({
  name,
  image,
  fallbackClassName,
  ...props
}: ComponentProps<typeof Avatar> & {
  name: string
  image?: string | null
  fallbackClassName?: string
}) {
  return (
    <Avatar {...props}>
      {image && <AvatarImage src={image} alt="" referrerPolicy="no-referrer" />}
      <AvatarFallback className={fallbackClassName}>{initials(name)}</AvatarFallback>
    </Avatar>
  )
}
