import { z } from 'zod'
import { id } from './project'
export const sceneSchema = z.looseObject({
  type: z.literal('excalidraw'),
  version: z.int().positive(),
  elements: z.array(z.looseObject({ type: z.string(), id: z.string() })),
  appState: z.record(z.string(), z.unknown()).optional(),
  files: z
    .record(z.string(), z.looseObject({ dataURL: z.string().startsWith('data:image/') }))
    .optional(),
})
export const drawing = z.object({
  scene: z.string().refine((value) => {
    try {
      return sceneSchema.safeParse(JSON.parse(value)).success
    } catch {
      return false
    }
  }),
  svg: z.string().regex(/^<svg[\s>]/),
})
export const sketchName = z
  .string()
  .trim()
  .min(1)
  .max(255)
  .regex(/^[^\n\r[\]\\/]+\.excalidraw$/i)
const scope = { workspaceId: id, projectId: id }
export const sketchRequest = z.discriminatedUnion('action', [
  z.strictObject({ ...scope, action: z.literal('read'), id }),
  z.strictObject({
    ...scope,
    action: z.literal('create'),
    name: sketchName,
    parentId: id.nullable(),
    ...drawing.shape,
  }),
  z.strictObject({
    ...scope,
    action: z.literal('save'),
    id,
    revision: z.int().positive(),
    ...drawing.shape,
  }),
])
export type SketchRequest = z.infer<typeof sketchRequest>
