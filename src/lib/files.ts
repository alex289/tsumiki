import { z } from 'zod'
import { id } from './project.ts'

// SVG is missing on purpose. It can contain scripts. The browser turns SVG icons into WebP or PNG.
export const imageTypes = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'] as const
export type ImageType = (typeof imageTypes)[number]
export const iconLimit = 512 * 1024
// The width and height of an icon in pixels.
export const iconSize = 256
export const imageLimit = 10 * 1024 * 1024
// A small file can unpack to a huge picture. Phones take photos of up to 50 megapixels.
export const imagePixels = 64_000_000
export const fileUrl = (fileId: string) => '/api/files/' + fileId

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
