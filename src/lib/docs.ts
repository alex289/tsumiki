import { z } from 'zod'
import { id } from './project'
const fields = {
  title: z
    .string()
    .trim()
    .min(1)
    .refine((t) => !/[\r\n[\]]/.test(t)),
  parentId: id.nullable(),
}
export const docCommand = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('save'), id, revision: z.int().positive(), body: z.string() }),
  z.strictObject({ action: z.literal('create'), kind: z.enum(['doc', 'folder']), ...fields }),
  z.strictObject({ action: z.literal('organize'), id, revision: z.int().positive(), ...fields }),
])
export const docRequest = z.strictObject({ workspaceId: id, projectId: id, command: docCommand })
export const targetRequest = docRequest.omit({ command: true })
export type DocRequest = z.infer<typeof docRequest>
export function titleKey(title: string) {
  return title.trim().normalize('NFC').toLowerCase()
}
