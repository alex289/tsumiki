import { z } from 'zod'
import { id } from './project.ts'

// SVG is missing on purpose. It can contain scripts.
export const imageTypes = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'] as const
export type ImageType = (typeof imageTypes)[number]
export const iconLimit = 512 * 1024
export const imageLimit = 10 * 1024 * 1024
export const fileUrl = (fileId: string) => '/api/files/' + fileId

// The name and type of an upload can be wrong, so only the content decides.
export function imageType(data: Uint8Array): ImageType | undefined {
  const starts = (text: string, at = 0) =>
    Array.from(text).every((char, i) => data[at + i] === char.charCodeAt(0))
  if (starts('\x89PNG\r\n\x1a\n')) return 'image/png'
  if (starts('\xff\xd8\xff')) return 'image/jpeg'
  if (starts('GIF87a') || starts('GIF89a')) return 'image/gif'
  if (starts('RIFF') && starts('WEBP', 8)) return 'image/webp'
}

export const imageName = z
  .string()
  .trim()
  .max(255)
  .regex(/^[^\n\r[\]\\/]+\.(png|jpe?g|webp|gif)$/i)

export const iconRequest = z.strictObject({
  workspaceId: id,
  projectId: id.optional(),
  // Without a file, the icon is removed.
  file: z.instanceof(File).optional(),
})
export type IconRequest = z.infer<typeof iconRequest>
export const imageRequest = z.strictObject({
  workspaceId: id,
  projectId: id,
  file: z.instanceof(File),
})
export type ImageRequest = z.infer<typeof imageRequest>
