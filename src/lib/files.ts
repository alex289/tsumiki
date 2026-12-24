import { z } from 'zod'
import { id } from './project.ts'

// SVG is missing on purpose. It can contain scripts.
export const imageTypes = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'] as const
export const iconLimit = 512 * 1024
export const fileUrl = (fileId: string) => '/api/files/' + fileId

export const iconRequest = z.strictObject({
  workspaceId: id,
  projectId: id.optional(),
  // Without a file, the icon is removed.
  file: z.instanceof(File).optional(),
})
export type IconRequest = z.infer<typeof iconRequest>
