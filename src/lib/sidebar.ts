import { z } from 'zod'

export const sidebarWidth = { min: 200, default: 240, max: 400 }

export const sidebarPreference = z
  .string()
  .regex(/^\d{3}-(full|icons)$/)
  .transform((value) => ({
    width: Number(value.slice(0, 3)),
    collapsed: value.endsWith('-icons'),
  }))
  .refine(({ width }) => width >= sidebarWidth.min && width <= sidebarWidth.max)
  .catch({ width: sidebarWidth.default, collapsed: false })

export type SidebarPreference = z.infer<typeof sidebarPreference>
